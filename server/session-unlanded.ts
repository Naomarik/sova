// Whether a coding session whose worktree was removed left any work behind that hasn't landed
// (§app.project-overseer/gaps): a gap takes its next build only when git clearly says it didn't. The build's own branch
// is one place among several, since a session also commits on another branch or none, and its workers on theirs:
//   - every commit its folder's HEAD log shows, read before the folder goes (the log goes with it);
//   - the branches and worktrees its session file records, its workers' folders among them;
//   - any other branch, or checkout on no branch, touched since the build began and holding work: git records no maker,
//     so one that no other chat records counts as this session's;
//   - a stash made on such a branch, or on none.
// Whatever can't be read or was never recorded is a no, with a sentence saying what would settle it. Read-only: git by
// argv, and git's own files. Nothing that removes anything asks it.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { keptReflog } from "../pi-config/extensions/worktrees/followed.ts";
import { readWorkerManifests, WORKER_MANIFEST_ENTRY_TYPE } from "../pi-config/extensions/subagents/worker-transcript.ts";
import { type Git, runGit } from "../pi-config/extensions/worktrees/git.ts";
import { NO_ANSWER } from "../pi-config/extensions/worktrees/own-drafts.ts";
import { canonical, isWithin } from "../pi-config/extensions/worktrees/state.ts";
import { readBranch } from "./harness/pi/reader";
import { idlePeriod } from "./idle-readout";
import { isReleaseBranch } from "../shared/release";
import { mergeCopyPath } from "./merge-queue/copy";
import { scratchCopiesIn } from "./merge-queue/scratch";
import { parseWorktreeList, treeRecords } from "./worktree-cleanup";
import { commonDirOfTree, gitDirOfTree } from "./worktrees";
import { worktreesOf } from "./worktrees-state";
import { countUncommitted } from "../pi-config/extensions/spec/core/porcelain.mjs";

const LINE = /^([0-9a-f]{40,64}) ([0-9a-f]{40,64}) .*?(\d+) [+-]\d{4}(?:\t(.*))?$/;
const ZERO = /^0+$/;
/** Lines that put HEAD on a commit already there; any other (a commit, a merge, a pick, a rebase's step) made it. */
const MOVED = /^(?:checkout: |reset: |Branch: renamed |rebase[^:]*\(start\)|(?:merge|pull)\b.*: Fast-forward)/;
const MAX = 200;

/** What the session and its workers used, by its own file and theirs. `files`: those files, whose records are this
    session's and no other chat's. */
export interface Used {
  branches: string[];
  folders: string[];
  /** Of `folders`, those that are the session's even where another chat records them too: its own records name them, or a
      worker ran there whose own chat can't be asked. */
  own: string[];
  files: string[];
}

/** What a removed worktree left known of itself, kept with the build once its folder is gone. */
export interface Trail {
  /** Its own branch, deleted with it, held nothing. A branch still there is read again instead. */
  own: boolean;
  /** Commits made in the folder, on whatever branch, that hadn't landed when it went, and those its HEAD was only put
      on (someone's, or its own); null: its log couldn't be read whole. */
  commits: { made: string[]; moved: string[] } | null;
  /** For when its session's file is deleted later; null: it couldn't be read. */
  used: Used | null;
}

/** The git dir of the linked worktree at `path`: by its `.git` file, or by git's own list when the folder is gone. */
function treeGitDir(path: string, commonDir: string): string | undefined {
  const here = gitDirOfTree(path);
  if (here) return here;
  try {
    const all = join(commonDir, "worktrees");
    return readdirSync(all).map((n) => join(all, n)).find((d) => canonical(dirname(readOr(join(d, "gitdir"))?.trim() ?? "")) === canonical(path));
  } catch {
    return undefined;
  }
}

/** Every commit the folder's HEAD was at, from its own log, whole since it was made; null when that can't be shown. */
export function folderTrail(w: { path: string; branch: string; base: string }, root: string): Trail["commits"] {
  const commonDir = commonDirOfTree(root);
  const gitDir = commonDir && treeGitDir(w.path, commonDir);
  if (!gitDir || !commonDir || gitDir === commonDir) return null;
  try {
    const lines = readFileSync(join(gitDir, "logs", "HEAD"), "utf8").split("\n").filter(Boolean).map((l) => LINE.exec(l));
    const first = lines[0];
    // Made with the branch, at its base: a folder made again later (a message brought it back) says nothing of the first.
    const cut = LINE.exec((keptReflog(commonDir, w.branch) ?? "").split("\n", 1)[0] ?? "");
    if (!first || !ZERO.test(first[1]!) || first[2] !== w.base || (cut && Math.abs(Number(cut[3]) - Number(first[3])) > 60)) return null;
    const made = new Set<string>();
    const moved = new Set<string>();
    let at = first[2]!;
    for (const m of lines.slice(1)) {
      if (!m || m[1] !== at) return null;
      at = m[2]!;
      if (!ZERO.test(at)) (MOVED.test(m[4] ?? "") ? moved : made).add(at);
    }
    // On no branch, HEAD's own file says where it is; on one, that branch is read with the others.
    const head = readFileSync(join(gitDir, "HEAD"), "utf8").trim();
    if (!head.startsWith("ref: ") && head !== at) return null;
    for (const s of [w.base, ...made]) moved.delete(s);
    made.delete(w.base);
    return made.size + moved.size > MAX ? null : { made: [...made], moved: [...moved] };
  } catch {
    return null;
  }
}

export interface UnlandedQuestion {
  /** The repository's main checkout, or a folder in it. */
  root: string;
  branch: string;
  base: string;
  target: string;
  sessionId: string;
  /** The session's file on this computer; null: it isn't here. */
  file: string | null;
  /** When the build began, ms. */
  since: number;
  /** Its own branch, still there, holds nothing (project-worktrees.ts holdsNothing); undefined: the branch is gone. */
  own?: boolean;
  trail: Trail | null;
  /** Branches other builds of the project own. */
  others: readonly string[];
  /** Commits their own folders' logs say were made there: a branch at one is that build's, whatever records it. */
  othersMade?: ReadonlySet<string>;
  git?: Git;
  /** What this read of the page already learned of the whole repository, shared by its builds while no ref, worktree or
      stash moved: git's list, its refs, every reflog, the other chats' records. None: everything is read now. */
  look?: Look;
  /** Asked by a read of the page, which comes again and again: not by a start or a removal. */
  page?: boolean;
}

/** `why`: what keeps it, as words after "its worktree was removed, but"; none when its own branch says it (it isn't landed).
    `sure`: false when something couldn't be read, so asking again may answer otherwise with nothing moved. */
export type Unlanded = { clear: true } | { clear: false; why: string | null; sure: boolean };

const no = (why: string | null, sure = true): Unlanded => ({ clear: false, why, sure });
/** The page has no button for it: the Project Overseer's sova_correct does. */
const RECORD = "ask the Project Overseer to record its merge";
/** Read again, it may answer. */
export const UNREAD = no("Git couldn't be read. Open the project page to read it again", false);
const NO_TRAIL = no(`Sova has no whole record of what was committed in it. If nothing in it is needed, ${RECORD}`);
/** For a folder missing with its history, said whole before the worktree is removed: the removal alone settles nothing. */
export const MISSING_AND_LOST = `its worktree folder is missing, and so is the record of what was committed in it. Remove its worktree on the project page, then, if nothing in it is needed, ${RECORD}`;
/** The one place that says what a build removed before Sova kept such a record (no trail at all) counts as: unknown. */
export const REMOVED_BEFORE_RECORDS: Unlanded = NO_TRAIL;
const short = (sha: string): string => sha.slice(0, 7);

/** The shas of `list` holding a commit that `not` don't; "unread" when git gave no answer, "gone" when one isn't there. */
async function lacking(git: Git, root: string, list: readonly string[], not: readonly string[]): Promise<string[] | "unread" | "gone"> {
  const out: string[] = [];
  for (const sha of list) {
    const r = await git(["rev-list", "--count", sha, ...not.map((n) => `^${n}`)], root);
    if (r.code !== 0) return r.code === NO_ANSWER ? "unread" : "gone";
    if (Number(r.stdout.trim()) > 0) out.push(sha);
  }
  return out;
}

/** The trail's commits as they are kept: only what hadn't landed, so a later look asks about those alone. */
export async function notLanded(c: Trail["commits"], o: Pick<UnlandedQuestion, "root" | "base" | "target">, git: Git = runGit): Promise<Trail["commits"]> {
  if (!c) return null;
  const not = [`refs/heads/${o.target}`, o.base];
  const left = async (list: string[]) => {
    const l = await lacking(git, o.root, list, not);
    return Array.isArray(l) ? l : list;
  };
  return { made: await left(c.made), moved: await left(c.moved) };
}

/** What the session used: its file, and its workers' (a worker's records its own worktrees, and its workers). Throws when one
    can't be read; a worker's that isn't on this computer names nothing, and its folder is known from the record that
    started it. `before`: told each file just before it is read. */
export async function usedBy(file: string, before?: (at: string) => void): Promise<Used> {
  const branches = new Set<string>();
  const folders = new Set<string>();
  const files = new Set<string>();
  const own = new Set<string>();
  const next = [file];
  for (let at = next.pop(); at; at = next.pop()) {
    if (files.has(canonical(at))) continue;
    files.add(canonical(at));
    before?.(canonical(at));
    if (at !== file && !existsSync(at)) continue;
    /** Each worker's folders here, and whether its own chat is one this can read. */
    const ran = new Map<string, { folders: Set<string>; read: boolean }>();
    for (const line of (await readFile(at, "utf8")).split("\n")) {
      if (!line.includes(WORKER_MANIFEST_ENTRY_TYPE)) continue;
      // One record at a time: folded, a newer one hides the folder and file an older one names.
      const { manifests, refused } = readWorkerManifests([JSON.parse(line)]);
      if (refused) throw new Error("a worker's record a newer Sova wrote");
      for (const m of manifests.values()) {
        const w = ran.get(m.workerId) ?? { folders: new Set<string>(), read: false };
        ran.set(m.workerId, w);
        for (const ref of [m.ref, m.continuedFrom?.ref]) {
          if (ref?.cwd) w.folders.add(canonical(ref.cwd));
          if (ref?.kind === "pi-session-file" && isAbsolute(ref.locator)) {
            next.push(ref.locator);
            w.read ||= existsSync(ref.locator);
          }
        }
        if (m.spec?.cwd) w.folders.add(canonical(m.spec.cwd));
      }
    }
    for (const w of ran.values())
      for (const f of w.folders) {
        folders.add(f);
        if (!w.read) own.add(f);
      }
    for (const t of worktreesOf(await readBranch(at))?.trees ?? []) {
      branches.add(t.branch);
      folders.add(canonical(t.path));
      own.add(canonical(t.path));
    }
  }
  return { branches: [...branches], folders: [...folders], own: [...own], files: [...files] };
}

/** Each session's files as last read, while none of them changed since: the page's reads only; a start reads them again. */
const usedKept = new Map<string, { stamps: Map<string, string>; value: Used }>();
const stampOf = (f: string): string => {
  try {
    const st = statSync(f, { bigint: true });
    return `${st.ino}:${st.size}:${st.mtimeNs}`;
  } catch {
    return "none";
  }
};
async function usedOnce(file: string): Promise<Used> {
  const hit = usedKept.get(file);
  if (hit && [...hit.stamps].every(([f, st]) => stampOf(f) === st)) return hit.value;
  // Stamped before each is read: one that changes meanwhile is read again next time.
  const stamps = new Map<string, string>();
  usedKept.delete(file);
  const value = await usedBy(file, (f) => stamps.set(f, stampOf(f)));
  usedKept.set(file, { stamps, value });
  if (usedKept.size > 512) usedKept.delete(usedKept.keys().next().value!);
  return value;
}

/** Whether a worker's own folder holds files in no commit; null: git couldn't say. No ref shows them, so no look's answer
    stands: the page (`page`) asks each folder at most once in 30 seconds, whatever git said, and simultaneous reads ask
    together; a start or a removal asks every time. */
const filesKept = new Map<string, { at: number; files: Promise<boolean | null> }>();
const FILES_MS = idlePeriod(30_000);
async function leftFiles(git: Git, dir: string, page: boolean): Promise<boolean | null> {
  const hit = filesKept.get(dir);
  if (page && hit && Date.now() - hit.at < FILES_MS) return hit.files;
  const at = Date.now();
  // Every untracked file, whatever the user's git leaves out of a status; a folder that is gone holds none.
  const files = existsSync(dir)
    ? git(["-c", "core.fsmonitor=false", "--no-optional-locks", "status", "--porcelain", "--untracked-files=normal"], dir).then((r) => (r.code === 0 ? countUncommitted(r.stdout, { cwd: dir }) > 0 : null), () => null)
    : Promise.resolve(false);
  // A start's failure is its own: the page then asks for itself.
  if (page || (await files) !== null) {
    filesKept.delete(dir);
    filesKept.set(dir, { at, files });
    if (filesKept.size > 512) filesKept.delete(filesKept.keys().next().value!);
  }
  return files;
}

/** What one look at a repository learned that every build may use: git's list, its refs, its reflogs, the other chats'
    records. It stands while no ref, worktree or stash moved; an answer that failed is never in it. */
export type Look = Map<string, unknown>;

export async function sessionUnlanded(q: UnlandedQuestion): Promise<Unlanded> {
  const run = q.git ?? runGit;
  const { root, base, look } = q;
  /** Learned once per look; an answer that failed is never kept. */
  const once = <T>(key: string, read: () => T): T => {
    if (!look) return read();
    if (!look.has(key)) look.set(key, read());
    return look.get(key) as T;
  };
  /** Every question here is about refs, the worktrees, or commits by their ids, so an answer stands with the look. (Not a
      checkout on no branch that moves on by itself: a start, which has no look, hears that.) */
  const git: Git = (args, cwd, env) => {
    if (!look) return run(args, cwd, env);
    const key = `git ${JSON.stringify([args, cwd])}`;
    const asked = once(key, () => run(args, cwd, env));
    asked.then((r) => r.code !== 0 && r.code !== 1 && look.get(key) === asked && look.delete(key), () => look.get(key) === asked && look.delete(key));
    return asked;
  };
  const t = await git(["rev-parse", "--verify", "--quiet", `refs/heads/${q.target}^{commit}`], root);
  if (t.code === 1) return no(`${q.target}, the branch it was to land on, is gone. Once it is back, open the project page to read it again`);
  if (t.code !== 0) return UNREAD;
  const target = t.stdout.trim();
  if (q.own === false) return no(null);
  if (!q.trail) return REMOVED_BEFORE_RECORDS;
  if (!q.trail.commits) return NO_TRAIL;
  if (q.own === undefined && !q.trail.own) return no(`Git couldn't say what its branch held before it went. If nothing in it is needed, ${RECORD}`);

  // Made in its folder, on whatever branch: named with the branch that holds it, if one does.
  const made = await lacking(git, root, q.trail.commits.made, [target, base]);
  if (made === "unread") return UNREAD;
  if (made === "gone") return no(`commits its session made are no longer in the repository. If they aren't needed, ${RECORD}`);
  if (made.length) {
    const on = await git(["for-each-ref", "--count=1", "--format=%(refname:lstrip=2)", "--contains", made[0]!, "refs/heads"], root);
    const name = on.code === 0 ? on.stdout.trim() : "";
    return no(name ? `its session left commits on ${name} that haven't landed. Land them, or if they aren't needed, ${RECORD}` : `its session left commit ${short(made[0]!)}, on no branch, which hasn't landed. Land it, or if it isn't needed, ${RECORD}`);
  }

  if (!q.file && !q.trail.used) return no(`its session isn't on this computer, so its workers' branches aren't known. If nothing in them is needed, ${RECORD}`);
  let used: Used;
  try {
    used = q.file ? await (look ? usedOnce(q.file) : usedBy(q.file)) : q.trail.used!;
  } catch {
    return no("its session's file couldn't be read, so its workers' branches aren't known. Open the project page to read it again", false);
  }
  const listed = await git(["worktree", "list", "--porcelain"], root);
  const refs = await git(["for-each-ref", "--format=%(refname:lstrip=2)%00%(objectname)%00%(committerdate:unix)", `--no-merged=${target}`, "refs/heads"], root);
  const names = await git(["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads"], root);
  const commonDir = commonDirOfTree(root) ?? (await git(["rev-parse", "--path-format=absolute", "--git-common-dir"], root).then((r) => (r.code === 0 ? r.stdout.trim() : undefined)));
  if (listed.code !== 0 || refs.code !== 0 || names.code !== 0 || !commonDir) return UNREAD;
  // Each worktree with its real path and its own git dir, found once per look.
  const trees = once("trees", () => parseWorktreeList(listed.stdout).map((w) => ({ ...w, real: canonical(w.path), dir: treeGitDir(w.path, commonDir) })));
  const branches = new Set(used.branches);
  // The worktrees its workers ran in: of nested ones, the innermost.
  const ran = new Set<string>();
  for (const f of used.folders) {
    const holding = trees.map((w) => w.real).filter((p) => isWithin(f, p));
    if (holding.length) ran.add(holding.reduce((a, b) => (b.length > a.length ? b : a)));
  }
  // What another chat records is that chat's, unless this one records it too. None known: every other branch counts.
  const kept = once("records", () => treeRecords().then((r) => r.records.map((x) => ({ ...x, file: canonical(x.session), real: canonical(x.path) })), () => null));
  const all = await kept;
  if (!all && look?.get("records") === kept) look.delete("records");
  const records = (all ?? []).filter((x) => !used.files.includes(x.file));
  const recorded = new Set(records.map((r) => r.real));
  // A worker run in the main checkout, or in a folder that is another chat's and not this one's, leaves it theirs.
  const inMain = !!trees[0] && ran.delete(trees[0].real);
  for (const w of trees) if (recorded.has(w.real) && !used.own.includes(w.real) && !(w.branch && used.branches.includes(w.branch))) ran.delete(w.real);
  for (const w of trees) if (w.branch && ran.has(w.real)) branches.add(w.branch);
  const others = new Set([...q.others, ...records.map((r) => r.branch)].filter((b) => b !== q.branch && !branches.has(b)));
  const theirFolders = new Set([...recorded].filter((p) => !ran.has(p)));

  const since = Math.floor(q.since / 1000) - 1;
  /** Its log's last line (none left: its commit's own date) is from before the build began: nothing of this session's. */
  const lastOf = (log: string | undefined): string | undefined | null => (log === "" ? null : LINE.exec((log ?? "").trimEnd().split("\n").at(-1) ?? "")?.[3]);
  const untouched = (at: string | undefined | null, committed?: string): boolean => {
    const last = at === null ? committed : at;
    return !!last && Number(last) < since;
  };
  const theirs: string[] = [];
  for (const line of refs.stdout.split("\n").filter(Boolean)) {
    const [name = "", sha = "", committed] = line.split("\0");
    if (name === q.branch) continue;
    const ours = branches.has(name);
    let theirOwn = others.has(name) || (!ours && isReleaseBranch(name));
    if (!theirOwn && !ours && q.othersMade?.has(sha)) {
      // Every commit on it: one below its tip may be this session's.
      const on = await git(["rev-list", sha, `^${target}`, `^${base}`], root);
      if (on.code !== 0) return UNREAD;
      theirOwn = on.stdout.split("\n").filter(Boolean).every((c) => q.othersMade!.has(c));
    }
    if (theirOwn) {
      theirs.push(sha);
      continue;
    }
    if (!ours && untouched(once(`last ${name}`, () => lastOf(keptReflog(commonDir, name))), committed)) continue;
    const held = await lacking(git, root, [sha], [target, base]);
    if (!Array.isArray(held)) return UNREAD;
    if (held.length) return no(`${ours ? `its session left commits on ${name} that haven't landed` : `${name} has commits that haven't landed and no other chat records it, so they may be its session's`}. Land them, or ${isReleaseBranch(name) ? `if they aren't needed, ${RECORD}` : "delete that branch if they aren't needed"}`);
  }
  const queues = once("queues", () => new Set([mergeCopyPath(trees[0]?.path ?? root), ...scratchCopiesIn(commonDir).map((c) => c.path)].map(canonical)));
  // Every commit a local branch was ever at. One a worker's branch had, amended or rebased since, is that branch's to answer for.
  const onBranch = () =>
    once("onBranch", () => {
      const at = new Set<string>();
      for (const name of names.stdout.split("\n").filter(Boolean)) for (const l of (keptReflog(commonDir, name) ?? "").split("\n")) at.add(l.split(" ", 2)[1] ?? "");
      return at;
    });
  for (const w of trees) {
    const path = w.real;
    if (w.bare || queues.has(path)) continue;
    const ours = ran.has(path);
    const dir = w.dir;
    const log = dir ? once(`head ${dir}`, () => readOr(join(dir, "logs", "HEAD"))) : undefined;
    // On no branch now: whoever's it is, unless another chat's or older than the build.
    if (!w.branch && w.head && (ours || (!theirFolders.has(path) && !untouched(lastOf(log))))) {
      const held = await lacking(git, root, [w.head], [target, base]);
      if (!Array.isArray(held)) return UNREAD;
      if (held.length) return no(`commit ${short(w.head)}, on no branch at ${w.path}, hasn't landed${ours ? "" : " and no other chat records it, so it may be its session's"}. Land it, or remove that folder if it isn't needed`);
    }
    // Everyone's checkout: only a worker's commit on no branch counts there, and it is no folder to remove.
    const main = inMain && w === trees[0];
    if (!ours && !(main && log)) continue;
    // A worker's commit made on no branch, whatever its folder has checked out since.
    const lines = log?.split("\n").filter(Boolean).map((l) => LINE.exec(l));
    const drop = main ? `or if it isn't needed, ${RECORD}` : "or remove that folder if it isn't needed";
    const unknown = `what a worker of its session committed at ${w.path} isn't known. ${main ? `If nothing in it is needed, ${RECORD}` : "Remove that folder if nothing in it is needed"}`;
    if (!lines?.length || lines.includes(null)) return no(unknown);
    const loose = lines.filter((m) => Number(m![3]) >= since && !ZERO.test(m![2]!) && !MOVED.test(m![4] ?? "") && !/^rebase/.test(m![4] ?? "") && !onBranch().has(m![2]!)).map((m) => m![2]!);
    const held = await lacking(git, root, [...new Set(loose)], [target, base]);
    if (held === "unread") return UNREAD;
    if (held === "gone") return no(unknown);
    if (held.length) return no(`commit ${short(held[0]!)}, which a worker of its session made on no branch at ${w.path}, hasn't landed. Land it, ${drop}`);
    if (main) continue;
    const files = await leftFiles(run, w.path, !!q.page);
    if (files === null) return UNREAD;
    if (files) return no(`a worker of its session left uncommitted files at ${w.path}. Commit and land them, or remove that folder if they aren't needed`, false);
  }
  for (const l of (once("stash", () => readOr(join(commonDir, "logs", "refs", "stash"))) ?? "").split("\n")) {
    const m = LINE.exec(l);
    const on = /^(?:WIP on|On) (.+?): /.exec(m?.[4] ?? "")?.[1];
    if (m && Number(m[3]) >= since && on && on !== q.target && !others.has(on)) return no(`a stash made on ${on === "(no branch)" ? "no branch" : on} may hold its session's work. Commit what it holds, or drop it if it isn't needed`);
  }
  // Only put on these, with no branch of another chat's holding them: its own as far as anyone can say.
  let moved = await lacking(git, root, q.trail.commits.moved, [target, base, ...theirs]);
  if (moved === "unread") return UNREAD;
  if (Array.isArray(moved) && moved.length) {
    // One committed before the build began was only looked at.
    const dates = await git(["show", "-s", "--no-show-signature", "--format=%ct", ...moved.map((m) => `${m}^{commit}`)], root);
    if (dates.code !== 0) return UNREAD;
    const at = dates.stdout.trim().split("\n");
    moved = moved.filter((_, i) => !(Number(at[i]) < since));
  }
  if (moved === "gone" || moved.length) return no(`its session checked out ${moved === "gone" ? "commits that are no longer in the repository" : `commit ${short(moved[0]!)}, which hasn't landed`}. If nothing in it is needed, ${RECORD}`);
  return { clear: true };
}

function readOr(file: string): string | undefined {
  try {
    return existsSync(file) ? readFileSync(file, "utf8") : undefined;
  } catch {
    return undefined;
  }
}
