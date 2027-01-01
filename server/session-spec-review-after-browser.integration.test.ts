// The end check as a review of each promise, played whole on a throwaway Sova server in Chrome; only the model is scripted.
// The jobs are in session-spec-review-after.test.helper.ts.
import { test } from "node:test";
import { cardsOff, landedThenChanged, reusedName } from "./session-spec-review-after.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness(), restart = async () => { await h.s.restart(); };
test("alignment cards off: each difference listed and settled as with a card", { timeout: 600_000 }, () => cardsOff(h.t, restart));
test("landed with all left open, then one changed: the project page says so until that lands", { timeout: 480_000 }, () => landedThenChanged(h.t, restart));
test("a follow-up under the same name: the first work keeps its steps and how its differences ended", { timeout: 600_000 }, () => reusedName(h.t, restart));
