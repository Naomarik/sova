import { localApiExchange } from "../mesh/localapi";

// Tailscale's serve config, for a copy's port opened from another device on Tailscale: the entry that
// `tailscale serve --bg --https=<port> http://127.0.0.1:<port>` makes, written through LocalAPI's serve-config
// (read with its ETag, written back with If-Match, so an edit made meanwhile is never overwritten). The edits are
// pure over the config, and the LocalAPI side is one injectable writer: tests never reach a real tailscaled.

/** The parts of ipn.ServeConfig this touches; everything else is kept as read. */
export interface ServeConfig {
  TCP?: Record<string, { HTTPS?: boolean; HTTP?: boolean; TCPForward?: string; [k: string]: unknown } | null>;
  Web?: Record<string, { Handlers?: Record<string, { Proxy?: string; Path?: string; Text?: string; [k: string]: unknown } | null> | null; [k: string]: unknown } | null>;
  AllowFunnel?: Record<string, boolean>;
  [k: string]: unknown;
}

/** This node, as serving needs it. */
export interface ServeSelf {
  /** Tailscaled answers and is connected (BackendState Running). */
  running: boolean;
  /** The node's MagicDNS name, no trailing dot ("" when unknown). */
  name: string;
  /** HTTPS certificates are on for the tailnet (status CertDomains holds the name). */
  https: boolean;
  /** Its Tailscale addresses (100.x, fd7a:…). */
  addresses: string[];
}

/** A refused write, with tailscaled's status. */
export class ServeWriteError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ServeWriteError";
  }
}

export interface ServeWriter {
  self(): Promise<ServeSelf>;
  read(): Promise<{ config: ServeConfig; etag: string | null }>;
  /** Write the whole config; a 412 (the config changed since the read) throws ServeWriteError 412. */
  write(config: ServeConfig, etag: string | null): Promise<void>;
}

/** The handler target for a copy's port: always loopback IPv4, as the copy listens. */
export const proxyTarget = (port: number): string => `http://127.0.0.1:${port}`;
const webKey = (name: string, port: number): string => `${name}:${port}`;

export type EntryState = "absent" | "same" | "foreign";

/** What the config holds at this port: nothing, exactly the entry Sova would make, or anything else (another
    handler, another target, plain TCP, a Funnel). */
export function entryState(config: ServeConfig, name: string, port: number): EntryState {
  const tcp = config.TCP?.[String(port)];
  const web = config.Web?.[webKey(name, port)];
  if (!tcp && !web) return "absent";
  const handlers = web?.Handlers ? Object.entries(web.Handlers) : [];
  const same =
    !!tcp && tcp.HTTPS === true && !tcp.TCPForward && !tcp.HTTP &&
    handlers.length === 1 && handlers[0]![0] === "/" && handlers[0]![1]?.Proxy === proxyTarget(port) &&
    !config.AllowFunnel?.[webKey(name, port)];
  return same ? "same" : "foreign";
}

/** The config with Sova's entry for this port added (the caller has seen it absent). */
export function withEntry(config: ServeConfig, name: string, port: number): ServeConfig {
  return {
    ...config,
    TCP: { ...(config.TCP ?? {}), [String(port)]: { HTTPS: true } },
    Web: { ...(config.Web ?? {}), [webKey(name, port)]: { Handlers: { "/": { Proxy: proxyTarget(port) } } } },
  };
}

/** The config without this port's entry, only when it is still exactly Sova's; otherwise unchanged (null). */
export function withoutEntry(config: ServeConfig, name: string, port: number): ServeConfig | null {
  if (entryState(config, name, port) !== "same") return null;
  const TCP = { ...(config.TCP ?? {}) };
  const Web = { ...(config.Web ?? {}) };
  delete TCP[String(port)];
  delete Web[webKey(name, port)];
  const out: ServeConfig = { ...config, TCP, Web };
  if (!Object.keys(TCP).length) delete out.TCP;
  if (!Object.keys(Web).length) delete out.Web;
  return out;
}

const header = (h: Record<string, string | string[] | undefined>, name: string): string | null => {
  const v = h[name.toLowerCase()];
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
};

/** Parse a LocalAPI status body for serving (exported for tests). */
export function parseServeSelf(raw: unknown): ServeSelf {
  const r = (raw ?? {}) as { BackendState?: unknown; Self?: { DNSName?: unknown; TailscaleIPs?: unknown }; CertDomains?: unknown };
  const name = typeof r.Self?.DNSName === "string" ? r.Self.DNSName.replace(/\.$/, "").toLowerCase() : "";
  const certs = Array.isArray(r.CertDomains) ? r.CertDomains.filter((d): d is string => typeof d === "string").map((d) => d.replace(/\.$/, "").toLowerCase()) : [];
  const addresses = Array.isArray(r.Self?.TailscaleIPs) ? r.Self.TailscaleIPs.filter((a): a is string => typeof a === "string").map((a) => a.toLowerCase()) : [];
  return { running: r.BackendState === "Running", name, https: !!name && certs.includes(name), addresses };
}

/** The real writer: this host's tailscaled through LocalAPI. */
export const localApiServe: ServeWriter = {
  async self() {
    const res = await localApiExchange("status?peers=false");
    if (res.status !== 200) throw new ServeWriteError(`tailscaled status: ${res.status} ${res.body.trim().slice(0, 200)}`, res.status);
    return parseServeSelf(JSON.parse(res.body));
  },
  async read() {
    const res = await localApiExchange("serve-config");
    if (res.status !== 200) throw new ServeWriteError(`tailscaled serve-config: ${res.status} ${res.body.trim().slice(0, 200)}`, res.status);
    const text = res.body.trim();
    const parsed: unknown = text && text !== "null" ? JSON.parse(text) : {};
    return { config: parsed && typeof parsed === "object" ? (parsed as ServeConfig) : {}, etag: header(res.headers, "etag") };
  },
  async write(config, etag) {
    const res = await localApiExchange("serve-config", { method: "POST", body: JSON.stringify(config), headers: etag ? { "If-Match": etag } : {} });
    if (res.status < 200 || res.status >= 300) throw new ServeWriteError(res.body.trim().slice(0, 300) || `serve-config ${res.status}`, res.status);
  },
};

let writer: ServeWriter = localApiServe;
export const serveWriter = (): ServeWriter => writer;
/** Tests: a stand-in tailscaled; null puts the real one back. */
export function setServeWriterForTest(w: ServeWriter | null): void {
  writer = w ?? localApiServe;
}

/** A refused write in words a person can act on. */
export function serveRefusalWords(err: unknown): string {
  const status = err instanceof ServeWriteError ? err.status : 0;
  const msg = err instanceof Error ? err.message : String(err);
  if (status === 403 || /access denied|permission|operator/i.test(msg))
    return "Tailscale lets only its operator change what it serves. Run `sudo tailscale set --operator=$USER` once on this computer, then try again.";
  if (/funnel|serve.*not.*(allowed|enabled)|not allowed/i.test(msg)) return `Tailscale refused to serve it: ${msg}. Allow Tailscale Serve for this computer in the Tailscale admin console, then try again.`;
  return `Tailscale refused to serve it: ${msg}`;
}

/** Add Sova's entry for a port (read, check, write with the read's ETag; one retry when it changed meanwhile).
    `added`: false when exactly that entry was there already; throws "foreign" when the port is taken. */
export async function addServeEntry(w: ServeWriter, name: string, port: number): Promise<{ added: boolean } | { taken: true }> {
  for (let attempt = 0; ; attempt++) {
    const { config, etag } = await w.read();
    const state = entryState(config, name, port);
    if (state === "same") return { added: false };
    if (state === "foreign") return { taken: true };
    try {
      await w.write(withEntry(config, name, port), etag);
      return { added: true };
    } catch (err) {
      if (attempt === 0 && err instanceof ServeWriteError && err.status === 412) continue;
      throw err;
    }
  }
}

/** Remove Sova's entry for a port, only when it is still exactly Sova's: false when nothing was removed. */
export async function removeServeEntry(w: ServeWriter, name: string, port: number): Promise<boolean> {
  for (let attempt = 0; ; attempt++) {
    const { config, etag } = await w.read();
    const next = withoutEntry(config, name, port);
    if (!next) return false;
    try {
      await w.write(next, etag);
      return true;
    } catch (err) {
      if (attempt === 0 && err instanceof ServeWriteError && err.status === 412) continue;
      throw err;
    }
  }
}
