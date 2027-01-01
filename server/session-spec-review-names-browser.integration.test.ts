// The end check as a review of each promise, played whole on a throwaway Sova server in Chrome; only the model is scripted.
// The jobs are in session-spec-review-names.test.helper.ts.
import { test } from "node:test";
import { runHarness } from "./session-spec-run-harness.test.helper";
import { byHand, earlierAnswered, namedCheck, onMaster, twoProjects } from "./session-spec-review-names.test.helper";

const h = runHarness(), restart = async () => { await h.s.restart(); };
test("workers called check and division: each report is its worker's, nothing is taken for a check or a division", { timeout: 480_000 }, () => namedCheck(h.t, restart));
test("one chat, two projects with the same promises, branch and draft: neither moves the other", { timeout: 480_000 }, () => twoProjects(h.t, restart));
test("an earlier work's questions answered after its folder and name were used again", { timeout: 480_000 }, () => earlierAnswered(h.t, restart));
test("work finished in the project's own folder reads landed by its own landing, and stays so", { timeout: 480_000 }, () => onMaster(h.t, restart));
test("a merge by hand with no receipt certifies nothing", { timeout: 480_000 }, () => byHand(h.t));
