// The reader coming back to the page: the tab shown again (`visibilitychange` to visible), the
// window focused, the network back (`online`), or the page restored from Back (`pageshow`). A phone
// or a laptop often drops a hidden tab's connection and lets its retries run out unseen; whoever
// holds one (lib/socket's reconnecting sockets) listens here to try again at once
// (§chat.transcript/instant-open, "Coming back to the page").
//
// One hub per page: it binds those four events once, on the first subscriber, and calls every
// subscriber on each of them while the page is not hidden (nothing fires while it is). It also
// notes when the page went hidden, so a subscriber can tell how long the reader was away. The
// browser's offline flag is never read: Sova often runs on localhost with no internet, and only a
// connection's own answer counts. Plain and DOM-free at import: the page's objects are passed in
// (`createPageBack`), and a page with no window or document (a test, a worker) binds nothing.

/** What a page-back hub listens on: the window's events (focus, online, pageshow) and the
    document's (visibilitychange, `hidden`); `now` is the clock (ms). */
export interface PageBackEnv {
  window?: Pick<EventTarget, "addEventListener" | "removeEventListener"> | null;
  document?: (Pick<EventTarget, "addEventListener" | "removeEventListener"> & { readonly hidden: boolean }) | null;
  now?: () => number;
}

/** One return to the page. `awayMs`: how long the page had been hidden before this return (0 when
    it wasn't: a focus or an online with the tab in front all along). */
export interface PageBack {
  event: "visible" | "focus" | "online" | "pageshow";
  awayMs: number;
}

export type PageBackListener = (back: PageBack) => void;

export interface PageBackHub {
  /** Hear every return to the page until the returned function is called. */
  subscribe(fn: PageBackListener): () => void;
}

const WINDOW_EVENTS = [
  ["focus", "focus"],
  ["online", "online"],
  ["pageshow", "pageshow"],
] as const;

export function createPageBack(env: PageBackEnv): PageBackHub {
  const now = env.now ?? (() => Date.now());
  const subs = new Set<PageBackListener>();
  /** When the page went hidden, while it is hidden or until the first return after it. */
  let hiddenAt: number | null = null;
  let bound = false;

  const hidden = () => !!env.document?.hidden;
  const fire = (event: PageBack["event"]) => {
    if (hidden()) return;
    const back: PageBack = { event, awayMs: hiddenAt === null ? 0 : Math.max(0, now() - hiddenAt) };
    hiddenAt = null;
    for (const fn of [...subs]) fn(back);
  };
  const onVisibility = () => {
    if (hidden()) hiddenAt ??= now();
    else fire("visible");
  };
  const handlers = WINDOW_EVENTS.map(([type, event]) => [type, () => fire(event)] as const);

  const bind = () => {
    if (bound) return;
    bound = true;
    hiddenAt = hidden() ? now() : null;
    env.document?.addEventListener("visibilitychange", onVisibility);
    for (const [type, fn] of handlers) env.window?.addEventListener(type, fn);
  };
  const unbind = () => {
    if (!bound) return;
    bound = false;
    env.document?.removeEventListener("visibilitychange", onVisibility);
    for (const [type, fn] of handlers) env.window?.removeEventListener(type, fn);
  };

  return {
    subscribe(fn) {
      subs.add(fn);
      bind();
      return () => {
        subs.delete(fn);
        if (!subs.size) unbind();
      };
    },
  };
}

type Target = Pick<EventTarget, "addEventListener" | "removeEventListener">;
const isTarget = (v: unknown): v is Target =>
  !!v && typeof (v as Target).addEventListener === "function" && typeof (v as Target).removeEventListener === "function";

let pageHub: PageBackHub | null = null;

/** This page's hub, on its window and document; a page without them gets one that never fires. */
export function onPageBack(fn: PageBackListener): () => void {
  if (!pageHub) {
    const g = globalThis as { document?: unknown };
    pageHub = createPageBack({
      window: isTarget(globalThis) ? globalThis : null,
      document: isTarget(g.document) ? (g.document as PageBackEnv["document"]) : null,
    });
  }
  return pageHub.subscribe(fn);
}
