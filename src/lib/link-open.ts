// Where an outside link opens. In Sova's app window on this computer (a loopback page that isn't a
// browser tab: any display mode but `browser`, so a bare `--app` window's standalone and an installed
// app's window-controls-overlay or minimal-ui alike), a click on one
// (plain, middle, Ctrl/Cmd or Shift, or Enter) hands it to the server, which opens it in the user's
// normal browser (POST /api/links/open). If that fails it opens in Sova's window, as before, with a
// toast that says so: a click never does nothing. Anywhere else (a phone, another computer, an
// ordinary tab here) the browser opens it in a new tab as it always did. One listener on the window
// covers every outside link Sova draws; in-app links (`#/` routes, session links, card refs) and
// Sova's own pages on its origin are not outside links.

import { announce, toast } from "./ui-state";

/** A page hostname on this computer. */
export const isLoopbackHost = (h: string): boolean => h === "localhost" || h === "[::1]" || h === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);

/** Sova's app window on this computer: a loopback page that isn't a browser tab. No way to ask (`matches` null): a tab. */
export const isAppWindowOf = (hostname: string, matches: ((query: string) => boolean) | null): boolean =>
  isLoopbackHost(hostname) && !!matches && !matches("(display-mode: browser)");

export const isAppWindow = (): boolean =>
  typeof window !== "undefined" && isAppWindowOf(location.hostname, typeof window.matchMedia === "function" ? (q) => window.matchMedia(q).matches : null);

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

/** Opens an outside link the way a click does: the user's browser from Sova's app window here, else a new tab. */
export async function openOutsideLink(url: string): Promise<void> {
  if (!isAppWindow()) return openInThisWindow(url);
  if (await handOff(url)) return;
  openInThisWindow(url);
  toast(FALLBACK_NOTE);
  announce(FALLBACK_NOTE);
}

/** The window's one listener for outside-link clicks; a no-op outside Sova's app window. Installed once. */
export function installOutsideLinkClicks(win: Window = window): void {
  const w = win as Window & { __sovaOutsideLinks?: true };
  if (w.__sovaOutsideLinks) return;
  w.__sovaOutsideLinks = true;
  const onClick = (e: MouseEvent) => {
    // Bubbling on the window, last: a click a gesture's echo or an in-app handler already took stays taken.
    if (!e.isTrusted || e.defaultPrevented || e.altKey) return;
    if (e.type === "click" ? e.button !== 0 : e.button !== 1) return;
    const link = outsideLinkAt(e.target);
    if (!link || !isAppWindow()) return;
    e.preventDefault();
    void openOutsideLink(link.href);
  };
  win.addEventListener("click", onClick);
  win.addEventListener("auxclick", onClick);
}
