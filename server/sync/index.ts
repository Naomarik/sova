import { setSettingsSpreadProbe } from "./spreads";
import { join } from "node:path";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { MeshLoginEntry, MeshLogins, SyncCategory, SyncStatus } from "../../shared/protocol";
import type { MeshApi } from "../mesh";
import type { MeshCap } from "../../shared/mesh-access";
import { agentRoot, stateRoot } from "../state-root";
import { loginKindsPin, parseEntryKey, type EntryKey, type LoginKinds } from "./logins-merge";
import { ClaudeCredentialStore, PiAuthStore, piRefresher, type CredentialStore } from "./logins-stores";
import { CredentialSync, type CredentialStatusEntry, type CredentialEntryReply, type CredentialManifest, type CredentialPushReply, type SyncPeer } from "./logins";
import { DocSync, type DocManifest, type DocPeer, type DocPushReply, type DocReply } from "./docs";
import { ExtensionSync, type ExtensionList, type ExtensionPeer } from "./extensions";
import { extensionsFile, listedIds, publishedExtensions, setPeerExtensions, setPeersOfExtensions, validateExtension } from "../extensions";
import { piAuthPath } from "../harness/pi/sign-in";
import { answerDenied, sharesLogin, sharesWith } from "../mesh/access";
import { peerAreaGate } from "../wire-gate";

/**
 * Host-to-host sync, mounted on the mesh. While the mesh is OFF nothing here exists beyond the
 * route handlers (which the peer gate makes unreachable): no service, no watcher, no timer, no
 * read of any store. The service is built on the mesh's start hook and dropped on its stop hook.
 *
 * Peer routes (peer listener only, never through the /peer/<id> browser proxy):
 *   GET  /api/peer/credentials/manifest
 *   GET  /api/peer/credentials/entry?key=<store>:<provider>
 *   POST /api/peer/credentials/push
 *   GET  /api/peer/sync/manifest            settings + themes
 *   GET  /api/peer/sync/doc?key=<key>
 *   POST /api/peer/sync/push
 *   GET  /api/peer/sync/extensions          this host's own extensions.json entries
 *   POST /api/peer/sync/extensions          a peer's list, pushed when its manifest changes
 *
 * Browser routes (main listener only; 404 while OFF and to any peer-listener caller):
 *   GET  /api/mesh/logins                   each login's standing here, never a secret
 *   POST /api/mesh/logins/claim {key}       keep this host's login for that key everywhere
 */

const PEER_CALL_TIMEOUT_MS = 5_000;
/** Watchers catch local edits and onPeerUp catches returns; this catches everything else. */
const RECONCILE_MS = 5 * 60_000;

/**
 * Claude Code's own store (`~/.claude`) is no longer synced (§mesh.sync/logins): each device keeps
 * its own as its last resort, and added Claude logins move one device at a time through the pool
 * (server/claude-pool/), never through this replicate-to-every-host sync. The store class stays
 * for its tests; production mounts pi's `auth.json` only.
 */
export const claudeSyncDir = (): string | null => null;

/** Any request on the peer listener, verified or proxied through it: never a browser route. */
const onPeerListener = (c: Context): boolean => !!(c.env as { meshPeer?: unknown } | undefined)?.meshPeer;

/** A request that came through a browser proxy hop (ours sets X-Forwarded-Host) is never a peer call. */
const peerCaller = (mesh: MeshApi, c: Context): string | null =>
  c.req.header("x-forwarded-host") ? null : (mesh.requestPeer(c)?.id ?? null);

/** The start of a sync error that is a peer's grant, not a failure: that peer keeps the category
    from this host (§mesh.peers/grants). Status lines count it neither as reached nor as failed. */
export const DENIED_ERROR = "denied by peer";

function peerCall(mesh: MeshApi, id: string, caps: MeshCap[]) {
  return async <T>(path: string, init?: RequestInit): Promise<T> => {
    // Neither pushed to, pulled from nor merged with until the hosts match (§mesh.sync/categories).
    const why = await mesh.updateNeeded(id);
    if (why) throw new Error(why);
    const res = await mesh.peerFetch(id, path, { ...init, signal: AbortSignal.timeout(PEER_CALL_TIMEOUT_MS) });
    const denied = caps.map((cap) => answerDenied(mesh, id, cap, res)).some(Boolean);
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(denied ? `${DENIED_ERROR}: ${path.split("?")[0]}` : `${path.split("?")[0]}: HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  };
}

const postJson = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

function httpDocPeer(mesh: MeshApi, id: string): DocPeer {
  // Settings and themes share one exchange: a peer denies it only when it keeps both from this host.
  const call = peerCall(mesh, id, ["sync.settings", "sync.themes"]);
  return {
    id,
    manifest: () => call<DocManifest>("/api/peer/sync/manifest"),
    doc: (key) => call<DocReply>(`/api/peer/sync/doc?key=${encodeURIComponent(key)}`),
    push: (body) => call<DocPushReply>("/api/peer/sync/push", postJson(body)),
  };
}

function httpExtensionPeer(mesh: MeshApi, id: string): ExtensionPeer {
  const call = peerCall(mesh, id, ["sync.extensions"]);
  return {
    id,
    extensions: () => call<ExtensionList>("/api/peer/sync/extensions"),
    notify: async (list) => void (await call<{ ok: true }>("/api/peer/sync/extensions", postJson(list))),
  };
}

function httpPeer(mesh: MeshApi, id: string): SyncPeer {
  const call = peerCall(mesh, id, ["sync.logins"]);
  return {
    id,
    manifest: () => call<CredentialManifest>("/api/peer/credentials/manifest"),
    entry: (key: EntryKey) => call<CredentialEntryReply>(`/api/peer/credentials/entry?key=${encodeURIComponent(key)}`),
    push: (body) => call<CredentialPushReply>("/api/peer/credentials/push", postJson(body)),
  };
}

export interface SyncRuntime {
  credentials: CredentialSync | null;
  docs: DocSync | null;
  extensions: ExtensionSync | null;
}

/**
 * Test knob: SOVA_SYNC_SETTLE_MS shortens the debounce on store changes and onward sync (a few ms in a proof
 * that saves and reads back through a peer); unset, the real 500 ms.
 */
function settleMs(env: NodeJS.ProcessEnv = process.env): number | undefined {
  const n = Number(env.SOVA_SYNC_SETTLE_MS);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

/** Where this host's stores live; read at mesh start. Tests pass scratch paths. */
export interface SyncPaths {
  agentDir: () => string;
  stateDir: () => string;
  claudeDir: () => string | null;
}
const defaultPaths: SyncPaths = { agentDir: agentRoot, stateDir: stateRoot, claudeDir: () => claudeSyncDir() };

/** Mount the sync routes and hooks. Call after meshRoutes(app) (its /api/peer/* gate runs first). */
export function mountSync(app: Hono, mesh: MeshApi, paths: SyncPaths = defaultPaths): SyncRuntime {
  const rt: SyncRuntime = { credentials: null, docs: null, extensions: null };
  const loginsOn = () => mesh.settings().sync.logins;
  const loginKinds = (): LoginKinds => loginKindsPin() ?? (mesh.settings().loginKinds === "api-keys" ? "api-keys" : "all");
  const categoryOn = (c: SyncCategory) => mesh.settings().sync[c];
  // This host's grant to each peer (§mesh.peers/grants): who each exchange runs with at all, and
  // within it, which logins and which document categories. Without mesh-access.json, everyone and everything.
  setSettingsSpreadProbe(() => categoryOn("settings") && mesh.peers().some((p) => sharesWith(mesh, p.id, "sync.settings")));
  const loginPeers = () => mesh.peers().filter((p) => sharesWith(mesh, p.id, "sync.logins"));
  const docPeers = () => mesh.peers().filter((p) => sharesWith(mesh, p.id, "sync.settings") || sharesWith(mesh, p.id, "sync.themes"));
  const extensionPeers = () => mesh.peers().filter((p) => sharesWith(mesh, p.id, "sync.extensions"));
  let reconcile: NodeJS.Timeout | undefined;
  const syncEverything = () => {
    void rt.credentials?.syncAll().catch((err) => console.error("[sync] logins:", err));
    void rt.docs?.syncAll().catch((err) => console.error("[sync] settings/themes:", err));
    void rt.extensions?.syncAll().catch((err) => console.error("[sync] extensions:", err));
  };

  const start = () => {
    if (rt.credentials) return;
    const authPath = piAuthPath(paths.agentDir());
    const stores: CredentialStore[] = [new PiAuthStore(authPath)];
    const claudeDir = paths.claudeDir();
    if (claudeDir) stores.push(new ClaudeCredentialStore(claudeDir));
    const sync = new CredentialSync({
      hostId: mesh.self().id,
      stores,
      sidecarPath: join(paths.stateDir(), "login-sync.json"),
      peers: () => loginPeers().map((p) => httpPeer(mesh, p.id)),
      refreshers: { pi: piRefresher(authPath) },
      enabled: loginsOn,
      loginKinds,
      shares: (peerId, key) => sharesWith(mesh, peerId, "sync.logins") && sharesLogin(mesh, peerId, key),
      ...(settleMs() ? { debounceMs: settleMs() } : {}),
    });
    rt.credentials = sync;
    void sync
      .start()
      .then(() => sync.syncAll())
      .catch((err) => console.error("[sync] credentials start failed:", err));

    const docs = new DocSync({
      hostId: mesh.self().id,
      agentDir: paths.agentDir(),
      stateDir: paths.stateDir(),
      sidecarPath: join(paths.stateDir(), "doc-sync.json"),
      peers: () => docPeers().map((p) => httpDocPeer(mesh, p.id)),
      // A kept copy names the device whose copy replaced it as this host's Mesh page does.
      deviceName: (id) => mesh.peers().find((p) => p.id === id)?.label ?? (id === mesh.self().id ? mesh.self().label : undefined),
      categoryEnabled: categoryOn,
      shares: (peerId, c) => sharesWith(mesh, peerId, c === "settings" ? "sync.settings" : "sync.themes"),
      allows: (peerId, cap) => sharesWith(mesh, peerId, cap),
    });
    rt.docs = docs;
    void docs
      .start()
      .then(() => docs.syncAll())
      .catch((err) => console.error("[sync] settings/themes start failed:", err));

    const extensions = new ExtensionSync({
      hostId: mesh.self().id,
      file: join(paths.stateDir(), "mesh-extensions.json"),
      local: publishedExtensions,
      listedIds,
      validate: validateExtension,
      peers: () => extensionPeers().map((p) => httpExtensionPeer(mesh, p.id)),
      // A peer this host doesn't share extensions with has none listed here either.
      peerIds: () => extensionPeers().map((p) => p.id),
      enabled: () => categoryOn("extensions"),
    });
    rt.extensions = extensions;
    setPeerExtensions(() => extensions.peerEntries());
    extensions.start(extensionsFile());
    setPeersOfExtensions(() => void extensions.notifyAll());
    void extensions.syncAll().catch((err) => console.error("[sync] extensions start failed:", err));

    reconcile = setInterval(syncEverything, RECONCILE_MS);
    reconcile.unref?.();
  };
  const stop = () => {
    clearInterval(reconcile);
    reconcile = undefined;
    rt.credentials?.stop();
    rt.credentials = null;
    rt.docs?.stop();
    rt.docs = null;
    setPeerExtensions(null);
    rt.extensions?.stop();
    rt.extensions = null;
  };
  mesh.onMeshStart(start);
  mesh.onMeshStop(stop);
  // What a peer on another host-to-host number sends anyway stops at each route, pulls included.
  const sameArea = peerAreaGate(() => mesh.self().label);
  mesh.onPeerUp((id) => {
    if (!mesh.peers().some((p) => p.id === id)) return;
    if (rt.credentials && loginPeers().some((p) => p.id === id)) void rt.credentials.syncWith(httpPeer(mesh, id));
    if (rt.docs && docPeers().some((p) => p.id === id)) void rt.docs.syncWith(httpDocPeer(mesh, id));
    if (rt.extensions && extensionPeers().some((p) => p.id === id)) void rt.extensions.syncWith(httpExtensionPeer(mesh, id));
  });
  // The logins the Mesh page's per-login switches list: what this host syncs, never a secret.
  mesh.onAccessLogins?.(() =>
    (rt.credentials?.status().entries ?? [])
      .filter((e) => e.store === "pi")
      .map((e) => ({ key: e.key, provider: e.provider, ...(e.kind ? { kind: e.kind } : {}) })),
  );
  // A switch turned back on takes effect at once (off is read at every entry point anyway).
  mesh.onSettingsChange(() => {
    rt.docs?.observe();
    rt.credentials?.kindsChanged();
    syncEverything();
  });
  mesh.onSyncStatus(() => [
    loginStatus(rt.credentials, loginsOn()),
    docStatus("settings", rt.docs, categoryOn("settings")),
    docStatus("themes", rt.docs, categoryOn("themes")),
    extensionStatus(rt.extensions, categoryOn("extensions")),
  ]);

  const notFound = (c: Context) => c.json({ error: "Not found" }, 404);
  app.get("/api/peer/credentials/manifest", sameArea, (c) => {
    const from = peerCaller(mesh, c);
    if (!from || !rt.credentials) return notFound(c);
    return c.json(rt.credentials.manifest(from));
  });
  app.get("/api/peer/credentials/entry", sameArea, async (c) => {
    const from = peerCaller(mesh, c);
    if (!from || !rt.credentials) return notFound(c);
    const got = await rt.credentials.entry(c.req.query("key") ?? "", from);
    return got ? c.json(got) : notFound(c);
  });
  app.post("/api/peer/credentials/push", sameArea, bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ error: "Too large" }, 413) }), async (c) => {
    const from = peerCaller(mesh, c);
    if (!from || !rt.credentials) return notFound(c);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON" }, 400);
    }
    return c.json(await rt.credentials.receivePush(from, body));
  });
  app.get("/api/mesh/logins", (c) => {
    if (onPeerListener(c) || !rt.credentials) return notFound(c);
    return c.json({ entries: rt.credentials.status().entries.map(browserLogin) } satisfies MeshLogins);
  });
  app.post("/api/mesh/logins/claim", bodyLimit({ maxSize: 4 * 1024, onError: (c) => c.json({ error: "Too large" }, 413) }), async (c) => {
    const sync = rt.credentials;
    if (onPeerListener(c) || !sync) return notFound(c);
    let key: unknown;
    try {
      key = ((await c.req.json()) as { key?: unknown } | null)?.key;
    } catch {
      return c.json({ error: "Expected JSON" }, 400);
    }
    if (typeof key !== "string" || !parseEntryKey(key)) return c.json({ error: "Unknown login" }, 400);
    // The logins list leaves out what this host doesn't sync, so check that first.
    if (!sync.syncs(key)) return c.json({ error: "This host syncs API keys only" }, 409);
    if (!sync.status().entries.some((e) => e.key === key)) return c.json({ error: "Unknown login" }, 400);
    if (!loginsOn()) return c.json({ error: "Logins sync is off" }, 409);
    if (!(await sync.claim(key))) return c.json({ error: "Nothing here to claim" }, 409);
    return c.json({ ok: true as const });
  });
  app.get("/api/peer/sync/manifest", sameArea, (c) => {
    const from = peerCaller(mesh, c);
    if (!from || !rt.docs) return notFound(c);
    return c.json(rt.docs.manifest(from));
  });
  app.get("/api/peer/sync/doc", sameArea, (c) => {
    const from = peerCaller(mesh, c);
    if (!from || !rt.docs) return notFound(c);
    const got = rt.docs.doc(c.req.query("key") ?? "", from);
    return got ? c.json(got) : notFound(c);
  });
  app.post("/api/peer/sync/push", sameArea, bodyLimit({ maxSize: 4 * 1024 * 1024, onError: (c) => c.json({ error: "Too large" }, 413) }), async (c) => {
    const from = peerCaller(mesh, c);
    if (!from || !rt.docs) return notFound(c);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON" }, 400);
    }
    return c.json(rt.docs.receivePush(from, body));
  });
  app.get("/api/peer/sync/extensions", sameArea, (c) => {
    if (!peerCaller(mesh, c) || !rt.extensions) return notFound(c);
    return c.json(rt.extensions.published());
  });
  app.post("/api/peer/sync/extensions", sameArea, bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ error: "Too large" }, 413) }), async (c) => {
    const from = peerCaller(mesh, c);
    if (!from || !rt.extensions || !sharesWith(mesh, from, "sync.extensions")) return notFound(c);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON" }, 400);
    }
    rt.extensions.receive(from, body);
    return c.json({ ok: true });
  });
  return rt;
}

export function extensionStatus(ext: ExtensionSync | null, enabled: boolean): SyncStatus {
  if (!enabled) return { category: "extensions", enabled, state: "off", lastAt: null };
  if (!ext) return { category: "extensions", enabled, state: "pending", lastAt: null };
  return peerStatusLine("extensions", enabled, ext.peers());
}

/** Settings and themes share one exchange; each category gets its own line. */
export function docStatus(category: "settings" | "themes", docs: DocSync | null, enabled: boolean): SyncStatus {
  if (!enabled) return { category, enabled, state: "off", lastAt: null };
  if (!docs) return { category, enabled, state: "pending", lastAt: null };
  return peerStatusLine(category, enabled, docs.peers());
}

function peerStatusLine(category: SyncCategory, enabled: boolean, peerStates: Record<string, { state: string; at: number; error?: string }>): SyncStatus {
  const peers = Object.entries(peerStates);
  const ok = peers.filter(([, s]) => s.state === "ok");
  const lastAt = ok.length ? Math.max(...ok.map(([, s]) => s.at)) : null;
  const skewed = peers.filter(([, s]) => s.state === "clock-skew").map(([id]) => id);
  // A peer that keeps this category from this host (§mesh.peers/grants) is not a failure.
  const failed = peers.filter(([, s]) => s.state === "error" && !(s as { error?: string }).error?.startsWith(DENIED_ERROR)).map(([id]) => id);
  if (skewed.length) return { category, enabled, state: "error", lastAt, error: `clock differs by over 60s from ${skewed.join(", ")}` };
  if (!ok.length && failed.length) return { category, enabled, state: "error", lastAt, error: `no peer reachable (${failed.join(", ")})` };
  return { category, enabled, state: ok.length ? "ok" : "pending", lastAt };
}

/** A status row as the browser sees it: no fingerprint, no tombstone, no secret. */
export function browserLogin(e: CredentialStatusEntry): MeshLoginEntry {
  return {
    key: e.key,
    store: e.store,
    provider: e.provider,
    ...(e.kind ? { kind: e.kind } : {}),
    state: e.state,
    ...(e.expires !== undefined ? { expires: e.expires } : {}),
    ...(e.loginAt !== undefined ? { loginAt: e.loginAt } : {}),
    ...(e.issuedAt !== undefined ? { issuedAt: e.issuedAt } : {}),
    ...(e.origin ? { origin: e.origin } : {}),
    ...(e.conflictWith?.length ? { conflictWith: e.conflictWith } : {}),
  };
}

/** The Mesh page's one line for logins: never a secret, only how the exchange is going. */
export function loginStatus(sync: CredentialSync | null, enabled: boolean): SyncStatus {
  if (!enabled) return { category: "logins", enabled, state: "off", lastAt: null };
  if (!sync) return { category: "logins", enabled, state: "pending", lastAt: null };
  const status = sync.status();
  const line = peerStatusLine("logins", enabled, status.peers);
  const conflicts = status.entries.filter((e) => e.conflictWith?.length);
  if (!conflicts.length) return line;
  const which = conflicts.map((e) => `${e.key} (${e.conflictWith!.join(", ")})`).join("; ");
  return { ...line, state: "error", error: `different logins from before sync, not synced until one is chosen: ${which}` };
}
