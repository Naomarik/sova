import { CHECK_CHAT_REFUSAL } from "../../shared/quiet-chats";
import { fireworksModelName, providerWord } from "../../shared/fireworks";
import { archivedDropToast, archivedProjectOf, unarchivedProjectOf } from "../lib/drag-archive";
import { ANTIGRAVITY_COMPACT_REFUSAL, ANTIGRAVITY_REWIND_REASON, ANTIGRAVITY_SWITCH_REASON, ANTIGRAVITY_SWITCHED_OFF, ANTIGRAVITY_SWITCHED_OFF_KEPT, canSwitchModel, isAntigravityRef, modelCapabilities, modelLocked } from "../../shared/antigravity";
import { antigravityEnabled } from "../lib/antigravity-switch";
import { archiveSession } from "../lib/session-actions";
import { startBeside } from "../lib/scratch";
import { createPressTracker, notePress, refocusAfterSend, type SendPress } from "../lib/input-mode";
import { batch, createEffect, createMemo, createResource, createSignal, For, Match, on, onCleanup, Show, Switch, untrack, useContext, type JSX } from "solid-js";
import { sharingOffHere } from "../lib/public-links";
import { createStore, produce, reconcile, unwrap } from "solid-js/store";
import { Portal } from "solid-js/web";
import type {
  ChatClaudeLogin,
  ClaudeAccountsInfo,
  ChatServerMessage,
  OverseerQuickAction,
  SandboxInfo,
  ChatProfileInfo,
  ChatProfileState,
  SessionSummary,
  SlashCommand,
  TeamInfo,
  TranscriptItem,
  WorkerInfo,
} from "../../shared/protocol";
import { createTurnOwner, goTo } from "../lib/overseer";
import { batonComposerGate } from "../lib/baton-strip";
import { tuiOnlyCommand } from "../lib/slash";
import { keptAtHello, UnackedSends } from "../lib/unacked-sends";
import { commandOf, UnlistedSends } from "../lib/command-wait";
import { CardClicks, CLICK_NOT_DELIVERED, handBack, reopenCards, type Unsent } from "../lib/hand-back";
import { courier, Outbox, sendsOf, sendsOnTheWay, takeBackHere, type Frame } from "../lib/chat-outbox";
import { chatCourier } from "../lib/chat-courier";
import { OverseerThreadContext, QuickActions, scrollToCard } from "./OverseerCards";
import { createOfferControls, OfferContext, OfferTray } from "./OfferCard";
import { CardContext, createCardControls } from "../lib/card-controls";
import { cardPicksLabel, cardPicksMessage } from "../lib/card-picks";
import { createOutsideCardRows } from "../lib/outside-card-rows";
import { createHelperRefusalRows, holdEditMarks } from "../lib/edit-marks";
import { cardInfoRank } from "../lib/merge-queue-card";
import { createMergeCards } from "../lib/merge-cards";
import type { OfferCard } from "../../shared/session-offers";
import { SettingsCardContext } from "./settings-card-context";
import type { OverseerApprovals } from "./OverseerApprovalsPanel";
import { CARD_TOOL, type OverseerCard } from "../../shared/overseer-card";
import { cardFold, openCards } from "../lib/overseer";
import { CardJumpContext } from "../lib/card-refs";
import { AlignAnswerContext, type AlignAnswer } from "./AlignDocCard";
import { acceptAllMessage, choosePick, goAheadMessage, clearPicks, composeWithPicks, optionPick, pickCount, picksLabel, picksOf, prunePicks, samePicks } from "../lib/align-picks";
import { BatonStrip } from "./BatonStrip";
import { PairedLines } from "./PairedLines";
import { createLimits } from "../lib/mode-menu";
import { sandboxOffMissing, sandboxStateOf, type SandboxState } from "../lib/sandbox";
import { ApiError, createScratchSession, createSession, fetchPlaybooks, playbookRunsApi, approveSchedule, forkSession, getAlignTriage, getChatClaudeAccounts, getChatMode, getOverseerAutonomy, getSubagentProfiles, revokeOverseerPermit, revokeSchedule, setSandbox, setSessionArchived, wsUrl } from "../lib/api";
import { lockedStart } from "../lib/start-session-sova";
import { pollReads } from "../lib/request-gate";
import { adversarialReview, NO_REVIEWER, reviewRequestMessage } from "../lib/align-review";
import type { MemoryStatus, OverseerAutonomy, ScheduleInfo, V1EventFrame, V2EventFrame } from "../../shared/protocol";
import { memoryRowWords, memoryTurnWords } from "../lib/memory-ui";
import { LOGIN_UNCHANGED } from "../../shared/protocol";
import { contextStateFor, windowOf } from "../lib/context";
import {
  addPendingPrompt,
  applyEvent,
  BATON_SENT_EVENT,
  applyQueue,
  emptyLive,
  liveEventsOf,
  markDelivered,
  markQueued,
  markRemoved,
  newClientId,
  queuedText,
  runDetail,
  seedLive,
  liveInputCount,
  takeBackQueued,
  unsentRows,
  type LiveEvent,
  type LiveState,
  type LiveUserState,
} from "../lib/live";
import { appendItems } from "../lib/explain";
import { sendFrame } from "../lib/send-frame";
import { CHAT_HOLD_FULL_OTHER_TEXT, CHAT_HOLD_FULL_TEXT } from "../../shared/chat-frame";
import { ANSWER_TOO_BIG, frameTooBig, TOO_BIG_TO_SEND } from "../lib/frame-size";
import { codeFailure, codeView, type CodeControl, type CodeView } from "../lib/code-state";
import { isObj, str } from "../lib/message";
import { ensureModelPolicy, modelEnabled, modelOffLine, modelPolicy } from "../lib/model-policy";
import { HOST_MOVE_GRACE_MS, hostOf, mayBeHostMove, meshOn, recheckHost, sendingOff, sessionHrefOn, sessionViewKey } from "../lib/mesh";
import { cachedTranscript, cacheItems, cacheSpot, keptOlder, transcripts } from "../lib/transcript-cache";
import { inputsPending, knownInputs, knownWorkers, workersShown } from "../lib/known-before-mount";
import { composerSeen, knownComposer, listFetchedAt, rememberComposer, sameKnown } from "../lib/composer-known";
import { cwdFallbackView, openFailureView, type CwdFallbackInfo } from "../lib/open-failure";
import {
  closeRemoteStatus,
  isRemoteNotice,
  openRemoteStatus,
  REMOTE_CHECK_TEXT,
  REMOTE_COMMAND,
  REMOTE_RECONNECT_TEXT,
  REMOTE_STATUS_KEY,
  REMOTE_STATUS_TEXT,
  type RemoteControls,
  remoteStatusAsker,
  reportRemoteStatus,
  setRemoteControls,
} from "../lib/remote-status";
import { remotePlaceOf } from "../lib/remote-session";
import { createReconnectingSocket } from "../lib/socket";
import { backWords, EMPTY_FEED, feedOnFailure, feedOnHello, feedOnNote, feedOnOpen, feedOnRefused, feedOnReset, feedOnTurnStart, feedBanner, type ErrorFeed, type FeedSay } from "../lib/error-feed";
import { closeHandsBack, composerWait, errorHandsBack, FILE_READ_WAIT_MS, heldWhileAsleep, holdsSends, mayWake, slowStartReason, WAIT_START, WakeQueue, waitAtOpen, waitOnClose, waitOnHello, waitOnOpen, waitOnSleep, waitOnStatus, waitOnWake, waitReason, type ChatWait } from "../lib/chat-wait";
import { workingSplit } from "../lib/workers";
import { providerWait, watchProviderWaits } from "../lib/provider-waiting";
import { waitingSentence } from "../../shared/provider-limits";
import type { UploadResult } from "../../shared/protocol";
import {
  copyText,
  drafts,
  hideThinking,
  hideTools,
  rememberSend,
  sentHere,
  sessionContext,
  setDraftText,
  draftMessage,
  setLocalRunning,
  setLocalWorking,
  setSessionContext,
  toast,
} from "../lib/ui-state";
import { usePaneAnnounce, usePaneId, usePaneScope } from "../lib/pane-scope";
import { visibleCount } from "../lib/hidden-rows";
import { isChangeRow, isProfileRow, isLoginNoteRow } from "../lib/change-rows";
import { ProfilePicker } from "./ProfilePicker";
import { defaultNotAppliedLine } from "../lib/default-not-applied";
import { handBackText, type RewindControl, type RewindResult } from "../lib/inputs";
import type { RewindRefusal } from "../../shared/protocol";
import type { CardInfo } from "../../shared/transcript-cards";
import { COMPACT_IMAGES_REFUSAL, compactCommand } from "../../shared/compact";
import { COMPACT_STREAMING_REASON, COMPACTING_REASON, compactedAnnouncement } from "../lib/compact";
import {
  actionReason,
  actionsFor,
  COPIED,
  copyable,
  hasReplyText,
  lastReplyText,
  queueGoneEffect,
  queueRemoveRefusalText,
  type ActionState,
  SHARE_WAIT_REASON,
} from "../lib/message-actions";
import { shareHref } from "../lib/share-slice";
import { registerReplies } from "../commands/chat-acts";
import type { MessageActionItem } from "./MessageActions";
import { queueRemoveFrame, queueRowActions } from "../lib/queue-actions";
import { noteLinks } from "../lib/links-live";
import { followExtensionModes, projectPart } from "../lib/follow-extension-modes";
import { menuGroups, runMenuEntry, sameGroups, type MenuEntry } from "../lib/menu-place";
import { composerSession } from "../lib/plus-menu";
import { outsideCardRowId } from "../lib/transcript-placement";
import { waitingExtensionCards } from "../lib/waiting";
import { noteSavedRows, savesRow } from "../lib/saved-rows";
import { jumpToEntry, jumpWhenArrived, landExplainJump, transcriptRoot } from "../lib/jump";
import { ownInputTotal, keptBehind, newestOnly, newRows, readsFileAtOpen, withHave } from "../lib/older-rows";
import { createOlderRows } from "../lib/older-rows-view";
import { liveTourCalls } from "../lib/tour-rows";
import { liveDesignCalls } from "../lib/design-rows";
import { designEvent, isDesignEvent } from "../lib/design-store";
import { alignRowFromDetails, foldAlignRows, isOpenDoc, openCount, recommendedOption, type AlignEntry } from "../lib/align";
import { triageKey, triageOf } from "../lib/align-triage";
import { Composer, type ComposerReason } from "./Composer";
import { ShellCard } from "./ShellCard";
import { ShellDock } from "./ShellDock";
import { openCardOnArrival, PlaybookFloat, PlaybookInlineContext, PlaybookRunsContext, showPlaybookCard, type PlaybookChatNow, type PlaybookInlineHost } from "./PlaybookCard";
import { PlaybookInlineCard } from "./PlaybookInlineCard";
import { createPlaybookCardRows } from "../lib/playbook-card-rows";
import { isPlaybookRunEvent, playbookRunEvent, usePlaybookRuns } from "../lib/playbook-runs";
import { boardState } from "../lib/agents-board";
import { cardOpenedWords, chatHolding, chatNowOf, heldRows, inlineCards, isAligning, lastEntryId, NO_PLAYBOOKS_HERE, playbookRows, playbooksRunHere, withoutPlaybookRows, withPlaybookRows, type HeldBy } from "../lib/playbook-card";
import { socketReconnects } from "../lib/socket";
import type { PlaybookRunView } from "../../shared/playbook-run";
import { answersAtHello, cardOfRun, nextShellRuns, runShell, SHELL_DROPPED, shellAnswerOf, shellOffered, stopOnClose } from "../lib/shell-runs";
import { createShellBar } from "../lib/shell-bar";
import type { ShellAnswer, ShellControl } from "../lib/shell-mode";
import type { ShellRun } from "../../shared/protocol";
import { HostSendNotice } from "./HostStateNotices";
import { ConnectAccountCard } from "./ConnectAccountCard";
import { openSettings } from "../lib/settings-nav";
import { accountBlock, followAccountSetup, SEND_BLOCK_WORDS } from "../lib/account-setup";
import { modelPickBlock, type SendHold } from "../lib/model-panel";
import { OverseerMemoryMenu, projectOverseerMemory } from "./OverseerMemoryMenu";
import { type LoginControl, type SandboxControl, type ThinkingControl } from "./ComposerMenu";
import { ArchivedBar, ARCHIVED_WORDS } from "./ArchivedBar";
import { ConnectionBanner } from "./ConnectionBanner";
import { SessionSetupCard } from "./SessionSetup";
import { toolsKeyOf } from "../lib/session-tools";
import { setupServersKey } from "../lib/mcp";
import { EmptyWorktrees } from "./EmptyWorktrees";
import { PlaybooksDialog } from "./PlaybooksDialog";
import type { ModeControl, ModeState } from "./ModeMenu";
import type { ModelControl } from "./ModelMenu";
import { ChangesSession } from "./ChangesViewer";
import { TourSessionContext } from "./TourCard";
import { DesignSessionContext } from "./DesignCard";
import { HistoryItems, holdReaderAcrossSwap, LiveEntries, StartError, ThreadScroller, ToolSourceContext, TranscriptSkeleton, TurnError } from "./Thread";
import { ExtensionsContext, type ReplyPlace, useReplyAdditions } from "../lib/reply-place";
import { SubagentLimitRow } from "./SubagentLimitRow";
import { ProfileSwitchLine } from "./ProfileSwitchLine";
import { setChatProfileOf } from "../lib/chat-profile-state";
import { failureHasRow } from "../lib/subagent-limit";
import { Banner, Icon } from "./ui";
import { UiDialog } from "./UiDialog";
import type { QueueWorktree } from "./WorktreesModal";
import { heldAskLine, heldComposerLine, heldDecisionOf } from "../lib/merge-standing";
import { askReread, holdOf, settleSeenNew } from "../lib/approval-hold";
import { createProfileHold } from "../lib/hello-steady";
import { noteChatFolder } from "../lib/approval-overlay";
import { SAVING_LINE } from "../lib/approvals";
import { clearPick, pickedDecision } from "../lib/merge-decision-pick";
import { mergeChanged, mergeFeed, readQueue } from "../lib/merge-queue-client";

export type ChatRefusal = "busy" | "recent";

/** What a typed "/mode" in the Overseer's composer is answered with: it has no mode switch. */
const OVERSEER_MODE_FIXED = "The Overseer is always in normal mode.";

/** What makes a chat the Overseer's: its extras, all absent from every other chat. */
export interface OverseerChat {
  /** The quick actions its button offers, in the composer foot's mode slot (Settings → Overseer). */
  quickActions(): OverseerQuickAction[];
  /** "/clear": a new conversation; resolves false when nothing was cleared. */
  onClear(): Promise<boolean>;
  /** The runtime under this socket was replaced (a clear from another tab): re-resolve the route. */
  onReloaded(): void;
  /** The empty thread's words: a live fact, then the absence. */
  empty(): JSX.Element;
  /** Hands the page this chat's own send while it is mounted, so a control outside the thread (the
      Ideas panel) sends an ordinary user message, as a quick action does. Returns the unbind the
      chat calls when it unmounts. */
  bindSender?(sender: OverseerSender): () => void;
  /** Hands the page head this chat's one autonomy reading and its acts while mounted, for the
      head's Approvals & Schedules (§app.overseer/approvals); returns the unbind. */
  bindApprovals?(approvals: OverseerApprovals): () => void;
}

/** A user message into the Overseer's chat, through the composer's own send. */
export interface OverseerSender {
  /** False when nothing was sent (the model is off, the socket is down). */
  send(text: string): boolean;
  /** Why sending is not possible right now, in the composer's words; null when it is. */
  blocked(): string | null;
}

/** ui_request kinds UiDialog can show; anything else needs the terminal UI. */
const UI_DIALOG_METHODS = ["select", "confirm", "input", "editor"];

/**
 * Full-duplex chat with a webapp-owned session. When the server refuses to let us write
 * (`busy`: a TUI owns it; `recent`: an unknown process wrote it moments ago), `onRefused` hands
 * control back so the parent can switch to the read-only watch view.
 */
export function ChatView(props: {
  path: string;
  /** The session-list row for this chat, live from the sidebar's poll. */
  summary?: () => SessionSummary | undefined;
  cwdLabel: string;
  author: string;
  /** Reconnect past the server's recent-write guard (never past a live TUI). */
  force: boolean;
  autofocus?: boolean;
  /** Whether this view is on screen (absent: always); a workspace tab behind another isn't. */
  front?: () => boolean;
  onModel(model: string | null): void;
  onRefused(kind: ChatRefusal, message: string): void;
  /** A run just started here: the list's `busy` is stale until it's refetched. */
  onStarted(): void;
  onSettled(): void;
  /** This runtime's subagents (WS "workers"; [] after each hello), for the subagents pane. The
      Σ is the runtime's session-lifetime worker token total, null while no server reports one. */
  onWorkers?(workers: WorkerInfo[]): void;
  /** This chat's Claude login (WS "claude_login"; null after each hello), for the sidebar foot's
      usage glance. */
  onClaudeLogin?(login: ChatClaudeLogin | null): void;
  /** The session's profile as the socket said it (the head chip, §chat.profiles/after-first-message). */
  onProfile?(info: ChatProfileInfo): void;
  /** This chat's code state and its Reload Now, for the head (§app.chat-processes/code-pickup); null when the view goes. */
  onCode?(control: CodeControl | null): void;
  /** Toggles the subagents pane from the composer's subagents row. */
  onShowWorkers?(): void;
  /** The pane is open for this session ON THE AGENTS TAB (the subagents trigger's aria-expanded). */
  workersOpen?: boolean;
  /** The pane is open for this session on the Timeline with Inputs Only on (the inputs trigger's
      aria-expanded). */
  inputsOpen?: boolean;
  /** The pane's active tab while it is open for this session ("timeline", "agents", …), else null:
      each status-row trigger is aria-expanded only for its own tab. */
  paneTab?: string | null;
  /** The session list re-reads this after the open-failure banner's Archive succeeds, or the
      sidebar row stays stale until its next poll. An archived session is off the
      list for good, so the path and the new state go with it. */
  onArchiveChanged?(path: string, archived: boolean): void;
  /** A bare "/new" in the composer; resolves to the new session's folder label, or null. */
  onNewSession?(): Promise<string | null>;
  /** Opens the session pane's Timeline tab: a bare "/timeline" unfiltered; a bare "/tree" and
      the status row's inputs trigger with `inputsOnly`, on your own messages. */
  onShowTimeline?(inputsOnly?: boolean): void;
  /** Hands the Timeline this chat's rewind (sent over this socket); null when this view goes away. */
  onRewindControl?(control: RewindControl | null): void;
  /** A rewind landed on this chat: the Timeline must re-read the branch, or it keeps offering the
      abandoned rows. Success only — a refusal changed nothing. App mints the generation counter the pane watches.
      No text: this view prefills the composer itself, and the pane rebuilds its shadow from the id. */
  onRewound?(info: { path: string; entryId: string }): void;
  /** This session's teams (polled insight), so the status row can name team members as such. */
  teams?: TeamInfo[];
  /** This session's tracked worktrees with their merge-queue state (polled insight): the composer's worktrees control. */
  worktrees?: QueueWorktree[];
  worktreesTitle?: string;
  onWorktreesChanged?(): void;
  /** This pane's turn-error state, for the workspace's roll-up: the latest
      turn-error message while it is current, or null. Current means the last turn ended in an
      error and no newer turn has started — a fresh turn (or a rewind) clears it, so the workspace
      never says "errored" about a pane that is visibly working. Without it a failed member looks
      exactly like a quiet one. */
  onTurnError?(message: string | null): void;
  /** Set only for the Overseer's own chat. */
  overseer?: OverseerChat;
  /** Set only for a project overseer's current conversation: its "/clear", and a clear from another tab. */
  projectOverseer?: { projectId: string; onClear(): Promise<boolean>; onReloaded(): void };
}) {
  // One status region for the whole page: inside a workspace every sentence from this chat says
  // which pane it came from, and every DOM id below carries the pane's id.
  const announce = usePaneAnnounce();
  const scope = usePaneScope();
  const paneId = usePaneId();
  /**
   * A turn's start and end, said the way the copy deck says them. In a pane the sentence
   * follows the member's name ("control · glm-5.3 — working."), so it reads as a clause about that
   * member; alone on the page it is the whole sentence and stands on its own.
   */
  const turnWord = (member: string, alone: string) => (scope.id ? member : alone);

  // Switching back paints the rows kept from the last visit at once, where they were scrolled to;
  // the hello then reconciles them (lib/transcript-cache).
  const cacheKey = sessionViewKey(hostOf(props.path), props.path);
  const cached = cachedTranscript(cacheKey);
  onCleanup(transcripts.show(cacheKey));
  const [items, setItems] = createSignal<TranscriptItem[] | null>(cached?.items ?? null);
  /** The rows above the list that it doesn't hold (lib/older-rows): the hello says how many and
      what the complete-list readers need of them, and they're fetched when wanted. Until this
      connection's hello, a list kept from the last visit says nothing about what's above it:
      nothing says a row isn't there, and nothing counts the whole list. */
  // The Overseer's history is the longest there is: it holds only what is shown or jumped to.
  const olderRows = createOlderRows({ path: props.path, items, setItems, kept: () => keptOlder(cached, items()), prefetch: !props.overseer });
  const { older, whole } = olderRows;
  createEffect(on([items, older], ([list, o]) => list && cacheItems(cacheKey, list, o)));
  /** The branch's inputs: this connection's hello says; before it, the rows kept from the last
      visit (or a preload) count with what was above them, and the hello corrects it. null: not
      known yet. */
  const inputCount = () => {
    const list = items();
    const o = older() ?? keptOlder(cached, list);
    // Plus the messages you typed that the running turn has already put on the branch (a steer as it
    // lands); the settle that brings them into `items` empties `live` in the same update, so none counts twice.
    return o ? ownInputTotal(list ?? [], o) + liveInputCount(live) : null;
  };
  /** The last hello's first row: rows that arrive above it are history, never "N new". */
  const [newFrom, setNewFrom] = createSignal<string | null>(null);
  /** This connection's hello has come: the rows shown are no longer only the ones kept. */
  const [helloed, setHelloed] = createSignal(false);
  /** Hellos this visit has had: each (re)connect, a rebuilt runtime's included. */
  const [hellos, setHellos] = createSignal(0);
  /** Whether this connection's chat has said its hello: until then Send and the composer's controls
      wait (§chat.transcript/instant-open, lib/chat-wait). Every connection starts without it. */
  const [wait, setWait] = createSignal<ChatWait>(WAIT_START);
  /** This connection's start is slow, and the server said why: a merge queue step holds the agents' CPU
      (`start_slow`, lib/chat-wait STARTING_SLOW). Reset by every hello and every new connection. */
  const [startSlow, setStartSlow] = createSignal(false);
  // "Open in Session" from an Explanations card: once the transcript is here (hello), land on that
  // explanation's row. Only a jump waiting for this session is claimed, and only once; one whose
  // row isn't here is fetched, down to it.
  createEffect(
    on([items, older], ([list, o]) => list && landExplainJump({ path: props.path, sessionId: props.summary?.()?.id }, list, toast, whole(), o ? olderRows.api.load : undefined)),
  );
  /** Whether the running turn is this tab's: only then does a navigate result move this tab. */
  const owner = createTurnOwner((id) => sentHere(props.path, id));
  /** The composer's model, thinking level, mode and running state before the socket says each
      (lib/composer-known): the newer of the list's row and this tab's last visit. Gated on the
      values, so a list refresh that changes none of them re-runs nothing. */
  const known = createMemo(
    () => {
      const row = props.summary?.();
      return knownComposer(composerSeen(cacheKey), row, listFetchedAt(row));
    },
    undefined,
    { equals: sameKnown },
  );
  // A turn known to run shows as one from the first frame (Steer, Stop, the status row); until the
  // hello the known value follows the list, and the hello then replaces the whole state.
  const [live, setLive] = createStore<LiveState>({ ...emptyLive(), running: untrack(known).running });
  createEffect(() => {
    const running = known().running;
    // The list's "not running" is from before a message of this tab that waits for the chat's start: Stop stays, to take it back.
    if (untrack(helloed) || (!running && untrack(() => live.entries.some((e) => e.kind === "user" && e.state === "sending")))) return;
    setLive("running", running);
  });
  /** This run's align results, in call order (§chat.alignment/chip counts them before the run settles). */
  const liveAligns = createMemo(() =>
    Object.values(live.tools)
      .filter((t) => t.name === "align" && t.status === "done")
      .map((t) => alignRowFromDetails(t.details))
      .filter((r) => r !== undefined),
  );
  /** The branch's alignments: those open above the rows held (the hello's summary), the settled
      rows, then this run's. */
  const aligns = createMemo(() => foldAlignRows(items() ?? [], liveAligns(), older()?.summary.aligns ?? []));
  /** Documents this run changed: their settled cards collapse to revision rows until the refetch. */
  const liveAlignIds = createMemo(() => new Set(liveAligns().flatMap((r) => (r.doc ? [r.doc.id] : []))));
  /** This run's sova_card results, in call order, and the thread's cards with them (§app.overseer/confirm). */
  const liveCards = createMemo(() => Object.values(live.tools).filter((t) => t.name === CARD_TOOL && t.status === "done").map((t) => t.details));
  // The cards open above the rows held (the hello's summary) come first, so the chip counts them.
  const cards = createMemo(() => cardFold(items() ?? [], liveCards(), older()?.summary.cards ?? []));
  /** Cards this run changed: their settled rows read as one line until the refetch. */
  const liveCardIds = createMemo(() => new Set([...cards().cards.keys()].filter((id) => !cards().newest.has(id))));
  /** Tours this run finished a call for: their settled card reads as a line until the refetch (§app.tours/one-card). */
  const liveTourIds = createMemo(() => new Set(liveTourCalls(live.tools).keys()));
  const liveDesignRuns = createMemo(() => new Set(liveDesignCalls(live.tools).keys()));
  /** What a click on each card sent, until the turn it started settles (the card shows "Sent: b"). */
  const [cardSent, setCardSent] = createSignal<Record<string, string>>({});
  const jumpToCard = (card: OverseerCard) => {
    if (scrollToCard(card.id)) return;
    const row = cards().newest.get(card.id);
    // A card above the rows held: fetch down to its row, then land.
    if (row && !items()?.some((it) => it.id === row)) {
      jumpWhenArrived(row, props.path, () => toast("That card isn't in the transcript on screen."));
      return;
    }
    if (row && jumpToEntry(row, props.path)) return;
    toast("That card isn't in the transcript on screen.");
  };
  // The Overseer's running count and approvals (§app.overseer/approvals, §app.overseer/caps): read
  // on open, at every turn's end and every 15 s, so an expiry or a use elsewhere shows.
  const [autonomy, setAutonomy] = createSignal<OverseerAutonomy | undefined>(undefined);
  const refreshAutonomy = () => {
    if (!props.overseer) return;
    void getOverseerAutonomy().then(setAutonomy, () => {});
  };
  if (props.overseer) {
    refreshAutonomy();
    // The 15 s re-read is a background refresh (one waiting at most); the open and a revoke stay click reads.
    // A read withdrawn while it waited answers null, which is no answer: the last count stays on screen.
    const reads = pollReads();
    const timer = setInterval(() => {
      if (!props.overseer) return;
      void reads.run(() => getOverseerAutonomy()).then(
        (a) => {
          if (a) setAutonomy(a);
        },
        () => {},
      );
    }, 15_000);
    onCleanup(() => {
      reads.stop();
      clearInterval(timer);
    });
  }
  const revokePermit = async (id: string): Promise<string | null> => {
    try {
      await revokeOverseerPermit(id);
      refreshAutonomy();
      return null;
    } catch (err) {
      refreshAutonomy();
      return err instanceof Error ? err.message : String(err);
    }
  };
  // A playbook schedule, approved or revoked from the same panel (§chat.schedules/where-shown).
  const scheduleAct = async (fn: () => Promise<unknown>): Promise<string | null> => {
    try {
      await fn();
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    } finally {
      refreshAutonomy();
    }
  };
  const approveScheduleFromPanel = (s: ScheduleInfo) => scheduleAct(() => approveSchedule({ cwd: s.root, ...(s.automation ? { automation: s.automation } : { playbook: s.playbook }), pin: s.pin ?? "" }));
  const revokeScheduleFromPanel = (id: string) => scheduleAct(() => revokeSchedule(id));
  const jumpToCardId = (id: string) => {
    const card = cards().cards.get(id);
    if (card) jumpToCard(card);
    else toast("That card isn't in the transcript on screen.");
  };
  const jumpToToolCall = (toolCallId: string) => {
    // The call's row draws the act (its result folds into it and renders nothing of its own).
    const rows = items()?.filter((it) => it.toolCallId === toolCallId) ?? [];
    rows.sort((a, b) => Number(b.kind === "tool-call") - Number(a.kind === "tool-call"));
    if (rows.some((row) => jumpToEntry(row.id, props.path))) return;
    toast("That act isn't in the transcript on screen.");
  };
  if (props.overseer?.bindApprovals) {
    const unbind = props.overseer.bindApprovals({
      autonomy,
      revokePermit,
      approveSchedule: approveScheduleFromPanel,
      revokeSchedule: revokeScheduleFromPanel,
      jumpCard: jumpToCardId,
      jumpUse: jumpToToolCall,
    });
    onCleanup(unbind);
  }
  const jumpToAlign = (entry: AlignEntry) => {
    if (entry.rowId && jumpToEntry(entry.rowId, props.path)) return;
    // A revision above the rows held: fetch down to it, then land.
    if (entry.rowId && !items()?.some((it) => it.id === entry.rowId)) {
      jumpWhenArrived(entry.rowId, props.path, () => toast("That alignment isn't in the transcript on screen."));
      return;
    }
    // A revision this run made has no transcript row yet: its live card carries the document's id.
    const card = transcriptRoot(props.path)?.querySelector<HTMLElement>(`[data-align-live="${CSS.escape(entry.doc.id)}"]`);
    if (card) card.scrollIntoView({ block: "center", behavior: "smooth" });
    else toast("That alignment isn't in the transcript on screen.");
  };
  const [syncing, setSyncing] = createSignal(false);
  /** The thread's error feed (lib/error-feed): its banners, each with the FAILED TURN'S own model
      provider when the server said it (live error event only — a worker's failure in the thread
      never carries one, so the limit row never guesses it from this chat's model), and the pane's
      turn-error STATE: the last turn ended in an error and no newer turn has started. Cleared by
      `agent_start` — a fresh turn supersedes the old failure — and by a rewind. Announced when it
      lands, reported to the workspace's roll-up (`onTurnError`), and consulted before "replied.":
      an errored turn still settles (the SDK's `finally` emits `agent_settled` whatever happened),
      and two endings for one turn would read as two turns. A transcript-reload failure (`resync`)
      never sets it — that turn did not fail, the read after it did. */
  const [feed, setFeed] = createSignal<ErrorFeed>(EMPTY_FEED);
  const turnError = () => feed().turnError;
  /** A permanent open failure (code "config"): shown once, never retried, never appended to. */
  const [configError, setConfigError] = createSignal<string | null>(null);
  /** The chat runs in the home folder because its stored folder is gone (hello `cwdFallback`). */
  const [cwdFallback, setCwdFallback] = createSignal<CwdFallbackInfo | null>(null);
  /** The open-failure banner's action state: an Archive in flight. */
  const [archiving, setArchiving] = createSignal(false);
  /** This pane's own Unarchive landed and the list hasn't said so yet: what it set, until the list changes. */
  const [archivedHere, setArchivedHere] = createSignal<boolean | undefined>(undefined);
  createEffect(on(() => !!props.summary?.()?.archived, () => setArchivedHere(undefined), { defer: true }));
  /** The session is archived: it reads only until Unarchive, and nothing this view does starts it
      (§chat.transcript/instant-open, "An archived chat"). */
  const archived = () => archivedHere() ?? !!props.summary?.()?.archived;
  /** An Unarchive in flight from the composer. */
  const [unarchiving, setUnarchiving] = createSignal(false);
  const [dialogs, setDialogs] = createSignal<{ id: string; request: unknown }[]>([]);
  const [resume, setResume] = createSignal(0);
  /** Queued steers/follow-ups a Stop drained, handed back to the composer. */
  const [restored, setRestored] = createSignal<{ text: string } | null>(null);
  const [everOpened, setEverOpened] = createSignal(false);
  /** The model this visit's socket said (hello, "model"); undefined until it has. */
  const [saidModel, setModel] = createSignal<string | null | undefined>(undefined);
  /** The model shown: the socket's once it has said, else the known one (lib/composer-known). */
  const model = (): string | null => {
    const said = saidModel();
    return said !== undefined ? said : known().model;
  };
  const [pendingModel, setPendingModel] = createSignal<string | null>(null);
  const [modelError, setModelError] = createSignal<{ target: string; from: string | null; body: string | { noCredentials: string } } | null>(null);
  /** The session's thinking level (WS "thinking"; seeded by hello). The server is the authority:
      it clamps to the model's ladder, and re-sends after every model switch. Undefined until it has
      said; `thinking` shows the known level until then. */
  const [saidThinking, setThinking] = createSignal<string | null | undefined>(undefined);
  const thinking = (): string | null => {
    const said = saidThinking();
    return said !== undefined ? said : known().thinking;
  };
  /** Level asked for, until the echo. A refusal ends it and leaves the level as it was. */
  const [pendingThinking, setPendingThinking] = createSignal<string | null>(null);
  const [thinkingError, setThinkingError] = createSignal<{ target: string; from: string | null; body: string } | null>(null);
  /** A refused or failed switch of Claude login (§app.claude-logins/switch-login): the server's reason. */
  const [loginError, setLoginError] = createSignal<string | null>(null);
  /** The login panel's reading of this host's logins, at each opening. */
  const [loginInfo, setLoginInfo] = createSignal<ClaudeAccountsInfo | null>(null);
  const [loginInfoError, setLoginInfoError] = createSignal<string | null>(null);
  const [showPlaybooks, setShowPlaybooks] = createSignal(false);

  /** This session's slash commands (sent after hello, and again after a runtime reload). */
  const [commands, setCommands] = createSignal<SlashCommand[]>([]);
  /** This chat's mode and how a switch applies to it, as the socket said (WS "mode"). */
  const [saidMode, setModeState] = createSignal<ModeState | null>(null);
  /** Whether this chat's runtime runs with adversarial review, as its hello said (§chat.alignment-review/flag);
      undefined until it says, or from a server that doesn't, when the saved setting stands in. */
  const [helloReview, setHelloReview] = createSignal<boolean | undefined>(undefined);
  const chatReview = () => helloReview() ?? adversarialReview();
  /** The mode the foot shows: the socket's, else the known one, which may carry no `applies`. */
  const modeState = (): ModeState | null => saidMode() ?? known().mode;
  /** This chat's sandbox as this visit's socket said it (WS "sandbox"; null: the `commands` list
      has no /sandbox, so no extension); undefined until it has. A hello leaves it as it was. */
  const [saidSandbox, setSandboxState] = createSignal<SandboxInfo | null | undefined>(undefined);
  /** The sandbox the shield shows: the socket's once it has said, else the known one. */
  const sandbox = createMemo((): SandboxInfo | null => {
    const said = saidSandbox();
    return said !== undefined ? said : known().sandbox;
  });
  /** The socket's `profile` message (§chat.profiles/applying); null until one arrives. */
  const [profileInfo, setProfileInfo] = createSignal<ChatProfileInfo | null>(null);
  /** Which profile this chat is on now, "(edited)", and a switch waiting for the reply (§chat.profiles/switch). */
  const [chatProfile, setChatProfileHere] = createSignal<ChatProfileState | null>(null);
  /** This view's copy, and the one the thread's usage-limit row reads by path. */
  const setChatProfile = (s: ChatProfileState | null) => {
    setChatProfileHere(s);
    setChatProfileOf(props.path, s);
  };
  /** Picks applied here: the setup card reads again at once, ahead of a chat socket still in its reconnect wait. */
  const [profilePicks, setProfilePicks] = createSignal(0);
  /** Saves and resets of a profile from this chat's mode menu, counted. */
  const [profileWrites, setProfileWrites] = createSignal(0);
  /** A One at a time race at Send (§chat.profiles/singleton): the session that has it. */
  const [profileRace, setProfileRace] = createSignal<{ label: string; running: { id: string; path: string; title: string } } | null>(null);
  const [sandboxPending, setSandboxPending] = createSignal<SandboxState | null>(null);
  /** This chat's Claude login as this visit's socket said it (WS "claude_login"; null: none to
      show); undefined until it has. A hello leaves it as it was. */
  const [saidLogin, setClaudeLogin] = createSignal<ChatClaudeLogin | null | undefined>(undefined);
  /** The login shown: the socket's once it has said, else the known one (with no waiting pick). */
  const claudeLogin = createMemo(
    (): ChatClaudeLogin | null => {
      const said = saidLogin();
      return said !== undefined ? said : known().login;
    },
    null,
    { equals: (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b) },
  );
  /** An older server or peer sends no "claude_login" after a hello on a device with one login: the
      known login then gives way to none this long after the hello's burst went quiet: each message
      that arrives meanwhile restarts the wait, so a slow link can't end it mid-burst. */
  const LOGIN_UNSAID_MS = 2000;
  let loginUnsaid: ReturnType<typeof setTimeout> | undefined;
  const awaitLogin = () => {
    clearTimeout(loginUnsaid);
    loginUnsaid = setTimeout(() => {
      loginUnsaid = undefined;
      setClaudeLogin(null);
    }, LOGIN_UNSAID_MS);
  };
  onCleanup(() => clearTimeout(loginUnsaid));
  // A hello keeps the chat's profile as shown until the messages after it settle it (lib/hello-steady).
  const profileHold = createProfileHold<ChatProfileInfo>(setProfileInfo, LOGIN_UNSAID_MS);
  onCleanup(() => profileHold.dispose());
  // The chat's folder, for its mid-chat lines' save queue (lib/approval-overlay).
  createEffect(() => {
    const cwd = props.summary?.()?.cwd;
    if (cwd) noteChatFolder(props.path, cwd);
  });
  /** Local "Ran /name args" rows; `tui` marks one that asked for a UI Sova can't show, `note` one
      that was refused (a /compact), whose row then says why instead of "Ran". */
  const [commandRows, setCommandRows] = createSignal<{ label: string; tui: boolean; note?: string }[]>([]);
  /** This chat's commands from shell mode that aren't saved rows yet (§chat.shell-mode/card): every
      hello says which, and the shell events keep them until each run's row arrives. */
  const [shellRuns, setShellRuns] = createSignal<ShellRun[]>([]);
  /** The ids drawn, in order, so a card keeps its node (and its output's scroll) as its run changes. */
  const shellIds = createMemo(() => shellRuns().map((r) => r.id), undefined, { equals: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]) });
  /** The newest answer to a Run from this tab's composer; `shellWaiting` the Runs not answered yet. */
  const [shellAnswer, setShellAnswer] = createSignal<ShellAnswer | null>(null);
  const shellWaiting = new Set<string>();
  /** This chat runs commands from shell mode, as its last hello said; null before this view's first hello. */
  const [shellMode, setShellMode] = createSignal<boolean | null>(null);
  /** Subagents working now (WS "workers"); 0 until the first one arrives. */
  const [workersWorking, setWorkersWorking] = createSignal(0);
  /** The same message's list, so the status row can split the count against this session's teams. */
  const [workerList, setWorkerList] = createSignal<WorkerInfo[]>([]);
  /** The same message's total: every worker the record counts, the ones its list trims included. */
  const [workerCount, setWorkerCount] = createSignal(0);
  const workersSplit = () => workingSplit(workersWorking(), workerList(), props.teams);
  /** While a turn runs and its model request waits on its provider's limit, the status says so
      in place of Working (§app.provider-limits/waiting-shown). */
  watchProviderWaits(() => live.running);
  const waitWords = () => {
    const w = live.running ? providerWait(props.summary?.()?.id) : undefined;
    return w ? waitingSentence(w) : null;
  };
  /** A "workers" message has arrived since the last hello: from then on the workers are the
      socket's to say. The hello clears the list, but its runtime's first "workers" can come a
      while after it (none at all while the runtime has no live record yet). */
  const [workersSaid, setWorkersSaid] = createSignal(false);
  /** How many subagents the trigger counts, with the ended ones beside: the live ones once the
      socket says, until then what the session list counts (lib/known-before-mount), so the status
      row is there from the first frame and doesn't blink at the hello; never the working count,
      which only the socket gives. */
  const workersCounted = createMemo(() => workersShown(workersSaid(), workerList(), workerCount(), knownWorkers(props.summary?.() ?? { live: null })));
  /** This chat's memory status (WS "memory_status"); null: off, or no message yet (§chat.composer/memory-status). */
  const [memoryStatus, setMemoryStatus] = createSignal<MemoryStatus | null>(null);
  /** A compaction is in flight: a manual /compact runs with no turn, so `live.running` misses it. */
  const [compacting, setCompacting] = createSignal(false);
  /** The host holding this chat can't take sends from this page (§mesh.compatibility/states): the chat
      stays open and live, and nothing goes out of it, reads included (a socket frame is a writing request). */
  const hostGate = createMemo(() => sendingOff(props.path));
  /** This chat's playbook cards: the drafts it opened, the runs it started
      or conducts. Not the Overseers': no playbook runs there. */
  const playbookRuns = props.overseer || props.projectOverseer ? null : usePlaybookRuns(props.path, () => props.summary?.()?.cwd ?? null, hostOf(props.path));
  /** Whether this chat offers playbook cards at all: what Start refuses here, the page never offers
      (a baton chat is only known once its summary arrives, so this is read live). */
  const playbooksHere = () =>
    !!playbookRuns && playbooksRunHere({ overseer: !!props.overseer, projectOverseer: !!props.projectOverseer || !!props.summary?.()?.projectOverseer, baton: !!props.summary?.()?.baton });
  /** The "/" rows of the playbooks this chat's folder sees, built here: a new chat has no runtime, so
      no commands of its own yet. Read again on a reconnect; the chat's own names win a clash. */
  const [pageRows, setPageRows] = createSignal<SlashCommand[]>([]);
  if (playbookRuns) {
    const cwdNow = createMemo(() => props.summary?.()?.cwd ?? null);
    const readRows = () => {
      const cwd = cwdNow();
      void fetchPlaybooks(cwd, hostOf(props.path))
        .then((c) => cwd === cwdNow() && setPageRows(playbookRows(c.playbooks)))
        .catch(() => {});
    };
    createEffect(on(cwdNow, readRows));
    createEffect(on(socketReconnects, readRows, { defer: true }));
  }
  /** The run that holds this chat, if one does: a chat runs one playbook at most. */
  const heldBy = createMemo(() => (playbookRuns && playbooksHere() ? chatHolding(playbookRuns.runs(), playbookRuns.holding()) : null));
  /** A playbook picked in a chat a run holds: a new chat in this folder (from a scratch session, a new scratch session
      in a folder of its own), with that playbook's card open in it. False: it couldn't, said in a toast. */
  const openCardInNewChat = async (playbook: Pick<PlaybookRunView["playbook"], "source" | "id">, text: string | undefined, held: HeldBy): Promise<boolean> => {
    const where = startBeside(props.summary?.());
    const host = hostOf(props.path);
    /** The new chat, once made: a failure after it says the chat is there. */
    let made: { path: string; cwd: string } | null = null;
    try {
      if (!where) throw new Error("this chat's folder isn't known yet");
      // One session start at a time in the page (lib/start-session-sova).
      made = await lockedStart(() => ("scratch" in where ? createScratchSession(host) : createSession(where.cwd, host)));
      const run = await playbookRunsApi(host).open({ playbook: { source: playbook.source, id: playbook.id }, cwd: made.cwd, path: made.path, ...(text ? { text } : {}) });
      openCardOnArrival(made.path, run.id);
      announce(`${run.playbook.title} opened in a new chat: this chat already runs ${held.title}.`);
      location.hash = sessionHrefOn(host, made.path);
      return true;
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      // An empty chat isn't listed, so one left behind is out of the way; the words still say it was made.
      toast(made ? `A new chat was made, but the playbook didn't open in it: ${why}` : `The playbook didn't open in a new chat: ${why}`);
      return false;
    }
  };
  /** Opens (or finds) this chat's card for a playbook with a description, with the words typed after
      its name, and brings it into view open; in a chat a run holds, in a new chat instead. False: it
      couldn't, said in a toast. */
  const openPlaybookCard = async (playbook: Pick<PlaybookRunView["playbook"], "source" | "id">, text?: string): Promise<boolean> => {
    if (!playbookRuns || !playbooksHere()) return false;
    const held = heldBy();
    if (held) return openCardInNewChat(playbook, text, held);
    try {
      // The card stands after what the conversation ends with now.
      const run = await playbookRuns.open(playbook, text, lastEntryId(items()));
      // A playbook that aligns first has no card to show yet: the chat opens its alignment.
      if (!isAligning(run)) showPlaybookCard(run.id, playbookRuns);
      announce(cardOpenedWords(run));
      return true;
    } catch (e) {
      // A refusal that says why (a description that can't be read, a chat a run already holds) is
      // said as is; the second also means this page's list is behind, so it is read again.
      const said = e instanceof ApiError && (e.status === 400 || e.status === 409);
      if (e instanceof ApiError && e.status === 409) playbookRuns.refresh();
      toast(said ? e.message : `The playbook's card didn't open: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  };
  /** This chat process's code (WS "code", §app.chat-processes/code-pickup); null: current, or no message since the hello. */
  const [code, setCode] = createSignal<CodeView | null>(null);
  /** How this chat stands, for a run it conducts: its turn, its helpers, and what the session list
      says its last turn left for you (the same reading, `boardState`). */
  const playbookChat: PlaybookChatNow = {
    path: props.path,
    now: createMemo(() => {
      const s = props.summary?.();
      return chatNowOf(s ? boardState(s, null, live.running) : null, live.running, workersWorking());
    }),
  };
  /** Reload Now, and the failed banner's Try Again: the chat reloads at once if quiet, else when it is. */
  const reloadCode = () => void chatSend({ type: "reload_code" });
  props.onCode?.({ view: () => (hostGate() ? null : code()), quiet: () => ({ running: live.running, workersWorking: workersWorking(), commandRunning: shellRuns().some((r) => r.state === "running") }), reload: reloadCode });
  onCleanup(() => props.onCode?.(null));
  let modelTimer: ReturnType<typeof setTimeout> | undefined;
  let thinkingTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => {
    clearTimeout(modelTimer);
    clearTimeout(thinkingTimer);
  });

  // A remote session's connection chips (src/lib/remote-status.ts): "checking…" until the
  // extension's first report, and gone when this chat closes, since nothing reports after that.
  const remote = remotePlaceOf(props.summary?.() ?? { cwd: "" });
  if (remote) {
    openRemoteStatus(props.path, remote.target);
    onCleanup(() => closeRemoteStatus(props.path));
  }
  /** Extension notices become toasts; the remote extension's (a lost host) is a connection event,
      said once per text a minute rather than stacked on every retry. */
  let lastNotice = { text: "", at: 0 };
  /** Armed by each hello; the commands message that follows it asks for the current status. */
  const statusAsker = remoteStatusAsker(!!remote);
  const notice = (message: string) => {
    if (!isRemoteNotice(message)) return toast(message);
    const text = message.split("\n", 1)[0]!.trim();
    if (text === lastNotice.text && Date.now() - lastNotice.at < 60_000) return;
    lastNotice = { text, at: Date.now() };
    toast(text);
  };

  const resync = async () => {
    setSyncing(true);
    try {
      // The rows the list holds, from disk (lib/older-rows): rows whose entry didn't change keep
      // their DOM (open cards, focus), so the turn's own rows are the only new ones. Rows above the
      // list stay unfetched. The streamed rows leave in the same update as the saved rows land: a
      // row mounting between the two (a drawing reading its width) laid out both copies of the
      // turn, and the browser's scroll anchoring then took a reader scrolled up to the end. A
      // reader scrolled up keeps their place through it (the page still holds the streamed rows).
      let cleared = false;
      const clearLive = () => {
        cleared = true;
        holdReaderAcrossSwap(props.path);
        setLive(reconcile(emptyLive()));
        setCommandRows([]); // local only; the persisted entries now tell the story
      };
      const next = await olderRows.refresh(clearLive);
      if (next !== "stale") setSessionContext(props.path, contextStateFor(next.context ?? null, next.items)); // authoritative after each turn
      if (!cleared) batch(clearLive);
    } catch (err) {
      // Keep the streamed turn on screen; it's accurate, just not re-normalized.
      setFeed((f) => feedOnNote(f, `Couldn't reload the transcript after this run: ${(err as Error).message}`));
    } finally {
      setSyncing(false);
    }
  };

  // Deltas arrive far faster than frames; apply them in one batch per animation frame.
  let queue: LiveEvent[] = [];
  let frame = 0;
  const flush = () => {
    frame = 0;
    const events = queue;
    queue = [];
    let settled = false;
    let navigate: string | null = null;
    batch(() => {
      for (const ev of events) {
        // What the event does besides the live store (lib/live-effects): run in the order given.
        for (const effect of applyEvent(setLive, ev, { overseer: !!props.overseer, mine: owner.mine() })) {
          if (effect === "clearTurnError") setFeed(feedOnTurnStart);
          else if (effect === "announceWorking") announce(turnWord("working.", "Working."));
          else if (effect === "compacting") setCompacting(true);
          else if (effect === "compactingDone") setCompacting(false);
          else if (effect === "compacted") setSessionContext(props.path, "compacted");
          else if (effect === "settled") {
            settled = true;
            owner.settled();
            setCardSent({});
            refreshAutonomy();
          } else if ("context" in effect) setSessionContext(props.path, { tokens: effect.context, window: windowOf(sessionContext()[props.path]) });
          else navigate = effect.navigate;
        }
      }
    });
    if (navigate) {
      const href = navigate;
      queueMicrotask(() => goTo(href));
    }
    if (settled) {
      // "replied." only for a turn that didn't already say how it ended: the error announcement
      // is the ending (see `turnError` above — an errored turn still settles).
      if (!turnError()) announce(turnWord("replied.", "Reply finished."));
      void resync();
      props.onSettled();
    }
  };
  onCleanup(() => cancelAnimationFrame(frame));

  /**
   * Puts prompts the server never accepted back into the draft, so nothing typed is lost.
   * Attached images come back as their paths, already part of the text.
   */
  const restoreUnsent = () => {
    // Skips anything a `queue_item_gone` already spoke for: a failed hand-off broadcasts the
    // departure AND an `error` whose code ("busy"/"recent") lands here, without closing the
    // socket, so a row restored by both would be prepended into the draft twice.
    const rows = unsentRows(live, handedBack);
    if (rows.length === 0) return;
    for (const r of rows) if (r.id) handedBack.add(r.id);
    handBackSends(rows);
  };

  /** Ids a `queue_item_gone` has spoken for, so a later snapshot can't be read as evidence about
      them. Which messages THIS TAB sent lives in `sentHere`/`rememberSend` (sessionStorage), so a
      reload between the send and its failure doesn't leave the text with nobody willing to
      restore it. */
  const claimed = new Set<string>();
  /** Ids whose text has already gone back to the composer, so the two paths that can both speak
      for one message — a failed departure and the refusal `error` that accompanies it — hand it
      back exactly once, in whichever order they arrive. */
  const handedBack = new Set<string>();
  /** Sends the server hasn't acknowledged: back in the draft when the chat goes from under the pane. */
  const unacked = new UnackedSends();
  /** The sends written on the open connection before its chat's hello: their rows stay through that hello. */
  const beforeHello = new Set<string>();
  /** "/word" sends made before the chat listed its commands ("commands", after hello): shown once it has (lib/command-wait). */
  const unlisted = new UnlistedSends<{ text: string; clientId: string; attachments: UploadResult[] }>();
  /** The confirm card clicks this pane sent, by client id: one handed back goes to its card, never the draft. */
  const clicks = new CardClicks();
  const UNSENT_WORDS = "That message couldn't be sent. It's back in the composer.";
  /** A Stop that took a message back before its chat started (abort). */
  const STOPPED_WORDS = "Stopped. Your message is back in the composer.";
  /**
   * Every send the pane gets back (a refusal, a reload or close, a connection that ended before its
   * chat's hello, a queued one that left undelivered) goes through here (lib/hand-back): typed texts
   * to the top of the draft, announced with `said`; a card click never: its card's "Sent" mark
   * clears, so the buttons come back, and the pane says so (§app.overseer/confirm). The composer on
   * screen shows the typed texts now (it reads the stored draft only when it mounts), and the stored
   * draft holds them for one that mounts later. Returns the typed texts handed back.
   */
  const handBackSends = (back: readonly Unsent[], said?: string): string[] => {
    if (!back.length) return [];
    const r = handBack({ draft: draftMessage(props.path) || undefined, cardSent: untrack(cardSent) }, back, clicks);
    if (r.texts.length) {
      setDraftText(props.path, r.draft ?? "");
      setRestored({ text: r.texts.join("\n\n") });
      if (said) announce(said);
    }
    if (r.note) {
      setCardSent(r.cardSent);
      toast(r.note);
      announce(r.note);
    }
    return r.texts;
  };
  /** The sends made on connection `conn` it never acknowledged, taken back: their Sending… rows go, and so does the Stop
      they brought. It stays for a message still on its way and for a reply under way: the one the list says runs when
      this view just opened, none on a chat they woke. */
  const takeUnsent = (conn: number): Unsent[] => {
    const back = unacked.takeFrom(conn, handedBack);
    if (!back.length) return back;
    const ids = new Set(back.flatMap((u) => (u.id ? [u.id] : [])));
    for (const id of ids) beforeHello.delete(id);
    unlisted.drop(ids);
    setLive(produce((s) => void (s.entries = s.entries.filter((e) => !(e.kind === "user" && e.id && ids.has(e.id))))));
    const replying = untrack(wait).waking ? !untrack(helloed) && untrack(known).running : live.entries.some((e) => e.kind === "assistant");
    if (!replying && !live.entries.some((e) => e.kind === "user" && e.state === "sending")) setLive("running", false);
    return back;
  };
  /** The same, back to the composer: the connection ended before its chat's hello, so no chat took them. Earlier
      connections' sends stay. How many typed texts came back (a click goes to its card and is said there). */
  const takeBackUnsent = (conn: number): number => handBackSends(takeUnsent(conn)).length;
  const handBackUnsent = (conn: number) => {
    handBackSends(takeUnsent(conn), UNSENT_WORDS);
  };
  /** The composer's strip says the last Send was too big (§chat.composer/message-limit) until the next Send. */
  const [sizeNote, setSizeNote] = createSignal<ComposerReason | null>(null);
  const sayTooBig = () => {
    setSizeNote({ icon: "attention", text: TOO_BIG_TO_SEND });
    announce(TOO_BIG_TO_SEND);
  };
  /** Connection `conn` closed over a message too big (lib/chat-wait closeHandsBack): its sends never
      acknowledged come back, and the composer's strip says so. */
  const handBackTooBig = (conn: number) => {
    if (handBackSends(takeUnsent(conn)).length) sayTooBig();
  };
  /** Items pi has queued work beside: their Remove never comes back (see SHARED_QUEUE_REASON). */
  const [sharedQueue, setSharedQueue] = createSignal<string[]>([]);

  /** What a step of the error feed says. The first landing of a failure is announced like every
      other turn boundary: a member whose turn died reads the same as one that replied, in its own
      pane's voice, without panning to find the banner. */
  const sayFeed = (says: FeedSay[]) => {
    for (const s of says) {
      if (s.say === "turnStopped") announce(turnWord("stopped with an error.", "The turn stopped with an error."));
      else if (s.say === "startFailed") announce(`${turnWord("didn't start.", "This chat didn't start.")}${backWords(s.back, " ")}`);
      else if (s.say === "unsent") announce(UNSENT_WORDS);
      else {
        toast(s.message);
        announce(s.message);
      }
    }
  };
  /** The server's failure `error`: `beforeHello` and `back` as lib/error-feed's feedOnFailure. */
  const turnFailed = (message: string, provider?: string, beforeHello = false, back = 0, model?: string) => {
    const step = feedOnFailure(untrack(feed), { message, ...(provider ? { provider } : {}), ...(model ? { model } : {}), beforeHello, back });
    setFeed(step.feed);
    sayFeed(step.says);
    // A prompt that failed before the agent started leaves nothing running.
    if (!live.entries.some((e) => e.kind === "assistant")) setLive("running", false);
  };
  /** A "not found" held back as a possible host change: shown as before if no change replaced the
      view in time (the file really is gone), dropped if the socket reconnects. */
  let notFoundTimer: ReturnType<typeof setTimeout> | undefined;
  const holdNotFound = (message: string) => {
    if (notFoundTimer !== undefined) return;
    recheckHost();
    notFoundTimer = setTimeout(() => {
      notFoundTimer = undefined;
      turnFailed(message);
    }, HOST_MOVE_GRACE_MS);
  };
  const dropNotFound = () => {
    clearTimeout(notFoundTimer);
    notFoundTimer = undefined;
  };
  onCleanup(dropNotFound);

  // Rows from the file first (§chat.transcript/instant-open): a chat with no rows kept in this tab,
  // or kept rows older than its file, paints the file's newest rows (the read-only GET the Recent
  // preload makes), then connects. Every connect names the last row the view holds, so the hello
  // carries only the rows after it. A file read that fails connects as before; one that lands
  // after a hello is ignored (the hello said it all). A read that hasn't answered within
  // FILE_READ_WAIT_MS doesn't hold the socket: it connects naming no row. An archived chat reads
  // the file even with rows kept: nothing else will say what's above them (it opens with no
  // socket). The read is shared with a scroll or jump made meanwhile (lib/older-rows-view).
  /** Archived when this view opened: it shows the file's rows and holds no socket (asleep) until it is unarchived and needed.
      A compressed chat (§app.session-list/archive-compression) is an archived one, whatever its row says. */
  const archivedAtOpen = untrack(() => archived() || !!props.summary?.()?.compressed);
  const keptCurrent = !!cached?.items.length && !keptBehind(transcripts.stamp(cacheKey), untrack(() => props.summary?.()?.lastActiveAt));
  const fromFile = !readsFileAtOpen(keptCurrent, archivedAtOpen)
    ? undefined
    : olderRows.readTail().then((r) => {
        if (!r) return;
        batch(() => {
          if (olderRows.paint(r)) setNewFrom(r.items[0]?.id ?? null);
        });
      });
  const connection = createReconnectingSocket<ChatServerMessage>(() => withHave(newestOnly(wsUrl("/ws/chat", props.path, props.force)), untrack(items)?.at(-1)?.id), {
    // Archived: the first connect waits for a promise, so the close below lands before it (no upgrade at all).
    after: archivedAtOpen ? (fromFile ?? Promise.resolve()) : fromFile,
    afterMs: FILE_READ_WAIT_MS,
    onOpen(isReconnect) {
      setEverOpened(true);
      setFeed(feedOnOpen);
      setWait(waitOnOpen(untrack(wait)));
      setStartSlow(false);
      beforeHello.clear();
      // hello follows and replaces everything; dialogs belonged to the old connection.
      if (isReconnect) setDialogs([]);
      // What the tab asked while no connection was open goes now, oldest first, before the chat's
      // hello: the server holds it while the chat starts (§chat.transcript/send-while-starting).
      deliverHeld();
    },
    // The server closed over a message too big for it (1009): nothing sent on this connection and not
    // yet acknowledged will be answered, and the reconnect resends nothing, so it comes back to the
    // composer now, rows and all, said once, instead of reading Sending… (shared/chat-frame).
    onClose(code) {
      // A new connection is a new start (§chat.transcript/instant-open): the slow line's reason was this one's.
      setStartSlow(false);
      // A start that failed only for being slow (§app.chat-processes): the socket never starts it again. The chat
      // reads asleep, as one closed for being quiet does, so the person's next send (or a model switch) is the retry
      // that wakes it; the StartError banner keeps its reason until then.
      const slept = waitOnClose(untrack(wait), code);
      if (slept) {
        giveUpStart();
        setWait(slept);
        return;
      }
      const conn = closeHandsBack(untrack(wait), code);
      if (conn !== null) handBackTooBig(conn);
    },
    onMessage(msg) {
      if (loginUnsaid !== undefined && msg.type !== "claude_login") awaitLogin();
      // Shell mode's runs and answers (§chat.shell-mode/card): a hello rebuilds the live cards, each
      // event moves one, and the answer to this tab's Run reaches its composer.
      if (msg.type === "hello") {
        setShellMode(!!msg.shellMode);
        // A Run sent before the connection dropped: its run, by its id, or the dropped answer.
        for (const a of answersAtHello(shellWaiting, msg.shell ?? [])) {
          shellWaiting.delete(a.clientId);
          setShellAnswer(a);
        }
      }
      const runs = nextShellRuns(untrack(shellRuns), msg);
      if (runs) {
        setShellRuns(runs);
      }
      const answer = shellAnswerOf(msg);
      if (answer && shellWaiting.delete(answer.clientId)) setShellAnswer(answer);
      switch (msg.type) {
        case "hello":
          dropNotFound();
          // A new chat's setup is read again on each hello: a decision on its folder's list rebuilds it.
          askReread(props.path);
          // A hello starts the socket's account again: memory says itself right after it, or is off;
          // so does the code, or it is current.
          setMemoryStatus(null);
          setCode(null);
          cancelAnimationFrame(frame);
          frame = 0;
          queue = [];
          statusAsker.hello();
          owner.reset();
          batch(() => {
            // A hello that continues after the row this view named (`after`) adds to the rows held:
            // the first of them stays where "new" counts from.
            const firstHeld = msg.after !== undefined ? (untrack(newFrom) ?? untrack(items)?.[0]?.id ?? null) : null;
            // The newest rows; the rest are fetched when wanted (lib/older-rows). Rows kept above
            // the hello's first row are that row's ancestors, entries that never change: they stay,
            // so a rewind or a reconnect doesn't make a whole list partial or its counts blink.
            olderRows.hello(msg);
            setNewFrom(msg.after !== undefined ? firstHeld : (msg.items[0]?.id ?? null));
            setHelloed(true);
            setStartSlow(false);
            setWait(waitOnHello(untrack(wait)));
            const helloStep = feedOnHello(untrack(feed));
            setFeed(helloStep.feed);
            sayFeed(helloStep.says);
            setHellos((n) => n + 1);
            // What this connection carried from before its hello (held while the chat started), and what it sent
            // that the chat hasn't acknowledged (the server sends it again after the chat's link dropped), keeps its
            // Sending… row; one the hello already lists (by its words) is its row now (lib/unacked-sends keptAtHello).
            const listed = (msg.items as TranscriptItem[]).flatMap((it) => (it.kind === "user" && it.text ? [it.text] : []));
            const unackedHere = unacked.of(untrack(wait).conn);
            const kept =
              beforeHello.size || unackedHere.size
                ? keptAtHello(live.entries, { listed, beforeHello, unacked: unackedHere }).map((e) => structuredClone(unwrap(e)))
                : [];
            beforeHello.clear();
            // A client that connects mid-compaction shows it, as the compaction_start it missed would.
            setLive(reconcile({ ...emptyLive(), running: msg.isStreaming || kept.length > 0, activity: msg.isCompacting ? "Compacting context" : null }));
            if (kept.length) setLive(produce((s) => void s.entries.push(...kept)));
            // Joined mid-reply: the reply so far and its running tools, which the deltas after this continue.
            seedLive(setLive, msg.live);
            setCompacting(!!msg.isCompacting);
          });
          setModel(msg.model);
          setHelloReview(msg.alignReview);
          setCwdFallback(msg.cwdFallback ?? null);
          // The shield and the login stay as shown until the messages after the hello settle them
          // ("commands", "sandbox", "claude_login"), so neither blinks out and back.
          profileHold.hello(); // a "profile" message follows for a profile or a session before its first message
          setChatProfile(null); // and a "chat_profile" one from a server that has it
          awaitLogin();
          batch(() => {
            setThinking(msg.thinking);
            setPendingThinking(null);
            setThinkingError(null);
          });
          setSessionContext(props.path, contextStateFor(msg.context ?? null, msg.items));
          setWorkersWorking(0); // a runtime without workers sends no "workers" after hello
          setLocalWorking(props.path, 0);
          batch(() => {
            setWorkerList([]);
            setWorkerCount(0);
            setWorkersSaid(false);
          });
          props.onWorkers?.([]);
          // "links" comes after hello only when there are any: until one does, the pane reads the
          // polled insight, never a list from before the reconnect.
          noteLinks(props.path, null);
          props.onModel(msg.model);
          // What the tab waited on (the mode menu's lists) loads now, once (§chat.transcript/instant-open).
          readers.flush();
          break;
        // The chat closed for being quiet (§app.chat-processes/idle-stop): the rows, draft and
        // composer stay, and no socket is held until something needs the chat (wake).
        case "closed": {
          setCode(null);
          setStartSlow(false);
          setWait(waitOnSleep(untrack(wait)));
          sawGone = !props.summary?.()?.chat;
          socket.close();
          // Its commands stopped with it (archive, restart, a switch): their cards say so now, and the
          // next hello brings their saved rows (§chat.shell-mode/card).
          setShellRuns((runs) => stopOnClose(runs));
          shellBar.reset();
          // Sends it never took can't be refused back on this socket any more: they come back now.
          handBackSends(unacked.takeAll(handedBack), "That message couldn't be sent. It's back in the composer.");
          return;
        }
        case "workers":
          batch(() => {
            setWorkersWorking(msg.working);
            setLocalWorking(props.path, msg.working);
            setWorkerList(msg.workers);
            setWorkerCount(msg.total);
            setWorkersSaid(true);
          });
          props.onWorkers?.(msg.workers);
          break;
        case "links":
          noteLinks(props.path, msg.links);
          break;
        // Stop drained what was still queued; it goes back to the draft, not behind the next prompt.
        case "queue_cleared": {
          const drained = [...msg.steering, ...msg.followUp];
          // A queued card click never goes to the composer: its buttons come back (lib/hand-back).
          const cards: string[] = [];
          const typed = drained.filter((t) => {
            const card = clicks.takeByText(t);
            if (card !== undefined) cards.push(card);
            return card === undefined;
          });
          if (cards.length) {
            setCardSent(reopenCards(untrack(cardSent), cards));
            toast(CLICK_NOT_DELIVERED);
            announce(CLICK_NOT_DELIVERED);
          }
          // Every drained row goes; only typed text comes back.
          takeBackQueued(setLive, drained);
          const text = typed.filter((t) => t.trim()).join("\n\n");
          if (text) {
            setRestored({ text });
            announce("Queued message returned to the composer.");
          }
          break;
        }
        // A regenerate landed. Like a rewind, the new branch's hello has already reset the thread;
        // unlike a rewind, the message goes back to the model, not to the composer — so the draft
        // is not touched at all.
        case "regenerated":
          batch(() => {
            setFeed(feedOnReset()); // they belonged to the turns just abandoned
            setCommandRows([]);
          });
          setActionNote(null);
          announce("Regenerating from your message.");
          props.onRewound?.({ path: props.path, entryId: msg.userEntryId || msg.entryId });
          settleRequest(msg.id, { ok: true });
          break;
        case "regenerate_refused":
          noteOn(msg.entryId, msg.message);
          settleRequest(msg.id, { ok: false, reason: msg.reason, message: msg.message });
          break;
        // The server has our message: it is queued, not merely sent. Until this lands, the row says
        // "Sending…" and offers no Remove — nothing is known to hold it.
        case "send_ack":
          unacked.settled(msg.clientId);
          // The first message went in: the New rows its list showed count as left off.
          settleSeenNew(props.path);
          owner.ack(msg.clientId, msg.queued);
          if (msg.queued) markQueued(setLive, msg.clientId);
          break;
        case "queue":
          // A snapshot minted before a departure reached us must not resurrect that row: the
          // broadcast is the authority, the snapshot only lists what is still held.
          applyQueue(setLive, msg.items.filter((it) => !claimed.has(it.id)));
          break;
        /**
         * A message left the queue, broadcast to EVERY client of the chat with the reason it left.
         * This — not the absence of an id from the next snapshot — is what moves a row, because
         * absence is equally true of a delivery, a Stop, a refusal and another tab's removal.
         *
         * "dropped" is the one that would otherwise hang: an extension `input` handler swallowed
         * the message (the model-policy extension does this when the session's model is off), so
         * no message_start will ever come for it. The row goes and the text comes back, in the tab
         * that sent it — the only tab with anywhere to put it.
         */
        case "setup_changed":
          askReread(props.path);
          break;
        case "queue_item_gone": {
          unacked.settled(msg.itemId);
          const effect = queueGoneEffect(msg.reason);
          // The text to hand back, from the message when it carries one and otherwise from the row
          // we are about to remove. A "dropped" message has no other carrier — no message_start,
          // no queue_cleared, no ack — so if the broadcast ever stops carrying a body, reading our
          // own row keeps the user's words instead of losing them silently.
          const text = msg.text || queuedText(live, msg.itemId);
          // One departure, one restore: a duplicate of this message (a reconnect, a re-send) must
          // not paste the same text into the draft twice.
          owner.gone(msg.itemId, msg.reason);
          const first = !claimed.has(msg.itemId);
          claimed.add(msg.itemId);
          if (effect.row === "delivered") markDelivered(setLive, msg.itemId);
          else markRemoved(setLive, msg.itemId);
          if (effect.row === "delivered") clicks.forget(msg.itemId);
          // A card click that left undelivered: its buttons come back, never the composer (lib/hand-back).
          if (first && effect.restore && clicks.cardOf(msg.itemId) !== undefined && !handedBack.has(msg.itemId)) {
            handedBack.add(msg.itemId);
            handBackSends([{ id: msg.itemId, text }]);
          } else if (first && effect.restore && text && sentHere(props.path, msg.itemId) && !handedBack.has(msg.itemId)) {
            handedBack.add(msg.itemId);
            setRestored({ text });
            announce(
              msg.reason === "dropped"
                ? "That message was handled without being sent. It's back in the composer."
                : "That message couldn't be sent. It's back in the composer.",
            );
          } else if (msg.reason === "removed" && !removing().includes(msg.itemId)) {
            // Somebody else's tab (or another window of ours) took it back: say so here too, but
            // stay quiet when our own removal is in flight — its ack is about to say it better.
            announce("Removed from the queue.");
          }
          break;
        }
        /**
         * The requester's own ack for ITS removal. It settles the request and nothing else: a
         * Delete is a DISCARD, so the message does NOT come back to the composer. That is the
         * whole difference between Delete and Stop — Stop takes the queue back to be edited and
         * re-sent (`queue_cleared` owns that restore), Delete says this message should never be
         * sent, and silently re-pasting it into the draft would undo the user's gesture.
         *
         * The `text` on this message names what the server removed; it is not an instruction to
         * put it anywhere. The row itself already left with the broadcast above.
         */
        case "queue_removed":
          markRemoved(setLive, msg.itemId);
          // A Stop's retraction says its own words (abort).
          if (!retracting.has(msg.itemId)) announce("Removed from the queue.");
          settleRequest(msg.id, { ok: true });
          break;
        case "queue_remove_refused": {
          const words = queueRemoveRefusalText(msg.reason, msg.message);
          // Not a retry state: this message can never be taken back on its own from here.
          if (msg.reason === "shared_queue") setSharedQueue((l) => (l.includes(msg.itemId) ? l : [...l, msg.itemId]));
          // "consumed" is the one refusal that also changes what the row IS: the agent took it.
          if (msg.reason === "consumed") markDelivered(setLive, msg.itemId);
          settleRequest(msg.id, { ok: false, reason: msg.reason, message: words });
          break;
        }
        // A rewind landed. The server has already broadcast the new branch's hello (and mode), so
        // the thread is reset; what's left is the rewound message, which goes ahead of the draft.
        case "rewound": {
          // A message another session sent comes back as its body: the header line is the
          // model's, not words to send again (§chat.timeline/rewind).
          const editorText = msg.editorText ? handBackText(msg.editorText) : msg.editorText;
          batch(() => {
            setFeed(feedOnReset()); // they belonged to the turns just abandoned
            setCommandRows([]);
            if (editorText) setRestored({ text: editorText });
          });
          announce(editorText ? "Rewound. Your message is back in the composer." : "Rewound.");
          props.onRewound?.({ path: props.path, entryId: msg.entryId });
          settleRequest(msg.id, { ok: true, text: editorText });
          break;
        }
        // settleRequest announces it: the pane shows the same message inline on its row.
        case "rewind_refused":
          settleRequest(msg.id, { ok: false, reason: msg.reason, message: msg.message });
          break;
        // The hello that carries the compaction row has already arrived; this only settles the ask.
        case "compacted":
          settleRequest(msg.id, { ok: true, tokensBefore: msg.tokensBefore });
          break;
        case "compact_refused":
          settleRequest(msg.id, { ok: false, reason: msg.reason, message: msg.message });
          break;
        case "commands":
          setCommands(msg.commands);
          showUnlisted();
          // No /sandbox command: no extension, and no "sandbox" message is coming.
          if (!msg.commands.some((c) => c.source === "extension" && c.name === "sandbox")) setSandboxState(null);
          // A runtime that outlived its last socket won't report again until something happens,
          // and setStatus isn't replayed: ask it to re-publish (no ssh, no toast), once per hello.
          if (statusAsker.commands(msg.commands)) socket.send({ type: "prompt", text: REMOTE_STATUS_TEXT });
          break;
        case "model":
          modelSwitched(msg.model);
          break;
        // The effective level, after clamping: set_thinking echoes it, and so does a model switch.
        case "thinking":
          clearTimeout(thinkingTimer);
          batch(() => {
            setThinking(msg.level);
            setPendingThinking(null);
            setThinkingError(null);
          });
          break;
        // Rows written outside a turn (mode markers, …). Before hello there is nothing to append
        // to: hello's own items carry them.
        case "append":
          setItems((list) => (list ? appendItems(list, msg.items) : list));
          // A baton sender marker also names the live row it follows, in event order (applyEvent).
          for (const it of msg.items)
            if (it.batonMark?.kind === "sent") {
              queue.push({ type: BATON_SENT_EVENT, by: it.batonMark.by });
              if (!frame) frame = requestAnimationFrame(flush);
            }
          break;
        case "mode":
          setModeState({
            mode: msg.mode,
            minorModes: msg.minorModes,
            strict: msg.strict,
            applies: msg.applies,
            ...(msg.saveMode ? { saveMode: msg.saveMode } : {}),
            ...(msg.memory ? { memory: msg.memory } : {}),
            ...projectPart(msg),
          });
          break;
        // This chat's memory (§chat.composer/memory-status): only while it is on, or the turn it goes off.
        case "memory_status":
          setMemoryStatus(msg.status.state === "off" ? null : msg.status);
          break;
        case "code":
          setCode(codeView(msg));
          break;
        // Before its hello: this start is slow because a merge queue step holds the agents' CPU, so the note over the
        // transcript's end says why in place of Connecting (§chat.transcript/instant-open).
        case "start_slow":
          setStartSlow(true);
          break;
        // A card was raised, revised or answered: shown now, not at the next poll.
        case "cards_changed":
          raisedCards?.refresh();
          break;
        case "sandbox":
          setSandboxState({ on: msg.on, ...(msg.state ? { state: msg.state } : {}), enforcement: msg.enforcement, status: msg.status });
          break;
        case "chat_profile":
          setChatProfile(msg.state);
          break;
        case "profile": {
          const { type: _t, ...info } = msg;
          profileHold.said(info);
          props.onProfile?.(info);
          if (info.locked) setProfileRace(null);
          break;
        }
        case "claude_login":
          clearTimeout(loginUnsaid);
          loginUnsaid = undefined;
          setClaudeLogin(msg.login);
          // It follows the profile's place after a hello: no profile said by now means none.
          profileHold.settled();
          break;
        case "event":
          // A design's page and state go to its card and the Gallery, never into the turn's rows.
          if (isDesignEvent(msg.event)) {
            designEvent(props.path, hostOf(props.path), msg.event);
            break;
          }
          // A playbook run's new state goes to its docked card, never into the turn's rows.
          if (isPlaybookRunEvent(msg.event)) {
            playbookRunEvent(props.path, hostOf(props.path), msg.event.run);
            break;
          }
          // Wire 1 or 2 alike (an older server never sends 2): in the contract's words, the entry a
          // message was written as inside its end.
          {
            const events = liveEventsOf(msg as V1EventFrame | V2EventFrame);
            queue.push(...events);
            if (events.some(savesRow)) noteSavedRows(props.path);
          }
          if (!frame) frame = requestAnimationFrame(flush);
          break;
        case "ui_request": {
          const req = isObj(msg.request) ? msg.request : {};
          if (!req.fireAndForget && !UI_DIALOG_METHODS.includes(str(req.method) ?? "")) {
            // A TUI-only interface: answer so the command isn't left waiting, and say so.
            socket.send({ type: "ui_response", id: msg.id, value: null });
            setCommandRows((rows) => (rows.length ? [...rows.slice(0, -1), { ...rows[rows.length - 1]!, tui: true }] : rows));
          } else if (!req.fireAndForget) setDialogs((d) => [...d, { id: msg.id, request: msg.request }]);
          else if (req.method === "notify" && str(req.message)) notice(str(req.message)!);
          // The remote extension's JSON status feeds the connection chips; any other setStatus
          // (its own "remote" key included) is TUI chrome, often ANSI-coded: nothing to show.
          else if (req.method === "setStatus" && req.statusKey === REMOTE_STATUS_KEY) reportRemoteStatus(props.path, req.statusText);
          break;
        }
        // Someone else answered that dialog (another tab, or the Overseer): it is no longer ours to ask.
        case "ui_resolved":
          setDialogs((d) => d.filter((x) => x.id !== msg.id));
          break;
        case "error":
          // A turn error naming a send settles it (a refusal hands its text back below).
          if (msg.code !== "refused") unacked.settled(msg.clientId);
          if (pendingModel()) modelFailed(msg.message, msg.code);
          if (pendingThinking()) thinkingFailed(msg.message);
          // Something other than a send, refused because the starting chat already holds the most a
          // connection may send meanwhile (shared/chat-frame): only that one thing wasn't done. The
          // chat is still starting and what it holds still goes, so nothing comes back and it is no
          // start failure. A model or thinking switch says it in its own banner (above).
          if (msg.message === CHAT_HOLD_FULL_OTHER_TEXT) {
            if (!modelError() && !thinkingError()) {
              toast(msg.message);
              announce(msg.message);
            }
            break;
          }
          switch (msg.code) {
            case "busy":
            case "recent":
              restoreUnsent();
              socket.close();
              props.onRefused(msg.code, msg.message);
              return;
            // A send the server turned down for a reason it states (a baton session held by
            // someone else): the words as they are, the draft back in the box, the socket kept, no
            // turn failure. The composer's own blocked reason says the same once the list catches up.
            case "refused":
            {
              // A command it names makes no user row: its text comes back from here (a click: its card).
              const named = unacked.take(msg.clientId, handedBack);
              const taken = handBackSends(named ? [named] : []);
              // Refused before the hello, the chat never had it: its row goes, as the text is back. So does the row of
              // one the chat may have had (its link dropped and stayed down): the next hello shows it if it arrived.
              const unopened = errorHandsBack(untrack(wait)) !== null;
              if ((unopened || msg.maybeSent) && msg.clientId) {
                const id = msg.clientId;
                setLive(produce((s) => void (s.entries = s.entries.filter((e) => !(e.kind === "user" && e.id === id)))));
              }
              if (msg.profileRunning) setProfileRace({ label: profileInfo()?.profile?.label ?? "This profile", running: msg.profileRunning });
              // A refusal of one of this pane's sends by its id gives back that send alone: the others
              // may still be on their way (a starting chat's hold took them before it filled, server/ws.ts).
              if (!named) restoreUnsent();
              // A refused Stop: the turn runs on, and the button comes back with the words below.
              if (live.stopping) setLive("stopping", false);
              // Only a refused send has a clientId; a refused Stop or model pick leaves the running turn alone.
              if (msg.clientId && !live.entries.some((e) => e.kind === "assistant")) setLive("running", false);
              // The starting chat already holds the most a connection may send meanwhile: no start
              // failure, and the chat may take a while yet, so the composer's strip says it now.
              if (msg.message === CHAT_HOLD_FULL_TEXT) {
                setSizeNote({ icon: "attention", text: msg.message });
                announce(msg.message);
                return;
              }
              // Before this connection's hello it is usually the chat failing to open (its retry
              // included, server/ws.ts): quiet here, said by the start failure that follows, or by
              // the hello when the chat opens after all, as on a version refusal (lib/error-feed).
              const step = feedOnRefused(untrack(feed), { message: msg.message, beforeHello: unopened, back: taken.length });
              setFeed(step.feed);
              sayFeed(step.says);
              return;
            }
            case "reloaded": {
              // Its code state was that process's: the next hello says the new one's (never a stale "Reloading").
              setCode(null);
              // The chat is going (a reload, a stop): this socket's sends the server never took can't
              // be refused back to it any more (the pane reconnects under a new id), so they come back now.
              handBackSends(unacked.takeAll(handedBack), "That message couldn't be sent. It's back in the composer.");
              // The Overseer's runtime can be replaced by a clear in another tab: its route may now
              // name a new file, and reconnecting here would reopen the old one.
              if (props.overseer) {
                socket.close();
                props.overseer.onReloaded();
                return;
              }
              // So can a project overseer's: open whichever conversation is current now.
              if (props.projectOverseer) {
                socket.close();
                props.projectOverseer.onReloaded();
                return;
              }
              socket.reconnect();
              return;
            }
            // Permanent (the session's cwd is gone): one banner, no retry loop. The socket layer
            // already refuses to reconnect on close 4422; closing here covers a server that sends
            // the message without the close code.
            case "config":
              restoreUnsent();
              socket.close();
              setConfigError(msg.message);
              setLive("running", false);
              return;
            default: {
              // Before this connection's hello the chat didn't open (it failed to start, the
              // server's one retry included): what the server never acknowledged goes back to the
              // composer, "This chat didn't start." says so (lib/error-feed), and the socket retries.
              const failed = errorHandsBack(untrack(wait));
              const back = failed !== null ? takeBackUnsent(failed) : 0;
              // Not a start failure after all: what came back (here or by a quiet refusal) is said as before.
              const sayBack = () => {
                if (back + (untrack(feed).heldBack ?? 0) > 0) announce(UNSENT_WORDS);
                setFeed((f) => (f.heldBack ? { ...f, heldBack: 0 } : f));
              };
              if (modelError() || thinkingError()) {
                sayBack();
                break; // shown as the switch's banner
              }
              // A refused switch of Claude login is its own banner, never a turn failure.
              if (msg.message.startsWith(LOGIN_UNCHANGED)) {
                sayBack();
                setLoginError(msg.message.slice(LOGIN_UNCHANGED.length).trim());
                announce(msg.message);
                break;
              }
              // The front door may have moved this tab to a host that doesn't hold this session:
              // the reconnect's "not found" is no turn error then. Ask for the host check now and
              // keep "Reconnecting"; the view is replaced when the change is confirmed.
              if (mayBeHostMove(msg, everOpened(), !hostOf(props.path), meshOn())) {
                sayBack();
                holdNotFound(msg.message);
                break;
              }
              turnFailed(msg.message, msg.provider, failed !== null, back, msg.model);
            }
          }
          break;
      }
    },
  });
  /** The chat's socket: with sending off nothing goes out on it, whatever asks (§mesh.compatibility/read-only);
      nor does a frame over the chat limit, whatever path forgot to say so first (lib/frame-size). */
  const socket = { ...connection, send: (msg: unknown) => !hostGate() && !frameTooBig(msg) && connection.send(msg) };

  // An archived chat opens on its file's rows and holds no socket: asleep, and nothing wakes it until
  // it is unarchived (§chat.transcript/instant-open, "An archived chat"). One archived while open is
  // told `closed` by the server, which puts it to sleep the same way.
  if (archivedAtOpen) {
    setWait(waitAtOpen(true));
    socket.close();
  } else {
    // Any other chat's first connect is a wake: what the tab asks before its hello is held for the
    // connection, as it opens, and the composer's controls work meanwhile (lib/chat-wait waitAtOpen).
    setWait(waitAtOpen(false));
  }

  // ---- A chat closed while its tab is open (§chat.transcript/instant-open) ------------------
  /** What this tab asked of its chat while no connection was open: written, in order, the moment
      one opens (§chat.transcript/send-while-starting). A WebSocket still connecting takes no frame. */
  const outbox = new Outbox(props.path);
  /** Row requests in the outbox: their answer can't be lost to a connection change before they go. */
  const heldRequests = new Set<string>();
  /** Reads that wait for the woken chat's hello (the mode menu's lists): nothing to deliver. */
  const readers = new WakeQueue();
  /** The list said the server no longer holds the chat since it closed (lib/chat-wait heldWhileAsleep). */
  let sawGone = false;
  /** Something needs the chat: connect, which starts it again. Never an archived chat. */
  const wake = () => {
    if (!mayWake(untrack(wait), untrack(archived))) return;
    setWait(waitOnWake(untrack(wait)));
    socket.retry();
  };
  /** Whether what the tab asks now goes into the outbox: asleep, woken with no connection open yet,
      or behind frames already kept (they go in order). */
  const holding = () => holdsSends(untrack(wait), outbox.size);
  /** Kept for the connection that wakes the chat, which this starts. */
  const hold = (frame: Frame) => {
    outbox.push(frame);
    wake();
  };
  /** The outbox, onto the connection that just opened; its sends are that connection's to answer. */
  const deliverHeld = () => {
    const conn = untrack(wait).conn;
    for (const frame of outbox.take()) {
      if (!socket.send(frame)) break;
      const { type, clientId, text } = frame;
      if ((type === "prompt" || type === "steer") && typeof clientId === "string") {
        unacked.sent(clientId, typeof text === "string" ? text : "", conn);
        beforeHello.add(clientId);
      }
    }
    heldRequests.clear();
  };
  /** Resolves once this tab's chat is open: at once, or at the hello of the chat it wakes; rejects when the tab gives up. */
  const chatReady = (): Promise<void> =>
    holding()
      ? new Promise((resolve, reject) => {
          readers.hold(resolve, { dropped: () => reject(new Error("The chat didn't start")) });
          wake();
        })
      : Promise.resolve();
  /** A message for the chat: kept for the connection that wakes it while none is open, else on the socket. */
  const chatSend = (msg: Record<string, unknown>): boolean => {
    if (!holding()) return socket.send(msg);
    hold(msg);
    return true;
  };
  /** Nothing the tab held for a start that is over runs: the reads a menu asked for are refused, and a request still
      held is settled as unanswered. Sends are the person's to keep — asleep, they are the retry. */
  const giveUpStart = () => {
    readers.drop();
    for (const id of [...heldRequests]) {
      heldRequests.delete(id);
      settleRequest(id, { ok: false, reason: "disconnected", message: "The chat didn't start. Try again." });
    }
  };
  /** The tab gave up connecting (or Stop before anything went): what the outbox kept never goes;
      its sends' rows go back to the composer, its requests are refused. */
  const giveUpWake = () => {
    const sends = sendsOf(outbox.take());
    const ids = new Set(sends.keys());
    giveUpStart();
    if (!ids.size) return;
    // A "/word" waiting for the command list has no row: its text comes back from its frame.
    const rowless = [...sends].filter(([id]) => !handedBack.has(id) && !live.entries.some((e) => e.kind === "user" && e.id === id));
    const rows = unsentRows(live, handedBack);
    for (const r of rows) if (r.id) handedBack.add(r.id);
    for (const [id] of rowless) handedBack.add(id);
    handBackSends([...rows, ...rowless.map(([id, text]) => ({ id, text }))]);
    unlisted.drop(ids);
    setLive(produce((s) => void (s.entries = s.entries.filter((e) => !(e.kind === "user" && e.id && ids.has(e.id))))));
    if (!live.entries.some((e) => e.kind === "assistant")) setLive("running", false);
  };
  // A view coming back to a chat while a message of this tab's is on its way there shows it as
  // sending until the chat's own rows say where it is (§chat.transcript/send-while-starting).
  for (const [id, text] of sendsOnTheWay(props.path)) addPendingPrompt(setLive, text, [], [], id);
  // A courier's refusal while this view is open comes back to this composer.
  const stopTakingBack = takeBackHere(props.path, (texts, ids) => {
    const gone = new Set(ids);
    setLive(produce((s) => void (s.entries = s.entries.filter((e) => !(e.kind === "user" && e.id && gone.has(e.id))))));
    setRestored({ text: texts.join("\n\n") });
  });
  // Closing with something still owed an answer (§chat.transcript/send-while-starting): the
  // connection, open or still connecting, goes to a courier with what the outbox kept and the sends
  // on it unanswered, so they are delivered and a refusal still comes back to the draft.
  onCleanup(() => {
    stopTakingBack();
    const frames = outbox.take();
    const w = untrack(wait);
    // A card click is never put back by the courier (lib/hand-back): only typed sends are held for it.
    const held = new Map([...(w.open ? unacked.of(w.conn) : new Map<string, string>())].filter(([id]) => clicks.cardOf(id) === undefined));
    if (!frames.length && !held.size) return;
    courier(props.path, frames, held, chatCourier, socket.release() ?? undefined);
  });
  createEffect(on(socket.status, (status) => (status === "failed" || status === "closed") && !untrack(wait).asleep && giveUpWake(), { defer: true }));
  // Brought to the front (a workspace tab), a chat that slept is being opened: start it, as a send would.
  const inFront = createMemo(() => props.front?.() ?? true);
  createEffect(on(inFront, (front) => front && wake(), { defer: true }));
  // Someone else opened the chat meanwhile (another tab, a worker's report): connect to it.
  createEffect(
    on(
      () => !!props.summary?.()?.chat,
      (held) => {
        if (!untrack(wait).asleep) return;
        const r = heldWhileAsleep(sawGone, held);
        sawGone = r.sawGone;
        if (r.connect) wake();
      },
      { defer: true },
    ),
  );

  // ---- Session requests: rewind, regenerate, remove a queued message ------------------------
  /**
   * Every request this socket makes that the server answers by id, in ONE map. The server answers
   * only the socket that asked, so a reply that names an id nobody here is waiting for is somebody
   * else's or an echo, and is ignored. Every refusal is announced from here, whoever asked (the
   * Timeline row and the message strip show the same sentence inline), so the live region says
   * each one exactly once.
   */
  type RequestKind = "rewind" | "regenerate" | "queue_remove" | "compact";
  /** What a request settles as. `text` is a rewind's message, on its way to the composer;
      `tokensBefore` a compaction's count of what it summarized. */
  type ActionResult = { ok: true; text?: string; tokensBefore?: number } | { ok: false; reason: string; message: string };
  const requests = new Map<string, { kind: RequestKind; resolve: (result: ActionResult) => void }>();
  let requestSeq = 0;
  /** How many of each kind are waiting, reactively: a strip greys its own action while one is out. */
  const [pending, setPending] = createSignal<Record<RequestKind, number>>({ rewind: 0, regenerate: 0, queue_remove: 0, compact: 0 });
  const countPending = () => {
    const n: Record<RequestKind, number> = { rewind: 0, regenerate: 0, queue_remove: 0, compact: 0 };
    for (const r of requests.values()) n[r.kind]++;
    setPending(n);
  };
  const settleRequest = (id: string, result: ActionResult) => {
    const waiting = requests.get(id);
    if (!waiting) return;
    if (!result.ok) announce(result.message);
    requests.delete(id);
    countPending();
    waiting.resolve(result);
  };
  /** A dropped connection takes its answers with it; the reconnect's hello shows what happened. */
  const dropRequests = () => {
    for (const id of [...requests.keys()])
      if (!heldRequests.has(id))
        settleRequest(id, { ok: false, reason: "disconnected", message: "The connection dropped. Check the thread, then try again." });
  };
  createEffect(on(socket.status, (status) => status !== "open" && dropRequests(), { defer: true }));
  // A connection that ends waits for its own hello again; one that ends before its hello (its chat
  // didn't start) hands back what it never acknowledged (§chat.transcript/instant-open).
  createEffect(
    on(
      socket.status,
      (status) => {
        const { next, handBack } = waitOnStatus(untrack(wait), status, untrack(everOpened));
        if (handBack !== null) handBackUnsent(handBack);
        setWait(next);
      },
      { defer: true },
    ),
  );
  onCleanup(dropRequests);
  const refuseHere = (reason: string, message: string): ActionResult => {
    announce(message);
    return { ok: false, reason, message };
  };
  /** Sends a request and waits for its answer. The id is minted here, so no caller can collide. */
  const ask = (kind: RequestKind, message: Record<string, unknown>): Promise<ActionResult> => {
    const id = `${kind}-${++requestSeq}`;
    return new Promise((resolve) => {
      // A chat closed while quiet: the request goes on the connection that wakes it, as it opens.
      if (holding()) {
        heldRequests.add(id);
        hold({ ...message, id });
      } else if (!socket.send({ ...message, id })) return resolve(refuseHere("disconnected", "Not connected. Try again once it reconnects."));
      requests.set(id, { kind, resolve });
      countPending();
    });
  };
  /**
   * A refusal code from a server that may be newer than this build: anything it doesn't know is
   * "internal", which is what the copy for an unrecognized failure already says.
   *
   * This list MIRRORS `RewindRefusal` and has to grow with it. "queued" is the one that shows why:
   * `steer()` awaits the extension input handlers before the message is queued, so a message can
   * still be on its way out after the turn it meant to interrupt has ended — `isStreaming` false,
   * something genuinely pending — and a rewind allowed in that window delivers it into the NEW
   * branch. The client cannot detect that state, which is exactly why it must not be folded into
   * `rewindBlocked()`: the server refuses and the WORDS SHOWN ARE THE SERVER'S `message`, not
   * anything derived from this code, so a stale entry here mislabels the reason without ever
   * changing the sentence the user reads.
   */
  const asRewindRefusal = (reason: string): RewindRefusal | "disconnected" => {
    const known: (RewindRefusal | "disconnected")[] = [
      "streaming",
      "compacting",
      "busy",
      "recent",
      "not_on_branch",
      "cancelled",
      "queued",
      "internal",
      "disconnected",
    ];
    return known.find((k) => k === reason) ?? "internal";
  };
  const rewindBlocked = (): "streaming" | "compacting" | "not-offered" | null =>
    !modelCapabilities(model()).editFrom ? "not-offered" : compacting() ? "compacting" : live.running ? "streaming" : null;
  const rewind = async (entryId: string): Promise<RewindResult> => {
    // The server refuses these too; answering here saves the round trip. Never auto-abort.
    const block = rewindBlocked();
    const refuse = (reason: "streaming" | "compacting", message: string): RewindResult => {
      announce(message);
      return { ok: false, reason, message };
    };
    if (block === "streaming") return refuse(block, "Stop the turn first, then rewind.");
    if (block === "compacting") return refuse(block, "Wait for compaction to finish, then rewind.");
    if (block === "not-offered") {
      announce(ANTIGRAVITY_REWIND_REASON);
      return { ok: false, reason: "internal", message: ANTIGRAVITY_REWIND_REASON };
    }
    const result = await ask("rewind", { type: "rewind", entryId });
    return result.ok ? { ok: true, text: result.text ?? "" } : { ok: false, reason: asRewindRefusal(result.reason), message: result.message };
  };
  onCleanup(() => noteLinks(props.path, null));
  props.onRewindControl?.({ path: props.path, blocked: rewindBlocked, rewind });
  onCleanup(() => props.onRewindControl?.(null));

  // ---- Per-message actions ------------------------
  /**
   * The last refusal, kept on the message it was about. The announcement already said it once
   * (settleRequest); this is the record on the row, so a user who looked away still finds out why
   * nothing happened. One at a time: a second attempt anywhere replaces it.
   */
  const [actionNote, setActionNote] = createSignal<{ entryId: string; text: string } | null>(null);
  const noteOn = (entryId: string | undefined, text: string) => setActionNote(entryId && text ? { entryId, text } : null);
  /** Queued messages with a removal out, by id, so only that row greys. */
  const [removing, setRemoving] = createSignal<string[]>([]);

  const [forking, setForking] = createSignal(false);
  const forkFrom = async (entryId: string) => {
    if (forking()) return;
    setForking(true);
    setActionNote(null);
    try {
      const host = hostOf(props.path);
      const made = await forkSession(props.path, entryId);
      announce("Opened a fork. The original conversation is unchanged.");
      location.hash = sessionHrefOn(host, made.path);
    } catch (error) {
      const text = error instanceof Error ? error.message : "Couldn't fork this reply.";
      noteOn(entryId, text);
      announce(text);
    } finally {
      setForking(false);
    }
  };

  /** What every strip in this chat is judged by. Reactive by construction: a turn starting, a
      compaction, a model switch or a reconnect re-enables the actions in place. */
  const actionState = (wake = false, link = false, topic = false, tourNotice = false): ActionState => ({
    chat: true,
    live: false, // a ChatView only exists for a session Sova may write to
    streaming: live.running,
    compacting: compacting(),
    // Rewind and Regenerate both move the branch on the same runtime, and the server has no
    // mutex between them: one in flight blocks the other, not just another of its own kind.
    pending: forking() || pending().rewind + pending().regenerate > 0,
    paused: blocked()?.text ?? null,
    wake,
    tourNotice,
    link,
    topic,
  });

  /** Regenerate: the server walks back to the user message that started this reply, rewinds to
      just before it and re-prompts its stored text and images with the session's CURRENT model.
      The composer is never touched — what you are half-way through typing is not part of this. */
  const regenerate = async (entryId: string) => {
    const press = presses.take();
    setActionNote(null);
    const result = await ask("regenerate", { type: "regenerate", entryId });
    if (result.ok) focusComposerAfter(press);
    else noteOn(entryId, result.message);
  };

  /**
   * Where focus goes once a branch move lands: the composer. The strip that was pressed is gone —
   * a rewind takes its message off the branch and a regenerate resets the thread to a fresh hello
   * — and the composer is where the next thing happens (a rewind has just put the message there).
   * Without this, a keyboard user is dropped on <body> and has to Tab from the top of the pane.
   */
  const focusComposer = () => queueMicrotask(() => composerInput()?.focus());
  const composerInput = () => document.getElementById(paneId("composer-input"));
  /** The press behind a send made on the user's behalf, read before it moved focus. */
  const presses = createPressTracker((e) => notePress(e, composerInput()));
  onCleanup(presses.dispose);
  /** The Quick Actions trigger's press, held from the menu opening to its pick. */
  let quickActionPress: SendPress | null = null;
  /**
   * After a send made for the user (a quick action, a card's button, a panel's Send, Regenerate):
   * the composer's own Send rule (§chat.composer/focus). A key, a mouse or a pen puts focus back
   * in the box; a tap only when the box had it with the keyboard up, else a still-focused box is
   * blurred so a keyboard that was down stays down. Rewind keeps focusComposer: it leaves text to edit.
   */
  const focusComposerAfter = (press: SendPress | null) =>
    queueMicrotask(() => {
      const el = composerInput();
      if (refocusAfterSend(press)) el?.focus();
      else if (el && document.activeElement === el) el.blur();
    });

  /** Rewind from a message's own strip: the same request the Timeline makes, with the refusal
      kept on this row as well as announced. */
  const rewindFrom = async (entryId: string) => {
    setActionNote(null);
    const result = await rewind(entryId);
    if (result.ok) focusComposer();
    else noteOn(entryId, result.message);
  };

  /** The session's id, for Share. A memo: the summary is a new object on every list read, and every
      strip's items read this. */
  const shareId = createMemo(() => props.summary?.()?.id);
  /** What extensions add under this chat's replies: asked once when it opens and once when a run
      ends, only of extensions that add to replies (lib/reply-place). */
  const additions = useReplyAdditions({ session: shareId, local: createMemo(() => !hostOf(props.path)), running: () => live.running });
  /** What each delivered message offers here: the reply place. Sova's own built-in first: Copy is
      ours alone; the rest are requests with a reason when they can't act, never a button that
      quietly does nothing. What extensions add comes after it. */
  // Copy the last reply (a key or the palette, commands/chat-acts): the text the last reply's own Copy takes.
  createEffect(() => {
    const path = props.path;
    onCleanup(registerReplies(path, () => lastReplyText(items() ?? []), () => hasReplyText(items() ?? [])));
  });
  const chatActions: ReplyPlace = {
    builtIns: [{ id: "sova.message-actions", items(strip) {
      // Sharing off on the session's host (§mesh.public/sharing-off): no Share on a message.
      return actionsFor(strip.role, { copyable: copyable(strip), caps: modelCapabilities(model()) }).filter((kind) => kind !== "share" || !sharingOffHere(hostOf(props.path))).map((kind): MessageActionItem => {
        switch (kind) {
          case "copy":
            return { kind, reason: null, run: async () => void (await copyText(strip.text, COPIED)) };
          case "share": {
            const id = shareId();
            return { kind, reason: id ? null : SHARE_WAIT_REASON, run: () => void (id && (location.hash = shareHref(id, { host: hostOf(props.path), from: strip.entryId }))) };
          }
          case "fork":
            return { kind, reason: actionReason("fork", actionState()), run: () => forkFrom(strip.entryId) };
          case "rewind":
            return { kind, reason: actionReason("rewind", actionState()), run: () => rewindFrom(strip.entryId) };
          case "regenerate":
            return {
              kind,
              reason: actionReason("regenerate", actionState(!!strip.fromWake, !!strip.fromLink, !!strip.fromTopic, !!strip.fromTourNotice)),
              run: () => regenerate(strip.entryId),
            };
        }
      });
    } }],
    note: (entryId) => (actionNote()?.entryId === entryId ? actionNote()!.text : null),
    added: additions.added,
    runChip: additions.runChip,
  };

  /** A message of ours that hasn't been delivered: one Remove, by the id the server knows it by.
      A row with no id (sent before this build, or by a client that minted none) offers nothing —
      there is no truthful way to name it to the server. */
  // Only a row the server can still take back (Queued, a steer handed to the agent included) has one
  // (§chat.transcript/a-queued-message): a Sending… row draws none (lib/queue-actions.ts).
  const queueActions = (row: { id?: string; state: LiveUserState; text: string; handed?: boolean }): MessageActionItem[] =>
    queueRowActions(row, { removing: removing(), sharedQueue: sharedQueue(), remove: (id) => void removeQueued(id) });

  const removeQueued = async (id: string) => {
    if (removing().includes(id)) return;
    setRemoving((l) => [...l, id]);
    try {
      // The answer does the work, and it comes in two halves: `queue_item_gone` is broadcast, so
      // the row leaves every tab including this one, while `queue_removed` is ours alone and only
      // settles this request (a removal is a discard: the text never comes back). A refusal says why, and for
      // "consumed" leaves the row as the delivered message it turned out to be.
      await ask("queue_remove", queueRemoveFrame(id));
    } finally {
      setRemoving((l) => l.filter((x) => x !== id));
    }
  };

  const answer = (id: string, value: unknown) => {
    // An answer over the chat limit (a pasted editor text): nothing goes, and the dialog stays with it.
    if (frameTooBig({ type: "ui_response", id, value })) {
      toast(ANSWER_TOO_BIG);
      announce(ANSWER_TOO_BIG);
      return;
    }
    socket.send({ type: "ui_response", id, value });
    setDialogs((d) => d.filter((x) => x.id !== id));
  };

  /**
   * An archived session's pane, in a workspace or on its own (§chat.transcript/instant-open, "An
   * archived chat"): archiving closes the chat quietly and nothing reopens it, so the pane says that
   * one true thing (Archived, with Unarchive in place of Send) instead of a disconnected banner. Its
   * rows stay readable, which is what makes elimination reversible.
   */
  const archivedPane = archived;

  /** Whether the operator holds this baton session's baton, from its strip; undefined until it has read. */
  const [batonMine, setBatonMine] = createSignal<boolean | undefined>(undefined);
  /** Why nobody writes here at all: another holds the baton, or it is an extension's check chat (§app.extensions/check-chats). */
  const closedGate = (): ComposerReason | null => {
    if (props.summary?.()?.checkChat) return { icon: "eye", text: CHECK_CHAT_REFUSAL };
    const g = batonComposerGate(props.summary?.()?.baton, batonMine());
    return g && { icon: g.ended ? "check" : "clock", text: g.text };
  };
  /** Whether the list is here at all, as its own boolean: `blocked` is read by every message's
      action strip, so reading the list itself there rebuilt every strip's buttons on each change
      of the list (an append, a turn-end reload, each chunk of a tail-first hello's history). */
  const listHere = createMemo(() => !!items());
  /** The connection's own reason to wait, or null (lib/chat-wait waitReason). A start the server called slow
      (§chat.transcript/instant-open) says why instead, while its hello is still to come: the note and the composer's
      quiet reason both read it, so assistive technology hears the same words the eye sees. */
  const waitingReason = (): ComposerReason | null => {
    const reason = waitReason(socket.status(), wait()) ?? (listHere() ? null : waitReason("connecting", wait()));
    return slowStartReason(reason, { slow: startSlow(), ready: wait().ready });
  };
  // Offer cards (§chat.offers/card): an ordinary chat's, read from the server, again after each turn.
  const offers = props.overseer || props.projectOverseer ? undefined : createOfferControls(() => props.path, (c) => !!c.toolCallId, () => !archivedPane() && !closedGate() && !hostGate());
  if (offers) createEffect(on(() => live.running, (now, before) => void (before && !now && offers.refresh()), { defer: true }));
  // Transcript cards (§chat/transcript-cards): an ordinary chat's, read from the server, again after each turn.
  // A card's view stages text at the end of the draft (§chat.transcript-cards/view-api), as `staged` below. Its text comes
  // through lib/offered-text; the choices of Sova's own cards don't.
  const [stagedText, setStagedText] = createSignal<{ text: string; offered?: true } | null>(null);
  const raisedCards =
    props.overseer || props.projectOverseer
      ? undefined
      : createCardControls(() => props.path, () => !archivedPane() && !closedGate() && !hostGate(), {
          stage: (text, byView) => setStagedText({ text, ...(byView ? { offered: true } : {}) }),
          session: () => ({ id: props.summary?.()?.id ?? "", title: props.summary?.()?.title ?? "" }),
        });
  if (raisedCards) createEffect(on(() => live.running, (now, before) => void (before && !now && raisedCards.refresh()), { defer: true }));
  const extensionList = useContext(ExtensionsContext);
  // An extension that goes, comes back or is updated: the mode label follows the same list, with no poll of its own.
  if (hostOf(props.path) === null) followExtensionModes<ModeState>({ extensions: extensionList, mode: saidMode, setMode: setModeState, read: async () => (untrack(wait).asleep ? Promise.reject(new Error("asleep")) : getChatMode(props.path)) });
  // The rows extensions add to the + menu (§app.extensions/plus-menu): only in an ordinary chat of this computer's that
  // takes your messages. Not an archived one, one you only read, a linked computer's, an overseer's, the merge queue's own or an extension's check chat.
  const plusSession = createMemo(() =>
    props.overseer || props.projectOverseer ? undefined : composerSession(props.summary?.(), { linked: hostOf(props.path) !== null, archived: archivedPane(), readOnly: !!closedGate() }),
  );
  const plusGroups = createMemo(() => (plusSession() ? menuGroups(extensionList(), "composer") : []), [], { equals: sameGroups });
  const runPlusEntry = async (entry: MenuEntry) => {
    const session = plusSession();
    if (!session) return;
    const said = await runMenuEntry(entry, session);
    toast(said);
    announce(said);
  };
  /** The extensions' cards in what waits for you (§chat.composer/waiting-badge). */
  const waitingCards = createMemo(() =>
    waitingExtensionCards(raisedCards?.open() ?? [], {
      owner: (type) => raisedCards?.type(type)?.ext,
      down: (type) => !!raisedCards && (raisedCards.gone(type) || raisedCards.down(type) !== null),
      changed: (id) => !!extensionList()?.find((e) => e.id === id)?.changed,
    }),
  );
  /** Show in Chat for one: the row of the call that raised it, or its own where it was raised from outside. */
  const jumpToExtensionCard = (id: string) => {
    const call = raisedCards?.card(id)?.toolCallId;
    if (call) return jumpToToolCall(call);
    if (!jumpToEntry(outsideCardRowId(id), props.path)) toast("That card isn't in the transcript on screen.");
  };
  // The merge queue's cards for this chat's branches (one per branch, from Land on): Sova's own, placed like outside cards.
  const queueCards = props.overseer || props.projectOverseer ? undefined : createMergeCards(() => props.summary?.()?.id);
  const outsideCards = createMemo(() => [...(raisedCards?.outside() ?? []), ...(queueCards?.rows() ?? [])]);
  /** The decision the user's next message answers (§chat.merge-queue/decision): the one a choice was picked from, else
      the newest holding a note (what the server attaches when a message names none). The composer's line names it. */
  const heldDecision = createMemo(
    () => heldDecisionOf(queueCards?.cards() ?? [], pickedDecision(props.summary?.()?.id)),
    undefined,
    { equals: (a, b) => a?.id === b?.id && a?.branch === b?.branch && a?.place === b?.place },
  );
  /** The merge thread's own chat: its question no branch chat could carry waits for the user's answer here
      (§chat.merge-queue/asks), held above the message box; the answer names it (its `ak_…` id). */
  const threadRoot = () => (props.summary?.()?.queueChat?.role === "thread" ? (props.summary?.()?.cwd ?? null) : null);
  const [threadView, { refetch: refetchThread }] = createResource(threadRoot, (root) => readQueue(root).catch(() => null));
  createEffect(on([mergeChanged, mergeFeed], () => threadRoot() && void refetchThread(), { defer: true }));
  const threadAsk = createMemo(() => {
    const v = threadView.latest;
    const id = props.summary?.()?.id;
    const ask = v?.thread && (!id || v.thread.session === id) ? v.thread.ask : undefined;
    return ask && ask.onTab && !ask.answered ? ask : null;
  });
  const heldNotes = () => [...(heldDecision() ? [heldComposerLine(heldDecision()!.branch, heldDecision()!.place)] : []), ...(threadAsk() ? [heldAskLine(threadAsk()!.question)] : [])];
  /** The thread's rows with the cards raised from outside the chat placed where they were raised (lib/transcript-placement). */
  // The edits extensions refused here, and its helpers' (§app.extensions/edit-refused): the feed says when they change;
  // for a chat on another computer, each turn's end reads them.
  const editMarks = holdEditMarks(props.path);
  createEffect(on(() => live.running, (now, before) => void (before && !now && hostOf(props.path) && editMarks.refresh()), { defer: true }));
  const threadItems = createHelperRefusalRows(createOutsideCardRows(items, outsideCards, cardInfoRank), () => props.path);
  /** Show in Chat for an offer card (§chat.composer/waiting-dialog): its `offer` call's row (the
      jump's highlight included), else the card where it stands (the tray at the thread's end). */
  const jumpToOffer = (card: OfferCard) => {
    const rows = card.toolCallId ? (items()?.filter((it) => it.toolCallId === card.toolCallId) ?? []) : [];
    rows.sort((a, b) => Number(b.kind === "tool-call") - Number(a.kind === "tool-call"));
    if (rows.some((row) => jumpToEntry(row.id, props.path))) return;
    const el = transcriptRoot(props.path)?.querySelector<HTMLElement>(`[data-offer-id="${CSS.escape(card.id)}"]`);
    if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
    else toast("That card isn't in the transcript on screen.");
  };
  /** The chat has a conversation: a message or reply on screen, or one under way. */
  const started = () => live.entries.length > 0 || !!items()?.some((it) => it.kind === "user" || it.kind === "assistant-text");
  const blocked = (): SendHold | null => {
    if (hostGate()) return { icon: "attention", text: "This page can't send to that host." };
    // A compressed chat reads as any archived chat: its Unarchive unpacks it (§app.session-list/archive-compression).
    // A check chat is closed for good: archived, it still offers no Unarchive.
    if (archivedPane() && !props.summary?.()?.checkChat) return { icon: "archive", text: ARCHIVED_WORDS };
    // A baton session (§app.baton/attribution): the operator writes only while holding the baton.
    const baton = closedGate();
    if (baton) return baton;
    // This tab woke its chat and the chat hasn't said hello yet: what the person asks now goes to the
    // server in order, behind what woke it (a model switch, then Send), and the server applies each
    // before the next (§chat.transcript/send-while-starting). The note still floats (`waitNote`).
    const waking = !!wait().waking;
    // A flip on the new chat's list is still being saved (and the chat rebuilt with it): Send waits,
    // so a first message never goes out on the list before it. Nothing else about the list holds Send.
    if (holdOf(props.path)?.saving) return { icon: "clock", text: SAVING_LINE };
    // Connecting, starting or reconnecting: the words float over the transcript's end (`waitNote`),
    // the composer's reason carries them for assistive technology only (§chat.transcript/instant-open).
    const waiting = composerWait(wait(), waitingReason());
    if (waiting) return waiting;
    if (syncing()) return { icon: "clock", text: "Saving this turn…" };
    if (pendingModel() && !waking) return { icon: "clock", text: "Switching model…" };
    // Any compaction: this chat's /compact (asked, or already running), pi's automatic one, or an
    // extension's. The server would hold a send meanwhile; saying so is better than a queue row.
    if (compacting() || pending().compact > 0) return { icon: "clock", text: COMPACTING_REASON };
    // A chat on Antigravity while its switch is off (this computer's chats only): it stays readable, and says how
    // to send again. The model picker stays open for it (modelControl), since another model is one way on.
    if (antigravityOff()) return { icon: "attention", text: started() ? ANTIGRAVITY_SWITCHED_OFF_KEPT : ANTIGRAVITY_SWITCHED_OFF, kind: "antigravity-off" };
    // Nothing here can answer (lib/account-setup): said before the message is spent, and the text stays in the box.
    const account = unanswerable();
    if (account === "no-account") return { icon: "attention", text: SEND_BLOCK_WORDS[account], kind: account };
    if (account) return { icon: "attention", text: SEND_BLOCK_WORDS[account], kind: account, action: { label: "Open Accounts", run: () => openSettings("accounts", null, { account: "claude" }) } };
    return null;
  };

  /** Why no account can answer this chat on the model it is on, or null. Never over a running turn: its Steer stays. */
  const unanswerable = createMemo(() => (live.running ? null : accountBlock(model(), hostOf(props.path))));
  followAccountSetup(() => unanswerable() !== null);

  /** This chat is on an Antigravity model and Settings → Experimental's switch is off here. */
  const antigravityOff = () => !hostOf(props.path) && isAntigravityRef(model()) && antigravityEnabled() === false;

  /** What the note over the transcript's end says while the chat connects or starts, or null. */
  const waitNote = (): ComposerReason | null => {
    const reason = blocked() ?? (wait().waking ? waitingReason() : null);
    return reason?.quiet ? reason : null;
  };

  // ---- Taking recommendations from an alignment card (§chat.alignment/card) --------------
  /** The card takes ticks, option picks and its button only with align on, in a chat whose mode the user sets
      (not the Overseer's, a project overseer's or a baton session's). Only the socket's own mode
      counts: a mode known before it says (lib/composer-known) never arms answering. */
  const alignAnswerable = () =>
    !props.overseer && !props.projectOverseer && !props.summary?.()?.baton && !props.summary?.()?.projectOverseer && !hostGate() && !!saidMode()?.minorModes.includes("align");
  /** This session's picks that still apply: open questions of each alignment's newest revision. */
  const picks = createMemo(() => (alignAnswerable() ? prunePicks(picksOf(props.path), aligns()) : {}), {}, { equals: samePicks });
  /** Whether the composer holds typed text or an attachment: the card's button then waits. */
  const [hasDraft, setHasDraft] = createSignal(false);
  /** With adversarial review on in this chat: whether its subagent profile names a reviewer (§chat.alignment-review/card).
      Read only while the feature is on; undefined until it answers (the button then stays usable). */
  const [reviewerSet] = createResource(
    () => (chatReview() && alignAnswerable() ? props.path : false),
    async (path) => {
      const info = await getSubagentProfiles(path);
      const current = info.settings.profiles.find((p) => p.id === info.current.id);
      return !!current?.reviewer;
    },
  );
  /** The open cards' triage (§app.decisions/align-triage): read again when a card's version changes. */
  const [triage] = createResource(
    () => {
      if (!alignAnswerable()) return false;
      const key = triageKey(aligns().map((e) => ({ id: e.doc.id, rev: e.doc.rev, open: isOpenDoc(e.doc) && openCount(e.doc) > 0 })));
      return key ? `${props.path}\n${key}` : false;
    },
    async (k) => getAlignTriage(k.slice(0, k.indexOf("\n"))).catch(() => undefined),
  );
  const alignAnswer: AlignAnswer = {
    triage: (doc, rev) => triageOf(triage(), doc, rev),
    on: alignAnswerable,
    current: (id) => aligns().find((e) => e.doc.id === id)?.doc,
    picked: (doc, q) => picks()[doc]?.some((p) => p.q === q && !p.option) ?? false,
    toggle: (doc, q, on) => choosePick(props.path, doc, q, on ? { q } : null),
    pickedOption: (doc, q) => {
      const p = picks()[doc]?.find((x) => x.q === q);
      if (!p) return undefined;
      if (p.option) return p.option.index;
      const question = alignAnswer.current(doc)?.questions.find((x) => x.id === q);
      return question ? recommendedOption(question) : undefined;
    },
    pick: (doc, q, index) => {
      const question = alignAnswer.current(doc)?.questions.find((x) => x.id === q);
      if (index === null || !question) choosePick(props.path, doc, q, null);
      else choosePick(props.path, doc, q, optionPick(question, index));
    },
    tickBlocked: () => (archivedPane() ? blocked()?.text ?? null : null),
    goBlocked: () => {
      const reason = blocked()?.text;
      if (reason) return reason;
      if (live.running) return "Wait for the turn to end.";
      return hasDraft() || pickCount(picks()) > 0 ? "Send or clear your draft first." : null;
    },
    goWithRecommendations: (doc) => {
      if (alignAnswer.goBlocked()) return;
      const press = presses.take();
      if (send(acceptAllMessage(doc), false, [])) {
        clearPicks(props.path, doc);
        focusComposerAfter(press);
      }
    },
    goAhead: (doc) => {
      if (alignAnswer.goBlocked()) return;
      const press = presses.take();
      if (send(goAheadMessage(doc), false, [])) focusComposerAfter(press);
    },
    review: () => chatReview(),
    reviewBlocked: () => alignAnswer.goBlocked() ?? (!reviewerSet.error && reviewerSet() === false ? NO_REVIEWER : null),
    requestReview: (doc, phase) => {
      if (alignAnswer.reviewBlocked?.()) return;
      const press = presses.take();
      if (send(reviewRequestMessage(doc, phase), false, [])) focusComposerAfter(press);
    },
  };
  const composerPicks = createMemo(() => {
    const p = picks();
    // A gathering transcript card's picks join the alignment's (§chat.transcript-cards/answering): one line per card.
    const cp = raisedCards?.picks() ?? {};
    const nCards = Object.keys(cp).length;
    if (pickCount(p) === 0 && nCards === 0) return null;
    const label = [pickCount(p) ? picksLabel(p) : "", nCards ? cardPicksLabel(cp) : ""].filter(Boolean).join("; ");
    return {
      label,
      compose: (text: string) => composeWithPicks(p, [nCards ? cardPicksMessage(cp) : "", text].filter((t) => t !== "").join("\n\n")),
      clear: () => {
        clearPicks(props.path);
        raisedCards?.clearPicks();
      },
      ...(nCards ? { sent: () => raisedCards?.sent(cp) } : {}),
    };
  });

  if (props.overseer?.bindSender) {
    const unbind = props.overseer.bindSender({
      send: (text) => {
        const press = presses.take();
        if (blocked()) return false;
        const sent = send(text, false, []);
        if (sent) focusComposerAfter(press);
        return sent;
      },
      blocked: () => blocked()?.text ?? null,
    });
    onCleanup(unbind);
  }

  // ---- Model switching ------------------------------------------------
  const idOf = (ref: string) => fireworksModelName(ref) ?? ref.slice(ref.indexOf("/") + 1);
  /** Server messages are free text; map the known ones to the spec's copy. */
  const switchErrorBody = (message: string, code?: string) => {
    // Refusal codes reuse the composer's reason copy for the same state.
    if (code === "busy") return "Read only while this session is open in the TUI.";
    if (code === "recent") return "Read only while another process may be writing this file.";
    if (code === "reloaded") return "Reconnecting. Your draft is kept.";
    // Data, not JSX: this runs in a socket handler, outside any reactive owner.
    const credentials = /^No credentials configured for (\S+)/.exec(message);
    if (credentials) return { noCredentials: credentials[1]! };
    if (message.startsWith("Unknown model")) return "pi doesn't know this model. It may have been removed from your config.";
    if (message.startsWith("Cannot switch models while the agent is running")) return "Model changes wait until this turn finishes.";
    return `${message.replace(/\.$/, "")}.`;
  };
  const modelSwitched = (next: string) => {
    const was = pendingModel();
    clearTimeout(modelTimer);
    batch(() => {
      setPendingModel(null);
      setModelError(null);
      setModel(next);
    });
    props.onModel(next);
    if (was || next) {
      const sentence = `Model changed to ${idOf(next)}.`;
      toast(sentence);
      announce(sentence);
    }
  };
  const modelFailed = (message: string, code?: string) => {
    const target = pendingModel();
    if (!target) return;
    clearTimeout(modelTimer);
    batch(() => {
      setPendingModel(null);
      setModelError({ target, from: model(), body: switchErrorBody(message, code) });
    });
  };
  const chooseModel = (ref: string) => {
    if (pendingModel() || ref === model() || live.running || blocked()) return;
    if (!chatSend({ type: "set_model", ref })) return;
    setModelError(null);
    setPendingModel(ref);
    clearTimeout(modelTimer);
    modelTimer = setTimeout(() => modelFailed("The server didn't confirm the switch."), 15_000);
  };
  // ---- Thinking level --------------------------------------
  /** The server sends free text here too; map the two refusals it can answer with. */
  const thinkingErrorBody = (message: string) => {
    if (message.startsWith("Cannot change thinking while the agent is running"))
      return "Thinking changes wait until this turn finishes.";
    if (message.startsWith("Unknown thinking level")) return "pi doesn't know this thinking level.";
    return `${message.replace(/\.$/, "")}.`;
  };
  const thinkingFailed = (message: string) => {
    const target = pendingThinking();
    if (!target) return;
    clearTimeout(thinkingTimer);
    batch(() => {
      setPendingThinking(null);
      setThinkingError({ target, from: thinking(), body: thinkingErrorBody(message) });
    });
  };
  const thinkingBlocked = (): string | null => {
    if (live.running) return "Thinking changes wait until this turn finishes.";
    return blocked()?.text ?? null;
  };
  const thinkingControl: ThinkingControl = {
    level: thinking,
    pending: pendingThinking,
    blocked: thinkingBlocked,
    choose: (level: string) => {
      if (pendingThinking() || level === thinking() || thinkingBlocked()) return;
      if (!chatSend({ type: "set_thinking", level })) return;
      setThinkingError(null);
      setPendingThinking(level);
      clearTimeout(thinkingTimer);
      thinkingTimer = setTimeout(() => thinkingFailed("The server didn't confirm the change."), 15_000);
    },
  };

  /** The composer flyout's model panel; the header no longer carries a model trigger. */
  const modelControl: ModelControl = {
    model,
    pending: pendingModel,
    blocked: () => {
      // An Antigravity chat with messages keeps its model (shared/antigravity.ts): a switch would need a replay.
      if (modelLocked(model(), started())) return { title: ANTIGRAVITY_SWITCH_REASON };
      if (live.running) return { title: "Model changes wait until this turn finishes.", body: "Stop or wait, then pick one." };
      return modelPickBlock(blocked(), !!pendingModel());
    },
    choose: chooseModel,
    offers: (ref) => canSwitchModel(model(), ref, started()),
    locked: () => modelLocked(model(), started()),
  };
  /** The login label's panel (§app.claude-logins/switch-login): the server keeps the waiting pick. */
  let loginRead = 0;
  const loginControl: LoginControl = {
    login: claudeLogin,
    info: loginInfo,
    error: loginInfoError,
    refresh: () => {
      const seq = ++loginRead;
      setLoginInfoError(null);
      getChatClaudeAccounts(props.path)
        .then((info) => seq === loginRead && setLoginInfo(info))
        .catch((err) => seq === loginRead && setLoginInfoError(`Couldn't read this device's logins: ${err instanceof Error ? err.message : String(err)}`));
    },
    running: () => live.running,
    context: () => sessionContext()[props.path],
    choose: (id) => {
      if (chatSend({ type: "set_claude_login", login: id })) setLoginError(null);
    },
    cancel: () => {
      chatSend({ type: "set_claude_login", login: null });
    },
  };
  /** The composer foot's mode switch: this chat's WS "mode" state and its session file. */
  const createLimitsHere = () => {
    const s = sandbox();
    return createLimits({ sandboxOn: !!s && sandboxStateOf(s) === "on", remote: !!remote });
  };
  const modeControl: ModeControl = { state: modeState, path: props.path, blocked: () => {
      const r = blocked();
      return r?.quiet ? r.text : null;
    }, ready: chatReady, wake, limits: createLimitsHere, profile: chatProfile, cwd: () => props.summary?.()?.cwd ?? null, model, thinking,
    beforeFirstMessage: () => !!profileInfo()?.pickable && !profileInfo()?.locked,
    scratch: () => !!props.summary?.()?.scratch,
    onPicked: (firstMessage) => {
      setProfilePicks((n) => n + 1);
      if (firstMessage && !drafts.get(props.path)?.trim()) setDraftText(props.path, firstMessage);
    }, onProfilesChanged: () => setProfileWrites((n) => n + 1) };
  /** What the setup card's Tools group re-reads on (§chat.transcript/setup-card-tools): the model, the
      mode triple and each (re)connect, as one string, so only a change of value re-reads (the mode
      signal's objects are new on every "mode" message). */
  const toolsKey = createMemo(() => toolsKeyOf(model(), modeState(), hellos()));
  /** The shield's Sandbox panel: the extension answers with a toast and a
      "sandbox" message. */
  const sandboxControl: SandboxControl = {
    state: sandbox,
    pending: sandboxPending,
    set: (state) => {
      setSandboxPending(state);
      // A chat closed while quiet wakes for it; the switch goes now, and the server opens the chat
      // for it (§chat.transcript/send-while-starting).
      wake();
      setSandbox(props.path, state)
        .then((r) => {
          if (r.outcome === "skip") toast("Sandbox unchanged: another writer has this session. Nothing was written.");
          if (!r.sandbox) return;
          setSandboxState(r.sandbox);
          announce(r.sandbox.status);
          const missing = sandboxOffMissing(state, r.sandbox);
          if (missing) toast(missing);
        })
        .catch((err) => toast(`Sandbox unchanged: ${err instanceof Error ? err.message : String(err)}`))
        .finally(() => setSandboxPending(null));
    },
  };

  // Mirror this session's run state for the sidebar's Busy chip (the list refetches on settle).
  const setMine = (running: boolean | undefined) =>
    setLocalRunning((m) => {
      const next = { ...m };
      if (running === undefined) delete next[props.path];
      else next[props.path] = running;
      return next;
    });
  // The sidebar's Busy chip falls back to the server's `busy`, which is only as fresh as the last
  // list fetch — refresh it when a run STARTS, so the row keeps its dot after you navigate away.
  // (The settle refresh already exists.)
  // A turn known before the socket says is no turn starting here: the seed sets `wasRunning`, and
  // only a start this visit's socket (or a send) makes refreshes the list. setMine mirrors the
  // known value too, so the sidebar's Busy mark doesn't drop out until the hello.
  let wasRunning = untrack(() => live.running);
  createEffect(() => {
    const running = live.running;
    setMine(running);
    if (running && !wasRunning && (untrack(helloed) || !untrack(known).running)) props.onStarted();
    wasRunning = running;
  });

  // What the socket says is what this tab remembers of the chat for its next visit
  // (lib/composer-known); a value only known, never said, is not written back.
  createEffect(() => rememberComposer(cacheKey, { model: saidModel() }));
  createEffect(() => rememberComposer(cacheKey, { thinking: saidThinking() }));
  createEffect(() => rememberComposer(cacheKey, { mode: saidMode() }));
  createEffect(() => helloed() && rememberComposer(cacheKey, { running: live.running }));
  createEffect(() => rememberComposer(cacheKey, { sandbox: saidSandbox() }));
  createEffect(() => rememberComposer(cacheKey, { login: saidLogin() }));
  // The usage readouts follow the login shown, known or said (§app.insights/sidebar-foot).
  createEffect(() => props.onClaudeLogin?.(claudeLogin()));
  onCleanup(() => {
    setMine(undefined);
    setLocalWorking(props.path, undefined);
  });

  // The policy this chat is judged by. Cached app-wide, so the Settings dialog's last save is
  // already here; a policy we couldn't read blocks nothing (the server still refuses).
  void ensureModelPolicy(hostOf(props.path)).catch(() => {});
  /** Why this chat can't send right now — its model is off — or null. */
  const offNow = (): string | null => {
    const ref = model();
    const policy = modelPolicy(hostOf(props.path));
    if (!ref || !policy || modelEnabled(policy, ref)) return null;
    return modelOffLine(ref);
  };

  // The same pane's turn-error state as data (the prop's doc, above): the workspace meta line
  // pairs a word with colour from this, and a pane
  // outside a workspace has nobody to tell — the prop is simply absent there.
  createEffect(() => props.onTurnError?.(turnError()));

  /** `running`: a reply runs, as this tab sees it. `confirm`: the Overseer's confirm card click (that
      card's tool call id); never set by typing. `typed`: the composer's own message, always a steer
      (sendFrame), so a quick second message lands with the first even before this tab sees the run.
      A chat closed while quiet (§chat.transcript/instant-open) takes the message the same way: it
      shows now and goes to the server on the connection that wakes the chat, as it opens
      (§chat.transcript/send-while-starting). A model turned off is said before waking anything. */
  const send = (text: string, running: boolean, attachments: UploadResult[], confirm?: string, typed = false): boolean => {
    // A model turned off in Settings → Models is refused by the server on its way to the provider
    // (server/model-policy.ts). Saying so here keeps the message in the composer instead of
    // spending it on a refusal, and never picks another model for you.
    const offModel = offNow();
    if (offModel) {
      setFeed((f) => feedOnNote(f, offModel, true));
      announce(offModel);
      return false;
    }
    // The id this message is known by from here on: the server echoes it in `send_ack`, lists it
    // in the queue snapshot, and takes it back by it. Minted per send, so two identical messages
    // are still two messages — which is what makes removing the middle one of three possible.
    // "/compact [instructions]" is Sova's builtin: a request with its own answer, not a message.
    setSizeNote(null);
    const compact = compactCommand(text);
    if (compact) return sendCompact(text, compact.instructions, running, attachments.length > 0);
    const clientId = newClientId();
    const held = typed ? (untrack(heldDecision)?.id ?? untrack(threadAsk)?.id) : undefined;
    const frame = sendFrame(text, clientId, { typed, ...(confirm ? { confirm } : {}), ...(held ? { decision: held } : {}) });
    // Over the most a chat message may carry (shared/chat-frame): nothing goes, nothing is held for a
    // waking chat, the text stays in the composer, and its strip says so; Send stays usable.
    if (frameTooBig(frame)) {
      sayTooBig();
      return false;
    }
    if (held) clearPick(untrack(() => props.summary?.()?.id));
    // A click is known as one wherever it is handed back (lib/hand-back).
    if (confirm && frame.type === "prompt") clicks.note(clientId, confirm, text);
    if (holding()) hold(frame);
    else {
      if (!socket.send(frame)) return false;
      unacked.sent(clientId, text, untrack(wait).conn);
      if (!untrack(wait).ready) beforeHello.add(clientId);
    }
    // A "/word" sent before the chat has listed its commands (its first connect): the frame went as
    // any send, and whether it shows as a "Ran" row or a message waits for the list (showUnlisted).
    if (unlisted.hold({ text, clientId, attachments })) return true;
    showSend(text, clientId, attachments);
    return true;
  };

  /** The list came: each "/word" sent before it shows as what it turned out to be, unless it came back meanwhile. */
  const showUnlisted = () => {
    for (const s of unlisted.listedNow((id) => handedBack.has(id) || live.entries.some((e) => e.kind === "user" && e.id === id))) showSend(s.text, s.clientId, s.attachments);
  };

  /** A send, on screen. */
  const showSend = (text: string, clientId: string, attachments: UploadResult[]) => {
    // A known slash command isn't a message to the model (templates and skills expand into other
    // text, extensions may never start the agent): no optimistic bubble or running state, just a
    // local "Ran" row, whether sent idle or as a steer mid-turn (pi runs it either way).
    // Unknown "/words" go through as ordinary messages.
    if (commandOf(text, commands())) {
      const label = text.length > 61 ? `${text.slice(0, 60)}…` : text;
      batch(() => {
        setCommandRows((rows) => [...rows, { label, tui: tuiOnlyCommand(text) !== null }]);
        setResume((n) => n + 1);
      });
      return;
    }
    rememberSend(props.path, clientId);
    batch(() => {
      addPendingPrompt(setLive, text, [], attachments, clientId);
      setLive("running", true);
      setResume((n) => n + 1);
    });
  };

  /**
   * The web /compact (§chat.slash-commands/compact): a "Ran" row now, "Compacting context" in the
   * run status until pi's compaction_end, and Stop cancels it. A refusal turns the row into an
   * attention row that says why. Mid-turn, or with images, it is refused here without a round
   * trip — the server's reasons and copy — and the draft stays, since nothing was sent. A landed
   * one leaves the compaction row the server's hello already drew, so the local row goes.
   */
  const sendCompact = (text: string, instructions: string | undefined, streaming: boolean, images: boolean): boolean => {
    const label = text.length > 61 ? `${text.slice(0, 60)}…` : text;
    const localRefusal = !modelCapabilities(model()).compact ? ANTIGRAVITY_COMPACT_REFUSAL : images ? COMPACT_IMAGES_REFUSAL : streaming || live.running ? COMPACT_STREAMING_REASON : null;
    if (localRefusal) {
      setCommandRows((rows) => [...rows, { label, tui: false, note: localRefusal }]);
      announce(localRefusal);
      return false;
    }
    // Instructions over the chat limit: nothing goes, the text stays (§chat.composer/message-limit).
    // The frame measured is the very one `ask` writes next, its id included.
    if (frameTooBig({ type: "compact", ...(instructions ? { instructions } : {}), id: `compact-${requestSeq + 1}` })) {
      sayTooBig();
      return false;
    }
    const row = { label, tui: false };
    batch(() => {
      setCommandRows((rows) => [...rows, row]);
      setResume((n) => n + 1);
    });
    void ask("compact", { type: "compact", ...(instructions ? { instructions } : {}) }).then((result) => {
      if (result.ok) {
        setCommandRows((rows) => rows.filter((r) => r !== row));
        announce(compactedAnnouncement(result.tokensBefore ?? 0));
      } else setCommandRows((rows) => rows.map((r) => (r === row ? { ...r, note: result.message } : r)));
    });
    return true;
  };

  /**
   * Shell mode's Run (§chat.shell-mode/who): the command goes over this live socket and nowhere
   * else, never into the outbox a waking chat takes; with no open connection it stays in the box.
   * One at a time: a second Run while one runs is refused here, as the chat would.
   */
  const shellControl: ShellControl = {
    run: (command, priv) => {
      const sent = runShell(
        { open: !holding() && socket.status() === "open", send: (frame) => socket.send(frame), newId: newClientId },
        command,
        priv,
      );
      if ("clientId" in sent) shellWaiting.add(sent.clientId);
      // A chat closed while quiet: nothing was sent, and the chat starts so the next Run can go.
      else if (holding()) wake();
      return sent;
    },
    answer: shellAnswer,
  };
  // The connection is gone for good before the chat answered a Run: say so, and the command stays in
  // the box. A reconnect answers at its hello instead (answersAtHello).
  createEffect(
    on(socket.status, (s) => {
      if (s !== "failed" && s !== "closed") return;
      for (const clientId of [...shellWaiting]) {
        shellWaiting.delete(clientId);
        setShellAnswer({ clientId, refused: SHELL_DROPPED });
      }
    }),
  );
  /** The card's Stop Command: that command and everything it started, never the model's reply. */
  /** The running commands' bar (lib/shell-bar): Stop and Stop All go over this chat's socket. */
  const shellBar = createShellBar({ runs: shellRuns, send: (frame) => socket.send(frame) });
  /** Shell mode is in every chat with its own agent and folder (§chat.shell-mode/box); not in the
      Overseer, a project overseer or assistant, a gathering session, or a read-only box. The hello
      says (`shellMode`); before this view's first one, what the session list knows decides. */
  const shellAllowed = () =>
    shellOffered({ helloShellMode: shellMode(), overseer: !!props.overseer, projectOverseer: !!props.projectOverseer || !!props.summary?.()?.projectOverseer, baton: !!props.summary?.()?.baton, batonHeld: !!closedGate() });

  /** Sends a Stop is taking back from the server: their removal says the Stop's words, not a Delete's. */
  const retracting = new Set<string>();
  const abort = () => {
    // Stop before the waking connection opened: what the tab kept never goes, and its text comes back.
    if (outbox.size) return giveUpWake();
    // Stop after it opened, before its hello: the chat is still starting, and what this connection
    // carried waits on the server for it. It is taken back, never run later (retract).
    const w = untrack(wait);
    if (w.open && !w.ready) {
      const carried = [...unacked.of(w.conn).keys()].filter((id) => !retracting.has(id));
      if (carried.length) return void retract(carried);
    }
    if (socket.send({ type: "abort" })) setLive("stopping", true);
  };
  /** Takes sends back from a chat still starting (queue_remove by client id): each taken one's row
      goes and its text comes back to the composer. One the chat already took (it started meanwhile)
      stays, and that turn is stopped as any Stop stops it. */
  const retract = (ids: string[]) => {
    setLive("stopping", true);
    for (const id of ids) retracting.add(id);
    void Promise.all(
      ids.map(async (id) => {
        const result = await ask("queue_remove", queueRemoveFrame(id));
        retracting.delete(id);
        if (!result.ok) return { id, ran: result.reason === "consumed" };
        markRemoved(setLive, id);
        const back = unacked.take(id, handedBack);
        handBackSends(back ? [back] : [], STOPPED_WORDS);
        return { id, ran: false };
      }),
    ).then((outcomes) => {
      setLive("stopping", false);
      if (outcomes.some((o) => o.ran)) {
        if (socket.send({ type: "abort" })) setLive("stopping", true);
      } else if (!live.entries.some((e) => e.kind === "assistant" || (e.kind === "user" && e.state === "sending"))) setLive("running", false);
    });
  };

  // Check-now and reconnect, offered only while this runtime has the remote extension's command.
  // Sent straight over the socket: no "Ran" row, the chips show the answer.
  if (remote) {
    const controls: RemoteControls = {
      check: () => chatSend({ type: "prompt", text: REMOTE_CHECK_TEXT }),
      reconnect: () => chatSend({ type: "prompt", text: REMOTE_RECONNECT_TEXT }),
    };
    createEffect(() => setRemoteControls(props.path, commands().some((c) => c.name === REMOTE_COMMAND) ? controls : undefined));
  }

  // ---- The open-failure banner's actions (src/lib/open-failure.ts) -----------------------
  /** What the banner says: derived, so the diagnosis matches the error. No targets list is
      passed: the one-shot /api/targets cache lives in RemoteStatus.tsx (module-private) and this
      banner adds no fetch of its own — the target name is the label fallback the remote chip
      uses too. */
  const openFailure = createMemo(() => {
    const text = configError();
    return text ? openFailureView(props.summary?.(), text) : null;
  });
  /** Reconnect once the folder is back on its own. */
  const reconnect = () => {
    setConfigError(null);
    socket.retry();
  };
  /** The pane's Archive gesture, on the same endpoint with the same toast and list refresh:
      moves this session to the Archive region (an empty husk is deleted instead, and the toast
      says which). Then out of the dead session, on the app's own route to the landing page (the back link's). */
  const archive = async () => {
    if (archiving()) return;
    setArchiving(true);
    try {
      const res = await setSessionArchived(props.path, true);
      toast(archivedDropToast(!!res.deleted, archivedProjectOf(props.summary?.() ?? {}), !!res.notCompressed).text);
      props.onArchiveChanged?.(props.path, true);
      if (!scope.id) location.hash = "#/";
    } catch (err) {
      toast(`Couldn't archive this session. ${(err as Error).message}`);
    } finally {
      setArchiving(false);
    }
  };

  /** The composer's Unarchive (§chat.transcript/instant-open, "An archived chat"): the same request and toast
      as Unarchive Session; Send comes back, and the chat starts at the first send. */
  const unarchive = async () => {
    if (unarchiving()) return;
    setUnarchiving(true);
    try {
      const s = props.summary?.() ?? {};
      if (await archiveSession(props.path, false, unarchivedProjectOf(s, hostOf(props.path) === null))) {
        setArchivedHere(false);
        props.onArchiveChanged?.(props.path, false);
      }
    } finally {
      setUnarchiving(false);
    }
  };

  /** The new-session empty state is showing: the thread has no rendered row (see where it draws). */
  const emptyScreen = () => {
    const list = items();
    return (
      !!list &&
      whole() &&
      (props.overseer ? list.every((it) => it.kind === "info") : list.every((it) => isChangeRow(it) || isProfileRow(it) || isLoginNoteRow(it))) &&
      live.entries.length === 0 &&
      commandRows().length === 0 &&
      shellRuns().length === 0
    );
  };
  /** A baton session's names, from its strip (§app/baton). */
  const [batonNames, setBatonNames] = createSignal<Record<string, string> | undefined>(undefined);
  /** The chat's playbook card where it stands in the conversation: the setup card before Start, the
      run's record after it (a put-away run's included). None where this chat offers no cards. */
  const playbookCards = createMemo(() => (playbookRuns && playbooksHere() ? inlineCards(playbookRuns.runs(), playbookRuns.putAway()) : []));
  /** The thread's rows with the card's row among them. A new chat has no rows to stand among: its
      card is drawn under the opening lines instead (below). */
  const threadRows = createPlaybookCardRows(threadItems, () => (emptyScreen() ? [] : playbookCards()));
  const playbookInline: PlaybookInlineHost | null = playbookRuns && {
    store: playbookRuns,
    host: hostOf(props.path),
    chat: playbookChat,
    run: (id) => playbookCards().find((r) => r.id === id),
  };
  return (
    <>
      <Show when={props.summary?.()?.baton}>
        <BatonStrip path={props.path} summary={() => props.summary?.()} onNames={setBatonNames} onOperatorHolds={setBatonMine} />
      </Show>
      <ToolSourceContext.Provider value={{ kind: "pi", path: props.path }}>
      <ThreadScroller
        path={props.path}
        restore={cached?.spot}
        onSpot={(spot) => cacheSpot(cacheKey, spot)}
        current={helloed()}
        count={visibleCount(newRows(items() ?? [], newFrom()), { tools: hideTools(props.path), thinking: hideThinking(props.path) }) + live.entries.length}
        resume={resume()}
        busy={!items()}
        empty={emptyScreen()}
        note={
          // One element for the whole wait, its clock drawn from the stylesheet (app.css): a note
          // that first shows while the server is down still has its icon.
          <Show when={waitNote()}>
            {(r) => (
              <div class="chat-wait-note" data-soft={r().soft ? "" : undefined} aria-hidden="true">
                <span class="icon icon-sm chat-wait-note-icon" />
                {r().text}
              </div>
            )}
          </Show>
        }
        header={
          /* The Overseer's pairings this chat is in: one line each, above the transcript. */
          <Show when={!props.overseer && !archivedPane()}>
            <PairedLines sessionId={props.summary?.()?.id} />
          </Show>
        }
        banner={
          <div class="stack-2">
            <Show when={!archivedPane()}>
              <ConnectionBanner socket={socket} />
            </Show>
            {/* A reload onto new code that didn't start: the chat keeps working on older code. */}
            <Show when={codeFailure(code())}>
              {(f) => (
                <Banner
                  tone="warn"
                  title={f().title}
                  body={f().body}
                  action={
                    <button type="button" class="button button-sm" onClick={reloadCode}>
                      Try Again
                    </button>
                  }
                />
              )}
            </Show>
            {/* Its stored folder is gone: the chat runs in the home folder, and says so while it does. */}
            <Show when={cwdFallback()} keyed>
              {(f) => {
                const v = cwdFallbackView(f);
                return <Banner tone="warn" title={v.title} body={v.body} />;
              }}
            </Show>
            {/* Permanent until the world it names changes: the diagnosis and the gestures that
                fix it, derived in src/lib/open-failure.ts. The first action is the primary one. */}
            <Show when={openFailure()} keyed>
              {(info) => (
                <Banner
                  tone="error"
                  title={info.title}
                  body={info.detail}
                  action={
                    <span class="cluster">
                      <For each={info.actions}>
                        {(a, i) => (
                          <Switch>
                            <Match when={a.id === "reconnect"}>
                              <button type="button" class={`button button-sm${i() === 0 ? "" : " button-ghost"}`} onClick={reconnect}>
                                {a.label}
                              </button>
                            </Match>
                            <Match when={a.id === "archive"}>
                              <button
                                type="button"
                                class={`button button-sm${i() === 0 ? "" : " button-ghost"}`}
                                disabled={archiving()}
                                aria-busy={archiving() ? "true" : undefined}
                                title={a.title}
                                onClick={() => void archive()}
                              >
                                {archiving() ? "Archiving…" : a.label}
                              </button>
                            </Match>
                          </Switch>
                        )}
                      </For>
                    </span>
                  }
                />
              )}
            </Show>
            <Show when={modelError()}>
              {(err) => (
                <Banner
                  tone="error"
                  title={
                    <>
                      Couldn't switch to <code>{idOf(err().target)}</code>.
                    </>
                  }
                  body={
                    <>
                      {(() => {
                        const body = err().body;
                        return typeof body === "string" ? (
                          body
                        ) : (
                          <>
                            {providerWord(body.noCredentials)} has no credentials set up. Log in with <code>pi</code> in a terminal, then try
                            again.
                          </>
                        );
                      })()}
                      <Show when={err().from}> You're still on <code>{idOf(err().from!)}</code>.</Show>
                    </>
                  }
                  action={
                    <button type="button" class="button button-sm button-ghost" onClick={() => setModelError(null)}>
                      Dismiss
                    </button>
                  }
                />
              )}
            </Show>
            {/* A refused switch of Claude login (§app.claude-logins/switch-login). */}
            <Show when={loginError()}>
              {(why) => (
                <Banner
                  tone="error"
                  title="Couldn't switch the Claude login."
                  body={
                    <>
                      {why()}
                      <Show when={claudeLogin()}>{(l) => <> You're still on {l().email ?? l().name}.</>}</Show>
                    </>
                  }
                  action={
                    <button type="button" class="button button-sm button-ghost" onClick={() => setLoginError(null)}>
                      Dismiss
                    </button>
                  }
                />
              )}
            </Show>
            {/* A refused thinking change reads like a refused model switch. */}
            <Show when={thinkingError()}>
              {(err) => (
                <Banner
                  tone="error"
                  title={
                    <>
                      Couldn't set thinking to <code>{err().target}</code>.
                    </>
                  }
                  body={
                    <>
                      {err().body}
                      <Show when={err().from}> You're still on <code>{err().from!}</code>.</Show>
                    </>
                  }
                  action={
                    <button type="button" class="button button-sm button-ghost" onClick={() => setThinkingError(null)}>
                      Dismiss
                    </button>
                  }
                />
              )}
            </Show>
          </div>
        }
      >
        <Show when={items()} fallback={<TranscriptSkeleton />}>
          {(list) => (
            <OverseerThreadContext.Provider
              value={
                props.overseer || props.projectOverseer
                  ? {
                      answer: (text, card, sent) => {
                        const ok = send(text, false, [], card);
                        if (ok && card && sent) setCardSent({ ...cardSent(), [card]: sent });
                        return ok;
                      },
                      sent: (card) => cardSent()[card],
                      // Approvals are the global Overseer's alone; a project overseer's card carries none.
                      permits: () => (props.overseer ? autonomy()?.permits ?? [] : []),
                      card: (id) => cards().cards.get(id),
                      applied: (id) => cards().applied.get(id),
                    }
                  : null
              }
            >
            <CardJumpContext.Provider value={jumpToCardId}>
            <AlignAnswerContext.Provider value={alignAnswer}>
              <ChangesSession.Provider value={{ get path() { return props.path; }, get cwd() { return props.summary?.()?.cwd; } }}>
              <PlaybookRunsContext.Provider value={playbookRuns}>
              <PlaybookInlineContext.Provider value={playbookInline}>
              <DesignSessionContext.Provider value={{ path: () => props.path, host: () => hostOf(props.path) }}>
              <TourSessionContext.Provider value={{
                sessionId: () => props.summary?.()?.id,
                host: () => hostOf(props.path),
                canAsk: () => !blocked(),
                ask: (question) => {
                  if (blocked()) return;
                  setRestored({ text: question });
                  focusComposer();
                },
              }}>
              <SettingsCardContext.Provider value={{ overseer: !!props.projectOverseer && !archivedPane(), create: !archivedPane() }}>
              <OfferContext.Provider value={offers}>
              <CardContext.Provider value={raisedCards}>
              <HistoryItems
                items={threadRows() ?? list()}
                author={props.author}
                names={batonNames()}
                streaming={live.running}
                hideTools={hideTools(props.path)}
                hideThinking={hideThinking(props.path)}
                limitPath={props.path}
                actions={chatActions}
                older={olderRows.api}
                liveAlignIds={liveAlignIds()}
                liveCardIds={liveCardIds()}
                liveTourIds={liveTourIds()}
                liveDesignRuns={liveDesignRuns()}
              />
              <LiveEntries
                live={live}
                author={props.author}
                names={batonNames()}
                hideTools={hideTools(props.path)}
                hideThinking={hideThinking(props.path)}
                limitPath={props.path}
                queueActions={queueActions}
              />
              {/* Commands from shell mode that ended and aren't saved yet: after the streaming reply, where
                  their rows land (pi saves one that ends mid-reply after that reply), on every device. A
                  running one floats in the dock below the transcript instead (§chat.shell-mode/card). */}
              <For each={shellIds()}>
                {(id) => (
                  <Show when={shellRuns().find((r) => r.id === id && r.state === "ended")}>
                    {(run) => <ShellCard card={cardOfRun(run())} replying={live.running} />}
                  </Show>
                )}
              </For>
              <OfferTray />
              </CardContext.Provider>
              </OfferContext.Provider>
              </SettingsCardContext.Provider>
              </TourSessionContext.Provider>
              </DesignSessionContext.Provider>
              </PlaybookInlineContext.Provider>
              </PlaybookRunsContext.Provider>
              </ChangesSession.Provider>
              <For each={commandRows()}>
                {(row) => (
                  <div class="info-row" role="note">
                    <span class="info-row-text">
                      <Icon name={row.tui || row.note ? "attention" : "terminal"} small />
                      <Switch
                        fallback={
                          <span>
                            Ran <code>{row.label}</code>
                          </span>
                        }
                      >
                        <Match when={row.note}>
                          {(note) => (
                            <span>
                              <code>{row.label}</code>: {note()}
                            </span>
                          )}
                        </Match>
                        <Match when={row.tui}>
                          <span>
                            <code>{row.label.split(/\s/)[0]}</code> needs the terminal UI. Run it in pi in a terminal.
                          </span>
                        </Match>
                      </Switch>
                    </span>
                  </div>
                )}
              </For>
              {/* Only while the thread has no rendered row. Settings-change rows (model, thinking,
                  mode), the profile entry and a Claude login note draw nothing, so they don't count; local rows such as "Ran /cmd" still do.
                  The Overseer's also while it holds only machine notes (its model and thinking
                  rows): nothing has been said yet. */}
              <Show when={emptyScreen()}>
                <Show
                  when={props.overseer}
                  fallback={
                    <>
                    <div class="empty">
                      <p class="empty-title">
                        New session in <code>{props.cwdLabel}</code>.
                      </p>
                      <Show when={profileInfo()?.defaultNotApplied}>{(note) => (
                          <p class="empty-body text-warn" role="note">
                            <Icon name="attention" small /> {defaultNotAppliedLine(note())}
                          </p>
                        )}</Show>
                      <Show when={profileInfo()?.pickable && !profileInfo()?.locked && profileInfo()}>
                        {(info) => (
                          <ProfilePicker
                            writes={profileWrites()}
                            onApplied={() => setProfilePicks((n) => n + 1)}
                            path={props.path}
                            cwd={props.summary?.()?.cwd ?? null}
                            info={info()}
                            live={{ mode: modeState()?.mode, minorModes: modeState() && [...modeState()!.minorModes, ...(modeState()!.projectModes ?? [])], model: model(), thinking: thinking() }}
                            race={profileRace()}
                            chatProfile={chatProfile()}
                            onFirstMessage={(text) => {
                              if (!drafts.get(props.path)?.trim()) setDraftText(props.path, text);
                            }}
                          />
                        )}
                      </Show>
                      <SessionSetupCard path={props.path} editable={!!profileInfo()?.pickable && !profileInfo()?.locked} toolsKey={toolsKey()} serversKey={`${setupServersKey(profileInfo()?.profile, sandbox() ? sandboxStateOf(sandbox()!) : undefined)}:${profilePicks()}`} />
                      <Show when={modeState()?.mode === "create" ? createLimitsHere() : null}>{(limits) => <p class="empty-body">{limits()}</p>}</Show>
                      <p class="empty-body">Your first message becomes its title.</p>
                      <EmptyWorktrees path={props.path} />
                    </div>
                    {/* A playbook's card opened in a chat with no message yet: under the opening lines,
                        where the conversation will start (it is a row of the thread from then on). */}
                    <PlaybookInlineContext.Provider value={playbookInline}>
                      <For each={playbookCards().map((r) => r.id)}>{(id) => <PlaybookInlineCard run={id} land />}</For>
                    </PlaybookInlineContext.Provider>
                    </>
                  }
                >
                  {(o) => o().empty()}
                </Show>
              </Show>
            </AlignAnswerContext.Provider>
            </CardJumpContext.Provider>
            </OverseerThreadContext.Provider>
          )}
        </Show>
        {/* One failure, one row: a failure with its own errored turn row in the thread carries the
            limit switch there (with that row's provider); the error feed's mount is for failures
            that never made a thread row (a refusal before any turn, a host move). */}
        <For each={feed().entries}>{(m) => <><Show when={feedBanner(m) === "turn"}><TurnError message={m.message} /></Show><Show when={feedBanner(m) === "start"}><StartError message={m.message} back={m.back ?? 0} /></Show><Show when={!failureHasRow(live.entries, m.message)}><SubagentLimitRow path={props.path} message={m.message} provider={m.provider} model={m.model} /></Show></>}</For>
        <ProfileSwitchLine path={props.path} state={chatProfile()} />
      </ThreadScroller>
      </ToolSourceContext.Provider>
      <Show when={playbooksHere() && playbookRuns}>
        {(store) => (
          <PlaybookFloat
            store={store()}
            host={hostOf(props.path)}
            chat={playbookChat}
            // A stop's answer is your message: never a steer, and what stops Send stops it.
            answer={hostGate() ? undefined : { send: (text) => send(text, false, []), blocked: () => blocked()?.text ?? null }}
          />
        )}
      </Show>
      <ShellDock bar={shellBar} />
      <Show
        when={!hostGate()}
        fallback={<HostSendNotice host={hostOf(props.path)!} reading={hostGate()!} />}
      >
      {/* An archived chat (compressed or not): the archived line and Unarchive, no composer
          (components/ArchivedBar). Unarchive brings the composer back, its draft with it. */}
      <Show when={!(archivedPane() && !closedGate())} fallback={<ArchivedBar busy={unarchiving()} onUnarchive={() => void unarchive()} />}>
      <Show when={unanswerable() === "no-account" && !closedGate()}>
        <div class="chat-connect-account">
          <ConnectAccountCard id={paneId("connect-account")} />
        </div>
      </Show>
      <Composer
        path={props.path}
        cwd={props.summary?.()?.cwd ?? null}
        blocked={blocked()}
        notice={sizeNote()}
        readOnly={closedGate()}
        commands={props.overseer ? commands().filter((c) => c.name !== "mode") : playbooksHere() ? heldRows(withPlaybookRows(commands(), pageRows()), heldBy()) : withoutPlaybookRows(commands())}
        running={live.running}
        compacting={compacting()}
        stopping={live.stopping}
        stopBlocked={socket.status() !== "open"}
        activity={live.activity ?? (live.running ? memoryTurnWords(memoryStatus()) : null) ?? waitWords()}
        memory={memoryRowWords(memoryStatus())}
        detail={runDetail(live)}
        workersWorking={workersWorking()}
        workersTotal={workersCounted().total}
        workersTally={workersCounted().tally}
        workersSplit={workersSplit()}
        onShowWorkers={props.onShowWorkers}
        workersOpen={props.workersOpen}
        inputsOpen={props.inputsOpen}
        paneTab={props.paneTab}
        onNewSession={props.overseer ? undefined : props.onNewSession}
        onClear={props.overseer?.onClear ?? props.projectOverseer?.onClear}
        onMode={
          props.overseer
            ? () => {
                toast(OVERSEER_MODE_FIXED);
                announce(OVERSEER_MODE_FIXED);
              }
            : undefined
        }
        accessory={
          props.overseer
            ? () => (
                <>
                <OverseerMemoryMenu />
                <QuickActions
                  actions={props.overseer!.quickActions()}
                  disabled={blocked()?.text ?? null}
                  // The press that counts is the trigger's: the menu took focus out of the box
                  // before the pick. A menu opened by a key holds none, which counts as Enter.
                  onOpen={() => (quickActionPress = presses.take())}
                  onPick={(prompt) => {
                    const press = quickActionPress;
                    quickActionPress = null;
                    presses.take();
                    if (send(prompt, false, [])) focusComposerAfter(press);
                  }}
                />
                </>
              )
            : props.projectOverseer
              ? () => <OverseerMemoryMenu scope={projectOverseerMemory(props.projectOverseer!.projectId)} />
              : undefined
        }
        onShowTimeline={props.onShowTimeline}
        inputCount={inputCount() ?? 0}
        worktrees={props.overseer ? undefined : props.worktrees}
        worktreesTitle={props.worktreesTitle}
        onWorktreesChanged={props.onWorktreesChanged}
        worktreesCwd={props.summary?.()?.cwd}
        inputsPending={inputsPending(inputCount(), items(), !!props.summary?.() && knownInputs(props.summary()!))}
        waiting={{
          get aligns() {
            return aligns();
          },
          offers,
          get overseerCards() {
            return openCards(cards());
          },
          get extensionCards() {
            return waitingCards();
          },
          jumpExtensionCard: jumpToExtensionCard,
          jumpAlign: jumpToAlign,
          jumpOverseerCard: jumpToCard,
          jumpOffer: jumpToOffer,
        }}
        autonomy={props.overseer ? autonomy() : undefined}
        autofocus={props.autofocus}
        model={modelControl}
        claudeLogin={claudeLogin}
        login={loginControl}
        thinking={thinkingControl}
        mode={props.overseer || props.summary?.()?.baton || props.summary?.()?.projectOverseer ? null : modeControl}
        sandbox={sandboxControl}
        shell={shellAllowed() ? shellControl : null}
        shellUnknown={shellMode() === null && !props.overseer && !props.projectOverseer}
        onPlaybooks={() => setShowPlaybooks(true)}
        onPlaybookCard={playbooksHere() ? (playbook, words) => openPlaybookCard(playbook, words) : undefined}
        onSend={(text, running, attachments) => send(text, running, attachments, undefined, true)}
        picks={composerPicks()}
        onDraft={(has) => {
          setHasDraft(has);
          // An emptied message box drops a picked choice: the next answer is the newest decision's again.
          if (!has) clearPick(untrack(() => props.summary?.()?.id));
        }}
        onAbort={abort}
        restored={restored()}
        staged={stagedText()}
        heldNotes={heldNotes()}
        plusGroups={plusGroups()}
        onPlusEntry={(entry) => void runPlusEntry(entry)}
      />
      </Show>
      </Show>
      <Show when={showPlaybooks() && !hostGate()}>
        <PlaybooksDialog
          path={props.path}
          cwd={props.summary?.()?.cwd ?? null}
          // What stops the composer's Send stops Send Playbook, with the same reason line; a model
          // turned off in Settings → Models is said there too, rather than only as a refusal row.
          blocked={blocked() ?? (offNow() ? { icon: "attention", text: offNow()! } : null)}
          // Never a steer: a whole playbook mid-turn goes in as a follow-up the server queues
          // behind the running turn (a removable queue row), not into the turn it would derail.
          onSend={(text) => send(text, false, [])}
          onOpenCard={playbooksHere() ? (p) => openPlaybookCard({ source: p.source, id: p.id }) : undefined}
          cardsOff={playbooksHere() ? null : NO_PLAYBOOKS_HERE}
          held={heldBy()?.title ?? null}
          onClose={(sent) => {
            setShowPlaybooks(false);
            // After a send the next thing is the conversation; otherwise back to the "+" button
            // (the command palette's Playbooks action is opened from it, §chat.playbooks/the-modal).
            if (sent) focusComposerAfter(presses.take());
            else queueMicrotask(() => document.getElementById(paneId("composer-menu-trigger"))?.focus());
          }}
          // The view is going away under the open dialog (the session turned read-only): what was
          // typed goes to the top of this session's draft, where restoreUnsent puts unsent turns.
          onOrphan={(text) => {
            const current = draftMessage(props.path);
            setDraftText(props.path, current ? `${text}\n\n${current}` : text);
          }}
        />
      </Show>
      <Show when={hostGate() ? null : dialogs()[0]} keyed>
        {(d) => (
          <Portal>
            <UiDialog request={d.request} onAnswer={(v) => answer(d.id, v)} />
          </Portal>
        )}
      </Show>
    </>
  );
}
