// The Worktrees row as drawn (src/components/WorktreesModal.tsx WorktreeQueueRow, the modal's and the session pane's):
// the chat's say-so apart from the code's facts, the one reason line, the quiet note, and Land where it is today
// (§chat.worktrees/ready-to-land). Drawn with Solid's SSR build (src/lib/align-card-ssr.mjs), as session-row.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedLine, checkedMarkLine } from "../../shared/mark-line";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const solid = await import("solid-js");
const { renderToString } = await import("solid-js/web");
const { WorktreeQueueRow } = await importSsr(new URL("../components/WorktreesModal.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
type QueueWorktree = import("../components/WorktreesModal").QueueWorktree;

const SHA = "c0ffee1".padEnd(40, "0");
const tree = (over: object = {}): QueueWorktree =>
  ({
    path: "/work/feat-a",
    branch: "feat/a",
    status: "active",
    exists: true,
    hasAgentDir: false,
    runningWorkers: 0,
    mergeServed: true,
    mergeProject: { id: "prj_1", root: "/work/main", target: "main", checks: "declared", review: false },
    mergeStats: { head: SHA, ahead: 3, added: 10, removed: 2 },
    readiness: { path: "/work/feat-a", branch: "feat/a", state: "ready", lastCheck: { at: 1, ok: true } },
    ...over,
  }) as QueueWorktree;
const reading = (over: object) => ({ path: "/work/feat-a", branch: "feat/a", state: "ready", lastCheck: { at: 1, ok: true }, ...over });

/** The row's visible text, one line per block, without markup. */
const draw = (w: QueueWorktree): string =>
  renderToString(() => solid.createComponent(WorktreeQueueRow as never, { worktree: w } as never) as never)
    .replace(/<!--[^>]*-->/g, "")
    .replace(/<\/(p|div|li|button)>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#39;/g, "'")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");

test("a marked, ready row: Ready to land, the chat's mark, what it didn't check, the code's facts, the quiet note, Land", () => {
  const text = draw(tree({ readiness: reading({ landing: { state: "ready", commit: SHA }, mark: { commit: SHA, at: 1, unchecked: "the Safari layout" }, chat: { openQuestions: 4 } }) }));
  for (const line of ["Ready to land", "Chat: marked done at c0ffee1", "Not checked: the Safari layout", "Code: nothing uncommitted · 3 commits ahead · checks passed", "Its chat has 4 open questions", "Land"])
    assert.ok(text.includes(line), `${line}\n---\n${text}`);
  assert.doesNotMatch(text, /Not ready/);
  // Reading order: the chat's say-so, then the code, then the note.
  assert.ok(text.indexOf("Chat: marked") < text.indexOf("Code:") && text.indexOf("Code:") < text.indexOf("Its chat has"), text);
});

test("a mark whose work was reviewed: Sova's own counts between the mark and what wasn't checked; none without a review", () => {
  const marked = (mark: object) => draw(tree({ readiness: reading({ landing: { state: "ready", commit: SHA }, mark: { commit: SHA, at: 1, unchecked: "the Safari layout", ...mark } }) }));
  const text = marked({ reviewed: { matches: 36, differs: 4, unchecked: 2, open: 4 } });
  assert.match(text, /marked done at c0ffee1\nReviewed: 36 match, 4 differ, 2 couldn't be checked\. 4 differences are open\.\nNot checked: the Safari layout\n/);
  assert.match(text, /^.*Ready to land/m, "a difference left open holds nothing");
  assert.doesNotMatch(marked({}), /Reviewed/);
});

test("an older mark that says it was checked: its line whole, with no Not checked before it", () => {
  const text = draw(tree({ readiness: reading({ landing: { state: "ready", commit: SHA }, mark: { commit: SHA, at: 1, unchecked: checkedMarkLine(1) } }) }));
  assert.ok(text.split("\n").includes(checkedLine(checkedMarkLine(1))!), text);
  assert.doesNotMatch(text, /Not checked/);
});

test("an unmarked clean row: Not marked done, its one reason, Land kept", () => {
  const text = draw(tree({ readiness: reading({ notReady: "its chat hasn't marked it done" }) }));
  for (const line of ["Not marked done", "Chat: not marked done", "Code: nothing uncommitted · 3 commits ahead · checks passed", "Not ready: its chat hasn't marked it done", "Land"]) assert.ok(text.includes(line), `${line}\n---\n${text}`);
  assert.doesNotMatch(text, /Ready to land|Ready to merge|Waiting for your OK/);
});

test("queue off: the marked row reads Done, with no Land", () => {
  const text = draw(tree({ mergeServed: undefined, mergeProject: { id: "prj_1", root: "/work/main", target: "main", checks: "declared", review: false, off: true }, readiness: reading({ done: true, mark: { commit: SHA, at: 1 } }) }));
  assert.ok(text.includes("Done") && text.includes("Chat: marked done at c0ffee1"), text);
  assert.doesNotMatch(text, /\bLand\b|Not ready/);
});
