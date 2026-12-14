import { closeSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stateRoot } from "./state-root";
import { sessionFileWritten } from "./list-generation";

/**
 * Shared with the frontend (src/): a non-live session whose file changed within this window
 * may be written by a pi process we can't identify (e.g. a headless/orchestrating pi that is
 * not in the TUI live registry). /ws/chat refuses it unless the client connects with &force=1.
 */
export const RECENT_WRITE_MS = 120_000;

/**
 * The stat each session file was last left in by THIS server — any of its processes, earlier ones
 * included — persisted under the state root as `owned-writes.json` (`{ [path]: {size, mtimeMs, at} }`).
 * A restart used to forget it, so the file the server was writing a second ago read as "changed by
 * a process we can't identify" and opened read-only for 120s.
 *
 * A stat is recorded only where our write is certain: a file POST /api/sessions just created, an
 * entry a held runtime just appended, and — the continuous case — after ForeignWriteGuard has
 * verified that every line past its offset is an entry our own SessionManager knows. It matches
 * only when size AND mtime are both unchanged, so any later append by anyone breaks it. A TUI-live
 * session never gets this far: assertNotLive refuses it first.
 */
const OWNED_FILE = () => join(stateRoot(), "owned-writes.json");
/** Entries kept: the most recent by `at`. A dropped one only means the old 120s guard applies. */
const OWNED_MAX = 500;

type Owned = Record<string, { size: number; mtimeMs: number; at: number }>;

function loadOwned(): Owned {
  try {
    const v = JSON.parse(readFileSync(OWNED_FILE(), "utf8"));
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Owned = {};
    for (const [k, e] of Object.entries(v as Record<string, any>)) {
      if (e && Number.isFinite(e.size) && Number.isFinite(e.mtimeMs)) out[k] = { size: e.size, mtimeMs: e.mtimeMs, at: Number(e.at) || 0 };
    }
    return out;
  } catch {
    return {}; // missing or corrupt: nothing is ours, the plain guard applies
  }
}

/**
 * Put this path's record into `owned`; false when nothing changes. A deletion always applies. A
 * record with an older mtime than the one kept never replaces it: it is a stale reading (a stat a
 * guard verified seconds ago, stamped now), and would later make the newer state read as foreign.
 */
function mergeOwned(owned: Owned, path: string, entry: Owned[string] | null): boolean {
  const prev = owned[path];
  if (!entry) {
    if (!prev) return false;
    delete owned[path];
    return true;
  }
  if (prev && (prev.mtimeMs > entry.mtimeMs || (prev.size === entry.size && prev.mtimeMs === entry.mtimeMs))) return false;
  owned[path] = entry;
  return true;
}

/** Re-read, merge this one path, trim, write atomically (tmp + rename): several servers may share it. */
function saveOwned(path: string, entry: Owned[string] | null): void {
  if (!mergeOwned(loadOwned(), path, entry)) return; // nothing would change: no write
  sessionFileWritten(); // this server wrote the session file: its row may read differently now
  const file = OWNED_FILE();
  let unlock: (() => void) | null = null;
  try {
    mkdirSync(dirname(file), { recursive: true });
    // The server and each of its chat processes record here: the read and the write are one step
    // under the lock, or two at once would each drop the other's record.
    unlock = takeOwnedLock(`${file}.lock`);
    // Read again after the wait, locked or not: records made while it waited are kept (the
    // unlocked write, after the wait gave up, can still race a writer, but no longer drops 2 s of them).
    const merged = loadOwned();
    if (!mergeOwned(merged, path, entry)) return;
    const kept = Object.entries(merged).sort((a, b) => b[1].at - a[1].at).slice(0, OWNED_MAX);
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(Object.fromEntries(kept)));
    renameSync(tmp, file);
  } catch (err) {
    console.error("[write-guard] couldn't record an owned write", err);
  } finally {
    unlock?.();
  }
}

/** How long a writer waits for owned-writes.json's lock, and the age past which a lock is a dead
    writer's (a record takes milliseconds). */
const OWNED_LOCK_WAIT_MS = 2_000;
const OWNED_LOCK_STALE_MS = 10_000;
const pause = new Int32Array(new SharedArrayBuffer(4));

let takeOwnedLock: (lock: string) => (() => void) | null = (lock) => lockOwned(lock);
/** Tests: stand in for taking owned-writes.json's lock (null = the wait gave up), or restore it. */
export function setOwnedLockForTest(take: ((lock: string) => (() => void) | null) | null): void {
  takeOwnedLock = take ?? ((lock) => lockOwned(lock));
}

/** Take owned-writes.json's lock (O_EXCL), waiting up to 2 s; its release, or null when it stayed
    held (the record is then written unlocked, as before the lock existed). Any small state file the
    server and its chat processes all rewrite takes its lock the same way (session-limits.json). */
export function lockOwned(lock: string): (() => void) | null {
  const until = Date.now() + OWNED_LOCK_WAIT_MS;
  for (;;) {
    try {
      closeSync(openSync(lock, "wx", 0o600));
      return () => rmSync(lock, { force: true });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") return null;
    }
    try {
      if (Date.now() - statSync(lock).mtimeMs > OWNED_LOCK_STALE_MS) {
        rmSync(lock, { force: true });
        continue;
      }
    } catch {
      continue; // released meanwhile
    }
    if (Date.now() >= until) return null;
    Atomics.wait(pause, 0, 0, 5);
  }
}

/** Record a stat ForeignWriteGuard verified (`verified()`): exactly what was checked, never a later stat. */
export function markOwnedStat(path: string, stat: { size: number; mtimeMs: number }): void {
  saveOwned(path, { size: stat.size, mtimeMs: stat.mtimeMs, at: Date.now() });
}

/** Record the file's current stat as ours. Call only right after a write that is certainly ours. */
export function markOwned(path: string): void {
  try {
    const st = statSync(path);
    saveOwned(path, { size: st.size, mtimeMs: st.mtimeMs, at: Date.now() });
  } catch {
    saveOwned(path, null);
  }
}

/** Record the file's current stat as ours in place of any older record: a file this server has just put back whole
    (an unpacked compressed chat, its time restored, which may read a hair older than the record of the original). */
export function markOwnedAfresh(path: string): void {
  saveOwned(path, null);
  markOwned(path);
}

/**
 * Returns seconds since the last modification if the file was changed recently by someone
 * other than this server, else null.
 */
export function recentForeignWriteAgeSec(path: string): number | null {
  const st = statSync(path);
  const own = loadOwned()[path];
  if (own && own.size === st.size && own.mtimeMs === st.mtimeMs) return null;
  const age = Date.now() - st.mtimeMs;
  return age < RECENT_WRITE_MS ? Math.max(0, Math.round(age / 1000)) : null;
}

/** For the server log beside a "recently modified" refusal: this server's record of the file and
    the file's stat now (sizes and times only), so a wrong refusal can be told from a right one. */
export function ownedWriteReading(path: string): string {
  const own = loadOwned()[path];
  let now: string;
  try {
    const st = statSync(path);
    now = JSON.stringify({ size: st.size, mtimeMs: st.mtimeMs });
  } catch (err) {
    now = `unreadable (${(err as NodeJS.ErrnoException).code ?? "error"})`;
  }
  return `recorded ${own ? JSON.stringify(own) : "none"}; file now ${now}; checked at ${Date.now()}`;
}

/**
 * Detects writes to a session file that did not come from our runtime: every complete line
 * appended after `offset` must be an entry whose id our SessionManager already knows
 * (SessionManager adds entries to its index before appending them to disk).
 */
export class ForeignWriteGuard {
  private offset: number;
  private mtimeMs: number;

  constructor(
    private readonly path: string,
    private readonly isKnownId: (id: string) => boolean,
  ) {
    const st = statSync(path);
    this.offset = st.size;
    this.mtimeMs = st.mtimeMs;
  }

  /**
   * The file state every byte of which is either what we opened or a line our own SessionManager
   * wrote, as of the last check(); null while a line is still mid-write. This is the only stat a
   * runtime records as its own (markOwnedStat).
   */
  verified(): { size: number; mtimeMs: number } | null {
    return this.pending ? null : { size: this.offset, mtimeMs: this.mtimeMs };
  }

  /** A partial trailing line was seen at the last check: the file is not fully verified. */
  private pending = false;

  /** Returns a reason string if a foreign write is detected, else null. */
  check(): string | null {
    const { size, mtimeMs } = statSync(this.path);
    if (size < this.offset) return "session file shrank (rewritten by another process)";
    // Our runtime only ever appends (SessionManager rewrites in place only when opening), so a
    // changed mtime without growth means someone else modified the file in place.
    if (size === this.offset) {
      this.pending = false;
      return mtimeMs !== this.mtimeMs ? "session file modified in place by another process" : null;
    }
    const fd = openSync(this.path, "r");
    let data: Buffer;
    try {
      const buf = Buffer.alloc(size - this.offset);
      const n = readSync(fd, buf, 0, buf.length, this.offset);
      data = buf.subarray(0, n);
    } finally {
      closeSync(fd);
    }
    const nl = data.lastIndexOf(0x0a);
    if (nl < 0) {
      this.pending = true;
      return null; // a line is mid-write; judge it once complete
    }
    for (const line of data.subarray(0, nl + 1).toString("utf8").split("\n")) {
      if (!line.trim()) continue;
      let id: unknown;
      try {
        id = JSON.parse(line)?.id;
      } catch {
        return "unparseable line appended by another process";
      }
      if (typeof id !== "string" || !this.isKnownId(id)) return "entries appended by another process";
    }
    this.offset += nl + 1;
    this.mtimeMs = mtimeMs;
    this.pending = this.offset < size; // bytes past the last newline are still being written
    return null;
  }
}
