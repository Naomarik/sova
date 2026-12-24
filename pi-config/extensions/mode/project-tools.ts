/**
 * Project mode tools: the one runner for the command-line tools a project minor mode declares in its
 * MODE.md (project-format.ts `ProjectModeTool`). No plugin code is loaded into the agent process: a
 * call spawns the declared program, hands it the arguments as JSON on stdin, and returns its stdout,
 * stderr and exit code.
 *
 * Node builtins and the format/discovery siblings only, no pi import (the harness registers the
 * definitions; Sova's server may import this file). Sova's mode engine registers
 * `projectToolDefinitions` once per snapshot (never active by registration) and moves their names in
 * and out of the active set as the mode goes on and off; a `direct` tool outside the active set is
 * neither declared to the model nor callable from scripts. A Claude Code chat reaches them like any
 * registered tool: its bridge lists pi's active tools each turn and restarts its CLI child when that
 * set changes.
 *
 * The command (project-format.ts): argv[0] is a program on PATH (a bare name: the machine's own
 * program, which approval doesn't cover) or `./path` in the mode folder. Any element holding a `/`
 * must be a `./` mode-folder path, passed as its absolute path; the runner refuses any other (a
 * `scripts/x.js`, an absolute path, a `../`) and a `./` file whose real path leaves the folder (a
 * symlink out). What a call may run is approved as the whole mode folder (project-discovery.ts
 * `toolsHashOf`: the declared tools plus every file in the folder but MODE.md), so a helper a tool
 * sources or imports is covered as much as the program it names. The program runs in the
 * session's cwd, in its own process group, with SOVA_MODE_ID, SOVA_MODE_DIR, SOVA_PROJECT_ROOT and
 * SOVA_TOOL_NAME set. Where the session is confined, the same command runs inside that sandbox, through the
 * launcher the caller hands over (`confine`), or not at all.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { toolsHashOf } from "./project-discovery.ts";
import { isFolderPath, isProjectModeSnapshot, projectToolName, PROJECT_TOOL_TIMEOUT_DEFAULT_S, PROJECT_TOOL_TIMEOUT_MAX_S, saidName, type ProjectModeSnapshot, type ProjectModeTool } from "./project-format.ts";

/** How much of each stream a call keeps; the rest is dropped and the result says so. */
export const PROJECT_TOOL_OUTPUT_MAX = 256 * 1024;
/** The cap on the arguments JSON a call hands the program. */
export const PROJECT_TOOL_ARGS_MAX = 1024 * 1024;
/** Kill grace: SIGTERM to the group first, SIGKILL this long after. */
export const PROJECT_TOOL_KILL_GRACE_MS = 2000;

/** The argv a tool's command runs, with every `./` element made absolute; or why it can't run. */
export function resolveCommand(dir: string, command: readonly string[]): { argv: string[] } | { error: string } {
	if (!Array.isArray(command) || command.length === 0 || !command.every((part) => typeof part === "string" && part.length > 0 && !part.includes("\0"))) {
		return { error: "its command is not a non-empty list of strings" };
	}
	const root = resolve(dir);
	let realRoot = root;
	try {
		realRoot = realpathSync(root);
	} catch {
		// The folder is gone: the `./` files below fail to resolve, and the spawn reports it.
	}
	const argv: string[] = [];
	for (const [i, part] of command.entries()) {
		if (!part.startsWith("./")) {
			if (part.includes("/")) return { error: i === 0 ? `${saidName(part)} must be a program name or a ./path in the mode folder` : `${saidName(part)} holds a / but is not a ./path in the mode folder` };
			argv.push(part);
			continue;
		}
		if (!isFolderPath(part)) return { error: `${saidName(part)} must stay inside the mode folder` };
		const abs = join(root, part.slice(2));
		let real: string | undefined;
		try {
			real = realpathSync(abs);
		} catch {
			real = undefined; // Missing: the hash check or the spawn says so.
		}
		if (real !== undefined && !inside(real, realRoot)) return { error: `${saidName(part)} links outside the mode folder` };
		argv.push(abs);
	}
	return { argv };
}

function inside(child: string, root: string): boolean {
	const rel = relative(root, child);
	return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

export interface ProjectToolRun {
	/** The program's exit code; null when it was killed or never started. */
	exitCode: number | null;
	/** The signal that ended it, when one did. */
	signal: string | null;
	stdout: string;
	stderr: string;
	/** It ran past its time limit and its process group was killed. */
	timedOut: boolean;
	/** The call was aborted (the turn stopped) and its process group killed. */
	aborted: boolean;
	/** Which streams went past the output cap and were cut. */
	truncated: { stdout: boolean; stderr: boolean };
	/** Why it never started (a missing or non-executable program, a bad command). */
	spawnError?: string;
	/** Its output reads like the sandbox's own runner failing. The tool can print the same, so it may have run all the same. */
	runnerFailed?: boolean;
	durationMs: number;
}

export interface RunProjectToolOptions {
	/** The mode folder (the snapshot's `dir`). */
	dir: string;
	modeId: string;
	/** The checkout the mode comes from (handed to the program as SOVA_PROJECT_ROOT). */
	projectRoot: string;
	/** The session's cwd: the program runs there. */
	cwd: string;
	/** A tool, a command (both named) or a hook (no name: SOVA_TOOL_NAME is left out). */
	tool: Pick<ProjectModeTool, "command" | "timeoutS"> & { name?: string };
	args: unknown;
	/** A hook's run: SOVA_HOOK_EVENT is set to it instead of SOVA_TOOL_NAME. */
	hookEvent?: string;
	/** Asked last, with nothing awaited between it and the start: why the program must not start after all, or null. */
	moved?: () => string | null;
	/** Overrides the tool's `timeoutS` (tests). */
	timeoutMs?: number;
	maxOutputBytes?: number;
	signal?: AbortSignal;
	env?: NodeJS.ProcessEnv;
	/** Set beside the SOVA_ variables above (an extension's address and pass, ToolProgram). */
	extraEnv?: Record<string, string>;
	/** The session is confined: what runs the command inside its sandbox. Its refusal runs nothing. */
	confine?: ConfineTool;
}

/** A command as the sandbox runs it: spawned as it is, its fds written, `dispose`d once it ended. */
export interface ConfinedTool {
	argv: string[];
	env: Record<string, string>;
	fds: { fd: number; data: string }[];
	/** What the sandbox says of the finished run: its output reads like the runner failing (never proof that the command didn't run), or it refused something. */
	judge(exitCode: number | null, stderr: string): { runnerFailed?: boolean; note?: string };
	dispose(): Promise<void>;
}
export type ConfineTool = (argv: string[], env: Record<string, string>) => Promise<ConfinedTool | { refused: string }>;

/** An extension's own program for one call of its mode's tool: what the tool is given to reach it, `done` once the
    call ended; or why it can't here, said at the end of a call that fails. */
export type ToolProgram = { env: Record<string, string>; done(): void } | { cutOff: string };

/** A tool's time limit in ms: its declared `timeoutS`, clamped to 1–600 s. */
export function toolTimeoutMs(tool: Pick<ProjectModeTool, "timeoutS">): number {
	const s = typeof tool.timeoutS === "number" && Number.isFinite(tool.timeoutS) ? tool.timeoutS : PROJECT_TOOL_TIMEOUT_DEFAULT_S;
	return Math.min(Math.max(1, s), PROJECT_TOOL_TIMEOUT_MAX_S) * 1000;
}

/**
 * Run one tool call: spawn the declared program (no shell) in its own process group with the
 * session's cwd, write the arguments as JSON to its stdin, and collect stdout and stderr up to the
 * cap each. Past the time limit, or on abort, the whole group gets SIGTERM, then SIGKILL. Never
 * rejects: a program that can't start resolves with `spawnError`.
 */
export async function runProjectTool(opts: RunProjectToolOptions): Promise<ProjectToolRun> {
	const started = Date.now();
	const cap = Math.max(1, opts.maxOutputBytes ?? PROJECT_TOOL_OUTPUT_MAX);
	const timeoutMs = Math.max(1, opts.timeoutMs ?? toolTimeoutMs(opts.tool));
	const base = (over: Partial<ProjectToolRun>): ProjectToolRun => ({
		exitCode: null,
		signal: null,
		stdout: "",
		stderr: "",
		timedOut: false,
		aborted: false,
		truncated: { stdout: false, stderr: false },
		durationMs: Date.now() - started,
		...over,
	});
	const resolved = resolveCommand(opts.dir, opts.tool.command);
	if ("error" in resolved) return Promise.resolve(base({ spawnError: resolved.error }));
	let input: string;
	try {
		input = JSON.stringify(opts.args ?? {});
	} catch {
		return Promise.resolve(base({ spawnError: "the arguments are not plain JSON" }));
	}
	if (Buffer.byteLength(input) > PROJECT_TOOL_ARGS_MAX) return Promise.resolve(base({ spawnError: `the arguments are larger than ${PROJECT_TOOL_ARGS_MAX} bytes` }));
	if (opts.signal?.aborted) return Promise.resolve(base({ aborted: true }));

	const own: Record<string, string> = {
		SOVA_MODE_ID: opts.modeId,
		SOVA_MODE_DIR: resolve(opts.dir),
		SOVA_PROJECT_ROOT: opts.projectRoot,
		...(opts.hookEvent !== undefined ? { SOVA_HOOK_EVENT: opts.hookEvent } : { SOVA_TOOL_NAME: opts.tool.name ?? "" }),
		...opts.extraEnv,
	};
	let inside: ConfinedTool | undefined;
	if (opts.confine) {
		// The sandbox sets the environment inside from its own policy; only this call's variables are added.
		const c = await opts.confine(resolved.argv, own).catch((error: unknown) => ({ refused: `the sandbox could not be prepared (${error instanceof Error ? error.message : String(error)})` }));
		if ("refused" in c) return base({ spawnError: c.refused });
		inside = c;
	}
	try {
		// Stopped while the sandbox was prepared: it never starts.
		if (opts.signal?.aborted) return base({ aborted: true });
		// After the sandbox, whose preparing takes long enough for a file to change; from here to the start nothing is awaited.
		const moved = opts.moved?.();
		if (moved) return base({ spawnError: moved });
		const argv = (inside?.argv ?? resolved.argv) as [string, ...string[]];
		const run = await spawnTool(argv, inside?.env ?? { ...(opts.env ?? process.env), ...own }, inside?.fds ?? [], { cwd: opts.cwd, input, cap, timeoutMs, signal: opts.signal, base });
		if (!inside || run.spawnError || run.timedOut || run.aborted) return run;
		const says = inside.judge(run.exitCode, run.stderr);
		if (says.runnerFailed) return { ...run, runnerFailed: true };
		return says.note ? { ...run, stderr: `${run.stderr}${run.stderr === "" || run.stderr.endsWith("\n") ? "" : "\n"}${says.note}\n` } : run;
	} finally {
		await inside?.dispose().catch(() => {});
	}
}

interface SpawnOptions {
	cwd: string;
	input: string;
	cap: number;
	timeoutMs: number;
	signal?: AbortSignal | undefined;
	base(over: Partial<ProjectToolRun>): ProjectToolRun;
}

function spawnTool(argv: [string, ...string[]], env: NodeJS.ProcessEnv, fds: ConfinedTool["fds"], opts: SpawnOptions): Promise<ProjectToolRun> {
	const { base, cap, input, timeoutMs } = opts;
	return new Promise<ProjectToolRun>((done) => {
		const [program, ...rest] = argv;
		const stdio: ("pipe" | "ignore")[] = ["pipe", "pipe", "pipe"];
		for (const f of fds) {
			while (stdio.length <= f.fd) stdio.push("ignore");
			stdio[f.fd] = "pipe";
		}
		const detached = process.platform !== "win32";
		let child: ReturnType<typeof spawn>;
		try {
			child = spawn(program, rest, { cwd: opts.cwd, env, stdio, detached, windowsHide: true });
		} catch (error) {
			done(base({ spawnError: spawnMessage(program, error) }));
			return;
		}
		for (const f of fds) {
			const s = child.stdio[f.fd] as NodeJS.WritableStream | null | undefined;
			s?.on("error", () => {}); // A runner that dies before reading it: its own failure is reported.
			s?.end(f.data);
		}
		lowerPriority(child.pid);
		const chunks = { stdout: [] as Buffer[], stderr: [] as Buffer[] };
		const size = { stdout: 0, stderr: 0 };
		const truncated = { stdout: false, stderr: false };
		const collect = (stream: "stdout" | "stderr") => (chunk: Buffer) => {
			const room = cap - size[stream];
			if (room <= 0) {
				truncated[stream] = true;
				return;
			}
			const keep = chunk.length > room ? chunk.subarray(0, room) : chunk;
			if (keep.length < chunk.length) truncated[stream] = true;
			chunks[stream].push(keep);
			size[stream] += keep.length;
		};
		child.stdout?.on("data", collect("stdout"));
		child.stderr?.on("data", collect("stderr"));
		child.stdin?.on("error", () => {}); // A program that never reads stdin closes it: EPIPE is fine.
		child.stdin?.end(input);

		let timedOut = false;
		let aborted = false;
		let spawnError: string | undefined;
		let killTimer: NodeJS.Timeout | undefined;
		const kill = () => {
			killGroup(child, detached, "SIGTERM");
			if (!killTimer) {
				killTimer = setTimeout(() => killGroup(child, detached, "SIGKILL"), PROJECT_TOOL_KILL_GRACE_MS);
				killTimer.unref?.();
			}
		};
		const timer = setTimeout(() => {
			timedOut = true;
			kill();
		}, timeoutMs);
		const onAbort = () => {
			aborted = true;
			kill();
		};
		opts.signal?.addEventListener("abort", onAbort, { once: true });
		child.on("error", (error) => {
			spawnError = spawnMessage(program, error);
		});
		child.on("close", (code, sig) => {
			clearTimeout(timer);
			if (killTimer) clearTimeout(killTimer);
			// The group may hold children that outlived the program; they go with it.
			if (detached && child.pid !== undefined) {
				try {
					process.kill(-child.pid, "SIGKILL");
				} catch {
					// No group left.
				}
			}
			opts.signal?.removeEventListener("abort", onAbort);
			done(
				base({
					exitCode: code,
					signal: sig,
					stdout: Buffer.concat(chunks.stdout).toString("utf8"),
					stderr: Buffer.concat(chunks.stderr).toString("utf8"),
					timedOut,
					aborted,
					truncated,
					...(spawnError ? { spawnError } : {}),
				}),
			);
		});
	});
}

function spawnMessage(program: string, error: unknown): string {
	const code = (error as NodeJS.ErrnoException | undefined)?.code;
	const named = saidName(program);
	if (code === "ENOENT") return `program not found: ${named}`;
	if (code === "EACCES") return `program is not executable: ${named} (chmod +x it)`;
	return `could not start ${named}: ${code ?? (error instanceof Error ? error.message : String(error))}`;
}

function killGroup(child: ReturnType<typeof spawn>, group: boolean, signal: NodeJS.Signals): void {
	if (child.pid === undefined) return;
	try {
		if (group) process.kill(-child.pid, signal);
		else child.kill(signal);
	} catch {
		// Gone already.
	}
}

/** A hosting server lowers its tool commands' priority (§app.load-priority/workers); in the TUI, nothing. */
function lowerPriority(pid: number | undefined): void {
	if (pid === undefined) return;
	const lower = (globalThis as Record<symbol, unknown>)[Symbol.for("sova:lower-worker")];
	try {
		if (typeof lower === "function") lower(pid);
	} catch {
		// Best-effort.
	}
}

/** The model-facing text of a finished call: how it ended, then each stream, cut marks included. */
export function formatToolRun(run: ProjectToolRun, timeoutMs: number, cap = PROJECT_TOOL_OUTPUT_MAX): string {
	if (run.spawnError) return `The tool did not run: ${run.spawnError}.`;
	const lines: string[] = [];
	if (run.runnerFailed) lines.push("The sandbox may have failed to start the tool, as the error output below says. It may also have run, in part or in full: check what it changed before calling it again.");
	if (run.aborted) lines.push("Stopped: the call was aborted.");
	else if (run.timedOut) lines.push(`Stopped: the program ran past its ${Math.round(timeoutMs / 1000)} s limit.`);
	else if (run.exitCode !== null) lines.push(`Exit code ${run.exitCode}.`);
	else if (run.signal) lines.push(`Ended by signal ${run.signal}.`);
	const cut = (stream: "stdout" | "stderr") => (run.truncated[stream] ? `\n[${stream} cut at ${Math.round(cap / 1024)} KB]` : "");
	if (run.stdout) lines.push(`stdout:\n${run.stdout}${cut("stdout")}`);
	if (run.stderr) lines.push(`stderr:\n${run.stderr}${cut("stderr")}`);
	if (!run.stdout && !run.stderr) lines.push("(no output)");
	return lines.join("\n\n");
}

/** What a call's `details` hold. */
export interface ProjectToolDetails {
	mode: string;
	tool: string;
	exitCode: number | null;
	signal: string | null;
	truncated: { stdout: boolean; stderr: boolean };
	durationMs: number;
}

/** What the extension hands `projectToolDefinitions` besides the snapshot. */
export interface ProjectToolOptions {
	/** The session's cwd now: the program runs there. */
	cwd(): string;
	/** Whether the session is confined now (its sandbox On, or a write-only helper): the tool then runs through `confine`. */
	sandboxOn(): boolean;
	/** Runs a command inside this session's sandbox. Without one, a confined session's tools run nothing. */
	confine?: ConfineTool;
	/** An owned copy's extension: its program as one call reaches it (`callMs`: how long the call may take), or null when it has none. */
	program?(ext: string, callMs: number): Promise<ToolProgram | null>;
	/** Whether the mode is on in this chat now (default: always). An off mode's tools refuse even if still active. */
	isOn?(modeId: string): boolean;
	/** The project root this mode's programs are told (default: the checkout its folder sits in). Sova sets it for a
	    mode from the user's own folder, whose programs still work in the chat's checkout. A function is asked at each
	    call, for a caller that registers before it knows the session's cwd (a worker). */
	projectRoot?: string | (() => string);
	/**
	 * For a copy with an `owner`, asked at EVERY call: what to run for this tool now, or why nothing may run. The copy's
	 * own folder and hash are never used for one, so a copy with an owner and no `owned` here runs nothing. It may wait;
	 * `signal`, the call's own, ends that.
	 */
	owned?(copy: OwnedCopy, tool: ProjectModeTool, toolName: string, signal?: AbortSignal): Promise<OwnedToolRun>;
	/** Test overrides of the tool's limits. */
	timeoutMs?: number;
	maxOutputBytes?: number;
}

/** A copy as its owner is looked up by: which mode, and whose. */
export type OwnedCopy = Pick<ProjectModeSnapshot, "id" | "owner" | "toolsHash">;
/** What an owner says of one call: the folder and the declaration to run now, or the refusal the model reads. */
export type OwnedToolRun = { dir: string; tool: ProjectModeTool; moved?: () => string | null } | { refusal: string };

/** Whether two declarations are the same tool to a model that was shown one of them: name, description and parameters.
    What runs behind it (command, time limit) is not part of it. */
export function sameToolForm(a: Pick<ProjectModeTool, "name" | "description" | "params">, b: Pick<ProjectModeTool, "name" | "description" | "params">): boolean {
	return a.name === b.name && a.description === b.description && stableJson(a.params) === stableJson(b.params);
}

function stableJson(value: unknown): string {
	return JSON.stringify(value, (_key, v: unknown) =>
		typeof v === "object" && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v,
	);
}

/** The text of a call of an owned copy's tool where nothing can say who the owner is now. */
export function ownerUnknownText(toolName: string, modeId: string): string {
	return `${toolName} wasn't run: ${modeId} comes from an extension, and this session can't look that extension up.`;
}

/** The text of a call refused because the mode's tools or any file in its folder (MODE.md aside) changed since approval (t18). */
export function changedText(toolName: string, modeId: string): string {
	return `${toolName} wasn't run: the files of ${modeId} changed since it was approved. Ask the user to approve ${modeId} again in the mode menu.`;
}

/** The text of a call in a confined session where nothing can run a tool inside its sandbox. Never run outside it instead. */
export function sandboxText(toolName: string): string {
	return `${toolName} wasn't run: this session is sandboxed, and it can't run a mode's tools inside that sandbox. Nothing ran.`;
}

/** The checkout a mode folder belongs to: `<root>/.sova/minor-modes/<id>` minus three segments. */
export function projectRootOfModeDir(dir: string): string {
	return resolve(dir, "..", "..", "..");
}

/**
 * Why a call of one of this mode's tools must not run now, or undefined. In order: the mode is off;
 * the session is confined with no way to run a tool inside its sandbox; the declared tools and the mode folder's files on disk (every one but MODE.md)
 * no longer hash to the snapshot's `toolsHash`, which is what was approved when the chat turned the
 * mode on (t18). A reference file's edit refuses too: the whole folder is what was approved.
 */
export function refuseCall(snapshot: Pick<ProjectModeSnapshot, "id" | "dir" | "tools" | "toolsHash" | "commands" | "hooks" | "owner">, toolName: string, opts: Pick<ProjectToolOptions, "sandboxOn" | "confine" | "isOn">): string | undefined {
	if (opts.isOn && !opts.isOn(snapshot.id)) return `${toolName} wasn't run: project mode ${snapshot.id} is off.`;
	if (opts.sandboxOn() && !opts.confine) return sandboxText(toolName);
	// An owned copy's folder and hash say nothing: only its owner does (callNow).
	if (snapshot.owner) return ownerUnknownText(toolName, snapshot.id);
	// The whole approved declaration: a copy with commands or hooks hashes them too, as its approval did.
	if (filesChanged(snapshot)) return changedText(toolName, snapshot.id);
	return undefined;
}

/** Whether a project's or a personal mode's declaration and files on disk are no longer what was approved. */
function filesChanged(snapshot: Parameters<typeof refuseCall>[0]): boolean {
	return toolsHashOf(snapshot.dir, snapshot.tools, { commands: snapshot.commands, hooks: snapshot.hooks }) !== snapshot.toolsHash;
}

/** What one call runs now: a copy's own folder and declaration, or for an owned one what its owner says. Throws a refusal. */
async function callNow(snapshot: Parameters<typeof refuseCall>[0], tool: ProjectModeTool, name: string, opts: ProjectToolOptions, signal?: AbortSignal): Promise<Exclude<OwnedToolRun, { refusal: string }>> {
	if (!snapshot.owner || !opts.owned || (opts.isOn && !opts.isOn(snapshot.id))) {
		const refusal = refuseCall(snapshot, name, opts);
		if (refusal) throw new Error(refusal);
		return { dir: snapshot.dir, tool };
	}
	// Whose it is first: with its owner off, no other switch would make the call run.
	const now = await opts.owned(snapshot, tool, name, signal);
	if (signal?.aborted) throw new Error("Stopped: the call was aborted.");
	if ("refusal" in now) throw new Error(now.refusal);
	if (opts.sandboxOn() && !opts.confine) throw new Error(sandboxText(name));
	return now;
}

/**
 * The tool definitions of one active mode's snapshot, plain objects the extension passes to
 * `pi.registerTool`, named `projectToolName(mode, tool)` and registered with `defaultActive: false`
 * (registering never puts a tool in the loadout; the extension adds and removes names itself).
 * Re-registering a name replaces its definition, so a new snapshot of the mode takes over the name.
 * Each execute checks `refuseCall` first, then runs the program. A refusal, a program that never
 * started or that the sandbox may not have, a timeout or an abort throws (a failed tool result); a program that ran returns its output
 * whatever its exit code, the code stated first.
 */
export function projectToolDefinitions(snapshot: Pick<ProjectModeSnapshot, "id" | "dir" | "tools" | "toolsHash" | "commands" | "hooks" | "owner">, opts: ProjectToolOptions) {
	const projectRoot = opts.projectRoot ?? projectRootOfModeDir(snapshot.dir);
	const rootNow = typeof projectRoot === "function" ? projectRoot : () => projectRoot;
	return snapshot.tools.map((tool) => {
		const name = projectToolName(snapshot.id, tool.name);
		return {
			name,
			label: `${snapshot.id}: ${tool.name}`,
			description: `${tool.description}\n\n(A tool of the project mode ${snapshot.id}.)`,
			// A plain JSON schema: pi checks the arguments against it (its non-TypeBox path).
			parameters: tool.params as never,
			defaultActive: false,
			async execute(_toolCallId: string, params: unknown, signal?: AbortSignal): Promise<{ content: { type: "text"; text: string }[]; details: ProjectToolDetails }> {
				const now = await callNow(snapshot, tool, name, opts, signal);
				const timeoutMs = opts.timeoutMs ?? toolTimeoutMs(now.tool);
				const cap = opts.maxOutputBytes ?? PROJECT_TOOL_OUTPUT_MAX;
				const program = snapshot.owner ? await opts.program?.(snapshot.owner.ext, timeoutMs) : undefined;
				const given = program && "env" in program ? program : undefined;
				let run: ProjectToolRun;
				try {
					// Asked again: the sandbox may have been turned on while the owner was looked up.
					const confined = opts.sandboxOn();
					if (confined && !opts.confine) throw new Error(sandboxText(name));
					// Preparing the sandbox takes long enough for a file to change after callNow looked: an owned copy says how to look again, any other is hashed again.
					const moved = now.moved ?? (confined && !snapshot.owner ? () => (filesChanged(snapshot) ? `the files of ${snapshot.id} changed since it was approved. Ask the user to approve ${snapshot.id} again in the mode menu` : null) : undefined);
					run = await runProjectTool({ dir: now.dir, modeId: snapshot.id, projectRoot: rootNow(), cwd: opts.cwd(), tool: now.tool, args: params, timeoutMs, maxOutputBytes: cap, signal, ...(given ? { extraEnv: given.env } : {}), ...(confined ? { confine: opts.confine } : {}), moved });
				} finally {
					given?.done();
				}
				const failed = !run.aborted && (run.spawnError !== undefined || run.timedOut || run.exitCode !== 0);
				const text = `${formatToolRun(run, timeoutMs, cap)}${failed && program && "cutOff" in program ? `\n\n${program.cutOff}` : ""}`;
				if (run.spawnError || run.runnerFailed || run.timedOut || run.aborted) throw new Error(text);
				return {
					content: [{ type: "text", text }],
					details: { mode: snapshot.id, tool: tool.name, exitCode: run.exitCode, signal: run.signal, truncated: run.truncated, durationMs: run.durationMs },
				};
			},
		};
	});
}

/**
 * A tool withdrawn: pi can't unregister a tool, so turning a mode off removes its tools from the
 * active set and re-registers each under the same name hidden (unreachable by the model and by
 * scripts), with an execute that refuses.
 */
export function withdrawnDefinition(name: string) {
	return {
		name,
		label: name,
		description: "Unavailable: its project mode is off.",
		parameters: { type: "object", properties: {} } as never,
		exposure: "hidden" as const,
		async execute(): Promise<never> {
			throw new Error("This project mode tool is unavailable: its mode is off.");
		},
	};
}

/**
 * The project-tools slot's name: the file name a pi worker's extension list gives it, under a `mode` folder
 * (subagents' PROJECT_TOOLS_WORKER_EXTENSION). No such file exists: Sova's loader (own-code.ts modeFileOf)
 * knows the slot by this name and loads its own module there. The name is the one older workers' recorded
 * lists carry, so keep it.
 */
export const PROJECT_TOOLS_WORKER_SLOT = "project-tools-worker.ts";
/** Names the file a worker reads its project modes' copies from (the worker's project-tools slot, which Sova fills). */
export const PROJECT_TOOLS_FILE_ENV = "SOVA_PROJECT_TOOLS_FILE";
/** Where `writeWorkerToolsFile` keeps the hand-off files, under the agent dir. */
export const WORKER_TOOLS_DIR = ["sova", "project-tools"] as const;

/** The copies a worker is handed: those with tools, and every owned one, so the worker can be told when its owner takes it away. */
const handedOver = (copy: ProjectModeSnapshot): boolean => copy.tools.length > 0 || copy.owner !== undefined;

/**
 * Hand a worker the copies of the parent's project modes that have tools, and of any with an owner: one file per distinct set,
 * named by the sha256 of its content under `<agentDir>/sova/project-tools/` (written once, atomically,
 * 0600; a resumed worker still finds it). Returns its path for PROJECT_TOOLS_FILE_ENV, or undefined
 * when there is none (the worker then loads nothing).
 */
export function writeWorkerToolsFile(agentDir: string, copies: readonly ProjectModeSnapshot[]): string | undefined {
	const withTools = copies.filter(handedOver);
	if (withTools.length === 0) return undefined;
	const body = `${JSON.stringify({ v: 1, modes: withTools })}\n`;
	const dir = join(agentDir, ...WORKER_TOOLS_DIR);
	const file = join(dir, `${createHash("sha256").update(body).digest("hex")}.json`);
	try {
		if (readFileSync(file, "utf8") === body) return file;
	} catch {
		// Not written yet.
	}
	mkdirSync(dir, { recursive: true });
	const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
	writeFileSync(tmp, body, { mode: 0o600 });
	renameSync(tmp, file);
	return file;
}

/** The copies a hand-off file holds: well-formed ones with tools or an owner only; none for a missing or damaged file. */
export function readWorkerToolsFile(file: string): ProjectModeSnapshot[] {
	try {
		const data = JSON.parse(readFileSync(file, "utf8")) as { v?: unknown; modes?: unknown };
		if (data?.v !== 1 || !Array.isArray(data.modes)) return [];
		return data.modes.filter((copy): copy is ProjectModeSnapshot => isProjectModeSnapshot(copy) && handedOver(copy));
	} catch {
		return [];
	}
}
