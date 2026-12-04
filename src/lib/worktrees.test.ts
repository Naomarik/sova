import assert from "node:assert/strict";
import { test } from "node:test";
import { canReviewChanges, mergeNumbers, NO_WORKTREES, readinessChip, readinessReason, worktreeChips, worktreesSummary, worktreeStatus } from "./worktrees";

const merge = { target: "master", sha: "abc1234def", how: "tool" as const, at: 1 };

test("status: recorded merge, dropped, merged elsewhere, active — each says who did what", () => {
  const recorded = worktreeStatus({ status: "merged", merge });
  assert.deepEqual([recorded.label, recorded.detail, recorded.tone], ["Merged", "into master at abc1234", "success"]);
  assert.match(worktreeStatus({ status: "merged", merge: { ...merge, how: "detected" } }).title, /during one of this session's turns/);
  assert.equal(worktreeStatus({ status: "dropped" }).label, "Dropped");
  const elsewhere = worktreeStatus({ status: "active", mergedInto: { target: "main", sha: "0123456789" } });
  assert.deepEqual([elsewhere.label, elsewhere.detail], ["Merged", "into main at 0123456"]);
  assert.match(elsewhere.title, /didn't record the merge/);
  assert.deepEqual(worktreeStatus({ status: "active" }), { label: "Active", tone: "info", title: "Workers of this session may start here." });
});

test("chips: only what is true, in reading order", () => {
  assert.deepEqual(worktreeChips({ exists: true, hasAgentDir: false, runningWorkers: 0 }), []);
  assert.deepEqual(worktreeChips({ exists: false, hasAgentDir: true, runningWorkers: 1 }).map((c) => c.label), ["Removed", ".agent", "1 worker"]);
  assert.equal(worktreeChips({ exists: true, hasAgentDir: false, runningWorkers: 3 })[0]!.label, "3 workers");
});

test("summary and merge numbers", () => {
  assert.equal(worktreesSummary([{ status: "active" }, { status: "dropped" }, { status: "active" }]), "2 active · 1 dropped");
  assert.equal(worktreesSummary([]), NO_WORKTREES);
  assert.equal(NO_WORKTREES, "This session tracks no worktrees.");
  // Every status a row can have is counted, so no non-empty set can read as the empty sentence.
  for (const status of ["active", "merged", "dropped"] as const) assert.notEqual(worktreesSummary([{ status }]), NO_WORKTREES);
  assert.equal(mergeNumbers({ commits: 5, added: 120, removed: 30, fastForward: true }), "5 commits · +120 −30 · fast-forward");
  assert.equal(mergeNumbers({ commits: 1, added: 0, removed: 2, fastForward: false }), "1 commit · +0 −2 · merge commit");
});

test("a worktree tracked active whose folder is gone never reads Active: its chips and the count say what its work came to", () => {
  const gone = (g: "merged" | "unmerged" | "empty" | "unknown") => ({ status: "active" as const, exists: false, hasAgentDir: false, runningWorkers: 0, gone: g });
  const read = (w: ReturnType<typeof gone>) => [worktreeStatus(w).label, worktreeStatus(w).tone, ...worktreeChips(w).map((c) => c.label)];
  assert.deepEqual(read(gone("merged")), ["Landed", "success", "Cleaned up"]);
  assert.deepEqual(read(gone("unmerged")), ["Removed", "warn"]);
  assert.deepEqual(read(gone("unknown")), ["Removed", "warn"]);
  assert.deepEqual(read(gone("empty")), ["Removed", "neutral"]);
  for (const g of ["merged", "unmerged", "empty", "unknown"] as const) assert.notEqual(worktreeStatus(gone(g)).label, "Active");
  // Recorded merged or dropped, folder gone: the status chip stays, the extra chip says what happened.
  assert.deepEqual(worktreeChips({ status: "merged", merge: { target: "master", sha: "abc1234", how: "tool", at: 1 }, exists: false, hasAgentDir: false, runningWorkers: 0 }).map((c) => c.label), ["Cleaned up"]);
  assert.deepEqual(worktreeChips({ status: "dropped", exists: false, hasAgentDir: false, runningWorkers: 0 }).map((c) => c.label), ["Removed"]);
  // No readiness chip for removed: the status chip already says it.
  assert.equal(readinessChip({ readiness: { path: "/w", branch: "b", state: "removed", why: "not merged", reason: "Removed · not merged" } }), null);
  assert.equal(readinessReason({ readiness: { path: "/w", branch: "b", state: "removed", why: "not merged", reason: "Removed · not merged" } }), "Removed · not merged");
  assert.equal(worktreesSummary([{ status: "active" }, { status: "active", gone: "merged" }, { status: "active", gone: "unmerged" }, { status: "dropped" }]), "1 active · 1 merged · 1 removed · 1 dropped");
});

test("readinessChip's tone: never success without the chat's mark; a clean, unmarked branch reads Not marked done", () => {
  const tones = (["ready", "waiting-approval", "in-progress", "blocked", "stale"] as const).map((state) => {
    const chip = readinessChip({ readiness: { path: "/w", branch: "b", state } });
    return [state, chip?.tone, chip?.label];
  });
  assert.deepEqual(tones, [
    ["ready", "neutral", "Not marked done"],
    ["waiting-approval", "neutral", "Not marked done"],
    ["in-progress", "neutral", "In progress"],
    ["blocked", "warn", "Blocked"],
    ["stale", "warn", "Stale"],
  ]);
});

test("Review Changes (§chat.changes/entry): none on a branch with no commits; commits that cancel out keep it", () => {
  const row = { status: "active" as const, exists: true };
  const empty = { ...row, readiness: { path: "/w", branch: "b", state: "in-progress" as const, why: "no commits yet", noCommits: true as const } };
  const cancelled = { ...row, readiness: { path: "/w", branch: "b", state: "ready" as const, why: "no check run seen", reason: "Ready to merge · no check run seen · 2 commits ahead" } };
  assert.equal(canReviewChanges(empty), false);
  assert.equal(readinessReason(empty), "In progress · no commits yet", "the row says why it has no control");
  assert.equal(canReviewChanges(cancelled), true);
  assert.equal(canReviewChanges(row), true, "shown until readiness is read");
  assert.equal(canReviewChanges({ ...row, exists: false }), false);
  assert.equal(canReviewChanges({ ...row, status: "dropped" }), false);
});

test("Ready to land and Landing specs (§chat.worktrees/ready-to-land): the chip says them; the line is the server's reason as is", () => {
  const sha = "f".repeat(40);
  const ready = { readiness: { path: "/w", branch: "feat/x", state: "waiting-approval" as const, why: "checks passed", reason: "Ready to land · 2 commits ahead", landing: { state: "ready" as const, commit: sha } } };
  assert.equal(readinessChip(ready)?.label, "Ready to land");
  assert.equal(readinessChip(ready)?.tone, "success");
  assert.equal(readinessReason(ready), "Ready to land · 2 commits ahead");
  const specs = { readiness: { ...ready.readiness, state: "ready" as const, reason: "Landing specs · 2 drafts", landing: { state: "specs" as const, commit: sha, drafts: ["a", "b"] } } };
  assert.equal(readinessChip(specs)?.label, "Landing specs");
  const stuck = { readiness: { ...specs.readiness, landing: { ...specs.readiness.landing, specsWhy: "no spec tools here" } } };
  assert.equal(readinessChip(stuck)?.tone, "warn");
  // Without a landing (no mark): not marked done.
  assert.equal(readinessChip({ readiness: { path: "/w", branch: "feat/x", state: "ready" } })?.label, "Not marked done");
});

test("a marked branch something real holds reads Marked done · can't land yet, never In progress or Not marked done", () => {
  const sha = "c0ffee1".padEnd(40, "0");
  const mark = { commit: sha, at: 1 };
  const held = readinessChip({ readiness: { path: "/w", branch: "b", state: "in-progress", dirtyCount: 2, mark, markHeld: { kind: "uncommitted", why: "2 uncommitted files" } } });
  assert.deepEqual([held?.label, held?.tone, held?.title], ["Marked done · can't land yet", "warn", "Its chat marked it done at c0ffee1, but it can't land yet: 2 uncommitted files."]);
  const docs = readinessChip({ readiness: { path: "/w", branch: "b", state: "ready", mark, markHeld: { kind: "docs", why: "its spec drafts are being tried" } } });
  assert.deepEqual([docs?.label, docs?.tone], ["Marked done · checking its docs", "info"]);
  // Whatever its state, a known hold reads the held word.
  for (const state of ["in-progress", "ready", "waiting-approval", "blocked"] as const) {
    const label = readinessChip({ readiness: { path: "/w", branch: "b", state, mark, markHeld: { kind: "temp", why: "a temporary commit" } } })?.label;
    assert.equal(label, "Marked done · can't land yet", state);
  }
  // The chat's failing check reading where it no longer holds: Ready to land, the caution in its title.
  const ready = readinessChip({ readiness: { path: "/w", branch: "b", state: "ready", mark, landing: { state: "ready", commit: sha }, caution: "Chat's last test run failed at c0ffee1: 1 failing file" } });
  assert.equal(ready?.label, "Ready to land");
  assert.match(ready!.title, /Chat's last test run failed at c0ffee1: 1 failing file\.$/);
});

test("a folder with no working branch offers no Review Changes: there is nothing there to compare", () => {
  assert.equal(canReviewChanges({ status: "active", exists: true, gone: "merged", readiness: undefined }), false);
  assert.equal(canReviewChanges({ status: "active", exists: true, readiness: undefined }), true);
});
