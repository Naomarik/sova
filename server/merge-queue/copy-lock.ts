/**
 * A leftover git lock in the merge copy (§app.merge-queue/run). A git cut off mid-way (SIGKILL) leaves its lock file,
 * and every later git step in the copy then fails. When a step that writes in the copy fails, the caller asks
 * recoverCopyLocks: it looks for the lock files themselves (lstat, never git's message, which is translated and
 * quoted), and removes one only when it can show nothing uses it:
 *
 * Only the locks a copy step can be stopped by are looked at, all in the copy's private git dir (and its submodules'
 * under `modules/**`): `index.lock`, `HEAD.lock`, and the merge's per-worktree pseudo-refs `ORIG_HEAD.lock` and
 * `AUTO_MERGE.lock` (git merge stops on either; MERGE_HEAD.lock, MERGE_MSG.lock and the like stop nothing). Every copy step works detached, so none writes a ref or
 * `packed-refs` in the repository's shared git dir: a lock there (a chat's commit, a fetch) is never a copy step's, and
 * is never judged or touched. One of the copy's own goes when:
 *
 * - the copy carries the queue's mark, and the process table, read twice ~250 ms apart, shows no git working in the
 *   copy or its git dir (both sides through their symlinks), and the lock's inode and mtime didn't change in between;
 * - where the process table can't be read whole (macOS: no /proc): the copy carries the mark, no git process runs on
 *   this computer at all (`ps`, both reads) and the lock is over 10 minutes old.
 *
 * What it can't prove unused stays, and the answer says why in plain words (the queue's pause reason).
 */
import { execFile } from "node:child_process";
import { existsSync, lstatSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { processFacts, type ProcessFacts } from "../../pi-config/extensions/process-facts/process-facts.ts";
import { GIT_PROGRAM, gitProcesses, type GitProcess } from "../git-maintenance";

/** Over this a lock may be cleared where Sova can't see which folder each git works in. */
export const OLD_LOCK_MS = 10 * 60_000;

export interface LockDeps {
  /** Where the process table is read (default /proc); tests point it elsewhere. */
  procRoot?: string;
  /** Every git process on this computer (pids), or null when that can't be told (default: `ps`, psGits). */
  hostGits?: () => Promise<number[] | null>;
  now?: () => number;
  /** Between the two reads of the process table (default 250 ms). */
  settleMs?: number;
  /** Tests: called between the two reads (after settleMs), to change what the second one sees. */
  between?: () => void | Promise<void>;
}

/** A lock that stays: its file, how old, why (the pause's reason), and whether the queue pauses at once. */
export interface LockBlock {
  file: string;
  ageMs: number;
  why: string;
  /** Sova can't tell and the lock is young: a retry a minute later can't help, so the queue pauses now. */
  now: boolean;
}

export interface ClearedLock {
  file: string;
  ageMs: number;
  /** "Cleared a leftover git lock in the merge copy (<file>), 34 min old; nothing was using it." */
  line: string;
}

/** What was cleared, or the lock that stays (with any removed before a removal failed). */
export type LockRecovery = { cleared: ClearedLock[] } | { blocked: LockBlock; cleared?: ClearedLock[] };

/** Thrown by a copy step a lock stopped; the run turns it into its machine outcome with the block's reason. */
export class CopyLocked extends Error {
  constructor(readonly block: LockBlock) {
    super(block.why);
    this.name = "CopyLocked";
  }
}

/** "42 s", "34 min", "2 h 5 min". */
export function ageWords(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 120) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 120) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}

const real = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};
const within = (p: string, root: string) => p === root || p.startsWith(root.endsWith("/") ? root : `${root}/`);

const run = (cmd: string, args: string[], cwd?: string): Promise<{ code: number; out: string }> =>
  new Promise((done) => {
    execFile(cmd, args, { ...(cwd ? { cwd } : {}), timeout: 30_000, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" } }, (err, stdout) => {
      done({ code: err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1) : 0, out: String(stdout) });
    });
  });

/** Every git process this computer's process table shows (`ps`, through its process facts), or null when it can't be read. */
export async function psGits(facts: () => ProcessFacts = processFacts): Promise<number[] | null> {
  const rows = facts().programs();
  return rows ? rows.filter((r) => GIT_PROGRAM.test(basename(r.comm))).map((r) => r.pid) : null;
}

interface Found {
  file: string;
  ino: number;
  mtimeMs: number;
}

/** The lock files that can stop a git step, in one git dir. */
const STEP_LOCKS = ["index.lock", "HEAD.lock", "ORIG_HEAD.lock", "AUTO_MERGE.lock"] as const;

/** STEP_LOCKS under `dir`'s `modules/` (each submodule's git dir, nested ones too). */
function moduleLocks(dir: string, depth: number, out: string[]): void {
  let names: import("node:fs").Dirent[];
  try {
    names = readdirSync(join(dir, "modules"), { withFileTypes: true });
  } catch {
    return;
  }
  for (const d of names) {
    if (!d.isDirectory()) continue;
    const sub = join(dir, "modules", d.name);
    out.push(...STEP_LOCKS.map((n) => join(sub, n)));
    if (depth > 0) moduleLocks(sub, depth - 1, out);
  }
}

/** The copy's own git dir, resolved, or null when git can't say. */
async function gitDirOf(copy: string): Promise<string | null> {
  const r = await run("git", ["rev-parse", "--path-format=absolute", "--git-dir"], copy);
  const g = r.out.trim().split("\n")[0];
  return r.code === 0 && g ? real(g) : null;
}

/** The locks that can stop a git step in the copy (STEP_LOCKS: its own and its submodules'), present now. */
function findLocks(gitDir: string): Found[] {
  // A linked worktree keeps its submodules' git dirs in its own git dir (modules/<name>[/modules/<name>…]).
  const files = STEP_LOCKS.map((n) => join(gitDir, n));
  moduleLocks(gitDir, 6, files);
  const out: Found[] = [];
  for (const file of files) {
    try {
      const st = lstatSync(file);
      if (st.isFile()) out.push({ file, ino: st.ino, mtimeMs: st.mtimeMs });
    } catch {
      /* none */
    }
  }
  return out;
}

const busyIn = (procs: GitProcess[], places: string[]): GitProcess | undefined => procs.find((p) => [p.cwd, ...p.gitDirs].some((d) => places.some((pl) => within(real(d), pl))));

const same = (a: Found, file: string): boolean => {
  try {
    const st = lstatSync(file);
    return st.ino === a.ino && st.mtimeMs === a.mtimeMs;
  } catch {
    return false;
  }
};

/**
 * After a git step that writes in `copy` failed: clear what leftover locks can be shown unused, or say which one stays
 * and why. Null: no lock there (the step failed for another reason).
 */
export async function recoverCopyLocks(copy: string, deps: LockDeps = {}): Promise<LockRecovery | null> {
  const gitDir = await gitDirOf(copy);
  if (!gitDir) return null;
  const first = findLocks(gitDir);
  if (!first.length) return null;
  const now = deps.now ?? Date.now;
  const age = (f: Found) => Math.max(0, now() - f.mtimeMs);
  const block = (f: Found, why: string, at = false): LockRecovery => ({ blocked: { file: f.file, ageMs: age(f), why, now: at } });
  const marked = existsSync(join(gitDir, "sova-merge-copy"));
  const places = [real(copy), gitDir];

  // One look at everything that could be using a lock: the process table (null: unreadable), and every git on the
  // host (the table's own gits when it reads whole, else `ps`; null: not even that).
  const look = async () => {
    const procs = gitProcesses(deps.procRoot);
    return { procs, host: procs ? procs.map((g) => g.pid) : await (deps.hostGits ?? psGits)() };
  };
  const a = await look();
  await new Promise((r) => setTimeout(r, deps.settleMs ?? 250));
  await deps.between?.();
  const b = await look();

  // Every lock judged first; only when none stays does any go, so a removal is never left unsaid.
  const removable: Found[] = [];
  for (const f of first) {
    const p = f.file;
    const old = age(f) > OLD_LOCK_MS;
    if (!existsSync(p)) continue; // its git ended and removed it meanwhile: the step's retry decides
    if (!marked) return block(f, `${p} is a git lock in a merge copy without the queue's mark: Sova never removes it. Resume tries again.`);
    if (a.procs && b.procs) {
      const busy = busyIn(a.procs, places) ?? busyIn(b.procs, places);
      if (busy) return block(f, `The merge copy's git lock ${p} (${ageWords(age(f))} old) is in use by a running git (pid ${busy.pid} in ${busy.cwd}): Sova never removes a lock a git is using. Resume tries again.`);
    } else {
      // Sova can't see which folder each git works in: only no git at all on this computer, and an old lock.
      const gits = [...new Set([...(a.host ?? []), ...(b.host ?? [])])];
      if (!old) return block(f, `The merge copy's git lock ${p} is ${ageWords(age(f))} old, and Sova can't see which folder each git on this computer works in: it removes the lock only once it is over 10 minutes old and no git runs here. Resume tries again; if you know nothing uses it, delete that file first.`, true);
      if (gits.length) return block(f, `The merge copy's git lock ${p} (${ageWords(age(f))} old) stays: a git is running on this computer (pid ${gits[0]}) and Sova can't see which folder it works in. Resume tries again once it ends; if you know nothing uses the lock, delete that file first.`);
      if (a.host === null || b.host === null) return block(f, `The merge copy's git lock ${p} (${ageWords(age(f))} old) stays: Sova can't list the processes on this computer, so it can't tell whether a git uses it. Resume tries again; if you know nothing uses the lock, delete that file first.`);
    }
    if (!same(f, p)) {
      if (!existsSync(p)) continue;
      return block(f, `The merge copy's git lock ${p} changed while Sova checked it: a git is using it. Resume tries again.`);
    }
    removable.push(f);
  }
  const how = a.procs && b.procs ? "nothing was using it" : "no git was running on this computer";
  const cleared: ClearedLock[] = [];
  for (const f of removable) {
    try {
      rmSync(f.file);
    } catch (err) {
      if (!existsSync(f.file)) continue;
      return { blocked: { file: f.file, ageMs: age(f), why: `The merge copy's git lock ${f.file} (${ageWords(age(f))} old) couldn't be removed: ${err instanceof Error ? err.message : String(err)}. Resume tries again.`, now: false }, cleared };
    }
    cleared.push({ file: f.file, ageMs: age(f), line: `Cleared a leftover git lock in the merge copy (${f.file}), ${ageWords(age(f))} old; ${how}.` });
  }
  return { cleared };
}
