// What becomes of the differences after a piece of work is marked done: accepted, changed or none at all, before a landing,
// across it or after it. Those left open, a second round, cards off and a name used again are in session-spec-review-*; what
// cleans up in between is in session-spec-run-cleanup-browser. Set up like session-spec-run-browser. Chrome or Chromium must be installed.
import { test } from "node:test";
import { acceptedAfter, allAccepted, fixedWhileQueued, landedMeanwhile, type Left, noDifferences, reportedBy } from "./session-spec-run-optional.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness(), left: Left[] = [];
const journey = (name: string, act: (t: typeof h.t) => Promise<Left>) => test(name, { timeout: 180_000 }, async () => { left.push(await act(h.t)); });

journey("all accepted: nothing is left to fix, so only Differences stands, in front of Landed", allAccepted);
journey("no difference is left, a simple one mended before any card: no optional step at all", noDifferences);
journey("landed before the change is done: it is finished after the landing", landedMeanwhile);
journey("a change made while the landing waits in line changes no promise, so what was approved lands", fixedWhileQueued);
journey("accepted after the landing: its record lands with Land, with no new mark", acceptedAfter);
test("each of them opened again after its worktree went and the server restarted", { timeout: 240_000 }, async () => {
  await h.s.restart();
  for (const { work, last, more } of left) await work.again(last, async () => {}, more);
});
test("a review that asks: its place in the chat, its reviewer's name where there is none, and in the reviewer's own tab the review", { timeout: 180_000 }, () => reportedBy(h.t, ["spec", "align"], "reported", "fare"));
test("the same with alignment cards off", { timeout: 180_000 }, () => reportedBy(h.t, ["spec"], "reported-off", "route"));
