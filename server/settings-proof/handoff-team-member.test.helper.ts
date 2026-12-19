/**
 * R5 layer 1: a team member's hand-off record (shared/settings-kit/read-point.ts `HandOff`, kind "team-member"). What
 * Sova gives each member a team starts: the subagents extension's team_create (pi-config/extensions/subagents/index.ts
 * registerSubagents, in this process with a recording runner; resolveMemberSpec composes each member inside it, with
 * the helper profile's team defaults and its primary/fallback pick), each member's WorkerStart
 * (subagents/chat-worker.ts workerStartOf) and the tool's answer (the "Sova added …" lines), or its refusal. Each
 * declared setting of a team is saved in turn through its screen's own save and the record compared
 * (handoff.test.helper.ts). Unit tier.
 *
 * This record proves only team_create's part of experimental.team-briefing and experimental.briefing-mode × teams:
 * team_add and the coordinator's later briefing act after team_create, so neither place is proven here. Their proof
 * stays receiver-subagents-teams.test.ts (by proveOnePlace), which each such test checks still names the setting. The
 * worker witness stays experimental-teams.integration.test.ts's first case.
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

export const TEAM_MEMBER: HandOff = {
  kind: "team-member",
  by: "pi-config/extensions/subagents/index.ts#registerSubagents",
  contexts: ["teams"],
  carries: ["pi-config/extensions/subagents/index.ts"],
  // On, so the member named by its role alone is made and what else decides its start shows.
  base: { "experimental.team-briefing": true },
  async build(world: HandOffWorld) {
    // A member named by its role and kind of work alone: taken only while team briefing is on, run on the helper
    // profile's route for that kind.
    return normalized(stableIds(await spawnIn(world, "team_create", { name: "Crew", objective: "ship it", members: [{ role: "dev", kind: "routine" }] })), world);
  },
};

export const SETUP = async () => {
  const env = await proofEnv(scratchAgentDir);
  const project = join(scratchAgentDir, "project");
  mkdirSync(project, { recursive: true });
  return { env, world: { agentDir: scratchAgentDir, stateDir: join(scratchAgentDir, "sova"), project } };
};
export const OPTIONS: HandOffTestOptions = {
  // A member's model: the policy refuses or moves it, and the default profile's helpers pick it; none follows teams.
  known: {
    "models.providers-off undeclared": "UNDECLARED: it changes a team member's model at its start; ruled a follower at teams, declaration fix pending on feat/settings-foundation",
    "models.models-off undeclared": "UNDECLARED: it changes a team member's model at its start; ruled a follower at teams, declaration fix pending on feat/settings-foundation",
    "models.subagent-providers-off undeclared": "UNDECLARED: it changes a team member's model at its start; ruled a follower at teams, declaration fix pending on feat/settings-foundation",
    "models.subagent-models-off undeclared": "UNDECLARED: it changes a team member's model at its start; ruled a follower at teams, declaration fix pending on feat/settings-foundation",
    "profiles.default undeclared": "UNDECLARED: it changes a team member's model at its start; ruled a follower at teams, declaration fix pending on feat/settings-foundation",
  },
  moments: ["next-worker"], elsewhere: { ...MCP_ELSEWHERE, ...OUTREACH_ELSEWHERE },
  prepared: ["profiles.helpers"],
  partOnly: {
    "experimental.team-briefing × teams changes the record": { provenIn: "server/settings-proof/receiver-subagents-teams.test.ts", why: "team_add and the coordinator's later briefing act after team_create" },
    "experimental.briefing-mode × teams changes the record": { provenIn: "server/settings-proof/receiver-subagents-teams.test.ts", why: "team_add and the coordinator's later briefing act after team_create" },
  },
  arrange: {
    // Proof Mine's helpers reach a team while they are the chat's helper profile: this computer's default one.
    "profiles.helpers": async (env) => writeFileSync(join(env.agentDir, "subagent-profiles-default.json"), JSON.stringify({ version: 1, default: MINE })),
  },
};
