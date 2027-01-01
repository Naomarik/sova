// The end check as a review of each promise, played whole on a throwaway Sova server in Chrome; only the model is scripted.
// The jobs are in session-spec-review-edges.test.helper.ts.
import { test } from "node:test";
import { followUp, journeyFinds, removed, uncovered } from "./session-spec-review-edges.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness(), restart = async () => { await h.s.restart(); };
test("what the journey found, mended: the journey is owed again, and a promise put back is ended there", { timeout: 480_000 }, () => journeyFinds(h.t));
test("agreed and in no promise: kept on the area, mended twice, accepted, or landed open", { timeout: 480_000 }, () => uncovered(h.t, restart));
test("promises removed with a difference: an accepted one is settled, an open one moves to the area", { timeout: 480_000 }, () => removed(h.t, restart));
test("later work settles a difference of an earlier one, which says so at once", { timeout: 600_000 }, () => followUp(h.t, restart));
