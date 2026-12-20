/**
 * Settings → Accounts, proven (shared/settings/accounts.ts). An API key is saved as the screen's Save saves it (PUT
 * /api/settings/accounts/keys/<provider> `{ key }`) and removed as Remove Key does (DELETE on the same path), for a
 * provider of the Other provider picker that takes a key and has no check (Groq: nothing is sent to it), so nothing
 * leaves the process. The place proven is the model menu (GET /api/models, server/models.ts listModels over the
 * server's one model runtime): the provider's models are offered while a key serves them. Product modules are
 * imported when a place first acts, after the test file set the scratch agent dir.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ActionBinding, EffectProof, ProofEnv, SettingBinding } from "../engine.test.helper";
import { json } from "../harness.test.helper";
import { heldByB, inPoolAsBPulls, POOL_BINDINGS } from "./accounts-pool.test.helper";
import { bAsks, bHoldsLogin, bLogin, loginPeer, meshWorld } from "./mesh-peer.test.helper";
import { MODELS_CHECK_PROOF } from "./models.test.helper";

// Test knob: this device's login sync settles a store change in 20 ms instead of the product's 500 ms debounce, so a
// place that reads through a peer after each save waits for the catch-up rather than the debounce (no behaviour change:
// server/sync/index.ts settleMs reads SOVA_SYNC_SETTLE_MS).
process.env.SOVA_SYNC_SETTLE_MS ??= "20";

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

/** The b that gets logins across Save's values (mesh-peer.test.helper.ts loginPeer), made at its first look. */
let keysPeer: string | undefined;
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
      workers: { provenIn: "server/settings-proof/experimental-teams.integration.test.ts", by: "pi-config/extensions/subagents/index.ts" },
      "new-chats": { pending: "the built-in profile the connected accounts give" },
      decisions: { pending: "whether Decisions' model has a key or a sign-in (server/decide-availability.ts)" },
      usage: { pending: "each provider's standing and usage in the usage view" },
      mesh: {
        seam: "PUT and DELETE /api/settings/accounts/keys/:provider (pi's auth.json) → server/sync/logins.ts CredentialSync (its watch: a login, or a logout) → b's sync with this host through the peer listener's gate: the key b, a device that gets logins, holds for the provider",
        observe: async (env) => ((await bLogin(env, (keysPeer ??= loginPeer()), PROVIDER)) as { key?: string } | null)?.key ?? null,
        expect: (v: Record<string, string>) => v[PROVIDER] ?? null,
        opened: { none: "a peer's exchange is its own call each time, answered by this host's one login sync, made at the mesh's start before any save, that every exchange here already goes through" },
      },
    },
    prepare: async (env) => void (await meshWorld(env)),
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
    mesh: {
      seam: "DELETE /api/settings/accounts/keys/:provider (pi's logout of the key) → server/sync/logins.ts CredentialSync (its watch: a logout, tombstoned) → b's sync with this host through the peer listener's gate: whether b, a device that gets logins, holds the key",
      // b takes the key first, saved here as the row's Save saves it.
      arrange: async (env) => {
        await meshWorld(env);
        const res = await env.request(KEYS, json("PUT", { key: "gsk-proof-key-one" }));
        if (!res.ok) throw new Error(`the key wasn't saved: ${await res.text()}`);
        return (keysPeer ??= loginPeer());
      },
      observe: (dir, env) => bHoldsLogin(env, dir as string, PROVIDER),
      before: true,
      after: false,
    },
  },
  refusals: [{ what: "removing the key of a provider that takes none", send: (env) => env.request("/api/settings/accounts/keys/no-such-provider", { method: "DELETE" }), error: "That provider takes no API key here." }],
  // The screen's step: Remove on the key's row shows src/lib/provider-keys.ts's question, for the row and the mesh's
  // sharing as GET /api/settings/accounts/keys reads them, above Cancel and Remove Key; only Remove Key sends the press.
  confirm: {
    seam: "src/lib/provider-keys.ts removeConfirmText (src/lib/accounts-key-row.tsx shows it) → DELETE /api/settings/accounts/keys/:provider on Remove Key",
    step: async (answer, env) => {
      const { removeConfirmText } = await import("../../../src/lib/provider-keys");
      const info = (await (await env.request("/api/settings/accounts/keys")).json()) as { rows: { provider: string; name: string; envSet: boolean; envName?: string }[]; meshSharesLogins: boolean };
      const row = info.rows.find((r) => r.provider === PROVIDER);
      if (!row) throw new Error(`no ${PROVIDER} row`);
      const built = removeConfirmText(row, info.meshSharesLogins);
      if (answer) {
        const res = await env.request(KEYS, { method: "DELETE" });
        if (!res.ok) throw new Error(`Remove Key: ${res.status} ${await res.text()}`);
      }
      return { asked: built, sent: answer, built };
    },
  },
};

/**
 * Test on a key's row (POST /api/settings/accounts/keys/<provider>/test, src/lib/api.ts testProviderKey), for Anthropic:
 * a key saved here and never checked, then checked as the press checks it, its provider's free model-list call
 * (server/provider-keys.ts CHECKERS) answered in-process by a stand-in that refuses that key (401). Nothing leaves the
 * process: the stand-in is placed for the press alone and answers only that call.
 */
const CHECKED = "anthropic";
const CHECKED_KEY = "sk-ant-proof-key";
const CHECK_URL = "https://api.anthropic.com/v1/models";
let checksSent = 0;
/** The key saved in pi's auth.json as a save leaves it, and no check of it kept (provider-keys.json). */
async function uncheckedKey(env: ProofEnv): Promise<void> {
  const auth = join(env.agentDir, "auth.json");
  const held = existsSync(auth) ? (JSON.parse(readFileSync(auth, "utf8")) as Record<string, unknown>) : {};
  writeFileSync(auth, JSON.stringify({ ...held, [CHECKED]: { type: "api_key", key: CHECKED_KEY } }));
  const checks = join((await import("../../state-root")).stateRoot(), "provider-keys.json");
  if (!existsSync(checks)) return;
  const kept = JSON.parse(readFileSync(checks, "utf8")) as Record<string, unknown>;
  delete kept[CHECKED];
  writeFileSync(checks, JSON.stringify(kept));
}
/** The key's row as Settings → Accounts reads it (GET /api/settings/accounts/keys), in the chip's words (src/lib/provider-keys.ts chipOf). */
async function checkedChip(env: ProofEnv): Promise<string> {
  const { chipOf } = await import("../../../src/lib/provider-keys");
  const info = (await (await env.request("/api/settings/accounts/keys")).json()) as { rows: { provider: string; status: "connected" }[] };
  const row = info.rows.find((r) => r.provider === CHECKED);
  if (!row) throw new Error(`no ${CHECKED} row`);
  return chipOf(row).text;
}
/** The decision providers' watch (server/decide-availability.ts, as server/index.ts starts it), started after arrange. */
let watching: { heard: number; stop(): void } | null = null;
/** How long a look waits for the watch to hear nothing before reading the quiet as "not heard" (one timer, no poll). */
const QUIET_MS = 250;
const TEST_KEY: ActionBinding = {
  press: async (env) => {
    const was = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.startsWith(CHECK_URL)) return was(input, init);
      if (new Headers(init?.headers).get("x-api-key") === CHECKED_KEY) checksSent++;
      return new Response(JSON.stringify({ error: { type: "authentication_error" } }), { status: 401 });
    }) as typeof fetch;
    try {
      const sent = checksSent;
      const res = await env.request(`/api/settings/accounts/keys/${CHECKED}/test`, { method: "POST" });
      if (res.ok && checksSent !== sent + 1) throw new Error(`the press asked ${CHECKED} ${checksSent - sent} times with the key in use, not once`);
      return res;
    } finally {
      globalThis.fetch = was;
    }
  },
  places: {
    accounts: {
      seam: "POST /api/settings/accounts/keys/:provider/test → server/provider-keys.ts test (the provider's check, kept in provider-keys.json): the key's row, GET /api/settings/accounts/keys, in its chip's words",
      arrange: uncheckedKey,
      observe: (_h, env) => checkedChip(env),
      before: "Not checked yet",
      after: "Key refused",
    },
    // Ollama Cloud's Test is Settings → Models' model list round, proven beside Check Now in a file of its own (its
    // models.json lists Ollama Cloud; the round's check is a process singleton made there with checks on).
    models: { provenIn: MODELS_CHECK_PROOF, by: "server/harness/pi/model-sync.ts" },
    decisions: {
      seam: "POST /api/settings/accounts/keys/:provider/test → provider-keys.json rewritten → server/decide-availability.ts watchDecisionProviders tells of a change (server/index.ts: breakers reset, what waited on a provider runs again)",
      arrange: async (env) => {
        await uncheckedKey(env);
        watching?.stop();
        const { watchDecisionProviders } = await import("../../decide-availability");
        const { stateRoot } = await import("../../state-root");
        const w = { heard: 0, stop: () => {}, heared: null as Promise<void> | null };
        w.heared = new Promise<void>((resolve) => {
          w.stop = watchDecisionProviders({ agentDir: env.agentDir, stateRoot: stateRoot() }, () => { w.heard++; resolve(); }, { settleMs: 50 });
        });
        watching = w;
        return w;
      },
      // Waited on the watch's own callback, else one quiet window (no polling); a watch that heard is done.
      observe: async (h) => {
        const w = h as { heard: number; stop(): void; heared: Promise<void> | null };
        if (!w.heard) await Promise.race([w.heared ?? Promise.resolve(), new Promise((r) => setTimeout(r, QUIET_MS))]);
        if (w.heard) w.stop();
        return w.heard > 0;
      },
      before: false,
      after: true,
    },
  },
  refusals: [
    { what: "testing the key of a provider that takes none", send: (env) => env.request("/api/settings/accounts/keys/no-such-provider/test", { method: "POST" }), error: "That provider takes no API key here." },
    { what: "testing a key Sova has no check for", send: (env) => env.request(`${KEYS}/test`, { method: "POST" }), error: /Sova can't check .+'s key\./ },
  ],
};

/**
 * The tab Accounts opens on, at the page: chosen as the screen's provider parts save it (src/lib/accounts-parts.tsx
 * draws the folded groups over accounts.tab; opening one goes through src/lib/accounts-screen.tsx setOpenPart and
 * src/lib/settings-forms/accounts.ts stores it in this browser under the page's own key), and read as the screen reads
 * it when it opens with no link naming a tab (its storedTab, then src/lib/provider-keys.ts initialAccountTab).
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
        seam: "src/lib/settings-forms/accounts.ts storedTab / src/lib/accounts-parts.tsx (Accounts opening with no tab named, its folded provider groups over accounts.tab): src/lib/provider-keys.ts initialAccountTab over the stored tab",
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

/**
 * Claude logins (pi-config/extensions/claude-code/accounts.ts's registry, claude-accounts.json). Two logins, A and B, are
 * in the registry as Add Login leaves one (its sign-in runs `claude`, which the unit tier never starts: each is written in
 * as that flow writes it, A with a stand-in credentials file, B never signed in), oldest first. Their names and Use
 * switches are saved as the screen's rows save them (PATCH /api/claude/accounts/:id `{ label, enabled }`); this device's
 * order and Claude Code's own login's Use as its Up, Down and Use do (PUT /api/claude/accounts/order `{ order }`, PATCH
 * /api/claude/accounts/default `{ enabled }`). No value removes a login: Remove Login of a signed-in one runs
 * `claude auth logout`, and it is its own button. With the mesh off (no peers), this host is device `local`.
 */
const LOGIN_A = "l-0000000a";
const LOGIN_B = "l-0000000b";
const ADDED_AT: Record<string, number> = { [LOGIN_A]: 1_000, [LOGIN_B]: 2_000 };
const OWN = "default";
type Login = { id: string; label?: string; enabled: boolean };
type Pick = { id: string; name: string };

/** A and B as Add Login's flow leaves them (a record, its folder, A's credentials), each written only when missing. */
function addedLogins(env: ProofEnv, enabled: boolean, labels: Record<string, string> = {}): void {
  const file = join(env.agentDir, "claude-accounts.json");
  const raw = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { version: 1; logins?: { id: string }[]; devices?: object }) : { version: 1 as const };
  const logins = raw.logins ?? [];
  for (const id of [LOGIN_A, LOGIN_B]) {
    mkdirSync(join(env.agentDir, "claude-accounts", id), { recursive: true });
    if (!logins.some((l) => l.id === id)) logins.push({ id, ...(labels[id] ? { label: labels[id] } : {}), addedAt: ADDED_AT[id]!, enabled, device: null, identity: null } as { id: string });
  }
  writeFileSync(join(env.agentDir, "claude-accounts", LOGIN_A, ".credentials.json"), "{}");
  writeFileSync(file, JSON.stringify({ ...raw, logins, devices: raw.devices ?? {} }));
}
const ok = async (res: Response): Promise<Response> => (res.ok ? res : new Response(await res.text(), { status: res.status }));

/** The login chip of a chat with no login recorded yet, as every tab of it is told (server/claude-login-state.ts claudeLoginMessage). */
async function chip(): Promise<Pick | null> {
  const { claudeLoginMessage } = await import("../../claude-login-state");
  const login = claudeLoginMessage([]).login;
  return login ? { id: login.id, name: login.name } : null;
}
/** A chat page kept open before a save: a chat made as the page makes one, held, its tabs' claude_login messages heard. */
type OpenPage = { said: () => Pick | null | undefined; heard: Set<() => void> };
let pages = 0;
/** One open page per proof process, reused across saves: it was open before every save, so each save must tell it. */
let openOne: OpenPage | undefined;
async function openPage(env: ProofEnv): Promise<OpenPage> {
  if (openOne) return openOne;
  const cwd = join(env.agentDir, "proof-logins-cwd");
  mkdirSync(cwd, { recursive: true });
  const res = await env.request("/api/sessions", json("POST", { cwd }));
  const out = (await res.json()) as { path?: string; error?: string };
  if (!res.ok || !out.path) throw new Error(`a chat for page ${++pages}: ${res.status} ${out.error}`);
  const { acquireChat } = await import("../../chat-manager");
  let last: Pick | null | undefined;
  const heard = new Set<() => void>();
  (await acquireChat(out.path)).attach({
    wire: 1,
    send: (m: { type?: string; login?: Pick | null }) => {
      if (m.type !== "claude_login") return;
      last = m.login ? { id: m.login.id, name: m.login.name } : null;
      for (const fn of heard) fn();
    },
  } as never);
  return (openOne = { said: () => last, heard });
}
/**
 * The chip that page shows now: the last claude_login it was told, once it is what a chat with no login recorded is on
 * now (chip), or, told nothing such within LOGIN_WAIT_MS, what it last said (a page told nothing keeps what it showed).
 */
const LOGIN_WAIT_MS = 2_000;
async function pageChip(page: OpenPage): Promise<Pick | null | undefined> {
  const want = JSON.stringify(await chip());
  const now = () => JSON.stringify(page.said()) === want;
  if (!now()) {
    let hear = () => {};
    await new Promise<void>((done) => {
      const t = setTimeout(done, LOGIN_WAIT_MS);
      hear = () => now() && (clearTimeout(t), done());
      page.heard.add(hear);
    });
    page.heard.delete(hear);
  }
  return page.said();
}
const OPEN_PAGE = { take: openPage, observe: (h: unknown) => pageChip(h as OpenPage) };

/** An organization here, made once: its Claude login card's options are the picker's. */
let orgId: string | undefined;
async function pickerOptions(env: ProofEnv): Promise<Pick[]> {
  if (!orgId) {
    const made = await env.request("/api/orgs", json("POST", { name: "Proof Logins", dir: join(env.agentDir, "proof-logins-org") }));
    orgId = ((await made.json()) as { id?: string }).id;
    if (!orgId) throw new Error(`making the organization: ${made.status}`);
  }
  const res = await env.request(`/api/orgs/${orgId}/claude-login`);
  if (!res.ok) throw new Error(`the login card answered ${res.status}`);
  return ((await res.json()) as { options: Pick[] }).options.map((o) => ({ id: o.id, name: o.name }));
}
/** The Transport agent's check, as its deps ask it (server/transport/agent-wire.ts liveAgentDeps claudeUsable). */
async function transportUsable(): Promise<boolean> {
  const { liveAgentDeps } = await import("../../transport/agent-wire");
  return liveAgentDeps({ request: () => Promise.reject(new Error("not asked")) } as never).claudeUsable();
}
const OWN_PICK: Pick = { id: OWN, name: "This computer's own login" };
const CLAUDE_PROVIDER_TESTS = "server/settings-proof/receiver-claude-provider.test.ts";
const CLAUDE_LOGINS_PLACES = "server/settings-proof/receiver-claude-logins-places.test.ts";
const CLAUDE_SUMMARIES_TESTS = "server/settings-proof/claude-logins-summaries.integration.test.ts";
const CLAUDE_ELSEWHERE = {
  // A chat's and a worker's Claude process: unit proofs at the provider loadout's fake spawn port (a worker's
  // own flags), the running child held across the save (receiver-claude-provider.test.ts). Those tests build the
  // SessionBridge and its ClaudeLogins themselves and hand them to the provider; the provider's own construction of
  // them (registerClaudeCodeProvider: the process-wide bridge over hostLogins) is seen only by the kept real chat
  // witness, claude-logins.integration.test.ts.
  turn: { provenIn: CLAUDE_PROVIDER_TESTS, by: "pi-config/extensions/claude-code/provider/index.ts" },
  workers: { provenIn: CLAUDE_PROVIDER_TESTS, by: "pi-config/extensions/claude-code/provider/index.ts" },
  // A researched answer's helper: its CLAUDE_CONFIG_DIR at the fake spawn port, at each request.
  search: { provenIn: CLAUDE_LOGINS_PLACES, by: "server/web/depth.ts" },
  // A summary on a Claude Code line: the real one-shot (`claude -p`) run's login, a process of its own.
  summaries: { provenIn: CLAUDE_SUMMARIES_TESTS, by: "pi-config/extensions/topic-outline/summarizers/claude-cli.ts" },
  usage: { pending: "the usage view's Claude logins are fetched in pi-config's usage-status extension, in a chat's pi process" },
  mesh: { pending: "the pool agent mirrors the registry only with the mesh on (proven with the pool's settings)" },
} as const;

const CLAUDE_LOGINS = {
  "accounts.claude-logins": {
    values: [
      [{ id: LOGIN_A, label: "Proof Work", enabled: true }, { id: LOGIN_B, enabled: true }],
      [{ id: LOGIN_A, label: "Proof Home", enabled: false }, { id: LOGIN_B, label: "Proof Spare", enabled: true }],
      [{ id: LOGIN_A, enabled: false }, { id: LOGIN_B, enabled: false }],
    ] as Login[][],
    save: async (v: Login[], env) => {
      addedLogins(env, true);
      for (const l of v) {
        const res = await env.request(`/api/claude/accounts/${l.id}`, json("PATCH", { label: l.label ?? null, enabled: l.enabled }));
        if (!res.ok) return ok(res);
      }
      return new Response("{}");
    },
    malformed: [
      { body: { label: "x".repeat(81) }, error: /Login name/, arrange: (env) => addedLogins(env, true), send: (b, env) => env.request(`/api/claude/accounts/${LOGIN_A}`, json("PATCH", b)) },
      { body: { enabled: "yes" }, error: "enabled must be true or false", send: (b, env) => env.request(`/api/claude/accounts/${LOGIN_A}`, json("PATCH", b)) },
    ],
    places: {
      "open-chats": [
        {
          seam: "PATCH /api/claude/accounts/:id → the registry → server/claude-login-state.ts claudeLoginMessage for a chat with no login recorded: the first ready login it may use, by its name; a page already open is told it again when the file changes (followClaudeLogins)",
          observe: chip,
          // Claude Code's own login is last in the order and used when no added one is.
          expect: (v: Login[]) => {
            const first = v.find((l) => l.enabled);
            return first ? { id: first.id, name: first.label ?? first.id } : { id: OWN, name: OWN };
          },
          opened: OPEN_PAGE,
        },
        CLAUDE_ELSEWHERE.turn,
      ],
      "project-sessions": {
        seam: "PATCH /api/claude/accounts/:id → the registry → an organization's Claude login card, GET /api/orgs/:id/claude-login, from server/claude-login-known.ts loginOptions",
        observe: (env) => pickerOptions(env),
        expect: (v: Login[]) => [OWN_PICK, ...v.map((l) => ({ id: l.id, name: l.label ?? l.id }))],
        opened: { none: "the card's options are listed anew at each ask" },
      },
      server: {
        seam: "PATCH /api/claude/accounts/:id → the registry → server/transport/agent-wire.ts liveAgentDeps claudeUsable, its claudeLoginUsable: a login enabled, ready and signed in",
        observe: transportUsable,
        // Only A is signed in; Claude Code's own login isn't (the test's home has none).
        expect: (v: Login[]) => v.some((l) => l.id === LOGIN_A && l.enabled),
        opened: { none: "the Transport agent asks at each check" },
      },
      workers: CLAUDE_ELSEWHERE.workers,
      search: CLAUDE_ELSEWHERE.search,
      summaries: CLAUDE_ELSEWHERE.summaries,
      usage: CLAUDE_ELSEWHERE.usage,
      mesh: CLAUDE_ELSEWHERE.mesh,
    },
  },
} satisfies Record<string, SettingBinding>;

/** This device's entry: its order (Claude Code's own login, `default`, among them) and whether that one is used. */
type Device = { order: string[]; defaultEnabled?: boolean };
const here = (v: Record<string, Device>): Device | undefined => v.local;
/** The order a Claude process tries: the device's added logins in its order (by age with none), Claude Code's own last. */
const triedOf = (v: Record<string, Device>): string[] => (here(v)?.order ?? [LOGIN_A, LOGIN_B]).filter((id) => id !== OWN);
const NAMES: Record<string, string> = { [LOGIN_A]: "Proof Work", [LOGIN_B]: "Proof Spare" };

const CLAUDE_ORDER = {
  "accounts.claude-order": {
    // A and B with their Use off, so the chip shows the order and Claude Code's own login's Use: that one when used, else
    // the order's first (none ready: the one that will say why).
    prepare: async (env) => addedLogins(env, false, NAMES),
    values: [
      { local: { order: [LOGIN_B, LOGIN_A, OWN], defaultEnabled: false } },
      { local: { order: [LOGIN_A, LOGIN_B, OWN], defaultEnabled: true } },
      { local: { order: [OWN, LOGIN_B, LOGIN_A], defaultEnabled: true } },
      { local: { order: [LOGIN_A, OWN, LOGIN_B], defaultEnabled: false } },
    ] as Record<string, Device>[],
    save: async (v: Record<string, Device>, env) => {
      const d = here(v)!;
      const order = await env.request("/api/claude/accounts/order", json("PUT", { order: d.order }));
      if (!order.ok) return ok(order);
      return ok(await env.request(`/api/claude/accounts/${OWN}`, json("PATCH", { enabled: d.defaultEnabled !== false })));
    },
    malformed: [
      { body: { order: [LOGIN_A, OWN] }, error: "The order must list exactly this device's logins, each once", send: (b, env) => env.request("/api/claude/accounts/order", json("PUT", b)) },
      { body: { order: [LOGIN_A, LOGIN_A, OWN] }, error: "The order must list exactly this device's logins, each once", send: (b, env) => env.request("/api/claude/accounts/order", json("PUT", b)) },
    ],
    places: {
      "open-chats": [
        {
          seam: "PUT /api/claude/accounts/order, PATCH /api/claude/accounts/default → the registry → server/claude-login-state.ts claudeLoginMessage for a chat with no login recorded; a page already open is told it again when the file changes (followClaudeLogins)",
          observe: chip,
          expect: (v: Record<string, Device>) => {
            if (here(v)?.defaultEnabled !== false) return { id: OWN, name: OWN };
            const first = triedOf(v)[0]!;
            return { id: first, name: NAMES[first]! };
          },
          opened: OPEN_PAGE,
        },
        CLAUDE_ELSEWHERE.turn,
      ],
      "project-sessions": {
        seam: "PUT /api/claude/accounts/order → the registry → an organization's Claude login card, GET /api/orgs/:id/claude-login, from server/claude-login-known.ts loginOptions",
        observe: (env) => pickerOptions(env),
        expect: (v: Record<string, Device>) => [OWN_PICK, ...triedOf(v).map((id) => ({ id, name: NAMES[id]! }))],
        opened: { none: "the card's options are listed anew at each ask" },
      },
      server: { pending: "only Claude Code's own login's Use changes whether a login can run here with the order's logins off, and its sign-in lives in the home's ~/.claude, which a test never writes" },
      workers: CLAUDE_ELSEWHERE.workers,
      search: CLAUDE_ELSEWHERE.search,
      summaries: CLAUDE_ELSEWHERE.summaries,
      usage: CLAUDE_ELSEWHERE.usage,
      mesh: CLAUDE_ELSEWHERE.mesh,
    },
  },
} satisfies Record<string, SettingBinding>;

/**
 * Clear on a login's limit or sign-in mark (POST /api/claude/accounts/:id/clear): A and B as Add Login leaves them, both on,
 * A first, and A marked limited for an hour in this host's standing file (claude-accounts-state.json), as a Claude process
 * records a usage limit. The next chat's login is B while A is limited, A once the mark is cleared.
 */
const CLEAR_LOGIN: ActionBinding = {
  press: (env) => env.request(`/api/claude/accounts/${LOGIN_A}/clear`, { method: "POST" }),
  places: {
    accounts: {
      seam: "POST /api/claude/accounts/:id/clear → server/claude-accounts.ts clear → the standing file → server/claude-login-state.ts claudeLoginMessage for a chat with no login recorded: the login the next Claude process takes",
      arrange: async (env) => {
        // Held by this device by its id: with the mesh on (as the pool's proofs leave it), only a login held here is used.
        const { thisDeviceId } = await import("../../../pi-config/extensions/claude-code/accounts");
        const logins = [LOGIN_A, LOGIN_B].map((id) => ({ id, addedAt: ADDED_AT[id]!, enabled: true, device: thisDeviceId(env.agentDir), identity: null }));
        writeFileSync(join(env.agentDir, "claude-accounts.json"), JSON.stringify({ version: 1, logins, devices: {} }));
        addedLogins(env, true);
        const now = Date.now();
        writeFileSync(join(env.agentDir, "claude-accounts-state.json"), JSON.stringify({ version: 1, logins: { [LOGIN_A]: { kind: "limit", at: now, until: now + 3_600_000 } } }));
      },
      observe: async () => (await chip())?.id,
      before: LOGIN_B,
      after: LOGIN_A,
    },
  },
  refusals: [{ what: "clearing a login this device doesn't have", send: (env) => env.request("/api/claude/accounts/l-00000fff/clear", { method: "POST" }), error: "No such login on this device" }],
};

/**
 * Remove Login (DELETE /api/claude/accounts/:id), pressed on the row of the login each place arranged (`removing`): the
 * press is the row's own, so the login is whichever row it sits on. Its question waits for the confirms batch.
 */
/** Where the buttons whose sign-in or sign-out runs `claude` are proven (the integration tier). */
const CLAUDE_SIGN_IN = "server/settings-proof/claude-sign-in.integration.test.ts";
let removing = LOGIN_B;
const REMOVE_LOGIN: ActionBinding = {
  press: (env) => env.request(`/api/claude/accounts/${removing}`, { method: "DELETE" }),
  places: {
    accounts: [{
      seam: "DELETE /api/claude/accounts/:id → server/claude-accounts.ts remove: whether Settings → Accounts lists the login (GET /api/claude/accounts), whether its directory is still there, and an organization's Claude login set to it, as its card reads it (GET /api/orgs/:id/claude-login)",
      arrange: async (env) => {
        // B, with no sign-in (so nothing is run to sign it out), held here, and an organization's projects set to use it.
        const { thisDeviceId } = await import("../../../pi-config/extensions/claude-code/accounts");
        const logins = [LOGIN_A, LOGIN_B].map((id) => ({ id, addedAt: ADDED_AT[id]!, enabled: true, device: thisDeviceId(env.agentDir), identity: null }));
        writeFileSync(join(env.agentDir, "claude-accounts.json"), JSON.stringify({ version: 1, logins, devices: {} }));
        addedLogins(env, true);
        await pickerOptions(env);
        const set = await env.request(`/api/orgs/${orgId}/claude-login`, json("PUT", { login: LOGIN_B }));
        if (!set.ok) throw new Error(`setting the organization's login answered ${set.status}: ${await set.text()}`);
        removing = LOGIN_B;
      },
      observe: async (_h, env) => {
        const list = (await (await env.request("/api/claude/accounts")).json()) as { logins?: { id: string }[] };
        const card = (await (await env.request(`/api/orgs/${orgId}/claude-login`)).json()) as { setting?: string };
        return { listed: !!list.logins?.some((l) => l.id === LOGIN_B), directory: existsSync(join(env.agentDir, "claude-accounts", LOGIN_B)), organization: card.setting };
      },
      before: { listed: true, directory: true, organization: LOGIN_B },
      after: { listed: false, directory: false, organization: "none" },
    },
    // A login signed in is signed out first (`claude auth logout` in its directory): a program, so in CLAUDE_SIGN_IN.
    { provenIn: CLAUDE_SIGN_IN, by: "server/claude-accounts.ts" },
    // The last login signed in, signed out: Claude no longer reads as connected, whatever the Use switches (in CLAUDE_SIGN_IN).
    { provenIn: CLAUDE_SIGN_IN, by: "server/account-setup.ts" },
  ],
    "new-chats": { provenIn: CLAUDE_SIGN_IN, by: "pi-config/extensions/subagents/builtin-profiles.ts" },
    mesh: [{
      seam: "DELETE /api/claude/accounts/:id → server/claude-pool/agent.ts PoolAgent's remove, as b pulls the pool (GET /api/peer/claude-pool/doc, its agent's syncWith): a login b holds leaves the pool",
      arrange: async (env) => {
        removing = await heldByB(env);
        return removing;
      },
      observe: async (id, env) => inPoolAsBPulls(env, id as string),
      before: true,
      after: false,
    }, {
      pending: "the holder's half: the device that has the login stops its Claude processes on it and deletes its copy at its own pass (the pool agent's), and b here is no pool agent",
      by: "server/claude-pool/agent.ts",
    }],
  },
  refusals: [
    { what: "removing a login no device has", send: (env) => env.request("/api/claude/accounts/l-00000fff", { method: "DELETE" }), error: "No such login" },
    { what: "removing this computer's own login", send: (env) => env.request("/api/claude/accounts/default", { method: "DELETE" }), error: "The default login cannot be removed" },
  ],
  // The screen's step: Remove on the login's row shows src/lib/claude-pool.ts's question, for the login as Settings →
  // Accounts lists it (this device's, or the pool's, with who uses it: GET /api/claude/accounts) and named as the row
  // names it, above Cancel and Remove Login; only Remove Login sends the press.
  confirm: {
    seam: "src/lib/claude-pool.ts removeLoginQuestion (src/components/AccountsSettings.tsx LoginRow shows it) → DELETE /api/claude/accounts/:id on Remove Login",
    step: async (answer, env) => {
      const [{ removeLoginQuestion }, { loginName }] = await Promise.all([import("../../../src/lib/claude-pool"), import("../../../src/lib/claude-login-groups")]);
      type Row = { id: string; label?: string; addedAt?: number };
      const info = (await (await env.request("/api/claude/accounts")).json()) as { logins: Row[]; pool?: { logins: Row[] }; usedBy?: Record<string, string[]> };
      const local = info.logins.find((l) => l.id === removing);
      const list = local ? info.logins : (info.pool?.logins ?? []);
      const row = list.find((l) => l.id === removing);
      if (!row) throw new Error(`${removing} isn't listed`);
      const facts = (l: Row) => ({ id: l.id, ...(l.label ? { label: l.label } : {}), ...(l.addedAt !== undefined ? { addedAt: l.addedAt } : {}) });
      const built = removeLoginQuestion(loginName(facts(row), list.map(facts)), !local, info.usedBy?.[row.id]);
      if (answer) {
        const res = await env.request(`/api/claude/accounts/${removing}`, { method: "DELETE" });
        if (!res.ok) throw new Error(`Remove Login: ${res.status} ${await res.text()}`);
      }
      return { asked: built, sent: answer, built };
    },
  },
};

/**
 * A sign-in as the Add Login and Sign In Again panels run it (src/lib/api.ts): POST /api/claude/accounts/flow (with
 * `{ login }` for Sign In Again, nothing for Add Login), which runs `claude auth login` and answers once its URL is out,
 * then the code the sign-in page shows, POST /api/claude/accounts/flow/code. Its `claude` is the integration tier's
 * stand-in (scripts/fake-claude.mjs), which takes a code `ok-<name>#<state>` as a sign-in to `<name>@example.com`.
 */
async function signIn(env: ProofEnv, login: string | null, name: string): Promise<Response> {
  const started = await env.request("/api/claude/accounts/flow", { method: "POST", ...(login ? { body: JSON.stringify({ login }) } : {}) });
  if (!started.ok) return started;
  return env.request("/api/claude/accounts/flow/code", json("POST", { code: `ok-${name}#proof` }));
}
/** A login of Settings → Accounts' list (GET /api/claude/accounts) by its account's email: whether it is listed signed in. */
async function listedSignedIn(env: ProofEnv, email: string): Promise<boolean> {
  const list = (await (await env.request("/api/claude/accounts")).json()) as { logins?: { identity: { email?: string } | null; signedIn: boolean }[] };
  return !!list.logins?.some((l) => l.identity?.email === email && l.signedIn);
}

/**
 * Whether Claude reads as connected here, read twice: with each login's Use as it is, then with every login of this
 * device's registry switched off (PATCH /api/claude/accounts/:id `{ enabled: false }`, as its Use switch saves it), and
 * back. Connected means signed in (the user's decision): Use moves neither reading.
 */
async function withUseOff<T>(env: ProofEnv, read: () => Promise<T>): Promise<{ asIs: T; useOff: T }> {
  const file = join(env.agentDir, "claude-accounts.json");
  const raw = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { logins?: { id: string; enabled?: boolean }[] }) : {};
  const on = (raw.logins ?? []).filter((l) => l.enabled !== false).map((l) => l.id);
  const use = async (id: string, enabled: boolean) => {
    const res = await env.request(`/api/claude/accounts/${id}`, json("PATCH", { enabled }));
    if (!res.ok) throw new Error(`switching ${id}'s Use ${enabled ? "on" : "off"} answered ${res.status}: ${await res.text()}`);
  };
  const asIs = await read();
  for (const id of on) await use(id, false);
  try {
    return { asIs, useOff: await read() };
  } finally {
    for (const id of on) await use(id, true);
  }
}
/** The Connect an account card's reading (GET /api/settings/accounts/setup): Claude signed in. */
const cardSignedIn = async (env: ProofEnv): Promise<boolean> => ((await (await env.request("/api/settings/accounts/setup")).json()) as { claude?: { signedIn?: boolean | null } }).claude?.signedIn === true;
/** The built-in profiles a new chat is offered (readConnectedAccounts, as server/joined-profiles.ts reads it): Claude's among them. */
async function claudeProfileOffered(env: ProofEnv): Promise<boolean> {
  const { builtinsFor, readConnectedAccounts } = await import("../../../pi-config/extensions/subagents/builtin-profiles");
  return builtinsFor(readConnectedAccounts(env.agentDir)).includes("claude");
}
const CARD_SEAM = "server/account-setup.ts claudeLoginHere, as the Connect an account card reads it (GET /api/settings/accounts/setup claude.signedIn), with each login's Use as it is and with every Use off";
const PROFILE_SEAM = "pi-config/extensions/subagents/builtin-profiles.ts readConnectedAccounts → builtinsFor: whether a new chat is offered the built-in Claude profile, with each login's Use as it is and with every Use off";
const NOBODY = { asIs: false, useOff: false };
const SIGNED_IN = { asIs: true, useOff: true };
/**
 * A, held here and on, the only login of this device's registry, and not signed in (its directory has no credentials),
 * with Claude Code's own never signed in (the file's CLAUDE_CONFIG_DIR): nothing connected, though a login is listed.
 */
async function onlyAUnsigned(env: ProofEnv, also: object[] = []): Promise<void> {
  const { thisDeviceId } = await import("../../../pi-config/extensions/claude-code/accounts");
  const a = { id: LOGIN_A, addedAt: ADDED_AT[LOGIN_A]!, enabled: true, device: thisDeviceId(env.agentDir), identity: null };
  writeFileSync(join(env.agentDir, "claude-accounts.json"), JSON.stringify({ version: 1, logins: [a, ...also], devices: {} }));
  mkdirSync(join(env.agentDir, "claude-accounts", LOGIN_A), { recursive: true });
  rmSync(join(env.agentDir, "claude-accounts", LOGIN_A, ".credentials.json"), { force: true });
}

/**
 * Add Login, each sign-in to an account of its own (`adding`, made fresh by each place's arrange): its press is the panel's
 * sign-in, so a place sees the account it arranged. Proven in CLAUDE_SIGN_IN, as its sign-in runs `claude`.
 */
let adding = "";
let added = 0;
export const ADD_LOGIN_PLACES = {
  accounts: {
    seam: "POST /api/claude/accounts/flow, then …/flow/code → server/claude-accounts.ts startFlow, submitCode and flowExited: whether Settings → Accounts lists a login of the account signed in to, signed in (GET /api/claude/accounts)",
    arrange: async () => (adding = `proof-add-${++added}`),
    observe: async (name, env) => listedSignedIn(env, `${name as string}@example.com`),
    before: false,
    after: true,
  },
  connected: {
    seam: `POST /api/claude/accounts/flow, then …/flow/code, with a login listed but none signed in before → ${CARD_SEAM}`,
    arrange: async (env) => (await onlyAUnsigned(env), (adding = `proof-add-${++added}`)),
    observe: async (_h, env) => withUseOff(env, () => cardSignedIn(env)),
    before: NOBODY,
    after: SIGNED_IN,
  },
  profile: {
    seam: `POST /api/claude/accounts/flow, then …/flow/code, with a login listed but none signed in before → ${PROFILE_SEAM}`,
    arrange: async (env) => (await onlyAUnsigned(env), (adding = `proof-add-${++added}`)),
    observe: async (_h, env) => withUseOff(env, () => claudeProfileOffered(env)),
    before: NOBODY,
    after: SIGNED_IN,
  },
  mesh: {
    seam: "POST /api/claude/accounts/flow, then …/flow/code → server/claude-pool/agent.ts PoolAgent's addedHere, as b pulls the pool (GET /api/peer/claude-pool/doc, its agent's syncWith): a login of the account signed in to, held by this host",
    arrange: async (env) => {
      await meshWorld(env);
      return (adding = `proof-pooled-${++added}`);
    },
    observe: async (name, env) => {
      const r = await bAsks(env, "GET", "/api/peer/claude-pool/doc");
      if (r.status !== 200) throw new Error(`b's pull of the pool answered ${r.status}`);
      const here = (await import("../../mesh/index")).meshSelf().id;
      const logins = Object.values((r.body as { logins?: Record<string, { identity: { email?: string } | null; holder: { device: string }; removed?: { value: boolean } }> }).logins ?? {});
      return logins.some((l) => l.identity?.email === `${name as string}@example.com` && l.holder.device === here && l.removed?.value !== true);
    },
    before: false,
    after: true,
  },
} satisfies Record<string, EffectProof>;
const ADD_LOGIN: ActionBinding = {
  press: (env) => signIn(env, null, adding),
  places: {
    accounts: [{ provenIn: CLAUDE_SIGN_IN, by: "server/claude-accounts.ts" }, { provenIn: CLAUDE_SIGN_IN, by: "server/account-setup.ts" }],
    "new-chats": { provenIn: CLAUDE_SIGN_IN, by: "pi-config/extensions/subagents/builtin-profiles.ts" },
    mesh: { provenIn: CLAUDE_SIGN_IN, by: "server/claude-pool/agent.ts" },
  },
  refusals: [
    {
      what: "a second sign-in while one waits for its code",
      send: async (env) => {
        const first = await env.request("/api/claude/accounts/flow", { method: "POST" });
        if (!first.ok) return first;
        const second = await env.request("/api/claude/accounts/flow", { method: "POST" });
        await env.request("/api/claude/accounts/flow", { method: "DELETE" });
        return second;
      },
      error: "A sign-in is already in progress; finish or cancel it first",
    },
  ],
};

/**
 * Sign In Again on B's row (POST /api/claude/accounts/flow `{ login }`, then its code): B, held here, its sign-in gone (as
 * a login stuck signed out is), is signed in again to its account. Proven in CLAUDE_SIGN_IN, as its sign-in runs `claude`.
 */
export const SIGN_IN_AGAIN_PLACE: EffectProof = {
  seam: "POST /api/claude/accounts/flow { login }, then …/flow/code → server/claude-accounts.ts signedInAgain: B's row in Settings → Accounts (GET /api/claude/accounts), signed in and to which account",
  arrange: async (env) => {
    const { thisDeviceId } = await import("../../../pi-config/extensions/claude-code/accounts");
    const logins = [LOGIN_A, LOGIN_B].map((id) => ({ id, addedAt: ADDED_AT[id]!, enabled: true, device: thisDeviceId(env.agentDir), identity: null }));
    writeFileSync(join(env.agentDir, "claude-accounts.json"), JSON.stringify({ version: 1, logins, devices: {} }));
    addedLogins(env, true);
    rmSync(join(env.agentDir, "claude-accounts", LOGIN_B, ".credentials.json"), { force: true });
  },
  observe: async (_h, env) => {
    const list = (await (await env.request("/api/claude/accounts")).json()) as { logins?: { id: string; identity: { email?: string } | null; signedIn: boolean }[] };
    const b = list.logins?.find((l) => l.id === LOGIN_B);
    return b ? { signedIn: b.signedIn, email: b.identity?.email ?? null } : "not listed";
  },
  before: { signedIn: false, email: null },
  after: { signedIn: true, email: "proof-again@example.com" },
};
const SIGN_IN_AGAIN: ActionBinding = {
  press: (env) => signIn(env, LOGIN_B, "proof-again"),
  places: { accounts: { provenIn: CLAUDE_SIGN_IN, by: "server/claude-accounts.ts" } },
  refusals: [{ what: "signing in again a login no device has", send: (env) => env.request("/api/claude/accounts/flow", json("POST", { login: "l-00000fff" })), error: "No such login" }],
};

/**
 * Return on the row of a pooled login b holds (POST /api/claude/pool/:id/return, src/lib/api.ts), pressed on the login
 * each look arranged (`returning`: new to the pool as b's push tells this host, a fresh id each time). What this host
 * does at once is ask the holder: the ask, at the holder's current hold, is in the pool b pulls (its agent's syncWith),
 * which b's agent acts on after its current turn (b's own pass, the same agent's code, and not this world's).
 */
let returning = "";
const RETURN_LOGIN: ActionBinding = {
  press: (env) => env.request(`/api/claude/pool/${returning}/return`, { method: "POST" }),
  places: {
    mesh: [{
      seam: "POST /api/claude/pool/:id/return → server/claude-pool/agent.ts PoolAgent's askReturn, as b pulls the pool (GET /api/peer/claude-pool/doc): the return asked of the holder, at its hold",
      arrange: async (env) => (returning = await heldByB(env)),
      observe: async (id, env) => {
        const r = await bAsks(env, "GET", "/api/peer/claude-pool/doc");
        if (r.status !== 200) throw new Error(`b's pull of the pool answered ${r.status}`);
        const l = (r.body as { logins?: Record<string, { returnAsk: { value: number | null }; holder: { device: string } }> }).logins?.[id as string];
        return l ? { holder: l.holder.device, returnAsked: l.returnAsk.value } : "not in the pool";
      },
      before: { holder: "b", returnAsked: null },
      after: { holder: "b", returnAsked: 1 },
    }, {
      pending: "the holder's half: the device holding it acts on the ask after its current turn and gives it back to the keeper at its own pass (the pool agent's), and b here is no pool agent",
      by: "server/claude-pool/agent.ts",
    }],
  },
  refusals: [{ what: "returning a login no device holds", send: (env) => env.request("/api/claude/pool/l-00000fff/return", { method: "POST" }), error: "That login is not held by any device" }],
};

/**
 * The buttons whose effect is somewhere this world doesn't reach, each pressed as its screen presses it (src/lib/api.ts) and
 * waiting at each place for the reason given.
 */
const TAKE_BACK: ActionBinding = {
  press: (env) => env.request(`/api/claude/accounts/${LOGIN_A}/take-back`, { method: "POST" }),
  places: { mesh: { pending: "the login is asked back of the linked Sova it moved to (server/claude-handover.ts), another Sova this world doesn't run" } },
};
/**
 * OpenAI's sign-in, stood in in-process: server/openai-login.integration.fixture.ts answers OpenAI's device-code, token and
 * usage calls in place of globalThis.fetch once imported with FAKE_OPENAI_LOGIN set (pi's openai-codex login reads the
 * global fetch at each call), and approves the device code once FAKE_OPENAI_APPROVE's file exists. Its code route opens no
 * port. Every other request goes to the fetch it found.
 */
const OPENAI = "/api/settings/accounts/openai";
const approveFile = (env: ProofEnv) => join(env.agentDir, "openai-approve");
async function openAiStandIn(env: ProofEnv): Promise<void> {
  process.env.FAKE_OPENAI_LOGIN = "code";
  process.env.FAKE_OPENAI_APPROVE = approveFile(env);
  await import("../../openai-login.integration.fixture");
}
/** Not signed in to OpenAI here (pi's auth.json without the openai-codex sign-in), and OpenAI not yet approving. */
function signedOutOfOpenAi(env: ProofEnv): void {
  rmSync(approveFile(env), { force: true });
  const auth = join(env.agentDir, "auth.json");
  if (!existsSync(auth)) return;
  const held = JSON.parse(readFileSync(auth, "utf8")) as Record<string, unknown>;
  delete held["openai-codex"];
  writeFileSync(auth, JSON.stringify(held));
}
/** Signed in to OpenAI here, as pi's openai-codex login leaves it (server/openai-login.integration.test.ts reads the same fields). */
async function signedInToOpenAi(env: ProofEnv): Promise<void> {
  signedOutOfOpenAi(env);
  const { fakeAccessToken, FAKE_ACCOUNT_ID, FAKE_REFRESH } = await import("../../openai-login.integration.fixture");
  const auth = join(env.agentDir, "auth.json");
  const held = existsSync(auth) ? (JSON.parse(readFileSync(auth, "utf8")) as Record<string, unknown>) : {};
  const signIn = { type: "oauth", access: fakeAccessToken(), refresh: FAKE_REFRESH, expires: Date.now() + 864_000_000, accountId: FAKE_ACCOUNT_ID };
  writeFileSync(auth, JSON.stringify({ ...held, "openai-codex": signIn }));
}
/** Does the model menu (GET /api/models) offer the ChatGPT models? */
const chatGptOffered = async (env: ProofEnv): Promise<boolean> =>
  ((await (await env.request("/api/models")).json()) as { provider: string }[]).some((m) => m.provider === "openai-codex");
const OPENAI_SIGN_IN: ActionBinding = {
  prepare: openAiStandIn,
  // As the tab presses it (src/lib/api.ts startOpenAiLogin), then OpenAI approves the code and the tab's poll
  // (getOpenAiLogin) reads the flow's end.
  press: async (env) => {
    // Approved before the code is asked for, so pi's first token poll completes the sign-in (no 1 s device poll).
    signedOutOfOpenAi(env);
    writeFileSync(approveFile(env), "yes");
    const res = await env.request(`${OPENAI}/login`, { method: "POST" });
    if (!res.ok) return res;
    for (const until = Date.now() + 20_000; Date.now() < until; await new Promise((r) => setTimeout(r, 25))) {
      const flow = (await (await env.request(`${OPENAI}/login`)).json()) as { state?: string; error?: string } | null;
      if (flow?.state === "done") return res;
      if (flow?.state === "failed") return new Response(JSON.stringify({ error: flow.error }), { status: 500 });
    }
    return new Response(JSON.stringify({ error: "the sign-in never finished" }), { status: 500 });
  },
  places: {
    "open-chats": { pending: "a chat on a ChatGPT model sending with the new sign-in from its next message (server/harness/pi/open.ts): a chat's turn to OpenAI's Codex endpoint, which the stand-in doesn't answer" },
    models: {
      seam: "POST /api/settings/accounts/openai/login → server/openai-login.ts (pi's openai-codex login stores the sign-in; afterChange) → the model menu: server/models.ts listModels, GET /api/models",
      arrange: async (env) => signedOutOfOpenAi(env),
      observe: (_h, env) => chatGptOffered(env),
      before: false,
      after: true,
    },
  },
  refusals: [
    {
      what: "a second Sign In while one waits for its code",
      send: async (env) => {
        rmSync(approveFile(env), { force: true });
        const first = await env.request(`${OPENAI}/login`, { method: "POST" });
        if (!first.ok) throw new Error(`the first sign-in didn't start: ${first.status} ${await first.text()}`);
        try {
          return await env.request(`${OPENAI}/login`, { method: "POST" });
        } finally {
          await env.request(`${OPENAI}/login`, { method: "DELETE" });
        }
      },
      error: "A sign-in is already in progress; finish or cancel it first",
    },
  ],
};
const OPENAI_SIGN_OUT: ActionBinding = {
  prepare: openAiStandIn,
  press: (env) => env.request(OPENAI, { method: "DELETE" }),
  places: {
    "open-chats": { pending: "a chat on a ChatGPT model stopping at its next message (server/openai-login.ts): a chat's turn to OpenAI's Codex endpoint, which the stand-in doesn't answer" },
    models: {
      seam: "DELETE /api/settings/accounts/openai → server/openai-login.ts signOut (pi's openai-codex logout; afterChange) → the model menu: server/models.ts listModels, GET /api/models",
      arrange: signedInToOpenAi,
      observe: (_h, env) => chatGptOffered(env),
      before: true,
      after: false,
    },
    mesh: {
      seam: "DELETE /api/settings/accounts/openai → pi's openai-codex logout rewrites auth.json → server/sync/logins.ts CredentialSync (its watch: a logout, tombstoned) → b's sync with this host through the peer listener's gate: whether b's auth.json holds the ChatGPT sign-in",
      // b, a device that gets sign-ins, takes this host's ChatGPT sign-in first (signed in here as pi's login leaves it).
      arrange: async (env) => {
        await meshWorld(env);
        await signedInToOpenAi(env);
        return (keysPeer ??= loginPeer());
      },
      observe: (dir, env) => bHoldsLogin(env, dir as string, "openai-codex"),
      before: true,
      after: false,
    },
  },
  refusals: [
    {
      what: "Sign Out while a sign-in waits for its code",
      send: async (env) => {
        rmSync(approveFile(env), { force: true });
        const flow = await env.request(`${OPENAI}/login`, { method: "POST" });
        if (!flow.ok) throw new Error(`the sign-in didn't start: ${flow.status} ${await flow.text()}`);
        try {
          return await env.request(OPENAI, { method: "DELETE" });
        } finally {
          await env.request(`${OPENAI}/login`, { method: "DELETE" });
        }
      },
      error: "A sign-in is in progress; finish or cancel it first",
    },
  ],
  // The screen's step: Sign Out shows src/lib/openai-login.ts's question, for the account as the tab reads it (GET
  // /api/settings/accounts/openai), above Cancel and Sign Out of OpenAI; only Sign Out of OpenAI sends the press.
  confirm: {
    seam: "src/lib/openai-login.ts signOutText (src/components/OpenAiAccount.tsx shows it) → DELETE /api/settings/accounts/openai on Sign Out of OpenAI",
    step: async (answer, env) => {
      const { signOutText } = await import("../../../src/lib/openai-login");
      const built = signOutText((await (await env.request(OPENAI)).json()) as Parameters<typeof signOutText>[0]);
      if (answer) {
        const res = await env.request(OPENAI, { method: "DELETE" });
        if (!res.ok) throw new Error(`Sign Out of OpenAI: ${res.status} ${await res.text()}`);
      }
      return { asked: built, sent: answer, built };
    },
  },
};

/**
 * Antigravity's Check Again (POST /api/settings/accounts/antigravity/check), with Settings → Experimental's Antigravity on
 * (written to its store, not saved through its route, whose save asks agy at once itself) and no answer from agy yet (no
 * catalog of its models): the model menu has none of Antigravity's models, and after the press, agy's own (the runner's
 * stand-in `agy`, which answers as signed in with four models). Proven in ANTIGRAVITY_CHECK, as the press runs agy.
 */
const ANTIGRAVITY_CHECK = "server/settings-proof/antigravity-check.integration.test.ts";
export const ANTIGRAVITY_CHECK_PLACE: EffectProof = {
  seam: "POST /api/settings/accounts/antigravity/check → server/antigravity/status.ts checkAntigravity (agy asked, its models brought in line): Antigravity's models in the model menu (GET /api/models)",
  arrange: async (env) => {
    const { SETTINGS } = await import("../../../shared/settings");
    const { writeKey } = await import("../store-io.test.helper");
    const on = SETTINGS["experimental.antigravity"];
    // The store is read only with its version (shared/settings/stores.ts `requires`).
    writeKey(env.files, on.store, "version", 1);
    writeKey(env.files, on.store, on.key, true);
    rmSync((await import("../../antigravity/catalog")).catalogFile(), { force: true });
  },
  observe: async (_h, env) => {
    const { ANTIGRAVITY_PROVIDER } = await import("../../../shared/antigravity");
    const menu = (await (await env.request("/api/models")).json()) as { provider: string; id: string }[];
    return menu.filter((m) => m.provider === ANTIGRAVITY_PROVIDER).map((m) => m.id).sort();
  },
  before: [],
  after: ["claude-sonnet-5-5", "gemini-4-carbon", "gemini-4-hydrogen", "gemini-4-neon"],
};
const ANTIGRAVITY_CHECK_BINDING: ActionBinding = {
  press: (env) => env.request("/api/settings/accounts/antigravity/check", { method: "POST" }),
  places: { models: { provenIn: ANTIGRAVITY_CHECK, by: "server/antigravity/status.ts" } },
};

/**
 * Remove Login of a login signed in (proven in CLAUDE_SIGN_IN): B, held here with a sign-in, is signed out in its own
 * directory (`claude auth logout`, the runner's stand-in, which names each login it signs out in FAKE_CLAUDE_LOGOUTS),
 * then gone with its directory.
 */
export const REMOVE_SIGNED_IN_PLACE: EffectProof = {
  seam: "DELETE /api/claude/accounts/:id → server/claude-accounts.ts remove, a login signed in: whether `claude auth logout` ran in its directory, whether Settings → Accounts lists it (GET /api/claude/accounts), and whether its directory is still there",
  arrange: async (env) => {
    const { thisDeviceId } = await import("../../../pi-config/extensions/claude-code/accounts");
    const logins = [LOGIN_A, LOGIN_B].map((id) => ({ id, addedAt: ADDED_AT[id]!, enabled: true, device: thisDeviceId(env.agentDir), identity: null }));
    writeFileSync(join(env.agentDir, "claude-accounts.json"), JSON.stringify({ version: 1, logins, devices: {} }));
    addedLogins(env, true);
    writeFileSync(join(env.agentDir, "claude-accounts", LOGIN_B, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "fake", refreshToken: "fake", expiresAt: Date.now() + 3_600_000 } }));
    writeFileSync(process.env.FAKE_CLAUDE_LOGOUTS!, "");
    removing = LOGIN_B;
  },
  observe: async (_h, env) => {
    const list = (await (await env.request("/api/claude/accounts")).json()) as { logins?: { id: string }[] };
    return {
      signedOut: readFileSync(process.env.FAKE_CLAUDE_LOGOUTS!, "utf8").split("\n").includes(LOGIN_B),
      listed: !!list.logins?.some((l) => l.id === LOGIN_B),
      directory: existsSync(join(env.agentDir, "claude-accounts", LOGIN_B)),
    };
  },
  before: { signedOut: false, listed: true, directory: true },
  after: { signedOut: true, listed: false, directory: false },
};

/** B the only login signed in (A listed, not signed in), to be removed: Remove Login signs it out first. */
async function onlyBSignedIn(env: ProofEnv): Promise<void> {
  const { thisDeviceId } = await import("../../../pi-config/extensions/claude-code/accounts");
  await onlyAUnsigned(env, [{ id: LOGIN_B, addedAt: ADDED_AT[LOGIN_B]!, enabled: true, device: thisDeviceId(env.agentDir), identity: null }]);
  mkdirSync(join(env.agentDir, "claude-accounts", LOGIN_B), { recursive: true });
  writeFileSync(join(env.agentDir, "claude-accounts", LOGIN_B, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "fake", refreshToken: "fake", expiresAt: Date.now() + 3_600_000 } }));
  removing = LOGIN_B;
}
/** Remove Login of the last login signed in, at the Connect an account card and at the built-in Claude profile. */
export const REMOVE_LAST_PLACES = {
  connected: { seam: `DELETE /api/claude/accounts/:id, the last login signed in → ${CARD_SEAM}`, arrange: onlyBSignedIn, observe: async (_h, env) => withUseOff(env, () => cardSignedIn(env)), before: SIGNED_IN, after: NOBODY },
  profile: { seam: `DELETE /api/claude/accounts/:id, the last login signed in → ${PROFILE_SEAM}`, arrange: onlyBSignedIn, observe: async (_h, env) => withUseOff(env, () => claudeProfileOffered(env)), before: SIGNED_IN, after: NOBODY },
  // With the mesh on: every login of this host's removed first (Remove Login, as the screen presses it), then one b
  // holds, new to the pool, is the only one this device could borrow.
  pooled: {
    seam: "DELETE /api/claude/accounts/:id, the last pooled login this device could borrow, nothing signed in here → server/account-setup.ts borrowable, as the Connect an account card reads it (GET /api/settings/accounts/setup claude.signedIn)",
    arrange: async (env) => {
      await meshWorld(env);
      const list = (await (await env.request("/api/claude/accounts")).json()) as { logins?: { id: string }[] };
      for (const l of list.logins ?? []) {
        if (l.id === OWN) continue;
        const res = await env.request(`/api/claude/accounts/${l.id}`, { method: "DELETE" });
        if (!res.ok) throw new Error(`removing ${l.id} first answered ${res.status}: ${await res.text()}`);
      }
      removing = await heldByB(env);
    },
    observe: async (_h, env) => cardSignedIn(env),
    before: true,
    after: false,
  },
} satisfies Record<string, EffectProof>;

export const ACCOUNTS_BINDINGS = { ...API_KEYS, ...TAB, ...CLAUDE_LOGINS, ...CLAUDE_ORDER, ...POOL_BINDINGS, "accounts.remove-key": REMOVE_KEY, "accounts.test-key": TEST_KEY, "accounts.clear-login": CLEAR_LOGIN, "accounts.remove-login": REMOVE_LOGIN, "accounts.add-login": ADD_LOGIN, "accounts.sign-in-again": SIGN_IN_AGAIN, "accounts.antigravity-check": ANTIGRAVITY_CHECK_BINDING, "accounts.return-login": RETURN_LOGIN, "accounts.take-back": TAKE_BACK, "accounts.openai-sign-in": OPENAI_SIGN_IN, "accounts.openai-sign-out": OPENAI_SIGN_OUT };
