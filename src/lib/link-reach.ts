// Where a link to this computer opens from the device the page is on (§app.outside-links/opening): the
// address that works from here for Open Link, Copy Link and a plain tap, and one row per other network
// for the link's menu. Pure and DOM-free: the page's place and this computer's networks come in as
// arguments, so the rules run under `pnpm test`. The link's own words and href are never changed.

import { reachWaitHref, type LinkCopyPort, type LinkNetwork, type LinkNetworksView } from "../../shared/link-reach";

/**
 * A link's hostname that means "this computer": localhost, 127.0.0.0/8, 0.0.0.0, and IPv6 loopback or
 * any (`[::1]`, `[::]`), as WHATWG URL writes them. Wider than shared/loopback-host's isLoopbackHost on
 * purpose: that one is also an Origin check, where 0.0.0.0 must never pass.
 */
export const isThisComputerHost = (hostname: string): boolean =>
  hostname === "localhost" || hostname === "0.0.0.0" || hostname === "[::1]" || hostname === "[::]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname);

/** A hostname as compared: lower case, no trailing dot, IPv6 without brackets. */
const bare = (h: string): string => h.toLowerCase().replace(/\.$/, "").replace(/^\[(.*)\]$/, "$1");

/** A host as a URL writes it: IPv6 in brackets. */
const urlHost = (h: string): string => (h.includes(":") && !h.startsWith("[") ? `[${h}]` : h);

/** Where the page is: at the computer, on one of its networks, or at an address none of them is (public). */
export type PageAt = { at: "here" } | { at: "network"; network: LinkNetwork } | { at: "public" };

/** The network is known by this hostname: its own, or an alias (Tailscale's 100.x, its short name). */
const names = (n: LinkNetwork, hostname: string): boolean => [n.host, ...(n.aliases ?? [])].some((x) => bare(x) === bare(hostname));

/**
 * The page's place, from its hostname: loopback is here; else the server's own reading of the request's
 * Host (`here`, when it gives one), else the network known by that name, Tailscale first (a 100.x page is
 * on Tailscale even where its range is trusted too); else public.
 */
export function pageAt(hostname: string, view: Pick<LinkNetworksView, "networks" | "here">): PageAt {
  if (isThisComputerHost(hostname)) return { at: "here" };
  const hit =
    (view.here ? view.networks.find((n) => n.id === view.here) : undefined) ??
    view.networks.find((n) => n.kind === "tailscale" && names(n, hostname)) ??
    view.networks.find((n) => names(n, hostname));
  return hit ? { at: "network", network: hit } : { at: "public" };
}

/** One "Open on <network>" row. */
export interface NetworkRow {
  /** LinkNetwork.id */
  network: string;
  label: string;
  /** The link's address on that network. */
  href: string;
  /** A running copy not yet reachable there: choosing the row (or its Copy) makes it so first. */
  reach: boolean;
  /** The row's second line. */
  description?: string;
  /** Why it can't open there; the row is disabled. */
  disabled?: string;
}

/**
 * What a link resolves to. `outside`: not a link to this computer (or not http): nothing changes.
 * `peer`: a link in another mesh computer's chat: its "this computer" is that one, so nothing changes.
 * `sova`: main Sova itself, opened in the Sova the page is in. `copy`: a port of a running copy Sova
 * started. `other`: anything else on this computer.
 */
export interface LinkRoute {
  kind: "outside" | "peer" | "sova" | "copy" | "other";
  /** Open Link, Copy Link and a plain tap. */
  open: string;
  /** The "Open on" group, without the network the page is on. */
  rows: NetworkRow[];
  /** For `copy` and `other`: the link's port. */
  port?: number;
}

export const NOT_A_COPY = "Not a running copy: opens only if it listens on this network.";
export const COPY_STOPPED = "This copy is stopped. Start it first.";

/** The link's own port, or its scheme's default. */
const portOf = (u: URL): number => (u.port ? Number(u.port) : u.protocol === "https:" ? 443 : 80);

/** The link at another scheme and host, its port, path, query and hash kept. */
function moved(u: URL, scheme: "http" | "https" | null, host: string, port: number): string {
  const s = scheme ?? u.protocol.slice(0, -1);
  const implied = port === (s === "https" ? 443 : 80);
  return `${s}://${urlHost(host)}${implied ? "" : `:${port}`}${u.pathname}${u.search}${u.hash}`;
}

/**
 * The link resolved for the page at `page` (its `location`'s hostname and origin), with this computer's
 * networks (`view`, null while unknown: then nothing changes). `peer`: the link is in another mesh
 * computer's chat.
 */
export function resolveLink(href: string, page: { hostname: string; origin: string }, view: LinkNetworksView | null, opts: { peer?: boolean } = {}): LinkRoute {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return { kind: "outside", open: href, rows: [] };
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || !isThisComputerHost(u.hostname)) return { kind: "outside", open: href, rows: [] };
  if (opts.peer) return { kind: "peer", open: href, rows: [] };
  const port = portOf(u);
  if (!view) return { kind: "other", open: href, rows: [], port };
  if (port === view.sovaPort) return { kind: "sova", open: `${page.origin}${u.pathname}${u.search}${u.hash}`, rows: [] };

  const copy: LinkCopyPort | undefined = view.copies.find((c) => c.port === port);
  const at = pageAt(page.hostname, view);
  // A running copy is reached on Tailscale through its secure name: a page at the 100.x address counts as there.
  const tailscale = view.networks.find((n) => n.kind === "tailscale");
  const on = at.at === "network" ? (copy && at.network.tailscaleAddress && tailscale ? tailscale : at.network) : null;

  let open = href;
  /** Open Link already gives the address on the page's own network. */
  let opensHere = false;
  if (on && copy) {
    opensHere = copy.state === "running" && !copy.refused && on.carried.includes(port);
    if (opensHere) open = moved(u, on.scheme, on.host, port);
  } else if (on) {
    opensHere = true;
    open = moved(u, null, page.hostname, port);
  }

  const rows: NetworkRow[] = [];
  for (const n of view.networks) {
    // The network the page is on (by id, name or address) only while Open Link already opens there: a copy
    // not reachable on it yet keeps its row, the one way to make it so from this device.
    const pagesOwn = n.id === on?.id || (at.at === "network" && (n.id === at.network.id || names(n, page.hostname)));
    if (pagesOwn && opensHere) continue;
    // A copy is reached on Tailscale by its secure name only.
    if (copy && n.tailscaleAddress) continue;
    const label = `Open on ${n.label}`;
    if (!copy) {
      rows.push({ network: n.id, label, href: moved(u, null, n.host, port), reach: false, description: NOT_A_COPY });
      continue;
    }
    const reach = !n.carried.includes(port);
    const row: NetworkRow = { network: n.id, label, href: moved(u, n.scheme, n.host, port), reach };
    const why = copy.refused ?? (copy.state !== "running" ? COPY_STOPPED : reach ? n.refused : undefined);
    if (why) row.disabled = why;
    else if (copy.name) row.description = copy.name;
    rows.push(row);
  }
  return { kind: copy ? "copy" : "other", open, rows, port };
}

/** Why Sova's own link to a copy opens nothing from this device yet, naming the control (`Open`, the port). */
export const notReachableHere = (what: string): string => `Not reachable from this device yet. Hold or right-click ${what} to choose a network.`;

/**
 * The address opens nothing from this device: it still names this computer (a copy not reachable
 * where the page is, or networks not read yet) while the page is somewhere else. Sova's own Open
 * buttons then open nothing and say so, rather than a tab that can't load.
 */
export function unreachableFromPage(open: string, pageHostname: string): boolean {
  if (isThisComputerHost(pageHostname)) return false;
  try {
    return isThisComputerHost(new URL(open).hostname);
  } catch {
    return false;
  }
}

/** The holding page a row opens at, inside the click: it waits until the copy is reachable on the row's network, then moves on. The rest of the link (path, query, hash) rides in its query. */
export function reachWaitUrl(origin: string, row: Pick<NetworkRow, "network" | "href">, port: number): string {
  const u = new URL(row.href);
  return `${origin}${reachWaitHref(row.network, port, `${u.pathname}${u.search}${u.hash}`)}`;
}
