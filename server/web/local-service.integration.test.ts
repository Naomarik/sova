// The local search service end to end (§app.web-search/local-service), with real processes and a
// real socket: a stand-in container engine program (it answers the commands Sova runs and records
// them) and an HTTP stub on 127.0.0.1 speaking sharp-search's JSON-RPC (ping, search, fetch in parts).
// The lifecycle's edges are local-service.test.ts, in process.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { CONTAINER_NAME, LocalService } from "./local-service";

let server: Server;
let port = 0;
let hangSearch = false;
const PAGE = "x".repeat(50_000);

before(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const msg = JSON.parse(body) as { id: number; method: string; params: { name?: string; arguments?: { query?: string; url?: string; offset?: number } } };
      const reply = (result: unknown) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
      };
      if (req.url !== "/mcp") return void res.writeHead(404).end();
      if (msg.method === "ping") return reply({});
      const a = msg.params.arguments ?? {};
      if (msg.params.name === "search") {
        if (hangSearch) return; // never answers
        return reply({ content: [{ type: "text", text: `1. About ${a.query}\n   https://example.com/${a.query}\n   A page about it` }] });
      }
      const offset = a.offset ?? 0;
      const end = Math.min(PAGE.length, offset + 40_000);
      let text = PAGE.slice(offset, end);
      if (offset === 0) text = `# Example\nhttps://example.com/final\n\n${text}`;
      if (end < PAGE.length) text += `\n\n[Characters ${offset}-${end} of ${PAGE.length}. Use offset=${end} to continue]`;
      reply({ content: [{ type: "text", text }] });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});

after(() => {
  server.close();
  dropScratchAgentDir();
});

/** A stand-in engine program: its state and call log in JSON files beside it. */
function fakeEngine(name: string, opts: { hangBuild?: boolean } = {}) {
  const dir = scratchAgentDir;
  const state = join(dir, `${name}-state.json`);
  const log = join(dir, `${name}-calls.log`);
  const pidFile = join(dir, `${name}-build.pid`);
  const bin = join(dir, `${name}-engine.mjs`);
  writeFileSync(state, JSON.stringify({ image: false, container: null }));
  writeFileSync(log, "");
  writeFileSync(
    bin,
    `#!${process.execPath}
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(log)}, args.join(" ") + "\\n");
const s = JSON.parse(readFileSync(${JSON.stringify(state)}, "utf8"));
const save = () => writeFileSync(${JSON.stringify(state)}, JSON.stringify(s));
const out = (t) => process.stdout.write(t + "\\n");
const fail = (t) => { process.stderr.write(t + "\\n"); process.exit(1); };
switch (args[0]) {
  case "version": out("27.1.0"); break;
  case "container": s.container ? out(s.container.running + "|" + s.container.label) : fail("Error: No such container: ${CONTAINER_NAME}"); break;
  case "rm": s.container = null; save(); break;
  case "image": s.image ? out("sha256:1") : fail("Error: No such image"); break;
  case "build":
    if (${opts.hangBuild === true}) { writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000); break; }
    s.image = true; save(); out("built"); break;
  case "run": s.container = { running: true, label: args[args.indexOf("--label") + 1].split("=")[1] }; save(); out("c0ffee"); break;
  case "port": s.container ? out("127.0.0.1:${port}") : fail("no such container"); break;
  case "logs": break;
  default: fail("unknown " + args.join(" "));
}
`,
  );
  chmodSync(bin, 0o755);
  const settingsFile = join(dir, `${name}-settings.json`);
  const make = () => new LocalService({ engines: [{ kind: "docker", bin }], settingsFile: () => settingsFile, healthWaitMs: 5000 });
  return {
    make,
    calls: () => readFileSync(log, "utf8").trim().split("\n").filter(Boolean),
    state: () => JSON.parse(readFileSync(state, "utf8")) as { image: boolean; container: { running: boolean; label: string } | null },
    buildPid: () => (existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : null),
  };
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function until(check: () => boolean, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 25));
  }
}

test("on: built, started hardened at the first search, searched and read over HTTP; a restart adopts it; off removes it", async () => {
  const engine = fakeEngine("a");
  const svc = engine.make();
  await svc.setOn(true);
  await until(() => svc.stateNow().phase === "ready" && !svc.stateNow().busy);
  assert.equal(engine.state().image, true);
  assert.equal(engine.state().container, null);

  const hits = await svc.search("bun", 8, AbortSignal.timeout(10_000));
  assert.deepEqual(hits, [{ title: "About bun", url: "https://example.com/bun", snippet: "A page about it" }]);
  const run = engine.calls().find((c) => c.startsWith("run "))!;
  for (const flag of ["--read-only", "--tmpfs /tmp", "--cap-drop ALL", "--security-opt no-new-privileges", "--memory 512m", "-p 127.0.0.1::8080", "--pull=never", `--name ${CONTAINER_NAME}`]) assert.ok(run.includes(flag), `${flag} in: ${run}`);
  assert.ok(run.endsWith(" --http"));

  const page = await svc.fetchPage("https://example.com/start", AbortSignal.timeout(10_000));
  assert.equal(page.markdown, PAGE);
  assert.equal(page.title, "Example");
  assert.equal(page.url, "https://example.com/final");

  // A new server process (same settings file) adopts the running container.
  const runs = engine.calls().filter((c) => c.startsWith("run ")).length;
  const restarted = engine.make();
  await restarted.search("deno", 8, AbortSignal.timeout(10_000));
  assert.equal(engine.calls().filter((c) => c.startsWith("run ")).length, runs);
  assert.equal(restarted.stateNow().phase, "running");

  await restarted.setOn(false);
  assert.equal(engine.state().container, null);
  await assert.rejects(restarted.search("bun", 8, AbortSignal.timeout(1000)), /is off/);
});

test("a caller's deadline ends a call the service never answers, at once", async () => {
  const engine = fakeEngine("b");
  const svc = engine.make();
  await svc.setOn(true);
  await svc.search("warm", 8, AbortSignal.timeout(10_000));
  hangSearch = true;
  try {
    const started = Date.now();
    await assert.rejects(svc.search("slow", 8, AbortSignal.timeout(300)));
    assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`);
  } finally {
    hangSearch = false;
    await svc.setOn(false);
  }
});

test("turning it off kills a build that is still running", async () => {
  const engine = fakeEngine("c", { hangBuild: true });
  const svc = engine.make();
  await svc.setOn(true);
  await until(() => engine.buildPid() !== null);
  const pid = engine.buildPid()!;
  assert.ok(alive(pid));
  assert.equal(svc.stateNow().phase, "building");
  await svc.setOn(false);
  await until(() => !alive(pid));
  assert.equal(svc.stateNow().phase, "off");
});
