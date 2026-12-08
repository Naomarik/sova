import { closeSync, fstatSync, type FSWatcher, openSync, readdirSync, readFileSync, statSync, watch } from "node:fs";
import { join } from "node:path";
import { type LiveJson, readLiveRecord } from "./live-record";
import { canonicalPath, LIVE_DIR } from "./paths";
import { noteRead } from "./idle-readout";

export interface LiveRecord {
  pid: number;
  status: string;
  mode: string | null;
  /** From presence.workerCounts (sessions extension schema v2); absent for older writers. */
  workers?: { working: number; total: number };
  /** The presence outline broadcast (topic-outline), untrusted JSON: { now, generatedAt, … }. */
  outline?: unknown;
  /** presence.activity (sessions extension schema v2), when the writer sends one. */
  activity?: LiveActivity;
}

/** The part of presence.activity Sova reads (SCHEMA.md "Activity"). */
export interface LiveActivity {
  state: "working" | "idle" | "needs-input" | "error";
  /** ms epoch the state began; 0 unknown. */
  since: number;
  /** Only with state "error", ≤200 chars. */
  error?: string;
  lastAssistantAt?: number;
}

const ACTIVITY_STATES = new Set(["working", "idle", "needs-input", "error"]);

/** presence.activity of a raw record, parsed defensively; undefined when absent or malformed. */
export function activityOf(rec: any): LiveActivity | undefined {
  const a = rec?.presence?.activity;
  if (!a || typeof a !== "object" || !ACTIVITY_STATES.has(a.state)) return undefined;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  return {
    state: a.state,
    since: num(a.since) ?? 0,
    ...(a.state === "error" && typeof a.error === "string" && a.error ? { error: a.error.slice(0, 200) } : {}),
    ...(num(a.lastAssistantAt) !== undefined ? { lastAssistantAt: num(a.lastAssistantAt) } : {}),
  };
}

/** presence.workerCounts.error: workers that ended in an error, or 0. Killed ones are left out:
    a kill is usually the user's own gesture, not something to bring back to them. */
export function failedWorkersOf(rec: any): number {
  return count(rec?.presence?.workerCounts?.error) ?? 0;
}

/** When each worker ROW in status `error` ended (endedAt, else lastActivity, else startedAt), for
    the rows that carry a time. Rows can be dropped for size (SCHEMA.md §5,
    finished ones first), so this may cover fewer workers than failedWorkersOf counts. */
export function workerErrorTimesOf(rec: any): number[] {
  const rows = rec?.presence?.workers;
  if (!Array.isArray(rows)) return [];
  const out: number[] = [];
  for (const w of rows) {
    if (!w || typeof w !== "object" || w.status !== "error") continue;
    const t = [w.endedAt, w.lastActivity, w.startedAt].find((v) => typeof v === "number" && Number.isFinite(v) && v > 0);
    if (t !== undefined) out.push(t);
  }
  return out;
}

/** A parsed live file whose pid is alive. `rec` is the record as server/live-record.ts read it:
    its top level checked, or, when its details were dropped (a newer schemaVersion, a malformed
    record), only its owner (`{ session: { pid, sessionFile? } }`). Below the top level it is
    untrusted JSON: consumers parse defensively. */
export interface RawLiveRecord {
  sessionFile: string | null; // canonical; null for ephemeral sessions
  pid: number;
  rec: LiveJson;
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * The processes whose live records are this server's own: the chats it hosts write them (the pi
 * "sessions" extension runs inside every hosted chat). Today every hosted chat runs in this process;
 * a chat this server hosts in a process of its own is added here for as long as it lives, so its
 * record never reads as a TUI owning the file, and a process that is not in the set always does.
 */
const ownPids = new Set<number>([process.pid]);
/** Whether a live record's pid is one of this server's hosted chats. */
export const isOwnPid = (pid: number): boolean => ownPids.has(pid);
/** A process hosting this server's chats, until the returned call removes it (never this process). */
export function addOwnPid(pid: number): () => void {
  if (ownPids.has(pid)) return () => {};
  ownPids.add(pid);
  return () => {
    ownPids.delete(pid);
  };
}

const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

/** Each live file's parse, by name, with the stamp of the file it was read from and the owner's session file as
    written (its canonical form is taken again only when that changes). */
const parsed = new Map<string, { stamp: string; raw: string | null; record: RawLiveRecord | null }>();

/**
 * The last listing's records, shared by every caller while it holds. While the folder's watch is armed (it is armed
 * before each listing, so whatever is written after one is named by an event), a record the watch names (a
 * heartbeat's rename, an in-place rewrite, a new record, a removal) is read again alone, once per event, with no
 * listing of the folder and no stat of the others: a chat's heartbeat costs one read of its own file. A write that
 * lands while the record is being read is named by its own event and read again then. The watch can drop an event (one
 * that follows another by a few ms, an overflow), and a heartbeat's rename moves the folder's stamp just as a record
 * added or removed does: so whenever the folder's stamp moved since the view, the named records are read together with
 * a look at the folder's names (one listing of names, no stat, counted apart as liveNameChecks), and a record whose
 * event was dropped is read or dropped then, never vouched for by the stamp. A look made while the folder's stamp is
 * younger than SETTLE_MS (a change in the same clock tick keeps it) is repeated by each call until one finds it
 * settled. The folder is listed again
 * when the watch can't name what changed (an event with no name, the folder replaced), and when the folder's stamp
 * moved before any event named what (a write in the same tick as the read). At most every VIEW_MAX_AGE_MS a caller
 * also compares the folder's names with the view's (one listing of names, no stat): a record added or removed whose
 * event was missed is read or dropped then. Without a watch (none could be set, or it errored) every call lists the
 * folder again, as before.
 */
let view: { dirStamp: string; ino: bigint; at: number; records: RawLiveRecord[]; unsettled?: true } | null = null;
let watcher: { w: FSWatcher; ino: bigint } | null = null;
/** How often, at most, the view's names are compared with the folder's (a missed add or removal). */
export const VIEW_MAX_AGE_MS = 60_000;
/** Records the watch named since the view was made: only these are read again, never the folder listed.
    `whole`: an event with no usable name. */
const named = { names: new Set<string>(), whole: false };
/** File times are coarse (a clock tick of a few ms): a record a listing finds younger than this is read again, alone,
    by the next call. */
const SETTLE_MS = 50;
/** How many times the folder was listed, names only or in full (tests and measurement): the periodic names check and
    the listings no event could spare (the first, a watch lost or replaced, an event with no name). */
export let liveListings = 0;
/** Full listings made because a reader came in the same turn as a write, before its event (and the one after it, when
    that found the folder too young to keep): at most one or two per write a reader races, so bounded by the writes. */
export let liveCatchUps = 0;
/** Looks at the folder's names (no stat) because its stamp moved since the view while events named records (a
    heartbeat's rename, or a record added or removed whose own event was dropped): one per heartbeat read, plus one per
    reader within SETTLE_MS of a write. */
export let liveNameChecks = 0;
/** The last listing's view wasn't kept for the folder's young stamp. */
let youngDrop = false;

/** Tests: the view as old as VIEW_MAX_AGE_MS, without waiting it out. */
export function ageLiveViewForTest(): void {
  if (view) view = { ...view, at: Date.now() - VIEW_MAX_AGE_MS };
}

/** Tests: the watch's events for which `drop` answers true never arrive (a lost event); null delivers them all again. */
let dropEvent: ((name: string | null) => boolean) | null = null;
export function dropLiveEventsForTest(drop: ((name: string | null) => boolean) | null): void {
  dropEvent = drop;
}

function unwatch(): void {
  watcher?.w.close();
  watcher = null;
  view = null;
  named.names.clear();
  named.whole = false;
}

function ensureWatch(ino: bigint): void {
  if (watcher?.ino === ino) return;
  unwatch(); // a folder replaced by another (new inode): the old watch sees nothing more
  try {
    const w = watch(LIVE_DIR, { persistent: false }, (_event, name) => {
      const n = name === null ? null : String(name);
      if (dropEvent?.(n)) return;
      // A writer's temp file (a dotfile) is followed by the rename that names the record.
      if (n !== null && n.startsWith(".")) return;
      if (n !== null && n.endsWith(".json")) named.names.add(n);
      else named.whole = true;
    });
    w.on("error", () => {
      if (watcher?.w === w) unwatch();
      else w.close();
    });
    watcher = { w, ino };
  } catch {
    // unwatchable: list on every call
  }
}

/**
 * All live files (~/.pi/agent/sessions/live/*.json) with an alive pid. The folder is listed and
 * each file stat'ed only when the shared view no longer holds (see `view`); a file is read and
 * parsed again when the watch names it, or, at a listing, when its stamp moved. Pids are checked on every call (a
 * process that dies writes nothing). Contract: pi-config/extensions/sessions/public/SCHEMA.md. Read-only: never
 * delete or rewrite anything there, not even dead records (pi writers clean those up). `rec` is
 * shared between calls (the same object while the record isn't read again): consumers never mutate it.
 */
export function readLiveRecords(opts: { includeOwn?: boolean } = {}): RawLiveRecord[] {
  const out: RawLiveRecord[] = [];
  for (const r of liveView()) {
    if ((isOwnPid(r.pid) && !opts.includeOwn) || !pidAlive(r.pid)) continue;
    out.push({ sessionFile: r.sessionFile, pid: r.pid, rec: r.rec });
  }
  return out;
}

const stampOf = (st: { ino: bigint; size: bigint; mtimeNs: bigint; ctimeNs: bigint }): string => `${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`;

function liveView(): RawLiveRecord[] {
  let dir;
  try {
    dir = statSync(LIVE_DIR, { bigint: true });
  } catch {
    parsed.clear();
    unwatch();
    return [];
  }
  const dirStamp = stampOf(dir);
  const changedMs = Number((dir.mtimeNs > dir.ctimeNs ? dir.mtimeNs : dir.ctimeNs) / 1_000_000n);
  const now = Date.now();
  if (view && watcher && watcher.ino === dir.ino && view.ino === dir.ino && !named.whole) {
    let at = view.at;
    let looked = false;
    if (now - at >= VIEW_MAX_AGE_MS) {
      // A missed add or removal: the folder's names against the view's, no stat of a record already held.
      if (!nameMissed()) return list(dir.ino, dirStamp, changedMs, now);
      at = now;
      looked = true;
    }
    const young = now - changedMs < SETTLE_MS;
    if (named.names.size || (view.unsettled && view.dirStamp === dirStamp)) {
      // The folder's stamp moved (a heartbeat's rename moves it too) or was last looked at too young to vouch for: its
      // names are looked at as well, so a record added or removed whose event was dropped isn't hidden behind it.
      if (!looked && (view.dirStamp !== dirStamp || view.unsettled)) {
        liveNameChecks++;
        if (!nameMissed(false)) return list(dir.ino, dirStamp, changedMs, now);
        looked = true;
      }
      // Only the records named are read again (a heartbeat: its own file), the folder never listed in full.
      const records = named.names.size ? refreshNamed() : view.records;
      view = { dirStamp, ino: dir.ino, at, records, ...(looked && young ? { unsettled: true as const } : {}) };
      return records;
    }
    if (view.dirStamp === dirStamp || at !== view.at) {
      view = { dirStamp, ino: dir.ino, at, records: view.records };
      return view.records;
    }
    // The folder moved and no event has named what yet (a write in this very turn, its event due at the next): listed
    // now, so a reader sees the write in its own turn. A catch-up with that write, not the folder's periodic listing.
    return list(dir.ino, dirStamp, changedMs, now, true);
  }
  // No view because the last catch-up found the folder too young to keep: this listing is that catch-up's second half.
  return list(dir.ino, dirStamp, changedMs, now, !view && youngDrop && watcher !== null);
}

/** A full listing (every record stat'ed, read again when its stamp moved), kept as the view when a watch was armed
    before it: an event after it names what changed. */
function list(ino: bigint, dirStamp: string, dirChangedMs: number, now: number, catchUp = false): RawLiveRecord[] {
  ensureWatch(ino);
  named.names.clear();
  named.whole = false;
  const young: string[] = [];
  if (catchUp) liveCatchUps++;
  else liveListings++;
  const records = listLive(young);
  for (const name of young) named.names.add(name);
  // A listing made while the folder's own stamp is younger than SETTLE_MS isn't kept: a record added or removed in
  // the same clock tick would leave that stamp as it is, and its event may not have reached this process yet.
  view = watcher && records && now - dirChangedMs >= SETTLE_MS ? { dirStamp, ino, at: now, records } : null;
  youngDrop = view === null && watcher !== null && records !== null;
  return records ?? [];
}

/** Names the records the folder holds that the view doesn't, and those it holds that the folder no longer does.
    False when the folder can't be listed. */
function nameMissed(periodic = true): boolean {
  if (periodic) liveListings++;
  let names: string[];
  try {
    names = readdirSync(LIVE_DIR);
  } catch {
    return false;
  }
  const seen = new Set<string>();
  for (const name of names) {
    if (!name.endsWith(".json") || name.startsWith(".")) continue;
    seen.add(name);
    if (!parsed.has(name)) named.names.add(name);
  }
  for (const name of parsed.keys()) if (!seen.has(name)) named.names.add(name);
  return true;
}

/** The view with each named record read again (gone: dropped); the others stand as read. */
function refreshNamed(): RawLiveRecord[] {
  for (const name of named.names) readRecord(name, join(LIVE_DIR, name), null);
  named.names.clear();
  const out: RawLiveRecord[] = [];
  for (const hit of parsed.values()) if (hit.record) out.push(hit.record);
  return out;
}

/**
 * One record's parse. With a listing's `stamp`, read again only when its stamp moved; with null (the watch named
 * it), read now, the stamp taken from the file read. Gone: dropped. No owner (unparseable, or no usable pid):
 * skipped until it changes. An owner with details that can't be trusted still counts: the file reads as live, with
 * no details (fail closed).
 */
function readRecord(name: string, path: string, stamp: string | null): void {
  const prev = parsed.get(name);
  if (stamp !== null && prev?.stamp === stamp) return;
  let text: string;
  let at = stamp ?? "";
  try {
    if (stamp !== null) text = readFileSync(path, "utf8");
    else {
      const fd = openSync(path, "r");
      try {
        at = stampOf(fstatSync(fd, { bigint: true }));
        text = readFileSync(fd, "utf8");
      } finally {
        closeSync(fd);
      }
    }
  } catch {
    parsed.delete(name); // removed (or unreadable) since it was named or listed
    return;
  }
  noteRead("live records", text.length);
  let record: RawLiveRecord | null = null;
  let raw: string | null = null;
  try {
    const read = readLiveRecord(JSON.parse(text));
    if (read) {
      raw = read.owner.sessionFile;
      // The same session file as the last read of this record: its canonical form stands (one realpath per change).
      const sessionFile = raw === null ? null : prev && prev.raw === raw && prev.record ? prev.record.sessionFile : canonicalPath(raw);
      record = { sessionFile, pid: read.owner.pid, rec: read.rec };
    }
  } catch {
    // partially written presence file: skipped until it changes (its next write is named, or its stamp moves)
  }
  parsed.set(name, { stamp: at, raw, record });
}

/** Every parseable record in the folder, dead pids included; null when it can't be listed. */
function listLive(young: string[]): RawLiveRecord[] | null {
  const out: RawLiveRecord[] = [];
  let names: string[];
  try {
    names = readdirSync(LIVE_DIR);
  } catch {
    parsed.clear();
    return null;
  }
  const seen = new Set<string>();
  for (const name of names) {
    if (!name.endsWith(".json") || name.startsWith(".")) continue; // dotfiles = writers' temp files
    seen.add(name);
    const path = join(LIVE_DIR, name);
    let stamp: string;
    try {
      const st = statSync(path, { bigint: true });
      stamp = stampOf(st);
      // Written within SETTLE_MS: a second write in the same clock tick (in place, before its event reaches this
      // process) could keep this stamp, so it is named: the next call reads it again, alone.
      if (Date.now() - Number((st.mtimeNs > st.ctimeNs ? st.mtimeNs : st.ctimeNs) / 1_000_000n) < SETTLE_MS) young.push(name);
    } catch {
      parsed.delete(name);
      continue; // removed since the listing
    }
    readRecord(name, path, stamp);
    const hit = parsed.get(name);
    if (hit?.record) out.push(hit.record);
  }
  for (const name of parsed.keys()) if (!seen.has(name)) parsed.delete(name);
  return out;
}

/** presence.workerCounts (working/total) of a raw record, or undefined when absent or malformed. */
export function workerCountsOf(rec: any): { working: number; total: number } | undefined {
  const wc = rec?.presence?.workerCounts;
  const working = count(wc?.working);
  const total = count(wc?.total);
  return working !== null && total !== null ? { working, total } : undefined;
}

/** Same threshold as insights' "fresh" (SCHEMA.md): writers heartbeat every ~3-4s. */
const OWN_FRESH_MS = 15_000;

/**
 * This server's own live records (written by the sessions extension inside our embedded chat
 * runtimes), keyed by canonical session file; the freshest heartbeat wins. Stale ones are skipped:
 * a runtime that went away without its clean-shutdown delete must not report workers forever.
 * They never mean "a TUI owns it" (see readLive).
 */
export function readOwnLiveRecords(): Map<string, RawLiveRecord> {
  const out = new Map<string, RawLiveRecord>();
  const now = Date.now();
  const beat = (r: RawLiveRecord) => (typeof r.rec.heartbeat === "number" ? r.rec.heartbeat : 0);
  for (const r of readLiveRecords({ includeOwn: true })) {
    if (!isOwnPid(r.pid) || !r.sessionFile || now - beat(r) > OWN_FRESH_MS) continue;
    const prev = out.get(r.sessionFile);
    if (!prev || beat(r) > beat(prev)) out.set(r.sessionFile, r);
  }
  return out;
}

/**
 * Live presence keyed by absolute session file path. Records owned by this server process
 * (the pi "sessions" extension also runs inside our embedded runtimes) are skipped: they
 * are not external writers.
 */
export function readLive(): Map<string, LiveRecord> {
  const out = new Map<string, LiveRecord>();
  for (const { sessionFile, pid, rec } of readLiveRecords()) {
    if (!sessionFile) continue;
    const s = rec.session;
    const wc = rec.presence?.workerCounts;
    const working = count(wc?.working);
    const total = count(wc?.total);
    out.set(sessionFile, {
      pid,
      status: String(rec.presence?.status ?? s.status ?? "unknown"),
      mode: typeof s.mode === "string" ? s.mode : null,
      ...(working !== null && total !== null ? { workers: { working, total } } : {}),
      ...(rec.presence?.outline !== undefined ? { outline: rec.presence.outline } : {}),
      ...(activityOf(rec) ? { activity: activityOf(rec) } : {}),
    });
  }
  return out;
}

/** How recent a heartbeat must be for the archive guard to believe a record's worker count.
    Looser than OWN_FRESH_MS on purpose: a false "working" costs the user a wait, a false "idle"
    kills their subagents. */
export const WORKING_FRESH_MS = 30_000;
/** SCHEMA.md: a heartbeat this far in the future is garbage, not fresh. */
const FUTURE_SKEW_MS = 5 * 60_000;

/**
 * Subagents working in the session at `path` right now, read fresh from every live record for
 * that file — this server's own embedded runtime AND any other process hosting it (a TUI,
 * another Sova server). The sessions extension rewrites its record ~150ms after the subagent
 * manager's worker snapshot changes, so this is as fresh as the server can see without
 * importing pi-config; the list's `workers` field is the same data, but a poll old in the
 * browser. Dead pids are already dropped by readLiveRecords; stale heartbeats are ignored here.
 * The largest count wins when several processes claim the file.
 */
export function workingSubagents(path: string, records: RawLiveRecord[] = readLiveRecords({ includeOwn: true }), now = Date.now()): number {
  let working = 0;
  for (const r of records) {
    if (r.sessionFile !== path) continue;
    const beat = typeof r.rec?.heartbeat === "number" ? r.rec.heartbeat : 0;
    if (now - beat > WORKING_FRESH_MS || beat - now > FUTURE_SKEW_MS) continue;
    working = Math.max(working, workerCountsOf(r.rec)?.working ?? 0);
  }
  return working;
}
