// §app.merge-queue/view, §app.merge-queue/run: the Git a view asks, and that no answer it gives is older than the input
// it was read from. Every read below is a real git process on a real repository (testing/queue-kit.ts), counted where the
// queue starts it (QueueDeps.git), so a change of shape (one listing per entry, a reused worktree list) is what the
// numbers say, and a stale answer fails here rather than on someone's screen.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import type { Git } from "./guard";
import { branchTips, forgetWorktrees, realGit, worktreesNow } from "./guard";
import { makeKit, makeRepo, sh } from "./testing/queue-kit";

/** Every git process the queue starts, in the order it starts them (its args). */
interface Counter {
  git: Git;
  calls: string[][];
  reset(): void;
}
function counting(): Counter {
  const calls: string[][] = [];
  return {
    calls,
    git: (args, cwd, opts) => {
      calls.push([...args]);
      return realGit(args, cwd, opts);
    },
    reset: () => {
      calls.length = 0;
    },
  };
}

/** What one git process is, by the words that tell two apart ("worktree list", "for-each-ref"). */
const kind = (args: string[]): string => `${args[0] ?? ""} ${args[1] ?? ""}`.trim();
const started = (c: Counter, what: string): number => c.calls.filter((args) => kind(args) === what).length;
/** The processes whose first word is `word` (a `for-each-ref`'s second word is its format). */
const ran = (c: Counter, word: string): number => c.calls.filter((args) => args[0] === word).length;
/** One branch's tip, read on its own the way a view read every entry's before (guard.ts revParse). */
const revParsed = (c: Counter, ref: string): number => c.calls.filter((args) => args[0] === "rev-parse" && args.includes(`${ref}^{commit}`)).length;

test("a view reads the tips of every open branch in one refs listing, not one rev-parse per entry", async () => {
  const c = counting();
  const k = makeKit({ deps: { git: c.git, publish: undefined } });
  try {
    const q = await k.q();
    await q.pause("reading the view");
    const branches = ["feat/a", "feat/b", "feat/c"].map((name) => ({ name, tree: k.repo.branch(name, { "one.txt": `${name}\n` }) }));
    for (const { name } of branches) await q.add({ branch: name, by: "land-button" });
    // Each branch moves past its pinned commit: exactly the case the view counts per entry.
    for (const { tree } of branches) k.repo.commitOn(tree.path, { "more.txt": `${tree.head}\n` }, `more on ${tree.head.slice(0, 7)}`);
    c.reset();
    const v = await q.view();
    assert.equal(ran(c, "for-each-ref"), 1, "one refs listing for every branch the view looks up");
    assert.ok(c.calls.some((args) => args[0] === "for-each-ref" && args.includes("refs/heads/")), "and it lists the local branches");
    for (const { name } of branches) assert.equal(revParsed(c, `refs/heads/${name}`), 0, `${name}: no rev-parse of its own`);
    assert.deepEqual(
      v.waiting.map((e) => [e.branch, e.newerCommits]),
      branches.map(({ name }) => [name, 1]),
      "the answer is each branch's own tip: one commit past each pin",
    );
  } finally {
    await k.done();
  }
});

test("a view with nothing changed starts no worktree list, and one where a worktree appears, moves or goes reads it again", async () => {
  const c = counting();
  const k = makeKit({ deps: { git: c.git, publish: undefined } });
  try {
    const q = await k.q();
    await q.view();
    c.reset();
    const same = await q.view();
    assert.equal(started(c, "worktree list"), 0, "nothing changed: the worktrees it read are still the answer");
    assert.equal(same.ready, undefined, "and there is no branch work in it");
    // Appears.
    const b = k.repo.branch("feat/new", { "new.txt": "n\n" });
    c.reset();
    const seen = await q.view();
    assert.equal(started(c, "worktree list"), 1, "a worktree appeared: git is asked");
    assert.deepEqual(seen.ready?.map((r) => [r.branch, r.commit, r.worktree]), [["feat/new", b.head, b.path]]);
    c.reset();
    await q.view();
    assert.equal(started(c, "worktree list"), 0, "and its answer is reused again");
    // Moves: the folder changes, the branch and its work do not.
    const moved = join(k.repo.scratch, ".worktrees", "proj-moved");
    sh(k.repo.root, "worktree", "move", b.path, moved);
    c.reset();
    const atMoved = await q.view();
    assert.equal(started(c, "worktree list"), 1, "a worktree moved: git is asked");
    assert.deepEqual(atMoved.ready?.map((r) => [r.branch, r.commit, r.worktree]), [["feat/new", b.head, moved]]);
    // Goes.
    sh(k.repo.root, "worktree", "remove", "--force", moved);
    c.reset();
    const gone = await q.view();
    assert.equal(started(c, "worktree list"), 1, "a worktree went: git is asked");
    assert.equal(gone.ready, undefined, "and its row with it");
  } finally {
    await k.done();
  }
});

test("the facts a view answers with are never older than their input: a commit, a moved detached HEAD and a gone branch are in the very next view", async () => {
  const c = counting();
  const k = makeKit({ deps: { git: c.git, publish: undefined } });
  try {
    const q = await k.q();
    await q.pause("reading the view");
    const row = k.repo.branch("feat/row", { "one.txt": "1\n" });
    const entry = k.repo.branch("feat/work", { "one.txt": "1\n" });
    // A detached worktree, the way the queue's own merge copy is made (copy.ts).
    const copy = join(k.repo.scratch, ".worktrees", "proj-copy");
    sh(k.repo.root, "worktree", "add", "--detach", copy, entry.head);
    await q.add({ branch: "feat/work", by: "land-button" });
    const warm = await q.view();
    assert.deepEqual(warm.ready?.map((r) => [r.branch, r.commit]), [["feat/row", row.head]]);
    assert.equal(warm.waiting[0]?.newerCommits, undefined, "feat/work is at its pin");
    // A commit on a branch worktree is in the next view, not after any timer.
    const newer = k.repo.commitOn(row.path, { "two.txt": "2\n" }, "more");
    const after = await q.view();
    assert.deepEqual(after.ready?.map((r) => [r.branch, r.commit]), [["feat/row", newer]], "the row is the new commit at once");
    // A commit on the entry's branch: the view counts it in that same read.
    k.repo.commitOn(entry.path, { "two.txt": "2\n" }, "more");
    assert.equal((await q.view()).waiting[0]?.newerCommits, 1, "and the entry counts its own new commit at once");
    // A move inside the detached worktree changes its HEAD, which is part of the worktrees' own records.
    sh(copy, "commit", "-q", "--allow-empty", "-m", "a move in the copy");
    c.reset();
    await q.view();
    assert.equal(started(c, "worktree list"), 1, "a detached worktree's HEAD moved: git is asked");
    c.reset();
    await q.view();
    assert.equal(started(c, "worktree list"), 0, "and then it is reused again");
    // The branch goes: no tip, exactly as the rev-parse this replaces answered.
    sh(k.repo.root, "worktree", "remove", "--force", entry.path);
    sh(k.repo.root, "branch", "-D", "feat/work");
    const gone = await q.view();
    assert.equal(gone.waiting[0]?.branch, "feat/work");
    assert.equal(gone.waiting[0]?.newerCommits, undefined, "a branch that is gone has no tip");
    assert.ok(gone.ready?.some((r) => r.branch === "feat/row" && r.commit === newer), "and the rest of the view is unmoved");
    assert.ok(!gone.ready?.some((r) => r.branch === "feat/work"));
  } finally {
    await k.done();
  }
});

test("worktrees are reused only where the repository's own records can prove them: a linked checkout asks git every time", async () => {
  const repo = makeRepo({ prefix: "mq-trees-" });
  try {
    const c = counting();
    const b = repo.branch("feat/linked", { "l.txt": "l\n" });
    forgetWorktrees(b.path);
    const tips = await branchTips(c.git, b.path);
    const first = await worktreesNow(c.git, b.path, tips);
    assert.equal(first.length, 2, "the main checkout and this one");
    assert.equal(started(c, "worktree list"), 1);
    // `HEAD` and the worktrees folder are the main checkout's: a linked one can prove nothing of them, so nothing is kept.
    await worktreesNow(c.git, b.path, tips);
    assert.equal(started(c, "worktree list"), 2, "nothing of its records could be proved: git is asked again");
    // The same read on the main checkout keeps its answer, heads taken from the tips read now.
    const main = await worktreesNow(c.git, repo.root, tips);
    assert.equal(started(c, "worktree list"), 3);
    const again = await worktreesNow(c.git, repo.root, tips);
    assert.equal(started(c, "worktree list"), 3, "reused: the records are the same");
    assert.deepEqual(again, main);
  } finally {
    forgetWorktrees(repo.root);
    repo.done();
  }
});
