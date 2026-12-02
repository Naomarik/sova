// A branch row's mark lines: the chat's say-so apart from the code's facts (§chat.worktrees/ready-to-land).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorktreeReadiness } from "../../shared/protocol";
import { chatActivityNote, chatLine, checksWords, codeLine, markLines, notReadyLine, uncheckedLine, type MarkReading } from "./ready-mark";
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
  assert.equal(notReadyLine({ ...clean, notReady: "1 uncommitted file", mark }), "Not ready: 1 uncommitted file");
  assert.equal(notReadyLine(clean), "Not ready: its chat hasn't marked it done");
  assert.equal(notReadyLine({ ...clean, notReady: "its spec drafts don't fit", mark }), "Not ready: its spec drafts don't fit");
  assert.equal(notReadyLine({ state: "in-progress", why: "temporary commit: wip", mark }), "Not ready: temporary commit: wip");
  assert.equal(notReadyLine({ state: "in-progress", why: "temporary commit: wip" }), "Not ready: temporary commit: wip", "a code fact before the mark");
  // A conflict never blocks Ready, so it is never the reason.
  assert.equal(notReadyLine({ state: "in-progress", why: "conflicts with master: 2 files" }), "Not ready: its chat hasn't marked it done");
  // A clean state's why ("checks passed") is no blocker.
  assert.equal(notReadyLine({ state: "ready", why: "checks passed", mark }), undefined);
});

test("the chat's other work is a quiet note, never a blocker", () => {
  assert.equal(chatActivityNote(undefined), undefined);
  assert.equal(chatActivityNote({}), undefined);
  assert.equal(chatActivityNote({ openQuestions: 4 }), "Its chat has 4 open questions on other work");
  assert.equal(chatActivityNote({ running: true }), "Its chat is working now");
  assert.equal(chatActivityNote({ workers: 2 }), "Its chat has 2 workers running");
  assert.equal(chatActivityNote({ openQuestions: 1, running: true }), "Its chat is working now and has 1 open question on other work");
  assert.equal(chatActivityNote({ running: true, workers: 2, openQuestions: 3 }), "Its chat is working now, has 2 workers running, and has 3 open questions on other work");
  // A marked, ready branch stays Ready to land whatever its chat is doing.
  const busy = queueRow({ status: "active", exists: true, branch: "a", mergeServed: true, readiness: { path: "/a", branch: "a", state: "ready", landing: { state: "ready", commit: SHA }, mark, chat: { openQuestions: 4, running: true } } });
  assert.deepEqual([busy.key, busy.label, busy.reason, busy.mark?.note], ["ready", "Ready to land", undefined, "Its chat is working now and has 4 open questions on other work"]);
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
  // Marked, a code fact holds it: not Ready, the fact is the one reason, Land stays.
  const held = queueRow(row({ state: "in-progress", why: "the test run failed", mark }, { mergeServed: true }));
  assert.deepEqual([held.label, held.tone === "success", held.reason, rowButtons(held)], ["In progress", false, "Not ready: the test run failed", ["Land"]]);
  assert.equal(held.mark?.chat, "Chat: marked done at c0ffee1");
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
  assert.deepEqual(unmarked, { chat: "Chat: not marked done", code: "Code: nothing uncommitted · 2 commits ahead · checks passed", notReady: "Not ready: its chat hasn't marked it done", note: "Its chat has 2 open questions on other work" }, "the entry speaks for the mark, not a stale reading");
  const marked = readyRowLines({ branch: "a", worktree: "/a", ahead: 2, mark: { ...mark, unchecked: "the docs" }, notReady: "its last test run here failed" }, undefined)!;
  assert.deepEqual([marked.chat, marked.unchecked, marked.notReady], ["Chat: marked done at c0ffee1", "Not checked: the docs", "Not ready: its last test run here failed"]);
  assert.equal(readyRowLines({ branch: "a", worktree: "/a", ahead: 1, draftsOnly: 2 }, trees), undefined, "only drafts: their own line");
});
