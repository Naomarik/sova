// What Sova tells a main chat names the tools that chat has: under the Slim tools fold form the 13 agent_* and
// team_* tools are agent_ops / team_ops, so no message may name one of the 13. The messages are collected, not
// listed one by one: every message the subagents extension sends its chat goes through one wrapper (checked on the
// source), the ones a scenario sends are captured from a fold chat, and the playbook run's start message is built.
// `off` sends exactly today's text.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { registerSubagents } from "../pi-config/extensions/subagents/index.ts";
import { mainChatMessage } from "../pi-config/extensions/subagents/main-chat.ts";
import { AGENT_TOOLS, TEAM_TOOLS } from "../pi-config/extensions/subagents/slim.ts";
import { SLIM_TOOLS_FLAG } from "../pi-config/extensions/mode/slim-tools.ts";
import { namedForChat, runBlock, runMessage } from "./playbook-runs/message";
import type { PlaybookPlan } from "./playbook-runs/plan";

const FOLDED = [...AGENT_TOOLS, ...TEAM_TOOLS];
const FOLDED_RE = new RegExp(`\\b(?:${FOLDED.join("|")})\\b`, "g");
const named = (text: string) => [...new Set(text.match(FOLDED_RE) ?? [])];
const SUBAGENTS = fileURLToPath(new URL("../pi-config/extensions/subagents/", import.meta.url));
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The extension on a fake pi whose slim-tools flag reads `flag`, every handler kept, every sent message captured. */
function load(flag: string | undefined) {
  const agentDir = mkdtempSync(join(tmpdir(), "slim-messages-"));
  const tools = new Map<string, any>();
  const commands = new Map<string, any>();
  const handlers = new Map<string, ((event: unknown, ctx: unknown) => unknown)[]>();
  const sent: { customType: string; content: string }[] = [];
  const workers: any[] = [];
  const ctx: any = {
    cwd: ROOT, mode: "tui", hasUI: true, thinkingLevel: "high", isIdle: () => true,
    model: { provider: "test", id: "model" },
    sessionManager: { getEntries: () => [], getSessionFile: () => undefined },
    modelRegistry: { find: (p: string, m: string) => (p === "test" && m === "model" ? { provider: p, id: m } : undefined) },
    ui: { setStatus() {}, notify() {} },
  };
  registerSubagents({
    events: { on: () => () => {}, emit() {} },
    registerTool: (t: any) => tools.set(t.name, t),
    on: (event: string, h: any) => handlers.set(event, [...(handlers.get(event) ?? []), h]),
    registerCommand: (name: string, c: any) => commands.set(name, c),
    registerShortcut() {}, registerFlag() {},
    getFlag: (name: string) => (name === SLIM_TOOLS_FLAG ? flag : undefined),
    appendEntry() {},
    getAgentDir: () => agentDir,
    getActiveTools: () => ["read", "bash"],
    sendMessage: (m: any) => sent.push(m),
    sendUserMessage() {},
  } as any, (options: any, on: any) => {
    const worker: any = {
      ...options, wake: options.wake ?? true, extensions: [], status: "running", transcript: [], output: "",
      usage: { input: 0, output: 0, turns: 0 }, steerCount: 0,
      isFinished() { return ["killed", "done", "error"].includes(this.status); },
      isSettled() { return this.isFinished() || this.status === "waiting"; },
      finalOutput() { return this.output; },
      async steer() { return { ok: true }; },
      async kill() { this.status = "killed"; },
      async dispose() { this.status = "killed"; },
      settle() { this.status = "waiting"; on.onSettled(this); },
    };
    workers.push(worker);
    return worker;
  }, { agentDir, policyFile: join(agentDir, "absent-policy.json") });
  const fire = async (event: string) => { for (const h of handlers.get(event) ?? []) await h({}, ctx); };
  return {
    sent, workers,
    /** A scenario that makes the extension speak to its chat: /team's planning message and a long worker's wake. */
    async run() {
      await fire("session_start");
      await commands.get("team").handler("ship the release", ctx);
      await tools.get("agent_spawn").execute("t1", { prompt: "write the report" }, undefined, () => {}, ctx);
      const w = workers.at(-1);
      w.output = `${"A long report. ".repeat(400)}\nThe end.`;
      w.settle();
      await new Promise((r) => setTimeout(r, 20));
    },
    async done() {
      await fire("session_shutdown").catch(() => {});
      rmSync(agentDir, { recursive: true, force: true });
    },
  };
}

test("every message the subagents extension sends its chat goes through mainChatMessage", () => {
  for (const file of readdirSync(SUBAGENTS).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))) {
    const sends = readFileSync(join(SUBAGENTS, file), "utf8").match(/\bpi\.sendMessage\(/g)?.length ?? 0;
    if (file === "index.ts") {
      assert.equal(sends, 1, "index.ts calls pi.sendMessage once, in its chat wrapper; every other send uses the wrapper");
      assert.match(readFileSync(join(SUBAGENTS, file), "utf8"), /=> pi\.sendMessage\(mainChatMessage\(slim, message\), options\)/);
    } else assert.equal(sends, 0, `${file} sends nothing to the chat directly`);
  }
});

test("fold: no message Sova sends a main chat names one of the 13 folded tools; off sends today's names", async () => {
  assert.equal(FOLDED.length, 13);
  const fold = load("fold");
  const off = load(undefined);
  try {
    await fold.run();
    await off.run();
    const kinds = (h: typeof fold) => h.sent.map((m) => m.customType);
    assert.deepEqual(kinds(fold), ["team-plan", "subagent-complete"], "the scenario's messages, both captured");
    assert.deepEqual(kinds(off), kinds(fold));
    for (const m of fold.sent) assert.deepEqual(named(m.content), [], `${m.customType}: ${m.content}`);
    assert.ok(fold.sent.every((m) => /\b(?:agent|team)_ops \w/.test(m.content)), "the folded names are there instead");
    for (const m of off.sent) assert.ok(named(m.content).length > 0, `off keeps today's names: ${m.customType}`);
    // The wrapper itself, over every one of the 13, string or parts content; off returns the very same message.
    const every = { customType: "x", display: true, content: FOLDED.map((n) => `use ${n} now`).join("\n") };
    assert.deepEqual(named(mainChatMessage("fold", every).content), []);
    assert.deepEqual(named(mainChatMessage("fold", { content: [{ type: "text", text: every.content }] }).content[0]!.text!), []);
    for (const slim of ["off", "bare", "rules"] as const) assert.equal(mainChatMessage(slim as any, every), every);
  } finally {
    await fold.done();
    await off.done();
  }
});

test("fold: a playbook run's start message names team_ops create; any other chat gets today's text", () => {
  const plan = {
    runId: "run_1", revision: 1, playbook: { id: "pb", title: "Playbook" }, choices: [], text: "", members: [],
    teams: [{ id: "t1", label: "Builders", goal: "Build it", steps: ["s1"], members: [] }],
    steps: [{ id: "s1", label: "Build", teams: ["t1"], asks: [] }], commands: [], run: { chat: "current", worktree: "none" },
  } as unknown as PlaybookPlan;
  const text = runMessage(plan, "<playbook/>", runBlock(plan, "/tmp/run", { contents: [], sovaScript: "sova" }));
  assert.ok(named(text).includes("team_create"), "the message names a folded tool today");
  assert.deepEqual(named(namedForChat(text, ["read", "agent_ops", "team_ops"])), []);
  assert.ok(namedForChat(text, ["read", "agent_ops", "team_ops"]).includes("team_ops create"));
  assert.equal(namedForChat(text, ["read", "team_create", "agent_spawn"]), text);
  assert.equal(namedForChat(text, undefined), text);
});
