// R5 layer 2 receiver contract: the subagents extension, in a chat's own process, acting on the
// settings it receives. Receiver under test: `pi-config/extensions/subagents/index.ts`, driven
// in-process through `registerSubagents` with a recording fake pi and a fake worker runner (no
// process, no socket, no model).
// Settings covered:
// - `experimental.team-briefing` + `experimental.briefing-mode` (file team-briefing.json): whether
//   team_create takes role-only members and which briefing instructions its coordinator gets;
// - `experimental.plan-to-workers` (hand-off record: the mode:worker event's `card`): a worker's
//   start prompt carries the plan, a coordinated member gets the holder line instead, off gives
//   today's prompt exactly;
// - `models.providers-off`, `models.models-off`, `models.subagent-providers-off`,
//   `models.subagent-models-off` (file model-policy.json): discovery hides refused models and spawns
//   refuse them, re-read at each use.
import { readFileSync, utimesSync, writeFileSync } from "node:fs";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

const root = mkdtempSync(join(tmpdir(), "sova-receiver-subagents-"));
after(() => rmSync(root, { recursive: true, force: true }));

const { registerSubagents } = await import("../../pi-config/extensions/subagents/index.ts");
const { MODE_WORKER_EVENT } = await import("../../pi-config/extensions/mode/events.ts");
const { workerCardHeldText } = await import("../../pi-config/extensions/mode/align.ts");
const { writeTeamBriefing } = await import("../../pi-config/extensions/subagents/briefing.ts");
const { writeSubagentProfiles, writeProfilesDefault } = await import("../../pi-config/extensions/subagents/subagent-profiles.ts");
// The model policy's store owner parser: policy fixtures go through it so its key names are the owner's.
const { parseModelPolicy } = await import("../model-policy");

const MODELS = [
  { provider: "zai", id: "glm-5.3", name: "GLM 5.3", input: ["text"] },
  { provider: "openai", id: "gpt-4o", name: "GPT-4o", input: ["text"] },
  { provider: "ollama-cloud", id: "qwen3-coder", name: "Qwen3 Coder", input: ["text"] },
  { provider: "anthropic", id: "claude-sonnet-5-5", name: "Sonnet 5.5", input: ["text"] },
];

let seq = 0;
/** A fresh agent dir, off (no helper profile) so tests about other settings need no routing. */
function freshAgentDir(): string {
  const dir = join(root, `agent-${++seq}`);
  mkdirSync(dir, { recursive: true });
  writeProfilesDefault(dir, { version: 1, default: "off" });
  return dir;
}

function eventBus() {
  const listeners = new Map<string, Set<(data: unknown) => void>>();
  return {
    on(name: string, handler: (data: unknown) => void) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(handler);
      return () => { listeners.get(name)?.delete(handler); };
    },
    emit(name: string, data: unknown) {
      for (const handler of listeners.get(name) ?? []) handler(data);
    },
  };
}

function harness(agentDir: string, options: Record<string, unknown> = {}) {
  const bus = eventBus();
  const tools = new Map<string, any>();
  const events = new Map<string, any>();
  const appended: { customType: unknown; data: unknown }[] = [];
  const workers: any[] = [];
  const ctx: any = {
    cwd: root,
    mode: "rpc",
    hasUI: false,
    thinkingLevel: "high",
    isIdle: () => true,
    model: { provider: "openai", id: "gpt-4o" },
    sessionManager: { getEntries: () => [], getSessionFile: () => undefined, getSessionId: () => `s-${seq}` },
    modelRegistry: {
      find: (p: string, m: string) => MODELS.find((x) => x.provider === p && x.id === m),
      getAvailable: () => MODELS,
    },
    ui: { setStatus() {}, notify() {} },
  };
  registerSubagents(
    {
      events: bus,
      registerTool: (t: any) => tools.set(t.name, t),
      on: (e: string, f: any) => events.set(e, f),
      registerCommand() {},
      registerShortcut() {},
      registerFlag() {},
      getFlag: () => undefined,
      appendEntry: (customType: unknown, data: unknown) => appended.push({ customType, data }),
      getAgentDir: () => agentDir,
      getActiveTools: () => ["read", "bash"],
      sendMessage() {},
      sendUserMessage() {},
    } as any,
    (opts: any, handlers: any) => {
      const worker: any = {
        ...opts,
        status: "running",
        processAlive: true,
        usage: { input: 0, output: 0, turns: 0 },
        isFinished() { return this.status === "killed" || this.status === "done"; },
        isSettled() { return this.isFinished(); },
        finalOutput() { return ""; },
        change() { handlers.onChange?.(); },
        async steer() { return { ok: true }; },
        async kill() { this.status = "killed"; },
        async dispose() { this.status = "killed"; },
        exit() { this.status = "done"; handlers.onExit?.(this); },
      };
      workers.push(worker);
      return worker;
    },
    { agentDir, mailboxRoot: join(agentDir, "mailbox"), setTimer: (() => ({})) as any, ...options },
  );
  return {
    bus,
    ctx,
    workers,
    appended,
    call: (name: string, params: unknown = {}) => tools.get(name).execute("test", params, undefined, () => {}, ctx),
    close: async () => { await events.get("session_shutdown")?.({}, ctx); },
  };
}

test("team briefing and its mode: team_create follows the file at each create, and a team keeps its own mode", async () => {
  const agentDir = freshAgentDir();
  const h = harness(agentDir);
  try {
    // Off: a member named by its role alone is refused.
    writeTeamBriefing(agentDir, { on: false, mode: "all" });
    await assert.rejects(
      () => h.call("team_create", { name: "OffTeam", objective: "ship it", members: [{ role: "dev" }] }),
      /has no prompt: give every member its own task/,
      "off: every member needs its task",
    );
    assert.equal(h.workers.length, 0, "nothing started");

    // On, all at once: a role-only member is accepted, waits for its brief, and the coordinator is told to brief everyone.
    writeTeamBriefing(agentDir, { on: true, mode: "all" });
    await h.call("team_create", { name: "AllTeam", objective: "ship it", members: [{ role: "dev" }] });
    assert.equal(h.workers.length, 3, "coordinator, dev and monitor start");
    assert.ok(h.workers.some((w) => /write one brief for every member/.test(String(w.task ?? ""))), "the coordinator is told to brief every member at once");
    assert.ok(h.workers.some((w) => w.unbriefed === true), "the role-only member waits for its brief");
    const allEntry = h.appended.find((e) => e.customType === "subagents-team-v1" && (e.data as any).op === "create" && (e.data as any).team.name === "AllTeam");
    assert.equal((allEntry?.data as any).team.briefing, "all", "the team records the mode it was created with");

    // On, one at a time: the next create's coordinator is told to brief one at a time, recorded as one.
    writeTeamBriefing(agentDir, { on: true, mode: "one" });
    await h.call("team_create", { name: "OneTeam", objective: "ship it", members: [{ role: "qa" }] });
    assert.ok(h.workers.some((w) => /brief the next when the work needs it/.test(String(w.task ?? ""))), "the coordinator is told to brief one at a time");
    const oneEntry = h.appended.find((e) => e.customType === "subagents-team-v1" && (e.data as any).op === "create" && (e.data as any).team.name === "OneTeam");
    assert.equal((oneEntry?.data as any).team.briefing, "one");

    // The switch is turned off after the team was made: team_add follows the team's own mode, not the setting now.
    writeTeamBriefing(agentDir, { on: false, mode: "all" });
    const before = h.workers.length;
    await h.call("team_add", { team: "OneTeam", members: [{ role: "ops" }] });
    assert.equal(h.workers.length, before + 1, "the taskless member was added under the team's recorded briefing mode");
    assert.equal(h.workers.at(-1).unbriefed, true, "it waits for its coordinator's brief");
    // And a new team created while off still refuses a role-only member.
    await assert.rejects(
      () => h.call("team_create", { name: "OffAgain", objective: "ship it", members: [{ role: "dev" }] }),
      /has no prompt: give every member its own task/,
      "the switch is read at each create",
    );
  } finally {
    await h.close();
  }
});

test("plan hand-off: a worker's prompt carries the event's card; off leaves today's prompt exactly; a team member gets the holder line instead", async () => {
  const agentDir = freshAgentDir();
  const h = harness(agentDir);
  try {
    const CARD = "# The plan this chat is implementing\n\n1. Do the thing.";
    // The record the chat's mode engine publishes while the switch is on.
    h.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: ["align"], prompt: "MODE PROMPT", card: CARD, plan: { id: "al_1", title: "Plan" } });
    await h.call("agent_spawn", { prompt: "do it", wake: false });
    assert.equal(h.workers.at(-1).systemPrompt, `MODE PROMPT\n\n${CARD}`, "the card is appended after the mode prompt, with a blank line");

    // The record with no card (switch off): the worker's prompt is exactly today's bytes.
    h.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: ["align"], prompt: "MODE PROMPT" });
    await h.call("agent_spawn", { prompt: "do it", wake: false });
    assert.equal(h.workers.at(-1).systemPrompt, "MODE PROMPT", "no card: prompt unchanged");

    // A coordinated team: its coordinator gets the card, an ordinary member gets the holder line, the monitor none.
    writeTeamBriefing(agentDir, { on: false, mode: "all" });
    h.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: ["align"], prompt: "MODE PROMPT", card: CARD, plan: { id: "al_2", title: "Plan" } });
    const start = h.workers.length;
    await h.call("team_create", { name: "CardTeam", objective: "ship it", members: [{ role: "dev", prompt: "build it" }] });
    const teamWorkers = h.workers.slice(start);
    assert.equal(teamWorkers.length, 3, "coordinator, dev, monitor");
    const entry = h.appended.find((e) => e.customType === "subagents-team-v1" && (e.data as any).op === "create" && (e.data as any).team.name === "CardTeam");
    const coordinatorRole = ((entry!.data as any).members as any[]).find((m) => m.duty === "coordinator").role as string;
    const withCard = teamWorkers.filter((w) => String(w.systemPrompt ?? "").endsWith(`\n\n${CARD}`));
    const withHolder = teamWorkers.filter((w) => String(w.systemPrompt ?? "").includes(workerCardHeldText(coordinatorRole)));
    assert.equal(withCard.length, 1, "only the coordinator gets the whole slice");
    assert.equal(withHolder.length, 1, "the coordinated member gets the holder line, never the slice");
    const holder = withHolder[0];
    assert.ok(!String(holder.systemPrompt).includes(CARD), "the member does not carry the plan itself");
    const monitor = teamWorkers.find((w) => w !== withCard[0] && w !== holder);
    assert.ok(monitor && !String(monitor.systemPrompt ?? "").includes(CARD) && !String(monitor.systemPrompt ?? "").includes(workerCardHeldText(coordinatorRole)), "the monitor gets neither");
  } finally {
    await h.close();
  }
});

const policyFileAt = (dir: string) => join(dir, "model-policy.json");
let stamp = 1_700_000_000;
function savePolicy(file: string, over: Partial<Record<"disabledProviders" | "disabledModels" | "subagentDisabledProviders" | "subagentDisabledModels", string[]>>): void {
  const parsed = parseModelPolicy({ version: 1, disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [], ...over });
  if ("error" in parsed) throw new Error(`the policy wasn't saved: ${parsed.error}`);
  writeFileSync(file, `${JSON.stringify({ version: 1, ...parsed }, null, "\t")}\n`);
  utimesSync(file, stamp, stamp);
  stamp += 10;
}
const discover = async (h: ReturnType<typeof harness>) => {
  const r = await h.call("agent_models", {});
  return (r.details.models as { backend: string; id: string }[]).map((m) => `${m.backend} · ${m.id}`).sort();
};
const refused = (h: ReturnType<typeof harness>, model: string) =>
  h.call("agent_spawn", { prompt: "x", model, wake: false }).then(() => undefined, (e: Error) => e.message);

test("the model policy's four lists: discovery hides and spawn refuses a disabled provider or model, each read again at its next use", async () => {
  const agentDir = freshAgentDir();
  const policyFile = policyFileAt(agentDir);
  const h = harness(agentDir, { policyFile });
  try {
    // Global providers off: zai is hidden and refused for a worker, and so is a worker inheriting a zai parent later.
    savePolicy(policyFile, { disabledProviders: ["zai"] });
    let models = await discover(h);
    assert.ok(!models.includes("pi · zai/glm-5.3"), "the disabled provider's model is not offered");
    assert.ok(models.includes("pi · openai/gpt-4o"), "the other models are offered");
    assert.match((await refused(h, "zai/glm-5.3"))!, /Provider zai is disabled everywhere by user settings/);
    assert.equal(await refused(h, "openai/gpt-4o"), undefined, "an allowed model spawns");

    // Global exact model off (hand edit of the file, key names as the owner wrote them): only that model leaves.
    const edited = JSON.parse(readFileSync(policyFile, "utf8"));
    edited.disabledProviders = [];
    edited.disabledModels = ["openai/gpt-4o"];
    writeFileSync(policyFile, JSON.stringify(edited));
    utimesSync(policyFile, stamp, stamp);
    stamp += 10;
    models = await discover(h);
    assert.ok(models.includes("pi · zai/glm-5.3"), "zai is back once its provider is not disabled");
    assert.ok(!models.includes("pi · openai/gpt-4o"), "the disabled model is not offered");
    assert.match((await refused(h, "openai/gpt-4o"))!, /openai\/gpt-4o is disabled everywhere by user settings/);

    // Subagent-only provider list: the model is off for workers (and discovery), not a global rule in its words.
    savePolicy(policyFile, { subagentDisabledProviders: ["zai"] });
    models = await discover(h);
    assert.ok(!models.includes("pi · zai/glm-5.3"), "a provider off for subagents is not offered to the agent");
    assert.match((await refused(h, "zai/glm-5.3"))!, /Provider zai is disabled for subagents by user settings/);

    // Subagent-only model list: one model off for workers, its siblings and other models allowed.
    savePolicy(policyFile, { subagentDisabledModels: ["ollama-cloud/qwen3-coder"] });
    models = await discover(h);
    assert.ok(!models.includes("pi · ollama-cloud/qwen3-coder"));
    assert.ok(models.includes("pi · anthropic/claude-sonnet-5-5"));
    assert.match((await refused(h, "ollama-cloud/qwen3-coder"))!, /ollama-cloud\/qwen3-coder is disabled as a subagent model by user settings/);
    assert.equal(await refused(h, "anthropic/claude-sonnet-5-5"), undefined, "another model still spawns");

    // Empty policy: everything is offered again.
    savePolicy(policyFile, {});
    models = await discover(h);
    assert.equal(models.length, MODELS.length, "all models are offered once nothing is off");
  } finally {
    await h.close();
  }
});

test("profiles.helpers: a team member's work kind is routed on the library profile at that team's creation", async () => {
  const dir = join(root, `agent-${++seq}`);
  mkdirSync(dir, { recursive: true });
  const w = (model: string, effort: string) => ({ backend: "pi", model, effort });
  const routes = (routine: string) => ({
    planning: { primary: w("ollama-cloud/qwen3-coder", "low"), fallback: null },
    investigation: { primary: w("ollama-cloud/qwen3-coder", "low"), fallback: null },
    routine: { primary: w(routine, "high"), fallback: null },
    complex: { primary: w("ollama-cloud/qwen3-coder", "low"), fallback: null },
  });
  const lib = (routine: string) => ({ version: 1, profiles: [{ id: "mine", name: "Mine", delegate: routes(routine), teams: null, members: null, specWriter: null }] });
  writeSubagentProfiles(dir, lib("ollama-cloud/qwen3-coder"));
  writeProfilesDefault(dir, { version: 1, default: "mine" });
  writeTeamBriefing(dir, { on: false, mode: "all" });
  const h = harness(dir);
  try {
    const memberModel = (teamName: string) => {
      const start = h.workers.length;
      return h.call("team_create", { name: teamName, objective: "ship it", members: [{ role: "dev", kind: "routine", prompt: "build it" }] }).then(() => {
        const created = h.workers.slice(start);
        assert.equal(created.length, 3, "coordinator, dev and monitor started");
        return created[1].model;
      });
    };
    assert.equal(await memberModel("RoutedA"), "ollama-cloud/qwen3-coder", "the library's routine route is the member's model");
    // Save the library again (the same held extension and agent dir): the next team's kind follows the new route.
    writeSubagentProfiles(dir, lib("openai/gpt-4o"));
    assert.equal(await memberModel("RoutedB"), "openai/gpt-4o", "the saved library route reaches the next team's member");
  } finally {
    await h.close();
  }
});

beforeEach(() => {
  stamp += 100; // keep each test's mtime stamps clear of any earlier file
});
