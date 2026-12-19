// Run: pnpm test -- src/lib/antigravity-refresh.browser.test.ts
// The reactive half of src/lib/antigravity-refresh.ts (Solid's browser build): watchAntigravity follows the form's
// saved accessor, so the model list is read again only after a save that changes Antigravity.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createSignal } from "solid-js";
import { watchAntigravity, type AntigravityRefreshIo } from "./antigravity-refresh";

test("watchAntigravity follows the form's saved accessor: load notes only, each change refreshes as antigravitySaved says", () => {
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
  const [saved, setSaved] = createSignal<boolean | undefined>(undefined);
  watchAntigravity(saved, io);
  assert.deepEqual(notes, [], "nothing is read before the form loads");

  setSaved(false);
  assert.deepEqual(notes, [false], "the load notes the saved value");
  assert.deepEqual(reloads, []);
  assert.equal(later.length, 0);

  setSaved(true);
  assert.deepEqual(notes, [false, true]);
  assert.deepEqual(reloads, [1]);
  assert.equal(later.length, 1);
  later[0]!.fn();
  assert.deepEqual(reloads, [1, 2]);

  setSaved(false);
  assert.deepEqual(reloads, [1, 2, 3]);
  assert.equal(later.length, 1, "turning off schedules nothing later");

  setSaved(undefined);
  assert.deepEqual(notes, [false, true, false], "closing forgets the value quietly");
  setSaved(true);
  assert.deepEqual(reloads, [1, 2, 3], "a reopened form's first read is only noted, never a change");
});
