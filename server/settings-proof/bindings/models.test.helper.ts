/**
 * Settings → Models' two Check Now buttons: Ollama Cloud's (shared/settings/models.ts models.check-ollama), pressed as
 * the screen presses it (POST /api/settings/models/check), with Settings → Accounts' Test on the Ollama Cloud row
 * (accounts.test-key, POST /api/settings/accounts/keys/ollama-cloud/test), which runs that same round; and
 * Fireworks' (models.check-fireworks, POST /api/settings/models/check/fireworks). All are proven in a test file of
 * their own (server/settings-proof/models-check.test.ts): each check is a process singleton
 * (server/harness/pi/model-sync.ts modelCheck, server/harness/pi/fireworks.ts fireworksCheck) that reads whether
 * checks may run once, when it is made, and that file's model runtime reads a models.json with Ollama Cloud in it.
 * Every request of a check (ollama.com's /api/tags, /api/show and /api/usage; Fireworks' lists and its asks per
 * model; models.dev) is answered in-process by the stand-in below.
 */
import type { ActionBinding, EffectProof, ProofEnv } from "../engine.test.helper";

/** The file that proves both presses' effect on the model list (it calls proveOneEffect for each). */
export const MODELS_CHECK_PROOF = "server/settings-proof/models-check.test.ts";

export const OLLAMA = "ollama-cloud";
/** The model models.json lists, with no levels of its own: the round's /api/show answer gives them. */
export const KNOWN = "known";
export const OLLAMA_KEY = "proof-ollama-key";

/** The agent dir's models.json and auth.json for that file, written before anything reads them. */
export const OLLAMA_MODELS = {
  providers: {
    [OLLAMA]: {
      baseUrl: "https://ollama.com/v1",
      api: "openai-completions",
      models: [{ id: KNOWN, name: KNOWN, input: ["text"], contextWindow: 32000, maxTokens: 4000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
    },
  },
};
/** Fireworks' key: the check asks with it. */
const FIREWORKS_KEY = "fw-proof-key";
export const PROOF_AUTH = { [OLLAMA]: { type: "api_key", key: OLLAMA_KEY }, fireworks: { type: "api_key", key: FIREWORKS_KEY } };

/**
 * What ollama.com answers now: the models its list names beside KNOWN (one more each arrange, never listed before),
 * and the thinking levels /api/show gives KNOWN (another set each arrange). `asked` counts the list's calls.
 */
const standIn = { listed: [] as string[], values: [] as (string | boolean)[], asked: 0 };
/** The two level sets /api/show gives KNOWN in turn, and the model menu's levels each must give it. */
const LEVELS: readonly { values: (string | boolean)[]; menu: string[] }[] = [
  { values: ["low", "medium", "high"], menu: ["low", "medium", "high"] },
  { values: [false, "high"], menu: ["off", "high"] },
];
let round = 0;

/** Fireworks' two models of the proof, as its serverless list names them; the key may use those in `usable`. */
const FW = ["accounts/fireworks/models/proof-alpha", "accounts/fireworks/models/proof-beta"] as const;
const fireworks = { usable: new Set<string>() };

/** Fireworks as the stand-in answers: its serverless list names FW, its other lists nothing; an ask (a chat
    completion with no message) is turned down as a bad request for a model the key may use, refused for the other,
    and missing for any other id (pi's own Fireworks models). The US address knows nothing. */
function fireworksAnswer(url: string, init?: RequestInit): Response {
  if (!url.startsWith("https://api.fireworks.ai/")) return Response.json({ error: "not found" }, { status: 404 });
  if (new Headers(init?.headers).get("authorization") !== `Bearer ${FIREWORKS_KEY}`) return Response.json({ error: "unauthorized" }, { status: 401 });
  const path = url.slice("https://api.fireworks.ai".length);
  if (path === "/v1/serverless/models") return Response.json({ data: FW.map((id) => ({ id, context_length: 32000, output_modalities: ["text"] })) });
  if (path === "/inference/v1/models") return Response.json({ data: [] });
  if (path.startsWith("/v1/accounts/fireworks/models?")) return Response.json({ models: [] });
  if (path === "/inference/v1/chat/completions") {
    const id = (JSON.parse(String(init?.body ?? "{}")) as { model?: string }).model ?? "";
    if (fireworks.usable.has(id)) return Response.json({ error: { message: "messages must not be empty" } }, { status: 400 });
    if ((FW as readonly string[]).includes(id)) return Response.json({ error: { message: "this account may not use this model" } }, { status: 403 });
    return Response.json({ error: { message: "model not found" } }, { status: 404 });
  }
  return Response.json({ error: "not found" }, { status: 404 });
}

/** The process's fetch while that file runs: ollama.com and Fireworks as the stand-in answers, models.dev empty, nothing else. */
export const standInFetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  if (/^https:\/\/(?:us\.)?api\.fireworks\.ai\//.test(url)) return fireworksAnswer(url, input instanceof Request ? { method: input.method, headers: input.headers, body: await input.text() } : init);
  if (url === "https://ollama.com/api/usage") return Response.json({});
  if (url === "https://ollama.com/api/tags") {
    standIn.asked++;
    return Response.json({ models: [KNOWN, ...standIn.listed].map((name) => ({ name })) });
  }
  if (url === "https://ollama.com/api/show") {
    const id = (JSON.parse(String(init?.body ?? "{}")) as { model?: string }).model;
    if (id === KNOWN) return Response.json({ capabilities: ["completion", "thinking"], thinking: { values: standIn.values } });
    if (id && standIn.listed.includes(id)) return Response.json({ capabilities: ["completion"], model_info: { "proof.context_length": 64000 } });
    return Response.json({ error: "model not found" }, { status: 404 });
  }
  if (url === "https://models.dev/api.json") return Response.json({});
  throw new Error(`offline: ${url}`);
}) as typeof fetch;

type Menu = { ref: string; thinkingLevels: string[] }[];
/** The model menu as the page reads it (GET /api/models). */
async function menu(env: ProofEnv): Promise<Menu> {
  const res = await env.request("/api/models");
  if (!res.ok) throw new Error(`the model menu answered ${res.status}`);
  return (await res.json()) as Menu;
}

const knownLevels = (models: Menu): string[] => {
  const known = models.find((m) => m.ref === `${OLLAMA}/${KNOWN}`);
  if (!known) throw new Error(`the model menu has no ${OLLAMA}/${KNOWN}: ${models.map((m) => m.ref).join(", ")}`);
  return known.thinkingLevels;
};
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * The model list after the round, reached from `press` (its route and module): a model ollama.com's list names for
 * the first time is offered, and KNOWN's levels are the ones /api/show gives it now. Each arrange changes both on
 * the stand-in (the levels to a set the menu doesn't show now), so a round that didn't run, or ran and wasn't applied
 * to the model runtime, shows the earlier list.
 */
const listCheck = (press: string): EffectProof<{ newModel: boolean; levels: boolean }> => ({
  seam: `${press} → the round, server/harness/pi/model-sync.ts modelCheck().checkNow(), ollama.com's /api/tags and /api/show stood in → model-levels.json → reapplyModelLevels onto the server's one model runtime → the model menu, GET /api/models, server/models.ts listModels`,
  arrange: async (env) => {
    const at = round++;
    standIn.listed.push(`fresh-${at}`);
    const now = knownLevels(await menu(env));
    const levels = LEVELS.find((l) => !same(l.menu, now))!;
    standIn.values = levels.values;
    return { fresh: `${OLLAMA}/fresh-${at}`, menu: levels.menu };
  },
  observe: async (h, env) => {
    const { fresh, menu: want } = h as { fresh: string; menu: string[] };
    const models = await menu(env);
    return { newModel: models.some((m) => m.ref === fresh), levels: same(knownLevels(models), want) };
  },
  before: { newModel: false, levels: false },
  after: { newModel: true, levels: true },
});
export const CHECK_NOW_LIST = listCheck("POST /api/settings/models/check, server/app.ts");
export const TEST_ROUND_LIST = listCheck("POST /api/settings/accounts/keys/ollama-cloud/test → server/provider-keys.ts test, the shared reading linkOllamaReading");

/** Check Now, as Settings → Models presses it. */
export const CHECK_OLLAMA: ActionBinding = {
  press: (env) => env.request("/api/settings/models/check", { method: "POST" }),
  places: { models: { provenIn: MODELS_CHECK_PROOF, by: "server/app.ts" } },
};

/**
 * The model menu after Fireworks' check: it offers exactly the proof's Fireworks models the key may use now. Each
 * arrange has the stand-in let the key use another one than the menu offers now, so a check that didn't run, or ran
 * and wasn't handed to the model runtime, shows the earlier offer.
 */
export const FIREWORKS_LIST: EffectProof<boolean> = {
  seam: "POST /api/settings/models/check/fireworks, server/fireworks/routes.ts → server/harness/pi/fireworks.ts fireworksCheck().checkNow(): each candidate asked, Fireworks stood in, the list file written and synced onto the server's one model runtime → the model menu, GET /api/models, server/models.ts listModels",
  arrange: async (env) => {
    const offered = new Set((await menu(env)).map((m) => m.ref));
    const now = FW.filter((id) => offered.has(`fireworks/${id}`));
    const next = now.length === 1 && now[0] === FW[0] ? FW[1] : FW[0];
    fireworks.usable = new Set([next]);
    return next;
  },
  observe: async (h, env) => {
    const offered = (await menu(env)).map((m) => m.ref).filter((r) => FW.some((id) => r === `fireworks/${id}`));
    return offered.length === 1 && offered[0] === `fireworks/${h as string}`;
  },
  before: false,
  after: true,
};

/** Check Now on Fireworks' line, as Settings → Models presses it. */
export const CHECK_FIREWORKS: ActionBinding = {
  press: (env) => env.request("/api/settings/models/check/fireworks", { method: "POST" }),
  places: { models: { provenIn: MODELS_CHECK_PROOF, by: "server/fireworks/routes.ts" } },
};

/** Test on the Ollama Cloud row, as Settings → Accounts presses it: that row's key is checked in the same round. */
export const pressOllamaTest = (env: ProofEnv): Promise<Response> => env.request(`/api/settings/accounts/keys/${OLLAMA}/test`, { method: "POST" });

export const MODELS_ACTIONS = { "models.check-ollama": CHECK_OLLAMA, "models.check-fireworks": CHECK_FIREWORKS } satisfies Record<string, ActionBinding>;
