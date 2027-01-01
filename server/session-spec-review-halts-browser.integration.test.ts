// The end check where it can't go its usual way, played whole on a throwaway Sova server in Chrome; only the model is
// scripted. The jobs are in session-spec-review-halts.test.helper.ts.
import { test } from "node:test";
import { leaderless, noReviewer, unserved } from "./session-spec-review-halts.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness(), restart = async () => { await h.s.restart(); };
test("no reviewer can be started: the work isn't reviewed and isn't marked; it changes no promise, and is reviewed and marked all the same", { timeout: 300_000 }, () => noReviewer(h.t));
test("a review team whose coordinator is gone: one more reviewer does the rest", { timeout: 480_000 }, () => leaderless(h.t, restart));
test("a project with its merge queue switched off: marked reads Done, and the chat merges it", { timeout: 300_000 }, () => unserved(h.t, restart));
