/**
 * The built-in helper profiles: Claude, OpenAI and DeepSeek, each a whole helper setup named after the
 * account it runs on. Computed here, never stored in `subagent-profiles.json`, so they never sync and an
 * older reader never sees them. Each names fixed models: a newer model never moves them. One route follows
 * the account instead: Claude's Planning runs on Fable only where every Claude login is known to include it
 * (`ConnectedAccounts.claudeFable`), else on Opus. A Claude model the installed Claude Code doesn't have
 * (its table read dropped it) runs as its family's newest one it has (claude-code/catalog.ts shippedClaudeId),
 * read at each call.
 *
 * Which ones a computer has, and which one a chat with no default falls back to, follow the accounts
 * connected here (`readConnectedAccounts`): a Claude sign-in, pi's own OpenAI sign-in, an Ollama Cloud key.
 * The order is Claude, then OpenAI, then DeepSeek; with none connected there is none, and no fallback.
 *
 * A profile of the user's takes a built-in one's place (`shadowOf`): one with the same id (a copy made
 * from it), else one with the same name, else, for Claude, the seeded starter (`my-setup`, which older
 * builds created for everyone), shown as "Claude".
 *
 * Node built-ins, builtins-only siblings (claude-code/accounts.ts, login-reservations.ts), the import-free
 * claude-code/catalog.ts and type-only imports only: the mode
 * engine, the subagents extension and Sova's server all import this file.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { claudeAccountsInForce, deviceEntry, heldHere, includesFable, poolActive, poolAgentAlive, readAccounts, readPlanFile, thisDeviceId, type ClaudeLoginIdentity } from "../claude-code/accounts.ts";
import { claudeReserved, readReservations, reservationsPath } from "../claude-code/login-reservations.ts";
import { shippedClaudeId } from "../claude-code/catalog.ts";
import type { SubagentProfile, TeamsSetting } from "./subagent-profiles.ts";
import type { DelegateProfile, WorkerChoice } from "../mode/delegate.ts";
import type { WorkerTuple } from "./team-defaults.ts";

export const BUILTIN_PROFILE_IDS = ["claude", "openai", "deepseek"] as const;
export type BuiltinProfileId = (typeof BUILTIN_PROFILE_IDS)[number];
export const BUILTIN_PROFILE_NAMES: Record<BuiltinProfileId, string> = { claude: "Claude", openai: "OpenAI", deepseek: "DeepSeek" };
/** The library id older builds seeded for everyone ("My setup"): it takes Claude's place. */
export const SEEDED_STARTER_ID = "my-setup";

export const isBuiltinProfileId = (v: unknown): v is BuiltinProfileId => typeof v === "string" && (BUILTIN_PROFILE_IDS as readonly string[]).includes(v);

const claude = (model: string, effort: string): WorkerChoice => ({ backend: "claude-code", model: shippedClaudeId(model), effort });
const pi = (model: string, effort: string): WorkerChoice => ({ backend: "pi", model, effort });
const route = (primary: WorkerChoice): DelegateProfile => ({ primary, fallback: null });

/** The chat's own model and effort each built-in profile names (its session half's); read through `builtinChatModel`. */
export const BUILTIN_CHAT_MODELS: Record<BuiltinProfileId, { model: string; thinking: string }> = {
	claude: { model: "claude-code-cli/claude-opus-5-6", thinking: "medium" },
	openai: { model: "openai-codex/gpt-6.2-sol", thinking: "medium" },
	deepseek: { model: "ollama-cloud/deepseek-v4.1-flash", thinking: "high" },
};

/** The chat's own model and effort a built-in profile starts a chat on: a Claude model the installed Claude Code can run. */
export function builtinChatModel(id: BuiltinProfileId): { model: string; thinking: string } {
	const m = BUILTIN_CHAT_MODELS[id];
	return { model: shippedClaudeId(m.model), thinking: m.thinking };
}

/**
 * The model a chat is set to from a profile or the saved new-chat default: a built-in profile's own chat model
 * (stored as named, so a later Claude Code update reaches it) runs as the installed Claude Code can run it;
 * any other model as given.
 */
export function shippedChatModel(ref: string): string {
	return Object.values(BUILTIN_CHAT_MODELS).some((m) => m.model === ref) ? shippedClaudeId(ref) : ref;
}

const tuple = (w: WorkerChoice): WorkerTuple => ({ backend: w.backend, model: w.model, effort: w.effort as WorkerTuple["effort"] });
function teams(coordinator: WorkerChoice, monitor: WorkerChoice): TeamsSetting {
	return {
		coordinator: { role: "coordinator", primary: tuple(coordinator), fallback: null, instructions: "" },
		monitor: {
			role: "monitor", primary: tuple(monitor), fallback: null,
			contextPct: 60, everyMinutes: 10, usage: { enabled: true, pausePct: 90, resumeMarginMinutes: 5 }, instructions: "",
		},
		handover: { retireTimeoutMinutes: 10 },
	};
}

/**
 * A built-in profile's helper half, a fresh copy each call. `accounts` is what the connected accounts say
 * (readConnectedAccounts): Claude plans on Fable, with Opus as its fallback, only when they are known to
 * include it. Left out, nothing is known, so Opus.
 */
export function builtinHelpers(id: BuiltinProfileId, accounts?: Pick<ConnectedAccounts, "claudeFable">): SubagentProfile {
	const name = BUILTIN_PROFILE_NAMES[id];
	if (id === "claude")
		return {
			id, name,
			delegate: {
				planning: accounts?.claudeFable
					? { primary: claude("claude-fable-5-2", "high"), fallback: claude("claude-opus-5-6", "high") }
					: route(claude("claude-opus-5-6", "high")),
				investigation: route(claude("claude-opus-5-6", "medium")),
				routine: route(claude("claude-opus-5-6", "medium")),
				complex: route(claude("claude-opus-5-6", "high")),
			},
			teams: teams(claude("claude-opus-5-6", "medium"), claude("claude-haiku-5-5", "medium")),
			members: null,
			specWriter: null,
		};
	if (id === "openai") {
		const sol = (effort: string) => route(pi("openai-codex/gpt-6.2-sol", effort));
		return { id, name, delegate: { planning: sol("xhigh"), investigation: sol("low"), routine: sol("medium"), complex: sol("high") }, teams: null, members: null, specWriter: null };
	}
	const flash = (effort: string) => pi("ollama-cloud/deepseek-v4.1-flash", effort);
	return {
		id, name,
		delegate: { planning: route(flash("max")), investigation: route(flash("low")), routine: route(flash("high")), complex: route(flash("high")) },
		teams: teams(flash("high"), flash("low")),
		members: null,
		specWriter: null,
	};
}

/** The accounts the built-in profiles run on, as connected on this computer. */
export interface ConnectedAccounts {
	claude: boolean;
	openai: boolean;
	ollamaCloud: boolean;
	/** Set only when every Claude login a chat here may run on is known to include Fable in its plan. */
	claudeFable?: true;
}

/** The built-in profiles a computer with these accounts has, in order. With none connected, none. */
export function builtinsFor(c: ConnectedAccounts): BuiltinProfileId[] {
	return BUILTIN_PROFILE_IDS.filter((id) => (id === "claude" ? c.claude : id === "openai" ? c.openai : c.ollamaCloud));
}

/** The built-in profile a chat falls back to while no default is chosen: Claude, then OpenAI, then DeepSeek; null
    with none connected (no helper profile). */
export const builtinDefaultFor = (c: ConnectedAccounts): BuiltinProfileId | null => builtinsFor(c)[0] ?? null;

/**
 * The profile of the user's that takes the built-in `id`'s place, or undefined: one with its id, else
 * one with its name (any case), else, for Claude, the seeded starter.
 */
export function shadowOf<P extends { id: string; name: string }>(id: BuiltinProfileId, profiles: readonly P[]): P | undefined {
	const name = BUILTIN_PROFILE_NAMES[id].toLowerCase();
	return (
		profiles.find((p) => p.id === id) ??
		profiles.find((p) => p.name.toLowerCase() === name) ??
		(id === "claude" ? profiles.find((p) => p.id === SEEDED_STARTER_ID) : undefined)
	);
}

/** The built-in a profile of the user's takes the place of, or undefined. */
export function shadowedBy(p: { id: string; name: string }, profiles: readonly { id: string; name: string }[]): BuiltinProfileId | undefined {
	return BUILTIN_PROFILE_IDS.find((id) => shadowOf(id, profiles) === p);
}

/** A library profile's name as every screen shows it: the seeded starter that takes Claude's place is "Claude". */
export function displayNameOf(p: { id: string; name: string }, profiles: readonly { id: string; name: string }[]): string {
	return p.id === SEEDED_STARTER_ID && shadowOf("claude", profiles) === p ? BUILTIN_PROFILE_NAMES.claude : p.name;
}

// ── Connected accounts ───────────────────────────────────────────────────────

/** Where the accounts are read from; tests pass their own. */
export interface AccountPaths {
	agentDir: string;
	/** This computer's device id when the environment names one (accounts.ts thisDeviceId). */
	device?: string;
	/** pi's auth.json (the OpenAI sign-in and the API keys). */
	piAuth: string;
	/** Claude Code's own directory's credentials file and `.claude.json`. */
	claudeCreds: string;
	claudeJson: string;
	/** Sova's added Claude logins: `claude-accounts.json` and their directories' parent. */
	claudeAccounts: string;
	claudeLoginsDir: string;
}

/** The paths for `agentDir`, Claude Code's directory as Claude Code finds it ($CLAUDE_CONFIG_DIR, else ~/.claude). */
export function accountPaths(agentDir: string, env: NodeJS.ProcessEnv = process.env, home = os.homedir()): AccountPaths {
	const loginsDir = path.join(agentDir, "claude-accounts");
	const raw = env.CLAUDE_CONFIG_DIR?.trim();
	// A Sova-spawned process may inherit an added login's directory: that is not Claude Code's own.
	const own = raw && !path.resolve(raw).startsWith(path.resolve(loginsDir) + path.sep) ? raw : undefined;
	const dir = own ?? path.join(home, ".claude");
	return {
		agentDir,
		...(env.SOVA_DEVICE_ID ? { device: env.SOVA_DEVICE_ID } : {}),
		piAuth: path.join(agentDir, "auth.json"),
		claudeCreds: path.join(dir, ".credentials.json"),
		claudeJson: own ? path.join(own, ".claude.json") : path.join(home, ".claude.json"),
		claudeAccounts: path.join(agentDir, "claude-accounts.json"),
		claudeLoginsDir: loginsDir,
	};
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const hasText = (v: unknown): boolean => typeof v === "string" && v.length > 0;
function readJson(file: string): unknown {
	try {
		return JSON.parse(fs.readFileSync(file, "utf8"));
	} catch {
		return undefined;
	}
}
/**
 * A Claude Code directory is signed in as Settings → Accounts reads it (server/auth-status.ts): a token in its
 * credentials file, which decides whenever it exists (an empty token is signed out). Only on macOS, with no file
 * (the token is in the keychain, which this synchronous reader never opens), an account in its `.claude.json` stands in.
 */
function claudeSignedIn(creds: string, claudeJson: string, platform: NodeJS.Platform): boolean {
	const c = readJson(creds);
	if (isRecord(c) && isRecord(c.claudeAiOauth) && hasText(c.claudeAiOauth.accessToken)) return true;
	if (platform !== "darwin" || fs.existsSync(creds)) return false;
	const j = readJson(claudeJson);
	return isRecord(j) && isRecord(j.oauthAccount);
}

/** Read the accounts now. Only reads, and keeps no secret. */
export function readAccountsAt(p: AccountPaths, platform: NodeJS.Platform = process.platform, claudeLogin: (id: string) => boolean = () => true): ConnectedAccounts {
	const auth = readJson(p.piAuth);
	const entry = (key: string) => (isRecord(auth) && isRecord(auth[key]) ? auth[key] : undefined);
	const openai = hasText(entry("openai-codex")?.access);
	const ollamaCloud = hasText(entry("ollama-cloud")?.key);
	let claude = claudeLogin("default") && claudeSignedIn(p.claudeCreds, p.claudeJson, platform);
	if (!claude) {
		// The registry's own read point (claude-code/accounts.ts): a missing or malformed registry has no added logins.
		const logins = claudeAccountsInForce(p.agentDir)["accounts.claude-logins"].value;
		claude = logins.some((l) => {
			if (!claudeLogin(l.id)) return false;
			const dir = path.join(p.claudeLoginsDir, l.id);
			return claudeSignedIn(path.join(dir, ".credentials.json"), path.join(dir, ".claude.json"), platform);
		});
	}
	return { claude, openai, ollamaCloud, ...(claude && claudeFableKnown(p, platform) ? { claudeFable: true } : {}) };
}

/** An added login's own `.claude.json` and credentials file. */
const loginJson = (p: AccountPaths, id: string): string => path.join(p.claudeLoginsDir, id, ".claude.json");
const loginCreds = (p: AccountPaths, id: string): string => path.join(p.claudeLoginsDir, id, ".credentials.json");

type Plan = ReturnType<typeof readPlanFile>;
const planFiles = new Map<string, { stamp: string; value: Plan }>();
/** readPlanFile, parsed again only when the file changed (Claude Code rewrites it often, and it can be large). */
function planAt(file: string): Plan {
	const now = stamp(file);
	const hit = planFiles.get(file);
	if (hit && hit.stamp === now) return hit.value;
	const value = readPlanFile(file);
	planFiles.set(file, { stamp: now, value });
	return value;
}

/** The pool of linked computers' logins, as Sova's pool agent keeps it (server/claude-pool/doc.ts); no secret in it. */
const poolListFile = (p: AccountPaths): string => path.join(p.agentDir, "sova", "claude-pool.json");

/**
 * The logins linked computers may lend here, by id: those on and not removed, each with the identity the pool
 * knows (null: none). The registry names one only once it was borrowed. Null when that can't be told: the list
 * can't be read, or is out of date, which is when no pool agent runs here to keep it (`poolAgentAlive`, the rule
 * a borrow goes by). The agent writes no list while the pool is empty, so with it running none means none.
 */
function lendable(p: AccountPaths): Map<string, ClaudeLoginIdentity | null> | null {
	if (!poolAgentAlive(p.agentDir)) return null;
	let raw: string;
	try {
		raw = fs.readFileSync(poolListFile(p), "utf8");
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "ENOENT" ? new Map() : null;
	}
	let list: unknown;
	try {
		list = JSON.parse(raw);
	} catch {
		return null;
	}
	if (!isRecord(list) || list.version !== 1 || !isRecord(list.logins)) return null;
	const is = (field: unknown, value: boolean) => isRecord(field) && field.value === value;
	const out = new Map<string, ClaudeLoginIdentity | null>();
	for (const [id, l] of Object.entries(list.logins)) {
		if (isRecord(l) && (is(l.enabled, false) || is(l.removed, true))) continue;
		const identity: Record<string, unknown> = isRecord(l) && isRecord(l.identity) ? l.identity : {};
		const { plan, rateLimitTier } = identity;
		out.set(id, { ...(typeof plan === "string" ? { plan } : {}), ...(typeof rateLimitTier === "string" ? { rateLimitTier } : {}) });
	}
	return out;
}

/**
 * Whether every Claude login a chat here may run on is known to include Fable. The answer is one for every
 * chat here, and helpers are chosen per profile, never per login, so one login that bills Fable as usage
 * credits, or whose plan can't be told, makes it no. A login's own file says its plan now; the registry's
 * copy, taken at sign-in, stands in. What counts:
 * - Claude Code's own login and every added one that is on and signed in here. On macOS an added one with no
 *   credentials file counts too: its token may be in the keychain, which this reader never opens.
 * - With linked computers, every login one of them may lend here (`lendable`); when that can't be told: no.
 * - A login reserved for a group counts while a chat here can use it (login-reservations.ts), though other
 *   chats can't. While reservations are off, or its group is gone or lists nobody, no chat can: it doesn't.
 *   While the reservations can't be read, it counts.
 * - A login that is off counts only where a chat may be left with it: with no unreserved one on and signed in,
 *   a chat outside the group falls back to one that is off (accounts.ts `selectId`).
 * No login on, or a registry that can't be read: no.
 */
function claudeFableKnown(p: AccountPaths, platform: NodeJS.Platform): boolean {
	const registry = readAccounts(p.agentDir);
	if (registry.state === "malformed") return false;
	const device = thisDeviceId(p.agentDir, { SOVA_DEVICE_ID: p.device });
	const pool = poolActive(p.agentDir);
	const reservations = readReservations(p.agentDir);
	const record = reservations.kind === "ok" ? reservations.record : undefined;
	const unreserved = (id: string) => reservations.kind === "absent" || (!!record && !claudeReserved(record)[id]);
	const usedByNobody = (id: string) => !!record && !unreserved(id) && !(record.on && record.groups.find((g) => g.id === claudeReserved(record)[id])?.callers.length);

	const planOf = (l: { id: string; identity: ClaudeLoginIdentity | null }): Plan => {
		const own = planAt(loginJson(p, l.id));
		return own.identity?.plan ? own : { identity: l.identity };
	};
	const signedIn = (id: string) => claudeSignedIn(loginCreds(p, id), loginJson(p, id), platform);
	const maybeSignedIn = (id: string) => signedIn(id) || (platform === "darwin" && !fs.existsSync(loginCreds(p, id)));

	const held = registry.value.logins.filter((l) => heldHere(l.device, device, pool));
	const on = held.filter((l) => l.enabled && maybeSignedIn(l.id) && !usedByNobody(l.id));
	const own = claudeSignedIn(p.claudeCreds, p.claudeJson, platform);
	const ownOn = own && deviceEntry(registry.value, device)?.defaultEnabled !== false;
	const plans: Plan[] = [...on.map(planOf), ...(ownOn ? [planAt(p.claudeJson)] : [])];
	if (pool) {
		const elsewhere = lendable(p);
		if (!elsewhere) return false;
		for (const l of registry.value.logins) if (l.enabled && !held.includes(l) && !elsewhere.has(l.id)) elsewhere.set(l.id, l.identity);
		for (const l of held) elsewhere.delete(l.id);
		plans.push(...[...elsewhere.values()].map((identity) => ({ identity })));
	}
	if (!plans.length) return false;
	if (!ownOn && !on.some((l) => unreserved(l.id) && signedIn(l.id))) {
		if (own) plans.push(planAt(p.claudeJson));
		plans.push(...held.filter((l) => !l.enabled && maybeSignedIn(l.id) && (!record || unreserved(l.id))).map(planOf));
	}
	return plans.every((plan) => includesFable(plan.identity, plan.seatTier));
}

const stamp = (file: string): string => {
	try {
		const s = fs.statSync(file);
		return `${s.mtimeMs}:${s.size}:${s.ino}`;
	} catch {
		return "-";
	}
};
const memo = new Map<string, { files: string[]; stamps: string; value: ConnectedAccounts }>();
const stampsOf = (files: readonly string[]): string => files.map(stamp).join("|");

/**
 * The accounts connected for `agentDir` now, re-read only when one of the files changed (a stat each per
 * call, never a keychain read): the sign-ins, the registry, the login reservations, the linked computers and
 * the logins they may lend, and each added login's credentials file and `.claude.json` (its plan); or when the
 * pool agent started or stopped, which no file's change says (its heartbeat is read each call).
 */
export function readConnectedAccounts(agentDir: string, env: NodeJS.ProcessEnv = process.env, home = os.homedir()): ConnectedAccounts {
	const p = accountPaths(agentDir, env, home);
	const key = JSON.stringify(p);
	const hit = memo.get(key);
	const now = (files: readonly string[]) => `${stampsOf(files)}|${poolAgentAlive(agentDir)}`;
	if (hit && hit.stamps === now(hit.files)) return hit.value;
	const files = [p.piAuth, p.claudeCreds, p.claudeJson, p.claudeAccounts, reservationsPath(agentDir), path.join(agentDir, "sova", "peers.json"), poolListFile(p), ...readAccounts(agentDir).value.logins.flatMap((l) => [loginCreds(p, l.id), loginJson(p, l.id)])];
	// Stamped before the read, so a file that changes meanwhile is read again at the next call.
	const stamps = now(files);
	const value = readAccountsAt(p);
	memo.set(key, { files, stamps, value });
	return value;
}
