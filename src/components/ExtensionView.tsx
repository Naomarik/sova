import { settingsPath } from "../../shared/settings-screen-names";
import { createEffect, createMemo, createResource, createSignal, on, onCleanup, Show, untrack, useContext } from "solid-js";
import { extensionProgram, getDrawingRuns, getExtensionCardsTrust, getExtensionRev, setCardTrust, setDrawingRuns } from "../lib/api";
import { openSettings } from "../lib/settings-nav";
import { announce, toast } from "../lib/ui-state";
import type { ExtensionInfo, SessionSummary } from "../../shared/protocol";
import { followReloads } from "../lib/ext-follow";
import { extensionListChanged } from "../lib/extension-list-refresh";
import { noteExtensionRev } from "../lib/extension-reloads";
import { createExtFrame } from "../lib/ext-frame";
import { extRouteFromHash, MAXIMIZED, parseExtMessage, subFromExtHash } from "../lib/ext-route";
import { focusHeadingOnArrival } from "../lib/screen-focus";
import { additionsMuted, additionsOff, slotPolicy } from "../lib/reply-place";
import { rowAdditionsMuted, rowAdditionsOff, rowPolicy } from "../lib/row-place";
import { offersPlace } from "../../shared/extension-offers";
import { listPlaceMuted, listPlaceOff, listPolicy } from "../lib/list-place";
import { ListTopContext } from "../lib/list-top-door";
import { listTopOff, listTopPolicy } from "../lib/list-top-page";
import { cardLineMuted, cardLineOff, cardPolicy } from "../lib/card-place";
import { nsTabMuted, nsTabOff, nsTabPolicy } from "../lib/ns-ext-tab";
import { sessionTabMuted, sessionTabOff, sessionTabPolicy } from "../lib/session-ext-tab";
import { labelShowMuted, labelShowOff, labelShowPolicy } from "../lib/label-show-page";
import { Icon } from "./ui";
import { BUSY_RESULT, type StartRequest, type StartResult, startResultMessage, waitForStartAck } from "../lib/start-session";
import { DevChip, ExtStatus } from "./ExtensionCards";
import "../extensions.css";

/** How soon a development page whose files weren't there is asked for again. */
const MISSING_RETRY_MS = 1500;

const warned = new Set<string>();
/** An extension that keeps posting the same bad request warns once, not per message. */
function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}

/**
 * `#/ext/<id>[/<sub>]`: the extension's own UI, iframed same-origin from /ext/<id>/ under a page
 * head. Not sandboxed: the extension mirrors Sova's theme from this document and calls Sova's API,
 * both of which need the same origin (the manifest is the user's explicit install).
 *
 * The iframe talks to the page by postMessage (ext-contract §3.6, §3.7): it hands over sessions to
 * open, asks to be maximized (the head and the sidebar go, the iframe fills the viewport) and
 * restored, and reports its own navigation, which the page mirrors into its URL. The iframe is
 * loaded once per mount and never reloaded by any of that. In Development mode it is refreshed, at the same
 * place, each time the extension is reloaded (lib/ext-follow).
 */
export function ExtensionView(props: {
  id: string;
  /** The sub-route the page was opened at; read once. */
  sub: string | null;
  /** Its manifest entry; undefined while the list loads, or when nothing by this id is installed. */
  info: ExtensionInfo | undefined;
  /** The list has loaded at least once, so a missing `info` means not installed. */
  loaded: boolean;
  titleRef?(el: HTMLHeadingElement): void;
  /** Open a session the extension created, the way New Session opens its own (ext-contract §3.6). */
  onOpenSession(session: SessionSummary): void;
  /** Open New Session, on this extension's own tab when `tab` (ext-contract-v1.23). */
  onOpenNewSession(tab: boolean): void;
  /** Create a session where the page asks, under the page's one start lock (ext-contract-v1.23). `settle` runs with the
      result while the lock is still held: it answers the frame, waits for its ack and opens the session. */
  onStartSession(req: StartRequest, settle: (r: StartResult) => Promise<void>): Promise<StartResult>;
  /** The extension moved to its own route `sub` (null: its home): mirror it into the page URL. */
  onRoute(sub: string | null): void;
  /** Maximized or not, for the app root's `data-ext-maximized`. */
  onMaximized(on: boolean): void;
}) {
  const listTop = useContext(ListTopContext);
  let frame: HTMLIFrameElement | undefined;
  let titleEl: HTMLHeadingElement | undefined;
  const titleRef = (el: HTMLHeadingElement) => {
    titleEl = el;
    props.titleRef?.(el);
  };
  focusHeadingOnArrival(() => titleEl);
  /** Where the extension is now: for Open in New Tab, a reload, and a frame drawn again. */
  const place = createExtFrame(untrack(() => props.id), untrack(() => props.sub));
  const [maximized, setMaximized] = createSignal(false);

  /** Apply maximize/restore and always answer, so an extension waiting on the reply never times out. */
  const setMax = (on: boolean) => {
    if (maximized() !== on) {
      setMaximized(on);
      props.onMaximized(on);
    }
    frame?.contentWindow?.postMessage({ type: MAXIMIZED, on }, location.origin);
  };
  const restore = () => setMax(false);

  /** The page left the screen: a start still running posts nothing and opens nothing. */
  const gone = new AbortController();
  /** An ok answer waits for the frame's ack: the page stays, saying Opening…, at most START_ACK_TIMEOUT_MS. */
  const [opening, setOpening] = createSignal(false);
  let ackWaiter: ((id: string | undefined) => void) | null = null;
  const postStart = (r: StartResult, id?: string) => !gone.signal.aborted && frame?.contentWindow?.postMessage(startResultMessage(r, id), location.origin);
  /** The answer goes back to the frame; on success the page waits for its ack, then the session opens. */
  const startSession = async (req: StartRequest) => {
    const r = await props.onStartSession(req, async (r) => {
      if (gone.signal.aborted) return;
      if (!r.ok) return void postStart(r, req.id);
      setOpening(true);
      // Listening before the answer goes, so even an ack sent at once counts.
      const acked = waitForStartAck(
        (onAck) => {
          ackWaiter = onAck;
          return () => (ackWaiter = null);
        },
        req.id,
        { signal: gone.signal },
      );
      postStart(r, req.id);
      await acked;
      if (gone.signal.aborted) return;
      setOpening(false);
      props.onOpenSession(r.session);
    });
    // Another start held the page's lock: nothing ran, and the page still gets its answer.
    if (r === BUSY_RESULT) postStart(r, req.id);
  };

  const onMessage = (event: MessageEvent) => {
    const r = parseExtMessage(event, { origin: location.origin, frame: frame?.contentWindow });
    if (!r) return;
    if ("error" in r) {
      warnOnce(`[ext ${props.id}] ignored ${r.error}`);
      // A start always gets its answer, so a page waiting on it never waits forever.
      if ("start" in r) postStart({ ok: false, error: r.error });
      return;
    }
    switch (r.kind) {
      // A fresh session has no messages, so it isn't in the list yet, and a plain `#/s/<path>`
      // would find nothing: the extension hands the session over instead.
      case "open-session":
        return props.onOpenSession(r.session);
      case "open-new-session":
        return props.onOpenNewSession(r.tab);
      case "start-session":
        return void startSession(r.request);
      case "start-ack":
        return ackWaiter?.(r.id);
      case "maximize":
        return setMax(true);
      case "restore":
        return restore();
      case "route": {
        const next = subFromExtHash(r.hash);
        place.setSub(next);
        return props.onRoute(next);
      }
    }
  };
  // Any navigation of the page restores (the host binds no key, so Esc stays the extension's).
  // Mirroring the extension's own route uses replaceState, which fires no hashchange. A new
  // sub-route of this extension (a pasted link, Back) is passed into the iframe by its hash, which
  // navigates the extension without reloading it.
  const onHashChange = () => {
    restore();
    const r = extRouteFromHash(location.hash);
    if (r?.id !== props.id) return;
    place.setSub(r.sub);
    const want = r.sub ? `#/${r.sub}` : "#/";
    try {
      const w = frame?.contentWindow;
      if (w && (w.location.hash || "#/") !== want) w.location.hash = want;
    } catch {
      // not ours to read (it navigated away from Sova's origin): leave it alone
    }
  };
  window.addEventListener("message", onMessage);
  window.addEventListener("hashchange", onHashChange);
  onCleanup(() => {
    gone.abort();
    window.removeEventListener("message", onMessage);
    window.removeEventListener("hashchange", onHashChange);
    if (maximized()) props.onMaximized(false);
  });
  const reload = () => {
    restore();
    place.refresh();
  };
  // Development mode: the frame follows each reload, wherever it was started. Nothing is asked otherwise.
  const dev = createMemo(() => !!props.info?.dev);
  let follow: ReturnType<typeof followReloads> | undefined;
  createEffect(
    on(dev, (is) => {
      if (!is) return;
      const mine = (follow = followReloads({
        ask: (have, wait, signal) => getExtensionRev(props.id, have, wait, signal),
        loadedAt: place.loadedAt,
        refresh: reload,
        heard: (a) => {
          noteExtensionRev(props.id, a.rev);
          // What it adds elsewhere, and its commands, come with the list.
          extensionListChanged();
        },
      }));
      const look = () => mine.look(!document.hidden);
      look();
      document.addEventListener("visibilitychange", look);
      onCleanup(() => {
        document.removeEventListener("visibilitychange", look);
        mine.stop();
        follow = undefined;
      });
    }),
  );
  /** The frame shows no page, only that its files aren't there. The list may say it is in Development mode only later. A
      frame that did load is never touched for files that go missing after. */
  const missing = () => place.missing() && dev();
  // Tried again while its files may be there, so the page comes by itself.
  createEffect(() => {
    if (!missing() || props.info?.dev?.noPage) return;
    const timer = setTimeout(reload, MISSING_RETRY_MS);
    onCleanup(() => clearTimeout(timer));
  });
  /** Reload Extension: in Development mode its program starts again on the files as they are, then the page. */
  const [reloading, setReloading] = createSignal(false);
  const reloadExtension = async () => {
    if (!dev()) return reload();
    if (reloading()) return;
    setReloading(true);
    try {
      await extensionProgram(props.id, "reload");
      // Its own reload refreshes the page as any other does: once, by its rev, whoever hears of it first.
      follow?.now();
      announce(`${props.info?.title ?? props.id} reloaded.`);
    } catch (err) {
      if (!gone.signal.aborted) reload();
      toast(`Its program wasn't reloaded: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (gone.signal.aborted) return;
    setReloading(false);
    extensionListChanged();
  };
  return (
    <Show
      when={props.info || !props.loaded}
      fallback={
        <div class="center-fill">
          <div class="empty">
            <p class="empty-title">No extension named “{props.id}” is on.</p>
            <p class="empty-body">Extensions are in {settingsPath("extensions")}. This one is off, or isn't on this computer's list.</p>
            <a class="button empty-action" href="#/">
              Back to Sessions
            </a>
          </div>
        </div>
      }
    >
      <header class="session-head ext-head" classList={{ "ext-head-dev": dev() }}>
        <a class="button button-icon button-ghost app-back" href="#/" title="Back to Sessions" aria-label="Back to Sessions">
          <Icon name="chevron-left" />
        </a>
        <div class="session-head-main">
          <h1 class="session-head-title" tabindex="-1" ref={titleRef}>
            {props.info?.title ?? props.id}
          </h1>
          <Show when={props.info}>
            {(info) => (
              <p class="session-head-meta">
                <ExtStatus info={info()} />
                <Show when={info().dev}>
                  <DevChip />
                </Show>
                <Show when={info().status === "down"} fallback={<Show when={info().description}><span class="ext-head-desc">{info().description}</span></Show>}>
                  <span title={info().error}>Backend not answering: {info().error ?? "no reason given"}</span>
                </Show>
                <Show when={offersPlace(info().offers, "reply") && !additionsOff(info().id) && additionsMuted(info().id)}>
                  <span>Hidden under replies until you reload: what it sent broke Sova's rules for them.</span>
                </Show>
                <Show when={offersPlace(info().offers, "row") && !rowAdditionsOff(info().id) && rowAdditionsMuted(info().id)}>
                  <span>Hidden on session rows until you reload: what it sent broke Sova's rules for them.</span>
                </Show>
                <Show when={offersPlace(info().offers, "card") && !cardLineOff(info().id) && cardLineMuted(info().id)}>
                  <span>Hidden on its home card until you reload: what it sent broke Sova's rules for it.</span>
                </Show>
                <Show when={offersPlace(info().offers, "list") && !listPlaceOff(info().id) && listPlaceMuted(info().id)}>
                  <span>Its people are off the session list until you reload: what it sent broke Sova's rules for them.</span>
                </Show>
                <Show when={listTop.waiting().some((x) => x.id === info().id)}>
                  <span>Not at the top of the session list: 2 other extensions are there.</span>
                </Show>
                <Show when={offersPlace(info().offers, "new-session") && !nsTabOff(info().id) && nsTabMuted(info().id)}>
                  <span>Hidden in New Session until you reload: what it sent broke Sova's rules for it.</span>
                </Show>
                <Show when={offersPlace(info().offers, "session-tab") && !sessionTabOff(info().id) && sessionTabMuted(info().id)}>
                  <span>Hidden in the session pane until you reload: what it sent broke Sova's rules for it.</span>
                </Show>
                <Show when={offersPlace(info().offers, "labels") && !labelShowOff(info().id) && labelShowMuted(info().id)}>
                  <span>Its labels are hidden on sessions until you reload: what it sent broke Sova's rules for them.</span>
                </Show>
                <Show when={opening()}>
                  <span role="status">Opening the new session…</span>
                </Show>
              </p>
            )}
          </Show>
        </div>
        {/* The user's switch for what it adds under replies (lib/reply-place), only for one that does. */}
        <Show when={offersPlace(props.info?.offers, "reply")}>
          <button type="button" class="button button-sm button-ghost" onClick={() => slotPolicy.setOff(props.id, !additionsOff(props.id))}>
            {additionsOff(props.id) ? "Show Under Replies" : "Hide Under Replies"}
          </button>
        </Show>
        {/* The same switch for what it adds to session rows (lib/row-place), only for one that does. */}
        <Show when={offersPlace(props.info?.offers, "row")}>
          <button type="button" class="button button-sm button-ghost" onClick={() => rowPolicy.setOff(props.id, !rowAdditionsOff(props.id))}>
            {rowAdditionsOff(props.id) ? "Show on Session Rows" : "Hide on Session Rows"}
          </button>
        </Show>
        {/* The user's switch for its status line on the home card (lib/card-place), only for one that adds one. */}
        <Show when={offersPlace(props.info?.offers, "card")}>
          <button type="button" class="button button-sm button-ghost" onClick={() => cardPolicy.setOff(props.id, !cardLineOff(props.id))}>
            {cardLineOff(props.id) ? "Show on Home Card" : "Hide on Home Card"}
          </button>
        </Show>
        {/* The same switch for its people on the session list (lib/list-place), only for one that declares them. */}
        <Show when={offersPlace(props.info?.offers, "list")}>
          <button type="button" class="button button-sm button-ghost" onClick={() => listPolicy.setOff(props.id, !listPlaceOff(props.id))}>
            {listPlaceOff(props.id) ? "Show People in Session List" : "Hide People in Session List"}
          </button>
        </Show>
        {/* The same switch for its controls at the top of the session list (lib/list-top-page), only for one that adds them. */}
        <Show when={offersPlace(props.info?.offers, "list-top")}>
          <button type="button" class="button button-sm button-ghost" onClick={() => listTopPolicy.setOff(props.id, !listTopOff(props.id))}>
            {listTopOff(props.id) ? "Show at Top of Session List" : "Hide at Top of Session List"}
          </button>
        </Show>
        {/* The same switch for the labels it shows on session rows and in the head (lib/label-show-page), only for one that shows them. */}
        <Show when={offersPlace(props.info?.offers, "labels")}>
          <button type="button" class="button button-sm button-ghost" onClick={() => labelShowPolicy.setOff(props.id, !labelShowOff(props.id))}>
            {labelShowOff(props.id) ? "Show Labels on Sessions" : "Hide Labels on Sessions"}
          </button>
        </Show>
        {/* The yes its drawing there has to run the extension's own commands (§app.extensions/list-top-view), only while it stands. */}
        <Show when={offersPlace(props.info?.offers, "list-top")}>
          <DrawingRuns id={props.id} />
        </Show>
        {/* The same switch for its tab in New Session (lib/ns-ext-tab), only for one that adds one. */}
        <Show when={offersPlace(props.info?.offers, "new-session")}>
          <button type="button" class="button button-sm button-ghost" onClick={() => nsTabPolicy.setOff(props.id, !nsTabOff(props.id))}>
            {nsTabOff(props.id) ? "Show in New Session" : "Hide in New Session"}
          </button>
        </Show>
        {/* The same switch for its tab in the session pane (lib/session-ext-tab), only for one that adds one. */}
        <Show when={offersPlace(props.info?.offers, "session-tab")}>
          <button type="button" class="button button-sm button-ghost" onClick={() => sessionTabPolicy.setOff(props.id, !sessionTabOff(props.id))}>
            {sessionTabOff(props.id) ? "Show in Session Pane" : "Hide in Session Pane"}
          </button>
        </Show>
        {/* Its transcript cards' trust (§chat.transcript-cards/trust), only for one that declares cards. */}
        <Show when={props.info?.offers?.cards?.length}>
          <ExtCardsTrust id={props.id} />
        </Show>
        <button type="button" class="button button-icon button-ghost" onClick={() => void reloadExtension()} aria-disabled={reloading() ? "true" : undefined} aria-label="Reload Extension" title={reloading() ? "Reloading…" : "Reload Extension"}>
          <Icon name="refresh" />
        </button>
        <a
          class="button button-icon button-ghost"
          href={place.src()}
          target="_blank"
          rel="noopener"
          aria-label="Open in New Tab"
          title="Open in New Tab"
        >
          <Icon name="external" />
        </a>
      </header>
      {/* Why its description can't be used: whole, at every width, where the line above would cut it. */}
      <Show when={props.info?.dev?.line}>
        {(line) => (
          <p class="ext-dev-line" role="status">
            {line()}
          </p>
        )}
      </Show>
      <Show
        when={props.info?.page !== false && !props.info?.changed}
        fallback={
          <div class="center-fill">
            <div class="empty">
              <p class="empty-title">{props.info?.changed ? `${props.info.title} changed, so its page is off until you approve it.` : `${props.info?.title ?? props.id} has no page of its own.`}</p>
              <button type="button" class="button empty-action" onClick={() => openSettings("extensions")}>
                Open Settings
              </button>
            </div>
          </div>
        }
      >
        <Show when={missing()}>
          <div class="center-fill">
            <div class="empty">
              <p class="empty-title">{props.info?.title ?? props.id} has no page to show yet.</p>
              <p class="empty-body">It shows here by itself once its files are built.</p>
            </div>
          </div>
        </Show>
        <iframe
          class="ext-frame"
          hidden={missing()}
          onLoad={place.loaded}
          classList={{ "ext-frame-max": maximized() }}
          ref={(el) => {
            frame = el;
            place.attach(el);
          }}
          src={untrack(place.src)}
          title={props.info?.title ?? props.id}
          allow="fullscreen"
          allowfullscreen
        />
      </Show>
    </Show>
  );
}

/** Its drawing at the top of the session list may run its commands: said only while you allowed it, with the way back to being asked. */
function DrawingRuns(props: { id: string }) {
  const [runs, { refetch }] = createResource(() => props.id, (id) => getDrawingRuns(id).catch(() => false));
  const [busy, setBusy] = createSignal(false);
  const askAgain = async () => {
    if (busy()) return;
    setBusy(true);
    try {
      await setDrawingRuns(props.id, false);
      announce("Sova asks again before its drawing runs an action.");
    } catch (err) {
      toast(`Its drawing may still run its actions: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
      void refetch();
    }
  };
  return (
    <Show when={runs()}>
      <span class="ext-cards-trust text-muted">Its drawing may run its own actions.</span>
      <button type="button" class="button button-sm" aria-disabled={busy() ? "true" : undefined} onClick={() => void askAgain()}>
        Ask Again
      </button>
    </Show>
  );
}

/**
 * Whether an extension's transcript cards are trusted to act for you, with Stop Trusting Cards while
 * they are, which takes effect on their next command. Trusting happens on a card, the first time one
 * wants to act; nothing here grants it.
 */
function ExtCardsTrust(props: { id: string }) {
  const [trust, { refetch }] = createResource(() => props.id, getExtensionCardsTrust);
  const [busy, setBusy] = createSignal(false);
  const stop = async () => {
    const t = trust();
    if (!t || busy()) return;
    setBusy(true);
    try {
      await setCardTrust(t.owner, false);
    } catch (err) {
      toast(`Cards still trusted: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
      void refetch();
    }
  };
  return (
    <Show when={trust()?.trusted}>
      <span class="ext-cards-trust text-muted">Its cards are trusted to act for you.</span>
      <button type="button" class="button button-sm" aria-disabled={busy() ? "true" : undefined} onClick={() => void stop()}>
        Stop Trusting Cards
      </button>
    </Show>
  );
}
