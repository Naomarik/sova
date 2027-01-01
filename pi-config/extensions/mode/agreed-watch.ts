/**
 * What a worker was handed of a draft's agreed list and promises, and the note that tells it when they
 * changed (the hand-out itself is composed by subagents/agreed-handout.ts, in the session that starts it).
 *
 * Two small files per worker, under the agent dir. The spawning session writes the first (the work tree,
 * and per draft the hash of the list and of each promise it handed over); the worker's own process writes
 * the second beside it (`.told`): what it has been told since. The newer entry of the two is what the
 * worker has, so neither side ever overwrites the other's, and a process that is reopened repeats nothing.
 *
 * AgreedWatch runs in the worker, at each tool result: a stat-only stamp first, the words only when it
 * moved. Each change is told once, with the new text whole; after a compaction the list and the worker's
 * promises are given again. What one tool result has no room for is named with its file, never cut, and with no room
 * for the names either the next result tells it all. Nothing here throws, and a list that can't be read is left as it was.
 * Node builtins and the spec core only; no pi imports.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { agreedStamp, changedPromises, listedDrafts, type ChangedPromise, type ListedDraft } from "../spec/core/agreed.mjs";

/** Names the worker's state file to its process (set at spawn, spec on). */
export const AGREED_STATE_ENV = "SOVA_SPEC_AGREED_FILE";

/** Under the agent dir: what a spec-on worker was handed (`agreed/`) and its census state (`landed/`), a file for each by its worker key. */
export const SPEC_HOOK_STATE = "spec-hooks";
/** One worker in every chat: the key of the session that started it (sessionDirKey) and its ag_NN. */
export const workerKeyOf = (sessionKey: string, id: string): string => `${sessionKey.slice(0, 112)}-${id}`;
export const agreedStateFile = (agentDir: string, workerKey: string): string => join(agentDir, SPEC_HOOK_STATE, "agreed", `${workerKey}.json`);

/**
 * What one tool result may carry, its tool's own output with it. Claude Code takes one of more than 50,000 characters out
 * of the conversation and names a file in its place; pi sets no such limit, and has the same one here. A little is kept for
 * what goes around the texts.
 */
export const TOOL_RESULT_CHARS = 48_000;
/** A text as a result carries it: written as JSON. */
const sizeOf = (text: string): number => JSON.stringify(text).length;
/** What is left for a note beside these. */
export const roomBeside = (...texts: readonly string[]): number => TOOL_RESULT_CHARS - texts.reduce((n, t) => n + sizeOf(t), 0);

/** One text the the worker has: its hash, and when it got it (ms). */
export interface Had { hash: string; at: number }
export interface DraftHad {
	list?: Had;
	promises: Record<string, Had>;
	/** It was given every promise the draft changes, so one added later is its too. */
	all?: true;
	/** Its report's file for this draft. */
	report?: string;
}
export interface AgreedState {
	v: 1;
	/** Where its drafts are: the top of its own work tree; a coordinator's, of its members'. */
	roots: string[];
	/** Created with its role alone: its next instruction is its brief. */
	unbriefed?: true;
	/** Who it is, for the rules and the report file a list written after its start brings. Older state files also
	 *  carried a shared `reportsDir`; reports now live beside each draft (drafts[*].report), so it is ignored. */
	worker?: { name: string; writes: boolean; teamAsk?: boolean; coordinator?: boolean; review?: { duty: "alone" | "reviewer" | "last" | "coordinator"; draft: string }; reportsDir?: string };
	/** The rules as an instruction brought them (it started with no list, so its system prompt has none): given again after a compaction. */
	rules?: string;
	drafts: Record<string, DraftHad>;
}
interface Told { v: 1; drafts: Record<string, DraftHad>; /** Compacted since: everything is given again. */ again?: true }

const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const readJson = <T>(file: string): T | undefined => {
	try {
		const v: unknown = JSON.parse(readFileSync(file, "utf8"));
		return obj(v) && v.v === 1 && obj(v.drafts) ? (v as unknown as T) : undefined;
	} catch {
		return undefined;
	}
};
const writeJson = (file: string, value: unknown): void => {
	try {
		mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
		const tmp = `${file}.${process.pid}.tmp`;
		writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
		renameSync(tmp, file);
	} catch { /* a worker is never stopped for it */ }
};
const toldFile = (file: string): string => `${file}.told`;

export const readAgreedState = (file: string): AgreedState | undefined => {
	const state = readJson<AgreedState>(file);
	return Array.isArray(state?.roots) ? state : undefined;
};
/** The listed drafts of every root, by name; of two with one name, the first root's. */
export function draftsIn(roots: readonly string[]): { drafts: ListedDraft[]; doubles: ListedDraft[] } {
	const drafts = new Map<string, ListedDraft>();
	const doubles: ListedDraft[] = [];
	for (const d of [...new Set(roots)].flatMap(listedDrafts)) drafts.has(d.name) ? doubles.push(d) : drafts.set(d.name, d);
	return { drafts: [...drafts.values()], doubles };
}
/** Write what the worker was handed. `fresh`: it starts (or starts again) with it, so what it was told before is void. */
export function writeAgreedState(file: string, state: AgreedState, fresh = false): void {
	if (fresh) try { rmSync(toldFile(file), { force: true }); } catch { /* an older entry loses to the newer one anyway */ }
	writeJson(file, state);
}

const newest = (a: Had | undefined, b: Had | undefined): Had | undefined => (!a ? b : !b ? a : b.at >= a.at ? b : a);

// ── The words ────────────────────────────────────────────────────────────────

/** agreed.md whole, between tags so its own headings can't be read as the instructions around it. */
export const listText = (draft: string, text: string): string => `<agreed-list draft="${draft}">\n${text}${text.endsWith("\n") ? "" : "\n"}</agreed-list>`;
/** One promise, whole, as the draft has it. */
export const promiseText = (draft: string, p: ChangedPromise): string =>
	p.state === "removed" ? `${p.id}: draft \`${draft}\` removes this promise.`
	: !p.text ? `${p.id}: its words in draft \`${draft}\` can't be read now (${p.file}).`
	: `<promise id="${p.id}" draft="${draft}">\n${p.text}${p.text.endsWith("\n") ? "" : "\n"}</promise>`;
/** When a copy was taken: two copies of one text can reach a worker out of order. */
export const asOf = (at: number): string => `as the draft had it at ${new Date(at).toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC")}; a copy with a later time replaces it`;

// ── The watch ────────────────────────────────────────────────────────────────

/** One thing to tell, whole. `name`: what it is called where there is no room for it, and the file that has it. None: it is always told whole. */
interface Part { text: string; name?: string; file?: string }
/** What isn't here whole, each by its name, those of one file together. */
function elsewhere(parts: readonly Part[], again: boolean): string {
	const files = new Map<string, string[]>();
	for (const p of parts) if (p.name && p.file) files.set(p.file, [...(files.get(p.file) ?? []), p.name]);
	return `${again ? "There is no room here for the words of these" : "These changed too, and there is no room here for their words"}. Read each, whole, before you go on:\n${[...files].map(([file, names]) => `- ${names.join(", ")}: in ${file}`).join("\n")}`;
}
/** A promise the draft no longer changes. */
const UNCHANGED = "unchanged";

export class AgreedWatch {
	private stamp: string | undefined;
	private told: Told | undefined;
	private readonly file: () => string | undefined;
	private readonly now: () => number;

	constructor(file: () => string | undefined, now: () => number = Date.now) {
		this.file = file;
		this.now = now;
	}

	private toldNow(file: string): Told {
		return (this.told ??= readJson<Told>(toldFile(file)) ?? { v: 1, drafts: {} });
	}

	/** The worker's process started, or opened a session: what it was told is read from its file again. */
	reset(): void {
		this.stamp = undefined;
		this.told = undefined;
	}

	/** The history went with a compaction: the next note gives the list and the promises again. */
	rearm(): void {
		const file = this.file();
		if (!file || !Object.keys(readAgreedState(file)?.drafts ?? {}).length) return;
		const told = this.toldNow(file);
		told.again = true;
		writeJson(toldFile(file), told);
	}

	/**
	 * What changed since the worker last had it, or undefined. A draft file this very call wrote is the
	 * worker's own words: taken as had, never told back. `room`: what its tool result has left (roomBeside).
	 */
	note(toolName?: string, input?: unknown, cwd?: string, room = TOOL_RESULT_CHARS): string | undefined {
		try {
			return this.look(room, toolName, input, cwd);
		} catch {
			return undefined;
		}
	}

	private look(room: number, toolName?: string, input?: unknown, cwd?: string): string | undefined {
		const file = this.file();
		if (!file) return undefined;
		const state = readAgreedState(file);
		if (!state || !Object.keys(state.drafts).length) return undefined;
		const told = this.toldNow(file);
		const stamp = `${state.roots.map(agreedStamp).join(" ")}\n${JSON.stringify(state.drafts)}`;
		const again = told.again === true;
		if (stamp === this.stamp && !again) return undefined;
		const own = ownFile(toolName, input, cwd);
		const at = this.now();
		const lists: Part[] = [], promises: Part[] = [];
		let moved = again;
		for (const draft of draftsIn(state.roots).drafts) {
			const given = state.drafts[draft.name];
			if (!given) continue;
			const mine = (told.drafts[draft.name] ??= { promises: {} });
			const said = this.draftParts(draft, given, mine, again, own, at);
			moved ||= said.moved;
			if (said.list) lists.push(said.list);
			promises.push(...said.parts);
		}
		const parts = [...lists, ...promises], note = parts.length ? this.composed(parts, state, again, at, room) : undefined;
		if (parts.length && note === undefined) {
			// Nothing of it was told: what the file says it was told stands.
			this.told = undefined;
			return undefined;
		}
		this.stamp = stamp;
		if (moved) {
			delete told.again;
			writeJson(toldFile(file), told);
		}
		return note;
	}

	/** The note within its room: each part whole for as long as the rest can still be named. Undefined: not even the names fit. */
	private composed(parts: readonly Part[], state: AgreedState, again: boolean, at: number, room: number): string | undefined {
		const review = state.worker?.review;
		const head = again
			? `[agreed list] Your history was compacted. ${review ? "This is the list the work is reviewed against" : "This is what you build against"}, each text whole, ${asOf(at)}${review && review.duty !== "coordinator" ? ". Your work itself: call spec_review {\"op\": \"take\"} again, which says what already has a result" : ""}:`
			: `[agreed list] What ${review ? "the work is reviewed" : "you build"} against changed while you worked. Each text below is whole, ${asOf(at)}. ${review ? "Go by it from here on; what it changes is reviewed again." : "Check the work you have done against it; where it can't be met, stop that part and ask."}`;
		const note = (whole: ReadonlySet<Part>) => {
			const rest = parts.filter((p) => !whole.has(p));
			return [head, ...parts.filter((p) => whole.has(p)).map((p) => p.text), ...(rest.length ? [elsewhere(rest, again)] : []), ...(again && state.rules ? [state.rules] : [])].join("\n\n");
		};
		const whole = new Set(parts.filter((p) => !p.name));
		if (sizeOf(note(whole)) > room) return undefined;
		for (const p of parts) if (p.name) {
			whole.add(p);
			if (sizeOf(note(whole)) > room) whole.delete(p);
		}
		return note(whole);
	}

	private draftParts(draft: ListedDraft, given: DraftHad, mine: DraftHad, again: boolean, own: string | undefined, at: number): { list?: Part; parts: Part[]; moved: boolean } {
		const parts: Part[] = [];
		let list: Part | undefined;
		let moved = false;
		// A blank file is one being written: the next look has it.
		if (draft.agreed.state === "ok" && draft.agreed.text.trim()) {
			const { hash, text } = draft.agreed;
			if (again || newest(given.list, mine.list)?.hash !== hash) {
				const listFile = resolve(draft.dir, "agreed.md"), name = `${again ? "the" : "the new"} agreed list of draft \`${draft.name}\``;
				if (again || own !== listFile) list = { text: `T${name.slice(1)}:\n${listText(draft.name, text)}`, name, file: listFile };
				mine.list = { hash, at };
				moved = true;
			}
		}
		const { promises, problems } = changedPromises(draft.dir);
		const now = new Map(promises.map((p) => [p.id, p]));
		const all = given.all === true;
		const ids = new Set([...Object.keys(given.promises), ...Object.keys(mine.promises), ...(all ? now.keys() : [])]);
		for (const id of ids) {
			const p = now.get(id);
			const had = newest(given.promises[id], mine.promises[id])?.hash;
			// With a file that can't be read, a promise that is missing may just be in it.
			if (!p && problems.length) continue;
			const hash = p?.hash ?? UNCHANGED;
			if (!again && had === hash) continue;
			mine.promises[id] = { hash, at };
			moved = true;
			if (!p) {
				if (had !== UNCHANGED) parts.push({ text: `${id}: draft \`${draft.name}\` no longer changes this promise; the official spec's words stand.` });
			} else if (again || own !== resolve(draft.dir, "spec", p.file)) {
				parts.push({ text: promiseText(draft.name, p), ...(p.text && p.state !== "removed" ? { name: id, file: resolve(draft.dir, "spec", p.file) } : {}) });
			}
		}
		return { ...(list ? { list } : {}), parts, moved };
	}
}

/** The file an edit or write call names, absolute; undefined for any other call. */
function ownFile(toolName: string | undefined, input: unknown, cwd: string | undefined): string | undefined {
	if (toolName !== "edit" && toolName !== "write") return undefined;
	const path = obj(input) ? input.path ?? input.file_path : undefined;
	return typeof path === "string" && path ? resolve(cwd ?? process.cwd(), path) : undefined;
}
