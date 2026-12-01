// The message caps on Sova's own sockets (server/ws.ts), over real sockets: /ws/chat takes one chat message
// up to CHAT_FRAME_MAX_BYTES and closes 1009 past it; every read-only /ws/watch socket (?feed=sessions, ?feed=llm,
// ?path=) closes 1009 past WATCH_FRAME_MAX_BYTES, on a server of its own (a socket keeps the first cap it gets).
// Both on the main listener (a whole hermetic server, as the service runs) and on the dial-out stream server
// (upgradeSovaStreamSocket, in process, fed a plain Duplex as server/mesh/lan.ts feeds it an HTTP/2 stream).
// The frame rules that need no socket: server/ws.test.ts.
import { dropScratchAgentDir, scratchAgentDir } from "./testing/scratch-agent-dir"; // first: before any product module
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { createServer as createNetServer, type AddressInfo, type Server as NetServer } from "node:net";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { WebSocket } from "ws";
import { CHAT_FRAME_MAX_BYTES, WATCH_FRAME_MAX_BYTES } from "../shared/chat-frame";
import type { ChatClient, ChatHandle } from "./chat-handle";
import { MESSAGE_TOO_BIG } from "./runtime-quirks";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";

const { upgradeSovaStreamSocket } = await import("./ws");
const { setChatRouter } = await import("./chat-handle");
const { feedStream, socketDuplex } = await import("./mesh/lan-reverse");

/** A chat frame of exactly `bytes` bytes (a kind no chat knows, which passes through as any frame does). */
function frameOf(bytes: number): string {
  const head = '{"type":"x_pad","pad":"';
  const tail = '"}';
  return head + "x".repeat(bytes - head.length - tail.length) + tail;
}

/** A pi session file under `sessionsDir`, as resolveSessionPath accepts one. */
function sessionFile(sessionsDir: string, name: string): string {
  const dir = join(sessionsDir, "--tmp-message-limit--");
  mkdirSync(dir, { recursive: true });
  const id = `00000000-0000-4000-8000-${String(name).padStart(12, "0")}`;
  const file = join(dir, `2026-12-01T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(file, JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-12-01T00:00:00.000Z", cwd: "/tmp" }) + "\n");
  return file;
}

/** How Bun's shim server ends a socket whose message passes its own 16 MiB ceiling (no close frame). */
const BUN_CEILING_CLOSE = 1006;

const opened = (ws: WebSocket) => new Promise<void>((resolve, reject) => ws.once("open", () => resolve()).once("error", reject));
const closed = (ws: WebSocket) => new Promise<number>((resolve) => ws.once("close", (code: number) => resolve(code)));

/** Open `url`, send `payload`, then a ping: "read" when the pong comes back first (the server reads frames in order,
    so it read the payload and kept the socket), else the code the socket closed with. */
async function afterSending(url: string, payload: string, headers: Record<string, string> = {}): Promise<number | "read"> {
  const c = new WebSocket(url, { headers, maxPayload: 2 * CHAT_FRAME_MAX_BYTES });
  c.on("error", () => {});
  await opened(c);
  const outcome = Promise.race([closed(c), new Promise<"read">((resolve) => c.once("pong", () => resolve("read")))]);
  c.send(payload);
  c.ping();
  const out = await outcome;
  c.terminate();
  return out;
}

/** The read-only routes, by name: each a /ws/watch route for a session file at `path`. */
const WATCH_ROUTES: [string, (path: string) => string][] = [
  ["?feed=sessions", () => "/ws/watch?feed=sessions"],
  ["?feed=llm", () => "/ws/watch?feed=llm"],
  ["?path=", (path) => `/ws/watch?path=${encodeURIComponent(path)}`],
];

describe("the main listener (a hermetic server)", () => {
  let s: HermeticServer;
  let ws = "";
  let path = "";
  const auth = () => ({ "x-sova-token": s.token });
  before(async () => {
    s = await startHermeticServer();
    ws = s.base.replace("http:", "ws:");
    // A real chat (the stand-in model's), so its socket opens as a page's does.
    const made = await fetch(`${s.base}/api/sessions`, { method: "POST", headers: { ...auth(), "content-type": "application/json" }, body: JSON.stringify({ cwd: s.work }) });
    path = ((await made.json()) as { path: string }).path;
  });
  after(async () => {
    await s?.stop();
  });

  test("/ws/chat: a message of exactly the cap is read; one byte over ends the socket (1009, or 1006 at Bun's own ceiling)", async () => {
    const chat = `${ws}/ws/chat?path=${encodeURIComponent(path)}`;
    assert.equal(await afterSending(chat, frameOf(CHAT_FRAME_MAX_BYTES), auth()), "read");
    // Bun's shim server drops anything over 16 MiB itself, before JS sees it, with 1006 (docs/bun-quirks.md
    // ws-max-payload), which is why the cap is 16 MiB; on Node our cap closes it with 1009.
    const over = await afterSending(chat, frameOf(CHAT_FRAME_MAX_BYTES + 1), auth());
    assert.ok(over === MESSAGE_TOO_BIG || over === BUN_CEILING_CLOSE, `closed ${over}`);
    // The server is fine after it: the next socket reads a message at the cap.
    assert.equal(await afterSending(chat, frameOf(CHAT_FRAME_MAX_BYTES), auth()), "read");
  });

  test("/ws/chat: a prompt over the cap never reaches the chat; one sent after it does", async () => {
    const chat = `${ws}/ws/chat?path=${encodeURIComponent(path)}`;
    const head = "BIG-PROMPT-MARKER ";
    const big = JSON.stringify({ type: "prompt", text: head + "x".repeat(CHAT_FRAME_MAX_BYTES), clientId: "big" });
    const over = await afterSending(chat, big, auth());
    assert.notEqual(over, "read");
    // A second socket's prompt is taken (send_ack) and written; the big one, sent first, is nowhere in the file.
    const c = new WebSocket(chat, { headers: auth() });
    c.on("error", () => {});
    const acked = new Promise<void>((resolve) => c.on("message", (m: Buffer) => JSON.parse(String(m)).type === "send_ack" && resolve()));
    await opened(c);
    c.send(JSON.stringify({ type: "prompt", text: "the small one", clientId: "small" }));
    await acked;
    const end = Date.now() + 30_000;
    while (!readFileSync(path, "utf8").includes("the small one")) {
      if (Date.now() > end) assert.fail("the small prompt was never written");
      await new Promise((r) => setTimeout(r, 100));
    }
    c.terminate();
    assert.equal(readFileSync(path, "utf8").includes(head.trim()), false, "the oversized prompt reached the chat");
  });

  for (const [name, route] of WATCH_ROUTES) {
    test(`/ws/watch${name}: 4 KiB is read, a 5 KB message closes 1009`, async () => {
      const url = `${ws}${route(path)}`;
      assert.equal(await afterSending(url, "x".repeat(WATCH_FRAME_MAX_BYTES), auth()), "read");
      assert.equal(await afterSending(url, "x".repeat(5000), auth()), MESSAGE_TOO_BIG);
    });
  }
});

describe("the dial-out stream server (upgradeSovaStreamSocket)", () => {
  const sessionsDir = join(scratchAgentDir, "sessions");
  mkdirSync(join(sessionsDir, "live"), { recursive: true });
  const path = sessionFile(sessionsDir, "2");
  const got: unknown[] = [];
  let tcp: NetServer;
  let inner: Server;
  let ws = "";
  before(async () => {
    const chat = { attach: (_c: ChatClient) => {}, detach: (_c: ChatClient) => {}, clientMessage: (_c: ChatClient, msg: unknown) => void got.push(msg) } as unknown as ChatHandle;
    setChatRouter({ ready: async () => {}, get: () => undefined, all: () => [], acquire: async () => chat, close: async () => false });
    // Never listened: each TCP connection reaches it as a plain Duplex, as an HTTP/2 stream does (server/mesh/lan.ts).
    inner = createServer();
    inner.on("upgrade", upgradeSovaStreamSocket);
    tcp = createNetServer((sock) => feedStream(inner, socketDuplex(sock)));
    await new Promise<void>((r) => tcp.listen(0, "127.0.0.1", r));
    ws = `ws://127.0.0.1:${(tcp.address() as AddressInfo).port}`;
  });
  after(() => {
    tcp?.close();
    setChatRouter(null);
    dropScratchAgentDir();
  });

  test("/ws/chat: a message of exactly the cap reaches the chat; one byte over closes 1009 and reaches nothing", async () => {
    const chat = `${ws}/ws/chat?path=${encodeURIComponent(path)}`;
    assert.equal(await afterSending(chat, frameOf(CHAT_FRAME_MAX_BYTES)), "read");
    assert.equal(got.length, 1);
    assert.equal(await afterSending(chat, frameOf(CHAT_FRAME_MAX_BYTES + 1)), MESSAGE_TOO_BIG);
    assert.equal(got.length, 1, "the oversized frame never reached the chat");
  });

  test("/ws/watch?path=: 4 KiB is read, a 5 KB message closes 1009", async () => {
    const url = `${ws}/ws/watch?path=${encodeURIComponent(path)}`;
    assert.equal(await afterSending(url, "x".repeat(WATCH_FRAME_MAX_BYTES)), "read");
    assert.equal(await afterSending(url, "x".repeat(5000)), MESSAGE_TOO_BIG);
  });
});
