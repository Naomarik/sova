import { longGit, removeTree, retireBranch } from "./worktree-remove";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { commonDirOfTree, gitRefsStamp } from "./worktrees";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import type { PromoteCommit } from "../shared/decisions";
import { keptReflog, onlyFollowed } from "../pi-config/extensions/worktrees/followed.ts";
import { branchInTarget, type Git, probeMerge, runGit } from "../pi-config/extensions/worktrees/git.ts";
import { NO_ANSWER } from "../pi-config/extensions/worktrees/own-drafts.ts";
import { canonical } from "../pi-config/extensions/worktrees/state.ts";
import { NO_BACKGROUND_CLEANUP } from "./git-no-background";
import { idlePeriod } from "./idle-readout";
import { leftovers, leftoversDigest, leftoversReason, unreadableLeftovers, type Leftovers } from "./worktree-leftovers";
import { countUncommitted, entryIsKeptBeside, parsePorcelain } from "../pi-config/extensions/spec/core/porcelain.mjs";

/**
 * The project's coding sessions each run in their own git worktree and branch of the client
 * repository (§app.project-overseer/coding-worktrees), and promotions are committed in its root
 * (§app.requirements/promotion-commit). Git by argv, never a shell, through the worktree
 * extension's own runner (pi-config/extensions/worktrees/git.ts). Branches are `sova/<name>`, in
 * `<parent of the repo's top level>/.worktrees/<repo folder>-<name>`, as the `worktree` tool places
 * its own. Sova never pushes.
 */

/** Why coding sessions run in the project root: tails the page prefixes ("Coding sessions run in the project root: …"). */
export const NOT_GIT = "it isn't a Git repository.";
export const NO_COMMITS = "the repository has no commits yet.";
export const DETACHED = "its checkout is on a detached HEAD.";

/** Drafts, reviews and pilot data are local only: a client repo gets the same ignore rule Sova's has.
    The `.sova/spec/.gitignore` Sova adds when a project has none (a promotion commits it as its own). */
export const LOCAL_ONLY_IGNORE = "# Local only: proposals, review packets and session metrics are never committed.\ndrafts/\nreviews/\npilot/\n";

/** Sova's own identity: always for a promotion commit; for Merge Branch (the operator's gesture) only when the repo has none configured. */
const SOVA_ID = ["-c", "user.name=Sova", "-c", "user.email=sova@localhost"];

const firstLine = (s: string) => s.trim().split("\n")[0]?.trim() || "git failed";

export interface GitRoot {
  /** The repository's top level (the root or a folder above it). */
  top: string;
  /** The root checkout's branch. */
  branch: string;
  head: string;
}

/** The last answer for each root, kept while its HEAD and branch ref files stand (the project page asks on every read). */
const rootReadings = new Map<string, { stamp: string; value: GitRoot }>();
/** Counters for the idle read-out and tests: roots read from Git, and answered while their refs stood. */
export const gitRootStats = { git: 0, kept: 0 };

/** The ref stamp a root's answer rests on (worktrees.ts gitRefsStamp of its top: HEAD, the branch HEAD names,
    packed-refs), with no `.git` between the root and that top (one there would make the root a repository of its
    own). Null when it can't be pinned down: Git answers every time. */
function rootStamp(root: string, top: string, branch: string): string | null {
  const r = resolve(root);
  if (r !== top && !r.startsWith(top + sep)) return null;
  for (let dir = r; dir !== top; dir = dirname(dir)) if (existsSync(join(dir, ".git"))) return null;
  return gitRefsStamp(top, [`refs/heads/${branch}`]);
}

/** The repository top a root's last answer named, when its refs still stand (no Git): where a removed worktree's
    refs are stamped from when the root sits below its top. */
function knownTop(root: string): string | null {
  const canon = canonical(root);
  const hit = rootReadings.get(canon);
  return hit && rootStamp(canon, hit.value.top, hit.value.branch) === hit.stamp ? hit.value.top : null;
}

/** The root's repository, when a coding session can have a worktree there; else the reason (a tail). With the real
    runner, a repository answer is reused while the root's HEAD and its branch's ref stand (no Git run). `keep`: whether
    answers are kept and reused (default: only the real runner's; a test passes true for a runner that reads real refs
    as the real one does, and acts between Git's calls). */
export async function gitRootOf(root: string, git: Git = runGit, opts: { keep?: boolean } = {}): Promise<GitRoot | { reason: string }> {
  if (!existsSync(root)) return { reason: NOT_GIT };
  const keeps = opts.keep ?? git === runGit;
  const canon = canonical(root);
  const hit = keeps ? rootReadings.get(canon) : undefined;
  if (hit && rootStamp(canon, hit.value.top, hit.value.branch) === hit.stamp) {
    gitRootStats.kept++;
    return hit.value;
  }
  if (keeps) gitRootStats.git++;
  const top = await git(["rev-parse", "--show-toplevel"], root);
  if (top.code !== 0 || !top.stdout.trim()) return { reason: NOT_GIT };
  const br = await git(["symbolic-ref", "--quiet", "--short", "HEAD"], root);
  const branch = br.code === 0 ? br.stdout.trim() : "";
  const topDir = canonical(top.stdout.trim());
  // Stamped before and after the HEAD read: a commit landing between them leaves two stamps that differ, and
  // nothing is kept (a stamp taken only after would keep the old head under the new commit's stamp).
  const before = keeps && branch ? rootStamp(canon, topDir, branch) : null;
  const head = await git(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], root);
  if (head.code !== 0 || !head.stdout.trim()) return { reason: NO_COMMITS };
  if (!branch) return { reason: DETACHED };
  const value = { top: topDir, branch, head: head.stdout.trim() };
  if (keeps) {
    rootReadings.delete(canon);
    if (before !== null && rootStamp(canon, topDir, branch) === before) {
      rootReadings.set(canon, { stamp: before, value });
      if (rootReadings.size > 256) rootReadings.delete(rootReadings.keys().next().value!);
    }
  }
  return value;
}

/** A branch-safe slug of a title: lowercase letters, digits and hyphens, at most 40. */
export function worktreeSlug(title: string): string {
  const s = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return s || "coding";
}

/** A coding session's worktree (`path` is host-local: found by its branch, server/build-loadout.ts). */
export interface WorktreeRecord {
  path: string;
  branch: string;
  base: string;
  target: string;
}

export interface CutWorktree {
  worktree: WorktreeRecord;
  /** Where the session runs: the worktree, or the same folder inside it that it was asked to run in. */
  cwd: string;
}

export class WorktreeRefusal extends Error {}

/** A coding session's worktree folder: beside the repository's top, named after its branch (`sova/<name>`). */
export const worktreePathOf = (top: string, branch: string): string => join(dirname(top), ".worktrees", `${basename(top)}-${branch.replace(/^sova\//, "")}`);

/**
 * A new worktree on a new branch `sova/<slug>-<6 hex>`, cut from the root checkout's HEAD. `cwd` is
 * the folder the session was asked for (the root or inside it); the session runs in the matching
 * folder of the new worktree. Throws a WorktreeRefusal with git's reason when git refuses.
 */
export async function cutWorktree(repo: GitRoot, cwd: string, title: string, git: Git = runGit, suffix = randomBytes(3).toString("hex")): Promise<CutWorktree> {
  const branch = `sova/${worktreeSlug(title)}-${suffix}`;
  const path = worktreePathOf(repo.top, branch);
  if (existsSync(path)) throw new WorktreeRefusal(`${path} already exists`);
  const r = await git(["worktree", "add", "-b", branch, "--", path, repo.head], repo.top);
  if (r.code !== 0) throw new WorktreeRefusal(firstLine(r.stderr || r.stdout));
  const top = canonical(path);
  const inside = relative(repo.top, canonical(cwd));
  const at = inside && !inside.startsWith("..") ? join(top, inside) : top;
  return { worktree: { path: top, branch, base: repo.head, target: repo.branch }, cwd: existsSync(at) ? at : top };
}

async function branchSha(git: Git, cwd: string, branch: string): Promise<string | null> {
  const r = await git(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}^{commit}`], cwd);
  return r.code === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

/** The branch against its target, by the worktrees extension's own probe, run in `cwd`: `merged` is what the page says,
    `inTarget` what deleting the branch goes by (git.ts branchInTarget). "no target": the branch is there and its target
    isn't. Throws when git couldn't say. */
async function probeTarget(git: Git, cwd: string, w: WorktreeRecord): Promise<{ merged: boolean; inTarget: boolean } | "no target"> {
  return (await probeMerge(git, { path: cwd, branch: w.branch, base: w.base, baseBranch: w.target }, w.target)) ?? "no target";
}

/** The worktree's uncommitted files (tracked changes and untracked files). Also archive's worktree cleanup's check (server/archive-worktrees.ts). */
export async function uncommitted(git: Git, dir: string): Promise<string[]> {
  // Read-only, like server/worktrees.ts: a page read never refreshes the index (index.lock) of a
  // worktree a session is working in, nor starts an fsmonitor daemon.
  const st = await git(["-c", "core.fsmonitor=false", "--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=all"], dir);
  if (st.code !== 0) throw new WorktreeRefusal(firstLine(st.stderr || st.stdout));
  return parsePorcelain(st.stdout, { zero: true }).filter((e) => !entryIsKeptBeside(e, { cwd: dir })).map((e) => e.path);
}

export interface WorktreeReading {
  /** The branch's head commit, when the branch exists. */
  head?: string;
  /** open | merged | missing (removed is the record's, not git's). */
  state: "open" | "merged" | "missing";
  merged: boolean;
  /** What Remove Worktree deletes the branch by (git.ts branchInTarget). */
  inTarget?: true;
  /** The branch still exists in the repository. */
  branch: boolean;
  /** 0 with `uncounted`: not a count. */
  ahead: number;
  /** Commits on the branch that `target` lacks. */
  unmerged: number;
  dirty: boolean;
  worktree: string | null;
  /** Git couldn't count its commits: `ahead` says nothing. `merged`, `branch` and the rest are still git's own answers. */
  uncounted?: true;
  /** With `uncounted`: git says the target lacks commits it holds, however many. */
  lacks?: true;
  /** Its target was deleted or renamed: it is in no target, and can't be merged into one. */
  noTarget?: true;
  /** Git couldn't say whether it is merged, or there at all: `merged` false is no answer, nor is `branch` (false where
      the repository itself can't be read, so that the record decides). */
  unread?: true;
  /** What git said when it failed at any part of this. */
  error?: string;
}

type RefsPart = Pick<WorktreeReading, "branch" | "ahead" | "unmerged" | "merged" | "inTarget" | "head" | "uncounted" | "lacks" | "noTarget" | "unread" | "error">;
/** The refs part of each worktree's last reading, kept while the ref files it was read from stand:
    the project page re-reads every coding session's worktree on each poll. Dirty is read every time. */
const refReadings = new Map<string, { token: string; value: RefsPart; until?: number }>();
/** How long a reading git failed at stands with nothing moved, counted from when git was asked: the project page's polls.
    A reader that waits between its own looks asks past it (`again`), so two waits never add up. */
export const FAILED_READING_MS = idlePeriod(30_000);
const REF_READINGS_MAX = 512;
/** Counters for the idle read-out: refs parts read from Git, and answered from a reading whose ref files stand. */
export const refReadingStats = { git: 0, kept: 0 };

/** What the refs part of a reading depends on: the branch and target refs (loose and packed), the fixed base, and
    what proves a branch only followed its target (its reflog, which expires with no ref moving, and the repository's
    configuration, which names the target's upstream). null when they can't be named (a reftable store, an unreadable `.git`): Git answers. */
export function refsToken(cwd: string, w: Pick<WorktreeRecord, "base" | "branch" | "target">): string | null {
  const refs = gitRefsStamp(cwd, [`refs/heads/${w.branch}`, `refs/heads/${w.target}`, `logs/refs/heads/${w.branch}`, "config"]);
  return refs === null ? null : [cwd, w.base, w.branch, w.target, refs].join("\0");
}

/** Where refs read in `cwd` are stamped: a project root below its repository's top is stamped at that top (the
    same refs; gitRefsStamp needs the folder holding `.git`). */
const stampAt = (cwd: string): string => knownTop(cwd) ?? cwd;

async function readRefsPart(w: WorktreeRecord, cwd: string, git: Git, again = false): Promise<RefsPart> {
  // Only the real runner reads real refs; an injected one is asked every time.
  const token = git === runGit ? refsToken(stampAt(cwd), w) : null;
  const hit = token ? refReadings.get(w.path) : undefined;
  if (hit && hit.token === token && (hit.until === undefined || (!again && Date.now() < hit.until))) {
    refReadingStats.kept++;
    return hit.value;
  }
  refReadingStats.git++;
  const asked = Date.now();
  // A killed or timed-out git said nothing: whatever is made of this reading, the next read asks again.
  let cut = false;
  const ask: Git = async (args, at, env) => {
    const r = await git(args, at, env);
    cut ||= r.code === NO_ANSWER;
    return r;
  };
  let error: string | undefined;
  const failed = (why: string) => void (error ??= why);
  /** null: git couldn't count, and the reading says so: a 0 would read as a branch with no commits. */
  const count = async (range: string): Promise<number | null> => {
    const n = await ask(["rev-list", "--count", range], cwd);
    if (n.code === 0) return Number(n.stdout.trim()) || 0;
    failed(firstLine(n.stderr || n.stdout));
    return null;
  };
  const value: RefsPart = { branch: true, ahead: 0, unmerged: 0, merged: false };
  const ref = await ask(["rev-parse", "--verify", "--quiet", `refs/heads/${w.branch}^{commit}`], cwd);
  const sha = ref.code === 0 ? ref.stdout.trim() : "";
  if (sha) {
    value.head = sha;
    const probe = await probeTarget(ask, cwd, w).catch((err: Error) => (failed(err.message), null));
    if (!probe) value.unread = value.uncounted = true;
    else if (probe === "no target") {
      value.noTarget = true;
      // Deleted or renamed: that is an answer, and nothing can be merged into it. Its name still tells a branch that only
      // took it in from one with commits.
      const empty = sha !== w.base && (await onlyFollowed(ask, { cwd, branch: w.branch, base: w.base, tip: sha, targets: [w.target] }).catch((err: Error) => (failed(err.message), false)));
      const own = empty ? 0 : await count(`${w.base}..refs/heads/${w.branch}`);
      value.ahead = own ?? 0;
      if (own === null) value.uncounted = true;
    } else {
      value.merged = probe.merged;
      if (probe.inTarget) value.inTarget = true;
      // Git counts what the target lacks, always. Only a branch wholly in its target can be one that just followed it:
      // that one is neither ahead nor merged, however far it moved.
      value.unmerged = (await count(`refs/heads/${w.target}..refs/heads/${w.branch}`)) ?? 0;
      const own = probe.inTarget && !probe.merged ? 0 : await count(`${w.base}..refs/heads/${w.branch}`);
      // Reset to before its base, which was cut on top of work not landed: none past the base, and still work to land.
      const before = own === 0 && !probe.inTarget && sha !== w.base;
      // Nor can a base git no longer has be counted from: what the target lacks is its own at least.
      value.ahead = own === null || before ? value.unmerged : own;
      if ((own === null || before) && !value.unmerged) {
        value.uncounted = true;
        if (!probe.inTarget && sha !== w.base) value.lacks = true;
      }
    }
  } else if (ref.code === 1) value.branch = false; // no such branch; any other code is git failing, which says nothing of it
  else {
    failed(firstLine(ref.stderr || ref.stdout));
    value.unread = value.uncounted = true;
    // Git answered, and can't even look a branch up: no repository it can read. Only the record can say anything then. A
    // killed git leaves the branch there: the record mustn't cover new commits it never got to see.
    if (ref.code !== NO_ANSWER) value.branch = false;
  }
  if (error !== undefined) value.error = error;
  // A ref that moved during the read leaves nothing behind: the next read asks Git again. An ordinary failure is kept like
  // an answer, while what it rests on stands: git would only say it again. Not for good, in case it was a passing one.
  if (token && !cut && refsToken(stampAt(cwd), w) === token) {
    refReadings.delete(w.path);
    refReadings.set(w.path, { token, value, ...(error !== undefined ? { until: asked + FAILED_READING_MS } : {}) });
    if (refReadings.size > REF_READINGS_MAX) refReadings.delete(refReadings.keys().next().value!);
  }
  return value;
}

/** The folder a worktree's refs are read in: its own while it is here, else the project root. */
const refsCwd = (w: WorktreeRecord, root: string): string => (existsSync(w.path) ? w.path : root);

/** The stamp of everything a refs-only reading (`readWorktreeRefs`) depends on; null when it can't be pinned down. */
export const worktreeRefsToken = (w: WorktreeRecord, root: string): string | null => refsToken(stampAt(refsCwd(w, root)), w);

/** Only what the branch's refs say (merged, whether it exists): no `git status`, and no Git at all while the ref
    files stand since the last reading (the session list's merged mark, server/build-merged.ts, which waits on its own
    before it looks at a failed one again: git is asked then, whatever failure is kept here). */
export async function readWorktreeRefs(w: WorktreeRecord, root: string, git: Git = runGit): Promise<Pick<WorktreeReading, "merged" | "branch" | "error">> {
  const cwd = refsCwd(w, root);
  try {
    if (!existsSync(cwd)) return { merged: false, branch: false };
    // A failed count is no failure here: it is no part of this answer.
    const { merged, branch, unread, error } = await readRefsPart(w, cwd, git, true);
    return { merged, branch, ...(unread && error ? { error } : {}) };
  } catch (err) {
    return { merged: false, branch: true, error: err instanceof Error ? err.message : String(err) };
  }
}

/** What the project page shows of one session's worktree, read from git on this host (from the root when its folder is
    gone). `again`: a caller that keeps the answer for a time of its own, so a failure kept here is asked again. */
export async function readWorktree(w: WorktreeRecord, root: string, git: Git = runGit, opts: { again?: boolean } = {}): Promise<WorktreeReading> {
  const here = existsSync(w.path);
  const cwd = here ? w.path : root;
  try {
    if (!existsSync(cwd)) return { state: "missing", merged: false, branch: false, ahead: 0, unmerged: 0, dirty: false, worktree: null };
    const refs = await readRefsPart(w, cwd, git, opts.again);
    // What the refs say stands when only the folder couldn't be read.
    let error = refs.error;
    const dirty = here ? await uncommitted(git, w.path).then((f) => f.length > 0, (err: Error) => ((error ??= err.message), false)) : false;
    return { state: !here ? "missing" : refs.merged ? "merged" : "open", ...refs, dirty, worktree: here ? w.path : null, ...(error !== undefined ? { error } : {}) };
  } catch (err) {
    return { state: here ? "open" : "missing", merged: false, branch: true, ahead: 0, unmerged: 0, dirty: false, worktree: here ? w.path : null, unread: true, uncounted: true, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Whether this reading is git's own word that the branch holds no commit of its own: still at its base, or in its
    target with nothing of its own (it only took the target in). Not a branch that is gone, nor any part git failed at. */
export const holdsNothing = (w: WorktreeReading, base: string): boolean =>
  w.branch && !w.unread && !w.uncounted && !w.merged && w.ahead === 0 && (w.head === base || !!w.inTarget);

/** A merge, rebase, cherry-pick or revert in progress in the checkout at `dir`, by name; null when none. */
async function inProgress(git: Git, dir: string): Promise<string | null> {
  for (const [f, what] of [["MERGE_HEAD", "merge"], ["rebase-merge", "rebase"], ["rebase-apply", "rebase"], ["CHERRY_PICK_HEAD", "cherry-pick"], ["REVERT_HEAD", "revert"]] as const) {
    const p = await git(["rev-parse", "--git-path", f], dir);
    if (p.code === 0 && p.stdout.trim() && existsSync(resolve(dir, p.stdout.trim()))) return what;
  }
  return null;
}

/**
 * Merge Branch (the operator's gesture): merge `sova/<name>` into `target` in the project root's
 * checkout, which must have `target` checked out, no tracked changes and nothing in progress, and
 * the worktree (when its folder is here) must have nothing uncommitted. A
 * fast-forward when possible, else a merge commit "Merge sova/<name>: <title>"; a conflict is
 * aborted and reported. Works with the worktree folder gone: only the branch is needed.
 */
export async function mergeBack(w: WorktreeRecord, root: string, title: string, git: Git = runGit): Promise<{ sha: string }> {
  const at = await git(["symbolic-ref", "--quiet", "--short", "HEAD"], root);
  if (at.code !== 0 || !at.stdout.trim()) throw new WorktreeRefusal(`The project root's checkout is on a detached HEAD, not ${w.target}. Check out ${w.target} there, then merge.`);
  const checkedOut = at.stdout.trim();
  if (checkedOut !== w.target) throw new WorktreeRefusal(`The project root has ${checkedOut} checked out, not ${w.target}. Check out ${w.target} there, then merge.`);
  // A partial build is never merged silently: what the session hasn't committed would be left out.
  // A folder that is gone has nothing to inspect.
  if (existsSync(w.path)) {
    const files = await uncommitted(git, w.path);
    if (files.length)
      throw new WorktreeRefusal(`The worktree has uncommitted changes in ${files.length} file${files.length === 1 ? "" : "s"} (${files[0]}). Commit them in the session first, then merge.`);
  }
  const busy = await inProgress(git, root);
  if (busy) throw new WorktreeRefusal(`The project root is in the middle of a ${busy}. Finish it, then merge.`);
  const tracked = await git(["status", "--porcelain", "--untracked-files=no"], root);
  if (tracked.code !== 0) throw new WorktreeRefusal(firstLine(tracked.stderr || tracked.stdout));
  if (countUncommitted(tracked.stdout, { cwd: root }) > 0) throw new WorktreeRefusal("The project root has uncommitted changes to tracked files. Commit or stash them, then merge.");
  const b = await branchSha(git, root, w.branch);
  if (!b) throw new WorktreeRefusal(`The branch ${w.branch} no longer exists.`);
  if ((await git(["merge-base", "--is-ancestor", b, "HEAD"], root)).code === 0) throw new WorktreeRefusal(`${w.branch} has nothing to merge into ${w.target}.`);
  const who = await git(["config", "user.email"], root);
  const id = who.code === 0 && who.stdout.trim() ? [] : SOVA_ID;
  const r = await git([...id, ...NO_BACKGROUND_CLEANUP, "-c", "commit.gpgsign=false", "merge", "--no-edit", "-m", `Merge ${w.branch}: ${title}`, "--", `refs/heads/${w.branch}`], root);
  if (r.code !== 0) {
    const conflicted = await git(["diff", "--name-only", "--diff-filter=U"], root);
    const n = conflicted.stdout.split("\n").filter(Boolean).length;
    await git(["merge", "--abort"], root);
    if (n > 0) throw new WorktreeRefusal(`${w.branch} conflicts with ${w.target} in ${n} file${n === 1 ? "" : "s"}. Nothing was merged. Resolve it in the worktree, then merge again.`);
    throw new WorktreeRefusal(`Nothing was merged: ${firstLine(r.stderr || r.stdout)}`);
  }
  const sha = await git(["rev-parse", "HEAD"], root);
  return { sha: sha.stdout.trim() };
}

/** Remove Anyway's one-shot permission per worktree folder: the digest of the listing the user confirmed, set by
    the route for the length of its act (the build's remove-worktree effect reads it). */
const anyway = new Map<string, string>();
export async function withRemoveAnyway<T>(path: string, digest: string, fn: () => Promise<T>): Promise<T> {
  const key = canonical(path);
  anyway.set(key, digest);
  try {
    return await fn();
  } finally {
    anyway.delete(key);
  }
}
const anywayFor = (path: string): string | undefined => anyway.get(canonical(path));

/** Why Remove Worktree must leave the folder (server/worktree-leftovers.ts, the cleanup's check): null when it may
    go. `content` is set when what it holds is the reason (Remove Anyway may take it); a failed read keeps it too. */
export async function removalHold(path: string): Promise<{ reason: string; words: string; content?: Leftovers } | null> {
  if (!existsSync(path)) return null;
  const l = await leftovers(path).catch(unreadableLeftovers);
  const reason = leftoversReason(l);
  if (!reason) return null;
  const n = l.dirty.length;
  const words =
    !l.unreadable && !l.ignored.length && !l.nested.length
      ? `The worktree has uncommitted changes in ${n} file${n === 1 ? "" : "s"} (${l.dirty[0]}). Nothing was removed. Commit or discard them first.`
      : `${reason} Nothing was removed.`;
  return { reason, words, ...(l.unreadable ? {} : { content: l }) };
}

/** Whether Remove Worktree would go ahead now (Remove Anyway's confirmed listing counted): its running copy is
    torn down only then. */
export async function mayRemove(path: string): Promise<boolean> {
  const hold = await removalHold(path);
  if (!hold) return true;
  const digest = anywayFor(path);
  return !!digest && !!hold.content && leftoversDigest(hold.content) === digest;
}

/**
 * Remove Worktree, the one removal step (§chat.worktrees/cleanup): refused, naming why, while the worktree holds what git can't bring
 * back (uncommitted or untracked files, ignored files that can't be rebuilt, a nested repository: the cleanup's
 * check), and the branch deleted only when all of it is in its target; an unmerged branch keeps its commits. Remove Anyway (a digest
 * confirmed on the user's page, `withRemoveAnyway`) removes it with one --force while what it holds is exactly that
 * listing. A folder already gone is dropped from git's list by the same command, naming it: never a bare `worktree
 * prune`, which forgets every worktree whose folder is missing. Returns whether the branch was deleted, and then what it
 * `held`: "nothing" of its own, or work that "landed"; absent when even that couldn't be told.
 */
export async function removeWorktree(w: WorktreeRecord, root: string, git: Git = runGit): Promise<{ branchDeleted: boolean; held?: "nothing" | "landed" }> {
  const commonDir = commonDirOfTree(w.path) ?? commonDirOfTree(knownTop(root) ?? root);
  if (existsSync(w.path)) {
    const hold = await removalHold(w.path);
    const digest = anywayFor(w.path);
    const forced = !!hold && !!digest && !!hold.content && leftoversDigest(hold.content) === digest;
    if (hold && !forced) throw new WorktreeRefusal(digest ? `Changed since the list, nothing was deleted: ${hold.reason}` : hold.words);
    // What its drafts hold is kept with their work's record: the folder is where it is read from.
    await (await import("./spec-work/index")).beforeRemoval(w.path).catch(() => {});
    await removedOr(w, root, git, forced);
    // A worktree of another repository that went with it: dropped from that repository's list by name.
    if (forced)
      for (const n of hold!.content!.nested)
        if (n.kind === "worktree" && n.of && existsSync(n.of)) await git(["worktree", "remove", "--", join(w.path, n.path)], n.of).catch(() => null);
  } else await removedOr(w, root, git, false);
  // The folder is gone by now: a git that can't say leaves the branch, as one that says no.
  if (!(await branchInTarget(git, root, w, w.target).catch(() => false))) return { branchDeleted: false };
  const tip = await branchSha(git, root, w.branch);
  if (!tip) return { branchDeleted: false };
  // Its history goes with it, so it is kept for the question below: once the branch is gone nothing else can answer it.
  const reflog = commonDir ? keptReflog(commonDir, w.branch) : undefined;
  const del = await retireBranch(git, root, { branch: w.branch, tip, onMain: false });
  if (!del.deleted) return { branchDeleted: false };
  // A branch retireBranch couldn't read counts there as gone already: said deleted only of one git doesn't still hold,
  // and what it held only of one git answers is gone.
  const still = await git(["rev-parse", "--verify", "-q", `refs/heads/${w.branch}^{commit}`], root).catch(() => null);
  if (still?.code === 0) return { branchDeleted: false };
  if (still?.code !== 1) return { branchDeleted: true };
  // Asked after the deletion, which it can't change: all of the branch is in its target, as that just proved, so it landed
  // unless its history shows it only ever took the target in.
  const held = reflog === undefined ? undefined : await onlyFollowed(git, { cwd: root, branch: w.branch, base: w.base, tip, targets: [w.target], reflog }).then((f) => (f ? ("nothing" as const) : ("landed" as const)), () => undefined);
  return { branchDeleted: true, ...(held ? { held } : {}) };
}

/** The one removal step (§chat.worktrees/cleanup), its refusals in Remove Worktree's words: a delete that stops part way is finished under proof or said, never "nothing removed". */
async function removedOr(w: WorktreeRecord, root: string, git: Git, force: boolean): Promise<void> {
  const out = await removeTree({
    path: w.path,
    main: root,
    git,
    ...(git === runGit ? { remove: longGit } : {}),
    force,
    proof: async (cut) => (await import("./worktree-retire")).leftoverProofHere(w.path, root, w.branch, cut),
  });
  if (out.state === "refused") throw new WorktreeRefusal(`Nothing was removed: ${out.reason}`);
  if (out.state === "held") throw new WorktreeRefusal(`Git forgot the worktree, but its folder couldn't be finished: ${out.reason}`);
}

// ---- promotion commits ------------------------------------------------------------------------------

const SPEC_DIR = join(".sova", "spec");

/** The root's `.sova/spec/` files that differ from HEAD (tracked or untracked, never ignored), top-level relative, with git's XY code. */
async function specChanges(git: Git, top: string, specRel: string): Promise<Map<string, string>> {
  const r = await git(["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", specRel], top);
  if (r.code !== 0) throw new WorktreeRefusal(firstLine(r.stderr || r.stdout));
  const out = new Map<string, string>();
  for (const e of parsePorcelain(r.stdout, { zero: true })) {
    if (entryIsKeptBeside(e, { cwd: top })) continue;
    out.set(e.path, e.status);
    if (e.from !== undefined) out.set(e.from, e.status);
  }
  out.delete("");
  return out;
}

function readText(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function contentHash(file: string): string {
  try {
    return createHash("sha1").update(readFileSync(file)).digest("hex");
  } catch {
    return "absent";
  }
}

export interface SpecSnapshot {
  top: string;
  /** The project root, for paths in messages. */
  root: string;
  specRel: string;
  branch: string | null;
  /** Why no commit will follow, known before the promotion ("Not committed: …"). */
  blocked?: string;
  /** Files differing from HEAD before the promotion (top-level relative), with a hash of their content then. */
  before: Map<string, string>;
  /** Sova's own `.gitignore`, untracked and as Sova wrote it before the promotion (drafting adds it): committed with it. */
  ownIgnore?: string;
}

/** Before a promotion: the root's repository and its `.sova/spec/` changes so far. Null: the root isn't in a Git work tree. */
export async function specSnapshot(root: string, git: Git = runGit): Promise<SpecSnapshot | null> {
  if (!existsSync(root)) return null;
  const t = await git(["rev-parse", "--show-toplevel"], root);
  if (t.code !== 0 || !t.stdout.trim()) return null;
  const top = canonical(t.stdout.trim());
  const specRel = relative(top, resolve(canonical(root), SPEC_DIR)).split(sep).join("/");
  const br = await git(["symbolic-ref", "--quiet", "--short", "HEAD"], root);
  const snap: SpecSnapshot = { top, root: canonical(root), specRel, branch: br.code === 0 && br.stdout.trim() ? br.stdout.trim() : null, before: new Map() };
  const busy = await inProgress(git, root);
  if (busy) snap.blocked = `Not committed: the project root is in the middle of a ${busy}.`;
  else if (!snap.branch) snap.blocked = "Not committed: the project root's checkout is on a detached HEAD.";
  else
    try {
      for (const [f, xy] of await specChanges(git, top, specRel)) {
        snap.before.set(f, contentHash(join(top, f)));
        if (xy === "??" && f === `${specRel}/.gitignore` && readText(join(top, f)) === LOCAL_ONLY_IGNORE) snap.ownIgnore = f;
      }
    } catch (err) {
      snap.blocked = `Not committed: ${err instanceof Error ? err.message : String(err)}`;
    }
  return snap;
}

/**
 * After a promotion: commit exactly the `.sova/spec/` files it changed that were clean before it,
 * by explicit path (`commit --only`: other staged or unstaged changes stay as they were), on the
 * root's branch. Skipped with the reason when the root was mid-merge (or rebase, cherry-pick,
 * revert) or detached, when a file the promotion changed already differed from HEAD, or when git
 * fails. Undefined: nothing to commit.
 */
export async function commitSpec(snap: SpecSnapshot, message: string, git: Git = runGit): Promise<PromoteCommit | undefined> {
  if (snap.blocked) return { skipped: snap.blocked };
  let after: Map<string, string>;
  try {
    after = await specChanges(git, snap.top, snap.specRel);
  } catch (err) {
    return { skipped: `Not committed: ${err instanceof Error ? err.message : String(err)}` };
  }
  // Changed before AND by the promotion: the two can't be told apart, so nothing is committed.
  // Changed before and left alone by it: not ours, left out.
  const theirs = [...snap.before.keys()].filter((f) => after.has(f) && contentHash(join(snap.top, f)) !== snap.before.get(f)).sort();
  if (theirs.length) {
    const shown = relative(snap.root, join(snap.top, theirs[0]!)).split(sep).join("/");
    return { skipped: `Not committed: ${shown} had changes Sova didn't make. Commit or discard them, and later promotions are committed again.` };
  }
  const files = [...after.keys()].filter((f) => !snap.before.has(f) || f === snap.ownIgnore).sort();
  if (!files.length) return undefined;
  const add = await git(["add", "--", ...files], snap.top);
  if (add.code !== 0) return { skipped: `Not committed: ${firstLine(add.stderr || add.stdout)}` };
  // Sova's identity, never the repo's or the host's: the commit is Sova's act, not the operator's.
  const c = await git([...SOVA_ID, ...NO_BACKGROUND_CLEANUP, "-c", "commit.gpgsign=false", "commit", "--only", "-m", message, "--", ...files], snap.top);
  if (c.code !== 0) return { skipped: `Not committed: ${firstLine(c.stderr || c.stdout)}` };
  const sha = await git(["rev-parse", "HEAD"], snap.top);
  return { sha: sha.stdout.trim(), branch: snap.branch ?? "", files, message };
}
