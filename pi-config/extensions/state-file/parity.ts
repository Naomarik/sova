// Runs the cases in parity-cases.json against one copy of the state-file writer. Both copies' tests
// call it (this folder's state-file.test.ts, and Sova's server/state-file.test.ts), so the copies
// can't drift apart: a case one fails, the other's test still checks. Node built-ins only.
import assert from "node:assert/strict";
import * as fs from "node:fs";
import path from "node:path";
import type { StateFileIo } from "./state-file.ts";

/** What a copy must export for the parity cases. */
export type StateFileWriter = {
	writeStoreAtomic: (file: string, data: string | Uint8Array, opts?: { mode?: number; durable?: boolean }) => void;
	writeJsonStore: (file: string, value: unknown, opts?: { mode?: number; durable?: boolean; pretty?: boolean }) => void;
	setStateFileIoForTest: (over: Partial<StateFileIo> | null) => void;
};

type Expect = {
	content?: string;
	contentBase64?: string;
	absent?: true;
	isDirectory?: true;
	mode?: number | "umask";
	fsyncs?: number;
	temps?: number;
	distinctTemps?: true;
	throws?: string | true;
	leftovers?: string[];
};

export type ParityCase = {
	name: string;
	call: "writeStoreAtomic" | "writeJsonStore";
	target: string;
	existing?: string;
	existingMode?: number;
	data?: string;
	dataBase64?: string;
	value?: unknown;
	opts?: { mode?: number; durable?: boolean; pretty?: boolean };
	repeat?: number;
	inject?: { op: "writeSync" | "renameSync" | "fsyncSync"; code: string };
	expect: Expect;
};

export function parityCases(): ParityCase[] {
	const doc: { cases: ParityCase[] } = JSON.parse(fs.readFileSync(new URL("./parity-cases.json", import.meta.url), "utf8"));
	return doc.cases;
}

function fail(code: string): Error {
	return Object.assign(new Error(`injected ${code}`), { code });
}

/** Run one case in `root` (a fresh, empty folder); throws an assertion error on any difference. */
export function runParityCase(mod: StateFileWriter, c: ParityCase, root: string): void {
	const file = path.join(root, c.target);
	const dir = path.dirname(file);
	if (c.existing === "<dir>") fs.mkdirSync(file, { recursive: true });
	else if (c.existing !== undefined) {
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(file, c.existing, c.existingMode === undefined ? undefined : { mode: c.existingMode });
		if (c.existingMode !== undefined) fs.chmodSync(file, c.existingMode);
	}
	const temps: string[] = [];
	let fsyncs = 0;
	const injected = (op: string): void => {
		if (c.inject?.op === op) throw fail(c.inject.code);
	};
	mod.setStateFileIoForTest({
		writeSync: (fd, buffer, offset, length) => {
			injected("writeSync");
			return fs.writeSync(fd, buffer, offset, length);
		},
		fsyncSync: (fd) => {
			fsyncs++;
			injected("fsyncSync");
			fs.fsyncSync(fd);
		},
		renameSync: (from, to) => {
			temps.push(from);
			injected("renameSync");
			fs.renameSync(from, to);
		},
	});
	let thrown: unknown = null;
	try {
		for (let i = 0; i < (c.repeat ?? 1); i++) {
			if (c.call === "writeJsonStore") mod.writeJsonStore(file, c.value, c.opts);
			else mod.writeStoreAtomic(file, c.dataBase64 !== undefined ? new Uint8Array(Buffer.from(c.dataBase64, "base64")) : (c.data ?? ""), c.opts);
		}
	} catch (err) {
		thrown = err;
	} finally {
		mod.setStateFileIoForTest(null);
	}
	const e = c.expect;
	if (e.throws === undefined) assert.equal(thrown, null, `unexpected throw: ${String(thrown)}`);
	else {
		assert.notEqual(thrown, null, "expected a throw");
		if (typeof e.throws === "string") assert.equal((thrown as NodeJS.ErrnoException).code, e.throws);
	}
	if (e.content !== undefined) assert.equal(fs.readFileSync(file, "utf8"), e.content);
	if (e.contentBase64 !== undefined) assert.equal(fs.readFileSync(file).toString("base64"), e.contentBase64);
	if (e.absent) assert.equal(fs.existsSync(file), false, "the target exists");
	if (e.isDirectory) assert.equal(fs.statSync(file).isDirectory(), true, "the target is no longer a folder");
	if (e.mode !== undefined) {
		const want = e.mode === "umask" ? 0o666 & ~currentUmask() : e.mode;
		assert.equal((fs.statSync(file).mode & 0o777).toString(8), want.toString(8));
	}
	if (e.fsyncs !== undefined) assert.equal(fsyncs, e.fsyncs, "fsync calls");
	if (e.temps !== undefined) assert.equal(temps.length, e.temps, "temp files renamed");
	const tempName = new RegExp(`^${escapeRe(path.basename(file))}\\.${process.pid}\\.[0-9a-f]{8}\\.tmp$`);
	for (const t of temps) {
		assert.equal(path.dirname(t), dir, `temp ${t} is not beside the target`);
		assert.match(path.basename(t), tempName);
	}
	if (e.distinctTemps) assert.equal(new Set(temps).size, temps.length, `temp names repeat: ${temps.join(", ")}`);
	if (e.leftovers !== undefined) {
		const left = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n !== path.basename(file)) : [];
		assert.deepEqual(left.sort(), [...e.leftovers].sort(), "files left beside the target");
	}
}

function escapeRe(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function currentUmask(): number {
	const probe = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR ?? "/tmp"), "umask-"));
	try {
		const f = path.join(probe, "f");
		fs.writeFileSync(f, "");
		return 0o666 & ~(fs.statSync(f).mode & 0o777) & 0o777;
	} finally {
		fs.rmSync(probe, { recursive: true, force: true });
	}
}
