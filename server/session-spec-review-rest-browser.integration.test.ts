// The end check as a review of each promise, played whole on a throwaway Sova server in Chrome; only the model is scripted.
// The jobs are in session-spec-review-rest.test.helper.ts.
import { test } from "node:test";
import { runHarness } from "./session-spec-run-harness.test.helper";
import { aboutAnother, onlySimple, ownWords, queueTurn, switchedOff, twoDrafts } from "./session-spec-review-rest.test.helper";

const h = runHarness();
test("the user's own words never count as the list's structure", { timeout: 300_000 }, () => ownWords(h.t));
test("End review switched off with a difference on record: it still shows, and asks at once", { timeout: 300_000 }, () => switchedOff(h.t));
test("two drafts in one worktree: one mark, refused while either has no review", { timeout: 300_000 }, () => twoDrafts(h.t));
test("only simple differences, mended before anybody was asked; the mark taken back and given again", { timeout: 300_000 }, () => onlySimple(h.t));
test("a difference about a promise the work doesn't change is kept on the area", { timeout: 300_000 }, () => aboutAnother(h.t));
test("End review switched while nobody types: a turn the merge queue starts is told", { timeout: 300_000 }, () => queueTurn(h.t));
