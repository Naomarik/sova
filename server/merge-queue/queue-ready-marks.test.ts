// The Merge Queue tab's Ready list (§app.merge-queue/view): each row carries its chat's done mark only at the row's tip
// (from the chat's last readiness reading, QueueDeps.treeReading), and marked rows come first.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorktreeReadiness } from "../../shared/protocol";
import { readyRowLines } from "../../src/lib/merge-queue";
import { marksShown } from "./queue";
import { makeKit } from "./testing/queue-kit";

test("marked rows first; a mark at another commit is no mark of the row's; a carried mark counts only at the head the reading read Ready to land", async () => {
  const readings = new Map<string, { mark?: WorktreeReadiness["mark"]; notReady?: string; landingCommit?: string }>();
  const k = makeKit({ deps: { treeReading: async (wt: string) => readings.get(wt) } });
  try {
    const a = k.repo.branch("feat/a", { "a.txt": "a\n" });
    const b = k.repo.branch("feat/b", { "b.txt": "b\n" });
    const q = await k.q();
    const tipOf = async (branch: string) => (await q.view({ fresh: true })).ready!.find((r) => r.branch === branch)!.commit;
    const tipB = await tipOf("feat/b");
    readings.set(b.path, { mark: { commit: tipB, at: 1, unchecked: "no browser check" } });
    readings.set(a.path, { notReady: "its chat hasn't marked it done" });
    const v = await q.view({ fresh: true });
    const order = v.ready!.filter((r) => r.branch === "feat/a" || r.branch === "feat/b").map((r) => r.branch);
    assert.deepEqual(order, ["feat/b", "feat/a"], "marked first");
    assert.deepEqual(v.ready!.find((r) => r.branch === "feat/b")!.mark, { commit: tipB, at: 1, unchecked: "no browser check" });
    assert.equal(v.ready!.find((r) => r.branch === "feat/a")!.notReady, "its chat hasn't marked it done");
    // What the review came to goes with the mark, and the row says it as the chat's own row does.
    const reviewed = { matches: 2, differs: 0, unchecked: 0, open: 1, stale: true as const };
    readings.set(b.path, { mark: { commit: tipB, at: 1, reviewed } });
    const row = (await q.view({ fresh: true })).ready!.find((r) => r.branch === "feat/b")!;
    assert.deepEqual([row.mark!.reviewed, readyRowLines(row, undefined)!.reviewed], [reviewed, "Reviewed when marked: 1 difference is open."]);
    readings.set(b.path, { mark: { commit: "0".repeat(40), at: 1 } });
    assert.equal((await q.view({ fresh: true })).ready!.find((r) => r.branch === "feat/b")!.mark, undefined, "a mark at another commit");
    readings.set(b.path, { mark: { commit: "0".repeat(40), at: 1, carried: true }, landingCommit: tipB });
    assert.ok((await q.view({ fresh: true })).ready!.find((r) => r.branch === "feat/b")!.mark, "carried to the row's tip");
    readings.set(b.path, { mark: { commit: "0".repeat(40), at: 1, carried: true }, landingCommit: "1".repeat(40) });
    assert.equal((await q.view({ fresh: true })).ready!.find((r) => r.branch === "feat/b")!.mark, undefined, "carried to another head");
  } finally {
    await k.done();
  }
});

test("the lists are sent again when anything a row says of the mark changed: its commit, what wasn't checked, what the review came to, or why it isn't Ready", () => {
  const tree = { path: "/w", mark: { commit: "a", at: 1, reviewed: { matches: 2, differs: 0, unchecked: 0, open: 1 } } }, shown = marksShown([tree]);
  assert.equal(marksShown([structuredClone(tree)]), shown);
  for (const other of [{ ...tree, mark: { ...tree.mark, commit: "b" } }, { ...tree, mark: { ...tree.mark, unchecked: "a phone" } }, { ...tree, mark: { ...tree.mark, reviewed: { ...tree.mark.reviewed, open: 0 } } }, { ...tree, notReady: "1 uncommitted file" }, { path: "/w" }])
    assert.notEqual(marksShown([other]), shown, JSON.stringify(other));
});
