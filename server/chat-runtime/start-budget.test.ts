// The one start budget's pure rule (al_1 a3): whether a process was still using CPU over the wait. Never a guess:
// with no reading old enough to tell, the answer is null and the old failed start stands.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cpuStillUsed, START_BUDGET_MS } from "./start-budget";

test("the start's one budget is 60 s", () => {
  assert.equal(START_BUDGET_MS, 60_000);
});

test("CPU still used: the last reading grew from one at least the window older; flat is a hang; too short is unknown", () => {
  assert.equal(cpuStillUsed([]), null, "no reading");
  assert.equal(cpuStillUsed([{ at: 0, secs: 1 }]), null, "one reading tells nothing");
  assert.equal(cpuStillUsed([{ at: 0, secs: 1 }, { at: 1_000, secs: 2 }]), null, "a window shorter than 3 s tells nothing");
  assert.equal(cpuStillUsed([{ at: 0, secs: 1 }, { at: 4_000, secs: 1 }]), false, "a burst then a hang: flat over the window");
  assert.equal(cpuStillUsed([{ at: 0, secs: 1 }, { at: 4_000, secs: 1.3 }]), true, "still working");
  // The reading older than the window is the one compared, not the first: a late burst after a long hang is a hang.
  assert.equal(cpuStillUsed([{ at: 0, secs: 0 }, { at: 4_000, secs: 2 }, { at: 8_000, secs: 2 }]), false);
  assert.equal(cpuStillUsed([{ at: 0, secs: 0 }, { at: 4_000, secs: 2 }, { at: 8_000, secs: 2.5 }]), true);
  assert.equal(cpuStillUsed([{ at: 0, secs: 1 }, { at: 4_000, secs: 1 }], 0), false, "a test window of 0 still needs two readings");
  assert.equal(cpuStillUsed([{ at: 0, secs: 1 }, { at: 10, secs: 2 }], 0), true);
});
