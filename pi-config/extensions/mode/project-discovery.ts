/**
 * Project minor modes, the filesystem half: find the checkout a chat runs in, read its
 * `.sova/minor-modes/<id>/` folders, hash what their tools run. Node builtins only (no pi, no git process),
 * so the mode extension and Sova's server share it. The format is project-format.ts.
 */

import { createHash } from "node:crypto";
import { closeSync, existsSync, lstatSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import {
	BUILTIN_MINOR_NAMES,
	isProjectModeId,
	ModeFileError,
	parseModeFile,
	PROJECT_MODE_BYTES_MAX,
	PROJECT_MODE_ENTRY,
	PROJECT_MODE_FILES_MAX,
	PROJECT_MODE_ID_MAX,
	PROJECT_MODES_DIR,
	projectModeBlock,
	saidName,
	snapshotShaInput,
	hasActions,
	toolFiles,
	toolsHashInput,
	type ModeActions,
	type ProjectModeFile,
	type ProjectModeListing,
	type ProjectModeProblem,
	type ProjectModeSnapshot,
	type ProjectModeTool,
} from "./project-format.ts";

export const sha256 = (data: string | Buffer): string => createHash("sha256").update(data).digest("hex");

/**
 * The checkout a cwd is in: the nearest ancestor (the cwd included) holding `.git` (a directory, or a
 * worktree's `.git` file), else the cwd itself. Null for a relative cwd (a remote cwd is the caller's to refuse
 * first) or one that is not a directory.
 */
export function checkoutRootOf(cwd: string): string | null {
	if (!isAbsolute(cwd)) return null;
	const start = resolve(cwd);
	try {
		if (!statSync(start).isDirectory()) return null;
	} catch {
		return null;
	}
	for (let dir = start; ; dir = dirname(dir)) {
		if (existsSync(join(dir, ".git"))) return dir;
		if (dirname(dir) === dir) return start;
	}
}

/** A mode folder past PROJECT_MODE_FILES_MAX files or PROJECT_MODE_BYTES_MAX bytes. */
export class ModeFolderTooLarge extends Error {}

/**
 * Every file in a mode folder but its top-level MODE.md, recursively (dotfiles included), as `./<path>` → sha256
 * hex of its bytes. A symlink is hashed as its target path, never followed (the runner refuses one pointing out of
 * the folder); anything that is neither a file, a directory nor a symlink is hashed by its kind. Throws
 * ModeFolderTooLarge past the caps; an unreadable entry hashes as "unreadable".
 */
export function folderFileShas(dir: string): Record<string, string> {
	const reading = folderFileSteps(dir);
	for (;;) {
		const step = reading.next();
		if (step.done) return step.value;
	}
}

/** What folderFileSteps read last of a folder, kept by a caller that reads it often. */
export interface FolderReading {
	/** Every entry's size and its modified and change times. */
	sig: string;
	shas: Record<string, string>;
}

export interface FolderReadOptions {
	/** The last reading of each folder: with every size and time as it was then, no byte is read again. */
	last?: Map<string, FolderReading>;
	/** What to add to a symlink's own line; it may throw to refuse the folder. */
	link?(path: string, child: string): string;
}

/** Bytes hashed, and entries looked at, before a step ends. */
const STEP_BYTES = 2 * 1024 * 1024;
const STEP_ENTRIES = 64;
/** An entry changed this recently could change again under the same time, so that reading isn't kept. */
const FRESH_MS = 50;

/** sha256 hex of a file's bytes, a part at a time; throws when it can't be read. */
export function* fileShaSteps(path: string, stepBytes = STEP_BYTES): Generator<void, string> {
	const hash = createHash("sha256");
	const fd = openSync(path, "r");
	try {
		const chunk = Buffer.allocUnsafe(256 * 1024);
		let since = 0;
		for (let n = readSync(fd, chunk); n > 0; n = readSync(fd, chunk)) {
			hash.update(chunk.subarray(0, n));
			since += n;
			if (since < stepBytes) continue;
			since = 0;
			yield;
		}
	} finally {
		closeSync(fd);
	}
	return hash.digest("hex");
}

/** folderFileShas as a generator that yields every few files or bytes, so a server can read a large folder in steps. */
export function* folderFileSteps(dir: string, opts: FolderReadOptions = {}): Generator<void, Record<string, string>> {
	const out: Record<string, string> = {};
	const found: { child: string; kind: string; size: number }[] = [];
	const sig: string[] = [];
	const started = Date.now();
	let fresh = false;
	let bytes = 0;
	let looked = 0;
	const folders = [""];
	while (folders.length > 0) {
		const rel = folders.pop()!;
		let names: string[];
		try {
			names = readdirSync(join(dir, rel)).sort();
		} catch {
			out[`./${rel}`] = "unreadable";
			sig.push(`${rel}\0unreadable`);
			continue;
		}
		for (const name of names) {
			const child = rel === "" ? name : `${rel}/${name}`;
			if (child === PROJECT_MODE_ENTRY) continue;
			if (++looked % STEP_ENTRIES === 0) yield;
			let st: ReturnType<typeof lstatSync>;
			try {
				st = lstatSync(join(dir, child));
			} catch {
				out[`./${child}`] = "unreadable";
				sig.push(`${child}\0unreadable`);
				continue;
			}
			if (st.isDirectory()) {
				folders.push(child);
				continue;
			}
			const kind = st.isSymbolicLink() ? "symlink" : st.isFile() ? "file" : "other";
			found.push({ child, kind, size: st.size });
			if (found.length > PROJECT_MODE_FILES_MAX) throw new ModeFolderTooLarge(`the mode folder has more than ${PROJECT_MODE_FILES_MAX} files`);
			bytes += st.size;
			if (bytes > PROJECT_MODE_BYTES_MAX) throw new ModeFolderTooLarge(`the mode folder holds more than ${PROJECT_MODE_BYTES_MAX / (1024 * 1024)} MB`);
			if (Math.abs(started - st.ctimeMs) < FRESH_MS || st.ctimeMs > started) fresh = true;
			sig.push(`${child}\0${kind}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`);
		}
	}
	// A link's own line is read every time: where it leads can change with nothing in the folder changing.
	for (const { child, kind } of found) {
		if (kind !== "symlink") continue;
		const path = join(dir, child);
		const more = opts.link?.(path, child) ?? "";
		try {
			out[`./${child}`] = `symlink:${sha256(readlinkSync(path))}${more}`;
		} catch {
			out[`./${child}`] = "unreadable";
		}
		sig.push(`${child}\0${out[`./${child}`]}`);
	}
	const now = sig.sort().join("\n");
	const last = opts.last?.get(dir);
	if (last?.sig === now) return { ...last.shas };
	let since = 0;
	for (const { child, kind, size } of found) {
		if (kind === "symlink") continue;
		if (kind !== "file") {
			out[`./${child}`] = "other";
			continue;
		}
		try {
			out[`./${child}`] = yield* fileShaSteps(join(dir, child));
			since += Math.min(size, STEP_BYTES);
		} catch {
			out[`./${child}`] = "unreadable";
		}
		if (++looked % STEP_ENTRIES === 0 || since >= STEP_BYTES) {
			since = 0;
			yield;
		}
	}
	if (!fresh) opts.last?.set(dir, { sig: now, shas: { ...out } });
	else opts.last?.delete(dir);
	return out;
}

/**
 * The approval hash of what a mode runs as it is on disk now: the declared tools (and its commands and hooks, when
 * it has them) and every file in the mode folder (toolsHashInput); "" for a mode that declares none of them. A
 * folder past the caps hashes as "too-large", which no approval ever matches.
 */
export function toolsHashOf(dir: string, tools: readonly ProjectModeTool[], actions?: ModeActions): string {
	if (tools.length === 0 && !hasActions(actions)) return "";
	try {
		return sha256(toolsHashInput(tools, folderFileShas(dir), actions));
	} catch (error) {
		if (error instanceof ModeFolderTooLarge) return "too-large";
		throw error;
	}
}

/** What a mode folder's MODE.md declares, every tool file it names being there; no other file's bytes are read. */
export interface ModeDeclaration {
	id: string;
	dir: string;
	parsed: ProjectModeFile;
	/** sha256 hex of MODE.md's bytes, the very ones `parsed` was read from. */
	entrySha: string;
}

/** One mode folder's declaration read now, or the problem that makes it broken. */
export function readModeDeclaration(modesDir: string, id: string): ModeDeclaration | ProjectModeProblem {
	const dir = join(modesDir, id);
	if (!isProjectModeId(id)) {
		return { id, kind: "bad-id", path: dir, error: `${saidName(id)} is not a mode name: lowercase letters, digits and hyphens, starting with a letter, at most ${PROJECT_MODE_ID_MAX} characters` };
	}
	if (BUILTIN_MINOR_NAMES.includes(id)) return { id, kind: "clash", path: dir, error: `"${id}" is the name of a built-in minor mode; rename the folder` };
	const file = join(dir, PROJECT_MODE_ENTRY);
	let bytes: Buffer;
	try {
		bytes = readFileSync(file);
	} catch {
		return { id, kind: "no-entry", path: dir, error: `no ${PROJECT_MODE_ENTRY} in the folder` };
	}
	try {
		const parsed = parseModeFile(bytes.toString("utf8"));
		const missing = toolFiles(parsed.tools, { commands: parsed.commands, hooks: parsed.hooks }).find((rel) => {
			try {
				return !statSync(join(dir, rel.slice(2))).isFile();
			} catch {
				return true;
			}
		});
		if (missing) return { id, kind: "parse", path: file, error: `tool file ${saidName(missing)} is not a file in the mode folder` };
		return { id, dir, parsed, entrySha: sha256(bytes) };
	} catch (error) {
		return { id, kind: "parse", path: file, error: error instanceof ModeFileError ? error.message : `can't read MODE.md: ${error instanceof Error ? error.message : String(error)}` };
	}
}

/** What a folder too large to approve is told. */
export const tooLargeText = (error: ModeFolderTooLarge): string => `${error.message}; a mode with tools is approved as its whole folder, so keep it small`;

/** The copy a declaration makes, approved as `toolsHash`. */
export function snapshotOf({ id, dir, parsed }: ModeDeclaration, toolsHash: string, owner?: ProjectModeSnapshot["owner"]): ProjectModeSnapshot {
	const kept = {
		description: parsed.description,
		workers: parsed.workers,
		tools: parsed.tools,
		// Only when declared: a mode without them keeps the copy (and sha) it always had.
		...(parsed.commands ? { commands: parsed.commands } : {}),
		...(parsed.hooks ? { hooks: parsed.hooks } : {}),
		text: projectModeBlock(id, dir, parsed.body),
		toolsHash,
		...(owner ? { owner } : {}),
	};
	return { v: 1, id, dir, ...kept, sha: sha256(snapshotShaInput(kept)) };
}

/** One mode folder read now: its snapshot, or the problem that makes it broken. */
export function readProjectMode(modesDir: string, id: string): ProjectModeSnapshot | ProjectModeProblem {
	const read = readModeDeclaration(modesDir, id);
	if ("kind" in read) return read;
	const { tools } = read.parsed;
	const actions: ModeActions = { commands: read.parsed.commands, hooks: read.parsed.hooks };
	if (tools.length === 0 && !hasActions(actions)) return snapshotOf(read, "");
	try {
		return snapshotOf(read, sha256(toolsHashInput(tools, folderFileShas(read.dir), actions)));
	} catch (error) {
		if (error instanceof ModeFolderTooLarge) return { id, kind: "parse", path: read.dir, error: tooLargeText(error) };
		return { id, kind: "parse", path: join(read.dir, PROJECT_MODE_ENTRY), error: `can't read MODE.md: ${error instanceof Error ? error.message : String(error)}` };
	}
}

/**
 * Every project mode of the checkout `cwd` is in, read now: usable modes and broken folders, each sorted by
 * folder name. One bad folder never hides another. No folder, no modes; never throws.
 */
export function discoverProjectModes(cwd: string): ProjectModeListing {
	const root = checkoutRootOf(cwd);
	if (root === null) return { root: null, name: "", modes: [], problems: [] };
	const listing: ProjectModeListing = { root, name: basename(root), modes: [], problems: [] };
	const modesDir = join(root, PROJECT_MODES_DIR);
	let names: string[];
	try {
		names = readdirSync(modesDir, { withFileTypes: true })
			.filter((entry) => entry.isDirectory())
			.map((entry) => entry.name)
			.filter((name) => !name.startsWith("."))
			.sort();
	} catch {
		return listing;
	}
	for (const name of names) {
		const read = readProjectMode(modesDir, name);
		if ("kind" in read) listing.problems.push(read);
		else listing.modes.push(read);
	}
	return listing;
}
