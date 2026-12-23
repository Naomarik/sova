// Run: pnpm test -- server/harness/pi/contract.test.ts. The pi contract (§app.harness/boundary): the pi
// behaviours Sova relies on, pinned so a pi upgrade that changes one fails here before it fails a feature.
// pi comes only through testing/load-pi.ts, so the same file proves the repo's pin or, with
// PI_PACKAGE_DIR=<a pi-coding-agent package dir>, another copy (see README.md here). Turns run on pi-ai's
// faux provider, registered through the public ModelRuntime API: no network, no private fields.
// C1 the session manager's append* methods (the entry union), C2 the custom entry's line, C3 the event
// names and fields chat-manager's bind() reads, C5 image content as prompt/steer take and store it.
// P1-P52 and T1 are the quirk canaries (QUIRKS.md, quirks.ts): each asserts that a pi behaviour a Sova
// workaround or assumption rests on still holds. Their turns run on testing/scripted-model.ts (a held
// reply makes the mid-turn windows deterministic). When one fails, triage it by its QUIRKS.md row.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadPi } from "./testing/load-pi.ts";
import { STANDIN_FILTER } from "./headless.ts";
import { enabledByOverrides, extensionEntries, packageFrom, patchResolve } from "./own-code.ts";
import { hearRequests } from "./session.ts";
import { ScriptedModel } from "./testing/scripted-model.ts";
import { PiHarnessSession } from "./session.ts";
import { SendKeys } from "../../send-keys.ts";
import { WebQueue } from "../../queue.ts";
import { steerAllAtOnce } from "./queue-modes.ts";
import { steerTicket } from "./steer-ticket.ts";
import { expandedSkill } from "../../skill-sources.ts";
import { instrumentModelRuntime, runtimeOf } from "../../../pi-config/extensions/llm-inflight/runtime.ts";
import { snapshot as llmSnapshot, subscribe as llmSubscribe } from "../../../pi-config/extensions/llm-inflight/tracker.ts";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "sova-pi-contract-")));
after(() => rmSync(dir, { recursive: true, force: true }));
/** Folders a canary made under the home folder (the runner's throwaway one), removed with `dir`. */
const underHome: string[] = [];
after(() => underHome.forEach((d) => rmSync(d, { recursive: true, force: true })));
process.env.PI_CODING_AGENT_DIR = dir;
const pi = await loadPi();
const { createAgentSession, defineTool, DefaultResourceLoader, initTheme, ModelRegistry, ModelRuntime, SessionManager, SettingsManager } = pi.agent;
const { createFauxCore, fauxAssistantMessage, fauxText, fauxToolCall } = pi.ai;
const { Type } = pi.typebox;
console.log(`[pi contract] pi ${pi.version} at ${pi.dir}`);

/** A 1x1 PNG, so pi's image handling keeps it as it is. */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const IMAGE = { type: "image", data: PNG, mimeType: "image/png" } as const;

/** A session on the faux provider with one `echo` tool; `events` records every event, in order. */
async function scriptedSession() {
  const faux = createFauxCore({ provider: "faux", models: [{ id: "faux-1", input: ["text", "image"] }] });
  const runtime = await ModelRuntime.create({ authPath: join(dir, "auth.json"), modelsPath: null, refreshOnCreate: false });
  runtime.registerProvider("faux", {
    name: "Faux",
    baseUrl: "http://127.0.0.1:9",
    apiKey: "stub",
    api: faux.api,
    streamSimple: faux.streamSimple,
    models: [{ id: "faux-1", name: "Faux 1", input: ["text", "image"], reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 200_000, maxTokens: 4_000 }],
  } as never);
  const echo = defineTool({
    name: "echo",
    label: "Echo",
    description: "Echo the text back.",
    parameters: Type.Object({ text: Type.String() }),
    async execute(_id: string, p: { text: string }) {
      return { content: [{ type: "text" as const, text: p.text }], details: {} };
    },
  });
  const cwd = join(dir, `cwd-${Math.random().toString(36).slice(2)}`);
  mkdirSync(cwd, { recursive: true });
  const { session } = await createAgentSession({
    cwd,
    agentDir: dir,
    modelRuntime: runtime,
    model: runtime.getModel("faux", "faux-1"),
    sessionManager: SessionManager.inMemory(cwd),
    settingsManager: SettingsManager.inMemory({ cacheWarming: "off", retry: { baseDelayMs: 1 }, compaction: { keepRecentTokens: 1 } } as never),
    noTools: "builtin",
    customTools: [echo as never],
  });
  const events: any[] = [];
  session.subscribe((e: any) => void events.push(e));
  return { session, faux, events };
}

/** A model runtime that knows faux-1, faux-2 and the reasoning faux-r (authenticated, never called:
    the quirk canaries' turns run on a ScriptedModel). */
async function fauxRuntime() {
  const faux = createFauxCore({ provider: "faux", models: [{ id: "faux-1" }] });
  const runtime = await ModelRuntime.create({ authPath: join(dir, "auth.json"), modelsPath: null, refreshOnCreate: false });
  const model = (id: string, reasoning = false) => ({ id, name: id, input: ["text", "image"], reasoning, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 200_000, maxTokens: 4_000 });
  runtime.registerProvider("faux", {
    name: "Faux",
    baseUrl: "http://127.0.0.1:9",
    apiKey: "stub",
    api: faux.api,
    streamSimple: faux.streamSimple,
    models: [model("faux-1"), model("faux-2"), model("faux-r", true)],
  } as never);
  return runtime;
}

interface QuirkSessionOptions {
  /** Open this session file (default: an in-memory session). */
  file?: string;
  /** The faux model id to build with; null leaves the choice to the SDK. Default faux-1. */
  model?: string | null;
  settings?: Record<string, unknown>;
  /** A settings manager of the test's own (instead of an in-memory one from `settings`). */
  settingsManager?: unknown;
  /** Inline extensions, and extension files loaded by path. */
  extensions?: ((api: any) => void)[];
  extensionPaths?: string[];
  appendSystemPrompt?: (base: string[]) => string[];
  /** Hand the session manager over before construction (P1 patches it there). */
  beforeBuild?: (sm: any) => void;
  /** Keep pi's built-in tools (default: none). */
  builtinTools?: boolean;
  /** The extensions' event bus (the loader's `eventBus`). */
  eventBus?: unknown;
}

/** A real pi session the way Sova builds one (a resource loader, extensions bound), its turns on a
    ScriptedModel; `events` records every event, in order. */
async function quirkSession(o: QuirkSessionOptions = {}) {
  const runtime = await fauxRuntime();
  const cwd = join(dir, `cwd-${Math.random().toString(36).slice(2)}`);
  mkdirSync(cwd, { recursive: true });
  const settingsManager = (o.settingsManager as never) ?? SettingsManager.inMemory({ cacheWarming: "off", retry: { enabled: false }, compaction: { keepRecentTokens: 1 }, ...o.settings } as never);
  const resourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir: dir,
    settingsManager,
    extensionFactories: (o.extensions ?? []) as never,
    additionalExtensionPaths: o.extensionPaths ?? [],
    ...(o.appendSystemPrompt ? { appendSystemPromptOverride: o.appendSystemPrompt } : {}),
    ...(o.eventBus ? { eventBus: o.eventBus as never } : {}),
  });
  await resourceLoader.reload();
  const sessionManager = o.file ? SessionManager.open(o.file, undefined, cwd) : SessionManager.inMemory(cwd);
  o.beforeBuild?.(sessionManager);
  const modelId = o.model === undefined ? "faux-1" : o.model;
  const { session } = await createAgentSession({
    cwd,
    agentDir: dir,
    modelRuntime: runtime,
    ...(modelId ? { model: runtime.getModel("faux", modelId) } : {}),
    sessionManager,
    settingsManager,
    resourceLoader,
    ...(o.builtinTools ? {} : { noTools: "builtin" as const }),
  });
  await session.bindExtensions({});
  const model = new ScriptedModel().attach(session);
  const events: any[] = [];
  session.subscribe((e: any) => void events.push(e));
  return { session, model, events, runtime, sm: session.sessionManager as any };
}

/** Wait (a real wait, polled) until `cond` holds. */
async function until(cond: () => boolean, what: string): Promise<void> {
  for (const end = Date.now() + 5000; !cond(); ) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 2));
  }
}

/** A session file holding only its header (pi's own shape), so SessionManager.open writes appends at once. */
function headerFile(name: string): string {
  const file = join(dir, `${name}.jsonl`);
  writeFileSync(file, `${JSON.stringify({ type: "session", version: 3, id: `${name}-session`, timestamp: new Date().toISOString(), cwd: dir })}\n`);
  return file;
}

const userText = (m: any): string =>
  typeof m?.content === "string" ? m.content : (m?.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
const lastUser = (call: { context: unknown }): string => userText((call.context as any).messages.filter((m: any) => m.role === "user").at(-1));
/** The system prompt a request carried: pi 0.87 sends it as system messages of diffed sections. */
const systemPromptOf = (call: { context: unknown }): string =>
  JSON.stringify([(call.context as any).systemPrompt ?? null, ...(call.context as any).messages.filter((m: any) => m.role === "system")]);

/** A fixture extension answering session_before_compact (pi then writes the compaction with no model call). */
const compactor = (respond: (event: any) => unknown) => (api: any) => api.on("session_before_compact", (event: any) => respond(event));
const summaryOf = (event: any) => ({ compaction: { summary: "## Summary\nthe contract so far", firstKeptEntryId: event.preparation.firstKeptEntryId, tokensBefore: 1 } });

describe("pi contract", () => {
  test("C1: the session manager's append* methods are the ones Sova's reader knows", () => {
    const appends = Object.getOwnPropertyNames(SessionManager.prototype).filter((n) => /^append/.test(n)).sort();
    // A new append* is a new entry type: the transcript reader (M2: server/harness/pi/reader.ts) needs a review.
    assert.deepEqual(appends, [
      "appendCompaction", "appendContextEdit", "appendCustomEntry", "appendCustomMessageEntry", "appendLabelChange", "appendMessage",
      "appendModelChange", "appendSessionInfo", "appendThinkingLevelChange", "appendUsage",
    ]);
  });

  test("C2: a custom entry is one line {type, customType, data, id, parentId, timestamp}, data as passed", () => {
    const file = join(dir, "c2.jsonl");
    writeFileSync(file, `${JSON.stringify({ type: "session", version: 3, id: "c2-session", timestamp: new Date().toISOString(), cwd: dir })}\n`);
    const sm = SessionManager.open(file);
    const first = sm.appendCustomEntry("sova-contract", { b: 1, a: { z: 2, y: [3] } });
    const second = sm.appendCustomEntry("sova-contract", null);
    const lines = readFileSync(file, "utf8").trimEnd().split("\n");
    assert.equal(lines.length, 3, "an opened file writes each append at once");
    const one = JSON.parse(lines[1]!);
    assert.deepEqual(Object.keys(one), ["type", "customType", "data", "id", "parentId", "timestamp"]);
    assert.equal(one.type, "custom");
    assert.equal(one.customType, "sova-contract");
    assert.equal(JSON.stringify(one.data), '{"b":1,"a":{"z":2,"y":[3]}}', "data keeps the caller's key order");
    assert.equal(one.id, first);
    assert.match(one.id, /^[0-9a-f]{8}$/);
    assert.equal(one.parentId, null);
    assert.match(one.timestamp, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    const two = JSON.parse(lines[2]!);
    assert.equal(two.id, second);
    assert.equal(two.parentId, first, "the next entry is parented on the leaf");
    assert.equal(two.data, null);
  });

  test("wire 1 stays as pi 1.0.3 shaped it: the fields pi added since (agent_settled's aborted, a tool's durationMs, a tool result's structuredContent) are in pi's events and in no wire-1 frame", async () => {
    const { v1Frame } = await import("./wire.ts");
    const { session, faux, events } = await scriptedSession();
    faux.setResponses([fauxAssistantMessage([fauxText("calling"), fauxToolCall("echo", { text: "hi" })], { stopReason: "toolUse" }), fauxAssistantMessage("done")]);
    await session.prompt("go");
    await session.waitForIdle();
    /** Where pi puts each newer field: every `<event type>: <path>` that holds one, over a list of events. */
    const newer = (list: any[]) => {
      const found = new Set<string>();
      for (const e of list) {
        if (e.type === "agent_settled" && "aborted" in e) found.add("agent_settled: aborted");
        if (e.type === "tool_execution_end" && "durationMs" in e) found.add("tool_execution_end: durationMs");
        if (e.type === "tool_execution_end" && e.result && "structuredContent" in e.result) found.add("tool_execution_end: result.structuredContent");
        if ((e.type === "message_start" || e.type === "message_end") && e.message && "durationMs" in e.message) found.add(`${e.type}: message.durationMs`);
        if (e.type === "turn_end" && (e.toolResults ?? []).some((m: any) => "durationMs" in m)) found.add("turn_end: toolResults[].durationMs");
        if (e.type === "agent_end" && (e.messages ?? []).some((m: any) => "durationMs" in m)) found.add("agent_end: messages[].durationMs");
      }
      return [...found].sort();
    };
    const fromPi = newer(events);
    assert.deepEqual(
      fromPi.filter((f) => f !== "tool_execution_end: result.structuredContent"),
      ["agent_end: messages[].durationMs", "agent_settled: aborted", "message_end: message.durationMs", "message_start: message.durationMs", "tool_execution_end: durationMs", "turn_end: toolResults[].durationMs"],
      "the control: where pi puts them (a place added or gone: withoutNewerFields in wire.ts follows it)",
    );
    const frames = events.map((e) => JSON.parse(JSON.stringify(v1Frame(e))).event);
    assert.deepEqual(newer(frames), [], "none reaches a wire-1 frame");
    // Only by place: the same word in a tool's own details passes, and nothing else of the event is lost.
    const end = events.find((e) => e.type === "tool_execution_end");
    const kept = (v1Frame({ ...end, result: { ...end.result, structuredContent: { a: 1 }, details: { durationMs: 7, aborted: true } } }) as any).event;
    const { durationMs: _took, ...rest } = end;
    assert.deepEqual(kept, { ...rest, result: { ...end.result, details: { durationMs: 7, aborted: true } } });
    const compaction = { type: "compaction_end", reason: "manual", result: undefined, aborted: true, willRetry: false };
    assert.deepEqual((v1Frame(compaction) as any).event, compaction, "compaction_end's aborted is wire 1's own");
    session.dispose();
  });

  test("wire 1 on a real provider's messages: pi-ai's own code adds a reply's durationMs, a cost's totalFromProvider and a tool call's argumentsError (the faux provider sets none), and no frame carries one wherever a message rides", async () => {
    const { v1Frame } = await import("./wire.ts");
    const { calculateCost, createAssistantMessageEventStream, parseToolCallArguments } = pi.ai as any;
    // The controls: each field as pi-ai itself sets it (a field pi-ai stops setting, or sets elsewhere, fails here).
    const usage = () => {
      const u = { input: 3, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 5, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
      calculateCost({ cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } }, u);
      return u;
    };
    const call = { type: "toolCall", id: "tc1", name: "echo", ...parseToolCallArguments("[1, 2]") };
    const stream = createAssistantMessageEventStream();
    const reply: any = { role: "assistant", api: "x", provider: "x", model: "x", stopReason: "toolUse", timestamp: Date.now(), content: [{ type: "text", text: "calling" }, call], usage: usage() };
    stream.push({ type: "done", reason: "toolUse", message: reply });
    assert.equal(reply.usage.cost.totalFromProvider, false, "calculateCost marks its total");
    assert.equal(typeof call.argumentsError, "string", "arguments that are no object are an argumentsError");
    assert.equal(typeof reply.durationMs, "number", "the event stream times the reply");
    // A tool's own details may hold the same words: they are the tool's, and pass.
    const details = { durationMs: 7, argumentsError: "mine", cost: { totalFromProvider: true } };
    const result = { role: "toolResult", toolCallId: "tc1", toolName: "echo", content: [{ type: "text", text: "hi" }], details, isError: false, timestamp: Date.now(), durationMs: 4, usage: usage() };
    const events: any[] = [
      { type: "message_start", message: reply },
      { type: "message_end", message: reply },
      { type: "message_end", message: result },
      { type: "turn_end", message: reply, toolResults: [result] },
      { type: "agent_end", messages: [{ role: "user", content: "go", timestamp: 1 }, reply, result] },
      { type: "entry_appended", entry: { type: "message", id: "e1", parentId: null, timestamp: "t", message: reply } },
      { type: "message_update", message: reply, assistantMessageEvent: { type: "toolcall_end", contentIndex: 1, toolCall: call, partial: reply } },
      { type: "message_update", message: reply, assistantMessageEvent: { type: "done", reason: "toolUse", message: reply } },
      { type: "message_update", message: reply, assistantMessageEvent: { type: "error", reason: "error", error: reply } },
    ];
    /** Every path under `v` that ends in one of the three names, a tool's `details` left out. */
    const newer = (v: unknown, at = ""): string[] => {
      if (!v || typeof v !== "object") return [];
      return Object.entries(v).flatMap(([k, x]) => (k === "details" ? [] : ["durationMs", "totalFromProvider", "argumentsError"].includes(k) ? [`${at}${k}`] : newer(x, `${at}${Array.isArray(v) ? "[]" : k}.`)));
    };
    const places = (list: any[]) => [...new Set(list.flatMap((e) => newer(e).map((path) => `${e.type}${e.assistantMessageEvent ? `/${e.assistantMessageEvent.type}` : ""}: ${path}`)))].sort();
    const inPi = places(events);
    assert.ok(inPi.includes("turn_end: message.durationMs") && inPi.includes("message_update/toolcall_end: assistantMessageEvent.toolCall.argumentsError") && inPi.includes("entry_appended: entry.message.usage.cost.totalFromProvider"), `the control: pi's events hold them (${inPi.length} places)`);
    const frames = events.map((e) => JSON.parse(JSON.stringify(v1Frame(e))).event);
    assert.deepEqual(places(frames), [], "none reaches a wire-1 frame");
    // Nothing else is lost: a frame is its event less exactly those keys (message_update keeps its own wire shape).
    const less = (v: any): any => (Array.isArray(v) ? v.map(less) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([k]) => !["durationMs", "totalFromProvider", "argumentsError"].includes(k)).map(([k, x]) => [k, k === "details" ? x : less(x)])) : v);
    events.forEach((e, i) => {
      if (e.type !== "message_update") assert.deepEqual(frames[i], less(JSON.parse(JSON.stringify(e))), e.type);
    });
    assert.deepEqual(frames[4].messages[2].details, details, "a tool's own details pass whole");
    assert.deepEqual(frames[6], { type: "message_update", usage: less(reply.usage), assistantMessageEvent: { type: "toolcall_end", contentIndex: 1, toolCall: less(call) } });
    assert.equal(reply.durationMs !== undefined && call.argumentsError !== undefined && reply.usage.cost.totalFromProvider === false, true, "and pi's own objects are left as they were");
  });

  test("C3: a run, a steer, a retry and a compaction emit the events and fields bind() reads", async () => {
    const { session, faux, events } = await scriptedSession();
    let steered = false;
    session.subscribe((e: any) => {
      if (e.type === "tool_execution_start" && !steered) {
        steered = true;
        void session.steer("and then this");
      }
    });
    faux.setResponses([
      fauxAssistantMessage([fauxText("calling"), fauxToolCall("echo", { text: "hi" })], { stopReason: "toolUse" }),
      fauxAssistantMessage("", { stopReason: "error", errorMessage: "503 Service Unavailable: the server is overloaded" }),
      fauxAssistantMessage("done"),
      fauxAssistantMessage("after the steer"),
    ]);
    await session.prompt("go");
    await session.waitForIdle();
    const summary = () => fauxAssistantMessage("## Summary\nthe conversation so far");
    faux.setResponses([summary(), summary(), summary()]);
    await session.compact();
    const types = new Set(events.map((e) => e.type));
    for (const t of [
      "agent_start", "agent_end", "agent_settled", "turn_end", "message_start", "message_update", "message_end", "tool_execution_start",
      "tool_execution_end", "queue_update", "compaction_start", "compaction_end", "entry_appended", "auto_retry_start", "auto_retry_end",
    ])
      assert.ok(types.has(t), `no ${t} event (saw ${[...types].join(", ")})`);
    const parts = new Set(events.filter((e) => e.type === "message_update").map((e) => e.assistantMessageEvent?.type));
    for (const t of ["text_start", "text_delta", "text_end", "toolcall_start", "toolcall_end"]) assert.ok(parts.has(t), `no message_update ${t}`);
    const end = events.find((e) => e.type === "message_end" && e.message?.role === "assistant");
    assert.ok(end.message.content && end.message.stopReason, "message_end carries the message");
    const tool = events.find((e) => e.type === "tool_execution_end");
    assert.equal(tool.toolName, "echo");
    assert.equal(typeof tool.toolCallId, "string");
    assert.equal(tool.isError, false);
    assert.ok(tool.result);
    const queue = events.find((e) => e.type === "queue_update");
    assert.ok(Array.isArray(queue.steering) && Array.isArray(queue.followUp), "queue_update has steering and followUp");
    const appended = events.find((e) => e.type === "entry_appended");
    assert.ok(appended.entry?.id && appended.entry?.type, "entry_appended carries the entry");
    const compacted = events.find((e) => e.type === "compaction_end");
    assert.ok(compacted.result, `compaction_end carries its result (${compacted.errorMessage ?? ""})`);
    assert.equal(compacted.willRetry, false);
    assert.equal(compacted.aborted, false);
    session.dispose();
  });

  test("C6: a tool_result handler's replacement content is what the toolResult entry stores and the next request sends", async () => {
    const ext = (api: any) => {
      api.registerTool({ name: "echo", label: "echo", description: "echo", parameters: Type.Object({ word: Type.String() }), execute: async (_id: string, p: { word: string }) => ({ content: [{ type: "text", text: p.word }], details: {} }) });
      api.on("tool_result", (event: any) => ({ content: [...event.content, { type: "text", text: "<appended>" }] }));
    };
    const { session, model, sm } = await quirkSession({ extensions: [ext] });
    model.reply({ toolCall: { name: "echo", arguments: { word: "hi" } } }, { text: "done" });
    await session.prompt("go");
    const stored = sm.getEntries().filter((e: any) => e.type === "message" && e.message.role === "toolResult");
    assert.deepEqual(stored.map((e: any) => e.message.content.map((b: any) => b.text)), [["hi", "<appended>"]], "the stored entry holds the replacement");
    const sent = (model.calls[1]!.context as any).messages.filter((m: any) => m.role === "toolResult");
    assert.deepEqual(sent.map((m: any) => m.content.map((b: any) => b.text)), [["hi", "<appended>"]], "and the next request sends it");
    session.dispose();
  });

  test("C5: prompt and steer take image content {type, data, mimeType} and store it as such", async () => {
    const { session, faux } = await scriptedSession();
    let steered = false;
    session.subscribe((e: any) => {
      if (e.type === "tool_execution_start" && !steered) {
        steered = true;
        void session.steer("and this one", [IMAGE]);
      }
    });
    faux.setResponses([fauxAssistantMessage([fauxToolCall("echo", { text: "x" })], { stopReason: "toolUse" }), fauxAssistantMessage("ok"), fauxAssistantMessage("ok again")]);
    await session.prompt("look", { images: [IMAGE] });
    await session.waitForIdle();
    const users = session.sessionManager.getEntries().filter((e: any) => e.type === "message" && e.message.role === "user") as any[];
    assert.equal(users.length, 2);
    for (const u of users) assert.deepEqual(u.message.content.find((c: any) => c.type === "image"), IMAGE);
    session.dispose();
  });

  // ---- The quirk canaries (QUIRKS.md). A failure means pi changed under a Sova workaround: find the row. ----

  test("P1 open-writes-nothing: building a session on a message-less file appends model and thinking through the manager's instance methods", async () => {
    const recorded = (name: string) => {
      const file = headerFile(name);
      SessionManager.open(file).appendModelChange("faux", "faux-1");
      return file;
    };
    // Unpatched, the SDK writes at construction, restating the recorded model.
    const plain = recorded("p1-plain");
    const before = readFileSync(plain, "utf8");
    const a = await quirkSession({ file: plain });
    const grown = readFileSync(plain, "utf8").slice(before.length).trimEnd().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(grown.map((e) => e.type), ["model_change", "thinking_level_change"], "fixed: construction no longer writes; Sova's deferral (openSession) may go");
    assert.deepEqual([grown[0].provider, grown[0].modelId], ["faux", "faux-1"], "the first append restates the recorded model (restatesRecordedModel drops it)");
    a.session.dispose();
    // Patched as openSession does, before construction: the instance properties take both calls, the file is untouched.
    const patched = recorded("p1-patched");
    const bytes = readFileSync(patched, "utf8");
    const calls: string[] = [];
    const b = await quirkSession({
      file: patched,
      beforeBuild(sm) {
        sm.appendModelChange = (provider: string, modelId: string) => (calls.push(`model ${provider}/${modelId}`), "");
        sm.appendThinkingLevelChange = (level: string) => (calls.push(`thinking ${level}`), "");
      },
    });
    assert.equal(readFileSync(patched, "utf8"), bytes, "opening through the patch writes nothing");
    assert.equal(calls.length, 2);
    assert.equal(calls[0], "model faux/faux-1");
    assert.match(calls[1]!, /^thinking \w+$/);
    b.session.dispose();
  });

  test("P2 compaction-write-wrap: compact() writes through the session manager's appendCompaction instance property", async () => {
    const { session, sm } = await quirkSession({ extensions: [compactor(summaryOf)] });
    await session.prompt("one");
    await session.prompt("two");
    const append = sm.appendCompaction;
    const ids: string[] = [];
    sm.appendCompaction = (...args: unknown[]) => {
      const id = append.apply(sm, args);
      ids.push(id);
      return id;
    };
    try {
      await session.compact();
    } finally {
      sm.appendCompaction = append;
    }
    assert.equal(ids.length, 1, "fixed or moved: compact() no longer writes through sm.appendCompaction; compactSession's wrap sees nothing");
    assert.equal(sm.getBranch().at(-1)?.id, ids[0]);
    assert.equal(sm.getBranch().at(-1)?.type, "compaction");
    session.dispose();
  });

  test("P3 compaction-error-text: pi's compaction refusals and its prompt-while-compacting error read as Sova matches them", async () => {
    const empty = await quirkSession();
    await assert.rejects(empty.session.compact(), (e: Error) => e.message.startsWith("Nothing to compact"));
    empty.session.dispose();
    let respond: (event: any) => unknown = summaryOf;
    const { session, model } = await quirkSession({ extensions: [compactor((e) => respond(e))] });
    model.reply({ text: "a longer reply, so there is something before the kept tail" }, { text: "and another" });
    await session.prompt("one");
    await session.prompt("two");
    await session.compact();
    await assert.rejects(session.compact(), (e: Error) => e.message === "Already compacted");
    await session.prompt("three");
    await session.prompt("four");
    respond = () => ({ cancel: true });
    await assert.rejects(session.compact(), (e: Error) => e.message === "Compaction cancelled");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    respond = async (e) => (await gate, summaryOf(e));
    const compacting = session.compact();
    await until(() => session.isCompacting, "the held compaction");
    await assert.rejects(session.prompt("during"), (e: Error) => e.message.startsWith("Cannot submit a prompt while compaction is in progress"));
    release();
    await compacting;
    session.dispose();
  });

  test("P4 already-processing: a prompt mid-run without streamingBehavior, and the agent's own prompt mid-run, fail /already processing/i", async () => {
    const { session, model } = await quirkSession();
    const release = model.hold();
    const run = session.prompt("one");
    await until(() => model.calls.length === 1, "the model call");
    await assert.rejects(session.prompt("two"), /already processing/i);
    // linkToSdk's race: the streaming check passed, then another run won; the agent refuses in the same words.
    await assert.rejects(Promise.resolve().then(() => session.agent.prompt({ role: "user", content: [{ type: "text", text: "three" }], timestamp: Date.now() })), /already processing/i);
    release();
    await run;
    session.dispose();
  });

  test("P5 settle-window: inside an agent_settled emit _isEmittingAgentSettled is true and a prompt resolves at once, its turn running after", async () => {
    const { session, model } = await quirkSession();
    const order: string[] = [];
    let inside: unknown;
    let deferred: Promise<void> | undefined;
    session.subscribe((e: any) => {
      if (e.type === "agent_end") order.push("agent_end");
      if (e.type !== "agent_settled" || deferred) return;
      inside = (session as any)._isEmittingAgentSettled;
      deferred = session.prompt("deferred");
      void deferred.then(() => order.push("resolved"));
    });
    await session.prompt("first");
    await until(() => order.filter((o) => o === "agent_end").length === 2, "the deferred turn");
    assert.equal(inside, true, "the private flag deliverTopicBatch reads is set inside the settle emit");
    assert.equal((session as any)._isEmittingAgentSettled, false, "and cleared after it");
    assert.deepEqual(order, ["agent_end", "resolved", "agent_end"], "fixed: the prompt is no longer deferred (or no longer resolves at once)");
    assert.equal(lastUser(model.calls[1]!), "deferred");
    session.dispose();

    // What Sova builds on it (§app.chat-processes/worker-instructions): a deferred prompt runs outside the
    // async context of the call that made it, so a keyed send labels nothing there (send-keys.ts); a keyed
    // item handed off from the queue during agent_settled waits the window out (queue.ts `settling`) and
    // its delivered user message carries exactly that key, once.
    const two = await quirkSession();
    const harness = new PiHarnessSession({ session: two.session } as never);
    const keys = new SendKeys();
    keys.watch(harness);
    let fired = false;
    const queue = new WebQueue({
      sdk: { hasQueued: () => harness.queue.hasQueued(), mirrorTotal: () => harness.queue.mirrorTotal(), mirrorFor: (k) => harness.queue.mirrorFor(k), mirrorHas: (k, t) => harness.queue.mirrorHas(k, t) },
      streaming: () => harness.isRunning(),
      settling: () => harness.inSettleWindow(),
      clearSdkQueue: () => harness.queue.clear(),
      guard() {},
      wake() {},
      // As ChatSession.handOffQueued: the SDK call inside the key's send; an idle one starts a turn, not awaited.
      handOff: async (item, streaming) => {
        const turn = keys.run(item.key, () => harness.send(item.text, streaming ? { delivery: item.kind } : undefined));
        if (streaming) await turn;
        else void turn.catch(() => {});
      },
      onGone() {},
      onChange() {},
      onHandOffError() {},
    });
    let unkeyedTwin: Promise<void> | undefined;
    two.session.subscribe((e: any) => {
      if (e.type !== "agent_settled" || fired) return;
      fired = true;
      // The control: a keyed send made straight into the window (no queue) is deferred and labels nothing.
      unkeyedTwin = keys.run("w:direct", () => harness.send("direct in the window"));
      queue.enqueue({ kind: "followUp", text: "keyed in the window", origin: "server", id: "q1", key: "w:s1" });
    });
    await two.session.prompt("first");
    await until(() => two.model.calls.length >= 3, "the deferred and the held turns");
    await unkeyedTwin;
    await two.session.waitForIdle?.();
    const userStarts = two.events.filter((e) => e.type === "message_start" && e.message?.role === "user");
    const keyedOnes = userStarts.filter((e) => keys.keyOf(e.message) === "w:s1");
    assert.equal(keyedOnes.length, 1, "the keyed hand-off's message carries its key, once");
    assert.equal(userText(keyedOnes[0].message), "keyed in the window");
    const direct = userStarts.find((e) => userText(e.message) === "direct in the window");
    assert.ok(direct, "the deferred prompt ran");
    assert.equal(keys.keyOf(direct.message), undefined, "fixed: a prompt deferred past the settle window now runs inside its sender's context");
    queue.close();
    two.session.dispose();
  });

  test("P6 refresh-context: a user entry appended outside a run reaches the agent's context after refreshContext()", async () => {
    const { session, model, sm } = await quirkSession();
    await session.prompt("first");
    const inContext = (t: string) => session.agent.state.messages.some((m: any) => m.role === "user" && userText(m) === t);
    const user = (text: string) => ({ role: "user", content: [{ type: "text", text }], timestamp: Date.now() });
    sm.appendMessage(user("queued one"));
    assert.equal(inContext("queued one"), false, "an append alone leaves the agent's context as it was");
    sm.appendMessage(user("queued two"));
    assert.equal(inContext("queued two"), false);
    session.refreshContext();
    assert.ok(inContext("queued one") && inContext("queued two"), "refreshContext() re-reads both, as PiHarnessSession.refreshContext relies on");
    await session.prompt("next");
    const users = (model.calls[1]!.context as any).messages.filter((m: any) => m.role === "user").map(userText);
    assert.deepEqual(users.slice(-3), ["queued one", "queued two", "next"]);
    session.dispose();
  });

  test("P7 user-turns-wrap: prompt, steer and followUp reach the agent by property lookup, and the object passed is the one message_start carries", async () => {
    const { session, model, events } = await quirkSession();
    const agent = session.agent as any;
    const claimed = new Map<string, unknown>();
    for (const name of ["prompt", "steer", "followUp"]) {
      const inner = agent[name];
      agent[name] = (...args: unknown[]) => {
        const input = args[0];
        const m = (Array.isArray(input) ? input : [input]).find((x: any) => x?.role === "user");
        if (m) claimed.set(name, m);
        return inner.apply(agent, args);
      };
    }
    const release = model.hold();
    const run = session.prompt("by prompt");
    await until(() => model.calls.length === 1, "the model call");
    await session.steer("by steer");
    await session.followUp("by followUp");
    release();
    await run;
    await until(() => model.calls.length === 3, "the steer and the follow-up");
    assert.deepEqual([...claimed.keys()].sort(), ["followUp", "prompt", "steer"], "each input reaches the agent through its own property");
    for (const [name, m] of claimed) {
      const start = events.find((e) => e.type === "message_start" && e.message?.role === "user" && userText(e.message) === `by ${name}`);
      assert.ok(start, `no message_start for ${name}`);
      assert.equal(start.message, m, `${name}: message_start carries the very object the agent was handed`);
    }
    session.dispose();
  });

  test("P8 stream-function: agent.streamFunction is read at each request, so one assigned after construction answers the next turn", async () => {
    const { session } = await quirkSession();
    await session.prompt("first");
    const seen: string[] = [];
    const inner = session.agent.streamFunction;
    session.agent.streamFunction = ((m: unknown, context: unknown, o: unknown) => (seen.push(lastUser({ context })), (inner as any)(m, context, o))) as never;
    await session.prompt("second");
    assert.deepEqual(seen, ["second"]);
    session.dispose();
  });

  test("P9 queue-one-bit: the mirror is spliced by text at message_start, so a delivered image-only steer leaves it and a twin's delivery takes a still-queued message's entry, while hasQueuedMessages() is the real queue; clearQueue() returns both kinds; continue() takes steering first", async () => {
    const { session, model } = await quirkSession();
    let release = model.hold();
    let run = session.prompt("first");
    await until(() => model.calls.length === 1, "the model call");
    await session.steer("", [IMAGE]);
    assert.deepEqual([...session.getSteeringMessages()], [""]);
    assert.equal(session.agent.hasQueuedMessages(), true);
    release();
    await run;
    assert.equal(lastUser(model.calls[1]!), "", "the image-only steer was delivered");
    assert.equal(session.agent.hasQueuedMessages(), false, "the agent's real queue is empty");
    assert.deepEqual([...session.getSteeringMessages()], [], "an image-only steer's empty text is spliced at delivery like any other (pi 1.5.1, #8612)");
    assert.deepEqual(session.clearQueue(), { steering: [], followUp: [] });
    release = model.hold();
    run = session.prompt("second");
    await until(() => model.calls.length === 3, "the model call");
    await session.steer("s");
    await session.followUp("f");
    assert.deepEqual(session.clearQueue(), { steering: ["s"], followUp: ["f"] });
    assert.equal(session.agent.hasQueuedMessages(), false, "clearQueue() empties the agent's queues too");
    release();
    await run;
    const user = (text: string) => ({ role: "user", content: [{ type: "text", text }], timestamp: Date.now() }) as never;
    // By text, never by identity: a delivered message takes the mirror entry of a still-queued one
    // with its text, so a non-empty mirror proves nothing and only the real queue proves delivery.
    release = model.hold();
    run = session.prompt("third");
    await until(() => model.calls.length === 4, "the model call");
    await session.followUp("twin");
    session.agent.steer(user("twin"));
    let atTwin: { followUp: string[]; queued: boolean } | undefined;
    model.reply(() => void (atTwin = { followUp: [...session.getFollowUpMessages()], queued: session.agent.hasQueuedMessages() }));
    release();
    await run;
    assert.equal(lastUser(model.calls[4]!), "twin", "the agent's own steer was delivered first");
    assert.deepEqual(atTwin, { followUp: [], queued: true }, "fixed: pi's mirror tracks delivery by identity; the one-bit reading and sdkTookHanded's guard (queue.ts) may go");
    assert.equal(model.calls.length, 6, "the follow-up was delivered after it");
    session.agent.followUp(user("follow"));
    session.agent.steer(user("steer"));
    await session.agent.continue();
    assert.deepEqual(model.calls.slice(-2).map(lastUser), ["steer", "follow"], "continue() drains steering before follow-ups");
    assert.equal(typeof session.agent.peekQueuedMessages, "function", "peekQueuedMessages, which Sova does not use yet, is still there");
    session.dispose();
  });

  test("P10 leaf-is-last-line: navigateTree({summarize:false}) writes nothing and moves only the in-memory leaf; open() takes the last line as the leaf", async () => {
    const file = headerFile("p10");
    const { session, sm } = await quirkSession({ file });
    await session.prompt("one");
    await session.prompt("two");
    const u2 = sm.getBranch().find((e: any) => e.type === "message" && e.message.role === "user" && userText(e.message) === "two");
    const bytes = readFileSync(file, "utf8");
    const last = sm.getLeafId();
    const result = await session.navigateTree(u2.id, { summarize: false });
    assert.equal(result.cancelled, false);
    assert.equal(readFileSync(file, "utf8"), bytes, "navigating writes nothing");
    assert.equal(sm.getLeafId(), u2.parentId, "the in-memory leaf moved to before the input");
    assert.equal(SessionManager.open(file).getLeafId(), last, "fixed: pi persists the leaf; rewindSession's marker may be unneeded");
    const marker = sm.appendCustomEntry("sova-contract-marker", {});
    const reopened = SessionManager.open(file);
    assert.equal(reopened.getLeafId(), marker, "an append after the move holds the leaf on reopen");
    assert.equal(reopened.getEntry(marker)?.parentId, u2.parentId);
    session.dispose();
  });

  test("P11 create-defers / open-flushed: a created session's appends stay unwritten until a user or assistant message; an opened header-only file writes each append at once", () => {
    const created = SessionManager.create(dir, join(dir, "p11-sessions"));
    created.appendCustomEntry("sova-contract", { n: 1 });
    const file = created.getSessionFile();
    assert.ok(file);
    assert.equal(existsSync(file), false, "a created file stays unwritten (Sova's creators write [header, ...seed] themselves)");
    const opened = headerFile("p11");
    SessionManager.open(opened).appendCustomEntry("sova-contract", { n: 2 });
    assert.equal(readFileSync(opened, "utf8").trimEnd().split("\n").length, 2, "an opened file takes the append at once");
  });

  test("P12 message-end-before-persist: message_end listeners run before the entry is appended; one microtask later it is the leaf", async () => {
    const { session, sm } = await quirkSession();
    const seen: { before: boolean; after?: boolean }[] = [];
    session.subscribe((e: any) => {
      if (e.type !== "message_end" || e.message?.role !== "user") return;
      const leafHolds = () => {
        const leaf = sm.getLeafId();
        return !!leaf && sm.getEntry(leaf)?.message === e.message;
      };
      const s: { before: boolean; after?: boolean } = { before: leafHolds() };
      seen.push(s);
      queueMicrotask(() => (s.after = leafHolds()));
    });
    await session.prompt("one");
    assert.deepEqual(seen, [{ before: false, after: true }], "fixed: pi now emits after persisting; markSend/markTopic/holdForEntryId's microtask may go");
    session.dispose();
  });

  test("P13 no-entry-appended: setThinkingLevel and a compaction write without entry_appended; an extension's appendEntry emits it", async () => {
    let ext: any;
    const { session, sm, events } = await quirkSession({ model: "faux-r", extensions: [compactor(summaryOf), (api) => void (ext = api)] });
    const appended = () => events.filter((e) => e.type === "entry_appended");
    const n0 = appended().length;
    session.setThinkingLevel(session.thinkingLevel === "low" ? "high" : "low");
    assert.equal(sm.getEntries().at(-1)?.type, "thinking_level_change");
    assert.equal(appended().length, n0, "fixed: setThinkingLevel emits entry_appended; setThinking's synthesized row may go");
    await session.prompt("one");
    await session.prompt("two");
    const n1 = appended().length;
    await session.compact();
    assert.equal(sm.getBranch().at(-1)?.type, "compaction");
    assert.equal(appended().length, n1, "fixed: a compaction emits entry_appended; refreshAfterCompaction's re-read may go");
    ext.appendEntry("sova-contract", { n: 1 });
    assert.equal(appended().length, n1 + 1);
    assert.equal(appended().at(-1).entry.customType, "sova-contract");
    session.dispose();
  });

  test("P14 command-direct-call: getCommand finds an extension's command with its source path, and its handler runs outside prompt() with createCommandContext()'s ctx", async () => {
    const extDir = join(dir, "p14", "extensions", "mode");
    mkdirSync(extDir, { recursive: true });
    const path = join(extDir, "index.ts");
    writeFileSync(
      path,
      'export default function (pi) {\n  pi.registerCommand("mode", { description: "contract fixture", handler: async (args, ctx) => {\n    globalThis.__sovaContractP14 = { args, branch: typeof ctx.sessionManager?.getBranch };\n  } });\n}\n',
    );
    const { session } = await quirkSession({ extensionPaths: [path] });
    const cmd = session.extensionRunner.getCommand("mode");
    assert.ok(cmd, "the command is found by name");
    assert.equal(typeof cmd.handler, "function");
    assert.match(cmd.sourceInfo?.path ?? "", /[\\/]extensions[\\/]mode[\\/]index\.ts$/, "the owner check (modeCommand) reads sourceInfo.path");
    await cmd.handler("sync", session.extensionRunner.createCommandContext());
    assert.deepEqual((globalThis as any).__sovaContractP14, { args: "sync", branch: "function" });
    session.dispose();
  });

  test("P15 accept-vs-complete: prompt() resolves at turn end while preflightResult(\"started\") fires at acceptance (\"handled\" for a handled command, no call for a refused prompt)", async () => {
    const { session, model, events } = await quirkSession({ extensions: [(api) => api.registerCommand("contract", { description: "fixture", handler: async () => {} })] });
    const order: string[] = [];
    const release = model.hold();
    const run = session.prompt("one", { preflightResult: (d) => void order.push(`preflight ${d}`) }).then(() => void order.push("resolved"));
    await until(() => model.calls.length === 1, "the model call");
    assert.deepEqual(order, ["preflight started"], "accepted, not yet complete");
    assert.equal(events.some((e) => e.type === "agent_end"), false);
    const refused: string[] = [];
    await assert.rejects(session.prompt("two", { preflightResult: (d) => void refused.push(d) }), /already processing/);
    assert.deepEqual(refused, [], "a refused prompt gets no preflight call (0.87.1: false); linkToSdk settles on the rejection");
    release();
    await run;
    assert.deepEqual(order, ["preflight started", "resolved"]);
    const handled: string[] = [];
    await session.prompt("/contract", { preflightResult: (d) => void handled.push(d) });
    assert.deepEqual(handled, ["handled"]);
    assert.equal(model.calls.length, 1, "a handled command makes no model call");
    session.dispose();
  });

  test("P16 custom-message-idle: sendCustomMessage with triggerTurn:false on an idle session appends at once and emits message_start then message_end", async () => {
    const { session, sm, events, model } = await quirkSession();
    const n = events.length;
    await session.sendCustomMessage({ customType: "sova-contract-note", content: "a note", display: true }, { triggerTurn: false });
    const last = sm.getEntries().at(-1);
    assert.equal(last?.type, "custom_message");
    assert.equal(last?.customType, "sova-contract-note");
    assert.deepEqual(events.slice(n).map((e) => `${e.type} ${e.message?.role}`), ["message_start custom", "message_end custom"]);
    assert.equal(model.calls.length, 0, "no turn");
    session.dispose();
  });

  test("P17 theme-global: initTheme registers the theme on globalThis under pi's Symbol.for key", () => {
    initTheme(undefined, false);
    const theme = (globalThis as any)[Symbol.for("@earendil-works/pi-coding-agent:theme")];
    assert.equal(typeof theme, "object", "fixed or renamed: currentTheme (harness/pi/ui-bridge.ts) reads this key");
    assert.ok(theme);
  });

  test("P18 warmup-shutdown: bindExtensions emits session_start; a bare dispose() skips session_shutdown, which the runner's emit delivers", async () => {
    const counter = (seen: string[]) => (api: any) => {
      api.on("session_start", () => void seen.push("start"));
      api.on("session_shutdown", () => void seen.push("shutdown"));
    };
    const bare: string[] = [];
    const a = await quirkSession({ extensions: [counter(bare)] });
    assert.deepEqual(bare, ["start"], "bindExtensions emits session_start");
    a.session.dispose();
    assert.deepEqual(bare, ["start"], "fixed: dispose() now emits session_shutdown; warmClaudeCodeProvider's own emit would double it");
    const warm: string[] = [];
    const b = await quirkSession({ extensions: [counter(warm)] });
    assert.equal(b.session.extensionRunner.hasHandlers("session_shutdown"), true);
    await b.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" } as never);
    b.session.dispose();
    assert.deepEqual(warm, ["start", "shutdown"]);
  });

  test("P41 skill-input-expansion: the input hook sees /skill: before pi expands it, a transform isn't expanded again, Sova's form is pi's, and pi leaves a skill it can't parse as typed", async () => {
    const skills = join(dir, "skills");
    const put = (name: string, text: string) => {
      mkdirSync(join(skills, name), { recursive: true });
      writeFileSync(join(skills, name, "SKILL.md"), text);
    };
    put("contract-plain", "---\nname: contract-plain\ndescription: plain\n---\n\nThe body.\n");
    put("contract-later", "---\nname: contract-later\ndescription: later\n---\n\nLater body.\n");
    const heard: string[] = [];
    const ext = (api: any) =>
      api.on("input", (e: any) => {
        heard.push(e.text);
        return e.text.startsWith("/skill:contract-later") ? { action: "transform", text: "/skill:contract-plain already transformed" } : { action: "continue" };
      });
    const { session, model } = await quirkSession({ extensions: [ext] });
    const said = () => {
      const last = (model.calls.at(-1)!.context as { messages: { role: string; content: { text?: string }[] }[] }).messages.filter((m) => m.role === "user").at(-1)!;
      return last.content.map((c) => c.text ?? "").join("");
    };
    const file = join(skills, "contract-plain", "SKILL.md");
    await session.prompt("/skill:contract-plain go");
    assert.equal(heard[0], "/skill:contract-plain go", "fixed or moved: the input event no longer runs before the expansion");
    assert.equal(said(), expandedSkill({ name: "contract-plain", filePath: file, skillDir: join(skills, "contract-plain"), body: "The body.", args: "go" }), "pi's form changed: expandedSkill and server/skills.ts's parser follow it");
    await session.prompt("/skill:contract-later");
    assert.ok(said().startsWith('<skill name="contract-plain"'), "pi expands a transform's text after all: drop nothing, but the hook's result gets expanded twice for a body that starts /skill:");
    assert.throws(() => pi.agent.stripFrontmatter("---\ndescription: a: b\n---\nBody"), "fixed: pi's parser reads this; the hook's rescue expansion may go");
    rmSync(skills, { recursive: true, force: true });
    session.dispose();
  });

  test("P42 skill-loader-diagnostics: a dropped skill is a warning naming its file, a loser a collision, noSkills still loads additional paths, a skill folder path loads that skill, one file twice is silent", async () => {
    const at = join(dir, `p41-${Math.random().toString(36).slice(2)}`);
    const cwd = join(at, "cwd");
    mkdirSync(cwd, { recursive: true });
    const put = (rel: string, text: string) => {
      mkdirSync(join(at, rel), { recursive: true });
      writeFileSync(join(at, rel, "SKILL.md"), text);
    };
    put("a/one", "---\nname: one\ndescription: one\n---\nbody\n");
    put("a/colon", "---\nname: colon\ndescription: bad: colon\n---\nbody\n");
    put("a/bare", "---\nname: bare\n---\nbody\n");
    put("b/one", "---\nname: one\ndescription: another one\n---\nbody\n");
    put("c/solo", "---\nname: solo\ndescription: solo\n---\nbody\n");
    put("c/solo/below", "---\nname: below\ndescription: below\n---\nbody\n");
    const load = async (o: Record<string, unknown>) => {
      const loader = new DefaultResourceLoader({ cwd, agentDir: at, noExtensions: true, ...o } as never);
      await loader.reload();
      return loader.getSkills();
    };
    let seen: { skills: { name: string }[]; diagnostics: { type: string; path?: string; message: string; collision?: { name: string; winnerPath: string; loserPath: string } }[] } | undefined;
    const { skills, diagnostics } = await load({ additionalSkillPaths: [join(at, "a"), join(at, "b"), join(at, "a/one")], skillsOverride: (base: never) => ((seen = base), base) });
    assert.ok(seen, "skillsOverride is called");
    assert.deepEqual(skills.map((s: { name: string }) => s.name).sort(), ["one"]);
    assert.ok(diagnostics.some((d: { type: string; path?: string }) => d.type === "warning" && d.path === join(at, "a/colon/SKILL.md")), "a parse failure names its file");
    assert.ok(diagnostics.some((d: { type: string; path?: string; message: string }) => d.type === "warning" && d.path === join(at, "a/bare/SKILL.md") && d.message === "description is required"), "skillProblemsOf reads this message");
    const collisions = diagnostics.filter((d: { type: string }) => d.type === "collision");
    assert.equal(collisions.length, 1, "one loser; the same file twice says nothing");
    assert.deepEqual((collisions[0] as { collision?: unknown }).collision, { resourceType: "skill", name: "one", winnerPath: join(at, "a/one/SKILL.md"), loserPath: join(at, "b/one/SKILL.md") });
    assert.equal(skills[0]!.sourceInfo.path, join(at, "a/one/SKILL.md"));
    const none = await load({ noSkills: true, additionalSkillPaths: [join(at, "c/solo")] });
    assert.deepEqual(none.skills.map((s: { name: string }) => s.name), ["solo"], "fixed: noSkills now wins, and withSkillSources's guard may go; a skill folder path stops at its own SKILL.md");
    assert.deepEqual(pi.agent.loadSkillsFromDir({ dir: join(at, "c"), source: "project" }).skills.map((s: { name: string }) => s.name), ["solo"]);
  });

  test("P43 settings-files: pi's settings are <agentDir>/settings.json and <cwd>/<CONFIG_DIR_NAME>/settings.json read through SettingsStorage.withLock, and a folder's loader reload reads them and writes none", async () => {
    const at = join(dir, `p43-${Math.random().toString(36).slice(2)}`);
    const cwd = join(at, "cwd");
    const agentDir = join(at, "agent");
    mkdirSync(join(cwd, pi.agent.CONFIG_DIR_NAME), { recursive: true });
    mkdirSync(join(at, "gs", "g"), { recursive: true });
    mkdirSync(join(at, "ps", "p"), { recursive: true });
    mkdirSync(agentDir, { recursive: true });
    writeFileSync(join(at, "gs", "g", "SKILL.md"), "---\nname: g\ndescription: g\n---\nbody\n");
    writeFileSync(join(at, "ps", "p", "SKILL.md"), "---\nname: p\ndescription: p\n---\nbody\n");
    const global = { skills: [join(at, "gs")] };
    const project = { skills: [join(at, "ps")] };
    writeFileSync(join(agentDir, "settings.json"), JSON.stringify(global));
    writeFileSync(join(cwd, pi.agent.CONFIG_DIR_NAME, "settings.json"), JSON.stringify(project));
    const own = SettingsManager.create(cwd, agentDir);
    assert.deepEqual([own.getGlobalSettings().skills, own.getProjectSettings().skills], [global.skills, project.skills], "pi's files are where Sova reads them");
    const reads: string[] = [];
    let writes = 0;
    const text = { global: JSON.stringify(global), project: JSON.stringify(project) } as Record<string, string>;
    const settingsManager = SettingsManager.fromStorage({
      withLock(scope: string, fn: (current: string | undefined) => string | undefined) {
        reads.push(scope);
        if (fn(text[scope]) !== undefined) writes++;
      },
    });
    const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, noExtensions: true } as never);
    await loader.reload();
    assert.deepEqual(loader.getSkills().skills.map((s: { name: string }) => s.name).sort(), ["g", "p"], "the loader takes both scopes from the storage");
    assert.ok(reads.includes("global") && reads.includes("project"), "each scope is read through withLock");
    assert.equal(writes, 0, "a reload writes no settings");
  });

  test("P44 context-file-walk: pi lists the agent dir's file first, then each folder's first context file from the typed cwd up to the root as join(folder, name), hands the override the whole list at every reload, and shadows a nested worktree's main-checkout file", async () => {
    const at = join(dir, `p44-${Math.random().toString(36).slice(2)}`);
    const put = (rel: string, text = rel) => {
      mkdirSync(dirname(join(at, rel)), { recursive: true });
      writeFileSync(join(at, rel), text);
    };
    put("agent/AGENTS.md");
    put("AGENTS.md");
    put("repo/CLAUDE.md");
    put("repo/AGENTS.MD");
    put("repo/sub/CLAUDE.md");
    put("repo/sub/AGENTS.override.md");
    symlinkSync(join(at, "repo"), join(at, "link"));
    // A disk that ignores case (macOS's default) finds repo's AGENTS.MD under pi's first-listed name, AGENTS.md.
    const upper = existsSync(join(at, "repo", "AGENTS.md")) ? "AGENTS.md" : "AGENTS.MD";
    const listed = async (cwd: string) => {
      const seen: string[][] = [];
      const loader = new DefaultResourceLoader({ cwd, agentDir: join(at, "agent"), noExtensions: true, noSkills: true, agentsFilesOverride: (base: { agentsFiles: { path: string }[] }) => (seen.push(base.agentsFiles.map((f) => f.path)), base) } as never);
      await loader.reload();
      await loader.reload();
      const paths = loader.getAgentsFiles().agentsFiles.map((f: { path: string }) => f.path);
      assert.equal(seen.length, 2, "the override runs at every reload");
      assert.deepEqual(seen[1], paths, "the override gets the whole list");
      return paths.filter((p: string) => p.startsWith(at + "/"));
    };
    assert.deepEqual(
      await listed(join(at, "repo", "sub")),
      [join(at, "agent", "AGENTS.md"), join(at, "AGENTS.md"), join(at, "repo", upper), join(at, "repo", "sub", "AGENTS.override.md")],
      "the agent dir's first, then every folder up to the root, outermost first, each its first name",
    );
    assert.deepEqual(
      await listed(join(at, "link", "sub")),
      [join(at, "agent", "AGENTS.md"), join(at, "AGENTS.md"), join(at, "link", upper), join(at, "link", "sub", "AGENTS.override.md")],
      "a linked cwd is walked as typed, never by its real path",
    );
    // A nested linked worktree, as git writes it: its .git file names a git dir whose commondir is the main checkout's.
    put("main/.git/HEAD", "ref: refs/heads/main\n");
    put("main/.git/worktrees/wt/HEAD", "ref: refs/heads/wt\n");
    put("main/.git/worktrees/wt/commondir", "../..\n");
    put("main/wt/.git", `gitdir: ${join(at, "main", ".git", "worktrees", "wt")}\n`);
    put("main/AGENTS.md");
    assert.ok((await listed(join(at, "main", "wt"))).includes(join(at, "main", "AGENTS.md")), "a worktree with no file of its own inherits the main checkout's");
    put("main/wt/AGENTS.md");
    assert.deepEqual(await listed(join(at, "main", "wt")), [join(at, "agent", "AGENTS.md"), join(at, "AGENTS.md"), join(at, "main", "wt", "AGENTS.md")], "its own file shadows the main checkout's");
  });

  test("P45 project-skill-paths: a skill pi finds through a linked skill folder (an ancestor .agents/skills up to the repository's top, an additional path) is listed and handed to skillsOverride by the path it walked, never its real one, and a dropped one's warning names that path", async () => {
    const at = join(dir, `p45-${Math.random().toString(36).slice(2)}`);
    const skill = (rel: string, name: string, description = `The ${name} skill.`) => {
      mkdirSync(join(at, rel), { recursive: true });
      writeFileSync(join(at, rel, "SKILL.md"), `---\nname: ${name}\ndescription: ${description}\n---\nbody\n`);
    };
    skill("outside/away", "away");
    skill("outside/bad", "bad", "bad: colon");
    skill("outside/extra/far", "far");
    mkdirSync(join(at, "repo", ".git"), { recursive: true });
    mkdirSync(join(at, "repo", ".agents", "skills"), { recursive: true });
    mkdirSync(join(at, "repo", "sub", ".claude"), { recursive: true });
    mkdirSync(join(at, "agent"), { recursive: true });
    symlinkSync(join(at, "outside", "away"), join(at, "repo", ".agents", "skills", "away"));
    symlinkSync(join(at, "outside", "bad"), join(at, "repo", ".agents", "skills", "bad"));
    symlinkSync(join(at, "outside", "extra"), join(at, "repo", "sub", ".claude", "skills"));
    let seen: { skills: { name: string; filePath: string }[]; diagnostics: { type: string; path?: string }[] } | undefined;
    let calls = 0;
    const loader = new DefaultResourceLoader({ cwd: join(at, "repo", "sub"), agentDir: join(at, "agent"), noExtensions: true, additionalSkillPaths: [join(at, "repo", "sub", ".claude", "skills")], skillsOverride: (base: never) => ((seen = base), calls++, base) } as never);
    await loader.reload();
    await loader.reload();
    assert.equal(calls, 2, "the override runs at every reload");
    const byName = Object.fromEntries(seen!.skills.map((s) => [s.name, s.filePath]));
    assert.equal(byName.away, join(at, "repo", ".agents", "skills", "away", "SKILL.md"), "an ancestor .agents/skills skill through a link, by the walked path");
    assert.equal(byName.far, join(at, "repo", "sub", ".claude", "skills", "far", "SKILL.md"), "an additional path's skill through a link, by the walked path");
    assert.ok(seen!.diagnostics.some((d) => d.type === "warning" && d.path === join(at, "repo", ".agents", "skills", "bad", "SKILL.md")), "a dropped one's warning names the walked path");
  });

  test("P39 base-prompt-sections: a command context's getSystemPromptOptions() is the live base options, whose sections build the prompt, and a tool change replaces it", async () => {
    let get: (() => any) | undefined;
    const ext = (api: any) =>
      api.registerCommand("contract-sections", { description: "contract fixture", handler: async (_args: string, ctx: any) => void (get = ctx.getSystemPromptOptions) });
    const { session } = await quirkSession({ extensions: [ext] });
    await session.extensionRunner.getCommand("contract-sections")!.handler("", session.extensionRunner.createCommandContext());
    const sections = get!().sections;
    assert.ok(sections, "the base options carry a sections object");
    sections.mode = "CONTRACT-BASE-SECTION";
    assert.match(session.systemPrompt, /CONTRACT-BASE-SECTION/, "the prompt is built from the live base options (the mode engine's syncHostSection)");
    session.setActiveToolsByName(session.getActiveToolNames());
    assert.doesNotMatch(session.systemPrompt, /CONTRACT-BASE-SECTION/, "fixed: a rebuild keeps extension sections; the engine's re-sync at every run start and switch may go");
    assert.notEqual(get!().sections, sections, "a rebuild hands out a new base object, so the getter is read again each time");
    session.dispose();
  });

  test("P53 docs-section: pi's docs pointer is the prompt section named docs, naming getReadmePath, getDocsPath and getExamplesPath, and a docs section set in the base options replaces it", async () => {
    let get: (() => any) | undefined;
    const ext = (api: any) =>
      api.registerCommand("contract-docs", { description: "contract fixture", handler: async (_args: string, ctx: any) => void (get = ctx.getSystemPromptOptions) });
    const { session } = await quirkSession({ extensions: [ext] });
    await session.extensionRunner.getCommand("contract-docs")!.handler("", session.extensionRunner.createCommandContext());
    const docs = /<docs>\n([\s\S]*?)\n<\/docs>/.exec(session.systemPrompt)?.[1] ?? "";
    for (const path of [pi.agent.getReadmePath(), pi.agent.getDocsPath(), pi.agent.getExamplesPath()]) assert.ok(docs.includes(path), `pi's docs section names ${path} (foldPiDocs names the same three)`);
    get!().sections.docs = "CONTRACT-DOCS";
    assert.match(session.systemPrompt, /<docs>\nCONTRACT-DOCS\n<\/docs>/, "a docs section the base options carry is the prompt's docs section");
    assert.ok(!session.systemPrompt.includes(pi.agent.getExamplesPath()), "it replaces pi's own pointer whole");
    session.dispose();
  });

  test("P19 rebuild-prompt: setActiveToolsByName(getActiveToolNames()) re-reads the loader's appendSystemPrompt parts", async () => {
    const parts: string[] = [];
    const { session, model } = await quirkSession({
      appendSystemPrompt: (base) => (parts.splice(0, parts.length, ...base, "CONTRACT-PART-ONE"), parts),
    });
    await session.prompt("one");
    assert.match(systemPromptOf(model.calls[0]!), /CONTRACT-PART-ONE/);
    parts.splice(parts.length - 1, 1, "CONTRACT-PART-TWO");
    await session.prompt("two");
    assert.match(systemPromptOf(model.calls[1]!), /CONTRACT-PART-ONE/, "fixed: a run re-reads the parts itself; LivePrompt.rebase's rebuild may go");
    assert.doesNotMatch(systemPromptOf(model.calls[1]!), /CONTRACT-PART-TWO/);
    session.setActiveToolsByName(session.getActiveToolNames());
    assert.match(session.systemPrompt, /CONTRACT-PART-TWO/);
    assert.doesNotMatch(session.systemPrompt, /CONTRACT-PART-ONE/);
    await session.prompt("three");
    assert.match(systemPromptOf(model.calls[2]!), /CONTRACT-PART-TWO/, "the next request carries the new part");
    session.dispose();
  });

  test("P20 model-restore-gate: the SDK restores a recorded model only when the branch has messages", async () => {
    const settings = { defaultProvider: "faux", defaultModel: "faux-1" };
    const empty = headerFile("p20-empty");
    SessionManager.open(empty).appendModelChange("faux", "faux-2");
    const a = await quirkSession({ file: empty, model: null, settings });
    assert.equal(a.session.model?.id, "faux-1", "fixed: a message-less file's recorded model is restored; recordedModelForEmptyBranch may go");
    a.session.dispose();
    const used = headerFile("p20-used");
    const sm = SessionManager.open(used);
    sm.appendModelChange("faux", "faux-2");
    sm.appendMessage({ role: "user", content: [{ type: "text", text: "hi" }], timestamp: Date.now() } as never);
    const b = await quirkSession({ file: used, model: null, settings });
    assert.equal(b.session.model?.id, "faux-2", "with messages the recorded model is restored");
    b.session.dispose();
  });

  test("P22 declared-tools: agent.state.tools is the declared set with the loadout's descriptions, _hiddenDeclarations what requests leave out, sourceInfo.path names the source", async () => {
    /** The tools a request declared: its system messages' toolsAdded, less toolsRemoved, in order. */
    const declaredIn = (call: { context: unknown }) => {
      const tools = new Map<string, string>();
      for (const m of (call.context as { messages: any[] }).messages) {
        if (m.role !== "system") continue;
        for (const r of m.toolsRemoved ?? []) tools.delete(typeof r === "string" ? r : r.name);
        for (const t of m.toolsAdded ?? []) tools.set(t.name, t.description);
      }
      return tools;
    };
    for (const mode of ["on", "only"] as const) {
      const tools = (api: any) => {
        // A tool that orchestrates others (pi's ToolDefinition.prepareLoadout): it rewords echo's
        // declaration, and in "only" hides it from requests.
        api.registerTool({
          name: "orch", label: "orch", description: "Orchestrate.", parameters: Type.Object({}),
          prepareLoadout: () => ({ descriptions: { echo: "Echo a word.\n\nOrch: `orch` calls it too." }, hiddenDeclarations: mode === "only" ? ["echo"] : [] }),
          execute: async () => ({ content: [], details: {} }),
        });
        api.registerTool({ name: "echo", label: "echo", description: "Echo a word.", parameters: Type.Object({ word: Type.String() }), execute: async () => ({ content: [], details: {} }) });
      };
      const { session, model } = await quirkSession({ extensions: [{ name: "contract-tools", factory: tools } as never], builtinTools: true });
      const s = session as any;
      session.setActiveToolsByName(["read", "echo", "orch"]);
      const state = s.agent.state.tools as { name: string; description: string }[];
      assert.deepEqual(state.map((t) => t.name), ["read", "orch", "echo"], "the named tools, each where it already was: pi keeps the order of tools that stay active, whatever order they are named in (1.5.0, #11495)");
      assert.deepEqual(session.getActiveToolNames(), state.map((t) => t.name), "getActiveToolNames() is agent.state.tools' order");
      const registry = new Map(session.getAllTools().map((t: any) => [t.name, t]));
      const echo = state.find((t) => t.name === "echo")!;
      if (mode === "on") {
        assert.equal((registry.get("echo") as any).description, "Echo a word.", "the registry keeps the tool's own description");
        assert.match(echo.description, /^Echo a word\.\n\nOrch: `orch` calls it too\./, "the loadout's description is on agent.state.tools");
      }
      assert.ok(s._hiddenDeclarations instanceof Set, "_hiddenDeclarations is a Set");
      assert.equal(s._hiddenDeclarations.has("echo"), mode === "only", "a prepareLoadout hook's hiddenDeclarations hide a declaration");
      assert.equal((registry.get("read") as any).sourceInfo.path, "builtin:read");
      assert.equal((registry.get("echo") as any).sourceInfo.path, "<inline:contract-tools>");
      model.reply({ text: "ok" });
      await session.prompt("go");
      const sent = declaredIn(model.calls[0]!);
      const expected = state.filter((t) => !s._hiddenDeclarations.has(t.name));
      assert.deepEqual([...sent.keys()].sort(), expected.map((t) => t.name).sort(), "the request declares agent.state.tools less the hidden ones");
      for (const t of expected) assert.equal(sent.get(t.name), t.description, `${t.name}: the request's description is agent.state.tools'`);
      session.dispose();
    }
  });

  test("P23 turn-end-loadout: a tool registered at turn_end is declared in the next request of the same run, beside the steered message; one registered at turn_start is not", async () => {
    /** The tools a request declared: its system messages' toolsAdded, less toolsRemoved. */
    const declaredIn = (call: { context: unknown }) => {
      const tools = new Set<string>();
      for (const m of (call.context as { messages: any[] }).messages) {
        if (m.role !== "system") continue;
        for (const r of m.toolsRemoved ?? []) tools.delete(typeof r === "string" ? r : r.name);
        for (const t of m.toolsAdded ?? []) tools.add(t.name);
      }
      return tools;
    };
    const tool = (name: string) => ({ name, label: name, description: `The ${name} tool.`, parameters: Type.Object({}), execute: async () => ({ content: [{ type: "text", text: name }], details: {} }) });
    let turnEnds = 0;
    let turnStarts = 0;
    const late = (api: any) => {
      api.registerTool(tool("echo"));
      api.registerTool(tool("activated"));
      api.on("session_start", () => api.setActiveTools(api.getActiveTools().filter((n: string) => n !== "activated")));
      // The first step's end and the second step's start, both inside the one run.
      api.on("turn_end", () => {
        if (++turnEnds !== 1) return;
        api.registerTool(tool("at_turn_end"));
        api.setActiveTools([...api.getActiveTools(), "activated"]);
      });
      api.on("turn_start", () => {
        if (++turnStarts === 2) api.registerTool(tool("at_turn_start"));
      });
    };
    const { session, model } = await quirkSession({ extensions: [{ name: "contract-late", factory: late } as never] });
    model.reply(
      async () => {
        await session.steer("steered while the tool ran");
        return { toolCall: { name: "echo", arguments: {} } };
      },
      { toolCall: { name: "echo", arguments: {} } },
      { text: "done" },
    );
    await session.prompt("go");
    assert.equal(model.calls.length, 3, "one run, three requests");
    const [first, second, third] = model.calls.map(declaredIn);
    assert.ok(first!.has("echo") && !first!.has("at_turn_end"), "the first request: the tools from the start");
    assert.ok(second!.has("at_turn_end"), "registered at turn_end: declared in the next request of the same run");
    assert.ok(!first!.has("activated") && second!.has("activated"), "activated at turn_end: the same (offeredToolExtension)");
    assert.ok(JSON.stringify((model.calls[1]!.context as { messages: unknown[] }).messages).includes("steered while the tool ran"), "the request that carries the steered message");
    assert.ok(!second!.has("at_turn_start"), "registered at turn_start: too late for that request (fixed: pi builds the loadout after turn_start)");
    assert.ok(third!.has("at_turn_start"), "the control: it is declared in the request after");
    session.dispose();
  });

  test("project_verbs arriving at turn_end, on P23 (§app.project-services/tool-offered): the tool joins after the chat's others and a reopen lists it in a fresh chat's order without changing the request, the first request unchanged where it was offered, and the run's prompt sections kept", async () => {
    const { offeredToolExtension } = await import("../../served-tools");
    const tool = (name: string) => ({ name, label: name, description: `The ${name} tool.`, parameters: Type.Object({}), execute: async () => ({ content: [{ type: "text", text: name }], details: {} }) });
    /** Tools before and after the gated one, and a section written as the mode engine writes it, at every run's start. */
    const chat = (offered: () => boolean) => [
      { name: "before", factory: (api: any) => {
        api.registerTool(tool("earlier"));
        api.on("before_agent_start", (e: any) => void (e.systemPromptOptions.sections.mode = "CONTRACT-MODE-SECTION"));
      } },
      offeredToolExtension({ name: "gated", factory: (api: any) => void api.registerTool(tool("gated")) }, "gated", async () => offered()),
      { name: "after", factory: (api: any) => void api.registerTool(tool("later")) },
    ];
    const toolsOf = (call: { context: unknown }) => {
      const out: string[] = [];
      for (const m of (call.context as { messages: any[] }).messages) {
        if (m.role !== "system") continue;
        for (const r of m.toolsRemoved ?? []) out.splice(out.indexOf(typeof r === "string" ? r : r.name), 1);
        for (const t of m.toolsAdded ?? []) out.push(t.name);
      }
      return out;
    };

    const fresh = await quirkSession({ extensions: chat(() => true) as never });
    const order = fresh.session.getActiveToolNames();
    assert.ok(order.indexOf("earlier") < order.indexOf("gated") && order.indexOf("gated") < order.indexOf("later"), `the control: ${order}`);
    fresh.model.reply({ text: "done" });
    await fresh.session.prompt("go");
    assert.deepEqual(toolsOf(fresh.model.calls[0]!), order, "offered from the start: the first request has it, in its place");
    fresh.session.dispose();

    let yes = false;
    const file = headerFile("offered-arrival");
    const { session, model } = await quirkSession({ file, extensions: chat(() => yes) as never });
    assert.deepEqual(session.getActiveToolNames(), order.filter((n: string) => n !== "gated"), "not offered: gone as the chat opens");
    model.reply(
      async () => {
        yes = true;
        return { toolCall: { name: "earlier", arguments: {} } };
      },
      { text: "done" },
    );
    await session.prompt("go");
    assert.equal(model.calls.length, 2, "one run, two requests");
    assert.ok(!toolsOf(model.calls[0]!).includes("gated"), "the first request doesn't have it");
    assert.ok(toolsOf(model.calls[1]!).includes("gated"), "the step after setup arrived does");
    assert.deepEqual(session.getActiveToolNames(), [...order.filter((n: string) => n !== "gated"), "gated"], "pi keeps the active tools where they are and appends the arrival (1.5.0, #11495); the reopen below changes no request");
    assert.deepEqual([...toolsOf(model.calls[1]!)].sort(), [...order].sort());
    assert.match(systemPromptOf(model.calls[1]!), /CONTRACT-MODE-SECTION/, "the tool change keeps the run's sections for the rest of the run (P39)");
    model.reply({ text: "again" });
    await session.prompt("next");
    assert.match(systemPromptOf(model.calls[2]!), /CONTRACT-MODE-SECTION/, "and the next run's start writes them again");
    session.dispose();

    const reopened = await quirkSession({ file, extensions: chat(() => yes) as never });
    assert.deepEqual(reopened.session.getActiveToolNames(), order, "reopened: a fresh chat's order");
    reopened.model.reply({ text: "back" });
    await reopened.session.prompt("back again");
    const updates = (reopened.model.calls[0]!.context as { messages: any[] }).messages.filter((m) => m.role === "system");
    assert.ok(updates.length >= 2, "the control: the transcript's system messages are in the request");
    assert.equal(updates.at(-1).sections?.tools, undefined, "the tool list in the prompt doesn't change at a reopen, whatever the order");
    assert.equal((updates.at(-1).toolsAdded ?? []).length, 0, "nor does the declared set");
    reopened.session.dispose();
  });

  test("P24 own-code-discovery: resolve() is the loader's only source of discovered extension paths: patched, the same extensions load, Sova's from the copy", async () => {
    const { createAgentSessionServices, DefaultPackageManager } = pi.agent;
    const t = join(dir, "p24");
    const ext = (file: string, name: string) => {
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, `export default (pi) => { pi.registerCommand(${JSON.stringify(name)}, { description: "p24", handler: async () => {} }); };\n`);
    };
    // A Sova checkout and its copy; the agent dir links into the checkout.
    ext(join(t, "live", "pi-config", "extensions", "linked", "index.ts"), "linked");
    ext(join(t, "own", "pi-config", "extensions", "linked", "index.ts"), "linked");
    const agentDir = join(t, "agent");
    mkdirSync(join(agentDir, "extensions"), { recursive: true });
    symlinkSync(join(t, "live", "pi-config", "extensions", "linked"), join(agentDir, "extensions", "linked"));
    ext(join(agentDir, "extensions", "plain.ts"), "plain");
    ext(join(agentDir, "extensions", "off.ts"), "off");
    // A package with an extensions filter, and a project's own extension.
    ext(join(t, "pkg", "a.ts"), "pkg-a");
    ext(join(t, "pkg", "b.ts"), "pkg-b");
    writeFileSync(join(t, "pkg", "package.json"), JSON.stringify({ name: "p24-pkg", pi: { extensions: ["./a.ts", "./b.ts"] } }));
    writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ extensions: ["!off.ts"], packages: [{ source: join(t, "pkg"), extensions: ["a.ts"] }] }));
    const cwd = join(t, "proj");
    ext(join(cwd, ".pi", "extensions", "proj.ts"), "proj");

    const modelRuntime = await ModelRuntime.create({ authPath: join(t, "auth.json"), modelsPath: null, refreshOnCreate: false });
    const loaded = async () => {
      const services = await createAgentSessionServices({ cwd, agentDir, modelRuntime });
      return new Map<string, string>(services.resourceLoader.getExtensions().extensions.flatMap((e: any) => [...e.commands.keys()].map((k: string) => [k, realpathSync(e.resolvedPath ?? e.path)])));
    };
    const before = await loaded();
    assert.deepEqual([...before.keys()].sort(), ["linked", "pkg-a", "plain", "proj"], "the control: the linked, plain, filtered-package and project extensions load, the disabled one doesn't");
    assert.equal(before.get("linked"), realpathSync(join(t, "live", "pi-config", "extensions", "linked", "index.ts")));
    const unpatch = patchResolve(DefaultPackageManager, { own: realpathSync(join(t, "own")), live: realpathSync(join(t, "live")) });
    try {
      const after = await loaded();
      assert.deepEqual([...after.keys()].sort(), [...before.keys()].sort(), "the same extensions");
      assert.equal(after.get("linked"), realpathSync(join(t, "own", "pi-config", "extensions", "linked", "index.ts")), "fixed?: pi's loader no longer takes discovered extensions from its package manager's resolve()");
      for (const k of ["pkg-a", "plain", "proj"]) assert.equal(after.get(k), before.get(k), k);
    } finally {
      unpatch();
    }
  });

  test("P46 own-code-pi-rules: own-code's copies answer as pi does: a directory's extension entries, and each entry on or off by the user's patterns, over a table of shapes and patterns", async () => {
    const { DefaultPackageManager } = pi.agent;
    // Under the home folder (the runner's throwaway one), so a `~/…` pattern can name an entry.
    const t = realpathSync(mkdtempSync(join(homedir(), "sova-p46-")));
    underHome.push(t);
    const agentDir = join(t, "agent");
    const ext = join(agentDir, "extensions");
    const put = (rel: string, text = "export default () => {};\n") => (mkdirSync(dirname(join(ext, rel)), { recursive: true }), writeFileSync(join(ext, rel), text));
    // Each shape resolveExtensionEntries tells apart: index.ts; index.js only; both (index.ts wins); a manifest (one entry missing, one
    // without ./) beside an index it shadows; a manifest whose entries are all missing (the index wins); nothing.
    put("dirts/index.ts");
    put("dirjs/index.js");
    put("both/index.ts");
    put("both/index.js");
    for (const f of ["a.ts", "b.ts", "index.ts"]) put(`pkg/${f}`);
    put("pkg/package.json", JSON.stringify({ pi: { extensions: ["./a.ts", "./missing.ts", "b.ts"] } }));
    put("pkgnone/index.ts");
    put("pkgnone/package.json", JSON.stringify({ pi: { extensions: ["./missing.ts"] } }));
    put("loose.ts");
    mkdirSync(join(ext, "empty"), { recursive: true });
    const dirs = ["dirts", "dirjs", "both", "pkg", "pkgnone", "empty"];
    const resolveWith = async (patterns: string[]) => {
      writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ extensions: patterns }));
      const pm = new DefaultPackageManager({ cwd: t, agentDir, settingsManager: SettingsManager.create(t, agentDir) });
      return (await pm.resolve()).extensions as { path: string; enabled: boolean }[];
    };
    const under = (r: { path: string }, name: string) => r.path === join(ext, name) || r.path.startsWith(join(ext, name) + "/");
    const plain = await resolveWith([]);
    for (const name of dirs) {
      const piSays = plain.filter((r) => under(r, name)).map((r) => r.path);
      assert.deepEqual(extensionEntries(join(ext, name)) ?? [], piSays, `${name}: pi's resolveExtensionEntries rule changed (own-code.ts extensionEntries copies it)`);
    }
    assert.ok(plain.some((r) => r.path === join(ext, "loose.ts")), "the control: a loose file is an extension");
    // Each kind of pattern, each place pi matches it (relative, file name, whole path; minimatch's *, **, ?, braces,
    // classes; a leading ./), each form pi reads a pattern's path in (`~/…` from the home folder, a file:// URL:
    // pi 1.2.0), and the precedence !, then +, then -.
    const abs = (rel: string) => join(ext, rel);
    const tilde = (rel: string) => `~/${relative(homedir(), abs(rel))}`;
    assert.ok(!relative(homedir(), ext).startsWith(".."), "the control: the entries lie under the home folder");
    const table: string[][] = [
      [], ["!extensions/dirts/index.ts"], ["!extensions/loose.ts"], ["!extensions/*"], ["!extensions/**"], ["!**/index.ts"], ["!extensions/dir?s/index.ts"],
      ["!index.ts"], ["!loose.ts"], ["!*.ts"], ["!extensions/{dirts,dirjs}/index.*"], ["!extensions/[d]irts/index.ts"], ["!./extensions/loose.ts"],
      ["!extensions/dirts"], [`!${abs("dirts/index.ts")}`], ["!extensions/pkg/a.ts"],
      ["!extensions/**", "+extensions/dirts/index.ts"], ["!extensions/**", "+./extensions/loose.ts"], ["!**", `+${abs("pkg/b.ts")}`], ["!extensions/**", "+extensions/dirts"],
      ["-extensions/dirts/index.ts"], ["-./extensions/loose.ts"], [`-${abs("loose.ts")}`], ["-extensions/dirts"], ["-extensions/pkg/index.ts"], ["-extensions/*"],
      ["!extensions/**", "+extensions/dirts/index.ts", "-extensions/dirts/index.ts"], ["+extensions/loose.ts", "-extensions/loose.ts"],
      [`!${tilde("loose.ts")}`], [`!${tilde("dir*/index.*")}`], ["!~/**"], ["!~"], ["!extensions/**", `+${tilde("dirts/index.ts")}`], [`-${tilde("pkg/a.ts")}`],
      [`!${pathToFileURL(abs("loose.ts")).href}`], ["!**", `+${pathToFileURL(abs("pkg/b.ts")).href}`], [`-${pathToFileURL(abs("dirjs/index.js")).href}`],
    ];
    const offUnder = async (patterns: string[]) => (await resolveWith(patterns)).filter((r) => r.path.startsWith(ext + "/") && !r.enabled).map((r) => relative(ext, r.path));
    assert.deepEqual(await offUnder([`!${tilde("loose.ts")}`]), ["loose.ts"], "the control: pi expands `~` in a pattern (were it literal, the rows above could not tell)");
    assert.deepEqual(await offUnder([`-${pathToFileURL(abs("dirjs/index.js")).href}`]), ["dirjs/index.js"], "the control: pi reads a file:// pattern as its path");
    for (const patterns of table) {
      const got = (await resolveWith(patterns)).filter((r) => r.path.startsWith(ext + "/"));
      assert.ok(got.length >= 7, `the control: every entry resolves under ${JSON.stringify(patterns)}`);
      for (const r of got)
        assert.equal(enabledByOverrides(r.path, patterns, agentDir), r.enabled, `${relative(ext, r.path)} under ${JSON.stringify(patterns)}: pi's isEnabledByOverrides rule changed (own-code.ts enabledByOverrides copies it)`);
    }
  });

  test("P25 request-start: the agent hands its stream function options whose onPayload the provider calls once per request, before the reply starts; a wrapped one hears it", async () => {
    const faux = createFauxCore({ provider: "probe", models: [{ id: "probe-1" }] });
    faux.setResponses([fauxAssistantMessage([fauxText("one")]), fauxAssistantMessage([fauxText("two")])]);
    const order: string[] = [];
    const runtime = await ModelRuntime.create({ authPath: join(dir, "auth.json"), modelsPath: null, refreshOnCreate: false });
    runtime.registerProvider("probe", {
      name: "Probe",
      baseUrl: "http://127.0.0.1:9",
      apiKey: "stub",
      api: faux.api,
      // A real provider calls options.onPayload just before it sends (pi-ai's api/*.js; the claude-code provider).
      streamSimple: (model: any, context: any, options: any) => {
        order.push(typeof options?.onPayload === "function" ? "provider: onPayload given" : "provider: no onPayload");
        void options?.onPayload?.({}, model);
        return faux.streamSimple(model, context, options);
      },
      models: [{ id: "probe-1", name: "Probe 1", input: ["text"], reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 200_000, maxTokens: 4_000 }],
    } as never);
    const cwd = join(dir, `cwd-${Math.random().toString(36).slice(2)}`);
    mkdirSync(cwd, { recursive: true });
    const { session } = await createAgentSession({
      cwd,
      agentDir: dir,
      modelRuntime: runtime,
      model: runtime.getModel("probe", "probe-1"),
      sessionManager: SessionManager.inMemory(cwd),
      settingsManager: SettingsManager.inMemory({ cacheWarming: "off", retry: { enabled: false } } as never),
      noTools: "builtin",
    });
    session.subscribe((e: any) => {
      if (e.type === "message_start" && e.message?.role === "assistant") order.push("message_start");
    });
    const off = hearRequests(session.agent as never, () => order.push("heard"));
    await session.prompt("first");
    assert.deepEqual(order, ["provider: onPayload given", "heard", "message_start"], "fixed?: the agent no longer passes its onPayload through its stream function");
    off();
    order.length = 0;
    await session.prompt("second");
    assert.deepEqual(order, ["provider: onPayload given", "message_start"], "a removed listener hears nothing; the request still goes out");
    session.dispose();
  });

  test("P26 native-extension-load: under Bun pi's loader imports an extension natively first: two whose imports resolve share one instance of a common file with a direct import; one whose don't is translated, with its own", async () => {
    const { discoverAndLoadExtensions } = pi.agent as any;
    const t = join(dir, "p26");
    mkdirSync(join(t, "agent"), { recursive: true });
    writeFileSync(join(t, "shared.ts"), "export const box = {};\n");
    // a and b import only the shared file; c also imports pi-tui, which nothing resolves from this
    // folder but pi's aliases, so a native import of it throws.
    const ext = (name: string, extra = "") =>
      writeFileSync(join(t, `${name}.ts`), `${extra}import { box } from "./shared.ts";\n(globalThis.__sovaP26 ??= {})[${JSON.stringify(name)}] = box;\nexport default () => {};\n`);
    ext("a");
    ext("b");
    ext("c", 'import { visibleWidth } from "@earendil-works/pi-tui";\nif (typeof visibleWidth !== "function") throw new Error("no pi-tui");\n');
    const seen = ((globalThis as any).__sovaP26 = {}) as Record<string, object>;
    const r = await discoverAndLoadExtensions(["a", "b", "c"].map((n) => join(t, `${n}.ts`)), t, join(t, "agent"));
    assert.deepEqual(r.errors, [], "all three load");
    const direct = (await import(join(t, "shared.ts"))).box;
    assert.ok(seen.a && seen.b && seen.c);
    assert.equal(seen.a, seen.b, "fixed?: pi no longer imports extensions natively first under Bun (each one translated, with its own copy)");
    assert.equal(seen.a, direct, "the extensions' instance is the one a plain import gets");
    assert.notEqual(seen.c, seen.a, "the control: one that can't load natively is translated, with its own copy");
    delete (globalThis as any).__sovaP26;
    // A native import gets pi-ai's real entry, not the view pi's loader aliases it to, and from pi-ai 1.5.0
    // the two differ: no Type on the real one, and a StringEnum that is a plain object, into which TypeBox's
    // Type.Optional() writes its marker as a key the model's provider would receive.
    const view = await import(pathToFileURL(join(pi.dir, "dist/core/extensions/pi-ai-extension-view.js")).href);
    const plain = '{"type":"string","enum":["a","b"]}';
    assert.equal(JSON.stringify(Type.Optional(view.StringEnum(["a", "b"]))), plain, "the loader's view: a TypeBox schema, and Optional adds no key");
    assert.equal(typeof view.Type?.Object, "function", "and it carries Type");
    assert.equal(
      JSON.stringify(Type.Optional((pi.ai as any).StringEnum(["a", "b"]))),
      '{"type":"string","enum":["a","b"],"~optional":true}',
      "fixed?: pi-ai's own StringEnum is a TypeBox schema again, or TypeBox no longer writes its marker: subagents/string-enum.ts and create-guide-tool's Type.Unsafe wrap may go",
    );
    assert.equal(JSON.stringify(Type.Optional(Type.Unsafe((pi.ai as any).StringEnum(["a", "b"])))), plain, "what the wrap gives: the schema as pi 1.0.3 had it");
    assert.equal((pi.ai as any).Type, undefined, "fixed?: pi-ai's entry re-exports Type again");
  });

  test("P27 headless-standins: pi-tui keeps its text, key and colour helpers apart from its drawing modules, pi's theme takes only the highlighter, and outside its terminal mode pi takes a drawing module only in renderers, its HTML export, its CLI and its entry", () => {
    const piDist = join(pi.dir, "dist");
    const tuiDist = join(packageFrom(pi.dir, "@earendil-works/pi-tui")!, "dist");
    // The filter matches by these path tails, as they sit under any node_modules.
    const piKey = (rel: string) => `/@earendil-works/pi-coding-agent/dist/${rel}`;
    const tuiKey = (rel: string) => `/@earendil-works/pi-tui/dist/${rel}`;
    const names = (list: string) => list.split(",").map((s) => s.trim()).filter((s) => s && !s.startsWith("type ")).map((s) => s.split(/\s+as\s+/).at(-1)!);
    // pi-tui's index: each export name and the module it comes from; nothing but `export {…} from`.
    const index = readFileSync(join(tuiDist, "index.js"), "utf8");
    const from = new Map<string, string>();
    for (const m of index.matchAll(/^export \{([^}]*)\} from "([^"]+)";/gm))
      for (const n of names(m[1]!)) from.set(n, m[2]!.startsWith("./") ? tuiKey(m[2]!.slice(2)) : `/${m[2]}/lib/marked.esm.js`);
    assert.doesNotMatch(index.replace(/^export \{[^}]*\} from "[^"]+";/gm, ""), /^export /m, "pi-tui's index re-exports by name only");
    // 1. The helpers extensions and pi's theme use for text stay real.
    const theme = ["theme.js", "system-theme.js"].map((f) => readFileSync(join(piDist, "modes", "interactive", "theme", f), "utf8"));
    const themeNames = theme.flatMap((s) => [...s.matchAll(/import \{([^}]*)\} from "@earendil-works\/pi-tui"/g)].flatMap((m) => names(m[1]!)));
    const helpers = ["visibleWidth", "truncateToWidth", "wrapTextWithAnsi", "sliceByColumn", "stripTerminalSequences", "matchesKey", "Key", "KeybindingsManager", "TUI_KEYBINDINGS", "getKeybindings", "setKeybindings", "fuzzyFilter", "fuzzyMatch", ...themeNames];
    assert.ok(themeNames.length > 0, "the theme's own pi-tui names were read");
    for (const n of helpers) {
      assert.ok(from.has(n), `pi-tui exports ${n}`);
      assert.doesNotMatch(from.get(n)!, STANDIN_FILTER, `${n} lives in a module the stand-ins replace (fixed?: pi-tui moved a text helper into a drawing module)`);
    }
    // 2 and 3. Who outside pi's terminal mode takes a drawing module: a relative import, or a pi-tui name.
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith(".js") ? [join(d, e.name)] : []));
    const takers: string[] = [];
    for (const file of walk(piDist)) {
      const rel = relative(piDist, file);
      if (rel.startsWith("bundle/") || STANDIN_FILTER.test(piKey(rel))) continue;
      const code = readFileSync(file, "utf8");
      const taken = [
        ...[...code.matchAll(/^(?:import|export) [^;]*? from "(\.[^"]+)";/gm)].map((m) => piKey(relative(piDist, resolve(dirname(file), m[1]!)))),
        ...[...code.matchAll(/^import \{([^}]*)\} from "@earendil-works\/pi-tui";/gm)].flatMap((m) => names(m[1]!).map((n) => from.get(n) ?? "")),
      ].filter((k) => STANDIN_FILTER.test(k));
      if (taken.length) takers.push(`${rel} <- ${[...new Set(taken.map((k) => k.replace(/^.*\/dist\//, "")))].join(" ")}`);
    }
    const allowed = /^(?:core\/tools\/renderers\/[^/]+|extensions\/[^/]+\/(?:renderer|ui|tools)|cli\/[^/]+|package-manager-cli|index|modes\/index|utils\/image-convert)\.js <- /;
    const themeTakes = "modes/interactive/theme/theme.js <- utils/syntax-highlight.js";
    // The HTML export's tool renderer hands tool renderers pi's key-hint helpers (pi 1.5.0, #4748).
    const exportTakes = "core/export-html/tool-renderer.js <- modes/interactive/components/keybinding-hints.js";
    assert.ok(takers.includes(themeTakes), `the theme takes the highlighter:\n${takers.join("\n")}`);
    assert.deepEqual(takers.filter((t) => t !== themeTakes && t !== exportTakes && !allowed.test(t)), [], "outside pi's terminal mode, a drawing module taken by code a Sova chat may run: triage by QUIRKS.md P27");
    // Only exportToHtml() builds that renderer, and Sova never exports a session through pi.
    const builders = walk(piDist).filter((f) => !relative(piDist, f).startsWith("bundle/") && readFileSync(f, "utf8").includes("createToolHtmlRenderer(")).map((f) => relative(piDist, f)).sort();
    assert.deepEqual(builders, ["core/agent-session.js", "core/export-html/tool-renderer.js"], "who builds the HTML export's tool renderer");
    const agentSession = readFileSync(join(piDist, "core", "agent-session.js"), "utf8");
    assert.equal(agentSession.split("createToolHtmlRenderer(").length, 2, "agent-session builds it once");
    assert.match(agentSession, /async exportToHtml\([^)]*\) \{[^}]{0,300}createToolHtmlRenderer\(/, "inside exportToHtml()");
    const sova = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
    const sources = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "node_modules" ? [] : sources(join(d, e.name))) : /(?<!\.test)\.ts$/.test(e.name) ? [join(d, e.name)] : []));
    const exporting = ["server", "shared", "pi-config/extensions"].flatMap((d) => sources(join(sova, d))).filter((f) => /\.exportToHtml\s*\(/.test(readFileSync(f, "utf8"))).map((f) => relative(sova, f));
    assert.deepEqual(exporting, [], "Sova calls pi's HTML export, whose tool renderer takes a stand-in in a chat process: triage by QUIRKS.md P27");
  });

  test("P28 steer-all: with the getter replaced, every queued steer lands in one step, the mode survives reload(), and settings.json holds no steeringMode", async () => {
    // A settings file pi really reads (and would write), in an agent dir of its own.
    const agentDir = join(dir, "p26-agent");
    mkdirSync(agentDir, { recursive: true });
    const settingsFile = join(agentDir, "settings.json");
    writeFileSync(settingsFile, `${JSON.stringify({ cacheWarming: "off", retry: { enabled: false } }, null, 2)}\n`);
    const before = readFileSync(settingsFile, "utf8");
    const settingsManager = SettingsManager.create(dir, agentDir);
    assert.equal(settingsManager.getSteeringMode(), "one-at-a-time", "pi's own default, which the getter replaces");
    steerAllAtOnce(settingsManager);
    const { session, model } = await quirkSession({ settingsManager });
    assert.equal(session.agent.steeringMode, "all", "createAgentSession builds the agent's mode from the getter");
    assert.equal(session.agent.followUpMode, "one-at-a-time", "follow-ups keep pi's one at a time");
    /** Two steers queued behind a held reply: the calls the run made, and the user messages of its second. */
    const twoSteers = async (a: string, b: string) => {
      const from = model.calls.length;
      const release = model.hold();
      const run = session.prompt(`go ${a}`);
      await until(() => model.calls.length === from + 1, "the held reply");
      await session.steer(a);
      await session.steer(b);
      release();
      await run;
      const users = ((model.calls[from + 1]!.context as any).messages as any[]).filter((m) => m.role === "user").map(userText);
      return { calls: model.calls.length - from, last: users.slice(-2) };
    };
    assert.deepEqual(await twoSteers("s1", "s2"), { calls: 2, last: ["s1", "s2"] }, "both steers in the step after the held reply: one call for the pair");
    await session.reload();
    assert.equal(session.agent.steeringMode, "all", "reload() re-read settings.json and kept the getter's mode");
    assert.deepEqual(await twoSteers("s3", "s4"), { calls: 2, last: ["s3", "s4"] }, "and still lands them together");
    assert.equal(readFileSync(settingsFile, "utf8"), before, "settings.json is untouched");
    assert.equal("steeringMode" in JSON.parse(readFileSync(settingsFile, "utf8")), false, "no steeringMode in settings.json");
    session.dispose();
  });

  /** A server that lives in `sent`: the answers a client needs to connect, nothing behind them. */
  const answeringTransport = (tools: { name: string; inputSchema: object }[], sent: { method?: string }[]) => {
    const heard = new Set<(message: unknown) => void>();
    const reply = (id: unknown, result: unknown) => queueMicrotask(() => { for (const h of heard) h({ jsonrpc: "2.0", id, result }); });
    return {
      start: async () => {},
      close: async () => {},
      onMessage: (l: (message: unknown) => void) => (heard.add(l), () => void heard.delete(l)),
      onError: () => () => {},
      onClose: () => () => {},
      send: async (m: { id?: unknown; method?: string }) => {
        sent.push(m);
        if (m.method === "initialize") reply(m.id, { protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "s", version: "1" } });
        else if (m.method === "tools/list") reply(m.id, { tools });
        else if (m.method === "tools/call") reply(m.id, { content: [{ type: "text", text: "called" }] });
      },
    };
  };
  const onlyConfig = { errors: [], autoEnableCodemode: false, servers: [{ name: "s", source: "sova", scope: "global", config: { command: "no-such-program", exposure: "direct" } }] };

  test("P47 no-idle-warming: pi warms on after a run settles by default, and with the getter answering streaming for idle it stops at the settle, off stays off, and settings.json holds no cacheWarming", async () => {
    // A provider whose model declares a cache lifetime (12 s, so the next warm falls inside pi's 30-minute idle
    // limit), so pi has something to warm; the stream function is pi's own. Nothing here waits for a timer.
    const usage = { input: 10, output: 1, cacheRead: 500_000, cacheWrite: 0, totalTokens: 500_011, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
    let providerCalls = 0;
    const streamSimple = (model: any) => {
      providerCalls++;
      const stream = pi.ai.createAssistantMessageEventStream();
      const message = { role: "assistant", content: [{ type: "text", text: "ok" }], api: model.api, provider: model.provider, model: model.id, usage, stopReason: "stop", timestamp: Date.now() };
      queueMicrotask(() => (stream.push({ type: "start", partial: message }), stream.push({ type: "done", reason: "stop", message }), stream.end(message)));
      return stream;
    };
    /** One turn of a session over `settingsManager`: the warmer's status right after the run settled. */
    const afterOneTurn = async (name: string, settingsManager: any) => {
      const runtime = await ModelRuntime.create({ authPath: join(dir, `p47-${name}-auth.json`), modelsPath: null, refreshOnCreate: false });
      runtime.registerProvider("warm", {
        name: "Warm", baseUrl: "http://127.0.0.1:9", apiKey: "stub", api: "warm-api", streamSimple,
        models: [{ id: "cached", name: "cached", input: ["text"], reasoning: false, contextWindow: 1_000_000, maxTokens: 8000, cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 }, promptCache: { short: 12, long: 3600 } }],
      } as never);
      const cwd = join(dir, `p47-${name}`);
      mkdirSync(cwd, { recursive: true });
      const resourceLoader = new DefaultResourceLoader({ cwd, agentDir: dir, settingsManager });
      await resourceLoader.reload();
      const { session } = await createAgentSession({ cwd, agentDir: dir, modelRuntime: runtime, model: runtime.getModel("warm", "cached"), sessionManager: SessionManager.inMemory(cwd), settingsManager, resourceLoader, noTools: "builtin" as const });
      await session.bindExtensions({});
      const before = providerCalls;
      await session.prompt("hello");
      const status = session.cacheWarmingStatus;
      const out = { state: status?.state, reason: status?.reason, calls: providerCalls - before, usage: session.sessionManager.getEntries().filter((e: any) => e.type === "usage").length };
      session.dispose();
      return out;
    };
    const { warmOnlyWhileStreaming } = await import("./cache-warming.ts");
    const piDefault = SettingsManager.inMemory({ retry: { enabled: false } } as never);
    assert.equal(piDefault.getCacheWarmingMode(), "idle", "fixed?: pi's default is no longer idle warming; warmOnlyWhileStreaming may go");
    assert.equal((await afterOneTurn("default", piDefault)).state, "scheduled", "the control: on pi's default a settled chat still has a warm scheduled");
    // A settings file pi really reads (and would write), in an agent dir of its own.
    const agentDir = join(dir, "p47-agent");
    mkdirSync(agentDir, { recursive: true });
    const settingsFile = join(agentDir, "settings.json");
    for (const [setting, mode, reason] of [[undefined, "streaming", "agent run settled"], ["idle", "streaming", "agent run settled"], ["streaming", "streaming", "agent run settled"], ["off", "off", "cache warming disabled"]] as const) {
      writeFileSync(settingsFile, `${JSON.stringify({ ...(setting ? { cacheWarming: setting } : {}), retry: { enabled: false } }, null, 2)}\n`);
      const before = readFileSync(settingsFile, "utf8");
      const settingsManager = SettingsManager.create(dir, agentDir);
      warmOnlyWhileStreaming(settingsManager);
      assert.equal(settingsManager.getCacheWarmingMode(), mode, `cacheWarming ${setting ?? "unset"}`);
      assert.deepEqual(await afterOneTurn(`set-${setting ?? "unset"}`, settingsManager), { state: "inactive", reason, calls: 1, usage: 0 }, `cacheWarming ${setting ?? "unset"}: nothing is scheduled once the run settled, and only the reply was requested`);
      assert.equal(readFileSync(settingsFile, "utf8"), before, "settings.json is untouched");
    }
  });

  test("P48 auth-lock-path: pi locks auth.json on the file it resolves to, so on a linked auth.json its own write waits for the target's lock and not for the link's", async () => {
    // pi's own store class and its own proper-lockfile (neither exported by the package).
    const { AuthStorage } = await import(pathToFileURL(join(pi.dir, "dist", "core", "auth-storage.js")).href);
    const lockfile = createRequire(join(pi.dir, "package.json"))("proper-lockfile") as { lock(file: string, o: object): Promise<() => Promise<void>> };
    let refusals = 0;
    const lock = lockfile.lock.bind(lockfile);
    lockfile.lock = async (file, o) => lock(file, o).catch((error: { code?: string }) => {
      if (error.code === "ELOCKED") refusals++;
      throw error;
    });
    const t = join(dir, "p48");
    mkdirSync(join(t, "store"), { recursive: true });
    mkdirSync(join(t, "agent"), { recursive: true });
    const target = join(t, "store", "shared-auth.json");
    const link = join(t, "agent", "auth.json");
    writeFileSync(target, "{}", { mode: 0o600 });
    symlinkSync(target, link);
    const storage = AuthStorage.create(link);
    const key = (k: string) => ({ type: "api_key", key: k });
    try {
      // The link's own lock, as pi through 1.5.0 took it: pi 1.5.1+ doesn't wait for it.
      let release = await lock(link, { realpath: false, stale: 30_000 });
      await storage.modify("zai", async () => key("one"));
      assert.deepEqual(JSON.parse(readFileSync(target, "utf8")).zai, key("one"), "written through the link while the link's lock was held");
      await release();
      // The target's lock: pi waits for it.
      release = await lock(target, { realpath: false, stale: 30_000 });
      const before = refusals;
      let done = false;
      const write = storage.modify("zai", async () => key("two")).then(() => (done = true));
      await until(() => refusals > before, "pi refused the target's lock (fixed?: pi locks auth.json by the path as given again: PiAuthStore.lockSpecs' second lock may go)");
      assert.equal(done, false, "pi's write waits");
      assert.deepEqual(JSON.parse(readFileSync(target, "utf8")).zai, key("one"));
      await release();
      await write;
      assert.deepEqual(JSON.parse(readFileSync(target, "utf8")).zai, key("two"));
    } finally {
      lockfile.lock = lock;
    }
  });

  test("P54 no-retry-no-compaction: pi auto-retries a retryable error after asking getRetrySettings and compacts by getCompactionSettings(model); with both getters answering off for an antigravity-cli session there is one request, no auto_retry_start, and other providers keep both", async () => {
    const { noRetryOnAntigravity } = await import("./antigravity.ts");
    /** One prompt on `provider`, whose every request fails with a retryable error: provider calls, retries, compaction. */
    const run = async (provider: string, patch: boolean) => {
      const runtime = await ModelRuntime.create({ authPath: join(dir, `p54-${provider}-${patch}-auth.json`), modelsPath: null, refreshOnCreate: false });
      let calls = 0;
      const streamSimple = (model: any) => {
        calls++;
        const stream = pi.ai.createAssistantMessageEventStream();
        const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
        const message = { role: "assistant", content: [], api: model.api, provider: model.provider, model: model.id, usage, stopReason: "error", errorMessage: "503 Service Unavailable: overloaded", timestamp: Date.now() };
        queueMicrotask(() => (stream.push({ type: "start", partial: message }), stream.push({ type: "error", reason: "error", error: message }), stream.end(message)));
        return stream;
      };
      runtime.registerProvider(provider, {
        name: provider, baseUrl: "http://127.0.0.1:9", apiKey: "stub", api: `${provider}-api`, streamSimple,
        models: [{ id: "m", name: "m", input: ["text"], reasoning: false, contextWindow: 100_000, maxTokens: 1_000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
      } as never);
      const settingsManager = SettingsManager.inMemory({ retry: { enabled: true, maxRetries: 2, baseDelayMs: 1, maxAgentDelayMs: 5 } } as never);
      const cwd = join(dir, `p54-${provider}-${patch}`);
      mkdirSync(cwd, { recursive: true });
      const resourceLoader = new DefaultResourceLoader({ cwd, agentDir: dir, settingsManager });
      await resourceLoader.reload();
      const { session } = await createAgentSession({ cwd, agentDir: dir, modelRuntime: runtime, model: runtime.getModel(provider, "m"), sessionManager: SessionManager.inMemory(cwd), settingsManager, resourceLoader, noTools: "builtin" as const });
      if (patch) noRetryOnAntigravity(settingsManager, () => session.model);
      let retries = 0;
      session.subscribe((e: any) => {
        if (e.type === "auto_retry_start") retries++;
      });
      await session.bindExtensions({});
      await session.prompt("hello").catch(() => undefined);
      const compaction = settingsManager.getCompactionSettings(session.model as never).enabled;
      session.dispose();
      return { calls, retries, compaction };
    };
    const control = await run("antigravity-cli", false);
    assert.ok(control.retries >= 1 && control.calls >= 2, `fixed?: pi no longer retries a 503 on its own (${JSON.stringify(control)}); the retry half may go`);
    assert.equal(control.compaction, true, "the control: compaction is on by default");
    assert.deepEqual(await run("antigravity-cli", true), { calls: 1, retries: 0, compaction: false }, "an Antigravity chat: one request, no retry, no compaction");
    const other = await run("faux-other", true);
    assert.ok(other.retries >= 1 && other.compaction, `any other provider keeps both: ${JSON.stringify(other)}`);
  });

  test("P55 native-provider-over-builtin: a native provider registered over a built-in one replaces its list, hears each request's resolved key, and has models.json laid over it, whose entries take a missing api and address from its list and are all dropped when it is empty", async () => {
    const at = join(dir, "p55");
    mkdirSync(at, { recursive: true });
    writeFileSync(join(at, "auth.json"), JSON.stringify({ fireworks: { type: "api_key", key: "key-1" } }));
    const own = Symbol("own");
    /** A runtime whose fireworks provider lists `list(pi's own)`, with `entries` in models.json. */
    const over = async (entries: object[], list: (pi: any[]) => any[]) => {
      writeFileSync(join(at, "models.json"), entries.length ? JSON.stringify({ providers: { fireworks: { models: entries } } }) : "{}");
      const runtime = await ModelRuntime.create({ authPath: join(at, "auth.json"), modelsPath: join(at, "models.json") });
      const base = runtime.getProvider("fireworks") as any;
      const heard: [string, string, boolean][] = [];
      const listed = () => list(base.getModels());
      const kept = (models: any[]) => models.filter((m) => m[own] !== "hidden");
      runtime.registerNativeProvider({ ...base, getModels: listed, getAllModels: listed, filterModels: kept, filterAllModels: kept, streamSimple: (model: any, _c: unknown, options: any) => (heard.push([model.id, options.apiKey, own in model]), (() => { throw new Error("heard"); })()) });
      const snapshot = runtime.getAvailableSnapshot().filter((m) => m.provider === "fireworks").length;
      await runtime.refresh({ allowNetwork: false, providers: ["fireworks"] });
      return { runtime, heard, snapshot, available: (await runtime.getAvailable("fireworks")) as any[] };
    };
    assert.deepEqual((await over([], () => [])).available, [], "an empty list offers nothing");

    const first = (pi: any[]) => [{ ...pi.find((m) => m.api === "openai-completions"), id: "a", [own]: "shown" }, { ...pi[0], id: "b", [own]: "hidden" }];
    const two = await over([], first);
    assert.deepEqual(two.available.map((m) => m.id), ["a"]);
    assert.equal(two.snapshot, 2, "fixed?: the snapshot is filtered from the registration on; a hidden model could stay listed");
    assert.ok(two.runtime.getModel("fireworks", "b"), "a filtered model still resolves");
    const ask = () => two.runtime.completeSimple(two.runtime.getModel("fireworks", "a")!, { messages: [] } as never);
    await ask();
    writeFileSync(join(at, "auth.json"), JSON.stringify({ fireworks: { type: "api_key", key: "key-two" } }));
    await ask();
    assert.deepEqual(two.heard, [["a", "key-1", true], ["a", "key-two", true]]);

    // A provider that says it is set up with no key to give: the request still reaches it, carrying none.
    writeFileSync(join(at, "auth.json"), "{}");
    const unkeyed = await ModelRuntime.create({ authPath: join(at, "auth.json"), modelsPath: join(at, "models.json") });
    const builtin = unkeyed.getProvider("fireworks") as any;
    const keys: unknown[] = [];
    unkeyed.registerNativeProvider({ ...builtin, auth: { apiKey: { name: "none", check: async () => ({ type: "api_key", source: "none" }), resolve: async () => ({ auth: {}, source: "none" }) } }, streamSimple: (_m: any, _c: unknown, options: any) => (keys.push(options.apiKey), (() => { throw new Error("heard"); })()) });
    await unkeyed.refresh({ allowNetwork: false, providers: ["fireworks"] });
    assert.ok(unkeyed.hasConfiguredAuth("fireworks"), "so pi sends the message on, and restores a chat's model");
    await unkeyed.completeSimple(unkeyed.getModels("fireworks")[0]!, { messages: [] } as never);
    assert.deepEqual(keys, [undefined]);
    writeFileSync(join(at, "auth.json"), JSON.stringify({ fireworks: { type: "api_key", key: "key-1" } }));

    const entries = [{ id: "bare" }, { id: "a", name: "Mine" }];
    const laid = await over(entries, first);
    const a = laid.available.find((m) => m.id === "a"), bare = laid.available.find((m) => m.id === "bare");
    assert.deepEqual([a.name, own in a, bare.api, bare.baseUrl], ["Mine", false, "openai-completions", a.baseUrl], "an entry wins on its id, and inherits from the list");
    const dropped = await over(entries, () => []);
    assert.deepEqual(dropped.available, [], "fixed?: models.json entries survive an empty list; the stand-ins may go");
    assert.match(dropped.runtime.getError() ?? "", /no "api" specified/);
  });

  test("P56 available-list-wrap: getAvailableSnapshot keeps an earlier key's models after the key in auth.json changed, ModelRegistry.getAvailable looks that method up on its runtime at each call, and an own property put in its place answers both", async () => {
    const at = join(dir, "p56");
    mkdirSync(at, { recursive: true });
    const save = (auth: object) => writeFileSync(join(at, "auth.json"), JSON.stringify(auth));
    save({ fireworks: { type: "api_key", key: "key-1" } });
    const runtime = await ModelRuntime.create({ authPath: join(at, "auth.json"), modelsPath: join(at, "models.json") });
    const registry = new ModelRegistry(runtime);
    const listed = (l: readonly { provider: string }[]) => l.some((m) => m.provider === "fireworks");
    assert.ok(listed(registry.getAvailable()));
    save({});
    assert.ok(listed(runtime.getAvailableSnapshot()), "fixed?: pi's list follows auth.json by itself; the wrap may go");
    const snapshot = runtime.getAvailableSnapshot.bind(runtime);
    runtime.getAvailableSnapshot = () => snapshot().filter((m) => m.provider !== "fireworks");
    assert.ok(!listed(registry.getAvailable()), "the registry made before asks the runtime anew");
  });

  test("P57 provider-registration-wrap: registering a stream alone under a native provider's id drops that provider and brings the built-in list back, and an extension's registerProvider and its registry's getRegisteredProviderConfig look both methods up on the runtime at each call, so own properties put in their place answer both", async () => {
    const at = join(dir, "p57");
    mkdirSync(at, { recursive: true });
    const gated = { api: "openai-completions", streamSimple: () => { throw new Error("not called"); } };
    let api: any, ctx: any;
    const { session, runtime } = await quirkSession({ extensions: [(pi: any) => ((api = pi), pi.on("session_start", (_e: unknown, c: any) => void (ctx = c)))] });
    try {
      await session.bindExtensions({});
      const native = { ...(runtime.getProvider("fireworks") as any), getModels: () => [], getAllModels: () => [] };
      runtime.registerNativeProvider(native);
      assert.equal(runtime.getRegisteredNativeProvider("fireworks"), native);
      assert.equal(ctx.modelRegistry.getRegisteredProviderConfig("fireworks"), undefined, "a native provider has no config to wrap");

      const taken: unknown[] = [];
      const [register, registered] = [runtime.registerProvider.bind(runtime), runtime.getRegisteredProviderConfig.bind(runtime)];
      runtime.registerProvider = (id: string, config: any) => (id === "fireworks" ? void taken.push(config) : register(id, config));
      runtime.getRegisteredProviderConfig = (id: string) => (id === "fireworks" ? (gated as never) : registered(id));
      api.registerProvider("fireworks", gated);
      assert.deepEqual([taken.length, ctx.modelRegistry.getRegisteredProviderConfig("fireworks")], [1, gated]);
      assert.equal(runtime.getRegisteredNativeProvider("fireworks"), native, "kept, as pi never heard of it");

      Object.assign(runtime, { registerProvider: register, getRegisteredProviderConfig: registered });
      api.registerProvider("fireworks", gated);
      assert.equal(runtime.getRegisteredNativeProvider("fireworks"), undefined, "fixed?: pi keeps a native provider under a stream registered for it; the wraps may go");
      assert.ok(runtime.getModels("fireworks").length > 0, "pi's built-in models are back");
    } finally {
      session.dispose();
    }
  });

  test("P58 whole-read-overtaken: a whole getAvailable() that a refresh of one provider overtakes answers the list from before, a sign-in saved before the read began left out", async () => {
    const at = join(dir, "p58");
    mkdirSync(at, { recursive: true });
    const save = (auth: object) => writeFileSync(join(at, "auth.json"), JSON.stringify(auth));
    save({});
    const runtime = await ModelRuntime.create({ authPath: join(at, "auth.json"), modelsPath: join(at, "models.json") });
    // Held midway, so the refresh lands inside the whole pass every time.
    const inner = (runtime as any).models;
    const pass = inner.getAvailable.bind(inner);
    let open = (): void => undefined;
    inner.getAvailable = async (p?: string, o?: object) => {
      if (p === undefined) await new Promise<void>((r) => (open = r));
      return pass(p, o);
    };
    const signedIn = (l: readonly { provider: string }[]) => l.some((m) => m.provider === "deepseek");
    save({ deepseek: { type: "api_key", key: "k" } });
    const read = runtime.getAvailable();
    await runtime.refresh({ allowNetwork: false, providers: ["fireworks"] });
    open();
    assert.ok(!signedIn(await read), "fixed?: a whole read another refresh overtakes answers its own pass; installFireworks' queue and its passes run again may go");
    // What installFireworks reads to tell a voided pass: pi's pass count, a field TypeScript marks private.
    const count = () => (runtime as any).availabilityRefreshSeq as unknown;
    assert.equal(typeof count(), "number", "pi counts its passes in availabilityRefreshSeq");
    const before = count() as number;
    const again = runtime.getAvailable();
    assert.equal(count(), before + 1, "a whole read bumps the count by one as it starts, before its first wait");
    open();
    assert.ok(signedIn(await again), "a whole read nothing overtakes has the sign-in");
    assert.equal(count(), before + 1, "and nothing else moved it");
    await runtime.refresh({ allowNetwork: false, providers: ["fireworks"] });
    assert.notEqual(count(), before + 1, "a refresh of one provider moves the count");
  });

  test("P49 session-id-in-file-name: create, an id minted in memory, and forkFrom name the file <timestamp>_<id>.jsonl in the folder given, the id being the header's, and touch no other folder", () => {
    const home = join(dir, "p49-home", "sessions");
    const id = SessionManager.inMemory(dir).getSessionId();
    const created = SessionManager.create(dir, home, { id });
    const file = created.getSessionFile()!;
    assert.equal(dirname(file), home, "create names its file in the folder given");
    assert.match(file.slice(home.length + 1), new RegExp(`^[0-9TZ-]+_${id}\\.jsonl$`), "<timestamp>_<id>.jsonl, the id minted in memory first");
    writeFileSync(file, `${JSON.stringify(created.getHeader())}\n${JSON.stringify({ type: "message", id: "a1", parentId: null, timestamp: new Date().toISOString(), message: { role: "user", content: "hi", timestamp: 1 } })}\n`);
    const other = join(dir, "p49-other", "sessions");
    const fork = SessionManager.forkFrom(file, dir, other);
    const forked = fork.getSessionFile()!;
    assert.equal(dirname(forked), other, "forkFrom writes in the folder given");
    assert.equal(forked.slice(other.length + 1).split("_").pop(), `${fork.getSessionId()}.jsonl`, "the fork's id is its file name's last part");
    assert.deepEqual(readdirSync(home), [file.slice(home.length + 1)], "the source's folder holds only the source");
  });

  test("P50 relocated-session-file: a file whose header cwd and id were rewritten outside pi, renamed to the new id, opens with SessionManager.open under the new id and cwd, its branch intact", async () => {
    const { relocateConversation } = await import("./relocate");
    const from = join(dir, "p50-from");
    const to = join(dir, "p50-to");
    mkdirSync(from, { recursive: true });
    mkdirSync(to, { recursive: true });
    const made = SessionManager.create(from, join(dir, "p50"));
    const file = made.getSessionFile()!;
    const oldId = made.getSessionId();
    const msg = { type: "message", id: "a1", parentId: null, timestamp: new Date().toISOString(), message: { role: "user", content: `hi from ${from}`, timestamp: 1 } };
    writeFileSync(file, `${JSON.stringify(made.getHeader())}\n${JSON.stringify(msg)}\n`);
    const newId = "0199aaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee";
    const next = relocateConversation(readFileSync(file, "utf8"), [[from, to]], { [oldId]: newId });
    assert.ok(next, "the header changed");
    const moved = file.replace(oldId, newId);
    writeFileSync(moved, next!);
    rmSync(file);
    const opened = SessionManager.open(moved);
    assert.equal(opened.getSessionId(), newId, "the header's id is the session's");
    assert.equal(opened.getCwd(), to, "the header's cwd is the session's");
    const branch = opened.getBranch();
    assert.deepEqual(branch.map((e) => e.id), ["a1"], "the branch is the same");
    assert.equal((branch[0] as { message?: { content?: unknown } }).message?.content, `hi from ${from}`, "what was said keeps its words");
  });

  test("P51 registry-runtime-field: an extension's ctx.modelRegistry is a ModelRegistry over the session's own runtime, held in its private runtime field", async () => {
    let seen: unknown;
    const { session, runtime } = await quirkSession({ extensions: [(api: any) => api.on("session_start", (_e: unknown, ctx: any) => void (seen = ctx.modelRegistry))] });
    try {
      assert.ok(seen instanceof ModelRegistry, "ctx.modelRegistry is pi's ModelRegistry");
      assert.equal(runtimeOf(seen), runtime, "fixed or renamed: runtimeOf (llm-inflight/runtime.ts) reads ModelRegistry's runtime field; without it llm-inflight counts nothing and marks the process degraded");
      assert.equal(runtimeOf(new ModelRegistry(runtime)), runtime, "a registry built over a runtime holds that very runtime");
    } finally {
      session.dispose();
    }
  });

  test("P52 runtime-instance-wrap: own-property wrappers over a live ModelRuntime's stream methods count every call once: a session's turn, completeSimple, and ctx.modelRegistry.complete", async () => {
    const faux = createFauxCore({ provider: "faux", models: [{ id: "faux-1" }] });
    const runtime = await ModelRuntime.create({ authPath: join(dir, "auth.json"), modelsPath: null, refreshOnCreate: false });
    runtime.registerProvider("faux", {
      name: "Faux",
      baseUrl: "http://127.0.0.1:9",
      apiKey: "stub",
      api: faux.api,
      streamSimple: faux.streamSimple,
      models: [{ id: "faux-1", name: "Faux 1", input: ["text"], reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 200_000, maxTokens: 4_000 }],
    } as never);
    const cwd = join(dir, `cwd-p52-${Math.random().toString(36).slice(2)}`);
    mkdirSync(cwd, { recursive: true });
    const settingsManager = SettingsManager.inMemory({ cacheWarming: "off", retry: { enabled: false } } as never);
    // As the llm-inflight extension does (its index.ts): instrument the runtime behind ctx.modelRegistry at session_start.
    let instrumented: string | undefined;
    let registry: any;
    const resourceLoader = new DefaultResourceLoader({
      cwd,
      agentDir: dir,
      settingsManager,
      extensionFactories: [
        (api: any) =>
          api.on("session_start", (_e: unknown, ctx: any) => {
            registry = ctx.modelRegistry;
            instrumented = instrumentModelRuntime(runtimeOf(ctx.modelRegistry));
          }),
      ] as never,
    });
    await resourceLoader.reload();
    const model = runtime.getModel("faux", "faux-1");
    const { session } = await createAgentSession({ cwd, agentDir: dir, modelRuntime: runtime, model, sessionManager: SessionManager.inMemory(cwd), settingsManager, resourceLoader, noTools: "builtin" });
    // Each call's rise from none in flight; the calls here run one at a time.
    let rises = 0;
    let last = llmSnapshot().active;
    const stop = llmSubscribe(() => {
      const now = llmSnapshot().active;
      if (last === 0 && now > 0) rises++;
      last = now;
    });
    try {
      await session.bindExtensions({});
      assert.equal(instrumented, "instrumented", "fixed or changed: a live ModelRuntime's stream and streamSimple can no longer be replaced by own properties (instrumentModelRuntime, llm-inflight/runtime.ts)");
      assert.equal(Object.prototype.hasOwnProperty.call(runtime, "streamSimple"), true, "the wrapper sits on the instance");
      faux.setResponses([fauxAssistantMessage("one"), fauxAssistantMessage("two"), fauxAssistantMessage("three")]);
      await session.prompt("go");
      await session.waitForIdle();
      assert.equal(rises, 1, "fixed or changed: the session's turn no longer calls the runtime instance's streamSimple when it runs (createAgentSession's stream function)");
      assert.equal(llmSnapshot().active, 0, "the turn's call ended with its stream");
      await runtime.completeSimple(model as never, { messages: [{ role: "user", content: "x", timestamp: 0 }] } as never);
      assert.equal(rises, 2, "fixed or changed: completeSimple no longer goes through this.streamSimple (counted none, or twice)");
      await registry.complete(model, { messages: [{ role: "user", content: "x", timestamp: 0 }] });
      assert.equal(rises, 3, "fixed or changed: ctx.modelRegistry.complete no longer reaches the runtime's own stream once");
      assert.equal(llmSnapshot().active, 0);
      assert.equal(instrumentModelRuntime(runtime), "already", "a second instrumenting changes nothing");
    } finally {
      stop();
      session.dispose();
    }
  });

  test("P30 mcp-snapshot-transport: a transport answering initialize and tools/list connects at session_start; pi declares its tools in the first request, reads no mcp.json and sends a call to send", async () => {
    const sent: { method?: string }[] = [];
    let built = 0;
    const factory = pi.agent.createMcpExtension({
      loadConfig: () => onlyConfig as never,
      createTransport: () => (built++, answeringTransport([{ name: "t", inputSchema: { type: "object" } }], sent) as never),
    });
    const { session, model } = await quirkSession({ extensions: [factory as never] });
    let declared: string[] = [];
    model.reply(() => {
      declared = session.agent.state.tools.map((t: { name: string }) => t.name);
      return { toolCall: { name: "mcp__s__t", arguments: {} } };
    }, { text: "done" });
    await session.prompt("go");
    assert.equal(built, 1, "createTransport builds each enabled server's transport");
    assert.ok(declared.includes("mcp__s__t"), "the first request declares the tool: the first prompt waits for a direct server");
    const methods = sent.map((m) => m.method);
    assert.deepEqual(methods.slice(0, 3), ["initialize", "notifications/initialized", "tools/list"], "what a connect asks, in order");
    assert.deepEqual(methods.slice(3), ["tools/call"], "a call is the only other thing it sends");
    await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
    session.dispose();
  });

  test("P32 mcp-status-text: /mcp's status lines read as readStatus matches them, and a tool's label holds its server and raw name", async () => {
    const { readStatus } = await import("./mcp-check");
    const seen: { name: string; label?: string }[] = [];
    const factory = pi.agent.createMcpExtension({ loadConfig: () => onlyConfig as never, createTransport: () => answeringTransport([{ name: "t", inputSchema: { type: "object" } }], []) as never });
    const wrapped = (api: any) => factory(new Proxy(api, { get(t, k) { if (k === "registerTool") return (d: never) => (seen.push(d), t.registerTool(d)); const v = t[k]; return typeof v === "function" ? v.bind(t) : v; } }));
    const { session } = await quirkSession({ extensions: [wrapped] });
    const notes: string[] = [];
    await session.bindExtensions({ uiContext: { notify: (t: string) => notes.push(t), setStatus() {}, select: async () => undefined, confirm: async () => false, input: async () => undefined, custom: async () => undefined, setWidget() {}, theme: {} } as never, mode: "rpc" as never });
    const runner = session.extensionRunner;
    const command = runner.getCommand("mcp")!;
    await command.handler("", runner.createCommandContext());
    assert.equal(readStatus("s", notes).state, "connected", notes.join("\n"));
    assert.equal(seen[0]?.label, "s/t");
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"))), "extensions", "mcp", "index.js"), "utf8");
    assert.ok(source.includes("`${name}: needs sign-in, run /mcp login ${name} (${exposure})`"), "the needs-sign-in line");
    assert.equal(readStatus("s", ["s: needs sign-in, run /mcp login s (direct)"]).state, "needs-sign-in");
    assert.deepEqual(readStatus("s", ["s: failed (direct)\n    boom: no key"]), { state: "failed", errors: ["failed (direct)", "boom: no key"] });
    session.dispose();
  });

  test("P33 mcp-auth-keys: pi's oauth store keys a server by its namespace and URL as forgetSignIn deletes it", () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"))), "extensions", "mcp", "oauth.js"), "utf8");
    assert.ok(source.includes("key: `${mcpNamespace(name)}|${legacyKey}`"), "the store's key");
    assert.ok(source.includes("const legacyKey = String(new URL(serverUrl));"));
  });

  test("P34 mcp-registered-list: a server registered ahead of pi's session_start connects, and one swapped in before the first prompt is declared in it", async () => {
    const empty = { errors: [], autoEnableCodemode: false, servers: [] };
    const asked: string[] = [];
    const inner = pi.agent.createMcpExtension({ loadConfig: () => empty as never, createTransport: (entry: { name: string }) => (asked.push(entry.name), answeringTransport([{ name: "t", inputSchema: { type: "object" } }], []) as never) });
    const ext = (api: any) => {
      let waited: Promise<void> | undefined;
      api.on("session_start", async () => void api.registerMcpServer("first", { command: "x", exposure: "direct" }));
      api.on("before_agent_start", async () => {
        api.unregisterMcpServer("first");
        api.registerMcpServer("second", { command: "x", exposure: "direct" });
        waited = new Promise((r) => setTimeout(r, 50));
        await waited;
      });
      inner(api);
    };
    const { session, model } = await quirkSession({ extensions: [ext as never] });
    await session.bindExtensions({ uiContext: { notify() {}, setStatus() {}, select: async () => undefined, confirm: async () => false, input: async () => undefined, custom: async () => undefined, setWidget() {}, theme: {} } as never, mode: "rpc" as never });
    while (!session.getAllTools().some((t: { name: string }) => t.name === "mcp__first__t")) await new Promise((r) => setTimeout(r, 1));
    let declared: string[] = [];
    model.reply(() => {
      declared = session.agent.state.tools.map((t: { name: string }) => t.name).filter((n: string) => n.startsWith("mcp__"));
      return { text: "done" };
    });
    await session.prompt("go");
    assert.deepEqual(asked.sort(), ["first", "second"], "createTransport builds both");
    assert.deepEqual(declared, ["mcp__second__t"], "the first request declares the swapped list");
    session.dispose();
  });

  test("P40 user-bash: executeBash emits no user_bash, runs the operations with the prefixed command, defers its record while streaming until the run settles, and cuts the tail at pi's limits; the loader's event bus is the extensions'; each run has its own abort controller; a shell path that isn't bash runs as `<shell> -c <command>`", async () => {
    const { sandboxBus, sandboxOf } = await import("./shell");
    const { PI_SHELL_MAX_BYTES, PI_SHELL_MAX_LINES, shellTruncation } = await import("./reader");
    const hooked: string[] = [];
    const ran: string[] = [];
    const ops = (lines: string[] = ["hi"]) => ({
      exec: async (command: string, _cwd: string, o: { onData(d: Buffer): void }) => {
        ran.push(command);
        o.onData(Buffer.from(lines.join("\n")));
        return { exitCode: 0 };
      },
    });
    const sb = sandboxBus();
    const { session, model } = await quirkSession({
      settings: { shellCommandPrefix: "PREFIX" },
      eventBus: sb.bus,
      extensions: [
        (api) => {
          api.on("user_bash", (e: { command: string }) => void hooked.push(e.command));
          api.events.emit("sandbox:state", { version: 1, on: true, scope: { worktreeRoots: ["/w"] } });
        },
      ],
    });
    sb.attach(session);
    assert.deepEqual(sandboxOf(session), { on: true, scope: { worktreeRoots: ["/w"] } }, "the loader's bus is the one its extensions emit on");
    const sm = session.sessionManager as any;
    const bashEntries = () => sm.getEntries().filter((e: any) => e.type === "message" && e.message.role === "bashExecution");

    // Idle: no user_bash from executeBash, the prefixed command reaches the operations, the record is written at once.
    const idle = await session.executeBash("echo hi", undefined, { operations: ops() as never });
    assert.deepEqual(hooked, [], "executeBash emits user_bash now: drop Sova's own emitUserBash call");
    assert.deepEqual(ran, ["PREFIX\necho hi"], "the operations get the settings' prefix, then the command");
    assert.equal(idle.exitCode, 0);
    assert.equal(bashEntries().length, 1, "an idle record is written before executeBash resolves");
    assert.equal(await session.extensionRunner.emitUserBash({ type: "user_bash", command: "x", excludeFromContext: false, cwd: "/" }), undefined);
    assert.deepEqual(hooked, ["x"], "emitUserBash runs the handlers, and a handler returning nothing means run locally");

    // Streaming: the record waits in the pending list, with no event, and is written before agent_settled.
    const release = model.hold();
    model.reply({ text: "done" });
    const turn = session.prompt("go");
    await until(() => session.isStreaming, "the reply to start");
    await session.executeBash("echo mid", undefined, { operations: ops() as never });
    assert.equal(session.hasPendingBashMessages, true, "a record made mid-stream is no longer deferred");
    assert.equal((session as any)._pendingBashMessages.length, 1);
    assert.equal(bashEntries().length, 1, "nothing written while the reply streams");
    let atSettle = -1;
    session.subscribe((e: any) => {
      if (e.type === "agent_settled") atSettle = bashEntries().length;
    });
    release();
    await turn;
    assert.equal(atSettle, 2, "the deferred record is written before agent_settled");

    // The saved output is the tail at pi's limits, and the cut tells which limit by the lines it kept.
    assert.equal(pi.agent.DEFAULT_MAX_LINES, PI_SHELL_MAX_LINES);
    assert.equal(pi.agent.DEFAULT_MAX_BYTES, PI_SHELL_MAX_BYTES);
    const long = await session.executeBash("seq", undefined, { operations: ops(Array.from({ length: 2500 }, (_, i) => String(i))) as never });
    assert.equal(long.truncated, true);
    assert.equal(long.output.split("\n").length, PI_SHELL_MAX_LINES);
    assert.deepEqual(shellTruncation(long.output), { by: "lines", max: PI_SHELL_MAX_LINES });
    const wide = await session.executeBash("wide", undefined, { operations: ops(["x".repeat(30_000), "y".repeat(30_000)]) as never });
    assert.equal(wide.truncated, true);
    assert.deepEqual(shellTruncation(wide.output), { by: "bytes", max: PI_SHELL_MAX_BYTES });

    // Each run has its own abort controller, the one whose signal its operations get, and a run its own
    // controller stopped is recorded as cancelled while the other goes on (Sova's per-run stop, ownStop).
    const gate: (() => void)[] = [];
    const held = (signals: AbortSignal[]) => ({
      exec: (_c: string, _d: string, o: { signal?: AbortSignal }) =>
        new Promise<{ exitCode: number }>((resolve, reject) => {
          signals.push(o.signal!);
          o.signal?.addEventListener("abort", () => reject(new Error("aborted")));
          gate.push(() => resolve({ exitCode: 0 }));
        }),
    });
    const signals: AbortSignal[] = [];
    const one = session.executeBash("one", undefined, { operations: held(signals) as never });
    const two = session.executeBash("two", undefined, { operations: held(signals) as never });
    await until(() => signals.length === 2, "both runs to reach their operations");
    const controllers = (session as any)._bashAbortControllers as Set<AbortController>;
    assert.ok(controllers instanceof Set && controllers.size === 2, "one abort controller per running command");
    const mine = [...controllers].find((c) => c.signal === signals[0]);
    assert.ok(mine, "the operations get their own run's controller's signal");
    mine.abort();
    assert.equal((await one).cancelled, true, "a run stopped by its own controller is recorded as cancelled");
    assert.equal(signals[1]!.aborted, false, "the other run's signal is untouched");
    gate[1]!();
    assert.deepEqual([(await two).cancelled, (await two).exitCode], [false, 0]);

    // A shell path that isn't bash (the user's zsh: zshOperations) is spawned as `<path> -c <command>`, the argv the
    // sandbox's zsh run builds itself. pi only checks the path exists, so any existing file stands in for zsh here.
    const notBash = process.execPath;
    assert.deepEqual(pi.agent.getShellConfig(notBash), { shell: notBash, args: ["-c"] }, "pi runs a shell path differently now: zshOperations and the sandbox's zsh argv must follow");

    // dispose stops a running command (its operations see the abort).
    let aborted = false;
    const running = session.executeBash("sleep", undefined, {
      operations: {
        exec: (_c: string, _d: string, o: { signal?: AbortSignal }) =>
          new Promise((_r, reject) => o.signal?.addEventListener("abort", () => ((aborted = true), reject(new Error("aborted"))))),
      } as never,
    });
    await until(() => session.isBashRunning, "the command to run");
    session.dispose();
    const stopped = await running;
    assert.equal(aborted, true, "dispose no longer aborts a running command");
    assert.equal(stopped.cancelled, true);
  });

  test("P36 mcp-http-transport: a url server's transport gets pi's auth provider, which reads the store and refreshes with an escaped secret literally; pi-mcp's HTTP client sends headers as given, reports a dropped session, and never sends a request given up on while it waited for a token", async () => {
    const { McpSessionExpiredError, StreamableHttpTransport } = await import("@earendil-works/pi-mcp");
    const { piLiteral } = await import("./mcp");
    const url = "http://127.0.0.1:9/mcp";
    const literal = "!no-such-command $HOME ${HOME}";
    const state: Record<string, unknown> = { serverUrl: url, tokens: { access_token: "stored", refresh_token: "r", token_type: "Bearer" } };
    const store = { load: () => state, save: (next: Record<string, unknown>) => void Object.assign(state, next), withRefreshLock: <T,>(run: () => Promise<T>) => run() };
    const config = { url, exposure: "direct", oauth: { clientId: "c", clientSecret: piLiteral(literal) } };
    let auth: { token(): Promise<string | undefined>; onUnauthorized?(context: unknown): Promise<void> } | undefined;
    const factory = pi.agent.createMcpExtension({
      loadConfig: () => ({ ...onlyConfig, servers: [{ name: "s", source: "sova", scope: "global", config }] }) as never,
      credentials: { forServer: () => store, tokens: () => state.tokens } as never,
      createTransport: (_entry: unknown, _cwd: unknown, provider: never) => ((auth = provider), answeringTransport([], []) as never),
    } as never);
    const { session, model } = await quirkSession({ extensions: [factory as never] });
    model.reply({ text: "done" });
    await session.prompt("go");
    assert.ok(auth, "createTransport's third argument");
    assert.equal(await auth.token(), "stored");
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    const sent: string[] = [];
    const refreshFetch = async (input: string | URL, init?: RequestInit) => {
      const path = new URL(input).pathname;
      if (path.includes("oauth-protected-resource")) return json({ resource: url, authorization_servers: ["http://127.0.0.1:9"] });
      if (path.includes("oauth-authorization-server")) return json({ issuer: "http://127.0.0.1:9", authorization_endpoint: "http://127.0.0.1:9/a", token_endpoint: "http://127.0.0.1:9/token", response_types_supported: ["code"], token_endpoint_auth_methods_supported: ["client_secret_post"] });
      sent.push(new URLSearchParams(String(init?.body)).get("client_secret") ?? "");
      return json({ access_token: "fresh", token_type: "Bearer", refresh_token: "r2" });
    };
    await auth.onUnauthorized!({ response: new Response(null, { status: 401 }), serverUrl: new URL(url), fetch: refreshFetch, token: "stored" });
    assert.deepEqual(sent, [literal], "pi's expansion leaves the escaped form as the string it was");
    assert.equal(await auth.token(), "fresh");
    await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
    session.dispose();

    const asked: Headers[] = [];
    const http = new StreamableHttpTransport({
      url,
      headers: { "x-value": "!no-such-command ${HOME}" },
      fetch: async (_input, init) => {
        asked.push(new Headers(init?.headers));
        if (asked.length > 1) return new Response("gone", { status: 404 });
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} }), { headers: { "content-type": "application/json", "mcp-session-id": "one" } });
      },
    });
    const heard: unknown[] = [];
    http.onMessage((message) => void heard.push(message));
    await http.start();
    await http.send({ jsonrpc: "2.0", id: 1, method: "initialize" });
    assert.equal(heard.length, 1, "the reply came before send resolved");
    assert.equal(asked[0]!.get("x-value"), "!no-such-command ${HOME}");
    await assert.rejects(http.send({ jsonrpc: "2.0", id: 2, method: "tools/call" }), McpSessionExpiredError);

    // A request whose sender gave up while the token was fetched is not dispatched (pi-mcp 1.2.0): AddressServer
    // passes pi's send options on and reads the McpAbortError by class.
    const { McpAbortError } = await import("@earendil-works/pi-mcp");
    let giveToken!: (token: string) => void;
    const dispatched: string[] = [];
    const waiting = new StreamableHttpTransport({
      url,
      authProvider: { token: () => new Promise<string>((r) => (giveToken = r)) } as never,
      fetch: async (_input, init) => (dispatched.push(String(init?.body)), new Response(null, { status: 202 })),
    });
    await waiting.start();
    const gaveUp = new AbortController();
    const late = waiting.send({ jsonrpc: "2.0", id: 3, method: "tools/call" }, { signal: gaveUp.signal });
    gaveUp.abort();
    giveToken("token");
    await assert.rejects(late, McpAbortError, "fixed?: pi-mcp sends a request whose sender gave up, or reports it another way (mcp-http.ts AddressServer.send)");
    assert.deepEqual(dispatched, [], "nothing went out");
    const control = waiting.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    giveToken("token");
    await control;
    assert.equal(dispatched.length, 1, "the control: without an abort it is sent");
  });

  test("P31 mcp-command-through-api: the factory registers mcp on the API it is handed, so a proxy that drops it leaves no /mcp and the extension's events running", async () => {
    const factory = pi.agent.createMcpExtension({ loadConfig: () => ({ servers: [], errors: [] }) as never });
    const wrapped = (api: any) => factory(new Proxy(api, {
      get(target, key) {
        if (key === "registerCommand") return (name: string, options: unknown) => (name === "mcp" ? undefined : target.registerCommand(name, options));
        const value = target[key];
        return typeof value === "function" ? value.bind(target) : value;
      },
    }));
    const hidden = await quirkSession({ extensions: [wrapped] });
    const plain = await quirkSession({ extensions: [factory as never] });
    assert.ok(plain.session.extensionRunner.getCommand("mcp"), "the plain factory registers /mcp");
    assert.equal(hidden.session.extensionRunner.getCommand("mcp"), undefined);
    assert.ok(hidden.session.extensionRunner.hasHandlers("session_start"), "its events still reach pi");
  });

  test("P29 steer-remove: the object agent.steer is handed sits in steeringQueue.messages, and splicing it and its text out of both copies takes exactly that steer back", async () => {
    // An input handler held open on "slow …" texts: the window a described image keeps a hand-off in.
    let openGate: () => void = () => {};
    const gate = () => new Promise<void>((r) => (openGate = r));
    let gated: Promise<void> | null = null;
    const settingsManager = SettingsManager.inMemory({ cacheWarming: "off", retry: { enabled: false } } as never);
    steerAllAtOnce(settingsManager as never);
    const { session, model } = await quirkSession({
      settingsManager,
      extensions: [(api: any) => api.on("input", async (event: any) => {
        if (String(event.text).startsWith("slow")) await (gated = gate());
        return undefined;
      })],
    });
    const harness = new PiHarnessSession({ session } as never);
    const lane = () => (session.agent as any).steeringQueue.messages as unknown[];
    assert.ok(Array.isArray(lane()), "Agent.steeringQueue.messages is the real lane (an array)");
    assert.ok(Array.isArray((session as any)._steeringMessages), "AgentSession._steeringMessages is the text mirror (an array)");
    const usersOf = (call: { context: unknown }) => ((call.context as any).messages as any[]).filter((m) => m.role === "user").map(userText);

    // 1. Three identical steers behind a held reply; the middle one comes out, by identity.
    let release = model.hold();
    let run = session.prompt("go");
    await until(() => model.calls.length === 1, "the held reply");
    const tickets = [steerTicket(session), steerTicket(session), steerTicket(session)];
    for (const t of tickets) await t.run(() => harness.steer("same"));
    const queued = session.agent.peekQueuedMessages();
    assert.equal(queued.length, 3, "all three in the lane (steering mode all)");
    assert.deepEqual(lane(), queued, "peekQueuedMessages() previews the lane, object for object");
    assert.equal(tickets[1]!.remove(), "removed");
    assert.deepEqual(lane(), [queued[0], queued[2]], "exactly the middle object left the lane; its twins stay, in order");
    assert.equal(session.agent.peekQueuedMessages().length, 2);
    assert.deepEqual([...session.getSteeringMessages()], ["same", "same"], "and one entry of its text left the mirror");
    assert.equal(tickets[1]!.remove(), "removed", "asking again says the same");
    release();
    await run;
    assert.deepEqual(usersOf(model.calls[1]!), ["go", "same", "same"], "the next step got the two twins together, never the removed one");
    assert.equal(tickets[0]!.remove(), "taken", "a steer the loop drained can't come back");
    assert.equal(session.getSteeringMessages().length, 0, "the mirror emptied as they started");

    // 2. Stop after a removal: clearQueue() hands back only the survivors.
    release = model.hold();
    run = session.prompt("again");
    await until(() => model.calls.length === 3, "the second held reply");
    const [x, y, z] = [steerTicket(session), steerTicket(session), steerTicket(session)];
    await x.run(() => harness.steer("x"));
    await y.run(() => harness.steer("y"));
    await z.run(() => harness.steer("z"));
    assert.equal(y.remove(), "removed");
    assert.deepEqual(session.clearQueue().steering, ["x", "z"], "the removed text is not handed back");
    assert.equal(session.agent.hasQueuedMessages(), false);

    // 3. Another sender's steer of the same words is never the ticket's, and two inside one hand-off are refused.
    const mine = steerTicket(session);
    await mine.run(() => harness.steer("twin"));
    await session.steer("twin"); // queued outside any ticket's hand-off
    const foreign = lane()[1];
    assert.equal(mine.remove(), "removed");
    assert.deepEqual(lane(), [foreign], "the other sender's twin stays");
    const both = steerTicket(session);
    await both.run(async () => {
      await harness.steer("one");
      await harness.steer("two");
    });
    assert.equal(both.remove(), "unknown", "two steers in one hand-off: no one message to name");
    assert.equal(lane().length, 3, "and nothing was taken out");
    session.clearQueue();

    // 4. Asked for while the hand-off is still in its input handler: out the instant pi queues it.
    const slow = steerTicket(session);
    const handing = slow.run(() => harness.steer("slow one"));
    await until(() => gated !== null, "the input handler holding the hand-off");
    assert.equal(slow.remove(), "later", "not queued yet");
    openGate();
    await handing;
    assert.equal(session.agent.hasQueuedMessages(), false, "pi queued it and it came straight out");
    assert.deepEqual([...session.getSteeringMessages()], [], "its text too");
    assert.equal(slow.remove(), "removed");
    const none = steerTicket(session);
    await none.run(async () => {});
    assert.equal(none.remove(), "unknown", "a hand-off that queued nothing names nothing");
    release();
    await run;
    assert.deepEqual(usersOf(model.calls.at(-1)!).slice(-1), ["again"], "nothing removed or cleared reached the model");
    session.dispose();
  });

  test("P37 openai-codex-login: the login asks a method menu with device_code and browser first, and a refused code route fails before any code is shown, with the not-enabled text", async () => {
    // The browser route's half (its link's state, the paste-back prompt's signal, localhost:1455 freed
    // on abort) listens on a port: server/harness/pi/sign-in.integration.test.ts.
    const authPath = join(dir, "p37-auth.json");
    const runtime = await ModelRuntime.create({ authPath, modelsPath: null, allowModelNetwork: false, refreshOnCreate: false });
    const realFetch = globalThis.fetch;
    const asked: string[] = [];
    const events: string[] = [];
    let menu: string[] = [];
    // OpenAI answers the code request with 404: device code sign-in not enabled.
    globalThis.fetch = (async () => new Response("", { status: 404 })) as typeof fetch;
    const { PI_CODE_REFUSED } = await import("./sign-in.ts");
    try {
      await assert.rejects(runtime.login("openai-codex", "oauth", {
        async prompt(p: any) {
          asked.push(p.type);
          if (p.type === "select") { menu = p.options.map((o: { id: string }) => o.id); return "device_code"; }
          throw new Error("unexpected prompt");
        },
        notify(e: any) { events.push(e.type); },
      }), (error: Error) => PI_CODE_REFUSED.test(error.message), "a 404 is refused with the text sign-in.ts reads");
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.deepEqual(asked, ["select"], "the method menu comes first, and nothing else is asked");
    assert.ok(menu.includes("device_code") && menu.includes("browser"), `menu ids: ${menu.join(", ")}`);
    assert.ok(!events.includes("device_code"), "a refused code route shows no code");
    assert.equal(existsSync(authPath) && JSON.parse(readFileSync(authPath, "utf8"))["openai-codex"] !== undefined, false, "nothing saved");
  });

  test("P38 api-key-login: the api-key login asks one secret prompt and stores the key under the provider, logout removes only that entry, and the key providers carry an api-key login", async () => {
    const authPath = join(dir, "p38-auth.json");
    const modelsPath = join(dir, "p38-models.json");
    writeFileSync(modelsPath, JSON.stringify({ providers: { "ollama-cloud": { baseUrl: "https://ollama.com/v1", api: "openai-completions", models: [{ id: "m" }] } } }));
    const runtime = await ModelRuntime.create({ authPath, modelsPath, allowModelNetwork: false, refreshOnCreate: false });
    const withKey = runtime.getProviders().filter((p: any) => typeof p.auth?.apiKey?.login === "function").map((p: any) => p.id);
    for (const id of ["anthropic", "openai", "deepseek", "zai", "openrouter", "ollama-cloud"]) assert.ok(withKey.includes(id), `${id} takes a key`);
    assert.ok(!withKey.includes("openai-codex"), "a subscription-only provider takes none");
    const asked: string[] = [];
    for (const id of ["deepseek", "zai", "ollama-cloud"]) {
      await runtime
        .login(id, "api_key", { async prompt(p: any) { asked.push(p.type); return `fake-${id}-key`; }, notify() {} } as never)
        .catch((e: unknown) => { if (!(e instanceof pi.agent.CredentialSynchronizationError)) throw e; });
    }
    assert.deepEqual(asked, ["secret", "secret", "secret"], "one secret prompt per login");
    const file = () => JSON.parse(readFileSync(authPath, "utf8"));
    assert.deepEqual(file().zai, { type: "api_key", key: "fake-zai-key" });
    assert.deepEqual(pi.agent.readStoredCredential("deepseek", authPath), { type: "api_key", key: "fake-deepseek-key" });
    writeFileSync(authPath, JSON.stringify({ ...file(), openrouter: { type: "api_key", key: "!false" } }));
    assert.deepEqual(pi.agent.readStoredCredential("openrouter", authPath), { type: "api_key", key: "!false" }, "read as stored: the command isn't run");
    await runtime.logout("zai").catch((e: unknown) => { if (!(e instanceof pi.agent.CredentialSynchronizationError)) throw e; });
    assert.deepEqual(Object.keys(file()).sort(), ["deepseek", "ollama-cloud", "openrouter"], "logout removes only its entry");
  });

  test("P59 auth-json-shape: pi's AuthStorage writes an api_key and an oauth entry into a JSON object keyed by provider id, and Sova's owner reads the api-keys map and the sign-in's facts from it, skipping the oauth entry for the key map", async () => {
    const authPath = join(dir, "p58-auth.json");
    const { AuthStorage } = await import(pathToFileURL(join(pi.dir, "dist", "core", "auth-storage.js")).href);
    const storage = AuthStorage.create(authPath);
    const profile = Buffer.from(JSON.stringify({ "https://api.openai.com/profile": { email: "p58@example.com" } })).toString("base64url");
    await storage.modify("deepseek", async () => ({ type: "api_key", key: "p58-literal-key" }));
    await storage.modify("openai-codex", async () => ({ type: "oauth", access: `p58.${profile}.sig`, refresh: "p58-refresh", expires: 1_234_567_890, accountId: "p58-acct" }));
    const doc = JSON.parse(readFileSync(authPath, "utf8")) as Record<string, unknown>;
    assert.deepEqual(Object.keys(doc).sort(), ["deepseek", "openai-codex"], "one JSON object keyed by provider id");
    assert.deepEqual(doc.deepseek, { type: "api_key", key: "p58-literal-key" }, "an api_key entry's shape");
    assert.equal((doc["openai-codex"] as { type?: unknown }).type, "oauth", "an oauth entry's shape");
    const { apiKeyInForce, authInForce, piAuthFacts } = await import("./sign-in.ts");
    const keys = authInForce(authPath)["accounts.api-keys"];
    assert.equal(keys.why, "stored");
    assert.deepEqual(keys.stored, { deepseek: "p58-literal-key" }, "the owner's map holds api_key entries only; an oauth sign-in is not an API key");
    assert.equal(apiKeyInForce("openai-codex", { file: authPath, env: {} })["accounts.api-keys"].why, "default", "an oauth entry is no API key for its provider either");
    const facts = piAuthFacts(authPath);
    assert.equal(facts?.openai?.email, "p58@example.com");
    assert.equal(facts?.openai?.expiresAt, 1_234_567_890);
    assert.deepEqual(facts?.apiKeys, ["deepseek"]);
    // A leading byte-order mark: pi strips it before parsing, and so does Sova's owner.
    writeFileSync(authPath, `\uFEFF${readFileSync(authPath, "utf8")}`);
    assert.deepEqual(pi.agent.readStoredCredential("deepseek", authPath), { type: "api_key", key: "p58-literal-key" }, "pi reads a file that starts with a byte-order mark");
    assert.deepEqual(authInForce(authPath)["accounts.api-keys"].stored, { deepseek: "p58-literal-key" }, "Sova's owner strips a byte-order mark as pi does");
    assert.equal(piAuthFacts(authPath)?.openai?.email, "p58@example.com", "the sign-in's facts read the same with a byte-order mark");
    assert.equal(apiKeyInForce("deepseek", { file: authPath, env: {} })["accounts.api-keys"].why, "stored", "the key map reads the same with a byte-order mark");
  });

  test("P60 prompt-last-section: a run agent.continue() starts sends its first request on the transcript's prompt, with no before_agent_start or agent_settled and the session idle in its agent_start, and leaves its prompt options for the next such run; pi replays a section where the transcript first had it; a context_with_system handler sees each request's system messages, and what it adds is sent, never saved", async () => {
    const heard: string[] = [];
    let get: (() => any) | undefined;
    let add = false;
    const seen: string[][] = [];
    const ext = (api: any) => {
      api.registerCommand("contract-last", { description: "contract fixture", handler: async (_args: string, ctx: any) => void (get = ctx.getSystemPromptOptions) });
      api.registerTool({ name: "echo", label: "echo", description: "Echo.", parameters: Type.Object({}), execute: async () => ({ content: [], details: {} }) });
      api.on("before_agent_start", (e: any) => (heard.push("before_agent_start"), Object.assign(e.systemPromptOptions.sections, get!().sections)) && undefined);
      api.on("agent_start", (_e: any, ctx: any) => void heard.push(ctx.isIdle() ? "agent_start idle" : "agent_start"));
      api.on("agent_settled", () => void heard.push("agent_settled"));
      api.on("context_with_system", (e: any) => {
        seen.push(e.messages.filter((m: any) => m.role === "system").flatMap((m: any) => Object.keys(m.sections ?? {})));
        return add ? { messages: [...e.messages, { role: "system", content: "", sections: { own: "ADDED" }, timestamp: 1 }] } : undefined;
      });
    };
    const { session, model } = await quirkSession({ extensions: [ext] });
    await session.extensionRunner.getCommand("contract-last")!.handler("", session.extensionRunner.createCommandContext());
    /** The own section, and the sections' order, as a request's system messages replay. */
    const replayed = (n: number) => {
      const out = new Map<string, string>();
      for (const m of (model.calls[n]!.context as any).messages) for (const [k, v] of Object.entries(m.role === "system" ? (m.sections ?? {}) : {})) v === null ? out.delete(k) : out.set(k, v as string);
      return { own: /OWN-\w+|ADDED/.exec(out.get("own") ?? "")?.[0], names: [...out.keys()] };
    };
    const wake = async () => {
      session.agent.steer({ role: "user", content: [{ type: "text", text: "queued" }], timestamp: Date.now() } as never);
      await session.agent.continue();
    };
    get!().sections.own = "OWN-ONE";
    await session.prompt("one");
    assert.deepEqual(heard.splice(0), ["before_agent_start", "agent_start", "agent_settled"], "the control: an ordinary run");
    assert.equal(replayed(0).own, "OWN-ONE");
    assert.ok(seen[0]!.includes("own"), "the handler sees the system messages");

    get!().sections.own = "OWN-TWO";
    model.reply({ toolCall: { name: "echo", arguments: {} } }, { text: "ok" });
    await wake();
    assert.deepEqual(heard.splice(0), ["agent_start idle"], "fixed: a woken run is prepared as any other; the hold's own start and end for it may go");
    assert.deepEqual([replayed(1).own, replayed(2).own], ["OWN-ONE", "OWN-TWO"], "fixed: a woken run's first request has the prompt options' text");
    get!().sections.own = "OWN-THREE";
    model.reply({ toolCall: { name: "echo", arguments: {} } }, { text: "ok" });
    await wake();
    assert.deepEqual([replayed(3).own, replayed(4).own], ["OWN-TWO", "OWN-TWO"], "fixed: a woken run's prompt options end with it");

    // A section that joins later, before the text in the options.
    delete get!().sections.own;
    Object.assign(get!().sections, { joined: "JOINED", own: "OWN-THREE" });
    await session.prompt("later");
    assert.deepEqual(Object.keys(get!().sections), ["joined", "own"]);
    assert.deepEqual(replayed(5).names.slice(-2), ["own", "joined"], "fixed: pi sends the sections in the options' order; moving the text behind a later one may go");
    add = true;
    await session.prompt("added");
    add = false;
    assert.equal(replayed(6).own, "ADDED", "what the handler adds is sent");
    assert.ok(!JSON.stringify(session.sessionManager.getEntries()).includes("ADDED"), "and never saved");
    session.dispose();
  });

  test("T1 scripted-model: the members the test double replaces exist, and it runs a turn", async () => {
    const { session } = await scriptedSession();
    const s = session as any;
    assert.equal(typeof s._modelRuntime?.hasConfiguredAuth, "function", "ScriptedModel.attach stubs _modelRuntime.hasConfiguredAuth");
    assert.equal(typeof s.agent.streamFunction, "function");
    assert.ok("getApiKey" in s.agent);
    const model = new ScriptedModel().attach(session).reply({ text: "scripted reply" });
    await session.prompt("hello");
    assert.equal(model.calls.length, 1);
    const reply = session.agent.state.messages.at(-1) as any;
    assert.equal(reply.role, "assistant");
    assert.deepEqual(reply.content, [{ type: "text", text: "scripted reply" }]);
    session.dispose();
  });
});
