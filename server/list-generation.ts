// The session list's write generation (§app.session-list/listing-reuse). listSessions shares one
// build between callers for a second; anything this process does that a row reads (a store write,
// a mutating request, a chat socket's message) bumps the generation, and a list built under an
// older generation is never joined, shared or kept again. A build may still keep a row of the last
// one (sessions-index.ts): most bumps also move the stores generation, which keeps none; a session
// file this server wrote and one row's own change move only the generation, and the build tells
// those by the file's stat and by the row's change number. Imports nothing of Sova's but the idle read-out's counters, so
// every store can bump it without an import cycle through sessions-index.ts (idle-readout.ts imports only node built-ins).

import { statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { callerOf, stackHere } from "./idle-readout";

let generation = 0;
/** Moves with every bump but sessionFileWritten's and sessionRowChanged's: a build keeps no row past it. */
let stores = 0;
const listeners = new Set<() => void>();

/** Something a listing reads changed in this process: the next listing is built afresh, and the
    session feed compares soon (server/session-feed.ts). */
export function sessionsChanged(): void {
  stores++;
  noteBump("sessionsChanged");
  bump();
}

/** This server wrote a session file: the same bump (no list is kept past it), except that a build
    tells the write by the file's own stat, so it still keeps the rows every other file gives. */
export function sessionFileWritten(): void {
  bumps.sessionFileWritten++;
  bump();
}

/** Something a row reads moved that tells the session feed its own way (an org statechart step, a
    mark nudge, the feed's safety net, a new feed connection), not by a bump: no row is kept past it. */
export function listInputsMoved(): void {
  stores++;
  noteBump("listInputsMoved");
}

/** One more each time the session feed is told to compare (any of its triggers, its safety net and
    a new connection included): a kept list is dropped on each (sessions-index.ts). */
let heard = 0;
export function feedHeard(): void {
  heard++;
}
export function heardGeneration(): number {
  return heard;
}

/** One more per new session feed connection (a window loading): the feed's next comparison reads
    every folder and every file, whatever the watch heard (sessions-index's tracked build). */
let connects = 0;
export function feedConnected(): void {
  connects++;
}
export function connectGeneration(): number {
  return connects;
}

/** The generation every bump but a session file write or one row's change moves. */
export function storesGeneration(): number {
  return stores;
}

/** One more per sessionRowChanged or sessionIdsChanged; each path's (and each session id's) newest number. */
let rowSeq = 0;
const rowChanges = new Map<string, number>();
const idChanges = new Map<string, number>();

/** Something only the row of the session file `path` reads changed in this process (its merge
    readiness answer): the same bump, except that a listing which keeps rows (sessions-index.ts)
    builds only this one again. */
export function sessionRowChanged(path: string): void {
  rowChanges.set(path, ++rowSeq);
  bumps.sessionRowChanged++;
  bump();
}

/**
 * A store keyed by session id (archived, titles, seen, drafts, groups, tags, signals, Sova's names, web sessions…)
 * changed the records of `ids` in this process: the same bump, except that a listing which keeps rows builds only
 * those sessions' rows again (none: a write no row reads, which still bumps, so the feed compares). A write to the
 * store's file goes through ownStoreWrite, so its new stat is this process's and never reads as another process's
 * change.
 */
export function sessionIdsChanged(ids: Iterable<string>): void {
  let any = false;
  for (const id of ids) {
    if (!id) continue;
    if (!any) rowSeq++;
    any = true;
    idChanges.set(id, rowSeq);
  }
  bumps.sessionIdsChanged++;
  bump();
}

/** The number of the last row change: a later one names a row changed since. */
export function rowChangeSeq(): number {
  return rowSeq;
}

/** Whether the row of `path` (session `id`, when given) changed after `seq` (a rowChangeSeq taken earlier). */
export function rowChangedSince(path: string, seq: number, id?: string): boolean {
  return (rowChanges.get(path) ?? 0) > seq || (id !== undefined && (idChanges.get(id) ?? 0) > seq);
}

/** The keys whose values differ between two versions of a store keyed by session id (a set: the ids in one only). */
export function changedIds(before: Readonly<Record<string, unknown>> | ReadonlySet<string>, after: Readonly<Record<string, unknown>> | ReadonlySet<string>): string[] {
  if (before instanceof Set || after instanceof Set) {
    const a = before as ReadonlySet<string>;
    const b = after as ReadonlySet<string>;
    const out: string[] = [];
    for (const id of a) if (!b.has(id)) out.push(id);
    for (const id of b) if (!a.has(id)) out.push(id);
    return out;
  }
  const a = before as Readonly<Record<string, unknown>>;
  const b = after as Readonly<Record<string, unknown>>;
  const out: string[] = [];
  for (const id of Object.keys(a)) if (!Object.hasOwn(b, id) || (a[id] !== b[id] && JSON.stringify(a[id]) !== JSON.stringify(b[id]))) out.push(id);
  for (const id of Object.keys(b)) if (!Object.hasOwn(a, id)) out.push(id);
  return out;
}

// ---- rows told by event, with a sweep -------------------------------------------------------------------------------

/** A kind of row a listing builds every time unless its source tells each change by event (sessionRowChanged). */
export type FollowedRows = "coding";
const sweeps = new Map<FollowedRows, () => void>();

/**
 * `kind`'s rows are told by event from now on (build-merged tells a coding session's merged mark), with `sweep`, the
 * cheap look (stats, no Git) that finds what moved with no event and tells those rows: a listing that keeps rows runs
 * it at the start of each build, and so keeps that kind's rows too.
 */
export function followRows(kind: FollowedRows, sweep: () => void): void {
  sweeps.set(kind, sweep);
}

/** Whether `kind`'s rows are told by event (followRows). */
export const rowsFollowed = (kind: FollowedRows): boolean => sweeps.has(kind);

/** Each followed kind's sweep (a listing's start). One that throws is logged, never the listing's failure. */
export function runRowSweeps(): void {
  for (const [kind, fn] of sweeps) {
    try {
      fn();
    } catch (err) {
      console.error(`[list-generation] the ${kind} rows' sweep failed`, err);
    }
  }
}

/** Tests: forget every followed kind. */
export function forgetFollowedRowsForTest(): void {
  sweeps.clear();
}

// ---- store files this process writes -----------------------------------------------------------------------------

/** A file's (mtime, size), "-" when it can't be stat'ed. */
export function statStamp(file: string): string {
  try {
    const st = statSync(file);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return "-";
  }
}

/** Each row store's stamp as this process last knew it: as its own write left it, or as a listing found it settled. */
const knownStamps = new Map<string, string>();

/**
 * Runs `write`, this process's write of a row store's file, and keeps the stamp it leaves as known: a listing that
 * finds the file so doesn't take it for another process's change (it rebuilds only the rows the write named). When
 * the file had moved since this process last knew it, another process wrote it meanwhile: every row is built again.
 */
export function ownStoreWrite<T>(file: string, write: () => T): T {
  const key = resolve(file);
  const before = statStamp(key);
  const out = write();
  const known = knownStamps.get(key);
  if (known !== undefined && known !== before) stores++;
  knownStamps.set(key, statStamp(key));
  return out;
}

/** The stamp this process knows `file` by (its own last write, or a listing's settled read), or undefined. */
export function knownStoreStamp(file: string): string | undefined {
  return knownStamps.get(resolve(file));
}

/** A listing read `file` at `stamp`, settled, and built every row that reads it since: the stamp is known now. */
export function storeStampSeen(file: string, stamp: string): void {
  knownStamps.set(resolve(file), stamp);
}

/** Tests: forget what this process knew of the store files. */
export function forgetStoreStampsForTest(): void {
  knownStamps.clear();
}

/** How many of each bump this process made, and where the two that keep no row came from (the idle
    read-out, server/idle-readout-view.ts): by source file and line, fixed text from the code. */
export const bumps = { sessionsChanged: 0, listInputsMoved: 0, sessionFileWritten: 0, sessionRowChanged: 0, sessionIdsChanged: 0 };
const storeCallers = new Map<string, number>();
const HERE = fileURLToPath(import.meta.url);

function noteBump(kind: "sessionsChanged" | "listInputsMoved"): void {
  bumps[kind]++;
  const key = `${kind} ${callerOf(stackHere(16), HERE, 2)}`;
  storeCallers.set(key, (storeCallers.get(key) ?? 0) + 1);
}

/** "<kind> <file>:<line>" → count. */
export function storeBumpCallers(): ReadonlyMap<string, number> {
  return storeCallers;
}

function bump(): void {
  generation++;
  for (const fn of listeners) {
    try {
      fn();
    } catch (err) {
      console.error("[list-generation] listener failed", err);
    }
  }
}

/** Hear every bump (the session feed). Listeners must be cheap: a bump can come per frame. */
export function onSessionsChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function listGeneration(): number {
  return generation;
}
