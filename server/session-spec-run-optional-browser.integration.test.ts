// What becomes of the differences after a piece of work is marked done, whole: left alone, accepted, or changed, before a
// landing or after it, and none at all; the rarer ways are in session-spec-run-optional-more-browser,
// those that clean up in between and come back in session-spec-run-cleanup-browser (§tools.spec-agreed/differences-card, §app.subagents-pane/spec-tab-work). The same server, model and project as
// session-spec-run-browser; the journeys are in session-spec-run-optional.test.helper.ts. Chrome or Chromium must be installed.
import { test } from "node:test";
import { allAccepted, fixedBeforeLanding, goAheadWithSome, ignored, landedThenFixed, noDifferences, openedAgain, type Reopen } from "./session-spec-run-optional.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness(), left: Reopen[] = [];
const journey = (name: string, act: (t: typeof h.t) => Promise<Reopen>) => test(name, { timeout: 180_000 }, async () => { h.t.log?.(`--- ${name}`); left.push(await act(h.t)); });

journey("landed as it is, then answered and fixed: the two optional steps stay after Landed, which never empties", landedThenFixed);
journey("fixed before anything lands: the two stand in front of Landed, and the fixer can't check their own work", fixedBeforeLanding);
journey("all accepted: nothing is left to fix, so only Differences stands, in front of Landed", allAccepted);
journey("no difference is left, a simple one mended before any card: no optional step at all, and no decision asked for meanwhile", noDifferences);
journey("ignored and landed: what is left open stays said, and nothing waits for the user", ignored);
journey("gone ahead with one of two, then the other answered on the same card, all on the page", goAheadWithSome);
test("each of them opened again after its worktree went and the server restarted", { timeout: 240_000 }, async () => {
  await h.s.restart();
  for (const was of left) await openedAgain(h.t, was);
});
