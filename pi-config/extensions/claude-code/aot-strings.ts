/**
 * The exact strings of a program Bun compiled ahead of time (`bun compile`, Claude Code 2.1.340 on).
 * Such a program holds no JavaScript text: each string constant is a static string record (WTF's
 * StringImpl: a 4-byte reference count that is 1 for a static string, a 4-byte length, an 8-byte
 * pointer to its characters, 4 bytes of hash) pointing into one pool of characters with nothing
 * between them. The record is what gives a string its bounds: the pool alone can't tell
 * `claude-opus-5` from the start of `claude-opus-5-6`. Pure, imports nothing: the bytes come in, the
 * matching strings go out. Reads 64-bit little-endian ELF programs (Linux), whose pointers are plain
 * addresses; the macOS build keeps its strings another way, which this doesn't read.
 */

/** Marks a Bun AOT program: the header of its `.bun_aot` section. */
const AOT_MARK = "BUNAOTTB";
/** Strings longer than this aren't looked at: what callers want here are names. */
const MAX_LENGTH = 256;

interface Segment {
	vmaddr: bigint;
	fileoff: number;
	filesize: number;
}

export interface AotStrings {
	/** Every distinct string `keep` accepted. */
	strings: Set<string>;
	/** How many string records the program holds: a few means the layout wasn't understood. */
	records: number;
}

/** Where ASCII `text` first occurs in `bytes` at or after `from`, or -1. */
export function indexOfText(bytes: Uint8Array, text: string, from = 0): number {
	const codes = [...text].map((c) => c.charCodeAt(0));
	for (let i = bytes.indexOf(codes[0]!, from); i >= 0 && i + codes.length <= bytes.length; i = bytes.indexOf(codes[0]!, i + 1)) {
		let j = 1;
		while (j < codes.length && bytes[i + j] === codes[j]) j++;
		if (j === codes.length) return i;
	}
	return -1;
}

/** The loaded segments of a 64-bit little-endian ELF file (program headers of type LOAD). */
function elfSegments(view: DataView): Segment[] | undefined {
	if (view.byteLength < 64 || view.getUint32(0, false) !== 0x7f454c46) return undefined;
	if (view.getUint8(4) !== 2 || view.getUint8(5) !== 1) return undefined;
	const phoff = Number(view.getBigUint64(0x20, true));
	const phentsize = view.getUint16(0x36, true);
	const phnum = view.getUint16(0x38, true);
	const out: Segment[] = [];
	for (let i = 0; i < phnum; i++) {
		const at = phoff + i * phentsize;
		if (at + 56 > view.byteLength) return undefined;
		if (view.getUint32(at, true) !== 1) continue;
		out.push({ fileoff: Number(view.getBigUint64(at + 8, true)), vmaddr: view.getBigUint64(at + 16, true), filesize: Number(view.getBigUint64(at + 32, true)) });
	}
	return out;
}

/** The file offset of a pointer into the loaded image, or -1. */
function resolver(segments: Segment[]): (ptr: bigint) => number {
	return (va) => {
		for (const s of segments) {
			if (va >= s.vmaddr && va < s.vmaddr + BigInt(s.filesize)) return s.fileoff + Number(va - s.vmaddr);
		}
		return -1;
	};
}

/**
 * The strings of `bytes` that `keep` accepts, or undefined when `bytes` is no Bun AOT program this
 * reads. A compiled program in a container this doesn't read (Mach-O: macOS keeps its strings
 * another way) gives no records. `first`, when given, is the one first character every wanted string
 * has: a cheap skip.
 */
export function aotStrings(bytes: Uint8Array, keep: (s: string) => boolean, first?: string): AotStrings | undefined {
	if (indexOfText(bytes, AOT_MARK) < 0) return undefined;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const segments = elfSegments(view);
	if (!segments) return { strings: new Set(), records: 0 };
	const resolve = resolver(segments);
	const firstCode = first?.charCodeAt(0);
	const strings = new Set<string>();
	let records = 0;
	const end = bytes.length - 24;
	for (let at = 0; at <= end; at += 8) {
		if (view.getUint32(at, true) !== 1) continue;
		const length = view.getUint32(at + 4, true);
		if (length === 0 || length > MAX_LENGTH) continue;
		const chars = resolve(view.getBigUint64(at + 8, true));
		if (chars < 0 || chars + length > bytes.length) continue;
		records++;
		if (firstCode !== undefined && bytes[chars] !== firstCode) continue;
		const s = String.fromCharCode(...bytes.subarray(chars, chars + length));
		if (keep(s)) strings.add(s);
	}
	return { strings, records };
}
