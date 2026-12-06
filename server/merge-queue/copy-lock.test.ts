// A leftover git lock in the merge copy (copy-lock.ts, copyGit in copy.ts): cleared only when nothing can be using it,
// else left where it is with a plain reason. Real git in throwaway repositories; the process table is a fake procRoot
// (as git-maintenance's tests do), and "every git on this computer" a stub, so no real process decides anything.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { scratchRoot } from "../test-scratch";
import { copyGit, MERGE_UNDO, mergeCopyPath, prepareCopy, unheeded } from "./copy";
import { runLocks } from "./run";
import { ageWords, type LockDeps, OLD_LOCK_MS, recoverCopyLocks } from "./copy-lock";

const tmp = scratchRoot("mq-copy-lock-");
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const MIN = 60_000;

const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** A project (main checkout) and its merge copy, marked as the queue's; `via` reaches the project through a symlink. */
function world(o: { via?: "symlink"; mark?: boolean } = {}) {
  const base = join(tmp, `w${n++}`);
  const realParent = join(base, "real");
  mkdirSync(join(realParent, "demo"), { recursive: true });
  let parent = realParent;
  if (o.via === "symlink") {
    parent = join(base, "link");
    symlinkSync(realParent, parent);
  }
  const root = join(parent, "demo");
  sh(root, "init", "-q", "-b", "master");
  writeFileSync(join(root, "a.txt"), "a\n");
  sh(root, "add", "a.txt");
  sh(root, "commit", "-q", "-m", "init");
  const copy = mergeCopyPath(root);
  mkdirSync(join(parent, ".worktrees"), { recursive: true });
  sh(root, "worktree", "add", "-q", "--detach", copy, "HEAD");
  const gitDir = realpathSync(sh(copy, "rev-parse", "--path-format=absolute", "--git-dir"));
  const common = realpathSync(sh(copy, "rev-parse", "--path-format=absolute", "--git-common-dir"));
  if (o.mark !== false) writeFileSync(join(gitDir, "sova-merge-copy"), `${root}\n`);
  const procRoot = join(base, "proc");
  mkdirSync(procRoot, { recursive: true });
  return { root, copy, gitDir, common, procRoot, realRoot: realpathSync(root) };
}

/** A lock file `ageMs` old. */
function lock(file: string, ageMs: number): string {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, "");
  const t = (Date.now() - ageMs) / 1000;
  utimesSync(file, t, t);
  return file;
}

/** A process in the fake table: its program, its working folder (a symlink, as /proc has it), its environment. */
function proc(procRoot: string, pid: number, cwd: string, o: { argv0?: string; env?: string[] } = {}): void {
  const d = join(procRoot, String(pid));
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "cmdline"), `${o.argv0 ?? "/usr/bin/git"}\0status\0`);
  writeFileSync(join(d, "environ"), (o.env ?? ["PATH=/usr/bin"]).join("\0"));
  symlinkSync(cwd, join(d, "cwd"));
}

const deps = (w: { procRoot: string }, more: LockDeps = {}): LockDeps => ({ procRoot: w.procRoot, settleMs: 1, hostGits: async () => { throw new Error("ps is never asked while the process table reads whole"); }, ...more });
const unknown = (w: { procRoot: string }, hostGits: LockDeps["hostGits"]): LockDeps => ({ procRoot: join(w.procRoot, "missing"), settleMs: 1, hostGits });

describe("a leftover git lock in the merge copy", () => {
  test("nothing uses it: cleared, the step runs once more and passes, one line in the log and to the run", async () => {
    const w = world();
    const file = lock(join(w.gitDir, "index.lock"), 34 * MIN);
    // A non-git process working in the copy doesn't hold git's lock.
    proc(w.procRoot, 4100, w.copy, { argv0: "/usr/bin/node" });
    const logs: string[] = [];
    const cleared: string[] = [];
    const r = await copyGit(w.copy, ["checkout", "--detach", "--force", "HEAD"], { log: (s) => logs.push(s), locks: { ...deps(w), cleared: (l) => cleared.push(l) } });
    assert.equal(r.code, 0, r.out);
    assert.equal(r.locked, undefined);
    assert.equal(existsSync(file), false);
    assert.deepEqual(cleared, [`Cleared a leftover git lock in the merge copy (${file}), 34 min old; nothing was using it.`]);
    assert.ok(logs.join("").includes(cleared[0]!), "the step's log has the line");
  });

  test("a git working in the copy holds it: never touched, the reason names the file, the pid and that Resume tries again", async () => {
    const w = world();
    const file = lock(join(w.gitDir, "index.lock"), 34 * MIN);
    mkdirSync(join(w.copy, "sub"), { recursive: true });
    proc(w.procRoot, 4200, join(w.copy, "sub"));
    const cleared: string[] = [];
    const r = await copyGit(w.copy, ["checkout", "--detach", "--force", "HEAD"], { locks: { ...deps(w), cleared: (l) => cleared.push(l) } });
    assert.notEqual(r.code, 0);
    assert.equal(existsSync(file), true);
    assert.deepEqual(cleared, []);
    assert.equal(r.locked?.file, file);
    assert.equal(r.locked?.now, false, "a held lock waits for the machine retry");
    assert.match(r.locked!.why, new RegExp(`^The merge copy's git lock ${file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\(34 min old\\) is in use by a running git \\(pid 4200 in .*\\): Sova never removes a lock a git is using\\. Resume tries again\\.$`));
    // So does a git elsewhere whose GIT_DIR names the copy's git dir.
    rmSync(join(w.procRoot, "4200"), { recursive: true });
    proc(w.procRoot, 4201, tmp, { env: [`GIT_DIR=${w.gitDir}`] });
    const again = await recoverCopyLocks(w.copy, deps(w));
    assert.ok(again && "blocked" in again && /pid 4201/.test(again.blocked.why));
    assert.equal(existsSync(file), true);
    // A git working in another folder (the main checkout) doesn't hold the copy's own lock.
    rmSync(join(w.procRoot, "4201"), { recursive: true });
    proc(w.procRoot, 4202, w.root);
    const freed = await recoverCopyLocks(w.copy, deps(w));
    assert.ok(freed && !("blocked" in freed) && freed.cleared.length === 1);
    assert.equal(existsSync(file), false);
  });

  test("a merge's own pseudo-ref locks (ORIG_HEAD.lock, AUTO_MERGE.lock) stop it too: cleared, and the merge done", async () => {
    for (const name of ["ORIG_HEAD.lock", "AUTO_MERGE.lock"]) {
      const w = world();
      sh(w.root, "checkout", "-q", "-b", "side");
      writeFileSync(join(w.root, "b.txt"), "b\n");
      sh(w.root, "add", "b.txt");
      sh(w.root, "commit", "-q", "-m", "side");
      sh(w.root, "checkout", "-q", "master");
      const file = lock(join(w.gitDir, name), 34 * MIN);
      const cleared: string[] = [];
      const r = await copyGit(w.copy, ["-c", "user.name=t", "-c", "user.email=t@t", "merge", "--no-ff", "--no-edit", "side"], { undo: MERGE_UNDO, locks: { ...deps(w), cleared: (l) => cleared.push(l) } });
      assert.equal(r.code, 0, `${name}: ${r.out}`);
      assert.equal(existsSync(file), false, name);
      assert.deepEqual(cleared, [`Cleared a leftover git lock in the merge copy (${file}), 34 min old; nothing was using it.`]);
      assert.equal(sh(w.copy, "rev-parse", "HEAD^2"), sh(w.root, "rev-parse", "side"), `${name}: the merge commit`);
      assert.equal(sh(w.copy, "status", "--porcelain"), "", name);
    }
  });

  test("a step failing for another reason: no lock, nothing cleared, the failure as it was", async () => {
    const w = world();
    const r = await copyGit(w.copy, ["checkout", "--detach", "--force", "no-such-commit"], { locks: deps(w) });
    assert.notEqual(r.code, 0);
    assert.equal(r.locked, undefined);
    assert.equal(await recoverCopyLocks(w.copy, deps(w)), null);
  });

  test("a project reached through a symlink: a git in the copy's resolved folder still holds it; with none it goes", async () => {
    const w = world({ via: "symlink" });
    assert.notEqual(realpathSync(w.copy), w.copy, "the copy's path goes through a symlink");
    const file = lock(join(w.gitDir, "index.lock"), 34 * MIN);
    proc(w.procRoot, 4300, realpathSync(w.copy));
    const held = await recoverCopyLocks(w.copy, deps(w));
    assert.ok(held && "blocked" in held, "held");
    assert.match(held.blocked.why, /in use by a running git \(pid 4300/);
    assert.equal(existsSync(file), true);
    // The process table empty: the same lock goes, and the step passes.
    rmSync(join(w.procRoot, "4300"), { recursive: true });
    const r = await copyGit(w.copy, ["reset", "--hard", "HEAD"], { locks: deps(w) });
    assert.equal(r.code, 0, r.out);
    assert.equal(existsSync(file), false);
  });

  test("Sova can't see folders (no /proc): young pauses at once; old with no git on the computer goes; a git anywhere keeps it", async () => {
    const w = world();
    // Young: the queue pauses at once, whatever runs.
    const file = lock(join(w.gitDir, "index.lock"), 3 * MIN);
    const young = await recoverCopyLocks(w.copy, unknown(w, async () => []));
    assert.ok(young && "blocked" in young);
    assert.equal(young.blocked.now, true);
    assert.equal(young.blocked.why, `The merge copy's git lock ${file} is 3 min old, and Sova can't see which folder each git on this computer works in: it removes the lock only once it is over 10 minutes old and no git runs here. Resume tries again; if you know nothing uses it, delete that file first.`);
    assert.equal(existsSync(file), true);
    // Old, a git running somewhere on the computer: stays (the machine retry, then the pause).
    lock(file, 40 * MIN);
    const busy = await recoverCopyLocks(w.copy, unknown(w, async () => [777]));
    assert.ok(busy && "blocked" in busy);
    assert.equal(busy.blocked.now, false);
    assert.equal(busy.blocked.why, `The merge copy's git lock ${file} (40 min old) stays: a git is running on this computer (pid 777) and Sova can't see which folder it works in. Resume tries again once it ends; if you know nothing uses the lock, delete that file first.`);
    assert.equal(existsSync(file), true);
    // Old, no git on the first look but one on the second: stays.
    let looks = 0;
    const late = await recoverCopyLocks(w.copy, unknown(w, async () => (looks++ ? [778] : [])));
    assert.ok(late && "blocked" in late && /pid 778/.test(late.blocked.why));
    assert.equal(existsSync(file), true);
    // ps can't be run: stays.
    const blind = await recoverCopyLocks(w.copy, unknown(w, async () => null));
    assert.ok(blind && "blocked" in blind && /can't list the processes on this computer/.test(blind.blocked.why));
    assert.equal(existsSync(file), true);
    // Old, no git anywhere: goes, and says how it knew.
    const cleared: string[] = [];
    const r = await copyGit(w.copy, ["checkout", "--detach", "--force", "HEAD"], { locks: { ...unknown(w, async () => []), cleared: (l) => cleared.push(l) } });
    assert.equal(r.code, 0, r.out);
    assert.equal(existsSync(file), false);
    assert.deepEqual(cleared, [`Cleared a leftover git lock in the merge copy (${file}), 40 min old; no git was running on this computer.`]);
  });

  test("a lock that changes while Sova looks stays", async () => {
    const w = world();
    const file = lock(join(w.gitDir, "index.lock"), 40 * MIN);
    let looks = 0;
    const r = await recoverCopyLocks(w.copy, unknown(w, async () => {
      // Between the two looks a git takes the lock anew (a new file in its place).
      if (looks++ === 0) {
        rmSync(file);
        writeFileSync(file, "");
      }
      return [];
    }));
    assert.ok(r && "blocked" in r);
    assert.equal(r.blocked.why, `The merge copy's git lock ${file} changed while Sova checked it: a git is using it. Resume tries again.`);
    assert.equal(existsSync(file), true);
  });

  test("a git that starts working in the copy between the two looks: nothing removed", async () => {
    const w = world();
    const file = lock(join(w.gitDir, "index.lock"), 40 * MIN);
    const r = await recoverCopyLocks(w.copy, deps(w, { between: () => proc(w.procRoot, 4500, w.copy) }));
    assert.ok(r && "blocked" in r && /in use by a running git \(pid 4500/.test(r.blocked.why));
    assert.equal(existsSync(file), true);
  });

  test("several locks: every one judged before any goes, so one that stays keeps the others too", async () => {
    const w = world();
    const index = lock(join(w.gitDir, "index.lock"), 40 * MIN);
    const head = lock(join(w.gitDir, "HEAD.lock"), 3 * MIN);
    // Sova can't see folders: the old one could go, the young one can't, so neither does.
    const r = await recoverCopyLocks(w.copy, unknown(w, async () => []));
    assert.ok(r && "blocked" in r);
    assert.equal(r.blocked.file, head);
    assert.equal(existsSync(index), true, "nothing removed while another lock stays");
    rmSync(head);
    const one = await recoverCopyLocks(w.copy, unknown(w, async () => []));
    assert.ok(one && !("blocked" in one) && one.cleared.map((c) => c.file).join() === index);
  });

  test("a submodule's lock in the copy's own git dir is the copy's: held by a git in the copy it stays, else it goes", async () => {
    const w = world();
    const file = lock(join(w.gitDir, "modules", "lib", "modules", "inner", "index.lock"), 40 * MIN);
    mkdirSync(join(w.copy, "lib", "inner"), { recursive: true });
    proc(w.procRoot, 4900, join(w.copy, "lib", "inner"));
    const held = await recoverCopyLocks(w.copy, deps(w));
    assert.ok(held && "blocked" in held && held.blocked.file === file);
    rmSync(join(w.procRoot, "4900"), { recursive: true });
    const gone = await recoverCopyLocks(w.copy, deps(w));
    assert.ok(gone && !("blocked" in gone) && gone.cleared[0]!.file === file);
    assert.equal(existsSync(file), false);
  });

  test("the run hears of a lock that stopped a step, and hears it no longer counts once a later step passes", async () => {
    const w = world();
    const file = lock(join(w.gitDir, "index.lock"), 40 * MIN);
    proc(w.procRoot, 4600, w.copy);
    const heard: (string | null)[] = [];
    const locks = { ...deps(w), blocked: (b: { file: string } | null) => heard.push(b ? b.file : null) };
    const r = await copyGit(w.copy, ["reset", "--hard", "HEAD"], { locks });
    assert.equal(r.locked?.file, file);
    rmSync(join(w.procRoot, "4600"), { recursive: true });
    rmSync(file);
    const ok = await copyGit(w.copy, ["reset", "--hard", "HEAD"], { locks });
    assert.equal(ok.code, 0, ok.out);
    assert.deepEqual(heard, [file, null]);
  });

  test("a run gives a lock's reason only to the failure that lock caused: never after a later step passed, never from a step whose failure is ignored", async () => {
    const w = world();
    const file = lock(join(w.gitDir, "index.lock"), 40 * MIN);
    proc(w.procRoot, 4700, w.copy);
    const events: unknown[] = [];
    const { locks, lockOf } = runLocks({ step: () => {}, event: (e: unknown) => events.push(e) } as unknown as Parameters<typeof runLocks>[0], { locks: deps(w) });
    const other = { verdict: "machine" as const, why: "the install ran past its time limit (600 s)" };
    // A step whose failure the run ignores (the drafts folder put back): its lock is never the run's reason.
    const ignored = await copyGit(w.copy, ["reset", "--hard", "HEAD"], { locks: unheeded(locks) });
    assert.equal(ignored.locked?.file, file);
    assert.deepEqual(lockOf(other), {});
    // A step the run stops at: its outcome takes the lock's reason (and whether the queue pauses at once).
    const stopped = await copyGit(w.copy, ["reset", "--hard", "HEAD"], { locks });
    assert.deepEqual(lockOf(other), { why: stopped.locked!.why, lock: { file, now: false } });
    assert.deepEqual(lockOf({ verdict: "failed", why: "unit failed" }), {}, "only a machine outcome");
    // Once a later step passes, a failure after it is its own.
    rmSync(join(w.procRoot, "4700"), { recursive: true });
    rmSync(file);
    assert.equal((await copyGit(w.copy, ["reset", "--hard", "HEAD"], { locks })).code, 0);
    assert.deepEqual(lockOf(other), {});
    assert.deepEqual(events, []);
  });

  test("a copy without the queue's mark: its lock is never removed", async () => {
    const w = world({ mark: false });
    const file = lock(join(w.gitDir, "index.lock"), 40 * MIN);
    const r = await recoverCopyLocks(w.copy, deps(w));
    assert.ok(r && "blocked" in r);
    assert.equal(r.blocked.why, `${file} is a git lock in a merge copy without the queue's mark: Sova never removes it. Resume tries again.`);
    assert.equal(existsSync(file), true);
  });

  test("a lock in the shared git folder, or the main checkout's own, is never a copy step's: never judged, never touched", async () => {
    const w = world();
    const files = [lock(join(w.common, "refs", "heads", "master.lock"), 2 * 60 * MIN), lock(join(w.common, "packed-refs.lock"), 2 * 60 * MIN), lock(join(w.common, "index.lock"), 2 * 60 * MIN)];
    assert.equal(await recoverCopyLocks(w.copy, deps(w)), null);
    assert.equal(await recoverCopyLocks(w.copy, unknown(w, async () => [])), null);
    for (const f of files) assert.equal(existsSync(f), true, f);
  });

  test("an unrelated lock in the shared git folder (a chat's commit, a fetch) never stops the copy's reset", async () => {
    const w = world();
    const head = sh(w.root, "rev-parse", "HEAD");
    const unrelated = lock(join(w.common, "refs", "heads", "unrelated.lock"), 0);
    proc(w.procRoot, 4800, w.root);
    const logs: string[] = [];
    // No merge in progress: `merge --abort` fails as expected, and the reset goes on.
    const made = await prepareCopy({ root: w.root, path: w.copy, base: head, log: (s) => logs.push(s), state: join(tmp, "state"), home: join(tmp, "home"), locks: deps(w) });
    assert.deepEqual(made, { cut: false });
    assert.equal(existsSync(unrelated), true, "never touched");
    assert.ok(!logs.join("").includes("shared git folder"), logs.join(""));
    // A step failing for another reason with that lock there: its own failure, unchanged.
    const r = await copyGit(w.copy, ["checkout", "--detach", "--force", "no-such-commit"], { locks: deps(w) });
    assert.notEqual(r.code, 0);
    assert.equal(r.locked, undefined);
  });

  test("ages in words", () => {
    assert.deepEqual([ageWords(42_000), ageWords(34 * MIN), ageWords(125 * MIN), ageWords(120 * MIN)], ["42 s", "34 min", "2 h 5 min", "2 h"]);
  });
});
