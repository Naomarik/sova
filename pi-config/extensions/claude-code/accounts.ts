/**
 * Claude logins: the one reader and writer of `<agent dir>/claude-accounts.json` (the registry),
 * `<agent dir>/claude-accounts-state.json` (this host's standing of each login) and each login's
 * directory `<agent dir>/claude-accounts/<id>/`, plus the one resolver from a login to the
 * environment a `claude` process runs with.
 *
 * A LOGIN is one Claude Code config directory with its own `.credentials.json` (one refresh
 * chain). Several logins may share one Claude account (`accountUuid`). Claude Code's own
 * directory (`~/.claude`, or `$CLAUDE_CONFIG_DIR` unless that names an added login's directory) is
 * the implicit login `default`: never stored,
 * never moved, never written here. Claude Code stays the only program that signs in, refreshes
 * and signs out; this file reads no token. On macOS a login's credentials may live in the keychain
 * instead of the file (./keychain.ts): its signed-in time is read there when the file is missing.
 *
 * Node built-ins only: Sova's server imports this file directly (server/claude-accounts.ts), so
 * it must never import the pi runtime or another pi-config module (./keychain.ts, built-ins only
 * and importing nothing of this one, is part of it).
 *
 * Absent registry = only `default`. Malformed registry = only `default`, plus the error, and the
 * file is never overwritten by a reader.
 *
 * The pool (phase 2, while the mesh is on): a login's registry `device` is the device that HOLDS
 * it (`null` = kept here, free, for lending by this host as the keeper; never run here). Sova's
 * pool agent (server/claude-pool/) moves logins between devices; this file gives it what every
 * `claude` spawn must honour: `.sova-leaving` (a login on its way out is never chosen), the
 * per-process leases under `.sova-leases/` (which processes still run on a login), the chats'
 * hand-picks under `.sova-picks/` (a picked login is never returned for idleness), and the
 * borrow requests (`claude-pool/wants/`) a spawn with no usable login writes and waits on.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { parseEtime, processFacts } from "../process-facts/process-facts.ts";
import { writeJsonStore } from "../state-file/state-file.ts";
import { keychainItemMtime, type KeychainOptions } from "./keychain.ts";
import { FIXED_CLAUDE_ENV } from "./fixed-settings.ts";
import { claudeExecutable } from "./claude-executable.ts";
import { bindingOf, claudeReserved, groupLabel, parseReservations, readReservations, reservationText, UNREADABLE_TEXT, type LoginReservations } from "./login-reservations.ts";

export const ACCOUNTS_FILE_NAME = "claude-accounts.json";
export const ACCOUNTS_STATE_FILE_NAME = "claude-accounts-state.json";
export const ACCOUNTS_DEV_FILE_NAME = "claude-accounts-dev.json";
export const ACCOUNTS_DIR_NAME = "claude-accounts";
/** Claude Code's own directory, as a login. */
export const DEFAULT_LOGIN_ID = "default";
/** The device id of a host without a mesh id. */
export const LOCAL_DEVICE_ID = "local";
/** Enables the development switch (claude-accounts-dev.json). */
export const ACCOUNTS_DEV_ENV = "SOVA_CLAUDE_ACCOUNTS_DEV";
/** A limit with no reset time keeps its logins out this long. */
export const DEFAULT_LIMIT_COOLDOWN_MS = 15 * 60_000;
/** A login on its way to another device: `<login dir>/.sova-leaving` `{v: 1, at, reason}`. */
export const LEAVING_FILE_NAME = ".sova-leaving";
/** Per-process leases: `<login dir>/.sova-leases/<owner pid>.json`. */
export const LEASES_DIR_NAME = ".sova-leases";
/** Chats that picked a login by hand: `<login dir>/.sova-picks/<pi session id>.json` `{v: 1, session, at}`. */
export const PICKS_DIR_NAME = ".sova-picks";
/** `<agent dir>/claude-pool/`: the pool agent's heartbeat (`agent.json`) and borrow requests (`wants/`). */
export const POOL_DIR_NAME = "claude-pool";
/** A heartbeat older than this means no pool agent runs here: nothing waits for a borrow. */
export const POOL_AGENT_FRESH_MS = 30_000;
/** How long a spawn waits for its borrow. */
export const WANT_WAIT_MS = 30_000;
/** How often a process rewrites its leases and releases idle users of leaving logins. */
export const LEASE_TICK_MS = 5_000;
/** A lease its owner has not rewritten for this long has no owner (the pid is gone or reused): only its live `claude` children count. */
export const LEASE_STALE_MS = 60_000;
/** What the development switch's forced limit says about its reset. */
const DEV_LIMIT_RESET_MS = 60 * 60_000;
/** Entries symlinked from `default`'s directory into every login's, so all share them. */
export const SHARED_ENTRIES = ["projects", "settings.json", "CLAUDE.md", "agents", "commands", "skills", "plugins"] as const;
const LOGIN_ID_RE = /^l-[0-9a-f]{8}$/;
const DEVICE_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_LABEL = 80;
const MAX_TEXT = 200;

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

/** Who a login is, from Claude Code's own `.claude.json` (`oauthAccount`). Never a token. */
export interface ClaudeLoginIdentity {
	accountUuid?: string;
	email?: string;
	orgUuid?: string;
	orgName?: string;
	/** subscriptionType / billing plan, as Claude Code names it. */
	plan?: string;
	rateLimitTier?: string;
}
export interface ClaudeLoginRecord {
	id: string;
	label?: string;
	addedAt: number;
	/** false: never chosen automatically. */
	enabled: boolean;
	/** The mesh device this login is assigned to (at most one); `local` = this host before it had a mesh id. */
	device: string | null;
	identity: ClaudeLoginIdentity | null;
}
export interface ClaudeDeviceEntry {
	/** Login ids in the order this device tries them; may include `default`. */
	order: string[];
	/** false: this device never chooses `default` automatically. Absent = true. */
	defaultEnabled?: boolean;
}
export interface ClaudeAccountsFile {
	version: 1;
	logins: ClaudeLoginRecord[];
	devices: Record<string, ClaudeDeviceEntry>;
}
export type ClaudeAccountsRead =
	| { state: "absent"; file: string; value: ClaudeAccountsFile }
	| { state: "ok"; file: string; value: ClaudeAccountsFile }
	| { state: "malformed"; file: string; value: ClaudeAccountsFile; errors: string[] };

/** A turn's account failure, as the transport classifies it (transport.ts classifyClaudeFailure). */
export interface ClaudeAccountFailure {
	kind: "limit" | "auth";
	/** When the limit resets (ms epoch), when the stream said. */
	resetsAt?: number;
	/** `five_hour`, `seven_day`, … when the stream said. */
	window?: string;
	/** A short human reason, never a token. */
	message?: string;
}
export interface ClaudeLoginStanding {
	kind: "limit" | "auth";
	at: number;
	/** limit: out until then (ms epoch). */
	until?: number;
	window?: string;
	message?: string;
	/** auth: the credentials file's mtime at the failure; a newer file means it was signed in again. */
	credentialsMtime?: number;
	/** limit: recorded because another login of the same account hit it. */
	via?: string;
}
export interface ClaudeAccountsState {
	version: 1;
	logins: Record<string, ClaudeLoginStanding>;
}
/** A login as a spawn uses it. */
export interface ClaudeLoginChoice {
	id: string;
	/** What notices call it: its label, else its email, else its id. */
	label: string;
	/** Merged over the child's environment: `CLAUDE_CONFIG_DIR`, or nothing for `default` (in a hermetic agent dir, its `claude-default/`). */
	env: Record<string, string>;
	accountUuid?: string;
}
/** A failover, or a switch the user chose, as a notice reports it. */
export interface ClaudeLoginSwitch {
	from: ClaudeLoginChoice;
	to: ClaudeLoginChoice;
	/** A failover's failure; absent for a switch the user chose (entry reason `manual`). */
	failure?: ClaudeAccountFailure;
	/** `moved`: the session's login stopped being usable here without a failure or a pick (it left, was removed…). */
	reason?: "moved";
	/** `moved`: why `from` can't run here (ClaudeLogins.absence's `code`), and until when, for `limited`. */
	cause?: LoginGoneCause;
	until?: number;
	/** `moved` off the project's (or organization's) login: whose it is; `from` is that login. */
	prefer?: { source: "project" | "org"; name?: string };
	/** "Claude: switched A → B (5h limit, resets 15:00)" · "… (chosen by you)" · "… (A left this device)". */
	text: string;
}

/**
 * What the host that started this process says about the login its chats should prefer (a Sova
 * chat in a project with a login of its own): `prefer` names that login and whose it is; `saved`
 * names logins kept for other work, taken only when no other added login has room. Handed over in
 * LOGIN_CONTEXT_ENV (JSON); absent (a terminal session) = the device's order, as always.
 */
export interface ClaudeLoginPreference {
	login: string;
	source: "project" | "org";
	/** The project's or organization's name, as the note names it. */
	name: string;
}
export interface ClaudeLoginContext {
	prefer?: ClaudeLoginPreference;
	saved?: string[];
	/**
	 * Who started the chat at the top of this one's chain, once login reservations were set up here, on or off
	 * (login-reservations.ts): the caller its group is found by, at every selection.
	 */
	starter?: string;
	/** Who started it is recorded or not, but that can't be read: no Claude turn runs until a start that can read it. */
	starterUnreadable?: true;
	/** The server's last good reservations record when this process started: used while the file can't be read. */
	reservations?: LoginReservations;
	/**
	 * The server's agent dir, when this process runs on another one (a helper on its worktree's own settings): whose
	 * reservations say whether it may run at all. Never which of its own logins it uses: those are no one's there.
	 */
	serverDir?: string;
}
export const LOGIN_CONTEXT_ENV = "SOVA_CLAUDE_LOGIN_CONTEXT";

/** What a chat with no login reserved for it selects: no login at all, never `default` (ClaudeLogins.select throws). */
export const NO_LOGIN_ID = "none";
/** A chat the reservations leave no login (or whose record can't be read): its message is the refusal. */
export class LoginReservationRefused extends Error {
	constructor(message: string) { super(message); this.name = "LoginReservationRefused"; }
}
export const reservedText = (label: string): string => `That Claude login is reserved for ${label}.`;
/** A helper on its worktree's own settings whose chat runs only on reserved logins: `label` its group's, none for a computer in no group. */
export const worktreeHelperText = (record: LoginReservations, label?: string): string =>
	`${label ? `This helper runs on its worktree's own settings, which have no login reserved for ${label}.` : reservationText(record, "noLogin")} Start it without useWorktreeConfig.`;
export const onlyReservedText = (label: string): string => `This session runs only on logins reserved for ${label}.`;

/**
 * The reservations as they apply to one selection: `off` (no record), `closed` (the record can't be read and no good
 * copy is known, or who started the chat can't be), or `on`: a record, with the chat's binding (login-reservations.ts bindingOf; none while switched off,
 * when every reserved login is still left out). `worktree`: a bound helper on its worktree's own settings, which has no
 * login there.
 */
export type ReservationRules =
	| { kind: "off" }
	| { kind: "closed" }
	| { kind: "on"; record: LoginReservations; binding: { group?: string; label?: string } | undefined; worktree?: true };

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

/** `PI_CODING_AGENT_DIR` (a leading `~` expanded) when set, else `~/.pi/agent` — as pi resolves it. */
export function defaultAgentDir(env: NodeJS.ProcessEnv = process.env): string {
	const raw = env.PI_CODING_AGENT_DIR?.trim();
	if (!raw) return path.join(os.homedir(), ".pi", "agent");
	if (raw === "~") return os.homedir();
	if (raw.startsWith("~/")) return path.join(os.homedir(), raw.slice(2));
	return raw;
}
/** `realpath` where the path exists, else the path resolved. */
function realOrResolved(p: string): string {
	try { return fs.realpathSync(p); } catch { return path.resolve(p); }
}
/** Whether `p` is `root` or inside it, comparing both as given and as resolved through links. */
function within(p: string, root: string): boolean {
	for (const r of new Set([path.resolve(root), realOrResolved(root)])) {
		for (const q of new Set([path.resolve(p), realOrResolved(p)])) {
			const rel = path.relative(r, q);
			if (!rel.startsWith("..") && !path.isAbsolute(rel)) return true;
		}
	}
	return false;
}
/**
 * Whether `dir` lies under an added login's `claude-accounts/`: of `agentDir` when given, of the
 * effective agent dir, and of pi's default `~/.pi/agent` (the dirs the sandbox protects).
 */
export function underLoginsDir(dir: string, env: NodeJS.ProcessEnv = process.env, agentDir?: string): boolean {
	const agents = new Set([...(agentDir ? [agentDir] : []), defaultAgentDir(env), path.join(os.homedir(), ".pi", "agent")]);
	return [...agents].some((a) => within(dir, path.join(a, ACCOUNTS_DIR_NAME)));
}
/**
 * `$CLAUDE_CONFIG_DIR` as Claude Code's own directory, or undefined. An inherited one that names an
 * added login's directory is not: a Sova-spawned `claude` (and any pi started under it) runs with
 * that, and taking it for `default` would run `default` on a pool login without a lease.
 */
export function ownClaudeConfigDir(env: NodeJS.ProcessEnv = process.env, agentDir?: string): string | undefined {
	const raw = env.CLAUDE_CONFIG_DIR?.trim();
	return raw && !underLoginsDir(raw, env, agentDir) ? raw : undefined;
}
/** Claude Code's own directory: `$CLAUDE_CONFIG_DIR` (unless a login's directory), else `~/.claude`. */
export function defaultClaudeDir(env: NodeJS.ProcessEnv = process.env, agentDir?: string): string {
	return ownClaudeConfigDir(env, agentDir) ?? path.join(os.homedir(), ".claude");
}
/** Where Claude Code keeps `.claude.json` for a directory: inside it, except `~/.claude.json` for the unset default. */
export function claudeJsonPath(dir: string, isDefault: boolean, env: NodeJS.ProcessEnv = process.env, agentDir?: string): string {
	if (isDefault && !ownClaudeConfigDir(env, agentDir)) return path.join(os.homedir(), ".claude.json");
	return path.join(dir, ".claude.json");
}
/**
 * The environment a `claude` spawn starts from: `env` without an inherited `CLAUDE_CONFIG_DIR`
 * that names a login's directory, so a spawn on `default` (whose choice sets nothing) runs on
 * Claude Code's own directory. A chosen login's `CLAUDE_CONFIG_DIR` is merged over this.
 * FIXED_CLAUDE_ENV goes over any inherited value.
 */
export function claudeBaseEnv(env: NodeJS.ProcessEnv = process.env, agentDir?: string): NodeJS.ProcessEnv {
	const out = { ...env };
	if (out.CLAUDE_CONFIG_DIR !== undefined && !ownClaudeConfigDir(out, agentDir)) delete out.CLAUDE_CONFIG_DIR;
	return Object.assign(out, FIXED_CLAUDE_ENV);
}
export const accountsPath = (agentDir: string): string => path.join(agentDir, ACCOUNTS_FILE_NAME);
export const accountsStatePath = (agentDir: string): string => path.join(agentDir, ACCOUNTS_STATE_FILE_NAME);
export const accountsDevPath = (agentDir: string): string => path.join(agentDir, ACCOUNTS_DEV_FILE_NAME);
export function loginDir(agentDir: string, id: string): string {
	if (!LOGIN_ID_RE.test(id)) throw new Error(`Not a login id: ${id}`);
	return path.join(agentDir, ACCOUNTS_DIR_NAME, id);
}
export const isLoginId = (id: unknown): id is string => typeof id === "string" && LOGIN_ID_RE.test(id);
export const newLoginId = (): string => `l-${randomBytes(4).toString("hex")}`;

// ---------------------------------------------------------------------------
// Registry: parse, read, write
// ---------------------------------------------------------------------------

export const emptyAccounts = (): ClaudeAccountsFile => ({ version: 1, logins: [], devices: {} });

const str = (v: unknown, max = MAX_TEXT): string | undefined => typeof v === "string" && v.trim() && v.length <= max ? v : undefined;

function parseIdentity(v: unknown, errors: string[], at: string): ClaudeLoginIdentity | null {
	if (v === null || v === undefined) return null;
	if (typeof v !== "object" || Array.isArray(v)) { errors.push(`${at} must be an object or null`); return null; }
	const out: ClaudeLoginIdentity = {};
	for (const key of ["accountUuid", "email", "orgUuid", "orgName", "plan", "rateLimitTier"] as const) {
		const value = (v as Record<string, unknown>)[key];
		if (value === undefined) continue;
		const s = str(value);
		if (!s) { errors.push(`${at}.${key} must be a short string`); continue; }
		out[key] = s;
	}
	return out;
}

/** Strict parse. Unknown top-level or login keys are errors, so a newer writer's file is never half-read. */
export function parseAccounts(input: unknown): { value: ClaudeAccountsFile; errors: string[] } {
	const errors: string[] = [];
	const value = emptyAccounts();
	if (!input || typeof input !== "object" || Array.isArray(input)) return { value, errors: ["the file must be a JSON object"] };
	const r = input as Record<string, unknown>;
	if (r.version !== 1) errors.push("version must be 1");
	for (const key of Object.keys(r)) if (!["version", "logins", "devices"].includes(key)) errors.push(`unknown key ${key}`);
	if (r.logins !== undefined && !Array.isArray(r.logins)) errors.push("logins must be a list");
	const seen = new Set<string>();
	for (const [i, raw] of (Array.isArray(r.logins) ? r.logins : []).entries()) {
		const at = `logins[${i}]`;
		if (!raw || typeof raw !== "object" || Array.isArray(raw)) { errors.push(`${at} must be an object`); continue; }
		const l = raw as Record<string, unknown>;
		for (const key of Object.keys(l)) if (!["id", "label", "addedAt", "enabled", "device", "identity"].includes(key)) errors.push(`${at}: unknown key ${key}`);
		if (!isLoginId(l.id)) { errors.push(`${at}.id must look like l-0123abcd`); continue; }
		if (seen.has(l.id)) { errors.push(`${at}.id ${l.id} is listed twice`); continue; }
		seen.add(l.id);
		if (l.label !== undefined && !str(l.label, MAX_LABEL)) errors.push(`${at}.label must be a string of at most ${MAX_LABEL}`);
		if (typeof l.addedAt !== "number" || !Number.isFinite(l.addedAt)) errors.push(`${at}.addedAt must be a time`);
		if (typeof l.enabled !== "boolean") errors.push(`${at}.enabled must be true or false`);
		if (l.device !== null && l.device !== undefined && !(typeof l.device === "string" && DEVICE_ID_RE.test(l.device))) errors.push(`${at}.device must be a device id or null`);
		value.logins.push({
			id: l.id,
			...(str(l.label, MAX_LABEL) ? { label: l.label as string } : {}),
			addedAt: typeof l.addedAt === "number" ? l.addedAt : 0,
			enabled: l.enabled !== false,
			device: typeof l.device === "string" ? l.device : null,
			identity: parseIdentity(l.identity, errors, `${at}.identity`),
		});
	}
	if (r.devices !== undefined && (!r.devices || typeof r.devices !== "object" || Array.isArray(r.devices))) errors.push("devices must be an object");
	for (const [device, raw] of Object.entries(r.devices && typeof r.devices === "object" && !Array.isArray(r.devices) ? r.devices as Record<string, unknown> : {})) {
		const at = `devices.${device}`;
		if (!DEVICE_ID_RE.test(device)) { errors.push(`${at}: not a device id`); continue; }
		if (!raw || typeof raw !== "object" || Array.isArray(raw)) { errors.push(`${at} must be an object`); continue; }
		const d = raw as Record<string, unknown>;
		for (const key of Object.keys(d)) if (!["order", "defaultEnabled"].includes(key)) errors.push(`${at}: unknown key ${key}`);
		if (!Array.isArray(d.order) || d.order.some((id) => id !== DEFAULT_LOGIN_ID && !isLoginId(id))) { errors.push(`${at}.order must be a list of login ids`); continue; }
		if (new Set(d.order).size !== d.order.length) { errors.push(`${at}.order lists a login twice`); continue; }
		if (d.defaultEnabled !== undefined && typeof d.defaultEnabled !== "boolean") errors.push(`${at}.defaultEnabled must be true or false`);
		value.devices[device] = { order: [...d.order as string[]], ...(typeof d.defaultEnabled === "boolean" ? { defaultEnabled: d.defaultEnabled } : {}) };
	}
	return { value, errors };
}

export function readAccounts(agentDir: string): ClaudeAccountsRead {
	const file = accountsPath(agentDir);
	let raw: string;
	try { raw = fs.readFileSync(file, "utf8"); }
	catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return { state: "absent", file, value: emptyAccounts() };
		return { state: "malformed", file, value: emptyAccounts(), errors: [(error as Error).message] };
	}
	let json: unknown;
	try { json = JSON.parse(raw); }
	catch (error) { return { state: "malformed", file, value: emptyAccounts(), errors: [`not JSON: ${(error as Error).message}`] }; }
	const parsed = parseAccounts(json);
	return parsed.errors.length
		? { state: "malformed", file, value: emptyAccounts(), errors: parsed.errors }
		: { state: "ok", file, value: parsed.value };
}

/** Settings → Accounts' read point answer for the Claude logins registry: its logins list and per-device order. */
export interface ClaudeAccountsInForce {
	"accounts.claude-logins": { value: ClaudeLoginRecord[]; why: "stored" | "default"; stored: ClaudeLoginRecord[] | undefined };
	"accounts.claude-order": { value: Record<string, ClaudeDeviceEntry>; why: "stored" | "default"; stored: Record<string, ClaudeDeviceEntry> | undefined };
}

/**
 * The one read point of Settings → Accounts' Claude logins registry (rule R3): `accounts.claude-logins` and
 * `accounts.claude-order` in force, read afresh at every call through readAccounts (the strict whole-file read:
 * absent or malformed holds no added login and no device entry, the defaults; a valid file is stored, empty lists
 * included). The owner stays self-contained (built-ins and its own pi-config siblings only); ClaudeLogins and the
 * server's readers answer through readAccounts, the same read.
 */
export function claudeAccountsInForce(agentDir: string = defaultAgentDir()): ClaudeAccountsInForce {
	const read = readAccounts(agentDir);
	if (read.state === "ok") {
		return {
			"accounts.claude-logins": { value: read.value.logins, why: "stored", stored: read.value.logins },
			"accounts.claude-order": { value: read.value.devices, why: "stored", stored: read.value.devices },
		};
	}
	return {
		"accounts.claude-logins": { value: [], why: "default", stored: undefined },
		"accounts.claude-order": { value: {}, why: "default", stored: undefined },
	};
}

/** Atomic (temp + rename, ../state-file), 2-space JSON with a final newline. */
function writeJsonAtomic(file: string, value: unknown, mode: number): void {
	writeJsonStore(file, value, { mode, pretty: true });
}

/** Validates, then writes atomically (0600). Throws on an invalid value; never writes over a malformed file. */
export function writeAccounts(agentDir: string, value: ClaudeAccountsFile): ClaudeAccountsFile {
	const parsed = parseAccounts(value);
	if (parsed.errors.length) throw new Error(`Invalid Claude accounts: ${parsed.errors.join("; ")}`);
	const current = readAccounts(agentDir);
	if (current.state === "malformed") throw new Error(`${current.file} is malformed and is never overwritten: ${current.errors.join("; ")}`);
	writeJsonAtomic(accountsPath(agentDir), parsed.value, 0o600);
	return parsed.value;
}

/** Read, change, write: throws on a malformed file, which stays as it is. */
export function updateAccounts(agentDir: string, change: (value: ClaudeAccountsFile) => void): ClaudeAccountsFile {
	const current = readAccounts(agentDir);
	if (current.state === "malformed") throw new Error(`${current.file} is malformed and is never overwritten: ${current.errors.join("; ")}`);
	const value = structuredClone(current.value);
	change(value);
	return writeAccounts(agentDir, value);
}

// ---------------------------------------------------------------------------
// Devices and order
// ---------------------------------------------------------------------------

/**
 * This host's device id: `SOVA_DEVICE_ID`, else the mesh id (`self.id` in `<agent dir>/sova/peers.json`),
 * else `local`.
 */
export function thisDeviceId(agentDir: string, env: NodeJS.ProcessEnv = process.env): string {
	const explicit = env.SOVA_DEVICE_ID?.trim();
	if (explicit && DEVICE_ID_RE.test(explicit)) return explicit;
	try {
		const peers = JSON.parse(fs.readFileSync(path.join(agentDir, "sova", "peers.json"), "utf8"));
		const id = peers?.self?.id;
		if (typeof id === "string" && DEVICE_ID_RE.test(id)) return id;
	} catch { /* no mesh */ }
	return LOCAL_DEVICE_ID;
}
/** Whether a login assigned to `assigned` belongs to this device (`local` always does). */
export const assignedHere = (assigned: string | null, device: string): boolean =>
	assigned !== null && (assigned === device || assigned === LOCAL_DEVICE_ID);
/**
 * Whether the pool is on: the mesh is on (`<agent dir>/sova/peers.json` lists a peer), the same
 * rule as the server's. Off, this host is its own keeper and holder: every login here is used.
 */
export function poolActive(agentDir: string): boolean {
	try {
		const peers = JSON.parse(fs.readFileSync(path.join(agentDir, "sova", "peers.json"), "utf8"));
		return Array.isArray(peers?.peers) && peers.peers.length > 0;
	} catch { return false; }
}
/** Whether this device may run a login whose registry `device` is `held`: held here, or (pool off) kept here. */
export const heldHere = (held: string | null, device: string, pool: boolean): boolean =>
	assignedHere(held, device) || (!pool && held === null);
/** This device's entry: under its id, else under `local` (written before it had a mesh id). */
export function deviceEntry(accounts: ClaudeAccountsFile, device: string): ClaudeDeviceEntry | undefined {
	return accounts.devices[device] ?? accounts.devices[LOCAL_DEVICE_ID];
}
/**
 * Accounts, then logins: `ids` with the logins of one account (`accountUuid`) together, each
 * account where its first login falls, its logins in their order. A login with no known account
 * is an account of its own. Every order (a device's, the pool's) is read through this.
 */
export function groupByAccount(ids: readonly string[], accountOf: (id: string) => string | undefined): string[] {
	const groups: string[][] = [];
	const byAccount = new Map<string, string[]>();
	for (const id of ids) {
		const account = accountOf(id);
		const group = account ? byAccount.get(account) : undefined;
		if (group) { group.push(id); continue; }
		const fresh = [id];
		groups.push(fresh);
		if (account) byAccount.set(account, fresh);
	}
	return groups.flat();
}
/**
 * The ids this device tries, in order: its order's logins that it holds, then every other login it
 * holds, oldest first, each account's logins together (`groupByAccount`), then `default` — always
 * last: Claude Code's own login is the last resort.
 * `pool` (the mesh is on): only logins held here count; off, logins kept here (`device: null`) too.
 */
export function deviceOrder(accounts: ClaudeAccountsFile, device: string, pool = false): string[] {
	const here = accounts.logins.filter((l) => heldHere(l.device, device, pool)).sort((a, b) => a.addedAt - b.addedAt).map((l) => l.id);
	const listed = (deviceEntry(accounts, device)?.order ?? []).filter((id) => id !== DEFAULT_LOGIN_ID && here.includes(id));
	const rest = here.filter((id) => !listed.includes(id));
	const accountOf = (id: string) => accounts.logins.find((l) => l.id === id)?.identity?.accountUuid;
	return [...groupByAccount([...listed, ...rest], accountOf), DEFAULT_LOGIN_ID];
}
export function loginEnabled(accounts: ClaudeAccountsFile, device: string, id: string): boolean {
	if (id === DEFAULT_LOGIN_ID) return deviceEntry(accounts, device)?.defaultEnabled !== false;
	return accounts.logins.find((l) => l.id === id)?.enabled === true;
}

// ---------------------------------------------------------------------------
// A login's directory
// ---------------------------------------------------------------------------

/**
 * An agent dir's own folder for its logins' CLI transcripts. When it exists (a hermetic `.agent` makes it:
 * scripts/hermetic-agent-dir.mjs), each login's `projects` links there instead of into default's
 * directory, so a throwaway agent dir on a copied login never writes into the user's own `~/.claude`.
 */
export const OWN_PROJECTS_DIR_NAME = "claude-projects";
/** Where a login's `projects` link points: the agent dir's own folder when it has one, else default's `projects/`. */
export function loginProjectsTarget(agentDir: string, defaultDir: string): string {
	const own = path.join(agentDir, OWN_PROJECTS_DIR_NAME);
	try { if (fs.lstatSync(own).isDirectory()) return own; } catch { /* none: default's */ }
	return path.join(defaultDir, "projects");
}
/**
 * `default`'s directory in a hermetic agent dir: `<agent dir>/claude-default/` (0700), run as `default`'s
 * CLAUDE_CONFIG_DIR. Its `.credentials.json` and `.claude.json` link to `default`'s own (read through the
 * link, never copied or written here) and its shared entries link as an added login's do, `projects` into
 * the agent dir's `claude-projects/`: a hermetic chat on `default` signs in as the user's own login and
 * keeps its CLI transcripts in the agent dir.
 */
export const OWN_DEFAULT_DIR_NAME = "claude-default";
/**
 * The directory a `default` spawn runs on in `agentDir`, when it has one of its own: only in an agent dir
 * with its own `claude-projects/` whose `default` directory lies outside it (a `default` inside the agent
 * dir, a test fixture, runs as it is). On macOS a `default` with no `.credentials.json` keeps its token in
 * the keychain under an item named for its exact CLAUDE_CONFIG_DIR, which no other directory reaches: it
 * runs as it is. Undefined: `default` runs on its own directory, as always.
 */
export function ownDefaultTarget(agentDir: string, defaultDir: string, platform: NodeJS.Platform = process.platform): string | undefined {
	if (loginProjectsTarget(agentDir, defaultDir) === path.join(defaultDir, "projects")) return undefined;
	if (within(defaultDir, agentDir)) return undefined;
	if (platform === "darwin" && !fs.existsSync(path.join(defaultDir, ".credentials.json"))) return undefined;
	return path.join(agentDir, OWN_DEFAULT_DIR_NAME);
}
/**
 * Link `dir/name` to `target`: only when the target exists and lies outside `dir`; a real file or
 * directory is left alone; a link pointing elsewhere is replaced (unlinked, never removed recursively).
 */
function linkEntry(dir: string, name: string, target: string): void {
	if (!fs.existsSync(target) || within(target, dir)) return;
	const link = path.join(dir, name);
	let stat: fs.Stats | undefined;
	try { stat = fs.lstatSync(link); } catch { stat = undefined; }
	if (stat && !stat.isSymbolicLink()) return;
	if (stat) {
		if (fs.readlinkSync(link) === target) return;
		fs.unlinkSync(link);
	}
	fs.symlinkSync(target, link);
}
/**
 * Create (0700) `default`'s own directory in a hermetic agent dir (ownDefaultTarget) and link it to
 * `default`'s: its credentials and `.claude.json` (`claudeJsonPath`), and the shared entries, `projects`
 * into the agent dir's `claude-projects/`. Writes nothing in `default`'s directory.
 */
export function ensureOwnDefaultDir(agentDir: string, defaultDir: string, env: NodeJS.ProcessEnv = process.env): string {
	const dir = path.join(agentDir, OWN_DEFAULT_DIR_NAME);
	fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
	try { fs.chmodSync(dir, 0o700); } catch { /* best effort */ }
	linkEntry(dir, ".credentials.json", path.join(defaultDir, ".credentials.json"));
	linkEntry(dir, ".claude.json", claudeJsonPath(defaultDir, true, env, agentDir));
	for (const name of SHARED_ENTRIES) {
		linkEntry(dir, name, name === "projects" ? loginProjectsTarget(agentDir, defaultDir) : path.join(defaultDir, name));
	}
	return dir;
}
/**
 * Create (0700) the login's directory and link the shared entries to `default`'s directory. Each
 * link is made only when its target exists, except `projects/`, which is created in `default`'s
 * directory if missing: every login must write its session records there (an agent dir with its own
 * `claude-projects/` links every login's `projects` there instead: `loginProjectsTarget`). An existing link that
 * points elsewhere is replaced (unlinked, never removed recursively); a real file or directory is
 * left alone. A `defaultDir` under `claude-accounts/` is refused before anything is written, and no
 * link is made whose target resolves into the login's own directory.
 */
export function ensureLoginDir(agentDir: string, id: string, defaultDir: string): string {
	const dir = loginDir(agentDir, id);
	if (within(defaultDir, path.join(agentDir, ACCOUNTS_DIR_NAME))) {
		throw new Error(`Claude Code's own directory cannot be a login's directory: ${defaultDir}`);
	}
	fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
	try { fs.chmodSync(dir, 0o700); } catch { /* best effort */ }
	for (const name of SHARED_ENTRIES) {
		const target = name === "projects" ? loginProjectsTarget(agentDir, defaultDir) : path.join(defaultDir, name);
		if (name === "projects" && !fs.existsSync(target)) fs.mkdirSync(target, { recursive: true });
		linkEntry(dir, name, target);
	}
	return dir;
}
/** Links repaired this process, so a spawn pays for the check once per login. */
const repaired = new Set<string>();
function repairOnce(agentDir: string, id: string, defaultDir: string): void {
	const key = `${agentDir}\u0000${id}\u0000${defaultDir}`;
	if (repaired.has(key)) return;
	try { ensureLoginDir(agentDir, id, defaultDir); repaired.add(key); } catch { /* the spawn reports what is wrong */ }
}

/** `oauthAccount` of a `.claude.json`, as an identity, or null. Reads no token. */
export const readIdentityFile = (file: string): ClaudeLoginIdentity | null => readPlanFile(file).identity;
/**
 * A `.claude.json`'s identity with the seat's own rate-limit tier (`userRateLimitTier`), which only a Team or
 * Enterprise member has. The identity's one tier prefers the organization's, so the seat's is kept apart; it
 * is in no registry, so only a login's own file tells its seat.
 */
export function readPlanFile(file: string): { identity: ClaudeLoginIdentity | null; seatTier?: string } {
	let json: any;
	try { json = JSON.parse(fs.readFileSync(file, "utf8")); } catch { return { identity: null }; }
	const a = json?.oauthAccount;
	if (!a || typeof a !== "object") return { identity: null };
	const identity: ClaudeLoginIdentity = {};
	const put = (key: keyof ClaudeLoginIdentity, value: unknown) => { const s = str(value); if (s) identity[key] = s; };
	put("accountUuid", a.accountUuid);
	put("email", a.emailAddress);
	put("orgUuid", a.organizationUuid);
	put("orgName", a.organizationName);
	// The plan as `claude auth status` names it ("max"): subscriptionType, else the organization's
	// type without its `claude_` prefix. `billingType` ("stripe_subscription") is how it is paid, not a plan.
	put("plan", a.subscriptionType ?? (typeof a.organizationType === "string" ? a.organizationType.replace(/^claude_/, "") : undefined));
	put("rateLimitTier", a.organizationRateLimitTier ?? a.userRateLimitTier ?? a.rateLimitTier);
	const seatTier = str(a.userRateLimitTier);
	return { identity: Object.keys(identity).length ? identity : null, ...(seatTier ? { seatTier } : {}) };
}
/** `claude auth status --json` for a directory: the fallback identity (no account uuid there). */
export function readIdentityFromStatus(dir: string, executable?: string, timeoutMs = 10_000): ClaudeLoginIdentity | null {
	try {
		const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CONFIG_DIR: dir };
		delete env.CLAUDECODE; delete env.CLAUDE_CODE_ENTRYPOINT;
		const out = spawnSync(executable ?? claudeExecutable(), ["auth", "status", "--json"], { env, encoding: "utf8", timeout: timeoutMs, stdio: ["ignore", "pipe", "ignore"] });
		const json = JSON.parse(out.stdout || "null");
		if (!json?.loggedIn) return null;
		const identity: ClaudeLoginIdentity = {};
		if (str(json.email)) identity.email = json.email;
		if (str(json.orgId)) identity.orgUuid = json.orgId;
		if (str(json.orgName)) identity.orgName = json.orgName;
		if (str(json.subscriptionType)) identity.plan = json.subscriptionType;
		return Object.keys(identity).length ? identity : null;
	} catch { return null; }
}
const PLAN_NAMES: Record<string, string> = { free: "Free", pro: "Pro", max: "Max", team: "Team", enterprise: "Enterprise" };
/**
 * A login's plan as people say it: "Max 20x" from a rate-limit tier (`default_claude_max_20x`),
 * else "Max" / "Pro" / … from the plan. Undefined for anything else (a billing type such as
 * `stripe_subscription`, which an older registry may hold as its plan).
 */
export function planLabel(identity: ClaudeLoginIdentity | null | undefined): string | undefined {
	const tier = identity?.rateLimitTier?.toLowerCase().match(/(?:^|_)(pro|max|team|enterprise)(?:_(\d+)x)?$/);
	if (tier) return `${PLAN_NAMES[tier[1]!]}${tier[2] ? ` ${tier[2]}x` : ""}`;
	const plan = identity?.plan?.toLowerCase().replace(/^claude_/, "");
	return plan ? PLAN_NAMES[plan] : undefined;
}
/**
 * Whether a login's plan is known to include Claude's Fable models in its own usage limits, rather than
 * billing them as usage credits (support.claude.com, article 15424964). Max does, and so does Ultra, the
 * new name of Max 20x, which Claude Code still stores as `max` with the 20x tier (article 17728952); so
 * does a premium seat on a Team plan, whose own tier (`seatTier`, readPlanFile) is Max 5x's. The
 * organization's tier never counts for a Team: its seats can differ. Pro and a standard Team seat don't
 * include it. False for everything that can't be told: an Enterprise seat (premium ones do, but nothing
 * known here names them), a Team seat with no tier of its own, an unknown or missing plan, a plan and a tier
 * that disagree.
 */
export function includesFable(identity: ClaudeLoginIdentity | null | undefined, seatTier?: string): boolean {
	const plan = identity?.plan?.toLowerCase().replace(/^claude_/, "");
	if (plan === "max") return planLabel(identity)?.startsWith(PLAN_NAMES.max!) === true;
	return plan === "team" && seatTier?.toLowerCase() === "default_claude_max_5x";
}
/**
 * When the login directory `dir`'s credentials were last written: its `.credentials.json`'s mtime;
 * on macOS, with no file, its keychain item's (attributes only, ./keychain.ts). Undefined: not
 * signed in. `fresh` skips the item's 2 s memo (the check that finishes a sign-in).
 */
export function credentialsMtime(dir: string, options: KeychainOptions & { fresh?: boolean } = {}): number | undefined {
	try { return fs.statSync(path.join(dir, ".credentials.json")).mtimeMs; } catch { /* below */ }
	if ((options.platform ?? process.platform) !== "darwin") return undefined;
	return keychainItemMtime(claudeConfigDirEnv(dir, options.env), options);
}
/**
 * The CLAUDE_CONFIG_DIR Claude Code runs the login directory `dir` with: unset (undefined) for
 * Claude Code's own `~/.claude` when the host has no CLAUDE_CONFIG_DIR of its own, else `dir`
 * itself (an added login's directory, or `default`'s own CLAUDE_CONFIG_DIR). It names the login's
 * macOS keychain item.
 */
export function claudeConfigDirEnv(dir: string, env: NodeJS.ProcessEnv = process.env, agentDir?: string): string | undefined {
	return ownClaudeConfigDir(env, agentDir) === undefined && path.resolve(dir) === path.join(os.homedir(), ".claude") ? undefined : dir;
}

// ---------------------------------------------------------------------------
// This host's standing of each login
// ---------------------------------------------------------------------------

export function readAccountsState(agentDir: string): ClaudeAccountsState {
	try {
		const json = JSON.parse(fs.readFileSync(accountsStatePath(agentDir), "utf8"));
		if (json?.version !== 1 || !json.logins || typeof json.logins !== "object") return { version: 1, logins: {} };
		const logins: Record<string, ClaudeLoginStanding> = {};
		for (const [id, s] of Object.entries(json.logins as Record<string, any>)) {
			if ((id !== DEFAULT_LOGIN_ID && !isLoginId(id)) || !s || (s.kind !== "limit" && s.kind !== "auth") || typeof s.at !== "number") continue;
			logins[id] = {
				kind: s.kind, at: s.at,
				...(typeof s.until === "number" ? { until: s.until } : {}),
				...(str(s.window) ? { window: s.window } : {}),
				...(str(s.message) ? { message: s.message } : {}),
				...(typeof s.credentialsMtime === "number" ? { credentialsMtime: s.credentialsMtime } : {}),
				...(str(s.via) ? { via: s.via } : {}),
			};
		}
		return { version: 1, logins };
	} catch { return { version: 1, logins: {} }; }
}
function updateAccountsState(agentDir: string, change: (state: ClaudeAccountsState) => void): ClaudeAccountsState {
	const state = readAccountsState(agentDir);
	change(state);
	writeJsonAtomic(accountsStatePath(agentDir), state, 0o600);
	return state;
}
export function clearStanding(agentDir: string, id: string): void {
	updateAccountsState(agentDir, (state) => { delete state.logins[id]; });
}

/** A login's standing now: ready, or out (limit until a time; auth until its credentials change). */
export type ClaudeLoginReadiness =
	| { state: "ready" }
	| { state: "limited"; until: number; window?: string; message?: string }
	| { state: "auth"; message?: string };
export function readiness(standing: ClaudeLoginStanding | undefined, dir: string, now = Date.now(), keychain: KeychainOptions = {}): ClaudeLoginReadiness {
	if (!standing) return { state: "ready" };
	if (standing.kind === "limit") {
		const until = standing.until ?? standing.at + DEFAULT_LIMIT_COOLDOWN_MS;
		return until > now ? { state: "limited", until, ...(standing.window ? { window: standing.window } : {}), ...(standing.message ? { message: standing.message } : {}) } : { state: "ready" };
	}
	const mtime = credentialsMtime(dir, keychain);
	if (mtime !== undefined && standing.credentialsMtime !== undefined && mtime > standing.credentialsMtime) return { state: "ready" };
	if (mtime !== undefined && standing.credentialsMtime === undefined && mtime > standing.at) return { state: "ready" };
	return { state: "auth", ...(standing.message ? { message: standing.message } : {}) };
}

// ---------------------------------------------------------------------------
// The pool's marks on a login: leaving, leases, borrow requests
// ---------------------------------------------------------------------------

/** Why a login is leaving this device. */
export type LeavingReason = "limit" | "auth" | "user" | "pin" | "idle" | "keeper" | "removed" | "superseded";
export interface LoginLeaving {
	v: 1; at: number; reason: LeavingReason;
	/** The mark ends by itself then (a take-back still waiting, whose asker may be gone); absent: it stands until cleared. */
	until?: number;
	/** A linked computer is taking the login back (Sova's server/claude-handover.ts, the only writer). */
	giveBack?: LoginGiveBack;
}
/** `by`: the computer asking, in its try `attempt`. `sent`: its files were answered, so it may hold them now. `killedAt`: when its processes were first stopped. `goneAt`: the stamp this pool's removed mark will carry, as that computer was told. */
export interface LoginGiveBack { by: string; attempt: string; sent?: true; killedAt?: number; goneAt?: number }
const LEAVING_REASONS: readonly LeavingReason[] = ["limit", "auth", "user", "pin", "idle", "keeper", "removed", "superseded"];
/** What a `moved` note says of a login leaving for `reason` (limit and auth name the standing instead). */
const LEAVING_CAUSES: Record<LeavingReason, LoginGoneCause> = {
	limit: "limited", auth: "auth", user: "left", pin: "left",
	idle: "left", keeper: "keeper", removed: "removed", superseded: "left",
};

/** The login's `.sova-leaving` mark, or undefined (none, or ended by its `until`). Unreadable = leaving (fail closed). */
export function readLeaving(agentDir: string, id: string): LoginLeaving | undefined {
	let raw: string;
	try { raw = fs.readFileSync(path.join(loginDir(agentDir, id), LEAVING_FILE_NAME), "utf8"); }
	catch (error) { return (error as NodeJS.ErrnoException).code === "ENOENT" ? undefined : { v: 1, at: 0, reason: "user" }; }
	try {
		const json = JSON.parse(raw);
		if (typeof json?.until === "number" && Date.now() >= json.until) return undefined;
		const g = json?.giveBack;
		return {
			v: 1, at: typeof json?.at === "number" ? json.at : 0, reason: LEAVING_REASONS.includes(json?.reason) ? json.reason : "user",
			...(typeof json?.until === "number" ? { until: json.until } : {}),
			...(typeof g?.by === "string" && typeof g.attempt === "string"
				? { giveBack: { by: g.by, attempt: g.attempt, ...(g.sent === true ? { sent: true as const } : {}), ...(typeof g.killedAt === "number" ? { killedAt: g.killedAt } : {}), ...(typeof g.goneAt === "number" ? { goneAt: g.goneAt } : {}) } }
				: {}),
		};
	} catch { return { v: 1, at: 0, reason: "user" }; }
}
/** Mark a login as leaving (kept if already marked: the first reason stands). */
export function markLeaving(agentDir: string, id: string, reason: LeavingReason, now = Date.now()): LoginLeaving {
	const existing = readLeaving(agentDir, id);
	if (existing) return existing;
	const mark: LoginLeaving = { v: 1, at: now, reason };
	const dir = loginDir(agentDir, id);
	if (fs.existsSync(dir)) writeJsonAtomic(path.join(dir, LEAVING_FILE_NAME), mark, 0o600);
	return mark;
}
/** Write a take-back's mark over whatever mark stands. Throws when it can't be written. */
export function writeGiveBack(agentDir: string, id: string, mark: { at: number; until?: number; giveBack: LoginGiveBack }): void {
	writeJsonAtomic(path.join(loginDir(agentDir, id), LEAVING_FILE_NAME), { v: 1, reason: "user", ...mark } satisfies LoginLeaving, 0o600);
}
export function clearLeaving(agentDir: string, id: string): void {
	try { fs.rmSync(path.join(loginDir(agentDir, id), LEAVING_FILE_NAME), { force: true }); } catch { /* gone */ }
}

/** One chat's hand-pick of a login: `<login dir>/.sova-picks/<pi session id>.json`. */
export interface LoginPick { v: 1; session: string; at: number }
const PICK_SESSION_RE = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}$/;
function pickFile(agentDir: string, loginId: string, sessionId: string): string | undefined {
	if (!PICK_SESSION_RE.test(sessionId)) return undefined;
	try { return path.join(loginDir(agentDir, loginId), PICKS_DIR_NAME, `${sessionId}.json`); } catch { return undefined; }
}
/**
 * Mark that chat `sessionId` picked login `loginId` by hand, so the pool agent never returns it for
 * idleness while the mark stands. Only for a login whose directory exists (never `default`).
 */
export function writeLoginPick(agentDir: string, loginId: string, sessionId: string, now = Date.now()): void {
	const file = pickFile(agentDir, loginId, sessionId);
	if (!file || !fs.existsSync(path.dirname(path.dirname(file)))) return;
	const mark: LoginPick = { v: 1, session: sessionId, at: now };
	writeJsonAtomic(file, mark, 0o600);
}
/** Drop chat `sessionId`'s pick of login `loginId` (no-op when there is none). */
export function clearLoginPick(agentDir: string, loginId: string, sessionId: string): void {
	const file = pickFile(agentDir, loginId, sessionId);
	if (file) try { fs.rmSync(file, { force: true }); } catch { /* gone */ }
}
/** Every chat's pick mark on login `loginId` (unreadable files skipped). */
export function readLoginPicks(agentDir: string, loginId: string): Array<{ session: string; at: number }> {
	let dir: string;
	try { dir = path.join(loginDir(agentDir, loginId), PICKS_DIR_NAME); } catch { return []; }
	let names: string[];
	try { names = fs.readdirSync(dir); } catch { return []; }
	const picks: Array<{ session: string; at: number }> = [];
	for (const name of names) {
		if (!name.endsWith(".json")) continue;
		const session = name.slice(0, -".json".length);
		if (!PICK_SESSION_RE.test(session)) continue;
		let json: Partial<LoginPick> | undefined;
		try { json = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")); } catch { continue; }
		if (json?.v !== 1 || json.session !== session) continue;
		picks.push({ session, at: typeof json.at === "number" ? json.at : 0 });
	}
	return picks;
}

/** Whether a process exists (a zombie counts; EPERM = someone else's, alive). */
export function pidAlive(pid: number): boolean {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try { process.kill(pid, 0); return true; }
	catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
}

/** One process's use of one login: `<login dir>/.sova-leases/<owner pid>.json`. */
export interface LoginLease {
	v: 1;
	owner: number;
	/** Users registered (a chat child, a worker, a one-shot). */
	users: number;
	/** Of those, in a turn or task now. */
	busy: number;
	/** The `claude` process ids those users run. */
	children: number[];
	/** Last time any of them was busy (ms epoch). */
	lastActiveAt: number;
	/** When the owner last wrote this file. */
	at: number;
}
/** Every process's use of a login, as the pool agent reads it. */
export interface LoginUse {
	/** Some process on this host still runs (or keeps) `claude` on the login. */
	inUse: boolean;
	busy: boolean;
	lastActiveAt: number;
	/** Live `claude` pids on the login (orphans of a dead owner included). */
	children: number[];
}
export { parseEtime };

/** A process's age in seconds and command name, from `ps` (this host's process facts; null: no such process). */
export type PsRead = (pid: number) => { ageSec: number; comm: string } | null;
const psRead: PsRead = (pid) => processFacts().program(pid);

/**
 * Whether `pid` is still a process on the login directory `dir` (read through this host's process facts,
 * ../process-facts/process-facts.ts): alive, and (Linux) its environment names `dir` as CLAUDE_CONFIG_DIR — a lease's child pid that has been reused by an unrelated
 * process is not, so it neither holds the login nor gets stopped at a drain's cut. Elsewhere (macOS
 * reads no other process's environment): a process named `claude` that started no later than
 * `since`, when the lease listing it was written (a pid reused after that started later), `now` on
 * the same clock as `since`.
 */
export function claudeRunsOn(pid: number, dir: string, since?: number, now = Date.now(), platform: NodeJS.Platform = process.platform, ps: PsRead = psRead): boolean {
	if (!pidAlive(pid)) return false;
	if (platform !== "linux") {
		const p = ps(pid);
		if (!p || path.basename(p.comm) !== "claude") return false;
		// ps counts whole seconds: a start up to 2 s past the write is the same process.
		return since === undefined || now - p.ageSec * 1000 <= since + 2_000;
	}
	return processFacts().envOf(pid)?.CLAUDE_CONFIG_DIR === dir;
}
export function readLoginUse(
	agentDir: string, id: string, alive: (pid: number) => boolean = pidAlive, now = Date.now(),
	runsOn: (pid: number, dir: string, since?: number, now?: number) => boolean = claudeRunsOn,
): LoginUse {
	const home = loginDir(agentDir, id);
	const dir = path.join(home, LEASES_DIR_NAME);
	const use: LoginUse = { inUse: false, busy: false, lastActiveAt: 0, children: [] };
	let names: string[] = [];
	try { names = fs.readdirSync(dir); } catch { return use; }
	for (const name of names) {
		if (!/^\d+\.json$/.test(name)) continue;
		let lease: LoginLease;
		try { lease = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")); } catch { continue; }
		const kids = Array.isArray(lease.children) ? [...new Set(lease.children)].filter((pid) => Number.isInteger(pid) && alive(pid) && runsOn(pid, home, typeof lease.at === "number" ? lease.at : undefined, now)) : [];
		const ownerAlive = typeof lease.at === "number" && now - lease.at <= LEASE_STALE_MS && alive(lease.owner);
		if (!ownerAlive && !kids.length) {
			try { fs.rmSync(path.join(dir, name), { force: true }); } catch { /* best effort */ }
			continue;
		}
		if (typeof lease.lastActiveAt === "number") use.lastActiveAt = Math.max(use.lastActiveAt, lease.lastActiveAt);
		if (ownerAlive && lease.users > 0) use.inUse = true;
		if (ownerAlive && lease.busy > 0) use.busy = true;
		if (kids.length) { use.inUse = true; use.children.push(...kids); }
	}
	return use;
}

/** Something in this process that runs `claude` on a login (a chat child, a worker, a one-shot). */
export interface LoginUser {
	busy(): boolean;
	/** Stop using the login (the login is leaving): called once, only while not busy. */
	release(): void | Promise<void>;
	/** The `claude` pid it runs now, if any. */
	pid(): number | undefined;
}
interface Registered { agentDir: string; login: string; user: LoginUser; lastActiveAt: number; released: boolean }

/**
 * This process's users of added logins, per login: writes their leases and, every LEASE_TICK_MS,
 * releases the idle users of a login that is leaving. One per process (a `globalThis` singleton,
 * like the bridge), so a `/reload` never forks it.
 */
export class LoginUsers {
	private readonly users = new Set<Registered>();
	private timer?: ReturnType<typeof setInterval>;
	private readonly now: () => number;
	private readonly tickMs: number;
	constructor(now: () => number = Date.now, tickMs = LEASE_TICK_MS) {
		this.now = now;
		this.tickMs = tickMs;
	}

	/** Register a user of `login` (never `default`); the returned function unregisters it. */
	add(agentDir: string, login: string, user: LoginUser): { done(): void; active(): void } {
		const entry: Registered = { agentDir, login, user, lastActiveAt: this.now(), released: false };
		this.users.add(entry);
		this.write(agentDir, login);
		this.arm();
		return {
			done: () => { if (this.users.delete(entry)) this.write(agentDir, login); if (!this.users.size) this.disarm(); },
			active: () => { entry.lastActiveAt = this.now(); this.write(agentDir, login); },
		};
	}
	/** Rewrite every lease and release idle users of leaving logins; the ticker calls it. */
	tick(): void {
		const keys = new Map<string, { agentDir: string; login: string }>();
		for (const entry of this.users) {
			keys.set(`${entry.agentDir}\u0000${entry.login}`, entry);
			if (entry.user.busy()) { entry.lastActiveAt = this.now(); continue; }
			if (entry.released) continue;
			let leaving: LoginLeaving | undefined;
			try { leaving = readLeaving(entry.agentDir, entry.login); } catch { leaving = undefined; }
			if (!leaving) continue;
			entry.released = true;
			try { void Promise.resolve(entry.user.release()).catch(() => { /* the owner reports it */ }); } catch { /* ditto */ }
		}
		for (const { agentDir, login } of keys.values()) this.write(agentDir, login);
	}
	private write(agentDir: string, login: string): void {
		const mine = [...this.users].filter((u) => u.agentDir === agentDir && u.login === login);
		let file: string;
		try { file = path.join(loginDir(agentDir, login), LEASES_DIR_NAME, `${process.pid}.json`); } catch { return; }
		try {
			if (!mine.length) { fs.rmSync(file, { force: true }); return; }
			if (!fs.existsSync(loginDir(agentDir, login))) return;
			const lease: LoginLease = {
				v: 1, owner: process.pid, users: mine.length,
				busy: mine.filter((u) => { try { return u.user.busy(); } catch { return false; } }).length,
				children: mine.map((u) => u.user.pid()).filter((pid): pid is number => typeof pid === "number"),
				lastActiveAt: Math.max(...mine.map((u) => u.lastActiveAt)),
				at: this.now(),
			};
			writeJsonAtomic(file, lease, 0o600);
		} catch { /* a lease we cannot write: the drain's bound still applies */ }
	}
	private arm(): void {
		if (this.timer) return;
		this.timer = setInterval(() => this.tick(), this.tickMs);
		this.timer.unref?.();
	}
	private disarm(): void {
		if (this.timer) clearInterval(this.timer);
		this.timer = undefined;
	}
	/** Tests: how many users are registered. */
	get size(): number { return this.users.size; }
}
const LOGIN_USERS = Symbol.for("pi-config.claude-code.login-users");
/** The process-wide LoginUsers. */
export function loginUsers(): LoginUsers {
	const host = globalThis as unknown as Record<symbol, LoginUsers | undefined>;
	return host[LOGIN_USERS] ??= new LoginUsers();
}

/**
 * A borrow request: `<agent dir>/claude-pool/wants/<pid>-<rand>.json`. `only`: that login or none
 * (a pick in the composer), answered once it is held here.
 */
export interface LoginWant { v: 1; at: number; pid: number; excludeAccounts?: string[]; excludeLogins?: string[]; only?: string }
export const wantsDir = (agentDir: string): string => path.join(agentDir, POOL_DIR_NAME, "wants");
export const poolAgentPath = (agentDir: string): string => path.join(agentDir, POOL_DIR_NAME, "agent.json");
/** Whether this host's pool agent (Sova's server, mesh on) is running: its heartbeat is fresh and its pid alive. */
export function poolAgentAlive(agentDir: string, now = Date.now()): boolean {
	try {
		const beat = JSON.parse(fs.readFileSync(poolAgentPath(agentDir), "utf8"));
		return typeof beat?.at === "number" && now - beat.at < POOL_AGENT_FRESH_MS && pidAlive(beat.pid);
	} catch { return false; }
}
export function readWants(agentDir: string): Array<{ file: string; want: LoginWant }> {
	const dir = wantsDir(agentDir);
	let names: string[] = [];
	try { names = fs.readdirSync(dir); } catch { return []; }
	const out: Array<{ file: string; want: LoginWant }> = [];
	for (const name of names.sort()) {
		if (!name.endsWith(".json")) continue;
		const file = path.join(dir, name);
		try {
			const w = JSON.parse(fs.readFileSync(file, "utf8"));
			if (typeof w?.at !== "number" || typeof w?.pid !== "number") continue;
			const list = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 64) : undefined;
			out.push({ file, want: { v: 1, at: w.at, pid: w.pid, ...(list(w.excludeAccounts) ? { excludeAccounts: list(w.excludeAccounts)! } : {}), ...(list(w.excludeLogins) ? { excludeLogins: list(w.excludeLogins)! } : {}), ...(isLoginId(w.only) ? { only: w.only } : {}) } });
		} catch { /* half-written or gone */ }
	}
	return out;
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------
// Notices
// ---------------------------------------------------------------------------

const WINDOW_LABELS: Record<string, string> = {
	five_hour: "5h limit", seven_day: "weekly limit", seven_day_opus: "weekly Opus limit",
	seven_day_sonnet: "weekly Sonnet limit", seven_day_overage_included: "weekly limit", overage: "extra-usage limit",
};
function clock(ms: number, now: number): string {
	const d = new Date(ms);
	const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
	if (ms - now < 20 * 3_600_000 && new Date(now).getDate() === d.getDate()) return hm;
	return `${d.toLocaleDateString("en-US", { weekday: "short" })} ${hm}`;
}
/** "5h limit, resets 15:00" / "sign-in failed". */
export function failureReason(failure: ClaudeAccountFailure, now = Date.now()): string {
	if (failure.kind === "auth") return "sign-in failed";
	const what = (failure.window && WINDOW_LABELS[failure.window]) || "usage limit";
	return failure.resetsAt ? `${what}, resets ${clock(failure.resetsAt, now)}` : what;
}
export function switchText(from: ClaudeLoginChoice, to: ClaudeLoginChoice, failure: ClaudeAccountFailure, now = Date.now()): string {
	return `Claude: switched ${from.label} → ${to.label} (${failureReason(failure, now)})`;
}
/** A switch the user picked in the composer. */
export function manualSwitchText(from: ClaudeLoginChoice, to: ClaudeLoginChoice): string {
	return manualWords(from.label, to.label);
}
const manualWords = (from: string, to: string) => `Claude: switched ${from} → ${to} (chosen by you)`;
/** A move the session's login forced on it (it left, was removed, …): `cause` as ClaudeLogins.absence gives it. */
export function movedText(from: ClaudeLoginChoice, to: ClaudeLoginChoice, cause: string): string {
	return movedWords(from.label, to.label, cause);
}
const movedWords = (from: string, to: string, cause: string) => `Claude: switched ${from} → ${to} (${from} ${cause})`;
/** A chat that starts off its project's login: `label` and `cause` as ClaudeLogins.absence gives them for it. */
export function preferenceText(to: ClaudeLoginChoice, prefer: Pick<ClaudeLoginPreference, "source"> & { name?: string }, label: string, cause: string): string {
	return preferenceWords(to.label, prefer, label, cause);
}
function preferenceWords(to: string, prefer: { source: "project" | "org"; name?: string }, label: string, cause: string): string {
	const whose = `${prefer.source === "org" ? "organization" : "project"}${prefer.name ? ` ${prefer.name}` : ""}'s login`;
	return `Claude: using ${to} (${whose} ${label} ${cause})`;
}

/**
 * Why a chat's login can't run here (ClaudeLogins.absence), as a `moved` entry keeps it
 * (§app.claude-logins/login-ids): left (returned for idleness, by Return, for a pin), returned to the
 * keeper, removed, off in Settings, limited (until `resetsAt`), needing sign-in, or not usable here.
 */
export type LoginGoneCause = "left" | "keeper" | "removed" | "off" | "limited" | "auth" | "unusable";
const GONE_CAUSES: readonly LoginGoneCause[] = ["left", "keeper", "removed", "off", "limited", "auth", "unusable"];
/** What a `moved` note says after the login's name: "left this device", "is limited until 15:00"… */
export function causeText(cause: LoginGoneCause, until?: number, now = Date.now()): string {
	switch (cause) {
		case "left": return "left this device";
		case "keeper": return "returned to the keeper";
		case "removed": return "was removed";
		case "off": return "is off in Settings → Accounts";
		case "limited": return until ? `is limited until ${clock(until, now)}` : "is limited";
		case "auth": return "needs sign-in";
		default: return "is not usable on this device";
	}
}
/** What a device calls a login it doesn't know, in a note worded there (§app.claude-logins/login-ids). */
export const UNKNOWN_LOGIN_NAME = "a login not on this device";

/**
 * A `claude-login` entry's note, worded where it is shown (§app.claude-logins/login-ids): an older
 * entry's own `text` as it was written; a newer one's from its ids and codes, each login named by
 * `name` (this device's notice name, else UNKNOWN_LOGIN_NAME). Undefined: the entry is no switch.
 */
export function loginNoteText(data: unknown, name: (id: string) => string, now = Date.now()): string | undefined {
	if (!data || typeof data !== "object") return undefined;
	const d = data as Record<string, unknown>;
	if (typeof d.login !== "string" || typeof d.from !== "string") return undefined;
	// An older entry (it names its logins) shows only its own text, as it always did.
	if (typeof d.text === "string" || typeof d.label === "string" || typeof d.fromLabel === "string")
		return typeof d.text === "string" && d.text.trim() ? d.text : undefined;
	const from = name(d.from), to = name(d.login);
	const resetsAt = typeof d.resetsAt === "number" && Number.isFinite(d.resetsAt) ? d.resetsAt : undefined;
	if (d.reason === "limit" || d.reason === "auth") {
		const failure: ClaudeAccountFailure = { kind: d.reason, ...(resetsAt ? { resetsAt } : {}), ...(typeof d.window === "string" ? { window: d.window } : {}) };
		return `Claude: switched ${from} → ${to} (${failureReason(failure, now)})`;
	}
	if (d.reason === "manual") return manualWords(from, to);
	if (d.reason === "moved") {
		const cause = causeText(GONE_CAUSES.includes(d.cause as LoginGoneCause) ? d.cause as LoginGoneCause : "unusable", resetsAt, now);
		const p = d.project as { source?: unknown; name?: unknown } | undefined;
		if (p && (p.source === "project" || p.source === "org"))
			return preferenceWords(to, { source: p.source, ...(typeof p.name === "string" ? { name: p.name.slice(0, 200) } : {}) }, from, cause);
		return movedWords(from, to, cause);
	}
	return `Claude: switched ${from} → ${to}`;
}

/** A ClaudeLoginContext from untrusted input, or undefined when it says nothing usable. */
export function parseLoginContext(input: unknown): ClaudeLoginContext | undefined {
	if (!input || typeof input !== "object") return undefined;
	const o = input as Record<string, unknown>;
	const out: ClaudeLoginContext = {};
	const p = o.prefer as Record<string, unknown> | undefined;
	if (p && typeof p === "object" && (p.login === DEFAULT_LOGIN_ID || isLoginId(p.login)) && (p.source === "project" || p.source === "org"))
		out.prefer = { login: p.login as string, source: p.source, name: typeof p.name === "string" ? p.name.slice(0, 200) : "" };
	if (Array.isArray(o.saved)) {
		const saved = o.saved.filter((id): id is string => isLoginId(id) && id !== out.prefer?.login);
		if (saved.length) out.saved = [...new Set(saved)];
	}
	if (typeof o.starter === "string" && /^(operator|peer:[^\s]{1,120}|ext:[A-Za-z0-9_.-]{1,64})$/.test(o.starter)) out.starter = o.starter;
	const seed = o.reservations === undefined ? null : parseReservations(o.reservations);
	if (seed) out.reservations = seed;
	if (o.starterUnreadable === true) out.starterUnreadable = true;
	if (typeof o.serverDir === "string" && path.isAbsolute(o.serverDir)) out.serverDir = o.serverDir;
	return out.prefer || out.saved || out.starter || out.starterUnreadable || out.reservations || out.serverDir ? out : undefined;
}

/** The context this process was started with (LOGIN_CONTEXT_ENV), read per call; undefined outside a Sova chat. */
export function loginContextFromEnv(env: NodeJS.ProcessEnv = process.env): ClaudeLoginContext | undefined {
	const raw = env[LOGIN_CONTEXT_ENV];
	if (!raw) return undefined;
	try { return parseLoginContext(JSON.parse(raw)); } catch { return undefined; }
}

/**
 * `order` as a spawn with `ctx` walks it: the preferred login first, then the rest, then the logins
 * saved for other work, then `default` (always last, unless it is the preferred one). No context:
 * `order` unchanged.
 */
export function orderWithContext(order: readonly string[], ctx?: ClaudeLoginContext): string[] {
	if (!ctx) return [...order];
	const prefer = ctx.prefer?.login;
	const saved = new Set((ctx.saved ?? []).filter((id) => id !== prefer && id !== DEFAULT_LOGIN_ID));
	const head = prefer && order.includes(prefer) ? [prefer] : [];
	const rest = order.filter((id) => id !== prefer && id !== DEFAULT_LOGIN_ID && !saved.has(id));
	const kept = order.filter((id) => saved.has(id));
	const tail = order.includes(DEFAULT_LOGIN_ID) && prefer !== DEFAULT_LOGIN_ID ? [DEFAULT_LOGIN_ID] : [];
	return [...head, ...rest, ...kept, ...tail];
}

// ---------------------------------------------------------------------------
// The resolver
// ---------------------------------------------------------------------------

export interface ClaudeLoginsOptions {
	agentDir?: string;
	env?: NodeJS.ProcessEnv;
	now?: () => number;
	/** How long a spawn waits for a borrow (WANT_WAIT_MS). */
	wantWaitMs?: number;
	/** How often it looks while it waits. */
	wantPollMs?: number;
	/** Where users are tracked (the process-wide loginUsers() by default). */
	users?: LoginUsers;
}

/**
 * The host's logins as spawns use them. Every call re-reads the registry and the state file (both
 * small), so a Settings change or another process's failure applies to the next spawn.
 */
/** Bound: the chat runs only on logins reserved for it, or on none. */
function boundBy(rules: ReservationRules, ctx?: ClaudeLoginContext): boolean {
	return rules.kind === "on" ? rules.binding !== undefined : rules.kind === "closed" && !!(ctx?.starter || ctx?.starterUnreadable);
}

export class ClaudeLogins {
	readonly agentDir: string;
	private readonly env: NodeJS.ProcessEnv;
	private readonly now: () => number;
	private readonly wantWaitMs: number;
	private readonly wantPollMs: number;
	private readonly users: () => LoginUsers;
	constructor(options: ClaudeLoginsOptions = {}) {
		this.env = options.env ?? process.env;
		this.agentDir = options.agentDir ?? defaultAgentDir(this.env);
		this.now = options.now ?? Date.now;
		this.wantWaitMs = options.wantWaitMs ?? WANT_WAIT_MS;
		this.wantPollMs = options.wantPollMs ?? 250;
		this.users = options.users ? () => options.users! : loginUsers;
	}
	/** Whether the pool is on here (the mesh is): only logins held here are used. */
	get pool(): boolean { return poolActive(this.agentDir); }
	get defaultDir(): string { return defaultClaudeDir(this.env, this.agentDir); }
	get device(): string { return thisDeviceId(this.agentDir, this.env); }
	accounts(): ClaudeAccountsFile { return readAccounts(this.agentDir).value; }
	dirOf(id: string): string { return id === DEFAULT_LOGIN_ID ? this.defaultDir : loginDir(this.agentDir, id); }
	/**
	 * What a `default` spawn merges over its environment: nothing (Claude Code's own directory), or in a
	 * hermetic agent dir its own `claude-default/` (ownDefaultTarget), made and linked first. A failed
	 * repair still names that directory (the spawn then reports what is wrong), never `default`'s own.
	 */
	private defaultEnv(): Record<string, string> {
		const defaultDir = this.defaultDir;
		const own = ownDefaultTarget(this.agentDir, defaultDir);
		if (!own) return {};
		try { ensureOwnDefaultDir(this.agentDir, defaultDir, this.env); } catch { /* the spawn reports what is wrong */ }
		return { CLAUDE_CONFIG_DIR: own };
	}
	identityOf(id: string, accounts = this.accounts()): ClaudeLoginIdentity | null {
		if (id === DEFAULT_LOGIN_ID) return readIdentityFile(claudeJsonPath(this.defaultDir, true, this.env, this.agentDir));
		return accounts.logins.find((l) => l.id === id)?.identity ?? null;
	}
	/** The choice for an id this host may use, or undefined. */
	choice(id: string, accounts = this.accounts()): ClaudeLoginChoice | undefined {
		const pool = this.pool;
		if (id !== DEFAULT_LOGIN_ID && !accounts.logins.some((l) => l.id === id && heldHere(l.device, this.device, pool))) return undefined;
		const identity = this.identityOf(id, accounts);
		const record = accounts.logins.find((l) => l.id === id);
		const label = record?.label ?? identity?.email ?? (id === DEFAULT_LOGIN_ID ? "default" : id);
		if (id !== DEFAULT_LOGIN_ID) repairOnce(this.agentDir, id, this.defaultDir);
		return {
			id, label,
			env: id === DEFAULT_LOGIN_ID ? this.defaultEnv() : { CLAUDE_CONFIG_DIR: loginDir(this.agentDir, id) },
			...(identity?.accountUuid ? { accountUuid: identity.accountUuid } : {}),
		};
	}
	order(accounts = this.accounts()): string[] { return deviceOrder(accounts, this.device, this.pool); }
	/** Whether a login is on its way to another device (`.sova-leaving`): never chosen then. */
	leaving(id: string): boolean {
		if (id === DEFAULT_LOGIN_ID || !isLoginId(id)) return false;
		return readLeaving(this.agentDir, id) !== undefined;
	}
	/**
	 * Lease a short-lived `claude` (model discovery, the summarizer) spawned with `env`: it counts
	 * as busy on its login until it exits, so no login leaves under it. Nothing for `default`.
	 */
	leaseChild(env: Record<string, string | undefined>, child: { pid?: number; once(event: "exit", listener: () => void): unknown }): void {
		const dir = env.CLAUDE_CONFIG_DIR;
		if (!dir || path.dirname(dir) !== path.join(this.agentDir, ACCOUNTS_DIR_NAME) || !isLoginId(path.basename(dir))) return;
		try {
			const lease = this.track(path.basename(dir), { busy: () => true, release: () => { /* it ends by itself */ }, pid: () => child.pid });
			child.once("exit", () => lease.done());
		} catch { /* no lease: the drain's bound still applies */ }
	}
	/** Register a process's use of a login (a chat child, a worker): its lease, and its release when the login leaves. */
	track(id: string, user: LoginUser): { done(): void; active(): void } {
		if (id === DEFAULT_LOGIN_ID || !isLoginId(id)) return { done() { /* default never moves */ }, active() { /* ditto */ } };
		return this.users().add(this.agentDir, id, user);
	}
	readinessOf(id: string, state = readAccountsState(this.agentDir)): ClaudeLoginReadiness {
		return readiness(state.logins[id], this.dirOf(id), this.now());
	}
	private usable(id: string, accounts: ClaudeAccountsFile, state: ClaudeAccountsState): boolean {
		return loginEnabled(accounts, this.device, id) && this.readinessOf(id, state).state === "ready" && !this.leaving(id);
	}
	/**
	 * The login a spawn runs on: `current` while it is still usable here, else the first usable
	 * login in this device's order; with none usable, `current` if it is still here, else the
	 * order's first (as before: the failure it meets is the one it would have met).
	 */
	select(current?: string, ctx?: ClaudeLoginContext): ClaudeLoginChoice {
		const accounts = this.accounts();
		const id = this.selectId(current, accounts, ctx);
		// A chat the reservations leave no login never falls back to `default` or any other login.
		if (id === NO_LOGIN_ID) throw new LoginReservationRefused(this.reservationRefusal(ctx) ?? reservationText(undefined, "noLogin"));
		return this.choice(id, accounts) ?? this.choice(DEFAULT_LOGIN_ID, accounts)!;
	}
	/**
	 * The id `select` would run on, without touching the login's directory: what a display asks.
	 * `ctx` (a Sova chat's, §app.claude-logins/project-login): its preferred login comes first and
	 * logins saved for other work last; `current` still wins while usable.
	 */
	selectId(current?: string, accounts = this.accounts(), ctx?: ClaudeLoginContext): string {
		const state = readAccountsState(this.agentDir);
		const rules = this.rules(ctx);
		const order = this.walk(accounts, ctx, rules);
		if (current && order.includes(current) && this.usable(current, accounts, state)) return current;
		const first = order.find((id) => this.usable(id, accounts, state));
		if (first) return first;
		// None is usable: one that will say why, never one on its way out (its copy may be live elsewhere already).
		const here = order.filter((id) => !this.leaving(id));
		return current && here.includes(current) ? current : here[0] ?? (boundBy(rules, ctx) ? NO_LOGIN_ID : DEFAULT_LOGIN_ID);
	}
	/** The reservations as they apply to a selection with `ctx`: the file's state, or the context's seed while it can't be read. */
	rules(ctx?: ClaudeLoginContext): ReservationRules {
		if (!ctx?.serverDir) return this.rulesOf(this.agentDir, ctx);
		const server = this.rulesOf(ctx.serverDir, ctx);
		if (server.kind === "on" && server.binding) return { ...server, worktree: true };
		if (server.kind === "closed") return server; // as every chat of that server's
		return this.rulesOf(this.agentDir, { starter: ctx.starter });
	}
	private rulesOf(agentDir: string, { starter, starterUnreadable, reservations: seed }: ClaudeLoginContext = {}): ReservationRules {
		let state = readReservations(agentDir);
		if (state.kind === "closed" && seed) state = { kind: "ok", record: seed, stale: true };
		if (state.kind === "absent") return { kind: "off" };
		if (state.kind === "closed" || starterUnreadable) return { kind: "closed" };
		return { kind: "on", record: state.record, binding: state.record.on ? bindingOf(state.record, starter) : undefined };
	}
	/** Whether a chat with `ctx` runs only on logins reserved for it (or on none): it never borrows, never takes `default`. */
	bound(ctx?: ClaudeLoginContext, rules = this.rules(ctx)): boolean { return boundBy(rules, ctx); }
	/**
	 * The order a spawn with `ctx` walks: orderWithContext, then the reservations: a group's chat keeps only its
	 * group's logins (never `default`), a linked computer in no group none, every other spawn (and, switched off, every
	 * spawn) drops every reserved one. While the record can't be read with no good copy, only `default` (never
	 * reservable); a started chat none. No record: exactly orderWithContext.
	 */
	walk(accounts = this.accounts(), ctx?: ClaudeLoginContext, rules = this.rules(ctx)): string[] {
		const order = orderWithContext(this.order(accounts), ctx);
		if (rules.kind === "off") return order;
		if (rules.kind === "closed") return boundBy(rules, ctx) ? [] : order.filter((id) => id === DEFAULT_LOGIN_ID);
		const reserved = claudeReserved(rules.record);
		const b = rules.binding;
		if (!b) return order.filter((id) => !reserved[id]);
		if (rules.worktree) return [];
		return b.group ? order.filter((id) => reserved[id] === b.group) : [];
	}
	/**
	 * Why a chat with `ctx` can't run now, or undefined: the record can't be read (any chat), or a bound chat has
	 * none of its logins usable: none reserved for it here, all limited (until the first reset), all off, else
	 * needing sign-in. Off, or a chat no group binds: undefined. A bound helper on its worktree's own settings: that.
	 */
	reservationRefusal(ctx?: ClaudeLoginContext): string | undefined {
		const rules = this.rules(ctx);
		if (rules.kind === "off") return undefined;
		if (rules.kind === "closed") return UNREADABLE_TEXT;
		if (!rules.binding) return undefined;
		if (rules.worktree) return worktreeHelperText(rules.record, rules.binding.label);
		const accounts = this.accounts();
		const state = readAccountsState(this.agentDir);
		const mine = this.walk(accounts, ctx, rules);
		if (mine.some((id) => this.usable(id, accounts, state))) return undefined;
		if (!mine.length) return reservationText(rules.record, "noLogin");
		const on = mine.filter((id) => loginEnabled(accounts, this.device, id));
		if (!on.length) return reservationText(rules.record, "off");
		const ready = on.map((id) => this.readinessOf(id, state));
		const until = ready.flatMap((r) => (r.state === "limited" ? [r.until] : []));
		if (until.length) return reservationText(rules.record, "limited", { time: clock(Math.min(...until), this.now()) });
		const auth = on.find((_, i) => ready[i]!.state === "auth") ?? on[0]!;
		return reservationText(rules.record, "signIn", { name: this.noticeName(auth, accounts) ?? auth });
	}
	/**
	 * Whether a chat with `ctx` may be moved to login `id` as far as reservations go: undefined when it may, else
	 * the refusal (a login reserved for another group, or, in a bound chat, anything not reserved for it).
	 */
	reservationBlock(id: string, ctx?: ClaudeLoginContext, rules = this.rules(ctx)): string | undefined {
		if (rules.kind === "off") return undefined;
		if (rules.kind === "closed") return UNREADABLE_TEXT;
		if (rules.worktree) return worktreeHelperText(rules.record, rules.binding?.label);
		const group = claudeReserved(rules.record)[id];
		const b = rules.binding;
		if (b) {
			if (b.group && group === b.group) return undefined;
			if (group) return reservedText(groupLabel(rules.record, group));
			return b.group ? onlyReservedText(b.label ?? b.group) : reservationText(rules.record, "noLogin");
		}
		return group ? reservedText(groupLabel(rules.record, group)) : undefined;
	}
	/** The Claude logins reserved here (id → group), switched on or off; null while the record can't be read. */
	reservedNow(): Record<string, string> | null {
		const rules = this.rules();
		return rules.kind === "off" ? {} : rules.kind === "closed" ? null : claudeReserved(rules.record);
	}
	/**
	 * Record `failure` for `from` (for a limit, also for every login here of the same account),
	 * then the next usable login in order, skipping — for a limit — every login of that account.
	 * Undefined when none is left.
	 */
	failover(from: ClaudeLoginChoice, failure: ClaudeAccountFailure, ctx?: ClaudeLoginContext): ClaudeLoginChoice | undefined {
		this.recordFailure(from, failure);
		const next = this.nextAfter(from, failure, true, ctx);
		return next ? this.choice(next) : undefined;
	}
	/** The next usable login after `from` in this device's order as `ctx` walks it (`default` only when `withDefault`). */
	private nextAfter(from: ClaudeLoginChoice, failure: ClaudeAccountFailure, withDefault: boolean, ctx?: ClaudeLoginContext): string | undefined {
		const accounts = this.accounts();
		const state = readAccountsState(this.agentDir);
		const account = from.accountUuid;
		return this.walk(accounts, ctx).find((id) => {
			if (id === from.id || !this.usable(id, accounts, state)) return false;
			if (!withDefault && id === DEFAULT_LOGIN_ID) return false;
			if (failure.kind === "limit" && account && this.identityOf(id, accounts)?.accountUuid === account) return false;
			return true;
		});
	}
	/** The first usable added login held here, not excluded; undefined when there is none. */
	private firstHeld(excludeAccounts: readonly string[] = [], excludeLogins: readonly string[] = []): string | undefined {
		const accounts = this.accounts();
		const state = readAccountsState(this.agentDir);
		const reserved = this.reservedNow();
		if (!reserved) return undefined;
		return this.order(accounts).find((id) => id !== DEFAULT_LOGIN_ID && !excludeLogins.includes(id) && !reserved[id]
			&& this.usable(id, accounts, state)
			&& !(excludeAccounts.length && excludeAccounts.includes(this.identityOf(id, accounts)?.accountUuid ?? "\u0000")));
	}
	/**
	 * `select`, but a spawn that would fall back to `default` (no usable added login held here)
	 * first asks this host's pool agent to borrow one and waits for it (only while the pool is on
	 * and the agent runs). What chat children and workers start on.
	 */
	async acquire(current?: string, ctx?: ClaudeLoginContext): Promise<ClaudeLoginChoice> {
		// A bound chat never borrows: only its group's logins, held here.
		if (this.bound(ctx)) return this.select(current, ctx);
		let accounts = this.accounts();
		if (current && current !== DEFAULT_LOGIN_ID && this.usable(current, accounts, readAccountsState(this.agentDir)) && this.order(accounts).includes(current)) return this.select(current, ctx);
		// A project's login free at the keeper is borrowed by name first, as a composer pick is.
		const prefer = ctx?.prefer?.login;
		if (prefer && prefer !== DEFAULT_LOGIN_ID) {
			let free = false;
			try { free = this.absence(prefer)?.free === true; } catch { free = false; }
			if (free) { await this.take(prefer); accounts = this.accounts(); }
		}
		const saved = (ctx?.saved ?? []).filter((x) => x !== prefer);
		const id = this.selectId(current, accounts, ctx);
		if (id !== DEFAULT_LOGIN_ID && !saved.includes(id) && this.usable(id, accounts, readAccountsState(this.agentDir))) return this.select(current, ctx);
		if (this.firstHeld([], saved) === undefined && this.pool && poolAgentAlive(this.agentDir, this.now())) await this.borrow(saved.length ? { excludeLogins: saved } : {});
		return this.select(current, ctx);
	}
	/**
	 * A failure on `from` while the pool is on: `from` goes back (it leaves this device, with its
	 * standing), and the turn moves to the next usable login held here, else to one borrowed now
	 * (not of the same account on a limit), else to `default`. With the pool off: `failover`.
	 */
	async failoverAsync(from: ClaudeLoginChoice, failure: ClaudeAccountFailure, ctx?: ClaudeLoginContext): Promise<ClaudeLoginChoice | undefined> {
		if (!this.pool || this.bound(ctx)) return this.failover(from, failure, ctx);
		this.recordFailure(from, failure);
		if (from.id !== DEFAULT_LOGIN_ID && isLoginId(from.id)) {
			try { markLeaving(this.agentDir, from.id, failure.kind, this.now()); } catch { /* the agent sees the standing */ }
		}
		const excludeAccounts = failure.kind === "limit" && from.accountUuid ? [from.accountUuid] : [];
		const saved = (ctx?.saved ?? []).filter((x) => x !== ctx?.prefer?.login);
		let next = this.nextAfter(from, failure, false, ctx);
		if ((!next || saved.includes(next)) && poolAgentAlive(this.agentDir, this.now())) {
			await this.borrow({ excludeAccounts, excludeLogins: [from.id, ...saved] });
			next = this.nextAfter(from, failure, false, ctx);
		}
		next ??= this.nextAfter(from, failure, true, ctx);
		return next ? this.choice(next) : undefined;
	}
	/**
	 * Whether the user may move a chat to `id` now (§app.claude-logins/switch-login): held here (the
	 * device's own login included), enabled, ready, signed in and not leaving. Else why not.
	 */
	pickable(id: string, ctx?: ClaudeLoginContext): { choice: ClaudeLoginChoice } | { refused: string } {
		const blocked = this.reservationBlock(id, ctx);
		if (blocked) return { refused: blocked };
		const accounts = this.accounts();
		const pool = this.pool;
		if (id !== DEFAULT_LOGIN_ID && !accounts.logins.some((l) => l.id === id && heldHere(l.device, this.device, pool)))
			return { refused: accounts.logins.some((l) => l.id === id) || pool ? "That Claude login isn't on this device." : "This device has no such Claude login." };
		if (!loginEnabled(accounts, this.device, id)) return { refused: "That Claude login is off in Settings → Accounts." };
		const ready = this.readinessOf(id);
		if (ready.state === "limited") return { refused: `That Claude login is limited until ${clock(ready.until, this.now())}.` };
		if (ready.state === "auth") return { refused: "That Claude login needs to be signed in again." };
		if (id !== DEFAULT_LOGIN_ID && credentialsMtime(this.dirOf(id)) === undefined) return { refused: "That Claude login isn't signed in." };
		if (this.leaving(id)) return { refused: "That Claude login is leaving this device." };
		const choice = this.choice(id, accounts);
		return choice ? { choice } : { refused: "That Claude login isn't on this device." };
	}
	/**
	 * Why a session's login `id` can't run here now, or undefined while it can: what a `moved` note
	 * names (`cause` follows the login's name: "left this device", "is limited until 15:00"…), and
	 * whether the keeper has it free to take back (the pool is on, nobody holds it, and it is ready).
	 */
	absence(id: string): { label: string; cause: string; code: LoginGoneCause; until?: number; free: boolean } | undefined {
		const accounts = this.accounts();
		const record = accounts.logins.find((l) => l.id === id);
		const label = record?.label ?? this.identityOf(id, accounts)?.email ?? (id === DEFAULT_LOGIN_ID ? "default" : id);
		const gone = (code: LoginGoneCause, free = false, until?: number) =>
			({ label, cause: causeText(code, until, this.now()), code, ...(until !== undefined ? { until } : {}), free });
		if (id !== DEFAULT_LOGIN_ID) {
			if (!record) return gone("removed");
			const pool = this.pool;
			if (!heldHere(record.device, this.device, pool)) {
				if (record.device !== null) return gone("left");
				return gone("keeper", pool && record.enabled && this.readinessOf(id).state === "ready");
			}
			const leaving = readLeaving(this.agentDir, id);
			if (leaving && leaving.reason !== "limit" && leaving.reason !== "auth") return gone(LEAVING_CAUSES[leaving.reason]);
		}
		if (!loginEnabled(accounts, this.device, id)) return gone("off");
		const ready = this.readinessOf(id);
		if (ready.state === "limited") return gone("limited", false, ready.until);
		if (ready.state === "auth") return gone("auth");
		if (this.leaving(id)) return gone("left");
		return undefined;
	}
	/**
	 * What this device's notices call login `id` (§app.claude-logins/login-ids): its label, else its
	 * email, else its id, from the registry (the pool's logins included); undefined for a login this
	 * device doesn't know. `default` is always known.
	 */
	noticeName(id: string, accounts = this.accounts()): string | undefined {
		const record = accounts.logins.find((l) => l.id === id);
		if (!record && id !== DEFAULT_LOGIN_ID) return undefined;
		return record?.label ?? this.identityOf(id, accounts)?.email ?? id;
	}
	/** Chat `session` picked login `id` by hand: the pool never returns it for idleness while that stands. */
	markPick(id: string, session: string): void {
		if (id === DEFAULT_LOGIN_ID || !isLoginId(id)) return;
		try { writeLoginPick(this.agentDir, id, session, this.now()); } catch { /* the pick still moves the chat */ }
	}
	/** Chat `session` is no longer on login `id` (another pick, a failover, a move). */
	clearPick(id: string, session: string): void {
		if (id === DEFAULT_LOGIN_ID || !isLoginId(id)) return;
		clearLoginPick(this.agentDir, id, session);
	}
	/**
	 * Borrow `id` by name from the keeper (a pick in the composer): only while the pool is on and
	 * this host's pool agent runs, and only when it isn't held here already. Resolves when it is
	 * held here or the wait ends; the caller checks `pickable` after.
	 */
	async take(id: string): Promise<void> {
		if (!isLoginId(id) || !this.pool || !poolAgentAlive(this.agentDir, this.now())) return;
		// A reserved login is never borrowed; while the record can't be read, nothing is.
		const reserved = this.reservedNow();
		if (!reserved || reserved[id]) return;
		const accounts = this.accounts();
		if (accounts.logins.some((l) => l.id === id && heldHere(l.device, this.device, true))) return;
		await this.borrow({ only: id });
	}
	/** Write a borrow request and wait until a usable login is held here, the agent answered, or the wait ends. */
	private async borrow(want: { excludeAccounts?: string[]; excludeLogins?: string[]; only?: string }): Promise<void> {
		const dir = wantsDir(this.agentDir);
		const file = path.join(dir, `${process.pid}-${randomBytes(4).toString("hex")}.json`);
		try {
			fs.mkdirSync(dir, { recursive: true });
			writeJsonAtomic(file, { v: 1, at: this.now(), pid: process.pid, ...want } satisfies LoginWant, 0o600);
		} catch { return; }
		const until = Date.now() + this.wantWaitMs;
		const held = want.only
			? () => this.accounts().logins.some((l) => l.id === want.only && heldHere(l.device, this.device, true))
			: () => this.firstHeld(want.excludeAccounts, want.excludeLogins) !== undefined;
		try {
			while (Date.now() < until) {
				if (held()) return;
				if (!fs.existsSync(file)) return; // the agent answered: borrowed (seen above next time) or none to lend
				await sleep(this.wantPollMs);
			}
		} finally {
			try { fs.rmSync(file, { force: true }); } catch { /* gone */ }
		}
	}
	recordFailure(from: ClaudeLoginChoice, failure: ClaudeAccountFailure): void {
		const now = this.now();
		try {
			const accounts = this.accounts();
			updateAccountsState(this.agentDir, (state) => {
				if (failure.kind === "auth") {
					const mtime = credentialsMtime(this.dirOf(from.id));
					state.logins[from.id] = { kind: "auth", at: now, ...(failure.message ? { message: failure.message.slice(0, MAX_TEXT) } : {}), ...(mtime !== undefined ? { credentialsMtime: mtime } : {}) };
					return;
				}
				const until = failure.resetsAt && failure.resetsAt > now ? failure.resetsAt : now + DEFAULT_LIMIT_COOLDOWN_MS;
				const standing: ClaudeLoginStanding = { kind: "limit", at: now, until, ...(failure.window ? { window: failure.window } : {}), ...(failure.message ? { message: failure.message.slice(0, MAX_TEXT) } : {}) };
				state.logins[from.id] = standing;
				if (!from.accountUuid) return;
				for (const id of this.order(accounts)) {
					if (id !== from.id && this.identityOf(id, accounts)?.accountUuid === from.accountUuid) state.logins[id] = { ...standing, via: from.id };
				}
			});
		} catch { /* a state file we cannot write: failover still skips `from` this time */ }
	}
	/** The development switch: the failure this login is forced to report, when enabled. */
	forcedFailure(id: string): ClaudeAccountFailure | undefined {
		if (this.env[ACCOUNTS_DEV_ENV] !== "1") return undefined;
		try {
			const dev = JSON.parse(fs.readFileSync(accountsDevPath(this.agentDir), "utf8"));
			if (Array.isArray(dev?.forceLimit) && dev.forceLimit.includes(id)) return { kind: "limit", resetsAt: this.now() + DEV_LIMIT_RESET_MS, window: "five_hour", message: "forced by claude-accounts-dev.json" };
			if (Array.isArray(dev?.forceAuth) && dev.forceAuth.includes(id)) return { kind: "auth", message: "forced by claude-accounts-dev.json" };
		} catch { /* no switch */ }
		return undefined;
	}
}

/** The process-wide resolver for the real agent dir; spawns that are not tests use this. */
export function hostLogins(): ClaudeLogins { return new ClaudeLogins(); }

/** The `claude-login` session entry: the login a session runs on, and the switch that put it there. */
export const CLAUDE_LOGIN_ENTRY = "claude-login";
export interface ClaudeLoginEntry {
	v: 1;
	login: string;
	/** Older chats only (§app.claude-logins/login-ids): the login's name as the writing device called it. */
	label?: string;
	/** Present on a switch (a failover, or the user's pick): the login it left. */
	from?: string;
	/** Older chats only, like `label`. */
	fromLabel?: string;
	/** `manual`: the user picked it in the composer. `moved`: its login stopped being usable here (it left, was removed…). */
	reason?: "limit" | "auth" | "manual" | "moved";
	/** A limit's reset (`limit`), or until when `from` is limited (`moved`, cause `limited`). */
	resetsAt?: number;
	/** `limit`: the limit's window (`five_hour`, …), when the stream said. */
	window?: string;
	/** `moved`: why `from` couldn't run (LoginGoneCause). */
	cause?: LoginGoneCause;
	/** `moved` off the project's or organization's login (`from`): whose it is. */
	project?: { source: "project" | "org"; name?: string };
	/** The registry id of the device that wrote it (thisDeviceId; never a name or email). A chat whose newest entry
	    another device wrote (it moved here) says its login "is not usable on this device", not that it left. */
	device?: string;
	/** Older chats only: the notice, as the chat shows it. Newer entries are worded where shown (loginNoteText). */
	text?: string;
}
/**
 * The entry for a session now on `to`, after `change` if it switched. A new chat's entry names
 * logins by id only (§app.claude-logins/login-ids); `labels`: the session is from before login ids
 * (legacyLoginEntries), so its entries keep today's labels and text.
 */
export function loginEntryFor(to: ClaudeLoginChoice, change?: ClaudeLoginSwitch, opts: { labels?: boolean; device?: string } = {}): ClaudeLoginEntry {
	if (opts.labels) return {
		v: 1, login: to.id, label: to.label,
		...(change ? {
			from: change.from.id, fromLabel: change.from.label, reason: change.failure?.kind ?? change.reason ?? "manual",
			...(change.failure?.resetsAt ? { resetsAt: change.failure.resetsAt } : {}),
			text: change.text,
		} : {}),
	};
	const device = opts.device ? { device: opts.device } : {};
	if (!change) return { v: 1, login: to.id, ...device };
	const resetsAt = change.failure ? change.failure.resetsAt : change.cause === "limited" ? change.until : undefined;
	return {
		v: 1, login: to.id, from: change.from.id, reason: change.failure?.kind ?? change.reason ?? "manual",
		...(resetsAt ? { resetsAt } : {}),
		...(change.failure?.window ? { window: change.failure.window } : {}),
		...(change.reason === "moved" ? { cause: change.cause ?? "unusable" } : {}),
		...(change.reason === "moved" && change.prefer ? { project: { source: change.prefer.source, ...(change.prefer.name ? { name: change.prefer.name } : {}) } } : {}),
		...device,
	};
}
/** The device that wrote the newest `claude-login` entry among `entries` (oldest first), when it says (§app.claude-logins/login-moved). */
export function recordedLoginDevice(entries: readonly unknown[]): string | undefined {
	for (let i = entries.length - 1; i >= 0; i--) {
		const e = entries[i] as { type?: unknown; customType?: unknown; data?: any };
		if (e?.type === "custom" && e.customType === CLAUDE_LOGIN_ENTRY && typeof e.data?.login === "string")
			return typeof e.data.device === "string" && e.data.device ? e.data.device : undefined;
	}
	return undefined;
}
/**
 * Whether a session is from before login ids (§app.claude-logins/login-ids): this session itself
 * wrote a `claude-login` entry with a label, i.e. one stamped no earlier than its own header
 * (`startedAt`, the header's timestamp). A fork or copy of an older chat carries the source's
 * entries with their own, earlier times, so it is a new chat and writes ids only. Without a start
 * time, any labelled entry counts. Such a session keeps writing labelled entries.
 */
export function legacyLoginEntries(entries: readonly unknown[], startedAt?: string): boolean {
	const start = startedAt ? Date.parse(startedAt) : Number.NaN;
	for (const raw of entries) {
		const e = raw as { type?: unknown; customType?: unknown; data?: any; timestamp?: unknown };
		if (e?.type !== "custom" || e.customType !== CLAUDE_LOGIN_ENTRY || typeof e.data?.label !== "string") continue;
		if (Number.isNaN(start)) return true;
		const at = typeof e.timestamp === "string" ? Date.parse(e.timestamp) : Number.NaN;
		if (!Number.isNaN(at) && at >= start) return true;
	}
	return false;
}
/** The newest `claude-login` entry's login among `entries` (a session branch, oldest first). */
export function recordedLogin(entries: readonly unknown[]): string | undefined {
	for (let i = entries.length - 1; i >= 0; i--) {
		const e = entries[i] as { type?: unknown; customType?: unknown; data?: any };
		if (e?.type === "custom" && e.customType === CLAUDE_LOGIN_ENTRY && typeof e.data?.login === "string") return e.data.login;
	}
	return undefined;
}
