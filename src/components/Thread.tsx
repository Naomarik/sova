import { children, createContext, createEffect, createMemo, createSignal, For, Match, on, onCleanup, Show, Switch, untrack, useContext, type JSX } from "solid-js";
import { hostOf } from "../lib/mesh";
import { onEmptyChange } from "../lib/hello-steady";
import type { TranscriptItem } from "../../shared/protocol";
import { rowFacts } from "../../shared/wire-v1";
import { rendersSomething } from "../lib/rendered";
import { wrapupRowIds } from "../lib/wrapup-rows";
import { readHoldTop } from "../lib/read-hold";
import { blockStreams, type LiveBlock, type LiveEntry, type LiveState, type LiveUserState } from "../lib/live";
import { modelLabel, prettyJson } from "../lib/format";
import { isObj, resultDetails as detailsOf, str, toolResultView } from "../lib/message";
import { toolContent, type ToolSource } from "../lib/tool-content";
import { focusView, setFocusView } from "../lib/ui-state";
import { END_EVENT, ensureRendered, entryIdOf, JUMP_EVENT, type JumpPart, loadRow, registerReveal, registerRows, registerTranscript, type RevealRow, transcriptRoot } from "../lib/jump";
import { heldOffset, landingOffset, placeOfRow } from "../lib/jump-reveal";
import { olderStep, type RowTarget } from "../lib/older-rows";
import type { ScrollSpot } from "../lib/transcript-cache";
import { anchorCorrection, anchorIndex } from "../lib/scroll-anchor";
import { carriedStart, chunkStart, fillStops, FIRST_CHUNK, type ImagesAt, initialStart, jumpStart, lineCols, nextChunk, rowEstimate, rowIndexFor, windowId } from "../lib/tail-render";
import { usePaneId, usePaneScope } from "../lib/pane-scope";
import { isHiddenBlock, isTourResult, liveHiddenCounts, splitHidden, thinkingHiddenLabel, toolsHiddenLabel } from "../lib/hidden-rows";
import { type ChainRun } from "../lib/chain-rows";
import { compressWork, drawsWhenCompressed, workRuns } from "../lib/work-compression";
import { isChangeRow } from "../lib/change-rows";
import { sendersOf } from "../../shared/senders";
import { isTurnStart } from "../lib/turn";
import { latestAlignId, newestAlignRows } from "../lib/align";
import { replyHovers } from "../lib/perf";
import { LiveRowsContext, ThreadRowsContext, useLiveRows, type LiveRows, type ThreadRows } from "./thread-rows";
import { TurnError } from "./MessageRows";
import { liveTourCalls, newestTourRows, tourFold, tourLine } from "../lib/tour-rows";
import { designFold, liveDesignCalls, newestDesignRows } from "../lib/design-rows";
import { normalizeShowChangesDetails } from "../../pi-config/extensions/show-changes/details";
import { normalizeOfferDetails } from "../../shared/session-offers";
import { normalizeCardDetails as normalizeRaisedCard } from "../../shared/transcript-cards";
import { isSettingsToolDetails } from "../../shared/project-settings";
import { Banner, Chip, Icon } from "./ui";
import { cardFold, confirmAnswer, isBriefText } from "../lib/overseer";
import type { MessageActionItem } from "./MessageActions";
import { type MessageStrip, sameStrip, stripsByRow } from "../lib/message-actions";
import { startErrorBody } from "../lib/error-feed";
import type { ReplyPlace } from "../lib/reply-place";
import { ReplyPlaceView } from "./ReplyPlace";
import { InfoRow } from "./InfoRow";
import { TranscriptKindRow } from "./TranscriptKind";
import { kindOf, liveBlockInput, liveEndsOf, liveKindOf, outsideWork, sameHit, type KindContext, type KindHit, type LiveBlockFacts, type LiveInput } from "../lib/transcript-kinds";
import { isErroredTurnStop } from "../lib/turn";
import { trackTranscript } from "../lib/time-spent";
import { editWasRefused } from "../lib/edit-marks";

/** Whose transcript the rows inside are (lib/tool-content): a tool card asks it for the content its
    row doesn't carry. Absent: the rows carry all they draw. */
export const ToolSourceContext = createContext<ToolSource | null>(null);


/** An edit an extension refused is a row of its own, so its Allow Once is in sight (§app.extensions/edit-refused). */
const refusedHere = (source: ToolSource | null, callId: string | undefined, rowId?: string): boolean => source?.kind === "pi" && editWasRefused(source.path, callId, rowId);

/** A call's facts, for asking its kind where it stands against the Work run: no live form's call match reads them. */
const NO_FACTS: LiveBlockFacts = { author: () => "", model: () => undefined, streaming: () => false, showHead: () => false, timing: () => undefined, time: () => undefined };

/**
 * Runs the reader has folded, by the run's own key. Module scope, not component state: the streaming
 * run (`LiveEntries`) and the settled rows (`HistoryItems`) are two components drawing the same
 * transcript, and a fold is about the run, not about which one of them drew it.
 */
const [foldedRuns, setFoldedRuns] = createSignal<ReadonlySet<string>>(new Set());
const foldedRun = (run: { key: string } | undefined) => !!run && foldedRuns().has(run.key);
/** A step of a folded run: it draws nothing at all, so the run is its one line. */
const foldedStep = (run: { key: string; first: boolean } | undefined) => !!run && !run.first && foldedRun(run);
/** One fold control per run, including a run containing only one step. */
const foldable = (run: ChainRun | undefined) => !!run && run.first;
const toggleRunFold = (key: string) =>
  setFoldedRuns((prev) => {
    const next = new Set(prev);
    if (!next.delete(key)) next.add(key);
    return next;
  });

/**
 * The run's own control in a separate gutter. Folded, the whole summary is the target;
 * the step's native twist remains independent.
 */
function ChainFold(props: { run: ChainRun & { key: string; failed: number; running?: number } }) {
  const folded = () => foldedRun(props.run);
  const name = () => `${folded() ? "Expand" : "Collapse"} ${props.run.steps} work ${props.run.steps === 1 ? "step" : "steps"}`;
  return (
    <button type="button" class="button button-ghost chain-fold" aria-expanded={!folded()} aria-label={name()} title={name()} onClick={() => toggleRunFold(props.run.key)}>
      <Icon name={folded() ? "chevron-right" : "chevron-down"} small />
      <span class="chain-fold-label">
        Work · {props.run.steps} {props.run.steps === 1 ? "step" : "steps"}
        <Show when={props.run.failed > 0}> · {props.run.failed} failed</Show>
        <Show when={(props.run.running ?? 0) > 0}> · {props.run.running} running</Show>
      </span>
      <span class="chain-fold-action">{folded() ? "Expand" : "Collapse"}</span>
    </button>
  );
}

/** The info row moved to its own file with the info kind's view (TranscriptKind.tsx); kept here for its importers. */
export { InfoRow };

function Unknown(props: { raw: unknown }) {
  const type = () => (isObj(props.raw) ? str(props.raw.type) : undefined) ?? "unknown";
  return (
    <div class="stack-2">
      <InfoRow>
        Unrecognized entry <code>{type()}</code>
      </InfoRow>
      <details class="disclosure">
        <summary class="disclosure-summary">
          <Icon name="chevron-right" small class="icon-twist" />
          <span class="disclosure-label">Raw entry</span>
        </summary>
        <pre>{prettyJson(props.raw)}</pre>
      </details>
    </div>
  );
}

/** The turn's error banner lives with the message rows (the running turn's error row draws it); kept here for its importers. */
export { TurnError };

/** "This chat didn't start." The chat's start failed, its server-side retry too (§chat.transcript/states):
    no turn ran, so never "The turn stopped…". `back`: messages that went back to the composer. */
export function StartError(props: { message: string; back: number }) {
  return (
    <Banner
      tone="error"
      title="This chat didn't start."
      body={startErrorBody(props.message, props.back)}
    />
  );
}

export { isErroredTurnStop };

/**
 * Stands in for the rows "Hide tool calls" and "Hide thinking" remove: each count, with any
 * failures right after the tool count, and the blocks themselves on demand — so hiding is never a
 * dead end and never hides a failure.
 */
function HiddenRows(props: { calls: number; failed: number; running?: number; thinking: number; open: boolean; onOpen(open: boolean): void; children: () => JSX.Element }) {
  // Closed again each time it goes away: its list holds the state only so a jump can open it.
  onCleanup(() => props.onOpen(false));
  return (
    <details class="disclosure" open={props.open} onToggle={(e) => props.onOpen(e.currentTarget.open)}>
      <summary class="disclosure-summary">
        <Icon name="chevron-right" small class="icon-twist" />
        <Show when={props.calls > 0}>
          <span class="disclosure-label">{toolsHiddenLabel(props.calls)}</span>
          <Show when={props.failed > 0}>
            <Chip tone="error">{props.failed} failed</Chip>
          </Show>
          <Show when={props.running}>
            <Chip tone="accent" live>
              {props.running} running
            </Chip>
          </Show>
        </Show>
        <Show when={props.thinking > 0}>
          <span class="disclosure-label">
            {props.calls > 0 ? "· " : ""}
            {thinkingHiddenLabel(props.thinking)}
          </span>
        </Show>
      </summary>
      {/* Mounted only while open: a long session's blocks cost nothing while they're hidden. */}
      <Show when={props.open}>
        <div class="disclosure-body stack-2" style={{ "white-space": "normal" }}>
          {props.children()}
        </div>
      </Show>
    </details>
  );
}

/**
 * Renders normalized transcript items. Tool results fold into their call's card. `streaming`
 * says whether a tool without a result may still be running (vs. never got one). `hideTools` and `hideThinking`
 * drops every call with its result and puts one summary row after the rest.
 */
export function HistoryItems(props: {
  items: TranscriptItem[];
  author: string;
  /** A baton session's person names by ref ("operator" included): the sender tags and cards. */
  names?: Record<string, string>;
  streaming: boolean;
  hideTools?: boolean;
  hideThinking?: boolean;
  /** The chat's own path when this transcript is a held chat (ChatView): an errored turn's `:stop`
      row carries the limit row then. Never on a watched or subagent transcript. */
  limitPath?: string;
  /** Index from which a call without a result may still be running; after the last user row by default. */
  openFrom?: number;
  /** What hangs under each delivered message: the reply place (src/lib/reply-place.ts). The
      thread decides WHERE it goes (once per entry, never once per rendered block) and the view
      what it holds. Absent: no strips at all (a subagent transcript, the hidden-rows disclosure)
      — an action is about the chat you are in, not about every transcript on screen. */
  actions?: ReplyPlace;
  /** Build every row at once, even inside a transcript (the hidden-rows disclosure's own list). */
  whole?: boolean;
  /** The hidden-rows disclosure's own list: how the list around it reveals one of its rows. */
  onReveal?: (reveal: RevealRow) => void;
  /** Rows above the list that the view doesn't hold yet (lib/older-rows): fetched as the reader
      nears the top, or down to a jump's target. */
  older?: OlderRowsApi;
  /** Alignments this streaming run already changed: their settled cards read as revision rows
      until the refetch brings the new revision (§chat.alignment/card). */
  liveAlignIds?: ReadonlySet<string>;
  /** Cards this streaming run already changed: their settled rows read as one line until the
      refetch brings the new snapshot (§app.overseer/confirm). */
  liveCardIds?: ReadonlySet<string>;
  /** Tours this streaming run already finished a call for: their settled card reads as a line until
      the refetch, since the live call draws the card (§app.tours/one-card). */
  liveTourIds?: ReadonlySet<string>;
  /** Design runs this streaming turn finished a call for: their settled card reads as a tool row until the refetch. */
  liveDesignRuns?: ReadonlySet<string>;
}) {
  /**
   * The items the thread may render: the settings-change rows are dropped before anything else,
   * so they can't appear even inside the hidden-rows disclosure. Every scan that speaks the
   * rendered rows' coordinates (the last-user/openFrom scan) runs on this same array.
   */
  // A baton wrap-up's turn reads profiles: folded behind its card unless asked for (lib/wrapup-rows).
  const [showWrapup, setShowWrapup] = createSignal(false);
  const wrapupRows = createMemo(() => (showWrapup() ? new Set<string>() : wrapupRowIds(props.items)));
  /** Calls whose result is an alignment row: the row is the card, so the call has no row at all. */
  const alignCalls = createMemo(() => new Set(props.items.flatMap((it) => (it.kind === "align" && it.toolCallId ? [it.toolCallId] : []))));
  const results = createMemo(() => {
    const byCall = new Map<string, TranscriptItem>();
    for (const it of props.items) if (it.kind === "tool-result" && it.toolCallId) byCall.set(it.toolCallId, it);
    return byCall;
  });
  /** A show_changes call's checked details, once it succeeded (§chat.changes/show-changes-card). */
  const showChangesOf = (callId: string | undefined) => {
    const r = callId ? results().get(callId) : undefined;
    return r && !toolResultView(r).isError ? normalizeShowChangesDetails(detailsOf(r)) : undefined;
  };
  /** An offer call's card, once it succeeded (§chat.offers/card). */
  const offerOf = (callId: string | undefined) => {
    const r = callId ? results().get(callId) : undefined;
    return r && !toolResultView(r).isError ? normalizeOfferDetails(detailsOf(r)) : undefined;
  };
  /** A `card` call's card, once it succeeded (§chat.transcript-cards/card-tool). */
  const cardOf = (callId: string | undefined) => {
    const r = callId ? results().get(callId) : undefined;
    return r && !toolResultView(r).isError ? normalizeRaisedCard(detailsOf(r)) : undefined;
  };
  /** A sova_settings propose's card, once it succeeded (§app.project-overseer/settings). */
  const settingsOf = (callId: string | undefined) => {
    const r = callId ? results().get(callId) : undefined;
    const d = r && !toolResultView(r).isError ? detailsOf(r) : undefined;
    return isSettingsToolDetails(d) && (d.card || d.appliedNow.length) ? d : undefined;
  };
  /** Each successful tour call's card, and which call draws it: the newest of its tour (§app.tours/one-card). */
  const tours = createMemo(() => tourFold(props.items));
  const tourCards = createMemo(() => newestTourRows(props.items, props.liveTourIds));
  /** The full card, for the call that draws it. */
  const tourCardOf = (item: TranscriptItem) => (tourCards().has(item.id) ? tours().rows.get(item.id) : undefined);
  const designs = createMemo(() => designFold(props.items));
  const designCards = createMemo(() => newestDesignRows(props.items, props.liveDesignRuns));
  const designCardOf = (item: TranscriptItem) => (designCards().has(item.id) ? designs().rows.get(item.id) : undefined);
  /** The profile row shows once a message is on the branch (§chat.profiles/after-first-message). */
  const hasUserRow = createMemo(() => props.items.some((it) => it.kind === "user"));
  /** What a row's kind may ask of the whole list when it matches (lib/transcript-kinds.ts). */
  const kinds: KindContext = { hasUserRow, tourCard: tourCardOf, designCard: designCardOf, showChanges: showChangesOf, offer: offerOf, settings: settingsOf, card: cardOf, hasCall: (id) => calls().has(id) };
  // Every row stands where it was raised (§chat.transcript-cards/placement): nothing moves to the end.
  const renderable = createMemo(() =>
    props.items.filter((it) => !isChangeRow(it) && !wrapupRows().has(it.id) && !(it.kind === "tool-call" && it.toolCallId && alignCalls().has(it.toolCallId))),
  );
  const split = createMemo(() =>
    props.hideTools || props.hideThinking ? splitHidden(renderable(), { tools: !!props.hideTools, thinking: !!props.hideThinking }) : null,
  );
  /** The rows rendered: all of them, or everything but tool rows while they're hidden. */
  const rows = () => split()?.shown ?? renderable();
  /** Measured replies: their first reply-text row's head shows the figures (its entry's `reply` fact). */
  const timings = createMemo(() => replyHovers(props.items, entryIdOf, (r) => rowFacts(r)?.reply));
  /** An earlier call's one line: what it reported then, as its row carries it. */
  const tourEarlier = (item: TranscriptItem): string | undefined => {
    const d = tours().rows.get(item.id);
    if (!d || tourCards().has(item.id)) return undefined;
    return (item.toolCallId ? results().get(item.toolCallId)?.tool?.output : undefined) || tourLine(d);
  };
  const calls = createMemo(() => {
    const ids = new Set<string>();
    for (const it of props.items) if (it.kind === "tool-call" && it.toolCallId) ids.add(it.toolCallId);
    return ids;
  });
  /** The images a row draws, for its height estimate: a user row's own (a brief row draws none), a
      tool call's result's, an orphan result's own; a paired result draws nothing. */
  const shownImages = (item: TranscriptItem): [string[] | undefined, ImagesAt] =>
    item.kind === "user" ? [isBriefText(item.text) ? undefined : item.images, "user"]
    : item.kind === "tool-call" ? [item.toolCallId ? results().get(item.toolCallId)?.images : undefined, "tool"]
    : item.kind === "tool-result" ? [item.toolCallId && calls().has(item.toolCallId) ? undefined : item.images, "tool"]
    : [undefined, "user"];
  const latestAlign = createMemo(() => latestAlignId(props.items));
  /** The newest revision of each alignment renders as the card; the rest as one line each. */
  const newestAligns = createMemo(() => newestAlignRows(props.items));
  /** The thread's cards, folded from their results: the row that last touched a card itself renders
      it in full, with the card's newest snapshot; an earlier row is one line. */
  const cards = createMemo(() => cardFold(props.items));
  const cardRow = (item: TranscriptItem) => {
    const d = cards().rows.get(item.id);
    if (!d?.card) return undefined;
    const id = d.card.id;
    const newest = cards().newest.get(id) === item.id && !props.liveCardIds?.has(id);
    return { details: d, card: newest ? (cards().cards.get(id) ?? d.card) : d.card, newest };
  };
  const alignNewest = (item: TranscriptItem) => newestAligns().has(item.id) && !(item.align?.doc && props.liveAlignIds?.has(item.align.doc.id));

  /** Whether a call stands outside the Work run: its kind says (lib/transcript-kinds.ts `outsideWork`, the live run's rule too). */
  const source = useContext(ToolSourceContext);
  const asCard = (it: TranscriptItem): boolean => it.kind === "tool-call" && (outsideWork(kindOf(it, kinds), it.text ?? "") || refusedHere(source, it.toolCallId, it.id));

  /**
   * Consecutive visible working rows draw one timeline, a line per step instead of a card.
   * A paired result draws inside its call's row: it is neither a step nor a break.
   */
  const chains = createMemo(() => {
    const list = rows();
    const callIds = new Set(list.flatMap((it) => (it.kind === "tool-call" && it.toolCallId ? [it.toolCallId] : [])));
    const working = list.map(
      (it) =>
        it.kind === "thinking" ||
        (it.kind === "tool-call" && !asCard(it)) ||
        (it.kind === "tool-result" && !isTourResult(it) && !(it.toolCallId && callIds.has(it.toolCallId))),
    );
    const skip = list.map((it) => it.kind === "tool-result" && !!it.toolCallId && callIds.has(it.toolCallId));
    const runs = workRuns(working, skip);
    // What the folded line reports on, counted FIRST and for the run as a whole: the row that draws
    // that line is the run's first one, and it would otherwise be told the count before its own run
    // had been walked. One error per failed step, never twice for a call and its stored result.
    const failedOf = (it: TranscriptItem): boolean => {
      if (it.kind === "tool-call") {
        const r = it.toolCallId ? results().get(it.toolCallId) : undefined;
        return !!r && toolResultView(r).isError;
      }
      if (it.kind === "tool-result") return !(it.toolCallId && callIds.has(it.toolCallId)) && toolResultView(it).isError;
      return false;
    };
    // A run is folded by ONE key that outlives its rows: the first row's id, which the list keeps
    // across appends and refetches.
    const meta = new Map<number, { key: string; failed: number }>();
    list.forEach((it, i) => {
      const run = runs[i];
      if (!run) return;
      let m = meta.get(run.at);
      if (!m) {
        m = { key: list[run.at]!.id, failed: 0 };
        meta.set(run.at, m);
      }
      if (failedOf(it)) m.failed += 1;
    });
    return new Map(
      list.flatMap((it, i) => {
        const run = runs[i];
        return run ? [[it.id, { ...run, ...meta.get(run.at)! }] as const] : [];
      }),
    );
  });

  /** Who sent each user row, when its marker says (another session §chat.profiles/delivery, the
      Overseer, a baton participant §app.baton/attribution): target id → sender, in any order. The
      Timeline reads the same helper, so the two never disagree (shared/senders.ts). */
  const senders = createMemo(() => sendersOf(props.items));
  const senderOf = (id: string) => senders().get(entryIdOf(id));
  const nameOf = (ref: string) => props.names?.[ref] ?? (ref === "operator" ? "You" : "Someone");
  /**
   * Where the action strips go, by rendered-row index. One per ENTRY: a reply rendered as three
   * blocks is one message, and three strips under it would be three Regenerates for one turn.
   * Computed from the rows actually shown, so hiding tools or thinking moves a strip rather than
   * duplicating or dropping one.
   */
  const strips = createMemo(() => (props.actions ? stripsByRow(rows()) : new Map<number, MessageStrip>()));
  // Only calls after the last user message (or wake nudge or link message — isTurnStart) can still be in flight.
  const lastUserIndex = createMemo(() => {
    for (let i = renderable().length - 1; i >= 0; i--) if (isTurnStart(renderable()[i]!)) return i;
    return -1;
  });
  const openFrom = () => props.openFrom ?? lastUserIndex() + 1;
  /** What the views of Sova's own kinds may ask of this list (components/thread-rows.ts). */
  const threadRows: ThreadRows = {
    author: () => props.author,
    hasUserRow,
    hasCall: (callId) => calls().has(callId),
    result: (callId) => results().get(callId),
    running: (i) => props.streaming && i >= openFrom(),
    tourEarlier,
    cardRow,
    latestAlign,
    alignNewest,
    confirmAnswer: (item, details) => confirmAnswer(props.items, props.items.indexOf(item), details),
    toolSource: () => toolSource,
    row: (i) => rows()[i],
    timing: (id) => timings().get(id),
    senderOf,
    nameOf,
    wrapupShown: showWrapup,
    toggleWrapup: () => setShowWrapup(!showWrapup()),
  };
  /**
   * Tail-first (lib/tail-render): inside a transcript, the newest rows are built with the list and
   * the older ones prepended above them while the browser is idle, up to MAX_BUILT_ROWS, then as
   * the view nears their top or a jump needs them. The window
   * is held as the id of its first row, so an append or a refetch keeps what is already built.
   * Every index below is the row's index in `rows()`, never in the built slice.
   */
  const view = useContext(ScrollerContext);
  const scroller = props.whole ? null : view;
  const toolSource = useContext(ToolSourceContext);
  const rowAt = createMemo(() => {
    const at = new Map<string, number>();
    rows().forEach((r, i) => at.set(r.id, i));
    return at;
  });
  const idAt = (i: number) => windowId(rows(), i);
  const [firstId, setFirstId] = createSignal<string | null>(scroller ? idAt(initialStart(rows().length)) : null);
  const start = createMemo<number>((prev) => (scroller ? carriedStart(firstId(), (id) => rowAt().get(id) ?? -1, rows().length, prev) : 0), 0);
  // The window is held by a row that is on the list: once its row is gone (or there was none, an
  // empty list), it is held again by the row it starts at now, so rows that arrive above later
  // (lib/older-rows) go to the fill instead of being built at once.
  if (scroller)
    createEffect(() => {
      const id = firstId();
      if (rows().length > 0 && (id === null || !rowAt().has(id))) setFirstId(idAt(start()));
    });
  const built = createMemo(() => (start() === 0 ? rows() : rows().slice(start())));
  /**
   * Whether the older-edge line is at the top, settled before the first frame with rows, from those
   * rows and what is known to be above them (lib/older-rows-view `known`): with older rows held or
   * not yet fetched it is there from the first frame; a list that opens on the whole branch never
   * has it, whatever is learned later. Appearing after the rows were painted, it pushed them down
   * by its height for a frame. It goes only with the build of the last rows above (`buildFrom`).
   */
  const edge = createMemo<boolean | null>((prev) => prev ?? (rows().length > 0 ? (props.older?.known() ?? 0) > 0 || start() > 0 : null), null);
  const [edgeGone, setEdgeGone] = createSignal(false);
  /** Builds the rows down from row `i`, for a jump to it (tail-first lists only). */
  let buildTo: ((i: number) => void) | undefined;
  const [hiddenOpen, setHiddenOpen] = createSignal(false);
  let revealHidden: RevealRow | undefined;
  /** A jump's row (lib/jump `jumpToTarget`): only the run, the disclosure or the wrap-up holding it is
      opened, and the hide settings aren't touched. */
  const reveal: RevealRow = ({ rowId }) => {
    if (wrapupRows().has(rowId)) setShowWrapup(true);
    const drawnId = (r: TranscriptItem) => (r.kind === "link" ? null : r.id);
    const at = placeOfRow(rowId, rows().map(drawnId), split()?.hidden.map(drawnId) ?? [], (id) => {
      const run = chains().get(id);
      return foldedRun(run) ? run!.key : undefined;
    });
    if (!at) return null;
    if (at.in === "hidden") {
      setHiddenOpen(true);
      return revealHidden?.({ rowId: at.id }) ?? null;
    }
    if (at.unfold !== undefined) toggleRunFold(at.unfold);
    buildTo?.(at.at);
    return boxNamed(view, "data-entry", at.id);
  };
  props.onReveal?.(reveal);
  const indexOf = scroller ? createMemo(() => new Map(rows().map((r, i) => [r, i] as const))) : null;
  if (scroller) {
    const root = scroller.root();
    const ids = createMemo(() => rows().map((r) => (r.kind === "link" ? null : r.id)));
    /** Builds from row `i` down, keeping the view where it is (`hold`: to the pixel while they draw).
        The build that reaches the top of the branch takes the older-edge line away with it, so the
        view is kept through its going too. */
    const buildFrom = (i: number, hold = false) =>
      scroller.prepend(() => {
        setFirstId(idAt(i));
        if (i <= 0 && props.older?.left() === 0) setEdgeGone(true);
      }, hold);
    // The build of the last rows above can come before this connection says they are the last (rows
    // kept from the last visit, built before the hello, or a chat closed while quiet that sends
    // none): the line then goes once what is known says nothing is above (`known`: the hello's or
    // paint's count, before them the one kept with the rows), kept through its going as a build's is.
    createEffect(() => {
      if (edge() && !edgeGone() && start() === 0 && props.older?.known() === 0) untrack(() => scroller.prepend(() => setEdgeGone(true)));
    });
    let chunk = FIRST_CHUNK;
    let cancel: (() => void) | null = null;
    /** One chunk above the built rows, timed for the next one's size. */
    const buildChunk = () => {
      const next = chunkStart(start(), chunk);
      const t0 = performance.now();
      buildFrom(next, true);
      chunk = nextChunk(chunk, performance.now() - t0);
      return next;
    };
    // The idle fill: up to MAX_BUILT_ROWS (lib/tail-render `fillStops`); past that, the view nearing
    // the top builds the next chunk (below).
    const step = () => {
      cancel = null;
      if (fillStops(rows().length, start())) return;
      const next = buildChunk();
      if (!fillStops(rows().length, next)) schedule();
    };
    const schedule = () => {
      if (cancel) return;
      cancel = whenIdle(step);
    };
    createEffect(() => !fillStops(rows().length, start()) && schedule());
    onCleanup(() => cancel?.());
    // Once the view is within NEAR_TOP_VIEWS (lib/older-rows) viewports of the top of the built rows: rows held but
    // not built (the fill stopped at its cap) are built a chunk at a time, with the view held still;
    // once every row held is built, the next older rows are fetched, and they land above the
    // window, where the fill builds them as any row not built yet. Before the hello or snapshot
    // says what's above (a chat that isn't running, or still starting), the view asks too, unless
    // the rows it opened on are known to reach the top (lib/older-rows `olderStep`).
    const older = props.older;
    const check = () => {
      // A view with no older rows to ask for (props.older unset) holds the whole list.
      const step = olderStep({ start: start(), left: older ? older.left() : 0, known: older ? older.known() : 0, scrollTop: root.scrollTop, clientHeight: root.clientHeight });
      if (step === "build") buildChunk();
      else if (step === "more") void older?.more();
    };
    root.addEventListener("scroll", check, { passive: true });
    onCleanup(() => root.removeEventListener("scroll", check));
    // After a change to what's held or built, when the frame has settled (a short list sits at the
    // top): a frame later, since the follow-scroll for the same change runs in that frame's
    // animation callbacks after this one is queued, and a check before it reads a view not yet at
    // the end (an open would fetch a chunk nobody asked for).
    createEffect(on([start, () => older?.left(), () => rows().length], () => requestAnimationFrame(() => requestAnimationFrame(check))));
    buildTo = (i) => {
      const from = jumpStart(i, start());
      if (from < start()) buildFrom(from);
    };
    onCleanup(registerReveal(root, reveal));
    registerRows(root, {
      has: (entryId) => rowIndexFor(ids(), entryId) >= 0,
      ensure: (entryId) => {
        const i = rowIndexFor(ids(), entryId);
        if (i < 0) return false;
        buildTo!(i);
        return true;
      },
      older: () => {
        const left = props.older?.left();
        return left === null || (left ?? 0) > 0;
      },
      load: (target) => props.older?.load(target) ?? Promise.resolve("missing" as const),
    });
    onCleanup(() => registerRows(root, null));
  }

  return (
    <>
      {/* Held while there are older rows to fetch, so its indicator appearing never moves the view
          (`edge`: decided before the first frame); the indicator (no text; its name is for screen
          readers) shows only while a fetch is slow, a scroll-up chunk or a jump's range, and sticks
          to the top of the view so a jump from the end sees it too. It goes with the build of the
          last rows above, not before: that build keeps the view where it is (ScrollerApi.prepend),
          its going included. */}
      <Show when={scroller && props.older && edge() && !edgeGone()}>
        <div class="older-edge" role="status">
          <Show when={props.older!.slow()}>
            <span class="older-edge-bar skeleton" role="img" aria-label="Loading older messages" />
          </Show>
        </div>
      </Show>
      <ThreadRowsContext.Provider value={threadRows}>
      <For each={built()}>
        {(item, local) => {
          const index = indexOf ? () => indexOf().get(item) ?? local() : local;
          /** The timeline run this row belongs to, when it is the working. */
          const chain = () => chains().get(item.id);
          // The strip every list change rebuilds, kept while it offers the same thing: rows
          // arriving above (a tail-first hello's history), an append or a turn-end reload would
          // otherwise rebuild the buttons of every message on the page.
          const strip = createMemo(() => strips().get(index()), undefined, { equals: sameStrip });
          /** The row's kind, by the toolkit's list in its order (lib/transcript-kinds.ts): the first that matches draws it. */
          const hit = createMemo(() => kindOf(item, kinds), undefined, { equals: sameHit });
          /** The row's hit, when the toolkit draws it. */
          const drawn = (): KindHit | undefined => {
            const h = hit();
            return h?.kind.view ? h : undefined;
          };
          /** The row's height until it is first drawn: its kind's own estimate where the toolkit draws it. */
          const rowEst = () => {
            const h = drawn();
            return rowEstimate(item, ...shownImages(item), !!chain(), foldedRun(chain()), !!chain()?.first, h?.kind.estimate?.(item, h.value));
          };
          return (
          // A link message is a partner's, shown only in the Agents tab (§mesh.links/transcript):
          // no row at all here, not even the wrapper. It still counts as a turn start (above).
          item.kind === "link" ? null : (
          /* A step of a folded run draws nothing at all — as a `<Show>`, because a plain early return
             is read once and would leave the folded run's steps in the page. */
          <Show when={!foldedStep(chain())}>
          {/* The row's box: the outline strip finds an entry's row by it (Jump to Message), and the
              estimate is its height until it is first drawn (content-visibility, app.css). */}
          <div
            class="entry"
            classList={{ "chain-row": !!chain() }}
            data-chain={chain() ? String(chain()!.at) : undefined}
            data-chain-first={chain()?.first ? "" : undefined}
            data-chain-last={chain()?.last ? "" : undefined}
            data-chain-folded={foldedRun(chain()) ? "" : undefined}
            data-entry={item.id}
            style={{ "--entry-est": rowEst() }}
          >
            <Show when={foldable(chain()) ? chain() : null}>{(run) => <ChainFold run={run()} />}</Show>
            <Switch fallback={<Unknown raw={item.entry} />}>
              {/* Rows the toolkit draws, each in its own error box. */}
              <Match when={drawn()}>{(h) => <TranscriptKindRow hit={h()} item={item} limitPath={props.limitPath} index={index} reserve={rowEst()} />}</Match>
              {/* The kinds that draw nothing (a sent marker, a paired result). */}
              <Match when={hit()?.kind.drawsNothing}>{null}</Match>
            </Switch>
            {/* Under the bubble, once per entry (see `strips`): the reply place. */}
            <Show when={strip()}>{(strip) => <ReplyPlaceView place={props.actions!} strip={strip()} />}</Show>
          </div>
          </Show>
          )
          );
        }}
      </For>
      </ThreadRowsContext.Provider>
      <Show when={split()?.hidden.length ? split() : null}>
        {(s) => (
          <HiddenRows calls={s().calls} failed={s().failed} thinking={s().thinking} open={hiddenOpen()} onOpen={setHiddenOpen}>
            {() => <HistoryItems items={s().hidden} author={props.author} names={props.names} streaming={props.streaming} openFrom={s().openFrom} whole onReveal={(r) => (revealHidden = r)} />}
          </HiddenRows>
        )}
      </Show>
    </>
  );
}

/**
 * One piece of the running turn (a message going in, a streamed block, a call, the reply's end), drawn
 * by the first kind whose live form matches it (lib/transcript-kinds.ts `liveKindOf`) in the toolkit's
 * host, as a settled row is. A finished call also keeps what it streamed for the settled row that
 * replaces this one, so a card open now stays drawn while the fetch asks the session file
 * (lib/tool-content).
 */
function LiveRow(props: { input: LiveInput }) {
  const rows = useLiveRows();
  const input = props.input;
  const hit = createMemo(() => liveKindOf(input, rows), undefined, { equals: sameHit });
  const toolSource = useContext(ToolSourceContext);
  if (input.kind === "call")
    createEffect(() => {
      const t = rows.tool(input.block.id);
      if (!toolSource || !t || (t.status !== "done" && t.status !== "error")) return;
      const args = input.block.args ?? t.args;
      toolContent.seed(toolSource, input.block.id, {
        ...(args !== undefined ? { args } : {}),
        result: { output: t.output, isError: t.status === "error", ...(t.details !== undefined ? { details: t.details } : {}) },
      });
    });
  return <Show when={hit()}>{(h) => <TranscriptKindRow hit={h()} input={input} />}</Show>;
}

/** The in-progress run assembled from streaming events. `hideTools` and `hideThinking` drop those
    blocks and put one summary row after the turn, counted from live status. */
export function LiveEntries(props: {
  live: LiveState;
  author: string;
  /** A baton session's names by ref: a live row's sender, once its marker arrived. */
  names?: Record<string, string>;
  hideTools?: boolean;
  hideThinking?: boolean;
  /** The chat's own path when this thread is a held chat (ChatView): the limit row's switch is a
      chat pick, so nothing else (a watched or a subagent transcript) ever gets one. */
  limitPath?: string;
  /** What a message of ours that hasn't been delivered offers — one Remove, from the chat. A row
      the server has already taken (`delivered`) is never asked: nothing can be recalled then, and
      a disabled Remove under every message you ever sent is an affordance that lies. */
  queueActions?: (row: { id?: string; state: LiveUserState; text: string; handed?: boolean }) => MessageActionItem[];
}) {
  const hide = () => ({ tools: !!props.hideTools, thinking: !!props.hideThinking });
  const shows = (b: LiveBlock | undefined) => !!b && !isHiddenBlock(b, hide()) && drawsWhenCompressed(b);
  /** The nearest block before `i` that renders, so a hidden call doesn't repeat the author head. */
  const shownBefore = (blocks: LiveBlock[], i: number) => {
    for (let j = i - 1; j >= 0; j--) if (!isHiddenBlock(blocks[j], hide())) return blocks[j];
    return undefined;
  };
  /** A finished reply's first text block: its head carries the reply's measurement. */
  const firstText = (blocks: LiveBlock[]) => blocks.findIndex((b) => b.type === "text" && !!b.text);
  const hiddenBlocks = () => props.live.entries.flatMap((e) => (e.kind === "assistant" ? e.blocks.filter((b) => isHiddenBlock(b, hide())) : []));
  /** A hidden block streams (live dot) as it would shown: thinking until a later block starts. */
  const hiddenStreams = (b: LiveBlock) => {
    for (const e of props.live.entries) if (e.kind === "assistant" && e.blocks.includes(b)) return blockStreams(e, e.blocks.indexOf(b));
    return true;
  };
  const hidden = createMemo(() => (props.hideTools || props.hideThinking ? liveHiddenCounts(props.live, hide()) : null));
  /**
   * The chain each streaming block belongs to, by the settled transcript's own rule.
   * A hidden block is neither a step nor a break.
   */
  const source = useContext(ToolSourceContext);
  const liveChains = createMemo(() => {
    // Entry boundaries draw nothing. Nulls stand for visible user/error/stop rows instead.
    const blocks: (LiveBlock | null)[] = [];
    for (const e of props.live.entries) {
      if (e.kind !== "assistant") blocks.push(null);
      else {
        blocks.push(...e.blocks);
        if (e.stoppedAt || e.error) blocks.push(null);
      }
    }
    // A call is a step unless its kind keeps it out, by the settled rows' own rule (`outsideWork`):
    // a call whose kind keeps it out never joins the run only to leave it at the handover.
    const ctx = { tool: (id: string) => props.live.tools[id], tourCall: (id: string) => liveTourCalls(props.live.tools).get(id), designCall: (id: string) => liveDesignCalls(props.live.tools).get(id) };
    const working = blocks.map((b) => {
      if (b?.type === "thinking") return true;
      if (b?.type !== "toolCall") return false;
      return !outsideWork(liveKindOf(liveBlockInput(b, NO_FACTS), ctx), b.name) && !refusedHere(source, b.id);
    });
    const skip = blocks.map((b) => b !== null && !shows(b));
    // A streaming run folds under its own key: it has no entry id yet, and its block list only
    // grows at the end, so where it starts is what identifies it. Settling gives it a real id,
    // which is why a run folded while it streamed comes back open.
    // The failures are counted before any block is handed a run, as the settled path counts them.
    const runsList = workRuns(working, skip);
    const failed = new Map<number, number>();
    const running = new Map<number, number>();
    blocks.forEach((b, i) => {
      const run = runsList[i];
      if (!run || b === null) return;
      if (!failed.has(run.at)) failed.set(run.at, 0);
      if (b.type === "toolCall" && props.live.tools[b.id]?.status === "error") failed.set(run.at, failed.get(run.at)! + 1);
      if (b.type === "toolCall" && props.live.tools[b.id]?.status === "running") running.set(run.at, (running.get(run.at) ?? 0) + 1);
    });
    const runs = new Map<LiveBlock, (ChainRun & { key: string; failed: number; running: number }) | null>();
    runsList.forEach((run, i) => {
      const b = blocks[i];
      if (!b) return;
      runs.set(b, run ? { ...run, key: `live:${run.at}`, failed: failed.get(run.at) ?? 0, running: running.get(run.at) ?? 0 } : null);
    });
    return runs;
  });
  const liveChainOf = (block: LiveBlock) => liveChains().get(block) ?? undefined;
  /** What a block's box is found by: its call, or the row it was written as once its reply's end named the entry. */
  const liveRowOf = (b: LiveBlock, entryId: string | undefined, i: number) => (b.type === "toolCall" ? b.id : entryId ? `${entryId}:${i}` : undefined);
  const [hiddenOpen, setHiddenOpen] = createSignal(false);
  /** A jump's row still drawn by this run (lib/jump `jumpToTarget`): the saved rows don't hold it until the turn ends. */
  const reveal: RevealRow = ({ rowId, callId }) => {
    const boxOf = (name: string, key: string) => boxNamed(scroller, name, key);
    for (const e of props.live.entries) {
      if (e.kind === "user") {
        if (e.entryId === rowId) return boxOf("data-entry-read", rowId);
        continue;
      }
      const b = e.blocks.find((b, i) => (b.type === "toolCall" && b.id === callId) || (!!e.entryId && `${e.entryId}:${i}` === rowId));
      if (!b) continue;
      const run = liveChainOf(b);
      if (isHiddenBlock(b, hide())) setHiddenOpen(true);
      else if (foldedRun(run)) toggleRunFold(run!.key);
      return boxOf("data-live-row", liveRowOf(b, e.entryId, e.blocks.indexOf(b))!);
    }
    return null;
  };
  const scroller = useContext(ScrollerContext);
  if (scroller) onCleanup(registerReveal(scroller.root(), reveal));
  /** What the live views may ask of this run (components/thread-rows.ts `LiveRows`). */
  const liveRows: LiveRows = {
    live: () => props.live,
    tool: (callId) => props.live.tools[callId],
    tourCall: (tourId) => liveTourCalls(props.live.tools).get(tourId),
    designCall: (runId) => liveDesignCalls(props.live.tools).get(runId),
    names: () => props.names,
    limitPath: () => props.limitPath,
    get queueActions() {
      return props.queueActions;
    },
  };
  return (
    <LiveRowsContext.Provider value={liveRows}>
      <For each={props.live.entries}>
        {(entry: LiveEntry) => (
          /* What the last row read (ThreadScroller `spot`) needs of a live message: the entry it was
             written as, once its end has named it, or that it is a prompt no start has taken yet. */
          <div
            class="live-entry"
            data-entry-read={entry.entryId}
            data-queued={entry.kind === "user" && !entry.started && !entry.entryId ? "" : undefined}
          >
          <Switch>
            {/* A message going in: a wake, a topic batch, a brief or a turn of yours (lib/transcript-kinds.ts). */}
            <Match when={entry.kind === "user" && entry}>{(e) => <LiveRow input={{ kind: "user", entry: e() }} />}</Match>
            <Match when={entry.kind === "assistant" && entry}>
              {(e) => (
                <>
                  {/* Streaming blocks group like settled rows, across assistant entries too. */}
                  <For each={e().blocks}>
                    {(block, i) => {
                      const chain = () => liveChainOf(block);
                      const input = liveBlockInput(block, {
                        author: () => modelLabel(e().model) ?? props.author,
                        model: () => e().model,
                        streaming: () => blockStreams(e(), i()),
                        showHead: () => shownBefore(e().blocks, i())?.type !== "text",
                        timing: () => (e().done && e().reply && firstText(e().blocks) === i() ? e().reply : undefined),
                        time: () => e().endedAt,
                      });
                      const view = () => <LiveRow input={input} />;
                      return (
                      <Show when={shows(block) && !foldedStep(chain())}>
                        <Show when={compressWork()} fallback={<div class="live-block" data-live-row={liveRowOf(block, e().entryId, i())}>{view()}</div>}>
                        <div
                          data-live-row={liveRowOf(block, e().entryId, i())}
                          classList={{ "chain-live": !!chain() }}
                          data-chain={chain() ? String(chain()!.at) : undefined}
                          data-chain-first={chain()?.first ? "" : undefined}
                          data-chain-last={chain()?.last ? "" : undefined}
                          data-chain-folded={foldedRun(chain()) ? "" : undefined}
                        >
                          <Show when={foldable(chain()) ? chain() : null}>{(run) => <ChainFold run={run()} />}</Show>
                          <Show when={!foldedRun(chain())}>{view()}</Show>
                        </div>
                        </Show>
                      </Show>
                      );
                    }}
                  </For>
                  {/* The reply's end: stopped by you, or its error. */}
                  <For each={liveEndsOf(e())}>{(end) => <LiveRow input={end} />}</For>
                </>
              )}
            </Match>
          </Switch>
          </div>
        )}
      </For>
      <Show when={hidden()?.calls || hidden()?.thinking ? hidden() : null}>
        {(h) => (
          <HiddenRows calls={h().calls} failed={h().failed} running={h().running} thinking={h().thinking} open={hiddenOpen()} onOpen={setHiddenOpen}>
            {() => (
              <For each={hiddenBlocks()}>
                {(b) => (
                  <div class="live-block" data-live-row={liveRowOf(b, undefined, 0)}>
                    <LiveRow input={liveBlockInput(b, { author: () => props.author, model: () => undefined, streaming: () => hiddenStreams(b), showHead: () => false, timing: () => undefined, time: () => undefined })} />
                  </div>
                )}
              </For>
            )}
          </HiddenRows>
        )}
      </Show>
    </LiveRowsContext.Provider>
  );
}

/** A view's rows above its list (lib/older-rows), as its thread reads them. */
export interface OlderRowsApi {
  /** How many; null until the view's hello or snapshot says. */
  left(): number | null;
  /** How many as far as is known now: `left`, or before the hello or snapshot what was known with
      the rows the view opened on (kept from the last visit or fetched ahead); null when nothing
      says. Only for what the page lays out before the hello (the older-edge line), never a count. */
  known(): number | null;
  /** The next chunk above, unless one is on its way; before the hello or snapshot, the file's
      newest rows first (never waiting on the chat). Never rejects. */
  more(): Promise<void>;
  /** The rows down to a jump's target, in one request. */
  load(target: RowTarget): Promise<"here" | "missing" | "stale">;
  /** A scroll-up fetch is taking long enough to say so. */
  slow(): boolean;
}


/** What a transcript offers the rows inside it (tail-first rendering, lib/tail-render). */
interface ScrollerApi {
  /** The transcript element: jumps find its rows through it (lib/jump `registerRows`). */
  root(): HTMLElement;
  /** Runs `build`, which adds rows above the ones on screen, and keeps the view where it was:
      at the bottom while following, else the same distance from the end. With `hold`, the row at
      the top of the view also stays put while the rows just built are first drawn; while a jump's
      row is held (ThreadScroller `land`), that row stays put instead, with or without `hold`. */
  prepend(build: () => void, hold?: boolean): void;
}
const ScrollerContext = createContext<ScrollerApi | null>(null);
/** The box in a transcript whose attribute `name` is `key`: the one a row is drawn in. */
const boxNamed = (view: ScrollerApi | null, name: string, key: string) => view?.root().querySelector<HTMLElement>(`[${name}="${CSS.escape(key)}"]`) ?? null;
/** The characters a message line held in the last transcript measured (`--entry-cols-measured`). */
let lastCols = 0;

/** Runs `fn` once the browser is idle (at the latest after a short wait); returns a cancel. */
function whenIdle(fn: () => void): () => void {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(fn, { timeout: 100 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(fn, 16);
  return () => clearTimeout(id);
}

/** How long a build's anchor is kept for the next build above it (ThreadScroller `anchorOf`). */
const PIN_MS = 2000;
/** Within this distance of the end, the transcript follows new content. */
const FOLLOW_PX = 80;
/** A jump's row is held until it has needed no correction for this many frames in a row... */
const JUMP_QUIET_FRAMES = 20;
/** ...and for this long at most, unless rows are built above it meanwhile. */
const JUMP_HOLD_MS = 2000;
/** A drawing or picture landed on is held longer: what its reply draws above it (a drawing's view loading, a
    frame saying its height) comes later than rows do. */
const PART_QUIET_FRAMES = 60;
/** ...and this long at most while a drawing above it, or its own, hasn't loaded. */
const PART_HOLD_MS = 10_000;
/** How long the row at the top of the view is held after rows were built above it (ThreadScroller
    `holdView`): they are drawn within a few frames. */
const HOLD_MS = 600;
/** How long after the reader's last input, or the last scroll that was theirs, a scroll is still
    theirs: a wheel's or a key's smooth scroll and a fling go on in scroll events a frame apart. */
const INPUT_MS = 300;
/** How long after the reader last opened, closed or typed into something in the rows the view stays where it is
    (ThreadScroller `markToggle`): what that draws, even a moment later, is theirs to look at. */
const OPENED_MS = 1500;
/** Keys that scroll a view, pressed outside a text field: the reader taking the view. */
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);
/** Sent on a transcript right before its streamed rows give way to the saved rows of the same turn. */
const SWAP_EVENT = "sova-swap";

/**
 * Call inside the update that swaps a turn's streamed rows for its saved rows, before it lands (the
 * page still holds the streamed rows): a view not following keeps its place through the swap
 * (§chat.transcript/turn-end-keeps-reader).
 */
export function holdReaderAcrossSwap(path: string): void {
  transcriptRoot(path)?.dispatchEvent(new Event(SWAP_EVENT));
}

/**
 * The transcript scroll region. Follows new content while the user is near the bottom; scrolling
 * up pauses following and offers "Jump to Latest · N new". Changing `resume` forces following
 * (e.g. after the user sends). `banner` sticks to the top of the region.
 */
export function ThreadScroller(props: {
  children: JSX.Element;
  banner?: JSX.Element;
  /** Lines above the scroll region: they take their own height, never covering a row. */
  header?: JSX.Element;
  /** Number of rendered entries, for the "N new" count. */
  count: number;
  resume?: number;
  busy?: boolean;
  /** The session shown here: what a jump from the outline or Timeline looks up. */
  path?: string;
  /** Where to open, for rows kept from the last visit (lib/transcript-cache); the end otherwise. */
  restore?: ScrollSpot | null;
  /** Told where the transcript was when it goes away, and whenever a scroll comes to rest. */
  onSpot?(spot: ScrollSpot): void;
  /** This visit's rows have come (its hello or snapshot): until then, rows kept from the last visit. */
  current?: boolean;
  /** The thread shows a new session's empty state: there is no latest to jump to. */
  empty?: boolean;
  /** Floats over the transcript's end, taking no height (a chat connecting or starting,
      §chat.transcript/instant-open). */
  note?: JSX.Element;
}) {
  const paneId = usePaneId();
  /** THE view, not a workspace pane: only it has the Focus button. */
  const single = usePaneScope().id === null;
  let el!: HTMLElement;
  let follow = true;
  const [away, setAway] = createSignal<number | null>(null); // count when the user scrolled away
  // Resolve once: reading a JSX prop twice would build its DOM twice.
  const banner = children(() => props.banner);
  const header = children(() => props.header);
  // Not header() itself: a <For> with nothing to draw resolves to [], which is truthy.
  const hasHeader = createMemo(() => rendersSomething(header()));

  /** How far the view was from the end when last read: 0 right after a scroll to the bottom. */
  let lastGap = 0;
  const toBottom = () => {
    endJumpHold();
    el.scrollTop = el.scrollHeight;
    scrolledTop = el.scrollTop;
    lastGap = 0;
    seeEnd();
  };
  /** The scroll height a view not following is measured against for coming back to the end: the
      rows as they stood. It rises at once and drops only once the lower height has stood HOLD_MS,
      so rows first drawn shorter than they are (a turn's saved rows at their estimate, for a frame)
      never bring the end to the reader. */
  let endAt = 0;
  /** When a height lower than `endAt` was first seen, since when it has stood. */
  let lowSince: number | null = null;
  const seeEnd = () => {
    const h = el.scrollHeight;
    const now = performance.now();
    if (h < endAt && (lowSince === null || now - lowSince <= HOLD_MS)) {
      lowSince ??= now;
      return;
    }
    endAt = h;
    lowSince = null;
  };
  const resumeFollowing = () => {
    endToggle();
    follow = true;
    setAway(null);
    toBottom();
  };
  // A new session's empty state reads from its top (the title, then the profile cards), never its
  // end, and follows nothing; the first row to land puts the view back to following the end.
  // Only a new VALUE moves the view (lib/hello-steady): every hello re-reads what the prop reads.
  onEmptyChange(
    () => !!props.empty,
    (empty, was) => {
      if (empty)
        queueMicrotask(() => {
          if (!el || !props.empty) return;
          follow = false;
          el.scrollTop = 0;
          scrolledTop = 0;
          lastGap = el.scrollHeight - el.clientHeight;
        });
      else if (was) resumeFollowing();
    },
  );
  /**
   * The row at the top of the view, held for a moment after rows were built above it. Rows built
   * near the view are first drawn a few frames later, at their real height instead of their
   * estimate, and the browser's scroll anchoring doesn't always make up for rows it only just got
   * (Chrome 154, rows built a viewport above the view): the view then moved by the difference.
   * Corrected when the thread's size changes, after layout and before paint; the user's own
   * scroll, or a jump, ends it. A jump's row is held the same way (`land`, its `jump` state).
   */
  let held: { row: HTMLElement; offset: number; until: number; at: number; swap?: true; jump?: { quiet: number; moved: boolean; part: boolean } } | null = null;
  const offsetOf = (row: HTMLElement) => row.getBoundingClientRect().top - el.getBoundingClientRect().top;
  const holdView = () => {
    const s = spot();
    const row = s && !s.follow ? el.querySelector<HTMLElement>(`.thread > .entry[data-entry="${CSS.escape(s.rowId)}"]`) : null;
    held = row ? { row, offset: offsetOf(row), until: performance.now() + HOLD_MS, at: el.scrollTop } : null;
  };
  /**
   * A turn's streamed rows are about to give way to its saved rows (SWAP_EVENT). The row the view
   * is anchored on may be one of those leaving, and the saved rows are first drawn at an estimate,
   * which can clamp the view: a view not following holds the last row that stays, the one at its
   * top or the last one above it. The rows replaced below that one come back at about the height
   * they had. Every scroll meanwhile may be the browser's (a clamp, its anchoring), so only the
   * reader's input after the swap ends this hold (`onInput`).
   */
  const holdAcrossSwap = () => {
    if (follow) return;
    const top = el.getBoundingClientRect().top;
    const rows = el.querySelectorAll<HTMLElement>(".thread > .entry");
    for (let i = rows.length - 1; i >= 0; i--) {
      const box = rows[i]!.getBoundingClientRect();
      if (box.height === 0 || box.top > top) continue;
      held = { row: rows[i]!, offset: box.top - top, until: performance.now() + HOLD_MS, at: el.scrollTop, swap: true };
      // Corrected in the frame the swap lands too, should the thread's size come out the same.
      requestAnimationFrame(keepHeld);
      return;
    }
  };
  /** How much of the view's top the sticky banner lies over. */
  const covered = () => el.querySelector<HTMLElement>(":scope > .transcript-banner")?.offsetHeight ?? 0;
  const keepHeld = () => {
    if (!held) return;
    if (performance.now() > held.until || !held.row.isConnected) {
      held = null;
      return;
    }
    // Never under the reader's own scroll: writing the position stops a fling or a smooth scroll.
    if (readerInput()) return;
    if (held.jump?.part) held.offset = heldOffset(held.offset, held.row.getBoundingClientRect().height, el.clientHeight, covered());
    const delta = anchorCorrection(held.offset, offsetOf(held.row), devicePixelRatio);
    if (delta) {
      const was = el.scrollTop;
      el.scrollTop += delta;
      // At the end of the rows a part that grew can't reach its place: nothing moved then.
      if (held.jump && el.scrollTop !== was) held.jump.moved = true;
    }
    held.at = el.scrollTop;
  };
  /**
   * A jump (lib/jump JUMP_EVENT) lands at once, with no smooth scroll: following stops, as a scroll
   * up would, and the row's center goes to the view's center (a row taller than the view fills it;
   * one the view can't center, at the top or the end of the rows, goes as near as it can). The
   * rows around it are then first drawn at their real heights, not their estimates, above it too,
   * so it is held where it landed, corrected when the thread's size changes (after layout, before
   * paint) and once a frame. How the hold ends: the frame loop below, `keepHeld`, `onScroll`,
   * `onInput` and `endJumpHold`. A `part` (a Show in Chat target) is placed and held itself: what draws
   * above it inside its own row can't push it out of view, and one taller than the view shows its top.
   */
  const land = (target: HTMLElement, part = false) => {
    if (follow) {
      follow = false;
      setAway(props.count);
    }
    const view = el.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    el.scrollTop += part ? box.top - view.top - landingOffset(box.height, el.clientHeight, covered()) : (box.top + box.bottom) / 2 - (view.top + view.bottom) / 2;
    lastGap = el.scrollHeight - el.scrollTop - el.clientHeight;
    const row = part ? target : (target.closest<HTMLElement>(".thread > .entry") ?? target);
    const t0 = performance.now();
    const hold = { row, offset: offsetOf(row), until: t0 + JUMP_HOLD_MS, at: el.scrollTop, jump: { quiet: 0, moved: false, part } };
    held = hold;
    const frame = () => {
      if (held !== hold) return;
      keepHeld();
      if (held !== hold) return;
      const drawing = part && drawingAbove(row);
      if (drawing) hold.until = Math.min(t0 + PART_HOLD_MS, performance.now() + JUMP_HOLD_MS);
      hold.jump.quiet = hold.jump.moved || drawing || loadingAbove(row) ? 0 : hold.jump.quiet + 1;
      hold.jump.moved = false;
      if (hold.jump.quiet >= (part ? PART_QUIET_FRAMES : JUMP_QUIET_FRAMES)) held = null;
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  };
  /** An image still loading in the rows on screen above `row`: it may make them taller when it
      does, so nothing having moved yet doesn't mean nothing will. Rows off screen are never looked
      inside (measuring inside a skipped row lays it out). */
  const loadingAbove = (row: Element) => {
    const top = el.getBoundingClientRect().top;
    for (let r = row.previousElementSibling; r && r.getBoundingClientRect().bottom > top; r = r.previousElementSibling)
      for (const img of r.querySelectorAll("img")) if (!img.complete) return true;
    return false;
  };
  /** A drawing (or a card) whose code hasn't come yet, in `part` or above it in its own row: it holds an estimated height until then. */
  const drawingAbove = (part: Element) =>
    [...(part.closest(".entry, .live-entry")?.querySelectorAll(".vis-reserve, .kind-pending") ?? [])].some(
      (x) => part.contains(x) || !!(part.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_PRECEDING),
    );
  /** Something else places the view: a jump's row is no longer held there. */
  const endJumpHold = () => {
    if (held?.jump) held = null;
  };
  /** The view's width at the last scroll event. */
  let scrolledWidth = 0;
  /** Where the view was at the last scroll event, or the last scroll to the end. */
  let scrolledTop = 0;
  const onScroll = () => {
    const up = el.scrollTop < scrolledTop;
    scrolledTop = el.scrollTop;
    // A scroll right after the reader's input, or right after one of theirs, is theirs too.
    const reader = readerInput();
    if (reader) readerAt = performance.now();
    // A scroll that moved the held row is the user's (the browser's anchoring keeps it in place);
    // not across a swap (`holdAcrossSwap`): their input ends that. A jump's row (`land`) moves while
    // the rows around it are first drawn, so only a scroll that moved it by just as much as the view
    // moved (the view scrolled, the rows stayed) ends that one.
    if (held && el.scrollTop !== held.at) {
      const moved = offsetOf(held.row) - held.offset;
      const theirs = held.jump ? Math.abs(moved + el.scrollTop - held.at) < 1 : !held.swap && Math.abs(moved) >= 1;
      if (theirs) held = null;
      else held.at = el.scrollTop;
    }
    lastGap = el.scrollHeight - el.scrollTop - el.clientHeight;
    seeEnd();
    // The view narrowing or widening reflows the rows, and scroll anchoring's correction can come
    // before `viewResized` and `measured` put a following view back at the end: not scrolling away.
    const width = el.clientWidth;
    let reflowed = false;
    if (width !== scrolledWidth) {
      const first = scrolledWidth === 0;
      scrolledWidth = width;
      if (!first && follow) return;
      reflowed = !first;
    }
    // Any scroll up by the reader's own hand that takes the view off the very end stops following,
    // however small. More than 2px off it: a browser clamp or its
    // scroll anchoring inside INPUT_MS, and a bounce at the end on a phone (scrollTop falling back
    // to its maximum), leave the view at the end. A disclosure the reader toggled is re-read below.
    if (follow && reader && up && lastGap > 2 && !held?.jump && !toggled) {
      follow = false;
      setAway(props.count);
      return;
    }
    const near = lastGap < FOLLOW_PX;
    // A jump never brings following back, even one landing at the end right after a press in the
    // transcript (a card reference), which would otherwise read as the reader's scroll.
    if (near && held?.jump) return;
    // Only the view moving up stops following. Content landing below a following view (a queued
    // message drawn again after a switch back) lands in a task before the frame that settles it,
    // and the browser's scroll anchoring can move the view down meanwhile: that event finds the
    // end far below, and is not the reader leaving it. Back to the end instead. A disclosure the
    // reader just opened is theirs to look at, so following is re-read from where the view is.
    if (follow && !near && !up && !openedChanged()) return settleSoon();
    if (near === follow) return;
    // Following comes back only by the reader's hand (§chat.transcript/turn-end-keeps-reader): their
    // own scroll reaching the end of the rows as they stood (`endAt`), a disclosure they
    // toggled, or the view resized. The browser taking a view that isn't following to the end
    // (clamped as rows below got shorter or left, or its anchoring adding rows inserted above an
    // anchor that then left) is not the reader coming back, even mid-scroll: the view stays where
    // it landed, with Jump to Latest.
    const reached = endAt - el.scrollTop - el.clientHeight < FOLLOW_PX;
    if (near && !(reader && reached) && !toggled && !reflowed) return;
    follow = near;
    setAway(near ? null : props.count);
  };

  /**
   * Something the reader just opened, closed or typed into in the rows (a tool card, thinking, a report, a card's
   * row that opens below itself, a search box narrowing a list): what it adds or removes is theirs to look at, so the
   * view stays where it is and following is re-read from the new position instead of pulling the bottom back into
   * view. If it runs past the bottom of the view, following stops and Jump to Latest shows; new content is followed
   * again once the reader is back at the end. Only the row they acted in counts: while it holds its height, growth
   * anywhere else (a reply streaming below) is followed as ever. Marked at the click, which comes before the open
   * state changes (a disclosure's `toggle` event is queued and may come after the frame that lays the growth out),
   * and again at `toggle`, where a lazy body is built. Held for OPENED_MS after the latest mark, so a list drawn a
   * moment later (a card drawn again with the server's answer) stays put too, or until the reader's own scroll. What
   * marks it: a press on a `<summary>`, on a control that says it opens something (`aria-expanded`) or that it
   * changes the rows around itself (`data-holds-view`), and typing or picking in a field in the rows. Only the clicked
   * disclosure's `toggle` marks it again: one drawn open (an alignment's approach) fires `toggle` as its row is
   * built, and that is new content, not the reader's.
   */
  let toggled = false;
  let toggleTimer: ReturnType<typeof setTimeout> | undefined;
  /** The row the reader acted in, and its height when last read. */
  let opened: { row: Element; h: number } | null = null;
  const heightOf = (row: Element) => (row.isConnected ? row.getBoundingClientRect().height : -1);
  const markToggle = (at: Element) => {
    const row = at.closest(".thread > *") ?? at;
    if (opened?.row !== row) opened = { row, h: heightOf(row) };
    toggled = true;
    clearTimeout(toggleTimer);
    toggleTimer = setTimeout(endToggle, OPENED_MS);
  };
  /** The reader takes the view (their scroll, Jump to Latest), or the hold has run out. */
  const endToggle = () => {
    clearTimeout(toggleTimer);
    toggled = false;
    opened = null;
  };
  /** While held: whether the row the reader acted in changed height since last read (then following is theirs to
      re-read); growth elsewhere is followed as ever. */
  const openedChanged = () => !!opened && toggled && Math.abs(heightOf(opened.row) - opened.h) >= 1;
  /** Following was re-read for that row as it now is. */
  const openedRead = () => {
    if (opened) opened.h = heightOf(opened.row);
  };
  /** The disclosure whose summary was clicked last: its `toggle`, whenever it comes, is the reader's. */
  let clicked: Element | null = null;
  const onClick = (e: MouseEvent) => {
    const target = (e.target as Element | null)?.closest?.("summary, [aria-expanded], [data-holds-view]");
    if (!target) return;
    if (target.matches("summary")) clicked = target.parentElement;
    markToggle(target);
  };
  const onToggle = (e: Event) => {
    if (e.target !== clicked) return;
    clicked = null;
    markToggle(e.target as Element);
  };
  /** Typing into a field in the rows, or picking in one: a search narrowing a list, a box that grows. */
  const onField = (e: Event) => {
    const field = (e.target as Element | null)?.closest?.("input, textarea, select");
    if (field) markToggle(field);
  };
  onCleanup(() => clearTimeout(toggleTimer));
  /**
   * The last row read, for a view left at the end (`props.restore`), until this visit's rows have
   * come: rows that land after it were added while the reader was away, so the view stops on it
   * with "N new" instead of following past them. Dropped once the reader scrolls or touches the
   * transcript, which then goes where they take it.
   */
  let readTo = props.restore?.follow && props.restore.lastRow ? props.restore : null;
  /** The reader has scrolled or touched the transcript since it opened. */
  let touched = false;
  const onTouch = () => {
    readTo = null;
    touched = true;
  };
  /** When the reader last gave the transcript input that can scroll it, or last scrolled it
      (`onScroll` chains a smooth scroll's or a fling's events), and whether a press on it (a
      scrollbar drag) is still held: a scroll then is theirs. */
  let readerAt = -Infinity;
  let pressing = false;
  const readerInput = () => pressing || performance.now() - readerAt < INPUT_MS;
  const onInput = (e: Event) => {
    readerAt = performance.now();
    // The reader takes the view from here, from where they were: the swap's first frame may not
    // have been drawn (or corrected) yet, and their input is meant for the view they saw.
    if (held?.swap) {
      keepHeld();
      held = null;
    }
    // A jump's row is corrected before each paint, so the view they saw is where it is; a
    // correction now would undo the scroll their input may already have started.
    endJumpHold();
    // Their own scroll takes the view from what they opened: a wheel, a swipe, a scroll key outside a field, a press
    // on the scrollbar (on the transcript itself, not a row).
    if (
      e.type === "wheel" ||
      e.type === "touchmove" ||
      (e.type === "keydown" && SCROLL_KEYS.has((e as KeyboardEvent).key) && !(e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]")) ||
      (e.type === "pointerdown" && e.target === el)
    )
      endToggle();
    if (e.type === "pointerdown") pressing = true;
    // A wheel down at the end (of the rows as they stood) scrolls nothing, so no scroll event says
    // the reader is back there.
    if (e.type !== "wheel" || (e as WheelEvent).deltaY <= 0 || follow) return;
    seeEnd();
    if (endAt - el.scrollTop - el.clientHeight < FOLLOW_PX) {
      follow = true;
      setAway(null);
    }
  };
  const onRelease = () => {
    if (!pressing) return;
    pressing = false;
    readerAt = performance.now();
  };
  window.addEventListener("pointerup", onRelease, true);
  window.addEventListener("pointercancel", onRelease, true);
  onCleanup(() => {
    window.removeEventListener("pointerup", onRelease, true);
    window.removeEventListener("pointercancel", onRelease, true);
  });
  const rowOf = (id: string) => el.querySelector<HTMLElement>(`.thread > .entry[data-entry="${CSS.escape(id)}"]`);
  const drawn = (row: Element) => row.getBoundingClientRect().height > 0;
  /** The last row read, by its row id or by the entry id a live row knew (an assistant message's
      rows are `<entry id>:<block>`): its last drawn row. */
  const lastRowOf = (id: string): HTMLElement | null => {
    const exact = rowOf(id);
    if (exact) return exact;
    const entry = entryIdOf(id);
    const rows = [...el.querySelectorAll<HTMLElement>(`.thread > .entry:is([data-entry="${CSS.escape(entry)}"], [data-entry^="${CSS.escape(entry)}:"])`)];
    return rows.filter(drawn).at(-1) ?? rows.at(-1) ?? null;
  };
  const textOf = (row: Element) => (row.querySelector(".message-user .message-text")?.textContent ?? "").replace(/\s+/g, " ").trim();
  /**
   * The row the reader had read to (`readTo`): its last row read, then the live messages drawn
   * below it, now rows of the transcript. First the ones with no entry yet when the reader left
   * (a reply still streaming), the entries right after it; then each queued message, the next
   * prompt when its text is the same (it was delivered while away; one still queued is a live row
   * again, below every row).
   */
  const readRow = (spot: NonNullable<typeof readTo>): HTMLElement | null => {
    let row = spot.lastRow ? lastRowOf(spot.lastRow) : null;
    if (!row) return null;
    const groups: HTMLElement[][] = [];
    for (let next = row.nextElementSibling; next; next = next.nextElementSibling) {
      if (!(next instanceof HTMLElement) || !next.matches(".entry") || !drawn(next)) continue;
      const last = groups.at(-1);
      if (last && entryIdOf(last[0]!.dataset.entry ?? "") === entryIdOf(next.dataset.entry ?? "")) last.push(next);
      else groups.push([next]);
    }
    let i = 0;
    for (let n = spot.unnamed ?? 0; n > 0 && i < groups.length; n--) row = groups[i++]!.at(-1)!;
    for (const text of spot.queued ?? []) {
      const group = groups[i];
      if (group && textOf(group[0]!) === text.replace(/\s+/g, " ").trim()) row = groups[i++]!.at(-1)!;
    }
    return row;
  };
  /** The rows drawn below `row`: what "N new" counts after the last row read. */
  const rowsAfter = (row: Element) => {
    let n = 0;
    for (let next = row.nextElementSibling; next; next = next.nextElementSibling) if (next.matches(".entry") && next.getBoundingClientRect().height > 0) n++;
    return n;
  };
  /** The row the view stopped on, until this visit's rows have come. Rows kept from the last visit
      count whole, this visit's from its hello's first row (`props.count`), so "N new" is counted
      again then. Meanwhile it is still the last row read: a view replaced before then (a chat
      that turns out to be written elsewhere opens as a watch) stops on it again. */
  let heldRow: string | null = null;
  /** The last row read's bottom at the bottom of the view, unless the reader has moved it since. */
  const placeAtRead = (row: HTMLElement) => {
    if (touched || !row.isConnected) return;
    endJumpHold();
    el.scrollTop += row.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom;
    lastGap = el.scrollHeight - el.scrollTop - el.clientHeight;
  };
  /** With rows below the last row read: its bottom at the bottom of the view, not following. Not
      when they're short enough that the view would still be within FOLLOW_PX of the end. */
  const holdAtRead = (): boolean => {
    if (!readTo) return false;
    const row = readRow(readTo);
    if (!row) return false;
    const added = rowsAfter(row);
    if (!added) return false;
    const id = row.dataset.entry ?? "";
    readTo = null;
    // Clamped to what the view can scroll to: a transcript that fits stays following.
    const top = readHoldTop(el, row.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom, FOLLOW_PX);
    if (top === null) return false;
    endJumpHold();
    el.scrollTop = top;
    lastGap = el.scrollHeight - el.scrollTop - el.clientHeight;
    follow = false;
    heldRow = id;
    setAway(Math.max(0, props.count - added));
    // The rows around it are drawn at their real heights in the next frame: place it again then.
    requestAnimationFrame(() => requestAnimationFrame(() => placeAtRead(row)));
    return true;
  };
  createEffect(
    on(
      () => props.current,
      (current) => {
        if (!current || !(readTo || heldRow)) return;
        requestAnimationFrame(() => {
          holdAtRead();
          readTo = null;
          const row = heldRow && !follow ? rowOf(heldRow) : null;
          if (row) {
            setAway(Math.max(0, props.count - rowsAfter(row)));
            placeAtRead(row);
          }
          heldRow = null;
        });
      },
    ),
  );

  /** Content was added or changed: back to the bottom while following. A change in the rows
      (`grownOnly`, the MutationObserver) moves a view off the end only when it added height below
      it, so the gap to the end grew since it was last read: a change that adds nothing (a
      control's state when the chat connects, hidden text, a checkmark) never moves the view. */
  const settle = (grownOnly = false) => {
    // Before following: a scroll event between the rows landing and this frame may have read the
    // view they grew as the reader's own.
    if (holdAtRead()) return;
    if (!follow) return;
    if (openedChanged()) {
      onScroll();
      return openedRead();
    }
    if (grownOnly) {
      const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (gap > 2 && gap - lastGap < 1) return;
    }
    toBottom();
  };
  // A mutation's settle waits for the frame (still before its paint), so the write to `scrollTop`
  // no longer forces a layout of the whole thread inside the task that changed it, once per change.
  // Any caller in that frame asking for a settle whatever grew (`onScroll`) wins over a mutation's.
  let settleFrame = 0;
  let settleAlways = false;
  const settleSoon = (always = true) => {
    if (always) settleAlways = true;
    if (settleFrame) return;
    settleFrame = requestAnimationFrame(() => {
      settleFrame = 0;
      const whatever = settleAlways;
      settleAlways = false;
      settle(!whatever);
    });
  };
  const observer = new MutationObserver(() => settleSoon(false));
  onCleanup(() => {
    observer.disconnect();
    cancelAnimationFrame(settleFrame);
  });
  // Rows change height with no mutation too: an image decoding, a row first drawn at its real
  // height instead of its estimate (content-visibility, app.css). Only a view that sat at the end
  // is put back there: rows drawn above a view scrolling up (a smooth scroll's first frames are
  // still "following") must not pull it back down.
  const resized = typeof ResizeObserver === "function" ? new ResizeObserver(() => (keepHeld(), seeEnd(), lastGap <= 2 && settle())) : null;
  onCleanup(() => resized?.disconnect());
  // The view itself changing height (the composer's status row appearing, a keyboard) never moves
  // a scroll under way, so while following it always goes back to the end. A scroll event can read
  // the new, shorter view before this runs, so it can't wait for `lastGap`.
  const viewResized = typeof ResizeObserver === "function" ? new ResizeObserver(() => follow && !openedChanged() && toBottom()) : null;
  onCleanup(() => viewResized?.disconnect());
  // The characters a message line holds, for the rows' estimates (lib/tail-render `lineCols`), from
  // a probe as wide as a message: set only when it changes, since every row reads it. A new
  // transcript starts from the last one's, so a switch at the same width lays its rows out once.
  // The rows not yet drawn change height with it, after `viewResized` has put a following view
  // back at the end, so it goes back there again; scroll anchoring keeps any other view in place.
  let cols = lastCols;
  const measured =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(([entry]) => {
          const width = entry?.contentRect.width ?? 0;
          if (width <= 0 || lineCols(width) === cols) return;
          cols = lastCols = lineCols(width);
          el.style.setProperty("--entry-cols-measured", String(cols));
          if (follow && !openedChanged()) toBottom();
        })
      : null;
  onCleanup(() => measured?.disconnect());
  /**
   * The row the view holds through a build above it, and where it is to stay: the one its top is in
   * (lib/scroll-anchor), where it is now. Or, when the last build's correction is the last thing
   * that moved the view (`pinned`), that build's row and target again: the view can only scroll by
   * whole device pixels, so each correction leaves the row up to half of one off its target, and
   * measured afresh from where the last one left it, those remainders would add up chunk by chunk.
   */
  const anchorOf = (): { row: HTMLElement; top: number } | null => {
    if (pinned && pinned.row.isConnected && el.scrollTop === pinned.at && performance.now() < pinned.until) return pinned;
    const rows = el.querySelectorAll<HTMLElement>(".thread > .entry");
    const i = anchorIndex(rows.length, (k) => rows[k]!.getBoundingClientRect(), el.getBoundingClientRect().top);
    return i < 0 ? null : { row: rows[i]!, top: rows[i]!.getBoundingClientRect().top };
  };
  /** The last build's anchor and target, the scroll position it left, and until when it is kept: a
      fill's next chunk comes within a moment. */
  let pinned: { row: HTMLElement; top: number; at: number; until: number } | null = null;
  const api: ScrollerApi = {
    root: () => el,
    prepend(build, hold) {
      const anchor = anchorOf();
      build();
      // The rows just added are above the view: not new content to follow. The view keeps the line
      // it shows (and so its distance from the end, which at the bottom is the bottom): the row at
      // its top is measured again and the view scrolled by exactly as far as it moved, never by a
      // distance derived from `scrollHeight`, which is rounded to a whole pixel and left a
      // different fraction behind at every build (a device pixel's step at a ratio like 1.25). The
      // browser's own scroll anchoring usually has done this already; then nothing is written.
      // Nor is anything under the reader's own scroll: a write would stop it.
      observer.takeRecords();
      pinned = null;
      if (anchor?.row.isConnected && !readerInput()) {
        const delta = anchorCorrection(anchor.top, anchor.row.getBoundingClientRect().top, devicePixelRatio);
        if (delta) el.scrollTop += delta;
        pinned = { row: anchor.row, top: anchor.top, at: el.scrollTop, until: performance.now() + PIN_MS };
      }
      const jump = held?.jump;
      if (!jump) {
        if (hold && !follow) holdView();
        return;
      }
      // A jump's row is held (`land`): it stays where it is, through these rows' first drawing too.
      keepHeld();
      if (!held || held.jump !== jump) return;
      held.until = Math.max(held.until, performance.now() + HOLD_MS);
      jump.quiet = 0;
    },
  };
  createEffect(on(() => props.resume, resumeFollowing, { defer: true }));

  /**
   * Where the view is: following, or the first row reaching into the view and how far its top is
   * below the view's top. Measured on the rows' own boxes, never inside them: a row off screen is
   * skipped (content-visibility), and measuring inside one lays it out.
   */
  const spot = (): ScrollSpot | null => {
    if (!el?.isConnected) return null;
    if (follow) {
      // The last row drawn, a live one included (LiveEntries): one whose entry is known by that
      // entry's id; the live messages below it with none yet are counted, the queued ones by text.
      const rows = el.querySelectorAll<HTMLElement>(".thread > :is(.entry, .live-entry)");
      let unnamed = 0;
      const queued: string[] = [];
      let lastRow: string | undefined;
      for (let i = rows.length - 1; i >= 0 && lastRow === undefined; i--) {
        const row = rows[i]!;
        if (row.matches(".entry")) {
          if (drawn(row)) lastRow = row.dataset.entry;
          continue;
        }
        // Laid out as its contents: drawn when anything in it is.
        if (![...row.querySelectorAll("*")].some(drawn)) continue;
        if (row.dataset.entryRead) lastRow = row.dataset.entryRead;
        else if (row.dataset.queued !== undefined) queued.unshift(textOf(row));
        else unnamed++;
      }
      if (lastRow === undefined) return { follow: true };
      return { follow: true, lastRow, ...(unnamed ? { unnamed } : {}), ...(queued.length ? { queued } : {}) };
    }
    const top = el.getBoundingClientRect().top;
    for (const entry of el.querySelectorAll<HTMLElement>(".thread > .entry")) {
      const box = entry.getBoundingClientRect();
      if (box.height === 0) continue; // draws nothing
      if (box.bottom > top) return { follow: false, rowId: entry.dataset.entry ?? "", offset: box.top - top };
    }
    return null;
  };
  let spotTimer: ReturnType<typeof setTimeout> | undefined;
  const reportSpot = () => {
    const s = heldRow && !touched ? { follow: true as const, lastRow: heldRow } : spot();
    if (s) props.onSpot?.(s);
  };
  onCleanup(() => {
    clearTimeout(spotTimer);
    reportSpot();
  });
  /** Opens where `props.restore` says: on its row, at its offset, not following. False when that
      row isn't in this transcript anymore (the caller goes to the end instead). */
  const restoreSpot = (): boolean => {
    const r = props.restore;
    if (!r || r.follow || !r.rowId) return false;
    const place = () => {
      const entry = ensureRendered(r.rowId, el)?.closest(".entry");
      if (!entry) return false;
      endJumpHold();
      el.scrollTop += entry.getBoundingClientRect().top - el.getBoundingClientRect().top - r.offset;
      lastGap = el.scrollHeight - el.scrollTop - el.clientHeight;
      return true;
    };
    const settleThere = () => {
      follow = false;
      setAway(props.count);
      // The rows around it are drawn at their real heights in the next frame: place it again then.
      requestAnimationFrame(() => requestAnimationFrame(place));
    };
    if (place()) {
      settleThere();
      return true;
    }
    // A row the list doesn't hold (kept rows dropped by the hello): fetched down to it
    // (lib/older-rows), and placed then, unless the view has been moved from the end meanwhile.
    const load = loadRow(el, { entry: r.rowId });
    if (load)
      void load.then((x) => {
        if (x !== "here" || !follow || lastGap > 2) return;
        queueMicrotask(() => place() && settleThere());
      });
    return false;
  };

  const newCount = () => {
    const a = away();
    return a === null ? 0 : Math.max(0, props.count - a);
  };

  return (
    <div class="transcript-wrap">
      <Show when={hasHeader()}>
        <div class="transcript-header">{header()}</div>
      </Show>
      <section
        class="transcript pane"
        id={paneId("transcript")}
        aria-label="Transcript"
        aria-busy={props.busy ? "true" : undefined}
        tabindex="0"
        ref={(node) => {
          el = node;
          if (cols) node.style.setProperty("--entry-cols-measured", String(cols));
          observer.observe(node, { childList: true, subtree: true, characterData: true });
          node.addEventListener("click", onClick, true);
          node.addEventListener("toggle", onToggle, true);
          node.addEventListener("input", onField, true);
          node.addEventListener("change", onField, true);
          viewResized?.observe(node);
          node.addEventListener(SWAP_EVENT, holdAcrossSwap);
          node.addEventListener(END_EVENT, () => resumeFollowing());
          // A jump (lib/jump) lands here: cancelled, to tell it so.
          node.addEventListener(JUMP_EVENT, (e) => {
            const detail = (e as CustomEvent<HTMLElement | JumpPart>).detail;
            const row = detail instanceof HTMLElement ? detail : detail?.part;
            if (!(row instanceof HTMLElement) || !node.contains(row)) return;
            e.preventDefault();
            land(row, row !== detail);
          });
          if (props.path) {
            const path = props.path;
            registerTranscript(path, node);
            onCleanup(() => registerTranscript(path, null));
          }
          for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) node.addEventListener(type, onTouch, { passive: true });
          for (const type of ["wheel", "touchstart", "touchmove", "touchend", "pointerdown", "keydown"]) node.addEventListener(type, onInput, { passive: true });
          // Kept rows refetched in the background (lib/recent-preload) may already hold rows added
          // after the last row read.
          queueMicrotask(() => restoreSpot() || (toBottom(), holdAtRead()));
        }}
        onScroll={() => {
          onScroll();
          clearTimeout(spotTimer);
          spotTimer = setTimeout(reportSpot, 150);
        }}
      >
        <Show when={banner()}>
          <div class="transcript-banner">{banner()}</div>
        </Show>
        <div class="transcript-inner">
          <div
            class="thread"
            // Another mesh computer's chat: a link to "this computer" in it means that one, so links never swap here (lib/link-networks).
            data-peer-host={(props.path && hostOf(props.path)) || undefined}
            ref={(thread) => {
              resized?.observe(thread);
              if (props.path) trackTranscript(props.path, thread);
            }}
          >
            <ScrollerContext.Provider value={api}>{props.children}</ScrollerContext.Provider>
          </div>
          <div class="entry-measure" aria-hidden="true" ref={(probe) => measured?.observe(probe)} />
        </div>
      </section>
      {/* Always mounted, shown by attribute: inserting it relaid out the whole transcript at the
          first scroll up (base.css `.jump-latest`). */}
      {/* A playbook's setup card presses this at Start, found by this class and `data-shown`
          (PlaybookCard.tsx, the fold at Start): keep both when changing it. */}
      <button type="button" class="button jump-latest" data-shown={away() !== null && !props.empty ? "" : undefined} onClick={resumeFollowing}>
        <Icon name="chevron-down" small />
        {newCount() > 0 ? `Jump to Latest · ${newCount()} new` : "Jump to Latest"}
      </button>
      {/* The single view only: a workspace pane has no Focus (§chat.transcript/focus-view). */}
      <Show when={single}>
        <FocusToggle />
      </Show>
      {props.note}
    </div>
  );
}

/**
 * Focus (§chat.transcript/focus-view): one round icon button in the transcript's bottom-right
 * corner. On, the stylesheet hides the head's extras, the strips under it and the composer (kept
 * mounted, inert, so its draft survives); the button stays in its corner.
 */
export function FocusToggle() {
  return (
    <button
      type="button"
      class="button focus-toggle"
      aria-pressed={focusView() ? "true" : "false"}
      aria-label="Focus"
      title="Focus"
      onClick={() => setFocusView(!focusView())}
    >
      <Icon name="expand" small />
    </button>
  );
}

/** Placeholder shaped like what lands; nothing shows for the first 300ms. */
export function TranscriptSkeleton() {
  const [show, setShow] = createSignal(false);
  const t = setTimeout(() => setShow(true), 300);
  onCleanup(() => clearTimeout(t));
  return (
    <Show when={show()}>
      <div class="skeleton skeleton-bubble" />
      <div class="stack-2">
        <div class="skeleton skeleton-title" />
        <div class="skeleton skeleton-line skeleton-w92" />
        <div class="skeleton skeleton-line skeleton-w78" />
        <div class="skeleton skeleton-line skeleton-w60" />
      </div>
      <div class="skeleton skeleton-row skeleton-w60" />
    </Show>
  );
}

