// Where an outside link opens. In Sova's app window on this computer (a loopback page that isn't a
// browser tab: any display mode but `browser`, so a bare `--app` window's standalone and an installed
// app's window-controls-overlay or minimal-ui alike), a click on one
// (plain, middle, Ctrl/Cmd or Shift, or Enter) hands it to the server, which opens it in the user's
// normal browser (POST /api/links/open). If that fails it opens in Sova's window, as before, with a
// toast that says so: a click never does nothing. Anywhere else (a phone, another computer, an
// ordinary tab here) a link to this computer opens where it answers from that device (lib/link-reach:
// a running copy at the address the page came in through once it is reachable there, anything else
// at the page's host), in a new tab; any other link the browser opens as it always did. One listener on the window
// covers every outside link Sova draws; in-app links (`#/` routes, session links, card refs) and
// Sova's own pages on its origin are not outside links.

import { isLoopbackHost } from "../../shared/loopback-host";
import { inPeerChat, routeHere } from "./link-networks";
import type { LinkRoute } from "./link-reach";
import { outsideSova } from "./outside-sova";
import { announce, toast } from "./ui-state";

/** Sova's app window on this computer: a loopback page that isn't a browser tab. No way to ask (`matches` null): a tab. */
export const isAppWindowOf = (hostname: string, matches: ((query: string) => boolean) | null): boolean =>
  isLoopbackHost(hostname) && !!matches && !matches("(display-mode: browser)");

/** Never on an extension's page, wherever it is shown: only Sova's own page may hand a link over, so there a link is an ordinary new tab. */
export const isAppWindow = (): boolean =>
  !outsideSova() && typeof window !== "undefined" && isAppWindowOf(location.hostname, typeof window.matchMedia === "function" ? (q) => window.matchMedia(q).matches : null);

/** The little of an anchor the rule reads. */
export interface AnchorLike {
  href: string;
  target: string;
  hasAttribute(name: string): boolean;
}

/** An outside link's address: an http(s) anchor that opens in a new tab, on another origin than the page's. Else null. */
export function outsideHrefOf(a: AnchorLike, pageOrigin: string): string | null {
  if (a.target !== "_blank" || a.hasAttribute("download")) return null;
  let u: URL;
  try {
    u = new URL(a.href);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  return u.origin === pageOrigin ? null : u.href;
}

/** The outside link the event's element is in, or null. */
export function outsideLinkAt(target: EventTarget | null | undefined): { a: HTMLAnchorElement; href: string } | null {
  const a = target instanceof Element ? target.closest<HTMLAnchorElement>("a[href]") : null;
  const href = a ? outsideHrefOf(a, location.origin) : null;
  return a && href ? { a, href } : null;
}

/** How long the page waits for the hand-off: inside the click's user activation, so the fallback can still open a window. */
const HAND_OFF_MS = 3_500;

/** Asks the server to open `url` in the user's browser; true only when it says it did. Never relayed to a peer. */
async function handOff(url: string): Promise<boolean> {
  try {
    const res = await fetch("/api/links/open", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
      credentials: "same-origin",
      signal: AbortSignal.timeout(HAND_OFF_MS),
    });
    if (!res.ok) return false;
    return ((await res.json()) as { ok?: unknown }).ok === true;
  } catch {
    return false;
  }
}

/** Opens `url` in a new tab of this window's own browser profile, as the anchor itself does (no opener, no referrer). */
export function openInThisWindow(url: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.target = "_blank";
  a.rel = "noreferrer noopener";
  // An untrusted click: the window's listener below leaves it to the browser.
  a.click();
}

export const FALLBACK_NOTE = "Couldn't reach your browser. Opened in Sova's window.";

/** The address is this very page with another route (main Sova's link, resolved to the Sova the page is in). */
export const isThisPage = (url: string, page: { origin: string; pathname: string }): boolean => {
  try {
    const u = new URL(url);
    return u.origin === page.origin && u.pathname === page.pathname;
  } catch {
    return false;
  }
};

/** Opens an outside link the way a click does: a route of this page in place; else the user's browser from Sova's app window here, else a new tab. */
export async function openOutsideLink(url: string): Promise<void> {
  if (isThisPage(url, location)) return void location.assign(url);
  if (!isAppWindow()) return openInThisWindow(url);
  if (await handOff(url)) return;
  openInThisWindow(url);
  toast(FALLBACK_NOTE);
  announce(FALLBACK_NOTE);
}

/** The link's route from this page: `peer` when it sits in another mesh computer's chat. */
export type RouteOf = (href: string, peer: boolean) => LinkRoute;

/** The element is inside another mesh computer's chat (a stand-in element without `closest` is not). */
const peerAt = (a: unknown): boolean => typeof (a as Element | null)?.closest === "function" && inPeerChat(a as Element);

/**
 * The window's one listener for outside-link clicks. In Sova's app window it hands each to the browser;
 * anywhere else it takes only a link whose working address differs from what is written (a phone on
 * Tailscale or a trusted network, or main Sova's own link, which opens in the Sova the page is in) and
 * opens that instead. Installed once. The drawing module (src/drawing/drawing.tsx) puts it on the element it draws
 * into instead: the other links of an extension's page are its own.
 */
export function installOutsideLinkClicks(win: Pick<Window, "addEventListener"> | HTMLElement = window, routeOf: RouteOf = routeHere): void {
  const w = win as { __sovaOutsideLinks?: true };
  if (w.__sovaOutsideLinks) return;
  w.__sovaOutsideLinks = true;
  const onClick = (event: Event) => {
    const e = event as MouseEvent;
    // Bubbling on the window, last: a click a gesture's echo or an in-app handler already took stays taken.
    if (!e.isTrusted || e.defaultPrevented || e.altKey) return;
    if (e.type === "click" ? e.button !== 0 : e.button !== 1) return;
    const link = outsideLinkAt(e.target);
    if (!link) return;
    const to = routeOf(link.href, peerAt(link.a)).open;
    if (!isAppWindow() && to === link.href) return;
    e.preventDefault();
    // A route of this page asked for in a new tab (middle click, Ctrl/Cmd, Shift) gets one.
    if ((e.type === "auxclick" || e.ctrlKey || e.metaKey || e.shiftKey) && isThisPage(to, location)) return openInThisWindow(to);
    // Synchronous up to the new tab's open: the click's user activation still holds.
    void openOutsideLink(to);
  };
  win.addEventListener("click", onClick);
  win.addEventListener("auxclick", onClick);
}
