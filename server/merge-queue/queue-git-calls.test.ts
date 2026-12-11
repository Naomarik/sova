// §app.merge-queue/view, §app.merge-queue/run: the Git a view asks, and that no answer it gives is older than the input
// it was read from. Every read below is a real git process on a real repository (testing/queue-kit.ts), counted where the
// queue starts it (QueueDeps.git), so a change of shape (one listing per entry, a reused worktree list) is what the
// numbers say, and a stale answer fails here rather than on someone's screen.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { branchLeft } from "../nothing-left";
import { draftsLeft } from "../spec-drafts-state";
import { execGit } from "../worktrees";
import type { Git } from "./guard";
import { branchRows, branchTips, forgetBranchRowsSupport, forgetWorktrees, realGit, worktreesNow, worktreesOf } from "./guard";
import type { MergeQueueView } from "../../shared/merge-queue";
import { type Kit, makeKit, makeRepo, sh } from "./testing/queue-kit";

/** Every git process the queue starts, in the order it starts them (its args). */
interface Counter {
  git: Git;
  calls: string[][];
  /** The folder each call of `calls` ran in, by index. */
  dirs: string[];
  reset(): void;
}
function counting(): Counter {
  const calls: string[][] = [];
  const dirs: string[] = [];
  return {
    calls,
    dirs,
    git: (args, cwd, opts) => {
      calls.push([...args]);
      dirs.push(cwd);
      return realGit(args, cwd, opts);
    },
    reset: () => {
      calls.length = 0;
      dirs.length = 0;
    },
  };
}

/** What one git process is, by the words that tell two apart ("worktree list", "for-each-ref"). */
const kind = (args: string[]): string => `${args[0] ?? ""} ${args[1] ?? ""}`.trim();
const started = (c: Counter, what: string): number => c.calls.filter((args) => kind(args) === what).length;
/** The `ls-tree` reads of the target's draft folders (a view reads the settings file with ls-tree too). */
const draftsLsTree = (c: Counter): number => c.calls.filter((args) => args[0] === "ls-tree" && args.includes(".sova/spec/drafts/")).length;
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
    // Two listings for every branch, never one read per branch: the tips the view looks up, then (in the same rebuild)
    // the Ready facts of each branch whose pair of commits has no saved facts yet.
    assert.equal(ran(c, "for-each-ref"), 2, "one refs listing for the tips, one for every branch's Ready facts");
    assert.equal(c.calls.filter((args) => args[0] === "for-each-ref" && args.some((a) => a.includes("%(ahead-behind:"))).length, 1, "the facts come all at once, with ahead-behind");
    assert.ok(c.calls.some((args) => args[0] === "for-each-ref" && args.includes("refs/heads/")), "and both list the local branches");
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

// ---- the Ready list's kept facts and drafts answers (al_3 parts 1–3) ------------------------------------------------
//
// The list a rebuild answers must be exactly the list plain reads give (the first test: the guard the caches can never
// change it), while a rebuild at commits it already knows starts no Git for them (the second), and a branch that moves
// while the list is being built keeps the facts of the head the rebuild began from (the third). The second and third
// tests fail on the code before the caches: it started rev-list, log and shortstat per branch every rebuild, and had no
// one-call facts listing at all. The first fails against any cache that answers with another pair's, another commit's or
// a stale drafts answer.

/** A draft folder the draft tool can't read: nobody knows its state, so it is never official (nothing-left.test.ts). */
function writeDraft(worktree: string, name: string): void {
  const dir = join(worktree, ".sova", "spec", "drafts", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "draft.json"), "not json");
}

/** Write a file, making its folders. */
function writeFileSyncIn(file: string, text: string): void {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
}

/** A claim file with two claims (the shape pi-config's spec tool writes). */
const CLAIM = "claims/a.md";
const claimText = (x: string) => `# §a — A\n\nThe lede.\n\n## §a/x — X\n\n${x}\n\n## §a/y — Y\n\ny says one thing.\n`;
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** A draft of the folder's own claim file that proposes exactly it (its base holds other words, as a real draft's does):
 *  official, so not the folder's to land, until a claim edit moves the official text away from what it proposes. */
function writeOfficialDraft(worktree: string, name: string): void {
  const current = readFileSync(join(worktree, ".sova", "spec", CLAIM), "utf8");
  const base = claimText("x says it another way.");
  const dir = join(worktree, ".sova", "spec", "drafts", name);
  mkdirSync(join(dir, "base", "claims"), { recursive: true });
  mkdirSync(join(dir, "spec", "claims"), { recursive: true });
  writeFileSync(join(dir, "base", CLAIM), base);
  writeFileSync(join(dir, "spec", CLAIM), current);
  writeFileSync(join(dir, "draft.json"), JSON.stringify({ format: "sova-spec-draft/1", name, base: { files: { [CLAIM]: sha256(base) } }, evidence: [], promotions: [] }));
}

/** The project's own ignore of the drafts folder (Sova's .gitignore does the same), so uncommitted drafts keep the
 *  worktree clean for the one answer and the view's status. */
function ignoreDrafts(root: string): void {
  appendFileSync(join(root, ".git", "info", "exclude"), ".sova/spec/drafts/\n");
}

/** The same for the claims folder, so a claim edit under it is a change of the official spec without a dirty worktree. */
function ignoreClaims(root: string): void {
  appendFileSync(join(root, ".git", "info", "exclude"), ".sova/spec/claims/\n");
}

const linesOf = (short: string): { added?: number; removed?: number } => ({
  added: Number(/(\d+) insertion/.exec(short)?.[1] ?? 0),
  removed: Number(/(\d+) deletion/.exec(short)?.[1] ?? 0),
});

/** One Ready row as this file compares it: the facts and the leftovers, not the chat's marks or summaries. */
interface PlainRow {
  branch: string;
  commit: string;
  ahead: number;
  added?: number;
  removed?: number;
  draftsOnly: number;
  whole: string;
  code: string;
  headAt: string;
}

/** The Ready rows read the plain way, branch by branch: what the kept facts must always answer too. No `at` is given, so
 *  the drafts answer is read afresh every time; the pair and code caches are keyed by the commits they answer for. */
async function plainReady(k: Kit, head: string): Promise<PlainRow[]> {
  const rows: PlainRow[] = [];
  for (const w of await worktreesOf(realGit, k.repo.root)) {
    if (!w.branch || !w.head || w.path === k.repo.root || w.branch === "master" || w.branch === "main" || !existsSync(w.path)) continue;
    const left = await branchLeft({ root: k.repo.root, folder: w.path, branch: w.branch, head: w.head, target: { name: "master", oid: head }, git: execGit });
    if (left?.nothingLeft) continue;
    const draftsOnly = left && !left.code.left ? left.drafts.length : 0;
    const [subject = "", headAt = ""] = sh(w.path, "log", "-1", "--format=%s%x1f%cI", w.head).split("\u001f");
    if (!draftsOnly && /^temp\b/i.test(subject.trim())) continue;
    if (sh(w.path, "status", "--porcelain")) continue;
    rows.push({
      branch: w.branch,
      commit: w.head,
      ahead: Number(sh(w.path, "rev-list", "--count", `${head}..${w.head}`)),
      ...linesOf(sh(w.path, "diff", "--shortstat", `${head}...${w.head}`)),
      draftsOnly,
      whole: left?.whole ?? "unknown",
      code: left?.codeOnly ?? "unknown",
      headAt: headAt.trim(),
    });
  }
  return rows;
}

/** The view's Ready rows in the same shape, in the view's order (git worktree list's, as the plain read walks it). */
function viewReady(v: MergeQueueView): PlainRow[] {
  return (v.ready ?? []).map((r) => ({
    branch: r.branch,
    commit: r.commit,
    ahead: r.ahead,
    ...(r.added !== undefined ? { added: r.added } : {}),
    ...(r.removed !== undefined ? { removed: r.removed } : {}),
    draftsOnly: r.draftsOnly ?? 0,
    whole: r.left?.whole ?? "unknown",
    code: r.left?.code ?? "unknown",
    headAt: r.headAt ?? "",
  }));
}

test("the kept facts answer the Ready list plain reads do, across a branch move, a target move, an edited file, a drafts edit and a claim edit", async () => {
  const c = counting();
  let clock = 1_000_000;
  const k = makeKit({ deps: { git: c.git, publish: undefined, now: () => clock } });
  try {
    const q = await k.q();
    await q.pause("reading the Ready list");
    ignoreDrafts(k.repo.root);
    const a = k.repo.branch("feat/a", { "a.txt": "a\n" });
    const b = k.repo.branch("feat/b", { "b.txt": "b\n" });
    // A row with drafts alone: its commit lands on the target, its draft does not.
    const d = k.repo.branch("feat/d", { "d.txt": "d\n" });
    writeDraft(d.path, "d1");
    sh(k.repo.root, "merge", "-q", "--no-ff", "--no-edit", d.head);
    // A claim edit moves which drafts are official without touching the drafts folder: the kept answer must notice.
    ignoreClaims(k.repo.root);
    const claim = k.repo.branch("feat/claim", { "claim.txt": "c\n" });
    sh(k.repo.root, "merge", "-q", "--no-ff", "--no-edit", claim.head);
    writeFileSyncIn(join(claim.path, ".sova", "spec", CLAIM), claimText("x says one thing."));
    writeOfficialDraft(claim.path, "official");
    writeDraft(claim.path, "d1");
    // A temporary commit's row is kept off the list, and stays off once it has a draft until its code lands.
    const temp = k.repo.branch("feat/temp", { "t.txt": "t\n" }, { message: "TEMP wip" });
    // A fresh rebuild each time: the view's own 15 s keep must not stand in for the caches under test.
    const check = async (step: string): Promise<PlainRow[]> => {
      clock += 16_000;
      const rows = viewReady(await q.view());
      assert.deepEqual(rows, await plainReady(k, k.repo.head()), `${step}: the same Ready list as plain reads`);
      return rows;
    };

    const first = await check("first read");
    assert.deepEqual(
      first.map((r) => [r.branch, r.draftsOnly, r.whole]),
      [
        ["feat/a", 0, "work"],
        ["feat/b", 0, "work"],
        ["feat/claim", 1, "work"],
        ["feat/d", 1, "work"],
      ],
      "feat/temp has no row: its subject reads as a temporary commit",
    );

    // A branch moves: the pair is new, its facts are read for the new head.
    const moved = k.repo.commitOn(a.path, { "a2.txt": "a2\n" }, "one more on feat/a");
    const afterMove = await check("a branch moved");
    assert.deepEqual(
      afterMove.filter((r) => r.branch === "feat/a").map((r) => [r.commit, r.ahead]),
      [[moved, 2]],
    );

    // The target moves: every pair is new, and the size of each change is read again.
    k.repo.commitOn(k.repo.root, { "t.txt": "t\n" }, "the target moves");
    const afterTarget = await check("the target moved");
    assert.deepEqual(afterTarget, afterMove, "same branches, same heads; only the target moved");

    // An edited file: the worktree's leftover work is re-read on the next rebuild (git status stays every rebuild).
    writeFileSync(join(b.path, "edited.txt"), "x\n");
    assert.ok(!(await check("an edited file")).some((r) => r.branch === "feat/b"), "an uncommitted edit keeps the row off the list");
    rmSync(join(b.path, "edited.txt"));
    assert.ok((await check("the edit put away")).some((r) => r.branch === "feat/b"), "and it is back once it is gone");

    // A drafts edit: a second unreadable draft counts, and the folder's removal drops the row.
    writeDraft(d.path, "d2");
    assert.equal((await check("a second draft")).find((r) => r.branch === "feat/d")?.draftsOnly, 2);
    rmSync(join(d.path, ".sova", "spec", "drafts"), { recursive: true, force: true });
    assert.ok(!(await check("the drafts folder gone")).some((r) => r.branch === "feat/d"), "its only leftover work is gone: no row");

    // A claim edit makes the draft that proposed it unofficial, with the drafts folder and both commits untouched: the
    // kept answer must not stand (its key holds the unofficial names for exactly this). Putting the claim back too.
    writeFileSync(join(claim.path, ".sova", "spec", CLAIM), claimText("x says it differently."));
    assert.equal((await check("a claim edit")).find((r) => r.branch === "feat/claim")?.draftsOnly, 2, "the draft that proposed the old claim is unofficial now");
    writeFileSync(join(claim.path, ".sova", "spec", CLAIM), claimText("x says one thing."));
    assert.equal((await check("the claim put back")).find((r) => r.branch === "feat/claim")?.draftsOnly, 1, "the official draft is official again: only d1 is left");

    // A temporary commit whose code landed: off the list while it has no draft, on it once a draft is all that is left.
    sh(k.repo.root, "merge", "-q", "--no-ff", "--no-edit", temp.head);
    assert.ok(!(await check("a landed temporary commit, no draft")).some((r) => r.branch === "feat/temp"));
    writeDraft(temp.path, "t1");
    assert.equal((await check("a landed temporary commit with a draft")).find((r) => r.branch === "feat/temp")?.draftsOnly, 1, "drafts alone keep the row, whatever its subject");

    // A worktree added and removed: its row comes and goes with it.
    const added = join(k.repo.scratch, ".worktrees", "proj-feat-added");
    sh(k.repo.root, "worktree", "add", "-q", "-b", "feat/added", added, "master");
    k.repo.commitOn(added, { "added.txt": "a\n" }, "work on feat/added");
    assert.ok((await check("a worktree added")).some((r) => r.branch === "feat/added"));
    sh(k.repo.root, "worktree", "remove", "--force", added);
    assert.ok(!(await check("a worktree removed")).some((r) => r.branch === "feat/added"));
  } finally {
    await k.done();
  }
});

test("a rebuild at the same commits starts no Git for facts it already has: no ls-tree, rev-list, log or shortstat; git status stays", async () => {
  const c = counting();
  let clock = 1_000_000;
  const k = makeKit({ deps: { git: c.git, publish: undefined, now: () => clock } });
  try {
    const q = await k.q();
    await q.pause("reading the Ready list");
    ignoreDrafts(k.repo.root);
    const a = k.repo.branch("feat/a", { "a.txt": "a\n" });
    writeDraft(a.path, "d1");
    const b = k.repo.branch("feat/b", { "b.txt": "b\n" });
    writeDraft(b.path, "d1");
    // A target commit after the queue's own first read: every pair below is new, so this view reads them all.
    k.repo.commitOn(k.repo.root, { "t.txt": "t\n" }, "the target moves");
    c.reset();
    const first = await q.view();
    assert.deepEqual(
      viewReady(first).map((r) => r.branch),
      ["feat/a", "feat/b"],
    );
    // Two worktrees with drafts, one target commit: one ls-tree names the drafts the target tracks.
    assert.equal(draftsLsTree(c), 1, "the target's draft folders are read once per target commit");

    c.reset();
    clock += 16_000;
    const again = await q.view();
    assert.deepEqual(viewReady(again), viewReady(first), "the same list");
    assert.equal(draftsLsTree(c), 0, "no ls-tree: the target's drafts are known for this commit");
    assert.equal(ran(c, "rev-list"), 0, "no rev-list: every pair's count is known");
    assert.equal(ran(c, "log"), 0, "no log: every head's subject and date are known");
    assert.equal(started(c, "diff --shortstat"), 0, "no shortstat: every pair's change size is known");
    assert.equal(ran(c, "merge-base"), 0, "no leftover-work rule asked again");
    assert.equal(c.calls.filter((args) => args[0] === "rev-parse" && args.includes("HEAD")).length, 0, "no worktree HEAD read: the drafts answer is looked at first");
    // The one process each row's folder sees is git status, every rebuild: the list is as fresh as today.
    const callsIn = (folder: string) => c.calls.filter((_args, i) => c.dirs[i] === folder).map((args) => `${args[0]} ${args[1]}`);
    for (const w of [a, b]) assert.deepEqual(callsIn(w.path), ["--no-optional-locks -c"], `${w.path}: its status, and nothing else`);
  } finally {
    await k.done();
  }
});

test("a branch that moved while the list was built keeps the old head's facts: a listing row at another commit is never used for it", async () => {
  const c = counting();
  let clock = 1_000_000;
  // The one-call listing answers every branch: this stub moves one branch's row to another commit, with that commit's
  // facts, the way a listing read after the rebuild began would see a branch that moved.
  const other = "feat/other";
  const stub: Git = (args, cwd, opts) => {
    if (args[0] !== "for-each-ref" || !args.some((x) => x.includes("%(ahead-behind:"))) return c.git(args, cwd, opts);
    return c.git(args, cwd, opts).then((r) => {
      // The objectname, ahead-behind and subject of `feat/row`'s line replaced: a commit it isn't at any more, with
      // that commit's facts beside it.
      const lines = r.stdout.split("\n").map((line) => {
        const parts = line.split("\0");
        if (parts[0] !== "refs/heads/feat/row") return line;
        return ["refs/heads/feat/row", "f".repeat(40), "99 0", parts[3] ?? "", "moved subject"].join("\0");
      });
      return { ...r, stdout: lines.join("\n") };
    });
  };
  const k = makeKit({ deps: { git: stub, publish: undefined, now: () => clock } });
  try {
    const q = await k.q();
    await q.pause("reading the Ready list");
    const row = k.repo.branch("feat/row", { "row.txt": "r\n" });
    k.repo.branch(other, { "other.txt": "o\n" });
    // A target commit after the queue's own first read: both pairs are new, so this view reads the one-call listing.
    k.repo.commitOn(k.repo.root, { "t.txt": "t\n" }, "the target moves");
    c.reset();
    const v = await q.view();
    assert.equal(c.calls.filter((args) => args[0] === "for-each-ref" && args.some((x) => x.includes("%(ahead-behind:"))).length, 1, "the one-call facts listing ran");
    const ready = viewReady(v);
    assert.deepEqual(
      ready.map((r) => [r.branch, r.commit, r.ahead, r.headAt ? "dated" : "undated"]),
      [
        [other, k.repo.head(other), 1, "dated"],
        ["feat/row", row.head, 1, "dated"],
      ],
      "feat/row keeps the head the rebuild began from, and its own facts",
    );
    assert.equal(ready.find((r) => r.branch === "feat/row")?.branch, "feat/row");
    // Read per branch, as part 1's fallback does: no fact of the moved row was used or saved for this pair.
    assert.ok(ran(c, "rev-list") >= 1 && ran(c, "log") >= 1, "feat/row was read on its own");
    clock += 16_000;
    const again = viewReady(await q.view());
    assert.deepEqual(again, ready, "and the pair is saved from that read: no moved fact comes back");
  } finally {
    await k.done();
  }
});

test("the one-call facts read answers nothing for a target it can't resolve, and the plain tips read is not built on it", async () => {
  const repo = makeRepo({ prefix: "mq-wide-" });
  try {
    const b = repo.branch("feat/x", { "x.txt": "x\n" });
    assert.equal(await branchRows(realGit, repo.root, "f".repeat(40)), null, "a target that isn't a commit: no facts, never an empty map");
    assert.equal(await branchRows(realGit, repo.root, ""), null, "no target: no facts");
    // The view's entries read their tips from branchTips, which this never touches.
    assert.equal((await branchTips(realGit, repo.root)).get("feat/x"), b.head, "the tips still answer");
    const rows = await branchRows(realGit, repo.root, repo.head());
    assert.deepEqual([...rows!.keys()].sort(), ["feat/x", "master"]);
    assert.deepEqual(
      [rows!.get("feat/x")?.oid, rows!.get("feat/x")?.ahead, rows!.get("feat/x")?.headAt],
      [b.head, 1, sh(repo.root, "log", "-1", "--format=%cI", b.head)],
      "the tip, its commits past the target, and its date as %cI gives it",
    );
  } finally {
    repo.done();
  }
});

test("the one-call facts read survives any subject: quotes, a tab, non-ASCII, a unit separator, a folded first paragraph; a TEMP subject still keeps its row off", async () => {
  const c = counting();
  const k = makeKit({ deps: { git: c.git, publish: undefined } });
  try {
    const q = await k.q();
    await q.pause("reading the Ready list");
    const folded = k.repo.branch("feat/folded", { "f.txt": "f\n" }, { message: "first line\nsecond line\n\nbody here" });
    const plain = k.repo.branch("feat/plain", { "p.txt": "p\n" }, { message: 'spaces "quotes" \t and a tab' });
    const sep = k.repo.branch("feat/sep", { "s.txt": "s\n" }, { message: "before\u001fafter" });
    const uni = k.repo.branch("feat/uni", { "u.txt": "u\n" }, { message: "ünïcode ✓ subject" });
    k.repo.branch("feat/temp", { "t.txt": "t\n" }, { message: "TEMP wip" });
    const rows = viewReady(await q.view());
    assert.deepEqual(
      rows.map((r) => [r.branch, r.commit]),
      [
        ["feat/folded", folded.head],
        ["feat/plain", plain.head],
        ["feat/sep", sep.head],
        ["feat/uni", uni.head],
      ],
      "every subject parses: the separator is a NUL, and the subject comes last",
    );
    for (const r of rows) assert.ok(r.headAt, `${r.branch}: its date survives whatever its subject holds`);
  } finally {
    await k.done();
  }
});

test("a git that refuses the one-call facts read is read per branch, the tips keep answering, and it isn't asked again", async () => {
  const c = counting();
  let clock = 1_000_000;
  forgetBranchRowsSupport();
  // Counted here, where the refusal is answered: a refused read never reaches the queue's runner below.
  let refusals = 0;
  const refusing: Git = (args, cwd, opts) => {
    if (args[0] === "for-each-ref" && args.some((x) => x.includes("%(ahead-behind:"))) {
      refusals++;
      return Promise.resolve({ code: 128, stdout: "", stderr: "fatal: unknown field name: ahead-behind" });
    }
    return c.git(args, cwd, opts);
  };
  const k = makeKit({ deps: { git: refusing, publish: undefined, now: () => clock } });
  try {
    const q = await k.q();
    await q.pause("reading the Ready list");
    const row = k.repo.branch("feat/row", { "r.txt": "r\n" });
    const entry = k.repo.branch("feat/entry", { "e.txt": "e\n" });
    await q.add({ branch: "feat/entry", by: "land-button" });
    k.repo.commitOn(entry.path, { "e2.txt": "e2\n" }, "more");
    // A target commit after the queue's own first read: every pair is new, so the per-branch reads are the ones here.
    k.repo.commitOn(k.repo.root, { "t.txt": "t\n" }, "the target moves");
    c.reset();
    const v = await q.view();
    const plain = (await plainReady(k, k.repo.head())).filter((r) => r.branch !== "feat/entry");
    assert.deepEqual(
      viewReady(v).map((r) => [r.branch, r.commit, r.ahead]),
      plain.map((r) => [r.branch, r.commit, r.ahead]),
      "the same rows as the per-branch read gives",
    );
    assert.equal(plain[0]?.branch, "feat/row");
    assert.equal(row.head, plain[0]?.commit);
    assert.ok(ran(c, "rev-list") >= 1 && ran(c, "log") >= 1, "read on its own, as part 1's fallback does");
    assert.equal(v.waiting[0]?.newerCommits, 1, "the entries' tips still answer: a refused wide read empties nothing");
    assert.equal(refusals, 1, "the wide read was asked once");
    // A branch moves, so the next rebuild needs facts no pair answers for; the refusal is remembered, so it asks no
    // read this git will refuse again.
    k.repo.commitOn(row.path, { "r2.txt": "r2\n" }, "one more");
    c.reset();
    clock += 16_000;
    const next = viewReady(await q.view());
    assert.equal(refusals, 1, "still one: the refused read was not asked again");
    assert.equal(next.find((r) => r.branch === "feat/row")?.ahead, 2, "and the new pair was read per branch");
  } finally {
    forgetBranchRowsSupport();
    await k.done();
  }
});

test("a wide read that fails for another reason is asked again next rebuild, and a failed fact is never kept", async () => {
  const c = counting();
  let clock = 1_000_000;
  forgetBranchRowsSupport();
  // The first wide read fails as an unknown exit would (not a missing field, so nothing is remembered); the first
  // per-branch count, log and shortstat of a fact fail too.
  let wide = 0;
  let counts = 0;
  let logs = 0;
  let shorts = 0;
  const flaky: Git = async (args, cwd, opts) => {
    if (args[0] === "for-each-ref" && args.some((x) => x.includes("%(ahead-behind:")) && ++wide <= 2) return { code: 129, stdout: "", stderr: "fatal: unable to read" };
    if (args[0] === "rev-list" && args[1] === "--count" && args.length === 3 && ++counts === 1) return { code: 1, stdout: "", stderr: "fatal: bad object" };
    if (args[0] === "log" && args.includes("--format=%s%x1f%cI") && ++logs === 1) return { code: 1, stdout: "", stderr: "fatal: bad object" };
    if (args[0] === "diff" && args[1] === "--shortstat" && ++shorts === 1) return { code: 1, stdout: "", stderr: "fatal: bad object" };
    return c.git(args, cwd, opts);
  };
  const k = makeKit({ deps: { git: flaky, publish: undefined, now: () => clock } });
  try {
    const q = await k.q();
    await q.pause("reading the Ready list");
    k.repo.branch("feat/row", { "r.txt": "r\n" });
    k.repo.commitOn(k.repo.root, { "t.txt": "t\n" }, "the target moves");
    c.reset();
    const failed = viewReady(await q.view());
    assert.deepEqual(
      failed.map((r) => [r.branch, r.ahead, r.added]),
      [["feat/row", 0, undefined]],
      "a failed read answers as it always has (0 commits, no size), for this rebuild only",
    );
    // Nothing of that failure is kept: the next rebuild reads the facts again and answers them.
    clock += 16_000;
    const healed = viewReady(await q.view());
    assert.deepEqual(healed, await plainReady(k, k.repo.head()), "the true facts, read again");
    assert.equal(wide, 2, "the wide read was tried again");
    assert.equal(counts, 2, "the count was read again");
    assert.equal(logs, 2, "the subject and date were read again");
    assert.equal(shorts, 2, "the size was read again");
  } finally {
    forgetBranchRowsSupport();
    await k.done();
  }
});

test("a drafts answer built on a failed read is not kept: the next read asks git and the proof again", async () => {
  const repo = makeRepo({ prefix: "mq-kept-" });
  try {
    const a = repo.branch("feat/a", { "a.txt": "a\n" });
    const b = repo.branch("feat/b", { "b.txt": "b\n" });
    writeDraft(a.path, "d1");
    writeDraft(b.path, "d1");
    const at = (head: string) => ({ head, targetOid: repo.head() });
    const proof = async () => new Set<string>();
    // The target's draft folders read through an oid failed once: the answer isn't kept, so the next read asks again.
    let lists = 0;
    const flaky: typeof execGit = (args, o) => {
      if (args[0] === "ls-tree" && args.includes(at(a.head).targetOid) && ++lists === 1) return Promise.resolve({ code: 1, stdout: "", stderr: "fatal: bad object" });
      return execGit(args, o);
    };
    const askA = (git: typeof execGit) => draftsLeft(a.path, async () => false, proof, () => "master", { at: at(a.head), git });
    assert.deepEqual(await askA(flaky), ["d1"], "the ref fallback answers this call");
    assert.deepEqual(await askA(flaky), ["d1"]);
    assert.equal(lists, 2, "the failed ls-tree answered that call only: the next one asked again");
    // A proof that threw proved nothing and isn't kept either: it is asked again on the next read.
    let proofs = 0;
    const throwing = async () => {
      if (++proofs === 1) throw new Error("boom");
      return new Set<string>();
    };
    const askB = () => draftsLeft(b.path, async () => false, throwing, () => "master", { at: at(b.head), git: execGit });
    assert.deepEqual(await askB(), ["d1"], "nothing was proved");
    assert.deepEqual(await askB(), ["d1"]);
    assert.equal(proofs, 2, "the proof that threw was not kept: it was asked again");
  } finally {
    repo.done();
  }
});
