/**
 * The settings proof's view of the stores (shared/settings/stores.ts): a store's file on the proof's
 * scratch agent dir, and one dotted key in it read, written or removed directly, as the proof's
 * "missing means the default" edge and its mutants need. Never used by product code: owners open their
 * own files. JSON stores only; a store of another shape is refused by name.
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
}

export function storeFile(f: StoreFiles, store: StoreId): string {
  const file = STORES[store].file;
  if (file.startsWith("~a/")) return join(f.agentDir, file.slice(3));
  if (file.startsWith("~s/")) return join(f.stateDir, file.slice(3));
  if (file.startsWith("<project>/")) {
    if (!f.project) throw new Error(`settings proof: ${store} is a project's file and the proof names no project`);
    return join(f.project, file.slice("<project>/".length));
  }
  throw new Error(`settings proof: ${store} (${file}) isn't a file the proof can open`);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const path = (key: string): string[] => (key === "" ? [] : key.split("."));

function readJson(file: string): unknown {
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}
function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

/** The value at `key` in the store, and whether there is one. */
export function readKey(f: StoreFiles, store: StoreId, key: string): { found: boolean; value: unknown } {
  let cur: unknown = readJson(storeFile(f, store));
  for (const k of path(key)) {
    if (!isObject(cur) || !(k in cur)) return { found: false, value: undefined };
    cur = cur[k];
  }
  return { found: cur !== undefined, value: cur };
}

/** Set `key` in the store's file, keeping every other key as it is. */
export function writeKey(f: StoreFiles, store: StoreId, key: string, value: unknown): void {
  const file = storeFile(f, store);
  const keys = path(key);
  if (!keys.length) return writeJson(file, value);
  const root = readJson(file);
  const doc: Record<string, unknown> = isObject(root) ? root : {};
  let cur = doc;
  for (const k of keys.slice(0, -1)) {
    if (!isObject(cur[k])) cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[keys[keys.length - 1]!] = value;
  writeJson(file, doc);
}

/** Take `key` out of the store's file (the whole file for ""); nothing else changes. */
export function removeKey(f: StoreFiles, store: StoreId, key: string): void {
  const file = storeFile(f, store);
  const keys = path(key);
  if (!keys.length) return rmSync(file, { force: true });
  const root = readJson(file);
  if (!isObject(root)) return;
  let cur: Record<string, unknown> = root;
  for (const k of keys.slice(0, -1)) {
    if (!isObject(cur[k])) return;
    cur = cur[k] as Record<string, unknown>;
  }
  delete cur[keys[keys.length - 1]!];
  writeJson(file, root);
}

/** The store file's bytes now (null: no file), to put back with `restoreFile`. */
export const snapshotFile = (f: StoreFiles, store: StoreId): string | null => {
  const file = storeFile(f, store);
  return existsSync(file) ? readFileSync(file, "utf8") : null;
};
export function restoreFile(f: StoreFiles, store: StoreId, bytes: string | null): void {
  const file = storeFile(f, store);
  if (bytes === null) rmSync(file, { force: true });
  else {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
}
