/**
 * Logins reserved for groups of computers: the record and its readers.
 *
 * `<agent dir>/login-reservations.json`, `{version: 1, on, texts, groups, reserved, broughtBy?}`, written by Sova's
 * server (atomically, 0600) and read by the server, the pool agent and every chat process.
 * - Absent, or `on: false`: off. Every selection behaves as it would with no record at all; the cost is
 *   one failed stat per read.
 * - Present and valid with `on: true`: the rules apply (accounts.ts `walk`, `reservationRefusal`).
 * - Present but unreadable or malformed: never off. Each reader keeps the last good copy it parsed (a bad
 *   read never replaces it); a chat process starts seeded with the server's last good copy. With no good
 *   copy at all the state is `closed`: chats are refused, the pool lends nothing.
 *
 * A reservation outlives its group: a login reserved for a group no longer listed is used by nobody until the group is
 * listed again, the login is unreserved, or the computer that moved it here (`broughtBy`) takes it back.
 *
 * Only `reserved.claude` is enforced; other providers' maps are kept as read and ignored.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { writeJsonStore } from "../state-file/state-file.ts";

export const RESERVATIONS_FILE_NAME = "login-reservations.json";
export const reservationsPath = (agentDir: string): string => path.join(agentDir, RESERVATIONS_FILE_NAME);

export const GROUP_LABEL_MAX = 80;
export const GROUP_CALLERS_MAX = 8;
export const GROUPS_MAX = 64;
export const TEXT_MAX = 200;
const GROUP_ID_RE = /^[A-Za-z0-9_.-]{1,64}$/;
/** The caller forms Sova records for who started a chat: a linked computer, this Sova's page, an extension. */
const CALLER_RE = /^(operator|peer:[^\s]{1,120}|ext:[A-Za-z0-9_.-]{1,64})$/;
const RESERVABLE_LOGIN_RE = /^l-[0-9a-f]{8}$/;
const PROVIDER_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/;

export const isGroupId = (v: unknown): v is string => typeof v === "string" && GROUP_ID_RE.test(v);
export const isReservationCaller = (v: unknown): v is string => typeof v === "string" && CALLER_RE.test(v);

export interface ReservationGroup { id: string; label: string; callers: string[] }
export type ReservationTextKey = "noLogin" | "limited" | "signIn" | "off";
export const TEXT_KEYS: readonly ReservationTextKey[] = ["noLogin", "limited", "signIn", "off"];
export type ReservationTexts = Partial<Record<ReservationTextKey, string>>;
export interface LoginReservations {
	version: 1;
	on: boolean;
	texts: ReservationTexts;
	groups: ReservationGroup[];
	/** provider → login id → group id. */
	reserved: Record<string, Record<string, string>>;
	/** Claude login id → the linked computer (its caller) that moved it here: it can always take it back. */
	broughtBy?: Record<string, string>;
}

export const emptyReservations = (): LoginReservations => ({ version: 1, on: false, texts: {}, groups: [], reserved: {} });

/** The texts Sova says when the record's own are absent; `unreadable` is never overridden. */
export const DEFAULT_TEXTS: Record<ReservationTextKey, string> = {
	noLogin: "This session has no login reserved for it on this Sova.",
	limited: "The logins reserved for this session are limited until {time}. Send again after {time}.",
	signIn: "Login {name} needs signing in again.",
	off: "The logins reserved for this session are turned off here.",
};
export const UNREADABLE_TEXT = "Login reservations on this Sova can't be read right now.";

/** One group from untrusted input, or null. */
export function parseGroup(v: unknown, id?: string): ReservationGroup | null {
	const g = v as { id?: unknown; label?: unknown; callers?: unknown } | null;
	if (!g || typeof g !== "object") return null;
	const gid = id ?? g.id;
	if (!isGroupId(gid)) return null;
	if (typeof g.label !== "string" || !g.label.trim() || g.label.length > GROUP_LABEL_MAX) return null;
	if (!Array.isArray(g.callers) || g.callers.length > GROUP_CALLERS_MAX || !g.callers.every(isReservationCaller)) return null;
	return { id: gid, label: g.label.trim(), callers: [...new Set(g.callers as string[])] };
}

/** The first caller listed in two of `groups`, with the group that lists it first; null when each caller is in one group at most. */
export function callerClash(groups: readonly ReservationGroup[]): { caller: string; group: ReservationGroup } | null {
	const seen = new Map<string, ReservationGroup>();
	for (const g of groups)
		for (const c of g.callers) {
			const first = seen.get(c);
			if (first) return { caller: c, group: first };
			seen.set(c, g);
		}
	return null;
}

/** Texts from untrusted input, or null: plain text, at most TEXT_MAX each, only the known keys. */
export function parseTexts(v: unknown): ReservationTexts | null {
	if (v === undefined) return {};
	if (!v || typeof v !== "object" || Array.isArray(v)) return null;
	const out: ReservationTexts = {};
	for (const [k, t] of Object.entries(v as Record<string, unknown>)) {
		if (!(TEXT_KEYS as readonly string[]).includes(k)) return null;
		if (t === undefined || t === null || t === "") continue;
		// Plain text: no markup, no control characters.
		if (typeof t !== "string" || t.length > TEXT_MAX || /[<>\u0000-\u001f\u007f]/.test(t)) return null;
		out[k as ReservationTextKey] = t;
	}
	return out;
}

/** A whole record, or null when any part of it is wrong: a half-read record could unreserve a login. */
export function parseReservations(raw: unknown): LoginReservations | null {
	const r = raw as Record<string, unknown> | null;
	if (!r || typeof r !== "object" || Array.isArray(r) || r.version !== 1 || typeof r.on !== "boolean") return null;
	const texts = parseTexts(r.texts ?? {});
	if (!texts) return null;
	const groupsIn = r.groups ?? [];
	if (!Array.isArray(groupsIn) || groupsIn.length > GROUPS_MAX) return null;
	const groups: ReservationGroup[] = [];
	for (const g of groupsIn) {
		const parsed = parseGroup(g);
		if (!parsed || groups.some((x) => x.id === parsed.id)) return null;
		groups.push(parsed);
	}
	// A caller is in one group at most: two would leave which login its chats use to the list's order.
	if (callerClash(groups)) return null;
	const reservedIn = r.reserved ?? {};
	if (!reservedIn || typeof reservedIn !== "object" || Array.isArray(reservedIn)) return null;
	const reserved: Record<string, Record<string, string>> = {};
	for (const [provider, map] of Object.entries(reservedIn as Record<string, unknown>)) {
		if (!PROVIDER_RE.test(provider) || !map || typeof map !== "object" || Array.isArray(map)) return null;
		const out: Record<string, string> = {};
		for (const [login, group] of Object.entries(map as Record<string, unknown>)) {
			if (typeof login !== "string" || !login || login.length > 128 || !isGroupId(group)) return null;
			if (provider === "claude" && !RESERVABLE_LOGIN_RE.test(login)) return null;
			out[login] = group;
		}
		reserved[provider] = out;
	}
	const broughtIn = r.broughtBy ?? {};
	if (!broughtIn || typeof broughtIn !== "object" || Array.isArray(broughtIn)) return null;
	const broughtBy: Record<string, string> = {};
	for (const [login, caller] of Object.entries(broughtIn as Record<string, unknown>)) {
		if (!RESERVABLE_LOGIN_RE.test(login) || !isReservationCaller(caller)) return null;
		broughtBy[login] = caller;
	}
	return { version: 1, on: r.on, texts, groups, reserved, ...(Object.keys(broughtBy).length ? { broughtBy } : {}) };
}

/**
 * What a reader knows now:
 * - `absent`: no record (off, as on every Sova nobody set up);
 * - `ok`: the record (or, when the file is bad now, the last good copy: `stale`);
 * - `closed`: the file can't be read and no good copy was ever had.
 */
export type ReservationsState =
	| { kind: "absent" }
	| { kind: "ok"; record: LoginReservations; stale?: true }
	| { kind: "closed" };

interface Cached { mtimeMs: number; size: number; ino: number; record: LoginReservations }
/** Per file: the last good copy, and the stat it was read at (-1: a seed, never matching a real stat). */
const lastGood = new Map<string, Cached>();

/** Start this process with `record` as its last good copy (a chat process, from the server's). */
export function seedReservations(agentDir: string, record: LoginReservations): void {
	const file = reservationsPath(agentDir);
	if (!lastGood.has(file)) lastGood.set(file, { mtimeMs: -1, size: -1, ino: -1, record });
}

/** Tests: forget every copy (a fresh process). */
export function forgetReservationsForTest(): void {
	lastGood.clear();
}

/** The record's state, one stat when nothing changed. */
export function readReservations(agentDir: string): ReservationsState {
	const file = reservationsPath(agentDir);
	let st: fs.Stats;
	try {
		st = fs.statSync(file);
	} catch (err) {
		if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return { kind: "absent" };
		const kept = lastGood.get(file);
		return kept ? { kind: "ok", record: kept.record, stale: true } : { kind: "closed" };
	}
	const kept = lastGood.get(file);
	if (kept && kept.mtimeMs === st.mtimeMs && kept.size === st.size && kept.ino === st.ino) return { kind: "ok", record: kept.record };
	let record: LoginReservations | null = null;
	try {
		record = parseReservations(JSON.parse(fs.readFileSync(file, "utf8")));
	} catch {
		record = null;
	}
	if (record) {
		lastGood.set(file, { mtimeMs: st.mtimeMs, size: st.size, ino: st.ino, record });
		return { kind: "ok", record };
	}
	return kept ? { kind: "ok", record: kept.record, stale: true } : { kind: "closed" };
}

/** On: the rules apply. `closed` counts as on (fail closed); absent and `on: false` don't. */
export function reservationsActive(state: ReservationsState): boolean {
	return state.kind === "closed" || (state.kind === "ok" && state.record.on);
}

/** Change the record under `fn` (from the last good copy, or empty when absent) and write it atomically, 0600. Throws while closed. */
export function updateReservations(agentDir: string, fn: (r: LoginReservations) => void): LoginReservations {
	const state = readReservations(agentDir);
	if (state.kind === "closed") throw new ReservationsUnreadable();
	const record: LoginReservations = state.kind === "ok" ? structuredClone(state.record) : emptyReservations();
	fn(record);
	const checked = parseReservations(record);
	if (!checked) throw new Error("Invalid login reservations");
	fs.mkdirSync(agentDir, { recursive: true });
	writeJsonStore(reservationsPath(agentDir), checked, { mode: 0o600, pretty: true });
	// Known at once, whatever the file's new stat.
	try {
		const st = fs.statSync(reservationsPath(agentDir));
		lastGood.set(reservationsPath(agentDir), { mtimeMs: st.mtimeMs, size: st.size, ino: st.ino, record: checked });
	} catch { /* the next read parses it */ }
	return checked;
}

export class ReservationsUnreadable extends Error {
	constructor() { super(`${UNREADABLE_TEXT} Fix or remove ${RESERVATIONS_FILE_NAME}.`); this.name = "ReservationsUnreadable"; }
}

/** The Claude logins reserved, by id → group id. */
export const claudeReserved = (r: LoginReservations): Record<string, string> => r.reserved.claude ?? {};

/** What a group no longer listed shows as, after "reserved for". */
export const REMOVED_GROUP_LABEL = "a group that was removed";
/** The label a group id shows as. */
export const groupLabel = (r: LoginReservations, group: string): string => r.groups.find((g) => g.id === group)?.label ?? REMOVED_GROUP_LABEL;

/**
 * Whether linked computer `caller` may take login `id` back while the rules apply: it moved the login here (whatever
 * became of its group), or a listed group the login is reserved for lists it. Never for a login not reserved.
 */
export function mayTakeBack(r: LoginReservations, id: string, caller: string): boolean {
	const group = claudeReserved(r)[id];
	if (!group) return false;
	return r.broughtBy?.[id] === caller || !!r.groups.find((g) => g.id === group)?.callers.includes(caller);
}

/**
 * Whose logins a chat started by `starter` runs on, while the rules apply:
 * - `{group, label}`: the group listing it;
 * - `{}`: a linked computer in no group (no login);
 * - undefined: anyone else (the device's order, reserved logins left out).
 */
export function bindingOf(r: LoginReservations, starter: string | undefined): { group?: string; label?: string } | undefined {
	if (!starter) return undefined;
	const g = r.groups.find((x) => x.callers.includes(starter));
	if (g) return { group: g.id, label: g.label };
	return starter.startsWith("peer:") ? {} : undefined;
}

/** A text of the record's, else Sova's default, with `{time}` and `{name}` filled. */
export function reservationText(r: LoginReservations | undefined, key: ReservationTextKey, fill: { time?: string; name?: string } = {}): string {
	const t = r?.texts[key] ?? DEFAULT_TEXTS[key];
	return t.replaceAll("{time}", fill.time ?? "").replaceAll("{name}", fill.name ?? "");
}
