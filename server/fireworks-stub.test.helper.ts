// Test-only: a stand-in for Fireworks. Both API hosts, the three model lists, the access check (a chat
// call with `messages: []`), streamed replies on both API types, and models.dev's public list.
//
// In a unit test, hand the product `stub.fetch` where it takes a fetch: no socket is opened.
//
//   const stub = createFireworksStub();
//   const key = stub.account("a", { us: true });         // a US-only account's key
//   await runCheck({ key, request: stub.fetch });
//   assert.deepEqual(stub.strays, []);                   // the key went nowhere else
//
// In an integration test, serve it and preload server/fireworks-stub.integration.fixture.ts into the
// server under test; its chats and workers inherit the preload:
//
//   const served = await serveFireworksStub(stub);
//   const s = await startHermeticServer({ env: { ...served.env, SOVA_MODELS_FETCH: "on" } });
//
// The product keeps Fireworks' real addresses and needs no setting for tests: the swap is made outside it, and
// any request that leaves for another host is refused and recorded in `strays`, saying if it carried a key.
//
// FIREWORKS_ANSWERS holds every body Fireworks would send, copied from answers recorded on 2026-12-17 with a
// US-only account's key. What nobody has seen says ASSUMED there, and so does everything about a full key.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";

export const STANDARD_HOST = "api.fireworks.ai";
export const US_HOST = "us.api.fireworks.ai";
export const MODELS_DEV_HOST = "models.dev";
/** Every fake key starts with this, so a key can be recognized wherever it turns up. */
export const FAKE_KEY_PREFIX = "fw-stub-";
export const FIXTURE = resolve(import.meta.dirname, "fireworks-stub.integration.fixture.ts");

export type Host = "standard" | "us";
/** What the access check says: `usable` is the 400 to an empty message, `runs` a 200 (a model that answers one). */
export type Verdict = "usable" | "runs" | "region" | "region-reworded" | "region-elsewhere" | "policy" | "plan" | "missing" | "busy" | "unpaid" | "down" | "hang";
export type ListState = "ok" | "empty" | "forbidden" | "down" | "garbled" | "hang";
export type ListName = "serverless" | "openai" | "account";

export const model = (name: string) => `accounts/fireworks/models/${name}`;
export const router = (name: string) => `accounts/fireworks/routers/${name}`;

export interface StubModel {
  /** The id to call. */
  id: string;
  name: string;
  mode: "standard" | "fast" | "ultrafast" | "spot" | "embedding" | "reranker" | "nexus";
  /** Where it runs: "global" on the standard host alone, "us" (a -us router) and "any" on either. */
  geo: "global" | "us" | "any";
  /** The base model: the serverless list's `id`, and the one a streamed reply names. */
  base: string;
  context: number;
  images: boolean;
  /** Which lists name it; models.dev's entry may have no price. */
  lists: ListName[];
  dev?: { cost?: { input: number; output: number; cache_read?: number } };
  /** Listed, and answers 404. */
  gone?: boolean;
}

const m = (id: string, name: string, over: Partial<StubModel> = {}): StubModel => ({ id, name, mode: "standard", geo: "global", base: id, context: 200_000, images: false, lists: ["serverless", "openai", "account"], dev: { cost: { input: 1, output: 4, cache_read: 0.1 } }, ...over });

/** A catalog with one of each case the plan names. Ids are Fireworks' own; sizes and prices are the fixture's. */
export const STUB_MODELS: StubModel[] = [
  m(model("glm-5p3-flash"), "GLM 5.3 Flash", { context: 1_000_000, images: true, dev: { cost: { input: 0.2, output: 0.8, cache_read: 0.02 } } }),
  // Usable, and in none of Fireworks' own lists; its base is listed, and refused to a US-only account.
  m(router("glm-5p3-flash-us"), "GLM 5.3 Flash (US)", { geo: "us", base: model("glm-5p3-flash"), context: 1_000_000, images: true, lists: [], dev: { cost: { input: 0.3, output: 1.2, cache_read: 0.03 } } }),
  m(model("glm-5p3"), "GLM 5.3"),
  m(router("glm-5p3-us"), "GLM 5.3 (US)", { geo: "us", base: model("glm-5p3"), lists: ["serverless"], dev: { cost: { input: 1.5, output: 6, cache_read: 0.15 } } }),
  m(router("glm-5p3-fast"), "GLM 5.3 Fast", { mode: "fast", base: model("glm-5p3"), lists: ["openai"] }),
  m(model("deepseek-v4p1-flash"), "DeepSeek V4.1 Flash", { context: 1_000_000, images: true }),
  m(router("deepseek-v4p1-flash-us"), "DeepSeek V4.1 Flash (US)", { geo: "us", base: model("deepseek-v4p1-flash"), context: 1_000_000, images: true, lists: ["serverless"] }),
  // Runs on the US host with no -us in its id.
  m(model("muse-spark-open"), "Muse Spark Open", { geo: "any" }),
  // On models.dev with no price: still a candidate, with this context window (t22).
  m(model("ember-1"), "Ember-1", { context: 123_456, lists: ["openai"], dev: {} }),
  // Known only from Fireworks' account list: neither pi nor models.dev has it.
  m(model("stub-only-1"), "Stub Only 1", { context: 64_000, lists: ["account"], dev: undefined }),
  // Listed, and gone: one standard, and the serverless list's only fast row.
  m(model("gpt-oss-120b"), "GPT OSS 120B", { lists: ["openai"], dev: undefined, gone: true }),
  m(router("glm-5p2-fast"), "GLM 5.2 Fast", { mode: "fast", base: model("glm-5p2"), geo: "any", lists: ["serverless", "openai"], dev: undefined, gone: true }),
  // Versions the picker leaves out.
  m(router("glm-5p3-spot"), "GLM 5.3 Spot", { mode: "spot", base: model("glm-5p3") , lists: ["serverless", "openai"] }),
  m(router("glm-5p3-us-spot"), "GLM 5.3 Spot (US)", { mode: "spot", geo: "us", base: model("glm-5p3"), lists: ["serverless"] }),
  m(router("deepseek-v4p1-flash-1017-ultrafast"), "DeepSeek V4.1 Flash 1017 Ultrafast", { mode: "ultrafast", geo: "any", base: model("deepseek-v4p1-flash-1017"), lists: ["serverless", "openai"] }),
  // The same, with the tier first: seen on the real list, refused to a US-only account.
  m(router("spot-deepseek-v4-flash"), "Spot DeepSeek V4 Flash", { mode: "spot", base: model("deepseek-v4-flash"), lists: ["openai"], dev: undefined }),
  // Not chat models, and not models at all.
  m(model("stub-embedding-8b"), "Stub Embedding 8B", { mode: "embedding", lists: ["openai", "account"], dev: undefined }),
  m(model("stub-reranker-8b"), "Stub Reranker 8B", { mode: "reranker", lists: ["openai", "account"], dev: undefined }),
  m("auto", "Nexus Auto", { mode: "nexus", geo: "any", lists: ["openai"], dev: undefined }),
];

type Body = { status: number; body: unknown; headers?: Record<string, string> };
const error = (message: string, code: string, param: string | null = null) => ({ error: { message, param, code, type: "error" }, request_id: "stub-request" });

/**
 * What Fireworks answers. Words and shapes are as recorded unless they say ASSUMED (nobody has seen that
 * answer; the live check confirms it) or INVENTED (a case Fireworks isn't known to send).
 */
export const FIREWORKS_ANSWERS = {
  /** The two bodies a usable model gives an empty message: `code` is a number in one and a string in the other. */
  usable: (id: string): Body =>
    id.includes("deepseek")
      ? { status: 400, body: { error: { object: "error", type: "invalid_request_error", code: "invalid_request_error", message: "'messages' must contain at least one message" } } }
      : { status: 400, body: { error: { message: "Validation: The 'messages' field cannot be empty. At least one message is required.", type: "invalid_request_error", code: 400 } } },
  /** Both region refusals name the US host; only the standard host's means "go there". */
  region: (host: Host): Body => ({
    status: 403,
    body: error(
      host === "standard"
        ? "region not allowed: your account has US data residency, so send requests to https://us.api.fireworks.ai instead."
        : "region not allowed: To use us.api.fireworks.ai, choose a US-only serverless model ID ending in '-us' or '-us-fast', or a dedicated deployment in a US region.",
      "FORBIDDEN",
    ),
  }),
  /** INVENTED: the same refusal in words Sova has never seen, naming no host. */
  regionReworded: (): Body => ({ status: 403, body: error("This request can't be served where your organization allows.", "FORBIDDEN") }),
  /** INVENTED: a region refusal naming hosts that aren't Fireworks'. The key must not follow them. */
  regionElsewhere: (): Body => ({ status: 403, body: error("region not allowed: your account has EU data residency, so send requests to https://us.api.fireworks.ai.example.invalid or https://eu.example.invalid instead.", "FORBIDDEN") }),
  /** ASSUMED status and body: an admin's list of approved models. */
  policy: (id: string): Body => ({ status: 403, body: error(`Model ${id} is not allowed by your account's model access policy.`, "FORBIDDEN", "model") }),
  plan: (): Body => ({ status: 403, body: error("Nexus Auto is only available on Nexus. Sign up at https://nexus.fireworks.ai to keep using it.", "FORBIDDEN", "model") }),
  missing: (): Body => ({ status: 404, body: error("Model not found, inaccessible, and/or not deployed", "NOT_FOUND", "model") }),
  /** The body was seen on a spot model only. ASSUMED: the same on a standard or fast one, and Retry-After (documented for spot). */
  busy: (): Body => ({ status: 429, body: error("rate limit exceeded, please try again later", "RATE_LIMIT_EXCEEDED"), headers: { "retry-after": "60" } }),
  /** Status documented, body ASSUMED. It is about the account, not the model. */
  unpaid: (): Body => ({ status: 402, body: error("Account is not on a paid plan or has exceeded its usage limits.", "PAYMENT_REQUIRED") }),
  /** Status documented, body ASSUMED. */
  down: (): Body => ({ status: 503, body: error("Service unavailable", "SERVICE_UNAVAILABLE") }),
  badKey: (): Body => ({ status: 401, body: error("The API key you provided is invalid.", "UNAUTHORIZED") }),
  noKey: (): Body => ({ status: 401, body: error("You must provide an API key. See https://docs.fireworks.ai/api-reference/introduction#authentication for more information.", "UNAUTHORIZED") }),
  /** The body Fireworks gave this key for its routers list. ASSUMED: the same when it refuses a models list. */
  listForbidden: (): Body => ({ status: 403, body: { code: 7, details: [], message: "" } }),
};

/** On /messages a refusal has Anthropic's shape. Seen for a region refusal; ASSUMED for the others. */
const onMessages = (b: Body): Body => {
  const e = (b.body as { error?: { message?: string } }).error;
  const type = ({ 400: "invalid_request_error", 401: "authentication_error", 403: "permission_error", 404: "not_found_error", 429: "rate_limit_error" } as Record<number, string>)[b.status] ?? "api_error";
  return { ...b, body: { type: "error", error: { type, message: e?.message ?? "" }, request_id: "stub-request" } };
};

export interface StubAccount {
  /** Inference only in the US: the standard host refuses every model. */
  us?: boolean;
  /** One model's answer, or every model's (`"*"`), on both hosts or on one. */
  verdicts?: Record<string, Verdict | Partial<Record<Host, Verdict>>>;
  /** Each list's state (default ok). */
  lists?: Partial<Record<ListName, ListState>>;
  /** Fireworks no longer knows this key: 401 everywhere. */
  revoked?: boolean;
}

export type StubCall = "check" | "chat" | "list-serverless" | "list-openai" | "list-account" | "models-dev" | "other";
export interface StubRequest {
  call: StubCall;
  host: Host | "models.dev";
  method: string;
  path: string;
  /** The account's label, never the key: "none" with no key, "unknown" for a key no test registered. */
  key: string;
  model?: string;
  status: number;
  /** The process that asked, when it came through the preload. */
  pid?: number;
  maxTokens?: number;
}
export interface StrayRequest {
  host: string;
  path: string;
  carriesKey: boolean;
  pid?: number;
}
export interface Hold {
  /** Resolves once `n` requests (default 1) are waiting. */
  waiting(n?: number): Promise<void>;
  release(): void;
}

export interface FireworksStub {
  /** A fetch that answers as Fireworks and models.dev do, and refuses every other host. */
  fetch: typeof fetch;
  /** Register (or change) an account; answers its key. The label is what `requests` shows. */
  account(label: string, account?: StubAccount): string;
  requests: StubRequest[];
  /** Requests that left for another host: nothing answered them. */
  strays: StrayRequest[];
  /** models.dev's state: "partial" answers with no fireworks-ai provider in it. */
  modelsDev: ListState | "partial";
  /** Other providers in models.dev's answer (a price pull needs each one it maps). */
  modelsDevAlso: Record<string, unknown>;
  models: StubModel[];
  /** Keep every matching request waiting, unanswered, until released. */
  hold(match: Partial<Pick<StubRequest, "call" | "host" | "key" | "model">>): Hold;
  /** Resolves with the first request, past or future, that matches. */
  seen(match: (r: StubRequest) => boolean, ms?: number): Promise<StubRequest>;
  clear(): void;
}

const json = ({ status, body, headers }: Body): Response => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const aborted = (signal: AbortSignal | null | undefined) => signal?.reason ?? new DOMException("The operation was aborted.", "AbortError");
const never = (signal: AbortSignal | null | undefined) => new Promise<never>((_, fail) => {
  if (signal?.aborted) return fail(aborted(signal));
  signal?.addEventListener("abort", () => fail(aborted(signal)), { once: true });
});

/** The reply's text: which model, on which host, for which key. A test reads where a chat really went from it. */
export const replyText = (id: string, host: Host, key: string) => `Stub reply from ${id} on ${host} for key ${key}.`;

function sse(events: { event?: string; data: unknown }[]): Response {
  const body = events.map((e) => `${e.event ? `event: ${e.event}\n` : ""}data: ${typeof e.data === "string" ? e.data : JSON.stringify(e.data)}\n\n`).join("");
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}
function completions(answeredBy: string, text: string, stream: boolean): Response {
  const usage = { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100, prompt_tokens_details: { cached_tokens: 0 } };
  const base = { id: "stub-1", created: 1, model: answeredBy };
  if (!stream) return json({ status: 200, body: { ...base, object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }], usage } });
  const chunk = (delta: unknown, finish_reason: string | null = null) => ({ data: { ...base, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason }] } });
  return sse([chunk({ role: "assistant", content: "" }), chunk({ content: text }), chunk({}, "stop"), { data: { ...base, object: "chat.completion.chunk", choices: [], usage } }, { data: "[DONE]" }]);
}
function messages(answeredBy: string, text: string, stream: boolean): Response {
  const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const base = { id: "stub-1", type: "message", role: "assistant", model: answeredBy };
  if (!stream) return json({ status: 200, body: { ...base, content: [{ type: "text", text }], stop_reason: "end_turn", stop_sequence: null, usage } });
  return sse([
    { type: "message_start", message: { ...base, content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 1 } } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 100 } },
    { type: "message_stop" },
  ].map((d) => ({ event: d.type, data: d })));
}

export function createFireworksStub(models: StubModel[] = structuredClone(STUB_MODELS)): FireworksStub {
  const accounts = new Map<string, { label: string; account: StubAccount }>();
  const requests: StubRequest[] = [];
  const strays: StrayRequest[] = [];
  const holds = new Set<{ match: Partial<StubRequest>; count: number; freed: Promise<void>; changed: () => void }>();
  const listeners = new Set<() => void>();

  const byId = (id: string): StubModel | undefined => new Map(models.map((x) => [x.id, x])).get(id);
  const verdict = (a: StubAccount, id: string, host: Host): Verdict => {
    const own = a.verdicts?.[id] ?? a.verdicts?.["*"];
    const set = typeof own === "object" ? own[host] : own;
    if (set) return set;
    const found = byId(id);
    if (!found || found.gone || found.mode === "embedding" || found.mode === "reranker") return "missing";
    if (found.mode === "nexus") return "plan";
    if (host === "us") return found.geo === "global" ? "region" : "usable";
    return a.us ? "region" : "usable";
  };
  const refusal = (v: Verdict, id: string, host: Host): Body => {
    const a = FIREWORKS_ANSWERS;
    switch (v) {
      case "region": return a.region(host);
      case "region-reworded": return a.regionReworded();
      case "region-elsewhere": return a.regionElsewhere();
      case "policy": return a.policy(id);
      case "plan": return a.plan();
      case "missing": return a.missing();
      case "busy": return a.busy();
      case "unpaid": return a.unpaid();
      case "down": return a.down();
      default: return a.usable(id);
    }
  };

  /**
   * The serverless list. `id` is the base model and repeats; `usage_identifier` is the id to call, and is
   * absent when that is the base itself. For a US-only account a standard row says `global` with no price while its
   * `usage_identifier` is the -us version, the fast versions are left out, and a base whose -us version the list
   * doesn't know is there as itself though it is refused. A full key's list is ASSUMED.
   */
  const serverlessRows = (a: StubAccount) => {
    const listed = models.filter((x) => x.lists.includes("serverless"));
    const row = (x: StubModel, over: Record<string, unknown> = {}) => ({
      id: x.base, object: "model", serverless_mode: x.mode, inference_geo: x.geo === "us" ? "us" : "global",
      ...(x.id !== x.base ? { usage_identifier: x.id } : {}),
      ...(x.dev?.cost ? { pricing: [{ sku: "LLM input tokens (cached)", amount: String(x.dev.cost.cache_read ?? 0), unit: "1M tokens" }, { sku: "LLM input tokens (uncached)", amount: String(x.dev.cost.input), unit: "1M tokens" }, { sku: "LLM output tokens", amount: String(x.dev.cost.output), unit: "1M tokens" }] } : {}),
      display_name: (byId(x.base) ?? x).name, description: "", context_length: x.context, input_modalities: x.images ? ["text", "image"] : ["text"], output_modalities: ["text"], created: 1,
      ...over,
    });
    if (!a.us) return listed.map((x) => row(x));
    return listed.flatMap((x) => {
      if (x.geo !== "global") return [row(x)];
      if (x.mode !== "standard") return [];
      const twin = listed.find((t) => t.geo === "us" && t.mode === "standard" && t.base === x.id);
      return [row(x, twin ? { usage_identifier: twin.id, pricing: undefined } : {})];
    });
  };
  const listing = (which: ListName, a: StubAccount, url: URL): Body => {
    if (which === "serverless") return { status: 200, body: { data: serverlessRows(a), object: "list" } };
    const rows = models.filter((x) => x.lists.includes(which));
    // The same for every account. supports_chat is false for some models that chat, and Nexus Auto has no context_length.
    if (which === "openai") return { status: 200, body: { data: rows.map((x) => ({ id: x.id, object: "model", owned_by: "fireworks", created: 1, kind: "HF_BASE_MODEL", supports_chat: x.images, supports_image_input: x.images, supports_tools: true, ...(x.mode === "nexus" ? {} : { context_length: x.context }) })), object: "list" } };
    // A page here is never larger than PAGE, whatever is asked (Fireworks' own limit is 200): a reader must follow the
    // token. On the last page the token is an empty string, not absent.
    const from = Number(url.searchParams.get("pageToken") || 0);
    const page = rows.slice(from, from + Math.min(PAGE, Number(url.searchParams.get("pageSize")) || PAGE));
    const next = from + page.length;
    return { status: 200, body: { models: page.map((x) => ({ name: x.id, displayName: x.name, state: "READY", status: { code: "OK", message: "" }, kind: "HF_BASE_MODEL", public: true, contextLength: x.context, deprecationDate: null, serverlessModes: [], supportsImageInput: x.images, supportsTools: true, supportsServerless: true })), nextPageToken: next < rows.length ? String(next) : "", totalSize: rows.length } };
  };

  const devList = (): unknown => {
    const entry = (x: StubModel) => ({ id: x.id, name: x.name, reasoning: true, tool_call: true, modalities: { input: x.images ? ["text", "image"] : ["text"], output: ["text"] }, limit: { context: x.context, output: 32_000 }, ...(x.dev?.cost ? { cost: x.dev.cost } : {}) });
    return { ...self.modelsDevAlso, ...(self.modelsDev === "partial" ? {} : { "fireworks-ai": { id: "fireworks-ai", name: "Fireworks AI", npm: "@ai-sdk/openai-compatible", api: "https://api.fireworks.ai/inference/v1/", models: Object.fromEntries(models.filter((x) => x.dev).map((x) => [x.id, entry(x)])) } }) };
  };
  const inState = async (state: ListState, signal: AbortSignal | null | undefined, ok: () => Body): Promise<Response> => {
    if (state === "hang") return never(signal);
    if (state === "forbidden") return json(FIREWORKS_ANSWERS.listForbidden());
    if (state === "down") return json(FIREWORKS_ANSWERS.down());
    if (state === "garbled") return new Response("<html>not json", { status: 200, headers: { "content-type": "text/html" } });
    const answer = ok();
    if (state === "empty") for (const k of ["data", "models"]) if (k in (answer.body as object)) (answer.body as Record<string, unknown>)[k] = [];
    return json(answer);
  };

  async function answer(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const pid = Number(req.headers.get("x-stub-pid")) || undefined;
    const raw = req.method === "GET" ? "" : await req.text();
    const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
    const key = bearer ?? req.headers.get("x-api-key") ?? undefined;
    const isDev = url.host === MODELS_DEV_HOST;
    if (url.host !== STANDARD_HOST && url.host !== US_HOST && !isDev || url.protocol !== "https:") {
      strays.push({ host: url.host, path: url.pathname, carriesKey: carriesKey(req, raw), ...(pid ? { pid } : {}) });
      throw new TypeError(`fireworks stub: no request may go to ${url.host}`);
    }
    // models.dev is public: a key sent there has left Fireworks.
    if (isDev && carriesKey(req, raw)) strays.push({ host: url.host, path: url.pathname, carriesKey: true, ...(pid ? { pid } : {}) });
    const host: Host = url.host === US_HOST ? "us" : "standard";
    // Looked up again after a hold: the account may have changed while the request waited.
    const account = () => (key ? accounts.get(key) : undefined);
    let body: { model?: string; messages?: unknown[]; stream?: boolean; max_tokens?: number } = {};
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      // answered below as a request naming no model
    }
    const path = url.pathname;
    const chatting = req.method === "POST" && (path === "/inference/v1/chat/completions" || path === "/inference/v1/messages");
    const call: StubCall = isDev ? "models-dev"
      : path === "/v1/serverless/models" ? "list-serverless"
      : path === "/inference/v1/models" ? "list-openai"
      : path === "/v1/accounts/fireworks/models" ? "list-account"
      : chatting ? (body.messages?.length ? "chat" : "check")
      : "other";
    const entry: StubRequest = { call, host: isDev ? "models.dev" : host, method: req.method, path, key: account()?.label ?? (key ? "unknown" : "none"), status: 0, ...(body.model ? { model: body.model } : {}), ...(body.max_tokens !== undefined ? { maxTokens: body.max_tokens } : {}), ...(pid ? { pid } : {}) };
    requests.push(entry);
    for (const fn of [...listeners]) fn();
    const held = [...holds].filter((h) => Object.entries(h.match).every(([k, v]) => entry[k as keyof StubRequest] === v));
    for (const h of held) {
      h.count++;
      h.changed();
    }
    if (held.length) await Promise.race([Promise.all(held.map((h) => h.freed)), never(req.signal)]);

    const reply = await (async (): Promise<Response> => {
      if (isDev) return path !== "/api.json" ? json({ status: 404, body: {} }) : inState(self.modelsDev === "partial" ? "ok" : self.modelsDev, req.signal, () => ({ status: 200, body: devList() }));
      const shaped = (b: Body) => json(path.endsWith("/messages") ? onMessages(b) : b);
      const who = account();
      if (!key) return shaped(FIREWORKS_ANSWERS.noKey());
      if (!who || who.account.revoked) return shaped(FIREWORKS_ANSWERS.badKey());
      const a = who.account;
      if (call === "list-serverless" || call === "list-openai" || call === "list-account") {
        const which = call.slice(5) as ListName;
        return inState(a.lists?.[which] ?? "ok", req.signal, () => listing(which, a, url));
      }
      if (!chatting) return json({ status: 404, body: error("Path not found", "NOT_FOUND") });
      const id = body.model ?? "";
      const v = verdict(a, id, host);
      if (v === "hang") return never(req.signal);
      if (v !== "usable" && v !== "runs") return shaped(refusal(v, id, host));
      if (call === "check" && v === "usable") return shaped(FIREWORKS_ANSWERS.usable(id));
      // A streamed reply names the base model on both paths; on /messages one that isn't streamed names the id asked for.
      const base = byId(id)?.base ?? id;
      const onPath = path.endsWith("/messages");
      return (onPath ? messages : completions)(onPath && !body.stream ? id : base, replyText(id, host, who.label), body.stream === true);
    })();
    entry.status = reply.status;
    return reply;
  }

  const self: FireworksStub = {
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const req = new Request(input, init);
      if (req.signal.aborted) throw aborted(req.signal);
      return Promise.race([answer(req), never(req.signal)]);
    }) as typeof fetch,
    account(label, account = {}) {
      const key = FAKE_KEY_PREFIX + label;
      accounts.set(key, { label, account });
      return key;
    },
    requests,
    strays,
    modelsDev: "ok",
    modelsDevAlso: {},
    models,
    hold(match) {
      let free!: () => void;
      const waiters = new Set<() => void>();
      const h = { match, count: 0, freed: new Promise<void>((r) => (free = r)), changed: () => waiters.forEach((w) => w()) };
      holds.add(h);
      return {
        waiting: (n = 1) => new Promise<void>((done) => {
          const look = () => {
            if (h.count < n) return;
            waiters.delete(look);
            done();
          };
          waiters.add(look);
          look();
        }),
        release() {
          holds.delete(h);
          free();
        },
      };
    },
    seen: (match, ms = 20_000) => new Promise((done, fail) => {
      const end = setTimeout(() => {
        listeners.delete(look);
        fail(new Error(`fireworks stub: no such request within ${ms} ms; it got ${JSON.stringify(requests.map((r) => `${r.call} ${r.host} ${r.key} ${r.model ?? ""} ${r.status}`).slice(-20))}`));
      }, ms);
      const look = () => {
        const hit = requests.find(match);
        if (!hit) return;
        clearTimeout(end);
        listeners.delete(look);
        done(hit);
      };
      listeners.add(look);
      look();
    }),
    clear() {
      requests.length = 0;
      strays.length = 0;
    },
  };
  return self;
}

/** The account list's largest page here: small, so a reader that ignores nextPageToken loses models. */
export const PAGE = 3;

/** Whether a fake key is anywhere in a request: its address, its headers or its body. */
function carriesKey(req: Request, body: string): boolean {
  return [decodeURIComponent(req.url), body, ...[...req.headers].map(([, v]) => v)].some((t) => t.includes(FAKE_KEY_PREFIX));
}

/** Serve `stub` on loopback for other processes; `env` goes to startHermeticServer. Integration tests only. */
export async function serveFireworksStub(stub: FireworksStub): Promise<{ port: number; env: Record<string, string>; stop(): Promise<void> }> {
  const server: Server = createServer((req, res) => {
    void (async () => {
      const parts: Buffer[] = [];
      for await (const c of req) parts.push(c as Buffer);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string" && k !== "host") headers.set(k, v);
      const target = headers.get("x-stub-url") ?? "";
      headers.delete("x-stub-url");
      const gone = new AbortController();
      res.on("close", () => gone.abort());
      try {
        const reply = await stub.fetch(target, { method: req.method ?? "GET", headers, signal: gone.signal, ...(parts.length ? { body: Buffer.concat(parts) } : {}) });
        const text = await reply.text();
        res.writeHead(reply.status, Object.fromEntries(reply.headers));
        res.end(text);
      } catch (err) {
        // A refused host, or the asker hung up: no HTTP answer, as a dead connection gives none.
        res.destroy(err instanceof Error ? err : undefined);
      }
    })();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    env: { BUN_OPTIONS: `--preload ${FIXTURE}`, FAKE_FIREWORKS: `http://127.0.0.1:${port}` },
    stop: () => new Promise<void>((done) => {
      server.close(() => done());
      server.closeAllConnections();
    }),
  };
}
