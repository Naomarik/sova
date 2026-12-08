// A ref stamp moves exactly when one of its refs may have: each way Git moves a ref (a commit on a loose ref, a pack,
// a delete, a checkout's HEAD), seen from the main checkout and from a linked worktree, and nothing else.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitDirsOf, refStamp, resetGitRefStampForTest } from "./git-ref-stamp";
import { scratchRoot } from "./test-scratch";

const tmp = realpathSync(scratchRoot("sova-ref-stamp-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();

const repo = join(tmp, "repo");
mkdirSync(repo);
git(repo, "init", "-q", "-b", "main");
writeFileSync(join(repo, "a"), "1");
git(repo, "add", "a");
git(repo, "commit", "-q", "-m", "one");
const wt = join(tmp, "wt");
git(repo, "worktree", "add", "-q", "-b", "feat/x", wt);

const REFS = ["HEAD", "refs/heads/main", "refs/heads/feat/x"];

test("a linked worktree resolves to its own git dir and the repository's common dir", () => {
  resetGitRefStampForTest();
  const main = gitDirsOf(repo)!;
  const linked = gitDirsOf(wt)!;
  assert.equal(main.gitDir, main.common);
  assert.equal(linked.common, main.common);
  assert.notEqual(linked.gitDir, main.gitDir);
  mkdirSync(join(repo, "sub", "deeper"), { recursive: true });
  assert.deepEqual(gitDirsOf(join(repo, "sub", "deeper")), main, "a folder inside the checkout: the checkout's");
  assert.equal(gitDirsOf(tmp), null, "no .git: null");
  assert.equal(refStamp(tmp, REFS), null);
});

test("each way a ref moves moves the stamp, from either checkout; nothing else does", () => {
  for (const cwd of [repo, wt]) {
    resetGitRefStampForTest();
    let last = refStamp(cwd, REFS)!;
    assert.ok(last);
    const moved = (what: string) => {
      const now = refStamp(cwd, REFS)!;
      assert.notEqual(now, last, `${what} moves the stamp (${cwd === repo ? "main" : "linked"})`);
      last = now;
    };
    const still = (what: string) => assert.equal(refStamp(cwd, REFS), last, `${what} leaves it (${cwd === repo ? "main" : "linked"})`);

    still("reading again");
    writeFileSync(join(wt, "a"), `edit ${cwd}`);
    still("an uncommitted edit");
    git(wt, "commit", "-qam", `on feat ${cwd}`);
    moved("a commit on the branch");
    git(repo, "commit", "-q", "--allow-empty", "-m", `on main ${cwd}`);
    moved("a commit on the target");
    git(repo, "pack-refs", "--all");
    moved("packing the refs");
    git(repo, "branch", "-q", "other");
    git(repo, "branch", "-q", "-D", "other");
    still("making and deleting another (loose) branch");
    git(repo, "update-ref", "refs/heads/main", "HEAD~1");
    moved("moving a packed branch back");
    git(wt, "commit", "-q", "--allow-empty", "-m", "loose again");
    moved("a commit on a packed branch");
  }
});

test("a worktree's HEAD is its own: a checkout there moves its stamp only", () => {
  resetGitRefStampForTest();
  const mainBefore = refStamp(repo, ["HEAD"]);
  const wtBefore = refStamp(wt, ["HEAD"]);
  git(wt, "checkout", "-q", "--detach");
  assert.notEqual(refStamp(wt, ["HEAD"]), wtBefore);
  assert.equal(refStamp(repo, ["HEAD"]), mainBefore);
  git(wt, "checkout", "-q", "feat/x");
});
