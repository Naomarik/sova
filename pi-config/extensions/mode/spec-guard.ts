/**
 * The spec minor mode's mechanical checks, so the discipline in spec-mode.md holds without the model
 * remembering it:
 *
 * - **Census on a Git delta** (CensusHook): after any tool call, bash included, compare the work tree's
 *   `git status` with what the session saw before. On the first changed file in the spec boundary, and on
 *   each new file, run the read-only `sova-spec.mjs census --changed` and hand back a short digest tagged
 *   `[spec census]` for the caller to append to that tool result. A bash heredoc edit is caught like an
 *   edit call. Without a task draft the digest says so.
 * - **Forbidden writes** (SpecWriteGuard): the current spec written by hand, or commits a draft's evidence
 *   names rewritten (a rebase after evidence), are said in the same digest by the call that did it.
 * - **Promote drift** (driftNote): a promote call's drift warnings, relayed in the same digest.
 * - **The writing procedure** (CensusHook.takeProcedure): the session's first note of any kind carries
 *   `$core/../WRITING.md` once, unless the agent read it first; a compaction re-arms it. A chat's, never a
 *   worker's, is followed by `$core/../AGREED.md` under the same rules.
 *
 * Plain node: builtins only, erasable TypeScript only, no pi types — the mode extension's hooks
 * (index.ts) and the Claude Code workers' hook script (subagents) import the same code. Everything that
 * touches the machine goes through `SpecIO`, local by default. The census state is plain JSON
 * (CensusState), so a caller whose hooks are separate processes can keep it in a file.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { posix } from "node:path";
import { isKeptBesideRepoPath } from "../spec/core/porcelain.mjs";
const { dirname, join, relative } = posix;

export const DIGEST_TAG = "[spec census]";
export const TOOL_TIMEOUT_MS = 5000;
/** Files and ids shown before "+N more". */
export const FILE_CAP = 8;
export const ID_CAP = 12;
/** How many § each file in the digest's `New:` line names. */
export const NEW_ID_CAP = 3;
const SPEC_REL = ".sova/spec";

/** The hook's view of the machine the tools run on. Methods may be sync or async. */
export interface SpecIO {
	/** `stderr` and `timedOut` are optional: an IO without them reports a silent failure by its exit status. */
	exec(command: string, args: string[], options: { cwd: string; timeout: number; signal?: AbortSignal }): Promise<{ stdout: string; code: number; stderr?: string; timedOut?: boolean }>;
	exists(path: string): boolean | Promise<boolean>;
	/** Entry names; throws (or rejects) when the directory can't be read. */
	readDir(path: string): string[] | Promise<string[]>;
	/** UTF-8 text; throws (or rejects) when the file can't be read. */
	readFile(path: string): string | Promise<string>;
	/** Modification time in ms, or undefined for a missing file. */
	mtime(path: string): number | undefined | Promise<number | undefined>;
}

/** Stderr kept per command: enough for its first lines. */
const STDERR_CAP = 4096;

/**
 * The node binary the census runs on: the one this process runs on, by absolute path, never a `node`
 * found on PATH (a version manager's shim there refuses a directory it doesn't trust, and a sandboxed
 * worker can't trust it). Under bun, the first `node` on PATH outside a shims directory, else `node`.
 */
export function nodeBinary(env: Record<string, string | undefined> = process.env): string {
	if (!(process.versions as Record<string, string | undefined>).bun) return process.execPath;
	for (const dir of (env.PATH ?? "").split(":")) {
		if (!dir || /(^|\/)shims\/?$/.test(dir)) continue;
		try {
			const candidate = join(dir, "node");
			if (statSync(candidate).isFile()) return candidate;
		} catch {
			// Not here.
		}
	}
	return "node";
}
const NODE_BIN = nodeBinary();

/** This machine: node's own spawn (no shell) and fs; `node` is nodeBinary(). */
export const localIO: SpecIO = {
	exec: (command, args, { cwd, timeout, signal }) =>
		new Promise((resolve) => {
			let stdout = "";
			let stderr = "";
			const child = spawn(command === "node" ? NODE_BIN : command, args, { cwd, shell: false, stdio: ["ignore", "pipe", "pipe"], timeout, signal });
			child.stdout.on("data", (chunk) => (stdout += chunk));
			child.stderr.on("data", (chunk) => {
				if (stderr.length < STDERR_CAP) stderr = (stderr + chunk).slice(0, STDERR_CAP);
			});
			child.on("error", (error) => resolve({ stdout: "", code: 1, stderr: error.message }));
			child.on("close", (code, killed) => resolve({ stdout, code: code ?? 1, stderr, timedOut: code === null && killed !== null && !signal?.aborted }));
		}),
	exists: existsSync,
	readDir: (path) => readdirSync(path),
	readFile: (path) => readFileSync(path, "utf8"),
	mtime: (path) => {
		try {
			return statSync(path).mtimeMs;
		} catch {
			return undefined;
		}
	},
};

/**
 * The trusted core directory, resolved as spec-mode.md's `$core` shell line does (minor.ts SPEC_CORE_SHELL):
 * SOVA_SPEC_CORE (Sova sets it in each local chat process: its own copy's tools), else the agent dir's.
 */
export function coreDir(env: Record<string, string | undefined>, home: string): string {
	if (env.SOVA_SPEC_CORE) return env.SOVA_SPEC_CORE;
	let agent = env.PI_CODING_AGENT_DIR || `${home}/.pi/agent`;
	if (agent === "~" || agent.startsWith("~/")) agent = home + agent.slice(1);
	return `${agent}/extensions/spec/core`;
}

// ── The work tree as Git sees it ─────────────────────────────────────────────

/** One look at a work tree: HEAD, and each changed path (relative to the top) with its mtime. */
export interface GitView {
	top: string;
	head: string | null;
	/** path → mtime (ms; 0 for a deleted file). */
	files: Record<string, number>;
	/** Paths Git holds unmerged (a merge conflict in progress). */
	unmerged?: string[];
}

const UNMERGED = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);

/** Unmerged paths out of `git status --porcelain -z`. */
export function unmergedPaths(z: string): string[] {
	const parts = z.split("\0");
	const paths: string[] = [];
	for (let i = 0; i < parts.length; i++) {
		const entry = parts[i]!;
		if (entry.length < 4) continue;
		if (UNMERGED.has(entry.slice(0, 2)) && !isKeptBesideRepoPath(entry.slice(3))) paths.push(entry.slice(3));
		if (entry[0] === "R" || entry[0] === "C") i++;
	}
	return paths;
}

/** The spec manifest Git holds in conflict in this view, as a top-relative path, if any. */
export function manifestConflict(view: GitView | undefined): string | undefined {
	return view?.unmerged?.find((p) => p === `${SPEC_REL}/manifest.json` || p.endsWith(`/${SPEC_REL}/manifest.json`));
}

/** The spec claim files Git holds in conflict in this view, as top-relative paths. */
export function claimsConflicts(view: GitView | undefined): string[] {
	return view?.unmerged?.filter((p) => p.startsWith(`${SPEC_REL}/claims/`) || p.includes(`/${SPEC_REL}/claims/`)) ?? [];
}

/** The spec directory (top-relative) a conflicted spec path sits in. */
const specDirOf = (path: string): string => path.slice(0, path.lastIndexOf(`${SPEC_REL}/`) + SPEC_REL.length);

/** The spec record files (layout 2: `claims/**\/*.json` beside each claim file) Git holds in conflict, top-relative. */
export const recordConflicts = (claims: string[]): string[] => claims.filter((p) => p.endsWith(".json"));

/**
 * The one recovery for a spec conflict a Git merge leaves, in the draft tool's words (its mergeRecovery): with one
 * record list (layout 1) the whole spec; with records beside each claim file (layout 2) only the areas that clashed.
 */
export function mergeRecovery(branch: string, specDir: string = SPEC_REL, layout: 1 | 2 = 1, paths: string[] = []): string {
	if (layout === 2) {
		const areas = [...new Set(paths.filter((p) => /\.(md|json)$/.test(p) && p.startsWith(`${specDir}/claims/`)).map((p) => p.replace(/\.(md|json)$/, "")))].sort();
		const files = areas.length ? areas.flatMap((a) => [`${a}.md`, `${a}.json`]).join(" ") : `${specDir}/claims/<area>.md ${specDir}/claims/<area>.json`;
		return `take ${branch}'s copy of only the areas that clashed, each claim file with its record file, with \`git checkout --no-overlay ${branch} -- ${files}\` ` +
			"(never `--ours`, and never a claim file without its record file), commit the merge, promote again only the branch's changes to those areas with the same `--id`s " +
			"(re-record evidence that `status` calls stale; re-apply a draft that is gone in a new draft from current), then commit the claims";
	}
	return `take ${branch}'s whole spec with \`git checkout --no-overlay ${branch} -- ${specDir}/manifest.json ${specDir}/claims\` ` +
		"(never `--ours` and never one file at a time: the merge driver may already have merged the manifest, and the branch's other claim files would then lack their records), " +
		"commit the merge, promote the branch's drafts again with the same `--id`s (re-record evidence that `status` calls stale; re-apply a draft that is gone in a new draft from current), then commit the claims";
}

/** The claims merge driver's one-time setup, for a clone where `claimsFile` conflicted without it; what is missing only. */
export function claimsDriverSetup(core: string, specDir: string, attr: boolean, driver: boolean): string {
	const steps = [
		...(attr ? [] : [`add \`${specDir}/claims/**/*.md merge=sova-spec-claims\` to .gitattributes`]),
		...(driver ? [] : [`run \`git config merge.sova-spec-claims.driver 'node "${join(core, "sova-spec-draft.mjs")}" merge-claims --root . --base %O --ours %A --theirs %B --path %P --write'\` once per clone`]),
	];
	return `The merge-claims driver isn't set up here, so claim files merged line by line; to merge them per declaration from now on, ${steps.join(" and ")}.`;
}

/** What to do about spec files Git holds in conflict: merge-manifest first when the manifest is, then the one recovery. */
export function specConflictNote(top: string, conflict: { manifest?: string; claims: string[]; layout?: 1 | 2 }, core: string, branch = "master", setup?: string): string {
	const { manifest, claims } = conflict;
	const records = recordConflicts(claims), layout = conflict.layout ?? (records.length ? 2 : 1);
	const tail = setup ? ` ${setup}` : "";
	if (!manifest && !records.length) return `${DIGEST_TAG} ${capped(claims, FILE_CAP)} ${claims.length === 1 ? "is" : "are"} in conflict: ${mergeRecovery(branch, specDirOf(claims[0]!), layout, claims)}.${tail}`;
	// The records (the one records list, or layout 2's per-area record files) merge per record with merge-manifest, across layouts too.
	const first = manifest ?? records[0]!, specDir = specDirOf(first);
	const root = join(top, specDir === SPEC_REL ? "" : specDir.slice(0, -SPEC_REL.length - 1));
	const what = manifest && !records.length ? manifest : capped([...(manifest ? [manifest] : []), ...records], FILE_CAP);
	const one = !!manifest !== !!records.length ? (manifest ? true : records.length === 1) : false;
	return `${DIGEST_TAG} ${what} ${one ? "is" : "are"} in conflict: run \`node "${join(core, "sova-spec-draft.mjs")}" merge-manifest --root ${root} --write --json\` first, then stage ${layout === 2 ? "what it wrote" : "it"}. If it refuses (manifest-conflict), or a claims file is in conflict: ${mergeRecovery(branch, specDir, layout, claims)}. Never take a side before merge-manifest has run.${tail}`;
}

/** Whether the merge-claims driver routes `claimsFile` in the work tree at `top`: [attribute set, driver configured]. */
async function claimsDriverState(top: string, claimsFile: string, io: SpecIO, signal?: AbortSignal): Promise<[boolean, boolean]> {
	const opts = { cwd: top, timeout: TOOL_TIMEOUT_MS, signal };
	const attr = await io.exec("git", ["check-attr", "merge", "--", claimsFile], opts);
	const driver = await io.exec("git", ["config", "--get", "merge.sova-spec-claims.driver"], opts);
	return [attr.code === 0 && attr.stdout.trim().endsWith(": merge: sova-spec-claims"), driver.code === 0 && driver.stdout.trim() !== ""];
}

/** Whether a rebase is under way in the work tree at `top` (its rebase-merge or rebase-apply dir exists). */
export async function rebaseUnderway(top: string, io: SpecIO = localIO, signal?: AbortSignal): Promise<boolean> {
	for (const d of ["rebase-merge", "rebase-apply"]) {
		const r = await io.exec("git", ["rev-parse", "--git-path", d], { cwd: top, timeout: TOOL_TIMEOUT_MS, signal });
		const path = r.code === 0 ? r.stdout.trim() : "";
		if (path && (await io.exists(path.startsWith("/") ? path : join(top, path)))) return true;
	}
	return false;
}

/** A spec conflict inside a rebase: merge-manifest is for merges; the rebase itself is the mistake. */
export const REBASE_CONFLICT_NOTE =
	"A rebase is under way: abort it (`git rebase --abort`) and merge master in instead (never rebase after evidence, PROMOTE.md); run merge-manifest on that merge's conflict.";

/** Paths out of `git status --porcelain -z`: a rename's entry carries its source as a second field. */
export function parsePorcelain(z: string): string[] {
	const parts = z.split("\0");
	const paths: string[] = [];
	for (let i = 0; i < parts.length; i++) {
		const entry = parts[i]!;
		if (entry.length < 4) continue;
		if (!isKeptBesideRepoPath(entry.slice(3))) paths.push(entry.slice(3));
		if (entry[0] === "R" || entry[0] === "C") i++;
	}
	return paths;
}

/** The work tree at `cwd`, or undefined outside Git. Never throws. */
export async function gitView(cwd: string, io: SpecIO = localIO, signal?: AbortSignal): Promise<GitView | undefined> {
	try {
		const opts = { cwd, timeout: TOOL_TIMEOUT_MS, signal };
		const top = await io.exec("git", ["rev-parse", "--show-toplevel"], opts);
		if (top.code !== 0) return undefined;
		const root = top.stdout.trim();
		const status = await io.exec("git", ["status", "--porcelain=v1", "-z", "--untracked-files=all"], { ...opts, cwd: root });
		if (status.code !== 0) return undefined;
		const head = await io.exec("git", ["rev-parse", "--verify", "-q", "HEAD"], { ...opts, cwd: root });
		const files: Record<string, number> = {};
		for (const p of parsePorcelain(status.stdout)) files[p] = (await io.mtime(join(root, p))) ?? 0;
		const unmerged = unmergedPaths(status.stdout);
		return { top: root, head: head.code === 0 ? head.stdout.trim() : null, files, ...(unmerged.length ? { unmerged } : {}) };
	} catch {
		return undefined;
	}
}

/** Did anything change between two looks: HEAD, a path, or a changed file's mtime. */
export function viewChanged(before: GitView | undefined, after: GitView | undefined): boolean {
	if (!before || !after) return false;
	if (before.top !== after.top || before.head !== after.head) return true;
	const a = Object.keys(before.files);
	const b = Object.keys(after.files);
	return a.length !== b.length || b.some((p) => before.files[p] !== after.files[p]);
}

// ── Census on a Git delta ────────────────────────────────────────────────────

/** The project root: the nearest directory at or above cwd holding `.sova/spec/manifest.json`. */
export async function findSpecRoot(cwd: string, exists: SpecIO["exists"] = existsSync): Promise<string | undefined> {
	for (let dir = cwd; ; dir = dirname(dir)) {
		if (await exists(join(dir, SPEC_REL, "manifest.json"))) return dir;
		if (dirname(dir) === dir) return undefined;
	}
}

/** Draft names created by `sova-spec-draft.mjs new <name> … --write` (draftToolRuns) among these shell commands, in order. */
export function draftsCreated(commands: readonly string[]): string[] {
	const names: string[] = [];
	for (const command of commands)
		for (const r of draftToolRuns(command)) if (r.verb === "new" && r.args.includes("--write") && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(r.args[0] ?? "")) names.push(r.args[0]!);
	return names;
}

/** Sova's read-only spec tool (server/spec-coding-tool.ts): its `read` counts as the shell read it runs. */
export const SPEC_TOOL_NAME = "spec";

/** The shell read a `spec` tool call stands for (`sova-spec.mjs read '<§id>'`), or undefined for any other call. */
export function specToolReadCommand(name: unknown, args: unknown): string | undefined {
	if (name !== SPEC_TOOL_NAME) return undefined;
	const a = (args ?? {}) as { op?: unknown; id?: unknown };
	if (a.op !== "read" || typeof a.id !== "string" || !/^§[a-z][a-z.\/-]*$/.test(a.id.trim())) return undefined;
	// An alias (§app.shell) names §app/shell, as the spec tools read it.
	const id = a.id.trim();
	return `sova-spec.mjs read '${/^§[a-z][a-z-]*\.[a-z][a-z-]*$/.test(id) ? id.replace(".", "/") : id}'`;
}

/**
 * The bash commands the assistant ran on a pi session branch (pi's message entries, read structurally),
 * with each `spec` tool read as the shell read it stands for, so specReads counts both.
 */
export function bashCommands(branch: readonly unknown[]): string[] {
	const commands: string[] = [];
	for (const entry of branch) {
		const message = (entry as { type?: string; message?: { role?: string; content?: unknown } }).message;
		if ((entry as { type?: string }).type !== "message" || message?.role !== "assistant" || !Array.isArray(message.content)) continue;
		for (const part of message.content as { type?: string; name?: string; arguments?: { command?: unknown } }[]) {
			if (part?.type !== "toolCall") continue;
			const command = part.name === "bash" ? part.arguments?.command : specToolReadCommand(part.name, part.arguments);
			if (typeof command === "string") commands.push(command);
		}
	}
	return commands;
}

/**
 * The task's draft, as a project-relative `--spec` dir: the last draft this session created (from its
 * shell commands), else the newest draft created at or after the session start, else, in a linked
 * worktree (a task's own tree, its drafts the task's whoever made them: a worker's census sees the
 * parent's draft, F7), the newest draft there; else none.
 */
export async function pickDraft(root: string, commands: readonly string[], sessionStart: string | undefined, io: SpecIO = localIO): Promise<string | undefined> {
	const specOf = (name: string) => `${SPEC_REL}/drafts/${name}/spec`;
	const has = async (name: string) => Boolean(await io.exists(join(root, specOf(name), "manifest.json")));
	for (const name of draftsCreated(commands).reverse()) if (await has(name)) return specOf(name);
	const opts = { cwd: root, timeout: TOOL_TIMEOUT_MS };
	const gitDir = (await io.exec("git", ["rev-parse", "--absolute-git-dir"], opts).catch(() => undefined))?.stdout.trim();
	const common = (await io.exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], opts).catch(() => undefined))?.stdout.trim();
	const linked = Boolean(gitDir && common && gitDir !== common);
	const parsed = sessionStart ? Date.parse(sessionStart) : NaN;
	const since = linked ? 0 : parsed;
	if (Number.isNaN(since)) return undefined;
	let names: string[];
	try {
		names = await io.readDir(join(root, SPEC_REL, "drafts"));
	} catch {
		return undefined;
	}
	let best: { name: string; at: number } | undefined;
	for (const name of names) {
		try {
			const at = Date.parse(JSON.parse(await io.readFile(join(root, SPEC_REL, "drafts", name, "draft.json"))).createdAt);
			if (at >= since && (!best || at > best.at) && (await has(name))) best = { name, at };
		} catch {
			// Not a draft, or unreadable: not the task's.
		}
	}
	return best && specOf(best.name);
}

/** The parts of a `census --changed --json` the digest reports. */
export interface CensusView {
	/** In-boundary changed files a claim maps, with their §. */
	claimed: { path: string; claims: string[] }[];
	/** null without a boundary: nothing is judged unclaimed. */
	unclaimed: string[] | null;
	/** Changed files outside the boundary that a claim's `code` maps. */
	mappedOutside: { path: string; claims: string[] }[];
	/** Changed files outside the boundary (mapped or not); null without a boundary. */
	outside?: string[] | null;
	/** Draft evidence commits HEAD lacks (a rebase or reset rewrote them). */
	orphanedEvidence?: EvidenceCommit[];
}

const pathClaims = (value: unknown): { path: string; claims: string[] }[] =>
	Array.isArray(value)
		? value.filter((e) => e && typeof e.path === "string").map((e) => ({ path: e.path as string, claims: Array.isArray(e.claims) ? (e.claims as string[]) : [] }))
		: [];

/** The census from the tool's stdout, or undefined for anything to stay silent on (exit 2, no census). */
export function parseCensus(stdout: string): CensusView | undefined {
	let out: { exit?: unknown; census?: Record<string, unknown> | null };
	try {
		out = JSON.parse(stdout);
	} catch {
		return undefined;
	}
	const c = out?.census;
	if (out?.exit === 2 || !c || c.mode !== "changed") return undefined;
	return {
		claimed: pathClaims(c.claimed),
		unclaimed: Array.isArray(c.unclaimed) ? (c.unclaimed as string[]) : null,
		mappedOutside: pathClaims(c.mappedOutside),
		outside: Array.isArray(c.outside) ? (c.outside as string[]) : null,
		orphanedEvidence: Array.isArray(c.orphanedEvidence)
			? (c.orphanedEvidence as EvidenceCommit[]).filter((e) => e && typeof e.draft === "string" && typeof e.commit === "string").map((e) => ({ draft: e.draft, commit: e.commit, ids: Array.isArray(e.ids) ? e.ids : [] }))
			: [],
	};
}

/** One session's census state, plain JSON. */
export interface CensusState {
	/** HEAD when the session was first seen: the census base, so committed work still counts. */
	base: string | null;
	top: string | null;
	/** Changed paths already seen (the baseline's included). */
	known: string[];
	/** Whether an in-boundary change was reported yet. */
	reported: boolean;
	/** Why the census couldn't run, each said once; cleared when a census succeeds (absent in older state files). */
	failSaid?: string[];
	/** The manifest conflict now in progress was already reported (absent in older state files). */
	conflict?: boolean;
	/** Orphaned evidence commits already said (by the census or the write guard). */
	orphans?: string[];
	/** HEAD when the spec was last probed for a mixed record layout (absent in older state files). */
	layoutHead?: string | null;
	/** Revs the task's own claims are absent at (ownBasesFor at the first look): census --own-base. */
	ownBases?: string[];
	/** What the digest printed once and holds back after (absent in older state files). */
	said?: CensusSaid;
	/** HEAD and each changed path's mtime at the last look: what differs at the next call's start changed between calls. */
	last?: { head: string | null; files: Record<string, number> };
	/** Paths changed between the session's calls (another process's), each with its mtime then: kept out of every note. */
	foreign?: Record<string, number>;
	/** The session's own changed files the census maps, by spec-root path, with their § ([] = in the boundary, unclaimed): landedLine. */
	landed?: Record<string, string[]>;
	/** The § the session ran `sova-spec.mjs read` on (specReads), kept past a bounded command list. */
	readIds?: string[];
	/** An edit since the unread line was last weighed: the next call that changes nothing weighs it (unreadStep). */
	unreadDue?: boolean;
	/** The landed foreign § the unread line was last weighed for, sorted and joined: the same set stays quiet. */
	unreadSaid?: string;
}

/** The digest's once-per-session lines, marked only on the note that printed them. */
export interface CensusSaid {
	noDraft?: boolean;
}

export const freshCensusState = (): CensusState => ({ base: null, top: null, known: [], reported: false });

/** One tool call, as the census needs it; no pi types. */
export interface CensusCall {
	/** The tool call's id: what lets a call that never ran be closed (CensusHook.close). */
	id?: string;
	cwd: string;
	toolName: string;
	input: unknown;
	signal?: AbortSignal;
	/** Shell commands this session ran so far (draft detection). */
	commands?: readonly string[];
	/** When the session started (ISO), for the newest-draft fallback. */
	sessionStart?: string;
	/** Evidence commits the write guard already said were rewritten, on this call. */
	orphansSaid?: readonly string[];
}

export interface CensusResult {
	/** The digest to append to the tool result. */
	text?: string;
	/** The census couldn't run: the model line (failureNote), once per cause per work tree. */
	failure?: string;
	/** The writing procedure, handed over with the session's first note (CensusHook.takeProcedure): appended after it. */
	procedure?: string;
}

/** A bash call that ran the census itself already shows it. */
export function ranCensus(toolName: string, input: unknown): boolean {
	const command = toolName.toLowerCase() === "bash" ? (input as { command?: unknown } | undefined)?.command : undefined;
	return typeof command === "string" && /sova-spec\.mjs/.test(command) && /\bcensus\b/.test(command);
}

const capped = (items: readonly string[], cap: number): string =>
	items.length > cap ? `${items.slice(0, cap).join(", ")} (+${items.length - cap} more)` : items.join(", ");

/** The line for the new changed files outside the boundary that no claim maps. */
export const unmappedNote = (files: readonly string[]): string =>
	`Outside the boundary, no claim maps: ${capped(files, FILE_CAP)}: spec any whose change a user sees`;

export const NO_DRAFT_NOTE =
	"No draft yet: a behaviour change needs its claim sentence in a draft before code (`sova-spec-draft.mjs new <name> --write`, then edit the claim); work that changes no behaviour: say you claim the exemption, decided from passages you read.";

/** The model's line when the census can't run. */
export const failureNote = (why: string): string => `${DIGEST_TAG} incomplete: ${why}; run census by hand`;

// ── The writing procedure, handed over once (§tools.spec/writing-on-demand) ──

/** The writing procedure's file name, beside the tools' PROMOTE.md: `$core/../WRITING.md`. */
export const PROCEDURE_FILE = "WRITING.md";
/** The opening words of every hand-over, so a session's history shows whether it was told. */
export const PROCEDURE_HEAD = "Writing procedure (once";
/** How a chat keeps and checks its agreed list, beside the writing procedure: a chat's hand-over only, never a worker's. */
export const AGREED_PROCEDURE_FILE = "AGREED.md";
export const AGREED_PROCEDURE_HEAD = "Agreed list procedure (once";

/** Where the trusted tools' own copy of the procedure is. */
export const procedurePath = (core: string): string => join(dirname(core), PROCEDURE_FILE);
export const agreedProcedurePath = (core: string): string => join(dirname(core), AGREED_PROCEDURE_FILE);

/** A worker reads its own duties first: the procedure's `## Workers` section moved ahead of the rest. */
export function workerFirst(text: string): string {
	const at = text.search(/^## Workers\s*$/m);
	if (at < 0) return text;
	return `${text.slice(at).trimEnd()}\n\n${text.slice(0, at).trimEnd()}`;
}

/**
 * The hand-over text: a head naming the file, then the file as the trusted tools have it (a worker's
 * section first). When the file can't be read (an older install), the head alone, as a pointer.
 */
export function procedureNote(core: string, worker: boolean, read: (path: string) => string | undefined): string {
	const path = procedurePath(core);
	const text = read(path);
	if (text === undefined || !text.trim()) return `${PROCEDURE_HEAD}): before your next edit that changes behavior, read ${path}.`;
	const who = worker ? "; you are a worker, so its Workers section comes first" : "";
	return `${PROCEDURE_HEAD}; also at ${path}${who}):\n\n${(worker ? workerFirst(text) : text).trimEnd()}`;
}

/** The agreed list's procedure, headed and pointed at as procedureNote does. */
export function agreedProcedureNote(core: string, text: string | undefined): string {
	const path = agreedProcedurePath(core);
	if (text === undefined || !text.trim()) return `${AGREED_PROCEDURE_HEAD}): before your next edit that changes behavior, read ${path}.`;
	return `${AGREED_PROCEDURE_HEAD}; also at ${path}):\n\n${text.trimEnd()}`;
}

const READERS = new Set(["cat", "sed", "head", "tail", "less", "more", "bat", "nl", "awk", "node", "bun", "python3", "python"]);

/** Whether a tool call reads the procedure itself: a read tool on a file named `file` (WRITING.md), or a shell command that prints one. */
export function readsProcedure(toolName: string, input: unknown, file: string = PROCEDURE_FILE): boolean {
	const names = (word: unknown): boolean => typeof word === "string" && (word === file || word.endsWith(`/${file}`));
	const args = (input ?? {}) as { path?: unknown; file_path?: unknown; command?: unknown };
	if (toolName === "read" || toolName === "Read") return names(args.path) || names(args.file_path);
	if (toolName.toLowerCase() !== "bash" || typeof args.command !== "string") return false;
	return simpleCommands(args.command).some((words) => READERS.has(words[0]?.split("/").pop() ?? "") && words.slice(1).some(names));
}

// ── A draft with an agreed list: its first touch hands the procedure over ──

/** The agreed list's file in a draft's folder (`agreed.md`), never the trusted procedure file (`AGREED.md`). */
export const AGREED_LIST_FILE = "agreed.md";
const DRAFT_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const DRAFT_DIR_MARKER = `${SPEC_REL}/drafts`;

/** Whether `root`'s draft `name` holds an agreed list (`agreed.md`). */
async function listedDraftAt(root: string, name: string, io: SpecIO): Promise<boolean> {
	if (!DRAFT_NAME_RE.test(name)) return false;
	try {
		return Boolean(await io.exists(join(root, SPEC_REL, "drafts", name, AGREED_LIST_FILE)));
	} catch {
		return false;
	}
}

/** Whether any draft at `root` holds an agreed list. */
async function anyListedDraftAt(root: string, io: SpecIO): Promise<boolean> {
	try {
		for (const name of await io.readDir(join(root, SPEC_REL, "drafts"))) if (await listedDraftAt(root, name, io)) return true;
	} catch {
		// No drafts folder there.
	}
	return false;
}

/** The project root and, unless the path names the drafts folder itself, the draft name a resolved path is under. */
function draftPathOf(path: string): { root: string; name?: string } | undefined {
	const at = path.indexOf(DRAFT_DIR_MARKER);
	if (at < 0) return undefined;
	const after = path.slice(at + DRAFT_DIR_MARKER.length);
	if (after !== "" && !after.startsWith("/")) return undefined;
	const root = path.slice(0, at).replace(/\/+$/, "") || "/";
	if (after === "" || after === "/") return { root };
	const rest = after.slice(1);
	const slash = rest.indexOf("/");
	const name = slash < 0 ? rest : rest.slice(0, slash);
	return DRAFT_NAME_RE.test(name) ? { root, name } : undefined;
}

async function draftTouchAtPath(path: string, io: SpecIO): Promise<boolean> {
	const found = draftPathOf(path);
	if (!found) return false;
	return found.name === undefined ? anyListedDraftAt(found.root, io) : listedDraftAt(found.root, found.name, io);
}

const resolvePath = (path: string, base: string): string => (path.startsWith("/") ? path : join(base, path));

/** The path portion of a shell word: a `--flag=value` keeps its value, redirections shed their marks. */
function pathWord(word: string): string {
	const bare = word.replace(/^[<>]+/, "");
	if (!bare.startsWith("-")) return bare;
	const eq = bare.indexOf("=");
	return eq > 0 && bare.startsWith("--") ? bare.slice(eq + 1) : bare;
}

const PATH_KEYS = new Set(["path", "file_path", "filepath", "file", "files", "paths", "dir", "dirs", "directory", "cwd", "root", "location", "target"]);
const PATTERN_KEYS = new Set(["pattern", "glob", "query"]);

/** Every string under a path-like key of a tool's input (pattern keys only when they name a draft path). */
function pathStringsOf(value: unknown, key = "", depth = 0): string[] {
	if (depth > 6) return [];
	if (typeof value === "string") return [value];
	if (Array.isArray(value)) return value.flatMap((v) => pathStringsOf(v, key, depth + 1));
	if (!value || typeof value !== "object") return [];
	const out: string[] = [];
	for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
		const lk = k.toLowerCase();
		if (PATH_KEYS.has(lk)) out.push(...pathStringsOf(v, k, depth + 1));
		else if (PATTERN_KEYS.has(lk)) for (const text of pathStringsOf(v, k, depth + 1)) if (text.includes(DRAFT_DIR_MARKER)) out.push(text);
	}
	return out;
}

/** Shell commands that read or list what they name; the draft tool is read separately. */
const DRAFT_READERS = new Set(["cat", "ls", "find", "grep", "egrep", "fgrep", "rg", "sed", "head", "tail", "less", "more", "bat", "nl", "awk", "tree", "fd", "stat", "wc", "diff", "cmp", "file", "realpath", "git", "test", "["]);
const GREP_LIKE = new Set(["grep", "egrep", "fgrep", "rg"]);

/** The path words of a simple shell command when it reads or lists, else none. */
function readerWords(words: readonly string[]): string[] {
	let i = 0;
	while (i < words.length && (/^[A-Za-z_]\w*=/.test(words[i]!) || ["exec", "command", "time", "env"].includes(words[i]!))) i++;
	if (i >= words.length) return [];
	const program = words[i]!.split("/").pop() ?? "";
	if (!DRAFT_READERS.has(program)) return [];
	const args = words.slice(i + 1);
	const grepLike = GREP_LIKE.has(program);
	const scriptFirst = program === "sed" || program === "awk";
	const out: string[] = [];
	let sawPattern = !grepLike && !scriptFirst;
	let skipNext = false;
	for (const word of args) {
		if (skipNext) {
			skipNext = false;
			continue;
		}
		if (word.startsWith("-")) {
			if ((grepLike || scriptFirst) && ["-e", "-f", "--regexp", "--file", "--expression"].includes(word)) skipNext = true;
			continue;
		}
		if (!sawPattern) {
			sawPattern = true;
			continue;
		}
		out.push(word);
	}
	return out;
}

const DRAFT_VALUE_FLAGS = new Set(["root", "draft", "id", "by", "verification", "commit", "decision", "from-align", "share-results", "prior", "path", "log", "test", "meta", "file", "plan", "own-base", "against", "base", "purpose", "days", "approved", "from", "ours", "theirs", "at", "source"]);
const DRAFT_PROJECT_WIDE = new Set(["drafts", "land", "recover", "prune", "migrate"]);

/** One draft-tool run's target: its draft names (or the whole project), and its `--root` when given. */
function draftRunTarget(run: { verb: string; args: string[] }): { names: string[]; whole: boolean; root?: string } {
	const names: string[] = [];
	const positional: string[] = [];
	let root: string | undefined;
	let draftsFlag = false;
	for (let i = 0; i < run.args.length; i++) {
		const word = run.args[i]!;
		if (!word.startsWith("--")) {
			positional.push(word);
			continue;
		}
		const eq = word.indexOf("=");
		const flag = eq > 0 ? word.slice(2, eq) : word.slice(2);
		let value = eq > 0 ? word.slice(eq + 1) : undefined;
		if (DRAFT_VALUE_FLAGS.has(flag)) {
			if (value === undefined) value = run.args[++i];
			if (flag === "root") root = value;
			else if (flag === "draft" && value) names.push(value);
		} else if (flag === "drafts") draftsFlag = true;
	}
	if (!names.length && positional.length && !["land", "drafts", "recover", "prune", "migrate", "merge-manifest", "merge-claims"].includes(run.verb)) names.push(positional[0]!);
	const whole = !names.length && (draftsFlag || DRAFT_PROJECT_WIDE.has(run.verb));
	return { names, whole, ...(root !== undefined ? { root } : {}) };
}

async function bashTouchesListedDraft(command: string, cwd: string, io: SpecIO): Promise<boolean> {
	const dirs = [...new Set([cwd, ...commandDirs(command, cwd)])];
	const pathTouches = async (word: string): Promise<boolean> => {
		const token = pathWord(word);
		if (!token || token.startsWith("-")) return false;
		for (const base of dirs) {
			const resolved = resolvePath(token, base);
			if (resolved.includes(DRAFT_DIR_MARKER) && (await draftTouchAtPath(resolved, io))) return true;
		}
		return false;
	};
	for (const run of draftToolRuns(command)) {
		const target = draftRunTarget(run);
		const roots = target.root ? dirs.map((base) => resolvePath(target.root!, base)) : dirs;
		for (const root of [...new Set(roots)]) {
			if (target.names.length) {
				for (const name of target.names) if (await listedDraftAt(root, name, io)) return true;
			} else if (target.whole && (await anyListedDraftAt(root, io))) return true;
		}
	}
	for (const words of simpleCommands(command)) {
		for (const word of readerWords(words)) if (await pathTouches(word)) return true;
	}
	return false;
}

/** Whether a tool call touches a draft holding an agreed list: its files by path, or the draft tool or spec tool on it. */
export async function touchesListedDraft(call: Pick<CensusCall, "cwd" | "toolName" | "input">, io: SpecIO = localIO): Promise<boolean> {
	const input = (call.input ?? {}) as Record<string, unknown>;
	if (call.toolName.toLowerCase() === "bash") return typeof input.command === "string" ? bashTouchesListedDraft(input.command, call.cwd, io) : false;
	if (call.toolName === SPEC_TOOL_NAME && typeof input.draft === "string" && input.draft) {
		const root = typeof input.root === "string" && input.root ? resolvePath(input.root, call.cwd) : call.cwd;
		if (await listedDraftAt(root, input.draft, io)) return true;
	}
	for (const token of pathStringsOf(call.input)) {
		const resolved = resolvePath(token, call.cwd);
		if (resolved.includes(DRAFT_DIR_MARKER) && (await draftTouchAtPath(resolved, io))) return true;
	}
	return false;
}

/**
 * Whether a pi session branch shows the procedure told since its last compaction: a hand-over in a tool
 * result, or a call that read it. What a reopened session restores; a compaction starts it afresh.
 */
export function procedureToldIn(branch: readonly unknown[], file: string = PROCEDURE_FILE): boolean {
	const head = file === AGREED_PROCEDURE_FILE ? AGREED_PROCEDURE_HEAD : PROCEDURE_HEAD;
	let told = false;
	for (const entry of branch) {
		const e = entry as { type?: string; message?: { role?: string; content?: unknown } };
		if (e.type === "compaction") told = false;
		if (e.type !== "message" || !Array.isArray(e.message?.content)) continue;
		for (const part of e.message.content as { type?: string; text?: unknown; name?: unknown; arguments?: unknown }[]) {
			if (e.message.role === "toolResult" && part?.type === "text" && typeof part.text === "string" && part.text.includes(head)) told = true;
			if (e.message.role === "assistant" && part?.type === "toolCall" && typeof part.name === "string" && readsProcedure(part.name, part.arguments, file)) told = true;
		}
	}
	return told;
}

/**
 * The digest for the files new since the last look, or undefined when there is nothing to say: a first
 * in-boundary change, a new file in the boundary or mapped by a claim, or a new file outside the boundary
 * that no claim maps (it may still change behavior).
 */
export function digest(v: CensusView, fresh: readonly string[], state: Pick<CensusState, "reported" | "said">, hasDraft: boolean): string | undefined {
	return digestSaying(v, fresh, state, hasDraft).text;
}

/**
 * The digest and what it printed of the once-per-session lines (`said`, the next state's). Each file in
 * `New:` names at most NEW_ID_CAP §, at most FILE_CAP files; the No draft line prints once.
 */
export function digestSaying(v: CensusView, fresh: readonly string[], state: Pick<CensusState, "reported" | "said">, hasDraft: boolean): { text?: string; said: CensusSaid } {
	const said: CensusSaid = { ...state.said };
	const inBoundary = new Map<string, string>();
	for (const e of v.claimed) inBoundary.set(e.path, capped(e.claims, NEW_ID_CAP));
	for (const p of v.unclaimed ?? []) inBoundary.set(p, "unclaimed");
	for (const e of v.mappedOutside) inBoundary.set(e.path, `outside the boundary, mapped by ${capped(e.claims, NEW_ID_CAP)}`);
	const freshIn = fresh.filter((p) => inBoundary.has(p));
	const first = !state.reported && inBoundary.size > 0;
	// Outside the boundary and no claim maps it: the spec's own files never count.
	const unmapped = fresh.filter((p) => v.outside?.includes(p) && !inBoundary.has(p) && !p.startsWith(".sova/"));
	if (!first && !freshIn.length && !unmapped.length) return { said: state.said ?? {} };
	const unclaimed = v.unclaimed?.length ?? 0;
	const lines = [
		`${DIGEST_TAG} ${v.claimed.length + unclaimed} changed file(s) in the boundary, ${unclaimed} unclaimed` +
			(v.mappedOutside.length ? `; ${v.mappedOutside.length} mapped outside the boundary.` : "."),
	];
	if (!hasDraft && inBoundary.size && !said.noDraft) {
		lines.push(NO_DRAFT_NOTE);
		said.noDraft = true;
	}
	if (freshIn.length) {
		const shown = freshIn.slice(0, FILE_CAP).map((p) => `${p} → ${inBoundary.get(p)}`);
		lines.push(`New: ${shown.join("; ")}${freshIn.length > FILE_CAP ? ` (+${freshIn.length - FILE_CAP} more)` : ""}`);
	}
	if (unmapped.length) lines.push(unmappedNote(unmapped));
	return { text: lines.join("\n"), said };
}

/**
 * The session's own files the census maps (`fresh`, plus earlier ones it still lists), by path, with
 * their §; [] for one in the boundary no claim maps. A file the census no longer lists drops out.
 */
export function landedFrom(v: CensusView, fresh: readonly string[], prior: CensusState["landed"]): CensusState["landed"] {
	const mapped = new Map<string, string[]>();
	for (const e of v.claimed) mapped.set(e.path, e.claims);
	for (const p of v.unclaimed ?? []) mapped.set(p, []);
	for (const e of v.mappedOutside) mapped.set(e.path, e.claims);
	const out: Record<string, string[]> = {};
	for (const p of new Set([...Object.keys(prior ?? {}), ...fresh])) {
		const claims = mapped.get(p);
		if (claims) out[p] = [...claims];
	}
	return Object.keys(out).length ? out : undefined;
}

export const LANDED_PREFIX = "Spec: this worker's changes landed in ";
const LANDED_ID_CAP = 5;
const LANDED_FILE_CAP = 3;

/** A finished worker's one line: the § its own changes landed in, then its unclaimed files; undefined when none landed. */
export function landedLine(states: Iterable<CensusState | undefined>): string | undefined {
	const ids: string[] = [], unclaimed: string[] = [];
	for (const s of states)
		for (const [p, claims] of Object.entries(s?.landed ?? {})) {
			if (!claims.length && !unclaimed.includes(p)) unclaimed.push(p);
			for (const id of claims) if (!ids.includes(id)) ids.push(id);
		}
	if (!ids.length && !unclaimed.length) return undefined;
	return `${LANDED_PREFIX}${ids.length ? capped(ids, LANDED_ID_CAP) : "no claim"}${unclaimed.length ? `; unclaimed: ${capped(unclaimed, LANDED_FILE_CAP)}` : ""}`;
}

/**
 * landedLine over a worker's census state file: `{ census?, censuses? }` (a Claude Code worker's hook
 * state, a pi worker's spec-worker file). Missing or unreadable: undefined.
 */
export function readLandedLine(file: string): string | undefined {
	try {
		const value = JSON.parse(readFileSync(file, "utf8")) as { census?: CensusState; censuses?: Record<string, CensusState> };
		const trees: Record<string, CensusState> = { ...value?.censuses };
		if (value?.census?.top && !trees[value.census.top]) trees[value.census.top] = value.census;
		return landedLine(Object.values(trees));
	} catch {
		return undefined;
	}
}

const SPEC_ID = /§[a-z][a-z-]*(?:\.[a-z][a-z-]*)?\/[a-z][a-z-]*/g;
const READ_VALUE_FLAGS = new Set(["--root", "--spec", "--budget", "--cursor"]);

/**
 * The § shell commands ran `sova-spec.mjs read` on, by literal id; a read of a `$` reference (a loop's
 * variable) counts every § the command spells.
 */
export function specReads(commands: readonly string[]): string[] {
	const ids = new Set<string>();
	for (const command of commands)
		for (const words of simpleCommands(command)) {
			const at = words.findIndex((w) => /(?:^|\/)sova-spec\.mjs$/.test(w));
			if (at < 0 || words[at + 1] !== "read") continue;
			let arg: string | undefined;
			for (let i = at + 2; i < words.length && arg === undefined; i++) {
				if (READ_VALUE_FLAGS.has(words[i]!)) i++;
				else if (!words[i]!.startsWith("--")) arg = words[i];
			}
			if (arg?.startsWith("§")) ids.add(arg);
			else if (arg?.includes("$")) for (const m of command.matchAll(SPEC_ID)) ids.add(m[0]);
		}
	return [...ids].sort();
}

/** The ranked parts of a `census --changed --related --json`: each foreign touched § in rank order, with the files it lands in. */
export interface RankedView {
	/** relevance: score over fan-in (the spec tools' census rank); a census without it reads as its score. */
	rank: { id: string; score: number; relevance: number; stale: string[]; files: string[]; part?: string; parts?: string[] }[];
}
export function parseRanked(stdout: string): RankedView | undefined {
	let out: { exit?: unknown; census?: { rank?: unknown; touched?: unknown } | null };
	try {
		out = JSON.parse(stdout);
	} catch {
		return undefined;
	}
	const c = out?.census;
	if (out?.exit === 2 || !c || !Array.isArray(c.rank) || !Array.isArray(c.touched)) return undefined;
	const files = new Map<string, string[]>();
	for (const t of c.touched as { id?: unknown; files?: unknown }[]) if (typeof t?.id === "string" && Array.isArray(t.files)) files.set(t.id, t.files as string[]);
	return {
		rank: (c.rank as { id?: unknown; score?: unknown; relevance?: unknown; stale?: unknown; files?: unknown; part?: unknown; parts?: unknown }[])
			.filter((r) => typeof r?.id === "string")
			.map((r) => {
				const score = typeof r.score === "number" ? r.score : 0;
				// A split topic's row carries the files its touched parts land in, and those parts.
				return { id: r.id as string, score, relevance: typeof r.relevance === "number" ? r.relevance : score, stale: Array.isArray(r.stale) ? (r.stale as string[]) : [],
					files: Array.isArray(r.files) ? (r.files as string[]) : files.get(r.id as string) ?? [],
					...(typeof r.part === "string" ? { part: r.part } : {}), ...(Array.isArray(r.parts) ? { parts: r.parts as string[] } : {}) };
			}),
	};
}

export const UNREAD_PREFIX = "Unread § your change landed in: ";
const READ_FIRST = 10, READ_FIRST_RELEVANCE = 0.036;

/**
 * The unread line over the ranked census, the session's own files and its reads: the landed foreign §
 * in rank order, at most 10 marked read first (relevance ≥ 0.036 or a stale literal), the rest left, uncounted, to the command that lists them.
 * A split topic is one entry, its best part named; reading it or any of its touched parts reads it. → {key, text?}:
 * key is the landed set (unreadSaid); no text when none landed or every one was read.
 */
export function unreadLine(v: RankedView, own: ReadonlySet<string>, read: ReadonlySet<string>, command = "census --changed --related"): { key: string; text?: string } {
	const landed = v.rank.filter((r) => r.files.some((f) => own.has(f)));
	const key = landed.map((r) => r.id).sort().join(",");
	const unread = landed.filter((r) => !read.has(r.id) && !r.parts?.some((p) => read.has(p)));
	if (!unread.length) return { key };
	const first = unread.filter((r) => r.relevance >= READ_FIRST_RELEVANCE || r.stale.length).slice(0, READ_FIRST);
	const more = unread.length > first.length;
	const shown = (r: RankedView["rank"][number]) => {
		const notes = [...(r.part ? [`best part ${r.part}`] : []), ...(r.stale.length ? [`still states ${r.stale.join(", ")}`] : [])];
		return notes.length ? `${r.id} (${notes.join("; ")})` : r.id;
	};
	const rest = !first.length ? `none read first; lower-ranked: ${command}` : more ? `; lower-ranked: ${command}` : "";
	return { key, text: `${DIGEST_TAG} ${UNREAD_PREFIX}${first.length ? `read first ${first.map(shown).join(", ")}` : ""}${rest}` };
}

/** The census the unread line came from, as a shell command printing every § it lists (human output: --json dropped). */
function unreadCommand(args: string[]): string {
	const q = (a: string) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, "'\\''")}'`);
	return `node "$core/sova-spec.mjs" ${args.filter((a) => a !== "--json").map(q).join(" ")}`;
}

/**
 * The first call after the session's last edit: run the ranked census once and say the unread line,
 * unless the landed set is the one last weighed. Clears unreadDue either way.
 */
async function unreadStep(next: CensusState, call: CensusCall, view: GitView, core: string, io: SpecIO): Promise<{ state: CensusState; result: CensusResult }> {
	next.unreadDue = false;
	const root = await findSpecRoot(call.cwd, (p) => io.exists(p));
	const tool = join(core, "sova-spec.mjs");
	if (!root || !next.landed || !(await io.exists(tool))) return { state: next, result: {} };
	const own = new Set(Object.keys(next.landed));
	for (const p of foreignUnder(next, view.top, root)) own.delete(p);
	if (!own.size) return { state: next, result: {} };
	const spec = await pickDraft(root, call.commands ?? [], call.sessionStart, io);
	const run = async (draft?: string) => {
		const args = [tool, "census", "--changed", "--related", "--json", "--root", root, ...(next.base ? ["--base", next.base] : []), ...(next.ownBases ?? []).flatMap((rev) => ["--own-base", rev]), ...(draft ? ["--spec", draft] : [])];
		const r = await io.exec("node", args, { cwd: root, timeout: TOOL_TIMEOUT_MS, signal: call.signal });
		return { view: parseRanked(r.stdout), r, args };
	};
	let r = await run(spec);
	if (!r.view && spec) r = await run(); // an unreadable draft: the current spec still maps the files
	if (!r.view) return failed(next, r.r.stdout.trim() ? "unusable census output" : `the census produced no output (${silentCause(r.r)})`);
	const line = unreadLine(r.view, own, new Set(next.readIds ?? []), unreadCommand(r.args.slice(1)));
	if (line.key === next.unreadSaid) return { state: next, result: {} };
	next.unreadSaid = line.key;
	return { state: next, result: line.text ? { text: line.text } : {} };
}

/** The env var naming the file a worker's census state goes to, for its parent's landed line. */
export const LANDED_FILE_ENV = "SOVA_SPEC_LANDED_FILE";

/** The census state, by tree, where the parent reads it (readLandedLine); a write that fails is skipped. */
export function writeLanded(file: string | undefined, censuses: Record<string, CensusState>): void {
	if (!file) return;
	try {
		mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
		const tmp = `${file}.${process.pid}.tmp`;
		writeFileSync(tmp, JSON.stringify({ censuses }), { mode: 0o600 });
		renameSync(tmp, file);
	} catch { /* the parent gets no line; the worker is never stopped */ }
}

/** A git-top-relative path as the spec root sees it, or undefined outside the root. */
function underRoot(top: string, root: string, path: string): string | undefined {
	const rel = relative(top, root);
	if (!rel) return path;
	return path.startsWith(`${rel}/`) ? path.slice(rel.length + 1) : undefined;
}

/**
 * One step of the census: look at the tree, and when paths are new since `state`, run the census and
 * return the digest. Spec files Git holds in conflict (the manifest, claim files) are reported once per
 * conflict, first, with the sanctioned command and the one recovery. Returns the next state (a new object); never throws or rejects.
 */
export async function censusStep(state: CensusState, call: CensusCall, core: string, io: SpecIO = localIO): Promise<{ state: CensusState; result: CensusResult }> {
	const seen: { view?: GitView } = {};
	const step0 = await censusDelta(state, call, core, io, seen);
	const step = await withLayoutProbe(step0, seen.view, call, core, io);
	const manifest = manifestConflict(seen.view), claims = claimsConflicts(seen.view);
	if ((!manifest && !claims.length) || !seen.view) return step.state.conflict ? { state: { ...step.state, conflict: false }, result: step.result } : step;
	if (step.state.conflict) return step;
	const top = seen.view.top;
	const rebasing = await rebaseUnderway(top, io, call.signal).catch(() => false);
	let note: string;
	if (rebasing) {
		const files = [...(manifest ? [manifest] : []), ...claims];
		note = `${DIGEST_TAG} ${capped(files, FILE_CAP)} ${files.length === 1 ? "is" : "are"} in conflict. ${REBASE_CONFLICT_NOTE}`;
	} else {
		const branch = (await defaultBranch(top, io).catch(() => undefined)) ?? "master";
		const [attr, driver] = claims.length ? await claimsDriverState(top, claims[0]!, io, call.signal).catch((): [boolean, boolean] => [true, true]) : [true, true];
		const setup = attr && driver ? undefined : claimsDriverSetup(core, specDirOf(claims[0]!), attr, driver);
		// The spec's layout as committed at HEAD, through the core (the working tree's copy may hold conflict markers).
		const specDir = specDirOf(manifest ?? claims[0]!);
		const layout = await layoutAt(join(top, specDir === SPEC_REL ? "" : specDir.slice(0, -SPEC_REL.length - 1)), "HEAD", core, io, call.signal);
		note = specConflictNote(top, { manifest, claims, ...(layout ? { layout } : {}) }, core, branch, setup);
	}
	return { state: { ...step.state, conflict: true }, result: { ...step.result, text: step.result.text ? `${note}\n${step.result.text}` : note } };
}

/**
 * After every merge (each time HEAD moves, and at the first look), whether the spec now holds records both ways: in
 * the one records list and in per-area `claims/**\/*.json` files. No spec tool reads such a spec, so the note gives the
 * one command that finishes it, once per HEAD, from the core's own refusal (`records`). Never throws.
 */
async function withLayoutProbe(step: { state: CensusState; result: CensusResult }, view: GitView | undefined, call: CensusCall, core: string, io: SpecIO): Promise<{ state: CensusState; result: CensusResult }> {
	if (!view || step.state.layoutHead === view.head) return step;
	const state = { ...step.state, layoutHead: view.head };
	try {
		const root = await findSpecRoot(call.cwd, (p) => io.exists(p));
		const mixed = root ? await mixedLayout(root, core, io, call.signal) : false;
		if (!root || !mixed) return { state, result: step.result };
		// The core's refusal names the one command (merge-manifest while a merge is in progress, else migrate).
		const note = `${DIGEST_TAG} ${mixed.replace(/sova-spec-draft\.mjs /g, `node "${join(core, "sova-spec-draft.mjs")}" `)}`;
		return { state, result: { ...step.result, text: step.result.text ? `${note}\n${step.result.text}` : note } };
	} catch {
		return { state, result: step.result };
	}
}

/** The core's `records` reading of the spec at `root` (at `at`, a revision, when given), or undefined when it can't run. */
async function recordsOf(root: string, core: string, io: SpecIO, signal?: AbortSignal, at?: string): Promise<{ layout?: unknown; findings?: { code?: string; message?: string }[] } | undefined> {
	const tool = join(core, "sova-spec.mjs");
	if (!(await io.exists(tool))) return undefined;
	const r = await io.exec("node", [tool, "records", "--root", root, ...(at ? ["--at", at] : []), "--json"], { cwd: root, timeout: TOOL_TIMEOUT_MS, signal });
	try { return JSON.parse(r.stdout); } catch { return undefined; }
}
/** The spec's record layout at a revision (1 or 2), or undefined when the core can't say. */
export async function layoutAt(root: string, at: string, core: string, io: SpecIO = localIO, signal?: AbortSignal): Promise<1 | 2 | undefined> {
	const out = await recordsOf(root, core, io, signal, at).catch(() => undefined);
	return out?.layout === 2 ? 2 : out?.layout === 1 ? 1 : undefined;
}
/** Whether the spec at `root` mixes both record layouts: the core's refusal (it names the fix), or false. */
export async function mixedLayout(root: string, core: string, io: SpecIO = localIO, signal?: AbortSignal): Promise<string | false> {
	const out = await recordsOf(root, core, io, signal).catch(() => undefined);
	return out?.findings?.find((f) => f.code === "layout-mixed")?.message ?? false;
}

async function censusDelta(state: CensusState, call: CensusCall, core: string, io: SpecIO, seen: { view?: GitView }): Promise<{ state: CensusState; result: CensusResult }> {
	const next: CensusState = { ...state, known: [...state.known], orphans: [...new Set([...(state.orphans ?? []), ...(call.orphansSaid ?? [])])] };
	try {
		const view = await gitView(call.cwd, io, call.signal);
		if (!view) {
			if (!state.top) return { state, result: {} };
			return failed(next, "Git view unavailable");
		}
		seen.view = view;
		if (next.top !== view.top) {
			// First look at this tree: its current changes are the baseline, not the task's.
			const main = await defaultBranch(view.top, io);
			const tip = main ? (await io.exec("git", ["rev-parse", "--verify", "-q", `refs/heads/${main}`], { cwd: view.top, timeout: TOOL_TIMEOUT_MS })).stdout.trim() : "";
			const ownBases = await ownBasesFor(view.top, view.head, tip || undefined, io);
			Object.assign(next, freshCensusState(), { base: view.head, top: view.top, known: Object.keys(view.files), last: lookOf(view), ...(ownBases.length ? { ownBases } : {}) });
			delete next.said;
			delete next.foreign;
			delete next.landed;
			return { state: next, result: {} };
		}
		next.last = lookOf(view);
		const known = new Set(next.known);
		const fresh: string[] = [];
		const see = (p: string) => {
			if (p && !known.has(p)) {
				known.add(p);
				fresh.push(p);
			}
		};
		// Another process's file this call changed again is the session's own from now on.
		const foreign = { ...next.foreign };
		for (const [p, mtime] of Object.entries(foreign))
			if (view.files[p] !== undefined && view.files[p] !== mtime) {
				delete foreign[p];
				fresh.push(p);
			}
		if (Object.keys(foreign).length) next.foreign = foreign;
		else delete next.foreign;
		for (const p of Object.keys(view.files)) see(p);
		if (next.base && view.head && view.head !== next.base) {
			// Committed work leaves `git status`: what the commits since the base changed counts too.
			const diff = await io.exec("git", ["diff", "--name-only", "-z", next.base, view.head], { cwd: view.top, timeout: TOOL_TIMEOUT_MS, signal: call.signal });
			if (diff.code === 0) for (const p of diff.stdout.split("\0")) see(p);
		}
		// The § this session read so far, by its shell commands (unreadLine).
		const command = call.toolName.toLowerCase() === "bash" ? (call.input as { command?: unknown } | undefined)?.command : undefined;
		const reads = specReads([...(call.commands ?? []), ...(typeof command === "string" ? [command] : [])]);
		if (reads.some((id) => !next.readIds?.includes(id))) next.readIds = [...new Set([...(next.readIds ?? []), ...reads])].sort();
		// An edit: a path new, changed or gone since the last look, never one another process changed between calls.
		const before = state.last?.files ?? {};
		const edited = fresh.length > 0 || Object.keys({ ...before, ...view.files }).some((p) => before[p] !== view.files[p] && !(p in foreign));
		if (edited) next.unreadDue = true;
		else if (next.unreadDue) return await unreadStep(next, call, view, core, io);
		if (!fresh.length) return { state: next, result: {} };
		next.known.push(...fresh.filter((p) => !next.known.includes(p)));
		// A bash call that ran the census itself already shows it: no note, but what it changed still lands.
		const handRun = ranCensus(call.toolName, call.input);
		const root = await findSpecRoot(call.cwd, (p) => io.exists(p));
		const tool = join(core, "sova-spec.mjs");
		if (!root) return { state: next, result: {} };
		if (!(await io.exists(tool))) return handRun ? { state: next, result: {} } : failed(next, "trusted census unavailable");
		const census = async (spec?: string) => {
			const own = (next.ownBases ?? []).flatMap((rev) => ["--own-base", rev]);
			const args = [tool, "census", "--changed", "--json", "--root", root, ...(next.base ? ["--base", next.base] : []), ...own, ...(spec ? ["--spec", spec] : [])];
			const r = await io.exec("node", args, { cwd: root, timeout: TOOL_TIMEOUT_MS, signal: call.signal });
			let incomplete: string | undefined;
			try {
				const out = JSON.parse(r.stdout);
				if (out.complete === false || out.census?.draftScan?.complete === false) incomplete = Array.isArray(out.incomplete) ? out.incomplete.join(", ") : "partial draft scan";
			} catch { /* unusable output is reported below */ }
			return { view: parseCensus(r.stdout), ran: r.stdout.trim() !== "", incomplete, silent: silentCause(r) };
		};
		const spec = await pickDraft(root, call.commands ?? [], call.sessionStart, io);
		let r = await census(spec);
		if (!r.view && spec) r = await census(); // an unreadable draft: the current spec still maps the files
		const freshRel = fresh.map((p) => underRoot(view.top, root, p)).filter((p): p is string => p !== undefined);
		const own = r.view && withoutPaths(r.view, foreignUnder(next, view.top, root));
		if (own) {
			const landed = landedFrom(own, freshRel, next.landed);
			if (landed) next.landed = landed;
			else delete next.landed;
		}
		if (handRun) return { state: next, result: {} };
		if (!r.ran || !r.view || !own) return failed(next, !r.ran ? `the census produced no output (${r.silent})` : "unusable census output");
		const orphans = (r.view.orphanedEvidence ?? []).filter((e) => !next.orphans?.includes(e.commit));
		const { text: said, said: printed } = digestSaying(own, freshRel, next, Boolean(spec));
		if (said) {
			next.reported = true;
			next.said = printed;
		}
		if (orphans.length) next.orphans = [...(next.orphans ?? []), ...orphans.map((e) => e.commit)];
		const text = [orphans.length ? orphanNote(orphans) : undefined, said].filter(Boolean).join("\n");
		if (r.incomplete) {
			const fail = failed(next, r.incomplete);
			return { state: fail.state, result: { ...(text ? { text } : {}), ...fail.result } };
		}
		delete next.failSaid;
		return { state: next, result: text ? { text } : {} };
	} catch (error) {
		return failed(next, error instanceof Error ? error.message : String(error));
	}
}

/** A census that couldn't run: its line, unless this cause was already said in this tree since the last census that ran. */
/** A step whose text the caller discards (a baseline): a failure it hit stays unsaid, so the next shown step says it. */
export async function silentCensusStep(state: CensusState, call: CensusCall, core: string, io: SpecIO = localIO): Promise<CensusState> {
	const step = await censusStep(state, call, core, io);
	if (!step.result.failure) return step.state;
	const { failSaid: _, ...rest } = step.state;
	return state.failSaid ? { ...rest, failSaid: state.failSaid } : rest;
}

const lookOf = (view: GitView): NonNullable<CensusState["last"]> => ({ head: view.head, files: { ...view.files } });

/**
 * Before a call: what changed in a tree the session already knows since its last look there changed
 * between the session's calls (another process sharing the tree, a worker, an editor). It is taken in
 * silently: known, so never new, and recorded as foreign, so no count or line of a later note has it.
 * A path the session itself changed before stays its own. Never throws; a tree not yet seen is left to
 * the baseline.
 */
export async function settleCensus(state: CensusState, cwd: string, io: SpecIO = localIO, signal?: AbortSignal): Promise<CensusState> {
	try {
		if (!state.top) return state;
		const view = await gitView(cwd, io, signal);
		if (!view || view.top !== state.top) return state;
		const next: CensusState = { ...state, known: [...state.known], last: lookOf(view) };
		// An older state file has no last look: from here on it does.
		if (!state.last) return next;
		const known = new Set(next.known);
		const foreign = { ...state.foreign };
		const take = (p: string, mtime: number) => {
			if (!p) return;
			if (!known.has(p)) {
				known.add(p);
				next.known.push(p);
				foreign[p] = mtime;
			} else if (p in foreign) foreign[p] = mtime;
		};
		for (const [p, mtime] of Object.entries(view.files)) if (state.last.files[p] !== mtime) take(p, mtime);
		if (state.last.head && view.head && view.head !== state.last.head) {
			const diff = await io.exec("git", ["diff", "--name-only", "-z", state.last.head, view.head], { cwd: view.top, timeout: TOOL_TIMEOUT_MS, signal });
			if (diff.code === 0) for (const p of diff.stdout.split("\0")) take(p, view.files[p] ?? 0);
		}
		if (Object.keys(foreign).length) next.foreign = foreign;
		return next;
	} catch {
		return state;
	}
}

/** The foreign paths of a tree's census state, relative to the spec root. */
function foreignUnder(state: CensusState, top: string, root: string): Set<string> {
	return new Set(Object.keys(state.foreign ?? {}).map((p) => underRoot(top, root, p)).filter((p): p is string => p !== undefined));
}

/** A census view without these paths: what changed between the session's calls never reaches a note. */
export function withoutPaths(v: CensusView, drop: ReadonlySet<string>): CensusView {
	if (!drop.size) return v;
	const keep = (p: string) => !drop.has(p);
	return {
		...v,
		claimed: v.claimed.filter((e) => keep(e.path)),
		unclaimed: v.unclaimed && v.unclaimed.filter(keep),
		mappedOutside: v.mappedOutside.filter((e) => keep(e.path)),
		outside: v.outside && v.outside.filter(keep),
	};
}

/** Why a census printed nothing: the first error line on its stderr (else its first line), else a timeout or its exit status. */
export function silentCause(r: { code: number; stderr?: string; timedOut?: boolean }): string {
	const lines = (r.stderr ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
	const line = lines.find((l) => /\berror\b|not trusted|untrusted|denied|fatal|cannot|can't/i.test(l)) ?? lines[0];
	if (line) return line.length > 200 ? `${line.slice(0, 199)}…` : line;
	return r.timedOut ? `timed out after ${TOOL_TIMEOUT_MS / 1000} s` : `exit ${r.code}`;
}

function failed(next: CensusState, why: string): { state: CensusState; result: CensusResult } {
	if (next.failSaid?.includes(why)) return { state: next, result: {} };
	return { state: { ...next, failSaid: [...(next.failSaid ?? []), why] }, result: { failure: failureNote(why) } };
}

/**
 * pi tools that cannot write the repository, by exact name: the census neither looks nor moves its
 * baseline after them, so the next call that can write reports every change since. Bash is never here.
 */
export const CENSUS_SKIP_TOOLS: ReadonlySet<string> = new Set([
	"read", "grep", "find", "ls", "align", SPEC_TOOL_NAME,
	"agent_list", "agent_models", "agent_transcript", "agent_wait", "team_list", "team_inbox", "team_roster",
	"link_inbox", "link_members", "link_offers",
]);

/** The directories a tool call writes in: a shell command's (commandDirs), an edit's file's, and the cwd. */
export function callDirs(call: Pick<CensusCall, "cwd" | "toolName" | "input">): string[] {
	const tool = call.toolName.toLowerCase();
	const input = call.input as { command?: unknown; path?: unknown; file_path?: unknown } | undefined;
	const dirs = [call.cwd];
	if (tool === "bash" && typeof input?.command === "string") dirs.push(...commandDirs(input.command, call.cwd));
	const file = typeof input?.path === "string" ? input.path : typeof input?.file_path === "string" ? input.file_path : undefined;
	if (file && tool !== "bash" && tool !== "read") dirs.push(dirname(file.startsWith("/") ? file : join(call.cwd, file)));
	return [...new Set(dirs)];
}

/**
 * One session's census in one process, per work tree: each tree a call writes in (callDirs) has its own
 * state, its baseline taken before the call first touches it (`before`), so a parent editing a worktree
 * by bash (`cd <wt> && …`) gets that tree's digest (F6). Calls are serialized, so parallel tool results
 * can't both report the same change.
 */
export class CensusHook {
	private states = new Map<string, CensusState>();
	/** Calls between their before and after: while one runs, what changes may be its own, so nothing is settled. */
	private open = 0;
	/** The ids of the open calls that carried one: a call that never ran is closed by id (close). */
	private pending = new Set<string>();
	private chain: Promise<unknown> = Promise.resolve();
	private readonly io: SpecIO;
	private readonly core: () => string;
	/** A worker's hand-over leads with the procedure's Workers section. */
	private readonly worker: () => boolean;
	/** The writing procedure is told in this session (since its last compaction): handed over, or read by the agent. */
	private told = false;
	/** The same for the agreed list's procedure, which only a chat is handed. */
	private agreedTold = false;

	private readonly endReview: () => boolean;

	constructor(options: { io?: SpecIO; core: () => string; worker?: boolean | (() => boolean); endReview?: () => boolean }) {
		this.io = options.io ?? localIO;
		this.core = options.core;
		const worker = options.worker;
		this.worker = typeof worker === "function" ? worker : () => worker === true;
		this.endReview = options.endReview ?? (() => true);
	}

	/** A new session (or a switch to another): nothing seen yet; `told` and `agreedTold` are what its history shows (procedureToldIn, per file). */
	reset(told = false, agreedTold = false): void {
		this.states = new Map();
		this.open = 0;
		this.pending.clear();
		this.told = told;
		this.agreedTold = agreedTold;
	}

	/** A compaction: the procedure is handed over again at the next moment, even if it was told before. */
	rearmProcedure(): void {
		this.told = false;
		this.agreedTold = false;
	}

	/** The procedure counts as told: the agent opened it itself. */
	markProcedure(): void {
		this.told = true;
	}

	/**
	 * The hand-over, once: what the session hasn't been told yet (and from now on it has), else undefined. The
	 * writing procedure, then, for a chat and never a worker, the agreed list's.
	 */
	async takeProcedure(): Promise<string | undefined> {
		const worker = this.worker();
		const writing = !this.told;
		const agreed = !this.agreedTold && !worker;
		if (!writing && !agreed) return undefined;
		this.told = true;
		if (agreed) this.agreedTold = true;
		const core = this.core();
		const read = (path: string) =>
			Promise.resolve()
				.then(() => this.io.readFile(path))
				.catch(() => undefined);
		const notes: string[] = [];
		if (writing) {
			const text = await read(procedurePath(core));
			notes.push(procedureNote(core, worker, () => text));
		}
		if (agreed) {
			const text = await read(agreedProcedurePath(core));
			const off = "End review is off on this computer: do not run the end check and do not show a differences card; compare affected promises with the code through `spec_review` instead. The agreed list (including A small change is one line), first wording, worker hand-out and worker reports still run.";
			if (text !== undefined && text.trim()) notes.push(agreedProcedureNote(core, `${this.endReview() ? "" : `${off}\n\n`}${text}`));
			else notes.push(`${agreedProcedureNote(core, text)}${this.endReview() ? "" : ` ${off}`}`);
		}
		return notes.join("\n\n");
	}

	/** Each work tree's census state, by top: what a worker's landed line is read from. */
	snapshot(): Record<string, CensusState> {
		return Object.fromEntries(this.states);
	}

	/**
	 * A call that never ran (blocked or aborted before it started): it gets no after, so it stops counting
	 * as open here, with no census (it changed nothing). A call already closed by after is left alone.
	 */
	close(id: string): void {
		if (!this.pending.delete(id)) return;
		this.open = Math.max(0, this.open - 1);
	}

	private async topOf(dir: string, signal?: AbortSignal): Promise<string | undefined> {
		const r = await this.io.exec("git", ["rev-parse", "--show-toplevel"], { cwd: dir, timeout: TOOL_TIMEOUT_MS, signal }).catch(() => undefined);
		return r && r.code === 0 ? r.stdout.trim() : undefined;
	}

	private serial<T>(work: () => Promise<T>, fallback: T): Promise<T> {
		const next = this.chain.then(work).catch(() => fallback);
		this.chain = next;
		return next;
	}

	/** Take a tree's baseline if it has none yet; else, with `settle`, take in what changed there since the last look (settleCensus). */
	private async baseline(dir: string, signal?: AbortSignal, settle = false): Promise<void> {
		const top = await this.topOf(dir, signal);
		if (!top) return;
		const known = this.states.get(top);
		if (known) {
			if (settle) this.states.set(top, await settleCensus(known, dir, this.io, signal));
			return;
		}
		const state = await silentCensusStep(freshCensusState(), { cwd: dir, toolName: "", input: undefined, signal }, this.core(), this.io);
		this.states.set(top, state);
	}

	/** Take the baseline now (a run's start), so the run's first edit is already a delta; a known tree takes in what changed since. */
	prime(cwd: string): Promise<CensusResult> {
		this.open = 0;
		this.pending.clear();
		return this.serial(async () => {
			await this.baseline(cwd, undefined, true);
			return {};
		}, {});
	}

	/**
	 * Before a call: the baseline of each tree it will write in and the session hasn't seen yet and, when no
	 * other call is running, what changed in the others since the session last looked (never its own).
	 */
	before(call: CensusCall): Promise<void> {
		if (CENSUS_SKIP_TOOLS.has(call.toolName)) return Promise.resolve();
		const alone = this.open === 0;
		this.open++;
		if (call.id) this.pending.add(call.id);
		return this.serial(async () => {
			for (const dir of callDirs(call)) await this.baseline(dir, call.signal, alone);
		}, undefined);
	}

	after(call: CensusCall): Promise<CensusResult> {
		if (readsProcedure(call.toolName, call.input)) this.told = true;
		if (readsProcedure(call.toolName, call.input, AGREED_PROCEDURE_FILE)) this.agreedTold = true;
		const skip = CENSUS_SKIP_TOOLS.has(call.toolName);
		// A failed call (an error result) is closed here like any other: what it changed is its own.
		if (!skip && (!call.id || this.pending.delete(call.id) || !this.pending.size)) this.open = Math.max(0, this.open - 1);
		return this.serial(async () => {
			const texts: string[] = [];
			const failures: string[] = [];
			if (!skip) {
				const done = new Set<string>();
				for (const dir of callDirs(call)) {
					const top = await this.topOf(dir, call.signal);
					if (!top || done.has(top)) continue;
					done.add(top);
					const { state, result } = await censusStep(this.states.get(top) ?? freshCensusState(), { ...call, cwd: dir }, this.core(), this.io);
					this.states.set(top, state);
					if (result.text) texts.push(result.text);
					if (result.failure) failures.push(result.failure);
				}
			}
			// The session's first census note of any kind hands the writing procedure over, once; a main chat's
			// first touch of a draft holding an agreed list hands it over too (never a worker; nothing once AGREED.md
			// was read or handed).
			let procedure: string | undefined;
			if (texts.length || failures.length) procedure = await this.takeProcedure();
			else if (!this.worker() && !this.agreedTold && (await touchesListedDraft(call, this.io))) procedure = await this.takeProcedure();
			return { ...(texts.length ? { text: texts.join("\n") } : {}), ...(failures.length ? { failure: failures.join("\n") } : {}), ...(procedure ? { procedure } : {}) };
		}, {} as CensusResult);
	}
}

// ── Shell commands ───────────────────────────────────────────────────────────

/** A shell command's text with each heredoc body removed (the body is data, never a command). */
function withoutHeredocs(command: string): string {
	const lines = command.split("\n");
	const out: string[] = [];
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		out.push(line);
		for (const m of line.matchAll(/<<(-?)\s*(['"]?)([A-Za-z_][\w-]*)\2/g)) {
			const strip = m[1] === "-";
			while (i + 1 < lines.length && (strip ? lines[i + 1]!.replace(/^\t+/, "") : lines[i + 1]) !== m[3]) i++;
			if (i + 1 < lines.length) i++;
		}
	}
	return out.join("\n");
}

/**
 * The simple commands of a shell command, each as its words (quotes removed, `$` references kept as
 * written): split at `;`, `&`, `|`, newlines, parentheses, backticks and `$(`, outside quotes; heredoc
 * bodies and comments dropped. A reading for recognising commands, not a shell.
 */
export function simpleCommands(command: string): string[][] {
	const text = withoutHeredocs(command);
	const commands: string[][] = [];
	let words: string[] = [];
	let word: string | undefined;
	const endWord = () => {
		if (word !== undefined) words.push(word);
		word = undefined;
	};
	const endCommand = () => {
		endWord();
		if (words.length) commands.push(words);
		words = [];
	};
	for (let i = 0; i < text.length; i++) {
		const c = text[i]!;
		if (c === "\\") {
			if (text[i + 1] === "\n") i++;
			else if (i + 1 < text.length) word = (word ?? "") + text[++i];
			continue;
		}
		if (c === "'") {
			const end = text.indexOf("'", i + 1);
			word = (word ?? "") + text.slice(i + 1, end < 0 ? text.length : end);
			i = end < 0 ? text.length : end;
			continue;
		}
		if (c === '"') {
			let j = i + 1;
			let body = "";
			for (; j < text.length && text[j] !== '"'; j++) {
				if (text[j] === "\\" && j + 1 < text.length) j++;
				body += text[j];
			}
			word = (word ?? "") + body;
			i = j;
			continue;
		}
		if (c === "#" && word === undefined) {
			while (i + 1 < text.length && text[i + 1] !== "\n") i++;
			continue;
		}
		if (c === "$" && text[i + 1] === "(") {
			endCommand();
			i++;
			continue;
		}
		if (";&|\n()`".includes(c)) {
			endCommand();
			continue;
		}
		if (c === " " || c === "\t") {
			endWord();
			continue;
		}
		word = (word ?? "") + c;
	}
	endCommand();
	return commands;
}

/** Node options that take the next word as their value. */
const NODE_VALUE_OPTIONS = new Set(["--import", "--require", "-r", "--loader", "--experimental-loader", "--env-file", "--conditions", "-C"]);

/**
 * Each run of the draft tool in a shell command: its verb and the words after it. The script is
 * `…/sova-spec-draft.mjs` or a variable (`$d`, `"$d"`, `${d}`: the tool through a path held in one),
 * run by `node` (its options skipped) or directly, after any `VAR=value` assignments. Words inside a
 * heredoc body, an echo or printf, or quotes of another command are never a run.
 */
export function draftToolRuns(command: string): { verb: string; args: string[] }[] {
	const runs: { verb: string; args: string[] }[] = [];
	for (const words of simpleCommands(command)) {
		let i = 0;
		while (i < words.length && /^[A-Za-z_]\w*=/.test(words[i]!)) i++;
		while (i < words.length && ["exec", "command", "time", "env"].includes(words[i]!)) i++;
		if (/(^|\/)node$/.test(words[i] ?? "")) {
			i++;
			while (i < words.length && words[i]!.startsWith("-")) i += NODE_VALUE_OPTIONS.has(words[i]!) ? 2 : 1;
		}
		const script = words[i];
		if (!script || !(/(^|\/)sova-spec-draft\.mjs$/.test(script) || /^\$(\w+|\{\w+\})$/.test(script))) continue;
		const verb = words[i + 1];
		if (verb) runs.push({ verb, args: words.slice(i + 2) });
	}
	return runs;
}

/** The directories a shell command works in: each `cd <dir>`, `git -C <dir>` and `--root <dir>`; else the cwd. */
export function commandDirs(command: string, cwd: string): string[] {
	const dirs: string[] = [];
	const word = String.raw`("([^"]+)"|'([^']+)'|([^\s;&|]+))`;
	for (const re of [new RegExp(String.raw`(?:^|[;&|(]\s*)cd\s+` + word, "g"), new RegExp(String.raw`\bgit\s+-C\s+` + word, "g"), new RegExp(String.raw`--root[=\s]+` + word, "g")])
		for (const m of command.matchAll(re)) {
			const dir = m[2] ?? m[3] ?? m[4];
			if (dir) dirs.push(dir.startsWith("/") ? dir : join(cwd, dir));
		}
	return dirs.length ? dirs : [cwd];
}

/**
 * The revs the task's own claims are absent at: the default branch's tip when the run (or session)
 * started, and the fork point of `head` from it. A claim absent at both is the task's (created on its
 * branch, whenever); one master added (present at the tip) stays foreign.
 */
export async function ownBasesFor(top: string, head: string | null | undefined, defaultTip: string | undefined, io: SpecIO = localIO): Promise<string[]> {
	if (!defaultTip) return [];
	const bases = [defaultTip];
	if (head) {
		const fork = await io.exec("git", ["merge-base", head, defaultTip], { cwd: top, timeout: TOOL_TIMEOUT_MS });
		if (fork.code === 0 && fork.stdout.trim()) bases.push(fork.stdout.trim());
	}
	return [...new Set(bases)];
}

/** The repo's default branch: origin/HEAD's target, else `master`, else `main`; undefined when none exists. */
export async function defaultBranch(top: string, io: SpecIO = localIO): Promise<string | undefined> {
	const git = (args: string[]) => io.exec("git", args, { cwd: top, timeout: TOOL_TIMEOUT_MS });
	const origin = (await git(["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"])).stdout.trim();
	if (origin) return origin.replace(/^origin\//, "");
	for (const name of ["master", "main"]) if ((await git(["rev-parse", "--verify", "-q", `refs/heads/${name}`])).code === 0) return name;
	return undefined;
}

/** A directory's work-tree top and HEAD (two cheap rev-parses, no status), or undefined outside Git. */
export async function headAt(dir: string, io: SpecIO = localIO): Promise<{ top: string; head: string } | undefined> {
	try {
		const top = await io.exec("git", ["rev-parse", "--show-toplevel"], { cwd: dir, timeout: TOOL_TIMEOUT_MS });
		const head = await io.exec("git", ["rev-parse", "--verify", "-q", "HEAD"], { cwd: dir, timeout: TOOL_TIMEOUT_MS });
		return top.code === 0 && head.code === 0 ? { top: top.stdout.trim(), head: head.stdout.trim() } : undefined;
	} catch {
		return undefined;
	}
}

const textOf = (content: unknown): string =>
	typeof content === "string"
		? content
		: Array.isArray(content)
			? content.map((c) => (c && typeof c === "object" && typeof (c as { text?: unknown }).text === "string" ? (c as { text: string }).text : "")).join("\n")
			: "";

// ── Writes the draft discipline forbids ──────────────────────────────────────

/** A current-spec file (manifest.json or claims/**), never a draft's: only the draft tools and a git merge write it. */
export function currentSpecPath(path: string): boolean {
	return /(?:^|\/)\.sova\/spec\/(?:manifest\.json$|claims\/)/.test(path);
}

/** Whether Git is in the middle of a merge, rebase, cherry-pick or revert in the work tree at `top`. */
export async function gitOperationUnderway(top: string, io: SpecIO = localIO, signal?: AbortSignal): Promise<boolean> {
	for (const d of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"]) {
		const r = await io.exec("git", ["rev-parse", "--git-path", d], { cwd: top, timeout: TOOL_TIMEOUT_MS, signal });
		const path = r.code === 0 ? r.stdout.trim() : "";
		if (path && (await io.exists(path.startsWith("/") ? path : join(top, path)))) return true;
	}
	return rebaseUnderway(top, io, signal);
}

/** The hashes promotion receipts (`promotions[].after` in each draft's draft.json) record, by spec-relative path. Unreadable drafts are skipped. */
export async function promotedHashes(root: string, io: SpecIO = localIO): Promise<Map<string, Set<string | null>>> {
	const out = new Map<string, Set<string | null>>();
	let names: string[];
	try {
		names = await io.readDir(join(root, SPEC_REL, "drafts"));
	} catch {
		return out;
	}
	for (const draft of names) {
		try {
			const d = JSON.parse(await io.readFile(join(root, SPEC_REL, "drafts", draft, "draft.json"))) as { promotions?: unknown };
			for (const p of Array.isArray(d.promotions) ? (d.promotions as { after?: unknown }[]) : [])
				if (p?.after && typeof p.after === "object")
					for (const [path, hash] of Object.entries(p.after as Record<string, unknown>))
						if (typeof hash === "string" || hash === null) out.set(path, (out.get(path) ?? new Set()).add(hash));
		} catch {
			// Not a draft, or unreadable.
		}
	}
	return out;
}

/**
 * Of the current-spec files a shell call changed (top-relative), those written by hand, judged by the files
 * and the tree, never by the command: none while a merge, rebase, cherry-pick or revert is under way; else
 * each file except one whose bytes a promotion receipt records, or that equals its blob at HEAD or at the
 * default branch's tip.
 */
export async function handWritten(top: string, paths: readonly string[], io: SpecIO = localIO, signal?: AbortSignal): Promise<string[]> {
	if (!paths.length || (await gitOperationUnderway(top, io, signal))) return [];
	const opts = { cwd: top, timeout: TOOL_TIMEOUT_MS, signal };
	const receipts = new Map<string, Map<string, Set<string | null>>>();
	const main = await defaultBranch(top, io);
	const out: string[] = [];
	for (const p of paths) {
		const at = p.lastIndexOf(`${SPEC_REL}/`);
		const root = join(top, p.slice(0, at));
		if (!receipts.has(root)) receipts.set(root, await promotedHashes(root, io));
		let bytes: string | undefined;
		try {
			bytes = await io.readFile(join(top, p));
		} catch {
			bytes = undefined;
		}
		const hash = bytes === undefined ? null : createHash("sha256").update(bytes).digest("hex");
		if (receipts.get(root)!.get(p.slice(at + SPEC_REL.length + 1))?.has(hash)) continue;
		if (bytes !== undefined) {
			const blob = (await io.exec("git", ["hash-object", "--", p], opts)).stdout.trim();
			let committed = false;
			for (const rev of ["HEAD", ...(main ? [`refs/heads/${main}`] : [])]) {
				const r = await io.exec("git", ["rev-parse", "-q", "--verify", `${rev}:${p}`], opts);
				if (blob && r.code === 0 && r.stdout.trim() === blob) committed = true;
			}
			if (committed) continue;
		}
		out.push(p);
	}
	return out;
}

export const directWriteNote = (paths: readonly string[]): string =>
	`${DIGEST_TAG} you wrote the current spec directly (${capped(paths, FILE_CAP)}): undo it; change claims in a draft and promote (manifest conflicts: merge-manifest).`;

/** One draft's commit evidence: the commit and the § it verifies. */
export interface EvidenceCommit {
	draft: string;
	commit: string;
	ids: string[];
}

/** Every commit a draft's evidence names, at a spec root. Unreadable drafts are skipped. */
export async function evidenceCommits(root: string, io: SpecIO = localIO): Promise<EvidenceCommit[]> {
	const out: EvidenceCommit[] = [];
	let names: string[];
	try {
		names = await io.readDir(join(root, SPEC_REL, "drafts"));
	} catch {
		return out;
	}
	for (const draft of names) {
		try {
			const d = JSON.parse(await io.readFile(join(root, SPEC_REL, "drafts", draft, "draft.json"))) as { evidence?: unknown };
			for (const e of Array.isArray(d.evidence) ? (d.evidence as { mode?: unknown; commit?: unknown; ids?: unknown }[]) : [])
				if (e?.mode === "commit" && typeof e.commit === "string") {
					const ids = Array.isArray(e.ids) ? e.ids.map((i) => (i as { id?: unknown })?.id).filter((id): id is string => typeof id === "string") : [];
					const had = out.find((x) => x.draft === draft && x.commit === e.commit);
					if (had) had.ids.push(...ids.filter((id) => !had.ids.includes(id)));
					else out.push({ draft, commit: e.commit, ids });
				}
		} catch {
			// Not a draft, or unreadable.
		}
	}
	return out;
}

const lostText = (lost: readonly EvidenceCommit[]): string =>
	`${DIGEST_TAG} never rebase after evidence (PROMOTE.md): ${lost.map((e) => `draft ${e.draft}'s evidence commit ${e.commit.slice(0, 12)}${e.ids.length ? ` (${capped(e.ids, ID_CAP)})` : ""}`).join("; ")} is no longer on this branch.`;

const REBASE_ABORT = "Abort it (`git rebase --abort`) and merge master in instead.";
/** A reset only ever with the work tree clean: no uncommitted work is lost. */
const restore = (tip: string) => `With no uncommitted changes (commit them first), restore the old tip: \`git reset --hard ${tip}\`; then merge master in instead.`;

/** The write guard's line, on the call that rewrote the commits: abort a rebase under way, else restore the exact old tip. */
export function rewriteNote(lost: readonly EvidenceCommit[], old: string, rebasing: boolean): string {
	return `${lostText(lost)} ${rebasing ? REBASE_ABORT : restore(old)}`;
}

/** The census's line for evidence HEAD lacks (census `orphanedEvidence`), when the write guard didn't say it. */
export const orphanNote = (lost: readonly EvidenceCommit[]): string =>
	`${lostText(lost)} If a rebase is under way: ${REBASE_ABORT} If not: find the pre-rebase tip in \`git reflog\`. ${restore("<that tip>")}`;

/** The current-spec files Git shows changed in a tree, with their mtimes. */
async function specFiles(top: string, io: SpecIO, signal?: AbortSignal): Promise<Record<string, number>> {
	const r = await io.exec("git", ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", `:(glob)**/${SPEC_REL}/manifest.json`, `:(glob)**/${SPEC_REL}/claims/**`], {
		cwd: top,
		timeout: TOOL_TIMEOUT_MS,
		signal,
	});
	const files: Record<string, number> = {};
	if (r.code === 0) for (const p of parsePorcelain(r.stdout)) files[p] = (await io.mtime(join(top, p))) ?? 0;
	return files;
}

interface GuardTree {
	top: string;
	head: string;
	spec: Record<string, number>;
	evidence: EvidenceCommit[];
}

/**
 * Two writes the draft discipline forbids, said the moment they happen, in the `[spec census]` digest:
 * the current spec changed by hand (an edit or write call on it, or a shell command's change handWritten
 * judges by the files, never the command's text), and commits a draft's evidence names rewritten (a rebase, reset or amend:
 * the evidence commit was on the branch before the call and isn't after). `before` looks at the trees a
 * call works in, `after` compares; both never throw. One instance per session; calls keyed by id.
 */
export class SpecWriteGuard {
	private readonly io: SpecIO;
	private readonly open = new Map<string, Promise<GuardTree[]>>();

	constructor(options: { io?: SpecIO } = {}) {
		this.io = options.io ?? localIO;
	}

	before(id: string, call: CensusCall): Promise<void> {
		const command = call.toolName.toLowerCase() === "bash" ? (call.input as { command?: unknown } | undefined)?.command : undefined;
		if (typeof command !== "string") return Promise.resolve();
		const look = this.look(commandDirs(command, call.cwd), command, call.signal).catch((): GuardTree[] => []);
		this.open.set(id, look);
		return look.then(() => undefined);
	}

	/** The note for this call, if any, and the evidence commits it said were rewritten (for the census's dedupe). */
	async after(id: string, call: CensusCall): Promise<{ text?: string; lost: string[] }> {
		const lost: string[] = [];
		const text = await this.check(id, call, lost);
		return { text, lost };
	}

	private async check(id: string, call: CensusCall, said: string[]): Promise<string | undefined> {
		try {
			const tool = call.toolName.toLowerCase();
			const input = call.input as { path?: unknown; file_path?: unknown; command?: unknown } | undefined;
			if (tool === "edit" || tool === "write" || tool === "multiedit") {
				const path = typeof input?.path === "string" ? input.path : typeof input?.file_path === "string" ? input.file_path : undefined;
				return path && currentSpecPath(path.startsWith("/") ? path : join(call.cwd, path)) ? directWriteNote([path]) : undefined;
			}
			const pending = this.open.get(id);
			this.open.delete(id);
			const command = typeof input?.command === "string" ? input.command : undefined;
			if (!pending || command === undefined) return undefined;
			const notes: string[] = [];
			for (const tree of await pending) {
				const git = (args: string[]) => this.io.exec("git", args, { cwd: tree.top, timeout: TOOL_TIMEOUT_MS, signal: call.signal });
				const spec = await specFiles(tree.top, this.io, call.signal);
				const written = await handWritten(tree.top, Object.keys(spec).filter((p) => tree.spec[p] !== spec[p]), this.io, call.signal);
				if (written.length) notes.push(directWriteNote(written));
				if (!tree.evidence.length) continue;
				const head = await git(["rev-parse", "--verify", "-q", "HEAD"]);
				const now = head.code === 0 ? head.stdout.trim() : "";
				if (!now || now === tree.head) continue;
				const lost: EvidenceCommit[] = [];
				for (const e of tree.evidence)
					if ((await git(["merge-base", "--is-ancestor", e.commit, tree.head])).code === 0 && (await git(["merge-base", "--is-ancestor", e.commit, now])).code !== 0) lost.push(e);
				if (!lost.length) continue;
				said.push(...lost.map((e) => e.commit));
				notes.push(rewriteNote(lost, tree.head, await rebaseUnderway(tree.top, this.io, call.signal)));
			}
			return notes.length ? notes.join("\n") : undefined;
		} catch {
			return undefined;
		}
	}

	private async look(dirs: readonly string[], command: string, signal?: AbortSignal): Promise<GuardTree[]> {
		const trees: GuardTree[] = [];
		for (const dir of dirs) {
			const at = await headAt(dir, this.io);
			if (!at || trees.some((t) => t.top === at.top)) continue;
			const root = /\bgit\b/.test(command) ? await findSpecRoot(dir, (p) => this.io.exists(p)) : undefined;
			trees.push({ top: at.top, head: at.head, spec: await specFiles(at.top, this.io, signal), evidence: root ? await evidenceCommits(root, this.io) : [] });
		}
		return trees;
	}
}

// ── promote's drift warnings ─────────────────────────────────────────────────

/** The JSON array starting at `text[i]` (a `[`), or undefined. */
function jsonArrayAt(text: string, i: number): unknown[] | undefined {
	let depth = 0;
	let quoted = false;
	for (let j = i; j < text.length; j++) {
		const ch = text[j];
		if (quoted) {
			if (ch === "\\") j++;
			else if (ch === '"') quoted = false;
		} else if (ch === '"') quoted = true;
		else if (ch === "[") depth++;
		else if (ch === "]" && --depth === 0) {
			try {
				const value = JSON.parse(text.slice(i, j + 1));
				return Array.isArray(value) ? value : undefined;
			} catch {
				return undefined;
			}
		}
	}
	return undefined;
}

/** promote's `driftWarnings` in a tool's output: the `--json` field, or the text form's `warn drift:` lines. */
export function driftWarningsIn(text: string): string[] {
	const out: string[] = [];
	for (const m of text.matchAll(/"driftWarnings"\s*:\s*\[/g)) for (const w of jsonArrayAt(text, m.index + m[0].length - 1) ?? []) if (typeof w === "string") out.push(w);
	for (const m of text.matchAll(/^\s*warn drift: (.+)$/gm)) out.push(m[1]!.trim());
	return [...new Set(out)];
}

/** For a promote call's result (preview or --write): its drift warnings, relayed as a warning (never a block). */
export function driftNote(toolName: string, input: unknown, content: unknown): string | undefined {
	const command = toolName.toLowerCase() === "bash" ? (input as { command?: unknown } | undefined)?.command : undefined;
	if (typeof command !== "string" || !draftToolRuns(command).some((r) => r.verb === "promote")) return undefined;
	const warnings = driftWarningsIn(textOf(content));
	if (!warnings.length) return undefined;
	return `${DIGEST_TAG} promote's drift warnings: ${warnings.map((w, i) => `(${i + 1}) ${w}`).join(" ")}\nFor each: change the stale § in a draft and promote, or say why it stays.`;
}
