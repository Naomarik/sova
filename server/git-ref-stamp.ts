import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/**
 * Whether a Git ref moved, read from Git's own ref files by stat alone (no Git run, no watcher): the stamp of each
 * named ref's loose file and of `packed-refs` (a ref may live in either; `git pack-refs` and a delete rewrite it).
 * A caller keeps the stamp beside what it read from Git and asks Git again only when the stamp differs. Null when
 * the refs can't be pinned down this way (a reftable store, an unreadable `.git`): the caller asks Git every time.
 *
 * `HEAD` and other names outside `refs/` (MERGE_HEAD, …) are the worktree's own, in its git dir; `refs/…` are the
 * repository's, in the common dir every worktree shares.
 */

/** A file's change stamp: inode, size, mtime and ctime (a rename over it or a rewrite moves one); "absent" when there is none. */
export function statStamp(path: string): string {
  try {
    const st = statSync(path, { bigint: true });
    return `${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT" || (err as NodeJS.ErrnoException).code === "ENOTDIR") return "absent";
    throw err;
  }
}

export interface GitDirs {
  /** The worktree's own git dir (its HEAD). */
  gitDir: string;
  /** The repository's common dir (refs, packed-refs). */
  common: string;
}

/** Each `.git` entry's resolution, with the stamp it was made at: a `.git` file is read again only when it changes. */
const dirsMemo = new Map<string, { stamp: string; dirs: GitDirs | null }>();
const DIRS_MAX = 1024;

/** The `.git` entry of the checkout `cwd` is in: its own, else the nearest folder above's (a project root may sit
    below its repository's top, as Git's own search finds it). Null when none up to `/`. */
function dotGitOf(cwd: string): { dotGit: string; top: string; stamp: string } | null {
  for (let dir = resolve(cwd); ; ) {
    const dotGit = join(dir, ".git");
    const stamp = statStamp(dotGit);
    if (stamp !== "absent") return { dotGit, top: dir, stamp };
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** The git dir and common dir of the checkout `cwd` is in, or null (no `.git`, a reftable store, unreadable). */
export function gitDirsOf(cwd: string): GitDirs | null {
  let found: ReturnType<typeof dotGitOf>;
  try {
    found = dotGitOf(cwd);
  } catch {
    return null;
  }
  if (!found) return null;
  const { dotGit, top, stamp } = found;
  const hit = dirsMemo.get(dotGit);
  if (hit && hit.stamp === stamp) return hit.dirs;
  let dirs: GitDirs | null = null;
  try {
    if (statSync(dotGit).isDirectory()) dirs = { gitDir: dotGit, common: dotGit };
    else {
      const gitDir = /^gitdir: (.+?)\s*$/m.exec(readFileSync(dotGit, "utf8"))?.[1];
      if (gitDir) {
        const abs = resolve(top, gitDir);
        const common = existsSync(join(abs, "commondir")) ? resolve(abs, readFileSync(join(abs, "commondir"), "utf8").trim()) : abs;
        dirs = { gitDir: abs, common };
      }
    }
    if (dirs && existsSync(join(dirs.common, "reftable"))) dirs = null;
  } catch {
    dirs = null;
  }
  dirsMemo.delete(dotGit);
  dirsMemo.set(dotGit, { stamp, dirs });
  if (dirsMemo.size > DIRS_MAX) dirsMemo.delete(dirsMemo.keys().next().value!);
  return dirs;
}

/**
 * One string that changes whenever any of `refs` may have moved in the checkout at `cwd`: the dirs, packed-refs and
 * each ref's loose file. Equal strings: none moved. Null: can't be told this way (ask Git).
 */
export function refStamp(cwd: string, refs: readonly string[]): string | null {
  const dirs = gitDirsOf(cwd);
  if (!dirs) return null;
  try {
    const parts = [dirs.gitDir, dirs.common, statStamp(join(dirs.common, "packed-refs"))];
    for (const ref of refs) parts.push(ref, statStamp(join(ref.startsWith("refs/") ? dirs.common : dirs.gitDir, ref)));
    return parts.join("\0");
  } catch {
    return null;
  }
}

/** Tests: forget every resolution. */
export function resetGitRefStampForTest(): void {
  dirsMemo.clear();
}
