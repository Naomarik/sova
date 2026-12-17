/**
 * Claude logins as macOS keeps them (§app.claude-logins/macos-keychain): a generic password in the
 * login keychain (account the user's name) holding the JSON a `.credentials.json` would, with no
 * file in the login's directory. The service is `Claude Code-credentials` for Claude Code run
 * without CLAUDE_CONFIG_DIR, else `Claude Code-credentials-<first 8 hex of sha256(that exact
 * CLAUDE_CONFIG_DIR)>` (read from Claude Code 2.1.289, and confirmed against it). Callers pass the
 * CLAUDE_CONFIG_DIR a login runs with (accounts.ts claudeConfigDirEnv), and read here only when the
 * login's file is missing.
 *
 * Never written: Claude Code renews a token by rewriting the item, so every token read runs again
 * rather than keeping it. The item's text lives in memory for one read and is never logged, cached
 * or written; a failure of any kind is quiet (undefined, or a reason code that carries no text).
 * Whether an item exists (and since when) is read from its attributes alone, never the secret. The
 * one change Sova makes is deleting a login's item once the login has moved to another device
 * (Sova's pool, after the receiver stored its copy). No platform but darwin ever runs `security`.
 *
 * Node builtins only (and Bun's own `bun:ffi` when running on Bun), and nothing from ./accounts.ts
 * (which imports this).
 */
import { createHash } from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import * as os from "node:os";

export const KEYCHAIN_SERVICE = "Claude Code-credentials";
/** A read that takes longer is given up (a prompt, a hung keychain). */
export const KEYCHAIN_TIMEOUT_MS = 5_000;
/** How long an item's modification time (or its absence) is kept: a number, never the item. */
export const KEYCHAIN_MTIME_TTL_MS = 2_000;
const SECURITY = "/usr/bin/security";
const MAX_ITEM_BYTES = 64 * 1024;

type ExecOptions = { timeout: number; maxBuffer: number };
/**
 * Runs `file args` and resolves its stdout; rejects on any failure, with a KeychainExecError when
 * its exit status (or a timeout) is known. Tests pass a fake.
 */
export type KeychainExec = (file: string, args: string[], options: ExecOptions) => Promise<string>;
/** A failed `security` run: its exit status and whether it timed out, never its output. */
export class KeychainExecError extends Error {
	readonly exitCode: number | undefined;
	readonly timedOut: boolean;
	// Ordinary fields, no parameter properties: plain Node loads this file too, stripping types only.
	constructor(exitCode?: number, timedOut = false) {
		super("keychain read failed");
		this.exitCode = exitCode;
		this.timedOut = timedOut;
		this.name = "KeychainExecError";
	}
}
/** `security`'s exit status for errSecInteractionNotAllowed (-25308): the keychain is locked. */
export const SECURITY_EXIT_LOCKED = 36;
/** `security`'s exit status for errSecItemNotFound (-25300). */
export const SECURITY_EXIT_NOT_FOUND = 44;
/** The same, synchronously: returns stdout, throws on any failure. */
export type KeychainExecSync = (file: string, args: string[], options: ExecOptions) => string;

export interface KeychainOptions {
	platform?: NodeJS.Platform;
	env?: NodeJS.ProcessEnv;
	/** os.homedir(). */
	home?: string;
	/** The user's own home (os.userInfo()): a different HOME (a test's throwaway one) never reads the keychain. */
	userHome?: string;
	exec?: KeychainExec;
	execSync?: KeychainExecSync;
}

// The error (which carries stdout) is dropped, so the item never reaches a message.
const execSecurity: KeychainExec = (file, args, options) =>
	new Promise((resolve, reject) => {
		execFile(file, args, { ...options, encoding: "utf8", windowsHide: true }, (err, stdout) =>
			err ? reject(new KeychainExecError(typeof err.code === "number" ? err.code : undefined, err.killed === true)) : resolve(stdout));
	});
const execSecuritySync: KeychainExecSync = (file, args, options) => {
	try {
		return execFileSync(file, args, { ...options, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
	} catch (err) {
		const e = err as { status?: unknown; code?: unknown; signal?: unknown };
		throw new KeychainExecError(typeof e.status === "number" ? e.status : undefined, e.code === "ETIMEDOUT" || (e.status === null && !!e.signal));
	}
};

/** The part of `bun:ffi` used here (no Bun types in this repository). */
interface BunFfi {
	dlopen<K extends string>(path: string, symbols: Record<K, { args: unknown[]; returns: unknown }>): { symbols: Record<K, (...a: unknown[]) => number> };
	FFIType: Record<"ptr" | "u32" | "u64" | "i32", unknown>;
	ptr(view: ArrayBufferView): number;
}
/** darwin's `struct passwd` (pwd.h, LP64): pw_dir is its 7th 8-byte word, pw_uid the low half of its 3rd. */
const PW_WORDS = 9;
const PW_DIR_WORD = 6;
const PW_UID_WORD = 2;

/**
 * The user's own home from macOS's user database (`getpwuid_r(getuid())` in libSystem, through
 * `bun:ffi`), never from HOME and without running a program; undefined on failure. Bun only: Bun's
 * os.userInfo().homedir is HOME itself, so a test's throwaway HOME would pass for the user's own.
 */
function darwinPasswdHome(): string | undefined {
	try {
		// A variable, so Node's loader never resolves it.
		const name = "bun:ffi";
		const { dlopen, FFIType, ptr } = createRequire(import.meta.url)(name) as BunFfi;
		const { symbols: s } = dlopen("/usr/lib/libSystem.B.dylib", {
			getuid: { args: [], returns: FFIType.u32 },
			getpwuid_r: { args: [FFIType.u32, FFIType.ptr, FFIType.ptr, FFIType.u64, FFIType.ptr], returns: FFIType.i32 },
		});
		const pw = new BigUint64Array(PW_WORDS);
		const buf = new Uint8Array(16 * 1024);
		const found = new BigUint64Array(1);
		const uid = s.getuid();
		if (s.getpwuid_r(uid, ptr(pw), ptr(buf), buf.byteLength, ptr(found)) !== 0 || found[0] === 0n) return undefined;
		if (Number(pw[PW_UID_WORD]! & 0xffffffffn) !== uid) return undefined;
		// pw_dir points into buf: read it there, never through a raw pointer.
		const at = Number(pw[PW_DIR_WORD]!) - ptr(buf);
		if (!(at >= 0 && at < buf.byteLength)) return undefined;
		const end = buf.indexOf(0, at);
		const dir = new TextDecoder().decode(buf.subarray(at, end < 0 ? buf.byteLength : end));
		return dir.startsWith("/") ? dir : undefined;
	} catch {
		return undefined;
	}
}

let ownHome: { home: string | undefined } | undefined;
/**
 * The user's own home as the system records it, learned once: Node's os.userInfo() reads the user
 * database; on Bun (whose os.userInfo() answers HOME) macOS's is read directly. Undefined when
 * unknown, which keeps the keychain unasked.
 */
export function keychainUserHome(): string | undefined {
	if (ownHome) return ownHome.home;
	let home: string | undefined;
	if (process.versions.bun) home = process.platform === "darwin" ? darwinPasswdHome() : undefined;
	else try { home = os.userInfo().homedir; } catch { home = undefined; }
	ownHome = { home };
	return home;
}

/** The account Claude Code files an item under: $USER, else the login name; "claude-code-user" for anything unusual. */
export function keychainAccount(env: NodeJS.ProcessEnv = process.env): string {
	let name: string | undefined;
	try { name = env.USER || os.userInfo().username; } catch { name = undefined; }
	return name && /^[a-zA-Z0-9._-]+$/.test(name) ? name : "claude-code-user";
}

/** The item's service for a login Claude Code runs with CLAUDE_CONFIG_DIR `configDir` (undefined: unset). */
export function keychainService(configDir: string | undefined): string {
	return configDir === undefined ? KEYCHAIN_SERVICE : `${KEYCHAIN_SERVICE}-${createHash("sha256").update(configDir.normalize("NFC")).digest("hex").slice(0, 8)}`;
}

/**
 * Whether the keychain may be asked at all: darwin, HOME the user's own (as the user database
 * records it, never HOME itself), and no CLAUDE_SECURESTORAGE_CONFIG_DIR (which renames every item).
 * Runs no program.
 */
export function keychainApplies(o: KeychainOptions = {}): boolean {
	if ((o.platform ?? process.platform) !== "darwin") return false;
	const env = o.env ?? process.env;
	if (env.CLAUDE_SECURESTORAGE_CONFIG_DIR !== undefined) return false;
	return (o.home ?? os.homedir()) === (o.userHome ?? keychainUserHome());
}

/** A login's credentials JSON from its item, parsed, or undefined (not applicable, or any failure). Read afresh on every call. */
export async function readKeychainCredentials(configDir: string | undefined, o: KeychainOptions = {}): Promise<unknown> {
	if (!keychainApplies(o)) return undefined;
	try {
		const out = await (o.exec ?? execSecurity)(SECURITY, ["find-generic-password", "-s", keychainService(configDir), "-a", keychainAccount(o.env), "-w"], { timeout: KEYCHAIN_TIMEOUT_MS, maxBuffer: MAX_ITEM_BYTES });
		return JSON.parse(out);
	} catch {
		return undefined;
	}
}

/** Why a login's item could not be read for a move: no text ever. */
export type KeychainReadFailure = "locked" | "timeout" | "unreadable";

/**
 * A login's item text exactly as Claude Code stored it (the newline `security -w` adds removed), for
 * the login to leave this Mac as its credentials file: never reshaped, never kept. Only a JSON object
 * passes. `failed` names why not: the keychain is locked, `security` timed out (it asked for
 * permission, or hung), or anything else (no item, not applicable, not JSON).
 */
export async function readKeychainItemText(configDir: string | undefined, o: KeychainOptions = {}): Promise<{ text: string } | { failed: KeychainReadFailure }> {
	if (!keychainApplies(o)) return { failed: "unreadable" };
	let out: string;
	try {
		out = await (o.exec ?? execSecurity)(SECURITY, ["find-generic-password", "-s", keychainService(configDir), "-a", keychainAccount(o.env), "-w"], { timeout: KEYCHAIN_TIMEOUT_MS, maxBuffer: MAX_ITEM_BYTES });
	} catch (err) {
		if (err instanceof KeychainExecError && err.timedOut) return { failed: "timeout" };
		return { failed: err instanceof KeychainExecError && err.exitCode === SECURITY_EXIT_LOCKED ? "locked" : "unreadable" };
	}
	// An item with non-printable bytes comes out hex-encoded: it fails the JSON check below (unreadable).
	const text = out.endsWith("\n") ? out.slice(0, -1) : out;
	try {
		const parsed = JSON.parse(text) as unknown;
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { failed: "unreadable" };
	} catch {
		return { failed: "unreadable" };
	}
	return { text };
}

/**
 * Delete a login's item (`security delete-generic-password`): only once the login has moved to
 * another device and that device stored its copy, so one refresh token never has two live copies.
 * True when it is gone (deleted now, or there was none); false on any other failure. darwin only.
 */
export async function deleteKeychainItem(configDir: string | undefined, o: KeychainOptions = {}): Promise<boolean> {
	if (!keychainApplies(o)) return false;
	const service = keychainService(configDir);
	try {
		await (o.exec ?? execSecurity)(SECURITY, ["delete-generic-password", "-s", service, "-a", keychainAccount(o.env)], { timeout: KEYCHAIN_TIMEOUT_MS, maxBuffer: MAX_ITEM_BYTES });
	} catch (err) {
		if (!(err instanceof KeychainExecError && err.exitCode === SECURITY_EXIT_NOT_FOUND)) return false;
	}
	items.delete(service);
	return true;
}

const MDAT_RE = /"mdat"<timedate>=0x[0-9A-Fa-f]+\s+"(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z/;
/**
 * What the keychain says of a login's item: `present` (with when it was last written, when its
 * attributes say), `absent` (`security` answered "not found", or the keychain may not be asked
 * here), or `unknown` (the query failed any other way: a timeout, a busy system). Never the secret.
 */
export type KeychainItemState = { state: "present"; mtime?: number } | { state: "absent" } | { state: "unknown" };
const items = new Map<string, { at: number; item: KeychainItemState }>();

/**
 * A login's item from its attributes only (`security find-generic-password` without `-w`: no
 * secret, no prompt, works while the keychain is locked). Kept 2 s unless `fresh`.
 */
export function keychainItemState(configDir: string | undefined, o: KeychainOptions & { fresh?: boolean; now?: number } = {}): KeychainItemState {
	if (!keychainApplies(o)) return { state: "absent" };
	const service = keychainService(configDir);
	const now = o.now ?? Date.now();
	const kept = items.get(service);
	if (!o.fresh && kept && now >= kept.at && now - kept.at < KEYCHAIN_MTIME_TTL_MS) return kept.item;
	let item: KeychainItemState;
	try {
		const out = (o.execSync ?? execSecuritySync)(SECURITY, ["find-generic-password", "-s", service, "-a", keychainAccount(o.env)], { timeout: KEYCHAIN_TIMEOUT_MS, maxBuffer: MAX_ITEM_BYTES });
		const m = MDAT_RE.exec(out);
		item = m ? { state: "present", mtime: Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!) } : { state: "present" };
	} catch (err) {
		item = err instanceof KeychainExecError && err.exitCode === SECURITY_EXIT_NOT_FOUND && !err.timedOut ? { state: "absent" } : { state: "unknown" };
	}
	items.set(service, { at: now, item });
	return item;
}

/**
 * When a login's item was last written (ms), from its attributes only; undefined when there is
 * none, it can't be told, or the keychain may not be asked. Kept 2 s unless `fresh`.
 */
export function keychainItemMtime(configDir: string | undefined, o: KeychainOptions & { fresh?: boolean; now?: number } = {}): number | undefined {
	const item = keychainItemState(configDir, o);
	return item.state === "present" ? item.mtime : undefined;
}

/** Tests: forget the kept modification times. */
export function resetKeychainMtimes(): void {
	items.clear();
}
