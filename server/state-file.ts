// Sova's saved state files: read safely and written atomically (node built-ins only).
//
// Reading (readStore) tells four outcomes apart, and each decides what a later write may do:
// - missing: the store starts empty; writes go ahead.
// - ok: the value is used. When the parser skipped entries inside an otherwise good file, the file is
//   copied to `<file>.damaged-<ts>` once, before the first write over it.
// - damaged (not JSON, or the parser refuses its shape): the file is renamed aside to
//   `<file>.damaged-<ts>`, logged once, and the store starts fresh. When the rename fails (or the
//   caller asked for quarantine:false), the file stays where it is and writes to it are refused.
// - newer (saved by a newer Sova) or unreadable now (EACCES, EIO, EMFILE, a directory at the path):
//   the file is left untouched and writes to it are refused, until a later read succeeds.
// The refusals are per process (StoreBlockedError), so an empty store is never written over a file
// this process could not use.
//
// Writing (writeStoreAtomic) goes to a temp file `<file>.<pid>.<8 hex>.tmp` in the same folder,
// opened exclusively, then renamed over the target: a reader sees the old file or the new one, never
// half of either. No fsync unless `durable` asks for it.
//
// Creating (createFileExclusive) links a fully written temp file into place, so the target appears
// whole or not at all, and an existing target is refused (EEXIST) as an exclusive create would be.
//
// pi-config/extensions/state-file/state-file.ts is this file's write half, copied (pi-config imports
// nothing from Sova); pi-config/extensions/state-file/parity.ts holds the cases both must pass.
import * as fs from "node:fs";
import { randomBytes } from "node:crypto";
import { basename, dirname, join, resolve } from "node:path";

export type StoreParse<T> = { ok: true; value: T; dropped?: number } | { ok: false; why: string; newer?: true };

export type StoreRead<T> =
  | { state: "missing" }
  | { state: "ok"; value: T; dropped: number }
  | { state: "damaged" | "newer" | "unreadable"; why: string; aside?: string };

export type StoreBlockedState = "damaged" | "newer" | "unreadable";

/** A write refused because the last read of this file found it damaged in place, newer or unreadable. */
export class StoreBlockedError extends Error {
  readonly file: string;
  readonly state: StoreBlockedState;
  readonly why: string;
  constructor(file: string, state: StoreBlockedState, why: string) {
    super(blockedSentence(file, state, why));
    this.name = "StoreBlockedError";
    this.file = file;
    this.state = state;
    this.why = why;
  }
}

function blockedSentence(file: string, state: StoreBlockedState, why: string): string {
  if (state === "newer") return `${file} was saved by a newer version of Sova (${why}); it is left as it is until Sova is updated`;
  if (state === "unreadable") return `${file} can't be read right now (${why}); it is left as it is until it can`;
  return `${file} is damaged (${why}) and could not be kept aside; it is left as it is`;
}

/** The file system calls the writers make; tests stand in for one to inject a failure. */
export type StateFileIo = {
  openSync: (file: string, flags: string, mode?: number) => number;
  writeSync: (fd: number, buffer: Uint8Array, offset: number, length: number) => number;
  fsyncSync: (fd: number) => void;
  closeSync: (fd: number) => void;
  renameSync: (from: string, to: string) => void;
  linkSync: (existing: string, target: string) => void;
  unlinkSync: (file: string) => void;
};

const realIo: StateFileIo = {
  openSync: (file, flags, mode) => fs.openSync(file, flags, mode),
  writeSync: (fd, buffer, offset, length) => fs.writeSync(fd, buffer, offset, length),
  fsyncSync: (fd) => fs.fsyncSync(fd),
  closeSync: (fd) => fs.closeSync(fd),
  renameSync: (from, to) => fs.renameSync(from, to),
  linkSync: (existing, target) => fs.linkSync(existing, target),
  unlinkSync: (file) => fs.unlinkSync(file),
};
let io: StateFileIo = realIo;

/** Tests replace some of the calls (a failing write, a refused link); null restores the real ones. */
export function setStateFileIoForTest(over: Partial<StateFileIo> | null): void {
  io = over ? { ...realIo, ...over } : realIo;
}

const DEFAULT_MODE = 0o666; // as writeFileSync: the umask applies

// ── Per-process memory of what the last read found ───────────────────────────

const blocked = new Map<string, { state: StoreBlockedState; why: string }>();
/** Files read with entries skipped: copied aside once, before the first write over them. */
const copyBeforeWrite = new Map<string, string>();
/** What was last logged per file, so a store re-read on every call logs a problem once. */
const logged = new Map<string, string>();

const keyOf = (file: string): string => resolve(file);

/** Why writes to `file` are refused now (its last read found it damaged in place, newer or unreadable), or null. */
export function storeBlocked(file: string): { state: StoreBlockedState; why: string } | null {
  return blocked.get(keyOf(file)) ?? null;
}

/** Tests: forget every file's last read. */
export function resetStateFileForTest(): void {
  blocked.clear();
  copyBeforeWrite.clear();
  logged.clear();
}

/** Log a file's problem the first time this process meets it (a store may re-read on every call). */
function logOnce(key: string, problem: string, line: string): void {
  if (logged.get(key) === problem) return;
  logged.set(key, problem);
  console.warn(line);
}

function errCode(err: unknown): string | undefined {
  return err && typeof err === "object" && "code" in err && typeof err.code === "string" ? err.code : undefined;
}

function errText(err: unknown): string {
  const code = errCode(err);
  const msg = err instanceof Error ? err.message : String(err);
  return code && !msg.includes(code) ? `${code}: ${msg}` : msg;
}

/** A name beside `file` for a kept-aside copy, unused right now. */
function asideName(file: string): string {
  const base = `${file}.damaged-${Date.now()}`;
  let name = base;
  for (let n = 1; fs.existsSync(name); n++) name = `${base}-${n}`;
  return name;
}

// ── Reading ──────────────────────────────────────────────────────────────────

/**
 * Read a JSON state file and tell missing, ok, damaged, newer and unreadable apart. `parse` gets the
 * parsed JSON and judges its shape: `{ok:false, newer:true}` when a version this code doesn't know
 * saved it, `{ok:false}` when it is damaged, `dropped` when it skipped entries it could not use.
 * A damaged file is renamed aside (`quarantine:false` leaves it in place); `label` names the store in
 * the log line.
 */
export function readStore<T>(file: string, parse: (raw: unknown) => StoreParse<T>, opts?: { quarantine?: boolean; label?: string }): StoreRead<T> {
  const key = keyOf(file);
  const label = opts?.label ?? basename(file);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    if (errCode(err) === "ENOENT") return settled(key, { state: "missing" });
    const why = errText(err);
    blocked.set(key, { state: "unreadable", why });
    logOnce(key, `unreadable ${why}`, `[state] ${label}: can't read ${file} (${why}); left as it is, writes refused until it can be read`);
    return { state: "unreadable", why };
  }
  let judged: StoreParse<T>;
  try {
    const raw: unknown = JSON.parse(text);
    try {
      judged = parse(raw);
    } catch (err) {
      judged = { ok: false, why: `its reader threw: ${err instanceof Error ? err.message : String(err)}` };
    }
  } catch (err) {
    judged = { ok: false, why: `not JSON: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (judged.ok) {
    const dropped = Math.max(0, judged.dropped ?? 0);
    const read = settled<T>(key, { state: "ok", value: judged.value, dropped });
    if (dropped > 0) copyBeforeWrite.set(key, label);
    return read;
  }
  if (judged.newer) {
    blocked.set(key, { state: "newer", why: judged.why });
    logOnce(key, `newer ${judged.why}`, `[state] ${label}: ${file} was saved by a newer Sova (${judged.why}); left as it is, writes refused until Sova is updated`);
    return { state: "newer", why: judged.why };
  }
  if (opts?.quarantine === false) {
    blocked.set(key, { state: "damaged", why: judged.why });
    logOnce(key, `damaged ${judged.why}`, `[state] ${label}: ${file} is damaged (${judged.why}); left in place, writes refused`);
    return { state: "damaged", why: judged.why };
  }
  const aside = asideName(file);
  try {
    io.renameSync(file, aside);
  } catch (err) {
    if (errCode(err) === "ENOENT") return settled(key, { state: "missing" }); // another process moved it first
    const why = `${judged.why}; keeping it aside failed: ${errText(err)}`;
    blocked.set(key, { state: "damaged", why });
    logOnce(key, `damaged ${why}`, `[state] ${label}: ${file} is damaged (${why}); left in place, writes refused`);
    return { state: "damaged", why };
  }
  blocked.delete(key);
  copyBeforeWrite.delete(key);
  logged.delete(key);
  console.warn(`[state] ${label}: ${file} was damaged (${judged.why}); kept aside as ${aside}, starting fresh`);
  return { state: "damaged", why: judged.why, aside };
}

/** A read that found the file usable (or absent): writes go ahead again. */
function settled<T>(key: string, read: StoreRead<T>): StoreRead<T> {
  blocked.delete(key);
  logged.delete(key);
  if (read.state === "missing") copyBeforeWrite.delete(key);
  return read;
}

// ── Writing ──────────────────────────────────────────────────────────────────

function toBytes(data: string | Uint8Array): Uint8Array {
  return typeof data === "string" ? Buffer.from(data, "utf8") : data;
}

function writeAll(fd: number, bytes: Uint8Array): void {
  let off = 0;
  while (off < bytes.length) off += io.writeSync(fd, bytes, off, bytes.length - off);
}

/** Write `bytes` to a new file at `file` (exclusive create), closing it; fsync first when durable. */
function writeNew(file: string, bytes: Uint8Array, mode: number, durable: boolean): void {
  const fd = io.openSync(file, "wx", mode);
  try {
    writeAll(fd, bytes);
    if (durable) io.fsyncSync(fd);
  } finally {
    io.closeSync(fd);
  }
}

function fsyncDir(dir: string): void {
  try {
    const fd = io.openSync(dir, "r");
    try {
      io.fsyncSync(fd);
    } finally {
      io.closeSync(fd);
    }
  } catch {
    // best effort: some platforms can't fsync a folder; the rename already happened
  }
}

function removeQuietly(file: string): void {
  try {
    io.unlinkSync(file);
  } catch {
    // already gone
  }
}

const hex8 = (): string => randomBytes(4).toString("hex");

/**
 * Replace `file` with `data` atomically: a temp file `<file>.<pid>.<8 hex>.tmp` beside it, then a
 * rename. The rename puts a new file in place, so the old file's mode is not kept: a private file
 * passes its `mode` (0o600) on every write. Throws on failure, with the temp removed and the old file untouched; throws
 * StoreBlockedError when readStore last found `file` damaged in place, newer or unreadable.
 * `durable` fsyncs the file and its folder (off by default).
 */
export function writeStoreAtomic(file: string, data: string | Uint8Array, opts?: { mode?: number; durable?: boolean }): void {
  const key = keyOf(file);
  const block = blocked.get(key);
  if (block) throw new StoreBlockedError(file, block.state, block.why);
  const pending = copyBeforeWrite.get(key);
  if (pending !== undefined) {
    const aside = asideName(file);
    try {
      fs.copyFileSync(file, aside, fs.constants.COPYFILE_EXCL);
      console.warn(`[state] ${pending}: ${file} had entries that could not be read; the file is kept as ${aside}`);
    } catch (err) {
      if (errCode(err) !== "ENOENT") throw err;
    }
    copyBeforeWrite.delete(key);
  }
  const durable = opts?.durable === true;
  const dir = dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.${hex8()}.tmp`;
  try {
    writeNew(tmp, toBytes(data), opts?.mode ?? DEFAULT_MODE, durable);
    io.renameSync(tmp, file);
  } catch (err) {
    removeQuietly(tmp);
    throw err;
  }
  if (durable) fsyncDir(dir);
}

/** writeStoreAtomic of `value` as JSON: compact, or 2-space indented with a final newline when `pretty`. */
export function writeJsonStore(file: string, value: unknown, opts?: { mode?: number; durable?: boolean; pretty?: boolean }): void {
  const text = opts?.pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value);
  if (typeof text !== "string") throw new TypeError(`${file}: the value has no JSON form`);
  writeStoreAtomic(file, opts?.pretty ? `${text}\n` : text, { mode: opts?.mode, durable: opts?.durable });
}

const LINK_REFUSED = new Set(["EPERM", "EACCES", "ENOTSUP", "EOPNOTSUPP", "EXDEV", "ENOSYS"]);

/**
 * Create `file` with `data`, failing with EEXIST when it exists: a temp `.<name>.<pid>.<8 hex>.tmp`
 * in the same folder, written in full, then hard-linked into place (never renamed: a rename would
 * replace an existing file). A crash leaves no partial target. Where the file system refuses links,
 * an exclusive create of the target instead (removed again if its write fails).
 */
export function createFileExclusive(file: string, data: string | Uint8Array, opts?: { mode?: number; durable?: boolean }): void {
  const durable = opts?.durable === true;
  const mode = opts?.mode ?? DEFAULT_MODE;
  const bytes = toBytes(data);
  const dir = dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.${basename(file)}.${process.pid}.${hex8()}.tmp`);
  try {
    writeNew(tmp, bytes, mode, durable);
    try {
      io.linkSync(tmp, file);
    } catch (err) {
      const code = errCode(err);
      if (!code || !LINK_REFUSED.has(code)) throw err;
      createInPlace(file, bytes, mode, durable);
    }
  } finally {
    removeQuietly(tmp);
  }
  if (durable) fsyncDir(dir);
}

function createInPlace(file: string, bytes: Uint8Array, mode: number, durable: boolean): void {
  const fd = io.openSync(file, "wx", mode); // EEXIST when it exists, as the link would be
  try {
    writeAll(fd, bytes);
    if (durable) io.fsyncSync(fd);
  } catch (err) {
    try {
      io.closeSync(fd);
    } catch {
      // the write already failed; the half-made file goes either way
    }
    removeQuietly(file); // ours: created exclusively just now
    throw err;
  }
  io.closeSync(fd);
}
