import { AutomationsShelf } from "./AutomationsShelf";
import { ChatsFolderMissing } from "./ChatsFolderSetting";
import { chatsFolderInfo, folderMissing } from "../lib/chats-folder";
import type { ArchiveMutation } from "../lib/optimistic-archive";
import { builtOnceOpen } from "../lib/built-once";
import { projectSummaryKey, remember } from "../lib/page-cache";
import { createEffect, createMemo, createResource, createSignal, For, type JSX, lazy, Match, on, onCleanup, onMount, Show, Suspense, Switch, useContext } from "solid-js";
import { Portal } from "solid-js/web";
import type { AgentsInsight, AttentionDigest, AttentionItem, OverseerInfo, SessionGroup, SessionSummary, UsageInsight } from "../../shared/protocol";
import { OVERSEER_HASH, overseerButtonLabel } from "../lib/overseer";
import { openOverview } from "../lib/overview-route";
import { autoTitleSessions, dismissNeedsYou, fetchTargets, listProjects, sessionsDir as fetchSessionsDir, undoDismissNeedsYou } from "../lib/api";
import { requestListRefresh } from "../lib/list-refresh";
import { nameableRows, nameLabel, nameSessions, namingIn, setNaming } from "../lib/auto-title";
import { type ArchiveGroupId, foldersWord, groupByArchiveDate, sessionsWord, startOfDay } from "../lib/archive";
import { modelLabel, relativeTime, tildePath } from "../lib/format";
import { agentsHref, type GlancePart, glanceLabel, glanceTitle, usageGlance, usageHref } from "../lib/insights";
import { archiveDateOpen as archiveDateOpenRule, archiveOpen as archiveOpenRule, foldersEmptyNote, foldersOpen as foldersOpenRule, canJoinGroup, groupMembersOf, groupRefusal, inArchive, inFolders, inScratch, isMainThread, isOrdinarySession, isOrgSession, isTopSession, listedWithLocalProject, storedFoldersOpen, storedScratchOpen } from "../lib/regions";
import {
  eyeLabel,
  doneOpen as doneOpenRule,
  isClearedOverseer,
  listedOrgProjects,
  overseerEye,
  regionCount,
  rowLine,
  heldProjectId,
  orgCount,
  orgNeedsYouRows,
  orgProjectItems,
  orgRows,
  ORGS_KEY,
  orgSearchText,
  orgSectionOpen as orgSectionOpenRule,
  isOrgFolderSession,
  orgSections,
  orgsRegionOpen as orgsRegionOpenRule,
  orgTitle,
  type OrgProject,
  type OrgSection,
  projectCount,
  storedOrgsOpen,
} from "../lib/org-region";
import { groupRemotePlaceOf, remoteMarkOf, remoteMarkSuffix, remoteMarkTitle } from "../lib/remote-mark";
import { summaryLineOf, summaryTitleOf } from "../lib/summary-row";
import { archiveDragOf, archivedProjectOf, blockedDropSentence, unarchivedProjectOf } from "../lib/drag-archive";
import { archiveWithUndo, deleteScratch, undoArchive as undoArchiveWith } from "../lib/session-actions";
import { cwdLabel, remotePlaceOf, type TargetInfo } from "../lib/remote-session";
import { byRecentActivity, sidebarRecent } from "../lib/recent";
import { itemRow, rowLabels, sessionRow } from "../lib/needs-you-row";
import { NeedsYouRowView } from "./NeedsYouRow";
import { isReleaseItem, NEEDS_YOU_KEY, type NeedsYouRow, needsYouCut, needsYouItems, needsYouOpen as needsYouOpenRule, needsYouRows, needsYouShown, needsYouTitle, storedNeedsYouOpen, withPressedDismissals } from "../lib/needs-you";
import { byActivity, type CwdGroup, groupByActivity, groupByCreation } from "../lib/session-order";
import {
  createGroup,
  groupNameOf,
  groupSections,
  loadSessionGroups,
  quoted,
  removeGroup,
  renameGroup,
  sessionGroups,
  setSessionGroup,
} from "../lib/session-groups";
import { announce, hasLocalDraft, home, localRunning, localWorking, toast } from "../lib/ui-state";
import { rowContext } from "../lib/row-context";
import { showsDraftMark } from "../lib/draft-mark";
import { defaultListingOf, ensureDefaultProfile, rowProfileOf, rowProfileTitle } from "../lib/row-profile";
import { RowCardScope, useRowTip } from "../lib/row-card-scope";
import { rowHoverCard } from "../lib/row-hover-card";
import { registerRowCard, RowHoverCard, type RowCardRead } from "./RowHoverCard";
import { overlaid, rowActivity, rowLead, SIGNAL_CLASS, SIGNAL_ICON, signalTooltip, signalWords, stalledPaths, tagSearchText, turnErrorTitle } from "../lib/signals";
import { rowBranchMarks, type RowBranchMarks } from "../lib/branch-status";
import { ROW_BUILT_INS, RowPlaceContext, useRowAdditions } from "../lib/row-place";
import { RowPlaceView } from "./RowPlace";
import { OwnerMark, PersonMenu } from "./ListPlace";
import { RowLabels, rowLabelItems } from "./ShownLabels";
import { LabelShowContext } from "../lib/label-show-page";
import { ListPlaceContext, OwnerContext, ownerOf, parentLookup, passesPersonFilter, type OwnerOfRow } from "../lib/list-place";
import { ListTopContext } from "../lib/list-top-door";
import { ARCHIVE_FILTERED_NOTE, emptyWords, FILTER_ON, FOLDERS_FILTERED_NOTE, groupOutsideNote, hiddenLine, offersAll, outsideLine, spokenCount, type TopFacts } from "../lib/list-top-words";
import { orgHref } from "../lib/orgs-route";
import { inLocalProjectsRegion, projectBlocks, projectOpenCount, PROJECTS_KEY } from "../lib/project-region";
import { projectHref, projectSessionHref, PROJECTS_HREF } from "../lib/projects-route";
import { hasOverseerRows, overseerMenu, overseerMenuDot, overseerMenuLabel, rowEnd, rowLabel } from "../lib/overseer-menu";
import { llmInflight, marksOverlay, openSessionFeed } from "../lib/session-feed";
import { stillLoadingDetail, type ListError } from "../lib/list-reads";
import { needArchivedRows } from "../lib/archived-rows";
import { reuseUnchanged } from "../lib/summary-diff";
import { FOLDERS_KEY, readKey, removeKey, SCRATCH_KEY, writeKey } from "../lib/storage-keys";
import { monogram, setSpine, spine } from "../lib/spine";
import { ARCHIVE_TILE, createRowPress, DELETE_TILE, type DragInfo, dropAction, dropTiles, type TileId } from "../lib/drag-overlay";
import { bindKey, keyAria, withKey } from "../commands/keys";
import { stepSession } from "../lib/session-step";
import { folderActive, folderOpen, folderOpenKey, readFolderOpenRaw, storedFolderOpen, writeFolderOpenRaw } from "../lib/folder-open";
import { groupOpen as groupOpenRule, groupsRegionOpen as groupsRegionOpenRule } from "../lib/group-open";
import { createDismissals, createSectionReveal } from "../lib/section-reveal";
import { ForKey } from "../lib/for-key";
import { holdListScroll, rowOnScreen } from "../lib/list-scroll-hold";
import { sessionWorking } from "../lib/workers";
import { deleteFailedText, scratchDeleteBlock } from "../lib/scratch";
import {
  columnAtX,
  tokenVelocityView,
  type TokenVelocityView,
  VELOCITY_SLOTS,
  velocityChart,
  velocityColumnAt,
  type VelocityColumnReading,
  velocityPitch,
  velocityScrubCard,
} from "../lib/llm-inflight";
import { FLOAT_GAP_MOUSE, FLOAT_GAP_TOUCH, floatAbove } from "../lib/float-card";
import { createHoldGesture } from "../lib/hold-select";
import { sentences, workNow, workNowView, type WorkNowView, type WorkPeer } from "../lib/work-now";
import { providerWait, watchProviderWaits } from "../lib/provider-waiting";
import { waitingSentence } from "../../shared/provider-limits";
import { ActionMenu } from "./ActionMenu";
import { ArchiveCleanup } from "./ArchiveCleanup";
import { SessionSigil } from "./WaitingGlyph";
import { CancelHeldButton } from "./HeldAct";
import { NeedsYouChatRow } from "./PlaybookReview";
import { waitingWords } from "../lib/working-hours";
import { groupHref } from "../lib/group-route";
import { GroupNameField } from "./Groups";
import { draggingPath, dragSuppressesClick, DropOverlay, openNewGroupFor, startRowDrag } from "./DropOverlay";
import { holdOwns } from "../lib/context-menu";
import { ScratchDeleteAll } from "./ScratchDeleteAll";
import { SessionContextMenu, sessionMenu } from "./SessionContextMenu";
import { GroupPicker } from "./GroupPicker";
import { EMPTY_GROUP_REASON, NO_GROUPS_NOTE } from "../lib/group-picker";
import { RemoteGroupDot } from "./RemoteStatus";
import { Banner, Icon, trapFocus } from "./ui";
import { showSummaries } from "../lib/summary-line";
import {
  activeHostFilter,
  chooseHostFilter,
  hostFilterShown,
  hostLabel,
  hostOf,
  listedSessions,
  meshPeers,
  passesHostFilter,
  SELF_FILTER,
  sessionHrefOn,
  sessionsHiddenBy,
} from "../lib/mesh";
import { MeshHostMenu } from "./MeshHostMenu";
import { HostMark, hostClause, rowHostOf } from "./HostMark";
import { LandingBarRow, LandingSpineButton, LandingStrip } from "./LandingBar";
import { useLandingBar } from "../lib/landing-bar-store";
import { connectedCount, hostFilterAsk } from "../lib/mesh-details";
import { openMonitor } from "../lib/monitor-nav";
import { settingsLabel, settingsNeedsLook } from "../lib/updates";
import { GUIDE_LINE, collapseFromLine } from "../lib/guide-line";

const ARCHIVE_KEY = "sova:archive-open";
/** One key per Archive date section, same "1"/"0" values as ARCHIVE_KEY. */
const archiveDateKey = (id: ArchiveGroupId) => `sova:archive-date-open-${id}`;

/** Which group sections are open, and which of their inline controls is showing. Module state:
    a group's section is rebuilt whenever the session list refreshes
    (every few seconds), and an open group, or a rename in progress, must survive that. */
/** The sessions waiting on a team gone quiet (the digest's decide items): a quiet line-1 mark on
    every copy of the row, so module state like the drag, set by the Sidebar from its digest. */
const [stalled, setStalled] = createSignal<ReadonlySet<string>>(new Set());
const [openGroups, setOpenGroups] = createSignal<Record<string, boolean>>({});
/** Which folder sections are open, keyed by `folderOpenKey` (region + folder). Module state for
    the same reason: the folder rules mint fresh folder objects on every poll, so every folder section
    in the list is rebuilt a few seconds after the user collapses one. */
const [openFolders, setOpenFolders] = createSignal<Record<string, boolean>>({});
/** Which org sections (by org id) and Done tails (by org id + project id + group) the user opened or
    closed: memory only, module state for the same reason as the groups — rebuilt on every poll. */
const [openOrgs, setOpenOrgs] = createSignal<Record<string, boolean>>({});
const [openDone, setOpenDone] = createSignal<Record<string, boolean>>({});
/** Which standalone projects (by id) the user folded or unfolded in the Projects region: memory only, as above. */
const [openProjects, setOpenProjects] = createSignal<Record<string, boolean>>({});
/** The visit (lib/section-reveal) on which the user collapsed a section that held the open session, by section key:
    while it is the current visit that section stays shut over the open session. Memory only, module state as above. */
const dismissals = createDismissals();

/** Collapsed on every page load, and never persisted (`lib/group-open`): the module state above
    holds the user's choice for as long as the page lives, and a reload starts closed again. */
const groupOpen = (id: string) => groupOpenRule(openGroups()[id]);
const onGroupToggle = (id: string, e: Event & { currentTarget: HTMLDetailsElement }) => {
  const open = e.currentTarget.open;
  if (open === groupOpen(id)) return; // our own `open` update, not the user's
  setOpenGroups((m) => ({ ...m, [id]: open }));
};

/**
 * Files the dropped row into `groupId` (`null` takes it out of the group it is in). Says what
 * happened through the toast stack and the polite region, and returns whether the list should be
 * re-read. A drop back where the row already is does nothing at all. The overlay has already
 * refused what can't happen (lib/drag-overlay); the server refuses it again.
 */
async function applyDrop(from: DragInfo, groupId: string | null): Promise<boolean> {
  if (from.groupId === groupId) return false;
  const before = from.groupId ? groupNameOf(sessionGroups(), from.groupId) : null;
  const after = groupId ? groupNameOf(sessionGroups(), groupId) : null;
  if (!(await setSessionGroup(from.path, groupId))) return false;
  const done = groupId === null ? `Removed from ${before ? quoted(before) : "its group"}.` : `${before ? "Moved" : "Added"} to ${quoted(after ?? "the group")}.`;
  toast(done);
  announce(done);
  return true;
}

/** A session's link: `#/s/<path>`, or `#/p/<host>/s/<path>` for one that lives on a peer. */
export const sessionHref = (path: string) => sessionHrefOn(hostOf(path), path);

/** "3 subagents working now" / "1 subagent working now" — rail title, toast and hidden row text. */
const workingNow = (n: number) => `${n} ${n === 1 ? "subagent" : "subagents"} working now`;

/** The row's state clauses, appended to its link's name (and to a spine tile's), so both say the same. */
const TUI_CLAUSE = ", open in a TUI";
const BUSY_CLAUSE = ", pi is replying in this session";

/** Busy: this tab's own run wins over the last fetched list; Live wins over both. */
const sessionBusy = (s: SessionSummary) => !s.live && !!(localRunning()[s.path] ?? s.busy);

/**
 * A project's current overseer, on its heading (§app.session-list/organizations): an eye, not a row.
 * One mark at most, from the list alone: Busy's pulsing dot, else the turn-error mark, else the
 * unread dot. Tinted and `aria-current` while its conversation is open, like the global eye.
 */
function OverseerEye(props: { session: SessionSummary; project: string; selected: string | null }) {
  const eye = createMemo(() => overseerEye(props.session, { selected: props.selected, busy: sessionBusy(props.session) }));
  const label = () => eyeLabel(props.project, eye().mark);
  return (
    <a
      class="button button-icon button-ghost org-overseer"
      href={`#/s/${encodeURIComponent(props.session.path)}`}
      aria-current={eye().current ? "page" : undefined}
      aria-label={label()}
      title={label()}
    >
      <Icon name="eye" small />
      <Switch>
        <Match when={eye().mark === "working"}>
          <span class="org-overseer-mark session-rail-dot" aria-hidden="true" />
        </Match>
        <Match when={eye().mark === "error"}>
          <Icon name="alert-circle" small class="org-overseer-mark session-turn-error" />
        </Match>
        <Match when={eye().mark === "unread"}>
          <span class="org-overseer-mark session-unread" aria-hidden="true" />
        </Match>
      </Switch>
    </a>
  );
}

/** "3 open questions": the sigil's number, in the row's name. */
const questionsWords = (n: number) => `${n} open ${n === 1 ? "question" : "questions"}`;

/** "3 worktrees: 1 branch needs a fix, 1 branch queued. 8 branches landed. ", in the row's name: the open worktrees
    and their marks, then the landed ones as a sentence of their own (they aren't among the open count). */
const worktreeWords = (b: RowBranchMarks) => {
  const open = b.marks.filter((m) => m.kind !== "landed");
  const landed = b.marks.find((m) => m.kind === "landed");
  const head = b.open > 0 ? (open.length ? `${b.words}: ${open.map((m) => m.words).join(", ")}. ` : `${b.words}. `) : "";
  return `${head}${landed ? `${landed.words}. ` : ""}`;
};

/**
 * One session row (design G), one link and one keyboard stop: line 1 a lead mark and the title, line 2 the summary,
 * line 3 the facts, led by the time (with the summary off, the facts are line 2); on the right only the sigil.
 * Every mark is wordless and aria-hidden, so the link says each one in its accessible name.
 */
export function SessionRow(props: {
  session: SessionSummary;
  selected: string | null;
  now: number;
  targets: TargetInfo[];
  /** Needs you only: the digest's sentence, which takes line 2's place (`title`: every sentence). */
  detail?: { text: string; title: string } | null;
}) {
  const s = () => props.session;
  /** In the sidebar's list, with Session details on hover on, the details card says what the row's small tooltips
      would (components/RowHoverCard.tsx): they give way to it. */
  const tip = useRowTip();
  const inCardList = useContext(RowCardScope);
  /** Its owner mark (lib/list-place): the slot exists only under the pane's owner context, which is
      there only while an extension declares people. Without it nothing is made: no computation. */
  const owners = useContext(OwnerContext);
  const ownerSlot = owners ? <Show when={owners(s())}>{(o) => <OwnerMark person={o().person} self={o().self} />}</Show> : undefined;
  /** The labels its extensions ask Sova to show (lib/label-show): one line under the facts, any host's row. */
  const shownLabels = rowLabelItems(useContext(LabelShowContext), s);
  /** The row's own remote mark: one row answers for itself, never its
      group's first row. */
  const mark = () => remoteMarkOf(s());
  /** Line 2: the outline's gist (what the session is for), the now line only as a fallback. */
  const summaryText = () => summaryLineOf(s());
  const summaryTitle = () => summaryTitleOf(s());
  const markTitle = () => {
    const m = mark();
    return m ? remoteMarkTitle(m, props.targets.find((t) => t.name === m.place.target)?.host) : "";
  };
  const isBusy = () => sessionBusy(s());
  /** While its turn's model request waits on the provider's limit, the busy mark says so (§app.provider-limits/waiting-shown). */
  watchProviderWaits(isBusy);
  const busyWords = () => {
    const w = providerWait(s().id);
    return w ? waitingSentence(w) : "pi is replying in this session";
  };
  const tuiTitle = () => `Open in a TUI · pid ${s().live!.pid} · ${s().live!.status}`;
  const working = () => sessionWorking(s());
  /** Line 1's ONE lead mark (src/lib/signals.ts rowLead): failed, TUI, needs you, unread. */
  const lead = createMemo(() => rowLead(s(), { selected: props.selected, busy: isBusy(), stalled: stalled().has(s().path) }));
  /** The left column: the replying dot, the subagents' number, or the dot over the number (src/lib/signals.ts rowActivity). */
  const activity = createMemo(() => rowActivity(isBusy(), working()));
  const leadError = () => {
    const l = lead();
    return l?.kind === "error" ? l.error : undefined;
  };
  const leadNeeds = () => {
    const l = lead();
    return l?.kind === "needs" ? l.mark : undefined;
  };
  /** New activity since you last had it open: the title is bolder, whichever lead mark shows. */
  const unread = () => !!s().unread && s().path !== props.selected;
  /** The sigil's count (the composer's rule, the server's `alignOpen`): never hidden on the open row or while it replies. */
  const alignOpen = () => s().alignOpen;
  /** Line 3's worktrees: the count and a mark per branch state (src/lib/branch-status.ts). */
  const branches = createMemo(() => rowBranchMarks(s()));
  const jobRunning = () => !s().chat && (s().jobsRunning ?? 0) > 0;
  /** The profile the chat started on, named only when it isn't its host's default, and only once that default is
      known (lib/row-profile); a peer's row by its own host's default. */
  createEffect(() => {
    if (s().profile) ensureDefaultProfile(hostOf(s().path));
  });
  const profile = createMemo(() => rowProfileOf(s().profile, hostOf(s().path)));
  /** What line 2 holds: the reason, the draft, the summary, or line 3's facts moved up. */
  const line2 = (): "detail" | "draft" | "summary" | "meta" => {
    if (props.detail) return "detail";
    if (s().draftPreview) return "draft";
    if (showSummaries() && summaryText()) return "summary";
    return "meta";
  };
  /**
   * Press-and-hold — a mouse button held down, a thumb held on the row — lifts the row; letting go
   * in place does nothing for a mouse, and opens the row's menu for a finger or a pen. A lifted row that moves, or a mouse press that moves 6px, is a drag: it
   * opens the drop overlay (§app.session-list/drop-overlay), which owns the gesture from then on.
   * The press is off the moment it stops being a press in place: a scroll (the list moving under a
   * still finger is `pointercancel` on touch and a `scroll` event on a mouse wheel), or the row
   * going away. What a lift or a drag leaves behind — a `click`, and on touch a `contextmenu` — is
   * swallowed below, or the row would navigate on top of what the gesture just did.
   */
  let shell: HTMLLIElement | undefined;
  /** The row's link: where focus goes back when its menu closes. */
  let link: HTMLAnchorElement | undefined;
  let pointerId = 0;
  let pointerKind = "mouse";
  /** The row is held: it rises off the list, and the list stops scrolling under it. */
  const [lifted, setLifted] = createSignal(false);
  /** The row in flight, as the drop needs it, decided once when the drag starts. */
  const dragInfo = (): DragInfo => {
    const row = s();
    const host = hostOf(row.path);
    return {
      path: row.path,
      title: row.title,
      groupId: row.groupId ?? null,
      // Any main thread can be grouped, a project's own sessions included; an org's session can't.
      groupRefusal: groupRefusal(row),
      orgProject: unarchivedProjectOf(row, host === null),
      archivedProject: archivedProjectOf(row),
      peer: host ? hostLabel(host) : null,
      // Busy as the row shows it: this tab's own run is newer than the last fetched list.
      archive: archiveDragOf({ ...row, busy: localRunning()[row.path] ?? row.busy }),
      archived: !!row.archived,
      scratch: row.scratch === true,
      id: row.id,
      // A scratch row's Delete tile, refused while it works, in the Delete button's words.
      deleteBlocked: row.scratch ? scratchDeleteBlock({ ...row, busy: localRunning()[row.path] ?? row.busy }) : null,
    };
  };
  const press = createRowPress({
    onLift: () => {
      setLifted(true);
      // A short buzz where a phone has one: the row has come off the list.
      if (pointerKind !== "mouse") navigator.vibrate?.(10);
    },
    onDrag: (at) => {
      setLifted(false);
      watchPress(false);
      if (shell) startRowDrag(dragInfo(), at, pointerId, shell, pointerKind);
    },
  });
  /** The row's menu (§app.session-list/row-menu): a right-click, or the lift above let go in place.
      The long-press context menu belongs to the hold, not to the browser. */
  const menuDoor = sessionMenu.door({
    key: () => s().path,
    returnTo: () => link ?? null,
    hold: {
      owned: () => holdOwns({ suppressed: press.suppressed(), dragging: !!draggingPath(), phase: press.phase(), pointerKind }),
      lastPointer: () => pointerKind,
    },
  });
  const cancelPress = () => {
    press.cancel();
    setLifted(false);
    watchPress(false);
  };
  /** The press ended in place: a lifted row settles back. A finger's or pen's lifted row opens the
      row's menu where it was let go, on a later task (past the release's own events); a mouse's
      does nothing. The click the release leaves is the hold's echo, swallowed below. */
  const releasePress = (at?: { x: number; y: number }) => {
    const wasLifted = press.finish();
    setLifted(false);
    watchPress(false);
    if (wasLifted && at) menuDoor.held(at, pointerKind);
  };
  const movePress = (e: PointerEvent) => e.pointerId === pointerId && press.move({ x: e.clientX, y: e.clientY });
  const cancelOwn = (e: PointerEvent) => e.pointerId === pointerId && cancelPress();
  const releaseOwn = (e: PointerEvent) => e.pointerId === pointerId && releasePress({ x: e.clientX, y: e.clientY });
  /**
   * Only while a press is in flight: one set of listeners per PRESSED row, never one per row on
   * screen. The moves are watched on the window, so a mouse that leaves the row on its way to 6px
   * is still a drag. A scroll under the pointer moves the row out from under it; a window blur
   * (an alt-tab, an OS menu) means the pointerup may never arrive at all; and the pointerup itself
   * is watched on the window because a press that wandered off the row still has to END — a press
   * left "down" forever would suppress every later click on this row.
   */
  const watchPress = (on: boolean) => {
    const f = on ? addEventListener : removeEventListener;
    f("pointermove", movePress as EventListener, true);
    f("scroll", cancelPress, true);
    f("blur", cancelPress);
    f("pointerup", releaseOwn as EventListener, true);
    f("pointercancel", cancelOwn as EventListener, true);
  };
  onCleanup(cancelPress);
  /** A lifted row, or one in flight, must not scroll the list under the finger. Non-passive, and
      on the row from the start: a listener added once the touch has begun may not be asked. */
  const holdStill = (e: TouchEvent) => {
    if (e.cancelable && (press.phase() === "lifted" || draggingPath() === s().path)) e.preventDefault();
  };
  onMount(() => shell?.addEventListener("touchmove", holdStill, { passive: false }));
  onCleanup(() => shell?.removeEventListener("touchmove", holdStill));
  /** What the details card reads: the session, and this row's own readings of it. */
  const cardRead: RowCardRead = () => {
    const h = hostOf(s().path);
    const hs = h ? rowHostOf(h) : null;
    return {
      session: s(),
      now: props.now,
      selected: props.selected,
      busy: isBusy(),
      wait: isBusy() && providerWait(s().id) ? busyWords() : null,
      working: working(),
      stalled: stalled().has(s().path),
      draft: showsDraftMark(s(), hasLocalDraft(s().path)),
      context: rowContext(s()),
      defaultListing: defaultListingOf(h),
      host: h ? `${hostLabel(h)}${hs ? `, ${hs.word}` : ""}` : null,
      labels: shownLabels(),
    };
  };
  onMount(() => {
    if (inCardList && shell) registerRowCard(shell, cardRead);
  });
  /** The rail's own controls (the state pills) are pressed, not held. */
  const onOwnControl = (e: PointerEvent) => e.target instanceof Element && !!e.target.closest("button, input, label");

  return (
    <li
      ref={(el) => {
        shell = el;
        menuDoor.attach(el);
      }}
      class="session-row-shell"
      classList={{
        "session-row-shell-current": props.selected === s().path,
        "session-row-dragging": draggingPath() === s().path,
        "session-row-lifted": lifted(),
      }}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return; // right-click is not a hold
        if (onOwnControl(e) || draggingPath()) return;
        pointerId = e.pointerId;
        pointerKind = e.pointerType;
        press.start({ x: e.clientX, y: e.clientY }, e.pointerType);
        watchPress(true);
      }}
      onPointerCancel={cancelPress}
      // A pointer that leaves the row before the hold is not a press in place — except a mouse
      // that may still drag, whose moves the window keeps watching (6px is a drag, wherever it goes).
      onPointerLeave={(e) => {
        if (press.phase() !== "pressed") return;
        if (e.pointerType === "mouse") return;
        cancelPress();
      }}
      // Capture went to someone else (a scrollbar, another element grabbing it), so the pointerup
      // belonging to this press will never arrive. A drag that took the capture has already
      // ended the press, so this changes nothing for it.
      onLostPointerCapture={() => press.phase() !== "idle" && cancelPress()}
    >
      <a
        ref={link}
        class="list-row list-row-interactive session-row"
        classList={{ "session-row-unread": unread() }}
        href={sessionHref(s().path)}
        draggable={false}
        aria-current={props.selected === s().path ? "page" : undefined}
        onClick={(e) => {
          // A hold or a drag already acted on this row; its click is the gesture's echo, not a choice.
          if (press.suppressed() || dragSuppressesClick(s().path)) e.preventDefault();
        }}
      >
        {/* The left column, drawn only while the chat replies or its subagents work: the pulsing dot, the number of
            subagents working, or the dot over the number, centred in the row's height. aria-hidden: the row's name
            says both ("replying" before the time, the clauses below); each keeps its words on hover. */}
        <Show when={activity()}>
          {(a) => (
            <span class="session-activity" aria-hidden="true">
              <Show when={a().dot}>
                <span class="session-activity-dot" title={tip(busyWords())}>
                  <span class="session-rail-dot" />
                </span>
              </Show>
              <Show when={a().count}>
                {(c) => (
                  <span class="session-activity-count text-num" classList={{ "session-activity-pulse": a().pulse === "count", "session-activity-count-wide": c().length > 2 }} title={tip(workingNow(working()))}>
                    {c()}
                  </span>
                )}
              </Show>
            </span>
          )}
        </Show>
        <div class="list-main">
          <p class="list-title" classList={{ "list-title-muted": s().title === "Untitled" }} title={tip(s().title)}>
            {/* ONE lead mark before the title, the first that holds (lib/signals rowLead): the last turn failed, open in
                a TUI, what it needs from you, new activity. Each is a shape of its own, aria-hidden; its words ride the
                row's name (the hidden text, or the clauses below). */}
            <Switch>
              <Match when={leadError()}>
                {(e) => (
                  <>
                    <span class="session-lead" title={tip(turnErrorTitle(e()))}>
                      <Icon name="alert-circle" small class="session-turn-error" />
                    </span>
                    <span class="visually-hidden">Turn failed. </span>
                  </>
                )}
              </Match>
              <Match when={lead()?.kind === "tui"}>
                {/* The word is drawn by the stylesheet, so the title's own text stays the title. */}
                <span class="session-lead session-lead-tui" title={tip(tuiTitle())} aria-hidden="true" />
              </Match>
              <Match when={leadNeeds()}>
                {(m) => (
                  <>
                    <span class="session-lead session-signal-wrap" title={tip(signalTooltip(m()))}>
                      <Icon name={SIGNAL_ICON[m().kind]} small class={SIGNAL_CLASS[m().kind]} />
                    </span>
                    <span class="visually-hidden">{signalWords(m())}</span>
                  </>
                )}
              </Match>
              <Match when={lead()?.kind === "unread"}>
                <span class="session-lead session-unread" aria-hidden="true" />
                <span class="visually-hidden">New activity. </span>
              </Match>
            </Switch>
            {/* Unread under another lead mark: the bolder title says it, so the name says it too (a failed turn
                is new activity already). */}
            <Show when={unread() && lead()?.kind !== "unread" && lead()?.kind !== "error"}>
              <span class="visually-hidden">New activity. </span>
            </Show>
            {/* An unsent draft in any session that has been sent in: a pencil before the title, so it's found again
                without opening every row. The pencil is decorative; the hidden word puts "Draft" in the row's name. */}
            <Show when={showsDraftMark(s(), hasLocalDraft(s().path))}>
              <Icon name="pencil" small class="list-title-draft" />
              <span class="visually-hidden">Draft. </span>
            </Show>
            {s().title}
            {/* A baton session (§app/baton): who holds the baton now. */}
            <Show when={s().baton?.holder}>{(h) => <span class="session-baton-holder"> · {h()}</span>}</Show>
          </p>
          {/* Line 2, one of four: in Needs you and on a project's or org's row, why it is there; a never-sent
              session's draft; the summary (Settings → General can hide it); else line 3's facts move up. */}
          <Switch>
            <Match when={line2() === "detail" && props.detail}>
              {(d) => (
                <div class="list-line list-summary-row">
                  <p class="list-summary" title={d().title}>
                    {d().text}
                  </p>
                </div>
              )}
            </Match>
            <Match when={line2() === "draft" && s().draftPreview}>
              {(preview) => (
                <div class="list-line list-summary-row">
                  <Icon name="pencil" small />
                  <p class="list-summary" title={tip(`Draft: ${preview()}`)}>
                    <span class="visually-hidden">Draft: </span>
                    {preview()}
                  </p>
                </div>
              )}
            </Match>
            <Match when={line2() === "summary"}>
              {/* What the session is FOR (the outline's gist), the now line only as a fallback; the tooltip has both. */}
              <div class="list-line list-summary-row">
                <p class="list-summary" title={tip(summaryTitle())}>
                  {summaryText()}
                </p>
              </div>
            </Match>
          </Switch>
          {/* Line 3's facts, led by the time, so every row has them: on line 3 under a line 2, else on line 2
              themselves. */}
          <div class="list-line list-meta-row">
            {/* Its owner (the list place): any host's row, by the label key this computer's declaration names. */}
            {ownerSlot}
            <Show when={hostOf(s().path)}>{(h) => <HostMark host={h()} />}</Show>
            {/* A scratch session says so wherever its row is drawn (Scratch, Recent, Needs you, a search). */}
            <Show when={s().scratch}>
              <span class="chip session-scratch-chip" title={tip("A scratch session: delete it when you're done.")}>
                Scratch
              </span>
            </Show>
            <Show when={mark()}>
              {/* One dot: this runs on another host. Never a pulse. */}
              <span class="session-remote-dot" title={tip(markTitle())}>
                <span class="chip-dot" />
              </span>
            </Show>
            <p class="list-meta">
              {/* When it last moved, first. While it replies the time stays a time: the left column's dot is the
                  row's one replying sign, and the name says "replying" before the time. */}
              <span class="visually-hidden">{isBusy() ? ", replying, " : ", "}</span>
              <span class="session-time">{relativeTime(s().lastActiveAt, props.now)}</span>
              {/* The worktrees this session's chat tracks: the count of those that haven't landed (none when all
                  have), then a mark per branch state with how many are in it (a count only past one worktree), each
                  in its state's tone and told apart by shape, the landed double check last; each mark's words are
                  its title, and all of them ride the row's name. */}
              <Show when={branches()}>
                {(b) => (
                  <>
                    {" · "}
                    <span class="session-worktrees" title={tip(b().lines.join("\n"))}>
                      <Show when={b().open > 0}>
                        <span class="session-worktrees-count" aria-hidden="true">
                          <Icon name="branch" small />
                          <span class="text-num">{b().open}</span>
                        </span>
                      </Show>
                      <For each={b().marks}>
                        {(m) => (
                          <span class={`session-branch-mark session-branch-mark-${m.kind}`} title={tip(m.words)} aria-hidden="true">
                            <Icon name={m.icon} small />
                            <Show when={b().worktrees > 1}>
                              <span class="text-num">{m.n}</span>
                            </Show>
                          </span>
                        )}
                      </For>
                      <span class="visually-hidden">{worktreeWords(b())}</span>
                    </span>
                  </>
                )}
              </Show>
              {/* The profile the chat started on, only when it isn't the default: its name, muted, cut at about 16
                  characters; the whole name (and a project's project) on hover. */}
              <Show when={profile()}>
                {(p) => (
                  <>
                    {" · "}
                    <span class="session-profile" title={tip(rowProfileTitle(p()))}>
                      <span class="visually-hidden">Profile </span>
                      <span class="session-profile-name">{p().label}</span>
                    </span>
                  </>
                )}
              </Show>
              {/* §app.session-list/archive-compression: kept for the record, never opened. */}
              <Show when={s().compressed}>
                {" · "}
                Compressed
              </Show>
              {/* §app.transport/moved-row: it runs on the other device now. */}
              <Show when={s().moved}>
                {(m) => (
                  <>
                    {" · "}
                    Moved to {m().to}
                  </>
                )}
              </Show>
              {/* A shut-down chat whose background job still runs (§app.background-jobs/pane): its end will wake
                  the chat. The server sends the count only while the chat has no process. */}
              <Show when={jobRunning()}>
                {" · "}
                <span class="session-job-running">job running</span>
              </Show>
              {/* The row place (lib/row-place): its built-in, "restart pending", then the chips
                  extensions add. */}
              <RowPlaceView session={s()} builtIns={ROW_BUILT_INS} />
            </p>
          </div>
          {/* The labels extensions show on sessions: the values only, under the facts; none, no line. */}
          <RowLabels items={shownLabels()} tip={tip} />
        </div>
        {/* The right side: only the sigil, centred in the row's height (an empty box of its size when there is
            nothing to draw, so titles line up down the list). */}
        <SessionSigil context={rowContext(s())} questions={alignOpen()?.questions ?? 0} alignments={alignOpen()?.alignments ?? 0} />
        {/* What the row's marks say without words, in the link's name. */}
        <Show when={(alignOpen()?.questions ?? 0) > 0}>
          <span class="visually-hidden">, {questionsWords(alignOpen()!.questions)}</span>
        </Show>
        <Show when={s().live}>
          <span class="visually-hidden">{TUI_CLAUSE}</span>
        </Show>
        <Show when={isBusy() && providerWait(s().id)}>
          <span class="visually-hidden">, {busyWords()}</span>
        </Show>
        <Show when={working()}>{(n) => <span class="visually-hidden">, {workingNow(n())}</span>}</Show>
        {/* Remote-ness is a fact a row is picked by, so it rides the link's name, as the host does. */}
        <Show when={mark()}>{(m) => <span class="visually-hidden">{remoteMarkSuffix(m())}</span>}</Show>
        <Show when={hostOf(s().path)}>{(h) => <span class="visually-hidden">{hostClause(h())}</span>}</Show>
      </a>
    </li>
  );
}

/** Sessions grouped by folder: the markup of the session list "Anatomy". The ORDER is the
    caller's — `groupByCreation` for Folders, `groupByActivity` for the Archive
    (src/lib/session-order.ts) — so this component never decides what "newest" means. A user group draws no
    folders: its members are one flat list (GroupBlock). Every folder collapses (the session list "Folder
    open/closed state"), so `searching` — which forces every one of them open — comes in too. */
/**
 * A group's guide line (§app.session-list/guide-lines): a direct child of the group it draws beside, after its head.
 * Pressing it closes the group the way its head would (lib/guide-line). It runs down from the head's chevron: beside
 * the contents, or (a folder, a Projects-region project) down its rows' state rail, where app.css places the chevron.
 * Hidden from AT and never a Tab stop: the head is the control.
 */
function GuideLine(props: { name: string; fold?: () => void }) {
  return (
    <div
      class={GUIDE_LINE}
      aria-hidden="true"
      title={`Collapse ${props.name}`}
      onClick={(e) => collapseFromLine(e.currentTarget, props.fold)}
    />
  );
}

function GroupList(props: {
  groups: CwdGroup[];
  selected: string | null;
  now: number;
  idPrefix: string;
  targets: TargetInfo[];
  searching: boolean;
}) {
  return (
    <ForKey each={props.groups} by={(g) => g.cwd}>
      {(group, gi) => {
        // Keyed by cwd (ForKey): this section is built once per folder and `group()` follows each
        // poll's fresh object, so everything read from it below stays an accessor.
        const cwd = group().cwd;
        // The label's remote form is the group's only while every row runs at one target and folder:
        // a mixed group keeps the plain folder label and its rows' marks speak.
        const remote = createMemo(() => groupRemotePlaceOf(group().sessions, cwd));
        const host = () => {
          const r = remote();
          return r ? props.targets.find((t) => t.name === r.target)?.host : undefined;
        };
        const label = (name: string) => props.targets.find((t) => t.name === name)?.label || name;
        // Open/closed per region + folder, remembered for the browser session. The folder object
        // is rebuilt on every poll, so the choice lives in module state and sessionStorage, never
        // in this component.
        const key = folderOpenKey(props.idPrefix, cwd);
        const open = () =>
          folderOpen({
            stored: openFolders()[key] ?? storedFolderOpen(readFolderOpenRaw(props.idPrefix, cwd)),
            searching: props.searching,
          });
        // Rows are built the first time the folder is open and kept after it closes: a folder
        // never opened costs its head alone (§app.session-list/content-rules, open/closed state).
        let built = false;
        const rowsBuilt = createMemo(() => built || (built = open()));
        // Folders start collapsed, so one holding an agent at work says so on its own head.
        const active = () => folderActive(group().sessions, localRunning());
        const onFolderToggle = (e: Event & { currentTarget: HTMLDetailsElement }) => {
          const now = e.currentTarget.open;
          if (now === open()) return; // our own `open` update, not the user's
          setOpenFolders((m) => ({ ...m, [key]: now }));
          writeFolderOpenRaw(props.idPrefix, cwd, now);
        };
        return (
          <details class="session-group" aria-labelledby={`${props.idPrefix}-${gi()}`} open={open()} onToggle={onFolderToggle}>
            {/* The heading stays a heading, and keeps its level: the <summary> is what toggles, the
                heading inside it is what the outline and `aria-labelledby` read. */}
            <summary class="session-group-head">
              <h3
                class="list-group-label"
                id={`${props.idPrefix}-${gi()}`}
                title={(() => {
                  const r = remote();
                  return r ? `${r.target}${host() ? ` (${host()})` : ""}:${r.remoteCwd}` : cwd;
                })()}
              >
                <Icon name="chevron-right" small class="icon-twist" />
                <Icon name={remote() ? "terminal" : "folder"} small />
                {/* Remote: the target's label stays whole and the folder on it truncates from the left
                    like a local path, but never as "~": the target's $HOME isn't ours. */}
                <Show when={remote()}>
                  {(r) => (
                    <>
                      <span>{label(r().target)}</span>
                      {/* The connection as the open chat last reported it: after the label, never
                          on a row's rail, and it never pulses, so it can't read as the live dot. */}
                      <RemoteGroupDot target={r().target} />
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                </Show>
                <span class="session-group-path">
                  <bdi>{remote()?.remoteCwd ?? tildePath(cwd, home())}</bdi>
                </span>
                <Show when={active()}>
                  <span class="session-group-active" title="An agent is working in this folder">
                    <span class="session-rail-dot" />
                    <span class="visually-hidden">, an agent is working here</span>
                  </span>
                </Show>
                <span class="text-num">{group().sessions.length}</span>
              </h3>
            </summary>
            <ul class="list">
              <Show when={rowsBuilt()}>
                <ForKey each={group().sessions} by={(s) => s.path}>
                  {(s) => <SessionRow session={s()} selected={props.selected} now={props.now} targets={props.targets} />}
                </ForKey>
              </Show>
            </ul>
            <GuideLine name={remote()?.remoteCwd ?? tildePath(cwd, home())} />
          </details>
        );
      }}
    </ForKey>
  );
}

/**
 * One user-made group: a collapsible section above Projects and Folders that holds its members as one flat list of
 * the same rows as every other region, with no folder level. It keeps its own Rename and Delete, and
 * it is a drop target while a row is being dragged. An empty group stays visible — that is what a
 * group is when the user makes it, and dragging a row in is how it fills.
 */
function GroupBlock(props: {
  /** The group itself: its identity is what keeps this section mounted across list polls. */
  group: SessionGroup;
  /** The rows it holds right now, from the sidebar's search-hit list. */
  sessions: SessionSummary[];
  selected: string | null;
  now: number;
  targets: TargetInfo[];
  /** A search is on (the region forces its groups open with it). */
  searching: boolean;
  /** Its sessions the filter at the top of the list leaves out. */
  outside: number;
  onChanged(): void;
}) {
  const group = () => props.group;
  const count = () => props.sessions.length;
  /** Deleting a group ungroups the filtered-out ones too, so its words count them. */
  const held = () => count() + props.outside;

  /** The confirm question, one sentence, in both its forms: what goes away, then what doesn't. */
  const question = () =>
    held() === 0
      ? `Delete ${quoted(group().name)}? Nothing is in it.`
      : `Delete ${quoted(group().name)}? Its ${sessionsWord(held())} stay${held() === 1 ? "s" : ""} in the list.`;

  const deleteGroup = async () => {
    const n = held();
    const name = group().name;
    if (!(await removeGroup(group().id))) return;
    toast(
      n === 0
        ? `Deleted ${quoted(name)}. It had no sessions.`
        : `Deleted ${quoted(name)}. Its ${sessionsWord(n)} ${n === 1 ? "is" : "are"} ungrouped.`,
    );
    props.onChanged(); // the rows it held carry a groupId that is gone
  };

  return (
    <details
      class="group-section"
      open={groupOpen(group().id)}
      onToggle={(e) => onGroupToggle(group().id, e)}
    >
      {/* No folder icon here, unlike the cwd heads inside: a group is the user's own name for a set
          of sessions, not a folder on disk, and the icon claimed otherwise right above real ones. */}
      <summary class="list-group-label group-label" title={group().name}>
        <Icon name="chevron-right" small class="icon-twist" />
        <span class="group-name">
          <bdi>{group().name}</bdi>
        </span>
        <span class="text-num">{count()}</span>
        <NameSessionsButton section={`g-${group().id}`} rows={props.sessions} onDone={props.onChanged} />
        {/* The group's own actions, on its own name row. `contain` is what makes a control inside a
            <summary> possible at all: without it every click in here would toggle the section. The
            trigger is quiet until the row is hovered or something in it takes focus (base.css), and
            always visible to the keyboard. */}
        <ActionMenu label={`Group actions · ${group().name}`} title="Group actions" class="group-actions" contain>
          {(menu) => (
            <Show
              when={menu.screen()}
              fallback={
                <div class="model-menu-list" role="menu" aria-label={`Group actions · ${group().name}`}>
                  {/* The workspace: every session of this group on screen at once (#/g/<id>).
                      Purely additive — the rows above still open one session at a time. */}
                  <menu.Item
                    label="Open workspace"
                    aria={`Open ${quoted(group().name)} as a workspace`}
                    title={`Open ${quoted(group().name)} as a workspace`}
                    icon={<Icon name="external" small />}
                    href={groupHref(group().id)}
                    disabled={held() === 0 ? EMPTY_GROUP_REASON : ""}
                  />
                  <menu.Item
                    label="Rename…"
                    aria={`Rename ${quoted(group().name)}`}
                    icon={<Icon name="pencil" small />}
                    stayOpen
                    onRun={() => menu.show("rename")}
                  />
                  <menu.Item
                    label="Delete group…"
                    aria={`Delete ${quoted(group().name)}`}
                    icon={<Icon name="close" small />}
                    stayOpen
                    onRun={() => menu.show("delete")}
                  />
                </div>
              }
            >
              {/* The menu's second screen: one question at a time, in the menu the press came from,
                  so nothing moves in the list below while it is answered. */}
              <Show
                when={menu.screen() === "delete"}
                fallback={
                  <div class="group-menu-screen">
                    <GroupNameField
                      label={`Rename ${quoted(group().name)}`}
                      initial={group().name}
                      onDone={(name) => {
                        menu.dismiss();
                        if (name !== group().name) void renameGroup(group().id, name);
                      }}
                      onCancel={() => menu.dismiss()}
                    />
                  </div>
                }
              >
                <div class="group-menu-screen">
                  <p class="group-tools-question">{question()}</p>
                  <div class="cluster">
                    <button
                      type="button"
                      class="button button-sm button-destructive"
                      onClick={() => menu.run(() => void deleteGroup())}
                    >
                      Delete group
                    </button>
                    <button type="button" class="button button-sm button-ghost" onClick={() => menu.dismiss()}>
                      Cancel
                    </button>
                  </div>
                </div>
              </Show>
            </Show>
          )}
        </ActionMenu>
      </summary>
      <Show when={count() > 0} fallback={<p class="sidebar-region-note">{props.outside > 0 ? groupOutsideNote(props.outside, 0) : "No sessions yet. Drag a session to file it here."}</p>}>
        {/* Flat: every member right under the group's name, newest first, as Recent draws them; no folder level
            and no folder name on a row (§app.session-list/groups). */}
        <ul class="list">
          <ForKey each={byActivity(props.sessions)} by={(s) => s.path}>
            {(s) => <SessionRow session={s()} selected={props.selected} now={props.now} targets={props.targets} />}
          </ForKey>
        </ul>
        <Show when={props.outside > 0}>
          <p class="sidebar-region-note">{groupOutsideNote(props.outside, count())}</p>
        </Show>
      </Show>
      <GuideLine name={group().name} />
    </details>
  );
}

/**
 * A section head's Name sessions button (§app.session-list/auto-titles): shown while the section
 * holds a row with no stored title, it asks each row's host to name those rows, then refetches
 * the list. Nothing else is said — no toast, no undo; the titles changing is the answer. Its click
 * and keydown stop here, so a press inside a <summary> never toggles the section.
 */
function NameSessionsButton(props: { section: string; rows: readonly SessionSummary[]; onDone(): void }) {
  const rows = createMemo(() => nameableRows(props.rows));
  const busy = () => namingIn(props.section);
  // While it runs, the label keeps the count it was pressed with: a poll mid-run can shrink it.
  const [pressed, setPressed] = createSignal(0);
  const label = () => (busy() ? nameLabel(pressed(), true) : nameLabel(rows().length));
  const press = async () => {
    const paths = rows().map((s) => s.path);
    if (busy() || paths.length === 0) return;
    setPressed(paths.length);
    setNaming(props.section, true);
    try {
      await nameSessions(paths, { hostOf, post: (batch) => autoTitleSessions(batch) });
    } finally {
      setNaming(props.section, false);
      props.onDone();
    }
  };
  return (
    <Show when={busy() || rows().length > 0}>
      <button
        type="button"
        class="button button-icon button-ghost name-sessions"
        aria-label={label()}
        title={label()}
        aria-busy={busy() ? "true" : undefined}
        disabled={busy()}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          void press();
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <Icon name="pencil" small />
      </button>
    </Show>
  );
}

/**
 * A provider's pace meter (§app.insights/pace-tick): each bar's fill is the share used, its tick
 * the share of the window gone; an empty track is a window with no current reading. Decorative:
 * the row's words carry the numbers.
 */
function PaceMeter(props: { bars: GlancePart["bars"] & {} }) {
  return (
    <span class="pace" classList={{ "pace-two": props.bars.length > 1 }} aria-hidden="true">
      <For each={props.bars}>
        {(b) => (
          <span class="pace-bar" classList={{ "pace-bar-thin": b.thin === true, "pace-bar-empty": b.pct === null }}>
            <Show when={b.pct !== null}>
              <span
                class="pace-fill"
                classList={{ "pace-fill-warn": b.tone === "warn", "pace-fill-error": b.tone === "error" }}
                style={{ "--pace-pct": `${Math.min(100, Math.max(0, b.pct!))}%` }}
              />
            </Show>
            <Show when={b.elapsed !== null}>
              <span class="pace-tick" style={{ "--pace-at": `${b.elapsed! * 100}%` }} />
            </Show>
          </span>
        )}
      </For>
    </span>
  );
}

/** A glance part's figure: its pace meter, or a credit provider's money. */
function GlanceFigure(props: { p: GlancePart }) {
  return (
    <Show when={props.p.bars} fallback={<span class="text-num">{props.p.amount}</span>}>
      {(bars) => <PaceMeter bars={bars()} />}
    </Show>
  );
}

/** Usage foot row: every provider at a glance (a tag and its pace meter; "DS $4"), or the page name. */
function UsageGlance(props: { parts: GlancePart[] }) {
  return (
    <Show when={props.parts.length > 0} fallback="Usage">
      <For each={props.parts}>
        {(p) => (
          // Stale wins over high: an old reading isn't a current warning.
          <span
            class="usage-glance-item"
            classList={{ "usage-glance-item-high": p.high && !p.stale, "usage-glance-item-stale": p.stale, "usage-glance-item-pending": p.pending === true }}
          >
            <span class="usage-glance-tag">{p.abbr}</span>
            {/* A window provider shows its meter; a credit provider the money left; a Claude login
                with no current reading empty tracks, never another account's reading. */}
            <GlanceFigure p={p} />
          </span>
        )}
      </For>
    </Show>
  );
}

/** A spine tile's title and accessible name: "{title} · {folder} · {model}", then the clauses the
    row's own link carries, verbatim, so the two surfaces can't drift. */
function tileLabel(s: SessionSummary): string {
  const head = [s.title, cwdLabel(s, home()), s.model ? modelLabel(s.model) : ""].filter(Boolean).join(" · ");
  const working = sessionWorking(s);
  const mark = remoteMarkOf(s);
  return (
    head +
    (s.live ? TUI_CLAUSE : "") +
    (sessionBusy(s) ? BUSY_CLAUSE : "") +
    (working ? `, ${workingNow(working)}` : "") +
    (mark ? remoteMarkSuffix(mark) : "")
  );
}

/** The one dot a tile carries, if any: the rail's order, live over busy over working. */
function tileDot(s: SessionSummary): "live" | "busy" | "working" | null {
  if (s.live) return "live";
  if (sessionBusy(s)) return "busy";
  return sessionWorking(s) ? "working" : null;
}

/** Agents foot row: the working count, a bare figure even as a floor; unknown reads the plain word
    "Agents", never a 0 it can't vouch for. */
function AgentsGlance(props: { view: WorkNowView }) {
  return (
    <Show when={props.view.rowWord} fallback="Agents">
      {(word) => (
        <>
          <span class="text-num">{props.view.figure}</span> {word()}
        </>
      )}
    </Show>
  );
}

/**
 * The token chart (§app.insights/token-velocity): the last 30 minutes as columns on a 1px
 * baseline, the newest minute hollow (its replies are still landing), the 30-minute mean a dashed
 * line behind the columns. `group` 2: 30 one-minute columns (the Agents row, `width` omitted: as
 * wide as its box allows at one whole-pixel pitch, from its left edge); 4: 15 two-minute columns (the
 * phone bar, a fixed `width`). Never animated, no gradient; its numbers are the row's sentence.
 * `scrub`, the column the Agents row's scrub picked (§app.insights/velocity-scrub): drawn in full
 * ink with the rest dimmed, and a 1px cursor line through its centre; absent or null, no change.
 */
function VelocityChart(props: { view: TokenVelocityView; group: 2 | 4; height: number; width?: number; scrub?: number | null }) {
  const chart = createMemo(() => velocityChart(props.view, props.group, props.height));
  /** The box's width, for a chart with no fixed one: measured, so every column gets the same pitch. */
  const [room, setRoom] = createSignal(0);
  let box: HTMLSpanElement | undefined;
  onMount(() => {
    if (props.width !== undefined || !box) return;
    const ro = new ResizeObserver(() => setRoom(box!.clientWidth));
    ro.observe(box);
    onCleanup(() => ro.disconnect());
  });
  const geo = createMemo(() => velocityPitch(props.width ?? room(), chart().count));
  const picked = () => (props.scrub ?? null) !== null;
  const svg = () => (
    <svg
      class="velocity-chart"
      classList={{ "velocity-chart-picking": picked() }}
      width={geo().width}
      height={props.height}
      viewBox={`0 0 ${geo().width} ${props.height}`}
      shape-rendering="crispEdges"
      aria-hidden="true"
    >
      <rect class="velocity-baseline" x="0" y={props.height - 1} width={geo().width} height="1" />
      {/* Behind the columns: a reference they stand in front of, never one of their tops. */}
      <Show when={chart().meanY !== null}>
        <line class="velocity-mean" x1="0" x2={geo().width} y1={chart().meanY! + 0.5} y2={chart().meanY! + 0.5} />
      </Show>
      <For each={chart().columns}>
        {(c) => {
          const w = () => geo().pitch - geo().gap;
          const x = () => c.index * geo().pitch;
          const y = props.height - 1 - c.height;
          // The hollow one is a 1px outline inside the same box, its stroke on the pixel centres.
          const on = () => props.scrub === c.index;
          return c.hollow ? (
            <rect class="velocity-col-hollow" classList={{ "velocity-col-picked": on() }} x={x() + 0.5} y={y + 0.5} width={w() - 1} height={c.height - 1} />
          ) : (
            <rect class="velocity-col" classList={{ "velocity-col-picked": on() }} x={x()} y={y} width={w()} height={c.height} />
          );
        }}
      </For>
      {/* The cursor: 1px on whole pixels through the picked column's centre, above the baseline. */}
      <Show when={picked()}>
        <rect class="velocity-cursor" x={props.scrub! * geo().pitch + Math.floor((geo().pitch - geo().gap) / 2)} y="0" width="1" height={props.height - 1} />
      </Show>
    </svg>
  );
  return props.width !== undefined ? (
    svg()
  ) : (
    <span ref={box} class="velocity-fit">
      {svg()}
    </span>
  );
}

/**
 * The scrub's readout (§app.insights/velocity-scrub): one column's span, rate and comparison in
 * the drag ghost's floating card with a neutral edge, always above the pointer (`floatAbove`),
 * never taking it. `aria-hidden`: the row's own name carries the figures in words.
 */
function VelocityScrubCard(props: { reading: VelocityColumnReading; x: number; y: number; touch: boolean }) {
  let el: HTMLDivElement | undefined;
  const card = createMemo(() => velocityScrubCard(props.reading));
  /** Its own size, measured once its words are in: offsetWidth ignores the lift's scale. */
  const [size, setSize] = createSignal({ width: 0, height: 0 });
  createEffect(() => {
    card();
    if (el) setSize({ width: el.offsetWidth, height: el.offsetHeight });
  });
  const at = createMemo(() =>
    floatAbove({ x: props.x, y: props.y }, size(), { width: innerWidth, height: innerHeight }, props.touch ? FLOAT_GAP_TOUCH : FLOAT_GAP_MOUSE),
  );
  return (
    <Portal>
      <div
        ref={el}
        class="velocity-scrub"
        classList={{ "velocity-scrub-below": at().y > props.y }}
        style={{ transform: `translate3d(${at().x}px, ${at().y}px, 0)` }}
        aria-hidden="true"
      >
        <div class="float-card float-card-neutral velocity-scrub-card">
          <span class="velocity-scrub-span">{card().span}</span>
          <span class="agents-readout">
            {card().atLeast ? "at least " : ""}
            <b class="text-num">{card().figure}</b> <span>tok/min</span>
          </span>
          <span class="velocity-scrub-caption">{card().caption}</span>
        </div>
      </div>
    </Portal>
  );
}

/** The sova wordmark, a link to the list (`#/`): the list's head, and the overview's head on a
    phone (§app.shell/overview). */
export function BrandLink(props: { onClick?(e: MouseEvent): void } = {}) {
  return (
    <a class="brand" href="#/" onClick={(e) => props.onClick?.(e)}>
      <span class="icon" style={{ "--icon": "url(/icons/sova-mark.svg)" }} aria-hidden="true" />
      sova
    </a>
  );
}

/** Where focus goes when a Needs you row leaves (§app.session-list/needs-you-dismiss): read before it leaves, moved after. The
    next row's link, else the previous row's, else the region's head; with the region gone too, the pane's first head. */
function needsYouFocusAfter(button: HTMLElement): () => void {
  const region = button.closest<HTMLElement>(".sidebar-needs-you, .org-needs");
  const links = [...(region?.querySelectorAll<HTMLElement>(".ny-link") ?? [])];
  const at = links.indexOf(button.closest("li")?.querySelector<HTMLElement>(".ny-link") as HTMLElement);
  const row = links[at + 1] ?? links[at - 1];
  const head = region?.closest("details")?.querySelector<HTMLElement>("summary");
  const pane = button.closest<HTMLElement>(".sidebar-list");
  return () => (row?.isConnected ? row : head?.isConnected ? head : pane?.querySelector<HTMLElement>("summary"))?.focus();
}

const NO_ROWS: readonly SessionSummary[] = [];
/** Loaded with the place's own code, before anything is drawn there (App's door, lib/list-top-door). */
const ListTop = lazy(() => import("./ListTop").then((m) => ({ default: m.ListTop })));

export function Sidebar(props: {
  sessions: SessionSummary[] | undefined;
  loading: boolean;
  /** No list yet and a read has run a while (lib/list-reads `LIST_SLOW_MS`): "Still loading…" replaces the placeholder rows. */
  slow?: boolean;
  /** The running read's bytes so far, for the still-loading note. */
  loadedBytes?: number;
  /** Archived rows the list leaves out until something needs them (lib/archived-rows); null or absent: it holds every row. */
  archivedLeftOut?: number | null;
  /** Why the first list didn't come (lib/list-reads `ListError`): only while no list has landed; once one has, reads that
      fail or hang are tried again quietly and this stays null. */
  error: ListError | null;
  selected: string | null;
  now: number;
  onRefresh(): void;
  /** The feed socket reopened: a read just sent for the same return covers it (App's return read). */
  onReturnRefresh?(): void;
  /** A row dropped on the drop overlay's Archive, or its Undo: moves the row now; the caller settles it. */
  onArchiveStart(path: string, archived: boolean): ArchiveMutation;
  onNew(): void;
  usage: UsageInsight | undefined;
  /** The open chat's recorded Claude login, whose reading the glance's C shows; absent: the login
      in use for new chats. */
  claudeLogin?: string | null;
  agents: AgentsInsight | undefined;
  /** Each connected host's part of the working count (lib/work-now.ts); absent or empty: no mesh. */
  peerWork?: WorkPeer[];
  /** The insights page that's open (`#/usage` or `#/agents`), for aria-current on its foot row. */
  insightsPage: "usage" | "agents" | null;
  /** Opens the Settings dialog from the foot's gear. */
  onOpenSettings(): void;
  /** The viewport is ≥768px: the only width where the pane can collapse to the spine. */
  unfolded: boolean;
  /** The Overseer's counts for its entry button; undefined until the first read. */
  overseer?: OverseerInfo;
  /** `#/overseer` is the route: the button is the current page, and its unread count is moot. */
  overseerOpen?: boolean;
  /** The attention digest (App's one poll): the Needs you region lists its act tier. */
  attention?: AttentionDigest;
}) {
  const [query, setQuery] = createSignal("");
  /** The host filter in effect (lib/mesh.ts, one store with the Agents board), which reads All
      while its host isn't known or the filter isn't shown. A memo, so the search hits re-run only
      when the filter's value moves, not on every mesh poll that rebuilds the peer list. */
  const hostFilter = createMemo(activeHostFilter);
  /** The host the filter shows, when it keeps its sessions from this one (§mesh.peers/grants). */
  const hiddenHost = createMemo(() => {
    const h = hostFilter();
    return h && h !== SELF_FILTER && sessionsHiddenBy(h) ? h : null;
  });
  // "Open Through This Host" in the mesh details: the filter takes that host (a fresh ask each time).
  createEffect(on(hostFilterAsk, (ask) => ask && chooseHostFilter(ask.value), { defer: true }));
  /** The person menu in the foot (lib/list-place), only while an extension declares people: what it applies, Everyone
      (null) without one. Moved to the top of the list (lib/list-top), its choice is part of that place's filter. */
  const listPlace = useContext(ListPlaceContext);
  const listTop = useContext(ListTopContext);
  const personFilter = createMemo(() => (listTop.peopleAtTop() ? null : listPlace.person()));
  /** A helper chat's parent among every row the page holds (lib/list-place parentLookup): its owner is
      its parent's. Built only while a declaration exists: without one there is no map and no work. */
  const parentOf = createMemo(() => (listPlace.declaration() ? parentLookup(props.sessions ?? []) : undefined));
  const [showSkeleton, setShowSkeleton] = createSignal(false);
  const skeletonTimer = setTimeout(() => setShowSkeleton(true), 300);
  let search!: HTMLInputElement;
  let aside!: HTMLElement;
  // The tab's copy of the group list: the pane's region and the session pane's menu share it.
  onMount(() => void loadSessionGroups());

  /**
   * A row dropped on the drop overlay (§app.session-list/drop-overlay). The overlay says which tile
   * was under the pointer; the rules say what that means, and a refused tile only says why.
   */
  const onOverlayDrop = (d: DragInfo, tile: TileId | null) => {
    const act = dropAction(tile, dropTiles(d, sessionGroups(), groupCounts()));
    if (act.kind === "group") void applyDrop(d, act.groupId).then((changed) => changed && props.onRefresh());
    else if (act.kind === "archive") void archiveByDrag(d);
    // A scratch row dropped on Delete: at once, exactly as its Delete button (§app.session-list/scratch).
    else if (act.kind === "delete") void deleteScratch({ id: d.id ?? "", path: d.path, title: d.title });
    else if (act.kind === "new") openNewGroupFor(d);
    else if (act.kind === "refused") {
      const said = tile === ARCHIVE_TILE ? (blockedDropSentence(d.archive) ?? act.reason) : tile === DELETE_TILE ? deleteFailedText(d.title, act.reason) : act.reason;
      toast(said);
      announce(said);
    }
  };
  /** `Create and Move` in the New group dialog: one action, two requests. */
  const createAndMove = async (d: DragInfo, name: string) => {
    const group = await createGroup(name); // a failure has already said why
    if (group && (await applyDrop(d, group.id))) props.onRefresh();
  };
  // The archive and its Undo are lib/session-actions' (the archive key and the palette's Archive share them).
  const archiveByDrag = async (d: DragInfo) => {
    if (d.archive.kind !== "archive") return; // the overlay refused it already
    await archiveWithUndo(d, props.onArchiveStart);
  };
  const undoArchive = (path: string, org: string | null) => undoArchiveWith(path, org, props.onArchiveStart);

  /** The pane as the spine on screen: the stored choice, where the viewport allows it. */
  const collapsed = () => spine() && props.unfolded;
  /** The landing bar (al_1): this computer's merge queue landings and releases, null while nothing shows. */
  const landing = useLandingBar();
  /** Each state's own toggle. The one pressed is unmounted by the swap, so focus would fall to
      <body>: it moves to the toggle of the new state instead, when it was in the pane at all. */
  let collapseToggle: HTMLButtonElement | undefined;
  let expandToggle: HTMLButtonElement | undefined;
  const setCollapsed = (on: boolean, refocus = true) => {
    if (on === spine()) return;
    const hadFocus = aside.contains(document.activeElement);
    setSpine(on);
    announce(on ? "Sessions pane collapsed." : "Sessions pane expanded.");
    if (refocus && hadFocus) queueMicrotask(() => (on ? expandToggle : collapseToggle)?.focus());
  };
  /** The spine's Search, and "/" while collapsed: open the pane, cursor in its search field. */
  const expandToSearch = () => {
    setCollapsed(false, false);
    queueMicrotask(() => search.focus());
  };

  // "/" anywhere outside a text field focuses search; Ctrl/⌘+B collapses or expands the pane.
  // (commands/keys holds both chords and their scope: "/" never fires while typing in a field.)
  const offToggleKey = bindKey("sidebar.toggle", () => {
    if (!props.unfolded) return false; // collapse is a desktop affordance
    setCollapsed(!spine());
    return true;
  });
  const offSearchKey = bindKey("sidebar.search", () => {
    if (collapsed()) expandToSearch();
    else search.focus();
    return true;
  });
  // Alt+↓/↑ (also from the message box; j/k once bound, outside a text box): the next or previous session
  // in the list as drawn (its sections and folded groups count), else, with the pane not drawn, through
  // what it would list (`hits()`), in its own order (lib/session-step): never a session the list hides.
  // Focus on a row moves with it.
  const stepTo = (dir: 1 | -1) => {
    const rows = [...(aside?.querySelectorAll<HTMLAnchorElement>(".sidebar-list a.session-row") ?? [])].filter((a) => a.getClientRects().length > 0);
    const order = rows.length ? rows.map((a) => a.getAttribute("href") ?? "") : hits().map((s) => sessionHref(s.path));
    const current = rows.find((a) => a.getAttribute("aria-current") === "page")?.getAttribute("href") ?? (props.selected ? sessionHref(props.selected) : null);
    const to = stepSession(order, current, dir);
    if (!to) return false;
    const row = rows.find((a) => a.getAttribute("href") === to);
    const hadFocus = !!row && document.activeElement instanceof HTMLElement && document.activeElement.matches("a.session-row");
    location.hash = to;
    row?.scrollIntoView({ block: "nearest" });
    if (hadFocus) row!.focus();
    return true;
  };
  const offStepKeys = [
    bindKey("session.next", () => stepTo(1)),
    bindKey("session.prev", () => stepTo(-1)),
    bindKey("session.next-quick", () => stepTo(1)),
    bindKey("session.prev-quick", () => stepTo(-1)),
  ];
  onCleanup(() => {
    for (const off of offStepKeys) off();
    offToggleKey();
    offSearchKey();
    clearTimeout(skeletonTimer);
  });

  // Decision marks arrive over the session feed as they change, and so does word that the list itself
  // changed (a session a TUI just started): that re-reads the list only. The attention digest (the
  // Organizations region's Needs you lists its items) is pushed whole by the same feed as it changes
  // (App), so a reply or a Get Link in another tab clears its row at once with no read of its own.
  openSessionFeed(
    () => props.onRefresh(),
    () => (props.onReturnRefresh ?? props.onRefresh)(),
  );
  /** The one live figure the toolbar line, the foot, the phone bar and the spine all show: the
      sessions whose turn runs plus the subagents working, this host's from the Agents poll, the
      peers' from their lists, the open chat's from its socket — independent of the search and the
      host filter (§app.session-list/working-now). */
  const work = createMemo(() => workNowView(workNow(props.agents, props.peerWork ?? [], { running: localRunning(), working: localWorking() })));
  /** The windows slide with the clock between frames: a 30 s tick, only while the ring holds a
      token and the tab is visible (§app.insights/token-velocity). */
  const [clock, setClock] = createSignal(0);
  const [tabVisible, setTabVisible] = createSignal(!document.hidden);
  const onVisibility = () => {
    setTabVisible(!document.hidden);
    if (!document.hidden) setClock((n) => n + 1);
  };
  document.addEventListener("visibilitychange", onVisibility);
  onCleanup(() => document.removeEventListener("visibilitychange", onVisibility));
  /** The output-token load average, read at the moment it re-runs (a frame, or the tick). */
  const velocity = createMemo(() => {
    clock();
    return tokenVelocityView(llmInflight(), Date.now());
  });
  const ticking = createMemo(() => velocity().active && tabVisible());
  createEffect(() => {
    if (!ticking()) return;
    const t = setInterval(() => setClock((n) => n + 1), 30_000);
    onCleanup(() => clearInterval(t));
  });
  /** The Agents row's, its spine doorway's and the tally's full sentence. */
  const workSentence = () => sentences(work().sentence, velocity().sentence);
  const agentsLabel = () => `Agents: ${workSentence()}`;
  /** Main threads only (src/lib/regions.ts): every region, search hit and count reads this. Each row
      carries the feed's marks over the list's (a peer's row keeps its own); `reuseUnchanged` keeps a
      row's object across feed messages that don't touch it, so rows update in place. A down
      peer's rows are left out unless the host filter names it (lib/mesh.ts `listedSessions`, the
      Agents board's rule too). */
  const all = createMemo<SessionSummary[]>((prev) => {
    return reuseUnchanged(
      // A cleared project overseer conversation is drawn nowhere: its overseer's History opens it.
      listedSessions(props.sessions ?? [], hostFilter(), meshPeers())
        .filter((s) => isMainThread(s) && !isClearedOverseer(s))
        .map((s) => overlaid(s, marksOverlay(), !!hostOf(s.path))),
      prev,
    );
  });
  /** Archived rows not read yet that this pane would list (this host's). */
  const archivedUnread = () => {
    const h = hostFilter();
    return h !== null && h !== SELF_FILTER ? 0 : (props.archivedLeftOut ?? 0);
  };
  /** Every session there is: the rows held, and the archived ones not read yet. A list of archived chats alone holds no
      row until something reads them, so `all()` being empty never says there are no sessions. */
  const sessionTotal = () => all().length + (props.archivedLeftOut ?? 0);
  /** No session on disk at all: what the "0 sessions" screen stands for. */
  const isEmpty = createMemo(() => !!props.sessions && sessionTotal() === 0);
  /** The folder the server lists sessions from (its own agent dir's), read once there are none. */
  const [dirInfo] = createResource(
    () => isEmpty() || undefined,
    () => fetchSessionsDir().catch(() => null),
  );
  const sessionsDir = () => {
    const d = dirInfo();
    return d ? tildePath(d.sessionsDir, d.home) : null;
  };
  /** The chats folder, named beside it once it is there: chats made since chat homes live in it. */
  const homesDir = () => {
    const d = dirInfo(), c = chatsFolderInfo();
    return d && c?.exists ? tildePath(c.path, d.home) : null;
  };
  // Labels for remote groups: refetched only when the set of targets the list uses changes.
  const usedTargets = createMemo(
    () => [...new Set(all().map((s) => remotePlaceOf(s)?.target).filter(Boolean))].sort().join("\n") || false,
  );
  const [targetsRes] = createResource(usedTargets, () => fetchTargets().catch(() => [] as TargetInfo[]));
  const targets = () => targetsRes.latest ?? [];
  /** `all()` narrowed by the host filter and the foot's person menu only (no query): what each region's "of {total}" counts,
      and what the filter at the top of the list starts from. */
  const wholePool = createMemo(() => {
    const h = hostFilter();
    const pool = h === null ? all() : all().filter((s) => passesHostFilter(h, s.path));
    // The person menu narrows the same pool (lib/list-place); Everyone, or no declaration, leaves it whole.
    const p = personFilter();
    if (p === null) return pool;
    const d = listPlace.declaration();
    const up = parentOf();
    return pool.filter((s) => passesPersonFilter(d, p, s, up));
  });
  /** The filter at the top of the list (lib/list-top), only while an extension has something there: what passes, the open
      session always, and what it hides. Null without one: every reader below then works on `wholePool()` itself. */
  const topRead = createMemo(() => (listTop.places().length > 0 ? listTop.read(wholePool(), { selected: props.selected, archivedUnread: archivedUnread() }) : null));
  const topHides = () => topRead()?.hides ?? false;
  const topCounts = createMemo(() => (listTop.places().length > 0 ? listTop.counts(wholePool()) : null));
  const hostPool = createMemo(() => topRead()?.rows ?? wholePool(), undefined, { equals: (a, b) => a === b || (a.length === b.length && a.every((s, i) => s === b[i])) });
  /** Whether a row matches the search; null with no query. */
  const searchTest = createMemo(() => {
    const q = query().trim().toLowerCase();
    if (!q) return null;
    // A remote session is found by its target and remote folder, not by its placeholder path.
    const where = (s: SessionSummary) => {
      const r = remotePlaceOf(s);
      return r ? `${r.target} ${targets().find((t) => t.name === r.target)?.label ?? ""} ${r.remoteCwd}` : s.cwd;
    };
    // An org row is also found by its org, its project and the baton holder (lib/org-region); it
    // only ever shows in the Organizations region, so that is the only place such a hit appears.
    return (s: SessionSummary) => `${s.title} ${where(s)} ${s.model ? `${s.model} ${modelLabel(s.model)}` : ""} ${tagSearchText(s.tags)} ${orgSearchText(s)}`.toLowerCase().includes(q);
  });
  // The host filter narrows first; with the mesh off it is always All and changes nothing.
  const hits = createMemo(() => {
    const test = searchTest();
    return test ? hostPool().filter(test) : hostPool();
  });
  /** What the filter at the top leaves out of `hits()`: the same rows, the same search. */
  const outside = createMemo<readonly SessionSummary[]>(() => {
    const rows = topRead()?.outside ?? NO_ROWS;
    const test = searchTest();
    return test && rows.length ? rows.filter(test) : rows;
  });
  const topFacts = (): TopFacts => ({
    hides: topHides(),
    hidden: topRead()?.hidden ?? { open: 0, archived: 0 },
    archivedUnread: archivedUnread() > 0,
    searching: !!query().trim(),
    outside: outside().length,
  });
  const topLine = () => {
    const text = hiddenLine(topFacts());
    return text === null ? null : { text, offer: offersAll(topFacts()) };
  };
  /** Every ordinary surface — Needs you, Recent, Groups, Folders, the Archive and its cleanup —
      reads these, never `all()`/`hits()`: an organization's session lives only in its own region. */
  const ordinary = createMemo(() => all().filter(isOrdinarySession));
  const ordinaryHits = createMemo(() => hits().filter(isOrdinarySession));
  /** What a group holds (§app.session-list/groups): every main thread no organization owns, a project's own sessions
      included (its overseer's conversations, the builds it or the operator started), which stay out of every other ordinary surface. */
  const groupableAll = createMemo(() => all().filter(canJoinGroup));
  const groupableHits = createMemo(() => hits().filter(canJoinGroup));
  /** Each group's session count, as its section counts them, for its tile in the overlay and the picker. */
  const groupCounts = createMemo(() => new Map(groupSections(groupableAll(), sessionGroups(), false).map((x) => [x.group.id, x.sessions.length])));
  /** The row is this computer's, not a mesh peer's: only this computer's sessions are listed under its projects. */
  const here = (s: SessionSummary) => hostOf(s.path) === null;
  /** The Organizations region's rows: org sessions, and the sessions in a placed project's folder on this computer, which
      are ordinary too (a peer's stays in Folders). */
  const inOrgs = (s: SessionSummary) => isOrgSession(s) || (isOrgFolderSession(s) && here(s));
  const orgHits = createMemo(() => hits().filter(inOrgs));
  // Pane rule: live, or web-spawned and not archived, stays on top (src/lib/regions.ts). Folders, the top region, leaves
  // out a session a project of this computer lists: its project's block is its place.
  const isTop = isTopSession;
  const topHits = createMemo(() => ordinaryHits().filter((s) => inFolders(s, here(s))));
  const archiveHits = createMemo(() => ordinaryHits().filter(inArchive));
  /** Scratch (§app.session-list/scratch): every scratch session, a grouped one too, one flat list, the most recently active
      first (Recent's order). */
  const scratchHits = createMemo(() => ordinaryHits().filter(inScratch).sort(byRecentActivity));
  const scratchTotal = () => ordinary().filter(inScratch).length;
  const scratchLocal = createMemo(() => ordinary().filter((s) => inScratch(s) && here(s)));
  // Each region groups by cwd on its own, so a folder can appear in both.
  const topGroups = createMemo(() => groupByCreation(topHits()));
  /** Folders' head counts folders: all of them with no query, the "of {total}" while searching. */
  const folderTotal = createMemo(() => groupByCreation(wholePool().filter((s) => inFolders(s, here(s)))).length);
  /**
   * Recent: the handful of sessions that moved last, said once more at the very top.
   * Purely additive, like a group — every row here is still in Folders or the Archive below, or in its project's block —
   * and built from `hits()`, so it narrows with the search and can never carry a row the rest of
   * the sidebar is hiding. How many rows is `recentCount()`, and the settings dialog spec's General tab is the only
   * place that writes it: this region has no controls of its own.
   */
  const recent = createMemo(() => sidebarRecent(hits()));
  /**
   * Needs you: the sessions the attention digest says are blocked on you (lib/needs-you), above
   * Recent. A shortcut like Recent — every row is still where it lives — and built from `hits()`
   * too, so the search narrows it and its count is always its rows. The open session stays listed.
   */
  // A project's own session joins only for a proposal waiting on you (its Setup chat's): the row with its button.
  /** This tab's Dismiss presses, ahead of the server's next digest (§app.session-list/needs-you-dismiss). */
  const [pressedDismissals, setPressedDismissals] = createSignal<ReadonlyMap<string, number>>(new Map());
  const attention = createMemo(() => withPressedDismissals(props.attention, pressedDismissals()));
  /** Presses the server has saved: the first digest after that speaks for them, so another window's Undo holds here too. */
  const savedPresses = new Set<string>();
  createEffect(
    on(
      () => props.attention,
      () => {
        for (const path of savedPresses) setPressed(path, null);
        savedPresses.clear();
      },
      { defer: true },
    ),
  );
  const needsYou = createMemo(() => needsYouRows(attention(), ordinaryHits(), hits().filter((s) => !isOrdinarySession(s) && here(s))));
  /** Its items of no session: a project's failed deploy or an overseer's request to deploy (§app.project-services/deploy-status). */
  const needsYouProject = createMemo(() => needsYouItems(attention(), query()));
  const needsYouCount = () => needsYou().length + needsYouProject().length;
  /** Waiting sessions the filter at the top leaves out, said under the region; a cut digest can't say it has them all. */
  const needsYouOutside = createMemo(() => (outside().length ? needsYouRows(attention(), outside().filter(isOrdinarySession), outside().filter((s) => !isOrdinarySession(s) && here(s))).length : 0));
  const needsYouLine = () => outsideLine(needsYouOutside(), needsYouCount(), outside().length > 0 && needsYouCut(attention()));
  /** The blockers, then the softer tier (the turn card's guesses) under its own label. */
  const needsYouHard = createMemo(() => needsYou().filter((r) => !r.soft));
  const needsYouSoft = createMemo(() => needsYou().filter((r) => r.soft));
  createEffect(() => setStalled(stalledPaths(props.attention)));
  /** ONE rule for the region and its spine door: rows, and proactivity known and not Off. */
  const showNeedsYou = () => !!props.sessions && needsYouShown(props.overseer?.proactivity, needsYouCount() + (needsYouLine() ? 1 : 0));
  const needsYouCutNote = () => needsYouCut(attention());
  /** Needs you's rows as drawn (lib/needs-you-row): a held act's minutes on the list's clock, read at the real time. */
  const needsItemRow = (it: AttentionItem) => itemRow(it, { home: home(), now: Math.max(props.now, Date.now()) });
  const chatRow = (r: NeedsYouRow, sentences?: readonly string[]) => {
    const host = hostOf(r.session.path);
    return sessionRow(r, { href: sessionHref(r.session.path), home: home(), host: host ? hostLabel(host) : null, ...(sentences ? { sentences } : {}) });
  };
  const needsChatRow = (r: NeedsYouRow) => chatRow(r);
  const setPressed = (path: string, since: number | null) =>
    setPressedDismissals((m) => {
      const next = new Map(m);
      if (since === null) next.delete(path);
      else next.set(path, since);
      return next;
    });
  /** The × (§app.session-list/needs-you-dismiss): the row leaves at once, focus moves on, and the toast outlives the region. */
  const dismissRow = (r: NeedsYouRow, button: HTMLButtonElement) => {
    const path = r.session.path;
    const since = r.since;
    const refocus = needsYouFocusAfter(button);
    setPressed(path, since);
    refocus();
    dismissNeedsYou(path, since)
      .then(() => {
        savedPresses.add(path);
        requestListRefresh();
        toast("Dismissed.", {
          key: `needs-you-dismiss:${path}`,
          action: {
            label: "Undo",
            run: async () => {
              savedPresses.delete(path);
              setPressed(path, null);
              try {
                await undoDismissNeedsYou(path);
                requestListRefresh();
              } catch (err) {
                setPressed(path, since);
                toast(`Couldn't undo it. ${err instanceof Error ? err.message : String(err)}`);
              }
            },
          },
        });
      })
      .catch((err) => {
        setPressed(path, null);
        toast(`Couldn't dismiss it. ${err instanceof Error ? err.message : String(err)}`);
      });
  };
  const needsLabels = createMemo(() => rowLabels([...needsYou().map(needsChatRow), ...needsYouProject().map(needsItemRow)]));
  // The Archive splits by date first (Today … Older), then by cwd inside each date section.
  // The date sections move only when the calendar day does, so they read the start of today,
  // not the 30 s clock: a tick that stays inside one day re-runs nothing below.
  const today = createMemo(() => startOfDay(props.now));
  const archiveSections = createMemo(() => {
    const sorted = [...archiveHits()].sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
    return groupByArchiveDate(sorted, new Date(today())).map((d) => ({ ...d, groups: groupByActivity(d.items) }));
  });
  const archiveTotal = () => ordinary().filter(inArchive).length;
  /**
   * Whether each region is on screen right now — ONE rule, read by the region's own `<Show>` and
   * by the spine's count button, which is that region's door. Deriving the spine's boxes from
   * anything else (a total, say) puts a door on the rail that opens onto nothing: under a search
   * with no hits the Archive's total is still 321 while the region itself is gone.
   */
  const showTop = () => !!props.sessions && sessionTotal() > 0 && (topHits().length > 0 || !query().trim());
  /** Scratch is on screen only while it holds a row (with a query: a hit). */
  const showScratch = () => !!props.sessions && scratchHits().length > 0;
  /** Archived rows the list leaves out until something needs them (lib/archived-rows): this host's, so a peer's host
      filter counts none. A search reads them, so it never counts them. */
  const archivedLeftOut = () => {
    return searching() ? 0 : archivedUnread();
  };
  /** The Archive's count: its rows, and the archived ones not read yet. Null while the filter at the top is on and those
      aren't read: nobody knows how many of them pass. */
  const archiveCount = () => (topHides() && archivedLeftOut() > 0 ? null : archiveHits().length + archivedLeftOut());
  /** The filter at the top hides every archived row. */
  const archiveFiltered = () => archiveHits().length === 0 && archivedLeftOut() === 0 && !searching() && (topRead()?.hidden.archived ?? 0) > 0;
  const showArchive = () => archiveCount() !== 0 || archiveFiltered();

  // Groups: the user's own sections, above every region. They cut across regions — a
  // group can hold a TUI-live session and an archived one — so they read the whole search-hit list,
  // not one region's slice.
  const searching = () => !!query().trim();
  /** One stay on the open session (lib/section-reveal): a new number each time the open session changes, never on a
      refresh. A section holding the open session opens for it until the user collapses it on this visit. */
  const { dismissed, noteToggle } = createSectionReveal(() => props.selected, dismissals);
  // Org sessions are never grouped, so an assignment made before that rule is kept but not drawn.
  const sections = createMemo(() => groupSections(groupableHits(), sessionGroups(), searching()));
  /** A group's rows, from the same hit list the sections were built from, by the rule the group workspace reads. */
  const rowsOf = (id: string) => groupMembersOf(groupableHits(), id);
  /** A group's sessions the filter at the top leaves out. */
  const outsideOf = (id: string) => (outside().length ? groupMembersOf(outside().filter(canJoinGroup), id).length : 0);
  /** With no query the region always stands: its head carries the `+` that makes a group, the
      feature's front door. While searching it appears only when a group has a match. */
  const groupsShown = () => !searching() || sections().length > 0;

  /** The Groups region's own twist. Collapsed on every load and memory-only — unlike the Archive
      there is no stored choice to read, so nothing a past visit did can open it. It
      is component state, not module state: the region is one node that outlives every poll. */
  const [groupsChosen, setGroupsChosen] = createSignal<boolean | undefined>(undefined);
  /** Forced open, without touching the choice, while a search is on (a matching group must not
      hide its hits). */
  const groupsRegionOpen = () => groupsRegionOpenRule({ chosen: groupsChosen(), searching: searching() });
  const onGroupsRegionToggle = (e: Event & { currentTarget: HTMLDetailsElement }) => {
    const open = e.currentTarget.open;
    if (open === groupsRegionOpen()) return; // our own `open` update, not the user's
    setGroupsChosen(open);
  };

  /** The head's `Open Groups` has opened the group picker. Focus goes back to the button when it
      closes (trapFocus, which remembers what had focus when the picker opened). */
  const [pickerOpen, setPickerOpen] = createSignal(false);

  // A groupId this tab doesn't know means the local group list is behind (another tab, another
  // server): without this the row would silently vanish from the Groups region until a reload.
  // Asked once per newly seen id, so a stale id can't turn into a poll of its own.
  let askedGroups = new Set<string>();
  createEffect(() => {
    const known = new Set(sessionGroups().map((g) => g.id));
    const missing = new Set((hits().map((s) => s.groupId).filter((id): id is string => !!id && !known.has(id))));
    if (missing.size === 0 || [...missing].every((id) => askedGroups.has(id))) return;
    askedGroups = new Set([...askedGroups, ...missing]);
    void loadSessionGroups();
  });

  // Collapsed by default; the user's own choice persists for the tab.
  const [storedOpen, setStoredOpen] = createSignal(readKey(sessionStorage, ARCHIVE_KEY) === "1");
  /** Folders is empty only because the filter at the top hides its sessions. */
  const foldersFiltered = () => topHits().length === 0 && outside().some((s) => isOrdinarySession(s) && inFolders(s, here(s)));
  /** Forced open while searching, or when the open session is archived (until the user collapses it on that visit). */
  const archiveHolds = () => archiveHits().some((s) => s.path === props.selected);
  const archiveOpen = () =>
    archiveOpenRule({ stored: storedOpen(), searching: searching(), holdsSelected: archiveHolds(), dismissed: dismissed("archive") });
  const onArchiveToggle = (e: Event & { currentTarget: HTMLDetailsElement }) => {
    const open = e.currentTarget.open;
    if (open === archiveOpen()) return; // our own `open` update, not the user's
    noteToggle("archive", open, archiveHolds());
    setStoredOpen(open);
    writeKey(sessionStorage, ARCHIVE_KEY, open ? "1" : "0");
  };
  // The rows the page's first read left out (lib/archived-rows) are read while a place that shows them is open:
  // the Archive open, a search (it finds archived sessions too), the Groups region open (a group can hold archived
  // sessions). Never before the first list lands, so a tab that left the Archive open asks only after the page's first read.
  createEffect(() => needArchivedRows("sidebar", props.sessions !== undefined && (archiveOpen() || searching() || groupsRegionOpen())));
  onCleanup(() => needArchivedRows("sidebar", false));
  // Folders: OPEN by default, like Projects; a collapse is remembered for the tab. Forced open, the stored choice left alone,
  // while a search has matches in it or it holds the open session.
  const [foldersStored, setFoldersStored] = createSignal(storedFoldersOpen(readKey(sessionStorage, FOLDERS_KEY)));
  const foldersHold = () => topHits().some((s) => s.path === props.selected);
  const foldersOpen = () =>
    foldersOpenRule({ stored: foldersStored(), searching: searching(), hits: topHits().length, holdsSelected: foldersHold(), dismissed: dismissed("folders") });
  const onFoldersToggle = (e: Event & { currentTarget: HTMLDetailsElement }) => {
    const open = e.currentTarget.open;
    if (open === foldersOpen()) return; // our own `open` update, not the user's
    noteToggle("folders", open, foldersHold());
    setFoldersStored(open);
    writeKey(sessionStorage, FOLDERS_KEY, open ? "1" : "0");
  };
  // Scratch: Folders' rule exactly, under its own key — open by default, a collapse remembered for the tab, forced open
  // while a search has matches in it, opened for the open session inside it unless collapsed on this visit.
  const [scratchStored, setScratchStored] = createSignal(storedScratchOpen(readKey(sessionStorage, SCRATCH_KEY)));
  const scratchHold = () => scratchHits().some((s) => s.path === props.selected);
  const scratchOpen = () =>
    foldersOpenRule({ stored: scratchStored(), searching: searching(), hits: scratchHits().length, holdsSelected: scratchHold(), dismissed: dismissed("scratch") });
  const onScratchToggle = (e: Event & { currentTarget: HTMLDetailsElement }) => {
    const open = e.currentTarget.open;
    if (open === scratchOpen()) return; // our own `open` update, not the user's
    noteToggle("scratch", open, scratchHold());
    setScratchStored(open);
    writeKey(sessionStorage, SCRATCH_KEY, open ? "1" : "0");
  };
  // Needs you: collapsed by default, like the Archive; an open is remembered for the tab the same way.
  const [needsYouStored, setNeedsYouStored] = createSignal(storedNeedsYouOpen(readKey(sessionStorage, NEEDS_YOU_KEY)));
  /** Forced open while searching, so every hit is visible. */
  const needsYouRegionOpen = () => needsYouOpenRule({ stored: needsYouStored(), searching: searching() });
  const onNeedsYouToggle = (e: Event & { currentTarget: HTMLDetailsElement }) => {
    const open = e.currentTarget.open;
    if (open === needsYouRegionOpen()) return; // our own `open` update, not the user's
    setNeedsYouStored(open);
    writeKey(sessionStorage, NEEDS_YOU_KEY, open ? "1" : "0");
  };
  /**
   * Organizations (lib/org-region): the only place org sessions are listed. Its own Needs you first,
   * then org → project → groups (Conversations, Conflicts to settle, Sessions), each with a Done tail. Open by default, a collapse remembered for the tab.
   */
  // The registered projects, read again with the session list (a project added or archived moves
  // both), at most every 15 seconds: the list reloads on every live event. The Organizations
  // region lists each org's placed projects from it, sessions or not; Projects, the standalone ones.
  const [projectList, { refetch: refetchProjects }] = createResource(() =>
    listProjects()
      .then((r) => {
        // A project's page opens on what this tab knows of it (lib/page-cache), and New Session on its root.
        for (const p of r.projects) remember(projectSummaryKey(p.id), p);
        return r;
      })
      .catch(() => null),
  );
  let projectsReadAt = Date.now();
  createEffect(
    on(
      () => props.sessions,
      () => {
        if (Date.now() - projectsReadAt < 15_000) return;
        projectsReadAt = Date.now();
        void refetchProjects();
      },
      { defer: true },
    ),
  );
  /** This host's placed projects the region lists (none while the host filter names a peer). */
  const orgProjects = createMemo(() => {
    const h = hostFilter();
    return listedOrgProjects(projectList()?.projects, { query: query(), here: h === null || h === SELF_FILTER });
  });
  const orgs = createMemo(() => orgSections(orgHits(), orgProjects()));
  /** The region counts rows: a project's eye is not one. */
  const orgRowCount = () => regionCount(orgs());
  const orgTotal = () => regionCount(orgSections(all().filter(inOrgs)));
  const orgNeedsYou = createMemo(() => orgNeedsYouRows(attention(), orgHits()));
  /** Its Needs you items that are no session: projects to pick a main stakeholder for. */
  const orgItems = createMemo(() => orgProjectItems(attention(), query()));
  const orgWaitingCount = () => orgNeedsYou().length + orgItems().length;
  /** The organization sessions waiting on you that the filter at the top leaves out. */
  const orgOutside = createMemo(() => (outside().length ? orgNeedsYouRows(attention(), outside().filter(inOrgs)).length : 0));
  const orgLine = () => outsideLine(orgOutside(), orgWaitingCount(), outside().some(inOrgs) && needsYouCut(attention()));
  /** r12: an open offer's invitees not reached yet (their hours haven't come) are said after the row's own sentences. */
  const orgChatRow = (r: NeedsYouRow) => {
    const waiting = waitingWords(attention()?.items.find((it) => it.path === r.session.path && it.waiting?.length)?.waiting ?? r.session.baton?.waiting, props.now);
    return chatRow(r, [...r.details, waiting ?? ""]);
  };
  const orgLabels = createMemo(() => rowLabels([...orgNeedsYou().map(orgChatRow), ...orgItems().map(needsItemRow)]));
  const waitingTitle = (k: number) => (k === 1 ? "1 session waiting on you." : `${k} sessions waiting on you.`);
  const orgNeedsTitle = (k: number) =>
    k === 1 ? "The 1 organization session waiting on you." : `The ${k} organization sessions waiting on you, newest first.`;
  /** A project's label title: its root, read off the project overseer's folder, else the project list's, else its name. */
  const projectTitle = (p: OrgProject) => (p.overseer ? tildePath(p.overseer.cwd, home()) : p.root ? tildePath(p.root, home()) : p.name);
  /** Paths waiting on the operator, for the org heads' warn dot. */
  const orgWaiting = createMemo(() => new Set(orgNeedsYou().map((r) => r.session.path)));
  const waitingIn = (rows: readonly SessionSummary[]) => rows.filter((r) => orgWaiting().has(r.path)).length;
  /** ONE rule for the region and its spine door: any org row among the hits (an archived project's
      counts only while it waits on you, in the region's own Needs you). */
  const showOrgs = () => !!props.sessions && (orgs().length > 0 || orgNeedsYou().length > 0 || orgItems().length > 0 || !!orgLine());
  const [orgsStored, setOrgsStored] = createSignal(storedOrgsOpen(readKey(sessionStorage, ORGS_KEY)));
  const orgsOpen = () =>
    orgsRegionOpenRule({
      stored: orgsStored(),
      searching: searching(),
      holdsSelected: holds(orgHits()),
      dismissed: dismissed("orgs"),
    });
  const onOrgsToggle = (e: Event & { currentTarget: HTMLDetailsElement }) => {
    const open = e.currentTarget.open;
    if (open === orgsOpen()) return; // our own `open` update, not the user's
    noteToggle("orgs", open, holds(orgHits()));
    setOrgsStored(open);
    writeKey(sessionStorage, ORGS_KEY, open ? "1" : "0");
  };
  /** The open session is one of these rows and lives only here: a folder session of this computer's project lives only
      with its project too; one Folders still lists (a peer's, an archived one) forces nothing open. */
  const holds = (rows: readonly SessionSummary[]) =>
    rows.some((r) => r.path === props.selected && (r.project?.kind !== "folder" || listedWithLocalProject(r, here(r))));
  const orgOpen = (o: OrgSection) =>
    orgSectionOpenRule({ chosen: openOrgs()[o.id], searching: searching(), holdsSelected: holds(orgRows(o)), dismissed: dismissed(`org\n${o.id}`) });
  const onOrgToggle = (o: OrgSection, e: Event & { currentTarget: HTMLDetailsElement }) => {
    const open = e.currentTarget.open;
    if (open === orgOpen(o)) return;
    noteToggle(`org\n${o.id}`, open, holds(orgRows(o)));
    setOpenOrgs((m) => ({ ...m, [o.id]: open }));
  };
  /** A group's Done tail, keyed by org, project and group: collapsed by default, forced open by a search, opened for the
      open session inside unless collapsed on this visit. */
  const groupDoneOpen = (key: string, rows: readonly SessionSummary[]) =>
    doneOpenRule({ chosen: openDone()[key], searching: searching(), holdsSelected: holds(rows), dismissed: dismissed(`done\n${key}`) });
  const onGroupDoneToggle = (key: string, rows: readonly SessionSummary[], e: Event & { currentTarget: HTMLDetailsElement }) => {
    const open = e.currentTarget.open;
    if (open === groupDoneOpen(key, rows)) return;
    noteToggle(`done\n${key}`, open, holds(rows));
    setOpenDone((m) => ({ ...m, [key]: open }));
  };
  /**
   * Projects (lib/project-region, §app.projects/list): every standalone project's sessions, and only
   * here, right before Organizations — each registered project's heading with its overseer's eye,
   * then its Sessions. Open by default, a collapse remembered for the tab.
   */
  const projectHits = createMemo(() => hits().filter((s) => inLocalProjectsRegion(s, here(s))));
  const projectsFound = createMemo(() => {
    const q = query().trim().toLowerCase();
    const list = projectList()?.projects;
    return list && q ? list.filter((p) => `${p.name} ${p.root}`.toLowerCase().includes(q)) : list;
  });
  const projBlocks = createMemo(() => {
    const blocks = projectBlocks(projectHits(), projectsFound() ?? undefined);
    // A search keeps a project whose name matched, and any project with a row that did.
    return searching() ? blocks.filter((b) => projectsFound()?.some((p) => p.id === b.id) || b.builds.active.length + b.builds.done.length > 0 || b.overseer) : blocks;
  });
  /** The head counts projects; while searching, "of" every project the region lists with no query. */
  const projTotal = createMemo(() => projectBlocks(wholePool().filter((s) => inLocalProjectsRegion(s, here(s))), projectList()?.projects ?? undefined).length);
  /** A project's fold in the Projects region: open by default, the user's choice kept in memory; forced open by a search,
      opened for the open session among its rows (a folder session's too: Folders no longer lists it) unless folded on
      this visit. */
  const projectFoldOpen = (id: string, rows: readonly SessionSummary[]) =>
    orgSectionOpenRule({ chosen: openProjects()[id], searching: searching(), holdsSelected: holds(rows), dismissed: dismissed(`project\n${id}`) });
  const onProjectFold = (id: string, rows: readonly SessionSummary[]) => {
    const open = !projectFoldOpen(id, rows);
    noteToggle(`project\n${id}`, open, holds(rows));
    setOpenProjects((m) => ({ ...m, [id]: open }));
  };
  const [projectsStored, setProjectsStored] = createSignal(storedOrgsOpen(readKey(sessionStorage, PROJECTS_KEY)));
  const projectsOpen = () =>
    orgsRegionOpenRule({ stored: projectsStored(), searching: searching(), holdsSelected: holds(projectHits()), dismissed: dismissed("projects") });
  const onProjectsToggle = (e: Event & { currentTarget: HTMLDetailsElement }) => {
    const open = e.currentTarget.open;
    if (open === projectsOpen()) return; // our own `open` update, not the user's
    noteToggle("projects", open, holds(projectHits()));
    setProjectsStored(open);
    writeKey(sessionStorage, PROJECTS_KEY, open ? "1" : "0");
  };
  /** Shown once the list has loaded, unless a search found nothing in it. */
  const showProjects = () => !!props.sessions && (!searching() || projBlocks().length > 0);

  /** A project row: line 2 names a settle session's conflict, or why a conversation hasn't started. */
  const ProjectRow = (r: { session: SessionSummary }) => {
    const line = () => rowLine(r.session);
    return <SessionRow session={r.session} selected={props.selected} now={props.now} targets={targets()} detail={line() ? { text: line()!, title: line()! } : null} />;
  };
  /** Rows keyed by path (lib/for-key): a refresh updates each in place, never rebuilds it. A component, so the list it
      draws is built once and follows `rows` as it changes. */
  const RowList = (r: { rows: readonly SessionSummary[] }) => (
    <ul class="list">
      <ForKey each={r.rows} by={(s) => s.path}>
        {(s) => <ProjectRow session={s()} />}
      </ForKey>
    </ul>
  );
  /** One group of a project: its label and count, the live states, then its collapsed Done. `openCount`: the label counts
      the open rows only (the Projects region), Done keeping its own; else every row, Done included (Organizations). */
  const ProjectGroup = (g: { key: string; label: string; title: string; doneTitle: string; states: { label: string; rows: SessionSummary[] }[]; done: SessionSummary[]; openCount?: boolean }) => {
    const open = () => g.states.reduce((n, x) => n + x.rows.length, 0);
    const count = () => open() + g.done.length;
    const shown = () => (g.openCount ? open() : count());
    // Done can hold hundreds of a folder's finished sessions: its rows are built only once it opens.
    const doneBuilt = builtOnceOpen(() => groupDoneOpen(g.key, g.done));
    return (
      <Show when={count() > 0}>
        <section class="org-group" aria-label={`${g.label}, ${shown()}`}>
          <h5 class="list-group-label org-group-label" title={g.title}>
            {g.label} <span class="text-num">{shown()}</span>
          </h5>
          <ForKey each={g.states} by={(x) => x.label}>
            {(st) => (
              <Show when={st().rows.length > 0}>
                <Show when={st().label}>
                  <h6 class="org-state-label">
                    {st().label} <span class="text-num">{st().rows.length}</span>
                  </h6>
                </Show>
                <RowList rows={st().rows} />
              </Show>
            )}
          </ForKey>
          <Show when={g.done.length > 0}>
            <details class="archive-date org-done" open={groupDoneOpen(g.key, g.done)} onToggle={(e) => onGroupDoneToggle(g.key, g.done, e)}>
              <summary class="list-group-label archive-date-label" title={g.doneTitle}>
                <Icon name="chevron-right" small class="icon-twist" />
                <span class="archive-date-name">Done</span>
                <span class="text-num">{g.done.length}</span>
              </summary>
              <Show when={doneBuilt()}>
                <RowList rows={g.done} />
              </Show>
              <GuideLine name="Done" />
            </details>
          </Show>
        </section>
      </Show>
    );
  };
  // Date sections: collapsed by default, each remembering its own choice the same way.
  const [storedDateOpen, setStoredDateOpen] = createSignal<Partial<Record<ArchiveGroupId, boolean>>>({});
  const dateStored = (id: ArchiveGroupId) => storedDateOpen()[id] ?? readKey(sessionStorage, archiveDateKey(id)) === "1";
  /** Forced open while searching; opened for the open session inside it unless collapsed on this visit. */
  const dateHolds = (d: { items: SessionSummary[] }) => d.items.some((s) => s.path === props.selected);
  const dateOpen = (d: { id: ArchiveGroupId; items: SessionSummary[] }) =>
    archiveDateOpenRule({ stored: dateStored(d.id), searching: searching(), holdsSelected: dateHolds(d), dismissed: dismissed(`date\n${d.id}`) });
  const onDateToggle = (d: { id: ArchiveGroupId; items: SessionSummary[] }, e: Event & { currentTarget: HTMLDetailsElement }) => {
    const open = e.currentTarget.open;
    if (open === dateOpen(d)) return; // our own `open` update, not the user's
    noteToggle(`date\n${d.id}`, open, dateHolds(d));
    setStoredDateOpen((m) => ({ ...m, [d.id]: open }));
    writeKey(sessionStorage, archiveDateKey(d.id), open ? "1" : "0");
  };
  const liveCount = () => all().filter((s) => s.live).length;
  const glance = createMemo(() => usageGlance(props.usage, props.now, props.claudeLogin));
  /** The foot's usage glance in full words: a line per provider for its tooltip, one sentence for its accessible name. */
  const glanceText = () => glanceTitle(glance());
  const glanceName = () => glanceLabel(glance());

  /** What the pane says with no row left. */
  const nothing = () => emptyWords(query().trim(), filteredTotal(), topFacts());
  /** The sessions the search and the filters were tried on: the rows held, and the archived ones not read yet that the
      host filter leaves out (they are this computer's, and it names a peer). */
  const filteredTotal = () => sessionTotal() - archivedUnread();
  /** It says so only when it is known: archived rows not read yet that pass the host filter stand in the Archive below. */
  const showNothing = () =>
    !!props.sessions && filteredTotal() > 0 && hits().length === 0 && !(archivedLeftOut() > 0 && personFilter() === null && !topHides());
  const clear = () => {
    setQuery("");
    search.focus();
  };
  /** Escape on an empty field: leave it for the list without moving it — the open session's row if it is on screen,
      else the first row on screen; with no row on screen the field just lets go of the focus. */
  const leaveSearch = () => {
    const list = aside.querySelector<HTMLElement>(".sidebar-list");
    const row = list ? rowOnScreen(list) : null;
    if (row) row.focus({ preventScroll: true });
    else search.blur();
  };


  /** A region count on the spine: open the pane and bring that region into view. The Archive is
      scrolled to, never forced open — its open state is the user's stored choice. */
  const expandToRegion = (find: () => HTMLElement | null | undefined, focus: (el: HTMLElement) => HTMLElement | null | undefined) => {
    setCollapsed(false, false);
    queueMicrotask(() => {
      const el = find();
      el?.scrollIntoView({ block: "start" });
      // The pressed item is gone with the spine: focus goes into the region, else to the toggle.
      const target = el ? focus(el) : null;
      if (target) target.focus({ preventScroll: true });
      else collapseToggle?.focus();
    });
  };
  const expandLabel = () => `Expand sessions pane${listTop.active() ? `. ${FILTER_ON}` : ""}`;
  const archiveDoorLabel = () => {
    const n = archiveCount();
    return n === null ? "Archive" : `Archive · ${sessionsWord(n)}`;
  };
  const needsYouDoorLabel = () => `Needs you · ${sessionsWord(needsYouCount())}${needsYouLine() ? `, ${needsYouLine()!.toLowerCase()}` : ""}`;
  /** The Organizations door: its sessions, and who is waiting, so nothing waits unseen behind the spine. */
  const orgsDoorLabel = () => {
    const k = orgWaitingCount();
    return `Organizations · ${sessionsWord(orgRowCount())}${k > 0 ? ` · ${k} waiting on you` : ""}${orgLine() ? `, ${orgLine()!.toLowerCase()}` : ""}`;
  };
  const tuiSentence = () => `${liveCount()} ${liveCount() === 1 ? "session" : "sessions"} open in a TUI`;

  /**
   * The spine's Overseer door, with the count of Overseer messages you haven't read: the bare eye
   * with the corner pill (the toolbar has the split button, below). Its name and tooltip carry the words.
   * Who needs you is the Needs you region's to say, not the eye's. Alt+O does the same (App).
   */
  const OverseerButton = (p: { class: string }) => {
    // The Overseer's own messages, so it shows whatever the proactivity; moot while it is open.
    const unread = () => (props.overseerOpen ? 0 : (props.overseer?.unread ?? 0));
    const label = () => overseerButtonLabel(unread());
    return (
      <a
        class={`button button-icon overseer-entry ${p.class}`}
        href={OVERSEER_HASH}
        aria-current={props.overseerOpen ? "page" : undefined}
        aria-label={label()}
        title={withKey(label(), "overseer.open")}
      >
        <Icon name="eye" />
        <Show when={unread() > 0}>
          <span class="overseer-entry-count text-num" aria-hidden="true">
            {unread() > 99 ? "99+" : unread()}
          </span>
        </Show>
      </a>
    );
  };

  /**
   * The toolbar's Overseer split button (§app.overseer/entry-button): the eye, the word and the
   * unread pill link to the Overseer; ▾, once a project overseer has started, lists them. The list
   * reads every listed session and this host's project list (lib/overseer-menu), never the hits.
   */
  const ovMenu = createMemo(() => overseerMenu(all(), projectList()?.projects, { selected: props.selected, busy: sessionBusy }));
  const OverseerSplit = () => {
    const unread = () => (props.overseerOpen ? 0 : (props.overseer?.unread ?? 0));
    const label = () => overseerButtonLabel(unread());
    const menuLabel = () => overseerMenuLabel(ovMenu());
    return (
      <div class="button-split overseer-split">
        <a class="button overseer-entry" href={OVERSEER_HASH} aria-current={props.overseerOpen ? "page" : undefined} aria-label={label()} title={withKey(label(), "overseer.open")}>
          <Icon name="eye" />
          <span>Overseer</span>
          <Show when={unread() > 0}>
            <span class="overseer-entry-count text-num" aria-hidden="true">
              {unread() > 99 ? "99+" : unread()}
            </span>
          </Show>
        </a>
        <Show when={hasOverseerRows(ovMenu())}>
          <ActionMenu
            label={menuLabel()}
            title={menuLabel()}
            icon="chevron-down"
            ghost={false}
            class="overseer-split-menu"
            panelClass="overseer-menu"
            menuName="Project overseers"
            contain
            returnFocus
            span={() => aside}
            badge={
              <Show when={overseerMenuDot(ovMenu())}>
                <span class="overseer-split-dot" aria-hidden="true" />
              </Show>
            }
          >
            {(menu) => (
              <>
                <p class="popover-label" aria-hidden="true">
                  Project overseers
                </p>
                <For each={ovMenu().rows}>
                  {(r) => (
                    <menu.Item
                      label={r.name}
                      description={r.org ? `In ${r.org}` : undefined}
                      aria={rowLabel(r)}
                      title={rowLabel(r)}
                      checked={r.current}
                      end={rowEnd(r).words}
                      endBadge={
                        rowEnd(r).pill ? (
                          <span class="overseer-entry-count text-num" aria-hidden="true">
                            {rowEnd(r).pill}
                          </span>
                        ) : undefined
                      }
                      href={projectSessionHref(r.projectId, r.path)}
                    />
                  )}
                </For>
                <div class="popover-sep" role="separator" />
                <menu.Item label="All Projects" aria="All Projects" href={PROJECTS_HREF} />
              </>
            )}
          </ActionMenu>
        </Show>
      </div>
    );
  };
  /** Focus widens the field over the whole line, and a query keeps it there until cleared. */
  const [searchFocused, setSearchFocused] = createSignal(false);
  const searchWide = () => searchFocused() || query() !== "";

  /** The session filter: on the toolbar line's left, the whole line while focused or holding a query. */
  const SearchField = () => (
    <div class="search">
      <Icon name="search" />
      <input
        ref={search}
        class="input"
        id="session-search"
        type="search"
        placeholder="Title, folder, or tag"
        title={withKey("Search sessions", "sidebar.search")}
        aria-describedby="session-count"
        autocomplete="off"
        spellcheck={false}
        value={query()}
        onFocus={() => setSearchFocused(true)}
        onBlur={() => setSearchFocused(false)}
        onInput={(e) => setQuery(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          if (query()) setQuery("");
          else leaveSearch();
        }}
      />
      <Show when={query()}>
        <button type="button" class="button button-icon" title="Clear Search" aria-label="Clear Search" onClick={clear}>
          <Icon name="close" small />
        </button>
      </Show>
    </div>
  );
  /** Never printed: the field's description and the polite live count. */
  const SearchCount = () => (
    <p class="search-count visually-hidden" id="session-count" aria-live="polite">
      <Show when={props.sessions}>
        <Show
          when={topHides()}
          fallback={
            <Show when={query().trim() || hostFilter() !== null || personFilter() !== null} fallback={`${sessionTotal()} sessions`}>
              {/* With a person chosen nobody knows whose the archived rows not read yet are: they are in neither number. */}
              <Show when={personFilter() !== null} fallback={`${hits().length + archivedLeftOut()} of ${sessionTotal()} sessions`}>
                {hits().length} of {filteredTotal()} sessions
              </Show>
            </Show>
          }
        >
          {spokenCount(hits().length, topFacts())}
        </Show>
      </Show>
    </p>
  );
  /** The foot's rows, as §app.insights/sidebar-foot draws them: the host filter (mesh only), the
      Usage glance with its monitor button, and Agents with its Settings gear. On the
      desktop they sit in `.sidebar-foot`; on a phone the foot bar's sheet holds them, verbatim. */
  const FootRows = () => (
    <>
      {/* Only with the mesh on and a peer: one host's sessions, or All, and the mesh details. */}
      <Show when={hostFilterShown()}>
        <MeshHostMenu value={hostFilter()} onChange={chooseHostFilter} />
      </Show>
      {/* Only while an extension declares people (lib/list-place), and not while it stands at the top of the list
          (lib/list-top): one person's chats, or Everyone. */}
      <Show when={!listTop.peopleAtTop() && listPlace.declaration()}>{(d) => <PersonMenu declaration={d()} value={personFilter()} onChange={listPlace.choosePerson} />}</Show>
      {/* The monitor button takes the gear's exact markup, so the two stack in one column. */}
      <div class="sidebar-foot-row">
        <a
          class="list-row list-row-interactive insights-row sidebar-foot-link"
          href={usageHref()}
          aria-current={props.insightsPage === "usage" ? "page" : undefined}
          title={glanceText() || undefined}
          aria-label={glanceName() || undefined}
        >
          <Icon name="usage-coin" />
          <span class="insights-row-text" classList={{ "usage-glance": glance().length > 0 }}>
            <UsageGlance parts={glance()} />
          </span>
        </a>
        <button type="button" class="button button-icon sidebar-settings" title="Resource monitor" aria-label="Resource monitor" onClick={() => openMonitor()}>
          <Icon name="activity" small />
        </button>
      </div>
      <AgentsFootRow />
    </>
  );

  /**
   * The foot's Agents row and its Settings gear (§app.insights/sidebar-foot), and the chart's scrub
   * (§app.insights/velocity-scrub): a mouse hovering the chart, or a thumb or pen holding the row
   * 500ms and then dragging, picks one column; the chart marks it and a card above the pointer
   * reads that minute out. Each mount (the desktop foot, the phone sheet) keeps its own.
   */
  const AgentsFootRow = () => {
    let link: HTMLAnchorElement | undefined;
    let chartBox: HTMLSpanElement | undefined;
    const COLUMNS = VELOCITY_SLOTS / 2;
    /** The picked column and the pointer that picked it. */
    const [pick, setPick] = createSignal<{ index: number; x: number; y: number; touch: boolean } | null>(null);
    /** A mouse is over the chart while it can scrub: the row's `title` steps aside for the card. */
    const [mouseIn, setMouseIn] = createSignal(false);
    /** Escape hid the mouse's card: it stays hidden until the pointer leaves the chart. */
    let escaped = false;
    const pickAt = (x: number, y: number, touch: boolean) => {
      const svg = chartBox?.querySelector<SVGSVGElement>("svg.velocity-chart");
      if (!svg || velocity().state === "unknown") return setPick(null);
      const r = svg.getBoundingClientRect();
      const index = columnAtX(x - r.left, r.width / COLUMNS, COLUMNS);
      setPick(index === null ? null : { index, x, y, touch });
    };
    /** Re-read on every frame and every 30 s tick: the pointer keeps its column, the minute moves. */
    const reading = createMemo(() => {
      const p = pick();
      return p ? velocityColumnAt(velocity(), 2, p.index) : null;
    });
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      escaped = true;
      setPick(null);
    };
    createEffect(() => {
      if (!mouseIn()) return;
      addEventListener("keydown", onEscape);
      onCleanup(() => removeEventListener("keydown", onEscape));
    });

    // A thumb or a pen: hold still 500ms, then drag (the session rows' hold). Before the hold a
    // move is a scroll and a tap a tap; after it the row keeps the pointer, the sheet holds still,
    // and the click and context menu the hold leaves behind are swallowed.
    let pointerId = -1;
    let last = { x: 0, y: 0 };
    const hold = createHoldGesture({
      onHold: () => {
        navigator.vibrate?.(10);
        try {
          link?.setPointerCapture(pointerId);
        } catch {
          // The pointer is already gone: the release that follows ends it.
        }
        pickAt(last.x, last.y, true);
      },
    });
    const endTouch = (cancelled: boolean) => {
      if (cancelled) hold.cancel();
      else hold.finish();
      watchHold(false);
      if (pick()?.touch) setPick(null);
    };
    const moveOwn = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      last = { x: e.clientX, y: e.clientY };
      if (hold.held()) pickAt(e.clientX, e.clientY, true);
      else hold.move(last);
    };
    const upOwn = (e: PointerEvent) => e.pointerId === pointerId && endTouch(false);
    const cancelOwn = (e: PointerEvent) => e.pointerId === pointerId && endTouch(true);
    /** A scroll before the hold means the press was a scroll; after it nothing scrolls. */
    const onScroll = () => !hold.held() && endTouch(true);
    const onBlur = () => endTouch(true);
    const watchHold = (on: boolean) => {
      const f = on ? addEventListener : removeEventListener;
      f("pointermove", moveOwn as EventListener, true);
      f("pointerup", upOwn as EventListener, true);
      f("pointercancel", cancelOwn as EventListener, true);
      f("scroll", onScroll, true);
      f("blur", onBlur);
    };
    /** Non-passive, and on the row from the start: a listener added mid-touch may not be asked. */
    const holdStill = (e: TouchEvent) => {
      if (e.cancelable && hold.held()) e.preventDefault();
    };
    onMount(() => link?.addEventListener("touchmove", holdStill, { passive: false }));
    onCleanup(() => {
      link?.removeEventListener("touchmove", holdStill);
      endTouch(true);
    });

    return (
      <div class="sidebar-foot-row">
        <a
          ref={link}
          class="list-row list-row-interactive insights-row sidebar-foot-link sidebar-foot-link-tall agents-link"
          href={agentsHref()}
          aria-current={props.insightsPage === "agents" ? "page" : undefined}
          title={mouseIn() ? undefined : agentsLabel()}
          aria-label={agentsLabel()}
          onPointerDown={(e) => {
            if (e.pointerType === "mouse") return;
            pointerId = e.pointerId;
            last = { x: e.clientX, y: e.clientY };
            hold.start(last);
            watchHold(true);
          }}
          // Capture moving from the touched child to the row is the hold taking it, not a loss.
          onLostPointerCapture={(e) => e.target === link && hold.held() && endTouch(true)}
          onClick={(e) => hold.suppressed() && e.preventDefault()}
          onContextMenu={(e) => hold.suppressed() && e.preventDefault()}
        >
          <Icon name="agents-working" />
          {/* Two lines (§app.insights/token-velocity): who is working and the 5-minute readout, then
              the 30-minute chart under them. The row's name says it all in words. */}
          <span class="agents-ticker">
            <span class="agents-line">
              <span class="insights-row-text">
                <AgentsGlance view={work()} />
              </span>
              <span class="agents-readout" aria-hidden="true">
                <b class="text-num">{velocity().readout}</b> <span>tok/min</span>
              </span>
            </span>
            <span
              ref={chartBox}
              class="agents-chart"
              aria-hidden="true"
              onPointerMove={(e) => {
                if (e.pointerType !== "mouse") return;
                setMouseIn(velocity().state !== "unknown");
                if (!escaped) pickAt(e.clientX, e.clientY, false);
              }}
              onPointerLeave={(e) => {
                if (e.pointerType !== "mouse") return;
                escaped = false;
                setMouseIn(false);
                if (!pick()?.touch) setPick(null);
              }}
            >
              <VelocityChart view={velocity()} group={2} height={18} scrub={reading() ? pick()!.index : null} />
              <span>30m</span>
            </span>
          </span>
        </a>
        <button
          type="button"
          class="button button-icon sidebar-settings"
          title={withKey(settingsLabel(), "settings.open")}
          aria-label={settingsLabel()}
          onClick={() => props.onOpenSettings()}
        >
          <Icon name="settings" small />
          <Show when={settingsNeedsLook()}>
            <span class="update-dot" aria-hidden="true" />
          </Show>
        </button>
        <Show when={reading()}>
          {(r) => <VelocityScrubCard reading={r()} x={pick()?.x ?? 0} y={pick()?.y ?? 0} touch={pick()?.touch ?? false} />}
        </Show>
      </div>
    );
  };

  /**
   * Folded (<768): the foot as one 44px bar under the list (§app.insights/sidebar-foot-phone) —
   * the mesh's connected count (while the mesh is on), the working count (the agents icon and the
   * Agents row's own figure), the load average, and every provider's usage cap as the glance shows it. Tapping the bar opens the
   * rows as a bottom sheet, verbatim. Focus leaves and returns with the sheet (trapFocus).
   */
  const PhoneFoot = () => {
    const [sheetOpen, setSheetOpen] = createSignal(false);
    const close = () => setSheetOpen(false);
    /** The bar's accessible name: the facts in words, then what the tap does. */
    const barName = () => {
      const facts: string[] = [];
      if (hostFilterShown()) {
        const c = connectedCount(meshPeers());
        facts.push(`${c.up} of ${c.total} hosts connected`);
      }
      facts.push(workSentence().replace(/\.$/, ""));
      const caps = glance().flatMap((p) => [p.full, ...(p.others ?? [])]);
      if (caps.length) facts.push(caps.join(". "));
      return `${facts.join(". ")}. Open hosts, usage and agents.`;
    };
    return (
      <>
        {/* The landing bar's own strip, directly above the foot bar, only while it has something to show. */}
        <Show when={landing()}>{(m) => <LandingStrip model={m()} />}</Show>
        <button
          type="button"
          class="sidebar-footbar"
          aria-haspopup="dialog"
          aria-expanded={sheetOpen()}
          aria-label={barName()}
          onClick={() => setSheetOpen(true)}
        >
          <Show when={hostFilterShown()}>
            <span class="sidebar-footbar-seg">
              <span class="text-num">{connectedCount(meshPeers()).up}/{connectedCount(meshPeers()).total}</span>
            </span>
          </Show>
          <span class="sidebar-footbar-seg">
            <Icon name="agents-working" small />
            <span class="text-num">{work().figure}</span>
          </span>
          <span class="sidebar-footbar-seg sidebar-footbar-velocity">
            <span class="agents-readout">
              <b class="text-num">{velocity().readout}</b> <span>/min</span>
            </span>
            <VelocityChart view={velocity()} group={4} width={60} height={16} />
          </span>
          {/* Every provider the glance would show, in its order (at most the five): never one
              invented number, and the line never wraps — what can't fit clips, like the glance. */}
          <For each={glance()}>
            {(p) => (
              <span
                class="sidebar-footbar-seg sidebar-footbar-cap"
                classList={{ "sidebar-footbar-cap-high": p.high && !p.stale, "sidebar-footbar-cap-stale": p.stale || p.pending === true }}
              >
                <span class="sidebar-footbar-tag">{p.abbr}</span> <GlanceFigure p={p} />
              </span>
            )}
          </For>
        </button>
        <Show when={sheetOpen()}>
          <Portal>
            <div class="scrim" onClick={close} />
            <div
              class="modal sidebar-foot-sheet"
              role="dialog"
              aria-modal="true"
              aria-label="Hosts, usage and agents"
              ref={(el) => trapFocus(el)}
              onKeyDown={(e) => {
                if (e.key === "Escape") close();
              }}
            >
              <div class="sheet-grip" aria-hidden="true" />
              <FootRows />
            </div>
          </Portal>
        </Show>
      </>
    );
  };

  /**
   * The collapsed pane: one 44px item per action the expanded pane offers, reading the same memos,
   * so a count can't disagree with the list it stands for. Wordless, so every item carries its
   * sentence as a title and an accessible name.
   */
  const Spine = () => {
    let tiles!: HTMLElement;
    // The open session's tile, if it is among the recent ones, starts in view.
    onMount(() => tiles.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "nearest" }));
    return (
      <div class="spine">
        <div class="spine-head">
          <button
            ref={expandToggle}
            type="button"
            class="button button-icon spine-item"
            aria-expanded="false"
            title={withKey(expandLabel(), "sidebar.toggle")}
            aria-label={expandLabel()}
            onClick={() => setCollapsed(false)}
          >
            <Icon name="panel-expand" />
            <Show when={listTop.active()}>
              <span class="update-dot" aria-hidden="true" />
            </Show>
          </button>
          <button type="button" class="button button-icon spine-item" title={withKey("New Session", "session.new")} aria-label="New Session" aria-keyshortcuts={keyAria("session.new")} onClick={() => props.onNew()}>
            <Icon name="plus" />
          </button>
          <button type="button" class="button button-icon spine-item" title={withKey("Search sessions", "sidebar.search")} aria-label="Search sessions" onClick={expandToSearch}>
            <Icon name="search" />
          </button>
          <OverseerButton class="spine-item" />
        </div>

        <nav ref={tiles} class="spine-tiles pane" aria-label="Recent sessions">
          <For each={recent()}>
            {(s) => {
              const label = () => tileLabel(s);
              const dot = () => tileDot(s);
              return (
                <a
                  class="spine-tile"
                  href={sessionHref(s.path)}
                  aria-current={props.selected === s.path ? "page" : undefined}
                  title={label()}
                  aria-label={label()}
                >
                  <Show when={monogram(s.title)} fallback={<Icon name="chat" />}>
                    {(m) => (
                      <span class="spine-monogram" aria-hidden="true">
                        {m()}
                      </span>
                    )}
                  </Show>
                  <Show when={dot()}>{(d) => <span class={`spine-dot spine-dot-${d()}`} aria-hidden="true" />}</Show>
                </a>
              );
            }}
          </For>
        </nav>

        {/* Each count is a door into its region, so a 0 is no door at all: the section it would
            scroll to is not on screen. Both at 0, the box goes with them — an empty one would
            still draw its divider. */}
        <Show when={showNeedsYou() || showTop() || showOrgs() || showArchive()}>
          <div class="spine-regions">
            <Show when={showNeedsYou()}>
              <button
                type="button"
                class="button button-icon spine-item spine-region"
                title={needsYouDoorLabel()}
                aria-label={needsYouDoorLabel()}
                onClick={() =>
                  expandToRegion(
                    () => aside.querySelector<HTMLElement>(".sidebar-needs-you > summary"),
                    (el) => el,
                  )
                }
              >
                <Icon name="alert-circle" />
                <span class="spine-count text-num">{needsYouCount()}</span>
              </button>
            </Show>
            <Show when={showTop()}>
              <button
                type="button"
                class="button button-icon spine-item spine-region"
                title={`Folders · ${foldersWord(topGroups().length)}`}
                aria-label={`Folders · ${foldersWord(topGroups().length)}`}
                onClick={() =>
                  expandToRegion(
                    () => aside.querySelector<HTMLElement>(".sidebar-folders > summary"),
                    (el) => el,
                  )
                }
              >
                <Icon name="chat" />
                <span class="spine-count text-num">{topGroups().length}</span>
              </button>
            </Show>
            <Show when={showOrgs()}>
              <button
                type="button"
                class="button button-icon spine-item spine-region"
                title={orgsDoorLabel()}
                aria-label={orgsDoorLabel()}
                onClick={() =>
                  expandToRegion(
                    () => document.getElementById("r-orgs")?.closest("summary"),
                    (el) => el,
                  )
                }
              >
                <Icon name="building" />
                <span class="spine-count text-num">{orgRowCount()}</span>
                <Show when={orgWaitingCount() + orgOutside() > 0}>
                  <span class="spine-dot spine-dot-warn" aria-hidden="true" />
                </Show>
              </button>
            </Show>
            <Show when={showArchive()}>
              <button
                type="button"
                class="button button-icon spine-item spine-region"
                title={archiveDoorLabel()}
                aria-label={archiveDoorLabel()}
                onClick={() =>
                  expandToRegion(
                    () => aside.querySelector<HTMLElement>(".sidebar-archive > summary"),
                    (el) => el,
                  )
                }
              >
                <Icon name="archive" />
                <span class="spine-count text-num">{archiveCount()}</span>
              </button>
            </Show>
          </div>
        </Show>

        {/* Status, not navigation: each says its sentence as a toast, and never opens the pane. */}
        <Show when={work().showTally || liveCount() > 0}>
          <div class="spine-stats">
            <Show when={work().showTally}>
              <button
                type="button"
                class="button button-icon spine-item spine-stat"
                title={workSentence()}
                aria-label={workSentence()}
                onClick={() => toast(workSentence())}
              >
                <Icon name="agents-working" />
                <span class="spine-count text-num">{work().figure}</span>
              </button>
            </Show>
            <Show when={liveCount() > 0}>
              <button type="button" class="button button-icon spine-item spine-stat" title={tuiSentence()} aria-label={tuiSentence()} onClick={() => toast(tuiSentence())}>
                <Icon name="terminal" />
                <span class="spine-count text-num">{liveCount()}</span>
              </button>
            </Show>
          </div>
        </Show>

        <div class="spine-foot">
          <Show when={landing()}>{(m) => <LandingSpineButton model={m()} class="spine-item" />}</Show>
          <a
            class="button button-icon spine-item"
            href={usageHref()}
            aria-current={props.insightsPage === "usage" ? "page" : undefined}
            title={glanceText() || "Usage"}
            aria-label={glanceName() || "Usage"}
          >
            <Icon name="usage-coin" />
          </a>
          <button type="button" class="button button-icon spine-item" title="Resource monitor" aria-label="Resource monitor" onClick={() => openMonitor()}>
            <Icon name="activity" />
          </button>
          <a
            class="button button-icon spine-item"
            href={agentsHref()}
            aria-current={props.insightsPage === "agents" ? "page" : undefined}
            title={agentsLabel()}
            aria-label={agentsLabel()}
          >
            <Icon name="agents-working" />
          </a>
          <button type="button" class="button button-icon spine-item" title={withKey(settingsLabel(), "settings.open")} aria-label={settingsLabel()} onClick={() => props.onOpenSettings()}>
            <Icon name="settings" />
            <Show when={settingsNeedsLook()}>
              <span class="update-dot" aria-hidden="true" />
            </Show>
          </button>
        </div>
      </div>
    );
  };

  /** A region's "5 more outside this filter": pressing it is Show All. */
  const OutsideButton = (p: { line: string }) => (
    <button type="button" class="list-top-outside" title="Show All" onClick={() => listTop.showAll()}>
      {p.line}
    </button>
  );

  /** The session list's whole body, inside its scroll box (drawn under the owner context while a declaration exists). */
  const ListBody = () => (
    <>
          {/* A host that keeps its sessions from this one has no rows here (§mesh.peers/grants). */}
          <Show when={hiddenHost()}>{(h) => <p class="sidebar-region-note">Hidden by {hostLabel(h())}.</p>}</Show>
          {/* The chats folder missing: said, never a list that only looks short (§app.chat-homes/chats-folder). */}
          <ChatsFolderMissing />
          <Show when={props.error}>
            {(err) => (
              <div class="transcript-banner">
                <Banner
                  tone="error"
                  title="Couldn't read your sessions."
                  body={
                    <Show
                      when={!err().timedOut}
                      fallback={
                        <>
                          The server didn't answer in time. Check it's running, then retry. <span class="text-muted">({err().message})</span>
                        </>
                      }
                    >
                      Nothing in <code>~/.pi/agent/sessions</code> or your chats folder was changed. Check the server is running, then retry. <span class="text-muted">({err().message})</span>
                    </Show>
                  }
                  action={
                    <button type="button" class="button button-sm" onClick={() => props.onRefresh()}>
                      Retry
                    </button>
                  }
                />
              </div>
            )}
          </Show>

          <Show when={props.sessions === undefined && props.loading && showSkeleton()}>
            {/* A slow link: past a few seconds the placeholder rows give way to what is happening, with its live fact. */}
            <Show
              when={props.slow}
              fallback={
                <div class="stack-2">
                  <For each={[1, 2, 3, 4, 5, 6]}>{() => <div class="skeleton skeleton-row" />}</For>
                </div>
              }
            >
              <div class="empty sidebar-still-loading" role="status">
                <p class="empty-title">Still loading…</p>
                <p class="empty-body">{stillLoadingDetail(props.loadedBytes ?? 0)}</p>
              </div>
            </Show>
          </Show>

          <Show when={isEmpty() && !folderMissing(chatsFolderInfo())}>
            <div class="empty">
              <p class="empty-title">
                <Show when={sessionsDir()} fallback="0 sessions yet.">
                  {(dir) => (
                    <>
                      0 sessions in <code>{dir()}</code>
                      <Show when={homesDir()}>
                        {(homes) => (
                          <>
                            {" or "}
                            <code>{homes()}</code>
                          </>
                        )}
                      </Show>
                      .
                    </>
                  )}
                </Show>
              </p>
              <p class="empty-body">
                Start one here, or run <code>pi</code> in a terminal. It'll show up in this list.
              </p>
              <button type="button" class="button empty-action" onClick={() => props.onNew()}>
                New Session
              </button>
            </div>
          </Show>

          <Show when={showNothing()}>
            <div class="empty">
              <p class="empty-title">{nothing().title}</p>
              <Show when={nothing().body}>
                <p class="empty-body">{nothing().body}</p>
              </Show>
              <Show when={nothing().action}>
                {(act) => (
                  <button type="button" class="button empty-action" onClick={() => (act() === "show-all" ? listTop.showAll() : clear())}>
                    {act() === "show-all" ? "Show All" : "Clear Search"}
                  </button>
                )}
              </Show>
            </div>
          </Show>

          {/* Needs you, first in the list: the sessions blocked on you, from the attention digest.
              A shortcut like Recent below it — every row is still where it lives — and flat for the
              same reason. Collapsed by default; an open holds for the tab (lib/needs-you). */}
          <Show when={showNeedsYou()}>
            <details class="sidebar-region sidebar-needs-you" aria-labelledby="r-needs-you" open={needsYouRegionOpen()} onToggle={onNeedsYouToggle}>
              {/* The Groups head's pattern: the <summary> toggles, the <h2> is what the outline reads. */}
              <summary class="sidebar-needs-you-summary">
                <h2 class="sidebar-region-head" id="r-needs-you" title={needsYouTitle(needsYou().length, needsYouProject().filter((i) => i.kind !== "whatsapp-down" && !isReleaseItem(i)).length, needsYouProject().some((i) => i.kind === "whatsapp-down"), needsYouProject().filter(isReleaseItem).length)}>
                  <Icon name="chevron-right" small class="icon-twist" />
                  Needs you <span class="sidebar-region-count">· {needsYouCount()}</span>
                </h2>
              </summary>
              <ul class="list">
                {/* Keyed by path (lib/for-key): a row is updated in place, never remounted, by a refresh. */}
                <ForKey each={needsYouHard()} by={(r) => r.session.path}>
                  {(r) => <NeedsYouChatRow row={needsChatRow(r())} review={r()} offer label={needsLabels().get(r().session.path)} current={props.selected === r().session.path} onDismiss={(b) => dismissRow(r(), b)} />}
                </ForKey>
                {/* An item of no session: a project's deploy or release, an owner's request, WhatsApp sending down. The row opens its page. */}
                <ForKey each={needsYouProject()} by={(x) => x.id}>
                  {(it) => <NeedsYouRowView row={needsItemRow(it())} label={needsLabels().get(it().id)} />}
                </ForKey>
              </ul>
              {/* The softer tier: guesses from the last reply (§app.overseer/attention-digest), under the blockers. */}
              <Show when={needsYouSoft().length > 0}>
                <p class="sidebar-region-note" id="r-needs-you-soft">
                  Maybe waiting on you
                </p>
                <ul class="list" aria-labelledby="r-needs-you-soft">
                  <ForKey each={needsYouSoft()} by={(r) => r.session.path}>
                    {(r) => <NeedsYouRowView row={needsChatRow(r())} label={needsLabels().get(r().session.path)} current={props.selected === r().session.path} onDismiss={(b) => dismissRow(r(), b)} />}
                  </ForKey>
                </ul>
              </Show>
              <Show when={needsYouCutNote()}>
                <p class="sidebar-region-note">Some sessions may not be listed: this list stops at the 30 most urgent items.</p>
              </Show>
            </details>
            {/* Outside the details: said with the region collapsed too. Pressing it shows them. */}
            <Show when={needsYouLine()}>{(line) => <OutsideButton line={line()} />}</Show>
          </Show>

          {/* Recent, above everything else: a flat list, no folder sections — with 5 rows a
              folder head per row would be the region. It is a shortcut, not a place a session lives,
              so every row appears again in Folders, its project's block or the Archive below, and the region carries
              no controls: the count is Settings › General's, and only its. */}
          <Show when={props.sessions && recent().length > 0}>
            <section class="sidebar-region sidebar-recent" aria-labelledby="r-recent">
              <h2 class="sidebar-region-head" id="r-recent" title={`The ${recent().length} sessions that moved last. Change how many in Settings, under General.`}>
                Recent <span class="sidebar-region-count">· {recent().length}</span>
              </h2>
              <ul class="list">
                <ForKey each={recent()} by={(s) => s.path}>
                  {(s) => <SessionRow session={s()} selected={props.selected} now={props.now} targets={targets()} />}
                </ForKey>
              </ul>
            </section>
          </Show>

          {/* The user's own groups, above every region: the same rows and folder
              groups as below, plus the two controls that make a group and name it. */}
          <Show when={groupsShown()}>
            <details class="sidebar-region sidebar-groups" aria-labelledby="r-groups" open={groupsRegionOpen()} onToggle={onGroupsRegionToggle}>
              {/* The heading stays a heading, and keeps its level (the folder-head pattern): the
                  <summary> is what toggles, the <h2> inside it is what the outline and
                  `aria-labelledby` read. The Archive's head is a bare <summary>; this region has to
                  keep its `r-groups` heading, which every region above and below it has too. */}
              <summary class="sidebar-groups-summary">
                <h2 class="sidebar-region-head" id="r-groups">
                  <Icon name="chevron-right" small class="icon-twist" />
                  Groups{" "}
                  <span class="sidebar-region-count">
                    · {searching() ? `${sections().length} of ${sessionGroups().length}` : sessionGroups().length}
                  </span>
                  {/* The region's one action, at the head's right end: the group picker, which
                      only opens workspaces. Groups are made where sessions are filed (the drop
                      overlay, Move into group, the Overseer). Its click
                      and keydown stop here, as the group head's `⋯` does, so a press is never
                      read as a press on the summary. */}
                  <button
                    type="button"
                    class="button button-icon button-ghost group-picker-open"
                    aria-haspopup="dialog"
                    aria-label="Open Groups"
                    aria-disabled={sessionGroups().length === 0 ? "true" : undefined}
                    title={sessionGroups().length === 0 ? NO_GROUPS_NOTE : "Open Groups"}
                    onClick={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      if (sessionGroups().length === 0) announce(NO_GROUPS_NOTE);
                      else setPickerOpen(true);
                    }}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    <Icon name="external" small />
                  </button>
                </h2>
              </summary>
              <Show when={!searching() && sessionGroups().length === 0}>
                <p class="sidebar-region-note">{NO_GROUPS_NOTE}</p>
              </Show>
              <ForKey each={sections().map((s) => s.group)} by={(g) => g.id}>
                {(group) => (
                  <GroupBlock group={group()} sessions={rowsOf(group().id)} selected={props.selected} now={props.now} targets={targets()} searching={searching()} outside={outsideOf(group().id)} onChanged={props.onRefresh} />
                )}
              </ForKey>
            </details>
          </Show>

          {/* Automations, under Groups (§app.session-list/automations): the sessions Sova's schedules run, a shortcut. */}
          <AutomationsShelf sessions={all()} passes={topRead()?.passes} searching={!!query().trim()} row={(s) => <SessionRow session={s()} selected={props.selected} now={props.now} targets={targets()} />} />

          {/* Projects, above Folders and Organizations (lib/project-region): the only place a standalone project's own sessions
              are listed, and the place of the sessions in its folder; each project's heading with its overseer's eye, then
              Sessions. */}
          <Show when={showProjects()}>
            <details class="sidebar-region sidebar-orgs sidebar-projects" aria-labelledby="r-projects" open={projectsOpen()} onToggle={onProjectsToggle}>
              <summary class="sidebar-orgs-summary">
                <h2 class="sidebar-region-head" id="r-projects" title="Your projects that no organization places: their overseers and coding sessions.">
                  <Icon name="chevron-right" small class="icon-twist" />
                  Projects <span class="sidebar-region-count">· {searching() ? `${projBlocks().length} of ${projTotal()}` : projBlocks().length}</span>
                  <Show when={!projectsOpen() && folderActive(projectHits(), localRunning())}>
                    <span class="session-group-active" title="An agent is working in one of these sessions">
                      <span class="session-rail-dot" />
                      <span class="visually-hidden">, an agent is working here</span>
                    </span>
                  </Show>
                  <a
                    class="button button-icon button-ghost org-link"
                    href={PROJECTS_HREF}
                    aria-label="Open the Projects page"
                    title="Open the Projects page"
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    <Icon name="arrow-right" small />
                  </a>
                </h2>
              </summary>
              <Show
                when={projBlocks().length}
                fallback={
                  <p class="sidebar-region-note">
                    No projects yet. Add one on the <a href={PROJECTS_HREF}>Projects page</a>.
                  </p>
                }
              >
                {/* Keyed by project id (lib/for-key): a refresh mints every block afresh, and each must stay the node it was. */}
                <ForKey each={projBlocks()} by={(b) => b.id}>
                  {(p) => {
                    // The id is the key, so it never changes for this block: everything else is read through `p()`.
                    const id = p().id;
                    const doneKey = `projects\n${id}\nbuilds`;
                    const rows = () => [...p().builds.active, ...p().builds.done];
                    const open = () => projectFoldOpen(id, rows());
                    const fold = () => `${open() ? "Hide" : "Show"} ${p().name}'s sessions`;
                    const hasRows = () => p().builds.active.length + p().builds.done.length > 0;
                    // Done can hold hundreds of a folder's finished sessions: its rows are built only once it opens.
                    const doneBuilt = builtOnceOpen(() => groupDoneOpen(doneKey, p().builds.done));
                    return (
                      <div class="org-project">
                        <div class="org-project-head">
                          <h4 class="list-group-label org-project-label" title={p().name}>
                            <Show when={hasRows()}>
                              <button
                                type="button"
                                class="button button-icon button-ghost project-fold"
                                aria-expanded={open()}
                                aria-controls={`proj-rows-${id}`}
                                aria-label={fold()}
                                title={fold()}
                                onClick={() => onProjectFold(id, rows())}
                              >
                                <Icon name="chevron-right" small class="icon-twist" />
                              </button>
                            </Show>
                            <a class="org-project-name project-region-link" href={projectHref(id)}>
                              <Icon name="folder" small class="org-project-icon" />
                              <bdi>{p().name}</bdi>
                            </a>
                            <span class="text-num">{projectOpenCount(p())}</span>
                          </h4>
                          <Show when={p().overseer}>{(po) => <OverseerEye session={po()} project={p().name} selected={props.selected} />}</Show>
                        </div>
                        <Show when={hasRows() && open()}>
                          <div class="project-rows" id={`proj-rows-${id}`}>
                            <Show when={p().builds.active.length > 0}>
                              <RowList rows={p().builds.active} />
                            </Show>
                            <Show when={p().builds.done.length > 0}>
                              <details class="archive-date org-done project-done" open={groupDoneOpen(doneKey, p().builds.done)} onToggle={(e) => onGroupDoneToggle(doneKey, p().builds.done, e)}>
                                <summary class="list-group-label archive-date-label project-done-label" title="Merged, or ended in a terminal.">
                                  <Icon name="chevron-right" small class="icon-twist" />
                                  <span class="archive-date-name">{p().builds.done.length} done</span>
                                </summary>
                                <Show when={doneBuilt()}>
                                  <RowList rows={p().builds.done} />
                                </Show>
                                <GuideLine name={`${p().builds.done.length} done`} />
                              </details>
                            </Show>
                          </div>
                          <GuideLine name={p().name} fold={() => onProjectFold(id, rows())} />
                        </Show>
                      </div>
                    );
                  }}
                </ForKey>
              </Show>
            </details>
          </Show>

          {/* Folders, the top region, right under Projects: open in a terminal or started here and not archived, but not
              what a project of this computer lists. Hidden when a search empties it; kept with a note when there's simply
              nothing in it. Open by default, a collapse remembered for the tab. */}
          <Show when={showTop()}>
            <details class="sidebar-region sidebar-folders" aria-labelledby="r-top" open={foldersOpen()} onToggle={onFoldersToggle}>
              {/* The Projects head's pattern: the <summary> toggles, the <h2> is what the outline reads. */}
              <summary class="sidebar-folders-summary">
                <h2 class="sidebar-region-head" id="r-top">
                  <Icon name="chevron-right" small class="icon-twist" />
                  Folders{" "}
                  <span class="sidebar-region-count">· {searching() ? `${topGroups().length} of ${folderTotal()}` : topGroups().length}</span>
                  <Show when={!foldersOpen() && folderActive(topHits(), localRunning())}>
                    <span class="session-group-active" title="An agent is working in one of these sessions">
                      <span class="session-rail-dot" />
                      <span class="visually-hidden">, an agent is working here</span>
                    </span>
                  </Show>
                  <NameSessionsButton section="t" rows={topHits()} onDone={props.onRefresh} />
                </h2>
              </summary>
              <Show when={topHits().length > 0} fallback={<p class="sidebar-region-note">{foldersFiltered() ? FOLDERS_FILTERED_NOTE : foldersEmptyNote({ archive: showArchive() && !archiveFiltered(), scratch: showScratch() })}</p>}>
                <GroupList groups={topGroups()} selected={props.selected} now={props.now} idPrefix="t" targets={targets()} searching={searching()} />
              </Show>
            </details>
          </Show>

          {/* Scratch, right under Folders (§app.session-list/scratch): the only place a scratch session is listed, one flat
              list, the most recently active first. Hidden with none; open by default, a collapse remembered for the tab.
              Delete All… on its head deletes every one that isn't working, after a confirm. */}
          <Show when={showScratch()}>
            <details class="sidebar-region sidebar-scratch" aria-labelledby="r-scratch" open={scratchOpen()} onToggle={onScratchToggle}>
              <summary class="sidebar-scratch-summary">
                <h2 class="sidebar-region-head" id="r-scratch">
                  <Icon name="chevron-right" small class="icon-twist" />
                  Scratch{" "}
                  <span class="sidebar-region-count">· {searching() ? `${scratchHits().length} of ${scratchTotal()}` : scratchHits().length}</span>
                  <Show when={!scratchOpen() && folderActive(scratchHits(), localRunning())}>
                    <span class="session-group-active" title="An agent is working in one of these sessions">
                      <span class="session-rail-dot" />
                      <span class="visually-hidden">, an agent is working here</span>
                    </span>
                  </Show>
                  {/* Every scratch session of this computer (the server's Delete All deletes its own), never only the hits: so
                      never offered while the filter at the top hides some. */}
                  <Show when={scratchLocal().length > 0 && !topHides()}>
                    <ScratchDeleteAll rows={scratchLocal()} />
                  </Show>
                </h2>
              </summary>
              <ul class="list">
                <ForKey each={scratchHits()} by={(s) => s.path}>
                  {(s) => <SessionRow session={s()} selected={props.selected} now={props.now} targets={targets()} />}
                </ForKey>
              </ul>
            </details>
          </Show>

          {/* Organizations, last before the Archive (lib/org-region): the only place an org's
              sessions are listed. Its own Needs you first, then org → project → rows, each project
              in groups, each with a collapsed Done tail. Open by default; a collapse holds for the tab. */}
          <Show when={showOrgs()}>
            <details class="sidebar-region sidebar-orgs" aria-labelledby="r-orgs" open={orgsOpen()} onToggle={onOrgsToggle}>
              <summary class="sidebar-orgs-summary">
                <h2
                  class="sidebar-region-head"
                  id="r-orgs"
                  title="Hand-offs, project overseers, and the coding sessions they started, by organization and project."
                >
                  <Icon name="chevron-right" small class="icon-twist" />
                  Organizations{" "}
                  <span class="sidebar-region-count">· {searching() ? `${orgRowCount()} of ${orgTotal()}` : orgRowCount()}</span>
                  {/* Nothing waits unseen: the warn dot and count stay on the head, open or shut. */}
                  <Show when={orgWaitingCount() > 0}>
                    <span class="chip chip-warn org-needs-chip" title={waitingTitle(orgWaitingCount())}>
                      <i class="chip-dot" />
                      <span class="text-num">{orgWaitingCount()}</span> waiting
                    </span>
                  </Show>
                  <Show when={!orgsOpen() && folderActive(orgHits(), localRunning())}>
                    <span class="session-group-active" title="An agent is working in one of these sessions">
                      <span class="session-rail-dot" />
                      <span class="visually-hidden">, an agent is working here</span>
                    </span>
                  </Show>
                  <NameSessionsButton section="o" rows={orgHits()} onDone={props.onRefresh} />
                </h2>
              </summary>
              <Show when={orgWaitingCount() > 0}>
                <section class="org-needs" aria-labelledby="r-orgs-needs">
                  <h3 class="list-group-label org-needs-label" id="r-orgs-needs" title={orgNeedsTitle(orgWaitingCount())}>
                    <span class="org-needs-dot" aria-hidden="true" />
                    Needs you
                    <span class="text-num">{orgWaitingCount()}</span>
                  </h3>
                  <ul class="list">
                    <ForKey each={orgNeedsYou()} by={(r) => r.session.path}>
                      {(r) => <NeedsYouChatRow row={orgChatRow(r())} review={r()} label={orgLabels().get(r().session.path)} current={props.selected === r().session.path} onDismiss={(b) => dismissRow(r(), b)} />}
                    </ForKey>
                    {/* A project's own item (a held act, a conflict to settle, a stakeholder to pick): no session, the row
                        opens the project page. A held act recounts its minutes, and Cancel stands beside the row's link. */}
                    <ForKey each={orgItems()} by={(x) => x.id}>
                      {(it) => (
                        <NeedsYouRowView row={needsItemRow(it())} label={orgLabels().get(it().id)}>
                          <Show when={it().held && heldProjectId(it()) ? { held: it().held!, projectId: heldProjectId(it())! } : null}>
                            {(h) => <CancelHeldButton projectId={h().projectId} holdId={h().held.id} what={h().held.what} />}
                          </Show>
                        </NeedsYouRowView>
                      )}
                    </ForKey>
                  </ul>
                </section>
              </Show>
              {/* Keyed by org id, its projects by project id (lib/for-key): a refresh mints every section afresh, and each must
                  stay the node it was, or the clicked row loses its focus and the list's scroll position moves. */}
              <ForKey each={orgs()} by={(x) => x.id}>
                {(o) => {
                  // The id is the key, so it never changes for this section: everything else is read through `o()`.
                  const oid = o().id;
                  const count = () => orgCount(o());
                  const waiting = () => waitingIn(orgRows(o()));
                  return (
                    <details class="group-section org-section" open={orgOpen(o())} onToggle={(e) => onOrgToggle(o(), e)}>
                      <summary class="list-group-label group-label org-label" title={orgTitle(o().name, count(), waiting())}>
                        <Icon name="chevron-right" small class="icon-twist" />
                        <span class="group-name">
                          <bdi>{o().name}</bdi>
                        </span>
                        <Show when={waiting() > 0}>
                          <span class="org-needs-dot" aria-hidden="true" />
                          <span class="visually-hidden">, {waiting()} waiting on you</span>
                        </Show>
                        <Show when={folderActive(orgRows(o()), localRunning())}>
                          <span class="session-group-active" title="An agent is working in one of these sessions">
                            <span class="session-rail-dot" />
                            <span class="visually-hidden">, an agent is working here</span>
                          </span>
                        </Show>
                        <span class="text-num">{count()}</span>
                        <a
                          class="button button-icon button-ghost org-link"
                          href={orgHref(oid)}
                          aria-label={`Open the ${o().name} page`}
                          title={`Open the ${o().name} page`}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          <Icon name="arrow-right" small />
                        </a>
                      </summary>
                      <ForKey each={o().projects} by={(x) => x.id}>
                        {(p) => {
                          const pid = p().id;
                          return (
                          <div class="org-project">
                            <div class="org-project-head">
                              <h4 class="list-group-label org-project-label" title={projectTitle(p())}>
                                {/* Its page is one click away; "Other" (no project) has no page. */}
                                <Show
                                  when={pid}
                                  fallback={
                                    <span class="org-project-name">
                                      <bdi>{p().name}</bdi>
                                    </span>
                                  }
                                >
                                  {(id) => (
                                    <a class="org-project-name project-region-link" href={projectHref(id())}>
                                      <Icon name="folder" small class="org-project-icon" />
                                      <bdi>{p().name}</bdi>
                                    </a>
                                  )}
                                </Show>
                                <span class="text-num">{projectCount(p())}</span>
                              </h4>
                              <Show when={p().overseer}>{(po) => <OverseerEye session={po()} project={p().name} selected={props.selected} />}</Show>
                            </div>
                            <ProjectGroup
                              key={`${oid}\n${pid}\nconversations`}
                              label="Conversations"
                              title="Gathering sessions and offers sent to people."
                              doneTitle="Done or closed, and the ones you archived."
                              states={[
                                { label: "Not started", rows: p().conversations.notStarted },
                                { label: "In progress", rows: p().conversations.inProgress },
                              ]}
                              done={p().conversations.done}
                            />
                            <ProjectGroup
                              key={`${oid}\n${pid}\nconflicts`}
                              label="Conflicts to settle"
                              title="Sessions asking someone to settle two decisions that disagree."
                              doneTitle="Done or closed, and the ones you archived."
                              states={[
                                { label: "Not started", rows: p().conflicts.notStarted },
                                { label: "In progress", rows: p().conflicts.inProgress },
                              ]}
                              done={p().conflicts.done}
                            />
                            <ProjectGroup
                              key={`${oid}\n${pid}\nbuilds`}
                              label="Sessions"
                              title="Coding sessions this project started, and the other sessions in its folder."
                              doneTitle="Merged, archived, or ended in a terminal."
                              states={[{ label: "", rows: p().builds.active }]}
                              done={p().builds.done}
                            />
                            <Show when={p().other.length > 0}>
                              <RowList rows={p().other} />
                            </Show>
                          </div>
                          );
                        }}
                      </ForKey>
                      <GuideLine name={o().name} />
                    </details>
                  );
                }}
              </ForKey>
            </details>
            <Show when={orgLine()}>{(line) => <OutsideButton line={line()} />}</Show>
          </Show>

          <Show when={showArchive()}>
            <details class="sidebar-region sidebar-archive" open={archiveOpen()} onToggle={onArchiveToggle}>
              <summary class="sidebar-region-head">
                <Icon name="chevron-right" small class="icon-twist" />
                <span>Archive</span>
                <span class="sidebar-region-count">
                  {archiveCount() === null ? "" : "· "}
                  {query().trim() ? `${archiveHits().length} of ${archiveTotal()}` : archiveCount()}
                </span>
                <NameSessionsButton section="a" rows={archiveHits()} onDone={props.onRefresh} />
              </summary>
              <ForKey each={archiveSections()} by={(d) => d.id}>
                {(d) => (
                  <details class="archive-date" open={dateOpen(d())} onToggle={(e) => onDateToggle(d(), e)}>
                    <summary class="list-group-label archive-date-label">
                      <Icon name="chevron-right" small class="icon-twist" />
                      <span class="archive-date-name">{d().label}</span>
                      <span class="text-num">{d().items.length}</span>
                    </summary>
                    <GroupList groups={d().groups} selected={props.selected} now={props.now} idPrefix={`a-${d().id}`} targets={targets()} searching={searching()} />
                    <GuideLine name={d().label} />
                  </details>
                )}
              </ForKey>
              <Show when={archiveFiltered()}>
                <p class="sidebar-region-note">{ARCHIVE_FILTERED_NOTE}</p>
              </Show>
              {/* Cleanup ignores the search and the filter at the top, so it's hidden while one filters the list. */}
              <Show when={!query().trim() && !topHides()}>
                <ArchiveCleanup sessions={ordinary()} selected={props.selected} onDeleted={() => props.onRefresh()} />
              </Show>
            </details>
          </Show>

    </>
  );
  // Expected from the first draw when this browser had one last time, so its arrival draws only the marks.
  const hasDeclaration = createMemo(() => listPlace.declaration() !== null || listPlace.expected());
  /** A row's owner and whether it is you, by the declaration (reactive: it changes with the declaration). */
  const ownerOfRow: OwnerOfRow = (s) => {
    const d = listPlace.declaration();
    const person = ownerOf(d, s, parentOf());
    return person ? { person, self: person.id === d!.self } : undefined;
  };

  /** Line 3's place: what extensions add to rows, asked per list (never per row), handed to every row. */
  const rowChips = useRowAdditions({ sessions: () => props.sessions });

  return (
    <RowPlaceContext.Provider value={rowChips}>
    <aside ref={aside} class="app-sidebar" aria-label="Sessions">
      {/* Collapsed, the pane's own body is not in the DOM at all — nothing hidden-but-readable. */}
      <Show when={!collapsed()} fallback={<Spine />}>
        <div class="sidebar-head">
          <BrandLink />
          {/* A phone's way to the overview (§app.shell/overview): wide, it is always beside the list. */}
          <Show when={!props.unfolded}>
            <button type="button" class="button button-icon button-ghost sidebar-overview" aria-label="Overview" title="Overview" onClick={openOverview}>
              <Icon name="grid" />
            </button>
          </Show>
          <span class="sidebar-spacer" />
          <button type="button" class="button" title={withKey("Start a new session", "session.new")} onClick={() => props.onNew()}>
            <Icon name="plus" />
            New Session
          </button>
          <Show when={props.unfolded}>
            <button
              ref={collapseToggle}
              type="button"
              class="button button-icon sidebar-spine-toggle"
              aria-expanded="true"
              title={withKey("Collapse sessions pane", "sidebar.toggle")}
              aria-label="Collapse sessions pane"
              onClick={() => setCollapsed(true)}
            >
              <Icon name="panel-collapse" />
            </button>
          </Show>
        </div>

        <div class="sidebar-search" role="search">
          <label class="visually-hidden" for="session-search">
            Search sessions
          </label>
          {/* One toolbar line at every width: the search field on the left, the Overseer split
              button on the right; focus or a query gives the field the whole line. The count stays
              in the DOM, visually hidden, as the field's description and the live count. */}
          <div class="sidebar-toolbar">
            <SearchCount />
            <SearchField />
            <Show when={!searchWide()}>
              <OverseerSplit />
            </Show>
          </div>
        </div>

        {/* What extensions put between the search and the list (lib/list-top): no node at all without one. */}
        <Show when={listTop.places().length > 0}>
          <Suspense>
            <ListTop
              top={listTop}
              counts={topCounts() ?? (() => null)}
              onPerson={listPlace.choosePerson}
              line={topLine()}
              onShowAll={listTop.showAll}
              listId="session-list"
            />
          </Suspense>
        </Show>

        {/* Only the user scrolls this list (lib/list-scroll-hold): the first row on screen holds still through every
            refresh and every section that opens or closes on its own. */}
        <nav ref={(el) => onCleanup(holdListScroll(el))} id={listTop.places().length > 0 ? "session-list" : undefined} class="sidebar-list pane" aria-label="Session list" aria-busy={props.sessions === undefined && props.loading ? "true" : undefined}>
          {/* The rows take an owner slot only while an extension declares people (lib/list-place): the
              list is drawn again once when one appears or goes, so without one no row does any of it. */}
          <RowCardScope.Provider value={true}>
            <Show when={hasDeclaration()} fallback={<ListBody />}>
              <OwnerContext.Provider value={ownerOfRow}>
                <ListBody />
              </OwnerContext.Provider>
            </Show>
          </RowCardScope.Provider>
        </nav>
        {/* Portalled too: the rows' details card, only while Settings → General's "Session details on hover" is on. */}
        <Show when={rowHoverCard()}>
          <RowHoverCard />
        </Show>
        {/* Portalled: the full-screen overlay a dragged row opens, and its New group dialog. */}
        <DropOverlay groups={sessionGroups()} counts={groupCounts()} onDrop={onOverlayDrop} onCreate={(d, name) => void createAndMove(d, name)} />
        {/* Portalled too: a session row's own menu (right-click, or a finger's hold let go in place). */}
        <SessionContextMenu
          rows={all()}
          counts={groupCounts()}
          onRefresh={props.onRefresh}
          onArchive={(d) => void archiveByDrag(d)}
          onUnarchive={(path, project) => void undoArchive(path, project)}
          onMove={(d, groupId) => void applyDrop(d, groupId).then((changed) => changed && props.onRefresh())}
          onNewGroup={openNewGroupFor}
        />
        {/* Portalled too: Open Groups' picker, the same shell with only the group tiles. */}
        <Show when={pickerOpen()}>
          <GroupPicker groups={sessionGroups()} counts={groupCounts()} onClose={() => setPickerOpen(false)} />
        </Show>

        {/* Unfolded: the foot's rows, always on screen. Folded: one 44px bar that opens them as a
            bottom sheet, verbatim (§app.insights/sidebar-foot-phone). */}
        <Show when={props.unfolded} fallback={<PhoneFoot />}>
          <div class="sidebar-foot">
            {/* Above the host filter row (mesh on), else above Usage; not drawn while nothing shows. */}
            <Show when={landing()}>{(m) => <LandingBarRow model={m()} />}</Show>
            <FootRows />
          </div>
        </Show>
      </Show>
    </aside>
    </RowPlaceContext.Provider>
  );
}
