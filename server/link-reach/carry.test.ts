// A copy's port carried to another network for a localhost link opened from another device: which ports may be,
// what the page reads, the act and its refusals, the record and how it is let go. In process: a stand-in
// tailscaled (no LocalAPI, no CLI), a stand-in forwarder (nothing bound), stand-in networks.
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { Hono } from "hono";
import type { LinkReachAnswer, LinkNetworksView } from "../../shared/link-reach";

for (const name of ["SOVA_TOKEN", "SOVA_AUTH", "HOST", "SOVA_ALLOWED_HOSTS", "SOVA_ALLOWED_ORIGINS", "SOVA_CALLER_KEY"]) delete process.env[name];
const { AUTH_COOKIE, initAuthToken, setAuthPort, sovaToken } = await import("../auth");
const { setOpenTrustedForTest } = await import("../networks/live");
const { setProbeForTest } = await import("../networks/probe");
const { registryFile } = await import("../project-services/store");
type Registry = import("../project-services/store").Registry;
const { copyPorts, PRODUCTION_REFUSAL } = await import("./ports");
const { carryPort, hereOf, linkNetworks, linkNetworksView, readReachRecord, reachState, reconcileReach, resetReachForTest, linkReachPassArmed, linkNetworksFresh, ageReadingForTest, PAGE_READ_WAIT_MS, setForwarderStartForTest, setHostProbeForTest, startLinkReach, stopLinkReach, reachFile } = await import("./carry");
const { setServeWriterForTest, withEntry, ServeWriteError } = await import("./serve");
const { portsStopped } = await import("./stopped");
const { registerLinkReachRoutes } = await import("./routes");
const { REACH_PATH, LINK_NETWORKS_PATH, reachWaitHref } = await import("../../shared/link-reach");
after(dropScratchAgentDir);

initAuthToken();
setAuthPort(4800);
const token = sovaToken();
const NAME = "box.tail1234.ts.net";

// ---- the stand-ins ----------------------------------------------------------------------------------------------

const plain = mkdtempSync(join(tmpdir(), "sova-reach-copy-"));
const sensitive = mkdtempSync(join(tmpdir(), "sova-reach-prod-"));
mkdirSync(join(sensitive, ".sova"), { recursive: true });
writeFileSync(
  join(sensitive, ".sova", "project.json"),
  JSON.stringify({
    version: 1,
    services: { web: { cmd: ["node", "web.mjs"], ports: { http: { base: 5190, stride: 10 } }, isolation: { method: "ports", why: "per slot" } } },
    data: { db: { kind: "dir", sensitive: true } },
  }),
);

type Desired = "running" | "stopped";
function writeRegistry(web: Desired = "running", api: Desired = "running"): void {
  mkdirSync(join(registryFile(), ".."), { recursive: true });
  const inst = (id: string, checkout: string, branch: string, desired: Record<string, Desired>, ports: Record<string, Record<string, number>>, slot = 1) => ({
    id, project: checkout, checkout, branch, slot, generation: 1, createdBy: "operator", createdAt: "2026-12-01T00:00:00Z", cutWorktree: false, desired, prints: {}, data: {}, ports,
  });
  writeFileSync(
    registryFile(),
    JSON.stringify({
      version: 1,
      instances: [
        inst("main", plain, "master", { sova: "running" }, { sova: { http: 4800 } }, 0),
        inst("feat", plain, "feat/x", { web: web, api: api }, { web: { http: 5173 }, api: { http: 5174 } }),
        inst("old", plain, "feat/old", { web: "stopped" }, { web: { http: 5180 } }),
        inst("prod", sensitive, "feat/prod", { web: "running" }, { web: { http: 5190 } }),
      ],
      shared: [{ project: plain, id: "p-shared", desired: { redis: "running" }, ports: { redis: { main: 6379 } } }],
    }),
  );
}

let ts: { running: boolean; https: boolean; config: Record<string, any>; writes: number; refuse?: Error; failRead?: boolean };
setServeWriterForTest({
  self: async () => ({ running: ts.running, name: NAME, https: ts.https, addresses: ["100.101.1.2"] }),
  read: async () => {
    if (ts.failRead) throw new Error("tailscaled unreachable");
    return { config: structuredClone(ts.config), etag: null };
  },
  write: async (c) => {
    if (ts.refuse) throw ts.refuse;
    ts.config = structuredClone(c);
    ts.writes++;
  },
});
setHostProbeForTest(async () => false);

const bound: Array<{ address: string; port: number; closed: boolean }> = [];
let bindError: string | null = null;
setForwarderStartForTest(async (o) => {
  if (bindError) throw Object.assign(new Error(bindError), { code: bindError });
  const f = { address: o.address, port: o.port, closed: false };
  bound.push(f);
  return { address: o.address, port: o.port, mintTicket: () => "t", setRanges: () => {}, close: () => void (f.closed = true) };
});

const iface = (address: string, cidr: string) => [{ address, netmask: "", family: "IPv4", mac: "00:00:00:00:00:00", internal: false, cidr }];
const SYSTEM = (): import("../networks/detect").DetectInput => ({
    platform: "linux",
    interfaces: { tailscale0: iface("100.101.1.2", "100.101.1.2/32"), wg0: iface("10.8.0.2", "10.8.0.2/24"), wlan0: [{ ...iface("192.168.1.20", "192.168.1.20/24")[0]!, mac: "aa:bb:cc:dd:ee:ff" }] },
    facts: { tailscale0: { tun: true }, wg0: { devtype: "wireguard" }, wlan0: { wireless: true, physical: true } },
    tailscale: ["100.101.1.2"],
  });
setProbeForTest({ system: SYSTEM });
const WG = { address: "10.8.0.2", port: 4800, ranges: ["10.8.0.0/24"], label: "WireGuard · wg0" };
const WIFI = { address: "192.168.1.20", port: 4800, ranges: ["192.168.1.0/24"], label: "Wi-Fi · wlan0" };

beforeEach(() => {
  ts = { running: true, https: true, config: {}, writes: 0 };
  bound.length = 0;
  bindError = null;
  resetReachForTest();
  writeFileSync(reachFile(), JSON.stringify({ version: 1, entries: [] }));
  setOpenTrustedForTest([WIFI, WG]);
  writeRegistry();
});

// ---- which ports ------------------------------------------------------------------------------------------------

test("copy ports: every port of a copy or shared service Sova started, stopped ones as stopped, never the main Sova's own", () => {
  const reg: Registry = {
    version: 1,
    instances: [
      { id: "a", project: "/p/app", checkout: "/w/a", branch: "feat/a", slot: 1, generation: 1, createdBy: "operator", createdAt: "", cutWorktree: false, desired: { web: "running", db: "stopped" }, prints: {}, data: {}, ports: { web: { http: 5173 }, db: { main: 5432 } } },
      // A stopped copy whose slot a running one now holds: the running one speaks for the port.
      { id: "b", project: "/p/app", checkout: "/w/b", branch: "feat/b", slot: 1, generation: 1, createdBy: "operator", createdAt: "", cutWorktree: false, desired: { web: "stopped" }, prints: {}, data: {}, ports: { web: { http: 5173 } } },
      { id: "m", project: "/p/sova", checkout: "/p/sova", branch: null, slot: 0, generation: 1, createdBy: "operator", createdAt: "", cutWorktree: false, desired: { sova: "running" }, prints: {}, data: {}, ports: { sova: { http: 4800 } } },
    ],
    shared: [{ project: "/p/app", id: "s", desired: { redis: "running" }, ports: { redis: { main: 6379 } } }],
  };
  assert.deepEqual(copyPorts(reg, new Set([4800]), (p) => (p === 5432 ? "prod" : null)), [
    { port: 5173, state: "running", name: "feat/a · web" },
    { port: 5432, state: "stopped", name: "feat/a · db", refused: PRODUCTION_REFUSAL },
    { port: 6379, state: "running", name: "app · redis" },
  ]);
});

// ---- the page's read --------------------------------------------------------------------------------------------

test("the networks: Tailscale's secure name first with its addresses as aliases, then trusted VPNs, then Wi-Fi; each with what it carries", async () => {
  ts.config = withEntry({}, NAME, 5173);
  writeFileSync(reachFile(), JSON.stringify({ version: 1, entries: [{ network: "tailscale", name: NAME, port: 5173, addedAt: "x" }] }));
  await linkNetworks();
  const v: LinkNetworksView = linkNetworksView({ trustedAddress: null, hostname: NAME });
  assert.equal(v.sovaPort, 4800);
  assert.deepEqual(v.networks.map((n) => [n.id, n.kind, n.label, n.host, n.scheme, n.carried]), [
    ["tailscale", "tailscale", "Tailscale", NAME, "https", [5173]],
    ["wg0 10.8.0.2", "trusted", "WireGuard · wg0", "10.8.0.2", "http", []],
    ["wlan0 192.168.1.20", "trusted", "Wi-Fi · wlan0", "192.168.1.20", "http", []],
  ]);
  assert.deepEqual(v.networks[0]!.aliases, ["100.101.1.2", "box"]);
  assert.equal(v.here, "tailscale");
  assert.deepEqual(v.copies.map((c) => c.port), [5173, 5174, 5180, 5190, 6379], "never the main Sova's 4800");
  ts.https = false;
  resetReachForTest();
  assert.match((await linkNetworks())[0]!.refused ?? "", /HTTPS/);
});

test("the page's read never waits on the system or tailscaled: before the first reading, the trusted listeners alone, still usable", async () => {
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  setProbeForTest({ system: async () => (await held, { platform: "linux", interfaces: {} }) });
  try {
    const v = linkNetworksView();
    assert.deepEqual(v.networks.map((n) => n.host).sort(), ["10.8.0.2", "192.168.1.20"]);
    assert.ok(v.networks.every((n) => n.id === `trusted ${n.host}`));
    assert.deepEqual(v.copies.map((c) => c.port), [5173, 5174, 5180, 5190, 6379]);
    assert.deepEqual(await carryPort("trusted 10.8.0.2", 5173), { ok: true, url: "http://10.8.0.2:5173" }, "an id from the cold read still works");
  } finally {
    release();
    setProbeForTest({ system: SYSTEM });
  }
});

test("the page's read answers from a reading at most 5 s old: an older one is read again before it answers; a slow system is waited out only briefly", async () => {
  await linkNetworks();
  const wifiOnly = (): import("../networks/detect").DetectInput => {
    const sys = SYSTEM();
    return { ...sys, interfaces: { wlan0: sys.interfaces.wlan0 } };
  };
  setProbeForTest({ system: wifiOnly });
  try {
    assert.ok((await linkNetworksFresh()).networks.some((n) => n.id === "tailscale"), "a reading under 5 s old answers as it is");
    ageReadingForTest(5_001);
    assert.ok(!(await linkNetworksFresh()).networks.some((n) => n.id === "tailscale"), "an older one is read again first: Tailscale is gone");
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    setProbeForTest({ system: async () => (await held, SYSTEM()) });
    ageReadingForTest(5_001);
    const t0 = Date.now();
    const slow = await linkNetworksFresh();
    assert.ok(Date.now() - t0 < PAGE_READ_WAIT_MS + 500, "a system read that hangs is waited for at most PAGE_READ_WAIT_MS");
    assert.ok(!slow.networks.some((n) => n.id === "tailscale"), "and the last reading answers");
    release();
  } finally {
    setProbeForTest({ system: SYSTEM });
  }
});

test("which network a request came in on", () => {
  const nets = [
    { id: "tailscale", kind: "tailscale" as const, label: "Tailscale", host: NAME, aliases: ["100.101.1.2", "box"], scheme: "https" as const, carried: [] },
    { id: "wg0 10.8.0.2", kind: "trusted" as const, label: "WireGuard · wg0", host: "10.8.0.2", aliases: [], scheme: "http" as const, carried: [] },
  ];
  const cases: Array<[string | null, string | null, string | null]> = [
    ["10.8.0.2", "10.8.0.2:4800", "wg0 10.8.0.2"],
    [null, `${NAME}:8443`, "tailscale"],
    [null, "100.101.1.2:4800", "tailscale"],
    [null, "localhost:4800", null],
    [null, "sova.example.com", null],
    ["10.9.9.9", "10.9.9.9:4800", null],
  ];
  for (const [trustedAddress, host, want] of cases) assert.equal(hereOf(nets, { trustedAddress, hostname: host ? new URL(`http://${host}`).hostname : null }), want, `${trustedAddress} ${host}`);
});

// ---- the act --------------------------------------------------------------------------------------------------

test("on Tailscale: a running copy's port is served at the secure name, once, and recorded", async () => {
  const a = await carryPort("tailscale", 5173);
  assert.deepEqual(a, { ok: true, url: `https://${NAME}:5173` });
  assert.deepEqual(ts.config.TCP, { "5173": { HTTPS: true } });
  assert.deepEqual(await carryPort("tailscale", 5173), a, "again: the same address");
  assert.equal(ts.writes, 1, "written once");
  assert.deepEqual(readReachRecord().map((e) => [e.network, e.port]), [["tailscale", 5173]]);
  assert.deepEqual(await reachState("tailscale", 5173), { state: "ready", url: `https://${NAME}:5173` });
  assert.deepEqual(await reachState("tailscale", 5174), { state: "idle" });
});

test("refused, changing nothing: a port that is no copy, a stopped copy, production data, Tailscale off or without HTTPS, a port taken", async () => {
  const cases: Array<[string, number, () => void, LinkReachAnswer["code"]]> = [
    ["an arbitrary port", 3000, () => {}, "not-a-copy"],
    ["the main Sova's own port", 4800, () => {}, "not-a-copy"],
    ["a stopped copy", 5180, () => {}, "stopped"],
    ["derived from production", 5190, () => {}, "refused"],
    ["Tailscale not connected", 5173, () => void (ts.running = false), "tailscale-off"],
    ["HTTPS certificates off", 5173, () => void (ts.https = false), "tailscale-refused"],
    ["Tailscale refuses the write", 5173, () => void (ts.refuse = new ServeWriteError("Access denied: serve config denied", 403)), "tailscale-refused"],
    ["another entry on the port", 5173, () => void (ts.config = { TCP: { "5173": { TCPForward: "127.0.0.1:22" } } }), "port-taken"],
  ];
  const said = new Map<string, string>();
  for (const [why, port, setup, code] of cases) {
    ts = { running: true, https: true, config: {}, writes: 0 };
    resetReachForTest();
    setup();
    const before = structuredClone(ts.config);
    const a = await carryPort("tailscale", port);
    assert.equal(a.ok, false, why);
    assert.equal(a.code, code, why);
    assert.ok(a.error && a.error.length > 10, why);
    said.set(why, a.error);
    assert.deepEqual(ts.config, before, `${why}: the serve config as it was`);
    assert.deepEqual(readReachRecord(), [], `${why}: nothing recorded`);
    assert.deepEqual(await reachState("tailscale", port), { state: "failed", code, error: a.error }, why);
  }
  assert.match(said.get("Tailscale refuses the write")!, /operator/, "says what to allow");
});

test("on a trusted network: Sova's forwarder at that address and the copy's port, recorded; a held address and a network that's down are refused", async () => {
  assert.deepEqual(await carryPort("wg0 10.8.0.2", 5173), { ok: true, url: "http://10.8.0.2:5173" });
  assert.deepEqual(await carryPort("wg0 10.8.0.2", 5173), { ok: true, url: "http://10.8.0.2:5173" });
  assert.deepEqual(bound.map((b) => [b.address, b.port]), [["10.8.0.2", 5173]], "bound once, at the network's own address");
  assert.deepEqual((await linkNetworksView()).networks.find((n) => n.id === "wg0 10.8.0.2")!.carried, [5173]);
  bindError = "EADDRINUSE";
  assert.equal((await carryPort("wlan0 192.168.1.20", 5173)).code, "port-taken");
  assert.equal((await carryPort("eth9 10.1.1.1", 5173)).code, "network-down");
  assert.deepEqual(readReachRecord().map((e) => [e.network, e.port]), [["trusted", 5173]]);
});

// ---- letting go -----------------------------------------------------------------------------------------------

test("carried on Tailscale is what Tailscale serves now, whoever made the entry; Sova removes only its own", async () => {
  const tailscaleCarried = () => linkNetworksView().networks.find((n) => n.id === "tailscale")?.carried;
  // The user had served 5174 by hand: carrying finds it there, records nothing, and it counts as carried at once
  // (the live config isn't read again here: a read that fails keeps what the carry learned).
  ts.config = withEntry({}, NAME, 5174);
  assert.deepEqual(await carryPort("tailscale", 5174), { ok: true, url: `https://${NAME}:5174` });
  assert.deepEqual(readReachRecord(), [], "not Sova's: never recorded");
  ts.failRead = true;
  await linkNetworks();
  assert.deepEqual(tailscaleCarried(), [5174]);
  ts.failRead = false;
  // Sova's own entry counts too.
  assert.equal((await carryPort("tailscale", 5173)).ok, true);
  assert.deepEqual(tailscaleCarried(), [5173, 5174]);
  // Both copies stopped: Sova's entry is removed, the hand-made one stays in Tailscale's config; neither is carried.
  writeRegistry("stopped", "stopped");
  await reconcileReach();
  assert.deepEqual(ts.config, withEntry({}, NAME, 5174));
  await linkNetworks();
  assert.deepEqual(tailscaleCarried(), []);
});

test("read from the live config alone: an exact entry on a running copy's port counts; another target, or a port that is no running copy, doesn't", async () => {
  ts.config = withEntry(withEntry(withEntry({}, NAME, 5174), NAME, 3000), NAME, 5180);
  ts.config.Web[`${NAME}:5173`] = { Handlers: { "/": { Proxy: "http://127.0.0.1:9999" } } };
  ts.config.TCP["5173"] = { HTTPS: true };
  await linkNetworks();
  assert.deepEqual(linkNetworksView().networks.find((n) => n.id === "tailscale")?.carried, [5174], "3000 is no copy, 5180 is stopped, 5173 points elsewhere");
});

test("a copy stopped: its carries end, Tailscale's entry and the forwarder; an identical entry Sova didn't make stays", async () => {
  // The user had served 5174 by hand before: carrying finds it there, records nothing.
  ts.config = withEntry({}, NAME, 5174);
  assert.equal((await carryPort("tailscale", 5174)).ok, true);
  assert.equal((await carryPort("tailscale", 5173)).ok, true);
  assert.equal((await carryPort("wg0 10.8.0.2", 5173)).ok, true);
  assert.deepEqual(readReachRecord().map((e) => e.port).sort(), [5173, 5173]);
  writeRegistry("stopped", "stopped");
  await reconcileReach();
  assert.deepEqual(readReachRecord(), []);
  assert.deepEqual(ts.config, withEntry({}, NAME, 5174), "Sova's entry gone, the user's kept");
  assert.equal(bound[0]!.closed, true);
  assert.deepEqual(await reachState("tailscale", 5173), { state: "idle" });
});

test("a restart: the record is brought in line, forwarders bound again, a network gone dropped; Tailscale unreachable keeps its entry for later", async () => {
  writeFileSync(
    reachFile(),
    JSON.stringify({
      version: 1,
      entries: [
        { network: "trusted", address: "10.8.0.2", port: 5173, addedAt: "x" },
        { network: "trusted", address: "10.77.0.1", port: 5173, addedAt: "x" },
        { network: "tailscale", name: NAME, port: 5180, addedAt: "x" },
      ],
    }),
  );
  ts.config = withEntry({}, NAME, 5180);
  ts.failRead = true;
  await reconcileReach();
  assert.deepEqual(bound.map((b) => [b.address, b.port]), [["10.8.0.2", 5173]]);
  assert.deepEqual(readReachRecord().map((e) => (e.network === "trusted" ? e.address : e.network)), ["10.8.0.2", "tailscale"]);
  ts.failRead = false;
  await reconcileReach();
  assert.deepEqual(readReachRecord().map((e) => e.network), ["trusted"]);
  assert.deepEqual(ts.config, {});
});

test("at start a reading is taken, so the first read already has Tailscale; the engine's stop calls for a pass at once", async () => {
  startLinkReach();
  try {
    for (let i = 0; i < 100 && !linkNetworksView().networks.some((n) => n.id === "tailscale"); i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(linkNetworksView().networks.map((n) => n.id), ["tailscale", "wg0 10.8.0.2", "wlan0 192.168.1.20"], "no read asked for it first");
    assert.equal((await carryPort("tailscale", 5173)).ok, true);
    writeRegistry("stopped");
    portsStopped([5173]);
    for (let i = 0; i < 100 && readReachRecord().length; i++) await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(readReachRecord(), []);
    assert.deepEqual(ts.config, {});
  } finally {
    stopLinkReach();
  }
});

test("the 30 s pass runs only while something is carried: none at start with nothing carried, armed by a carry, stopped when it ends", async () => {
  const until = async (ok: () => boolean, what: string) => {
    for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(ok(), what);
  };
  startLinkReach();
  try {
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(linkReachPassArmed(), false, "nothing carried: no pass on a clock");
    assert.equal((await carryPort("tailscale", 5173)).ok, true);
    assert.equal(linkReachPassArmed(), true, "a carry arms it");
    writeRegistry("stopped");
    portsStopped([5173]);
    await until(() => !readReachRecord().length, "the stopped copy's carry ends");
    await until(() => !linkReachPassArmed(), "nothing carried again: the pass stops");
    assert.equal((await carryPort("wg0 10.8.0.2", 5174)).ok, true);
    assert.equal(linkReachPassArmed(), true, "a trusted network's forwarder arms it");
  } finally {
    stopLinkReach();
  }
  assert.equal(linkReachPassArmed(), false, "stopped with the rest");
});

// ---- the routes ------------------------------------------------------------------------------------------------

const app = new Hono();
registerLinkReachRoutes(app);
const PAGE: Record<string, string> = { cookie: `${AUTH_COOKIE}=${token}`, "sec-fetch-site": "same-origin", "content-type": "application/json" };

async function post(headers: Record<string, string | undefined>, env: Record<string, unknown> = {}) {
  const sent = Object.fromEntries(Object.entries({ host: `${NAME}:8443`, ...PAGE, ...headers }).filter((e): e is [string, string] => e[1] !== undefined));
  const incoming = { headers: sent, socket: { remoteAddress: "127.0.0.1" } };
  const res = await app.request(REACH_PATH, { method: "POST", headers: sent, body: JSON.stringify({ network: "tailscale", port: 5173 }) }, { incoming, ...env });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

test("the act passes the user's own page from another device (through tailscale serve) and nothing else", async () => {
  const phone = { "tailscale-user-login": "me@example.com", "x-forwarded-for": "100.101.9.9", origin: `https://${NAME}:8443` };
  assert.deepEqual(await post(phone), { status: 200, body: { ok: true, url: `https://${NAME}:5173` } });
  const refusals: Array<[string, Record<string, string | undefined>, Record<string, unknown>?]> = [
    ["no cookie", { cookie: undefined }],
    ["a script with the token", { cookie: undefined, "x-sova-token": token }],
    ["a chat's mark", { "x-sova-caller": "k" }],
    ["a frame", { "sec-fetch-dest": "iframe" }],
    ["an extension's page", { referer: `https://${NAME}:8443/ext/x/index.html` }],
    ["a cross-site fetch", { "sec-fetch-site": "cross-site" }],
    ["no sec-fetch-site (an old browser)", { "sec-fetch-site": undefined }],
    ["relayed through a peer", { "x-sova-relayed": "1" }],
    ["the peer listener", {}, { meshPeer: { nodeId: "n", label: "p" } }],
  ];
  for (const [why, h, env] of refusals) {
    ts.writes = 0;
    const r = await post({ ...phone, ...h }, env);
    assert.equal(r.status, 403, why);
    assert.equal(ts.writes, 0, why);
  }
});

test("the holding page starts nothing and runs only its own script; the read names the network", async () => {
  const href = reachWaitHref("tailscale", 5173, "/app?x=1#top");
  const res = await app.request(href, { headers: { cookie: PAGE.cookie! } }, { incoming: { headers: {}, socket: {} } });
  assert.equal(res.status, 200);
  const html = await res.text();
  const nonce = /script-src 'nonce-([^']+)'/.exec(res.headers.get("content-security-policy") ?? "")?.[1];
  assert.ok(nonce && html.includes(`<script nonce="${nonce}">`));
  assert.ok(html.includes('"to":"/app?x=1#top"'));
  assert.equal(ts.writes, 0);
  const odd = await app.request(reachWaitHref("tailscale", 5173, "//evil.example/x"), {}, { incoming: { headers: {}, socket: {} } });
  assert.ok((await odd.text()).includes('"to":"/"'), "never another origin");
  await linkNetworks(); // a reading taken (the page's read answers from the last one)
  const view = (await (await app.request(LINK_NETWORKS_PATH, { headers: { host: `${NAME}:8443` } }, { incoming: { headers: {}, socket: {} } })).json()) as LinkNetworksView;
  assert.equal(view.here, "tailscale");
});

test("the sign-in hop: only on the trusted listener of a network the port is carried on, only with the page's cookie; back to that forwarder only", async () => {
  const { markTrusted } = await import("../networks/live");
  assert.equal((await carryPort("wg0 10.8.0.2", 5173)).ok, true);
  const hop = async (incoming: object, headers: Record<string, string>, path = "/api/links/reach/ticket?port=5173&to=%2Fapp%3Fx%3D1") => app.request(path, { headers }, { incoming });
  const on = (address: string) => {
    const inc = { headers: {}, socket: { localAddress: address, remoteAddress: "10.8.0.9" } };
    markTrusted(inc);
    return inc;
  };
  const ok = await hop(on("10.8.0.2"), { cookie: PAGE.cookie! });
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get("location"), "http://10.8.0.2:5173/__sova/reach-ticket?t=t&to=%2Fapp%3Fx%3D1");
  assert.equal((await hop(on("10.8.0.2"), { "x-sova-token": token })).status, 401, "a script's token");
  assert.equal((await hop({ headers: {}, socket: { localAddress: "10.8.0.2" } }, { cookie: PAGE.cookie! })).status, 404, "not a trusted listener");
  assert.equal((await hop(on("192.168.1.20"), { cookie: PAGE.cookie! })).status, 404, "not carried on that network");
  assert.equal((await hop(on("10.8.0.2"), { cookie: PAGE.cookie! }, "/api/links/reach/ticket?port=5174")).status, 404, "another port");
  const away = await hop(on("10.8.0.2"), { cookie: PAGE.cookie! }, "/api/links/reach/ticket?port=5173&to=%2F%2Fevil.example");
  assert.equal(away.headers.get("location"), "http://10.8.0.2:5173/__sova/reach-ticket?t=t&to=%2F");
});
