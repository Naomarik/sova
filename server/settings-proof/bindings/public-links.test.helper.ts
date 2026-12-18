/**
 * Settings → Public links, proven (shared/settings/public-links.ts).
 * - Where links open (the route, this host as a gateway, the Cloudflare Account's address), saved as the form's Save
 *   sends them (PUT /api/public-links). Places: where a link minted here points (server/share/share-state.ts
 *   shareState), whether sharing is refused (server/share/sharing-off.ts sharingOff), what this host answers peers as
 *   their gateway (server/share/registry.ts: its public and preview address, and whether it takes a host's links), a
 *   project's preview address (server/share/preview-address.ts previewAddress) and a setup chat's brief
 *   (server/share/setup-chat.ts setupBrief, the AGENTS.md its route writes before the chat starts).
 * - The Account's connector token, saved as the screen pastes it (PUT /api/public-links/account-token): the token the
 *   Account tunnel runs with (server/share/tunnel/account-token.ts accountTunnel, the tunnel manager's account dep),
 *   on in-process tunnels (server/share/tunnel/fake-tunnels.test.helper.ts: each start recorded, connected at once, no
 *   program, no port). Turn On and Remove Token are pressed as the screen presses them.
 * - The visitor switches, saved as the screen saves them: PUT /api/visitor-logging with both, the other as it stands.
 *   The place proven is a visit to a shared link as the share listener records it (server/visitor-identity.ts
 *   noteShareVisit, which the share routes call with the visitor's request): recorded on this host while the switch is on.
 * Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ActionBinding, ProofEnv, SettingBinding } from "../engine.test.helper";
import type { StoreFiles } from "../store-io.test.helper";
import { PROOF_PI_MODEL, json } from "../harness.test.helper";
import { SHARE_PORT_DEFAULT } from "../../../shared/public-links";

// ---- the world: the Free default allowed, no address pinned, tunnels in-process --------------------------------

const SHARE = { kind: "share" } as const;
/** The port a tunnel forwards to: only a number, nothing binds it (the share listener is never started here). */
const TARGET = 48_124;
let fake: import("../../share/tunnel/fake-tunnels.test.helper").FakeTunnels | null = null;
let realFetch: typeof fetch | null = null;
/** The hosts whose address reaches this Sova from outside (the world's stand-in internet). */
const outside = new Set<string>();
export async function publicLinksWorld(env: ProofEnv): Promise<Partial<StoreFiles>> {
  process.env.SOVA_QUICK_TUNNEL = "on";
  for (const k of ["SOVA_SHARE_PUBLIC_URL", "SOVA_SHARE_HOST", "SOVA_SHARE_PORT", "SOVA_SHARE_PREVIEW_URL"]) delete process.env[k];
  const manager = await import("../../share/tunnel/manager");
  const { fakeTunnels } = await import("../../share/tunnel/fake-tunnels.test.helper");
  const { accountTunnel } = await import("../../share/tunnel/account-token");
  const dir = join(env.files.stateDir, "tunnels");
  mkdirSync(dir, { recursive: true });
  fake = fakeTunnels({ dir, base: manager.realTunnelDeps(), dashboard: `http://127.0.0.1:${TARGET}` });
  manager.resetTunnelsForTest(fake.deps);
  // The app's mount handed the first manager its Account dep; this one gets the same.
  manager.configureTunnels({ account: accountTunnel });
  // A setup chat's first message runs a turn: its model's address is answered here, refused, and nothing leaves the process.
  realFetch = globalThis.fetch;
  const was = realFetch;
  // An address in `outside` reaches this host from the internet: a link that isn't one is answered as the share edge
  // answers it (Verify's outside check, server/share/front.ts verifyPublicUrl); nothing leaves the process.
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith("http://127.0.0.1:9/")) return Response.json({ error: "proof: no model here" }, { status: 503 });
    if (outside.has(new URL(url).host) && /^\/api\/h\/[A-Za-z0-9_-]{43}$/.test(new URL(url).pathname))
      return Response.json({ error: "Unknown link.", code: "not-found" }, { status: 404, headers: { "x-content-type-options": "nosniff" } });
    return was(input, init);
  }) as typeof fetch;
  return {};
}
/**
 * The share tunnel wired as the server wires it at its start (server/share/tunnel/wiring.ts: Account's mode, a route
 * change starting or stopping it), its door the port's number only; or not wired. Wired only while the route is Free or
 * Account: a gateway's route moves the share listener to its port (a socket: share-port.integration.test.ts's). Wired
 * with no token saved, so the wiring's own start-up start of an Account tunnel stops at "no token" before its door.
 * `{listener}`: its door the share listener, as the server wires it (bindForTunnel), and the Account dashboard routing
 * to that port, for a proof of what the listener admits; the next `wired(true)` puts the port's number back.
 */
export async function wired(on: boolean, door: "port" | { listener: number } = "port"): Promise<void> {
  const wiring = await import("../../share/tunnel/wiring");
  wiring.stopTunnelWiring();
  if (!on) return;
  if ((await import("../../share/tunnel/account-token")).readAccountToken()) throw new Error("wire the share tunnel with no token saved");
  await wiring.startTunnelWiring({ env: process.env });
  fake!.dashboard.service = `http://127.0.0.1:${door === "port" ? TARGET : door.listener}`;
  if (door === "port") (await import("../../share/tunnel/manager")).configureTunnels({ shareTarget: async () => TARGET });
}
/** Sova's start as the wiring sees it, with the share tunnel stopped first (as its settle stops one no route wants): wired again, its door the port's number. */
export async function rewired(): Promise<void> {
  const wiring = await import("../../share/tunnel/wiring");
  wiring.stopTunnelWiring();
  await stopShareTunnel();
  await wiring.startTunnelWiring({ env: process.env });
  (await import("../../share/tunnel/manager")).configureTunnels({ shareTarget: async () => TARGET });
}
export async function stopPublicLinksWorld(): Promise<void> {
  if (realFetch) globalThis.fetch = realFetch;
  (await import("../../share/tunnel/wiring")).stopTunnelWiring();
  const manager = await import("../../share/tunnel/manager");
  for (const kind of ["candidate", "share"] as const) await manager.stopTunnel({ kind }, "proof over").catch(() => undefined);
}
const stopShareTunnel = async () => (await import("../../share/tunnel/manager")).stopTunnel(SHARE, "proof: a fresh start").catch(() => undefined);

export const putLinks = (env: ProofEnv, body: unknown) => env.request("/api/public-links", json("PUT", body));
export const pasteToken = (env: ProofEnv, token: string) => env.request("/api/public-links/account-token", json("PUT", { token }));
/** A connector token as the Cloudflare dashboard makes them: base64 JSON naming the account, tunnel and secret. */
const token = (t: string) => Buffer.from(JSON.stringify({ a: "proof-account", t, s: `secret-of-${t}-0123456789` })).toString("base64");
export async function saved(res: Response, what: string): Promise<void> {
  if (!res.ok) throw new Error(`${what} was refused (${res.status}: ${await res.text()})`);
}

type Gateway = { publicUrl: string; front: "vhost" | "caddy" | "funnel" | "cloudflared"; sharePort: number; acceptFrom: "all" | string[]; previewUrl?: string };
type Account = { publicUrl: string; previewUrl?: string };
/** A routed host's StableID, accepted by G1 (all) and G2 (named), refused by G0. */
const NODE = "proof-node-1";
/** Peer b's node (server/settings-proof/bindings/mesh-peer.test.helper.ts B). */
const B_NODE = "nB";
const G0: Gateway = { publicUrl: "https://links-zero.example.com", front: "funnel", sharePort: 5810, acceptFrom: ["proof-node-2"] };
const G1: Gateway = { publicUrl: "https://links-one.example.com", front: "vhost", sharePort: 5811, acceptFrom: "all", previewUrl: "https://*.prev-one.example.com" };
const G2: Gateway = { publicUrl: "https://links-two.example.com", front: "caddy", sharePort: 5812, acceptFrom: [NODE] };
const A0: Account = { publicUrl: "https://acct-zero.example.com" };
export const A1: Account = { publicUrl: "https://acct-one.example.com", previewUrl: "https://*.acct-prev.example.com" };
const A2: Account = { publicUrl: "https://acct-two.example.com" };
export const T0 = token("zero");
const T1 = token("one");
const T2 = token("two");

// ---- the places ---------------------------------------------------------------------------------------------

/** Where a link minted here points now: its source and address. */
async function linkAddress(): Promise<{ source: string; publicUrl: string | null }> {
  const s = (await import("../../share/share-state")).shareState();
  return { source: s.source, publicUrl: s.publicUrl };
}
const SHARE_STATE = "server/share/share-state.ts shareState (where a link minted here points, read at each mint): its source and address";
/** Whether a public link's mint is refused as sharing off. */
const refusedOff = async (): Promise<boolean> => (await import("../../share/sharing-off")).sharingOff();
/** What this host answers peers as their gateway: its public and preview address, and whether it takes NODE's links. */
async function asGateway(): Promise<{ publicUrl: string | null; previewUrl: string | null; takes: boolean }> {
  const r = await import("../../share/registry");
  const g = r.gatewaySetting();
  return { publicUrl: r.gatewayPublicUrl(), previewUrl: r.gatewayPreviewUrl(), takes: g ? r.acceptsNode(g, NODE) : false };
}
const REGISTRY = "server/share/registry.ts gatewaySetting, gatewayPublicUrl, gatewayPreviewUrl and acceptsNode (what this host answers as a gateway: its hello, its edge, a routed host's push)";
const notGateway = { publicUrl: null, previewUrl: null, takes: false };
/**
 * What this host's gateway routes answer peer b (listed in the mesh, its node not among G2's accepted ones), through the
 * peer listener's gate: its info (GET /api/peer/share-gateway/info, as a routed host asks before pushing) and its
 * push of a snapshot that isn't one (PUT /api/peer/share-gateway/links, so nothing is kept): who it says it is, and what
 * the push is refused as.
 */
async function gatewayRoutesAnswer(env: ProofEnv): Promise<{ info: unknown; push: unknown }> {
  const { bAsks } = await import("./mesh-peer.test.helper");
  const info = await bAsks(env, "GET", "/api/peer/share-gateway/info");
  const push = await bAsks(env, "PUT", "/api/peer/share-gateway/links", { not: "a snapshot" });
  const pick = (b: unknown) => (b && typeof b === "object" ? { ...(b as Record<string, unknown>) } : b);
  return { info: { status: info.status, ...(pick(info.body) as object) }, push: { status: push.status, error: (push.body as { error?: string })?.error ?? null } };
}
const GATEWAY_ROUTES = "server/share/gateway-routes.ts mountShareGateway's info and links routes over gatewaySetting (b, a peer listed here, asking through the peer listener's gate as a routed host asks): whether this host answers as a gateway, at which address, and whether it takes b's push";
/** A project's preview address: a wildcard address, Free's tunnel per app, or none. */
async function preview(): Promise<{ url: string | null; mode: string | null }> {
  const p = (await import("../../share/preview-address")).previewAddress();
  return { url: p.url, mode: p.mode ?? null };
}
const PREVIEW = "server/share/preview-address.ts previewAddress (a project's preview links, read at each preview): its address or mode";
/** What a setup chat started now is told, by its option: the share port, the addresses it names, whether it asks first. */
async function brief(option: "web-server" | "account", hosts: readonly string[]): Promise<{ port: number; names: string[]; asks: boolean }> {
  const b = (await import("../../share/setup-chat")).setupBrief(option);
  return { port: Number(/127\.0\.0\.1:(\d+)/.exec(b)?.[1]), names: hosts.filter((h) => b.includes(h)), asks: b.includes("First ask the user") };
}
const SETUP_OPENED = {
  pending: "a setup chat started before the save keeps the AGENTS.md its start wrote (server/share/setup-chat.ts setupChatRoute): its start makes a chat and sends its first message",
} as const;
/** The integration file of this screen: the places that bind a socket (settings-proof/public-links.integration.test.ts). */
const INTEGRATION = "server/settings-proof/public-links.integration.test.ts";

/**
 * Which of the ingress port's edges (1, 65535) and its default a preview of a port is refused as Sova's own, checked as
 * the operator's mint checks it (server/preview-links-routes.ts: sovaPorts, then resolvePreview); only the project's
 * worktrees and the port's listener stand in, and nothing is minted.
 */
async function previewRefusedPorts(): Promise<number[]> {
  const { resolvePreview, sovaPorts } = await import("../../project-previews");
  const { PreviewRefused } = await import("../../preview-links");
  const out: number[] = [];
  for (const port of [1, SHARE_PORT_DEFAULT, 65535]) {
    const ports = sovaPorts();
    try {
      await resolvePreview({ projectId: "proof-project", port, createdBy: "operator", requireOwner: false }, { sovaPorts: ports, trees: [], owner: () => "none" });
    } catch (e) {
      if (!(e instanceof PreviewRefused)) throw e;
      if (e.code === "forbidden-port") out.push(port);
      else if (e.code !== "sensitive") throw e;
    }
  }
  return out;
}

const atEachMint = { none: "each mint, gateway answer and preview reads the setting as it runs; nothing made before the save holds it" } as const;

type Logging = { logVisitors: boolean; forwardIp: boolean };
/** Save one switch as the screen does: both sent, the other as it stands. */
async function saveLogging(env: ProofEnv, change: Partial<Record<keyof Logging, unknown>>): Promise<Response> {
  const now = (await (await env.request("/api/visitor-logging")).json()) as Logging;
  return env.request("/api/visitor-logging", json("PUT", { ...now, ...change }));
}

let visits = 0;
/** One visit to a shared link, from a visitor's browser: is it recorded here? */
async function visitRecorded(): Promise<boolean> {
  const { noteShareVisit, readIdentity } = await import("../../visitor-identity");
  const id = `proof-visit-${++visits}`;
  const incoming = { headers: { "user-agent": "Proof Browser", "accept-language": "en" }, socket: { remoteAddress: "203.0.113.7" } };
  noteShareVisit(id, { incoming });
  return readIdentity().has(id);
}

const host = (url: string) => new URL(url).host;

/**
 * public-links.json as a person (or another process) writes it, with no route and no change event: the route `v`
 * over this host's gateway G1 and, where the file keeps one, the Account's address A1, as the form's Save would leave it.
 */
export function writeRouteByHand(stateDir: string, v: string): void {
  const file: Record<string, unknown> = { version: 1, route: v, gateway: G1 };
  if (v !== "self") file.account = A1;
  if (v === "off") file.offChosenAt = Date.now();
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(join(stateDir, "public-links.json"), `${JSON.stringify(file, null, 2)}\n`);
}

const ROUTE: SettingBinding<string> = {
  // Account and this host as the gateway need their address (and Account its token) saved first.
  prepare: async (env) => {
    await wired(false);
    await stopShareTunnel();
    await saved(await pasteToken(env, T0), "the Account token");
    await saved(await putLinks(env, { route: "quick", gateway: G1, account: A1 }), "the gateway and Account addresses");
  },
  missing: { noFile: "public-links.json without its route can't be read: it reads as Off, no tunnel, sharing still on (§mesh.public/free-default)" },
  values: ["off", "account", "self", "quick"],
  save: (v, env) => putLinks(env, { route: v }),
  malformed: [{ body: { route: "sideways" }, error: /route must be/, send: (b, env) => putLinks(env, b) }],
  places: {
    "public-links": [
      {
        seam: SHARE_STATE,
        observe: linkAddress,
        expect: (v) =>
          v === "account" ? { source: "account", publicUrl: A1.publicUrl } : v === "self" ? { source: "setting", publicUrl: G1.publicUrl } : v === "off" ? { source: "setting", publicUrl: null } : { source: "quick", publicUrl: null },
        opened: atEachMint,
      },
      {
        seam: "server/share/sharing-off.ts sharingOff (the first line of every public link's mint): refused while Off is picked",
        observe: refusedOff,
        expect: (v) => v === "off",
        opened: atEachMint,
      },
      // Each binds a socket (the listener, the ingress) or rebinds the listener as the route moves (the wiring).
      { provenIn: INTEGRATION, by: "server/share/listener.ts" },
      { provenIn: INTEGRATION, by: "server/share/ingress.ts" },
      { provenIn: INTEGRATION, by: "server/share/tunnel/wiring.ts" },
      { provenIn: INTEGRATION, by: "server/share/tunnel/routes.ts" },
      { pending: "a tour link through a gateway too old for tour links is refused (server/tour-routes.ts): needs a routed host and a gateway that states its kinds", by: "server/tour-routes.ts" },
    ],
    mesh: { seam: REGISTRY, observe: asGateway, expect: (v) => (v === "self" ? { publicUrl: G1.publicUrl, previewUrl: G1.previewUrl!, takes: true } : notGateway), opened: atEachMint },
    "project-sessions": {
      seam: PREVIEW,
      observe: preview,
      expect: (v) => (v === "account" ? { url: A1.previewUrl!, mode: null } : v === "self" ? { url: G1.previewUrl!, mode: null } : v === "quick" ? { url: null, mode: "tunnel" } : { url: null, mode: null }),
      opened: atEachMint,
    },
  },
};

const GATEWAY: SettingBinding<Gateway | null> = {
  prepare: async (env) => {
    await wired(false);
    // The mesh on with peer b listed: the gateway's routes answer only a peer.
    await (await import("./mesh-peer.test.helper")).meshWorld(env);
    await saved(await putLinks(env, { route: "self", gateway: G0 }), "this host as the gateway");
  },
  missing: { noFile: 'route "self" needs its gateway: without it public-links.json can\'t be read, and links are off' },
  values: [G1, G2],
  save: (v, env) => putLinks(env, { gateway: v }),
  malformed: [
    { body: { gateway: { ...G1, publicUrl: "http://links.example.com" } }, error: "https://", send: (b, env) => putLinks(env, b) },
    { body: { gateway: { ...G1, sharePort: 70000 } }, error: "The local port", send: (b, env) => putLinks(env, b) },
  ],
  places: {
    "public-links": [
      { seam: SHARE_STATE, observe: linkAddress, expect: (v) => (v ? { source: "setting", publicUrl: v.publicUrl } : { source: "quick", publicUrl: null }), opened: atEachMint },
      { provenIn: INTEGRATION, by: "server/share/listener.ts" },
    ],
    mesh: [
      { seam: REGISTRY, observe: asGateway, expect: (v) => (v ? { publicUrl: v.publicUrl, previewUrl: v.previewUrl ?? null, takes: v.acceptFrom === "all" || v.acceptFrom.includes(NODE) } : notGateway), opened: atEachMint },
      { pending: "the gateway's router serving visitors a routed host's links (server/share/router.ts over gatewaySetting): needs a routed host's registry rows and a visitor's request at the share listener", by: "server/share/router.ts" },
      {
        seam: GATEWAY_ROUTES,
        observe: gatewayRoutesAnswer,
        // b isn't among G2's accepted nodes; G1 accepts every host. A push that isn't a snapshot is refused as one.
        expect: (v) =>
          !v
            ? { info: { status: 404, error: "not-gateway" }, push: { status: 404, error: "not-gateway" } }
            : v.acceptFrom === "all" || v.acceptFrom.includes(B_NODE)
              ? { info: { status: 200, publicUrl: v.publicUrl, accepting: true, seq: null }, push: { status: 400, error: "bad-snapshot" } }
              : { info: { status: 200, publicUrl: v.publicUrl, accepting: false, seq: null }, push: { status: 403, error: "not-accepted" } },
        opened: atEachMint,
      },
    ],
    "project-sessions": { seam: PREVIEW, observe: preview, expect: (v) => (v ? { url: v.previewUrl ?? null, mode: null } : { url: null, mode: "tunnel" }), opened: atEachMint },
    "new-chats": {
      seam: "server/share/setup-chat.ts setupBrief (Your own web server's brief): the share port, the address it names, whether it asks for one first",
      observe: () => brief("web-server", [G0, G1, G2].map((g) => host(g.publicUrl))),
      expect: (v) => ({ port: v?.sharePort ?? 4802, names: v ? [host(v.publicUrl)] : [], asks: !v }),
      opened: SETUP_OPENED,
    },
  },
};

const ACCOUNT: SettingBinding<Account | null> = {
  // Wired as the server wires it (a save's change event reaches the share tunnel), then the token pasted and Account
  // chosen: its tunnel starts for A0.
  prepare: async (env) => {
    await wired(false);
    await stopShareTunnel();
    rmSync(join(env.files.stateDir, "tunnels", "account-token.env"), { force: true });
    await wired(true);
    await saved(await pasteToken(env, T0), "the Account token");
    await saved(await putLinks(env, { route: "account", account: A0 }), "Cloudflare Account");
  },
  missing: { noFile: 'route "account" needs its address: without it public-links.json can\'t be read, and links are off' },
  values: [A1, A2],
  save: (v, env) => putLinks(env, { account: v }),
  malformed: [{ body: { account: { publicUrl: "not an address" } }, error: /publicUrl|public address/, send: (b, env) => putLinks(env, b) }],
  places: {
    "public-links": [
      { seam: SHARE_STATE, observe: linkAddress, expect: (v) => (v ? { source: "account", publicUrl: v.publicUrl } : { source: "quick", publicUrl: null }), opened: atEachMint },
      { provenIn: INTEGRATION, by: "server/share/listener.ts" },
      {
        seam: "server/share/tunnel/account-token.ts accountTunnel (the tunnel manager's Account dep, read at its start and at each demand on the running share tunnel): the address the Account tunnel runs for",
        observe: accountAddress,
        expect: (v) => v?.publicUrl ?? null,
        // The wiring follows saves only (§mesh.public/setting): the file removed by hand reaches it at Sova's next start.
        restart: { why: "the share tunnel's wiring follows saves only; Sova's start with no file stops the tunnel the route no longer wants (its settle) and wires it again", run: rewired },
        // The tunnel running across the save: still the same unit (no restart), at the new address.
        opened: {
          take: async () => (await accountAddress(), fake!.starts.length),
          observe: async (h) => (fake!.starts.length === h ? accountAddress() : "restarted"),
        },
      },
    ],
    "project-sessions": { seam: PREVIEW, observe: preview, expect: (v) => ({ url: v?.previewUrl ?? null, mode: v?.previewUrl ? null : "tunnel" }), opened: atEachMint },
    "new-chats": {
      seam: "server/share/setup-chat.ts setupBrief (Cloudflare Account's brief): the addresses it names, whether it asks for one first",
      observe: () => brief("account", [A0, A1, A2].flatMap((a) => [host(a.publicUrl), ...(a.previewUrl ? [a.previewUrl.slice("https://".length)] : [])])),
      expect: (v) => ({ port: 4802, names: v ? [host(v.publicUrl), ...(v.previewUrl ? [v.previewUrl.slice("https://".length)] : [])] : [], asks: !v }),
      opened: SETUP_OPENED,
    },
  },
};

/** The token the share tunnel, on Cloudflare Account, last started with while it runs; null when it runs on none. */
async function runningOn(): Promise<string | null> {
  const { tunnelStatus } = await import("../../share/tunnel/manager");
  const up = tunnelStatus(SHARE).state === "up";
  const last = fake!.starts.filter((s) => !s.unit.endsWith("-candidate")).at(-1);
  return up ? (last?.env.TUNNEL_TOKEN ?? null) : null;
}
/** The share tunnel, started if it can be (as the next link shared starts it), and the token it runs with. */
async function startedOn(): Promise<string | null> {
  await (await import("../../share/tunnel/manager")).ensureTunnel(SHARE).catch(() => null);
  return runningOn();
}

/** The share tunnel demanded (as the next link shared demands it, started if it isn't): the address it runs for on Cloudflare Account, or none. */
async function accountAddress(): Promise<string | null> {
  const s = await (await import("../../share/tunnel/manager")).ensureTunnel(SHARE).catch(() => null);
  return s && s.mode === "account" && (s.state === "up" || s.state === "degraded") ? s.origin : null;
}

/** What the share tunnel runs as now (the in-process tunnels' last start while it is up): Account's, Free's, or none. */
export async function shareTunnelMode(): Promise<"account" | "quick" | null> {
  const { tunnelStatus } = await import("../../share/tunnel/manager");
  const { isAccount } = await import("../../share/tunnel/fake-tunnels.test.helper");
  if (tunnelStatus(SHARE).state !== "up") return null;
  const last = fake!.starts.filter((s) => !s.unit.endsWith("-candidate")).at(-1);
  return last ? (isAccount(last) ? "account" : "quick") : null;
}

const ACCOUNT_TOKEN: SettingBinding<string> = {
  // On Cloudflare Account (A0), wired, the token file gone and no tunnel running.
  prepare: async (env) => {
    await saved(await pasteToken(env, T0), "the Account token");
    await saved(await putLinks(env, { route: "account", account: A0 }), "Cloudflare Account");
    rmSync(join(env.files.stateDir, "tunnels", "account-token.env"), { force: true });
    await stopShareTunnel();
    await wired(true);
  },
  values: [T1, T2],
  save: (v, env) => pasteToken(env, v),
  malformed: [
    { body: "not-a-token", error: "That isn't a Cloudflare tunnel token.", send: (b, env) => pasteToken(env, b as string) },
    { body: Buffer.from(JSON.stringify({ a: "proof-account", t: "no-secret" })).toString("base64").padEnd(44, "="), error: "That isn't a Cloudflare tunnel token.", send: (b, env) => pasteToken(env, b as string) },
  ],
  places: {
    "public-links": {
      seam: "server/share/tunnel/account-token.ts accountTunnel (the tunnel manager's Account dep, read at each start of the share tunnel): the token it runs with, started as a link shared starts it",
      observe: startedOn,
      expect: (v) => v || null,
      // The tunnel running before a paste is restarted on the new token at once.
      opened: { take: startedOn, observe: runningOn },
    },
  },
};

const TURN_ON: ActionBinding = {
  prepare: async (env) => {
    await wired(false);
    await stopShareTunnel();
    await saved(await putLinks(env, { route: "quick" }), "Cloudflare Free");
  },
  press: (env) => env.request("/api/public-links/turn-on", { method: "POST" }),
  refusals: [
    {
      what: "Free turned off on this computer",
      send: async (env) => {
        process.env.SOVA_QUICK_TUNNEL = "off";
        try {
          return await env.request("/api/public-links/turn-on", { method: "POST" });
        } finally {
          process.env.SOVA_QUICK_TUNNEL = "on";
        }
      },
      error: "Cloudflare Free is turned off on this computer (SOVA_QUICK_TUNNEL=off).",
    },
  ],
  // The screen's step: the banner asks src/lib/opens-at.ts's question above Turn On; only Turn On sends the press.
  confirm: {
    seam: "src/lib/opens-at.ts TURN_ON_QUESTION (src/components/OpensAt.tsx TurnOnBanner) → POST /api/public-links/turn-on on Turn On",
    step: async (answer, env) => {
      const { TURN_ON_QUESTION } = await import("../../../src/lib/opens-at");
      if (answer) {
        const res = await env.request("/api/public-links/turn-on", { method: "POST" });
        if (!res.ok) throw new Error(`Turn On: ${res.status} ${await res.text()}`);
      }
      return { asked: `${TURN_ON_QUESTION.title} ${TURN_ON_QUESTION.body}`, sent: answer };
    },
  },
  places: {
    "public-links": {
      seam: "server/public-links-routes.ts publicLinksInfo (GET /api/public-links, Free's address as the page and every mint read it): its warning",
      arrange: async (env) => rmSync(join(env.files.stateDir, "public-links-consent.json"), { force: true }),
      observe: async (_h, env) => ((await (await env.request("/api/public-links")).json()) as { share: { warningCode?: string } }).share.warningCode ?? null,
      before: "quick-turn-on",
      after: "quick-starting",
    },
  },
};

const REMOVE_TOKEN: ActionBinding = {
  press: (env) => env.request("/api/public-links/account-token", { method: "DELETE" }),
  places: {
    "public-links": {
      seam: "server/share/tunnel/account-token.ts accountTunnel (the share tunnel on Cloudflare Account): the token it runs with, and with none it isn't started",
      arrange: async (env) => {
        await stopShareTunnel();
        await saved(await pasteToken(env, T1), "the Account token");
        await saved(await putLinks(env, { route: "account", account: A0 }), "Cloudflare Account");
        rmSync(join(env.files.stateDir, "tunnels", "account-token.env"), { force: true });
        await wired(true);
        await saved(await pasteToken(env, T1), "the Account token");
        await startedOn();
      },
      observe: async () => [await runningOn(), await startedOn()],
      before: [T1, T1],
      after: [null, null],
    },
  },
};

/** Each Verify proof's own address for this host as its gateway: a check before it (kept in memory) never answers for it. */
let verifyN = 0;
const VERIFY: ActionBinding = {
  prepare: async () => wired(false),
  press: (env) => env.request("/api/public-links/verify", { method: "POST" }),
  places: {
    "public-links": [
      {
        seam: "server/public-links-routes.ts POST /api/public-links/verify (the address in use, checked from outside, Verified recorded) → server/share/share-state.ts shareState (where a link minted here points, and its warning)",
        // This host as the gateway at an address no Verify has checked, reaching here from outside.
        arrange: async (env) => {
          const publicUrl = `https://verify-${++verifyN}.example.com`;
          outside.add(new URL(publicUrl).host);
          await saved(await putLinks(env, { route: "off" }), "off");
          await saved(await putLinks(env, { route: "self", gateway: { publicUrl, front: "vhost", sharePort: G1.sharePort, acceptFrom: "all" } }), "this host as the gateway");
          return publicUrl;
        },
        observe: async (h) => {
          const s = (await import("../../share/share-state")).shareState();
          return { state: s.state, warning: s.warningCode ?? null, address: s.publicUrl === h };
        },
        before: { state: "configured", warning: "unverified", address: true },
        after: { state: "verified", warning: null, address: true },
      },
      {
        pending: "a new address waiting for its Verify (a candidate) is checked on a socket of its own on the share port (withCandidate) and put in use on a pass: integration tier, not yet written",
        by: "server/share/candidate.ts",
      },
    ],
  },
  parts: {
    cancel: { pending: "Cancel drops the address waiting for its Verify; what shows it dropped is the next Verify checking the address in use instead, which needs the candidate's own socket first: with the candidate path, integration tier" },
  },
};

/** A message as its chat's file holds it (JSON-escaped). */
const sentText = (text: string) => JSON.stringify(text).slice(1, -1);
/** The chats Set Up With a Chat started, as its answer named them (the chat's file and folder). */
const setupStarted: { path: string; cwd: string }[] = [];
/** What a started chat holds: in the option's folder, its first message sent, and the brief that folder's AGENTS.md gives it. */
async function setupChats(env: ProofEnv, since: number): Promise<{ started: number; inFolder: boolean; firstMessage: boolean; told: boolean }> {
  const { firstMessage, setupBrief } = await import("../../share/setup-chat");
  const dir = join(env.files.stateDir, "public-links-setup", "web-server");
  const mine = setupStarted.slice(since);
  const file = join(dir, "AGENTS.md");
  return {
    started: mine.length,
    inFolder: mine.length > 0 && mine.every((c) => c.cwd === dir),
    firstMessage: mine.length > 0 && mine.every((c) => existsSync(c.path) && readFileSync(c.path, "utf8").includes(sentText(firstMessage("web-server")))),
    told: existsSync(file) && readFileSync(file, "utf8") === setupBrief("web-server"),
  };
}
const SETUP_CHAT: ActionBinding = {
  prepare: async (env) => {
    await wired(false);
    await saved(await putLinks(env, { route: "self", gateway: G1 }), "this host as the gateway");
  },
  // Its first message's turn is answered in this process (the world stands in for the model's address).
  press: async (env) => {
    const res = await env.request("/api/public-links/setup-chat", json("POST", { option: "web-server", model: PROOF_PI_MODEL }));
    if (res.status !== 201) return res;
    const chat = (await res.clone().json()) as { path: string; cwd: string };
    setupStarted.push(chat);
    // Its first message is in its file a moment after the answer: waited for (at most 5 s; a chat that never gets it fails the proof).
    const { firstMessage } = await import("../../share/setup-chat");
    for (let end = Date.now() + 5000; Date.now() < end && !(existsSync(chat.path) && readFileSync(chat.path, "utf8").includes(sentText(firstMessage("web-server")))); ) await new Promise((r) => setTimeout(r, 20));
    return res;
  },
  refusals: [{ what: "an option that isn't one", send: (env) => env.request("/api/public-links/setup-chat", json("POST", { option: "carrier-pigeon" })), error: "option is one of account, web-server, funnel" }],
  places: {
    "new-chats": {
      seam: "server/share/setup-chat.ts setupChatRoute (POST /api/public-links/setup-chat): a new chat in the option's folder, its first message, and the brief it is told (AGENTS.md, setupBrief for the setting now)",
      arrange: async (env) => {
        rmSync(join(env.files.stateDir, "public-links-setup"), { recursive: true, force: true });
        return setupStarted.length;
      },
      observe: (h, env) => setupChats(env, h as number),
      before: { started: 0, inFolder: false, firstMessage: false, told: false },
      after: { started: 1, inFolder: true, firstMessage: true, told: true },
    },
  },
};

export const PUBLIC_LINKS_BINDINGS = {
  "public-links.setup-chat": SETUP_CHAT,
  "public-links.route": ROUTE,
  "public-links.gateway": GATEWAY,
  "public-links.account": ACCOUNT,
  "public-links.account-token": ACCOUNT_TOKEN,
  "public-links.turn-on": TURN_ON,
  "public-links.remove-token": REMOVE_TOKEN,
  "public-links.verify": VERIFY,
  "public-links.resync": {
    press: (env) => env.request("/api/mesh/resync/proof-gw", json("POST", {})),
    places: {
      mesh: {
        pending: "a gateway behind this build is brought to it by the deploy script run against that peer (server/mesh/resync.ts: a process, then the peer's hello polled), and the app mounts resync with no stand-in for either: integration tier with a stand-in peer, not yet written",
        by: "server/mesh/build-id.ts",
      },
    },
  },
  "public-links.download": {
    press: (env) => env.request("/api/public-links/cloudflared/download", { method: "POST" }),
    places: {
      "public-links": {
        pending: "cloudflared put in place needs the pinned release itself (its checksum is pinned, so no stand-in file passes), fetched from GitHub, and the app mounts the download with no stand-in for that fetch: the network's",
        by: "server/share/tunnel/download.ts",
      },
    },
  },
  "public-links.ingress-port": {
    save: (v: number, env) => putLinks(env, { ingressPort: v }),
    places: {
      "public-links": { provenIn: INTEGRATION, by: "server/share/ingress.ts" },
      mesh: { pending: "the port a routed host's snapshot tells its gateway (server/share/registry-push.ts snapshotOf): needs a gateway among the peers taking pushes", by: "server/share/registry-push.ts" },
      "project-sessions": {
        seam: "server/project-previews.ts sovaPorts (the ports a preview never takes, gathered at each mint as POST /api/previews gathers them, then its resolvePreview): which of the ingress port's edges and its default a preview is refused as Sova's own",
        observe: previewRefusedPorts,
        // The default is always Sova's own (shared/public-links.ts FORBIDDEN_PREVIEW_PORTS); the saved one is too.
        expect: (v: number | null) => [...new Set([SHARE_PORT_DEFAULT, v ?? SHARE_PORT_DEFAULT])].sort((a, b) => a - b),
        opened: { none: "each preview gathers Sova's ports as it is asked for; none is gathered before the save" },
      },
    },
  },
  "public-links.forward-ip": {
    save: (v: boolean, env) => saveLogging(env, { forwardIp: v }),
    places: { "project-sessions": { provenIn: INTEGRATION, by: "server/share/preview-proxy.ts" } },
  },
  "public-links.log-visitors": {
    save: (v: boolean, env) => saveLogging(env, { logVisitors: v }),
    places: {
      "public-links": {
        seam: "server/visitor-identity.ts noteShareVisit (a visit to a shared link, as the share routes record it): the visit's line on this host",
        observe: visitRecorded,
        expect: (v: boolean) => v,
        opened: { none: "each visit reads the switch as it arrives; no visit made before the save is recorded after it" },
      },
    },
  },
} satisfies Record<string, SettingBinding | ActionBinding>;
