// One Sova chat's link to its agy conversation (§app/antigravity-provider). Pi-free: the pi glue
// (server/harness/pi/antigravity.ts) hands each model request here in neutral shapes and turns the events back into
// pi's stream.
//
// The line this holds (Google's terms): agy's OWN loop runs every reply. One ACP `session/prompt` per user turn (a
// second one only to steer); agy calls Sova's tools itself, each `tools/call` is held while pi runs the tool, and the
// result leaves Sova only as the reply to that call. Nothing is ever replayed: a request that does not extend the
// conversation agy holds (a rewind, a retry of a broken reply, tool results no live turn is waiting for, a one-shot
// with no tools) is refused with a sentence, never sent as a new prompt. After a restart, idle close or reload the
// same agy conversation is picked back up (session/load) and its model and thinking level set again.
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ANTIGRAVITY_MIN_VERSION, ANTIGRAVITY_CONTEXT_FULL, versionAtLeast } from "../../shared/antigravity";
import { type AcpPromptResult, type AcpSession, type AcpUpdate, AgyClient, canAppendSystemPrompt, isSignInRequired, type PermissionRequest } from "./acp";
import { DEFAULT_CONTEXT_WINDOW, loadAntigravityCatalog, saveAntigravityCatalog, selectOption } from "./catalog";
import { RpcCallError, RpcClosedError } from "./jsonrpc";
import { agyWorkFolder, antigravityRoot } from "./launch";
import { type HeldCall, type McpCallResult, type McpTool, SovaMcpServer } from "./mcp-server";
import { EAGER_TOOL_NAMES, ensureProfile, RELAY_SOCKET_ENV, RELAY_TOKEN_ENV, SOVA_MCP_SERVER } from "./profile";
import { toolBudget, toolBudgetWarning } from "./tool-budget";

// ---------------------------------------------------------------------------------------------------------------
// Neutral shapes

export type AgyBlock =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string }
  | { type: "thinking"; thinking: string }
  | { type: "toolCall"; id: string; name: string; arguments: Record<string, unknown> };

export type AgyMessage =
  | { role: "user"; content: string | AgyBlock[] }
  | { role: "assistant"; content: AgyBlock[]; stopReason?: string }
  | { role: "toolResult"; toolCallId: string; toolName?: string; content: AgyBlock[]; isError?: boolean };

export interface AgyTurnRequest {
  /** pi's session id: one agy conversation per pi session. */
  sessionId?: string;
  /** agy's model value (`gemini-4-neon`). */
  model: string;
  /** agy's thinking level, already mapped; undefined keeps agy's. */
  effort?: string;
  /** Sova's instructions (pi's system prompt minus pi's stock preamble). */
  systemPrompt: string;
  tools: McpTool[];
  messages: AgyMessage[];
}

export type AgyEvent =
  | { type: "text"; delta: string }
  | { type: "thinking"; delta: string }
  | { type: "toolCall"; id: string; name: string; arguments: Record<string, unknown> }
  | { type: "context"; used: number; size: number }
  | { type: "done"; stopReason: "stop" | "toolUse" | "length" | "aborted"; usage?: AcpPromptResult["usage"] }
  | { type: "error"; message: string };

/** A request Sova refuses rather than send (a replay, a one-shot, a broken turn): the message is the chat's error. */
export class AgyRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgyRefusal";
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Sentences the chat shows (each ends the reply as its error; nothing retries it)

export const REFUSE = {
  oneShot: "Antigravity only answers inside its own conversation: Sova never asks it for a one-off answer (summaries, titles and other background jobs run on another model).",
  noSession: "Antigravity needs a chat to run in; this request has none.",
  joined: "This chat already has messages from another model. Antigravity can't take over a conversation in this version: start a new chat on Antigravity.",
  diverged: "This chat's history no longer matches Antigravity's conversation (an edit, fork or compaction). Antigravity can't replay history in this version: start a new chat to carry on.",
  noNewInput: "Sova doesn't resend a reply that broke: send a new message to carry on, or start a new chat.",
  orphanResults: "The Antigravity reply these tool results belonged to has ended, and Sova never hands them to a new reply. Send a new message to carry on.",
  partial: "This request ends in an unfinished reply, which Sova never asks Antigravity to continue. Send a new message to carry on.",
  lost: "Antigravity no longer has this chat's conversation, and Sova doesn't replay history. Start a new chat to carry on.",
  agentMissing: "Antigravity started without Sova's agent, so its own tools would be on. This chat won't run on Antigravity until that is fixed (update or reinstall Antigravity).",
  noAppend: "This Antigravity version can't take Sova's instructions (no systemPrompt.append). Update Antigravity.",
  signedOut: "Antigravity isn't signed in. Run agy in your terminal and sign in with your Google account, then try again.",
  notInstalled: "Antigravity's agy program wasn't found. Install it and sign in, then try again.",
} as const;

/** Commands only agy's default agent lists: seen after session/new, Sova's agent did not take. */
const DEFAULT_AGENT_COMMANDS = ["swarm", "teamwork", "browser", "schedule", "goal", "run-workflow", "boost"];

// ---------------------------------------------------------------------------------------------------------------
// The record each chat keeps of its agy conversation

interface AgyRecord {
  v: 1;
  agySessionId: string;
  /** Cumulative hashes of the inputs agy has been given (user messages and tool results), in order. */
  inputs: string[];
  /** The hash of the instructions agy holds, and of each tool's declaration it was told. */
  system: string;
  tools: Record<string, string>;
  /** The banner agy's last give-up ended a turn with: agy may send it again at a later prompt (agyErrorBanner). */
  lastGiveUp?: string;
}

const sessionsDir = () => join(antigravityRoot(), "sessions");
const safeId = (id: string) => id.replace(/[^A-Za-z0-9._-]/g, "_");
const recordFile = (sessionId: string) => join(sessionsDir(), `${safeId(sessionId)}.json`);
/**
 * agy's working folder for a chat: empty and Sova's own, never the project (Sova's tools run in the chat's folder),
 * and outside any folder with a rules file agy would read (launch.ts agyWorkRoot).
 */
export const workFolder = (sessionId: string) => agyWorkFolder(safeId(sessionId));

function readRecord(sessionId: string): AgyRecord | null {
  try {
    const r = JSON.parse(readFileSync(recordFile(sessionId), "utf8")) as Partial<AgyRecord>;
    if (r.v !== 1 || typeof r.agySessionId !== "string" || !Array.isArray(r.inputs)) return null;
    return { v: 1, agySessionId: r.agySessionId, inputs: r.inputs.filter((s) => typeof s === "string"), system: typeof r.system === "string" ? r.system : "", tools: r.tools && typeof r.tools === "object" ? (r.tools as Record<string, string>) : {}, ...(typeof r.lastGiveUp === "string" ? { lastGiveUp: r.lastGiveUp } : {}) };
  } catch {
    return null;
  }
}

function writeRecord(sessionId: string, record: AgyRecord): void {
  mkdirSync(sessionsDir(), { recursive: true, mode: 0o700 });
  const file = recordFile(sessionId);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(record));
  renameSync(tmp, file);
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);

function blocksOf(content: string | AgyBlock[]): AgyBlock[] {
  return typeof content === "string" ? [{ type: "text", text: content }] : content;
}

/** A stable digest of one input (its text, image sizes, tool-call id), the same before and after a restart. */
function inputDigest(m: AgyMessage): string {
  const parts = (blocks: AgyBlock[]) =>
    blocks.map((b) => (b.type === "text" ? ["t", b.text] : b.type === "image" ? ["i", b.mimeType, b.data.length, b.data.slice(0, 64), b.data.slice(-64)] : [b.type]));
  if (m.role === "toolResult") return sha(JSON.stringify(["r", m.toolCallId, !!m.isError, parts(m.content)]));
  return sha(JSON.stringify(["u", parts(blocksOf(m.content))]));
}

/** Cumulative hashes over `digests`, starting from `seed`. */
function chain(digests: string[], seed = ""): string[] {
  const out: string[] = [];
  let h = seed;
  for (const d of digests) out.push((h = sha(h + d)));
  return out;
}

const toolDigest = (t: McpTool) => sha(JSON.stringify([t.description, t.inputSchema]));

/** Each tool, as Sova's instructions describe it: lazy tools reach agy's model by name only. */
export function toolReference(tools: McpTool[], heading = "Sova's tools"): string {
  if (tools.length === 0) return "";
  const lines = [
    `# ${heading}`,
    `Your tools are Sova's, on the MCP server "${SOVA_MCP_SERVER}". Call each with call_mcp_tool: ServerName "${SOVA_MCP_SERVER}", ToolName the tool's name, Arguments an object that fits its schema below.`,
  ];
  for (const t of tools) lines.push("", `## ${t.name}`, t.description.trim(), `Arguments (JSON schema): ${JSON.stringify(t.inputSchema)}`);
  return lines.join("\n");
}

// ---------------------------------------------------------------------------------------------------------------
// The bridge

interface LiveTurn {
  /** The prompt request that owns the turn now (a steer takes it over). */
  owner: number;
  events: AgyEvent[];
  wake: (() => void) | null;
  /** Held tool calls by the id pi knows them by. */
  held: Map<string, HeldCall>;
  /** A grace timer that ends the pi message after a tool call (more may follow at once). */
  toolTimer: ReturnType<typeof setTimeout> | null;
  ended: boolean;
  /** A pi message is reading the turn now (false while pi runs a tool). */
  draining: boolean;
  /** A Stop is under way: agy has been sent its one session/cancel. */
  cancelling?: boolean;
  /** A text chunk that is agy's error banner alone, held until the prompt ends (agyErrorBanner). `stale`: it opened
      the turn and repeats the banner of an earlier give-up, so it is never this turn's text. */
  banner?: { text: string; failure: string; stale: boolean };
  /** The turn already had content of the model's (text, thinking, a tool call) before any held banner. */
  answered?: boolean;
}

export interface BridgeOptions {
  /** How long an idle agy copy stays up before it is closed (it is picked back up on the next message). */
  idleMs?: number;
  /** How long to wait for agy's command list after a session opens (Sova's agent check). */
  agentCheckMs?: number;
  /** How long a cancelled turn may take to settle before agy is stopped. */
  cancelMs?: number;
  /** How long after a tool call the pi message waits for more calls of the same step. */
  toolGraceMs?: number;
  /** A built-in tool agy tried and the hook refused (for the record). */
  onBuiltinRefused?(sessionId: string, name: string): void;
  /** Which tools agy is told to load eagerly, and so counts against its tool budget (default: EAGER_TOOL_NAMES). */
  eagerTools?(name: string): boolean;
}

export class AgyBridge {
  private client: AgyClient | null = null;
  private mcp: SovaMcpServer | null = null;
  private agySessionId: string | null = null;
  private record: AgyRecord | null;
  private current: { model?: string; effort?: string } = {};
  private commands: string[] | null = null;
  private commandsSeen: (() => void) | null = null;
  private live: LiveTurn | null = null;
  private promptSeq = 0;
  private tools: McpTool[] = [];
  private context: { used: number; size: number } | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private busy = false;
  private disposed = false;
  /**
   * After a session/load, the chat's earlier replies (their text and thinking, in order) that agy may replay inside the
   * next turn: a chunk that continues them is history, never the new reply. Ends at the turn's first chunk of its own.
   */
  private replay: { text: string; thinking: string; active: boolean } | null = null;
  /** agy replayed history while the session/load was answered (so no late replay is expected). */
  private loadReplayed = false;
  /** How many of agy's updates about the conversation have arrived (a prompt answered with none was never taken). */
  private heard = 0;
  /** Why the last turn nobody was reading ended (said with the refusal of its orphaned tool results). */
  private lastFailure: string | null = null;

  constructor(
    readonly sessionId: string,
    private readonly o: BridgeOptions = {},
  ) {
    this.record = readRecord(sessionId);
  }

  /** Run one pi message's worth of agy's turn. Throws AgyRefusal for a request Sova won't send. */
  async *runTurn(req: AgyTurnRequest, signal?: AbortSignal): AsyncGenerator<AgyEvent> {
    if (this.busy) throw new AgyRefusal("Antigravity is still answering the previous request in this chat.");
    this.busy = true;
    this.clearIdle();
    try {
      yield* this.turn(req, signal);
    } finally {
      this.busy = false;
      if (!this.live) this.armIdle();
    }
  }

  private async *turn(req: AgyTurnRequest, signal?: AbortSignal): AsyncGenerator<AgyEvent> {
    if (req.tools.length === 0) throw new AgyRefusal(REFUSE.oneShot);
    const msgs = req.messages;
    const last = msgs[msgs.length - 1];
    if (!last) throw new AgyRefusal(REFUSE.noNewInput);
    if (last.role === "assistant") throw new AgyRefusal(REFUSE.partial);
    // The inputs agy has seen must be a prefix of this request's; what follows is new.
    const inputs = msgs.filter((m): m is Exclude<AgyMessage, { role: "assistant" }> => m.role !== "assistant");
    const hashes = chain(inputs.map(inputDigest));
    const known = this.record?.inputs ?? [];
    if (known.length > hashes.length || known.some((h, i) => hashes[i] !== h)) throw new AgyRefusal(this.record ? REFUSE.diverged : REFUSE.joined);
    if (!this.record && msgs.some((m) => m.role === "assistant")) throw new AgyRefusal(REFUSE.joined);
    const fresh = inputs.slice(known.length);
    if (fresh.length === 0) throw new AgyRefusal(REFUSE.noNewInput);
    const results = fresh.filter((m): m is Extract<AgyMessage, { role: "toolResult" }> => m.role === "toolResult");
    const users = fresh.filter((m): m is Extract<AgyMessage, { role: "user" }> => m.role === "user");
    const live = this.live && !this.live.ended && this.client?.alive ? this.live : null;
    // Results agy is waiting for are answered; any other (a reply that ended, a call Sova already settled at a
    // Stop) is never sent anywhere: it only counts as seen, and only when a new user message comes with it.
    const answered = live ? results.filter((r) => live.held.has(r.toolCallId)) : [];
    if (!live && users.length === 0) {
      const why = this.lastFailure;
      this.lastFailure = null;
      throw new AgyRefusal(results.length > 0 ? (why ? `${why} ${REFUSE.orphanResults}` : REFUSE.orphanResults) : REFUSE.noNewInput);
    }
    if (live && answered.length === 0 && users.length === 0) throw new AgyRefusal(results.length > 0 ? REFUSE.orphanResults : REFUSE.noNewInput);

    if (live) {
      // Answer the held calls: agy carries on with the same turn.
      for (const r of answered) {
        const call = live.held.get(r.toolCallId)!;
        live.held.delete(r.toolCallId);
        call.answer(toMcpResult(r));
      }
      const before = this.record?.inputs ?? [];
      this.commitInputs(hashes);
      if (users.length > 0) {
        // A steer: a second prompt during the turn takes it over (the first answers at once).
        await this.syncTools(req.tools);
        this.sendPrompt(live, this.promptBlocks(req, users), before);
      }
      yield* this.drain(live, signal);
      return;
    }

    // A new turn.
    const opening = !this.record;
    await this.ensureSession(req);
    const turn: LiveTurn = { owner: 0, events: [], wake: null, held: new Map(), toolTimer: null, ended: false, draining: false };
    if (this.context && this.context.size > 0 && this.context.used >= this.context.size * 0.98) throw new AgyRefusal(ANTIGRAVITY_CONTEXT_FULL);
    // A new conversation's first reply opens with the tools agy would leave out, by name (its eager-tool budget cuts
    // silently, largest first). Sova's tools load lazily, so this says nothing unless some are made eager.
    if (opening) {
      const eager = this.o.eagerTools ?? ((name: string) => EAGER_TOOL_NAMES.includes(name));
      const warning = toolBudgetWarning(toolBudget(req.tools, eager));
      if (warning) yield { type: "text", delta: `Sova: ${warning}\n\n` };
    }
    await this.applyModel(req);
    const blocks = this.promptBlocks(req, users, await this.syncTools(req.tools), this.instructionsUpdate(req.systemPrompt));
    this.live = turn;
    const before = this.record?.inputs ?? [];
    this.commitInputs(hashes);
    this.sendPrompt(turn, blocks, before);
    yield* this.drain(turn, signal);
  }

  /** Yield the turn's events until this pi message ends. */
  private async *drain(turn: LiveTurn, signal?: AbortSignal): AsyncGenerator<AgyEvent> {
    let onAbort: (() => void) | null = null;
    if (signal) {
      onAbort = () => void this.cancel(turn);
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    }
    turn.draining = true;
    try {
      for (;;) {
        const ev = turn.events.shift();
        if (!ev) {
          await new Promise<void>((r) => (turn.wake = r));
          turn.wake = null;
          continue;
        }
        // Ended before its last event is handed over: a reader that stops at it (a `return` in a `for await`, as
        // streamAntigravity's) never comes back here, and the next message would then go in as a steer of this turn,
        // without the instructions or tools that changed.
        if (ev.type === "error" || (ev.type === "done" && ev.stopReason !== "toolUse")) this.endTurn(turn);
        yield ev;
        if (ev.type === "done" || ev.type === "error") return;
      }
    } finally {
      turn.draining = false;
      if (onAbort) signal?.removeEventListener("abort", onAbort);
    }
  }

  private push(turn: LiveTurn, ev: AgyEvent): void {
    if (turn.ended) return;
    turn.events.push(ev);
    turn.wake?.();
    // The turn ended while pi was running a tool (a Stop, agy exiting): nobody reads it, so it ends here; the
    // tool's result then belongs to no live turn and is never sent on.
    if (!turn.draining && (ev.type === "error" || (ev.type === "done" && ev.stopReason !== "toolUse"))) {
      if (ev.type === "error") this.lastFailure = ev.message;
      this.endTurn(turn);
    }
  }

  private endTurn(turn: LiveTurn): void {
    if (turn.ended) return;
    turn.ended = true;
    if (turn.toolTimer) clearTimeout(turn.toolTimer);
    // Any call still held gets an error reply, so agy is never left waiting on Sova.
    for (const call of turn.held.values()) call.answer({ content: [{ type: "text", text: "Sova ended this reply before the tool ran." }], isError: true });
    turn.held.clear();
    if (this.live === turn) this.live = null;
  }

  /** A held banner turned out to be the model's own text (more followed, or tokens were used): stream it as text. */
  private flushHeldBanner(turn: LiveTurn): void {
    if (!turn.banner) return;
    const { text, stale } = turn.banner;
    turn.banner = undefined;
    if (stale) return;
    turn.answered = true;
    this.push(turn, { type: "text", delta: text });
  }

  /** The user's Stop, also while pi runs a tool (no model request is open then): agy's turn is cancelled. */
  stopTurn(): void {
    if (this.live && !this.live.ended) void this.cancel(this.live);
  }

  private async cancel(turn: LiveTurn): Promise<void> {
    // A Stop reaches the chat twice (pi's abort signal and the session's own stop): agy hears it once.
    if (turn.ended || turn.cancelling || !this.client || !this.agySessionId) return;
    turn.cancelling = true;
    for (const call of turn.held.values()) call.answer({ content: [{ type: "text", text: "Stopped by the user." }], isError: true });
    turn.held.clear();
    this.client.cancel(this.agySessionId);
    const settled = await Promise.race([
      new Promise<boolean>((r) => {
        const check = setInterval(() => {
          if (turn.ended || turn.events.some((e) => e.type === "done" || e.type === "error")) {
            clearInterval(check);
            r(true);
          }
        }, 20);
      }),
      new Promise<boolean>((r) => setTimeout(() => r(false), this.o.cancelMs ?? 5_000)),
    ]);
    if (!settled) {
      // agy did not settle: stop it; the next message picks the conversation back up.
      this.push(turn, { type: "done", stopReason: "aborted" });
      await this.stopClient();
    }
  }

  /**
   * Send one prompt. Its inputs are recorded as given to agy before it is sent (`before`: the record until then); if
   * agy refuses the prompt, or exits, before saying anything about it, it never took them, and the record goes back
   * to `before`, so the next request delivers them again with its own. If agy had stored them and then exited
   * without a word, the model sees the user's own message twice: accepted, since it is never a replayed reply.
   */
  private sendPrompt(turn: LiveTurn, blocks: unknown[], before: string[]): void {
    const client = this.client!;
    const id = ++this.promptSeq;
    turn.owner = id;
    const heard = this.heard;
    client.prompt(this.agySessionId!, blocks).then(
      (result) => {
        // A prompt a steer took over answers at once; only the owner's answer ends the turn.
        if (turn.owner !== id) return;
        this.replay = null;
        const stop = result?.stopReason;
        // agy gave up: its banner was the turn's last word, after the model's own work or with no model answering.
        if (turn.banner && stop === "end_turn" && (turn.answered || noTokens(result?.usage))) {
          this.push(turn, { type: "error", message: `Antigravity: ${turn.banner.failure}` });
          if (this.record) {
            this.record.lastGiveUp = turn.banner.text;
            writeRecord(this.sessionId, this.record);
          }
          return;
        }
        this.flushHeldBanner(turn);
        if (stop === "cancelled") this.push(turn, { type: "done", stopReason: "aborted", usage: result.usage });
        else if (stop === "max_tokens" || stop === "max_turn_requests") this.push(turn, { type: "done", stopReason: "length", usage: result.usage });
        else if (stop === "refusal") this.push(turn, { type: "error", message: "Antigravity's model refused to answer." });
        else this.push(turn, { type: "done", stopReason: "stop", usage: result?.usage });
      },
      (err: unknown) => {
        if (turn.owner !== id) return;
        if (this.heard === heard && this.record) this.commitInputs(before);
        this.push(turn, { type: "error", message: this.describeFailure(err) });
      },
    );
  }

  private describeFailure(err: unknown): string {
    if (err instanceof RpcClosedError || this.client?.exit) {
      const exit = this.client?.exit;
      const how = exit?.signal ? `signal ${exit.signal}` : exit?.code !== undefined && exit?.code !== null ? `exit code ${exit.code}` : "closed";
      return `Antigravity stopped in the middle of the reply (${how}). Sova doesn't retry it: send a new message to carry on.`;
    }
    if (isSignInRequired(err)) return REFUSE.signedOut;
    const msg = err instanceof Error ? err.message : String(err);
    if (/context|too long|token limit|prompt is too large/i.test(msg)) return `${ANTIGRAVITY_CONTEXT_FULL} (${msg})`;
    return `Antigravity: ${msg}`;
  }

  private commitInputs(hashes: string[]): void {
    if (!this.record) return;
    this.record.inputs = hashes;
    writeRecord(this.sessionId, this.record);
  }

  /** The tools agy may call now; a change is told to agy, and new or changed ones are described in the next prompt. */
  private async syncTools(tools: McpTool[]): Promise<string> {
    const before = this.record?.tools ?? {};
    const now: Record<string, string> = {};
    const changed: McpTool[] = [];
    for (const t of tools) {
      now[t.name] = toolDigest(t);
      if (before[t.name] !== now[t.name]) changed.push(t);
    }
    const removed = Object.keys(before).some((n) => !(n in now));
    this.tools = tools;
    if (!this.record) return "";
    if (changed.length === 0 && !removed) return "";
    this.record.tools = now;
    writeRecord(this.sessionId, this.record);
    this.mcp?.toolsChanged();
    return changed.length ? toolReference(changed, "Sova's tools changed: new or changed tools") : "";
  }

  private instructionsUpdate(systemPrompt: string): string {
    if (!this.record) return "";
    const h = sha(systemPrompt);
    if (this.record.system === h) return "";
    this.record.system = h;
    writeRecord(this.sessionId, this.record);
    return `<sova-instructions-update>\nSova's instructions for this chat changed. They now read:\n\n${systemPrompt}\n</sova-instructions-update>`;
  }

  /** The prompt's ACP content blocks: any update notes, then each user message's text and images. */
  private promptBlocks(_req: AgyTurnRequest, users: Extract<AgyMessage, { role: "user" }>[], ...notes: string[]): unknown[] {
    const out: unknown[] = [];
    for (const n of notes) if (n) out.push({ type: "text", text: n });
    for (const u of users) {
      for (const b of blocksOf(u.content)) {
        if (b.type === "text" && b.text) out.push({ type: "text", text: b.text });
        else if (b.type === "image") out.push({ type: "image", data: b.data, mimeType: b.mimeType });
      }
    }
    if (out.length === 0) out.push({ type: "text", text: "" });
    return out;
  }

  private async applyModel(req: AgyTurnRequest): Promise<void> {
    const client = this.client!;
    const sid = this.agySessionId!;
    if (req.model && this.current.model !== req.model) {
      const r = await client.setConfigOption(sid, "model", req.model);
      this.current.model = req.model;
      const level = selectOption(r?.configOptions, "thought_level");
      if (level?.current) this.current.effort = level.current;
    }
    if (req.effort && this.current.effort !== req.effort) {
      await client.setConfigOption(sid, "thought_level", req.effort);
      this.current.effort = req.effort;
    }
  }

  /** A running agy holding this chat's conversation: started, and the conversation opened or picked back up. */
  private async ensureSession(req: AgyTurnRequest): Promise<void> {
    if (this.client?.alive && this.agySessionId) return;
    await this.stopClient();
    const files = ensureProfile();
    const cwd = workFolder(this.sessionId);
    mkdirSync(dirname(cwd), { recursive: true, mode: 0o700 });
    mkdirSync(cwd, { recursive: true, mode: 0o700 });
    const mcp = new SovaMcpServer({
      tools: () => this.tools,
      onCall: (call) => this.onCall(call),
      onCancelled: (call) => this.onCallCancelled(call),
      serverName: SOVA_MCP_SERVER,
    });
    await mcp.ready();
    this.mcp = mcp;
    this.tools = req.tools;
    this.commands = null;
    const client = new AgyClient({
      cwd,
      profileDir: files.dir,
      extraEnv: mcp.env(RELAY_SOCKET_ENV, RELAY_TOKEN_ENV),
      onUpdate: (sid, update) => this.onUpdate(sid, update),
      onPermission: (p) => this.onPermission(p),
      onExit: () => this.onExit(client),
    });
    this.client = client;
    try {
      const init = await client.initialize();
      const version = init.agentInfo?.version ?? "";
      if (version && !versionAtLeast(version, ANTIGRAVITY_MIN_VERSION)) throw new AgyRefusal(`Antigravity ${version} is too old: Sova needs ${ANTIGRAVITY_MIN_VERSION} or newer. Update Antigravity.`);
      if (!canAppendSystemPrompt(init)) throw new AgyRefusal(REFUSE.noAppend);
      let session: AcpSession;
      if (this.record) {
        try {
          this.loadReplayed = false;
          session = await client.reopenSession(this.record.agySessionId, cwd);
        } catch (err) {
          if (err instanceof RpcCallError && /not\s*found/i.test(err.message)) throw new AgyRefusal(REFUSE.lost);
          throw err;
        }
        this.agySessionId = this.record.agySessionId;
        // agy may replay the loaded conversation late, inside the next turn: what to recognise and drop. Only when
        // nothing was replayed during the load itself.
        this.replay = this.loadReplayed ? null : { text: priorText(req.messages, "text"), thinking: priorText(req.messages, "thinking"), active: false };
      } else {
        const append = [req.systemPrompt, toolReference(req.tools)].filter(Boolean).join("\n\n");
        session = await client.startConversation(cwd, append);
        this.agySessionId = session.sessionId;
        const tools: Record<string, string> = {};
        for (const t of req.tools) tools[t.name] = toolDigest(t);
        this.record = { v: 1, agySessionId: session.sessionId, inputs: [], system: sha(req.systemPrompt), tools };
        writeRecord(this.sessionId, this.record);
      }
      noteModels(session, init.agentInfo?.version);
      // agy starts every opened session on its defaults: the chat's model and level are set again before a prompt.
      const model = selectOption(session.configOptions, "model");
      const level = selectOption(session.configOptions, "thought_level");
      this.current = { ...(model?.current ? { model: model.current } : {}), ...(level?.current ? { effort: level.current } : {}) };
      await this.checkAgent();
    } catch (err) {
      await this.stopClient();
      if (err instanceof AgyRefusal) throw err;
      const e = err as NodeJS.ErrnoException;
      if (client.exit?.error && (client.exit.error as NodeJS.ErrnoException).code === "ENOENT") throw new AgyRefusal(REFUSE.notInstalled);
      if (e?.code === "ENOENT") throw new AgyRefusal(REFUSE.notInstalled);
      if (isSignInRequired(err)) throw new AgyRefusal(REFUSE.signedOut);
      throw new AgyRefusal(`Antigravity couldn't start: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Sova's agent must be the one running: agy accepts an unknown agent name silently and runs its default one. */
  private async checkAgent(): Promise<void> {
    if (!this.commands) {
      await Promise.race([new Promise<void>((r) => (this.commandsSeen = r)), new Promise<void>((r) => setTimeout(r, this.o.agentCheckMs ?? 3_000))]);
      this.commandsSeen = null;
    }
    // No list at all: the pre-tool hook still refuses every built-in, so the chat may run.
    if (this.commands && this.commands.some((c) => DEFAULT_AGENT_COMMANDS.includes(c))) throw new AgyRefusal(REFUSE.agentMissing);
  }

  private onUpdate(sid: string, update: AcpUpdate): void {
    if (this.agySessionId && sid && sid !== this.agySessionId) return;
    const kind = update.sessionUpdate;
    // Anything about the conversation's content means agy took the prompt it answers (its command and option lists
    // come with any session, prompted or not).
    if (kind !== "available_commands_update" && kind !== "config_option_update") this.heard++;
    if (kind === "available_commands_update") {
      const list = (update as { availableCommands?: { name?: string }[] }).availableCommands;
      this.commands = Array.isArray(list) ? list.map((c) => String(c?.name ?? "")) : [];
      this.commandsSeen?.();
      return;
    }
    if (kind === "usage_update") {
      const used = Number((update as { used?: unknown }).used);
      const size = Number((update as { size?: unknown }).size);
      if (Number.isFinite(used) && Number.isFinite(size)) {
        this.context = { used, size: size > 0 ? size : DEFAULT_CONTEXT_WINDOW };
        if (this.live) this.push(this.live, { type: "context", used, size: this.context.size });
      }
      return;
    }
    const turn = this.live;
    if (!turn) {
      // History replayed by session/load, or chatter between turns.
      if (kind === "user_message_chunk" || kind === "agent_message_chunk") this.loadReplayed = true;
      return;
    }
    const content = (update as { content?: { type?: string; text?: string } }).content;
    // The loaded conversation's history arriving late, inside this turn (agy's own replay of earlier steps).
    if (this.replay && !this.replay.active) {
      // A late replay opens with the conversation's first user message; a turn that opens otherwise has none.
      if (kind === "user_message_chunk") {
        this.replay.active = true;
        return;
      }
      if (kind === "agent_message_chunk" || kind === "agent_thought_chunk" || kind === "tool_call") this.replay = null;
    }
    if (this.replay?.active && !turn.answered) {
      if (kind === "user_message_chunk" || kind === "tool_call" || kind === "tool_call_update") return;
      if ((kind === "agent_message_chunk" || kind === "agent_thought_chunk") && content?.type === "text" && content.text) {
        const which = kind === "agent_message_chunk" ? "text" : "thinking";
        const rest = replayed(this.replay[which], content.text);
        if (rest !== null) {
          this.replay[which] = rest;
          return;
        }
        // An earlier give-up's banner in the history: never this turn's text (a banner of this turn's own comes last,
        // after the replay; a banner seen here that nothing follows still ends the turn as its error).
        if (which === "text" && agyErrorBanner(content.text)) {
          turn.banner = { text: content.text, failure: agyErrorBanner(content.text)!, stale: true };
          return;
        }
      }
      this.replay = null;
    }
    if (kind === "agent_message_chunk" && content?.type === "text" && content.text) {
      // agy gives up on a reply (Google's 429 after its own retries, an executor error) by sending its error as an
      // ordinary text chunk and ending the prompt end_turn: ACP carries no other sign of it (agy 1.5.25: no error, no
      // other stopReason, no _meta, no update kind of its own). A chunk that is that banner alone is held back, and
      // ends the reply as an error only if it is the turn's last word: after the model's own work in the turn (a
      // give-up on a later step, whose tokens the prompt then counts), or as the turn's only content with no tokens
      // used (no model answered). Anything after it, or a banner-shaped whole reply that cost tokens, is the model's
      // own text after all.
      // agy also sends a banner again: the last give-up's, as a later prompt starts (seen on 1.5.25), twice in one
      // turn, or inside a conversation's history replay. A banner after a banner replaces it; a banner that opens the
      // turn and repeats the last give-up is dropped once the model says anything else. Neither is ever reply text.
      const failure = agyErrorBanner(content.text);
      if (failure) {
        const stale = !turn.answered && !turn.banner && content.text.trim() === (this.record?.lastGiveUp ?? "").trim();
        turn.banner = { text: content.text, failure, stale };
        return;
      }
      this.flushHeldBanner(turn);
      turn.answered = true;
      this.push(turn, { type: "text", delta: content.text });
    }
    else if (kind === "agent_thought_chunk" && content?.type === "text" && content.text) {
      this.flushHeldBanner(turn);
      turn.answered = true;
      this.push(turn, { type: "thinking", delta: content.text });
    } else if (kind === "tool_call") {
      this.flushHeldBanner(turn);
      turn.answered = true;
    }
    if (kind === "tool_call_update" || kind === "tool_call") {
      const u = update as { status?: string; title?: string; name?: string; content?: unknown };
      if (u.status === "failed" && /denied by pre-tool hook/i.test(JSON.stringify(u.content ?? ""))) this.o.onBuiltinRefused?.(this.sessionId, String(u.name ?? u.title ?? "?"));
    }
  }

  private onCall(call: HeldCall): void {
    this.replay = null; // a tool call is the turn's own work: any replay is over
    const turn = this.live;
    if (!turn || turn.ended) {
      call.answer({ content: [{ type: "text", text: "This Sova chat isn't in a reply right now." }], isError: true });
      return;
    }
    const id = `agy_${randomBytes(4).toString("hex")}_${call.key}`;
    turn.held.set(id, call);
    this.flushHeldBanner(turn);
    turn.answered = true;
    this.push(turn, { type: "toolCall", id, name: call.name, arguments: call.arguments });
    // End the pi message after a short grace, so calls agy sends together run together.
    if (turn.toolTimer) clearTimeout(turn.toolTimer);
    turn.toolTimer = setTimeout(() => {
      turn.toolTimer = null;
      this.push(turn, { type: "done", stopReason: "toolUse" });
    }, this.o.toolGraceMs ?? 40);
  }

  private onCallCancelled(call: HeldCall): void {
    const turn = this.live;
    if (!turn) return;
    for (const [id, held] of turn.held) if (held === call) turn.held.delete(id);
  }

  private onPermission(p: PermissionRequest): string | null {
    // The hook approves Sova's calls before agy asks; anything that still asks is allowed only if it is Sova's.
    const tc = p.toolCall ?? {};
    const name = String((tc as { name?: unknown }).name ?? "");
    const raw = ((tc as { rawInput?: unknown }).rawInput ?? (tc as { args?: unknown }).args ?? {}) as { ServerName?: unknown };
    const ours = name.startsWith(`mcp_${SOVA_MCP_SERVER}_`) || (name === "call_mcp_tool" && raw.ServerName === SOVA_MCP_SERVER);
    const pick = (p.options ?? []).find((o) => (ours ? o.kind === "allow_once" : o.kind === "reject_once"));
    if (!ours) this.o.onBuiltinRefused?.(this.sessionId, name || String((tc as { title?: unknown }).title ?? "?"));
    return pick?.optionId ?? null;
  }

  private onExit(client: AgyClient): void {
    if (this.client !== client) return;
    const turn = this.live;
    this.client = null;
    this.agySessionId = null;
    this.mcp?.close();
    this.mcp = null;
    if (turn && !turn.ended) {
      const exit = client.exit;
      const how = exit?.error ? exit.error.message : exit?.signal ? `signal ${exit.signal}` : `exit code ${exit?.code}`;
      this.push(turn, { type: "error", message: `Antigravity stopped in the middle of the reply (${how}). Sova doesn't retry it: send a new message to carry on.` });
    }
  }

  private async stopClient(): Promise<void> {
    const client = this.client;
    const mcp = this.mcp;
    this.client = null;
    this.agySessionId = null;
    this.mcp = null;
    if (this.live) this.endTurn(this.live);
    mcp?.close();
    if (client) await client.stop();
  }

  private armIdle(): void {
    this.clearIdle();
    if (!this.client || this.disposed) return;
    this.idleTimer = setTimeout(() => void this.stopClient(), this.o.idleMs ?? 10 * 60_000);
    this.idleTimer.unref?.();
  }

  private clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  /** The context agy last reported for this chat. */
  get contextFill(): { used: number; size: number } | null {
    return this.context;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.clearIdle();
    await this.stopClient();
  }
}

/**
 * Keep the stored model list as agy reports it at this chat's start (a model Google added or removed), keeping the
 * thinking levels already known; a model new to the list gets the levels agy shows for the current one.
 */
function noteModels(session: AcpSession, version: string | undefined): void {
  try {
    const models = selectOption(session.configOptions, "model");
    if (!models || models.values.length === 0) return;
    const catalog = loadAntigravityCatalog();
    const known = new Map(catalog.models.map((m) => [m.id, m]));
    const ids = models.values.map((v) => v.value);
    if (ids.length === catalog.models.length && ids.every((id) => known.has(id))) return;
    const level = selectOption(session.configOptions, "thought_level");
    const levels = (level?.values ?? []).map((v) => v.value);
    saveAntigravityCatalog({
      ...catalog,
      models: models.values.map((v) => known.get(v.value) ?? { id: v.value, name: v.name, efforts: levels, ...(level?.current ? { defaultEffort: level.current } : {}) }),
      ...(version ? { version } : {}),
      at: Date.now(),
    });
  } catch {
    /* the list is a convenience; the chat goes on */
  }
}

/**
 * agy's error banner, as it sends it in place of a reply: `⚠ <CODE> (code <n>): <message>` alone in a text chunk
 * (seen on agy 1.5.25 for Google's 429 RESOURCE_EXHAUSTED after its own retries). The error without the mark, or
 * null for ordinary text.
 */
/** The text (or thinking) of a conversation's earlier assistant messages, joined in order: what a replay repeats. */
function priorText(messages: AgyMessage[], kind: "text" | "thinking"): string {
  let out = "";
  for (const m of messages) {
    if (m.role !== "assistant") continue;
    for (const b of m.content) {
      if (kind === "text" && b.type === "text") out += b.text;
      else if (kind === "thinking" && b.type === "thinking") out += b.thinking;
    }
  }
  return out;
}

/** What is left of `expected` once `chunk` is taken off its start (whitespace aside), or null if it doesn't continue it. */
function replayed(expected: string, chunk: string): string | null {
  const want = chunk.trim();
  if (!want) return expected;
  const at = expected.indexOf(want);
  if (at < 0 || expected.slice(0, at).trim() !== "") return null;
  return expected.slice(at + want.length);
}

/** A prompt's usage that counts no token at all (absent included). */
function noTokens(usage: AcpPromptResult["usage"] | undefined): boolean {
  return !usage || Object.values(usage).every((v) => !v);
}

export function agyErrorBanner(text: string): string | null {
  const m = /^\s*\u26a0\ufe0f?\s*([A-Z][A-Z0-9_]*) \(code (\d+)\):[ \t]*([^\n]*?)\s*$/.exec(text);
  return m ? `${m[1]} (code ${m[2]}): ${m[3]}`.trim() : null;
}

function toMcpResult(r: Extract<AgyMessage, { role: "toolResult" }>): McpCallResult {
  const content: McpCallResult["content"] = [];
  for (const b of r.content) {
    if (b.type === "text") content.push({ type: "text", text: b.text });
    else if (b.type === "image") content.push({ type: "image", data: b.data, mimeType: b.mimeType });
  }
  if (content.length === 0) content.push({ type: "text", text: r.isError ? "The tool failed." : "(no output)" });
  return { content, ...(r.isError ? { isError: true } : {}) };
}

// ---------------------------------------------------------------------------------------------------------------
// The process's bridges, one per pi session (shared by every copy of this module)

const REGISTRY = Symbol.for("sova.antigravity.bridges");
type Registry = { bridges: Map<string, AgyBridge>; hooked: boolean; options: BridgeOptions };

function registry(): Registry {
  const g = globalThis as unknown as Record<symbol, Registry | undefined>;
  const r = (g[REGISTRY] ??= { bridges: new Map(), hooked: false, options: {} });
  if (!r.hooked) {
    r.hooked = true;
    // agy copies never outlive the chat process: each is closed (its input ends, then TERM) at exit.
    const stopAll = () => {
      for (const b of r.bridges.values()) void b.dispose();
    };
    process.once("exit", stopAll);
    process.once("SIGTERM", stopAll);
  }
  return r;
}

/** Options every bridge made from now on gets (tests shorten the waits). */
export function setBridgeOptions(options: BridgeOptions): void {
  registry().options = options;
}

export function getAgyBridge(sessionId: string): AgyBridge {
  const r = registry();
  let b = r.bridges.get(sessionId);
  if (!b) r.bridges.set(sessionId, (b = new AgyBridge(sessionId, r.options)));
  return b;
}

export async function disposeAgyBridge(sessionId: string): Promise<void> {
  const r = registry();
  const b = r.bridges.get(sessionId);
  r.bridges.delete(sessionId);
  await b?.dispose();
}

export async function disposeAllAgyBridges(): Promise<void> {
  const r = registry();
  const all = [...r.bridges.values()];
  r.bridges.clear();
  await Promise.all(all.map((b) => b.dispose()));
}
