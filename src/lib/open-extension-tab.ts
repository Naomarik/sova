/**
 * Opening the session pane on an extension's own tab (§app.extensions/session-tab) from anywhere on the page: a finished
 * branch's Details calls `openExtensionTab` (session-ext-tab.ts openTabHere), App says how the pane opens, and the pane
 * takes the route it was asked for. Small and with no screen of its own, so a caller never loads the pane's code.
 */
import { batch, createSignal } from "solid-js";
import { extTabId, type ExtTabId } from "./ext-tab-id";

/** What App hands over: the chat on screen (a workspace's focused pane), and the pane opened there on a tab. */
export interface ExtensionTabHost {
  current(): string | null;
  /** Opens the pane on that chat at `tab`; already open there, it stays. */
  detailsAt(path: string, tab: ExtTabId): void;
}

/** One opening asked for: which chat's pane, which extension's tab, and the extension's own route (null: where it is). */
export interface ExtensionTabOpening {
  path: string;
  extension: string;
  route: string | null;
}

/** An extension's own route, after its `#/`: the alphabet of its page (src/lib/ext-route.ts EXT_SUB_RE). */
const ROUTE_RE = /^[A-Za-z0-9._~:%/-]*$/;

let host: ExtensionTabHost | null = null;
const [opening, setOpening] = createSignal<ExtensionTabOpening | null>(null);

/** Taken at a press: whether opening that chat's pane now would bring the user back from a chat they went to since.
    Pressed where no chat is on screen (a board, a queue), it opens as long as none is. */
export function leftSince(): (path: string) => boolean {
  const from = host?.current() ?? null;
  return (path) => {
    const now = host?.current() ?? null;
    return now !== path && now !== from;
  };
}

/** App registers how the pane opens; returns the unregister. */
export const setExtensionTabHost = (h: ExtensionTabHost): (() => void) => {
  host = h;
  return () => {
    if (host === h) host = null;
  };
};

/** The last opening asked for and not taken yet, reactive. */
export const extensionTabOpening = opening;
/** The pane took it (or has no such tab): it is asked for once. */
export const extensionTabTaken = (): void => {
  setOpening(null);
};

/**
 * Opens the session pane on this extension's tab, at `route` (its own route, without `#/`) when one is given, else
 * where the tab already is. `path`: the chat whose pane it is; none, the chat on screen. With no chat on screen
 * nothing happens. An extension with no tab in that chat opens the pane as if no tab had been chosen.
 */
export function openExtensionTab(extensionId: string, route?: string | null, path?: string): void {
  const at = path ?? host?.current();
  if (!host || !at) return;
  const h = host;
  batch(() => {
    setOpening({ path: at, extension: extensionId, route: typeof route === "string" && ROUTE_RE.test(route) ? route : null });
    h.detailsAt(at, extTabId(extensionId));
  });
}
