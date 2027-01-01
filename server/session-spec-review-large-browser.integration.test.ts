// The end check as a review of each promise, played whole on a throwaway Sova server in Chrome; only the model is scripted.
// The jobs are in session-spec-review-large.test.helper.ts.
import { test } from "node:test";
import { contradiction, large } from "./session-spec-review-large.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness(), restart = async () => { await h.s.restart(); };
// It lands nothing, and comes first: the other one lands the same promises.
test("two promises of different groups that contradict each other: one is changed, and only what that touches is asked again", { timeout: 480_000 }, () => contradiction(h.t));
test("a review team: eight groups, seven reviewers and a last one, one of whom stops halfway", { timeout: 600_000 }, () => large(h.t, restart));
