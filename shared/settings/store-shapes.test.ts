// The lightweight store shapes the Settings frame and shared page read must match the full STORES table: same ids,
// places, sync categories, single-value flags and pagesOnly text; a store added or changed in one fails here.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STORES, STORE_IDS } from "./stores";
import { STORE_SHAPES } from "./store-shapes";

test("store-shapes: every STORES entry has the same shape, and no extra shape exists", () => {
  assert.deepEqual(Object.keys(STORE_SHAPES).sort(), [...STORE_IDS].sort(), "the same store ids");
  for (const id of STORE_IDS) {
    const full = STORES[id] as { place: string; single?: boolean; pagesOnly?: string; sync?: { category: string } };
    const shape = STORE_SHAPES[id] as { place: string; single?: boolean; pagesOnly?: string; sync?: { category: string } };
    assert.equal(shape.place, full.place, `${id}: place`);
    assert.equal(shape.single, full.single, `${id}: single`);
    assert.equal(shape.pagesOnly, full.pagesOnly, `${id}: pagesOnly`);
    assert.equal(shape.sync?.category, full.sync?.category, `${id}: sync category`);
  }
});
