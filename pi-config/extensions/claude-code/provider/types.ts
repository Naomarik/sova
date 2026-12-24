/**
 * Wire types for the Claude Code provider and the narrow seam between the
 * stream adapter (stream.ts, pure) and the session bridge (session-bridge.ts,
 * owns the persistent CLI process and the MCP facade).
 *
 * The frames below are the subset of the CLI's `--output-format stream-json`
 * protocol that one assistant message needs. `parseClaudeFrame` is the single
 * validation boundary: it accepts already-parsed JSON, returns `undefined` for
 * frames this layer ignores, and throws `ClaudeProtocolError` for a frame whose
 * shape is corrupt. Corruption is never silently smoothed over.
 */
import type { Message, Tool } from "@earendil-works/pi-ai";

/** Names the MCP facade uses for pi's tools: pi tool `read` is `mcp__sova__read`. */
export const MCP_SERVER_NAME = "sova";
export const MCP_TOOL_PREFIX = `mcp__${MCP_SERVER_NAME}__`;

export class ClaudeProtocolError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ClaudeProtocolError";
	}
}

/** Per-message token counts as the CLI reports them (Anthropic field names normalized). */
export interface ClaudeUsage {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	/** The 1-hour part of `cacheWrite`, when the usage splits cache writes by TTL (`cache_creation`). */
	cacheWrite1h?: number;
}

export type ClaudeContentBlockStart =
	| { kind: "text" }
	| { kind: "thinking" }
	| { kind: "redacted_thinking"; data: string }
	| { kind: "tool_use"; id: string; name: string; input?: unknown };

export type ClaudeContentDelta =
	| { kind: "text"; text: string }
	| { kind: "thinking"; thinking: string }
	| { kind: "signature"; signature: string }
	| { kind: "input_json"; partialJson: string };

/** Anthropic passthrough events, carried by the CLI inside `stream_event` frames. */
export type ClaudeStreamEvent =
	/** `model`: the id that answered (`claude-opus-5-5`), not the alias the turn asked for. */
	| { type: "message_start"; usage?: ClaudeUsage; model?: string }
	| { type: "content_block_start"; index: number; block: ClaudeContentBlockStart }
	| { type: "content_block_delta"; index: number; delta: ClaudeContentDelta }
	| { type: "content_block_stop"; index: number }
	| { type: "message_delta"; stopReason?: string; usage?: ClaudeUsage }
	| { type: "message_stop" };

export type ClaudeFrame =
	/** `system`/`init`: the CLI is up; carries the session it will keep using. */
	| { type: "init"; sessionId?: string }
	| { type: "stream"; event: ClaudeStreamEvent }
	/** The model is thinking where its text is hidden (THINKING_PROGRESS_SUBTYPES): nothing to say, only that it goes on. */
	| { type: "thinking_progress" }
	/** Whole-message `assistant` frame; only used to backfill blocks partial streaming missed. */
	| { type: "assistant"; blocks: ClaudeAssistantBlock[]; stopReason?: string; usage?: ClaudeUsage; model?: string }
	/** Terminal frame for the turn. `aborted` covers every `aborted*` terminal reason. */
	| { type: "result"; outcome: "success" | "error" | "aborted"; message?: string; usage?: ClaudeUsage };

export type ClaudeAssistantBlock =
	| { kind: "text"; text: string }
	| { kind: "thinking"; thinking: string; signature?: string }
	| { kind: "tool_use"; id: string; name: string; input: unknown };

/** One assistant turn as the bridge should run it against the CLI. */
export interface ClaudeTurnRequest {
	/** Model id as the CLI understands it — the pi model id is the CLI alias. */
	model: string;
	/** `--effort` value, already mapped from pi's thinking ladder. Absent means "off". */
	effort?: string;
	/** pi's session id, so the bridge can reuse one CLI process per pi session. */
	sessionId?: string;
	systemPrompt?: string;
	/** pi's tools, to be exposed through the MCP facade as `mcp__sova__<name>`. */
	tools: Tool[];
	/** The full normalized transcript for this turn. */
	messages: Message[];
	/**
	 * The model's context window and output cap, in tokens (pi's `Model`).
	 * They size the history folded into a restarted child; absent, the
	 * bridge falls back to a fixed cap.
	 */
	contextWindow?: number;
	maxTokens?: number;
}

/**
 * The only thing stream.ts needs from the process side: run one assistant
 * message and yield its frames in order. The bridge owns the CLI process, the
 * MCP facade, held tool calls and session reuse; it must honor `signal` by
 * ending the iteration (a final `result` frame with outcome `aborted`, or by
 * throwing an `AbortError`), and must stop the turn when the consumer stops
 * iterating (`return()` on the iterator).
 */
export interface ClaudeSessionBridge {
	runTurn(request: ClaudeTurnRequest, signal?: AbortSignal): AsyncIterable<ClaudeFrame>;
	/** Stop the CLI child that served one pi session, when pi closes it. */
	disposeSession?(sessionId: string, reason?: string): Promise<void>;
	/**
	 * Tell the bridge which directory a pi session runs in, so its CLI child is
	 * spawned there. A child's cwd is fixed at spawn, so a later change restarts
	 * it (cwd is part of the turn fingerprint).
	 */
	setSessionCwd?(sessionId: string, cwd: string): void;
	/**
	 * The login a pi session last recorded (its newest `claude-login` entry; undefined = `default`),
	 * and where the bridge reports a change of login, as the entry to append (accounts.ts) and, on a
	 * switch, its notice as this device words it. `labels`: the session is from before login ids
	 * (accounts.ts legacyLoginEntries), so its entries keep labels and text. `recordedDevice`: the device that wrote
	 * the newest entry (accounts.ts recordedLoginDevice), so a chat that moved here words its note for that.
	 */
	setSessionLogin?(sessionId: string, recorded: string | undefined, onChange: (entry: import("../accounts.ts").ClaudeLoginEntry, note?: string) => void, labels?: boolean, recordedDevice?: string): void;
	/**
	 * Move a session to the login the user picked (`/claude-login`); absent on a bridge built by
	 * older code (it is a process-wide singleton), which a restart replaces.
	 */
	switchSessionLogin?(sessionId: string, to: import("../accounts.ts").ClaudeLoginChoice, from: import("../accounts.ts").ClaudeLoginChoice): "switched" | "same" | "busy" | "unknown";
}

/** The payload handed to `options.onPayload`; a returned replacement is applied. */
export interface ClaudeTurnPayload extends ClaudeTurnRequest {
	provider: "claude-code-cli";
}

/**
 * The `system` lines the CLI sends while the model thinks and its thinking is hidden: progress, with no text. Only
 * what a recorded think shows counts (fixtures/fable-long-think.ndjson), never "any line arrived": a CLI that only
 * reports its own status is not thinking. The other kind is an empty `thinking_delta`, which stream.ts reads.
 */
export const THINKING_PROGRESS_SUBTYPES: ReadonlySet<string> = new Set(["thinking_tokens"]);

function record(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}
function requireRecord(value: unknown, what: string): Record<string, unknown> {
	if (!record(value)) throw new ClaudeProtocolError(`Claude ${what} is not an object`);
	return value;
}
function requireString(value: unknown, what: string): string {
	if (typeof value !== "string" || !value) throw new ClaudeProtocolError(`Claude ${what} is missing`);
	return value;
}
function count(value: unknown): number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}
function index(value: unknown, what: string): number {
	if (value === undefined) return 0; // The CLI omits index on single-block messages.
	if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
		throw new ClaudeProtocolError(`Claude ${what} has an invalid content index`);
	}
	return value;
}
function usage(value: unknown): ClaudeUsage | undefined {
	if (!record(value)) return undefined;
	const split = record(value.cache_creation) && typeof value.cache_creation.ephemeral_1h_input_tokens === "number" ? count(value.cache_creation.ephemeral_1h_input_tokens) : undefined;
	return {
		input: count(value.input_tokens),
		output: count(value.output_tokens),
		cacheRead: count(value.cache_read_input_tokens),
		cacheWrite: count(value.cache_creation_input_tokens),
		...(split === undefined ? {} : { cacheWrite1h: split }),
	};
}
const modelOf = (message: unknown): string | undefined =>
	record(message) && typeof message.model === "string" && message.model && message.model !== "<synthetic>" ? message.model : undefined;

function blockStart(value: unknown): ClaudeContentBlockStart {
	const block = requireRecord(value, "content_block_start block");
	switch (block.type) {
		case "text":
			return { kind: "text" };
		case "thinking":
			return { kind: "thinking" };
		case "redacted_thinking":
			return { kind: "redacted_thinking", data: typeof block.data === "string" ? block.data : "" };
		case "tool_use":
			return {
				kind: "tool_use",
				id: requireString(block.id, "tool_use id"),
				name: requireString(block.name, "tool_use name"),
				input: block.input,
			};
		default:
			throw new ClaudeProtocolError(`Claude sent an unsupported content block "${String(block.type)}"`);
	}
}

function blockDelta(value: unknown): ClaudeContentDelta {
	const delta = requireRecord(value, "content_block_delta delta");
	switch (delta.type) {
		case "text_delta":
			return { kind: "text", text: typeof delta.text === "string" ? delta.text : "" };
		case "thinking_delta":
			return { kind: "thinking", thinking: typeof delta.thinking === "string" ? delta.thinking : "" };
		case "signature_delta":
			return { kind: "signature", signature: typeof delta.signature === "string" ? delta.signature : "" };
		case "input_json_delta":
			return { kind: "input_json", partialJson: typeof delta.partial_json === "string" ? delta.partial_json : "" };
		default:
			throw new ClaudeProtocolError(`Claude sent an unsupported content delta "${String(delta.type)}"`);
	}
}

function streamEvent(value: unknown): ClaudeStreamEvent | undefined {
	const event = requireRecord(value, "stream_event event");
	switch (event.type) {
		case "message_start":
			return { type: "message_start", usage: usage(record(event.message) ? event.message.usage : undefined), ...(modelOf(event.message) ? { model: modelOf(event.message) } : {}) };
		case "content_block_start":
			return { type: "content_block_start", index: index(event.index, "content_block_start"), block: blockStart(event.content_block) };
		case "content_block_delta":
			return { type: "content_block_delta", index: index(event.index, "content_block_delta"), delta: blockDelta(event.delta) };
		case "content_block_stop":
			return { type: "content_block_stop", index: index(event.index, "content_block_stop") };
		case "message_delta": {
			const stopReason = record(event.delta) && typeof event.delta.stop_reason === "string" ? event.delta.stop_reason : undefined;
			return { type: "message_delta", stopReason, usage: usage(event.usage) };
		}
		case "message_stop":
			return { type: "message_stop" };
		default:
			return undefined; // Anthropic adds event types; unknown ones are not corruption.
	}
}

function assistantBlocks(value: unknown): ClaudeAssistantBlock[] {
	if (!Array.isArray(value)) throw new ClaudeProtocolError("Claude assistant message has no content list");
	const blocks: ClaudeAssistantBlock[] = [];
	for (const item of value) {
		const block = requireRecord(item, "assistant content block");
		if (block.type === "text") blocks.push({ kind: "text", text: typeof block.text === "string" ? block.text : "" });
		else if (block.type === "thinking") {
			blocks.push({
				kind: "thinking",
				thinking: typeof block.thinking === "string" ? block.thinking : "",
				signature: typeof block.signature === "string" ? block.signature : undefined,
			});
		} else if (block.type === "tool_use") {
			blocks.push({ kind: "tool_use", id: requireString(block.id, "tool_use id"), name: requireString(block.name, "tool_use name"), input: block.input ?? {} });
		}
		// Other block types (e.g. redacted thinking) carry nothing the partial stream missed.
	}
	return blocks;
}

/** `aborted_tools`, `aborted_streaming`, ... all mean the turn was cancelled. */
function resultOutcome(frame: Record<string, unknown>): "success" | "error" | "aborted" {
	const terminal = typeof frame.terminal_reason === "string" ? frame.terminal_reason : "";
	if (terminal.startsWith("aborted")) return "aborted";
	if (frame.is_error === true) return "error";
	const subtype = typeof frame.subtype === "string" ? frame.subtype : "";
	if (subtype && subtype !== "success") return "error";
	return "success";
}

/**
 * Validate one already-JSON-parsed CLI frame. Returns `undefined` for frames
 * this layer ignores (user replays, control traffic, unknown event types).
 */
export function parseClaudeFrame(value: unknown): ClaudeFrame | undefined {
	const frame = requireRecord(value, "stream-json frame");
	switch (frame.type) {
		case "system":
			if (typeof frame.subtype === "string" && THINKING_PROGRESS_SUBTYPES.has(frame.subtype)) return { type: "thinking_progress" };
			if (frame.subtype !== "init") return undefined;
			return { type: "init", sessionId: typeof frame.session_id === "string" ? frame.session_id : undefined };
		case "stream_event": {
			const event = streamEvent(frame.event);
			return event ? { type: "stream", event } : undefined;
		}
		case "assistant": {
			const message = requireRecord(frame.message, "assistant frame message");
			return {
				type: "assistant",
				blocks: assistantBlocks(message.content),
				stopReason: typeof message.stop_reason === "string" ? message.stop_reason : undefined,
				usage: usage(message.usage),
				...(modelOf(message) ? { model: modelOf(message) } : {}),
			};
		}
		case "result": {
			const outcome = resultOutcome(frame);
			const message = typeof frame.result === "string" && outcome !== "success" ? frame.result : undefined;
			return { type: "result", outcome, message, usage: usage(frame.usage) };
		}
		default:
			return undefined;
	}
}

/**
 * A streamed tool call's complete arguments, judged once: the stream adapter
 * and the bridge both call this on the same bytes, so they never disagree on
 * which calls were rejected.
 */
export type ToolInputVerdict =
	| { ok: true; args: Record<string, unknown> }
	/** `error` and `position` never quote the input; `position` is in characters. */
	| { ok: false; bytes: number; error: string; position?: number };

/**
 * Parse the concatenated `input_json` deltas of one tool_use block. `""` (no
 * deltas) means the block-start input. Anything `JSON.parse` refuses, and any
 * value that is not a plain object, is invalid. Never repairs or salvages: the
 * CLI rejects the same bytes and the model retries.
 */
export function parseToolInput(json: string, startInput?: unknown): ToolInputVerdict {
	const bytes = Buffer.byteLength(json, "utf8");
	let value: unknown;
	if (json === "") value = startInput === undefined ? {} : startInput;
	else {
		try {
			value = JSON.parse(json);
		} catch (error) {
			const message = error instanceof Error ? error.message : "";
			const at = /at position (\d+)/.exec(message);
			// V8 names the position; Bun's JavaScriptCore never does ("Unexpected EOF", "Unable to parse JSON
			// string"), so the two shapes seen live are found from the input itself on either runtime.
			const position = at ? Number(at[1]) : /Unexpected (?:end|EOF)/.test(message) ? json.length : leftoverAt(json);
			// V8 quotes the input in some messages (`"{oops" is not valid JSON`); keep only those that don't.
			return { ok: false, bytes, error: message && !message.includes("\"") ? message : "invalid JSON", ...(position === undefined ? {} : { position }) };
		}
	}
	if (!record(value)) return { ok: false, bytes, error: `not a JSON object (${Array.isArray(value) ? "array" : value === null ? "null" : typeof value})` };
	return { ok: true, args: value };
}

/**
 * Whether the CLI has a tool of this name. It has no built-ins and no MCP server
 * but pi's, so every tool it can run is `mcp__sova__<name>`; under any other name
 * (a bare `bash` the model copied from prose) the CLI answers the call itself
 * ("No such tool available") and asks the model again, never dispatching it.
 */
export function cliHasTool(name: string): boolean {
	return name.startsWith(MCP_TOOL_PREFIX);
}

/**
 * Where the two faults seen live begin, from the input alone, as V8 reports them:
 * a complete JSON object or array with more after it (arguments closed early,
 * closers left over) gives the first non-whitespace character left over;
 * arguments cut off (the input completes to valid JSON with at most one value or
 * key and its missing closers) give the end of the input. Undefined for any other fault.
 */
function leftoverAt(json: string): number | undefined {
	const open: string[] = [];
	let inString = false, escaped = false;
	for (let i = 0; i < json.length; i++) {
		const c = json[i];
		if (inString) {
			if (escaped) escaped = false;
			else if (c === "\\") escaped = true;
			else if (c === "\"") inString = false;
		} else if (c === "\"") inString = true;
		else if (c === "{") open.push("}");
		else if (c === "[") open.push("]");
		else if (c === "}" || c === "]") {
			if (open.pop() !== c) return undefined;
			if (open.length) continue;
			try { JSON.parse(json.slice(0, i + 1)); } catch { return undefined; }
			const rest = json.slice(i + 1).search(/\S/);
			return rest < 0 ? undefined : i + 1 + rest;
		}
	}
	if (!open.length || escaped) return undefined;
	// Cut after a comma, a colon, a key or a number's point needs one value or key first.
	const closers = (inString ? "\"" : "") + open.reverse().join("");
	for (const value of ["", "0", "\"\":0", ":0"]) {
		try { JSON.parse(json + (inString ? "" : value) + closers); return json.length; } catch { /* try the next */ }
	}
	return undefined;
}

/** Map an MCP facade tool name back to the pi tool name pi will execute. */
export function toPiToolName(name: string, tools: readonly Tool[]): string {
	const bare = name.startsWith(MCP_TOOL_PREFIX) ? name.slice(MCP_TOOL_PREFIX.length) : name;
	if (tools.some((tool) => tool.name === bare)) return bare;
	const lower = bare.toLowerCase();
	return tools.find((tool) => tool.name.toLowerCase() === lower)?.name ?? bare;
}
