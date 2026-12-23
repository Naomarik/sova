// The program an extension names: started, stopped and logged through the project
// services driver, as a unit of its own, so it outlives a server restart and Turn Off still finds it. Both
// drivers run with no restart of their own: a driver's Restart=on-failure would bring a program back on code
// you haven't approved, so a failed one comes back through Sova's pass (server/extension-loader.ts).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, mkdirSync, realpathSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import { selectDriver } from "./project-services/adapters";
import { DetachedDriver, DriverError, realExec, SystemdDriver, type Driver, type RunLog, type UnitStatus } from "./project-services/drivers";
import { inheritedEnv } from "./project-services/env-allow";
import { stateHash } from "./project-services/store";
import { extensionKeys, keyFileName } from "./extension-keys";
import { clearHealthOf, sovaOrigin, validExtensionId } from "./extensions";
import { stateRoot } from "./state-root";
import { readStore, writeJsonStore } from "./state-file";

const programsRoot = (): string => join(stateRoot(), "extension-programs");

/** Both a unit's name and a data folder become paths: a name no valid entry can have never does. */
function refuseBadId(id: string): void {
  if (!validExtensionId(id)) throw new Error(`Not an extension's id: ${JSON.stringify(id)}`);
}

/** `<state root>/extension-data/<id>`, kept apart by the key file's name rule when ids differ only in case. */
export function extensionDataDir(id: string): string {
  refuseBadId(id);
  return join(stateRoot(), "extension-data", id === id.toLowerCase() ? id : keyFileName(id).replace(/\.key$/, ""));
}

export const unitPrefix = (): string => `sova-ext-${stateHash()}-`;
export const unitOf = (id: string): string => {
  refuseBadId(id);
  return `${unitPrefix()}${id}`;
};

type Chosen = { id: string; driver: Driver | null };
let chosen: { root: string; pending: Promise<Chosen> } | null = null;

/** This state root's driver, chosen once as project services choose theirs. */
function choice(): Promise<Chosen> {
  const root = stateRoot();
  if (chosen?.root === root) return chosen.pending;
  const detached = () => new DetachedDriver(15_000, { restart: false, markStarts: true, procsDir: () => join(programsRoot(), "procs"), logsDir: () => join(programsRoot(), "logs") });
  const pending = selectDriver({ detached }).then((s): Chosen => ({ id: s.id, driver: s.id === "systemd" ? new SystemdDriver(realExec, { restart: false }) : s.driver }));
  chosen = { root, pending };
  return pending;
}

const driverOf = async (): Promise<Driver> => {
  const c = await choice();
  if (!c.driver) throw new DriverError("this computer has no service manager Sova can use");
  return c.driver;
};

/** It comes back when Sova starts, not by itself at login. */
export const noServiceManager = async (): Promise<boolean> => (await choice()).id !== "systemd";

const runnable = (p: string): boolean => {
  try {
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

const onPath = (name: string, path: string | undefined): string | null => {
  for (const dir of (path ?? "").split(delimiter)) {
    if (!dir) continue;
    const p = join(dir, name);
    if (runnable(p)) return p;
  }
  return null;
};

/** mise's shim needs a trusted config where it runs, and an extension's folder has none: use what it points at. */
function throughMise(name: string, folder: string): string | null {
  try {
    const p = execFileSync("mise", ["which", name], { cwd: folder, encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"] }).trim();
    return p && runnable(p) ? p : null;
  } catch {
    return null;
  }
}

/**
 * The program's first word → what to start, or null when it can't be found. A relative path starts from
 * its folder. A bare name is looked for on Sova's PATH, seen through mise's shims. `node` always has an
 * answer: SOVA_NODE, then this server's own runtime, because a service's PATH often holds no node.
 */
export function resolveProgram(word: string, folder: string, env: NodeJS.ProcessEnv = process.env, execPath: string = process.execPath): string | null {
  if (isAbsolute(word)) return runnable(word) ? word : null;
  if (word.includes("/")) {
    const p = resolve(folder, word);
    return runnable(p) ? p : null;
  }
  const found = onPath(word, env.PATH);
  if (found) {
    let real = found;
    try {
      real = realpathSync(found);
    } catch {
      // the path as found
    }
    const shim = found.includes("/shims/") || /\/mise(\.exe)?$/.test(real);
    return shim ? (throughMise(word, folder) ?? (word === "node" ? (env.SOVA_NODE ?? execPath) : found)) : found;
  }
  if (word === "node") return env.SOVA_NODE ?? execPath;
  return null;
}

export interface ProgramSpec {
  id: string;
  run: string[];
  folder: string;
  /** http://127.0.0.1:<port>: PORT is its port. */
  api: string;
  /** It reads chats (§app.extensions/reads-chats): its program gets SOVA_CHATS_DIR. */
  chatsDir?: string;
}

/** The environment it gets: the small allow-list, its address and its key's file. Never Sova's token. */
export function programEnv(spec: ProgramSpec, port: string, keyFile: string, dataDir: string, env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  return { ...inheritedEnv(env), PORT: port, SOVA_URL: sovaOrigin(), SOVA_EXTENSION_ID: spec.id, SOVA_EXTENSION_KEY_FILE: keyFile, SOVA_EXTENSION_DATA_DIR: dataDir, ...(spec.chatsDir ? { SOVA_CHATS_DIR: spec.chatsDir } : {}) };
}

export class ProgramNotFound extends Error {
  constructor(readonly program: string) {
    super(`Couldn't find ${program}.`);
  }
}

// ---- what it was started with ------------------------------------------------------------------

/** What a start hands the program, as the stamp weighs it: never the inherited environment (PATH and the like
    change with how Sova was launched) nor the resolved executable (a changed runtime alone restarts nothing). */
export interface StartParts {
  run: string[];
  folder: string;
  port: string;
  sovaUrl: string;
  keyFile: string;
  dataDir: string;
  chatsDir: string | null;
}

/** The start stamp: equal exactly when a start would hand the program the same things. */
export const stampOfParts = (p: StartParts): string =>
  createHash("sha256")
    .update(JSON.stringify([p.run, resolve(p.folder), p.port, p.sovaUrl, p.keyFile, p.dataDir, p.chatsDir]))
    .digest("hex");

/** The parts a start of `spec` would use now. */
export const startPartsOf = (spec: ProgramSpec): StartParts => ({
  run: spec.run,
  folder: spec.folder,
  port: new URL(spec.api).port,
  sovaUrl: sovaOrigin(),
  keyFile: extensionKeys.fileOf(spec.id),
  dataDir: extensionDataDir(spec.id),
  chatsDir: spec.chatsDir ?? null,
});

export const startStamp = (spec: ProgramSpec): string => stampOfParts(startPartsOf(spec));

/** Sova's note of a program's last start: the stamp and the pid the driver reported for it (null: none known). */
export interface StartNote {
  stamp: string;
  pid: number | null;
}

const notesDir = (): string => join(programsRoot(), "started");
const noteFile = (id: string): string => join(notesDir(), `${id}.json`);
/** The authority while this process lives (a note that can't be written must not restart the program each pass);
    null: known to have none, so the file isn't read again. */
const notes = new Map<string, StartNote | null>();

function parseNote(raw: unknown): { ok: true; value: StartNote } | { ok: false; why: string; newer?: true } {
  const r = raw as { version?: unknown; stamp?: unknown; pid?: unknown } | null;
  if (!r || typeof r !== "object") return { ok: false, why: "not an object" };
  if (typeof r.version === "number" && r.version > 1) return { ok: false, why: `version ${r.version}`, newer: true };
  if (r.version !== 1 || typeof r.stamp !== "string" || !(r.pid === null || (typeof r.pid === "number" && Number.isInteger(r.pid)))) return { ok: false, why: "the wrong shape" };
  return { ok: true, value: { stamp: r.stamp, pid: r.pid } };
}

export function startNoteOf(id: string): StartNote | null {
  refuseBadId(id);
  if (notes.has(id)) return notes.get(id)!;
  const r = readStore(noteFile(id), parseNote, { label: "extension program start note" });
  const note = r.state === "ok" ? r.value : null;
  notes.set(id, note);
  return note;
}

function keepNote(id: string, note: StartNote): void {
  notes.set(id, note);
  try {
    mkdirSync(notesDir(), { recursive: true });
    writeJsonStore(noteFile(id), { version: 1, ...note });
  } catch (err) {
    console.warn(`[extensions] ${id}: the note of its start was not written (${(err as Error).message}); kept in memory`);
  }
}

function dropNote(id: string): void {
  notes.set(id, null);
  try {
    rmSync(noteFile(id), { force: true });
  } catch {
    // memory says none: the file is read again only by a later process
  }
}

// ---- what code it last ran ------------------------------------------------------------------------

/** The program code of the last start, kept through a stop, a Chats folder move and a Sova restart: Development mode
    starts by itself only what was started before (server/extension-loader.ts). A file of its own beside the start
    notes, so a note is what it always was, to an older Sova too. */
export interface RanCode {
  /** The code as read before that start. */
  code: string;
  /** It exited before it ever answered: nothing but a reload or you starts it again. */
  failed?: true;
  /** It was handed the chats folder. */
  readsChats?: true;
}

const ranDir = (): string => join(programsRoot(), "ran");
const ranFile = (id: string): string => join(ranDir(), `${id}.json`);
const rans = new Map<string, RanCode | null>();

function parseRan(raw: unknown): { ok: true; value: RanCode } | { ok: false; why: string; newer?: true } {
  const r = raw as { version?: unknown; code?: unknown; failed?: unknown; readsChats?: unknown } | null;
  if (!r || typeof r !== "object") return { ok: false, why: "not an object" };
  if (typeof r.version === "number" && r.version > 1) return { ok: false, why: `version ${r.version}`, newer: true };
  if (r.version !== 1 || typeof r.code !== "string") return { ok: false, why: "the wrong shape" };
  return { ok: true, value: { code: r.code, ...(r.failed === true ? { failed: true as const } : {}), ...(r.readsChats === true ? { readsChats: true as const } : {}) } };
}

export function ranCodeOf(id: string): RanCode | null {
  refuseBadId(id);
  if (rans.has(id)) return rans.get(id)!;
  const r = readStore(ranFile(id), parseRan, { label: "extension program last code" });
  const value = r.state === "ok" ? r.value : null;
  rans.set(id, value);
  return value;
}

export function keepRanCode(id: string, ran: RanCode): void {
  refuseBadId(id);
  rans.set(id, ran);
  try {
    mkdirSync(ranDir(), { recursive: true });
    writeJsonStore(ranFile(id), { version: 1, ...ran });
  } catch (err) {
    console.warn(`[extensions] ${id}: the code it was started with was not written (${(err as Error).message}); kept in memory`);
  }
}

export function forgetRanCode(id: string): void {
  refuseBadId(id);
  rans.delete(id);
  try {
    rmSync(ranFile(id), { force: true });
  } catch {
    // read again only for an extension added under the same id
  }
}

const running = (st: UnitStatus): boolean => st.state === "active" || st.state === "activating";

/**
 * Whether a running unit is what a start of `spec` would run now: Sova's note of its start has the same stamp, and
 * the same pid where both are known. No note (a program started before Sova kept them) or another pid (something
 * outside Sova started it again) is not known to be: one restart settles it.
 */
export function runsAsStarted(spec: ProgramSpec, st: UnitStatus): boolean {
  const note = startNoteOf(spec.id);
  if (!note || note.stamp !== startStamp(spec)) return false;
  return note.pid === null || st.pid === null || note.pid === st.pid;
}

/**
 * Start it, with its key written first. One already running as Sova started it (runsAsStarted) is left as it is; one
 * running with anything else is stopped first, and when it still runs after that stop nothing starts (the port is
 * still its own): the next pass tries again. The old one stops even when the new command can't be found. Whether a
 * restart is due at all (approved, on, not stopped, the limit of starts) is the caller's: the loader's watch
 * (server/extension-loader.ts). Whether it started one: false, one was left running.
 */
export async function startProgram(spec: ProgramSpec): Promise<boolean> {
  const d = await driverOf();
  const unit = unitOf(spec.id);
  const st = await d.status(unit);
  if (running(st)) {
    if (runsAsStarted(spec, st)) return false;
    await d.stop(unit);
    dropNote(spec.id);
    clearHealthOf(spec.id);
    if (running(await d.status(unit))) {
      console.warn(`[extensions] ${spec.id}: still running after its stop; not started again yet`);
      return false;
    }
  }
  const exe = resolveProgram(spec.run[0]!, spec.folder);
  if (!exe) throw new ProgramNotFound(spec.run[0]!);
  extensionKeys.sync();
  const dataDir = extensionDataDir(spec.id);
  mkdirSync(dataDir, { recursive: true });
  clearHealthOf(spec.id);
  const stamp = startStamp(spec);
  await d.start({ unit, argv: [exe, ...spec.run.slice(1)], cwd: spec.folder, env: programEnv(spec, new URL(spec.api).port, extensionKeys.fileOf(spec.id), dataDir) });
  const now = await d.status(unit).catch((): UnitStatus => ({ state: "missing", pid: null }));
  keepNote(spec.id, { stamp, pid: now.pid });
  return true;
}

export async function stopProgram(id: string): Promise<void> {
  await (await driverOf()).stop(unitOf(id));
  dropNote(id);
  clearHealthOf(id);
}

export const programStatus = async (id: string): Promise<UnitStatus> => (await choice()).driver?.status(unitOf(id)) ?? { state: "missing", pid: null };

export const programLog = async (id: string, lines: number): Promise<{ t: string; text: string }[]> => (await choice()).driver?.logs(unitOf(id), lines) ?? [];

/** The same lines, told apart by its last start. */
export async function programRunLog(id: string, lines: number): Promise<RunLog> {
  const d = (await choice()).driver;
  if (d?.runLogs) return d.runLogs(unitOf(id), lines);
  const log = (await d?.logs(unitOf(id), lines)) ?? [];
  return { log, from: log.length ? null : 0, silent: !log.length };
}

/** The ids of this state root's units, running or recorded. */
export async function programUnits(): Promise<string[]> {
  const d = (await choice()).driver;
  if (!d) return [];
  const prefix = unitPrefix();
  return (await d.units(prefix)).map((u) => u.slice(prefix.length));
}

/** A free port on the loopback. */
export function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const s = createServer();
    s.unref();
    s.once("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const a = s.address();
      s.close(() => (a && typeof a === "object" ? done(a.port) : fail(new Error("no port"))));
    });
  });
}

/** Tests: choose the driver again. */
export const resetProgramDriverForTest = (): void => {
  chosen = null;
};

/** Tests: forget the notes held in memory, as a fresh process would (the files stay). */
export const forgetStartNotesForTest = (): void => {
  notes.clear();
  rans.clear();
};
