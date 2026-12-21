import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PiModelRuntime } from "./harness/pi/extension-types";
import type { ContextInfo, ModelInfo } from "../shared/protocol";
import { getModelRuntime } from "./chat-handle";
import { readFavorites } from "./model-favorites";
import { agentRoot } from "./state-root";
import type { BranchContext } from "./harness/pi/usage";
import { canonicalClaudeId, claudeModel, claudeOffer } from "../pi-config/extensions/claude-code/catalog.ts";
import { CLAUDE_CODE_PROVIDER, listedIsConnected } from "../shared/account-setup";
import { ANTIGRAVITY_PROVIDER, isRetiredGoogleProvider } from "../shared/antigravity";
import { FIREWORKS_PROVIDER, fireworksModelName } from "../shared/fireworks";
import { fireworksEntry, readFireworksFile } from "./fireworks/list-file";
import { webInForce } from "./web-settings";

/** pi's cached remote catalogs (READ-ONLY): {[provider]: {models: [{id, contextWindow}]}}. */
const MODELS_STORE_FILE = join(agentRoot(), "models-store.json");
const windowCache = new Map<string, number | null>();

function storeWindow(provider: string, id: string): number | null {
  try {
    const store = JSON.parse(readFileSync(MODELS_STORE_FILE, "utf8"));
    const m = store?.[provider]?.models?.find?.((x: any) => x?.id === id);
    return typeof m?.contextWindow === "number" ? m.contextWindow : null;
  } catch {
    return null;
  }
}

/** Cached per model id: `models-store.json` changes rarely, and a worker listing asks per row. */
const providerCache = new Map<string, string | null>();

/** The Claude list changed: a model's window and provider are read afresh (claude-models-sync.ts). */
export function forgetModelCaches(): void {
  windowCache.clear();
  providerCache.clear();
}

/**
 * Whether a model is listed for new choices. Never a provider that reuses Antigravity's or the Gemini CLI's sign-in
 * to call Google directly (shared/antigravity.ts RETIRED_GOOGLE_PROVIDERS); Antigravity's own models only while
 * Settings → Experimental's switch is on; and a Claude model Claude Code no longer offers: old chats still open
 * on it, new choices can't pick it.
 */
export function isOffered(m: { provider: string; id: string }, antigravity: () => boolean = () => webInForce()["experimental.antigravity"].value): boolean {
  if (isRetiredGoogleProvider(m.provider)) return false;
  if (m.provider === ANTIGRAVITY_PROVIDER) return antigravity();
  if (m.provider !== CLAUDE_CODE_PROVIDER || !claudeModel(m.id)) return true;
  return claudeOffer().some((o) => o.id === claudeModel(m.id)!.id);
}

/**
 * The provider that serves a model, for the subagents pane's meta line (which leads with it). A ref
 * keeps its own prefix (`zai/glm-5.3` → `zai`); a bare id is looked up in pi's cached catalogs
 * (`models-store.json`), which is what a worker's live record usually carries. Lower-case. Unknown,
 * empty and absent all give null: callers show no provider rather than guess one.
 */
export function modelProvider(ref: string | null | undefined): string | null {
  const v = (ref ?? "").trim();
  if (!v) return null;
  const slash = v.indexOf("/"); // provider has no "/", model ids may
  if (slash > 0) return v.slice(0, slash).toLowerCase();
  const hit = providerCache.get(v);
  if (hit !== undefined) return hit;
  let found: string | null = null;
  try {
    const store = JSON.parse(readFileSync(MODELS_STORE_FILE, "utf8")) as Record<string, { models?: { id?: unknown }[] } | undefined>;
    for (const [provider, entry] of Object.entries(store)) {
      if (entry?.models?.some((m) => m?.id === v)) {
        found = provider.toLowerCase();
        break;
      }
    }
  } catch {
    // No catalog cached: no provider, never a guess.
  }
  providerCache.set(v, found);
  return found;
}

/**
 * The most a reply of "provider/id" may write, in tokens, as the shared model registry holds it now (what pi sends
 * the provider as the request's output cap); null when the registry doesn't know the model. Never cached: a model
 * check can change it.
 */
export async function modelOutputLimit(ref: string): Promise<number | null> {
  const slash = ref.indexOf("/"); // provider has no "/", model ids may
  if (slash <= 0) return null;
  const n = (await getModelRuntime()).getModel(ref.slice(0, slash), ref.slice(slash + 1))?.maxTokens;
  return typeof n === "number" && n > 0 ? n : null;
}

/**
 * contextWindow for "provider/id": the SDK model registry first (includes custom models.json
 * providers such as ollama-cloud), then models-store.json. Cached per ref; unknown → null.
 */
export function contextWindow(ref: string, modelRuntime: PiModelRuntime): number | null {
  const hit = windowCache.get(ref);
  if (hit !== undefined) return hit;
  const slash = ref.indexOf("/"); // provider has no "/", model ids may
  if (slash <= 0) return null;
  const provider = ref.slice(0, slash);
  // An old Claude Code id (`opus[1m]`, a file from before the catalog) is its catalog model's window.
  const id = provider === CLAUDE_CODE_PROVIDER ? canonicalClaudeId(ref.slice(slash + 1)) : ref.slice(slash + 1);
  const fromRegistry = modelRuntime.getModel(provider, id)?.contextWindow;
  const known = typeof fromRegistry === "number" && fromRegistry > 0 ? fromRegistry : storeWindow(provider, id);
  // A chat's Fireworks model that isn't offered any more is in no registry but the chat's own: the last check still
  // knows it. One no check has seen yet isn't kept as unknown, since the next check may know it.
  const window = known ?? (provider === FIREWORKS_PROVIDER ? (fireworksEntry(readFireworksFile(), id)?.meta.contextWindow ?? null) : null);
  if (window !== null || provider !== FIREWORKS_PROVIDER) windowCache.set(ref, window);
  return window;
}

/**
 * A worker's model → its context window, for a ref ("provider/id") or the bare id a worker's live
 * record usually carries (its provider found as modelProvider finds it). Unknown → null.
 */
export function workerWindowResolver(modelRuntime: PiModelRuntime): (ref: string) => number | null {
  return (ref) => {
    if (ref.indexOf("/") > 0) return contextWindow(ref, modelRuntime);
    const provider = modelProvider(ref);
    return provider ? contextWindow(`${provider}/${ref}`, modelRuntime) : null;
  };
}

/** workerWindowResolver over the shared runtime, best-effort: without one (no auth, a test's
    agent dir) every window is unknown rather than the caller failing. */
export async function sharedWorkerWindowResolver(): Promise<(ref: string) => number | null> {
  try {
    return workerWindowResolver(await getModelRuntime());
  } catch {
    return () => null;
  }
}

export function toContextInfo(ctx: BranchContext | null, modelRuntime: PiModelRuntime): ContextInfo | null {
  if (!ctx) return null;
  return { tokens: ctx.tokens, window: ctx.model ? contextWindow(ctx.model, modelRuntime) : null };
}

/** Context info for a read-only parsed branch (REST path). */
export async function resolveContext(ctx: BranchContext | null): Promise<ContextInfo | null> {
  return ctx ? toContextInfo(ctx, await getModelRuntime()) : null;
}

/** Models with configured auth (what the palette lists without a scoped-model setting). */
export async function listModels(): Promise<ModelInfo[]> {
  const favorites = readFavorites();
  const runtime = await getModelRuntime();
  const models = await runtime.getAvailable();
  return models
    .filter((m) => isOffered(m))
    // Claude Code's models are offered like any other (§app.claude-code-provider/always-on): the
    // claude-code extension registers them into the shared ModelRuntime at startup.
    // The window comes from the same cached resolver ContextInfo.window uses, so a model's window
    // reads identically whether it is asked about here or through a session's gauge.
    .map((m) => toModelInfo(m, favorites, contextWindow(`${m.provider}/${m.id}`, runtime)));
}

/**
 * Every model the shared runtime holds with credentials: what a worker could be spawned from
 * (Settings → Profiles' worker rows). Today the same list as listModels, kept apart because the two
 * questions differ. The Claude Code provider's models are registered per runtime, so
 * this is still not the whole truth for them — see DelegateBackendOptions.sessionScopedProviders.
 */
export async function listRegistryModels(): Promise<ModelInfo[]> {
  const favorites = readFavorites();
  const runtime = await getModelRuntime();
  return (await runtime.getAvailable()).filter((m) => isOffered(m)).map((m) => toModelInfo(m, favorites, contextWindow(`${m.provider}/${m.id}`, runtime)));
}

/**
 * The providers listModels offers models of, or null when pi couldn't say: it keeps its last (perhaps empty) list when a
 * read fails, so an empty list beside an error is no answer.
 */
export async function offeredProviders(): Promise<string[] | null> {
  const runtime = await getModelRuntime();
  const providers = [...new Set((await runtime.getAvailable()).filter((m) => isOffered(m)).map((m) => m.provider))];
  return providers.some(listedIsConnected) || !runtime.getError() ? providers : null;
}

/** Provider id the claude-code extension registers under (provider/index.ts CLAUDE_PROVIDER_ID). */
export { CLAUDE_CODE_PROVIDER };

/** How many Claude Code CLI models the shared runtime currently has (Settings → Accounts' CLI
    status line, §app.claude-logins/cli-status). */
export async function claudeCodeModelCount(): Promise<number> {
  const models = await (await getModelRuntime()).getAvailable();
  return models.filter((m) => m.provider === CLAUDE_CODE_PROVIDER).length;
}

/**
 * One pi Model as the wire shape. `input` (pi 0.86.0 Model.input, "text"/"image") is passed
 * through verbatim when the model carries one, and left off entirely otherwise — a custom
 * models.json provider may omit it, and absent means unknown, not text-only.
 */
export function toModelInfo(
  m: { provider: string; id: string; name?: unknown; reasoning?: boolean; thinkingLevelMap?: Record<string, string | null>; input?: ("text" | "image")[] },
  /** The command-palette's favorites (`readFavorites` in model-favorites.ts). */
  isFavorite: (provider: string, id: string) => boolean,
  /** Tokens, from the cached resolver; null/undefined when neither source knows the model. */
  window?: number | null,
): ModelInfo {
  const ref = `${m.provider}/${m.id}`;
  const info: ModelInfo = {
    ref,
    provider: m.provider,
    id: m.id,
    favorite: isFavorite(m.provider, m.id),
    thinkingLevels: supportedThinkingLevels(m),
  };
  if (Array.isArray(m.input)) info.input = m.input;
  if (typeof window === "number" && window > 0) info.contextWindow = window;
  // Antigravity's models by agy's own names (§app.antigravity-provider/catalog), Fireworks' by Sova's rule
  // (§app.fireworks-provider/names; one the user wrote under an id of another shape by the name they gave it).
  // The ref stays the provider's own.
  const given = typeof m.name === "string" && m.name.trim() && m.name.trim() !== m.id ? m.name.trim() : undefined;
  const name = m.provider === FIREWORKS_PROVIDER ? (fireworksModelName(m.id) ?? given) : m.provider === ANTIGRAVITY_PROVIDER ? given : undefined;
  if (name) info.name = name;
  return info;
}

/** pi's ThinkingLevel ladder, in order (pi 0.86.0 defaults.js:2 THINKING_LEVEL_OPTIONS). */
const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

/** Mirrors pi 0.86.0 getSupportedThinkingLevels (pi-ai models.js:554): a reasoning model supports the ladder minus its
 *  thinkingLevelMap nulls — except xhigh/max, which count only with an explicit non-null map
 *  entry — and a non-reasoning model supports only "off". */
export function supportedThinkingLevels(m: {
  reasoning?: boolean;
  thinkingLevelMap?: Record<string, string | null>;
}): string[] {
  if (!m.reasoning) return ["off"];
  return THINKING_LEVELS.filter((level) => {
    const mapped = m.thinkingLevelMap?.[level];
    if (mapped === null) return false;
    if (level === "xhigh" || level === "max") return mapped !== undefined;
    return true;
  });
}

/**
 * The display names pi's registry gives the models with credentials here, by ref ("openai-codex/gpt-6.1-sol"
 * → "GPT-6.1 Sol"): what a profile's footprint shows (§chat.profiles/joined). Empty when the registry
 * can't be read; a model it doesn't name keeps its id.
 */
export async function modelNames(): Promise<Map<string, string>> {
  try {
    const runtime = await getModelRuntime();
    const out = new Map<string, string>();
    for (const m of await runtime.getAvailable()) {
      const name = m.provider === FIREWORKS_PROVIDER ? (fireworksModelName(m.id) ?? m.name) : (m as { name?: unknown }).name;
      if (typeof name === "string" && name.trim() && name !== m.id) out.set(`${m.provider}/${m.id}`, name.trim());
    }
    return out;
  } catch {
    return new Map();
  }
}
