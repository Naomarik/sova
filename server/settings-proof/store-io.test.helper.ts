/**
 * The settings proof's view of the stores (shared/settings/stores.ts): a store's file on the proof's
 * scratch agent dir, and one dotted key in it read, written or removed directly, as the proof's
 * "missing means the default" edge and its mutants need. Never used by product code: owners open their
 * own files. A `browser:<name>` store is that name in this browser's storage, the stand-in the proof installs as the
 * page's localStorage (`browser`). JSON stores, and single ones (one value, its raw text); any other is refused by name.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { STORES, type StoreId } from "../../shared/settings/stores";

/** Where each store's file is on this proof's scratch dirs. */
export interface StoreFiles {
  agentDir: string;
  /** Sova's state dir (`~s/`): `<agentDir>/sova` unless a test points it elsewhere. */
  stateDir: string;
  /** A project's root, for `<project>/` stores. */
  project?: string;
  /** That project's key in Sova's state (server/merge-queue/store.ts projectKey), for `~s/…/<project key>/…` stores. */
  projectKey?: string;
  /** Every other `<slot>` a store's file names (MCP's `<row key>`, `<row prefix>`, `<name>`): the one this proof opens. */
  slots?: Readonly<Record<string, string>>;
  /** This browser's storage, for `browser:` stores: the stand-in the proof installs as the page's localStorage. */
  browser?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
}

const BROWSER = "browser:";
/** The store's text now (null: none), wherever it is kept. */
function rawOf(f: StoreFiles, store: StoreId): string | null {
  const file = STORES[store].file;
  if (file.startsWith(BROWSER)) return browserOf(f, store).getItem(file.slice(BROWSER.length));
  const p = storeFile(f, store);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
}
/** Put the store's text (null: none), wherever it is kept. */
function putRaw(f: StoreFiles, store: StoreId, text: string | null): void {
  const file = STORES[store].file;
  if (file.startsWith(BROWSER)) {
    const b = browserOf(f, store);
    const name = file.slice(BROWSER.length);
    return text === null ? b.removeItem(name) : b.setItem(name, text);
  }
  const p = storeFile(f, store);
  if (text === null) return rmSync(p, { force: true });
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
}
function browserOf(f: StoreFiles, store: StoreId): NonNullable<StoreFiles["browser"]> {
  if (!f.browser) throw new Error(`settings proof: ${store} is kept in the browser and the proof installed no browser storage`);
  return f.browser;
}

export function storeFile(f: StoreFiles, store: StoreId): string {
  const file = STORES[store].file;
  if (file.startsWith("~a/")) return join(f.agentDir, file.slice(3));
  if (file.startsWith("~s/")) {
    const keyed = file.includes("<project key>");
    if (keyed && !f.projectKey) throw new Error(`settings proof: ${store} is kept per project and the proof names no project key`);
    return join(f.stateDir, filled(f, store, keyed ? file.replace("<project key>", f.projectKey!) : file).slice(3));
  }
  if (file.startsWith("<project>/")) {
    if (!f.project) throw new Error(`settings proof: ${store} is a project's file and the proof names no project`);
    return join(f.project, file.slice("<project>/".length));
  }
  throw new Error(`settings proof: ${store} (${file}) isn't a file the proof can open`);
}

/** The file with each `<slot>` the proof names filled; one it doesn't name is refused by store and slot. */
function filled(f: StoreFiles, store: StoreId, file: string): string {
  return file.replace(/<([^>]+)>/g, (_, slot: string) => {
    const v = f.slots?.[slot];
    if (v === undefined) throw new Error(`settings proof: ${store} is kept per ${slot} and the proof names none`);
    return v;
  });
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const path = (key: string): string[] => (key === "" ? [] : key.split("."));

/** The store's value: parsed JSON, or a single store's raw text. */
function readJson(f: StoreFiles, store: StoreId): unknown {
  const text = rawOf(f, store);
  if (text === null) return undefined;
  if (STORES[store].single) return text;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
function writeJson(f: StoreFiles, store: StoreId, value: unknown): void {
  putRaw(f, store, STORES[store].single ? (typeof value === "string" ? value : JSON.stringify(value)) : `${JSON.stringify(value, null, 2)}\n`);
}

/** The value at `key` in the store, and whether there is one. */
export function readKey(f: StoreFiles, store: StoreId, key: string): { found: boolean; value: unknown } {
  let cur: unknown = readJson(f, store);
  for (const k of path(key)) {
    if (!isObject(cur) || !(k in cur)) return { found: false, value: undefined };
    cur = cur[k];
  }
  return { found: cur !== undefined, value: cur };
}

/** Set `key` in the store's file, keeping every other key as it is. */
export function writeKey(f: StoreFiles, store: StoreId, key: string, value: unknown): void {
  const keys = path(key);
  if (!keys.length) return writeJson(f, store, value);
  const root = readJson(f, store);
  const doc: Record<string, unknown> = isObject(root) ? root : {};
  let cur = doc;
  for (const k of keys.slice(0, -1)) {
    if (!isObject(cur[k])) cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[keys[keys.length - 1]!] = value;
  writeJson(f, store, doc);
}

/** Take `key` out of the store's file (the whole file for ""); nothing else changes. */
export function removeKey(f: StoreFiles, store: StoreId, key: string): void {
  const keys = path(key);
  if (!keys.length) return putRaw(f, store, null);
  const root = readJson(f, store);
  if (!isObject(root)) return;
  let cur: Record<string, unknown> = root;
  for (const k of keys.slice(0, -1)) {
    if (!isObject(cur[k])) return;
    cur = cur[k] as Record<string, unknown>;
  }
  delete cur[keys[keys.length - 1]!];
  writeJson(f, store, root);
}

/** The store file's bytes now (null: no file), to put back with `restoreFile`. */
export const snapshotFile = (f: StoreFiles, store: StoreId): string | null => rawOf(f, store);
export function restoreFile(f: StoreFiles, store: StoreId, bytes: string | null): void {
  putRaw(f, store, bytes);
}
