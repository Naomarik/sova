import { request } from "node:http";
import { join } from "node:path";
import type { LinkCopyPort, LinkNetwork, LinkNetworksView, LinkReachAnswer, LinkReachCode, LinkReachState } from "../../shared/link-reach";
import type { DetectedNetwork } from "../../shared/networks";
import { AUTH_COOKIE, authListenPort, presentsPageCookie } from "../auth";
import { detectedNetworks } from "../networks/listeners";
import { onOpenTrustedChange, openTrusted, type OpenTrusted } from "../networks/live";
import { detectNetworks } from "../networks/probe";
import { cidrContains, parseCidr } from "../networks/ranges";
import { stateRoot } from "../state-root";
import { readStore, writeJsonStore } from "../state-file";
import { startForwarder, type Forwarder } from "./forwarder";
import { currentCopyPorts } from "./ports";
import { addServeEntry, entryState, removeServeEntry, serveRefusalWords, serveWriter, type ServeConfig, type ServeSelf } from "./serve";
import { setPortsStoppedHook } from "./stopped";

// A copy's port carried to another network for a localhost link opened from another device: on Tailscale as a
// serve entry on this computer's secure name, on a trusted network as Sova's own forwarder at that network's
// address. Only on the user's own click (the route checks it), only for a running copy's port. Every carry Sova
// made is recorded in `<state root>/link-reach.json`; it ends when the copy's service is stopped or the copy is torn
// down (each engine stop calls for a pass), and at startup and every 30 s the record is brought in line: a port
// whose service is no longer wanted running is let go, a forwarder the restart lost is bound again. An entry Sova didn't make is never
// changed or removed.

const TAILSCALE_V4 = parseCidr("100.64.0.0/10")!;
const TAILSCALE_V6 = parseCidr("fd7a:115c:a1e0::/48")!;
const isTailscaleAddress = (a: string): boolean => cidrContains(TAILSCALE_V4, a) || cidrContains(TAILSCALE_V6, a);
const hostOf = (a: string): string => (a.includes(":") ? `[${a}]` : a);

// ---- the record ----------------------------------------------------------------------------------------------

export type ReachEntry = { network: "tailscale"; name: string; port: number; addedAt: string } | { network: "trusted"; address: string; port: number; addedAt: string };

export const reachFile = (): string => join(stateRoot(), "link-reach.json");

function parseRecord(raw: unknown): { ok: true; value: ReachEntry[]; dropped?: number } | { ok: false; why: string; newer?: true } {
  const r = raw as { version?: unknown; entries?: unknown };
  if (!r || typeof r !== "object" || !Array.isArray(r.entries)) return { ok: false, why: "no entries list" };
  if (typeof r.version === "number" && r.version > 1) return { ok: false, why: `version ${r.version}`, newer: true };
  const out: ReachEntry[] = [];
  let dropped = 0;
  for (const e of r.entries as Record<string, unknown>[]) {
    const port = Number(e?.port);
    const addedAt = typeof e?.addedAt === "string" ? e.addedAt : new Date(0).toISOString();
    if (!Number.isInteger(port) || port <= 0 || port > 65535) dropped++;
    else if (e.network === "tailscale" && typeof e.name === "string" && e.name) out.push({ network: "tailscale", name: e.name, port, addedAt });
    else if (e.network === "trusted" && typeof e.address === "string" && e.address) out.push({ network: "trusted", address: e.address, port, addedAt });
    else dropped++;
  }
  return { ok: true, value: out, ...(dropped ? { dropped } : {}) };
}

export function readReachRecord(): ReachEntry[] {
  const r = readStore(reachFile(), parseRecord, { label: "link reach" });
  return r.state === "ok" ? r.value : [];
}

function writeRecord(entries: ReachEntry[]): void {
  writeJsonStore(reachFile(), { version: 1, entries }, { mode: 0o600, pretty: true });
  armPass();
}

const sameEntry = (a: ReachEntry, b: ReachEntry): boolean =>
  a.port === b.port && a.network === b.network && (a.network === "tailscale" ? a.name === (b as typeof a).name : a.address === (b as { address: string }).address);

function record(e: ReachEntry): void {
  const all = readReachRecord();
  if (all.some((x) => sameEntry(x, e))) return;
  writeRecord([...all, e]);
}

function forget(e: ReachEntry): void {
  const all = readReachRecord();
  const next = all.filter((x) => !sameEntry(x, e));
  if (next.length !== all.length) writeRecord(next);
}

// ---- this computer's networks, as the menu offers them --------------------------------------------------------

/** Tailscale as last asked (30 s), so a page reading the list now and then never waits on tailscaled. */
let selfCache: { at: number; self: ServeSelf | null; error?: string } | null = null;
const SELF_MS = 30_000;

async function tailscaleSelf(force = false): Promise<{ self: ServeSelf | null; error?: string }> {
  if (!force && selfCache && Date.now() - selfCache.at < SELF_MS) return selfCache;
  try {
    selfCache = { at: Date.now(), self: await serveWriter().self() };
  } catch (err) {
    selfCache = { at: Date.now(), self: null, error: err instanceof Error ? err.message : String(err) };
  }
  return selfCache;
}

/** Tests: forget what Tailscale said, every forwarder and every attempt. */
export function resetReachForTest(): void {
  selfCache = null;
  base = null;
  served = null;
  for (const f of forwarders.values()) f.close();
  forwarders.clear();
  attempts.clear();
  chains.clear();
}

const HTTPS_OFF = "Tailscale's HTTPS certificates are off for your tailnet. Turn on HTTPS in the Tailscale admin console (DNS page), then try again.";
const TAILSCALE_OFF = "Tailscale isn't connected on this computer.";

/** A trusted listener's network id: the detected network's own id when Sova lists it, else `trusted <address>`. */
function trustedId(t: OpenTrusted, detected: readonly DetectedNetwork[]): string {
  return detected.find((n) => n.address === t.address)?.id ?? `trusted ${t.address}`;
}

/** This computer's networks: the trusted listeners' last reading, and the system's now (5 s cache). */
async function knownNetworks(): Promise<DetectedNetwork[]> {
  const detected = await detectNetworks().catch(() => [] as DetectedNetwork[]);
  const listed = detectedNetworks();
  return [...listed, ...detected.filter((d) => !listed.some((l) => l.id === d.id))];
}

const forwarders = new Map<string, Forwarder>();
const fkey = (address: string, port: number): string => `${address}|${port}`;

/** What the system and Tailscale said last: the page's read answers from it at once and never waits on either. */
let base: { at: number; all: DetectedNetwork[]; self: ServeSelf | null } | null = null;
let baseRun: Promise<void> | null = null;
const BASE_MS = 5_000;

/** The ports Tailscale serves now exactly as a copy's entry (`serve --https=<port> http://127.0.0.1:<port>`) on this
    computer's secure name, whoever made each: from the last read of the live serve config, kept in step with Sova's own
    adds and removals between reads. Null until a read succeeds: Sova's record stands in. */
let served: { name: string; ports: Set<number> } | null = null;

/** The ports a serve config holds as a copy's exact entry on this name. */
export function servedPorts(config: ServeConfig, name: string): Set<number> {
  const out = new Set<number>();
  for (const key of Object.keys(config.TCP ?? {})) {
    const port = Number(key);
    if (Number.isInteger(port) && port > 0 && entryState(config, name, port) === "same") out.add(port);
  }
  return out;
}

/** Read the system's networks and Tailscale again (one read at a time); resolves when the reading is in. */
function refreshBase(): Promise<void> {
  baseRun ??= (async () => {
    const all = await knownNetworks();
    const self = all.some((n) => n.kind === "tailscale") ? (await tailscaleSelf()).self : null;
    if (self?.name && self.running) {
      try {
        served = { name: self.name, ports: servedPorts((await serveWriter().read()).config, self.name) };
      } catch {
        // tailscaled not answering: the last reading stands.
      }
    } else served = null;
    base = { at: Date.now(), all, self };
  })()
    .catch((err) => console.warn(`[link-reach] network read failed: ${err instanceof Error ? err.message : String(err)}`))
    .finally(() => (baseRun = null));
  return baseRun;
}

/** The networks as last read, each with the copy ports carried there now: Tailscale (its secure name) first, then
    each trusted network Sova listens on, VPNs before Wi-Fi and wired. Never waits: before the first reading only the
    trusted listeners are known. */
function assembleNetworks(): LinkNetwork[] {
  const out: LinkNetwork[] = [];
  const all = base?.all ?? [];
  const self = base?.self;
  if (self?.name) {
    // Every running copy's port Tailscale serves as its entry, Sova's or one made by hand (the record only says which
    // Sova may remove); before the live config was read, Sova's record.
    const running = new Set(currentCopyPorts(ownPorts()).filter((p) => p.state === "running").map((p) => p.port));
    const recorded = readReachRecord().filter((e): e is Extract<ReachEntry, { network: "tailscale" }> => e.network === "tailscale" && e.name === self.name).map((e) => e.port);
    const live = served?.name === self.name ? [...served.ports] : recorded;
    const carried = live.filter((p) => running.has(p));
    const short = self.name.split(".")[0]!;
    out.push({
      id: "tailscale",
      kind: "tailscale",
      label: "Tailscale",
      host: self.name,
      aliases: [...new Set([...self.addresses, ...all.filter((n) => n.kind === "tailscale").map((n) => n.address), ...(short && short !== self.name ? [short] : [])])],
      scheme: "https",
      carried: [...new Set(carried)].sort((a, b) => a - b),
      ...(!self.running ? { refused: TAILSCALE_OFF } : !self.https ? { refused: HTTPS_OFF } : {}),
    });
  }
  const trusted = [...openTrusted()].map((t) => ({ t, net: all.find((n) => n.address === t.address) }));
  trusted.sort((a, b) => Number(b.net?.vpn ?? true) - Number(a.net?.vpn ?? true));
  for (const { t, net } of trusted) {
    out.push({
      id: trustedId(t, all),
      kind: "trusted",
      label: t.label ?? t.address,
      host: t.address,
      aliases: [],
      scheme: "http",
      ...(net?.kind === "tailscale" || isTailscaleAddress(t.address) ? { tailscaleAddress: true } : {}),
      carried: [...forwarders.values()].filter((f) => f.address === t.address).map((f) => f.port).sort((a, b) => a - b),
    });
  }
  return out;
}

/** The networks from a fresh reading (waits for it): for the act and the holding page's poll. */
export async function linkNetworks(): Promise<LinkNetwork[]> {
  await refreshBase();
  return assembleNetworks();
}

/** The networks as last read, at once; a reading older than 5 s (or none yet) is taken again in the background. */
export function linkNetworksNow(): LinkNetwork[] {
  if (!base || Date.now() - base.at > BASE_MS) void refreshBase();
  return assembleNetworks();
}

/** How long a page's read waits for a fresh reading of the networks (an `ip` route read takes milliseconds; a slow
    tailscaled is not waited out: the last reading answers then, and the fresh one lands for the next read). */
export const PAGE_READ_WAIT_MS = 1_000;

/** The page's read: the networks as read at most 5 s ago. An older reading (or none) is taken again first, waited for up
    to PAGE_READ_WAIT_MS: nothing reads the networks on a clock, so the page's own ask is what keeps them fresh. */
export async function linkNetworksFresh(at: RequestPlace = { trustedAddress: null, hostname: null }): Promise<LinkNetworksView> {
  if (!base || Date.now() - base.at > BASE_MS) {
    let wait: NodeJS.Timeout | undefined;
    await Promise.race([refreshBase(), new Promise<void>((r) => (wait = setTimeout(r, PAGE_READ_WAIT_MS)))]);
    clearTimeout(wait);
  }
  return linkNetworksView(at);
}

/** Tests: the last reading as if taken `ms` earlier. */
export function ageReadingForTest(ms: number): void {
  if (base) base = { ...base, at: base.at - ms };
}

/** The main Sova's own ports: never a copy's. */
const ownPorts = (): Set<number> => new Set([authListenPort()]);

/** How a request reached Sova: the trusted listener's own address it came in at, else the Host it named. */
export interface RequestPlace {
  trustedAddress: string | null;
  hostname: string | null;
}

/** The network a request came in on: the trusted listener's, or Tailscale when its Host is the secure name or one
    of its aliases; null at the computer itself or on any other address. */
export function hereOf(networks: readonly LinkNetwork[], at: RequestPlace): string | null {
  if (at.trustedAddress) return networks.find((n) => n.kind === "trusted" && n.host === at.trustedAddress)?.id ?? null;
  const h = at.hostname?.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!h) return null;
  return networks.find((n) => n.kind === "tailscale" && (n.host === h || n.aliases.includes(h)))?.id ?? null;
}

/** The networks from the last reading, at once (linkNetworksFresh is the page's read). */
export function linkNetworksView(at: RequestPlace = { trustedAddress: null, hostname: null }): LinkNetworksView {
  const networks = linkNetworksNow();
  return { sovaPort: authListenPort(), networks, copies: currentCopyPorts(ownPorts()), here: hereOf(networks, at) };
}

// ---- carrying -------------------------------------------------------------------------------------------------

type Outcome = { ok: true; url: string; changed: boolean; warning?: string } | { ok: false; code: LinkReachCode; error: string };

const fail = (code: LinkReachCode, error: string): Outcome => ({ ok: false, code, error });

/** The last request per network and port, for the holding page. */
const attempts = new Map<string, { state: "working" | "ready" | "failed"; outcome?: Outcome }>();
const akey = (network: string, port: number): string => `${network}|${port}`;
/** One carry at a time per port (two networks' writes don't race on one copy either). */
const chains = new Map<number, Promise<unknown>>();

/** Whether a copy answering on loopback refuses a Host of this name (Vite's allowedHosts answers 403 "Blocked request"). */
export type HostProbe = (port: number, host: string) => Promise<boolean>;
const realHostProbe: HostProbe = (port, host) =>
  new Promise((resolve) => {
    const req = request({ host: "127.0.0.1", port, path: "/", method: "GET", headers: { Host: host, Accept: "text/html" }, timeout: 3000 }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (d: string) => {
        if (body.length < 4096) body += d;
      });
      res.on("end", () => resolve(res.statusCode === 403 && /blocked request|not allowed|allowedHosts|invalid host/i.test(body)));
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(false));
    req.end();
  });
let hostProbe: HostProbe = realHostProbe;
/** Tests: a stand-in for the Host check probe (the unit tier dials nothing). */
export function setHostProbeForTest(p: HostProbe | null): void {
  hostProbe = p ?? realHostProbe;
}

/** Tests: how a forwarder starts (the unit tier binds nothing). */
let forwarderStart: typeof startForwarder = startForwarder;
export function setForwarderStartForTest(f: typeof startForwarder | null): void {
  forwarderStart = f ?? startForwarder;
}

function copyCheck(port: number): Outcome | LinkCopyPort {
  const copy = currentCopyPorts(ownPorts()).find((p) => p.port === port);
  if (!copy) return fail("not-a-copy", `Port ${port} isn't a copy Sova started, so it is never opened from other devices.`);
  if (copy.refused) return fail("refused", copy.refused);
  if (copy.state !== "running") return fail("stopped", `${copy.name ?? `Port ${port}`} is stopped. Start it first.`);
  return copy;
}

async function carryTailscale(port: number): Promise<Outcome> {
  const { self, error } = await tailscaleSelf(true);
  if (!self || !self.running || !self.name) return fail("tailscale-off", error && !self ? `${TAILSCALE_OFF} (${error})` : TAILSCALE_OFF);
  if (!self.https) return fail("tailscale-refused", HTTPS_OFF);
  const url = `https://${self.name}:${port}`;
  let r: Awaited<ReturnType<typeof addServeEntry>>;
  try {
    r = await addServeEntry(serveWriter(), self.name, port);
  } catch (err) {
    return fail("tailscale-refused", serveRefusalWords(err));
  }
  if ("taken" in r) return fail("port-taken", `Tailscale already serves something else on port ${port} of this computer. Sova leaves it as it is; free the port in Tailscale (tailscale serve status) to open this copy there.`);
  if (r.added) record({ network: "tailscale", name: self.name, port, addedAt: new Date().toISOString() });
  // Served now, Sova's entry or one found there: the page's read lists it at once.
  if (served?.name === self.name) served.ports.add(port);
  else {
    const recorded = readReachRecord().filter((e) => e.network === "tailscale" && e.name === self.name).map((e) => e.port);
    served = { name: self.name, ports: new Set([...recorded, port]) };
  }
  const refusesName = await hostProbe(port, `${self.name}:${port}`).catch(() => false);
  return {
    ok: true,
    url,
    changed: r.added,
    ...(refusesName ? { warning: `This copy refuses the name ${self.name}: it checks the Host it is opened at. Allow that name in the copy's settings (Vite: server.allowedHosts), then reload.` } : {}),
  };
}

async function carryTrusted(network: string, port: number): Promise<Outcome> {
  // The ids the page was given come from the last reading; only an interface's id with no reading yet waits for one.
  if (!base && !network.startsWith("trusted ")) await refreshBase();
  const detected = base?.all ?? detectedNetworks();
  // Either form of its id: a read answered before the first reading named it by address.
  const t = openTrusted().find((x) => trustedId(x, detected) === network || `trusted ${x.address}` === network);
  if (!t) return fail("network-down", "That network isn't up now, or Sova no longer listens on it.");
  const key = fkey(t.address, port);
  const url = `http://${hostOf(t.address)}:${port}`;
  if (forwarders.has(key)) return { ok: true, url, changed: false };
  try {
    forwarders.set(key, await bindForwarder(t, port));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EADDRINUSE") return fail("port-taken", `Something already listens at ${hostOf(t.address)}:${port} (the copy may listen on every network itself). Sova leaves it as it is.`);
    return fail("failed", `Sova couldn't listen at ${hostOf(t.address)}:${port}: ${(err as Error).message}`);
  }
  record({ network: "trusted", address: t.address, port, addedAt: new Date().toISOString() });
  return { ok: true, url, changed: true };
}

const bindForwarder = (t: OpenTrusted, port: number): Promise<Forwarder> =>
  forwarderStart({ address: t.address, port, ranges: t.ranges, sovaPort: t.port, signedIn: presentsPageCookie, mainCookie: AUTH_COOKIE });

/** Make a running copy's port reachable on one network (the route has checked it is the user's own click). */
export async function carryPort(network: string, port: number): Promise<LinkReachAnswer> {
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return { ok: false, code: "not-a-copy", error: "That isn't a port." };
  const key = akey(network, port);
  attempts.set(key, { state: "working" });
  const run = async (): Promise<Outcome> => {
    const copy = copyCheck(port);
    if ("ok" in copy) return copy;
    if (network === "tailscale") return carryTailscale(port);
    return carryTrusted(network, port);
  };
  const before = chains.get(port) ?? Promise.resolve();
  const p = before.then(run, run).catch((err): Outcome => fail("failed", err instanceof Error ? err.message : String(err)));
  chains.set(port, p);
  const outcome = await p;
  if (chains.get(port) === p) chains.delete(port);
  attempts.set(key, { state: outcome.ok ? "ready" : "failed", outcome });
  if (outcome.ok) console.log(`[link-reach] port ${port} open on ${network === "tailscale" ? "Tailscale" : network}${outcome.changed ? "" : " (already)"}`);
  return outcome.ok
    ? { ok: true, url: outcome.url, ...(outcome.warning ? { warning: outcome.warning } : {}) }
    : { ok: false, code: outcome.code, error: outcome.error };
}

/** What the holding page polls. */
export async function reachState(network: string, port: number): Promise<LinkReachState> {
  const a = attempts.get(akey(network, port));
  if (a?.state === "working") return { state: "working" };
  if (a?.outcome) {
    const o = a.outcome;
    return o.ok ? { state: "ready", url: o.url, ...(o.warning ? { warning: o.warning } : {}) } : { state: "failed", code: o.code, error: o.error };
  }
  // Carried before this page asked (another device's click, or before a restart): ready at once.
  const net = (await linkNetworks()).find((n) => n.id === network);
  if (net?.carried.includes(port)) return { state: "ready", url: `${net.scheme}://${hostOf(net.host)}:${port}` };
  return { state: "idle" };
}

// ---- letting go -----------------------------------------------------------------------------------------------

async function release(e: ReachEntry): Promise<boolean> {
  if (e.network === "trusted") {
    const f = forwarders.get(fkey(e.address, e.port));
    f?.close();
    forwarders.delete(fkey(e.address, e.port));
    forget(e);
    return true;
  }
  try {
    // Only an entry still exactly as Sova made it is removed; one changed by hand meanwhile is left alone.
    if (await removeServeEntry(serveWriter(), e.name, e.port)) served?.ports.delete(e.port);
    forget(e);
    return true;
  } catch (err) {
    // Tailscale not answering: kept on the record, tried again at the next pass.
    console.warn(`[link-reach] couldn't remove Tailscale's entry for port ${e.port}: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

/** Bring the record in line with what runs: a port whose copy no longer runs is let go; a trusted network that is
    gone takes its forwarders with it; a forwarder the record holds but this process lacks (a restart) is bound again. */
export async function reconcileReach(): Promise<void> {
  const entries = readReachRecord();
  if (!entries.length && !forwarders.size) return;
  const running = new Set(currentCopyPorts(ownPorts()).filter((p) => p.state === "running" && !p.refused).map((p) => p.port));
  for (const k of [...attempts.keys()]) if (!running.has(Number(k.split("|").pop()))) attempts.delete(k);
  for (const e of entries) {
    if (!running.has(e.port)) {
      await release(e);
      continue;
    }
    if (e.network !== "trusted") continue;
    const t = openTrusted().find((x) => x.address === e.address);
    const key = fkey(e.address, e.port);
    const f = forwarders.get(key);
    if (!t) {
      f?.close();
      forwarders.delete(key);
      forget(e);
      continue;
    }
    if (f) f.setRanges(t.ranges);
    else {
      try {
        forwarders.set(key, await bindForwarder(t, e.port));
      } catch (err) {
        console.warn(`[link-reach] couldn't listen again at ${hostOf(e.address)}:${e.port}: ${(err as Error).message}`);
      }
    }
  }
  // A forwarder no entry holds (its record was removed by hand): closed.
  const kept = readReachRecord();
  for (const [key, f] of forwarders) if (!kept.some((e) => e.network === "trusted" && fkey(e.address, e.port) === key)) {
    f.close();
    forwarders.delete(key);
  }
}

/** A trusted network stopped (Stop Trusting, or it went down) or its ranges changed: each forwarder on it closes in
    the same moment as Sova's own listener there, and leaves the record; one whose network stays takes its new ranges. */
function followTrusted(list: readonly OpenTrusted[]): void {
  for (const [key, f] of [...forwarders]) {
    const t = list.find((x) => x.address === f.address);
    if (t) {
      f.setRanges(t.ranges);
      continue;
    }
    f.close();
    forwarders.delete(key);
    try {
      forget({ network: "trusted", address: f.address, port: f.port, addedAt: "" });
    } catch (err) {
      console.warn(`[link-reach] couldn't update the record: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
onOpenTrustedChange(followTrusted);

/** The forwarder at this address and port (the sign-in hop mints its ticket), or undefined. */
export const forwarderAt = (address: string, port: number): Forwarder | undefined => forwarders.get(fkey(address, port));

let timer: NodeJS.Timeout | null = null;
let passing: Promise<void> = Promise.resolve();
const pass = (): Promise<void> => (passing = passing.then(reconcileReach, reconcileReach).catch((err) => console.warn(`[link-reach] reconcile failed: ${err instanceof Error ? err.message : String(err)}`)));

let soon: NodeJS.Timeout | null = null;

/** The 30 s pass runs only while something is carried (a record entry or a forwarder): with nothing carried it has
    nothing to bring in line, and a carry made or let go arms or stops it (writeRecord). */
function armPass(): void {
  if (!started) return;
  const wanted = forwarders.size > 0 || readReachRecord().length > 0;
  if (wanted && !timer) {
    timer = setInterval(() => void pass().then(armPass), 30_000);
    timer.unref();
  } else if (!wanted && timer) {
    clearInterval(timer);
    timer = null;
  }
}
let started = false;
/** Whether the 30 s pass is armed (tests). */
export const linkReachPassArmed = (): boolean => timer !== null;

/** At startup: a pass and a reading of the networks now; then the pass every 30 s while something is carried (armPass).
    The menu's networks are read again when a page asks (linkNetworksFresh: older than 5 s, read before it answers),
    never on a clock. A service's stop calls in at once: a pass a moment later, once the engine has recorded it stopped (a
    restart, which keeps it wanted running, keeps its carries). */
export function startLinkReach(): void {
  setPortsStoppedHook(() => {
    if (soon) return;
    soon = setTimeout(() => {
      soon = null;
      void pass();
    }, 250);
    soon.unref();
  });
  // The page's read answers from the last reading: one taken now (in the background, never awaited), so the first menu
  // after a start already offers every network.
  void refreshBase();
  started = true;
  void pass().then(armPass);
}

export function stopLinkReach(): void {
  started = false;
  if (timer) clearInterval(timer);
  timer = null;
  if (soon) clearTimeout(soon);
  soon = null;
  setPortsStoppedHook(null);
  for (const f of forwarders.values()) f.close();
  forwarders.clear();
}
