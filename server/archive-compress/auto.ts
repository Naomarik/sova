/**
 * What an archived chat gets, and the background pass that makes sure it got it
 * (§app.session-list/archive-compression "At the Archive click", "On its own").
 *
 * Archiving a chat indexes it for search (server/search-index), then compresses it; that happens at the click
 * itself (sessions-index archiveSession). Whatever could not be done there (the chat still had a helper running,
 * the index or the compressed copy failed) is done by this pass, a few minutes later: every few minutes, while the
 * server runs, it takes any archived chat that has no current index or that should be compressed and isn't yet,
 * a few at a time with a pause, newest first. The pass is also the one-time catch-up after the update: its first
 * runs index every chat archived before, compressed or not, and compress the archived chats not compressed yet.
 *
 * Pure rules and the pass's loop only: the work itself (indexing, Clean Up's compress) is handed in.
 */
import type { SessionSummary } from "../../shared/protocol";
import { hiddenFromProfiles } from "../session-guards";

/** The age past which a Moved row is compressed (it keeps its old rule). */
export const AUTO_AGE_DAYS = 60;
/** How often the pass runs: minutes, so a chat the Archive click couldn't compress is compressed soon after. */
export const PASS_MS = 5 * 60_000;
/** The first pass, after the server has settled. */
export const FIRST_PASS_MS = 2 * 60_000;
/** Chats per step, and the pause between steps, so a pass never holds the server (and the catch-up's memory stays
    one chat's worth at a time). */
export const STEP = 3;
export const STEP_PAUSE_MS = 2_000;
/** How often a pass also looks for indexes whose chat is gone (deleted some way that didn't drop its index). */
export const ORPHAN_SWEEP_MS = 3_600_000;
/** A chat that failed is tried again after PASS_MS, then twice as long each time, at most this long. */
export const MAX_BACKOFF_MS = 6 * 3_600_000;

/** Archive compresses (and the pass compresses what it couldn't): on in every server. Tests only turn it off
    (`compressAtArchiveForTests`), for a file about an archived chat that stays a plain file. */
let compressing = true;
export function compressAtArchiveForTests(on: boolean): void {
  compressing = on;
}

type Row = Pick<SessionSummary, "path" | "id" | "lastActiveAt" | "archived" | "origin" | "live" | "busy" | "compressed" | "moved"> &
  Parameters<typeof hiddenFromProfiles>[0];

/** Gets a search index: a chat archived by an archiver (Archive, the merge queue's retire, a discard…), compressed or
    not, never one open in a terminal. Never a chat in the Archive only because a terminal started it, a helper's own
    conversation (it goes with its chat), an Overseer's, an organization's, a baton's or a merge queue chat. */
export const indexable = (r: Row): boolean => r.archived && !r.live && !hiddenFromProfiles(r as SessionSummary);

const ageOver = (r: Row, days: number, now: number): boolean => {
  const at = Date.parse(r.lastActiveAt);
  return Number.isFinite(at) && at < now - days * 86_400_000;
};

/** Should be compressed (and isn't yet): an indexable chat, not mid-turn; a Moved row only past AUTO_AGE_DAYS, as
    before. */
export function compressible(r: Row, now = Date.now()): boolean {
  if (!compressing || !indexable(r) || r.compressed || r.busy) return false;
  return !r.moved || ageOver(r, AUTO_AGE_DAYS, now);
}

export type IndexState = "fresh" | "stale" | "absent";

/** What the pass does for one chat: index a compressed chat (read once from its compressed file), compress one
    (Clean Up's compress indexes it first), or index one that stays as it is. */
export type Work = { path: string; id: string; work: "index-compressed" | "compress" | "index"; marked?: true };

/** The pass's work over the rows, newest first: what lacks a current index or should be compressed. */
export function passWork(rows: Iterable<Row>, stateOf: (id: string, path: string) => IndexState, now = Date.now()): Work[] {
  // One chat whose state can't be read (its file unreadable, a folder in the way) is work like a stale one: its own
  // item then fails, is named once and waits, and the rest of the pass goes on.
  const state = (id: string, path: string): IndexState => {
    try {
      return stateOf(id, path);
    } catch {
      return "stale";
    }
  };
  const out: (Work & { at: number })[] = [];
  for (const r of rows) {
    if (!indexable(r)) continue;
    const at = Date.parse(r.lastActiveAt);
    const base = { path: r.path, id: r.id, at: Number.isFinite(at) ? at : 0, ...(r.archived && !r.compressed ? { marked: true as const } : {}) };
    if (r.compressed) {
      if (state(r.id, r.path) !== "fresh") out.push({ ...base, work: "index-compressed" });
    } else if (compressible(r, now)) out.push({ ...base, work: "compress" });
    else if (!r.busy && state(r.id, r.path) !== "fresh") out.push({ ...base, work: "index" });
  }
  return out.sort((a, b) => b.at - a.at).map(({ at: _at, ...w }) => w);
}

export interface ArchivePassOptions {
  rows: () => Iterable<Row> | Promise<Iterable<Row>>;
  state: (id: string, path: string) => IndexState;
  /** Clean Up's compress of these paths (indexing each first); answers the ids it compressed. */
  compress: (paths: string[]) => Promise<{ compressedIds: string[] }>;
  /** Indexes a chat as it is (plain file), or a compressed one (read once from its compressed file, checked). */
  index: (id: string, path: string) => Promise<unknown>;
  indexCompressed: (id: string) => Promise<unknown>;
  /** Whether a chat you archived still is, asked just before its turn in the pass: one unarchived meanwhile is left
      alone (no index made for an active chat). Absent: never asked. */
  stillArchived?: (id: string) => boolean;
  /** Indexes whose chat is gone, and how one goes: swept at most every ORPHAN_SWEEP_MS, so no deleted chat's words
      linger on disk. */
  orphans?: () => string[];
  drop?: (id: string) => void;
  passMs?: number;
  firstMs?: number;
  pauseMs?: number;
  now?: () => number;
  log?: (line: string) => void;
}

export interface ArchivePass {
  stop: () => void;
  /** Runs one pass now (or answers the one running): how many chats it indexed or compressed. */
  pass: () => Promise<number>;
  /** What the last pass saw left to do when it started, and what is left of it (progress of the catch-up). */
  progress: () => { total: number; left: number; running: boolean };
}

/** Starts the passes. One pass at a time; a pass goes through all its work, a few chats per step. */
export function startArchivePass(opts: ArchivePassOptions): ArchivePass {
  let stopped = false;
  let running: Promise<number> | null = null;
  const now = opts.now ?? Date.now;
  const log = opts.log ?? console.log;
  const pauseMs = opts.pauseMs ?? STEP_PAUSE_MS;
  const passMs = opts.passMs ?? PASS_MS;
  /** Chats that failed: tried again only after their wait (doubling, capped). */
  const failed = new Map<string, { n: number; next: number }>();
  let progress = { total: 0, left: 0 };
  let sweptAt = -Infinity;
  const heldSaid = new Set<string>();
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref?.());
  const failedOnce = (id: string, why: string): void => {
    const f = failed.get(id);
    const n = (f?.n ?? 0) + 1;
    failed.set(id, { n, next: now() + Math.min(passMs * 2 ** (n - 1), MAX_BACKOFF_MS) });
    if (n === 1) log(`[archive] ${id}: ${why}; tried again later`);
  };
  const pass = (): Promise<number> => {
    if (running) return running;
    running = (async () => {
      let done = 0;
      let busy = 0;
      try {
        const work = passWork(await opts.rows(), opts.state, now()).filter((w) => (failed.get(w.id)?.next ?? 0) <= now());
        progress = { total: work.length, left: work.length };
        if (work.length > 20) log(`[archive] ${work.length} archived chats to index or compress, ${STEP} at a time`);
        for (let i = 0; i < work.length && !stopped; i += STEP) {
          const step = work.slice(i, i + STEP).filter((w) => !w.marked || !opts.stillArchived || opts.stillArchived(w.id));
          const compress = step.filter((w) => w.work === "compress");
          if (compress.length) {
            const r = await opts.compress(compress.map((w) => w.path)).catch((err: unknown) => {
              log(`[archive] compressing stopped: ${err instanceof Error ? err.message : String(err)}`);
              return { compressedIds: [] as string[] };
            });
            const got = new Set(r.compressedIds);
            for (const w of compress) {
              if (got.has(w.id)) {
                done++;
                failed.delete(w.id);
              } else {
                busy++;
                // Named once: a chat whose helper or job holds it for long is tried at every pass, quietly.
                if (!heldSaid.has(w.id)) {
                  heldSaid.add(w.id);
                  log(`[archive] ${w.id}: not compressed yet (busy, just written or failed); tried again at each pass`);
                }
              }
            }
          }
          for (const w of step) {
            if (w.work === "compress") continue;
            try {
              await (w.work === "index-compressed" ? opts.indexCompressed(w.id) : opts.index(w.id, w.path));
              done++;
              failed.delete(w.id);
              heldSaid.delete(w.id);
            } catch (err) {
              failedOnce(w.id, `couldn't be indexed (${err instanceof Error ? err.message : String(err)})`);
            }
          }
          progress = { total: work.length, left: Math.max(0, work.length - i - step.length) };
          if (work.length > 20 && (i / STEP) % 20 === 19) log(`[archive] indexed or compressed ${done} of ${work.length}`);
          if (i + STEP < work.length) await sleep(pauseMs);
        }
        if (done > 0) log(`[archive] indexed or compressed ${done} archived chats${busy ? `; ${busy} still busy, tried again at the next pass` : ""}`);
        if (!stopped && opts.orphans && opts.drop && now() - sweptAt >= ORPHAN_SWEEP_MS) {
          sweptAt = now();
          const gone = opts.orphans();
          for (const id of gone) opts.drop(id);
          if (gone.length) log(`[archive] removed ${gone.length} search indexes whose chat is gone`);
        }
      } catch (err) {
        log(`[archive] the archive pass stopped: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        progress = { ...progress, left: stopped ? progress.left : 0 };
        running = null;
      }
      return done;
    })();
    return running;
  };
  const first = setTimeout(() => void pass(), opts.firstMs ?? FIRST_PASS_MS);
  first.unref?.();
  const every = setInterval(() => void pass(), passMs);
  every.unref?.();
  return {
    pass,
    progress: () => ({ ...progress, running: running !== null }),
    stop: () => {
      stopped = true;
      clearTimeout(first);
      clearInterval(every);
    },
  };
}
