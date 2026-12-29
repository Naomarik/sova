/**
 * R5 layer 2 receiver contract for the subagents extension's team places, in the place-proof form the
 * settings engine checks (proveOnePlace through the screen's own save and `registerSubagents` in-process,
 * with a recording fake worker runner: no process, no socket, no model).
 * - general.briefing-mode × teams (pi-config/extensions/subagents/index.ts): how the coordinator's first task tells
 *   it to brief (all at once / one at a time) as the normal setting is saved, and a team made before a save keeps
 *   its recorded mode for its coordinator's successor (team_succeed).
 * - Migration: the old Experimental team-briefing.json is ignored (team briefing is always on; its on:true mode:one
 *   carries over only while the normal setting has no saved value, and a saved on:false turns nothing off); an old
 *   align-worker-card.json is ignored; a team recorded without briefing keeps its legacy assigned-task way.
 *
 * Built on the settings proof's in-process app for the screen's save: about 2 s for the file.
 */
import "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { SETTINGS } from "../../shared/settings";
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import { GENERAL_BINDINGS } from "./bindings/general.test.helper";
import { proveOnePlace, type PlaceProof, type SettingBinding } from "./engine.test.helper";
import { proofEnv } from "./harness.test.helper";
import type { ProofEnv } from "./engine.test.helper";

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
/** Whether the coordinator's start tells it to brief every member at once or one at a time. */
function briefedMode(worker: any): string {
  const text = `${String(worker?.task ?? "")}\n${String(worker?.systemPrompt ?? "")}`;
  const all = text.includes("write one brief for every member") || text.includes("brief every member whose brief is still owed");
  const one = text.includes("brief the next when the work needs it") || text.includes("send the brief of the member whose work comes first");
  return all && !one ? "all" : one && !all ? "one" : `(neither or both: all ${all}, one ${one})`;
}
const createdEntry = (h: ReturnType<typeof harness>, name: string) => h.appended.find((e) => e.customType === "subagents-team-v1" && (e.data as any).op === "create" && (e.data as any).team.name === name)?.data as { team: { briefing?: string } } | undefined;

const BRIEFING_MODE: PlaceProof<"all" | "one", string> = {
  seam: "pi-config/extensions/subagents/index.ts team_create (teamBriefingMode: the mode recorded on the team) → how its coordinator is told to brief, at its start",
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

test("general.briefing-mode × teams: the coordinator is told to brief all at once or one at a time as saved, and a team made before keeps its order for its successor", async () => {
  const binding: SettingBinding = { ...GENERAL_BINDINGS["general.briefing-mode"], places: {} };
  assert.deepEqual(await proveOnePlace(SETTINGS["general.briefing-mode"], "teams", "pi-config/extensions/subagents/index.ts", binding, BRIEFING_MODE, env), []);
});

const OLD_BRIEFING = () => join(env.agentDir, "team-briefing.json");
const NEW_MODE = () => join(env.agentDir, "team-briefing-mode.json");

test("migration: old saved Off is ignored (team briefing always on), old on+one carries over until the normal setting has a value, old files stay untouched", async () => {
  rmSync(NEW_MODE(), { force: true });
  writeFileSync(OLD_BRIEFING(), JSON.stringify({ version: 1, on: false, mode: "one" }));
  const h = harness(env.agentDir);
  try {
    // Old off: a role-only member is still made, a team recorded all at once, and the old file is byte for byte.
    await h.call("team_create", { name: "OldOff", objective: "ship it", members: [{ role: "dev" }] });
    assert.equal(briefedMode(h.workers[0]), "all", "old on:false reads as the default All at once");
    assert.equal(h.workers.some((w) => w.unbriefed === true), true, "the role-only member waits for its brief");
    assert.equal(createdEntry(h, "OldOff")?.team.briefing, "all");
    const oldOffText = readFileSync(OLD_BRIEFING(), "utf8");
    assert.equal(oldOffText, JSON.stringify({ version: 1, on: false, mode: "one" }), "the old file is untouched");

    // Old on+one with no normal setting: carries over as One at a time; the old file stays on disk.
    writeFileSync(OLD_BRIEFING(), JSON.stringify({ version: 1, on: true, mode: "one" }));
    const oldOnText = readFileSync(OLD_BRIEFING(), "utf8");
    const h2 = harness(env.agentDir);
    try {
      await h2.call("team_create", { name: "Carried", objective: "ship it", members: [{ role: "dev" }] });
      assert.equal(briefedMode(h2.workers[0]), "one", "on:true mode:one carries over as the normal setting");
      assert.equal(createdEntry(h2, "Carried")?.team.briefing, "one");
      assert.equal(readFileSync(OLD_BRIEFING(), "utf8"), oldOnText);

      // Saving the normal setting wins from then on, and an old team keeps its recorded mode.
      const saved = await env.request("/api/settings/team-briefing-mode", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "all" }) });
      assert.equal(saved.status, 200);
      assert.deepEqual(await saved.json(), { mode: "all", file: NEW_MODE() });
      assert.equal(JSON.parse(readFileSync(NEW_MODE(), "utf8")).mode, "all");
      assert.equal(readFileSync(OLD_BRIEFING(), "utf8"), oldOnText, "the old file is never rewritten");
      await h2.call("team_create", { name: "NowAll", objective: "ship it", members: [{ role: "qa" }] });
      const coordinators = h2.workers.filter((w) => w.name === "coordinator");
      assert.equal(briefedMode(coordinators.at(-1)), "all", "the normal setting's saved value wins");
      assert.equal(briefedMode(coordinators.find((w) => w.task && /Carried/.test(String(w.task)))), "one", "the earlier team kept its recorded mode");
    } finally {
      await h2.close();
    }
  } finally {
    await h.close();
    writeFileSync(OLD_BRIEFING(), JSON.stringify({ version: 1, on: true, mode: "all" }));
    writeFileSync(NEW_MODE(), JSON.stringify({ version: 1, mode: "all" }));
  }
});

test("migration: an old align-worker-card.json is ignored and left on disk", async () => {
  const card = join(env.agentDir, "align-worker-card.json");
  writeFileSync(card, JSON.stringify({ version: 1, on: false }));
  try {
    const h = harness(env.agentDir);
    try {
      // The plan hand-off has no switch: a worker started with no mode event gets no card, and the old file changes nothing.
      await h.call("agent_spawn", { prompt: "do it" });
      assert.equal(h.workers.length, 1);
      assert.equal(readFileSync(card, "utf8"), JSON.stringify({ version: 1, on: false }));
    } finally {
      await h.close();
    }
  } finally {
    (await import("node:fs")).rmSync(card, { force: true });
  }
});
