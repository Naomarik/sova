/**
 * Where chat homes live (§app.chat-homes/location), and the path rules every reader of a home shares.
 *
 * A home is `<homes root>/<chat id>/`. The homes root is, in order:
 *   1. `$SOVA_CHAT_HOMES` when it is absolute (test harnesses, hermetic copies; never writes a marker),
 *   2. the folder the state root's marker (`<state root>/chat-homes.json`) names,
 *   3. `~/.local/state/sova/chats/<12 hex of sha256(canonical state root)>`.
 * Never keyed by `$HOME` alone: two agent dirs never share homes.
 *
 * Everything here except ensureChatHome, hasHome and listHomeIds is string-only (no syscall per call), so the path
 * checks on the session list's hot path stay as cheap as today's. The server is a home's only writer
 * (§app.chat-homes/sole-writer); isHomeOwnState is the shape rule Sova's own-state write guards use.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { devNull, homedir, hostname } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { chatStateRoot } from "../state-root";
import { readStore, type StoreParse, writeJsonStore } from "../state-file";
import { belowViewHome, viewHome } from "../archive-compress/view";
import { appendChange, onChanges, pollChanges } from "./changes";

/** The override's name (harnesses and hermetic copies set it for a server). */
export const HOMES_ENV = "SOVA_CHAT_HOMES";
/**
 * The resolved root a server hands each chat process it starts (CHAT_PROCESS_ENV: a server scrubs it at boot, so it
 * never reaches a server a chat's command starts). A chat process takes it first: a worker on its worktree's own agent
 * dir still finds its parent's home.
 */
export const CHAT_HOMES_ROOT_ENV = "SOVA_CHAT_HOMES_ROOT";
/**
 * The home a chat process's conversation is in (its own, or for a helper its top chat's: a helper's file is in the
 * same home), handed to each chat process whose conversation is in a home; unset otherwise. CHAT_PROCESS_ENV.
 */
export const CHAT_HOME_ENV = "SOVA_CHAT_HOME";
/** The state root's marker, naming its homes folder once the first home is made. */
export const MARKER_FILE = "chat-homes.json";
/** A home's own record (its id, state root, layout, origin device): `home.json`, a name no other store uses. */
export const HOME_FILE = "home.json";
export const LAYOUT_VERSION = 1;
/** A home's index of its files' kinds. */
export const INDEX_FILE = "index.json";

/**
 * How each of a home's files is written (§app.chat-homes/layout), by pattern relative to the home: a `log` is only
 * appended (a reader, a sync or a Transport takes it from an offset), a `doc` is replaced whole. `private` files are
 * never carried or handed to an extension (the unsent draft). First match wins.
 */
export const HOME_FILE_KINDS: readonly { pattern: string; kind: "log" | "doc"; private?: true }[] = [
  { pattern: HOME_FILE, kind: "doc" },
  { pattern: "index.json", kind: "doc" },
  { pattern: "sessions/*.jsonl", kind: "log" },
  { pattern: "chat/draft.json", kind: "doc", private: true },
  { pattern: "chat/*.json", kind: "doc" },
  { pattern: "chat/memory/**", kind: "doc" },
  { pattern: "chat/attachments/**", kind: "doc" },
  { pattern: "chat/cards/**", kind: "doc" },
  { pattern: "chat/offers/**", kind: "doc" },
  { pattern: "chat/edits/**", kind: "doc" },
  { pattern: "usage/*/labels.jsonl", kind: "log" },
  { pattern: "usage/*/**", kind: "doc" },
  { pattern: "workers/*.json", kind: "doc" },
  { pattern: "teams/**/*.jsonl", kind: "log" },
  { pattern: "teams/**", kind: "doc" },
  { pattern: "wakes/**", kind: "doc" },
  { pattern: "shared/**", kind: "doc" },
  { pattern: "ext/**", kind: "doc" },
];

export interface HomeManifest {
  v: 1;
  id: string;
  /** The canonical state root this home belongs to. */
  stateRoot: string;
  layout: number;
  /** The host the chat began on (org-holder.ts `hostIdentity`'s id when it has one, else the machine name). */
  device: { id: string; name: string };
  createdAt: string;
}

/** A path made canonical through its nearest existing ancestor, so a root that doesn't exist yet keeps one spelling. */
export function canonicalDeep(p: string): string {
  const abs = resolve(p);
  const rest: string[] = [];
  let at = abs;
  for (;;) {
    try {
      return join(realpathSync(at), ...rest.reverse());
    } catch {
      const up = dirname(at);
      if (up === at) return abs;
      rest.push(basename(at));
      at = up;
    }
  }
}

/** The canonical state root (a chat process: its server's), memoized on its literal spelling (realpath once per spelling). */
let stateMemo: { literal: string; canonical: string } | null = null;
function canonicalStateRoot(): string {
  const literal = chatStateRoot();
  if (stateMemo?.literal !== literal) stateMemo = { literal, canonical: canonicalDeep(literal) };
  return stateMemo.canonical;
}

/** The default homes folder for a state root: its short hash under ~/.local/state/sova/chats. */
export function defaultHomesRoot(canonicalState: string, home: string = homedir()): string {
  const key = createHash("sha256").update(canonicalState).digest("hex").slice(0, 12);
  return join(home, ".local", "state", "sova", "chats", key);
}

/** What the state root's marker holds: the homes folder it names and the folders before a Chats folder move. */
interface Marker {
  homes: string;
  movedFrom: string[];
}

/** The marker's shape: `{ v: 1, homes: <absolute>, movedFrom?: [<absolute>…] }`; a higher `v` is a newer Sova's. */
function parseMarker(raw: unknown): StoreParse<Marker> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, why: "it isn't a JSON object" };
  const r = raw as Record<string, unknown>;
  if (typeof r.v === "number" && r.v > 1) return { ok: false, why: `a newer Sova saved it (version ${r.v})`, newer: true };
  if (r.v !== undefined && r.v !== 1) return { ok: false, why: `its version ${JSON.stringify(r.v)} is unknown` };
  if (typeof r.homes !== "string" || !isAbsolute(r.homes)) return { ok: false, why: "it names no absolute folder" };
  const movedFrom = Array.isArray(r.movedFrom) ? r.movedFrom.filter((x): x is string => typeof x === "string" && isAbsolute(x)) : [];
  return { ok: true, value: { homes: r.homes, movedFrom } };
}

/** How the marker can't be used: not JSON or the wrong shape, a newer Sova's, or unreadable now. */
export type PointerState = "damaged" | "newer" | "unreadable";

type MarkerRead = { state: "missing" } | { state: "ok"; marker: Marker } | { state: "damaged"; kind: PointerState; why: string };

const missingLogged = new Set<string>();
const damagedLogged = new Set<string>();
/**
 * The marker as it is on disk. Damaged (not JSON, the wrong shape, a newer Sova's, unreadable now) it is left as it
 * is, never moved aside or written over (`quarantine: false`: writes to it are refused), and logged once.
 */
function readMarker(state: string): MarkerRead {
  const file = join(state, MARKER_FILE);
  const r = readStore(file, parseMarker, { quarantine: false, label: "Chats folder pointer" });
  if (r.state === "missing") return r;
  if (r.state !== "ok") {
    const line = `${file}\0${r.why}`;
    if (!damagedLogged.has(line)) {
      damagedLogged.add(line);
      console.warn(`[chat-homes] ${file} can't be used (${r.why}): left as it is; chats with a home are not listed and new chats are made the older way until it is fixed or removed and Sova restarted`);
    }
    return { state: "damaged", kind: r.state, why: r.why };
  }
  const homes = r.value.homes;
  if (!existsSync(homes) && !missingLogged.has(homes)) {
    missingLogged.add(homes);
    console.warn(`[chat-homes] ${file} names ${homes}, which is missing: chats with a home are not listed until it is back`);
  }
  return { state: "ok", marker: r.value };
}

/**
 * The root while the marker can't be read: a path below a file, so it holds nothing and nothing can make it (a folder
 * can't be made inside a file). Below the marker itself while it is a file (cut short, the wrong shape, a newer Sova's);
 * else (a folder at its path, or one that can't be looked at) below the null device, so no folder is ever made inside
 * what is at the marker's path. Never the default folder: after a Chats folder move that may hold a stale copy of every
 * home (the old folder is kept), and reading or writing it would split the chats.
 */
function unusableRoot(state: string): string {
  const marker = join(state, MARKER_FILE);
  try {
    if (statSync(marker).isFile()) return join(marker, "homes");
  } catch {
    // can't be looked at: the null device
  }
  return join(devNull, "sova-chats");
}

/** Memo of the resolved root, keyed on what decides it (the override and the state root), so tests can move both. */
/** The marker, when it can't be used: its file, how, and the sentence a refusal says. */
interface PointerProblem {
  file: string;
  state: PointerState;
  sentence: string;
}

let rootMemo: { key: string; root: string; fromMarker: boolean; pointer: PointerProblem | null } | null = null;

function resolveRoot(): { root: string; fromMarker: boolean; overridden: boolean; problem: string | null; pointer: PointerProblem | null } {
  const fromServer = process.env[CHAT_HOMES_ROOT_ENV];
  const override = fromServer && isAbsolute(fromServer) ? fromServer : process.env[HOMES_ENV];
  const overridden = !!override && isAbsolute(override);
  const state = canonicalStateRoot();
  const key = `${override ?? ""}\0${state}`;
  if (rootMemo?.key === key) return { root: rootMemo.root, fromMarker: rootMemo.fromMarker, overridden, problem: rootMemo.pointer?.sentence ?? null, pointer: rootMemo.pointer };
  let root: string;
  let fromMarker = false;
  let pointer: PointerProblem | null = null;
  if (overridden) root = canonicalDeep(override);
  else {
    const m = readMarker(state);
    fromMarker = m.state !== "missing";
    if (m.state === "damaged") {
      const file = join(state, MARKER_FILE);
      pointer = { file, state: m.kind, sentence: `Sova can't read ${file}, which says where your chats are (${m.why}). Fix or remove that file, then restart Sova.` };
      root = unusableRoot(state);
    } else root = canonicalDeep(m.state === "ok" ? m.marker.homes : defaultHomesRoot(state));
  }
  rootMemo = { key, root, fromMarker, pointer };
  return { root, fromMarker, overridden, problem: pointer?.sentence ?? null, pointer };
}

/**
 * Why the state root's marker can't be used, as a sentence, or null (none, or it reads). While it can't: no chat with
 * a home is listed, no home is made, and the marker is never written (a Chats folder move is refused).
 */
export const homesPointerProblem = (): string | null => resolveRoot().problem;

/** The homes root for this server's state root (canonical; may not exist yet). */
export const homesRoot = (): string => resolveRoot().root;

/**
 * Whether a new home may be made now: not while the marker names a homes folder that is missing (a disk not mounted, a
 * folder moved by hand), or a new chat would start a second, empty homes folder there and split the chats. Then new
 * chats are made as before homes, and the missing folder is logged once (readMarker). Nor while the marker itself can't
 * be read (homesPointerProblem).
 */
export function homesRootAvailable(): boolean {
  const { root, fromMarker, problem } = resolveRoot();
  if (problem) return false;
  return !fromMarker || existsSync(root);
}

/** A chat's home folder. String only. */
export const chatHome = (id: string): string => viewHome(id) ?? join(homesRoot(), id);
/** A home's flat conversations folder: every conversation of the chat, under pi's own file names. */
export const homeSessionsDir = (id: string): string => join(chatHome(id), "sessions");

/** A session id that may name a home folder: pi's own id alphabet, no dots at the ends, no separators. */
const ID_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_-]*[A-Za-z0-9])?$/;
export const isHomeId = (id: string): boolean => ID_RE.test(id) && id.length <= 128;

/** The path's parts below the homes root, or null when it isn't inside it. String only. */
function below(p: string): string[] | null {
  // A compressed chat's home copy, inside the read request that reads it (server/archive-compress/view.ts).
  const viewed = belowViewHome(p);
  if (viewed) return viewed;
  const root = homesRoot();
  if (!p.startsWith(root + sep)) return null;
  return p.slice(root.length + 1).split(sep);
}

/** The chat id whose home holds `p` (an absolute, canonical path), or null. String only. */
export function homeIdOfPath(p: string): string | null {
  const parts = below(p);
  return parts && parts[0] && isHomeId(parts[0]) ? parts[0] : null;
}

/** Exactly `<homes root>/<id>/sessions/<name>.jsonl`: a conversation of a homed chat. String only. */
export function isHomeSessionFile(p: string): boolean {
  const parts = below(p);
  return !!parts && parts.length === 3 && isHomeId(parts[0]!) && parts[1] === "sessions" && parts[2]!.endsWith(".jsonl") && !parts[2]!.startsWith(".");
}

/** The home holding a conversation file (`<homes>/<id>/sessions/<file>.jsonl`), or null. String only. */
export function homeOfSessionFile(p: string): string | null {
  return isHomeSessionFile(p) ? chatHome(homeIdOfPath(p)!) : null;
}

/** Every home's `sessions/` folder, for the session feed's scoped watch (§app.session-list/live-watch-scope). */
export const homeSessionsDirs = (): string[] => listHomeIds().map(homeSessionsDir);

/** Exactly `<homes root>/<id>/sessions`: a home's conversations folder. String only. */
export function isHomeSessionsDir(dir: string): boolean {
  const parts = below(dir);
  return !!parts && parts.length === 2 && isHomeId(parts[0]!) && parts[1] === "sessions";
}

/**
 * The own-state guards' shape rule (§app.chat-homes/sole-writer): true for the homes root itself and anything in it,
 * except a home's tool-writable `shared/` (and what is below it). `p` must be absolute; resolve it first.
 */
export function isHomeOwnState(p: string): boolean {
  const abs = resolve(p);
  const root = homesRoot();
  if (abs === root) return true;
  const parts = below(abs);
  if (!parts) return false;
  return !(parts.length >= 2 && parts[1] === "shared");
}

/** Ids whose manifest was read and names this state root (homes are never re-pointed while a server runs). */
const knownHomes = new Map<string, Set<string>>();
const known = (): Set<string> => {
  const root = homesRoot();
  let set = knownHomes.get(root);
  if (!set) knownHomes.set(root, (set = new Set()));
  return set;
};

/** A home's home.json, or null when missing or unreadable. */
export function readHomeManifest(id: string): HomeManifest | null {
  try {
    const raw = JSON.parse(readFileSync(join(chatHome(id), HOME_FILE), "utf8")) as HomeManifest;
    return raw && raw.v === 1 && raw.id === id && typeof raw.stateRoot === "string" ? raw : null;
  } catch {
    return null;
  }
}

/**
 * Names asked about that are not a home of this state root (no manifest, or another state root's), per homes root:
 * kept until a line of the change log says the id became a home (made here or by another process, or arrived), the
 * home is made or arrives here (ensureChatHome, noteHomeArrived), or a sweep (sweepHomeNegatives) asks again.
 */
const notHomes = new Map<string, Set<string>>();
const notHome = (): Set<string> => {
  const root = homesRoot();
  let set = notHomes.get(root);
  if (!set) notHomes.set(root, (set = new Set()));
  return set;
};
/** When a kept negative answer last read the log. */
let negativePolledAt = 0;
/** I/O hasHome did (the bench and tests count it). */
export const homeIo = { manifestReads: 0 };

/**
 * Whether the chat has a home of this state root. Both answers are kept: a positive one until Delete (forgetHome), a
 * negative one until the id is said to have become a home (notHomes).
 */
export function hasHome(id: string): boolean {
  if (!isHomeId(id)) return false;
  // Never kept: the copy is a home only for the read request that reads it.
  if (viewHome(id)) return true;
  const set = known();
  if (set.has(id)) return true;
  const no = notHome();
  if (no.has(id)) {
    // A process that reads nothing else of the homes still hears a line that made it one: the log, once a second.
    const now = Date.now();
    if (now - negativePolledAt < 1000) return false;
    negativePolledAt = now;
    pollChanges(homesRoot());
    if (no.has(id)) return false;
  }
  homeIo.manifestReads++;
  const m = readHomeManifest(id);
  if (!m || m.stateRoot !== canonicalStateRoot()) {
    no.add(id);
    return false;
  }
  set.add(id);
  return true;
}

/** A home arrived from outside under `id` (a Transport's publishing rename): asked again, not answered from before. */
export function noteHomeArrived(id: string): void {
  notHome().delete(id);
}

/** The backstop sweep: every name asked about again (a home copied in by hand, with no line in the log). */
export function sweepHomeNegatives(): void {
  notHome().clear();
}

// A line of the log (this process's or another's) that says an id is a home, or is gone: the answers held follow it.
onChanges((root, lines, gap) => {
  if (gap) notHomes.get(root)?.clear();
  for (const l of lines) {
    if (l.d === "home") notHomes.get(root)?.delete(l.h);
    else if (l.d === "gone") knownHomes.get(root)?.delete(l.h);
  }
});

/**
 * Undo a home this server just made for a chat whose file then could not be created: removed only while it holds nothing
 * but its manifest and an empty `sessions/`, so no chat's records are ever lost.
 */
export function abandonNewHome(id: string): void {
  if (!isHomeId(id)) return;
  const home = join(homesRoot(), id);
  try {
    const top = readdirSync(home).filter((n) => n !== HOME_FILE && n !== INDEX_FILE && n !== "sessions");
    if (top.length > 0 || readdirSync(join(home, "sessions")).length > 0) return;
    rmSync(home, { recursive: true, force: true });
    known().delete(id);
    appendChange(homesRoot(), id, "gone");
  } catch {
    // gone already, or unreadable: leave it
  }
}

/** After a Delete (or a compression) removed a home: told to every reader of the homes. */
export function forgetHome(id: string): void {
  known().delete(id);
  appendChange(homesRoot(), id, "gone");
}

/** This host as org-holder.ts names it (`<state root>/host.json`'s id, its machine name), read without making one. */
function thisDevice(): { id: string; name: string } {
  let id = "";
  try {
    const raw = JSON.parse(readFileSync(join(canonicalStateRoot(), "host.json"), "utf8")) as { id?: unknown };
    if (typeof raw.id === "string") id = raw.id;
  } catch {
    // none yet
  }
  const name = hostname();
  return { id: id || name, name: name || id };
}

const writeJsonAtomic = (file: string, value: unknown): void => writeJsonStore(file, value, { pretty: true });

/**
 * Make the chat's home (idempotent): the folder, its manifest, its `sessions/`, and the state root's marker the first
 * time (never with the override set, so a harness can't point real state at scratch). Returns the home's folder.
 * Throws while the marker can't be read (homesPointerProblem): nothing is made and the marker stays as it is.
 */
export function ensureChatHome(id: string): string {
  if (!isHomeId(id)) throw new Error(`not a chat id for a home: ${JSON.stringify(id)}`);
  const { root, fromMarker, overridden, problem } = resolveRoot();
  // The marker unreadable: no home is made, and the marker is never written over (place.ts asks homesRootAvailable first).
  if (problem) throw new Error(problem);
  const home = join(root, id);
  if (!known().has(id) || !existsSync(join(home, "sessions"))) {
    mkdirSync(join(home, "sessions"), { recursive: true, mode: 0o700 });
    if (!existsSync(join(home, HOME_FILE))) {
      const device = thisDevice();
      const manifest: HomeManifest = { v: 1, id, stateRoot: canonicalStateRoot(), layout: LAYOUT_VERSION, device: { id: device.id, name: device.name }, createdAt: new Date().toISOString() };
      writeJsonAtomic(join(home, HOME_FILE), manifest);
    }
    if (!existsSync(join(home, INDEX_FILE))) writeJsonAtomic(join(home, INDEX_FILE), { v: 1, layout: LAYOUT_VERSION, files: HOME_FILE_KINDS });
    const fresh = !known().has(id);
    known().add(id);
    notHome().delete(id);
    if (fresh) appendChange(root, id, "home");
  }
  if (!overridden && !fromMarker) {
    const state = canonicalStateRoot();
    mkdirSync(state, { recursive: true });
    writeJsonAtomic(join(state, MARKER_FILE), { v: 1, homes: root });
    rootMemo = null; // the marker decides from now on
  }
  return home;
}

/** Every home of this state root, by id (one readdir plus each unknown home's manifest once). */
export function listHomeIds(): string[] {
  let names: string[];
  try {
    names = readdirSync(homesRoot());
  } catch {
    return [];
  }
  return names.filter(hasHome);
}

/** Where the homes root comes from: the override (read-only in Settings), the state root's marker, or the default. */
export interface HomesRootInfo {
  root: string;
  source: "env" | "marker" | "default";
  /** The variable that set it, when `source` is "env". */
  env?: string;
  /** The marker's file (`<state root>/chat-homes.json`). */
  marker: string;
  /** Whether the folder is there now (a marker naming a missing folder: a disk not mounted, a folder moved by hand). */
  exists: boolean;
  /** Why the marker can't be used, when it can't (homesPointerProblem): `root` then holds nothing. */
  problem?: string;
  /** The marker's file and how it can't be used, when it can't: what a screen names instead of `root`. */
  pointer?: { file: string; state: PointerState };
}

export function homesRootInfo(): HomesRootInfo {
  const { root, fromMarker, overridden, problem, pointer } = resolveRoot();
  const fromServer = process.env[CHAT_HOMES_ROOT_ENV];
  const env = overridden ? (fromServer && isAbsolute(fromServer) ? CHAT_HOMES_ROOT_ENV : HOMES_ENV) : undefined;
  return {
    root,
    source: overridden ? "env" : fromMarker ? "marker" : "default",
    ...(env ? { env } : {}),
    marker: markerFile(),
    exists: existsSync(root),
    ...(problem ? { problem } : {}),
    ...(pointer ? { pointer: { file: pointer.file, state: pointer.state } } : {}),
  };
}

/** The state root's marker file. */
export const markerFile = (): string => join(canonicalStateRoot(), MARKER_FILE);

/**
 * The homes folders this state root's chats were in before a Chats folder move (§app.chat-homes/chats-folder), newest
 * first: a path written while a chat lived there (an attachment in its conversation, a browser's open tab) is read as
 * the same place in the current folder (rebaseHomePath). Read from the marker, memoized with the root.
 */
let previousMemo: { key: string; roots: string[] } | null = null;
export function previousHomesRoots(): string[] {
  const root = homesRoot();
  const key = `${root}\0${canonicalStateRoot()}`;
  if (previousMemo?.key === key) return previousMemo.roots;
  const m = readMarker(canonicalStateRoot());
  const roots = m.state === "ok" ? m.marker.movedFrom.filter((r) => r !== root) : [];
  previousMemo = { key, roots };
  return roots;
}

/** `p` under an earlier homes folder of this state root, as the same path under the current one; else `p`. String only. */
export function rebaseHomePath(p: string): string {
  const prev = previousHomesRoots();
  if (!prev.length || !p.startsWith("/")) return p;
  const root = homesRoot();
  if (p === root || p.startsWith(root + sep)) return p;
  for (const old of prev) if (p.startsWith(old + sep)) return root + p.slice(old.length);
  return p;
}

/** Write the marker naming `root` (atomically: written last by a Chats folder move, so a crash before it keeps the old
    folder in force). `movedFrom` lists the folders the chats were in before, newest first. Refused (throws) while the
    marker on disk can't be read: it is never written over. */
export function writeMarker(root: string, movedFrom: readonly string[] = []): void {
  const problem = homesPointerProblem();
  if (problem) throw new Error(problem);
  const state = canonicalStateRoot();
  mkdirSync(state, { recursive: true });
  writeJsonAtomic(join(state, MARKER_FILE), { v: 1, homes: root, ...(movedFrom.length ? { movedFrom: [...new Set(movedFrom)].filter((r) => r !== root) } : {}) });
}

const switchListeners = new Set<() => void>();
/** Called by switchHomesRoot after the memos here are cleared: a module holding state of the homes (records, the change
    log and index, the worker registry) drops it, so its next read is of the new folder. Returns the unregister. */
export function onHomesRootSwitch(fn: () => void): () => void {
  switchListeners.add(fn);
  return () => switchListeners.delete(fn);
}

/**
 * The running server takes the folder the marker names now (a Chats folder move, after the marker is written): every
 * memo of the old root goes, then each listener's. Never throws.
 */
export function switchHomesRoot(): void {
  rootMemo = null;
  previousMemo = null;
  knownHomes.clear();
  missingLogged.clear();
  damagedLogged.clear();
  for (const fn of switchListeners) {
    try {
      fn();
    } catch (err) {
      console.warn("[chat-homes] a homes-root switch listener failed:", err instanceof Error ? err.message : err);
    }
  }
}

/** Tests only: forget the memos (the override or the state root moved under a running process). */
export function resetHomesMemoForTests(): void {
  rootMemo = null;
  stateMemo = null;
  previousMemo = null;
  knownHomes.clear();
  notHomes.clear();
  missingLogged.clear();
  damagedLogged.clear();
}

// After a Chats folder move every name is asked about again under the new folder.
onHomesRootSwitch(() => notHomes.clear());
