// Run: pnpm test:int server/settings-proof/public-links.integration.test.ts
// Settings → Public links' places that bind a socket, proven where each binds (the bindings are
// settings-proof/bindings/public-links.test.helper.ts; settings-proof/bindings.test.ts checks this file holds each
// proveOnePlace call it names):
// - a routed host's ingress (server/share/ingress.ts): the route and the ingress port, saved through the screen's route,
//   written by hand through the setting's own writer (no change event), and already saved when the ingress starts. It
//   binds only tailnet addresses: SOVA_PEER_HOST names one of the tailnet's range that isn't this computer's, so each
//   listen is refused (nothing binds) and the proof records the port each was asked on; the
//   via gateway is a peer through the gateway client's own dependency hook (nothing leaves the process);
// - the share listener (server/share/listener.ts): where it answers on loopback, for the route and this host's gateway
//   port, and which Account hosts its Host gate lets through (a visitor's request with each Host); it follows saves
//   only, so the missing step restarts it as Sova's start does (the engine's `restart`);
// - the share tunnel's wiring (server/share/tunnel/wiring.ts) and Try Again (tunnel/routes.ts): the in-process tunnels
//   (no program), with the listener started, as the server starts both;
// - a preview's forwarded address (server/share/preview-proxy.ts): a visitor's request through a share edge to an app
//   on loopback, and what reached the app.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { Server, createServer, request, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { reservePorts } from "../test-ports";
import type { PlaceProof, ProofEnv, SettingBinding } from "./engine.test.helper";

process.env.SOVA_QUICK_TUNNEL = "on";
for (const k of ["SOVA_SHARE_PUBLIC_URL", "SOVA_SHARE_HOST", "SOVA_SHARE_PORT", "SOVA_SHARE_PREVIEW_URL"]) delete process.env[k];
/** A tailnet address that isn't this computer's: the ingress's listen there is refused, naming the port it was asked. */
const mine = new Set(Object.values(networkInterfaces()).flatMap((l) => (l ?? []).map((n) => n.address)));
const UNBOUND = ["100.127.254.253", "100.126.253.252", "100.125.252.251"].find((a) => !mine.has(a))!;
process.env.SOVA_PEER_HOST = UNBOUND;

const { SETTINGS } = await import("../../shared/settings");
const { SHARE_PORT_DEFAULT } = await import("../../shared/public-links");
const { proveOnePlace } = await import("./engine.test.helper");
const { proofEnv } = await import("./harness.test.helper");
const links = await import("./bindings/public-links.test.helper");
const { PUBLIC_LINKS_BINDINGS: B, putLinks, pasteToken, saved, wired, shareTunnelMode, A1, publicLinksWorld, stopPublicLinksWorld } = links;
const { setIdentity } = await import("../mesh/localapi");
const gatewayClient = await import("../share/gateway-client");
const ingress = await import("../share/ingress");
const listener = await import("../share/listener");
const { patchPublicLinks } = await import("../public-links");

// The via gateway, a peer of this host; the gateway client sends nothing (no endpoint), and no LocalAPI is asked.
const PEER = { id: "proof-gw", label: "Proof Gateway", nodeId: "nProofGW", dnsName: "100.64.0.2" };
const VIA = { via: { nodeId: PEER.nodeId } };
setIdentity({
  status: async () => {
    throw new Error("no LocalAPI in the settings proof");
  },
  whois: async () => null,
} as never);
const undoGateway = gatewayClient.setGatewayDeps({ peers: () => [PEER], addressMode: () => false, endpoint: async () => null, call: async () => null, recordUrl: () => {} });

const env: ProofEnv = await proofEnv(scratchAgentDir);
Object.assign(env.files, await publicLinksWorld(env));
const P = await reservePorts(4);
/** This host as a gateway on loopback port `port`, its address naming it. */
const gateway = (port: number) => ({ publicUrl: `https://links-${port}.example.com`, front: "vhost" as const, sharePort: port, acceptFrom: "all" as const });
const PORTS = [P, P + 1, P + 2, P + 3];

const quiet = console.warn;
console.warn = () => {}; // the ingress's refused listens and its retries, each logged
after(async () => {
  console.warn = quiet;
  ingress.stopIngress();
  listener.stopShareListener();
  await stopPublicLinksWorld();
  undoGateway();
  dropScratchAgentDir();
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- the places -------------------------------------------------------------------------------------------------

/** Every listen asked on the unbound tailnet address, as its port, in order (the ingress's servers are node:http's). */
const listens: number[] = [];
const realListen = Server.prototype.listen;
Server.prototype.listen = function (this: Server, ...args: unknown[]) {
  if (args[1] === UNBOUND && typeof args[0] === "number") listens.push(args[0]);
  return (realListen as (...a: unknown[]) => Server).apply(this, args);
} as typeof realListen;
after(() => void (Server.prototype.listen = realListen));
/**
 * The port the ingress last asked to listen on (refused there: the address isn't this computer's), or null when it
 * listens nowhere. A save applies at once and a write by hand within the folder watch's 100 ms; the listen comes after.
 */
async function ingressListen(): Promise<number | null | string> {
  for (let i = 0; i < 200; i++) {
    const info = ingress.ingressInfo();
    if (!info) return null;
    if (info.addresses.length) return `bound on ${info.addresses.join(", ")}`;
    if (info.error && listens.length) return listens.at(-1)!;
    await sleep(10);
  }
  return `no listen: ${JSON.stringify(ingress.ingressInfo())}`;
}
const INGRESS_SEAM = "server/share/ingress.ts startIngress (its change event and the state folder's watch → apply → createIngress's listen on this host's tailnet addresses): the port its listen asks for, or none";
const followsAtOnce = { none: "one ingress per host, re-applied on each change; nothing made before the save keeps its own copy" } as const;

/** Does anything answer HTTP on 127.0.0.1:`port`? */
function answers(port: number): Promise<boolean> {
  return new Promise((done) => {
    const r = request({ host: "127.0.0.1", port, path: "/", agent: false, timeout: 2000 }, (res) => {
      res.resume();
      done(true);
    });
    r.on("error", () => done(false));
    r.on("timeout", () => (r.destroy(), done(false)));
    r.end();
  });
}
/** The loopback ports, of those the proof's gateways name, where the share listener answers. */
async function listenerAt(): Promise<number[]> {
  await listener.shareListenerSettled();
  const out: number[] = [];
  for (const p of PORTS) if (await answers(p)) out.push(p);
  return out;
}
const LISTENER_SEAM = "server/share/listener.ts startShareListener (its change event → rebind on bindAsk): where the share listener answers on loopback";
const oneListener = { none: "one share listener per host, rebound on each change; nothing made before the save keeps its own socket" } as const;

/** The share tunnel as it settles (no start or stop in flight): what it runs as, or none. */
async function tunnelSettled(): Promise<"account" | "quick" | null> {
  const { tunnelStatus } = await import("../share/tunnel/manager");
  let last = await shareTunnelMode();
  let same = 0;
  for (let i = 0; i < 300 && same < 8; i++) {
    await sleep(10);
    const now = await shareTunnelMode();
    const moving = ["starting", "stopping"].includes(tunnelStatus({ kind: "share" }).state);
    same = now === last && !moving ? same + 1 : 0;
    last = now;
  }
  return last;
}

// ---- the ingress: at boot and by hand ---------------------------------------------------------------------------

test("public-links.route already saved when the ingress starts is followed at once: routed, it listens on the ingress port", async () => {
  // Saved by the setting's own writer, before anything follows it (no change event: nothing listens yet).
  const r = patchPublicLinks({ route: VIA });
  assert.ok("file" in r, JSON.stringify(r));
  await listener.startShareListener(process.env);
  await ingress.startIngress();
  assert.equal(await ingressListen(), SHARE_PORT_DEFAULT);
});

test("public-links.route and ingress port written by hand (no change event) are followed at once by the ingress, each way", async () => {
  /** Write by hand, then wait for the ingress's folder watch (about 100 ms) to apply it. */
  const byHand = async (patch: Record<string, unknown>, want: number | null) => {
    const r = patchPublicLinks(patch);
    assert.ok("file" in r, JSON.stringify(r));
    let got: unknown;
    for (let i = 0; i < 100 && (got = await ingressListen()) !== want; i++) await sleep(20);
    assert.equal(got, want, `written by hand: ${JSON.stringify(patch)}`);
  };
  await byHand({ route: "off" }, null);
  await byHand({ route: VIA, ingressPort: P }, P);
  await byHand({ ingressPort: P + 1 }, P + 1);
  await byHand({ route: "quick", ingressPort: null }, null);
  await byHand({ route: VIA }, SHARE_PORT_DEFAULT);
  await byHand({ route: "off" }, null);
});

// ---- saved through the screen -----------------------------------------------------------------------------------

test("public-links.route is followed by a routed host's ingress", async () => {
  const route = B["public-links.route"] as SettingBinding;
  const fails = await proveOnePlace(SETTINGS["public-links.route"], "public-links", "server/share/ingress.ts", {
    ...route,
    prepare: async () => {
      await wired(false);
    },
    values: ["off", VIA, "quick"],
  }, {
    seam: INGRESS_SEAM,
    observe: ingressListen,
    expect: (v) => (typeof v === "object" ? SHARE_PORT_DEFAULT : null),
    opened: followsAtOnce,
  } satisfies PlaceProof<unknown>, env);
  assert.deepEqual(fails, []);
});

test("public-links.ingress-port is followed by a routed host's ingress", async () => {
  const fails = await proveOnePlace(SETTINGS["public-links.ingress-port"], "public-links", "server/share/ingress.ts", {
    ...(B["public-links.ingress-port"] as SettingBinding),
    prepare: async () => {
      await wired(false);
      await saved(await putLinks(env, { route: VIA }), "routed through the proof's gateway");
    },
    values: [P + 2, P + 3],
  }, { seam: INGRESS_SEAM, observe: ingressListen, expect: (v: number) => v, opened: followsAtOnce } satisfies PlaceProof<number>, env);
  assert.deepEqual(fails, []);
});

test("public-links.route is followed by the share listener", async () => {
  const route = B["public-links.route"] as SettingBinding;
  const fails = await proveOnePlace(SETTINGS["public-links.route"], "public-links", "server/share/listener.ts", {
    ...route,
    // No tunnel wired: under Free and Account the listener binds only for a tunnel (the wiring's own proof, below).
    prepare: async () => {
      await wired(false);
      await saved(await pasteToken(env, links.T0), "the Account token");
      await saved(await putLinks(env, { route: "quick", gateway: gateway(P), account: A1 }), "this host's gateway and Account addresses");
    },
    values: ["off", "self", "quick", "account"],
    save: (v, e) => putLinks(e, v === "account" ? { route: v, account: A1 } : { route: v }),
  }, { seam: LISTENER_SEAM, observe: listenerAt, expect: (v) => (v === "self" ? [P] : []), opened: oneListener } satisfies PlaceProof<unknown>, env);
  assert.deepEqual(fails, []);
});

/**
 * The share listener follows saves only (their change event: "a saved change rebinds", §mesh.public/setting), never
 * public-links.json edited by hand, so the missing step's file removed by hand reaches it at Sova's next start: made
 * again there, as the server's start makes it.
 */
const listenerRestart = {
  why: "the share listener rebinds on a save's change event only; a file removed by hand reaches it at its next start",
  run: async () => {
    listener.stopShareListener();
    await listener.startShareListener(process.env);
  },
};

test("public-links.gateway is followed by the share listener", async () => {
  const fails = await proveOnePlace(SETTINGS["public-links.gateway"], "public-links", "server/share/listener.ts", {
    ...(B["public-links.gateway"] as SettingBinding),
    prepare: async () => {
      await wired(false);
      await saved(await putLinks(env, { route: "self", gateway: gateway(P) }), "this host as the gateway");
    },
    values: [gateway(P + 1), gateway(P + 2), gateway(P + 3)],
  }, { seam: LISTENER_SEAM, observe: listenerAt, expect: (v: { sharePort: number } | null) => (v ? [v.sharePort] : []), opened: oneListener, restart: listenerRestart } satisfies PlaceProof<unknown>, env);
  assert.deepEqual(fails, []);
});

/** The Account addresses the Host gate is asked about. */
const ACCOUNTS = ["https://acct-zero.example.com", A1.publicUrl, "https://acct-two.example.com"].map((publicUrl) => ({ publicUrl }));
const hostOf = (url: string) => new URL(url).hostname;
/** One visitor's request to a share route on the listener at `port` with Host `host`: its status and body, or null when nothing listens. */
function visit(port: number, host: string): Promise<string | null> {
  return new Promise((done) => {
    const r = request({ host: "127.0.0.1", port, path: `/api/h/${"x".repeat(43)}`, agent: false, timeout: 2000, headers: { host } }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => done(`${res.statusCode} ${body}`));
    });
    r.on("error", () => done(null));
    r.on("timeout", () => (r.destroy(), done(null)));
    r.end();
  });
}
/**
 * The Account hosts the share listener's Host gate lets reach the share routes: those answered as loopback is (always
 * let through), not with the gate's plain 404. Nothing listening on the Account's share port: none.
 */
async function admitted(): Promise<string[]> {
  await listener.shareListenerSettled();
  const own = await visit(P, "127.0.0.1");
  if (own === null) return [];
  if (own === '404 {"error":"Not found"}') throw new Error("loopback's answer is the gate's own refusal: the proof can't tell admitted from refused");
  const out: string[] = [];
  for (const a of ACCOUNTS) if ((await visit(P, hostOf(a.publicUrl))) === own) out.push(hostOf(a.publicUrl));
  return out;
}

test("public-links.account is followed by the share listener's Host gate", async () => {
  const { stopTunnel } = await import("../share/tunnel/manager");
  const stopShare = () => stopTunnel({ kind: "share" }, "proof: a fresh start").catch(() => undefined);
  const fails = await proveOnePlace(SETTINGS["public-links.account"], "public-links", "server/share/listener.ts", {
    ...(B["public-links.account"] as SettingBinding),
    // Wired as the server wires it, its door the share listener on the gateway block's port (the Account's share port),
    // then the token pasted and Account chosen: the Account tunnel starts and the listener binds for it.
    prepare: async () => {
      await wired(false);
      await stopShare();
      rmSync(join(env.files.stateDir, "tunnels", "account-token.env"), { force: true });
      await saved(await putLinks(env, { route: "quick", gateway: gateway(P), account: ACCOUNTS[0] }), "the Account's share port and address");
      await wired(true, { listener: P });
      await saved(await pasteToken(env, links.T0), "the Account token");
      await saved(await putLinks(env, { route: "account", account: ACCOUNTS[0] }), "Cloudflare Account");
      assert.equal(await tunnelSettled(), "account", JSON.stringify((await import("../share/tunnel/manager")).tunnelStatus({ kind: "share" })));
    },
    values: [ACCOUNTS[1], ACCOUNTS[2]],
  }, {
    seam: "server/share/listener.ts shareServer's shareHost (shareHostAllowed, read at each request): which Account hosts a visitor's request reaches the share routes from",
    observe: admitted,
    expect: (v: { publicUrl: string } | null) => (v ? [hostOf(v.publicUrl)] : []),
    opened: { none: "the Host gate reads the setting at each request" },
    // Sova's start with no file runs no Account: the tunnel and its wiring stopped, the listener made again.
    restart: { ...listenerRestart, run: async () => (await wired(false), await stopShare(), await listenerRestart.run()) },
  } satisfies PlaceProof<unknown>, env);
  await wired(false);
  await stopShare();
  assert.deepEqual(fails, []);
});

test("public-links.route is followed by the share tunnel's wiring", async () => {
  const route = B["public-links.route"] as SettingBinding;
  const fails = await proveOnePlace(SETTINGS["public-links.route"], "public-links", "server/share/tunnel/wiring.ts", {
    ...route,
    // Wired as the server wires it (with no token saved, so its own start starts nothing), then the token pasted.
    prepare: async () => {
      await wired(false);
      const { stopTunnel } = await import("../share/tunnel/manager");
      await stopTunnel({ kind: "share" }, "proof: a fresh start").catch(() => undefined);
      rmSync(join(env.files.stateDir, "tunnels", "account-token.env"), { force: true });
      await saved(await putLinks(env, { route: "quick", gateway: gateway(P), account: A1 }), "this host's gateway and Account addresses");
      await wired(true);
      await saved(await pasteToken(env, links.T0), "the Account token");
    },
    values: ["account", "off", "self", "quick"],
    save: (v, e) => putLinks(e, v === "account" ? { route: v, account: A1 } : { route: v }),
  }, {
    seam: "server/share/tunnel/wiring.ts startTunnelWiring (its change event → onSetting): the share tunnel as it settles, Account's or Free's, or none",
    observe: tunnelSettled,
    // Free starts only for a live link (none here); Account at once.
    expect: (v) => (v === "account" ? "account" : null),
    opened: { none: "one share tunnel per host, started and stopped on each change" },
  } satisfies PlaceProof<unknown>, env);
  await wired(false);
  assert.deepEqual(fails, []);
});

test("public-links.route is followed by Try Again", async () => {
  const route = B["public-links.route"] as SettingBinding;
  const { stopTunnel } = await import("../share/tunnel/manager");
  const stop = () => stopTunnel({ kind: "share" }, "proof: a fresh start").catch(() => undefined);
  const fails = await proveOnePlace(SETTINGS["public-links.route"], "public-links", "server/share/tunnel/routes.ts", {
    ...route,
    // Not wired: the press alone starts the tunnel (Free is never turned on here).
    prepare: async () => {
      await wired(false);
      await saved(await pasteToken(env, links.T0), "the Account token");
      await saved(await putLinks(env, { route: "quick", gateway: gateway(P), account: A1 }), "this host's gateway and Account addresses");
    },
    values: ["off", "account", "self", "quick"],
    save: (v, e) => putLinks(e, v === "account" ? { route: v, account: A1 } : { route: v }),
  }, {
    seam: "server/share/tunnel/routes.ts POST /api/public-links/tunnel/start (Try Again, pressed with the share tunnel stopped): its refusal, or the tunnel it leaves running",
    observe: async () => {
      await stop();
      const res = await env.request("/api/public-links/tunnel/start", { method: "POST" });
      const out = res.ok ? await tunnelSettled() : ((await res.json()) as { error: string }).error;
      await stop();
      return out;
    },
    expect: (v) => (v === "account" ? "account" : v === "quick" ? "Turn on public links first." : "No Cloudflare tunnel is chosen."),
    opened: { none: "each press reads the route as it arrives" },
  } satisfies PlaceProof<unknown>, env);
  assert.deepEqual(fails, []);
});

// ---- a preview's forwarded address ------------------------------------------------------------------------------

const ZONE = "http://*.preview.test";
const VISITOR = "203.0.113.9";
const seen: IncomingHttpHeaders[] = [];
const servers: Server[] = [];
after(() => {
  for (const s of servers) (s.close(), s.closeAllConnections());
});
async function listen(s: Server): Promise<number> {
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  return (s.address() as AddressInfo).port;
}
/** A share edge with its own preview proxy, the visitor's address its client key (as the ingress's admitted gateway's). */
async function previewEdge(): Promise<number> {
  const { createShareServer } = await import("../share/edge");
  const { createPreviewProxy } = await import("../share/preview-proxy");
  const { previewLabelOfHost, previewOrigin } = await import("../share/preview-address");
  const proxy = createPreviewProxy({ origin: (l) => previewOrigin(ZONE, l), sweepMs: 0 });
  after(() => proxy.dispose());
  return listen(
    createShareServer({
      client: () => VISITOR,
      preview: {
        match: (req) => previewLabelOfHost(req.headers.host, ZONE),
        dispatch: (req, res, label, client) => proxy.dispatch(req, res, label, client),
        upgrade: (req, socket, head, label, client) => proxy.upgrade(req, socket, head, label, client),
      },
    }),
  );
}
let previewHost: string | null = null;
/** A visitor's page request through `edge` to the app: the address the app was told, or none. */
async function forwardedVia(edge: number): Promise<string | null> {
  if (!previewHost) {
    const app = await listen(createServer((req, res) => (seen.push(req.headers), res.writeHead(200).end("app"))));
    const { mintPreview } = await import("../preview-links");
    previewHost = `${mintPreview({ projectId: "proof", port: app }, new Set()).label}.preview.test`;
  }
  const from = seen.length;
  await new Promise<void>((done, fail) => {
    const r = request({ host: "127.0.0.1", port: edge, path: "/", agent: false, headers: { host: previewHost! } }, (res) => (res.resume(), res.on("end", done)));
    r.on("error", fail);
    r.end();
  });
  assert.equal(seen.length, from + 1, "the request reached the app");
  const got = seen.at(-1)!["x-forwarded-for"];
  return typeof got === "string" ? got : null;
}

test("public-links.forward-ip is followed by the preview proxy, one made before the save too", async () => {
  const edge = await previewEdge();
  const fails = await proveOnePlace(SETTINGS["public-links.forward-ip"], "project-sessions", "server/share/preview-proxy.ts", {
    ...(B["public-links.forward-ip"] as SettingBinding),
    // Sharing on (a preview is minted only then), on Free.
    prepare: async () => saved(await putLinks(env, { route: "quick" }), "Free"),
  }, {
    seam: "server/share/preview-proxy.ts createPreviewProxy dispatch (a visitor's request to a preview's app): the address the app is told in X-Forwarded-For, or none",
    observe: () => forwardedVia(edge),
    expect: (v: boolean) => (v ? VISITOR : null),
    // A proxy made before the save reads the switch at each request.
    opened: { take: previewEdge, observe: (h) => forwardedVia(h as number) },
  } satisfies PlaceProof<boolean>, env);
  assert.deepEqual(fails, []);
});
