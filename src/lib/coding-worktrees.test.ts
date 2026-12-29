// Run: npx tsx --test src/lib/coding-worktrees.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { CodingSession, CodingWorktree } from "../../shared/project-overseer";
import type { SessionSummary } from "../../shared/protocol";
import { codingFromList, codingModeHint, codingRows, folderNote, mergeGate, mergeNote, offersMerge, offersRemove, promotionCommitLine, READING_BRANCH, removeGate, removeSentence, rowGestures, startedBy, worktreeOrder } from "./coding-worktrees";

const wt = (over: Partial<CodingWorktree> = {}): CodingWorktree => ({
  sessionId: "s1",
  path: "/sessions/a.jsonl",
  title: "Build it",
  startedBy: "overseer",
  worktree: "/src/.worktrees/app-build-it-abc123",
  branch: "sova/build-it-abc123",
  base: "0123456789abcdef",
  target: "main",
  state: "open",
  ahead: 2,
  dirty: false,
  merged: false,
  workers: 0,
  running: false,
  createdAt: "2026-09-27T10:00:00Z",
  ...over,
}) as CodingWorktree;

test("the read-only mode line: this computer's default profile, mode words in mono, vis said as visuals", () => {
  const h = codingModeHint({ mode: "delegate", minorModes: ["spec", "vis"], subagents: { id: "house", name: "House" }, profile: { id: "claude", name: "Claude" } });
  assert.equal(h.mode, "delegate · spec · visuals");
  assert.equal(h.before + h.mode + h.after, "Coding sessions start on Claude, in delegate · spec · visuals: this computer's default profile. Make Default in Settings → Profiles changes it.");
  // An older server's Off is never named: the line names the default profile instead.
  for (const now of [{ profile: { id: "off", name: "Off" } }, {}]) {
    const off = codingModeHint({ mode: "normal", minorModes: [], subagents: null, ...now });
    assert.equal(off.before + off.mode + off.after, "Coding sessions start on this computer's default profile, in normal. Make Default in Settings → Profiles changes it.");
  }
  // An older server names no profile: its default helpers stand in.
  const older = codingModeHint({ mode: "normal", minorModes: [], subagents: { id: "house", name: "House" } });
  assert.equal(older.before, "Coding sessions start on House, in ");
});

test("gestures: which are offered", () => {
  assert.equal(offersMerge(wt()), true);
  assert.equal(offersMerge(wt({ state: "merged", merged: true })), false);
  // Removed before a merge: the branch is still there to merge.
  assert.equal(offersMerge(wt({ state: "removed" })), true);
  assert.equal(offersMerge(wt({ state: "removed", merged: true })), false);
  assert.equal(offersMerge(wt({ state: "root", branch: null })), false);
  // Its folder deleted by hand: the branch can still be merged.
  assert.equal(offersMerge(wt({ state: "missing" })), true);
  assert.equal(offersMerge(wt({ state: "missing", merged: true })), false);
  // It only took its target in: not merged, and nothing to merge either. With a commit of its own there is.
  assert.equal(offersMerge(wt({ ahead: 0, inTarget: true })), false);
  assert.equal(offersMerge(wt({ ahead: 1 })), true);
  // Its target gone, git can't place it there, and still counts none of its own on it.
  assert.equal(offersMerge(wt({ base: "b", head: "m", ahead: 0 })), false);
  assert.equal(offersMerge(wt({ base: "b", head: "b", ahead: 0 })), true, "untouched, as ever");
  assert.equal(offersMerge(wt({ base: "b", head: "m", ahead: 1 })), true);
  assert.equal(offersMerge(wt({ base: "b", head: "m", ahead: 0, uncounted: true })), true, "not counted: it may hold work");
  // Its branch deleted: nothing left to merge.
  assert.equal(offersMerge(wt({ state: "removed", branchGone: true })), false);
  assert.equal(offersRemove(wt()), true);
  assert.equal(offersRemove(wt({ state: "merged", merged: true })), true);
  assert.equal(offersRemove(wt({ state: "removed" })), false);
  assert.equal(offersRemove(wt({ state: "missing" })), true, "its build holds its gap until it is removed");
  assert.equal(offersRemove(wt({ state: "missing", path: null })), false, "another computer's to say");
  assert.equal(offersRemove(wt({ state: "root", branch: null })), false);
});

test("Remove Worktree's confirm says what becomes of the branch, by the rule that deletes it", () => {
  const says = (over: Partial<CodingWorktree>) => removeSentence(wt({ branch: "sova/x", ...over }), "~/x").map((p) => (typeof p === "string" ? p : `[${p.code}]`)).join("");
  assert.equal(says({ state: "merged", merged: true, inTarget: true }), "The folder [~/x] and the merged branch [sova/x] go away. The session and its transcript stay.");
  assert.equal(says({ ahead: 0, inTarget: true }), "The folder [~/x] and the branch [sova/x], which has no commits of its own, go away. The session and its transcript stay.");
  assert.equal(says({ state: "missing", ahead: 1 }), "The folder [~/x] is already gone. The branch [sova/x] keeps its commits. The session and its transcript stay.");
  assert.equal(says({ state: "missing", merged: true, inTarget: true }), "The folder [~/x] is already gone. The merged branch [sova/x] goes away. The session and its transcript stay.");
  for (const merged of [false, true]) {
    assert.equal(says({ state: "missing", merged, branchGone: true }), "The folder [~/x] and the branch [sova/x] are already gone. The session and its transcript stay.");
    assert.equal(says({ merged, branchGone: true }), "The folder [~/x] goes away. The branch [sova/x] is already gone. The session and its transcript stay.");
  }
  assert.equal(removeSentence(wt({ state: "missing", worktree: null }), "").map((p) => (typeof p === "string" ? p : p.code)).join(""), "Its folder is already gone. The branch sova/build-it-abc123 keeps its commits. The session and its transcript stay.", "an older server names no folder");
  assert.equal(says({ state: "missing", ahead: 0, inTarget: true }), "The folder [~/x] is already gone. The branch [sova/x], which has no commits of its own, goes away. The session and its transcript stay.");
  // Work its target lacks; an untouched branch, which stays too; and an older server's answer, which says no more.
  for (const over of [{ ahead: 2 }, { ahead: 0 }]) assert.equal(says(over), "The folder [~/x] goes away. The branch [sova/x] keeps its commits, and the session and its transcript stay.");
});

/** The same session as the overseer read records it: no git facts. */
const rec = (over: Partial<CodingSession> = {}): CodingSession => ({
  sessionId: "s1",
  path: "/sessions/a.jsonl",
  title: "Build it",
  startedBy: "overseer",
  branch: "sova/build-it-abc123",
  base: "0123456789abcdef",
  target: "main",
  workers: 0,
  running: false,
  createdAt: "2026-09-27T10:00:00Z",
  ...over,
});

test("branch gestures stay disabled while a row has no branch facts, and follow git's once they arrive", () => {
  const [before] = codingRows([rec()], [], undefined);
  assert.equal(before!.facts, false);
  assert.deepEqual(rowGestures(before!, true), { merge: READING_BRANCH, remove: READING_BRANCH }, "both disabled, saying why");
  // A merged row would offer no Merge: until git says so, neither can run.
  const [merged] = codingRows([rec({ mergedAt: "2026-09-27T11:00:00Z" })], [], undefined);
  assert.deepEqual(rowGestures(merged!, true), { merge: READING_BRANCH, remove: READING_BRANCH });
  // Nothing to offer: a row in the root, a removed one.
  assert.deepEqual(rowGestures(codingRows([rec({ branch: null, later: true })], [], undefined)[0]!, true), { merge: false, remove: false });
  assert.deepEqual(rowGestures(codingRows([rec({ removedAt: "2026-09-27T11:00:00Z" })], [], undefined)[0]!, true), { merge: false, remove: false });
  // The facts arrive: git's gates.
  const [after] = codingRows([rec()], [], [wt()]);
  assert.equal(after!.facts, true);
  assert.deepEqual(rowGestures(after!, true), { merge: null, remove: null });
  // The same facts remembered from an earlier visit, before this page's own branch read: shown, never acted on.
  assert.deepEqual(rowGestures(after!, false), { merge: READING_BRANCH, remove: READING_BRANCH });
  assert.deepEqual(rowGestures(codingRows([rec()], [], [wt({ state: "merged", merged: true })])[0]!, true), { merge: false, remove: null });
  // The recorded row's working state is the fresher one.
  assert.deepEqual(rowGestures(codingRows([rec({ running: true })], [], [wt()])[0]!, true), { merge: "Session working", remove: "Session working" });
});

test("rows: the session list's before any read, the recorded ones after, git's facts merged in by session", () => {
  const list = [
    { id: "s1", path: "/sessions/a.jsonl", title: "Build it", createdAt: "2026-09-27T10:00:00Z", busy: true, project: { projectId: "prj_a", projectName: "A", kind: "coding", operator: true } },
    { id: "s2", path: "/sessions/b.jsonl", title: "Untitled", createdAt: "2026-09-28T10:00:00Z", busy: false, workers: { working: 2, total: 2 }, project: { projectId: "prj_a", projectName: "A", kind: "coding" } },
    { id: "s3", path: "/sessions/c.jsonl", title: "Folder", createdAt: "2026-09-28T10:00:00Z", busy: false, project: { projectId: "prj_a", projectName: "A", kind: "folder" } },
    { id: "s4", path: "/sessions/d.jsonl", title: "Other", createdAt: "2026-09-28T10:00:00Z", busy: false, project: { projectId: "prj_b", projectName: "B", kind: "coding" } },
  ] as unknown as SessionSummary[];
  const fromList = codingFromList(list, "prj_a");
  assert.deepEqual(
    fromList.map((r) => [r.sessionId, r.title, r.startedBy, r.running, r.workers]),
    [
      ["s1", "Build it", "operator", true, 0],
      ["s2", "", "overseer", false, 2],
    ],
  );
  // Before the overseer read: the list's rows, newest first, with no facts.
  assert.deepEqual(codingRows(undefined, fromList, undefined).map((r) => [r.sessionId, r.facts]), [["s2", false], ["s1", false]]);
  // Once it answers, its rows replace the list's; a row only the branch read knows is listed too.
  const rows = codingRows([rec()], fromList, [wt(), wt({ sessionId: "s9", createdAt: "2026-09-29T10:00:00Z" })]);
  assert.deepEqual(rows.map((r) => [r.sessionId, r.facts]), [["s9", true], ["s1", true]]);
  // A `later` row adopted in the branch read: its branch is git's read's.
  const adopted = codingRows([rec({ branch: null, later: true })], [], [wt({ branch: "feat/pay", later: undefined })])[0]!;
  assert.deepEqual([adopted.branch, adopted.later], ["feat/pay", undefined]);
  // The branch read is the older one: the recorded row says whether it is archived, both ways.
  assert.equal(codingRows([rec({ archived: true })], [], [wt()])[0]!.archived, true);
  assert.equal(codingRows([rec()], [], [wt({ archived: true })])[0]!.archived, undefined);
});

test("gates: another host, then the session, then its workers", () => {
  assert.equal(mergeGate(wt()), null);
  assert.equal(mergeGate(wt({ path: null, running: true })), "On another host");
  assert.equal(mergeGate(wt({ running: true, workers: 2 })), "Session working");
  assert.equal(removeGate(wt({ workers: 1 })), "Workers running");
});

test("the folder line: removed; on another host, never 'missing' there; missing only on its own host", () => {
  assert.equal(folderNote(wt()), null);
  assert.equal(folderNote(wt({ state: "missing" })), "Worktree folder missing");
  assert.equal(folderNote(wt({ state: "missing", path: null })), "On another host: its worktree is there.");
  assert.equal(folderNote(wt({ state: "open", path: null })), "On another host: its worktree is there.");
  assert.equal(folderNote(wt({ state: "removed", path: null })), "Worktree removed");
  assert.equal(folderNote(wt({ state: "root", path: null, branch: null, worktree: null })), null);
});

test("the merge line: merged into its target; merged before, with commits since; else none", () => {
  assert.equal(mergeNote(wt()), null);
  assert.equal(mergeNote(wt({ state: "merged", merged: true, mergedAt: "2026-09-27T10:00:00Z" })), "Merged into");
  // Merged by hand: git says so, no record.
  assert.equal(mergeNote(wt({ state: "merged", merged: true })), "Merged into");
  // Merged, then removed with its branch: the record says so.
  assert.equal(mergeNote(wt({ state: "removed", merged: true, branchGone: true, mergedAt: "2026-09-27T10:00:00Z" })), "Merged into");
  // Merged once, then more commits: not merged now, and the record never says it is.
  const again = wt({ state: "open", merged: false, mergedAt: "2026-09-27T10:00:00Z", newSinceMerge: 3 });
  assert.equal(mergeNote(again), "3 new commits since the last merge into");
  assert.equal(offersMerge(again), true);
  assert.equal(mergeNote(wt({ merged: false, mergedAt: "2026-09-27T10:00:00Z", newSinceMerge: 1 })), "1 new commit since the last merge into");
});

test("row words", () => {
  assert.equal(startedBy(wt()), "Started by the overseer");
  assert.equal(startedBy(wt({ startedBy: "operator" })), "Started by you");
  assert.equal(startedBy(wt({ startedBy: "operator", via: "overseer" })), "Started by you, via the Overseer");
  assert.equal(startedBy(wt({ playbook: true })), "Project verbs playbook run · Started by the overseer", "a Project verbs run: labelled, by its real starter");
  assert.equal(startedBy(wt({ startedBy: "operator", playbook: true })), "Project verbs playbook run · Started by you");
  const order = worktreeOrder([wt({ sessionId: "a", createdAt: "2026-09-27T09:00:00Z" }), wt({ sessionId: "b", createdAt: "2026-09-27T11:00:00Z" })]).map((w) => w.sessionId);
  assert.deepEqual(order, ["b", "a"]);
});

test("promotion commit line", () => {
  assert.equal(promotionCommitLine(undefined), null);
  assert.deepEqual(promotionCommitLine({ sha: "abcdef1234", branch: "main", files: [".sova/spec/manifest.json", ".sova/spec/claims/x.md"], message: "m" }), {
    tone: "success",
    text: "Committed abcdef1 on main.",
  });
  assert.equal(promotionCommitLine({ skipped: "Not committed: the root is mid-rebase." })!.text, "Not committed: the root is mid-rebase.");
  assert.deepEqual(promotionCommitLine({ skipped: "The project root is mid-merge." }), { tone: "warn", text: "Not committed: the project root is mid-merge.", reason: "The project root is mid-merge." });
});
