/**
 * A chat's or worker's start gets one budget, from "start asked" to its `hello` saying ready (al_1 a3):
 * the start's socket, a predecessor still exiting, a reload replacement's boot and the caller that
 * awaits any of them all use this one value, so none gives up before the start itself does. A process
 * that has already ended fails at once instead (ChatSupervisor.goneWhy, raced by the start), and a
 * start that is only slow is never taken for broken code (SlowStartError).
 */
export const START_BUDGET_MS = 60_000;

/** Why a start ran out of its budget while its process was alive: what the person is told, and the facts
    behind it (§app.chat-processes/supervision, /boot-log). */
export interface SlowStartDetail {
  chatId: string;
  unit: string;
  pid: number | null;
  /** Seconds from "start asked" to the budget running out. */
  seconds: number;
  /** Seconds from the start to the socket's first answer; 0 when it never answered. */
  answeredAfter: number;
  /** The boot step it was in (`stuck in extensions start for 22.0 s`), or null before its first answer. */
  stuck: string | null;
  /** The merge queue's hold at that moment: a step running, and the cores all agents may use together. */
  holding: boolean;
  cores: number | null;
}

/**
 * A start whose process was still alive when the budget ran out: slow, not broken code. It never starts
 * on older code and never reads as a failed reload; the person is told why and can send again.
 */
/**
 * Whether the start's process was using CPU over the last `windowMs` of its wait (SlowStartError's third part): the
 * latest reading grew from one at least that old. null when there is no reading old enough to tell (a short window,
 * or none): never a guess. Pure, for the unit tier.
 */
export function cpuStillUsed(samples: readonly { at: number; secs: number }[], windowMs = 3_000): boolean | null {
  const last = samples.at(-1);
  if (!last) return null;
  for (let i = samples.length - 2; i >= 0; i--) {
    const before = samples[i]!;
    if (last.at - before.at >= windowMs) return last.secs > before.secs;
  }
  return null;
}

export class SlowStartError extends Error {
  constructor(
    message: string,
    readonly detail: SlowStartDetail,
  ) {
    super(message);
    this.name = "SlowStartError";
  }
}
