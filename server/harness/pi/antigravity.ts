// The Antigravity backend's pi glue (§app/antigravity-provider): registers provider `antigravity-cli` on a pi model
// runtime while Settings → Experimental's switch is on, maps each pi model request onto the chat's agy
// conversation (server/antigravity/bridge.ts) and agy's events back onto pi's stream, and keeps pi from retrying
// or compacting an Antigravity chat by itself (quirk P54). No pi-config extension: the adapter registers it.
import {
  type AssistantMessage,
  type AssistantMessageEventStream,
  type Api,
  contentText,
  collapseSystemMessages,
  createAssistantMessageEventStream,
  getCurrentSystemMessage,
  getCurrentTools,
  getSystemMessageText,
  type Model,
  type SimpleStreamOptions,
  type TextContent,
  type ThinkingContent,
  type ToolCall,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { ANTIGRAVITY_CONTEXT_FULL, ANTIGRAVITY_PROVIDER, ANTIGRAVITY_SWITCHED_OFF, isAntigravityRef, providerCapabilities } from "../../../shared/antigravity";
import { type AgyBlock, type AgyMessage, AgyRefusal, getAgyBridge } from "../../antigravity/bridge";
import { type AntigravityModel, DEFAULT_CONTEXT_WINDOW, loadAntigravityCatalog } from "../../antigravity/catalog";
import type { McpTool } from "../../antigravity/mcp-server";
import { webInForce } from "../../web-settings";

/** Required by registerProvider, never dialled: agy is a local program. */
const BASE_URL = "antigravity-cli://local";
/** registerProvider throws without a key; a literal resolves as configured (Sova holds no Google key). */
const API_KEY = "unused";

/**
 * pi's stock preambles (the `preamble` section pi writes when a session has no custom prompt): they name pi, so
 * Sova's instructions to agy go without them. The same two the Claude Code provider cuts; a test pins the copies.
 */
export const PI_PREAMBLES: readonly string[] = [
  "You are a coding assistant running inside pi, a coding agent harness. Help users inspect files, run commands, and modify code.",
  "You are an expert coding assistant operating inside pi, a coding agent harness. You help users by reading files, executing commands, editing code, and writing new files.",
];

function dropPreamble(text: string): string {
  for (const stock of PI_PREAMBLES) {
    if (text === stock) return "";
    if (text.startsWith(`${stock}\n\n`)) return text.slice(stock.length + 2);
  }
  return text;
}

/**
 * pi's prompt sections an Antigravity chat leaves out (the user's decision, q7): pi's documentation pointer (`docs`,
 * about pi itself, its node_modules paths) and its tools list (`tools`: agy gets Sova's tools from Sova's MCP server,
 * with the tool reference the bridge appends). Google refused requests carrying them on Gemini 4 Neon (the bisect of
 * 2026-12-06). Everything else stays: Sova's rules, the project context, skills, cwd, mode and Sova's own sections.
 */
export const ANTIGRAVITY_DROPPED_SECTIONS: readonly string[] = ["docs", "tools"];

/**
 * Sova's instructions as agy gets them: pi's current system prompt, rendered as pi renders it, minus the preamble and
 * the sections an Antigravity chat leaves out. A selection of whole sections: no section's text is rewritten.
 */
export function antigravitySystemPrompt(messages: TranscriptContext["messages"]): string {
  const message = getCurrentSystemMessage(messages);
  if (!message) return "";
  if (!message.sections) return getSystemMessageText({ ...message, content: dropPreamble(contentText(message.content)) });
  const sections: Record<string, string | null> = {};
  for (const [name, value] of Object.entries(message.sections)) {
    if (ANTIGRAVITY_DROPPED_SECTIONS.includes(name)) continue;
    sections[name] = name === "preamble" && typeof value === "string" ? dropPreamble(value) : value;
  }
  return getSystemMessageText({ ...message, content: dropPreamble(contentText(message.content)), sections });
}

type ChatModelConfig = { id: string; name: string; reasoning: boolean; thinkingLevelMap?: Record<string, string | null>; input: ("text" | "image")[]; cost: { input: number; output: number; cacheRead: number; cacheWrite: number }; contextWindow: number; maxTokens: number };

/** pi's thinking ladder onto agy's levels for one model; a level agy doesn't offer is null. */
export function thinkingMap(efforts: readonly string[]): Record<string, string | null> {
  const has = (e: string) => (efforts.includes(e) ? e : null);
  return { minimal: null, low: has("low"), medium: has("medium"), high: has("high"), xhigh: has("xhigh"), max: has("max") };
}

/** One catalog model as pi registers it. */
export function toPiModel(m: AntigravityModel, contextWindow: number): ChatModelConfig {
  return {
    id: m.id,
    name: m.name,
    reasoning: m.efforts.length > 0,
    ...(m.efforts.length > 0 ? { thinkingLevelMap: thinkingMap(m.efforts) } : {}),
    input: ["text", "image"],
    // A plan's model has no per-token list price here.
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow,
    maxTokens: 65_536,
  };
}

export function antigravityPiModels(): ChatModelConfig[] {
  const catalog = loadAntigravityCatalog();
  return catalog.models.map((m) => toPiModel(m, catalog.contextWindow ?? DEFAULT_CONTEXT_WINDOW));
}

/**
 * The Antigravity models chats opened in this process are recorded on (§app/antigravity-provider/switch). While the
 * switch is off the provider keeps only these registered: such a chat must reopen on its own model, never be moved
 * onto pi's default (which would hand its history to another model, and an Antigravity chat can never switch back),
 * and its sends are refused with ANTIGRAVITY_SWITCHED_OFF (streamAntigravity). No other Antigravity model is
 * registered while the switch is off, so nothing new is offered.
 */
const keptForChats = new Set<string>();

/** The models registered while the switch is off: the kept ones, as the catalog knows them (else bare). */
function keptPiModels(): ChatModelConfig[] {
  const catalog = loadAntigravityCatalog();
  const window = catalog.contextWindow ?? DEFAULT_CONTEXT_WINDOW;
  // The catalog holds agy's models only, keyed here by agy's own id.
  const known = new Map(catalog.models.map((m) => [m.id, m] as const));
  return [...keptForChats].map((id) => toPiModel(known.get(id) ?? { id, name: id, efforts: [] }, window));
}

/**
 * A session about to open whose file records an Antigravity model: keep that model registered on `runtime` whatever
 * the switch says, so pi restores it (pi restores a recorded model only when its provider has it with credentials).
 */
export function keepRecordedAntigravityModel(runtime: Pick<ModelRuntime, "registerProvider" | "unregisterProvider">, recorded: { provider?: string; modelId?: string } | null | undefined): void {
  if (!isAntigravityModel(recorded) || !recorded?.modelId || keptForChats.has(recorded.modelId)) return;
  keptForChats.add(recorded.modelId);
  syncAntigravityProvider(runtime);
}

/** Why a model pick on `ref` is refused now: Antigravity models can't be picked while the switch is off. */
export function antigravityPickRefusal(ref: string): string | null {
  return isAntigravityRef(ref) && !webInForce()["experimental.antigravity"].value ? ANTIGRAVITY_SWITCHED_OFF : null;
}

/** The agy thinking level for a request: the model's map, else (thinking off) its lowest level. */
export function agyEffort(model: Model<Api>, reasoning: string | undefined): string | undefined {
  const map = model.thinkingLevelMap as Record<string, string | null | undefined> | undefined;
  if (reasoning) {
    const mapped = map?.[reasoning];
    if (typeof mapped === "string") return mapped;
  }
  const lowest = ["low", "medium", "high", "xhigh", "max"].find((e) => map && Object.values(map).includes(e));
  return lowest;
}

/** pi's messages as the bridge reads them (system messages are the instructions, sent apart). */
export function toAgyMessages(messages: TranscriptContext["messages"]): AgyMessage[] {
  const out: AgyMessage[] = [];
  const blocks = (content: unknown): AgyBlock[] => {
    if (typeof content === "string") return [{ type: "text", text: content }];
    if (!Array.isArray(content)) return [];
    const list: AgyBlock[] = [];
    for (const b of content as Array<Record<string, unknown>>) {
      if (b?.type === "text" && typeof b.text === "string") list.push({ type: "text", text: b.text });
      else if (b?.type === "image" && typeof b.data === "string") list.push({ type: "image", data: b.data, mimeType: String(b.mimeType ?? "image/png") });
      else if (b?.type === "thinking") list.push({ type: "thinking", thinking: String(b.thinking ?? "") });
      else if (b?.type === "toolCall") list.push({ type: "toolCall", id: String(b.id), name: String(b.name), arguments: (b.arguments ?? {}) as Record<string, unknown> });
    }
    return list;
  };
  for (const m of messages as Array<Record<string, unknown>>) {
    if (m.role === "user") out.push({ role: "user", content: blocks(m.content) });
    else if (m.role === "assistant") out.push({ role: "assistant", content: blocks(m.content), ...(typeof m.stopReason === "string" ? { stopReason: m.stopReason } : {}) });
    else if (m.role === "toolResult") out.push({ role: "toolResult", toolCallId: String(m.toolCallId), toolName: String(m.toolName ?? ""), content: blocks(m.content), isError: m.isError === true });
  }
  return out;
}

/** The chat's tools as MCP declares them (a JSON round trip drops TypeBox's own keys). */
export function toMcpTools(tools: ReturnType<typeof getCurrentTools>): McpTool[] {
  return (tools ?? []).map((t) => ({
    name: t.name,
    description: t.description ?? "",
    inputSchema: JSON.parse(JSON.stringify(t.parameters ?? { type: "object", properties: {} })) as Record<string, unknown>,
  }));
}

function emptyUsage(): AssistantMessage["usage"] {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
}

/**
 * One pi assistant message from the chat's agy turn. Tool calls arrive whole (agy sends `tools/call` with complete
 * arguments), so a call is one start, one delta and one end. A broken reply ends with its error and is never
 * retried: the bridge refuses any request that would replay it.
 */
export function streamAntigravity(model: Model<Api>, context: TranscriptContext, options?: SimpleStreamOptions): AssistantMessageEventStream {
  const stream = createAssistantMessageEventStream();
  const transcript = collapseSystemMessages(context);
  const output: AssistantMessage = { role: "assistant", content: [], api: model.api, provider: model.provider, model: model.id, usage: emptyUsage(), stopReason: "pending" as AssistantMessage["stopReason"], timestamp: Date.now() };
  (async () => {
    let open: { kind: "text" | "thinking"; index: number } | null = null;
    const close = () => {
      if (!open) return;
      const block = output.content[open.index] as TextContent | ThinkingContent;
      if (open.kind === "text") stream.push({ type: "text_end", contentIndex: open.index, content: (block as TextContent).text, partial: output });
      else stream.push({ type: "thinking_end", contentIndex: open.index, content: (block as ThinkingContent).thinking, partial: output });
      open = null;
    };
    try {
      if (!webInForce()["experimental.antigravity"].value) throw new AgyRefusal(ANTIGRAVITY_SWITCHED_OFF);
      const sessionId = options?.sessionId;
      if (!sessionId) throw new AgyRefusal("Antigravity needs a chat to run in; this request has none.");
      const request = {
        sessionId,
        model: model.id,
        effort: agyEffort(model, options?.reasoning),
        systemPrompt: antigravitySystemPrompt(transcript.messages),
        tools: toMcpTools(getCurrentTools(transcript.messages)),
        messages: toAgyMessages(transcript.messages),
      };
      stream.push({ type: "start", partial: output });
      let responded = false;
      let sawTool = false;
      const bridge = getAgyBridge(sessionId);
      // The gauge starts at agy's last reading, so a message that only calls a tool still says how full it is.
      if (bridge.contextFill) output.usage.input = output.usage.totalTokens = bridge.contextFill.used;
      for await (const ev of bridge.runTurn(request, options?.signal)) {
        if (!responded) {
          responded = true;
          await options?.onResponse?.({ status: 200, headers: {} }, model);
        }
        if (ev.type === "text" || ev.type === "thinking") {
          if (!open || open.kind !== ev.type) {
            close();
            const index = output.content.length;
            output.content.push(ev.type === "text" ? { type: "text", text: "" } : { type: "thinking", thinking: "" });
            open = { kind: ev.type, index };
            stream.push({ type: ev.type === "text" ? "text_start" : "thinking_start", contentIndex: index, partial: output });
          }
          const block = output.content[open.index]!;
          if (ev.type === "text") {
            (block as TextContent).text += ev.delta;
            stream.push({ type: "text_delta", contentIndex: open.index, delta: ev.delta, partial: output });
          } else {
            (block as ThinkingContent).thinking += ev.delta;
            stream.push({ type: "thinking_delta", contentIndex: open.index, delta: ev.delta, partial: output });
          }
        } else if (ev.type === "toolCall") {
          close();
          const index = output.content.length;
          const call: ToolCall = { type: "toolCall", id: ev.id, name: ev.name, arguments: ev.arguments as ToolCall["arguments"] };
          output.content.push(call);
          sawTool = true;
          stream.push({ type: "toolcall_start", contentIndex: index, partial: output });
          stream.push({ type: "toolcall_delta", contentIndex: index, delta: JSON.stringify(call.arguments), partial: output });
          stream.push({ type: "toolcall_end", contentIndex: index, toolCall: call, partial: output });
        } else if (ev.type === "context") {
          // The context gauge: what agy holds now, as the input of this message.
          output.usage.input = ev.used;
          output.usage.totalTokens = ev.used + output.usage.output;
        } else if (ev.type === "done") {
          close();
          if (ev.usage?.outputTokens !== undefined) {
            output.usage.output = ev.usage.outputTokens + (ev.usage.thoughtTokens ?? 0);
            output.usage.totalTokens = output.usage.input + output.usage.output;
          }
          if (ev.stopReason === "aborted") {
            output.stopReason = "aborted";
            output.errorMessage = "Stopped";
            stream.push({ type: "error", reason: "aborted", error: output });
            stream.end();
            return;
          }
          output.stopReason = ev.stopReason === "toolUse" || sawTool ? "toolUse" : ev.stopReason === "length" ? "length" : "stop";
          stream.push({ type: "done", reason: output.stopReason, message: output });
          stream.end();
          return;
        } else if (ev.type === "error") {
          throw new AgyRefusal(ev.message);
        }
      }
      throw new AgyRefusal("Antigravity ended the reply without saying how.");
    } catch (error) {
      close();
      // An errored message is kept and shown, so it must not carry a tool call pi would run.
      output.content = output.content.filter((b) => b.type !== "toolCall");
      const aborted = options?.signal?.aborted === true;
      output.stopReason = aborted ? "aborted" : "error";
      output.errorMessage = error instanceof Error ? error.message : String(error);
      stream.push({ type: "error", reason: output.stopReason, error: output });
      stream.end();
    }
  })();
  return stream;
}

/** The provider as pi registers it. */
export function antigravityProviderConfig(models: ChatModelConfig[] = antigravityPiModels()) {
  return {
    name: "Antigravity (Google)",
    baseUrl: BASE_URL,
    apiKey: API_KEY,
    api: ANTIGRAVITY_PROVIDER as Api,
    models,
    refreshModels: async () => (webInForce()["experimental.antigravity"].value ? antigravityPiModels() : keptPiModels()),
    streamSimple: streamAntigravity,
  };
}

/**
 * Register (switch on, with a known model list; switch off, only the models chats here are recorded on) or remove
 * the provider on `runtime`. Removing is safe
 * where nothing streams through this runtime on it; a chat process reads the switch again at each request.
 */
export function syncAntigravityProvider(runtime: Pick<ModelRuntime, "registerProvider" | "unregisterProvider">, on: boolean = webInForce()["experimental.antigravity"].value): boolean {
  const config = antigravityProviderConfig(on ? antigravityPiModels() : keptPiModels());
  if (config.models.length > 0) {
    runtime.registerProvider(ANTIGRAVITY_PROVIDER, config as unknown as Parameters<ModelRuntime["registerProvider"]>[1]);
    return true;
  }
  try {
    runtime.unregisterProvider(ANTIGRAVITY_PROVIDER);
  } catch {
    /* never registered */
  }
  return false;
}

/** Is `model` on the Antigravity provider (pi's session model, or a model a request names). */
const isAntigravityModel = (model: { provider?: string } | undefined | null): boolean => model?.provider === ANTIGRAVITY_PROVIDER;

/**
 * Quirk P54 (no-retry-no-compaction): an Antigravity chat is never retried or compacted by pi itself. pi decides
 * an auto-retry from settingsManager.getRetrySettings() at each failed reply and an automatic compaction from
 * getCompactionSettings(model); on this runtime's own settings object both answer "off" while the session's model is
 * Antigravity's (capabilities `autoRetry`/`compact` false), and pass through otherwise. Nothing is written to
 * settings.json.
 */
export function noRetryOnAntigravity(
  settings: { getRetrySettings(): { enabled: boolean }; getCompactionSettings(model?: { provider: string; id: string }): { enabled: boolean } },
  sessionModel: () => { provider?: string } | undefined | null,
): void {
  const retry = settings.getRetrySettings.bind(settings);
  const compaction = settings.getCompactionSettings.bind(settings);
  settings.getRetrySettings = () => {
    const s = retry();
    const model = sessionModel();
    return isAntigravityModel(model) && !providerCapabilities(ANTIGRAVITY_PROVIDER).autoRetry ? { ...s, enabled: false } : s;
  };
  settings.getCompactionSettings = (model?: { provider: string; id: string }) => {
    const s = compaction(model);
    return isAntigravityModel(model ?? sessionModel()) && !providerCapabilities(ANTIGRAVITY_PROVIDER).compact ? { ...s, enabled: false } : s;
  };
}

/** The user's Stop on a chat whose model is Antigravity's: its agy turn is cancelled even while pi runs a tool. */
export function stopAntigravityTurn(model: { provider?: string } | undefined | null, sessionId: string | undefined): void {
  if (!isAntigravityModel(model) || !sessionId) return;
  getAgyBridge(sessionId).stopTurn();
}

export { ANTIGRAVITY_CONTEXT_FULL };

/** Register or remove the provider on this process's shared runtime as the switch and the stored list say now. */
export async function reapplyAntigravityModels(): Promise<void> {
  await (await import("./open")).reapplyAntigravityModels();
}
