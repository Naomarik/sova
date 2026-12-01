// This computer's networks as the page knows them (GET /api/links/networks), for the links that open from your
// phone (lib/link-reach): read once the page starts, again when it comes back into view and each time a
// link's menu opens, and after a row makes a copy reachable. Until the first answer nothing is swapped.

import { createSignal } from "solid-js";
import { LINK_NETWORKS_PATH, type LinkNetworksView } from "../../shared/link-reach";
import { postLinkReach } from "./api";
import { reachWaitUrl, resolveLink, type LinkRoute, type NetworkRow } from "./link-reach";

const [view, setView] = createSignal<LinkNetworksView | null>(null);
export const linkNetworks = view;

let inFlight: Promise<void> | null = null;
/** Reads the networks again; a failure (signed out, an older server) keeps what the page had and asks nothing of the user. */
export function refreshLinkNetworks(): Promise<void> {
  inFlight ??= fetch(LINK_NETWORKS_PATH, { cache: "no-store", credentials: "same-origin" })
    .then(async (res) => {
      if (res.ok) setView((await res.json()) as LinkNetworksView);
    })
    .catch(() => {})
    .finally(() => (inFlight = null));
  return inFlight;
}

let watching = false;
/** Reads them now and whenever the page comes back into view. Once. */
export function watchLinkNetworks(): void {
  if (watching || typeof document === "undefined") return;
  watching = true;
  void refreshLinkNetworks();
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void refreshLinkNetworks());
}

/** A link inside another mesh computer's chat: its "this computer" is that one. */
export const inPeerChat = (el: Element | null | undefined): boolean => !!el?.closest("[data-peer-host]");

/** The link resolved for this page, now. */
export const routeHere = (href: string, peer = false): LinkRoute => resolveLink(href, { hostname: location.hostname, origin: location.origin }, view(), { peer });

/** The address that works from this device for a link as written (the Open buttons Sova draws itself). */
export const workingHref = (href: string): string => routeHere(href).open;

/** The holding page for a row that makes a copy reachable first. */
export const reachWaitHere = (row: NetworkRow, port: number): string => reachWaitUrl(location.origin, row, port);

/**
 * Makes the copy's port reachable on the row's network: the user's own click only (a row, or its Copy).
 * `error`: why it couldn't be, in a sentence; `warning`: reachable, but the copy may refuse that name.
 * The networks are read again either way.
 */
export async function reachRow(row: NetworkRow, port: number): Promise<{ error: string | null; warning?: string }> {
  try {
    const a = await postLinkReach({ port, network: row.network });
    return a.ok ? { error: null, warning: a.warning } : { error: a.error ?? "It couldn't be made reachable there." };
  } catch (e) {
    return { error: e instanceof Error && e.message ? e.message : "It couldn't be made reachable there." };
  } finally {
    void refreshLinkNetworks();
  }
}
