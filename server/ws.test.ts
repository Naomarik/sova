// Run: pnpm test -- server/ws.test.ts. The chat socket's own decisions (server/ws.ts) that need no
// real socket: which `?have=` it takes (§chat.transcript/instant-open), what a pane that sent while
// its chat was opening is told when the chat doesn't open, what a frame that isn't one hears, and
// how much a socket may leave waiting while its chat opens. The chat router is a stand-in.
import { dropScratchAgentDir, scratchAgentDir } from "./testing/scratch-agent-dir"; // first: before any product module
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ChatClient, ChatHandle } from "./chat-handle";
import { HAVE_MAX_CHARS } from "../shared/protocol";
import { CHAT_FRAME_MAX_BYTES, CHAT_HOLD_FULL_OTHER_TEXT, CHAT_HOLD_FULL_TEXT } from "../shared/chat-frame";

const { haveOf, heldRefusals, handleChat, readChatFrame, earlyFullRefusal, NOT_A_FRAME_TEXT, NOT_JSON_TEXT } = await import("./ws");
const { setChatRouter } = await import("./chat-handle");
const { listGeneration } = await import("./list-generation");
const { getDraft } = await import("./drafts");

const sessionsDir = join(scratchAgentDir, "sessions", "--tmp-ws--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });
after(() => {
  setChatRouter(null);
  dropScratchAgentDir();
});

test("haveOf: only on a `?tail=rest` socket, never empty or longer than HAVE_MAX_CHARS", () => {
  const pull = { tail: true as const, pull: true as const, prefetch: false };
  assert.equal(haveOf(new URLSearchParams("have=a1%3A0"), pull), "a1:0");
  assert.equal(haveOf(new URLSearchParams("have="), pull), undefined);
  assert.equal(haveOf(new URLSearchParams(""), pull), undefined);
  assert.equal(haveOf(new URLSearchParams(`have=${"x".repeat(HAVE_MAX_CHARS + 1)}`), pull), undefined);
  assert.equal(haveOf(new URLSearchParams("have=a1"), { tail: true, pull: false }), undefined);
  assert.equal(haveOf(new URLSearchParams("have=a1"), { tail: false }), undefined);
});

test("heldRefusals: each prompt and steer the pane sent while its chat was opening is refused back to it, by its id", () => {
  const out = heldRefusals([
    { type: "prompt", text: "first", clientId: "c1" },
    { type: "abort" },
    { type: "steer", text: "second", clientId: "c2" },
    { type: "prompt", text: "no id" },
  ]);
  assert.deepEqual(
    out.map((m) => (m.type === "error" ? [m.code, (m as { clientId?: string }).clientId] : m.type)),
    [["refused", "c1"], ["refused", "c2"], ["refused", undefined]],
  );
});

test("readChatFrame: a frame passes as it is; anything else gets a plain error reply, never a frame", () => {
  assert.deepEqual(readChatFrame(JSON.stringify({ type: "prompt", text: "hi" })), { msg: { type: "prompt", text: "hi" } });
  assert.deepEqual(readChatFrame(Buffer.from('{"type":"some_new_kind"}')), { msg: { type: "some_new_kind" } });
  for (const raw of ["null", "7", '"prompt"', "[]", '[{"type":"prompt"}]', "{}", '{"type":3}']) {
    assert.deepEqual(readChatFrame(raw), { reply: { type: "error", code: "internal", message: NOT_A_FRAME_TEXT } }, raw);
  }
  for (const raw of ["", "{", "nope"]) assert.deepEqual(readChatFrame(raw), { reply: { type: "error", code: "internal", message: NOT_JSON_TEXT } }, raw);
});

test("earlyFullRefusal: a send is refused back by its id with its own sentence; anything else hears a plain error naming no send", () => {
  assert.deepEqual(earlyFullRefusal({ type: "prompt", text: "x", clientId: "c1" }), { type: "error", code: "refused", message: CHAT_HOLD_FULL_TEXT, clientId: "c1" });
  assert.deepEqual(earlyFullRefusal({ type: "steer", text: "x", clientId: "c2" }), { type: "error", code: "refused", message: CHAT_HOLD_FULL_TEXT, clientId: "c2" });
  assert.deepEqual(earlyFullRefusal({ type: "shell", command: "ls", clientId: "c3" } as never), { type: "shell_refused", clientId: "c3", reason: "unavailable", message: CHAT_HOLD_FULL_TEXT });
  // Never an id-less "refused": the page reads that as every unanswered send handed back.
  assert.deepEqual(earlyFullRefusal({ type: "set_model", ref: "a/b" } as never), { type: "error", code: "internal", message: CHAT_HOLD_FULL_OTHER_TEXT });
  assert.notEqual(CHAT_HOLD_FULL_TEXT, (heldRefusals([{ type: "prompt", text: "x", clientId: "c" }])[0] as { message: string }).message, "not the restarting sentence");
  // The sentences name the cap the constant holds.
  const mb = `over ${CHAT_FRAME_MAX_BYTES / (1024 * 1024)} MB`;
  assert.ok(CHAT_HOLD_FULL_TEXT.includes(mb) && CHAT_HOLD_FULL_OTHER_TEXT.includes(mb));
});

// ─── A chat socket on a stand-in socket and chat ────────────────────────────────────────────────

let seq = 0;
/** A session path, a socket that records what it is sent, and a chat that opens when told. */
function rig() {
  const id = `ws-test-${++seq}`;
  const path = join(sessionsDir, `2026-12-01T00-00-00-000Z_${id}.jsonl`);
  const sent: Record<string, unknown>[] = [];
  const sock = Object.assign(new EventEmitter(), {
    readyState: 1,
    OPEN: 1,
    send: (json: string) => void sent.push(JSON.parse(json)),
    close() {
      sock.readyState = 3;
      sock.emit("close");
    },
  });
  const got: unknown[] = [];
  const chat = { attach: (_c: ChatClient) => {}, detach: (_c: ChatClient) => {}, clientMessage: (_c: ChatClient, msg: unknown) => void got.push(msg) } as unknown as ChatHandle;
  let open!: () => void;
  const opened = new Promise<ChatHandle>((resolve) => (open = () => resolve(chat)));
  setChatRouter({ ready: async () => {}, get: () => undefined, all: () => [], acquire: () => opened, close: async () => false });
  const done = handleChat(sock as never, path, false, { tail: true, pull: true, prefetch: false }, 2, undefined, { viewer: false });
  const say = (frame: unknown) => sock.emit("message", Buffer.from(typeof frame === "string" ? frame : JSON.stringify(frame)));
  return { id, sock, sent, got, open, done, say };
}

test("a frame that is null, an array or a number hears why and changes nothing: no listing rebuilt, nothing to the chat", async () => {
  const r = rig();
  const before = listGeneration();
  for (const raw of ["null", "[]", "42"]) r.say(raw);
  assert.deepEqual(r.sent, [0, 1, 2].map(() => ({ type: "error", code: "internal", message: NOT_A_FRAME_TEXT })));
  assert.equal(listGeneration(), before, "sessionsChanged() not called");
  r.open();
  await r.done;
  r.say("null");
  assert.equal(r.sent.length, 4, "the same once the chat is open");
  assert.deepEqual(r.got, []);
  r.sock.close();
});

test("while the chat opens, sends wait up to the cap in all; the one that would pass it is refused back by its id, the rest go on in order", async () => {
  const r = rig();
  const big = "x".repeat(CHAT_FRAME_MAX_BYTES / 2);
  const first = { type: "prompt", text: big, clientId: "c1" };
  const over = { type: "prompt", text: big, clientId: "c2" }; // first + over (with their JSON) pass the cap
  const small = { type: "steer", text: "small", clientId: "c3" };
  r.say(first);
  r.say(over);
  r.say(small);
  assert.deepEqual(r.sent, [{ type: "error", code: "refused", message: CHAT_HOLD_FULL_TEXT, clientId: "c2" }]);
  r.open();
  await r.done;
  assert.deepEqual((r.got as { clientId: string }[]).map((m) => m.clientId), ["c1", "c3"]);
  // Once the chat is open, nothing waits: a send at the cap goes straight on.
  r.say({ type: "prompt", text: big, clientId: "c4" });
  assert.equal((r.got.at(-1) as { clientId: string }).clientId, "c4");
  r.sock.close();
});

test("a Stop on a waiting send gives its room back: the next send of the same size fits", async () => {
  const r = rig();
  const big = "z".repeat(CHAT_FRAME_MAX_BYTES / 2);
  r.say({ type: "prompt", text: big, clientId: "c1" });
  r.say({ type: "queue_remove", id: "q1", itemId: "c1" });
  r.say({ type: "prompt", text: big, clientId: "c2" }); // fits only because c1's bytes went with it
  r.say({ type: "prompt", text: "small", clientId: "c3" });
  assert.deepEqual(r.sent.map((m) => m.type), ["queue_removed"], "nothing refused");
  r.open();
  await r.done;
  assert.deepEqual((r.got as { clientId: string }[]).map((m) => m.clientId), ["c2", "c3"]);
  r.sock.close();
});

test("a send refused for room on a socket already gone (POSTed frames) comes back as the session's draft", async () => {
  const r = rig();
  r.sock.readyState = 3; // gone: deliverFrames' stand-in, frames emitted before its close
  const big = "y".repeat(CHAT_FRAME_MAX_BYTES / 2);
  r.say({ type: "prompt", text: big, clientId: "c1" });
  r.say({ type: "prompt", text: "the second one", clientId: "c2" });
  r.say({ type: "prompt", text: `third ${big}`, clientId: "c3" });
  r.sock.emit("close");
  assert.equal(getDraft(r.id)?.text, `third ${big}`);
  r.open();
  await r.done;
  assert.deepEqual((r.got as { clientId: string }[]).map((m) => m.clientId), ["c1", "c2"]);
});

// ─── A slow start: the tab is told why, once, and the socket is never retried ───────────────────

/** A chat socket on a stand-in socket whose chat opens when told, recording sends and the close. */
function slowRig(hold: () => { step: string; max: number; cores: number } | null) {
  const id = `ws-slow-${++seq}`;
  const path = join(sessionsDir, `2026-12-01T00-00-00-000Z_${id}.jsonl`);
  const sent: Record<string, unknown>[] = [];
  const closed: { code?: number } = {};
  const sock = Object.assign(new EventEmitter(), {
    readyState: 1,
    OPEN: 1,
    send: (json: string) => void sent.push(JSON.parse(json)),
    close(code?: number) {
      closed.code = code;
      sock.readyState = 3;
      sock.emit("close");
    },
  });
  let open!: () => void;
  const opened = new Promise<ChatHandle>((resolve) => (open = () => resolve({ attach() {}, detach() {}, clientMessage() {} } as unknown as ChatHandle)));
  setChatRouter({ ready: async () => {}, get: () => undefined, all: () => [], acquire: () => opened, close: async () => false });
  const note = { ms: 30, every: 10, hold };
  return { id, path, sent, closed, sock, open, note };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("a start that outlives the slow mark while a merge queue step holds the agents: one start_slow, from the moment the hold begins", async () => {
  const { handleChat, slowStartNote } = await import("./ws");
  const saved = { ...slowStartNote };
  try {
    let held: { step: string; max: number; cores: number } | null = null;
    const r = slowRig(() => held);
    slowStartNote.ms = r.note.ms;
    slowStartNote.every = r.note.every;
    slowStartNote.hold = r.note.hold;
    const done = handleChat(r.sock as never, r.path, false, { tail: true, pull: true, prefetch: false }, 2, undefined, { viewer: true });
    await wait(90);
    assert.deepEqual(r.sent.filter((m) => m.type === "start_slow"), [], "no hold: nothing to say");
    held = { step: "run_1", max: 28, cores: 21 }; // the hold begins well into the start
    await wait(90);
    assert.equal(r.sent.filter((m) => m.type === "start_slow").length, 1, "said once, without waiting for the 5 s mark again");
    r.open();
    await done;
    assert.equal(r.sent.filter((m) => m.type === "start_slow").length, 1, "the open ends it");
    r.sock.close();
  } finally {
    Object.assign(slowStartNote, saved);
  }
});

test("a start that opens before the slow mark says nothing, hold or no hold", async () => {
  const { handleChat, slowStartNote } = await import("./ws");
  const saved = { ...slowStartNote };
  try {
    const r = slowRig(() => ({ step: "run_1", max: 28, cores: 21 }));
    slowStartNote.ms = r.note.ms;
    slowStartNote.every = r.note.every;
    slowStartNote.hold = r.note.hold;
    const done = handleChat(r.sock as never, r.path, false, { tail: true, pull: true, prefetch: false }, 2, undefined, { viewer: true });
    r.open();
    await done;
    await wait(90);
    assert.deepEqual(r.sent.filter((m) => m.type === "start_slow"), []);
    r.sock.close();
  } finally {
    Object.assign(slowStartNote, saved);
  }
});

test("a start that was only slow closes with a code the page never reconnects on, and says why first", async () => {
  const { handleChat } = await import("./ws");
  const { SlowStartError } = await import("./chat-runtime/start-budget");
  const { CHAT_SLOW_START_CLOSE_CODE } = await import("../shared/protocol");
  const id = `ws-slow-${++seq}`;
  const path = join(sessionsDir, `2026-12-01T00-00-00-000Z_${id}.jsonl`);
  const sent: Record<string, unknown>[] = [];
  const closed: { code?: number } = {};
  const sock = Object.assign(new EventEmitter(), { readyState: 1, OPEN: 1, send: (json: string) => void sent.push(JSON.parse(json)), close(code?: number) { closed.code = code; sock.readyState = 3; } });
  setChatRouter({ ready: async () => {}, get: () => undefined, all: () => [], acquire: async () => { throw new SlowStartError("Its process was still starting after 60 s.", { chatId: id, unit: "u", pid: 1, seconds: 60, answeredAfter: 0, stuck: null, holding: true, cores: 21 }); }, close: async () => false });
  await handleChat(sock as never, path, false, { tail: true, pull: true, prefetch: false }, 2, undefined, { viewer: true });
  assert.equal(closed.code, CHAT_SLOW_START_CLOSE_CODE, "one budget: the page's own retry is next");
  assert.deepEqual(sent.map((m) => m.type), ["error"]);
  assert.equal((sent[0] as { message: string }).message, "Its process was still starting after 60 s.");
});
