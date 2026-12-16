/**
 * Logins reserved for groups of computers: the record and its readers.
 *
 * `<agent dir>/login-reservations.json`, `{version: 1, on, texts?, groups, reserved, broughtBy?, unlistedPeers?}`,
 * written by Sova's server (atomically, 0600) and read by the server, the pool agent and every chat process.
 * - Absent: nobody set it up. Every selection is today's; the cost is one failed stat per read.
 * - Valid with `on: true`: the rules apply (accounts.ts `walk`, `reservationRefusal`).
 * - Valid with `on: false`: no chat is bound and none is refused, but a reserved login stays unused by everyone until
 *   this is on again, the login is unreserved or removed, or the computer that moved it here takes it back.
 * - Present but unreadable or malformed: never off. Each reader keeps the last good copy it parsed (a bad
 *   read never replaces it); a chat process starts seeded with the server's last good copy. With no good
 *   copy at all the state is `closed`: chats are refused, the pool lends nothing.
 *
 * A reservation outlives its group: a login reserved for a group no longer listed is used by nobody until the group is
 * listed again, the login is unreserved, or the computer that moved it here (`broughtBy`) takes it back.
 *
 * Only `reserved.claude` is enforced; other providers' maps are kept as read and ignored.
 *
 * Written by a later version: a field (of the record or of a group), a text key or a kind of caller this one doesn't
 * know, and more groups or callers than it writes, are read past and kept when it rewrites the record. Anything it does know that is missing
 * or broken makes the whole record unreadable: a half-read one could unreserve a login.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { writeJsonStore } from "../state-file/state-file.ts";

export const RESERVATIONS_FILE_NAME = "login-reservations.json";
export const reservationsPath = (agentDir: string): string => path.join(agentDir, RESERVATIONS_FILE_NAME);

export const GROUP_LABEL_MAX = 80;
export const GROUPS_MAX = 512;
/** All groups together: the most callers a write may leave listed. */
export const CALLERS_MAX = 512;
export const TEXT_MAX = 200;
const GROUP_ID_RE = /^[A-Za-z0-9_.-]{1,64}$/;
/** The caller forms Sova records for who started a chat: a linked computer, this Sova's page, an extension. */
const CALLER_RE = /^(operator|peer:[^\s]{1,120}|ext:[A-Za-z0-9_.-]{1,64})$/;
/** A kind of caller a later version may record: it matches no one here. Never a broken form of a kind known now. */
const LATER_CALLER_RE = /^(?!(?:operator|peer|ext)(?::|$))[a-z][a-z0-9_-]{0,31}(?::[^\s]{1,200})?$/;
const RESERVABLE_LOGIN_RE = /^l-[0-9a-f]{8}$/;
const PROVIDER_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/;

export const isGroupId = (v: unknown): v is string => typeof v === "string" && GROUP_ID_RE.test(v);
export const isReservationCaller = (v: unknown): v is string => typeof v === "string" && CALLER_RE.test(v);

/** A caller as the record may hold it: one Sova records, or a later version's. */
const isRecordedCaller = (v: unknown): v is string => isReservationCaller(v) || (typeof v === "string" && LATER_CALLER_RE.test(v));

export interface ReservationGroup { id: string; label: string; callers: string[] }
export type ReservationTextKey = "noLogin" | "limited" | "signIn" | "off";
export const TEXT_KEYS: readonly ReservationTextKey[] = ["noLogin", "limited", "signIn", "off"];
export type ReservationTexts = Partial<Record<ReservationTextKey, string>>;
/** What a linked computer in no group gets while the rules apply: no login, or the logins nobody reserved. */
export type UnlistedPeers = "refuse" | "unreserved";
export const UNLISTED_PEERS: readonly UnlistedPeers[] = ["refuse", "unreserved"];
export interface LoginReservations {
	version: 1;
	on: boolean;
	texts: ReservationTexts;
	groups: ReservationGroup[];
	/** provider → login id → group id. */
	reserved: Record<string, Record<string, string>>;
	/** Claude login id → the linked computer (its caller) that moved it here: it alone can take it back. */
	broughtBy?: Record<string, string>;
	/** Only in the copy a chat is handed (`reservationsFor`): some other groups' names didn't fit. */
	namesLeftOut?: true;
	/** As written; read through `unlistedPeersOf`: absent, or a value this version doesn't know, refuses. */
	unlistedPeers?: unknown;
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

/** One group from untrusted input, or null. `recorded`: from the record, where a later version's caller kinds and counts stand. */
export function parseGroup(v: unknown, id?: string, recorded = false): ReservationGroup | null {
	const g = v as { id?: unknown; label?: unknown; callers?: unknown } | null;
	if (!g || typeof g !== "object") return null;
	const gid = id ?? g.id;
	if (!isGroupId(gid)) return null;
	if (typeof g.label !== "string" || !g.label.trim() || g.label.length > GROUP_LABEL_MAX) return null;
	if (!Array.isArray(g.callers) || !g.callers.every(recorded ? isRecordedCaller : isReservationCaller)) return null;
	return { id: gid, label: g.label.trim(), callers: [...new Set(g.callers as string[])] };
}

/** How many callers `groups` list in all. */
export const callerCount = (groups: readonly ReservationGroup[]): number => groups.reduce((n, g) => n + g.callers.length, 0);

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

const isTextKey = (k: string): k is ReservationTextKey => (TEXT_KEYS as readonly string[]).includes(k);

/** Texts from untrusted input, or null: plain text, at most TEXT_MAX each. `recorded`: from the record, where a key this version doesn't know is kept as it is. */
export function parseTexts(v: unknown, recorded = false): ReservationTexts | null {
	if (v === undefined) return {};
	if (!v || typeof v !== "object" || Array.isArray(v)) return null;
	const out: Array<[string, unknown]> = [];
	for (const [k, t] of Object.entries(v as Record<string, unknown>)) {
		if (!isTextKey(k)) {
			if (!recorded) return null;
			out.push([k, t]);
			continue;
		}
		if (t === undefined || t === null || t === "") continue;
		// Plain text: no markup, no control characters.
		if (typeof t !== "string" || t.length > TEXT_MAX || /[<>\u0000-\u001f\u007f]/.test(t)) return null;
		out.push([k, t]);
	}
	return Object.fromEntries(out) as ReservationTexts;
}
/** The texts this version knows, of a record's. */
export const knownTexts = (r: LoginReservations): ReservationTexts => Object.fromEntries(Object.entries(r.texts).filter(([k]) => isTextKey(k)));
/** `texts` in place of the record's, its keys from a later version kept. */
export const replaceTexts = (r: LoginReservations, texts: ReservationTexts): ReservationTexts =>
	({ ...Object.fromEntries(Object.entries(r.texts).filter(([k]) => !isTextKey(k))), ...texts });
/** `group` in place of the record's of the same id, if any: what a later version put in that one (fields, kinds of caller) stays. */
export function replaceGroup(r: LoginReservations, group: ReservationGroup): ReservationGroup {
	const was = r.groups.find((g) => g.id === group.id);
	return was ? { ...was, ...group, callers: [...group.callers, ...was.callers.filter((c) => !isReservationCaller(c))] } : group;
}

/** A whole record, or null when any part of it is wrong: a half-read record could unreserve a login. */
export function parseReservations(raw: unknown): LoginReservations | null {
	const r = raw as Record<string, unknown> | null;
	if (!r || typeof r !== "object" || Array.isArray(r) || r.version !== 1 || typeof r.on !== "boolean") return null;
	const texts = parseTexts(r.texts ?? {}, true);
	if (!texts) return null;
	if (!Array.isArray(r.groups)) return null;
	const groups: ReservationGroup[] = [];
	for (const g of r.groups) {
		const parsed = parseGroup(g, undefined, true);
		if (!parsed || groups.some((x) => x.id === parsed.id)) return null;
		groups.push({ ...(g as object), ...parsed });
	}
	// A caller is in one group at most: two would leave which login its chats use to the list's order.
	if (callerClash(groups)) return null;
	const reservedIn = r.reserved;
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
		if (!RESERVABLE_LOGIN_RE.test(login) || !isRecordedCaller(caller)) return null;
		broughtBy[login] = caller;
	}
	const { broughtBy: _brought, ...rest } = r; // what it doesn't know stays, as it is
	return { ...rest, version: 1, on: r.on, texts, groups, reserved, ...(Object.keys(broughtBy).length ? { broughtBy } : {}) };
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
/** The same in a chat's copy that lacks some names: which of the two it is can't be told there. */
export const UNNAMED_GROUP_LABEL = "another group";
/** The label a group id shows as. */
export const groupLabel = (r: LoginReservations, group: string): string => r.groups.find((g) => g.id === group)?.label ?? (r.namesLeftOut ? UNNAMED_GROUP_LABEL : REMOVED_GROUP_LABEL);

/**
 * Whether linked computer `caller` may take login `id` back, on or off: it moved the login here, whatever became of its
 * group. Never for a login not reserved, nor for one signed in here (nobody moved it).
 */
export const mayTakeBack = (r: LoginReservations, id: string, caller: string): boolean => !!claudeReserved(r)[id] && r.broughtBy?.[id] === caller;
/** Whether the listed group login `id` is reserved for lists `caller`: it may use the login, not take it. */
export const usesReserved = (r: LoginReservations, id: string, caller: string): boolean => {
	const group = claudeReserved(r)[id];
	return !!group && !!r.groups.find((g) => g.id === group)?.callers.includes(caller);
};

/** What a linked computer in no group gets while the rules apply: refused, unless the record says otherwise in a word this version knows. */
export const unlistedPeersOf = (r: LoginReservations): UnlistedPeers => (r.unlistedPeers === "unreserved" ? "unreserved" : "refuse");

/**
 * Whose logins a chat started by `starter` runs on, while the rules apply:
 * - `{group, label}`: the group listing it;
 * - `{}`: a linked computer in no group (no login), unless the record lets those use the logins nobody reserved;
 * - undefined: anyone else (the device's order, reserved logins left out).
 */
export function bindingOf(r: LoginReservations, starter: string | undefined): { group?: string; label?: string } | undefined {
	if (!starter) return undefined;
	const g = r.groups.find((x) => x.callers.includes(starter));
	if (g) return { group: g.id, label: g.label };
	return starter.startsWith("peer:") && unlistedPeersOf(r) === "refuse" ? {} : undefined;
}

/** The most bytes the other groups' names take in the copy a chat is handed. */
const OTHER_GROUPS_BYTES = 64 * 1024;

/** The groups a chat started by `starter` needs: its own, always; and, to name in a refusal, those a login is reserved for, all or none. */
function groupsFor(r: LoginReservations, starter: string | undefined): Pick<LoginReservations, "groups" | "namesLeftOut"> {
	const own = r.groups.filter((g) => starter && g.callers.includes(starter)).map((g) => ({ id: g.id, label: g.label, callers: [starter!] }));
	const reservedFor = new Set(Object.values(claudeReserved(r)));
	const others = r.groups.filter((g) => reservedFor.has(g.id) && g.id !== own[0]?.id).map((g) => ({ id: g.id, label: g.label, callers: [] }));
	return Buffer.byteLength(JSON.stringify(others)) <= OTHER_GROUPS_BYTES ? { groups: [...own, ...others] } : { groups: own, namesLeftOut: true };
}

/**
 * The record as a chat started by `starter` is handed it, in its process's environment: what its own rules need and no
 * other computer, so its size doesn't grow with the callers listed (one variable holds 128 KB at most). Which logins it
 * may use comes from `reserved`, always whole, and its own group, always there; other groups are only names.
 */
export const reservationsFor = (r: LoginReservations, starter: string | undefined): LoginReservations => ({
	version: 1,
	on: r.on,
	texts: knownTexts(r),
	...groupsFor(r, starter),
	reserved: r.reserved,
	...(unlistedPeersOf(r) === "refuse" ? {} : { unlistedPeers: unlistedPeersOf(r) }),
});

/** A text of the record's, else Sova's default, with `{time}` and `{name}` filled. */
export function reservationText(r: LoginReservations | undefined, key: ReservationTextKey, fill: { time?: string; name?: string } = {}): string {
	const t = r?.texts[key] ?? DEFAULT_TEXTS[key];
	return t.replaceAll("{time}", fill.time ?? "").replaceAll("{name}", fill.name ?? "");
}
