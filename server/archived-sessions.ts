import { statSync } from "node:fs";
import { join } from "node:path";
import { stateRoot } from "./state-root";
import { readStore, writeJsonStore, type StoreParse } from "./state-file";
import { ownStoreWrite, sessionIdsChanged } from "./list-generation";
import { homesGeneration, splitOutSet, withHomeSet } from "./chat-homes/records";
import { isCompressedId } from "./archive-compress/store";

/** The one refusal for anything asked of an archived session (§chat.transcript/instant-open,
    "An archived chat"): a mode, sandbox or profile switch, a worker's resume, a message. */
export const ARCHIVED_REFUSAL = "That session is archived; unarchive it first.";

/** Persistent set of session ids the user archived by hand (SessionSummary.archived). Read per call,
    like every agent-dir path: PI_CODING_AGENT_DIR is what the tests move. */
const archivedFile = () => join(stateRoot(), "archived-sessions.json");

/** A chat with a home keeps its mark in `<home>/chat/meta.json` (server/chat-homes/records.ts). */
const FIELD = "archived-sessions.json";
const load = (file: string): Set<string> => withHomeSet(loadFile(file), "meta", FIELD);

/** A JSON array of session ids; an entry that isn't a string is skipped (and counted). Shared with the web-started list (web-sessions.ts). */
export function parseIdList(v: unknown): StoreParse<Set<string>> {
  if (!Array.isArray(v)) return { ok: false, why: "not a list of ids" };
  const ids = v.filter((x): x is string => typeof x === "string");
  return { ok: true, value: new Set(ids), dropped: v.length - ids.length };
}

/** Missing: empty. Damaged: kept aside (server/state-file.ts), empty. Newer or unreadable: empty, and writes refused. */
function loadFile(file: string): Set<string> {
  const r = readStore(file, parseIdList, { label: "archive marks" });
  return r.state === "ok" ? r.value : new Set();
}

/** The file's identity as a stat shows it ("" when missing): an atomic write (tmp + rename) changes its inode. */
function stamp(file: string): string {
  try {
    const st = statSync(file);
    return `${st.ino}:${st.size}:${st.mtimeMs}`;
  } catch {
    return "";
  }
}

/** How long a read trusts the set without a stat: every listing asks once per row. Shorter than the
    listing's settle time for a store write (sessions-index STORE_SETTLE_MS, 2 s), so a list built on a
    stale set is never kept. */
const CHECK_MS = 1000;
let cache: { file: string; stamp: string; checked: number; gen: number; ids: Set<string> } | null = null;

/** The set as the file has it: re-read when the file's stat changes, so a write by another process
    (another server, the user's own edit) shows within CHECK_MS. */
function current(): Set<string> {
  const file = archivedFile();
  const now = Date.now();
  // A home's change from outside (an arrived home, another process's mark) is read at once.
  const gen = homesGeneration();
  if (cache && cache.file === file && cache.gen === gen && now - cache.checked < CHECK_MS) return cache.ids;
  const s = stamp(file);
  if (cache && cache.file === file && cache.gen === gen && cache.stamp === s) {
    cache.checked = now;
    return cache.ids;
  }
  const ids = load(file);
  cache = { file, stamp: s, checked: now, gen: homesGeneration(), ids };
  return cache.ids;
}

export function isArchived(id: string): boolean {
  // A compressed chat is an archived one (§app.session-list/archive-compression), whatever its home's records say:
  // compressing a home forgets them, its mark with them, until Unarchive unpacks it.
  return current().has(id) || isCompressedId(id);
}

/**
 * Add or remove one archived id; written atomically (tmp + rename). Same rules as
 * web-sessions.ts: re-read the file and change only this id, so changes made by another server
 * instance survive, and the in-memory set is refreshed to match the file.
 */
/** Clear a deleted chat's archive mark: setArchived(id, false), but a save that fails is logged, never failing the
    rest of the delete (its file is gone already; a leftover mark is harmless and goes with a later write). */
export function forgetArchived(id: string): void {
  try {
    setArchived(id, false);
  } catch (err) {
    console.warn(`[archived-sessions] ${id}: its archive mark was not cleared: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function setArchived(id: string, on: boolean): void {
  const file = archivedFile();
  const next = load(file);
  if (on) next.add(id);
  else next.delete(id);
  // The home's write, then the file's; the cache only after both: a throw (the route's 500) keeps the old marks.
  const { legacy, legacyChanged } = splitOutSet(next, "meta", FIELD, id);
  if (legacyChanged) ownStoreWrite(file, () => writeJsonStore(file, [...legacy]));
  cache = { file, stamp: stamp(file), checked: Date.now(), gen: homesGeneration(), ids: next };
  // Only this chat's row reads its mark.
  sessionIdsChanged([id]);
}
