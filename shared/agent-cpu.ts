import type { WholeRule } from "./form-rules";

/**
 * Settings → General's **Agents' CPU · this computer** (server/agent-cpu.ts): an off-by-default ceiling on
 * the CPU every agent together may use (chats, their background jobs, project services, the merge queue's and releases'
 * checks: everything in systemd's `sova.slice` on Linux, every unit Sova's throttler holds on macOS), as "Agents may use
 * at most N of M cores". Linux with a systemd user manager, or macOS with Sova on Bun, as the installed service;
 * elsewhere `available` is false and `why` says so. GET and PUT `/api/settings/agent-cpu`.
 */
export interface AgentCpuState {
  /** Whether this computer can limit the agents' CPU. */
  available: boolean;
  /** Why it can't, one sentence, when `available` is false. */
  why: string | null;
  /** The cores this computer has (M). */
  cores: number;
  /** The saved ceiling (N cores), or null: no ceiling (the default). */
  maxCores: number | null;
  /** The ceiling in force now, in cores (null: none): systemd's on the agents' slice when it was asked, or the macOS
      throttler's. */
  inForce: number | null;
  /** The hold in force while a merge queue step runs under the ceiling, or null. Additive: absent from a server that
      predates it, and null when no step runs. */
  hold?: AgentCpuHold | null;
}

/**
 * The hold a merge queue step places while it runs under the ceiling (§app.load-priority/checks): the checks keep their
 * priority, and the agents — chats, their background jobs, project services — together may use at most `cores`.
 * One fact: the settings section, the Merge Queue's checking row and the Resource monitor read it, and a chat start may
 * say why it is slow.
 */
export interface AgentCpuHold {
  /** The step holding it: the merge queue's run id, or a label such as "build". */
  step: string;
  /** The ceiling in cores the share comes from. */
  max: number;
  /** The cores the agents together may use while it runs: three quarters of the ceiling, exactly as the hold places it —
      21 at a 28-core ceiling, 7.5 at 10, 0.75 at 1 — never rounded (rounding 0.75 to 1 would print more than the cap). */
  cores: number;
}

/** A number of cores in words, as the screens and a failed start print it: "21 cores", "7.5 cores", "1 core". The value
    is printed as the hold placed it, truncated to two decimals only to shed floating-point noise (every real share,
    three quarters of a whole ceiling, needs at most two). */
export const coresWord = (n: number): string => {
  const v = Math.round(n * 100) / 100;
  return `${v} ${v === 1 ? "core" : "cores"}`;
};

/** PUT `/api/settings/agent-cpu`'s body: a whole number of cores, or null to remove the ceiling. */
export interface AgentCpuSet {
  maxCores: number | null;
}

/** The ceiling's rule: 1 to the computer's cores, both on the page and in the route. */
export const agentCoresRule = (cores: number): WholeRule => ({ kind: "whole", label: "Cores", min: 1, max: Math.max(1, cores) });
