// The frame's lightweight declaration helpers (shared/settings/decl-runtime.ts, item 174) behave exactly as
// declare.ts's own helpers over every declared setting, action and fact (the frame imports decl-runtime instead of
// declare.ts so declare.ts's validation and constants stay off the frame path).
import assert from "node:assert/strict";
import { test } from "node:test";
import * as full from "./declare";
import * as lite from "./decl-runtime";
import { SETTINGS } from "./index";

test("decl-runtime's helpers agree with declare.ts's over every declaration (isSetting, isAction, isFact, placesOf)", () => {
  const all = [...Object.values(SETTINGS)];
  assert.ok(all.length > 100, `expected every declared setting, got ${all.length}`);
  for (const d of all) {
    assert.equal(lite.isSetting(d), full.isSetting(d), `${d.id}: isSetting`);
    assert.equal(lite.isAction(d), full.isAction(d), `${d.id}: isAction`);
    assert.equal(lite.isFact(d), full.isFact(d), `${d.id}: isFact`);
    assert.deepEqual(lite.placesOf(d), full.placesOf(d), `${d.id}: placesOf`);
  }
});

test("decl-runtime's variantOf, conditionValue and searchLabelOf agree with declare.ts's", () => {
  for (const v of [null, 3, "x", ["a"], { via: { nodeId: "n" } }, { a: 1, b: 2 }, { self: "funnel" }]) {
    assert.deepEqual(lite.variantOf(v), full.variantOf(v), `variantOf(${JSON.stringify(v)})`);
    for (const variant of [undefined, true] as const) {
      const c = { setting: "x.y", equals: 1, because: "why", ...(variant ? { variant } : {}) } as never;
      assert.deepEqual(lite.conditionValue(c, v), full.conditionValue(c, v));
    }
  }
  for (const d of [{ label: "A" }, { label: "A", searchLabel: "B" }]) {
    assert.equal(lite.searchLabelOf(d), full.searchLabelOf(d));
  }
});
