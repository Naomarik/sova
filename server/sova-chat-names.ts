import { join } from "node:path";
import { stateRoot } from "./state-root";
import { readStore, writeJsonStore, type StoreParse } from "./state-file";
import { cleanSessionTitle } from "./session-titles";
import { ownStoreWrite, sessionIdsChanged } from "./list-generation";
import { homesGeneration, splitOut, withHome } from "./chat-homes/records";
import type { SovaNamedKind } from "../shared/fixed-names";

/**
 * The names Sova gives the chats it starts itself: the merge queue's thread and reviewers and each release chat
 * (shared/fixed-names.ts). Kept apart from the title store (server/session-titles.ts) on purpose: that store is the
 * one every rename writes (the user's, the Overseer's, the automatic namer's), and this one only Sova's own starts
 * and a release's retitle write, so no rename can ever overwrite the name Sova gave. Keyed by session id;
 * `<stateRoot>/sova-chat-names.json`, version 1. Never written into a session file.
 */

export interface SovaChatName {
  kind: SovaNamedKind;
  name: string;
}

const KINDS: readonly SovaNamedKind[] = ["merge-thread", "merge-reviewer", "release"];
const file = (): string => join(stateRoot(), "sova-chat-names.json");

/** A chat with a home keeps its name in `<home>/chat/meta.json` (server/chat-homes/records.ts). */
const FIELD = "sova-chat-names.json#names";
const load = (): Record<string, SovaChatName> => withHome(loadFile(), "meta", FIELD);

const NAMES_VERSION = 1;

/** `{version: 1, names}`: a higher version is a newer Sova's (writes refused), another shape damaged; a bad entry is skipped and counted. */
export function parseSovaChatNames(v: unknown): StoreParse<Record<string, SovaChatName>> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, why: "not an object" };
  const f = v as Record<string, unknown>;
  if (typeof f.version === "number" && f.version > NAMES_VERSION) return { ok: false, newer: true, why: `version ${f.version}; this Sova reads ${NAMES_VERSION}` };
  if (f.version !== undefined && f.version !== NAMES_VERSION) return { ok: false, why: "its version is not one this Sova wrote" };
  const names = f.names ?? {};
  if (!names || typeof names !== "object" || Array.isArray(names)) return { ok: false, why: "names is not an object" };
  const out: Record<string, SovaChatName> = Object.create(null);
  let dropped = 0;
  for (const [id, raw] of Object.entries(names as Record<string, unknown>)) {
    const r = raw as Partial<SovaChatName> | null;
    const name = cleanSessionTitle(r?.name);
    if (name && KINDS.includes(r?.kind as SovaNamedKind)) out[id] = { kind: r!.kind as SovaNamedKind, name };
    else dropped++;
  }
  return { ok: true, value: out, dropped };
}

/** Missing: none. Damaged: kept aside (server/state-file.ts), none. Newer or unreadable: none here, and writes refused. */
function loadFile(): Record<string, SovaChatName> {
  const r = readStore(file(), parseSovaChatNames, { label: "Sova's chat names" });
  return r.state === "ok" ? r.value : Object.create(null);
}

let names = load();
let loadedFrom = file();
let namesGen = homesGeneration();

/** The names as last read or written here, with no file read (per-tick use). Re-read when the state root moved. */
export function memoSovaChatNames(): Readonly<Record<string, SovaChatName>> {
  if (loadedFrom !== file() || namesGen !== homesGeneration()) readSovaChatNames();
  return names;
}

/** Every name, read from the file (a listing sees another server instance's writes). */
export function readSovaChatNames(): Readonly<Record<string, SovaChatName>> {
  loadedFrom = file();
  names = load();
  namesGen = homesGeneration();
  return names;
}

/** setSovaChatName where a failed save must not fail the caller (a start, a listing that rebuilt an old chat's name):
    logged, and the chat shows its title meanwhile. */
export function nameSovaChat(id: string, kind: SovaNamedKind, raw: string): void {
  try {
    setSovaChatName(id, kind, raw);
  } catch (err) {
    console.warn(`[sova-chat-names] ${id}: its name was not saved: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Record the name Sova gives a chat it started (or renames, as a release does once its tag is known). Re-reads the
    file and changes only this id. False when the name isn't one a title may be. */
export function setSovaChatName(id: string, kind: SovaNamedKind, raw: string): boolean {
  const name = cleanSessionTitle(raw);
  if (!name) return false;
  const next = load();
  const cur = next[id];
  if (cur && cur.kind === kind && cur.name === name) {
    names = next;
    loadedFrom = file();
    return true;
  }
  next[id] = { kind, name };
  // The home's write, then the file's; memory only after both: a throw means the name wasn't saved.
  const { legacy, legacyChanged } = splitOut(next, "meta", FIELD, { only: id });
  if (legacyChanged) ownStoreWrite(file(), () => writeJsonStore(file(), { version: NAMES_VERSION, names: legacy }));
  names = next;
  loadedFrom = file();
  // Only this chat's row reads its name.
  sessionIdsChanged([id]);
  return true;
}
