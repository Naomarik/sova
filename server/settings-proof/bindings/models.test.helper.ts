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
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ModelInstructions } from "../../../shared/model-instructions";
import type { ActionBinding, EffectProof, ProofEnv, SettingBinding } from "../engine.test.helper";
import { json, PROOF_PI_BASE, PROOF_PI_MODEL, PROOF_PI_OTHER } from "../harness.test.helper";
import { aTurn, cwdOf as turnCwd, hold, newChat } from "./profiles.test.helper";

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

// ---- the model policy: which providers and models may be used at all ------------------------------------------

type Policy = { disabledProviders: string[]; disabledModels: string[]; subagentDisabledProviders: string[]; subagentDisabledModels: string[] };
/**
 * Save Changes on Settings → Models: the whole policy as it stands (GET /api/settings/models), one list replaced, sent
 * back whole (PUT /api/settings/models), as the screen's staged form sends it (src/lib/model-policy.ts).
 */
async function savePolicy(env: ProofEnv, key: keyof Policy, list: string[]): Promise<Response> {
  const now = (await (await env.request("/api/settings/models")).json()) as Policy;
  return env.request("/api/settings/models", json("PUT", { ...now, [key]: list }));
}

/** The words a refusal by the policy has (server/model-policy.ts modelDenial), for either list. */
const TURNED_OFF = "turned off in Settings → Models";
const cwdOf = (env: ProofEnv) => {
  const cwd = join(env.agentDir, "proof-policy-cwd");
  mkdirSync(cwd, { recursive: true });
  return cwd;
};
async function aNewChat(env: ProofEnv): Promise<string> {
  const res = await env.request("/api/sessions", json("POST", { cwd: cwdOf(env) }));
  const out = (await res.json()) as { path?: string; error?: string };
  if (!res.ok || !out.path) throw new Error(`a new chat: ${res.status} ${out.error}`);
  return out.path;
}
/** Put the chat at `path` on `model`, as its model menu does (POST /api/sessions/configure): "refused" with the policy's words, else "allowed" (set). */
async function configureTo(env: ProofEnv, path: string, model: string): Promise<string> {
  const res = await env.request("/api/sessions/configure", json("POST", { path, model }));
  const text = await res.text();
  if (res.ok) return "allowed";
  if (text.includes(TURNED_OFF)) return "refused";
  throw new Error(`configuring ${model}: ${res.status} ${text}`);
}

/**
 * A chat kept open across every save, put on PROOF_PI_MODEL once, while nothing is off (the binding's prepare, after
 * the engine empties the store), as a page keeps the chat it shows (a client attached).
 */
let held: Promise<string> | undefined;
function heldOnModel(env: ProofEnv): Promise<string> {
  held ??= (async () => {
    // pi's retry off, so a turn whose request fails ends at once.
    writeFileSync(join(env.agentDir, "settings.json"), JSON.stringify({ defaultProvider: PROOF_PI_MODEL.split("/")[0], defaultModel: PROOF_PI_MODEL.split("/")[1], defaultThinkingLevel: "off", retry: { enabled: false } }));
    const path = await aNewChat(env);
    if ((await configureTo(env, path, PROOF_PI_MODEL)) !== "allowed") throw new Error(`the held chat wasn't put on ${PROOF_PI_MODEL}`);
    const { acquireChat } = await import("../../chat-manager");
    (await acquireChat(path)).attach({ send: () => {} } as never);
    return path;
  })();
  return held;
}
let sends = 0;
/**
 * The held chat's next message (POST /api/sessions/prompt): "refused" with the policy's words before anything is sent,
 * or "allowed": sent, the message's request caught at the model's address (the test file refuses every request: nothing leaves
 * the process) and its turn waited out.
 */
async function nextMessage(env: ProofEnv, path: string): Promise<string> {
  const [{ acquireChatHandle }, { until }] = await Promise.all([import("../../chat-handle"), import("../../merge-queue/testing/queue-kit")]);
  const h = await acquireChatHandle(path);
  await until(() => !h.mirror.running, "the held chat's earlier turn to end");
  const text = `Go on. (policy proof ${++sends})`;
  const was = globalThis.fetch;
  let sent = false;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith("http://127.0.0.1:9/") && (typeof init?.body === "string" ? init.body : await new Request(input, init).text()).includes(text)) sent = true;
    return was(input, init);
  }) as typeof fetch;
  try {
    const res = await env.request("/api/sessions/prompt", json("POST", { path, text }));
    const said = await res.text();
    if (!res.ok) {
      if (said.includes(TURNED_OFF)) return "refused";
      throw new Error(`a message: ${res.status} ${said}`);
    }
    await until(() => sent, "the message's model request");
    await until(() => !h.mirror.running, "the message's turn to end");
    return "allowed";
  } finally {
    globalThis.fetch = was;
  }
}

/** The Anthropic row of Settings → Accounts' keys (GET /api/settings/accounts/keys): is its provider on? */
async function anthropicRowOn(env: ProofEnv): Promise<boolean> {
  const info = (await (await env.request("/api/settings/accounts/keys")).json()) as { rows: { provider: string; providerEnabled: boolean }[] };
  const row = info.rows.find((r) => r.provider === "anthropic");
  if (!row) throw new Error("no anthropic row");
  return row.providerEnabled;
}

/**
 * A playbook of the user's own whose one team has a helper that may run on PROOF_PI_MODEL, else PROOF_PI_OTHER: the
 * model its card resolves the helper to is the one its worker is started on (server/playbook-runs/env.ts liveEnv,
 * the subagent view of the policy).
 */
const ROLES_PLAYBOOK = "proof-roles";
let rolesChat: Promise<string> | undefined;
function rolesCard(env: ProofEnv): Promise<string> {
  rolesChat ??= (async () => {
    const dir = join(env.agentDir, "sova", "playbooks", ROLES_PLAYBOOK);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "PLAYBOOK.md"), "---\ntitle: Proof roles\ndescription: A helper on the proof's models\n---\nLook.\n");
    const models = [PROOF_PI_MODEL, PROOF_PI_OTHER].map((model) => ({ model, effort: "low" }));
    writeFileSync(join(dir, "playbook.json"), JSON.stringify({ version: 1, inputs: [], teams: { lookers: { goal: "Look", members: { helper: { label: "Helper", brief: "Looks", kind: "routine", models } } } }, steps: [{ id: "look", label: "Look", teams: ["lookers"] }] }));
    return aNewChat(env);
  })();
  return rolesChat;
}
/** The card opened in that chat (POST /api/playbook-runs; again, the same card drawn now): the helper's model, or null with none it may run on. */
async function helperModel(env: ProofEnv): Promise<string | null> {
  const path = await rolesCard(env);
  const res = await env.request("/api/playbook-runs", json("POST", { playbook: { source: "user", id: ROLES_PLAYBOOK }, cwd: cwdOf(env), path, text: "look" }));
  if (!res.ok) throw new Error(`the card: ${res.status} ${await res.text()}`);
  const view = (await res.json()) as { teams: { members: { id: string; resolved?: { model?: string } | null }[] }[] };
  const helper = view.teams[0]?.members.find((m) => m.id === "helper");
  if (!helper) throw new Error("the card has no helper");
  return helper.resolved?.model ?? null;
}
/** The workers place: the model a playbook card's helper is started on, by the subagent view of the policy. */
const cardHelper = (expect: (v: string[]) => string | null) => ({
  seam: "PUT /api/settings/models → a playbook card drawn, POST /api/playbook-runs, server/playbook-runs/env.ts liveEnv resolve, server/delegate.ts workerDenial: the model the card's helper is started on",
  observe: helperModel,
  expect,
  opened: { none: "a card resolves its helper from the policy each time it is drawn; the worker it starts is made after" },
});
/** The helper's model when `first` (PROOF_PI_MODEL) or `both` its models are off for workers. */
const helperOn = (first: boolean, both: boolean): string | null => (both ? null : first ? PROOF_PI_OTHER : PROOF_PI_MODEL);

/** "refused" for the policy's words (either list's), "allowed" for no problem, else the problem itself. */
const said = (problem: string | null | undefined): string => (!problem ? "allowed" : problem.includes(TURNED_OFF) ? "refused" : problem);

/** Session titles' first model set to PROOF_PI_MODEL, as Settings → Summaries saves it (PUT /api/settings/session-titles). */
async function titlesOnModel(env: ProofEnv): Promise<void> {
  const { settings } = (await (await env.request("/api/settings/session-titles")).json()) as { settings: { primary: Record<string, unknown> } & Record<string, unknown> };
  const res = await env.request("/api/settings/session-titles", json("PUT", { ...settings, primary: { ...settings.primary, backend: "pi", model: PROOF_PI_MODEL } }));
  if (!res.ok) throw new Error(`the title model wasn't saved: ${await res.text()}`);
}
/** The Project Assistant's default reply model set to PROOF_PI_MODEL, as Settings → Organizations saves it. */
async function assistantOnModel(env: ProofEnv): Promise<void> {
  const res = await env.request("/api/settings/project-assistant", json("PUT", { assistant: { model: PROOF_PI_MODEL } }));
  if (!res.ok) throw new Error(`the assistant's default wasn't saved: ${await res.text()}`);
}
/** Memory's summarizer set to PROOF_PI_MODEL with no fallback, as Settings → Memory saves it (PUT /api/settings/memory). */
async function summarizerOnModel(env: ProofEnv): Promise<void> {
  const { settings } = (await (await env.request("/api/settings/memory")).json()) as { settings: { summarizer: Record<string, unknown> } & Record<string, unknown> };
  const res = await env.request("/api/settings/memory", json("PUT", { ...settings, summarizer: { ...settings.summarizer, primary: { backend: "pi", model: PROOF_PI_MODEL, effort: "off" }, fallback: null } }));
  if (!res.ok) throw new Error(`the summarizer wasn't saved: ${await res.text()}`);
}
/** One summary as every chat asks for one (server/memory/chat.ts summarizeForChat): "refused" in the policy's words
    before the model is asked, else "allowed" (asked: the test file refuses the request, so it fails after). */
async function summaryAsked(): Promise<string> {
  const { summarizeForChat } = await import("../../memory/chat");
  try {
    await summarizeForChat({ system: "Summarize.", prompt: "A message to summarize.", sessionId: "proof-policy-summary" });
    return "allowed";
  } catch (e) {
    return (e as Error).message.includes(TURNED_OFF) ? "refused" : "allowed";
  }
}

/** Decisions' fallback set to PROOF_PI_MODEL and Jev off, as Settings → Decisions saves it (PUT /api/settings/decisions). */
async function fallbackOnModel(env: ProofEnv): Promise<void> {
  const { settings } = (await (await env.request("/api/settings/decisions")).json()) as { settings: { jev: Record<string, unknown> } & Record<string, unknown> };
  const res = await env.request("/api/settings/decisions", json("PUT", { ...settings, jev: { ...settings.jev, enabled: false }, fallback: { backend: "pi", model: PROOF_PI_MODEL, effort: "off" } }));
  if (!res.ok) throw new Error(`the fallback wasn't saved: ${await res.text()}`);
}
/** A decision runtime as the server makes it (server/decide-runtime.ts createDecisionRuntime, its own model deps), Jev unreachable. */
const aDecisionRuntime = async () =>
  (await import("../../decide-runtime")).createDecisionRuntime({
    fetch: (async () => {
      throw new Error("Jev unreachable (the proof's stand-in)");
    }) as unknown as typeof fetch,
    callsFile: null,
    log: () => {},
  });
/** One check through it: "refused" in the policy's words before the fallback's model is asked, else "allowed" (asked:
    the test file refuses the request, so it fails after). */
async function checkAsked(rt: Awaited<ReturnType<typeof aDecisionRuntime>>): Promise<string> {
  try {
    await rt.provider.decide({ purpose: "attention", state: { assistant_last: "Shall I push?" }, questions: { asks: { type: "boolean", instructions: "Does it ask?" } } } as never);
    return "allowed";
  } catch (e) {
    return (e as Error).message.includes(TURNED_OFF) ? "refused" : "allowed";
  }
}

/** An organization with no reply model of its own: it answers on the default. */
const PROOF_ORG = "proof-policy-org";

/** The places of the global lists reached in this process beyond the chat's model and the workers'. */
const GLOBAL_PLACES = {
  titles: {
    seam: "PUT /api/settings/models → server/app.ts titleModelProblem, what the title sweep and Settings → Summaries' Session titles read: GET /api/settings/session-titles, the first model's problem",
    observe: async (env: ProofEnv) => said(((await (await env.request("/api/settings/session-titles")).json()) as { unusable?: { primary?: string } }).unusable?.primary),
    expect: (_v: string[]) => "allowed",
    opened: { none: "the title models are judged at each sweep and each read of the section; nothing holds a judgement" },
  },
  "merge-queue": {
    seam: "PUT /api/settings/models → server/merge-queue/models.ts liveModelCheck().denial, the check a landing's checks and merge thread are started with",
    observe: async () => said(await (await import("../../merge-queue/models")).liveModelCheck().denial(PROOF_PI_MODEL)),
    expect: (_v: string[]) => "allowed",
    // The check is asked as a landing starts; a landing started before the save keeps the models it started with.
    opened: { pending: "a landing started before the save, its checks and merge thread already on their models: the merge queue's own world (Merge Queue's proof)" },
  },
  decisions: {
    seam: "PUT /api/settings/models → server/decide-runtime.ts createDecisionRuntime, the fallback's denial in its own model deps, before server/decide-llm.ts asks the model: one check with Jev off",
    observe: async () => checkAsked(await aDecisionRuntime()),
    expect: (_v: string[]) => "allowed",
    // A decision runtime made before the save (the server's one, made at its start) asks the policy at its next check.
    opened: { take: aDecisionRuntime, observe: (h: unknown) => checkAsked(h as Awaited<ReturnType<typeof aDecisionRuntime>>) },
  },
  summaries: {
    seam: "PUT /api/settings/models → server/memory/chat.ts summarizeForChat, the summarizer as every chat runs it, its denied check, before server/memory/summarizer.ts asks the model",
    observe: summaryAsked,
    expect: (_v: string[]) => "allowed",
    opened: { none: "each summary asks the policy as it runs; nothing holds a judgement" },
  },
  "project-assistant": {
    seam: "PUT /api/settings/models → server/project-assistant-ready.ts assistantReplyState, the one predicate every reader of the Project Assistant asks: an organization on the default reply model, ready or turned off",
    observe: async () => {
      const state = await (await import("../../project-assistant-ready")).assistantReplyState(PROOF_ORG);
      return state?.problem === "turned-off" ? "refused" : state?.ready ? "allowed" : `not ready: ${state?.problem ?? "no model"}`;
    },
    expect: (_v: string[]) => "allowed",
    opened: { none: "the predicate is asked at each message, upload and view; nothing holds its answer" },
  },
};
/** One follower module of a place not driven here, with why: counted in settings-proof/pending.json as "<id> × <context> × <module>". */
const waits = (by: string, pending: string) => ({ pending, by });
const IN_ITS_PROCESS = "in the chat's own pi process, which this file doesn't start: a real-process check";
/** The model place's modules beyond the two driven here (the configure route, and the chat's own gate at its next message). */
const MODELS_WAITING = [
  waits("server/default-start.ts", "a new chat started on a default profile whose model is off isn't put on it, and says why: needs a default profile on the model (Profiles' world)"),
  waits("server/session-profile-routes.ts", "a chat's switch to a profile whose model is off is refused: needs a profile on the model saved first (Profiles' world)"),
  waits("pi-config/extensions/model-policy/index.ts", `the model-policy extension refuses a turned-off model at a model change and a turn, ${IN_ITS_PROCESS}`),
  waits("pi-config/extensions/command-palette/index.ts", `the command palette's model list leaves turned-off models out, ${IN_ITS_PROCESS}`),
];
/** The workers place's modules beyond the playbook card's (server/playbook-runs/env.ts). */
const WORKERS_WAITING = [
  waits("pi-config/extensions/subagents/index.ts", `the subagents extension refuses a worker on a model off for workers at discovery and spawn, ${IN_ITS_PROCESS}`),
  waits("server/harness/pi/modes.ts", "it hands the policy's subagent view to a hosted chat's subagents runtime: driven only with a hosted chat's own process"),
];
const OVERSEER_WORKERS_WAITING = waits("server/overseer.ts", "the Overseer warns at its settings save that its explorer is off for workers; the explorer's spawn after a policy save is refused by the subagents extension in the Overseer's own process");
/** A team's roles and members, checked against the policy at each team action: Team Process's start record. */
const TEAMS_WAITING = {
  pending:
    "a team member's model at its start (the subagents extension's tupleCheck, in the chat's own process): Team Process's start-record tests, server/settings-proof/handoff-team-member.test.ts and its .integration.test.ts on feat/settings-process, not yet on this branch",
};
const POLICY_GATE_WAITING = waits("pi-config/extensions/topic-outline/summarizers/policy-gate.ts", `the summary line's chain skips a turned-off model in the topic-outline extension, ${IN_ITS_PROCESS}`);

/** GLOBAL_PLACES with what each must show for `off`. */
const globalPlaces = (off: (v: string[]) => boolean) =>
  Object.fromEntries(Object.entries(GLOBAL_PLACES).map(([c, p]) => [c, { ...p, expect: (v: string[]) => (off(v) ? "refused" : "allowed") }])) as typeof GLOBAL_PLACES;

/** One of the two global lists, PROOF_PI_MODEL refused when `off(v)` says so. */
function globalList(key: "disabledProviders" | "disabledModels", values: string[][], off: (v: string[]) => boolean, rest: SettingBinding<string[]>["places"]): SettingBinding<string[]> {
  return {
    values,
    save: (v, env) => savePolicy(env, key, v),
    malformed: [
      { body: { [key]: "everything" }, error: "Expected { disabledProviders, subagentDisabledProviders: string[]", send: (b, env) => env.request("/api/settings/models", json("PUT", b)) },
    ],
    prepare: async (env) => {
      await heldOnModel(env);
      await titlesOnModel(env);
      await assistantOnModel(env);
      await summarizerOnModel(env);
      await fallbackOnModel(env);
    },
    places: {
      models: [
        {
          seam: "PUT /api/settings/models, server/model-policy.ts writeModelPolicy → a new chat put on the model, POST /api/sessions/configure, server/sessions-configure.ts configureSession: refused with the policy's words, or allowed; opened, a chat on the model sends its next message or refuses it, server/chat-manager.ts assertModelAllowed",
          observe: async (env) => configureTo(env, await aNewChat(env), PROOF_PI_MODEL),
          expect: (v) => (off(v) ? "refused" : "allowed"),
          // A chat already on the model, kept open across the save: its next message.
          opened: { take: heldOnModel, observe: (h, env) => nextMessage(env, h as string) },
        },
        ...MODELS_WAITING,
      ],
      ...globalPlaces(off),
      summaries: [globalPlaces(off).summaries, POLICY_GATE_WAITING],
      ...rest,
    },
  };
}

/** The places of the global lists not driven yet, each with why. */
const GLOBAL_NEXT = {
  // server/overseer.ts reads the policy only as its settings are saved (a model turned off refused, the explorer warned
  // of); after that its conversation's next message is refused by the chat's own gate (server/chat-manager.ts): proven
  // at the Overseer by proveOnePlace in server/settings-proof/receiver-overseer-model.test.ts, with its briefs, its
  // check's brief and a job's end. What waits is its explorer's spawn, refused by the subagents extension in its process.
  overseer: { pending: "the Overseer's explorer after a save of the policy: its spawn, refused by the subagents extension in the Overseer's own chat process (its model's next turn is proven in receiver-overseer-model.test.ts)" },
  "new-chats": {
    pending:
      "a new chat on a default profile whose model is off starts on none (server/default-start.ts startOnDefault and server/session-profile-routes.ts applyProfile at the start, server/chat-manager.ts setModelRef at the model switch): Team Process's start-record tests, server/settings-proof/handoff-chat.test.ts and its .integration.test.ts on feat/settings-process, not yet on this branch",
  },
  teams: TEAMS_WAITING,
  "open-chats": { pending: "a design run's model choices (server/design/*: the coordinator's design_models, reached only through a design run's ports) and describing an image for a model that can't see (the vision-delegate extension, in the chat's process)" },
} satisfies SettingBinding<string[]>["places"];

const PROVIDERS_OFF = globalList(
  "disabledProviders",
  [["anthropic", "proof-pi"], ["groq"], ["anthropic"]],
  (v) => v.includes("proof-pi"),
  {
    accounts: {
      seam: "PUT /api/settings/models → server/provider-keys.ts row, providerEnabled: the Anthropic row of GET /api/settings/accounts/keys says whether its provider is on",
      observe: anthropicRowOn,
      expect: (v: string[]) => !v.includes("anthropic"),
      opened: { none: "the row is read from the policy file at each request; nothing holds it" },
    },
    workers: [cardHelper((v) => helperOn(v.includes("proof-pi"), v.includes("proof-pi"))), ...WORKERS_WAITING],
    ...GLOBAL_NEXT,
  },
);
const MODELS_OFF = globalList("disabledModels", [["proof-pi/thinker", "proof-vis/seer"], ["proof-pi/plain"], ["proof-pi/plain", "proof-pi/thinker"]], (v) => v.includes(PROOF_PI_MODEL), {
  workers: [cardHelper((v) => helperOn(v.includes(PROOF_PI_MODEL), v.includes(PROOF_PI_MODEL) && v.includes(PROOF_PI_OTHER))), ...WORKERS_WAITING],
  ...GLOBAL_NEXT,
});

/**
 * A design call's model choice: design/setup.ts designModelAllowed over the saved policy, read at each design call
 * (the Setup card, design_models, a new design's model check): whether PROOF_PI_MODEL may run a design.
 */
async function designAllows(ref: string): Promise<boolean> {
  const [{ readModelPolicy }, { designModelAllowed }] = await Promise.all([import("../../model-policy"), import("../../design/setup")]);
  return designModelAllowed(readModelPolicy(), ref);
}
/** The open-chats place of a subagent list: the next design call reads the saved policy (false/true by the list value). */
const DESIGN_OPEN_CHATS = (expectAllowed: (v: string[]) => boolean) => ({
  seam: "server/design/setup.ts designModelAllowed over server/model-policy.ts readModelPolicy (a design run's model choices at its next call: the Setup card, design_models and a new design's model check): whether PROOF_PI_MODEL may run a design",
  observe: () => designAllows(PROOF_PI_MODEL),
  expect: (v: string[]) => expectAllowed(v),
  opened: { take: async () => (ref: string) => designAllows(ref), observe: async (h: unknown) => (h as (ref: string) => Promise<boolean>)(PROOF_PI_MODEL) },
});
/** One of the two subagent lists: the workers place, a team's roles, and a design run's model choices in an open chat. */
const subagentList = (key: "subagentDisabledProviders" | "subagentDisabledModels", values: string[][], expect: (v: string[]) => string | null, expectDesign: (v: string[]) => boolean): SettingBinding<string[]> => ({
  values,
  save: (v, env) => savePolicy(env, key, v),
  malformed: [{ body: { [key]: ["one", 2] }, error: "Expected { disabledProviders, subagentDisabledProviders: string[]", send: (b, env) => env.request("/api/settings/models", json("PUT", b)) }],
  places: { workers: [cardHelper(expect), ...WORKERS_WAITING, OVERSEER_WORKERS_WAITING], teams: TEAMS_WAITING, "open-chats": DESIGN_OPEN_CHATS(expectDesign) },
});
const SUBAGENT_PROVIDERS_OFF = subagentList("subagentDisabledProviders", [["proof-pi"], ["groq"]], (v) => helperOn(v.includes("proof-pi"), v.includes("proof-pi")), (v) => !v.includes("proof-pi"));
const SUBAGENT_MODELS_OFF = subagentList("subagentDisabledModels", [["proof-pi/thinker"], ["proof-pi/plain"], ["proof-pi/plain", "proof-pi/thinker"]], (v) =>
  helperOn(v.includes(PROOF_PI_MODEL), v.includes(PROOF_PI_MODEL) && v.includes(PROOF_PI_OTHER)), (v) => !v.includes(PROOF_PI_MODEL));

// ---- At once: how many requests each provider may have at once on this device ----------------------------------

/** Requests sent at once in each look: more than any limit tried, so a limit shows as the number running together. */
const AT_ONCE_ASKED = 3;
/** A decision runtime's one-shot provider on PROOF_PI_MODEL (server/decide-llm.ts createLlmProvider, as Decisions'
    fallback makes it), its model a stand-in that holds every request until let go, counting those running together. */
function heldOneShots(env: ProofEnv) {
  return (async () => {
    const { createLlmProvider } = await import("../../decide-llm");
    const state = { running: 0, most: 0, waiting: [] as (() => void)[] };
    const runtime = {
      getModel: (provider: string, id: string) => ({ id, provider, reasoning: false }),
      hasConfiguredAuth: () => true,
      completeSimple: async () => {
        state.running++;
        state.most = Math.max(state.most, state.running);
        await new Promise<void>((r) => state.waiting.push(r));
        state.running--;
        return { content: [{ type: "text", text: JSON.stringify({ asks: true }) }], stopReason: "stop", usage: { input: 1, output: 1 } };
      },
    };
    const provider = createLlmProvider({ backend: "pi", model: PROOF_PI_MODEL, effort: "off" }, { runtime: async () => runtime as never, agentDir: () => env.agentDir });
    return { provider, state };
  })();
}
/** AT_ONCE_ASKED decisions at once through `h`: how many reached the model together, once that stopped growing. */
async function mostAtOnce(h: Awaited<ReturnType<typeof heldOneShots>>): Promise<number> {
  const { provider, state } = h;
  state.most = 0;
  const stop = new AbortController();
  const asks = Array.from({ length: AT_ONCE_ASKED }, () =>
    provider.decide({ signal: stop.signal, purpose: "attention", state: { assistant_last: "Shall I push?" }, questions: { asks: { type: "boolean", instructions: "Does it ask?" } } } as never).catch(() => undefined),
  );
  // Settled: no new request reached the model for a while (the gate hands a free slot on within milliseconds).
  let seen = -1;
  for (let quiet = 0, until = Date.now() + 5_000; quiet < 4 && Date.now() < until; await new Promise((r) => setTimeout(r, 25))) {
    quiet = state.most === seen ? quiet + 1 : 0;
    seen = state.most;
  }
  const most = state.most;
  // Those still waiting for a slot are called off; those at the model answer.
  stop.abort();
  state.waiting.splice(0).forEach((r) => r());
  await Promise.all(asks);
  return most;
}

const REQUEST_LIMITS: SettingBinding<Record<string, number>> = {
  values: [{ "proof-pi": 1 }, { "proof-pi": 2, zai: 5 }, { zai: 3 }],
  save: (v, env) => env.request("/api/settings/provider-limits", json("PUT", { limits: v })),
  places: {
    models: [
      {
        seam: "PUT /api/settings/provider-limits, server/provider-limits.ts saveProviderLimits → server/decide-llm.ts createLlmProvider, a one-shot's slot of its provider: the most requests to it running at once",
        observe: async (env) => mostAtOnce(await heldOneShots(env)),
        expect: (v) => Math.min(v["proof-pi"] ?? AT_ONCE_ASKED, AT_ONCE_ASKED),
        // A one-shot provider made before the save, asked after it: it takes its slots as the file says then.
        opened: { take: heldOneShots, observe: (h) => mostAtOnce(h as Awaited<ReturnType<typeof heldOneShots>>) },
      },
      waits("pi-config/extensions/provider-limits/index.ts", `the provider-limits extension gates each chat's and worker's model request, ${IN_ITS_PROCESS}`),
      waits("pi-config/extensions/provider-limits/stream.ts", `its gated stream takes a slot per model request, ${IN_ITS_PROCESS}`),
      waits("server/chat-manager.ts", "it marks a hosted special chat's runs as background work for the gate (markBackground): a background chat's turn isn't driven here"),
    ],
  },
};

// ---- Instructions: the user's own texts for a model ------------------------------------------------------------

type Texts = ModelInstructions["models"];
/** Texts a prompt holds nowhere else; the binding's chats and workers run on PROOF_PI_BASE. */
const PROOF_TEXTS = ["Proof: draw a diagram.", "Proof: answer in verse.", "Proof: report in one line.", "Proof: list the files."] as const;
const [DRAW, VERSE, LINE, FILES] = PROOF_TEXTS;
/** Which of the proof's texts `said` holds, in order: exactly the one saved for the model, never another model's or an earlier one. */
const textsIn = (said: string): string => PROOF_TEXTS.filter((t) => said.includes(t)).join(" + ") || "none";

/** Save Changes as the screen sends it: the page's own form read and write over the in-process app. */
async function saveInstructions(env: ProofEnv, texts: Texts): Promise<Response> {
  const { MODELS_INSTRUCTIONS_FORM } = await import("../../../src/lib/settings-forms/models");
  const t = (path: string, init?: RequestInit) => env.request(path, init);
  const fresh = await MODELS_INSTRUCTIONS_FORM.read(t);
  const out = await MODELS_INSTRUCTIONS_FORM.write(t, { "models.instructions": texts }, fresh);
  return out.ok ? Response.json(out.read.values) : Response.json({ error: out.message }, { status: out.status ?? 400 });
}
/** A chat of the user's own on PROOF_PI_BASE, nothing naming a profile for it. */
const aChatOnBase = (env: ProofEnv): Promise<string> => newChat(env, { link: true });

/** A worker on PROOF_PI_BASE started as its chat starts one, through the host Sova hands the chat: the text its start carries, which its process is built with. */
async function workerStart(): Promise<string> {
  const { modelInstructionsStamped } = await import("../../chat-manager");
  let carried: string | undefined;
  const host = { start: async (req: { spec: { modelInstructions?: string } }) => void (carried = req.spec.modelInstructions) };
  const spec = { kind: "worker", parent: { sessionId: "p", path: "/p.jsonl", workerId: "ag_01" }, model: PROOF_PI_BASE };
  await modelInstructionsStamped(host as never).start({ key: "proof", spec, session: { new: { dir: "/d" } }, task: "go" } as never);
  return textsIn(carried ?? "");
}
/** A team's coordinator, monitor and members start through that same host, their start marked in no way of its own. */
const workerPlace = {
  seam: "PUT /api/settings/model-instructions → server/chat-manager.ts modelInstructionsStamped, the host every worker and team member of a chat is started through: the text its start carries",
  observe: workerStart,
  expect: (v: Texts) => v[PROOF_PI_BASE]?.subagents ?? "none",
  opened: { none: "a worker's text is fixed in its own start (its recorded loadout), which no save reaches; a start after the save reads the texts again" },
};

const INSTRUCTIONS: SettingBinding<Texts> = {
  // Each beside the model's other text, or another model's: only the one for this model and this kind may be told.
  values: [
    { [PROOF_PI_BASE]: { main: DRAW, subagents: LINE } },
    { [PROOF_PI_BASE]: { main: VERSE, subagents: FILES }, [PROOF_PI_OTHER]: { main: DRAW, subagents: LINE } },
    { [PROOF_PI_OTHER]: { main: DRAW, subagents: LINE } },
  ],
  save: (v, env) => saveInstructions(env, v),
  malformed: [
    { body: { models: { [PROOF_PI_BASE]: { main: "x".repeat(8001) } } }, error: `${PROOF_PI_BASE}'s Main chat instructions can be at most 8,000 characters.`, send: (b, env) => env.request("/api/settings/model-instructions", json("PUT", b)) },
    { body: { models: { [PROOF_PI_BASE]: { subagents: 3 } } }, error: `${PROOF_PI_BASE}'s Subagents instructions must be text.`, send: (b, env) => env.request("/api/settings/model-instructions", json("PUT", b)) },
  ],
  prepare: async (env) => {
    // A turn whose request fails ends at once, on the model the chats open on.
    mkdirSync(turnCwd(env), { recursive: true });
    writeFileSync(join(env.agentDir, "settings.json"), JSON.stringify({ defaultProvider: PROOF_PI_BASE.split("/")[0], defaultModel: PROOF_PI_BASE.split("/")[1], defaultThinkingLevel: "off", retry: { enabled: false } }));
  },
  places: {
    "open-chats": {
      seam: "PUT /api/settings/model-instructions → server/harness/pi/model-instructions.ts modelInstructionsExtension, in a chat of the user's own: which texts its turn's model request carries",
      observe: async (env) => textsIn(await aTurn(env, await aChatOnBase(env))),
      expect: (v) => v[PROOF_PI_BASE]?.main ?? "none",
      // Held open with a turn told the earlier text: its next turn carries only the one saved since.
      opened: {
        take: async (env) => {
          const path = await hold(await aChatOnBase(env));
          await aTurn(env, path);
          return path;
        },
        observe: async (h, env) => textsIn(await aTurn(env, h as string)),
      },
    },
    workers: workerPlace,
    teams: workerPlace,
  },
};

export const MODELS_BINDINGS = { "models.instructions": INSTRUCTIONS, "models.request-limits": REQUEST_LIMITS, "models.providers-off": PROVIDERS_OFF, "models.models-off": MODELS_OFF, "models.subagent-providers-off": SUBAGENT_PROVIDERS_OFF, "models.subagent-models-off": SUBAGENT_MODELS_OFF } satisfies Record<string, SettingBinding>;
export const MODELS_ACTIONS = { "models.check-ollama": CHECK_OLLAMA, "models.check-fireworks": CHECK_FIREWORKS } satisfies Record<string, ActionBinding>;
