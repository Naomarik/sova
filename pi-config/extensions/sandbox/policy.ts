/**
 * The sandbox policy: load and validate `<agentDir>/sandbox-policy/<platform>/policy.json`, apply a
 * project's tighten-only `<cwd>/.sova/sandbox.json`, canonicalise paths, and answer the in-process
 * file tools' two questions (may this canonical path be read? written?).
 *
 * Node builtins only, no pi imports: unit-testable with node --test and importable by Sova's
 * server later. The caller supplies the agent dir (pi's getAgentDir()), never a hard-coded path.
 *
 * Fail closed: a missing, unreadable or invalid policy file is an error, and the caller turns
 * every tool into a refusal. Unknown keys are errors too, so a typo ("hiden") can never silently
 * drop a protection.
 */
import { lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { isLevel, type SandboxLevel } from "./state.ts";

export const POLICY_DIR_NAME = "sandbox-policy";
export const POLICY_FILE_NAME = "policy.json";
/** The per-project tightening file, relative to the session cwd. */
export const PROJECT_FILE = join(".sova", "sandbox.json");

/** The policy file as written by the user. */
export interface PolicyFile {
	version: 1;
	level: SandboxLevel;
	defaultOn: boolean;
	/** Extra writable roots besides the cwd and the session tmp. Dropped under read-only. */
	writable: string[];
	/** Host paths (caches) the sandbox sees as a private writable copy. Dropped under read-only. */
	shadowed: string[];
	/** Read as empty inside the sandbox; refused by the file tools. */
	hidden: string[];
	/** Read-only overlays inside writable roots. Relative entries are relative to the cwd. */
	readOnlyWithinWritable: string[];
	proxy: { allow: string[] };
	env: { allow: string[] };
	acceptPartial: boolean;
	/**
	 * Optional; absent means "none". "headless-shell" lets Playwright's chrome-headless-shell run
	 * inside every confined macOS profile (two Chromium rules, darwin-seatbelt.ts BROWSER_RULES).
	 */
	browser?: BrowserSetting;
}

/** The `browser` key's values. Anything else fails closed. */
export type BrowserSetting = "none" | "headless-shell";
export const BROWSER_VALUES: readonly BrowserSetting[] = ["none", "headless-shell"];

/** The policy one tool call runs under: every path absolute and canonical. */
export interface ResolvedPolicy {
	level: SandboxLevel;
	defaultOn: boolean;
	/** Canonical session cwd. */
	workspaceRoot: string;
	writable: string[];
	readOnlyWithinWritable: string[];
	hidden: string[];
	proxyAllow: string[];
	envAllow: string[];
	acceptPartial: boolean;
	/** Canonical policy root (`<agentDir>/sandbox-policy`): always read-only, its policy.json files hidden. */
	policyDir: string;
	/** Canonical agent dir: always read-only (sessions, settings and extensions live there). */
	agentDir: string;
	/** Per-session tmp (host path), writable; bash sees it as /tmp. */
	tmpDir: string;
	/** Host paths the sandbox sees as a private writable copy (`path` shows `source`). Empty under read-only.
	    `ifPresent`: private tool state, copied only while the host has it (backend.ts Policy.shadowed). */
	shadowed: { path: string; source: string; ifPresent?: true }[];
	/** Visible notices (ignored project keys and the like), for the UI; never model context. */
	notices: string[];
	/** A worker whose cwd is outside its parent's writable roots: every tool refuses. */
	outsideParent?: boolean;
	/** A write-only worker (`ParentScope.writeOnly`): host network, unscrubbed environment, nothing hidden. */
	writeOnly?: boolean;
	/** The policy's `browser` is "headless-shell" (a worker: its parent's). macOS only; ignored on Linux. */
	browser: boolean;
	/**
	 * The chat's shared folder (shared-folder.ts), canonical: a writable root, its `teams/` read-only
	 * (a member's own note folder excepted). Absent under read-only and where none is known.
	 */
	shared?: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const KEYS = ["version", "level", "defaultOn", "writable", "shadowed", "hidden", "readOnlyWithinWritable", "proxy", "env", "acceptPartial"] as const;
/** Keys a policy file may omit. */
const OPTIONAL_KEYS = ["browser"] as const;
const HOST = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*\*?$/;

export function policyDir(agentDir: string, platform: string = process.platform): string {
	return join(agentDir, POLICY_DIR_NAME, platform);
}

export function policyFilePath(agentDir: string, platform: string = process.platform): string {
	return join(policyDir(agentDir, platform), POLICY_FILE_NAME);
}

function isRecord(v: unknown): v is Record<string, unknown> {
	return v !== null && typeof v === "object" && !Array.isArray(v);
}

function stringList(v: unknown, what: string, check?: (s: string) => boolean): Result<string[]> {
	if (!Array.isArray(v)) return { ok: false, error: `${what} must be an array of strings` };
	const out: string[] = [];
	for (const x of v) {
		if (typeof x !== "string" || !x.trim()) return { ok: false, error: `${what} must hold non-empty strings` };
		if (check && !check(x.trim())) return { ok: false, error: `${what}: invalid entry ${JSON.stringify(x)}` };
		out.push(x.trim());
	}
	return { ok: true, value: out };
}

/** Validate a parsed policy file. Every key but the optional `browser` is required, and no other key is allowed. */
export function validatePolicyFile(raw: unknown): Result<PolicyFile> {
	if (!isRecord(raw)) return { ok: false, error: "policy must be a JSON object" };
	for (const key of Object.keys(raw)) if (![...KEYS, ...OPTIONAL_KEYS].includes(key as never)) return { ok: false, error: `unknown key ${JSON.stringify(key)}` };
	for (const key of KEYS) if (!(key in raw)) return { ok: false, error: `missing key ${JSON.stringify(key)}` };
	if (raw.version !== 1) return { ok: false, error: "version must be 1" };
	if (!isLevel(raw.level)) return { ok: false, error: `level must be "workspace-write" or "read-only"` };
	if (typeof raw.defaultOn !== "boolean") return { ok: false, error: "defaultOn must be a boolean" };
	if (typeof raw.acceptPartial !== "boolean") return { ok: false, error: "acceptPartial must be a boolean" };
	const writable = stringList(raw.writable, "writable");
	if (!writable.ok) return writable;
	const shadowed = stringList(raw.shadowed, "shadowed");
	if (!shadowed.ok) return shadowed;
	// A writable root at or inside a shadowed path is bound from the host over the shadow and would
	// reopen the host cache (deeper wins). Checked again on canonical paths in resolvePolicy.
	for (const w of writable.value) {
		const sh = shadowed.value.find((p) => w === p || w.startsWith(p.endsWith("/") ? p : `${p}/`));
		if (sh) return { ok: false, error: `writable ${JSON.stringify(w)} cannot be at or inside shadowed ${JSON.stringify(sh)}` };
	}
	const hidden = stringList(raw.hidden, "hidden");
	if (!hidden.ok) return hidden;
	const ro = stringList(raw.readOnlyWithinWritable, "readOnlyWithinWritable");
	if (!ro.ok) return ro;
	if (!isRecord(raw.proxy) || Object.keys(raw.proxy).some((k) => k !== "allow")) return { ok: false, error: "proxy must be { allow: [...] }" };
	const allow = stringList(raw.proxy.allow, "proxy.allow", (h) => HOST.test(h.toLowerCase()));
	if (!allow.ok) return allow;
	if (!isRecord(raw.env) || Object.keys(raw.env).some((k) => k !== "allow")) return { ok: false, error: "env must be { allow: [...] }" };
	const envAllow = stringList(raw.env.allow, "env.allow", (n) => ENV_NAME.test(n));
	if (!envAllow.ok) return envAllow;
	if (raw.browser !== undefined && !BROWSER_VALUES.includes(raw.browser as BrowserSetting)) return { ok: false, error: `browser must be "none" or "headless-shell"` };
	return {
		ok: true,
		value: {
			version: 1,
			level: raw.level,
			defaultOn: raw.defaultOn,
			writable: writable.value,
			shadowed: shadowed.value,
			hidden: hidden.value,
			readOnlyWithinWritable: ro.value,
			proxy: { allow: allow.value.map((h) => h.toLowerCase()) },
			env: { allow: envAllow.value },
			acceptPartial: raw.acceptPartial,
			...(raw.browser !== undefined ? { browser: raw.browser as BrowserSetting } : {}),
		},
	};
}

/** True when the policy file turns the headless-shell rules on. Absent means "none". */
export function browserOn(policy: Pick<PolicyFile, "browser">): boolean {
	return policy.browser === "headless-shell";
}

const fileCache = new Map<string, { mtimeMs: number; size: number; result: Result<PolicyFile> }>();

/** Read and validate the policy file, cached on (mtime, size): re-read on every tool call is cheap. */
export function loadPolicyFile(path: string): Result<PolicyFile> {
	let st;
	try {
		st = statSync(path);
	} catch {
		return { ok: false, error: `no policy file at ${path} (run pi-config/install.sh to seed it)` };
	}
	const cached = fileCache.get(path);
	if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) return cached.result;
	let result: Result<PolicyFile>;
	try {
		const parsed = validatePolicyFile(JSON.parse(readFileSync(path, "utf8")));
		result = parsed.ok ? parsed : { ok: false, error: `invalid policy ${path}: ${parsed.error}` };
	} catch (e) {
		result = { ok: false, error: `unreadable policy ${path}: ${(e as Error).message}` };
	}
	fileCache.set(path, { mtimeMs: st.mtimeMs, size: st.size, result });
	return result;
}

/**
 * Apply a project's `.sova/sandbox.json`. It may only tighten: `level: "read-only"` lowers,
 * `hidden` and `readOnlyWithinWritable` add, `writable` and `proxy.allow` intersect, `browser: "none"`
 * turns the browser rules off. Anything else (defaultOn, env, acceptPartial, `browser:
 * "headless-shell"`, unknown keys, a malformed value) is ignored with a notice.
 * The file sits in the writable tree, so it can never be a boundary: tighten-only is what makes
 * reading it safe.
 */
export function applyProjectTightening(base: PolicyFile, raw: unknown): { policy: PolicyFile; ignored: string[] } {
	const policy: PolicyFile = structuredClone(base);
	const ignored: string[] = [];
	if (!isRecord(raw)) return { policy, ignored: ["(not a JSON object)"] };
	for (const [key, value] of Object.entries(raw)) {
		switch (key) {
			case "version":
				break;
			case "browser":
				if (value === "none") policy.browser = "none";
				else if (!(value === "headless-shell" && browserOn(base))) ignored.push("browser");
				break;
			case "level":
				if (value === "read-only") policy.level = "read-only";
				else if (value !== base.level) ignored.push("level");
				break;
			case "hidden":
			case "readOnlyWithinWritable": {
				const list = stringList(value, key);
				if (list.ok) policy[key] = [...policy[key], ...list.value];
				else ignored.push(key);
				break;
			}
			case "writable":
			case "shadowed": {
				const list = stringList(value, key);
				if (!list.ok) ignored.push(key);
				else {
					const keep = new Set(list.value);
					if (list.value.some((w) => !base[key].includes(w))) ignored.push(`${key} (entries not in the global policy)`);
					policy[key] = base[key].filter((w) => keep.has(w));
				}
				break;
			}
			case "proxy": {
				const list = isRecord(value) ? stringList(value.allow, "proxy.allow") : undefined;
				if (!list?.ok || Object.keys(value as object).some((k) => k !== "allow")) ignored.push("proxy");
				else {
					const keep = new Set(list.value.map((h) => h.toLowerCase()));
					if (list.value.some((h) => !base.proxy.allow.includes(h.toLowerCase()))) ignored.push("proxy.allow (hosts not in the global policy)");
					policy.proxy = { allow: base.proxy.allow.filter((h) => keep.has(h)) };
				}
				break;
			}
			default:
				ignored.push(key);
		}
	}
	return { policy, ignored };
}

/** Read `<cwd>/.sova/sandbox.json` if present. Absent: no change. Malformed: no change, one notice. */
export function loadProjectTightening(cwd: string, base: PolicyFile): { policy: PolicyFile; notices: string[] } {
	let text: string;
	try {
		text = readFileSync(join(cwd, PROJECT_FILE), "utf8");
	} catch {
		return { policy: base, notices: [] };
	}
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		return { policy: base, notices: ["Sandbox: `.sova/sandbox.json` is not valid JSON; ignored."] };
	}
	const { policy, ignored } = applyProjectTightening(base, raw);
	return { policy, notices: ignored.map((k) => `Sandbox: \`.sova/sandbox.json\` can only tighten; ignored \`${k}\`.`) };
}

export interface ExpandContext {
	home: string;
	agentDir: string;
	cwd: string;
}

/** `~`, `~/x`, `$AGENT_DIR/x` and cwd-relative paths to absolute ones. */
export function expandPath(p: string, c: ExpandContext): string {
	if (p === "~") return c.home;
	if (p.startsWith("~/")) return join(c.home, p.slice(2));
	if (p === "$AGENT_DIR") return c.agentDir;
	if (p.startsWith("$AGENT_DIR/")) return join(c.agentDir, p.slice("$AGENT_DIR/".length));
	return isAbsolute(p) ? resolve(p) : resolve(c.cwd, p);
}

/**
 * Canonical spelling of a path that may not exist yet: realpath of the deepest existing ancestor,
 * then the rest appended. A symlink anywhere in the existing part resolves to where it points, so
 * a link inside the workspace that leads outside it is judged by where it leads. A dangling
 * symlink as the last component resolves to its target too, so a write through it is judged by
 * where it would land.
 */
export function canonicalize(path: string): string {
	const abs = resolve(path);
	let head = abs;
	const rest: string[] = [];
	for (let hops = 0; ; ) {
		try {
			const real = realpathSync.native(head);
			return rest.length ? join(real, ...rest.reverse()) : real;
		} catch (e) {
			const code = (e as NodeJS.ErrnoException).code;
			if (code === "ENOENT" || code === "ENOTDIR") {
				// A dangling link: follow it by hand (bounded), else step up one component.
				let target: string | undefined;
				try {
					target = readlinkIfLink(head);
				} catch {
					target = undefined;
				}
				if (target !== undefined && hops++ < 40) {
					head = resolve(dirname(head), target);
					continue;
				}
			}
			const parent = dirname(head);
			if (parent === head) return rest.length ? join(head, ...rest.reverse()) : head;
			rest.push(basename(head));
			head = parent;
		}
	}
}

function readlinkIfLink(p: string): string | undefined {
	return lstatSync(p).isSymbolicLink() ? readlinkSync(p) : undefined;
}

/** Every platform's policy.json under the policy root: the ones present, plus the known and current platforms. */
function policyFiles(root: string, platform: string): string[] {
	let present: string[] = [];
	try {
		present = readdirSync(root);
	} catch {
		present = [];
	}
	return [...new Set([...present, "linux", "darwin", "win32", platform])].map((p) => join(root, p, POLICY_FILE_NAME));
}

/** True when `child` is `parent` or below it. Both canonical. */
export function isWithin(child: string, parent: string): boolean {
	if (child === parent) return true;
	const p = parent.endsWith(sep) ? parent : parent + sep;
	return child.startsWith(p);
}

/**
 * What a sandboxed parent hands its workers (`--sandbox-parent <json>`): its level and the writable
 * roots of its resolved policy, without its own session tmp. A worker writes there and nowhere
 * else, whatever its cwd. The parent's hidden list, proxy allowlist and environment allowlist ride
 * along, so a worker whose own agent dir holds a looser policy file (a worktree's `.agent`) is held
 * to the parent's: hidden paths add, the two allowlists replace the worker's own.
 *
 * `readOnly`: the parent's read-only paths inside those roots (each tracked worktree's `.agent`, git
 * hooks and config, the policy file's `readOnlyWithinWritable`), read-only for the worker too.
 *
 * `writeOnly` (§chat.worktrees/workers): the worker's parent is NOT sandboxed and confines it to
 * writing inside `writable` only. No policy file is read; nothing is hidden, the network and the
 * environment stay as they are.
 *
 * `browser`: the parent's policy turns the headless-shell rules on (its file's `browser`, after its
 * cwd's project file). Like the allowlists it is the parent's, never the worker's own file's; a
 * write-only worker gets it only this way. Only a literal `true` parses.
 *
 * `shared` (shared-folder.ts): the ROOT chat's shared folder, writable for every worker at every
 * depth, its `teams/` read-only. `note`: a team member's own note folder inside `teams/`, writable
 * for that member only: it is never handed on (narrowScope and parentScopeOf drop it), so a member
 * can never write another member's handover note.
 */
export interface ParentScope {
	version: 1;
	level: SandboxLevel;
	workspaceRoot: string;
	writable: string[];
	readOnly?: string[];
	hidden?: string[];
	proxyAllow?: string[];
	envAllow?: string[];
	writeOnly?: true;
	browser?: true;
	shared?: string;
	note?: string;
}

/** `<shared>/teams`: read-only inside the shared folder (path only; shared-folder.ts names the layout). */
const teamsOf = (shared: string): string => join(shared, "teams");

export function parentScopeOf(
	policy: Pick<ResolvedPolicy, "level" | "workspaceRoot" | "writable" | "tmpDir"> & Partial<Pick<ResolvedPolicy, "readOnlyWithinWritable" | "hidden" | "proxyAllow" | "envAllow" | "browser" | "shared">>,
): ParentScope {
	const shared = policy.level === "read-only" ? undefined : policy.shared;
	// The shared folder rides as `shared` (a member's own note folder in it is never handed on).
	const inShared = (p: string) => shared !== undefined && isWithin(p, shared);
	const writable = policy.level === "read-only" ? [] : policy.writable.filter((w) => w !== policy.tmpDir && !inShared(w));
	// Only what lies inside a root handed down matters: anything else is not writable for the worker anyway.
	const readOnly = (policy.readOnlyWithinWritable ?? []).filter((p) => !inShared(p) && writable.some((w) => isWithin(p, w)));
	return {
		version: 1,
		level: policy.level,
		workspaceRoot: policy.workspaceRoot,
		writable,
		...(readOnly.length ? { readOnly } : {}),
		...(shared ? { shared } : {}),
		...(policy.hidden ? { hidden: [...policy.hidden] } : {}),
		...(policy.proxyAllow ? { proxyAllow: [...policy.proxyAllow] } : {}),
		...(policy.envAllow ? { envAllow: [...policy.envAllow] } : {}),
		...(policy.browser ? { browser: true as const } : {}),
	};
}

/** A parent scope narrowed to one root (a worker started inside a tracked worktree): it writes there only. */
export function narrowScope(scope: ParentScope, root: string): ParentScope {
	// The shared folder stays; a member's own note folder is never handed on.
	const { readOnly: _, note: _note, ...rest } = scope;
	if (scope.level === "read-only") return { ...rest, writable: [] };
	// The parent's read-only paths under the new root stay read-only (a tracked worktree's `.agent`).
	const r = canonicalize(root);
	const readOnly = (scope.readOnly ?? []).filter((p) => isWithin(p, r));
	return { ...rest, writable: [root], ...(readOnly.length ? { readOnly } : {}) };
}

/**
 * The scope an unsandboxed parent gives a worker it confines to `root`: writes there only (its
 * `.agent` read-only), nothing else changed. `browser`: the parent's policy turns the browser rules
 * on (`parentBrowser`). `shared`: the chat's shared folder; `note`: a team member's own note folder.
 */
export function writeOnlyScope(root: string, opts: { browser?: boolean; shared?: string; note?: string } = {}): ParentScope {
	return {
		version: 1, level: "workspace-write", workspaceRoot: root, writable: [root], readOnly: [join(root, ".agent")], writeOnly: true,
		...(opts.browser ? { browser: true as const } : {}),
		...(opts.shared ? { shared: opts.shared } : {}),
		...(opts.shared && opts.note ? { note: opts.note } : {}),
	};
}

/**
 * The shared folder's part of a scope: its writable roots (the folder, the member's own note folder
 * when it lies in the folder's `teams/`) and its read-only `teams/`. A note folder anywhere else is
 * ignored: it could only widen the scope.
 */
function sharedPart(shared: string | undefined, note: string | undefined): { writable: string[]; readOnly: string[] } {
	if (!shared) return { writable: [], readOnly: [] };
	const s = canonicalize(shared);
	const teams = canonicalize(teamsOf(shared));
	const n = note ? canonicalize(note) : undefined;
	return { writable: [s, ...(n && n !== teams && isWithin(n, teams) ? [n] : [])], readOnly: [teams] };
}

/**
 * Whether a parent that is not on hands its write-only workers the browser rules: its own policy
 * file's `browser`, after its cwd's project file. Any load failure means no browser; the worker
 * still starts write-only.
 */
export function parentBrowser(agentDir: string, cwd: string, platform: string = process.platform): boolean {
	try {
		const loaded = loadPolicyFile(policyFilePath(agentDir, platform));
		if (!loaded.ok) return false;
		return browserOn(loadProjectTightening(canonicalize(cwd), loaded.value).policy);
	} catch {
		return false;
	}
}

/** Parse the `--sandbox-parent` flag. Anything malformed is an error: the worker then refuses every tool. */
export function parseParentScope(value: unknown): Result<ParentScope> {
	let raw: unknown = value;
	if (typeof value === "string") {
		try {
			raw = JSON.parse(value);
		} catch {
			return { ok: false, error: "--sandbox-parent is not valid JSON" };
		}
	}
	if (!isRecord(raw) || raw.version !== 1 || !isLevel(raw.level) || typeof raw.workspaceRoot !== "string" || !isAbsolute(raw.workspaceRoot)) {
		return { ok: false, error: "--sandbox-parent is malformed" };
	}
	const writable = stringList(raw.writable, "--sandbox-parent writable", (p) => isAbsolute(p));
	if (!writable.ok) return writable;
	const scope: ParentScope = { version: 1, level: raw.level, workspaceRoot: raw.workspaceRoot, writable: writable.value };
	if (raw.readOnly !== undefined) {
		const readOnly = stringList(raw.readOnly, "--sandbox-parent readOnly", (p) => isAbsolute(p));
		if (!readOnly.ok) return readOnly;
		scope.readOnly = readOnly.value;
	}
	if (raw.hidden !== undefined) {
		const hidden = stringList(raw.hidden, "--sandbox-parent hidden", (p) => isAbsolute(p));
		if (!hidden.ok) return hidden;
		scope.hidden = hidden.value;
	}
	for (const key of ["proxyAllow", "envAllow"] as const) {
		if (raw[key] === undefined) continue;
		// An empty allowlist is a real answer (nothing allowed), so empty arrays are kept.
		if (!Array.isArray(raw[key]) || (raw[key] as unknown[]).some((x) => typeof x !== "string" || !x.trim())) return { ok: false, error: `--sandbox-parent ${key} must hold non-empty strings` };
		scope[key] = (raw[key] as string[]).map((x) => x.trim());
	}
	if (raw.writeOnly !== undefined) {
		if (raw.writeOnly !== true || raw.level !== "workspace-write") return { ok: false, error: "--sandbox-parent writeOnly is malformed" };
		scope.writeOnly = true;
	}
	if (raw.browser !== undefined) {
		if (raw.browser !== true) return { ok: false, error: "--sandbox-parent browser is malformed" };
		scope.browser = true;
	}
	for (const key of ["shared", "note"] as const) {
		if (raw[key] === undefined) continue;
		if (typeof raw[key] !== "string" || !isAbsolute(raw[key] as string)) return { ok: false, error: `--sandbox-parent ${key} is malformed` };
		scope[key] = raw[key] as string;
	}
	if (scope.note !== undefined && scope.shared === undefined) return { ok: false, error: "--sandbox-parent note needs shared" };
	return { ok: true, value: scope };
}

/**
 * Why a worker must not start (or run tools) in `cwd` under this parent scope: a cwd outside the
 * parent's writable roots would make the worker's own sandbox writable where the parent's is not.
 * Under read-only nothing is writable, so any cwd is fine. `cwd` may be relative to the parent's.
 */
export function workerCwdRefusal(scope: ParentScope, cwd: string): string | undefined {
	if (scope.level === "read-only") return undefined;
	const c = canonicalize(isAbsolute(cwd) ? cwd : resolve(scope.workspaceRoot, cwd));
	if (scope.writable.some((r) => isWithin(c, canonicalize(r)))) return undefined;
	return `Sandbox: worker cwd ${c} is outside the parent's sandbox`;
}

export interface ResolveInput {
	agentDir: string;
	cwd: string;
	tmpDir: string;
	platform?: string;
	home?: string;
	/** The backend's platform lists (absolute paths), merged under the file's own. `shadowed` is used only by a write-only worker, which reads no file. */
	defaults?: { hidden: string[]; writable: string[]; readOnlyWithinWritable: string[]; shadowed?: string[]; privateState?: string[] };
	/**
	 * More writable roots for this session (not a worker's): the session's active tracked worktrees
	 * (§chat.worktrees/sandbox). Dropped under read-only.
	 */
	extraWritable?: string[];
	/** Read-only paths inside those roots (each worktree's `.agent`), as the session's own agent dir. */
	extraReadOnly?: string[];
	/**
	 * The git paths of a writable root (backend `gitProtectedPaths`): read-only ones (hooks, config,
	 * gitfile, commondir, a missing `.git`) and extra writable ones (a linked worktree's git dirs),
	 * so the file tools agree with what the OS backend mounts.
	 */
	git?: (root: string) => { writable: string[]; readOnly: string[] };
	/** Set in a worker of a sandboxed parent (`--sandbox-parent`): its writable roots replace this session's own. */
	parent?: ParentScope;
	/**
	 * false: the cwd is not a writable root (a session running in a stand-in folder, its own being gone:
	 * the home folder must not become writable by being the cwd). Default true.
	 */
	cwdWritable?: boolean;
	/** true: the session runs at the read-only level whatever the policy file says (only its tmp is writable). It only
	 *  ever tightens. */
	readOnly?: boolean;
	/** Where a shadowed path's private copy lives (backend `shadowSource`). Without it nothing is shadowed. */
	shadowSource?: (agentDir: string, path: string) => string;
	/**
	 * This session's own shared folder (a top-level chat's; shared-folder.ts). A worker's comes from
	 * its parent scope instead and this is ignored. Dropped under read-only.
	 */
	shared?: string;
}

/**
 * A write-only worker's policy (`ParentScope.writeOnly`): it writes only in the parent's roots
 * (and their git dirs, the session tmp and the platform's private cache copies), and reads,
 * network and environment are left alone. No policy file is read, so a missing or looser one in
 * the worker's own agent dir changes nothing.
 */
function resolveWriteOnly(input: ResolveInput, parent: ParentScope): Result<ResolvedPolicy> {
	const home = input.home ?? homedir();
	const workspaceRoot = canonicalize(input.cwd);
	const ctx: ExpandContext = { home, agentDir: input.agentDir, cwd: workspaceRoot };
	const canon = (list: string[]) => [...new Set(list.map((p) => canonicalize(expandPath(p, ctx))))];
	const agentDir = canonicalize(input.agentDir);
	const pDir = canonicalize(join(input.agentDir, POLICY_DIR_NAME));
	const tmpDir = canonicalize(input.tmpDir);
	const d = input.defaults ?? { hidden: [], writable: [], readOnlyWithinWritable: [] };
	// A root inside a shadowed cache (a worktree under ~/.cache) stays real: its bind is deeper
	// than the shadow's, as the session cwd's is. Only the shadows that would hold a root are dropped.
	const parentRoots = [...new Set(parent.writable.map(canonicalize))];
	const shadowCanon = canon([...(d.shadowed ?? []), ...(d.privateState ?? [])]).filter((sh) => !parentRoots.some((r) => isWithin(r, sh)));
	const privateSet = new Set(canon(d.privateState ?? []));
	const sp = sharedPart(parent.shared, parent.note);
	const writable = [tmpDir, ...parentRoots, ...sp.writable];
	const outsideParent = !parentRoots.some((r) => isWithin(workspaceRoot, r));
	const gitReadOnly: string[] = [];
	if (input.git) {
		for (const root of parentRoots) {
			const g = input.git(root);
			for (const w of g.writable.map(canonicalize)) if (!writable.includes(w)) writable.push(w);
			gitReadOnly.push(...g.readOnly.map(canonicalize));
		}
	}
	return {
		ok: true,
		value: {
			level: "workspace-write",
			defaultOn: false,
			workspaceRoot,
			writable: [...new Set(writable)],
			readOnlyWithinWritable: [...new Set([...canon(d.readOnlyWithinWritable), ...gitReadOnly, ...(parent.readOnly ?? []).map(canonicalize), ...sp.readOnly, agentDir, pDir])],
			hidden: [],
			proxyAllow: [],
			envAllow: [],
			acceptPartial: false,
			policyDir: pDir,
			agentDir,
			tmpDir,
			shadowed: input.shadowSource
				? shadowCanon.map((p) => ({ path: p, source: canonicalize(input.shadowSource!(input.agentDir, p)), ...(privateSet.has(p) ? { ifPresent: true as const } : {}) }))
				: [],
			notices: [],
			writeOnly: true,
			browser: parent.browser === true,
			...(sp.writable.length ? { shared: sp.writable[0] } : {}),
			...(outsideParent ? { outsideParent: true } : {}),
		},
	};
}

/** The global file, tightened by the project file, with every path canonical. Fail closed. */
export function resolvePolicy(input: ResolveInput): Result<ResolvedPolicy> {
	if (input.parent?.writeOnly) return resolveWriteOnly(input, input.parent);
	const platform = input.platform ?? process.platform;
	const home = input.home ?? homedir();
	const loaded = loadPolicyFile(policyFilePath(input.agentDir, platform));
	if (!loaded.ok) return loaded;
	const workspaceRoot = canonicalize(input.cwd);
	const { policy, notices } = loadProjectTightening(workspaceRoot, loaded.value);
	const ctx: ExpandContext = { home, agentDir: input.agentDir, cwd: workspaceRoot };
	const canon = (list: string[]) => [...new Set(list.map((p) => canonicalize(expandPath(p, ctx))))];
	const agentDir = canonicalize(input.agentDir);
	// The whole policy root (every platform's file), not just this platform's directory.
	const pDir = canonicalize(join(input.agentDir, POLICY_DIR_NAME));
	const tmpDir = canonicalize(input.tmpDir);
	const d = input.defaults ?? { hidden: [], writable: [], readOnlyWithinWritable: [] };
	// A worker never gets a wider level than its parent (the policy file may still lower it).
	// A session started read-only (`--sandbox-read-only`) never gets a wider one either.
	const level: SandboxLevel = input.parent?.level === "read-only" || input.readOnly === true ? "read-only" : policy.level;
	// No real writable root at or inside a shadowed path: the file's own entries fail closed (they
	// passed validation only in their written spelling), a platform default is just dropped. The
	// session cwd may sit inside a shadow; there the real cwd wins, as in the mounts.
	const shadowCanon = canon(policy.shadowed);
	const inShadow = (w: string) => shadowCanon.some((sh) => isWithin(w, sh));
	// The platform's private copies of tool state (mise, pnpm) are shadowed whatever the file says, and
	// supersede a writable entry at or inside one (older templates listed ~/.local/state/mise): that
	// entry is dropped, never failing closed.
	const privateCanon = canon(d.privateState ?? []).filter((p) => !shadowCanon.some((sh) => isWithin(p, sh)));
	const inPrivate = (w: string) => privateCanon.some((sh) => isWithin(w, sh));
	if (level !== "read-only") {
		const bad = canon(policy.writable).find(inShadow);
		if (bad) return { ok: false, error: `invalid policy: writable ${bad} is at or inside a shadowed path` };
	}
	// A worker of a sandboxed parent writes exactly where the parent may (never its own cwd by
	// right: a worker started in /b by a parent in /a must not widen the sandbox to /b).
	// Its roots are the parent's resolved ones, so a root inside a shadow (the parent's cwd or a
	// worktree under ~/.cache) stays real here too: its bind is deeper than the shadow's.
	const parentRoots = input.parent ? [...new Set(input.parent.writable.map(canonicalize))] : undefined;
	// The chat's shared folder: a worker's from its parent (with its own note folder), else the session's own.
	const sp = level === "read-only" ? sharedPart(undefined, undefined) : input.parent ? sharedPart(input.parent.shared, input.parent.note) : sharedPart(input.shared, undefined);
	const writable =
		level === "read-only"
			? [tmpDir]
			: parentRoots
				? [tmpDir, ...parentRoots, ...sp.writable]
				: [
						...(input.cwdWritable === false ? [] : [workspaceRoot]),
						tmpDir,
						...canon([...d.writable, ...policy.writable]).filter((w) => !inShadow(w) && !inPrivate(w)),
						// Tracked worktrees are roots like the cwd: one inside a shadow stays real.
						...canon(input.extraWritable ?? []),
						...sp.writable,
					];
	// The tracked worktrees' own agent dirs: read-only whenever their worktree is writable. A worker
	// gets its parent's read-only paths inside the roots it was handed instead.
	const extraReadOnly = level === "read-only" ? [] : parentRoots ? (input.parent?.readOnly ?? []).map(canonicalize) : canon(input.extraReadOnly ?? []);
	const outsideParent = level !== "read-only" && parentRoots !== undefined && !parentRoots.some((r) => isWithin(workspaceRoot, r));
	const gitReadOnly: string[] = [];
	if (level !== "read-only" && input.git) {
		for (const root of writable.filter((w) => w !== tmpDir && !sp.writable.includes(w))) {
			const g = input.git(root);
			for (const w of g.writable.map(canonicalize)) if (!writable.includes(w)) writable.push(w);
			gitReadOnly.push(...g.readOnly.map(canonicalize));
		}
	}
	// The policy files themselves are hidden; the directory (and each CLAUDE.md, written for an agent
	// to read) stays readable and read-only.
	const hiddenFinal = [...new Set([...canon([...d.hidden, ...policy.hidden]), ...policyFiles(pDir, platform), ...(input.parent?.hidden ?? []).map(canonicalize)])];
	return {
		ok: true,
		value: {
			level: level,
			defaultOn: policy.defaultOn,
			workspaceRoot,
			writable: [...new Set(writable)],
			// The agent dir and the policy dir are never writable, even inside the cwd.
			readOnlyWithinWritable: [...new Set([...canon([...d.readOnlyWithinWritable, ...policy.readOnlyWithinWritable]), ...gitReadOnly, ...extraReadOnly, ...sp.readOnly, agentDir, pDir])],
			hidden: hiddenFinal,
			// A worker of a sandboxed parent is held to the parent's allowlists, never its own file's.
			proxyAllow: [...(input.parent?.proxyAllow ?? policy.proxy.allow)],
			envAllow: [...(input.parent?.envAllow ?? policy.env.allow)],
			// The parent's too: a worker's own (worktree) file could turn it on.
			browser: input.parent ? input.parent.browser === true : browserOn(policy),
			acceptPartial: policy.acceptPartial,
			policyDir: pDir,
			agentDir,
			tmpDir,
			shadowed:
				level === "read-only"
					? []
					: input.shadowSource
						? [...new Set([...canon(policy.shadowed), ...privateCanon])]
								.filter((p) => !readDenialIn(hiddenFinal, p))
								.map((p) => ({ path: p, source: canonicalize(input.shadowSource!(input.agentDir, p)), ...(privateCanon.includes(p) && !canon(policy.shadowed).includes(p) ? { ifPresent: true as const } : {}) }))
						: [],
			notices,
			...(sp.writable.length ? { shared: sp.writable[0] } : {}),
			...(outsideParent ? { outsideParent: true } : {}),
		},
	};
}

function readDenialIn(hidden: string[], canonical: string): boolean {
	return hidden.some((h) => isWithin(canonical, h));
}

/** Why a read of this canonical path is refused, or undefined when it is allowed. */
export function readDenial(policy: Pick<ResolvedPolicy, "hidden">, canonical: string): string | undefined {
	const h = policy.hidden.find((p) => isWithin(canonical, p));
	return h === undefined ? undefined : `${canonical} is hidden by the sandbox policy`;
}

/** Why a write of this canonical path is refused, or undefined when it is allowed. */
export function writeDenial(
	policy: Pick<ResolvedPolicy, "hidden" | "writable" | "readOnlyWithinWritable"> & { shadowed?: ResolvedPolicy["shadowed"] },
	canonical: string,
	opts: { creating?: boolean } = {},
): string | undefined {
	if (policy.hidden.some((p) => isWithin(canonical, p))) return `${canonical} is hidden by the sandbox policy`;
	// A shadow's private source is the sandbox's own copy: writable even though it lives in the agent dir.
	if (policy.shadowed?.some((sh) => isWithin(canonical, sh.source))) return undefined;
	// The deepest match decides, as the mounts stack: a linked worktree's own admin dir (writable)
	// inside the common dir's read-only `worktrees/` stays writable.
	const deepest = (xs: string[]) => xs.filter((p) => isWithin(canonical, p)).sort((a, b) => b.length - a.length)[0];
	const ro = deepest(policy.readOnlyWithinWritable);
	const rw = deepest(policy.writable);
	if (ro && !(rw && rw.length > ro.length)) return `${canonical} is read-only in the sandbox`;
	if (!rw) return `${canonical} is outside the sandbox's writable roots`;
	// Creating an ancestor of a protected path (while that path is missing) would let it be planted.
	if (opts.creating && [...policy.hidden, ...policy.readOnlyWithinWritable].some((p) => isWithin(p, canonical))) return `${canonical} holds a path the sandbox protects`;
	return undefined;
}

/** Hidden paths strictly below a search root: what find/grep/ls must filter out of their output. */
export function hiddenBelow(policy: Pick<ResolvedPolicy, "hidden">, root: string): string[] {
	return policy.hidden.filter((h) => h !== root && isWithin(h, root));
}
