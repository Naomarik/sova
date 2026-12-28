// Run: pnpm exec tsx --test server/project-worktrees.test.ts. Real git in throwaway repositories under
// the OS temp dir (deleted after): a coding session's worktree (cut, read, merged back, removed) and
// the promotion commit (only the spec files the promotion changed, skipped with the reason otherwise).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { LOCAL_ONLY_IGNORE } from "./project-worktrees";
import { FAILED_READING_MS, gitRootStats, readWorktreeRefs, refReadingStats, type WorktreeReading } from "./project-worktrees";
import type { Git } from "../pi-config/extensions/worktrees/git.ts";
import { offersMerge } from "../src/lib/coding-worktrees";
import { recordedBranchState } from "../src/lib/project-sessions";
import { runGit } from "../pi-config/extensions/worktrees/git.ts";
import { NO_ANSWER } from "../pi-config/extensions/worktrees/own-drafts.ts";
import { commitSpec, cutWorktree, DETACHED, gitRootOf, mergeBack, NO_COMMITS, NOT_GIT, readWorktree, removeWorktree, specSnapshot, worktreeSlug, type GitRoot } from "./project-worktrees";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "sova-pwt-")));
after(() => rmSync(tmp, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
let n = 0;
/** A repository at <tmp>/r<n>/client with one commit on master (spec manifest included). */
function repo(): string {
  const dir = join(tmp, `r${n++}`, "client");
  mkdirSync(join(dir, ".sova", "spec"), { recursive: true });
  git(dir, "init", "-q", "-b", "master");
  git(dir, "config", "user.email", "t@example.invalid");
  git(dir, "config", "user.name", "T");
  git(dir, "config", "commit.gpgsign", "false");
  writeFileSync(join(dir, ".sova", "spec", "manifest.json"), "{}\n");
  writeFileSync(join(dir, "README.md"), "hi\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "init");
  return dir;
}
async function rootOf(dir: string): Promise<GitRoot> {
  const r = await gitRootOf(dir);
  if ("reason" in r) throw new Error(r.reason);
  return r;
}
const commitIn = (dir: string, file: string, text: string) => {
  writeFileSync(join(dir, file), text);
  git(dir, "add", "--", file);
  git(dir, "commit", "-q", "-m", file);
};

describe("a coding session's worktree", () => {
  test("slugs are branch-safe, at most 40, never empty", () => {
    assert.equal(worktreeSlug("Build the Invoice approval flow, with the payroll export!"), "build-the-invoice-approval-flow-with-the");
    assert.equal(worktreeSlug("¿¿"), "coding");
  });

  test("not in git, no commits, or a detached checkout: the root itself, with the reason", async () => {
    const plain = join(tmp, "plain");
    mkdirSync(plain);
    assert.deepEqual(await gitRootOf(plain), { reason: NOT_GIT });
    const empty = join(tmp, "empty");
    mkdirSync(empty);
    git(empty, "init", "-q");
    assert.deepEqual(await gitRootOf(empty), { reason: NO_COMMITS });
    const det = repo();
    git(det, "checkout", "-q", "--detach");
    assert.deepEqual(await gitRootOf(det), { reason: DETACHED });
  });

  test("cut from the root's HEAD as sova/<name> beside the repo; a subfolder maps into it", async () => {
    const root = repo();
    mkdirSync(join(root, "app"));
    commitIn(root, "app/x.txt", "x\n");
    const cut = await cutWorktree(await rootOf(root), join(root, "app"), "Fix it", undefined, "abc123");
    assert.deepEqual(cut.worktree, { path: join(tmp, `r${n - 1}`, ".worktrees", "client-fix-it-abc123"), branch: "sova/fix-it-abc123", base: git(root, "rev-parse", "HEAD"), target: "master" });
    assert.equal(cut.cwd, join(cut.worktree.path, "app"));
    assert.equal(git(root, "symbolic-ref", "--short", "HEAD"), "master", "the root checkout never switches");
    assert.deepEqual(await readWorktree(cut.worktree, root), { state: "open", merged: false, branch: true, ahead: 0, unmerged: 0, dirty: false, worktree: cut.worktree.path, head: git(root, "rev-parse", cut.worktree.branch) });
    // git refuses (the branch exists): the reason is git's.
    await assert.rejects(cutWorktree(await rootOf(root), root, "Fix it", undefined, "abc123"), /already exists/);
  });

  const wordOf = (r: WorktreeReading) => recordedBranchState({ branch: "b", state: r.state, merged: r.merged, target: "master", dirty: r.dirty, ahead: r.ahead, uncounted: r.uncounted }, null).word;
  /** A repository with a worktree on it, its branch shaped as named. */
  const shaped = async (shape: "untouched" | "took master in" | "a commit, unlanded" | "landed") => {
    const root = repo();
    const { worktree } = await cutWorktree(await rootOf(root), root, "Faults");
    if (shape === "a commit, unlanded" || shape === "landed") commitIn(worktree.path, "mine.txt", "mine\n");
    if (shape === "landed") git(root, "merge", "-q", "--ff-only", worktree.branch);
    if (shape === "took master in") {
      commitIn(root, "others.txt", "o\n");
      git(worktree.path, "merge", "-q", "master");
    }
    return { root, w: worktree };
  };
  const WORDS = { untouched: "No commits yet", "took master in": "No commits yet", "a commit, unlanded": "1 commit ahead", landed: "Already in master" } as const;

  test("a git call that fails, or is killed, never says anything of the branch that isn't so: whichever one", async () => {
    for (const shape of ["took master in", "a commit, unlanded", "landed"] as const) {
      const { root, w } = await shaped(shape);
      let calls = 0;
      const whole = await readWorktree(w, root, async (a, c, e) => (calls++, runGit(a, c, e)));
      assert.deepEqual([wordOf(whole), whole.error], [WORDS[shape], undefined]);
      for (const code of [128, NO_ANSWER])
        for (let k = 0; k < calls; k++) {
          let i = 0;
          let what = "";
          const failing: Git = async (a, c, e) => (i++ === k ? ((what = a.join(" ")), { code, stdout: "", stderr: "fatal: no" }) : runGit(a, c, e));
          const r = await readWorktree(w, root, failing);
          const why = `${shape}, ${code}, ${what}: ${JSON.stringify(r)}`;
          assert.ok(r.error || code === 128, `it says it failed: ${why}`);
          // An empty branch whose history can't be read is told by ancestry (merged), as with no history at all.
          const may: string[] = [WORDS[shape], "Git can't read its branch", ...(shape === "took master in" && what.includes("--git-path") ? ["Already in master"] : [])];
          assert.ok(may.includes(wordOf(r)), why);
          i = 0;
          const refs = await readWorktreeRefs(w, root, failing);
          assert.ok(refs.error || (refs.branch && refs.merged === whole.merged) || may.length === 3, `the session list's: ${why} ${JSON.stringify(refs)}`);
        }
    }
  });

  /** The real git behind a shell that kills it where `kill` says, as the machine or the time limit would. */
  function killable() {
    const at = mkdtempSync(join(tmp, "bin-"));
    const real = process.env.PATH!.split(":").map((d) => join(d, "git")).find((f) => existsSync(f))!;
    writeFileSync(join(at, "kill"), "");
    writeFileSync(join(at, "git"), `#!/bin/sh\nif [ -s '${at}/kill' ]; then case "$*" in *"$(cat '${at}/kill')"*) kill -9 $$;; esac; fi\nexec '${real}' "$@"\n`, { mode: 0o755 });
    const path = process.env.PATH;
    process.env.PATH = `${at}:${path}`;
    return { kill: (what: string) => writeFileSync(join(at, "kill"), what), done: () => void (process.env.PATH = path) };
  }

  test("a killed git is never kept: the next look, with nothing moved, asks again and is right", async () => {
    const g = killable();
    try {
      for (const shape of ["took master in", "a commit, unlanded", "landed"] as const)
        for (const what of ["rev-parse --verify", "merge-base --is-ancestor", "rev-list --count", "--git-path"]) {
          const { root, w } = await shaped(shape);
          g.kill(what);
          const cut = await readWorktree(w, root);
          g.kill("");
          // Its history is asked only of a branch that is in its target.
          assert.equal(!!cut.error, !(shape === "a commit, unlanded" && what === "--git-path"), `${shape}, ${what}: ${JSON.stringify(cut)}`);
          assert.ok([WORDS[shape], "Git can't read its branch"].includes(wordOf(cut)), `${shape}, ${what}: ${JSON.stringify(cut)}`);
          assert.equal(wordOf(await readWorktree(w, root)), WORDS[shape], `${shape}, after ${what}`);
          assert.equal((await readWorktreeRefs(w, root)).merged, shape === "landed");
        }
    } finally {
      g.done();
    }
  });

  test("a branch cut on top of unlanded work and reset to before that point still has work to land", async () => {
    const root = repo();
    git(root, "checkout", "-q", "-b", "side");
    commitIn(root, "one.txt", "1\n");
    commitIn(root, "two.txt", "2\n");
    const { worktree } = await cutWorktree(await rootOf(root), root, "On a side branch");
    const w = { ...worktree, target: "master" };
    git(root, "checkout", "-q", "master");
    const offered = (r: WorktreeReading) => offersMerge({ ...r, path: "/s", running: false, workers: 0, base: w.base });
    const untouched = await readWorktree(w, root);
    assert.deepEqual([wordOf(untouched), offered(untouched)], ["No commits yet", true], "untouched: as ever");
    git(w.path, "reset", "-q", "--hard", "HEAD~1");
    const r = await readWorktree(w, root);
    assert.deepEqual([wordOf(r), offered(r), r.merged, r.unmerged], ["1 commit ahead", true, false, 1]);
    // The count of what its target lacks failing: git's ancestry still says there is some.
    const cut = await readWorktree(w, root, async (a, c, e) => (a[0] === "rev-list" && a[2]!.startsWith("refs/heads/master..") ? { code: 128, stdout: "", stderr: "fatal" } : runGit(a, c, e)));
    assert.deepEqual([wordOf(cut), offered(cut), cut.lacks], ["Git can't read its branch", true, true]);
    await mergeBack(w, root, "Side");
    assert.equal(readFileSync(join(root, "one.txt"), "utf8"), "1\n", "and Merge Branch lands it");
    assert.equal((await readWorktree(w, root)).merged, true);

    // One reset to before its base on the target itself holds nothing to land, its target there or gone.
    commitIn(root, "later.txt", "l\n");
    const back = (await cutWorktree(await rootOf(root), root, "Moved back")).worktree;
    git(back.path, "reset", "-q", "--hard", "HEAD~1");
    const there = await readWorktree(back, root);
    assert.deepEqual([there.ahead, there.unmerged, offersMerge({ ...there, path: "/s", running: false, workers: 0, base: back.base })], [0, 0, false]);
    git(root, "branch", "-m", "master", "trunk");
    const gone = await readWorktree(back, root);
    assert.deepEqual([wordOf(gone), offersMerge({ ...gone, path: "/s", running: false, workers: 0, base: back.base })], ["No commits yet", false]);
  });

  test("Remove Worktree's branch goes by ancestry alone: a git killed anywhere else changes nothing, one killed there keeps it", async () => {
    const g = killable();
    try {
      for (const shape of ["took master in", "landed"] as const)
        for (const [what, deleted] of [["--git-path", true], ["for-each-ref", true], ["rev-list", true], ["merge-base --is-ancestor", false]] as const) {
          const { root, w } = await shaped(shape);
          g.kill(what);
          const r = await removeWorktree(w, root);
          g.kill("");
          assert.deepEqual([r.branchDeleted, existsSync(w.path)], [deleted, false], `${shape}, ${what}`);
        }
    } finally {
      g.done();
    }
  });

  test("a target deleted or renamed is an answer: the branch keeps its word, git isn't asked again, and the target's return is seen", async () => {
    for (const shape of ["untouched", "took master in", "a commit, unlanded", "landed"] as const) {
      const { root, w } = await shaped(shape);
      const before = await readWorktree(w, root);
      git(root, "branch", "-m", "master", "trunk");
      const runs = refReadingStats.git;
      const gone = await readWorktree(w, root);
      assert.deepEqual([gone.error, gone.merged, gone.inTarget, gone.unmerged], [undefined, false, undefined, 0], shape);
      // With no target there is none it can be in: a landed one says what it holds, as any branch with a commit.
      assert.equal(wordOf(gone), shape === "landed" ? "1 commit ahead" : WORDS[shape], shape);
      for (let i = 0; i < 3; i++) await readWorktree(w, root), await readWorktreeRefs(w, root);
      assert.equal(refReadingStats.git, runs + 1, `${shape}: read once, then kept`);
      git(root, "branch", "-m", "trunk", "master");
      assert.deepEqual(await readWorktree(w, root), before, `${shape}: back`);
    }
  });

  test("git failing the same way each time is asked once, not at every look; again when a ref moves, and after a while", async () => {
    const { root, w } = await shaped("a commit, unlanded");
    // A base git no longer has: it was rewritten and cleaned away.
    const lost = { ...w, base: "d".repeat(40) };
    const real = Date.now;
    try {
      let now = real();
      Date.now = () => now;
      const first = await readWorktree(lost, root);
      assert.ok(first.error);
      assert.equal(first.ahead, 1, "what its target lacks is its own at least: never no commits");
      const runs = refReadingStats.git;
      for (let i = 0; i < 3; i++) assert.deepEqual(await readWorktree(lost, root), first);
      assert.equal(refReadingStats.git, runs);
      commitIn(w.path, "more.txt", "m\n");
      assert.equal((await readWorktree(lost, root)).ahead, 2);
      assert.equal(refReadingStats.git, runs + 1);
      now += FAILED_READING_MS;
      await readWorktree(lost, root);
      assert.equal(refReadingStats.git, runs + 2);
    } finally {
      Date.now = real;
    }
  });

  test("repeated readings follow every ref move, packing and dirt; the folder's return is read again", async () => {
    const root = repo();
    const cut = await cutWorktree(await rootOf(root), root, "Cache it", undefined, "c4c4e0");
    const wt = cut.worktree.path;
    const read = () => readWorktree(cut.worktree, root);
    assert.deepEqual(await read(), await read(), "unchanged refs, the same reading");
    commitIn(wt, "a.txt", "a\n");
    assert.equal((await read()).ahead, 1, "a commit on the branch is seen at once");
    commitIn(wt, "b.txt", "b\n");
    assert.deepEqual([(await read()).ahead, (await read()).unmerged], [2, 2]);
    writeFileSync(join(wt, "c.txt"), "dirty\n");
    assert.equal((await read()).dirty, true, "dirt is read every time");
    rmSync(join(wt, "c.txt"));
    git(root, "merge", "-q", "--ff-only", cut.worktree.branch);
    assert.deepEqual([(await read()).merged, (await read()).unmerged], [true, 0], "the target's move is seen at once");
    git(root, "pack-refs", "--all");
    assert.equal((await read()).state, "merged", "packed refs still read right");
    commitIn(wt, "d.txt", "d\n");
    assert.deepEqual([(await read()).merged, (await read()).ahead], [false, 3], "a packed ref that moves again is seen");
    const moved = `${wt}-away`;
    git(root, "worktree", "move", wt, moved);
    assert.equal((await read()).state, "missing");
    git(root, "worktree", "move", moved, wt);
    assert.deepEqual(await read(), { state: "open", merged: false, branch: true, ahead: 3, unmerged: 1, dirty: false, worktree: wt, head: git(wt, "rev-parse", "HEAD") }, "back again, it is read from its folder");
  });

  test("the root's answer is reused while its HEAD and branch stand, and follows each move", async () => {
    const root = repo();
    const first = await rootOf(root);
    const runs = gitRootStats.git;
    assert.deepEqual(await rootOf(root), first);
    assert.deepEqual(await rootOf(join(root, ".sova")), await rootOf(join(root, ".sova")), "a root below the top too");
    assert.equal(gitRootStats.git, runs + 1, "only the new root was read from Git");
    commitIn(root, "m.txt", "m\n");
    assert.equal((await rootOf(root)).head, git(root, "rev-parse", "HEAD"), "a commit on its branch");
    git(root, "pack-refs", "--all");
    git(root, "checkout", "-q", "-b", "other");
    assert.equal((await rootOf(root)).branch, "other", "a checkout of another branch");
    git(root, "commit", "-q", "--allow-empty", "-m", "on packed other");
    git(root, "pack-refs", "--all");
    assert.equal((await rootOf(root)).head, git(root, "rev-parse", "HEAD"), "a packed branch's move");
    git(root, "checkout", "-q", "--detach");
    assert.deepEqual(await gitRootOf(root), { reason: DETACHED }, "detached");
  });

  test("a commit landing while the root is read is never kept under the new commit's stamp", async () => {
    const root = repo();
    let landed = false;
    // The real runner, except that a commit lands on the branch right after Git answers the HEAD read.
    const racing: Git = async (args, cwd) => {
      const r = await runGit(args, cwd);
      if (!landed && args.includes("HEAD^{commit}")) {
        landed = true;
        commitIn(root, "race.txt", "race\n");
      }
      return r;
    };
    await gitRootOf(root, racing, { keep: true });
    assert.ok(landed);
    assert.equal((await rootOf(root)).head, git(root, "rev-parse", "HEAD"), "the next read names the landed commit");
  });

  test("a root reached through a link keeps its answer like its real path", async () => {
    const root = repo();
    const link = join(tmp, `link${n}`);
    symlinkSync(root, link);
    await rootOf(link);
    const runs = gitRootStats.git;
    assert.equal((await rootOf(link)).head, git(root, "rev-parse", "HEAD"));
    assert.equal(gitRootStats.git, runs, "answered from the kept reading");
  });

  test("the refs-only reading runs no git status and answers merged from the refs; unmoved refs run no Git", async () => {
    const root = repo();
    const cut = await cutWorktree(await rootOf(root), root, "Refs only", undefined, "0f0f0f");
    commitIn(cut.worktree.path, "a.txt", "a\n");
    const asked: string[][] = [];
    const spy: Git = (args, cwd) => (asked.push(args), runGit(args, cwd));
    writeFileSync(join(cut.worktree.path, "dirty.txt"), "x\n");
    assert.deepEqual(await readWorktreeRefs(cut.worktree, root, spy), { merged: false, branch: true });
    assert.ok(asked.length && !asked.some((a) => a.includes("status")), `no status: ${JSON.stringify(asked)}`);
    await readWorktreeRefs(cut.worktree, root);
    const runs = refReadingStats.git;
    await readWorktreeRefs(cut.worktree, root);
    assert.equal(refReadingStats.git, runs, "the refs stood: no Git");
    git(root, "merge", "-q", "--ff-only", cut.worktree.branch);
    assert.deepEqual(await readWorktreeRefs(cut.worktree, root), { merged: true, branch: true });
    assert.equal(refReadingStats.git, runs + 1);
    // Its folder gone, read from a project root below the repository's top: stamped at that top all the same.
    git(root, "worktree", "remove", "--force", cut.worktree.path);
    const sub = join(root, ".sova");
    await rootOf(sub);
    await readWorktreeRefs(cut.worktree, sub);
    const again = refReadingStats.git;
    assert.deepEqual(await readWorktreeRefs(cut.worktree, sub), { merged: true, branch: true });
    assert.equal(refReadingStats.git, again, "a root below the top: no Git while the refs stand");
    commitIn(root, "after.txt", "x\n");
    await readWorktreeRefs(cut.worktree, sub);
    assert.equal(refReadingStats.git, again + 1, "and read again once the target moved");
  });

  test("Merge Branch: only into the root's checked-out target, clean and idle; fast-forward, else a merge commit", async () => {
    const root = repo();
    const cut = await cutWorktree(await rootOf(root), root, "Login", undefined, "000001");
    await assert.rejects(mergeBack(cut.worktree, root, "Login"), /has nothing to merge into master/);
    commitIn(cut.worktree.path, "login.txt", "login\n");
    git(root, "checkout", "-q", "-b", "other");
    await assert.rejects(mergeBack(cut.worktree, root, "Login"), /The project root has other checked out, not master\. Check out master there, then merge\./);
    git(root, "checkout", "-q", "master");
    writeFileSync(join(root, "README.md"), "dirty\n");
    await assert.rejects(mergeBack(cut.worktree, root, "Login"), /The project root has uncommitted changes to tracked files\. Commit or stash them, then merge\./);
    git(root, "checkout", "--", "README.md");
    // A partial build: refused, naming the files; committed, it merges.
    writeFileSync(join(cut.worktree.path, "half.txt"), "wip\n");
    await assert.rejects(mergeBack(cut.worktree, root, "Login"), { message: "The worktree has uncommitted changes in 1 file (half.txt). Commit them in the session first, then merge." });
    rmSync(join(cut.worktree.path, "half.txt"));
    git(root, "checkout", "-q", "--detach");
    await assert.rejects(mergeBack(cut.worktree, root, "Login"), /The project root's checkout is on a detached HEAD, not master\. Check out master there, then merge\./);
    git(root, "checkout", "-q", "master");
    const ff = await mergeBack(cut.worktree, root, "Login");
    assert.equal(ff.sha, git(root, "rev-parse", "HEAD"));
    assert.equal(git(root, "log", "-1", "--format=%s"), "login.txt", "a fast-forward adds no commit");
    assert.deepEqual((await readWorktree(cut.worktree, root)).state, "merged");

    // Diverged: a merge commit named after the branch and the session.
    const two = await cutWorktree(await rootOf(root), root, "Two", undefined, "000002");
    commitIn(two.worktree.path, "two.txt", "2\n");
    commitIn(root, "main.txt", "m\n");
    await mergeBack(two.worktree, root, "The second one");
    assert.equal(git(root, "log", "-1", "--format=%s"), "Merge sova/two-000002: The second one");
  });

  test("a conflict is aborted and counted, changing nothing; a merge in progress refuses", async () => {
    const root = repo();
    const cut = await cutWorktree(await rootOf(root), root, "Clash", undefined, "000003");
    commitIn(cut.worktree.path, "README.md", "theirs\n");
    commitIn(root, "README.md", "ours\n");
    const head = git(root, "rev-parse", "HEAD");
    await assert.rejects(mergeBack(cut.worktree, root, "Clash"), /sova\/clash-000003 conflicts with master in 1 file\. Nothing was merged\. Resolve it in the worktree, then merge again\./);
    assert.equal(git(root, "rev-parse", "HEAD"), head);
    assert.equal(git(root, "status", "--porcelain"), "");
    try {
      git(root, "merge", "--no-edit", "sova/clash-000003");
    } catch {
      // the conflict is the point
    }
    await assert.rejects(mergeBack(cut.worktree, root, "Clash"), /The project root is in the middle of a merge\. Finish it, then merge\./);
    git(root, "merge", "--abort");
  });

  test("Remove Worktree: refused with uncommitted changes (named); an unmerged branch keeps its commits, a merged one goes", async () => {
    const root = repo();
    const cut = await cutWorktree(await rootOf(root), root, "Keep", undefined, "000004");
    commitIn(cut.worktree.path, "k.txt", "k\n");
    writeFileSync(join(cut.worktree.path, "wip.txt"), "wip\n");
    await assert.rejects(removeWorktree(cut.worktree, root), /The worktree has uncommitted changes in 1 file \(wip\.txt\)\. Nothing was removed\. Commit or discard them first\./);
    rmSync(join(cut.worktree.path, "wip.txt"));
    assert.deepEqual(await removeWorktree(cut.worktree, root), { branchDeleted: false });
    assert.equal(existsSync(cut.worktree.path), false);
    assert.notEqual(git(root, "branch", "--list", cut.worktree.branch), "", "the unmerged branch stays");
    // Its folder gone, the branch still merges from the root; its reading comes from the root.
    assert.deepEqual(await readWorktree(cut.worktree, root), { state: "missing", merged: false, branch: true, ahead: 1, unmerged: 1, dirty: false, worktree: null, head: git(root, "rev-parse", cut.worktree.branch) });
    await mergeBack(cut.worktree, root, "Keep");
    assert.equal(readFileSync(join(root, "k.txt"), "utf8"), "k\n");

    const merged = await cutWorktree(await rootOf(root), root, "Done", undefined, "000005");
    commitIn(merged.worktree.path, "d.txt", "d\n");
    await mergeBack(merged.worktree, root, "Done");
    assert.deepEqual(await removeWorktree(merged.worktree, root), { branchDeleted: true, held: "landed" });
    assert.equal(git(root, "branch", "--list", merged.worktree.branch), "");
    assert.equal((await readWorktree(merged.worktree, root)).branch, false, "a deleted branch reads as gone");
  });
});

describe("the promotion commit", () => {
  const promote = (root: string) => {
    // What a promotion writes: the manifest, a claim file, the local-only ignore; a draft stays ignored.
    writeFileSync(join(root, ".sova", "spec", "manifest.json"), '{"claims":1}\n');
    mkdirSync(join(root, ".sova", "spec", "claims", "requirements"), { recursive: true });
    writeFileSync(join(root, ".sova", "spec", "claims", "requirements", "invoicing.md"), "# Invoicing\n");
    writeFileSync(join(root, ".sova", "spec", ".gitignore"), "drafts/\n");
    mkdirSync(join(root, ".sova", "spec", "drafts", "d"), { recursive: true });
    writeFileSync(join(root, ".sova", "spec", "drafts", "d", "draft.json"), "{}\n");
  };

  test("commits exactly the spec files the promotion changed, by path, on the root's branch", async () => {
    const root = repo();
    writeFileSync(join(root, "README.md"), "someone's work\n");
    writeFileSync(join(root, "notes.txt"), "staged\n");
    git(root, "add", "notes.txt"); // staged, not the promotion's: stays staged, uncommitted
    const snap = await specSnapshot(root);
    assert.ok(snap);
    promote(root);
    const c = await commitSpec(snap, "Promote 1 decision: invoicing — Tony approves.");
    assert.ok(c && "sha" in c, JSON.stringify(c));
    assert.equal(c.branch, "master");
    assert.deepEqual(c.files, [".sova/spec/.gitignore", ".sova/spec/claims/requirements/invoicing.md", ".sova/spec/manifest.json"]);
    assert.equal(git(root, "rev-parse", "HEAD"), c.sha);
    assert.deepEqual(git(root, "show", "--name-only", "--format=", "HEAD").split("\n").sort(), c.files);
    assert.equal(git(root, "log", "-1", "--format=%s"), "Promote 1 decision: invoicing — Tony approves.");
    // Sova's identity, never the repo's configured one (t@example.invalid here).
    assert.equal(git(root, "log", "-1", "--format=%an <%ae> / %cn <%ce>"), "Sova <sova@localhost> / Sova <sova@localhost>");
    // (trimmed: README.md's leading status space goes)
    assert.equal(git(root, "status", "--porcelain"), "M README.md\nA  notes.txt");
  });

  test("Sova's own .gitignore, added before the promotion by drafting, is committed with it; someone else's is not", async () => {
    const root = repo();
    writeFileSync(join(root, ".sova", "spec", ".gitignore"), LOCAL_ONLY_IGNORE);
    const snap = await specSnapshot(root);
    writeFileSync(join(root, ".sova", "spec", "manifest.json"), '{"claims":1}\n');
    const c = await commitSpec(snap!, "m");
    assert.ok(c && "sha" in c);
    assert.deepEqual(c.files, [".sova/spec/.gitignore", ".sova/spec/manifest.json"]);

    const other = repo();
    writeFileSync(join(other, ".sova", "spec", ".gitignore"), "mine/\n");
    const snap2 = await specSnapshot(other);
    writeFileSync(join(other, ".sova", "spec", "manifest.json"), '{"claims":1}\n');
    const c2 = await commitSpec(snap2!, "m");
    assert.ok(c2 && "sha" in c2);
    assert.deepEqual(c2.files, [".sova/spec/manifest.json"]);
  });

  test("a file the promotion changed that already had changes: skipped, nothing committed", async () => {
    const root = repo();
    writeFileSync(join(root, ".sova", "spec", "manifest.json"), '{"mine":true}\n');
    const snap = await specSnapshot(root);
    promote(root);
    const head = git(root, "rev-parse", "HEAD");
    assert.deepEqual(await commitSpec(snap!, "m"), {
      skipped: "Not committed: .sova/spec/manifest.json had changes Sova didn't make. Commit or discard them, and later promotions are committed again.",
    });
    assert.equal(git(root, "rev-parse", "HEAD"), head);
  });

  test("an earlier change the promotion left alone is not committed with it", async () => {
    const root = repo();
    mkdirSync(join(root, ".sova", "spec", "claims", "app"), { recursive: true });
    writeFileSync(join(root, ".sova", "spec", "claims", "app", "theirs.md"), "wip\n");
    const snap = await specSnapshot(root);
    promote(root);
    const c = await commitSpec(snap!, "m");
    assert.ok(c && "sha" in c);
    assert.ok(!c.files.includes(".sova/spec/claims/app/theirs.md"));
    assert.match(git(root, "status", "--porcelain"), /\?\? \.sova\/spec\/claims\/app\//);
  });

  test("a hook that refuses: skipped with git's first line; the files stay written", async () => {
    const root = repo();
    writeFileSync(join(root, ".git", "hooks", "pre-commit"), "#!/bin/sh\necho 'no commits today' >&2\nexit 1\n", { mode: 0o755 });
    const snap = await specSnapshot(root);
    promote(root);
    assert.deepEqual(await commitSpec(snap!, "m"), { skipped: "Not committed: no commits today" });
    assert.equal(readFileSync(join(root, ".sova", "spec", "manifest.json"), "utf8"), '{"claims":1}\n');
  });

  test("mid-merge or detached: skipped with the reason; not in git: no commit at all", async () => {
    const root = repo();
    git(root, "checkout", "-q", "-b", "side");
    commitIn(root, "README.md", "side\n");
    git(root, "checkout", "-q", "master");
    commitIn(root, "README.md", "master\n");
    try {
      git(root, "merge", "side");
    } catch {
      // the conflict is the point
    }
    const mid = await specSnapshot(root);
    promote(root);
    assert.deepEqual(await commitSpec(mid!, "m"), { skipped: "Not committed: the project root is in the middle of a merge." });
    git(root, "merge", "--abort");

    const det = repo();
    git(det, "checkout", "-q", "--detach");
    assert.deepEqual(await commitSpec((await specSnapshot(det))!, "m"), { skipped: "Not committed: the project root's checkout is on a detached HEAD." });

    const plain = join(tmp, "plain2");
    mkdirSync(plain);
    assert.equal(await specSnapshot(plain), null);
  });
});
