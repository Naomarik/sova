/**
 * Settings → Experimental, proven (shared/settings/experimental.ts). Its one control, Antigravity (Google), is saved
 * as the screen's Save Changes saves the whole form: the page's own form spec
 * (src/lib/settings-forms/experimental.ts EXPERIMENTAL_FORM) reads GET /api/settings and writes the whole form as
 * one PUT /api/settings, with only the transport replaced by the in-process app. Its places (the model menu, the
 * Accounts tab, the provider's own list refresh) are proven in server/settings-proof/experimental-antigravity.integration.test.ts.
 */
import type { PlaceProof, ProofEnv, SettingBinding } from "../engine.test.helper";

type Change = { antigravity?: boolean };
const CHANGE_IDS = { antigravity: "experimental.antigravity" } as const;
/** Save Changes as the screen sends it: the page's own form read and write over the in-process app, `change` applied. */
async function saveForm(env: ProofEnv, change: Change): Promise<Response> {
  const { EXPERIMENTAL_FORM } = await import("../../../src/lib/settings-forms/experimental");
  const t = (path: string, init?: RequestInit) => env.request(path, init);
  const fresh = await EXPERIMENTAL_FORM.read(t);
  const next = { ...fresh.values } as Record<string, unknown>;
  for (const [k, v] of Object.entries(change)) if (v !== undefined) next[CHANGE_IDS[k as keyof typeof CHANGE_IDS]] = v;
  const out = await EXPERIMENTAL_FORM.write(t, next as typeof fresh.values, fresh);
  if (out.ok) return Response.json({ experimental: { antigravity: out.read.values["experimental.antigravity"] } });
  return Response.json({ error: out.message }, { status: out.status ?? 400 });
}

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
    const { refreshedAntigravityModels } = await import("../tests/antigravity-refresh.test.helper");
    return refreshedAntigravityModels(KEPT_ANTIGRAVITY_MODEL);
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
} satisfies Record<string, SettingBinding>;
