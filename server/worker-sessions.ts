import { open, stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { type RawLiveRecord, readLiveRecords } from "./live";
import { mapLimit } from "./map-limit";
import { canonicalPath, sessionPathShape } from "./paths";
import { considerLine, type ScanEntry } from "./worker-marks";

export { COMPLETION_TYPE, completionHeaderName, completionHeaderRef, entryFacts, type ScanEntry, WORKER_SESSION_MARKER } from "./worker-marks";

/**
 * Which session files are a subagent's / team member's OWN session, so the sidebar can keep them
 * out of the list (`SessionSummary.workerSession`). Three independent inputs, unioned:
 *
 * 1. self: the worker's own file carries the spawn marker — a `custom` entry of type
 *    WORKER_SESSION_MARKER, appended by pi-config's subagents `worker-mark.ts` in every pi child.
 * 2. durable refs: another session's file names it — the HEADER BLOCK of `custom_message` entries
 *    of type COMPLETION_TYPE (completionHeaderRef).
 * 3. live refs: `presence.workers[].sessionFile` (else `.sessionId`) of every live record,
 *    this server's own included — Sova-hosted sessions spawn workers too.
 *
 * A ref is an absolute .jsonl path or a bare pi session id; it counts only when it resolves to a
 * session file in the listing the caller passed in. Nothing else is guessed or stat'ed.
 *
 * Session files are append-only, so each one is scanned incrementally: only the bytes past the
 * last complete line already parsed. Read-only: files are opened "r" and never written.
 */

const CHUNK = 16 * 1024;
/** How many files a refresh scans at once (the session listing's own limit). */
export const SCAN_LIMIT = 24;
const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/** Live worker refs: `presence.workers[].sessionFile`, falling back to `sessionId` only when no
 *  file is given. Paths are canonicalized only after they pass the sessions-dir shape check. */
export function liveWorkerRefs(records: RawLiveRecord[]): string[] {
  const out: string[] = [];
  for (const r of records) {
    const workers = r.rec?.presence?.workers;
    if (!Array.isArray(workers)) continue;
    for (const w of workers) {
      if (!w || typeof w !== "object") continue;
      if (nonEmpty(w.sessionFile)) {
        const shaped = isAbsolute(w.sessionFile) ? sessionPathShape(w.sessionFile) : null;
        if (shaped) out.push(canonicalPath(shaped));
      } else if (nonEmpty(w.sessionId)) out.push(w.sessionId.trim());
    }
  }
  return out;
}

/** A ref → a listed session path, or null. Paths must be absolute and in `listed` (so a deleted
 *  file or one outside the sessions dir resolves to nothing); ids must be in `byId`. */
function resolveRef(ref: string, listed: Set<string>, byId: Map<string, string>): string | null {
  if (ref.includes("/")) {
    const p = isAbsolute(ref) ? sessionPathShape(ref) : null;
    return p && listed.has(p) ? p : null;
  }
  return byId.get(ref) ?? null;
}

export interface WorkerSessionOptions {
  /** Session id of a session file (sessions-index's idOf; injected to avoid an import cycle). */
  idOf: (path: string) => string;
  /** Live records to read worker refs from; default: every live file, this server's own too. */
  live?: () => RawLiveRecord[];
}

export interface WorkerParents {
  /**
   * The session that runs worker `path`: a live record that lists it among its workers (that record's own session),
   * else a session file whose completion message names it. Null when none is known.
   */
  parentOf(path: string): string | null;
  /**
   * Who runs worker `path` and the worker's name there: the parentOf rule, with the name from that live record's
   * `presence.workers[].name` or that file's completion heading. Null when no parent is known.
   */
  workerOf(path: string): { parent: string; name?: string } | null;
}

const NO_PARENTS: WorkerParents = { parentOf: () => null, workerOf: () => null };
const pairKey = (parent: string, worker: string) => `${parent}\0${worker}`;

const sameNames = (a: ScanEntry["names"], b: ScanEntry["names"]): boolean => {
  const x = Object.entries(a ?? {});
  return x.length === Object.keys(b ?? {}).length && x.every(([ref, name]) => b?.[ref] === name);
};

/** Live records by session file, then pid: the folder's own order is no fact about them. */
const byOwner = (a: RawLiveRecord, b: RawLiveRecord): number => (a.sessionFile ?? "").localeCompare(b.sessionFile ?? "") || a.pid - b.pid;

/** What `parents` reads of the live records, and nothing else: their previews and clocks move all the time. */
function liveWorkersKey(live: readonly RawLiveRecord[]): string {
  return JSON.stringify(
    live.map((r) => {
      const workers = r.rec?.presence?.workers;
      return [r.sessionFile, Array.isArray(workers) ? workers.map((w) => (w && typeof w === "object" ? [w.sessionFile, w.sessionId, (w as { name?: unknown }).name] : null)) : null];
    }),
  );
}

export class WorkerSessions {
  readonly entries = new Map<string, ScanEntry>();
  /** Total bytes read from disk, for tests and measurement. */
  bytesRead = 0;
  private readonly idOf: (path: string) => string;
  private readonly live: () => RawLiveRecord[];
  private readonly inflight = new Map<string, Promise<ScanEntry | null>>();
  /** Bumped whenever an entry is set or dropped: `flagged` reuses its last answer while this,
      the listed paths and the live refs are what they were; `parents` while this and the live
      workers are. */
  private version = 0;
  private memo: { key: string; out: Set<string> } | null = null;
  private parentsMemo: { key: string; out: WorkerParents } | null = null;
  /** How many times `parents` was asked, cached or not: one per listing, however many rows. For tests and measurement. */
  parentReadings = 0;

  constructor(opts: WorkerSessionOptions) {
    this.idOf = opts.idOf;
    this.live = opts.live ?? (() => readLiveRecords({ includeOwn: true }));
  }

  /** Bring one file's entry up to date (one scan per path at a time). Null when it's gone. */
  scan(path: string): Promise<ScanEntry | null> {
    const running = this.inflight.get(path);
    if (running) return running;
    const p = this.scanNow(path).finally(() => this.inflight.delete(path));
    this.inflight.set(path, p);
    return p;
  }

  private async scanNow(path: string): Promise<ScanEntry | null> {
    let size: number;
    try {
      size = (await stat(path)).size;
    } catch {
      if (this.entries.delete(path)) this.version++;
      return null;
    }
    let entry = this.entries.get(path);
    if (entry && size === entry.size) return entry;
    // Shrunk: rewritten or migrated, so everything parsed before may be gone. Start over.
    if (!entry || size < entry.size || size < entry.scanned) entry = { scanned: 0, size: 0, self: false, refs: [] };
    const next: ScanEntry = { ...entry, refs: [...entry.refs], ...(entry.names ? { names: { ...entry.names } } : {}) };
    try {
      await this.readFrom(path, next, size);
    } catch {
      return this.entries.get(path) ?? null; // unreadable right now: keep what we had
    }
    next.size = size;
    this.store(path, next);
    return next;
  }

  private store(path: string, next: ScanEntry): void {
    const before = this.entries.get(path);
    this.entries.set(path, next);
    // Only what `flagged` and `parents` read (whether the file is listed, its self mark, its refs, their
    // names) moves the version: a file that only grew by lines with no worker facts leaves the answer as it was.
    if (!before || before.self !== next.self || before.refs.length !== next.refs.length || before.refs.some((r, i) => r !== next.refs[i]) || !sameNames(before.names, next.names)) this.version++;
  }

  /**
   * Take a file's entry read elsewhere (the list's one pass over the file, server/session-scan.ts, or a
   * saved copy), as a scan of it would have set it. `from`: the entry that read started from (null: none);
   * if another scan set a different one meanwhile, that one stands and this is dropped.
   */
  /** The worker-session paths among `files` from the entries held now: no file is read, nothing is dropped
      (the saved copy's rows, sessions-index savedListing). */
  flaggedAmong(files: readonly string[]): Set<string> {
    return this.flagged(new Set(files));
  }

  adopt(path: string, next: ScanEntry, from: ScanEntry | null): void {
    if ((this.entries.get(path) ?? null) !== from || this.inflight.has(path)) return;
    this.store(path, next);
  }

  /** Parse the complete lines in [entry.scanned, size) and advance `scanned` past the last one. */
  private async readFrom(path: string, entry: ScanEntry, size: number): Promise<void> {
    const fh = await open(path, "r");
    try {
      const buf = Buffer.allocUnsafe(CHUNK);
      const seen = new Set(entry.refs);
      let pending: Buffer[] = [];
      let pendingLen = 0;
      let pos = entry.scanned;
      while (pos < size) {
        const { bytesRead } = await fh.read(buf, 0, Math.min(CHUNK, size - pos), pos);
        if (bytesRead === 0) break;
        this.bytesRead += bytesRead;
        pos += bytesRead;
        const chunk = buf.subarray(0, bytesRead);
        let start = 0;
        for (let nl = chunk.indexOf(0x0a, start); nl !== -1; nl = chunk.indexOf(0x0a, start)) {
          const piece = chunk.subarray(start, nl);
          const line = pendingLen ? Buffer.concat([...pending, piece]) : piece;
          pending = [];
          pendingLen = 0;
          considerLine(line, entry, seen);
          start = nl + 1;
        }
        if (start < bytesRead) {
          pending.push(Buffer.from(chunk.subarray(start))); // copy: buf is reused
          pendingLen += bytesRead - start;
        }
      }
      // A trailing partial line (a writer mid-append) is left for the next scan.
      entry.scanned = pos - pendingLen;
      entry.refs = [...seen];
    } finally {
      await fh.close();
    }
  }

  /**
   * The worker-session paths among `files` (the caller's current listing): scan every file,
   * drop entries for files no longer listed, then union self-marked files with the resolved
   * durable and live refs. Recomputed on every call; nothing is baked in.
   */
  async refresh(files: string[], changed?: ReadonlySet<string>): Promise<Set<string>> {
    const listed = new Set(files);
    for (const k of this.entries.keys())
      if (!listed.has(k)) {
        this.entries.delete(k);
        this.version++;
      }
    // With `changed`, a file already scanned and not named in it is unchanged: no stat. At most
    // SCAN_LIMIT scans at once, started in the files' order (a cold refresh reads every file whole).
    const due = changed ? files.filter((f) => changed.has(f) || !this.entries.has(f)) : files;
    await mapLimit(due, SCAN_LIMIT, (f) => this.scan(f));
    return this.flagged(listed);
  }

  /**
   * Who runs each worker, read once from what the last refresh scanned and the live records: no file
   * is read here. Take one per pass and ask it for every row: reading the live records and resolving
   * every ref per row is quadratic in the sessions, and that loop blocks the server. The answer is reused
   * while the scans and the live workers are what they were, so a single worker's summary costs no pass
   * of its own. It never throws: a pass that fails knows no parent, and isn't kept.
   */
  parents(): WorkerParents {
    this.parentReadings++;
    try {
      let live: RawLiveRecord[] = [];
      try {
        live = this.live();
      } catch {
        // unreadable live dir: the files' own records still stand
      }
      // Keyed in a fixed order: a heartbeat's rename reorders the folder's listing, and the same records in another
      // order keep the answer (a new one here builds every row of the list again).
      const key = `${this.version}\0${liveWorkersKey([...live].sort(byOwner))}`;
      if (this.parentsMemo?.key === key) return this.parentsMemo.out;
      const out = this.readParents(live);
      this.parentsMemo = { key, out };
      return out;
    } catch {
      return NO_PARENTS;
    }
  }

  private readParents(live: readonly RawLiveRecord[]): WorkerParents {
    const listed = new Set(this.entries.keys());
    const byId = new Map([...listed].map((p) => [this.idOf(p), p] as const));
    // Resolving a ref costs a roots lookup, and the same ref turns up again as a file's name for it.
    const resolved = new Map<string, string | null>();
    const resolveOnce = (ref: string) => {
      let worker = resolved.get(ref);
      if (worker === undefined) resolved.set(ref, (worker = resolveRef(ref, listed, byId)));
      return worker;
    };
    // Each map keeps the first parent found: live records and files are walked in the order they come.
    const byLive = new Map<string, string>();
    const liveNames = new Map<string, string>();
    for (const r of live) {
      if (!r.sessionFile) continue;
      for (const ref of liveWorkerRefs([r])) {
        const worker = resolveOnce(ref);
        if (worker && worker !== r.sessionFile && !byLive.has(worker)) byLive.set(worker, r.sessionFile);
      }
      const workers = r.rec?.presence?.workers;
      if (!Array.isArray(workers)) continue;
      for (const w of workers) {
        if (!w || typeof w !== "object" || !nonEmpty((w as { name?: unknown }).name)) continue;
        const ref = nonEmpty(w.sessionFile) && isAbsolute(w.sessionFile) ? sessionPathShape(w.sessionFile) : nonEmpty(w.sessionId) ? w.sessionId.trim() : null;
        if (!ref) continue;
        const canon = ref.includes("/") ? canonicalPath(ref) : null;
        const worker = canon ? (listed.has(canon) ? canon : undefined) : byId.get(ref);
        if (worker) liveNames.set(pairKey(r.sessionFile, worker), String((w as { name: string }).name).trim());
      }
    }
    const byFile = new Map<string, string>();
    const fileNames = new Map<string, string>();
    for (const [p, e] of this.entries) {
      for (const ref of e.refs) {
        const worker = resolveOnce(ref);
        if (worker && worker !== p && !byFile.has(worker)) byFile.set(worker, p);
      }
      for (const [ref, name] of Object.entries(e.names ?? {})) {
        const worker = resolveOnce(ref);
        if (worker) fileNames.set(pairKey(p, worker), name);
      }
    }
    const parentOf = (path: string) => byLive.get(path) ?? byFile.get(path) ?? null;
    return {
      parentOf,
      workerOf: (path) => {
        const parent = parentOf(path);
        if (!parent) return null;
        const name = liveNames.get(pairKey(parent, path)) || fileNames.get(pairKey(parent, path));
        return { parent, ...(name ? { name } : {}) };
      },
    };
  }

  /** One worker's parent. For a whole listing, `parents()` once. */
  parentOf(path: string): string | null {
    return this.parents().parentOf(path);
  }

  /** One worker's parent and name. For a whole listing, `parents()` once. */
  workerOf(path: string): { parent: string; name?: string } | null {
    return this.parents().workerOf(path);
  }

  /** One file's flag, for a single-summary read: scans just that file and resolves against the
   *  entries of the last refresh (plus this file). */
  async isWorker(path: string): Promise<boolean> {
    const entry = await this.scan(path);
    if (!entry) return false;
    if (entry.self) return true;
    return this.flagged(new Set(this.entries.keys())).has(path);
  }

  private flagged(listed: Set<string>): Set<string> {
    let live: RawLiveRecord[] = [];
    try {
      live = this.live();
    } catch {
      // unreadable live dir: durable inputs still stand
    }
    const liveRefs = liveWorkerRefs(live);
    // Resolving every ref costs a roots lookup per ref: with the same inputs, the same answer.
    const key = `${this.version}\0${[...listed].join("\n")}\0${[...liveRefs].sort().join("\n")}`;
    if (this.memo?.key === key) return new Set(this.memo.out);
    const out = this.resolve(listed, liveRefs);
    this.memo = { key, out };
    return new Set(out);
  }

  private resolve(listed: Set<string>, liveRefs: readonly string[]): Set<string> {
    const byId = new Map<string, string>();
    for (const p of listed) byId.set(this.idOf(p), p);
    const out = new Set<string>();
    const add = (ref: string) => {
      const p = resolveRef(ref, listed, byId);
      if (p) out.add(p);
    };
    for (const [path, e] of this.entries) {
      if (!listed.has(path)) continue;
      if (e.self) out.add(path);
      for (const r of e.refs) add(r);
    }
    for (const r of liveRefs) add(r);
    return out;
  }
}
