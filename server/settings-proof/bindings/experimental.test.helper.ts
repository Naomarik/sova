/**
 * Settings → Experimental, proven (shared/settings/experimental.ts). Each setting is saved as the screen's Save Changes
 * saves the whole form (src/lib/experimental-draft.ts: the form read from GET /api/settings, the field changed, sent as
 * experimentalBody makes it, PUT /api/settings). The places proven here, in this process:
 * - open-chats × pi-config/extensions/mode/prompt.ts: what a Delegate chat's turn tells it about team members' prompts
 *   (Team briefing), read at each composition, so a chat open across the save is told the new one at its next turn;
 * - open-chats × server/modes/engine.ts: whether a chat's turn tells it its workers are handed the plan (Hand a chat's
 *   plan to its workers), read at each turn.
 * The places that run agy (Antigravity's models and its Accounts tab) or the subagents extension in a chat's own process
 * (the next worker a chat starts: EXPERIMENTAL_TEAMS) are proven in files of their own; a team made after the save waits
 * (pending: TEAMS_NEXT).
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

type Form = import("../../../src/lib/experimental-draft").ExperimentalForm;
/** Save Changes as the screen sends it: the whole form as the server answers it, `change` applied. */
async function saveForm(env: ProofEnv, change: Partial<Form>): Promise<Response> {
  const { experimentalFormOf, experimentalBody } = await import("../../../src/lib/experimental-draft");
  const now = experimentalFormOf(await (await env.request("/api/settings")).json());
  return env.request("/api/settings", json("PUT", experimentalBody({ ...now, ...change })));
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

/** To be proven in a file of its own, server/settings-proof/experimental-teams.integration.test.ts (not written yet). */
const TEAMS_NEXT = "the subagents extension in a chat's own process makes the team or starts the worker (pi-config/extensions/subagents/index.ts): a real chat and its workers, proven next in server/settings-proof/experimental-teams.integration.test.ts (integration tier)";
/** Proven in a file of its own: a whole hermetic server, its chats and workers each a process with the subagents extension. */
export const EXPERIMENTAL_TEAMS = "server/settings-proof/experimental-teams.integration.test.ts";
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

export const EXPERIMENTAL_BINDINGS = {
  "experimental.antigravity": {
    save: (v: boolean, env) => saveForm(env, { antigravity: v }),
    places: {
      models: { provenIn: EXPERIMENTAL_ANTIGRAVITY, by: "server/models.ts" },
      accounts: { provenIn: EXPERIMENTAL_ANTIGRAVITY, by: "server/antigravity/status.ts" },
    },
  },
  "experimental.team-briefing": {
    prepare: quietTurns,
    save: (v: boolean, env) => saveForm(env, { teamBriefing: v }),
    places: {
      teams: { pending: TEAMS_NEXT },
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
      teams: { pending: TEAMS_NEXT },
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
