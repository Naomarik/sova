import type { DelegateOptions } from "./protocol";

/**
 * The Antigravity (Google) backend's shared contract: the provider id, the names that are never listed, what
 * an Antigravity chat can and cannot do, and the shapes Settings reads. Pure: no I/O, imported by the server
 * and the web app alike. The engine is in server/antigravity/ (its pi glue in server/harness/pi/antigravity*.ts).
 */

/** Sova's provider id for models run through Google's own `agy` program (never `google-antigravity`). */
export const ANTIGRAVITY_PROVIDER = "antigravity-cli";

/**
 * Providers that reuse Antigravity's or the Gemini CLI's sign-in to call Google directly (pi's old built-ins, or
 * a models.json provider or user extension under those names). Never listed, never started: only the unmodified
 * agy program talks to Google.
 */
export const RETIRED_GOOGLE_PROVIDERS: readonly string[] = ["google-antigravity", "google-gemini-cli"];

/** Why an Antigravity chat doesn't send while Settings → Experimental's switch is off (the chat stays readable). */
export const ANTIGRAVITY_SWITCHED_OFF = "Antigravity is off. Turn it on in Settings → Experimental, or pick another model for this chat.";

/** Why a session can't run on one of them (one sentence, shown where the model would be set). */
export const RETIRED_GOOGLE_REFUSAL = "Sova never runs models that reuse Antigravity's or the Gemini CLI's sign-in to call Google directly. Use Antigravity (Google) from Settings → Experimental instead.";

export const isRetiredGoogleProvider = (provider: string | null | undefined): boolean =>
  !!provider && RETIRED_GOOGLE_PROVIDERS.includes(provider.trim().toLowerCase());

export const isAntigravityProvider = (provider: string | null | undefined): boolean => provider === ANTIGRAVITY_PROVIDER;

/** The provider of a `provider/model` ref (lower-case), or null for a bare id. */
export function providerOfRef(ref: string | null | undefined): string | null {
  const v = (ref ?? "").trim();
  const slash = v.indexOf("/");
  return slash > 0 ? v.slice(0, slash).toLowerCase() : null;
}

export const isAntigravityRef = (ref: string | null | undefined): boolean => providerOfRef(ref) === ANTIGRAVITY_PROVIDER;

/** The oldest agy Sova starts: below it agy wants a client named `zed` for some models, and Sova never claims to be one. */
export const ANTIGRAVITY_MIN_VERSION = "1.5.1";

/** `a >= b` for dotted numeric versions (`1.5.21` ≥ `1.5.1`); a part that isn't a number reads 0. */
export function versionAtLeast(a: string, b: string): boolean {
  const pa = a.trim().replace(/^v/, "").split(/[.+-]/).map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.trim().replace(/^v/, "").split(/[.+-]/).map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return true;
}

/**
 * What a chat on a provider may do, declared once. Antigravity chats replay no history in the first version, so
 * nothing that needs a replay is offered; and agy is never used for a bare one-off answer, so no background job
 * and no Overseer runs on it, and a broken reply is never retried by itself.
 */
export interface ProviderCapabilities {
  /** Edit from here (rewind the conversation to an earlier message). */
  editFrom: boolean;
  /** Fork from here. */
  fork: boolean;
  /** Compaction, by hand or automatic. */
  compact: boolean;
  /** Chat memory (§chat.memory/types: UniiChat, zoomable compaction), which rewrites what the model is sent. */
  memory: boolean;
  /** Switching an open chat to another model (the new model's first reply would need a replay). */
  switchModel: boolean;
  /** Listed for Sova's background jobs (titles, summaries, Decisions, memory, outlines): each is a bare one-off answer. */
  backgroundJobs: boolean;
  /** Offered to the Overseer. */
  overseer: boolean;
  /** The engine retries a reply that broke partway. */
  autoRetry: boolean;
}

const FULL: ProviderCapabilities = { editFrom: true, fork: true, compact: true, memory: true, switchModel: true, backgroundJobs: true, overseer: true, autoRetry: true };
const ANTIGRAVITY: ProviderCapabilities = { editFrom: false, fork: false, compact: false, memory: false, switchModel: false, backgroundJobs: false, overseer: false, autoRetry: false };

export function providerCapabilities(provider: string | null | undefined): ProviderCapabilities {
  return isAntigravityProvider((provider ?? "").toLowerCase()) ? ANTIGRAVITY : FULL;
}

/**
 * Why a background job's model choice can't be saved, or null: an Antigravity model never takes one. `label` names
 * the slot ("Fallback model"). Only a pi-backend choice can name one (its model is a `provider/model` ref).
 */
export function backgroundJobRefusal(choice: { backend: string; model: string } | null | undefined, label: string): string | null {
  if (!choice || choice.backend !== "pi" || modelCapabilities(choice.model).backgroundJobs) return null;
  return `${label}: Antigravity models don't take background jobs. Pick another model.`;
}

/** A /compact in an Antigravity chat: refused, never sent (no compaction in the first version). */
export const ANTIGRAVITY_COMPACT_REFUSAL = "Antigravity chats aren't compacted: agy keeps the conversation itself. When it's full, start a new chat.";

/** The Timeline pane's Rewind in an Antigravity chat: off, with this reason (the message strip offers none). */
export const ANTIGRAVITY_REWIND_REASON = "Antigravity chats can't go back to an earlier message: agy keeps the conversation itself.";

/** The composer's line in an Antigravity chat that has messages while the switch is off: it keeps its model, so
    turning the switch back on is the one way to send in it. */
export const ANTIGRAVITY_SWITCHED_OFF_KEPT = "Antigravity is off. Turn it on in Settings → Experimental to send in this chat, or start a new chat on another model.";

/** Fork from here on an Antigravity chat (the fork route): the fork's first reply would need the chat replayed. */
export const ANTIGRAVITY_FORK_REFUSAL = "Antigravity chats can't be forked: agy keeps the conversation itself, and a fork would need it replayed.";

/** The memory row's reason in an Antigravity chat (the mode menu): memory rewrites the model's history, which agy keeps itself. */
export const ANTIGRAVITY_MEMORY_REASON = "Not in Antigravity chats: memory rewrites what the model is sent, and agy keeps the conversation itself.";

/** Why an Antigravity chat's model can't be changed once it has messages, and why a chat with messages can't move to one. */
export const ANTIGRAVITY_SWITCH_REASON = "An Antigravity chat keeps its model once it has messages, and a chat with messages can't move to Antigravity. Start a new chat for another model.";

/**
 * Whether a chat may go from `from` to `to`: always before its first message; once it has messages, only when
 * neither model's provider forbids a switch (the new model's first reply would need the chat replayed).
 */
export function canSwitchModel(from: string | null | undefined, to: string, started: boolean): boolean {
  if (!started || from === to) return true;
  return modelCapabilities(from).switchModel && modelCapabilities(to).switchModel;
}

/** A chat's model can't be changed now: it has messages and its model takes no switch (an Antigravity chat). Its
    model row then opens no list to choose from, only the reason. */
export const modelLocked = (ref: string | null | undefined, started: boolean): boolean => started && !modelCapabilities(ref).switchModel;

/** Why an Overseer can't be set to an Antigravity model (Settings → Overseer, a project's overseer). */
export const ANTIGRAVITY_OVERSEER_REFUSAL = "The Overseer doesn't run on Antigravity models. Pick another model.";

/** The capabilities of a `provider/model` ref; a bare id or none has every capability. */
export const modelCapabilities = (ref: string | null | undefined): ProviderCapabilities => providerCapabilities(providerOfRef(ref));

/**
 * A worker-backend offer (Delegate's discovery) as a background job's model picker may list it: without the models
 * that take no background job (Antigravity's). Session titles, summary lines, topic outlines, Decisions and memory
 * read their choices through this.
 */
export function forBackgroundJobs(options: DelegateOptions): DelegateOptions;
export function forBackgroundJobs(options: DelegateOptions | undefined): DelegateOptions | undefined;
export function forBackgroundJobs(options: DelegateOptions | undefined): DelegateOptions | undefined {
  if (!options) return options;
  return {
    ...options,
    backends: options.backends.map((b) => (b.models ? { ...b, models: b.models.filter((m) => modelCapabilities(m.id).backgroundJobs) } : b)),
  };
}

/**
 * What agy reports about itself when Sova asks it (a throwaway `initialize` + `session/new`, never a prompt):
 * - `off`: the Experimental switch is off, so nothing is asked;
 * - `not-installed`: no `agy` program was found;
 * - `too-old`: agy is older than ANTIGRAVITY_MIN_VERSION;
 * - `not-signed-in`: agy answered that it needs a sign-in;
 * - `signed-in`: a session opened;
 * - `error`: anything else (`reason` says what).
 * Sova never reads the sign-in itself: this is agy's answer, nothing more.
 */
export type AntigravityState = "off" | "not-installed" | "too-old" | "not-signed-in" | "signed-in" | "error";

export interface AntigravityStatus {
  state: AntigravityState;
  /** agy's version (initialize's agentInfo, or `agy --version`), when known. */
  version?: string;
  /** The plan name agy reports (`_meta.antigravity.tier.name`, e.g. "Google AI Pro"). */
  plan?: string;
  /** When agy was asked (ms epoch). */
  checkedAt?: number;
  /** Why, for `error` (one sentence, never a credential). */
  reason?: string;
}

/** One limit window from agy's own `/usage` command. */
export interface AntigravityUsageBucket {
  id: string;
  /** agy's name for it ("Weekly Limit Remaining"). */
  name: string;
  /** agy's window ("weekly", "5h", …). */
  window: string;
  /** Share left, 0–1. */
  remaining: number;
  /** ISO time the window resets; absent when agy sends none or the epoch (an unused window). */
  resetsAt?: string;
}

export interface AntigravityUsageGroup {
  /** agy's group name ("Gemini Models"). */
  name: string;
  /** The models that share it, as agy says them. */
  models?: string;
  buckets: AntigravityUsageBucket[];
}

/** The plan's usage limits as agy last reported them, kept by the server and refreshed slowly. */
export interface AntigravityUsage {
  /** When the reading shown was taken (ms epoch). */
  fetchedAt?: number;
  /** When the server asks agy next (ms epoch). */
  nextFetchAt?: number;
  /** Why the last ask failed; the last good reading is kept. */
  error?: string;
  groups: AntigravityUsageGroup[];
}

/** How often the server asks agy for usage while the switch is on. */
export const ANTIGRAVITY_USAGE_EVERY_MS = 20 * 60_000;

// GET  /api/settings/accounts/antigravity        -> AntigravityInfo (the last answer; asks agy once when the switch is on and it was never asked)
// POST /api/settings/accounts/antigravity/check  -> AntigravityInfo (Check Again: asks agy now, and refreshes the usage)
export interface AntigravityInfo {
  /** Settings → Experimental's Antigravity (Google) switch. */
  enabled: boolean;
  status: AntigravityStatus | null;
  usage: AntigravityUsage | null;
  /** A check is running now. */
  checking: boolean;
}

/**
 * Parse `agy -p /usage --output-format json`'s output into the shape above. Tolerant: anything unexpected is
 * skipped; null when it holds no group at all.
 */
export function parseAgyUsage(raw: unknown): AntigravityUsageGroup[] | null {
  const obj = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
  const root = obj(raw);
  const groups = obj(obj(root?.command)?.data)?.groups;
  if (!Array.isArray(groups)) return null;
  const out: AntigravityUsageGroup[] = [];
  for (const g of groups) {
    const group = obj(g);
    if (!group || typeof group.name !== "string" || !Array.isArray(group.buckets)) continue;
    const buckets: AntigravityUsageBucket[] = [];
    for (const b of group.buckets) {
      const bucket = obj(b);
      if (!bucket || typeof bucket.remaining_fraction !== "number" || !Number.isFinite(bucket.remaining_fraction)) continue;
      const reset = typeof bucket.reset_time === "string" ? bucket.reset_time : "";
      const resetMs = Date.parse(reset);
      buckets.push({
        id: typeof bucket.id === "string" ? bucket.id : "",
        name: typeof bucket.name === "string" ? bucket.name : "",
        window: typeof bucket.window === "string" ? bucket.window : "",
        remaining: Math.min(1, Math.max(0, bucket.remaining_fraction)),
        ...(Number.isFinite(resetMs) && resetMs > 0 ? { resetsAt: new Date(resetMs).toISOString() } : {}),
      });
    }
    const description = typeof group.description === "string" ? group.description : "";
    const models = description.match(/Models within this group:\s*(.+?)\.?$/)?.[1]?.trim();
    out.push({ name: group.name, ...(models ? { models } : {}), buckets });
  }
  return out.length > 0 ? out : null;
}

/**
 * The start of the error an Antigravity reply ends with when agy's conversation is full: no compaction and no replay
 * in this version, so the chat says so and a new chat is the way on (a surface may offer one on this prefix).
 */
export const ANTIGRAVITY_CONTEXT_FULL = "Antigravity's conversation is full: start a new chat to carry on.";
