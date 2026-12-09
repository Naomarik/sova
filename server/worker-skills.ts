/**
 * What each worker loaded, read from that worker's own transcript.
 *
 * The subagents extension records nothing about skills — not in the live registry, the snapshots,
 * nor the completion reports (`pi-config/extensions/sessions/public/SCHEMA.md`) — so a worker's own
 * transcript is the only source. Two backends, two ways to find it:
 *
 *  - a pi worker has a session file of its own (`WorkerInfo.sessionFile`, published by the live
 *    registry) with the same JSONL shape as any pi session;
 *  - a Claude Code worker has only a session id (`WorkerInfo.sessionId`), which
 *    `server/claude-transcript.ts` resolves inside `~/.claude/projects`.
 *
 * Cost matters: `SessionInsight` is polled every 3 seconds while the pane is open, and a worker's
 * transcript is megabytes. So a file is folded once and then, while it grows, only the bytes appended
 * since the last look are parsed and folded into what was kept (server/appended-file.ts); a file that
 * shrank, was replaced or lost its checksums is read whole again. The fold keeps per entry only what
 * `collectSkills` reads — the same reduction as sessionFacts' factDigest — so a settled worker's file
 * costs no parse at all.
 *
 * Read-only throughout: nothing here writes to a session, and the SDK's `SessionManager.open` is
 * never used (it rewrites files; see agents/server/harness/overview.md).
 */

import { stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import type { SessionSkills, WorkerInfo } from "../shared/protocol";
import { AppendedFile } from "./appended-file";
import { resolveClaudeSession } from "./claude-transcript";
import { headerOf, toHEntry } from "./harness/pi/reader";
import { PARSE_SLICE_MS, parseJsonl } from "./jsonl";
import { claudeSkillLines, collectSkills, compactSkillLine, hasSkills, skillLinesOf, type SkillLine } from "./skills";

/** Folded files kept, least recently used dropped first. A fold is a fraction of its file, so this holds
    several big sessions' worth of workers at once; and a call never drops a file it touched itself, so a
    session with more workers than this still parses each unchanged file once, not on every poll. */
const CACHE_MAX = 1024;
/** A bound on the entries kept across all files (a fold keeps one item per transcript entry): past it the
    least recently used files go, as transcript-rows bounds its cache by weight. */
const ITEMS_MAX = 250_000;
/** Tests: a small cap, to see the least recently used file go. */
let itemsMax = ITEMS_MAX;
export function itemsMaxForTests(n: number): void {
  itemsMax = n;
}
/** Tests: the entries the cache holds now (the bound's own count). */
export const workerSkillsKeptItems = (): number => keptItems;
/** Tests: empty the cache, so a count is the test's own files. */
export function clearWorkerSkillsCacheForTests(): void {
  cache.clear();
  keptItems = 0;
}

/** One entry's place on a pi branch, and the reduced line collectSkills reads for it (null for the
    entries skills don't read). A Claude Code file has no branch: only the lines are kept. */
interface FoldItem {
  id: string | null;
  parentId: string | null;
  line: SkillLine | null;
}

/** What one file's fold keeps between polls. */
interface Cached {
  file: AppendedFile;
  /** Every entry in file order: a pi branch is picked over these again after every append, as branchOf
      picks it over the whole file. */
  items: FoldItem[];
  /** A session header was seen: a pi session file, read on its active branch. Without one a Claude Code
      transcript, whose every line counts. */
  pi: boolean;
  /** The last cwd a Claude Code line carried: a later line without one resolves against it. */
  cwd?: string;
  /** What the kept fold gives, until the next append. */
  skills: SessionSkills;
  /** The stat this fold was last read against: size, mtime and inode unchanged means there is nothing to
      read, so a settled worker's poll costs a stat and nothing else. */
  stamp: { dev: number; ino: number; size: number; mtimeMs: number };
  /** The entries this fold had when the cache last counted them (a read appends to `items` in place). */
  counted: number;
}

const EMPTY_SKILLS: SessionSkills = { offered: [], used: [] };

/** Insertion order is use order: a hit moves its file to the end, so the first key is the least recent. */
const cache = new Map<string, Cached>();
/** Entries held across the cache: kept in step with it by remember/forget. */
let keptItems = 0;
const sameStat = (a: Cached["stamp"], b: Cached["stamp"]): boolean => a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs;
function remember(file: string, fold: Cached): void {
  const old = cache.get(file);
  // `fold` is the cached object itself after the first read, and a read appends to its items in place:
  // count the difference from what was counted before, never the whole array twice.
  if (old) keptItems -= old.counted;
  cache.delete(file);
  cache.set(file, fold);
  fold.counted = fold.items.length;
  keptItems += fold.counted;
}
function forget(file: string): void {
  const old = cache.get(file);
  if (old) keptItems -= old.counted;
  cache.delete(file);
}
/** Files parsed since the server started: tests read it to see a poll parse no unchanged file. */
let parses = 0;
export const workerSkillsParses = (): number => parses;

/** Where a worker's transcript lives, or null when we cannot tell. Injectable for tests. */
export type WorkerFile = (worker: WorkerInfo) => string | null;

const defaultWorkerFile: WorkerFile = (w) => {
  if (w.sessionFile && isAbsolute(w.sessionFile)) return w.sessionFile;
  if (w.sessionId) return resolveClaudeSession(w.sessionId);
  return null;
};

/** Nested agents' lines live in the parent's file too. They are their own agent's work, not this
    worker's, and attributing them here would credit a load to the wrong agent. Claude Code files only:
    a pi file's branch walk already leaves a nested agent's custom records out of the skill lines. */
const isNested = (entry: unknown): boolean => !!entry && typeof entry === "object" && (entry as { isSidechain?: unknown }).isSidechain === true;

/** One entry, reduced to what collectSkills reads. A pi entry keeps its branch place; a Claude Code
    entry keeps no place (no branch links) and the cwd of the line, as claudeSkillLines reads it. */
function itemOf(pi: boolean, raw: unknown, cwd: { cwd?: string }): FoldItem | null {
  if (pi) {
    const h = toHEntry(raw);
    if (!h) return null;
    const line = skillLinesOf([h])[0];
    return { id: h.id, parentId: h.parentId, line: line ? compactSkillLine(line) : null };
  }
  if (isNested(raw)) return null;
  const line = claudeSkillLines([raw])[0];
  if (!line) return null;
  if (line.cwd) cwd.cwd = line.cwd;
  // A line without its own cwd resolves against the one before it, as collectSkills replays it.
  const effective = line.cwd ?? cwd.cwd;
  const skill = compactSkillLine(effective ? { ...line, cwd: effective } : line);
  return skill ? { id: null, parentId: null, line: skill } : null;
}

/** Fold one complete line into the kept fold. A header line says the file is a pi session. */
function addLine(fold: Cached, line: string): void {
  for (const raw of parseJsonl(line)) {
    if (headerOf(raw)) {
      fold.pi = true;
      continue;
    }
    const item = itemOf(fold.pi, raw, fold);
    if (item) fold.items.push(item);
  }
}

/** branchOf's rule (server/harness/pi/reader.ts) over folded items: the leaf's parent chain, root first;
    entries without ids keep the file's order. */
function activeItems(items: readonly FoldItem[]): readonly FoldItem[] {
  if (items.length === 0) return items;
  if (items.some((it) => it.id === null)) return items;
  const byId = new Map<string, FoldItem>();
  for (const it of items) byId.set(it.id!, it);
  const path: FoldItem[] = [];
  const seen = new Set<string>();
  let cur: FoldItem | undefined = items[items.length - 1];
  while (cur && !seen.has(cur.id!)) {
    seen.add(cur.id!);
    path.push(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return path.reverse();
}

/** What the kept fold says, with an unterminated last line applied for this answer only. */
function skillsOfFold(fold: Cached, tail: string): SessionSkills {
  const extra: FoldItem[] = [];
  if (tail.trim()) {
    const cwd = { cwd: fold.cwd };
    for (const raw of parseJsonl(tail)) {
      if (headerOf(raw)) continue;
      const item = itemOf(fold.pi, raw, cwd);
      if (item) extra.push(item);
    }
  }
  const items = extra.length > 0 ? [...fold.items, ...extra] : fold.items;
  const kept = fold.pi ? activeItems(items) : items;
  const lines: SkillLine[] = [];
  for (const it of kept) if (it.line) lines.push(it.line);
  return collectSkills(lines);
}

/**
 * One file's skills. Returns null when the file is missing or unreadable: a worker we cannot read
 * is a worker we say nothing about, never an error the whole pane inherits.
 */
async function skillsOfFile(file: string): Promise<SessionSkills | null> {
  let st;
  try {
    st = await stat(file);
    if (!st.isFile()) return null;
  } catch {
    return null;
  }
  const hit = cache.get(file);
  // Nothing about the file moved: answer what the last read made, without opening it.
  if (hit && sameStat(hit.stamp, st)) {
    remember(file, hit);
    return hit.skills;
  }
  const fold: Cached = hit ?? {
    file: new AppendedFile(),
    items: [],
    pi: false,
    skills: EMPTY_SKILLS,
    stamp: { dev: st.dev, ino: st.ino, size: st.size, mtimeMs: st.mtimeMs },
    counted: 0,
  };
  let read;
  try {
    read = await fold.file.read(file, (line) => addLine(fold, line), {
      sliceMs: PARSE_SLICE_MS,
      onReset: () => {
        fold.items = [];
        fold.pi = false;
        fold.cwd = undefined;
        fold.skills = EMPTY_SKILLS;
      },
    });
  } catch {
    // Keep nothing from a failed read: the next one starts over.
    forget(file);
    return null;
  }
  if (read.lines > 0 || read.tail !== "") {
    parses++;
    fold.skills = skillsOfFold(fold, read.tail);
  }
  fold.stamp = { dev: st.dev, ino: st.ino, size: st.size, mtimeMs: st.mtimeMs };
  remember(file, fold);
  return fold.skills;
}

/** Drop the least recently used files past the cap (files or entries), but never one of the `keep` newest
    (this call's own). */
function trim(keep: number): void {
  const cap = Math.max(CACHE_MAX, keep);
  let evictable = cache.size - Math.min(keep, cache.size);
  for (const [file, fold] of cache) {
    if ((cache.size <= cap && keptItems <= itemsMax) || evictable <= 0) break;
    forget(file);
    evictable--;
  }
}

/**
 * Skills per worker id, for the live workers given. Undefined when nobody loaded anything — the
 * insight omits the field rather than shipping a map of empties.
 */
export async function workerSkills(workers: readonly WorkerInfo[], file: WorkerFile = defaultWorkerFile): Promise<Record<string, SessionSkills> | undefined> {
  const found: Record<string, SessionSkills> = {};
  let touched = 0;
  for (const w of workers) {
    const path = file(w);
    if (!path) continue;
    touched++;
    const skills = await skillsOfFile(path);
    if (skills && hasSkills(skills)) found[w.id] = skills;
  }
  trim(touched);
  return Object.keys(found).length > 0 ? found : undefined;
}

/** Drop one file's cached parse: exported for tests, and after a worker's transcript is rewritten. */
export function forgetWorkerSkills(file: string): void {
  forget(file);
}
