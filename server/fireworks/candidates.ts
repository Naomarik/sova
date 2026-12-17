// Which Fireworks models there are to ask about (§app.fireworks-provider/candidates): every id named by one of
// Fireworks' three lists, by models.dev or by pi's own list. Each list is optional: one that refuses, fails or is
// empty is skipped. What a list says about a model fills its context window and the like, never whether it works.
import { DEFAULT_MAX_TOKENS, fromModelsDev, MODELS_DEV_URL } from "../../pi-config/extensions/model-levels/core.ts";
import { FIREWORKS_HOSTS } from "./hosts";
import { fireworksVersion } from "./ids";
import type { FireworksMeta } from "./list-file";

export type Request = (url: string, init?: RequestInit) => Promise<Response>;

/** One of pi's own Fireworks models, as far as a checked model copies it. */
export interface PiFireworksModel {
  id: string;
  api?: string;
  contextWindow?: number;
  maxTokens?: number;
  input?: readonly string[];
  reasoning?: boolean;
  thinkingLevelMap?: Record<string, string | null>;
  compat?: object;
  inputLimits?: object;
}
export interface Candidate {
  id: string;
  meta: FireworksMeta;
}

const LIST_TIMEOUT_MS = 15_000;
/** Pages read of a paged list: 200 a page, so far more than Fireworks has. */
const MAX_PAGES = 20;
/** A model nothing describes: small enough to be safe on any model Fireworks serves for chat. */
const UNKNOWN_CONTEXT = 32_768;
/** How Fireworks' chat completions differ from OpenAI's, the same on each of pi's own entries. */
const COMPAT = { supportsStore: false, supportsDeveloperRole: false, sendSessionAffinityHeaders: true, supportsLongCacheRetention: false };

type Row = Record<string, unknown>;
const record = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(record) : []);
const text = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const size = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);
const amount = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);

interface Listed {
  context?: number;
  images?: boolean;
  /** False when a list says it answers with something other than text. */
  chat?: boolean;
}

async function getJson(request: Request, url: string, key: string | null, signal: AbortSignal): Promise<unknown> {
  const res = await request(url, { ...(key ? { headers: { Authorization: `Bearer ${key}` } } : {}), redirect: "manual", signal: AbortSignal.any([signal, AbortSignal.timeout(LIST_TIMEOUT_MS)]) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Every page of Fireworks' own catalog of serverless models. */
async function accountRows(request: Request, key: string, signal: AbortSignal): Promise<Row[]> {
  const out: Row[] = [];
  let token = "";
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = `filter=supports_serverless%3Dtrue&pageSize=200${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`;
    let body: unknown;
    try {
      body = await getJson(request, `${FIREWORKS_HOSTS.standard}/v1/accounts/fireworks/models?${query}`, key, signal);
    } catch {
      break; // the pages read so far still count
    }
    if (!record(body)) break;
    out.push(...rows(body.models));
    const next = text(body.nextPageToken);
    if (!next || next === token) break;
    token = next;
  }
  return out;
}

/** The candidates, each with its metadata. `key` goes to Fireworks' lists only: models.dev is asked without it. */
export async function gatherCandidates(o: { key: string; request: Request; pi: readonly PiFireworksModel[]; known?: readonly string[]; exclude?: ReadonlySet<string>; signal: AbortSignal }): Promise<Candidate[]> {
  const skip = <T>(p: Promise<T>): Promise<T | undefined> => p.catch(() => undefined);
  const [serverless, inference, account, dev] = await Promise.all([
    skip(getJson(o.request, `${FIREWORKS_HOSTS.standard}/v1/serverless/models`, o.key, o.signal)),
    skip(getJson(o.request, `${FIREWORKS_HOSTS.standard}/inference/v1/models`, o.key, o.signal)),
    skip(accountRows(o.request, o.key, o.signal)),
    skip(getJson(o.request, MODELS_DEV_URL, null, o.signal)),
  ]);
  o.signal.throwIfAborted();

  const listed = new Map<string, Listed>();
  const add = (id: string | undefined, says: Listed) => {
    if (!id) return;
    const had = listed.get(id) ?? {};
    listed.set(id, { context: had.context ?? says.context, images: had.images ?? says.images, chat: had.chat ?? says.chat });
  };
  const modalities = (v: unknown, want: string): boolean | undefined => (Array.isArray(v) && v.length ? v.includes(want) : undefined);
  // The id to call is usage_identifier, or id when there is none; id alone is the base model.
  for (const r of rows(record(serverless) ? serverless.data : serverless)) add(text(r.usage_identifier) ?? text(r.id), { context: size(r.context_length), images: modalities(r.input_modalities, "image"), chat: modalities(r.output_modalities, "text") });
  for (const r of rows(record(inference) ? inference.data : inference)) add(text(r.id), { context: size(r.context_length), images: typeof r.supports_image_input === "boolean" ? r.supports_image_input : undefined });
  for (const r of account ?? []) add(text(r.name), { context: size(r.contextLength), images: typeof r.supportsImageInput === "boolean" ? r.supportsImageInput : undefined });
  const provider = record(dev) ? dev["fireworks-ai"] : undefined;
  const devModels = new Map<string, Row>();
  if (record(provider) && record(provider.models)) for (const [id, m] of Object.entries(provider.models)) if (record(m)) devModels.set(text(m.id) ?? id, m);
  const pi = new Map(o.pi.map((m) => [m.id, m]));

  const ids = new Set([...listed.keys(), ...devModels.keys(), ...pi.keys(), ...(o.known ?? [])]);
  return [...ids]
    .filter((id) => {
      if (!fireworksVersion(id) || o.exclude?.has(id) || listed.get(id)?.chat === false) return false;
      const out = devModels.get(id)?.modalities;
      return !(record(out) && modalities(out.output, "text") === false);
    })
    .sort()
    .map((id) => ({ id, meta: metaOf(id, pi, devModels, listed) }));
}

const only = (input: readonly unknown[] | undefined): ("text" | "image")[] => (input?.includes("image") ? ["text", "image"] : ["text"]);

/** What to run `id` with: pi's own entry for it or for the model it is a version of, else models.dev's, else the lists'. */
export function metaOf(id: string, pi: ReadonlyMap<string, PiFireworksModel>, dev: ReadonlyMap<string, Record<string, unknown>>, listed: ReadonlyMap<string, Listed>): FireworksMeta {
  const base = fireworksVersion(id)?.base;
  /** `id`'s own entry, else the same model's plainest version there. */
  const find = <T>(of: ReadonlyMap<string, T>): T | undefined => {
    if (of.has(id) || base === undefined) return of.get(id);
    const same = [...of.keys()].filter((k) => fireworksVersion(k)?.base === base).sort((a, b) => a.length - b.length || a.localeCompare(b));
    return same.length ? of.get(same[0]!) : undefined;
  };
  // The price is the asked version's own or none: a US version isn't sold at its base model's price.
  const price = dev.get(id)?.cost;
  const cost = record(price) ? { input: amount(price.input), output: amount(price.output), cacheRead: amount(price.cache_read), cacheWrite: amount(price.cache_write) } : { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const known = find(pi);
  const d = find(dev);
  const l = find(listed);
  const limit = record(d?.limit) ? d.limit : undefined;
  const context = size(known?.contextWindow) ?? size(limit?.context) ?? l?.context ?? UNKNOWN_CONTEXT;
  const maxTokens = Math.min(context, size(known?.maxTokens) ?? size(limit?.output) ?? DEFAULT_MAX_TOKENS);
  if (known) {
    return {
      api: known.api === "anthropic-messages" ? "anthropic-messages" : "openai-completions",
      contextWindow: context,
      maxTokens,
      input: only(known.input),
      reasoning: known.reasoning === true,
      ...(known.thinkingLevelMap ? { thinkingLevelMap: { ...known.thinkingLevelMap } } : {}),
      ...(known.compat ? { compat: { ...known.compat } } : {}),
      ...(known.inputLimits ? { inputLimits: structuredClone(known.inputLimits) as Record<string, unknown> } : {}),
      cost,
    };
  }
  const levels = d ? fromModelsDev({ reasoning: d.reasoning, options: d.reasoning_options }) : undefined;
  const inputs = record(d?.modalities) && Array.isArray(d.modalities.input) ? d.modalities.input : l?.images ? ["image"] : undefined;
  return {
    api: "openai-completions",
    contextWindow: context,
    maxTokens,
    input: only(inputs),
    reasoning: levels?.reasoning ?? false,
    ...(levels?.thinkingLevelMap ? { thinkingLevelMap: levels.thinkingLevelMap as Record<string, string | null> } : {}),
    compat: { ...COMPAT, ...(levels?.supportsReasoningEffort !== undefined ? { supportsReasoningEffort: levels.supportsReasoningEffort } : {}) },
    cost,
  };
}
