import { execFile } from "node:child_process";
import { statSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { defaultRemoteOf, type RemoteCwd } from "./files";

/**
 * A session's project (§chat.profiles/projects): where its profiles and playbooks come from. A
 * folder inside a git checkout belongs to that repository's MAIN checkout (a linked worktree maps to
 * the checkout owning its git directory), so the main checkout, its worktrees and their subfolders
 * are one project. Any other local folder is its own project, never walked up. A relative or remote
 * cwd has none, decided lexically before any fs call (as server/files.ts decides it).
 */

export type ProjectOf =
  | { state: "ok"; root: string; name: string; git: boolean }
  | { state: "none" }
  | { state: "remote" | "missing"; message: string };

export interface ProjectDeps {
  /** The remote reading of a cwd (default: server/files.ts's, lexical). */
  remoteOf?: (path: string) => RemoteCwd | null;
  /** The clock (tests). */
  now?: () => number;
  /** Git (tests). */
  git?: ProjectGit;
}

/** Answers found by asking Git (idle read-out and tests): a kept answer whose stamp stands asks nothing. */
export const projectRootWork = { finds: 0 };

const TTL_MS = 5_000;
const GIT_TIMEOUT_MS = 5_000;
const cache = new Map<string, { at: number; stamp: string; value: Promise<ProjectOf> }>();

/** What a folder's answer rests on, read without Git: the folder and each folder above it (which exist, by identity) and
    each one's `.git` entry (a directory by identity; a file, which names a linked worktree's git dir, by its change
    stamp). A repository made, removed or moved anywhere on the way up changes it. */
function lookStamp(path: string): string {
  const parts: string[] = [];
  // Its own stamps, not stamp-memo's stampOf: a folder by identity only (dev and inode), a `.git` file with its dev too.
  const of = (p: string, file: boolean): string => {
    try {
      const st = statSync(p, { bigint: true });
      return st.isDirectory() ? `d${st.dev}:${st.ino}` : file ? `f${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}` : `x${st.ino}`;
    } catch {
      return "-";
    }
  };
  for (let dir = path; ; ) {
    parts.push(of(dir, false), of(join(dir, ".git"), true));
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return parts.join("|");
}

/** Tests only. */
export function clearProjectCache(): void {
  cache.clear();
}

export type ProjectGit = (args: string[], cwd: string) => Promise<{ code: number; stdout: string; stderr?: string }>;

function git(args: string[], cwd: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((done) => {
    // LC_ALL=C: Git's "not a git repository" in one language, whatever the user's locale (definitive reads it).
    execFile("git", args, { cwd, timeout: GIT_TIMEOUT_MS, maxBuffer: 64 * 1024, env: { ...process.env, LC_ALL: "C" } }, (err, stdout, stderr) => {
      // A timeout, a spawn failure or a signal is not Git's answer: -1.
      const code = !err ? 0 : typeof (err as { code?: unknown }).code === "number" ? ((err as { code: number }).code) : -1;
      done({ code, stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

/** Git's own answer: a checkout found, or "not a git repository". Anything else (a timeout, a spawn failure) may be
    wrong, so it is never kept past TTL_MS. */
const definitive = (r: { code: number; stderr?: string }): boolean => r.code === 0 || (r.code === 128 && /not a git repository/i.test(r.stderr ?? ""));

const canonical = (p: string) => realpath(p).catch(() => resolve(p));

async function find(path: string, run: ProjectGit = git, sure?: { definitive: boolean }): Promise<ProjectOf> {
  projectRootWork.finds++;
  try {
    if (!(await stat(path)).isDirectory()) return { state: "missing", message: `${path} is not a folder` };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    const message = code === "ENOENT" || code === "ENOTDIR" ? `${path} doesn't exist` : `Sova can't read ${path} (${code ?? "unknown error"})`;
    return { state: "missing", message };
  }
  const r = await run(["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], path);
  if (sure) sure.definitive = definitive(r);
  const [top, common] = r.code === 0 ? r.stdout.split("\n").map((l) => l.trim()) : [];
  if (!top || !common) {
    const root = await canonical(path);
    return { state: "ok", root, name: basename(root) || root, git: false };
  }
  // The common dir of a non-bare repository is `<main checkout>/.git`; a worktree of a bare
  // repository has no main checkout, so its own top level stands in.
  const root = await canonical(basename(common) === ".git" ? dirname(common) : top);
  return { state: "ok", root, name: basename(root) || root, git: true };
}

/** The project of `rawCwd`, kept per cwd: reused for TTL_MS as is, then while its folders' stamps stand (lookStamp,
    stats only), so a folder that stays put asks Git once (idle CPU a8). */
export function projectOf(rawCwd: string | undefined | null, deps: ProjectDeps = {}): Promise<ProjectOf> {
  if (rawCwd === undefined || rawCwd === null || rawCwd === "") return Promise.resolve({ state: "none" });
  if (!isAbsolute(rawCwd)) return Promise.resolve({ state: "missing", message: "cwd must be an absolute path" });
  const path = resolve(rawCwd);
  const remote = (deps.remoteOf ?? defaultRemoteOf)(path);
  if (remote) return Promise.resolve({ state: "remote", message: `This session's files live on ${remote.target}. Project profiles and playbooks are read from local folders only` });
  const hit = cache.get(path);
  const now = (deps.now ?? Date.now)();
  if (hit && now - hit.at < TTL_MS) return hit.value;
  // Taken before Git is asked: a move during the read is read again next time.
  const stamp = lookStamp(path);
  if (hit && hit.stamp !== "" && hit.stamp === stamp) {
    hit.at = now;
    return hit.value;
  }
  // A folder that isn't there answers without Git: definitive too.
  const sure = { definitive: true };
  const value = find(path, deps.git ?? git, sure);
  const entry = { at: now, stamp, value };
  cache.set(path, entry);
  // Only Git's own answer stands on the stamp; a timeout's or a failed spawn's lives TTL_MS at most. A failed read is
  // forgotten (one handler for both, so a rejection never leaves an unhandled derived promise).
  value.then(
    () => {
      if (!sure.definitive) entry.stamp = "";
    },
    () => cache.get(path) === entry && cache.delete(path),
  );
  if (cache.size > 5000) cache.delete(cache.keys().next().value!);
  return value;
}

/** The project root of `cwd`, or null when it has none. */
export async function projectRootOf(cwd: string | undefined | null): Promise<string | null> {
  const p = await projectOf(cwd);
  return p.state === "ok" ? p.root : null;
}
