import { setProfileStartAdopt } from "./lib/profile-start";
import { deliverStranded, handOverWhenGoing } from "./lib/chat-outbox";
import { chatCourier } from "./lib/chat-courier";
import { loadAdversarialReview } from "./lib/align-review";
import { batch, createComponent, createEffect, createMemo, createResource, createSignal, lazy, Match, on, onCleanup, Show, Switch, untrack, type Component } from "solid-js";
import { sharingOffHere } from "./lib/public-links";
import { createStore, reconcile } from "solid-js/store";
import { Portal } from "solid-js/web";
import type { ChatClaudeLogin, SessionSummary, WorkerInfo } from "../shared/protocol";
import { inOpenScope, reuseUnchanged } from "./lib/summary-diff";
import { stampListRows } from "./lib/composer-known";
import { OptimisticArchive, type ArchiveMutation } from "./lib/optimistic-archive";
import { agentsTokensWanted, setAgentsFeedSource } from "./lib/agents-feed";
import { setExplanationsFeedSource } from "./lib/explanations-feed";
import {
  ApiError,
  createScratchSession,
  createSession,
  fetchAgents,
  fetchExplanations,
  fetchExtensions,
  fetchMesh,
  fetchMeshHello,
  fetchMeshSessions,
  fetchUsage,
  getAttention,
  getOverseer,
  getSessionSummaryById,
  getThemes,
  readSessionList,
  type SessionListAnswer,
  setSessionArchived,
} from "./lib/api";
import { socketReconnects } from "./lib/socket";
import { watchUpdates } from "./lib/updates";
import { actSessionCount, setAppBadge } from "./lib/push";
import { firstBaseline, helloNews, weighHello, HELLO_POLL_MS, meshReadInit, pathOfViewKey, sessionViewKey, watchMove, HOST_CONFIRM_MS, seedPeerList, setHostCheck, type HelloBaseline, type PendingHost, type HelloChange, sessionHrefOn } from "./lib/mesh";
import { activeHostFilter, hostScope, noteSessionsHidden, sessionsHiddenBy } from "./lib/mesh";
import { hostLabel, hostOf, isMeshHash, joinHostLists, linkedSessionRow, meshRetryDelay, meshState, meshOn, meshPeers, mergePeerLists, noteHost, notePeerOrgs, notePeerProjects, notePeerSessions, peerCantOpen, peerInfo, sameMeshInfo, selfName, sessionRouteFromHash, updateNeededFor, setMeshState } from "./lib/mesh";
import { bindKey } from "./commands/keys";
import { composerOf } from "./commands/composers";
import { DETAILS_BESIDE_QUERY, OVERLAY_CANDIDATES, startTyping } from "./lib/type-anywhere";
import { closePalette, paletteRequest, togglePalette, type PaletteHost, type ShellHost } from "./commands/palette-open";
import { bindAppKeys, changesAsk, closeChatChanges } from "./commands/app-keys";
import { startKeyboardSets } from "./lib/keyboard-sets";
import { isOverseerHash, OVERSEER_HASH, overseerHistoryId, overseerRedirect } from "./lib/overseer";
import { followListRows, onFeedPush, requestListRead, sessionFeedOpen } from "./lib/session-feed";
import { ListRows, ROW_STAMP_SLACK_MS } from "./lib/list-rows";
import { ListReads, listErrorOf, type ListError } from "./lib/list-reads";
import { mainViewNeedsArchived, needArchivedRows, onArchivedRowsWanted, type MainView } from "./lib/archived-rows";
import { onPageBack } from "./lib/page-back";
import { sessionIdFromHash, setGroupLinkIndex, setSessionIndex } from "./lib/session-links";
import type { CostsQuery } from "./lib/cost-history";
import type { PerfQuery } from "./lib/perf";
import type { TimeQuery } from "./lib/time-totals";
import { agentsHref, insightsRouteFromHash, legacyInsightsTarget } from "./lib/insights";
import { transcriptRoot } from "./lib/jump";
import { groupRouteFromHash } from "./lib/group-route";
import { extHref, extRouteFromHash } from "./lib/ext-route";
import { movedOrgHash, orgsRouteFromHash } from "./lib/orgs-route";
import { canonicalProjectHash, projectsRouteFromHash } from "./lib/projects-route";
import { projectSummaryKey, recall } from "./lib/page-cache";
import type { ProjectSummary } from "../shared/projects";
import { onListRefresh } from "./lib/list-refresh";
import { SCRATCH_DELETED_EVENT, type ScratchDeleted } from "./lib/scratch";
import { sessionIdOfPath } from "./lib/links";
import { groupMembersOf } from "./lib/regions";
import { loadSessionGroups, sessionGroups, sessionGroupsLoaded } from "./lib/session-groups";
import { createThenArchive, dropArchived, newFromScratch, newSessionCwd, offersCwd, thisHostSessions } from "./lib/new-session";
import { showHiddenFolders } from "./lib/hidden-folders";
import { cwdLabel } from "./lib/remote-session";
import { startRecentPreload } from "./lib/recent-preload";
import { createPoll } from "./lib/poll";
import { noAccount, watchAccountSetup } from "./lib/account-setup";
import { loadModels } from "./lib/models";
import { backgroundReads, pollReads } from "./lib/request-gate";
import { reconcileTheme } from "./lib/theme";
import { rememberedWidth, setSpine, spine, spineWidth } from "./lib/spine";
import { isOverviewHash, launchHome, leaveOverview } from "./lib/overview-route";
import { sessionsGlance } from "./lib/home-sessions";
import { applySidebarWidth } from "./lib/sidebar-width";
import { closeSettings, loadSettingsSections, openSettings, openSettingsAddress, settingsAddressFromHash, settingsHashNamesSection, settingsOpenAt, settingsTabFromHash, type SettingsAddress } from "./lib/settings-nav";
import type { RewindControl } from "./lib/inputs";
import { activeTab, announce, focusMoving, focusView, groupSendAll, helperAsked, home, setActiveTab, setAdopter, setDraftText, toast } from "./lib/ui-state";
import { ensureHome } from "./lib/home-folder";
import { createPaneInsight } from "./lib/pane-insight";
import type { SessionRowActions } from "./lib/session-row-actions";
import { sessionWorking } from "./lib/workers";
import { answeredPeers, workPeers } from "./lib/work-now";
import { HostUpdatePage } from "./components/HostUpdatePage";
import { ExplanationsCard } from "./components/ExplanationsCard";
import { ExtensionCards } from "./components/ExtensionCards";
import { ConnectAccountCard } from "./components/ConnectAccountCard";
import { HomeSessionsCard } from "./components/HomeSessionsCard";
import { OverviewActions } from "./components/OverviewActions";
import { OverviewProjects } from "./components/OverviewProjects";
import { OverviewOrgsCard } from "./components/OverviewOrgsCard";
import { OverviewSharesCard } from "./components/OverviewSharesCard";
import { MeshCard } from "./components/MeshCard";
import { StaleTabBanner } from "./components/StaleTabBanner";
import { isSharesHash } from "./lib/session-shares";
import { shareRouteFromHash } from "./lib/share-slice";
import { closeMeshDetails, meshDetailsOpen } from "./lib/mesh-details";
import { closeMonitor, monitorOpen } from "./lib/monitor-nav";
import { paneIdFor, workspaceFocus } from "./lib/group-pane";
import type { PaneWiring } from "./components/GroupView";
import type { PaneInsight, TabId } from "./components/SessionPane";
import { keptTab } from "./lib/pane-tabs";
import { setExtensionTabHost } from "./lib/open-extension-tab";
import { SessionView } from "./components/SessionView";
import { startTimeSpent } from "./lib/time-spent";
import { BrandLink, sessionHref, Sidebar } from "./components/Sidebar";
import { SidebarResizer } from "./components/SidebarResizer";
import { GlobalRegions } from "./components/GlobalRegions";
import { Icon } from "./components/ui";
import { ExtensionsContext } from "./lib/reply-place";
import { setExtensionListRefresh } from "./lib/extension-list-refresh";
import { DEV_LIST_POLL_MS, noteExtensionList } from "./lib/extension-reloads";
import { lockedStart, sovaStart } from "./lib/start-session-sova";
import { createListPlace, ListPlaceContext } from "./lib/list-place";
import { createLabelShow, LabelShowContext } from "./lib/label-show-page";
import { createListTopDoor, ListTopContext } from "./lib/list-top-door";
import { labelsAsk, labelsMissing, noteLabelsRead, onLabelsAsk } from "./lib/labels-ask";

/** The session the hash names. A peer's (`#/p/<host>/s/<path>`) records its host first, so every
    request the view makes for it goes there even before the peer's list has loaded. */
function pathFromHash(): string | null {
  const r = sessionRouteFromHash(location.hash);
  if (!r) return null;
  if (r.host) noteHost(r.path, r.host);
  return r.path;
}

/**
 * Insights moved from one `#/insights` page to `#/usage` and `#/agents`. Old links are swapped in
 * place: replaceState adds no history entry (so Back skips the dead URL) and fires no hashchange;
 * callers parse the hash right after.
 */
function redirectLegacyInsights() {
  const to = legacyInsightsTarget(location.hash);
  if (to) history.replaceState(history.state, "", to);
}

/** The route before this one, for a `#/settings/<tab>` link: the dialog opens over it. */
let lastHash = "#/";
/**
 * `#/settings/<tab>` opens Settings at that tab over the screen it was followed from, and
 * `#/settings/<tab>/section/<id>` at one of its sections (a section it doesn't have opens the screen and
 * says why): the hash goes back to that screen's in place (no history entry, no hashchange), then
 * callers parse it.
 */
function openSettingsFromHash() {
  const hash = location.hash;
  if (!settingsTabFromHash(hash)) {
    lastHash = hash || "#/";
    return;
  }
  history.replaceState(history.state, "", lastHash);
  const open = (at: SettingsAddress | null) => {
    if (at) openSettingsAddress(at);
  };
  // A section is looked up in the screens' pages, read when a link names one; if they can't be read, the link opens
  // its screen without the section.
  if (settingsHashNamesSection(hash)) {
    void loadSettingsSections().then(
      () => open(settingsAddressFromHash(hash)),
      () => {
        const tab = settingsTabFromHash(hash);
        if (tab) openSettings(tab);
      },
    );
  }
  else open(settingsAddressFromHash(hash));
}

/** While a run is in flight and the session feed is down, re-read the list often enough that the
    Busy chip clears itself when the run settles in a session nobody is looking at. Idle costs
    nothing: the interval only exists while something is busy with no feed. */
const BUSY_POLL_MS = 5_000;
/** One return to the page (focus, the tab shown, the feed socket reopening) is one list read: a read sent this
    recently covers the rest of its events. */
const RETURN_READ_MS = 5_000;
/** A list from the server's saved copy (right after its start) that no check has followed this long is read again. */
const SAVED_CHECK_MS = 30_000;

/** Insights polling (paused while the tab is hidden). The usage file itself changes ≤ every 3 min. */
const USAGE_POLL_MS = 60_000;
const AGENTS_POLL_MS = 5_000;
/** The explanations store only changes when a /explain subagent finishes; the overview card and
    the Explanations page can wait a minute for a new one. */
const EXPLAIN_POLL_MS = 60_000;

/** `#/overseer` (null: another route), with the earlier file `#/overseer/h/<id>` names. */
const overseerRouteFromHash = (hash: string) => (isOverseerHash(hash) ? { historyId: overseerHistoryId(hash) } : null);
/** Installed extensions and their health; the server caches each health probe for 10 s. */
const EXTENSIONS_POLL_MS = 15_000;
/** While a peer is configured, its status and its sessions are re-read this often. Never with none. */
const MESH_POLL_MS = 15_000;
const folded = () => window.matchMedia("(max-width: 767px)").matches;
/** The command palette, the shortcut sheet and the Changes viewer Alt+M opens: their own files, fetched on their first opening. */
const CommandPalette = lazy(() => import("./components/CommandPalette"));
const ShortcutSheet = lazy(() => import("./components/ShortcutSheet"));
const ChangesKeyDialog = lazy(() => import("./components/ChangesKeyDialog"));

/**
 * The column's loading skeleton while a screen's own file is on its way (§app.shell/on-demand-screens):
 * a quiet block in the app's own surface, labelled for a screen reader and with no visible words.
 */
function ScreenArriving() {
  return (
    <div class="app-loading" role="status" aria-busy="true" aria-label="Loading this screen">
      <span class="skeleton skeleton-title" />
      <span class="skeleton skeleton-line" />
      <span class="skeleton skeleton-line" style={{ width: "60%" }} />
    </div>
  );
}

/**
 * A screen the main column never got, in the column's own failure shape (the `.empty` a session that
 * is gone uses): its code file could not be fetched. Try Again loads the page again: `screen` asks
 * for each file once per page, and an older browser keeps a failed import for the page's life (a
 * newer one asks again by itself; lib/module-load), while a page fetched afresh works in any browser.
 */
function ScreenLoadFailure() {
  return (
    <div class="center-fill">
      <div class="empty">
        <p class="empty-title">This screen couldn't be loaded.</p>
        <p class="empty-body">Its code couldn't be downloaded.</p>
        <button type="button" class="button empty-action" onClick={() => location.reload()}>
          Try Again
        </button>
      </div>
    </div>
  );
}

/** A screen's own props, from the module its `load()` resolves. */
type ScreenProps<M> = M extends { default: Component<infer P> } ? P : never;

/**
 * A screen fetched on demand: its file's own chunk is asked for when the screen first draws, the
 * column shows `ScreenArriving` until it lands, and a file that can't be fetched draws
 * `ScreenLoadFailure` in the screen's place — never a skeleton left up forever.
 *
 * The screen itself is then drawn as any other child of the column, not inside a `<Suspense>`: a
 * boundary holds the whole column while a read inside it is pending, and re-draws the screen from
 * scratch when that read settles — so one of the screen's own reads failing would leave the column
 * on the skeleton (or, with an error boundary, claim the whole screen couldn't be loaded). A screen
 * that throws while drawing goes uncaught, exactly as it did when the screens were eager.
 */
function screen<M extends { default: Component<any> }>(load: () => Promise<M>): Component<ScreenProps<M>> {
  type P = ScreenProps<M>;
  // One ask per file for the page's life: a second screen of the same kind, and a remount, share it.
  let asked: Promise<{ default: Component<P> }> | undefined;
  const once = () =>
    (asked ??= load()
      .then((m) => ({ default: m.default as Component<P> }))
      .catch(() => ({ default: ScreenLoadFailure as Component<P> })));
  return (props: P) => {
    const [Arrived, setArrived] = createSignal<Component<P> | null>(null);
    void once().then((m) => setArrived(() => m.default));
    return (
      <Show when={Arrived()} fallback={<ScreenArriving />}>
        {(Screen) => createComponent(Screen(), props)}
      </Show>
    );
  };
}

/**
 * Every screen off the first path, and every dialog not opened by the landing page's own cards:
 * each is its own file, fetched when its route or its opener first renders it. The shell, the
 * session list, the chat, the composer, the landing cards and the ui primitives stay eager.
 *
 * The screens drawn inside the main column are loaded by `screen`, which gives each its skeleton
 * while it arrives and its own words when it can't be fetched; the dialogs, which render outside
 * the column, load as they are.
 */
const AccessPage = screen(() => import("./components/AccessPage").then((m) => ({ default: m.AccessPage })));
const OverseerView = screen(() => import("./components/OverseerView").then((m) => ({ default: m.OverseerView })));
const UsageView = screen(() => import("./components/UsageView").then((m) => ({ default: m.UsageView })));
const AgentsView = screen(() => import("./components/AgentsView").then((m) => ({ default: m.AgentsView })));
const ExplanationsView = screen(() => import("./components/ExplanationsView").then((m) => ({ default: m.ExplanationsView })));
const GroupView = screen(() => import("./components/GroupView").then((m) => ({ default: m.GroupView })));
const ProjectsView = screen(() => import("./components/ProjectsView").then((m) => ({ default: m.ProjectsView })));
const OrgsView = screen(() => import("./components/OrgsView").then((m) => ({ default: m.OrgsView })));
const MeshView = screen(() => import("./components/MeshView").then((m) => ({ default: m.MeshView })));
const SharesPage = screen(() => import("./components/SharesPage").then((m) => ({ default: m.SharesPage })));
const SharePage = screen(() => import("./components/SharePage").then((m) => ({ default: m.SharePage })));
const ExtensionView = screen(() => import("./components/ExtensionView").then((m) => ({ default: m.ExtensionView })));
const NewSessionDialog = lazy(() => import("./components/NewSessionDialog").then((m) => ({ default: m.NewSessionDialog })));
const SettingsDialog = lazy(() => import("./components/SettingsDialog").then((m) => ({ default: m.SettingsDialog })));
const MeshDetails = lazy(() => import("./components/MeshDetails").then((m) => ({ default: m.MeshDetails })));
const MeshProposalDialog = lazy(() => import("./components/MeshProposalDialog").then((m) => ({ default: m.MeshProposalDialog })));
const ResourceMonitor = lazy(() => import("./components/ResourceMonitor").then((m) => ({ default: m.ResourceMonitor })));
const SessionPane = lazy(() => import("./components/SessionPane").then((m) => ({ default: m.SessionPane })));

/** Live `matchMedia` (the ExplainTiles pattern): the spine is a desktop affordance, so it only
    shows while the viewport is unfolded, and a resize across 768px swaps it in or out. */
function createMediaQuery(query: string) {
  const mql = window.matchMedia(query);
  const [matches, setMatches] = createSignal(mql.matches);
  const onChange = () => setMatches(mql.matches);
  mql.addEventListener("change", onChange);
  onCleanup(() => mql.removeEventListener("change", onChange));
  return matches;
}

export function App() {
  // Settings → Alignment's saved review switch gates parts of the UI (adversarial review): read once.
  loadAdversarialReview();
  // What an earlier page couldn't hand the server as it went (a reload or a closed tab while its chat
  // started) goes now (§chat.transcript/send-while-starting).
  deliverStranded(chatCourier);
  // …and what this page holds as it goes is handed to the server then, not left for a next load.
  handOverWhenGoing(chatCourier);
  const [listError, setListError] = createSignal<ListError | null>(null);
  /** Bumped on every successful list load, so views can tell a fresh list from a stale one. */
  const [listVersion, setListVersion] = createSignal(0);
  /** Sessions we just created: shown before the list catches up, and — because a never-sent one
      is a hidden husk — the row (and the open view's summary) it keeps while this tab lives. */
  const created = new Map<string, SessionSummary>();
  /** Bumped when `created` gains an entry: the Map isn't reactive, and the new row must show now. */
  const [createdVersion, setCreatedVersion] = createSignal(0);
  /**
   * The open session's summary, kept when a list reload stops carrying it (see the fetcher): a
   * never-sent session whose draft was just cleared is a hidden husk again, and emptying the
   * composer must not pull the open view out from under the user. The view only — the sidebar
   * stays the list's truth, so the row does go away — and the next route change drops this.
   */
  const [openKept, setOpenKept] = createSignal<SessionSummary | null>(null);
  /** Sessions a link opened that the list doesn't carry (`#/sid/<id>`, resolved by the server):
      the view's summary only, never a sidebar row. */
  const [linked, setLinked] = createSignal<Record<string, SessionSummary>>({});
  // The fetcher never rejects: on failure it keeps the previous list and reports the error,
  // so reading the resource never throws.
  const [archiveVersion, setArchiveVersion] = createSignal(0);
  const archiveChanges = new OptimisticArchive(() => setArchiveVersion((v) => v + 1));
  /** A list as the server gave it, landed: what a full read and a feed delta both go through. `at`:
      what a row says is at least this fresh (lib/composer-known). */
  const landList = (answer: SessionSummary[], value: SessionSummary[] | undefined, at: number): SessionSummary[] => {
    const next = reuseUnchanged(answer, value);
    stampListRows(next, at);
    archiveChanges.observe(next, (path) => !hostOf(path));
    setSessionIndex(next);
    // An open never-sent session stays readable when a later list drops it: clearing its draft to
    // empty makes it a hidden husk again, and the view must not vanish with the row. Only then —
    // a titled session that leaves the list really is gone, and says so. Later loads don't undo
    // this: the summary is kept until the route moves to another session.
    const open = pathFromHash();
    const openNow = open ? next.find((s) => s.path === open) : undefined;
    if (openNow) setOpenKept(openNow.title === "Untitled" ? openNow : null);
    setListError(null);
    setListVersion((v) => v + 1);
    return next;
  };
  /** The list as the server last gave it (the archive overlay is `list`'s). Undefined until the first read lands. */
  const [listHeld, setListHeld] = createSignal<SessionSummary[] | undefined>(undefined);
  /** A list read is running (lib/list-reads): with no list yet, the sidebar shows its placeholder rows. */
  const [listBusy, setListBusy] = createSignal(false);
  /** A read has gone LIST_SLOW_MS with no list: the sidebar says it is still loading instead. */
  const [listSlow, setListSlow] = createSignal(false);
  /** Bytes the running read has received so far (the still-loading note's live fact). */
  const [listBytes, setListBytes] = createSignal(0);
  /** How many rows the Archive counts that the list held leaves out (the open scope, lib/summary-diff `inOpenScope`),
      or null while it holds every row. */
  const [archivedLeftOut, setArchivedLeftOut] = createSignal<number | null>(null);
  /** The main threads and folders the open scope leaves out (lib/summary-diff `archivedGlance`), for the overview's
      counts; null while every row is held, or when the server doesn't say. */
  const [glanceLeftOut, setGlanceLeftOut] = createSignal<[number, number] | null>(null);
  /** A place on screen needs the rows the first read leaves out (lib/archived-rows): while it does, every read reads
      every row; once none does, reads go back to the open scope. */
  const [archivedWanted, setArchivedWanted] = createSignal(false);
  /** The list kept current from the session feed's changed rows (lib/list-rows.ts): a full read
      only when it can't follow them. */
  const listRows = new ListRows({
    refetch: () => requestListRead(() => listReads.request()),
    publish: (rows) => {
      const value = listHeld();
      const next = landList(rows, value, Date.now() - ROW_STAMP_SLACK_MS);
      if (next !== value) setListHeld(next);
    },
    heldBack: (n, glance) => {
      setArchivedLeftOut(n);
      if (glance) setGlanceLeftOut(glance);
    },
    // The reconnect's read went out before the hello said the server started again: send it as a first read.
    restartedDuringRead: () => {
      if (listReads.busy) listReads.replace();
    },
  });
  onCleanup(followListRows(listRows));
  /** A read brought no rows (failed, or dropped): what the feed sent meanwhile lands on the rows held, its archived
      count and its rows in one step. */
  const landWaiting = () =>
    batch(() => {
      const moved = listRows.fetchFailed();
      if (moved) setListHeld(landList(moved, listHeld(), Date.now() - ROW_STAMP_SLACK_MS));
    });
  /** The re-read a saved list gets when no check follows it (SAVED_CHECK_MS). */
  let savedCheck: ReturnType<typeof setTimeout> | undefined;
  /** What a read brings back to `land`: its answer, and what it was sent against. */
  type ListLanding = { answer: SessionListAnswer; revision: number; at: number; labels: string | null };
  /** The list's reads, one at a time (lib/list-reads): asked for again while one runs, one more goes after it;
      a finished one always lands; a hung one is sent again. */
  const listReads = new ListReads<ListLanding>({
    read: async (io) => {
      const revision = archiveChanges.revision;
      const at = Date.now();
      const labels = labelsAsk();
      setListBusy(true);
      setListBytes(0);
      listRows.fetchStarted();
      try {
        // Home rides with the list's read (lib/home-folder), so its first paint already shows `~/…`;
        // each later read asks again while it is still unknown.
        const [answer] = await Promise.all([
          readSessionList({
            scope: untrack(archivedWanted) ? "all" : "open",
            // After a server start (the feed's new epoch) the read may take its saved copy, as a first read does.
            again: untrack(listHeld) !== undefined && !listRows.restarted,
            saved: true,
            signal: io.signal,
            sent: io.sent,
            progress: (bytes) => {
              io.progress();
              setListBytes(bytes);
            },
          }),
          ensureHome(),
        ]);
        io.signal.throwIfAborted();
        return { answer, revision, at, labels };
      } catch (err) {
        // Failed or aborted: what the feed sent meanwhile still lands on the rows held.
        landWaiting();
        throw err;
      }
    },
    land: ({ answer, revision, at, labels }) => {
      setListBusy(false);
      const value = listHeld();
      if (value && revision !== archiveChanges.revision) {
        // An archive change made it stale: dropped, as always, and read again; what the feed sent meanwhile still lands.
        landWaiting();
        listReads.request();
        return;
      }
      // With the rows, in one step: what the list leaves out and the rows it holds are one fact (between the two, a list
      // of archived chats alone would read as no sessions), and a filter by a label starts on rows that carry it (lib/labels-ask).
      batch(() => {
        // A server that sends every row whatever the scope says no count: it holds them all.
        if (answer.heldBack !== null) {
          setArchivedLeftOut(answer.heldBack);
          setGlanceLeftOut(answer.glance);
        }
        const rows = listRows.snapshot(answer.rows, answer.at, answer.heldBack === null ? "all" : "open", answer.saved);
        // The server's saved copy, right after its start: its check comes on the feed (rows, then rows_check).
        // Should none come (no rows socket, a lost frame), read again: by then the server answers checked.
        if (listRows.provisional) {
          clearTimeout(savedCheck);
          savedCheck = setTimeout(() => listRows.provisional && listReads.request(), SAVED_CHECK_MS);
        }
        if (listRows.held === "all") {
          setArchivedLeftOut(null);
          setGlanceLeftOut(null);
        }
        noteLabelsRead([null], labels);
        setListHeld(landList(rows, value, at));
      });
    },
    // Only with no list yet: once one landed, a failed or hung read is tried again quietly (`retrying`).
    fail: (err) => {
      setListBusy(false);
      setListError(listErrorOf(err));
    },
    retrying: () => setListBusy(false),
    onSlow: setListSlow,
  });
  onCleanup(() => {
    listReads.dispose();
    clearTimeout(savedCheck);
  });
  /** Read the list now, or once after the read running. */
  const refresh = () => listReads.request();
  /** The reader came back to the page, or the feed reconnected: a read sent in the last RETURN_READ_MS covers it,
      so one return is one read whatever events it fires. */
  const refreshOnReturn = () => listReads.request({ within: RETURN_READ_MS, wake: true });
  // A place needs the held-back rows: the next read reads every row (a read of the open scope running is replaced,
  // unless it is the page's first, which lands first). None does any more: the reads after go back to the open scope.
  onCleanup(
    onArchivedRowsWanted((wanted) => {
      setArchivedWanted(wanted);
      if (!wanted || (listRows.held === "all" && untrack(listHeld))) return;
      if (listReads.busy && untrack(listHeld)) listReads.replace();
      else listReads.request();
    }),
  );
  listReads.request();
  const list = createMemo<SessionSummary[] | undefined>((previous) => {
    archiveVersion();
    return archiveChanges.apply(listHeld(), previous);
  }); // keeps the old list on screen while refreshing

  // ---- The peer mesh: dormant unless GET /api/mesh names a peer ------------------------------
  /** Why the mesh couldn't be read (a server without the mesh routes, say). The page then reads
      as mesh off; only a peer's own link says it (see `peerDown`). */
  const [meshError, setMeshError] = createSignal<string | null>(null);
  /** Failures in a row, and the retry they scheduled (only for a failure that may pass). */
  let meshFailures = 0;
  let meshRetry: ReturnType<typeof setTimeout> | undefined;
  /** The host the first answer came from: the one that served this page, whatever answers later. */
  let servedBy: { id: string; label: string } | null = null;
  /** GET /api/mesh has answered, or failed (which reads as off): a `#/sid/` link waits for it. */
  const [meshSettled, setMeshSettled] = createSignal(false);
  const loadMesh = () =>
    fetchMesh(meshReadInit(meshOn()))
      .then((s) => {
        meshFailures = 0;
        servedBy ??= { id: s.self.id, label: selfName(s) };
        // An answer that says what the last one did keeps the last state: every poll would
        // otherwise hand each reader of the mesh a fresh object (lib/mesh `sameMeshInfo`).
        setMeshState((prev) => (sameMeshInfo(prev, s) ? prev : s));
        setMeshError(null);
        setMeshSettled(true);
      })
      .catch((err: Error) => {
        setMeshError(err.message);
        setMeshSettled(true);
        const wait = meshRetryDelay(err instanceof ApiError ? err.status : 0, ++meshFailures);
        clearTimeout(meshRetry);
        // A retry is a background read too: it waits for a slot.
        if (wait !== null) meshRetry = setTimeout(() => void backgroundReads.run(async () => loadMesh()), wait);
      });
  void loadMesh();
  onCleanup(() => clearTimeout(meshRetry));
  /** Each peer's last good session list, by peer id. */
  const [peerLists, setPeerLists] = createSignal<ReadonlyMap<string, SessionSummary[]>>(new Map());
  /** The first GET /api/mesh/sessions has answered or failed: a peer's session a link names is known by now. */
  const [peersSettled, setPeersSettled] = createSignal(false);
  /** The peers whose list in the last answer was a current one: the working count adds only
      those, and any other makes it a floor (lib/work-now.ts). */
  const [peersAnswered, setPeersAnswered] = createSignal<ReadonlySet<string>>(new Set(), {
    equals: (a, b) => a.size === b.size && [...a].every((id) => b.has(id)),
  });
  const loadPeerSessions = async () => {
    if (!meshOn()) return;
    const revision = archiveChanges.revision;
    try {
      const at = Date.now();
      const labels = labelsAsk();
      const answer = await fetchMeshSessions();
      // An answer an archive change made stale is dropped whole: the kept lists stay the ones
      // `peersAnswered` describes.
      if (revision !== archiveChanges.revision) return;
      noteSessionsHidden(answer);
      const answered = answeredPeers(answer);
      setPeersAnswered(answered);
      const next = mergePeerLists(peerLists(), answer, meshPeers());
      // A current answer's rows are as fresh as this read; a kept or stale list keeps its old stamp.
      for (const id of answered) stampListRows(next.get(id) ?? [], at);
      for (const [host, rows] of next) archiveChanges.observe(rows, (path) => hostOf(path) === host);
      for (const p of meshPeers()) {
        const rows = next.get(p.id) ?? [];
        notePeerSessions(p.id, rows.map((s) => s.path));
        // Its organizations' pages route there too (§mesh.remote-sessions/org-pages).
        notePeerOrgs(p.id, [...new Set(rows.flatMap((s) => (s.org ? [s.org.orgId] : [])))]);
        // And its projects' (placed or not).
        notePeerProjects(p.id, [...new Set(rows.flatMap((s) => (s.project ? [s.project.projectId] : s.org?.projectId ? [s.org.projectId] : [])))]);
      }
      batch(() => {
        // Only of those that sent rows: one that didn't keeps its old ones, read with what was asked then.
        noteLabelsRead(answer.peers.filter((p) => p.sessions).map((p) => p.id), labels);
        setPeerLists(next);
      });
    } catch {
      // Keep the last lists: the peers' own status (GET /api/mesh) says what is down. None of them
      // is current now, so the working count leaves them out.
      setPeersAnswered(new Set<string>());
    } finally {
      // An answer an archive change made stale still settles: the next poll brings the lists.
      setPeersSettled(true);
    }
  };
  // Gated on the boolean, not on the mesh state: the effect read `meshOn()` straight, which reads
  // the whole state, so every mesh poll re-ran it — an extra peer-session fetch and a restarted
  // interval each time (agents/frontend/overview.md, the `on(deps)` note).
  const meshIsOn = createMemo(meshOn);
  createEffect(() => {
    if (!meshIsOn()) {
      if (untrack(peerLists).size) setPeerLists(new Map());
      return;
    }
    void untrack(loadPeerSessions);
    // The mesh poll is a background read (one waiting at most); a reconnect's own reads are not.
    const reads = pollReads();
    const t = setInterval(() => {
      if (document.hidden) return;
      void reads.run(async () => {
        await loadMesh();
        await loadPeerSessions();
      });
    }, MESH_POLL_MS);
    onCleanup(() => {
      reads.stop();
      clearInterval(t);
    });
  });
  /** The mesh going off closes Mesh details for good: it doesn't reappear when the mesh comes back. */
  createEffect(() => {
    if (!meshOn()) closeMeshDetails();
  });
  /** Every peer's part of the working count: its list while current, else null (a floor). */
  const peerWork = createMemo(() => workPeers(meshPeers(), peerLists(), peersAnswered(), sessionsHiddenBy));
  /** This host's sessions, then every peer's: the sidebar's list. With no peer it IS `list()`. */
  const allSessions = createMemo(() => {
    const l = list();
    const peers = peerLists();
    if (!l || peers.size === 0) return l;
    return joinHostLists(l, peers);
  });
  /**
   * The sidebar's rows: the server list plus the sessions this tab created that the server does
   * not carry — a new session is a hidden husk until its first user message or a stored draft, so
   * until then this is where its row comes from. A path on both lists takes the server's row
   * (that one carries the draft preview), and clearing a draft to empty leaves the open session
   * readable — through `created` here, or `openKept` for one this tab didn't start.
   */
  const sidebarSessions = createMemo<SessionSummary[] | undefined>((previous) => {
    archiveVersion();
    createdVersion();
    const l = allSessions();
    if (!l || created.size === 0) return archiveChanges.apply(l, previous);
    const listed = new Set(l.map((s) => s.path));
    const extra = [...created.values()].filter((s) => !listed.has(s.path));
    return archiveChanges.apply(extra.length ? [...l, ...extra] : l, previous);
  });
  // Recent's sessions stay in memory, fetched in the background, so opening one paints at once.
  startRecentPreload(sidebarSessions);
  /** The Agents board's sessions: this host's and every peer's, with their pending archive changes, under the session
      list's host rules and the one host filter (lib/mesh `hostScope`). Not this tab's unlisted husks: the board lists
      what the servers do. */
  const boardHostFilter = createMemo(activeHostFilter);
  const boardSessions = createMemo<SessionSummary[] | undefined>((previous) => {
    archiveVersion();
    const l = allSessions();
    return l && archiveChanges.apply(hostScope(l, boardHostFilter(), meshPeers()), previous);
  });

  // Whether an account here can answer: the card on the overview and in a chat come and go with it, no reload.
  watchAccountSetup(() => settingsOpenAt() !== null);
  createEffect(
    on(noAccount, (none, was) => {
      if (!was || none) return;
      announce("An account is connected. You can start a chat.");
      // The models it brings: the picker's list was read without them.
      void loadModels().catch(() => {});
    }),
  );

  redirectLegacyInsights();
  openSettingsFromHash();
  // A fresh launch on a phone or a folded Fold lands on Home, the list one Back below it (§app.shell/overview): once per
  // tab, before any route is read; never on a hashchange.
  launchHome({
    hash: location.hash,
    narrow: folded(),
    storage: (() => {
      try {
        return sessionStorage;
      } catch {
        return null;
      }
    })(),
    replace: (h) => history.replaceState(history.state, "", h),
    push: (h) => history.pushState(null, "", h),
  });
  /** `#/overview`: the overview as a phone's own page (§app.shell/overview); wide, it is the
      empty main column as always. */
  const [overviewRoute, setOverviewRoute] = createSignal(isOverviewHash(location.hash));
  const [accessRoute, setAccessRoute] = createSignal(location.hash === "#/access");
  const [route, setRoute] = createSignal<string | null>(pathFromHash());
  createEffect(
    on(route, (p) => {
      const kept = openKept();
      if (kept && kept.path !== p) setOpenKept(null);
    }),
  );
  const [groupRoute, setGroupRoute] = createSignal(groupRouteFromHash(location.hash));
  // `sova://g/` links in messages resolve against the groups this tab knows (lib/session-links).
  createEffect(() => sessionGroupsLoaded() && setGroupLinkIndex(sessionGroups()));
  const [insightsRoute, setInsightsRoute] = createSignal(insightsRouteFromHash(location.hash));
  const [overseerRoute, setOverseerRoute] = createSignal(overseerRouteFromHash(location.hash));
  const [extRoute, setExtRoute] = createSignal(extRouteFromHash(location.hash));
  const [meshRoute, setMeshRoute] = createSignal(isMeshHash(location.hash));
  /** `#/shares`: every public link this host and its peers serve (§app.session-share/shares-page). */
  const [sharesRoute, setSharesRoute] = createSignal(isSharesHash(location.hash));
  /** The share page (#/share/<session>): pick a slice and share it (§app.session-share/share-page). */
  const [shareRoute, setShareRoute] = createSignal(shareRouteFromHash(location.hash));
  /** An org page's address names its host when the org is a peer's: noted before the page reads it. */
  const orgsRouteOf = (hash: string) => {
    // An older address (the Workspace tab, now Settings) is replaced, with no history entry.
    const moved = movedOrgHash(hash);
    if (moved) location.replace(moved);
    const r = orgsRouteFromHash(moved ?? hash);
    if (r && r.kind !== "list" && r.host) notePeerOrgs(r.host, [r.id]);
    return r;
  };
  const [orgsRoute, setOrgsRoute] = createSignal(orgsRouteOf(location.hash));
  /** A project page's address names its host when the project is a peer's: noted before the page reads it. */
  const projectsRouteOf = (hash: string) => {
    // `…/merge-queue/ready` is Ready to land's bare address, put in its place with no history entry.
    const canon = canonicalProjectHash(hash);
    if (canon) history.replaceState(history.state, "", (hash = canon));
    const r = projectsRouteFromHash(hash);
    if (r && r.kind !== "list" && r.host) notePeerProjects(r.host, [r.projectId]);
    return r;
  };
  const [projectsRoute, setProjectsRoute] = createSignal(projectsRouteOf(location.hash));
  /** On a project's page (this host's), its root as this tab last read it: New Session opens on that project. */
  const pageProjectRoot = (): string | null => {
    const r = projectsRoute();
    if (!r || r.kind === "list" || r.host) return null;
    return recall<ProjectSummary>(projectSummaryKey(r.projectId))?.root ?? null;
  };
  /** The extension on screen: the view is keyed by this, so a sub-route change never remounts it
      (which would reload the extension's iframe). */
  const extId = createMemo(() => extRoute()?.id ?? null);
  /** The extension asked to fill the window (ext-contract §3.7); ExtensionView owns it. */
  const [extMaximized, setExtMaximized] = createSignal(false);
  /** Team whose session's pane opens on Agents, on `#/agents/<teamKey>` (or a bare team id from an older link). */
  const focusTeam = () => {
    const r = insightsRoute();
    return r?.page === "agents" ? r.team : null;
  };
  // The theme has been on the document since before first paint, out of the localStorage cache
  // (main.tsx). This is the one check that it still exists: an id whose file was deleted, renamed
  // or broken falls back to dark. A fetch that fails changes nothing — an unreachable server
  // is not a reason to lose the theme you picked.
  void getThemes()
    .then(reconcileTheme)
    .catch(() => {});
  const usage = createPoll(fetchUsage, USAGE_POLL_MS);
  // One poll for the whole app (the sidebar feed reads it); it asks for tokens only while a board is shown.
  const agents = createPoll(() => fetchAgents({ tokens: agentsTokensWanted() }), AGENTS_POLL_MS);
  setAgentsFeedSource(agents.data);
  const explanations = createPoll(fetchExplanations, EXPLAIN_POLL_MS);
  setExplanationsFeedSource(explanations.data);
  /** The Overseer's state and the attention digest (the sidebar's Needs you region, the home card
      and the app badge all read it), one copy each for the page. Never on a timer: read at load,
      when the tab is shown again (createPoll) and whenever the session feed (re)opens, then
      replaced by each value the feed pushes on change (lib/session-feed). */
  const overseer = createPoll(getOverseer, null);
  const attention = createPoll(getAttention, null);
  onCleanup(
    onFeedPush({
      resync: () => {
        overseer.refetch();
        attention.refetch();
      },
      attention: (d) => attention.set(d),
      overseer: (o) => overseer.set(o),
    }),
  );
  // The app badge (an installed app, with notifications allowed): the sessions that need you, kept
  // current from the digest this page already reads; zero clears it (lib/push.ts).
  const badgeCount = createMemo(() => {
    const d = attention.data();
    return d ? actSessionCount(d) : null;
  });
  createEffect(() => {
    const n = badgeCount();
    if (n !== null) setAppBadge(n);
  });
  const extensions = createPoll(fetchExtensions, EXTENSIONS_POLL_MS);
  setExtensionListRefresh(() => extensions.refetch());
  // While one is in Development mode the list is read more often, so this window hears of its reloads soon. Never otherwise.
  const [developing, setDeveloping] = createSignal(false);
  createEffect(() => setDeveloping(noteExtensionList(extensions.data())));
  createEffect(() => {
    if (!developing()) return;
    const timer = setInterval(() => !document.hidden && extensions.refetch(), DEV_LIST_POLL_MS);
    onCleanup(() => clearInterval(timer));
  });
  /** The landing page shows the Extensions section only when something is installed. */
  const installed = createMemo(() => {
    const items = extensions.data();
    return items && items.length > 0 ? items : null;
  });
  /** The list place (lib/list-place): an extension's people and owner key, asked once per list. With no
      extension naming `list`: no request, no timer, a declaration of null everywhere. */
  const listPlace = createListPlace({ sessions: list, extensions: extensions.data });
  /** The labels extensions show on session rows and in the header (lib/label-show-page), asked once per list. With no
      extension naming `labels`: no request, no timer, nothing drawn. */
  const labelShow = createLabelShow({ sessions: list, rows: allSessions, extensions: extensions.data });
  /** The top of the session list (lib/list-top): what extensions put there, and its filter. Inert while none names the place. */
  const listTop = createListTopDoor({ sessions: list, extensions: extensions.data, listPlace }, () =>
    Promise.all([import("./lib/list-top-page"), import("./components/ListTop")]).then(([page]) => page.createListTop),
  );
  // The labels extensions name for the list (lib/labels-ask) changed: the peers' rows are read again at once, and this computer's when
  // the ones held were read without one. The feed's own reconnect may find a read it takes for recent enough, sent without it.
  onCleanup(
    onLabelsAsk(() => {
      void loadPeerSessions();
      if (!labelsMissing()) return;
      if (listReads.busy && untrack(listHeld)) listReads.replace();
      else listReads.request();
    }),
  );
  const [creating, setCreating] = createSignal(false);
  /** A folder New Session opens set to (a Home project card's New Chat…); cleared when the dialog closes. */
  const [newSessionPrefill, setNewSessionPrefill] = createSignal<string | null>(null);
  const newSessionIn = (root: string) => {
    setNewSessionPrefill(root);
    setCreating(true);
  };
  /** What the new session's message box starts with (the palette's Ctrl/⌘+Enter); cleared with the prefill. */
  const [newSessionText, setNewSessionText] = createSignal<string | null>(null);
  /** The folder New Session opens on: from this host's sessions only, since the dialog opens on this host (an open
      session on another host has that host's folders). */
  const newSessionCwdHere = () => {
    const here = thisHostSessions(summary(), list() ?? [], (p) => !!hostOf(p));
    return newSessionCwd(here.current, here.sessions, (cwd) => offersCwd(cwd, showHiddenFolders()), pageProjectRoot());
  };
  /** An extension whose page asked for New Session on its own tab (§app.extensions/new-session-tab); cleared on close. */
  const [newSessionExt, setNewSessionExt] = createSignal<string | null>(null);
  createEffect(
    on(
      creating,
      (open) => {
        if (open) return;
        batch(() => {
          setNewSessionPrefill(null);
          setNewSessionText(null);
          setNewSessionExt(null);
        });
      },
      { defer: true },
    ),
  );
  /** The command palette is open, by Ctrl/⌘+K or the rename key (commands/palette-open.ts). */
  const paletteOpen = () => paletteRequest() !== null;
  const [shortcutsOpen, setShortcutsOpen] = createSignal(false);
  // The Settings modal is opened from the sidebar foot's gear, and at Modes by the mode menu's
  // "Configure Delegate" (lib/settings-nav.ts holds which tab, so either can open it).
  /** Each open chat's rewind, for the Timeline's input rows. By path: a workspace has several
      chats open at once, and the pane must get the one whose session it is showing. */
  const [rewindControls, setRewindControls] = createSignal<Record<string, RewindControl>>({});
  const setRewindControl = (path: string, control: RewindControl | null) =>
    setRewindControls((m) => {
      if (!control) {
        if (!(path in m)) return m;
        const next = { ...m };
        delete next[path];
        return next;
      }
      return { ...m, [path]: control };
    });
  /**
   * The newest rewind that landed in a chat (a Timeline row asked for it). `changed` is minted here
   * and only grows, like PaneInsight.changed: the pane re-reads its rows on a bump, so two rewinds
   * to the same message still refresh. A refusal never gets here, so it changes nothing. The path gates the fan-out: one session's rewind must never
   * refresh another's pane.
   */
  const [rewound, setRewound] = createSignal<{ path: string; entryId: string; changed: number } | null>(null);
  const noteRewound = (info: { path: string; entryId: string }) =>
    setRewound((prev) => ({ path: info.path, entryId: info.entryId, changed: (prev?.changed ?? 0) + 1 }));
  const [now, setNow] = createSignal(Date.now());

  /** The sessions pane as the 64px spine (lib/spine.ts): the user's choice, on a wide viewport. */
  const unfolded = createMediaQuery("(min-width: 768px)");
  /** Session details sits beside the chat (not over its message box) from this width. */
  const detailsBeside = createMediaQuery(DETAILS_BESIDE_QUERY);
  const collapsed = () => spine() && unfolded();
  // One knob: the collapsed pane is `--sidebar-width` set to `--spine-width`, and nothing else in the
  // CSS knows about it. Expanding writes back the width the resizer last applied.
  createEffect(() => {
    const root = document.documentElement;
    applySidebarWidth(root, collapsed() ? spineWidth(root) : rememberedWidth());
  });
  const onFocus = () => {
    setNow(Date.now());
    void loadPeerSessions();
    overseer.refetch();
    attention.refetch();
  };
  /**
   * A session link from a message (`sova://s/<id>`) the list couldn't resolve points at
   * `#/sid/<id>`: swapped in place for the session's own route. The list first, peers' rows
   * included (a peer's session opens on its host); a session it doesn't carry (it omits those
   * with no user message) is asked of this host's server, and only the server's "not found" says
   * the session is gone.
   */
  let resolvingId: string | null = null;
  const resolveSessionIdRoute = () => {
    const id = sessionIdFromHash(location.hash);
    if (!id) return;
    // "wait": the effect below comes back here once the lists land
    const s = linkedSessionRow(id, list(), peerLists(), meshSettled() && (!meshOn() || peersSettled()));
    if (s === "wait") return;
    if (s) {
      history.replaceState(history.state, "", sessionHref(s.path));
      return;
    }
    if (resolvingId === id) return;
    resolvingId = id;
    void getSessionSummaryById(id)
      .then(
        (found) => {
          setLinked((m) => ({ ...m, [found.path]: found }));
          if (sessionIdFromHash(location.hash) === id) history.replaceState(history.state, "", sessionHref(found.path));
        },
        (err) => {
          if (sessionIdFromHash(location.hash) !== id) return;
          toast(err instanceof ApiError && err.status === 404 ? "That session is gone." : `Couldn't open that session. ${(err as Error).message}`);
          history.replaceState(history.state, "", "#/");
        },
      )
      .finally(() => {
        resolvingId = null;
        onHash();
      });
  };
  /** A session route to one of the Overseer's own files (an old bookmark, a link from another chat) is the
      Overseer page, or an earlier conversation's History page: swapped in place, like the routes above. */
  const redirectOverseerSession = () => {
    const r = sessionRouteFromHash(location.hash);
    if (!r || r.host) return;
    const to = overseerRedirect(r.path, overseer.data());
    if (to) history.replaceState(history.state, "", to);
  };
  const onHash = () => {
    redirectLegacyInsights();
    openSettingsFromHash();
    resolveSessionIdRoute();
    redirectOverseerSession();
    setRoute(pathFromHash());
    setGroupRoute(groupRouteFromHash(location.hash));
    setInsightsRoute(insightsRouteFromHash(location.hash));
    setOverseerRoute(overseerRouteFromHash(location.hash));
    setExtRoute(extRouteFromHash(location.hash));
    setMeshRoute(isMeshHash(location.hash));
    setSharesRoute(isSharesHash(location.hash));
    setShareRoute(shareRouteFromHash(location.hash));
    setOrgsRoute(orgsRouteOf(location.hash));
    setProjectsRoute(projectsRouteOf(location.hash));
    setOverviewRoute(isOverviewHash(location.hash));
    setAccessRoute(location.hash === "#/access");
  };
  // A `#/sid/` route opened before the first list load resolves when the lists land.
  // A session route to an Overseer file opened before the Overseer's info was read moves once it lands.
  createEffect(on(overseer.data, () => sessionRouteFromHash(location.hash) && onHash(), { defer: true }));
  createEffect(on([list, peerLists, meshSettled, peersSettled], () => sessionIdFromHash(location.hash) && onHash(), { defer: true }));
  /** "?": the shortcut sheet, a separate file the browser fetches on its first opening. */
  const offShortcutsKey = bindKey("shortcuts.open", () => {
    if (paletteOpen()) return false;
    setShortcutsOpen(true);
    return true;
  });
  /** Ctrl/⌘+K: the command palette, anywhere, a text field included; pressed again, closed. */
  const offPaletteKey = bindKey("palette.open", () => {
    togglePalette();
    return true;
  });
  onCleanup(offPaletteKey);
  /** Alt+O: the Overseer, from anywhere (commands/keys). */
  const offOverseerKey = bindKey("overseer.open", () => {
    if (location.hash !== OVERSEER_HASH) location.hash = OVERSEER_HASH;
    return true;
  });
  window.addEventListener("focus", onFocus);
  window.addEventListener("hashchange", onHash);
  // Every way back to the page (focus, the tab shown, Back's restore, the network back): one list read for them all.
  onCleanup(onPageBack(refreshOnReturn));
  // A view that changed a session's list fields (a baton strip's hand-off, take back, approve) asks
  // for the list and the Needs you digest now rather than at the next poll (lib/list-refresh.ts).
  const offListRefresh = onListRefresh(window, { list: refresh, attention: () => attention.refetch() });
  // A scratch session deleted (lib/session-actions): the open one is left for home, like an archived one, and the list
  // is read again. Delete All names its sessions by id, so the open one is matched by its id too.
  const onScratchDeleted = (e: Event) => {
    const gone = (e as CustomEvent<ScratchDeleted>).detail;
    const ids = new Set(gone.ids);
    const rows = sidebarSessions() ?? list() ?? [];
    const paths = new Set([...gone.paths, ...rows.filter((s) => ids.has(s.id)).map((s) => s.path)]);
    const open = route();
    if (open && !paths.has(open) && ids.has(rows.find((s) => s.path === open)?.id ?? sessionIdOfPath(open) ?? "")) paths.add(open);
    // Each one as an archived session leaves: off the open one first, out of this tab's created rows, the list read again.
    for (const path of paths) onArchived(path, true);
    if (paths.size === 0) refresh();
  };
  window.addEventListener(SCRATCH_DELETED_EVENT, onScratchDeleted);
  const tick = setInterval(() => setNow(Date.now()), 30_000);
  onCleanup(() => {
    window.removeEventListener("focus", onFocus);
    window.removeEventListener("hashchange", onHash);
    offOverseerKey();
    offShortcutsKey();
    offListRefresh();
    window.removeEventListener(SCRATCH_DELETED_EVENT, onScratchDeleted);
    clearInterval(tick);
  });

  // ---- The stale-tab check: this tab's Sova changed, or the front door moved it ---------------
  // Every tab, mesh on or off: it is how a tab learns Sova was updated (§app.updates/reload-note).
  // The tab remembers the hello of the host it was loaded from (once GET /api/mesh settled, so it
  // knows which host that was) and asks again whenever the server may have changed under it: a
  // socket reconnect, the tab coming back into view, and with the mesh on the mesh poll. Only with
  // the mesh on can a host change come of it (no front door exists without it; lib/mesh weighHello).
  const [helloBase, setHelloBase] = createSignal<HelloBaseline | null>(null);
  const [staleChange, setStaleChange] = createSignal<HelloChange | null>(null);
  let pendingHost: PendingHost | null = null;
  /** What the hello said when the banner last rose for a build or protocol (lib/mesh helloNews). */
  let raisedNews: string | null = null;
  let confirmTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(confirmTimer));
  const checkHello = async () => {
    if (!meshSettled()) return; // the effect below takes the baseline once it has
    let hello;
    try {
      hello = await fetchMeshHello();
    } catch {
      return; // no answer is the reconnect's business, not a verdict on the host
    }
    const now: HelloBaseline = { id: hello.id, label: hello.label, protocol: hello.protocol, build: hello.build };
    let base = helloBase();
    if (!base) {
      // The first hello may already come from another host (a failover right after load): the
      // host is the one that served the page; only protocol and build are learnt from the hello.
      base = firstBaseline(servedBy, now);
      setHelloBase(base);
    }
    const mesh = meshOn();
    const step = weighHello(mesh, base, now, pendingHost, Date.now());
    const firstSeen = step.pending && step.pending !== pendingHost;
    pendingHost = step.pending;
    // Another host answered once: ask again a little later, and only a second answer from it counts.
    if (firstSeen) {
      clearTimeout(confirmTimer);
      confirmTimer = setTimeout(() => void backgroundReads.run(async () => checkHello()), HOST_CONFIRM_MS + 100);
    }
    const change = step.change;
    if (!change) return;
    // The same build or protocol news as last time is not raised again: a dismissed banner stays
    // dismissed until Sova changes once more.
    const news = helloNews(now);
    if (!change.host && news === raisedNews) return;
    raisedNews = news;
    // The tab's own code hasn't changed: its protocol and build stay the baseline's. Only the host
    // it talks to moves (and without the mesh it never does).
    if (change.host) setHelloBase({ ...base, id: now.id, label: now.label });
    setStaleChange((prev) => ({
      protocol: change.protocol || !!prev?.protocol,
      build: change.build || !!prev?.build,
      host: change.host ?? prev?.host ?? null,
    }));
    if (change.host) onFailover(base.id);
  };
  /**
   * This tab now talks to another host. The open session, if it was the old host's own, keeps
   * pointing there (`?host=<old>`); everything else re-reads, and the old host's sessions come
   * back through its peer list (a session is still driven only by the host holding it).
   */
  /** The last confirmed host change: the old host's state is re-read quickly for a while (watchMove). */
  let moved: { from: string; at: number } | null = null;
  const onFailover = (oldId: string) => {
    // The list on screen is still the old host's own: it stands in as that peer's until it answers.
    const own = (list() ?? []).filter((s) => !hostOf(s.path));
    const r = sessionRouteFromHash(location.hash);
    if (r && !r.host) {
      noteHost(r.path, oldId);
      history.replaceState(history.state, "", sessionHrefOn(oldId, r.path));
    }
    notePeerSessions(oldId, own.map((s) => s.path));
    setPeerLists((m) => seedPeerList(m, oldId, own));
    moved = { from: oldId, at: Date.now() };
    void loadMesh().then(() => {
      refresh();
      void loadPeerSessions();
    });
  };
  createEffect(() => {
    if (meshSettled() && !helloBase()) void checkHello();
  });
  // A vanished host leaves the open socket silent: only asking notices the move. Mesh off: never.
  createEffect(() => {
    if (!meshOn()) return;
    // The hello check is a background refresh (one waiting at most); a reconnect read stays a click.
    const reads = pollReads();
    const t = setInterval(() => {
      if (document.hidden) return;
      void reads.run(async () => {
        await checkHello();
        if (watchMove(moved, Date.now(), meshPeers())) await loadMesh();
      });
    }, HELLO_POLL_MS);
    onCleanup(() => {
      reads.stop();
      clearInterval(t);
    });
  });
  setHostCheck(() => void checkHello());
  onCleanup(() => setHostCheck(null));
  createEffect(on(socketReconnects, () => void checkHello(), { defer: true }));
  // This machine's updates: the Settings dot and section (the stale-tab check above says it changed).
  watchUpdates();
  const onVisible = () => {
    if (!document.hidden) void checkHello();
  };
  document.addEventListener("visibilitychange", onVisible);
  onCleanup(() => document.removeEventListener("visibilitychange", onVisible));

  /** The session-list row for a path: the list's, else one this tab created, else the kept one. */
  const summaryOf = (p: string): SessionSummary | undefined => {
    const kept = openKept(); // only for the session on screen; see where it is set
    return allSessions()?.find((s) => s.path === p) ?? created.get(p) ?? (kept?.path === p ? kept : undefined) ?? linked()[p];
  };

  /** `path` is on a peer whose list hasn't arrived yet. */
  const peerListPending = (path: string): boolean => {
    const h = hostOf(path);
    return !!h && !peerLists().has(h);
  };
  /** Why the peer holding `path` can't be reached, or null: here, or up. */
  const peerDown = (path: string): string | null => {
    const h = hostOf(path);
    if (!h) return null;
    const p = peerInfo(h);
    if (p) return peerCantOpen(p);
    if (meshError()) return `This host couldn't read its peers: ${meshError()}`;
    return meshState() ? `${h} isn't one of this host's peers.` : null;
  };

  /** The session everything session-shaped is about: the open one, or a workspace's focused pane. */
  // In a workspace the focused pane is the workspace's own state, not the route's: moving between
  // panes replaces the URL without a hashchange, so `groupRoute()` names the pane you left.
  const focusedPath = () => route() ?? workspaceFocus() ?? groupRoute()?.path ?? null;
  startTimeSpent({ focused: focusedPath, elsewhere: () => !!settingsOpenAt() });
  const summary = createMemo(() => {
    const p = focusedPath();
    return (p ? summaryOf(p) : undefined) ?? null;
  });
  /** The group the route names, once its name is known; the workspace needs the group itself. */
  const openGroup = createMemo(() => {
    const id = groupRoute()?.id;
    return id ? (sessionGroups().find((g) => g.id === id) ?? null) : null;
  });
  // The rows the first read left out (lib/archived-rows) are read while a page that shows or counts them is on
  // screen, never before the first list lands: a page listing sessions, or a chat route to one of those rows. A route
  // the whole list doesn't carry either is gone, and says so (below) without asking again.
  const goneAfterWhole = new Set<string>();
  createEffect(() => {
    const held = listHeld();
    const path = route();
    const row = path && !hostOf(path) ? summaryOf(path) : undefined;
    const whole = archivedLeftOut() === null;
    if (path && held && whole && !row) goneAfterWhole.add(path);
    const view: MainView = {
      listsSessions:
        !!groupRoute() || !!projectsRoute() || !!orgsRoute() || !!overseerRoute() || insightsRoute()?.page === "agents" || insightsRoute()?.page === "explanations" || monitorOpen(),
      missingSession: !!path && !hostOf(path) && (row ? !inOpenScope(row) : !goneAfterWhole.has(path)),
    };
    needArchivedRows("main", held !== undefined && mainViewNeedsArchived(view));
  });
  /** The group's sessions, in the list's order (newest first): exactly the sidebar group's members (regions' `groupMembersOf`). */
  const groupMembers = createMemo(() => {
    const id = groupRoute()?.id;
    return id ? groupMembersOf(list() ?? [], id) : [];
  });
  /** Every session mounted right now: the open one, or every pane of the workspace. */
  const openPaths = createMemo<string[]>(() => {
    const p = route();
    if (p) return [p];
    // The Overseer's own chat is a session on screen too: its Timeline and Session detail pane work.
    const o = overseerRoute();
    if (o) return !o.historyId && overseer.data() ? [overseer.data()!.path] : [];
    return groupRoute() ? groupMembers().map((s) => s.path) : [];
  });
  /** The id of the transcript the skip link jumps to: a pane's in a workspace, else the bare one. */
  const transcriptIdOf = (path: string | null) => {
    const pane = path && groupRoute() ? paneIdFor(path) : null;
    return pane ? `transcript-${pane}` : "transcript";
  };
  /**
   * A workspace route for a group that isn't there never renders an empty frame: it says so and
   * goes back to the list. But "this tab hasn't heard of it" is not "it doesn't exist" — a group
   * made in another tab, or on another server, is unknown here until the list is re-read. So an
   * unknown id buys one reload first, and only a second miss is a verdict. Without that, pasting
   * a workspace link from another tab bounces with a sentence that is false.
   *
   * The sidebar guards the same case the same way for a row whose `groupId` it doesn't know.
   */
  const rechecked = new Set<string>();
  createEffect(() => {
    const id = groupRoute()?.id;
    // Read the LIST, not the memo over it: `openGroup()` is null both before and after a reload
    // that doesn't find the group, and a memo whose value doesn't change notifies nobody — so
    // depending on it here meant the verdict never ran and the route sat on an empty frame,
    // which is the one thing the workspace spec says routing must never do.
    const known = sessionGroups().some((g) => g.id === id);
    if (!id || !sessionGroupsLoaded() || known) return;
    if (!rechecked.has(id)) {
      rechecked.add(id);
      void loadSessionGroups();
      return;
    }
    toast("That group is gone.");
    location.hash = "#/";
  });

  /** A session this tab just created opens for chat with its composer focused. */
  const [autofocusPath, setAutofocusPath] = createSignal<string | null>(null);
  /**
   * The skip link's target and name move together: a workspace in Send to All has one action —
   * the group composer — so the link says "Skip to Group Composer" and lands on its input; while
   * the group composer is not on screen (Send to All off, or a workspace with no members) it is
   * the focused pane's transcript and says so, because a link that says "Group Composer" and
   * lands on a transcript, or on a hidden box, is worse than either.
   */
  const hasGroupComposer = () => !!groupRoute() && !!openGroup() && groupMembers().length > 0 && groupSendAll();
  const skipHref = () => (hasGroupComposer() ? "#group-composer" : `#${transcriptIdOf(focusedPath())}`);
  const skipLabel = () => (hasGroupComposer() ? "Skip to Group Composer" : "Skip to Transcript");

  /**
   * A character typed outside a text field starts the message in the box on screen
   * (lib/type-anywhere): the group composer while Send to All is on, else the focused pane's, the
   * open chat's or the Overseer's own (an earlier conversation is read-only). A box that takes no
   * typing takes nothing: the key never goes to another pane.
   */
  const typingBox = () => {
    if (hasGroupComposer()) {
      const el = document.getElementById("group-composer-input") as HTMLTextAreaElement | null;
      // Never read-only, and Focus never hides it (Focus is the single view's).
      return el && { take: () => (el.focus(), document.activeElement === el) };
    }
    const o = overseerRoute();
    if (o) return o.historyId ? null : composerOf(overseer.data()?.path ?? null);
    return composerOf(focusedPath());
  };
  // False always: the browser's default then types the key in the box focus moved to.
  const offTypeKey = bindKey("compose.type", (e) => {
    startTyping(e, { overlays: () => document.querySelectorAll(OVERLAY_CANDIDATES), covered: () => !!subagentsPath() && !detailsBeside(), box: typingBox });
    return false;
  });
  onCleanup(offTypeKey);

  // The screens themselves move focus to their own heading when they land (lib/screen-focus): a
  // lazily loaded screen mounts after the route moved, so this shell has no heading to focus for it.
  let orgsTitleEl: HTMLHeadingElement | undefined;
  let projectsTitleEl: HTMLHeadingElement | undefined;
  // A team deep link focuses its card instead (AgentsView), at every width. A memo, so a change
  // within a page (a team link, the Explanations session filter) doesn't take focus back.
  const insightsPage = createMemo(() => insightsRoute()?.page ?? null);
  /** The foot's two rows mark Usage and Agents; the Explanations page has no row there. */
  const footPage = () => {
    const page = insightsPage();
    return page === "explanations" ? null : page;
  };

  /** Opens a session we just created: chat right away, composer focused. */
  const adoptCreated = (s: SessionSummary) => {
    created.set(s.path, s);
    setCreatedVersion((v) => v + 1);
    setCreating(false);
    refresh();
    // Route and decision move together: "hashchange" fires later, and until then the decide
    // effect would pair this decision with the old route and replace it, autofocus and all.
    // Route and autofocus move together: "hashchange" fires later, and the view mounts from the
    // route — it must already know this session is one to open for chat, composer focused.
    location.hash = sessionHref(s.path);
    batch(() => {
      setAutofocusPath(s.path);
      onHash();
    });
  };
  setProfileStartAdopt(adoptCreated);

  setAdopter(adoptCreated);
  onCleanup(() => setAdopter(null));

  /**
   * An Archive/Unarchive landed (the chat's own gesture, the pane's). An archived
   * session leaves the server's list — a message-less one is deleted outright — so the row this tab
   * froze at creation has to go with it, or the sidebar keeps a row for a session that is gone.
   * Off the dead session first: the route change unmounts its view before the refetched list can
   * pull the summary out from under it.
   */
  const onArchived = (path: string, archived: boolean) => {
    if (archived && route() === path) {
      location.hash = "#/";
      batch(onHash);
    }
    if (dropArchived(created, path, archived)) setCreatedVersion((v) => v + 1);
    refresh();
  };
  /**
   * A drop on the sidebar's Archive (or its Undo): the row moves now, before the server answers
   * (lib/optimistic-archive). Settling follows `onArchived`'s order — off the dead session first,
   * then the row's local changes in one batch, so no reader sees the row gone while its view is up.
   */
  const onArchiveStart = (path: string, archived: boolean): ArchiveMutation => {
    const row = sidebarSessions()?.find((s) => s.path === path);
    if (!row) return { commit: () => onArchived(path, archived), rollback: () => refresh() };
    const mutation = archiveChanges.begin(row, archived);
    const reread = () => {
      refresh();
      if (hostOf(path)) void loadPeerSessions();
    };
    return {
      commit: (deleted) => {
        if ((archived || deleted) && route() === path) {
          location.hash = "#/";
          batch(onHash);
        }
        batch(() => {
          mutation.commit(deleted);
          if (dropArchived(created, path, archived)) setCreatedVersion((v) => v + 1);
        });
        reread();
      },
      rollback: () => {
        mutation.rollback();
        reread();
      },
    };
  };

  /**
   * A bare "/new" typed in `source`: a new session in the same folder, then `source` goes to
   * the Archive. Resolves to the folder label once the new session exists, null if none was made.
   * Only web-spawned sessions can be archived; one with subagents working stays open, since
   * archiving closes its runtime and they'd die with it.
   */
  const startNewFrom = async (source: string): Promise<string | null> => {
    const s = summary();
    // "/new" in a scratch session: another scratch session; the source stays as it is (lib/new-session).
    const scratch = await newFromScratch(s, { create: () => lockedStart(createScratchSession) }, { adopt: adoptCreated, toast });
    if (scratch !== undefined) return scratch;
    const cwd = newSessionCwd(s, list() ?? []);
    if (!cwd) {
      toast("No folder to start in. Pick one.");
      setCreating(true);
      return null;
    }
    const workersBusy = (s ? sessionWorking(s) > 0 : false) || !!chatWorkers[source]?.list.some((w) => w.working);
    const archivable = s?.origin === "web" && !workersBusy;
    const out = await createThenArchive(cwd, archivable ? source : null, {
      // One session start at a time in the page (lib/start-session-sova).
      create: (where) => lockedStart(() => createSession(where)),
      archive: (path) => setSessionArchived(path, true),
    });
    if (!out.ok) {
      toast(`Couldn't start a new session. ${out.error}`);
      return null;
    }
    // The source was archived: drop its frozen row too, else the husk lingers beside the new one.
    if (archivable && !out.archiveError) dropArchived(created, source, true);
    if (out.archiveError) toast(`New session started, but the previous one couldn't be archived. ${out.archiveError}`);
    else if (s?.origin === "web" && workersBusy) toast("New session started. The previous one stays open while its subagents work.");
    adoptCreated(out.session);
    return cwdLabel(out.session, home());
  };

  /** Any row claiming a run in flight (the sidebar's Busy chip's fallback source). */
  const anyBusy = createMemo(() => (list() ?? []).some((s) => s.busy));
  // Only while the session feed is down: open, its `list_changed` says when a run settles.
  createEffect(() => {
    if (!anyBusy() || sessionFeedOpen()) return;
    const t = setInterval(refresh, BUSY_POLL_MS);
    onCleanup(() => clearInterval(t));
  });

  /** The overview's Sessions card opens the list: back to it on a phone (lib/overview-route),
      the pane (expanded from the spine) on a wide window, with the search focused. */
  const openSessionList = () => {
    if (!unfolded()) {
      leaveOverview();
      return;
    }
    if (spine()) setSpine(false);
    queueMicrotask(() => document.getElementById("session-search")?.focus());
  };

  /** The sova brand over a phone's Home: back to the list beneath it, like the Sessions card (never a new entry). */
  const leaveHomeToList = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    leaveOverview();
  };

  // ---- Subagents pane: open for one session path, closed whenever the route changes ----------
  /** `page`: opened in place from a page listing sessions (`detailsPage`), for a session with no view on screen. */
  const [subagents, setSubagents] = createSignal<{ path: string; selected: string | null; page?: string } | null>(null);
  /** Each open chat's live workers (WS "workers"), reconciled by id so pane rows keep identity.
      By path: a workspace runs several. */
  const [chatWorkers, setChatWorkers] = createStore<Record<string, { list: WorkerInfo[] } | undefined>>({});
  const noteWorkers = (path: string, workers: WorkerInfo[] | null) =>
    batch(() => {
      if (!workers) return setChatWorkers(path, undefined);
      if (!chatWorkers[path]) setChatWorkers(path, { list: [] });
      setChatWorkers(path, "list", reconcile(workers, { key: "id" }));
    });
  /** Each open chat's RECORDED Claude login id, by path; an unrecorded one is left out, so the
      usage readouts fall back to the login in use for new chats (§app.insights/sidebar-foot). */
  const [chatLogins, setChatLogins] = createStore<Record<string, string | undefined>>({});
  const noteClaudeLogin = (path: string, login: ChatClaudeLogin | null) => setChatLogins(path, login?.recorded ? login.id : undefined);
  /** The Claude login the usage readouts follow: the focused chat's, when it recorded one. */
  const usageLogin = () => {
    const p = focusedPath();
    return p ? (chatLogins[p] ?? null) : null;
  };
  createEffect(on(() => location.hash.replace(/\/[^/]*$/, ""), () => setSubagents(null), { defer: true }));
  /** Each mounted session view's insight store, published for the pane (a sibling of <main>). */
  const [paneInsights, setPaneInsights] = createSignal<Record<string, PaneInsight>>({});
  const noteInsight = (path: string, insight: PaneInsight | null) =>
    setPaneInsights((m) => {
      if (insight) return { ...m, [path]: insight };
      if (!(path in m)) return m;
      const next = { ...m };
      delete next[path];
      return next;
    });
  /** The page on screen that can hold Session details in place of a chat, by a key of its own: the Agents board
      (any team link on it), or one project's Sessions tab (on its host). Null on any other page or tab. */
  const detailsPage = createMemo((): string | null => {
    if (insightsPage() === "agents") return "agents";
    const r = projectsRoute();
    return r?.kind === "project" && !r.tab ? `project:${r.host ?? ""}:${r.projectId}` : null;
  });
  /** The pane's session: open, and one of the sessions on screen — or, opened in place from a page listing
      sessions, a session of the list while that page is showing. */
  const subagentsPath = () => {
    const s = subagents();
    if (!s) return null;
    if (s.page) return detailsPage() === s.page && ((s.page === "agents" ? boardSessions() : list()) ?? []).some((x) => x.path === s.path) ? s.path : null;
    return openPaths().includes(s.path) ? s.path : null;
  };
  /** The pane a page opened: a team link (`#/agents/<team>`) keeps it, leaving the page or the project's Sessions
      tab closes it (coming back finds it closed). */
  createEffect(on(detailsPage, (page) => subagents()?.page && subagents()!.page !== page && setSubagents(null), { defer: true }));
  /** A pane opened in place has no session view to load its insight: this loads and polls it instead. */
  const boardPanePath = createMemo(() => (subagents()?.page ? subagentsPath() : null));
  createEffect(
    on(boardPanePath, (path) => {
      if (!path) return;
      const { insight, reload } = createPaneInsight(path, () => true);
      noteInsight(path, insight);
      // No file watch here: a newer last-active time in the list is the file having moved.
      const last = createMemo(() => summaryOf(path)?.lastActiveAt);
      createEffect(on(last, reload, { defer: true }));
      // Only its own entry: a session view mounting for the same path publishes one of its own.
      onCleanup(() => paneInsights()[path] === insight && noteInsight(path, null));
    }),
  );
  let subagentsTrigger: HTMLElement | null = null;
  const closeSubagents = () => {
    const was = subagentsPath();
    setSubagents(null);
    const trigger = subagentsTrigger?.isConnected ? subagentsTrigger : document.querySelector<HTMLElement>(".run-status-link");
    subagentsTrigger = null;
    queueMicrotask(() => (trigger ?? transcriptRoot(was))?.focus());
  };
  /** Whether the pane is open for `path` on `tab`: what each opener's aria-expanded reports. */
  const paneOn = (path: string, tab: TabId) => subagentsPath() === path && activeTab(path) === tab;
  /**
   * Each opener toggles its own tab: open on that tab closes the pane; closed, or open on the
   * other tab, opens it there. Escape and the pane's close button close it whatever the tab.
   */
  const openPane = (path: string, tab: TabId) => {
    if (paneOn(path, tab)) return closeSubagents();
    const open = subagentsPath() === path;
    if (!open) subagentsTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setActiveTab(path, tab);
    if (!open) setSubagents({ path, selected: null });
  };
  /** A line in the thread that names one helper opens it: never closes the pane. */
  createEffect(
    on(helperAsked, (h) => {
      if (!h) return;
      if (subagentsPath() !== h.path) subagentsTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setActiveTab(h.path, "agents");
      setSubagents((s) => (s?.path === h.path ? { ...s, selected: h.worker } : { path: h.path, selected: h.worker }));
    }, { defer: true }),
  );
  /** The composer's subagents row and /subagents promise the workers: Agents. */
  const toggleSubagents = (path: string) => openPane(path, "agents");
  /** A session row's Session details button (the Agents board, a project's Sessions tab): the pane in place,
      on its Session tab, for that row. Its own row's button closes it; another row's switches it to that session. */
  const openDetailsFor = (path: string) => {
    if (subagentsPath() === path) return closeSubagents();
    const page = detailsPage();
    if (!page) return;
    subagentsTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setActiveTab(path, "session");
    setSubagents({ path, selected: null, page });
  };
  /** A session row's team chips and the board's team links: that pane in place, on its Agents tab. Never
      closes it: on that session already, it only switches the tab. */
  const openAgentsFor = (path: string) => {
    setActiveTab(path, "agents");
    if (subagentsPath() === path) return;
    const page = detailsPage();
    if (!page) return;
    subagentsTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSubagents({ path, selected: null, page });
  };
  /** The Agents board's Open Subagents: open the session, then its pane on the Agents tab.
      Route first: the pane only opens beside a session that is on screen. */
  const openSubagentsFor = (path: string) => {
    location.hash = sessionHref(path);
    batch(onHash);
    if (!paneOn(path, "agents")) openPane(path, "agents");
  };
  /** What a page listing sessions in place of a chat gives its rows (a project's Sessions tab). */
  const rowActions: SessionRowActions = {
    get detailsPath() {
      return boardPanePath();
    },
    onOpenDetails: openDetailsFor,
    onOpenAgents: openAgentsFor,
    onOpenSubagents: openSubagentsFor,
    onRefresh: refresh,
    onArchiveChanged: onArchived,
  };
  /**
   * The Timeline's "Inputs Only" filter: the path whose pane has it on, else null. In memory, and
   * only while the pane is open — it goes off whenever the pane closes, however it closes — so the
   * one thing that outlives a press is the door that asked for it.
   */
  const [inputsOnly, setInputsOnly] = createSignal<string | null>(null);
  createEffect(on(subagentsPath, (p) => p || setInputsOnly(null)));
  /**
   * The Timeline tab, opened (never toggled shut). /timeline and the outline strip's button open it
   * unfiltered; /tree and the composer's inputs row open it on your own messages, where each row
   * can rewind. Either way the door sets the filter, even on a pane already showing the tab.
   */
  const showTimeline = (path: string, only = false) => {
    setInputsOnly(only ? path : null);
    if (!paneOn(path, "timeline")) openPane(path, "timeline");
  };
  /** Session details open or closed on a chat on screen: closed when open on it, else open on the tab it last showed. */
  const toggleDetails = (path: string) => {
    if (subagentsPath() === path) return closeSubagents();
    if (openPaths().includes(path)) openPane(path, keptTab(activeTab(path)) ?? "session");
  };
  /** Session details on `path` at `tab`, never closing it; a chat not on screen opens first. */
  const detailsAt = (path: string, tab: TabId) => {
    if (!openPaths().includes(path)) {
      location.hash = sessionHref(path);
      batch(onHash);
    }
    if (!paneOn(path, tab)) openPane(path, tab);
  };
  /** An extension's own tab, opened from beside a chat (lib/open-extension-tab). */
  onCleanup(setExtensionTabHost({ current: focusedPath, detailsAt }));
  /** What the command palette and the app keys both ask of the shell (commands/palette-open's ShellHost). */
  const shell: ShellHost = {
    unfolded,
    toggleDetails,
    detailsAt,
    startNewSession: (opts) =>
      batch(() => {
        setNewSessionPrefill(opts?.cwd ?? null);
        setNewSessionText(opts?.text ?? null);
        setCreating(true);
      }),
    archiveStart: onArchiveStart,
  };
  /** What the command palette reads and asks of the shell (commands/palette-open's PaletteHost). */
  const paletteHost: PaletteHost = {
    ...shell,
    sessions: sidebarSessions,
    current: focusedPath,
    extensions: () => (extensions.data() ?? []).map((x) => ({ id: x.id, title: x.title })),
    refresh,
    showShortcuts: () => setShortcutsOpen(true),
  };
  /** The keyboard-driven keys App owns (commands/app-keys): Settings and its tabs, the pages, back and forward, Alt+N,
      Session details, and this chat's acts (Changes, archive, rename, the message box, copy the last reply…). */
  onCleanup(
    bindAppKeys({
      ...shell,
      chatPath: focusedPath,
      cwdOf: (path) => summaryOf(path)?.cwd,
      session: (path) => sidebarSessions()?.find((s) => s.path === path),
    }),
  );
  /** The active keyboard set's keys in force (lib/keyboard-sets), read again when the window comes back. */
  startKeyboardSets();

  /**
   * Everything a session view needs from the app shell, in one object so the single view and a
   * workspace's panes are wired identically. The two live values are getters, so reading them
   * inside a view tracks them.
   */
  const wiring: PaneWiring = {
    get listVersion() {
      return listVersion();
    },
    get now() {
      return now();
    },
    onRefresh: refresh,
    onArchiveChanged: onArchived,
    onInsight: noteInsight,
    onWorkers: noteWorkers,
    onClaudeLogin: noteClaudeLogin,
    onRewindControl: setRewindControl,
    onRewound: noteRewound,
    paneOn,
    openPane,
    toggleSubagents,
    showTimeline,
    inputsOnly,
    subagentsPath,
    onNewSession: startNewFrom,
  };

  return (
    // The extension list this page polls anyway, for every place on Sova's screens extensions add to
    // (lib/reply-place): no place makes a request of its own to learn which do.
    <ExtensionsContext.Provider value={extensions.data}>
    <ListPlaceContext.Provider value={listPlace}>
    <ListTopContext.Provider value={listTop}>
    <LabelShowContext.Provider value={labelShow}>
      {/*
        In a workspace the transcripts are the panes': the link points at the focused one, and its
        name and target move together.

        The press is handled rather than followed, because in this app the hash IS the route: letting
        the browser navigate to "#transcript" would replace `#/s/<path>` and drop the reader onto the
        session list — out of the very transcript they asked to skip into. Focusing the region is what
        the link means anyway; the `href` stays so it is still a link, and still announced as one.
      */}
      <a
        class="button skip-link"
        href={skipHref()}
        onClick={(e) => {
          // The composer's INPUT is what takes focus (a footer with an id is not focusable);
          // a workspace whose composer is somehow missing falls back to the pane transcript.
          const el =
            (hasGroupComposer() ? document.getElementById("group-composer-input") : null) ??
            document.getElementById(transcriptIdOf(focusedPath()));
          if (!el) return; // nothing rendered to skip to: leave the browser to it
          e.preventDefault();
          el.focus();
        }}
      >
        {skipLabel()}
      </a>
      <div
        class="app"
        data-spine={collapsed() ? "on" : undefined}
        data-view={groupRoute() ? "workspace" : route() || accessRoute() || insightsRoute() || overseerRoute() || extRoute() || meshRoute() || sharesRoute() || shareRoute() || orgsRoute() || projectsRoute() || overviewRoute() ? "session" : "list"}
        data-ext-maximized={extMaximized() ? "1" : undefined}
        /* Focus (§chat.transcript/focus-view): app.css hides the chat's chrome under it, on a
           single-chat screen only; data-focus-moving is the moment its collapse animates. */
        data-focus={focusView() ? "on" : undefined}
        data-focus-moving={focusMoving() ? "" : undefined}
      >
        <Sidebar
          unfolded={unfolded()}
          sessions={listTop.holding() ? undefined : sidebarSessions()}
          loading={listBusy() || listTop.holding()}
          slow={listSlow()}
          loadedBytes={listBytes()}
          archivedLeftOut={archivedLeftOut()}
          onReturnRefresh={refreshOnReturn}
          error={listError()}
          selected={route()}
          now={now()}
          usage={usage.data()}
          claudeLogin={usageLogin()}
          agents={agents.data()}
          peerWork={peerWork()}
          insightsPage={footPage()}
          onRefresh={refresh}
          onArchiveStart={onArchiveStart}
          onNew={() => setCreating(true)}
          onOpenSettings={() => openSettings()}
          overseer={overseer.data()}
          overseerOpen={!!overseerRoute()}
          attention={attention.data()}
        />

        {/* The workspace takes the whole second column, so it IS the main: no session head, and
            its own head instead. */}
        <main
          class={groupRoute() ? "workspace" : "app-main"}
          aria-label={openGroup() ? `Workspace: ${openGroup()!.name}` : undefined}
          /* Send to All: one rule in app.css hides every pane composer under it. */
          data-send-all={groupRoute() && groupSendAll() ? "true" : undefined}
        >
          <Show
            when={!accessRoute() && !insightsRoute() && !overseerRoute()}
            fallback={
              <Switch>
                <Match when={accessRoute()}><AccessPage /></Match>
                <Match when={overseerRoute()}>
                  {(r) => (
                    <OverseerView
                      info={overseer.data()}
                      error={overseer.error()}
                      onInfo={overseer.set}
                      refetch={overseer.refetch}
                      historyId={r().historyId}
                      sessions={list() ?? []}
                      wiring={wiring}
                    />
                  )}
                </Match>
                <Match when={insightsRoute()?.page === "usage"}>
                  <UsageView usage={usage} now={now()} claudeLogin={usageLogin()} />
                </Match>
                <Match when={insightsRoute()?.page === "agents"}>
                  <AgentsView
                    agents={agents}
                    sessions={boardSessions()}
                    hereSessions={list()}
                    now={now()}
                    focusTeam={focusTeam()}
                    onRefresh={refresh}
                    onReadPeers={() => void loadPeerSessions()}
                    onArchiveChanged={(path, archived) => {
                      onArchived(path, archived);
                      if (hostOf(path)) void loadPeerSessions();
                    }}
                    onOpenSubagents={openSubagentsFor}
                    detailsPath={boardPanePath()}
                    onOpenDetails={openDetailsFor}
                    onOpenAgents={openAgentsFor}
                    costs={(insightsRoute() as { costs?: CostsQuery } | null)?.costs ?? null}
                    performance={(insightsRoute() as { performance?: PerfQuery } | null)?.performance ?? null}
                    time={(insightsRoute() as { time?: TimeQuery } | null)?.time ?? null}
                  />
                </Match>
                {/* Every /explain page as a card (#/explanations[/<sessionId>]). */}
                <Match when={insightsRoute()?.page === "explanations" && insightsRoute()}>
                  {(r) => (
                    <ExplanationsView
                      explanations={explanations}
                      sessions={list()}
                      session={(r() as { session: string | null }).session}
                      now={now()}
                      onRefresh={refresh}
                    />
                  )}
                </Match>
              </Switch>
            }
          >
            <Switch>
              {/* A workspace: every session of one group on screen at once (#/g/<id>). */}
              <Match when={groupRoute() && openGroup()}>
                {(group) => (
                  <GroupView group={group()} members={groupMembers()} sessions={list() ?? []} focused={groupRoute()!.path} wiring={wiring} />
                )}
              </Match>
              {/* A peer's session whose host can't be reached: said plainly, never a chat that
                  spins on a socket nobody answers. It opens again once the host is back. */}
              <Match when={route() && peerDown(route()!)}>
                {(why) => (
                  <Show
                    when={!updateNeededFor(route()!)}
                    fallback={<HostUpdatePage host={hostOf(route()!)!} />}
                  >
                    <div class="center-fill">
                      <div class="empty">
                        <p class="empty-title">{hostLabel(hostOf(route()!)!)} can't be reached.</p>
                        <p class="empty-body">
                          {why()} This session lives there, so it opens once that host is back. Nothing here changed.
                        </p>
                        <a class="button empty-action" href="#/mesh">
                          See Hosts
                        </a>
                      </div>
                    </div>
                  </Show>
                )}
              </Match>
              {/* One session, the whole pane (#/s/<path>), exactly as before. Keyed on its host too: a
                  session a host change hands to a peer reconnects through that peer at once. */}
              <Match when={route() && summary() ? sessionViewKey(hostOf(route()!), route()!) : null} keyed>
                {(key) => {
                  const path = pathOfViewKey(key);
                  // The list can stop carrying this row for an instant; the view keeps the last
                  // summary it had rather than tearing itself down under the user.
                  let last = summaryOf(path)!;
                  const summaryNow = () => (last = summaryOf(path) ?? last);
                  return (
                    <SessionView
                      path={path}
                      summary={summaryNow}
                      autofocus={autofocusPath() === path}
                      focusTitleOnArrival
                      lead={
                        <a class="button button-icon button-ghost app-back" href="#/" title="Back to Sessions" aria-label="Back to Sessions">
                          <Icon name="chevron-left" />
                        </a>
                      }
                      listVersion={wiring.listVersion}
                      now={wiring.now}
                      onRefresh={wiring.onRefresh}
                      onArchiveChanged={wiring.onArchiveChanged}
                      onInsight={wiring.onInsight}
                      onWorkers={wiring.onWorkers}
                      onClaudeLogin={wiring.onClaudeLogin}
                      onRewindControl={wiring.onRewindControl}
                      onRewound={wiring.onRewound}
                      paneOn={wiring.paneOn}
                      openPane={wiring.openPane}
                      toggleSubagents={wiring.toggleSubagents}
                      showTimeline={wiring.showTimeline}
                      inputsOnly={wiring.inputsOnly}
                      subagentsPath={wiring.subagentsPath}
                      onNewSession={wiring.onNewSession}
                    />
                  );
                }}
              </Match>
              {/* This host's session the list held leaves out (archived, or a helper's): the whole list is on its way. */}
              <Match when={route() && list() && !summary() && !hostOf(route()!) && archivedLeftOut() !== null && !goneAfterWhole.has(route()!)}>
                <ScreenArriving />
              </Match>
              {/* A route naming a session the list doesn't have (deleted, or renamed on disk). */}
              {/* A peer's session waits for that peer's list before it is called missing. */}
              <Match when={route() && list() && !summary() && !peerListPending(route()!)}>
                <div class="center-fill">
                  <div class="empty">
                    <p class="empty-title">Couldn't find this session.</p>
                    <p class="empty-body">It isn't in the list of sessions on disk anymore.</p>
                    <a class="button empty-action" href="#/">
                      Back to Sessions
                    </a>
                  </div>
                </div>
              </Match>
              {/* Projects, placed or not (#/projects[/<project>[/<tab>|/overseer]]). Not keyed: ProjectsView keys each page. */}
              <Match when={projectsRoute()}>
                {(r) => <ProjectsView route={r()} titleRef={(el) => (projectsTitleEl = el)} sessions={list} attention={() => attention.data()} rowActions={rowActions} />}
              </Match>
              {/* Organizations, their rosters and hand-off sessions (#/orgs[/<id>[/<tab>|/people/<person>]]). */}
              {/* Not keyed: a tab change on an org's page (#/orgs/<id>/<tab>) is a new route object,
                  and OrgsView keys each page itself, so the page stays and only the tab moves. */}
              <Match when={orgsRoute()}>
                {(r) => <OrgsView route={r()} titleRef={(el) => (orgsTitleEl = el)} />}
              </Match>
              {/* The peer mesh (#/mesh): hosts, peers.json, sync, first-peer setup. */}
              <Match when={meshRoute()}>
                <MeshView now={now()} />
              </Match>
              {/* Every public link: session shares and org links, here and on up peers (#/shares). */}
              <Match when={sharesRoute()}>
                <SharesPage now={now()} />
              </Match>
              {/* One session's share page (#/share/<session>): a different session or share remounts it. */}
              <Match when={shareRoute() ? JSON.stringify([shareRoute()!.sessionId, shareRoute()!.host, shareRoute()!.share]) : null} keyed>
                {(_key) => <SharePage route={shareRoute()!} />}
              </Match>
              {/* An installed extension's own UI (#/ext/<id>). */}
              <Match when={extId()} keyed>
                {(id) => (
                  <ExtensionView
                    id={id}
                    sub={extRoute()?.sub ?? null}
                    info={extensions.data()?.find((e) => e.id === id)}
                    loaded={!extensions.pending()}
                    onOpenSession={adoptCreated}
                    onOpenNewSession={(tab) => {
                      setNewSessionExt(tab ? id : null);
                      setCreating(true);
                    }}
                    onStartSession={(req, settle) => sovaStart.run(req, null, settle)}
                    onRoute={(sub) => {
                      // The extension navigated inside itself: the page URL follows, so a reload or
                      // a copied link comes back to the same place. replaceState: no history entry,
                      // no hashchange, no reload.
                      history.replaceState(history.state, "", extHref(id, sub));
                      setExtRoute({ id, sub });
                    }}
                    onMaximized={setExtMaximized}
                  />
                )}
              </Match>
              <Match when={!route() && !groupRoute() && !meshRoute() && !sharesRoute() && !shareRoute() && !orgsRoute() && !projectsRoute()}>
                {/* A phone keeps the list's head over its overview (§app.shell/overview): the
                    brand back to the list, and New Session. */}
                <Show when={!unfolded()}>
                  <div class="sidebar-head overview-bar">
                    <BrandLink onClick={leaveHomeToList} />
                    <span class="sidebar-spacer" />
                    <button type="button" class="button" onClick={() => setCreating(true)}>
                      <Icon name="plus" />
                      New Session
                    </button>
                  </div>
                </Show>
                <div class="overview">
                  <div class="overview-head">
                    {/* A plain title at every width: the Sessions card below is where the count lives. */}
                    <h1 class="overview-title">Overview</h1>
                  </div>
                  {/* Before anything else while no account here can answer. */}
                  <Show when={noAccount()}>
                    <ConnectAccountCard id="overview-connect-account" />
                  </Show>
                  {/* Projects first (§app.projects/home-cards): this host's projects, needs you first. */}
                  <OverviewProjects
                    sessions={list()}
                    digest={attention.data()}
                    proactivity={overseer.data()?.proactivity}
                    now={now()}
                    onNewSessionIn={newSessionIn}
                  />
                  {/* Ways to start something. */}
                  <OverviewActions onNewSession={() => setCreating(true)} />
                  <HomeSessionsCard glance={sessionsGlance(list() ?? [], attention.data(), overseer.data()?.proactivity, glanceLeftOut())} now={now()} onOpenList={openSessionList} />
                  <MeshCard />
                  <Show when={installed()}>{(list) => <ExtensionCards extensions={list()} />}</Show>
                  <ExplanationsCard explanations={explanations.data()} now={now()} />
                  {/* Every public link at a glance, and the way into #/shares. */}
                  <Show when={!sharingOffHere()}>
                    <OverviewSharesCard />
                  </Show>
                  {/* Last: every organization at a glance, and the way into #/orgs. */}
                  <OverviewOrgsCard now={now()} />
                </div>
              </Match>
            </Switch>
          </Show>
        </main>

        <Show when={subagentsPath()} keyed>
          {(path) => (
            <Show when={paneInsights()[path]}>
              {(insight) => (
              <SessionPane
                path={path}
                insight={insight()}
                summary={summaryOf(path)}
                onArchiveChanged={onArchived}
                onGroupsChanged={refresh}
                chatWorkers={subagents()?.page ? null : (chatWorkers[path]?.list ?? null)}                // No chat on screen from a page listing sessions: the Timeline can't rewind, as when watching.
                rewind={subagents()?.page ? undefined : rewindControls()[path]}
                rewound={rewound()?.path === path ? rewound()! : null}
                inputsOnly={inputsOnly() === path}
                onInputsOnly={(on) => setInputsOnly(on ? path : null)}
                selected={subagents()?.selected ?? null}
                onSelect={(id) => setSubagents((s) => (s ? { ...s, selected: id } : s))}
                onClose={closeSubagents}
                now={now()}
              />
              )}
            </Show>
          )}
        </Show>

        {/* Nothing to drag while collapsed, and unmounting is what drops its resize listener. */}
        <Show when={!spine()}>
          <SidebarResizer />
        </Show>
      </div>

      <Show when={creating()}>
        <Portal>
          <NewSessionDialog
            prefill={newSessionPrefill() ?? newSessionCwdHere() ?? ""}
            knownCwds={[...new Set(thisHostSessions(null, list() ?? [], (p) => !!hostOf(p)).sessions.filter((s) => !s.overseer && !s.org).map((s) => s.cwd))]}
            onCancel={() => setCreating(false)}
            onCreated={(s) => {
              // The palette's Ctrl/⌘+Enter: what was typed there waits in the new chat's message box.
              const text = newSessionText();
              if (text) setDraftText(s.path, text);
              adoptCreated(s);
            }}
            extensions={extensions.data}
            initialExtension={newSessionExt()}
          />
        </Portal>
      </Show>
      <Show when={settingsOpenAt()}>
        <Portal>
          <SettingsDialog initialTab={settingsOpenAt() ?? undefined} cwd={summary()?.cwd ?? null} chatPath={summary() && !hostOf(summary()!.path) ? summary()!.path : null} onClose={closeSettings} />
        </Portal>
      </Show>
      {/* Opened from the sidebar's host menu or #/mesh; only while the mesh is on. */}
      <Show when={meshDetailsOpen() && meshOn()}>
        <MeshDetails onClose={closeMeshDetails} />
      </Show>
      {/* An extension's mesh proposal waiting for the person (§mesh.lan/proposals): nothing renders while none waits. */}
      <MeshProposalDialog />
      {/* Opened from the sidebar foot's monitor button or the spine; it polls only while open. */}
      <Show when={monitorOpen()}>
        <ResourceMonitor onClose={closeMonitor} titleOf={(path) => list()?.find((x) => x.path === path)?.title} />
      </Show>
      <Show when={staleChange()}>
        {(change) => <StaleTabBanner change={change()} onDismiss={() => setStaleChange(null)} />}
      </Show>
      <Show when={paletteRequest()}>
        {(req) => <CommandPalette request={req()} host={paletteHost} onClose={closePalette} />}
      </Show>
      <Show when={shortcutsOpen()}>
        <ShortcutSheet onClose={() => setShortcutsOpen(false)} />
      </Show>
      <Show when={changesAsk()} keyed>
        {(c) => <ChangesKeyDialog path={c.path} cwd={c.cwd} onClose={closeChatChanges} />}
      </Show>
      <GlobalRegions />
    </LabelShowContext.Provider>
    </ListTopContext.Provider>
    </ListPlaceContext.Provider>
    </ExtensionsContext.Provider>
  );
}
