/**
 * R5 layer 2 receiver contract for the subagents extension's team places, in the place-proof form the
 * settings engine checks (proveOnePlace through the screen's own save and `registerSubagents` in-process,
 * with a recording fake worker runner: no process, no socket, no model). Replaces the two team cases of
 * experimental-teams.integration.test.ts that layers 1 and 2 now cover:
 * - experimental.team-briefing × teams (pi-config/extensions/subagents/index.ts): team_create takes a
 *   member named by its role alone only while the switch is on; a team made before a save keeps the
 *   mode it was made with for a member added later (team_add);
 * - experimental.briefing-mode × teams (pi-config/extensions/subagents/index.ts): how the coordinator's
 *   first task tells it to brief (all at once / one at a time), and a team made before a save keeps its
 *   order for its coordinator's successor (team_succeed).
 * Also exercised by builder-a's receiver-subagents-index.test.ts, receiver-briefing.test.ts and
 * receiver-mode-prompt.test.ts.
 *
 * Built on the settings proof's in-process app for the screen's save (as server/settings-proof/experimental.test.ts
 * is): about 2 s for the file.
 */
import "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { SETTINGS } from "../../shared/settings";
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import { EXPERIMENTAL_BINDINGS } from "./bindings/experimental.test.helper";
import { proveOnePlace, type PlaceProof, type SettingBinding } from "./engine.test.helper";
import { proofEnv } from "./harness.test.helper";

// No request leaves this process; saving Antigravity on asks agy, and no proof here looks at it.
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
(await import("../antigravity/status")).setAntigravityStatusDepsForTest({ probe: async () => ({ status: { state: "not-installed" } }), runUsage: async () => "{}" });
const { registerSubagents } = await import("../../pi-config/extensions/subagents/index.ts");

const env = await proofEnv(scratchAgentDir);
mkdirSync(join(env.agentDir, "mailbox"), { recursive: true });
// No default helper profile: team roles start without routing, as the receiver's other tests set it.
writeFileSync(join(env.agentDir, "subagent-profiles-default.json"), JSON.stringify({ version: 1, default: "off" }));
after(() => dropScratchAgentDir());

const MODELS = [
  { provider: "zai", id: "glm-5.3", name: "GLM 5.3", input: ["text"] },
  { provider: "openai", id: "gpt-4o", name: "GPT-4o", input: ["text"] },
  { provider: "ollama-cloud", id: "qwen3-coder", name: "Qwen3 Coder", input: ["text"] },
  { provider: "anthropic", id: "claude-sonnet-5-5", name: "Sonnet 5.5", input: ["text"] },
];

/** One pi process's extension instance with a fake pi bus and a fake worker runner that records each start. */
function harness(agentDir: string) {
  const bus = new Map<string, Set<(data: unknown) => void>>();
  const events = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  const tools = new Map<string, any>();
  const appended: { customType: unknown; data: unknown }[] = [];
  const workers: any[] = [];
  let seq = 0;
  const ctx: any = {
    cwd: agentDir,
    mode: "rpc",
    hasUI: false,
    thinkingLevel: "high",
    isIdle: () => true,
    model: { provider: "openai", id: "gpt-4o" },
    sessionManager: { getEntries: () => [], getSessionFile: () => undefined, getSessionId: () => `s-${++seq}` },
    modelRegistry: {
      find: (p: string, m: string) => MODELS.find((x) => x.provider === p && x.id === m),
      getAvailable: () => MODELS,
    },
    ui: { setStatus() {}, notify() {} },
  };
  registerSubagents(
    {
      events: {
        on(name: string, handler: (data: unknown) => void) {
          if (!bus.has(name)) bus.set(name, new Set());
          bus.get(name)!.add(handler);
          return () => bus.get(name)?.delete(handler);
        },
        emit(name: string, data: unknown) {
          for (const handler of bus.get(name) ?? []) handler(data);
        },
      },
      registerTool: (tool: any) => tools.set(tool.name, tool),
      on: (event: string, handler: (event: unknown, ctx: unknown) => unknown) => events.set(event, handler),
      registerCommand() {},
      registerShortcut() {},
      registerFlag() {},
      getFlag: () => undefined,
      appendEntry: (customType: unknown, data: unknown) => appended.push({ customType, data }),
      getAgentDir: () => agentDir,
      getActiveTools: () => ["read", "bash"],
      sendMessage() {},
      sendUserMessage() {},
    } as never,
    (opts: any, handlers: any) => {
      const worker: any = {
        ...opts,
        status: "running",
        processAlive: true,
        usage: { input: 0, output: 0, turns: 0 },
        isFinished() {
          return this.status === "killed" || this.status === "done";
        },
        isSettled() {
          return this.isFinished();
        },
        finalOutput() {
          return "";
        },
        change() {
          handlers.onChange?.();
        },
        async steer() {
          return { ok: true };
        },
        async kill() {
          this.status = "killed";
        },
        async dispose() {
          this.status = "killed";
        },
        exit() {
          this.status = "done";
          handlers.onExit?.(this);
        },
      };
      workers.push(worker);
      return worker;
    },
    { agentDir, mailboxRoot: join(agentDir, "mailbox"), setTimer: (() => ({})) as never },
  );
  return {
    ctx,
    tools,
    appended,
    workers,
    call: (name: string, params: Record<string, unknown> = {}) => tools.get(name).execute("test", params, undefined, () => {}, ctx),
    close: async () => {
      await events.get("session_shutdown")?.({}, ctx);
    },
  };
}

let crews = 0;
const REFUSED = "refused: a member has no task";
const madeOrRefused = (error: unknown): string => {
  if (!error) return "made";
  const words = String(error instanceof Error ? error.message : error);
  return /has no prompt: give every member its own task|must not be blank: this team started with Team briefing off/.test(words) ? REFUSED : `refused otherwise: ${words.slice(0, 240)}`;
};

/** Whether a team whose only member is named by its role alone is made under the saved switch. */
async function roleOnlyTeam(h: ReturnType<typeof harness>): Promise<string> {
  try {
    await h.call("team_create", { name: `Crew ${++crews}`, objective: "ship it", members: [{ role: "dev" }] });
    return "made";
  } catch (error) {
    return madeOrRefused(error);
  }
}

/** Whether the coordinator's start tells it to brief every member at once or one at a time. */
function briefedMode(worker: any): string {
  const text = `${String(worker?.task ?? "")}\n${String(worker?.systemPrompt ?? "")}`;
  const all = text.includes("write one brief for every member") || text.includes("brief every member whose brief is still owed");
  const one = text.includes("brief the next when the work needs it") || text.includes("send the brief of the member whose work comes first");
  return all && !one ? "all" : one && !all ? "one" : `(neither or both: all ${all}, one ${one})`;
}

const TEAM_BRIEFING: PlaceProof<boolean, string> = {
  seam: "pi-config/extensions/subagents/index.ts team_create (teamBriefingOf, read at each create) → whether a team named by its members' roles alone is made, each member waiting for its coordinator's brief",
  observe: async (proof) => {
    const h = harness(proof.agentDir);
    try {
      return await roleOnlyTeam(h);
    } finally {
      await h.close();
    }
  },
  expect: (v) => (v ? "made" : REFUSED),
  opened: {
    // A team made before the save keeps the mode it was made with: a member added later by its role alone follows it.
    take: async (proof) => {
      const h = harness(proof.agentDir);
      const name = `Crew ${++crews}`;
      await h.call("team_create", { name, objective: "ship it", members: [{ role: "dev", prompt: "Say done." }] });
      return { h, name };
    },
    observe: async (handle) => {
      const { h, name } = handle as { h: ReturnType<typeof harness>; name: string };
      try {
        await h.call("team_add", { team: name, members: [{ role: "ops" }] });
        return "made";
      } catch (error) {
        return madeOrRefused(error);
      } finally {
        await h.close();
      }
    },
  },
};

const BRIEFING_MODE: PlaceProof<"all" | "one", string> = {
  seam: "pi-config/extensions/subagents/index.ts team_create (teamBriefingOf: the mode recorded on the team) → how its coordinator is told to brief, at its start",
  observe: async (proof) => {
    const h = harness(proof.agentDir);
    try {
      await h.call("team_create", { name: `Crew ${++crews}`, objective: "ship it", members: [{ role: "dev" }] });
      return briefedMode(h.workers[0]);
    } finally {
      await h.close();
    }
  },
  expect: (v) => v,
  opened: {
    // A team made before the save keeps its order: its coordinator ended after the save, a successor is started
    // (team_succeed, from the team's recorded mode) and its start tells it to brief as the team was made.
    take: async (proof) => {
      const h = harness(proof.agentDir);
      const name = `Crew ${++crews}`;
      await h.call("team_create", { name, objective: "ship it", members: [{ role: "dev" }] });
      return { h, name };
    },
    observe: async (handle) => {
      const { h, name } = handle as { h: ReturnType<typeof harness>; name: string };
      try {
        await h.workers[0].kill();
        const before = h.workers.length;
        await h.call("team_succeed", { team: name, role: "coordinator" });
        assert.equal(h.workers.length, before + 1, "the successor started");
        return briefedMode(h.workers.at(-1));
      } finally {
        await h.close();
      }
    },
  },
};

test("experimental.team-briefing × teams: team_create follows the saved switch and a team keeps the mode it was made with", async () => {
  const binding: SettingBinding = { ...EXPERIMENTAL_BINDINGS["experimental.team-briefing"], places: {} };
  assert.deepEqual(await proveOnePlace(SETTINGS["experimental.team-briefing"], "teams", "pi-config/extensions/subagents/index.ts", binding, TEAM_BRIEFING, env), []);
});

test("experimental.briefing-mode × teams: a team's coordinator is told to brief all at once or one at a time as saved, and a team made before keeps its order for its successor", async () => {
  const binding: SettingBinding = { ...EXPERIMENTAL_BINDINGS["experimental.briefing-mode"], places: {} };
  assert.deepEqual(await proveOnePlace(SETTINGS["experimental.briefing-mode"], "teams", "pi-config/extensions/subagents/index.ts", binding, BRIEFING_MODE, env), []);
});
