// The frame's lightweight declaration helpers (shared/settings/decl-runtime.ts, item 174) behave exactly as
// declare.ts's own helpers over every declared setting, action and fact (the frame imports decl-runtime instead of
// declare.ts so declare.ts's validation and constants stay off the frame path).
import assert from "node:assert/strict";
import { test } from "node:test";
import * as full from "./declare";
import * as lite from "./decl-runtime";
import { SETTINGS, settingsList } from "./index";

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

test("item 176: the runtime builders return the same objects declare.ts's validating factories build, over every declaration, and do no validation", async () => {
  const all = settingsList();
  assert.ok(all.length > 100, `expected every declared setting, action and fact, got ${all.length}`);
  for (const d of all) {
    const builtLite = lite.isSetting(d) ? lite.setting(d as never) : lite.isAction(d) ? lite.action(d as never) : lite.fact(d as never);
    const builtFull = full.isSetting(d) ? full.setting(d as never) : full.isAction(d) ? full.action(d as never) : full.fact(d as never);
    assert.deepEqual(builtLite, d, `${d.id}: the runtime builder rebuilt the same object`);
    assert.deepEqual(builtFull, d, `${d.id}: declare.ts's validating factory built the same object`);
    assert.ok(Object.isFrozen(builtLite) && Object.isFrozen(builtFull), `${d.id}: both freeze their object`);
  }
  // declare.ts still refuses a bad spec; the runtime builder does no validation (declare.ts's validation runs in tests).
  const bad = { id: "nope", kind: "switch", label: "", default: false, store: "nowhere", key: "x", save: "staged", followers: [] };
  assert.throws(() => full.setting(bad as never), /settings: "nope" isn't a declaration id/);
  const built = lite.setting(bad as never);
  assert.equal(built.id, "nope", "the runtime builder validates nothing; the test above validates every real declaration");
  assert.equal((lite.screen("alignment" as never, { x: 1 } as never) as { x?: number }).x, 1, "the runtime screen() checks no key; declare.ts's screen() does");
});
