/**
 * The chat bridge moving a turn to the next Claude login on a usage limit or a failed sign-in,
 * against a fake CLI and a temporary login registry (accounts.ts): no live Claude, no real login.
 */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PassThrough, Writable } from "node:stream";
import { test } from "node:test";
import type { Message, Tool } from "@earendil-works/pi-ai";
import { SessionBridge } from "./session-bridge.ts";
import { pickChatLogin } from "./login-command.ts";
import type { ClaudeFrame, ClaudeTurnRequest } from "./types.ts";
import { parseUsageLine } from "../../llm-inflight/usage-record.ts";
import { DEFAULT_TEXTS, forgetReservationsForTest, reservationsPath, UNREADABLE_TEXT, updateReservations, type LoginReservations } from "../login-reservations.ts";
import { ACCOUNTS_DEV_ENV, ClaudeLogins, loginDir, loginUsers, markLeaving, readLeaving, readLoginPicks, updateAccounts, writeAccounts, type ClaudeLoginContext, type ClaudeLoginEntry } from "../accounts.ts";

/** A CLI child that answers initialize, and answers each user message with `reply(frame)`'s events. */
class FakeCli extends EventEmitter {
	readonly stdout = new PassThrough();
	readonly stderr = new PassThrough();
	readonly stdin: Writable;
	readonly env: Record<string, string>;
	argv: string[] = [];
	readonly users: Record<string, any>[] = [];
	exited = false;
	private buffer = "";
	readonly pid: number;
	private readonly reply: (user: Record<string, any>) => Record<string, any>[];
	constructor(options: any, pid: number, reply: (user: Record<string, any>) => Record<string, any>[]) {
		super();
		this.pid = pid; this.reply = reply;
		this.env = options?.env ?? {};
		this.stdin = new Writable({ write: (chunk, _e, cb) => { this.ingest(String(chunk)); cb(); } });
		this.stdin.on("finish", () => this.exit());
	}
	private ingest(text: string): void {
		this.buffer += text;
		for (let nl = this.buffer.indexOf("\n"); nl >= 0; nl = this.buffer.indexOf("\n")) {
			const frame = JSON.parse(this.buffer.slice(0, nl));
			this.buffer = this.buffer.slice(nl + 1);
			if (frame.type === "control_request") this.out({ type: "control_response", response: { subtype: "success", request_id: frame.request_id } });
			if (frame.type === "user") {
				this.users.push(frame);
				setTimeout(() => { for (const e of this.reply(frame)) this.out(e); }, 5);
			}
		}
	}
	out(frame: unknown): void { if (!this.exited) this.stdout.write(`${JSON.stringify(frame)}\n`); }
	kill(): boolean { this.exit(); return true; }
	exit(): void {
		if (this.exited) return;
		this.exited = true;
		this.emit("exit", 0, null); this.emit("close", 0, null);
	}
}

const LIMIT = (resetsAt: number) => [
	{ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt, rateLimitType: "five_hour" } },
	{ type: "assistant", message: { model: "<synthetic>", role: "assistant", content: [{ type: "text", text: "You've hit your limit" }], stop_reason: "stop_sequence", usage: { input_tokens: 0, output_tokens: 0 } }, error: "rate_limit", parent_tool_use_id: null },
	{ type: "result", subtype: "success", is_error: true, result: "You've hit your limit" },
];
const AUTH = [
	{ type: "assistant", message: { model: "<synthetic>", role: "assistant", content: [{ type: "text", text: "Not logged in · Please run /login" }], stop_reason: "stop_sequence", usage: { input_tokens: 0, output_tokens: 0 } }, error: "authentication_failed", parent_tool_use_id: null },
	{ type: "result", subtype: "success", is_error: true, result: "Not logged in · Please run /login" },
];
const ANSWER = (text: string) => [
	{ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 5, output_tokens: 0 } } } },
	{ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } },
	{ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } },
	{ type: "stream_event", event: { type: "content_block_stop", index: 0 } },
	{ type: "stream_event", event: { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { input_tokens: 5, output_tokens: 2 } } },
	{ type: "stream_event", event: { type: "message_stop" } },
	{ type: "result", subtype: "success", is_error: false, result: text },
];

const tools: Tool[] = [];
const user = (text: string): Message => ({ role: "user", content: text, timestamp: 1 });
const request = (messages: Message[]): ClaudeTurnRequest => ({ model: "sonnet", sessionId: "pi-session-1", tools, messages });
const A = "l-0000000a", B = "l-0000000b";

function setup(t: { after: (fn: () => void) => void }, replyFor: (login: string, n: number) => Record<string, any>[], env: Record<string, string> = {}, pool = false, loginContext?: () => ClaudeLoginContext | undefined) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "claude-login-failover-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	const agentDir = path.join(root, "agent");
	const claudeDir = path.join(root, "claude");
	fs.mkdirSync(path.join(claudeDir, "projects"), { recursive: true });
	fs.mkdirSync(agentDir, { recursive: true });
	if (pool) {
		// The mesh is on: the pool's paths (leaving marks, failoverAsync).
		fs.mkdirSync(path.join(agentDir, "sova"));
		fs.writeFileSync(path.join(agentDir, "sova", "peers.json"), JSON.stringify({ version: 1, self: { id: "local", label: "Desk" }, peers: [{ id: "vps", label: "Vps", nodeId: "n-vps", dnsName: "vps.example.invalid" }] }));
	}
	writeAccounts(agentDir, {
		version: 1,
		logins: [
			{ id: A, addedAt: 1, enabled: true, device: "local", identity: { accountUuid: "acct-a", email: "a@example.com" } },
			{ id: B, addedAt: 2, enabled: true, device: "local", identity: { accountUuid: "acct-b", email: "b@example.com" } },
		],
		devices: { local: { order: [A, B, "default"] } },
	});
	const logins = new ClaudeLogins({ agentDir, env: { PI_CODING_AGENT_DIR: agentDir, CLAUDE_CONFIG_DIR: claudeDir, ...env } });
	const children: FakeCli[] = [];
	const loginOf = (child: FakeCli) => child.env.CLAUDE_CONFIG_DIR === loginDir(agentDir, A) ? A : child.env.CLAUDE_CONFIG_DIR === loginDir(agentDir, B) ? B : "default";
	const bridge = new SessionBridge({
		cwd: root, projectsRoot: path.join(claudeDir, "projects"), logins, executable: "claude", ...(loginContext ? { loginContext } : {}),
		spawnImpl: ((_c: string, argv: string[], options: any) => {
			const n = children.length;
			let child!: FakeCli;
			child = new FakeCli(options, 7000 + n, () => replyFor(loginOf(child), n));
			child.argv = argv;
			children.push(child);
			return child as any;
		}) as any,
		signalGroupImpl: (pid) => { children.find((c) => c.pid === pid)?.kill(); },
		timings: { requestTimeoutMs: 500, eofGraceMs: 20, termGraceMs: 20, pipeDrainMs: 5, abortGraceMs: 200 },
		onDebug: () => {},
	});
	const entries: Seen[] = [];
	bridge.setSessionLogin("pi-session-1", undefined, (entry, note) => entries.push(seen(entry, note)));
	// An announced session: without it a tool-less request is a one-shot, torn down after its turn.
	bridge.setSessionCwd("pi-session-1", root);
	t.after(() => bridge.disposeAll());
	return { bridge, children, entries, agentDir, root, loginOf, logins };
}

async function collect(frames: AsyncIterable<ClaudeFrame>): Promise<ClaudeFrame[]> {
	const out: ClaudeFrame[] = [];
	for await (const frame of frames) out.push(frame);
	return out;
}
const texts = (frames: ClaudeFrame[]) => JSON.stringify(frames);
/** An entry the bridge asked to append, with the notice it handed beside it (never stored in a new chat's entry). */
type Seen = ClaudeLoginEntry & { note?: string };
const seen = (entry: ClaudeLoginEntry, note?: string): Seen => ({ ...entry, ...(note !== undefined ? { note } : {}) });

test("a limit before anything streamed moves the turn to the next login and answers in the same turn", { timeout: 8000 }, async (t) => {
	const resetsAt = Math.floor(Date.now() / 1000) + 3600;
	const s = setup(t, (login) => login === A ? LIMIT(resetsAt) : ANSWER("hello from B"));
	const frames = await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal(s.children.length, 2);
	assert.equal(s.loginOf(s.children[0]!), A);
	assert.equal(s.loginOf(s.children[1]!), B);
	assert.equal(s.children[0]!.exited, true, "the failed login's child is gone");
	const result = frames.at(-1) as any;
	assert.equal(result.type, "result");
	assert.equal(result.outcome, "success");
	assert.ok(texts(frames).includes("hello from B"));
	assert.ok(!texts(frames).includes("hit your limit"), "the synthetic failure message never reaches pi");
	// The new child heard the same first-contact message, unwrapped.
	assert.deepEqual(s.children[1]!.users[0]!.message.content, [{ type: "text", text: "hi" }]);
	// Recorded: first A (the initial selection), then the switch with its notice.
	assert.deepEqual(s.entries.map((e) => [e.login, e.from]), [[A, undefined], [B, A]]);
	assert.match(s.entries[1]!.note!, /^Claude: switched a@example.com → b@example.com \(5h limit, resets /);
	assert.equal(s.logins.readinessOf(A).state, "limited");
	// The next turn continues on B's live child.
	const next = await collect(s.bridge.runTurn(request([user("hi"), { role: "assistant", content: [{ type: "text", text: "hello from B" }], api: "anthropic-messages", provider: "claude-code-cli", model: "sonnet", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: 2 } as Message, user("again")])));
	assert.equal(s.children.length, 2);
	assert.equal((next.at(-1) as any).outcome, "success");
});

test("thinking progress before a limit is no answer: the turn still moves to the next login", { timeout: 8000 }, async (t) => {
	const resetsAt = Math.floor(Date.now() / 1000) + 3600;
	const s = setup(t, (login) => login === A ? [{ type: "system", subtype: "thinking_tokens" }, ...LIMIT(resetsAt)] : ANSWER("hello from B"));
	const frames = await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal((frames.at(-1) as any).outcome, "success");
	assert.ok(texts(frames).includes("hello from B"));
});

test("a chat from before login ids keeps labelled entries; a new one names logins by id (§app.claude-logins/login-ids)", { timeout: 8000 }, async (t) => {
	const resetsAt = Math.floor(Date.now() / 1000) + 3600;
	const s = setup(t, (login) => login === A ? LIMIT(resetsAt) : ANSWER("hello from B"));
	await collect(s.bridge.runTurn(request([user("hi")])));
	assert.deepEqual(s.entries[0], { v: 1, login: A, device: "local" }, "ids and this device's registry id only");
	assert.deepEqual([s.entries[1]!.label, s.entries[1]!.fromLabel, s.entries[1]!.text], [undefined, undefined, undefined]);
	assert.equal(s.entries[1]!.window, "five_hour");

	const r = setup(t, (login) => login === A ? LIMIT(resetsAt) : ANSWER("hello from B"));
	r.bridge.setSessionLogin("pi-session-1", undefined, (entry, note) => r.entries.push(seen(entry, note)), true);
	await collect(r.bridge.runTurn(request([user("hi")])));
	assert.equal(r.entries[0]!.label, "a@example.com", "an older chat's entries keep today's shape");
	assert.equal(r.entries[1]!.fromLabel, "a@example.com");
	assert.match(r.entries[1]!.text!, /^Claude: switched a@example.com → b@example.com \(5h limit, resets /);
});

test("a session records the login it starts on, default included, and a recorded one is not recorded again", { timeout: 8000 }, async (t) => {
	const s = setup(t, () => ANSWER("ok"));
	updateAccounts(s.agentDir, (a) => { for (const l of a.logins) l.enabled = false; });
	await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal(s.loginOf(s.children[0]!), "default");
	assert.deepEqual(s.entries.map((e) => [e.login, e.from]), [["default", undefined]], "the first turn records its login, even default");

	const r = setup(t, () => ANSWER("ok"));
	r.bridge.setSessionLogin("pi-session-1", B, (entry, note) => r.entries.push(seen(entry, note)));
	await collect(r.bridge.runTurn(request([user("hi")])));
	assert.equal(r.loginOf(r.children[0]!), B, "a recorded login that is still usable is kept");
	assert.deepEqual(r.entries, [], "and is not recorded a second time");
});

test("an auth failure on every login ends the turn with the error, as before", { timeout: 8000 }, async (t) => {
	const s = setup(t, () => AUTH);
	const frames = await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal(s.children.length, 3, "A, then B, then default: each tried once");
	const result = frames.at(-1) as any;
	assert.equal(result.outcome, "error");
	assert.match(result.message, /Not logged in/);
	assert.deepEqual(s.entries.map((e) => e.login), [A, B, "default"]);
});

test("a failure after the answer began ends the turn, and the next turn starts on the next login", { timeout: 8000 }, async (t) => {
	const partial = ANSWER("partial").slice(0, 3);
	const s = setup(t, (login, n) => login === A && n === 0 ? [...partial, ...LIMIT(Math.floor(Date.now() / 1000) + 60)] : ANSWER("ok"));
	const frames = await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal((frames.at(-1) as any).outcome, "error");
	assert.equal(s.children.length, 1, "no switch once part of the answer reached pi");
	await collect(s.bridge.runTurn(request([user("hi"), user("retry")])));
	assert.equal(s.children.length, 2);
	assert.equal(s.loginOf(s.children[1]!), B);
});

test("the development switch makes a login fail without sending the message", { timeout: 8000 }, async (t) => {
	const s = setup(t, () => ANSWER("real answer"), { [ACCOUNTS_DEV_ENV]: "1" });
	fs.writeFileSync(path.join(s.agentDir, "claude-accounts-dev.json"), JSON.stringify({ forceLimit: [A] }));
	const frames = await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal(s.children[0]!.users.length, 0, "A's CLI never received the message");
	assert.equal(s.loginOf(s.children[1]!), B);
	assert.ok(texts(frames).includes("real answer"));
});

test("the pool: a limit marks the login leaving and the same turn answers on the next login", { timeout: 8000 }, async (t) => {
	const s = setup(t, (login) => login === A ? LIMIT(Math.floor(Date.now() / 1000) + 3600) : ANSWER("ok from B"), {}, true);
	const frames = await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal((frames.at(-1) as any).type, "result");
	assert.notEqual((frames.at(-1) as any).outcome, "error", "the turn succeeded, on B");
	assert.equal(s.loginOf(s.children.at(-1)!), B);
	assert.equal(readLeaving(s.agentDir, A)?.reason, "limit", "A goes back to the keeper");
	assert.ok(s.entries.some((e) => e.from === A && e.login === B && e.reason === "limit"));
});

test("the pool: an idle chat child whose login leaves is torn down, and the next turn starts on the next login", { timeout: 8000 }, async (t) => {
	const s = setup(t, () => ANSWER("ok"), {}, true);
	await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal(s.loginOf(s.children[0]!), A);
	const lease = path.join(loginDir(s.agentDir, A), ".sova-leases", `${process.pid}.json`);
	assert.ok(fs.existsSync(lease), "the child holds a lease on A");
	markLeaving(s.agentDir, A, "user");
	loginUsers().tick();
	for (let i = 0; i < 200 && !s.children[0]!.exited; i++) await new Promise((r) => setTimeout(r, 5));
	assert.equal(s.children[0]!.exited, true, "the idle child on A was stopped");
	for (let i = 0; i < 200 && fs.existsSync(lease); i++) await new Promise((r) => setTimeout(r, 5));
	assert.equal(fs.existsSync(lease), false, "and its lease is gone: A can leave");
	await collect(s.bridge.runTurn(request([user("hi"), { role: "assistant", content: [{ type: "text", text: "ok" }], api: "x", provider: "x", model: "x", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: 2 } as any, user("again")])));
	assert.equal(s.loginOf(s.children[1]!), B, "the next turn starts on B");
	// Never silent: the move is recorded with the login it left and why.
	const moved = s.entries.at(-1)!;
	assert.deepEqual([moved.login, moved.from, moved.fromLabel, moved.reason, moved.cause], [B, A, undefined, "moved", "left"]);
	assert.equal(moved.note, "Claude: switched a@example.com → b@example.com (a@example.com left this device)");
});

test("the pool: a chat whose recorded login went free at the keeper takes it back, with no note", { timeout: 8000 }, async (t) => {
	const s = setup(t, () => ANSWER("ok"), {}, true);
	signIn(s.agentDir);
	s.bridge.setSessionLogin("pi-session-1", A, (entry, note) => s.entries.push(seen(entry, note)));
	updateAccounts(s.agentDir, (a) => { a.logins.find((l) => l.id === A)!.device = null; });
	const taken: string[] = [];
	s.logins.take = async (id: string) => { taken.push(id); updateAccounts(s.agentDir, (a) => { a.logins.find((l) => l.id === id)!.device = "local"; }); };
	await collect(s.bridge.runTurn(request([user("hi")])));
	assert.deepEqual(taken, [A], "it asked for its own login by name");
	assert.equal(s.loginOf(s.children[0]!), A, "and runs on it again");
	assert.deepEqual(s.entries, [], "nothing changed, so nothing is recorded");
});

test("the pool: a recorded login that is gone (held elsewhere, removed) moves the chat with a note naming why", { timeout: 8000 }, async (t) => {
	const s = setup(t, () => ANSWER("ok"), {}, true);
	s.bridge.setSessionLogin("pi-session-1", A, (entry, note) => s.entries.push(seen(entry, note)));
	updateAccounts(s.agentDir, (a) => { a.logins.find((l) => l.id === A)!.device = "vps"; });
	let took = 0;
	s.logins.take = async () => { took++; };
	await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal(took, 0, "a login another device holds is not asked for");
	assert.equal(s.loginOf(s.children[0]!), B);
	assert.deepEqual(s.entries.map((e) => [e.login, e.from, e.reason, e.cause, e.note]), [[B, A, "moved", "left", "Claude: switched a@example.com → b@example.com (a@example.com left this device)"]]);

	const r = setup(t, () => ANSWER("ok"), {}, true);
	r.bridge.setSessionLogin("pi-session-1", A, (entry, note) => r.entries.push(seen(entry, note)));
	updateAccounts(r.agentDir, (a) => { a.logins = a.logins.filter((l) => l.id !== A); a.devices.local!.order = [B, "default"]; });
	await collect(r.bridge.runTurn(request([user("hi")])));
	assert.deepEqual(r.entries.map((e) => [e.login, e.from, e.fromLabel, e.reason, e.cause, e.note]), [[B, A, undefined, "moved", "removed", `Claude: switched ${A} → b@example.com (${A} was removed)`]]);
});

test("a chat that moved here from another device: its login held there is \"not usable on this device\", never \"left\"", { timeout: 8000 }, async (t) => {
	const s = setup(t, () => ANSWER("ok"), {}, true);
	// Its newest entry was written on vps, which still holds A.
	s.bridge.setSessionLogin("pi-session-1", A, (entry, note) => s.entries.push(seen(entry, note)), false, "vps");
	updateAccounts(s.agentDir, (a) => { a.logins.find((l) => l.id === A)!.device = "vps"; });
	await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal(s.loginOf(s.children[0]!), B);
	assert.deepEqual(s.entries.map((e) => [e.login, e.from, e.reason, e.cause, e.device, e.note]),
		[[B, A, "moved", "unusable", "local", "Claude: switched a@example.com → b@example.com (a@example.com is not usable on this device)"]]);

	// Written here (or saying no device): as before, it left this device.
	const r = setup(t, () => ANSWER("ok"), {}, true);
	r.bridge.setSessionLogin("pi-session-1", A, (entry, note) => r.entries.push(seen(entry, note)), false, "local");
	updateAccounts(r.agentDir, (a) => { a.logins.find((l) => l.id === A)!.device = "vps"; });
	await collect(r.bridge.runTurn(request([user("hi")])));
	assert.deepEqual(r.entries.map((e) => [e.cause, e.device]), [["left", "local"]]);
});

// ---- A pick in the composer (§app.claude-logins/switch-login) ------------------------------------

const said = (text: string, n = 2): Message => ({ role: "assistant", content: [{ type: "text", text }], api: "x", provider: "x", model: "x", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: n } as any);
/** The session branch as pi holds it: the entries the bridge asked to append. */
const branchOf = (entries: Seen[]) => entries.map(({ note: _note, ...data }) => ({ type: "custom", customType: "claude-login", data }));
/** A pick needs a signed-in login: an empty synthetic credentials file is enough to say so. */
function signIn(agentDir: string): void {
	for (const id of [A, B]) {
		fs.mkdirSync(loginDir(agentDir, id), { recursive: true });
		fs.writeFileSync(path.join(loginDir(agentDir, id), ".credentials.json"), "{}");
	}
}

test("a pick moves an idle chat now: the manual entry and note, the next turn folded on the picked login, then the device order again", { timeout: 8000 }, async (t) => {
	let bTurns = 0;
	const s = setup(t, (login) => {
		if (login !== B) return ANSWER(`ok from ${login}`);
		bTurns++;
		return bTurns === 2 ? LIMIT(Math.floor(Date.now() / 1000) + 3600) : ANSWER("ok from B");
	});
	signIn(s.agentDir);
	await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal(s.loginOf(s.children[0]!), A);

	assert.equal(await pickChatLogin(B, { id: "pi-session-1", branch: branchOf(s.entries) }, { bridge: s.bridge, logins: s.logins }), "switched");
	const pick = s.entries.at(-1)!;
	assert.deepEqual([pick.login, pick.from, pick.reason], [B, A, "manual"]);
	assert.equal(pick.note, "Claude: switched a@example.com → b@example.com (chosen by you)");
	assert.doesNotMatch(JSON.stringify(s.entries.map(({ note: _n, ...e }) => e)), /@/, "a new chat's entries hold no email (§app.claude-logins/login-ids)");
	assert.deepEqual(readLoginPicks(s.agentDir, B).map((p) => p.session), ["pi-session-1"], "the pick is marked on B");
	for (let i = 0; i < 200 && !s.children[0]!.exited; i++) await new Promise((r) => setTimeout(r, 5));
	assert.equal(s.children[0]!.exited, true, "the idle child on A stops at once");
	// A worker starts on the device's order, whatever the chat picked.
	assert.equal(s.logins.select().id, A, "workers are unaffected");

	const second = await collect(s.bridge.runTurn(request([user("hi"), said("ok from l-0000000a"), user("again")])));
	assert.equal((second.at(-1) as any).outcome, "success");
	assert.equal(s.children.length, 2);
	assert.equal(s.loginOf(s.children[1]!), B, "the next turn runs on the pick");
	const folded = JSON.stringify(s.children[1]!.users[0]!.message.content);
	assert.ok(folded.includes("hi") && folded.includes("again"), "with the history folded into its one message");
	assert.equal(s.entries.length, 2, "and the pick is not recorded twice");

	// Nothing pins it: a limit on B moves on in the device's order (to A), as for any chat.
	const third = await collect(s.bridge.runTurn(request([user("hi"), said("ok from l-0000000a"), user("again"), said("ok from B", 3), user("more")])));
	assert.equal((third.at(-1) as any).outcome, "success");
	assert.equal(s.loginOf(s.children.at(-1)!), A);
	assert.deepEqual([s.entries.at(-1)!.from, s.entries.at(-1)!.login, s.entries.at(-1)!.reason], [B, A, "limit"]);
	assert.deepEqual(readLoginPicks(s.agentDir, B), [], "and the chat's mark on B goes with it");
});

test("a pick before the chat's first Claude turn only records it, and the first turn starts there", { timeout: 8000 }, async (t) => {
	const s = setup(t, () => ANSWER("ok"));
	signIn(s.agentDir);
	assert.equal(await pickChatLogin(B, { id: "pi-session-1", branch: [] }, { bridge: s.bridge, logins: s.logins }), "switched");
	assert.deepEqual(s.entries.map((e) => [e.login, e.from, e.reason]), [[B, A, "manual"]], "from the login it would have started on");
	assert.deepEqual(readLoginPicks(s.agentDir, B).map((p) => p.session), ["pi-session-1"], "the pick is marked before any child");
	await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal(s.loginOf(s.children[0]!), B);
	assert.equal(s.entries.length, 1);
	assert.equal(await pickChatLogin(A, { id: "pi-session-1", branch: branchOf(s.entries) }, { bridge: s.bridge, logins: s.logins }), "switched");
	assert.deepEqual([readLoginPicks(s.agentDir, A).length, readLoginPicks(s.agentDir, B).length], [1, 0], "a second pick moves the mark");
	assert.equal(await pickChatLogin(B, { id: "pi-session-1", branch: branchOf(s.entries) }, { bridge: s.bridge, logins: s.logins }), "switched");
	assert.deepEqual([readLoginPicks(s.agentDir, A).length, readLoginPicks(s.agentDir, B).length], [0, 1]);
});

test("the pool: a fresh chat's pick that borrows the login by name records the pick and marks it (from: where it would have started)", { timeout: 8000 }, async (t) => {
	const s = setup(t, () => ANSWER("ok"), {}, true);
	signIn(s.agentDir);
	// A is on another device, B is free at the keeper: the chat would start on default.
	updateAccounts(s.agentDir, (a) => { a.logins.find((l) => l.id === A)!.device = "vps"; a.logins.find((l) => l.id === B)!.device = null; });
	s.logins.take = async (id: string) => { updateAccounts(s.agentDir, (a) => { a.logins.find((l) => l.id === id)!.device = "local"; }); };
	assert.equal(await pickChatLogin(B, { id: "pi-session-1", branch: [] }, { bridge: s.bridge, logins: s.logins }), "switched");
	assert.deepEqual(s.entries.map((e) => [e.login, e.from, e.reason]), [[B, "default", "manual"]]);
	assert.deepEqual(readLoginPicks(s.agentDir, B).map((p) => p.session), ["pi-session-1"]);
	await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal(s.loginOf(s.children[0]!), B);
	assert.equal(readLoginPicks(s.agentDir, B).length, 1, "the first turn keeps the mark");
});

test("a pick of the chat's own login changes nothing; an unusable one, or one mid-turn, is refused", { timeout: 8000 }, async (t) => {
	let hold = true;
	const s = setup(t, () => (hold ? [] : ANSWER("ok")));
	signIn(s.agentDir);
	const pick = (id: string) => pickChatLogin(id, { id: "pi-session-1", branch: branchOf(s.entries) }, { bridge: s.bridge, logins: s.logins });
	// Mid-turn: the child has the message and has not answered yet.
	const ctl = new AbortController();
	const running = collect(s.bridge.runTurn(request([user("hi")]), ctl.signal));
	for (let i = 0; i < 200 && !s.children[0]?.users.length; i++) await new Promise((r) => setTimeout(r, 5));
	await assert.rejects(pick(B), /still answering/);
	ctl.abort();
	await running;
	hold = false;
	assert.equal(await pick(A), "same");
	assert.ok(!s.entries.some((e) => e.reason === "manual"), "no entry for either");
	assert.equal(readLoginPicks(s.agentDir, A).length, 1, "picking the login it is on records no note, but its pick stands");
	s.logins.recordFailure({ id: B, label: "b@example.com", env: {}, accountUuid: "acct-b" }, { kind: "limit", resetsAt: Date.now() + 3_600_000 });
	await assert.rejects(pick(B), /limited until/);
	await assert.rejects(pick("l-0000dead"), /no such Claude login/);
});

test("a chat's saved Claude session never moves to another login: picked up on B it folds, says login-moved, and the turn completes", { timeout: 8000 }, async (t) => {
	const s = setup(t, (login) => ANSWER(`ok from ${login}`));
	signIn(s.agentDir);
	// This process's ledger, in the test's agent dir.
	const before = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = s.agentDir;
	t.after(() => { if (before === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = before; });
	await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal(s.loginOf(s.children[0]!), A);
	assert.equal(await pickChatLogin(B, { id: "pi-session-1", branch: branchOf(s.entries) }, { bridge: s.bridge, logins: s.logins }), "switched");
	for (let i = 0; i < 200 && !s.children[0]!.exited; i++) await new Promise((r) => setTimeout(r, 5));
	// The history continues the record exactly; only the login differs.
	const second = await collect(s.bridge.runTurn(request([user("hi"), said("ok from l-0000000a"), user("again")])));
	assert.equal((second.at(-1) as any).outcome, "success");
	assert.equal(s.loginOf(s.children[1]!), B);
	assert.match(JSON.stringify(s.children[1]!.users[0]!.message.content), /conversation-history/, "folded, not resumed");
	const day = path.join(s.agentDir, "usage", "v1");
	const launches = fs.readdirSync(day).flatMap((d) => fs.readdirSync(path.join(day, d)).flatMap((f) => fs.readFileSync(path.join(day, d, f), "utf8").split("\n")))
		.map((line) => (line ? parseUsageLine(line) : null)).filter((r) => r?.launch).sort((a, b) => a!.ts - b!.ts).map((r) => r!.launch);
	assert.deepEqual(launches, [{ how: "fresh", why: "new" }, { how: "folded", why: "login-picked", fallback: "login-moved" }]);
});

// A project's own login (§app.claude-logins/project-login): what the host handed the process over.
const ACME: ClaudeLoginContext = { prefer: { login: B, source: "project", name: "Acme" } };

test("project login: a new chat in the project starts on its login, recorded with no note", { timeout: 8000 }, async (t) => {
	const s = setup(t, () => ANSWER("ok"), {}, false, () => ACME);
	await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal(s.loginOf(s.children[0]!), B, "B, not the order's first A");
	assert.deepEqual(s.entries.map((e) => [e.login, e.from]), [[B, undefined]]);
});

test("project login: limited and nothing recorded, the first start moves on and the note names the project's login and why", { timeout: 8000 }, async (t) => {
	const s = setup(t, () => ANSWER("ok"), {}, false, () => ACME);
	s.logins.recordFailure({ id: B, label: "b@example.com", env: {}, accountUuid: "acct-b" }, { kind: "limit", resetsAt: Date.now() + 3_600_000 });
	await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal(s.loginOf(s.children[0]!), A, "the next login with room");
	assert.equal(s.entries.length, 1);
	assert.equal(s.entries[0]!.login, A);
	assert.equal(s.entries[0]!.from, B, "a note row: it names the login it skipped");
	assert.equal(s.entries[0]!.reason, "moved");
	assert.match(s.entries[0]!.note!, /^Claude: using a@example\.com \(project Acme's login b@example\.com is limited until /);
	// The next turn stays on A (it is the chat's own now): no second note.
	await collect(s.bridge.runTurn(request([user("hi"), said("ok"), user("again")])));
	assert.equal(s.entries.length, 1, "never repeated");
});

test("project login: an open chat keeps its recorded login; a failure on the project's login names it", { timeout: 8000 }, async (t) => {
	const r = setup(t, () => ANSWER("ok"), {}, false, () => ACME);
	r.bridge.setSessionLogin("pi-session-1", A, (entry, note) => r.entries.push(seen(entry, note)));
	await collect(r.bridge.runTurn(request([user("hi")])));
	assert.equal(r.loginOf(r.children[0]!), A, "a setting change moves no open chat");
	assert.deepEqual(r.entries, []);

	const resetsAt = Math.floor(Date.now() / 1000) + 3600;
	const s = setup(t, (login) => login === B ? LIMIT(resetsAt) : ANSWER("hello from A"), {}, false, () => ACME);
	const frames = await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal((frames.at(-1) as any).outcome, "success");
	assert.deepEqual(s.entries.map((e) => [e.login, e.from]), [[B, undefined], [A, B]]);
	assert.match(s.entries[1]!.note!, /^Claude: switched b@example\.com → a@example\.com \(5h limit, resets /);
});

test("project login: no context (a terminal session) keeps this device's order", { timeout: 8000 }, async (t) => {
	const s = setup(t, () => ANSWER("ok"), {}, false, () => undefined);
	await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal(s.loginOf(s.children[0]!), A);
});


// ---- logins reserved for groups of computers (§app.claude-logins/reserved, /reserved-chats) -------------------

const X: ClaudeLoginContext = { starter: "peer:lan:x" };
const Y: ClaudeLoginContext = { starter: "peer:lan:y" };
const GROUPS = [{ id: "gx", label: "Computer X", callers: ["peer:lan:x"] }, { id: "gy", label: "Computer Y", callers: ["peer:lan:y"] }];
/** Reservations on, the two groups listed, `reserved` (login id → group) reserved. */
const reserve = (agentDir: string, reserved: Record<string, string>, texts: LoginReservations["texts"] = {}) =>
	updateReservations(agentDir, (r) => { r.on = true; r.texts = texts; r.groups = GROUPS; r.reserved = { claude: reserved }; });

test("reserved logins: a chat started by X runs on X's login from its very first answer, though another comes first in the order", { timeout: 8000 }, async (t) => {
	const s = setup(t, (login) => ANSWER(`on ${login}`), {}, false, () => X);
	reserve(s.agentDir, { [B]: "gx" });
	const frames = await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal(s.children.length, 1);
	assert.equal(s.loginOf(s.children[0]!), B, "the first child runs on X's login");
	assert.ok(texts(frames).includes(`on ${B}`));
	assert.deepEqual(s.entries.map((e) => e.login), [B], "and records it");
});

test("reserved logins: a chat by Y, or by a linked computer in no group, never runs on X's login, another one or default, though all are ready", { timeout: 8000 }, async (t) => {
	for (const ctx of [Y, { starter: "peer:lan:z" }] as ClaudeLoginContext[]) {
		const s = setup(t, () => ANSWER("should not answer"), {}, false, () => ctx);
		reserve(s.agentDir, { [A]: "gx" });
		const frames = await collect(s.bridge.runTurn(request([user("hi")])));
		assert.equal(s.children.length, 0, "no child on any login");
		const result = frames.at(-1) as any;
		assert.deepEqual([result.type, result.outcome, result.message], ["result", "error", DEFAULT_TEXTS.noLogin]);
		assert.deepEqual(s.entries, []);
		assert.throws(() => s.logins.select(undefined, ctx), /no login reserved/, "select names no login for it: not X's, not default");
	}
});

test("reserved logins: the texts the record carries are what a refused chat says", { timeout: 8000 }, async (t) => {
	const s = setup(t, () => ANSWER("should not answer"), {}, false, () => Y);
	reserve(s.agentDir, { [A]: "gx" }, { noLogin: "No login for you here yet." });
	const frames = await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal((frames.at(-1) as any).message, "No login for you here yet.");
});

test("reserved logins: a chat no group lists (this Sova's page) walks the order without X's login, even when everything else fails", { timeout: 8000 }, async (t) => {
	const s = setup(t, () => AUTH, {}, false, () => ({ starter: "operator" }));
	reserve(s.agentDir, { [A]: "gx" });
	const frames = await collect(s.bridge.runTurn(request([user("hi")])));
	assert.equal((frames.at(-1) as any).outcome, "error");
	assert.deepEqual(s.children.map((c) => s.loginOf(c)), [B, "default"], "B, then default; X's A never");
	assert.equal(s.logins.select().id, B, "a background spawn (no context) never takes it either");
});

test("reserved logins: X's limit moves X to its group's next login; with none left the turn ends saying when it resets, on no other login", { timeout: 8000 }, async (t) => {
	const resetsAt = Math.floor(Date.now() / 1000) + 3600;
	const two = setup(t, (login) => login === A ? LIMIT(resetsAt) : ANSWER("from B"), {}, false, () => X);
	reserve(two.agentDir, { [A]: "gx", [B]: "gx" });
	const ok = await collect(two.bridge.runTurn(request([user("hi")])));
	assert.equal((ok.at(-1) as any).outcome, "success");
	assert.deepEqual(two.children.map((c) => two.loginOf(c)), [A, B]);

	const one = setup(t, (login) => login === A ? LIMIT(resetsAt) : ANSWER("other answer"), {}, false, () => X);
	reserve(one.agentDir, { [A]: "gx" });
	const frames = await collect(one.bridge.runTurn(request([user("hi")])));
	const result = frames.at(-1) as any;
	assert.equal(result.outcome, "error");
	assert.match(result.message, /^The logins reserved for this session are limited until \S+.*Send again after /);
	assert.deepEqual(one.children.map((c) => one.loginOf(c)), [A], "never B nor default");
	const again = await collect(one.bridge.runTurn(request([user("hi"), user("again")])));
	assert.match((again.at(-1) as any).message, /^The logins reserved for this session are limited until /);
	assert.equal(one.children.length, 1, "while it waits, no child starts at all");
});

test("reserved logins: the composer refuses another group's login, and moving a group's chat off its own", { timeout: 8000 }, async (t) => {
	const y = setup(t, () => ANSWER("ok"), {}, false, () => Y);
	signIn(y.agentDir);
	reserve(y.agentDir, { [A]: "gx", [B]: "gy" });
	await assert.rejects(pickChatLogin(A, { id: "pi-session-1", branch: [] }, { bridge: y.bridge, logins: y.logins, context: () => Y }), /That Claude login is reserved for Computer X\./);
	const x = setup(t, () => ANSWER("ok"), {}, false, () => X);
	signIn(x.agentDir);
	reserve(x.agentDir, { [A]: "gx" });
	await assert.rejects(pickChatLogin(B, { id: "pi-session-1", branch: [] }, { bridge: x.bridge, logins: x.logins, context: () => X }), /This session runs only on logins reserved for Computer X\./);
	await assert.rejects(pickChatLogin(A, { id: "pi-session-1", branch: [] }, { bridge: x.bridge, logins: x.logins }), /reserved for Computer X/, "a terminal's /claude-login (no context) can't take it either");
	assert.equal(await pickChatLogin(A, { id: "pi-session-1", branch: [] }, { bridge: x.bridge, logins: x.logins, context: () => X }), "same", "X may pick its own");
});

test("reserved logins: a chat whose own group is removed leaves that group's login at its next turn, though its Claude process still runs", { timeout: 8000 }, async (t) => {
	// This Sova's page, listed in a group: with the group gone it is a chat like any other, and the login nobody's.
	const s = setup(t, (login) => ANSWER(`on ${login}`), {}, false, () => ({ starter: "operator" }));
	updateReservations(s.agentDir, (r) => { r.on = true; r.groups = [{ id: "ops", label: "Operators", callers: ["operator"] }]; r.reserved = { claude: { [A]: "ops" } }; });
	await collect(s.bridge.runTurn(request([user("hi")])));
	assert.deepEqual(s.children.map((c) => s.loginOf(c)), [A]);
	updateReservations(s.agentDir, (r) => { r.groups = []; });
	const next = await collect(s.bridge.runTurn(request([user("hi"), said(`on ${A}`), user("again")])));
	assert.ok(texts(next).includes(`on ${B}`));
	assert.deepEqual(s.children.map((c) => s.loginOf(c)), [A, B], "a new process, on the next login no one reserved");
	await collect(s.bridge.runTurn(request([user("hi"), said(`on ${A}`), user("again"), said(`on ${B}`), user("more")])));
	assert.equal(s.children.length, 2, "and it stays there");
});

test("reserved logins: a copy made by someone on another login doesn't resume the original's Claude session: the whole history goes to their own", { timeout: 8000 }, async (t) => {
	let who: ClaudeLoginContext = X;
	const s = setup(t, (login) => ANSWER(`on ${login}`), {}, false, () => who);
	reserve(s.agentDir, { [A]: "gx", [B]: "gy" });
	await collect(s.bridge.runTurn(request([user("the question")])));
	const point = s.bridge.forkPoint("pi-session-1")!;
	assert.equal(point.login, A);
	const copy = [user("the question"), said(`on ${A}`), user("go on")];
	for (const [id, ctx, login, whole] of [["pi-copy-y", Y, B, true], ["pi-copy-x", X, A, false]] as const) {
		who = ctx;
		s.bridge.setSessionCwd(id, s.root);
		// The copy's file carries the original's newest login record.
		s.bridge.setSessionLogin(id, A, () => {});
		s.bridge.seedFork(id, point, "pi-session-1");
		const frames = await collect(s.bridge.runTurn({ ...request(copy), sessionId: id }));
		assert.equal((frames.at(-1) as any).outcome, "success");
		const child = s.children.at(-1)!;
		assert.equal(s.loginOf(child), login);
		const sent = JSON.stringify(child.users[0]!.message.content);
		assert.deepEqual([sent.includes("the question"), sent.includes("go on"), child.argv.includes("--resume")], [whole, true, !whole]);
	}
	assert.equal(s.children.length, 3);
});

test("reserved logins, can't be read: with no good copy every chat's turn is refused whoever started it; with the server's copy X still runs", { timeout: 8000 }, async (t) => {
	for (const ctx of [X, { starter: "operator" }, { starter: "ext:builder" }, undefined] as Array<ClaudeLoginContext | undefined>) {
		const s = setup(t, () => ANSWER("should not answer"), {}, false, () => ctx);
		fs.writeFileSync(reservationsPath(s.agentDir), "{ broken");
		const frames = await collect(s.bridge.runTurn(request([user("hi")])));
		assert.equal(s.children.length, 0, `${JSON.stringify(ctx)}: no child`);
		assert.equal((frames.at(-1) as any).message, UNREADABLE_TEXT);
		assert.equal(s.logins.select().id, "default", "background work: only this host's own login");
	}
	const seed: LoginReservations = { version: 1, on: true, texts: {}, groups: GROUPS, reserved: { claude: { [B]: "gx" } } };
	const s = setup(t, (login) => ANSWER(`on ${login}`), {}, false, () => ({ ...X, reservations: seed }));
	fs.writeFileSync(reservationsPath(s.agentDir), "{ broken");
	await collect(s.bridge.runTurn(request([user("hi")])));
	assert.deepEqual(s.children.map((c) => s.loginOf(c)), [B], "the last good copy the chat was started with decides");
});

test("reserved logins, a helper on its worktree's own settings: refused when its chat runs only on reserved logins, before any login there is read; any other helper uses that tree's logins, whatever the server reserved", { timeout: 8000 }, async (t) => {
	const server = fs.mkdtempSync(path.join(os.tmpdir(), "claude-login-server-"));
	t.after(() => fs.rmSync(server, { recursive: true, force: true }));
	const helper = (ctx: ClaudeLoginContext) => setup(t, (login) => ANSWER(`on ${login}`), {}, false, () => ({ ...ctx, serverDir: server }));
	const turn = async (s: ReturnType<typeof helper>) => (await collect(s.bridge.runTurn(request([user("hi")])))).at(-1) as any;
	reserve(server, { [A]: "gx" }); // the tree has a login of the same id
	const Z = { starter: "peer:lan:z" };
	for (const [ctx, message] of [
		[X, "This helper runs on its worktree's own settings, which have no login reserved for Computer X. Start it without useWorktreeConfig."],
		[Z, `${DEFAULT_TEXTS.noLogin} Start it without useWorktreeConfig.`],
	] as const) {
		const s = helper(ctx);
		fs.writeFileSync(path.join(s.agentDir, "claude-accounts.json"), "{ not read");
		const end = await turn(s);
		assert.deepEqual([end.outcome, end.message, s.children.length, s.entries], ["error", message, 0, []]);
		for (const id of [A, B, "default"]) assert.deepEqual(s.logins.pickable(id, { ...ctx, serverDir: server }), { refused: message });
		await assert.rejects(s.logins.acquire(undefined, { ...ctx, serverDir: server }), { message });
	}
	const free = async (ctx: ClaudeLoginContext, why: string) => {
		const s = helper(ctx);
		assert.equal((await turn(s)).outcome, "success", why);
		assert.equal(s.loginOf(s.children[0]!), A, why);
	};
	await free({ starter: "operator" }, "this Sova's page, in no group");
	updateReservations(server, (r) => { r.unlistedPeers = "unreserved"; });
	await free(Z, "a computer in no group, let use the rest");
	updateReservations(server, (r) => { r.on = false; });
	await free(X, "switched off");
	// The server's record can't be read: its copy from the start decides, else no helper runs.
	const copy: LoginReservations = { version: 1, on: true, texts: {}, groups: GROUPS, reserved: { claude: { [A]: "gx" } } };
	fs.writeFileSync(reservationsPath(server), "{ broken");
	forgetReservationsForTest();
	assert.match((await turn(helper({ ...X, reservations: copy }))).message, /reserved for Computer X/);
	await free({ starter: "operator", reservations: copy }, "the page's, by that copy");
	for (const ctx of [{ starter: "operator" }, {}]) assert.equal((await turn(helper(ctx))).message, UNREADABLE_TEXT, "as every chat of that server's");
});

test("reserved logins: with no record, every walk, selection, failover and pick is exactly today's; switched off, the same without the reserved ones", { timeout: 8000 }, async (t) => {
	const s = setup(t, () => ANSWER("ok"));
	signIn(s.agentDir);
	// Today's answers, written out: A, B, default in this device's order; a project's login first; saved ones last.
	const cases: Array<[ClaudeLoginContext | undefined, string[], string]> = [
		[undefined, [A, B, "default"], A],
		[{ prefer: { login: B, source: "project", name: "P" } }, [B, A, "default"], B],
		[{ saved: [A] }, [B, A, "default"], B],
		[{ prefer: { login: "default", source: "org", name: "O" }, saved: [B] }, ["default", A, B], "default"],
	];
	for (const [ctx, walk, first] of cases) {
		assert.deepEqual(s.logins.walk(undefined, ctx), walk, `walk ${JSON.stringify(ctx)}`);
		assert.equal(s.logins.selectId(undefined, undefined, ctx), first);
		assert.equal(s.logins.selectId(B, undefined, ctx), B, "a usable current login is kept");
		assert.equal((await s.logins.acquire(undefined, ctx)).id, first);
	}
	for (const id of [A, B, "default"]) assert.ok("choice" in s.logins.pickable(id), `${id} pickable`);
	updateReservations(s.agentDir, (r) => { r.on = false; r.groups = GROUPS; r.reserved = { claude: { [A]: "gx" } }; });
	for (const ctx of [...cases.map(([c]) => c), X, { starter: "peer:lan:z" }, { prefer: { login: A, source: "project", name: "P" } }] as Array<ClaudeLoginContext | undefined>) {
		const today = (cases.find(([c]) => c === ctx)?.[1] ?? [B, "default"]).filter((id) => id !== A);
		assert.deepEqual(s.logins.walk(undefined, ctx), today, `off: walk ${JSON.stringify(ctx)}`);
		assert.equal((await s.logins.acquire(A, ctx)).id, today[0], "off: a chat that ran on it leaves it");
		assert.equal(s.logins.reservationRefusal(ctx), undefined, "off: nobody is refused");
		assert.deepEqual(s.logins.pickable(A, ctx), { refused: "That Claude login is reserved for Computer X." });
		assert.equal(s.logins.failover({ id: B, label: "b", env: {}, accountUuid: "acct-b" }, { kind: "auth" }, ctx)?.id, "default", "off: no failover to it either");
		fs.rmSync(path.join(s.agentDir, "claude-accounts-state.json"), { force: true });
	}
});
