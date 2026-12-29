// Run: pnpm test server/model-instructions-wire.test.ts. Instructions per model on the wire: real pi runs through pi's
// real provider, only the network call a stand-in, so what is read is the very body a model's endpoint gets. On a
// model that takes system messages in mid-conversation, and on one that doesn't.
//
// A provider's cache reuses a request's start as long as it repeats the one before it. What the text's place at the end
// of the prompt may cost there is told against the same chat with nothing saved: the requests that send again what the
// one before them already said, in the one and not in the other. The agreed cost:
// on a model that takes one prompt, an edit of the text sends the whole request again once, prompt and conversation,
// since the prompt leads it; on one that takes system messages in mid-conversation it is only added, and nothing goes again.
//
// The accepted case, on a model that takes system messages in mid-conversation: after an edit, a row of runs the queue's
// wake starts, each with a plain reply. pi records no prompt change in such a run, so each request says the text anew,
// after the last reply then: each wake sends the one exchange before it again, never the main prompt. The next
// run the user starts, or wake that calls a tool, does so a last time, and has pi record it.
import { dropScratchAgentDir, scratchAgentDir as agentDir } from "./testing/scratch-agent-dir"; // first: before any product module
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import type { WorkerSpec } from "../shared/chat-runtime";
import { piSession } from "./harness/pi/testing/handle";

const cwd = join(agentDir, "cwd");
for (const d of [cwd, join(agentDir, "sessions", "live"), join(agentDir, "extensions")]) mkdirSync(d, { recursive: true });
const model = (id: string, supportsMidConvoSystemMessages: boolean) => ({ id, contextWindow: 100_000, maxTokens: 1000, compat: { supportsDeveloperRole: false, supportsReasoningEffort: false, supportsMidConvoSystemMessages } });
writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { wire: { baseUrl: "http://model.invalid/v1", api: "openai-completions", apiKey: "k", models: [model("mid", true), model("flat", false)] } } }));
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "wire", defaultModel: "mid", retry: { enabled: true, maxRetries: 2, baseDelayMs: 1 }, compaction: { keepRecentTokens: 8 } }));
// Another extension, as the link and remote ones do it: a tool, and a prompt section that joins when it is told to.
writeFileSync(
  join(agentDir, "extensions", "late.ts"),
  `export default function (pi) {
  pi.registerTool({ name: "echo", label: "echo", description: "echo", promptSnippet: "echo it", parameters: { type: "object", properties: {} }, execute: async () => ({ content: [{ type: "text", text: "ok" }], details: {} }) });
  pi.on("before_agent_start", (e) => { if (globalThis.__miLate) e.systemPromptOptions.sections.late = globalThis.__miLate; });
}
`,
);
const g = globalThis as unknown as { __miLate?: string };

interface Sent {
  role: string;
  content?: string | null | { text?: string }[];
}
type Reply = "ok" | "tool" | "overloaded" | "too long" | "nearly full";
const sent: Sent[][] = [];
/** A compaction's own request, which carries no chat's prompt. */
const isSummary = (m: Sent[]) => m[0]?.role === "system" && String(m[0].content).includes("context summarization assistant");
/** The model's answers, in order ("ok" when none is left); a function runs first, inside the request. */
const replies: (Reply | (() => Reply))[] = [];
globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
  const { messages } = JSON.parse(String(init?.body)) as { messages: Sent[] };
  sent.push(messages);
  const next = isSummary(messages) ? "ok" : (replies.shift() ?? "ok");
  const reply = typeof next === "function" ? next() : next;
  if (reply === "overloaded") return Response.json({ error: { message: "overloaded_error: Overloaded" } }, { status: 529 });
  if (reply === "too long") return Response.json({ error: { message: "This model's maximum context length is 100000 tokens. However, your messages resulted in 120000 tokens." } }, { status: 400 });
  const chunk = (choices: object[], extra = {}) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model: "m", choices, ...extra })}\n\n`;
  const tool = reply !== "ok";
  const delta = tool ? { role: "assistant", tool_calls: [{ index: 0, id: `call${sent.length}`, type: "function", function: { name: "echo", arguments: "{}" } }] } : { role: "assistant", content: "ok" };
  const used = reply === "nearly full" ? 99_500 : 10;
  return new Response(
    `${chunk([{ index: 0, delta }])}${chunk([{ index: 0, delta: {}, finish_reason: tool ? "tool_calls" : "stop" }])}${chunk([], { usage: { prompt_tokens: used, completion_tokens: 1, total_tokens: used + 1 } })}data: [DONE]\n\n`,
    { headers: { "content-type": "text/event-stream" } },
  );
}) as unknown as typeof fetch;

await import("./testing/in-process-chats");
const { acquireChat, disposeAllChats, disposeHeldChat, setWorkerSpec } = await import("./chat-manager");
const { createSessionFile } = await import("./harness/pi/state");
const { canonicalPath } = await import("./paths");
const { modelInstructionsPath, saveModelInstructions } = await import("./model-instructions");

after(async () => {
  await disposeAllChats();
  dropScratchAgentDir();
});
beforeEach(() => {
  writeFileSync(modelInstructionsPath(), JSON.stringify({ version: 1, models: {} }));
  g.__miLate = undefined;
  sent.length = replies.length = 0;
});

const textOf = (m: Sent) => (typeof m.content === "string" ? m.content : (m.content ?? []).map((b) => b.text ?? "").join("\n"));
const newFile = () => canonicalPath(createSessionFile({ cwd, seed: [] }).path);
const count = (text: string, what: string) => text.split(what).length - 1;

type Chat = Awaited<ReturnType<typeof acquireChat>>;
class Talk {
  chat!: Chat;
  private constructor(readonly path: string, readonly ref: string) {}
  static async on(ref: string, path = newFile()): Promise<Talk> {
    const t = new Talk(path, ref);
    t.chat = await acquireChat(path, true);
    await t.chat.setModelRef(ref);
    return t;
  }
  save = (main: string) => assert.equal(saveModelInstructions({ models: { [this.ref]: { main } } }).status, 200);
  async say(text: string, ...r: typeof replies): Promise<void> {
    replies.push(...r);
    await this.chat.acceptPrompt(text, undefined, "server").turn.catch(() => {});
    await this.idle();
  }
  /** The web queue's wake: a message left in pi's own queue, then agent.continue(). */
  async wake(text: string, ...r: typeof replies): Promise<void> {
    replies.push(...r);
    const before = sent.length;
    piSession(this.chat).agent.steer({ role: "user", content: [{ type: "text", text }], timestamp: Date.now() } as never);
    await this.chat.harness.queue.continue();
    for (let i = 0; i < 2000 && sent.length === before; i++) await new Promise((x) => setTimeout(x, 1));
    await this.idle();
  }
  private async idle(): Promise<void> {
    await piSession(this.chat).waitForIdle();
    for (let i = 0; i < 2000 && this.chat.harness.isRunning(); i++) await new Promise((x) => setTimeout(x, 1));
  }
  async reopen(): Promise<void> {
    await disposeHeldChat(this.path, "test: reopen");
    this.chat = await acquireChat(this.path, true);
  }
}

/** What a request's model reads as the user's instructions: the text the prompt ends with; "" when none stands. */
function standing(messages: Sent[]): string {
  const said = messages.filter((m) => m.role === "system").map(textOf);
  const last = (what: string) => said.reduce<[number, number]>((at, t, i) => (t.includes(what) ? [i, t.lastIndexOf(what)] : at), [-1, -1]);
  const after = (x: [number, number], y: [number, number]) => x[0] > y[0] || (x[0] === y[0] && x[1] > y[1]);
  const text = last("<model_instructions>");
  if (text[0] < 0 || after(last('Removed system prompt section "model_instructions".'), text)) return "";
  assert.match(said[text[0]]!, /<\/model_instructions>(\s*Removed system prompt section "\w+"\.)*\s*$/, "the text ends what is said there");
  assert.ok(after(text, last("<late>")), "no other section comes after it");
  return /TEXT-[\w-]+/.exec(said[text[0]]!.slice(text[1]))?.[0] ?? "?";
}
/** Where request `i` first differs from the one before it: that one's length when it only goes on. */
function repeats(all: Sent[][], i: number): number {
  const before = all[i - 1] ?? [];
  const at = before.findIndex((m, k) => JSON.stringify(m) !== JSON.stringify(all[i]![k]));
  return at < 0 ? before.length : at;
}
/** Whether request `i` sends again, changed, anything the one before it sent. */
const broke = (all: Sent[][], i: number): boolean => i > 0 && repeats(all, i) < all[i - 1]!.length;

/** Each step of a long chat; `now`: the text it must read, where a step saves one. */
interface Step {
  name: string;
  now?: string;
  run(t: Talk): Promise<void>;
}
const LONG: Step[] = [
  { name: "first", now: "TEXT-ONE", run: (t) => t.say("first", "tool") },
  { name: "second", run: (t) => t.say("second") },
  { name: "a section joins", run: (t) => ((g.__miLate = "LATE"), t.say("a section joins", "tool")) },
  { name: "third", run: (t) => t.say("third", "tool") },
  { name: "fourth", run: (t) => t.say("fourth") },
  { name: "reopened", run: async (t) => (await t.reopen(), t.say("reopened")) },
  { name: "fifth", run: (t) => t.say("fifth") },
  { name: "edited", now: "TEXT-TWO", run: (t) => t.say("edited", "tool") },
  { name: "sixth", run: (t) => t.say("sixth") },
  { name: "edited, then woken", now: "TEXT-THREE", run: (t) => t.wake("edited, then woken") },
  { name: "woken again", run: (t) => t.wake("woken again") },
  { name: "and again", run: (t) => t.wake("and again") },
  { name: "woken with a tool", run: (t) => t.wake("woken with a tool", "tool") },
  { name: "woken after it", run: (t) => t.wake("woken after it") },
  { name: "seventh", run: (t) => t.say("seventh") },
  { name: "eighth", run: (t) => t.say("eighth") },
  { name: "compacted", run: async (t) => (void (await piSession(t.chat).compact()), t.say("compacted", "tool")) },
  { name: "ninth", run: (t) => t.say("ninth") },
  { name: "reopened after it", run: async (t) => (await t.reopen(), t.say("reopened after it")) },
  { name: "tenth", run: (t) => t.say("tenth") },
  { name: "cleared", now: "", run: (t) => t.say("cleared", "tool") },
  { name: "eleventh", run: (t) => t.say("eleventh") },
  { name: "woken with none", run: (t) => t.wake("woken with none") },
  { name: "woken with none again", run: (t) => t.wake("woken with none again") },
  { name: "twelfth", run: (t) => t.say("twelfth") },
];
/** The long chat, with the texts saved or never: its requests, each with its step's place in LONG. */
async function long(ref: string, texts: boolean): Promise<{ sent: Sent[][]; at: number[] }> {
  writeFileSync(modelInstructionsPath(), JSON.stringify({ version: 1, models: {} }));
  g.__miLate = undefined;
  sent.length = 0;
  const t = await Talk.on(ref);
  const at: number[] = [];
  for (const [i, s] of LONG.entries()) {
    if (texts && s.now !== undefined) t.save(s.now);
    await s.run(t);
    while (at.length < sent.length) at.push(i);
  }
  return { sent: [...sent], at };
}

for (const id of ["mid", "flat"])
  describe(id === "mid" ? "on a model that takes system messages in mid-conversation" : "on a model that takes one prompt", () => {
    const ref = `wire/${id}`;

    const cost = id === "mid" ? "the main prompt never goes again, and the exchange before a wake only in the accepted case" : "an edit sends the whole request again once, prompt and conversation, and nothing else does";
    test(`over a long chat every request reads the text as saved, last and once; ${cost}`, async () => {
      const plain = await long(ref, false);
      const own = await long(ref, true);
      assert.deepEqual(own.at, plain.at, "the control makes the same requests");
      let now = "";
      /** The steps the text costs a re-send at: of the main prompt on, and of the exchange before alone. */
      const whole: string[] = [];
      const exchange: string[] = [];
      for (const [i, messages] of own.sent.entries()) {
        const step = LONG[own.at[i]!]!;
        if (own.at[i] !== own.at[i - 1] && step.now !== undefined) now = step.now;
        if (!isSummary(messages)) {
          assert.equal(standing(messages), now, `${step.name}: request ${i + 1}`);
          if (id === "flat") assert.equal(count(messages.map(textOf).join("\n"), "TEXT-"), now ? 1 : 0, `${step.name}: once`);
        }
        assert.ok(broke(own.sent, i) || !broke(plain.sent, i), `${step.name}: the control says no more often what it said`);
        if (!broke(own.sent, i) || broke(plain.sent, i)) continue;
        const at = repeats(own.sent, i);
        (at === 0 ? whole : exchange).push(step.name);
        if (at > 0) assert.ok(own.sent[i - 1]!.length - at <= 2, `${step.name}: the text and the message before it, no more`);
      }
      assert.deepEqual(whole, id === "mid" ? [] : ["edited", "edited, then woken", "cleared"], "the main prompt goes again once at an edit, or never");
      // The wake with a tool is the last: its first request repeats the case, its second has pi's own record.
      assert.deepEqual(exchange, id === "mid" ? ["woken again", "and again", "woken with a tool", "woken with a tool"] : [], "the accepted case");
      assert.ok(plain.sent.every((m) => !m.some((x) => textOf(x).includes("model_instructions"))), "nothing saved: the text's name is never said");
      const joined = LONG.findIndex((s) => s.name === "a section joins");
      for (const [i, m] of own.sent.entries()) if (own.at[i]! < joined) assert.equal(m.length, plain.sent[i]!.length, "before a section joined, no message is added");
    });

    test("in a row of wakes after an edit, each sends again the exchange before it at most, never the main prompt, and the user's next message ends it", async () => {
      const t = await Talk.on(ref);
      t.save("TEXT-ONE");
      for (const s of ["one", "two"]) await t.say(s);
      t.save("TEXT-TWO");
      for (const s of ["wake 1", "wake 2", "wake 3"]) await t.wake(s);
      for (const s of ["three", "four", "five"]) await t.say(s, "tool");
      assert.deepEqual(sent.slice(2).map(standing), Array(9).fill("TEXT-TWO"));
      /** How many of the messages it already had each request sends the model again; "all" from the main prompt on. */
      const again = sent.slice(1).map((_, i) => (repeats(sent, i + 1) === 0 ? "all" : sent[i]!.length - repeats(sent, i + 1)));
      // Request 2, the three wakes', and two for each later message. The two messages: the text, and the last wake's own.
      assert.deepEqual(again, id === "mid" ? [0, 0, 2, 2, 2, 0, 0, 0, 0, 0] : [0, "all", 0, 0, 0, 0, 0, 0, 0, 0]);
    });

    test("a run pi goes on with by itself, after a retry or a compaction, keeps the text it began with", async () => {
      const t = await Talk.on(ref);
      t.save("TEXT-BEFORE");
      await t.say("first");
      let edits = 0;
      const edited = (r: Reply) => () => (t.save(`TEXT-LATER${++edits}`), r);
      const cases: Record<string, { replies: typeof replies; requests: number }> = {
        "a retry": { replies: [edited("overloaded"), "tool", "ok"], requests: 3 },
        "a compaction, the request having been too long": { replies: [edited("too long"), "tool", "ok"], requests: 3 },
        "a compaction between two requests of it": { replies: [edited("nearly full"), "ok"], requests: 2 },
      };
      let began = "TEXT-BEFORE";
      for (const [what, c] of Object.entries(cases)) {
        const from = sent.length;
        const asked = `ask: ${what}`;
        await t.say(asked, ...c.replies);
        const run = sent.slice(from).filter((m) => !isSummary(m));
        assert.deepEqual([run.length, sent.slice(from).some(isSummary)], [c.requests, what !== "a retry"], `${what}: the control, pi did go on by itself`);
        for (const m of run) assert.equal(standing(m), began, what);
        began = `TEXT-LATER${edits}`;
        await t.say("next");
        assert.equal(standing(sent.at(-1)!), began, `${what}: the next run has the text saved meanwhile`);
      }
    });

    test("a start that fails before its run begins leaves nothing behind: the next wake takes the text saved since", async () => {
      const t = await Talk.on(ref);
      t.save("TEXT-OLD");
      await t.say("first");
      const session = piSession(t.chat) as unknown as { _normalizePromptImages?: unknown };
      session._normalizePromptImages = () => Promise.reject(new Error("the start failed"));
      const before = sent.length;
      await t.say("never sent");
      delete session._normalizePromptImages;
      assert.equal(sent.length, before, "the control: no request was made");
      t.save("TEXT-NEW");
      await t.wake("woken", "tool");
      assert.deepEqual(sent.slice(before).map(standing), ["TEXT-NEW", "TEXT-NEW"]);
    });

    test("with memory on, a turn's requests read the text once and last, and cost what they do with nothing saved", async () => {
      const runs: boolean[][] = [];
      for (const text of [false, true]) {
        g.__miLate = undefined;
        const t = await Talk.on(ref);
        if (text) t.save("TEXT-ONE");
        await t.chat.switchMode({ minorModes: ["memory"] });
        await t.say("first");
        sent.length = 0;
        g.__miLate = "LATE";
        await t.say("a section joins", "tool");
        await t.say("next", "tool");
        assert.equal(sent.length, 4);
        assert.ok(sent.every((m) => m.some((x) => textOf(x).includes("# Memory"))), "the control: the requests are memory's");
        if (text) for (const m of sent) assert.equal(standing(m), "TEXT-ONE");
        runs.push(sent.map((_, i) => broke(sent, i)));
      }
      assert.deepEqual(runs[1], runs[0]);
    });

    test("a worker forked from the chat is told its own text alone: the chat's own, moved or not, is taken back before the task", async () => {
      const parent = await Talk.on(ref);
      parent.save("TEXT-OF-THE-CHAT");
      await parent.say("first");
      g.__miLate = "LATE";
      await parent.say("a section joins");
      await disposeHeldChat(parent.path, "test");
      g.__miLate = undefined;
      for (const own of ["TEXT-OF-THE-WORKER", undefined]) {
        const path = newFile();
        writeFileSync(path, `${readFileSync(path, "utf8").split("\n")[0]}\n${readFileSync(parent.path, "utf8").split("\n").slice(1).join("\n")}`);
        const spec: WorkerSpec = {
          kind: "worker", parent: { sessionId: "p", path: "/p.jsonl", workerId: "ag_01" }, cwd, model: ref, thinking: null, builtins: null, extensions: [join(agentDir, "extensions", "late.ts")],
          flags: {}, appendSystemPrompt: "GIVEN", env: {}, agentDir: null, lowered: true, ...(own ? { modelInstructions: own } : {}),
        };
        setWorkerSpec(path, spec);
        const from = sent.length;
        const w = await Talk.on(ref, path);
        await w.say("the task", "tool");
        const run = sent.slice(from);
        assert.equal(run.length, 2);
        for (const m of run) {
          assert.equal(standing(m), own ?? "", "what stands");
          const task = m.findIndex((x) => x.role === "user" && textOf(x).includes("the task"));
          const said = m.slice(0, task);
          const last = (what: string) => said.map((x) => x.role === "system" && textOf(x).includes(what)).lastIndexOf(true);
          if (id === "flat") assert.equal(last("TEXT-OF-THE-CHAT"), -1, "never said");
          else assert.ok(last("TEXT-OF-THE-CHAT") >= 0 && Math.max(last('Removed system prompt section "model_instructions"'), last("TEXT-OF-THE-WORKER")) > last("TEXT-OF-THE-CHAT"), "taken back after its last copy, before the task");
        }
      }
    });
  });
