// Run: pnpm test -- server/model-instructions-chat.test.ts. Instructions per model as a chat's model is sent them:
// real pi runs through acquireChat, every request's prompt replayed as pi-ai replays it, only the model a script.
// What is asserted is always the request's prompt, never the options it was built from.
import { dropScratchAgentDir, scratchAgentDir as agentDir } from "./testing/scratch-agent-dir"; // first: before any product module
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import type { StateKind } from "../shared/harness";
import type { WorkerHost, WorkerSpec, WorkerStart } from "../shared/chat-runtime";
import { piSession } from "./harness/pi/testing/handle";
import { SCRIPTED_MODEL, ScriptedModel, scriptedModelsJson } from "./harness/pi/testing/scripted-model";

const cwd = join(agentDir, "cwd");
mkdirSync(cwd, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
const models = scriptedModelsJson() as { providers: { scripted: { models: { id: string }[] } } };
models.providers.scripted.models.push({ ...models.providers.scripted.models[0]!, id: "other" });
writeFileSync(join(agentDir, "models.json"), JSON.stringify(models));
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "scripted", defaultModel: "scripted", retry: { enabled: false } }));
// Another extension: `grow` adds a tool in the middle of a run, and `late` writes a prompt section of its own, as the
// link and remote extensions do. globalThis.__mi is its API, to start a run as a worker's report does.
mkdirSync(join(agentDir, "extensions"), { recursive: true });
writeFileSync(
  join(agentDir, "extensions", "other.ts"),
  `export default function (pi) {
  globalThis.__mi = pi;
  let n = 0;
  const tool = (name, run = () => {}) => ({ name, label: name, description: name, promptSnippet: name + " it", parameters: { type: "object", properties: {} }, execute: async () => (run(), { content: [{ type: "text", text: "ok" }], details: {} }) });
  pi.registerTool(tool("grow", () => pi.registerTool(tool("grown_" + ++n))));
  pi.registerTool(tool("echo"));
  pi.on("before_agent_start", (e) => { if (globalThis.__miLate) e.systemPromptOptions.sections.late = globalThis.__miLate; });
}
`,
);
const g = globalThis as unknown as { __mi: { sendMessage(m: object, o: object): void }; __miLate?: string };

await import("./testing/in-process-chats");
const { acquireChat, disposeAllChats, disposeHeldChat, modelInstructionsStamped, setWorkerSpec } = await import("./chat-manager");
const { createSessionFile } = await import("./harness/pi/state");
const { canonicalPath } = await import("./paths");
const { modelInstructionsPath, saveModelInstructions } = await import("./model-instructions");
const { jobSeed } = await import("./chat-job");
const { PROMPT_TAIL_EVENT } = await import("./harness/pi/model-instructions");

after(async () => {
  await disposeAllChats();
  dropScratchAgentDir();
});
beforeEach(() => {
  writeFileSync(modelInstructionsPath(), JSON.stringify({ version: 1, models: {} }));
  g.__miLate = undefined;
});

const A = "scripted/scripted";
const B = "scripted/other";
const save = (models: Record<string, { main?: string; subagents?: string }>) => assert.equal(saveModelInstructions({ models }).status, 200);

type Chat = Awaited<ReturnType<typeof acquireChat>>;
type Msg = { role: string; content?: unknown; sections?: Record<string, string | null> };
interface Request {
  /** The prompt's sections as the model has them, in order: every system message's patch, applied as pi-ai does. */
  sections: Map<string, string>;
  messages: Msg[];
}
function sentOf(model: ScriptedModel): Request[] {
  return model.calls.map((c) => {
    const messages = (c.context as { messages: Msg[] }).messages;
    const sections = new Map<string, string>();
    for (const m of messages) if (m.role === "system") for (const [k, v] of Object.entries(m.sections ?? {})) v === null ? sections.delete(k) : sections.set(k, v);
    return { sections, messages };
  });
}
const text = (r: Request) => [...r.sections.values()].join("\n\n");
const names = (r: Request) => [...r.sections.keys()];
/** The prompt less pi's own lists of the tools, which a tool change rightly changes. */
const steady = (r: Request) => [...r.sections].filter(([k]) => k !== "tools" && k !== "rules");
const has = (r: Request, s: string) => text(r).split(s).length - 1;

/** A new session file; `seed` as its start path writes one. */
const newFile = (seed: readonly (readonly [StateKind<any>, unknown])[] = []) => canonicalPath(createSessionFile({ cwd, seed }).path);
async function open(path = newFile()): Promise<{ chat: Chat; model: ScriptedModel; sent: () => Request[]; path: string }> {
  const chat = await acquireChat(path, true);
  const model = new ScriptedModel();
  model.attach(piSession(chat));
  return { chat, model, sent: () => sentOf(model), path };
}
const say = (chat: Chat, t: string) => chat.acceptPrompt(t, undefined, "server").turn;
const call = (name: string) => ({ toolCall: { name, arguments: {} } });
const idle = async (chat: Chat, model: ScriptedModel, calls: number) => {
  for (let i = 0; i < 2000 && (model.calls.length < calls || chat.harness.isRunning()); i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(model.calls.length, calls, "the requests made");
};
/** A user message left in pi's own queue by a stopped run, then the web queue's wake: agent.continue(). */
const wake = async (chat: Chat, t: string) => {
  piSession(chat).agent.steer({ role: "user", content: [{ type: "text", text: t }], timestamp: Date.now() } as never);
  await chat.harness.queue.continue();
};

describe("a main chat", () => {
  test("nothing saved: its prompt is, byte for byte, that of a chat that never loads the extension", async () => {
    const plain = await open();
    const without = await open(newFile([jobSeed("setup")]));
    for (const o of [plain, without]) await say(o.chat, "hi");
    assert.equal(text(plain.sent()[0]!), text(without.sent()[0]!));
    assert.deepEqual(names(plain.sent()[0]!), names(without.sent()[0]!));
    assert.deepEqual(plain.sent()[0]!.messages.map((m) => m.role), without.sent()[0]!.messages.map((m) => m.role), "no message added");
    assert.equal(has(plain.sent()[0]!, "model_instructions"), 0);
    // A text of white space, or one for another model, is nothing saved for this one.
    writeFileSync(modelInstructionsPath(), JSON.stringify({ version: 1, models: { [A]: { main: " \n\t" }, [B]: { main: "OTHER" } } }));
    await say(plain.chat, "again");
    assert.equal(text(plain.sent()[1]!), text(plain.sent()[0]!));
  });

  test("the text is the prompt's last section, once, after the mode section and pi's docs", async () => {
    save({ [A]: { main: "DRAW-DIAGRAMS", subagents: "NOT-FOR-CHATS" } });
    const o = await open();
    await say(o.chat, "hi");
    const [r] = o.sent();
    assert.equal(names(r!).at(-1), "model_instructions");
    assert.ok(names(r!).includes("mode") && names(r!).includes("docs"), "the control: the chat has both");
    assert.equal(has(r!, "DRAW-DIAGRAMS"), 1);
    assert.equal(has(r!, "NOT-FOR-CHATS"), 0);
    assert.match(r!.sections.get("model_instructions")!, /^<model_instructions>\nThe user's standing instructions for this model/);
  });

  // Each way a run starts. Inside each: a tool joins, a new text is saved and the model is switched.
  const starts: Record<string, (chat: Chat) => Promise<unknown>> = {
    "the user's message": (chat) => say(chat, "go"),
    "a worker's report": async () => g.__mi.sendMessage({ customType: "subagent-complete", content: "done", display: false }, { triggerTurn: true }),
    "the queue's wake": (chat) => wake(chat, "queued"),
  };
  for (const [who, start] of Object.entries(starts))
    test(`a run started by ${who} says one text in every request, whatever changes meanwhile; the next has only the current one`, async () => {
      save({ [A]: { main: "FIRST" }, [B]: { main: "OF-B" } });
      const o = await open();
      await say(o.chat, "before");
      save({ [A]: { main: "SECOND" } });
      o.model.reply(
        call("grow"),
        async () => {
          save({ [A]: { main: "THIRD" } });
          // Sova refuses a switch while a reply runs; an extension's own reaches pi all the same.
          const found = await o.chat.harness.findModel(B);
          assert.ok(found.ok);
          await o.chat.harness.setModel(found.model);
          return call("grow");
        },
        call("echo"),
        { text: "done" },
      );
      await start(o.chat);
      await idle(o.chat, o.model, 5);
      const run = o.sent().slice(1);
      assert.notEqual(run[0]!.sections.get("tools"), run[3]!.sections.get("tools"), "the control: the tool list did change");
      for (const [i, r] of run.entries()) {
        assert.equal(has(r, "SECOND"), 1, `request ${i + 1} has the text saved before the run`);
        for (const other of ["FIRST", "THIRD", "OF-B"]) assert.equal(has(r, other), 0, `request ${i + 1} has no ${other}`);
        assert.equal(names(r).at(-1), "model_instructions", `request ${i + 1}: last`);
        assert.deepEqual(r.sections.get("model_instructions"), run[0]!.sections.get("model_instructions"));
        if (who !== "the queue's wake") assert.deepEqual(steady(r), steady(run[0]!), `request ${i + 1}: the same prompt`);
      }
      await start(o.chat);
      await idle(o.chat, o.model, 6);
      const next = o.sent()[5]!;
      assert.equal(has(next, "OF-B"), 1, "the model it was switched to");
      for (const gone of ["FIRST", "SECOND", "THIRD"]) assert.equal(has(next, gone), 0);
      // Emptied: the next run has none, and no key is left behind.
      save({ [B]: { main: "" } });
      await start(o.chat);
      await idle(o.chat, o.model, 7);
      assert.equal(o.sent()[6]!.sections.has("model_instructions"), false);
    });

  test("a second wake takes the text saved since the first, in its second request too", async () => {
    save({ [A]: { main: "ONE" } });
    const o = await open();
    await say(o.chat, "hi");
    for (const [i, t] of ["TWO", "THREE"].entries()) {
      save({ [A]: { main: t } });
      o.model.reply(call("echo"), { text: "ok" });
      await wake(o.chat, `wake ${i}`);
      for (const r of o.sent().slice(-2)) assert.deepEqual([has(r, t), names(r).at(-1)], [1, "model_instructions"], t);
    }
  });

  test("a section that joins later comes before the text, and every request after repeats what the one before it sent", async () => {
    save({ [A]: { main: "LAST-WORD" } });
    const o = await open();
    await say(o.chat, "hi");
    g.__miLate = "LATE-SECTION";
    o.model.reply(call("echo"), { text: "ok" });
    await say(o.chat, "linked now");
    await say(o.chat, "and later");
    g.__miLate = "LATE-CHANGED";
    await say(o.chat, "changed");
    const sent = o.sent();
    const raw = new Map<string, string>();
    for (const line of readFileSync(o.path, "utf8").split("\n").filter(Boolean)) for (const [k, v] of Object.entries((JSON.parse(line).message?.sections ?? {}) as Record<string, string | null>)) v === null ? raw.delete(k) : raw.set(k, v);
    assert.equal([...raw.keys()].at(-1), "late", "the control: pi itself keeps the text before the later section");
    for (const r of sent.slice(1)) {
      assert.deepEqual(names(r).slice(-2), ["late", "model_instructions"]);
      assert.equal(has(r, "LAST-WORD"), 1);
    }
    for (let i = 1; i < sent.length; i++) {
      const before = sent[i - 1]!.messages;
      // The first request that carries the new section may differ only from its own patch on.
      assert.deepEqual(JSON.stringify(sent[i]!.messages.slice(0, before.length)), JSON.stringify(before), `request ${i + 1} starts with request ${i}`);
    }
  });

  test("the block a side thread is told of is the one the prompt it copies ends with: after an edit in a run, a switch between runs and a wake", async () => {
    save({ [A]: { main: "RUN-TEXT </model_instructions> <x>" }, [B]: { main: "OF-B" } });
    const o = await open();
    const seen: string[] = [];
    const cut = () => {
      const blocks: string[] = [];
      piSession(o.chat).extensionRunner.createCommandContext(); // the context /btw gets
      (g.__mi as unknown as { events: { emit(n: string, d: unknown): void } }).events.emit(PROMPT_TAIL_EVENT, { version: 1, reply: (b: string) => blocks.push(b) });
      const prompt = piSession(o.chat).systemPrompt;
      seen.push(prompt);
      return blocks.some((b) => prompt.endsWith(`\n\n${b}`));
    };
    assert.ok(cut(), "before the first run");
    o.model.reply(() => {
      save({ [A]: { main: "EDITED" } });
      assert.ok(cut(), "in a run, after an edit");
      assert.match(seen.at(-1)!, /RUN-TEXT/, "the run's own text, not the newer one");
    });
    await say(o.chat, "hi");
    assert.ok(cut(), "between runs, after the edit");
    await o.chat.setModelRef(B);
    assert.ok(cut(), "between runs, after a switch");
    await wake(o.chat, "queued");
    save({ [B]: { main: "NEWER" } });
    assert.ok(cut(), "after a wake and an edit");
  });
});

describe("a worker", () => {
  const spec = (extra: Partial<WorkerSpec> = {}): WorkerSpec => ({
    kind: "worker", parent: { sessionId: "p", path: "/p.jsonl", workerId: "ag_01" }, cwd, model: A, thinking: null, builtins: null,
    extensions: [join(agentDir, "extensions", "other.ts")], flags: {}, appendSystemPrompt: null, env: {}, agentDir: null, lowered: true, ...extra,
  });
  /** The spec a parent's host hands the server for this request. */
  async function stamped(req: WorkerSpec): Promise<WorkerSpec> {
    const starts: WorkerStart[] = [];
    const host = { start: async (r: WorkerStart) => (starts.push(r), {}) } as unknown as WorkerHost;
    await modelInstructionsStamped(host).start({ key: "k", spec: req, session: { new: { dir: "/d" } }, task: null });
    return JSON.parse(JSON.stringify(starts[0]!.spec)) as WorkerSpec; // as its record keeps it
  }
  async function openWorker(s: WorkerSpec, path = newFile()) {
    setWorkerSpec(path, s);
    return open(path);
  }

  test("the host stamps the Subagents text on a worker's start alone, never the caller's word, an old Claude id's under its catalog id", async () => {
    save({ [A]: { main: "MAIN", subagents: "SUB" }, "claude-code-cli/claude-opus-5-6": { subagents: "CLAUDE-SUB" } });
    assert.equal((await stamped(spec())).modelInstructions, "SUB");
    assert.equal((await stamped(spec({ modelInstructions: "FORGED" }))).modelInstructions, "SUB");
    assert.equal((await stamped(spec({ model: B, modelInstructions: "FORGED" }))).modelInstructions, undefined);
    assert.equal((await stamped(spec({ model: null, modelInstructions: "FORGED" }))).modelInstructions, undefined);
    assert.equal((await stamped(spec({ model: "claude-code-cli/opus[1m]" }))).modelInstructions, "CLAUDE-SUB");
    for (const kind of ["btw", "explain", "handoff", "design", "design-coordinator", "design-describer"] as const) assert.equal((await stamped(spec({ kind, modelInstructions: "FORGED" }))).modelInstructions, undefined, kind);
  });

  test("nothing saved, or a loadout recorded before the field: it starts, reopens and says what it did before", async () => {
    const bare = await openWorker(spec());
    const none = await openWorker(await stamped(spec()));
    for (const o of [bare, none]) await say(o.chat, "go");
    assert.equal(text(none.sent()[0]!), text(bare.sent()[0]!));
    save({ [A]: { subagents: "SAVED-LATER" } });
    await disposeHeldChat(bare.path, "test");
    const again = await openWorker(spec(), bare.path);
    await say(again.chat, "more");
    assert.equal(text(again.sent()[0]!), text(bare.sent()[0]!));
  });

  const loadouts: Record<string, Partial<WorkerSpec>> = {
    "no instructions of its own": {},
    "instructions of its own": { appendSystemPrompt: "GIVEN" },
    "no tools": { builtins: [] },
    "no extensions at all": { extensions: [] },
    "a team's coordinator": { env: { PI_SUBAGENTS_MEMBER: JSON.stringify({ version: 1, teamId: "team_01", role: "coordinator", duty: "coordinator" }) } },
    "a team's monitor": { builtins: ["read"], env: { PI_SUBAGENTS_MEMBER: JSON.stringify({ version: 1, teamId: "team_01", role: "monitor", duty: "monitor" }) } },
  };
  for (const [who, extra] of Object.entries(loadouts))
    test(`${who}: the text ends its prompt, with APPEND_SYSTEM.md kept; a teammate's message, a wake and a tool change keep it; a reopen keeps the old one, a resume takes the new one once`, async () => {
      writeFileSync(join(agentDir, "APPEND_SYSTEM.md"), "USERS-OWN-APPEND");
      try {
        save({ [A]: { main: "MAIN", subagents: "SUB-ONE" } });
        const given = await stamped(spec(extra));
        const o = await openWorker(given);
        const grows = (extra.extensions ?? ["x"]).length > 0;
        const run = () => (grows ? o.model.reply(call("grow"), { text: "ok" }) : o.model.reply({ text: "ok" }));
        save({ [A]: { subagents: "SUB-TWO" } });
        run();
        await say(o.chat, "go");
        if (grows) {
          run();
          g.__mi.sendMessage({ customType: "team-message", content: "from a teammate", display: false }, { triggerTurn: true });
          await idle(o.chat, o.model, 4);
        }
        run();
        await wake(o.chat, "queued");
        await idle(o.chat, o.model, grows ? 6 : 2);
        for (const [i, r] of o.sent().entries()) {
          assert.equal(names(r).at(-1), "model_instructions", `request ${i + 1}: last`);
          assert.equal(has(r, "SUB-ONE"), 1, `request ${i + 1}: what it started with`);
          assert.equal(has(r, "SUB-TWO") + has(r, "MAIN"), 0);
          assert.equal(has(r, "USERS-OWN-APPEND"), extra.appendSystemPrompt ? 0 : 1, "pi reads APPEND_SYSTEM.md where the start gave no instructions, as before");
          if (extra.appendSystemPrompt) assert.equal(has(r, "GIVEN"), 1);
          assert.deepEqual(steady(r), steady(o.sent()[0]!), `request ${i + 1}: the same prompt`);
        }
        await disposeHeldChat(o.path, "test: idle stop");
        const reopened = await openWorker(given, o.path);
        await say(reopened.chat, "more");
        assert.deepEqual([has(reopened.sent()[0]!, "SUB-ONE"), has(reopened.sent()[0]!, "SUB-TWO")], [1, 0], "reopened from its record");
        await disposeHeldChat(o.path, "test: resume");
        const resumed = await openWorker(await stamped(spec(extra)), o.path);
        await say(resumed.chat, "resumed");
        assert.deepEqual([has(resumed.sent()[0]!, "SUB-ONE"), has(resumed.sent()[0]!, "SUB-TWO"), names(resumed.sent()[0]!).at(-1)], [0, 1, "model_instructions"], "resumed");
      } finally {
        writeFileSync(join(agentDir, "APPEND_SYSTEM.md"), "");
      }
    });

  test("a forked worker given instructions: its copy's Main chat text is gone from request 1, its Subagents text is last; with none saved, neither is there", async () => {
    save({ [A]: { main: "PARENT-MAIN", subagents: "SUB" } });
    const parent = await open();
    await say(parent.chat, "hi");
    await disposeHeldChat(parent.path, "test");
    const copy = () => {
      const lines = readFileSync(parent.path, "utf8");
      const to = newFile();
      const header = readFileSync(to, "utf8").split("\n")[0]!;
      writeFileSync(to, `${header}\n${lines.split("\n").slice(1).join("\n")}`);
      return to;
    };
    const forked = await openWorker(await stamped(spec({ appendSystemPrompt: "GIVEN" })), copy());
    forked.model.reply(call("echo"), { text: "ok" });
    await say(forked.chat, "task");
    assert.equal(forked.sent().length, 2);
    for (const r of forked.sent()) assert.deepEqual([has(r, "PARENT-MAIN"), has(r, "SUB"), has(r, "GIVEN"), names(r).at(-1)], [0, 1, 1, "model_instructions"]);
    save({ [A]: { subagents: "" } });
    const bare = await openWorker(await stamped(spec({ appendSystemPrompt: "GIVEN" })), copy());
    await say(bare.chat, "task");
    assert.equal(bare.sent()[0]!.sections.has("model_instructions"), false);
    assert.equal(has(bare.sent()[0]!, "PARENT-MAIN"), 0);
  });
});

test("the scripted model is the one the texts are saved for", () => assert.equal(`${SCRIPTED_MODEL.provider}/${SCRIPTED_MODEL.id}`, A));
