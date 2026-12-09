import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, realpathSync, rmdirSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { projectOf } from "../project-root";
import { readStore, writeJsonStore, type StoreParse } from "../state-file";
import { stateRoot } from "../state-root";

/**
 * The standalone projects registered on this host (§app/projects): `<stateRoot>/projects.json`
 * `{version: 1, projects: [{id, dir, registeredAt, importing?}]}`, each entry's state under
 * `<stateRoot>/projects/<pid>/` in the workspace layout. Host state, never committed. A project placed
 * in an org has no entry here: its engine is the org's.
 *
 * Registration is explicit (a folder, a session's folder, or a clone): the folder is normalized to its
 * checkout root, one project per checkout root, and reserved roots (Sova's state, plus what another
 * layer contributes) are refused. Opening the engine and starting `project/<pid>` is the caller's.
 *
 * The file is read and written through server/state-file.ts. A damaged one is kept aside and the list is rebuilt
 * from the project folders (rebuildFromFolders); one a newer Sova saved, or one that can't be read now, is left as
 * it is and every change to the list is refused until it reads.
 */

const INDEX_VERSION = 1;
const indexFile = () => join(stateRoot(), "projects.json");
export const projectsDir = () => join(stateRoot(), "projects");
export const projectDirOf = (pid: string) => join(projectsDir(), pid);

export interface RegistryEntry {
  id: string;
  dir: string;
  registeredAt: string;
  /** Set while an import into an org is under way (slice B); boot rolls it forward. */
  importing?: { org: string; at: string };
}

export class RegistryError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 = 400,
  ) {
    super(message);
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const PID = /^prj_[a-z0-9]{8}$/;

function parseEntry(v: unknown): RegistryEntry | null {
  if (!isObj(v) || typeof v.id !== "string" || !PID.test(v.id) || typeof v.dir !== "string" || !v.dir) return null;
  const entry: RegistryEntry = { id: v.id, dir: v.dir, registeredAt: typeof v.registeredAt === "string" ? v.registeredAt : "" };
  if (isObj(v.importing) && typeof v.importing.org === "string" && typeof v.importing.at === "string") entry.importing = { org: v.importing.org, at: v.importing.at };
  return entry;
}

/** `{version: 1, projects}`: a higher version is a newer Sova's, another shape damaged; an entry that isn't one (or
    repeats an id) is skipped and counted. */
export function parseRegistry(raw: unknown): StoreParse<RegistryEntry[]> {
  if (!isObj(raw)) return { ok: false, why: "not an object" };
  if (typeof raw.version === "number" && raw.version > INDEX_VERSION) return { ok: false, newer: true, why: `version ${raw.version}; this Sova reads ${INDEX_VERSION}` };
  if (raw.version !== INDEX_VERSION) return { ok: false, why: "its version is not one this Sova wrote" };
  if (!Array.isArray(raw.projects)) return { ok: false, why: "projects is not a list" };
  const entries: RegistryEntry[] = [];
  let dropped = 0;
  for (const v of raw.projects) {
    const e = parseEntry(v);
    if (e && !entries.some((o) => o.id === e.id)) entries.push(e);
    else dropped++;
  }
  return { ok: true, value: entries, dropped };
}

/**
 * The entries a damaged list is rebuilt from: each `projects/prj_xxxxxxxx/` folder whose engine data names that
 * project (its `project/<pid>` snapshot, portable in the folder or host-local under the state root). A folder a
 * failed registration left (the engine opened, the project never started) holds no such snapshot and stays out.
 * Lost: when each was registered, and an import's mark (an import cut off stays unfinished).
 */
export function rebuildFromFolders(): RegistryEntry[] {
  let names: string[];
  try {
    names = readdirSync(projectsDir());
  } catch {
    return [];
  }
  const out: RegistryEntry[] = [];
  for (const id of names.filter((n) => PID.test(n)).sort()) {
    const file = `${encodeURIComponent(`project/${id}`)}.edn`; // as the engine names a session's snapshot (org-host/store.ts)
    const named = [join(projectDirOf(id), "statecharts", "project", file), join(stateRoot(), "statecharts", id, "project", file)].some((f) => existsSync(f));
    if (named) out.push({ id, dir: projectDirOf(id), registeredAt: "" });
  }
  return out;
}

let cache: { mtimeMs: number; entries: RegistryEntry[] } | null = null;

/**
 * The registered standalone projects, re-read when the file changed. Missing: none. Damaged: kept aside, and the list
 * rebuilt from the project folders and saved. Newer or unreadable: none here (re-read every call, so a fixed file
 * shows at once), and every change refused.
 */
/** Whether every read since this server started found the projects list whole (or none): a damaged, rebuilt, newer
    or unreadable one isn't proof of which projects exist, nor is the rebuild that follows it. */
let readWhole = true;
export function registryReadsWhole(): boolean {
  readRegistry();
  return readWhole;
}

export function readRegistry(): RegistryEntry[] {
  let mtimeMs = -1;
  try {
    mtimeMs = statSync(indexFile()).mtimeMs;
  } catch {}
  if (!cache || cache.mtimeMs !== mtimeMs) {
    const r = readStore(indexFile(), parseRegistry, { label: "projects list" });
    if (r.state !== "ok" && r.state !== "missing") readWhole = false;
    if (r.state === "ok") cache = { mtimeMs, entries: r.value };
    else if (r.state === "missing") cache = { mtimeMs, entries: [] };
    else if (r.state === "damaged" && r.aside) {
      const entries = rebuildFromFolders();
      console.warn(`[projects] the projects list was rebuilt from ${entries.length} project folder(s): ${entries.map((e) => e.id).join(", ") || "none"}`);
      try {
        writeRegistry(entries);
      } catch (err) {
        // Kept in memory while the file stays missing, so the next read doesn't lose the rebuild.
        cache = { mtimeMs: -1, entries };
        console.warn(`[projects] the rebuilt projects list could not be saved: ${err instanceof Error ? err.message : String(err)}`);
      }
      return entries.map((e) => ({ ...e }));
    } else {
      cache = null;
      return [];
    }
  }
  return cache.entries.map((e) => ({ ...e }));
}

export const registryEntry = (pid: string): RegistryEntry | undefined => readRegistry().find((e) => e.id === pid);

/** Atomic (server/state-file.ts); throws when it fails, or when the last read found the file newer or unreadable. */
function writeRegistry(entries: RegistryEntry[]): void {
  writeJsonStore(indexFile(), { version: INDEX_VERSION, projects: entries }, { mode: 0o600, pretty: true });
  cache = null;
}

// ---- ids ---------------------------------------------------------------------------------------------

const ID_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";

/** A fresh `prj_` id that is neither registered here nor in `taken` (the ids of placed projects). */
export function mintProjectId(taken: Iterable<string> = []): string {
  const used = new Set([...readRegistry().map((e) => e.id), ...taken]);
  for (;;) {
    let s = "prj_";
    for (const b of randomBytes(8)) s += ID_ALPHABET[b % ID_ALPHABET.length];
    if (!used.has(s) && !existsSync(projectDirOf(s))) return s;
  }
}

// ---- registration ------------------------------------------------------------------------------------

const canonical = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};
const within = (path: string, dir: string) => path === dir || path.startsWith(dir + sep);

export interface RegistrationDeps {
  /** Every project known here, standalone or placed, with its root. */
  rootsInUse: () => { id: string; name?: string; root: string }[] | Promise<{ id: string; name?: string; root: string }[]>;
  /** Folders a project may not be inside of or hold, beyond Sova's own state (contributed: attached workspaces). */
  reservedRoots?: () => string[];
}

export interface PreparedRoot {
  root: string;
  name: string;
  git: boolean;
  /** The folder asked for, when the checkout root differs from it. */
  normalizedFrom?: string;
}

/**
 * Why `root` may not be a project root, or null: inside Sova's state (the whole agent dir that holds
 * `<stateRoot>`: sessions, settings, extensions), or inside or holding a reserved folder.
 */
export function reservedRootProblem(root: string, reserved: string[]): string | null {
  if (within(root, canonical(dirname(stateRoot())))) return "Sova's own state can't be a project.";
  for (const r of reserved) {
    const dir = canonical(r);
    if (within(root, dir) || within(dir, root)) return `${root} ${within(root, dir) ? "is inside" : "holds"} ${dir}, which Sova keeps for itself, so it can't be a project.`;
  }
  return null;
}

/**
 * The checkout root `rawRoot` registers as, or a RegistryError: not an absolute local folder, a
 * reserved root, or a root that is already a project here.
 */
export async function prepareRegistration(rawRoot: unknown, deps: RegistrationDeps): Promise<PreparedRoot> {
  if (typeof rawRoot !== "string" || !rawRoot.trim()) throw new RegistryError("root must be a folder path");
  const asked = rawRoot.trim();
  const p = await projectOf(asked);
  if (p.state === "none") throw new RegistryError("root must be a folder path");
  if (p.state !== "ok") throw new RegistryError(p.message);
  // The folder asked for first: one inside Sova's state that sits in a checkout must not pass as that checkout.
  const reservedDirs = deps.reservedRoots?.() ?? [];
  const reserved = reservedRootProblem(canonical(asked), reservedDirs) ?? reservedRootProblem(p.root, reservedDirs);
  if (reserved) throw new RegistryError(reserved);
  const taken = (await deps.rootsInUse()).find((o) => canonical(o.root) === p.root);
  if (taken) throw new RegistryError(`${p.root} is already the project ${taken.name ?? taken.id}.`, 409);
  const prepared: PreparedRoot = { root: p.root, name: p.name, git: p.git };
  if (canonical(asked) !== p.root) prepared.normalizedFrom = asked;
  return prepared;
}

/** Mint an id, create its dir and write its entry. `taken`: the ids of projects placed in orgs here. */
export function addRegistryEntry(taken: Iterable<string> = []): RegistryEntry {
  const entries = readRegistry();
  const id = mintProjectId(taken);
  const dir = projectDirOf(id);
  mkdirSync(dir, { recursive: true });
  const entry: RegistryEntry = { id, dir, registeredAt: new Date().toISOString() };
  try {
    writeRegistry([...entries, entry]);
  } catch (err) {
    removeEmptyTree(dir); // refused (a list a newer Sova saved, one that can't be read) or failed: no stray folder
    throw err;
  }
  return entry;
}

/** Replace an entry's `importing` mark (slice B), or clear it with null. */
export function markImporting(pid: string, importing: RegistryEntry["importing"] | null): void {
  const entries = readRegistry();
  const e = entries.find((o) => o.id === pid);
  if (!e) throw new RegistryError("Unknown project", 404);
  if (importing) e.importing = importing;
  else delete e.importing;
  writeRegistry(entries);
}

/**
 * Drop an entry. With `removeEmptyDir` (rolling back a registration whose engine never started), its
 * dir goes too, but only while it holds nothing but empty folders.
 */
export function removeRegistryEntry(pid: string, { removeEmptyDir = false } = {}): void {
  const entries = readRegistry();
  const e = entries.find((o) => o.id === pid);
  if (!e) return;
  writeRegistry(entries.filter((o) => o.id !== pid));
  if (removeEmptyDir && within(resolve(e.dir), projectsDir())) removeEmptyTree(e.dir);
}

function removeEmptyTree(dir: string): boolean {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return true;
  }
  let empty = true;
  for (const n of names) {
    const p = join(dir, n);
    let isDir = false;
    try {
      isDir = statSync(p).isDirectory();
    } catch {}
    if (!isDir || !removeEmptyTree(p)) empty = false;
  }
  if (empty)
    try {
      rmdirSync(dir);
    } catch {
      return false;
    }
  return empty;
}

