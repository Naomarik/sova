/**
 * The systemd slices the agents' work lives in, by name (server/agent-cpu.ts holds the ceiling and the merge queue's
 * hold; server/chat-runtime/supervisor.ts, server/background-jobs-capture.ts and server/project-services/ put their
 * units there).
 *
 * One tree: the ceiling's slice (`sova.slice`) holds the user's ceiling and Sova's weight, and, inside it, the checks
 * (`sova-checks.slice`, the merge queue's steps) beside the agents' common parent (`sova-agents.slice`). Chats, their
 * background jobs and project services are that parent's leaves (`sova-agents-chats.slice`, …): a dash nests a slice
 * under its prefix, so one quota on the parent is one allowance the three draw from by need, and a weight on the
 * checks beats the parent (their one sibling) by four to one.
 *
 * Everything is nameable, so a copy can hold its own agents (`SOVA_AGENT_CPU=own`, the load proof of a6): see
 * sliceTree. Nothing here touches anything; it reads only the environment handed to it.
 */

/** The ceiling's slice: the user's ceiling (`CPUQuota=N×100%`) and Sova's weight, the top of the agents' tree. */
export const CEILING_SLICE = "sova.slice";
/** The ceiling slice's CPU weight: a fifth of the default 100 its siblings (`app.slice`, where the server runs) keep. */
export const AGENTS_CPU_WEIGHT = 20;
/** The agents' common parent inside the ceiling: the one slice a merge queue step holds back (AgentCpu.holdAgents). */
export const AGENTS_SLICE = "sova-agents.slice";
/** The merge queue's checks' slice, a sibling of the agents' parent inside the ceiling (server/merge-queue/cpu-limit.ts
    runs them there while the limit is on). */
export const CHECKS_SLICE = "sova-checks.slice";
/** Its weight within the ceiling: four times its sibling's default 100 (the agents' parent), so a landing comes first. */
export const CHECKS_CPU_WEIGHT = 400;
/** The agents' work beside the checks, the leaves of AGENTS_SLICE: chats, their background jobs, project services. */
export const AGENT_SLICES: readonly string[] = ["sova-agents-chats.slice", "sova-agents-jobs.slice", "sova-agents-services.slice"];
/** The leaves chats, jobs and services had before the parent, under the ceiling: a unit an earlier server started
    stays there until it reloads (server/agent-cpu.ts's transition note). */
export const LEGACY_SLICES: readonly string[] = ["sova-chats.slice", "sova-jobs.slice", "sova-services.slice"];
/** The share of the limit the agents keep together while a merge queue step runs; its checks keep the rest, a quarter
    at least. */
export const HELD_SHARE = 0.75;
/** The held slice's CPUQuota (percent of one core) for a limit of `max` cores: three quarters of it, at least 1%. Pure. */
export const heldQuotaPercent = (max: number): number => Math.max(1, Math.round(max * 100 * HELD_SHARE));

/** The systemd slices the agents' work lives in: one tree, by name, so a copy can have its own (sliceTree). */
export interface SliceTree {
  /** The ceiling's slice (`sova.slice`): the ceiling, the weight, and the legacy leaves live under it. */
  ceiling: string;
  /** The agents' common parent (`sova-agents.slice`): the slice a merge queue step holds back. */
  agents: string;
  /** The leaves under it: chats, their background jobs, project services. */
  chats: string;
  jobs: string;
  services: string;
  /** The checks' slice (`sova-checks.slice`), a sibling of the parent. */
  checks: string;
  /** The leaves from before the parent (`sova-chats.slice`, …): units an earlier server started. */
  legacy: readonly string[];
}

/** A slice nested under `parent`, systemd's way (`sova-agents.slice` + `chats` → `sova-agents-chats.slice`). Pure. */
export const childSlice = (parent: string, name: string): string => `${parent.replace(/\.slice$/, "")}-${name}.slice`;

const named = (v: string | undefined, dflt: string) => v?.trim() || dflt;

/**
 * The slice tree this server's agents run in, from its environment: `SOVA_CEILING_SLICE` and `SOVA_AGENTS_SLICE` name
 * the top and the parent, the parent's leaves and the checks' slice follow by the nesting rule, and `SOVA_CHAT_SLICE`,
 * `SOVA_JOBS_SLICE`, `SOVA_SERVICES_SLICE` and `SOVA_CHECKS_SLICE` name any leaf directly (a test run's own chat
 * slice; a copy's own tree for the load proof). Empty: the machine's real tree.
 */
export function sliceTree(env: NodeJS.ProcessEnv = process.env): SliceTree {
  const ceiling = named(env.SOVA_CEILING_SLICE, CEILING_SLICE);
  const agents = named(env.SOVA_AGENTS_SLICE, AGENTS_SLICE);
  return {
    ceiling,
    agents,
    chats: named(env.SOVA_CHAT_SLICE, childSlice(agents, "chats")),
    jobs: named(env.SOVA_JOBS_SLICE, childSlice(agents, "jobs")),
    services: named(env.SOVA_SERVICES_SLICE, childSlice(agents, "services")),
    checks: named(env.SOVA_CHECKS_SLICE, childSlice(ceiling, "checks")),
    legacy: ["chats", "jobs", "services"].map((n) => childSlice(ceiling, n)),
  };
}

/** The machine's real tree: what a server without the naming variables holds, and the only names Sova's installed
    service may touch (server/agent-cpu.ts staticObstacle). */
export const REAL_TREE: SliceTree = sliceTree({});
/** Every name of the real tree: an own-mode copy (`SOVA_AGENT_CPU=own`) may hold none of them. */
export const REAL_NAMES: ReadonlySet<string> = new Set([REAL_TREE.ceiling, REAL_TREE.agents, REAL_TREE.chats, REAL_TREE.jobs, REAL_TREE.services, REAL_TREE.checks, ...REAL_TREE.legacy]);
/** The naming variables, with the value that is the machine's real tree (anything else is a copy's own slices). */
export const SLICE_ENV: ReadonlyArray<readonly [string, string]> = [
  ["SOVA_CEILING_SLICE", REAL_TREE.ceiling],
  ["SOVA_AGENTS_SLICE", REAL_TREE.agents],
  ["SOVA_CHAT_SLICE", REAL_TREE.chats],
  ["SOVA_JOBS_SLICE", REAL_TREE.jobs],
  ["SOVA_SERVICES_SLICE", REAL_TREE.services],
  ["SOVA_CHECKS_SLICE", REAL_TREE.checks],
];
