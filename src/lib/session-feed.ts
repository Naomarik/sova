// The live session feed (WS /ws/watch?feed=sessions): the server pushes each session's decision
// marks — attention signals and tags — as they change, so a row's mark appears or clears at once
// instead of at the next list poll. This host's feed only; a peer's rows keep their list fields.
// It also carries the sidebar's one live figure, the LLM calls in flight across this host and every
// connected host, which the server adds up itself.

import { loadClaudeCatalog } from "./claude-catalog";
import { noteMergeCards, noteMergeFeed } from "./merge-queue-client";
import { noteReleaseFeed } from "./releases-client";
import { noteLandingQueue, noteLandingRelease, refreshLandingSummary } from "./landing-bar-store";
import { batch, createEffect, createSignal, onCleanup } from "solid-js";
import type { AttentionDigest, LlmInflight, OverseerInfo, SessionFeedMessage } from "../../shared/protocol";
import { sameInflight } from "./llm-inflight";
import { loadSessionGroups } from "./session-groups";
import type { ListRows } from "./list-rows";
import { applyMarks, createNudgeThrottle, EMPTY_OVERLAY, type MarksOverlay } from "./signals";
import { createReconnectingSocket } from "./socket";
import { loadPublicLinks } from "./public-links";
import { onLabelsAsk, withLabels } from "./labels-ask";
import { clearMeshProposals, noteMeshProposals } from "./mesh-proposals";
import { noteReadAgain, noteReadAgainGap } from "./read-again";
import { editMarksResync, noteEditMarks } from "./edit-marks";

const [overlay, setOverlay] = createSignal<MarksOverlay>(EMPTY_OVERLAY);
/** What the feed has said, for `overlaid` (src/lib/signals.ts). Empty while the socket is down. */
export const marksOverlay = overlay;

const [inflight, setInflight] = createSignal<LlmInflight | null>(null, { equals: sameInflight });
/** The LLM calls in flight as the current connection last pushed them; null (unknown) until its
    first `llm_inflight` frame, and again from the moment the socket is down. A previous
    connection's figure is never kept. An unchanged frame doesn't notify. */
export const llmInflight = inflight;

const [open, setOpen] = createSignal(false);
/** The feed's socket is open: what it pushes is current. A view that polls only to stand in for a
    push (App's busy-row re-read) stops while this is true. */
export const sessionFeedOpen = open;

/** Who takes the Overseer's state and the attention digest the feed pushes (App: its two reads). */
export interface FeedPushListener {
  /** The socket (re)opened, or the tab was shown again: nothing pushed in between reached the
      page, so the full values are read once now. */
  resync(): void;
  attention(digest: AttentionDigest): void;
  overseer(info: OverseerInfo): void;
}
const listeners = new Set<FeedPushListener>();
/** Take the feed's pushes until the returned function is called. */
export function onFeedPush(l: FeedPushListener): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** The list that follows the feed's `rows` frames (App's, lib/list-rows.ts), if one is set. */
let rows: ListRows | null = null;
/** The open feed's throttled list read, while one is open. */
let readList: (() => void) | null = null;

/** Follow the feed's changed rows with `r` (App, before the sidebar opens the feed): the feed then
    asks for rows (`&rows=1`) and hands every rows frame to `r`. Until the returned function. */
export function followListRows(r: ListRows): () => void {
  rows = r;
  return () => {
    if (rows === r) rows = null;
  };
}

/** Re-read the list through the open feed's throttle (one burst, two reads), or at once with no feed. */
export function requestListRead(fallback: () => void): void {
  if (readList) readList();
  else fallback();
}

export const sessionFeedUrl = () => `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/ws/watch?feed=sessions${rows ? "&rows=1" : ""}`;

/**
 * Opens the feed for as long as the calling owner lives (the sidebar, which lives as long as the
 * page). Every (re)connect starts from nothing: the server's first message is a full snapshot, and
 * until it lands the list is the truth. A feed whose socket dropped tries again at once when the
 * reader comes back to the page (lib/socket, lib/page-back), as every reconnecting socket does.
 *
 * `refreshList` re-reads the session list. The feed calls it (throttled, `createNudgeThrottle`)
 * when the server says the list changed beyond the marks — a session a TUI just started, one that
 * went away, a live/busy flip — which no poll would catch: the list is otherwise re-read only on
 * focus, while a row is busy with the feed down, and after this tab's own actions. A reconnect
 * re-reads it too, through `onReconnect` when given (App's return read, which one read sent just before
 * covers: coming back to the page reopens the socket and focuses the window at once): the list may have
 * changed while the socket was down.
 *
 * It also carries the Overseer's state and the attention digest, each pushed whole when it changes
 * (no snapshot on connect): every open tells the `onFeedPush` listeners to read both once.
 *
 * With a list following rows (`followListRows`), the socket asks for them: a server that has them
 * sends the changed rows instead of `list_changed`, and the list re-reads only when it can't follow
 * them (lib/list-rows.ts); one that doesn't is read the old way.
 */
export function openSessionFeed(refreshList: () => void, onReconnect?: () => void): void {
  const nudges = createNudgeThrottle(refreshList);
  const following = rows;
  readList = () => nudges.nudge();
  onCleanup(() => {
    nudges.cancel();
    readList = null;
  });
  // The labels this page reads (lib/labels-ask) ride on the URL, read at each connect.
  const url = sessionFeedUrl();
  const socket = createReconnectingSocket<SessionFeedMessage>(() => withLabels(url), {
    onOpen: (isReconnect) => {
      following?.socketOpened();
      setOverlay(EMPTY_OVERLAY);
      setInflight(null);
      if (isReconnect) {
        if (onReconnect) onReconnect();
        else nudges.nudge();
        // A group change while the socket was down was never pushed.
        void loadSessionGroups();
        // Nor was an extension's request to be read again.
        noteReadAgainGap();
        // Nor were an open chat's refused edits.
        editMarksResync();
      }
      for (const l of listeners) l.resync();
      // The learned Claude list, at the app's start and after a socket gap (a change meanwhile was never pushed).
      void loadClaudeCatalog();
      // Frames are never sent on connect: the landing bar reads its starting picture once per open.
      void refreshLandingSummary();
      // Where links open and its tunnels: read once per open; a change meanwhile was never pushed.
      void loadPublicLinks();
      // An extension's waiting mesh proposals: the server sends them on connect only while any wait (§mesh.lan/proposals).
      clearMeshProposals();
    },
    onMessage: (msg) => {
      // One update, one step: a frame sets the archived count and the rows apart (lib/list-rows), and between the two a
      // list of archived chats alone would read as no sessions.
      if (batch(() => following?.message(msg))) return;
      if (msg.type === "marks") setOverlay((o) => applyMarks(o, msg));
      else if (msg.type === "list_changed") nudges.nudge();
      // A group made, renamed, reordered or deleted, or a member in or out, in any window or by the Overseer: the
      // groups and the rows' groupId both change (§app.session-list/groups).
      else if (msg.type === "groups_changed") {
        void loadSessionGroups();
        nudges.nudge();
      }
      // A new Claude model, or one Claude Code dropped: no restart, no reload (§app.claude-code-provider/catalog).
      else if (msg.type === "claude_models_changed") void loadClaudeCatalog({ serverChanged: true });
      // Never a reason to re-read the list: the count is its own fact.
      else if (msg.type === "llm_inflight") setInflight(msg.inflight);
      else if (msg.type === "attention") for (const l of listeners) l.attention(msg.digest);
      else if (msg.type === "overseer") for (const l of listeners) l.overseer(msg.info);
      // A project's merge queue moved: its tab takes the view, and worktree rows reload when an entry moved.
      else if (msg.type === "merge_queue") {
        noteMergeFeed(msg);
        noteLandingQueue(msg.view);
      } else if (msg.type === "release") {
        noteReleaseFeed(msg);
        noteLandingRelease(msg.view);
      }
      // A chat's merge queue cards moved: that chat's thread takes them.
      else if (msg.type === "merge_cards") noteMergeCards(msg);
      // A tunnel started or ended, or the setting changed (§mesh/tunnel): re-read it, never poll it.
      else if (msg.type === "public_links_changed") void loadPublicLinks();
      // An extension's mesh proposals that wait for the person: Sova's own dialog shows them (§mesh.lan/proposals).
      else if (msg.type === "mesh_proposals") noteMeshProposals(msg);
      // An extension's answer for one of its places changed (§app.extensions/read-again): that place asks it again.
      else if (msg.type === "extension_read_again") noteReadAgain(msg);
      // An edit was refused, allowed or went unchecked (§app.extensions/edit-refused): a view of that chat reads them again.
      else if (msg.type === "edit_marks_changed") noteEditMarks(msg);
    },
  });
  createEffect(() => setOpen(socket.status() === "open"));
  // Labels read or no longer read: a fresh socket with the new URL (its first frame is a snapshot,
  // and the reconnect re-reads the list). Never fires while no extension declares a list.
  onCleanup(onLabelsAsk(() => socket.reconnect()));
  onCleanup(() => {
    setOverlay(EMPTY_OVERLAY);
    setInflight(null);
    setOpen(false);
  });
  // Down is down: stale marks and a stale count must not outlive the socket that kept them current.
  createEffect(() => {
    if (socket.status() === "open") return;
    following?.socketClosed();
    setOverlay(EMPTY_OVERLAY);
    setInflight(null);
  });
}
