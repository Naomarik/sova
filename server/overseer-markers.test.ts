// Run: npx tsx --test server/overseer-markers.test.ts (or npm test). Uses a throwaway
// PI_CODING_AGENT_DIR and cwd in the OS temp dir; ~/.pi is never read or written.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { OVERSEER_DIALOG_ANSWER_ENTRY, OVERSEER_ENTRY, OVERSEER_SENT_ENTRY, type ChatServerMessage } from "../shared/protocol";
import { piSession } from "./harness/pi/testing/handle";
import { newestUserMessage } from "../pi-config/extensions/worktrees/landing.ts";
import { until as waitUntil } from "./test-wait";

const agentDir = realpathSync(mkdtempSync(join(tmpdir(), "sova-overseer-markers-")));
// A hosted runtime can still write here after after() ran (pi's catalogs, usage cache): exit is last.
process.on("exit", () => rmSync(agentDir, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = agentDir;
const sessionsDir = join(agentDir, "sessions", "--tmp-overseer--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
const cwd = join(agentDir, "cwd");
mkdirSync(cwd, { recursive: true });

await import("./testing/in-process-chats"); // chats open in this process (the server hosts none)
const { acquireChat, BusyError, disposeAllChats, isOverseerFile, REWIND_ENTRY, resolveRegenerate } = await import("./chat-manager");
// fd and rg in-process (server/search-tools-fake.ts; overseer-file-tools.integration.test.ts runs the real ones).
(await import("./overseer-file-tools")).setSearchSpawnForTest((await import("./search-tools-fake")).fakeSearchSpawn());
const { normalizeEntries, normalizeEntry } = await import("./transcript");
const { historyOf, readBranch } = await import("./harness/pi/reader");
const { newestUserMessageIn } = await import("./merge-queue/typed-word");
const { canonicalPath } = await import("./paths");
const { getSessionSummary } = await import("./sessions-index");
// Registers the Overseer runtime loadout with chat-manager, as index.ts does.
const overseer = await import("./overseer");
const sessionPrompt = await import("./session-prompt");
const { writeOverseerState } = await import("./overseer-store");

after(async () => {
  await disposeAllChats();
  rmSync(agentDir, { recursive: true, force: true });
});

const user = (id: string, parentId: string | null, text: string) => ({
  type: "message",
  id,
  parentId,
  timestamp: "2026-09-20T00:00:00.000Z",
  message: { role: "user", content: [{ type: "text", text }], timestamp: 0 },
});
const assistant = (id: string, parentId: string, text: string) => ({
  type: "message",
  id,
  parentId,
  timestamp: "2026-09-20T00:00:01.000Z",
  message: {
    role: "assistant",
    content: [{ type: "text", text }],
    provider: "anthropic",
    model: "claude-opus-5",
    api: "anthropic-messages",
    stopReason: "stop",
    timestamp: 0,
    usage: { input: 100, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 110, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  },
});
const sent = (id: string, parentId: string, targetId: string) => ({
  type: "custom",
  id,
  parentId,
  timestamp: "2026-09-20T00:00:00.500Z",
  customType: OVERSEER_SENT_ENTRY,
  data: { v: 1, targetId, overseerId: "ov" },
});

describe("marker entries in the transcript", () => {
  test("a sent marker is an info row with no text, pointing at its user row; the user row itself is untouched", () => {
    const items = normalizeEntries([user("u1", null, "run the tests"), sent("m1", "u1", "u1"), assistant("a1", "m1", "ok")]);
    const marker = items.find((i) => i.id === "m1");
    assert.deepEqual({ kind: marker?.kind, text: marker?.text, mark: marker?.overseerMark }, { kind: "info", text: undefined, mark: { kind: "sent", targetId: "u1" } });
    const u = items.find((i) => i.id === "u1");
    assert.equal(u?.kind, "user");
    assert.equal(u?.text, "run the tests");
  });

  test("a dialog answer is the machine row 'Overseer chose: X'", () => {
    const [row] = normalizeEntry({ type: "custom", id: "d1", customType: OVERSEER_DIALOG_ANSWER_ENTRY, data: { v: 1, title: "Overwrite?", answer: "Yes" } });
    assert.equal(row?.kind, "info");
    assert.equal(row?.text, "Overseer chose: Yes");
    assert.deepEqual(row?.overseerMark, { kind: "dialog-answer", title: "Overwrite?", answer: "Yes" });
  });

  test("the Overseer marker itself renders nothing; a sent marker without a target renders nothing", () => {
    assert.deepEqual(normalizeEntry({ type: "custom", id: "o", customType: OVERSEER_ENTRY, data: { v: 1 } }), []);
    assert.deepEqual(normalizeEntry({ type: "custom", id: "s", customType: OVERSEER_SENT_ENTRY, data: { v: 1 } }), []);
  });

  test("regenerating the reply to an Overseer-sent message walks back past the marker to that message", () => {
    const branch = [user("u1", null, "run the tests"), sent("m1", "u1", "u1"), assistant("a1", "m1", "ok")];
    const r = resolveRegenerate(historyOf(branch), "a1:0");
    assert.deepEqual(r, { ok: true, userId: "u1", text: "run the tests" });
  });
});

describe("rewind on an Overseer-sent user row (real runtime)", () => {
  test("rewinding to the marked message behaves exactly as on any user turn, and survives a reopen", async () => {
    const path = canonicalPath(join(sessionsDir, "2026-09-20T00-00-00-000Z_ovs1.jsonl"));
    const header = { type: "session", version: 3, id: "ovs1", timestamp: "2026-09-20T00:00:00.000Z", cwd };
    const entries = [user("u1", null, "first ask"), assistant("a1", "u1", "first answer"), user("u2", "a1", "sent by the overseer"), sent("m2", "u2", "u2"), assistant("a2", "m2", "second answer")];
    writeFileSync(path, [header, ...entries].map((e) => JSON.stringify(e)).join("\n") + "\n");

    const chat = await acquireChat(path, true);
    const got: ChatServerMessage[] = [];
    const me = { send: (m: ChatServerMessage) => void got.push(m) };
    chat.attach(me);
    const hello = got.find((m) => m.type === "hello") as Extract<ChatServerMessage, { type: "hello" }>;
    assert.ok(hello.items.some((i) => i.overseerMark?.kind === "sent" && i.overseerMark.targetId === "u2"));
    got.length = 0;

    chat.handle(me, { type: "rewind", id: "r1", entryId: "u2" });
    await waitUntil(() => got.some((m) => m.type === "rewound" || m.type === "rewind_refused"));
    assert.deepEqual(got.at(-1), { type: "rewound", id: "r1", entryId: "u2", editorText: "sent by the overseer" });

    const lines = readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const last = lines.at(-1);
    assert.equal(last.customType, REWIND_ENTRY);
    assert.deepEqual(last.data, { targetId: "u2", fromLeafId: "a2" });
    // The new branch reaches a1 and never the marked message or its marker (the open-time appends
    // flushed before the rewind marker may sit between).
    const byId = new Map(lines.map((e) => [e.id, e]));
    const ancestry: string[] = [];
    for (let e = byId.get(last.parentId); e; e = byId.get(e.parentId)) ancestry.push(e.id);
    assert.ok(ancestry.includes("a1") && !ancestry.includes("u2") && !ancestry.includes("m2"), ancestry.join(" <- "));

    await disposeAllChats();
    const reopened = await acquireChat(path, true);
    const again: ChatServerMessage[] = [];
    reopened.attach({ send: (m) => void again.push(m) });
    const h2 = again.find((m) => m.type === "hello") as Extract<ChatServerMessage, { type: "hello" }>;
    assert.deepEqual(h2.items.filter((i) => i.kind === "user" || i.kind === "assistant-text").map((i) => i.id), ["u1", "a1:0"]);
    assert.ok(!h2.items.some((i) => i.overseerMark), "the marker went with its message");
  });
});

describe("the Overseer file", () => {
  test("ensureOverseer makes one marked file, hidden by its summary flag, and returns the same one after", async () => {
    const first = await overseer.ensureOverseer();
    const again = await overseer.ensureOverseer();
    assert.equal(again.path, first.path);
    const lines = readFileSync(first.path, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(lines[1].customType, OVERSEER_ENTRY);
    assert.equal((await getSessionSummary(first.path))?.overseer, true);
    assert.equal(overseer.hasOverseerMarker(first.path), true);
  });

  test("its runtime gets only the allowlisted tools and the Overseer prompt, appended", async () => {
    const { path } = await overseer.ensureOverseer();
    const chat = await acquireChat(path);
    assert.equal(chat.overseer, true);
    assert.ok(isOverseerFile(chat.harness));
    const active = piSession(chat).getActiveToolNames();
    assert.ok(active.includes("sova_attention") && active.includes("sova_card"), active.join(","));
    assert.ok(!active.includes("bash"), "bash must not be active");
    for (const t of ["write", "edit"]) assert.ok(active.includes(t), `${t} is active (guarded, §app.overseer/tools)`);
    // Its memory is on by default: its recall tools, zoom, date and recall, are active too.
    assert.ok(active.every((n) => n.startsWith("sova_") || ["read", "grep", "find", "ls", "write", "edit", "wake_nudge", "zoom", "date", "recall", "spec_lookup"].includes(n)), active.join(","));
    for (const t of ["zoom", "date"]) assert.ok(active.includes(t), `${t} is active while its memory is on`);
    assert.match(piSession(chat).systemPrompt, /You are the one Overseer/);
  });

  test("its read/grep/find/ls refuse secret files; an ordinary session's are pi's own", async () => {
    const { SECRET_REFUSAL } = await import("./overseer-deny");
    writeFileSync(join(agentDir, "auth.json"), '{"zai":{"key":"SECRET-KEY-MARKER"}}\n');
    writeFileSync(join(cwd, "plain.txt"), "plain words\n");
    const run = async (chat: Awaited<ReturnType<typeof acquireChat>>, name: string, params: Record<string, unknown>) => {
      const tool = piSession(chat).agent.state.tools.find((t) => t.name === name)!;
      try {
        const r = await tool.execute("tc", params as never);
        return (r.content as { text?: string }[]).map((c) => c.text ?? "").join("");
      } catch (err) {
        return `ERROR: ${err instanceof Error ? err.message : String(err)}`;
      }
    };
    const ov = await acquireChat((await overseer.ensureOverseer()).path);
    assert.equal(await run(ov, "read", { path: join(agentDir, "auth.json") }), `ERROR: ${SECRET_REFUSAL}`);
    assert.equal(await run(ov, "grep", { pattern: "SECRET-KEY-MARKER", path: agentDir }), "No matches found");
    assert.doesNotMatch(await run(ov, "ls", { path: agentDir }), /auth\.json/);
    assert.doesNotMatch(await run(ov, "find", { pattern: "*.json", path: agentDir }), /auth\.json/);
    assert.match(await run(ov, "read", { path: join(cwd, "plain.txt") }), /plain words/);

    const path = canonicalPath(join(sessionsDir, "2026-09-20T00-00-00-000Z_plainread.jsonl"));
    const header = { type: "session", version: 3, id: "plainread", timestamp: "2026-09-20T00:00:00.000Z", cwd };
    writeFileSync(path, [header, user("u1", null, "hi"), assistant("a1", "u1", "hello")].map((e) => JSON.stringify(e)).join("\n") + "\n");
    const plain = await acquireChat(path, true);
    assert.match(await run(plain, "read", { path: join(agentDir, "auth.json") }), /SECRET-KEY-MARKER/, "other sessions are unchanged");
    rmSync(join(agentDir, "auth.json"));
  });

  test("a previous Overseer file is read-only: its chat is refused as busy", async () => {
    const old = await overseer.ensureOverseer();
    const info = await overseer.clearOverseer();
    assert.notEqual(info.path, old.path);
    assert.deepEqual(info.history.map((h) => h.path), [old.path]);
    await assert.rejects(acquireChat(old.path, true), (err: unknown) => err instanceof BusyError && err.code === "busy");
    const cur = await acquireChat(info.path);
    assert.equal(cur.overseer, true);
  });

  test("a fork of an Overseer file (what /explain's `pi --fork` makes) carries the marker but is an ordinary session", async () => {
    const cur = await overseer.ensureOverseer();
    const { dirname } = await import("node:path");
    // The fork: the Overseer file's entries (marker included) under a new header, beside it.
    const forkId = "01a0d000-0000-7000-8000-00000000f0c1";
    const forkPath = canonicalPath(join(dirname(cur.path), `2026-09-20T00-00-00-000Z_${forkId}.jsonl`));
    const [, ...entries] = readFileSync(cur.path, "utf8").trim().split("\n");
    const header = { type: "session", version: 3, id: forkId, timestamp: "2026-09-20T00:00:00.000Z", cwd, parentSession: cur.path };
    const marker = entries.map((l) => JSON.parse(l)).find((e) => e.customType === OVERSEER_ENTRY);
    writeFileSync(forkPath, [JSON.stringify(header), ...entries, JSON.stringify(user("fu1", marker.id, "explain this")), JSON.stringify(assistant("fa1", "fu1", "sure"))].join("\n") + "\n");
    assert.equal(overseer.hasOverseerMarker(forkPath), true, "the fork does carry the marker, so the checks below mean something");

    assert.equal((await getSessionSummary(forkPath))?.overseer, undefined, "listed, searchable, counted like any session");
    assert.equal((await getSessionSummary(cur.path))?.overseer, true, "the current one still is the Overseer");
    const chat = await acquireChat(forkPath, true);
    assert.equal(chat.overseer, false);
    assert.equal(isOverseerFile(chat.harness), false);
    const active = piSession(chat).getActiveToolNames();
    assert.ok(!active.some((n) => n.startsWith("sova_")), `the ordinary loadout: ${active.join(",")}`);
    assert.doesNotMatch(piSession(chat).systemPrompt, /You are the one Overseer/);

    // History files stay the Overseer's (read-only) after a clear; the fork stays ordinary.
    const info = await overseer.clearOverseer();
    assert.ok(info.history.some((h) => h.id === cur.id));
    assert.equal((await getSessionSummary(cur.path))?.overseer, true);
    assert.equal((await getSessionSummary(forkPath))?.overseer, undefined);
  });

  test("a stale state pointing at a missing file gets a fresh Overseer", async () => {
    writeOverseerState({ version: 1, current: "gone-id", history: [] });
    const made = await overseer.ensureOverseer();
    assert.notEqual(made.id, "gone-id");
    assert.equal(overseer.hasOverseerMarker(made.path), true);
  });
});

/** Let a plain session run without credentials: auth passes and the model is a stub replying
    "ok". `hold` makes each model call wait on it, so a turn stays mid-stream until released. */
function stubModel(chat: Awaited<ReturnType<typeof acquireChat>>, hold?: () => Promise<void>): void {
  const session = piSession(chat) as unknown as {
    _modelRuntime: { hasConfiguredAuth(p: string): boolean };
    agent: { state: { model: unknown }; getApiKey: unknown; streamFunction: unknown };
  };
  // This session only: the model runtime is shared, and the test below relies on another
  // session's turn failing for want of credentials.
  const rt = session._modelRuntime as unknown as Record<PropertyKey, unknown>;
  session._modelRuntime = new Proxy(rt, {
    get: (t, k) => (k === "hasConfiguredAuth" ? () => true : typeof t[k] === "function" ? (t[k] as (...a: unknown[]) => unknown).bind(t) : t[k]),
  }) as unknown as typeof session._modelRuntime;
  session.agent.state.model = {
    id: "stub", name: "stub", api: "stub", provider: "stub", baseUrl: "http://127.0.0.1:9", reasoning: false, input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 100_000, maxTokens: 1000,
  };
  session.agent.getApiKey = async () => "stub";
  session.agent.streamFunction = async () => {
    await hold?.();
    const message = {
      role: "assistant", api: "stub", provider: "stub", model: "stub", timestamp: Date.now(), stopReason: "stop",
      content: [{ type: "text", text: "ok" }],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    };
    return { async *[Symbol.asyncIterator]() { yield { type: "done", reason: "stop", message }; }, result: async () => message };
  };
}

async function until(cond: () => boolean, ms = 30_000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
}

/** The file's user messages by text, each with whether a sova-overseer-sent marker names it. */
function userRows(path: string): [string, boolean][] {
  const lines = readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const marked = new Set(lines.filter((e) => e.customType === OVERSEER_SENT_ENTRY).map((e) => e.data.targetId));
  return lines
    .filter((e) => e.type === "message" && e.message.role === "user")
    .map((e) => [typeof e.message.content === "string" ? e.message.content : e.message.content.map((c: { text?: string }) => c.text ?? "").join(""), marked.has(e.id)]);
}

describe("POST /api/sessions/prompt's rule (promptSession)", () => {
  const make = (id: string) => {
    const path = canonicalPath(join(sessionsDir, `2026-09-20T00-00-00-000Z_${id}.jsonl`));
    const header = { type: "session", version: 3, id, timestamp: "2026-09-20T00:00:00.000Z", cwd };
    writeFileSync(path, [header, user("u1", null, "hi"), assistant("a1", "u1", "hello")].map((e) => JSON.stringify(e)).join("\n") + "\n");
    return path;
  };
  const liveRecord = (name: string, pid: number, path: string, working = 0) =>
    writeFileSync(
      join(agentDir, "sessions", "live", name),
      JSON.stringify({
        heartbeat: Date.now(),
        session: { sessionFile: path, pid, mode: "tui", status: "idle" },
        presence: { status: "idle", workerCounts: { total: working, working, waiting: 0, done: 0, error: 0, killed: 0 } },
      }),
    );
  /** A hosted chat on the stub model, mid-turn on a message of its own until `release()`. */
  async function midTurn(id: string) {
    const path = make(id);
    const chat = await acquireChat(path, true);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let calls = 0;
    stubModel(chat, () => (calls++ === 0 ? gate : Promise.resolve()));
    const snaps: Extract<ChatServerMessage, { type: "queue" }>["items"][] = [];
    const gone: Extract<ChatServerMessage, { type: "queue_item_gone" }>[] = [];
    chat.attach({ send: (m) => void (m.type === "queue" ? snaps.push(m.items) : m.type === "queue_item_gone" ? gone.push(m) : null) });
    // Which SDK entry each hand-off took: a steer goes into the running turn, a follow-up waits.
    const steered: string[] = [];
    const steer = piSession(chat).steer.bind(piSession(chat));
    piSession(chat).steer = (text, images) => (steered.push(text), steer(text, images));
    void chat.acceptPrompt("a long task").turn;
    await until(() => piSession(chat).isStreaming);
    return { path, chat, release, snaps, gone, steered, pending: () => (chat as unknown as { senderMarks: unknown[] }).senderMarks };
  }
  const ov = async () => (await overseer.ensureOverseer()).id;

  test("refuses a session open in a terminal (another live pid), and writes nothing", async () => {
    const path = make("pl1");
    const before = readFileSync(path, "utf8");
    liveRecord("p-other-pl1.json", process.ppid, path);
    const r = await sessionPrompt.promptSession(path, "do it", { sentBy: "x" });
    assert.equal(r.ok, false);
    assert.match(!r.ok ? r.error : "", /open in a terminal/);
    assert.equal(readFileSync(path, "utf8"), before);
  });

  test("a session whose subagents are working, not mid-turn, takes a plain prompt that starts a turn, marked as the Overseer's", async () => {
    const path = make("pl2");
    liveRecord(`p${process.pid}-pl2.json`, process.pid, path, 1);
    const chat = await acquireChat(path, true);
    stubModel(chat);
    const r = await sessionPrompt.promptSession(path, "check the build", { sentBy: await ov() });
    assert.deepEqual(r, { ok: true, queued: false, kind: "prompt" });
    await until(() => userRows(path).some(([t, m]) => t === "check the build" && m));
    await piSession(chat).waitForIdle();
    assert.deepEqual(userRows(path), [["hi", false], ["check the build", true]]);
  });

  test("mid-turn, a follow-up by default: queued behind the turn as the Overseer's, then delivered and marked", async () => {
    const t = await midTurn("pl4");
    const r = await sessionPrompt.promptSession(t.path, "then run the tests", { sentBy: await ov() });
    assert.deepEqual(r, { ok: true, queued: true, kind: "followUp" });
    const row = t.snaps.at(-1)?.find((i) => i.text === "then run the tests");
    assert.deepEqual(row && [row.kind, row.origin, row.overseer], ["followUp", "server", true]);
    t.release();
    await until(() => t.gone.some((g) => g.itemId === row!.id));
    assert.equal(t.gone.find((g) => g.itemId === row!.id)?.reason, "delivered");
    await until(() => userRows(t.path).some(([x, m]) => x === "then run the tests" && m));
    await piSession(t.chat).waitForIdle();
    // The turn's own message is not the Overseer's: only the one it sent is marked.
    assert.deepEqual(userRows(t.path), [["hi", false], ["a long task", false], ["then run the tests", true]]);
    assert.deepEqual(t.pending(), []);
    assert.deepEqual(t.steered, [], "a follow-up is never steered into the turn");
  });

  test("mid-turn with delivery steer: queued as a steer, and it enters the running turn marked", async () => {
    const t = await midTurn("pl5");
    const r = await sessionPrompt.promptSession(t.path, "stop and use pnpm", { sentBy: await ov(), delivery: "steer" });
    assert.deepEqual(r, { ok: true, queued: true, kind: "steer" });
    assert.deepEqual(t.snaps.at(-1)?.map((i) => [i.kind, i.origin, i.overseer]), [["steer", "server", true]]);
    t.release();
    await until(() => userRows(t.path).some(([x, m]) => x === "stop and use pnpm" && m));
    await piSession(t.chat).waitForIdle();
    assert.deepEqual(userRows(t.path), [["hi", false], ["a long task", false], ["stop and use pnpm", true]]);
    assert.deepEqual(t.steered, ["stop and use pnpm"], "handed to the SDK as a steer");
  });

  // `worktree land` reads the branch from inside the turn (§chat.worktrees/land-own-word): the marker must be there by
  // then. A tool runs only after a model call returns, so the marker present at each model call is present for it.
  test("the marker is on the branch by the time the turn's model is called: worktree land sees the Overseer sent it", async () => {
    const path = make("pl-land");
    const chat = await acquireChat(path, true);
    let hold: Promise<void> | null = null;
    const seen: ReturnType<typeof newestUserMessage>[] = [];
    stubModel(chat, () => {
      seen.push(newestUserMessage(piSession(chat).sessionManager.getBranch()));
      const h = hold;
      hold = null;
      return h ?? Promise.resolve();
    });
    // A prompt that starts a turn.
    assert.deepEqual(await sessionPrompt.promptSession(path, "land it", { sentBy: await ov() }), { ok: true, queued: false, kind: "prompt" });
    await until(() => seen.length > 0);
    await piSession(chat).waitForIdle();
    assert.deepEqual(seen, [{ text: "land it", sentBy: "the Overseer" }]);
    // The merge queue's reading of the saved file (the neutral reader) names the same sender the tool read from pi's entries.
    assert.deepEqual(newestUserMessageIn(await readBranch(path)), seen[0]);
    // Queued mid-turn, as a steer and as a follow-up: each is marked before the model call it enters with.
    let release!: () => void;
    hold = new Promise<void>((r) => (release = r));
    void chat.acceptPrompt("a long task").turn;
    await until(() => piSession(chat).isStreaming && seen.length === 2);
    await sessionPrompt.promptSession(path, "merge it", { sentBy: await ov(), delivery: "steer" });
    await sessionPrompt.promptSession(path, "land it now", { sentBy: await ov() });
    release();
    await until(() => seen.some((s) => s.text === "land it now"));
    await piSession(chat).waitForIdle();
    assert.deepEqual(seen.slice(1), [{ text: "a long task" }, { text: "merge it", sentBy: "the Overseer" }, { text: "land it now", sentBy: "the Overseer" }]);
  });

  test("a queued Overseer message taken back leaves no marker and no pending mark: a held one by Remove, a handed one by Stop", async () => {
    const t = await midTurn("pl6");
    await sessionPrompt.promptSession(t.path, "first", { sentBy: await ov() });
    await sessionPrompt.promptSession(t.path, "maybe later", { sentBy: await ov() });
    const [first, later] = t.snaps.at(-1)!.map((i) => i.id);
    // The first is handed to the SDK (it holds nothing else), so its mark is pending; the second
    // follow-up is held behind it, unmarked.
    await until(() => t.chat.queue.snapshot()[0]?.state === "sending");
    assert.equal(t.pending().length, 1);
    assert.equal((await t.chat.queue.remove(later!)).ok, true, "a held message is removed");
    assert.equal(t.pending().length, 1, "and had no mark to drop");
    const refused = await t.chat.queue.remove(first!);
    assert.equal(refused.ok, false, "a handed one is not removable on its own (§chat.transcript/a-queued-message)");
    // Stop takes it back (its drain; the abort after it would wait for the held reply): its mark goes with it.
    const drained = await t.chat.queue.drain();
    assert.deepEqual(drained.followUp, ["first"]);
    assert.deepEqual(t.pending(), []);
    t.release();
    await piSession(t.chat).waitForIdle();
    assert.deepEqual(userRows(t.path), [["hi", false], ["a long task", false]]);
    assert.ok(!readFileSync(t.path, "utf8").includes(OVERSEER_SENT_ENTRY));
  });

  test("two steers with the same text land together: the Overseer's mark goes on the Overseer's message, not the one before it", async () => {
    const t = await midTurn("pl8");
    // The user's own steer first, then the Overseer's with the same words: both are in pi at once.
    t.chat.acceptPrompt("ok", undefined, "client", "c-ok", { delivery: "steer" });
    const r = await sessionPrompt.promptSession(t.path, "ok", { sentBy: await ov(), delivery: "steer" });
    assert.deepEqual(r, { ok: true, queued: true, kind: "steer" });
    await until(() => t.steered.length === 2);
    t.release();
    await until(() => userRows(t.path).filter(([x]) => x === "ok").length === 2);
    await piSession(t.chat).waitForIdle();
    await new Promise((res) => setTimeout(res, 10));
    assert.deepEqual(userRows(t.path), [["hi", false], ["a long task", false], ["ok", false], ["ok", true]], "first in, first out");
    assert.deepEqual(t.pending(), []);
  });

  test("an untagged send (no sender secret) queues the same way, without the Overseer flag", async () => {
    const t = await midTurn("pl7");
    const r = await sessionPrompt.promptSession(t.path, "from a script");
    assert.deepEqual(r, { ok: true, queued: true, kind: "followUp" });
    assert.deepEqual(t.snaps.at(-1)?.map((i) => [i.kind, i.origin, i.overseer]), [["followUp", "server", undefined]]);
    t.release();
    await until(() => userRows(t.path).some(([x]) => x === "from a script"));
    await piSession(t.chat).waitForIdle();
    assert.deepEqual(userRows(t.path).at(-1), ["from a script", false]);
  });

  test("refuses the Overseer itself, and blank text", async () => {
    const { path } = await overseer.ensureOverseer();
    const r = await sessionPrompt.promptSession(path, "hello me");
    assert.deepEqual(r.ok ? null : r.status, 409);
    assert.deepEqual(await sessionPrompt.promptSession(make("pl3"), "   "), { ok: false, status: 400, error: "text must not be blank" });
  });
});

describe("a pending Overseer mark never outlives its prompt", () => {
  test("a prompt that fails before its message exists drops its mark, so a later identical message is not tagged", async () => {
    const path = canonicalPath(join(sessionsDir, "2026-09-20T00-00-00-000Z_leak1.jsonl"));
    const header = { type: "session", version: 3, id: "leak1", timestamp: "2026-09-20T00:00:00.000Z", cwd };
    writeFileSync(path, [header, user("u1", null, "hi"), assistant("a1", "u1", "hello")].map((e) => JSON.stringify(e)).join("\n") + "\n");
    const chat = await acquireChat(path, true);
    const pending = () => (chat as unknown as { senderMarks: unknown[] }).senderMarks;
    // This throwaway agent dir has no credentials: the turn fails before any user message is saved.
    const { turn } = chat.acceptPrompt("same text", undefined, "server", undefined, { sentByOverseer: { overseerId: "ov" } });
    await turn.catch(() => {});
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(pending(), []);
    assert.ok(!readFileSync(path, "utf8").includes(OVERSEER_SENT_ENTRY));
  });
});
