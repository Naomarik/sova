// Work that is cleaned up and gone on with: landed with a difference open, its worktree removed, then answered and landed from
// another branch; and what the step line says when a part of a draft, or all of it, goes. Each dot stays as it was. The same
// folder and name used again is session-spec-review-after-browser's. Set up like session-spec-run-browser. Chrome or Chromium must be installed.
import { test } from "node:test";
import { goneBeforeCheck, olderChat, partsGone } from "./session-spec-run-cleanup.test.helper";
import { acceptedElsewhere, changedElsewhere, type Left } from "./session-spec-run-optional.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness(), left: Left[] = [];
const journey = (name: string, act: (t: typeof h.t) => Promise<Left>) => test(name, { timeout: 180_000 }, async () => { left.push(await act(h.t)); });

journey("a part of the draft deleted, emptied or unreadable, then the folder file by file: no dot changes and the block never leaves", partsGone);
journey("removed before any review: what builders recorded stays", goneBeforeCheck);
journey("landed with one open and cleaned up, then accepted: its record lands from another branch", acceptedElsewhere);
journey("the same with a change: the first block stays landed and tells of it, the follow-up has its own", changedElsewhere);
test("each of them opened again after its worktree went and the server restarted", { timeout: 240_000 }, async () => {
  await h.s.restart();
  for (const { work, last, more } of left) await work.again(last, async () => {}, more);
});
test("a chat from before a piece of work had a record: what its copies say stays, and it isn't known whether an answer was applied", { timeout: 120_000 }, () => olderChat(h.t, async () => { await h.s.restart(); }));
