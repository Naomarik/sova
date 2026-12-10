import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { approvedAfterWords, byLandOrder, heldByWords, heldRemovedWords, heldWaitingHead, holdingCardWords, holdingWords, landRank, landsWords, orderConfirmLine, orderLine, orderMark, UNTIL_LANDS } from "./land-order";

describe("land order words", () => {
  test("a place says its ordinal and the branch before it", () => {
    assert.equal(landsWords({ place: 2, after: "feat/a" }), "Lands 2nd · after feat/a");
    assert.equal(landsWords({ place: 1 }), "Lands 1st");
    assert.equal(landsWords({ place: 13, after: "x" }), "Lands 13th · after x");
  });
  test("no place, no words: a landed or removed branch shows no stale place", () => {
    assert.equal(landsWords(undefined), null);
    assert.equal(landsWords({ place: 0 }), null);
  });
  test("held line words: Holding, never Held; every sentence ends the same way", () => {
    assert.equal(heldByWords("feat/a"), "starts once feat/a lands or you remove it");
    assert.equal(heldWaitingHead(3, "feat/a"), "Waiting · 3 · holding for feat/a");
    assert.equal(approvedAfterWords(1), "1 approved after it waits");
    assert.equal(approvedAfterWords(2), "2 approved after it wait");
    assert.equal(holdingWords(2), "Holding: 2 approved after it wait");
    assert.equal(holdingCardWords(2), "Holding: 2 approved after it wait until it lands or you remove it.");
    assert.equal(heldRemovedWords("feat/a", "feat/b"), "Removed feat/a from the merge queue. feat/b starts next.");
    assert.equal(heldRemovedWords("feat/a", undefined), "Removed feat/a from the merge queue.");
    for (const w of [heldByWords("x"), heldWaitingHead(2, "x"), holdingWords(2), holdingCardWords(2), orderConfirmLine(true), orderConfirmLine(true, true)]) assert.doesNotMatch(w, /\bHeld\b|is removed/, w);
    for (const w of [holdingCardWords(2), orderConfirmLine(true), orderConfirmLine(true, true)]) assert.ok(w.includes(UNTIL_LANDS), w);
  });
  test("the order mark: strict, a set in order (each one strict, so it says so), a set in any order, plain", () => {
    assert.equal(orderMark({ order: "strict" }), "Strict order");
    assert.equal(orderMark({ order: "strict", set: { id: "s", order: "in-order", place: 2, size: 3 } }), "Strict order · In order · 2 of 3");
    // An in-order set's entry is strict even where its facts leave the order out.
    assert.equal(orderMark({ set: { id: "s", order: "in-order", place: 1, size: 2 } }), "Strict order · In order · 1 of 2");
    assert.equal(orderMark({ order: "strict", set: { id: "s", order: "any", place: 1, size: 3 } }), "Strict order · Any order · 3 together");
    assert.equal(orderMark({ set: { id: "s", order: "any", place: 1, size: 2 } }), "Any order · 2 together");
    assert.equal(orderMark({}), null);
  });
  test("the order line: the place, the order mark, then what a strict branch holds; not only while it holds", () => {
    const set = { id: "s", order: "in-order" as const, place: 1, size: 2 };
    assert.equal(orderLine({ state: "queued", lands: { place: 2, after: "fix/now" }, order: "strict", set }), "Lands 2nd · after fix/now · Strict order · In order · 1 of 2");
    assert.equal(orderLine({ state: "with-chat", lands: { place: 1 }, order: "strict", holding: 2 }), "Lands 1st · Strict order · Holding: 2 approved after it wait");
    assert.equal(orderLine({ state: "landed", order: "strict", set }), null);
  });
  test("the confirm's order line names the order this Land uses", () => {
    assert.equal(orderConfirmLine(true), "Strict order: nothing approved after it starts until it lands or you remove it.");
    assert.equal(orderConfirmLine(false), "If it needs a fix, the branches behind it go first.");
    assert.ok(orderConfirmLine(true, true).includes("keeps its place"));
  });
});

describe("sorting by land order", () => {
  test("checking first, then the held branch, then each place; the rest keep their order after", () => {
    const rows = [
      { b: "landed", state: "landed" },
      { b: "third", state: "queued", lands: { place: 3 } },
      { b: "held", state: "with-chat", holding: 2 },
      { b: "ready", state: "ready" },
      { b: "second", state: "queued", lands: { place: 2 } },
      { b: "checking", state: "checking", lands: { place: 1 } },
    ];
    assert.deepEqual(byLandOrder(rows, (r) => r).map((r) => r.b), ["checking", "held", "second", "third", "landed", "ready"]);
  });
  test("a row with no facts is unranked; ranks: checking 0, place n, holding between", () => {
    assert.deepEqual(byLandOrder([1, 2, 3], () => undefined), [1, 2, 3]);
    assert.equal(landRank({ state: "checking" }), 0);
    assert.equal(landRank({ state: "queued", lands: { place: 4 } }), 4);
    assert.equal(landRank({ state: "conflict", holding: 1 }), 0.5);
    assert.equal(landRank({ state: "needs-fix" }), null);
  });
});
