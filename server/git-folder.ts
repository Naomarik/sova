// How big a repository's git folder is, and whether git's cleanup there looks stuck or overdue
// (shared/protocol.ts GitFolderReading, the new session card's Repository group). Read by stat
// alone, never `du` and never git: every file's size summed, one folder's entries stat'd a bounded
// batch at a time, the walk stopped at GIT_FOLDER_ENTRY_CAP entries, the pack folder walked first so
// the pack count is whole even when the cap cuts the rest. Cached GIT_FOLDER_TTL_MS per git folder (a
// 25 GB folder is a few hundred pack files, but a folder with many loose objects is not), concurrent
// callers sharing one walk.
import { lstat, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Stats } from "node:fs";
import type { GitFolderReading } from "../shared/protocol";
import { mapLimit } from "./map-limit";

export const GIT_FOLDER_TTL_MS = 5 * 60_000;
export const GIT_FOLDER_ENTRY_CAP = 50_000;
/** How many of one folder's entries are stat'd at once: a round of awaits per batch, not one per entry. */
export const GIT_FOLDER_STAT_BATCH = 32;
/** A cleanup lock older than this means a cleanup that died holding it. */
export const STUCK_LOCK_MS = 60 * 60_000;
/** More pack files than this, or loose objects than OVERDUE_LOOSE (git's own gc.auto default): cleanup hasn't run for a long time. */
export const OVERDUE_PACKS = 50;
export const OVERDUE_LOOSE = 6_700;
/** The locks a cut-off `git maintenance` or `git gc` run leaves, relative to the git folder. While
    maintenance.lock or gc.pid stays, every later run skips ("lock file exists") and exits 0.
    Never index.lock or a ref's lock: those belong to whatever git is writing. */
export const CLEANUP_LOCKS = ["objects/maintenance.lock", "gc.pid", "objects/pack/multi-pack-index.lock", "objects/info/commit-graphs/commit-graph-chain.lock"] as const;

/** Test seams: how many entries are stat'd at once, and the stat call itself. */
export interface MeasureGitFolderOptions {
  /** Entries stat'd at once; defaults to GIT_FOLDER_STAT_BATCH. */
  batch?: number;
  /** The stat call; defaults to node's lstat. */
  lstat?: (path: string) => Promise<Stats>;
}

/** Walk `dir` by stat; null when the folder can't be read at all. */
export async function measureGitFolder(dir: string, now: number, cap = GIT_FOLDER_ENTRY_CAP, options: MeasureGitFolderOptions = {}): Promise<GitFolderReading | null> {
  try {
    if (!(await stat(dir)).isDirectory()) return null;
  } catch {
    return null;
  }
  let bytes = 0;
  let entries = 0;
  let partial = false;
  let packs = 0;
  let loose = 0;
  const pack = join(dir, "objects", "pack");
  const looseDir = /\/objects\/[0-9a-f]{2}$/;
  const queue: string[] = [pack, dir];
  const seen = new Set<string>();
  const statEntry = options.lstat ?? lstat;
  const perBatch = Math.max(1, options.batch ?? GIT_FOLDER_STAT_BATCH);
  while (queue.length && !partial) {
    const d = queue.shift()!;
    if (seen.has(d)) continue;
    seen.add(d);
    let names: string[];
    try {
      names = await readdir(d);
    } catch {
      continue;
    }
    // One folder's entries are stat'd a bounded batch at a time and taken in readdir's order, so the
    // walk counts the same entries as one at a time: one turn of the loop per batch, never one per
    // entry (each of the walk's turns is one a frozen main thread stretches).
    for (let at = 0; at < names.length && !partial; at += perBatch) {
      // A chunk stops one name past what the cap still allows: that name is stat'd with its batch and
      // never counted, the same cut one at a time made before stat'ing it.
      const chunk = names.slice(at, at + Math.min(perBatch, cap + 1 - entries));
      const paths = chunk.map((name) => join(d, name));
      const stats = await mapLimit(paths, perBatch, (path) => statEntry(path).catch(() => null));
      for (let i = 0; i < chunk.length; i++) {
        if (++entries > cap) {
          partial = true;
          break;
        }
        const st = stats[i];
        if (!st) continue;
        const p = paths[i]!;
        if (st.isDirectory()) {
          queue.push(p);
          continue;
        }
        bytes += st.size;
        const name = chunk[i]!;
        if (d === pack && name.endsWith(".pack")) packs++;
        else if (looseDir.test(d)) loose++;
      }
    }
  }
  let stuck: { lock: string; path: string; since: number } | null = null;
  for (const rel of CLEANUP_LOCKS) {
    const path = join(dir, rel);
    try {
      const since = (await lstat(path)).mtimeMs;
      if (now - since > STUCK_LOCK_MS && (!stuck || since < stuck.since)) stuck = { lock: rel.split("/").pop()!, path, since };
    } catch {}
  }
  const over = { ...(packs > OVERDUE_PACKS ? { packs } : {}), ...(loose > OVERDUE_LOOSE ? { loose } : {}) };
  const warning: GitFolderReading["warning"] = stuck ? { kind: "stuck", ...stuck } : Object.keys(over).length ? { kind: "overdue", ...over } : null;
  return { path: dir, bytes, partial, packs, loose, warning, checkedAt: now };
}

const cache = new Map<string, GitFolderReading>();
const inflight = new Map<string, Promise<GitFolderReading | null>>();

/** measureGitFolder, cached per folder for GIT_FOLDER_TTL_MS; an unreadable folder is never cached. */
export function gitFolderReading(dir: string, now: () => number = Date.now): Promise<GitFolderReading | null> {
  const hit = cache.get(dir);
  if (hit && now() - hit.checkedAt < GIT_FOLDER_TTL_MS) return Promise.resolve(hit);
  const running = inflight.get(dir);
  if (running) return running;
  const run = measureGitFolder(dir, now())
    .then((r) => {
      if (r) cache.set(dir, r);
      else cache.delete(dir);
      return r;
    })
    .catch(() => null)
    .finally(() => inflight.delete(dir));
  inflight.set(dir, run);
  return run;
}

/** Test seam: forget every reading. */
export function clearGitFolderCache(): void {
  cache.clear();
}
