// How big a repository's git folder is, and whether git's cleanup there looks stuck or overdue
// (shared/protocol.ts GitFolderReading, the new session card's Repository group). Read by stat
// alone, never `du` and never git: every file's size summed, the walk stopped at GIT_FOLDER_ENTRY_CAP
// entries, the pack folder walked first so the pack count is whole even when the cap cuts the rest.
// A round reads a batch of folders' listings and stats their entries together, so a main-thread freeze
// stretches one turn per round, not one per entry. Cached GIT_FOLDER_TTL_MS per git folder (a 25 GB
// folder is a few hundred pack files, but a folder with many loose objects is not), concurrent callers
// sharing one walk.
import { lstat, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Stats } from "node:fs";
import type { GitFolderReading } from "../shared/protocol";
import { mapLimit } from "./map-limit";

export const GIT_FOLDER_TTL_MS = 5 * 60_000;
export const GIT_FOLDER_ENTRY_CAP = 50_000;
/** How many entries are stat'd at once, and how many folders one round reads at once. */
export const GIT_FOLDER_STAT_BATCH = 32;
export const GIT_FOLDER_FOLDER_BATCH = 32;
/** A cleanup lock older than this means a cleanup that died holding it. */
export const STUCK_LOCK_MS = 60 * 60_000;
/** More pack files than this, or loose objects than OVERDUE_LOOSE (git's own gc.auto default): cleanup hasn't run for a long time. */
export const OVERDUE_PACKS = 50;
export const OVERDUE_LOOSE = 6_700;
/** The locks a cut-off `git maintenance` or `git gc` run leaves, relative to the git folder. While
    maintenance.lock or gc.pid stays, every later run skips ("lock file exists") and exits 0.
    Never index.lock or a ref's lock: those belong to whatever git is writing. */
export const CLEANUP_LOCKS = ["objects/maintenance.lock", "gc.pid", "objects/pack/multi-pack-index.lock", "objects/info/commit-graphs/commit-graph-chain.lock"] as const;

/** Test seams: the batch sizes and the two file calls; defaults to the constants above and node's. */
export interface MeasureGitFolderOptions {
  /** Entries stat'd at once; defaults to GIT_FOLDER_STAT_BATCH. */
  batch?: number;
  /** Folders one round reads at once; defaults to GIT_FOLDER_FOLDER_BATCH. */
  folders?: number;
  /** The stat call; defaults to node's lstat. */
  lstat?: (path: string) => Promise<Stats>;
  /** The listing call; defaults to node's readdir. */
  readdir?: (path: string) => Promise<string[]>;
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
  const listDir = options.readdir ?? readdir;
  const statBatch = Math.max(1, options.batch ?? GIT_FOLDER_STAT_BATCH);
  const folderBatch = Math.max(1, options.folders ?? GIT_FOLDER_FOLDER_BATCH);
  while (queue.length && !partial) {
    // A round of folders: their listings read together and their entries stat'd together, then taken
    // folder by folder in queue order, so the walk counts the entries one at a time did, and their
    // subfolders join the queue in the same order.
    const round: string[] = [];
    while (queue.length && round.length < folderBatch) {
      const d = queue.shift()!;
      if (seen.has(d)) continue;
      seen.add(d);
      round.push(d);
    }
    const listings = await mapLimit(round, folderBatch, (d) => listDir(d).catch(() => null));
    // Only what the cap still allows, one name past it: that name's own count is what makes the
    // reading partial, the same cut one at a time made before stat'ing it.
    let room = cap + 1 - entries;
    const listed: { dir: string; names: string[] }[] = [];
    const paths: string[] = [];
    for (let i = 0; i < round.length; i++) {
      const names = listings[i];
      if (!names) continue;
      const take = names.slice(0, Math.max(0, room));
      listed.push({ dir: round[i]!, names: take });
      for (const name of take) paths.push(join(round[i]!, name));
      room -= take.length;
    }
    const stats = await mapLimit(paths, statBatch, (path) => statEntry(path).catch(() => null));
    let at = 0;
    for (const { dir: d, names } of listed) {
      for (let i = 0; i < names.length; i++, at++) {
        if (++entries > cap) {
          partial = true;
          break;
        }
        const st = stats[at];
        if (!st) continue;
        const p = paths[at]!;
        if (st.isDirectory()) {
          queue.push(p);
          continue;
        }
        bytes += st.size;
        const name = names[i]!;
        if (d === pack && name.endsWith(".pack")) packs++;
        else if (looseDir.test(d)) loose++;
      }
      if (partial) break;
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
