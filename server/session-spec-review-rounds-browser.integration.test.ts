// The end check as a review of each promise, played whole on a throwaway Sova server in Chrome; only the model is scripted.
// The jobs are in session-spec-review-rounds.test.helper.ts.
import { test } from "node:test";
import { landedUnmarked, lateWords, secondRound, stale, twoReadings } from "./session-spec-review-rounds.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness(), restart = async () => { await h.s.restart(); };
test("a fix that fails once: a second round of the same difference, beside a new one", { timeout: 480_000 }, () => secondRound(h.t, restart));
test("words out of date ask at once; a dropped question does too; what was built otherwise asks from the mark", { timeout: 480_000 }, () => stale(h.t, restart));
test("landed without a mark: what was built otherwise asks from the landing", { timeout: 240_000 }, () => landedUnmarked(h.t));
test("the card changes between the tab's two readings: it reads again, and no question stands beside another's state", { timeout: 240_000 }, () => twoReadings(h.t));
test("words the server gave before the card changed arrive after it: they never stand beside the new card's states", { timeout: 240_000 }, () => lateWords(h.t));
