// One-shot timers a test fires itself, for code that takes a `timer(fn, ms)` returning its cancel
// (server/pass-scheduler.ts OneShot): what is set, for how long, and whether it still stands.
import assert from "node:assert/strict";

export function fakeTimers() {
  const set: { fn: () => void; ms: number; live: boolean }[] = [];
  return {
    timer: (fn: () => void, ms: number) => {
      const t = { fn, ms, live: true };
      set.push(t);
      return () => void (t.live = false);
    },
    /** The timers still standing. */
    live: () => set.filter((t) => t.live),
    /** Fires the one standing timer (there must be exactly one); its delay. */
    fire(): number {
      const live = set.filter((t) => t.live);
      assert.equal(live.length, 1, `one timer stands (${live.map((t) => t.ms).join(", ")})`);
      live[0]!.live = false;
      live[0]!.fn();
      return live[0]!.ms;
    },
  };
}
