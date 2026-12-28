// Development mode for a folder extension (Settings → Extensions): which extensions it is on for, kept in
// `<state root>/extension-dev.json` (0600, written whole), outside every repository. Only the user's own click turns
// it on or off (server/extension-routes.ts). It is for the folder it was turned on for: an entry on the list that names
// another folder isn't in it. This file is the store, its one read point, and each extension's reload count with the
// pages waiting on it; what the mode does is the loader's (server/extension-loader.ts). Light on purpose: a chat's own
// process reads devExtensions at every step, so nothing here loads the list, the approvals or the loader.
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { InForceOf } from "../shared/settings-kit/read-point";
import { EXTENSIONS } from "../shared/settings/extensions";
import { inForce } from "../shared/settings/in-force";
import { writeJsonStore } from "./state-file";
import { stateRoot } from "./state-root";

export const extensionDevFile = (root = stateRoot()): string => join(root, "extension-dev.json");

/** One extension in Development mode. */
export interface DevRecord {
  /** The folder it was turned on for. */
  folder: string;
  title?: string;
  at: string;
  /** When Sova last accepted an edit by itself. */
  lastChange?: string;
  /** Its reloads' revision: the moment of the last one, always growing, so a page's number holds across a restart. */
  rev: number;
  /** A reload has happened since it was turned on. */
  reloaded?: true;
  /** Why Sova couldn't take the edit whose files had these sizes and times (sizesAndTimes; its list can't be written): a chat's own
      process reads it here, so a mode's call says it instead of waiting. */
  refused?: { why: string; sig: string };
  /** The list names another folder for it now, so it isn't in the mode until the list names this one again. */
  elsewhere?: true;
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** The file as stored (parsed JSON), or undefined when there is none or it isn't JSON. */
function devDoc(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

/** Settings → Extensions' read point's answer for Development mode: the records in force, what is stored and why. */
export type DevModeInForce = InForceOf<"extensions.dev-mode">;

/**
 * The one read point of Development mode (rule R3): a version 1 file's `dev` record as written, what is stored and why,
 * by the shared in-force rule over its declaration, read afresh at every call. A missing, unreadable or malformed file
 * has none in it (the default, {}). Every reader below answers through it.
 */
export function devModeInForce(file = extensionDevFile()): DevModeInForce {
  return {
    "extensions.dev-mode": inForce(EXTENSIONS["extensions.dev-mode"], {
      doc: devDoc(file),
      parse: (raw) => (isRecord(raw) ? raw : undefined),
    }),
  };
}

const stored = (root?: string): Record<string, unknown> => devModeInForce(extensionDevFile(root))["extensions.dev-mode"].value;

/** An id may be any name, `constructor` too: only the file's own keys count, and only a whole record. */
function recordIn(all: Record<string, unknown>, id: string): DevRecord | undefined {
  const r = Object.hasOwn(all, id) ? all[id] : undefined;
  if (!isRecord(r) || typeof r.folder !== "string" || !r.folder) return undefined;
  return {
    folder: r.folder,
    ...(typeof r.title === "string" ? { title: r.title } : {}),
    at: typeof r.at === "string" ? r.at : "",
    ...(typeof r.lastChange === "string" ? { lastChange: r.lastChange } : {}),
    rev: typeof r.rev === "number" && Number.isFinite(r.rev) ? r.rev : 0,
    ...(r.reloaded === true ? { reloaded: true as const } : {}),
    ...(isRecord(r.refused) && typeof r.refused.why === "string" && typeof r.refused.sig === "string" ? { refused: { why: r.refused.why, sig: r.refused.sig } } : {}),
    ...(r.elsewhere === true ? { elsewhere: true as const } : {}),
  };
}

/** A server whose environment names its list counts every entry as approved as it appears: the mode isn't there. */
export const devModeOffered = (): boolean => !process.env.SOVA_EXTENSIONS_FILE;

/** Whether the mode is on for the entry `id` with this folder. */
export function devRecordFor(id: string, folder: unknown): DevRecord | undefined {
  if (!devModeOffered()) return undefined;
  const r = recordIn(stored(), id);
  return r && typeof folder === "string" && resolve(folder) === resolve(r.folder) ? r : undefined;
}

let listedFolder: ((id: string) => unknown) | null = null;
/** Set by server/extensions.ts: the folder the list names for an id. */
export const setListedFolder = (fn: (id: string) => unknown): void => {
  listedFolder = fn;
};

/** On for the extension on the list now, from the folder it was turned on for. */
export function devRecordOf(id: string): DevRecord | undefined {
  // Asked first: with nothing in the mode, no list is read.
  const r = devModeOffered() ? recordIn(stored(), id) : undefined;
  return r && listedFolder ? devRecordFor(id, listedFolder(id)) : r;
}
export const devModeOn = (id: string): boolean => devRecordOf(id) !== undefined;

/** Every extension in Development mode under `root`, from its file alone: the loader's pass notes there one the list
    has since put elsewhere. */
export function devExtensions(root = stateRoot()): { id: string; title: string; folder: string }[] {
  if (!devModeOffered()) return [];
  const all = stored(root);
  return Object.keys(all).flatMap((id) => {
    const r = recordIn(all, id);
    return r && !r.elsewhere ? [{ id, title: r.title ?? id, folder: r.folder }] : [];
  });
}

/** Why nothing can be turned on in the file as it is: a newer Sova's is never written over. */
export function devStoreRefusal(): string | null {
  const doc = devDoc(extensionDevFile());
  return isRecord(doc) && typeof doc.version === "number" && doc.version > 1 ? "A newer Sova wrote the list of extensions in development mode, so this one leaves it as it is. Nothing was changed." : null;
}

function write(dev: Record<string, unknown>): void {
  const newer = devStoreRefusal();
  if (newer) throw new Error(newer);
  mkdirSync(dirname(extensionDevFile()), { recursive: true });
  writeJsonStore(extensionDevFile(), { version: 1, dev }, { mode: 0o600, pretty: true });
}

/** On, for this folder: already on for it keeps its record. */
export function recordDevMode(id: string, folder: string, title: string): void {
  if (devRecordFor(id, folder)) return;
  const now = Date.now();
  write({ ...stored(), [id]: { folder: resolve(folder), title, at: new Date(now).toISOString(), rev: now } });
  releaseDevWaiters(id);
}

function change(id: string, over: Partial<DevRecord>): DevRecord | undefined {
  const all = stored();
  const was = recordIn(all, id);
  if (!was) return undefined;
  const next = { ...was, ...over };
  write({ ...all, [id]: next });
  return next;
}

/** Where the list puts each one now, for a chat's process that reads this file alone. Writes only when that moved. */
export function noteListedFolders(): void {
  if (!devModeOffered() || !listedFolder) return;
  const all = stored();
  for (const id of Object.keys(all)) {
    const r = recordIn(all, id);
    const away = r && !devRecordFor(id, listedFolder(id));
    if (r && away !== (r.elsewhere === true)) change(id, { elsewhere: away ? true : undefined });
  }
}

/** An edit was accepted. */
export const noteDevChange = (id: string, title: string): void => void change(id, { title, lastChange: new Date().toISOString() });

/** An edit it couldn't take, or none now. Writes only when that moved. */
export function noteDevRefusal(id: string, refused: DevRecord["refused"]): void {
  const was = devRecordOf(id)?.refused;
  if (was?.why !== refused?.why || was?.sig !== refused?.sig) change(id, { refused });
}

/** Off (the switch, Choose Folder, Remove). Writes only when it was there. */
export function forgetDevMode(id: string): void {
  const all = stored();
  if (Object.hasOwn(all, id)) {
    const dev = { ...all };
    delete dev[id];
    write(dev);
  }
  lines.delete(id);
  releaseDevWaiters(id);
}

// ---- what its row and its page say -----------------------------------------------------------------

const lines = new Map<string, string>();
export const devLineOf = (id: string): string | undefined => lines.get(id);
/** Why its description isn't used; a page waiting on the revision hears a new one. */
export function setDevLine(id: string, line: string | undefined): void {
  if (lines.get(id) === line) return;
  if (line === undefined) lines.delete(id);
  else lines.set(id, line);
  releaseDevWaiters(id);
}

// ---- the reloads, and the pages waiting for one ------------------------------------------------------

const waiters = new Map<string, Set<() => void>>();
/** Pages whose wait ended without a reload (it ran out, or a line moved): each asks again at once, so they still count
    as open for a moment. */
const between = new Map<string, { at: number; pages: number }>();
const BETWEEN_WAITS_MS = 2_000;

export function releaseDevWaiters(id: string): void {
  const waiting = [...(waiters.get(id) ?? [])];
  if (waiting.length) between.set(id, { at: Date.now(), pages: waiting.length });
  for (const done of waiting) done();
}

/** How many of its pages are open, waiting for a reload. */
export function devPagesOf(id: string): number {
  const b = between.get(id);
  return Math.max(waiters.get(id)?.size ?? 0, b && Date.now() - b.at < BETWEEN_WAITS_MS ? b.pages : 0);
}

/** A reload happened: the next revision, and every page waiting on it told. How many were. */
export function bumpDevRev(id: string): { rev: number; pages: number } {
  const was = devRecordOf(id);
  const pages = devPagesOf(id);
  const next = was && change(id, { rev: Math.max(was.rev + 1, Date.now()), reloaded: true });
  releaseDevWaiters(id);
  between.delete(id);
  return { rev: next?.rev ?? 0, pages };
}

export interface DevRev {
  rev: number;
  /** Milliseconds since its last reload; absent when it had none since the mode was turned on. */
  ago?: number;
  line?: string;
}
const revNow = (id: string): DevRev | null => {
  const r = devRecordOf(id);
  const line = devLineOf(id);
  return r ? { rev: r.rev, ...(r.reloaded ? { ago: Math.max(0, Date.now() - r.rev) } : {}), ...(line ? { line } : {}) } : null;
};

/** The revision: at once when it isn't `have`, else at the next reload, line or end of the mode, or after `waitMs`. Null: not on. */
export async function devRevAt(id: string, have: number | null, waitMs: number, signal?: AbortSignal): Promise<DevRev | null> {
  const now = revNow(id);
  if (!now || have === null || now.rev !== have || waitMs <= 0 || signal?.aborted) return now;
  await new Promise<void>((done) => {
    const mine = waiters.get(id) ?? new Set<() => void>();
    waiters.set(id, mine);
    const finish = () => {
      clearTimeout(t);
      mine.delete(finish);
      signal?.removeEventListener("abort", finish);
      done();
    };
    const t = setTimeout(() => {
      const b = between.get(id);
      between.set(id, { at: Date.now(), pages: Math.max(mine.size, b && Date.now() - b.at < BETWEEN_WAITS_MS ? b.pages : 0) });
      finish();
    }, waitMs);
    t.unref?.();
    mine.add(finish);
    signal?.addEventListener("abort", finish, { once: true });
  });
  return revNow(id);
}

/** Tests: as a fresh process. */
export function resetExtensionDevForTest(): void {
  for (const id of waiters.keys()) releaseDevWaiters(id);
  waiters.clear();
  between.clear();
  lines.clear();
}
