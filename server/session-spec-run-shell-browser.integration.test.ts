// The Spec tab beside work whose promises are changed only by shell commands, so none of it is on the chat's record: from the
// list to a chat opened again after its worktree went. Set up like session-spec-run-browser. Chrome or Chromium must be installed.
import { test } from "node:test";
import type { Landed } from "./session-spec-run-acts.test.helper";
import { byShell, byShellReopened, keptInPieces, largeWork, queueChatIsOpen, unreadable } from "./session-spec-run-shell.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness();
let landed: Landed;

test("promises changed only by shell are all in the tab, in the draft's own words, up to the landing", { timeout: 200_000 }, async () => { landed = await byShell(h.t); });
test("and are all there, landed, once the worktree went and the server restarted", { timeout: 90_000 }, async () => {
  await queueChatIsOpen(h.t, landed);
  await h.s.restart();
  await byShellReopened(h.t, landed);
});
test("40 promises written by a worker's shell, 12 reports and a promise of 12 KB, through a compaction, a rewind and the landing", { timeout: 200_000 }, () => largeWork(h.t));
test("what is kept turn by turn, a rewind between, is one whole once the draft is gone", { timeout: 90_000 }, () => keptInPieces(h.t));
test("a draft that can't be read is like one that is gone: no older words as the words now", { timeout: 90_000 }, () => unreadable(h.t));
