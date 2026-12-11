import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReadinessState, SessionReadiness } from "../../shared/protocol";
import { afterMergeLines, branchStatusLine, readinessBadge, readinessTitle, readinessWord, treeWord } from "./readiness";
import { readinessChip, readinessReason } from "./worktrees";

const r = (over: Partial<SessionReadiness>): SessionReadiness => ({ trees: [{ path: "/wt/a", branch: "feat/a", state: "merged" }], since: 1, ...over });

test("the muted badge carries only a restart: a merge's follow-up is never a badge, only a line of the title", () => {
  assert.equal(readinessBadge(r({ badge: "restart" })), "restart pending");
  assert.equal(readinessBadge(r({ badge: "restart", followUps: 1, followUp: { weight: "small", cue: "x" } })), "restart pending");
  const followUp = { weight: "significant", cue: "wire the retry" } as const;
  for (const value of [undefined, r({}), r({ badge: "merged" }), r({ badge: "merged", followUps: 1, followUp }), r({ badge: "merged", followUps: 2 }), r({ badge: "merged", cleanup: 3 }), r({ badge: "ready" }), r({ badge: "waiting" })])
    assert.equal(readinessBadge(value), null);
  assert.deepEqual(afterMergeLines(r({ badge: "merged", followUps: 1, followUp })), ["Open work (significant): wire the retry"]);
});

test("every ordinary state has its word", () => {
  const states: ReadinessState[] = ["merged", "stale", "in-progress", "blocked", "ready", "waiting-approval", "removed"];
  for (const state of states) assert.ok(readinessWord(state));
});

test("a tree's title word: the chat's mark first, never ready without it", () => {
  const t = { path: "/w", branch: "b", state: "ready" as const };
  assert.equal(treeWord(t), "not marked done");
  assert.equal(treeWord({ ...t, state: "waiting-approval" }), "not marked done");
  assert.equal(treeWord({ ...t, landing: { state: "ready", commit: "c" } }), "ready to land");
  assert.equal(treeWord({ ...t, landing: { state: "specs", commit: "c" } }), "landing specs");
  assert.equal(treeWord({ ...t, done: true }), "done");
  assert.equal(treeWord({ ...t, state: "in-progress" }), "in progress");
  // Marked, something still holds it: never in progress or not marked done.
  const mark = { commit: "c", at: 1 };
  assert.equal(treeWord({ ...t, state: "in-progress", mark, markHeld: { kind: "uncommitted", why: "1 uncommitted file" } }), "marked done · can't land yet");
  assert.equal(treeWord({ ...t, mark, markHeld: { kind: "docs", why: "" } }), "marked done · checking its docs");
});

test("titles retain every ordinary follow-up and ignore legacy spec observations", () => {
  const value = r({ trees: [{ path: "/wt/a", branch: "feat/a", state: "merged", why: "still tracked active" }, { path: "/wt/b", branch: "feat/b", state: "in-progress", why: "uncommitted changes" }], restartPending: true, pushPending: true, cleanup: 1, followUp: { weight: "small", cue: "groups don't nest" } });
  const expected = ["feat/a: merged, still tracked active", "feat/b: in progress, uncommitted changes", "A merge changed the server since it started: restart it to run the new code.", "The merge isn't pushed yet.", "1 merged worktree is still tracked active.", "Open work (small): groups don't nest"].join("\n");
  assert.equal(readinessTitle(value), expected);
  const legacy = { ...value, specObservations: { state: "incomplete", items: [], reasons: ["fixture"] } };
  assert.equal(readinessTitle(legacy), expected, "old wire data must not revive the removed display");
  assert.deepEqual(afterMergeLines(legacy), afterMergeLines(value));
  assert.deepEqual(afterMergeLines(value), expected.split("\n").slice(2), "what follows a merge: the title's last lines");
  assert.deepEqual(afterMergeLines(undefined), []);
  assert.equal(readinessBadge(legacy), readinessBadge(value));
  assert.equal(readinessTitle(undefined), null);
});

test("Session tab chips and visible reasons remain ordinary readiness", () => {
  assert.equal(readinessChip({}), null);
  assert.equal(readinessChip({ readiness: { path: "/p", branch: "b", state: "merged" } }), null);
  assert.deepEqual(readinessChip({ readiness: { path: "/p", branch: "b", state: "ready", why: "checks passed" } }), { label: "Not marked done", tone: "neutral", title: "Its chat hasn't marked it done. Checks passed." });
  assert.equal(readinessChip({ readiness: { path: "/p", branch: "b", state: "waiting-approval" } })?.label, "Not marked done");
  assert.equal(readinessChip({ readiness: { path: "/p", branch: "b", state: "stale", why: "merged, with uncommitted changes" } })?.title, "Merged, with uncommitted changes.");
  assert.equal(readinessReason({ readiness: { path: "/p", branch: "b", state: "ready", why: "checks passed", reason: "Ready to merge · checks passed · 19 commits ahead" } }), "Ready to merge · checks passed · 19 commits ahead");
  assert.equal(readinessReason({ readiness: { path: "/p", branch: "b", state: "blocked", why: "2 open questions" } }), "Blocked · 2 open questions");
  assert.equal(readinessReason({ readiness: { path: "/p", branch: "b", state: "merged", why: "still tracked active" } }), "Merged · still tracked active");
  assert.equal(readinessReason({ readiness: { path: "/p", branch: "b", state: "ready" } }), null);
  assert.equal(readinessReason({}), null);
});

test("the branch status line: merged, pushed, live, spec; first in the badge's title", () => {
  assert.equal(branchStatusLine(undefined), null);
  assert.equal(branchStatusLine({ branch: "feat/x", commit: "a1b2c3d", pushed: true, live: true, specDrafts: 0 }), "feat/x: merged a1b2c3d · pushed · live · spec promoted");
  assert.equal(branchStatusLine({ branch: "feat/x", commit: "a1b2c3d", pushed: false, live: false, specDrafts: 2 }), "feat/x: merged a1b2c3d · not pushed · restart owed · 2 spec drafts not promoted");
  assert.equal(branchStatusLine({ branch: "feat/x", commit: "a1b2c3d", live: true }), "feat/x: merged a1b2c3d · live", "no origin, no drafts folder: those parts are left out");
  const title = readinessTitle({ trees: [{ path: "/w", branch: "feat/x", state: "merged" }], since: 1, badge: "merged", branch: "feat/x", status: { branch: "feat/x", commit: "a1b2c3d", live: true } });
  assert.equal(title?.split("\n")[0], "feat/x: merged a1b2c3d · live");
});
