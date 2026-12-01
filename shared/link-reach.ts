// Localhost links that open from another device (§app.outside-links/opening): what the page reads about this
// computer's networks, and the bodies of making a copy reachable on one. Types and two pure helpers; DOM- and
// Solid-free.
//
// GET  LINK_NETWORKS_PATH                     → LinkNetworksView (any signed-in page; read-only)
// POST REACH_PATH  LinkReachBody              → LinkReachAnswer (only the user's own click in their page, any device)
// GET  REACH_WAIT_PATH?network=&port=&to=     → the holding page "Making this copy reachable…" (starts nothing): it
//                                               polls REACH_STATE_PATH, then replaces itself with url + to
// GET  REACH_STATE_PATH?network=&port=        → LinkReachState
// A copy is reachable at the same port on every network: `${scheme}://${host}:${port}` + path.

/** One network this computer is on now, as a link's menu offers it ("Open on <label>"). */
export interface LinkNetwork {
  /** Opaque: "tailscale" for the Tailscale secure name; a trusted network's own id otherwise. */
  id: string;
  kind: "tailscale" | "trusted";
  /** The Access page's words for it: "Tailscale", "WireGuard · wg0", "Wi-Fi · wlan0". */
  label: string;
  /** The name or address a device on it uses for this computer: the ts.net name, or the trusted address (an IPv6 one unbracketed). */
  host: string;
  /** Other hostnames that mean this network (Tailscale's 100.x and fd7a: addresses, its short name); compared to the page's hostname. */
  aliases: string[];
  /** https only on the ts.net name; http on a trusted VPN or LAN. */
  scheme: "https" | "http";
  /** A trusted network whose address is Tailscale's own 100.x (or fd7a:): never offered for a running copy. */
  tailscaleAddress?: boolean;
  /** The copy ports reachable on this network right now. */
  carried: number[];
  /** Why nothing can be made reachable here (Tailscale off, HTTPS certificates off), in a sentence. */
  refused?: string;
}

/** A port of a copy, or a shared service, Sova started. */
export interface LinkCopyPort {
  port: number;
  state: "running" | "stopped";
  /** The copy's name and service, for the row ("feat/x · web"). */
  name?: string;
  /** Why it is never made reachable (derived from production data), in a sentence. */
  refused?: string;
}

/** GET /api/links/networks: any signed-in page, read-only. */
export interface LinkNetworksView {
  /** Main Sova's own loopback port: a link to it opens in the Sova the page is in. */
  sovaPort: number;
  /** Only the networks that are up: Tailscale first, then trusted VPNs, then Wi-Fi and wired. */
  networks: LinkNetwork[];
  /** Ports of copies and shared services Sova started, running or stopped; never the main Sova's own. */
  copies: LinkCopyPort[];
  /** The network the request came in on (a LinkNetwork id), or null: at the computer itself, or an address that is none of these. */
  here: string | null;
}

/** POST /api/links/reach: make a copy's port reachable on one network. The user's own click in the page only. */
export interface LinkReachBody {
  port: number;
  /** LinkNetwork.id */
  network: string;
}

/** Why a copy's port couldn't be made reachable, as a code beside the sentence. */
export type LinkReachCode = "not-a-copy" | "stopped" | "refused" | "network-down" | "tailscale-off" | "tailscale-refused" | "port-taken" | "not-you" | "failed";

export interface LinkReachAnswer {
  ok: boolean;
  /** `scheme://host:port` (no trailing slash), once it is reachable. */
  url?: string;
  /** Why it couldn't be, in a sentence. */
  error?: string;
  code?: LinkReachCode;
  /** Reachable, but the copy refuses that name (a Host check such as Vite's allowedHosts), in a sentence. */
  warning?: string;
}

/** GET /api/links/reach/state?port=&network=: what the holding page polls. `idle`: nothing was asked for that port
    and network yet (and it isn't reachable there); `working`: a request is under way. */
export interface LinkReachState {
  state: "idle" | "working" | "ready" | "failed";
  url?: string;
  error?: string;
  code?: LinkReachCode;
  warning?: string;
}

export const LINK_NETWORKS_PATH = "/api/links/networks";
export const REACH_PATH = "/api/links/reach";
export const REACH_WAIT_PATH = "/api/links/reach/wait";
export const REACH_STATE_PATH = "/api/links/reach/state";

/** The holding page's path (relative to the Sova origin): `to` is the path, query and hash to open on the copy. */
export function reachWaitHref(network: string, port: number, to: string): string {
  return `${REACH_WAIT_PATH}?${new URLSearchParams({ network, port: String(port), to: to || "/" }).toString()}`;
}
