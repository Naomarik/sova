// Run: pnpm test -- server/harness/pi/session.test.ts. The driving session on pi (§app.harness/session):
// it looks the runtime's session and every pi method up at each call (a method replaced after open is the one
// called, the way the chat tests patch pi's session through testing/handle.ts `piSession`), maps Sova's send options and input sources onto pi's in
// the caller's key order, maps each pi event to exactly one HarnessEvent inside pi's own listener, and wraps a
// user-message entry point once per agent. Uses a throwaway PI_CODING_AGENT_DIR with no credentials: no model
// is ever called.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import type { HarnessEvent } from "../../../shared/harness";
import { piSession } from "./testing/handle";

const agentDir = mkdtempSync(join(tmpdir(), "sova-harness-session-test-"));
process.on("exit", () => rmSync(agentDir, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = agentDir; // before chat-manager computes its paths
const sessionsDir = join(agentDir, "sessions", "--tmp-harness-session--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
const cwd = join(agentDir, "cwd");
mkdirSync(cwd, { recursive: true });

const { acquireChat, disposeAllChats } = await import("../../chat-manager");
const { canonicalPath } = await import("../../paths");
const { MEASUREMENT_INVALID_DIAGNOSTIC, PiHarnessSession, harnessEventOf, isAlreadyProcessing, replySummaryOf, toolSource } = await import("./session");
const { watchUserMessages } = await import("./turns");

after(async () => {
  await disposeAllChats();
  rmSync(agentDir, { recursive: true, force: true });
});

function sessionFile(name: string): string {
  const path = join(sessionsDir, `2026-10-05T00-00-00-000Z_${name}.jsonl`);
  const lines = [
    { type: "session", version: 3, id: name, timestamp: "2026-10-05T00:00:00.000Z", cwd },
    { type: "message", id: "u1", parentId: null, timestamp: "2026-10-05T00:00:01.000Z", message: { role: "user", content: [{ type: "text", text: "first ask" }] } },
    { type: "message", id: "a1", parentId: "u1", timestamp: "2026-10-05T00:00:02.000Z", message: { role: "assistant", content: [{ type: "text", text: "first answer" }], provider: "anthropic", model: "claude-opus-5", stopReason: "stop" } },
  ];
  writeFileSync(path, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  return canonicalPath(path);
}

type Calls = unknown[][];
const recorder = (calls: Calls, result: unknown = Promise.resolve()) => (...args: unknown[]) => (calls.push(args), result);

describe("PiHarnessSession (§app.harness/session)", () => {
  test("late binding: a method patched on the chat's pi session (piSession) after open is the one the harness calls", async () => {
    const chat = await acquireChat(sessionFile("01b0-late"), true);
    const s = piSession(chat) as any;
    const prompt: Calls = [];
    const steer: Calls = [];
    const cont: Calls = [];
    s.prompt = recorder(prompt);
    s.steer = recorder(steer);
    s.agent.continue = recorder(cont);
    s.agent.hasQueuedMessages = () => true;
    Object.defineProperty(s, "isStreaming", { get: () => true, configurable: true });
    Object.defineProperty(s, "model", { get: () => ({ provider: "fake", id: "m1", input: ["text", "image"] }), configurable: true });
    const loader = {
      getAgentsFiles: () => ({ agentsFiles: [{ path: "/w/AGENTS.md", content: "x" }] }),
      getSkills: () => ({ skills: [{ name: "a", filePath: "/w/a/SKILL.md", description: "does a" }], diagnostics: [] }),
      getSystemPromptSource: () => undefined,
      getAppendSystemPromptSources: () => [{ path: "/w/APPEND.md" }],
    };
    Object.defineProperty(s, "resourceLoader", { get: () => loader, configurable: true });

    await chat.harness.send("hello", { images: undefined, source: "user" });
    await chat.harness.steer("nudge", undefined, { source: "system" });
    await chat.harness.queue.continue();
    assert.deepEqual(prompt, [["hello", { images: undefined, source: "interactive" }]]);
    assert.deepEqual(steer, [["nudge", undefined, { source: "extension" }]]);
    assert.equal(cont.length, 1);
    assert.equal(chat.harness.queue.hasQueued(), true);
    assert.equal(chat.harness.isRunning(), true);
    assert.deepEqual(chat.harness.model(), { ref: "fake/m1", provider: "fake", id: "m1", images: true });
    assert.deepEqual(chat.harness.resources(), {
      context: [{ path: "/w/AGENTS.md" }],
      skills: [{ name: "a", filePath: "/w/a/SKILL.md", description: "does a" }],
      systemPrompt: undefined,
      appendSystemPrompt: ["/w/APPEND.md"],
    });

    // The special loadouts' calls (§app.harness/session-special): tools, the prompt rebuild, a registered tool.
    const setTools: Calls = [];
    s.setActiveToolsByName = recorder(setTools, undefined);
    s.getActiveToolNames = () => ["read", "sova_session"];
    let executed: unknown[] = [];
    s.extensionRunner.getToolDefinition = (name: string) =>
      name === "subagent_run" ? { name, label: "Run", description: "runs", parameters: {}, execute: (...a: unknown[]) => ((executed = a), Promise.resolve({ content: [] })) } : undefined;
    chat.harness.setActiveTools(["only_this"]);
    chat.harness.refreshSystemPrompt();
    assert.deepEqual(setTools, [[["only_this"]], [["read", "sova_session"]]]);
    const tool = chat.harness.registeredTool("subagent_run");
    assert.equal(tool?.name, "subagent_run");
    await tool!.execute("call-1", { x: 1 }, undefined, undefined, { native: "ctx" } as never);
    assert.deepEqual(executed, ["call-1", { x: 1 }, undefined, undefined, "ctx"]);
    assert.equal(chat.harness.registeredTool("nope"), undefined);

    // And through the chat's own path: a queued hand-off reaches the patched prompt, not pi's.
    Object.defineProperty(s, "isStreaming", { get: () => false, configurable: true });
    const { turn } = chat.acceptPrompt("typed", undefined, "client");
    await turn;
    assert.deepEqual(prompt.at(-1), ["typed", { images: undefined, source: "interactive" }]);
  });

  test("late binding: a session the runtime swaps in is the one used", () => {
    const calls: string[] = [];
    const fake = (name: string) => ({ isStreaming: name === "b", sessionManager: { getLeafId: () => `${name}-leaf` }, abort: () => (calls.push(name), Promise.resolve()) });
    const runtime = { session: fake("a"), services: {} } as any;
    const h = new PiHarnessSession(runtime);
    assert.equal(h.leafId(), "a-leaf");
    assert.equal(h.isRunning(), false);
    void h.abort();
    runtime.session = fake("b");
    assert.equal(h.leafId(), "b-leaf");
    assert.equal(h.isRunning(), true);
    void h.abort();
    assert.deepEqual(calls, ["a", "b"]);
  });

  test("send options go to pi in the caller's key order, sources in pi's words, onAccepted as the preflight", async () => {
    const calls: Calls = [];
    const h = new PiHarnessSession({ session: { prompt: recorder(calls) }, services: {} } as any);
    let accepted = 0;
    await h.send("link", { expand: false, source: "system", delivery: "steer", onAccepted: () => void accepted++ });
    await h.send("queued", { images: undefined, delivery: "followUp", source: "queued" });
    await h.send("replay", { images: undefined, source: "user", expand: false });
    await h.send("plain");
    assert.deepEqual(calls.map((c) => [c[0], c[1] && Object.keys(c[1] as object)]), [
      ["link", ["expandPromptTemplates", "source", "streamingBehavior", "preflightResult"]],
      ["queued", ["images", "streamingBehavior", "source"]],
      ["replay", ["images", "source", "expandPromptTemplates"]],
      ["plain", undefined],
    ]);
    assert.deepEqual(calls.map((c) => (c[1] as { source?: string } | undefined)?.source), ["extension", "rpc", "interactive", undefined]);
    (calls[0]![1] as { preflightResult(disposition: string): void }).preflightResult("started");
    assert.equal(accepted, 1);
  });

  test("each pi event is one HarnessEvent in Sova's words, its wire-1 frame made on demand", () => {
    const user = { role: "user", content: [{ type: "text", text: "a" }, { type: "image", data: "x", mimeType: "image/png" }, { type: "text", text: "b" }] };
    const end = harnessEventOf({ type: "message_end", message: user });
    assert.equal(end.type, "message.end");
    assert.ok(end.type === "message.end" && end.role === "user" && end.text === "a\nb" && end.handle === user);
    const asst = harnessEventOf({ type: "message_start", message: { role: "assistant", content: [] } });
    assert.ok(asst.type === "message.start" && asst.role === "assistant" && asst.text === undefined);
    // A call another tool made is nested; a direct call isn't.
    for (const type of ["tool_execution_start", "tool_execution_update", "tool_execution_end"]) {
      assert.equal((harnessEventOf({ type, toolCallId: "c1/1", parentToolCallId: "c1" }) as { nested?: true }).nested, true, type);
      assert.equal("nested" in harnessEventOf({ type, toolCallId: "c1" }), false, type);
    }
    // A tool call's start and end name the call and its tool (the tool-run record's timer).
    const started = harnessEventOf({ type: "tool_execution_start", toolCallId: "c1", toolName: "agent_wait", args: {} });
    assert.ok(started.type === "tool.start" && started.callId === "c1" && started.name === "agent_wait");
    const ended = harnessEventOf({ type: "tool_execution_end", toolCallId: "c1", toolName: "agent_wait", isError: true });
    assert.ok(ended.type === "tool.end" && ended.callId === "c1" && ended.name === "agent_wait");
    const anon = harnessEventOf({ type: "tool_execution_end", isError: false });
    assert.ok(anon.type === "tool.end" && !("callId" in anon) && !("name" in anon));
    const q = harnessEventOf({ type: "queue_update", steering: ["s"], followUp: [] });
    assert.ok(q.type === "queue" && q.steering[0] === "s" && q.followUp.length === 0);
    assert.ok((harnessEventOf({ type: "compaction_end", result: {} }) as { wrote?: boolean }).wrote === true);
    assert.ok((harnessEventOf({ type: "compaction_end", result: undefined, aborted: true }) as { wrote?: boolean }).wrote === false);
    const retried = harnessEventOf({ type: "compaction_end", result: {}, willRetry: true });
    assert.ok(retried.type === "compaction.end" && retried.willRetry === true);
    assert.ok((harnessEventOf({ type: "compaction_end", result: {} }) as { willRetry?: boolean }).willRetry === false);
    // A streaming reply: its role, the message so far, and the piece the stream guard counts.
    const partial = { role: "assistant", content: [{ type: "text", text: "hi" }] };
    const update = (e: unknown) => harnessEventOf({ type: "message_update", message: partial, assistantMessageEvent: e });
    const text = update({ type: "text_delta", contentIndex: 0, delta: "hi" });
    assert.ok(text.type === "message.update" && text.role === "assistant" && text.handle === partial);
    assert.deepEqual((text as { stream?: unknown }).stream, { kind: "text", index: 0, delta: "hi" });
    assert.deepEqual((update({ type: "toolcall_start", contentIndex: 2 }) as { stream?: unknown }).stream, { kind: "tool-call.start", index: 2 });
    assert.deepEqual((update({ type: "toolcall_delta", contentIndex: 2, delta: "  " }) as { stream?: unknown }).stream, { kind: "tool-call", index: 2, delta: "  " });
    assert.deepEqual((update({ type: "thinking_delta", delta: 7 }) as { stream?: unknown }).stream, { kind: "thinking", index: undefined, delta: "" });
    // An empty thinking delta is a hidden think's sign of life: no characters to count, time or show.
    assert.deepEqual((update({ type: "thinking_delta", contentIndex: 1, delta: "" }) as { stream?: unknown }).stream, { kind: "thinking.sign", index: 1 });
    // Each part's start and end (reply timing, server/reply-timing.ts), with no characters.
    for (const [pi, kind] of [["text_start", "text.start"], ["text_end", "text.end"], ["thinking_start", "thinking.start"], ["thinking_end", "thinking.end"], ["toolcall_end", "tool-call.end"]])
      assert.deepEqual((update({ type: pi, contentIndex: 1, content: "x" }) as { stream?: unknown }).stream, { kind, index: 1 }, pi);
    for (const e of [{ type: "start" }, { type: "done" }, { type: "constructor" }, undefined]) assert.ok(!("stream" in update(e)), JSON.stringify(e));
    const appended = harnessEventOf({ type: "entry_appended", entry: { type: "custom", id: "c1", parentId: null, customType: "k", data: 1 } });
    assert.ok(appended.type === "entry.appended" && appended.entry?.kind === "state");
    assert.equal(harnessEventOf({ type: "entry_appended" }).type, "other");
    assert.equal(harnessEventOf({ type: "some_new_event" }).type, "other");
    for (const [pi, sova] of [["agent_start", "run.start"], ["agent_settled", "run.settled"], ["agent_end", "run.end"], ["turn_end", "turn.end"], ["tool_execution_end", "tool.end"]])
      assert.equal(harnessEventOf({ type: pi! }).type, sova);
    assert.deepEqual(harnessEventOf({ type: "agent_start" }).frame(), { type: "event", event: { type: "agent_start" } });
  });

  test("an assistant message's end carries its reply summary, in Sova's words, from pi's public fields", () => {
    const message = {
      role: "assistant",
      content: [],
      provider: "zai",
      model: "glm-5.3",
      responseModel: "glm-5.3-0901",
      stopReason: "toolUse",
      usage: { input: 9, output: 420, reasoning: 300, cacheRead: 0, cacheWrite: 0 },
      thinkingLevel: "high",
      providerThinkingLevel: "enabled",
    };
    const end = harnessEventOf({ type: "message_end", message });
    assert.ok(end.type === "message.end");
    assert.deepEqual(end.reply, { provider: "zai", model: "glm-5.3", stop: "toolUse", output: 420, responseModel: "glm-5.3-0901", reasoning: 300, effort: "high", providerEffort: "enabled" });
    // No count reported: no reasoning (never a 0); an unknown stop is "other".
    const bare = harnessEventOf({ type: "message_end", message: { role: "assistant", provider: "claude-code-cli", model: "opus", stopReason: "weird", usage: { output: 5 } } });
    assert.deepEqual(bare.type === "message.end" && bare.reply, { provider: "claude-code-cli", model: "opus", stop: "other", output: 5 });
    // A provider's measurement-invalid diagnostic names why.
    const marked = harnessEventOf({
      type: "message_end",
      message: { ...message, diagnostics: [{ type: "claude-code.invalid-tool-input", timestamp: 1 }, { type: MEASUREMENT_INVALID_DIAGNOSTIC, timestamp: 2, details: { reason: "invalid-tool-retry" } }] },
    });
    assert.equal(marked.type === "message.end" && marked.reply?.invalid, "invalid-tool-retry");
    // The claude-code provider writes the mark under the same name (pi-config can't import Sova's).
    const provider = readFileSync(new URL("../../../pi-config/extensions/claude-code/provider/stream.ts", import.meta.url), "utf8");
    assert.ok(provider.includes(`export const MEASUREMENT_INVALID_DIAGNOSTIC = "${MEASUREMENT_INVALID_DIAGNOSTIC}";`));
    // Only an assistant message's end; never its start, a user's or a nameless one.
    assert.ok(!("reply" in harnessEventOf({ type: "message_start", message })));
    assert.ok(!("reply" in harnessEventOf({ type: "message_end", message: { role: "user", content: "x" } })));
    assert.equal(replySummaryOf({ role: "assistant", usage: { output: 1 } }), undefined);
  });

  test("request.start: the agent's own request going out reaches every listener, through the onPayload its options carry (P25)", async () => {
    const payloads: unknown[] = [];
    const agent = {
      streamFunction: (_m: unknown, _c: unknown, o?: { onPayload?: (p: unknown) => unknown }) => o?.onPayload?.("payload"),
    };
    const session = { subscribe: () => () => undefined, agent };
    const h = new PiHarnessSession({ session, services: {} } as any);
    const seen: HarnessEvent[] = [];
    const offA = h.subscribe((e) => void seen.push(e));
    const inner = agent.streamFunction;
    const offB = h.subscribe((e) => void seen.push(e));
    // The agent's own onPayload still runs, and its answer is the request's.
    assert.equal(await agent.streamFunction(null, null, { onPayload: (p) => (payloads.push(p), "replaced") }), "replaced");
    assert.deepEqual(payloads, ["payload"]);
    assert.equal(seen.length, 2);
    assert.ok(seen.every((e) => e.type === "request.start" && typeof e.at === "number"));
    assert.equal(agent.streamFunction, inner, "wrapped once per function, however many listen");
    offA();
    offB();
    agent.streamFunction(null, null, {});
    assert.equal(seen.length, 2, "an unsubscribed listener hears nothing");
    // A session without an agent (a test double) subscribes as before.
    assert.doesNotThrow(() => new PiHarnessSession({ session: { subscribe: () => () => undefined }, services: {} } as any).subscribe(() => undefined)());
  });

  test("subscribe: one pi listener per call, in pi's order and tick", () => {
    const listeners: ((e: unknown) => void)[] = [];
    const session = { subscribe: (fn: (e: unknown) => void) => (listeners.push(fn), () => listeners.splice(listeners.indexOf(fn), 1)) };
    const h = new PiHarnessSession({ session, services: {} } as any);
    const seen: string[] = [];
    const off = h.subscribe((e) => void seen.push(`a:${e.type}`));
    session.subscribe(() => void seen.push("raw"));
    h.subscribe((e) => void seen.push(`b:${e.type}`));
    assert.equal(listeners.length, 3);
    for (const l of [...listeners]) l({ type: "agent_settled" });
    assert.deepEqual(seen, ["a:run.settled", "raw", "b:run.settled"]);
    off();
    assert.equal(listeners.length, 2);
  });

  test("user-message claimers: one wrap per agent, the newest claimer first, as nested wraps were", () => {
    const got: string[] = [];
    const agent = { prompt: (m: unknown) => void got.push(`prompt:${(m as { id: string }).id}`), steer: () => {}, followUp: () => {} };
    const original = agent.prompt;
    const offA = watchUserMessages(agent, (m) => void got.push(`A:${(m as { id: string }).id}`));
    const wrapped = agent.prompt;
    assert.notEqual(wrapped, original);
    watchUserMessages(agent, (m) => void got.push(`B:${(m as { id: string }).id}`));
    assert.equal(agent.prompt, wrapped, "a second claimer adds no second wrap");
    agent.prompt({ id: "1" } as never);
    offA();
    agent.prompt({ id: "2" } as never);
    assert.deepEqual(got, ["B:1", "A:1", "prompt:1", "B:2", "prompt:2"]);
  });

  test("isAlreadyProcessing reads pi's refusal by its text (P4)", () => {
    assert.ok(isAlreadyProcessing(new Error("Agent is already processing a prompt")));
    assert.ok(!isAlreadyProcessing(new Error("Cannot submit a prompt while compaction is in progress")));
    assert.ok(!isAlreadyProcessing("already processing"));
  });

  test("toolSource names where a tool comes from by its pi source path (P22)", () => {
    assert.deepEqual(toolSource("builtin:read"), { source: "builtin" });
    assert.deepEqual(toolSource("<inline:sova-vis-check>"), { source: "sova", origin: "sova-vis-check" });
    assert.deepEqual(toolSource("<inline:3>"), { source: "sova" }, "an unnamed factory has no name to show");
    assert.deepEqual(toolSource("<sdk:overseer_read>"), { source: "sova" });
    assert.deepEqual(toolSource("/x/pi-config/extensions/mode/index.ts"), { source: "extension", origin: "mode" });
    assert.deepEqual(toolSource("/x/.pi/extensions/btw.ts"), { source: "extension", origin: "btw" });
    assert.deepEqual(toolSource(undefined), { source: "extension" });
    const entries = { entry: "/own/modes-entry.ts", specWorker: "/own/modes-spec-worker.ts", projectToolsWorker: "/own/modes-project-tools-worker.ts" };
    assert.deepEqual(toolSource(entries.entry, entries), { source: "extension", origin: "mode" }, "Sova's module goes by the file it stands in for");
    assert.deepEqual(toolSource(entries.projectToolsWorker, entries), { source: "extension", origin: "project-tools-worker" });
    assert.deepEqual(toolSource(entries.specWorker, entries), { source: "extension", origin: "spec-worker" });
    assert.deepEqual(toolSource("/home/me/.pi/extensions/modes-entry.ts", entries), { source: "extension", origin: "modes-entry" }, "someone else's file of that name keeps its own");
  });

  test("declaredTools: the agent's declared tools in order, the loadout's descriptions, hidden declarations left out, each with its source (P22)", async () => {
    const chat = await acquireChat(sessionFile("01b0-declared"), true);
    const s = piSession(chat) as any;
    const params = { type: "object", properties: {} };
    s.agent.state.tools = [
      { name: "read", description: "Read a file.", parameters: params },
      { name: "echo", description: "Echo.\n\nOrch: `orch` calls it too.", parameters: params },
      { name: "hidden", description: "Hidden.", parameters: params },
    ];
    s._hiddenDeclarations = new Set(["hidden"]);
    s.getAllTools = () => [
      { name: "read", description: "Read a file.", sourceInfo: { path: "builtin:read" } },
      { name: "echo", description: "Echo.", sourceInfo: { path: "/x/extensions/echo/index.ts" } },
      { name: "hidden", description: "Hidden.", sourceInfo: { path: "<inline:sova-x>" } },
    ];
    assert.deepEqual(chat.harness.declaredTools(), [
      { name: "read", description: "Read a file.", parameters: params, source: "builtin" },
      { name: "echo", description: "Echo.\n\nOrch: `orch` calls it too.", parameters: params, source: "extension", origin: "echo" },
    ]);
  });

  test("promptSections: pi's own prompt splits back into the sections it renders, and they join back into it", async () => {
    const chat = await acquireChat(sessionFile("01b1-sections"), true);
    const text = (piSession(chat) as any).systemPrompt as string;
    const sections = chat.harness.promptSections();
    for (const name of ["preamble", "tools", "rules", "docs", "cwd"]) assert.ok(sections[name], `pi renders its ${name} section`);
    assert.equal(sections.rest, undefined, "nothing left over");
    const joined = Object.entries(sections).map(([name, body]) => (name === "preamble" ? body : `<${name}>\n${body}\n</${name}>`)).join("\n\n");
    assert.equal(joined, text);
  });
});
