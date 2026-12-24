// Land All in the Worktrees box (lib/land-all): which rows it takes, the order the box lists them in before anything is
// pressed, the rows it leaves out and why, rearranging, and the one set request it sends.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { WorktreeReadiness } from "../../shared/protocol";
import { landAllBody, landAllDone, landAllLabel, landAllPlan, landAllSaid, landAllWords, moveItem, readyOrder, readyToLand, worktreeOrder, type LandAllInput } from "./land-all";

const sha = (c: string) => c.repeat(40);
const reading = (branch: string, x: Partial<WorktreeReadiness> = {}): WorktreeReadiness => ({ path: `/w/${branch}`, branch, state: "ready", ...x }) as WorktreeReadiness;
/** A row of the chat's Worktrees box: served by the queue, its reading as given. */
const row = (branch: string, x: Partial<LandAllInput> = {}, r: Partial<WorktreeReadiness> = {}): LandAllInput => ({ status: "active", exists: true, branch, path: `/w/${branch}`, mergeServed: true, readiness: reading(branch, r), ...x });
/** Ready to land: its chat marked it done at its head (`at`: when), nothing uncommitted. */
const ready = (branch: string, at: number, c = branch[branch.length - 1]!) => row(branch, { mergeStats: { head: sha(c) } as LandAllInput["mergeStats"] }, { landing: { state: "ready", commit: sha(c) }, mark: { commit: sha(c), at } });
const queued = (branch: string, place: number, state = "queued") => row(branch, { queue: { id: `me_${branch}`, state, commit: sha("q"), notes: [], lands: { place } } as unknown as LandAllInput["queue"] }, { landing: { state: "ready", commit: sha("q") } });

describe("which rows Land All takes", () => {
  test("Ready to land only: marked done, nothing uncommitted, not in line", () => {
    assert.equal(readyToLand(ready("feat/a", 1)), true);
    assert.equal(readyToLand(row("feat/b")), false, "not marked done");
    assert.equal(readyToLand(row("feat/c", {}, { state: "in-progress", dirtyCount: 2 })), false, "uncommitted");
    assert.equal(readyToLand(queued("feat/d", 2)), false, "already in line");
    assert.equal(readyToLand({ ...ready("feat/e", 1), mergeServed: undefined }), false, "a repo the queue doesn't serve has no Land");
  });
});

describe("the box's order before anything is pressed", () => {
  test("ready rows in the order they would land: the one marked done first lands first, ties in the chat's order", () => {
    const rows = [ready("feat/late", 300), ready("feat/early", 100), ready("feat/tie-1", 200), ready("feat/tie-2", 200)];
    assert.deepEqual(readyOrder(rows).map((w) => w.branch), ["feat/early", "feat/tie-1", "feat/tie-2", "feat/late"]);
    assert.deepEqual(rows.map((w) => w.branch), ["feat/late", "feat/early", "feat/tie-1", "feat/tie-2"], "never mutates");
  });
  test("in line first in land order, then the ready ones after them in Land All's order, then the rest as tracked", () => {
    const rows = [row("feat/not-done"), ready("feat/b", 200), queued("feat/second", 2), ready("feat/a", 100), queued("feat/now", 1, "checking"), row("feat/dirty", {}, { state: "in-progress", dirtyCount: 1 })];
    assert.deepEqual(worktreeOrder(rows).map((w) => w.branch), ["feat/now", "feat/second", "feat/a", "feat/b", "feat/not-done", "feat/dirty"]);
  });
  test("the plan lands the ready rows in exactly the order the box lists them", () => {
    const rows = [ready("feat/b", 200), row("feat/not-done"), ready("feat/a", 100), queued("feat/q", 1)];
    const listed = worktreeOrder(rows).filter((w) => readyToLand(w)).map((w) => w.branch);
    assert.deepEqual(landAllPlan(rows).items.map((i) => i.branch), listed);
  });
});

describe("the plan", () => {
  test("a branch with something said against it is named with those lines, Sova's own too, a passed one never; as the rows say now, at the commit shown", () => {
    const from = { id: "guard", title: "Guard" };
    const own = { state: "caution" as const, text: "Chat's last test run failed at aaaaaaa." };
    const said = (w: LandAllInput, ...cautions: WorktreeReadiness["cautions"] & object): LandAllInput => ({ ...w, readiness: { ...w.readiness!, cautions } });
    const fail = { from, state: "fail" as const, text: "broken" };
    const pass = { from, state: "pass" as const, text: "fine" };
    const [a, b, c] = [ready("feat/a", 1), ready("feat/b", 2), ready("feat/c", 3)];
    const opened = landAllPlan([said(a, own, fail), said(b, pass), c]).items;
    assert.deepEqual(opened.map((i) => i.branch), ["feat/a", "feat/b", "feat/c"], "it still lands them all");
    assert.deepEqual(landAllSaid(opened, opened), [{ branch: "feat/a", cautions: [own, fail] }]);
    const now = landAllPlan([said(a, pass), said(b, fail), said(ready("feat/c", 3, "d"), fail)]).items;
    assert.deepEqual(landAllSaid(opened, now), [{ branch: "feat/b", cautions: [fail] }], "another commit's lines aren't this one's");
    assert.deepEqual(landAllBody(opened), { checkouts: opened.map((i) => i.path), commits: opened.map((i) => i.commit) }, "nothing of it is sent");
  });
  test("each item carries its folder and the commit the box showed; the ones left out say why; in line and settled say nothing", () => {
    const rows = [
      ready("feat/a", 100),
      ready("feat/b", 200),
      row("feat/not-done"),
      row("feat/dirty", {}, { state: "in-progress", dirtyCount: 1 }),
      queued("feat/q", 1),
      row("feat/merged", { status: "merged" }, { state: "merged", merged: true, left: "nothing" }),
    ];
    const p = landAllPlan(rows);
    assert.deepEqual(p.items, [
      { branch: "feat/a", path: "/w/feat/a", commit: sha("a") },
      { branch: "feat/b", path: "/w/feat/b", commit: sha("b") },
    ]);
    assert.deepEqual(p.leftOut.map((l) => l.branch), ["feat/not-done", "feat/dirty"]);
    assert.deepEqual(p.leftOut.map((l) => l.why), ["Not marked done", "Uncommitted · 1 file not committed"]);
    for (const l of p.leftOut) assert.doesNotMatch(l.why, /Not ready/, "the header says not ready once");
  });
});

describe("rearranging", () => {
  test("an item moves one place earlier or later; at an edge nothing moves; never mutates", () => {
    const list = ["a", "b", "c"];
    assert.deepEqual(moveItem(list, 2, -1), ["a", "c", "b"]);
    assert.deepEqual(moveItem(list, 0, 1), ["b", "a", "c"]);
    assert.deepEqual(moveItem(list, 0, -1), ["a", "b", "c"]);
    assert.deepEqual(moveItem(list, 2, 1), ["a", "b", "c"]);
    assert.deepEqual(list, ["a", "b", "c"]);
  });
});

describe("the set request", () => {
  test("the worktrees in the order they land, each one's commit, strict only for Land All in Order", () => {
    const items = [{ path: "/w/b", commit: sha("b") }, { path: "/w/a", commit: sha("a") }];
    assert.deepEqual(landAllBody(items), { checkouts: ["/w/b", "/w/a"], commits: [sha("b"), sha("a")] });
    assert.deepEqual(landAllBody(items, { strict: true }), { checkouts: ["/w/b", "/w/a"], commits: [sha("b"), sha("a")], strict: true });
  });
  test("commits go only when every one is known (the queue pins all of them or reads each head)", () => {
    assert.deepEqual(landAllBody([{ path: "/w/a", commit: sha("a") }, { path: "/w/b" }]), { checkouts: ["/w/a", "/w/b"] });
  });
});

describe("words", () => {
  test("the button, the confirm in both orders, the toast", () => {
    assert.equal(landAllLabel(3), "Land All (3)");
    const any = landAllWords(3, false);
    const inOrder = landAllWords(3, true);
    assert.equal(any.confirm, "Land 3 Branches");
    assert.equal(inOrder.confirm, "Land 3 in Order");
    assert.match(any.line, /all 3 go in, or none do/);
    assert.equal(inOrder.order, "In order: each one holds the ones after it until it lands or you remove it.");
    assert.match(any.order, /^Any order: /);
    assert.equal(landAllDone(["feat/a", "feat/b"], true), "Landing 2 branches in order: feat/a, feat/b.");
    assert.equal(landAllDone(["feat/a", "feat/b"], false), "Landing 2 branches: feat/a, feat/b.");
  });
});
