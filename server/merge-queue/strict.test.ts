// Strict order's one rule, pure (strict.ts): the barrier, the landing order the screens sort by, who holds whom.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { MergeEntry, MergeEntryState } from "../../shared/merge-queue";
import { HOLDING_STATES, mayStart, permuteSlots, strictBarrier, strictPlan, waitsForWords } from "./strict";

type E = Pick<MergeEntry, "id" | "branch" | "state" | "approval" | "release"> & { seq: number };
const e = (id: string, state: MergeEntryState, rank: number, seq: number, strict = false): E => ({
  id,
  branch: `feat/${id}`,
  state,
  seq,
  approval: { by: "land-button", at: "2026-12-10T00:00:00Z", commit: "c", rank, ...(strict ? { order: "strict" as const } : {}) },
});
const ids = (xs: readonly { id: string }[]) => xs.map((x) => x.id);

describe("strict order", () => {
  test("the holding states are every open state out of line", () => {
    assert.deepEqual([...HOLDING_STATES].sort(), ["behaviour-differs", "conflict", "drafts-changed", "needs-user", "review-flagged", "unattributed", "with-chat"]);
  });

  test("nothing approved after an open strict entry may start; one approved before may (a let-pass fix rejoined at the end)", () => {
    const list = [e("x", "queued", 1, 9), e("s", "with-chat", 2, 2, true), e("y", "queued", 3, 3)];
    const b = strictBarrier(list);
    assert.equal(b, 2);
    assert.equal(mayStart(list[0]!, b), true, "x was approved before s");
    assert.equal(mayStart(list[2]!, b), false, "y was approved after s");
    assert.equal(mayStart({ ...list[2]!, release: "rl_1" }, b), true, "a release's goes");
    const p = strictPlan(list);
    assert.deepEqual(ids(p.order), ["x", "s", "y"]);
    assert.equal(p.heldBy.get("y")?.id, "s");
    assert.equal(p.heldBy.has("x"), false);
    assert.equal(p.holding.get("s"), 1);
    assert.equal(p.held?.holder.id, "s");
    assert.deepEqual(ids(p.held!.waiting), ["y"]);
  });

  test("a strict entry in line holds nothing out of the ordinary: no held line, later ones wait their turn", () => {
    const p = strictPlan([e("c", "checking", 1, 1), e("s", "queued", 2, 2, true), e("y", "queued", 3, 3)]);
    assert.deepEqual(ids(p.order), ["c", "s", "y"]);
    assert.equal(p.held, null);
    assert.equal(p.heldBy.size, 0);
  });

  test("a later-ranked entry put first in line still waits for an earlier strict one (the view and the queue agree)", () => {
    const p = strictPlan([e("s", "queued", 2, 2, true), e("l", "queued", 7, 0)]);
    assert.deepEqual(ids(p.order), ["s", "l"]);
  });

  test("a set in order: each holds the next; the first out of line holds both behind it", () => {
    const p = strictPlan([e("a", "with-chat", 10, 10, true), e("b", "queued", 11, 11, true), e("c", "queued", 12, 12, true)]);
    assert.deepEqual(ids(p.order), ["a", "b", "c"]);
    assert.equal(p.holding.get("a"), 2);
    assert.equal(p.heldBy.get("c")?.id, "a");
  });

  test("let-pass entries out of line hold nothing and have no place; landed ones neither", () => {
    const p = strictPlan([e("f", "with-chat", 1, 1), e("l", "landed", 2, 2, true), e("y", "queued", 3, 3)]);
    assert.deepEqual(ids(p.order), ["y"]);
    assert.equal(p.held, null);
  });

  test("what the held entry waits for, in words", () => {
    assert.equal(waitsForWords({ state: "with-chat", standing: { phase: "with-chat", try: 1, of: 3, why: "x" }, reason: "Integration failed" }), "back with its chat · try 1 of 3 · Integration failed");
    assert.equal(waitsForWords({ state: "conflict" }), "the merge thread is judging a conflict");
    assert.match(waitsForWords({ state: "needs-user" }), /your decision/);
  });

  test("a reorder permutes only the slots the listed entries hold", () => {
    const a = { id: "a", seq: 1, approval: { rank: 1 } };
    const c = { id: "c", seq: 3, approval: { rank: 3 } };
    const m = permuteSlots([a, c], [c, a]);
    assert.deepEqual(m.get("c"), { seq: 1, rank: 1 });
    assert.deepEqual(m.get("a"), { seq: 3, rank: 3 });
  });
});
