// Run: pnpm test server/harness/pi/edit-ask.test.ts
// The edit question's hook (§app.extensions/edit-ask) in a real AgentSession, through pi's own tool_call path and its
// real edit and write tools: a scripted model makes the calls, and what was changed is read off the disk. pi BLOCKS a
// call whose handler throws, so each way the asking can fail is driven here; and server/edit-ask-paths.ts's reading of a
// path is held to where pi's tools put the file. Then: which loadouts carry the hook.
import { scratchAgentDir as agentDir } from "../../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CHANGE_MAX, EDIT_ALLOWED_NOTE, type EditAsk, type EditReport, type EditVerdict } from "../../../shared/edit-asks";
import { editPath } from "../../edit-ask-paths";
import { type EditAskPort, setEditsAsked } from "../../edit-ask-port";
import { changeOf, editAskExtension } from "./edit-ask";
import { loadPi } from "./testing/load-pi";

const loaded = await loadPi();
const pi = loaded.agent as any;
const piAi = loaded.ai as any;

interface Call { name: string; arguments: Record<string, unknown> }
interface Seen { asks: EditAsk[]; reports: EditReport[]; notes: number }

/** One session: its model makes `calls` in one reply, then says ok, once per prompt. */
async function run(calls: Call[], port: Partial<EditAskPort>, o: { asked?: boolean; waitMs?: number; prompts?: number; also?: (api: any) => void; now?: () => number; during?: (session: any) => void } = {}) {
  const seen: Seen = { asks: [], reports: [], notes: 0 };
  let requests = 0;
  const contexts: any[] = [];
  function streamSimple(model: any, context: any) {
    const stream = piAi.createAssistantMessageEventStream();
    contexts.push(JSON.stringify(context.messages));
    const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
    const base = { api: model.api, provider: model.provider, model: model.id, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: zero }, timestamp: Date.now() };
    const first = requests++ === 0;
    const content = first ? calls.map((c, i) => ({ type: "toolCall", id: `call_${i}`, ...c })) : [{ type: "text", text: "ok" }];
    const message = { ...base, role: "assistant", content, stopReason: first ? "toolUse" : "stop" };
    queueMicrotask(() => {
      stream.push({ type: "start", partial: message });
      if (first) content.forEach((toolCall, contentIndex) => stream.push({ type: "toolcall_end", contentIndex, toolCall, partial: message }));
      else stream.push({ type: "text_end", contentIndex: 0, content: "ok", partial: message });
      stream.push({ type: "done", reason: message.stopReason, message });
    });
    return stream;
  }
  const cwd = mkdtempSync(join(agentDir, "cwd-"));
  writeFileSync(join(cwd, "a.txt"), "one");
  const hook = editAskExtension(
    () => ({
      ask: async (a) => (seen.asks.push(a), port.ask ? port.ask(a) : { ok: true }),
      report: async (r) => (port.report ? port.report(r) : (seen.reports.push(...r), true)),
      note: async (...a) => (seen.notes++, port.note ? port.note(...a) : null),
    }),
    { asked: () => o.asked !== false, waitMs: o.waitMs ?? 2_000, now: o.now },
  );
  const resourceLoader = new pi.DefaultResourceLoader({
    cwd,
    agentDir,
    extensionFactories: [
      (api: any) =>
        api.registerProvider("scripted", { baseUrl: "http://localhost", apiKey: "unused", api: "openai-completions", models: [{ id: "scripted-1", name: "Scripted", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 100000, maxTokens: 1000 }], streamSimple }),
      hook.factory as never,
      ...(o.also ? [o.also as never] : []),
    ],
  });
  await resourceLoader.reload();
  const sessionManager = pi.SessionManager.inMemory(cwd);
  const { session } = await pi.createAgentSession({ cwd, agentDir, resourceLoader, settingsManager: pi.SettingsManager.inMemory(), sessionManager });
  await session.bindExtensions({ mode: "rpc" });
  await session.setModel(session.modelRuntime.getModel("scripted", "scripted-1")!);
  o.during?.(session);
  try {
    for (let i = 0; i < (o.prompts ?? 1); i++) await session.prompt("go");
  } finally {
    session.dispose();
  }
  const branch = sessionManager.getBranch() as any[];
  const results = branch.filter((e) => e.type === "message" && e.message.role === "toolResult").map((e) => e.message);
  return { cwd, seen, results, contexts, branch, id: sessionManager.getSessionId(), read: (p = "a.txt") => (existsSync(join(cwd, p)) ? readFileSync(join(cwd, p), "utf8") : null) };
}
const EDIT: Call = { name: "edit", arguments: { path: "a.txt", edits: [{ oldText: "one", newText: "two" }] } };
const WRITE: Call = { name: "write", arguments: { path: "b.txt", content: "new" } };

test("a refusal changes nothing, and its words are the tool's error the model reads; the next call is asked by itself", async () => {
  const r = await run([EDIT, WRITE], { ask: async (a) => (a.tool === "edit" ? { refuse: "Guard refused this edit: No. Nothing was changed." } : { ok: true }) });
  assert.equal(r.read(), "one");
  assert.equal(r.read("b.txt"), "new");
  assert.equal(r.results[0].isError, true);
  assert.deepEqual(r.results[0].content, [{ type: "text", text: "Guard refused this edit: No. Nothing was changed." }]);
  // The reply both calls are in, as the transcript has it.
  const entry = r.branch.find((e) => e.type === "message" && e.message.role === "assistant").id;
  assert.deepEqual(r.seen.asks.map(({ ask: _, ...a }) => a), [
    { entry, sessionId: r.id, cwd: r.cwd, callId: "call_0", tool: "edit", path: "a.txt", change: { edits: [{ oldText: "one", newText: "two" }] } },
    { entry, sessionId: r.id, cwd: r.cwd, callId: "call_1", tool: "write", path: "b.txt", change: { content: "new" } },
  ]);
  assert.notEqual(r.seen.asks[0]!.ask, r.seen.asks[1]!.ask);
});

test("nothing that goes wrong with the asking stops an edit; an unanswered one is told afterwards", async () => {
  const boom = () => { throw new Error("boom"); };
  const ports: [string, Partial<EditAskPort>, boolean][] = [
    ["throws", { ask: boom }, true],
    ["rejects", { ask: async () => boom() }, true],
    ["never answers", { ask: () => new Promise(() => {}) }, true],
    ["no server", { ask: async () => null }, true],
    ["an empty refusal", { ask: async () => ({ refuse: "" }) }, false],
    ["a refusal of another shape", { ask: async () => ({ refuse: { a: 1 } }) as never }, false],
    ["another shape", { ask: async () => 7 as never }, false],
    ["everything throws", { ask: boom, report: boom, note: boom }, false],
  ];
  for (const [what, port, missed] of ports) {
    const r = await run([EDIT, WRITE], port, { waitMs: 30 });
    assert.deepEqual([r.read(), r.read("b.txt"), r.results.map((x) => x.isError)], ["two", "new", [false, false]], what);
    if (missed) assert.deepEqual(r.seen.reports.flatMap((x) => (x.kind === "missed" ? [[x.ask.callId, "change" in x.ask]] : [])), [["call_0", false], ["call_1", false]], what);
  }
});

test("what couldn't be told is kept, in order, until a server takes it", async () => {
  let up = false;
  const took: string[] = [];
  const r = await run([EDIT, WRITE], { ask: async () => null, report: async (x) => (up ? (took.push(...x.flatMap((y) => (y.kind === "missed" ? [y.ask.callId] : []))), true) : null), note: async () => ((up = true), null) }, { waitMs: 30, prompts: 3 });
  assert.equal(r.read(), "two");
  assert.deepEqual(took, ["call_0", "call_1"]);
});

test("with nothing that asks, no call and no turn asks anything", async () => {
  const r = await run([EDIT, WRITE], {}, { asked: false, prompts: 2 });
  assert.equal(r.read(), "two");
  assert.deepEqual(r.seen, { asks: [], reports: [], notes: 0 });
});

test("how an edit that uses an Allow Once ended is told, a failed or blocked one as failed", async () => {
  const ok: Partial<EditAskPort> = { ask: async (): Promise<EditVerdict> => ({ ok: true, allowed: true }) };
  const ended = (r: { seen: Seen }) => r.seen.reports.map((x) => x.kind === "ended" && x.ok);
  assert.deepEqual(ended(await run([EDIT], ok)), [true]);
  assert.deepEqual(ended(await run([{ ...EDIT, arguments: { path: "a.txt", edits: [{ oldText: "absent", newText: "x" }] } }], ok)), [false]);
  assert.deepEqual(ended(await run([EDIT], ok, { also: (api) => api.on("tool_call", () => ({ block: true, reason: "something else" })) })), [false]);
});

test("a server that let one question go unanswered isn't waited for again for a minute, or until it says there is something to ask", async () => {
  const many = Array.from({ length: 6 }, (_, i): Call => ({ name: "write", arguments: { path: `f${i}.txt`, content: "x" } }));
  const never = () => new Promise<never>(() => {});
  const asks = async (port: Partial<EditAskPort>, o: Parameters<typeof run>[2] = {}): Promise<Seen> => {
    const r = await run(many, { ask: never, ...port }, { waitMs: 60, ...o });
    assert.ok(many.every((_, i) => r.read(`f${i}.txt`) === "x"), "every edit is made");
    return r.seen;
  };
  // Hung in all it is asked: one question waits, and the next turn's note doesn't.
  const hung = await asks({ report: never, note: async () => null }, { prompts: 2 });
  assert.deepEqual([hung.asks.length, hung.notes], [1, 1]);
  // 25 s between edits: the first is asked, and the fourth.
  let clock = 0;
  const later = await asks({ report: never }, { now: () => clock, also: (api) => api.on("tool_call", () => void (clock += 25_000)) });
  assert.deepEqual(later.asks.map((a) => a.callId), ["call_0", "call_3"]);
  // Slow, not hung: it takes every report, and answers each question too late.
  const slow = await asks({ ask: () => new Promise((r) => setTimeout(() => r({ ok: true }), 90)) }, { also: (api) => api.on("tool_call", () => new Promise<void>((r) => setTimeout(r, 40))) });
  assert.equal(slow.asks.length, 1, "neither says the next would be answered in time");
  assert.deepEqual(slow.reports.flatMap((x) => (x.kind === "missed" ? [x.ask.callId] : [])), many.map((_, i) => `call_${i}`), "each is said");
  // It says so, as at a new link: asked at once.
  const back = await asks({}, { also: (api) => api.on("tool_call", (e: { toolCallId: string }) => void (e.toolCallId === "call_1" && setEditsAsked(true))) });
  assert.deepEqual(back.asks.map((a) => a.callId), ["call_0", "call_2"]);
});

test("Stop ends the wait, and the edit isn't made", async () => {
  let asked!: () => void;
  const waiting = new Promise<void>((r) => (asked = r));
  const from = performance.now();
  const r = await run([EDIT], { ask: () => (asked(), new Promise(() => {})) }, { waitMs: 20_000, during: (session) => void waiting.then(() => session.abort()) });
  assert.ok(performance.now() - from < 10_000, "not the whole wait");
  assert.equal(r.read(), "one");
  assert.deepEqual(r.seen.reports.map((x) => x.kind === "ended" && x.ok), [false], "nothing went unchecked, and what it was lent is there again");
});

test("what you allowed is in the model's next turn, each press once, unseen in the chat, and starts no turn", async () => {
  // The same words each time: the same file and extension allowed again and again.
  const text = "The user allowed one edit of a.txt.";
  const due = ["n1", "n2", "n3"];
  const had: (string | null)[] = [];
  const r = await run([EDIT], { note: async (_id, upTo) => (had.push(upTo), due.length ? { text, upTo: due.shift()! } : null) }, { prompts: 4 });
  const notes = r.branch.filter((e) => e.type === "custom_message" && e.customType === EDIT_ALLOWED_NOTE);
  assert.deepEqual(notes.map((n) => [n.content, n.display]), [[text, false], [text, false], [text, false]]);
  assert.deepEqual(had, [null, "n1", "n2", "n3"], "each turn says which it had");
  assert.ok(r.contexts[0].includes(text));
  assert.equal(r.contexts.length, 5, "four prompts and the reply after the tool: no turn of its own");
});

test("a change is the tool's own text, left out and marked when it is too large", () => {
  assert.deepEqual(changeOf("write", { content: "x".repeat(CHANGE_MAX) }), { content: "x".repeat(CHANGE_MAX) });
  assert.deepEqual(changeOf("write", { content: "x".repeat(CHANGE_MAX + 1) }), { tooLarge: true });
  assert.deepEqual(changeOf("edit", { edits: [{ oldText: "a", newText: "x".repeat(CHANGE_MAX) }] }), { tooLarge: true });
  assert.deepEqual(changeOf("edit", { edits: [null, { oldText: 1 }, { oldText: "a", newText: "b", more: 1 }] }), { edits: [{ oldText: "a", newText: "b" }] });
});

test("the server reads a path as pi's own tools do: the file is where it says", async () => {
  const home = mkdtempSync(join(homedir(), "edit-ask-"));
  const paths = ["plain.txt", "@at.txt", "./x/../dots.txt", "nb\u00a0sp.txt", `~/${home.split("/").pop()}/tilde.txt`, join(home, "abs.txt"), `file://${join(home, "url.txt")}`];
  const r = await run(paths.map((path, i) => ({ name: "write", arguments: { path, content: `c${i}` } })), {});
  paths.forEach((p, i) => assert.equal(readFileSync(editPath(r.cwd, p), "utf8"), `c${i}`, p));
});

test("every loadout with an edit tool carries the hook, whatever its confinement; hidden chats don't", async () => {
  mkdirSync(join(agentDir, "sova"), { recursive: true });
  const { DEFAULT_EXTENSION_FACTORIES, defaultExtensionFactories, workerExtensionFactories } = await import("../../chat-manager");
  const { MEMBER_ENV } = await import("../../../pi-config/extensions/subagents/mailbox.ts");
  const has = (l: readonly unknown[]) => l.filter((f) => (f as { name?: string }).name === "sova-edit-ask").length;
  assert.equal(has(DEFAULT_EXTENSION_FACTORIES), 1, "an ordinary chat, of any model");
  assert.equal(has(defaultExtensionFactories(true)), 1);
  const path = join(agentDir, "w.jsonl");
  const parent = { sessionId: "p", path, workerId: "ag_01" };
  assert.equal(has(workerExtensionFactories({ kind: "worker", builtins: null, parent }, path)), 1, "a worker");
  assert.equal(has(workerExtensionFactories({ kind: "worker", builtins: ["read", "edit"], parent, flags: { "sandbox-parent": "{}", sandbox: "on" } }, path)), 1, "a sandboxed worker");
  assert.equal(has(workerExtensionFactories({ kind: "worker", builtins: null, parent, env: { [MEMBER_ENV]: "{}" } }, path)), 1, "a team member");
  assert.equal(has(workerExtensionFactories({ kind: "explain", builtins: ["read"], parent }, path)), 0);
});
