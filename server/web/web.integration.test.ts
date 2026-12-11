// The web tools against real sockets on loopback (the guard lets only the fixture's own 127.0.0.1 through):
// a host that never answers, one that trickles, one that stalls, a redirect loop, redirects to private
// addresses, a huge or compressed-huge body, Exa's 429, a PDF through pdftotext, an image, Stop, and the
// helper programs' process groups killed.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import zlib from "node:zlib";
import { runProgram } from "./deadline";
import { onPath } from "./helpers";
import { guardedGet, TooLargeError } from "./http";
import { DocCache } from "./parts";
import { readTool, searchTool, type WebDeps } from "./tools";

const LOOPBACK = (a: string) => a === "127.0.0.1";
const sockets = new Set<net.Socket>();
let base = "";
let hangPort = 0;
let exaHits = 0;
const hits: string[] = [];

// A minimal one-page PDF whose text is "Hello from a PDF".
const PDF = (() => {
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    "<< /Length 44 >>\nstream\nBT /F1 18 Tf 20 60 Td (Hello from a PDF) Tj ET\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
})();
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const server = http.createServer((req, res) => {
  const path = req.url ?? "/";
  hits.push(path);
  if (path === "/page") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(`<html><head><title>Fixture</title></head><body><main><h1>Fixture page</h1><p>${"Plain reader text. ".repeat(40)}</p></main></body></html>`);
  }
  if (path === "/scripted") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(`<html><head><title>App</title><script src="/app.js"></script></head><body><div id="root"></div><script>window.boot()</script></body></html>`);
  }
  if (path === "/short") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(`<html><body><p>We moved: see https://example.org for the new docs.</p><script>ga()</script></body></html>`);
  }
  if (path === "/noscript") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(`<html><body><noscript>You need to enable JavaScript to run this app.</noscript><div id="root"></div><script src="/app.js"></script></body></html>`);
  }
  if (path === "/blocked") return res.writeHead(403, { "Content-Type": "text/html" }).end("<html><body>Blocked</body></html>");
  if (path === "/loop-a") return res.writeHead(302, { Location: "/loop-b" }).end();
  if (path === "/loop-b") return res.writeHead(302, { Location: "/loop-a" }).end();
  if (path === "/to-private") return res.writeHead(302, { Location: "http://10.0.0.1/secret" }).end();
  if (path === "/to-localhost") return res.writeHead(301, { Location: `http://localhost:${(server.address() as net.AddressInfo).port}/page` }).end();
  if (path === "/to-name") return res.writeHead(307, { Location: `http://inside.example:${(server.address() as net.AddressInfo).port}/page` }).end();
  if (path === "/trickle") {
    res.writeHead(200, { "Content-Type": "text/html" });
    const t = setInterval(() => res.write("x"), 50);
    res.on("close", () => clearInterval(t));
    return;
  }
  if (path === "/stall") {
    res.writeHead(200, { "Content-Type": "text/html" });
    return res.write("<html>");
  }
  if (path === "/huge") {
    res.writeHead(200, { "Content-Type": "text/html" });
    const chunk = Buffer.alloc(64 * 1024, "a");
    const pump = () => {
      while (res.write(chunk)) if (res.writableLength > 1e6) break;
    };
    res.on("drain", pump);
    res.on("error", () => {});
    pump();
    return;
  }
  if (path === "/bomb") {
    res.writeHead(200, { "Content-Type": "text/html", "Content-Encoding": "gzip" });
    return res.end(zlib.gzipSync(Buffer.alloc(30 * 1024 * 1024, 0)));
  }
  if (path === "/doc") {
    res.writeHead(200, { "Content-Type": "application/pdf" });
    return res.end(PDF);
  }
  if (path === "/pixel") {
    res.writeHead(200, { "Content-Type": "image/png" });
    return res.end(PNG);
  }
  if (path === "/big.png") {
    res.writeHead(200, { "Content-Type": "image/png", "Content-Length": String(8 * 1024 * 1024) });
    return res.end(Buffer.concat([PNG, Buffer.alloc(8 * 1024 * 1024 - PNG.length)]));
  }
  if (path.startsWith("/mcp")) {
    exaHits++;
    return res.writeHead(429).end("Too Many Requests");
  }
  res.writeHead(404).end();
});
const hang = net.createServer((s) => {
  sockets.add(s);
  s.on("close", () => sockets.delete(s));
});
server.on("connection", (s) => {
  sockets.add(s);
  s.on("close", () => sockets.delete(s));
});

before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  await new Promise<void>((r) => hang.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`;
  hangPort = (hang.address() as net.AddressInfo).port;
});
after(async () => {
  for (const s of sockets) s.destroy();
  await new Promise((r) => server.close(r));
  await new Promise((r) => hang.close(r));
});

const owner = { path: "/chat.jsonl", sessionId: "s1" };
const deps = (over: Partial<WebDeps> = {}): Partial<WebDeps> => ({
  local: () => null,
  which: async (p) => onPath(p),
  cache: new DocCache(),
  net: { allow: LOOPBACK, resolve: async (h) => (h === "inside.example" ? [{ address: "127.0.0.2", family: 4 }] : [{ address: "93.184.216.34", family: 4 }]) },
  readMs: 3_000,
  searchMs: 3_000,
  ...over,
});
const read = (params: Record<string, unknown>, over: Partial<WebDeps> = {}, signal?: AbortSignal) =>
  (readTool(owner, deps(over)).execute as (i: string, p: unknown, s?: AbortSignal) => Promise<{ content: { type: string; text?: string; mimeType?: string }[]; details: Record<string, unknown> }>)("t", params, signal);
const textOf = (r: { content: { text?: string }[] }) => r.content.map((c) => c.text ?? "").join("\n");
const timed = async <T>(p: Promise<T>): Promise<number> => {
  const t = Date.now();
  await p.catch(() => {});
  return Date.now() - t;
};

test("a host that never answers ends at the call's deadline, saying which step it was on", async () => {
  const p = read({ url: `http://127.0.0.1:${hangPort}/x` }, { readMs: 500 });
  await assert.rejects(p, /Read ran out of time \(0\.5 s\) while downloading the page\.$/);
  assert.ok((await timed(read({ url: `http://127.0.0.1:${hangPort}/y` }, { readMs: 300 }))) < 1_500);
});

test("a refused connection says so plainly", async () => {
  const closed = net.createServer();
  await new Promise<void>((r) => closed.listen(0, "127.0.0.1", r));
  const port = (closed.address() as net.AddressInfo).port;
  await new Promise((r) => closed.close(r));
  await assert.rejects(read({ url: `http://127.0.0.1:${port}/` }), new RegExp(`couldn't connect to 127\\.0\\.0\\.1:${port} \\(connection refused\\)$`));
});

test("a trickling host ends at the deadline; a stalled one at the stall limit", async () => {
  await assert.rejects(read({ url: `${base}/trickle` }, { readMs: 400 }), /ran out of time \(0\.4 s\)/);
  await assert.rejects(guardedGet(`${base}/stall`, { signal: new AbortController().signal, maxBytes: 1e6, overflow: "cut", stallMs: 200, allow: LOOPBACK }), /stopped sending/);
});

test("redirects: a loop is refused, and no hop may reach a private address, by literal, name or resolved address", async () => {
  await assert.rejects(read({ url: `${base}/loop-a` }), /redirects in a loop/);
  hits.length = 0;
  await assert.rejects(read({ url: `${base}/to-private` }), /10\.0\.0\.1 is not a public internet address/);
  await assert.rejects(read({ url: `${base}/to-localhost` }), /localhost is not a public internet host/);
  await assert.rejects(read({ url: `${base}/to-name` }), /inside\.example points to 127\.0\.0\.2, which is not a public internet address/);
  assert.deepEqual(hits, ["/to-private", "/to-localhost", "/to-name"], "no redirect target was ever requested");
});

test("a huge body is cut at the cap (or refused), and a compressed one is capped after decompression", async () => {
  const signal = new AbortController().signal;
  const cut = await guardedGet(`${base}/huge`, { signal, maxBytes: 1_000_000, overflow: "cut", allow: LOOPBACK });
  assert.equal(cut.body.length, 1_000_000);
  assert.equal(cut.truncated, true);
  await assert.rejects(guardedGet(`${base}/huge`, { signal, maxBytes: 1_000_000, overflow: "fail", allow: LOOPBACK }), TooLargeError);
  const bomb = await guardedGet(`${base}/bomb`, { signal, maxBytes: 2_000_000, overflow: "cut", allow: LOOPBACK });
  assert.equal(bomb.body.length, 2_000_000);
  assert.equal(bomb.truncated, true);
});

test("the plain reader reads a page, a PDF (pdftotext) and an image; a too-large image is refused", async () => {
  const page = await read({ url: `${base}/page` });
  assert.match(textOf(page), /Title: Fixture[\s\S]*# Fixture page/);
  if (onPath("pdftotext")) {
    const pdf = await read({ url: `${base}/doc` });
    assert.match(textOf(pdf), /a PDF, read by pdftotext[\s\S]*\[page 1\]\nHello from a PDF/);
  }
  const img = await read({ url: `${base}/pixel` });
  assert.equal(img.content[1]?.type, "image");
  assert.equal(img.content[1]?.mimeType, "image/png");
  await assert.rejects(read({ url: `${base}/big.png` }), /image is too large \(it is 8 MB, over the 3\.3 MB limit\)/);
});

test("a local service switched on but unable to run reads pages with the plain reader, and says so", async () => {
  const cant = { on: () => true, usable: () => true, search: async () => [], fetchPage: async () => Promise.reject(new Error("the local search service can't start: no container engine Sova can use: docker can't be used")) };
  const failed = textOf(await read({ url: `${base}/page` }, { local: () => cant }));
  assert.match(failed, /^\[Sova\] a web page, read by plain reader\. The local search service couldn't start \(no container engine Sova can use\), so Sova's plain reader read this page\./);
  assert.match(failed, /# Fixture page/);
  const down = textOf(await read({ url: `${base}/page` }, { local: () => null, localDown: () => "is switched on but isn't running (see Settings → Search)" }));
  assert.match(down, /^\[Sova\] a web page, read by plain reader\. The local search service is switched on but isn't running \(see Settings → Search\), so Sova's plain reader read this page\./);
  // A page's own error through the service is not that: it stays the page's error.
  const refuses = { ...cant, fetchPage: async () => Promise.reject(new Error("HTTP 403")) };
  await assert.rejects(read({ url: `${base}/page` }, { local: () => refuses }), /HTTP 403/);
});

test("a page the plain reader gets nothing from (script-only, or refused) is a failure naming the fix, and is never kept", async () => {
  const cache = new DocCache();
  hits.length = 0;
  for (const [path, can] of [["/scripted", /may read it/], ["/blocked", /can usually read such pages/]] as const) {
    await assert.rejects(read({ url: `${base}${path}` }, { cache }), /stop here and tell the user they can switch it on in Settings → Search \(it needs Docker or Podman\)/, path);
    await assert.rejects(read({ url: `${base}${path}` }, { cache }), can, path);
  }
  assert.deepEqual(hits, ["/scripted", "/scripted", "/blocked", "/blocked"], "each call read the page again");
  // An "enable JavaScript" shell is no readable text; a short page with a real sentence and a script is read.
  await assert.rejects(read({ url: `${base}/noscript` }), /no readable text: it builds its text with scripts/);
  const short = textOf(await read({ url: `${base}/short` }));
  assert.match(short, /We moved: see https:\/\/example\.org for the new docs\./);
  assert.match(short, /The page may build more of its text with scripts, which Sova's plain reader doesn't run\./);
  assert.doesNotMatch(short, /local search service/);
  await assert.rejects(read({ url: `${base}/scripted` }), /: the page has no readable text: it builds its text with scripts, which Sova's plain reader doesn't run\./);
  await assert.rejects(read({ url: `${base}/blocked` }), /: the site answered HTTP 403 \(it refuses automated readers\)\./);
  // Switched on but unable to start: its reason, and no "switch it on".
  const cant = { on: () => true, usable: () => true, search: async () => [], fetchPage: async () => Promise.reject(new Error("the local search service can't start: no container engine Sova can use: docker can't be used")) };
  await assert.rejects(read({ url: `${base}/scripted` }, { local: () => cant }), (e: Error) => {
    assert.match(e.message, /The local search service couldn't start \(no container engine Sova can use\), so it didn't read the page\. Stop here and tell the user that/);
    assert.doesNotMatch(e.message, /switch it on|can usually read/);
    return true;
  });
});

test("Exa's 429 sends the search to the local service when it is on, and fails plainly when not", async () => {
  const local = { on: () => true, usable: () => true, search: async () => [{ title: "Local", url: "https://l.example/", snippet: "" }], fetchPage: async () => ({ markdown: "", url: "" }) };
  const run = (over: Partial<WebDeps>) => (searchTool(owner, deps({ exaUrl: `${base}/mcp`, ...over })).execute as unknown as (i: string, p: unknown) => Promise<{ content: { text?: string }[] }>)("t", { query: "q" });
  assert.match(textOf(await run({ local: () => local })), /Exa was rate-limiting searches, so this came from the local search service\./);
  await assert.rejects(run({}), /rate-limiting \(too many requests\); try again shortly/);
  assert.equal(exaHits, 2);
});

test("Stop ends a Read at once", async () => {
  const stop = new AbortController();
  const p = read({ url: `http://127.0.0.1:${hangPort}/z` }, { readMs: 30_000 }, stop.signal);
  setTimeout(() => stop.abort(new Error("stop")), 50);
  const t = Date.now();
  await assert.rejects(p, /Read was stopped\./);
  assert.ok(Date.now() - t < 1_000);
});

test("a helper program's whole process group is killed when its call ends", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sova-web-kill-"));
  try {
    const stop = new AbortController();
    const p = runProgram("sh", ["-c", `sleep 30 & echo $! > ${dir}/pid; wait`], { signal: stop.signal });
    for (let i = 0; i < 200 && !existsSync(join(dir, "pid")); i++) await new Promise((r) => setTimeout(r, 10));
    const pid = Number(readFileSync(join(dir, "pid"), "utf8"));
    stop.abort(new Error("deadline"));
    await assert.rejects(p, /deadline/);
    let gone = false;
    for (let i = 0; i < 100 && !gone; i++) {
      try {
        process.kill(pid, 0);
        await new Promise((r) => setTimeout(r, 10));
      } catch {
        gone = true;
      }
    }
    assert.ok(gone, "the grandchild sleep was killed with its group");
    await assert.rejects(runProgram("sova-no-such-program", [], { signal: new AbortController().signal }), /isn't installed on this computer/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
