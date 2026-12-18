/**
 * Settings → Mesh, proven (shared/settings/mesh.ts). Saved the way the screen's footer saves it: PUT /api/mesh/settings
 * with the field changed (`hostLabel`). The place proven is the hello this host answers a peer's probe with (GET
 * /api/mesh/hello, the same ownHello the peer listener's /api/peer/hello answers, server/mesh/hello.ts ownHello over server/mesh/index.ts meshSelf): the name peers show beside this
 * host's sessions and in New Session's Host field. Product modules are imported when a place first acts, after the
 * test file set the scratch agent dir.
 */
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import { json } from "../harness.test.helper";
import { docExchange, extensionExchange, loginExchange, meshWorld } from "./mesh-peer.test.helper";

/** The name a peer's probe is told. */
async function helloName(env: ProofEnv): Promise<string> {
  const res = await env.request("/api/mesh/hello");
  if (!res.ok) throw new Error(`the hello answered ${res.status}`);
  return ((await res.json()) as { label: string }).label;
}
/**
 * A sync switch saved as the screen's footer saves it (src/lib/mesh-draft.ts meshChanges): the category that moved,
 * merged by the server into its own.
 */
const saveSync = (category: string) => (v: boolean, env: ProofEnv) => env.request("/api/mesh/settings", json("PUT", { sync: { [category]: v } }));
/** Every exchange is b's, new each time, answered by this host's one sync runtime, made when the mesh started. */
const ASKED_AFRESH = "a peer's exchange is its own call each time, answered by this host's one sync runtime, made at the mesh's start before any save, that every exchange here already goes through";
const both = (v: boolean) => ({ sent: v, taken: v });
/** Settings → Accounts' ChatGPT row, as the page asks for it: whether a sign-out here reaches the computers sharing
    sign-ins, and whether this host keeps its sign-in to itself (API keys only). */
async function chatGptRow(env: ProofEnv): Promise<{ sharesSignIns: boolean; keysOnly: boolean }> {
  const res = await env.request("/api/settings/accounts/openai");
  if (!res.ok) throw new Error(`the ChatGPT row answered ${res.status}`);
  const row = (await res.json()) as { meshSharesLogins: boolean; apiKeysOnly: boolean };
  return { sharesSignIns: row.meshSharesLogins, keysOnly: row.apiKeysOnly };
}

/** This host's id: the name with none saved. */
let hostId = "";

export const MESH_BINDINGS = {
  "mesh.host-name": {
    values: ["proof-host-a", "proof-host-b"],
    prepare: async () => void (hostId = (await import("../../mesh/index")).meshSelf().id),
    save: (v: string | null, env) => env.request("/api/mesh/settings", json("PUT", { hostLabel: v })),
    // Its rule's own words (shared/mesh-limits.ts HOST_LABEL_RULE), which the form shows too.
    malformed: [
      { body: { hostLabel: "  " }, error: "This host needs a name.", send: (b, env) => env.request("/api/mesh/settings", json("PUT", b)) },
      { body: { hostLabel: "x".repeat(81) }, error: "80", send: (b, env) => env.request("/api/mesh/settings", json("PUT", b)) },
    ],
    places: {
      mesh: {
        seam: "server/mesh/hello.ts ownHello (GET /api/mesh/hello, as the peer listener answers a probe): the name this host is told by",
        observe: helloName,
        expect: (v: string | null) => v ?? hostId,
        opened: { none: "a peer probes this host afresh for each hello; nothing it holds from before the save answers it" },
      },
      "open-chats": { pending: "the host a refusal to write here names (server/wire-gate.ts)" },
      server: { pending: "the Transport agent names this device by it (server/transport/agent-wire.ts)" },
    },
  },
  "mesh.sync-settings": {
    prepare: async (env) => void (await meshWorld(env)),
    save: saveSync("settings"),
    places: {
      mesh: {
        seam: "server/sync/index.ts mountSync (its categoryEnabled, over server/sync/docs.ts DocSync at GET /api/peer/sync/manifest, /doc and POST /push, reached through the peer listener's gate): a peer's exchange of settings documents with this host",
        observe: async (env) => (await docExchange(env)).settings,
        expect: both,
        opened: { none: ASKED_AFRESH },
      },
    },
  },
  "mesh.sync-themes": {
    prepare: async (env) => void (await meshWorld(env)),
    save: saveSync("themes"),
    places: {
      mesh: {
        seam: "server/sync/index.ts mountSync (its categoryEnabled, over server/sync/docs.ts DocSync at GET /api/peer/sync/manifest, /doc and POST /push, reached through the peer listener's gate): a peer's exchange of themes with this host",
        observe: async (env) => (await docExchange(env)).themes,
        expect: both,
        opened: { none: ASKED_AFRESH },
      },
    },
  },
  "mesh.sync-extensions": {
    prepare: async (env) => void (await meshWorld(env)),
    save: saveSync("extensions"),
    places: {
      mesh: {
        seam: "server/sync/index.ts mountSync (its ExtensionSync's enabled, at GET and POST /api/peer/sync/extensions through the peer listener's gate, and Settings → Extensions' list of other computers' extensions): the installed extensions' listing with a peer",
        observe: extensionExchange,
        expect: both,
        opened: { none: ASKED_AFRESH },
      },
    },
  },
  "mesh.sync-logins": {
    prepare: async (env) => void (await meshWorld(env)),
    save: saveSync("logins"),
    places: {
      mesh: {
        seam: "server/sync/index.ts mountSync (its CredentialSync's enabled, over server/sync/logins.ts at GET /api/peer/credentials/manifest, /entry and POST /push, reached through the peer listener's gate): a peer's exchange of API keys and sign-ins with this host",
        observe: async (env) => {
          const r = await loginExchange(env);
          return { keys: r.keys, subscriptions: r.subscriptions };
        },
        expect: (v: boolean) => ({ keys: both(v), subscriptions: both(v) }),
        opened: { none: ASKED_AFRESH },
      },
      accounts: {
        seam: "server/openai-login.ts OpenAiLoginService.info over defaultMeshSharesLogins (GET /api/settings/accounts/openai, Settings → Accounts' ChatGPT row): whether signing out here reaches the computers that share sign-ins",
        observe: chatGptRow,
        expect: (v: boolean) => ({ sharesSignIns: v, keysOnly: false }),
        opened: { none: "Settings → Accounts asks for the row afresh at each look; the service answering it reads the mesh's settings at each ask" },
      },
    },
  },
  "mesh.subscriptions": {
    values: ["all", "api-keys"],
    prepare: async (env) => void (await meshWorld(env)),
    save: (v: string, env) => env.request("/api/mesh/settings", json("PUT", { loginKinds: v })),
    places: {
      mesh: [
        {
          seam: "server/sync/index.ts mountSync (its loginKinds, over server/sync/logins.ts CredentialSync at GET /api/peer/credentials/manifest, /entry and POST /push, reached through the peer listener's gate): subscription sign-ins exchanged with a peer, API keys either way",
          observe: loginExchange,
          expect: (v: string) => ({ keys: both(true), subscriptions: both(v !== "api-keys") }),
          opened: { none: ASKED_AFRESH },
        },
        { pending: "a keys-only host never borrows or keeps a pooled Claude login (server/claude-pool/index.ts): next", by: "server/claude-pool/index.ts" },
      ],
      accounts: {
        seam: "server/openai-login.ts OpenAiLoginService.info over defaultApiKeysOnly (GET /api/settings/accounts/openai, Settings → Accounts' ChatGPT row): a keys-only host's sign-in kept to itself",
        observe: chatGptRow,
        expect: (v: string) => ({ sharesSignIns: v !== "api-keys", keysOnly: v === "api-keys" }),
        opened: { none: "Settings → Accounts asks for the row afresh at each look; the service answering it reads the mesh's settings at each ask" },
      },
    },
  },
} satisfies Record<string, SettingBinding>;
