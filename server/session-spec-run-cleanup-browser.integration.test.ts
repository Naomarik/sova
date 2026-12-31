// Work that is cleaned up and gone on with: landed with a difference open, its worktree removed, then answered and landed again,
// under the first work's names or new ones; and what the step line says when a part of a draft, or all of it, goes. Each dot
// stays as it was (§app.subagents-pane/spec-tab-work, -kept). Apart from session-spec-run-optional-browser, which has what
// becomes of the differences while the worktree stands, so neither nears the runner's limit. The same server, model and
// project as session-spec-run-browser. Chrome or Chromium must be installed.
import { test } from "node:test";
import { asOldCopies, goneBeforeCheck, partsGone } from "./session-spec-run-cleanup.test.helper";
import { acceptedAfterCleanup, acceptedElsewhere, changedAfterCleanup, changedElsewhere, changedUnlisted, earlierStaysOpen, openedAgain, type Reopen } from "./session-spec-run-optional.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness(), left: Reopen[] = [];
const journey = (name: string, act: (t: typeof h.t) => Promise<Reopen>) => test(name, { timeout: 180_000 }, async () => { h.t.log?.(`--- ${name}`); left.push(await act(h.t)); });

journey("a part of the draft deleted, emptied or unreadable, then the folder file by file: no dot changes and the block never leaves", partsGone);
journey("removed before any check: Built alone has a dash", goneBeforeCheck);
journey("landed with one open and cleaned up, then accepted: the wording lands from the same folder, branch and draft name, used again", acceptedAfterCleanup);
journey("the same from a branch and a folder of another name", acceptedElsewhere);
journey("the same with a change: fixed and checked again there", changedAfterCleanup);
journey("the same with a change, the new draft with no agreed list of its own", changedUnlisted);
journey("the same with a change, nothing's name used again: the first block stays landed and tells of it, the follow-up has its own", changedElsewhere);
test("the earlier work's line, opened, stays so through a restart, and moves nothing beside it", { timeout: 120_000 }, () => earlierStaysOpen(h.t, left.find((was) => was.name === "changed-later")!, () => h.s.restart()));
test("each of them opened again after its worktree went and the server restarted", { timeout: 240_000 }, async () => {
  for (const was of left) await openedAgain(h.t, was);
});
test("a chat saved before its copies said more: what they do say stays ticked", { timeout: 60_000 }, () => asOldCopies(h.t, left[0]!));
