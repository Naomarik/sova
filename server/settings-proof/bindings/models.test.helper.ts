/**
 * Settings → Models' Check Now for Ollama Cloud (shared/settings/models.ts models.check-ollama), pressed as the screen
 * presses it (POST /api/settings/models/check), and Settings → Accounts' Test on the Ollama Cloud row
 * (accounts.test-key, POST /api/settings/accounts/keys/ollama-cloud/test), which runs that same round. Both are proven
 * in a test file of their own (server/settings-proof/models-check.test.ts): the round's check is a process singleton
 * (server/harness/pi/model-sync.ts modelCheck) that reads whether checks may run once, when it is made, and that
 * file's model runtime reads a models.json with Ollama Cloud in it. Every request of the round (ollama.com's
 * /api/tags, /api/show and /api/usage, models.dev) is answered in-process by the stand-in below.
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
export const OLLAMA_AUTH = { [OLLAMA]: { type: "api_key", key: OLLAMA_KEY } };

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

/** The process's fetch while that file runs: ollama.com as the stand-in answers, models.dev empty, nothing else. */
export const standInFetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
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

/** Test on the Ollama Cloud row, as Settings → Accounts presses it: that row's key is checked in the same round. */
export const pressOllamaTest = (env: ProofEnv): Promise<Response> => env.request(`/api/settings/accounts/keys/${OLLAMA}/test`, { method: "POST" });

export const MODELS_ACTIONS = { "models.check-ollama": CHECK_OLLAMA } satisfies Record<string, ActionBinding>;
