import assert from "node:assert/strict";
import { test } from "node:test";
import type { SpecReviewStatus } from "../../shared/session-spec";
import { reviewHeadline, reviewProgress, reviewRowLabel, reviewTrigger } from "./spec-review";

const status = (patch: Partial<SpecReviewStatus> = {}): SpecReviewStatus => ({
  state: "idle", rows: [], total: 0, passed: 0, ...patch,
});

test("Inputs distinguishes accepted changes, required passes, and outstanding decisions", () => {
  assert.equal(reviewTrigger(status()), undefined);
  const writing = status({ added: 1, edited: 2 });
  assert.equal(reviewTrigger(writing)?.text, "Spec · 1 new · 2 edited");
  assert.equal(reviewTrigger(writing)?.changes, "");
  const review = { ...writing, removed: 1, total: 4, passed: 2 };
  assert.equal(reviewTrigger(status({ ...review, state: "reviewing" }))?.text, "Spec · 2/4 reviewed");
  assert.equal(reviewTrigger(status({ ...review, state: "reviewing" }))?.changes, "1 new · 2 edited · 1 removed");
  assert.equal(reviewTrigger(status({ ...review, state: "blocked", needsDecision: true }))?.text, "Spec · 2/4 reviewed · Needs you");
  assert.equal(reviewTrigger(status({ ...review, state: "blocked" }))?.text, "Spec · 2/4 reviewed · Paused");
});

test("even every review passing doesn't establish completion or a landing", () => {
  for (const total of [0, 1, 530]) {
    const complete = status({ state: "ready", total, passed: total });
    assert.equal(reviewTrigger(complete)?.text, "Spec done");
    assert.equal(reviewTrigger({ ...complete, landed: true })?.text, total ? "Spec · Landed" : "Spec done");
    for (const state of ["requested", "capturing", "blocked", "reviewing", "verified"] as const)
      assert.doesNotMatch(reviewHeadline({ ...complete, state }), /Done|Landed/);
    for (const obstruction of [{ needsDecision: true }, { incomplete: true }, { issues: ["Note missing"] }, { passed: total - 1 }])
      assert.doesNotMatch(reviewHeadline({ ...complete, ...obstruction }), /Done|Landed/);
    for (const partial of [{ incomplete: true }, { passed: total + 1 }, { state: "capturing" as const }])
      assert.equal(reviewProgress({ ...complete, ...partial }), undefined);
  }
});

test("advisory findings and proposals never affect Inputs or conceal unknown required coverage", () => {
  const extra = { rows: [{ id: "extra", state: "blocked" as const, reason: "Wording may be outdated" }], total: 1, passed: 0 };
  for (const state of ["idle", "ready", "reviewing", "blocked"] as const) {
    const s = status({ state, total: 3, passed: 3, edited: 2, removed: 1 });
    assert.deepEqual(reviewTrigger({ ...s, proposals: ["Later"], advisory: extra }), reviewTrigger(s));
    assert.equal(reviewProgress({ ...s, advisory: extra }), reviewProgress(s));
    const unknown = { ...s, incomplete: true, advisory: { ...extra, active: true } };
    assert.deepEqual(reviewTrigger(unknown), { text: "Spec · Coverage unknown", tone: "warn", changes: "" });
    assert.equal(reviewProgress(unknown), undefined);
  }
  assert.equal(reviewRowLabel(extra.rows[0]!, true), "See finding");
});

test("old or carried-over findings never conceal a recheck or missing verification", () => {
  const row = { id: "one", state: "passed" as const, reason: "", history: ["Reviewed before the edit"] };
  assert.equal(reviewRowLabel(row), "Reviewed");
  assert.equal(reviewRowLabel({ ...row, reused: true }), "Carried over");
  for (const reused of [true, false]) {
    assert.equal(reviewRowLabel({ ...row, reused, note: "missing" }), "Note due");
    assert.equal(reviewRowLabel({ ...row, reused, note: "current", state: "expired" }), "Recheck");
  }
});
