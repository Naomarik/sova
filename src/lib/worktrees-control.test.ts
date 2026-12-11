// The composer's worktrees control (src/components/WorktreesControl.tsx), drawn with Solid's SSR build: when every
// branch the chat tracks has landed it says "N landed" with the green double check in place of the branch glyph; a
// mixed chat keeps its most urgent state or "N worktrees" beside the branch glyph.
import assert from "node:assert/strict";
import { test } from "node:test";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const solid = await import("solid-js");
const { WorktreesControl } = await importSsr(new URL("../components/WorktreesControl.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
type QueueWorktree = import("../components/WorktreesModal").QueueWorktree;

const SHA = "a".repeat(40);
const wt = (branch: string, over: Partial<QueueWorktree> = {}): QueueWorktree =>
  ({ path: `/w/${branch}`, branch, status: "active", how: "created", exists: true, hasAgentDir: false, runningWorkers: 0, mergeServed: true, mergeProject: { id: "prj_1", root: "/r", target: "main", checks: "declared", review: false }, ...over }) as QueueWorktree;
const landed = (branch: string, over: Partial<QueueWorktree> = {}) => wt(branch, { queue: { id: `me_${branch}`, project: "prj_1", state: "landed", commit: SHA, notes: [] } as never, ...over });

const draw = (rows: QueueWorktree[]): string => renderToString(() => solid.createComponent(WorktreesControl as never, { rows, title: "Fix the build" } as never)).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[^>]*-->/g, "");
const iconsOf = (html: string) => [...html.matchAll(/--icon:url\(\/icons\/([a-z-]+)\.svg\)/g)].map((m) => m[1]);
const wordsOf = (html: string) => /<span class="text-num run-status-wide">([^<]*)<\/span>/.exec(html)?.[1];

test("every branch landed, any of the three ways: the double check and \"N landed\"; its name keeps the breakdown", () => {
  const html = draw([landed("a"), wt("b", { mergedInto: { target: "main", sha: SHA } }), landed("c", { exists: false })]);
  assert.deepEqual(iconsOf(html), ["check-double"], "the double check stands in for the branch glyph");
  assert.match(html, /class="icon icon-sm wt-landed-mark"/, "in the success tone");
  assert.equal(wordsOf(html), "3 landed");
  assert.doesNotMatch(html, /wt-dot/, "no dot: the mark is green itself");
  assert.match(html, /aria-label="Worktrees: 3 landed \(1 landed · 1 merged · 1 cleaned up\)"/);
  // One landed: the same, and the name says it once.
  const one = draw([landed("a")]);
  assert.equal(wordsOf(one), "1 landed");
  assert.match(one, /aria-label="Worktrees: 1 landed"/);
});

test("a mixed chat keeps today's words beside the branch glyph; a near-miss is not landed", () => {
  for (const [rows, words] of [
    [[landed("a"), wt("b", { readiness: { path: "/w/b", branch: "b", state: "in-progress", dirtyCount: 1 } as never })], "2 worktrees"],
    [[landed("a"), wt("b", { queue: { id: "me_b", project: "prj_1", state: "needs-fix", commit: SHA, notes: [] } as never })], "1 needs a fix"],
    [[landed("a"), wt("b", { readiness: { path: "/w/b", branch: "b", state: "stale" } as never })], "2 worktrees"],
    [[landed("a"), wt("b", { exists: false })], "2 worktrees"],
  ] as [QueueWorktree[], string][]) {
    const html = draw(rows);
    assert.equal(wordsOf(html), words, words);
    assert.deepEqual(iconsOf(html), ["branch"], `${words}: the branch glyph, no double check`);
  }
  // Dropped ones are left out: what's left decides.
  assert.equal(wordsOf(draw([landed("a"), wt("b", { status: "dropped" })])), "1 landed");
});
