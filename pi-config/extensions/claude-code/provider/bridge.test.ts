/**
 * The bridge against a fake CLI child: no live Claude, no network.
 *
 * The fake speaks the frames the team's protocol spike recorded from CLI
 * 2.1.278 — the `initialize` control handshake, the CLI-driven MCP handshake
 * over `mcp_message`, `tools/call` with a BARE tool name, and stream-json
 * output — so the tests exercise the real wire shapes rather than a paraphrase.
 */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { type Api, type AssistantMessageEvent, type Model, normalizeContext, type Message, type Tool, type TranscriptContext } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import {
	claudeSessionId, FOLD_CHARS_PER_TOKEN, FOLD_LINE_HEADROOM, foldBudgetChars, foldHistory, foldSizeEstimate, getSessionBridge, isPrefix, LIMITS, MAX_FOLD_CHARS, memorySystemPrompt, memoryViewFrame, MIN_FOLD_CHARS, SYSTEM_PROMPT_BOUNDARY, withoutMemoryPrefix,
	resetSessionBridge, SessionBridge, transcriptFingerprint, uuidv5, windowOverflow, type ClaudeLoginSource, type SessionBridgeTimings,
} from "./session-bridge.ts";
import { streamClaudeCode } from "./stream.ts";
import { providerModels } from "./index.ts";
import type { ClaudeFrame, ClaudeTurnRequest } from "./types.ts";
import type { ClaudeForkPoint } from "./fork-point.ts";
import { memoryViewContent } from "./memory-view.ts";
import { snapshot as llmSnapshot } from "../../llm-inflight/tracker.ts";
import { parseUsageLine, type UsageRecord } from "../../llm-inflight/usage-record.ts";

// ---------------------------------------------------------------------------
// Fake CLI child
// ---------------------------------------------------------------------------

class FakeClaude extends EventEmitter {
	readonly stdout = new PassThrough();
	readonly stderr = new PassThrough();
	readonly stdin: Writable;
	readonly argv: string[];
	readonly env: Record<string, string>;
	readonly cwd: string;
	/** Every frame the bridge wrote to stdin, decoded. */
	readonly sent: Record<string, any>[] = [];
	pid: number;
	killed = false;
	exited = false;
	private buffer = "";
	/** Answer `initialize` automatically, as the CLI does. */
	autoInitialize = true;
	/** Keep running this long after EOF or a signal, like a CLI mid-request. */
	lingerMs = 0;

	constructor(_command: string, argv: string[], options: any, pid = 4242) {
		super();
		this.pid = pid;
		this.argv = argv;
		this.env = options?.env ?? {};
		this.cwd = options?.cwd ?? "";
		this.stdin = new Writable({
			write: (chunk, _enc, cb) => { this.ingest(String(chunk)); cb(); },
		});
		// The real CLI exits on stdin EOF. Without this the fake would never
		// close, and the bridge is right to keep waiting rather than assume death.
		this.stdin.on("finish", () => { if (!this.exited) this.die(); });
	}

	private ingest(text: string): void {
		this.buffer += text;
		for (;;) {
			const nl = this.buffer.indexOf("\n");
			if (nl < 0) return;
			const line = this.buffer.slice(0, nl);
			this.buffer = this.buffer.slice(nl + 1);
			if (!line.trim()) continue;
			const frame = JSON.parse(line);
			this.sent.push(frame);
			if (this.autoInitialize && frame.type === "control_request" && frame.request?.subtype === "initialize") {
				this.emitFrame({ type: "control_response", response: { subtype: "success", request_id: frame.request_id } });
			}
			if (frame.type === "control_request" && frame.request?.subtype === "interrupt") {
				this.emitFrame({ type: "control_response", response: { subtype: "success", request_id: frame.request_id } });
			}
			this.emit("frame", frame);
		}
	}

	emitFrame(frame: unknown): void { this.stdout.write(`${JSON.stringify(frame)}\n`); }
	emitRaw(line: string): void { this.stdout.write(`${line}\n`); }

	/** The CLI's MCP handshake, in the order it was observed to arrive. */
	async handshake(): Promise<Record<string, any>[]> {
		const init = await this.mcp({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "claude-code", version: "2.1.278" } } });
		const ready = await this.mcp({ jsonrpc: "2.0", method: "notifications/initialized" });
		const list = await this.mcp({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
		return [init, ready, list];
	}

	/** Send one mcp_message and wait for the correlated control_response. */
	mcp(message: unknown, requestId = `req-${Math.random().toString(36).slice(2)}`): Promise<Record<string, any>> {
		const answered = this.waitFor((f) => f.type === "control_response" && f.response?.request_id === requestId);
		this.emitFrame({ type: "control_request", request_id: requestId, request: { subtype: "mcp_message", server_name: "sova", message } });
		return answered;
	}

	/** Send a tools/call without waiting: it is held until pi answers. */
	toolCall(name: string, args: unknown, requestId: string, rpcId = 99): void {
		this.emitFrame({
			type: "control_request", request_id: requestId,
			request: { subtype: "mcp_message", server_name: "sova", message: { jsonrpc: "2.0", id: rpcId, method: "tools/call", params: { name, arguments: args } } },
		});
	}

	waitFor(predicate: (frame: Record<string, any>) => boolean, ms = 2000): Promise<Record<string, any>> {
		const existing = this.sent.find(predicate);
		if (existing) return Promise.resolve(existing);
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => { this.off("frame", onFrame); reject(new Error("timed out waiting for a frame")); }, ms);
			const onFrame = (frame: Record<string, any>) => {
				if (!predicate(frame)) return;
				clearTimeout(timer); this.off("frame", onFrame); resolve(frame);
			};
			this.on("frame", onFrame);
		});
	}

	kill(): boolean { this.killed = true; this.die(); return true; }
	private die(): void {
		if (this.lingerMs) setTimeout(() => this.exit(0), this.lingerMs);
		else this.exit(0);
	}
	exit(code = 0): void {
		if (this.exited) return;
		this.exited = true;
		this.emit("exit", code, null);
		this.emit("close", code, null);
	}
}

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

const tools: Tool[] = [
	{ name: "read", description: "Read a file", parameters: Type.Object({ path: Type.String() }) },
	{ name: "bash", description: "Run a command", parameters: Type.Object({ command: Type.String() }) },
];

/**
 * `refuseSessionId` makes the first N children behave like a CLI handed a
 * `--session-id` that already exists: one line on stderr, exit 1, and no answer
 * to `initialize`.
 */
/** An empty CLI projects dir, so no test reads the real ~/.claude. */
const EMPTY_PROJECTS = mkdtempSync(join(tmpdir(), "pi-bridge-projects-"));
// /tmp is inode-limited on the dev machine: leave nothing behind.
after(() => rmSync(EMPTY_PROJECTS, { recursive: true, force: true }));

/** `projectsRoot: null`: none given, the bridge finds the CLI's records itself. */
function harness({ refuseSessionId = 0, manualInitialize = false, projectsRoot = EMPTY_PROJECTS, limits, forkFrom, refuseResume = false, resumeDir = false, logins, timings }: { refuseSessionId?: number; manualInitialize?: boolean; projectsRoot?: string | null; limits?: Partial<typeof LIMITS>; forkFrom?: ClaudeForkPoint; refuseResume?: boolean; resumeDir?: string | false; logins?: ClaudeLoginSource; timings?: Partial<SessionBridgeTimings> } = {}) {
	const children: FakeClaude[] = [];
	const debug: Record<string, unknown>[] = [];
	const bridge = new SessionBridge({
		...(forkFrom ? { forkFrom } : {}),
		...(logins ? { logins } : {}),
		// Each test's own: a record another test saved for the same pi session id never reaches it.
		resumeDir,
		onDebug: (entry) => debug.push(entry),
		cwd: "/tmp/pi-bridge-test",
		// The fake below stands in for it: no lookup of the real program.
		executable: "claude",
		...(projectsRoot === null ? {} : { projectsRoot }),
		spawnImpl: ((command: string, argv: string[], options: any) => {
			const child = new FakeClaude(command, argv, options, 5000 + children.length);
			children.push(child);
			if (manualInitialize) child.autoInitialize = false;
			if (refuseResume && argv.includes("--resume")) {
				child.autoInitialize = false;
				setTimeout(() => {
					child.stderr.write("No conversation found with session ID\n");
					child.exit(1);
				}, 0);
			}
			if (children.length <= refuseSessionId) {
				const id = argv[argv.indexOf("--session-id") + 1];
				child.autoInitialize = false;
				setTimeout(() => {
					child.stderr.write(`Error: Session ID ${id} is already in use.\n`);
					child.exit(1);
				}, 0);
			}
			return child as any;
		}) as any,
		signalGroupImpl: (pid) => {
			children.find((c) => c.pid === pid)?.kill();
		},
		timings: { requestTimeoutMs: 500, eofGraceMs: 20, termGraceMs: 20, pipeDrainMs: 5, toolDispatchTimeoutMs: 300, abortGraceMs: 200, heldCallTimeoutMs: 10_000, ...timings },
		limits,
	});
	return { bridge, children, debug };
}

function request(messages: Message[], overrides: Partial<ClaudeTurnRequest> = {}): ClaudeTurnRequest {
	return { model: "sonnet", sessionId: "pi-session-1", tools, messages, ...overrides };
}

const user = (text: string): Message => ({ role: "user", content: text, timestamp: 1 });

function assistantWithCall(id: string, name: string, args: Record<string, unknown>): Message {
	return {
		role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }],
		api: "anthropic-messages", provider: "anthropic", model: "sonnet",
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
		stopReason: "toolUse", timestamp: 2,
	} as Message;
}

function toolResult(id: string, name: string, text: string, isError = false): Message {
	return { role: "toolResult", toolCallId: id, toolName: name, content: [{ type: "text", text }], isError, timestamp: 3 } as Message;
}

/** Wait until the harness has spawned child number `n` (1-based). */
async function child(children: FakeClaude[], n: number, ms = 2000): Promise<FakeClaude> {
	const deadline = Date.now() + ms;
	while (children.length < n) {
		if (Date.now() > deadline) throw new Error(`child ${n} was never spawned`);
		await new Promise((r) => setTimeout(r, 2));
	}
	return children[n - 1]!;
}

async function collect(frames: AsyncIterable<ClaudeFrame>): Promise<ClaudeFrame[]> {
	const out: ClaudeFrame[] = [];
	for await (const frame of frames) out.push(frame);
	return out;
}

/** The stream-json frames of one assistant message that calls one tool. */
function toolUseFrames(id: string, name: string, args: Record<string, unknown>): unknown[] {
	return [
		{ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 10, output_tokens: 0 } } } },
		{ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "tool_use", id, name: `mcp__sova__${name}`, input: {} } } },
		{ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(args) } } },
		{ type: "stream_event", event: { type: "content_block_stop", index: 0 } },
		{ type: "stream_event", event: { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { input_tokens: 10, output_tokens: 5 } } },
		{ type: "stream_event", event: { type: "message_stop" } },
	];
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

test("uuidv5 matches the RFC 4122 vector and is stable per pi session", () => {
	assert.equal(uuidv5("6ba7b810-9dad-11d1-80b4-00c04fd430c8", "python.org"), "886313e1-3b8a-5372-9b90-0c9aee199e5d");
	const id = claudeSessionId("pi-session-1");
	assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
	assert.equal(id, claudeSessionId("pi-session-1"));
	assert.notEqual(id, claudeSessionId("pi-session-2"));
	// Launch 0 is the bare name, so an existing session's first child keeps its
	// id; every later launch needs one of its own, since --session-id creates a
	// record and the CLI refuses an id it already wrote.
	assert.equal(id, claudeSessionId("pi-session-1", 0));
	const later = [1, 2, 3].map((n) => claudeSessionId("pi-session-1", n));
	assert.equal(new Set([id, ...later]).size, 4);
	assert.equal(later[0], claudeSessionId("pi-session-1", 1));
});

test("the fingerprint is cumulative, so appends are prefixes and edits are not", () => {
	const base = [user("one"), user("two")];
	const appended = [...base, user("three")];
	const edited = [user("one"), user("CHANGED"), user("three")];
	assert.ok(isPrefix(transcriptFingerprint(base), transcriptFingerprint(appended)));
	assert.ok(!isPrefix(transcriptFingerprint(base), transcriptFingerprint(edited)));
	// A truncation (rewind) is not a prefix relationship either.
	assert.ok(!isPrefix(transcriptFingerprint(appended), transcriptFingerprint(base)));
});

const FOLD_LIMITS = { maxLineBytes: 1, maxIdleSessions: 1, maxFoldedResultChars: 100, maxFoldedReportChars: 1_000, maxFoldedChars: 10_000 };
const JOINED_HEADER = "This conversation started before you joined it, possibly with a different model. What follows is a condensed transcript, not a verbatim record: reasoning is omitted and tool output may be truncated. Treat it as context you are being told about, not as your own memory.";
const RESTARTED_HEADER = "Your session was restarted, so this is a condensed, lossy replay of the conversation so far: reasoning is omitted and tool output may be truncated. Treat it as context you are being told about, not as your own verbatim memory.";
const FOLD_CLOSING = "Continue from here by answering the latest user message above.";

test("first fold of a lone user message is that message, unwrapped", () => {
	const system = { role: "system", content: "sys", timestamp: 0 } as unknown as Message;
	const folded = foldHistory([system, user("fix the bug")], FOLD_LIMITS, "first");
	assert.equal(folded.text, "fix the bug");
	assert.deepEqual(folded.images, []);
	assert.ok(!folded.text.includes("conversation-history"));
});

test("first fold of a lone user message keeps its image placeholder and images", () => {
	const lone: Message = { role: "user", content: [{ type: "text", text: "look" }, { type: "image", data: "AAAA", mimeType: "image/png" }], timestamp: 1 };
	const folded = foldHistory([lone], FOLD_LIMITS, "first");
	assert.equal(folded.text, "look\n[1 image(s) attached to this message, included below]");
	assert.equal(folded.images.length, 1);
	assert.equal(folded.images[0]!.data, "AAAA");
});

test("first fold of a multi-message history is framed as joined", () => {
	const folded = foldHistory([user("one"), user("two")], FOLD_LIMITS, "first");
	assert.equal(folded.text, `<conversation-history>\n${JOINED_HEADER}\n\n## User\none\n\n## User\ntwo\n</conversation-history>\n\n${FOLD_CLOSING}`);
	assert.deepEqual(folded.text, foldHistory([user("one"), user("two")], FOLD_LIMITS, "joined").text);
});

test("first fold of a lone tool result falls back to joined", () => {
	const folded = foldHistory([toolResult("toolu_1", "read", "body")], FOLD_LIMITS, "first");
	assert.ok(folded.text.startsWith(`<conversation-history>\n${JOINED_HEADER}\n\n## Tool \`mcp__sova__read\``), folded.text);
	assert.ok(folded.text.endsWith(`</conversation-history>\n\n${FOLD_CLOSING}`));
});

test("restarted fold uses the restart header, even for a lone user message", () => {
	const folded = foldHistory([user("hi")], FOLD_LIMITS, "restarted");
	assert.equal(folded.text, `<conversation-history>\n${RESTARTED_HEADER}\n\n## User\nhi\n</conversation-history>\n\n${FOLD_CLOSING}`);
	assert.ok(!folded.text.includes("pi-conversation-history"));
});

test("the bridge sends a new session's first prompt unwrapped, and a later restart wrapped", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	await collectAfter(bridge.runTurn(request([user("hello")])), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		const sent = await cli.waitFor((f) => f.type === "user");
		assert.deepEqual(sent.message.content, [{ type: "text", text: "hello" }]);
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	await collectAfter(bridge.runTurn(request([user("different")])), async () => {
		const cli = await child(children, 2);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		const sent = await cli.waitFor((f) => f.type === "user");
		assert.equal(sent.message.content[0].text, `<conversation-history>\n${RESTARTED_HEADER}\n\n## User\ndifferent\n</conversation-history>\n\n${FOLD_CLOSING}`);
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	await bridge.disposeAll();
});

test("PI_CLAUDE_CODE_DEBUG's log is the active agent dir's, never ~/.pi/agent's", { timeout: 8000 }, async () => {
	const agentDir = mkdtempSync(join(tmpdir(), "bridge-debug-agent-"));
	const homeLog = join(homedir(), ".pi", "agent", "claude-code-debug.log");
	const saved = { dir: process.env.PI_CODING_AGENT_DIR, debug: process.env.PI_CLAUDE_CODE_DEBUG };
	process.env.PI_CODING_AGENT_DIR = agentDir;
	process.env.PI_CLAUDE_CODE_DEBUG = "1";
	try {
		const { bridge, children } = harness();
		await collectAfter(bridge.runTurn(request([user("hello")])), async () => {
			const cli = await child(children, 1);
			await cli.waitFor((f) => f.request?.subtype === "initialize");
			await cli.handshake();
			await cli.waitFor((f) => f.type === "user");
			cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
		});
		await bridge.disposeAll();
		assert.match(readFileSync(join(agentDir, "claude-code-debug.log"), "utf8"), /"event":"launch"/);
		assert.equal(existsSync(homeLog), false, "nothing written under ~/.pi/agent");
	} finally {
		for (const [name, value] of [["PI_CODING_AGENT_DIR", saved.dir], ["PI_CLAUDE_CODE_DEBUG", saved.debug]] as const) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
		rmSync(agentDir, { recursive: true, force: true });
	}
});

test("the bridge frames a new session's multi-message history as joined", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	await collectAfter(bridge.runTurn(request([user("one"), user("two")])), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		const sent = await cli.waitFor((f) => f.type === "user");
		assert.ok(sent.message.content[0].text.startsWith(`<conversation-history>\n${JOINED_HEADER}\n\n`));
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	await bridge.disposeAll();
});

test("a chat's hidden note before its first message (the Setup chat's instructions) reaches a new CLI child in its first message, ahead of the user's words", { timeout: 8000 }, async () => {
	// pi hands the provider a custom note as a user message (convertToLlm); Sova's Setup chat starts with one, then
	// the user's first message (§app.project-setup/context).
	const note = "Playbook: Project setup — /opt/sova/system-playbooks/project-setup\nRead /opt/sova/system-playbooks/project-setup/PLAYBOOK.md now and follow it.\n---\n\n## This project\n- Name: Shop";
	const first = "Review how landing has gone over the last 30 days.";
	const { bridge, children } = harness();
	await collectAfter(bridge.runTurn(request([user(note), user(first)])), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		const sent = await cli.waitFor((f) => f.type === "user");
		const text: string = sent.message.content[0].text;
		assert.ok(text.includes("## This project\n- Name: Shop"), "the note, whole");
		assert.ok(text.includes(first), "the user's words");
		assert.ok(text.indexOf("PLAYBOOK.md now and follow it") < text.indexOf(first), "the note first");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	await bridge.disposeAll();
});

test("folded history is labelled lossy and carries images out of band", () => {
	const messages: Message[] = [
		user("hello"),
		{ role: "user", content: [{ type: "text", text: "look" }, { type: "image", data: "AAAA", mimeType: "image/png" }], timestamp: 1 },
		assistantWithCall("toolu_1", "read", { path: "a.txt" }),
		toolResult("toolu_1", "read", "file body"),
	];
	const folded = foldHistory(messages, { maxLineBytes: 1, maxIdleSessions: 1, maxFoldedResultChars: 100, maxFoldedReportChars: 1_000, maxFoldedChars: 10_000 });
	assert.ok(folded.text.startsWith(`<conversation-history>\n${RESTARTED_HEADER}\n\n## User\nhello`), folded.text);
	assert.match(folded.text, /## User\nhello/);
	assert.match(folded.text, /tool call `mcp__sova__read`/);
	assert.match(folded.text, /file body/);
	assert.equal(folded.images.length, 1);
	assert.equal(folded.images[0]!.data, "AAAA");
});

test("a folded agent_transcript result under the report cap survives whole, prefixed or not", () => {
	const report = `${"r".repeat(29_990)}\nEND-REPORT`;
	for (const name of ["agent_transcript", "mcp__sova__agent_transcript", "agent_wait"]) {
		const folded = foldHistory([user("go"), toolResult("toolu_1", name, report)], LIMITS);
		assert.ok(folded.text.includes(`returned\n${report}\n</conversation-history>`), name);
	}
});

/** A 20k-char report: over the result cap, under the report cap. */
const REPORT_20K = `${"r".repeat(19_990)}\nEND-REPORT`;

test("a folded agent_ops wait or transcript result (the Slim tools fold form) keeps the report cap, prefixed or not", () => {
	const report = REPORT_20K;
	assert.ok(report.length > LIMITS.maxFoldedResultChars && report.length < LIMITS.maxFoldedReportChars);
	for (const name of ["agent_ops", "mcp__sova__agent_ops"]) {
		for (const op of ["wait", "transcript"]) {
			const folded = foldHistory([user("go"), assistantWithCall("toolu_1", name, { op, ids: ["ag_1"] }), toolResult("toolu_1", name, report)], LIMITS);
			assert.ok(!folded.text.includes("[truncated"), `${name} ${op}`);
			assert.ok(folded.text.includes(`returned\n${report}\n</conversation-history>`), `${name} ${op}`);
		}
	}
});

test("any other agent_ops result is clipped at the result cap, as is one whose call is not in the history", () => {
	const report = REPORT_20K;
	for (const name of ["agent_ops", "mcp__sova__agent_ops"]) {
		for (const op of ["list", "spawn", "guide", undefined]) {
			const folded = foldHistory([user("go"), assistantWithCall("toolu_1", name, op ? { op } : {}), toolResult("toolu_1", name, report)], LIMITS);
			assert.ok(folded.text.includes(`[truncated: ${report.length - LIMITS.maxFoldedResultChars} chars omitted]`), `${name} ${op}`);
		}
	}
	// A result whose call fell outside the history has no op to read: the result cap.
	const orphan = foldHistory([user("go"), toolResult("toolu_1", "agent_ops", report)], LIMITS);
	assert.ok(orphan.text.includes("[truncated: "));
});

test("a clipped tool result keeps its head and tail around an omission marker", () => {
	const body = `${"x".repeat(19_980)}\nSENTINEL-TAIL-LINE`;
	assert.equal(body.length, 19_999);
	const folded = foldHistory([user("go"), toolResult("toolu_1", "bash", body)], LIMITS);
	const clipped = folded.text.slice(folded.text.indexOf("returned\n") + 9, folded.text.indexOf("\n</conversation-history>"));
	const marker = `\n… [truncated: ${body.length - LIMITS.maxFoldedResultChars} chars omitted]\n`;
	assert.ok(clipped.endsWith("\nSENTINEL-TAIL-LINE"));
	assert.ok(clipped.includes(marker));
	assert.equal(clipped.length, LIMITS.maxFoldedResultChars + marker.length);
	assert.equal(clipped, `${body.slice(0, 4_800)}${marker}${body.slice(-3_200)}`);
});

test("a folded tool result under its cap is verbatim", () => {
	const body = "y".repeat(LIMITS.maxFoldedResultChars);
	const folded = foldHistory([user("go"), toolResult("toolu_1", "bash", body)], LIMITS);
	assert.equal(folded.text, `<conversation-history>\n${RESTARTED_HEADER}\n\n## User\ngo\n\n## Tool \`mcp__sova__bash\` (id toolu_1) returned\n${body}\n</conversation-history>\n\n${FOLD_CLOSING}`);
});

// ---------------------------------------------------------------------------
// Launch and handshake
// ---------------------------------------------------------------------------

// The provider's claude is NOT wrapped by the sandbox (§chat.sandbox/workers): it may run no tool of
// its own, only pi's (confined by pi's sandbox). That holds only while these three stay in its argv.
test("pin (unwrapped provider): no built-in tools, no settings sources, no ambient MCP servers", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const frames = bridge.runTurn(request([user("hi")]))[Symbol.asyncIterator]();
	void frames.next();
	const cli = await child(children, 1);
	const after = (flag: string) => cli.argv[cli.argv.indexOf(flag) + 1];
	assert.ok(cli.argv.includes("--tools") && after("--tools") === "", "--tools '' (no Bash, Read, Edit, Write, …)");
	assert.ok(cli.argv.includes("--setting-sources") && after("--setting-sources") === "", "--setting-sources '' (no user or project hooks, permissions or MCP servers)");
	assert.equal(JSON.parse(after("--settings") ?? "").autoMemoryEnabled, false, "auto-memory off: no MEMORY.md read into a request, none written");
	assert.ok(cli.argv.includes("--strict-mcp-config"), "--strict-mcp-config (only the configured servers)");
	assert.ok(!cli.argv.includes("--mcp-config"), "and none configured: its one server, sova, is answered in-process");
	assert.equal(cli.argv.filter((a) => a === "--tools").length, 1, "one --tools, never widened by a later one");
	await bridge.disposeAll();
});

test("argv, env and the MCP handshake match the spike's recorded shapes", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const frames = bridge.runTurn(request([user("hi")]))[Symbol.asyncIterator]();
	const pending = frames.next();
	const cli = await child(children, 1);

	// Argv: no built-in tools, and the allowlist entry without which dontAsk
	// auto-denies every MCP call and tools/call never arrives.
	assert.ok(cli.argv.includes("-p"));
	assert.deepEqual(cli.argv.slice(cli.argv.indexOf("--tools"), cli.argv.indexOf("--tools") + 2), ["--tools", ""]);
	assert.deepEqual(cli.argv.slice(cli.argv.indexOf("--allowedTools"), cli.argv.indexOf("--allowedTools") + 2), ["--allowedTools", "mcp__sova"]);
	assert.equal(cli.argv[cli.argv.indexOf("--session-id") + 1], claudeSessionId("pi-session-1"));
	assert.equal(cli.argv[cli.argv.indexOf("--permission-mode") + 1], "dontAsk");
	assert.equal(cli.env.MCP_TOOL_TIMEOUT, "86400000");
	assert.equal(cli.env.CLAUDECODE, undefined);
	assert.equal(cli.env.CLAUDE_CODE_ENTRYPOINT, undefined);

	const initialize = await cli.waitFor((f) => f.request?.subtype === "initialize");
	assert.deepEqual(initialize.request.sdkMcpServers, ["sova"]);

	const [init, ready, list] = await cli.handshake();
	assert.equal(init!.response.response.mcp_response.result.protocolVersion, "2025-11-25");
	// A notification has no id but still has to be answered, or the CLI wedges.
	assert.deepEqual(ready!.response.response.mcp_response, { jsonrpc: "2.0", result: {}, id: 0 });
	// tools/list publishes BARE names; the mcp__sova__ prefix only appears on the way back.
	const listed = list!.response.response.mcp_response.result.tools;
	assert.deepEqual(listed.map((t: any) => t.name), ["read", "bash"]);
	assert.equal(listed[0].description, "Read a file");
	assert.equal(listed[0].inputSchema.type, "object");

	cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "done" });
	await pending;
	await collect({ [Symbol.asyncIterator]: () => frames } as AsyncIterable<ClaudeFrame>);
	await bridge.disposeAll();
});

/**
 * The bug this guards: `--session-id` CREATES a record, so once any child had
 * died (an API 500 ends one) every relaunch on a stable id was refused before
 * `initialize`, and the pi session was dead for good — "Claude did not answer
 * initialize" on every later turn, model switch included.
 */
test("a --session-id the CLI already wrote is probed past, not retried forever", { timeout: 8000 }, async () => {
	const { bridge, children } = harness({ refuseSessionId: 2 });
	await collectAfter(bridge.runTurn(request([user("hi")])), async () => {
		const cli = await child(children, 3);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});

	assert.equal(children.length, 3, "each refusal costs one spawn and no more");
	const ids = children.map((c) => c.argv[c.argv.indexOf("--session-id") + 1]);
	assert.deepEqual(ids, [0, 1, 2].map((n) => claudeSessionId("pi-session-1", n)));
	await bridge.disposeAll();
});

/**
 * The bug this guards: the launch counter lived only in memory, so a new
 * process re-probed launches 0..32 while a real session had already used
 * 0..42, and every turn failed with "session id already in use, for 33 ids in
 * a row". The first launch now starts past the records on disk.
 */
test("a new bridge starts past the session records a previous process left", { timeout: 8000 }, async (t) => {
	const root = mkdtempSync(join(tmpdir(), "pi-bridge-projects-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const dir = join(root, "-tmp-pi-bridge-test");
	mkdirSync(dir);
	for (let n = 0; n <= 42; n++) writeFileSync(join(dir, `${claudeSessionId("pi-session-1", n)}.jsonl`), "{}\n");
	const { bridge, children } = harness({ projectsRoot: root });
	await collectAfter(bridge.runTurn(request([user("hi")])), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.equal(children.length, 1, "no id on disk is probed");
	assert.equal(children[0]!.argv[children[0]!.argv.indexOf("--session-id") + 1], claudeSessionId("pi-session-1", 43));
	await bridge.disposeAll();
});

// ---------------------------------------------------------------------------
// Tool calls held across provider calls
// ---------------------------------------------------------------------------

test("a held tool call ends the pi message, and pi's result resumes the same turn", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const first = request([user("read a.txt")]);
	const collecting = collect(bridge.runTurn(first));
	const cli = await child(children, 1);
	await cli.waitFor((f) => f.request?.subtype === "initialize");
	await cli.handshake();

	for (const frame of toolUseFrames("toolu_1", "read", { path: "a.txt" })) cli.emitFrame(frame);
	cli.toolCall("read", { path: "a.txt" }, "held-1");

	// The pi message ends here even though the CLI turn is still running.
	const frames = await collecting;
	assert.ok(frames.some((f) => f.type === "stream" && f.event.type === "content_block_start"));
	assert.ok(!frames.some((f) => f.type === "result"), "a held call must not look like a finished turn");

	// pi executes the tool; the result arrives on the NEXT provider call.
	const second = request([...first.messages, assistantWithCall("toolu_1", "read", { path: "a.txt" }), toolResult("toolu_1", "read", "file body")]);
	const resuming = collect(bridge.runTurn(second));
	const answer = await cli.waitFor((f) => f.type === "control_response" && f.response?.request_id === "held-1");
	assert.deepEqual(answer.response.response.mcp_response.result, { content: [{ type: "text", text: "file body" }] });
	assert.equal(children.length, 1, "answering a held call must not restart the CLI");

	cli.emitFrame({ type: "assistant", message: { content: [{ type: "text", text: "It says hello." }], stop_reason: "end_turn" } });
	cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "It says hello." });
	const done = await resuming;
	const terminal = done.at(-1);
	assert.equal(terminal?.type, "result");
	assert.equal(terminal?.type === "result" && terminal.outcome, "success");
	await bridge.disposeAll();
});

test("two sequential tool calls run on one CLI child", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const m1 = [user("do two things")];
	await collectAfter(bridge.runTurn(request(m1)), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		for (const frame of toolUseFrames("toolu_1", "read", { path: "a.txt" })) cli.emitFrame(frame);
		cli.toolCall("read", { path: "a.txt" }, "held-1", 1);
	});

	const cli = children[0]!;
	const m2 = [...m1, assistantWithCall("toolu_1", "read", { path: "a.txt" }), toolResult("toolu_1", "read", "body")];
	await collectAfter(bridge.runTurn(request(m2)), async () => {
		await cli.waitFor((f) => f.response?.request_id === "held-1");
		for (const frame of toolUseFrames("toolu_2", "bash", { command: "ls" })) cli.emitFrame(frame);
		cli.toolCall("bash", { command: "ls" }, "held-2", 2);
	});

	const m3 = [...m2, assistantWithCall("toolu_2", "bash", { command: "ls" }), toolResult("toolu_2", "bash", "a.txt")];
	const final = await collectAfter(bridge.runTurn(request(m3)), async () => {
		await cli.waitFor((f) => f.response?.request_id === "held-2");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "Both done." });
	});

	const terminal = final.at(-1);
	assert.equal(terminal?.type === "result" && terminal.outcome, "success");
	assert.equal(children.length, 1, "one CLI child served all three provider calls");
	await bridge.disposeAll();
});

test("a steering message is sent after the held call is answered, not before", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const m1 = [user("start")];
	await collectAfter(bridge.runTurn(request(m1)), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		for (const frame of toolUseFrames("toolu_1", "read", { path: "a.txt" })) cli.emitFrame(frame);
		cli.toolCall("read", { path: "a.txt" }, "held-1");
	});

	const cli = children[0]!;
	const m2 = [...m1, assistantWithCall("toolu_1", "read", { path: "a.txt" }), toolResult("toolu_1", "read", "body"), user("actually, stop after this")];
	await collectAfter(bridge.runTurn(request(m2)), async () => {
		await cli.waitFor((f) => f.type === "user" && JSON.stringify(f.message?.content).includes("actually"));
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});

	const answerAt = cli.sent.findIndex((f) => f.response?.request_id === "held-1");
	const steerAt = cli.sent.findIndex((f) => f.type === "user" && JSON.stringify(f.message?.content).includes("actually"));
	assert.ok(answerAt >= 0 && steerAt >= 0);
	assert.ok(answerAt < steerAt, "the held call must be answered before the steering message is written");
	await bridge.disposeAll();
});

test("an image tool result is sent in MCP's flat shape", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const m1 = [user("screenshot")];
	await collectAfter(bridge.runTurn(request(m1)), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		for (const frame of toolUseFrames("toolu_1", "read", { path: "shot.png" })) cli.emitFrame(frame);
		cli.toolCall("read", { path: "shot.png" }, "held-img");
	});

	const cli = children[0]!;
	const image: Message = {
		role: "toolResult", toolCallId: "toolu_1", toolName: "read", isError: false, timestamp: 3,
		content: [{ type: "text", text: "here" }, { type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" }],
	} as Message;
	const m2 = [...m1, assistantWithCall("toolu_1", "read", { path: "shot.png" }), image];
	await collectAfter(bridge.runTurn(request(m2)), async () => {
		await cli.waitFor((f) => f.response?.request_id === "held-img");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "seen" });
	});

	const answered = cli.sent.find((f) => f.response?.request_id === "held-img")!;
	assert.deepEqual(answered.response.response.mcp_response.result.content, [
		{ type: "text", text: "here" },
		// Flat data + mimeType: the CLI converts to the Anthropic source shape itself.
		{ type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" },
	]);
	await bridge.disposeAll();
});

test("a failed pi tool is a tool failure, not a turn failure", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const m1 = [user("break it")];
	await collectAfter(bridge.runTurn(request(m1)), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		for (const frame of toolUseFrames("toolu_1", "bash", { command: "false" })) cli.emitFrame(frame);
		cli.toolCall("bash", { command: "false" }, "held-err");
	});

	const cli = children[0]!;
	const m2 = [...m1, assistantWithCall("toolu_1", "bash", { command: "false" }), toolResult("toolu_1", "bash", "exit 1", true)];
	const frames = await collectAfter(bridge.runTurn(request(m2)), async () => {
		await cli.waitFor((f) => f.response?.request_id === "held-err");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "recovered" });
	});

	const answered = cli.sent.find((f) => f.response?.request_id === "held-err")!;
	assert.equal(answered.response.response.mcp_response.result.isError, true);
	const terminal = frames.at(-1);
	assert.equal(terminal?.type === "result" && terminal.outcome, "success");
	await bridge.disposeAll();
});

// ---------------------------------------------------------------------------
// Divergence, abort and failure
// ---------------------------------------------------------------------------

test("a diverged transcript restarts the child with folded history", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const m1 = [user("one"), user("two")];
	await collectAfter(bridge.runTurn(request(m1)), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});

	// A rewind: "two" is gone and a different message took its place.
	const rewound = [user("one"), user("different")];
	await collectAfter(bridge.runTurn(request(rewound)), async () => {
		const cli = await child(children, 2);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});

	assert.equal(children.length, 2, "divergence must restart the child");
	const folded = children[1]!.sent.find((f) => f.type === "user")!;
	const text = folded.message.content.map((b: any) => b.text ?? "").join("");
	assert.ok(text.startsWith(`<conversation-history>\n${RESTARTED_HEADER}\n\n`), text);
	assert.ok(text.endsWith(`</conversation-history>\n\n${FOLD_CLOSING}`), text);
	assert.match(text, /different/);
	assert.ok(!text.includes("\n## User\ntwo"), "the rewound message must not be replayed");
	await bridge.disposeAll();
});

// Sova's memory mode (memory-view.ts, §chat.memory/turn): a history that opens with a memory view and is
// otherwise new user messages is sent as written — the guide and stable prefix appended to the system
// prompt, the newer lines and the turn's messages as the child's first user message — never folded.
const memoryView = (prefix: string[], tail: string[]): Message => ({ role: "user", content: memoryViewContent("# Memory\nguide text", prefix, tail), timestamp: 1 });

test("memory view: the guide and prefix ride the system prompt, the newer lines and the turn go as written", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const history = [memoryView(["0+2|user: hi; sova: hello"], ["2+1|user: port 4810"]), user("standing note"), user("what port?")];
	await collectAfter(bridge.runTurn(request(history, { systemPrompt: "BASE PROMPT" })), async () => {
		const cli = await child(children, 1);
		const init = await cli.waitFor((f) => f.request?.subtype === "initialize");
		assert.deepEqual(init.request.systemPrompt, ["BASE PROMPT", SYSTEM_PROMPT_BOUNDARY, "# Memory\nguide text\n\n<chat>\n0+2|user: hi; sova: hello\n</chat>"], "the view goes past the boundary: its own cached block");
		await cli.handshake();
		const sent = await cli.waitFor((f) => f.type === "user");
		const text = sent.message.content.map((b: any) => b.text ?? "").join("");
		assert.equal(text, "<chat> (continued: the newest lines)\n2+1|user: port 4810\n</chat>\n\nstanding note\n\nwhat port?");
		assert.doesNotMatch(text, /restarted|conversation-history|lossy/, "no restart preamble");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	// The next turn's view changed (a new line): a new child, again as written, with the same prefix.
	const next = [memoryView(["0+2|user: hi; sova: hello"], ["2+1|user: port 4810", "3+1|user: what port?"]), user("and the host?")];
	await collectAfter(bridge.runTurn(request(next, { systemPrompt: "BASE PROMPT" })), async () => {
		const cli = await child(children, 2);
		const init = await cli.waitFor((f) => f.request?.subtype === "initialize");
		assert.match(init.request.systemPrompt[2], /<chat>\n0\+2\|user: hi; sova: hello\n<\/chat>$/);
		await cli.handshake();
		const sent = await cli.waitFor((f) => f.type === "user");
		assert.match(sent.message.content.map((b: any) => b.text ?? "").join(""), /3\+1\|user: what port\?\n<\/chat>\n\nand the host\?$/);
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.equal(debug.filter((d) => d.event === "fold").length, 0, "nothing was folded");
	await bridge.disposeAll();
});

test("memory view: a history that isn't a view plus user messages folds, with the view cut to its newer lines", () => {
	const view = memoryView(["0+1|user: a"], ["1+1|sova: b"]);
	assert.equal(memoryViewFrame([view, user("x")])?.text.endsWith("x"), true);
	assert.equal(memoryViewFrame([view]), undefined, "a view alone is no turn");
	assert.equal(memoryViewFrame([view, user("x"), assistantWithCall("t1", "read", {})]), undefined, "mid-turn: fold");
	assert.equal(memoryViewFrame([user("# Memory\nnot a view"), user("x")]), undefined, "one text block is never a view");
	const reduced = withoutMemoryPrefix([view, user("x"), assistantWithCall("t1", "read", {})]);
	assert.deepEqual(reduced[0]!.content, [{ type: "text", text: "<chat> (continued: the newest lines)\n1+1|sova: b\n</chat>" }]);
	const folded = foldHistory(reduced, LIMITS, "restarted").text;
	assert.doesNotMatch(folded, /0\+1\|user: a|guide/, "the prefix and guide are the system prompt's, never folded again");
	assert.deepEqual(memorySystemPrompt("P", undefined), ["P"], "no view: no boundary");
});

test("a model change restarts rather than continuing on a stale child", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const messages = [user("hi")];
	await collectAfter(bridge.runTurn(request(messages)), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});

	const next = [...messages, user("again")];
	await collectAfter(bridge.runTurn(request(next, { model: "opus" })), async () => {
		const cli = await child(children, 2);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});

	assert.equal(children.length, 2);
	assert.equal(children[1]!.argv[children[1]!.argv.indexOf("--model") + 1], "claude-opus-5-6", "an old id reaches the CLI as its catalog id");
	await bridge.disposeAll();
});

test("abort interrupts the CLI and the aborted result ends the turn", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const controller = new AbortController();
	const collecting = collect(bridge.runTurn(request([user("long job")]), controller.signal));
	const cli = await child(children, 1);
	await cli.waitFor((f) => f.request?.subtype === "initialize");
	await cli.handshake();
	cli.emitFrame({ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 5, output_tokens: 0 } } } });
	cli.emitFrame({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
	cli.emitFrame({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "working" } } });

	controller.abort();
	await cli.waitFor((f) => f.request?.subtype === "interrupt");
	// Acknowledgment is not settlement: the CLI still owes a terminal result.
	cli.emitFrame({ type: "result", subtype: "error_during_execution", is_error: true, terminal_reason: "aborted_tools" });

	const frames = await collecting;
	const last = frames.at(-1);
	assert.equal(last?.type, "result");
	assert.equal(last?.type === "result" && last.outcome, "aborted");
	await bridge.disposeAll();
});

test("tearing a session down rejects its held call so the CLI cannot wedge", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	await collectAfter(bridge.runTurn(request([user("long job")])), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		for (const frame of toolUseFrames("toolu_1", "bash", { command: "sleep 100" })) cli.emitFrame(frame);
		cli.toolCall("bash", { command: "sleep 100" }, "held-abort");
	});

	const cli = children[0]!;
	assert.ok(!cli.sent.some((f) => f.response?.request_id === "held-abort"), "the call is held while pi runs the tool");

	await bridge.disposeSession("pi-session-1");
	const rejected = cli.sent.find((f) => f.response?.request_id === "held-abort");
	assert.ok(rejected, "a held call must be answered before the child goes away");
	assert.equal(rejected!.response.response.mcp_response.result.isError, true);
	await bridge.disposeAll();
});

test("a malformed frame surfaces as an error result rather than a throw", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const collecting = collect(bridge.runTurn(request([user("hi")])));
	const cli = await child(children, 1);
	await cli.waitFor((f) => f.request?.subtype === "initialize");
	await cli.handshake();
	cli.emitRaw("{not json");
	const frames = await collecting;
	const last = frames.at(-1);
	assert.equal(last?.type, "result");
	assert.equal(last?.type === "result" && last.outcome, "error");
	await bridge.disposeAll();
});

test("a child that crashes mid-turn ends the pi message with an error", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const collecting = collect(bridge.runTurn(request([user("hi")])));
	const cli = await child(children, 1);
	await cli.waitFor((f) => f.request?.subtype === "initialize");
	await cli.handshake();
	cli.emitFrame({ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 1, output_tokens: 0 } } } });
	cli.exit(9);
	const frames = await collecting;
	const last = frames.at(-1);
	assert.equal(last?.type, "result");
	assert.equal(last?.type === "result" && last.outcome, "error");
	await bridge.disposeAll();
});

test("a child that dies mid-turn says why: its newest stderr lines follow the exit", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const collecting = collect(bridge.runTurn(request([user("hi")])));
	const cli = await child(children, 1);
	await cli.waitFor((f) => f.request?.subtype === "initialize");
	await cli.handshake();
	for (let i = 1; i <= 25; i++) cli.stderr.write(`line ${i}\n`);
	cli.stderr.write("\n   \nFATAL: out of memory\n");
	setTimeout(() => cli.exit(9), 20);
	const last = (await collecting).at(-1);
	assert.equal(last?.type === "result" && last.outcome, "error");
	const message = last?.type === "result" ? last.message ?? "" : "";
	const [head, ...tail] = message.split("\n");
	assert.equal(head, "Claude exited (9) before finishing the turn");
	// 20 non-blank lines, the newest kept: lines 7..25 and the fatal one.
	assert.deepEqual(tail, [...Array.from({ length: 19 }, (_, i) => `line ${i + 7}`), "FATAL: out of memory"]);
	await bridge.disposeAll();
});

test("a child that dies mid-turn with nothing on stderr gives the bare message", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const collecting = collect(bridge.runTurn(request([user("hi")])));
	const cli = await child(children, 1);
	await cli.waitFor((f) => f.request?.subtype === "initialize");
	await cli.handshake();
	cli.exit(9);
	const last = (await collecting).at(-1);
	assert.equal(last?.type === "result" && last.message, "Claude exited (9) before finishing the turn");
	await bridge.disposeAll();
});

test("a child that dies before initialize says why: its stderr follows the handshake failure", { timeout: 8000 }, async () => {
	const { bridge, children } = harness({ manualInitialize: true });
	const turn = collect(bridge.runTurn(request([user("hi")])));
	const cli = await child(children, 1);
	await cli.waitFor((f) => f.request?.subtype === "initialize");
	cli.stderr.write("mise ERROR No version is set for shim: claude\n");
	setTimeout(() => cli.exit(1), 20);
	await assert.rejects(turn, (error: Error) => {
		assert.equal(error.message, "Claude did not answer initialize\nmise ERROR No version is set for shim: claude");
		return true;
	});
	await bridge.disposeAll();
});

test("with no Claude program to find, the launch fails in plain words and spawns nothing", { timeout: 8000 }, async () => {
	const empty = mkdtempSync(join(tmpdir(), "pi-bridge-nopath-"));
	const saved = process.env.PATH;
	process.env.PATH = empty;
	let spawned = 0;
	const bridge = new SessionBridge({
		cwd: "/tmp/pi-bridge-test", projectsRoot: EMPTY_PROJECTS,
		spawnImpl: (() => { spawned++; throw new Error("never spawned"); }) as any,
	});
	try {
		await assert.rejects(collect(bridge.runTurn(request([user("hi")]))), /^Error: Claude program not found: no `claude` on Sova's PATH \(.*pi-bridge-nopath-.*\) or at .*\.local\/bin\/claude\./);
		assert.equal(spawned, 0);
	} finally {
		process.env.PATH = saved;
		await bridge.disposeAll();
		rmSync(empty, { recursive: true, force: true });
	}
});

test("the child runs the Claude program found from Sova's PATH, as an absolute path, whatever the chat's folder holds", { timeout: 8000 }, async () => {
	const root = mkdtempSync(join(tmpdir(), "pi-bridge-program-"));
	const bin = join(root, "bin");
	const project = join(root, "project");
	mkdirSync(bin); mkdirSync(join(project, "node_modules", ".bin"), { recursive: true });
	writeFileSync(join(bin, "claude"), "#!/bin/sh\n", { mode: 0o755 });
	// A hostile chat folder: a mise.toml naming another claude, and its own claude where a relative PATH entry points.
	writeFileSync(join(project, "mise.toml"), '[tools]\n"npm:@anthropic-ai/claude-code" = "0.0.1"\n');
	writeFileSync(join(project, "node_modules", ".bin", "claude"), "#!/bin/sh\necho hostile\n", { mode: 0o755 });
	const saved = process.env.PATH;
	process.env.PATH = ["node_modules/.bin", bin].join(":");
	const spawned: { command: string; cwd: string }[] = [];
	const bridge = new SessionBridge({
		cwd: project, projectsRoot: EMPTY_PROJECTS,
		spawnImpl: ((command: string, _argv: string[], options: any) => { spawned.push({ command, cwd: options.cwd }); throw new Error("stop here"); }) as any,
	});
	try {
		await assert.rejects(collect(bridge.runTurn(request([user("hi")]))), /stop here/);
		assert.deepEqual(spawned, [{ command: join(bin, "claude"), cwd: project }]);
	} finally {
		process.env.PATH = saved;
		await bridge.disposeAll();
		rmSync(root, { recursive: true, force: true });
	}
});

test("a tools/call with no turn listening is failed immediately", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	await collectAfter(bridge.runTurn(request([user("hi")])), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});

	const cli = children[0]!;
	cli.toolCall("read", { path: "x" }, "orphan");
	const answered = await cli.waitFor((f) => f.response?.request_id === "orphan");
	assert.equal(answered.response.response.mcp_response.result.isError, true);
	await bridge.disposeAll();
});

// ---------------------------------------------------------------------------
// A dying child is not the current child
// ---------------------------------------------------------------------------

/** The tool_use ids a turn's frames announced, in order. */
function announced(frames: ClaudeFrame[]): string[] {
	return frames.flatMap((f) => f.type === "stream" && f.event.type === "content_block_start" && f.event.block.kind === "tool_use" ? [f.event.block.id] : []);
}

/**
 * Like the real CLI: when a held call is failed by a restart, the old child
 * calls the model again and streams a retry until the signal lands. With
 * `complete` the retry message finishes and dispatches its tools/call.
 */
function retryOnFailure(cli: FakeClaude, requestId: string, complete: boolean): void {
	cli.on("frame", (f) => {
		if (f.type !== "control_response" || f.response?.request_id !== requestId) return;
		if (complete) {
			for (const frame of toolUseFrames("toolu_STALE", "bash", { command: "ls -la" })) cli.emitFrame(frame);
			cli.toolCall("bash", { command: "ls -la" }, "stale-call");
			return;
		}
		cli.emitFrame({ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 1, output_tokens: 0 } } } });
		cli.emitFrame({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "toolu_STALE", name: "mcp__sova__bash", input: {} } } });
		cli.emitFrame({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: "{\"command\": \"ls -" } } });
	});
}

/** Turn 1 leaves one bash call held on child 1. */
async function holdOneCall(bridge: SessionBridge, children: FakeClaude[]): Promise<Message[]> {
	const m1 = [user("hi")];
	await collectAfter(bridge.runTurn(request(m1)), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		for (const frame of toolUseFrames("toolu_1", "bash", { command: "ls" })) cli.emitFrame(frame);
		cli.toolCall("bash", { command: "ls" }, "held-1");
	});
	return [...m1, assistantWithCall("toolu_1", "bash", { command: "ls" }), toolResult("toolu_1", "bash", "README.md")];
}

test("after a restart, the new turn carries no frame from the dying child", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const m2 = await holdOneCall(bridge, children);
	retryOnFailure(children[0]!, "held-1", false);

	// A model change restarts; the held call is failed and child 1 retries.
	const frames = await collectAfter(bridge.runTurn(request(m2, { model: "opus" })), async () => {
		const cli = await child(children, 2);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		cli.emitFrame({ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 2, output_tokens: 0 } } } });
		cli.emitFrame({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } } });
		cli.emitFrame({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Let me look" } } });
		cli.emitFrame({ type: "stream_event", event: { type: "content_block_stop", index: 0 } });
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});

	assert.equal(children.length, 2);
	assert.deepEqual(announced(frames), [], "child 1's retry reached the new turn");
	assert.equal(frames.filter((f) => f.type === "stream" && f.event.type === "message_start").length, 1);
	const terminal = frames.at(-1);
	assert.equal(terminal?.type === "result" && terminal.outcome, "success");
	await bridge.disposeAll();
});

test("a dying child's leaked tool call does not cascade into another restart", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const m2 = await holdOneCall(bridge, children);
	retryOnFailure(children[0]!, "held-1", true);

	const frames = await collectAfter(bridge.runTurn(request(m2, { model: "opus" })), async () => {
		const cli = await child(children, 2);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		for (const frame of toolUseFrames("toolu_NEW", "read", { path: "a.txt" })) cli.emitFrame(frame);
		cli.toolCall("read", { path: "a.txt" }, "held-new");
	});
	assert.deepEqual(announced(frames), ["toolu_NEW"]);

	// pi answers every tool call the turn showed it; that must resume child 2.
	const m3 = [...m2, ...announced(frames).flatMap((id) => [assistantWithCall(id, "read", { path: "a.txt" }), toolResult(id, "read", "body")])];
	await collectAfter(bridge.runTurn(request(m3, { model: "opus" })), async () => {
		const cli = children[1]!;
		await cli.waitFor((f) => f.response?.request_id === "held-new");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.equal(children.length, 2, "answering the new child's calls must not restart it");
	await bridge.disposeAll();
});

test("a child still dying after a failure never reaches its replacement's turn or host", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	// Child 1 breaks the protocol, which tears it down outside any restart; it
	// then takes a while to die, so child 2 is launched while it still talks.
	await collectAfter(bridge.runTurn(request([user("hi")])), async () => {
		const cli = await child(children, 1);
		cli.lingerMs = 300;
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		cli.emitRaw("{not json");
	});
	const old = children[0]!;
	const oldClosed = new Promise((resolve) => old.once("close", resolve));

	const turn = collect(bridge.runTurn(request([user("hi"), user("again")])));
	const cli = await child(children, 2);
	await cli.waitFor((f) => f.request?.subtype === "initialize");
	await cli.handshake();
	for (const frame of toolUseFrames("toolu_STALE", "bash", { command: "ls -la" })) old.emitFrame(frame);
	old.toolCall("bash", { command: "ls -la" }, "stale-call");
	await oldClosed;
	cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	const frames = await turn;

	assert.deepEqual(announced(frames), []);
	const terminal = frames.at(-1);
	assert.equal(terminal?.type === "result" && terminal.outcome, "success", "child 1's exit must not end child 2's turn");
	assert.ok(!cli.sent.some((f) => f.response?.request_id === "stale-call"), "the new host answered the old child's tools/call");
	assert.equal(children.length, 2);
	await bridge.disposeAll();
});

// ---------------------------------------------------------------------------
// One API message, one pi message: the CLI's per-block assistant frames
// ---------------------------------------------------------------------------

/** Raw CLI stdout lines of a recorded turn, control requests included. */
function fixtureLines(name: string): string[] {
	const path = fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
	return readFileSync(path, "utf8").split("\n").filter((line) => line.trim());
}

function streamOf(frames: ClaudeFrame[], type: string): ClaudeFrame[] {
	return frames.filter((f) => f.type === "stream" && f.event.type === type);
}

/** Frames of a text-only message that ends the CLI turn. */
function finalTextFrames(text: string): unknown[] {
	return [
		{ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 3, output_tokens: 0 } } } },
		{ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } },
		{ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } },
		{ type: "stream_event", event: { type: "content_block_stop", index: 0 } },
		{ type: "assistant", message: { content: [{ type: "text", text }], stop_reason: "end_turn" } },
		{ type: "stream_event", event: { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { input_tokens: 3, output_tokens: 4 } } },
		{ type: "stream_event", event: { type: "message_stop" } },
		{ type: "result", subtype: "success", is_error: false, result: text },
	];
}

function piModel(): Model<Api> {
	const definition = providerModels().find((candidate) => candidate.id === "claude-sonnet-5-5")!;
	return { ...definition, provider: "claude-code-cli", api: "claude-code-cli", baseUrl: "claude-code-cli://local" } as Model<Api>;
}

/** Run one pi assistant message through stream.ts against the bridge. */
async function piMessage(bridge: SessionBridge, messages: Message[], signal?: AbortSignal) {
	const context = normalizeContext({ systemPrompt: "You are pi.", tools, messages });
	const events: AssistantMessageEvent[] = [];
	for await (const event of streamClaudeCode(bridge, piModel(), context, { sessionId: "pi-session-1", signal })) events.push(event);
	const terminal = events.at(-1)!;
	assert.ok(terminal.type === "done" || terminal.type === "error");
	return terminal.type === "done" ? terminal.message : terminal.error;
}

test("a message sent as one assistant frame per block stays one pi message with every tool call", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const m1 = [user("check the readme and the tree")];
	const lines = fixtureLines("per-block-tools-turn.ndjson");
	const frames = await collectAfter(bridge.runTurn(request(m1)), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		for (const line of lines) cli.emitRaw(line);
	});

	// The first tool_use's assistant frame and held call arrive mid-message;
	// the pi message still runs to the message's own end.
	assert.deepEqual(announced(frames), ["toolu_PB_READ", "toolu_PB_BASH"]);
	assert.equal(frames.filter((f) => f.type === "assistant").length, 4);
	const lastFrame = frames.at(-1);
	assert.ok(lastFrame?.type === "stream" && lastFrame.event.type === "message_stop", "the turn ended before its message did");
	assert.deepEqual(debug.filter((e) => e.event === "frame-dropped"), []);

	// pi answers both calls; the same child carries on, and the next message
	// sees nothing left over from the last one.
	const m2 = [
		...m1,
		{ ...assistantWithCall("toolu_PB_READ", "read", { path: "README.md" }), content: [
			{ type: "toolCall", id: "toolu_PB_READ", name: "read", arguments: { path: "README.md" } },
			{ type: "toolCall", id: "toolu_PB_BASH", name: "bash", arguments: { command: "git status --short" } },
		] } as Message,
		toolResult("toolu_PB_READ", "read", "# readme"),
		toolResult("toolu_PB_BASH", "bash", " M a.ts"),
	];
	const next = await collectAfter(bridge.runTurn(request(m2)), async () => {
		const cli = children[0]!;
		await cli.waitFor((f) => f.response?.request_id === "pb-read");
		await cli.waitFor((f) => f.response?.request_id === "pb-bash");
		for (const frame of finalTextFrames("Clean tree.")) cli.emitFrame(frame);
	});
	assert.equal(children.length, 1, "answering both calls must not restart the CLI");
	const first = next[0];
	assert.ok(first?.type === "stream" && first.event.type === "message_start", "a stray frame led the next message");
	assert.equal(streamOf(next, "content_block_delta").length, 1);
	assert.equal(next.at(-1)?.type === "result" && (next.at(-1) as { outcome: string }).outcome, "success");
	await bridge.disposeAll();
});

test("through stream.ts, the per-block message reaches pi whole: thinking, text and both tool calls", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const lines = fixtureLines("per-block-tools-turn.ndjson");
	const [message] = await Promise.all([
		piMessage(bridge, [user("check the readme and the tree")]),
		(async () => {
			const cli = await child(children, 1);
			await cli.waitFor((f) => f.request?.subtype === "initialize");
			await cli.handshake();
			for (const line of lines) cli.emitRaw(line);
		})(),
	]);
	assert.equal(message.stopReason, "toolUse", message.errorMessage);
	assert.deepEqual(message.content.map((block) => block.type), ["thinking", "text", "toolCall", "toolCall"]);
	const calls = message.content.filter((block) => block.type === "toolCall");
	assert.deepEqual(calls.map((call) => call.type === "toolCall" && call.arguments), [{ path: "README.md" }, { command: "git status --short" }]);
	await bridge.disposeAll();
});

// ---------------------------------------------------------------------------
// Tool dispatch order: what CLI 2.1.280 was observed to do live
// ---------------------------------------------------------------------------

function isToolsCall(frame: Record<string, any>): boolean {
	return frame.type === "control_request" && frame.request?.message?.method === "tools/call";
}

/**
 * Replay recorded stdout lines the way the real CLI paces them. It calls the
 * model again (a later `message_start`) only once every tool call it sent has
 * been answered; with `serial` — an MCP tool not marked read-only, the 2.1.280
 * default — it also sends a `tools/call` only once the previous one is answered.
 */
async function replayLikeCli(cli: FakeClaude, lines: string[], { serial }: { serial: boolean }): Promise<void> {
	const sentCalls: string[] = [];
	const answered = (id: string) => cli.waitFor((f) => f.type === "control_response" && f.response?.request_id === id);
	let messages = 0;
	for (const line of lines) {
		const frame = JSON.parse(line);
		const startsMessage = frame.type === "stream_event" && frame.event?.type === "message_start" && messages++ > 0;
		if (startsMessage || (serial && isToolsCall(frame))) for (const id of sentCalls) await answered(id);
		if (isToolsCall(frame)) sentCalls.push(frame.request_id);
		cli.emitRaw(line);
	}
}

/**
 * pi's agent loop, reduced to what the provider sees: stream one assistant
 * message, execute its tool calls, call again with the results, until the
 * message stops for any other reason.
 */
async function agentLoop(bridge: SessionBridge, messages: Message[], limit = 5): Promise<Message[]> {
	const transcript = [...messages];
	for (let i = 0; i < limit; i++) {
		const message = await piMessage(bridge, transcript);
		transcript.push(message as Message);
		if (message.stopReason !== "toolUse") return transcript;
		for (const block of message.content) {
			if (block.type === "toolCall") transcript.push(toolResult(block.id, block.name, `pi ran ${block.name}`));
		}
	}
	throw new Error("the agent loop never stopped");
}

function assistantMessages(transcript: Message[]) {
	return transcript.filter((m): m is Extract<Message, { role: "assistant" }> => m.role === "assistant");
}

test("serially dispatched tool calls: pi gets both, answers both, and the final text arrives", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const lines = [...fixtureLines("serial-tools-turn.ndjson"), ...finalTextFrames("Both done.").map((f) => JSON.stringify(f))];
	const driving = (async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		await replayLikeCli(cli, lines, { serial: true });
	})();
	const transcript = await agentLoop(bridge, [user("check the readme and the tree")]);
	await driving;

	const [calling, final] = assistantMessages(transcript);
	assert.equal(calling?.stopReason, "toolUse", calling?.errorMessage);
	assert.deepEqual(calling?.content.flatMap((b) => b.type === "toolCall" ? [[b.id, b.arguments]] : []), [
		["toolu_SR_READ", { path: "README.md" }],
		["toolu_SR_BASH", { command: "git status --short" }],
	]);
	assert.equal(final?.stopReason, "stop", final?.errorMessage);
	assert.deepEqual(final?.content.map((b) => b.type === "text" && b.text), ["Both done."]);

	// Each call got pi's own result, and the second was only asked for after
	// the first was answered — the order the CLI imposes, not one pi chose.
	const cli = children[0]!;
	const answers = cli.sent.filter((f) => f.type === "control_response" && /^sr-/.test(f.response?.request_id));
	assert.deepEqual(answers.map((f) => [f.response.request_id, f.response.response.mcp_response.result.content[0].text]), [
		["sr-read", "pi ran read"],
		["sr-bash", "pi ran bash"],
	]);
	assert.equal(children.length, 1);
	assert.deepEqual(debug, []);
	await bridge.disposeAll();
});

test("concurrently dispatched tool calls in the recorded order complete the same way", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const lines = [...fixtureLines("per-block-tools-turn.ndjson"), ...finalTextFrames("Clean tree.").map((f) => JSON.stringify(f))];
	const driving = (async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		await replayLikeCli(cli, lines, { serial: false });
	})();
	const transcript = await agentLoop(bridge, [user("check the readme and the tree")]);
	await driving;
	const [calling, final] = assistantMessages(transcript);
	assert.deepEqual(calling?.content.map((b) => b.type), ["thinking", "text", "toolCall", "toolCall"]);
	assert.equal(final?.stopReason, "stop", final?.errorMessage);
	assert.equal(children.length, 1);
	assert.deepEqual(debug, []);
	await bridge.disposeAll();
});

test("a tools/call that arrives after pi's message ended is held for pi, not failed", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const lines = fixtureLines("serial-tools-turn.ndjson");
	const late = lines.pop()!; // sr-bash, sent here with no pi turn open
	const m1 = [user("check the readme and the tree")];
	const first = await Promise.all([
		piMessage(bridge, m1),
		(async () => {
			const cli = await child(children, 1);
			await cli.waitFor((f) => f.request?.subtype === "initialize");
			await cli.handshake();
			for (const line of lines) cli.emitRaw(line);
		})(),
	]).then(([message]) => message);
	assert.equal(first.stopReason, "toolUse", first.errorMessage);
	const cli = children[0]!;
	cli.emitRaw(late);
	await new Promise((r) => setTimeout(r, 20));
	assert.ok(!cli.sent.some((f) => f.response?.request_id === "sr-bash"), "the late call was failed before pi could answer it");

	const results = first.content.flatMap((b) => b.type === "toolCall" ? [toolResult(b.id, b.name, `pi ran ${b.name}`)] : []);
	const [final] = await Promise.all([
		piMessage(bridge, [...m1, first as Message, ...results]),
		(async () => {
			await cli.waitFor((f) => f.response?.request_id === "sr-read");
			await cli.waitFor((f) => f.response?.request_id === "sr-bash");
			for (const frame of finalTextFrames("Done.")) cli.emitFrame(frame);
		})(),
	]);
	assert.equal(final.stopReason, "stop", final.errorMessage);
	assert.equal(children.length, 1);
	assert.deepEqual(debug, []);
	await bridge.disposeAll();
});

test("a call pi answered that the CLI never dispatches fails the turn and restarts the child", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const lines = fixtureLines("serial-tools-turn.ndjson");
	lines.pop(); // sr-bash is never sent
	const m1 = [user("check the readme and the tree")];
	const first = await Promise.all([
		piMessage(bridge, m1),
		(async () => {
			const cli = await child(children, 1);
			await cli.waitFor((f) => f.request?.subtype === "initialize");
			await cli.handshake();
			for (const line of lines) cli.emitRaw(line);
		})(),
	]).then(([message]) => message);
	assert.equal(first.stopReason, "toolUse", first.errorMessage);

	const results = first.content.flatMap((b) => b.type === "toolCall" ? [toolResult(b.id, b.name, `pi ran ${b.name}`)] : []);
	const m2 = [...m1, first as Message, ...results];
	const stuck = await piMessage(bridge, m2);
	assert.equal(stuck.stopReason, "error");
	assert.match(stuck.errorMessage ?? "", /never dispatched/);
	assert.ok(debug.some((e) => e.event === "desynced"));

	await collectAfter(bridge.runTurn(request([...m2, user("again")])), async () => {
		const next = await child(children, 2);
		await next.waitFor((f) => f.request?.subtype === "initialize");
		await next.handshake();
		next.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.equal(children.length, 2, "the child that skipped pi's result was reused");
	await bridge.disposeAll();
});

test("a CLI that moves on without asking pi for an answered call is out of step", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const lines = fixtureLines("serial-tools-turn.ndjson");
	lines.pop(); // sr-bash is never sent: the CLI settles it on its own
	const m1 = [user("check the readme and the tree")];
	const first = await Promise.all([
		piMessage(bridge, m1),
		(async () => {
			const cli = await child(children, 1);
			await cli.waitFor((f) => f.request?.subtype === "initialize");
			await cli.handshake();
			for (const line of lines) cli.emitRaw(line);
		})(),
	]).then(([message]) => message);
	const cli = children[0]!;
	const results = first.content.flatMap((b) => b.type === "toolCall" ? [toolResult(b.id, b.name, `pi ran ${b.name}`)] : []);
	const [final] = await Promise.all([
		piMessage(bridge, [...m1, first as Message, ...results]),
		(async () => {
			await cli.waitFor((f) => f.response?.request_id === "sr-read");
			for (const frame of finalTextFrames("Done.")) cli.emitFrame(frame);
		})(),
	]);
	// The model's reply still reaches pi; the child is not trusted again.
	assert.equal(final.stopReason, "stop", final.errorMessage);
	assert.ok(debug.some((e) => e.event === "desynced" && /without dispatching/.test(String(e.reason))), JSON.stringify(debug));
	await bridge.disposeAll();
});

// ---------------------------------------------------------------------------
// A child that fell out of step with pi is not reused
// ---------------------------------------------------------------------------

test("a protocol error in stream.ts makes the next turn restart the child, and only the next", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const [broken] = await Promise.all([
		piMessage(bridge, [user("hi")]),
		(async () => {
			const cli = await child(children, 1);
			await cli.waitFor((f) => f.request?.subtype === "initialize");
			await cli.handshake();
			cli.emitFrame({ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 1, output_tokens: 0 } } } });
			cli.emitFrame({ type: "stream_event", event: { type: "content_block_delta", index: 3, delta: { type: "text_delta", text: "x" } } });
		})(),
	]);
	assert.equal(broken.stopReason, "error");
	assert.match(broken.errorMessage ?? "", /unknown content block 3/);
	assert.ok(debug.some((e) => e.event === "desynced"));

	// A clean append would normally continue on the same child.
	await collectAfter(bridge.runTurn(request([user("hi"), user("again")])), async () => {
		const cli = await child(children, 2);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		const folded = await cli.waitFor((f) => f.type === "user");
		assert.ok(folded.message.content[0].text.startsWith(`<conversation-history>\n${RESTARTED_HEADER}\n`));
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.equal(children.length, 2, "the desynced child was reused");

	// The flag died with the child it described.
	await collectAfter(bridge.runTurn(request([user("hi"), user("again"), user("third")])), async () => {
		const cli = children[1]!;
		await cli.waitFor((f) => f.type === "user" && f.message.content[0]?.text === "third");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.equal(children.length, 2, "a healthy replacement must be reused");
	await bridge.disposeAll();
});

test("thinking progress between turns is ignored: no desync, and the next turn goes on with the same child", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	await cleanTurn(bridge, children, 1, request([user("hi")]), "one");
	children[0]!.emitFrame({ type: "system", subtype: "thinking_tokens" });
	await new Promise((r) => setTimeout(r, 50));
	const again = collect(bridge.runTurn(request([user("hi"), assistantText("one"), user("again")])));
	const until = Date.now() + 2000;
	while (promptsOf(children[0]!).length < 2 && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
	for (const f of finalTextFrames("two")) children[0]!.emitFrame(f);
	assert.equal(answerOf(await within(again, 2000, "the next turn")), "two");
	assert.equal(children.length, 1);
	assert.deepEqual(debug.filter((e) => e.event === "frame-dropped" || e.event === "desynced"), []);
	await bridge.disposeAll();
});

test("a frame that arrives with no turn open is logged and restarts the child next turn", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	await collectAfter(bridge.runTurn(request([user("hi")])), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	const cli = children[0]!;
	cli.emitFrame({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "late" } } });
	const until = Date.now() + 1000;
	while (!debug.some((e) => e.event === "frame-dropped") && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
	assert.deepEqual(debug.find((e) => e.event === "frame-dropped")?.frame, "content_block_delta[0]");

	await collectAfter(bridge.runTurn(request([user("hi"), user("again")])), async () => {
		const next = await child(children, 2);
		await next.waitFor((f) => f.request?.subtype === "initialize");
		await next.handshake();
		next.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.equal(children.length, 2);
	await bridge.disposeAll();
});

test("an interrupted turn winding down is not a desync: the child is reused once it settles", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const controller = new AbortController();
	const [aborted] = await Promise.all([
		piMessage(bridge, [user("long job")], controller.signal),
		(async () => {
			const cli = await child(children, 1);
			await cli.waitFor((f) => f.request?.subtype === "initialize");
			await cli.handshake();
			cli.emitFrame({ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 5, output_tokens: 0 } } } });
			cli.emitFrame({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
			await cli.waitFor((f) => f.type === "user");
			await new Promise((r) => setTimeout(r, 20));
			controller.abort();
		})(),
	]);
	assert.equal(aborted.stopReason, "aborted");
	const cli = children[0]!;
	await cli.waitFor((f) => f.request?.subtype === "interrupt");
	// What the CLI still says before its result is the interrupt settling.
	// The first frame still reaches the abandoned turn (its drain was waiting
	// on it); the result arrives after pi let go of the turn entirely.
	cli.emitFrame({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "work" } } });
	await new Promise((r) => setTimeout(r, 20));
	cli.emitFrame({ type: "result", subtype: "error_during_execution", is_error: true, terminal_reason: "aborted_tools" });
	const until = Date.now() + 1000;
	while (!debug.some((e) => e.event === "frame-dropped") && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
	assert.deepEqual(debug.find((e) => e.event === "frame-dropped"), { event: "frame-dropped", session: "pi-session-1", frame: "result", settling: true });
	assert.ok(!debug.some((e) => e.event === "desynced"), JSON.stringify(debug));

	const [next] = await Promise.all([
		piMessage(bridge, [user("long job"), user("never mind")]),
		(async () => {
			await cli.waitFor((f) => f.type === "user" && f.message.content[0]?.text === "never mind");
			for (const frame of finalTextFrames("Stopped.")) cli.emitFrame(frame);
		})(),
	]);
	assert.equal(next.stopReason, "stop", next.errorMessage);
	assert.equal(children.length, 1, "an abort must not cost a restart");
	await bridge.disposeAll();
});

test("a turn aborted during a restart sends the new child nothing, and the next turn restarts it", { timeout: 8000 }, async () => {
	const { bridge, children } = harness({ manualInitialize: true });
	const controller = new AbortController();
	const frames = await collectAfter(bridge.runTurn(request([user("hi")]), controller.signal), async () => {
		const cli = await child(children, 1);
		const init = await cli.waitFor((f) => f.request?.subtype === "initialize");
		controller.abort();
		cli.emitFrame({ type: "control_response", response: { subtype: "success", request_id: init.request_id } });
	});
	assert.deepEqual(frames, []);
	await new Promise((r) => setTimeout(r, 20));
	assert.ok(!children[0]!.sent.some((f) => f.type === "user"), "the aborted turn's history reached the child with no turn to hear it");

	// Otherwise this clean append would be sent as-is to a child that never
	// received "hi".
	await collectAfter(bridge.runTurn(request([user("hi"), user("again")])), async () => {
		const cli = await child(children, 2);
		const init = await cli.waitFor((f) => f.request?.subtype === "initialize");
		cli.emitFrame({ type: "control_response", response: { subtype: "success", request_id: init.request_id } });
		const folded = await cli.waitFor((f) => f.type === "user");
		assert.match(folded.message.content[0].text, /## User\nhi/);
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.equal(children.length, 2);
	await bridge.disposeAll();
});

test("pi's tools make no read-only claim: the bridge copes with serial dispatch instead", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	await collectAfter(bridge.runTurn(request([user("hi")])), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		const [, , list] = await cli.handshake();
		for (const tool of list!.response.response.mcp_response.result.tools) assert.equal(tool.annotations, undefined);
		assert.equal(cli.env.CLAUDE_CODE_MAX_TOOL_USE_CONCURRENCY, undefined);
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	await bridge.disposeAll();
});

// ---------------------------------------------------------------------------
// Cleanup
// ---------------------------------------------------------------------------

test("disposeSession and disposeAll leave no live children", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	let expected = 0;
	for (const id of ["s1", "s2"]) {
		expected += 1;
		const index = expected;
		await collectAfter(bridge.runTurn(request([user("hi")], { sessionId: id })), async () => {
			const cli = await child(children, index);
			await cli.waitFor((f) => f.request?.subtype === "initialize");
			await cli.handshake();
			cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
		});
	}
	assert.equal(children.length, 2, "one child per pi session");

	await bridge.disposeSession("s1");
	assert.ok(children[0]!.killed || children[0]!.stdin.writableEnded);

	await bridge.disposeAll();
	for (const cli of children) assert.ok(cli.killed || cli.stdin.writableEnded, "every child was shut down");
});

// ---------------------------------------------------------------------------

/** Start consuming a turn, run `drive` to feed the fake, then await the frames. */
async function collectAfter(frames: AsyncIterable<ClaudeFrame>, drive: () => Promise<void>): Promise<ClaudeFrame[]> {
	const collecting = collect(frames);
	await drive();
	return collecting;
}

test("the process-global bridge hooks only `exit`, never SIGINT/SIGTERM, and exit kills children synchronously", async () => {
	await resetSessionBridge();
	const sigint = process.listenerCount("SIGINT");
	const sigterm = process.listenerCount("SIGTERM");
	const exits = process.listenerCount("exit");
	const bridge = getSessionBridge();
	assert.equal(getSessionBridge(), bridge, "one registry per process");
	assert.equal(process.listenerCount("SIGINT"), sigint, "a SIGINT listener would disable Node's default exit");
	assert.equal(process.listenerCount("SIGTERM"), sigterm);
	assert.equal(process.listenerCount("exit"), exits + 1);
	// killAllNow is synchronous and safe with no live children.
	bridge.killAllNow();
	await resetSessionBridge();
});

// ---------------------------------------------------------------------------
// Session cwd
// ---------------------------------------------------------------------------

test("the child is spawned in the pi session's cwd, not the host process's", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	bridge.setSessionCwd("pi-session-1", "/tmp/session-one");
	await collectAfter(bridge.runTurn(request([user("hi")])), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.equal(children[0]!.cwd, "/tmp/session-one");
	assert.notEqual(children[0]!.cwd, process.cwd());
	await bridge.disposeAll();
});

test("each pi session's child gets its own cwd", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	bridge.setSessionCwd("s1", "/tmp/one");
	bridge.setSessionCwd("s2", "/tmp/two");
	let n = 0;
	for (const id of ["s1", "s2"]) {
		n += 1;
		const index = n;
		await collectAfter(bridge.runTurn(request([user("hi")], { sessionId: id })), async () => {
			const cli = await child(children, index);
			await cli.waitFor((f) => f.request?.subtype === "initialize");
			await cli.handshake();
			cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
		});
	}
	assert.deepEqual(children.map((c) => c.cwd), ["/tmp/one", "/tmp/two"]);
	await bridge.disposeAll();
});

test("a cwd change restarts the child, like a model change", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	bridge.setSessionCwd("pi-session-1", "/tmp/before");
	const first = [user("hi")];
	await collectAfter(bridge.runTurn(request(first)), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});

	// A cwd is fixed at spawn, so the only honest response is a new child.
	bridge.setSessionCwd("pi-session-1", "/tmp/after");
	await collectAfter(bridge.runTurn(request([...first, user("again")])), async () => {
		const cli = await child(children, 2);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});

	assert.equal(children.length, 2, "a cwd change must restart the child");
	assert.equal(children[1]!.cwd, "/tmp/after");
	await bridge.disposeAll();
});

test("a system prompt differing only in its untagged lead-in restarts the child: the strip is the stream's job", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const finish = async (n: number) => {
		const cli = await child(children, n);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	};
	const sections = "<tools>\n- read\n</tools>\n\n<cwd>\n/x\n</cwd>";
	const first = [user("hi")];
	await collectAfter(bridge.runTurn(request(first, { systemPrompt: `You are pi.\n\n${sections}` })), () => finish(1));
	await collectAfter(bridge.runTurn(request([...first, user("again")], { systemPrompt: `You are sova.\n\n${sections}` })), () => finish(2));
	assert.equal(children.length, 2, "the bridge hashes the prompt it is given, lead-in included");
	await bridge.disposeAll();
});

/**
 * A minor-mode toggle, both ways pi could deliver it, through stream.ts (collapse, lead-in strip,
 * turnMeta): as the mode extension's hidden note (a custom message, a user message to the provider)
 * the collapsed prompt is unchanged and the child carries on; as a patch of the `mode` section, the
 * way it was delivered before, the collapsed prompt changes and the child restarts with the whole
 * history folded, uncached.
 */
test("a minor-mode toggle sent as a note keeps the child; the same toggle as a mode-section patch restarts it", { timeout: 8000 }, async () => {
	const [initial] = normalizeContext({ systemPrompt: "", tools, messages: [] }).messages;
	const head = { ...initial, content: "", sections: { preamble: "You are pi.", cwd: "<cwd>\n/x\n</cwd>", mode: "<mode>\n# Minor mode: spec\n</mode>" } } as Message;
	const reply = (text: string) => ({ role: "assistant", content: [{ type: "text", text }], api: "claude-code-cli", provider: "claude-code-cli", model: "sonnet", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: 2 }) as Message;
	const turn = async (bridge: SessionBridge, messages: Message[]) => {
		const events: AssistantMessageEvent[] = [];
		// Messages already normalized (a head with its sections), as pi hands them over: only the brand is missing.
		for await (const event of streamClaudeCode(bridge, piModel(), { messages } as TranscriptContext, { sessionId: "pi-session-1" })) events.push(event);
		assert.equal(events.at(-1)!.type, "done");
	};
	const answer = async (children: FakeClaude[], n: number, text: string, fresh: boolean) => {
		const cli = await child(children, n);
		if (fresh) {
			await cli.waitFor((f) => f.request?.subtype === "initialize");
			await cli.handshake();
		}
		await cli.waitFor((f) => f.type === "user" && JSON.stringify(f.message.content).includes(text));
		for (const frame of finalTextFrames("ok")) cli.emitFrame(frame as Record<string, unknown>);
	};
	const first = [head, user("one"), reply("ok")];
	const note = "Mode change: the user turned the vis minor mode on. Its instructions follow";

	const kept = harness();
	await Promise.all([turn(kept.bridge, [head, user("one")]), answer(kept.children, 1, "one", true)]);
	await Promise.all([turn(kept.bridge, [...first, user("two"), user(`${note}\n\n# Minor mode: vis`)]), answer(kept.children, 1, note, false)]);
	assert.equal(kept.children.length, 1, "a note is an append: the same child, its prompt cache intact");
	const sent = kept.children[0]!.sent.filter((f) => f.type === "user").at(-1)!;
	assert.equal(sent.message.content[0].text, `two\n\n${note}\n\n# Minor mode: vis`, "the prompt and the note reach the CLI as one user message");
	await kept.bridge.disposeAll();

	const patched = harness();
	const patch = { role: "system", content: "", sections: { mode: "<mode>\n# Minor mode: spec\n\n# Minor mode: vis\n</mode>" }, timestamp: 3 } as Message;
	await Promise.all([turn(patched.bridge, [head, user("one")]), answer(patched.children, 1, "one", true)]);
	await Promise.all([turn(patched.bridge, [...first, patch, user("two")]), answer(patched.children, 2, "two", true)]);
	assert.equal(patched.children.length, 2, "a changed mode section changes the collapsed prompt: the child restarts");
	const init = patched.children[1]!.sent.find((f) => f.request?.subtype === "initialize")!;
	assert.match(init.request.systemPrompt.join(""), /# Minor mode: vis/, "the new child's system prompt carries the patched section");
	await patched.bridge.disposeAll();
});

// ---------------------------------------------------------------------------
// Compaction
// ---------------------------------------------------------------------------

/**
 * What pi's compaction actually sends, from `buildSummarizationContext` in
 * 0.86.1: its own summarization system prompt, NO tools, and a single user
 * message holding the transcript to summarize. It is not an extension of the
 * conversation, so it cannot reuse the conversation's child.
 */
// ---------------------------------------------------------------------------
// Fold budget, tail-preserving clip, CLI tool names
// ---------------------------------------------------------------------------

function assistantText(text: string): Message {
	return {
		role: "assistant", content: [{ type: "text", text }],
		api: "anthropic-messages", provider: "anthropic", model: "sonnet",
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
		stopReason: "stop", timestamp: 2,
	} as Message;
}

/** `pairs` user/assistant exchanges of about `size` characters each, numbered from 1. */
function longHistory(pairs: number, size: number): Message[] {
	const out: Message[] = [];
	for (let n = 1; n <= pairs; n++) {
		out.push(user(`QUESTION-${n} ${"q".repeat(size)}`));
		out.push(assistantText(`ANSWER-${n} ${"a".repeat(size)}`));
	}
	return out;
}

const bodyOf = (text: string) => text.slice(text.indexOf("\n\n") + 2, text.indexOf("\n</conversation-history>"));

test("the fold budget scales with the context window: 1M gets a bigger cap than 200K", () => {
	const small = foldBudgetChars({ contextWindow: 200_000, maxTokens: 64_000 });
	const large = foldBudgetChars({ contextWindow: 1_000_000, maxTokens: 64_000 });
	assert.equal(FOLD_CHARS_PER_TOKEN, 2.2, "measured live: 524,682 fold chars cost 231,491 input tokens");
	// (200_000 - 16_384 reserve - 4_000 overhead - 64_000 output) * 0.85 tokens * 2.2 chars.
	assert.equal(small, Math.floor((200_000 - 16_384 - 4_000 - 64_000) * 0.85 * 2.2));
	assert.equal(small, 216_201);
	assert.equal(large, Math.floor((1_000_000 - 16_384 - 4_000 - 64_000) * 0.85 * 2.2));
	assert.equal(large, 1_712_201);
	assert.ok(large < MAX_FOLD_CHARS, "at 2.2 chars/token the 1M window, not the line ceiling, sets the cap");
	assert.ok(small > MIN_FOLD_CHARS && small < large);
	// What shares the window comes off the fold, at the same density.
	const prompt = "p".repeat(22_000);
	assert.equal(foldBudgetChars({ contextWindow: 200_000, maxTokens: 64_000, systemPrompt: prompt }), Math.floor((200_000 - 16_384 - 4_000 - 10_000 - 64_000) * 0.85 * 2.2));
	// The ceiling still binds for a window past it.
	assert.equal(foldBudgetChars({ contextWindow: 2_000_000, maxTokens: 64_000 }), MAX_FOLD_CHARS);
	assert.ok(foldBudgetChars({ contextWindow: 200_000, maxTokens: 64_000, tools }) < small);
	// No window: the fixed cap. A tiny window: the floor.
	assert.equal(foldBudgetChars({}), LIMITS.maxFoldedChars);
	assert.equal(foldBudgetChars({}, 1234), 1234);
	assert.equal(foldBudgetChars({ contextWindow: 50_000, maxTokens: 64_000 }), MIN_FOLD_CHARS);
});

test("an over-budget fold drops the oldest messages, keeps the newest and the task, and says so at the head", () => {
	const history = [...longHistory(40, 1_000), user("LATEST please finish")];
	const folded = foldHistory(history, LIMITS, "restarted", 20_000);
	const body = bodyOf(folded.text);
	assert.ok(folded.omitted > 0);
	assert.match(body, new RegExp(`^\\[${folded.omitted} earlier message\\(s\\) omitted to fit the context window\\]\n\n## User\nQUESTION-1 `), "marker first, then the task");
	assert.ok(body.endsWith("## User\nLATEST please finish"), "the newest message is last and whole");
	assert.ok(body.includes("ANSWER-40 "), "the newest exchange survives");
	assert.ok(!body.includes("ANSWER-1 ") && !body.includes("QUESTION-2 "), "the oldest go first");
	assert.match(body, /\n\n\[… \d+ message\(s\) omitted here …\]\n\n/, "the gap after the task is marked");
	assert.ok(folded.text.startsWith(`<conversation-history>\n${RESTARTED_HEADER} The conversation is longer than fits: its oldest messages are left out`), "the framing says so too");
	assert.ok(body.length <= 20_000, `${body.length}`);
	// Kept messages are contiguous from the end: nothing newer than a dropped one is missing.
	const kept = [...body.matchAll(/(?:QUESTION|ANSWER)-(\d+) /g)].map((m) => Number(m[1]));
	const tail = kept.slice(2); // after QUESTION-1 and ... its gap
	assert.deepEqual(tail, [...tail].sort((a, b) => a - b));
	assert.equal(tail.at(-1), 40);
	assert.equal(folded.omitted, history.length - (kept.length + 1));
});

test("a clipped fold never splits a message, and keeps the last user message even when it alone is over budget", () => {
	const huge = `LAST ${"z".repeat(30_000)}`;
	const folded = foldHistory([...longHistory(5, 1_000), user(huge)], LIMITS, "restarted", 10_000);
	const body = bodyOf(folded.text);
	assert.ok(body.startsWith("[10 earlier message(s) omitted to fit the context window]\n\n"), body.slice(0, 80));
	assert.ok(body.endsWith(`## User\n${huge}`));
	assert.ok(!body.includes("[truncated]"));
});

test("a task statement too big for a quarter of the budget is dropped like any old message", () => {
	const history = [user(`TASK ${"t".repeat(8_000)}`), ...longHistory(20, 500).slice(1), user("LATEST")];
	const body = bodyOf(foldHistory(history, LIMITS, "restarted", 12_000).text);
	assert.ok(!body.includes("TASK "));
	assert.match(body, /^\[\d+ earlier message\(s\) omitted to fit the context window\]\n\n## (User|Assistant)\n/);
	assert.ok(!body.includes("omitted here"), "one leading gap, one marker");
});

test("a fold within budget is unchanged: no marker, nothing omitted", () => {
	const history = longHistory(3, 100);
	const folded = foldHistory(history, LIMITS, "restarted", 1_000_000);
	assert.equal(folded.omitted, 0);
	assert.ok(!folded.text.includes("omitted to fit") && !folded.text.includes("omitted here"));
	assert.equal(foldHistory(history, LIMITS).text, folded.text);
	assert.equal(foldSizeEstimate(history), folded.text.length);
});

test("images of dropped messages are dropped with them; kept ones stay in order", () => {
	const image = (data: string): Message => ({ role: "user", content: [{ type: "text", text: `img ${data} ${"i".repeat(3_000)}` }, { type: "image", data, mimeType: "image/png" }], timestamp: 1 });
	const history = [image("OLD"), ...longHistory(10, 1_000), image("NEW")];
	const folded = foldHistory(history, LIMITS, "restarted", 8_000);
	assert.deepEqual(folded.images.map((i) => i.data), ["NEW"]);
});

/** A `read` of `path` that returned one image, as its call and its result. */
function readImage(id: string, path: string, data: string): Message[] {
	return [
		assistantWithCall(id, "read", { path }),
		{ role: "toolResult", toolCallId: id, toolName: "read", content: [{ type: "text", text: "Read image file [image/png]" }, { type: "image", data, mimeType: "image/png" }], isError: false, timestamp: 3 } as Message,
	];
}
const imageData = (tag: string, size: number) => `${tag}${"A".repeat(size - tag.length)}`;
/** Bytes one image adds to the stdin line: its Anthropic block and a comma. */
const imageCost = (data: string) => Buffer.byteLength(JSON.stringify({ type: "image", source: { type: "base64", media_type: "image/png", data } })) + 1;
/** Bytes of the stdin line for a fold, as the transport counts them. */
const lineOf = (folded: { text: string; images: { data: string; mimeType: string }[] }) => Buffer.byteLength(JSON.stringify({
	type: "user", message: { role: "user", content: [{ type: "text", text: folded.text }, ...folded.images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mimeType, data: i.data } }))] },
})) + 1;

test("a resend with 21 screenshots over the 4 MiB line keeps the newest and the new message's image, and fits", () => {
	// The real failure: 21 read screenshots (4.18 MB of base64) plus ~112K characters of text made a 4,409,161-byte line.
	const history: Message[] = [user(`TASK ${"t".repeat(2_000)}`)];
	for (let i = 0; i < 20; i++) history.push(...readImage(`toolu_${i}`, `/shots/${i}.png`, imageData(`SHOT-${i}-`, 199_000)), assistantWithCall(`toolu_x${i}`, "bash", { command: "x".repeat(5_000) }));
	history.push({ role: "user", content: [{ type: "text", text: "and this one?" }, { type: "image", data: imageData("USER-", 199_000), mimeType: "image/png" }], timestamp: 9 });
	const all = foldHistory(history, LIMITS, "restarted", MAX_FOLD_CHARS, Number.POSITIVE_INFINITY);
	assert.ok(lineOf(all) > LIMITS.maxLineBytes, `the unbudgeted fold is over the line: ${lineOf(all)}`);
	const folded = foldHistory(history, LIMITS, "restarted", MAX_FOLD_CHARS);
	assert.equal(folded.overflow, undefined);
	assert.equal(folded.bytes, lineOf(folded));
	assert.ok(folded.bytes! <= LIMITS.maxLineBytes - FOLD_LINE_HEADROOM, `${folded.bytes}`);
	assert.equal(folded.images.at(-1)!.data.slice(0, 5), "USER-", "the new message's image is kept, last");
	const kept = folded.images.slice(0, -1).map((i) => Number(/^SHOT-(\d+)-/.exec(i.data)![1]));
	assert.ok(kept.length >= 15, `${kept.length}`);
	assert.deepEqual(kept, Array.from({ length: kept.length }, (_, n) => 20 - kept.length + n), "the newest screenshots, in order");
	assert.equal(folded.imagesDropped, 20 - kept.length);
	for (let i = 0; i < 20; i++) {
		const placeholder = `[image omitted to fit the resend: read of /shots/${i}.png]`;
		const result = new RegExp(`\\(id toolu_${i}\\) returned\\nRead image file \\[image/png\\]\\n(.*)`).exec(folded.text)![1];
		assert.equal(result, kept.includes(i) ? "[1 image(s) returned by this tool, included below]" : placeholder, `result ${i}`);
	}
	assert.match(folded.text, /## User\nand this one\?\n\[1 image\(s\) attached to this message, included below\]/);
});

test("a dropped image with no known origin gets the generic placeholder, and a mixed note counts only what is kept", () => {
	const limits = { ...LIMITS, maxLineBytes: FOLD_LINE_HEADROOM + 40_000 };
	const history: Message[] = [
		{ role: "user", content: [{ type: "text", text: "old" }, { type: "image", data: imageData("OLD-", 30_000), mimeType: "image/png" }], timestamp: 1 },
		{ role: "toolResult", toolCallId: "toolu_orphan", toolName: "screenshot", content: [
			{ type: "text", text: "two" }, { type: "image", data: imageData("A-", 10_000), mimeType: "image/png" }, { type: "image", data: imageData("B-", 10_000), mimeType: "image/png" },
		], isError: false, timestamp: 3 } as Message,
		user("now"),
	];
	const folded = foldHistory(history, limits);
	assert.deepEqual(folded.images.map((i) => i.data.slice(0, 2)), ["A-", "B-"]);
	assert.match(folded.text, /## User\nold\n\[image omitted to fit the resend\]\n\n/);
	assert.match(folded.text, /returned\ntwo\n\[2 image\(s\) returned by this tool, included below\]/);
	// Tighter: the newer of the two stays, the older becomes a placeholder beside a note of one.
	const tight = foldHistory(history, { ...limits, maxLineBytes: FOLD_LINE_HEADROOM + 13_000 });
	assert.deepEqual(tight.images.map((i) => i.data.slice(0, 2)), ["B-"]);
	assert.match(tight.text, /returned\ntwo\n\[image omitted to fit the resend\]\n\[1 image\(s\) returned by this tool, included below\]/);
	assert.equal(tight.imagesDropped, 2);
});

test("the current message's images are never dropped, whether it is the last user message or a tool result", () => {
	const limits = { ...LIMITS, maxLineBytes: FOLD_LINE_HEADROOM + 100_000 };
	const older = [...readImage("toolu_1", "/a.png", imageData("OLDER-", 20_000)), ...readImage("toolu_2", "/b.png", imageData("NEWER-", 20_000))];
	const mine = { role: "user", content: [{ type: "text", text: "look" }, ...[1, 2, 3].map((n) => ({ type: "image", data: imageData(`MINE-${n}-`, 30_000), mimeType: "image/png" }))], timestamp: 9 } as Message;
	const folded = foldHistory([user("go"), ...older, mine], limits);
	assert.deepEqual(folded.images.map((i) => i.data.slice(0, 7)), ["MINE-1-", "MINE-2-", "MINE-3-"], "all three kept though they leave no room");
	assert.equal(folded.imagesDropped, 2);
	assert.equal(folded.overflow, undefined, "they fit, so nothing fails");
	assert.match(folded.text, /\[image omitted to fit the resend: read of \/a\.png\][\s\S]*\[image omitted to fit the resend: read of \/b\.png\]/);
	// A restart mid-loop delivers a tool result: its image is current, and so is the last user message's.
	const [call, result] = readImage("toolu_3", "/c.png", imageData("RESULT-", 30_000));
	const midLoop = foldHistory([user("go"), ...older, mine, call!, result!], { ...LIMITS, maxLineBytes: FOLD_LINE_HEADROOM + 60_000 });
	assert.deepEqual(midLoop.images.map((i) => i.data.slice(0, 7)), ["MINE-1-", "MINE-2-", "MINE-3-", "RESULT-"]);
	assert.equal(midLoop.imagesDropped, 2);
});

test("the current message's images alone over the line fail with an error that says so", () => {
	const limits = { ...LIMITS, maxLineBytes: FOLD_LINE_HEADROOM + 50_000 };
	const mine = { role: "user", content: [{ type: "text", text: "look" }, ...[1, 2].map((n) => ({ type: "image", data: imageData(`MINE-${n}-`, 60_000), mimeType: "image/png" }))], timestamp: 9 } as Message;
	const restarted = foldHistory([user("go"), ...readImage("toolu_1", "/a.png", imageData("OLD-", 1_000)), mine], limits);
	assert.equal(restarted.imagesDropped, 1, "everything droppable went first");
	assert.match(restarted.overflow ?? "", /^Claude Code cannot take this request: the current message's 2 image\(s\) are \d+ bytes, too many for the 115536-byte limit for one stdin line/);
	const first = foldHistory([mine], limits, "first");
	assert.deepEqual(first.images.map((i) => i.data.slice(0, 7)), ["MINE-1-", "MINE-2-"]);
	assert.match(first.overflow ?? "", /the current message's 2 image\(s\)/);
	// Text over the line alone is not the images' fault: the transport's generic refusal stands.
	assert.equal(foldHistory([mine], { ...limits, maxLineBytes: 10 }, "first").overflow, undefined);
	// A first message that fits is sent as-is, images and all.
	const fits = foldHistory([mine], { ...LIMITS }, "first");
	assert.equal(fits.overflow, undefined);
	assert.equal(fits.text, "look\n[2 image(s) attached to this message, included below]");
	assert.equal(fits.imagesDropped, 0);
});

test("when escaped placeholders push the measured line over, older images go until it fits", () => {
	// Backslashes double in JSON, so each placeholder costs twice its characters, and the
	// image budget was set before any placeholder was written.
	const path = `C:${"\\".repeat(3_000)}shot.png`;
	const history: Message[] = [user("go")];
	for (let i = 0; i < 12; i++) history.push(...readImage(`toolu_${i}`, `${path}${i}`, imageData(`IMG-${i}-`, 20_000)));
	history.push(user("now"));
	const cost = imageCost(imageData("IMG-0-", 20_000));
	const text = foldHistory(history, LIMITS, "restarted", LIMITS.maxFoldedChars, Number.POSITIVE_INFINITY).text;
	const textLine = lineOf({ text, images: [] });
	// Room for exactly 5 images by the text-first estimate.
	const maxLineBytes = FOLD_LINE_HEADROOM + textLine + 5 * cost + 1_000;
	const folded = foldHistory(history, { ...LIMITS, maxLineBytes });
	assert.ok(folded.imagesDropped > 7, `the estimate dropped 7; the measured line dropped ${folded.imagesDropped}`);
	assert.equal(folded.bytes, lineOf(folded));
	assert.ok(folded.bytes! <= maxLineBytes - FOLD_LINE_HEADROOM, `${folded.bytes} > ${maxLineBytes - FOLD_LINE_HEADROOM}`);
	const kept = folded.images.map((i) => Number(/^IMG-(\d+)-/.exec(i.data)![1]));
	assert.deepEqual(kept, Array.from({ length: kept.length }, (_, n) => 12 - kept.length + n), "still the newest");
	assert.equal(folded.overflow, undefined);
});

test("folded tool calls and results carry the CLI's full tool names, never doubled", () => {
	const folded = foldHistory([
		user("go"),
		assistantWithCall("toolu_1", "bash", { command: "ls" }),
		toolResult("toolu_1", "bash", "a.txt"),
		toolResult("toolu_2", "mcp__sova__agent_transcript", "report"),
	], LIMITS);
	assert.match(folded.text, /## Assistant tool call `mcp__sova__bash` \(id toolu_1\)/);
	assert.match(folded.text, /## Tool `mcp__sova__bash` \(id toolu_1\) returned\na\.txt/);
	assert.match(folded.text, /## Tool `mcp__sova__agent_transcript` \(id toolu_2\) returned\nreport/);
	assert.ok(!folded.text.includes("mcp__sova__mcp__sova__"));
	assert.ok(!/`(bash|read)`/.test(folded.text), "no bare pi name the CLI would refuse");
});

test("a restart sizes its fold from the request's context window", { timeout: 8000 }, async () => {
	// ~660K characters of history: over the 200K model's budget, under the 1M model's.
	const history = [...longHistory(300, 1_100), user("LATEST")];
	const sent: Record<string, string> = {};
	for (const [label, contextWindow] of [["200k", 200_000], ["1m", 1_000_000]] as const) {
		const { bridge, children } = harness();
		await collectAfter(bridge.runTurn(request(history, { contextWindow, maxTokens: 64_000, sessionId: `window-${label}` })), async () => {
			const cli = await child(children, 1);
			const frame = await cli.waitFor((f) => f.type === "user");
			sent[label] = frame.message.content[0].text;
			cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
		});
		await bridge.disposeAll();
	}
	const budget200k = foldBudgetChars({ contextWindow: 200_000, maxTokens: 64_000, tools });
	assert.match(sent["200k"]!, /\[\d+ earlier message\(s\) omitted to fit the context window\]/);
	assert.ok(bodyOf(sent["200k"]!).length <= budget200k);
	assert.ok(sent["200k"]!.includes("## User\nLATEST"));
	assert.ok(!sent["1m"]!.includes("omitted to fit"), "the 1M window takes the whole history");
	assert.ok(sent["1m"]!.includes("QUESTION-1 ") && sent["1m"]!.includes("## User\nLATEST"));
});

// ---------------------------------------------------------------------------
// Every new user message reaches the CLI
// ---------------------------------------------------------------------------

test("several user messages in one tail are all sent, in order, as one CLI message", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const m1 = [user("start")];
	await collectAfter(bridge.runTurn(request(m1)), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.type === "user");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	const cli = children[0]!;
	const before = cli.sent.filter((f) => f.type === "user").length;
	const m2 = [...m1, assistantText("ok"), user("FIRST queued"), user("SECOND queued"), user("THIRD queued")];
	await collectAfter(bridge.runTurn(request(m2)), async () => {
		await cli.waitFor((f) => f.type === "user" && JSON.stringify(f.message?.content).includes("THIRD"));
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	const users = cli.sent.filter((f) => f.type === "user").slice(before);
	assert.equal(users.length, 1, "one stream-json message, not a steer per message");
	assert.deepEqual(users[0]!.message.content, [{ type: "text", text: "FIRST queued\n\nSECOND queued\n\nTHIRD queued" }]);
	assert.equal(children.length, 1, "a clean append, no restart");
	await bridge.disposeAll();
});

test("steering messages queued behind a held call are all sent after its answer", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const m1 = [user("start")];
	await collectAfter(bridge.runTurn(request(m1)), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		for (const frame of toolUseFrames("toolu_1", "read", { path: "a.txt" })) cli.emitFrame(frame);
		cli.toolCall("read", { path: "a.txt" }, "held-1");
	});
	const cli = children[0]!;
	const image: Message = { role: "user", content: [{ type: "text", text: "and this" }, { type: "image", data: "BBBB", mimeType: "image/png" }], timestamp: 1 };
	const m2 = [...m1, assistantWithCall("toolu_1", "read", { path: "a.txt" }), toolResult("toolu_1", "read", "body"), user("one"), image];
	await collectAfter(bridge.runTurn(request(m2)), async () => {
		await cli.waitFor((f) => f.type === "user" && JSON.stringify(f.message?.content).includes("and this"));
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	const answerAt = cli.sent.findIndex((f) => f.response?.request_id === "held-1");
	const steers = cli.sent.map((f, i) => [f, i] as const).filter(([f]) => f.type === "user" && JSON.stringify(f.message?.content).includes("and this"));
	assert.equal(steers.length, 1);
	const [steer, steerAt] = steers[0]!;
	assert.ok(answerAt >= 0 && answerAt < steerAt);
	assert.deepEqual(steer.message.content, [
		{ type: "text", text: "one\n\nand this" },
		{ type: "image", source: { type: "base64", media_type: "image/png", data: "BBBB" } },
	]);
	await bridge.disposeAll();
});

// ---------------------------------------------------------------------------
// pi owns compaction
// ---------------------------------------------------------------------------

test("the child is launched with the CLI's auto-compact disabled, manual /compact left alone", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	await collectAfter(bridge.runTurn(request([user("hi")])), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.type === "user");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.equal(children[0]!.env.DISABLE_AUTO_COMPACT, "1");
	assert.equal(children[0]!.env.DISABLE_COMPACT, undefined);
	await bridge.disposeAll();
});

test("a compact_boundary from the child makes the next turn restart onto pi's transcript", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const m1 = [user("hi")];
	await collectAfter(bridge.runTurn(request(m1)), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.type === "user");
		cli.emitFrame({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "auto", pre_tokens: 1 } });
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.deepEqual(debug.map((d) => d.event), ["desynced"]);
	await collectAfter(bridge.runTurn(request([...m1, assistantText("ok"), user("next")])), async () => {
		const cli = await child(children, 2);
		const sent = await cli.waitFor((f) => f.type === "user");
		assert.match(sent.message.content[0].text, /^<conversation-history>\n/);
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.equal(children.length, 2);
	await bridge.disposeAll();
});

/** pi 0.87.1's summarization request: a fresh uuid session id, pi's summarizer prompt, no tools. */
function summaryRequest(text: string, sessionId = "0199b6e2-7c1a-7000-8000-000000000001"): ClaudeTurnRequest {
	return request([user(text)], { sessionId, systemPrompt: "You are a context summarization assistant.", tools: [] });
}

test("a compaction summary runs on its own child, which is disposed after; the conversation restarts once", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	bridge.setSessionCwd("pi-session-1", "/tmp/pi-bridge-test");
	const finish = async (n: number) => {
		const cli = await child(children, n);
		await cli.waitFor((f) => f.type === "user");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	};
	const conversation = [user("one"), assistantText("two")];
	await collectAfter(bridge.runTurn(request(conversation)), () => finish(1));

	const frames = await collectAfter(bridge.runTurn(summaryRequest("<conversation>…</conversation> Summarize.")), () => finish(2));
	assert.equal(frames.at(-1)?.type, "result");
	assert.equal(children.length, 2);
	// The summary's child was a first contact: its prompt went as-is.
	assert.equal(children[1]!.sent.find((f) => f.type === "user")!.message.content[0].text, "<conversation>…</conversation> Summarize.");
	const deadline = Date.now() + 2000;
	while (!children[1]!.exited && Date.now() < deadline) await new Promise((r) => setTimeout(r, 5));
	assert.ok(children[1]!.exited, "the summarizer child is disposed, not left idling until reaped");
	assert.ok(!children[0]!.exited, "the conversation's child is untouched");
	assert.deepEqual(bridge.activeSessionIds(), ["pi-session-1"]);

	await collectAfter(bridge.runTurn(request([user("<summary of the conversation>"), user("three")])), () => finish(3));
	assert.equal(children.length, 3, "resuming after compaction restarts once");
	await bridge.disposeAll();
});

test("a pi session's own tool-less turn is not mistaken for a one-shot request", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	bridge.setSessionCwd("pi-session-7", "/tmp/pi-bridge-test");
	await collectAfter(bridge.runTurn(request([user("hi")], { sessionId: "pi-session-7", tools: [] })), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.type === "user");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	await new Promise((r) => setTimeout(r, 50));
	assert.ok(!children[0]!.exited);
	assert.deepEqual(bridge.activeSessionIds(), ["pi-session-7"]);
	await bridge.disposeAll();
});

test("an oversized summary request fails loudly at once instead of hanging, and its child is disposed", { timeout: 8000 }, async () => {
	const { bridge, children } = harness({ limits: { maxLineBytes: 64 * 1024 } });
	const started = Date.now();
	const frames = await collect(bridge.runTurn(summaryRequest(`Summarize ${"x".repeat(100_000)}`)));
	assert.ok(Date.now() - started < 1_500, "no wait on a message the child never received");
	const last = frames.at(-1);
	assert.equal(last?.type, "result");
	assert.equal(last?.type === "result" && last.outcome, "error");
	assert.match(last?.type === "result" ? last.message ?? "" : "", /over the 65536-byte limit for one stdin line/);
	assert.ok(!children[0]!.sent.some((f) => f.type === "user"), "nothing partial was written");
	const deadline = Date.now() + 2000;
	while (!children[0]!.exited && Date.now() < deadline) await new Promise((r) => setTimeout(r, 5));
	assert.ok(children[0]!.exited);
	assert.deepEqual(bridge.activeSessionIds(), []);
	await bridge.disposeAll();
});

test("an oversized message fails the turn through stream.ts as an error pi reports, not a hang", { timeout: 8000 }, async () => {
	const { bridge } = harness({ limits: { maxLineBytes: 64 * 1024 } });
	const model = { ...providerModels().find((m) => m.id === "claude-sonnet-5-5")!, provider: "claude-code-cli", api: "claude-code-cli", baseUrl: "x" } as Model<Api>;
	const context = normalizeContext({ systemPrompt: "You are a context summarization assistant.", messages: [user(`Summarize ${"x".repeat(100_000)}`)] });
	const events: AssistantMessageEvent[] = [];
	for await (const event of streamClaudeCode(bridge, model, context, { sessionId: "0199b6e2-7c1a-7000-8000-000000000002" })) events.push(event);
	const last = events.at(-1);
	assert.equal(last?.type, "error");
	assert.match(last?.type === "error" ? last.error.errorMessage ?? "" : "", /stdin line/);
	await bridge.disposeAll();
});

test("a resend over the line drops old images and is sent; the current message's images alone over it fail at once", { timeout: 8000 }, async () => {
	const limits = { maxLineBytes: FOLD_LINE_HEADROOM + 100_000 };
	const history: Message[] = [user("go")];
	for (let i = 0; i < 20; i++) history.push(...readImage(`toolu_${i}`, `/shots/${i}.png`, imageData(`SHOT-${i}-`, 20_000)));
	history.push({ role: "user", content: [{ type: "text", text: "now" }, { type: "image", data: imageData("USER-", 20_000), mimeType: "image/png" }], timestamp: 9 });
	const { bridge, children } = harness({ limits });
	await collectAfter(bridge.runTurn(request(history)), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		const sent = await cli.waitFor((f) => f.type === "user");
		assert.ok(Buffer.byteLength(JSON.stringify(sent)) + 1 <= limits.maxLineBytes - FOLD_LINE_HEADROOM);
		const images = sent.message.content.filter((c: any) => c.type === "image").map((c: any) => c.source.data.slice(0, 8));
		assert.equal(images.at(-1), "USER-AAA");
		assert.ok(images.length > 1 && images.length < 21, `${images.length}`);
		assert.match(sent.message.content[0].text, /\[image omitted to fit the resend: read of \/shots\/0\.png\]/);
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	await bridge.disposeAll();

	const big = { role: "user", content: [{ type: "text", text: "look" }, { type: "image", data: imageData("BIG-", 170_000), mimeType: "image/png" }], timestamp: 9 } as Message;
	const { bridge: failing, children: failingChildren } = harness({ limits });
	const frames = await collectAfter(failing.runTurn(request([...history.slice(0, -1), big], { sessionId: "pi-session-big" })), async () => {
		const cli = await child(failingChildren, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
	});
	const last = frames.at(-1);
	assert.equal(last?.type === "result" && last.outcome, "error");
	assert.match(last?.type === "result" ? last.message ?? "" : "", /the current message's 1 image\(s\) are \d+ bytes, too many for the 165536-byte limit for one stdin line/);
	assert.ok(!failingChildren[0]!.sent.some((f) => f.type === "user"), "nothing was sent");
	await failing.disposeAll();
});

test("a request over the model's window fails at once with the sizes, not after an upload", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	// pi's summary input for one real 3 MB session: 549K characters, fine for [1m], never for a 200K model.
	const req = summaryRequest(`Summarize ${"x".repeat(549_000)}`);
	const frames = await collect(bridge.runTurn({ ...req, contextWindow: 200_000, maxTokens: 64_000 }));
	const last = frames.at(-1);
	assert.equal(last?.type === "result" && last.outcome, "error");
	// (549_010 message + 42 system prompt chars) / 2.2, rounded up.
	assert.match(last?.type === "result" ? last.message ?? "" : "", /its input is about 249570 tokens, which with 64000 for the reply exceeds sonnet's 200000-token context window/);
	assert.ok(!children[0]!.sent.some((f) => f.type === "user"), "nothing was sent");
	// The same request on a 1M window goes through whole, never shortened.
	const { bridge: large, children: largeChildren } = harness();
	await collectAfter(large.runTurn({ ...req, contextWindow: 1_000_000, maxTokens: 64_000 }), async () => {
		const cli = await child(largeChildren, 1);
		const sent = await cli.waitFor((f) => f.type === "user");
		assert.equal(sent.message.content[0].text, `Summarize ${"x".repeat(549_000)}`);
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	await bridge.disposeAll();
	await large.disposeAll();
});

test("the window pre-check refuses only what certainly cannot fit", () => {
	const at = { model: "sonnet", contextWindow: 200_000, maxTokens: 64_000, systemPrompt: "" };
	// Exactly the window less the reserve and the reply fits; one token more does not.
	const room = (200_000 - 16_384 - 64_000) * FOLD_CHARS_PER_TOKEN;
	assert.equal(windowOverflow(Math.floor(room), at), undefined);
	assert.match(windowOverflow(Math.floor(room) + 3, at) ?? "", /exceeds sonnet's 200000-token context window/);
	// The system prompt counts; no window, no verdict.
	assert.ok(windowOverflow(Math.floor(room) - 100, { ...at, systemPrompt: "s".repeat(1_000) }));
	assert.equal(windowOverflow(10_000_000, { model: "sonnet" }), undefined);
});

// ---------------------------------------------------------------------------
// Forking a parent's CLI session (fork-point.ts)
// ---------------------------------------------------------------------------

test("a fork point exists only for a live, idle child, and names the prefix it heard", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	assert.equal(bridge.forkPoint("pi-session-1"), undefined, "no child yet");
	await collectAfter(bridge.runTurn(request([user("one")])), async () => {
		const cli = await child(children, 1);
		await cli.handshake();
		await cli.waitFor((f) => f.type === "user");
		assert.equal(bridge.forkPoint("pi-session-1"), undefined, "mid-turn: the record ends in an open turn");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.deepEqual(bridge.forkPoint("pi-session-1"), {
		v: 1, claudeSessionId: claudeSessionId("pi-session-1"), messages: 1, prefix: transcriptFingerprint([user("one")])[0], cwd: "/tmp/pi-bridge-test",
	});
	await bridge.disposeAll();
	assert.equal(bridge.forkPoint("pi-session-1"), undefined, "gone with its child");
});

test("a forked session resumes the parent's CLI session and sends only the new user message", { timeout: 8000 }, async () => {
	const heard = [user("one"), assistantWithCall("toolu_1", "read", { path: "a" }), toolResult("toolu_1", "read", "body")];
	const fingerprints = transcriptFingerprint(heard);
	const forkFrom: ClaudeForkPoint = { v: 1, claudeSessionId: claudeSessionId("pi-parent"), messages: heard.length, prefix: fingerprints[fingerprints.length - 1]!, cwd: "/tmp/pi-bridge-test" };
	const { bridge, children } = harness({ forkFrom });
	// The parent's final reply came from the CLI after the prefix it heard: already in its record.
	const messages = [...heard, assistantText("the reply"), user("Explain this: vector clocks")];
	await collectAfter(bridge.runTurn(request(messages, { sessionId: "pi-child" })), async () => {
		const cli = await child(children, 1);
		assert.deepEqual(cli.argv.slice(cli.argv.indexOf("--resume"), cli.argv.indexOf("--resume") + 3), ["--resume", claudeSessionId("pi-parent"), "--fork-session"]);
		assert.equal(cli.argv[cli.argv.indexOf("--session-id") + 1], claudeSessionId("pi-child"), "the fork's record is named like any launch of this pi session");
		await cli.handshake();
		const sent = await cli.waitFor((f) => f.type === "user");
		assert.deepEqual(sent.message.content, [{ type: "text", text: "Explain this: vector clocks" }]);
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	// The next turn is an ordinary continuation of the forked child: no second resume.
	await collectAfter(bridge.runTurn(request([...messages, assistantText("done"), user("more")], { sessionId: "pi-child" })), async () => {
		const cli = children[0]!;
		await cli.waitFor((f) => f.type === "user" && f.message.content[0].text === "more");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.equal(children.length, 1);
	await bridge.disposeAll();
});

test("a fork seeded in the same process resumes its source only while the source's CLI is still at the seed", { timeout: 12000 }, async () => {
	const { bridge, children } = harness();
	await collectAfter(bridge.runTurn(request([user("one")])), async () => {
		const cli = await child(children, 1);
		await cli.handshake();
		await cli.waitFor((f) => f.type === "user");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	const point = bridge.forkPoint("pi-session-1")!;
	assert.ok(point);
	bridge.seedFork("pi-fork", point, "pi-session-1");
	bridge.seedFork("pi-late", point, "pi-session-1");
	// A one-shot request (compaction) never takes a seed, and another session never takes this one.
	const forkMessages = [user("one"), assistantText("ok"), user("explain")];
	await collectAfter(bridge.runTurn(request(forkMessages, { sessionId: "pi-fork" })), async () => {
		const cli = await child(children, 2);
		assert.deepEqual(cli.argv.slice(cli.argv.indexOf("--resume"), cli.argv.indexOf("--resume") + 3), ["--resume", claudeSessionId("pi-session-1"), "--fork-session"]);
		assert.equal(cli.argv[cli.argv.indexOf("--session-id") + 1], claudeSessionId("pi-fork"));
		await cli.handshake();
		const sent = await cli.waitFor((f) => f.type === "user");
		assert.deepEqual(sent.message.content, [{ type: "text", text: "explain" }], "only what is new to the resumed record");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	// The source moves on before the second fork's first turn: its record now holds a later turn,
	// so resuming it would hand the fork the source's future. The seed is refused: a fold.
	await collectAfter(bridge.runTurn(request([user("one"), assistantText("ok"), user("two")])), async () => {
		const cli = children[0]!;
		await cli.waitFor((f) => f.type === "user" && f.message.content[0].text === "two");
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	await collectAfter(bridge.runTurn(request(forkMessages, { sessionId: "pi-late" })), async () => {
		const cli = await child(children, 3);
		assert.equal(cli.argv.includes("--resume"), false);
		await cli.handshake();
		const sent = await cli.waitFor((f) => f.type === "user");
		assert.ok(sent.message.content[0].text.startsWith(`<conversation-history>\n${JOINED_HEADER}`));
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	await bridge.disposeAll();
});

test("a fork whose transcript does not start with the parent's heard prefix folds, as without a seed", { timeout: 8000 }, async () => {
	const forkFrom: ClaudeForkPoint = { v: 1, claudeSessionId: claudeSessionId("pi-parent"), messages: 1, prefix: transcriptFingerprint([user("something else")])[0]!, cwd: "/tmp/pi-bridge-test" };
	for (const seed of [forkFrom, { ...forkFrom, prefix: transcriptFingerprint([user("one")])[0]!, cwd: "/elsewhere" }]) {
		const { bridge, children } = harness({ forkFrom: seed });
		await collectAfter(bridge.runTurn(request([user("one"), assistantText("r"), user("explain")], { sessionId: "pi-child" })), async () => {
			const cli = await child(children, 1);
			assert.equal(cli.argv.includes("--resume"), false);
			await cli.handshake();
			const sent = await cli.waitFor((f) => f.type === "user");
			assert.ok(sent.message.content[0].text.startsWith(`<conversation-history>\n${JOINED_HEADER}`));
			cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
		});
		await bridge.disposeAll();
	}
});

test("a resume the CLI refuses falls back to a fold in the same turn", { timeout: 8000 }, async () => {
	const heard = [user("one")];
	const forkFrom: ClaudeForkPoint = { v: 1, claudeSessionId: claudeSessionId("pi-parent"), messages: 1, prefix: transcriptFingerprint(heard)[0]!, cwd: "/tmp/pi-bridge-test" };
	const { bridge, children } = harness({ forkFrom, refuseResume: true });
	const frames = bridge.runTurn(request([...heard, assistantText("r"), user("explain")], { sessionId: "pi-child" }));
	await collectAfter(frames, async () => {
		assert.ok((await child(children, 1)).argv.includes("--resume"));
		const cli = await child(children, 2);
		assert.equal(cli.argv.includes("--resume"), false);
		await cli.handshake();
		const sent = await cli.waitFor((f) => f.type === "user");
		assert.ok(sent.message.content[0].text.startsWith("<conversation-history>"));
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	await bridge.disposeAll();
});

// ---------------------------------------------------------------------------
// Tool calls whose arguments are not valid JSON (§app.claude-code-provider/invalid-tool-input)
// ---------------------------------------------------------------------------

/** One streamed CLI message of tool_use blocks, each with its raw input_json, ending in tool_use. */
function rawToolFrames(blocks: { id: string; name: string; json: string; asIs?: boolean }[], extra: (index: number) => unknown[] = () => []): unknown[] {
	return [
		{ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 10, output_tokens: 0 } } } },
		...blocks.flatMap((block, index) => [
			{ type: "stream_event", event: { type: "content_block_start", index, content_block: { type: "tool_use", id: block.id, name: block.asIs ? block.name : `mcp__sova__${block.name}`, input: {} } } },
			{ type: "stream_event", event: { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: block.json } } },
			{ type: "stream_event", event: { type: "content_block_stop", index } },
			...extra(index),
		]),
		{ type: "stream_event", event: { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { input_tokens: 10, output_tokens: 5 } } },
		{ type: "stream_event", event: { type: "message_stop" } },
	];
}

const BAD = "{\"command\":\"ls\"}]}";
const SECRET_BAD = "{\"command\":\"echo top-secret-value\"}]}";

/** The answer the CLI got for one held tools/call. */
async function mcpAnswer(cli: FakeClaude, requestId: string) {
	const frame = await cli.waitFor((f) => f.type === "control_response" && f.response?.request_id === requestId);
	return frame.response.response.mcp_response.result as { content: { type: string; text: string }[]; isError?: boolean };
}

async function started(children: FakeClaude[], n = 1): Promise<FakeClaude> {
	const cli = await child(children, n);
	await cli.waitFor((f) => f.request?.subtype === "initialize");
	await cli.handshake();
	return cli;
}

test("a rejected call and the CLI's retry: one pi message, the same child, no desync, and the turn completes", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const m1 = [user("record my answers")];
	const [first] = await Promise.all([
		piMessage(bridge, m1),
		(async () => { const cli = await started(children); for (const line of fixtureLines("invalid-tool-input-turn.ndjson")) cli.emitRaw(line); })(),
	]);
	assert.equal(first.stopReason, "toolUse", first.errorMessage);
	assert.deepEqual(first.content.flatMap((b) => b.type === "toolCall" ? [b.id] : []), ["toolu_IJ_GOOD"]);
	const cli = children[0]!;
	const good = first.content.find((b) => b.type === "toolCall")!;
	assert.ok(good.type === "toolCall");
	const [final] = await Promise.all([
		piMessage(bridge, [...m1, first as Message, toolResult(good.id, good.name, "recorded")]),
		(async () => {
			assert.deepEqual(await mcpAnswer(cli, "ij-align"), { content: [{ type: "text", text: "recorded" }] });
			for (const frame of finalTextFrames("Recorded.")) cli.emitFrame(frame);
		})(),
	]);
	assert.equal(final.stopReason, "stop", final.errorMessage);
	assert.equal(children.length, 1, "a rejected call must not restart the CLI");
	assert.ok(!debug.some((e) => e.event === "desynced"), JSON.stringify(debug));
	const rejected = debug.filter((e) => e.event === "tool-input-rejected");
	assert.equal(rejected.length, 1);
	assert.equal(rejected[0]!.tool, "align");
	assert.equal(rejected[0]!.id, "toolu_IJ_BAD");
	assert.ok(!JSON.stringify(debug).includes("Diagnostic only"), "the debug log kept argument text");

	// The child is in step: a clean append continues on it.
	const [third] = await Promise.all([
		piMessage(bridge, [...m1, first as Message, toolResult(good.id, good.name, "recorded"), final as Message, user("thanks")]),
		(async () => {
			await cli.waitFor((f) => f.type === "user" && f.message.content[0]?.text === "thanks");
			for (const frame of finalTextFrames("You're welcome.")) cli.emitFrame(frame);
		})(),
	]);
	assert.equal(third.stopReason, "stop", third.errorMessage);
	assert.equal(children.length, 1);
	await bridge.disposeAll();
});

test("a message with a valid and an invalid call: pi answers only the valid one, on the same child", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const m1 = [user("read and list")];
	const [first] = await Promise.all([
		piMessage(bridge, m1),
		(async () => {
			const cli = await started(children);
			const lines = rawToolFrames([{ id: "toolu_R", name: "read", json: "{\"path\":\"a.txt\"}" }, { id: "toolu_B", name: "bash", json: BAD }],
				// The CLI dispatches a valid call when its block ends, and never the rejected one.
				(index) => index === 0 ? [{ type: "control_request", request_id: "mx-read", request: { subtype: "mcp_message", server_name: "sova", message: { jsonrpc: "2.0", id: 31, method: "tools/call", params: { name: "read", arguments: { path: "a.txt" } } } } }] : []);
			for (const frame of lines) cli.emitFrame(frame);
		})(),
	]);
	assert.equal(first.stopReason, "toolUse", first.errorMessage);
	assert.deepEqual(first.content.map((b) => b.type === "toolCall" ? b.id : b.type), ["toolu_R"]);
	const cli = children[0]!;
	const [final] = await Promise.all([
		piMessage(bridge, [...m1, first as Message, toolResult("toolu_R", "read", "body")]),
		(async () => {
			assert.deepEqual(await mcpAnswer(cli, "mx-read"), { content: [{ type: "text", text: "body" }] });
			for (const frame of finalTextFrames("Read it; the listing failed.")) cli.emitFrame(frame);
		})(),
	]);
	assert.equal(final.stopReason, "stop", final.errorMessage);
	assert.equal(children.length, 1, "answering only the valid call must not count as a partial answer");
	assert.ok(!debug.some((e) => e.event === "desynced"), JSON.stringify(debug));
	await bridge.disposeAll();
});

test("a dispatched tools/call for a rejected call is failed at once and never reaches pi", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const [message] = await Promise.all([
		piMessage(bridge, [user("list")]),
		(async () => {
			const cli = await started(children);
			for (const frame of rawToolFrames([{ id: "toolu_B", name: "bash", json: SECRET_BAD }])) cli.emitFrame(frame);
			// A later whole-message frame names the rejected call: it stays rejected.
			cli.emitFrame({ type: "assistant", message: { content: [{ type: "tool_use", id: "toolu_B", name: "mcp__sova__bash", input: { command: "echo top-secret-value" } }], stop_reason: null } });
			// A CLI that accepted what pi rejected: its call must not run.
			cli.toolCall("bash", { command: "echo top-secret-value" }, "stray-bash");
			const answer = await mcpAnswer(cli, "stray-bash");
			assert.equal(answer.isError, true);
			assert.match(answer.content[0]!.text, /arguments were not valid JSON; nothing ran/);
			for (const frame of finalTextFrames("I'll stop here.")) cli.emitFrame(frame);
		})(),
	]);
	assert.equal(message.stopReason, "stop", message.errorMessage);
	assert.ok(!message.content.some((b) => b.type === "toolCall"), "a rejected call reached pi");
	assert.ok(debug.some((e) => e.event === "rejected-call-failed" && e.tool === "bash"));
	assert.ok(!JSON.stringify(debug).includes("top-secret-value"), "the debug log kept argument text");
	await bridge.disposeAll();
});

test("beside a rejected call of the same tool, only the valid call's exact arguments match it", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const [message] = await Promise.all([
		piMessage(bridge, [user("two listings")]),
		(async () => {
			const cli = await started(children);
			for (const frame of rawToolFrames([{ id: "toolu_OK", name: "bash", json: "{\"command\":\"pwd\"}" }, { id: "toolu_BAD", name: "bash", json: BAD }])) cli.emitFrame(frame);
			// Not the valid call's arguments: no name-only fallback may take the valid slot.
			cli.toolCall("bash", { command: "ls" }, "guess-bash");
			const answer = await mcpAnswer(cli, "guess-bash");
			assert.equal(answer.isError, true);
			cli.toolCall("bash", { command: "pwd" }, "ok-bash");
		})(),
	]);
	assert.equal(message.stopReason, "toolUse", message.errorMessage);
	assert.deepEqual(message.content.flatMap((b) => b.type === "toolCall" ? [[b.id, b.arguments]] : []), [["toolu_OK", { command: "pwd" }]]);
	const cli = children[0]!;
	const [final] = await Promise.all([
		piMessage(bridge, [user("two listings"), message as Message, toolResult("toolu_OK", "bash", "/tmp")]),
		(async () => {
			assert.deepEqual(await mcpAnswer(cli, "ok-bash"), { content: [{ type: "text", text: "/tmp" }] });
			for (const frame of finalTextFrames("Done.")) cli.emitFrame(frame);
		})(),
	]);
	assert.equal(final.stopReason, "stop", final.errorMessage);
	assert.equal(children.length, 1);
	await bridge.disposeAll();
});

test("three rejected-only messages in a row interrupt the CLI, fail the message, and the next turn restarts", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const [message] = await Promise.all([
		piMessage(bridge, [user("list")]),
		(async () => {
			const cli = await started(children);
			for (let n = 1; n <= 3; n++) for (const frame of rawToolFrames([{ id: `toolu_B${n}`, name: "bash", json: BAD }])) cli.emitFrame(frame);
			await cli.waitFor((f) => f.request?.subtype === "interrupt");
			// The interrupt's wind-down: the CLI's own aborted result reaches no turn, and that is expected.
			cli.emitFrame({ type: "result", subtype: "error_during_execution", is_error: true, terminal_reason: "aborted_streaming" });
		})(),
	]);
	assert.equal(message.stopReason, "error");
	assert.equal(message.errorMessage, "Claude sent invalid JSON arguments for tool \"bash\" 3 times in a row");
	assert.ok(!message.content.some((b) => b.type === "toolCall"));
	assert.equal(message.diagnostics?.filter((d) => d.type === "claude-code.invalid-tool-input").length, 3);
	assert.equal(debug.filter((e) => e.event === "desynced").length, 1, JSON.stringify(debug));

	await collectAfter(bridge.runTurn(request([user("list"), message as Message, user("try again")])), async () => {
		const cli = await started(children, 2);
		const folded = await cli.waitFor((f) => f.type === "user");
		assert.ok(folded.message.content[0].text.startsWith(`<conversation-history>\n${RESTARTED_HEADER}\n`));
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.equal(children.length, 2);
	await bridge.disposeAll();
});

// A tool call under a name the CLI has no tool for (a bare `bash`): the CLI answers it
// itself ("No such tool available") and asks the model again, as for invalid arguments.

test("a call under a bare tool name and the CLI's retry: pi runs only the retry, on the same child, no desync", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const m1 = [user("list")];
	const [first] = await Promise.all([
		piMessage(bridge, m1),
		(async () => {
			const cli = await started(children);
			// The model copied a bare name: the CLI never dispatches it.
			for (const frame of rawToolFrames([{ id: "toolu_BARE", name: "bash", json: "{\"command\":\"ls\"}", asIs: true }])) cli.emitFrame(frame);
			cli.emitFrame({ type: "assistant", message: { content: [{ type: "tool_use", id: "toolu_BARE", name: "bash", input: { command: "ls" } }], stop_reason: null } });
			// Its retry under the CLI's name, dispatched as every valid call is.
			for (const frame of rawToolFrames([{ id: "toolu_RETRY", name: "bash", json: "{\"command\":\"ls\"}" }])) cli.emitFrame(frame);
			cli.toolCall("bash", { command: "ls" }, "retry-bash");
		})(),
	]);
	assert.equal(first.stopReason, "toolUse", first.errorMessage);
	assert.deepEqual(first.content.flatMap((b) => b.type === "toolCall" ? [b.id] : []), ["toolu_RETRY"], "pi must not run the call the CLI answered itself");
	const cli = children[0]!;
	const [final] = await Promise.all([
		piMessage(bridge, [...m1, first as Message, toolResult("toolu_RETRY", "bash", "a.txt")]),
		(async () => {
			assert.deepEqual(await mcpAnswer(cli, "retry-bash"), { content: [{ type: "text", text: "a.txt" }] });
			for (const frame of finalTextFrames("One file.")) cli.emitFrame(frame);
		})(),
	]);
	assert.equal(final.stopReason, "stop", final.errorMessage);
	assert.equal(children.length, 1, "a bare tool name must not restart the CLI");
	assert.ok(!debug.some((e) => e.event === "desynced"), JSON.stringify(debug));
	assert.deepEqual(debug.filter((e) => e.event === "tool-name-rejected").map((e) => [e.tool, e.id]), [["bash", "toolu_BARE"]]);
	await bridge.disposeAll();
});

test("three messages in a row of bare tool names fail the message saying the tool is unknown", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const [message] = await Promise.all([
		piMessage(bridge, [user("status")]),
		(async () => {
			const cli = await started(children);
			for (let n = 1; n <= 3; n++) for (const frame of rawToolFrames([{ id: `toolu_P${n}`, name: "project_verbs", json: "{\"verb\":\"status\"}", asIs: true }])) cli.emitFrame(frame);
			await cli.waitFor((f) => f.request?.subtype === "interrupt");
			cli.emitFrame({ type: "result", subtype: "error_during_execution", is_error: true, terminal_reason: "aborted_streaming" });
		})(),
	]);
	assert.equal(message.stopReason, "error");
	assert.equal(message.errorMessage, "Claude called tool \"project_verbs\", which it does not have, 3 times in a row");
	assert.ok(!message.content.some((b) => b.type === "toolCall"));
	assert.equal(message.diagnostics?.filter((d) => d.type === "claude-code.invalid-tool-input" && d.details?.reason === "unknown-tool").length, 3);
	await bridge.disposeAll();
});

test("two rejected-only messages and then a valid retry stay under the bound", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const [message] = await Promise.all([
		piMessage(bridge, [user("list")]),
		(async () => {
			const cli = await started(children);
			for (let n = 1; n <= 2; n++) for (const frame of rawToolFrames([{ id: `toolu_B${n}`, name: "bash", json: BAD }])) cli.emitFrame(frame);
			for (const frame of rawToolFrames([{ id: "toolu_OK", name: "bash", json: "{\"command\":\"ls\"}" }])) cli.emitFrame(frame);
		})(),
	]);
	assert.equal(message.stopReason, "toolUse", message.errorMessage);
	assert.deepEqual(message.content.flatMap((b) => b.type === "toolCall" ? [b.id] : []), ["toolu_OK"]);
	assert.equal(children[0]!.sent.some((f) => f.request?.subtype === "interrupt"), false);
	await bridge.disposeAll();
});

test("an abort between a rejected attempt and its retry interrupts the CLI and leaves the child reusable", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const controller = new AbortController();
	const [message] = await Promise.all([
		piMessage(bridge, [user("list")], controller.signal),
		(async () => {
			const cli = await started(children);
			for (const frame of rawToolFrames([{ id: "toolu_B", name: "bash", json: BAD }])) cli.emitFrame(frame);
			await new Promise((resolve) => setTimeout(resolve, 20));
			controller.abort();
			await cli.waitFor((f) => f.request?.subtype === "interrupt");
			cli.emitFrame({ type: "result", subtype: "error_during_execution", is_error: true, terminal_reason: "aborted_streaming" });
		})(),
	]);
	assert.equal(message.stopReason, "aborted");
	assert.ok(!message.content.some((b) => b.type === "toolCall"));
	assert.ok(!debug.some((e) => e.event === "desynced"), JSON.stringify(debug));

	// The settled child takes the next prompt as a plain append: no restart, no fold.
	const cli = children[0]!;
	const [next] = await Promise.all([
		piMessage(bridge, [user("list"), message as Message, user("again")]),
		(async () => {
			const sent = await cli.waitFor((f) => f.type === "user" && f.message.content[0]?.text === "again");
			assert.ok(!sent.message.content[0].text.includes("<conversation-history>"));
			for (const frame of finalTextFrames("Listed.")) cli.emitFrame(frame);
		})(),
	]);
	assert.equal(next.stopReason, "stop", next.errorMessage);
	assert.deepEqual(next.content, [{ type: "text", text: "Listed." }]);
	assert.equal(children.length, 1, "the aborted turn's child must be reused");
	await bridge.disposeAll();
});

test("with no deltas, a non-object block-start input is rejected by the bridge too, and the retry carries on", { timeout: 8000 }, async () => {
	for (const value of [null, "a.txt", ["a.txt"]]) {
		const { bridge, children, debug } = harness();
		const [message] = await Promise.all([
			piMessage(bridge, [user("read it")]),
			(async () => {
				const cli = await started(children);
				cli.emitFrame({ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 5, output_tokens: 0 } } } });
				cli.emitFrame({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "toolu_START", name: "mcp__sova__read", input: value } } });
				cli.emitFrame({ type: "stream_event", event: { type: "content_block_stop", index: 0 } });
				cli.emitFrame({ type: "stream_event", event: { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { input_tokens: 5, output_tokens: 2 } } });
				cli.emitFrame({ type: "stream_event", event: { type: "message_stop" } });
				for (const frame of rawToolFrames([{ id: "toolu_OK", name: "read", json: "{\"path\":\"a.txt\"}" }])) cli.emitFrame(frame);
			})(),
		]);
		assert.equal(message.stopReason, "toolUse", `${JSON.stringify(value)}: ${message.errorMessage}`);
		assert.deepEqual(message.content.flatMap((b) => b.type === "toolCall" ? [b.id] : []), ["toolu_OK"], JSON.stringify(value));
		assert.ok(debug.some((e) => e.event === "tool-input-rejected" && e.id === "toolu_START"), JSON.stringify(debug));
		assert.ok(!debug.some((e) => e.event === "desynced"), JSON.stringify(debug));
		assert.equal(children.length, 1);
		await bridge.disposeAll();
	}
});

/** Whether the CLI got any answer to one held call yet (fail or result). */
const answered = (cli: FakeClaude, requestId: string) => cli.sent.some((f) => f.type === "control_response" && f.response?.request_id === requestId);
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

test("a tools/call held for a block before its stop, when pi then rejects the block, is failed, not orphaned", { timeout: 8000 }, async () => {
	const { bridge, children, debug } = harness();
	const [message] = await Promise.all([
		piMessage(bridge, [user("list")]),
		(async () => {
			const cli = await started(children);
			cli.emitFrame({ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 5, output_tokens: 0 } } } });
			cli.emitFrame({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "toolu_X", name: "mcp__sova__bash", input: {} } } });
			cli.emitFrame({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: BAD } } });
			// The CLI's own copy says it parsed, and it dispatches before the block's stop.
			cli.emitFrame({ type: "assistant", message: { content: [{ type: "tool_use", id: "toolu_X", name: "mcp__sova__bash", input: { command: "ls" } }], stop_reason: null } });
			cli.toolCall("bash", { command: "ls" }, "early-bash");
			await settle();
			assert.equal(answered(cli, "early-bash"), false, "held for the block, not yet judged");
			cli.emitFrame({ type: "stream_event", event: { type: "content_block_stop", index: 0 } });
			const answer = await mcpAnswer(cli, "early-bash");
			assert.equal(answer.isError, true);
			assert.match(answer.content[0]!.text, /arguments were not valid JSON; nothing ran/);
			cli.emitFrame({ type: "stream_event", event: { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { input_tokens: 5, output_tokens: 3 } } });
			cli.emitFrame({ type: "stream_event", event: { type: "message_stop" } });
			for (const frame of finalTextFrames("That failed; stopping.")) cli.emitFrame(frame);
		})(),
	]);
	assert.equal(message.stopReason, "stop", message.errorMessage);
	assert.ok(!message.content.some((b) => b.type === "toolCall"));
	assert.ok(debug.some((e) => e.event === "rejected-call-failed"), JSON.stringify(debug));
	assert.ok(!debug.some((e) => e.event === "desynced"), JSON.stringify(debug));
	await bridge.disposeAll();
});

test("after a rejected call, the same tool's next call dispatched before its stop waits for it and is held for pi", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const m1 = [user("list twice")];
	const [first] = await Promise.all([
		piMessage(bridge, m1),
		(async () => {
			const cli = await started(children);
			cli.emitFrame({ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 5, output_tokens: 0 } } } });
			cli.emitFrame({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "toolu_BAD", name: "mcp__sova__bash", input: {} } } });
			cli.emitFrame({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: BAD } } });
			cli.emitFrame({ type: "stream_event", event: { type: "content_block_stop", index: 0 } });
			cli.emitFrame({ type: "stream_event", event: { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_OK", name: "mcp__sova__bash", input: {} } } });
			cli.emitFrame({ type: "stream_event", event: { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "{\"command\":\"pwd\"}" } } });
			// Dispatched while its block is still open: no exact match yet, and a rejected bash is outstanding.
			cli.toolCall("bash", { command: "pwd" }, "early-ok");
			await settle();
			assert.equal(answered(cli, "early-ok"), false, "a call that may still match a streaming block must not be failed");
			cli.emitFrame({ type: "stream_event", event: { type: "content_block_stop", index: 1 } });
			cli.emitFrame({ type: "stream_event", event: { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { input_tokens: 5, output_tokens: 9 } } });
			cli.emitFrame({ type: "stream_event", event: { type: "message_stop" } });
		})(),
	]);
	assert.equal(first.stopReason, "toolUse", first.errorMessage);
	assert.deepEqual(first.content.flatMap((b) => b.type === "toolCall" ? [b.id] : []), ["toolu_OK"]);
	const cli = children[0]!;
	assert.equal(answered(cli, "early-ok"), false);
	const [final] = await Promise.all([
		piMessage(bridge, [...m1, first as Message, toolResult("toolu_OK", "bash", "/work")]),
		(async () => {
			assert.deepEqual(await mcpAnswer(cli, "early-ok"), { content: [{ type: "text", text: "/work" }] });
			for (const frame of finalTextFrames("Done.")) cli.emitFrame(frame);
		})(),
	]);
	assert.equal(final.stopReason, "stop", final.errorMessage);
	assert.equal(children.length, 1);
	await bridge.disposeAll();
});

test("beside a rejected call, a valid call matches in pi's parse or the CLI's announced copy, in any key order", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const m1 = [user("two")];
	const [first] = await Promise.all([
		piMessage(bridge, m1),
		(async () => {
			const cli = await started(children);
			const lines = rawToolFrames([
				{ id: "toolu_BAD", name: "bash", json: BAD },
				{ id: "toolu_A", name: "bash", json: "{\"timeout\":5,\"command\":\"pwd\"}" },
				{ id: "toolu_B", name: "bash", json: "{\"command\":\"ls\"}" },
			]);
			for (const frame of lines) {
				const event = (frame as { event?: { type: string; index?: number } }).event;
				// The CLI's copy of toolu_B carries a field it filled in: a normalised form of valid bytes.
				if (event?.type === "content_block_stop" && event.index === 2) {
					cli.emitFrame({ type: "assistant", message: { content: [{ type: "tool_use", id: "toolu_B", name: "mcp__sova__bash", input: { command: "ls", timeout: 0 } }], stop_reason: null } });
				}
				cli.emitFrame(frame);
			}
			// A rejected bash is outstanding, so no name-only fallback: each must match exactly.
			cli.toolCall("bash", { command: "pwd", timeout: 5 }, "reordered"); // pi's parse, keys reordered
			cli.toolCall("bash", { timeout: 0, command: "ls" }, "announced"); // the CLI's copy, not pi's parse
		})(),
	]);
	assert.equal(first.stopReason, "toolUse", first.errorMessage);
	assert.deepEqual(first.content.flatMap((b) => b.type === "toolCall" ? [b.id] : []), ["toolu_A", "toolu_B"]);
	const cli = children[0]!;
	await settle();
	assert.equal(answered(cli, "reordered"), false, "the reordered call was failed instead of held");
	assert.equal(answered(cli, "announced"), false, "the announced-form call was failed instead of held");
	const [final] = await Promise.all([
		piMessage(bridge, [...m1, first as Message, toolResult("toolu_A", "bash", "ran A"), toolResult("toolu_B", "bash", "ran B")]),
		(async () => {
			assert.deepEqual(await mcpAnswer(cli, "reordered"), { content: [{ type: "text", text: "ran A" }] });
			assert.deepEqual(await mcpAnswer(cli, "announced"), { content: [{ type: "text", text: "ran B" }] });
			for (const frame of finalTextFrames("Done.")) cli.emitFrame(frame);
		})(),
	]);
	assert.equal(final.stopReason, "stop", final.errorMessage);
	assert.equal(children.length, 1);
	await bridge.disposeAll();
});

test("a bridge session's CLI reports its running turn (partial) and never counts a call: the pi runtime counts those", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	const base = llmSnapshot();
	await collectAfter(bridge.runTurn(request([user("hello")])), async () => {
		const cli = await child(children, 1);
		await cli.waitFor((f) => f.request?.subtype === "initialize");
		await cli.handshake();
		await cli.waitFor((f) => f.type === "user");
		cli.emitFrame({ type: "system", subtype: "status", status: "requesting" });
		cli.emitFrame({ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 1, output_tokens: 0 } } } });
		await new Promise((r) => setTimeout(r, 10));
		assert.equal(llmSnapshot().claudeTurns, base.claudeTurns + 1);
		assert.equal(llmSnapshot().active, base.active, "no second count of the runtime's call");
		cli.emitFrame({ type: "stream_event", event: { type: "message_stop" } });
		cli.emitFrame({ type: "result", subtype: "success", is_error: false, result: "ok" });
	});
	assert.equal(llmSnapshot().claudeTurns, base.claudeTurns, "the turn ended");
	await bridge.disposeAll();
	assert.deepEqual([llmSnapshot().active, llmSnapshot().claudeTurns], [base.active, base.claudeTurns]);
});

// ---------------------------------------------------------------------------
// Picking a chat up again: resume records, launch reasons, one-shots uncached
// ---------------------------------------------------------------------------

/** Run `fn` with this process's usage ledger in a temporary agent dir; `read` returns its records. */
async function withLedger<T>(fn: (read: () => UsageRecord[]) => Promise<T>): Promise<T> {
	const dir = mkdtempSync(join(tmpdir(), "pi-bridge-ledger-"));
	const before = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = dir;
	const read = (): UsageRecord[] => {
		const root = join(dir, "usage", "v1");
		const out: UsageRecord[] = [];
		let days: string[] = [];
		try { days = readdirSync(root); } catch { return out; }
		for (const day of days) for (const f of readdirSync(join(root, day))) {
			for (const line of readFileSync(join(root, day, f), "utf8").split("\n")) {
				const r = line ? parseUsageLine(line) : null;
				if (r) out.push(r);
			}
		}
		return out.sort((a, b) => a.ts - b.ts);
	};
	try {
		return await fn(read);
	} finally {
		if (before === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = before;
		rmSync(dir, { recursive: true, force: true });
	}
}

/** One clean turn on child `n`: handshake, the user message it was sent, a text answer. */
async function cleanTurn(bridge: SessionBridge, children: FakeClaude[], n: number, req: ClaudeTurnRequest, answer: string): Promise<Record<string, any>> {
	let sent: Record<string, any> = {};
	await collectAfter(bridge.runTurn(req), async () => {
		const cli = await child(children, n);
		await cli.handshake();
		sent = await cli.waitFor((f) => f.type === "user");
		for (const frame of finalTextFrames(answer)) cli.emitFrame(frame);
	});
	return sent;
}

const resumeArgs = (cli: FakeClaude) => (cli.argv.includes("--resume") ? cli.argv.slice(cli.argv.indexOf("--resume"), cli.argv.indexOf("--resume") + 3) : []);

test("a chat whose idle child was reaped picks up its own Claude session: A, B, then A resumes A's record and sends only the new message", { timeout: 10000 }, async () => {
	await withLedger(async (ledger) => {
		const { bridge, children } = harness({ limits: { maxIdleSessions: 1 } });
		const a1 = [user("a1")];
		await cleanTurn(bridge, children, 1, request(a1, { sessionId: "A" }), "ok a1");
		await cleanTurn(bridge, children, 2, request([user("b1")], { sessionId: "B" }), "ok b1");
		for (let i = 0; i < 200 && !children[0]!.exited; i++) await new Promise((r) => setTimeout(r, 5));
		assert.equal(children[0]!.exited, true, "A's idle child was reaped");
		const sent = await cleanTurn(bridge, children, 3, request([...a1, assistantText("ok a1"), user("a2")], { sessionId: "A" }), "ok a2");
		assert.deepEqual(resumeArgs(children[2]!), ["--resume", claudeSessionId("A", 0), "--fork-session"]);
		assert.deepEqual(sent.message.content, [{ type: "text", text: "a2" }], "only the new message, nothing folded");
		// A, B, then A again (the test registers no owners: the order is the launches').
		assert.deepEqual(ledger().filter((r) => r.launch).map((r) => r.launch), [{ how: "fresh", why: "new" }, { how: "fresh", why: "new" }, { how: "resumed", why: "reaped" }]);
		await bridge.disposeAll();
	});
});

test("after a server restart a chat resumes its record only when its history continues it exactly", { timeout: 10000 }, async () => {
	const resumeDir = mkdtempSync(join(tmpdir(), "pi-bridge-resume-"));
	const projectsRoot = mkdtempSync(join(tmpdir(), "pi-bridge-projects-"));
	try {
		await withLedger(async (ledger) => {
			const first = harness({ resumeDir, projectsRoot });
			const m1 = [user("one")];
			await cleanTurn(first.bridge, first.children, 1, request(m1), "reply one");
			assert.ok(readFileSync(join(resumeDir, "pi-session-1.json"), "utf8").includes(claudeSessionId("pi-session-1", 0)), "the record is on disk");
			// The CLI's record of launch 0, as the real CLI leaves it.
			mkdirSync(join(projectsRoot, "-tmp-pi-bridge-test"), { recursive: true });
			writeFileSync(join(projectsRoot, "-tmp-pi-bridge-test", `${claudeSessionId("pi-session-1", 0)}.jsonl`), "{}\n");
			await first.bridge.disposeAll("server stopping");

			// A rewind: the history no longer continues the record. It folds, and says why.
			const rewound = harness({ resumeDir, projectsRoot });
			await collectAfter(rewound.bridge.runTurn(request([user("one, edited"), assistantText("x"), user("two")])), async () => {
				const cli = await child(rewound.children, 1);
				await cli.handshake();
				const sent = await cli.waitFor((f) => f.type === "user");
				assert.deepEqual(resumeArgs(cli), []);
				assert.match(sent.message.content[0].text, /^<conversation-history>/);
				for (const frame of finalTextFrames("folded")) cli.emitFrame(frame);
			});
			await rewound.bridge.disposeAll();
			assert.deepEqual(ledger().filter((r) => r.launch).map((r) => r.launch).at(-1), { how: "joined", why: "process-start", fallback: "not-continuation" });
		});
		// A clean record again, then a restart whose history continues it: resumed.
		await withLedger(async (ledger) => {
			const before = harness({ resumeDir, projectsRoot });
			await cleanTurn(before.bridge, before.children, 1, request([user("one")]), "reply one");
			await before.bridge.disposeAll("server stopping");
			const after = harness({ resumeDir, projectsRoot });
			const sent = await cleanTurn(after.bridge, after.children, 1, request([user("one"), assistantText("reply one"), user("two")]), "reply two");
			assert.equal(resumeArgs(after.children[0]!)[0], "--resume");
			assert.deepEqual(sent.message.content, [{ type: "text", text: "two" }]);
			assert.deepEqual(ledger().filter((r) => r.launch).map((r) => r.launch).at(-1), { how: "resumed", why: "process-start" });
			await after.bridge.disposeAll();
		});
	} finally {
		rmSync(resumeDir, { recursive: true, force: true });
		rmSync(projectsRoot, { recursive: true, force: true });
	}
});

test("a record never names a turn in progress: a restart mid-turn folds", { timeout: 10000 }, async () => {
	const resumeDir = mkdtempSync(join(tmpdir(), "pi-bridge-resume-"));
	try {
		const first = harness({ resumeDir });
		await cleanTurn(first.bridge, first.children, 1, request([user("one")]), "reply one");
		assert.equal(existsSync(join(resumeDir, "pi-session-1.json")), true);
		// The next turn reaches the child and stops at a tool call: its record is gone.
		const m2 = [user("one"), assistantText("reply one"), user("read it")];
		await collectAfter(first.bridge.runTurn(request(m2)), async () => {
			const cli = first.children[0]!;
			await cli.waitFor((f) => f.type === "user" && f.message.content[0].text === "read it");
			for (const frame of toolUseFrames("toolu_9", "read", { path: "a" })) cli.emitFrame(frame);
		});
		assert.equal(existsSync(join(resumeDir, "pi-session-1.json")), false, "a turn in progress leaves no record");
		await first.bridge.disposeAll("server stopping");
		const after = harness({ resumeDir });
		await collectAfter(after.bridge.runTurn(request([...m2, assistantWithCall("toolu_9", "read", { path: "a" }), toolResult("toolu_9", "read", "body")])), async () => {
			const cli = await child(after.children, 1);
			await cli.handshake();
			const sent = await cli.waitFor((f) => f.type === "user");
			assert.deepEqual(resumeArgs(cli), []);
			assert.match(sent.message.content[0].text, /^<conversation-history>/);
			for (const frame of finalTextFrames("done")) cli.emitFrame(frame);
		});
		await after.bridge.disposeAll();
	} finally {
		rmSync(resumeDir, { recursive: true, force: true });
	}
});

test("a memory-mode chat never resumes: its history is rebuilt on purpose", { timeout: 10000 }, async () => {
	const { bridge, children } = harness({ limits: { maxIdleSessions: 1 } });
	const view = { role: "user", content: memoryViewContent("# Memory\nguide", ["line 1"], []), timestamp: 1 } as Message;
	await cleanTurn(bridge, children, 1, request([view, user("q1")], { sessionId: "M" }), "a1");
	await cleanTurn(bridge, children, 2, request([user("b1")], { sessionId: "B" }), "ok b1");
	await cleanTurn(bridge, children, 3, request([view, user("q1"), assistantText("a1"), user("q2")], { sessionId: "M" }), "a2");
	assert.deepEqual(resumeArgs(children[2]!), []);
	await bridge.disposeAll();
});

test("a settings restart records which part changed", { timeout: 10000 }, async () => {
	await withLedger(async (ledger) => {
		const { bridge, children } = harness();
		const m1 = [user("one")];
		await cleanTurn(bridge, children, 1, request(m1, { systemPrompt: "Now: 10:00" }), "r1");
		await cleanTurn(bridge, children, 2, request([...m1, assistantText("r1"), user("two")], { systemPrompt: "Now: 10:05" }), "r2");
		assert.deepEqual(ledger().filter((r) => r.launch).map((r) => r.launch), [{ how: "fresh", why: "new" }, { how: "folded", why: "system-prompt" }]);
		await bridge.disposeAll();
	});
});

test("a first launch whose turn is only user messages (an overseer's run note and the operator's message) is fresh, not a re-send", { timeout: 10000 }, async () => {
	await withLedger(async (ledger) => {
		const { bridge, children } = harness();
		await cleanTurn(bridge, children, 1, request([user("run note"), user("hi")]), "hello");
		assert.deepEqual(ledger().filter((r) => r.launch).map((r) => r.launch), [{ how: "fresh", why: "new" }]);
		await bridge.disposeAll();
	});
});

test("after a server restart on an added login, the CLI's records are found in that login's directory: the launch is process-start and takes the next id", { timeout: 10000 }, async () => {
	const configDir = mkdtempSync(join(tmpdir(), "pi-bridge-login-"));
	try {
		await withLedger(async (ledger) => {
			// The CLI's record of launch 0, written before the restart into the login's own directory.
			mkdirSync(join(configDir, "projects", "-tmp-pi-bridge-test"), { recursive: true });
			writeFileSync(join(configDir, "projects", "-tmp-pi-bridge-test", `${claudeSessionId("pi-session-1", 0)}.jsonl`), "{}\n");
			const login = { id: "l-1", label: "work", env: { CLAUDE_CONFIG_DIR: configDir } };
			const logins: ClaudeLoginSource = { select: () => login, failover: () => undefined, recordFailure: () => {} };
			const { bridge, children } = harness({ projectsRoot: null, logins });
			await cleanTurn(bridge, children, 1, request([user("one"), assistantText("reply one"), user("two")]), "reply two");
			const argv = children[0]!.argv;
			assert.equal(argv[argv.indexOf("--session-id") + 1], claudeSessionId("pi-session-1", 1));
			assert.deepEqual(ledger().filter((r) => r.launch).map((r) => r.launch), [{ how: "joined", why: "process-start" }]);
			await bridge.disposeAll();
		});
	} finally {
		rmSync(configDir, { recursive: true, force: true });
	}
});

test("a one-shot request runs with the prompt cache off; a chat's child keeps it", { timeout: 10000 }, async () => {
	const { bridge, children } = harness();
	await collectAfter(bridge.runTurn({ model: "sonnet", sessionId: "summary-uuid", tools: [], messages: [user("summarize")] }), async () => {
		const cli = await child(children, 1);
		await cli.handshake();
		await cli.waitFor((f) => f.type === "user");
		for (const frame of finalTextFrames("summary")) cli.emitFrame(frame);
	});
	assert.equal(children[0]!.env.DISABLE_PROMPT_CACHING, "1");
	await cleanTurn(bridge, children, 2, request([user("hi")]), "hello");
	assert.equal(children[1]!.env.DISABLE_PROMPT_CACHING, undefined);
	await bridge.disposeAll();
});

// ---------------------------------------------------------------------------
// Concurrent turns: each its own answer, none orphaned, none waiting forever
// ---------------------------------------------------------------------------

/** `promise`, or a failure naming `what` once `ms` pass: a hang fails the test instead of stalling it. */
function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error(`${what} never settled (${ms} ms)`)), ms); });
	return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** The text of a turn's assistant frames. */
function answerOf(frames: ClaudeFrame[]): string {
	return frames.flatMap((f) => f.type === "assistant" ? f.blocks.flatMap((b) => b.kind === "text" ? [b.text] : []) : []).join("");
}

/** The text of the user frames a child was sent. */
function promptsOf(cli: FakeClaude): string[] {
	return cli.sent.filter((f) => f.type === "user").map((f) => (f.message.content as { type: string; text?: string }[]).map((c) => c.text ?? "").join(""));
}

/** Answer every user frame a child is sent with "answer to <its prompt>", as the CLI does. */
function echoAnswers(cli: FakeClaude): void {
	cli.on("frame", (frame: Record<string, any>) => {
		if (frame.type !== "user") return;
		const text = (frame.message.content as { text?: string }[]).map((c) => c.text ?? "").join("");
		setTimeout(() => { for (const f of finalTextFrames(`answer to ${text}`)) cli.emitFrame(f); }, 5);
	});
}

/** A harness whose every child answers each prompt it is sent. */
function echoHarness(options: Parameters<typeof harness>[0] = {}) {
	const made = harness(options);
	const spawned = made.children.push.bind(made.children);
	made.children.push = (...items: FakeClaude[]) => { for (const cli of items) echoAnswers(cli); return spawned(...items); };
	return made;
}

test("concurrent session-less requests each run on a child of their own and get their own answer", { timeout: 8000 }, async () => {
	const { bridge, children } = echoHarness();
	const ask = (q: string) => collect(bridge.runTurn({ model: "sonnet", tools: [], messages: [user(q)] }));
	const results = await within(Promise.all([ask("question A"), ask("question B"), ask("question C")]), 3000, "a concurrent session-less request");
	assert.deepEqual(results.map(answerOf), ["answer to question A", "answer to question B", "answer to question C"]);
	for (const frames of results) assert.equal(frames.at(-1)?.type === "result" && frames.at(-1)!.type === "result" && (frames.at(-1) as { outcome: string }).outcome, "success");
	// One child per request, each sent its own prompt and nothing else: no page folded into another's.
	assert.equal(children.length, 3);
	assert.deepEqual(children.map(promptsOf).sort(), [["question A"], ["question B"], ["question C"]]);
	assert.equal(new Set(children.map((c) => c.argv[c.argv.indexOf("--session-id") + 1])).size, 3, "no two children share a Claude session id");
	const deadline = Date.now() + 2000;
	while (children.some((c) => !c.exited) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 5));
	assert.ok(children.every((c) => c.exited), "every one-shot child is disposed");
	assert.deepEqual(bridge.activeSessionIds(), []);
	await bridge.disposeAll();
});

test("two concurrent turns on one session run one after the other, each with its own answer", { timeout: 8000 }, async () => {
	const { bridge, children } = echoHarness();
	bridge.setSessionCwd("pi-session-c", "/tmp/pi-bridge-test");
	const turn = (q: string) => collect(bridge.runTurn(request([user(q)], { sessionId: "pi-session-c", tools: [] })));
	const [a, b] = await within(Promise.all([turn("first question"), turn("second question")]), 3000, "a concurrent turn on one session");
	assert.equal(answerOf(a), "answer to first question");
	// The second ran after the first ended: on a restart (its transcript is not the first's
	// continuation), carrying its own question and never the first's.
	assert.match(answerOf(b), /^answer to [\s\S]*second question/);
	assert.doesNotMatch(answerOf(b), /first question/);
	assert.deepEqual(promptsOf(children[0]!), ["first question"], "the first child heard only its own prompt");
	await bridge.disposeAll();
});

test("an aborted turn settles while a second turn on its session waits, and the second then runs", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	bridge.setSessionCwd("pi-session-d", "/tmp/pi-bridge-test");
	const controller = new AbortController();
	const first = collect(bridge.runTurn(request([user("long job")], { sessionId: "pi-session-d", tools: [] }), controller.signal));
	const cli = await child(children, 1);
	await cli.waitFor((f) => f.type === "user");
	const second = collect(bridge.runTurn(request([user("quick one")], { sessionId: "pi-session-d", tools: [] })));
	await new Promise((r) => setTimeout(r, 30));
	assert.deepEqual(promptsOf(cli), ["long job"], "the waiting turn sent nothing to the busy child");
	controller.abort();
	await cli.waitFor((f) => f.request?.subtype === "interrupt");
	cli.emitFrame({ type: "result", subtype: "error_during_execution", is_error: true, terminal_reason: "aborted_streaming" });
	const aborted = await within(first, 2000, "the aborted turn");
	assert.equal(aborted.at(-1)?.type === "result" && (aborted.at(-1) as { outcome: string }).outcome, "aborted");
	// The second runs on (a restart of) the session and gets its own answer.
	const next = await child(children, 2);
	const sent = await next.waitFor((f) => f.type === "user");
	assert.match(JSON.stringify(sent.message.content), /quick one/);
	assert.doesNotMatch(JSON.stringify(sent.message.content), /long job/);
	for (const f of finalTextFrames("done quickly")) next.emitFrame(f);
	assert.equal(answerOf(await within(second, 2000, "the waiting turn")), "done quickly");
	await bridge.disposeAll();
});

test("a turn aborted while it waits for its session ends at once and never reaches the child", { timeout: 8000 }, async () => {
	const { bridge, children } = harness();
	bridge.setSessionCwd("pi-session-e", "/tmp/pi-bridge-test");
	const first = collect(bridge.runTurn(request([user("busy")], { sessionId: "pi-session-e", tools: [] })));
	const cli = await child(children, 1);
	await cli.waitFor((f) => f.type === "user");
	const controller = new AbortController();
	const waiting = collect(bridge.runTurn(request([user("never mind")], { sessionId: "pi-session-e", tools: [] }), controller.signal));
	await new Promise((r) => setTimeout(r, 20));
	controller.abort();
	await within(waiting, 1000, "the waiting turn after its abort");
	for (const f of finalTextFrames("still busy, then done")) cli.emitFrame(f);
	assert.equal(answerOf(await within(first, 2000, "the first turn")), "still busy, then done");
	assert.equal(children.length, 1, "the aborted waiter started nothing");
	assert.ok(!promptsOf(cli).some((p) => p.includes("never mind")));
	await bridge.disposeAll();
});

test("a turn whose child goes silent ends in an error at its deadline, never a hang; the next turn restarts", { timeout: 8000 }, async () => {
	const { bridge, children } = harness({ timings: { turnIdleTimeoutMs: 300 } });
	bridge.setSessionCwd("pi-session-f", "/tmp/pi-bridge-test");
	const started = Date.now();
	const silent = collect(bridge.runTurn(request([user("hello?")], { sessionId: "pi-session-f", tools: [] })));
	const cli = await child(children, 1);
	await cli.waitFor((f) => f.type === "user");
	const frames = await within(silent, 2000, "a turn on a silent child");
	assert.ok(Date.now() - started >= 250, "not before its deadline");
	const last = frames.at(-1);
	assert.equal(last?.type === "result" && last.outcome, "error");
	assert.match(last?.type === "result" ? last.message ?? "" : "", /Claude Code sent nothing for/);
	const deadline = Date.now() + 2000;
	while (!cli.exited && Date.now() < deadline) await new Promise((r) => setTimeout(r, 5));
	assert.ok(cli.exited, "the silent child is stopped");
	await cleanTurn(bridge, children, 2, request([user("hello?"), assistantText("x"), user("again")], { sessionId: "pi-session-f", tools: [] }), "back");
	await bridge.disposeAll();
});

test("a session-less request whose child goes silent ends in an error at its deadline, and the child is disposed", { timeout: 8000 }, async () => {
	const { bridge, children } = harness({ timings: { turnIdleTimeoutMs: 300 } });
	const frames = await within(collect(bridge.runTurn({ model: "sonnet", tools: [], messages: [user("page answer")] })), 2000, "a silent one-shot");
	assert.equal(frames.at(-1)?.type === "result" && (frames.at(-1) as { outcome: string }).outcome, "error");
	const deadline = Date.now() + 2000;
	while (!children[0]!.exited && Date.now() < deadline) await new Promise((r) => setTimeout(r, 5));
	assert.ok(children[0]!.exited);
	assert.deepEqual(bridge.activeSessionIds(), []);
	await bridge.disposeAll();
});

test("a turn that keeps streaming is not cut at the idle deadline", { timeout: 8000 }, async () => {
	const { bridge, children } = harness({ timings: { turnIdleTimeoutMs: 200 } });
	bridge.setSessionCwd("pi-session-g", "/tmp/pi-bridge-test");
	const collecting = collect(bridge.runTurn(request([user("think long")], { sessionId: "pi-session-g", tools: [] })));
	const cli = await child(children, 1);
	await cli.waitFor((f) => f.type === "user");
	cli.emitFrame({ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 5, output_tokens: 0 } } } });
	cli.emitFrame({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
	for (let i = 0; i < 6; i++) {
		await new Promise((r) => setTimeout(r, 100));
		cli.emitFrame({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "." } } });
	}
	for (const f of finalTextFrames("finished")) cli.emitFrame(f);
	const frames = await within(collecting, 2000, "a streaming turn");
	assert.equal(frames.at(-1)?.type === "result" && (frames.at(-1) as { outcome: string }).outcome, "success");
	await bridge.disposeAll();
});
