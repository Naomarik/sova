// The end check as a review of each promise, played whole on a throwaway Sova server in Chrome; only the model is scripted.
// The jobs are in session-spec-review-rounds.test.helper.ts.
import { test } from "node:test";
import { landedUnmarked, secondRound, stale } from "./session-spec-review-rounds.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness(), restart = async () => { await h.s.restart(); };
test("a fix that fails once: a second round of the same difference, beside a new one", { timeout: 480_000 }, () => secondRound(h.t, restart));
test("words out of date ask at once; a dropped question does too; what was built otherwise asks from the mark", { timeout: 480_000 }, () => stale(h.t, restart));
test("landed without a mark: what was built otherwise asks from the landing", { timeout: 240_000 }, () => landedUnmarked(h.t));
