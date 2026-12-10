// This computer's networks as the page knows them (GET /api/links/networks), for the links that open from your
// phone (lib/link-reach): on another device read once the page is loaded and idle, again when it comes back
// into view; anywhere, each time a link's menu opens and after a row makes a copy reachable. Until the first
// answer nothing is swapped.

import { createEffect, createRoot, createSignal, on } from "solid-js";
import { authState } from "./auth";
import { LINK_NETWORKS_PATH, type LinkNetworksView } from "../../shared/link-reach";
import { postLinkReach } from "./api";
import { isThisComputerHost, reachWaitUrl, resolveLink, type LinkRoute, type NetworkRow } from "./link-reach";
import { backgroundReads } from "./request-gate";

const [view, setView] = createSignal<LinkNetworksView | null>(null);
export const linkNetworks = view;

let inFlight: Promise<boolean> | null = null;
/** Reads the networks again; a failure (signed out, an older server) keeps what the page had and asks nothing of the user. True when it read them. */
export function refreshLinkNetworks(): Promise<boolean> {
  inFlight ??= fetch(LINK_NETWORKS_PATH, { cache: "no-store", credentials: "same-origin" })
    .then(async (res) => {
      if (!res.ok) return false;
      setView((await res.json()) as LinkNetworksView);
      return true;
    })
    .catch(() => false)
    .finally(() => (inFlight = null));
  return inFlight;
}

/** How long after a failed first read the page tries once more. */
const RETRY_MS = 5_000;

let watching = false;
/**
 * At the computer itself nothing swaps, so the networks are read only when a link's menu opens. On
 * another device they are read once the page has loaded and gone idle (never holding up its start), and
 * again each time the page gets its sign-in (a read refused while it unlocked itself is read again), once
 * more a while after a read that failed or didn't place the page on a network, whenever it comes back into
 * view, and each time a menu opens. Once.
 */
export function watchLinkNetworks(): void {
  if (watching || typeof document === "undefined") return;
  watching = true;
  if (isThisComputerHost(location.hostname)) return;
  // Once more a while later when the read failed with nothing read yet, or when its answer doesn't place this
  // page on any network (the server's first answer may be cold, without Tailscale's row).
  const unsure = (ok: boolean) => (ok ? view()?.here === null : !view());
  const read = () => void refreshLinkNetworks().then((ok) => unsure(ok) && setTimeout(() => void backgroundReads.run(() => refreshLinkNetworks()), RETRY_MS));
  const whenIdle = () => (typeof requestIdleCallback === "function" ? requestIdleCallback(read, { timeout: 3000 }) : setTimeout(read, 1000));
  const start = () => createRoot(() => createEffect(on(authState, (s) => s === "open" && whenIdle())));
  if (document.readyState === "complete") start();
  else addEventListener("load", start, { once: true });
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && read());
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
