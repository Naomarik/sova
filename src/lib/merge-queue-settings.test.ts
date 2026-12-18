import assert from "node:assert/strict";
import { test } from "node:test";
import type { MergeQueueSettings } from "../../shared/merge-queue-settings";
import { check as checkRule } from "../../shared/form-rules";
import { deleteBranchesHint, squashHint, changeLines, saveConfirmWords, changesOf, draftHolds, draftProblem, freshChatWords, minutesTextOf, rebaseDraft, typedMinutes, checksCaption, minutes, modelWords, minutesRule, savedWords, summaryLine, toProjectDraft } from "./merge-queue-settings";

const SHA = "97927e0c0a92041da839da63093e474719f83837";
const check = (id: string, optional = false) => ({ id, label: id[0]!.toUpperCase() + id.slice(1), timeoutSec: 600, rerun: false, optional });
const opus = { model: "claude-code-cli/claude-opus-5-5", thinking: "medium" };
const settings = (x: Partial<MergeQueueSettings> = {}): MergeQueueSettings => ({
  at: SHA,
  projectFileDiffers: false,
  landing: { target: "master", push: null, names: { setUp: true, count: 14 }, scan: { effective: "names-and-secrets", from: "default" } },
  checks: { mode: "declared", list: [...Array.from({ length: 9 }, (_, i) => check(`c${i}`)), check("walk", true), check("perf", true)] },
  setup: { steps: [] },
  review: { on: true, kit: ".sova/playbooks/review", files: ["PLAYBOOK.md"], model: { picked: null, effective: opus }, canTurnOn: true },
  thread: { model: { picked: null, effective: opus }, playbooks: [] },
  fixed: { reviewTimeoutMin: 20, reviewTries: 2, setupRetrySec: 60, threadMaxAgeH: 24, threadMaxContext: 0.5, checkMaxMin: 30, mergeCopy: "/w/sova-merge" },
  ...x,
});

test("the summary line says checks, review and push, as the prototype does", () => {
  assert.equal(summaryLine(settings(), true), "11 checks · review on, Opus 5.5 · pushes to origin");
  assert.equal(summaryLine(settings({ review: { ...settings().review, on: false } }), true), "11 checks · review off · pushes to origin");
  assert.equal(summaryLine(settings({ landing: { ...settings().landing, push: false } }), true), "11 checks · review on, Opus 5.5 · doesn't push");
  assert.equal(summaryLine(settings(), false), "11 checks · review on, Opus 5.5 · no remote");
  assert.equal(summaryLine(settings({ checks: { mode: "test-command", list: [] } }), true).split(" · ")[0], "The test command");
});

test("the Checks caption counts always and picked", () => {
  assert.equal(checksCaption(settings().checks), "9 always, 2 when the merge thread picks them");
  assert.equal(checksCaption({ mode: "declared", list: [check("a")] }), "Runs every time");
  assert.equal(checksCaption({ mode: "none", list: [] }), null);
});

test("a save sends only what the user changed: an absent push stays absent", () => {
  const s = settings();
  const d = toProjectDraft(s, true);
  assert.equal(d.push, true, "absent push reads On when there is an origin");
  assert.equal(changesOf(d, s, true), null, "an untouched form changes nothing");
  const edited = { ...d, review: false, checks: { ...d.checks, c1: { timeoutSec: 1500, rerun: true, optional: false }, walk: { ...d.checks.walk!, optional: false } } };
  const ch = changesOf(edited, s, true)!;
  assert.deepEqual(ch, { review: false, checks: { c1: { timeoutSec: 1500, rerun: true }, walk: { optional: false } } });
  assert.deepEqual(changeLines(ch, s), ["Review each landing: off", "C1: time limit 25 min, reruns failed files", "Walk: runs every time"]);
  // Turning push off and back on is no change.
  assert.equal(changesOf({ ...d, push: true }, s, true), null);
  assert.deepEqual(changesOf({ ...d, push: false }, s, true), { push: false });
});

test("Delete branches when cleaning up: off unless the file says so; a save sends only a change of it", () => {
  const s = settings();
  const d = toProjectDraft(s, true);
  assert.equal(d.deleteBranches, false, "absent reads off");
  assert.equal(changesOf(d, s, true), null);
  assert.deepEqual(changesOf({ ...d, deleteBranches: true }, s, true), { deleteBranches: true });
  assert.deepEqual(changeLines({ deleteBranches: true }, s), ["Delete branches when cleaning up: on"]);
  assert.deepEqual(changeLines({ deleteBranches: false }, s), ["Delete branches when cleaning up: off"]);
  const on = { ...s, deleteBranches: true };
  assert.equal(toProjectDraft(on, true).deleteBranches, true);
  assert.deepEqual(changesOf({ ...toProjectDraft(on, true), deleteBranches: false }, on, true), { deleteBranches: false });
  assert.match(deleteBranchesHint(false), /and keeps the branch\.$/);
  assert.match(deleteBranchesHint(true), /then the branch\. Its last commit stays restorable\.$/);
});

test("a waiting save that changes the scan names its level; the settings form never sends one itself", () => {
  const s = settings();
  assert.deepEqual(changeLines({ scan: "off" }, s), ["Scan for private names and secrets: off"]);
  assert.deepEqual(changeLines({ scan: "secrets-only" }, s), ["Scan for private names and secrets: secrets only"]);
  assert.equal(changesOf(toProjectDraft(s, true), s, true), null);
});

test("One commit per branch: off unless the file says so; a save sends only a change of it", () => {
  const s = settings();
  const d = toProjectDraft(s, true);
  assert.equal(d.squash, false, "absent reads off");
  assert.deepEqual(changesOf({ ...d, squash: true }, s, true), { squash: true });
  assert.deepEqual(changeLines({ squash: true }, s), ["One commit per branch: on"]);
  const on = { ...s, squash: true };
  assert.deepEqual(changesOf({ ...toProjectDraft(on, true), squash: false }, on, true), { squash: false });
  assert.match(squashHint(true, "main"), /lands on main as one commit/);
  assert.match(squashHint(false, "main"), /merge commit on main/);
});

test("Reuse passes from identical code: on unless the file says false; a save sends only a change of it", () => {
  const s = settings();
  const d = toProjectDraft(s, true);
  assert.equal(d.reuse, true, "absent reads On");
  assert.equal(changesOf({ ...d, reuse: true }, s, true), null);
  const ch = changesOf({ ...d, reuse: false }, s, true)!;
  assert.deepEqual(ch, { reuse: false });
  assert.deepEqual(changeLines(ch, s), ["Reuse passes from identical code: off"]);
  const off = { ...s, reuse: false };
  assert.equal(toProjectDraft(off, true).reuse, false);
  assert.deepEqual(changesOf({ ...toProjectDraft(off, true), reuse: true }, off, true), { reuse: true });
  // A draft staged before the switch existed (no reuse) changes nothing.
  const { reuse: _drop, ...old } = d;
  assert.equal(changesOf(old as typeof d, s, true), null);
});

test("time limits are whole minutes up to the cap", () => {
  assert.deepEqual(checkRule(minutesRule(30), "25"), { ok: true, value: 25 });
  for (const bad of ["0", "31", "2.5", "", "x", "-3"]) assert.equal(checkRule(minutesRule(30), bad).ok, false, bad);
  assert.equal(minutes(600), "10 min");
  assert.equal(minutes(90), "1 min 30 s");
  assert.equal(minutes(45), "45 s");
});

test("a model row reads its pick, or Same as new chats with today's model", () => {
  assert.deepEqual(modelWords({ picked: null, effective: opus }), { value: "Same as new chats", today: "Opus 5.5 · medium" });
  assert.deepEqual(modelWords({ picked: { model: "zai/glm-5.3" }, effective: opus, fallbackWhy: "GLM 5.3 is off in Settings → Models" }).why, "GLM 5.3 is off in Settings → Models");
});

test("the saved line names the commit, and the push only when there is one", () => {
  assert.equal(savedWords("master", "1a2b3c4d5e6f", true), "Saved to master as 1a2b3c4; pushed with the next landing.");
  assert.equal(savedWords("main", "1a2b3c4d5e6f", false), "Saved to main as 1a2b3c4.");
});

test("a newer read of master keeps the user's edits and moves every field they left alone", () => {
  const base = toProjectDraft(settings(), true);
  const mine = { ...base, review: false, checks: { ...base.checks, c1: { ...base.checks.c1!, timeoutSec: 1500 } } };
  const freshS = settings({ landing: { ...settings().landing, push: false } });
  const fresh = { ...toProjectDraft(freshS, true), checks: { ...toProjectDraft(freshS, true).checks, c1: { timeoutSec: 900, rerun: true, optional: false }, c2: { timeoutSec: 300, rerun: false, optional: false } } };
  const got = rebaseDraft(mine, base, fresh);
  assert.equal(got.push, false, "push follows master");
  assert.equal(got.review, false, "the user's review edit stays");
  assert.deepEqual(got.checks.c1, { timeoutSec: 1500, rerun: true, optional: false }, "their time limit stays; rerun follows master");
  assert.deepEqual(got.checks.c2, { timeoutSec: 300, rerun: false, optional: false });
});

test("staged project-file edits hold Settings' close, never join Save Changes, and go when the dialog closes", async () => {
  const { heldEdits, dirtyForms, resetAllDrafts } = await import("./settings-draft");
  const { stageEdit, stagedDirty, stagedEdit } = await import("./merge-queue-settings-draft");
  const s = settings();
  const d = toProjectDraft(s, true);
  stageEdit({ project: "prj_1", base: s, hasOrigin: true, draft: d });
  assert.equal(stagedDirty(), false, "an edit that changes nothing holds nothing");
  assert.deepEqual(heldEdits(), []);
  stageEdit({ project: "prj_1", base: s, hasOrigin: true, draft: { ...d, review: false } });
  assert.deepEqual(heldEdits().map((h) => [h.tab, h.label]), [["merge-queue", "Merge Queue"]]);
  assert.ok(!dirtyForms().some((f) => f.tab === "merge-queue"), "the footer's Save Changes never writes it");
  resetAllDrafts();
  assert.equal(stagedEdit(), null);
  assert.deepEqual(heldEdits(), []);
});

test("a refusal reads the server's words, whichever envelope", async () => {
  const { refusalWords } = await import("./merge-queue-settings");
  const api = (body: unknown) => Object.assign(new Error("409 Conflict"), { body });
  assert.equal(refusalWords(api({ error: { code: "dirty", message: "Commit or discard the edit in the project folder first" } })), "Commit or discard the edit in the project folder first");
  assert.equal(refusalWords(api({ error: "No project prj_x." })), "No project prj_x.");
  assert.equal(refusalWords(api(undefined)), "409 Conflict");
});

test("the merge thread's Instructions caption shows only when the project folder's playbook differs from the target", async () => {
  const { threadFolderCaption } = await import("./merge-queue-settings");
  const method = { label: "Sova's method", source: { kind: "builtin" as const, id: "merge-queue-method" } };
  const own = (differsFromFolder?: boolean) => ({ label: "This project's own", source: { kind: "project" as const, project: "prj_1", ref: SHA, dir: ".sova/playbooks/merge-queue" }, ...(differsFromFolder === undefined ? {} : { differsFromFolder }) });
  const with_ = (playbooks: MergeQueueSettings["thread"]["playbooks"]) => settings({ thread: { ...settings().thread, playbooks } });
  assert.equal(threadFolderCaption(with_([method, own(true)])), "The merge thread reads the project folder's copy, which differs from master.");
  assert.equal(threadFolderCaption(with_([method, own(false)])), null);
  assert.equal(threadFolderCaption(with_([method, own()])), null);
  assert.equal(threadFolderCaption(with_([])), null);
});

test("a save says where it went: the target, waiting, a PR or MR opened, or a branch pushed", async () => {
  const { saveResultWords } = await import("./merge-queue-settings");
  const o = { target: "master", pushes: true, gitlab: false };
  assert.deepEqual(saveResultWords({ state: "saved", commit: "1a2b3c4d5e", pushed: false }, o), { text: "Saved to master as 1a2b3c4; pushed with the next landing." });
  assert.deepEqual(saveResultWords({ state: "waiting" }, o), { text: "Saves when the current branch finishes." });
  assert.deepEqual(saveResultWords({ state: "waiting", release: "release v0.4.0" }, o), { text: "Saves once release v0.4.0 is published or cancelled." });
  const req = { state: "requested" as const, commit: "c", branch: "sova/settings-1", url: "https://example.invalid/pr/12", number: 12 };
  assert.deepEqual(saveResultWords(req, o), { text: "Opened PR #12 for the settings change. It applies once it's merged into master.", link: { href: req.url, label: "Open PR" } });
  assert.equal(saveResultWords(req, { ...o, gitlab: true }).text, "Opened MR !12 for the settings change. It applies once it's merged into master.");
  assert.equal(saveResultWords({ state: "pushed", commit: "c", branch: "sova/settings-1" }, o).text, "Pushed the settings change as sova/settings-1. It applies once it's merged into master.");
});

test("a waiting save's banner names the open release while one holds it; without one, the branch; failed says so", async () => {
  const { pendingSaveTitle } = await import("./merge-queue-settings");
  assert.equal(pendingSaveTitle({ release: "release v0.4.0" }, false), "Saves once release v0.4.0 is published or cancelled.");
  assert.equal(pendingSaveTitle({}, false), "Saves when the current branch finishes.");
  assert.equal(pendingSaveTitle({}, true), "The waiting save couldn't be applied.");
});

test("the Merge thread's Fresh chat row: one endless thread with memory, never a 24 h age; the half-context net and Start Fresh", () => {
  const w = freshChatWords({ threadMaxContext: 0.5 });
  assert.equal(w, "One endless thread with memory (UniiChat). A new one only when it's gone, open in a terminal, keeps refusing messages or past half of its context, or when you press Start Fresh.");
  assert.doesNotMatch(w, /24 h|After \d/);
  assert.match(freshChatWords({ threadMaxContext: 0.6 }), /past 60% of its context/);
});

test("a time limit box keeps what was typed; a bad one holds the save and says why, never the last good number (Settings QA D13)", () => {
  const s = settings();
  const d0 = toProjectDraft(s, true);
  for (const bad of ["1e", "99999", "1.", "2.5", "-3", "a5", "0", "31", "", "-"]) {
    let d = typedMinutes(d0, "c1", "1", s);
    d = typedMinutes(d, "c1", bad, s);
    assert.equal(minutesTextOf(d, "c1", s), bad, `${JSON.stringify(bad)} stays as typed`);
    assert.equal(draftProblem(d, s), "C1: the time limit in minutes must be a whole number from 1 to 30.", JSON.stringify(bad));
    assert.equal(draftHolds(d, s, true), true, `${JSON.stringify(bad)} is an unsaved edit (it holds the close)`);
    // What would be saved never carries the old prefix: the save itself waits on the problem.
    assert.equal(changesOf(d, s, true)?.checks?.c1?.timeoutSec, 60, "the last good number is still staged, so the save must wait");
  }
  const good = typedMinutes(d0, "c1", "12", s);
  assert.equal(draftProblem(good, s), null);
  assert.deepEqual(changesOf(good, s, true), { checks: { c1: { timeoutSec: 720 } } });
  assert.equal(minutesTextOf(good, "c1", s), "12");
  assert.equal(minutesTextOf(d0, "c1", s), "10", "untouched: the saved minutes");
  // Typed back to the saved number: no change, nothing held.
  assert.equal(draftHolds(typedMinutes(good, "c1", "10", s), s, true), false);
  // A newer read of master keeps the typed text.
  const rebased = rebaseDraft(typedMinutes(d0, "c2", "x", s), d0, toProjectDraft(s, true));
  assert.equal(minutesTextOf(rebased, "c2", s), "x");
});

test("Save to <target>'s confirm says what is saved, where and when it applies: a commit on the target, or the request or branch the project lands by", () => {
  const s = settings();
  const local = saveConfirmWords({ squash: true }, s, { running: false, pushesAfter: true });
  assert.equal(local.question, "Save this change to .sova/project.json  as 1 commit on master?");
  assert.deepEqual([local.lines, local.applies, local.press], [["One commit per branch: on"], "It applies from the next landing and isn't checked first. It goes to origin with the next landing.", "Save to master"]);
  const waiting = saveConfirmWords({ squash: true, deleteBranches: true }, s, { running: true, pushesAfter: false });
  assert.equal(waiting.question, "Save these changes to .sova/project.json  as 1 commit on master?");
  assert.deepEqual([waiting.applies, waiting.press], ["It applies from the next landing and isn't checked first. It applies from the next cleanup. A branch is being checked now, so it saves when that branch finishes.", "Save When It Finishes"]);
  const how = (effective: "github-pr" | "gitlab-mr" | "push-branch") => saveConfirmWords({ squash: true }, { ...s, how: { effective, from: "project" } as never }, { running: true, pushesAfter: true });
  assert.deepEqual([how("github-pr").question, how("github-pr").applies, how("github-pr").press], ["Save this change to .sova/project.json  in a PR into master?", "It applies once it's merged into master.", "Open a PR"]);
  assert.deepEqual([how("gitlab-mr").tail, how("gitlab-mr").press], ["  in an MR into master?", "Open an MR"]);
  assert.deepEqual([how("push-branch").tail, how("push-branch").press], ["  on a branch pushed to origin?", "Push a Branch"]);
});
