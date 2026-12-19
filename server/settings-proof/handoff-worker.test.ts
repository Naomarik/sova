/**
 * R5 layer 1: a worker's hand-off record (shared/settings-kit/read-point.ts `HandOff`, kind "worker"). What Sova gives a
 * worker a chat starts: the subagents extension's agent_spawn (pi-config/extensions/subagents/index.ts
 * registerSubagents, in this process with a recording runner) and the WorkerStart its options become
 * (subagents/chat-worker.ts workerStartOf), or the refusal when the policy denies it. Each declared setting of a worker
 * is saved in turn through its screen's own save and the record compared (handoff.test.helper.ts). Unit tier.
 *
 * The plan a chat hands its workers (experimental.plan-to-workers) rides the mode engine's event
 * (server/modes/engine.ts publishWorkerModes), outside this record: its receiver is proven in
 * receiver-align-worker-card.test.ts and the worker witness (experimental-teams.integration.test.ts, its first case).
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
import { handOffTests, normalized } from "./handoff.test.helper";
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

handOffTests(
  WORKER,
  async () => {
    const env = await proofEnv(scratchAgentDir);
    const project = join(scratchAgentDir, "project");
    mkdirSync(project, { recursive: true });
    // The merge queue's checks are a project's file.
    env.files.project = project;
    return { env, world: { agentDir: scratchAgentDir, stateDir: join(scratchAgentDir, "sova"), project } };
  },
  {
    prepared: ["profiles.helpers"],
    arrange: {
      // Proof Mine's helpers reach a worker while they are the chat's helper profile: this computer's default one.
      "profiles.helpers": async (env) => writeFileSync(join(env.agentDir, "subagent-profiles-default.json"), JSON.stringify({ version: 1, default: MINE })),
    },
    known: {
      // agent_spawn takes no kind of work, and a worker with no model runs on the chat's: in the extension only the team
      // paths read the helper profile (subagentsNow). The routes reach workers as the chat is told them (server/modes/
      // engine.ts recomputeRoutes, the binding's workers place). Reported to the coordinator, ruling pending.
      "profiles.helpers × workers changes the record": "reported to the coordinator, ruling pending",
      "experimental.plan-to-workers × workers changes the record": "outside this record: the mode engine's event carries it (server/modes/engine.ts); proven by receiver-align-worker-card.test.ts and the worker witness",
    },
  },
);
