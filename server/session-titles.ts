import { join } from "node:path";
import { stateRoot } from "./state-root";
import { readStore, writeJsonStore, type StoreParse } from "./state-file";
import { SESSION_TITLE_MAX, type SessionTitleBy } from "../shared/protocol";
import { changedIds, ownStoreWrite, sessionIdsChanged } from "./list-generation";
import { homesGeneration, splitOut, withHome } from "./chat-homes/records";

/**
 * The user's own titles for sessions (POST /api/sessions/title), keyed by session id like the
 * archive mark and the group assignment. Sova's own store and NOTHING ELSE: renaming a session
 * never writes a byte into its .jsonl, so a title the user set here is invisible to the TUI, to
 * the model, and to any other writer of that file. Each title records who set it (StoredTitle).
 * Clearing an override puts the derived title — the session's first user message — back, which is
 * why the derived one is never copied in here.
 */
/** Read at each use, never at import: the state root is the process's current one. */
const file = (): string => join(stateRoot(), "session-titles.json");

/** The cap lives in the wire contract, beside every other one; re-exported so this module's
    callers (and its tests) read the rule from the module that enforces it. */
export { SESSION_TITLE_MAX };

/**
 * A title the store will keep, or null when the input is not one: trimmed, whitespace collapsed
 * to single spaces (a row is one line), no control characters, 1–`SESSION_TITLE_MAX` characters.
 * Null is the route's 400 — it is NOT the clear gesture, which sends `title: null` instead.
 */
export function cleanSessionTitle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // Whitespace first, so a pasted two-line title becomes one line rather than being refused;
  // what is left after that — NUL, ESC, the rest — is not whitespace and has no place in a row.
  const t = raw.replace(/\s+/g, " ").trim();
  if (/[\u0000-\u001f\u007f]/.test(t)) return null;
  return t && t.length <= SESSION_TITLE_MAX ? t : null;
}

/**
 * One stored title and who set it. The file is
 * version 2: `titles[id]` is a bare string — a title stored before provenance existed, which
 * counts as explicit — or `{title, by, at}`. Only `by: "auto"` may ever be replaced by Sova's own
 * namer (server/session-autotitle.ts); every other title is explicit.
 */
export interface StoredTitle {
  title: string;
  by: SessionTitleBy;
  /** ms epoch it was set; absent on a bare-string (pre-provenance) title. */
  at?: number;
  /** Stored as a bare string: written back as one, so a pre-provenance title stays exactly as it was. */
  legacy?: true;
}

const BY: readonly SessionTitleBy[] = ["user", "overseer", "agent", "auto"];

/** A title a user, an Overseer or a chat's own agent set (or one from before provenance): never renamed automatically. */
export const isExplicitTitle = (t: StoredTitle | undefined): boolean => !!t && t.by !== "auto";

function parseStored(v: unknown): StoredTitle | null {
  if (typeof v === "string") {
    const title = cleanSessionTitle(v);
    return title ? { title, by: "user", legacy: true } : null;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const title = cleanSessionTitle(r.title);
  if (!title) return null;
  // An unknown `by` is a title somebody set on purpose: explicit, never the namer's to replace.
  const by = BY.includes(r.by as SessionTitleBy) ? (r.by as SessionTitleBy) : "user";
  return { title, by, ...(typeof r.at === "number" && Number.isFinite(r.at) ? { at: r.at } : {}) };
}

/** The titles of chats with a home are in `<home>/chat/meta.json`, as the file would hold them. */
const FIELD = "session-titles.json#titles";
type Written = string | { title: string; by: SessionTitleBy; at?: number };
const written = (t: StoredTitle): Written => (t.legacy ? t.title : { title: t.title, by: t.by, ...(t.at !== undefined ? { at: t.at } : {}) });

function load(): Record<string, StoredTitle> {
  const out: Record<string, StoredTitle> = loadFile();
  const merged = withHome<StoredTitle | Written>(out, "meta", FIELD);
  // A home's entry is the written form: parse it like the file's (once per entry object read).
  for (const [id, v] of Object.entries(merged)) if (!(id in out)) {
    const t = typeof v === "object" && v ? (parsedHome.get(v) ?? parsedHome.set(v, parseStored(v)).get(v)!) : parseStored(v);
    if (t) merged[id] = t;
    else delete merged[id];
  }
  return merged as Record<string, StoredTitle>;
}

const parsedHome = new WeakMap<object, StoredTitle | null>();

/** The version this build writes; a file saved with a higher one is a newer Sova's, never written over. */
export const TITLES_VERSION = 2;

/**
 * `{version, titles}`. No version (an early file) reads as ours; a higher one is a newer Sova's
 * (left as it is, writes refused); anything else that isn't this shape is damaged (kept aside).
 * One bad title is skipped and counted, never costing the user every other title.
 */
export function parseTitles(v: unknown): StoreParse<Record<string, StoredTitle>> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, why: "not an object" };
  const r = v as Record<string, unknown>;
  if (r.version !== undefined && (typeof r.version !== "number" || !Number.isInteger(r.version) || r.version < 1)) return { ok: false, why: "its version is not a number" };
  if (typeof r.version === "number" && r.version > TITLES_VERSION) return { ok: false, newer: true, why: `version ${r.version}; this Sova reads up to ${TITLES_VERSION}` };
  const titles = r.titles;
  if (!titles || typeof titles !== "object" || Array.isArray(titles)) return { ok: false, why: "no titles object" };
  // No prototype: an id is a plain key, and "__proto__" must stay one.
  const out: Record<string, StoredTitle> = Object.create(null);
  let dropped = 0;
  for (const [id, t] of Object.entries(titles as Record<string, unknown>)) {
    const stored = parseStored(t);
    if (stored) out[id] = stored;
    else dropped++;
  }
  return { ok: true, value: out, dropped };
}

/** Missing: none. Damaged: kept aside (server/state-file.ts), none. Newer or unreadable: none here, and writes refused. */
function loadFile(): Record<string, StoredTitle> {
  const r = readStore(file(), parseTitles, { label: "session titles" });
  return r.state === "ok" ? r.value : Object.create(null);
}

const plain = (records: Record<string, StoredTitle>): Record<string, string> => {
  const out: Record<string, string> = Object.create(null);
  for (const [id, t] of Object.entries(records)) out[id] = t.title;
  return out;
};

let records = load();
let titles = plain(records);
let titlesGen = homesGeneration();

/** The home's write, then the file's (atomic, server/state-file.ts); the in-memory maps are refreshed to what was
    written only after both: a throw (the route's 500) leaves them, and the screen, as they were. */
function save(next: Record<string, StoredTitle>, only?: string): void {
  const { legacy, legacyChanged } = splitOut<StoredTitle | Written>(next, "meta", FIELD, { only, toDisk: written as (v: StoredTitle | Written) => Written });
  if (legacyChanged) {
    const out: Record<string, Written> = {};
    for (const [id, t] of Object.entries(legacy as Record<string, StoredTitle>)) out[id] = written(t);
    ownStoreWrite(file(), () => writeJsonStore(file(), { version: TITLES_VERSION, titles: out }));
  }
  // Only the rows whose titles moved (against what this process held, so another process's change read with it too).
  sessionIdsChanged(only !== undefined ? [only, ...changedIds(records, next)] : changedIds(records, next));
  records = next;
  titlesGen = homesGeneration();
  titles = plain(next);
}

const remember = (next: Record<string, StoredTitle>) => {
  records = next;
  titles = plain(next);
  titlesGen = homesGeneration();
};

/** The titles as last read or written by this process, with no file read (for per-tick use). */
export const memoSessionTitles = (): Readonly<Record<string, string>> => {
  // A home's title from outside (an arrived chat, another process) is read at once, even by a memo reader.
  if (titlesGen !== homesGeneration()) remember(load());
  return titles;
};

/** Every stored title. Reads the file, so a listing sees another server instance's writes. */
export function readSessionTitles(): Record<string, string> {
  remember(load());
  return titles;
}

/** Every stored title with who set it. Reads the file, like readSessionTitles. */
export function readSessionTitleRecords(): Readonly<Record<string, StoredTitle>> {
  remember(load());
  return records;
}

/** The records as last read or written by this process, with no file read. */
export const memoSessionTitleRecords = (): Readonly<Record<string, StoredTitle>> => {
  if (titlesGen !== homesGeneration()) remember(load());
  return records;
};

/**
 * Set or clear ONE session's title; `null` clears it, whoever set it. `by` is who is setting it
 * ("user" unless an Overseer's tools or a chat's own rename tool say otherwise). Same write rules as drafts.ts and
 * web-sessions.ts: re-read the file and change only this id, so a title another server instance
 * wrote survives. Returns what the session's title now is here, or null when it is the derived
 * one again. A title identical to what is stored, by the same setter, rewrites nothing.
 */
export function setSessionTitle(id: string, title: string | null, by: Exclude<SessionTitleBy, "auto"> = "user", now = Date.now()): string | null {
  const next = load();
  if (title === null) {
    if (!(id in next)) {
      remember(next); // absent already: nothing to write
      return null;
    }
    delete next[id];
    save(next, id);
    return null;
  }
  const cur = next[id];
  if (cur && cur.title === title && cur.by === by) {
    remember(next);
    return title;
  }
  next[id] = { title, by, at: now };
  save(next, id);
  return title;
}

/**
 * Sova's own namer's write (§app.session-list/auto-titles): store `title` as an `auto` title only
 * if, on a fresh read of the file now, the session has no explicit title — so a title the user or
 * the Overseer set while the model call was out wins. `redo` false also refuses to replace an
 * earlier auto title (the sweep names a session once). True when written (or already that title).
 */
export function writeAutoTitle(id: string, title: string, opts: { redo?: boolean; now?: number } = {}): boolean {
  const next = load();
  const cur = next[id];
  if (isExplicitTitle(cur) || (cur && !opts.redo)) {
    remember(next);
    return false;
  }
  if (cur?.title === title) {
    remember(next);
    return true;
  }
  next[id] = { title, by: "auto", at: opts.now ?? Date.now() };
  save(next, id);
  return true;
}

/**
 * The name a chat Sova just made is given (an automation's, a project chat's, a Transport agent's): writeAutoTitle's
 * write, but a save that fails (the titles file refused, the chat's home not written) is logged, never failing the
 * start: the chat exists already, and a missing name is only its first message showing.
 */
export function titleNewChat(id: string, title: string): void {
  try {
    writeAutoTitle(id, title);
  } catch (err) {
    console.warn(`[session-titles] ${id}: its name was not saved: ${err instanceof Error ? err.message : String(err)}`);
  }
}

const sameEntry = (a: StoredTitle | undefined, b: StoredTitle | undefined): boolean =>
  a === b || (!!a && !!b && a.title === b.title && a.by === b.by && a.at === b.at && !!a.legacy === !!b.legacy);

/**
 * The write of Regenerate title and Shorten long titles (§app.session-list/auto-titles): store
 * `title` as an `auto` title over whatever `seen` was — the entry read when the call started,
 * undefined for none — only if a fresh read of the file now still finds exactly that entry. A
 * rename (or clear) while the model call was out wins. True when written (or already that title).
 */
export function replaceAutoTitle(id: string, title: string, seen: StoredTitle | undefined, opts: { now?: number } = {}): boolean {
  const next = load();
  const cur = next[id];
  if (!sameEntry(cur, seen)) {
    remember(next);
    return false;
  }
  if (cur?.title === title && cur.by === "auto") {
    remember(next);
    return true;
  }
  next[id] = { title, by: "auto", at: opts.now ?? Date.now() };
  save(next, id);
  return true;
}

/** Drop the titles of deleted sessions; same write rules as setSessionTitle. A save that fails is logged, never
    failing the delete: a deleted chat's leftover title is harmless and goes with a later drop. */
export function dropSessionTitles(ids: string[]): void {
  const next = load();
  let changed = false;
  for (const id of ids) {
    if (id in next) {
      delete next[id];
      changed = true;
    }
  }
  if (!changed) return remember(next);
  try {
    save(next);
  } catch (err) {
    console.warn(`[session-titles] the titles of deleted chats were not dropped: ${err instanceof Error ? err.message : String(err)}`);
  }
}
