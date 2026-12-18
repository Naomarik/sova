/**
 * Settings → Accounts, proven (shared/settings/accounts.ts). An API key is saved as the screen's Save saves it (PUT
 * /api/settings/accounts/keys/<provider> `{ key }`) and removed as Remove Key does (DELETE on the same path), for a
 * provider of the Other provider picker that takes a key and has no check (Groq: nothing is sent to it), so nothing
 * leaves the process. The place proven is the model menu (GET /api/models, server/models.ts listModels over the
 * server's one model runtime): the provider's models are offered while a key serves them. Product modules are
 * imported when a place first acts, after the test file set the scratch agent dir.
 */
import type { ActionBinding, ProofEnv, SettingBinding } from "../engine.test.helper";
import { json } from "../harness.test.helper";

const PROVIDER = "groq";
const KEYS = `/api/settings/accounts/keys/${PROVIDER}`;

/** Does the model menu offer the provider's models? */
async function offered(env: ProofEnv): Promise<boolean> {
  const res = await env.request("/api/models");
  if (!res.ok) throw new Error(`the model menu answered ${res.status}`);
  return ((await res.json()) as { provider: string }[]).some((m) => m.provider === PROVIDER);
}
type Runtime = { getAvailable(): Promise<{ provider: string }[]> };
/** The server's one model runtime, as it stood before the save: does it hold the provider's models now? */
const runtimeOffers = async (h: unknown): Promise<boolean> => (await (h as Runtime).getAvailable()).some((m) => m.provider === PROVIDER);
const theRuntime = async (): Promise<unknown> => (await import("../../chat-handle")).getModelRuntime();

const API_KEYS = {
  "accounts.api-keys": {
    // auth.json as it stands for the provider: a key saved, another, then none (the row's Remove Key).
    values: [{ [PROVIDER]: "gsk-proof-key-one" }, { [PROVIDER]: "gsk-proof-key-two" }, {}] as Record<string, string>[],
    save: (v: Record<string, string>, env) => (v[PROVIDER] ? env.request(KEYS, json("PUT", { key: v[PROVIDER] })) : env.request(KEYS, { method: "DELETE" })),
    malformed: [
      { body: { key: "two words" }, error: "An API key has no spaces or line breaks. Paste just the key.", send: (b, env) => env.request(KEYS, json("PUT", b)) },
      { body: { key: "gsk-proof" }, error: "That provider takes no API key here.", send: (b, env) => env.request("/api/settings/accounts/keys/no-such-provider", json("PUT", b)) },
    ],
    places: {
      models: {
        seam: "PUT /api/settings/accounts/keys/:provider → server/provider-keys.ts set (afterChange) → the model menu, GET /api/models (server/models.ts listModels)",
        observe: offered,
        expect: (v: Record<string, string>) => !!v[PROVIDER],
        // The server's one model runtime outlives the save: it offers the provider's models from its next read.
        opened: { take: theRuntime, observe: runtimeOffers },
      },
      "open-chats": { pending: "a chat on the provider's models sends with the key in use (server/harness/pi/open.ts)" },
      workers: { pending: "a worker on the provider's models, in its own pi process" },
      "new-chats": { pending: "the built-in profile the connected accounts give" },
      decisions: { pending: "whether Decisions' model has a key or a sign-in (server/decide-availability.ts)" },
      usage: { pending: "each provider's standing and usage in the usage view" },
      mesh: { pending: "login sync carries a save as a login and a removal as a logout" },
    },
    parts: { save: { by: "value", value: { [PROVIDER]: "gsk-proof-key-one" }, route: `PUT ${KEYS}` as const, note: "Save on a key's row saves the key pasted (PUT on the provider's path), a value tried" } },
  },
} satisfies Record<string, SettingBinding>;

const REMOVE_KEY: ActionBinding = {
  press: (env) => env.request(KEYS, { method: "DELETE" }),
  places: {
    models: {
      seam: "DELETE /api/settings/accounts/keys/:provider → server/provider-keys.ts remove; the model menu after it",
      arrange: async (env) => {
        const res = await env.request(KEYS, json("PUT", { key: "gsk-proof-key-one" }));
        if (!res.ok) throw new Error(`the key wasn't saved: ${await res.text()}`);
      },
      observe: (_h, env) => offered(env),
      before: true,
      after: false,
    },
    mesh: { pending: "login sync carries the removal as a logout to the computers that get logins" },
  },
  refusals: [{ what: "removing the key of a provider that takes none", send: (env) => env.request("/api/settings/accounts/keys/no-such-provider", { method: "DELETE" }), error: "That provider takes no API key here." }],
  confirm: { pending: "its question (\"Remove the <provider> key from this computer?\") is asked by src/components/ProviderKeys.tsx" },
};

/**
 * The tab Accounts opens on, at the page: chosen as the screen's tab buttons save it (src/components/ProviderKeys.tsx
 * `choose`: this browser's storage under the page's own key), and read as the screen reads it when it opens with no
 * link naming a tab (its storedTab, then src/lib/provider-keys.ts initialAccountTab).
 */
const TAB = {
  "accounts.tab": {
    save: async (v: string) => {
      const { ACCOUNT_TAB_STORAGE } = await import("../../../src/lib/provider-keys");
      localStorage.setItem(ACCOUNT_TAB_STORAGE, v);
      return new Response("{}");
    },
    places: {
      page: {
        seam: "src/components/ProviderKeys.tsx (Accounts opening with no tab named): src/lib/provider-keys.ts initialAccountTab over the stored tab",
        observe: async () => {
          const { ACCOUNT_TAB_STORAGE, initialAccountTab } = await import("../../../src/lib/provider-keys");
          return initialAccountTab(null, localStorage.getItem(ACCOUNT_TAB_STORAGE));
        },
        expect: (v: string) => v,
        opened: { none: "each opening of Accounts reads it; a screen already open stays on the tab the person is on" },
      },
    },
  },
} satisfies Record<string, SettingBinding>;

export const ACCOUNTS_BINDINGS = { ...API_KEYS, ...TAB, "accounts.remove-key": REMOVE_KEY };
