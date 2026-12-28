// Run: pnpm test:int server/model-instructions-cli.integration.test.ts. Instructions per model where another program holds
// the conversation: a Claude Code chat and an Antigravity one, real pi and Sova's real bridges in this process, the
// stand-in `claude` and `agy` (first on every test's PATH) recording what they are sent.
//
// Claude Code takes one system prompt per process, so a changed one costs a new process; Antigravity is told a changed
// one in the next message. Each is told against the same chat with nothing saved.
import { dropScratchAgentDir, scratchAgentDir as agentDir } from "./testing/scratch-agent-dir"; // first: before any product module
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { piSession } from "./harness/pi/testing/handle";
import { UNIT_OUTLINE_SETTINGS } from "./testing/agent-dir";

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
const cwd = join(agentDir, "cwd");
const login = join(agentDir, "claude");
for (const d of [cwd, login, join(agentDir, "sessions", "live"), join(agentDir, "sova")]) mkdirSync(d, { recursive: true });
writeFileSync(join(cwd, "note.txt"), "a note\n");
writeFileSync(join(login, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "fake", refreshToken: "fake", expiresAt: Date.now() + 8 * 3600_000 } }));
process.env.CLAUDE_CONFIG_DIR = login;
const claudeRecord = (process.env.FAKE_CLAUDE_RECORD = join(agentDir, "claude.jsonl"));
const agyRecord = (process.env.FAKE_AGY_RECORD = join(agentDir, "agy.jsonl"));
// The relay's socket folder: a sandboxed run inherits an XDG_RUNTIME_DIR it can't see.
if (process.env.XDG_RUNTIME_DIR && !existsSync(process.env.XDG_RUNTIME_DIR)) process.env.XDG_RUNTIME_DIR = mkdtempSync(join(tmpdir(), "xdg-"));
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ retry: { enabled: false }, compaction: { keepRecentTokens: 8 } }));
writeFileSync(join(agentDir, "sova", "settings.json"), JSON.stringify({ version: 1, experimental: { antigravity: true } }));
writeFileSync(join(agentDir, "sova", "antigravity-models.json"), JSON.stringify({ models: [{ id: "gemini-4-neon", name: "Gemini 4 Neon", efforts: ["low", "medium", "high"] }], contextWindow: 1048576, at: Date.now() }));
// This tree's extensions, each linked on its own, and one more here: a prompt section that joins when it is told to.
const extensions = join(agentDir, "extensions");
const tree = resolve(import.meta.dirname, "..", "pi-config", "extensions");
mkdirSync(extensions);
for (const name of readdirSync(tree)) symlinkSync(join(tree, name), join(extensions, name));
writeFileSync(
  join(extensions, "late.ts"),
  `export default function (pi) {
  globalThis.__miPi = pi;
  const tool = (name, run) => ({ name, label: name, description: name, promptSnippet: name + " it", parameters: { type: "object", properties: {} }, execute: async () => (run(), { content: [{ type: "text", text: "ok" }], details: {} }) });
  pi.registerTool(tool("grow", () => { globalThis.__miGrow?.(); pi.registerTool(tool("grown", () => {})); }));
  pi.on("before_agent_start", (e) => { if (globalThis.__miLate) e.systemPromptOptions.sections.late = globalThis.__miLate; });
}
`,
);
writeFileSync(join(agentDir, "topic-outline.json"), JSON.stringify(UNIT_OUTLINE_SETTINGS));
const g = globalThis as unknown as { __miLate?: string; __miGrow?: () => void; __miPi: { sendMessage(m: object, o: object): void } };

await import("./testing/in-process-chats");
const { acquireChat, disposeAllChats, disposeHeldChat, setWorkerSpec, warmChatRuntime } = await import("./chat-manager");
const { disposeAllAgyBridges } = await import("./antigravity/bridge");
const { fakeAgyEvents } = await import("./antigravity/fake-agy.test.helper");
const { createSessionFile } = await import("./harness/pi/state");
const { canonicalPath } = await import("./paths");
const { saveModelInstructions } = await import("./model-instructions");
await warmChatRuntime();
after(async () => {
  await disposeAllChats();
  await disposeAllAgyBridges();
  dropScratchAgentDir();
});

/** One message the program was sent, the instructions it held then, and whether they were told it anew for it. */
interface Turn {
  said: string;
  system: string;
  anew: boolean;
}
const PROGRAMS: Record<string, { ref: string; turns: () => Turn[] }> = {
  "Claude Code": {
    ref: "claude-code-cli/claude-opus-5-6",
    turns: () => {
      const lines = existsSync(claudeRecord) ? readFileSync(claudeRecord, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { pid: number; initialize?: { systemPrompt?: string[] }; frame?: { message?: unknown } }) : [];
      const told = new Set<number>();
      return lines.filter((l) => l.frame).map((l) => {
        const anew = !told.has(l.pid);
        told.add(l.pid);
        return { said: JSON.stringify(l.frame), system: (lines.find((x) => x.pid === l.pid && x.initialize)?.initialize?.systemPrompt ?? []).join("\n\n"), anew };
      });
    },
  },
  Antigravity: {
    ref: "antigravity-cli/gemini-4-neon",
    turns: () => {
      const now = new Map<string, string>();
      const turns: Turn[] = [];
      let started = "";
      for (const e of fakeAgyEvents(agyRecord)) {
        if (e.kind !== "request") continue;
        if (e.method === "session/new") started = JSON.stringify(e.params);
        if (e.method !== "session/prompt") continue;
        const { sessionId, prompt } = e.params as { sessionId: string; prompt: { text?: string }[] };
        const said = prompt.map((b) => b.text ?? "").join("\n");
        const update = /<sova-instructions-update>[^]*<\/sova-instructions-update>/.exec(said)?.[0];
        const first = !now.has(sessionId);
        if (update) now.set(sessionId, update);
        else if (first) now.set(sessionId, started);
        turns.push({ said, system: now.get(sessionId)!, anew: first || !!update });
      }
      return turns;
    },
  },
};

interface Step {
  name: string;
  now?: string;
  wake?: true;
  tool?: true;
  before?: (reopen: () => Promise<void>) => unknown;
}
const STEPS: Step[] = [
  { name: "first", now: "TEXT-ONE" },
  { name: "second" },
  { name: "a section joins", before: () => (g.__miLate = "LATE") },
  { name: "third" },
  { name: "reopened", before: (reopen) => reopen() },
  { name: "fourth" },
  { name: "edited", now: "TEXT-TWO" },
  { name: "fifth" },
  { name: "edited, then woken", now: "TEXT-THREE", wake: true },
  { name: "woken again", wake: true },
  { name: "sixth" },
  { name: "seventh" },
  { name: "cleared", now: "" },
  { name: "eighth" },
  { name: "woken with none", wake: true },
  // Last: the stand-ins run a tool request again when they find it in a history replayed to them.
  { name: "edited, with a tool", now: "TEXT-FOUR", tool: true },
];

for (const [who, { ref, turns }] of Object.entries(PROGRAMS))
  test(`${who}: every message of a long chat is answered under the text as saved, last and once; an edit has it told anew once, and nothing else does`, async () => {
    /** Each step's messages: one, or more where the program had to be started again in the middle of it. */
    const run = async (texts: boolean): Promise<Turn[][]> => {
      g.__miLate = undefined;
      saveModelInstructions({ models: { [ref]: { main: "" } } });
      const path = canonicalPath(createSessionFile({ cwd, seed: [] }).path);
      const steps: Turn[][] = [];
      let chat = await acquireChat(path, true);
      const reopen = async () => {
        await disposeHeldChat(path, "test: reopen");
        await disposeAllAgyBridges();
        chat = await acquireChat(path, true);
      };
      for (const s of STEPS) {
        if (texts && s.now !== undefined) assert.equal(saveModelInstructions({ models: { [ref]: { main: s.now } } }).status, 200);
        await s.before?.(reopen);
        if (chat.harness.model()?.ref !== ref) await chat.setModelRef(ref);
        const text = `ask: ${s.name}.${s.tool ? ` [fake-tool read ${JSON.stringify({ path: join(cwd, "note.txt") })}]` : ""}`;
        const before = turns().length;
        if (s.wake) {
          piSession(chat).agent.steer({ role: "user", content: [{ type: "text", text }], timestamp: Date.now() } as never);
          await chat.harness.queue.continue();
          for (let i = 0; i < 2000 && turns().length === before; i++) await new Promise((r) => setTimeout(r, 5));
        } else await chat.acceptPrompt(text, undefined, "server").turn;
        await piSession(chat).waitForIdle();
        for (let i = 0; i < 2000 && chat.harness.isRunning(); i++) await new Promise((r) => setTimeout(r, 5));
        steps.push(turns().slice(before));
      }
      return steps;
    };
    const plain = await run(false);
    const own = await run(true);
    let now = "";
    const anew: string[] = [];
    for (const [i, s] of STEPS.entries()) {
      if (s.now !== undefined) now = s.now;
      assert.equal(own[i]!.length, plain[i]!.length, `${s.name}: as many messages as the control`);
      assert.ok(own[i]![0]!.said.includes(`ask: ${s.name}.`), `the control: ${s.name}`);
      for (const [k, t] of own[i]!.entries()) {
        const control = plain[i]![k]!;
        assert.deepEqual(t.system.match(/TEXT-\w+/g) ?? [], now ? [now] : [], s.name);
        if (now) assert.ok(t.system.lastIndexOf("model_instructions") > t.system.lastIndexOf("late>"), `${s.name}: after the section that joined later`);
        else assert.ok(!t.system.includes("model_instructions"), `${s.name}: nothing of it is left`);
        assert.ok(!control.system.includes("model_instructions"), "nothing saved: never said");
        assert.ok(t.anew || !control.anew, `${s.name}: the control is told no more often`);
        if (t.anew && !control.anew) anew.push(s.name);
      }
    }
    assert.ok(own.flat().some((t) => t.system.includes("LATE")), "the control: the section did join");
    assert.deepEqual(anew, ["edited", "edited, then woken", "cleared", "edited, with a tool"]);
  });

for (const [who, { ref, turns }] of Object.entries(PROGRAMS))
  test(`${who}: a run in which a tool joins and another text is saved keeps the one it began with, whether the user or a worker's report started it; the next run has the new one`, async () => {
    g.__miLate = undefined;
    const save = (main: string) => assert.equal(saveModelInstructions({ models: { [ref]: { main } } }).status, 200);
    save("TEXT-ONE");
    const chat = await acquireChat(canonicalPath(createSessionFile({ cwd, seed: [] }).path), true);
    await chat.setModelRef(ref);
    const idle = async (n: number) => {
      for (let i = 0; i < 2000 && (turns().length < n || chat.harness.isRunning()); i++) await new Promise((r) => setTimeout(r, 5));
      await piSession(chat).waitForIdle();
    };
    const starts: Record<string, (text: string) => unknown> = {
      "the user": (text) => chat.acceptPrompt(text, undefined, "server").turn,
      "a worker's report": (text) => g.__miPi.sendMessage({ customType: "subagent-complete", content: text, display: false }, { triggerTurn: true }),
    };
    let n = 0;
    for (const [by, start] of Object.entries(starts)) {
      const from = turns().length;
      const tools = [...chat.harness.activeTools()];
      const [began, later] = [`TEXT-BEGAN${++n}`, `TEXT-LATER${n}`];
      save(began);
      let grew = false;
      g.__miGrow = () => ((grew = true), save(later));
      await start(`by ${by} [fake-tool grow {}]`);
      await idle(from + 1);
      assert.ok(grew && !tools.includes("grown") === (n === 1) && chat.harness.activeTools().includes("grown"), "the control: a tool joined in the middle of the first");
      const run = turns().slice(from);
      for (const t of run) assert.deepEqual(t.system.match(/TEXT-\w+/g), [began], by);
      // The whole prompt too, in each message of the run: byte for byte, but for pi's own lists of the tools.
      const steady = (t: Turn) => t.system.replace(/<(tools|rules)>\n[^]*?\n<\/\1>\n\n/g, "");
      for (const t of run) assert.equal(steady(t), steady(run[0]!), `${by}: the same prompt`);
      // Claude Code is started again for the tool that joined; Antigravity is told of it apart from its instructions.
      if (n === 1) assert.deepEqual(run.map((t) => t.system.includes("- grown: grown it")), who === "Claude Code" ? [false, true] : [false], "the control: what the joining tool changed");
      g.__miGrow = undefined;
      const next = turns().length;
      await start(`next, by ${by}`);
      await idle(next + 1);
      assert.deepEqual(turns().at(-1)!.system.match(/TEXT-\w+/g), [later], `after ${by}'s`);
    }
  });

for (const [who, { ref, turns }] of Object.entries(PROGRAMS))
  test(`${who}: a worker forked from the chat ${who === "Antigravity" ? "is refused before anything is sent" : "is told its own text alone, never the chat's; with none saved, neither"}`, async () => {
    g.__miLate = undefined;
    assert.equal(saveModelInstructions({ models: { [ref]: { main: "TEXT-OF-THE-CHAT" } } }).status, 200);
    const parent = canonicalPath(createSessionFile({ cwd, seed: [] }).path);
    const chat = await acquireChat(parent, true);
    await chat.setModelRef(ref);
    await chat.acceptPrompt("first", undefined, "server").turn;
    g.__miLate = "LATE";
    await chat.acceptPrompt("second", undefined, "server").turn;
    assert.ok(turns().at(-1)!.system.includes("TEXT-OF-THE-CHAT"), "the control: the chat has its own");
    await disposeHeldChat(parent, "test");
    g.__miLate = undefined;
    for (const own of ["TEXT-OF-THE-WORKER", undefined]) {
      const path = canonicalPath(createSessionFile({ cwd, seed: [] }).path);
      writeFileSync(path, `${readFileSync(path, "utf8").split("\n")[0]}\n${readFileSync(parent, "utf8").split("\n").slice(1).join("\n")}`);
      setWorkerSpec(path, {
        kind: "worker", parent: { sessionId: "p", path: "/p.jsonl", workerId: "ag_01" }, cwd, model: ref, thinking: null, builtins: null, extensions: ref.startsWith("claude") ? [join(extensions, "claude-code", "index.ts")] : [],
        flags: ref.startsWith("claude") ? { "claude-code-provider": true, "claude-code-model": ref.split("/")[1]! } : {}, appendSystemPrompt: "GIVEN", env: {}, agentDir: null, lowered: true, ...(own ? { modelInstructions: own } : {}),
      });
      const from = turns().length;
      const worker = await acquireChat(path, true);
      await worker.acceptPrompt("the task", undefined, "server").turn;
      const told = turns().slice(from);
      if (who === "Antigravity") {
        // It can't go on from a conversation another chat had with it, so no such worker is ever told anything.
        assert.deepEqual(told, []);
        assert.match(readFileSync(path, "utf8").trim().split("\n").at(-1)!, /Antigravity can't take over a conversation in this version/);
        continue;
      }
      assert.ok(told.length === 1 && told[0]!.system.includes("GIVEN"), "the control: the worker's one message, with its own instructions");
      assert.deepEqual((told[0]!.system + told[0]!.said).match(/TEXT-[\w-]+/g) ?? [], own ? [own] : []);
    }
  });

// An Antigravity chat is never compacted: /compact is refused (antigravity/chat.integration.test.ts), and so is the
// summary any other compaction would ask its model for, a request with no tools (antigravity/bridge.ts, REFUSE.oneShot).
test("Claude Code: the request after a compaction reads the text once and last, and starts the CLI again no more often than with nothing saved", async () => {
  const { ref, turns } = PROGRAMS["Claude Code"]!;
  const run = async (text: string) => {
    g.__miLate = undefined;
    assert.equal(saveModelInstructions({ models: { [ref]: { main: text } } }).status, 200);
    const chat = await acquireChat(canonicalPath(createSessionFile({ cwd, seed: [] }).path), true);
    await chat.setModelRef(ref);
    const say = (t: string) => chat.acceptPrompt(t, undefined, "server").turn;
    await say("a message of some length, ".repeat(20));
    g.__miLate = "LATE";
    await say("a section joins");
    const done = await chat.harness.compact(undefined, { guard: () => {}, refusal: () => ({ reason: "busy" }), allowed: () => {}, queued: () => false, beforeWrite: () => {} } as never);
    assert.ok(done.ok, JSON.stringify(done));
    const after = turns().length;
    await say("next");
    await say("and next");
    return turns().slice(after);
  };
  const plain = await run("");
  const own = await run("TEXT-ONE");
  assert.deepEqual(own.map((t) => t.anew), plain.map((t) => t.anew));
  for (const t of own) {
    assert.deepEqual(t.system.match(/TEXT-\w+/g), ["TEXT-ONE"]);
    assert.match(t.system, /<\/model_instructions>\s*$/);
  }
});
