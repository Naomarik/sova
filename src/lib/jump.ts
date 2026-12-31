// Jumping to a session entry in the transcript on screen. The thread renders each entry as
// `<div class="entry" data-entry="<id>">`, and an assistant entry's blocks as `<id>:<i>`, so an
// id resolves either to its own row or to the first row of the entry it belongs to. The outline
// strip and the Timeline's input rows all land here.

import type { RowTarget } from "./older-rows";

/** How long the row we landed on stays tinted. */
export const JUMP_HIGHLIGHT_MS = 1500;
/** The tint's class, on the landed-on row. */
export const JUMP_CLASS = "entry-jumped";
/** Dispatched on the transcript with the row to land on (`detail`): the transcript stops following
    the bottom, places the row and holds it, and cancels the event to say it did. A `JumpPart` detail
    is placed and held itself, not its row, by its top when it is taller than the view. */
export const JUMP_EVENT = "sova-jump";
/** Dispatched on the transcript: go to its end and follow it, as Jump to Latest does. */
export const END_EVENT = "sova-end";
export interface JumpPart {
  part: HTMLElement;
}

const escape = (id: string) => (typeof CSS !== "undefined" && CSS.escape ? CSS.escape(id) : id.replace(/["\\]/g, "\\$&"));

/**
 * The ENTRY id behind a rendered row's id. The thread gives an assistant message one item per
 * content block, with ids `${entryId}:${blockIndex}` (plus `:stop`), so a row's id is frequently
 * not an entry id at all. Anything that talks to the server about an entry has to send this, and
 * anything matching a server-supplied entry id against rendered rows has to compare with it.
 */
export const entryIdOf = (rowId: string): string => {
  const i = rowId.indexOf(":");
  return i < 0 ? rowId : rowId.slice(0, i);
};

/**
 * The selectors to try, in order: the entry's own rows, then — for a block id like `<id>:2` —
 * the rows of the entry it came from. A transcript that shows the entry but not that block
 * still answers the jump.
 */
export function entrySelectors(entryId: string): string[] {
  const one = (id: string) => `[data-entry="${escape(id)}"], [data-entry^="${escape(id)}:"]`;
  const i = entryId.indexOf(":");
  return i < 0 ? [one(entryId)] : [one(entryId), one(entryId.slice(0, i))];
}

/**
 * The transcript element of each session on screen, by session path. One pane per path, so this
 * is where a jump finds the right transcript in a workspace; the single-session view registers
 * here too, and anything that doesn't know a path falls back to the bare `#transcript`.
 */
const transcripts = new Map<string, HTMLElement>();

/** Called by the transcript itself: `el` on mount, null on cleanup. */
export function registerTranscript(path: string, el: HTMLElement | null): void {
  if (el) transcripts.set(path, el);
  else transcripts.delete(path);
}

/**
 * The transcript to search: the pane for `path` when there is one, else the one on the page.
 */
export function transcriptRoot(path?: string | null): HTMLElement | null {
  const el = path ? transcripts.get(path) : undefined;
  if (el?.isConnected) return el;
  return document.getElementById("transcript");
}

/**
 * The rows a transcript renders, as data. The thread opens on its newest rows and builds the older
 * ones in the background (lib/tail-render), so a row can be on the branch and not in the DOM yet:
 * "is it there" is asked of these, and a jump mounts its target before it scrolls.
 */
export interface TranscriptRows {
  /** Whether the thread renders a row for this entry, built yet or not. */
  has(entryId: string): boolean;
  /** Builds every row from this entry's down, now, and a few above it (lib/tail-render
      `jumpStart`), so it can sit in the middle of the view. False when the thread has no such row. */
  ensure(entryId: string): boolean;
  /** The branch may have rows above the list that the view doesn't hold yet (lib/older-rows):
      a row that isn't here may still be there, so "not there" isn't known yet. */
  older(): boolean;
  /** Fetches the rows down to `target`, so the list holds it: "missing" when the branch has no
      such row, "stale" when a new hello replaced the list meanwhile. */
  load(target: RowTarget): Promise<"here" | "missing" | "stale">;
}

const rowSources = new WeakMap<HTMLElement, TranscriptRows>();

/** Called by the thread inside a transcript: its rows on mount, null on cleanup. */
export function registerRows(root: HTMLElement, rows: TranscriptRows | null): void {
  if (rows) rowSources.set(root, rows);
  else rowSources.delete(root);
}

/**
 * The entry's rendered row, built first if the thread hasn't reached it yet; null when the
 * transcript has no row for it. A transcript that doesn't register its rows (a worker's) answers
 * from the DOM alone, as does a row only an open hidden-rows disclosure shows.
 */
export function ensureRendered(entryId: string, root: HTMLElement | null = transcriptRoot()): HTMLElement | null {
  if (!root) return null;
  rowSources.get(root)?.ensure(entryId);
  return findEntryRow(entryId, root);
}

/** Whether the transcript may have rows above the ones it holds: until they're fetched, a row
    that isn't there may still be on the branch. */
export function rowsOlder(root: HTMLElement | null = transcriptRoot()): boolean {
  return !!root && !!rowSources.get(root)?.older();
}

/** Fetches the transcript's rows down to `target` (lib/older-rows); null when it has none above
    the ones it holds, so a row not there isn't there. */
export function loadRow(root: HTMLElement | null, target: RowTarget): Promise<"here" | "missing" | "stale"> | null {
  const rows = root ? rowSources.get(root) : undefined;
  return rows?.older() ? rows.load(target) : null;
}

/** Whether the transcript has a row for this entry, built yet or not: the outline strip's
    "Jump to Message" is offered on this. */
export function hasEntryRow(entryId: string, root: HTMLElement | null = transcriptRoot()): boolean {
  if (!root) return false;
  return !!rowSources.get(root)?.has(entryId) || !!findEntryRow(entryId, root);
}

/** The rendered row for an entry id, or null when the transcript doesn't show it (compacted
    away, or a different session on screen). */
export function findEntryRow(entryId: string, root: ParentNode | null = transcriptRoot()): HTMLElement | null {
  if (!root) return null;
  for (const selector of entrySelectors(entryId)) {
    const wrap = root.querySelector<HTMLElement>(selector);
    const row = wrap?.firstElementChild as HTMLElement | null;
    if (row) return row;
  }
  return null;
}

/**
 * Land on the entry's row, in the middle of the transcript, at once, and tint it briefly, so the
 * eye can find where it landed. The transcript places it and holds it there while the rows around
 * it are first drawn (ThreadScroller); one that doesn't take the jump gets the row put in its
 * middle once. Returns false when the transcript has no such row: callers say so rather than
 * scrolling nowhere. `path` picks the pane in a workspace; without it, the page's transcript.
 */
export function jumpToEntry(entryId: string, path?: string | null): boolean {
  const root = transcriptRoot(path);
  const row = ensureRendered(entryId, root);
  if (!row) return false;
  const taken = root ? !root.dispatchEvent(new CustomEvent<HTMLElement>(JUMP_EVENT, { detail: row, cancelable: true })) : false;
  if (!taken) row.scrollIntoView({ block: "center", behavior: "instant" });
  tint(row);
  return true;
}

const tints = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
/** The landed-on element's brief tint; landing on it again starts it over. */
function tint(el: HTMLElement): void {
  clearTimeout(tints.get(el));
  el.classList.add(JUMP_CLASS);
  tints.set(el, setTimeout(() => el.classList.remove(JUMP_CLASS), JUMP_HIGHLIGHT_MS));
}

/** The jump waiting for older rows, if any: a newer jump replaces it. */
let waitingJump: (() => void) | null = null;

/**
 * `jumpToEntry`, except that a row not there while the transcript may have older rows it doesn't
 * hold isn't "not there" yet: the rows down to it are fetched in one request, then the jump lands
 * (or, the branch having no such row, calls `missing`). A slow fetch shows at the transcript's top
 * edge (lib/older-rows `slow`), as a scroll-up fetch does; nothing is said. A newer jump, from
 * anywhere, drops a waiting one. A new hello meanwhile (a rewind, a reconnect) asks again, once.
 */
export function jumpWhenArrived(entryId: string, path: string | null | undefined, missing: () => void): "jumped" | "waiting" | "missing" {
  return arrive(entryId, path, missing, () => jumpToEntry(entryId, path) && "jumped");
}

/** Goes to the end of the chat, dropping a jump still waiting for older rows. False: no transcript is on screen. */
export function jumpToEnd(path?: string | null): boolean {
  waitingJump?.();
  waitingJump = null;
  const root = transcriptRoot(path);
  root?.dispatchEvent(new CustomEvent(END_EVENT));
  return !!root;
}

/** `jumpWhenArrived` for any landing: `land` lands, or says false when no row is there. */
function arrive(entryId: string, path: string | null | undefined, missing: () => void, land: () => "jumped" | "waiting" | false): "jumped" | "waiting" | "missing" {
  waitingJump?.();
  waitingJump = null;
  const now = land();
  if (now) return now;
  const first = loadRow(transcriptRoot(path), { entry: entryId });
  if (!first) {
    missing();
    return "missing";
  }
  let over = false;
  const done = () => {
    over = true;
  };
  waitingJump = done;
  const settle = (r: "here" | "missing" | "stale", again: boolean) => {
    if (over) return;
    if (r === "stale" && again) {
      const retry = loadRow(transcriptRoot(path), { entry: entryId });
      if (retry) return void retry.then((x) => settle(x, false));
    }
    done();
    waitingJump = null;
    // Outside the list's update: the rows it added are built by the jump itself (`ensure`).
    queueMicrotask(() => (r === "here" && land()) || missing());
  };
  void first.then((r) => settle(r, true));
  return "waiting";
}

// ---- Show in Chat: a row's own part --------------------------------------------------------------

/** What a Show in Chat lands on: a row the chat draws, or its `index`-th drawing or picture. */
export interface JumpTarget {
  rowId: string;
  part?: "drawing" | "image";
  /** The picture's place in its result or user row. The drawing's place among the reply's, as the light
      row lists them, or among all of an alignment's visuals: the document's own, then its questions'. */
  index?: number;
  /** A picture named by path (`part` "image"): the attachment's path as the row has it, in place of `index`. */
  file?: string;
  /** The row's tool call, when it has one: a turn still running knows its rows by it. */
  callId?: string;
}

/** Opens only what hides the target's row in one list (a folded run, the disclosure of hidden steps, a
    folded wrap-up), builds it, and gives the box it is drawn in; null when that list has no such row. */
export type RevealRow = (target: Pick<JumpTarget, "rowId" | "callId">) => HTMLElement | null;

const reveals = new WeakMap<HTMLElement, Set<RevealRow>>();

/** Called by each list inside a transcript (the settled rows, the running turn); returns its undo. */
export function registerReveal(root: HTMLElement, reveal: RevealRow): () => void {
  const set = reveals.get(root) ?? new Set();
  reveals.set(root, set.add(reveal));
  return () => void set.delete(reveal);
}

function revealRow(target: JumpTarget, root: HTMLElement): HTMLElement | null {
  const lists = reveals.get(root);
  // A transcript that doesn't register (a worker's) has only what its page shows.
  if (!lists?.size) return findEntryRow(target.rowId, root)?.closest<HTMLElement>("[data-entry]") ?? null;
  for (const reveal of lists) {
    const box = reveal(target);
    if (box) return box;
  }
  return null;
}

/** What the row draws in its box, past the run's own fold control and wrappers with no box of their own. */
function drawnIn(box: HTMLElement): HTMLElement | null {
  let el = box.querySelector<HTMLElement>(":scope > :not(.chain-fold)");
  while (el && el.getClientRects().length === 0 && el.firstElementChild) el = el.firstElementChild as HTMLElement;
  return el;
}

/** A chat's own drawing kind (`vis <owner>.<name>`): counted even where it can only show its source. */
const ownKindSource = (el: Element) => /^vis \S+\.\S+$/.test(el.querySelector(".md-code-lang")?.textContent?.trim() ?? "");

/** The target's own element inside its row, if it is on the page. */
function partIn(box: HTMLElement, target: JumpTarget): HTMLElement | null {
  const all = (selector: string) => [...box.querySelectorAll<HTMLElement>(selector)];
  const index = target.index ?? 0;
  if (target.part === "drawing") {
    const visuals = all(".align-visual");
    if (visuals.length) return visuals[index] ?? null;
    // A markdown block opened as Rendered draws its own: they aren't the reply's.
    const drawings = all(".md-vis[data-vis], .md-vis-source").filter((el) => !el.closest(".md-code-rendered") && (el.matches(".md-vis") || ownKindSource(el)));
    return drawings[index] ?? null;
  }
  if (target.file !== undefined) {
    const named = all("[data-path-chip], .message-attachment").find((el) => (el.dataset.pathChip ?? (el.title || el.querySelector<HTMLElement>(":scope > summary")?.title)) === target.file);
    if (named instanceof HTMLDetailsElement) named.open = true;
    return named ?? null;
  }
  return all(".message-images .thumb").filter((el) => !el.closest(".message-attachment, .md"))[index] ?? null;
}

/** How long a landing waits for a step's card, opened for it, to draw the picture; then it lands on the row. */
const PART_WAIT_MS = 1500;

/** Lands on `el`, itself placed and held, opening the disclosures it is folded in (its card's own fold). */
function landOn(el: HTMLElement, box: HTMLElement, root: HTMLElement): void {
  for (let d = el.parentElement?.closest("details"); d && box.contains(d); d = d.parentElement?.closest("details")) d.open = true;
  const taken = !root.dispatchEvent(new CustomEvent<JumpPart>(JUMP_EVENT, { detail: { part: el }, cancelable: true }));
  if (!taken) el.scrollIntoView({ block: el.offsetHeight > root.clientHeight ? "start" : "center", behavior: "instant" });
  tint(el);
}

/** Reveals the target's row and lands on its part, or on the row when it has none; false: no such row. */
function landTarget(target: JumpTarget, path: string | null | undefined): "jumped" | "waiting" | false {
  const root = transcriptRoot(path);
  const box = root && revealRow(target, root);
  const row = box && drawnIn(box);
  if (!box || !row) return false;
  const part = target.part ? partIn(box, target) : row;
  // A picture named by path is in its step's card, whose body is built, and may be fetched, once open.
  const card = !part && target.file !== undefined ? box.querySelector<HTMLDetailsElement>("details.toolcard-details") : null;
  if (!card) {
    landOn(part ?? row, box, root);
    return "jumped";
  }
  card.open = true;
  const end = (el: HTMLElement | null) => {
    stop();
    waitingJump = null;
    const to = el ?? drawnIn(box);
    if (to?.isConnected) landOn(to, box, root);
  };
  const seen = new MutationObserver(() => {
    const el = partIn(box, target);
    if (el) end(el);
  });
  const timer = setTimeout(() => end(null), PART_WAIT_MS);
  const stop = () => {
    seen.disconnect();
    clearTimeout(timer);
  };
  seen.observe(box, { childList: true, subtree: true });
  waitingJump = stop;
  return "waiting";
}

/**
 * Show in Chat (the Gallery): `jumpWhenArrived`, except that what hides the row is opened first (only
 * that; the hide settings stay as they are) and that it lands on the target's own drawing or picture.
 * A part the row doesn't have lands on the row. `missing` only when the conversation on screen has no
 * such row.
 */
export function jumpToTarget(target: JumpTarget, path: string | null | undefined, missing: () => void): "jumped" | "waiting" | "missing" {
  return arrive(target.rowId, path, missing, () => landTarget(target, path));
}

// ---- A jump asked for before the session is on screen ------------------------------------------

/** How long an unclaimed request waits for its session's transcript before it is dropped. */
export const PENDING_JUMP_TTL_MS = 60_000;

/**
 * "Open in Session" on an Explanations card: the session opens by route, and its transcript lands
 * later (a chat's `hello`, a watch view's snapshot), so the jump waits here until that transcript
 * claims it. One at a time; a newer request replaces an older one. `path` is null when the card
 * linked by id (`#/sid/<id>`): the view then matches on its session id.
 */
export interface PendingExplainJump {
  explainId: string;
  sessionId: string;
  path: string | null;
  at: number;
}

let pending: PendingExplainJump | null = null;

export function requestExplainJump(req: Omit<PendingExplainJump, "at">, now = Date.now()): void {
  pending = { ...req, at: now };
}

/** The request waiting, if any (tests, and a view deciding whether to look). */
export const pendingExplainJump = (): PendingExplainJump | null => pending;

export function clearExplainJump(): void {
  pending = null;
}

/** What a loaded transcript does with the request: jump to this row, or say it isn't there. */
export type ExplainJumpClaim = { kind: "jump"; rowId: string } | { kind: "missing" };

const forView = (p: PendingExplainJump, view: { path: string; sessionId?: string | null }) =>
  p.path === view.path || (!!view.sessionId && p.sessionId === view.sessionId);

/**
 * Called by a session view each time its transcript (re)loads. Null when nothing waits for THIS
 * session (another session's request stays). Otherwise the request is consumed, found or not, so it
 * fires exactly once; one past its TTL is dropped unclaimed. The row is the explanation's own
 * report row, found by explanation id: the transcript renders one per id. While the transcript
 * isn't `whole` (it may have older rows it doesn't hold, or it is a list kept from the last visit),
 * a request whose row isn't there yet stays waiting: only a whole transcript can say "missing".
 */
export function claimExplainJump(
  view: { path: string; sessionId?: string | null },
  items: readonly { id: string; report?: { explain?: { id: string } } }[],
  now = Date.now(),
  whole = true,
): ExplainJumpClaim | null {
  const p = pending;
  if (!p) return null;
  if (now - p.at > PENDING_JUMP_TTL_MS) {
    pending = null;
    return null;
  }
  if (!forView(p, view)) return null;
  const row = items.find((it) => it.report?.explain?.id === p.explainId);
  if (!row && !whole) return null;
  pending = null;
  return row ? { kind: "jump", rowId: row.id } : { kind: "missing" };
}

/** The request whose row is being fetched, so it is fetched once. */
let loadingFor: PendingExplainJump | null = null;

/** The toast when the explanation's row isn't in the transcript that loaded. */
export const EXPLAIN_OFF_BRANCH = "That explanation isn't on this branch of the session.";

/**
 * A session view's side of "Open in Session": each time its transcript (re)loads, claim a jump
 * waiting for this session and land on the row once it has rendered (two frames: the rows, then
 * the transcript's own first scroll to the bottom). `say` reports a row that isn't there, which
 * only a `whole` transcript can know; while it isn't, the request waits (a slow fetch shows at the
 * transcript's top edge, lib/older-rows `slow`; nothing is said). With `load` (the view knows what's above its rows, lib/older-rows),
 * a row that isn't here is fetched, in one request, once: the list then holds it and this runs
 * again with it, or the branch has no such row and that is said.
 */
export function landExplainJump(
  view: { path: string; sessionId?: string | null },
  items: readonly { id: string; report?: { explain?: { id: string } } }[],
  say: (text: string) => void,
  whole = true,
  load?: (target: RowTarget) => Promise<"here" | "missing" | "stale">,
): void {
  const claim = claimExplainJump(view, items, Date.now(), whole);
  const p = pending;
  if (!claim && !whole && p && forView(p, view)) {
    if (load && loadingFor !== p) {
      loadingFor = p;
      void load({ explain: p.explainId }).then((r) => {
        if (loadingFor === p) loadingFor = null;
        if (r !== "missing" || pending !== p) return; // "here": the new list claims it; "stale": its hello will
        pending = null;
        say(EXPLAIN_OFF_BRANCH);
      });
    }
  }
  if (!claim) return;
  if (claim.kind === "missing") return say(EXPLAIN_OFF_BRANCH);
  requestAnimationFrame(() => requestAnimationFrame(() => !jumpToEntry(claim.rowId, view.path) && say(EXPLAIN_OFF_BRANCH)));
}
