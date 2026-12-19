/**
 * Settings → Mesh, proven (shared/settings/mesh.ts). Saved the way the screen's footer saves it: PUT /api/mesh/settings
 * with the field changed (`hostLabel`). The place proven is the hello this host answers a peer's probe with (GET
 * /api/mesh/hello, the same ownHello the peer listener's /api/peer/hello answers, server/mesh/hello.ts ownHello over server/mesh/index.ts meshSelf): the name peers show beside this
 * host's sessions and in New Session's Host field. Product modules are imported when a place first acts, after the
 * test file set the scratch agent dir.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MeshInfoView } from "../../../shared/mesh-access";
import type { MeshResync } from "../../../shared/mesh-resync";
import type { ClaudeAccountsInfo, ClaudePoolInfo, OpenAiAccountInfo, ProviderKeysInfo } from "../../../shared/protocol";
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import { json, proofApp } from "../harness.test.helper";
import { B, docExchange, extensionExchange, fromBPeer, linkMemberName, loginExchange, meshWorld, newerPeerRefused, poolBorrows, poolReturn } from "./mesh-peer.test.helper";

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
const saveSync = (category: string) => (v: boolean, env: ProofEnv) => {
  meshReadsNew();
  return env.request("/api/mesh/settings", json("PUT", { sync: { [category]: v } }));
};
/** Every exchange is b's, new each time, answered by this host's one sync runtime, made when the mesh started. */
const ASKED_AFRESH = "a peer's exchange is its own call each time, answered by this host's one sync runtime, made at the mesh's start before any save, that every exchange here already goes through";
const both = (v: boolean) => ({ sent: v, taken: v });
/** The Claude pool's one agent, made at the mesh's start before any save, asks whether this host may hold a login at each step. */
/** Each pass of the pool agent asks whether this host may hold a login, at each borrow and each pinned take. */
const POOL_BORROWS_AFRESH = "every borrow is a new pass of this host's one pool agent, made at the mesh's start before any save, which asks whether this host may hold a login at each borrow and each pinned take";
/**
 * Account setup as the server answers it (server/account-setup.ts accountSetup), the pool's part real: only the
 * outer sources stand in (no login's files here, a Claude program that says it is signed out, no provider, no
 * Antigravity), so nothing is spawned and only a login of the pool this host can borrow can sign Claude in.
 */
async function claudeSetup(): Promise<{ signedIn: boolean | null; connected: string }> {
  const { accountSetup, accountSetupSources } = await import("../../account-setup");
  const r = await accountSetup({ ...accountSetupSources, providers: async () => [], program: () => "/proof/claude", login: () => false, asked: async () => false, antigravity: () => false });
  return { signedIn: r.claude.signedIn, connected: r.connected };
}
const SETUP_OPEN = { pending: "a page already open keeps the account setup it last read until Settings closes, its tab is shown again or its poll asks: the page's modules load once per process here" } as const;
const POOL_ASKS_AFRESH = "every give-back is b's own call, answered by this host's one pool agent, made at the mesh's start before any save, which asks whether this host may hold a login at each one";
/** Settings → Accounts' ChatGPT row, as the page asks for it: whether a sign-out here reaches the computers sharing
    sign-ins, and whether this host keeps its sign-in to itself (API keys only). */
async function chatGptRow(env: ProofEnv): Promise<{ sharesSignIns: boolean; keysOnly: boolean; toldShared: boolean; toldKeptHere: boolean }> {
  const res = await env.request("/api/settings/accounts/openai");
  if (!res.ok) throw new Error(`the ChatGPT row answered ${res.status}`);
  const row = (await res.json()) as OpenAiAccountInfo;
  // The words the row shows, as the page builds them from it (src/lib/openai-login.ts: the intro, the section's note).
  const { introText, sectionNote } = await import("../../../src/lib/openai-login");
  return {
    sharesSignIns: row.meshSharesLogins,
    keysOnly: row.apiKeysOnly,
    toldShared: introText(row).includes("shared with your mesh computers"),
    toldKeptHere: !!sectionNote(row)?.includes("this sign-in stays on this device"),
  };
}
/** An Accounts page already open keeps the row it loaded (createResource, once per mount) until it is opened again. */
const ACCOUNTS_OPEN = { pending: "an Accounts page already open in another tab, which loads its row once when it opens: closed by an Accounts client test over that page's own reads (or the lead's meshInForce consumer move) — the page's modules load once per process here" } as const;

/**
 * One GET /api/mesh per server state, shared by the page places read at that moment. The proof engine acts every
 * place of a save one after another (then every opened handle), with no write between them, so the same GET /api/mesh
 * answers them all — each still takes it into src/lib/mesh.ts's meshState and reads through the place's own client
 * reader. `meshReadsNew()` drops the read before any write (every save, refusal send and prepare below), so the next
 * read asks the server afresh: a route that keeps an old config or an open page that keeps its first read still fails.
 */
let meshPageRead: Promise<MeshInfoView> | null = null;
const meshReadsNew = (): void => {
  meshPageRead = null;
};
async function meshPageInfo(env: ProofEnv): Promise<MeshInfoView> {
  if (!meshPageRead) {
    const asked = (async () => {
      const res = await env.request("/api/mesh");
      if (!res.ok) throw new Error(`the mesh page's state answered ${res.status}`);
      return (await res.json()) as MeshInfoView;
    })();
    meshPageRead = asked;
    asked.catch(() => {
      if (meshPageRead === asked) meshPageRead = null;
    });
  }
  return meshPageRead;
}

/** The open page's mesh state, filled from GET /api/mesh as the page fills it: the client source every host-name reader shares. */
async function meshPageName(env: ProofEnv): Promise<string> {
  const state = await meshPageInfo(env);
  const { setMeshState, selfLabel } = await import("../../../src/lib/mesh");
  setMeshState(state as never);
  return selfLabel();
}

/** The open page's mesh state, filled from GET /api/mesh as the page fills it (src/lib/mesh.ts setMeshState), read back as meshState. */
async function meshPageState(env: ProofEnv): Promise<MeshInfoView | null> {
  const state = await meshPageInfo(env);
  const { setMeshState, meshState } = await import("../../../src/lib/mesh");
  setMeshState(state as never);
  return meshState();
}
/** The Mesh page's Front door card's "Yours is" (src/lib/mesh-front-door.ts yourFrontDoor) over the page's mesh state. */
async function meshPageDoor(env: ProofEnv): Promise<string | null> {
  const { yourFrontDoor } = await import("../../../src/lib/mesh-front-door");
  return yourFrontDoor(await meshPageState(env));
}
/**
 * An already-open page (mesh.host-name and mesh.front-door × page × opened): the page took its mesh state as it opened.
 * After a save, it shows what Settings → Mesh's own form effect makes it show (src/lib/mesh-draft.ts: a save reads GET
 * /api/mesh again into the same meshState), read through the place's own client reader. Solid runs that effect in the
 * browser, where src/lib/mesh-page-open.browser.test.ts proves it on the page's own reads (a reactive read held before
 * the save, read again after it). This Node proof drives the same client source over the real server, so a GET
 * /api/mesh that keeps an old value fails, as does a page that keeps its first read.
 */
const openPage = <O>(read: (env: ProofEnv) => Promise<O>) => ({
  take: async (env: ProofEnv) => ({ opened: await read(env) }),
  observe: async (_h: unknown, env: ProofEnv) => read(env),
});
/** The Claude pool's banner as Settings → Accounts draws it: keysOnlyNote over GET /api/claude/accounts's pool. */
async function accountsBanner(env: ProofEnv): Promise<string | null> {
  const res = await env.request("/api/claude/accounts");
  if (!res.ok) throw new Error(`the accounts list answered ${res.status}`);
  const pool = ((await res.json()) as { pool?: ClaudePoolInfo }).pool;
  if (!pool) throw new Error("the accounts list has no pool: the mesh's pool agent isn't running");
  const { keysOnlyNote } = await import("../../../src/lib/claude-pool");
  return keysOnlyNote(pool)?.title ?? null;
}
/** Whether the open page's mesh state, filled from GET /api/mesh as the page fills it, says this host syncs API keys only. */
async function meshPageKeysOnly(env: ProofEnv): Promise<boolean> {
  const state = await meshPageInfo(env);
  const { setMeshState, meshKeysOnly } = await import("../../../src/lib/mesh");
  setMeshState(state as never);
  return meshKeysOnly();
}
/**
 * An Accounts page already open: the banner it drew as it opened, and what its mesh state said then. After a save it
 * shows what src/lib/mesh.ts followMeshSubscriptions makes it show: the mesh state read again from GET /api/mesh (the
 * Mesh form's effect after its save, or the app's next poll), and the accounts read again only when that says the
 * setting changed; otherwise the banner it already drew. Solid runs that follow in the browser, where
 * src/lib/accounts-banner-open.browser.test.ts proves it on the page's own reads; this Node proof drives the same rule
 * over the real server, so a GET /api/mesh that doesn't carry the setting, or a page that keeps its first read, fails.
 */
const ACCOUNTS_BANNER_OPEN = {
  take: async (env: ProofEnv) => ({ keysOnly: await meshPageKeysOnly(env), banner: await accountsBanner(env) }),
  observe: async (h: unknown, env: ProofEnv) => {
    const opened = h as { keysOnly: boolean; banner: string | null };
    return (await meshPageKeysOnly(env)) === opened.keysOnly ? opened.banner : await accountsBanner(env);
  },
};
/**
 * The Keys tab's Remove question, as the page asks it of a listed key (src/lib/provider-keys.ts removeQuestion over GET
 * /api/settings/accounts/keys's meshSharesLogins): whether it asks to remove the key here and on the mesh computers.
 */
async function keysRemoveAsks(env: ProofEnv): Promise<{ sharesLogins: boolean; everywhere: boolean }> {
  const res = await env.request("/api/settings/accounts/keys");
  if (!res.ok) throw new Error(`the Keys tab answered ${res.status}`);
  const info = (await res.json()) as ProviderKeysInfo;
  const row = info.rows[0];
  if (!row) throw new Error("the Keys tab listed no key row");
  const { removeQuestion } = await import("../../../src/lib/provider-keys");
  return { sharesLogins: info.meshSharesLogins, everywhere: removeQuestion(row, info.meshSharesLogins).includes("here and on your mesh computers") };
}
/**
 * What a Create chat is told of the mesh when it asks for the settings: its sova_settings tool's get, run as the chat
 * runs it (server/create-settings-tool.ts over the server's run, which the app sets as at Sova's start).
 */
async function createChatTold(): Promise<{ sync: Record<string, boolean>; frontDoor: string | null; host: string }> {
  const { createSettingsTool } = await import("../../create-settings-tool");
  const tool = createSettingsTool({ sessionId: "proof-create-chat", mode: () => "create", cwd: () => "" });
  const got = await (tool.execute as unknown as (id: string, params: unknown) => Promise<{ content: { text: string }[] }>)("proof", { op: "get" });
  const text = got.content.map((c) => c.text).join("\n");
  const sync = /^Sync: (.*)\.$/m.exec(text)?.[1];
  const door = /^Front door: (.*)\.$/m.exec(text)?.[1];
  const host = /^Mesh: on\. This computer: (.*) \([^()]*\)\.$/m.exec(text)?.[1];
  if (sync === undefined || door === undefined || host === undefined) throw new Error(`a Create chat was told no mesh: ${text.slice(-400)}`);
  return { sync: Object.fromEntries(sync.split(", ").map((s) => [s.split(" ")[0], s.endsWith(" on")])), frontDoor: door === "none" ? null : door, host };
}
const TOLD_AT_GET = "a Create chat's every sova_settings get is a new call, answered from the mesh's settings read at that call";
/** A Create chat told whether `category` syncs. */
const toldSync = (category: string) => ({
  seam: "server/create-settings-run.ts meshWords over server/mesh/index.ts meshCardState (a Create chat's sova_settings get): whether the mesh syncs it, as the chat is told",
  observe: async () => (await createChatTold()).sync[category],
  expect: (v: boolean) => v,
  opened: { none: TOLD_AT_GET },
});

/** Whether `category`'s line in this host's sync status says off: on the Mesh page here (GET /api/mesh), and in this host's details as b asks for them. */
async function syncLineOff(env: ProofEnv, category: string): Promise<{ page: boolean; peer: boolean }> {
  const res = await env.request("/api/mesh");
  if (!res.ok) throw new Error(`the Mesh page's state answered ${res.status}`);
  const page = ((await res.json()) as { sync: { category: string; state: string }[] }).sync.find((l) => l.category === category);
  const peer = (await fromBPeer<{ sync: { categories: { category: string; state: string }[] } }>(env, "GET", "/api/peer/details")).sync.categories.find((l) => l.category === category);
  if (!page || !peer) throw new Error(`no ${category} line in this host's sync status (page ${!!page}, details ${!!peer})`);
  return { page: page.state === "off", peer: peer.state === "off" };
}
const STATUS_AFRESH = "the status lines are built anew at each ask, from the switches read then";
/** A sync switch's line in this host's sync status: off exactly while it is off. */
const syncLine = (category: string) => ({
  seam: "server/mesh/index.ts meshInfo's sync and server/mesh/details.ts ownDetails's sync.categories (GET /api/mesh, the Mesh page's sync lines; GET /api/peer/details, b asking through the peer listener's gate, as a peer's Mesh page fills this host's row), over the sync's status lines: whether its line says off",
  observe: (env: ProofEnv) => syncLineOff(env, category),
  expect: (v: boolean) => ({ page: !v, peer: !v }),
  opened: { none: STATUS_AFRESH },
});

/** A peer on a newer host-to-host number, refused in shared/wire-areas.ts peerRefusal's words, naming this host. */
const newerPeerRefusal = (host: string) => `${sentenceStart(host)} needs an update before it can take this.`;
const PEER_REFUSAL_AFRESH = "each of b's calls is refused anew, naming the host read from the mesh at that call";
/** Settings → Accounts' Claude logins, as the page loads them. */
async function claudeAccounts(env: ProofEnv): Promise<ClaudeAccountsInfo> {
  const res = await env.request("/api/claude/accounts");
  if (!res.ok) throw new Error(`the accounts list answered ${res.status}`);
  return (await res.json()) as ClaudeAccountsInfo;
}
/** This host's id: the name with none saved. */
let hostId = "";
/** A name as a sentence starts with it (shared/wire-areas.ts writes it so). */
const sentenceStart = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1);

/**
 * The host a refused send names: a page stating a newer writing number than this host's posts a message (POST
 * /api/sessions/prompt, a writing route), and this host's writing gate refuses it in its words.
 */
async function sendRefusalNames(env: ProofEnv): Promise<string> {
  const { COMPOSER_HEADER, WIRE_AREAS } = await import("../../../shared/wire-areas");
  const res = await env.request("/api/sessions/prompt", { method: "POST", headers: { [COMPOSER_HEADER]: String(WIRE_AREAS.composer + 1) }, body: "{}" });
  if (res.status !== 409) throw new Error(`a send from a newer page answered ${res.status}`);
  const { error } = (await res.json()) as { error: string };
  const host = /^(.+) needs an update before it can take sends from this page\.$/.exec(error)?.[1];
  if (!host) throw new Error(`a send from a newer page was refused otherwise: ${error}`);
  return host;
}

/** The Transport agent's dependencies as the server wires them (server/transport/agent-wire.ts liveAgentDeps), made
    once before any save as the server makes them at its start; only its outer ports are stand-ins. */
let transportDeps: unknown = null;
async function wireTransport(): Promise<void> {
  const { liveAgentDeps } = await import("../../transport/agent-wire");
  const home = mkdtempSync(join(tmpdir(), "sova-proof-transport-"));
  const past = async (): Promise<never> => {
    throw new Error("the proof's transport went past its first Needs you");
  };
  transportDeps = {
    ...liveAgentDeps(proofApp() as never),
    home: () => home,
    which: async (ps: string[]) => new Set(ps),
    git: async () => ({ code: 1, stdout: "" }),
    doctor: async () => null,
    // No model offered here, so the transport waits on this device as Needs you, in words naming it.
    offeredModels: async () => [],
    claudeUsable: () => false,
    confine: async () => null,
    startChat: past,
    link: past,
    tell: past,
    busy: () => false,
    sleep: async () => undefined,
  };
}
let transports = 0;
/** The device a transport arriving here names when it waits for you (server/transport/agent.ts prepareDestination). */
async function transportNames(): Promise<string> {
  const { prepareDestination } = await import("../../transport/agent");
  const deps = transportDeps as Parameters<typeof prepareDestination>[1];
  const r = await prepareDestination(
    { tid: `tr_proof_${++transports}`, sourcePeer: B.id, sourceLabel: B.label, sourceChatId: "chat-b", title: "Proof", project: { remotes: ["https://example.invalid/acme/proof.git"], path: join(deps.home(), `proof-${transports}`) }, worktrees: [] },
    deps,
  );
  const device = "needsYou" in r ? /^(.+) offers no model for the Transport agent/.exec(r.needsYou)?.[1] : undefined;
  if (!device) throw new Error(`the transport answered otherwise: ${JSON.stringify(r)}`);
  return device;
}

/** Two front doors: the first is b's own browser address (its serve URL, listed as the Mesh page lists it), the second
    no host's. Neither is a name this host answers to by itself (not loopback, ts.net, its hostname or an address). */
const DOOR_ONE = "https://door-one.example";
const DOOR_TWO = "https://door-two.example";
const DOORS = [DOOR_ONE, DOOR_TWO] as const;
/**
 * Whether a page served through each front door reaches this Sova: a request as a browser sends it there (the door's
 * host and origin, same-origin, the install's cookie) on a socket (env.incoming, as @hono/node-server passes it), so the
 * app's access gate (server/auth.ts authGate) judges it; answered, or refused for its host (403).
 */
async function doorsAnswered(): Promise<Record<string, boolean>> {
  const { AUTH_COOKIE, sovaToken } = await import("../../auth");
  const out: Record<string, boolean> = {};
  for (const door of DOORS) {
    const host = new URL(door).host;
    const headers = { host, origin: door, "sec-fetch-site": "same-origin", cookie: `${AUTH_COOKIE}=${sovaToken()}` };
    const incoming = { headers, socket: { remoteAddress: "127.0.0.1" }, url: "/api/mesh/hello", method: "GET" };
    const res = await proofApp().fetch(new Request(`${door}/api/mesh/hello`, { headers }), { incoming });
    if (res.status !== 200 && res.status !== 403) throw new Error(`a request through ${door} answered ${res.status}`);
    out[host] = res.status === 200;
  }
  return out;
}
/** The host the generated front-door configuration warns would proxy to the door itself, or null. */
async function loopWarned(env: ProofEnv): Promise<string | null> {
  const res = await env.request("/api/mesh/front-door");
  if (!res.ok) throw new Error(`the front door answered ${res.status}`);
  const { caddyfile } = (await res.json()) as { caddyfile: string };
  return /# WARNING: (.+)'s upstream is this front door's own address/.exec(caddyfile)?.[1] ?? null;
}

export const MESH_BINDINGS = {
  "mesh.host-name": {
    values: ["proof-host-a", "proof-host-b"],
    prepare: async (env) => {
      // The mesh on (b listed): a refusal names this host by its name only then.
      await meshWorld(env);
      hostId = (await import("../../mesh/index")).meshSelf().id;
      await wireTransport();
      meshReadsNew();
    },
    save: (v: string | null, env) => {
      meshReadsNew();
      return env.request("/api/mesh/settings", json("PUT", { hostLabel: v }));
    },
    // Its rule's own words (shared/mesh-limits.ts HOST_LABEL_RULE), which the form shows too.
    malformed: [
      { body: { hostLabel: "  " }, error: "This host needs a name.", send: (b, env) => {
        meshReadsNew();
        return env.request("/api/mesh/settings", json("PUT", b));
      } },
      { body: { hostLabel: "x".repeat(81) }, error: "80", send: (b, env) => {
        meshReadsNew();
        return env.request("/api/mesh/settings", json("PUT", b));
      } },
    ],
    places: {
      mesh: [
        {
          seam: "server/mesh/hello.ts ownHello (GET /api/mesh/hello, as the peer listener answers a probe): the name this host is told by",
          observe: helloName,
          expect: (v: string | null) => v ?? hostId,
          opened: { none: "a peer probes this host afresh for each hello; nothing it holds from before the save answers it" },
        },
        {
          seam: "server/sync/index.ts mountSync's peerAreaGate (GET /api/peer/sync/manifest from b stating a newer host-to-host number, through the peer listener's gate): the host the refusal names",
          observe: (env) => newerPeerRefused(env, "GET", "/api/peer/sync/manifest"),
          expect: (v: string | null) => newerPeerRefusal(v ?? hostId),
          opened: { none: PEER_REFUSAL_AFRESH },
        },
        {
          pending: "a kept settings copy names this host only when b hands back a settings document this host made and it replaces a newer one here (server/sync/index.ts deviceName's own branch, into server/sync/docs.ts keep): closed by a sync docs exchange test where b hands back a settings copy this host made — no exchange in this world does",
          by: "server/sync/docs.ts",
        },
        {
          seam: "server/mesh/links-routes.ts peerAreaRefused (POST /api/peer/links, /links/:id/message and /links/:id/offers, b handing this host a link's copy, a message and an offer while stating a newer host-to-host number, through the peer listener's gate): the host each refusal names",
          observe: async (env) => [
            await newerPeerRefused(env, "POST", "/api/peer/links", {}),
            await newerPeerRefused(env, "POST", "/api/peer/links/proof-link/message", {}),
            await newerPeerRefused(env, "POST", "/api/peer/links/proof-link/offers", {}),
          ],
          expect: (v: string | null) => Array(3).fill(newerPeerRefusal(v ?? hostId)),
          opened: { none: PEER_REFUSAL_AFRESH },
        },
        {
          seam: "server/mesh/details.ts mountDetails's ownDetails (GET /api/peer/details, b asking this host's details through the peer listener's gate, as a peer's Mesh page fills its row): the name this host's details give",
          observe: async (env) => (await fromBPeer<{ label: string }>(env, "GET", "/api/peer/details")).label,
          expect: (v: string | null) => v ?? hostId,
          opened: { none: "each details answer is built anew at b's ask, from the mesh read then" },
        },
        {
          seam: "server/mesh/front-door.ts frontDoorOrder (GET /api/mesh/front-door, the Mesh page's Front door card's failover order): the name this host is listed by",
          observe: async (env) => {
            const res = await env.request("/api/mesh/front-door");
            if (!res.ok) throw new Error(`the front door answered ${res.status}`);
            return ((await res.json()) as { order: { id: string; label: string }[] }).order.find((h) => h.id === hostId)?.label ?? null;
          },
          expect: (v: string | null) => v ?? hostId,
          opened: { none: "the configuration is generated afresh from peers.json at each ask; nothing is kept from before the save" },
        },
        {
          seam: "server/mesh/links.ts MeshLinks' hostLabel (GET /api/mesh/links, the Links list, after b handed this host its copy of a link through the peer listener's gate): the name this host's member is listed under",
          observe: linkMemberName,
          expect: (v: string | null) => v ?? hostId,
          opened: { none: "each link listed names its members' hosts anew at each listing, from the mesh read then" },
        },
        {
          seam: "server/mesh/resync.ts ResyncService's selfOf (GET /api/mesh/resync, the Mesh page's Update hosts sheet) and its start's selfName (POST /api/mesh/resync/b with a build this host doesn't run, as the sheet's Update sends it): the name the sheet gives this host, whose build the others are compared with, and the host the start's refusal says runs another build",
          observe: async (env) => {
            const res = await env.request("/api/mesh/resync");
            if (!res.ok) throw new Error(`the resync sheet answered ${res.status}`);
            const sheet = ((await res.json()) as { self: { label: string } }).self.label;
            const start = await env.request(`/api/mesh/resync/${B.id}`, json("POST", { commit: "0".repeat(40) }));
            if (start.status !== 409) throw new Error(`the resync start answered ${start.status}`);
            const { error } = (await start.json()) as { error: string };
            return { sheet, start: error };
          },
          // Nothing runs: this world runs no build, so the start is refused before any recipe or host is asked.
          expect: (v: string | null) => ({ sheet: v ?? hostId, start: `${v ?? hostId} runs no commit, not ${"0".repeat(12)}: reopen the menu to see its build` }),
          opened: { none: "the sheet is built anew at each ask, and each start names this host anew, from the mesh read then" },
        },
      ],
      accounts: [
        {
          seam: "server/claude-accounts.ts ClaudeAccountsService.info's deviceLabel (GET /api/claude/accounts, as Settings → Accounts loads its Claude logins): the name it gives this device",
          observe: async (env) => (await claudeAccounts(env)).device.label,
          expect: (v: string | null) => v ?? hostId,
          opened: ACCOUNTS_OPEN,
        },
        {
          seam: "server/claude-pool/index.ts mountClaudePool's selfLabel (the pool agent's view in GET /api/claude/accounts, Settings → Accounts' pool and its devices): the name the pool gives this device",
          observe: async (env) => (await claudeAccounts(env)).pool?.devices.find((d) => d.self)?.label ?? null,
          expect: (v: string | null) => v ?? hostId,
          opened: ACCOUNTS_OPEN,
        },
      ],
      "open-chats": [
        {
          seam: "server/wire-gate.ts writingGate's refusingHost (POST /api/sessions/prompt from a page stating a newer writing number): the host the refusal names",
          observe: sendRefusalNames,
          expect: (v: string | null) => sentenceStart(v ?? hostId),
          opened: { none: "each refused send names the host anew, read from the mesh at that send" },
        },
        {
          seam: "server/create-settings-run.ts meshWords over server/mesh/index.ts meshCardState (a Create chat's sova_settings get): the name this computer goes by, as the chat is told",
          observe: async () => (await createChatTold()).host,
          expect: (v: string | null) => v ?? hostId,
          opened: { none: TOLD_AT_GET },
        },
      ],
      server: [
        {
          seam: "server/transport/agent-wire.ts liveAgentDeps's device (server/transport/agent.ts prepareDestination, a transport arriving here that waits for you): the device the Needs you names",
          observe: transportNames,
          expect: (v: string | null) => v ?? hostId,
          opened: { none: "the Transport agent's dependencies, made once before any save as at Sova's start, name the device anew at each sentence" },
        },
        { pending: "the name a transport sent from here gives its destination (server/transport/source.ts's offer and package, sourceLabel and nodeLabel): closed by a transport receiver test (server/settings-proof/transport.test.ts) with a transport started from a chat here — this world starts none", by: "server/transport/routes.ts" },
      ],
      page: [
        {
          seam: "src/lib/mesh.ts selfLabel/selfName over the mesh state (meshState, filled from GET /api/mesh): the name the page calls this host",
          observe: meshPageName,
          expect: (v: string | null) => v ?? hostId,
          opened: openPage(meshPageName),
        },
        {
          seam: "src/components/MeshView.tsx the host name (selfName over the page's mesh state, src/lib/mesh.ts selfLabel): the Served by line and this host's row",
          observe: meshPageName,
          expect: (v: string | null) => v ?? hostId,
          opened: openPage(meshPageName),
        },
        {
          seam: "src/components/MeshHostMenu.tsx selfName (selfLabel over meshState, GET /api/mesh's state): the host menu's name for this host",
          observe: meshPageName,
          expect: (v: string | null) => v ?? hostId,
          opened: openPage(meshPageName),
        },
        {
          seam: "src/App.tsx loadMesh's servedBy (selfName over the GET /api/mesh answer it sets as meshState): the host a page reached through the front door says served it",
          observe: meshPageName,
          expect: (v: string | null) => v ?? hostId,
          opened: openPage(meshPageName),
        },
        {
          seam: "src/lib/links.ts linkHostLabel over the mesh state (selfNameOf of GET /api/mesh's self.label): the name a linked agent on this host is shown under",
          observe: async (env) => {
            const res = await env.request("/api/mesh");
            if (!res.ok) throw new Error(`the mesh answered ${res.status}`);
            const info = (await res.json()) as { self: { id: string; label: string; hostname: string } };
            const { linkHostLabel } = await import("../../../src/lib/links");
            return linkHostLabel({ self: false, nodeId: "n-proof", hostLabel: "session host" }, { self: { ...info.self, nodeId: "n-proof" }, peers: [] });
          },
          expect: (v: string | null) => v ?? hostId,
          // The links list reads the page's mesh state (selfNameOf of meshState's self.label): the open page's name.
          opened: openPage(meshPageName),
        },
        {
          seam: "src/lib/mesh-resync.ts sheetText (over GET /api/mesh/resync, as the Update hosts sheet loads it): the host its job runs from",
          observe: async (env) => {
            const res = await env.request("/api/mesh/resync");
            if (!res.ok) throw new Error(`the resync sheet answered ${res.status}`);
            const info = (await res.json()) as MeshResync;
            const b = info.hosts.find((h) => h.id === B.id);
            if (!b) throw new Error("the resync sheet lists no b");
            const { sheetText } = await import("../../../src/lib/mesh-resync");
            return sheetText(b, info.self).job.split(":")[0];
          },
          expect: (v: string | null) => `The job runs from ${v ?? hostId}`,
          opened: { none: "the Update hosts sheet freezes the words it opened with (src/components/MeshResyncSheet.tsx), while the page's mesh state takes the saved name at once (src/lib/mesh-page-open.browser.test.ts); a sheet opened after the save reads the new name" },
        },
      ],
    },
  },
  "mesh.sync-settings": {
    prepare: async (env) => {
      await meshWorld(env);
      meshReadsNew();
    },
    save: saveSync("settings"),
    places: {
      "open-chats": toldSync("settings"),
      mesh: [
        {
          seam: "server/sync/index.ts mountSync (its categoryEnabled, over server/sync/docs.ts DocSync at GET /api/peer/sync/manifest, /doc and POST /push, reached through the peer listener's gate): a peer's exchange of settings documents with this host",
          observe: async (env) => (await docExchange(env)).settings,
          expect: both,
          opened: { none: ASKED_AFRESH },
        },
        syncLine("settings"),
      ],
    },
  },
  "mesh.sync-themes": {
    prepare: async (env) => {
      await meshWorld(env);
      meshReadsNew();
    },
    save: saveSync("themes"),
    places: {
      "open-chats": toldSync("themes"),
      mesh: [
        {
          seam: "server/sync/index.ts mountSync (its categoryEnabled, over server/sync/docs.ts DocSync at GET /api/peer/sync/manifest, /doc and POST /push, reached through the peer listener's gate): a peer's exchange of themes with this host",
          observe: async (env) => (await docExchange(env)).themes,
          expect: both,
          opened: { none: ASKED_AFRESH },
        },
        syncLine("themes"),
      ],
    },
  },
  "mesh.sync-extensions": {
    prepare: async (env) => {
      await meshWorld(env);
      meshReadsNew();
    },
    save: saveSync("extensions"),
    places: {
      "open-chats": toldSync("extensions"),
      mesh: [
        {
          seam: "server/sync/index.ts mountSync (its ExtensionSync's enabled, at GET and POST /api/peer/sync/extensions through the peer listener's gate, and Settings → Extensions' list of other computers' extensions): the installed extensions' listing with a peer",
          observe: extensionExchange,
          expect: both,
          opened: { none: ASKED_AFRESH },
        },
        syncLine("extensions"),
      ],
    },
  },
  "mesh.sync-logins": {
    prepare: async (env) => {
      await meshWorld(env);
      meshReadsNew();
    },
    save: saveSync("logins"),
    places: {
      "open-chats": toldSync("logins"),
      mesh: [
        {
          seam: "server/sync/index.ts mountSync (its CredentialSync's enabled, over server/sync/logins.ts at GET /api/peer/credentials/manifest, /entry and POST /push, reached through the peer listener's gate): a peer's exchange of API keys and sign-ins with this host",
          observe: async (env) => {
            const r = await loginExchange(env);
            return { keys: r.keys, subscriptions: r.subscriptions };
          },
          expect: (v: boolean) => ({ keys: both(v), subscriptions: both(v) }),
          opened: { none: ASKED_AFRESH },
        },
        {
          seam: "server/mesh/details.ts mountDetails's ownDetails (GET /api/peer/details, b asking this host's details through the peer listener's gate, as a peer's Mesh page fills its row): whether they list the logins this host syncs, and whether their logins status line says off",
          observe: async (env) => {
            const { sync } = await fromBPeer<{ sync: { categories: { category: string; state: string }[] } }>(env, "GET", "/api/peer/details");
            const line = sync.categories.find((l) => l.category === "logins");
            if (!line) throw new Error("no logins line in this host's details");
            return { listed: "logins" in sync, off: line.state === "off" };
          },
          expect: (v: boolean) => ({ listed: v, off: !v }),
          opened: { none: "each details answer is built anew at b's ask, from the mesh read then" },
        },
        {
          seam: "server/mesh/index.ts meshInfo's sync (GET /api/mesh, the Mesh page's sync lines), over the sync's status lines: whether the logins line says off",
          observe: async (env) => (await syncLineOff(env, "logins")).page,
          expect: (v: boolean) => !v,
          opened: { none: STATUS_AFRESH },
        },
      ],
      accounts: [
        {
          seam: "server/openai-login.ts OpenAiLoginService.info over defaultMeshSharesLogins (GET /api/settings/accounts/openai, Settings → Accounts' ChatGPT row, its words as src/lib/openai-login.ts builds them): whether signing out here reaches the computers that share sign-ins",
          observe: chatGptRow,
          expect: (v: boolean) => ({ sharesSignIns: v, keysOnly: false, toldShared: v, toldKeptHere: false }),
          opened: ACCOUNTS_OPEN,
        },
        {
          seam: "server/provider-keys.ts ProviderKeys' listing over defaultMeshSharesLogins (GET /api/settings/accounts/keys, the Keys tab's Remove question as src/lib/provider-keys.ts removeQuestion asks it): whether removing a key here removes it on the computers that get logins",
          observe: keysRemoveAsks,
          expect: (v: boolean) => ({ sharesLogins: v, everywhere: v }),
          opened: ACCOUNTS_OPEN,
        },
      ],
    },
  },
  "mesh.subscriptions": {
    values: ["all", "api-keys"],
    prepare: async (env) => {
      await meshWorld(env);
      // Two logins kept free at this host as the keeper before any save, so a borrow has something to take even
      // when the first value tried is API keys only (which refuses every give-back after it).
      await poolReturn(env);
      await poolReturn(env);
      meshReadsNew();
    },
    save: (v: string, env) => {
      meshReadsNew();
      return env.request("/api/mesh/settings", json("PUT", { loginKinds: v }));
    },
    places: {
      mesh: [
        {
          seam: "server/sync/index.ts mountSync (its loginKinds, over server/sync/logins.ts CredentialSync at GET /api/peer/credentials/manifest, /entry and POST /push, reached through the peer listener's gate): subscription sign-ins exchanged with a peer, API keys either way",
          observe: loginExchange,
          expect: (v: string) => ({ keys: both(true), subscriptions: both(v !== "api-keys") }),
          opened: { none: ASKED_AFRESH },
        },
        {
          seam: "server/claude-pool/index.ts mountClaudePool's canHold (its PoolAgent's receiveReturn at POST /api/peer/claude-pool/return, reached through the peer listener's gate): a Claude login given back to this host as the pool's keeper, kept or refused as a device that holds no subscription login",
          observe: poolReturn,
          expect: (v: string) => (v === "api-keys" ? "refused" : "taken"),
          opened: { none: POOL_ASKS_AFRESH },
        },
        {
          seam: "server/claude-pool/agent.ts PoolAgent's borrow and takePinned (asking mountClaudePool's canHold; one pass of the pool agent, tick, serving a want a Claude process here wrote, and a pin Settings → Accounts set): a pooled Claude login borrowed by this host as the keeper, or taken as pinned to it",
          observe: poolBorrows,
          expect: (v: string) => ({ wantServed: v !== "api-keys", pinTaken: v !== "api-keys" }),
          opened: { none: POOL_BORROWS_AFRESH },
        },
      ],
      accounts: [
        {
          seam: "server/openai-login.ts OpenAiLoginService.info over defaultApiKeysOnly (GET /api/settings/accounts/openai, Settings → Accounts' ChatGPT row, its words as src/lib/openai-login.ts builds them): a keys-only host's sign-in kept to itself",
          observe: chatGptRow,
          expect: (v: string) => ({ sharesSignIns: v !== "api-keys", keysOnly: v === "api-keys", toldShared: v !== "api-keys", toldKeptHere: v === "api-keys" }),
          opened: ACCOUNTS_OPEN,
        },
        {
          seam: "server/account-setup.ts accountSetup over accountSetupSources' borrowable (the pool agent's view, as GET /api/settings/accounts/setup answers; only the outer sources stand in: no login's files here, a Claude program that says it is signed out, no provider and no Antigravity): whether Claude counts as signed in through a login of the pool this host can borrow",
          observe: claudeSetup,
          expect: (v: string) => ({ signedIn: v !== "api-keys", connected: v === "api-keys" ? "no" : "yes" }),
          opened: SETUP_OPEN,
        },
      ],
      page: {
        seam: "src/components/AccountsSettings.tsx the Claude pool's banner (src/lib/claude-pool.ts keysOnlyNote over GET /api/claude/accounts's pool, as Settings → Accounts loads it): that this device syncs API keys only, so it never borrows or keeps a Claude login",
        observe: accountsBanner,
        expect: (v: string) => (v === "api-keys" ? "This device syncs API keys only, so it never borrows or keeps a Claude login." : null),
        opened: ACCOUNTS_BANNER_OPEN,
      },
    },
  },
  "mesh.front-door": {
    values: DOORS,
    prepare: async (env) => {
      await meshWorld(env);
      const res = await env.request("/api/mesh/peers", json("PUT", { peers: [{ ...B, serveUrl: DOOR_ONE }] }));
      if (!res.ok) throw new Error(`b's address answered ${res.status}: ${await res.text()}`);
      // As server/index.ts wires the gate at its start.
      (await import("../../auth")).setAuthHosts((await import("../../auth-hosts-wiring")).meshAuthNames);
      meshReadsNew();
    },
    save: (v: string | null, env) => {
      meshReadsNew();
      return env.request("/api/mesh/settings", json("PUT", { frontDoor: v }));
    },
    places: {
      mesh: {
        seam: "server/mesh/front-door.ts frontDoorConfig (GET /api/mesh/front-door, the Caddyfile the Mesh page hands out): the warning that a host's upstream is the front door's own address",
        observe: loopWarned,
        expect: (v: string | null) => (v === DOOR_ONE ? B.id : null),
        opened: { none: "the configuration is generated afresh from peers.json at each ask; nothing is kept from before the save" },
      },
      "open-chats": {
        seam: "server/create-settings-run.ts meshWords over server/mesh/index.ts meshCardState (a Create chat's sova_settings get): the front door the chat is told",
        observe: async () => (await createChatTold()).frontDoor,
        expect: (v: string | null) => v,
        opened: { none: TOLD_AT_GET },
      },
      page: [
        {
          seam: "src/components/MeshView.tsx FrontDoorSection's \"Yours is\" (src/lib/mesh-front-door.ts yourFrontDoor over GET /api/mesh, the state the Mesh page polls): the address the card names as yours",
          observe: meshPageDoor,
          expect: (v: string | null) => v,
          opened: openPage(meshPageDoor),
        },
        { pending: "a host's details' Front door row (src/lib/mesh-details.ts keeps the details in a Solid signal of its own module, which no proof loads): closed by a client test over fetchMeshDetails/frontDoorLine in a browser-conditions pass, or when details move onto the client mesh source", by: "src/lib/mesh-details.ts" },
      ],
      server: {
        seam: "server/auth.ts authGate (hostAllowed over the names server/auth-hosts-wiring.ts meshAuthNames hands it): a page served through the front door, answered or refused for its host",
        observe: doorsAnswered,
        expect: (v: string | null) => Object.fromEntries(DOORS.map((d) => [new URL(d).host, v === d])),
        opened: { none: "the gate asks the wiring for the mesh's names at each request, and the wiring reads the mesh's config afresh" },
      },
    },
  },
} satisfies Record<string, SettingBinding>;
