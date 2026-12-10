// The timers of a background pass that runs on events, never on a clock (server/attention-signals.ts,
// server/message-labeller.ts): one pass timer at a time, a pass asked for while one runs followed by another, and one
// retry timer per session file at its due time. What a pass does stays with its owner.

/** A one-shot timer; returns its cancel. */
export type OneShot = (fn: () => void, ms: number) => () => void;

/** setTimeout, never keeping the process up. */
export const unrefTimer: OneShot = (fn, ms) => {
  const t = setTimeout(fn, ms);
  t.unref?.();
  return () => clearTimeout(t);
};

export interface PassSchedulerOptions {
  /** Whether passes may be set off now (started). */
  on: () => boolean;
  /** Whether a pass (or a whole-list tick) runs now: a pass asked for meanwhile follows it. */
  busy: () => boolean;
  /** The pass a timer sets off. */
  pass: () => Promise<void>;
  /** The prefix a failed pass is logged with. */
  log: string;
  now: () => number;
  /** A one-shot timer (tests drive it). Default: unrefTimer. */
  timer?: OneShot;
}

export class PassScheduler {
  /** A pass was asked for while one ran: the owner sets off another once it ends. */
  again = false;
  /** The pass a timer set off last (idle). */
  running: Promise<void> = Promise.resolve();
  private passTimer: (() => void) | null = null;
  private readonly retryTimers = new Map<string, { at: number; t: () => void }>();
  constructor(private readonly o: PassSchedulerOptions) {}

  /** A one-shot timer through the owner's (tests) or unrefTimer. */
  later(fn: () => void, ms: number): () => void {
    return (this.o.timer ?? unrefTimer)(fn, ms);
  }

  /** A pass in `ms`; one already set stands, and one asked for while a pass runs follows it (`again`). */
  schedule(ms: number): void {
    if (!this.o.on()) return;
    if (this.o.busy()) {
      this.again = true;
      return;
    }
    if (this.passTimer) return;
    this.passTimer = this.later(() => {
      this.passTimer = null;
      this.running = this.o.pass().catch((err) => console.warn(this.o.log, err instanceof Error ? err.message : String(err)));
    }, ms);
  }

  /** `key` (a session file) looked at again at `at`: `due` runs then. An earlier one already set stands. */
  retryAt(key: string, at: number, due: () => void): void {
    if (!this.o.on()) return;
    const cur = this.retryTimers.get(key);
    if (cur && cur.at <= at) return;
    cur?.t();
    const t = this.later(() => {
      this.retryTimers.delete(key);
      due();
    }, Math.max(0, at - this.o.now()));
    this.retryTimers.set(key, { at, t });
  }

  /** Every retry waiting is cancelled, each key told to `each` first. */
  dropRetries(each?: (key: string) => void): void {
    for (const [key, r] of this.retryTimers) {
      r.t();
      each?.(key);
    }
    this.retryTimers.clear();
  }

  /** The pass timer and every retry cancelled. */
  stop(): void {
    this.passTimer?.();
    this.passTimer = null;
    this.dropRetries();
  }
}
