import assert from "node:assert/strict";
import { test } from "node:test";
import { heldOffset, LAND_EDGE_PX, landingOffset, placeOfRow } from "./jump-reveal";

const none = () => undefined;

test("a row is found where it is, never as another row of its entry while it is itself held", () => {
  const shown = ["u1", "a1:0", null, "a1:3", "r1"];
  const hidden = ["a1:1", "a1:2", "r2"];
  assert.deepEqual(placeOfRow("a1:3", shown, hidden, none), { in: "shown", id: "a1:3", at: 3 });
  // The reply's text (a1:0) is shown: the hidden step beside it is still the hidden one.
  assert.deepEqual(placeOfRow("a1:1", shown, hidden, none), { in: "hidden", id: "a1:1" });
  assert.deepEqual(placeOfRow("r2", shown, hidden, none), { in: "hidden", id: "r2" });
  // An entry id: its first row. A block the entry doesn't draw: its entry's first row, shown before hidden.
  assert.deepEqual(placeOfRow("a1", shown, hidden, none), { in: "shown", id: "a1:0", at: 1 });
  assert.deepEqual(placeOfRow("a1:9", shown, hidden, none), { in: "shown", id: "a1:0", at: 1 });
  // An entry with only hidden rows; ids that merely start alike; nothing at all.
  assert.deepEqual(placeOfRow("a1:9", ["u1"], hidden, none), { in: "hidden", id: "a1:1" });
  assert.equal(placeOfRow("a", shown, hidden, none), null);
  assert.equal(placeOfRow("a1:1", ["u1", "a10:1"], [], none), null);
});

test("only the folded run that holds the row is named, a run's first step included", () => {
  const runs: Record<string, string> = { "a1:0": "a1:0", "a1:1": "a1:0", "a2:0": "a2:0" };
  const shown = ["a1:0", "a1:1", "u2", "a2:0"];
  const folded = (keys: string[]) => (id: string) => (keys.includes(runs[id]!) ? runs[id] : undefined);
  assert.deepEqual(placeOfRow("a1:1", shown, [], folded(["a1:0", "a2:0"])), { in: "shown", id: "a1:1", at: 1, unfold: "a1:0" });
  assert.deepEqual(placeOfRow("a1:0", shown, [], folded(["a1:0"])), { in: "shown", id: "a1:0", at: 0, unfold: "a1:0" });
  assert.deepEqual(placeOfRow("a1:1", shown, [], folded(["a2:0"])), { in: "shown", id: "a1:1", at: 1 });
});

test("whatever its height, before and after it grows, a landing shows its top, and all of it when the view can", () => {
  for (const view of [300, 844, 1000])
    for (const h0 of [0, 40, 160, view - 33, view, view * 3])
      for (const h1 of [0, 40, 160, view - 33, view, view * 3]) {
        const at = landingOffset(h0, view);
        const held = heldOffset(at, h1, view);
        for (const [offset, h] of [[at, h0], [held, h1]] as const) {
          assert.ok(offset >= LAND_EDGE_PX && offset < view, `${h} in ${view}: its top at ${offset}`);
          if (h + 2 * LAND_EDGE_PX <= view) assert.ok(offset + h <= view - LAND_EDGE_PX, `${h} in ${view}: cut at the bottom from ${offset}`);
          else assert.equal(offset, LAND_EDGE_PX, `${h} in ${view}: a tall one goes by its top`);
        }
        // It stays exactly where it landed unless staying would cut it.
        if (at + h1 <= view - LAND_EDGE_PX) assert.equal(held, at);
      }
  // The first row there is can't come down to the middle, nor to the edge's air: it isn't moved later either.
  assert.equal(heldOffset(4, 100, 600), 4);
  assert.equal(heldOffset(4, 2000, 600), 4);
  // Under a banner over the view's top, a tall one's top is still in sight; what the middle clears stays there.
  assert.equal(heldOffset(landingOffset(2000, 600, 80), 3000, 600, 80), 80 + LAND_EDGE_PX);
  assert.equal(landingOffset(100, 600, 80), 250);
});
