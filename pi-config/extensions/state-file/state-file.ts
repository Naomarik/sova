// Atomic writes of the extensions' state files (node built-ins only). Not a pi extension: no index.ts,
// never linked into the agent dir; extensions import it as a sibling (`../state-file/state-file.ts`).
//
// writeStoreAtomic writes a temp file `<file>.<pid>.<8 hex>.tmp` beside the target, opened
// exclusively, then renames it over the target: a reader sees the old file or the new one, never half
// of either. No fsync unless `durable` asks for it. On any failure the temp is removed, the old file
// is left as it was, and the error is thrown.
//
// Sova's server keeps its own copy of this write half (with the reading rules beside it); both pass
// the cases in parity.ts, so the two can't drift apart.
import * as fs from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname } from "node:path";

/** The file system calls the writer makes; tests stand in for one to inject a failure. */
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

/** Tests replace some of the calls (a failing write or rename); null restores the real ones. */
export function setStateFileIoForTest(over: Partial<StateFileIo> | null): void {
	io = over ? { ...realIo, ...over } : realIo;
}

const DEFAULT_MODE = 0o666; // as writeFileSync: the umask applies

function toBytes(data: string | Uint8Array): Uint8Array {
	return typeof data === "string" ? Buffer.from(data, "utf8") : data;
}

function writeAll(fd: number, bytes: Uint8Array): void {
	let off = 0;
	while (off < bytes.length) off += io.writeSync(fd, bytes, off, bytes.length - off);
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

/**
 * Replace `file` with `data` atomically: a temp file `<file>.<pid>.<8 hex>.tmp` beside it, then a
 * rename. Throws on failure, with the temp removed and the old file untouched. `durable` fsyncs the
 * file and its folder (off by default).
 */
export function writeStoreAtomic(file: string, data: string | Uint8Array, opts?: { mode?: number; durable?: boolean }): void {
	const durable = opts?.durable === true;
	const dir = dirname(file);
	fs.mkdirSync(dir, { recursive: true });
	const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
	try {
		const fd = io.openSync(tmp, "wx", opts?.mode ?? DEFAULT_MODE);
		try {
			writeAll(fd, toBytes(data));
			if (durable) io.fsyncSync(fd);
		} finally {
			io.closeSync(fd);
		}
		io.renameSync(tmp, file);
	} catch (error) {
		removeQuietly(tmp);
		throw error;
	}
	if (durable) fsyncDir(dir);
}

/** writeStoreAtomic of `value` as JSON: compact, or 2-space indented with a final newline when `pretty`. */
export function writeJsonStore(file: string, value: unknown, opts?: { mode?: number; durable?: boolean; pretty?: boolean }): void {
	const text = opts?.pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value);
	if (typeof text !== "string") throw new TypeError(`${file}: the value has no JSON form`);
	writeStoreAtomic(file, opts?.pretty ? `${text}\n` : text, { mode: opts?.mode, durable: opts?.durable });
}
