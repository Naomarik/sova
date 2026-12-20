/**
 * Settings → Mesh's sync proofs' world: this host (the proof's app on its scratch agent dir) with one peer listed in
 * peers.json, "b", and that peer played by real sync code of its own (server/sync/docs.ts DocSync, logins.ts
 * CredentialSync) on scratch folders of its own, made fresh for each exchange so it holds nothing from the one before.
 * Every call b makes reaches this host as a paired peer's does: through the peer listener's own gate (PeerGate, with
 * the runtime's peerByNode and grants) fed in-process connections, stating the peer's wire numbers as peerFetch does,
 * to the app's real /api/peer/* routes. This host's own calls to b (its sync rounds, hello probes) go over the test
 * wire to an address that answers only its hello. Nothing listens on a port and nothing is spawned. Test code only.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProofEnv } from "../engine.test.helper";
import { json, proofApp } from "../harness.test.helper";

/** Where this host dials b (the test wire answers it; a loopback address needs no Tailscale to verify). */
const B_URL = "http://127.0.0.1:47033";
export const B = { id: "b", label: "B", nodeId: "nB", name: "127.0.0.1", url: B_URL };

/** This host's own documents and logins, in place before its mesh starts (so its sync records them at start). */
export const OURS = {
  /** A settings document (the mode defaults), this host's only. */
  settingsDoc: { key: "settings:sova/defaults.json", file: (env: ProofEnv) => join(env.files.stateDir, "defaults.json"), text: JSON.stringify({ proof: "sent from this host" }) },
  /** A theme this host has. */
  themeDoc: { key: "themes:proof-a.json", file: (env: ProofEnv) => join(env.files.stateDir, "themes", "proof-a.json"), text: JSON.stringify({ name: "Proof A" }) },
  /** An API key in pi's auth.json, and a subscription sign-in. */
  apiKey: { provider: "proofkeya", value: "ka-secret" },
  oauth: { provider: "proofsuba" },
  /** An installed extension, published to peers. */
  extension: { id: "proof-ext-a", title: "Proof A" },
};

interface Gate {
  call(method: string, path: string, body?: string, headers?: Record<string, string>): Promise<{ status: number; body: string }>;
}
let built: Promise<Gate> | null = null;
let headers: Record<string, string> = {};

/**
 * The world: built once (this host's things in place, b's address answered, b's door to this host), and b listed in
 * peers.json at each call, as the Mesh page lists a peer (PUT /api/mesh/peers): each setting's proof starts again from
 * peers.json as it was before it (the engine restores the store), so each binding's prepare lists b again.
 */
export async function meshWorld(env: ProofEnv): Promise<Gate> {
  const gate = await (built ??= build(env));
  const res = await env.request("/api/mesh/peers", json("PUT", { peers: [B] }));
  if (!res.ok) throw new Error(`listing b answered ${res.status}: ${await res.text()}`);
  return gate;
}

async function build(env: ProofEnv): Promise<Gate> {
  for (const d of [OURS.settingsDoc, OURS.themeDoc]) {
    mkdirSync(join(d.file(env), ".."), { recursive: true });
    writeFileSync(d.file(env), d.text);
  }
  const far = Date.now() + 365 * 86_400_000;
  writeFileSync(
    join(env.agentDir, "auth.json"),
    JSON.stringify({
      [OURS.apiKey.provider]: { type: "api_key", key: OURS.apiKey.value },
      [OURS.oauth.provider]: { type: "oauth", access: "sa-access", refresh: "sa-refresh", expires: far },
    }),
  );
  const { extensionsFile } = await import("../../extensions");
  writeFileSync(extensionsFile(), JSON.stringify({ version: 1, extensions: [OURS.extension] }));

  const { setIdentity } = await import("../../mesh/localapi");
  setIdentity({
    status: async () => ({ backendState: "Running", self: { nodeId: "nA", name: "a.lab", hostName: "a", os: "linux", online: true, tags: [], login: "me", addresses: ["127.0.0.1"] }, peers: [] }),
    whois: async () => null,
  } as never);
  // The mesh's link transfers probe tar when it starts: answered here, so nothing runs.
  (await import("../../mesh/links-transfer")).setTarAvailableForTest(true);
  const { ownProtocol } = await import("../../mesh/hello");
  const { fakeWire } = await import("../../mesh/peer-wire-test-fixtures");
  fakeWire().serve(B_URL, (req) =>
    new URL(req.url).pathname === "/api/peer/hello"
      ? Response.json({ mesh: 1, id: B.id, label: B.label, hostname: "b", version: "0", protocol: ownProtocol(), pi: "x", now: Date.now() })
      : Response.json({ error: "Not found" }, { status: 404 }),
  );
  const { COMPOSER_HEADER, PEER_AREA_HEADER, WIRE_AREAS } = await import("../../../shared/wire-areas");
  headers = { [COMPOSER_HEADER]: String(WIRE_AREAS.composer), [PEER_AREA_HEADER]: String(WIRE_AREAS.peer) };
  const { inProcessPeerGate } = await import("../../mesh/peer-gate-test-fixtures");
  const { peerByNode } = await import("../../mesh/index");
  const { allows } = await import("../../mesh/access");
  const app = proofApp();
  return inProcessPeerGate({ fetch: (req, e) => app.fetch(req, e), upgrade: (_req, socket) => socket.destroy(), allows: (p, need) => allows(p.nodeId, need) }, () => peerByNode(B.nodeId));
}

/** b's call to this host, as its sync's peer client sends it: a JSON answer, or a throw for anything else. */
async function fromB<T>(env: ProofEnv, method: string, path: string, body?: unknown): Promise<T> {
  const gate = await (built ??= build(env));
  const res = await gate.call(method, path, body === undefined ? undefined : JSON.stringify(body), headers);
  if (res.status !== 200) throw new Error(`${path.split("?")[0]}: HTTP ${res.status}`);
  return JSON.parse(res.body) as T;
}

/**
 * b's call to this host stating the host-to-host number after this host's own (as a peer one release ahead sends it),
 * through the peer listener's gate: the refusal's words (409), or a throw for any other answer.
 */
export async function newerPeerRefused(env: ProofEnv, method: string, path: string, body?: unknown): Promise<string> {
  const gate = await (built ??= build(env));
  const { PEER_AREA_HEADER, WIRE_AREAS } = await import("../../../shared/wire-areas");
  const res = await gate.call(method, path, body === undefined ? undefined : JSON.stringify(body), { ...headers, [PEER_AREA_HEADER]: String(WIRE_AREAS.peer + 1) });
  if (res.status !== 409) throw new Error(`${path}: a call on a newer number answered ${res.status}: ${res.body.slice(0, 200)}`);
  return (JSON.parse(res.body) as { error: string }).error;
}

/** b's call to this host as a peer's own client sends it, for a place that answers b (a JSON answer, or a throw). */
export const fromBPeer = <T>(env: ProofEnv, method: string, path: string, body?: unknown): Promise<T> => fromB<T>(env, method, path, body);

/** b's call to this host through the peer listener's gate, its answer whatever its status (a refusal is an answer here). */
export async function bAsks(env: ProofEnv, method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const gate = await (built ??= build(env));
  const res = await gate.call(method, path, body === undefined ? undefined : JSON.stringify(body), headers);
  let parsed: unknown = res.body;
  try {
    parsed = JSON.parse(res.body);
  } catch {
    // Not JSON: the text as it came.
  }
  return { status: res.status, body: parsed };
}

let linked = 0;
/**
 * The name the Links list gives this host's member of a link (GET /api/mesh/links, as the page lists links): b hands
 * this host its copy of a link between a session here and one of b's, as a link's maker sends it (POST /api/peer/links
 * through the peer listener's gate), ended (so no session needs to run here for it), new each time.
 */
export async function linkMemberName(env: ProofEnv): Promise<string | null> {
  const id = `lk_${(0xb0000000 + ++linked).toString(16).padStart(16, "0")}`;
  const link = { id, createdAt: Date.now(), createdBy: B.nodeId, endedAt: Date.now(), members: [{ nodeId: "nA", sessionId: `proof-a-${linked}`, path: "/proof/a.jsonl" }, { nodeId: B.nodeId, sessionId: `proof-b-${linked}`, path: "/proof/b.jsonl" }] };
  await fromB(env, "POST", "/api/peer/links", { link, you: "nA" });
  const res = await env.request("/api/mesh/links?brief=1");
  if (!res.ok) throw new Error(`the links list answered ${res.status}: ${await res.text()}`);
  const got = ((await res.json()) as { links: { link: { id: string }; members: { self?: boolean; hostLabel: string }[] }[] }).links.find((l) => l.link.id === id);
  if (!got) throw new Error(`the links list doesn't list ${id}`);
  return got.members.find((m) => m.self)?.hostLabel ?? null;
}

let fresh = 0;
/** A folder of b's own, new for each exchange. */
const bDir = (): string => {
  const d = mkdtempSync(join(tmpdir(), `sova-proof-peer-b${++fresh}-`));
  mkdirSync(join(d, "sova", "themes"), { recursive: true });
  return d;
};
const readOr = (file: string): string | null => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

/**
 * One exchange of documents (settings and themes) with this host, run by b: b, new, holds a settings document and a
 * theme of its own (a model policy, a theme of its name, each newer than anything this host has from it), and syncs
 * with this host as a peer's DocSync does. What came of it: whether b now holds this host's settings document and
 * theme (sent), and whether this host now holds b's (taken).
 */
export async function docExchange(env: ProofEnv): Promise<{ settings: { sent: boolean; taken: boolean }; themes: { sent: boolean; taken: boolean } }> {
  const { DocSync } = await import("../../sync/docs");
  const dir = bDir();
  const policy = JSON.stringify({ version: 1, disabledModels: [`proof/from-b-${fresh}`] });
  const theme = JSON.stringify({ name: `Proof B ${fresh}` });
  writeFileSync(join(dir, "model-policy.json"), policy);
  writeFileSync(join(dir, "sova", "themes", "proof-b.json"), theme);
  const b = new DocSync({ hostId: B.id, agentDir: dir, stateDir: join(dir, "sova"), sidecarPath: join(dir, "sova", "doc-sync.json"), log: () => {} });
  await b.syncWith({
    id: "a",
    manifest: () => fromB(env, "GET", "/api/peer/sync/manifest"),
    doc: (key) => fromB(env, "GET", `/api/peer/sync/doc?key=${encodeURIComponent(key)}`),
    push: (body) => fromB(env, "POST", "/api/peer/sync/push", body),
  });
  const state = b.peers().a;
  if (state?.state !== "ok") throw new Error(`b's exchange with this host: ${JSON.stringify(state)}`);
  return {
    settings: { sent: readOr(join(dir, "sova", "defaults.json")) === OURS.settingsDoc.text, taken: readOr(join(env.agentDir, "model-policy.json")) === policy },
    themes: { sent: readOr(join(dir, "sova", "themes", "proof-a.json")) === OURS.themeDoc.text, taken: readOr(join(env.files.stateDir, "themes", "proof-b.json")) === theme },
  };
}

/**
 * One exchange of logins with this host, run by b: b, new, holds an API key and a subscription sign-in of its own (for
 * providers this host has never held) in
 * pi's auth.json and syncs with this host as a peer's CredentialSync does. What came of it, per kind: whether b now
 * holds this host's (sent), and whether this host's auth.json now holds b's (taken).
 */
export async function loginExchange(env: ProofEnv): Promise<{ keys: { sent: boolean; taken: boolean }; subscriptions: { sent: boolean; taken: boolean } }> {
  const { CredentialSync } = await import("../../sync/logins");
  const { PiAuthStore } = await import("../../sync/logins-stores");
  const dir = bDir();
  // Providers this host has never held (one already taken from an earlier b, with another value, would be two
  // different logins from before syncing: a conflict this host leaves to the operator).
  const keyB = { provider: `proofkeyb${fresh}`, value: `kb-${fresh}` };
  const subB = { provider: `proofsubb${fresh}`, access: `sb-${fresh}` };
  const auth = join(dir, "auth.json");
  writeFileSync(auth, JSON.stringify({ [keyB.provider]: { type: "api_key", key: keyB.value }, [subB.provider]: { type: "oauth", access: subB.access, refresh: "sb-refresh", expires: Date.now() + 365 * 86_400_000 } }));
  const b = new CredentialSync({ hostId: B.id, stores: [new PiAuthStore(auth)], sidecarPath: join(dir, "login-sync.json"), log: () => {} });
  await b.start();
  try {
    const state = await b.syncWith({
      id: "a",
      manifest: () => fromB(env, "GET", "/api/peer/credentials/manifest"),
      entry: (key) => fromB(env, "GET", `/api/peer/credentials/entry?key=${encodeURIComponent(key)}`),
      push: (body) => fromB(env, "POST", "/api/peer/credentials/push", body),
    });
    if (state.state !== "ok") throw new Error(`b's exchange with this host: ${JSON.stringify(state)}`);
  } finally {
    b.stop();
  }
  const theirs = JSON.parse(readOr(auth) ?? "{}") as Record<string, { key?: string; access?: string }>;
  const ours = JSON.parse(readOr(join(env.agentDir, "auth.json")) ?? "{}") as Record<string, { key?: string; access?: string }>;
  return {
    keys: { sent: theirs[OURS.apiKey.provider]?.key === OURS.apiKey.value, taken: ours[keyB.provider]?.key === keyB.value },
    subscriptions: { sent: theirs[OURS.oauth.provider]?.access === "sa-access", taken: ours[subB.provider]?.access === subB.access },
  };
}

/** A b of its own that gets logins, kept across looks (its folder is the handle), holding none yet. */
export function loginPeer(): string {
  const dir = bDir();
  writeFileSync(join(dir, "auth.json"), "{}");
  return dir;
}

/**
 * b (`dir`, from loginPeer) syncs logins with this host as a peer's CredentialSync does, once this host's own login sync
 * has caught up with its auth.json for `provider` (its watch reads the file after a pause: the manifest b is answered
 * lists the login while the file holds it, and only its logout once it doesn't); then, whether b's auth.json holds it.
 * A login this host holds reaches b; a logout here, synced, takes it from b.
 */
export async function bHoldsLogin(env: ProofEnv, dir: string, provider: string): Promise<boolean> {
  return (await bLogin(env, dir, provider)) !== null;
}

/** b's sync instance per login peer folder: started once and synced again at each look (its sidecar and records shared). */
const bSyncs = new Map<string, { sync: import("../../sync/logins").CredentialSync }>();

/** bHoldsLogin's sync, answering b's entry for `provider` after it (its auth.json's), or null. */
export async function bLogin(env: ProofEnv, dir: string, provider: string): Promise<Record<string, unknown> | null> {
  const { CredentialSync } = await import("../../sync/logins");
  const { PiAuthStore } = await import("../../sync/logins-stores");
  const { admissible } = await import("../../sync/logins-merge");
  const { classifyPiEntry } = await import("../../sync/logins-stores");
  type Rec = { meta?: Parameters<typeof admissible>[0]; tombstone?: Parameters<typeof admissible>[1] };
  const key = `pi:${provider}`;
  for (const until = Date.now() + 5_000; ; await new Promise((r) => setTimeout(r, 10))) {
    const rec = (await fromB<{ entries: Record<string, Rec> }>(env, "GET", "/api/peer/credentials/manifest")).entries[key];
    const here = (JSON.parse(readOr(join(env.agentDir, "auth.json")) ?? "{}") as Record<string, Record<string, unknown>>)[provider];
    // The entry the file holds now, as this host's sync reads it (its fingerprint), or none.
    const entry = here && classifyPiEntry(here);
    const caughtUp = entry ? rec?.meta?.fingerprint === entry.fingerprint && admissible(rec.meta, rec.tombstone) : !rec?.meta;
    if (caughtUp) break;
    if (Date.now() > until) throw new Error(`this host's login sync never caught up with its auth.json for ${key}: ${JSON.stringify(rec)}`);
  }
  const auth = join(dir, "auth.json");
  let b = bSyncs.get(dir)?.sync;
  if (!b) {
    b = new CredentialSync({ hostId: B.id, stores: [new PiAuthStore(auth)], sidecarPath: join(dir, "login-sync.json"), log: () => {} });
    await b.start();
    bSyncs.set(dir, { sync: b });
  }
  const state = await b.syncWith({
    id: "a",
    manifest: () => fromB(env, "GET", "/api/peer/credentials/manifest"),
    entry: (k) => fromB(env, "GET", `/api/peer/credentials/entry?key=${encodeURIComponent(k)}`),
    push: (body) => fromB(env, "POST", "/api/peer/credentials/push", body),
  });
  if (state.state !== "ok") throw new Error(`b's exchange with this host: ${JSON.stringify(state)}`);
  return (JSON.parse(readOr(auth) ?? "{}") as Record<string, Record<string, unknown>>)[provider] ?? null;
}

/**
 * The installed extensions' listing with b: what b is told when it asks this host for its list (sent: this host's
 * extension in it), and, once b has sent its own list as a peer's ExtensionSync notifies, whether Settings →
 * Extensions lists b's extension among the other computers' (GET /api/extensions/installed, its `others`) (taken).
 */
export async function extensionExchange(env: ProofEnv): Promise<{ sent: boolean; taken: boolean }> {
  const id = `proof-ext-b${++fresh}`;
  const list = await fromB<{ entries: { id: string }[] }>(env, "GET", "/api/peer/sync/extensions");
  // Off, this host may refuse the list outright or take it and list nothing: either way it is not taken.
  const gate = await (built ??= build(env));
  await gate.call("POST", "/api/peer/sync/extensions", JSON.stringify({ hostId: B.id, now: Date.now(), entries: [{ id, title: `Proof B ${fresh}` }] }), headers);
  const res = await env.request("/api/extensions/installed");
  if (!res.ok) throw new Error(`Settings → Extensions' list answered ${res.status}`);
  const others = ((await res.json()) as { others: { id: string; from: string }[] }).others;
  return { sent: list.entries.some((e) => e.id === OURS.extension.id), taken: others.some((o) => o.id === id) };
}

let returned = 0;
/**
 * b gives a Claude login back to this host as the pool's keeper, as a holder's give-back sends it (POST
 * /api/peer/claude-pool/return through the peer listener's gate), this host made the keeper first as Settings →
 * Accounts makes it (PUT /api/claude/pool/keeper). Each time a login new to the pool, so nothing from before decides it:
 * whether this host took it, or refused it as a device that holds no subscription login.
 */
export async function poolReturn(env: ProofEnv): Promise<"taken" | "refused"> {
  const self = (await import("../../mesh/index")).meshSelf().id;
  const keeper = await env.request("/api/claude/pool/keeper", json("PUT", { device: self }));
  if (!keeper.ok) throw new Error(`making this host the keeper answered ${keeper.status}: ${await keeper.text()}`);
  const id = `l-${(0xb0000000 + ++returned).toString(16)}`;
  const files = { credentials: JSON.stringify({ claudeAiOauth: { accessToken: `b-access-${returned}` } }), claudeJson: { oauthAccount: { emailAddress: `b${returned}@proof.example` } } };
  const r = await fromB<{ ok?: true; refused?: string }>(env, "POST", "/api/peer/claude-pool/return", { id, seq: 1, files, standing: null, identity: null, addedAt: Date.now() });
  if (r.ok) return "taken";
  if (r.refused === "this device holds no subscription login") return "refused";
  throw new Error(`the give-back was refused otherwise: ${r.refused}`);
}

/** The pool's logins as Settings → Accounts lists them (GET /api/claude/accounts, its `pool`). */
async function poolView(env: ProofEnv): Promise<import("../../../shared/protocol").ClaudePoolInfo> {
  const res = await env.request("/api/claude/accounts");
  if (!res.ok) throw new Error(`the accounts list answered ${res.status}`);
  const pool = ((await res.json()) as { pool?: import("../../../shared/protocol").ClaudePoolInfo }).pool;
  if (!pool) throw new Error("the accounts list has no pool: the mesh's pool agent isn't running");
  return pool;
}

/**
 * One pass of this host's pool agent that is ours: wait for a pass already running (the agent's own timer, or a route
 * that started one) to end, then run one, so what it did is done when this returns. `ticking` is read only to wait.
 */
async function ownTick(): Promise<void> {
  const agent = (await import("../../claude-pool")).poolAgent();
  if (!agent) throw new Error("the mesh's pool agent isn't running");
  const busy = agent as unknown as { ticking: boolean };
  while (busy.ticking) await new Promise((r) => setTimeout(r, 5));
  await agent.tick();
}

/**
 * This host as the pool's keeper borrows for itself, as its Claude processes and its pins ask it to (server/claude-pool/
 * agent.ts borrow, takePinned). b gives two logins new to the pool back first (kept here free while this host may hold
 * one), then: (1) a Claude process here asks for one of the free logins by name, writing its want as
 * pi-config/extensions/claude-code/accounts.ts writes one (its `only` names it, so a login held here from before doesn't
 * answer it), and one pass of the agent serves the wants; (2) another free login is pinned to this host as Settings →
 * Accounts pins it (PATCH /api/claude/pool/:id {pin}), one pass takes what is pinned here, and the pin is cleared after.
 * Whether each ended up held here.
 */
export async function poolBorrows(env: ProofEnv): Promise<{ wantServed: boolean; pinTaken: boolean }> {
  await poolReturn(env);
  await poolReturn(env);
  const self = (await import("../../mesh/index")).meshSelf().id;
  const free = (await poolView(env)).logins.filter((l) => l.enabled && l.holder.free && l.holder.device === self && !l.pin).map((l) => l.id);
  if (free.length < 2) throw new Error(`the keeper keeps ${free.length} free logins, and the proof needs two`);
  const [wanted, pinned] = free as [string, string];
  const heldHere = async (id: string) => (await poolView(env)).logins.some((l) => l.id === id && !l.holder.free && l.holder.device === self);

  const { wantsDir } = await import("../../../pi-config/extensions/claude-code/accounts");
  const dir = wantsDir(env.agentDir);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${process.pid}-proof${++returned}.json`), JSON.stringify({ v: 1, at: Date.now(), pid: process.pid, only: wanted }));
  await ownTick();
  const wantServed = await heldHere(wanted);

  const pin = await env.request(`/api/claude/pool/${pinned}`, json("PATCH", { pin: self }));
  if (!pin.ok) throw new Error(`pinning ${pinned} here answered ${pin.status}: ${await pin.text()}`);
  await ownTick();
  const pinTaken = await heldHere(pinned);
  const unpin = await env.request(`/api/claude/pool/${pinned}`, json("PATCH", { pin: null }));
  if (!unpin.ok) throw new Error(`clearing the pin answered ${unpin.status}: ${await unpin.text()}`);
  return { wantServed, pinTaken };
}
