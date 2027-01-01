// Run: pnpm test -- src/lib/ready-mark-moves.browser.test.ts (Solid's reactive build).
// A branch's row as its reading changes under it (§chat.worktrees/ready-to-land). The Merge Queue page's rows have no id,
// so a new reading is written into the rows by their place: when the upper one leaves, the next takes over its row, and
// every line must follow. Drawn through the page's own poll; the Worktrees window's row is the window's own.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MergeReady } from "../../shared/merge-queue";
import type { MarkCounts } from "../../shared/spec-ledger";
import type { WorktreeReadiness } from "../../shared/protocol";
import { bootUniversal } from "./universal-mount.test.helper";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const { createPoll } = await import("./poll");
const { readyParts, readyRowLines } = await import("./merge-queue");

const MODAL = new URL("../components/WorktreesModal.tsx", import.meta.url);
const counts = (more: Partial<MarkCounts>): MarkCounts => ({ matches: 2, differs: 0, unchecked: 0, open: 0, ...more });
const sha = (c: string) => c.repeat(40);
const ready = (branch: string, c: string, ahead: number, mark: { reviewed?: MarkCounts; unchecked?: string } | null): MergeReady =>
  ({ branch, commit: sha(c), worktree: `/work/${branch}`, ahead, ...(mark ? { mark: { commit: sha(c), at: 1, ...mark } } : {}) }) as MergeReady;
const tick = () => new Promise((r) => setTimeout(r, 0));

test("the Merge Queue page: two marked branches, the upper one leaves, and the other's row says its own lines", async () => {
  const env = await bootUniversal();
  try {
    const { MarkLinesView } = await env.importModule(MODAL);
    const A = ready("feat/a", "a", 1, { reviewed: counts({ all: true }), unchecked: "a phone" }), B = ready("feat/b", "b", 3, { reviewed: counts({ open: 2 }), unchecked: "the dark theme" });
    let poll!: ReturnType<typeof createPoll<{ ready: MergeReady[] }>>;
    const Page = () => {
      poll = createPoll(async () => ({ ready: [A, B] }), null);
      return env.shim.createComponent(env.shim.For, {
        get each() { return readyParts(poll.data()?.ready).marked; },
        children: (r: MergeReady) => env.shim.createComponent(MarkLinesView, { get mark() { return readyRowLines(r, undefined); } }),
      });
    };
    env.mount({ Page }, "Page");
    const lines = () => env.findAll((n) => n.kind === "el" && n.tag === "p").map((p) => env.text(p));
    const OF_A = ["Chat: marked done at aaaaaaa", "Reviewed when marked: everything matches what you agreed.", "Not checked: a phone", "Code: nothing uncommitted · 1 commit ahead · no checks run"];
    const OF_B = ["Chat: marked done at bbbbbbb", "Reviewed when marked: 2 differences from what you agreed are open.", "Not checked: the dark theme", "Code: nothing uncommitted · 3 commits ahead · no checks run"];
    await env.until("both rows are drawn", () => lines().length === 8);
    assert.deepEqual(lines(), [...OF_A, ...OF_B]);

    poll.set({ ready: [structuredClone(B)] });
    await tick();
    assert.deepEqual(lines(), OF_B, "the upper one landed");

    // Marked again at a new commit, with other counts and another line of its own; then a mark with neither.
    poll.set({ ready: [ready("feat/b", "c", 4, { reviewed: counts({ settled: true }), unchecked: "a phone" })] });
    await tick();
    assert.deepEqual(lines(), ["Chat: marked done at ccccccc", "Reviewed when marked: nothing is left open.", "Not checked: a phone", "Code: nothing uncommitted · 4 commits ahead · no checks run"]);
    poll.set({ ready: [ready("feat/b", "c", 4, {})] });
    await tick();
    assert.deepEqual(lines(), ["Chat: marked done at ccccccc", "Code: nothing uncommitted · 4 commits ahead · no checks run"]);
  } finally {
    env.cleanup();
  }
});

test("the Worktrees window and the session pane: a branch marked again, or another in its row, says its own counts, and every other line follows too", async () => {
  const env = await bootUniversal();
  try {
    const modal = await env.importModule(MODAL);
    const tree = (c: string, ahead: number, over: Partial<WorktreeReadiness>, name = "feat-a") => ({
      path: `/work/${name}`, branch: name, status: "active", exists: true, hasAgentDir: false, runningWorkers: 0, mergeServed: true,
      mergeProject: { id: "prj_1", root: "/work/main", target: "main", checks: "declared", review: false },
      mergeStats: { head: sha(c), ahead, added: 1, removed: 0 },
      readiness: { path: `/work/${name}`, branch: name, state: "ready", landing: { state: "ready", commit: sha(c) }, ...over },
    });
    const [worktree, setWorktree] = env.solid.createSignal(tree("a", 1, { mark: { commit: sha("a"), at: 1, reviewed: counts({ all: true }), unchecked: "a phone" }, caution: "Chat's last test run failed at aaaaaaa: 1 failing file", chat: { openQuestions: 4 } }));
    env.mount(modal, "WorktreeQueueRow", { get worktree() { return worktree(); } });
    const lines = () => env.findAll((n) => n.kind === "el" && n.tag === "p").map((p) => env.text(p)).filter((l) => /^(Chat:|Reviewed|Not checked|Code|Caution|Its chat)/.test(l));
    assert.deepEqual(lines(), ["Chat: marked done at aaaaaaa", "Reviewed when marked: everything matches what you agreed.", "Not checked: a phone", "Code: nothing uncommitted · 1 commit ahead · no checks run", "Caution: Chat's last test run failed at aaaaaaa: 1 failing file.", "Its chat has 4 open questions"]);
    setWorktree(tree("b", 2, { mark: { commit: sha("b"), at: 2, reviewed: counts({ open: 2 }), unchecked: "the dark theme" }, caution: "Chat's last test run failed at bbbbbbb: 2 failing files", chat: { openQuestions: 1 } }));
    await tick();
    assert.deepEqual(lines(), ["Chat: marked done at bbbbbbb", "Reviewed when marked: 2 differences from what you agreed are open.", "Not checked: the dark theme", "Code: nothing uncommitted · 2 commits ahead · no checks run", "Caution: Chat's last test run failed at bbbbbbb: 2 failing files.", "Its chat has 1 open question"]);
    // Marked again with neither; then another branch's reading in the same row, as when the one above it left.
    setWorktree(tree("c", 2, { mark: { commit: sha("c"), at: 3 } }));
    await tick();
    assert.deepEqual(lines(), ["Chat: marked done at ccccccc", "Code: nothing uncommitted · 2 commits ahead · no checks run"]);
    setWorktree(tree("a", 1, { mark: { commit: sha("a"), at: 1, reviewed: counts({ all: true }), unchecked: "a phone" } }));
    await tick();
    setWorktree(tree("d", 5, { mark: { commit: sha("d"), at: 4, reviewed: counts({ open: 1 }), unchecked: "a tablet" } }, "feat-d"));
    await tick();
    assert.deepEqual(lines(), ["Chat: marked done at ddddddd", "Reviewed when marked: 1 difference from what you agreed is open.", "Not checked: a tablet", "Code: nothing uncommitted · 5 commits ahead · no checks run"]);
  } finally {
    env.cleanup();
  }
});
