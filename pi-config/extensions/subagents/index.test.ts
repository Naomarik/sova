import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { visibleWidth } from "@earendil-works/pi-tui";
import { createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import { fauxAssistantMessage, fauxProvider, fauxToolCall, validateToolArguments } from "@earendil-works/pi-ai";
import * as os from "node:os";
import { CLAUDE_CODE_EXTENSION, MARKER_EXTENSION, MODEL_LEVELS_EXTENSION, OWN_MODE_EXTENSION, PROVIDER_LIMITS_EXTENSION, SPEC_CORE_DIR, SPEC_WORKER_EXTENSION, SPEC_HOOK_STATE, MEMBER_EXTENSION, PROJECT_TOOLS_WORKER_EXTENSION, REMOTE_EXTENSION, registerSubagents, boundedText, installedPackageDir, resolveExtensionSource, isRetiredWebSource, RETIRED_WEB_NOTE, type SubagentsOptions } from "./index.ts";
import { CLAUDE_PROVIDER_FLAG } from "../claude-code/provider/index.ts";
import { claudeOffer } from "../claude-code/catalog.ts";
import { placeholderDir } from "../remote/argv.ts";
import { REMOTE_SESSION_EVENT } from "../remote/workers.ts";
import { MODE_DISCOVER_EVENT, MODE_STATE_EVENT } from "../mode/state.ts";
/** The retired worker-ledger variable: no worker is given it now. */
const LEDGER_ENV = "SOVA_SPEC_LEDGER";
import { workerSpecBrief } from "./spec-brief.ts";
import { SANDBOX_DISCOVER_EVENT, SANDBOX_STATE_EVENT, type SandboxStateEvent, type WorkerLaunch } from "../sandbox/state.ts";
import { SHARED_DIR_ENV } from "../sandbox/shared-folder.ts";
import { C, CD, LIST, put, tree as agreedTree } from "./tests/agreed-tree.ts";
import { MODE_WORKER_DISCOVER_EVENT, MODE_WORKER_EVENT, WORKER_ROLE_DISCOVER_EVENT, WORKER_ROLE_EVENT, type ModeWorkerEvent } from "../mode/events.ts";
import { NAMED_CARD_HEADING, NAMED_CARD_OPENING, workerCardHeldText, workerCardReferenceHeldText } from "../mode/align.ts";
import workerMarkExtension from "./worker-mark.ts";
import { CLAUDE_CODE_PROVIDER_FLAG } from "./runner.ts";
import { ChatWorker } from "./chat-worker.ts";
import { WORKER_HOST_EVENT, type WorkerHost } from "./worker-host.ts";
import { MEMBER_ENV, awaitResponse, decodeMemberContext, memberPaths, memberToolNames, readInbox, requestId, writeRequest, type MailboxRequest } from "./mailbox.ts";
import { readMemberItems, writeInboxCaps, type InboxItem } from "./inbox.ts";
import { WAKE_FOOTER } from "./delivery.ts";
import { legacyProfile, NO_HELPER_PROFILE_ENV } from "./subagent-profiles.ts";
import { readTeamDefaults } from "./team-defaults.ts";
import { slimForms } from "./slim.ts";
import { RELOOKUP_RULE } from "./policy.ts";

// These tests are about the team machinery: a chat with no helper profile unless its agent dir's default names
// one (freshAgentDir's "off" names none). Routing tests write their own profile.
process.env[NO_HELPER_PROFILE_ENV] = "1";

import { BACKEND_DIALOG_EVENT, BACKEND_REGISTER_EVENT, BACKEND_DISCOVER_EVENT, registerBackend, type BackendRegistration } from "./contracts.ts";
import { at, defined } from "./tests/at.ts";

/** The item id a team tool's answer names ("… item i_N"), failing the test when it names none. */
const itemId = (text: string) => at(defined(/item (i_\w+)/.exec(text), `an item id in ${JSON.stringify(text)}`), 1);

function eventBus() {
	const listeners = new Map<string, Set<(data: unknown) => void>>();
	return {
		on(name: string, handler: (data: unknown) => void) {
			if (!listeners.has(name)) listeners.set(name, new Set());
			listeners.get(name)!.add(handler);
			return () => { listeners.get(name)?.delete(handler); };
		},
		emit(name: string, data: unknown) { for (const handler of listeners.get(name) ?? []) handler(data); },
	};
}

/** A path that is never created: the user's real ~/.pi/agent model policy must not decide what a
 *  test sees. Tests about the policy pass their own file (see the policy tests below). */
const NO_POLICY_FILE = path.join(os.tmpdir(), "subagents-tests-absent-policy.json");
/** Likewise the agent dir: a fresh one per harness, with no team-defaults.json, so every team's coordinator
 *  (ag_01, first) and monitor (last) run on the chat's own model. Never one shared path: every team writes
 *  its handover notes there and the first read seeds a profile library there, which later tests would read. */
const freshAgentDir = () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "subagents-tests-agent-"));
	// Off by default: under any other profile every member needs a work kind (or a model), and
	// these tests are about the team machinery, not routing. Routing tests write their own profile.
	fs.writeFileSync(path.join(dir, "subagent-profiles-default.json"), JSON.stringify({ version: 1, default: "off" }));
	return dir;
};

/** A Claude sign-in on this computer (a throwaway Claude Code directory, named by CLAUDE_CONFIG_DIR) until the returned call. */
function signInClaude(): () => void {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "subagents-tests-claude-"));
	fs.writeFileSync(path.join(dir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "t" } }));
	const held = process.env.CLAUDE_CONFIG_DIR;
	process.env.CLAUDE_CONFIG_DIR = dir;
	return () => {
		if (held === undefined) delete process.env.CLAUDE_CONFIG_DIR;
		else process.env.CLAUDE_CONFIG_DIR = held;
		fs.rmSync(dir, { recursive: true, force: true });
	};
}

/** Every work kind on the harness chat's own model (pi/test/model at high), as mode-delegate.json. */
const OWN_MODEL_ROUTES = { version: 1, profiles: Object.fromEntries(["planning", "investigation", "routine", "complex"].map((k) => [k, { primary: { backend: "pi", model: "test/model", effort: "high" }, fallback: null }])) };
/**
 * A team call's members with kind "routine" filled in where a member names neither a kind nor a
 * model nor a backend: these tests are about the team machinery, and under any profile but Off a
 * member needs a kind. Refusal and routing tests use callRaw.
 */
const withKinds = (name: string, params: any): any => {
	if ((name !== "team_create" && name !== "team_add") || !Array.isArray(params?.members)) return params;
	return { ...params, members: params.members.map((m: any) => (m && typeof m === "object" && m.kind === undefined && m.model === undefined && m.backend === undefined ? { ...m, kind: "routine" } : m)) };
};
/** The session's folder: under no spec, so no draft of this checkout can change what a worker is handed. */
const NO_SPEC_DIR = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-cwd-")));
/** pi-config itself, for the tests that name its files by relative path; none of them turns spec on. */
const PI_CONFIG_DIR = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
process.on("exit", () => fs.rmSync(NO_SPEC_DIR, { recursive: true, force: true }));
function harness(bus = eventBus(), options: SubagentsOptions = {}, flags: Record<string, unknown> = {}) {
	const ownAgentDir = options.agentDir === undefined ? freshAgentDir() : undefined;
	options = { policyFile: NO_POLICY_FILE, agentDir: ownAgentDir, ...options };
	const tools = new Map<string, any>();
	const commands = new Map<string, any>();
	const events = new Map<string, any>();
	const workers: any[] = [];
	const notices: any[] = [];
	const messages: any[] = [];
	const userMessages: any[] = [];
	const updates: any[] = [];
	const appended: any[] = [];
	const ctx: any = {
		cwd: NO_SPEC_DIR,
		mode: "tui",
		hasUI: true,
		thinkingLevel: "high",
		isIdle: () => true,
		model: { provider: "test", id: "model" },
		sessionManager: { getEntries: () => [], getSessionFile: () => undefined as string | undefined },
		modelRegistry: {
			find: (p: string, m: string) => (p === "test" && m === "model" ? { provider: p, id: m } : undefined),
		},
		ui: { setStatus() {}, notify: (...a: any[]) => notices.push(a) },
	};
	registerSubagents(
		{
			events: bus,
			registerTool: (t: any) => tools.set(t.name, t),
			on: (e: string, f: any) => events.set(e, f),
			registerCommand: (name: string, command: any) => commands.set(name, command),
			registerShortcut() {},
			registerFlag() {},
			getFlag: (name: string) => flags[name],
			appendEntry: (customType: unknown, data: unknown) => appended.push({ customType, data }),
			getAgentDir: () => path.resolve(fileURLToPath(new URL("../../", import.meta.url))),
			getActiveTools: () => ["read", "bash", "agent_spawn"],
			sendMessage: (...m: any[]) => messages.push(m),
			sendUserMessage: (...m: any[]) => userMessages.push(m),
		} as any,
		(options, handlers) => {
			const worker: any = {
				...options,
				wake: options.wake ?? true,
				extensions: options.extensions ?? [],
				forked: Boolean(options.forkSession),
				status: "running",
				error: undefined,
				transcript: [],
				usage: { input: 0, output: 0, turns: 0 },
				steerCount: 0,
				isFinished() {
					return ["killed", "done", "error"].includes(this.status);
				},
				isSettled() {
					return this.isFinished() || this.status === "waiting";
				},
				finalOutput() {
					return this.output ?? "";
				},
				change() { handlers.onChange(); },
				async steer(message: string, signal?: AbortSignal, mode?: string) {
					this.lastSteer = { message, signal, mode };
					(this.steered ??= []).push({ message, mode });
					this.steerCount++;
					this.status = "running";
					return { ok: true };
				},
				async kill() {
					await new Promise((r) => setTimeout(r, 5));
					this.status = "killed";
				},
				async dispose() {
					await this.kill();
					this.disposed = true;
				},
				exit() {
					this.status = "done";
					this.processAlive = false;
					handlers.onExit(this);
				},
				settle(error?: string, status = "waiting") {
					this.status = status;
					this.error = error;
					handlers.onSettled(this);
				},
			};
			workers.push(worker);
			return worker;
		},
		options,
	);
	return {
		bus,
		workers,
		ctx,
		notices,
		messages,
		userMessages,
		updates,
		appended,
		tools,
		commands,
		/** A tool call; team_create and team_add members that name neither a kind nor a model get kind "routine" (see withKinds). */
		call: (name: string, params: any = {}, signal?: AbortSignal) =>
			tools.get(name).execute("test", withKinds(name, params), signal, (partial: any) => updates.push(partial), ctx),
		/** A tool call exactly as given. */
		callRaw: (name: string, params: any = {}, signal?: AbortSignal) =>
			tools.get(name).execute("test", params, signal, (partial: any) => updates.push(partial), ctx),
		event: (name: string, data: any) => events.get(name)?.(data, ctx),
		start: () => events.get("session_start")({}, ctx),
		close: async () => {
			await events.get("session_shutdown")({}, ctx);
			if (ownAgentDir) fs.rmSync(ownAgentDir, { recursive: true, force: true });
		},
	};
}

function fakeBackend(created: any[]): BackendRegistration {
	return {
		version: 1,
		id: "native-cli",
		validate(spec) {
			if (spec.fork || spec.extensions !== undefined || spec.agentType !== undefined) throw new Error("Unsupported Claude option");
			if (spec.model === "invalid") throw new Error("Invalid Claude model");
		},
		prepare(spec, ctx) {
			assert.ok(ctx.cwd);
			return { model: spec.model ?? "claude-sonnet-5-5", backendOptions: { permissionMode: "default", ...spec.backendOptions } };
		},
		create(options, handlers) {
			const worker: any = {
				...options, extensions: [], status: "running", processAlive: true, transcript: [],
				usage: { input: 0, output: 0, turns: 0 }, steerCount: 0,
				isFinished() { return this.status === "killed"; },
				isSettled() { return this.status !== "running"; },
				finalOutput() { return "Claude result"; },
				async steer(message: string, signal?: AbortSignal, mode?: string) {
					this.lastSteer = { message, signal, mode }; this.steerCount++; return { ok: true };
				},
				async kill() { this.status = "killed"; },
				async dispose() { this.disposed = true; await this.kill(); },
				settle() { this.status = "waiting"; handlers.onSettled(this); },
			};
			created.push(worker);
			return worker;
		},
	};
}

test("worker snapshots answer before startup and publish bounded background state without UI", async () => {
	const h = harness();
	const snapshots: { workers: Record<string, unknown>[] }[] = [];
	const off = h.bus.on("subagents:workers-snapshot", data => snapshots.push(data as { workers: Record<string, unknown>[] }));
	const request = () => h.bus.emit("subagents:workers-request", { version: 1 });
	h.ctx.hasUI = false;
	h.ctx.mode = "json";
	try {
		request();
		const noUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, workers: 0 };
		assert.deepEqual(snapshots.slice(), [{ version: 1, workerUsage: noUsage, workers: [] }]); // a copy, so the assertion leaves the list's type unnarrowed
		h.bus.emit("subagents:workers-request", { version: 2 });
		assert.equal(snapshots.length, 1);
		await h.start();
		assert.deepEqual(snapshots.at(-1), { version: 1, workerUsage: noUsage, workers: [] });
		await h.call("agent_spawn", { prompt: "background task", wake: false });
		const a = h.workers[0];
		assert.deepEqual(at(snapshots, -1).workers, [{ id: a.id, name: a.name,
			status: "running", model: "test/model", preview: "No response yet.", backend: "pi", effort: "high", turns: 0 }]);
		// Additive presence fields come straight from the Worker; unset/invalid values are omitted.
		Object.assign(a, { startedAt: 1_000, lastActivity: 2_000, endedAt: Number.NaN, taskOutcome: "bogus" });
		request();
		assert.deepEqual(at(at(snapshots, -1).workers, 0), { id: a.id, name: a.name, status: "running", model: "test/model",
			preview: "No response yet.", backend: "pi", effort: "high", startedAt: 1_000, lastActivity: 2_000, turns: 0 });
		// The live process's pid rides the in-process event only (Sova's resource monitor); the
		// sessions extension never copies it into the on-disk record (sessions/workers.test.ts).
		// Omitted once the process is gone, and when absent or not a positive integer.
		Object.assign(a, { pid: 4242, processAlive: true });
		request();
		assert.equal(at(at(snapshots, -1).workers, 0).pid, 4242);
		a.processAlive = false;
		request();
		assert.ok(!("pid" in at(at(snapshots, -1).workers, 0)));
		a.processAlive = true;
		for (const pid of [0, -1, 1.5, Number.NaN, undefined]) {
			a.pid = pid;
			request();
			assert.ok(!("pid" in at(at(snapshots, -1).workers, 0)), String(pid));
		}
		Object.assign(a, { pid: undefined, processAlive: undefined });
		for (const [taskOutcome, outcome] of [["success", "success"], ["error", "error"], ["aborted", "aborted"], [undefined, undefined]]) {
			a.taskOutcome = taskOutcome;
			request();
			assert.equal(at(at(snapshots, -1).workers, 0).outcome, outcome);
			assert.equal("outcome" in at(at(snapshots, -1).workers, 0), outcome !== undefined);
		}
		a.endedAt = 3_000;
		request();
		assert.equal(at(at(snapshots, -1).workers, 0).endedAt, 3_000);
		a.endedAt = undefined;
		// The worker's own transcript path and backend session id; empty or non-string values are omitted.
		Object.assign(a, { sessionFile: "/tmp/sessions/worker.jsonl", sessionId: "0199-worker" });
		request();
		assert.deepEqual(at(at(snapshots, -1).workers, 0), { id: a.id, name: a.name, status: "running", model: "test/model",
			preview: "No response yet.", backend: "pi", sessionFile: "/tmp/sessions/worker.jsonl", sessionId: "0199-worker",
			effort: "high", startedAt: 1_000, lastActivity: 2_000, turns: 0 });
		Object.assign(a, { sessionFile: "", sessionId: 42 });
		request();
		for (const key of ["sessionFile", "sessionId"]) assert.ok(!(key in at(at(snapshots, -1).workers, 0)), key);
		Object.assign(a, { sessionFile: undefined, sessionId: undefined });
		// The effort it was spawned with (inherited from the parent here); empty, non-string or unknown ⇒ omitted.
		for (const effort of ["", 7, undefined]) {
			a.effort = effort;
			request();
			assert.ok(!("effort" in at(at(snapshots, -1).workers, 0)), String(effort));
		}
		a.effort = "high";
		// Privacy: cwd, pid, and task text never cross the bus.
		for (const key of ["cwd", "pid", "task", "prompt"]) assert.ok(!(key in at(at(snapshots, -1).workers, 0)), key);
		assert.ok(!JSON.stringify(snapshots.at(-1)).includes("background task"));
		a.output = "x".repeat(5000);
		a.change(); // Runner callback, not a parent tool event or an open monitor.
		await new Promise(resolve => setTimeout(resolve, 150));
		assert.equal(at(at(snapshots, -1).workers, 0).preview, "x".repeat(320));
		a.settle("failure ".repeat(100));
		await new Promise(resolve => setTimeout(resolve, 150));
		assert.equal(at(at(snapshots, -1).workers, 0).status, "waiting");
		assert.equal(at(at(snapshots, -1).workers, 0).preview, a.error.slice(0, 320));
		a.settle("startup failed", "error");
		await new Promise(resolve => setTimeout(resolve, 150));
		assert.equal(at(at(snapshots, -1).workers, 0).status, "error");
		assert.equal(at(at(snapshots, -1).workers, 0).preview, "startup failed");
		// Snapshots must not expose mutable manager objects.
		at(at(snapshots, -1).workers, 0).name = "consumer mutation";
		request();
		assert.equal(at(at(snapshots, -1).workers, 0).name, a.name);
		a.error = undefined;
		a.exit();
		await new Promise(resolve => setTimeout(resolve, 150));
		assert.equal(at(at(snapshots, -1).workers, 0).status, "done");
		// Pending refreshes cannot republish workers after shutdown.
		a.change();
		const closing = h.close();
		assert.deepEqual(snapshots.at(-1), { version: 1, workers: [] }, "shutdown publishes neither workers nor a total");
		const count = snapshots.length;
		request();
		await closing;
		await new Promise(resolve => setTimeout(resolve, 150));
		assert.equal(snapshots.length, count);
	} finally { off(); await h.close(); }
});

test("worker snapshots carry the effort each worker was spawned with", async () => {
	const h = harness();
	const snapshots: any[] = [];
	const off = h.bus.on("subagents:workers-snapshot", data => snapshots.push(data));
	try {
		await h.start();
		await h.call("agent_spawn", { prompt: "low effort task", effort: "low", wake: false });
		await h.call("agent_spawn", { prompt: "inheriting task", wake: false });
		h.bus.emit("subagents:workers-request", { version: 1 });
		const [explicit, inherited] = snapshots.at(-1).workers;
		assert.equal(explicit.effort, "low", "an explicit spawn effort is published as-is");
		assert.equal(inherited.effort, "high", "an unset one publishes the parent level it inherited");
	} finally { off(); await h.close(); }
});

test("worker snapshots carry token counts and a session-lifetime total that survives eviction", async () => {
	const h = harness();
	const snapshots: any[] = [];
	const off = h.bus.on("subagents:workers-snapshot", data => snapshots.push(data));
	const request = () => h.bus.emit("subagents:workers-request", { version: 1 });
	const spend = (a: any, n: number) => Object.assign(a.usage, { input: n, output: n / 2, cacheRead: n * 10, cacheWrite: n, cost: n / 1000 });
	try {
		await h.call("agent_spawn", { agents: [{ prompt: "one" }, { prompt: "two" }] });
		request();
		assert.ok(snapshots.at(-1).workers.every((w: any) => !("usage" in w)), "a worker that spent nothing carries no usage");
		assert.deepEqual(snapshots.at(-1).workerUsage, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, workers: 2 });
		spend(h.workers[0], 100);
		spend(h.workers[1], 20);
		request();
		assert.deepEqual(snapshots.at(-1).workers[0].usage, { input: 100, output: 50, cacheRead: 1000, cacheWrite: 100, cost: 0.1 });
		const { cost, ...counts } = snapshots.at(-1).workerUsage;
		assert.deepEqual(counts, { input: 120, output: 60, cacheRead: 1200, cacheWrite: 120, workers: 2 });
		assert.ok(Math.abs(cost - 0.12) < 1e-9, "costs are summed as reported, not rounded");
		// Model replies ride top-level beside usage (sessions WorkerEntry.turns), so a usage trim keeps them.
		h.workers[0].usage.turns = 3;
		request();
		assert.equal(snapshots.at(-1).workers[0].turns, 3);
		assert.equal(snapshots.at(-1).workers[1].turns, 0, "a live worker with no reply yet has a known 0");
		// Garbage from a backend counts as 0 and never reaches a consumer.
		Object.assign(h.workers[1].usage, { input: Number.NaN, output: -5, cacheRead: "1000", cacheWrite: Infinity, cost: undefined });
		request();
		assert.ok(!("usage" in snapshots.at(-1).workers[1]), "all-garbage counts read as 0, so no usage is published");
		assert.deepEqual(snapshots.at(-1).workerUsage,
			{ input: 100, output: 50, cacheRead: 1000, cacheWrite: 100, cost: 0.1, workers: 2 });
		spend(h.workers[1], 20);
		// Retention evicts finished workers; their counts stay in the total, and so does their head count.
		for (let i = 0; i < 55; i++) {
			await h.call("agent_spawn", { prompt: `task ${i}` });
			spend(h.workers.at(-1), 2);
			h.workers.at(-1).settle(undefined, "done");
		}
		request();
		const total = snapshots.at(-1).workerUsage;
		assert.equal(snapshots.at(-1).workers.length, 52, "the list is capped");
		assert.equal(total.workers, 57, "the total counts every worker ever spawned");
		assert.equal(total.input, 100 + 20 + 55 * 2);
		assert.equal(total.cacheRead, (100 + 20 + 55 * 2) * 10);
		assert.ok(total.input > snapshots.at(-1).workers.reduce((n: number, w: any) => n + (w.usage?.input ?? 0), 0),
			"it is not the sum of the published rows");
	} finally { off(); await h.close(); }
});


test("worker snapshots include Claude and do not depend on working UI methods", async () => {
	const h = harness();
	const created: any[] = [];
	const offBackend = registerBackend(h.bus as any, fakeBackend(created));
	const snapshots: any[] = [];
	const off = h.bus.on("subagents:workers-snapshot", data => snapshots.push(data));
	h.ctx.ui.setStatus = () => { throw new Error("UI unavailable"); };
	try {
		await h.call("agent_spawn", { agents: [
			{ prompt: "Pi background task", wake: false },
			{ prompt: "Claude background task", backend: "native-cli", wake: false },
		] });
		assert.equal(snapshots.at(-1).workers.length, 2);
		assert.equal(snapshots.at(-1).workers[1].model, "claude-sonnet-5-5");
		assert.equal(snapshots.at(-1).workers[1].preview, "Claude result");
		assert.equal(snapshots.at(-1).workers[1].backend, "native-cli");
		assert.equal(snapshots.at(-1).workers[0].backend, "pi");
		created[0].settle();
		await new Promise(resolve => setTimeout(resolve, 150));
		assert.equal(snapshots.at(-1).workers[1].status, "waiting");
	} finally { off(); offBackend(); await h.close(); }
});

test("worker snapshots never publish an uncommitted failed spawn batch", async () => {
	const h = harness();
	const created: any[] = [];
	const backend = fakeBackend(created);
	const create = backend.create;
	backend.create = (options, handlers) => {
		if (created.length) throw new Error("factory failed");
		return create(options, handlers);
	};
	const offBackend = registerBackend(h.bus as any, backend);
	const snapshots: any[] = [];
	const off = h.bus.on("subagents:workers-snapshot", data => snapshots.push(data));
	try {
		await assert.rejects(h.call("agent_spawn", { prompt: "task", backend: "native-cli", count: 2 }), /factory failed/);
		h.bus.emit("subagents:workers-request", { version: 1 });
		assert.ok(snapshots.length);
		assert.ok(snapshots.every(snapshot => snapshot.workers.length === 0));
	} finally { off(); offBackend(); await h.close(); }
});

test("agent_models discovers active Pi and native backend models with explicit errors", async () => {
	const h = harness();
	let cliCalls = 0;
	h.ctx.modelRegistry.getAvailable = () => [{ provider: "ollama-cloud", id: "deepseek-v4.1-flash", name: "DeepSeek" }];
	const backend = { ...fakeBackend([]), listModels: async () => { cliCalls++; return [{ id: "claude-opus-5-5", name: "Opus", efforts: ["low", "medium"] }]; } };
	registerBackend(h.bus as any, backend);
	const signedOut = signInClaude();
	try {
		const pi = await h.call("agent_models", { query: "deepseek 4.1 flash", backend: "pi" });
		assert.equal(pi.details.models[0].id, "ollama-cloud/deepseek-v4.1-flash");
		assert.equal(cliCalls, 0);
		const all = await h.call("agent_models", {});
		assert.equal(all.details.models.length, 2 + claudeOffer().length, "pi, the registered backend, and claude-code's catalog");
		assert.equal(all.details.models.find((m: any) => m.backend === "native-cli").efforts[0], "low");
		assert.deepEqual(all.details.models.filter((m: any) => m.backend === "claude-code").map((m: any) => m.id).sort(), claudeOffer().map((m) => m.id).sort());
		assert.ok(all.details.backends.includes("claude-code"));
		assert.equal(cliCalls, 1);
		assert.equal((await h.call("agent_models", { backend: "missing" })).details.errors[0].backend, "missing");
		const limited = await h.call("agent_models", { limit: 1 });
		assert.equal(limited.details.models.length, 1);
		assert.equal(limited.details.totalMatches, 2 + claudeOffer().length);
	} finally { signedOut(); await h.close(); }
});

test("agent_models leaves Claude out, on either backend, where no Claude login is connected, and says why when asked for it; a chat already on Claude keeps it", async () => {
	const h = harness();
	h.ctx.modelRegistry.getAvailable = () => [
		{ provider: "ollama-cloud", id: "deepseek-v4.1-flash", name: "DeepSeek" },
		{ provider: "claude-code-cli", id: "claude-opus-5-5", name: "Opus 5.5" },
	];
	const ids = async (params: Record<string, unknown> = {}) => {
		const r = await h.call("agent_models", params);
		return { ids: r.details.models.map((m: any) => `${m.backend}:${m.id}`).sort(), backends: r.details.backends, errors: r.details.errors, text: r.content[0].text as string };
	};
	const WHY = /no Claude login is connected on this computer/;
	try {
		const none = await ids();
		assert.deepEqual(none.ids, ["pi:ollama-cloud/deepseek-v4.1-flash"]);
		assert.deepEqual(none.backends, ["pi"]);
		assert.doesNotMatch(none.text, /claude/i, "a plain list says nothing of Claude");
		for (const params of [{ query: "opus" }, { backend: "claude-code" }]) {
			const asked = await ids(params);
			assert.deepEqual(asked.ids, [], JSON.stringify(params));
			assert.match(asked.text, WHY, JSON.stringify(params));
		}
		assert.doesNotMatch((await ids({ query: "no such model" })).text, WHY, "a search Claude wouldn't have matched either");
		const signedOut = signInClaude();
		try {
			const on = await ids();
			assert.deepEqual(on.ids, [...claudeOffer().map((m) => `claude-code:${m.id}`), "pi:claude-code-cli/claude-opus-5-5", "pi:ollama-cloud/deepseek-v4.1-flash"].sort(), "signed in meanwhile: no reload needed");
			assert.deepEqual(on.backends, ["pi", "claude-code"]);
		} finally { signedOut(); }
		h.ctx.model = { provider: "claude-code-cli", id: "claude-opus-5-5" };
		assert.ok((await ids()).ids.includes("claude-code:claude-opus-5-5"), "the chat itself runs on Claude, whatever the files say");
	} finally { await h.close(); }
});

test("a spawn that names no backend, model or effort runs on the chat's own, a Claude Code chat's included", async () => {
	for (const [provider, id] of [["test", "model"], ["claude-code-cli", "claude-opus-5-5"]] as const) {
		const h = harness();
		h.ctx.model = { provider, id };
		try {
			await h.call("agent_spawn", { prompt: "go", wake: false });
			const w = h.workers.at(-1);
			assert.deepEqual([w.model, w.effort], [`${provider}/${id}`, "high"]);
		} finally { await h.close(); }
	}
});

test("/subagents and /agents only open the monitor: arguments are ignored, no model picker or editor text", async () => {
	const h = harness();
	h.ctx.modelRegistry.getAvailable = () => [{ provider: "ollama-cloud", id: "deepseek-v4.1-flash", name: "DeepSeek" }];
	const opened: string[] = [];
	h.ctx.ui.custom = async (factory: any) => new Promise((resolve) => {
		const view = factory({ requestRender() {} }, { fg: (_: string, text: string) => text }, {}, resolve);
		opened.push(view.constructor.name);
		resolve(undefined);
	});
	h.ctx.ui.select = async () => { throw new Error("no picker"); };
	h.ctx.ui.setEditorText = () => { throw new Error("no editor text"); };
	try {
		for (const name of ["subagents", "agents"]) {
			const command = h.commands.get(name);
			assert.equal(command.description, "Open the subagent monitor");
			assert.equal(command.getArgumentCompletions, undefined);
			await command.handler("models deepseek 4.1 flash", h.ctx);
		}
		assert.deepEqual(opened, ["AgentsModal", "AgentsModal"]);
		assert.equal(h.workers.length, 0);
	} finally { await h.close(); }
});

test("a claude-code team member is a pi worker on the Claude Code provider: its model, effort, tools and the member extension", async () => {
	const h = harness();
	try {
		await h.call("team_create", {
			name: "claude",
			objective: "Claude members run on Sova's tools",
			defaults: { backend: "claude-code" },
			members: [{ role: "builder", prompt: "build", tools: ["Read", "Glob", "bash"], effort: "xhigh" }],
		});
		const w = h.workers[1]; // after Sova's coordinator
		assert.equal(w.backend, "pi");
		assert.equal(w.model, "claude-code-cli/claude-sonnet-5-6");
		assert.equal(w.effort, "xhigh");
		assert.deepEqual(w.tools, ["read", "find", "bash"]);
		assert.ok(w.extensions.includes(MEMBER_EXTENSION));
		assert.ok(w.extensions.includes(CLAUDE_CODE_EXTENSION));
		assert.equal(w.flags[CLAUDE_CODE_PROVIDER_FLAG], true);
		assert.ok(decodeMemberContext(w.env?.[MEMBER_ENV]), "the member identity rides the pi worker's env");
		assert.equal(w.mcpServers, undefined);
	} finally { await h.close(); }
});

test("claude-code spawns: catalog ids, Claude tool names, effort and backendOptions map onto the pi worker, or are refused with the reason", async () => {
	const h = harness();
	try {
		h.ctx.modelRegistry.find = () => undefined; // the child registers the provider itself
		await h.call("agent_spawn", { prompt: "old id", backend: "claude-code", model: "opus[1m]", wake: false });
		assert.equal(h.workers[0].model, "claude-code-cli/claude-opus-5-6", "an old id runs as its catalog id");
		assert.equal(h.workers[0].effort, "medium");
		assert.deepEqual(h.workers[0].tools, ["read", "bash", "edit", "write", "grep", "find", "ls"]);
		await h.call("agent_spawn", { prompt: "plan", backend: "claude-code", backendOptions: { permissionMode: "plan" }, wake: false });
		assert.deepEqual(h.workers[1].tools, ["read", "grep", "find", "ls"]);
		await h.call("agent_spawn", { prompt: "unknown", backend: "claude-code", model: "claude-opus-6", wake: false });
		assert.equal(h.workers[2].model, "claude-code-cli/claude-opus-6");
		assert.equal(h.workers[2].flags["claude-code-model"], "claude-opus-6", "an id the catalog doesn't know is registered by the child");
		const r = await h.call("agent_spawn", { prompt: "unknown again", backend: "claude-code", model: "claude-opus-6", wake: false });
		assert.match(r.content[0].text, /Not verified: claude-opus-6 is not in Sova's Claude catalog\. It will still be used\./);
		await assert.rejects(h.call("agent_spawn", { prompt: "x", backend: "claude-code", tools: ["WebFetch"] }), /Claude workers run on Sova's tools: .*"WebFetch" has no equivalent/);
		await assert.rejects(h.call("agent_spawn", { prompt: "x", backend: "claude-code", backendOptions: { permissionMode: "manual" } }), /permissionMode manual is not supported/);
		await assert.rejects(h.call("agent_spawn", { prompt: "x", backend: "claude-code", backendOptions: { maxBudgetUsd: 1 } }), /maxBudgetUsd is not supported/);
		await assert.rejects(h.call("agent_spawn", { prompt: "x", backend: "claude-code", backendOptions: { allowedTools: ["Bash(git:*)"] } }), /allowedTools is not supported/);
		await assert.rejects(h.call("agent_spawn", { prompt: "x", backend: "claude-code", effort: "minimal" }), /Claude effort must be low, medium, high, xhigh, or max/);
		await assert.rejects(h.call("agent_spawn", { prompt: "x", backend: "claude-code", model: "zai/glm-5.3" }), /Claude model must be a Claude model ID/);
		assert.equal(h.workers.length, 4, "a refused spec starts nothing");
		const listed = await h.call("agent_list");
		assert.equal(listed.details.agents[0].backend, "pi");
	} finally { await h.close(); }
});

for (const order of ["backend-first", "host-first"] as const) {
	test(`backend discovery is load-order independent: ${order}`, async () => {
		const bus = eventBus();
		const created: any[] = [];
		const backend = fakeBackend(created);
		let off: (() => void) | undefined;
		if (order === "backend-first") off = registerBackend(bus as any, backend);
		const h = harness(bus);
		if (order === "host-first") off = registerBackend(bus as any, backend);
		try {
			h.ctx.modelRegistry.find = () => { throw new Error("Pi registry must not be consulted"); };
			await h.start();
			const r = await h.call("agent_spawn", { prompt: "task", backend: "native-cli", backendOptions: { permissionMode: "plan" } });
			assert.equal(h.workers.length, 0);
			assert.equal(created.length, 1);
			assert.equal(created[0].model, "claude-sonnet-5-5");
			assert.equal(created[0].effort, undefined);
			assert.equal(created[0].tools, undefined);
			assert.equal(created[0].backendOptions.permissionMode, "plan");
			assert.equal(r.details.spawned[0].backend, "native-cli");
			created[0].settle();
			assert.equal(h.messages.length, 1);
			const listed = await h.call("agent_list");
			assert.equal(listed.details.agents[0].backend, "native-cli");
			const signal = new AbortController().signal;
			await h.call("agent_steer", { id: "ag_01", message: "next", mode: "followUp" }, signal);
			assert.deepEqual(created[0].lastSteer, { message: "next", signal, mode: "followUp" });
		} finally {
			await h.close(); off?.();
		}
		assert.equal(created[0].disposed, true);
	});
}

test("monitor aliases compose steering without destroying the monitor", async () => {
	const h = harness();
	let view: any;
	let done: (value: null) => void;
	const visibility: boolean[] = [];
	let focusCount = 0;
	h.ctx.ui.custom = (factory: any, options: any) => new Promise((resolve) => {
		done = resolve;
		options.onHandle({ setHidden: (hidden: boolean) => visibility.push(hidden), focus: () => focusCount++ });
		view = factory({ requestRender() {} }, { fg: (_: string, text: string) => text }, {}, resolve);
	});
	h.ctx.ui.editor = async () => "next instructions";
	try {
		assert.ok(h.commands.has("agents")); assert.ok(h.commands.has("subagents"));
		await h.call("agent_spawn", { prompt: "task" });
		const opened = h.commands.get("subagents").handler("", h.ctx);
		let accept!: () => void;
		const acceptance = new Promise<void>((resolve) => { accept = resolve; });
		const steer = h.workers[0].steer.bind(h.workers[0]);
		h.workers[0].steer = async (...args: any[]) => { await acceptance; return steer(...args); };
		const pending = view.host.steerAgent("ag_01", "followUp");
		await Promise.resolve();
		// The monitor is usable even though delivery acceptance has not arrived.
		assert.deepEqual(visibility, [true, false]); assert.equal(focusCount, 1);
		assert.equal(h.workers[0].steerCount, 0);
		await view.host.steerAgent("ag_01", "redirect");
		assert.deepEqual(visibility, [true, false]); // composing guard still held
		accept(); await pending;
		assert.deepEqual(h.workers[0].lastSteer, { message: "next instructions", signal: undefined, mode: "followUp" });
		h.ctx.ui.editor = async () => undefined;
		await view.host.steerAgent("ag_01", "redirect");
		assert.equal(h.workers[0].steerCount, 1);
		assert.deepEqual(visibility, [true, false, true, false]);
		let finishEditor!: (text: string) => void;
		h.ctx.ui.editor = () => new Promise<string>((resolve) => { finishEditor = resolve; });
		const editingAtShutdown = view.host.steerAgent("ag_01", "redirect");
		assert.deepEqual(visibility, [true, false, true, false, true]);
		await h.close();
		finishEditor("late instructions"); await editingAtShutdown;
		assert.deepEqual(visibility, [true, false, true, false, true]); // no stale restoration
		assert.equal(h.workers[0].steerCount, 1);
		done!(null); await opened;
	} finally { await h.close(); }
});

test("backend dialog tokens hide the monitor until all close, without stale restoration", async () => {
	const h = harness();
	const visibility: boolean[] = [];
	let focusCount = 0;
	let view: any;
	h.ctx.ui.custom = (factory: any, options: any) => new Promise((resolve) => {
		view = factory({ requestRender() {} }, { fg: (_: string, text: string) => text }, {}, resolve);
		options.onHandle({ setHidden: (hidden: boolean) => visibility.push(hidden), focus: () => focusCount++ });
	});
	try {
		await h.call("agent_spawn", { prompt: "task" });
		const opened = h.commands.get("agents").handler("", h.ctx);
		h.event("ui_prompt_start", { kind: "custom" });
		h.event("ui_prompt_end", { kind: "custom" });
		assert.deepEqual(visibility, []);
		const dialog = (token: string, open: boolean) => h.bus.emit(BACKEND_DIALOG_EVENT, { version: 1, token, open });
		h.bus.emit(BACKEND_DIALOG_EVENT, { version: 2, token: "bad", open: true });
		h.bus.emit(BACKEND_DIALOG_EVENT, { version: 1, token: "", open: true });
		assert.deepEqual(visibility, []);
		dialog("one", true); dialog("one", true); dialog("two", true);
		assert.deepEqual(visibility, [true]);
		dialog("unknown", false); dialog("one", false);
		assert.deepEqual(visibility, [true]);
		dialog("two", false); dialog("two", false);
		assert.deepEqual(visibility, [true, false]); assert.equal(focusCount, 1);
		// Closing a backend dialog must not restore over an active composer.
		h.ctx.ui.editor = async () => {
			dialog("during-editor", true); dialog("during-editor", false);
			assert.deepEqual(visibility, [true, false, true]);
			return undefined;
		};
		await view.host.steerAgent("ag_01", "redirect");
		assert.deepEqual(visibility, [true, false, true, false]); assert.equal(focusCount, 2);
		// Conversely, editor completion cannot restore over an active backend dialog.
		h.ctx.ui.editor = async () => { dialog("outlasts-editor", true); return undefined; };
		await view.host.steerAgent("ag_01", "redirect");
		assert.deepEqual(visibility, [true, false, true, false, true]);
		dialog("outlasts-editor", false);
		assert.deepEqual(visibility, [true, false, true, false, true, false]);
		dialog("shutdown", true);
		await h.close(); await opened;
		dialog("shutdown", false); dialog("late", true); dialog("late", false);
		assert.deepEqual(visibility, [true, false, true, false, true, false, true]);
	} finally { await h.close(); }
});

test("transcript identifies backend sessions without files and discloses omitted history", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "task" });
		const worker = h.workers[0];
		worker.backend = "claude-code";
		worker.sessionId = "claude-session-123";
		worker.transcriptOmitted = { items: 7, approxBytes: 1234 };
		worker.transcript = [{ kind: "assistant", text: "retained output" }];
		let r = await h.call("agent_transcript", { id: worker.id, full: true });
		assert.match(r.content[0].text, /Session: claude-session-123/);
		assert.match(r.content[0].text, /7 earlier item\(s\) omitted, approximately 1234 bytes/);
		assert.equal(r.details.sessionId, "claude-session-123");
		assert.deepEqual(r.details.transcriptOmitted, { items: 7, approxBytes: 1234 });
		r = await h.call("agent_transcript", { id: worker.id });
		assert.match(r.content[0].text, /Session: claude-session-123/);
		worker.sessionFile = "/tmp/canonical.jsonl";
		r = await h.call("agent_transcript", { id: worker.id, full: true });
		assert.match(r.content[0].text, /Session: \/tmp\/canonical.jsonl/);
	} finally { await h.close(); }
});

test("completion summary states model, thinking level and non-pi backend", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "task" });
		const worker = h.workers[0];
		worker.sessionFile = "/tmp/s.jsonl";
		worker.output = "the answer";
		// Defaults: a pi worker inheriting the parent's model and thinking level.
		worker.model = undefined; worker.effort = undefined;
		let text = (await h.call("agent_transcript", { id: worker.id })).content[0].text;
		assert.match(text, /^### ag_01 \(.*\) — running/);
		assert.match(text, /\nSession: \/tmp\/s\.jsonl\n/);
		assert.match(text, /\nModel: child default · thinking: default\n/);
		assert.doesNotMatch(text, /backend:/);
		assert.match(text, /\nthe answer$/);
		// Explicit model/effort on a non-pi backend names all three.
		worker.model = "claude-opus-5-5"; worker.effort = "high"; worker.backend = "claude-code";
		text = (await h.call("agent_transcript", { id: worker.id })).content[0].text;
		assert.match(text, /\nModel: claude-opus-5-5 · thinking: high · backend: claude-code\n/);
		// Errors stay above the metadata; empty output is still disclosed.
		worker.backend = "pi"; worker.output = ""; worker.error = "boom";
		text = (await h.call("agent_transcript", { id: worker.id })).content[0].text;
		assert.match(text, /\nError: boom\nSession: .*\nModel: claude-opus-5-5 · thinking: high\n\(no output yet — task in progress\)$/);
	} finally { await h.close(); }
});

test("busy workers surface recent transcript activity instead of an empty task", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "task" });
		const worker = h.workers[0];
		worker.backend = "claude-code";
		worker.sessionId = "claude-session-123";
		// A tool-heavy Claude run: many tool items, no assistant text yet.
		worker.transcript = [
			{ kind: "task", text: "fix the menu" },
			...Array.from({ length: 40 }, (_, i) => ({
				kind: "tool" as const,
				toolName: i % 2 ? "Bash" : "Edit",
				text: i % 2 ? `{"command":"echo step ${i}"}` : `{"file_path":"/repo/src/File${i}.tsx"}`,
			})),
		];
		let text = (await h.call("agent_transcript", { id: worker.id })).content[0].text;
		assert.match(text, /— running\n/);
		assert.match(text, /Still working — no final answer yet\. Recent activity \(last 6 of 41 retained item\(s\)\):/);
		assert.match(text, /\[tool:Edit\] \{"file_path":"\/repo\/src\/File38\.tsx"\}/);
		assert.match(text, /\[tool:Bash\] \{"command":"echo step 39"\}/);
		assert.doesNotMatch(text, /step 2\d\b/); // only the bounded tail, not the whole run
		assert.match(text, /full: true for the retained transcript/);
		assert.ok(text.length < 2500);
		// Items are one clipped line each: a huge tool input cannot flood the summary.
		worker.transcript.push({ kind: "system", text: "x".repeat(50_000) });
		text = (await h.call("agent_transcript", { id: worker.id })).content[0].text;
		const line = text.split("\n").find((l: string) => l.includes("xxxxx"));
		assert.ok(line && line.length <= 200, `activity line not clipped: ${line?.length}`);
		// Partial assistant prose still wins over the activity tail while running.
		worker.output = "partial answer so far";
		text = (await h.call("agent_transcript", { id: worker.id })).content[0].text;
		assert.match(text, /\npartial answer so far$/);
		// A settled worker keeps the final-answer wording the completion message quotes.
		worker.output = "";
		worker.status = "waiting";
		worker.transcript = [];
		text = (await h.call("agent_transcript", { id: worker.id })).content[0].text;
		assert.match(text, /\(no output for this task\)$/);
	} finally { await h.close(); }
});

test("backend validation is atomic across mixed batches and fails closed without registration", async () => {
	const h = harness();
	const created: any[] = [];
	try {
		await assert.rejects(h.call("agent_spawn", { prompt: "x", backend: "native-cli" }), /unavailable backend/);
		h.bus.emit(BACKEND_REGISTER_EVENT, { ...fakeBackend(created), version: 2 });
		await assert.rejects(h.call("agent_spawn", { prompt: "x", backend: "native-cli" }), /unavailable backend/);
		h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(created));
		await assert.rejects(h.call("agent_spawn", { agents: [{ prompt: "pi" }, { prompt: "claude", backend: "native-cli", model: "invalid" }] }), /Invalid Claude model/);
		await assert.rejects(h.call("agent_spawn", { agents: [{ prompt: "claude", backend: "native-cli" }, { prompt: "pi", model: "missing/model" }] }), /Unknown model/);
		assert.equal(h.workers.length, 0); assert.equal(created.length, 0);
		await assert.rejects(h.call("agent_spawn", { agents: [{ prompt: "x", backend: "native-cli" }], backend: "pi" }), /^Error: backend is set beside agents and differently in agents\[0\]/);
		await assert.rejects(h.call("agent_spawn", { prompt: "x", backendOptions: {} }), /not supported/);
		await assert.rejects(h.call("agent_spawn", { prompt: "x", backend: "native-cli", fork: true }), /Unsupported/);
		await h.call("agent_spawn", { agents: [{ prompt: "pi" }, { prompt: "claude", backend: "native-cli", model: "claude-opus-5-5" }] });
		assert.equal(h.workers.length, 1); assert.equal(created.length, 1);
	} finally { await h.close(); }
});

test("model policy disables providers and models for spawns, teams and discovery", async () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-policy-harness-"));
	const policyFile = path.join(dir, "settings.json");
	const writePolicy = (providers: string[], models: string[]) =>
		fs.writeFileSync(policyFile, JSON.stringify({ version: 1, disabledProviders: providers, disabledModels: models }));
	const h = harness(eventBus(), { policyFile });
	const signedOut = signInClaude();
	h.ctx.modelRegistry.getAvailable = () => [
		{ provider: "test", id: "model", name: "Test Model" },
		{ provider: "zai", id: "glm-5.3", name: "GLM" },
	];
	const catalog = claudeOffer().map((m) => m.id);
	try {
		// No policy file yet: everything is spawnable and discoverable.
		let models = await h.call("agent_models", {});
		assert.deepEqual(models.details.models.map((m: any) => m.id).sort(), [...catalog, "test/model", "zai/glm-5.3"].sort());
		await h.call("agent_spawn", { prompt: "control", wake: false });
		assert.equal(h.workers.length, 1);

		// Disabled pi model: explicit picks, and the inherited parent model, are rejected with a reason.
		writePolicy([], ["test/model"]);
		await assert.rejects(h.call("agent_spawn", { prompt: "explicit", model: "test/model", wake: false }), /test\/model is disabled as a subagent model/);
		await assert.rejects(h.call("agent_spawn", { prompt: "explicit", model: "test/model", wake: false }), (e: Error) => e.message.includes(RELOOKUP_RULE), "the refusal tells the agent to look the user's name up again");
		await assert.rejects(h.call("agent_spawn", { prompt: "inherits parent", wake: false }), /test\/model is disabled as a subagent model/);

		// Disabled provider: any model of that provider is rejected, and hidden from discovery.
		writePolicy(["zai"], []);
		await assert.rejects(h.call("agent_spawn", { prompt: "provider gone", model: "zai/glm-5.3", wake: false }), /Provider zai is disabled/);
		models = await h.call("agent_models", {});
		assert.deepEqual(models.details.models.map((m: any) => m.id).sort(), [...catalog, "test/model"].sort());

		// Backend-level rules: a disabled backend id rejects model-less specs (their default is
		// still that provider's model) and explicit ones; single backend models can be disabled
		// under the "backend/model" spelling while the backend stays allowed.
		writePolicy(["claude-code"], []);
		await assert.rejects(h.call("agent_spawn", { prompt: "default model", backend: "claude-code", wake: false }), /Backend claude-code is disabled/);
		await assert.rejects(h.call("agent_spawn", { prompt: "explicit model", backend: "claude-code", model: "claude-sonnet-5-5", wake: false }), /Backend claude-code is disabled/);
		writePolicy([], ["claude-code/claude-opus-5-5"]);
		await assert.rejects(h.call("agent_spawn", { prompt: "opus gone", backend: "claude-code", model: "Claude-Opus-5-5", wake: false }), /claude-opus-5-5 is disabled/i, "the policy matches whatever the case; the catalog id runs");
		await assert.rejects(h.call("agent_spawn", { prompt: "opus gone", backend: "claude-code", model: "claude-opus-5-5", wake: false }), (e: Error) => e.message.includes(RELOOKUP_RULE));
		await h.call("agent_spawn", { prompt: "sonnet stays", backend: "claude-code", model: "claude-sonnet-5-5", wake: false });
		assert.equal(h.workers.at(-1).model, "claude-code-cli/claude-sonnet-5-5");
		models = await h.call("agent_models", { backend: "claude-code" });
		assert.deepEqual(models.details.models.map((m: any) => m.id).sort(), catalog.filter((id) => id !== "claude-opus-5-5").sort());

		// The team path shares spawnBatch, so a disabled member model is rejected there too.
		writePolicy([], ["claude-code/claude-sonnet-5-5"]);
		await assert.rejects(
			h.call("team_create", { name: "blocked", objective: "o", members: [{ role: "r", prompt: "p", backend: "claude-code", model: "claude-sonnet-5-5" }] }),
			/claude-sonnet-5-5 is disabled/,
		);
		await assert.rejects(
			h.call("team_create", { name: "blocked", objective: "o", members: [{ role: "r", prompt: "p", backend: "claude-code", model: "claude-sonnet-5-5" }] }),
			(e: Error) => e.message.includes(RELOOKUP_RULE),
			"a team create refused for a member's model carries the same rule",
		);

		// Nothing but the two allowed controls ever started.
		assert.equal(h.workers.length, 2);
	} finally {
		signedOut();
		fs.rmSync(dir, { recursive: true, force: true });
		await h.close();
	}
});

for (const killThrows of [false, true]) test(`factory failure rolls back the entire mixed batch (kill throws: ${killThrows})`, async () => {
	const h = harness();
	const created: any[] = [];
	const backend = fakeBackend(created);
	const create = backend.create;
	let release!: () => void;
	const cleanupGate = new Promise<void>(resolve => { release = resolve; });
	backend.create = (options, handlers) => {
		if (created.length === 2) throw new Error("later factory failed");
		const worker: any = create(options, handlers);
		const cleanup = async () => {
			worker.cleanupStarted = true;
			await cleanupGate;
			worker.status = "killed";
			worker.processAlive = false;
			handlers.onSettled(worker);
			handlers.onExit(worker);
		};
		worker.kill = () => {
			if (killThrows && worker === created[0]) throw new Error("kill failed synchronously");
			return cleanup();
		};
		worker.dispose = cleanup;
		// No callback may escape a batch which has not committed.
		worker.settle();
		assert.equal(h.messages.length, 0);
		return worker;
	};
	h.bus.emit(BACKEND_REGISTER_EVENT, backend);
	try {
		await h.call("agent_spawn", { prompt: "existing worker" });
		let rejected = false;
		const spawning = assert.rejects(h.call("agent_spawn", { agents: [
			{ prompt: "Pi member" }, { prompt: "backend members", backend: backend.id, count: 3 },
		] }), /later factory failed/).then(() => { rejected = true; });
		await Promise.resolve();
		assert.equal(rejected, false, "rollback must await all closures");
		assert.ok(created.every(w => w.cleanupStarted));
		assert.equal((await h.call("agent_list")).details.agents.length, 1);
		release(); await spawning;
		assert.equal(h.workers[0].status, "running", "pre-existing worker untouched");
		assert.equal(h.workers[1].status, "killed");
		assert.ok(created.every(w => w.status === "killed" && !w.processAlive));
		created.forEach(w => w.settle()); // even late callbacks from rollback are ignored
		assert.equal(h.messages.length, 0); assert.equal(h.notices.length, 0);
		const listed = await h.call("agent_list");
		assert.equal((listed.content[0].text.match(/run_\d+ —/g) ?? []).length, 1);
		assert.deepEqual(listed.details.retention, { maxFinished: 50, evictedWorkers: 0, evictedRuns: 0 });
		const next = await h.call("agent_spawn", { prompt: "next" });
		assert.equal(next.details.spawned[0].id, "ag_06");
		assert.equal(next.details.groupId, "run_03");
	} finally { release(); await h.close(); }
});

for (const throwsAfterCallback of [false, true]) test(`constructor settlement waits for registration (factory throws: ${throwsAfterCallback})`, async () => {
	const h = harness();
	const backend = fakeBackend([]);
	backend.create = (options, handlers) => {
		const refusing = { start: () => { throw new Error("synchronous spawn failure"); } } as unknown as WorkerHost;
		const worker = new ChatWorker(options, handlers, { host: refusing, parent: { sessionId: "s", path: "/s.jsonl" }, start: { key: "k", defaultSessionDir: () => "/d" } });
		assert.equal(worker.status, "error");
		assert.equal(h.messages.length, 0, "no wake before registration");
		assert.equal(h.notices.length, 0);
		if (throwsAfterCallback) throw new Error("factory failed after callback");
		return worker;
	};
	h.bus.emit(BACKEND_REGISTER_EVENT, backend);
	try {
		const spawning = h.call("agent_spawn", { prompt: "task", backend: backend.id });
		if (throwsAfterCallback) {
			await assert.rejects(spawning, /factory failed after callback/);
			assert.equal((await h.call("agent_list")).details.agents.length, 0);
			assert.equal(h.messages.length, 0); assert.equal(h.notices.length, 0);
		} else {
			const result = await spawning;
			assert.equal(result.details.spawned[0].id, "ag_01");
			assert.equal(h.messages.length, 1); assert.equal(h.notices.length, 1);
			assert.match(h.messages[0][0].content, /synchronous spawn failure/);
			assert.equal(h.messages[0][1].triggerTurn, true);
			assert.equal((await h.call("agent_list")).details.agents[0].status, "error");
		}
	} finally { await h.close(); }
});

test("rollback attempts every worker and retains failed cleanup ownership for shutdown", async () => {
	const h = harness();
	const created: any[] = [];
	const backend = fakeBackend(created);
	const create = backend.create;
	backend.create = (options, handlers) => {
		if (created.length === 2) throw new Error("factory failure");
		const worker: any = create(options, handlers);
		worker.kill = () => { throw new Error("kill failure"); };
		worker.dispose = async () => {
			worker.disposeCalls = (worker.disposeCalls ?? 0) + 1;
			if (worker.disposeCalls === 1) throw new Error("dispose failure");
			worker.status = "killed"; worker.processAlive = false;
			handlers.onSettled(worker); handlers.onExit(worker);
		};
		return worker;
	};
	h.bus.emit(BACKEND_REGISTER_EVENT, backend);
	try {
		await assert.rejects(h.call("agent_spawn", { prompt: "task", backend: backend.id, count: 3 }), /factory failure.*rollback cleanup failed.*ag_01.*ag_02/);
		assert.ok(created.every(w => w.disposeCalls === 1));
		assert.equal((await h.call("agent_list")).details.agents.length, 0);
		assert.equal(h.messages.length, 0);
		await h.close();
		assert.ok(created.every(w => w.disposeCalls === 2 && !w.processAlive));
		assert.equal(h.messages.length, 0);
	} finally { await h.close(); }
});

test("backend prepare receives the same resolved cwd as its worker", async () => {
	const h = harness();
	h.ctx.cwd = PI_CONFIG_DIR;
	const created: any[] = [];
	const backend = fakeBackend(created);
	const preparedCwds: string[] = [];
	backend.prepare = (spec) => { preparedCwds.push(spec.cwd!); return {}; };
	h.bus.emit(BACKEND_REGISTER_EVENT, backend);
	try {
		await h.call("agent_spawn", { prompt: "task", backend: "native-cli", cwd: "extensions" });
		await h.call("agent_spawn", { prompt: "task", backend: "native-cli" });
		assert.deepEqual(preparedCwds, [path.resolve(h.ctx.cwd, "extensions"), h.ctx.cwd]);
		assert.deepEqual(created.map(w => w.cwd), preparedCwds);
	} finally { await h.close(); }
});

for (const handleFirst of [true, false]) {
	test(`monitor opened during backend dialog synchronizes visibility (handle first: ${handleFirst})`, async () => {
		const h = harness();
		const visibility: boolean[] = [];
		let focusCount = 0;
		h.ctx.ui.custom = (factory: any, options: any) => new Promise((resolve) => {
			const handle = { setHidden: (hidden: boolean) => visibility.push(hidden), focus: () => focusCount++ };
			if (handleFirst) options.onHandle(handle);
			factory({ requestRender() {} }, { fg: (_: string, text: string) => text }, {}, resolve);
			if (!handleFirst) options.onHandle(handle);
		});
		try {
			h.bus.emit(BACKEND_DIALOG_EVENT, { version: 1, token: "already-open", open: true });
			const opened = h.commands.get("agents").handler("", h.ctx);
			assert.deepEqual(visibility, [true]);
			assert.equal(focusCount, 0);
			h.bus.emit(BACKEND_DIALOG_EVENT, { version: 1, token: "already-open", open: false });
			assert.deepEqual(visibility, [true, false]);
			assert.equal(focusCount, 1);
			await h.close(); await opened;
		} finally { await h.close(); }
	});
}

test("finished retention is bounded, preserves live/idle and wait references, and never aliases old IDs", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { agents: [{ prompt: "idle" }, { prompt: "live" }, { prompt: "selected" }] });
		h.workers[0].settle();
		const selected = h.workers[2];
		selected.output = "selected result survives eviction";
		const waiting = h.call("agent_wait", { ids: [selected.id] });
		selected.settle(undefined, "done");
		for (let i = 0; i < 55; i++) {
			await h.call("agent_spawn", { prompt: `task ${i}` });
			h.workers.at(-1).settle(undefined, i % 2 ? "killed" : "done");
		}
		const listed = await h.call("agent_list");
		assert.equal(listed.details.agents.length, 52);
		assert.deepEqual(listed.details.agents.slice(0, 2).map((a: any) => a.status), ["waiting", "running"]);
		assert.deepEqual(listed.details.retention, { maxFinished: 50, evictedWorkers: 6, evictedRuns: 5 });
		assert.match(listed.content[0].text, /6 finished worker\(s\).*5 empty run\(s\) evicted cumulatively/);
		assert.equal((listed.content[0].text.match(/run_\d+ —/g) ?? []).length, 51);
		const waited = await waiting;
		assert.match(waited.content[0].text, /selected result survives eviction/);
		assert.doesNotMatch(waited.content[0].text, /\[Retention:/);
		assert.deepEqual(waited.details.retention, listed.details.retention);
		const models = await h.call("agent_models", { backend: "pi" });
		assert.doesNotMatch(models.content[0].text, /\[Retention:/);
		assert.deepEqual(models.details.retention, listed.details.retention);
		const controller = new AbortController();
		const liveWait = h.call("agent_wait", { ids: [h.workers[1].id] }, controller.signal);
		assert.doesNotMatch(h.updates.at(-1).content[0].text, /\[Retention:/);
		assert.deepEqual(h.updates.at(-1).details.retention, listed.details.retention);
		controller.abort();
		assert.doesNotMatch((await liveWait).content[0].text, /\[Retention:/);
		assert.equal(h.messages.length, 56); // idle + all 55 completions; the wait returned selected's
		assert.ok(!h.messages.some(m => m[0].content.includes("selected result survives eviction")));
		await h.call("agent_spawn", { prompt: "new", name: selected.id, groupLabel: "run_02" });
		assert.equal(h.workers.at(-1).id, "ag_59");
		await assert.rejects(h.call("agent_transcript", { id: selected.id }), /unavailable.*6 finished worker/);
		await assert.rejects(h.call("agent_kill", { group: "run_02" }), /unavailable.*5 empty run/);
		await assert.rejects(h.call("agent_transcript", { id: "missing-name" }), /No such subagent: missing-name.*6 finished worker/);
		await assert.rejects(h.call("agent_kill", { group: "missing-label" }), /No such run: missing-label.*5 empty run/);
		assert.equal(h.workers.at(-1).status, "running");
	} finally { await h.close(); }
});

const completions = (h: { messages: any[] }) => h.messages.filter(([m]: any[]) => m.customType === "subagent-complete");

test("agent_wait: settles it returns are not also sent as subagent-complete; a later unwaited settle is", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { agents: [{ prompt: "a" }, { prompt: "b" }, { prompt: "c" }] });
		const [w1, w2, w3] = h.workers;
		const waiting = h.call("agent_wait", { ids: [w1.id, w2.id, w3.id] });
		for (const [i, w] of [w1, w2, w3].entries()) {
			w.output = `answer ${i + 1}`;
			w.settle();
		}
		assert.equal(completions(h).length, 0, "nothing is sent while the wait collects");
		const text = (await waiting).content[0].text;
		for (const w of [w1, w2, w3]) assert.match(text, new RegExp(`### ${w.id} \\(${w.name}\\) — waiting\\n[\\s\\S]*${w.output}`));
		assert.equal(completions(h).length, 0, "the wait result is the parent's only copy");
		assert.equal(h.notices.length, 3, "the toast is unchanged");
		await h.call("agent_steer", { id: w2.id, message: "again" });
		w2.output = "answer 2b";
		w2.settle();
		assert.equal(completions(h).length, 1);
		assert.match(completions(h)[0][0].content, /answer 2b/);
		assert.equal(completions(h)[0][1].triggerTurn, true);
	} finally { await h.close(); }
});

for (const end of ["abort", "timeout"] as const) {
	test(`agent_wait (${end}): a settle the cancelled or timed-out wait returned is not sent; a later one is`, async () => {
		const h = harness();
		try {
			await h.call("agent_spawn", { agents: [{ prompt: "a" }, { prompt: "b" }] });
			const [w1, w2] = h.workers;
			const controller = new AbortController();
			const waiting = h.call("agent_wait", { ids: [w1.id, w2.id], ...(end === "timeout" ? { timeoutSeconds: 0.3 } : {}) }, controller.signal);
			w1.output = "w1 done";
			w1.settle();
			await new Promise((r) => setTimeout(r, 20));
			assert.equal(completions(h).length, 0, "no message while the wait is pending");
			if (end === "abort") controller.abort();
			const result = await waiting;
			assert.match(result.content[0].text, end === "abort" ? /^Cancelled wait/ : /^Timed out; still working: ag_02/);
			assert.match(result.content[0].text, /### ag_01 \(.*\) — waiting\n[^#]*w1 done/);
			await new Promise((r) => setTimeout(r, 20));
			assert.equal(completions(h).length, 0, "no message follows the returned settle");
			w2.output = "w2 done";
			w2.settle();
			assert.equal(completions(h).length, 1);
			assert.match(completions(h)[0][0].content, /^### ag_02[\s\S]*w2 done/);
		} finally { await h.close(); }
	});
}

test("agent_wait: a collected settle whose worker re-ran before the wait returned is sent once", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "a" });
		const [w1] = h.workers;
		const waiting = h.call("agent_wait", { ids: [w1.id], timeoutSeconds: 0.3 });
		w1.output = "first answer";
		w1.settle();
		// A queued steer starts the next task before the wait looks again.
		w1.status = "running";
		w1.output = undefined;
		assert.equal(completions(h).length, 0);
		const text = (await waiting).content[0].text;
		assert.match(text, /^Timed out; still working: ag_01/);
		assert.doesNotMatch(text, /first answer/);
		assert.equal(completions(h).length, 1, "the unreported settle is sent when the wait returns");
		assert.match(completions(h)[0][0].content, /— waiting\n[^#]*first answer/);
		assert.equal(completions(h)[0][1].triggerTurn, true);
		await new Promise((r) => setTimeout(r, 20));
		assert.equal(completions(h).length, 1, "exactly once");
	} finally { await h.close(); }
});

test("agent_wait: overlapping waits release a held settle once, after the last returns, unless one returned it", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { agents: [{ prompt: "a" }, { prompt: "b" }] });
		const [w1, w2] = h.workers;
		// The first wait returns w1's settle; the second still sees it re-running and must not resend it.
		const a = h.call("agent_wait", { ids: [w1.id] });
		const b = h.call("agent_wait", { ids: [w1.id, w2.id], timeoutSeconds: 1 });
		w1.output = "w1 first";
		w1.settle();
		assert.match((await a).content[0].text, /w1 first/);
		w1.status = "running";
		w1.output = undefined;
		w2.output = "w2 done";
		w2.settle();
		assert.doesNotMatch((await b).content[0].text, /w1 first/);
		assert.equal(completions(h).length, 0, "the first wait returned w1's settle");
		// Neither wait returned it: one message, sent when the last of them returns.
		const c = h.call("agent_wait", { ids: [w1.id], timeoutSeconds: 0.2 });
		const d = h.call("agent_wait", { ids: [w1.id], timeoutSeconds: 0.6 });
		w1.output = "w1 second";
		w1.settle();
		w1.status = "running";
		w1.output = undefined;
		await c;
		assert.equal(completions(h).length, 0, "held until the last collector returns");
		await d;
		assert.equal(completions(h).length, 1);
		assert.match(completions(h)[0][0].content, /w1 second/);
	} finally { await h.close(); }
});

const TOOL_TURN = [{ type: "toolCall", id: "call", name: "agent_wait", arguments: {} }];
/** One parent turn ending, as pi's turn_end boundary reports it: a tool-call turn, or (no tool call) the one the run would stop after. */
const turnEnd = (h: { event: (name: string, data: any) => unknown }, content: any[] = [{ type: "text", text: "done" }], over: { outcome?: string; pendingMessages?: any[] } = {}) =>
	h.event("turn_end", {
		message: { role: "assistant", content, stopReason: over.outcome === "aborted" ? "aborted" : content.some((c) => c.type === "toolCall") ? "toolUse" : "stop" },
		outcome: over.outcome ?? "completed",
		context: { pendingMessages: over.pendingMessages ?? [] },
	});

test("run hold: settles before agent_wait in the same run that the wait returns are never sent", async () => {
	const h = harness();
	try {
		h.event("agent_start", {});
		await h.call("agent_spawn", { agents: [{ prompt: "a" }, { prompt: "b" }] });
		const [w1, w2] = h.workers;
		w1.output = "answer 1";
		w1.settle();
		w2.output = "answer 2";
		w2.settle();
		assert.equal(completions(h).length, 0, "held while the run is in progress");
		turnEnd(h, TOOL_TURN);
		const text = (await h.call("agent_wait", { ids: [w1.id, w2.id] })).content[0].text;
		assert.match(text, /answer 1[\s\S]*answer 2/);
		turnEnd(h, TOOL_TURN);
		turnEnd(h);
		h.event("agent_end", { messages: [] });
		assert.equal(completions(h).length, 0, "the wait result was the parent's only copy");
		assert.equal(h.notices.length, 2, "the toast is unchanged");
	} finally { await h.close(); }
});

test("run hold: an unwaited mid-run settle is sent once, waking, where the run would stop", async () => {
	const h = harness();
	try {
		h.event("agent_start", {});
		await h.call("agent_spawn", { prompt: "a" });
		h.workers[0].output = "answer";
		h.workers[0].settle();
		assert.equal(completions(h).length, 0, "nothing at settle");
		turnEnd(h, TOOL_TURN);
		assert.equal(completions(h).length, 0, "nothing at a tool-call turn end");
		turnEnd(h);
		assert.equal(completions(h).length, 1, "sent at the stopping turn end");
		assert.match(completions(h)[0][0].content, /answer/);
		assert.deepEqual(completions(h)[0][1], { deliverAs: "followUp", triggerTurn: true });
		turnEnd(h);
		h.event("agent_end", { messages: [] });
		assert.equal(completions(h).length, 1, "exactly once");
	} finally { await h.close(); }
});

test("run hold: a queued user message defers the release to the next stopping turn end, or to agent_end", async () => {
	const h = harness();
	try {
		const user = [{ role: "user", content: "next", timestamp: 0 }];
		h.event("agent_start", {});
		await h.call("agent_spawn", { agents: [{ prompt: "a" }, { prompt: "b" }] });
		const [w1, w2] = h.workers;
		w1.settle();
		turnEnd(h, undefined, { pendingMessages: user });
		assert.equal(completions(h).length, 0, "the user's message speaks first");
		turnEnd(h);
		assert.equal(completions(h).length, 1, "released at the next stopping turn end");
		h.event("agent_end", { messages: [] });
		h.event("agent_start", {});
		w2.settle();
		turnEnd(h, undefined, { pendingMessages: user });
		assert.equal(completions(h).length, 1);
		h.event("agent_end", { messages: [] });
		assert.equal(completions(h).length, 2, "or at agent_end");
		assert.deepEqual(completions(h)[1][1], { deliverAs: "followUp", triggerTurn: true });
	} finally { await h.close(); }
});

test("run hold: an aborted run's held settles go into the transcript without starting a turn", async () => {
	const h = harness();
	try {
		h.event("agent_start", {});
		await h.call("agent_spawn", { agents: [{ prompt: "a" }, { prompt: "b" }] });
		const [w1, w2] = h.workers;
		w1.settle();
		turnEnd(h, undefined, { outcome: "aborted" });
		assert.equal(completions(h).length, 0, "an aborted turn is not a release point");
		h.event("agent_end", { messages: [] });
		assert.equal(completions(h).length, 1);
		assert.deepEqual(completions(h)[0][1], { deliverAs: "followUp", triggerTurn: false });
		// A Stop between turns: the run's signal is aborted though the last turn completed.
		h.event("agent_start", {});
		w2.settle();
		turnEnd(h, TOOL_TURN);
		h.ctx.signal = { aborted: true };
		h.event("agent_end", { messages: [] });
		delete h.ctx.signal;
		assert.equal(completions(h).length, 2);
		assert.deepEqual(completions(h)[1][1], { deliverAs: "followUp", triggerTurn: false });
	} finally { await h.close(); }
});

test("run hold: a wake:false settle reaches the context at the next turn end, unless a wait in that turn returned it", async () => {
	const h = harness();
	try {
		h.event("agent_start", {});
		await h.call("agent_spawn", { agents: [{ prompt: "a", wake: false }, { prompt: "b", wake: false }] });
		const [w1, w2] = h.workers;
		w1.output = "quiet 1";
		w1.settle();
		assert.equal(completions(h).length, 0);
		turnEnd(h, TOOL_TURN);
		assert.equal(completions(h).length, 1, "sent at the next turn end, tool call or not");
		assert.deepEqual(completions(h)[0][1], { deliverAs: "followUp", triggerTurn: false });
		w2.output = "quiet 2";
		w2.settle();
		assert.match((await h.call("agent_wait", { ids: [w2.id] })).content[0].text, /quiet 2/);
		turnEnd(h, TOOL_TURN);
		turnEnd(h);
		h.event("agent_end", { messages: [] });
		assert.equal(completions(h).length, 1, "the wait returned w2's settle");
	} finally { await h.close(); }
});

test("run hold: a wake:false settle waits out a turn end where a user message is pending, then goes at the next one, never lost", async () => {
	const h = harness();
	try {
		const user = [{ role: "user", content: "what is 7 times 6?", timestamp: 0 }];
		h.event("agent_start", {});
		await h.call("agent_spawn", { agents: [{ prompt: "a", wake: false }, { prompt: "b", wake: false }, { prompt: "c", wake: false }] });
		const [w1, w2, w3] = h.workers;
		w1.output = "quiet 1";
		w1.settle();
		turnEnd(h, TOOL_TURN, { pendingMessages: user });
		assert.equal(completions(h).length, 0, "the user's typed message goes to the model alone");
		turnEnd(h, TOOL_TURN);
		assert.equal(completions(h).length, 1, "released at the next turn end");
		assert.match(completions(h)[0][0].content, /quiet 1/);
		assert.deepEqual(completions(h)[0][1], { deliverAs: "followUp", triggerTurn: false });
		// Only a user message defers it: a pending custom message (another notice) does not.
		w2.output = "quiet 2";
		w2.settle();
		turnEnd(h, TOOL_TURN, { pendingMessages: [{ role: "custom", customType: "team-report", content: "r", timestamp: 0 }] });
		assert.equal(completions(h).length, 2, "no user message pending: released as today");
		assert.match(completions(h)[1][0].content, /quiet 2/);
		// A run that ends at the deferring turn end still delivers it, without starting a turn.
		w3.output = "quiet 3";
		w3.settle();
		turnEnd(h, TOOL_TURN, { pendingMessages: user });
		assert.equal(completions(h).length, 2);
		h.event("agent_end", { messages: [] });
		assert.equal(completions(h).length, 3, "never lost: agent_end releases it");
		assert.match(completions(h)[2][0].content, /quiet 3/);
		assert.deepEqual(completions(h)[2][1], { deliverAs: "followUp", triggerTurn: false });
		assert.equal(completions(h).filter((c: any) => /quiet 1/.test(c[0].content)).length, 1, "each exactly once");
	} finally { await h.close(); }
});

test("run hold: a settle a steered re-run moved past is sent at the stop; the one a wait returned is not", async () => {
	const h = harness();
	try {
		h.event("agent_start", {});
		await h.call("agent_spawn", { prompt: "a" });
		const [w1] = h.workers;
		w1.output = "first answer";
		w1.settle();
		await h.call("agent_steer", { id: w1.id, message: "again" });
		turnEnd(h, TOOL_TURN);
		const waiting = h.call("agent_wait", { ids: [w1.id] });
		w1.output = "second answer";
		w1.settle();
		const text = (await waiting).content[0].text;
		assert.match(text, /second answer/);
		assert.doesNotMatch(text, /first answer/);
		turnEnd(h, TOOL_TURN);
		assert.equal(completions(h).length, 0);
		turnEnd(h);
		h.event("agent_end", { messages: [] });
		assert.equal(completions(h).length, 1, "only the unreported settle");
		assert.match(completions(h)[0][0].content, /first answer/);
		assert.equal(completions(h)[0][1].triggerTurn, true);
	} finally { await h.close(); }
});

test("run hold: shutting down mid-run sends the leftovers context-only", async () => {
	const h = harness();
	try {
		h.event("agent_start", {});
		await h.call("agent_spawn", { prompt: "a" });
		h.workers[0].output = "unsent";
		h.workers[0].settle();
		assert.equal(completions(h).length, 0);
	} finally { await h.close(); }
	assert.equal(completions(h).length, 1);
	assert.match(completions(h)[0][0].content, /unsent/);
	assert.deepEqual(completions(h)[0][1], { deliverAs: "followUp", triggerTurn: false });
});

test("run hold: an idle parent is sent a settle at once, and a new session forgets an unfinished run", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { agents: [{ prompt: "a" }, { prompt: "b" }] });
		h.workers[0].settle();
		assert.equal(completions(h).length, 1);
		assert.deepEqual(completions(h)[0][1], { deliverAs: "followUp", triggerTurn: true });
		h.event("agent_start", {});
		h.start();
		h.workers[1].settle();
		assert.equal(completions(h).length, 2, "session_start resets the run count");
	} finally { await h.close(); }
});

/** A real AgentSession on a faux model, with the subagents extension and fake workers the test settles.
 *  `order` records the run's boundaries and every custom message as pi emits them. */
async function realSession() {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "subagents-hold-contract-"));
	const faux = fauxProvider();
	const order: string[] = [];
	const workers: any[] = [];
	const loader = new DefaultResourceLoader({
		cwd: dir,
		agentDir: dir,
		noExtensions: true,
		extensionFactories: [
			(pi) => {
				registerSubagents(pi, (options: any, handlers: any) => {
					const worker: any = {
						...options, wake: options.wake ?? true, extensions: [], status: "running", transcript: [],
						usage: { input: 0, output: 0, turns: 0 }, steerCount: 0, output: "",
						isFinished() { return ["killed", "done", "error"].includes(this.status); },
						isSettled() { return this.isFinished() || this.status === "waiting"; },
						finalOutput() { return this.output; },
						async steer() { return { ok: true }; },
						async kill() { this.status = "killed"; },
						async dispose() { this.status = "killed"; },
						settle(output: string) { this.output = output; this.status = "waiting"; handlers.onSettled(this); },
					};
					workers.push(worker);
					return worker;
				}, { policyFile: NO_POLICY_FILE, agentDir: freshAgentDir() });
				pi.on("agent_start", () => { order.push("agent_start"); });
				pi.on("agent_end", () => { order.push("agent_end"); });
				pi.on("agent_settled", () => { order.push("agent_settled"); });
				pi.on("message_start", (event) => {
					if (event.message.role === "custom") order.push(`custom:${event.message.customType}`);
				});
			},
		],
	});
	await loader.reload();
	const { session } = await createAgentSession({ cwd: dir, agentDir: dir, resourceLoader: loader, settingsManager: SettingsManager.inMemory(), sessionManager: SessionManager.inMemory(dir) });
	await session.bindExtensions({ mode: "rpc" });
	session.modelRuntime.registerNativeProvider(faux.provider);
	await session.setModel(faux.getModel());
	const completed = () => session.sessionManager.getEntries().filter((e: any) => e.type === "custom_message" && e.customType === "subagent-complete");
	// As pi's own runtime quits: session_shutdown first (the extension stops its refresh timer), then dispose.
	const close = async () => {
		await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
		session.dispose();
		fs.rmSync(dir, { recursive: true, force: true });
	};
	return { session, faux, order, workers, completed, close };
}

test("contract (real AgentSession): held settles leave pi at the run's own boundaries — once, before agent_end, never duplicated", async () => {
	// 1. Settled before the wait in the same run: the wait returns it, nothing else follows.
	{
		const s = await realSession();
		try {
			s.faux.setResponses([
				fauxAssistantMessage(fauxToolCall("agent_spawn", { prompt: "a" }), { stopReason: "toolUse" }),
				() => {
					s.workers[0].settle("early answer");
					return fauxAssistantMessage(fauxToolCall("agent_wait", { ids: [s.workers[0].id] }), { stopReason: "toolUse" });
				},
				fauxAssistantMessage("done"),
			]);
			await s.session.prompt("go");
			await s.session.waitForIdle?.();
			assert.equal(s.faux.state.callCount, 3, "no extra wake turn");
			assert.equal(s.completed().length, 0, "the wait result was the only copy");
			assert.deepEqual(s.order, ["agent_start", "agent_end", "agent_settled"]);
		} finally { await s.close(); }
	}
	// 2. Never waited: the followUp sent from the stopping turn's turn_end continues the same run.
	{
		const s = await realSession();
		try {
			s.faux.setResponses([
				fauxAssistantMessage(fauxToolCall("agent_spawn", { prompt: "a" }), { stopReason: "toolUse" }),
				() => {
					s.workers[0].settle("late answer");
					return fauxAssistantMessage("stopping");
				},
				fauxAssistantMessage("ack"),
			]);
			await s.session.prompt("go");
			await s.session.waitForIdle?.();
			assert.equal(s.faux.state.callCount, 3, "one wake turn");
			assert.equal(s.completed().length, 1);
			assert.deepEqual(s.order, ["agent_start", "custom:subagent-complete", "agent_end", "agent_settled"], "delivered before agent_end, no agent_settled in between");
		} finally { await s.close(); }
	}
	// 3. Aborted: triggerTurn:false at agent_end is persisted, and no turn starts.
	{
		const s = await realSession();
		try {
			s.faux.setResponses([
				fauxAssistantMessage(fauxToolCall("agent_spawn", { prompt: "a" }), { stopReason: "toolUse" }),
				() => {
					s.workers[0].settle("stopped answer");
					void s.session.abort();
					return fauxAssistantMessage("cut", { stopReason: "aborted" });
				},
				fauxAssistantMessage("must not run"),
			]);
			await s.session.prompt("go");
			await s.session.waitForIdle?.();
			await new Promise((r) => setTimeout(r, 20));
			assert.equal(s.faux.state.callCount, 2, "the Stop never wakes the parent");
			assert.equal(s.completed().length, 1, "the held settle is in the transcript");
			assert.equal(s.session.agent.hasQueuedMessages(), false, "nothing stranded in pi's queue");
			assert.deepEqual(s.order.filter((e) => e === "agent_start"), ["agent_start"]);
		} finally { await s.close(); }
	}
});

test("exit-only completion prunes finished workers and failed factories leave no empty runs", async () => {
	const h = harness();
	let view: any;
	h.ctx.ui.custom = (factory: any) => new Promise(resolve => {
		view = factory({ requestRender() {} }, { fg: (_: string, text: string) => text }, {}, resolve);
	});
	const backend = fakeBackend([]);
	backend.create = () => { throw new Error("factory failed"); };
	h.bus.emit(BACKEND_REGISTER_EVENT, backend);
	try {
		for (let i = 0; i < 55; i++) {
			await assert.rejects(h.call("agent_spawn", { prompt: "bad", backend: "native-cli" }), /factory failed/);
			await h.call("agent_spawn", { prompt: "task" });
			h.workers.at(-1).exit();
		}
		const opened = h.commands.get("agents").handler("", h.ctx);
		assert.equal(view.host.getGroups().length, 50);
		assert.ok(view.host.getGroups().every((g: any) => g.agents.length === 1));
		const listed = await h.call("agent_list");
		assert.equal(listed.details.agents.length, 50);
		assert.deepEqual(listed.details.retention, { maxFinished: 50, evictedWorkers: 5, evictedRuns: 5 });
		await h.close(); await opened;
	} finally { await h.close(); }
});

test("exit events retain completion order within one refresh interval", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "task", count: 3 });
		// No refresh/context scan between these exits; spawn order is the reverse.
		h.workers[2].exit();
		h.workers[1].exit();
		h.workers[0].exit();
		for (let i = 0; i < 49; i++) {
			await h.call("agent_spawn", { prompt: "later" });
			h.workers.at(-1).exit();
		}
		const listed = await h.call("agent_list");
		assert.equal(listed.details.agents.length, 50);
		assert.ok(listed.details.agents.some((a: any) => a.id === "ag_01"));
		assert.ok(!listed.details.agents.some((a: any) => ["ag_02", "ag_03"].includes(a.id)));
		assert.deepEqual(listed.details.retention, { maxFinished: 50, evictedWorkers: 2, evictedRuns: 0 });
		// Late callbacks must not reinsert or announce an evicted reference.
		h.workers[2].exit();
		const messages = h.messages.length;
		h.workers[2].settle(undefined, "done");
		assert.equal(h.messages.length, messages);
		assert.deepEqual((await h.call("agent_list")).details.retention, listed.details.retention);
	} finally { await h.close(); }
});

test("constructor exit callbacks do not retain unregistered workers", async () => {
	const h = harness();
	const created: any[] = [];
	const backend = fakeBackend(created);
	const create = backend.create;
	backend.create = (options, handlers) => {
		const worker = create(options, handlers);
		worker.status = "killed";
		worker.processAlive = false;
		handlers.onExit(worker);
		throw new Error("failed before registration");
	};
	h.bus.emit(BACKEND_REGISTER_EVENT, backend);
	try {
		for (let i = 0; i < 51; i++) {
			await assert.rejects(h.call("agent_spawn", { prompt: "bad", backend: backend.id }), /failed before registration/);
		}
		await h.call("agent_spawn", { prompt: "valid" });
		const listed = await h.call("agent_list");
		assert.equal(listed.details.agents.length, 1);
		assert.equal(listed.details.agents[0].id, h.workers[0].id);
		assert.deepEqual(listed.details.retention, { maxFinished: 50, evictedWorkers: 0, evictedRuns: 0 });
	} finally { await h.close(); }
});

test("missing cwd reports the resolved working directory before starting any worker", async () => {
	const h = harness();
	h.ctx.cwd = PI_CONFIG_DIR;
	const cwd = "definitely-missing-subagent-cwd-847392";
	try {
		await assert.rejects(h.call("agent_spawn", { agents: [{ prompt: "valid" }, { prompt: "bad", cwd }] }), (error: Error) => {
			assert.ok(error.message.startsWith(`Cannot access working directory ${path.resolve(h.ctx.cwd, cwd)}:`));
			return true;
		});
		assert.equal(h.workers.length, 0);
		await assert.rejects(h.call("agent_spawn", { prompt: "bad", cwd: "extensions/subagents/index.ts" }), /Not a directory:/);
	} finally { await h.close(); }
});

test("retention orders by finish rather than spawn and does not evict a process still alive", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "old but finishes last" });
		await h.call("agent_spawn", { prompt: "cleanup pending" });
		h.workers[1].processAlive = true;
		h.workers[1].settle("failure", "error");
		for (let i = 0; i < 50; i++) {
			await h.call("agent_spawn", { prompt: "short task" });
			h.workers.at(-1).settle(undefined, "done");
		}
		h.workers[0].settle(undefined, "done");
		let listed = await h.call("agent_list");
		assert.equal(listed.details.agents.length, 51);
		assert.ok(listed.details.agents.some((a: any) => a.id === "ag_01"));
		assert.ok(listed.details.agents.some((a: any) => a.id === "ag_02"));
		await assert.rejects(h.call("agent_transcript", { id: "ag_03" }), /unavailable/);
		h.workers[1].processAlive = false;
		listed = await h.call("agent_list");
		assert.equal(listed.details.agents.length, 50);
		assert.equal(listed.details.retention.evictedWorkers, 2);
	} finally { await h.close(); }
});

test("backend registration cannot replace Pi or hijack another backend", async () => {
	const h = harness();
	const first: any[] = [], second: any[] = [];
	try {
		h.bus.emit(BACKEND_REGISTER_EVENT, { ...fakeBackend(second), id: "pi" });
		h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(first));
		h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(second));
		await h.call("agent_spawn", { agents: [{ prompt: "pi" }, { prompt: "claude", backend: "native-cli" }] });
		assert.equal(h.workers.length, 1); assert.equal(first.length, 1); assert.equal(second.length, 0);
	} finally { await h.close(); }
});

test("registerBackend ignores incompatible discovery and unsubscribes", () => {
	const bus = eventBus(); let announcements = 0;
	bus.on(BACKEND_REGISTER_EVENT, () => announcements++);
	const off = registerBackend(bus as any, fakeBackend([]));
	assert.equal(announcements, 1);
	bus.emit(BACKEND_DISCOVER_EVENT, { version: 2 }); assert.equal(announcements, 1);
	bus.emit(BACKEND_DISCOVER_EVENT, { version: 1 }); assert.equal(announcements, 2);
	off(); bus.emit(BACKEND_DISCOVER_EVENT, { version: 1 }); assert.equal(announcements, 2);
});

test("spawn is non-blocking and inherits current parent model and effort", async () => {
	const h = harness();
	try {
		const r = await h.call("agent_spawn", { prompt: "task" });
		assert.equal(h.workers[0].status, "running");
		assert.equal(h.workers[0].model, "test/model");
		assert.equal(h.workers[0].effort, "high");
		assert.deepEqual(h.workers[0].tools, ["read", "bash"]);
		assert.equal(r.details.spawned[0].id, "ag_01");
	} finally {
		await h.close();
	}
});

test("batch validates before any process starts", async () => {
	const h = harness();
	try {
		await assert.rejects(
			h.call("agent_spawn", { agents: [{ prompt: "valid" }, { prompt: "bad", tools: ["agent_spawn"] }] }),
			/built-in/,
		);
		assert.equal(h.workers.length, 0);
		await assert.rejects(
			h.call("agent_spawn", { agents: [{ prompt: "valid" }, { prompt: "bad", model: "missing/model" }] }),
			/Unknown model/,
		);
		assert.equal(h.workers.length, 0);
	} finally {
		await h.close();
	}
});

test("empty allowlist remains empty and relative cwd resolves against parent", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "task", tools: [], cwd: "." });
		assert.deepEqual(h.workers[0].tools, []);
		assert.equal(h.workers[0].cwd, path.resolve(h.ctx.cwd));
	} finally {
		await h.close();
	}
});

test("reject ambiguous spawn modes, fractions, missing definitions and blank tasks", async () => {
	const h = harness();
	try {
		for (const params of [
			{},
			{ prompt: "x", agents: [{ prompt: "x" }] },
			{ prompt: "x", count: 1.5 },
			{ prompt: "x", count: 0 },
			{ prompt: " " },
			{ agents: [{ prompt: "x", agentType: "../outside" }] },
			{ agents: [{ prompt: "x", agentType: "definitely-does-not-exist-734892" }] },
			{ agents: [{ prompt: "x", model: "other/model" }], model: "test/model" },
			{ agents: [{ prompt: "x" }], name: "shared" },
		]) {
			await assert.rejects(h.call("agent_spawn", params));
		}
		assert.equal(h.workers.length, 0);
	} finally {
		await h.close();
	}
});

test("live cap includes waiting workers", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "x", count: 16 });
		await h.call("agent_spawn", { prompt: "x", count: 8 });
		h.workers.forEach((w) => w.settle());
		await assert.rejects(h.call("agent_spawn", { prompt: "x" }), /A chat runs at most 24 workers at once/);
	} finally {
		await h.close();
	}
});

test("agent IDs win over names; duplicate names require IDs", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", {
			agents: [
				{ prompt: "x", name: "ag_02" },
				{ prompt: "y", name: "same" },
				{ prompt: "z", name: "same" },
			],
		});
		await h.call("agent_steer", { id: "ag_02", message: "new" });
		assert.equal(h.workers[0].steerCount, 0);
		assert.equal(h.workers[1].steerCount, 1);
		await assert.rejects(h.call("agent_transcript", { id: "same" }), /Ambiguous/);
	} finally {
		await h.close();
	}
});

test("wait handles success, task failure, and timeout without killing workers", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "x" });
		let r = await h.call("agent_wait", { ids: ["ag_01"], timeoutSeconds: 0 });
		assert.equal(r.details.timedOut, true);
		assert.equal(h.workers[0].status, "running");
		h.workers[0].settle("provider failed");
		r = await h.call("agent_wait", { ids: ["ag_01"] });
		assert.equal(r.details.timedOut, false);
		assert.match(r.content[0].text, /provider failed/);
		assert.equal(h.notices.at(-1)[1], "warning");
		h.workers[0].settle();
		assert.equal(h.notices.at(-1)[1], "info");
	} finally {
		await h.close();
	}
});

test("abort interrupts wait promptly but does not stop worker", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "x" });
		const controller = new AbortController();
		const waiting = h.call("agent_wait", { ids: ["ag_01"] }, controller.signal);
		assert.equal(h.updates.length, 1);
		assert.match(h.updates[0].content[0].text, /Waiting: ag_01/);
		controller.abort();
		const r = await waiting;
		assert.equal(r.details.cancelled, true);
		assert.equal(h.workers[0].status, "running");
	} finally {
		await h.close();
	}
});

test("pre-aborted spawn starts no workers", async () => {
	const h = harness();
	try {
		await assert.rejects(h.call("agent_spawn", { prompt: "x" }, AbortSignal.abort()));
		assert.equal(h.workers.length, 0);
	} finally {
		await h.close();
	}
});

test("kill selectors are exclusive and termination is awaited", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "x" });
		await assert.rejects(h.call("agent_kill", { id: "ag_01", all: true }), /exactly one/);
		await h.call("agent_kill", { id: "ag_01" });
		assert.equal(h.workers[0].status, "killed");
	} finally {
		await h.close();
	}
});

test("kill by ids stops every listed worker, merges id with ids, and reports unknown and finished ones without stopping the rest", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "x", count: 5 });
		h.workers[3].status = "done";
		await assert.rejects(h.call("agent_kill", { ids: ["ag_01"], group: "run_01" }), /exactly one of id \(or ids\), group, or all:true/);
		const r = await h.call("agent_kill", { id: "ag_01", ids: ["ag_02", "ag_99", "ag_01", "ag_04", "nobody"] });
		assert.deepEqual(h.workers.map((w) => w.status), ["killed", "killed", "running", "done", "running"]);
		assert.deepEqual(r.details.killed, ["ag_01", "ag_02"]);
		assert.deepEqual(r.details.alreadyFinished, ["ag_04"]);
		assert.deepEqual(r.details.unknown.map((u: any) => u.id), ["ag_99", "nobody"]);
		const text = r.content[0].text as string;
		assert.match(text, /^ag_01 \(.*\) — killed\nag_02 \(.*\) — killed\nag_04 \(.*\) — already finished \(done\)\nag_99 — unknown: No such subagent: ag_99 \(unavailable\)/);
		assert.match(text, /\nnobody — unknown: No such subagent: nobody\./);
		// Every named id unknown: the call fails, naming each; a single unknown id fails with its own error, as before.
		await assert.rejects(h.call("agent_kill", { ids: ["ag_98", "ag_99"] }), /ag_98 — unknown: No such subagent: ag_98[^]*\nag_99 — unknown: No such subagent: ag_99/);
		await assert.rejects(h.call("agent_kill", { id: "ag_99" }), /^Error: No such subagent: ag_99 \(unavailable\)/);
		assert.deepEqual(h.workers.map((w) => w.status), ["killed", "killed", "running", "done", "running"], "no unknown id stopped anything");
	} finally {
		await h.close();
	}
});

test("kill by ids reports a worker that fails to stop without skipping the others, and fails only when none was stopped", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "x", count: 4 });
		const boom = Object.assign(new Error("kill failure"), { name: "KillError" });
		const kill = h.workers[1].kill;
		h.workers[1].kill = async () => { throw boom; };
		const r = await h.call("agent_kill", { ids: ["ag_01", "ag_02", "ag_03"] });
		assert.deepEqual(h.workers.map((w) => w.status), ["killed", "running", "killed", "running"]);
		assert.deepEqual(r.details.killed, ["ag_01", "ag_03"]);
		assert.deepEqual(r.details.failed, [{ id: "ag_02", error: "kill failure" }]);
		assert.match(r.content[0].text, /\nag_02 — failed to stop: kill failure$/);
		// A lone failure is its own error, unwrapped; a whole failed call labels each id with its reason.
		await assert.rejects(h.call("agent_kill", { ids: ["ag_02"] }), (e) => e === boom);
		await assert.rejects(h.call("agent_kill", { id: "ag_02" }), (e) => e === boom);
		await assert.rejects(h.call("agent_kill", { ids: ["ag_02", "ag_99"] }), /^Error: ag_02 — failed to stop: kill failure\nag_99 — unknown: No such subagent: ag_99/);
		h.workers[3].kill = async () => { throw new Error("second failure"); };
		await assert.rejects(h.call("agent_kill", { ids: ["ag_02", "ag_04"] }), /^Error: ag_02 — failed to stop: kill failure\nag_04 — failed to stop: second failure$/);
		assert.deepEqual(h.workers.map((w) => w.status), ["killed", "running", "killed", "running"]);
		// Empty list (only if schema validation is bypassed): a clear refusal, never an empty message.
		await assert.rejects(h.callRaw("agent_kill", { ids: [] }), /No subagent named/);
		h.workers[1].kill = h.workers[3].kill = kill; // shutdown stops them
	} finally {
		await h.close();
	}
});

test("kill by ids stops a worker named by id and by name once, and a single id on an ended worker is reported, not stopped", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "x", count: 3 });
		let stops = 0;
		const kill = h.workers[0].kill;
		h.workers[0].kill = async function (this: any, ...args: any[]) { stops++; return kill.apply(this, args); };
		const r = await h.call("agent_kill", { id: "ag_01", ids: [h.workers[0].name] });
		assert.equal(stops, 1);
		assert.deepEqual(r.details.killed, ["ag_01"]);
		assert.equal(r.content[0].text.split("\n").length, 1);
		// Already ended: reported, no second stop.
		const again = await h.call("agent_kill", { id: "ag_01" });
		assert.equal(stops, 1);
		assert.deepEqual(again.details.killed, []); assert.deepEqual(again.details.alreadyFinished, ["ag_01"]);
		assert.match(again.content[0].text, /^ag_01 \(.*\) — already finished \(killed\)$/);
		// A restored worker (no process, resumable) reads as not running, never finished.
		h.workers[1].status = "restored";
		h.workers[1].isFinished = () => true;
		const restored = await h.call("agent_kill", { id: "ag_02" });
		assert.deepEqual(restored.details.killed, []); assert.deepEqual(restored.details.notRunning, ["ag_02"]);
		assert.equal(restored.details.alreadyFinished, undefined, "a restored worker is never listed as already finished");
		assert.match(restored.content[0].text, /^ag_02 \(.*\) — not running \(restored\)$/);
	} finally {
		await h.close();
	}
});

test("shutdown awaits children and suppresses late notifications", async () => {
	const h = harness();
	await h.call("agent_spawn", { prompt: "x" });
	await h.close();
	assert.equal(h.workers[0].disposed, true);
	h.workers[0].settle();
	assert.equal(h.messages.length, 0);
	assert.equal(h.notices.length, 0);
	await assert.rejects(h.call("agent_spawn", { prompt: "x" }), /shutting down/);
});

test("reload does not reuse IDs from this version or older tool results", async () => {
	const h = harness();
	try {
		h.ctx.sessionManager.getEntries = () => [
			{ type: "custom", customType: "subagents-counters-v2", data: { agentCounter: 5, groupCounter: 2 } },
			{
				type: "message",
				message: {
					role: "toolResult",
					toolName: "agent_spawn",
					details: { groupId: "run_04", spawned: [{ id: "ag_07" }] },
				},
			},
		];
		await h.start();
		const r = await h.call("agent_spawn", { prompt: "x" });
		assert.equal(r.details.groupId, "run_05");
		assert.equal(h.workers[0].id, "ag_08");
	} finally {
		await h.close();
	}
});

test("large output is truncated with a private complete snapshot", () => {
	const original = "🌍".repeat(20000);
	const output = boundedText(original);
	const match = output.match(/Full snapshot: (.+)\]/);
	assert.ok(match);
	try {
		assert.equal(fs.readFileSync(at(match, 1), "utf8"), original);
		assert.equal(fs.statSync(at(match, 1)).mode & 0o777, 0o600);
		assert.ok(Buffer.byteLength(output) < 52000);
	} finally {
		fs.rmSync(path.dirname(at(match, 1)), { recursive: true });
	}
});

/** A report-shaped answer of about `chars` characters: numbered lines, some multibyte, a unique last line. */
const longAnswer = (chars: number) => {
	const lines: string[] = [];
	for (let i = 0, n = 0; n < chars; i++) {
		const line = i % 7 ? `- finding ${i}: the parser keeps line ${i} verbatim` : `## Section ${i} — naïve café 🌍`;
		lines.push(line);
		n += line.length + 1;
	}
	return `${lines.join("\n")}\nEND OF REPORT`;
};
/** The Claude Code CLI swaps any MCP tool result longer than this for a 2 KB preview. */
const CLI_TOOL_RESULT_CHARS = 50_000;

test("agent_transcript pages a 60 KB final answer whole; each page fits the CLI's tool-result limit", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "task" });
		const worker = h.workers[0];
		worker.output = longAnswer(60_000);
		worker.settle();
		let pages = "";
		let params: any = { id: worker.id };
		for (let calls = 0; calls < 10; calls++) {
			const r = await h.call("agent_transcript", params);
			const text: string = r.content[0].text;
			assert.ok(text.length < CLI_TOOL_RESULT_CHARS, `page text is ${text.length} chars`);
			const range = text.match(/\n\[Final answer: ([\d,]+) chars; this page is chars [\d,]+–[\d,]+; (?:next page: agent_transcript \{"id":"ag_01","offset":(\d+)\}|end of answer)\.\]\n/);
			assert.ok(range, "a paged answer names its size, range and next offset");
			assert.equal(Number(at(range, 1).replace(/,/g, "")), worker.output.length);
			pages += text.slice(range.index! + range[0].length);
			if (!range[2]) break;
			assert.equal(r.details.finalAnswer.nextOffset, Number(range[2]));
			params = { id: worker.id, offset: Number(range[2]) };
		}
		assert.equal(pages, worker.output);
		// An explicit small range works the same way and states it.
		const r = await h.call("agent_transcript", { id: worker.id, offset: 5, limit: 10 });
		assert.ok(r.content[0].text.endsWith(`\n${worker.output.slice(5, 15)}`));
		assert.deepEqual(r.details.finalAnswer, { total: worker.output.length, offset: 5, end: 15, nextOffset: 15 });
	} finally { await h.close(); }
});

test("full transcript leads with the snapshot path and the whole final answer despite 100 KB of tool traffic", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "task" });
		const worker = h.workers[0];
		const answer = longAnswer(20_000);
		worker.output = answer;
		worker.transcript = [
			{ kind: "task", text: "investigate" },
			...Array.from({ length: 100 }, (_, i) => ({ kind: "tool", toolName: "Bash", text: `cat file${i}\n${"x".repeat(1_000)}` })),
			{ kind: "assistant", text: answer },
		];
		worker.settle();
		const text: string = (await h.call("agent_transcript", { id: worker.id, full: true })).content[0].text;
		assert.ok(text.length < CLI_TOOL_RESULT_CHARS, `full text is ${text.length} chars`);
		assert.ok(text.includes(answer), "the final answer is whole");
		const snapshot = text.slice(0, 300).match(/Full snapshot: (\S+)\]/);
		assert.ok(snapshot, "the snapshot path is within the first 300 chars");
		try {
			const saved = fs.readFileSync(at(snapshot, 1), "utf8");
			assert.ok(saved.includes("cat file99\n") && saved.endsWith(`[assistant] ${answer}`), "the snapshot keeps every retained item");
		} finally { fs.rmSync(path.dirname(at(snapshot, 1)), { recursive: true }); }
	} finally { await h.close(); }
});

test("a cut completion message keeps its trailer last and names a file holding the whole answer", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "task" });
		const worker = h.workers[0];
		const answer = longAnswer(20_000);
		worker.output = answer;
		worker.settle();
		const content: string = h.messages[0][0].content;
		// Sova's report parser (server/reports.ts) anchors on this trailer at the very end.
		assert.ok(content.endsWith("\n[Use agent_transcript for more.]"));
		const file = content.match(/^\[Final answer: ([\d,]+) chars, whole in (\S+); or page it with agent_transcript \{"id":"ag_01","offset":0\}\.\]$/m);
		assert.ok(file, "the size/path line precedes the trailer");
		assert.equal(Number(at(file, 1).replace(/,/g, "")), answer.length);
		try {
			assert.equal(fs.readFileSync(at(file, 2), "utf8"), answer);
			assert.equal(fs.statSync(at(file, 2)).mode & 0o777, 0o600);
		} finally { fs.rmSync(path.dirname(at(file, 2)), { recursive: true }); }
		// A message that fits is sent as is: no file, no trailer.
		worker.output = "short";
		worker.settle();
		assert.doesNotMatch(h.messages[1][0].content, /Final answer:|agent_transcript/);
	} finally { await h.close(); }
});

test("a settled worker wakes an idle parent by default; wake:false and kills only queue", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { agents: [{ prompt: "a" }, { prompt: "b", wake: false }, { prompt: "c" }] });
		assert.equal(h.workers[0].wake, true);
		assert.equal(h.workers[1].wake, false);
		h.workers[0].settle();
		h.workers[1].settle();
		h.workers[2].settle("stopped", "killed");
		assert.equal(h.messages.length, 3);
		assert.deepEqual(
			h.messages.map((m) => m[1]),
			[
				{ deliverAs: "followUp", triggerTurn: true },
				{ deliverAs: "followUp", triggerTurn: false },
				{ deliverAs: "followUp", triggerTurn: false },
			],
		);
		assert.equal(h.messages[0][0].customType, "subagent-complete");
	} finally {
		await h.close();
	}
});

test("fork needs a persisted parent session and passes its file to the child", async () => {
	const h = harness();
	try {
		await assert.rejects(h.call("agent_spawn", { prompt: "task", fork: true }), /persisted parent session/);
		assert.equal(h.workers.length, 0);
		const dir = fs.mkdtempSync(path.join(process.cwd(), ".fork-test-"));
		const file = path.join(dir, "session.jsonl");
		try {
			fs.writeFileSync(file, "{}\n");
			h.ctx.sessionManager.getSessionFile = () => file;
			const r = await h.call("agent_spawn", { prompt: "task", fork: true });
			assert.equal(h.workers[0].forkSession, file);
			assert.equal(h.workers[0].forked, true);
			assert.match(r.content[0].text, /forked/);
			await h.call("agent_spawn", { prompt: "fresh" });
			assert.equal(h.workers[1].forkSession, undefined);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	} finally {
		await h.close();
	}
});

test("child extensions: uninstalled remote sources and missing paths fail, this extension is refused", async () => {
	const h = harness();
	try {
		for (const source of ["npm:definitely-not-installed-xyz", "git:github.com/x/definitely-not-installed"]) {
			await assert.rejects(
				h.call("agent_spawn", { prompt: "task", extensions: [source] }),
				(err: Error) => err.message.includes(`${source} isn't installed: install it first (\`pi install ${source}\`)`),
			);
		}
		assert.equal(h.workers.length, 0);
		await h.call("agent_spawn", { prompt: "task" });
		await assert.rejects(
			h.call("agent_spawn", { prompt: "task", extensions: ["./definitely-missing-extension.ts"] }),
			/not found/,
		);
		const self = path.join(path.dirname(new URL(import.meta.url).pathname), "index.ts");
		await assert.rejects(h.call("agent_spawn", { prompt: "task", extensions: [self] }), /do not nest/);
		await assert.rejects(
			h.call("agent_spawn", { prompt: "task", extensions: [path.dirname(self)] }),
			/do not nest/,
		);
		assert.equal(h.workers.length, 1);
		// Whole-batch validation: a bad source in the second spec starts nothing.
		await assert.rejects(
			h.call("agent_spawn", { agents: [{ prompt: "ok" }, { prompt: "bad", extensions: [self] }] }),
			/do not nest/,
		);
		assert.equal(h.workers.length, 1);
	} finally {
		await h.close();
	}
});

test("the retired pi-web-access add-on, named by a spawn or a team member, is left out with a note: never loaded, never a failure", async () => {
	for (const source of ["npm:pi-web-access", "npm:pi-web-access@0.10.2", " npm:pi-web-access ", "/home/u/.pi/agent/npm/node_modules/pi-web-access", "/x/pi-web-access/"])
		assert.equal(isRetiredWebSource(source), true, source);
	for (const source of ["npm:pi-web-access-extra", "npm:@scope/pi-web-access", "./pi-web-access.ts", "npm:other"]) assert.equal(isRetiredWebSource(source), false, source);
	const h = harness();
	try {
		const own = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "explain", "prompt.ts");
		const r = await h.call("agent_spawn", { agents: [{ prompt: "alone", extensions: ["npm:pi-web-access"] }, { prompt: "beside", extensions: ["npm:pi-web-access@1.0.0", own] }] });
		assert.match(r.content[0].text, new RegExp(RETIRED_WEB_NOTE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
		const [alone, beside] = h.workers.slice(-2);
		assert.equal(alone.extensions.some((e: string) => e.includes("pi-web-access")), false);
		assert.equal(beside.extensions.some((e: string) => e.includes("pi-web-access")), false);
		assert.ok(beside.extensions.includes(own), "the other sources still load");
		// Nothing of it is kept for a resume either.
		const plain = await h.call("agent_spawn", { prompt: "plain" });
		assert.doesNotMatch(plain.content[0].text, /pi-web-access/);
		const team = await h.call("team_create", { name: "Web", objective: "o", members: [{ role: "reader", prompt: "p", extensions: ["npm:pi-web-access"] }] });
		assert.ok(team.content[0].text.includes(RETIRED_WEB_NOTE));
		assert.equal(h.workers.some((w: { extensions: string[] }) => w.extensions.some((e) => e.includes("pi-web-access"))), false);
	} finally {
		await h.close();
	}
});

test("installed npm and git sources map to Pi's user-scope directories; others refuse the spawn", () => {
	const dir = fs.mkdtempSync(path.join(process.cwd(), ".pkg-test-"));
	try {
		fs.mkdirSync(path.join(dir, "npm", "node_modules", "@scope", "name"), { recursive: true });
		fs.mkdirSync(path.join(dir, "npm", "node_modules", "plain"), { recursive: true });
		fs.mkdirSync(path.join(dir, "git", "github.com", "owner", "repo"), { recursive: true });
		assert.equal(installedPackageDir("npm:plain", dir), path.join(dir, "npm", "node_modules", "plain"));
		assert.equal(installedPackageDir("npm:plain@1.2.3", dir), undefined); // no manifest
		fs.writeFileSync(path.join(dir, "npm", "node_modules", "plain", "package.json"), JSON.stringify({ name: "plain", version: "1.2.3" }));
		assert.equal(installedPackageDir("npm:plain@1.2.3", dir), path.join(dir, "npm", "node_modules", "plain"));
		for (const pin of ["1.2.4", "^1.2.3", "~1.2.3", "1", "1.2", "latest", "*", ""]) {
			assert.equal(installedPackageDir(`npm:plain@${pin}`, dir), undefined, pin);
		}
		const scopedManifest = path.join(dir, "npm", "node_modules", "@scope", "name", "package.json");
		fs.writeFileSync(scopedManifest, JSON.stringify({ name: "@scope/name", version: "2.0.0-beta.1" }));
		assert.equal(installedPackageDir("npm:@scope/name@2.0.0-beta.1", dir), path.dirname(scopedManifest));
		assert.equal(installedPackageDir("npm:@scope/name@2", dir), undefined);
		fs.writeFileSync(scopedManifest, "invalid json");
		assert.equal(installedPackageDir("npm:@scope/name@2.0.0-beta.1", dir), undefined);
		fs.writeFileSync(scopedManifest, JSON.stringify({ name: "wrong", version: "2.0.0" }));
		assert.equal(installedPackageDir("npm:@scope/name@2.0.0", dir), undefined);
		for (const pin of ["v1", "main", "abc123", "refs/tags/v1"]) {
			// Even a coincidentally named installed directory is not ref verification.
			fs.mkdirSync(path.join(dir, "git", "github.com", "owner", `repo@${pin}`), { recursive: true });
			assert.equal(installedPackageDir(`git:github.com/owner/repo@${pin}`, dir), undefined);
			assert.equal(installedPackageDir(`git:github.com/owner/repo.git@${pin}`, dir), undefined);
		}
		assert.equal(installedPackageDir("git:github.com/owner/repo", dir), path.join(dir, "git", "github.com", "owner", "repo"));
		assert.equal(installedPackageDir("git:github.com/owner/repo.git", dir), path.join(dir, "git", "github.com", "owner", "repo"));
		assert.equal(installedPackageDir("npm:missing", dir), undefined);
		assert.equal(installedPackageDir("git:github.com/owner/other", dir), undefined);
		assert.equal(installedPackageDir("npm:../escape", dir), undefined);
		assert.equal(installedPackageDir("git:github.com/../x", dir), undefined);
		// At spawn validation: an installed exact pin and a checkout resolve to their directories;
		// an uninstalled package, a range pin and a git ref pin refuse the spawn.
		fs.writeFileSync(path.join(dir, "npm", "node_modules", "plain", "package.json"), JSON.stringify({ name: "plain", version: "1.2.3" }));
		assert.equal(resolveExtensionSource("npm:plain@1.2.3", dir, dir), path.join(dir, "npm", "node_modules", "plain"));
		assert.equal(resolveExtensionSource("git:github.com/owner/repo", dir, dir), path.join(dir, "git", "github.com", "owner", "repo"));
		for (const source of ["npm:missing", "npm:plain@^1", "git:github.com/owner/repo@v1"]) {
			assert.throws(() => resolveExtensionSource(source, dir, dir), { message: `${source} isn't installed: install it first (\`pi install ${source}\`)` }, source);
		}
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test("cancelled rollback wait returns promptly but ownership lasts until confirmed closure", async () => {
	const h = harness();
	const created: any[] = [];
	const backend = fakeBackend(created);
	const create = backend.create;
	let close!: () => void;
	const closed = new Promise<void>((resolve) => { close = resolve; });
	backend.create = (options, handlers) => {
		if (created.length === 2) throw new Error("factory failure");
		const worker: any = create(options, handlers);
		// Third-party kill resolving before termination must not release ownership.
		worker.kill = async () => { worker.killCalls = (worker.killCalls ?? 0) + 1; };
		worker.whenClosed = closed.then(() => { worker.status = "killed"; worker.processAlive = false; });
		return worker;
	};
	h.bus.emit(BACKEND_REGISTER_EVENT, backend);
	try {
		const controller = new AbortController();
		const spawning = h.call("agent_spawn", { prompt: "task", backend: backend.id, count: 3 }, controller.signal);
		await new Promise((r) => setTimeout(r, 5));
		controller.abort();
		await assert.rejects(spawning, /factory failure; rollback termination wait cancelled for ag_01, ag_02 \(still owned/);
		assert.ok(created.every((w) => w.killCalls === 1));
		assert.equal((await h.call("agent_list")).details.agents.length, 0, "never published");
		await h.call("agent_spawn", { prompt: "fill", count: 20 });
		await assert.rejects(h.call("agent_spawn", { prompt: "over", count: 3 }), /This request starts 3 workers\. A chat runs at most 24 workers at once .*; 22 are live now, so 2 more fit\. Stop 1 with agent_kill first/);
		const killed = await h.call("agent_kill", { all: true });
		assert.equal(killed.details.killed.length, 20, "unpublished IDs are not public targets");
		assert.ok(!killed.details.killed.some((id: string) => ["ag_01", "ag_02"].includes(id)));
		assert.equal(killed.details.rollbackPending, 2);
		assert.match(killed.content[0].text, /2 unpublished worker\(s\) from a failed spawn are still terminating/);
		close(); await closed; await new Promise((r) => setTimeout(r, 0));
		await h.call("agent_spawn", { prompt: "after closure", count: 8 });
		assert.equal((await h.call("agent_kill", { all: true })).details.rollbackPending, 0);
		assert.equal(h.messages.length, 0, "rollback workers never wake the parent");
	} finally { close(); await h.close(); }
});

test("completion wake is sent even when the UI notification throws", async () => {
	const h = harness();
	h.ctx.ui.notify = () => { throw new Error("stale UI"); };
	try {
		await h.call("agent_spawn", { prompt: "task" });
		h.workers[0].output = "RESULT";
		h.workers[0].settle();
		assert.equal(h.messages.length, 1);
		assert.match(h.messages[0][0].content, /RESULT/);
		assert.equal(h.messages[0][1].triggerTurn, true);
	} finally { await h.close(); }
});

test("team_create composes headers before backend validation, commits membership and persists one create entry", async () => {
	const h = harness();
	const created: any[] = [];
	const validated: string[] = [];
	const backend = fakeBackend(created);
	const validate = backend.validate;
	backend.validate = (spec, ctx) => { validated.push(spec.prompt); return validate(spec, ctx); };
	h.bus.emit(BACKEND_REGISTER_EVENT, backend);
	const snapshots: any[] = [];
	const offSnapshots = h.bus.on("subagents:workers-snapshot", (data) => snapshots.push(data));
	try {
		const r = await h.call("team_create", {
			name: "Alpha",
			objective: "Ship the thing",
			defaults: { backend: "native-cli", model: "claude-opus-5-5", effort: "high" },
			members: [
				{ role: "builder", prompt: "Implement it.", ownedPaths: ["src/api"] },
				{ role: "reviewer", prompt: "Review it.", backend: "pi", wake: false },
			],
		});
		assert.equal(r.details.teamId, "team_01");
		assert.equal(r.details.groupId, "run_01");
		// Sova's coordinator first and its monitor last, on the chat's own model (no settings name one).
		assert.deepEqual(r.details.members, [
			{ workerId: "ag_01", role: "coordinator", backend: "pi", model: "test/model", orchestrator: true, duty: "coordinator" },
			{ workerId: "ag_02", role: "builder", backend: "native-cli", model: "claude-opus-5-5" },
			{ workerId: "ag_03", role: "reviewer", backend: "pi", model: "test/model" },
			{ workerId: "ag_04", role: "monitor", backend: "pi", model: "test/model", duty: "monitor" },
		]);
		assert.match(r.content[0].text, /Created team_01 \(Alpha\) with 4 member\(s\) in run_01/);
		assert.match(r.content[0].text, /advisory, not a lock/);
		// The composed header reached the backend before its validation ran.
		assert.equal(validated.length, 1);
		assert.ok(at(validated, 0).startsWith([
			"[Team assignment from the parent Pi session]",
			"Team: Alpha (team_01)",
			"Objective: Ship the thing",
			"Your role: builder",
			"Your declared ownership: src/api",
			"Other members at team creation:",
			"- coordinator (coordinator): none declared",
			"- reviewer: none declared",
			"- monitor (monitor): none declared",
		].join("\n")));
		assert.ok(at(validated, 0).endsWith("[Your task]\nImplement it."));
		// The pi member never inherits Claude defaults; roles are worker names.
		const reviewer = h.workers[1];
		assert.equal(reviewer.name, "reviewer");
		assert.equal(reviewer.wake, false);
		assert.equal(reviewer.model, "test/model");
		assert.equal(reviewer.effort, "high", "pi members inherit the parent effort, not team defaults");
		assert.match(reviewer.task, /Your role: reviewer/);
		assert.match(reviewer.task, /- builder: src\/api/);
		assert.equal(created[0].name, "builder");
		assert.equal(created[0].model, "claude-opus-5-5");
		assert.equal(created[0].effort, "high");
		// The run cross-references the team in its label.
		const listed = await h.call("agent_list");
		assert.match(listed.content[0].text, /run_01 — team_01 · Alpha/);
		// Exactly one team entry, after the worker-ID reservation entry.
		const teamEntries = h.appended.filter((e) => e.customType === "subagents-team-v1");
		assert.equal(teamEntries.length, 1);
		assert.equal(teamEntries[0].data.version, 1);
		assert.equal(teamEntries[0].data.op, "create");
		assert.deepEqual(
			{ ...teamEntries[0].data.team, createdAt: undefined },
			{ id: "team_01", name: "Alpha", objective: "Ship the thing", createdAt: undefined, briefing: "all" },
		);
		assert.deepEqual(
			teamEntries[0].data.members.map((m: any) => [m.workerId, m.role, m.backend, m.model, m.groupId, m.ownedPaths]),
			[["ag_01", "coordinator", "pi", "test/model", "run_01", []], ["ag_02", "builder", "native-cli", "claude-opus-5-5", "run_01", ["src/api"]], ["ag_03", "reviewer", "pi", "test/model", "run_01", []], ["ag_04", "monitor", "pi", "test/model", "run_01", []]],
		);
		assert.equal(h.appended.findIndex((e) => e.customType === "subagents-counters-v2") > -1, true);
		assert.ok(h.appended.findIndex((e) => e.customType === "subagents-counters-v2") < h.appended.indexOf(teamEntries[0]));
		// Team members' snapshot rows add only teamId (still version 1); solo workers omit it.
		const committed = snapshots.find((s: any) => s.workers.length === 4);
		assert.deepEqual(committed.workers.map((w: any) => w.teamId), ["team_01", "team_01", "team_01", "team_01"], "first published rows already carry teamId");
		await h.call("agent_spawn", { prompt: "plain", wake: false });
		h.bus.emit("subagents:workers-request", { version: 1 });
		assert.equal(snapshots.at(-1).version, 1);
		const rows = snapshots.at(-1).workers;
		const byId = (id: string) => rows.find((w: any) => w.id === id);
		assert.ok(!("teamId" in byId("ag_05")));
		for (const id of ["ag_02", "ag_03"]) {
			assert.equal(byId(id).teamId, "team_01");
			assert.deepEqual(Object.keys(byId(id)).filter((k) => k !== "teamId").sort(), Object.keys(byId("ag_05")).sort(), `snapshot row for ${id} has the plain-worker shape plus teamId`);
			assert.ok(!("role" in byId(id)) && !("ownedPaths" in byId(id)) && !("team" in byId(id)));
		}
	} finally { offSnapshots(); await h.close(); }
});

test("team_create rejects cleanly: no team, no entry, no worker; reserved IDs are never reused", async () => {
	const h = harness();
	const created: any[] = [];
	const backend = fakeBackend(created);
	const original = backend.create;
	backend.create = (options, handlers) => {
		if (created.length === 1) throw new Error("factory failed for second member");
		return original(options, handlers);
	};
	h.bus.emit(BACKEND_REGISTER_EVENT, backend);
	try {
		// Whole-batch schema/shape validation happens inside TeamStore before any spec resolves.
		await assert.rejects(h.call("team_create", { name: "Dup", objective: "o", members: [{ role: "a", prompt: "x" }, { role: " A ", prompt: "y" }] }), /Duplicate role/);
		await assert.rejects(h.call("team_create", { name: "Count", objective: "o", members: [{ role: "a", prompt: "x", count: 2 }] }), /^Error: members\[0\] \(a\): count is not a member setting; a member is one role/);
		await assert.rejects(h.call("team_create", { name: "Keys", objective: "o", members: [{ role: "a", prompt: "x" }], defaults: { count: 2 } }), /Unsupported team default count/);
		assert.equal(h.workers.length, 0);
		assert.equal(created.length, 0);
		// Backend validation rejects before any factory runs (pi and claude mixed).
		await assert.rejects(h.call("team_create", {
			name: "Mixed", objective: "o",
			members: [{ role: "one", prompt: "a", backend: "native-cli" }, { role: "two", prompt: "b", model: "missing/model" }],
		}), /Unknown model/);
		assert.equal(h.workers.length, 0);
		assert.equal(created.length, 0);
		// A factory failure after the first member rolls back the whole batch:
		// no team, no entry, no group; the created worker is confirmed terminated.
		await assert.rejects(h.call("team_create", {
			name: "Doomed", objective: "o",
			defaults: { backend: "native-cli" },
			members: [{ role: "one", prompt: "a" }, { role: "two", prompt: "b" }],
		}), /factory failed for second member/);
		assert.equal(created.length, 1);
		assert.equal(created[0].id, "ag_02", "after Sova's coordinator, which started first");
		assert.equal(created[0].status, "killed");
		assert.deepEqual(h.workers.map((w: any) => [w.id, w.status]), [["ag_01", "killed"]], "the coordinator is rolled back too");
		assert.equal(h.appended.filter((e) => e.customType === "subagents-team-v1").length, 0);
		assert.match((await h.call("team_list")).content[0].text, /No teams/);
		assert.equal((await h.call("agent_list")).details.agents.length, 0);
		assert.equal(h.messages.length, 0, "rolled-back members never wake the parent");
		// Consumed numbers stay consumed within the session: the Mixed validation
		// failure reserved team_01, the rolled-back Doomed reserved team_02.
		const next = await h.call("team_create", { name: "Next", objective: "o", members: [{ role: "solo", prompt: "p" }] });
		assert.equal(next.details.teamId, "team_03");
		assert.deepEqual(next.details.members.map((m: any) => m.workerId), ["ag_04", "ag_05", "ag_06"], "Doomed consumed ag_01-ag_03");
		// The shared live cap applies to team batches before any worker starts, Sova's two roles counted.
		await h.call("agent_spawn", { prompt: "slot", count: 18 });
		assert.equal(h.workers.length, 22, "the rolled-back coordinator, Next's three, 18 slots");
		await assert.rejects(h.call("team_create", {
			name: "Over", objective: "o",
			members: Array.from({ length: 4 }, (_, i) => ({ role: `m${i}`, prompt: "p" })),
		}), /^Error: This team needs 6 workers running: the 4 members you named \+ the coordinator "coordinator" and monitor "monitor" Sova adds[^.]*\. A chat runs at most 24 workers at once .*; 21 are live now, so 3 more fit\. Stop 3 with agent_kill first/);
		assert.equal(h.workers.length, 22);
	} finally { await h.close(); }
});

test("team_add extends a session team in another run, reuses defaults and persists the addition", async () => {
	const h = harness();
	const created: any[] = [];
	h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(created));
	try {
		await h.call("team_create", {
			name: "Core", objective: "obj",
			defaults: { backend: "native-cli", model: "claude-opus-5-5" },
			members: [{ role: "lead", prompt: "start" }],
		});
		const add = await h.call("team_add", { team: "core", members: [{ role: "docs", prompt: "write docs", ownedPaths: ["docs/"] }] });
		assert.equal(add.details.teamId, "team_01");
		assert.equal(add.details.groupId, "run_02", "teams span independent run groups");
		assert.match(add.content[0].text, /Added 1 member\(s\) to team_01 \(Core\) in run_02/);
		assert.deepEqual(add.details.members, [{ workerId: "ag_04", role: "docs", backend: "native-cli", model: "claude-opus-5-5" }], "after the coordinator, lead and monitor");
		// The joiner's header lists the create-time roster; existing members are never rewritten.
		assert.match(created[1].task, /Other members when you joined:\n- coordinator \(coordinator\): none declared\n- lead: none declared\n- monitor \(monitor\): none declared/);
		assert.match(created[1].task, /Your declared ownership: docs\//);
		assert.doesNotMatch(created[0].task, /docs/);
		const adds = h.appended.filter((e) => e.customType === "subagents-team-v1" && e.data.op === "add");
		assert.equal(adds.length, 1);
		assert.equal(adds[0].data.teamId, "team_01");
		assert.deepEqual(adds[0].data.members.map((m: any) => [m.workerId, m.role, m.groupId]), [["ag_04", "docs", "run_02"]]);
		// Roles stay unique against committed members; nothing starts on rejection.
		await assert.rejects(h.call("team_add", { team: "team_01", members: [{ role: " DOCS ", prompt: "again" }] }), /already exists in this team/);
		assert.equal(created.length, 2);
		await assert.rejects(h.call("team_add", { team: "team_09", members: [{ role: "x", prompt: "p" }] }), /No such team: team_09/);
		const list = await h.call("team_list", { team: "team_01" });
		assert.match(list.content[0].text, /team_01 — Core \[this session\] · 4 working/);
		assert.match(list.content[0].text, /ag_02 lead \[native-cli\] working \(running\) · context — · owns: none declared/);
		assert.match(list.content[0].text, /ag_04 docs \[native-cli\] working \(running\) · context — · owns: docs\//);
		assert.deepEqual(list.details.teams.map((t: any) => t.id), ["team_01"]);
	} finally { await h.close(); }
});

test("team history restores read-only from the active branch; counters reserve across every entry", async () => {
	const h = harness();
	const teamEntry = (data: unknown) => ({ type: "custom", customType: "subagents-team-v1", data });
	const old = teamEntry({
		version: 1, op: "create",
		team: { id: "team_04", name: "Old", objective: "past", createdAt: 1 },
		members: [{ workerId: "ag_03", role: "lead", ownedPaths: ["src"], backend: "claude-code", model: "claude-opus-5-5", groupId: "run_02", addedAt: 1 }],
	});
	const elsewhere = teamEntry({
		version: 1, op: "create",
		team: { id: "team_06", name: "Elsewhere", objective: "other branch", createdAt: 2 },
		members: [],
	});
	try {
		h.ctx.sessionManager.getEntries = () => [
			{ type: "custom", customType: "subagents-counters-v2", data: { agentCounter: 3, groupCounter: 2 } },
			old,
			elsewhere,
		];
		h.ctx.sessionManager.getBranch = () => [old];
		await h.start();
		let list = await h.call("team_list");
		assert.match(list.content[0].text, /team_04 — Old \[history, read-only but team_eject\] · 1 unavailable/);
		assert.match(list.content[0].text, /ag_03 lead \[claude-code\] unavailable · owns: src · unavailable: Recorded in an earlier session or before reload/);
		assert.doesNotMatch(list.content[0].text, /Elsewhere/, "teams on other branches are never displayed");
		await assert.rejects(h.call("team_add", { team: "team_04", members: [{ role: "x", prompt: "p" }] }), /history from an earlier session/);
		await assert.rejects(h.call("team_add", { team: "old", members: [{ role: "x", prompt: "p" }] }), /history/);
		assert.equal(h.workers.length, 0, "restored members are never adopted");
		// IDs resume past every persisted entry, including other branches.
		const created = await h.call("team_create", { name: "Fresh", objective: "now", members: [{ role: "solo", prompt: "p" }] });
		assert.equal(created.details.teamId, "team_07");
		assert.equal(created.details.groupId, "run_03");
		assert.deepEqual(created.details.members.map((m: any) => m.workerId), ["ag_04", "ag_05", "ag_06"]);
		list = await h.call("team_list");
		assert.match(list.content[0].text, /team_04 — Old \[history, read-only but team_eject\]/);
		assert.match(list.content[0].text, /team_07 — Fresh \[this session\]/);
		// After a reload the team is history, yet its unavailable member's seat can be released: the
		// entry goes on this branch, so it folds back with the team.
		const ejected = await h.call("team_eject", { team: "old", member: "lead" });
		assert.match(ejected.content[0].text, /^Ejected ag_03 \(lead\) from team_04 at /);
		assert.deepEqual(h.appended.filter((e) => e.customType === "subagents-team-v1" && e.data.op === "eject").map((e) => [e.data.teamId, e.data.workerId]), [["team_04", "ag_03"]]);
		assert.match((await h.call("team_list", { team: "team_04" })).content[0].text, /team_04 — Old \[history, read-only but team_eject\] · 1 ejected/);
		await assert.rejects(h.call("team_add", { team: "team_04", members: [{ role: "x", prompt: "p" }] }), /history from an earlier session/, "team_add still refuses it");
		// A tree jump re-reads history; session teams and their members stay put.
		h.ctx.sessionManager.getBranch = () => [teamEntry({
			version: 1, op: "create",
			team: { id: "team_07", name: "Shadow", objective: "stale", createdAt: 3 },
			members: [],
		})];
		h.event("session_tree", {});
		list = await h.call("team_list");
		assert.match(list.content[0].text, /team_07 — Fresh/, "a live team ID is never shadowed by history");
		assert.doesNotMatch(list.content[0].text, /Shadow/);
		assert.doesNotMatch(list.content[0].text, /team_04/, "teams from the abandoned branch disappear");
		assert.deepEqual(h.workers.map((w: any) => [w.name, w.status]), [["coordinator", "running"], ["solo", "running"], ["monitor", "running"]]);
		// Filtering accepts names, lists one team, and rejects the unknown.
		assert.deepEqual((await h.call("team_list", { team: "fresh" })).details.teams.map((t: any) => t.id), ["team_07"]);
		await assert.rejects(h.call("team_list", { team: "missing" }), /No such team: missing/);
	} finally { await h.close(); }
});

test("team_list records bounded control actions and reports pruned members with last known status", async () => {
	const h = harness();
	try {
		await h.call("team_create", { name: "Ops", objective: "obj", members: [{ role: "worker", prompt: "p", wake: false }] });
		const member = h.workers[1]; // after Sova's coordinator
		await h.call("agent_steer", { id: "ag_02", message: "keep going", mode: "followUp" });
		let list = await h.call("team_list");
		assert.match(list.content[0].text, /#1 parent followUp → ag_02 \(worker\): accepted-or-queued/);
		assert.equal(list.details.teams[0].actions[0].preview, "keep going");
		// Steering a non-member records nothing.
		await h.call("agent_spawn", { prompt: "plain", wake: false });
		await h.call("agent_steer", { id: "ag_04", message: "not a member" });
		assert.equal((await h.call("team_list")).details.teams[0].actions.length, 1);
		// Retention eviction leaves the member unavailable with its last observed state.
		member.settle("boom", "error");
		for (let i = 0; i < 50; i++) {
			await h.call("agent_spawn", { prompt: `filler ${i}`, wake: false });
			h.workers.at(-1).settle(undefined, "done");
		}
		list = await h.call("team_list");
		const view = list.details.teams[0].members[1];
		assert.equal(view.available, false);
		assert.equal(view.availability, "pruned");
		assert.equal(view.state, "unavailable");
		assert.equal(view.status, "error");
		assert.equal(view.reason, "Removed from the manager by finished-worker retention; last known status shown.");
		assert.match(list.content[0].text, /team_01 — Ops \[this session\] · 2 working · 1 unavailable/);
		assert.match(list.content[0].text, /ag_02 worker \[pi\] unavailable \(error\)/);
		assert.match(list.content[0].text, /error: boom/);
		// Exact pruned IDs stay unavailable to control tools too.
		await assert.rejects(h.call("agent_steer", { id: "ag_02", message: "late" }), /unavailable/);
	} finally { await h.close(); }
});

test("/team opens the team workspace and never sends a message or starts work", async () => {
	const h = harness();
	let view: any;
	let done: (value: null) => void;
	let customCalls = 0;
	h.ctx.ui.custom = (factory: any, options: any) => new Promise((resolve) => {
		customCalls++;
		done = resolve;
		options?.onHandle?.({ setHidden() {}, focus() {} });
		view = factory({ requestRender() {} }, { fg: (_: string, text: string) => text }, {}, resolve);
	});
	try {
		assert.ok(h.commands.has("team"));
		// Bare /team opens the workspace overlay; nothing reaches the model.
		const opened = h.commands.get("team").handler("", h.ctx);
		assert.equal(customCalls, 1, "bare /team opens one overlay");
		assert.ok(view, "workspace view created");
		assert.ok(typeof view.render === "function" && typeof view.dispose === "function");
		assert.ok(view.render(100).some((l: string) => /Teams \(0\)/.test(l)), "team workspace renders empty state");
		// Reopening the same workspace is a no-op without a second overlay.
		await h.commands.get("team").handler("", h.ctx);
		assert.equal(customCalls, 1);
		// `/team <objective>` sends exactly one extension-origin planning message
		// (never a user message) and opens no additional overlay.
		h.ctx.isIdle = () => true;
		await h.commands.get("team").handler("plan a refactor", h.ctx);
		assert.equal(customCalls, 1, "planning does not open an overlay");
		assert.equal(h.messages.length, 1, "exactly one planning message");
		const [message, options] = h.messages.at(-1);
		assert.equal(message.customType, "team-plan");
		assert.equal(message.display, true);
		assert.deepEqual(options, { deliverAs: "followUp", triggerTurn: true });
		assert.match(message.content, /plan a refactor/);
		assert.match(message.content, /team_create/);
		assert.doesNotMatch(h.notices.at(-1)?.[0] ?? "", /busy/, "an idle parent is not told it queued");
		assert.equal(h.userMessages.length, 0, "never a user turn");
		assert.equal(h.workers.length, 0);
		// Without a TUI the workspace refuses with a warning, still never sending.
		done!(null); await opened;
		h.ctx.mode = "rpc";
		await h.commands.get("team").handler("", h.ctx);
		assert.equal(customCalls, 1);
		assert.match(h.notices.at(-1)[0], /team workspace.*requires Pi's interactive TUI/);
		assert.equal(h.messages.length, 1, "bare /team in RPC mode sends nothing");
		assert.equal(h.workers.length, 0);
	} finally { await h.close(); }
});

test("/team <objective> while streaming queues the identical followUp and says so; works without a UI", async () => {
	const h = harness();
	h.ctx.isIdle = () => false;
	try {
		await h.commands.get("team").handler("untangle the deploy pipeline", h.ctx);
		assert.equal(h.messages.length, 1);
		const [message, options] = h.messages.at(-1);
		assert.equal(message.customType, "team-plan");
		assert.equal(message.display, true);
		assert.deepEqual(options, { deliverAs: "followUp", triggerTurn: true }, "same options whether idle or streaming; triggerTurn is inert while streaming");
		assert.match(message.content, /\[Team planning requested by the user with \/team\]/);
		assert.match(message.content, /Objective: untangle the deploy pipeline/);
		// The message carries the review-mandated instructions: explicit
		// team_create/team_add roles and ownership, obeying the tools, reporting
		// wake/default cost, and the mediated member tools.
		assert.match(message.content, /team_create with a short unique name/);
		assert.match(message.content, /team_add/);
		assert.match(message.content, /explicit unique role/);
		assert.match(message.content, /declared ownedPaths for files they don't share \(advisory/);
		assert.match(message.content, /Obey the team tool descriptions, schemas and limits/);
		assert.match(message.content, /team_msg .* team_ask/);
		assert.match(message.content, /You remain the authority, and each member's final answer is its report/);
		assert.match(message.content, /each member runs on its work kind's model \(below; a model you name for it wins/);
		// Every team gets Sova's coordinator and monitor: the chat plans only the workers, and is told the cost.
		assert.match(message.content, /Every team gets a coordinator and a monitor from Sova: plan only the members who do the work\./);
		assert.match(message.content, /the team runs 2 more workers than you name \(its coordinator and monitor\), so small independent jobs are cheaper as separate workers with agent_spawn/);
		assert.match(message.content, /team_create adds the coordinator "coordinator" on this chat's own model \(pi\/test\/model\/high\) and the monitor "monitor" on this chat's own model \(pi\/test\/model\/high\)/);
		// The /team message says the coordinator has not seen the conversation, unconditionally; none mentions an on/off switch.
		assert.match(message.content, /- The team's coordinator has not seen this conversation: the objective above is only what the user typed\. Before you pass it on, add what your instructions on creating a team ask for\./);
		assert.doesNotMatch(message.content, /Team briefing is on|Experimental|on\/off|switch/i);
		// What must never appear is a lead mark or a setting that leaves a standing role out.
		assert.doesNotMatch(message.content, /orchestrator|wake=true|defaults\.(coordinator|monitor)|(coordinator|monitor)\s*[:=]\s*(off|false|disabled)/, "no lead mark, no way to leave a role out");
		assert.match(h.notices.at(-1)[0], /busy; team planning was queued as a follow-up/);
		assert.equal(h.notices.at(-1)[1], "info");
		assert.equal(h.userMessages.length, 0, "never a user turn");
		assert.equal(h.workers.length, 0);
		// A long objective is never cut or marked truncated (S1 removed the 4,000-character limit).
		const longObjective = `edge ${"x".repeat(6000)}`;
		await h.commands.get("team").handler(longObjective, h.ctx);
		const longContent = h.messages.at(-1)[0].content;
		const objectiveLine = longContent.split("\n").find((line: string) => line.startsWith("Objective: "));
		assert.equal(objectiveLine, `Objective: ${longObjective}`, "the whole objective, never cut");
		assert.doesNotMatch(longContent, /truncated|character team objective limit/);
		// Without a UI the planning message is still sent; notices are skipped.
		h.ctx.mode = "print";
		h.ctx.hasUI = false;
		h.ctx.isIdle = () => false;
		await h.commands.get("team").handler("plan quietly", h.ctx);
		assert.equal(h.messages.length, 3);
		assert.match(h.messages.at(-1)[0].content, /plan quietly/);
		assert.doesNotMatch(h.notices.at(-1)[0], /plan quietly/, "no notice without a UI");
		assert.equal(h.userMessages.length, 0);
	} finally { await h.close(); }
});

test("team widget installs on refresh with fresh detached views, follows member state, and clears on shutdown", async () => {
	const h = harness();
	const widgetCalls: { key: string; content: any; options: any }[] = [];
	const components: any[] = [];
	h.ctx.ui.setWidget = (key: string, content: any, options: any) => {
		widgetCalls.push({ key, content, options });
		if (typeof content === "function")
			components.push(content({ requestRender() {} }, { fg: (_c: string, s: string) => s, bold: (s: string) => s }));
	};
	try {
		// No teams: the widget key is never installed.
		await h.call("agent_spawn", { prompt: "plain worker", wake: false });
		assert.equal(widgetCalls.length, 0, "no widget without teams");
		// team_create's refresh installs the component-form widget once, above the editor.
		const created = await h.call("team_create", {
			name: "Ops",
			objective: "Ship it",
			members: [{ role: "builder", prompt: "build", ownedPaths: ["src/api"], wake: false }],
		});
		const memberId = created.details.members[1].workerId; // after Sova's coordinator
		const member = () => h.workers.find((w: any) => w.id === memberId);
		assert.equal(widgetCalls.length, 1);
		assert.equal(at(widgetCalls, 0).key, "team");
		assert.equal(typeof at(widgetCalls, 0).content, "function", "component form (never string rows)");
		assert.equal(at(widgetCalls, 0).options, undefined, "default placement above the editor");
		assert.equal(components.length, 1);
		const widget = components[0];
		const first = widget.render(100);
		assert.ok(first.some((l: string) => l.includes("◆ Ops (team_01)") && l.includes("3 working")), first.join("\n"));
		assert.ok(first.some((l: string) => l.includes(`● builder [pi] ${memberId} · working`) && l.includes("owns: src/api")), first.join("\n"));
		assert.ok(first.at(-1).includes("session-scoped teams"), "legend row");
		assert.ok(first.every((l: string) => visibleWidth(l) === 100), "every row exactly 100 cells");
		// Later refreshes push fresh, detached views into the same component.
		const pushed: any[] = [];
		const original = widget.update.bind(widget);
		widget.update = (views: any) => { pushed.push(views); original(views); };
		member().settle();
		await new Promise((r) => setTimeout(r, 200));
		assert.ok(pushed.length >= 1, "the throttled refresh pushed views");
		assert.equal(widgetCalls.length, 1, "updates never reinstall the widget");
		const last = pushed.at(-1)[0];
		assert.equal(last.id, "team_01");
		assert.equal(last.members[1].workerId, memberId);
		assert.equal(last.members[1].state, "idle", "failure-aware member state follows the worker");
		assert.ok(pushed.every((v, i) => i === 0 || v !== pushed[i - 1]), "every push is a fresh array");
		// Detached: mutating a pushed view corrupts neither the store nor the widget.
		last.name = "MUTATED";
		last.members[1].role = "MUTATED";
		last.members.length = 0;
		member().change();
		await new Promise((r) => setTimeout(r, 200));
		assert.equal(pushed.at(-1)[0].members[1].role, "builder");
		const listed = await h.call("team_list");
		assert.match(listed.content[0].text, new RegExp(`${memberId} builder`));
		const rendered = widget.render(100).join("\n");
		assert.match(rendered, /◐ builder/);
		assert.doesNotMatch(rendered, /MUTATED/);
		// Failure-aware idle: an errored task shows failed, never idle.
		member().settle("boom", "error");
		await new Promise((r) => setTimeout(r, 200));
		const failed = widget.render(100).join("\n");
		assert.match(failed, /1 failed/);
		assert.match(failed, new RegExp(`✗ builder \\[pi\\] ${memberId} · failed`));
		// A backend permission dialog owns the screen: the widget is cleared while
		// any dialog token is open (refreshes never reinstall it) and restored with
		// fresh views when the last token closes.
		h.bus.emit(BACKEND_DIALOG_EVENT, { version: 1, token: "perm", open: true });
		assert.equal(widgetCalls.at(-1)!.key, "team");
		assert.equal(widgetCalls.at(-1)!.content, undefined, "widget hidden while a permission dialog is open");
		member().change();
		await new Promise((r) => setTimeout(r, 200));
		assert.equal(widgetCalls.at(-1)!.content, undefined, "refresh cannot reinstall while a dialog is open");
		const restoredBefore = widgetCalls.length;
		h.bus.emit(BACKEND_DIALOG_EVENT, { version: 1, token: "perm", open: false });
		assert.equal(widgetCalls.length, restoredBefore + 1, "restored once the last dialog closes");
		assert.equal(typeof widgetCalls.at(-1)!.content, "function", "widget reinstalled after the dialog");
		const restored = components.at(-1)!;
		assert.ok(restored.render(100).join("\n").includes("Ops"), "restored widget shows fresh views");
		// Shutdown clears the widget key and nothing ever reinstalls it.
		const before = widgetCalls.length;
		await h.close();
		assert.equal(widgetCalls.length, before + 1, "exactly one clear on shutdown");
		assert.equal(widgetCalls.at(-1)!.key, "team");
		assert.equal(widgetCalls.at(-1)!.content, undefined, "widget removed on shutdown");
		member()?.change?.();
		await new Promise((r) => setTimeout(r, 200));
		assert.equal(widgetCalls.at(-1)!.content, undefined, "no reinstall after shutdown");
	} finally { await h.close(); }
});

// ── Team member mailbox: cross-communication, orchestrator powers, operator questions ──

/** A team harness with a fast-polled mailbox in a private root the test owns. */
/** Poll until `pred` holds (inbox wakes are asynchronous: stored first, listed by the scheduler). */
async function waitFor(pred: () => unknown, what: string, ms = 2000): Promise<void> {
	const deadline = Date.now() + ms;
	while (!pred()) {
		if (Date.now() > deadline) assert.fail(`timed out waiting for ${what}`);
		await new Promise((r) => setTimeout(r, 5));
	}
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** One member's inbox as [id, kind, from role, status] rows. */
const itemRows = (dir: string) => readMemberItems(dir).map((i) => [i.id, i.kind, i.from.role, i.status]);
const INBOX_FOOT = WAKE_FOOTER;

function teamHarness(extra: SubagentsOptions = {}) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-index-mailbox-"));
	const h = harness(eventBus(), { mailboxRoot: root, mailboxPollMs: 10, inboxDebounceMs: 30, inboxRetryMs: [30, 60], ...extra });
	/** Identity of any worker: pi members carry it in env, Claude members in their MCP server's env. */
	const memberOf = (id: string, claude: any[] = []) => {
		const w = [...h.workers, ...claude].find((w: any) => w.id === id);
		return decodeMemberContext(w?.env?.[MEMBER_ENV] ?? w?.mcpServers?.team?.env?.[MEMBER_ENV]);
	};
	/** Act as the member child: enqueue a request in its own directory and wait for the parent's answer. */
	const ask = async (id: string, request: Omit<MailboxRequest, "version" | "id" | "at">, claude: any[] = []) => {
		const me = memberOf(id, claude)!;
		const full: MailboxRequest = { version: 1, id: requestId(), at: Date.now(), ...request };
		writeRequest(me.dir, full);
		const response = await awaitResponse(me.dir, full.id, 3000, undefined, 5);
		assert.ok(response, `parent answered ${request.type} from ${id}`);
		return response!;
	};
	return { ...h, root, memberOf, ask, cleanup: async () => { await h.close(); fs.rmSync(root, { recursive: true, force: true }); } };
}

test("team members get a parent-issued identity, private mailbox and only the member extension; Claude members are pi workers with the same tools", async () => {
	const h = teamHarness();
	const created: any[] = [];
	h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(created));
	try {
		// No member the chat names is the lead: orchestrator is an unknown setting.
		await assert.rejects(
			h.call("team_create", { name: "Bad", objective: "o", members: [{ role: "lead", prompt: "t", orchestrator: true }] }),
			/^Error: members\[0\] \(lead\): unknown setting "orchestrator"\. A member takes role, prompt, ownedPaths, backend, model, effort, /,
		);
		assert.equal(h.workers.length + created.length, 0);
		const r = await h.call("team_create", {
			name: "Crew", objective: "Ship", members: [
				{ role: "lead", prompt: "lead the work", tools: ["read"] },
				{ role: "dev", prompt: "build", ownedPaths: ["src"] },
				{ role: "writer", prompt: "document", backend: "claude-code" },
			],
		});
		assert.match(r.content[0].text, /ag_02  lead  running/);
		assert.doesNotMatch(r.content[0].text, /\(orchestrator\)/);
		// Only Sova's coordinator (ag_01) carries the orchestrator field.
		assert.deepEqual(r.details.members.map((m: any) => [m.workerId, m.orchestrator]), [["ag_01", true], ["ag_02", undefined], ["ag_03", undefined], ["ag_04", undefined], ["ag_05", undefined]]);
		const lead = h.workers.find((w: any) => w.id === "ag_02");
		const dev = h.workers.find((w: any) => w.id === "ag_03");
		assert.deepEqual(lead.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, MEMBER_EXTENSION], "the marker, then member.ts, never the manager");
		assert.deepEqual(lead.tools, ["read"], "the built-in allowlist is unchanged; the runner restricts by exclusion when extensions are present");
		const me = h.memberOf("ag_02")!;
		assert.deepEqual({ ...me, dir: undefined }, { version: 1, teamId: "team_01", teamName: "Crew", workerId: "ag_02", role: "lead", orchestrator: false, coordinated: true, dir: undefined });
		assert.equal(me.dir, path.join(h.root, "team_01", "ag_02"));
		assert.ok(fs.statSync(memberPaths(me.dir).requests).isDirectory() && fs.statSync(memberPaths(me.dir).responses).isDirectory());
		assert.equal(h.memberOf("ag_01")!.orchestrator, true, "Sova's coordinator");
		// A Claude member is a pi worker on the Claude Code provider: the member extension, the identity in its env.
		assert.equal(created.length, 0, "no native Claude process");
		const claude = h.workers.find((w: any) => w.id === "ag_04");
		assert.equal(claude.model, "claude-code-cli/claude-sonnet-5-6");
		assert.deepEqual(claude.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, MEMBER_EXTENSION, CLAUDE_CODE_EXTENSION]);
		assert.equal(claude.mcpServers, undefined);
		const writer = h.memberOf("ag_04")!;
		assert.deepEqual({ ...writer, dir: undefined }, { version: 1, teamId: "team_01", teamName: "Crew", workerId: "ag_04", role: "writer", orchestrator: false, coordinated: true, dir: undefined });
		assert.equal(writer.dir, path.join(h.root, "team_01", "ag_04"));
		assert.ok(fs.statSync(memberPaths(writer.dir).requests).isDirectory(), "a Claude member has a mailbox too");
		assert.match(claude.task, /Team tools: team_msg/);
		assert.doesNotMatch(claude.task, /mcp__team__|no tool to reply/);
		assert.match(dev.task, /Team tools: team_msg/);
		assert.equal(dev.mcpServers, undefined, "pi members load member.ts instead");
		// Persisted: only the coordinator has the field; team_list marks duties, never an orchestrator.
		const entry = h.appended.find((e) => e.customType === "subagents-team-v1");
		assert.deepEqual(entry.data.members.map((m: any) => m.orchestrator), [true, undefined, undefined, undefined, undefined]);
		const list = (await h.call("team_list")).content[0].text;
		assert.match(list, /ag_01 coordinator \(coordinator\) \[pi\]/);
		assert.match(list, /ag_02 lead \[pi\]/);
		assert.doesNotMatch(list, /orchestrator/);
		// The user-facing extensions option still refuses the member file, and ad hoc workers never get an identity.
		await assert.rejects(h.call("agent_spawn", { prompt: "x", extensions: [MEMBER_EXTENSION] }), /do not nest/);
		await h.call("agent_spawn", { prompt: "plain", wake: false });
		assert.deepEqual(Object.keys(h.workers.at(-1).env), [SHARED_DIR_ENV], "an ad hoc worker's env is only the chat's shared folder");
		assert.deepEqual(h.workers.at(-1).extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION]);
		// team_add refuses orchestrator the same way, and a newcomer's header marks no lead.
		await assert.rejects(
			h.call("team_add", { team: "Crew", members: [{ role: "boss", prompt: "t", orchestrator: true }] }),
			/^Error: members\[0\] \(boss\): unknown setting "orchestrator"/,
		);
		await h.call("team_add", { team: "Crew", members: [{ role: "qa", prompt: "test" }] });
		assert.equal(h.memberOf("ag_07")!.role, "qa");
		assert.match(h.workers.find((w: any) => w.id === "ag_07").task, /- lead: none declared/);
		assert.doesNotMatch(h.workers.find((w: any) => w.id === "ag_07").task, /\(orchestrator\)/);
	} finally { await h.cleanup(); }
});

test("member messages are queued as inbox items: answered at once, listed when a turn ends, with provenance and action records", async () => {
	const h = teamHarness();
	const created: any[] = [];
	h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(created));
	try {
		await h.call("team_create", {
			name: "Crew", objective: "Ship", members: [
				{ role: "lead", prompt: "lead the work" },
				{ role: "dev", prompt: "build" },
				{ role: "writer", prompt: "document", backend: "claude-code" },
			],
		});
		const dev = h.workers.find((w: any) => w.id === "ag_03");
		const lead = h.workers.find((w: any) => w.id === "ag_02");
		const writerWorker = h.workers.find((w: any) => w.id === "ag_04");
		const leadDir = h.memberOf("ag_02")!.dir;
		// dev → lead by role (normalized): stored and answered at once; lead is busy, so nothing interrupts it.
		const one = await h.ask("ag_03", { type: "message", to: " LEAD ", message: "API is ready" });
		assert.equal(one.ok, true);
		assert.equal(one.text, "Queued for lead (ag_02): item i_1");
		assert.deepEqual(itemRows(leadDir), [["i_1", "message", "dev", "new"]]);
		await pause(60);
		assert.equal(lead.steerCount, 0, "a busy member is never interrupted for a normal item");
		// Its turn ends: one list, sent as a plain steer (a prompt to the now idle member).
		lead.settle();
		await waitFor(() => lead.steerCount === 1 && at(readMemberItems(leadDir), 0).listedAt, "the list at the end of lead's turn");
		assert.equal(lead.lastSteer.mode, undefined);
		assert.equal(lead.lastSteer.message, ["[Team inbox: 1 new — team_inbox open <ids> to read, done <ids> to mark addressed]", "- i_1 message from dev — API is ready", INBOX_FOOT].join("\n"));
		assert.deepEqual(itemRows(leadDir), [["i_1", "message", "dev", "read"]], "shown in full counts as read");
		assert.ok(at(readMemberItems(leadDir), 0).listedAt, "listed");
		assert.deepEqual(readInbox(leadDir), [], "no legacy copy for a member on inbox-aware code");
		// lead → the Claude member (a pi worker) by ID while it is idle: items gathered for the debounce, then one list.
		writerWorker.settle();
		const writerDir = h.memberOf("ag_04")!.dir;
		assert.equal((await h.ask("ag_02", { type: "message", to: "ag_04", message: "Document the API" })).text, "Queued for writer (ag_04): item i_4");
		assert.equal((await h.ask("ag_02", { type: "message", to: "writer", subject: "Docs", message: "Second\nline" })).text, "Queued for writer (ag_04): item i_5");
		await waitFor(() => writerWorker.steerCount === 1, "one list for both items");
		assert.equal(writerWorker.lastSteer.message, [
			"[Team inbox: 2 new — team_inbox open <ids> to read, done <ids> to mark addressed]",
			"- i_4 message from lead — Document the API",
			"- i_5 message from lead — Docs",
			"[Open your inbox first: team_inbox open i_4 i_5 — other tools are refused until you open one]",
			INBOX_FOOT,
		].join("\n"), "two items: subjects only (a member must open an item to see it); the wake starts its turn, so it is gated");
		assert.deepEqual(itemRows(writerDir).map((r) => r[3]), ["new", "new"], "listed is not opened");

		await pause(60);
		assert.equal(writerWorker.steerCount, 1, "one wake for the gathered items");
		// The Claude member answers through the same mailbox: sender identity comes from its directory.
		const back = await h.ask("ag_04", { type: "message", to: "lead", message: "Done", urgent: true });
		assert.equal(back.text, "Queued for lead (ag_02): item i_6");
		// lead is busy (the first list started a turn): an urgent item reaches it at its next step.
		await waitFor(() => lead.steerCount === 2, "the urgent item at lead's next step");
		assert.equal(lead.lastSteer.mode, undefined, "a mid-turn steer");
		assert.match(lead.lastSteer.message, /^\[Team inbox: 1 new \(1 urgent\) — .*\]\n! i_6 message from writer — Done\n/);
		// Broadcast: one copy per live member, never the sender; a stopped member is named, not a failure.
		writerWorker.status = "killed";
		const all = await h.ask("ag_03", { type: "message", to: "all", message: "sync" });
		assert.equal(all.ok, true);
		assert.equal(all.text, "Queued for coordinator (ag_01): item i_7\nQueued for lead (ag_02): item i_8\nQueued for monitor (ag_05): item i_9\nskipped (stopped): writer (ag_04)", "Sova's coordinator and monitor are live members too");
		assert.deepEqual((all.details as any).skipped, ["ag_04"]);
		assert.equal(dev.steerCount, 0, "a broadcast never loops back to the sender");
		// A direct message to a stopped member with no successor is refused, naming how it comes back.
		const stopped = await h.ask("ag_03", { type: "message", to: "writer", message: "hello?" });
		assert.equal(stopped.ok, false);
		assert.match(stopped.text, /writer \(ag_04\) has stopped \(killed\) and has no live successor\. agent_resume \{ id: "ag_04" \} in the main chat brings it back/);
		// Scope errors are answered, never stored.
		for (const [to, pattern] of [["dev", /cannot address yourself/], ["ag_03", /cannot address yourself/], ["ghost", /No member with role ghost in team_01\. Known roles: coordinator, lead, writer, monitor\./], ["ag_43", /not a member of team_01/]] as const) {
			const bad = await h.ask("ag_03", { type: "message", to, message: "x" });
			assert.equal(bad.ok, false);
			assert.match(bad.text, pattern);
		}
		assert.equal((await h.ask("ag_03", { type: "message", to: "lead", message: "  " })).ok, false);
		assert.equal((await h.ask("ag_03", { type: "message", to: "lead", message: "x", replyTo: "i_99" })).ok, false, "replyTo must name an existing item");
		assert.equal(readMemberItems(leadDir).length, 3, "nothing refused was stored");
		// Records: recipient-keyed actions with source member and kind message, queued with their item.
		const listed = await h.call("team_list");
		const actions = listed.details.teams[0].actions;
		assert.deepEqual(actions.map((a: any) => [a.source, a.kind, a.workerId, a.state]), [
			["member", "message", "ag_02", "accepted-or-queued"],
			["member", "report", "ag_01", "accepted-or-queued"],
			["member", "report", "ag_01", "accepted-or-queued"],
			["member", "message", "ag_04", "accepted-or-queued"],
			["member", "message", "ag_04", "accepted-or-queued"],
			["member", "message", "ag_02", "accepted-or-queued"],
			["member", "message", "ag_01", "accepted-or-queued"],
			["member", "message", "ag_02", "accepted-or-queued"],
			["member", "message", "ag_05", "accepted-or-queued"],
			["member", "message", "ag_04", "failed"],
		], "lead's and the writer's turn ends are reports to Sova's coordinator");
		assert.match(listed.content[0].text, /#1 member message → ag_02 \(lead\): accepted-or-queued — queued as i_1/);
		// A finished sender and a forged directory are refused; malformed files are dropped silently.
		dev.status = "done";
		const dead = await h.ask("ag_03", { type: "message", to: "lead", message: "late" });
		assert.equal(dead.ok, false);
		assert.match(dead.text, /not a live member/);
		const forged = path.join(h.root, "team_01", "ag_78");
		fs.mkdirSync(memberPaths(forged).requests, { recursive: true });
		fs.mkdirSync(memberPaths(forged).responses, { recursive: true });
		const forgedId = requestId();
		writeRequest(forged, { version: 1, id: forgedId, at: Date.now(), type: "message", to: "lead", message: "spoof" });
		const answer = await awaitResponse(forged, forgedId, 3000, undefined, 5);
		assert.equal(answer?.ok, false);
		assert.match(answer!.text, /not a live member/);
		fs.writeFileSync(path.join(memberPaths(leadDir).requests, "zz.json"), "{broken");
		await pause(60);
		assert.deepEqual(fs.readdirSync(memberPaths(leadDir).requests), []);
		assert.equal(readMemberItems(leadDir).length, 3, "nothing forged or malformed was stored");
	} finally { await h.cleanup(); }
});

test("a member whose turn ends with items waiting: its completion reports that turn's answer, then the list wakes it (never a 'still working' copy)", async () => {
	const h = teamHarness();
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "alpha", prompt: "ask" }, { role: "beta", prompt: "talk" }] });
		const alpha = h.workers.find((w: any) => w.id === "ag_02");
		// beta writes to the busy alpha: the item waits for alpha's turn end.
		assert.equal((await h.ask("ag_03", { type: "message", to: "alpha", message: "HELLO from beta" })).ok, true);
		alpha.transcript.push({ kind: "tool", toolName: "team_ask", text: '{"question":"ASK-MARK"}' });
		h.messages.length = 0;
		alpha.output = "ALPHA-FINAL";
		alpha.settle();
		await waitFor(() => alpha.steerCount === 1, "the list at the end of alpha's turn");
		// Its completion is a report to Sova's coordinator (ag_01), never a message to the main chat.
		const reports = () => readMemberItems(h.memberOf("ag_01")!.dir).filter((i) => i.kind === "report").map((i) => i.body);
		await waitFor(() => reports().length === 1, "alpha's report to the coordinator");
		assert.match(at(reports(), 0), /^\[Team report from alpha \(ag_02\), team_01: finished — routed to you as coordinator\]\n### ag_02 \(alpha\) — waiting\n[\s\S]*ALPHA-FINAL\n\[Left open: i_1 message from beta \(unopened\)\]$/, "the settle as it was: waiting, with its final answer");
		assert.doesNotMatch(at(reports(), 0), /Still working|ASK-MARK/, "never the next run's activity");
		assert.equal(h.messages.filter(([m]: any[]) => m.customType === "subagent-complete").length, 0);
	} finally { await h.cleanup(); }
});

test("the coordinator's powers are sibling-scoped: roster and steer for Sova's coordinator only, never spawn or kill", async () => {
	const h = teamHarness();
	try {
		await h.call("team_create", {
			name: "Crew", objective: "Ship", members: [
				{ role: "dev", prompt: "build", ownedPaths: ["src"] },
			],
		});
		await h.call("team_create", { name: "Other", objective: "Elsewhere", members: [{ role: "solo", prompt: "alone" }] });
		// Crew: coordinator ag_01, dev ag_02, monitor ag_03; Other: coordinator ag_04, solo ag_05, monitor ag_06.
		const dev = h.workers.find((w: any) => w.id === "ag_02");
		const solo = h.workers.find((w: any) => w.id === "ag_05");
		// Members the chat names are refused before any lookup.
		const refusedSteer = await h.ask("ag_02", { type: "steer", to: "coordinator", message: "do it" });
		assert.equal(refusedSteer.ok, false);
		assert.match(refusedSteer.text, /^Only the team's coordinator can steer teammates; use team_msg, or team_ask to involve the coordinator\.$/);
		assert.match((await h.ask("ag_02", { type: "roster" })).text, /^team_roster is available to the team's coordinator and monitor only\.$/);
		// Sova's coordinator steers a sibling with the requested mode; the record names the orchestrator source.
		const steered = await h.ask("ag_01", { type: "steer", to: "dev", message: "Run the tests first.", mode: "followUp" });
		assert.equal(steered.ok, true);
		assert.match(steered.text, /Accepted or queued for dev \(ag_02\); this is not execution/);
		assert.deepEqual([dev.lastSteer.mode, dev.lastSteer.message], ["followUp", "[Instruction from coordinator coordinator (ag_01), team_01]\nRun the tests first."]);
		await waitFor(() => readMemberItems(h.memberOf("ag_02")!.dir).length === 1, "the instruction's history copy");
		assert.deepEqual(readMemberItems(h.memberOf("ag_02")!.dir).map((i) => [i.kind, i.from.role, i.status, i.body]), [["instruction", "coordinator", "read", "Run the tests first."]], "an instruction copy: history, never open");
		const plain = await h.ask("ag_01", { type: "steer", to: "ag_02", message: "Now fix lint." });
		assert.equal(plain.ok, true);
		assert.equal(dev.lastSteer.mode, undefined);
		// Never itself, never "all", never another team.
		for (const [to, pattern] of [["coordinator", /cannot address yourself/], ["all", /one sibling at a time/], ["solo", /No member with role solo/], ["ag_05", /not a member of team_01/]] as const) {
			const bad = await h.ask("ag_01", { type: "steer", to, message: "x" });
			assert.equal(bad.ok, false, to);
			assert.match(bad.text, pattern);
		}
		assert.equal(solo.steerCount, 0, "another team's worker is unreachable");
		// Roster: own team only, tool availability per backend, honest action states.
		const roster = await h.ask("ag_01", { type: "roster" });
		assert.equal(roster.ok, true);
		assert.match(roster.text, /^team_01 — Crew · 3 working\nObjective: Ship\n/);
		assert.match(roster.text, /\n  ag_01 coordinator \(coordinator\) \[pi, has team tools\] working \(running\) · context — · owns: none declared\n  ag_02 dev \[pi, has team tools\] working \(running\) · context — · owns: src\n  ag_03 monitor \(monitor\) \[pi, has team tools\] working \(running\)/);
		assert.match(roster.text, /Recent actions:\n    #1 orchestrator followUp → ag_02 \(dev\): accepted-or-queued/);
		assert.doesNotMatch(roster.text, /Other|solo|ag_05/);
		assert.match(roster.text, /accepted-or-queued never means executed/);
		// A stopping sibling cannot be steered; the failure is reported, not hidden.
		dev.status = "killed";
		const gone = await h.ask("ag_01", { type: "steer", to: "dev", message: "x" });
		assert.equal(gone.ok, false);
		assert.match(gone.text, /^Cannot steer: dev \(ag_02\) has stopped \(killed\) and has no live successor\. agent_resume/);
		const actions = (await h.call("team_list", { team: "Crew" })).details.teams[0].actions;
		assert.deepEqual(actions.map((a: any) => [a.source, a.kind, a.state]), [["orchestrator", "followUp", "accepted-or-queued"], ["orchestrator", "steer", "accepted-or-queued"], ["orchestrator", "steer", "failed"]]);
	} finally { await h.cleanup(); }
});

test("team_ask surfaces a team-question message that starts an idle parent turn and points at agent_steer: the coordinator's, and a member's once no coordinator is live", async () => {
	const h = teamHarness();
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build", wake: false }] });
		const [coordinator, dev] = h.workers;
		const before = h.messages.length;
		// Sova's coordinator (ag_01) is the member whose questions reach the main chat.
		const asked = await h.ask("ag_01", { type: "question", message: "Postgres or SQLite?" });
		assert.equal(asked.ok, true);
		assert.match(asked.text, /surfaced to the operator: the main chat reads it after its current step, or at once if it is idle.*continue with independent work or end your turn/);
		assert.equal(h.messages.length, before + 1);
		const [message, delivery] = h.messages.at(-1);
		assert.deepEqual(delivery, { deliverAs: "steer", triggerTurn: true }, "questions are steered in, and always wake an idle parent");
		assert.equal(message.customType, "team-question");
		assert.equal(message.display, true);
		assert.equal(message.content, [
			"[Team question from coordinator (ag_01), team_01 — Crew]",
			"Postgres or SQLite?",
			"",
			"Answer with agent_steer { id: \"ag_01\", message: \"<answer>\" }; the member continues (or resumes, if idle) from your message. If only the user can decide, ask them and relay their answer the same way.",
		].join("\n"));
		assert.deepEqual(h.notices.at(-1), ["Team question from coordinator (ag_01).", "info"]);
		const actions = (await h.call("team_list")).details.teams[0].actions;
		assert.deepEqual(actions.map((a: any) => [a.source, a.kind, a.workerId, a.state, a.preview]), [["member", "question", "ag_01", "accepted-or-queued", "Postgres or SQLite?"]]);
		// The relay is the ordinary steer path.
		await h.call("agent_steer", { id: "ag_01", message: "SQLite." });
		assert.equal(coordinator.lastSteer.message, "SQLite.");
		assert.equal((await h.ask("ag_01", { type: "question", message: " " })).ok, false);
		// While the coordinator is live, a member's question is the coordinator's, never the main chat's.
		const routed = await h.ask("ag_02", { type: "question", message: "Which port?" });
		assert.match(routed.text, /^Question queued for your coordinator coordinator \(ag_01\): item i_1\./);
		assert.equal(h.messages.length, before + 1);
		// The coordinator ends with no successor: the member's next question reaches the main chat the same way.
		coordinator.exit();
		const orphan = await h.ask("ag_02", { type: "question", message: "Anyone there?" });
		assert.equal(orphan.ok, true);
		assert.equal(h.messages.length, before + 2);
		const [fallback, fallbackDelivery] = h.messages.at(-1);
		assert.deepEqual(fallbackDelivery, { deliverAs: "steer", triggerTurn: true });
		assert.equal(fallback.customType, "team-question");
		assert.match(fallback.content, /^\[Team question from dev \(ag_02\), team_01 — Crew\]\nAnyone there\?\n\nAnswer with agent_steer \{ id: "ag_02"/);
		await h.call("agent_steer", { id: "ag_02", message: "Yes." });
		assert.equal(dev.lastSteer.message, "Yes.");
		// Without an interactive parent the member is told to report instead.
		h.ctx.mode = "print";
		const offline = await h.ask("ag_02", { type: "question", message: "anyone?" });
		assert.equal(offline.ok, false);
		assert.match(offline.text, /cannot be reached from this parent session mode/);
		assert.equal(h.messages.length, before + 2);
	} finally { await h.cleanup(); }
});

test("the mailbox root is created only for teams, beside the session's handover notes, and kept at shutdown", async () => {
	const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-agent-"));
	let root: string | undefined;
	try {
		const h = harness(eventBus(), { mailboxPollMs: 10, agentDir });
		try {
			await h.call("agent_spawn", { prompt: "plain", wake: false });
			assert.ok(!fs.existsSync(path.join(agentDir, "sova", "teams")), "no team, no mailbox");
			await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
			const me = decodeMemberContext(h.workers[1].env[MEMBER_ENV])!;
			root = path.dirname(path.dirname(me.dir));
			assert.equal(path.basename(root), "mailbox");
			assert.equal(path.dirname(path.dirname(root)), path.join(agentDir, "sova", "teams"));
			assert.ok(fs.existsSync(me.dir));
		} finally { await h.close(); }
		assert.ok(root && fs.existsSync(root), "kept for the next manager");
	} finally { fs.rmSync(agentDir, { recursive: true, force: true }); }
	// An injected root belongs to the caller and survives.
	const injected = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-injected-"));
	try {
		const h2 = harness(eventBus(), { mailboxRoot: injected, mailboxPollMs: 10 });
		await h2.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		await h2.close();
		assert.ok(fs.existsSync(injected));
	} finally { fs.rmSync(injected, { recursive: true, force: true }); }
});

// ── Remote sessions: every worker runs on the target ──────────────────────

/** A remote session, as the remote extension announces it (or as the placeholder cwd implies it). */
function remoteHarness(agentDir: string, announce: boolean) {
	const h = teamHarness();
	if (announce) h.bus.emit(REMOTE_SESSION_EVENT, { version: 1, target: "box", farCwd: "/srv/app", label: "The box" });
	// The session's local cwd is the placeholder for /srv/app on target "box".
	h.ctx.cwd = placeholderDir(agentDir, "box", "/srv/app");
	fs.mkdirSync(h.ctx.cwd, { recursive: true });
	return h;
}

test("a remote session's workers run on the target: pi and claude-code workers load the remote extension with --target", async () => {
	const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-remote-agent-"));
	const prev = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = agentDir;
	const h = remoteHarness(agentDir, true);
	const created: any[] = [];
	h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(created));
	h.bus.emit(BACKEND_REGISTER_EVENT, { ...fakeBackend(created), id: "other" });
	try {
		const spawned = await h.call("agent_spawn", { prompt: "pi task", tools: ["read", "bash"] });
		assert.match(spawned.content[0].text, /^Remote session: workers run on target box in \/srv\/app\.$/m, "the parent can see it runs the remote wiring");
		assert.match((await h.call("agent_list")).content[0].text, /Remote session: workers run on target box in \/srv\/app\./);
		const piWorker = h.workers[0];
		assert.deepEqual(piWorker.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, REMOTE_EXTENSION], "the marker and the remote extension, nothing else");
		assert.deepEqual(piWorker.flags, { target: "box" });
		assert.equal(piWorker.cwd, h.ctx.cwd, "the session's placeholder is the local cwd");
		assert.deepEqual(piWorker.tools, ["read", "bash"], "the allowlist is unchanged; the runner restricts by exclusion when extensions are present");
		assert.equal(piWorker.mcpServers, undefined);

		await h.call("agent_spawn", { prompt: "claude task", backend: "claude-code", tools: ["Read"], systemPrompt: "be terse", cwd: "sub/dir" });
		const claude = h.workers[1];
		assert.equal(created.length, 0, "no native Claude process");
		assert.equal(claude.model, "claude-code-cli/claude-sonnet-5-6");
		assert.deepEqual(claude.tools, ["read"], "Claude's names map to Sova's, which run on the target");
		assert.deepEqual(claude.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, REMOTE_EXTENSION, CLAUDE_CODE_EXTENSION]);
		assert.deepEqual(claude.flags, { target: "box", [CLAUDE_CODE_PROVIDER_FLAG]: true });
		assert.equal(claude.cwd, placeholderDir(agentDir, "box", "/srv/app/sub/dir"), "its local cwd is the placeholder of that far directory");
		assert.equal(claude.systemPrompt, "be terse");
		assert.equal(claude.mcpServers, undefined);

		// A team member of a remote session gets both extensions, on either backend; Sova's coordinator and monitor too.
		await h.call("team_create", { name: "Crew", objective: "o", members: [{ role: "lead", prompt: "t" }, { role: "writer", prompt: "w", backend: "claude-code" }] });
		for (const id of ["ag_03", "ag_04", "ag_06"]) {
			const member = h.workers.find((w: any) => w.id === id);
			assert.deepEqual(member.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, REMOTE_EXTENSION, MEMBER_EXTENSION], id);
			assert.deepEqual(member.flags, { target: "box" }, id);
		}
		const writer = h.workers.find((w: any) => w.id === "ag_05");
		assert.deepEqual(writer.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, REMOTE_EXTENSION, MEMBER_EXTENSION, CLAUDE_CODE_EXTENSION]);
		assert.ok(decodeMemberContext(writer.env[MEMBER_ENV]));

		// A cwd the parent cannot resolve, and a backend without remote tooling, are refused before any worker starts.
		await assert.rejects(h.call("agent_spawn", { prompt: "t", cwd: "~/x" }), /absolute path on the target/);
		await assert.rejects(h.call("agent_spawn", { prompt: "t", backend: "other" }), /cannot run workers of a remote session/);
		assert.equal(h.workers.length + created.length, 6);
		assert.equal(created.length, 0);
	} finally {
		await h.close();
		if (prev === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = prev;
		fs.rmSync(agentDir, { recursive: true, force: true });
	}
});

test("the placeholder cwd alone identifies a remote session when the remote extension has not announced it; a target that failed to load refuses workers", async () => {
	const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-remote-agent-"));
	const prev = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = agentDir;
	const h = remoteHarness(agentDir, false);
	try {
		await h.call("agent_spawn", { prompt: "pi task" });
		assert.deepEqual(h.workers[0].extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, REMOTE_EXTENSION]);
		assert.deepEqual(h.workers[0].flags, { target: "box" });
		// The announcement wins over the placeholder, and carries what the placeholder cannot say.
		h.bus.emit(REMOTE_SESSION_EVENT, { version: 1, target: "box", farCwd: "/srv/app", channelOff: true });
		await h.call("agent_spawn", { prompt: "pi task 2" });
		assert.deepEqual(h.workers[1].flags, { target: "box", "no-channel": true });
		// Announced before the preflight resolved the far cwd (a CLI `pi --target` from a plain dir): refused, never local.
		h.bus.emit(REMOTE_SESSION_EVENT, { version: 1, target: "box" });
		await assert.rejects(h.call("agent_spawn", { prompt: "t" }), /far working directory is not known yet/);
		assert.match((await h.call("agent_list")).content[0].text, /far working directory not resolved yet/);
		h.bus.emit(REMOTE_SESSION_EVENT, { version: 1, target: "box", error: 'no target named "box"' });
		await assert.rejects(h.call("agent_spawn", { prompt: "t" }), /could not be loaded \(no target named "box"\)/);
		assert.equal(h.workers.length, 2);
	} finally {
		await h.close();
		if (prev === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = prev;
		fs.rmSync(agentDir, { recursive: true, force: true });
	}
});

test("a local session's workers are untouched by the remote wiring", async () => {
	const h = harness();
	const created: any[] = [];
	h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(created));
	try {
		const spawned = await h.call("agent_spawn", { prompt: "pi task" });
		assert.doesNotMatch(spawned.content[0].text, /Remote session/);
		assert.doesNotMatch((await h.call("agent_list")).content[0].text, /Remote session/);
		assert.equal(h.workers[0].flags, undefined);
		assert.deepEqual(h.workers[0].extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION]);
		await h.call("agent_spawn", { prompt: "claude task", backend: "native-cli" });
		assert.equal(created[0].mcpServers, undefined);
		assert.deepEqual(Object.keys(created[0].env), [SHARED_DIR_ENV], "only the chat's shared folder");
		assert.equal(created[0].tools, undefined, "the backend's default tool list applies");
	} finally { await h.close(); }
});

test("worker session marker: every pi worker loads worker-mark.ts first; another backend's workers never do", async () => {
	assert.equal(path.basename(MARKER_EXTENSION), "worker-mark.ts");
	assert.ok(fs.existsSync(MARKER_EXTENSION));
	assert.equal(path.dirname(MARKER_EXTENSION), path.dirname(MEMBER_EXTENSION), "a sibling of member.ts, under this extension's own directory");
	assert.ok(fs.existsSync(PROVIDER_LIMITS_EXTENSION), "the request limits load right after the marker");
	assert.equal(path.basename(path.dirname(PROVIDER_LIMITS_EXTENSION)), "provider-limits");
	assert.ok(fs.existsSync(MODEL_LEVELS_EXTENSION), "the model levels load right after the limits (a worker chat counts its own model calls)");
	assert.equal(path.basename(path.dirname(MODEL_LEVELS_EXTENSION)), "model-levels");
	const h = harness();
	h.ctx.cwd = PI_CONFIG_DIR;
	const created: any[] = [];
	h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(created));
	try {
		const plain = await h.call("agent_spawn", { prompt: "plain", tools: ["read"] });
		assert.equal(h.workers[0].extensions[0], MARKER_EXTENSION, "a plain worker");
		assert.doesNotMatch(plain.content[0].text, /extensions=/, "the spawn summary does not list the marker");
		const btw = path.resolve(fileURLToPath(new URL("../btw", import.meta.url)));
		const given = await h.call("agent_spawn", { prompt: "given", extensions: ["extensions/btw"] });
		assert.deepEqual(h.workers[1].extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, btw], "a worker with its own extensions");
		assert.ok(given.content[0].text.split("\n").some((line: string) => line.includes(`  extensions=${btw}`) && !line.includes("worker-mark")), "only the user's extensions are listed");
		await h.call("team_create", { name: "Crew", objective: "o", members: [{ role: "lead", prompt: "t" }, { role: "writer", prompt: "w", backend: "native-cli" }] });
		for (const role of ["coordinator", "lead", "monitor"])
			assert.deepEqual(h.workers.find((w: any) => w.name === role).extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, MEMBER_EXTENSION], `a team member: ${role}`);
		await h.call("agent_spawn", { prompt: "claude", backend: "native-cli" });
		assert.equal(created.length, 2);
		for (const other of created) assert.equal(other.extensions.length, 0, "another backend's workers are untouched");
		// The marker is spawn plumbing, never a user-facing source.
		await assert.rejects(h.call("agent_spawn", { prompt: "x", extensions: [MARKER_EXTENSION] }), /do not nest/);
	} finally {
		await h.close();
	}
});

test("worker session marker: one subagents-worker-session entry at session_start, inert everywhere else", async () => {
	const { default: workerMark, WORKER_SESSION_ENTRY, workerSessionMarker } = await import(MARKER_EXTENSION);
	// The literal is a contract with Sova's reader (server/worker-sessions.ts); a rename must fail here.
	assert.equal(WORKER_SESSION_ENTRY, "subagents-worker-session");
	const stub = (opts: { append?: unknown; file?: string | undefined; entries?: unknown[]; on?: unknown } = {}) => {
		const appended: { customType: string; data: unknown }[] = [];
		const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
		const pi: any = {
			on: opts.on ?? ((name: string, fn: any) => handlers.set(name, fn)),
			appendEntry: "append" in opts ? opts.append : (customType: string, data: unknown) => appended.push({ customType, data }),
		};
		const ctx = { sessionManager: { getSessionFile: () => ("file" in opts ? opts.file : "/tmp/worker.jsonl"), getEntries: () => opts.entries ?? [] } };
		return { pi, appended, handlers, start: () => handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, ctx) };
	};
	const prev = process.env[MEMBER_ENV];
	delete process.env[MEMBER_ENV];
	try {
		// Load registers only the handler: nothing is appended while pi refuses actions.
		const plain = stub();
		assert.doesNotThrow(() => workerMark(plain.pi));
		assert.deepEqual([...plain.handlers.keys()], ["session_start"]);
		assert.equal(plain.appended.length, 0);
		plain.start();
		assert.deepEqual(plain.appended, [{ customType: "subagents-worker-session", data: { v: 1 } }]);

		// A team member carries its identity from the existing member env.
		process.env[MEMBER_ENV] = JSON.stringify({ version: 1, teamId: "team_01", teamName: "Crew", workerId: "ag_02", role: "dev", orchestrator: false, dir: path.join(os.tmpdir(), "m") });
		const member = stub();
		workerMark(member.pi);
		member.start();
		assert.deepEqual(member.appended, [{ customType: "subagents-worker-session", data: { v: 1, workerId: "ag_02", teamId: "team_01", role: "dev" } }]);
		process.env[MEMBER_ENV] = "not json";
		assert.deepEqual(workerSessionMarker(), { v: 1 }, "an invalid identity degrades to presence-only");

		// Already marked (a resumed worker session): no second entry.
		const resumed = stub({ entries: [{ type: "custom", customType: "subagents-worker-session", data: { v: 1 } }] });
		workerMark(resumed.pi);
		resumed.start();
		assert.equal(resumed.appended.length, 0);

		// No session file, no append API, a throwing append, a throwing event API: nothing happens, nothing throws.
		const ephemeral = stub({ file: undefined });
		workerMark(ephemeral.pi);
		ephemeral.start();
		assert.equal(ephemeral.appended.length, 0);
		const missing = stub({ append: undefined });
		workerMark(missing.pi);
		assert.doesNotThrow(() => missing.start());
		const throwing = stub({ append: () => { throw new Error("Extension runtime not initialized"); } });
		workerMark(throwing.pi);
		assert.doesNotThrow(() => throwing.start());
		assert.doesNotThrow(() => workerMark(stub({ on: () => { throw new Error("no events"); } }).pi));
		assert.doesNotThrow(() => workerMark({} as any));
	} finally {
		if (prev === undefined) delete process.env[MEMBER_ENV]; else process.env[MEMBER_ENV] = prev;
	}
});

test("worker marker: the requested built-ins the default set lacks are activated at session_start, nothing else", async () => {
	const { default: workerMark, WORKER_TOOLS_ENV, requestedTools } = await import(MARKER_EXTENSION);
	const run = (env: string | undefined, all: string[], active: string[]) => {
		const prev = process.env[WORKER_TOOLS_ENV];
		if (env === undefined) delete process.env[WORKER_TOOLS_ENV]; else process.env[WORKER_TOOLS_ENV] = env;
		try {
			let set: string[] | null = null;
			const handlers = new Map<string, (e: unknown, ctx: unknown) => unknown>();
			const pi: any = {
				on: (name: string, fn: any) => handlers.set(name, fn),
				appendEntry: () => {},
				getActiveTools: () => active,
				getAllTools: () => all.map((name) => ({ name })),
				setActiveTools: (names: string[]) => { set = names; },
			};
			workerMark(pi);
			handlers.get("session_start")?.({}, { sessionManager: { getSessionFile: () => undefined, getEntries: () => [] } });
			return set;
		} finally {
			if (prev === undefined) delete process.env[WORKER_TOOLS_ENV]; else process.env[WORKER_TOOLS_ENV] = prev;
		}
	};
	// --exclude-tools bash,powershell,edit,write left read active and grep/find/ls registered but off.
	assert.deepEqual(run("read,grep,find,ls", ["read", "grep", "find", "ls", "x_ext"], ["read", "x_ext"]), ["read", "x_ext", "grep", "find", "ls"]);
	// An excluded tool is not registered, so the variable cannot turn it on.
	assert.deepEqual(run("read,bash", ["read"], ["read"]), null);
	assert.equal(run(undefined, ["read", "grep"], ["read"]), null, "no request: pi's defaults stand");
	assert.deepEqual(requestedTools({ [WORKER_TOOLS_ENV]: " read, ,grep " }), ["read", "grep"]);
});

test("a pi worker on a claude-code-cli model gets the claude-code extension and its provider switch; other models get neither", async () => {
	const h = harness();
	h.ctx.modelRegistry.find = (p: string, m: string) => (p === "claude-code-cli" && m === "claude-opus-5-5") || (p === "ollama-cloud" && m === "kimi-k3") ? { provider: p, id: m } : undefined;
	try {
		await h.call("agent_spawn", { prompt: "1M task", model: "claude-code-cli/claude-opus-5-5", effort: "low" });
		const scoped = h.workers[0];
		assert.equal(scoped.model, "claude-code-cli/claude-opus-5-5", "the ref reaches the runner unchanged; the runner sets it over RPC");
		assert.deepEqual(scoped.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, CLAUDE_CODE_EXTENSION], "the marker, then the claude-code extension");
		assert.deepEqual(scoped.flags, { "claude-code-provider": true });
		assert.equal(CLAUDE_CODE_EXTENSION, path.join(fs.realpathSync(path.resolve(fileURLToPath(new URL("../claude-code", import.meta.url)))), "index.ts"), "the sibling directory, by real path");
		assert.equal(CLAUDE_CODE_PROVIDER_FLAG, CLAUDE_PROVIDER_FLAG, "the switch the provider extension registers");
		await h.call("agent_spawn", { prompt: "plain task", model: "ollama-cloud/kimi-k3" });
		const plain = h.workers[1];
		assert.equal(plain.model, "ollama-cloud/kimi-k3");
		assert.deepEqual(plain.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION]);
		assert.equal(plain.flags, undefined);
	} finally { await h.close(); }
});

// The sandbox extension's directory, as its state event names it (a real path).
const SANDBOX_DIR = fs.realpathSync(path.resolve(fileURLToPath(new URL("../sandbox", import.meta.url))));
const SANDBOX_OFF: SandboxStateEvent = { version: 1, on: false, extensionPath: SANDBOX_DIR, enforcement: "none" };
const WORKER_FLAGS = { sandbox: "on", "sandbox-parent": '{"version":1}' };
/** The one call, faked: pi gets flags (narrowed ones for a root), any other backend a confinement named by its owner and root. */
const workerLaunchOf = (flagsIn: (root: string) => Record<string, string> = (root) => ({ sandbox: "on", "sandbox-parent": root }), top = WORKER_FLAGS) =>
	(req: { cwd: string; root?: string; backend: string; owner: string }): WorkerLaunch => req.backend === "pi"
		? { kind: "pi", extensionPath: SANDBOX_DIR, flags: req.root ? flagsIn(req.root) : top }
		: { kind: "confine", scope: JSON.stringify({ owner: req.owner, root: req.root ?? null }) };
const SANDBOX_ON: SandboxStateEvent = { version: 1, on: true, extensionPath: SANDBOX_DIR, enforcement: "full", workerLaunch: workerLaunchOf() };
/** A worker's launch options without the per-worker identity or the fake worker's own closures. */
const launchShape = ({ id, groupId, name, ...rest }: any) => Object.fromEntries(Object.entries(rest).filter(([, v]) => typeof v !== "function"));

test("pin: with the sandbox off and no worktree, a claude-code worker's launch options are exactly these", async () => {
	const h = harness();
	try {
		await h.call("agent_spawn", { prompt: "claude task", backend: "claude-code", systemPrompt: "be terse", wake: false });
		h.bus.emit(SANDBOX_STATE_EVENT, SANDBOX_OFF);
		await h.call("agent_spawn", { prompt: "claude task", backend: "claude-code", systemPrompt: "be terse", wake: false });
		const want = {
			model: "claude-code-cli/claude-sonnet-5-6", effort: "medium", tools: ["read", "bash", "edit", "write", "grep", "find", "ls"], systemPrompt: "be terse",
			extensions: [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, CLAUDE_CODE_EXTENSION], forkSession: undefined,
			backendOptions: undefined, flags: { [CLAUDE_CODE_PROVIDER_FLAG]: true }, backend: "pi", groupId: "run_01", name: "agent", task: "claude task", cwd: h.ctx.cwd, wake: false,
		};
		const shape = (w: any) => ({ ...launchShape(w), id: undefined });
		for (const w of h.workers) for (const key of Object.keys(want)) if (key !== "groupId") assert.deepEqual(w[key], (want as any)[key], key);
		assert.deepEqual(Object.keys(h.workers[0].env), [SHARED_DIR_ENV], "no env but the chat's shared folder, no settings, confinement or mcp key");
		assert.equal(h.workers[0].mcpServers, undefined);
		assert.equal(h.workers[0].confine, undefined);
		assert.deepEqual({ ...shape(h.workers[1]), groupId: undefined }, { ...shape(h.workers[0]), groupId: undefined }, "an off sandbox changes nothing");
	} finally { await h.close(); }
});

test("sandbox off: workers launch exactly as without the sandbox extension; on: pi workers load it with --sandbox on", async () => {
	const h = harness();
	const created: any[] = [];
	h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(created));
	try {
		await h.call("agent_spawn", { prompt: "pi task" });
		await h.call("agent_spawn", { prompt: "claude task", backend: "native-cli", backendOptions: { permissionMode: "bypassPermissions" } });
		h.bus.emit(SANDBOX_STATE_EVENT, SANDBOX_OFF);
		await h.call("agent_spawn", { prompt: "pi task" });
		await h.call("agent_spawn", { prompt: "claude task", backend: "native-cli", backendOptions: { permissionMode: "bypassPermissions" } });
		assert.deepEqual(launchShape(h.workers[1]), launchShape(h.workers[0]), "an off parent's pi worker is today's");
		assert.deepEqual(h.workers[1].extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION]);
		assert.equal(h.workers[1].flags, undefined);
		assert.deepEqual(launchShape(created[1]), launchShape(created[0]), "an off parent's claude worker is today's");
		assert.ok(!("settingsJson" in created[1]) && !("permissionMode" in created[1]));

		h.bus.emit(SANDBOX_STATE_EVENT, SANDBOX_ON);
		await h.call("agent_spawn", { prompt: "pi task" });
		assert.deepEqual(h.workers[2].extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, SANDBOX_DIR]);
		assert.deepEqual(h.workers[2].flags, WORKER_FLAGS, "the extension's flags, as is");
		// Naming the extension itself neither loads it twice nor drops the flag.
		await h.call("agent_spawn", { prompt: "pi task", extensions: [path.join(SANDBOX_DIR, "index.ts")] });
		assert.deepEqual(h.workers[3].extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, SANDBOX_DIR]);
		assert.deepEqual(h.workers[3].flags, WORKER_FLAGS);
		await h.call("agent_spawn", { prompt: "pi task", model: "test/model" });
		assert.deepEqual(h.workers[4].flags, WORKER_FLAGS);

		// Back off: today's launch again.
		h.bus.emit(SANDBOX_STATE_EVENT, SANDBOX_OFF);
		await h.call("agent_spawn", { prompt: "pi task" });
		assert.deepEqual(launchShape(h.workers[5]), launchShape(h.workers[0]));
	} finally { await h.close(); }
});

test("sandbox on: a claude-code worker is sandboxed as a pi worker (the extension and its flags); a refusal or another backend fails the spawn", async () => {
	const h = harness();
	const created: any[] = [];
	h.bus.emit(BACKEND_REGISTER_EVENT, { ...fakeBackend(created), id: "other" });
	const asked: any[] = [];
	try {
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_ON, workerLaunch: (req: any) => (asked.push(req), workerLaunchOf()(req)) });
		await h.call("agent_spawn", { prompt: "claude task", backend: "claude-code", backendOptions: { permissionMode: "bypassPermissions" } });
		const claude = h.workers[0];
		assert.equal(asked.length, 1, "asked once, as for any pi worker");
		assert.equal(asked[0].backend, "pi");
		assert.deepEqual(claude.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, SANDBOX_DIR, CLAUDE_CODE_EXTENSION]);
		assert.deepEqual(claude.flags, { ...WORKER_FLAGS, [CLAUDE_CODE_PROVIDER_FLAG]: true });
		assert.equal(claude.confine, undefined);
		assert.equal(claude.backendOptions, undefined);

		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_ON, enforcement: "partial", workerLaunch: () => ({ kind: "refused", reason: "Sandbox enforcement is partial (x); set acceptPartial." }) });
		await assert.rejects(h.call("agent_spawn", { prompt: "c", backend: "claude-code" }), { message: "Sandbox enforcement is partial (x); set acceptPartial." });
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_ON, workerLaunch: undefined });
		await assert.rejects(h.call("agent_spawn", { prompt: "c", backend: "claude-code" }), /gave no worker launch/);
		h.bus.emit(SANDBOX_STATE_EVENT, SANDBOX_ON);
		await assert.rejects(h.call("agent_spawn", { prompt: "c", backend: "other" }), /cannot run workers while this session's sandbox is on/);
		// A mixed batch fails as a whole: the pi worker never starts either.
		await assert.rejects(h.call("agent_spawn", { agents: [{ prompt: "p" }, { prompt: "c", backend: "other" }] }), /sandbox is on/);
		assert.equal(created.length, 0);
		assert.equal(h.workers.length, 1);
	} finally { await h.close(); }
});

test("sandbox: the state is asked for at load, malformed announcements are ignored, and a remote session's workers never load the extension", async () => {
	const bus = eventBus();
	let asked = 0;
	bus.on(SANDBOX_DISCOVER_EVENT, (data: any) => { if (data?.version === 1) { asked++; bus.emit(SANDBOX_STATE_EVENT, SANDBOX_ON); } });
	const h = harness(bus);
	try {
		assert.equal(asked, 1);
		await h.call("agent_spawn", { prompt: "pi task" });
		assert.deepEqual(h.workers[0].flags, WORKER_FLAGS, "a sandbox loaded first is learned by discovery");
		bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_OFF, version: 2 });
		bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_ON, extensionPath: "relative/sandbox" });
		bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_ON, workerLaunch: "not a function" });
		await h.call("agent_spawn", { prompt: "pi task" });
		assert.deepEqual(h.workers[1].flags, WORKER_FLAGS, "the last valid state stands");
	} finally { await h.close(); }

	const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-remote-agent-"));
	const prev = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = agentDir;
	const r = remoteHarness(agentDir, true);
	try {
		r.bus.emit(SANDBOX_STATE_EVENT, SANDBOX_ON);
		await r.call("agent_spawn", { prompt: "pi task" });
		assert.deepEqual(r.workers[0].extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, REMOTE_EXTENSION]);
		assert.deepEqual(r.workers[0].flags, { target: "box" });
	} finally {
		await r.close();
		if (prev === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = prev;
		fs.rmSync(agentDir, { recursive: true, force: true });
	}
});

test("sandbox on: every worker is checked by the extension first, and its refusal fails the whole batch before any start; an on state without a check or flags fails closed", async () => {
	const h = harness();
	h.ctx.cwd = PI_CONFIG_DIR;
	const created: any[] = [];
	h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(created));
	const outside = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-sandbox-outside-"));
	const asked: { cwd: string; backend: string }[] = [];
	const workerLaunch = (req: { cwd: string; root?: string; backend: string; owner: string }): WorkerLaunch => {
		asked.push({ cwd: req.cwd, backend: req.backend });
		return req.cwd === outside ? { kind: "refused", reason: `Sandbox: worker cwd ${outside} is outside the parent's sandbox` } : workerLaunchOf()(req);
	};
	try {
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_ON, workerLaunch });
		await h.call("agent_spawn", { prompt: "p", cwd: "extensions" });
		await h.call("agent_spawn", { prompt: "c", backend: "claude-code" });
		assert.deepEqual(asked, [{ cwd: path.join(h.ctx.cwd, "extensions"), backend: "pi" }, { cwd: h.ctx.cwd, backend: "pi" }], "the resolved cwd and the backend (a claude-code worker is a pi worker)");
		for (const backend of [undefined, "claude-code"]) {
			await assert.rejects(h.call("agent_spawn", { agents: [{ prompt: "fine" }, { prompt: "p", cwd: outside, backend }] }), { message: `Sandbox: worker cwd ${outside} is outside the parent's sandbox` });
		}
		assert.equal(h.workers.length + created.length, 2, "nothing of a refused batch started");

		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_ON, workerLaunch: undefined });
		await assert.rejects(h.call("agent_spawn", { prompt: "p" }), /gave no worker launch/);
		await assert.rejects(h.call("agent_spawn", { prompt: "c", backend: "claude-code" }), /gave no worker launch/);
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_ON, workerLaunch: () => ({ kind: "none" }) });
		await assert.rejects(h.call("agent_spawn", { prompt: "p" }), /gave no worker launch/);
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_ON, workerLaunch: () => ({ kind: "confine", scope: "s" }) });
		await assert.rejects(h.call("agent_spawn", { prompt: "p" }), /gave a pi worker no extension flags/);
		assert.equal(h.workers.length + created.length, 2);

		// Off: the sandbox checks nothing (the worktrees gate still refuses a cwd outside the session's).
		asked.length = 0;
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_OFF, workerLaunch });
		await h.call("agent_spawn", { prompt: "p", cwd: "extensions" });
		await assert.rejects(h.call("agent_spawn", { prompt: "p", cwd: outside }), /outside this session's cwd and its worktrees/);
		assert.equal(asked.length, 0);
	} finally {
		await h.close();
		fs.rmSync(outside, { recursive: true, force: true });
	}
});

test("team_eject: parent-only, refuses occupied members, persists the op, frees a seat, and ejected members drop out of messaging", async () => {
	const h = teamHarness();
	try {
		// Members and the coordinator never get the tool.
		const { MEMBER_TOOLS, ORCHESTRATOR_TOOLS } = await import("./member.ts");
		for (const list of [MEMBER_TOOLS, ORCHESTRATOR_TOOLS]) assert.ok(!(list as readonly string[]).includes("team_eject"));
		assert.ok(h.tools.has("team_eject"));
		await h.call("team_create", {
			name: "Crew", objective: "Ship", members: [
				{ role: "dev", prompt: "build", wake: false },
				{ role: "writer", prompt: "document", wake: false },
			],
		});
		// Sova's coordinator ag_01, dev ag_02, writer ag_03, its monitor ag_04.
		const [coordinator, dev, writer] = ["ag_01", "ag_02", "ag_03"].map((id) => h.workers.find((w: any) => w.id === id));
		// Occupied members are refused with the agent_kill hint; nothing is persisted.
		await assert.rejects(h.call("team_eject", { team: "Crew", member: "dev" }), /dev \(ag_02\) is still working; stop it with agent_kill first/);
		dev.settle(undefined, "waiting");
		await assert.rejects(h.call("team_eject", { team: "team_01", member: "ag_02" }), /is still idle/);
		await assert.rejects(h.call("team_eject", { team: "Crew", member: "ghost" }), /No member ghost in team_01/);
		await assert.rejects(h.call("team_eject", { team: "team_09", member: "dev" }), /No such team: team_09/);
		assert.equal(h.appended.filter((e) => e.data?.op === "eject").length, 0);

		await h.call("agent_kill", { id: "ag_02" });
		const out = await h.call("team_eject", { team: "crew", member: " DEV " });
		assert.match(out.content[0].text, /^Ejected ag_02 \(dev\) from team_01 at \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\. 3 of 24 seats taken; the role dev stays reserved\.$/);
		const ops = h.appended.filter((e) => e.customType === "subagents-team-v1" && e.data.op === "eject");
		assert.deepEqual(ops.map((e) => ({ ...e.data, at: typeof e.data.at })), [{ version: 1, op: "eject", teamId: "team_01", workerId: "ag_02", at: "number" }]);
		assert.equal(out.details.ejectedAt, ops[0].data.at);
		await assert.rejects(h.call("team_eject", { team: "Crew", member: "ag_02" }), /already ejected/);

		const list = await h.call("team_list", { team: "Crew" });
		assert.match(list.content[0].text, /team_01 — Crew \[this session\] · 3 working · 1 ejected\n/);
		assert.match(list.content[0].text, /ag_02 dev \[pi\] stopped \(killed\) · context — · owns: none declared · ejected \d{4}-[^\n]*Z\n/);
		assert.match(list.content[0].text, /#\d+ parent eject → ag_02 \(dev\): accepted-or-queued/);
		assert.equal(list.details.teams[0].members[1].ejectedAt, ops[0].data.at);
		assert.equal(list.details.teams[0].actions.filter((a: any) => a.kind === "eject").length, 1);
		const roster = await h.ask("ag_01", { type: "roster" });
		assert.match(roster.text, /^team_01 — Crew · 3 working · 1 ejected\n/);
		assert.match(roster.text, /ag_02 dev \[pi, has team tools\] stopped \(killed\) · context — · owns: none declared · ejected /);

		// Broadcast skips the ejected member (no failed delivery); a direct message says it was ejected.
		const all = await h.ask("ag_01", { type: "message", to: "all", message: "sync" });
		assert.equal(all.text, "Queued for writer (ag_03): item i_2\nQueued for monitor (ag_04): item i_3\nskipped (stopped): dev (ag_02, ejected)", "an ejected member is skipped, never a failure (i_1 is dev's report to the coordinator)");
		for (const request of [{ type: "message", to: "dev", message: "x" }, { type: "steer", to: "ag_02", message: "x" }] as const) {
			const direct = await h.ask("ag_01", request);
			assert.equal(direct.ok, false);
			assert.match(direct.text, /dev \(ag_02\) was ejected from team_01 at .*; it no longer receives team messages/);
		}
		assert.deepEqual(itemRows(h.memberOf("ag_03")!.dir), [["i_2", "message", "coordinator", "new"]], "queued for the busy writer; nothing for dev");
		// An ejected member cannot be resumed back into a seat.
		await assert.rejects(h.call("agent_resume", { id: "ag_02" }), /Cannot resume ag_02: it was ejected from its team/);

		// Fill every seat with finished members; the cap names the ejectable ones; an eject lets the next one in.
		coordinator.settle(undefined, "done");
		writer.settle(undefined, "done");
		for (let batch = 0; batch < 3; batch++) {
			const count = batch < 2 ? 8 : 5;
			await h.call("team_add", { team: "Crew", members: Array.from({ length: count }, (_, i) => ({ role: `r${batch}-${i}`, prompt: "p", wake: false })) });
			for (const w of h.workers.slice(-count)) w.settle(undefined, "done");
		}
		assert.equal((await h.call("team_list", { team: "Crew" })).details.teams[0].members.length, 25, "24 seated plus one ejected");
		const refused = await h.call("team_add", { team: "Crew", members: [{ role: "late", prompt: "p" }] }).then(() => "", (e: Error) => e.message);
		assert.match(refused, /would exceed 24 members/);
		assert.match(refused, /Ended members you can release with team_eject: ag_01 \(coordinator\), ag_03 \(writer\), ag_05 \(r0-0\)/);
		assert.doesNotMatch(refused, /ag_02/, "an already-ejected member is not offered again");
		await h.call("team_eject", { team: "Crew", member: "r0-0" });
		const added = await h.call("team_add", { team: "Crew", members: [{ role: "late", prompt: "p", wake: false }] });
		assert.match(added.content[0].text, /Added 1 member\(s\) to team_01/);
		await assert.rejects(h.call("team_add", { team: "Crew", members: [{ role: "dev", prompt: "p" }] }), /Role dev already exists/);
	} finally { await h.cleanup(); }
});

// ── Team defaults (team-defaults.json): coordinator, monitor, routing, handovers ──

const DEFAULTS_FILE = {
	version: 1,
	coordinator: { enabled: true, role: "coordinator", primary: { backend: "claude-code", model: "claude-opus-5-5", effort: "medium" }, fallback: null, instructions: "" },
	monitor: { enabled: true, role: "monitor", primary: { backend: "claude-code", model: "claude-haiku-4-5", effort: "medium" }, fallback: null, contextPct: 60, everyMinutes: 10, usage: { enabled: true, pausePct: 90, resumeMarginMinutes: 5 }, instructions: "" },
	handover: { retireTimeoutMinutes: 10 },
};
/** The parent session id coordinatedHarness reports; handover notes live under it (N1). */
const SESSION_ID = "0199aaaa-0000-7000-8000-00000000c0de";
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A team harness whose agent dir holds `file` as team-defaults.json (omit it: no file), with timers fired by hand. */
/** A member's inbox has an item of `kind` whose body matches (waits for it to be stored). */
async function assertItem(h: { memberOf(id: string): { dir: string } | undefined }, workerId: string, kind: string, re: RegExp): Promise<InboxItem> {
	let found: InboxItem | undefined;
	const bodies = () => readMemberItems(h.memberOf(workerId)!.dir).filter((i) => i.kind === kind);
	try {
		await waitFor(() => (found = bodies().find((i) => re.test(i.body))), `a ${kind} item for ${workerId} matching ${re}`);
	} catch {
		assert.fail(`no ${kind} item for ${workerId} matches ${re}; have:\n${bodies().map((i) => i.body).join("\n---\n")}`);
	}
	return found!;
}
/**
 * The library an older build seeded from the legacy files (one profile, "My setup", made the default), which a
 * computer set up before built-in profiles keeps; none when team-defaults.json is malformed, as it seeded none.
 */
function seedAsOlderBuild(agentDir: string): void {
	if (readTeamDefaults(agentDir).state === "malformed") return;
	fs.writeFileSync(path.join(agentDir, "subagent-profiles.json"), JSON.stringify({ version: 1, profiles: [legacyProfile(agentDir)] }));
	fs.writeFileSync(path.join(agentDir, "subagent-profiles-default.json"), JSON.stringify({ version: 1, default: "my-setup" }));
}
function coordinatedHarness(file?: unknown, opts: { claude?: boolean; sessionId?: string; policyFile?: string; briefing?: string } = {}) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-team-defaults-"));
	const agentDir = path.join(root, "agent");
	fs.mkdirSync(agentDir);
	if (file !== undefined) fs.writeFileSync(path.join(agentDir, "team-defaults.json"), typeof file === "string" ? file : JSON.stringify(file));
	// The profile routes every work kind to the chat's own model, so members named with
	// the kind below run as they would on the chat's model; routing has tests of its own.
	fs.writeFileSync(path.join(agentDir, "mode-delegate.json"), JSON.stringify(OWN_MODEL_ROUTES));
	seedAsOlderBuild(agentDir);
	const timers: { fn: () => void; ms: number }[] = [];
	const h = harness(eventBus(), {
		mailboxRoot: path.join(root, "mail"), mailboxPollMs: 10, agentDir, inboxDebounceMs: 30, inboxRetryMs: [30, 60],
		sharedFolder: path.join(root, "shared"),
		...(opts.policyFile ? { policyFile: opts.policyFile } : {}),
		setTimer: (fn, ms) => { const t = { fn, ms }; timers.push(t); return t as any; },
	}, opts.briefing ? { "team-briefing": opts.briefing } : {});
	h.ctx.sessionManager.getSessionId = () => opts.sessionId ?? SESSION_ID;
	const created: any[] = [];
	if (opts.claude !== false) h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(created));
	const all = () => [...h.workers, ...created];
	const worker = (id: string) => all().find((w: any) => w.id === id);
	const memberOf = (id: string) => {
		const w = worker(id);
		return decodeMemberContext(w?.env?.[MEMBER_ENV] ?? w?.mcpServers?.team?.env?.[MEMBER_ENV]);
	};
	const ask = async (id: string, request: Omit<MailboxRequest, "version" | "id" | "at">) => {
		const me = memberOf(id)!;
		const full: MailboxRequest = { version: 1, id: requestId(), at: Date.now(), ...request };
		writeRequest(me.dir, full);
		const response = await awaitResponse(me.dir, full.id, 3000, undefined, 5);
		assert.ok(response, `parent answered ${request.type} from ${id}`);
		return response!;
	};
	const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
	const parentMessages = (type: string) => h.messages.filter(([m]: any[]) => m.customType === type);
	const handoffs = (teamId = "team_01") => path.join(root, "shared", "teams", opts.sessionId ?? SESSION_ID, teamId);
	/** The old member writes its note and ends its turn: team_succeed's successor starts then (N3). */
	const writeNote = (role: string, text = `# ${role}\nDone: step 1.\nOpen: step 2.`) => {
		fs.mkdirSync(path.join(handoffs(), role), { recursive: true });
		fs.writeFileSync(path.join(handoffs(), role, "handover.md"), text);
	};
	return {
		...h, root, agentDir, timers, created, worker, memberOf, ask, tick, parentMessages, handoffs, writeNote,
		cleanup: async () => { await h.close(); fs.rmSync(root, { recursive: true, force: true }); },
	};
}

/** Both standing roles on the harness chat's own model (pi/test/model, effort high), as team_create says it. */
const CHATS_OWN = (duty: string) => new RegExp(`^Sova added the ${duty} "${duty}" on pi/test/model/high \\(this chat's own model; the settings name no model for it\\)\\.$`, "m");
/** A team created under `h` gets Sova's coordinator first and its monitor last, both on the chat's own model. */
async function assertBothOnChatsOwn(h: ReturnType<typeof coordinatedHarness>, what: string) {
	const r = await h.call("team_create", { name: "Plain", objective: "o", members: [{ role: "dev", prompt: "p" }] });
	const text = r.content[0].text;
	assert.match(text, CHATS_OWN("coordinator"), what);
	assert.match(text, CHATS_OWN("monitor"), what);
	assert.deepEqual(r.details.members.map((m: any) => [m.workerId, m.role, m.duty, m.backend, m.model]), [
		["ag_01", "coordinator", "coordinator", "pi", "test/model"], ["ag_02", "dev", undefined, "pi", "test/model"], ["ag_03", "monitor", "monitor", "pi", "test/model"],
	], what);
	assert.deepEqual(h.workers.map((w: any) => [w.effort, w.wake]), [["high", true], ["high", false], ["high", false]], `${what}: only the coordinator wakes the parent`);
	assert.equal(h.memberOf("ag_02")!.coordinated, true, what);
	assert.ok(fs.statSync(h.handoffs()).isDirectory(), `${what}: the handover directory exists`);
	// Sova's built-in values ride the standing instruction: the monitor's header has the thresholds.
	assert.match(h.worker("ag_03").task, /at or over 60% of its context window: team_msg it with notice "wrap-up"/, what);
	assert.match(h.worker("ag_03").task, /wake_nudge schedule delay "10m"/, what);
	return text;
}

test("every team gets both standing roles on the chat's own model where the settings name none: no file, a malformed legacy file with no library (never read now), no helper profile, teams: null; an older Off pick follows the default", async () => {
	const none = coordinatedHarness();
	try {
		const text = await assertBothOnChatsOwn(none, "no file");
		assert.doesNotMatch(text, /Warning|malformed|Standing roles|\boff\b/i);
	} finally { await none.cleanup(); }
	const bad = '{"version":1,"monitor":{"contextPct":"sixty"}}';
	const h = coordinatedHarness(bad);
	try {
		// No library: the legacy files are no longer read (the built-in profiles come first), so no warning either.
		const text = await assertBothOnChatsOwn(h, "a malformed file");
		assert.doesNotMatch(text, /Warning|malformed/);
		const added = await h.call("team_add", { team: "Plain", members: [{ role: "qa", prompt: "p" }] });
		assert.equal(h.worker("ag_04").wake, false, "a member added later is routed to the coordinator too");
		assert.equal(fs.readFileSync(path.join(h.agentDir, "team-defaults.json"), "utf8"), bad, "never overwritten");
	} finally { await h.cleanup(); }
	// Off, picked in the chat by an older build: it follows the default, whose team names models.
	const off = coordinatedHarness(DEFAULTS_FILE);
	try {
		off.ctx.sessionManager.getBranch = () => [{ type: "custom", customType: "subagent-profile", data: { v: 1, profile: "off" } }];
		const r = await off.call("team_create", { name: "Plain", objective: "o", members: [{ role: "dev", prompt: "p" }] });
		assert.match(r.content[0].text, /^Sova added the coordinator "coordinator" on claude-code\/claude-opus-5-5\/medium \(primary\)\.$/m, "the default's coordinator, not the chat's own model");
	} finally { await off.cleanup(); }
	// No helper profile at all (a default of "off" in a process whose chats get none): the chat's own model.
	const none2 = coordinatedHarness(DEFAULTS_FILE);
	try {
		fs.writeFileSync(path.join(none2.agentDir, "subagent-profiles-default.json"), JSON.stringify({ version: 1, default: "off" }));
		await assertBothOnChatsOwn(none2, "no helper profile");
	} finally { await none2.cleanup(); }
	// A profile whose Teams section is null: the same.
	const nul = coordinatedHarness(DEFAULTS_FILE);
	try {
		const libPath = path.join(nul.agentDir, "subagent-profiles.json");
		const lib = JSON.parse(fs.readFileSync(libPath, "utf8"));
		assert.ok(lib.profiles[0].teams, "seeded with the legacy roles");
		lib.profiles[0].teams = null;
		fs.writeFileSync(libPath, JSON.stringify(lib));
		await assertBothOnChatsOwn(nul, "teams: null");
	} finally { await nul.cleanup(); }
});

test("a host's own chats (the no-helper-profile flag): with no default chosen, teams get no helper profile, never the built-in one; a user's chat gets the built-in one, and none with no account connected (b3)", async () => {
	const held = process.env[NO_HELPER_PROFILE_ENV];
	delete process.env[NO_HELPER_PROFILE_ENV];
	const run = async (flags: Record<string, unknown>) => {
		const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "subagents-tests-own-"));
		const h = harness(eventBus(), { agentDir }, flags);
		try {
			await h.commands.get("team").handler("defaults", h.ctx);
			return { text: h.notices.at(-1)[0] as string, files: fs.readdirSync(agentDir) };
		} finally {
			await h.close();
			fs.rmSync(agentDir, { recursive: true, force: true });
		}
	};
	try {
		const own = await run({ "no-helper-profile": true });
		assert.match(own.text, /^Team defaults: [^\n]*no helper profile[^\n]*, so both roles use this chat's own model/);
		const none = await run({});
		assert.match(none.text, /^Team defaults: [^\n]*no helper profile[^\n]*, so both roles use this chat's own model/, "a user's chat with no account connected: no built-in profile either");
		// Claude connected (a throwaway Claude Code directory, signed in): the built-in Claude profile.
		const claudeDir = fs.mkdtempSync(path.join(os.tmpdir(), "subagents-tests-claude-"));
		fs.writeFileSync(path.join(claudeDir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "t" } }));
		const heldClaude = process.env.CLAUDE_CONFIG_DIR;
		process.env.CLAUDE_CONFIG_DIR = claudeDir;
		try {
			const user = await run({});
			assert.match(user.text, /\n {2}Coordinator: role "coordinator", primary claude-code · claude-opus-5-6 · medium, fallback none\n/, "the built-in Claude profile");
			const ownSignedIn = await run({ "no-helper-profile": true });
			assert.match(ownSignedIn.text, /^Team defaults: [^\n]*no helper profile/, "Sova's own chats: still none");
		} finally {
			if (heldClaude === undefined) delete process.env.CLAUDE_CONFIG_DIR;
			else process.env.CLAUDE_CONFIG_DIR = heldClaude;
			fs.rmSync(claudeDir, { recursive: true, force: true });
		}
		assert.equal(own.files.some((f) => f.startsWith("subagent-profiles")), false, "nothing written");
	} finally {
		if (held !== undefined) process.env[NO_HELPER_PROFILE_ENV] = held;
	}
});

test("a saved coordinator.enabled / monitor.enabled false turns nothing off: both roles start on the named models", async () => {
	const h = coordinatedHarness({ ...DEFAULTS_FILE, coordinator: { ...DEFAULTS_FILE.coordinator, enabled: false }, monitor: { ...DEFAULTS_FILE.monitor, enabled: false } });
	try {
		const r = await h.call("team_create", { name: "Crew", objective: "o", members: [{ role: "dev", prompt: "p" }] });
		assert.match(r.content[0].text, /^Sova added the coordinator "coordinator" on claude-code\/claude-opus-5-5\/medium \(primary\)\.$/m);
		assert.match(r.content[0].text, /^Sova added the monitor "monitor" on claude-code\/claude-haiku-4-5\/medium \(primary\)\.$/m);
		assert.deepEqual(r.details.members.map((m: any) => m.duty), ["coordinator", undefined, "monitor"]);
		assert.doesNotMatch(r.content[0].text, /\boff\b|Warning/);
	} finally { await h.cleanup(); }
});

test("team_create refuses a lead mark and per-call standing-role options as unknown settings, before anything starts", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await assert.rejects(h.call("team_create", { name: "Led", objective: "o", members: [{ role: "lead", prompt: "lead", orchestrator: true }, { role: "dev", prompt: "p" }] }),
			/^Error: members\[0\] \(lead\): unknown setting "orchestrator"\. A member takes role, prompt, ownedPaths, backend, model, effort, tools, mcpServers, systemPrompt, cwd, wake, backendOptions, extensions, kind, last\.$/);
		await assert.rejects(h.call("team_create", { name: "Led", objective: "o", members: [{ role: "lead", prompt: "lead", orchestrator: false }] }), /unknown setting "orchestrator"/, "false is refused too: there is no such setting");
		for (const key of ["coordinator", "monitor"])
			for (const value of [false, true])
				await assert.rejects(h.call("team_create", { name: "X", objective: "o", defaults: { [key]: value }, members: [{ role: "dev", prompt: "p" }] }),
					new RegExp(`^Error: Unsupported team default ${key}; defaults accept backend, model, effort, backendOptions\\.$`));
		await assert.rejects(h.call("team_create", { name: "Clash", objective: "o", members: [{ role: "Coordinator", prompt: "p" }] }),
			/^Error: Role Coordinator is the role of the coordinator Sova adds to every team \(coordinator\); give that member another role\.$/);
		await assert.rejects(h.call("team_create", { name: "Clash2", objective: "o", members: [{ role: "monitor", prompt: "p" }] }), /the role of the monitor Sova adds to every team \(monitor\)/);
		assert.equal(h.workers.length + h.created.length, 0, "refused before anything starts");
		assert.equal(h.appended.filter((e) => e.customType === "subagents-team-v1").length, 0);
		// The same for team_add, on a team that exists.
		await h.call("team_create", { name: "Crew", objective: "o", members: [{ role: "dev", prompt: "p" }] });
		const started = h.workers.length + h.created.length;
		await assert.rejects(h.call("team_add", { team: "Crew", members: [{ role: "boss", prompt: "t", orchestrator: true }] }), /^Error: members\[0\] \(boss\): unknown setting "orchestrator"/);
		await assert.rejects(h.call("team_add", { team: "Crew", members: [{ role: "MONITOR", prompt: "t" }] }), /the role of the monitor Sova adds to every team/);
		assert.equal(h.workers.length + h.created.length, started);
		// No per-call limit: 10 named members start with the coordinator and monitor Sova adds.
		const big = await h.call("team_create", { name: "Big", objective: "o", members: Array.from({ length: 10 }, (_, i) => ({ role: `m${i}`, prompt: "p" })) });
		assert.equal(big.details.members.length, 12);
		assert.deepEqual(big.details.members.filter((m: any) => m.duty).map((m: any) => m.duty), ["coordinator", "monitor"]);
		assert.equal(h.workers.length + h.created.length, started + 12);
	} finally { await h.cleanup(); }
});

test("team defaults synthesize a coordinator and a monitor in code, with role headers, identities and wake:false for the rest", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		const r = await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build", ownedPaths: ["src"] }, { role: "writer", prompt: "docs", backend: "claude-code", model: "claude-sonnet-5-5" }] });
		const text = r.content[0].text;
		assert.match(text, /^Sova added the coordinator "coordinator" on claude-code\/claude-opus-5-5\/medium \(primary\)\.$/m);
		assert.match(text, /^Sova added the monitor "monitor" on claude-code\/claude-haiku-4-5\/medium \(primary\)\.$/m);
		const handoffs = h.handoffs();
		assert.match(text, new RegExp(`Handover notes: ${handoffs.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
		assert.ok(fs.statSync(handoffs).isDirectory());
		assert.match(text, /ag_01 {2}coordinator \(coordinator\) {2}running {2}backend=pi {2}model=claude-code-cli\/claude-opus-5-5 {2}effort=medium/);
		assert.match(text, /ag_04 {2}monitor \(monitor\) .* wake=false/);
		assert.match(text, /\nOnly the coordinator reaches you — /);
		assert.deepEqual(r.details.members.map((m: any) => [m.workerId, m.role, m.duty]), [["ag_01", "coordinator", "coordinator"], ["ag_02", "dev", undefined], ["ag_03", "writer", undefined], ["ag_04", "monitor", "monitor"]]);
		const entry = h.appended.find((e) => e.customType === "subagents-team-v1");
		assert.deepEqual(entry.data.members.map((m: any) => [m.role, m.duty, m.orchestrator]), [["coordinator", "coordinator", true], ["dev", undefined, undefined], ["writer", undefined, undefined], ["monitor", "monitor", undefined]]);
		const coordinator = h.worker("ag_01"), dev = h.worker("ag_02"), writer = h.worker("ag_03"), monitor = h.worker("ag_04");
		assert.deepEqual([coordinator.wake, dev.wake, writer.wake, monitor.wake], [true, false, false, false], "only the coordinator wakes the parent");
		assert.deepEqual(monitor.tools, [], "the monitor has no built-in tools");
		assert.deepEqual(coordinator.tools, ["read", "bash", "edit", "write", "grep", "find", "ls"], "a claude-code coordinator's default: Sova's seven tools");
		assert.deepEqual(h.memberOf("ag_01"), { ...h.memberOf("ag_01")!, orchestrator: true, duty: "coordinator" });
		assert.equal(h.memberOf("ag_01")!.coordinated, undefined);
		assert.equal(h.memberOf("ag_02")!.coordinated, true);
		assert.deepEqual([h.memberOf("ag_04")!.duty, h.memberOf("ag_04")!.coordinated, h.memberOf("ag_04")!.orchestrator], ["monitor", true, false]);
		assert.doesNotMatch(coordinator.task, /mcp__team__/, "a claude-code coordinator loads the member extension like a pi member");
		assert.match(coordinator.task, /Your role: coordinator \(coordinator\)/);
		assert.match(coordinator.task, /You are this team's coordinator\. You do no implementation yourself/);
		assert.match(coordinator.task, /- monitor \(monitor\): none declared/);
		assert.match(dev.task, /This team has a coordinator, coordinator: report to it, not to the operator\./);
		assert.match(dev.task, new RegExp(`Your handover note path: ${path.join(handoffs, "dev", "handover.md").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.`));
		assert.match(dev.task, /team_ask sends a question to your team's coordinator/);
		assert.doesNotMatch(monitor.task, /mcp__team__/);
		assert.match(monitor.task, /at or over 60% of its context window: team_msg it with notice "wrap-up"/);
		assert.match(monitor.task, /AT\/OVER the pause threshold \(it marks one only when no login of that provider has headroom — a non-weekly window such as 5h at 90% or more, or a 7d window at 100%; a 7d window below 100% is informational[^)]*\): team_msg coordinator with notice "pause".*plus 5 min/);
		assert.match(monitor.task, /wake_nudge schedule delay "10m" and end your turn\. Never sleep or poll in a shell/);
		assert.doesNotMatch(monitor.task, /team_ask/);
		for (const [w, role] of [[coordinator, "coordinator"], [dev, "dev"], [writer, "writer"]])
			assert.ok(w.task.includes(`Your handover note path: ${path.join(handoffs, role, "handover.md")}.`), `${role}'s header names its own note`);
		assert.doesNotMatch(monitor.task, /handover note path|read its handover note/, "a monitor has no file tools: it hands over by team_msg");
		const list = (await h.call("team_list")).content[0].text;
		assert.match(list, /Coordinated \(team defaults\)/);
		assert.match(list, /ag_01 coordinator \(coordinator\) \[pi\]/);
		assert.match(list, /ag_04 monitor \(monitor\) \[pi\]/);
		// team_add: routed and wake:false.
		await h.call("team_add", { team: "Crew", members: [{ role: "qa", prompt: "test", wake: true }] });
		assert.equal(h.worker("ag_05").wake, false);
		assert.equal(h.memberOf("ag_05")!.coordinated, true);
		assert.match(h.worker("ag_05").task, /This team has a coordinator, coordinator/);
		// (A lead mark on team_add is refused as an unknown setting: see the refusal test above.)
	} finally { await h.cleanup(); }
});

test("team defaults pick the fallback when the primary cannot run, else the chat's own model with a note; only a chat model the policy refuses refuses the team", async () => {
	const withFallback = { ...DEFAULTS_FILE, coordinator: { ...DEFAULTS_FILE.coordinator, primary: { backend: "claude-code", model: "zai/glm-5.3" }, fallback: { backend: "pi", model: "test/model", effort: "high" } } };
	const h = coordinatedHarness(withFallback);
	try {
		const r = await h.call("team_create", { name: "Crew", objective: "o", members: [{ role: "dev", prompt: "p" }] });
		assert.match(r.content[0].text, /^Sova added the coordinator "coordinator" on pi\/test\/model\/high \(fallback; primary claude-code\/zai\/glm-5\.3 refused: Claude model must be a Claude model ID/m);
		assert.equal(h.worker("ag_01").backend, "pi");
		assert.equal(h.memberOf("ag_01")!.duty, "coordinator");
	} finally { await h.cleanup(); }
	// Both tuples refused: the role runs on the chat's own model, and the result names both denials.
	const neither = { ...withFallback, coordinator: { ...withFallback.coordinator, fallback: { backend: "pi", model: "nope/x" } } };
	const n = coordinatedHarness(neither);
	try {
		const r = await n.call("team_create", { name: "Crew", objective: "o", members: [{ role: "dev", prompt: "p" }] });
		assert.match(r.content[0].text, /^Sova added the coordinator "coordinator" on pi\/test\/model\/high \(this chat's own model; primary claude-code\/zai\/glm-5\.3: Claude model must be a Claude model ID[^;]*; fallback pi\/nope\/x: unknown model nope\/x[^)]*\)\.$/m);
		assert.match(r.content[0].text, /^Sova added the monitor "monitor" on claude-code\/claude-haiku-4-5\/medium \(primary\)\.$/m, "the other role is untouched");
		assert.deepEqual([n.worker("ag_01").backend, n.worker("ag_01").model, n.worker("ag_01").effort, n.memberOf("ag_01")!.duty], ["pi", "test/model", "high", "coordinator"]);
		assert.doesNotMatch(r.content[0].text, /defaults\.coordinator|: false|Team not created/);
	} finally { await n.cleanup(); }
	// claude-code is built in: a harness with no registered backend still runs the Claude defaults.
	const noBackend = coordinatedHarness(DEFAULTS_FILE, { claude: false });
	try {
		const r = await noBackend.call("team_create", { name: "Crew", objective: "o", members: [{ role: "dev", prompt: "p" }] });
		assert.match(r.content[0].text, /Sova added the coordinator "coordinator" on claude-code\/claude-opus-5-5\/medium \(primary\)/);
	} finally { await noBackend.cleanup(); }
	// The model policy is a denial like any other.
	const policyDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-td-policy-"));
	const policyFile = path.join(policyDir, "policy.json");
	fs.writeFileSync(policyFile, JSON.stringify({ version: 1, disabledProviders: [], disabledModels: ["claude-code/claude-haiku-4-5"] }));
	const p = coordinatedHarness({ ...DEFAULTS_FILE, monitor: { ...DEFAULTS_FILE.monitor, fallback: { backend: "pi", model: "test/model" } } });
	try {
		const r2 = await registerAgain(p, policyFile);
		assert.match(r2, /Sova added the monitor "monitor" on pi\/test\/model \(fallback; its primary is turned off for subagents in the user's model settings\)/);
		assert.doesNotMatch(r2, /claude-haiku-4-5/, "a turned-off primary is never named to the agent");
	} finally { await p.cleanup(); }
	// The policy refuses the chat's own model too: the team is refused as members on that model would be.
	fs.writeFileSync(policyFile, JSON.stringify({ version: 1, disabledProviders: [], disabledModels: ["test/model"] }));
	const own = coordinatedHarness();
	try {
		const refused = await registerAgain(own, policyFile).then(() => "", (e: Error) => e.message);
		// The profile routes the member's kind to that model: refused by the kind's route, which never names a turned-off model.
		assert.match(refused, /^Team not created: dev's kind Routine implementation can't run here \(its primary is turned off for subagents in the user's model settings; fallback: no fallback is set\)\. Ask the user/, "the policy's own denial of the chat's model");
		assert.doesNotMatch(refused, /test\/model/, "a turned-off model is never named in a profile's route");
		assert.doesNotMatch(refused, /Sova added/);
		assert.equal(own.appended.filter((e) => e.customType === "subagents-team-v1").length, 0);
		const member = await (async () => {
			const m = harness(eventBus(), { mailboxRoot: path.join(own.root, "mail3"), agentDir: own.agentDir, policyFile, setTimer: (() => ({})) as any });
			try { return await m.call("agent_spawn", { prompt: "p" }).then(() => "", (e: Error) => e.message); } finally { await m.close(); }
		})();
		// A worker spawned on that model itself is refused with the spawn refusal: its name and the look-it-up-again rule.
		assert.match(member, /test\/model is disabled as a subagent model by user settings\./);
		assert.ok(member.includes(RELOOKUP_RULE), member);
	} finally { await own.cleanup(); fs.rmSync(policyDir, { recursive: true, force: true }); }
});

/** A second manager on the same agent dir with a policy file: returns its team_create text. */
async function registerAgain(p: ReturnType<typeof coordinatedHarness>, policyFile: string): Promise<string> {
	const h = harness(eventBus(), { mailboxRoot: path.join(p.root, "mail2"), mailboxPollMs: 10, agentDir: p.agentDir, policyFile, setTimer: (() => ({})) as any });
	h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend([]));
	try {
		return (await h.call("team_create", { name: "Policy", objective: "o", members: [{ role: "dev", prompt: "p" }] })).content[0].text;
	} finally { await h.close(); }
}

test("routing: a member's report to the coordinator names the jobs it still runs", async () => {
	const { JOBS_DIR_ENV, writeJob } = await import("./job-store.ts");
	const jobs = fs.mkdtempSync(path.join(os.tmpdir(), "subagents-routed-jobs-"));
	const saved = process.env[JOBS_DIR_ENV];
	process.env[JOBS_DIR_ENV] = jobs;
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const coordinator = h.worker("ag_01"), dev = h.worker("ag_02");
		coordinator.status = "waiting";
		dev.sessionId = "dev-session";
		writeJob(jobs, { v: 1, id: "j2", sessionId: "dev-session", path: "/s.jsonl", kind: "kept", command: "npm run serve", cwd: "/", unit: "j2.scope", driver: "systemd", startedAt: Date.now() - 480_000, bootId: "b" });
		dev.output = "built it";
		dev.settle();
		await h.tick();
		await waitFor(() => readMemberItems(h.memberOf("ag_01")!.dir).some((i) => i.kind === "report"), "the report item");
		const report = readMemberItems(h.memberOf("ag_01")!.dir).find((i) => i.kind === "report")!;
		assert.match(report.body, /built it\n\nStill running: j2 \(npm run serve\), 8m\. It wakes this worker when it ends\./);
		assert.equal(report.subject, "finished: built it", "the subject stays the answer's first line");
	} finally {
		if (saved === undefined) delete process.env[JOBS_DIR_ENV];
		else process.env[JOBS_DIR_ENV] = saved;
		fs.rmSync(jobs, { recursive: true, force: true });
		await h.cleanup();
	}
});

test("routing: members report to the coordinator, the monitor stays silent, and only the coordinator reaches the parent", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }, { role: "qa", prompt: "test" }] });
		const coordinator = h.worker("ag_01"), dev = h.worker("ag_02"), qa = h.worker("ag_03"), monitor = h.worker("ag_04");
		h.messages.length = 0;
		coordinator.status = "waiting"; // idle: a normal item is listed after the debounce
		dev.output = "built it";
		dev.settle();
		await h.tick();
		assert.equal(h.parentMessages("subagent-complete").length, 0, "a member's completion never reaches the parent");
		// A report item, listed to the idle coordinator with its short body in full.
		await waitFor(() => coordinator.lastSteer?.message.includes("report from dev"), "the report listed to the coordinator");
		assert.match(coordinator.lastSteer.message, /^\[Team inbox: 1 new — [^\n]*\]\n- (i_\w+) report from dev — finished: built it\n    \[Team report from dev \(ag_02\), team_01: finished — routed to you as coordinator\]\n    ### ag_02 \(dev\) — waiting[\s\S]*built it/);
		const report = readMemberItems(h.memberOf("ag_01")!.dir).find((i) => i.kind === "report")!;
		assert.deepEqual([report.from, report.urgent], [{ role: "dev", workerId: "ag_02" }, false]);
		const steers = coordinator.steerCount;
		monitor.settle();
		await h.tick();
		await pause(80);
		assert.equal(coordinator.steerCount, steers, "a monitor check settles silently");
		monitor.status = "running";
		monitor.settle("rate limited");
		await h.tick();
		await waitFor(() => coordinator.lastSteer.message.includes("report from monitor"), "the failed report listed");
		assert.match(coordinator.lastSteer.message, /^\[Team inbox: 1 new \(1 urgent\) — [^\n]*\]\n! i_\w+ report from monitor — failed: /);
		assert.match(coordinator.lastSteer.message, /Team report from monitor \(ag_04\), team_01: failed/);
		monitor.error = undefined;
		// A killed member's completion goes nowhere.
		const before = coordinator.steerCount;
		qa.settle(undefined, "killed");
		await h.tick();
		await pause(80);
		assert.equal(coordinator.steerCount, before);
		assert.equal(h.parentMessages("subagent-complete").length, 0);
		// The coordinator's own completion: no wake while a teammate works, a wake once none does.
		dev.status = "running";
		coordinator.settle();
		assert.equal(h.parentMessages("subagent-complete").length, 1);
		assert.equal(h.parentMessages("subagent-complete")[0][1].triggerTurn, false, "an interim status does not wake the parent");
		dev.status = "waiting";
		coordinator.status = "running";
		coordinator.settle();
		assert.equal(h.parentMessages("subagent-complete")[1][1].triggerTurn, true, "a quiescent team wakes the parent");
		// Questions: a member's go to the coordinator; the coordinator's reach the operator; the monitor has none.
		h.messages.length = 0;
		const q = await h.ask("ag_02", { type: "question", message: "Which schema?" });
		assert.equal(q.ok, true);
		const qid = /^Question queued for your coordinator coordinator \(ag_01\): item (i_\w+)\. The answer arrives in your inbox/.exec(q.text)?.[1];
		assert.ok(qid, q.text);
		await waitFor(() => coordinator.lastSteer.message.includes(qid!), "the question listed to the idle coordinator");
		assert.match(coordinator.lastSteer.message, new RegExp(`^\\[Team inbox: 1 new — [^\\n]*\\]\\n- ${qid} question from dev — Which schema\\?\\n`));
		assert.equal(h.memberOf("ag_01") && readMemberItems(h.memberOf("ag_01")!.dir).find((i) => i.id === qid)?.kind, "question");
		assert.equal(h.parentMessages("team-question").length, 0);
		const up = await h.ask("ag_01", { type: "question", message: "Ship now?" });
		assert.equal(up.ok, true);
		assert.equal(h.parentMessages("team-question").length, 1);
		assert.equal(h.parentMessages("team-question")[0][1].triggerTurn, true);
		const mute = await h.ask("ag_04", { type: "question", message: "hello?" });
		assert.equal(mute.ok, false);
		assert.match(mute.text, /never reaches the operator/);
		// team_report: the coordinator's milestones reach the parent without starting a turn.
		const rep = await h.ask("ag_01", { type: "report", message: "Milestone: schema merged." });
		assert.equal(rep.ok, true);
		const [msg, opts] = h.parentMessages("team-report")[0];
		assert.deepEqual([msg.display, opts.deliverAs, opts.triggerTurn], [true, "followUp", false]);
		assert.match(msg.content, /^\[Team report from coordinator coordinator \(ag_01\), team_01 — Crew\]\nMilestone: schema merged\.\n\n\(Informational: no action is requested/, "no kind: the header is unchanged");
		await h.ask("ag_01", { type: "report", message: "Tests are flaky on CI.", reportKind: "concern" });
		await h.ask("ag_01", { type: "report", message: "Schema merged.", reportKind: "milestone" });
		assert.deepEqual(h.parentMessages("team-report").slice(1).map(([m]: any[]) => m.content), [
			"[Team report from coordinator coordinator (ag_01), team_01 — Crew · concern]\nTests are flaky on CI.\n\n(Informational: no action is requested. The coordinator asks questions as team-question messages.)",
			"[Team report from coordinator coordinator (ag_01), team_01 — Crew · milestone]\nSchema merged.\n\n(Informational: no action is requested. The coordinator asks questions as team-question messages.)",
		]);
		const notMine = await h.ask("ag_02", { type: "report", message: "I did it" });
		assert.equal(notMine.ok, false);
		assert.match(notMine.text, /Only the team's coordinator reports to the operator/);
		assert.match((await h.call("team_list")).content[0].text, /orchestrator report → ag_01 \(coordinator\): accepted-or-queued/);
		// No live coordinator: the parent hears a member and is woken, so the team is never orphaned.
		coordinator.status = "killed";
		h.messages.length = 0;
		dev.status = "running";
		dev.settle();
		await h.tick();
		assert.equal(h.parentMessages("subagent-complete").length, 1);
		assert.equal(h.parentMessages("subagent-complete")[0][1].triggerTurn, true);
		const orphan = await h.ask("ag_02", { type: "question", message: "Anyone?" });
		assert.equal(orphan.ok, true);
		assert.equal(h.parentMessages("team-question").length, 1, "with no live coordinator, questions reach the operator again");
	} finally { await h.cleanup(); }
});

test("routing: a parent agent_wait returns the coordinator's completion instead of a subagent-complete; a waited member still reports to the coordinator", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const coordinator = h.worker("ag_01"), dev = h.worker("ag_02");
		h.messages.length = 0;
		const onCoordinator = h.call("agent_wait", { ids: ["ag_01"] });
		coordinator.output = "Claude result";
		coordinator.settle();
		assert.match((await onCoordinator).content[0].text, /### ag_01 \(coordinator\) — waiting[\s\S]*Claude result/);
		assert.equal(h.parentMessages("subagent-complete").length, 0, "the wait returned the coordinator's completion");
		const onDev = h.call("agent_wait", { ids: ["ag_02"] });
		dev.output = "built it";
		dev.settle();
		await waitFor(() => coordinator.lastSteer?.message.includes("report from dev"), "the report listed to the idle coordinator");
		assert.match(coordinator.lastSteer.message, /- i_\w+ report from dev — finished: built it\n    \[Team report from dev \(ag_02\), team_01: finished — routed to you as coordinator\][\s\S]*built it/);
		assert.match((await onDev).content[0].text, /built it/);
		assert.equal(h.parentMessages("subagent-complete").length, 0);
	} finally { await h.cleanup(); }
});

test("routing: a member's settle during the parent's run still reaches the coordinator at once", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const coordinator = h.worker("ag_01"), dev = h.worker("ag_02");
		h.messages.length = 0;
		h.event("agent_start", {});
		coordinator.status = "waiting";
		dev.output = "built it mid-run";
		dev.settle();
		await waitFor(() => coordinator.lastSteer?.message.includes("report from dev"), "the report listed to the idle coordinator");
		assert.match(coordinator.lastSteer.message, /- i_\w+ report from dev — finished: built it mid-run\n    \[Team report from dev \(ag_02\), team_01: finished — routed to you as coordinator\][\s\S]*built it mid-run/);
		h.event("agent_end", { messages: [] });
		assert.equal(h.parentMessages("subagent-complete").length, 0, "only the parent's copy is ever held");
	} finally { await h.cleanup(); }
});

test("routing: a member woken by its inbox at its turn end still reports that turn's answer to the coordinator", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }, { role: "qa", prompt: "test" }] });
		const coordinator = h.worker("ag_01"), dev = h.worker("ag_02");
		assert.equal((await h.ask("ag_03", { type: "message", to: "dev", message: "HELLO from qa" })).ok, true);
		coordinator.status = "waiting";
		dev.output = "DEV-FINAL";
		dev.settle();
		await waitFor(() => dev.steerCount === 1, "the list at the end of dev's turn");
		await waitFor(() => coordinator.lastSteer?.message.includes("report from dev"), "the report listed to the idle coordinator");
		assert.match(coordinator.lastSteer.message, /report from dev — finished: DEV-FINAL[\s\S]*### ag_02 \(dev\) — waiting\n/);
		assert.doesNotMatch(coordinator.lastSteer.message, /Still working/);
	} finally { await h.cleanup(); }
});

test("the monitor: roster with context, thresholds and usage; notices recorded; wake_nudge held by the parent and bounded", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		fs.mkdirSync(path.join(h.agentDir, "cache"));
		const reset = new Date(Math.ceil((Date.now() + 3 * 3600_000) / 1000) * 1000).toISOString();
		fs.writeFileSync(path.join(h.agentDir, "cache", "usage-status.json"), JSON.stringify({
			fetchedAt: Date.now(), nextFetchAt: Date.now(), errors: {},
			claude: { state: "ok", limits: [{ label: "5h", pct: 92, resetsAt: reset }] },
			openai: { state: "ok", windows: [{ label: "7d", pct: 100, resetsAt: new Date(Date.now() + 7 * 86_400_000).toISOString() }] },
		}));
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const coordinator = h.worker("ag_01"), dev = h.worker("ag_02");
		const monitor = h.workers.find((w: any) => w.id === "ag_03") ?? h.workers.at(-1);
		coordinator.usage.contextTokens = 640_000;
		monitor.usage.contextTokens = 150_000;
		const roster = await h.ask("ag_03", { type: "roster" });
		assert.equal(roster.ok, true);
		assert.match(roster.text, /ag_01 coordinator \(coordinator\) \[pi, has team tools\] working \(running\) · context 640k\/1M \(64%\)/);
		assert.match(roster.text, /ag_02 dev \[pi, has team tools\] working \(running\) · context — /);
		assert.match(roster.text, /ag_03 monitor \(monitor\) .* context 150k\/200k \(75%\)/);
		assert.match(roster.text, /Thresholds \(team defaults, read now\): wrap-up at 60% context · check every 10 min · usage pause when no login of a provider has headroom \(a non-weekly window at 90%, a 7d window at 100%\), resume 5 min after the reset/);
		assert.ok(roster.text.includes(`claude 5h: 92%, resets ${reset} — AT/OVER the 90% pause threshold`), roster.text);
		assert.doesNotMatch(roster.text, /openai/, "only providers this team's models spend from");
		// Thresholds are re-read: editing the chat's profile shows at the next roster; a legacy
		// team-defaults.json written later does not move it (the library shadows the legacy file).
		const lib = JSON.parse(fs.readFileSync(path.join(h.agentDir, "subagent-profiles.json"), "utf8"));
		lib.profiles[0].teams.monitor.contextPct = 70;
		fs.writeFileSync(path.join(h.agentDir, "subagent-profiles.json"), JSON.stringify(lib));
		fs.writeFileSync(path.join(h.agentDir, "team-defaults.json"), JSON.stringify({ ...DEFAULTS_FILE, monitor: { ...DEFAULTS_FILE.monitor, contextPct: 80 } }));
		const reread = (await h.ask("ag_03", { type: "roster" })).text;
		assert.match(reread, /wrap-up at 70% context/);
		assert.doesNotMatch(reread, /wrap-up at 80%/, "the library shadows a legacy team-defaults.json written after seeding");
		assert.equal((await h.ask("ag_02", { type: "roster" })).ok, false, "a worker has no roster");
		assert.match((await h.call("team_list")).content[0].text, /ag_01 coordinator \(coordinator\) \[pi\] working \(running\) · context 640k\/1M \(64%\)/);
		// Notices: delivered with their kind, recorded as actions; pause/resume also as session events.
		const paused = await h.ask("ag_03", { type: "message", to: "coordinator", message: "claude 5h at 92%, resets 18:19Z", notice: "pause" });
		assert.equal(paused.ok, true);
		assert.match(paused.text, /^Queued for coordinator \(ag_01\): item i_\w+$/);
		// An urgent notice item: the busy coordinator gets it at its next step.
		await waitFor(() => coordinator.lastSteer?.message.includes("PAUSE:"), "the pause notice listed to the coordinator");
		assert.match(coordinator.lastSteer.message, /^\[Team inbox: 1 new \(1 urgent\) — [^\n]*\]\n! i_\w+ notice from monitor — PAUSE: claude 5h at 92%, resets 18:19Z\n/);
		await h.ask("ag_03", { type: "message", to: "dev", message: "wrap up", notice: "wrap-up" });
		const actions = (await h.call("team_list")).content[0].text;
		assert.match(actions, /monitor pause → ag_01 \(coordinator\): accepted-or-queued/);
		assert.match(actions, /monitor wrap-up → ag_02 \(dev\): accepted-or-queued/);
		const events = () => h.appended.filter((e) => e.customType === "subagents-team-event-v1");
		assert.deepEqual(events().map((e) => [e.data.version, e.data.teamId, e.data.kind, e.data.workerId, e.data.role, e.data.detail]), [
			[1, "team_01", "pause", "ag_03", "monitor", "pause → coordinator: claude 5h at 92%, resets 18:19Z"],
			[1, "team_01", "wrap-up", "ag_02", "dev", "context unknown"],
		], "a delivered wrap-up is an event about the member told, not the monitor");
		// The coordinator also hears of each wrap-up; it is the member told only when it is itself over the threshold (70% now).
		await h.ask("ag_03", { type: "message", to: "coordinator", message: "dev is over 70%", notice: "wrap-up" });
		assert.equal(events().length, 2, "64% is under the threshold: a notice about dev, not about the coordinator");
		coordinator.usage.contextTokens = 750_000;
		await h.ask("ag_03", { type: "message", to: "coordinator", message: "you are at 75%", notice: "wrap-up" });
		assert.deepEqual(events().slice(2).map((e) => [e.data.kind, e.data.workerId, e.data.role, e.data.detail]), [["wrap-up", "ag_01", "coordinator", "context 75% of 1M"]]);
		coordinator.usage.contextTokens = 640_000;
		const forged = await h.ask("ag_02", { type: "message", to: "coordinator", message: "pause!", notice: "pause" });
		assert.equal(forged.ok, false);
		assert.match(forged.text, /Only the team's monitor sends notices/);
		// wake_nudge: schedule, list, cancel, fire; bounds from the wake-nudge extension.
		const s1 = await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", delay: "10m", reason: "next check" } });
		assert.match(s1.text, /^Scheduled n1 at .* \(in 10m\): next check\nWakes you as \[wake_nudge n1\]; end your turn now\.$/);
		assert.equal(h.timers.at(-1)!.ms, 600_000);
		assert.match((await h.ask("ag_03", { type: "nudge", nudge: { action: "list" } })).text, /^n1 at /);
		assert.equal((await h.ask("ag_03", { type: "nudge", nudge: { action: "cancel", id: "n1" } })).text, "Cancelled n1.");
		h.timers.at(-1)!.fn();
		assert.doesNotMatch(monitor.lastSteer?.message ?? "", /wake_nudge n1/, "a cancelled nudge never fires");
		await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", at: new Date(Date.now() + 3600_000).toISOString(), reason: "after reset" } });
		h.timers.at(-1)!.fn();
		// An urgent notice item from Sova: the busy monitor gets it at its next step.
		await waitFor(() => monitor.lastSteer?.message.includes("[wake_nudge n2]"), "the fire listed to the monitor");
		assert.match(monitor.lastSteer.message, /^\[Team inbox: 1 new \(1 urgent\) — [^\n]*\]\n! i_\w+ notice from Sova — \[wake_nudge n2\] after reset\n    \[wake_nudge n2\] Scheduled wakeup fired \(set \d+s ago\)\.\n    Reason: after reset\n    Continue your standing instruction/);
		assert.equal(monitor.lastSteer.mode, undefined);
		const fire = readMemberItems(h.memberOf("ag_03")!.dir).find((i) => i.subject.startsWith("[wake_nudge n2]"))!;
		assert.deepEqual([fire.kind, fire.urgent, fire.from], ["notice", true, { role: "Sova", workerId: "parent" }]);
		assert.equal((await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", delay: "5s" } })).ok, false, "at least 10s");
		assert.equal((await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", delay: "25h" } })).ok, false, "at most 24h");
		for (let i = 0; i < 5; i++) assert.equal((await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", delay: "1h" } })).ok, true);
		const sixth = await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", delay: "1h" } });
		assert.match(sixth.text, /Max 5 active nudges/);
		const notMonitor = await h.ask("ag_02", { type: "nudge", nudge: { action: "list" } });
		assert.equal(notMonitor.ok, false);
		assert.match(notMonitor.text, /the team monitor's tool/);
		// 30 fires with no teammate working stop further scheduling until a teammate works again.
		for (const t of h.timers.slice(-5)) t.fn();
		dev.status = "waiting";
		coordinator.status = "waiting";
		for (let i = 0; i < 30; i++) {
			const s = await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", delay: "10m" } });
			assert.equal(s.ok, true, `fire ${i}`);
			h.timers.at(-1)!.fn();
		}
		// Many fires wait at once: listed by subject (opened with team_inbox), every one in turn.
		await waitFor(() => readMemberItems(h.memberOf("ag_03")!.dir).some((i) => i.body.includes("Wake limit") && i.listedAt !== undefined), "the 30th fire listed");
		assert.match(readMemberItems(h.memberOf("ag_03")!.dir).find((i) => i.body.includes("Wake limit"))!.body, /Wake limit \(30 fires with no teammate working\) reached: do not schedule more nudges/);

		assert.match((await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", delay: "10m" } })).text, /Wake limit/);
		dev.status = "running";
		assert.equal((await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", delay: "10m" } })).ok, true, "a working teammate resets the count");
	} finally { await h.cleanup(); }
});

test("pending wake_nudges are kept in the mailbox on each change, and the next manager re-arms them", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	const mail = path.join(h.root, "mail");
	const kept = () => JSON.parse(fs.readFileSync(path.join(mail, "nudges.json"), "utf8"));
	let next: ReturnType<typeof coordinatedHarness> | undefined;
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", delay: "1h", reason: "next check" } });
		await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", delay: "2h", reason: "later" } });
		assert.deepEqual(kept().ag_03.active.map((n: any) => [n.id, n.reason]), [["n1", "next check"], ["n2", "later"]]);
		await h.ask("ag_03", { type: "nudge", nudge: { action: "cancel", id: "n2" } });
		assert.deepEqual(kept().ag_03.active.map((n: any) => n.id), ["n1"]);
		await h.close();
		assert.deepEqual(kept().ag_03.active.map((n: any) => n.id), ["n1"], "a closing manager keeps them");
		// The next manager on the same mailbox: n1 is armed again for the time left.
		next = coordinatedHarness();
		const again = harness(eventBus(), { mailboxRoot: mail, mailboxPollMs: 10, agentDir: next.agentDir, setTimer: (fn, ms) => { next!.timers.push({ fn, ms }); return { fn, ms } as any; } });
		await again.call("team_create", { name: "Other", objective: "o", members: [{ role: "dev", prompt: "p" }] });
		const armed = next.timers.find((t) => t.ms > 3_500_000 && t.ms <= 3_600_000);
		assert.ok(armed, `n1 re-armed (${next.timers.map((t) => t.ms).join(", ")})`);
		await again.close();
	} finally {
		fs.rmSync(h.root, { recursive: true, force: true });
		await next?.cleanup();
	}
});

test("team_succeed starts <role>-<n+1> on the same backend/model/effort; team_ready or the timeout retires the old member", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build", ownedPaths: ["src"], model: "test/model", effort: "low", tools: ["read"] }] });
		const coordinator = h.worker("ag_01"), dev = h.worker("ag_02");
		const handoffs = h.handoffs();
		const note = path.join(handoffs, "dev", "handover.md");
		const refused = await h.ask("ag_02", { type: "succeed", to: "dev" });
		assert.equal(refused.ok, false);
		assert.match(refused.text, /Only the team's coordinator can start a successor/);
		const r = await h.ask("ag_01", { type: "succeed", to: "dev" });
		assert.equal(r.ok, true, r.text);
		// N3: the old member writes its note first; nothing starts yet.
		assert.equal(r.text, `Handover started: dev (ag_02) was told to write its handover note at ${note} and end its turn. Its successor starts as soon as the note exists, or after 10 min at the latest; a message here names it then.`);
		assert.match(dev.lastSteer.message, new RegExp(`^\\[Handover from coordinator coordinator \\(ag_01\\), team_01\\]\\nYour context is running out and a successor will take over your work\\. Finish the step you are in, then write or update your handover note at ${esc(note)} .*do no new work, and end your turn\\. Your successor starts as soon as the note exists \\(at the latest in 10 min\\)\\. It inherits your assignment and every instruction the main thread gave you, including any still queued for you: do not start those`));
		assert.equal(dev.lastSteer.mode, "redirect", "N7: a redirect, ahead of anything queued");
		assert.equal(h.worker("ag_04"), undefined, "no successor before the note");
		assert.match((await h.ask("ag_01", { type: "succeed", to: "dev" })).text, /A successor for dev is already taking over/);
		dev.settle();
		await h.tick();
		assert.equal(h.worker("ag_04"), undefined, "a turn that ended without the note starts nothing");
		// Another seat's note (the coordinator's own folder, the only one it may write) and a file in the
		// team's directory itself never stand for dev's: only dev/handover.md starts dev's successor.
		h.writeNote("coordinator");
		fs.writeFileSync(path.join(handoffs, "dev.md"), "not dev's note");
		dev.status = "running";
		dev.settle();
		await h.tick();
		assert.equal(h.worker("ag_04"), undefined, "another seat's note starts no successor for dev");
		h.writeNote("dev");
		dev.status = "running";
		dev.settle();
		await h.tick();
		await assertItem(h, "ag_01", "handover", /^\[Handover in team_01: dev's note is written\]\nStarted dev-2 \(ag_04\) to succeed dev \(ag_02\) on pi\/test\/model\/low\. dev was told to brief it; it is retired when dev-2 calls team_ready, or after 10 min\.$/);
		const successor = h.worker("ag_04");
		assert.deepEqual([successor.name, successor.backend, successor.model, successor.effort, successor.tools, successor.wake], ["dev-2", "pi", "test/model", "low", ["read"], false]);
		assert.deepEqual([h.memberOf("ag_04")!.successorOf, h.memberOf("ag_04")!.coordinated, h.memberOf("ag_04")!.duty], ["dev", true, undefined]);
		assert.match(successor.task, new RegExp(`You succeed dev, whose context is running out\\. Start from its handover note at ${esc(note)}: continue from the state it records, do not redo steps it marks done`));
		assert.match(successor.task, /Your declared ownership: src/);
		assert.match(successor.task, /\[Your task\]\nContinue the work of dev \(ag_02\)[\s\S]*Call team_ready as soon as you have taken over/);
		assert.doesNotMatch(successor.task, /may be missing/, "the note was written first");
		assert.match(dev.lastSteer.message, new RegExp(`^\\[Handover from coordinator coordinator \\(ag_01\\), team_01\\]\\nYour successor dev-2 \\(ag_04\\) has started and is reading your handover note at ${esc(note)}\\. Stop any work in progress now\\. Your assignment and every instruction the main thread gave you, including any still queued for you, are dev-2's now: do not act on them; if one reaches you, reply only that dev-2 has it\\. Answer its team_msg questions`));
		assert.equal(h.timers.at(-1)!.ms, 600_000);
		const persisted = h.appended.filter((e) => e.customType === "subagents-team-v1").at(-1);
		assert.deepEqual([persisted.data.op, persisted.data.members[0].role, persisted.data.members[0].successorOf], ["add", "dev-2", "ag_02"], "contract: successorOf is the predecessor's worker ID");
		const again = await h.ask("ag_01", { type: "succeed", to: "dev" });
		assert.match(again.text, /A successor for dev is already taking over/);
		const stray = await h.ask("ag_03", { type: "ready" });
		assert.equal(stray.ok, false, "the monitor is nobody's successor");
		// N10: dev is mid-turn (it may be answering dev-2): team_ready retires it when that turn ends, not now.
		assert.equal(dev.status, "running");
		const ready = await h.ask("ag_04", { type: "ready" });
		assert.equal(ready.ok, true);
		assert.equal(ready.text, "dev (ag_02) is still in a turn (it may be answering you): it is retired as soon as that turn ends, or at the retire timeout. You now carry its work; its answer, if any, still reaches you.");
		await h.tick();
		assert.equal(dev.status, "running", "not cut off mid-turn");
		dev.settle();
		await h.tick();
		assert.equal(dev.status, "killed", "retired on confirmation, once its turn ended");
		let list = (await h.call("team_list")).content[0].text;
		assert.match(list, /orchestrator handover → ag_02 \(dev\): accepted-or-queued/);
		assert.match(list, /member retire → ag_02 \(dev\): accepted-or-queued/);
		// Succeeding a successor: dev-2 → dev-3. dev-2 never writes a note: the wait times out and dev-3
		// starts anyway, told the note may be missing; then the retire timeout retires dev-2.
		const r2 = await h.ask("ag_01", { type: "succeed", to: "dev-2" });
		assert.match(r2.text, /^Handover started: dev-2 \(ag_04\)/);
		h.timers.at(-1)!.fn();
		await h.tick();
		assert.match(h.worker("ag_05").task, /The note may be missing or incomplete: dev-2 had not written it 10 min after it was asked to\. If it is not there, ask dev-2 with team_msg for its state before you do anything else\./);
		await assertItem(h, "ag_01", "handover", /^\[Handover in team_01: timed out waiting for dev-2's note\]\nStarted dev-3 \(ag_05\) .* The note may be missing \(dev-2 had not written it 10 min after it was asked to\); the successor was told so\.$/);
		h.timers.at(-1)!.fn();
		await h.tick();
		assert.equal(h.worker("ag_04").status, "killed");
		list = (await h.call("team_list")).content[0].text;
		assert.match(list, /system retire → ag_04 \(dev-2\): accepted-or-queued/);
		assert.equal((await h.ask("ag_05", { type: "ready" })).ok, false, "a timed-out handover is over");
		const events = h.appended.filter((e) => e.customType === "subagents-team-event-v1").map((e) => [e.data.kind, e.data.role]);
		assert.deepEqual(events, [["handover", "dev"], ["retire", "dev"], ["handover", "dev-2"], ["retire", "dev-2"]]);
		// The coordinator can succeed itself: it writes its note and ends its turn, then the successor takes over routing.
		const self = await h.ask("ag_01", { type: "succeed", to: "coordinator" });
		assert.match(self.text, new RegExp(`^Handover started for you, coordinator \\(ag_01\\): Finish the step you are in, then write or update your handover note at ${esc(path.join(handoffs, "coordinator", "handover.md"))} `));
		h.writeNote("coordinator");
		coordinator.settle();
		await h.tick();
		const next = h.worker("ag_06");
		assert.equal(next.name, "coordinator-2");
		assert.deepEqual([h.memberOf("ag_06")!.duty, h.memberOf("ag_06")!.orchestrator, h.memberOf("ag_06")!.successorOf, next.wake], ["coordinator", true, "coordinator", true]);
		h.worker("ag_05").settle();
		await h.tick();
		await assertItem(h, "ag_06", "report", /Team report from dev-3 \(ag_05\), team_01: finished — routed to you as coordinator/);
		const old = await h.ask("ag_01", { type: "succeed", to: "dev-3" });
		assert.match(old.text, /coordinator-2 \(ag_06\) is this team's coordinator now; only it starts successors/);
		assert.notEqual(coordinator.status, "killed", "the old coordinator stays until its successor confirms");
		// The old member ends before writing its note: its successor starts at once, told the note may be missing.
		const qa = await h.call("team_add", { team: "Crew", members: [{ role: "qa", prompt: "Test it." }] });
		const qaId = qa.details.members[0].workerId;
		await h.ask("ag_06", { type: "succeed", to: "qa" });
		h.worker(qaId).settle(undefined, "killed");
		await h.tick();
		const qa2 = [...h.workers, ...h.created].find((w: any) => w.name === "qa-2");
		assert.ok(qa2, "started when its predecessor ended");
		assert.match(qa2.task, /The note may be missing or incomplete: qa ended without writing it\. If it is not there, work out the state from the files it owned/);
		assert.match(qa2.task, /qa has already ended: there is nobody to ask and no team_ready to call\./);
		// Succeeding a member that had already ended: at once, and told the note may be missing.
		const late = await h.ask("ag_06", { type: "succeed", to: "qa-2" });
		assert.equal(late.ok, true, late.text);
		qa2.settle(undefined, "killed");
		await h.tick();
		[...h.workers, ...h.created].find((w: any) => w.name === "qa-3").settle(undefined, "killed");
		await h.tick();
		const r3 = await h.ask("ag_06", { type: "succeed", to: "qa-3" });
		assert.match(r3.text, /^Started qa-4 .* qa-3 has already ended; the successor works from the handover note\. The note may be missing \(qa-3 had already ended without writing it\); the successor was told so\.\nqa-4: Routine implementation on pi\/test\/model\/high \(primary; subagent profile "Claude"\)\.$/);
	} finally { await h.cleanup(); }
});

test("N7: with main-thread follow-ups queued on the old member, its successor starts once the note exists, without a settle, and inherits them", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "Write f01..f06." }, { role: "qa", prompt: "Test it." }] });
		const coordinator = h.worker("ag_01"), dev = h.worker("ag_02");
		// e2e 3: a follow-up queued before team_succeed runs straight after the wrap-up turn, so dev never settles.
		await h.call("agent_steer", { id: "ag_02", message: "After f06, also write summary.txt.", mode: "followUp" });
		await h.ask("ag_01", { type: "succeed", to: "dev" });
		assert.equal(dev.lastSteer.mode, "redirect", "the handover instruction is a redirect: it lands ahead of the queued follow-up");
		assert.match(dev.lastSteer.message, /including any still queued for you: do not start those; if one reaches you, reply only that your successor has it\./);
		h.writeNote("dev");
		await h.tick();
		assert.equal(dev.status, "running", "dev never settled");
		const successor = h.worker("ag_05");
		assert.equal(successor?.name, "dev-2", "the gate opened on the note alone");
		await assertItem(h, "ag_01", "handover", /^\[Handover in team_01: dev's note is written\]\nStarted dev-2 \(ag_05\)/);
		assert.ok(!readMemberItems(h.memberOf("ag_01")!.dir).some((i) => i.kind === "handover" && /timed out/.test(i.body)));
		// N2: the queued follow-up is the successor's now; dev is told to leave it.
		assert.match(successor.task, /Instructions from the main thread to dev, oldest first [^\n]* They are binding and part of your assignment now[^\n]*\n- After f06, also write summary\.txt\.$/);
		assert.equal(dev.lastSteer.mode, "redirect", "the started notice is a redirect too");
		assert.match(dev.lastSteer.message, /Stop any work in progress now\. Your assignment and every instruction the main thread gave you, including any still queued for you, are dev-2's now: do not act on them/);
		// The coordinator is told the real reason in the other orders too, read from the note at that moment.
		await h.ask("ag_01", { type: "succeed", to: "qa" });
		h.writeNote("qa");
		h.worker("ag_03").settle(undefined, "killed"); // Ends before the next poll sees the note.
		await h.tick();
		await assertItem(h, "ag_01", "handover", /^\[Handover in team_01: qa ended after writing its note\]\nStarted qa-2 /);
		await h.ask("ag_01", { type: "succeed", to: "qa-2" });
		const timer = h.timers.at(-1)!;
		h.writeNote("qa-2");
		timer.fn(); // The timeout fires before the next poll sees the note.
		await h.tick();
		await assertItem(h, "ag_01", "handover", /^\[Handover in team_01: the wait ran out just as qa-2's note appeared\]\nStarted qa-3 /);
		assert.doesNotMatch((await assertItem(h, "ag_01", "handover", /Started qa-3 /)).body, /may be missing/);
	} finally { await h.cleanup(); }
});

test("with no Teams settings (a profile that configures none) every reader uses Sova's built-in values: the roster's thresholds, the usage pause, a monitor's successor's standing instruction", async () => {
	const h = coordinatedHarness(); // no legacy file: the seeded profile's Teams section is null
	try {
		await h.commands.get("team").handler("defaults", h.ctx);
		assert.equal(JSON.parse(fs.readFileSync(path.join(h.agentDir, "subagent-profiles.json"), "utf8")).profiles[0].teams, null, "the settings name no Teams section");
		fs.mkdirSync(path.join(h.agentDir, "cache"));
		const reset = new Date(Math.ceil((Date.now() + 3 * 3600_000) / 1000) * 1000).toISOString();
		fs.writeFileSync(path.join(h.agentDir, "cache", "usage-status.json"), JSON.stringify({
			fetchedAt: Date.now(), nextFetchAt: Date.now(), errors: {}, claude: { state: "ok", limits: [{ label: "5h", pct: 92, resetsAt: reset }] },
		}));
		// A member on Claude, so the team spends from a provider the cache reads.
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build", backend: "claude-code", model: "claude-sonnet-5-5" }] });
		const coordinator = h.worker("ag_01");
		// The roster gives the coordinator and the monitor the built-in thresholds, never "absent".
		for (const id of ["ag_01", "ag_03"]) {
			const roster = (await h.ask(id, { type: "roster" })).text;
			assert.match(roster, /Thresholds \(team defaults, read now\): wrap-up at 60% context · check every 10 min · usage pause when no login of a provider has headroom \(a non-weekly window at 90%, a 7d window at 100%\), resume 5 min after the reset/, id);
			assert.ok(roster.includes(`claude 5h: 92%, resets ${reset} — AT/OVER the 90% pause threshold`), roster);
			assert.doesNotMatch(roster, /absent|keep the thresholds in your assignment/i, id);
		}
		// The usage pause fires: the pause holds the claude window, so an early resume is refused.
		assert.equal((await h.ask("ag_03", { type: "message", to: "coordinator", message: "claude 5h at 92%", notice: "pause" })).ok, true);
		await waitFor(() => coordinator.lastSteer?.message.includes("PAUSE:"), "the pause notice listed");
		const early = await h.ask("ag_03", { type: "message", to: "coordinator", message: "resume", notice: "resume" });
		assert.equal(early.ok, false);
		assert.match(early.text, new RegExp(`^Resume refused: claude 5h paused this team and resets at ${esc(reset)}; resume is allowed from .* \\(the reset plus 5 min\\)`));
		// A monitor's successor keeps the standing instruction, with the built-in thresholds.
		const r = await h.ask("ag_01", { type: "succeed", to: "monitor" });
		assert.equal(r.ok, true, r.text);
		await waitFor(() => h.worker("ag_04"), "the monitor's successor");
		const next = h.worker("ag_04");
		assert.equal(next.name, "monitor-2");
		assert.deepEqual([h.memberOf("ag_04")!.duty, next.model, next.effort], ["monitor", "test/model", "high"], "still on the chat's own model");
		assert.match(next.task, /at or over 60% of its context window: team_msg it with notice "wrap-up"/);
		assert.match(next.task, /wake_nudge schedule delay "10m" and end your turn/);
		assert.match(next.task, /plus 5 min/);
	} finally { await h.cleanup(); }
});

test("N9: a resume notice is refused until the pausing window's reset plus the resume margin", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		fs.mkdirSync(path.join(h.agentDir, "cache"));
		const cache = (pct: number, resetsAt: string) => fs.writeFileSync(path.join(h.agentDir, "cache", "usage-status.json"), JSON.stringify({
			fetchedAt: Date.now(), nextFetchAt: Date.now(), errors: {}, claude: { state: "ok", limits: [{ label: "5h", pct, resetsAt }] },
		}));
		const reset = new Date(Math.ceil((Date.now() + 3 * 3600_000) / 1000) * 1000).toISOString();
		cache(92, reset);
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const coordinator = h.worker("ag_01");
		assert.match(h.worker("ag_03").task, /When woken after a pause: once that window's reset time plus 5 min has passed, team_msg coordinator with notice "resume"; otherwise schedule again\. The parent refuses a resume before then, and its refusal says when to try\./);
		assert.equal((await h.ask("ag_03", { type: "message", to: "coordinator", message: "claude 5h at 92%", notice: "pause" })).ok, true);
		await waitFor(() => coordinator.lastSteer?.message.includes("PAUSE:"), "the pause notice listed");
		const steers = coordinator.steerCount;
		// e2e 3: the monitor judged the time itself and resumed early, while the roster still said AT/OVER.
		const early = await h.ask("ag_03", { type: "message", to: "coordinator", message: "resume", notice: "resume" });
		assert.equal(early.ok, false);
		const from = new Date(Date.parse(reset) + 5 * 60_000).toISOString();
		assert.match(early.text, new RegExp(`^Resume refused: claude 5h paused this team and resets at ${esc(reset)}; resume is allowed from ${esc(from)} \\(the reset plus 5 min\\), in 3h\\d*m?\\. Schedule wake_nudge at that time and end your turn\\.$`));
		assert.equal(coordinator.steerCount, steers, "nothing was delivered");
		const kinds = () => h.appended.filter((e) => e.customType === "subagents-team-event-v1").map((e) => e.data.kind);
		assert.deepEqual(kinds(), ["pause"], "no resume event");
		// A fresh cache after the reset does not lift the hold early: the time does (margin 0 here, a reset 300ms away).
		fs.writeFileSync(path.join(h.agentDir, "team-defaults.json"), JSON.stringify({ ...DEFAULTS_FILE, monitor: { ...DEFAULTS_FILE.monitor, usage: { ...DEFAULTS_FILE.monitor.usage, resumeMarginMinutes: 0 } } }));
		assert.equal((await h.ask("ag_03", { type: "message", to: "coordinator", message: "still paused", notice: "resume" })).ok, false, "the hold is the pause-time window's, read with the margin now");
		const h2 = coordinatedHarness({ ...DEFAULTS_FILE, monitor: { ...DEFAULTS_FILE.monitor, usage: { ...DEFAULTS_FILE.monitor.usage, resumeMarginMinutes: 0 } } });
		try {
			fs.mkdirSync(path.join(h2.agentDir, "cache"));
			const soon = new Date(Date.now() + 300).toISOString();
			fs.writeFileSync(path.join(h2.agentDir, "cache", "usage-status.json"), JSON.stringify({
				fetchedAt: Date.now(), nextFetchAt: Date.now(), errors: {}, claude: { state: "ok", limits: [{ label: "5h", pct: 95, resetsAt: soon }] },
			}));
			await h2.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
			await h2.ask("ag_03", { type: "message", to: "coordinator", message: "pause", notice: "pause" });
			assert.match((await h2.ask("ag_03", { type: "message", to: "coordinator", message: "resume", notice: "resume" })).text, /^Resume refused: claude 5h/);
			await h2.tick(Math.max(0, Date.parse(soon) - Date.now()) + 50);
			const resumed = await h2.ask("ag_03", { type: "message", to: "coordinator", message: "resume", notice: "resume" });
			assert.equal(resumed.ok, true, resumed.text);
			await waitFor(() => h2.worker("ag_01").lastSteer?.message.includes("RESUME:"), "the resume notice listed");
			assert.match(h2.worker("ag_01").lastSteer.message, /^\[Team inbox: 1 new \(1 urgent\) — [^\n]*\]\n! i_\w+ notice from monitor — RESUME: resume\n/);
			// A pause with no window at or over the threshold holds nothing: resume is not delayed.
			fs.rmSync(path.join(h2.agentDir, "cache"), { recursive: true });
			await h2.ask("ag_03", { type: "message", to: "coordinator", message: "pause", notice: "pause" });
			assert.equal((await h2.ask("ag_03", { type: "message", to: "coordinator", message: "resume", notice: "resume" })).ok, true);
		} finally { await h2.cleanup(); }
	} finally { await h.cleanup(); }
});

test("with several Claude logins the roster marks nothing while one has 5h headroom, and a full pause holds until the soonest login frees", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		fs.mkdirSync(path.join(h.agentDir, "cache"));
		const at = (hours: number) => new Date(Math.ceil((Date.now() + hours * 3600_000) / 1000) * 1000).toISOString();
		const weekly = at(96), soonest = at(2), later = at(4);
		const login = (pct: number, resetsAt: string) => ({ state: "ok", limits: [{ label: "5h", pct, resetsAt }, { label: "7d", pct: 96, resetsAt: weekly }] });
		const cache = (other: number) => fs.writeFileSync(path.join(h.agentDir, "cache", "usage-status.json"), JSON.stringify({
			fetchedAt: Date.now(), nextFetchAt: Date.now(), errors: {},
			claude: login(95, later), claudeAccounts: { "l-b": { data: login(other, soonest), nextFetchAt: 0 } },
		}));
		cache(30);
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const roster = (await h.ask("ag_03", { type: "roster" })).text;
		assert.doesNotMatch(roster, /AT\/OVER/);
		assert.ok(roster.includes(`claude 7d [l-b]: 96%, resets ${weekly} (weekly, informational below 100%)`), roster);
		assert.ok(roster.includes("claude: headroom on 1 of 2 logins — not a reason to pause"), roster);
		cache(92);
		assert.ok((await h.ask("ag_03", { type: "roster" })).text.includes(`claude 5h [l-b]: 92%, resets ${soonest} — AT/OVER the 90% pause threshold`));
		await h.ask("ag_03", { type: "message", to: "coordinator", message: "pause", notice: "pause" });
		const early = await h.ask("ag_03", { type: "message", to: "coordinator", message: "resume", notice: "resume" });
		assert.match(early.text, new RegExp(`^Resume refused: claude 5h \\[l-b\\] paused this team and resets at ${esc(soonest)};`));
	} finally { await h.cleanup(); }
});

test("N10: team_ready while the predecessor is answering retires it when that turn ends, or at the retire timeout", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "counter", prompt: "count" }, { role: "writer", prompt: "write" }] });
		const events = () => h.appended.filter((e) => e.customType === "subagents-team-event-v1").map((e) => [e.data.kind, e.data.role, e.data.detail]);
		const counter = h.worker("ag_02");
		await h.ask("ag_01", { type: "succeed", to: "counter" });
		h.writeNote("counter");
		await h.tick();
		counter.settle();
		// e2e 3: counter-2 asked its predecessor, then called team_ready 5 s later, which aborted the answer.
		assert.equal((await h.ask("ag_05", { type: "message", to: "counter", message: "Which h-files are done?" })).ok, true);
		await waitFor(() => counter.status === "running", "the question listed to the idle predecessor");
		assert.match(counter.lastSteer.message, /- i_\w+ message from counter-2 — Which h-files are done\?/);
		assert.match((await h.ask("ag_05", { type: "ready" })).text, /^counter \(ag_02\) is still in a turn/);
		assert.match((await h.ask("ag_05", { type: "ready" })).text, /^counter \(ag_02\) is still in a turn/, "asking again changes nothing");
		await h.tick();
		assert.equal(counter.status, "running");
		assert.deepEqual(events().map((e) => e[0]), ["handover"], "no retirement yet");
		// Its turn ends by exiting: retired then, as confirmed, and its seat released.
		counter.exit();
		await h.tick();
		assert.deepEqual(events().at(-1), ["retire", "counter", "retired: successor counter-2 (ag_05) confirmed the takeover"]);
		assert.ok(h.appended.some((e) => e.customType === "subagents-team-v1" && e.data.op === "eject" && e.data.workerId === "ag_02"));
		// A predecessor that never ends its turn is still retired at the timeout.
		const writer = h.worker("ag_03");
		await h.ask("ag_01", { type: "succeed", to: "writer" });
		h.writeNote("writer");
		await h.tick();
		const retireTimer = h.timers.at(-1)!;
		assert.equal(retireTimer.ms, 600_000);
		assert.match((await h.ask("ag_06", { type: "ready" })).text, /^writer \(ag_03\) is still in a turn/);
		retireTimer.fn();
		await h.tick();
		assert.equal(writer.status, "killed");
		assert.deepEqual(events().at(-1), ["retire", "writer", "retired: handover to writer-2 (ag_06) timed out"]);
	} finally { await h.cleanup(); }
});

test("handovers eject automatically: a retired member and an ended member succeeded release their seats; team_eject refuses a member mid-handover", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }, { role: "qa", prompt: "test" }] });
		const ejects = () => h.appended.filter((e) => e.customType === "subagents-team-v1" && e.data.op === "eject").map((e) => [e.data.teamId, e.data.workerId]);
		const dev = h.worker("ag_02");
		// (c) The predecessor while its successor has not started.
		await h.ask("ag_01", { type: "succeed", to: "dev" });
		await assert.rejects(h.call("team_eject", { team: "Crew", member: "dev" }), /^Error: dev \(ag_02\) is mid-handover in team_01: its successor has not started yet \(it starts once the handover note at .*dev\/handover\.md exists, or at the handover timeout\); it is then retired and its seat released automatically\.$/);
		h.writeNote("dev");
		await h.tick();
		const successor = h.worker("ag_05");
		assert.equal(successor.name, "dev-2");
		// (c) Both sides of an unconfirmed handover, even once the successor itself has ended.
		await assert.rejects(h.call("team_eject", { team: "Crew", member: "dev" }), /dev \(ag_02\) is mid-handover in team_01: its successor dev-2 \(ag_05\) has not confirmed with team_ready yet; it is retired and its seat released automatically on team_ready or at the retire timeout\./);
		successor.settle(undefined, "error");
		await assert.rejects(h.call("team_eject", { team: "Crew", member: "dev-2" }), /dev-2 \(ag_05\) is mid-handover in team_01: it is taking over from dev \(ag_02\) and has not confirmed with team_ready yet; wait for that handover to finish/);
		assert.deepEqual(ejects(), []);
		// (a) The retire timeout kills dev and releases its seat, recorded as the system's.
		h.timers.at(-1)!.fn();
		await h.tick();
		assert.equal(dev.status, "killed");
		assert.deepEqual(ejects(), [["team_01", "ag_02"]]);
		let list = (await h.call("team_list")).content[0].text;
		assert.match(list, /system eject → ag_02 \(dev\): accepted-or-queued/);
		assert.match(list, /1 ejected/);
		// Once the handover is over, the ended successor is the operator's to eject again.
		await h.call("team_eject", { team: "Crew", member: "dev-2" });
		assert.deepEqual(ejects().at(-1), ["team_01", "ag_05"]);
		// (a) team_ready retires and ejects too.
		await h.ask("ag_01", { type: "succeed", to: "qa" });
		h.writeNote("qa");
		await h.tick();
		const qa2 = h.worker("ag_06");
		assert.equal(qa2.name, "qa-2");
		h.worker("ag_03").settle();
		assert.equal((await h.ask("ag_06", { type: "ready" })).ok, true);
		await h.tick();
		assert.equal(h.worker("ag_03").status, "killed");
		assert.deepEqual(ejects().at(-1), ["team_01", "ag_03"]);
		// (b) team_succeed on a member that has already ended: started at once, the ended one ejected.
		qa2.settle(undefined, "killed");
		await h.tick();
		const late = await h.ask("ag_01", { type: "succeed", to: "qa-2" });
		assert.match(late.text, /^Started qa-3 .* qa-2 has already ended; the successor works from the handover note\./);
		assert.deepEqual(ejects().at(-1), ["team_01", "ag_06"]);
		list = (await h.call("team_list")).content[0].text;
		assert.match(list, /system eject → ag_06 \(qa-2\): accepted-or-queued/);
		assert.match(list, /4 ejected/);
		// Each eject, the system's and the operator's alike, was persisted as one eject op.
		assert.equal(ejects().length, 4);
	} finally { await h.cleanup(); }
});

test("N8: inherited main-thread steers are the successor's binding assignment, in its task and wherever the coordinator reads them", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "counter", prompt: "Count lines." }] });
		const coordinator = h.worker("ag_01");
		assert.match(coordinator.task, /Never contradict an instruction the chat itself gave a member: a steer or message the chat sent a member is part of its assignment, and so is what a successor inherited from its predecessor; check team_roster before you tell a member what not to do\./);
		await h.call("agent_steer", { id: "ag_02", message: "Also write h01..h06.", mode: "followUp" });
		await h.ask("ag_01", { type: "succeed", to: "counter" });
		h.writeNote("counter");
		await h.tick();
		const successor = h.worker("ag_04");
		assert.equal(successor.name, "counter-2");
		// The successor: binding, from the main thread, and not to be given up when told otherwise.
		assert.match(successor.task, /\nInstructions from the main thread to counter, oldest first \(the newest may not have been started\)\. They are binding and part of your assignment now: they come from the main thread, not from the coordinator or a teammate, and nobody on the team can cancel them\. If anyone tells you one of them is not your work, it still is: reply that it came from the main thread and do it\.\n- Also write h01\.\.h06\.$/);
		assert.match(successor.task, /Its assignment and the main thread's instructions to it, quoted in your task, are yours now and binding\./);
		// The coordinator is pushed the list with the handover (e2e 3: it never called team_roster before countermanding).
		await assertItem(h, "ag_01", "handover", /^\[Handover in team_01: counter's note is written\]\nStarted counter-2 \(ag_04\) [^\n]*\nLater instructions from the main thread \(binding: part of counter-2's assignment, including any inherited from counter \(ag_02\); never tell counter-2 they are not its work\), newest last:\n> Also write h01\.\.h06\.\ncounter-2: Routine implementation on pi\/test\/model\/high \(primary; subagent profile "[^"]+"\)\.$/);
		assert.match((await h.ask("ag_01", { type: "roster" })).text, /ag_04 counter-2:\n {6}Kind of work: [^\n]+\n {6}\| Count lines\.\n {6}Later instructions from the main thread \(binding: part of counter-2's assignment, including any inherited from counter \(ag_02\); never tell counter-2 they are not its work\), newest last:\n {6}> Also write h01\.\.h06\./);
		// A coordinator's successor reads them in its header too.
		await h.ask("ag_01", { type: "succeed", to: "coordinator" });
		h.writeNote("coordinator");
		await h.tick();
		const next = h.worker("ag_05");
		assert.equal(next.name, "coordinator-2");
		assert.match(next.task, /- counter-2: none declared\n {2}Kind of work: [^\n]+\n {2}Assigned task \(from the main thread\):\n {2}\| Count lines\.\n {2}Later instructions from the main thread \(binding: part of counter-2's assignment; never tell counter-2 they are not its work\), newest last:\n {2}> Also write h01\.\.h06\.\n/);
	} finally { await h.cleanup(); }
});

test("the coordinator sees every teammate's assignment: in its header, in team_roster with the main thread's steers, and for members added later", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		const long = `Write the docs.\n${"d".repeat(2000)}`;
		const r = await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "Write c.txt with the parser notes.", ownedPaths: ["src"] }, { role: "writer", prompt: long }] });
		const text = r.content[0].text;
		// O7: a coordinated team's result names where questions go instead of the generic paragraph.
		assert.doesNotMatch(text, /questions arrive here as team-question messages/);
		assert.match(text, /their team_ask questions go to the coordinator, not to you: only the coordinator's team_ask .* and team_report \(informational\) reach the main thread/);
		// Q6: never stop the coordinator or the monitor while a member works.
		assert.match(text, /Do not stop \(agent_kill\) the coordinator or the monitor while any member is still working: .* Once no member is working, stopping them is fine\./);
		assert.ok(h.tools.get("team_create").promptGuidelines.some((g: string) => /Never stop a team's coordinator or monitor while any of its members is still working/.test(g)));
		// N6: team_list says the same, not "questions arrive here".
		const listed = (await h.call("team_list")).content[0].text;
		assert.doesNotMatch(listed, /questions arrive here/);
		assert.match(listed, /their team_ask questions go to the coordinator, not to you/);
		assert.match(listed, /Coordinated \(team defaults\): members report to the coordinator; only it reaches you\. Do not stop \(agent_kill\) the coordinator or the monitor while any member is still working/);
		const coordinator = h.worker("ag_01"), dev = h.worker("ag_02"), monitor = h.worker("ag_03");
		// B1: the header quotes each teammate's task; long ones are cut with a marker.
		assert.match(coordinator.task, /- dev: src\n {2}Kind of work: [^\n]+\n {2}Assigned task \(from the main thread\):\n {2}\| Write c\.txt with the parser notes\.\n- writer: none declared\n {2}Kind of work: [^\n]+\n {2}Assigned task \(from the main thread\):\n {2}\| Write the docs\.\n {2}| d{1484}\n {2}\| \[… 516 more chars; ask writer with team_msg for the rest\]\n- monitor \(monitor\): none declared\n/);
		assert.match(coordinator.task, /Never contradict an instruction the chat itself gave a member: a steer or message the chat sent a member is part of its assignment, and so is what a successor inherited from its predecessor; check team_roster before you tell a member what not to do\./);
		assert.match(coordinator.task, /\[Your task\]\nCoordinate this team toward the objective\. Follow the briefing instructions above, then end your turn: teammates' reports and questions and the chat's answers arrive here as new messages\./);
		// O1 and O3 in the coordinator's standing text.
		assert.match(coordinator.task, /When the monitor flags a member over its context threshold and that member's assigned work is not verifiably finished, call team_succeed \{ role \}.*Decline only if the member has already completed its assigned task\./);
		assert.match(coordinator.task, /On a monitor "pause" notice: .*report the pause to the operator with team_report .* On "resume": restart them with team_steer and report the resume with team_report\./);
		assert.doesNotMatch(dev.task, /Assigned task/, "only the coordinator is shown teammates' tasks");
		assert.doesNotMatch(monitor.task, /Assigned task/);
		// The main thread's steers are kept as assignments; the roster shows them to the coordinator only.
		await h.call("agent_steer", { id: "ag_02", message: "Also read CLAUDE.md\nand summarise it.", mode: "followUp" });
		const roster = (await h.ask("ag_01", { type: "roster" })).text;
		assert.match(roster, /Assignments from the main thread \(the work you route; never replace or cancel it\):\n {4}ag_02 dev:\n {6}Kind of work: [^\n]+\n {6}\| Write c\.txt with the parser notes\.\n {6}Later instructions from the main thread \(binding: part of dev's assignment; never tell dev they are not its work\), newest last:\n {6}> Also read CLAUDE\.md and summarise it\.\n {4}ag_03 writer:\n {6}Kind of work: [^\n]+\n {6}\| Write the docs\./);
		assert.doesNotMatch((await h.ask("ag_04", { type: "roster" })).text, /Assignments from the main thread/);
		const coordinatorSteers = await h.ask("ag_01", { type: "steer", to: "dev", message: "focus" });
		assert.equal(coordinatorSteers.ok, true);
		assert.doesNotMatch((await h.ask("ag_01", { type: "roster" })).text, /> focus/, "the coordinator's own steers are not the main thread's");
		// team_add: the coordinator is told, with the new member's task, and the roster lists it.
		const added = await h.call("team_add", { team: "Crew", members: [{ role: "qa", prompt: "Test the parser." }] });
		assert.match(added.content[0].text, /Queued for coordinator coordinator \(ag_01\): item i_\w+, naming the new member\(s\) and their assignments\./);
		const change = await assertItem(h, "ag_01", "notice", /^\[Team change from the main thread, team_01: 1 member\(s\) added — their assignments are legitimate work for you to route, not to replace\]\n- qa \(ag_05\), owns: none declared\n {2}Kind of work: [^\n]+\n {2}\| Test the parser\.\nteam_roster lists every assignment\.$/);
		assert.deepEqual([change.from, change.subject], [{ role: "main thread", workerId: "parent" }, "1 member(s) added: qa"]);
		assert.match((await h.ask("ag_01", { type: "roster" })).text, /ag_05 qa:\n {6}Kind of work: [^\n]+\n {6}\| Test the parser\./);
		// N2: a successor carries its predecessor's assignment AND every main-thread steer, in its own
		// task and in the coordinator's view (e2e: a follow-up was lost across a succession).
		await h.call("agent_steer", { id: "ag_02", message: "After c.txt, also write summary.txt.", mode: "followUp" });
		await h.ask("ag_01", { type: "succeed", to: "dev" });
		h.writeNote("dev");
		dev.settle();
		await h.tick();
		const successor = h.worker("ag_06");
		assert.match(successor.task, /\[Your task\]\nContinue the work of dev \(ag_02\)[\s\S]*\n\nIts assignment from the main thread:\nWrite c\.txt with the parser notes\.\n\nInstructions\ from\ the\ main\ thread\ to\ dev,\ oldest\ first\ \(the\ newest\ may\ not\ have\ been\ started\)\.\ They\ are\ binding\ and\ part\ of\ your\ assignment\ now:\ they\ come\ from\ the\ main\ thread,\ not\ from\ the\ coordinator\ or\ a\ teammate,\ and\ nobody\ on\ the\ team\ can\ cancel\ them\.\ If\ anyone\ tells\ you\ one\ of\ them\ is\ not\ your\ work,\ it\ still\ is:\ reply\ that\ it\ came\ from\ the\ main\ thread\ and\ do\ it\.\n- Also read CLAUDE\.md\n {2}and summarise it\.\n- After c\.txt, also write summary\.txt\.$/);
		assert.match((await h.ask("ag_01", { type: "roster" })).text, /ag_06 dev-2:\n {6}Kind of work: [^\n]+\n {6}\| Write c\.txt with the parser notes\.\n {6}Later instructions from the main thread \(binding: part of dev-2's assignment, including any inherited from dev \(ag_02\); never tell dev-2 they are not its work\), newest last:\n {6}> Also read CLAUDE\.md and summarise it\.\n {6}> After c\.txt, also write summary\.txt\./);
		// Persisted for a reload: the task, every steer, and the successor's inheritance.
		assert.deepEqual(h.appended.filter((e) => e.customType === "subagents-team-assignment-v1").map((e) => [e.data.workerId, e.data.op]), [
			["ag_02", "task"], ["ag_03", "task"], ["ag_02", "steer"], ["ag_05", "task"], ["ag_02", "steer"], ["ag_06", "task"], ["ag_06", "inherit"],
		]);
		// A coordinator's successor is shown every assignment in its header too.
		await h.ask("ag_01", { type: "succeed", to: "coordinator" });
		h.writeNote("coordinator");
		coordinator.settle();
		await h.tick();
		assert.match(h.worker("ag_07").task, /- dev-2: src\n {2}Kind of work: [^\n]+\n {2}Assigned task \(from the main thread\):\n {2}\| Write c\.txt with the parser notes\./);
		assert.match(h.worker("ag_07").task, /- qa: none declared\n {2}Kind of work: [^\n]+\n {2}Assigned task \(from the main thread\):\n {2}\| Test the parser\./);
	} finally { await h.cleanup(); }
});

test("a monitor's successor: the monitor task, team_ready on both backends, and a handover by team_msg with no note", async () => {
	for (const backend of ["claude-code", "pi"] as const) {
		const file = { ...DEFAULTS_FILE, monitor: { ...DEFAULTS_FILE.monitor, primary: backend === "pi" ? { backend: "pi", model: "test/model", effort: "low" } : DEFAULTS_FILE.monitor.primary } };
		const h = coordinatedHarness(file);
		try {
			await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
			const old = h.worker("ag_03");
			const r = await h.ask("ag_01", { type: "succeed", to: "monitor" });
			assert.equal(r.ok, true, r.text);
			const next = h.worker("ag_04");
			assert.equal(next.backend, "pi", "a claude-code monitor is a pi worker on the provider");
			if (backend === "claude-code") assert.match(next.model, /^claude-code-cli\//);
			const me = h.memberOf("ag_04")!;
			assert.deepEqual([me.duty, me.successorOf], ["monitor", "monitor"]);
			// B2: the successor monitor really has team_ready (the list member.ts serves).
			assert.ok(memberToolNames(me).includes("team_ready"), `${backend}: team_ready`);
			assert.deepEqual(next.tools, [], "still no built-in tools");
			// B4: the monitor's task, not a worker's.
			assert.match(next.task, /\[Your task\]\nYou take over from the monitor monitor \(ag_03\)\. .*call team_ready once you have taken over, then: Run your standing instruction now: call team_roster once/);
			assert.doesNotMatch(next.task, /Continue the work of/);
			// B3: no note anywhere in the monitor handover.
			assert.doesNotMatch(next.task, /handover note at|handover note path/);
			assert.match(next.task, /You succeed the monitor monitor\. It has no handover note: it briefs you over team_msg\./);
			assert.match(old.lastSteer.message, /^\[Handover from coordinator coordinator \(ag_01\), team_01\]\nYour successor monitor-2 \(ag_04\) is starting\. You have no handover note: brief it with team_msg now/);
			assert.doesNotMatch(old.lastSteer.message, /Finish or update that note|will read your handover note/);
			old.settle();
			const ready = await h.ask("ag_04", { type: "ready" });
			assert.equal(ready.ok, true, ready.text);
			assert.match(ready.text, /is being retired; you now carry its work\.$/, "a settled predecessor is retired at once");
			await h.tick();
			assert.equal(old.status, "killed", `${backend}: retired on team_ready, not at the timeout`);
		} finally { await h.cleanup(); }
	}
});

test("an idle team holds the monitor's checks until a teammate works again; a paused team's resume check still fires", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const coordinator = h.worker("ag_01"), dev = h.worker("ag_02"), monitor = h.worker("ag_03");
		dev.status = "waiting";
		coordinator.status = "waiting";
		monitor.lastSteer = undefined;
		await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", delay: "10m", reason: "next check" } });
		h.timers.at(-1)!.fn();
		await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", delay: "10m", reason: "later check" } });
		h.timers.at(-1)!.fn();
		await h.tick(150);
		assert.equal(monitor.lastSteer, undefined, "nobody is working: no monitor turn");
		assert.match((await h.ask("ag_03", { type: "nudge", nudge: { action: "list" } })).text, /^n1 held: came due while no teammate was working; delivered when one starts: next check$/, "later fires collapse into the held one");
		// A teammate starts working (the main thread steers it): the held check goes out.
		await h.call("agent_steer", { id: "ag_02", message: "more work" });
		await h.tick(150);
		assert.match(monitor.lastSteer.message, /^\[Team inbox: 1 new \(1 urgent\) [^\n]*\n! i_\w+ notice from Sova — \[wake_nudge n1\] next check\n    \[wake_nudge n1\] Scheduled wakeup fired \(set \d+s ago\); held while no teammate was working, delivered now that one is\.\n    Reason: next check\n    Continue your standing instruction/);
		assert.equal((await h.ask("ag_03", { type: "nudge", nudge: { action: "list" } })).text, "No pending nudges.");
		// A worker state change alone (no steer) releases a held check too.
		dev.status = "waiting";
		monitor.lastSteer = undefined;
		await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", delay: "10m" } });
		h.timers.at(-1)!.fn();
		await h.tick(150);
		assert.equal(monitor.lastSteer, undefined);
		dev.status = "running";
		dev.change();
		await h.tick(150);
		assert.match(monitor.lastSteer?.message ?? "", /\n! i_\w+ notice from Sova — \[wake_nudge n3\] scheduled wakeup fired\n/);
		// Paused: everyone idle, yet the resume check fires on time.
		dev.status = "waiting";
		await h.ask("ag_03", { type: "message", to: "coordinator", message: "zai 5h at 95%", notice: "pause" });
		coordinator.status = "waiting";
		monitor.lastSteer = undefined;
		await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", delay: "30m", reason: "resume check" } });
		h.timers.at(-1)!.fn();
		await waitFor(() => monitor.lastSteer?.message.includes("[wake_nudge n4]"), "the paused team's resume check");
		assert.match(monitor.lastSteer?.message ?? "", /\n    \[wake_nudge n4\] Scheduled wakeup fired \(set \d+s ago\)\.\n    Reason: resume check/);
		// After resume, an idle team is held again.
		await h.ask("ag_03", { type: "message", to: "coordinator", message: "window reset", notice: "resume" });
		coordinator.status = "waiting";
		monitor.lastSteer = undefined;
		await h.ask("ag_03", { type: "nudge", nudge: { action: "schedule", delay: "10m" } });
		h.timers.at(-1)!.fn();
		await h.tick(150);
		assert.equal(monitor.lastSteer, undefined);
		assert.equal((await h.ask("ag_03", { type: "nudge", nudge: { action: "cancel", id: "n5" } })).text, "Cancelled n5.", "a held check can be cancelled");
	} finally { await h.cleanup(); }
});

/** The four routes these tests give "My setup": each kind on a model of its own, so a result shows which route ran. */
const KIND_ROUTES = {
	planning: { primary: { backend: "pi", model: "test/plan", effort: "high" }, fallback: null },
	investigation: { primary: { backend: "pi", model: "test/look", effort: "low" }, fallback: { backend: "pi", model: "test/model", effort: "medium" } },
	routine: { primary: { backend: "pi", model: "test/fast", effort: "low" }, fallback: { backend: "pi", model: "test/model", effort: "medium" } },
	complex: { primary: { backend: "pi", model: "test/deep", effort: "xhigh" }, fallback: null },
};
/** A coordinated harness on "My setup" with KIND_ROUTES (or `routes`), whose registry knows every test/* model but test/nope. */
async function kindsHarness(routes: Record<string, unknown> = {}, policyFile?: string) {
	const h = coordinatedHarness(DEFAULTS_FILE, policyFile ? { policyFile } : {});
	h.ctx.modelRegistry.find = (p: string, m: string) => (p === "test" && m !== "nope" ? { provider: p, id: m } : undefined);
	const libPath = path.join(h.agentDir, "subagent-profiles.json");
	const lib = JSON.parse(fs.readFileSync(libPath, "utf8"));
	const setRoutes = (r: Record<string, unknown>) => {
		lib.profiles[0].delegate = { ...KIND_ROUTES, ...r };
		fs.writeFileSync(libPath, JSON.stringify(lib));
	};
	setRoutes(routes);
	const records = () => h.appended.filter((e) => e.customType === "subagents-team-v1" && e.data.op !== "eject").flatMap((e) => e.data.members);
	const recOf = (id: string) => records().find((m: any) => m.workerId === id);
	const named = (role: string) => [...h.workers, ...h.created].find((w: any) => w.name === role);
	/** Start `role`'s successor through its coordinator, as team_succeed does, and return the coordinator's handover item. */
	const succeed = async (role: string) => {
		const r = await h.ask("ag_01", { type: "succeed", to: role });
		assert.equal(r.ok, true, r.text);
		h.writeNote(role);
		const old = named(role);
		old.status = "running";
		old.settle();
		await h.tick();
		return (await assertItem(h, "ag_01", "handover", new RegExp(`Started ${esc(role)}-2 `))).body;
	};
	return { ...h, setRoutes, recOf, named, succeed };
}

test("member kinds: each member runs on its kind's route from the chat's profile, the result says which, and the kind is recorded", async () => {
	const h = await kindsHarness();
	try {
		const created = (await h.callRaw("team_create", {
			name: "Crew", objective: "Ship",
			members: [{ role: "dev", prompt: "build", kind: "routine" }, { role: "arch", prompt: "design", kind: "Complex implementation" }],
		})).content[0].text;
		assert.match(created, /^dev: Routine implementation on pi\/test\/fast\/low \(primary; subagent profile "Claude"\)\.$/m);
		assert.match(created, /^arch: Complex implementation on pi\/test\/deep\/xhigh \(primary; subagent profile "Claude"\)\.$/m, "a kind's label is read as the kind");
		assert.deepEqual([h.named("dev").model, h.named("dev").effort], ["test/fast", "low"]);
		assert.deepEqual([h.named("arch").model, h.named("arch").effort], ["test/deep", "xhigh"]);
		assert.deepEqual([h.recOf(h.named("dev").id).kind, h.recOf(h.named("dev").id).modelOverride], ["routine", {}], "the kind is recorded, the routed tuple is no explicit choice");
		assert.equal(h.recOf(h.named("arch").id).kind, "complex");
		// team_add reads the profile as it is now.
		h.setRoutes({ routine: { primary: { backend: "pi", model: "test/quick", effort: "minimal" }, fallback: null } });
		const added = (await h.callRaw("team_add", { team: "Crew", members: [{ role: "docs", prompt: "write", kind: "routine" }] })).content[0].text;
		assert.match(added, /^docs: Routine implementation on pi\/test\/quick\/minimal \(primary; /m);
		assert.equal(h.named("docs").model, "test/quick");
	} finally { await h.cleanup(); }
});

test("member kinds: a kind whose primary can't run uses its fallback and says so; neither → nothing starts and the chat is told to ask the user", async () => {
	const h = await kindsHarness({ routine: { primary: { backend: "pi", model: "test/nope", effort: "low" }, fallback: { backend: "pi", model: "test/model", effort: "medium" } } });
	try {
		const created = (await h.callRaw("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build", kind: "routine" }] })).content[0].text;
		assert.match(created, /^dev: Routine implementation on pi\/test\/model\/medium \(fallback; primary pi\/test\/nope\/low can't run: unknown model test\/nope in this session's registry; subagent profile "Claude"\)\.$/m);
		assert.deepEqual([h.named("dev").model, h.named("dev").effort], ["test/model", "medium"]);
		// Neither can run: refused before any worker starts, never the chat's own model.
		h.setRoutes({ complex: { primary: { backend: "pi", model: "test/nope", effort: "high" }, fallback: null } });
		const before = h.workers.length;
		const refused = await h.callRaw("team_create", { name: "Two", objective: "o", members: [{ role: "ok", prompt: "p", kind: "routine" }, { role: "hard", prompt: "p", kind: "complex" }] }).then(() => "", (e: Error) => e.message);
		assert.match(refused, /^Team not created: hard's kind Complex implementation can't run here \(primary pi\/test\/nope\/high: unknown model test\/nope in this session's registry; fallback: no fallback is set\)\. Ask the user which model to use for it, then name that model on the member\.$/);
		assert.equal(h.workers.length, before, "no worker started, the coordinator and monitor included");
		assert.equal(h.appended.filter((e) => e.customType === "subagents-team-v1").length, 1, "only the first team was recorded");
	} finally { await h.cleanup(); }
});

test("member kinds: a denial the model settings word as a sentence reads as one clause in the member's line, never \".;\"", async () => {
	const policyDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-kind-policy-"));
	const policyFile = path.join(policyDir, "policy.json");
	fs.writeFileSync(policyFile, JSON.stringify({ version: 1, disabledProviders: [], disabledModels: ["test/fast"] }));
	const h = await kindsHarness({}, policyFile);
	try {
		const created = (await h.callRaw("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build", kind: "routine" }] })).content[0].text;
		const line = created.split("\n").find((l: string) => l.startsWith("dev: "));
		// A turned-off primary is never named to the agent: its rule alone.
		assert.match(line, /^dev: Routine implementation on pi\/test\/model\/medium \(fallback; its primary is turned off for subagents in the user's model settings; subagent profile "Claude"\)\.$/);
		assert.doesNotMatch(created, /\.;/);
		assert.doesNotMatch(created, /test\/fast/, "the turned-off model is never named");
		h.setRoutes({ complex: { primary: { backend: "pi", model: "test/fast", effort: "high" }, fallback: null } });
		const refused = await h.callRaw("team_add", { team: "Crew", members: [{ role: "hard", prompt: "p", kind: "complex" }] }).then(() => "", (e: Error) => e.message);
		assert.match(refused, /^Members not added: hard's kind Complex implementation can't run here \(its primary is turned off for subagents in the user's model settings; fallback: no fallback is set\)\. Ask the user/);
		assert.doesNotMatch(refused, /test\/fast/);
		// A turned-off fallback reads as none: the kind on its primary says no fallback, and with the primary out too it is refused as if none were set.
		h.setRoutes({ complex: { primary: { backend: "pi", model: "test/nope", effort: "high" }, fallback: { backend: "pi", model: "test/fast", effort: "high" } } });
		const noFallback = await h.callRaw("team_add", { team: "Crew", members: [{ role: "hard", prompt: "p", kind: "complex" }] }).then(() => "", (e: Error) => e.message);
		assert.match(noFallback, /^Members not added: hard's kind Complex implementation can't run here \(primary pi\/test\/nope\/high: unknown model test\/nope in this session's registry; fallback: no fallback is set\)\. Ask the user/);
		assert.doesNotMatch(noFallback, /test\/fast/);
	} finally { await h.cleanup(); fs.rmSync(policyDir, { recursive: true, force: true }); }
});

test("the /team planning text never names a model the user's settings turned off: a primary by its rule, a fallback as none", async () => {
	const policyDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-plan-policy-"));
	const policyFile = path.join(policyDir, "policy.json");
	// Routine's primary and every test/model fallback off; the monitor's primary (no fallback) off.
	fs.writeFileSync(policyFile, JSON.stringify({ version: 1, disabledProviders: [], disabledModels: ["test/fast", "test/model", "claude-code/claude-haiku-4-5"] }));
	const h = await kindsHarness({}, policyFile);
	try {
		await h.commands.get("team").handler("ship the parser", h.ctx);
		const text: string = h.messages.at(-1)[0].content;
		assert.match(text, /the monitor "monitor" on this chat's own model \(its primary is turned off for subagents in the user's model settings, and no fallback is set\)/);
		assert.match(text, /the coordinator "coordinator" on claude-code\/claude-opus-5-5\/medium and/, "an allowed primary is named as before");
		assert.match(text, /^ {2}- routine \(Routine implementation\): its primary is turned off for subagents in the user's model settings, no fallback$/m);
		assert.match(text, /^ {2}- investigation \(Investigation\): pi\/test\/look\/low, no fallback; told not to edit$/m, "a turned-off fallback reads as none");
		assert.match(text, /^ {2}- complex \(Complex implementation\): pi\/test\/deep\/xhigh, no fallback$/m);
		for (const off of ["test/fast", "test/model", "claude-haiku-4-5"]) assert.ok(!text.includes(off), `the planning text names ${off}`);
	} finally { await h.cleanup(); fs.rmSync(policyDir, { recursive: true, force: true }); }
});

test("member kinds: under any helper profile a member with neither a kind nor a model is refused before anything starts; with none it runs on the chat's model", async () => {
	const h = await kindsHarness();
	try {
		const refused = await h.callRaw("team_create", {
			name: "Crew", objective: "Ship",
			members: [{ role: "builder", prompt: "build" }, { role: "ok", prompt: "p", kind: "routine" }, { role: "tester", prompt: "test" }],
		}).then(() => "", (e: Error) => e.message);
		assert.equal(refused, "members[0] (builder) needs a kind: planning, investigation, routine or complex (or a model you were given). members[2] (tester) needs a kind: planning, investigation, routine or complex (or a model you were given).");
		assert.equal(h.workers.length, 0, "nothing started");
		assert.equal(h.appended.filter((e) => e.customType === "subagents-team-v1").length, 0);
		// An unknown kind is refused by name too.
		const bad = await h.callRaw("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "p", kind: "quick" }] }).then(() => "", (e: Error) => e.message);
		assert.match(bad, /^members\[0\] \(dev\): kind must be one of planning, investigation, routine or complex \(got "quick"\)\.$/);
		// team_add refuses the same way, before the team's seats or members are touched.
		await h.callRaw("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "p", kind: "routine" }] });
		const n = h.workers.length;
		const addRefused = await h.callRaw("team_add", { team: "Crew", members: [{ role: "late", prompt: "p" }] }).then(() => "", (e: Error) => e.message);
		assert.match(addRefused, /^members\[0\] \(late\) needs a kind: /);
		assert.equal(h.workers.length, n);
		// With no helper profile nothing routes: no kind is needed, and the member runs on the chat's own model.
		fs.writeFileSync(path.join(h.agentDir, "subagent-profiles-default.json"), JSON.stringify({ version: 1, default: "off" }));
		const off = (await h.callRaw("team_add", { team: "Crew", members: [{ role: "free", prompt: "p" }, { role: "kinded", prompt: "p", kind: "complex" }] })).content[0].text;
		assert.match(off, /^free: no profile routes it \(this chat has no helper profile\); on this chat's own model\.$/m);
		assert.match(off, /^kinded \(Complex implementation\): no profile routes it \(this chat has no helper profile\); on this chat's own model\.$/m);
		assert.equal(h.named("kinded").model, "test/model", "Off: the kind routes nothing");
	} finally { await h.cleanup(); }
});

test("member kinds: a model named for the member wins; then its kind; then the team's defaults.model, which covers members on its backend with no kind", async () => {
	const h = await kindsHarness();
	try {
		const created = (await h.callRaw("team_create", {
			name: "Crew", objective: "Ship", defaults: { model: "test/team", effort: "high" },
			members: [
				{ role: "own", prompt: "p", kind: "routine", model: "test/mine", effort: "minimal" },
				{ role: "kinded", prompt: "p", kind: "routine" },
				{ role: "teamwide", prompt: "p" },
				{ role: "tuned", prompt: "p", kind: "routine", effort: "xhigh" },
			],
		})).content[0].text;
		assert.deepEqual([h.named("own").model, h.named("own").effort], ["test/mine", "minimal"], "the member's own model");
		assert.match(created, /^own \(Routine implementation\): on pi\/test\/mine\/minimal \(the model named for it\)\.$/m);
		assert.deepEqual([h.named("kinded").model, h.named("kinded").effort], ["test/fast", "low"], "the kind's route beats the team-wide model and effort");
		assert.deepEqual([h.named("teamwide").model, h.named("teamwide").effort], ["test/team", "high"], "no kind: the team's defaults.model");
		assert.match(created, /^teamwide: on pi\/test\/team \(the team's defaults\.model\)\.$/m);
		assert.deepEqual([h.named("tuned").model, h.named("tuned").effort], ["test/fast", "xhigh"], "an effort alone overrides only the effort");
		assert.match(created, /^tuned: Routine implementation on pi\/test\/fast\/xhigh \(primary; effort named for it; /m);
		assert.deepEqual(h.recOf(h.named("tuned").id).modelOverride, { effort: "xhigh" }, "the explicit effort is kept for its successor");
		// A backend contradicting the kind's route is refused, never ignored; defaults may not carry a kind.
		const contra = await h.callRaw("team_add", { team: "Crew", members: [{ role: "cc", prompt: "p", kind: "routine", backend: "claude-code" }] }).then(() => "", (e: Error) => e.message);
		assert.match(contra, /^Members not added: members\[0\] \(cc\) names backend claude-code, but its kind Routine implementation runs on pi\/test\/fast\/low\. Leave backend out, or name a model for it\.$/);
		const kindDefault = await h.callRaw("team_create", { name: "Two", objective: "o", defaults: { kind: "routine" }, members: [{ role: "x", prompt: "p", kind: "routine" }] }).then(() => "", (e: Error) => e.message);
		assert.match(kindDefault, /^Unsupported team default kind; .* Put kind on each member that needs it\.$/);
	} finally { await h.cleanup(); }
});

test("member kinds: a member routed by its kind takes nothing from the team's defaults: no effort when its route names none, no backendOptions; its own effort and options still count", async () => {
	// At the member's spec: a kind route with no effort (a parsed route always names one, so it is built here) and defaults.effort "high".
	const { resolveMemberSpec } = await import("./teams.ts");
	const defaults = { backend: "claude-code", effort: "high", backendOptions: { team: 1 } };
	const routed = resolveMemberSpec({ role: "r", prompt: "p", backend: "claude-code", model: "sonnet", kind: "routine", kindRouted: true }, "r", "p", defaults);
	assert.equal(routed.effort, undefined, "the route names no effort, and defaults.effort is the team-wide choice its kind outranks");
	assert.equal(routed.backendOptions, undefined, "no backendOptions from the team's defaults");
	const own = resolveMemberSpec({ role: "o", prompt: "p", backend: "claude-code", model: "sonnet", kind: "routine", kindRouted: true, effort: "low", backendOptions: { mine: 2 } }, "o", "p", defaults);
	assert.deepEqual([own.effort, own.backendOptions], ["low", { mine: 2 }], "the member's own effort and options count");
	const named = resolveMemberSpec({ role: "n", prompt: "p", backend: "claude-code", model: "sonnet" }, "n", "p", defaults);
	assert.deepEqual([named.effort, named.backendOptions], ["high", { team: 1 }], "a member not routed by a kind: the team's defaults as before");
	// Through team_create: the kind-routed member is marked so, a member with a model named is not and still takes defaults.effort.
	const h = await kindsHarness();
	try {
		await h.callRaw("team_create", { name: "Crew", objective: "Ship", defaults: { effort: "high" }, members: [{ role: "kinded", prompt: "p", kind: "routine" }, { role: "plain", prompt: "p", model: "test/mine" }] });
		assert.deepEqual([h.named("kinded").model, h.named("kinded").effort], ["test/fast", "low"], "the route's own effort");
		assert.equal(h.named("plain").effort, "high");
		// Its successor is routed by its kind again, and so takes nothing from the team's defaults either.
		h.setRoutes({ routine: { primary: { backend: "pi", model: "test/quick", effort: "minimal" }, fallback: null } });
		await h.succeed("kinded");
		assert.deepEqual([h.named("kinded-2").model, h.named("kinded-2").effort], ["test/quick", "minimal"]);
	} finally { await h.cleanup(); }
});

test("member kinds: Planning & specs and Investigation members are told not to edit, and so is a successor of one; the implementation kinds are not", async () => {
	const h = await kindsHarness();
	try {
		await h.callRaw("team_create", {
			name: "Crew", objective: "Ship",
			members: [{ role: "scout", prompt: "find the leak", kind: "investigation" }, { role: "planner", prompt: "plan it", kind: "planning" }, { role: "dev", prompt: "fix it", kind: "routine" }],
		});
		const noEdit = /Your work kind is (Investigation|Planning & specs): do not edit, create or delete project files\./;
		assert.match(h.named("scout").task, noEdit);
		assert.match(h.named("planner").task, noEdit);
		assert.doesNotMatch(h.named("dev").task, /do not edit, create or delete project files/);
		const coordinator = h.worker("ag_01");
		assert.doesNotMatch(coordinator.task, /Your work kind is/, "the coordinator's quoted assignment is the chat's prompt as given");
		const body = await h.succeed("scout");
		assert.match(body, /^Started scout-2 .* on pi\/test\/look\/low\./m, "the successor is routed by the same kind");
		const successor = h.named("scout-2");
		assert.match(successor.task, /Your work kind is Investigation: do not edit, create or delete project files\./, "the successor's own prompt carries the rule");
		assert.equal(h.recOf(successor.id).kind, "investigation", "and its record keeps the kind");
	} finally { await h.cleanup(); }
});

test("member kinds: a successor is routed by its kind under the chat's current profile; where that can't run, or the member was saved with no kind, it keeps its predecessor's model and says so", async () => {
	const h = await kindsHarness();
	try {
		await h.callRaw("team_create", {
			name: "Crew", objective: "Ship",
			members: [{ role: "dev", prompt: "p", kind: "routine" }, { role: "arch", prompt: "p", kind: "complex" }, { role: "own", prompt: "p", model: "test/mine" }],
		});
		h.setRoutes({ routine: { primary: { backend: "pi", model: "test/quick", effort: "minimal" }, fallback: null }, complex: { primary: { backend: "pi", model: "test/nope", effort: "high" }, fallback: null } });
		assert.match(await h.succeed("dev"), /^Started dev-2 .* on pi\/test\/quick\/minimal\.[\s\S]*\ndev-2: Routine implementation on pi\/test\/quick\/minimal \(primary; subagent profile "Claude"\)\.$/m, "the current profile's route");
		assert.match(await h.succeed("arch"), /^Started arch-2 .* on pi\/test\/deep\/xhigh\.[\s\S]*\narch-2 \(Complex implementation\) keeps arch's model pi\/test\/deep\/xhigh: its kind can't run here \(primary pi\/test\/nope\/high: /m, "nobody to ask mid-handover: the predecessor's model stands");
		assert.match(await h.succeed("own"), /^Started own-2 .* on pi\/test\/mine\b/m, "a model named for the member is kept");
	} finally { await h.cleanup(); }
	// A member with no kind on record (named under Off, or saved before work kinds: the same record) whose
	// chat is now on a routing profile: never refused, never throws; it keeps its model and says so.
	const old = await kindsHarness();
	try {
		const defaultFile = path.join(old.agentDir, "subagent-profiles-default.json");
		fs.writeFileSync(defaultFile, JSON.stringify({ version: 1, default: "off" }));
		await old.callRaw("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "p" }] });
		assert.equal(old.recOf(old.named("dev").id).kind, undefined);
		fs.writeFileSync(defaultFile, JSON.stringify({ version: 1, default: "my-setup" }));
		assert.match(await old.succeed("dev"), /^Started dev-2 .* on pi\/test\/model\/high\.[\s\S]*\ndev-2 keeps dev's model pi\/test\/model\/high: dev was named without a work kind, so no profile routes its successor\.$/m);
	} finally { await old.cleanup(); }
});

test("/team defaults prints both roles and the model each uses (named, or the chat's own), with the malformed reason, never 'off', and sends nothing", async () => {
	const ownModel = /\n {2}Every team gets this coordinator and monitor from Sova; the chat names only the workers\.\n {2}Coordinator: role "coordinator", this chat's own model \(pi · test\/model · high\)\n {2}Monitor: role "monitor", this chat's own model \(pi · test\/model · high\)\n {4}every 10 min · wrap-up at 60% context · usage pause at 90%, resume 5 min after reset\n/;
	const offPick = [{ type: "custom", customType: "subagent-profile", data: { v: 1, profile: "off" } }];
	for (const [file, branch, expected] of [
		[undefined, undefined, [/^Team defaults: the subagent profile "Claude" configures none, so both roles use this chat's own model with Sova's built-in values:/, ownModel]],
		// A malformed legacy file and no library: the legacy file is no longer read.
		["{", undefined, [/^Team defaults: [^\n]*no helper profile[^\n]*, so both roles use this chat's own model with Sova's built-in values:/, ownModel]],
		// An older build's Off pick follows the default.
		[DEFAULTS_FILE, offPick, [/^Team defaults \(.*subagent profile "Claude"\)\):\n/, /\n {2}Coordinator: role "coordinator", primary claude-code · claude-opus-5-5 · medium, fallback none\n/]],
		[DEFAULTS_FILE, undefined, [/^Team defaults \(.*subagent-profiles\.json \(subagent profile "Claude"\)\):\n {2}Every team gets this coordinator and monitor from Sova/, /\n {2}Coordinator: role "coordinator", primary claude-code · claude-opus-5-5 · medium, fallback none\n {2}Monitor: role "monitor", primary claude-code · claude-haiku-4-5 · medium, fallback none\n/]],
	] as const) {
		const h = coordinatedHarness(file);
		if (branch) h.ctx.sessionManager.getBranch = () => branch;
		try {
			await h.commands.get("team").handler("defaults", h.ctx);
			const text = h.notices.at(-1)[0];
			for (const re of expected) assert.match(text, re);
			assert.doesNotMatch(text, /\boff\b|no file at/, "never says a role is off, nor claims a missing legacy file for a profile");
			assert.equal(h.messages.length, 0);
			assert.equal(h.workers.length, 0);
		} finally { await h.cleanup(); }
	}
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.commands.get("team").handler("ship the parser", h.ctx);
		assert.match(h.messages[0][0].content, /- team_create adds the coordinator "coordinator" on claude-code\/claude-opus-5-5\/medium and the monitor "monitor" on claude-code\/claude-haiku-4-5\/medium, which watches context and usage\. Do not plan those roles yourself, and name no member with either role\./);
	} finally { await h.cleanup(); }
});

/** A session branch holding one `worktrees` snapshot (worktrees/state.ts). */
const worktreesBranch = (trees: { path: string; status?: string; merge?: unknown }[]) => [{
	type: "custom", customType: "worktrees",
	data: { version: 1, trees: trees.map((t) => ({ branch: "feat/x", base: "abc", session: "s1", how: "created", at: 1, status: "active", ...t })) },
}];

test("worktrees: a worker starts only in the session cwd or an active tracked worktree; every spawn path is gated, and a pi worker there is confined to it", async () => {
	const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-worktrees-")));
	const wt = path.join(root, "wt-a");
	const dropped = path.join(root, "wt-b");
	fs.mkdirSync(path.join(wt, "src"), { recursive: true });
	fs.mkdirSync(dropped);
	const h = teamHarness();
	h.ctx.cwd = PI_CONFIG_DIR;
	const created: any[] = [];
	h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(created));
	let branch: unknown[] = [];
	h.ctx.sessionManager.getBranch = () => branch;
	const flagsFor: string[] = [];
	const workerLaunch = workerLaunchOf((r: string) => (flagsFor.push(r), { sandbox: "on", "sandbox-parent": JSON.stringify({ version: 1, writeOnly: true, writable: [r] }) }));
	try {
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_OFF, workerLaunch });
		// Nothing tracked: only the session cwd (and below it).
		await h.call("agent_spawn", { prompt: "here", cwd: "extensions" });
		assert.deepEqual(h.workers[0].extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION], "no confinement in the session cwd");
		for (const backend of [undefined, "claude-code"])
			await assert.rejects(h.call("agent_spawn", { prompt: "there", cwd: wt, backend }), /outside this session's cwd and its worktrees \(none tracked\)/);
		await assert.rejects(h.call("team_create", { name: "T", objective: "o", members: [{ role: "dev", prompt: "p", cwd: wt }] }), /outside this session's cwd/);

		branch = worktreesBranch([{ path: wt }, { path: dropped, status: "dropped" }]);
		await h.call("agent_spawn", { prompt: "in tree", cwd: path.join(wt, "src") });
		const pi = h.workers.at(-1);
		assert.deepEqual(flagsFor, [wt], "confined to the worktree's top level, not its subdir");
		assert.deepEqual(pi.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, SANDBOX_DIR]);
		assert.deepEqual(pi.flags, { sandbox: "on", "sandbox-parent": JSON.stringify({ version: 1, writeOnly: true, writable: [wt] }) });
		// Claude Code: a pi worker, confined to the worktree the same way (write-only while off).
		await h.call("agent_spawn", { prompt: "claude in tree", cwd: wt, backend: "claude-code" });
		const claude = h.workers.at(-1);
		assert.equal(created.length, 0);
		assert.deepEqual(flagsFor, [wt, wt]);
		assert.deepEqual(claude.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, SANDBOX_DIR, CLAUDE_CODE_EXTENSION]);
		assert.deepEqual(claude.flags, { sandbox: "on", "sandbox-parent": JSON.stringify({ version: 1, writeOnly: true, writable: [wt] }), [CLAUDE_CODE_PROVIDER_FLAG]: true });
		assert.equal(claude.cwd, wt);
		// Another backend cannot be confined to it.
		await assert.rejects(h.call("agent_spawn", { prompt: "other in tree", cwd: wt, backend: "native-cli" }), /cannot run workers in a tracked worktree/);
		// A dropped worktree admits nothing; the refusal names the active set.
		await assert.rejects(h.call("agent_spawn", { prompt: "d", cwd: dropped }), new RegExp(`outside this session's cwd and its worktrees \\(${wt}\\)`));
		await assert.rejects(h.call("team_add", { team: "team_01", members: [{ role: "x", prompt: "p", cwd: dropped }] }), /outside this session's cwd|No such team/);
		// On: the sandbox's narrowed scope replaces its session-wide worker flags.
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_ON, workerLaunch });
		await h.call("agent_spawn", { prompt: "on", cwd: wt });
		assert.deepEqual(h.workers.at(-1).flags, { sandbox: "on", "sandbox-parent": JSON.stringify({ version: 1, writeOnly: true, writable: [wt] }) });
		await h.call("agent_spawn", { prompt: "claude on", cwd: wt, backend: "claude-code" });
		assert.deepEqual(h.workers.at(-1).flags, { sandbox: "on", "sandbox-parent": JSON.stringify({ version: 1, writeOnly: true, writable: [wt] }), [CLAUDE_CODE_PROVIDER_FLAG]: true });
		await h.call("agent_spawn", { prompt: "on, session cwd" });
		assert.deepEqual(h.workers.at(-1).flags, WORKER_FLAGS);
		// Fail closed: a worktree worker the sandbox cannot scope does not start, of either backend.
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_OFF, workerLaunch: () => ({ kind: "none" }) });
		await assert.rejects(h.call("agent_spawn", { prompt: "x", cwd: wt }), /Cannot confine a worker to the worktree .*: this session's sandbox gave no scope for it/);
		h.bus.emit(SANDBOX_STATE_EVENT, SANDBOX_OFF);
		for (const backend of [undefined, "claude-code"])
			await assert.rejects(h.call("agent_spawn", { prompt: "x", cwd: wt, backend }), /Cannot confine a worker to the worktree .*: this session's sandbox gave no scope for it/);
		// A worker cannot load the worktrees extension (any copy), so it never has the tool.
		await assert.rejects(h.call("agent_spawn", { prompt: "x", extensions: [path.resolve(fileURLToPath(new URL("../worktrees", import.meta.url)))] }), /Refusing to load the worktrees extension/);
		const copy = path.join(root, "copy", "subagents");
		fs.mkdirSync(copy, { recursive: true });
		fs.writeFileSync(path.join(copy, "index.ts"), "export default () => {};\n");
		await assert.rejects(h.call("agent_spawn", { prompt: "x", extensions: [copy] }), /Refusing to load the subagents extension/);
	} finally {
		await h.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("sandbox Off (§chat.sandbox/states): a worktree's workers start unconfined only when the sandbox says workers off; agent_list names each worker's confinement", async () => {
	const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-off-")));
	const wt = path.join(root, "wt-a");
	fs.mkdirSync(wt, { recursive: true });
	const h = teamHarness();
	const created: any[] = [];
	h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(created));
	h.ctx.sessionManager.getBranch = () => worktreesBranch([{ path: wt }]);
	const writeOnly = workerLaunchOf((r: string) => ({ sandbox: "on", "sandbox-parent": JSON.stringify({ version: 1, writeOnly: true, writable: [r] }) }));
	try {
		// Off: the sandbox answers none for every worker, and says workers off.
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_OFF, workers: "off", workerLaunch: () => ({ kind: "none" }) });
		await h.call("agent_spawn", { prompt: "pi off", cwd: wt });
		assert.deepEqual(h.workers.at(-1).extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION], "no sandbox extension, no flags");
		assert.equal(h.workers.at(-1).flags, undefined);
		await h.call("agent_spawn", { prompt: "claude off", cwd: wt, backend: "claude-code" });
		assert.deepEqual(h.workers.at(-1).flags, { [CLAUDE_CODE_PROVIDER_FLAG]: true }, "a Claude Code worker is not confined either");
		// Fail closed: the same none without workers off (an older sandbox) still refuses, of either backend.
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_OFF, workerLaunch: () => ({ kind: "none" }) });
		for (const backend of [undefined, "claude-code"])
			await assert.rejects(h.call("agent_spawn", { prompt: "x", cwd: wt, backend }), /Cannot confine a worker to the worktree .*: this session's sandbox gave no scope for it/);
		// An on parent never takes none, whatever its event says about workers.
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_ON, workers: "off", workerLaunch: () => ({ kind: "none" }) });
		await assert.rejects(h.call("agent_spawn", { prompt: "x", cwd: wt }), /Cannot confine a worker to the worktree/);
		// Subagents only: write-only again.
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_OFF, workerLaunch: writeOnly });
		await h.call("agent_spawn", { prompt: "pi sub", cwd: wt });
		await h.call("agent_spawn", { prompt: "pi here" });
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_ON, workerLaunch: writeOnly });
		await h.call("agent_spawn", { prompt: "pi on", cwd: wt });
		await h.call("agent_spawn", { prompt: "pi on here" });
		const list = (await h.call("agent_list", {})).content[0].text as string;
		const lineOf = (id: string) => list.split("\n").find((l) => l.includes(` ${id} `)) ?? "";
		const ids = h.workers.map((w: any) => w.id ?? w.options?.id).filter(Boolean);
		assert.equal(ids.length, 6, `pi workers (a claude-code one included): ${ids.join(",")}`);
		assert.match(lineOf(ids[0]), /· sandbox: none(\s|$|·)/, "pi off");
		assert.match(lineOf(ids[1]), /· sandbox: none(\s|$|·)/, "claude-code off");
		assert.match(list, new RegExp(`sandbox: write-only to ${wt.replace(/[/.]/g, "\\$&")}`), "pi sub");
		assert.match(list, new RegExp(`sandbox: on, narrowed to ${wt.replace(/[/.]/g, "\\$&")}`), "pi on");
		assert.match(lineOf(ids.at(-1)), /· sandbox: on(\s|$|·)/, "pi on here");
	} finally {
		await h.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("worktrees: under Sova (a worker host announced), a useWorktreeConfig worker needs no mode extension in the tree; its slot is this one's own, with spec as the parent has it", async () => {
	const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-wtconfig-sova-")));
	const parentAgent = path.join(root, "parent-agent");
	const wt = path.join(root, "wt");
	fs.mkdirSync(path.join(wt, ".agent", "extensions"), { recursive: true }); // no mode extension at all
	const prev = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = parentAgent;
	const h = harness();
	h.ctx.sessionManager.getBranch = () => worktreesBranch([{ path: wt }]);
	try {
		// Sova's worker host is announced, with no `modes` (the runner is the test's own): its presence alone
		// says Sova runs the worker's modes.
		h.bus.emit(WORKER_HOST_EVENT, { version: 1, host: {} as WorkerHost });
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_OFF, workerLaunch: workerLaunchOf() });
		h.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
		h.bus.emit(MODE_STATE_EVENT, STATE_SPEC_ON);
		await h.call("agent_spawn", { prompt: "trial", cwd: wt, useWorktreeConfig: true, systemPrompt: "BRIEF" });
		const w = h.workers[0];
		assert.equal(w.systemPrompt, "BRIEF", "no parent block on top: the slot's own spec block is the one");
		assert.equal(w.env.PI_CODING_AGENT_DIR, path.join(wt, ".agent"));
		assert.deepEqual(w.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, OWN_MODE_EXTENSION, SANDBOX_DIR], "the mode slot names this pi-config's own mode extension (Sova loads its engine there)");
		assert.deepEqual(w.flags, { major: "normal", minor: "spec", sandbox: "on", "sandbox-parent": wt }, "the parent has spec on");
		const record = h.appended.find((e) => e.customType === "subagents-worker-manifest" && e.data.launch);
		assert.deepEqual(record.data.modes, ["spec"]);
		// A tree that has its own pi-config mode folder: the slot names it (the worker's line reads as before);
		// Sova still loads its engine there, never the tree's copy. Known by the folder alone: it has only
		// texts, no index.ts.
		const treeMode = path.join(wt, "pi-config", "extensions", "mode");
		fs.mkdirSync(treeMode, { recursive: true });
		fs.writeFileSync(path.join(treeMode, "spec-mode.md"), "texts only\n");
		fs.symlinkSync(treeMode, path.join(wt, ".agent", "extensions", "mode"));
		await h.call("agent_spawn", { prompt: "again", cwd: wt, useWorktreeConfig: true });
		assert.equal(h.workers[1].extensions[3], treeMode, "the tree's mode directory, by its real path, with no index.ts in it");
		// The parent turns spec off: the next start on the tree's config has no spec, and says so.
		h.bus.emit(MODE_STATE_EVENT, { ...STATE_SPEC_ON, minorModes: [] });
		await h.call("agent_spawn", { prompt: "off", name: "off", cwd: wt, useWorktreeConfig: true, wake: false });
		const off = h.workers.at(-1);
		assert.equal(off.flags.major, "normal");
		assert.equal("minor" in off.flags, false, "no --minor: a worker's modes come from its flags alone");
		assert.deepEqual(h.appended.filter((e) => e.customType === "subagents-worker-manifest" && e.data.launch).at(-1).data.modes, [], "recorded as given none");
	} finally {
		await h.close();
		if (prev === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = prev;
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("worktrees: useWorktreeConfig runs a pi worker on <worktree>/.agent with the parent's session dir and trust; with no Sova host, no modes; recorded for resume", async () => {
	const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-wtconfig-")));
	const parentAgent = path.join(root, "parent-agent");
	const wt = path.join(root, "wt");
	// An older tree whose mode folder still has the pi extension's index.ts: a plain pi terminal loads none of it.
	const mode = path.join(wt, "pi-config", "extensions", "mode");
	fs.mkdirSync(mode, { recursive: true });
	fs.writeFileSync(path.join(mode, "index.ts"), "export default () => {};\n");
	fs.mkdirSync(path.join(wt, ".agent", "extensions"), { recursive: true });
	fs.symlinkSync(mode, path.join(wt, ".agent", "extensions", "mode"));
	fs.mkdirSync(path.join(root, "plain"));
	const prev = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = parentAgent;
	const h = harness();
	h.ctx.sessionManager.getBranch = () => worktreesBranch([{ path: wt }, { path: path.join(root, "plain") }]);
	try {
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_OFF, workerLaunch: workerLaunchOf() });
		// Even with modes announced on the bus, no worker host means no Sova: the worker gets no mode slot.
		h.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
		h.bus.emit(MODE_STATE_EVENT, STATE_SPEC_ON);
		await h.call("agent_spawn", { prompt: "trial", cwd: wt, useWorktreeConfig: true, systemPrompt: "BRIEF" });
		const w = h.workers[0];
		assert.equal(w.systemPrompt, "BRIEF", "no parent block on top");
		assert.equal(w.env.PI_CODING_AGENT_DIR, path.join(wt, ".agent"));
		assert.equal(w.sessionDir, path.join(parentAgent, "sessions", `--${wt.slice(1).replace(/\//g, "-")}--`));
		assert.ok(fs.existsSync(w.sessionDir));
		assert.equal(w.approve, undefined, "a worker trusts its project's files as every chat does: nothing to pass");
		assert.deepEqual(w.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, SANDBOX_DIR], "no mode slot, never the tree's mode extension; never its subagents");
		assert.deepEqual(w.flags, { sandbox: "on", "sandbox-parent": wt }, "no --major or --minor: there is no mode owner to read them");
		const record = h.appended.find((e) => e.customType === "subagents-worker-manifest" && e.data.launch);
		assert.equal(record.data.launch.useWorktreeConfig, true);
		assert.deepEqual(record.data.modes, [], "recorded as given no modes");
		// Refused: not a pi worker, no tracked worktree, no .agent.
		await assert.rejects(h.call("agent_spawn", { prompt: "x", useWorktreeConfig: true }), /needs a cwd inside an active worktree/);
		await assert.rejects(h.call("agent_spawn", { prompt: "x", cwd: path.join(root, "plain"), useWorktreeConfig: true }), /has no \.agent directory/);
		// Beside agents it is a shared setting, applied to each agent (and so checked like one).
		await assert.rejects(h.call("agent_spawn", { agents: [{ prompt: "x" }], useWorktreeConfig: true }), /useWorktreeConfig needs a cwd inside an active worktree/);
	} finally {
		await h.close();
		if (prev === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = prev;
		fs.rmSync(root, { recursive: true, force: true });
	}
});

const STATE_SPEC_ON = { version: 1, mode: "normal", strict: false, minorModes: ["spec"] };
const STATE_SPEC_OFF = { version: 1, mode: "normal", strict: false, minorModes: [] };

test("spec on: every code-writing worker (pi, claude-code, team member) gets the worker spec brief and the census hook; no worker gets a spec ledger", async () => {
	const bus = eventBus();
	let asked = 0;
	bus.on(MODE_DISCOVER_EVENT, (data: any) => { if (data?.version === 1) asked++; });
	const h = harness(bus);
	const brief = workerSpecBrief(SPEC_CORE_DIR);
	try {
		assert.equal(asked, 1, "the mode state is asked for at load");
		await h.call("agent_spawn", { prompt: "pi task" });
		await h.call("agent_spawn", { prompt: "claude task", backend: "claude-code" });
		for (const w of h.workers) {
			assert.equal(w.systemPrompt, undefined, "spec off: no brief");
			assert.ok(!w.extensions.includes(SPEC_WORKER_EXTENSION), "spec off: no census hook");
		}

		h.bus.emit(MODE_STATE_EVENT, STATE_SPEC_ON);
		await h.call("agent_spawn", { prompt: "pi task", systemPrompt: "Be terse." });
		assert.equal(h.workers[2].systemPrompt, `Be terse.\n\n${brief}`);
		// pi workers run with --no-extensions: the census hook comes in by -e, a sibling of subagents/.
		assert.deepEqual(h.workers[2].extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, SPEC_WORKER_EXTENSION]);
		assert.equal(SPEC_WORKER_EXTENSION, fs.realpathSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "mode", "spec-worker.ts")));
		assert.equal(h.workers[2].env?.[LEDGER_ENV], undefined, "no spec ledger");
		await h.call("agent_spawn", { prompt: "reader", tools: ["read", "grep"] });
		assert.equal(h.workers[3].systemPrompt, undefined, "a worker that cannot write gets no brief");
		assert.deepEqual(h.workers[3].extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION], "nor the census hook");
		// A claude-code worker is a pi worker: the same brief and census hook, its landed file named in its env.
		await h.call("agent_spawn", { prompt: "claude task", backend: "claude-code", systemPrompt: "Own words." });
		const claude = h.workers[4];
		assert.equal(claude.systemPrompt, `Own words.\n\n${brief}`);
		assert.deepEqual(claude.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, SPEC_WORKER_EXTENSION, CLAUDE_CODE_EXTENSION]);
		assert.equal(claude.settingsJson, undefined, "no Claude Code hooks");
		assert.ok(Object.values(claude.env ?? {}).some((v) => typeof v === "string" && v.includes(path.join(SPEC_HOOK_STATE, "landed"))), "its landed file is named in its env");
		assert.equal(claude.env?.[LEDGER_ENV], undefined);
		await h.call("agent_spawn", { prompt: "claude reader", backend: "claude-code", tools: ["Read"] });
		assert.equal(h.workers[5].systemPrompt, undefined, "a read-only claude worker gets no brief");
		assert.ok(!h.workers[5].extensions.includes(SPEC_WORKER_EXTENSION));

		await h.call("team_create", { name: "T", objective: "o", members: [
			{ role: "a", prompt: "p", backend: "claude-code", model: "claude-sonnet-5-5" },
			{ role: "b", prompt: "p", backend: "pi" },
		] });
		const [a, b, monitor] = ["a", "b", "monitor"].map((role) => h.workers.find((w: any) => w.name === role));
		assert.ok(!monitor.extensions.includes(SPEC_WORKER_EXTENSION), "Sova's monitor writes nothing: no census hook");
		assert.ok(a.systemPrompt.endsWith(brief), "a claude member");
		assert.deepEqual(a.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, SPEC_WORKER_EXTENSION, MEMBER_EXTENSION, CLAUDE_CODE_EXTENSION]);
		assert.ok(b.systemPrompt.endsWith(brief), "a pi member");
		assert.deepEqual(b.extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, SPEC_WORKER_EXTENSION, MEMBER_EXTENSION], "a pi member gets the census hook too");
		assert.equal(b.env?.[LEDGER_ENV], undefined, "and no ledger beside its member identity");
		assert.ok(Object.keys(b.env).length > 1);

		h.bus.emit(MODE_STATE_EVENT, { ...STATE_SPEC_ON, version: 2 });
		h.bus.emit(MODE_STATE_EVENT, STATE_SPEC_OFF);
		await h.call("agent_spawn", { prompt: "pi task" });
		assert.equal(h.workers.at(-1).systemPrompt, undefined, "spec switched off: no brief again");
		assert.ok(!h.workers.at(-1).extensions.includes(SPEC_WORKER_EXTENSION), "nor the census hook");
	} finally { await h.close(); }
});
// ── The parent's worker modes (§chat.mode-menu/workers) ─────────────────────

const WORKER_BLOCK = "# Minor mode: spec (worker form, test)";
const SPEC_ON: ModeWorkerEvent = { version: 1, minorModes: ["spec"], prompt: WORKER_BLOCK };
const SPEC_OFF: ModeWorkerEvent = { version: 1, minorModes: [] };
const manifestOf = (h: { appended: any[] }, id: string) => h.appended.filter((e) => e.customType === "subagents-worker-manifest" && e.data.workerId === id).map((e) => e.data);

test("mode: pi and another backend's workers get the parent's worker prompt last, as a snapshot; the launch keeps the raw brief; modes are recorded and published", async () => {
	const h = harness();
	const created: any[] = [];
	h.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(created));
	const snapshots: any[] = [];
	h.bus.on("subagents:workers-snapshot", (d) => snapshots.push(d));
	try {
		// No mode extension: exactly as before.
		await h.call("agent_spawn", { prompt: "pi task", systemPrompt: "BRIEF" });
		await h.call("agent_spawn", { prompt: "claude task", backend: "native-cli", systemPrompt: "BRIEF" });
		assert.equal(h.workers[0].systemPrompt, "BRIEF");
		assert.equal(created[0].systemPrompt, "BRIEF");
		assert.deepEqual(manifestOf(h, "ag_01")[0].modes, [], "given none: recorded as none");

		h.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
		await h.call("agent_spawn", { prompt: "pi task", systemPrompt: "BRIEF" });
		await h.call("agent_spawn", { prompt: "pi task, no brief" });
		await h.call("agent_spawn", { prompt: "claude task", backend: "native-cli", systemPrompt: "BRIEF" });
		assert.equal(h.workers[1].systemPrompt, `BRIEF\n\n${WORKER_BLOCK}`, "after the brief");
		assert.equal(h.workers[2].systemPrompt, WORKER_BLOCK);
		assert.equal(created[1].systemPrompt, `BRIEF\n\n${WORKER_BLOCK}`, "another backend: in the prepared prompt the runner uses");
		const record = manifestOf(h, "ag_03")[0];
		assert.equal(record.launch.systemPrompt, "BRIEF", "the launch keeps the raw brief: a resume takes the modes afresh");
		assert.deepEqual(record.modes, ["spec"]);
		assert.deepEqual(manifestOf(h, "ag_05")[0].modes, ["spec"]);
		const published = snapshots.at(-1).workers;
		assert.deepEqual(published.find((w: any) => w.id === "ag_03").modes, ["spec"]);
		assert.deepEqual(published.find((w: any) => w.id === "ag_05").modes, ["spec"]);
		assert.ok(!("modes" in published.find((w: any) => w.id === "ag_01")), "given none: no field");

		// Malformed or other-version announcements are ignored; the last valid one stands.
		h.bus.emit(MODE_WORKER_EVENT, { version: 2, minorModes: [] });
		h.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: [7], prompt: "x" });
		await h.call("agent_spawn", { prompt: "pi task" });
		assert.equal(h.workers[3].systemPrompt, WORKER_BLOCK);

		// Spec off: new workers get nothing; running ones keep what they started with.
		h.bus.emit(MODE_WORKER_EVENT, SPEC_OFF);
		await h.call("agent_spawn", { prompt: "pi task", systemPrompt: "BRIEF" });
		await h.call("agent_spawn", { prompt: "claude task", backend: "native-cli", systemPrompt: "BRIEF" });
		assert.equal(h.workers[4].systemPrompt, "BRIEF");
		assert.equal(created[2].systemPrompt, "BRIEF");
		assert.equal(h.workers[1].systemPrompt, `BRIEF\n\n${WORKER_BLOCK}`, "a switch never reaches a running worker");
		assert.deepEqual(manifestOf(h, "ag_07")[0].modes, []);
	} finally { await h.close(); }
});

test("mode: each spawn asks for the worker modes again, so what changed since the last announcement reaches the next worker; with no one answering, the last announcement stands", async () => {
	// What the engine would answer now: a setting saved since load (the plan hand-off's file) changes it, with no announcement.
	const bus = eventBus();
	let now: ModeWorkerEvent = SPEC_OFF;
	let asked = 0;
	bus.on(MODE_WORKER_DISCOVER_EVENT, (d: any) => { if (d?.version === 1) { asked++; bus.emit(MODE_WORKER_EVENT, now); } });
	const h = harness(bus);
	try {
		await h.call("agent_spawn", { prompt: "pi task", systemPrompt: "BRIEF" });
		assert.equal(h.workers[0].systemPrompt, "BRIEF", "as announced at load");
		now = SPEC_ON;
		const before = asked;
		await h.call("agent_spawn", { prompt: "pi task", systemPrompt: "BRIEF" });
		assert.equal(asked, before + 1, "asked once more, at the spawn");
		assert.equal(h.workers[1].systemPrompt, `BRIEF\n\n${WORKER_BLOCK}`, "the answer given at the spawn, read before the batch takes its snapshot");
		assert.equal(h.workers[0].systemPrompt, "BRIEF", "a running worker keeps what it started with");
	} finally { await h.close(); }

	// A plain pi terminal: nothing answers the ask, and each spawn takes the newest announcement, exactly as before.
	const quiet = eventBus();
	const asks: unknown[] = [];
	quiet.on(MODE_WORKER_DISCOVER_EVENT, (d) => asks.push(d));
	const q = harness(quiet);
	try {
		await q.call("agent_spawn", { prompt: "pi task", systemPrompt: "BRIEF" });
		assert.equal(q.workers[0].systemPrompt, "BRIEF", "no announcement: the brief alone");
		quiet.emit(MODE_WORKER_EVENT, SPEC_ON);
		await q.call("agent_spawn", { prompt: "pi task", systemPrompt: "BRIEF" });
		assert.equal(q.workers[1].systemPrompt, `BRIEF\n\n${WORKER_BLOCK}`, "the newest announcement");
		assert.deepEqual(asks.map((a) => { const { reply, ...rest } = a as { reply?: unknown }; return [rest, typeof reply]; }), [[{ version: 1 }, "undefined"], [{ version: 1 }, "function"], [{ version: 1 }, "function"]], "the same ask as at load, once per spawn, which waits for an answer where one is given");
	} finally { await q.close(); }
});

test("mode: an engine that answers the ask itself is waited for, and each of two spawns at once gets its own answer", async () => {
	const bus = eventBus();
	bus.on(MODE_WORKER_DISCOVER_EVENT, (d: any) => {
		const named = d.named?.[0] as string | undefined;
		d.reply?.(new Promise((done) => setTimeout(() => done({ version: 1, minorModes: [], card: `PLAN ${named}`, plan: { id: named, title: "t" } }), named === "al_1" ? 30 : 1)));
	});
	const h = harness(bus);
	try {
		bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: [], card: "ANNOUNCED", plan: { id: "al_9", title: "t" } });
		await Promise.all(["al_1", "al_2"].map((id) => h.call("agent_spawn", { prompt: `see ${id}` })));
		assert.deepEqual(h.workers.map((w: { systemPrompt: string }) => w.systemPrompt).sort(), ["PLAN al_1", "PLAN al_2"]);
	} finally { await h.close(); }
});

test("mode: the worker modes are asked for at load; a remote claude-code worker gets its brief, then the block", async () => {
	const bus = eventBus();
	let asked = 0;
	bus.on(MODE_WORKER_DISCOVER_EVENT, (d: any) => { if (d?.version === 1) { asked++; bus.emit(MODE_WORKER_EVENT, SPEC_ON); } });
	const h = harness(bus);
	try {
		assert.equal(asked, 1);
		await h.call("agent_spawn", { prompt: "pi task" });
		assert.equal(h.workers[0].systemPrompt, WORKER_BLOCK, "a mode extension loaded first is learned by discovery");
	} finally { await h.close(); }

	const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-remote-agent-"));
	const prev = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = agentDir;
	const r = remoteHarness(agentDir, true);
	try {
		r.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
		await r.call("agent_spawn", { prompt: "claude task", backend: "claude-code", systemPrompt: "be terse" });
		assert.equal(r.workers[0].systemPrompt, `be terse\n\n${WORKER_BLOCK}`, "brief → block; the remote extension tells it the rest");
		assert.ok(r.workers[0].extensions.includes(REMOTE_EXTENSION));
		await r.call("agent_spawn", { prompt: "pi task", systemPrompt: "be terse" });
		assert.equal(r.workers[1].systemPrompt, `be terse\n\n${WORKER_BLOCK}`);
	} finally {
		await r.close();
		if (prev === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = prev;
		fs.rmSync(agentDir, { recursive: true, force: true });
	}
});

test("mode: team members get the block on both backends, the coordinator too; the monitor (no tools) gets none", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		h.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }, { role: "writer", prompt: "docs", backend: "claude-code", model: "claude-sonnet-5-5" }] });
		const coordinator = h.worker("ag_01"), dev = h.worker("ag_02"), writer = h.worker("ag_03"), monitor = h.worker("ag_04");
		for (const [name, w] of [["coordinator", coordinator], ["dev", dev], ["writer", writer]] as const)
			assert.ok(w.systemPrompt.endsWith(WORKER_BLOCK), `${name} ends with the block`);
		assert.ok(!(monitor.systemPrompt ?? "").includes(WORKER_BLOCK), "the monitor gets none");
		assert.deepEqual(manifestOf(h, "ag_04")[0].modes, []);
		assert.deepEqual(manifestOf(h, "ag_02")[0].modes, ["spec"]);
	} finally { await h.cleanup(); }
});

test("agreed hand-out: every spec worker's way in: a spawn, a team at its start, a steer, another backend; never a monitor, never spec off; the assignment stays the brief", async () => {
	const t = agreedTree({ "feature-x": { list: LIST, claims: { "a/b.md": `${C}\n${CD}` } } });
	const h = coordinatedHarness(DEFAULTS_FILE);
	h.ctx.cwd = t.root;
	const text = (r: any): string => r.content[0].text;
	try {
		await h.call("agent_spawn", { prompt: "Build §a.b/c" });
		const off = h.workers.at(-1);
		assert.deepEqual([off.systemPrompt, off.afterTask, off.env.SOVA_SPEC_AGREED_FILE], [undefined, undefined, undefined], "spec off: as today, whatever drafts there are");

		h.bus.emit(MODE_STATE_EVENT, STATE_SPEC_ON);
		h.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
		const spawned = text(await h.call("agent_spawn", { prompt: "Build §a.b/c", name: "solo" }));
		const solo = h.workers.at(-1);
		assert.ok(solo.systemPrompt.startsWith(WORKER_BLOCK) && solo.systemPrompt.includes(LIST));
		assert.equal(solo.task, "Build §a.b/c", "the task is the brief alone");
		assert.ok(solo.afterTask.includes(C) && !solo.afterTask.includes(CD));
		assert.match(spawned, /Handed to ag_02: draft feature-x, 2 agreed lines and 1 promise/);
		const more = text(await h.call("agent_steer", { id: solo.id, message: "And §a.b/cd" }));
		assert.ok(solo.lastSteer.message.startsWith("And §a.b/cd\n\n") && solo.lastSteer.message.includes(CD));
		assert.match(more, /Handed to ag_02: draft feature-x, 1 promise/);
		await h.call("agent_steer", { id: solo.id, message: "Faster on §a.b/c" });
		assert.equal(solo.lastSteer.message, "Faster on §a.b/c", "given already: the message as it is");

		await h.call("agent_spawn", { prompt: "Build §a.b/c", backend: "native-cli" });
		assert.ok(h.created.at(-1).systemPrompt.includes(LIST) && h.created.at(-1).systemPrompt.includes(C), "a backend that sends only the task has the promises in its instructions");
		assert.equal(h.created.at(-1).task, "Build §a.b/c");

		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "Build §a.b/c" }] });
		const [coordinator, dev, monitor] = ["coordinator", "dev", "monitor"].map((role) => h.workers.find((w: any) => w.name === role));
		assert.ok(coordinator.afterTask.includes(C) && coordinator.afterTask.includes(CD), "the coordinator gets every promise");
		assert.match(dev.systemPrompt, /Then ask the same with `team_ask`/);
		await h.ask(coordinator.id, { type: "steer", to: "dev", message: "Build §a.b/c" });
		assert.ok(dev.lastSteer.message.includes(C) && !dev.lastSteer.message.includes(CD), "a member's come with its brief");
		assert.deepEqual([(monitor.systemPrompt ?? "").includes("agreed-list"), monitor.afterTask], [false, undefined], "the monitor gets nothing");
		await h.ask(coordinator.id, { type: "steer", to: "dev", message: "Also §a.b/cd" });
		assert.ok(dev.lastSteer.message.includes(CD), "a coordinator's instruction too");
		const roster = (await h.ask(coordinator.id, { type: "roster" })).text!;
		assert.ok(roster.includes("Build §a.b/c") && !roster.includes("Words of c"), "the roster repeats the brief, never what was added");
		assert.ok(!JSON.stringify(h.appended).includes("Words of c"), "nor does any record of this session");
	} finally { await h.cleanup(); }
});

test("agreed hand-out: a worker or team started outside the worktree that holds the list: the answer says once that nothing was handed over, and names the folder; nothing is said where nothing is missing", async () => {
	const claims = { "a/b.md": `${C}\n${CD}` }, plain = agreedTree({ "no-list": { claims } }), held = agreedTree({ "feature-x": { list: LIST, claims } }), other = agreedTree({ "feature-y": { list: LIST, claims } }), official = agreedTree({ "feature-z": { list: LIST, claims } });
	put(path.join(official.root, ".sova/spec/claims/a/b.md"), claims["a/b.md"]);
	const h = coordinatedHarness(DEFAULTS_FILE);
	h.ctx.cwd = plain.root;
	let trees: { path: string; status?: string }[] = [{ path: held.root }, { path: official.root }, { path: plain.root }];
	h.ctx.sessionManager.getBranch = () => worktreesBranch(trees);
	h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_OFF, workerLaunch: workerLaunchOf() });
	const said = async (tool: string, args: object): Promise<string[]> => (await h.call(tool, args)).content[0].text.split("\n").filter((l: string) => /^Nothing of an agreed list/.test(l));
	try {
		assert.deepEqual(await said("agent_spawn", { prompt: "p" }), [], "spec off");
		h.bus.emit(MODE_STATE_EVENT, STATE_SPEC_ON);
		h.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
		// One line for everyone who got nothing, and nobody else in it.
		const [line, ...more] = await said("agent_spawn", { agents: [{ prompt: "Build §a.b/c" }, { prompt: "p", tools: ["read"] }, { prompt: "Build §a.b/c", cwd: held.root }] });
		assert.deepEqual(more, []);
		assert.ok(line!.startsWith(`Nothing of an agreed list was handed to ag_02, ag_03, because none is in the folder they started in: draft feature-x has one, in ${held.root}.`), line);
		assert.match(line!, /leave them running\. .*stop that worker, then start it anew with that folder as its cwd\./);
		assert.ok(!line!.includes(official.root) && !line!.includes("no-list"), "neither a draft that is official nor one with no list");
		assert.deepEqual(await said("agent_spawn", { prompt: "p", cwd: held.root }), [], "handed its list");

		const [team, ...rest] = await said("team_create", { name: "Crew", objective: `Build feature-x in ${held.root}`, members: [{ role: "dev", prompt: "p" }, { role: "writer", prompt: "q" }] });
		const ids = (...roles: string[]) => roles.map((r) => h.workers.find((w: any) => w.name === r).id).join(", ");
		assert.deepEqual(rest, []);
		assert.ok(team!.includes(`handed to ${ids("coordinator", "dev", "writer")}, because`), `never the monitor: ${team}`);
		// Members started anew one by one would leave its coordinator without the list: the whole team, and its name is taken.
		assert.match(team!, /stop all its members, its coordinator and monitor too, then create it anew under another name, with that folder as each member's cwd\./);
		const anew = /stop that member, then add it anew under another role, with that folder as its cwd\./;
		const [late, ...none] = await said("team_add", { team: "Crew", members: [{ role: "late", prompt: "p" }] });
		assert.deepEqual(none, []);
		assert.match(late!, anew);
		// A team that builds from the list, with one member elsewhere: that member alone.
		const [stray, ...no] = await said("team_create", { name: "Mixed", objective: "Build feature-x", members: [{ role: "mason", prompt: "p", cwd: held.root }, { role: "stray", prompt: "q" }] });
		assert.deepEqual(no, []);
		assert.ok(stray!.includes(`handed to ${ids("stray")}, because`), stray);
		assert.match(stray!, anew);

		trees.push({ path: other.root });
		assert.ok((await said("agent_spawn", { prompt: "p" }))[0]!.includes(`draft feature-x has one, in ${held.root}; draft feature-y has one, in ${other.root}.`), "every such folder");
		trees = [{ path: held.root, status: "dropped" }, { path: official.root }, { path: plain.root }];
		assert.deepEqual(await said("agent_spawn", { prompt: "p" }), [], "no tracked worktree holds one");
	} finally { await h.cleanup(); }
});

for (const setting of ["all", "one"] as const)
	test(`agreed team, briefing mode ${setting}: members wait for their coordinator, which gets the chat's tasks whole and writes the division first; kept for team_add, a successor and a reload`, async () => {
		const t = agreedTree({ "feature-x": { list: LIST, claims: { "a/b.md": `${C}\n${CD}` } } });
		const h = coordinatedHarness(DEFAULTS_FILE);
		fs.writeFileSync(path.join(h.agentDir, "team-briefing-mode.json"), JSON.stringify({ version: 1, mode: setting }));
		const text = (r: any): string => r.content[0].text;
		const long = `Keep the header blue. ${"x".repeat(9000)} END-OF-TASK`;
		// The chat's own folder has no spec: the list is in the member's work tree (its cwd), and the coordinator gets it all the same.
		h.ctx.sessionManager.getBranch = () => worktreesBranch([{ path: t.root }]);
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_OFF, workerLaunch: workerLaunchOf() });
		try {
			h.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
			const made = text(await h.call("team_create", { name: "Crew", objective: "Ship", members: [
				{ role: "dev", prompt: long, cwd: t.root, kind: "routine" }, { role: "reader", cwd: t.root, kind: "investigation", prompt: "Look at §a.b/cd" }, { role: "spare", cwd: t.root },
			] }));
			assert.ok(made.includes("This team builds from an agreed list (feature-x). The tasks you wrote went to its coordinator, which divides the promises and briefs each member; members wait for its brief."), made);
			const by = (role: string) => h.workers.find((w: any) => w.name === role);
			const [coordinator, dev, reader] = ["coordinator", "dev", "reader"].map(by);
			for (const w of [dev, reader, by("spare")]) assert.deepEqual([w.unbriefed, w.task, w.afterTask], [true, "", undefined], `${w.name} waits for its brief`);
			assert.ok(!dev.systemPrompt.includes("Keep the header blue"), "its task is not sent to it");
			assert.ok(dev.systemPrompt.includes(LIST), "its list stands in its instructions");
			assert.match(reader.systemPrompt, /do not edit, create or delete project files/, "its kind's line too");
			assert.ok(coordinator.task.includes("### dev\nKeep the header blue") && coordinator.task.includes("END-OF-TASK") && coordinator.task.includes("### reader\nLook at §a.b/cd"), "every task, whole, under its member's role");
			assert.ok(!coordinator.task.includes("### spare"));
			assert.ok(coordinator.systemPrompt.includes(LIST) && coordinator.afterTask.includes(C) && coordinator.afterTask.includes(CD), "the whole list and every promise, from its members' work tree");
			assert.match(coordinator.systemPrompt, /Write the division before you send any brief/);
			assert.match(coordinator.systemPrompt, /Name each promise in a brief by its full §.*A brief that names none is followed by every changed promise\./);
			assert.ok(coordinator.systemPrompt.includes(path.join(t.dirOf("feature-x"), "reports", "division.md")), "the division is beside the draft");
			assert.match(coordinator.task, setting === "one" ? /Then send the brief of the first member who can start with team_steer, then brief the next when the work needs it/ : /Then brief every member whose brief is still owed, sending each its brief with team_steer, so the team starts together/, "the normal setting's mode in the standing lines");
			assert.ok(!dev.systemPrompt.includes("Dividing the promises"));
			const entry = h.appended.find((e: any) => e.customType === "subagents-team-v1").data;
			assert.deepEqual([entry.team.agreed, entry.team.briefing], [["feature-x"], setting], "settled at its creation");

			assert.match((await h.ask(coordinator.id, { type: "roster" })).text!, /yours to divide:\n\s+\| Keep the header blue/);
			await h.ask(coordinator.id, { type: "steer", to: "dev", message: "Your part: §a.b/c" });
			assert.ok(dev.lastSteer.message.includes(C) && !dev.lastSteer.message.includes(CD));

			// The list is gone and spec is off by the time a member is added: the team is what it was made.
			fs.rmSync(t.dirOf("feature-x"), { recursive: true });
			h.bus.emit(MODE_WORKER_EVENT, SPEC_OFF);
			const addedText = text(await h.call("team_add", { team: "Crew", members: [{ role: "late", prompt: long }] }));
			assert.match(addedText, /This team builds from an agreed list \(feature-x\)\. The tasks you wrote went to its coordinator/);
			assert.equal(by("late").unbriefed, true);
			const items = readMemberItems(h.memberOf(coordinator.id)!.dir).filter((i: any) => /yours to divide/.test(i.subject));
			assert.equal(items.map((i: any) => i.body).join("").split("### late\n")[1], long, "whole, over two items");

			h.writeNote("coordinator");
			coordinator.exit();
			await h.call("team_succeed", { team: "Crew", role: "coordinator" });
			const next = by("coordinator-2");
			assert.ok(next.task.includes("### late\nKeep the header blue") && next.task.includes("END-OF-TASK"), "its successor still has what is to be divided");
			assert.ok(!next.task.includes("### dev\n"), "a member already briefed is not");
			// A reload: the record alone says it.
			const { decodeTeamEntry } = await import("./teams.ts");
			const back = decodeTeamEntry(JSON.parse(JSON.stringify(entry))) as any;
			assert.deepEqual([back.team.agreed, back.members.find((m: any) => m.role === "dev").chatTask], [["feature-x"], long]);
		} finally { await h.cleanup(); }
	});

test("a reviewer: started for a draft in its own folder, with no tool that edits and its own rules; never with Spec off, a fork or a draft that isn't there", async () => {
	const t = agreedTree({ "feature-x": { list: LIST, claims: { "a/b.md": `${C}\n${CD}` } } });
	const h = coordinatedHarness(DEFAULTS_FILE);
	h.ctx.cwd = t.root;
	try {
		const review = (more: object = {}) => h.call("agent_spawn", { agents: [{ prompt: "Review it", name: "checker", review: "feature-x", ...more }] });
		await assert.rejects(review(), /checker can't review: Spec is off in this chat\./);
		h.bus.emit(MODE_STATE_EVENT, STATE_SPEC_ON);
		h.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
		await assert.rejects(review({ review: "feature-y" }), /can't review draft feature-y: it isn't in .*Give the reviewer the cwd of the folder that holds the draft/);
		await assert.rejects(review({ review: "../feature-x" }), /the name of a draft, not a path/);
		await assert.rejects(review({ fork: true }), /can't review with fork/);
		await assert.rejects(h.call("agent_spawn", { agents: [{ prompt: "a" }], review: "feature-x" }), /review cannot sit beside agents/);
		assert.equal(h.workers.length, 0, "nothing started");

		// What only the server knows is the call's own answer too, with nothing left behind.
		let why: string | null = "The record of this work is damaged. Nothing was saved.";
		const asked: unknown[] = [], entries = h.appended.length;
		h.bus.emit(WORKER_HOST_EVENT, { version: 1, host: { review: async (r: unknown) => (asked.push(r), why) } as unknown as WorkerHost });
		await assert.rejects(review(), (e: Error) => e.message.includes(why!));
		assert.deepEqual([h.workers.length, h.appended.length], [0, entries], "no worker in the list, no id taken");
		assert.deepEqual(asked, [{ draft: "feature-x", root: t.root, duty: "alone" }]);
		why = null;
		const said = (await review()).content[0].text;
		const w = h.workers.at(-1);
		assert.deepEqual(w.review, { draft: "feature-x", root: t.root, duty: "alone" });
		assert.ok(!w.tools.includes("edit") && !w.tools.includes("write") && w.tools.includes("bash"), w.tools.join());
		assert.match(w.systemPrompt, /## Reviewing it[\s\S]*You change nothing/);
		assert.ok(w.systemPrompt.includes(LIST) && !/Dividing the promises|\*\*Built\*\*/.test(w.systemPrompt));
		assert.equal(w.afterTask, undefined, "its promises come with the work it takes");
		assert.match(said, /checker \(ag_\d+\) reviews draft feature-x/);
		assert.deepEqual(fs.readdirSync(path.join(t.dirOf("feature-x"))).filter((f) => f === "reports"), [], "no report file");
		// Named with the tools that edit, it still has none.
		await review({ tools: ["read", "edit", "write"] });
		assert.deepEqual(h.workers.at(-1).tools, ["read"]);
		await h.call("agent_spawn", { prompt: "Build §a.b/c" });
		assert.equal(h.workers.at(-1).review, undefined, "an ordinary worker asks for no seat");
	} finally { await h.cleanup(); }
});

test("a review team: its coordinator settles the groups, each member's part is a field, nobody edits, and an added member and a successor stay in it", async () => {
	const t = agreedTree({ "feature-x": { list: LIST, claims: { "a/b.md": `${C}\n${CD}` } } });
	const h = coordinatedHarness(DEFAULTS_FILE);
	h.ctx.sessionManager.getBranch = () => worktreesBranch([{ path: t.root }]);
	h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_OFF, workerLaunch: workerLaunchOf() });
	h.bus.emit(MODE_STATE_EVENT, STATE_SPEC_ON);
	h.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
	const by = (role: string) => h.workers.find((w: any) => w.name === role);
	const make = (members: object[], more: object = {}) => h.call("team_create", { name: "Check", objective: "Review it", review: "feature-x", members, ...more });
	const R = { cwd: t.root, kind: "investigation" };
	try {
		await assert.rejects(make([{ role: "one", ...R }, { role: "two", ...R }]), /exactly one last reviewer/);
		await assert.rejects(make([{ role: "one", last: true, ...R }, { role: "two", last: true, ...R }]), /exactly one last reviewer/);
		await assert.rejects(make([{ role: "one", last: true, ...R }]), /at least one reviewer beside the last one/);
		await assert.rejects(make([{ role: "one", ...R, kind: "routine" }, { role: "two", last: true, ...R }]), /one's kind .* edits, and nobody in a review team does/);
		await assert.rejects(make([{ role: "one", kind: "planning" }, { role: "two", last: true, ...R }]), /one can't review draft feature-x/);
		await assert.rejects(h.call("team_create", { name: "Build", objective: "x", members: [{ role: "one", kind: "routine", last: true }] }), /last is for a review team only/);
		assert.equal(h.workers.length, 0);

		const made = (await make([{ role: "one", prompt: "Mind the prices", ...R }, { role: "the end", last: true, cwd: t.root, model: "test/model" }])).content[0].text;
		assert.match(made, /This team reviews draft feature-x/);
		assert.doesNotMatch(made, /builds from an agreed list/);
		const [coordinator, one, last, monitor] = ["coordinator", "one", "the end", "monitor"].map(by);
		assert.deepEqual([coordinator, one, last, monitor].map((w) => w.review?.duty), ["coordinator", "reviewer", "last", undefined], "by the field, never by a name");
		for (const w of [coordinator, one, last]) {
			assert.deepEqual([w.review.draft, w.review.root], ["feature-x", t.root], "the coordinator's too, which runs elsewhere");
			assert.ok(!w.tools.includes("edit") && !w.tools.includes("write"));
			assert.ok(w.systemPrompt.includes(LIST));
		}
		assert.deepEqual([one.unbriefed, one.task], [true, ""], "nobody takes work before the groups are settled");
		for (const w of [one, last]) assert.match(w.systemPrompt, /do not edit, create or delete project files/, "named with no kind too");
		assert.match(one.systemPrompt, /## Reviewing it/);
		assert.match(last.systemPrompt, /\*\*The last part\*\*/);
		assert.match(coordinator.systemPrompt, /## Running this review/);
		assert.doesNotMatch(coordinator.systemPrompt, /Dividing the promises/);
		assert.match(coordinator.task, /This team reviews the finished work of draft feature-x[\s\S]*### one\nMind the prices/);
		const entry = h.appended.find((e: any) => e.customType === "subagents-team-v1").data;
		assert.deepEqual([entry.team.review, entry.team.agreed], ["feature-x", undefined]);
		const { decodeTeamEntry } = await import("./teams.ts");
		assert.equal((decodeTeamEntry(JSON.parse(JSON.stringify(entry))) as any).team.review, "feature-x", "across a reload");

		await h.ask(coordinator.id, { type: "steer", to: "one", message: "Take a group. §a.b/c is in it." });
		assert.ok(one.lastSteer.message.endsWith("\nTake a group. §a.b/c is in it."), "no promise is added: it takes its own");

		await assert.rejects(h.call("team_add", { team: "Check", members: [{ role: "builder", ...R, kind: "complex" }] }), /nobody in a review team does/);
		await h.call("team_add", { team: "Check", members: [{ role: "two", ...R }] });
		assert.deepEqual([by("two").review?.duty, by("two").succeeds], ["reviewer", undefined]);

		h.writeNote("coordinator");
		coordinator.exit();
		await h.call("team_succeed", { team: "Check", role: "coordinator" });
		const next = by("coordinator-2");
		assert.deepEqual([next.review, next.succeeds], [undefined, coordinator.id], "its seat comes from the one it takes over from, on the server");
		assert.ok(!next.tools.includes("edit"));
		assert.match(next.systemPrompt, /## Running this review/);
	} finally { await h.cleanup(); }
});

test("agreed hand-out: a list written after a worker started, or while a member waits for its brief, reaches it with the next instruction or the brief", async () => {
	const t = agreedTree({ "feature-x": { claims: { "a/b.md": `${C}\n${CD}` } } });
	const h = coordinatedHarness(DEFAULTS_FILE);
	fs.writeFileSync(path.join(h.agentDir, "team-briefing-mode.json"), JSON.stringify({ version: 1, mode: "all" }));
	h.ctx.cwd = t.root;
	const by = (role: string) => h.workers.find((w: any) => w.name === role);
	try {
		h.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
		await h.call("agent_spawn", { prompt: "Build §a.b/c", name: "solo" });
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "named", kind: "routine" }, { role: "plain", kind: "routine" }] });
		const [solo, coordinator, namedMember, plain] = ["solo", "coordinator", "named", "plain"].map(by);
		assert.deepEqual([solo.systemPrompt, solo.afterTask], [WORKER_BLOCK, undefined], "no list yet: as today");
		await h.call("agent_steer", { id: solo.id, message: "On §a.b/c first" });
		assert.equal(solo.lastSteer.message, "On §a.b/c first");

		fs.writeFileSync(path.join(t.dirOf("feature-x"), "agreed.md"), LIST);
		await h.call("agent_steer", { id: solo.id, message: "Hurry" });
		assert.equal(solo.lastSteer.message, "Hurry", "an instruction that names no promise stays as it is");
		const answer = (await h.call("agent_steer", { id: solo.id, message: "Now §a.b/c" })).content[0].text;
		assert.ok(solo.lastSteer.message.includes(LIST) && solo.lastSteer.message.includes(C) && !solo.lastSteer.message.includes(CD));
		assert.match(answer, /2 agreed lines and 1 promise/);
		assert.match(solo.lastSteer.message, /a result `stopped` with your `question`/, "with the rules, in its own form");
		const reportsOf = () => fs.readdirSync(path.join(t.dirOf("feature-x"), "reports"));
		assert.deepEqual(reportsOf(), ["solo.md"]);
		const steer = namedMember.steer;
		namedMember.steer = async () => ({ ok: false, reason: "no" });
		await h.ask(coordinator.id, { type: "steer", to: "named", message: "Your brief: §a.b/cd" });
		assert.deepEqual(reportsOf(), ["solo.md"], "a refused brief gives its report file back");
		namedMember.steer = steer;
		await h.ask(coordinator.id, { type: "steer", to: "named", message: "Your brief: §a.b/cd" });
		assert.ok(namedMember.lastSteer.message.includes(LIST) && namedMember.lastSteer.message.includes(CD) && !namedMember.lastSteer.message.includes(C));
		assert.match(namedMember.lastSteer.message, /Then ask the same with `team_ask`/);
		await h.ask(coordinator.id, { type: "steer", to: "plain", message: "Your brief: build it" });
		assert.ok([LIST, C, CD].every((text) => plain.lastSteer.message.includes(text)), "a brief that names none brings them all");
	} finally { await h.cleanup(); }
});

test("team_create's argument check always takes a member with no task (team briefing is standard), with or without a list or spec; every other rule stands", async () => {
	const args = (cwd?: string) => ({ name: "Crew", objective: "Ship", members: [{ role: "dev", kind: "routine", ...(cwd ? { cwd } : {}) }] });
	const listed = agreedTree({ "feature-x": { list: LIST, claims: { "a/b.md": C } } });
	const plain = agreedTree({ "feature-x": { claims: { "a/b.md": C } } });
	const h = coordinatedHarness(DEFAULTS_FILE);
	const check = (raw: unknown) => h.tools.get("team_create").prepareArguments(raw);
	try {
		h.ctx.cwd = listed.root;
		await h.start(); // nothing was called in this session yet
		assert.deepEqual(check(args()), args(), "spec off, no list yet: a role-only member is taken");
		h.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
		assert.deepEqual(check(args()), args());
		assert.deepEqual(check({ ...args(), members: JSON.stringify(args().members) }), args(), "a list given as text too");
		assert.deepEqual(check(args(plain.root)), args(plain.root), "no list in its work tree: still taken");
		assert.deepEqual(check(args(listed.root)), args(listed.root));
		assert.throws(() => check({ ...args(), members: [{ kind: "routine" }] }), /has no role/, "every other rule stands");
	} finally { await h.cleanup(); }
});

test("agreed team: its coordinator is shown each member's kind of work and whether it may edit, at the start, in the roster, for an addition and to its successor", async () => {
	const t = agreedTree({ "feature-x": { list: LIST, claims: { "a/b.md": C } } });
	const h = coordinatedHarness(DEFAULTS_FILE);
	h.ctx.cwd = t.root;
	const by = (role: string) => h.workers.find((w: any) => w.name === role);
	const lineOf = (text: string, role: string) => text.slice(text.search(new RegExp(`(- |ag_\\d+ )${role}:`))).match(/Kind of work: [^\n]*/)?.[0];
	try {
		h.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [
			{ role: "planner", kind: "planning" }, { role: "builder", kind: "routine" }, { role: "reader", kind: "routine", tools: ["read", "grep"] },
		] });
		const coordinator = by("coordinator");
		const wanted = { planner: /; told not to edit$/, builder: /; may edit$/, reader: /; has no tool that edits$/ };
		const roster = async (id: string) => (await h.ask(id, { type: "roster" })).text!;
		const shown = await roster(coordinator.id);
		for (const [role, line] of Object.entries(wanted)) {
			assert.match(lineOf(coordinator.task, role) ?? "", line, `${role} in its task`);
			assert.match(lineOf(shown, role) ?? "", line, `${role} in the roster`);
		}
		assert.match(coordinator.systemPrompt, /has only members who are told not to edit, or have no tool that edits, counts as nobody's/);
		assert.ok(!by("builder").systemPrompt.includes("Kind of work:"), "only the coordinator divides");
		await h.call("team_add", { team: "Crew", members: [{ role: "scout", kind: "investigation" }] });
		assert.ok(readMemberItems(h.memberOf(coordinator.id)!.dir).some((i: any) => /scout .*Kind of work: .*told not to edit/.test(i.body)));
		coordinator.exit();
		await h.call("team_succeed", { team: "Crew", role: "coordinator" });
		const next = by("coordinator-2");
		for (const [role, line] of Object.entries({ ...wanted, scout: /; told not to edit$/ })) assert.match(lineOf(next.task, role) ?? "", line, `${role}, to the successor`);

		await h.call("team_create", { name: "Planners", objective: "Ship", members: [{ role: "one", kind: "planning" }, { role: "two", kind: "investigation" }] });
		const second = h.workers.filter((w: any) => w.name === "coordinator").at(-1);
		assert.deepEqual([...second.task.matchAll(/Kind of work: [^\n]*; ([^\n]*)/g)].map((m: any) => m[1]), ["told not to edit", "told not to edit"], "a team of only planners: nobody can build, and it can see so");
	} finally { await h.cleanup(); }
});

test("agreed team: with no list, or spec off, a team has no agreed-list words, and its mode is the normal setting's", async () => {
	const members = [{ role: "dev", prompt: "Build §a.b/c", kind: "routine" }];
	/** What a team's workers and answers come to, its folders' names taken out. */
	const run = async (list: boolean, spec: boolean, setting: "all" | "one") => {
		const t = agreedTree({ "feature-x": { ...(list ? { list: LIST } : {}), claims: { "a/b.md": C } } });
		const h = coordinatedHarness(DEFAULTS_FILE);
		fs.writeFileSync(path.join(h.agentDir, "team-briefing-mode.json"), JSON.stringify({ version: 1, mode: setting }));
		h.ctx.cwd = t.root;
		try {
			if (spec) h.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
			const made = await h.call("team_create", { name: "Crew", objective: "Ship", members });
			const added = await h.call("team_add", { team: "Crew", members: [{ role: "late", prompt: "More" }] });
			const missing = await h.call("team_create", { name: "Two", objective: "o", members: [{ role: "x", kind: "routine" }] }).then(() => "made", (e: Error) => e.message);
			const all = JSON.stringify({ made: made.content[0].text, added: added.content[0].text, missing, entry: h.appended.find((e: any) => e.customType === "subagents-team-v1").data.team, roster: (await h.ask(h.workers[0].id, { type: "roster" })).text, workers: h.workers.filter((w: any) => w.env).map((w: any) => ({ task: w.task, after: w.afterTask, prompt: w.systemPrompt, unbriefed: w.unbriefed })) });
			return all.replaceAll(h.root, "ROOT").replaceAll(t.root, "TREE").replace(/"createdAt":\d+/g, "").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "");
		} finally { await h.cleanup(); }
	};
	for (const setting of ["all", "one"] as const) {
		const plain = await run(false, true, setting);
		assert.equal(plain.match(/.{60}(?:This team builds from an agreed list|Dividing the promises|draft feature-x|reports\/division).{60}/i)?.[0], undefined, `mode ${setting}, no list: nothing of the agreed list`);
		assert.match(plain, /Kind of work: [^\n]+/, "a briefing team still shows its members' kinds, list or none");
		assert.ok(plain.includes("Build §a.b/c"), "the chat's task still starts the member");
		assert.match(plain, /"missing":"made"/, "a role-only member is always taken");
		assert.match(plain, new RegExp(`"briefing":"${setting}"`), "the team records the normal setting's mode");
		assert.equal(await run(true, false, setting), (await run(false, false, setting)), "spec off: a list changes nothing");
	}
});

test("agreed hand-out: a rolled-back batch gives its report files back", async () => {
	const t = agreedTree({ "feature-x": { list: LIST, claims: { "a/b.md": C } } });
	const h = coordinatedHarness(DEFAULTS_FILE);
	h.ctx.cwd = t.root;
	try {
		h.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
		h.bus.emit(BACKEND_REGISTER_EVENT, { ...fakeBackend([]), id: "broken-cli", create: () => { throw new Error("no start"); } });
		await assert.rejects(h.call("agent_spawn", { agents: [{ prompt: "a", name: "one" }, { prompt: "b", name: "two", backend: "broken-cli" }] }), /no start/);
		assert.deepEqual(fs.readdirSync(path.join(t.dirOf("feature-x"), "reports")), []);
		assert.ok(fs.existsSync(path.join(t.dirOf("feature-x"), "draft.json")) && fs.existsSync(path.join(t.dirOf("feature-x"), "agreed.md")), "only the report files are given back, not the draft");
		assert.equal(fs.existsSync(path.join(h.root, "shared", "reports")), false, "nothing is made in the shared folder");
	} finally { await h.cleanup(); }
});

test("worker card: the chat's plan rides the worker's prompt last and records the plan with no modes; a coordinated member is handed its coordinator's name instead; a monitor gets neither", async () => {
	const CARD = "# The plan this chat is implementing\n\nThe chat agreed this plan with the user, and it is settled: build to it.";
	const PLAN = { id: "al_1", title: "Export settings" };
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		// The event a chat sends while the switch is on: the plan, no mode text at all (a card-only chat).
		h.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: [], card: CARD, plan: PLAN });
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const coordinator = h.worker("ag_01"), dev = h.worker("ag_02"), monitor = h.worker("ag_04");
		assert.ok(coordinator.systemPrompt.endsWith(CARD), `the coordinator is handed the slice, last: ${coordinator.systemPrompt}`);
		assert.ok(!dev.systemPrompt.includes(CARD), "a member never carries the slice");
		assert.ok(dev.systemPrompt.endsWith(workerCardHeldText("coordinator")), `the member is handed its coordinator's name, last: ${dev.systemPrompt}`);
		assert.ok(!(monitor?.systemPrompt ?? "").includes(CARD), "the monitor gets nothing");
		assert.equal(h.workers.length, 3, "coordinator, member, monitor");
		assert.deepEqual(manifestOf(h, "ag_01")[0].plan, PLAN, "the plan a worker started from is recorded with it");
		const { manifestPlan } = await import("./worker-transcript.ts");
		assert.deepEqual(manifestPlan(manifestOf(h, "ag_01")[0]), PLAN, "and a restored worker's row reads it back");
		assert.equal("plan" in manifestOf(h, "ag_02")[0], false, "a member handed a name started from no card of its own");
		assert.deepEqual(manifestOf(h, "ag_01")[0].modes, [], "the card is not a mode: none recorded");
	} finally { await h.cleanup(); }

	// A chat's own worker: the brief, then the plan. A chat with neither mode nor plan hands its old text.
	const plain = harness();
	const created: any[] = [];
	plain.bus.emit(BACKEND_REGISTER_EVENT, fakeBackend(created));
	try {
		plain.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: [], card: CARD, plan: PLAN });
		await plain.call("agent_spawn", { prompt: "pi task", systemPrompt: "BRIEF" });
		assert.equal(plain.workers[0].systemPrompt, `BRIEF\n\n${CARD}`, "the brief, then the plan");
		await plain.call("agent_spawn", { prompt: "claude task", backend: "native-cli", systemPrompt: "BRIEF" });
		assert.equal(created[0].systemPrompt, `BRIEF\n\n${CARD}`, "another backend: in the prepared prompt the runner uses");
		assert.deepEqual(manifestOf(plain, "ag_01")[0].modes, [], "no mode was given or recorded");
		assert.deepEqual(manifestOf(plain, "ag_01")[0].plan, PLAN, "and the plan it started from is recorded");
		plain.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: [] });
		await plain.call("agent_spawn", { prompt: "pi task", systemPrompt: "BRIEF" });
		assert.equal(plain.workers.at(-1).systemPrompt, "BRIEF", "nothing to hand over: byte for byte the brief");
	} finally { await plain.close(); }
});

test("worker card: a team member gets the reference holder line when only a named reference plan is handed over, and the builds-to line with an implementing plan plus a named one", async () => {
	const REF = `${NAMED_CARD_HEADING}\n\n${NAMED_CARD_OPENING}\n\n## al_2 "Earlier plan"`;
	const BUILD = "# The plan this chat is implementing\n\nThe chat agreed this plan with the user, and it is settled: build to it.";
	const refH = coordinatedHarness(DEFAULTS_FILE);
	try {
		refH.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: [], card: REF, plan: { id: "al_2", title: "Earlier plan" } });
		await refH.call("team_create", { name: "RefCrew", objective: "Read the reference only", members: [{ role: "dev", prompt: "build" }] });
		const coordinator = refH.worker("ag_01"), dev = refH.worker("ag_02");
		assert.ok(coordinator.systemPrompt.endsWith(REF), "the coordinator gets the reference card");
		assert.ok(dev.systemPrompt.endsWith(workerCardReferenceHeldText("coordinator")), `a member gets the reference holder line: ${dev.systemPrompt}`);
		assert.ok(!dev.systemPrompt.includes(workerCardHeldText("coordinator")), "never the builds-to line for a reference only");
		assert.ok(!dev.systemPrompt.includes(REF), "the member never carries the plan itself");
	} finally { await refH.cleanup(); }
	const bothH = coordinatedHarness(DEFAULTS_FILE);
	try {
		bothH.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: [], card: `${BUILD}\n\n${REF}`, plan: { id: "al_1", title: "Plan" } });
		await bothH.call("team_create", { name: "BothCrew", objective: "Build the plan, using the reference", members: [{ role: "dev", prompt: "build" }] });
		const dev = bothH.worker("ag_02");
		assert.ok(dev.systemPrompt.endsWith(workerCardHeldText("coordinator")), `an implementing plan plus a named one keeps the builds-to line: ${dev.systemPrompt}`);
		assert.ok(!dev.systemPrompt.includes(workerCardReferenceHeldText("coordinator")), "never the reference line when an implementing plan leads");
	} finally { await bothH.cleanup(); }
});

test("worker card: the coordinator gets the whole card, a chat's own worker the shortened card, and plan ids named in the objective or a prompt ride on the discovery question", async () => {
	const CARD = "SHORT CARD";
	const WHOLE = "WHOLE COORDINATOR CARD";
	const h = coordinatedHarness(DEFAULTS_FILE);
	const asked: any[] = [];
	h.bus.on(MODE_WORKER_DISCOVER_EVENT, (d: unknown) => asked.push(d));
	try {
		h.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: [], card: CARD, coordinatorCard: WHOLE, plan: { id: "al_1", title: "Plan" } });
		await h.call("team_create", { name: "Crew", objective: "Use al_2 as the reference plan", members: [{ role: "dev", prompt: "build" }] });
		const coordinator = h.worker("ag_01"), dev = h.worker("ag_02"), monitor = h.worker("ag_04");
		assert.ok(coordinator.systemPrompt.endsWith(WHOLE), `the coordinator gets the whole card: ${coordinator.systemPrompt}`);
		assert.ok(!coordinator.systemPrompt.endsWith(CARD));
		assert.ok(dev.systemPrompt.endsWith(workerCardHeldText("coordinator")), `a member gets the holder line: ${dev.systemPrompt}`);
		assert.ok(!(monitor?.systemPrompt ?? "").includes(WHOLE) && !(monitor?.systemPrompt ?? "").includes(CARD), "the monitor gets neither");
		assert.ok(asked.some((d) => Array.isArray(d?.named) && d.named.includes("al_2")), "the plan id in the objective rides on the discovery question");
		await h.call("team_add", { team: "Crew", members: [{ role: "qa", prompt: "Look at al_3 and report" }] });
		assert.ok(asked.some((d) => Array.isArray(d?.named) && d.named.includes("al_3")), "a plan id in a member's prompt rides too");
	} finally { await h.cleanup(); }
	const plain = harness();
	const askedPlain: any[] = [];
	plain.bus.on(MODE_WORKER_DISCOVER_EVENT, (d: unknown) => askedPlain.push(d));
	try {
		plain.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: [], card: CARD, coordinatorCard: WHOLE, plan: { id: "al_1", title: "Plan" } });
		await plain.call("agent_spawn", { prompt: "Use al_4 as reference", systemPrompt: "BRIEF" });
		assert.equal(plain.workers[0].systemPrompt, `BRIEF\n\n${CARD}`, "a chat's own worker gets the shortened card, never the whole coordinator card");
		assert.ok(askedPlain.some((d) => Array.isArray(d?.named) && d.named.includes("al_4")), "the plan id in its prompt rides on the discovery question");
	} finally { await plain.close(); }
});

test("worker marker: says it is a worker at load and to anyone who asks later (a tree's mode extension loads after it)", () => {
	const bus = eventBus();
	const heard: unknown[] = [];
	bus.on(WORKER_ROLE_EVENT, (d) => heard.push(d));
	workerMarkExtension({ events: bus, on() {} } as any);
	assert.deepEqual(heard, [{ version: 1 }], "announced at load");
	bus.emit(WORKER_ROLE_DISCOVER_EVENT, { version: 1 });
	assert.deepEqual(heard, [{ version: 1 }, { version: 1 }], "answered when asked");
	bus.emit(WORKER_ROLE_DISCOVER_EVENT, { version: 2 });
	assert.equal(heard.length, 2, "an unknown question version is ignored");
	assert.doesNotThrow(() => workerMarkExtension({ on() {} } as any), "no bus: inert");
});

test("spec on with the parent's worker modes (mode:worker) too: the spec block comes once, from the mode prompt; the census hook stays", async () => {
	const h = harness();
	const brief = workerSpecBrief(SPEC_CORE_DIR);
	try {
		h.bus.emit(MODE_STATE_EVENT, STATE_SPEC_ON);
		h.bus.emit(MODE_WORKER_EVENT, SPEC_ON);
		await h.call("agent_spawn", { prompt: "pi task", systemPrompt: "Be terse." });
		assert.equal(h.workers[0].systemPrompt, `Be terse.\n\n${WORKER_BLOCK}`, "the mode prompt, no brief on top");
		assert.deepEqual(h.workers[0].extensions, [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, SPEC_WORKER_EXTENSION]);
		await h.call("agent_spawn", { prompt: "claude task", backend: "claude-code", systemPrompt: "Own words." });
		assert.equal(h.workers[1].systemPrompt, `Own words.\n\n${WORKER_BLOCK}`);
		assert.ok(!h.workers[1].systemPrompt.includes(brief));
		assert.ok(h.workers[1].extensions.includes(SPEC_WORKER_EXTENSION), "the census hook still comes");
	} finally { await h.close(); }
});

test("mode: a worker with bash gets the parent's project mode tools (the -e hook and the copies file); a read-only worker gets the block only", async () => {
	const { PROJECT_TOOLS_FILE_ENV, readWorkerToolsFile } = await import("../mode/project-tools.ts");
	const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "subagents-project-tools-"));
	const h = harness(eventBus(), { agentDir });
	const copy = (id: string, tools: unknown[]) => ({ v: 1, id, dir: `/repo/.sova/minor-modes/${id}`, description: "d", workers: true, tools, text: `# Project minor mode: ${id}`, sha: "a".repeat(64), toolsHash: tools.length ? "b".repeat(64) : "" });
	const tool = { name: "status", description: "s", params: { type: "object", properties: {} }, command: ["./bin/status"], timeoutS: 60 };
	try {
		h.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: [], prompt: "# Project minor mode: release-check", projectModes: [copy("release-check", [tool]), copy("notes", [])] });
		await h.call("agent_spawn", { prompt: "pi task", tools: ["read", "bash"] });
		const w = h.workers.at(-1);
		assert.ok(w.extensions.includes(PROJECT_TOOLS_WORKER_EXTENSION));
		assert.equal(PROJECT_TOOLS_WORKER_EXTENSION, path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "mode", "project-tools-worker.ts"), "the slot path, named for Sova to fill (no file there), by the name older workers' lists carry");
		const file = w.env[PROJECT_TOOLS_FILE_ENV];
		assert.ok(file.startsWith(path.join(agentDir, "sova", "project-tools")));
		assert.deepEqual(readWorkerToolsFile(file).map((c: { id: string }) => c.id), ["release-check"], "only copies with tools");
		await h.call("agent_spawn", { prompt: "read-only task", tools: ["read", "grep"] });
		const ro = h.workers.at(-1);
		assert.ok(!ro.extensions.includes(PROJECT_TOOLS_WORKER_EXTENSION), "a read-only worker never gains a program to run");
		assert.equal(ro.env?.[PROJECT_TOOLS_FILE_ENV], undefined);
		assert.ok(ro.systemPrompt.includes("# Project minor mode: release-check"), "it still gets the block");
		h.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: [], prompt: "# Project minor mode: notes", projectModes: [copy("notes", [])] });
		await h.call("agent_spawn", { prompt: "pi task", tools: ["read", "bash"] });
		assert.ok(!h.workers.at(-1).extensions.includes(PROJECT_TOOLS_WORKER_EXTENSION), "no tools, no hook");
	} finally {
		await h.close();
		fs.rmSync(agentDir, { recursive: true, force: true });
	}
});

// ── al_1: limits said up front, lenient reads, refusals in Sova's words ─────────────────────

/** The tool results a real session recorded, in order. */
const toolResults = (s: Awaited<ReturnType<typeof realSession>>) => s.session.sessionManager.getEntries()
	.filter((e: any) => e.type === "message" && e.message.role === "toolResult")
	.map((e: any) => ({ name: e.message.toolName, isError: e.message.isError, text: e.message.content.map((c: any) => c.text ?? "").join("") }));

test("through pi's own argument check: members and agents as JSON strings are read as lists, shared settings beside agents are filled in, and refusals are Sova's own words", async () => {
	const s = await realSession();
	try {
		s.faux.setResponses([
			fauxAssistantMessage(fauxToolCall("team_create", { name: "Text", objective: "o", members: JSON.stringify([{ role: "a", prompt: "pa" }, { role: "b", prompt: "pb" }]) }), { stopReason: "toolUse" }),
			fauxAssistantMessage(fauxToolCall("team_create", { name: "Count", objective: "o", members: [{ role: "a", prompt: "p", count: 2 }] }), { stopReason: "toolUse" }),
			fauxAssistantMessage(fauxToolCall("team_create", { name: "Odd", objective: "o", members: [{ role: "a", prompt: "p", colour: "red" }] }), { stopReason: "toolUse" }),
			fauxAssistantMessage(fauxToolCall("team_create", { name: "Defaults", objective: "o", defaults: { tools: ["read"] }, members: [{ role: "a", prompt: "p" }] }), { stopReason: "toolUse" }),
			fauxAssistantMessage(fauxToolCall("team_create", { name: "One", objective: "o", members: { role: "a", prompt: "p" } }), { stopReason: "toolUse" }),
			fauxAssistantMessage(fauxToolCall("agent_spawn", { agents: [{ prompt: "x" }, { prompt: "y", effort: "low" }], effort: "low", tools: ["read"] }), { stopReason: "toolUse" }),
			fauxAssistantMessage(fauxToolCall("agent_spawn", { agents: [{ prompt: "x", effort: "high" }, { prompt: "y" }], effort: "low" }), { stopReason: "toolUse" }),
			fauxAssistantMessage(fauxToolCall("agent_spawn", { agents: JSON.stringify([{ prompt: "z" }]) }), { stopReason: "toolUse" }),
			fauxAssistantMessage(fauxToolCall("agent_spawn", { agents: [{}, {}], prompt: "shared" }), { stopReason: "toolUse" }),
			fauxAssistantMessage("done"),
		]);
		await s.session.prompt("go");
		await s.session.waitForIdle?.();
		const r = toolResults(s);
		assert.equal(r.length, 9);
		for (const one of r) assert.doesNotMatch(one.text, /schema is false|must be object|must be array/, "never pi's schema words");
		assert.equal(at(r, 0).isError, false, at(r, 0).text);
		assert.match(at(r, 0).text, /^Created team_01 \(Text\) with 4 member\(s\)/, "the two named and Sova's coordinator and monitor");
		assert.equal(at(r, 1).isError, true);
		assert.match(at(r, 1).text, /^members\[0\] \(a\): count is not a member setting; a member is one role\. Add one member per role instead/);
		assert.equal(at(r, 2).isError, true);
		assert.match(at(r, 2).text, /^members\[0\] \(a\): unknown setting "colour"\. A member takes role, prompt, ownedPaths, backend, model, effort, tools, mcpServers, systemPrompt, cwd, wake, backendOptions, extensions, kind, last\.$/);
		assert.equal(at(r, 3).isError, true);
		assert.match(at(r, 3).text, /^Unsupported team default tools; defaults accept backend, model, effort, backendOptions\. Put tools on each member that needs it\.$/);
		assert.equal(at(r, 4).isError, true);
		assert.match(at(r, 4).text, /^members must be a list of member objects, \[\{"role": "\.\.\.", "prompt": "\.\.\."\}, \.\.\.\], even for one member\.$/);
		assert.equal(at(r, 5).isError, false, at(r, 5).text);
		assert.equal(at(r, 6).isError, true);
		assert.match(at(r, 6).text, /^effort is set beside agents and differently in agents\[0\]: set it in one place/);
		assert.equal(at(r, 7).isError, false, at(r, 7).text);
		assert.equal(at(r, 8).isError, false, at(r, 8).text);
		// Team Text (2 named + coordinator + monitor), the shared-settings pair, the JSON-string agent, the shared-prompt pair; nothing for the refusals.
		assert.equal(s.workers.length, 9);
		assert.deepEqual(s.workers.slice(4, 6).map((w: any) => [w.task, w.effort, w.tools]), [["x", "low", ["read"]], ["y", "low", ["read"]]]);
		assert.equal(s.workers[6].task, "z");
		assert.deepEqual(s.workers.slice(7).map((w: any) => w.task), ["shared", "shared"]);
	} finally { await s.close(); }
});

test("lenient reads stay intent-preserving: every conflict and every missing role, name or objective is refused before anything starts", async () => {
	const h = harness();
	try {
		const refusals: [string, any, RegExp][] = [
			["agent_spawn", { agents: [{ prompt: "x", extensions: ["./a.ts"] }, { prompt: "y" }], extensions: ["./b.ts"] }, /^extensions is set beside agents and differently in agents\[0\]/],
			["agent_spawn", { agents: [{ prompt: "x", cwd: "a" }, { prompt: "y", cwd: "b" }], cwd: "c" }, /^cwd is set beside agents and differently in agents\[0\], agents\[1\]: set it in one place, or give those agents the same value\.$/],
			["agent_spawn", { agents: [{}, { prompt: "own" }], prompt: "shared" }, /^A prompt beside agents is used only when no agent has its own, and agents\[1\] has one: put each task inside its agent\.$/],
			["agent_spawn", { agents: [{ prompt: "x" }, {}] }, /^agents\[1\] has no prompt/],
			["agent_spawn", { agents: [{ prompt: "x" }], count: 2 }, /^count cannot sit beside agents: put it inside each agent that needs it\.$/],
			["agent_spawn", { agents: [{ prompt: "x" }], name: "n", fork: true }, /^name, fork cannot sit beside agents/],
			["agent_spawn", { agents: "not json" }, /^agents must be a list of agent objects/],
			["agent_spawn", { agents: "[1, 2]" }, /^agents must be a list of agent objects/],
			["agent_spawn", { agents: [{ prompt: "x", role: "r" }] }, /^agents\[0\]: unknown setting "role"/],
			["agent_spawn", { prompt: "x", members: [] }, /^Unknown setting "members"/],
			["team_create", { name: "T", objective: "o", members: "a, b" }, /^members must be a list of member objects/],
			["team_create", { name: "T", objective: "o", members: "{\"role\": \"a\", \"prompt\": \"p\"}" }, /^members must be a list of member objects/],
			["team_create", { name: "T", objective: "o", members: [{ prompt: "p" }] }, /^members\[0\] has no role: every member needs a unique role, which Sova never makes up\.$/],
			["team_create", { name: "T", members: [{ role: "a", prompt: "p" }] }, /^Missing objective: give it explicitly; Sova never makes it up\.$/],
			["team_create", { objective: "o", members: [{ role: "a", prompt: "p" }] }, /^Missing name/],
			["team_create", { name: "T", objective: "o", members: [{ role: "a", prompt: "p", fork: true }] }, /^members\[0\] \(a\): fork is for agent_spawn only/],
			["team_create", { name: "T", objective: "o", members: [{ role: "a", prompt: "p", agentType: "x" }] }, /^members\[0\] \(a\): agentType is for agent_spawn only/],
			["team_create", { name: "T", objective: "o", model: "test/model", members: [{ role: "a", prompt: "p" }] }, /^model is a member setting: put it inside each member that needs it\.$/],
			["team_create", { name: "T", objective: "o", members: [{ role: "a", prompt: "p", extensions: "npm:x" }] }, /^members\[0\] \(a\): extensions must be a list of extension sources/],
			["team_add", { team: "T", members: "nope" }, /^members must be a list of member objects/],
		];
		for (const [tool, params, expected] of refusals) {
			const prepared = (() => { try { h.tools.get(tool).prepareArguments(params); return undefined; } catch (error) { return (error as Error).message; } })();
			assert.ok(prepared, `${tool} ${JSON.stringify(params)} is refused before pi's schema check`);
			assert.match(prepared!, expected);
			await assert.rejects(h.call(tool, params), (err: Error) => expected.test(err.message), `${tool} ${JSON.stringify(params)}`);
		}
		assert.equal(h.workers.length, 0, "nothing started");
		// The same value beside and inside is no conflict; a list given as text changes nothing else.
		await h.call("agent_spawn", { agents: [{ prompt: "x", effort: "low" }, { prompt: "y" }], effort: "low", wake: false });
		assert.deepEqual(h.workers.map((w) => [w.task, w.effort, w.wake]), [["x", "low", false], ["y", "low", false]]);
		const team = await h.call("team_create", { name: "Text", objective: "o", members: JSON.stringify([{ role: "a", prompt: "pa", ownedPaths: ["src"] }]) });
		assert.deepEqual(team.details.members.map((m: any) => m.role), ["coordinator", "a", "monitor"]);
		assert.match(team.content[0].text, /ag_04 {2}a {2}running .*owns=src/);
	} finally { await h.close(); }
});

test("running limit: 24 per chat, idle workers included; the refusal names the need per caller, the live count, the idle workers and how many to stop", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("agent_spawn", { prompt: "x", count: 20 });
		h.worker("ag_01").settle();
		h.worker("ag_02").settle();
		const tail = "Stop 1 with agent_kill first, then retry. Idle (waiting) workers you could stop: ag_01 (agent-1), ag_02 (agent-2). Sova stops nothing itself.";
		await assert.rejects(h.call("team_create", { name: "Crew", objective: "o", members: [{ role: "a", prompt: "p" }, { role: "b", prompt: "p" }, { role: "c", prompt: "p" }] }), (err: Error) => {
			assert.equal(err.message, `This team needs 5 workers running: the 3 members you named + the coordinator "coordinator" and monitor "monitor" Sova adds to every team. A chat runs at most 24 workers at once (idle ones, and a team's coordinator and monitor, count); 20 are live now, so 4 more fit. ${tail}`);
			return true;
		});
		await assert.rejects(h.call("agent_spawn", { prompt: "x", count: 5 }), (err: Error) => {
			assert.equal(err.message, `This request starts 5 workers. A chat runs at most 24 workers at once (idle ones count); 20 are live now, so 4 more fit. ${tail}`);
			return true;
		});
		assert.equal(h.workers.length + h.created.length, 20, "nothing started, nothing stopped");
		assert.ok(h.workers.every((w) => w.status !== "killed"), "Sova stops nothing itself");
		// Two named members + coordinator + monitor fit exactly.
		const team = await h.call("team_create", { name: "Crew", objective: "o", members: [{ role: "a", prompt: "p" }, { role: "b", prompt: "p" }] });
		assert.equal(team.details.members.length, 4);
		await assert.rejects(h.call("team_add", { team: "Crew", members: [{ role: "c", prompt: "p" }] }), (err: Error) => {
			assert.equal(err.message, `Adding this member needs 1 worker running. A chat runs at most 24 workers at once (idle ones count); 24 are live now, so 0 more fit. ${tail}`);
			assert.doesNotMatch(err.message, /coordinator|monitor/, "team_add never mentions roles it does not add");
			return true;
		});
		// With nobody idle the refusal says so.
		h.worker("ag_01").status = "running";
		h.worker("ag_02").status = "running";
		await assert.rejects(h.call("agent_spawn", { prompt: "x" }), /This request starts 1 worker\. .*Stop 1 with agent_kill first, then retry\. None is idle: every live worker is busy, so stopping one ends work in progress\. Sova stops nothing itself\.$/);
	} finally { await h.cleanup(); }
});

test("seats: team_create past 24 members, the standing roles included, is refused before anything starts", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await assert.rejects(
			h.call("team_create", { name: "Huge", objective: "o", members: Array.from({ length: 23 }, (_, i) => ({ role: `m${i}`, prompt: "p" })) }),
			/^Error: A team seats 24 members, and this one would have 25: the 23 you named \+ the coordinator "coordinator" and monitor "monitor" Sova adds to every team\. Name at most 22 members; once one ends, team_eject frees its seat for team_add\.$/,
		);
		assert.equal(h.workers.length + h.created.length, 0);
		const full = await h.call("team_create", { name: "Full", objective: "o", members: Array.from({ length: 22 }, (_, i) => ({ role: `m${i}`, prompt: "p" })) });
		assert.equal(full.details.members.length, 24);
	} finally { await h.cleanup(); }
});

test("team members take extensions by agent_spawn's rules, beside their team tools", async () => {
	const h = harness();
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "subagents-member-ext-"));
	try {
		const ext = path.join(dir, "web.ts");
		fs.writeFileSync(ext, "export default () => {};\n");
		const r = await h.call("team_create", { name: "Web", objective: "o", members: [{ role: "researcher", prompt: "p", extensions: [ext] }, { role: "plain", prompt: "p" }] });
		const [coordinator, researcher, plain, monitor] = h.workers;
		assert.ok(researcher.extensions.includes(MEMBER_EXTENSION), "still its team tools");
		assert.ok(researcher.extensions.includes(ext), "and the extension it was given");
		for (const other of [coordinator, plain, monitor]) assert.ok(!other.extensions.includes(ext), `${other.name} only has its own`);
		assert.match(r.content[0].text, new RegExp(`ag_02 {2}researcher .*extensions=${esc(ext)}`));
		const self = path.join(path.dirname(new URL(import.meta.url).pathname), "index.ts");
		await assert.rejects(h.call("team_add", { team: "Web", members: [{ role: "nested", prompt: "p", extensions: [self] }] }), /do not nest/);
		await assert.rejects(h.call("team_add", { team: "Web", members: [{ role: "uninstalled", prompt: "p", extensions: ["npm:definitely-not-installed-xyz"] }] }), /isn't installed/);
		assert.equal(h.workers.length, 4);
	} finally { await h.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("the main chat's team_succeed replaces an ended coordinator or monitor, only when none with that duty is live", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const coordinator = h.worker("ag_01"), monitor = h.worker("ag_03");
		await assert.rejects(h.call("team_succeed", { team: "Crew", role: "coordinator" }), /^Error: coordinator \(ag_01\) is team_01's live coordinator\. A live coordinator hands over itself with its own team_succeed step \(tell it with agent_steer if it should\), so two coordinators are never live at once\./);
		await assert.rejects(h.call("team_succeed", { team: "Crew", role: "dev" }), /^Error: dev is not team_01's coordinator or monitor: the main chat replaces only those, once none is live\. The coordinator coordinator \(ag_01\) succeeds other members/);
		await assert.rejects(h.call("team_succeed", { team: "Crew", role: "monitor" }), /monitor \(ag_03\) is team_01's live monitor/);
		coordinator.exit();
		const r = await h.call("team_succeed", { team: "team_01", role: "coordinator" });
		assert.match(r.content[0].text, /^Started coordinator-2 \(ag_04\) to succeed coordinator \(ag_01\) on pi\/claude-code-cli\/claude-opus-5-5\/medium\. coordinator has already ended; the successor works from the handover note\. The note may be missing \(coordinator had already ended without writing it\); the successor was told so\. It routes team_01 from now on: members report to it, and only it reaches you\.$/);
		const successor = h.worker("ag_04");
		assert.deepEqual([h.memberOf("ag_04")!.duty, h.memberOf("ag_04")!.successorOf, h.memberOf("ag_04")!.orchestrator], ["coordinator", "coordinator", true]);
		assert.match(successor.task, /coordinator has already ended: there is nobody to ask and no team_ready to call/);
		assert.match(successor.task, /Its assignment from the main thread:\nCoordinate this team toward the objective/);
		const events = h.appended.filter((e) => e.customType === "subagents-team-v1").map((e) => e.data.op);
		assert.deepEqual(events, ["create", "add", "eject"], "the ended coordinator's seat is released");
		assert.equal(r.details.successorId, "ag_04");
		// Exactly one live coordinator: the replaced one is ejected, the new one is live.
		await assert.rejects(h.call("team_succeed", { team: "Crew", role: "coordinator" }), /coordinator \(ag_01\) was ejected from team_01/);
		await assert.rejects(h.call("team_succeed", { team: "Crew", role: "coordinator-2" }), /coordinator-2 \(ag_04\) is team_01's live coordinator/);
		// Members now report to the new coordinator.
		const dev = h.worker("ag_02");
		dev.output = "built";
		dev.settle();
		await h.tick();
		await assertItem(h, "ag_04", "report", /^\[Team report from dev \(ag_02\), team_01: finished — routed to you as coordinator\]/);
		// The monitor: replaced once it has ended, told nobody is left to ask.
		monitor.exit();
		const m = await h.call("team_succeed", { team: "Crew", role: "ag_03" });
		assert.match(m.content[0].text, /^Started monitor-2 \(ag_05\) to succeed monitor \(ag_03\)/);
		assert.match(h.worker("ag_05").task, /You take over from the monitor monitor \(ag_03\), which has already ended: there is nobody to ask and no team_ready to call\. Run your standing instruction now/);
		assert.equal(h.memberOf("ag_05")!.duty, "monitor");
	} finally { await h.cleanup(); }
});

test("the guidance the chat reads says to name a kind for every member: team_create's and team_add's text, and /team, which lists what each kind runs on today", async () => {
	const h = await kindsHarness();
	try {
		const create = h.tools.get("team_create");
		for (const d of [create.description as string, h.tools.get("team_add").description as string]) {
			assert.match(d, /Name a work kind for every member \(kind: planning, investigation, routine or complex/);
			assert.match(d, /a member with neither a kind nor a model is refused unless the chat has no helper profile/i);
		}
		assert.ok((create.promptGuidelines as string[]).some((g) => /^Give every team_create and team_add member a kind \(planning, investigation, routine or complex\) chosen by its work/.test(g)));
		assert.match(JSON.stringify(create.parameters), /"kind":\{[^}]*"description":"The member's work kind: planning \(Planning & specs/);
		await h.commands.get("team").handler("Ship the thing", h.ctx);
		const plan = h.messages.at(-1)[0].content as string;
		assert.match(plan, /- Name a kind for every member \(kind: planning, investigation, routine or complex\); Sova runs it on that kind's model from the subagent profile "Claude"/);
		assert.match(plan, /\n {2}- planning \(Planning & specs\): pi\/test\/plan\/high, no fallback; told not to edit\n {2}- investigation \(Investigation\): pi\/test\/look\/low, fallback pi\/test\/model\/medium; told not to edit\n {2}- routine \(Routine implementation\): pi\/test\/fast\/low, fallback pi\/test\/model\/medium\n {2}- complex \(Complex implementation\): pi\/test\/deep\/xhigh, no fallback\n/);
		fs.writeFileSync(path.join(h.agentDir, "subagent-profiles-default.json"), JSON.stringify({ version: 1, default: "off" }));
		await h.commands.get("team").handler("Ship the thing", h.ctx);
		const off = h.messages.at(-1)[0].content as string;
		assert.match(off, /This chat has no helper profile, so no profile routes members: a kind \(planning, investigation, routine or complex\) is optional/);
		assert.doesNotMatch(off, /Name a kind for every member/);
	} finally { await h.cleanup(); }
});

test("every limit is said up front: team_create, team_add and agent_spawn descriptions and the /team planning text", async () => {
	const h = harness();
	try {
		for (const name of ["team_create", "team_add"]) {
			const d = h.tools.get(name).description as string;
			assert.match(d, /no per-request limit/, name);
			assert.match(d, /A team seats 24 members, the coordinator and monitor Sova adds included/, name);
			assert.match(d, /This chat runs at most 24 workers at once, idle ones and every team member \(coordinator and monitor included\) counted/, name);
			assert.match(d, /members must be a list of member objects/, name);
			assert.match(d, /count, fork, agentType and any other setting are refused/, name);
			// Every team gets Sova's coordinator and monitor: the chat names only the workers, and is told the cost.
			assert.match(d, /Every team gets a coordinator and a monitor from Sova/, name);
			assert.match(d, /2 more workers than/, name);
			assert.match(d, /small independent jobs are cheaper as separate workers/, name);
			// No lead mark and no way to leave a standing role out. (The word "off" itself is part of the
			// briefing switch a team tool now names; what must never appear is a setting that disables them.)
			assert.doesNotMatch(d, /orchestrator|defaults\.(coordinator|monitor)|(coordinator|monitor)\s*[:=]\s*(off|false|disabled)/, `${name}: no lead mark and no way to leave a role out`);
			assert.match(d, /Only the coordinator hands a member over to a successor \(its team_succeed\); once no coordinator is live, the main chat can start a replacement with team_succeed\./, name);
		}
		const spawn = h.tools.get("agent_spawn");
		assert.match(spawn.description, /Limits: no per-request limit; this chat runs at most 24 workers at once, idle ones and team members/);
		assert.match(spawn.description, /name, count, fork and agentType go inside each agent/);
		assert.doesNotMatch(JSON.stringify(spawn.parameters), /maxItems|"maximum"/, "no per-request cap in the schema");
		assert.doesNotMatch(JSON.stringify(h.tools.get("team_create").parameters), /maxItems":8|"maximum":8/);
		assert.equal(typeof h.tools.get("team_succeed").execute, "function", "the main chat's replacement tool");
		await h.commands.get("team").handler("Ship the thing", h.ctx);
		const plan = h.messages.at(-1)[0].content as string;
		assert.match(plan, /Limits: no per-request limit\. A team seats 24 members/);
		assert.match(plan, /at most 24 workers at once/);
	} finally { await h.close(); }
});

test("the declared schema lets members and agents be a list or a string (as a host that checks it, the Claude Code CLI, sees it), so readList judges the string", () => {
	const h = harness();
	const list = JSON.stringify([{ role: "a", prompt: "p" }]);
	// A member's prompt is optional in the declared contract (a member may be named with its role alone while
	// Team briefing is on), so the shape the schema still refuses is a member with no role: the refusal of a
	// taskless member while the switch is off is Sova's own, at the call (asserted below).
	const cases: [string, Record<string, unknown>, Record<string, unknown>][] = [
		["team_create", { name: "T", objective: "o", members: list }, { name: "T", objective: "o", members: [{ prompt: "p" }] }],
		["team_add", { team: "T", members: list }, { team: "T", members: [{ prompt: "p" }] }],
		["agent_spawn", { agents: JSON.stringify([{ prompt: "x" }]) }, { agents: [{ name: "x" }] }],
	];
	for (const [name, ok, bad] of cases) {
		const tool = h.tools.get(name);
		// The schema as declared to a model or an MCP host: JSON, typebox's symbols gone.
		for (const parameters of [tool.parameters, JSON.parse(JSON.stringify(tool.parameters))]) {
			const asTool = { name, description: "", parameters };
			assert.doesNotThrow(() => validateToolArguments(asTool as any, { type: "toolCall", id: "1", name, arguments: ok } as any), `${name} accepts a string`);
			assert.throws(() => validateToolArguments(asTool as any, { type: "toolCall", id: "1", name, arguments: bad } as any), `${name} still checks the list form (an item without its role)`);
		}
		const key = name === "agent_spawn" ? "agents" : "members";
		const declared = JSON.parse(JSON.stringify(tool.parameters)).properties[key];
		assert.deepEqual(declared.anyOf.map((s: any) => s.type).sort(), ["array", "string"], `${name}.${key} is array | string`);
	}
	// Team briefing is standard: a member named without a task is taken before pi's schema check, never refused there.
	assert.doesNotThrow(
		() => h.tools.get("team_create").prepareArguments?.({ name: "T", objective: "o", members: [{ role: "a" }] }),
		"team_create takes a taskless member",
	);
	// team_add cannot know a team's own mode from its arguments (a team keeps the mode it was created with,
	// §app.team-briefing/mode): its call reads the team's record, and teams.test.ts pins both directions.
	assert.doesNotThrow(() => h.tools.get("team_add").prepareArguments?.({ team: "T", members: [{ role: "a" }] }), "team_add's arguments are permissive; the team's record decides");
});

// ── Team inbox (§app.teams/inbox) ─────────────────────────────────────────

test("team_inbox is served by the parent, the inbox's only writer: list, open, done, sent; a mark racing a new delivery keeps the new item", async () => {
	const h = teamHarness();
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const leadDir = h.memberOf("ag_01")!.dir /* Sova's coordinator */, devDir = h.memberOf("ag_02")!.dir;
		await h.ask("ag_01", { type: "message", to: "dev", subject: "Task 1", message: "Write the parser." });
		await h.ask("ag_01", { type: "message", to: "dev", message: "FYI\nthe schema moved." });
		const list = await h.ask("ag_02", { type: "inbox" });
		assert.equal(list.ok, true);
		assert.match(list.text, /^2 open items:\n- i_1 \[new\] message from coordinator — Task 1 \(\d\d:\d\d:\d\d\)\n- i_2 \[new\] message from coordinator — FYI \(\d\d:\d\d:\d\d\)\nteam_inbox open <ids>/);
		const opened = await h.ask("ag_02", { type: "inbox", action: "open", ids: ["i_1"] });
		assert.match(opened.text, /^i_1 message from coordinator \(ag_01\) · [^\n]+ · read\nSubject: Task 1\nWrite the parser\.\n\n\(2 open left\)$/, "open ends with the count of open items left");
		// The race: dev marks both addressed while the coordinator's next message is being delivered, in the same poll.
		const doneId = requestId(), msgId = requestId();
		writeRequest(devDir, { version: 1, id: doneId, at: Date.now(), type: "inbox", action: "done", ids: ["i_1", "i_2"], note: "handled" });
		writeRequest(leadDir, { version: 1, id: msgId, at: Date.now(), type: "message", to: "dev", message: "A new task" });
		const [done, sent] = await Promise.all([awaitResponse(devDir, doneId, 3000, undefined, 5), awaitResponse(leadDir, msgId, 3000, undefined, 5)]);
		assert.match(done!.text, /^Marked addressed: i_1, i_2 \(note: handled\)\. [01] open left\.$/);
		assert.equal(sent!.text, "Queued for dev (ag_02): item i_3");
		assert.deepEqual(readMemberItems(devDir).map((i) => [i.id, i.status, i.note ?? ""]), [["i_1", "addressed", "handled"], ["i_2", "addressed", "handled"], ["i_3", "new", ""]], "the new item is kept");
		// The sender looks up status and note; it is never woken for it.
		const steersBefore = h.workers[0].steerCount;
		const lookup = await h.ask("ag_01", { type: "inbox", action: "sent" });
		assert.match(lookup.text, /^Items you sent \(newest last\):\ni_1 → dev \(ag_02\) \[closed by dev\] message: Task 1 · note: handled\ni_2 → dev \(ag_02\) \[closed by dev\] message: FYI · note: handled\ni_3 → dev \(ag_02\) \[new\] message: A new task$/);
		await pause(50);
		assert.equal(h.workers[0].steerCount, steersBefore);
		// Marks only what the member holds.
		const bad = await h.ask("ag_02", { type: "inbox", action: "done", ids: ["i_9"] });
		assert.equal(bad.ok, false);
		assert.match(bad.text, /No item i_9/);
		assert.equal((await h.ask("ag_01", { type: "inbox", action: "done", ids: ["i_3"] })).ok, false, "the coordinator cannot mark dev's item");
		// The roster carries each member's open count; over 50, the queued answer says so.
		assert.match((await h.ask("ag_01", { type: "roster" })).text, /ag_02 dev \[pi, has team tools\] working \(running\) · context — · 1 open item · owns/);
		let last = "";
		for (let i = 0; i < 50; i++) last = (await h.ask("ag_01", { type: "message", to: "dev", message: `m${i}` })).text;
		assert.match(last, /^Queued for dev \(ag_02\): item i_\w+ · dev has 51 open items$/);
		assert.match((await h.call("team_list")).content[0].text, /ag_02 dev \[pi\] working \(running\) · context — · 51 open items/);
	} finally { await h.cleanup(); }
});

test("a question moved to a successor keeps its id and sender; the successor's reply marks it addressed in the asker's lookup; a message to the replaced member is forwarded", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }, { role: "qa", prompt: "test" }] });
		const coordinator = h.worker("ag_01");
		const asked = await h.ask("ag_02", { type: "question", message: "Which schema?" });
		const qid = itemId(asked.text);
		// The coordinator hands over to coordinator-2 (ag_05).
		await h.ask("ag_01", { type: "succeed", to: "coordinator" });
		h.writeNote("coordinator");
		await h.tick();
		const next = h.worker("ag_05");
		assert.equal(next?.name, "coordinator-2");
		const own = await h.ask("ag_03", { type: "message", to: "coordinator-2", message: "hello successor" });
		const ownId = itemId(own.text);
		// Its turn ends and lists the question (a new turn); team_ready then retires it when that turn ends.
		coordinator.settle();
		await waitFor(() => readMemberItems(h.memberOf("ag_01")!.dir).find((i) => i.id === qid)?.listedAt, "the question listed to the old coordinator");
		assert.match((await h.ask("ag_05", { type: "ready" })).text, /still in a turn/);
		coordinator.settle();
		await h.tick();
		const nextDir = h.memberOf("ag_05")!.dir;
		await waitFor(() => readMemberItems(nextDir).some((i) => i.id === qid), "the open question moved to the successor");
		const moved = readMemberItems(nextDir).find((i) => i.id === qid)!;
		assert.deepEqual([moved.kind, moved.from.workerId, moved.to.workerId, moved.movedFrom?.[0]?.workerId, moved.movedFrom?.[0]?.why], ["question", "ag_02", "ag_05", "ag_01", "handover"]);
		assert.ok(!readMemberItems(h.memberOf("ag_01")!.dir).some((i) => i.id === qid), "it left the old inbox");
		const ownBefore = readMemberItems(nextDir).find((i) => i.id === ownId)!;
		// coordinator-2 answers with replyTo: the question is addressed, and the asker's lookup follows the move.
		const answer = await h.ask("ag_05", { type: "message", to: "dev", message: "Use v2.", replyTo: qid });
		assert.equal(answer.ok, true, answer.text);
		const lookup = await h.ask("ag_02", { type: "inbox", action: "sent" });
		assert.match(lookup.text, new RegExp(`${qid} → coordinator-2 \\(ag_05\\) \\[answered in i_\\w+\\] question: Which schema\\?$`, "m"));

		assert.deepEqual(readMemberItems(nextDir).find((i) => i.id === ownId), ownBefore, "its other items are unchanged");
		// A message to the retired coordinator now reaches its successor, and the sender is told.
		await waitFor(() => coordinator.status === "killed", "the old coordinator retired");
		const fwd = await h.ask("ag_03", { type: "message", to: "coordinator", message: "status?" });
		assert.equal(fwd.ok, true, fwd.text);
		assert.match(fwd.text, /^Queued for coordinator-2 \(ag_05\): item (i_\w+) — coordinator \(ag_01\) was replaced: forwarded to coordinator-2 \(ag_05\)$/);
		const fid = itemId(fwd.text);
		assert.deepEqual(readMemberItems(nextDir).find((i) => i.id === fid)?.movedFrom?.map((m) => [m.workerId, m.why]), [["ag_01", "forward"]], "it records whom it was first sent to");
		// The successor cannot reach itself through its predecessor.
		assert.match((await h.ask("ag_05", { type: "message", to: "coordinator", message: "x" })).text, /was succeeded by you/);
	} finally { await h.cleanup(); }
});

/** Hold a fake worker's next steer until the returned release is called (a delivery in progress). */
function holdNextSteer(w: any): () => void {
	let release!: () => void;
	const gate = new Promise<void>((r) => (release = r));
	const orig = w.steer;
	let first = true;
	w.steer = async function (this: any, ...args: any[]) {
		if (first) {
			first = false;
			await gate;
			w.steer = orig;
		}
		return orig.apply(this, args);
	};
	return release;
}

test("inbox lifecycle: every Sova notice and handover instruction gets through while the recipient's first steer is still held (R2-R8)", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }, { role: "qa", prompt: "test" }] });
		const coordinator = h.worker("ag_01"), dev = h.worker("ag_02"), monitor = h.worker("ag_04");
		const itemsOf = (id: string) => readMemberItems(h.memberOf(id)!.dir);
		// The main chat's steer to the idle coordinator is in progress (held).
		coordinator.status = "waiting";
		const releaseCoordinator = holdNextSteer(coordinator);
		const steering = h.call("agent_steer", { id: "ag_01", message: "Status?" });
		await pause(20);
		// R2: a completion while it is held is stored at once as a report item.
		dev.output = "built it";
		dev.settle();
		await waitFor(() => itemsOf("ag_01").some((i) => i.kind === "report"), "the report stored");
		// R8: so is the additions notice; team_add says it was queued, never "could not tell".
		const added = await h.call("team_add", { team: "Crew", members: [{ role: "docs", prompt: "Write docs." }] });
		assert.match(added.content[0].text, /Queued for coordinator coordinator \(ag_01\): item i_\w+, naming the new member\(s\)/);
		assert.doesNotMatch(added.content[0].text, /could not/);
		releaseCoordinator();
		assert.equal((await steering).details?.accepted ?? true, true);
		// The steer took it into a turn; when that turn ends, both items are listed in one wake.
		coordinator.settle();
		await waitFor(() => /report from dev[\s\S]*notice from main thread/.test(coordinator.lastSteer?.message ?? ""), "report and notice listed together");
		// R3: a wake_nudge fire while the monitor's first steer is held.
		const releaseMonitor = holdNextSteer(monitor);
		const toMonitor = h.call("agent_steer", { id: "ag_04", message: "check now" });
		await h.ask("ag_04", { type: "nudge", nudge: { action: "schedule", delay: "10m", reason: "next check" } });
		h.timers.at(-1)!.fn();
		assert.ok(itemsOf("ag_04").some((i) => i.kind === "notice" && i.urgent && i.subject === "[wake_nudge n1] next check"), "the fire is stored at once");
		releaseMonitor();
		await toMonitor;
		await waitFor(() => monitor.lastSteer?.message.includes("[wake_nudge n1]"), "the fire listed after the held steer");
		// R7: team_succeed's "write your note" redirect waits behind dev's held delivery, and is never refused for it.
		dev.status = "waiting";
		const releaseDev = holdNextSteer(dev);
		const more = h.call("agent_steer", { id: "ag_02", message: "more work" });
		await pause(20);
		const succeed = h.ask("ag_01", { type: "succeed", to: "dev" });
		await pause(50);
		releaseDev();
		await more;
		const started = await succeed;
		assert.equal(started.ok, true, started.text);
		assert.match(started.text, /^Handover started: dev \(ag_02\) was told to write its handover note/);
		const order = dev.steered.slice(-2).map((s: any) => [s.message.split("\n")[0], s.mode]);
		assert.deepEqual(order, [["more work", undefined], ["[Handover from coordinator coordinator (ag_01), team_01]", "redirect"]], "after the delivery in progress, never ahead of it");
		// R6 + R5: the "your successor has started" instruction waits behind another held delivery; the
		// result says dev was told, and the coordinator's handover item says so too.
		const releaseDev2 = holdNextSteer(dev);
		const again = h.call("agent_steer", { id: "ag_02", message: "and this" });
		await pause(20);
		h.writeNote("dev");
		await pause(80);
		releaseDev2();
		await again;
		const handover = await assertItem(h, "ag_01", "handover", /^\[Handover in team_01: dev's note is written\]\nStarted dev-2 \(ag_\d+\) to succeed dev \(ag_02\) [^\n]*\. dev was told to brief it;/);
		assert.equal(handover.from.role, "Sova");
		assert.match(dev.steered.at(-1).message, /Your successor dev-2 \(ag_\d+\) has started/);
		assert.equal(dev.steered.at(-1).mode, "redirect");
	} finally { await h.cleanup(); }
});

test("inbox lifecycle: a successor's start names honestly whether the old monitor could be told to brief it", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const monitor = h.worker("ag_03");
		// The old monitor's process takes no delivery any more (its briefing request is refused): not told.
		monitor.steer = async () => ({ ok: false, reason: "The worker's process did not start" });
		const r = await h.ask("ag_01", { type: "succeed", to: "monitor" });
		assert.equal(r.ok, true, r.text);
		assert.doesNotMatch(r.text, /monitor was told to brief it/);
		assert.match(r.text, /monitor could not be told to brief it \(/);
	} finally { await h.cleanup(); }
});

test("inbox lifecycle: a member that ends with no successor returns its open items, one notice per sender; Sova's go to the coordinator, the main thread's to the main chat", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }, { role: "qa", prompt: "test" }] });
		const coordinator = h.worker("ag_01"), qa = h.worker("ag_03"), monitor = h.worker("ag_04");
		const itemsOf = (id: string) => readMemberItems(h.memberOf(id)!.dir);
		// A member's item: dev → qa, then qa stops.
		const sent = await h.ask("ag_02", { type: "message", to: "qa", message: "Please test the parser" });
		const id = itemId(sent.text);
		qa.exit();
		const back = await assertItem(h, "ag_02", "notice", new RegExp(`^\\[Not addressed: 1 item\\(s\\) returned from qa \\(ag_03\\), team_01 — it ended, with no successor\\]\\n- ${id} message sent [^\\n]* — Please test the parser\\n`));
		assert.deepEqual([back.from, back.subject], [{ role: "Sova", workerId: "parent" }, "Not addressed: 1 item(s) returned from qa (ag_03)"]);
		assert.match(back.body, /agent_resume ag_03\.$/);
		assert.equal(itemsOf("ag_03").find((i) => i.id === id)?.returned?.why, "not addressed: it ended");
		// Sova's item (a wake_nudge fire) held by the monitor goes to the routing coordinator.
		await h.ask("ag_04", { type: "nudge", nudge: { action: "schedule", delay: "10m", reason: "next check" } });
		h.timers.at(-1)!.fn();
		await waitFor(() => itemsOf("ag_04").some((i) => i.subject.startsWith("[wake_nudge n1]")), "the fire stored");
		monitor.exit();
		await assertItem(h, "ag_01", "notice", /^\[Not addressed: 1 item\(s\) returned from monitor \(ag_04\), team_01 — it ended, with no successor\]\n- i_\w+ notice \(urgent\) sent [^\n]* — \[wake_nudge n1\] next check[\s\S]*These were Sova's notices to monitor/);
		// The coordinator ends: the main thread's item (an additions notice) comes back to the main chat, starting no turn.
		await h.call("team_add", { team: "Crew", members: [{ role: "docs", prompt: "Write docs." }] });
		h.messages.length = 0;
		coordinator.exit();
		const notices = h.parentMessages("team-notice");
		assert.ok(notices.length >= 1, "returned to the main chat");
		assert.ok(notices.every(([, opts]: any[]) => opts.triggerTurn === false && opts.deliverAs === "followUp"));
		assert.ok(notices.some(([m]: any[]) => /^\[Not addressed: \d+ item\(s\) returned from coordinator \(ag_01\), team_01 — it ended, with no successor\][\s\S]*1 member\(s\) added: docs/.test(m.content)), notices.map(([m]: any[]) => m.content).join("\n---\n"));
		assert.equal(readMemberItems(h.memberOf("ag_01")!.dir).filter((i) => i.kind !== "instruction" && !i.returned && i.status !== "addressed").length, 0, "nothing left open");
	} finally { await h.cleanup(); }
});

test("inbox lifecycle: at retirement the old member's open items move to its successor, ids and senders kept, and are listed to it", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }, { role: "qa", prompt: "test" }] });
		const dev = h.worker("ag_02");
		const devDir = h.memberOf("ag_02")!.dir;
		const sent = await h.ask("ag_03", { type: "message", to: "dev", message: "Found a bug in parse()" });
		const id = itemId(sent.text);
		// A second item, so the wake at dev's turn end lists both by subject (a lone item would show in full, opened).
		const other = /item (i_\w+)/.exec((await h.ask("ag_03", { type: "message", to: "dev", message: "And the lexer" })).text)![1];
		await h.ask("ag_01", { type: "succeed", to: "dev" });
		h.writeNote("dev");
		dev.status = "running";
		dev.settle();
		await waitFor(() => h.worker("ag_05"), "dev-2 started");
		const successor = h.worker("ag_05");
		assert.equal(successor.name, "dev-2");
		assert.ok(readMemberItems(devDir).some((i) => i.id === id), "still dev's until it is retired");
		const ready = await h.ask("ag_05", { type: "ready" });
		assert.equal(ready.ok, true, ready.text);
		dev.settle(); // its turn (the "successor started" redirect) ends: it is retired now
		await waitFor(() => readMemberItems(h.memberOf("ag_05")!.dir).some((i) => i.id === id), "moved to dev-2");
		const moved = readMemberItems(h.memberOf("ag_05")!.dir).find((i) => i.id === id)!;
		assert.deepEqual([moved.from, moved.to, moved.movedFrom?.map((m) => [m.workerId, m.role, m.why])], [{ role: "qa", workerId: "ag_03" }, { role: "dev-2", workerId: "ag_05" }, [["ag_02", "dev", "handover"]]]);
		assert.ok(!readMemberItems(devDir).some((i) => i.id === id), "gone from dev's inbox");
		assert.equal(moved.status, "new", "new to its new holder");
		assert.ok(readMemberItems(h.memberOf("ag_05")!.dir).some((i) => i.id === other), "both listed-but-unopened items moved");
		successor.settle(); // busy on its first task: a normal item is listed when that turn ends
		await waitFor(() => (successor.steered ?? []).some((s: any) => s.message.includes(`${id} message from qa (sent to dev) — Found a bug in parse()`)), "listed to dev-2");
		await waitFor(() => dev.status === "killed", "dev retired");
		// Nothing came back as "not addressed": the successor has it.
		assert.ok(!readMemberItems(h.memberOf("ag_03")!.dir).some((i) => /Not addressed/.test(i.body)));
	} finally { await h.cleanup(); }
});

test("a message to a member that ended while its successor is still to start is queued and moves to the successor; with none started it goes back to its sender", async () => {
	for (const startsSuccessor of [true, false]) {
		const h = coordinatedHarness(DEFAULTS_FILE);
		try {
			await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "counter", prompt: "count" }, { role: "writer", prompt: "write" }] });
			const counter = h.worker("ag_02");
			await h.ask("ag_01", { type: "succeed", to: "counter" });
			// Its process is going away (not live, not yet finished): the succession is still pending.
			counter.isStopping = () => true;
			const sent = await h.ask("ag_03", { type: "message", to: "counter", message: "Which files are done?" });
			assert.equal(sent.ok, true, sent.text);
			assert.match(sent.text, /^Queued for counter \(ag_02\): item (i_\w+) — counter has ended and its successor is starting: the item moves to it$/);
			const id = itemId(sent.text);
			assert.deepEqual(readMemberItems(h.memberOf("ag_02")!.dir).filter((i) => i.id === id).map((i) => [i.kind, i.from.role, i.status]), [["message", "writer", "new"]]);
			// team_steer has no inbox to wait in: refused, saying why.
			assert.match((await h.ask("ag_01", { type: "steer", to: "counter", message: "x" })).text, /has ended and its successor is still starting/);
			if (!startsSuccessor) {
				// Every seat taken (the old member still holds its own): the successor cannot start.
				await h.call("team_add", { team: "Crew", members: Array.from({ length: 20 }, (_, i) => ({ role: `filler${i}`, prompt: `p${i}`, wake: false })) });
			}
			counter.exit();
			await h.tick(60);
			if (startsSuccessor) {
				const next = h.worker("ag_05");
				assert.equal(next?.name, "counter-2");
				await waitFor(() => readMemberItems(h.memberOf("ag_05")!.dir).some((i) => i.id === id), "the item moved to counter-2");
				const moved = readMemberItems(h.memberOf("ag_05")!.dir).find((i) => i.id === id)!;
				assert.deepEqual([moved.from.workerId, moved.movedFrom?.[0]?.workerId, moved.status], ["ag_03", "ag_02", "new"]);
			} else {
				assert.equal(h.workers.some((w: any) => w.name === "counter-2"), false, "no successor started");
				await waitFor(() => readMemberItems(h.memberOf("ag_02")!.dir).find((i) => i.id === id)?.returned, "the item returned");
				await waitFor(() => readMemberItems(h.memberOf("ag_03")!.dir).some((i) => i.kind === "notice" && i.body.includes(id)), "the sender told it was not addressed");
			}
		} finally { await h.cleanup(); }
	}
});

// ── Inbox zero at every end (§app.teams/inbox "Moving and returning", §app.teams/inbox-zero) ──

test("inbox zero: a member stopped with an opened item gets no not-addressed notice for it; it closes automatically, the question and the unopened item go back", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }, { role: "qa", prompt: "test" }] });
		const qa = h.worker("ag_03");
		const idOf = (r: { text: string }) => itemId(r.text);
		const news = idOf(await h.ask("ag_02", { type: "message", to: "qa", message: "FYI: the schema moved" }));
		const question = idOf(await h.ask("ag_02", { type: "message", to: "qa", message: "Which port?", needsReply: true }));
		const unopened = idOf(await h.ask("ag_02", { type: "message", to: "qa", message: "Later: the docs" }));
		// qa opens the news and the question in its running turn, closes neither, and is stopped.
		assert.equal((await h.ask("ag_03", { type: "inbox", action: "open", ids: [news, question] })).ok, true);
		qa.exit();
		const back = await assertItem(h, "ag_02", "notice", /^\[Not addressed: 2 item\(s\) returned from qa \(ag_03\)/);
		assert.doesNotMatch(back.body, new RegExp(`${news}\\b`), "handled news is never returned as not addressed");
		assert.match(back.body, new RegExp(`${question} question`));
		assert.match(back.body, new RegExp(`${unopened} message`));
		const items = readMemberItems(h.memberOf("ag_03")!.dir);
		const closed = items.find((i) => i.id === news)!;
		assert.deepEqual([closed.status, closed.closedBy, closed.note, closed.returned], ["addressed", "auto", "closed automatically: seen, not closed by qa", undefined]);
		assert.ok(items.find((i) => i.id === question)?.returned, "an unanswered question always goes back");
		assert.ok(items.find((i) => i.id === unopened)?.returned, "an unopened item is never closed for it");
	} finally { await h.cleanup(); }
});

test("inbox zero: at retirement an item the old member opened closes automatically and never reaches the successor; an unopened one moves", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }, { role: "qa", prompt: "test" }] });
		const dev = h.worker("ag_02");
		const devDir = h.memberOf("ag_02")!.dir;
		const idOf = (r: { text: string }) => itemId(r.text);
		// Three items: the wake at dev's turn end lists them by subject (none opened); dev opens one in that turn.
		const seen = idOf(await h.ask("ag_03", { type: "message", to: "dev", message: "FYI: CI is green" }));
		const unseen = idOf(await h.ask("ag_03", { type: "message", to: "dev", message: "Found a bug in parse()" }));
		const unseen2 = idOf(await h.ask("ag_03", { type: "message", to: "dev", message: "And the lexer" }));
		await h.ask("ag_01", { type: "succeed", to: "dev" });
		h.writeNote("dev");
		dev.status = "running";
		dev.settle();
		await waitFor(() => h.worker("ag_05"), "dev-2 started");
		const successor = h.worker("ag_05");
		await h.ask("ag_02", { type: "inbox", action: "open", ids: [seen] });
		assert.equal((await h.ask("ag_05", { type: "ready" })).ok, true);
		dev.settle();
		await waitFor(() => readMemberItems(h.memberOf("ag_05")!.dir).some((i) => i.id === unseen), "the unopened item moved to dev-2");
		assert.ok(readMemberItems(h.memberOf("ag_05")!.dir).some((i) => i.id === unseen2));
		assert.ok(!readMemberItems(h.memberOf("ag_05")!.dir).some((i) => i.id === seen), "handled news never moves to the successor");
		const closed = readMemberItems(devDir).find((i) => i.id === seen)!;
		assert.deepEqual([closed.status, closed.closedBy], ["addressed", "auto"]);
		successor.settle();
		await waitFor(() => (successor.steered ?? []).some((s: any) => s.message.includes(unseen)), "listed to dev-2");
		assert.ok(!(successor.steered ?? []).some((s: any) => s.message.includes(seen)), "never listed to dev-2");
		assert.ok(!readMemberItems(h.memberOf("ag_03")!.dir).some((i) => /Not addressed/.test(i.body)));
	} finally { await h.cleanup(); }
});

test("inbox zero: a report names what its member left open after the safety net; nothing open, no line", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }, { role: "qa", prompt: "test" }] });
		const dev = h.worker("ag_02"), qa = h.worker("ag_03");
		const idOf = (r: { text: string }) => itemId(r.text);
		const news = idOf(await h.ask("ag_03", { type: "message", to: "dev", message: "FYI: CI is green" }));
		const question = idOf(await h.ask("ag_03", { type: "message", to: "dev", message: "Which port?", needsReply: true }));
		const unopened = idOf(await h.ask("ag_03", { type: "message", to: "dev", message: "Later: docs" }));
		await h.ask("ag_02", { type: "inbox", action: "open", ids: [news, question] });
		dev.output = "built it";
		dev.settle();
		const report = await assertItem(h, "ag_01", "report", /Team report from dev/);
		assert.ok(report.body.endsWith(`[Left open: ${question} question from qa (opened); ${unopened} message from qa (unopened)]`), report.body);
		assert.doesNotMatch(report.body, new RegExp(`${news}\\b`), "the news closed at the turn's end, before the report");
		qa.output = "tested";
		qa.settle();
		const second = await assertItem(h, "ag_01", "report", /Team report from qa/);
		assert.doesNotMatch(second.body, /Left open/);
	} finally { await h.cleanup(); }
});

test("inbox zero: the roster shows each member's unanswered question and its wait, and one team line split by who closed", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }, { role: "qa", prompt: "test" }] });
		const idOf = (r: { text: string }) => itemId(r.text);
		await h.ask("ag_03", { type: "message", to: "dev", message: "Which port?", needsReply: true });
		const fyi = idOf(await h.ask("ag_03", { type: "message", to: "dev", message: "FYI" }));
		const other = idOf(await h.ask("ag_03", { type: "message", to: "dev", message: "Another" }));
		await h.ask("ag_02", { type: "inbox", action: "done", ids: [fyi] });
		const roster = (await h.ask("ag_01", { type: "roster" })).text;
		assert.match(roster, /ag_02 dev \[pi, has team tools\] working \(running\) · context — · 2 open items \(1 question unanswered under 1 min\) · owns/);
		assert.match(roster, /\nInbox: \d+ open · closed by members 1 · automatically 0$/);
		assert.match((await h.call("team_list")).content[0].text, /\n {2}Inbox: \d+ open · closed by members 1 · automatically 0(\n|$)/);
		assert.ok(other);
	} finally { await h.cleanup(); }
});

// ── Inbox zero: the safety net at a member's settle, both measurement settings (§app.teams/inbox-zero) ──

test("inbox zero: a seen item the member did not close closes automatically when its turn ends; a reply closes any item; needsReply is a question that waits", async () => {
	const h = teamHarness();
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] /* after Sova's coordinator, ag_01 */ });
		const dev = h.workers.find((w: any) => w.id === "ag_02");
		const devDir = h.memberOf("ag_02")!.dir;
		const idOf = (r: { text: string }) => itemId(r.text);
		const fyi = idOf(await h.ask("ag_01", { type: "message", to: "dev", message: "FYI: CI is green" }));
		const ask = idOf(await h.ask("ag_01", { type: "message", to: "dev", message: "Ping me when the parser builds" }));
		const q = idOf(await h.ask("ag_01", { type: "message", to: "dev", message: "Which port?", needsReply: true }));
		const item = (id: string) => readMemberItems(devDir).find((i) => i.id === id)!;
		assert.equal(item(q).kind, "question", "needsReply makes it a question");
		await h.ask("ag_02", { type: "inbox", action: "open", ids: [fyi] });
		// dev's first turn ends without closing it.
		dev.settle();
		await waitFor(() => dev.steerCount === 1, "the wake for what still waits");
		const wake = dev.lastSteer.message;
		assert.match(wake, new RegExp(`^\\[Team inbox: 2 new — [^\\n]*\\]\\n- ${ask} message from coordinator — Ping me when the parser builds\\n- ${q} question from coordinator — Which port\\?\\n`), "subjects only");
		assert.match(wake, new RegExp(`\\[Open your inbox first: team_inbox open ${ask} ${q} `), "an idle member's turn starts with the gate");
		assert.deepEqual([item(fyi).status, item(fyi).closedBy, item(fyi).note], ["addressed", "auto", "closed automatically: seen, not closed by dev"]);
		assert.doesNotMatch(wake, /Still open/);
		// The member works its next turn: it opens both, answers one with replyTo, leaves the question.
		await h.ask("ag_02", { type: "inbox", action: "open", ids: [ask, q] });
		const reply = await h.ask("ag_02", { type: "message", to: "coordinator", message: "It builds.", replyTo: ask });
		assert.equal(reply.ok, true, reply.text);
		assert.deepEqual([item(ask).status, item(ask).closedBy], ["addressed", "reply"], "a reply closes any item, not only a question");
		assert.match(item(ask).note!, /^answered in i_\w+$/);
		dev.settle();
		await pause(60);
		assert.deepEqual([item(fyi).status, item(fyi).closedBy], ["addressed", "auto"], "still closed");
		assert.equal(item(q).status, "read", "a question is never closed automatically");
		const sent = (await h.ask("ag_01", { type: "inbox", action: "sent" })).text;
		assert.match(sent, new RegExp(`${fyi} → dev \\(ag_02\\) \\[closed automatically\\] message: FYI: CI is green$`, "m"));
		assert.match(sent, new RegExp(`${ask} → dev \\(ag_02\\) \\[answered in i_\\w+\\] message: `));
		assert.match(sent, new RegExp(`${q} → dev \\(ag_02\\) \\[read\\] question: Which port\\?$`, "m"));
	} finally { await h.cleanup(); }
});

// ── Runtime fallback of standing roles (§teams.defaults/runtime-fallback) ─────────────────────
/** The real Ollama error a monitor whose monthly quota ran out ends every turn with. */
const OLLAMA_MONTHLY = '429: {"message":"you (alex) have reached your monthly usage limit, add usage credits: …"}';
/** The text a Claude Code member's turn ends with once the bridge has tried every Claude login (the CLI's own synthetic message, claude-code/tests/fixtures/failures/limit-rejected.ndjson; session-bridge.ts fail()). */
const CLAUDE_ALL_LOGINS_OUT = "You've hit your limit · resets 3pm";
/** A plain rate limit: retried where it happens, never a switch. */
const PLAIN_429 = '429: {"code":"1302","message":"Rate limit reached for requests"}';
const MONITOR_PRIMARY = { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", effort: "low" };
const FALLBACK_FILE = {
	...DEFAULTS_FILE,
	coordinator: { ...DEFAULTS_FILE.coordinator, fallback: { backend: "pi", model: "test/model", effort: "high" } },
	monitor: { ...DEFAULTS_FILE.monitor, primary: MONITOR_PRIMARY, fallback: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" } },
};
/** A coordinated harness whose registry also knows the Ollama model the monitor's primary names. */
function fallbackHarness(file: unknown = FALLBACK_FILE, policyFile?: string) {
	const h = coordinatedHarness(file, policyFile ? { policyFile } : {});
	h.ctx.modelRegistry.find = (p: string, m: string) => ((p === "test" && m === "model") || (p === "ollama-cloud" && m === "deepseek-v4.1-flash") ? { provider: p, id: m } : undefined);
	return h;
}
/** One failed turn, as the fold settles it: parked in `waiting`, task outcome "error", the provider's errorMessage as the error. */
const failTurn = (w: any, error: string) => {
	w.status = "running";
	w.taskOutcome = "error";
	w.settle(error);
};
const okTurn = (w: any) => {
	w.status = "running";
	w.taskOutcome = "success";
	w.output = "checked";
	w.settle();
};
const itemsOf = (h: { memberOf(id: string): { dir: string } | undefined }, id: string, kind?: string) => readMemberItems(h.memberOf(id)!.dir).filter((i) => !kind || i.kind === kind);
const teamOps = (h: { appended: any[] }) => h.appended.filter((e) => e.customType === "subagents-team-v1").map((e) => e.data.op);
const deadEntries = (h: { appended: any[] }) => h.appended.filter((e) => e.customType === "subagents-dead-tuple-v1").map((e) => e.data);

test("runtime fallback: a monitor out of its monthly Ollama usage moves to its fallback once, its seat freed first; the coordinator gets one item", async () => {
	const h = fallbackHarness();
	try {
		const created = await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		assert.match(created.content[0].text, /Sova added the monitor "monitor" on pi\/ollama-cloud\/deepseek-v4\.1-flash\/low \(primary\)/);
		const monitor = h.worker("ag_03");
		assert.equal(monitor.model, "ollama-cloud/deepseek-v4.1-flash");
		failTurn(monitor, OLLAMA_MONTHLY);
		await waitFor(() => h.worker("ag_04"), "the monitor's successor");
		const successor = h.worker("ag_04");
		assert.equal(successor.name, "monitor-2");
		assert.equal(successor.model, "claude-code-cli/claude-sonnet-5-5", "on the fallback");
		assert.deepEqual([h.memberOf("ag_04")!.duty, h.memberOf("ag_04")!.successorOf], ["monitor", "monitor"]);
		assert.equal(monitor.status, "killed", "the failed monitor is stopped");
		assert.match(successor.task, /You take over from the monitor monitor \(ag_03\), which has already ended: there is nobody to ask and no team_ready to call\. Run your standing instruction now/, "its first check runs at once");
		// The seat is released before the successor is added (a full team still gets it).
		assert.deepEqual(teamOps(h), ["create", "eject", "add"]);
		const ev = h.appended.filter((e) => e.customType === "subagents-team-event-v1" && e.data.kind === "handover").map((e) => e.data);
		assert.equal(ev.length, 1);
		assert.equal(ev[0].workerId, "ag_03");
		assert.match(ev[0].detail, /^successor monitor-2 \(ag_04\) on pi\/claude-code-cli\/claude-sonnet-5-5; fallback: primary pi\/ollama-cloud\/deepseek-v4\.1-flash\/low hit its monthly usage limit \(429: /);
		assert.deepEqual(deadEntries(h).map((d) => [d.backend, d.model, d.teamId, d.duty]), [["pi", "ollama-cloud/deepseek-v4.1-flash", undefined, undefined], ["pi", "ollama-cloud/deepseek-v4.1-flash", "team_01", "monitor"]]);
		const list = (await h.call("team_list")).content[0].text;
		assert.match(list, /system handover → ag_03 \(monitor\): accepted-or-queued — old member already ended; nothing to retire/, "a team action row");
		await h.tick(60);
		// One item about the switch, and no "failed" report for the turn.
		const handover = itemsOf(h, "ag_01", "handover");
		assert.equal(handover.length, 1);
		assert.match(at(handover, 0).body, /Monitor moved to its fallback claude-sonnet-5-5: ollama-cloud\/deepseek-v4\.1-flash hit its monthly usage limit\./);
		assert.equal(itemsOf(h, "ag_01", "report").length, 0, "no urgent failed report");
		// Its stop is said nowhere else: still one item.
		await h.tick(60);
		assert.equal(itemsOf(h, "ag_01").length, 1);
		// The successor runs the fallback: its own failure is routed as before, never a second switch.
		failTurn(successor, OLLAMA_MONTHLY);
		await h.tick(60);
		assert.equal(h.workers.length + h.created.length, 4, "a member not on its primary is not switched");
	} finally { await h.cleanup(); }
});

test("runtime fallback: 3 failed turns in a row of any kind switch; a single 429 rate limit or a streak broken by a good turn doesn't; the backstop re-arms the check", async () => {
	const h = fallbackHarness();
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const monitor = h.worker("ag_03");
		const armed = () => h.timers.filter((t) => t.ms === 10 * 60_000).length;
		failTurn(monitor, PLAIN_429);
		await h.tick(60);
		assert.equal(h.workers.length + h.created.length, 3, "a single rate limit is not a switch");
		assert.equal(itemsOf(h, "ag_01", "report").length, 1, "it is reported as before");
		assert.equal(armed(), 1, "the parent schedules the monitor's next check itself");
		assert.equal((await h.ask("ag_03", { type: "nudge", nudge: { action: "list" } })).text.match(/scheduled by Sova after a failed check/g)?.length, 1);
		failTurn(monitor, "Connection reset by peer");
		await h.tick(60);
		assert.equal(armed(), 1, "a pending check is not doubled");
		okTurn(monitor);
		failTurn(monitor, "Connection reset by peer");
		failTurn(monitor, "Connection reset by peer");
		await h.tick(60);
		assert.equal(h.workers.length + h.created.length, 3, "a good turn starts the count again");
		failTurn(monitor, "Connection reset by peer");
		await waitFor(() => h.worker("ag_04"), "the successor after 3 failures in a row");
		assert.equal(h.worker("ag_04").model, "claude-code-cli/claude-sonnet-5-5");
		const ev = h.appended.find((e) => e.customType === "subagents-team-event-v1" && e.data.kind === "handover").data;
		assert.match(ev.detail, /fallback: primary pi\/ollama-cloud\/deepseek-v4\.1-flash\/low failed 3 turns in a row \(Connection reset by peer\)$/);
	} finally { await h.cleanup(); }
});

test("runtime fallback: with no fallback the dead monitor is stopped and said once; a dead coordinator is said to the main chat once", async () => {
	const none = { ...FALLBACK_FILE, monitor: { ...FALLBACK_FILE.monitor, fallback: null }, coordinator: { ...FALLBACK_FILE.coordinator, fallback: null } };
	const h = fallbackHarness(none);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const coordinator = h.worker("ag_01"), monitor = h.worker("ag_03");
		failTurn(monitor, OLLAMA_MONTHLY);
		await waitFor(() => monitor.status === "killed", "the monitor stopped");
		await h.tick(60);
		const items = itemsOf(h, "ag_01");
		assert.equal(items.length, 1, "one item, no failed report");
		assert.equal(at(items, 0).kind, "notice");
		assert.match(at(items, 0).body, /Monitor monitor \(ag_03\) in team_01 stopped: its primary pi\/ollama-cloud\/deepseek-v4\.1-flash\/low hit its monthly usage limit \(429: .*\), and no fallback is set\./);
		const notices = () => h.parentMessages("team-notice").map(([m, o]: any[]) => [m.content, o.triggerTurn]);
		assert.equal(notices().length, 1);
		assert.equal(at(at(notices(), 0), 1), false, "displayed, no turn");
		// Stopped: its timers are gone, so nothing wakes the coordinator again.
		for (const t of [...h.timers]) t.fn();
		await h.tick(60);
		assert.equal(itemsOf(h, "ag_01").length, 1, "no repeated follow-ups");
		assert.equal(h.workers.length + h.created.length, 3, "nothing started");
		// The coordinator: not stopped, said to the main chat once.
		failTurn(coordinator, CLAUDE_ALL_LOGINS_OUT);
		await h.tick(60);
		assert.notEqual(coordinator.status, "killed");
		assert.equal(notices().length, 2);
		assert.match(at(at(notices(), 1), 0), /^Coordinator coordinator \(ag_01\) in team_01 can't run: its primary claude-code\/claude-opus-5-5\/medium hit its usage limit \(You've hit your limit · resets 3pm\), and no fallback is set\. .*team_succeed \{ team: "team_01", role: "coordinator" \}/);
		assert.equal(completions(h).length, 0, "that turn's completion is the notice");
		failTurn(coordinator, CLAUDE_ALL_LOGINS_OUT);
		await h.tick(60);
		assert.equal(notices().length, 2, "once per member");
	} finally { await h.cleanup(); }
});

test("runtime fallback: a fallback the user's settings turned off is never named; the dead monitor is stopped as with none", async () => {
	const policyDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-failover-policy-"));
	const policyFile = path.join(policyDir, "policy.json");
	fs.writeFileSync(policyFile, JSON.stringify({ version: 1, disabledProviders: [], disabledModels: ["claude-code/claude-sonnet-5-5"] }));
	const h = fallbackHarness(FALLBACK_FILE, policyFile);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const monitor = h.worker("ag_03");
		failTurn(monitor, OLLAMA_MONTHLY);
		await waitFor(() => monitor.status === "killed", "the monitor stopped");
		await h.tick(60);
		const body = at(itemsOf(h, "ag_01"), 0).body;
		assert.match(body, /Monitor monitor \(ag_03\) in team_01 stopped: its primary pi\/ollama-cloud\/deepseek-v4\.1-flash\/low hit its monthly usage limit \(429: .*\), and its fallback is turned off for subagents in the user's model settings\./);
		const notice: string = (at(h.parentMessages("team-notice"), 0) as any[])[0].content;
		for (const text of [body, notice]) assert.ok(!text.includes("claude-sonnet-5-5"), `the turned-off fallback is never named: ${text}`);
		assert.equal(h.workers.length + h.created.length, 3, "nothing started on it");
	} finally { await h.cleanup(); fs.rmSync(policyDir, { recursive: true, force: true }); }
});

test("runtime fallback: a team with all 24 seats taken still gets the successor", async () => {
	const h = fallbackHarness();
	try {
		const members = Array.from({ length: 22 }, (_, i) => ({ role: `m${i}`, prompt: `p${i}` }));
		await h.call("team_create", { name: "Full", objective: "o", members });
		await assert.rejects(h.call("team_add", { team: "Full", members: [{ role: "extra", prompt: "p" }] }), /would exceed 24 members/, "full");
		const monitor = h.worker("ag_24");
		assert.equal(h.memberOf("ag_24")!.duty, "monitor");
		failTurn(monitor, OLLAMA_MONTHLY);
		await waitFor(() => h.worker("ag_25"), "the successor of a full team's monitor");
		assert.equal(h.worker("ag_25").name, "monitor-2");
		const team = (await h.call("team_list")).content[0].text;
		assert.match(team, /ag_24 monitor \(monitor\).*ejected/);
		assert.match(team, /ag_25 monitor-2 \(monitor\)/);
	} finally { await h.cleanup(); }
});

test("runtime fallback: a claude-code coordinator with every login out switches, and routing moves to its successor", async () => {
	const h = fallbackHarness();
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const coordinator = h.worker("ag_01");
		assert.equal(coordinator.model, "claude-code-cli/claude-opus-5-5");
		failTurn(coordinator, CLAUDE_ALL_LOGINS_OUT);
		await waitFor(() => h.worker("ag_04"), "the coordinator's successor");
		const next = h.worker("ag_04");
		assert.equal(next.name, "coordinator-2");
		assert.deepEqual([next.model, next.effort], ["test/model", "high"], "on the fallback");
		assert.deepEqual([h.memberOf("ag_04")!.duty, h.memberOf("ag_04")!.orchestrator], ["coordinator", true]);
		assert.equal(coordinator.status, "killed");
		assert.match(next.task, /coordinator stopped when its primary claude-code\/claude-opus-5-5\/medium hit its usage limit, without writing a handover note/);
		assert.match(next.task, /Its assignment from the main thread:\nCoordinate this team toward the objective/);
		assert.match(next.task, /- dev: none declared\n {2}Kind of work: [^\n]+\n {2}Assigned task \(from the main thread\):\n {2}\| build/, "every teammate's assignment");
		assert.equal(completions(h).length, 0, "the failed turn reaches nobody");
		const ev = h.appended.find((e) => e.customType === "subagents-team-event-v1" && e.data.kind === "handover").data;
		assert.match(ev.detail, /^successor coordinator-2 \(ag_04\) on pi\/test\/model; fallback: primary claude-code\/claude-opus-5-5\/medium hit its usage limit \(You've hit your limit · resets 3pm\)$/);
		// Members now report to the successor.
		const dev = h.worker("ag_02");
		dev.output = "built";
		dev.settle();
		await assertItem(h, "ag_04", "report", /^\[Team report from dev \(ag_02\), team_01: finished — routed to you as coordinator\]/);
	} finally { await h.cleanup(); }
});

test("runtime fallback: the out primary survives a reload; new teams, the members default and replacements skip it; after an hour it is tried again", async () => {
	const h = fallbackHarness();
	let entries: any[];
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		failTurn(h.worker("ag_03"), OLLAMA_MONTHLY);
		await waitFor(() => h.worker("ag_04"), "the switch");
		entries = h.appended.map((e, i) => ({ type: "custom", id: `e${i}`, customType: e.customType, data: e.data }));
	} finally { await h.cleanup(); }
	const reloaded = (at?: number) => {
		const r = fallbackHarness();
		const list = entries.map((e) => (e.customType === "subagents-dead-tuple-v1" && at !== undefined ? { ...e, data: { ...e.data, at } } : e));
		r.ctx.sessionManager.getEntries = () => list;
		return r;
	};
	const r = reloaded();
	try {
		await r.start();
		const created = (await r.call("team_create", { name: "Next", objective: "o", members: [{ role: "dev", prompt: "p" }] })).content[0].text;
		assert.match(created, /Sova added the monitor "monitor" on claude-code\/claude-sonnet-5-5\/low \(fallback; primary pi\/ollama-cloud\/deepseek-v4\.1-flash\/low refused: it ran out at runtime .* ago \(hit its monthly usage limit\); it is tried again from /);
		// A work kind whose primary is out moves to the kind's fallback, and says so.
		await r.commands.get("team").handler("defaults", r.ctx);
		const libPath = path.join(r.agentDir, "subagent-profiles.json");
		const lib = JSON.parse(fs.readFileSync(libPath, "utf8"));
		lib.profiles[0].delegate.routine = { primary: { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", effort: "low" }, fallback: { backend: "pi", model: "test/model", effort: "medium" } };
		fs.writeFileSync(libPath, JSON.stringify(lib));
		const added = (await r.callRaw("team_add", { team: "Next", members: [{ role: "late", prompt: "p", kind: "routine" }] })).content[0].text;
		assert.match(added, /^late: Routine implementation on pi\/test\/model\/medium \(fallback; primary pi\/ollama-cloud\/deepseek-v4\.1-flash\/low can't run: it ran out at runtime /m);
		const late = r.workers.find((w: any) => w.name === "late");
		assert.deepEqual([late.model, late.effort], ["test/model", "medium"], "on the kind's fallback, never the out primary");
		// A replacement from the main chat skips it as well.
		const monitorId = (await r.call("team_list", { team: "Next" })).content[0].text.match(/(ag_\d+) monitor \(monitor\)/)[1];
		r.worker(monitorId).exit();
		const replaced = (await r.call("team_succeed", { team: "Next", role: "monitor" })).content[0].text;
		assert.match(replaced, /^Started monitor-2 \(ag_\d+\) to succeed monitor \(ag_\d+\) on pi\/claude-code-cli\/claude-sonnet-5-5\/low/);
	} finally { await r.cleanup(); }
	const later = reloaded(Date.now() - 61 * 60_000);
	try {
		await later.start();
		const created = (await later.call("team_create", { name: "Later", objective: "o", members: [{ role: "dev", prompt: "p" }] })).content[0].text;
		assert.match(created, /Sova added the monitor "monitor" on pi\/ollama-cloud\/deepseek-v4\.1-flash\/low \(primary\)/, "after the hour the primary is tried again");
	} finally { await later.cleanup(); }
});

test("runtime fallback: a streak of failures that aren't about usage never marks the model out for new teams", async () => {
	// No fallback: the monitor is stopped after 3 generic failures, and a new team still starts on the primary.
	const none = { ...FALLBACK_FILE, monitor: { ...FALLBACK_FILE.monitor, fallback: null } };
	const h = fallbackHarness(none);
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const monitor = h.worker("ag_03");
		failTurn(monitor, "Connection reset by peer");
		failTurn(monitor, PLAIN_429);
		failTurn(monitor, "Connection reset by peer");
		await waitFor(() => monitor.status === "killed", "the monitor stopped after 3 failures");
		assert.deepEqual(deadEntries(h), [], "no chat-wide mark");
		const next = (await h.call("team_create", { name: "Next", objective: "o", members: [{ role: "dev", prompt: "p" }] })).content[0].text;
		assert.match(next, /Sova added the monitor "monitor" on pi\/ollama-cloud\/deepseek-v4\.1-flash\/low \(primary\)/);
	} finally { await h.cleanup(); }
	// With a fallback: the streak switches this team only; a new team starts on the primary.
	const f = fallbackHarness();
	try {
		await f.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		const monitor = f.worker("ag_03");
		for (let i = 0; i < 3; i++) failTurn(monitor, "Connection reset by peer");
		await waitFor(() => f.worker("ag_04"), "the successor after the streak");
		assert.equal(f.worker("ag_04").model, "claude-code-cli/claude-sonnet-5-5", "this team moved to its fallback");
		assert.deepEqual(deadEntries(f), [], "no chat-wide mark");
		const next = (await f.call("team_create", { name: "Next", objective: "o", members: [{ role: "dev", prompt: "p" }] })).content[0].text;
		assert.match(next, /Sova added the monitor "monitor" on pi\/ollama-cloud\/deepseek-v4\.1-flash\/low \(primary\)/);
		// This team stays on its fallback: the monitor's replacement skips the primary.
		f.worker("ag_04").exit();
		const replaced = (await f.call("team_succeed", { team: "Crew", role: "monitor-2" })).content[0].text;
		assert.match(replaced, /^Started monitor-3 \(ag_\d+\) to succeed monitor-2 \(ag_04\) on pi\/claude-code-cli\/claude-sonnet-5-5\/low/);
	} finally { await f.cleanup(); }
});

test("runtime fallback: once the hour is over a new team retries the primary, while the team that switched stays on its fallback", async () => {
	const h = fallbackHarness();
	const realNow = Date.now;
	try {
		await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] });
		failTurn(h.worker("ag_03"), OLLAMA_MONTHLY);
		await waitFor(() => h.worker("ag_04"), "the switch");
		Date.now = () => realNow() + 61 * 60_000;
		const next = (await h.call("team_create", { name: "Next", objective: "o", members: [{ role: "dev", prompt: "p" }] })).content[0].text;
		assert.match(next, /Sova added the monitor "monitor" on pi\/ollama-cloud\/deepseek-v4\.1-flash\/low \(primary\)/, "the mark expired");
		h.worker("ag_04").exit();
		const replaced = (await h.call("team_succeed", { team: "Crew", role: "monitor-2" })).content[0].text;
		assert.match(replaced, /^Started monitor-3 \(ag_\d+\) to succeed monitor-2 \(ag_04\) on pi\/claude-code-cli\/claude-sonnet-5-5\/low/, "the switched team keeps its fallback");
	} finally { Date.now = realNow; await h.cleanup(); }
});

test("mcpServers: a worker's servers come from the chat's own answer, travel beside tools, and a name it refuses starts nothing", async () => {
	const h = harness();
	await h.start();
	const asked: unknown[] = [];
	h.bus.on("sova:mcp-list", (d: any) => {
		asked.push(d.names);
		d.reply(d.names.includes("nope") ? { refused: "Chat's servers are a, so a worker can't have nope." } : { list: { v: 1, servers: [{ name: "a" }] } });
	});
	await h.call("agent_spawn", { prompt: "uses a", mcpServers: ["a"], wake: false });
	assert.deepEqual(h.workers[0].mcp, { v: 1, servers: [{ name: "a" }] });
	assert.ok(!(h.workers[0].tools ?? []).includes("a"), "a server is no tools name");
	await assert.rejects(h.call("agent_spawn", { prompt: "refused", mcpServers: ["nope"], wake: false }), /so a worker can't have nope\./);
	assert.equal(h.workers.length, 1, "nothing started");
	await h.call("agent_spawn", { prompt: "none named", wake: false });
	assert.equal(h.workers[1].mcp, undefined, "none named: none");
	assert.deepEqual(asked, [["a"], ["nope"]]);
});

test("mcpServers: a chat with no answer has none to give", async () => {
	const h = harness();
	await h.start();
	await assert.rejects(h.call("agent_spawn", { prompt: "x", mcpServers: ["a"], wake: false }), /servers are none, so a worker can't have a\./);
});

test("mcpServers: a worker on its worktree's own config is refused at the start, by name, and asks the chat nothing", async () => {
	const h = harness();
	await h.start();
	let asked = 0;
	h.bus.on("sova:mcp-list", () => asked++);
	await assert.rejects(h.call("agent_spawn", { prompt: "x", name: "fixer", mcpServers: ["a"], useWorktreeConfig: true, wake: false }), /^Error: fixer uses its worktree's own config, so it can't have MCP servers\.$/);
	assert.equal(h.workers.length, 0);
	assert.equal(asked, 0);
});

test("the shared folder: agent_spawn and team_create name it, and each coordinated member's launch asks for its own note folder only", async () => {
	const h = coordinatedHarness(DEFAULTS_FILE);
	try {
		const asked: any[] = [];
		h.bus.emit(SANDBOX_STATE_EVENT, { ...SANDBOX_ON, workerLaunch: (req: any) => (asked.push(req), workerLaunchOf()(req)) });
		const shared = path.join(h.root, "shared");
		const spawned = (await h.call("agent_spawn", { prompt: "plain", wake: false })).content[0].text;
		assert.ok(spawned.includes(`Shared folder (this chat and all its workers read and write it; put briefs and shared files here): ${shared}`), spawned);
		assert.equal(asked.at(-1).note, undefined, "an ad hoc worker has no note folder");
		assert.equal(h.workers.at(-1).env[SHARED_DIR_ENV], shared);
		asked.length = 0;
		const created = (await h.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build" }] })).content[0].text;
		assert.ok(created.includes(`Shared folder (this chat and all its workers read and write it; put briefs and shared files here): ${shared}`));
		assert.ok(created.includes(`Handover notes: ${h.handoffs()} (each member writes only its own <role>/handover.md)`));
		assert.deepEqual(asked.map((r) => r.note), [path.join(h.handoffs(), "coordinator"), path.join(h.handoffs(), "dev"), undefined], "coordinator and dev: their own folder; the monitor (no file tools): none");
		assert.ok(fs.statSync(path.join(h.handoffs(), "dev")).isDirectory(), "made before the worker starts, so the sandbox can bind it");
	} finally { await h.cleanup(); }
});

test("Slim tools fold: agent_ops spawn, steer and team_ops create run today's machinery", async () => {
	const h = harness();
	try {
		await h.start();
		// What the extension's slim step registers at session_start on fold (slim.test.ts covers that step).
		for (const def of slimForms("fold", [...h.tools.values()])) h.tools.set(def.name, def);
		const spawned = await h.call("agent_ops", { op: "spawn", prompt: "background task", name: "scout", wake: false });
		assert.equal(spawned.details.op, "spawn");
		assert.equal(spawned.details.groupId, "run_01");
		assert.deepEqual(spawned.details.spawned.map((a: any) => a.name), ["scout"]);
		assert.match(spawned.content[0].text, /Inspect with agent_ops list\/agent_ops transcript/, "its text names the folded ops");
		const steered = await h.call("agent_ops", { op: "steer", id: "ag_01", message: "and this", mode: "followUp" });
		assert.match(steered.content[0].text, /Accepted or queued new instructions for ag_01/);
		assert.deepEqual(h.workers[0].lastSteer.mode, "followUp");
		const team = await h.call("team_ops", { op: "create", name: "Alpha", objective: "Ship", members: [{ role: "builder", prompt: "Build." }] });
		assert.equal(team.details.op, "create");
		assert.equal(team.details.teamId, "team_01");
		assert.deepEqual(team.details.members.map((m: any) => m.role), ["coordinator", "builder", "monitor"]);
		const listed = await h.call("team_ops", { op: "list" });
		assert.match(listed.content[0].text, /team_01 — Alpha/);
	} finally {
		await h.close();
	}
});

// ── Team briefing (§app.teams/briefing): the Experimental switch, the role-only start, the coordinator's briefs ──
// The expected texts below are today's, taken from the code before this change: with the switch off (the
// default, and with no settings file at all) a team must start byte for byte as it does now. The builder,
// reviewer, coordinator and monitor blocks are the whole wire text of each member, so any reworded line
// under the switch shows up here.

/** A team's four members' task texts, exactly as today, for the parity test below. */
function todaysTeamTasks(note: (role: string) => string) {
	const othersOf = (role: string) =>
		["coordinator", "builder", "reviewer", "monitor"].filter((r) => r !== role).map((r) => {
			const mark = r === "coordinator" || r === "monitor" ? ` (${r})` : "";
			const own = r === "builder" ? "src/api" : "none declared";
			return `- ${r}${mark}: ${own}`;
		});
	const memberLines = (role: string) => [
		"- coordinator (coordinator): none declared",
		...(role === "builder" ? [] : ["- builder: src/api"]),
		...(role === "reviewer" ? [] : ["- reviewer: none declared"]),
		"- monitor (monitor): none declared",
	];
	const memberBlock = (role: string, own: string, task: string) => [
		"Other members at team creation:",
		...memberLines(role),
		"Declared ownership is advisory coordination, not a lock: all members share one filesystem, so avoid editing paths another member owns unless your task says to.",
		"Team tools: team_msg sends a message to a teammate by role or worker ID (or \"all\"): it is queued in their inbox, and an idle teammate is woken with a list of what waits (set needsReply when you need an answer). Your inbox works the same way: a wake lists your items by id, kind, sender and subject; open one with team_inbox open <ids> to read it. Handle each item and close it in the same step as the work: a team_msg reply with replyTo set to the item closes it; otherwise team_inbox done <ids> with a short note on what you did. End each turn with nothing you have handled left open. team_ask sends a question to your team's coordinator; the answer arrives later in your inbox, so keep working on what does not depend on it or end your turn.",
		`This team has a coordinator, coordinator: report to it, not to the operator. Your final answer and your team_ask questions are delivered to the coordinator. Your handover note path: ${note(role)}. If you are told to wrap up (your context is running high), finish the step you are in, write a handover note there (state, decisions, open work, files touched) and end your turn.`,
		"You cannot spawn, add or stop workers, and nothing you do reaches outside this team; the parent session remains the authority. Your final answer is your report.",
		"If your final answer would run past about 3,500 characters, write the full report to a file and make your final message that file's path plus a short summary.",
		"",
		"[Your task]",
		task,
	];
	return {
		builder: [
			"[Team assignment from the parent Pi session]",
			"Team: Alpha (team_01)",
			"Objective: Ship the thing",
			"Your role: builder",
			"Your declared ownership: src/api",
			...memberBlock("builder", "src/api", "Implement it."),
		].join("\n"),
		reviewer: [
			"[Team assignment from the parent Pi session]",
			"Team: Alpha (team_01)",
			"Objective: Ship the thing",
			"Your role: reviewer",
			"Your declared ownership: none declared",
			...memberBlock("reviewer", "none declared", "Review it."),
		].join("\n"),
		othersOf,
	};
}

test("team briefing is standard: a team's prompted members still start with their tasks, its coordinator is told to assign the work, and the same four processes start", async () => {
	const h = coordinatedHarness();
	try {
		const note = (role: string) => path.join(h.handoffs(), role, "handover.md");
		const expected = todaysTeamTasks(note);
		await h.callRaw("team_create", { name: "Alpha", objective: "Ship the thing", members: [
			{ role: "builder", prompt: "Implement it.", kind: "routine", ownedPaths: ["src/api"] },
			{ role: "reviewer", prompt: "Review it.", kind: "routine" },
		] });
		// The same four processes, started in the same order, each woken as before.
		assert.deepEqual(h.workers.map((w: any) => w.name), ["coordinator", "builder", "reviewer", "monitor"]);
		// A member named with its task still starts with it, its standing text unchanged.
		assert.equal(h.worker("ag_02").task, expected.builder);
		assert.equal(h.worker("ag_03").task, expected.reviewer);
		// The coordinator is told to assign the work (team briefing is standard), with the members' tasks shown.
		const coordinator = h.worker("ag_01").task as string;
		assert.ok(coordinator.startsWith([
			"[Team assignment from the parent Pi session]",
			"Team: Alpha (team_01)",
			"Objective: Ship the thing",
			"Your role: coordinator (coordinator)",
			"Your declared ownership: none declared",
			"Other members at team creation:",
			"- builder: src/api",
			"  Kind of work: Routine implementation; may edit",
			"  Assigned task (from the main thread):",
			"  | Implement it.",
			"- reviewer: none declared",
			"  Kind of work: Routine implementation; may edit",
			"  Assigned task (from the main thread):",
			"  | Review it.",
			"- monitor (monitor): none declared",
			"Declared ownership is advisory coordination, not a lock: all members share one filesystem, so avoid editing paths another member owns unless your task says to.",
			"You are this team's coordinator. You do no implementation yourself: never edit project files or do the objective's work; you assign the work, check results, unblock members and keep the team moving.",
		].join("\n")));
		assert.match(coordinator, /You assign the work: a member that waits for its brief has nothing to run, and your first message to it is its brief, which is also what starts it\./);
		assert.match(coordinator, /\[Your task\]\nCoordinate this team toward the objective\. Follow the briefing instructions above, then end your turn: teammates' reports and questions and the chat's answers arrive here as new messages\./);
		// The monitor's standing instruction, unchanged, as its task.
		const monitor = h.worker("ag_04").task as string;
		assert.match(monitor, /You are this team's monitor\. You do no project work, hold no file tools, and never reach the operator\./);
		assert.match(monitor, /\[Your task\]\nRun your standing instruction now: call team_roster once/);
		// The team records team briefing's default mode.
		const entry = h.appended.find((e: any) => e.customType === "subagents-team-v1")?.data;
		assert.equal(entry.team.briefing, "all");
	} finally { await h.cleanup(); }
});

/** The normal team briefing mode as the team tools read it (§app.team-briefing/mode): its own file in the agent dir. */
function briefTeams(h: { agentDir: string }, setting: { on?: boolean; mode?: "all" | "one" }): void {
	fs.writeFileSync(path.join(h.agentDir, "team-briefing-mode.json"), JSON.stringify({ version: 1, mode: setting.mode ?? "all" }));
}
/** A team with dev and qa named with roles and no task (team briefing is standard). */
async function roleOnlyTeam(h: ReturnType<typeof coordinatedHarness>) {
	briefTeams(h, { on: true });
	const created = await h.callRaw("team_create", { name: "Crew", objective: "Ship the parser", members: [
		{ role: "dev", kind: "routine" },
		{ role: "qa", kind: "routine" },
	] });
	return created;
}

test("briefing: a teammate's message to a member waiting for its brief is held, and listed in the turn its brief starts (§app.teams/briefing)", async () => {
	const h = coordinatedHarness();
	try {
		await roleOnlyTeam(h);
		const dev = h.worker("ag_02");
		assert.equal(dev.unbriefed, true, "created with its role and no task");
		assert.deepEqual(dev.steered ?? [], [], "nothing was sent to it: no model call, no turn");
		// qa messages dev: stored, but delivered to nobody.
		const queued = await h.ask("ag_03", { type: "message", to: "dev", message: "Which schema will you use for the AST?" });
		assert.equal(queued.ok, true, queued.text);
		const id = itemId(queued.text);
		await h.tick(80);
		assert.deepEqual(dev.steered ?? [], [], "a teammate's message never starts a member waiting for its brief");
		const item = readMemberItems(h.memberOf("ag_02")!.dir).find((i) => i.id === id);
		assert.ok(item, "the item is stored for it");
		assert.equal(item.listedAt, undefined, "and not listed: no wake ran");
		// The coordinator's brief: the one thing that starts it, and the held item is listed in that same turn.
		const brief = "Build the parser in src/parse.ts. Done when pnpm test passes. Report the files you touched.";
		assert.equal((await h.ask("ag_01", { type: "steer", to: "dev", message: brief })).ok, true);
		await waitFor(() => (dev.steered?.length ?? 0) > 1, "the turn listing what waited");
		assert.ok(dev.steered[0].message.endsWith(brief), `the brief is the member's first instruction: ${dev.steered[0].message}`);
		assert.match(dev.steered[1].message, /Which schema will you use for the AST\?/, "the held item is listed in the brief's turn");
		// Briefed from here on: a later item reaches it as any idle member's would.
		dev.settle();
		await h.tick();
		await h.ask("ag_03", { type: "message", to: "dev", message: "Second question." });
		await waitFor(() => (dev.steered?.length ?? 0) > 2, "the next item delivered");
		assert.match(dev.steered[2].message, /Second question\./);
	} finally { await h.cleanup(); }
});

test("briefing: the coordinator's first message to a member is recorded as its assignment and reaches its successor (§app.teams/briefing)", async () => {
	const h = coordinatedHarness();
	try {
		await roleOnlyTeam(h);
		const brief = "Build the parser in src/parse.ts. Done when pnpm test passes. Report the files you touched.";
		assert.equal((await h.ask("ag_01", { type: "steer", to: "dev", message: brief })).ok, true);
		// The coordinator's own roster now carries the brief as dev's assignment.
		const roster = (await h.ask("ag_01", { type: "roster" })).text;
		assert.match(roster, /Build the parser in src\/parse\.ts\. Done when pnpm test passes\./, "the brief is the assignment the coordinator reads back");
		// A successor inherits the brief, never "the assignment is not known".
		const dev = h.worker("ag_02");
		assert.equal((await h.ask("ag_01", { type: "succeed", to: "dev" })).ok, true);
		dev.settle();
		await h.tick();
		h.writeNote("dev");
		dev.status = "running";
		dev.settle();
		await h.tick();
		const successor = h.workers.find((w: any) => w.name === "dev-2");
		assert.ok(successor, "the successor started");
		assert.match(successor.task, /Build the parser in src\/parse\.ts\. Done when pnpm test passes\./, "the successor carries the brief");
		assert.doesNotMatch(successor.task, /assignment is not known/, "nothing says the work is unknown");
	} finally { await h.cleanup(); }
});

test("briefing: the chat may start a member itself, and the coordinator is told what the chat said (§app.teams/briefing)", async () => {
	const h = coordinatedHarness();
	try {
		await roleOnlyTeam(h);
		const dev = h.worker("ag_02");
		const said = "Start with the lexer only: src/lex.ts. The parser comes after qa says the tokens are right.";
		const started = await h.call("agent_steer", { id: "ag_02", message: said });
		assert.match(started.content[0].text, /Accepted or queued/);
		assert.equal(dev.steered[0].message, said, "the chat's own message starts the member");
		// The routing coordinator gets a notice naming the member and what the chat said.
		const dir = h.memberOf("ag_01")!.dir;
		await waitFor(() => readMemberItems(dir).some((i) => i.body.includes("src/lex.ts")), "the coordinator told what the chat said");
		const notice = readMemberItems(dir).find((i) => i.body.includes("src/lex.ts"))!;
		assert.match(notice.body, /dev/, "it names the member");
		assert.match(notice.body, /src\/lex\.ts/, "and what the chat said");
	} finally { await h.cleanup(); }
});

test("briefing: a member that never ran leaves a record that reads Restored, never Interrupted (§app.teams/briefing, §app.worker-restore/restore)", async () => {
	const h = coordinatedHarness();
	try {
		await roleOnlyTeam(h);
		// The record a never-started member leaves: the idle form, so worker-restore's rule (a record that says
		// waiting reads Restored) holds and its row is never called working.
		const records = h.appended.filter((e) => e.customType === "subagents-worker-manifest" && e.data.team?.role === "dev");
		assert.equal(records.length, 1, "one first record");
		assert.equal(records[0]!.data.status, "waiting", "recorded waiting, the idle form: a restart reads it Restored, not Interrupted");
		assert.equal(records[0]!.data.taskOutcome, undefined, "no run, no outcome");
		assert.equal(records[0]!.data.endedAt, undefined, "not ended");
		// Only a member created with a role alone waits for a brief: one created with a task is recorded running,
		// as it always was, and its row is unchanged.
		const withTask = h.appended.filter((e) => e.customType === "subagents-worker-manifest" && e.data.team?.role === "coordinator");
		assert.equal(withTask.at(-1)!.data.status, "running", "a member created with its task is today's member");
	} finally { await h.cleanup(); }
});

test("briefing: both modes are what the team's coordinator is told, read when the team is created (§app.team-briefing/mode)", async () => {
	const h = coordinatedHarness();
	try {
		briefTeams(h, { on: true, mode: "all" });
		await h.callRaw("team_create", { name: "Together", objective: "Ship the parser", members: [{ role: "dev", kind: "routine" }] });
		const together = h.workers.find((w: any) => w.name === "coordinator")!.task as string;
		assert.match(together, /Then brief every member whose brief is still owed, sending each its brief with team_steer, so the team starts together\. Only a member you hold for an answer waits: brief it when the answer comes\./);
		assert.doesNotMatch(together, /send the brief of the first member who can start/);
		assert.match(together, /Follow the briefing instructions above/);
		// The setting is read when a team is created: another team made after the change is told the other way,
		// and the first team's coordinator is not re-taught anything.
		briefTeams(h, { on: true, mode: "one" });
		await h.callRaw("team_create", { name: "Onebyone", objective: "Ship the lexer", members: [{ role: "lex", kind: "routine" }] });
		const coordinators = h.workers.filter((w: any) => w.name === "coordinator");
		assert.equal(coordinators.length, 2);
		assert.equal(h.worker("ag_01").task, together, "the first team keeps the words it started with");
		const one = coordinators[1]!.task as string;
		assert.match(one, /Then send the brief of the first member who can start with team_steer, then brief the next when the work needs it \(a report or a question can be what makes it needed\)\. A member without its brief waits and does nothing, so never leave one waiting once its work can start\./);
		assert.doesNotMatch(one, /brief every member whose brief is still owed/);
		// A member waits for its brief either way: its role, and no task, in both teams.
		for (const w of h.workers.filter((w: any) => !["coordinator", "monitor"].includes(w.name))) {
			assert.equal(w.unbriefed, true, `${w.name} waits for its brief in ${w.name === "dev" ? "all-at-once" : "one-at-a-time"}`);
			assert.match(w.systemPrompt, /You have no assignment yet: do not start work\./);
		}
	} finally { await h.cleanup(); }
});

test("briefing: the coordinator's roster says which member waits for its brief, and stops saying so once briefed (§app.teams/briefing)", async () => {
	const h = coordinatedHarness();
	try {
		await roleOnlyTeam(h);
		const roster = (await h.ask("ag_01", { type: "roster" })).text;
		// The coordinator's own text tells it to brief "every member whose brief is still owed" and calls the row's
		// word out; the team_add notice says team_roster shows who still waits. So the roster must say it.
		const line = (role: string) => roster.split("\n").find((l) => new RegExp(` ag_\\d+ ${role} `).test(l)) ?? "";
		assert.match(line("dev"), /waits for its brief/, `dev's row: ${line("dev")}`);
		assert.match(line("qa"), /waits for its brief/, `qa's row: ${line("qa")}`);
		assert.doesNotMatch(line("coordinator"), /waits for its brief/, "the coordinator was created with its task");
		// Briefing it takes the word away (the same member, its own row).
		await h.ask("ag_01", { type: "steer", to: "dev", message: "Build the parser." });
		const after = (await h.ask("ag_01", { type: "roster" })).text;
		const devAfter = after.split("\n").find((l) => / ag_\d+ dev /.test(l)) ?? "";
		assert.doesNotMatch(devAfter, /waits for its brief/, `briefed dev's row: ${devAfter}`);
		assert.match(after.split("\n").find((l) => / ag_\d+ qa /.test(l)) ?? "", /waits for its brief/, "qa still waits");
	} finally { await h.cleanup(); }
});
