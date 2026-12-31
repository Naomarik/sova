// The rarer ways differences go after a piece of work is marked done: a landing in the middle of a change, a second round, a
// change made while the landing waits, words alone, alignment cards off, and a chat on the older procedure (§tools.spec-agreed/differences-card, §app.subagents-pane/spec-tab-work). The same server, model and project as
// session-spec-run-browser; the journeys are in session-spec-run-optional.test.helper.ts. Chrome or Chromium must be installed.
import { test } from "node:test";
import { acceptedAfter, cardsOff, fixedWhileQueued, landedMeanwhile, oldProcedure, openedAgain, type Reopen, secondRound } from "./session-spec-run-optional.test.helper";
import { cardsOffPartsGone } from "./session-spec-run-cleanup.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness(), left: Reopen[] = [];
const journey = (name: string, act: (t: typeof h.t) => Promise<Reopen>) => test(name, { timeout: 180_000 }, async () => { h.t.log?.(`--- ${name}`); left.push(await act(h.t)); });

journey("landed before the change is done: it is finished after the landing", landedMeanwhile);
journey("a second round on one promise: the new question takes the first one's place", secondRound);
journey("a change made while the landing waits in line changes no promise, so what was approved lands", fixedWhileQueued);
journey("accepted after the landing: a change of words alone lands with Land, with no new mark", acceptedAfter);
journey("cards off: the tab links to the one reply that has the differences, in every state", cardsOff);
journey("cards off, the check's report or its folder going: the way to that reply stays", cardsOffPartsGone);
journey("a chat on the older procedure, its card open and nothing marked", oldProcedure);
test("each of them opened again after its worktree went and the server restarted", { timeout: 240_000 }, async () => {
  await h.s.restart();
  for (const was of left) await openedAgain(h.t, was);
});
