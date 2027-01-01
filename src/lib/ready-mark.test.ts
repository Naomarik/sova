// A branch row's mark lines: the chat's say-so apart from the code's facts (§chat.worktrees/ready-to-land).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorktreeReadiness } from "../../shared/protocol";
import { type BranchCaution, cautionLineWords, cautionsForLand } from "../../shared/ready-asks";
import { reviewedLine } from "../../shared/mark-line";
import type { MarkCounts } from "../../shared/spec-ledger";
import { cautionsOf, cautionsTitle, chatActivityNote, chatLine, checksWords, codeLine, heldOf, markLines, notReadyLine, uncheckedLine, type MarkReading } from "./ready-mark";
import { controlWords, queueRow, readyParts, readyRowLines, rowButtons, type QueueRowInput } from "./merge-queue";

const SHA = "c0ffee1".padEnd(40, "0");
const clean: MarkReading = { state: "ready" };
const mark = { commit: SHA, at: 1 };

test("the chat line says the mark or its absence, never a guess", () => {
  assert.equal(chatLine({ mark }), "Chat: marked done at c0ffee1");
  assert.equal(chatLine({}), "Chat: not marked done");
});

test("Not checked: only the chat's own words, only with a mark", () => {
  assert.equal(uncheckedLine({ mark: { ...mark, unchecked: " the Safari layout " } }), "Not checked: the Safari layout");
  for (const r of [{ mark }, { mark: { ...mark, unchecked: "  " } }, {}]) assert.equal(uncheckedLine(r), undefined);
});

test("a line that says it was checked is a sentence of its own; only one that starts so", () => {
  const said = (unchecked: string) => uncheckedLine({ mark: { ...mark, unchecked } });
  assert.equal(said("checked; 3 differences not settled"), "Checked; 3 differences not settled");
  for (const other of ["checked the docs, not mobile", "mobile; checked; the rest", "Checked nothing"]) assert.equal(said(other), `Not checked: ${other}`);
});

test("the code line: uncommitted files, commits ahead, checks, over each edge", () => {
  assert.equal(codeLine({}, 3), "Code: nothing uncommitted · 3 commits ahead · no checks run");
  assert.equal(codeLine({ dirtyCount: 1, lastCheck: { at: 1, ok: true } }, 1), "Code: 1 uncommitted file · 1 commit ahead · checks passed");
  assert.equal(codeLine({ dirtyCount: 2 }, undefined), "Code: 2 uncommitted files · no checks run", "ahead unknown: left out, never guessed");
  assert.equal(checksWords({ at: 1, ok: false, what: "test run" }), "checks failing");
  assert.equal(checksWords({ at: 1, ok: false, what: "build", unplaced: true }), "checks failing");
});

test("one reason when not Ready: the server's first, then a code fact, then the missing mark; none when Ready", () => {
  assert.equal(notReadyLine({ ...clean, landing: { state: "ready", commit: SHA }, mark }), undefined);
  assert.equal(notReadyLine({ ...clean, done: true, mark }), undefined);
  // Marked: never "Not ready". What holds it is its own line, under "Marked done · can't land yet".
  assert.equal(notReadyLine({ state: "in-progress", dirtyCount: 1, notReady: "1 uncommitted file", mark, markHeld: { kind: "uncommitted", why: "1 uncommitted file" } }), "1 uncommitted file.");
  assert.equal(notReadyLine({ ...clean, notReady: "1 uncommitted file", mark }), "1 uncommitted file.", "an older server's marked blocker");
  assert.equal(notReadyLine({ ...clean, mark, markHeld: { kind: "docs", why: "its spec drafts are being tried" } }), undefined, "the chip says it");
  assert.equal(notReadyLine(clean), "Not ready: its chat hasn't marked it done");
  assert.equal(notReadyLine({ ...clean, notReady: "its spec drafts don't fit" }), "Not ready: its spec drafts don't fit");
  assert.equal(notReadyLine({ state: "in-progress", why: "temporary commit: wip", mark, markHeld: { kind: "temp", why: "temporary commit: wip" } }), "Temporary commit: wip.");
  // Marked, nothing known holds it (Git couldn't count its commits): today's words.
  assert.equal(notReadyLine({ state: "in-progress", why: "commits not counted", mark }), "Not ready: commits not counted");
  assert.equal(notReadyLine({ state: "in-progress", why: "temporary commit: wip" }), "Not ready: temporary commit: wip", "a code fact before the mark");
  // A conflict never blocks Ready, so it is never the reason.
  assert.equal(notReadyLine({ state: "in-progress", why: "conflicts with master: 2 files" }), "Not ready: its chat hasn't marked it done");
  // A clean state's why ("checks passed") is no blocker.
  assert.equal(notReadyLine({ state: "ready", why: "checks passed", mark }), undefined);
});

test("what a finished review came to, one sentence for each case; a match with the code never reads as what was agreed", () => {
  const says = (more: Partial<MarkCounts> = {}) => reviewedLine({ matches: 6, differs: 0, unchecked: 0, open: 0, ...more });
  assert.equal(says({ all: true }), "Reviewed: everything matches what you agreed.");
  assert.equal(says({ settled: true }), "Reviewed. Nothing is left open.", "accepted, fixed or found by mistake");
  assert.equal(says({ open: 4, settled: true }), "Reviewed. 4 differences from what you agreed are open.", "every promise reworded to what was built, and still open");
  assert.equal(says({ open: 1 }), "Reviewed. 1 difference from what you agreed is open.");
  assert.equal(says({ open: 2, stale: true }), "Reviewed. 2 differences are still open.");
  assert.equal(says({ open: 1, stale: true }), "Reviewed. 1 difference is still open.");
  assert.equal(says({ choices: 2 }), "Reviewed. 2 choices came out differently.");
  assert.equal(says({ settled: true, choices: 1 }), "Reviewed. Nothing is left open. 1 choice came out differently.");
  assert.equal(says({ unchecked: 1, lines: 2 }), "Reviewed. 3 couldn't be checked.");
  assert.equal(says({ open: 1, differs: 1, lines: 1, journey: true }), "Reviewed. 1 difference from what you agreed is open. 1 couldn't be checked. The whole journey couldn't be checked.");
  assert.equal(says({ earlier: 1 }), "Reviewed. 1 difference from earlier work is still open.");
  assert.equal(says({ open: 2, earlier: 3, choices: 1 }), "Reviewed. 2 differences from what you agreed are open. 3 differences from earlier work are still open. 1 choice came out differently.");
  assert.equal(says({ settled: true, earlier: 2 }), "Reviewed. 2 differences from earlier work are still open.", "never that nothing is left open");
  assert.equal(says(), "Reviewed.", "a mark from before this was counted says no more than is known");
});

test("on a branch's row the same counts are said as the mark's, in every one of their sentences; the mark's answer and the tab keep theirs", () => {
  const row = (more: Partial<MarkCounts> = {}) => markLines({ ...clean, mark: { ...mark, reviewed: { matches: 6, differs: 0, unchecked: 0, open: 0, ...more } } }, 1).reviewed;
  assert.equal(row({ all: true }), "Reviewed when marked: everything matches what you agreed.");
  assert.equal(row({ settled: true }), "Reviewed when marked: nothing is left open.");
  assert.equal(row({ settled: true, choices: 1 }), "Reviewed when marked: nothing is left open. 1 choice came out differently.");
  assert.equal(row({ open: 4 }), "Reviewed when marked: 4 differences from what you agreed are open.");
  assert.equal(row({ open: 1, lines: 1, journey: true }), "Reviewed when marked: 1 difference from what you agreed is open. 1 couldn't be checked. The whole journey couldn't be checked.");
  // Never "still": that would speak of now.
  assert.equal(row({ open: 2, stale: true }), "Reviewed when marked: 2 differences are open.");
  assert.equal(row({ open: 1, stale: true }), "Reviewed when marked: 1 difference is open.");
  assert.equal(row({ open: 2, earlier: 3 }), "Reviewed when marked: 2 differences from what you agreed are open. 3 differences from earlier work are open.");
  assert.equal(row({ settled: true, earlier: 1 }), "Reviewed when marked: 1 difference from earlier work is open.");
  assert.equal(row({ choices: 2 }), "Reviewed when marked: 2 choices came out differently.");
  assert.equal(row({ unchecked: 1, lines: 2 }), "Reviewed when marked: 3 couldn't be checked.");
  assert.equal(row({ journey: true }), "Reviewed when marked: the whole journey couldn't be checked.");
  assert.equal(row(), "Reviewed when marked.");
});

test("the chat's other work is a quiet note, never a blocker", () => {
  assert.equal(chatActivityNote(undefined), undefined);
  assert.equal(chatActivityNote({}), undefined);
  assert.equal(chatActivityNote({ openQuestions: 4 }), "Its chat has 4 open questions");
  assert.equal(chatActivityNote({ running: true }), "Its chat is working now");
  assert.equal(chatActivityNote({ workers: 2 }), "Its chat has 2 workers running");
  assert.equal(chatActivityNote({ openQuestions: 1, running: true }), "Its chat is working now and has 1 open question");
  assert.equal(chatActivityNote({ running: true, workers: 2, openQuestions: 3 }), "Its chat is working now, has 2 workers running, and has 3 open questions");
  // A marked, ready branch stays Ready to land whatever its chat is doing.
  const busy = queueRow({ status: "active", exists: true, branch: "a", mergeServed: true, readiness: { path: "/a", branch: "a", state: "ready", landing: { state: "ready", commit: SHA }, mark, chat: { openQuestions: 4, running: true } } });
  assert.deepEqual([busy.key, busy.label, busy.reason, busy.mark?.note], ["ready", "Ready to land", undefined, "Its chat is working now and has 4 open questions"]);
});

/** A served or unserved branch row with its reading. */
const row = (reading: object, x: Partial<QueueRowInput> = {}): QueueRowInput => ({
  status: "active",
  exists: true,
  branch: "a",
  readiness: { path: "/a", branch: "a", state: "ready", ...reading } as QueueRowInput["readiness"],
  mergeStats: { head: SHA, ahead: 3, added: 1, removed: 0 },
  ...x,
});

test("the row: the state word, its tone, the chat's say-so apart from the code, and Land where it is today", () => {
  const ready = queueRow(row({ landing: { state: "ready", commit: SHA }, mark: { ...mark, unchecked: "mobile" }, lastCheck: { at: 1, ok: true } }, { mergeServed: true }));
  assert.deepEqual([ready.label, ready.tone, ready.reason, rowButtons(ready)], ["Ready to land", "success", undefined, ["Land"]]);
  assert.deepEqual(ready.mark, { chat: "Chat: marked done at c0ffee1", unchecked: "Not checked: mobile", code: "Code: nothing uncommitted · 3 commits ahead · checks passed" });
  const unmarked = queueRow(row({}, { mergeServed: true }));
  assert.deepEqual([unmarked.label, unmarked.tone, unmarked.reason, rowButtons(unmarked)], ["Not marked done", "neutral", "Not ready: its chat hasn't marked it done", ["Land"]]);
  assert.equal(unmarked.mark?.chat, "Chat: not marked done");
  assert.equal(controlWords([unmarked])!.text, "1 worktree", "never counted ready");
  // Marked, a real fact holds it: its own word, never In progress; the fact is the one line, Land stays.
  const held = queueRow(row({ state: "in-progress", dirtyCount: 2, notReady: "2 uncommitted files", mark, markHeld: { kind: "uncommitted", why: "2 uncommitted files" } }, { mergeServed: true }));
  assert.deepEqual([held.key, held.label, held.tone, held.reason, rowButtons(held)], ["marked-held", "Marked done · can't land yet", "warn", "2 uncommitted files.", ["Land"]]);
  assert.equal(held.mark?.chat, "Chat: marked done at c0ffee1");
  assert.equal(controlWords([held])!.text, "1 worktree", "never counted ready");
  // An older server's marked blocker (notReady, no markHeld): the same word, its words as the line.
  const old = queueRow(row({ state: "in-progress", notReady: "1 uncommitted file", dirtyCount: 1, mark }, { mergeServed: true }));
  assert.deepEqual([old.label, old.reason], ["Marked done · can't land yet", "1 uncommitted file."]);
  // Marked, and Git can't count its commits: nothing known holds it, so today's words, never "checking its docs".
  const uncounted = queueRow(row({ state: "in-progress", why: "commits not counted", mark }, { mergeServed: true }));
  assert.deepEqual([uncounted.label, uncounted.reason], ["In progress", "Not ready: commits not counted"]);
  // Its docs being tried: neither Not marked done nor a blocker line.
  const docs = queueRow(row({ mark, markHeld: { kind: "docs", why: "its spec drafts are being tried" } }, { mergeServed: true }));
  assert.deepEqual([docs.key, docs.label, docs.tone, docs.reason], ["checking-docs", "Marked done · checking its docs", "info", undefined]);
  // Out of the queue's reach: the same held word, no Land.
  const unserved = queueRow(row({ state: "in-progress", notReady: "its chat's last test run failed", mark, markHeld: { kind: "check", why: "its chat's last test run failed" } }));
  assert.deepEqual([unserved.label, unserved.reason, rowButtons(unserved)], ["Marked done · can't land yet", "Its chat's last test run failed.", []]);
});

test("a marked branch never reads In progress, Uncommitted or Not marked done, whatever holds it", () => {
  const holds: MarkReading[] = [
    { state: "in-progress", dirtyCount: 1, mark, notReady: "1 uncommitted file" },
    { state: "in-progress", dirtyCount: 1, mark, markHeld: { kind: "uncommitted", why: "1 uncommitted file" } },
    { state: "blocked", mark, markHeld: { kind: "docs", why: "its spec drafts are being tried" } },
    { state: "ready", mark, markHeld: { kind: "docs", why: "its spec drafts are being tried" } },
    { state: "waiting-approval", mark, markHeld: { kind: "docs", why: "its spec drafts are being tried" } },
    { state: "in-progress", mark, markHeld: { kind: "check", why: "its chat's last build failed" } },
    { state: "in-progress", mark, markHeld: { kind: "setup", why: "its setup change needs a dry run" } },
    { state: "in-progress", mark, markHeld: { kind: "temp", why: "a temporary commit" } },
  ];
  for (const r of holds)
    for (const mergeServed of [true, undefined] as const) {
      const q = queueRow(row(r, mergeServed ? { mergeServed } : {}));
      assert.ok(!["In progress", "Uncommitted", "Not marked done"].includes(q.label), `${JSON.stringify(r)}: ${q.label}`);
      assert.ok(heldOf(r), "held");
    }
  // Nothing holds a mark that reads Ready to land, Landing specs or Done, or a branch past it.
  for (const r of [{ state: "ready", mark, landing: { state: "ready", commit: SHA } }, { state: "ready", mark, landing: { state: "specs", commit: SHA } }, { state: "ready", mark, done: true }, { state: "stale", mark }, { state: "ready" }] as MarkReading[]) assert.equal(heldOf(r), undefined);
});

test("the chat's failing check reading is a caution under a Ready to land row, never a state", () => {
  assert.deepEqual(cautionsOf({}), []);
  assert.deepEqual(cautionsOf({ caution: "  " }), []);
  assert.deepEqual(cautionsOf({ caution: "Chat's last test run failed at 4f628f1: 1 failing file" }), [{ state: "caution", text: "Chat's last test run failed at 4f628f1: 1 failing file." }], "an older server's reading");
  const caution = "Chat's last test run failed at c0ffee1: 1 failing file, server/a.test.ts";
  const ready = queueRow(row({ landing: { state: "ready", commit: SHA }, mark, lastCheck: { at: 1, ok: false, what: "test run" }, caution }, { mergeServed: true }));
  assert.deepEqual([ready.key, ready.label, ready.tone, ready.reason, ready.mark?.cautions, rowButtons(ready)], ["ready", "Ready to land", "success", undefined, [{ state: "caution", text: `${caution}.` }], ["Land"]]);
});

test("an older server's Ready to land (a landing, no mark) reads as marked at its commit, never 'not marked done'", () => {
  const old = queueRow(row({ landing: { state: "ready", commit: SHA } }, { mergeServed: true }));
  assert.deepEqual([old.label, old.mark?.chat, old.reason], ["Ready to land", "Chat: marked done at c0ffee1", undefined]);
});

test("queue off: the same mark reads Done with no Land and no reason; unmarked reads Not marked done", () => {
  const done = queueRow(row({ landing: { state: "ready", commit: SHA }, mark }, { mergeServed: true, mergeProject: { target: "master", checks: "declared", off: true } }));
  assert.deepEqual([done.key, done.label, done.reason, rowButtons(done)], ["done", "Done", undefined, []]);
  assert.equal(done.mark?.chat, "Chat: marked done at c0ffee1");
  assert.equal(done.mark?.notReady, undefined);
  // The server's own Done (no landing where the queue doesn't serve): the same row.
  const served = queueRow(row({ done: true, mark }));
  assert.deepEqual([served.key, served.label, served.reason, rowButtons(served)], ["done", "Done", undefined, []]);
  const plain = queueRow(row({}));
  assert.deepEqual([plain.label, plain.reason, rowButtons(plain)], ["Not marked done", "Not ready: its chat hasn't marked it done", []]);
});

test("markLines puts them in reading order and leaves out what doesn't hold", () => {
  assert.deepEqual(Object.keys(markLines({ ...clean, mark: { ...mark, unchecked: "x" }, chat: { workers: 1 } }, 1)), ["chat", "unchecked", "code", "note"]);
  assert.deepEqual(Object.keys(markLines(clean, 1)), ["chat", "code", "notReady"]);
});

test("the Merge Queue tab's ready list: marked branches first, the rest apart, each part in the list's order", () => {
  const e = (branch: string, marked: boolean) => ({ branch, worktree: `/${branch}`, commit: SHA, ahead: 1, ...(marked ? { mark } : {}) });
  const parts = readyParts([e("a", false), e("b", true), e("c", false), e("d", true)]);
  assert.deepEqual([parts.marked.map((r) => r.branch), parts.unmarked.map((r) => r.branch)], [["b", "d"], ["a", "c"]]);
  assert.deepEqual(readyParts(undefined), { marked: [], unmarked: [] });
  // Within the marked part, Ready to land first; a marked branch something still holds up after it, each in order.
  const held = (branch: string) => ({ ...e(branch, true), notReady: "a temporary commit" });
  const order = readyParts([held("h1"), e("r1", true), e("u1", false), held("h2"), e("r2", true)]);
  assert.deepEqual([order.marked.map((r) => r.branch), order.unmarked.map((r) => r.branch)], [["r1", "r2", "h1", "h2"], ["u1"]]);
});

test("a ready list row's lines: the entry's mark and blocker, its chat's checks and other work", () => {
  const trees: WorktreeReadiness[] = [{ path: "/a", branch: "a", state: "ready", lastCheck: { at: 1, ok: true }, chat: { openQuestions: 2 }, mark: { commit: "old", at: 0 } }];
  const unmarked = readyRowLines({ branch: "a", worktree: "/a", ahead: 2 }, trees)!;
  assert.deepEqual(unmarked, { chat: "Chat: not marked done", code: "Code: nothing uncommitted · 2 commits ahead · checks passed", notReady: "Not ready: its chat hasn't marked it done", note: "Its chat has 2 open questions" }, "the entry speaks for the mark, not a stale reading");
  const marked = readyRowLines({ branch: "a", worktree: "/a", ahead: 2, mark: { ...mark, unchecked: "the docs" }, notReady: "1 uncommitted file" }, undefined)!;
  assert.deepEqual([marked.chat, marked.unchecked, marked.notReady], ["Chat: marked done at c0ffee1", "Not checked: the docs", "1 uncommitted file."]);
  // The chat's tree carries the caution: the ready row says it.
  const cautioned = readyRowLines({ branch: "a", worktree: "/a", ahead: 2, mark }, [{ ...trees[0]!, landing: { state: "ready", commit: SHA }, caution: "Chat's last test run failed at c0ffee1" }])!;
  assert.deepEqual(cautioned.cautions, [{ state: "caution", text: "Chat's last test run failed at c0ffee1." }]);
  assert.equal(readyRowLines({ branch: "a", worktree: "/a", ahead: 1, draftsOnly: 2 }, trees), undefined, "only drafts: their own line");
});

test("what an extension says is a line after Sova's own, each answer in its own words; no answer moves the row or its Land", () => {
  const from = { id: "guard", title: "Guard" };
  const own: BranchCaution = { state: "caution", text: "Chat's last test run failed at c0ffee1" };
  const said: [BranchCaution, string, boolean][] = [
    [{ from, state: "pass", text: "4 promises hold" }, "Guard: passed · 4 promises hold", false],
    [{ from, state: "running", text: "2 of 4 done" }, "Guard: still running · 2 of 4 done", false],
    [{ from, state: "fail", text: "1 promise is broken" }, "Guard: failed · 1 promise is broken", true],
    [{ from, state: "unsure", text: "the judge disagreed" }, "Guard: unsure · the judge disagreed", true],
    [{ from, state: "couldnt-run", text: "no browser" }, "Guard: couldn't run · no browser", true],
    [{ from, state: "unchecked", text: "it's off" }, "Guard: not checked, it's off.", false],
    [{ from, state: "unsaid", text: "c0ffee1" }, "Guard: nothing said yet for c0ffee1.", false],
  ];
  const plain = queueRow(row({ landing: { state: "ready", commit: SHA }, mark }, { mergeServed: true }));
  for (const [c, line, warn] of said) {
    const w = cautionLineWords(c);
    assert.deepEqual([w.lead + w.rest, w.warn], [line, warn]);
    assert.equal(/passed/.test(line), c.state === "pass", "only pass reads as passed");
    const r = queueRow(row({ landing: { state: "ready", commit: SHA }, mark, caution: own.text, cautions: [own, c] }, { mergeServed: true }));
    assert.deepEqual([r.key, r.label, r.tone, r.reason, rowButtons(r)], [plain.key, plain.label, plain.tone, plain.reason, rowButtons(plain)], c.state);
    assert.deepEqual(r.mark?.cautions, [{ ...own, text: `${own.text}.` }, c]);
    assert.deepEqual(cautionsForLand([own, c]), c.state === "pass" ? [own] : [own, c], "Land's confirm repeats all but a passed one");
  }
  assert.equal(cautionsTitle({ cautions: [own, said[2]![0], said[5]![0]] }), "Chat's last test run failed at c0ffee1. Guard: failed · 1 promise is broken. Guard: not checked, it's off.");
});
