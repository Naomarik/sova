/**
 * Which files in a spec draft's folder are the draft's, and every copy of one that must keep to that. The draft tool's
 * own are `draft.json`, `base/`, `spec/` and `evidence/`; anything else there (the agreed list `agreed.md`, the first
 * wording `first-wording/`, the worker reports `reports/`, a stray file) is never read by a landing, never counts as a
 * change of the draft and never stops anything, whatever state it is in. Used by the worktree tool and by Sova's server
 * (it imports this file, never the reverse). Node builtins and the spec tools' own layout.mjs only.
 */
import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { AGREED_FILE, FIRST_WORDING_DIR, REPORTS_DIR, onlyKeptBeside } from "../spec/core/layout.mjs";

/** A folder holding only what a chat keeps beside a draft and its ignore file is no draft: the draft tool's one rule. */
export { onlyKeptBeside };

export const DRAFT_JSON = "draft.json";
/** The draft tool's folders in a draft. */
export const DRAFT_DIRS = ["base", "evidence", "spec"] as const;
/** The draft tool's own files: all a landing copies, reads or compares. */
export const DRAFT_PARTS: readonly string[] = [DRAFT_JSON, ...DRAFT_DIRS];
/** What a chat keeps beside a draft, its only copy: never landed, never lost. */
export const KEPT_BESIDE: readonly string[] = [AGREED_FILE, FIRST_WORDING_DIR, REPORTS_DIR];

/** Whether `rel` (a path inside a draft's folder) is one of the draft tool's own files. */
export const isDraftPart = (rel: string): boolean => DRAFT_PARTS.includes(rel.split("/")[0]!);

/** An entry is there, whatever it is (a dangling link too). */
export const there = (p: string): boolean => {
	try {
		lstatSync(p);
		return true;
	} catch {
		return false;
	}
};

/** The draft in `from` copied to `to` for a landing: its own files alone. Nothing for a folder that is no draft. */
export function copyDraftParts(from: string, to: string): void {
	if (onlyKeptBeside(from)) return;
	mkdirSync(to, { recursive: true });
	for (const n of DRAFT_PARTS) if (there(join(from, n))) cpSync(join(from, n), join(to, n), { recursive: true });
}

/** The draft in `dir` put back as copyDraftParts kept it in `kept`; everything else in the folder is left untouched. */
export function putBackDraftParts(kept: string, dir: string): void {
	for (const n of DRAFT_PARTS) rmSync(join(dir, n), { recursive: true, force: true });
	copyDraftParts(kept, dir);
}

/** One entry copied as it is: files and folders, and links as links (never followed). Throws on anything else, before
 *  opening it (a pipe would hang the read). */
function copyEntry(from: string, to: string): void {
	const st = lstatSync(from);
	if (st.isDirectory()) {
		mkdirSync(to);
		for (const n of readdirSync(from)) copyEntry(join(from, n), join(to, n));
	} else if (st.isSymbolicLink()) symlinkSync(readlinkSync(from), to);
	else if (st.isFile()) copyFileSync(from, to);
	else throw new Error(`${from} is not a file or a folder`);
}

/**
 * A draft carried into another worktree: its own files (a failure there throws, as any copy) and whatever else its
 * folder holds, each entry whole or not at all: one that can't be copied is left out and stops nothing. `to` must not
 * exist. → the entries left out
 */
export function carryDraftFolder(from: string, to: string, opts: { verbatimSymlinks?: boolean } = {}): string[] {
	mkdirSync(to, { recursive: true });
	const left: string[] = [];
	for (const n of readdirSync(from).sort()) {
		if (DRAFT_PARTS.includes(n)) {
			cpSync(join(from, n), join(to, n), { recursive: true, ...opts });
			continue;
		}
		try {
			copyEntry(join(from, n), join(to, n));
		} catch {
			left.push(n);
			rmSync(join(to, n), { recursive: true, force: true });
		}
	}
	return left;
}

/**
 * Before the draft folder `dir` is deleted to be made again: what a chat keeps beside the draft moved into `aside` (a
 * folder of the same disk). → puts it back into `dir`, made if need be, and removes `aside`; a name the new folder
 * already has is left in `aside`, never overwritten.
 */
export function setKeptAside(dir: string, aside: string): () => void {
	const names = KEPT_BESIDE.filter((n) => there(join(dir, n)));
	if (!names.length) return () => {};
	// The ignore file that keeps them out of Git goes with them.
	const moved = there(join(dir, ".gitignore")) ? [...names, ".gitignore"] : names;
	mkdirSync(aside, { recursive: true });
	for (const n of moved) renameSync(join(dir, n), join(aside, n));
	return () => {
		mkdirSync(dir, { recursive: true });
		// The ignore file goes back over the one a new draft came with; the others are never written over.
		for (const n of moved) if (n === ".gitignore" || !there(join(dir, n))) renameSync(join(aside, n), join(dir, n));
		if (existsSync(aside) && !readdirSync(aside).length) rmSync(aside, { recursive: true, force: true });
	};
}
