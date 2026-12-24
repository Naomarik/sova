import { batch, createEffect, createMemo, createSignal, on, onCleanup, Show, type JSX } from "solid-js";
import { sharingOffHere } from "../lib/public-links";
import type { SessionSummary, TranscriptItem, WatchContext, WatchServerMessage } from "../../shared/protocol";
import { fetchTranscriptRows, wsUrl } from "../lib/api";
import { contextFromItems, contextStateFor } from "../lib/context";
import { createReconnectingSocket } from "../lib/socket";
import { landExplainJump } from "../lib/jump";
import { newestOnly, newRows } from "../lib/older-rows";
import { createOlderRows } from "../lib/older-rows-view";
import { hostOf, sendingOff, sessionViewKey } from "../lib/mesh";
import { cachedTranscript, cacheItems, cacheSpot, keptOlder, transcripts } from "../lib/transcript-cache";
import { copyText, hideThinking, hideTools, setSessionContext, toast } from "../lib/ui-state";
import { usePaneAnnounce } from "../lib/pane-scope";
import { visibleCount } from "../lib/hidden-rows";
import type { WorkerTally, WorkingSplit } from "../lib/workers";
import { Composer, type ComposerReason } from "./Composer";
import { ConnectionBanner } from "./ConnectionBanner";
import { HostSendNotice } from "./HostStateNotices";
import { ChangesSession } from "./ChangesViewer";
import { HistoryItems, ThreadScroller, ToolSourceContext, TranscriptSkeleton } from "./Thread";
import { type ReplyPlace, useReplyAdditions } from "../lib/reply-place";
import type { MessageActionItem } from "./MessageActions";
import { registerReplies } from "../commands/chat-acts";
import {
  actionReason,
  actionsFor,
  COPIED,
  copyable,
  hasReplyText,
  lastReplyText,
  type ActionState,
  SHARE_WAIT_REASON,
} from "../lib/message-actions";
import { shareHref } from "../lib/share-slice";
import { Banner } from "./ui";
import { createMergeCards } from "../lib/merge-cards";
import { createOutsideCardRows } from "../lib/outside-card-rows";
import { createHelperRefusalRows, holdEditMarks } from "../lib/edit-marks";
import { cardInfoRank } from "../lib/merge-queue-card";

/** SR announcements of appended entries are throttled to one per this interval. */
const ANNOUNCE_MS = 5000;

/**
 * Read-only live tail of a session (`/ws/watch`). Never sends anything. `stateBanner` holds only
 * notices with a way out (an unknown writer → Chat Anyway, the TUI closed → Open for Chat); a
 * TUI-owned session has no banner, just the head's Live chip and the composer's read-only reason.
 */
export function WatchView(props: {
  path: string;
  /** The session's id: what an "Open in Session" jump names when it linked by id. */
  sessionId?: string;
  /** The session's folder (its header cwd): where a merge card's turn steps resolve paths. */
  cwd?: string;
  author: string;
  /** A TUI is running this session, so tools without results may still be running. */
  streaming: boolean;
  stateBanner: JSX.Element;
  readOnly: ComposerReason;
  /** False: never fetch the older rows in the background (an earlier Overseer conversation). */
  prefetch?: boolean;
  /** Rows were appended: data derived from the session file may have changed. */
  onAppend?(): void;
  /** Subagents working now (live record); the composer shows them as a status row. */
  workersWorking?: number;
  /** The session's live subagents (before its insight lands, the list count), so that row
      survives all of them settling. */
  workersTotal?: number;
  /** Its workers, live and ended: the trigger's ended note. Null: not known yet. */
  workersTally?: WorkerTally | null;
  /** How that count divides into team members and plain subagents; null: it can't be split. */
  workersSplit?: WorkingSplit | null;
  /** Makes that row a button that toggles the subagents pane. */
  onShowWorkers?(): void;
  workersOpen?: boolean;
}) {
  const announce = usePaneAnnounce();
  // Rows kept from the last visit paint at once; the snapshot reconciles them (lib/transcript-cache).
  const cacheKey = sessionViewKey(hostOf(props.path), props.path);
  const cached = cachedTranscript(cacheKey);
  onCleanup(transcripts.show(cacheKey));
  const [items, setItems] = createSignal<TranscriptItem[] | null>(cached?.items ?? null);
  /** The rows above the list that it doesn't hold (lib/older-rows, as ChatView's). */
  const olderRows = createOlderRows({ path: props.path, items, setItems, kept: () => keptOlder(cached, items()), prefetch: props.prefetch });
  const { older, whole } = olderRows;
  createEffect(on([items, older], ([list, o]) => list && cacheItems(cacheKey, list, o)));
  // The merge queue's cards for this chat (its branches' queue cards, its blocking reviews' cards): a chat open in a
  // terminal can't take the queue's requests, so these are the only place its findings show. Read-only here.
  const queueCards = createMergeCards(() => props.sessionId);
  holdEditMarks(props.path);
  const threadItems = createHelperRefusalRows(createOutsideCardRows(items, queueCards.rows, cardInfoRank), () => props.path);
  /** The last snapshot's first row: rows that arrive above it are history, never "N new". */
  const [newFrom, setNewFrom] = createSignal<string | null>(null);
  // "Open in Session" from an Explanations card: land on that explanation's row once the snapshot
  // is here. Only a jump waiting for this session is claimed, and only once; one whose row isn't
  // here is fetched, down to it.
  createEffect(on([items, older], ([list, o]) => list && landExplainJump({ path: props.path, sessionId: props.sessionId }, list, toast, whole(), o ? olderRows.api.load : undefined)));
  const [error, setError] = createSignal<string | null>(null);
  const [lastUpdate, setLastUpdate] = createSignal<string | null>(null);

  // Context fill: the model's window comes from the snapshot's own context (pi files name the
  // reply's model); the fill itself follows the watched items (last assistant usage on the branch;
  // a compaction after it → null). Only a snapshot that names no window (no reply yet, compacted,
  // an unknown model, a server that predates it) asks the transcript's newest rows for one, once.
  // While the list holds no reply and rows above it aren't fetched, the fill is the server's own
  // (the snapshot's or the last append's): it read the whole branch.
  const [contextWindow, setContextWindow] = createSignal<number | null | undefined>(undefined);
  let askedWindow = false;
  const askWindow = () => {
    if (askedWindow) return;
    askedWindow = true;
    void fetchTranscriptRows(props.path, { tail: true })
      .then((r) => {
        if ("code" in r) throw new Error(r.code);
        if (!contextWindow()) setContextWindow(r.context?.window ?? null);
        if (!items()) setSessionContext(props.path, contextStateFor(r.context ?? null, r.items));
      })
      .catch(() => contextWindow() === undefined && setContextWindow(null)); // the meter just stays without a window
  };
  const windowOf = (ctx: WatchContext | undefined) => (ctx && ctx !== "compacted" ? ctx.window : null);
  const [serverContext, setServerContext] = createSignal<WatchContext | undefined>(undefined);
  createEffect(() => {
    const list = items();
    const window = contextWindow();
    if (!list || window === undefined) return;
    const mine = contextFromItems(list, window);
    const theirs = serverContext();
    setSessionContext(props.path, mine === null && (older()?.left ?? 0) > 0 && theirs !== undefined ? theirs : mine);
  });

  let unannounced = 0;
  let announceTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(announceTimer));
  const noteAppended = (n: number) => {
    unannounced += n;
    if (announceTimer) return;
    announceTimer = setTimeout(() => {
      announceTimer = undefined;
      if (unannounced > 0) announce(`${unannounced} new ${unannounced === 1 ? "entry" : "entries"}.`);
      unannounced = 0;
    }, ANNOUNCE_MS);
  };

  // ---- Per-message actions, read-only ------------------------------------------------------
  /**
   * Watching is reading, so Copy works exactly as it does in a chat — the text is on the screen
   * and nothing owns the clipboard. Rewind and Regenerate would write here, so they carry their
   * reason rather than disappearing — a control that vanishes in one view and exists in another
   * teaches nothing about why.
   */
  const watchState = (wake = false, link = false, topic = false, tourNotice = false): ActionState => ({
    chat: false,
    live: props.streaming,
    streaming: false,
    compacting: false,
    pending: false,
    paused: null,
    wake,
    tourNotice,
    link,
    topic,
  });

  /** What extensions add under its replies: asked once when the view opens (a watch has no run
      of its own to end; lib/reply-place). */
  const additions = useReplyAdditions({ session: () => props.sessionId, local: createMemo(() => !hostOf(props.path)), running: () => false });
  // Copy the last reply (a key or the palette, commands/chat-acts): the text the last reply's own Copy takes.
  createEffect(() => {
    const path = props.path;
    onCleanup(registerReplies(path, () => lastReplyText(items() ?? []), () => hasReplyText(items() ?? [])));
  });
  const watchActions: ReplyPlace = {
    builtIns: [{ id: "sova.message-actions", items(strip) {
      // Sharing off on the session's host (§mesh.public/sharing-off): no Share on a message.
      return actionsFor(strip.role, { copyable: copyable(strip) }).filter((kind) => kind !== "share" || !sharingOffHere(hostOf(props.path))).map((kind): MessageActionItem => {
        switch (kind) {
          case "copy":
            return { kind, reason: null, run: async () => void (await copyText(strip.text, COPIED)) };
          case "share": {
            const id = props.sessionId;
            return { kind, reason: id ? null : SHARE_WAIT_REASON, run: () => void (id && (location.hash = shareHref(id, { host: hostOf(props.path), from: strip.entryId }))) };
          }
          default:
            return { kind, reason: actionReason(kind, watchState(!!strip.fromWake, !!strip.fromLink, !!strip.fromTopic, !!strip.fromTourNotice)), run: () => {} };
        }
      });
    } }],
    added: additions.added,
    runChip: additions.runChip,
  };

  const socket = createReconnectingSocket<WatchServerMessage>(newestOnly(wsUrl("/ws/watch", props.path)), {
    onMessage(msg) {
      switch (msg.type) {
        case "snapshot": {
          // May repeat if the file is rewritten: always replace. The newest rows; the rest are
          // fetched when wanted (lib/older-rows), and rows kept above the first are its ancestors.
          setError(null);
          const w = windowOf(msg.context);
          if (w) setContextWindow(w);
          else askWindow();
          batch(() => {
            if (msg.context !== undefined) setServerContext(msg.context);
            olderRows.hello(msg);
            setNewFrom(msg.items[0]?.id ?? null);
          });
          setLastUpdate(new Date().toISOString());
          break;
        }
        case "append": {
          const w = windowOf(msg.context);
          if (w && !contextWindow()) setContextWindow(w);
          if (msg.context !== undefined) setServerContext(msg.context);
          setItems((prev) => [...(prev ?? []), ...msg.items]);
          setLastUpdate(new Date().toISOString());
          noteAppended(msg.items.length);
          props.onAppend?.();
          break;
        }
        case "error":
          setError(msg.message);
          break;
      }
    },
  });

  return (
    <>
      <ThreadScroller
        path={props.path}
        restore={cached?.spot}
        onSpot={(spot) => cacheSpot(cacheKey, spot)}
        current={lastUpdate() !== null}
        count={visibleCount(newRows(items() ?? [], newFrom()), { tools: hideTools(props.path), thinking: hideThinking(props.path) })}
        busy={!items()}
        banner={
          <div class="stack-2">
            {props.stateBanner}
            <ConnectionBanner socket={socket} watch lastUpdate={lastUpdate()} />
            <Show when={error()}>
              <Banner
                tone="error"
                title="Couldn't load this transcript."
                body={
                  <>
                    The file at <code>{props.path}</code> wasn't changed. {error()}
                  </>
                }
                action={
                  <button type="button" class="button button-sm" onClick={() => socket.reconnect()}>
                    Retry
                  </button>
                }
              />
            </Show>
          </div>
        }
      >
        <Show when={items()} fallback={<TranscriptSkeleton />}>
          {(list) => (
            <Show
              when={list().length > 0 || !whole()}
              fallback={
                <div class="empty">
                  <p class="empty-title">0 entries in this session so far.</p>
                  <p class="empty-body">They show up here as pi writes them.</p>
                </div>
              }
            >
              <ChangesSession.Provider value={{ get path() { return props.path; }, get cwd() { return props.cwd; } }}>
              <ToolSourceContext.Provider value={{ kind: "pi", path: props.path }}>
              <HistoryItems
                items={threadItems() ?? list()}
                author={props.author}
                streaming={props.streaming}
                hideTools={hideTools(props.path)}
                hideThinking={hideThinking(props.path)}
                actions={watchActions}
                older={olderRows.api}
              />
              </ToolSourceContext.Provider>
              </ChangesSession.Provider>
            </Show>
          )}
        </Show>
      </ThreadScroller>
      <Show
        when={sendingOff(props.path)}
        fallback={
          <Composer
            path={props.path}
            readOnly={props.readOnly}
            running={false}
            stopping={false}
            detail={null}
            workersWorking={props.workersWorking}
            workersTotal={props.workersTotal}
            workersTally={props.workersTally}
            workersSplit={props.workersSplit}
            onShowWorkers={props.onShowWorkers}
            workersOpen={props.workersOpen}
            onSend={() => false}
            onAbort={() => {}}
          />
        }
      >
        {(r) => <HostSendNotice host={hostOf(props.path)!} reading={r()} />}
      </Show>
    </>
  );
}
