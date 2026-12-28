import { createEffect, createMemo, on, onCleanup, Show, untrack } from "solid-js";
import { EXTENSION_CONTRACT } from "../../shared/extension-contract";
import type { SessionSummary } from "../../shared/protocol";
import { getExtensionRev, listProjects } from "../lib/api";
import { followReloads } from "../lib/ext-follow";
import { extFrameSrc } from "../lib/ext-route";
import { extensionListChanged } from "../lib/extension-list-refresh";
import { noteExtensionRev } from "../lib/extension-reloads";
import { extensionTabOpening, extensionTabTaken } from "../lib/open-extension-tab";
import { createSessionTabPlace, SESSION_TAB_CONTEXT, type SessionExtTab } from "../lib/session-ext-tab";
import "../extensions.css";

/**
 * An extension's tab in the session pane (§app.extensions/session-tab): its own page, `/ext/<id>/`, same origin and not
 * sandboxed, the trust of its page (§app.extensions/trust). Loaded when the pane first draws it and kept while the pane
 * keeps it, hidden while another tab shows, so coming back finds it as it was. Only another approved version loads it again,
 * and in Development mode each reload, which it follows as the extension's page does (lib/ext-follow): once each, waited
 * for only while the tab is looked at, so the reload counts it among the open pages.
 *
 * Sova tells it which session it stands beside each time it loads, and again when more of that is known. It has nothing to ask of Sova here, so this file
 * listens to no message: whatever a frame posts, from here or anywhere, does nothing.
 */
export function SessionExtTabFrame(props: { tab: SessionExtTab; path: string; session: string | null; summary: SessionSummary | undefined; shown: boolean; /** The extension is in Development mode. */ dev: boolean; /** The browser's tab is in sight. */ seen: boolean }) {
  let frame: HTMLIFrameElement | undefined;
  let loaded = false;
  /** When its document last started loading. */
  let loadedAt = performance.now();
  /** Asked to open at a route of its own (lib/open-extension-tab): taken once; undefined: not asked, or no route given. */
  const taken = (): string | undefined => {
    const o = extensionTabOpening();
    if (!o || o.path !== props.path || o.extension !== props.tab.extension) return undefined;
    extensionTabTaken();
    return o.route ?? undefined;
  };
  // Its first address, once: a later answer may rename the tab, never move a page someone is using.
  const src = untrack(() => extFrameSrc(props.tab.extension, taken() ?? props.tab.route));
  let wanted: string | undefined;
  const goTo = (route: string) => {
    wanted = undefined;
    try {
      const w = frame?.contentWindow;
      const hash = `#/${route}`;
      if (w && (w.location.hash || "#/") !== hash) w.location.hash = hash;
    } catch {
      // not ours to move (it navigated away from Sova's origin): leave it alone
    }
  };
  createEffect(
    on(
      extensionTabOpening,
      () => {
        const route = taken();
        if (route === undefined) return;
        if (loaded) goTo(route);
        else wanted = route;
      },
      { defer: true },
    ),
  );

  /** Loads the page again, where it stood. */
  const load = () => {
    if (!frame) return;
    loaded = false;
    loadedAt = performance.now();
    try {
      const at = frame.contentWindow!.location;
      if (at.href !== "about:blank") return at.reload();
    } catch {
      // it went to a page outside Sova: back to its own
    }
    frame.src = src;
  };
  /** The last reload it followed. */
  let rev: number | undefined;
  const dev = createMemo(() => props.dev);
  createEffect(
    on(dev, (is) => {
      if (!is) return;
      const follow = followReloads({
        ask: (have, wait, signal) => getExtensionRev(props.tab.extension, have, wait, signal),
        loadedAt: () => loadedAt,
        refresh: load,
        heard: (a) => {
          rev = a.rev;
          noteExtensionRev(props.tab.extension, a.rev);
          // Its name, and what it adds elsewhere, come with the list.
          extensionListChanged();
        },
      });
      createEffect(() => follow.look(props.shown && props.seen));
      onCleanup(follow.stop);
    }),
  );
  // Another version of the extension was approved: its page loads again. The same version's never does, nor in
  // Development mode, where it follows the reloads; one it didn't get to see loads when the mode goes off.
  let drawn = untrack(() => props.tab.version);
  const version = createMemo(() => props.tab.version);
  createEffect(
    on([version, dev], ([now, following]) => {
      if (following || now === drawn) return;
      const before = drawn;
      drawn = now;
      if (now !== undefined && before !== undefined && !(rev !== undefined && now.endsWith(`+${rev}`))) load();
    }),
  );

  const place = createSessionTabPlace(() => props.summary, () => listProjects().then((l) => l.projects));
  /** What Sova knows now, at once: a page never waits for a list. */
  const tell = () =>
    loaded &&
    frame?.contentWindow?.postMessage({ type: SESSION_TAB_CONTEXT, contract: EXTENSION_CONTRACT, extension: props.tab.extension, session: props.session, folder: place().folder, project: place().project }, location.origin);
  // Again when the folder or the project becomes known, or another one.
  createEffect(on(place, tell, { defer: true }));

  return (
    <Show when={props.session}>
      <iframe
        class="session-ext-frame"
        ref={frame}
        src={src}
        title={`${props.tab.label}, from ${props.tab.title}`}
        style={{ display: props.shown ? undefined : "none" }}
        onLoad={() => {
          loaded = true;
          if (wanted !== undefined) goTo(wanted);
          tell();
        }}
      />
    </Show>
  );
}
