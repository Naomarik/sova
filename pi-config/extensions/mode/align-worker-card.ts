/**
 * How a chat starts its workers (§chat.alignment/worker-handoff): Settings → Experimental's switch, "Hand a
 * chat's plan to its workers", and the file it lives in.
 *
 * One file of its own at the agent dir's root, `align-worker-card.json`, so a pi-config copy stays
 * self-contained: Sova's settings screen writes and reads it (server/web-settings.ts) and Sova's mode
 * engine reads it here, at every worker start and at every turn boundary of the chat, with no server
 * flag or session handshake. A missing, unreadable or foreign-shaped file reads as off, all at once —
 * today's text, byte for byte.
 *
 * - off: a worker is handed the text its parent's modes give it and nothing else.
 * - on: a chat building an agreed plan (an alignment it is implementing) hands it to each worker it
 *   starts, behind that text: the plan is settled, build to it, and a part the worker's brief departs
 *   from is said in its report.
 *
 * Node built-ins only: no pi import, no Sova import (the server imports this module too, and a plain
 * pi-config copy keeps working).
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The file's name in the agent dir. */
export const ALIGN_WORKER_CARD_FILE_NAME = "align-worker-card.json";

/** The file's shape. */
export interface AlignWorkerCardSetting {
	version: 1;
	on: boolean;
}

/** What a missing, unreadable or foreign-shaped file reads as: off. */
export const defaultAlignWorkerCard = (): AlignWorkerCardSetting => ({ version: 1, on: false });

/** The file's path for an agent dir. */
export const alignWorkerCardPath = (agentDir: string): string => join(agentDir, ALIGN_WORKER_CARD_FILE_NAME);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const KEYS = new Set(["version", "on"]);

/**
 * A file's contents as the switch, strictly: `version: 1`, `on` a boolean, and no other key. A file with no
 * `on` is off; anything else is a sentence saying what is wrong, never a guessed setting.
 */
export function parseAlignWorkerCard(value: unknown): AlignWorkerCardSetting | { error: string } {
	if (!isRecord(value)) return { error: "Expected an object { version: 1, on: boolean }." };
	const unknown = Object.keys(value).find((key) => !KEYS.has(key));
	if (unknown !== undefined) return { error: `Expected no unknown field "${unknown}".` };
	if (value.version !== 1) return { error: "Expected version 1." };
	if (value.on !== undefined && typeof value.on !== "boolean") return { error: "Expected on to be a boolean." };
	return { version: 1, on: value.on === true };
}

/** The file's own text for the switch: the one shape the reader parses. */
export const alignWorkerCardText = (on: boolean): string => `${JSON.stringify({ version: 1, on: on === true }, null, 2)}\n`;

/**
 * The switch as Sova's settings kit reads it (its read point's shape, written here so this module imports nothing of
 * Sova's): the value in force, what is stored (undefined: nothing, or a file the strict parse refuses) and why.
 */
export type AlignWorkerCardInForce = {
	"experimental.plan-to-workers": { value: boolean; why: "stored" | "default"; stored: boolean | undefined };
};

type FileRead = { state: "absent" | "ok" | "malformed"; file: string; doc?: unknown; parsed?: AlignWorkerCardSetting; errors?: string[] };

/** The file, read once: absent, a whole setting the strict parse accepts, or malformed with the reasons. Never throws. */
function readFile(agentDir: string): FileRead {
	const file = alignWorkerCardPath(agentDir);
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch {
		return { state: "absent", file };
	}
	let doc: unknown;
	try {
		doc = JSON.parse(text);
	} catch {
		return { state: "malformed", file, errors: ["The file is not valid JSON."] };
	}
	const parsed = parseAlignWorkerCard(doc);
	if ("error" in parsed) return { state: "malformed", file, doc, errors: [parsed.error] };
	return { state: "ok", file, doc, parsed };
}

/** The switch over one read: `on` as the strict parse reads it when the file holds it, else off. */
function inForceOf(read: FileRead): AlignWorkerCardInForce {
	const stored = read.parsed && isRecord(read.doc) && Object.hasOwn(read.doc, "on") ? read.parsed.on : undefined;
	return { "experimental.plan-to-workers": stored === undefined ? { value: false, why: "default", stored: undefined } : { value: stored, why: "stored", stored } };
}

/**
 * The file's one read point (Sova's settings kit, rule R3): the switch's value in force, what is stored and why, read
 * afresh at every call. Every reader below answers through it.
 */
export function alignWorkerCardInForce(agentDir: string): AlignWorkerCardInForce {
	return inForceOf(readFile(agentDir));
}

/**
 * The switch as the file holds it: `state` says whether it is absent, fine or malformed (with the reasons),
 * and `value` is always a whole setting, the value in force (off when it is not ok). Never throws, and never writes.
 */
export function readAlignWorkerCard(agentDir: string): { state: "absent" | "ok" | "malformed"; file: string; value: AlignWorkerCardSetting; errors?: string[] } {
	const read = readFile(agentDir);
	const value: AlignWorkerCardSetting = { version: 1, on: inForceOf(read)["experimental.plan-to-workers"].value };
	return { state: read.state, file: read.file, value, ...(read.errors ? { errors: read.errors } : {}) };
}

/** The switch as the engine reads it, at every worker start and every turn: off unless the file says `on`. */
export const alignWorkerCardOn = (agentDir: string): boolean => alignWorkerCardInForce(agentDir)["experimental.plan-to-workers"].value;

/**
 * Write the switch whole, atomically (tmp + rename in the same folder), or refuse with the reason: a file
 * that exists and can't be read as a setting is the user's and is never overwritten. `null` on success.
 */
export function writeAlignWorkerCard(agentDir: string, on: boolean): { error: string } | null {
	const existing = readAlignWorkerCard(agentDir);
	if (existing.state === "malformed") return { error: `The file ${existing.file} can't be read (${existing.errors?.[0] ?? "unknown reason"}), so it is left as it is. Fix or remove it, then save again.` };
	const path = alignWorkerCardPath(agentDir);
	try {
		mkdirSync(agentDir, { recursive: true });
		const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
		writeFileSync(tmp, alignWorkerCardText(on), { mode: 0o600 });
		renameSync(tmp, path);
		return null;
	} catch (error) {
		return { error: `Could not write ${path}: ${error instanceof Error ? error.message : String(error)}` };
	}
}
