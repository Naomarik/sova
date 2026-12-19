/**
 * Settings → Experimental, proven (shared/settings/experimental.ts). Each setting is saved as the screen's Save Changes
 * saves the whole form: the page's own form spec (src/lib/settings-forms/experimental.ts EXPERIMENTAL_FORM) reads
 * GET /api/settings and writes the whole form as one PUT /api/settings, with only the transport replaced by the
 * in-process app. The places proven here, in this process:
 * - open-chats × pi-config/extensions/mode/prompt.ts: what a Delegate chat's turn tells it about team members' prompts
 *   (Team briefing), read at each composition, so a chat open across the save is told the new one at its next turn;
 * - open-chats × server/modes/engine.ts: whether a chat's turn tells it its workers are handed the plan (Hand a chat's
 *   plan to its workers), read at each turn.
 * The places that run agy (Antigravity's models and its Accounts tab) or the subagents extension in a chat's own process
 * (a team made after the save, the next worker a chat starts: EXPERIMENTAL_TEAMS) are proven in files of their own.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PlaceProof, ProofEnv, SettingBinding } from "../engine.test.helper";
import { json, PROOF_PI_BASE } from "../harness.test.helper";
import { aTurn, cwdOf, hold, newChat } from "./profiles.test.helper";

/** A turn the stand-in provider refuses ends at once (no retry), on pi's model the chats open on. */
async function quietTurns(env: ProofEnv): Promise<void> {
  mkdirSync(cwdOf(env), { recursive: true });
  writeFileSync(join(env.agentDir, "settings.json"), JSON.stringify({ defaultProvider: PROOF_PI_BASE.split("/")[0], defaultModel: PROOF_PI_BASE.split("/")[1], defaultThinkingLevel: "off", retry: { enabled: false } }));
}

type Change = { antigravity?: boolean; teamBriefing?: boolean; briefingMode?: "all" | "one"; alignWorkerCard?: boolean };
const CHANGE_IDS = {
  antigravity: "experimental.antigravity",
  teamBriefing: "experimental.team-briefing",
  briefingMode: "experimental.briefing-mode",
  alignWorkerCard: "experimental.plan-to-workers",
} as const;
/** Save Changes as the screen sends it: the page's own form read and write over the in-process app, `change` applied. */
async function saveForm(env: ProofEnv, change: Change): Promise<Response> {
  const { EXPERIMENTAL_FORM } = await import("../../../src/lib/settings-forms/experimental");
  const t = (path: string, init?: RequestInit) => env.request(path, init);
  const fresh = await EXPERIMENTAL_FORM.read(t);
  const next = { ...fresh.values } as Record<string, unknown>;
  for (const [k, v] of Object.entries(change)) if (v !== undefined) next[CHANGE_IDS[k as keyof typeof CHANGE_IDS]] = v;
  const out = await EXPERIMENTAL_FORM.write(t, next as typeof fresh.values, fresh);
  if (out.ok) return Response.json({ experimental: { antigravity: out.read.values["experimental.antigravity"], alignWorkerCard: out.read.values["experimental.plan-to-workers"] }, teamBriefing: { on: out.read.values["experimental.team-briefing"], mode: out.read.values["experimental.briefing-mode"] } });
  return Response.json({ error: out.message, ...(out.partial ? { partial: true } : {}) }, { status: out.status ?? 400 });
}

/** The text a turn's model request carries: its system prompt and every message, in order. */
function requestText(body: string): string {
  const parsed = JSON.parse(body) as { messages?: { content?: unknown }[] };
  return (parsed.messages ?? []).map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
}
const has = (text: string, sentence: string) => text.includes(sentence) || text.includes(JSON.stringify(sentence).slice(1, -1));

/** A chat in `mode` as its mode menu sets it (POST /api/mode), nothing naming a profile for it (a link member session). */
async function aChatIn(env: ProofEnv, mode: "delegate" | "normal"): Promise<string> {
  const path = await newChat(env, { link: true });
  const res = await env.request(`/api/mode?path=${encodeURIComponent(path)}`, json("POST", { mode, minorModes: [] }));
  if (!res.ok) throw new Error(`${mode}: ${res.status} ${await res.text()}`);
  return path;
}
/** Held open, as a page showing it keeps it, with a turn told the value before the save. */
const openChatIn = (mode: "delegate" | "normal") => async (env: ProofEnv) => {
  const path = await hold(await aChatIn(env, mode));
  await aTurn(env, path);
  return path;
};

/** What a Delegate chat's turn tells it a team member starts with. */
async function memberPrompts(env: ProofEnv, path: string): Promise<string> {
  const { WORKER_PROMPTS, WORKER_PROMPTS_BRIEFED } = await import("../../../pi-config/extensions/mode/prompt.ts");
  const text = requestText(await aTurn(env, path));
  const briefed = has(text, WORKER_PROMPTS_BRIEFED);
  const written = has(text, WORKER_PROMPTS);
  return briefed && !written ? "its role alone: the coordinator briefs it" : written && !briefed ? "the prompt the chat writes" : `(neither or both: briefed ${briefed}, written ${written})`;
}
/** Whether a chat's turn tells it its workers are handed the plan it implements. */
async function toldOfHandOff(env: ProofEnv, path: string): Promise<boolean> {
  const { WORKER_CARD_PARAGRAPH } = await import("../../../pi-config/extensions/mode/prompt.ts");
  return has(requestText(await aTurn(env, path)), WORKER_CARD_PARAGRAPH);
}

/** Proven in a file of its own: a whole hermetic server, its chats and workers each a process with the subagents extension. */
export const EXPERIMENTAL_TEAMS = "server/settings-proof/experimental-teams.integration.test.ts";
/** The team places (team-briefing, briefing-mode) proven in the unit tier by proveOnePlace through registerSubagents. */
export const EXPERIMENTAL_TEAMS_RECEIVER = "server/settings-proof/receiver-subagents-teams.test.ts";
/** Proven in a file of its own: a save asks agy, the runner's stand-in. */
export const EXPERIMENTAL_ANTIGRAVITY = "server/settings-proof/experimental-antigravity.integration.test.ts";

/**
 * Antigravity's world, for EXPERIMENTAL_ANTIGRAVITY only (its check runs agy, the runner's stand-in, which answers as
 * signed in with four models): the switch on in its store, as a save leaves it, Check Again pressed as the Accounts tab
 * presses it (POST /api/settings/accounts/antigravity/check), so agy's models are known here before any save.
 */
export async function agyWorld(env: ProofEnv): Promise<void> {
  const { SETTINGS } = await import("../../../shared/settings");
  const { writeKey } = await import("../store-io.test.helper");
  const on = SETTINGS["experimental.antigravity"];
  writeKey(env.files, on.store, "version", 1);
  writeKey(env.files, on.store, on.key, true);
  const r = await env.request("/api/settings/accounts/antigravity/check", { method: "POST" });
  const info = (await r.json()) as { status?: { state?: string } };
  if (!r.ok || info.status?.state !== "signed-in") throw new Error(`agy's check answered ${r.status}: ${JSON.stringify(info)}`);
}
/** A save of the switch on asks agy again, unawaited (antigravitySwitched): its answer is waited out before a look. */
async function agyAnswered(env: ProofEnv): Promise<void> {
  const { until } = await import("../../merge-queue/testing/queue-kit");
  await until(async () => !((await (await env.request("/api/settings/accounts/antigravity")).json()) as { checking: boolean }).checking, "agy's answer to the save");
}
const AGY_MODELS = ["claude-sonnet-5-5", "gemini-4-carbon", "gemini-4-hydrogen", "gemini-4-neon"];
export const ANTIGRAVITY_MODELS_PLACE: PlaceProof<boolean, string[]> = {
  seam: "GET /api/models → server/models.ts isOffered (antigravityOn, read at each call): Antigravity's models in the model menu, agy's catalog known",
  observe: async (env) => {
    await agyAnswered(env);
    const { ANTIGRAVITY_PROVIDER } = await import("../../../shared/antigravity");
    const menu = (await (await env.request("/api/models")).json()) as { provider: string; id: string }[];
    return menu.filter((m) => m.provider === ANTIGRAVITY_PROVIDER).map((m) => m.id).sort();
  },
  expect: (v) => (v ? AGY_MODELS : []),
  opened: { none: "the model menu is a list made at each request, the switch read as it is made; nothing keeps it" },
};
export const ANTIGRAVITY_ACCOUNTS_PLACE: PlaceProof<boolean, string> = {
  seam: "GET /api/settings/accounts/antigravity → server/antigravity/status.ts antigravityInfoChecked: what the Antigravity tab says of agy",
  observe: async (env) => {
    await agyAnswered(env);
    const info = (await (await env.request("/api/settings/accounts/antigravity")).json()) as { status: { state: string } | null };
    return info.status?.state ?? "(no status)";
  },
  expect: (v) => (v ? "signed-in" : "off"),
  opened: { none: "the tab's answer is made at each request from the switch as saved and agy's last answer; nothing keeps it" },
};

const KEPT_ANTIGRAVITY_MODEL = "gemini-4-neon";
/**
 * The pi provider's own list refresh (server/harness/pi/antigravity.ts antigravityProviderConfig refreshModels), which
 * pi calls when it refreshes the provider's models: on, it lists agy's catalog; off, only a model a chat here is
 * recorded on stays registered (so the chat reopens on its own model), and nothing else is offered.
 */
export const ANTIGRAVITY_REFRESH_PLACE: PlaceProof<boolean, string[]> = {
  seam: "server/harness/pi/antigravity.ts antigravityProviderConfig refreshModels (antigravityOn, read at each refresh) → pi's runtime model list after a refresh",
  observe: async () => {
    const { ModelRuntime } = await import("@earendil-works/pi-coding-agent");
    const { keepRecordedAntigravityModel, syncAntigravityProvider } = await import("../../../server/harness/pi/antigravity");
    const { ANTIGRAVITY_PROVIDER } = await import("../../../shared/antigravity");
    const runtime = await ModelRuntime.create({ refreshOnCreate: false });
    keepRecordedAntigravityModel(runtime, { provider: ANTIGRAVITY_PROVIDER, modelId: KEPT_ANTIGRAVITY_MODEL });
    syncAntigravityProvider(runtime);
    await runtime.refresh({ allowNetwork: false, providers: [ANTIGRAVITY_PROVIDER] });
    return (await runtime.getAvailable()).filter((m) => m.provider === ANTIGRAVITY_PROVIDER).map((m) => m.id).sort();
  },
  expect: (v) => (v ? AGY_MODELS : [KEPT_ANTIGRAVITY_MODEL]),
  opened: { none: "the provider's own list refresh reads the switch at each refresh; nothing keeps it" },
};

export const EXPERIMENTAL_BINDINGS = {
  "experimental.antigravity": {
    save: (v: boolean, env) => saveForm(env, { antigravity: v }),
    places: {
      models: [
        { provenIn: EXPERIMENTAL_ANTIGRAVITY, by: "server/models.ts" },
        { provenIn: EXPERIMENTAL_ANTIGRAVITY, by: "server/harness/pi/antigravity.ts" },
      ],
      accounts: { provenIn: EXPERIMENTAL_ANTIGRAVITY, by: "server/antigravity/status.ts" },
    },
  },
  "experimental.team-briefing": {
    prepare: quietTurns,
    save: (v: boolean, env) => saveForm(env, { teamBriefing: v }),
    places: {
      teams: { provenIn: EXPERIMENTAL_TEAMS_RECEIVER, by: "pi-config/extensions/subagents/index.ts" },
      "open-chats": {
        seam: "server/modes/engine.ts modeBlock → pi-config/extensions/mode/prompt.ts composePrompt (teamBriefingOn, read at each composition) → what a Delegate chat's turn's model request tells it a team member starts with",
        observe: async (env) => memberPrompts(env, await aChatIn(env, "delegate")),
        expect: (v: boolean) => (v ? "its role alone: the coordinator briefs it" : "the prompt the chat writes"),
        opened: { take: openChatIn("delegate"), observe: (h, env) => memberPrompts(env, h as string) },
      },
    },
  },
  "experimental.briefing-mode": {
    // Shown, and read, only while Team briefing is on.
    prepare: async (env) => {
      await quietTurns(env);
      const r = await saveForm(env, { teamBriefing: true });
      if (!r.ok) throw new Error(`Team briefing on: ${r.status} ${await r.text()}`);
    },
    save: (v: "all" | "one", env) => saveForm(env, { briefingMode: v }),
    places: {
      teams: { provenIn: EXPERIMENTAL_TEAMS_RECEIVER, by: "pi-config/extensions/subagents/index.ts" },
    },
  },
  "experimental.plan-to-workers": {
    prepare: quietTurns,
    save: (v: boolean, env) => saveForm(env, { alignWorkerCard: v }),
    places: {
      workers: { provenIn: EXPERIMENTAL_TEAMS, by: "pi-config/extensions/subagents/index.ts" },
      "open-chats": {
        seam: "server/modes/engine.ts modeBlock (workerCardOn, align-worker-card.json read at each turn) → whether a chat's turn's model request tells it its workers are handed the plan",
        observe: async (env) => toldOfHandOff(env, await aChatIn(env, "normal")),
        expect: (v: boolean) => v,
        opened: { take: openChatIn("normal"), observe: (h, env) => toldOfHandOff(env, h as string) },
      },
    },
  },
} satisfies Record<string, SettingBinding>;
