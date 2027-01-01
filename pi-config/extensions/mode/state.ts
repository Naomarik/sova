/**
 * Pure mode-state handling for the mode switcher. No pi imports: unit-testable with node --test,
 * and imported by Sova's server, so this file must stay runtime-free.
 *
 * Two shapes live here. `ModeState` is the file at ~/.pi/agent/mode.json: the shortcuts, plus the
 * mode/strict/minorModes triple that is now only the **default for new sessions** (a new user's
 * starting modes, in a file beside it, fill what it leaves unsaved). `ModeActive` is
 * that triple as one session's own active state, carried in the session's `mode` custom entries.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isAlignEagerness, isAlignStyle, type AlignEagerness, type AlignStyle } from "./align-settings.ts";
import { MINOR_MODES, normalizeMinorModes, type MinorMode } from "./minor.ts";
import { isProjectModeSnapshot, normalizeProjectModeRefs, PROJECT_SNAPSHOT_TYPE, type ProjectModeRef, type ProjectModeSnapshot } from "./project-format.ts";

export type Mode = "normal" | "delegate" | "create";

/** The modes a default, a profile or any other starter can hold: every mode but Create, which only a chat picks for itself. */
export type DefaultMode = Exclude<Mode, "create">;

/** The modes, in menu order. */
export const MODES: readonly Mode[] = ["normal", "delegate", "create"];

/** The modes a default can hold, in menu order. */
export const DEFAULT_MODES: readonly DefaultMode[] = ["normal", "delegate"];

/** One line per mode: the palette rows and Sova's mode menu both show it. */
export const MODE_DESCRIPTIONS: Record<Mode, string> = {
	normal: "Pi as usual",
	delegate: "Orchestrate: route planning, investigation and implementation to workers by profile",
	create: "Configure and extend Sova: everything Delegate does, plus every way to make Sova yours.",
};

/**
 * Whether a chat in `mode` orchestrates workers by the Delegate profiles: the one reading of "means what
 * Delegate means", so a site that asks it can't forget a mode. Create does everything Delegate does.
 */
export function orchestrates(mode: Mode): boolean {
	return mode === "delegate" || mode === "create";
}

export interface ModeState {
	version: 1;
	/**
	 * The major mode new sessions start in. A session's own mode lives in its `mode` entries (see ModeActive).
	 * Read from the file it is never Create (normalizeState); Sova also uses this shape for one chat's mode, where it can be.
	 */
	mode: Mode;
	/** One chat's last normal or Delegate choice while it is in Create (ModeActive); never in the file. */
	lastMode?: DefaultMode;
	/** Strict mode additionally removes the edit/write tools from the orchestrator while in delegate. Default for new sessions; off by default. */
	strict: boolean;
	/** Optional override of the toggle shortcut (a pi-tui KeyId, for example "alt+h"). Default: alt+m. Global. */
	shortcut?: string;
	/** Minor modes new sessions start with, canonical order. Absent in older files: loads as empty. */
	minorModes: MinorMode[];
	/** Optional per-minor-mode toggle shortcuts (pi-tui KeyIds). None by default. */
	minorShortcuts?: Partial<Record<MinorMode, string>>;
	/** Optional override of the alignments viewer shortcut (a pi-tui KeyId). Default: alt+a. */
	viewerShortcut?: string;
}

export const DEFAULT_MODE_SHORTCUT = "alt+m";
export const DEFAULT_ALIGN_VIEWER_SHORTCUT = "alt+a";

export function defaults(): ModeState {
	return { version: 1, mode: "normal", strict: false, minorModes: [] };
}

/** A mode name. */
export function isMode(value: unknown): value is Mode {
	return typeof value === "string" && (MODES as readonly string[]).includes(value);
}

/** The mode a stored or typed name means, else undefined. */
export function parseMode(value: unknown): Mode | undefined {
	return isMode(value) ? value : undefined;
}

/** A name a default can hold. */
export function isDefaultMode(value: unknown): value is DefaultMode {
	return typeof value === "string" && (DEFAULT_MODES as readonly string[]).includes(value);
}

/** The terminal shortcut's toggle: the terminal offers no Create, so any mode but normal goes to normal. */
export function toggleMode(mode: Mode): DefaultMode {
	return mode === "normal" ? "delegate" : "normal";
}

/**
 * The server's hook (globalThis, Symbol.for): `(sessionId, mode) => boolean`, true only while Sova's server applies a
 * switch to `mode` in that session (server/memory/permit.ts). Create is Sova-only, as memory is: unset (a terminal, a
 * worker) or false, nothing can switch to it.
 */
export const WEB_MODE_HOOK = Symbol.for("sova:web-mode");

/** Whether this process is Sova's: the hook is installed at load, before any chat starts. */
export function insideSova(): boolean {
	return typeof (globalThis as Record<symbol, unknown>)[WEB_MODE_HOOK] === "function";
}

/** Why switching to `mode` is refused in `sessionId` here, or undefined when it may be. */
export function webModeRefusal(mode: Mode, sessionId: string | undefined): string | undefined {
	if (mode !== "create") return undefined;
	const hook = (globalThis as Record<symbol, unknown>)[WEB_MODE_HOOK];
	if (typeof hook === "function" && sessionId !== undefined) {
		try {
			if ((hook as (sessionId: string, mode: Mode) => unknown)(sessionId, mode) === true) return undefined;
		} catch {
			// A failing hook permits nothing.
		}
	}
	return "Create is chosen in a Sova chat.";
}

/** What Save as Default saves as the mode: Create's last normal or Delegate choice, or the mode itself. */
export function defaultModeOf(state: { mode: Mode; lastMode?: DefaultMode }): DefaultMode {
	return state.mode === "create" ? (state.lastMode ?? "normal") : state.mode;
}

/** The mode fields of a switch from `from` to `to`: `lastMode` only while in Create, kept from the last other mode. */
export function modeSwitch(from: { mode: Mode; lastMode?: DefaultMode }, to: Mode): { mode: Mode; lastMode?: DefaultMode } {
	return to === "create" ? { mode: to, lastMode: defaultModeOf(from) } : { mode: to };
}

// Matches the single-chord KeyId grammar pi-tui parses; double-tap/leader chords are not supported by pi.
const MODIFIER = "(?:ctrl\\+|shift\\+|alt\\+|super\\+){1,3}";
const KEY = "(?:[a-z0-9`\\-=\\[\\]\\\\;',./]|f(?:[1-9]|1[0-2])|tab|space|enter|backspace|escape|delete|insert|home|end|pageUp|pageDown|up|down|left|right)";
const SHORTCUT_PATTERN = new RegExp(`^${MODIFIER}${KEY}$`);

export function parseShortcut(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const trimmed = value.trim();
	return SHORTCUT_PATTERN.test(trimmed) ? trimmed : undefined;
}

/** Fill defaults, drop unknown fields, and reject invalid values so a hand-edited file can never break loading. */
export function normalizeState(value: unknown): ModeState {
	const state = defaults();
	if (value === null || typeof value !== "object" || Array.isArray(value)) return state;
	const record = value as Record<string, unknown>;
	// Create is chosen per chat: a file that names it by hand reads as normal, like any name it can't hold.
	if (isDefaultMode(record.mode)) state.mode = record.mode;
	if (typeof record.strict === "boolean") state.strict = record.strict;
	const shortcut = parseShortcut(record.shortcut);
	if (shortcut !== undefined) state.shortcut = shortcut;
	const viewerShortcut = parseShortcut(record.viewerShortcut);
	if (viewerShortcut !== undefined) state.viewerShortcut = viewerShortcut;
	state.minorModes = normalizeMinorModes(record.minorModes);
	const rawMinorShortcuts = record.minorShortcuts;
	if (rawMinorShortcuts !== null && typeof rawMinorShortcuts === "object" && !Array.isArray(rawMinorShortcuts)) {
		const minorShortcuts: Partial<Record<MinorMode, string>> = {};
		for (const mode of MINOR_MODES) {
			const key = parseShortcut((rawMinorShortcuts as Record<string, unknown>)[mode]);
			if (key !== undefined) minorShortcuts[mode] = key;
		}
		if (Object.keys(minorShortcuts).length > 0) state.minorShortcuts = minorShortcuts;
	}
	return state;
}

export function hasMinor(state: Pick<ModeState, "minorModes">, mode: MinorMode): boolean {
	return state.minorModes.includes(mode);
}

/** New state with the minor mode on or off, canonical order. Never mutates the input. */
export function withMinor<T extends { minorModes: MinorMode[] }>(state: T, mode: MinorMode, on: boolean): T {
	const others = state.minorModes.filter((active) => active !== mode);
	return { ...state, minorModes: normalizeMinorModes(on ? [...others, mode] : others) };
}

// ── Per-session active state ─────────────────────────────────────────────────

/** The custom-entry type the extension appends on every switch; also the carrier of the snapshot below. */
export const MODE_ENTRY_TYPE = "mode";

/** One session's active mode, snapshotted into every `mode` entry so it restores with the transcript. */
export interface ModeActive {
	version: 1;
	mode: Mode;
	strict: boolean;
	minorModes: MinorMode[];
	/**
	 * The project's own minor modes this chat turned on (§chat.mode-menu/project-modes), in turn-on order:
	 * which mode and which saved copy (PROJECT_SNAPSHOT_TYPE entries). A namespace of their own, never in
	 * `minorModes`; absent when none is on, and never in mode.json (ModeState has no such field).
	 */
	projectModes?: ProjectModeRef[];
	/** In Create only: the chat's last normal or Delegate choice, which Save as Default saves. Absent: it has been in no other mode. */
	lastMode?: DefaultMode;
}

/** The session-scoped triple of a state or another active snapshot, copied (never aliased). */
export function activeOf(state: Pick<ModeState, "mode" | "strict" | "minorModes"> & { projectModes?: readonly ProjectModeRef[]; lastMode?: DefaultMode }): ModeActive {
	const active: ModeActive = { version: 1, mode: state.mode, strict: state.strict, minorModes: [...state.minorModes] };
	if (state.mode === "create" && state.lastMode !== undefined) active.lastMode = state.lastMode;
	if (state.projectModes && state.projectModes.length > 0) active.projectModes = state.projectModes.map((ref) => ({ ...ref }));
	return active;
}

/** This chat's project modes (none when absent). */
export function projectModesOf(active: { projectModes?: readonly ProjectModeRef[] }): ProjectModeRef[] {
	return active.projectModes ? [...active.projectModes] : [];
}

/** New active state with project mode `id` on (as `ref`, at the end) or off. Never mutates the input. */
export function withProjectMode(active: ModeActive, id: string, ref: ProjectModeRef | undefined): ModeActive {
	const { projectModes: _old, ...rest } = active;
	const others = projectModesOf(active).filter((r) => r.id !== id);
	const next = ref ? [...others, { ...ref }] : others;
	return next.length > 0 ? { ...rest, projectModes: next } : rest;
}

/**
 * The saved copies of project modes on a branch, by sha: every PROJECT_SNAPSHOT_TYPE custom entry, the
 * branch's whole length (a compaction keeps custom entries). The mode entry's refs name which is in use.
 */
export function restoreProjectSnapshots(entries: readonly { type: string; customType?: string; data?: unknown }[]): Map<string, ProjectModeSnapshot> {
	const out = new Map<string, ProjectModeSnapshot>();
	if (!Array.isArray(entries)) return out;
	for (const entry of entries) {
		if (entry?.type === "custom" && entry.customType === PROJECT_SNAPSHOT_TYPE && isProjectModeSnapshot(entry.data)) out.set(entry.data.sha, entry.data);
	}
	return out;
}

/**
 * The session's active triple on `pi.events`, for extensions that act on it (subagents: a spec brief
 * for the workers a spec-on session spawns). Emitted on every change and again on MODE_DISCOVER_EVENT,
 * so load order never matters.
 */
export const MODE_STATE_EVENT = "mode:state";
export const MODE_DISCOVER_EVENT = "mode:discover";
export type ModeStateEvent = ModeActive;

/**
 * A stored snapshot, or undefined for anything this version does not understand: a legacy delta
 * marker with no snapshot, a newer `version`, or a malformed payload. Never throws.
 */
export function normalizeActive(value: unknown): ModeActive | undefined {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
	const record = value as Record<string, unknown>;
	const mode = parseMode(record.mode);
	if (record.version !== 1 || mode === undefined) return undefined;
	const lastMode = isDefaultMode(record.lastMode) ? record.lastMode : undefined;
	return activeOf({ mode, strict: record.strict === true, minorModes: normalizeMinorModes(record.minorModes), projectModes: normalizeProjectModeRefs(record.projectModes), ...(lastMode ? { lastMode } : {}) });
}

/**
 * The newest usable snapshot on a session branch, or undefined when the session never switched
 * anything (only legacy markers, or no `mode` entry at all) — the caller then uses the default.
 * Shared with Sova so the server and the extension restore by the same rule. Never throws.
 */
export function restoreActive(entries: readonly { type: string; customType?: string; data?: unknown }[]): ModeActive | undefined {
	if (!Array.isArray(entries)) return undefined;
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		if (!entry || entry.type !== "custom" || entry.customType !== MODE_ENTRY_TYPE) continue;
		const data = entry.data;
		if (data === null || typeof data !== "object" || Array.isArray(data)) continue;
		const active = normalizeActive((data as Record<string, unknown>).active);
		if (active) return active;
	}
	return undefined;
}

// ── The prompt head and its notes ────────────────────────────────────────────

/**
 * The hidden custom message (display: false) that tells the model about a minor-mode switch made
 * after its system prompt was built. The prompt's mode section keeps the minor modes it was built
 * with (the head) until the next compaction, so a toggle never rewrites the cached prefix.
 */
export const MODE_NOTE_TYPE = "mode-note";

/**
 * A mode note's `details`: the minor modes in effect after it, and those whose whole guide it carried.
 * `style` / `headStyle`, only on a note that told the align writing style: the
 * style the model was told by it, and the one the prompt's align block was built with.
 * `eagerness` / `headEagerness` likewise, only on a note that told the Eagerness (§chat.alignment/eagerness).
 */
export interface ModeNoteDetails {
	v: 1;
	minorModes: MinorMode[];
	guides: MinorMode[];
	style?: AlignStyle;
	headStyle?: AlignStyle;
	eagerness?: AlignEagerness;
	headEagerness?: AlignEagerness;
	/** End review as this note left it told, on a note sent while spec is on. */
	endReview?: boolean;
	/** The project modes in effect after it (refs); absent on notes from before project modes, read as none. */
	projectModes?: ProjectModeRef[];
	/** The shas of the project mode copies whose whole block it carried. */
	projectGuides?: string[];
}

/**
 * A `custom` entry (not in the model's context) the extension appends when a head is fixed with the align
 * block written in a style other than Default, or at Careful: the style (and Eagerness) the prompt's align
 * block was built with, so a reopen rebuilds that head even when no note recorded it. A Default, Eager head
 * writes none: a head fixed since the last compaction that nothing records was built in Default, Eager.
 * Also written for every head with the spec block: it says what that block said of End review.
 */
export const MODE_HEAD_TYPE = "mode-head";

export interface ModeHeadRecord {
	v: 1;
	style: AlignStyle;
	/** Only for Careful; absent: the head was built Eager. */
	eagerness?: AlignEagerness;
	/** End review as the head's spec block was built with it; absent: no spec block, or from before it was kept. */
	endReview?: boolean;
}

/**
 * What the model has for minor modes on a branch. `head`: the minor modes its prompt's mode section
 * was built with; undefined while no prompt has been sent since the session's start or its last
 * compaction, when the head simply follows the active set. `told`: the minor modes the model was
 * last told are on (the head plus the notes since). `guides`: modes whose whole guide a note since
 * that compaction carried.
 */
export interface ModeHead {
	head: MinorMode[] | undefined;
	told: MinorMode[] | undefined;
	guides: MinorMode[];
	/** The newest style-telling note since that compaction: the align writing style told, and the head's. */
	style?: { told: AlignStyle; head: AlignStyle };
	/**
	 * The style the head's align block was built with: the newest style note's, else its `mode-head` record,
	 * else Default once a prompt was sent since that compaction; undefined while none has been.
	 */
	headStyle?: AlignStyle;
	/** The newest Eagerness-telling note since that compaction: the Eagerness told, and the head's. */
	eagerness?: { told: AlignEagerness; head: AlignEagerness };
	/** The Eagerness the head's align block was built with, by the same rule as headStyle (none recorded: Eager). */
	headEagerness?: AlignEagerness;
	/** End review as the newest note since that compaction told it; absent: no note did. */
	endReview?: boolean;
	/** End review as the head's `mode-head` record says its spec block was built with it; absent: none says it. */
	headEndReview?: boolean;
	/** The project modes the head was built with, while `head` is set; absent: none. */
	projectHead?: ProjectModeRef[];
	/** The project modes the model was last told are on (with `told`). */
	projectTold?: ProjectModeRef[];
	/** Shas of project mode copies whose whole block a note since that compaction carried. */
	projectGuides?: string[];
}

/**
 * The head a branch was left with, by the rule the extension keeps: a `mode` entry records `head`, and
 * with it `projectHead`, only while either differs from that entry's own active modes, so the newest one carrying it
 * names the head, and none since the last compaction means the head equals the active set. Notes
 * before the last compaction are ignored: a compaction rebuilds the head from the active set.
 * Entries Sova writes (pinEntryFor) never carry `head`. Never throws.
 */
export function restoreHead(entries: readonly { type: string; customType?: string; data?: unknown; details?: unknown; message?: unknown }[]): ModeHead {
	let head: MinorMode[] | undefined;
	let told: MinorMode[] | undefined;
	let projectHead: ProjectModeRef[] | undefined;
	let projectTold: ProjectModeRef[] | undefined;
	const projectGuides = new Set<string>();
	let style: ModeHead["style"];
	let recorded: AlignStyle | undefined;
	let eagerness: ModeHead["eagerness"];
	let recordedEagerness: AlignEagerness | undefined;
	let endReview: boolean | undefined;
	let headEndReview: boolean | undefined;
	let sent = false;
	const guides = new Set<MinorMode>();
	if (!Array.isArray(entries)) return { head, told, guides: [] };
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		if (!entry) continue;
		if (entry.type === "compaction") break;
		// A run started since that compaction (a user prompt, or a message an extension sent) sent the head;
		// a run that compacted goes on with the old prompt, its later replies sending none.
		if (entry.type === "custom_message" || (entry.type === "message" && (entry.message as { role?: unknown } | undefined)?.role === "user")) sent = true;
		if (entry.type === "custom" && entry.customType === MODE_HEAD_TYPE) {
			const data = entry.data as Partial<ModeHeadRecord> | null | undefined;
			if (recorded === undefined && data?.v === 1 && isAlignStyle(data.style)) {
				recorded = data.style;
				recordedEagerness = isAlignEagerness(data.eagerness) ? data.eagerness : "eager";
				if (typeof data.endReview === "boolean") headEndReview = data.endReview;
			}
			continue;
		}
		if (entry.type === "custom_message" && entry.customType === MODE_NOTE_TYPE) {
			const details = entry.details as Partial<ModeNoteDetails> | undefined;
			if (details?.v !== 1 || !Array.isArray(details.minorModes)) continue;
			if (told === undefined) {
				told = normalizeMinorModes(details.minorModes);
				projectTold = normalizeProjectModeRefs(details.projectModes);
			}
			if (Array.isArray(details.projectGuides)) for (const sha of details.projectGuides) if (typeof sha === "string") projectGuides.add(sha);
			if (style === undefined && isAlignStyle(details.style) && isAlignStyle(details.headStyle)) style = { told: details.style, head: details.headStyle };
			if (eagerness === undefined && isAlignEagerness(details.eagerness) && isAlignEagerness(details.headEagerness)) eagerness = { told: details.eagerness, head: details.headEagerness };
			if (endReview === undefined && typeof details.endReview === "boolean") endReview = details.endReview;
			for (const mode of normalizeMinorModes(details.guides)) guides.add(mode);
			continue;
		}
		if (head === undefined && entry.type === "custom" && entry.customType === MODE_ENTRY_TYPE) {
			const data = entry.data as { head?: unknown; projectHead?: unknown } | null | undefined;
			if (data && typeof data === "object" && Array.isArray(data.head)) {
				head = normalizeMinorModes(data.head);
				projectHead = normalizeProjectModeRefs(data.projectHead);
			}
		}
	}
	// A head no entry records equals the active set, but the style it was built with is the entries' to say.
	const headStyle = style?.head ?? recorded ?? (sent || head !== undefined ? "default" : undefined);
	const headEagerness = eagerness?.head ?? recordedEagerness ?? (sent || head !== undefined ? "eager" : undefined);
	const styled = { ...(style ? { style } : {}), ...(headStyle ? { headStyle } : {}), ...(eagerness ? { eagerness } : {}), ...(headEagerness ? { headEagerness } : {}), ...(endReview === undefined ? {} : { endReview }), ...(headEndReview === undefined ? {} : { headEndReview }) };
	if (head === undefined) return { head, told: undefined, guides: [], ...styled };
	// Project fields only when they say something: absent reads as none (the head fixed, so not "follows the active set").
	const projectToldNow = told !== undefined ? (projectTold ?? []) : (projectHead ?? []);
	const project = {
		...(projectHead && projectHead.length > 0 ? { projectHead } : {}),
		...(projectToldNow.length > 0 ? { projectTold: [...projectToldNow] } : {}),
		...(projectGuides.size > 0 ? { projectGuides: [...projectGuides] } : {}),
	};
	return { head, told: told ?? [...head], guides: normalizeMinorModes([...guides]), ...styled, ...project };
}

// ── The defaults file, and a new user's starting modes ───────────────────────

/**
 * A new user's starting modes, in a file of their own beside mode.json: `{version: 1, newUser, mode, minorModes}`,
 * or `{version: 1, newUser: false}` for someone who used Sova before. Sova's server writes it once, at its first
 * start on a computer; it is never synced. The modes in it fill the fields mode.json leaves unsaved, so they are
 * never saved as if the user had chosen them.
 */
export const FIRST_MODES_FILE_NAME = "mode-first.json";

/** The modes a new user starts in. */
export const NEW_USER_MODES: { readonly mode: DefaultMode; readonly minorModes: readonly MinorMode[] } = { mode: "delegate", minorModes: ["align", "vis"] };

/** FIRST_MODES_FILE_NAME's contents for a new user, or for someone who used Sova before. */
export function firstModesRecord(newUser: boolean): Record<string, unknown> {
	return newUser ? { version: 1, newUser, mode: NEW_USER_MODES.mode, minorModes: [...NEW_USER_MODES.minorModes] } : { version: 1, newUser };
}

/** The fields of mode.json a user chooses, each kept only once it was saved. */
export type ModeField = "mode" | "strict" | "minorModes";

/** Whether `record` holds a usable value for a field: what normalizeState would keep rather than fill in. */
const HOLDS: Record<ModeField, (record: Record<string, unknown>) => boolean> = {
	mode: (record) => isDefaultMode(record.mode),
	strict: (record) => typeof record.strict === "boolean",
	minorModes: (record) => Array.isArray(record.minorModes),
};
const MODE_FIELDS = Object.keys(HOLDS) as ModeField[];

/** A JSON file's object; {} when it is missing, corrupt or anything else. Never throws. */
function readObject(path: string): Record<string, unknown> {
	try {
		const value: unknown = JSON.parse(readFileSync(path, "utf8"));
		return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
	} catch {
		return {};
	}
}

/** The starting modes beside the defaults file at `path`: {} unless this computer's user was new. */
function firstModes(path: string): { mode?: unknown; minorModes?: unknown } {
	const record = readObject(join(dirname(path), FIRST_MODES_FILE_NAME));
	return record.version === 1 && record.newUser === true ? { mode: record.mode, minorModes: record.minorModes } : {};
}

/** Whether the computer of the defaults file at `path` holds a new user's starting modes. */
export function hasFirstModes(path: string): boolean {
	return Object.keys(firstModes(path)).length > 0;
}

/**
 * The modes new sessions start in, the one rule Sova's server and its engine share: each field as mode.json saved
 * it, else a new user's starting mode (FIRST_MODES_FILE_NAME), else normal with nothing on. Missing or corrupt files
 * give nothing. Never throws.
 */
export function loadState(path: string): ModeState {
	const saved = readObject(path);
	const merged: Record<string, unknown> = { ...saved };
	for (const [field, value] of Object.entries(firstModes(path))) if (!HOLDS[field as ModeField](saved)) merged[field] = value;
	return normalizeState(merged);
}

/** The same without a new user's starting modes: only what was saved, else normal with nothing on. */
export function loadSavedState(path: string): ModeState {
	return normalizeState(readObject(path));
}

/** `state` as a file holding, of the three mode fields, only those in `chosen`. */
function writeChosen(path: string, state: ModeState, chosen: ReadonlySet<ModeField>): void {
	const kept: Partial<ModeState> = { ...state };
	for (const field of MODE_FIELDS) if (!chosen.has(field)) delete kept[field];
	writeState(path, kept);
}

/**
 * Save the named fields, keeping what the file already holds. A field nobody saved stays out of it, so a new user's
 * starting modes keep filling it.
 */
export function saveModeFields(path: string, fields: Partial<Pick<ModeState, ModeField>>): void {
	const merged: Record<string, unknown> = { ...readObject(path) };
	for (const field of MODE_FIELDS) if (fields[field] !== undefined) merged[field] = fields[field];
	writeChosen(path, normalizeState(merged), new Set(MODE_FIELDS.filter((field) => HOLDS[field](merged))));
}

/** Un-choose the named fields: they leave the file, the rest stays. Writes nothing when the file holds none of them. */
export function clearSavedFields(path: string, fields: readonly ModeField[]): void {
	const saved = readObject(path);
	if (!fields.some((field) => field in saved)) return;
	writeChosen(path, normalizeState(saved), new Set(MODE_FIELDS.filter((field) => !fields.includes(field) && HOLDS[field](saved))));
}

/** Write the whole defaults file, every field as chosen. */
export function saveState(path: string, state: ModeState): void {
	writeState(path, state);
}

/** Atomic write so a crash cannot corrupt the defaults file. Only Sova writes it. */
function writeState(path: string, state: Partial<ModeState>): void {
	mkdirSync(dirname(path), { recursive: true });
	const temporary = `${path}.tmp-${process.pid}`;
	writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`);
	renameSync(temporary, path);
}
