// Run: pnpm test -- src/lib/antigravity-refresh.test.ts
// Settings → Experimental's Antigravity switch and the model menu (§app.antigravity-provider/switch): after a save
// that changes the switch, the browser reads the model list again at once and, when it was turned on, 5 seconds
// later. `antigravitySaved` holds the words and timings; its reactive watch is src/lib/antigravity-refresh.browser.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ANTIGRAVITY_RETRY_MS, antigravitySaved, type AntigravityRefreshIo } from "./antigravity-refresh";

function harness() {
  const notes: boolean[] = [];
  const reloads: number[] = [];
  const later: { fn: () => void; ms: number }[] = [];
  let n = 0;
  const io: AntigravityRefreshIo = {
    note: (on) => notes.push(on),
    reload: async () => {
      reloads.push(++n);
      return [];
    },
    later: (fn, ms) => void later.push({ fn, ms }),
  };
  return { notes, reloads, later, io };
}

test("antigravitySaved: a first read only notes the value, never refreshing the model list", () => {
  const h = harness();
  antigravitySaved(undefined, false, h.io);
  antigravitySaved(undefined, true, h.io);
  assert.deepEqual(h.notes, [false, true]);
  assert.deepEqual(h.reloads, [], "loading the form reads nothing again");
  assert.equal(h.later.length, 0, "and schedules no later read");
});

test("antigravitySaved: unchanged value only notes; turned on reads now and again 5 s later; turned off reads now once", () => {
  const h = harness();
  antigravitySaved(false, false, h.io);
  assert.deepEqual(h.notes, [false]);
  assert.deepEqual(h.reloads, []);
  assert.equal(h.later.length, 0);

  antigravitySaved(false, true, h.io);
  assert.deepEqual(h.notes, [false, true]);
  assert.deepEqual(h.reloads, [1], "turned on: read at once");
  assert.equal(h.later.length, 1, "and one later read is scheduled");
  assert.equal(h.later[0]!.ms, ANTIGRAVITY_RETRY_MS);
  assert.equal(ANTIGRAVITY_RETRY_MS, 5_000);
  h.later[0]!.fn();
  assert.deepEqual(h.reloads, [1, 2], "the later read happens when its time comes");

  const off = harness();
  antigravitySaved(true, false, off.io);
  assert.deepEqual(off.notes, [false]);
  assert.deepEqual(off.reloads, [1], "turned off: read at once");
  assert.equal(off.later.length, 0, "turned off: no later read");
  assert.deepEqual(off.notes, [false], "and the browser's own Antigravity checks hear the saved value");
});
