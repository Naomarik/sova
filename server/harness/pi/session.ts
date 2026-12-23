// The driving session on pi (§app.harness/session): the contract's HarnessSession over a pi runtime's
// AgentSession, for a hosted chat (server/chat-manager.ts). Every member looks the runtime's session up again
// at the call, and every pi method by property at the call: nothing is bound or cached, so a session the
// runtime swapped in, or a method a test replaced after open, is the one used. Events pass through pi's own
// subscribe, one pi listener per Sova listener, mapped inside it: same order, same tick.
import { mcpToolOf } from "./mcp-tools";
import { modesEntries, type ModesEntries } from "./own-code";
import type { AgentSession, AgentSessionRuntime } from "@earendil-works/pi-coding-agent";
import type {
  CommandOwner,
  CompactHooks,
  CompactOutcome,
  EntryId,
  HarnessCommand,
  HarnessEvent,
  HarnessModel,
  HarnessPartEdge,
  HarnessQueue,
  HarnessReplySummary,
  HarnessResources,
  HarnessSession,
  HarnessStreamDelta,
  HarnessToolInfo,
  HEntry,
  ImageInput,
  InputSource,
  JsonSchema,
  OwnedCommand,
  RewindHooks,
  RewindOutcome,
  SendOptions,
  SessionState,
  ToolSpec,
} from "../../../shared/harness";
import { commandContextOf, ownedCommand } from "./commands";
import { compactSession, rewindSession } from "./history-ops";
import { historyOf, liveHistory, toHEntry } from "./reader";
import { resourcesOf } from "./resources";
import { piShell, sandboxOf } from "./shell";
import { piSessionState } from "./state";
import { fromPiTool } from "./tools";
import { isSkillOff, loadoutOnBranch } from "../../session-loadout";
import { offeredSkills } from "../../subfolder-skills";
import { steerTicket } from "./steer-ticket";
import { antigravityPickRefusal, stopAntigravityTurn } from "./antigravity";
import { fireworksTwin } from "./fireworks";
import { FIREWORKS_PROVIDER, fireworksModelName } from "../../../shared/fireworks";
import { ANTIGRAVITY_SWITCH_REASON, canSwitchModel, isRetiredGoogleProvider, providerOfRef, RETIRED_GOOGLE_REFUSAL } from "../../../shared/antigravity";
import { watchUserMessages } from "./turns";
import { v1Frame, writtenEntryId } from "./wire";

/** Sova's input sources in pi's words (what extensions' input handlers are told). */
const PI_SOURCE = { user: "interactive", queued: "rpc", system: "extension" } as const satisfies Record<InputSource, string>;

/** SendOptions' keys in pi's prompt options. */
const PI_OPTION = { images: "images", source: "source", delivery: "streamingBehavior", expand: "expandPromptTemplates", onAccepted: "preflightResult" } as const;

/** pi's options for a send, keyed in the caller's order (pi reads them by name; the order is only what a
    recording of the call shows). */
function piOptions(o: SendOptions): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(o) as [keyof SendOptions, unknown][]) {
    const name = PI_OPTION[key];
    if (!name) continue;
    if (key === "source") out[name] = value === undefined ? undefined : PI_SOURCE[value as InputSource];
    // P15: pi 1.0 passes a disposition ("started" | "queued" | "handled"); the contract drops it.
    else if (key === "onAccepted") out[name] = value === undefined ? undefined : (_disposition: unknown) => (value as () => void)();
    else out[name] = value;
  }
  return out;
}

/** pi's event names, in Sova's words. */
const NAMES: Record<string, HarnessEvent["type"]> = {
  agent_start: "run.start",
  agent_end: "run.end",
  agent_settled: "run.settled",
  turn_start: "turn.start",
  turn_end: "turn.end",
  message_start: "message.start",
  message_update: "message.update",
  message_end: "message.end",
  tool_execution_start: "tool.start",
  tool_execution_update: "tool.update",
  tool_execution_end: "tool.end",
  queue_update: "queue",
  compaction_start: "compaction.start",
  compaction_end: "compaction.end",
  auto_retry_start: "retry.start",
  auto_retry_end: "retry.end",
  entry_appended: "entry.appended",
};

/** A stored message's text blocks, joined as pi stores them; a string content is itself. */
function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((b) => b?.type === "text" && typeof b.text === "string")
    .map((b) => b.text as string)
    .join("\n");
}

/** The pieces of pi's assistant-message stream the stream guard counts (pi-ai's AssistantMessageEvent). */
const STREAM_KIND = { toolcall_delta: "tool-call", text_delta: "text", thinking_delta: "thinking" } as const;

/** A part of pi's assistant-message stream starting or ending (pi-ai's AssistantMessageEvent). */
const STREAM_EDGE: Record<string, HarnessPartEdge> = {
  toolcall_start: "tool-call.start",
  toolcall_end: "tool-call.end",
  text_start: "text.start",
  text_end: "text.end",
  thinking_start: "thinking.start",
  thinking_end: "thinking.end",
};

/** A message_update's stream piece: a part's start or end, the characters the stream guard counts, or a sign that a
    hidden think goes on (pi-config's claude-code provider sends it as an empty thinking_delta). */
function streamDeltaOf(e: { type?: string; contentIndex?: number; delta?: unknown } | undefined): HarnessStreamDelta | undefined {
  if (!e) return undefined;
  const edge = Object.hasOwn(STREAM_EDGE, e.type ?? "") ? STREAM_EDGE[e.type!] : undefined;
  if (edge) return { kind: edge, index: e.contentIndex };
  if (e.type === "thinking_delta" && e.delta === "") return { kind: "thinking.sign", index: e.contentIndex };
  const kind = Object.hasOwn(STREAM_KIND, e.type ?? "") ? STREAM_KIND[e.type as keyof typeof STREAM_KIND] : undefined;
  return kind ? { kind, index: e.contentIndex, delta: typeof e.delta === "string" ? e.delta : "" } : undefined;
}

/** The diagnostic a provider leaves on a reply whose timing is no measurement (pi-config's claude-code
    provider: a CLI retry of a rejected tool call inside the reply). */
export const MEASUREMENT_INVALID_DIAGNOSTIC = "measurement-invalid";

const STOPS = new Set(["stop", "length", "toolUse", "error", "aborted"]);
const count = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined);
const word = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

/** A finished assistant message (pi-ai's AssistantMessage, public fields only) as the reply summary reply
    timing reads; undefined when it names no provider or model. */
export function replySummaryOf(message: unknown): HarnessReplySummary | undefined {
  const m = message as {
    role?: unknown;
    provider?: unknown;
    model?: unknown;
    responseModel?: unknown;
    stopReason?: unknown;
    usage?: { output?: unknown; reasoning?: unknown };
    thinkingLevel?: unknown;
    providerThinkingLevel?: unknown;
    diagnostics?: unknown;
  } | null;
  if (!m || m.role !== "assistant") return undefined;
  const provider = word(m.provider);
  const model = word(m.model);
  if (!provider || !model) return undefined;
  const stop = typeof m.stopReason === "string" && STOPS.has(m.stopReason) ? (m.stopReason as HarnessReplySummary["stop"]) : "other";
  const out: HarnessReplySummary = { provider, model, stop, output: count(m.usage?.output) ?? 0 };
  const responseModel = word(m.responseModel);
  if (responseModel) out.responseModel = responseModel;
  const reasoning = count(m.usage?.reasoning);
  if (reasoning !== undefined) out.reasoning = reasoning;
  const effort = word(m.thinkingLevel);
  if (effort) out.effort = effort;
  const providerEffort = word(m.providerThinkingLevel);
  if (providerEffort) out.providerEffort = providerEffort;
  if (Array.isArray(m.diagnostics)) {
    const d = m.diagnostics.find((x) => (x as { type?: unknown } | null)?.type === MEASUREMENT_INVALID_DIAGNOSTIC) as { details?: { reason?: unknown } } | undefined;
    if (d) out.invalid = word(d.details?.reason) ?? MEASUREMENT_INVALID_DIAGNOSTIC;
  }
  return out;
}

/** What a request-start hook hears: the agent's own request is about to go out, at `at` (ms epoch). */
type RequestListener = (at: number) => void;
type PiStreamFn = ((model: unknown, context: unknown, options?: { onPayload?: (...a: any[]) => unknown }) => unknown) & { [REQUESTS]?: Set<RequestListener> };
const REQUESTS = Symbol.for("sova.harness.request-start");

/**
 * P24: hear the agent's own requests go out. The agent's stream function is wrapped (once per function:
 * a replaced one is wrapped again) so the options it hands the provider carry an `onPayload` that tells
 * the listeners, then runs the agent's own. A provider calls `onPayload` just before sending, after any
 * wait for a provider slot (pi-ai's providers and the claude-code provider alike), and only the agent's
 * requests carry the agent's options: a side call (a title, a compaction summary) never does. A cache
 * warm reuses a past request's options, so it can call it again later; reply timing ignores a start
 * heard outside a reply's wait (server/reply-timing.ts).
 */
export function hearRequests(agent: { streamFunction: PiStreamFn }, fn: RequestListener): () => void {
  let wrapped = agent.streamFunction;
  if (!wrapped[REQUESTS]) agent.streamFunction = wrapped = heardStream(wrapped, new Set());
  const set = wrapped[REQUESTS]!;
  set.add(fn);
  return () => set.delete(fn);
}

/** `orig` with an `onPayload` in its options that tells `listeners`, then runs the caller's own. */
function heardStream(orig: PiStreamFn, listeners: Set<RequestListener>): PiStreamFn {
  const wrapped = ((model, context, options) => {
    const own = options?.onPayload;
    const onPayload = (...args: any[]) => {
      const at = Date.now();
      for (const l of [...listeners]) {
        try {
          l(at);
        } catch {
          // a listener's failure never touches the request
        }
      }
      return own?.(...args);
    };
    return orig(model, context, { ...options, onPayload });
  }) as PiStreamFn;
  wrapped[REQUESTS] = listeners;
  return wrapped;
}

/** After something replaced the agent's stream function (a test double), keep telling the listeners the
    one it replaced told. */
export function keepHearingRequests(agent: { streamFunction: PiStreamFn }, replaced: unknown): void {
  const listeners = (replaced as PiStreamFn | undefined)?.[REQUESTS];
  if (listeners && !agent.streamFunction[REQUESTS]) agent.streamFunction = heardStream(agent.streamFunction, listeners);
}

/** A pi tool event's call id and tool name, when it names them. */
const toolCallOf = (event: { [k: string]: unknown }): { callId?: string; name?: string } => ({
  ...(typeof event.toolCallId === "string" && event.toolCallId ? { callId: event.toolCallId } : {}),
  ...(typeof event.toolName === "string" && event.toolName ? { name: event.toolName } : {}),
});

/** One pi event as the HarnessEvent it is (exactly one per event). */
export function harnessEventOf(event: { type: string; [k: string]: any }): HarnessEvent {
  const frame = () => v1Frame(event);
  const type = NAMES[event.type] ?? "other";
  switch (type) {
    case "message.start":
    case "message.end": {
      const message = event.message as { role?: unknown; content?: unknown; customType?: unknown } | undefined;
      const role = message?.role === "user" ? "user" : message?.role === "assistant" ? "assistant" : "other";
      const noteType = message?.role === "custom" && typeof message.customType === "string" ? message.customType : undefined;
      const reply = type === "message.end" && role === "assistant" ? replySummaryOf(message) : undefined;
      return {
        type,
        frame,
        role,
        ...(role === "user" ? { text: messageText(message!.content) } : {}),
        ...(noteType !== undefined ? { noteType } : {}),
        handle: message ?? undefined,
        ...(reply ? { reply } : {}),
      } as HarnessEvent;
    }
    case "message.update": {
      const message = event.message as { role?: unknown } | undefined;
      const role = message?.role === "user" ? "user" : message?.role === "assistant" ? "assistant" : "other";
      const stream = streamDeltaOf(event.assistantMessageEvent);
      return { type, frame, role, handle: message ?? undefined, ...(stream ? { stream } : {}) };
    }
    case "queue":
      return { type, frame, steering: event.steering, followUp: event.followUp };
    case "compaction.end":
      return { type, frame, wrote: typeof event.result === "object" && event.result !== null, willRetry: event.willRetry === true };
    case "entry.appended":
      return event.entry ? { type, frame, entry: toHEntry(event.entry) } : { type: "other", frame };
    case "tool.start": {
      // A server's tool: its row reads the server and the tool (§app.mcp/in-a-chat).
      const mcp = typeof event.toolName === "string" ? mcpToolOf(event.toolName) : undefined;
      if (mcp) event.mcp = mcp;
      const op = typeof event.args === "object" && event.args !== null && typeof event.args.op === "string" ? event.args.op : undefined;
      return { type, frame, ...toolCallOf(event), ...(op !== undefined ? { op } : {}), ...(typeof event.parentToolCallId === "string" ? { nested: true } : {}) };
    }
    case "tool.end":
      return { type, frame, ...toolCallOf(event), ...(typeof event.parentToolCallId === "string" ? { nested: true } : {}) };
    case "tool.update":
      return typeof event.parentToolCallId === "string" ? { type, frame, nested: true } : { type, frame };
    default:
      return { type, frame } as HarnessEvent;
  }
}

/** P4: pi refused a send because a run was already going (the session's own check without a mid-run
    delivery, or the agent's, after another run won the race). */
export function isAlreadyProcessing(err: unknown): boolean {
  return err instanceof Error && /already processing/i.test(err.message);
}

/** A pi Model's `input` lists "image". */
const takesImages = (m: { input?: unknown }): boolean => Array.isArray(m.input) && m.input.includes("image");

/** The pi Model behind each model handle this session gave out. */
const piModels = new WeakMap<HarnessModel, unknown>();

/** pi SourceInfo.scope → rpc get_commands `location` ("temporary" = an explicit CLI or settings path). */
function sourceLocation(info: { scope: string } | undefined): string | undefined {
  if (!info) return undefined;
  return info.scope === "temporary" ? "path" : info.scope;
}

/** Where a tool comes from, by its pi source path: `builtin:<name>` is pi's own; an angle-bracket path
    (`<inline:name>`, an extension factory, or `<sdk:name>`, a custom tool) is Sova's runtime's; a file is an
    extension, named by its folder (`…/remote/index.ts` → `remote`) or its file (`…/btw.ts` → `btw`). Sova's own modules
    in the mode extension's slots (own-code.ts) go by the name of the file each stands in for: who runs a chat's
    modes doesn't show. */
export function toolSource(path: string | undefined, entries: ModesEntries = modesEntries()): Pick<HarnessToolInfo, "source" | "origin"> {
  if (!path) return { source: "extension" };
  if (path === entries.entry) return { source: "extension", origin: "mode" };
  if (path === entries.projectToolsWorker) return { source: "extension", origin: "project-tools-worker" };
  if (path === entries.specWorker) return { source: "extension", origin: "spec-worker" };
  if (path.startsWith("builtin:")) return { source: "builtin" };
  if (path.startsWith("<") && path.endsWith(">")) {
    const [kind, name] = path.slice(1, -1).split(":");
    return kind === "inline" && name && !/^\d+$/.test(name) ? { source: "sova", origin: name } : { source: "sova" };
  }
  const parts = path.split(/[\\/]/).filter(Boolean);
  const file = parts.at(-1) ?? "";
  const stem = file.replace(/\.[cm]?[jt]s$/, "");
  const origin = stem === "index" ? parts.at(-2) : stem;
  return origin ? { source: "extension", origin } : { source: "extension" };
}

type Runtime = Pick<AgentSessionRuntime, "session" | "services">;

export class PiHarnessSession implements HarnessSession {
  constructor(private readonly runtime: Runtime) {}

  /** The runtime's session now. */
  private get s(): AgentSession {
    return this.runtime.session;
  }

  get id(): string {
    return this.s.sessionManager.getSessionId();
  }
  get cwd(): string {
    return this.s.sessionManager.getCwd();
  }
  leafId(): EntryId | null {
    return this.s.sessionManager.getLeafId() ?? null;
  }
  branch(): HEntry[] {
    const sm = this.s.sessionManager;
    return liveHistory(sm, "branch", sm.getBranch());
  }
  entries(): HEntry[] {
    const sm = this.s.sessionManager;
    return liveHistory(sm, "entries", sm.getEntries());
  }
  entry(id: EntryId): HEntry | undefined {
    return toHEntry(this.s.sessionManager.getEntry(id)) ?? undefined;
  }
  hasEntry(id: EntryId): boolean {
    return this.s.sessionManager.getEntry(id) !== undefined;
  }
  /** Read once pi has persisted the message: its listeners run before the write (P12). */
  persistedId(handle: unknown): EntryId | null {
    return writtenEntryId(this.s, handle) ?? null;
  }
  get state(): SessionState {
    return piSessionState(this.s.sessionManager);
  }

  isRunning(): boolean {
    return this.s.isStreaming;
  }
  isCompacting(): boolean {
    return this.s.isCompacting;
  }
  /** P5: a prompt made while agent_settled is emitted is deferred. */
  inSettleWindow(): boolean {
    return (this.s as unknown as { _isEmittingAgentSettled?: boolean })._isEmittingAgentSettled === true;
  }
  model(): HarnessModel | null {
    const m = this.s.model;
    return m ? { ref: `${m.provider}/${m.id}`, provider: m.provider, id: m.id, images: takesImages(m) } : null;
  }
  thinking(): string {
    return this.s.thinkingLevel;
  }

  /** P15: resolves at turn end; `onAccepted` is pi's preflight. P4: mid-run without `delivery`, pi refuses
      with "already processing". */
  send(text: string, o?: SendOptions): Promise<void> {
    return o ? this.s.prompt(text, piOptions(o) as Parameters<AgentSession["prompt"]>[1]) : this.s.prompt(text);
  }
  /** pi 1.0's steer resolves to a disposition ("queued" | "handled"); the contract drops it. */
  async steer(text: string, images?: ImageInput[], o?: { source?: InputSource }): Promise<void> {
    await (o ? this.s.steer(text, images, piOptions(o) as Parameters<AgentSession["steer"]>[2]) : this.s.steer(text, images));
  }
  /** P9: `hasQueued` is the agent's real queue, the rest the session's mirror. */
  get queue(): HarnessQueue {
    return {
      hasQueued: () => this.s.agent.hasQueuedMessages(),
      mirrorTotal: () => this.s.getSteeringMessages().length + this.s.getFollowUpMessages().length,
      mirrorFor: (kind) => (kind === "steer" ? this.s.getSteeringMessages() : this.s.getFollowUpMessages()).length,
      mirrorHas: (kind, text) => (kind === "steer" ? this.s.getSteeringMessages() : this.s.getFollowUpMessages()).includes(text),
      clear: () => this.s.clearQueue(),
      continue: () => this.s.agent.continue(),
      // P29: one handed steer taken back out of both of pi's copies (steer-ticket.ts).
      steerTicket: () => steerTicket(this.s),
    };
  }
  abort(): Promise<void> {
    // An Antigravity chat's agy turn is cancelled too, also while pi runs a tool and no model request is open.
    stopAntigravityTurn(this.s.model, this.s.sessionId);
    return this.s.abort();
  }
  /** P40: pi's `!`, run as its RPC mode runs it (shell.ts). */
  readonly shell = piShell(() => this.s, () => sandboxOf(this.runtime.services));

  /** P10: navigateTree, then the marker (history-ops.ts rewindSession). */
  rewindTo(entryId: EntryId, hooks: RewindHooks): Promise<RewindOutcome> {
    return rewindSession(this.s, entryId, hooks);
  }
  /** P2/P3: pi's compact() with its write wrapped (history-ops.ts compactSession). */
  compact(instructions: string | undefined, hooks: CompactHooks): Promise<CompactOutcome> {
    return compactSession(this.s, instructions, hooks);
  }

  async findModel(ref: string): Promise<{ ok: true; model: HarnessModel } | { ok: false; error: string }> {
    // Never a provider that reuses Antigravity's or the Gemini CLI's sign-in to call Google directly (§app/antigravity-provider).
    if (isRetiredGoogleProvider(providerOfRef(ref))) return { ok: false, error: RETIRED_GOOGLE_REFUSAL };
    // Settings → Experimental's switch is off: no Antigravity model is picked (a chat already on one keeps it).
    const off = antigravityPickRefusal(ref);
    if (off) return { ok: false, error: off };
    // No replay in this version: an Antigravity chat with messages keeps its model, and a chat with messages can't move onto one.
    const current = this.s.model ? `${this.s.model.provider}/${this.s.model.id}` : null;
    if (!canSwitchModel(current, ref, this.s.messages.some((m) => m.role === "user"))) return { ok: false, error: ANTIGRAVITY_SWITCH_REASON };
    const models = this.runtime.services.modelRuntime;
    // A US Fireworks model hidden by its standard one still works: a chat on it, and the workers it starts, keep it.
    const found = (await models.getAvailable()).find((m) => `${m.provider}/${m.id}` === ref) ?? (await fireworksTwin(ref));
    if (!found) {
      const fireworks = fireworksModelName(ref);
      if (fireworks && ref.startsWith(`${FIREWORKS_PROVIDER}/`)) return { ok: false, error: `${fireworks} isn't available with the Fireworks key in use here. Settings → Models lists the ones that are.` };
      const known = models.getModel(ref.split("/")[0] ?? "", ref.slice(ref.indexOf("/") + 1));
      return { ok: false, error: known ? `No credentials configured for ${ref}` : `Unknown model: ${ref || "(empty ref)"}` };
    }
    const model: HarnessModel = { ref, provider: found.provider, id: found.id, images: takesImages(found) };
    piModels.set(model, found);
    return { ok: true, model };
  }
  setModel(model: HarnessModel): Promise<void> {
    const found = piModels.get(model);
    if (!found) throw new Error(`Not a model this session found: ${model.ref}`);
    return this.s.setModel(found as Parameters<AgentSession["setModel"]>[0]);
  }
  setThinking(level: string): void {
    this.s.setThinkingLevel(level as Parameters<AgentSession["setThinkingLevel"]>[0]);
  }
  activeTools(): string[] {
    return this.s.getActiveToolNames();
  }
  setActiveTools(names: readonly string[]): void {
    this.s.setActiveToolsByName(names as string[]);
  }
  /** P19: pi's public way to rebuild the base prompt options from the loader's parts, the tool set passed
      back unchanged. */
  refreshSystemPrompt(): void {
    const s = this.s;
    s.setActiveToolsByName(s.getActiveToolNames());
  }
  registeredTools(): string[] {
    return this.s.extensionRunner.getAllRegisteredTools().map((r) => r.definition.name);
  }
  /** P22: the agent's tools are the declared set as the loadout left it (descriptions a `prepareLoadout` hook
      changed included); the loadout's hidden declarations never reach a request. Each one's source is the
      registry's (getAllTools). */
  declaredTools(): HarnessToolInfo[] {
    const s = this.s;
    const hidden = (s as unknown as { _hiddenDeclarations?: ReadonlySet<string> })._hiddenDeclarations;
    const paths = new Map(s.getAllTools().map((t) => [t.name, t.sourceInfo?.path]));
    return s.agent.state.tools
      .filter((t) => !hidden?.has(t.name))
      .map((t) => ({ name: t.name, description: t.description, parameters: t.parameters as JsonSchema, ...toolSource(paths.get(t.name)) }));
  }
  /** pi's public `systemPrompt` (the run's prompt options, else the base ones), split back into its sections. */
  promptSections(): Record<string, string> {
    return splitSystemPrompt(this.s.systemPrompt);
  }
  registeredTool(name: string): ToolSpec | undefined {
    const def = this.s.extensionRunner?.getToolDefinition(name);
    return def ? fromPiTool(def) : undefined;
  }
  /** pi's rpc get_commands enumeration (rpc-mode.js "get_commands"): extension commands, prompt templates,
      skills. */
  commands(o: { subfolderSkills?: boolean } = {}): HarnessCommand[] {
    const s = this.s;
    const out: HarnessCommand[] = [];
    for (const c of s.extensionRunner.getRegisteredCommands()) out.push({ name: c.invocationName, description: c.description, source: "extension", path: c.sourceInfo?.path });
    for (const t of s.promptTemplates) out.push({ name: t.name, description: t.description, source: "prompt", location: sourceLocation(t.sourceInfo), path: t.filePath });
    const starting = s.resourceLoader.getSkills().skills;
    for (const k of starting)
      out.push({ name: `skill:${k.name}`, description: k.description, source: "skill", location: sourceLocation(k.sourceInfo), path: k.filePath });
    // A subfolder's skills, while the model still sees the block that offered them; the name stays with the
    // skill offered first (§chat.subfolder-skills/command). None where the chat doesn't look below its folder.
    if (o.subfolderSkills === false) return out;
    const branch = historyOf(s.sessionManager.getBranch());
    const loadout = loadoutOnBranch(branch);
    const named = new Set(starting.map((k) => k.name));
    for (const k of offeredSkills(branch)) {
      if (named.has(k.name) || isSkillOff(loadout, k)) continue;
      named.add(k.name);
      out.push({ name: `skill:${k.name}`, description: k.description, source: "skill", location: "path", path: k.filePath });
    }
    return out;
  }

  /** P14: the owner's own command, found by its source path (commands.ts). */
  command(owner: CommandOwner): OwnedCommand | undefined {
    return ownedCommand(this.s.extensionRunner, owner);
  }
  commandContext(): unknown {
    return commandContextOf(this.s.extensionRunner);
  }
  resources(): HarnessResources {
    return resourcesOf(this.s.resourceLoader);
  }

  appendUserMessage(text: string, images?: readonly ImageInput[]): EntryId {
    return this.s.sessionManager.appendMessage({ role: "user", content: [{ type: "text", text }, ...(images ?? [])], timestamp: Date.now() });
  }
  /** P6: the public re-read of the session's projection. */
  refreshContext(): void {
    this.s.refreshContext();
  }
  /** P16: idle, appended at once with message_start and message_end, no turn. */
  async appendNote(noteType: string, text: string, details?: unknown): Promise<void> {
    await this.s.sendCustomMessage({ customType: noteType, content: text, display: true, ...(details !== undefined ? { details } : {}) }, { triggerTurn: false });
  }

  async noteIntoRun(noteType: string, text: string): Promise<void> {
    await this.s.sendCustomMessage({ customType: noteType, content: text, display: false }, { deliverAs: "steer" });
  }

  onUserMessage(claim: (input: unknown) => void): () => void {
    return watchUserMessages(this.s.agent, claim);
  }

  subscribe(fn: (event: HarnessEvent) => void): () => void {
    const s = this.s;
    const off = s.subscribe((event) => fn(harnessEventOf(event as { type: string })));
    // Never forwarded (no wire carries it): a frame only for the contract's shape.
    const agent = (s as { agent?: { streamFunction?: unknown } }).agent;
    const offRequests =
      typeof agent?.streamFunction === "function"
        ? hearRequests(agent as { streamFunction: PiStreamFn }, (at) =>
            fn({ type: "request.start", at, frame: () => ({ type: "event", event: { type: "sova_request_start", at } }) }),
          )
        : () => undefined;
    return () => {
      off();
      offRequests();
    };
  }
}

/** pi's rendered system prompt back into its sections: the opening `preamble`, then each section framed
    `<name>\n…\n</name>`, joined by blank lines (pi-coding-agent system-prompt.js buildSystemPromptSections,
    pi-ai getSystemMessageText). A forced prompt has no sections: it is all `preamble`. A section ends at the
    first `\n</name>` that the next section or the end follows, so a file quoting another tag can't cut it. */
export function splitSystemPrompt(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  let pos = -1;
  for (const m of text.matchAll(/\n\n<([a-z][a-z0-9_-]*)>\n/g)) {
    if (m.index < pos) continue;
    if (pos !== -1 && m.index !== pos) break;
    const name = m[1]!;
    const start = m.index + m[0].length;
    const close = `\n</${name}>`;
    let end = text.indexOf(close, start - 1);
    while (end !== -1 && end + close.length !== text.length && !text.startsWith("\n\n<", end + close.length)) end = text.indexOf(close, end + 1);
    if (end === -1) continue;
    if (pos === -1) out.preamble = text.slice(0, m.index);
    out[name] = text.slice(start, Math.max(start, end));
    pos = end + close.length;
  }
  if (pos === -1) out.preamble = text;
  else if (pos < text.length) out.rest = text.slice(pos).replace(/^\n+/, "");
  return out;
}
