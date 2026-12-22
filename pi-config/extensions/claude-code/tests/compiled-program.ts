// A stand-in for a compiled (Bun AOT) Claude Code program, laid out as the real ones are: a 64-bit ELF
// file whose one loaded segment holds the AOT mark, a pool of characters with nothing between strings,
// and the static string records (refcount 1, length, address of the characters, hash) after it. The
// strings come from tests/fixtures/claude-programs, copied from real programs; no test reads one.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MIN_STRING_RECORDS } from "../bundle-table.ts";

export interface ProgramFixture {
	version: string;
	/** How many string records the real program holds. */
	records: number;
	/** Every whole string of the real program that begins with `claude-`. */
	strings: string[];
}

export const programFixture = (version: string): ProgramFixture =>
	JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "claude-programs", `${version}.json`), "utf8")) as ProgramFixture;

export interface ProgramParts {
	/** One record each, its characters in the pool one after another. */
	strings: string[];
	/** Records pointing into characters already in the pool: [the text the record starts at, its length]. */
	inside?: [string, number][];
	/** Text in the pool that no record bounds (a prompt, say). */
	loose?: string;
	/** The text `claude --version` prints, e.g. "2.1.354 (Claude Code)". */
	versionText?: string;
	/** Records of filler strings, so the program holds as many as a real one: MIN_STRING_RECORDS by default. */
	filler?: number;
	/** Leave out the AOT mark (an older, text program). */
	noMark?: boolean;
}

const VADDR = 0x400000n;

/** The bytes of such a program. */
export function compiledProgram(parts: ProgramParts): Uint8Array {
	const filler = parts.filler ?? MIN_STRING_RECORDS;
	const head = 64 + 56;
	const text = `${parts.noMark ? "" : "BUNAOTTB"}\0${parts.versionText ?? ""}\0${parts.loose ?? ""}\0${parts.strings.join("")}x`;
	const poolAt = head;
	const recordsAt = Math.ceil((poolAt + text.length) / 8) * 8;
	const count = parts.strings.length + (parts.inside?.length ?? 0) + filler;
	const size = recordsAt + count * 24;
	const bytes = new Uint8Array(size);
	const view = new DataView(bytes.buffer);
	// ELF header: 64-bit, little-endian, one program header right after it.
	bytes.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
	view.setUint16(0x10, 2, true);
	view.setUint16(0x12, 0x3e, true);
	view.setBigUint64(0x18, VADDR, true);
	view.setBigUint64(0x20, 64n, true);
	view.setUint16(0x34, 64, true);
	view.setUint16(0x36, 56, true);
	view.setUint16(0x38, 1, true);
	// PT_LOAD of the whole file at VADDR.
	view.setUint32(64, 1, true);
	view.setBigUint64(64 + 8, 0n, true);
	view.setBigUint64(64 + 16, VADDR, true);
	view.setBigUint64(64 + 24, VADDR, true);
	view.setBigUint64(64 + 32, BigInt(size), true);
	view.setBigUint64(64 + 40, BigInt(size), true);
	for (let i = 0; i < text.length; i++) bytes[poolAt + i] = text.charCodeAt(i);
	let at = recordsAt;
	const record = (offset: number, length: number) => {
		view.setUint32(at, 1, true);
		view.setUint32(at + 4, length, true);
		view.setBigUint64(at + 8, VADDR + BigInt(offset), true);
		view.setUint32(at + 16, (offset * 2654435761) >>> 0, true);
		at += 24;
	};
	let offset = poolAt + text.length - 1 - parts.strings.join("").length;
	for (const s of parts.strings) {
		record(offset, s.length);
		offset += s.length;
	}
	for (const [start, length] of parts.inside ?? []) {
		const i = text.indexOf(start);
		if (i < 0) throw new Error(`${start} isn't in the pool`);
		record(poolAt + i, length);
	}
	for (let i = 0; i < filler; i++) record(poolAt + text.length - 1, 1);
	return bytes;
}

/** A real program's strings as a compiled program, with its version text. */
export const fixtureProgram = (version: string, over: Partial<ProgramParts> = {}): Uint8Array => {
	const f = programFixture(version);
	return compiledProgram({ strings: f.strings, versionText: `${version} (Claude Code)`, ...over });
};
