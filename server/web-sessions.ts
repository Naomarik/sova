import { join } from "node:path";
import { stateRoot } from "./state-root";
import { readStore, writeJsonStore } from "./state-file";
import { parseIdList } from "./archived-sessions";
import { ownStoreWrite, sessionIdsChanged } from "./list-generation";
import { homesGeneration, splitOutSet, withHomeSet } from "./chat-homes/records";

/** Persistent set of session ids spawned via POST /api/sessions (SessionSummary.origin = "web"). */
/** Read at each use, never at import: the state root is the process's current one. */
const file = (): string => join(stateRoot(), "web-sessions.json");

/** A chat with a home keeps its origin mark in `<home>/chat/meta.json` (server/chat-homes/records.ts). */
const FIELD = "web-sessions.json";
const load = (): Set<string> => withHomeSet(loadFile(), "meta", FIELD);

/** The home's write, then the server-wide file's (through server/state-file.ts); the set in memory only after both:
    a throw means nothing was saved here, and it keeps the old set. */
function save(next: Set<string>, only: string): void {
  const { legacy, legacyChanged } = splitOutSet(next, "meta", FIELD, only);
  if (legacyChanged) ownStoreWrite(file(), () => writeJsonStore(file(), [...legacy]));
  // Only this chat's row reads its origin.
  sessionIdsChanged([only]);
  ids = next;
  idsGen = homesGeneration();
}

/** Missing: empty. Damaged: kept aside, empty. Newer or unreadable: empty here, and writes refused. */
function loadFile(): Set<string> {
  const r = readStore(file(), parseIdList, { label: "web-started chats" });
  return r.state === "ok" ? r.value : new Set();
}

let ids = load();
let idsGen = homesGeneration();

export function isWebSession(id: string): boolean {
  // A home's mark from outside (an arrived chat, another process) is read at once.
  const gen = homesGeneration();
  if (gen !== idsGen) {
    ids = load();
    idsGen = homesGeneration();
  }
  return ids.has(id);
}

/**
 * Record a web-spawned session id; written atomically (tmp + rename). The file is the source of
 * truth: re-read it and add only this id, so ids added by another server instance survive and
 * ids removed from the file stay removed (the in-memory set is refreshed to match). Every caller
 * marks a chat that exists already, so a save that fails (the file refused, the chat's home not
 * written) is logged and never fails the start: the chat lists as "external" until marked again.
 */
export function addWebSession(id: string): void {
  const next = load();
  next.add(id);
  try {
    save(next, id);
  } catch (err) {
    console.warn(`[web-sessions] ${id}: its web-started mark was not saved: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Drop a web-spawned id (its session file was deleted); same write rules as addWebSession. A save that fails is
    logged, never failing the delete: a deleted chat's leftover id is harmless. */
export function removeWebSession(id: string): void {
  const next = load();
  if (!next.delete(id)) return; // absent: the in-memory set already matches the file
  try {
    save(next, id);
  } catch (err) {
    console.warn(`[web-sessions] ${id}: its mark was not dropped: ${err instanceof Error ? err.message : String(err)}`);
  }
}
