/**
 * Workers survive their manager: every worker's durable record (registry.ts) brings it
 * back at the next session_start as a restored entry, counted once in the lifetime Σ,
 * listed only on its branch, and resumable on demand (agent_resume / /agent-resume) idle:
 * never continued, never re-reported. Fake runners; no process, no model.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { registerSubagents } from "./index.ts";
import { MEMBER_ENV, awaitResponse, decodeMemberContext, requestId, writeRequest, type MailboxRequest } from "./mailbox.ts";
import { BACKEND_REGISTER_EVENT } from "./contracts.ts";
import { WORKER_MANIFEST_ENTRY_TYPE } from "./registry.ts";
import { readMemberItems } from "./inbox.ts";
import { resolvedModel } from "./worker-transcript.ts";
import { MODE_WORKER_EVENT } from "../mode/events.ts";
import { WAKE_DIR_ENV, cancelWakesBefore, readWakeRecords } from "./wake-store.ts";
import { profileOff } from "./tests/profile-off.ts";
import { C, CD, LIST, put, tree as agreedTree } from "./tests/agreed-tree.ts";

const SNAPSHOT = "subagents:workers-snapshot";
const NO_POLICY_FILE = path.join(os.tmpdir(), "subagents-tests-absent-policy.json");

function eventBus() {
	const listeners = new Map<string, Set<(data: unknown) => void>>();
	return {
		on(name: string, handler: (data: unknown) => void) {
			if (!listeners.has(name)) listeners.set(name, new Set());
			listeners.get(name)!.add(handler);
			return () => { listeners.get(name)?.delete(handler); };
		},
		emit(name: string, data: unknown) { for (const handler of [...(listeners.get(name) ?? [])]) handler(data); },
	};
}

/** One owner session file, shared by successive managers (a restart = a new manager). */
function sessionFile() {
	const entries: any[] = [];
	let branchFilter: ((entry: any) => boolean) | undefined;
	return {
		entries,
		append(customType: string, data: unknown) { entries.push({ type: "custom", id: `e${entries.length + 1}`, customType, data }); },
		setBranch(filter?: (entry: any) => boolean) { branchFilter = filter; },
		branch() { return branchFilter ? entries.filter(branchFilter) : [...entries]; },
	};
}

interface Options { failResume?: boolean; agentDir?: string; mailboxRoot?: string; sessionFile?: string }

function manager(file: ReturnType<typeof sessionFile>, options: Options = {}) {
	const bus = eventBus();
	const tools = new Map<string, any>();
	const commands = new Map<string, any>();
	const events = new Map<string, any>();
	const workers: any[] = [];
	const messages: any[] = [];
	let snapshot: any;
	bus.on(SNAPSHOT, (data) => { snapshot = data; });
	const ctx: any = {
		cwd: os.tmpdir(), mode: "tui", hasUI: true, thinkingLevel: "high", isIdle: () => true,
		model: { provider: "test", id: "model" },
		sessionManager: { getEntries: () => [...file.entries], getBranch: () => file.branch(), getSessionFile: () => options.sessionFile, getSessionId: () => "owner" },
		modelRegistry: { find: (p: string, m: string) => (p === "test" && m === "model" ? { provider: p, id: m } : undefined) },
		ui: { setStatus() {}, notify() {} },
	};
	const factory = (spawn: any, handlers: any) => {
		const worker: any = {
			...spawn, wake: spawn.wake ?? true, extensions: spawn.extensions ?? [], forked: false,
			status: spawn.resume ? "starting" : "running", transcript: [], transcriptOmitted: { items: 0, approxBytes: 0 },
			usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 0, contextTokens: 0 }, steerCount: 0, startedAt: Date.now(), lastActivity: Date.now(),
			whenClosed: Promise.resolve(), processAlive: true,
			isFinished() { return ["killed", "done", "error"].includes(this.status); },
			isSettled() { return this.isFinished() || this.status === "waiting"; },
			finalOutput() { return this.output ?? ""; },
			async steer(message: string) { this.lastSteer = message; this.status = "running"; return { ok: true }; },
			async kill() { this.status = "killed"; this.processAlive = false; },
			async dispose() { this.status = "killed"; this.processAlive = false; },
			identify(sessionFile: string) { this.sessionFile = sessionFile; this.sessionId = path.basename(sessionFile, ".jsonl"); handlers.onChange(); },
			spend(input: number, output: number, cost: number) { this.usage.input += input; this.usage.output += output; this.usage.cost += cost; this.usage.turns++; },
			settle(outcome = "success") { this.status = "waiting"; this.taskOutcome = outcome; this.output = "answer"; handlers.onSettled(this); },
			exit(status = "done") { this.status = status; this.processAlive = false; this.endedAt = Date.now(); handlers.onExit(this); },
		};
		// A resumed worker comes up idle on its own, or fails to reopen its session.
		if (spawn.resume) setTimeout(() => {
			if (options.failResume) { worker.error = "No such session"; worker.exit("error"); }
			else { worker.status = "waiting"; handlers.onChange(); }
		}, 5);
		workers.push(worker);
		return worker;
	};
	registerSubagents({
		events: bus,
		registerTool: (t: any) => tools.set(t.name, t),
		on: (e: string, f: any) => events.set(e, f),
		registerCommand: (name: string, command: any) => commands.set(name, command),
		registerShortcut() {},
		appendEntry: (customType: string, data: unknown) => file.append(customType, data),
		getActiveTools: () => ["read"],
		sendMessage: (...m: any[]) => messages.push(m),
	} as any, factory as any, {
		policyFile: NO_POLICY_FILE,
		...(options.agentDir ? { agentDir: profileOff(options.agentDir) } : {}), ...(options.mailboxRoot ? { mailboxRoot: options.mailboxRoot, mailboxPollMs: 10 } : {}),
	});
	const call = (name: string, params: any) => tools.get(name).execute("t", params, undefined, () => {}, ctx);
	return {
		bus, ctx, workers, messages, call, commands,
		snapshot: () => snapshot,
		start: () => events.get("session_start")({}, ctx),
		tree: () => events.get("session_tree")({}, ctx),
		shutdown: () => events.get("session_shutdown")({}, ctx),
		list: async () => (await call("agent_list", {})).details.agents as any[],
	};
}

const until = async (check: () => boolean, what: string, ms = 3000) => {
	const deadline = Date.now() + ms;
	while (!check()) {
		if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
		await new Promise((r) => setTimeout(r, 10));
	}
};

/** First process: ag_01 finished and idle, ag_02 mid-turn, ag_03 ended (done). */
async function firstProcess(file: ReturnType<typeof sessionFile>) {
	const m = manager(file);
	m.start();
	await m.call("agent_spawn", { agents: [{ prompt: "one", name: "idle" }, { prompt: "two", name: "busy" }, { prompt: "three", name: "ended" }] });
	const [idle, busy, ended] = m.workers;
	idle.identify("/nowhere/idle.jsonl"); busy.identify("/nowhere/busy.jsonl"); ended.identify("/nowhere/ended.jsonl");
	await new Promise((r) => setTimeout(r, 150)); // the throttled refresh writes the refs
	idle.spend(100, 10, 0.5); idle.settle();
	busy.spend(40, 4, 0.25); busy.settle(); busy.status = "running"; busy.spend(1000, 1, 0); // a steer's turn in flight, not settled
	await new Promise((r) => setTimeout(r, 150)); // records "running" for busy
	ended.spend(7, 7, 0.07); ended.settle(); ended.exit("done");
	const before = m.snapshot().workerUsage;
	// The restart: the process dies with its workers; nothing more is written.
	return { m, before };
}

test("restart: every recorded worker comes back restored, with snapshot usage, statuses by ending", async () => {
	const file = sessionFile();
	await firstProcess(file);
	assert.ok(file.entries.filter((e) => e.customType === WORKER_MANIFEST_ENTRY_TYPE).length >= 9, "records for every inline worker");
	const m = manager(file);
	m.start();
	await until(() => (m.snapshot()?.workers ?? []).length === 3, "restored workers");
	const byId = Object.fromEntries(m.snapshot().workers.map((w: any) => [w.id, w]));
	// Idle at the restart: restored, not interrupted; mid-turn: interrupted; ended: keeps its ending.
	assert.equal(byId.ag_01.status, "restored"); assert.equal(byId.ag_01.interruptedAt, undefined);
	assert.equal(byId.ag_02.status, "restored"); assert.equal(typeof byId.ag_02.interruptedAt, "number");
	assert.equal(byId.ag_03.status, "done");
	for (const w of Object.values(byId) as any[]) {
		assert.equal(w.restored, true); assert.equal(w.resumable, true);
		// The transcripts are unreadable here, so the usage is the last snapshot, marked as of.
		assert.equal(w.usageSource, "snapshot"); assert.equal(typeof w.usageAsOf, "number");
	}
	assert.deepEqual([byId.ag_01.usage.input, byId.ag_02.usage.input, byId.ag_03.usage.input], [100, 40, 7]);
	// Turns (model replies) ride top-level beside usage, from the same snapshot.
	assert.deepEqual([byId.ag_01.turns, byId.ag_02.turns, byId.ag_03.turns], [1, 1, 1]);
	// No transcript: started is the FIRST record's time (the spawn), never the newest record's.
	for (const id of ["ag_01", "ag_02", "ag_03"]) {
		const ats = file.entries.filter((e) => e.customType === WORKER_MANIFEST_ENTRY_TYPE && e.data.workerId === id).map((e) => e.data.at);
		assert.ok(Math.max(...ats) > ats[0], `${id}: its records span time, so the two readings differ`);
		assert.equal(byId[id].startedAt, ats[0], `${id} started at its spawn record`);
	}
	// Σ: each worker once; ag_02's unsettled in-flight turn was never snapshotted.
	assert.deepEqual([m.snapshot().workerUsage.input, m.snapshot().workerUsage.workers, m.snapshot().workerUsage.restored], [147, 3, 3]);
	// The Σ is true as of its stalest snapshot.
	assert.equal(m.snapshot().workerUsage.asOf, Math.min(...Object.values(byId).map((w: any) => w.usageAsOf)));
	// Not live: no live-cap slot, nothing to wait for, a steer names the way back.
	const listed = await m.list();
	assert.deepEqual(listed.map((a) => a.status), ["restored", "restored", "done"]);
	assert.match((await m.call("agent_wait", {})).content[0].text, /Nothing to wait for/);
	await assert.rejects(m.call("agent_steer", { id: "ag_01", message: "hi" }), /restored after a restart .*agent_resume/);
	assert.equal(m.messages.length, 0, "a restore never re-reports a completion");
	await m.shutdown();
});

test("branches: only the active branch's workers are listed; the Σ covers every branch, once", async () => {
	const file = sessionFile();
	await firstProcess(file);
	// Put ag_02's records on another branch.
	const onOther = (e: any) => e.customType === WORKER_MANIFEST_ENTRY_TYPE && e.data.workerId === "ag_02";
	file.setBranch((e) => !onOther(e));
	const m = manager(file);
	m.start();
	await until(() => (m.snapshot()?.workers ?? []).length === 2, "active-branch workers");
	assert.deepEqual(m.snapshot().workers.map((w: any) => w.id), ["ag_01", "ag_03"]);
	assert.deepEqual([m.snapshot().workerUsage.input, m.snapshot().workerUsage.workers], [147, 3]);
	// Switching branches moves the listing, never the Σ.
	file.setBranch(undefined);
	m.tree();
	assert.deepEqual(m.snapshot().workers.map((w: any) => w.id), ["ag_01", "ag_02", "ag_03"]);
	assert.deepEqual([m.snapshot().workerUsage.input, m.snapshot().workerUsage.workers], [147, 3]);
	await m.shutdown();
});

test("resume: a spec worker starts with its agreed list and the promises it was given as they are now, said in the answer", async () => {
	const t = agreedTree({ "feature-x": { list: LIST, claims: { "a/b.md": `${C}\n${CD}` } } });
	const agentDir = path.join(t.root, "agent");
	fs.mkdirSync(agentDir);
	const inherited = process.env.SOVA_SHARED_DIR;
	process.env.SOVA_SHARED_DIR = path.join(t.root, "shared");
	const spec = { version: 1, minorModes: ["spec"], prompt: "SPEC BLOCK" };
	const file = sessionFile();
	try {
		const first = manager(file, { agentDir });
		first.ctx.cwd = t.root;
		first.start();
		first.bus.emit(MODE_WORKER_EVENT, spec);
		await first.call("agent_spawn", { prompt: "Build §a.b/c", name: "solo", tools: ["read", "bash"] });
		first.workers[0].identify("/nowhere/solo.jsonl");
		await new Promise((r) => setTimeout(r, 150));
		first.workers[0].settle();
		await new Promise((r) => setTimeout(r, 150));
		const now = C.replace("Words", "New words");
		put(t.claims("feature-x", "a/b.md"), `${now}\n${CD}`);
		const m = manager(file, { agentDir });
		m.ctx.cwd = t.root;
		m.start();
		m.bus.emit(MODE_WORKER_EVENT, spec);
		await until(() => (m.snapshot()?.workers ?? []).length === 1, "restored worker");
		const out = (await m.call("agent_resume", { id: "ag_01" })).content[0].text;
		const runner = m.workers.at(-1);
		assert.ok(runner.systemPrompt.includes(LIST) && runner.systemPrompt.includes(now) && !runner.systemPrompt.includes("Words of cd"));
		assert.equal(runner.afterTask, undefined, "nothing is sent to it");
		assert.match(out, /Handed to ag_01: draft feature-x, 2 agreed lines and 1 promise/);
		assert.deepEqual(fs.readdirSync(path.join(t.dirOf("feature-x"), "reports")), ["solo.md"], "the report it had beside the draft");
		await m.shutdown();
	} finally {
		if (inherited === undefined) delete process.env.SOVA_SHARED_DIR; else process.env.SOVA_SHARED_DIR = inherited;
	}
});

test("resume: idle in its own session, no prompt, no completion; usage kept as a base; recorded", async () => {
	const file = sessionFile();
	await firstProcess(file);
	const m = manager(file);
	m.start();
	await until(() => (m.snapshot()?.workers ?? []).length === 3, "restored workers");
	const out = await m.call("agent_resume", { id: "ag_02" });
	assert.match(out.content[0].text, /Resumed ag_02 .* idle .*nothing was sent/);
	const runner = m.workers.at(-1);
	const spawnedAt = file.entries.find((e) => e.customType === WORKER_MANIFEST_ENTRY_TYPE && e.data.workerId === "ag_02")!.data.at;
	assert.deepEqual(runner.resume, { sessionFile: "/nowhere/busy.jsonl", sessionId: "busy", startedAt: spawnedAt },
		"pi reopens its own session file, and keeps its first spawn as its start");
	assert.equal(runner.id, "ag_02"); assert.equal(runner.groupId, "run_01");
	assert.equal(runner.status, "waiting");
	assert.equal(m.messages.length, 0, "no completion, no wake");
	// One entry per ID, the live one; its earlier spend is its base, so the Σ does not drop.
	const snap = m.snapshot();
	assert.deepEqual(snap.workers.filter((w: any) => w.id === "ag_02").map((w: any) => [w.status, w.restored]), [["waiting", undefined]]);
	assert.deepEqual([snap.workerUsage.input, snap.workerUsage.workers, snap.workerUsage.restored], [147, 3, 2]);
	runner.spend(5, 5, 0.05);
	runner.settle();
	await until(() => m.snapshot().workerUsage.input === 152, "the throttled refresh after its settle");
	assert.equal(m.messages.length, 1, "its next task reports normally");
	// The durable record: resumedAt clears nothing it should keep, then the settle carries lifetime usage.
	const records = file.entries.filter((e) => e.customType === WORKER_MANIFEST_ENTRY_TYPE && e.data.workerId === "ag_02").map((e) => e.data);
	const resumed = records.find((r) => r.resumedAt);
	assert.equal(resumed?.status, "waiting");
	assert.equal(records.at(-1).usageSnapshot.input, 45);
	// Live now: a second resume is refused.
	await assert.rejects(m.call("agent_resume", { id: "ag_02" }), /is live/);
	await m.shutdown();
	// And after the next restart it is restored again with the resumed history's usage.
	const next = manager(file);
	next.start();
	await until(() => (next.snapshot()?.workers ?? []).length === 3, "restored again");
	assert.equal(next.snapshot().workerUsage.input, 152);
	await next.shutdown();
});

test("resume refusals: unknown ID, live worker, a backend that cannot resume, a failed reopen keeps the entry", async () => {
	const file = sessionFile();
	await firstProcess(file);
	// A worker of a backend with no transcript adapter.
	file.append(WORKER_MANIFEST_ENTRY_TYPE, { v: 1, kind: "worker-manifest", workerId: "ag_09", backend: "future", at: 1, name: "f", groupId: "run_09", status: "waiting", ref: { v: 1, backend: "future", kind: "future-id", locator: "x" } });
	const m = manager(file, { failResume: true });
	m.start();
	await until(() => (m.snapshot()?.workers ?? []).length === 4, "restored workers");
	const future = m.snapshot().workers.find((w: any) => w.id === "ag_09");
	assert.deepEqual([future.resumable, future.usageSource], [false, "none"]);
	assert.equal(future.usage, undefined, "unavailable usage is never published as 0");
	await assert.rejects(m.call("agent_resume", { id: "ag_09" }), /backend future cannot resume workers/);
	await assert.rejects(m.call("agent_resume", { id: "ag_77" }), /No record of ag_77/);
	await assert.rejects(m.commands.get("agent-resume").handler("not-an-id", m.ctx), /one worker ID/);
	// The backend cannot reopen the session: the restored entry stays, and nothing was recorded.
	const recordsBefore = file.entries.length;
	await assert.rejects(m.commands.get("agent-resume").handler(" ag_01 ", m.ctx), /Could not resume ag_01: No such session/);
	assert.equal(file.entries.length, recordsBefore);
	const ag01 = m.snapshot().workers.filter((w: any) => w.id === "ag_01");
	assert.deepEqual(ag01.map((w: any) => [w.status, w.restored]), [["restored", true]]);
	assert.equal(m.messages.length, 0);
	await m.shutdown();
});

test("an older Claude Code worker (it ran the CLI's own tools) resumes on Sova's tools in a new session: same id, seat, cwd, model; the handoff is its first message", async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-continue-"));
	const agentDir = path.join(root, "agent");
	const proj = path.join(root, "proj");
	fs.mkdirSync(agentDir); fs.mkdirSync(proj);
	const file = sessionFile();
	const first = manager(file, { agentDir, mailboxRoot: path.join(root, "mail1") });
	const second = manager(file, { agentDir, mailboxRoot: path.join(root, "mail2") });
	// Its Claude Code transcript, where the CLI kept it (found by session id).
	const sid = "6c852daa-6abf-4bbd-9ef5-8950d9330968";
	const transcript = path.join(os.homedir(), ".claude", "projects", "-old-slug", `${sid}.jsonl`);
	const answer = `${"x".repeat(3000)} FINAL-WORDS`;
	fs.mkdirSync(path.dirname(transcript), { recursive: true });
	fs.writeFileSync(transcript, [
		{ type: "user", uuid: "u0", isSidechain: false, timestamp: new Date(1).toISOString(), message: { role: "user", content: "Review f01." } },
		{ type: "assistant", uuid: "a1", isSidechain: false, timestamp: new Date(2).toISOString(), message: { id: "m1", model: "claude-opus-5-5", role: "assistant", content: [{ type: "text", text: answer }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } } },
	].map((l) => JSON.stringify(l)).join("\n") + "\n");
	try {
		first.start();
		await first.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "rev", prompt: "Review f01." }] });
		const member = first.workers[1]; // after Sova's coordinator (ag_01)
		member.settle();
		await first.shutdown();
		// What an older Sova recorded for that seat: a native Claude worker, with options and tools only its CLI had.
		file.append(WORKER_MANIFEST_ENTRY_TYPE, {
			v: 1, kind: "worker-manifest", workerId: "ag_02", backend: "claude-code", at: Date.now(), status: "running",
			spec: { cwd: proj, model: "opus[1m]", effort: "high", taskPreview: "Review f01.", wake: true },
			ref: { v: 1, backend: "claude-code", kind: "claude-session-id", locator: sid, cwd: proj },
			launch: { backend: "claude-code", model: "opus[1m]", effort: "high", tools: ["Read", "Bash", "WebFetch", "MultiEdit"], systemPrompt: "be terse", cwd: proj, backendOptions: { permissionMode: "acceptEdits" } },
		});
		second.start();
		const rev = () => second.snapshot().workers.find((w: any) => w.id === "ag_02");
		await until(() => (second.snapshot()?.workers ?? []).length === 3, "the restored claude worker");
		assert.deepEqual([rev().restored, rev().resumable], [true, true]);
		const out = await second.call("agent_resume", { id: "ag_02" });
		const runner = second.workers.at(-1);
		// Same id, group and seat; today's Claude worker: the provider's ref, its effort, Sova's tools, no CLI options.
		assert.deepEqual([runner.id, runner.groupId, runner.backend, runner.cwd], ["ag_02", "run_01", "pi", proj]);
		assert.equal(runner.model, "claude-code-cli/claude-opus-5-6");
		assert.equal(runner.effort, "high");
		assert.deepEqual(runner.tools, ["read", "bash"], "WebFetch and MultiEdit have no equivalent: dropped, not refused");
		assert.equal(runner.backendOptions, undefined, "acceptEdits means nothing on Sova's tools");
		assert.match(runner.systemPrompt, /be terse/);
		assert.equal(decodeMemberContext(runner.env[MEMBER_ENV])?.role, "rev", "it keeps its team seat and role");
		// A new pi session, seeded with the handoff before it opens it; it comes back idle.
		const seeded = runner.resume.sessionFile;
		assert.equal(path.dirname(seeded), path.join(agentDir, "sessions", `--${proj.replace(/^\//, "").replace(/[/\\:]/g, "-")}--`));
		const [header, first_] = fs.readFileSync(seeded, "utf8").trim().split("\n").map((l) => JSON.parse(l));
		assert.deepEqual([header.type, header.cwd], ["session", proj]);
		const text: string = first_.message.content[0].text;
		assert.equal(first_.message.role, "user");
		assert.match(text, /continue the work of ag_02, a Claude Code worker whose run ended/);
		assert.ok(text.includes(transcript), "the old transcript's absolute path");
		assert.match(text, /Its task:\nReview f01\./);
		assert.match(text, /FINAL-WORDS/);
		const last = text.slice(text.indexOf("Its last answer:\n") + "Its last answer:\n".length, text.indexOf("\n\nWait for your next instruction"));
		assert.ok(last.startsWith("…") && last.length <= 2001 && last.endsWith("FINAL-WORDS"), "only the last 2,000 characters of its last answer (the temp home's path length plays no part)");
		assert.equal(runner.status, "waiting");
		assert.equal(runner.lastSteer, undefined, "nothing is sent to it");
		assert.match(out.content[0].text, /^Resumed ag_02 \(rev\) on Sova's tools in a new session .*, continuing its Claude Code session .*6c852daa-6abf-4bbd-9ef5-8950d9330968\.jsonl; nothing was sent to it/);
		// The record now names the new session and keeps the old one as continuedFrom; the old transcript is untouched.
		const resumed = file.entries.filter((e) => e.customType === WORKER_MANIFEST_ENTRY_TYPE && e.data.workerId === "ag_02" && e.data.resumedAt).at(-1)!.data;
		assert.equal(resumed.backend, "pi");
		assert.deepEqual([resumed.ref.kind, resumed.ref.locator], ["pi-session-file", seeded]);
		assert.deepEqual([resumed.continuedFrom.backend, resumed.continuedFrom.ref.locator], ["claude-code", sid]);
		assert.equal(resumed.launch.model, "claude-code-cli/claude-opus-5-6", "a later resume reopens the new session as a pi worker");
		assert.ok(fs.readFileSync(transcript, "utf8").includes("FINAL-WORDS"));
		assert.equal(rev().teamId, "team_01");
	} finally {
		await second.shutdown();
		fs.rmSync(root, { recursive: true, force: true });
		fs.rmSync(path.dirname(transcript), { recursive: true, force: true });
	}
});

test("resolvedModel: the transcript's model, else the snapshot's biggest row, else the spawn model; claude/ dropped for claude-code only", () => {
	const rows = [
		{ model: "claude/claude-sonnet-4-6", input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
		{ model: "claude/claude-haiku-4-5-20251001", input: 10, output: 100, cacheRead: 5000, cacheWrite: 9000 },
	];
	const claude: any = { v: 1, workerId: "ag_01", backend: "claude-code", at: 1, spec: { cwd: "/", model: "haiku", taskPreview: "", wake: true }, usageSnapshot: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, byModel: rows, source: "snapshot" } };
	assert.equal(resolvedModel(claude, { summary: { model: "claude/claude-haiku-4-5-20251001" } as any }), "claude-haiku-4-5-20251001");
	assert.equal(resolvedModel(claude, { summary: undefined }), "claude-haiku-4-5-20251001", "the biggest snapshot row, not the first");
	assert.equal(resolvedModel({ ...claude, usageSnapshot: undefined }, undefined), "haiku", "the spawn model last");
	// pi models are provider/id in every state: nothing is stripped.
	const pi: any = { v: 1, workerId: "ag_02", backend: "pi", at: 1, spec: { cwd: "/", model: "zai/glm-5.3", taskPreview: "", wake: true } };
	assert.equal(resolvedModel(pi, { summary: { model: "claude/odd-provider-model" } as any }), "claude/odd-provider-model");
	assert.equal(resolvedModel(pi, undefined), "zai/glm-5.3");
});

test("a restored Claude worker shows the model it ran under", async () => {
	const file = sessionFile();
	const id = "00000000-0000-4000-8000-00000000b002";
	file.append(WORKER_MANIFEST_ENTRY_TYPE, {
		v: 1, kind: "worker-manifest", workerId: "ag_05", backend: "claude-code", at: 1, name: "c", groupId: "run_05", status: "waiting",
		spec: { cwd: os.tmpdir(), model: "haiku", taskPreview: "t", wake: true }, ref: { v: 1, backend: "claude-code", kind: "claude-session-id", locator: id, cwd: os.tmpdir() },
		usageSnapshot: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, byModel: [{ model: "claude/claude-haiku-4-5-20251001", input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }], source: "snapshot", asOf: 1 },
		launch: { backend: "claude-code", model: "haiku" },
	});
	const m = manager(file);
	m.start();
	await until(() => (m.snapshot()?.workers ?? []).length === 1, "restored");
	assert.equal(m.snapshot().workers[0].model, "claude-haiku-4-5-20251001", "restored: not the spawn alias");
	await m.shutdown();
});

/** A member's request through its mailbox, as member.ts would send it. */
async function ask(worker: any, request: Omit<MailboxRequest, "version" | "id" | "at">) {
	const me = decodeMemberContext(worker.env?.[MEMBER_ENV])!;
	const full: MailboxRequest = { version: 1, id: requestId(), at: Date.now(), ...request };
	writeRequest(me.dir, full);
	const response = await awaitResponse(me.dir, full.id, 3000, undefined, 5);
	assert.ok(response, `answered ${request.type}`);
	return response!;
}

test("restart: a paused team stays paused (its resumed monitor is sent the resume check) and the coordinator's roster keeps tasks and steers", async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-restore-team-"));
	const agentDir = path.join(root, "agent");
	fs.mkdirSync(agentDir);
	const tuple = { backend: "pi", model: "test/model", effort: "low" };
	fs.writeFileSync(path.join(agentDir, "team-defaults.json"), JSON.stringify({
		version: 1,
		coordinator: { enabled: true, role: "coordinator", primary: tuple, fallback: null, instructions: "" },
		monitor: { enabled: true, role: "monitor", primary: tuple, fallback: null, contextPct: 60, everyMinutes: 10, usage: { enabled: true, pausePct: 90, resumeMarginMinutes: 5 }, instructions: "" },
		handover: { retireTimeoutMinutes: 10 },
	}));
	const file = sessionFile();
	const first = manager(file, { agentDir, mailboxRoot: path.join(root, "mail1") });
	const second = manager(file, { agentDir, mailboxRoot: path.join(root, "mail2") });
	try {
		first.start();
		await first.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "Write f01-f10." }] });
		for (const w of first.workers) w.identify(`/nowhere/${w.id}.jsonl`);
		await new Promise((r) => setTimeout(r, 150)); // the throttled refresh writes the refs
		const monitor = first.workers.find((w) => w.name === "monitor");
		await first.call("agent_steer", { id: "ag_02", message: "After f10, also write summary.txt.", mode: "followUp" });
		assert.equal((await ask(monitor, { type: "message", to: "coordinator", message: "zai 5h at 95%", notice: "pause" })).ok, true);
		for (const w of first.workers) w.settle();
		// The reload: this manager and its workers end; a new one reads the same session file.
		await first.shutdown();
		second.start();
		await until(() => (second.snapshot()?.workers ?? []).length === 3, "restored members");
		const resumedMonitor = await second.call("agent_resume", { id: "ag_03" });
		assert.match(resumedMonitor.content[0].text, /^Resumed ag_03 \(monitor\) .*It is the monitor of team_01, which is paused: it was sent its resume check, since its wake_nudges ended with the earlier parent\.$/);
		// An urgent notice item, listed at once.
		const rejoined = second.workers.at(-1);
		await until(() => typeof rejoined.lastSteer === "string" && rejoined.lastSteer.includes("restored while paused"), "the resume check listed");
		assert.match(rejoined.lastSteer, /\[Team team_01 restored while paused\]\n.*your pending wake_nudges ended with it\. Run your standing instruction now: call team_roster;/);
		await second.call("agent_resume", { id: "ag_01" });
		const roster = await ask(second.workers.at(-1), { type: "roster" });
		assert.match(roster.text, /Assignments from the main thread \(the work you route; never replace or cancel it\):\n {4}ag_02 dev:\n {6}\| Write f01-f10\.\n {6}Later instructions from the main thread \(binding: part of dev's assignment; never tell dev they are not its work\), newest last:\n {6}> After f10, also write summary\.txt\./);
		// A resumed non-monitor member is sent nothing, paused team or not.
		const resumedDev = await second.call("agent_resume", { id: "ag_02" });
		assert.match(resumedDev.content[0].text, /idle .*nothing was sent to it/);
		assert.equal(second.workers.at(-1).lastSteer, undefined);
	} finally {
		await second.shutdown();
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("restart: a restored team member's row names its saved team, and still does once resumed", async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-restore-teamid-"));
	const agentDir = path.join(root, "agent");
	fs.mkdirSync(agentDir); // no team-defaults.json: Sova's coordinator and monitor on the chat's own model
	const file = sessionFile();
	const first = manager(file, { agentDir, mailboxRoot: path.join(root, "mail1") });
	const second = manager(file, { agentDir, mailboxRoot: path.join(root, "mail2") });
	try {
		first.start();
		await first.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "Write f01." }, { role: "qa", prompt: "Test f01." }] });
		await first.call("agent_spawn", { agents: [{ prompt: "solo", name: "loner" }] });
		for (const w of first.workers) w.identify(`/nowhere/${w.id}.jsonl`);
		await new Promise((r) => setTimeout(r, 150)); // the throttled refresh writes the refs
		const live = Object.fromEntries(first.snapshot().workers.map((w: any) => [w.name, w.teamId]));
		assert.deepEqual(live, { coordinator: "team_01", dev: "team_01", qa: "team_01", monitor: "team_01", loner: undefined });
		for (const w of first.workers) w.settle();
		await first.shutdown();
		second.start();
		await until(() => (second.snapshot()?.workers ?? []).length === 5, "restored workers");
		const rows = () => Object.fromEntries(second.snapshot().workers.map((w: any) => [w.id, { restored: w.restored, teamId: w.teamId }]));
		// Its team is history until a resume adopts it; the row still names it, from the durable record.
		const restored = { restored: true, teamId: "team_01" };
		assert.deepEqual(rows(), {
			ag_01: restored, ag_02: restored, ag_03: restored, ag_04: restored,
			ag_05: { restored: true, teamId: undefined },
		});
		await second.call("agent_resume", { id: "ag_02" });
		await until(() => second.snapshot().workers.find((w: any) => w.id === "ag_02")?.restored === undefined, "ag_02 resumed");
		assert.deepEqual(rows(), {
			ag_01: restored, ag_02: { restored: undefined, teamId: "team_01" }, ag_03: restored, ag_04: restored,
			ag_05: { restored: true, teamId: undefined },
		});
	} finally {
		await second.shutdown();
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("resume: the worktree gate applies again — refused once the worker's worktree is dropped, allowed while it is active", async () => {
	const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "subagents-resume-wt-")));
	const live = path.join(root, "live");
	const wt = path.join(root, "wt");
	fs.mkdirSync(live);
	fs.mkdirSync(wt);
	const tree = (status: string) => ({ version: 1, trees: [{ path: wt, branch: "feat/x", base: "a", status, session: "owner", how: "created", at: 1 }] });
	const confinable = { version: 1, on: false, extensionPath: path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "sandbox"), enforcement: "none", workerLaunch: (req: { root?: string }) => ({ kind: "pi", extensionPath: path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "sandbox"), flags: { sandbox: "on", "sandbox-parent": req.root ?? "" } }) };
	const file = sessionFile();
	file.append("worktrees", tree("active"));
	try {
		const first = manager(file);
		first.ctx.cwd = live;
		first.start();
		first.bus.emit("sandbox:state", confinable);
		await first.call("agent_spawn", { prompt: "in the tree", name: "t", cwd: wt });
		first.workers[0].identify("/nowhere/t.jsonl");
		await new Promise((r) => setTimeout(r, 150));
		first.workers[0].settle();
		await new Promise((r) => setTimeout(r, 150));
		// The restart; meanwhile the worktree is dropped from the set.
		file.append("worktrees", tree("dropped"));
		const m = manager(file);
		m.ctx.cwd = live;
		m.start();
		m.bus.emit("sandbox:state", confinable);
		await until(() => (m.snapshot()?.workers ?? []).length === 1, "the restored worker");
		await assert.rejects(m.call("agent_resume", { id: "ag_01" }), /outside this session's cwd and its worktrees/);
		file.append("worktrees", tree("active"));
		const out = await m.call("agent_resume", { id: "ag_01" });
		assert.match(out.content[0].text, /Resumed ag_01/);
		assert.deepEqual(m.workers.at(-1).flags, { sandbox: "on", "sandbox-parent": wt }, "confined to its worktree again");
		await m.shutdown();
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("resume: a worker takes the parent's CURRENT worker modes, not its first start's; restored ones show what they were given", async () => {
	const BLOCK = "# Minor mode: spec (worker form, test)";
	const file = sessionFile();
	const first = manager(file);
	first.start();
	first.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: ["spec"], prompt: BLOCK });
	await first.call("agent_spawn", { agents: [{ prompt: "one", name: "a", systemPrompt: "BRIEF" }, { prompt: "two", name: "b", systemPrompt: "BRIEF" }] });
	for (const [i, w] of first.workers.entries()) { w.identify(`/nowhere/m${i}.jsonl`); }
	await new Promise((r) => setTimeout(r, 150));
	for (const w of first.workers) w.settle();
	assert.equal(first.workers[0].systemPrompt, `BRIEF\n\n${BLOCK}`);

	const m = manager(file);
	m.start();
	await until(() => (m.snapshot()?.workers ?? []).length === 2, "restored workers");
	assert.deepEqual(m.snapshot().workers.map((w: any) => w.modes), [["spec"], ["spec"]], "a restored worker shows the modes its record names");
	// The parent turned spec off since: a resume gives none.
	m.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: [] });
	await m.call("agent_resume", { id: "ag_01" });
	assert.equal(m.workers.at(-1).systemPrompt, "BRIEF", "no block: the raw brief, re-applied");
	const recordsOf = (id: string) => file.entries.filter((e) => e.customType === WORKER_MANIFEST_ENTRY_TYPE && e.data.workerId === id).map((e) => e.data);
	assert.deepEqual(recordsOf("ag_01").find((r) => r.resumedAt)?.modes, [], "the resume records what it gave: none");
	await until(() => m.snapshot().workers.find((w: any) => w.id === "ag_01")?.status === "waiting", "resumed snapshot");
	assert.ok(!("modes" in m.snapshot().workers.find((w: any) => w.id === "ag_01")), "given none now: no field");
	// And back on: the next resume carries the block once, after the brief.
	m.bus.emit(MODE_WORKER_EVENT, { version: 1, minorModes: ["spec"], prompt: BLOCK });
	await m.call("agent_resume", { id: "ag_02" });
	assert.equal(m.workers.at(-1).systemPrompt, `BRIEF\n\n${BLOCK}`);
	assert.deepEqual(recordsOf("ag_02").find((r) => r.resumedAt)?.modes, ["spec"]);
	await m.shutdown();
	await first.shutdown();
});

/** A paused team under `manager`, its parent shut down with `nudge` kept and every member stopped. */
async function pausedTeamWithKeptNudge(opts: { fireAt: number }) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-nudge-parent-"));
	const agentDir = path.join(root, "agent");
	fs.mkdirSync(agentDir);
	const tuple = { backend: "pi", model: "test/model", effort: "low" };
	fs.writeFileSync(path.join(agentDir, "team-defaults.json"), JSON.stringify({
		version: 1,
		coordinator: { enabled: true, role: "coordinator", primary: tuple, fallback: null, instructions: "" },
		monitor: { enabled: true, role: "monitor", primary: tuple, fallback: null, contextPct: 60, everyMinutes: 10, usage: { enabled: true, pausePct: 90, resumeMarginMinutes: 5 }, instructions: "" },
		handover: { retireTimeoutMinutes: 10 },
	}));
	const file = sessionFile();
	const mailboxRoot = path.join(root, "mail");
	const first = manager(file, { agentDir, mailboxRoot });
	first.start();
	await first.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "Write f01-f10." }] });
	for (const w of first.workers) w.identify(`/nowhere/${w.id}.jsonl`);
	await new Promise((r) => setTimeout(r, 150)); // the throttled refresh writes the refs
	const monitor = first.workers.find((w) => w.name === "monitor");
	assert.equal((await ask(monitor, { type: "message", to: "coordinator", message: "zai 5h at 95%", notice: "pause" })).ok, true);
	await ask(monitor, { type: "nudge", nudge: { action: "schedule", delay: "1h", reason: "resume check" } });
	for (const w of first.workers) w.settle();
	await first.shutdown();
	const nudgesFile = path.join(mailboxRoot, "nudges.json");
	const kept = () => JSON.parse(fs.readFileSync(nudgesFile, "utf8"));
	const saved = kept();
	saved.ag_03.active[0].fireAt = opts.fireAt;
	fs.writeFileSync(nudgesFile, JSON.stringify(saved));
	return { root, agentDir, file, mailboxRoot, kept };
}

test("a paused team with no member running: the parent's start loads the kept nudge, resumes the stopped monitor first, then delivers it", async () => {
	const t = await pausedTeamWithKeptNudge({ fireAt: Date.now() - 1000 });
	const second = manager(t.file, { agentDir: t.agentDir, mailboxRoot: t.mailboxRoot });
	try {
		second.start();
		await until(() => second.workers.some((w) => w.lastSteer?.includes?.("[wake_nudge n1]")), "the monitor got the nudge");
		const monitor = second.workers.find((w) => w.lastSteer?.includes?.("[wake_nudge n1]"));
		assert.equal(second.workers.filter((w) => w.id === monitor.id).length, 1, "resumed once");
		assert.doesNotMatch(monitor.lastSteer, /restored while paused/, "the nudge is the resume check: no second one");
		await until(() => t.kept().ag_03?.active.length === 0, "delivered, so the mailbox lets go of it");
	} finally {
		await second.shutdown();
		fs.rmSync(t.root, { recursive: true, force: true });
	}
});

test("a due monitor nudge whose monitor can't be resumed is kept in the mailbox, never dropped", async () => {
	const t = await pausedTeamWithKeptNudge({ fireAt: Date.now() - 1000 });
	// Its session ref gone from the record: resumeWorker refuses ("no backend session was recorded").
	for (const e of t.file.entries as any[]) if (e.customType === WORKER_MANIFEST_ENTRY_TYPE && e.data?.workerId === "ag_03") delete e.data.ref;
	const second = manager(t.file, { agentDir: t.agentDir, mailboxRoot: t.mailboxRoot });
	try {
		second.start();
		await until(() => (second.snapshot()?.workers ?? []).length === 3, "restored members");
		await new Promise((r) => setTimeout(r, 300)); // past the armed nudge's delay of 0 and its failed resume
		assert.deepEqual(t.kept().ag_03.active.map((n: any) => n.id), ["n1"]);
		assert.equal(second.workers.some((w) => w.lastSteer?.includes?.("[wake_nudge")), false);
	} finally {
		await second.shutdown();
		fs.rmSync(t.root, { recursive: true, force: true });
	}
});

test("a nudge the parent's archive cancelled isn't armed at its next start", async () => {
	const t = await pausedTeamWithKeptNudge({ fireAt: Date.now() - 1000 });
	const saved = { dir: process.env[WAKE_DIR_ENV], path: process.env.SOVA_CHAT_PATH };
	const dir = path.join(t.root, "wake");
	cancelWakesBefore(dir, "owner", Date.now());
	process.env[WAKE_DIR_ENV] = dir;
	process.env.SOVA_CHAT_PATH = "/sessions/restore.jsonl";
	const second = manager(t.file, { agentDir: t.agentDir, mailboxRoot: t.mailboxRoot, sessionFile: "/sessions/restore.jsonl" });
	try {
		second.start();
		await until(() => t.kept().ag_03?.active.length === 0, "the cancelled nudge is gone from the mailbox");
		assert.equal(second.workers.some((w) => w.lastSteer?.includes?.("[wake_nudge")), false);
	} finally {
		await second.shutdown();
		if (saved.dir === undefined) delete process.env[WAKE_DIR_ENV];
		else process.env[WAKE_DIR_ENV] = saved.dir;
		if (saved.path === undefined) delete process.env.SOVA_CHAT_PATH;
		else process.env.SOVA_CHAT_PATH = saved.path;
		fs.rmSync(t.root, { recursive: true, force: true });
	}
});

test("a parent with a hosted chat publishes a team's due nudges, and not a held one", async () => {
	const t = await pausedTeamWithKeptNudge({ fireAt: Date.now() + 3_600_000 });
	const saved = { dir: process.env[WAKE_DIR_ENV], path: process.env.SOVA_CHAT_PATH };
	const dir = path.join(t.root, "wake");
	process.env[WAKE_DIR_ENV] = dir;
	process.env.SOVA_CHAT_PATH = "/sessions/restore.jsonl";
	const second = manager(t.file, { agentDir: t.agentDir, mailboxRoot: t.mailboxRoot, sessionFile: "/sessions/restore.jsonl" });
	try {
		second.start();
		await until(() => readWakeRecords(dir).length === 1, "published at the parent's start");
		const [record] = readWakeRecords(dir);
		assert.equal(record!.source, "team");
		assert.deepEqual(record!.items.map((i) => i.id), ["ag_03:n1"]);
		await second.shutdown();
		assert.equal(readWakeRecords(dir).length, 1, "a closing parent keeps it: it is what brings the parent back");
	} finally {
		await second.shutdown().catch(() => {});
		if (saved.dir === undefined) delete process.env[WAKE_DIR_ENV];
		else process.env[WAKE_DIR_ENV] = saved.dir;
		if (saved.path === undefined) delete process.env.SOVA_CHAT_PATH;
		else process.env.SOVA_CHAT_PATH = saved.path;
		fs.rmSync(t.root, { recursive: true, force: true });
	}
});

test("briefing: after a reload a member created with its role alone still waits, and what was held for it is still held", async () => {
	// A team created with Team briefing on, in a chat that then restarts: the member's "no instruction yet" is
	// on the team record and folds back, so nothing delivers its held items after the restart either (§app.teams/briefing).
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagents-brief-reload-"));
	const agentDir = path.join(root, "agent");
	fs.mkdirSync(agentDir, { recursive: true });
	fs.writeFileSync(path.join(agentDir, "team-briefing.json"), JSON.stringify({ version: 1, on: true, mode: "all" }));
	const mail = path.join(root, "mail");
	const file = sessionFile();
	try {
		const first = manager(file, { agentDir, mailboxRoot: mail });
		first.start();
		await first.call("team_create", { name: "Crew", objective: "Ship", members: [{ role: "dev" }, { role: "qa" }] });
		const memberOf = (id: string) => decodeMemberContext(first.workers.find((w: any) => w.id === id)?.env?.[MEMBER_ENV]);
		// qa messages dev while dev waits for its brief: stored, never listed.
		const request: MailboxRequest = { version: 1, id: requestId(), at: Date.now(), type: "message", to: "dev", message: "Which schema?" } as MailboxRequest;
		writeRequest(memberOf("ag_03")!.dir, request);
		const answer = await awaitResponse(memberOf("ag_03")!.dir, request.id, 3000, undefined, 5);
		assert.ok(answer?.ok, answer?.text);
		await new Promise((r) => setTimeout(r, 120));
		const held = readMemberItems(memberOf("ag_02")!.dir);
		assert.equal(held.length, 1, "the message is stored for it");
		assert.equal(held[0]!.listedAt, undefined, "and never listed while it waits");
		const memberDir = memberOf("ag_02")!.dir;
		await first.shutdown();
		// The restart: a new manager on the same session entries, agent dir and mailbox.
		const next = manager(file, { agentDir, mailboxRoot: mail });
		next.start();
		await new Promise((r) => setTimeout(r, 200));
		const after = readMemberItems(memberDir);
		assert.equal(after.length, 1, "the item survives the reload");
		assert.equal(after[0]!.listedAt, undefined, "and it is still held: the member still has no instruction");
		assert.equal(next.workers.filter((w: any) => (w.lastSteer ?? "").includes("Which schema")).length, 0, "nothing woke it");
		await next.shutdown();
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});
