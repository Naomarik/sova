import { execFile } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Small git helpers of the queue (the copy's own live in copy.ts; its guard against the state root too). */

// ---- git, small ---------------------------------------------------------------------------------

export type Git = (args: string[], cwd: string, opts?: { timeoutMs?: number; env?: NodeJS.ProcessEnv }) => Promise<{ code: number; stdout: string; stderr: string }>;

export const realGit: Git = (args, cwd, opts = {}) =>
  new Promise((done) => {
    execFile("git", args, { cwd, timeout: opts.timeoutMs ?? 120_000, maxBuffer: 32 * 1024 * 1024, env: opts.env ?? { ...process.env, GIT_TERMINAL_PROMPT: "0" } }, (err, stdout, stderr) => {
      done({ code: err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1) : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });

/**
 * `git status` as the queue reads a user's worktree or main checkout: with no optional locks and no fsmonitor, so the
 * probe never refreshes and rewrites the index under index.lock (a user's or a chat's own `git add` beside it would
 * fail). Every status the queue runs goes through here (server/merge-queue/guard.test.ts holds it).
 */
export const statusArgs = (...args: string[]): string[] => ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", ...args];

/** The full sha `ref` names, or null. */
export async function revParse(git: Git, cwd: string, ref: string): Promise<string | null> {
  const r = await git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], cwd);
  return r.code === 0 ? r.stdout.trim() || null : null;
}

/**
 * Every local branch's tip by its short name (no `refs/heads/`), from one `for-each-ref`: one process for every branch a
 * view looks up, where a `rev-parse` per branch was one each. The same commits `rev-parse refs/heads/<name>` names, and a
 * branch that isn't there is simply absent (the caller reads that as no tip). A read that fails answers none.
 */
export async function branchTips(git: Git, cwd: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const r = await git(["for-each-ref", "--format=%(refname) %(objectname)", "refs/heads/"], cwd);
  if (r.code !== 0) return out;
  for (const line of r.stdout.split("\n")) {
    const at = line.lastIndexOf(" ");
    if (at <= 0 || !line.startsWith("refs/heads/")) continue;
    const sha = line.slice(at + 1).trim();
    if (sha) out.set(line.slice("refs/heads/".length, at), sha);
  }
  return out;
}

export async function isAncestor(git: Git, cwd: string, a: string, b: string): Promise<boolean> {
  return (await git(["merge-base", "--is-ancestor", a, b], cwd)).code === 0;
}

/** One branch's facts a Ready row shows, all fixed by the branch's commit and the target's. */
export interface BranchRow {
  /** The branch's tip when it was read. */
  oid: string;
  /** Its commits the target doesn't have (`rev-list --count <target>..<oid>`). */
  ahead: number;
  /** The tip's subject, as `%(contents:subject)` gives it: read for the temporary-commit check only, whose answer is the
   *  one `%s` gives (it reads an ASCII prefix, and only a commit message declaring another charset differs in anything
   *  but its prefix). */
  subject: string;
  /** The tip's committer date, ISO 8601, as `%cI` gives it. */
  headAt: string;
}

/** The one-read format: the ref, its tip, how far ahead of the target it is, its date and its subject, in that order
    with NULs (no ref name or subject line ever holds one; a subject may hold anything else, so it comes last). */
const ROW_FORMAT = "%(refname)%00%(objectname)%00%(ahead-behind:%TARGET%)%00%(committerdate:iso-strict)%00%(contents:subject)";

/** This git has said it can't read `%(ahead-behind:)` (before 2.41): no use starting a read it will refuse every rebuild.
 *  Tests forget it with forgetBranchRowsSupport. */
let noAheadBehind = false;

/** Tests: ask this git about ahead-behind again, after a stand-in said it couldn't. */
export function forgetBranchRowsSupport(): void {
  noAheadBehind = false;
}

/**
 * Every local branch's tip with the facts a Ready row shows, from one `for-each-ref` (`%(ahead-behind:<target>)`, Git
 * 2.41 and later) instead of a `rev-list --count` and a `log -1` per branch. null: this git can't say it in one read
 * (no ahead-behind field, a target it can't resolve, a failed read), and the caller reads each branch itself. A tip is
 * never made up: a line that doesn't parse is left out, and that branch falls back too. Nothing here reads the plain
 * tips listing (branchTips): a view's entries keep it whatever this read answers.
 */
export async function branchRows(git: Git, cwd: string, target: string): Promise<Map<string, BranchRow> | null> {
  // An empty target is no commit: `%(ahead-behind:)` is a format error, not an answer of zero.
  if (noAheadBehind || !/^[0-9a-f]{40,64}$/.test(target)) return null;
  const r = await git(["for-each-ref", `--format=${ROW_FORMAT.replace("%TARGET%", target)}`, "refs/heads/"], cwd);
  if (r.code !== 0) {
    // The field itself is unknown: this git is older than 2.41, and asking again every rebuild is waste.
    if (/unknown field name|expected format/i.test(r.stderr)) noAheadBehind = true;
    return null;
  }
  const out = new Map<string, BranchRow>();
  for (const line of r.stdout.split("\n")) {
    const parts = line.split("\0");
    if (parts.length < 5 || !parts[0]!.startsWith("refs/heads/")) continue;
    const ahead = /^(\d+) \d+$/.exec(parts[2]!)?.[1];
    const oid = parts[1]!.trim();
    if (!ahead || !/^[0-9a-f]{40,64}$/.test(oid)) continue;
    out.set(parts[0]!.slice("refs/heads/".length), { oid, ahead: Number(ahead), subject: parts.slice(4).join("\0"), headAt: parts[3]!.trim() });
  }
  return out;
}


export async function countBetween(git: Git, cwd: string, from: string, to: string): Promise<number> {
  const r = await git(["rev-list", "--count", `${from}..${to}`], cwd);
  return r.code === 0 ? Number(r.stdout.trim()) || 0 : 0;
}

/**
 * The branch's own commits after `from` up to `to` (a branch's newer commits past the one the queue pinned): its
 * first-parent line only, so a merge of the target into the branch counts once and the target's commits it brought
 * in never count; any commit already on `exclude` (the target's head) is left out too. `realOnly`: merges don't count
 * at all (§app.merge-queue/approve), so a catch-up merge past an approved commit is nothing new.
 */
export async function ownCommitsPast(git: Git, cwd: string, from: string, to: string, exclude?: string, realOnly = false): Promise<number> {
  const r = await git(["rev-list", "--count", "--first-parent", ...(realOnly ? ["--no-merges"] : []), to, `^${from}`, ...(exclude ? [`^${exclude}`] : [])], cwd);
  return r.code === 0 ? Number(r.stdout.trim()) || 0 : 0;
}

/** A worktree as `git worktree list --porcelain` lists it: its folder, its branch (short; null when detached) and its head. */
export interface Worktree {
  path: string;
  branch: string | null;
  head: string | null;
}

/** Each worktree of the repo: path and branch (short), from `git worktree list --porcelain`. */
export async function worktreesOf(git: Git, root: string): Promise<Worktree[]> {
  return (await readWorktrees(git, root)) ?? [];
}

/** The same read, with git's failure told apart from a repository that has no worktrees: null when the read failed. */
async function readWorktrees(git: Git, root: string): Promise<Worktree[] | null> {
  const r = await git(["worktree", "list", "--porcelain"], root);
  if (r.code !== 0) return null;
  const out: Worktree[] = [];
  let cur: Worktree | null = null;
  for (const line of r.stdout.split("\n")) {
    if (line.startsWith("worktree ")) {
      if (cur) out.push(cur);
      cur = { path: line.slice(9), branch: null, head: null };
    } else if (cur && line.startsWith("HEAD ")) cur.head = line.slice(5);
    else if (cur && line.startsWith("branch ")) cur.branch = line.slice(7).replace(/^refs\/heads\//, "");
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * A repository's worktree records, read off disk: what proves whether a worktree was added, removed, moved, attached or
 * detached since a previous read. Git keeps them in `<git dir>/worktrees/<name>/` (its `gitdir` file names the folder,
 * its `HEAD` the branch or commit that folder is on) and the main checkout's in `<git dir>/HEAD`; each entry's identity
 * and times are here too, so a record rewritten without its text changing is still seen. null: this repository's own
 * records can't be read (a linked checkout, a submodule, a folder we may not stat), so nothing can be proved of them.
 */
export function worktreeRecords(root: string): string | null {
  const gitDir = join(root, ".git");
  try {
    if (!statSync(gitDir).isDirectory()) return null;
  } catch {
    return null;
  }
  const stamp = (p: string): string => {
    try {
      const s = statSync(p);
      return `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}`;
    } catch {
      return "-";
    }
  };
  const text = (p: string): string | null => {
    try {
      return readFileSync(p, "utf8").trim();
    } catch {
      return null;
    }
  };
  const dir = join(gitDir, "worktrees");
  let names: string[] = [];
  try {
    names = readdirSync(dir).sort();
  } catch (err) {
    // No linked worktrees have ever been made here. Any other trouble: nothing of them can be proved.
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") return null;
  }
  const main = join(gitDir, "HEAD");
  const mainHead = text(main);
  // Without the main checkout's HEAD nothing here can be proved: a detached one would be served stale.
  if (mainHead === null) return null;
  const parts = [`main ${stamp(main)} ${mainHead}`, `dir ${stamp(dir)}`];
  for (const name of names) {
    const one = join(dir, name);
    const gitdir = text(join(one, "gitdir"));
    const head = text(join(one, "HEAD"));
    // An entry that can't be read is one nothing can be proved about: never a reuse on its word.
    if (gitdir === null || head === null) return null;
    parts.push(`${name} ${stamp(one)} ${gitdir} ${stamp(join(one, "HEAD"))} ${head}`);
  }
  return parts.join("\n");
}

/**
 * The worktrees a view reads, from `git worktree list` only when the records above moved: which worktrees there are is
 * repo-wide and changes only when one is added, removed, moved or attached (`git worktree list` re-read then), never on a
 * timer. Their heads are not kept as facts read once: a worktree on a branch takes `tips`' tip now (branchTips: every
 * branch's tip, which the view reads anyway), and one on no branch (detached) is exactly the HEAD its records hold — and
 * that HEAD is part of the very records that matched, so an unchanged read proves it unchanged. A records read that
 * changed while git ran proves nothing of the answer it gave: nothing is kept then, and the next read asks git again.
 */
const knownWorktrees = new Map<string, { records: string; list: Worktree[] }>();

export async function worktreesNow(git: Git, root: string, tips: ReadonlyMap<string, string>): Promise<Worktree[]> {
  const before = worktreeRecords(root);
  const had = knownWorktrees.get(root);
  // A branch tip that wasn't read proves nothing of the worktree on it: git is asked.
  const provable = had !== undefined && had.list.every((w) => w.branch === null || tips.has(w.branch));
  if (before && had && had.records === before && provable) {
    return had.list.map((w) => (w.branch === null ? { ...w } : { ...w, head: tips.get(w.branch)! }));
  }
  const list = await readWorktrees(git, root);
  const after = worktreeRecords(root);
  if (list && after && after === before) knownWorktrees.set(root, { records: after, list });
  else knownWorktrees.delete(root);
  return list ?? [];
}

/** Forget what a test's repository left in the worktree cache (a scratch folder reused by another test). */
export function forgetWorktrees(root: string): void {
  knownWorktrees.delete(root);
}
