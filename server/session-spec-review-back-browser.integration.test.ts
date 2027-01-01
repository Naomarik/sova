// The end check as a review of each promise, played whole on a throwaway Sova server in Chrome; only the model is scripted.
// The jobs are in session-spec-review-back.test.helper.ts.
import { test } from "node:test";
import { filesGone, takenBack } from "./session-spec-review-back.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness();
test("a done mark taken back stays so in a chat that goes back to before that; one given later counts", { timeout: 300_000 }, () => takenBack(h.t));
test("the agreed list deleted after the review, or draft.json deleted or unusable: no mark until it is back, and no promise asks for another review", { timeout: 300_000 }, () => filesGone(h.t));
