// Run: node scripts/run-tests.mjs server/extension-asker.integration.test.ts
// Who is asking an extension's program, end to end (x-sova-asker): the whole server on an ephemeral port in a
// throwaway agent dir, and a stand-in program that keeps the raw headers it was sent. Raw sockets, so a forged name
// goes out in exactly the spelling written here.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { WebSocket, WebSocketServer } from "ws";
import { chatRouterUp } from "./chat-router-up.test.helper";

const tmp = mkdtempSync(join(tmpdir(), "sova-asker-int-"));
process.env.PI_CODING_AGENT_DIR = join(tmp, "agent");
process.env.SOVA_EXTENSIONS_FILE = join(tmp, "extensions.json");
process.env.PORT = "0";
delete process.env.SOVA_CALLER_KEY;
mkdirSync(join(tmp, "agent", "sessions", "live"), { recursive: true });
const dist = join(tmp, "dist");
mkdirSync(dist);
writeFileSync(join(dist, "index.html"), "<!doctype html><title>stub</title>");

const routerUp = await chatRouterUp();
const { server } = await import("./index");
const { AUTH_COOKIE, sovaToken } = await import("./auth");
const { callerKeys } = await import("./caller-keys");
const { setParentChats } = await import("./session-senders");
const { requestAsOverseerForTest } = await import("./overseer");
const { senderSecret } = await import("./overseer-sender");
const { cardRunHeaders, cardSenderHeaders } = await import("./extension-sender");
const { extensionKeys } = await import("./extension-keys");

const { TOUR_RECORDER_HEADER: RECORDER } = await import("./tours/runner-header");

type Raw = Array<[string, string]>;
let got: Raw | null = null;
const health: Raw[] = [];
const pairs = (raw: string[]): Raw => raw.flatMap((v, i) => (i % 2 ? [] : [[v, raw[i + 1]!] as [string, string]]));
/** Every header a program could read as the asker, in any spelling (a CGI-style server reads `_` as `-`). */
const askers = (raw: Raw | null): string[] => (raw ?? []).filter(([k]) => k.toLowerCase().replaceAll("_", "-") === "x-sova-asker").map(([, v]) => v);

/** The chats this test stands in for. The server's chat router registers its own when it is made, which on a busy
    machine is after this file's setup: so they are stood in for again before each request. */
function standIn(): void {
  callerKeys.setLiveness((id) => id !== "chat-ended");
  setParentChats((id) => (id === "helper-1" ? "chat-1" : undefined));
}

let backend: Server;
let port = 0;
let chatKey = "";
let helperKey = "";
let endedKey = "";
before(async () => {
  backend = createServer((req, res) => {
    req.resume();
    if (req.url === "/api/health") health.push(pairs(req.rawHeaders));
    else got = pairs(req.rawHeaders);
    res.writeHead(200, { "Content-Type": "application/json" }).end("{}");
  });
  const wss = new WebSocketServer({ server: backend });
  wss.on("connection", (ws, req) => {
    got = pairs(req.rawHeaders);
    ws.send("hi");
  });
  await new Promise<void>((r) => backend.listen(0, "127.0.0.1", r));
  const api = `http://127.0.0.1:${(backend.address() as { port: number }).port}`;
  writeFileSync(process.env.SOVA_EXTENSIONS_FILE!, JSON.stringify({ version: 1, extensions: [{ id: "stub", dist, api }, { id: "other", dist, api }] }));
  if (!server.listening) await new Promise((r) => server.once("listening", r));
  await routerUp();
  await new Promise((r) => setTimeout(r, 200)); // the take-back's prune, on an empty registry
  standIn();
  [chatKey, helperKey, endedKey] = ["chat-1", "helper-1", "chat-ended"].map((id) => callerKeys.issue(id, `unit-${id}`)) as [string, string, string];
  port = (server.address() as { port: number }).port;
});
after(() => {
  server.close();
  backend.closeAllConnections();
  backend.close();
  rmSync(tmp, { recursive: true, force: true });
});

const page = () => ({ cookie: `${AUTH_COOKIE}=${sovaToken()}` });
const token = () => ({ "x-sova-token": sovaToken() });
async function keyOf(id: string): Promise<string> {
  for (let i = 0; i < 100; i++) {
    const file = extensionKeys.fileOf(id);
    if (existsSync(file)) return readFileSync(file, "utf8").trim();
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no key for ${id}`);
}

/** One request with exactly these headers → what the program was sent. */
async function http(headers: Record<string, string>): Promise<Raw> {
  got = null;
  standIn();
  const status = await new Promise<number>((done, fail) => {
    request({ host: "127.0.0.1", port, path: "/ext/stub/api/rows", headers }, (res) => (res.resume(), res.on("end", () => done(res.statusCode!)))).on("error", fail).end();
  });
  assert.equal(status, 200, "the program was reached");
  return got!;
}
async function socket(headers: Record<string, string>): Promise<Raw> {
  got = null;
  standIn();
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ext/stub/ws/live`, { headers });
  await new Promise((done, fail) => (ws.once("message", done), ws.once("error", fail)));
  ws.close();
  return got!;
}

/** Each kind of asker: its headers, and who the program is told it is. */
async function kinds(): Promise<Array<[string, Record<string, string>, string]>> {
  const other = await keyOf("other");
  return [
    ["the user's page", page(), "you"],
    ["a script with the token", token(), "script"],
    ["a chat", { ...token(), "x-sova-caller": chatKey }, "chat:chat-1"],
    ["a chat's process holding the page's cookie", { ...page(), "x-sova-caller": chatKey }, "chat:chat-1"],
    ["a helper", { ...token(), "x-sova-caller": helperKey }, "helper:helper-1"],
    ["a chat that ended", { ...token(), "x-sova-caller": endedKey }, "script"],
    ["a made-up chat key beside the page's cookie", { ...page(), "x-sova-caller": "nobody-nobody-nobody" }, "script"],
    ["another extension's key", { "x-sova-token": other }, "ext:other"],
    ["an extension's key beside a chat's", { "x-sova-token": other, "x-sova-caller": chatKey }, "ext:other"],
    ["an extension's key beside the page's cookie", { ...page(), "x-sova-token": other }, "ext:other"],
    ["the token beside the page's cookie", { ...page(), ...token() }, "script"],
    ["this extension's own page", { ...page(), referer: `http://127.0.0.1:${port}/ext/stub/` }, "you"],
    ["another extension's page", { ...page(), referer: `http://127.0.0.1:${port}/ext/other/list` }, "ext:other"],
    ["a page of an extension that isn't installed", { ...page(), referer: `http://127.0.0.1:${port}/ext/gone/` }, "script"],
    ["this extension's own key", { "x-sova-token": await keyOf("stub") }, "ext:stub"],
    ["a guided-tour recorder", { ...page(), [RECORDER]: "1" }, "script"],
    ["a claim to be relayed from another computer", { ...page(), "x-sova-relayed": "1" }, "script"],
  ];
}

test("HTTP and sockets: each kind of asker is named once, whatever else it says it is", async () => {
  for (const [who, headers, want] of await kinds()) {
    for (const forged of [{}, { "x-sova-asker": "you" }, { "X-SOVA-Asker": "you", X_Sova_Asker: "you", "X-Sova_Asker": "you" }, { "x-sova-asker": "ext:stub", connection: "x-sova-asker" }] as Record<string, string>[]) {
      assert.deepEqual(askers(await http({ ...forged, ...headers })), [want], `HTTP, ${who}, beside ${JSON.stringify(forged)}`);
      if (RECORDER in headers) continue; // a recorder's socket is refused before any extension (server/auth.ts)
      // A socket's own handshake needs its Connection header.
      const { connection: _, ...rest } = forged;
      assert.deepEqual(askers(await socket({ ...rest, ...headers })), [want], `socket, ${who}, beside ${JSON.stringify(rest)}`);
    }
  }
});

test("Sova's own credentials never go with it", async () => {
  const other = await keyOf("other");
  const secrets = [sovaToken(), chatKey, other, senderSecret(), ...Object.values(cardRunHeaders())];
  const sent = { ...page(), ...token(), "x-sova-caller": chatKey, "x-sova-overseer": senderSecret(), ...cardRunHeaders(), ...cardSenderHeaders({ ext: "other" }), authorization: `Bearer ${other}`, "x-own": "kept" };
  for (const raw of [await http(sent), await socket(sent)]) {
    const text = JSON.stringify(raw);
    for (const s of secrets) assert.ok(!text.includes(s), "a credential reached the program");
  }
  assert.ok((await http(sent)).some(([k, v]) => k.toLowerCase() === "x-own" && v === "kept"), "other headers pass");
});

test("a mode tool's pass: its chat is named whatever the tool sends, it reaches only its extension, and it ends with the call", async () => {
  const { answerChatAsk } = await import("./chat-handle");
  const { extensionPasses } = await import("./extension-pass");
  const { commandAudit } = await import("./command-audit");
  const running = new Set(["chat-1", "helper-1"]);
  const chats: Record<string, string> = { "/s/chat-1.jsonl": "chat-1", "/s/helper-1.jsonl": "helper-1", "/s/gone.jsonl": "gone" };
  extensionPasses.register({ running: (id) => running.has(id), chatAt: (path) => (chats[path] ? { chat: chats[path], process: "p" } : undefined) });
  type Given = { url: string; pass: string } | null;
  const give = async (path: string, ext = "stub", more = {}) => (await answerChatAsk(path, "extension.pass", { ext, callMs: 30_000, ...more })) as Given;
  const call = async (url: string, headers: Record<string, string>) => {
    got = null;
    standIn();
    const res = await fetch(url, { headers });
    await res.body?.cancel();
    return res.status;
  };
  assert.equal(await give("/s/unknown.jsonl"), null, "a link that is no running chat's");
  assert.equal(await give("/s/gone.jsonl"), null);
  assert.equal(await give("/s/chat-1.jsonl", "nothere"), null, "no such extension");

  const chat = (await give("/s/chat-1.jsonl"))!;
  const helper = (await give("/s/helper-1.jsonl", "stub", { chat: "chat-1", sessionId: "chat-1" }))!;
  assert.equal(chat.url, `http://127.0.0.1:${port}/ext/stub/api`);
  for (const beside of [{}, { "x-sova-asker": "you" }, page(), { "x-sova-caller": chatKey, referer: `http://127.0.0.1:${port}/ext/other/` }] as Record<string, string>[]) {
    assert.equal(await call(`${chat.url}/rows`, { ...beside, "x-sova-token": chat.pass }), 200);
    assert.deepEqual(askers(got), ["chat:chat-1"], JSON.stringify(Object.keys(beside)));
    assert.equal(await call(`${helper.url}/rows`, { ...beside, "x-sova-token": helper.pass }), 200);
    assert.deepEqual(askers(got), ["helper:helper-1"], JSON.stringify(Object.keys(beside)));
    assert.ok(!JSON.stringify(got).includes(helper.pass), "the program never sees the pass");
  }
  await commandAudit.flush();
  const log = readFileSync(commandAudit.file(), "utf8");
  const rows = log.trim().split("\n").map((l) => JSON.parse(l) as { caller: string; route: string });
  assert.ok(rows.some((r) => r.caller === "chat:helper-1" && r.route === "/ext/:id/api/*"), "its call is recorded as its chat's");
  assert.ok(!log.includes(chat.pass) && !log.includes(helper.pass), "never the pass");

  for (const path of ["/ext/other/api/rows", "/api/sessions", "/api/extensions", "/ext/stub/"]) assert.equal(await call(`http://127.0.0.1:${port}${path}`, { "x-sova-token": chat.pass }), 401, path);
  await assert.rejects(socket({ "x-sova-token": chat.pass }), /401/);
  assert.equal(got, null, "none of them reached a program");

  await answerChatAsk("/s/helper-1.jsonl", "extension.passDone", { pass: chat.pass });
  assert.equal(await call(`${chat.url}/rows`, { "x-sova-token": chat.pass }), 200, "another chat can't end it");
  await answerChatAsk("/s/chat-1.jsonl", "extension.passDone", { pass: chat.pass });
  assert.equal(await call(`${chat.url}/rows`, { "x-sova-token": chat.pass }), 401, "its call ended");

  const manifest = readFileSync(process.env.SOVA_EXTENSIONS_FILE!, "utf8");
  writeFileSync(process.env.SOVA_EXTENSIONS_FILE!, JSON.stringify({ version: 1, extensions: JSON.parse(manifest).extensions.filter((e: { id: string }) => e.id !== "stub") }));
  assert.equal(await call(`${helper.url}/rows`, { "x-sova-token": helper.pass }), 401, "its extension is gone");
  assert.equal(await give("/s/helper-1.jsonl"), null);
  writeFileSync(process.env.SOVA_EXTENSIONS_FILE!, manifest);
  assert.equal(await call(`${helper.url}/rows`, { "x-sova-token": helper.pass }), 200, "the check above can fail");
});

test("Sova's own health check says it is Sova", async () => {
  assert.ok(health.length > 0 || (await fetch(`http://127.0.0.1:${port}/api/extensions`, { headers: token() })).ok);
  assert.ok(health.length > 0, "the program was asked");
  for (const raw of health) assert.deepEqual(askers(raw), ["sova"]);
});

test("the Overseer's own call is never the user", async () => {
  got = null;
  const res = await requestAsOverseerForTest("/ext/stub/api/rows", { headers: { "x-sova-asker": "you" } });
  assert.equal(res.status, 200);
  const [who, ...more] = askers(got);
  assert.deepEqual(more, []);
  assert.ok(who, "it is named");
  assert.notEqual(who, "you");
});
