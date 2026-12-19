/**
 * R5 layer 1: a worker's hand-off record (shared/settings-kit/read-point.ts `HandOff`, kind "worker"). What Sova gives a
 * worker a chat starts: the subagents extension's agent_spawn (pi-config/extensions/subagents/index.ts
 * registerSubagents, in this process with a recording runner) and the WorkerStart its options become
 * (subagents/chat-worker.ts workerStartOf), or the refusal when the policy denies it. Each declared setting of a worker
 * is saved in turn through its screen's own save and the record compared (handoff.test.helper.ts). Unit tier.
 *
 * The plan a chat hands its workers (experimental.plan-to-workers) rides the mode engine's event
 * (server/modes/engine.ts publishWorkerModes), outside this record: the worker witness proves it end to end
 * (experimental-teams.integration.test.ts, its proveOnePlace at workers), and receiver-subagents-index.test.ts proves
 * the receiver (a worker's prompt carries the event's card).
 *
 * Time: about 2.5 s, over the unit tier's 2 s target, and nearly all of it is importing the proof's in-process app
 * (harness.test.helper.ts proofEnv): a test that imports it and in-process chats and does nothing else takes 2.4 to
 * 3.0 s on this machine. Ceiling 5 s.
 */
import "../testing/scratch-agent-dir";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after } from "node:test";
import type { HandOff, HandOffWorld } from "../../shared/settings-kit/read-point";
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import { proofEnv } from "./harness.test.helper";
import { type HandOffTestOptions, MCP_ELSEWHERE, normalized, OUTREACH_ELSEWHERE } from "./handoff.test.helper";
import { spawnIn, stableIds } from "./subagents-world.test.helper";
import { ID as MINE } from "./bindings/profiles-yours.test.helper";

globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
after(() => dropScratchAgentDir());

export const WORKER: HandOff = {
  kind: "worker",
  by: "pi-config/extensions/subagents/index.ts#registerSubagents",
  contexts: ["workers"],
  carries: ["pi-config/extensions/subagents/index.ts"],
  async build(world: HandOffWorld) {
    return normalized(stableIds(await spawnIn(world, "agent_spawn", { prompt: "do it", wake: false })), world);
  },
};

export const SETUP = async () => {
  const env = await proofEnv(scratchAgentDir);
  const project = join(scratchAgentDir, "project");
  mkdirSync(project, { recursive: true });
  // The merge queue's checks are a project's file.
  env.files.project = project;
  return { env, world: { agentDir: scratchAgentDir, stateDir: join(scratchAgentDir, "sova"), project } };
};
export const OPTIONS: HandOffTestOptions = {
  moments: ["next-worker"], elsewhere: { ...MCP_ELSEWHERE, ...OUTREACH_ELSEWHERE },
  prepared: ["profiles.helpers"],
  arrange: {
    // Proof Mine's helpers reach a worker while they are the chat's helper profile: this computer's default one.
    "profiles.helpers": async (env) => writeFileSync(join(env.agentDir, "subagent-profiles-default.json"), JSON.stringify({ version: 1, default: MINE })),
  },
  known: {
    // Ruled a declaration correction, no product change: agent_spawn takes no kind of work, and a worker with no model
    // runs on the chat's, so in the extension only the team paths read the helper profile (subagentsNow); the routes
    // reach workers as the chat is told them (server/modes/engine.ts recomputeRoutes). The helper profile leaves a
    // plain worker's record unchanged, asserted here until the corrected declaration (closeout-A) reaches this branch.
    "profiles.helpers × workers changes the record": "ruled a declaration correction (closeout-A): the helper profile leaves a plain worker's record unchanged",
  },
  outside: {
    // The plan a chat hands its workers rides the mode engine's event (server/modes/engine.ts publishWorkerModes): proven
    // at a real worker by the witness's proveOnePlace; its receiver (the worker's prompt carries the event's card) in
    // receiver-subagents-index.test.ts.
    "experimental.plan-to-workers × workers changes the record": { provenIn: "server/settings-proof/experimental-teams.integration.test.ts", why: "the mode engine's event, after the start (receiver: receiver-subagents-index.test.ts)" },
  },
};
