import type { SessionFeedMessage, SessionMarks, SessionSummary } from "../shared/protocol";
import { randomBytes } from "node:crypto";
import { archivedGlance, inOpenScope, rowEntry, rowsDigest } from "../src/lib/summary-diff";
import { attentionChanged } from "./attention-memo";
import { feedConnected, feedHeard, listGeneration, listInputsMoved } from "./list-generation";
import { idlePeriod, noteTimerWork } from "./idle-readout";
import { opTrack } from "./stall-recorder";

/**
 * The session feed: WS /ws/watch?feed=sessions (shared/protocol.ts SessionFeedMessage). The server
 * PUSHES the list's decision overlays (`signals`, `workerSignals`, `tags`) and the turn-error mark
 * (`turnError`) so a mark appears or clears without waiting for the client's list poll.
 *
 * The overlays are read from the list itself (the caller's `list`, i.e. listSessions), never from
 * the stores directly: what the feed sends is exactly what the next poll would show, visibility
 * rules included (a signal is left out once seen, while viewed, while running). A re-diff runs only
 * on a nudge: a store wrote, a pane attached, the list generation moved (server/list-generation.ts),
 * or a watch saw a session file or a live record change (server/session-feed-watch.ts, so a turn
 * starting in a TUI still reaches it); a burst is one re-diff. At most one change-driven re-diff waits or runs at
 * a time: signals heard meanwhile are counted, and one follow-up runs a second after it ENDED (never after its start,
 * so a build slower than the gap can't stack builds behind it), and none when nothing was heard since. One that is due
 * goes ahead of list reads still waiting (`snapshot`), once per batch of reads; a read never waits for one that isn't
 * due yet. A safety-net re-diff runs once a minute while anyone listens. Nothing runs, and nothing is listed, while no
 * client is connected, nor while nothing changes.
 *
 * Each re-diff also builds the attention digest and the Overseer's state from its own list (`after`)
 * and sends each when it changed, so no window polls them.
 *
 * The same diff also sends `list_changed` when a row changed in a way the marks can't carry (a
 * session a TUI just created, one that went away, its live record, running state or last
 * activity): the client has no other way to learn of those short of its own focus or busy poll.
 *
 * A socket that asks for rows (`add(send, { rows: true })`, `?rows=1`) gets the changed rows
 * themselves instead: `rows_hello` first, then one `rows` frame per change of any field a row shows
 * (src/lib/summary-diff.ts rowKey), numbered by a version, and a `rows_check` digest with each
 * safety-net re-diff. A change too big for a frame is `list_changed` on that socket too. Every
 * other socket (an older tab, a peer's proxied feed) gets `list_changed` exactly as before.
 *
 * A rows socket that names the label pairs it reads (`&labels=<extId>:<key>,…`, server/session-labels.ts)
 * gets its rows with those labels: the re-diff compares the list with the union of the connected (and
 * joining) sockets' pairs laid over it, so a joiner's first frame follows the labelled list it read for
 * itself, and each socket's frames and `rows_check` digest are cut to its own
 * pairs: a change it doesn't read (another socket's label) is a version bump with an empty upsert for
 * it. With no such socket, or no label stored, the rows frames are exactly as before.
 */

type Send = (msg: SessionFeedMessage) => void;

/** A `rows` frame over this many rows, or this many bytes of JSON, goes as `list_changed`. */
export const ROWS_MAX_ROWS = 200;
export const ROWS_MAX_BYTES = 256 * 1024;

/** The rows that changed between two lists, by rowKey: new or changed rows, and paths gone. */
export function diffRows(prev: ReadonlyMap<string, SessionSummary>, list: readonly SessionSummary[]): { upsert: SessionSummary[]; remove: string[]; next: Map<string, SessionSummary> } {
  const next = new Map<string, SessionSummary>();
  const upsert: SessionSummary[] = [];
  for (const s of list) {
    next.set(s.path, s);
    const before = prev.get(s.path);
    if (before !== s && (!before || rowEntry(before).key !== rowEntry(s).key)) upsert.push(s);
  }
  const remove: string[] = [];
  for (const path of prev.keys()) if (!next.has(path)) remove.push(path);
  return { upsert, remove, next };
}

const warn = (err: unknown): void => console.warn("[session-feed]", err instanceof Error ? err.message : String(err));
const newEpoch = () => randomBytes(6).toString("base64url");
const FIELDS = ["signals", "workerSignals", "tags", "turnError"] as const;

const marksMemo = new WeakMap<SessionSummary, SessionMarks | null>();
const signatureMemo = new WeakMap<SessionSummary, string>();

/** A row's overlays, or null when it has none. The same object for the same row object (a row
    the listing kept by identity costs nothing to compare again). */
export function marksOf(s: SessionSummary): SessionMarks | null {
  let m = marksMemo.get(s);
  if (m === undefined) {
    m = computeMarks(s);
    marksMemo.set(s, m);
  }
  return m;
}

function computeMarks(s: SessionSummary): SessionMarks | null {
  const m: SessionMarks = { id: s.id, path: s.path };
  let any = false;
  for (const f of FIELDS) {
    if (s[f] === undefined) continue;
    (m as any)[f] = s[f];
    any = true;
  }
  return any ? m : null;
}

/**
 * What changed between the marks last sent and a fresh list: per session, only the fields that
 * differ (a value, or null when cleared); a session whose marks all went (or that left the list)
 * gets null for every field it had. `next` is the new baseline.
 */
export function diffMarks(prev: ReadonlyMap<string, SessionMarks>, list: readonly SessionSummary[]): { changes: SessionMarks[]; next: Map<string, SessionMarks> } {
  const next = new Map<string, SessionMarks>();
  for (const s of list) {
    const m = marksOf(s);
    if (m) next.set(s.id, m);
  }
  const changes: SessionMarks[] = [];
  for (const [id, now] of next) {
    const before = prev.get(id);
    // The same marks object: the same row object, so nothing to compare.
    if (before === now) continue;
    const delta: SessionMarks = { id, path: now.path };
    let changed = false;
    for (const f of FIELDS) {
      const a = before?.[f];
      const b = now[f];
      if (JSON.stringify(a) === JSON.stringify(b)) continue;
      (delta as any)[f] = b === undefined ? null : b;
      changed = true;
    }
    if (changed) changes.push(delta);
  }
  for (const [id, before] of prev) {
    if (next.has(id)) continue;
    const delta: SessionMarks = { id, path: before.path };
    for (const f of FIELDS) if (before[f] !== undefined) (delta as any)[f] = null;
    changes.push(delta);
  }
  return { changes, next };
}

/**
 * What of a row the marks can't carry but the sidebar shows: that it is listed at all, its live
 * record, whether it runs, its last activity, and a baton session's state (holder, Needs you,
 * waiting referrals: those change in the org's registry and roster, not the session file), and
 * its organization (an archived project leaves the Organizations region, §app.organizations/archive;
 * that changes in its project statechart, not the session file), and its title (a stored title changes in
 * Sova's title store, never in the file: the Overseer's rename, the automatic namer's,
 * §app.session-list/auto-titles), and its merge readiness (read from git in the background,
 * §chat.worktrees/readiness), and its group (another server writing the same group store; this server's own
 * writes also push `groups_changed`). A change to any of these is `list_changed` (the
 * client re-reads the list); a session a TUI just created is a new path here.
 */
export function rowSignature(s: SessionSummary): string {
  let sig = signatureMemo.get(s);
  if (sig === undefined) {
    sig = computeSignature(s);
    signatureMemo.set(s, sig);
  }
  return sig;
}

function computeSignature(s: SessionSummary): string {
  return JSON.stringify([s.live?.pid ?? null, s.live?.status ?? null, s.busy, s.activity?.state ?? null, s.lastActiveAt, s.archived, s.baton ?? null, s.org ?? null, s.title, s.readiness ?? null, s.groupId ?? null]);
}

/** Did the listed rows change beyond the marks: a path added or removed, or a signature changed. */
export function listChanged(prev: ReadonlyMap<string, string>, next: ReadonlyMap<string, string>): boolean {
  if (prev.size !== next.size) return true;
  for (const [path, sig] of next) if (prev.get(path) !== sig) return true;
  return false;
}

/** A list read's answer: its body and the version whose diff finished before it. */
export interface Snapshot<T> {
  body: T;
  epoch: string;
  version: number;
}

/** What a snapshot read is asked with. */
export interface SnapshotOptions {
  /** The connection this read answers. One already given up (aborted) when its turn comes is dropped, never read for. */
  signal?: AbortSignal;
  /** Which list a read wants (§app.session-list/list-reads): asks waiting at a turn's start that name the same key
      share that turn's one read; asks of different keys never do (a repeat read is never answered by a rebuild of
      every row). None: the same as every other keyless ask. */
  key?: string;
  /** When the request arrived, stamped before the call (the route's stamp): the turn's read is made with the latest
      arrival among the asks waiting for it, so it started after each of them asked. Default: now. */
  arrived?: number;
}

/** A read waiting for the feed's next chain turn, which answers it from the turn's one read for its key. */
interface PendingRead {
  key: string;
  /** When its request arrived (or the call, without one): the turn reads with the latest of these. */
  arrived: number;
  read: (arrived: number) => Promise<unknown>;
  signal?: AbortSignal;
  answer(body: unknown, version: { epoch: string; version: number }): void;
  drop(): void;
  fail(err: unknown): void;
}

/** The one change-driven re-diff that may wait, with the time it may start from. */
interface Turn {
  due: number;
}

/** A rows socket's label filter (server/session-labels.ts LabelPairs): equal filters, equal `key`. */
export interface FeedLabelFilter {
  key: string;
}

/** How the feed lays labels over its list (server/session-labels.ts, bound in index.ts). */
export interface FeedLabels<F extends FeedLabelFilter = FeedLabelFilter> {
  /** The union of the connected sockets' filters. */
  union(all: Iterable<F>): F | null;
  /** The list with `pairs`' labels laid over it: the same array when there is nothing to lay. */
  overlay(list: readonly SessionSummary[], pairs: F): readonly SessionSummary[];
  /** A labelled row cut to what `pairs` names (null: no labels at all). */
  project(row: SessionSummary, pairs: F | null): SessionSummary;
}

export interface SessionFeedOptions {
  /** `join`: another caller's build, a moment old, may do: `stamps` says whether it came too early. */
  list: (opts: { join: boolean }) => Promise<SessionSummary[]>;
  /** Tells a list that started after a signal from one that didn't (sessions-index listStamps).
      Without it the feed never asks to join. */
  stamps?: { now(): number; listed(): number };
  /** The safety-net re-diff period while a client listens: for a change no source tells of. */
  intervalMs?: number;
  /** Debounce of nudges. */
  debounceMs?: number;
  /** The least time between the end of one change-driven re-diff and the start of the next (a burst of changes is one). */
  minGapMs?: number;
  /** What tells the feed that something a row reads may have changed (file watches, the live-record
      check): started with the first listener, stopped with the last. Returns its stop. */
  watch?: (changed: () => void) => () => void;
  /** Frames built from each re-diff's own list (the attention digest, the Overseer's state). Each
      is sent only when it differs from the last one of its type; the first is the baseline. */
  after?: (list: readonly SessionSummary[]) => Promise<SessionFeedMessage[]>;
  /** What of an `after` frame is compared (default: all of it): a build's own time is no change. */
  frameKey?: (frame: SessionFeedMessage) => string;
  /** Labels for rows sockets that name pairs; without it a socket's pairs are ignored. */
  labels?: FeedLabels<any>;
  /** Frames a joining listener gets after its marks, when there is something to say (an extension's waiting mesh
      proposals, §mesh.lan/proposals): none at all otherwise. */
  joinFrames?: () => SessionFeedMessage[];
  /** The list from the saved copy while it stands in after a start (sessions-index savedListing), else null: the
      feed's first run then starts from it (§app.session-list/saved-listing). */
  saved?: () => Promise<SessionSummary[] | null>;
}

/** Once a minute: re-diffs are change-driven, this only catches what no source tells of. */
export const SAFETY_NET_MS = idlePeriod(60_000);

export class SessionFeed {
  private readonly clients = new Set<Send>();
  /** The clients that asked for rows (a subset of `clients`). */
  private readonly rowClients = new Set<Send>();
  /** The rows clients that named label pairs, with their filter (a subset of `rowClients`). */
  private readonly labelClients = new Map<Send, FeedLabelFilter>();
  /** The filters of label sockets still joining: their join's diff already lays them over the base, so the
      list each read for itself is the base its first frame follows (no re-diff of every row after it). */
  private readonly joiningFilters = new Set<FeedLabelFilter>();
  /** This run of the feed: a new one at each start, so a version is never read across runs. */
  private epochId = newEpoch();
  /** Row changes seen in this run; `base` is the list at it (null before the first diff). */
  private version = 0;
  private base: Map<string, SessionSummary> | null = null;
  /** The next re-diff also sends `rows_check` (the safety net's). */
  private checkDue = false;
  /** Listeners whose snapshot is still being built. */
  private joining = 0;
  /** What publish() sent while each listener was joining: it gets them right after its join frames,
      so a push made during a join is never lost for it. Dropped when the join fails or the socket goes. */
  private readonly held = new Set<SessionFeedMessage[]>();
  private sent = new Map<string, SessionMarks>();
  /** rowSignature per listed path as of the last diff; null before the first (no baseline yet). */
  private rows: Map<string, string> | null = null;
  /** The last `after` frame per type, as JSON. */
  private extras = new Map<string, string>();
  private chain: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setInterval> | null = null;
  private pending: ReturnType<typeof setTimeout> | null = null;
  private unwatch: (() => void) | null = null;
  /** When the last re-diff ended (the min gap counts from it). */
  private lastEnd = 0;
  /** The change-driven re-diff scheduled, waiting on the chain or running (null: none). While it stands a nudge only
      counts what it heard; its end schedules the one follow-up. A token: its timer's turn and waiting reads may both
      reach it, the first runs it and the other finds it gone; one from before a stop() leaves the next run's alone. */
  private turn: Turn | null = null;
  /** The watch stays armed with no listener (watchAlways): it starts with the server, not with a first window. */
  private always = false;
  /** Set while the feed itself announces a change, so its own announcement is no new change. */
  private announcing = false;
  /** Re-diffs run (tests, measurement). */
  diffs = 0;
  /** Change signals heard, and the count as of the last finished re-diff's start, with its list. */
  private heard = 0;
  /** `stamps.now()` at the last signal: a list stamped no higher started before that signal. */
  private signal = 0;
  private last: { heard: number; at: number; generation: number; list: SessionSummary[] } | null = null;
  /** Reads waiting for the chain's next turn, and whether one is scheduled (snapshot). */
  private reads: PendingRead[] = [];
  private readsScheduled = false;
  /** The reads waiting had a change-driven re-diff run ahead of them already: they go next, whatever is due. */
  private readsOwed = false;
  /** The base is the saved copy's list, not yet checked: joins and saved reads answer from it, and no comparison
      runs but the one shared check (`checking`). */
  private seeded: SessionSummary[] | null = null;
  private checking: Promise<void> | null = null;
  /** Checks of a seeded base run (tests, measurement). */
  checks = 0;
  constructor(private readonly opts: SessionFeedOptions) {}

  get size(): number {
    return this.clients.size;
  }

  /** The list version as of the last diff (`X-Sova-List-Version`). */
  get listVersion(): { epoch: string; version: number } {
    return { epoch: this.epochId, version: this.version };
  }

  /** A new listener: existing ones get any pending delta first, then it gets the full snapshot (a
      rows listener its `rows_hello` before that). */
  add(send: Send, opts: { rows?: boolean; labels?: FeedLabelFilter | null } = {}): () => void {
    let gone = false;
    // A new connection (a window loading) reads no kept list and keeps no row: its first list is built
    // afresh, every folder and file read, so a change no watch heard shows on a refresh.
    listInputsMoved();
    feedConnected();
    feedHeard();
    this.joining++;
    if (!this.timer) {
      // A new run: a list read while no one listened (its version this run's 0 too) is never taken
      // for this run's baseline, which may differ from it. A base seeded from the saved copy is this run's own.
      if (!this.seeded) this.epochId = newEpoch();
      this.timer = setInterval(() => {
        this.checkDue = true;
        noteTimerWork("feed safety net");
        // The safety net is for a change no source tells of: no kept list stands past it (nudge), and its build stats
        // what a row reads from outside (session files, row stores), building again only the rows those moved.
        this.nudge(0);
      }, this.opts.intervalMs ?? SAFETY_NET_MS);
      this.timer.unref?.();
      this.arm();
    }
    const held: SessionFeedMessage[] = [];
    this.held.add(held);
    const filter = opts.rows && opts.labels && this.opts.labels ? opts.labels : null;
    if (filter) this.joiningFilters.add(filter);
    this.run(async () => {
      try {
        // After a start, a join takes the saved copy's list as it stands (one shared check follows), never a build of its own.
        if (!(await this.seedFromSaved())) await opTrack("feed diff", () => this.diff(true));
      } finally {
        this.joining--;
        this.held.delete(held);
        if (filter) this.joiningFilters.delete(filter);
      }
      if (gone) return;
      this.clients.add(send);
      if (opts.rows) {
        this.rowClients.add(send);
        // Its labels are in the base already (its join's diff laid them over): its frames follow from there.
        if (filter) this.labelClients.set(send, filter);
        send({ type: "rows_hello", epoch: this.epochId, version: this.version });
      }
      send({ type: "marks", full: true, sessions: [...this.sent.values()] });
      for (const msg of this.opts.joinFrames?.() ?? []) send(msg);
      for (const msg of held.splice(0)) send(msg);
    });
    return () => {
      gone = true;
      if (filter) this.joiningFilters.delete(filter);
      this.held.delete(held);
      held.length = 0;
      this.clients.delete(send);
      this.rowClients.delete(send);
      this.labelClients.delete(send);
      if (this.clients.size === 0 && this.joining === 0) this.stop();
    };
  }

  /** Something the overlays read changed: re-diff soon (coalesced). A no-op with no listener. */
  nudge(delayMs = this.opts.debounceMs ?? 250): void {
    // Whatever makes the feed compare drops a kept list (sessions-index.ts), heard or not here.
    feedHeard();
    if (this.clients.size === 0 || this.announcing) return;
    this.heard++;
    this.signal = this.opts.stamps?.now() ?? 0;
    // One change-driven re-diff at a time: one scheduled, queued or running hears this when it ends.
    if (this.turn) return;
    this.schedule(delayMs);
  }

  /** Schedules the one change-driven re-diff, a min gap after the last one ended. When it ends, a signal heard since
      it started schedules the next; nothing heard, nothing scheduled (no build after the changes stop). */
  private schedule(delayMs: number): void {
    const now = Date.now();
    const turn: Turn = (this.turn = { due: Math.max(now + delayMs, this.lastEnd + (this.opts.minGapMs ?? 1000)) });
    this.pending = setTimeout(() => {
      if (this.turn !== turn) return;
      this.pending = null;
      this.run(() => this.compare(turn));
    }, turn.due - now);
    this.pending.unref?.();
  }

  /** Runs the change-driven re-diff `turn` stands for, in the chain: from its timer's own turn, or ahead of waiting
      reads (snapshot). Once: whichever comes second finds the token gone and does nothing. */
  private async compare(turn: Turn): Promise<void> {
    if (this.turn !== turn) return;
    if (this.pending) clearTimeout(this.pending);
    this.pending = null;
    const heard = this.heard;
    try {
      await opTrack("feed diff", () => this.diff());
    } finally {
      // Reads that waited while it ran, from before it or during it, wait for no other.
      if (this.readsScheduled) this.readsOwed = true;
      if (this.turn === turn) {
        this.turn = null;
        if (this.heard !== heard && this.clients.size > 0) this.schedule(0);
      }
    }
  }

  /** The last re-diff's list while nothing has signalled a change since it started (nor bumped the list generation,
      which the feed's watch hears as a signal too) and it is younger than two safety nets (one renews it every
      period), else null: a timer that wants the list (the merge board) reads this instead of building one while
      nothing changes, and so does a window's repeat read (GET /api/sessions?again=1). Never while no client listens. */
  cleanList(now = Date.now()): Promise<SessionSummary[]> | null {
    const rows = this.cleanRows(now);
    return rows ? Promise.resolve([...rows]) : null;
  }

  /** cleanList's rows themselves (the same array while it stays clean, so a memo can match it). */
  cleanRows(now = Date.now()): readonly SessionSummary[] | null {
    const l = this.last;
    if (!l || this.clients.size === 0 || this.pending || l.heard !== this.heard || l.generation !== listGeneration() || now - l.at >= 2 * (this.opts.intervalMs ?? SAFETY_NET_MS)) return null;
    return l.list;
  }

  /** Sent to every listener as is (tags backfill progress); a listener still joining gets it after its join frames. */
  publish(msg: SessionFeedMessage): void {
    this.broadcast(msg);
    for (const held of this.held) held.push(msg);
  }

  /** The feed's own frames (its diffs' marks and `after` frames) to the joined listeners only: a
      joiner's snapshot already carries what they say. */
  private broadcast(msg: SessionFeedMessage): void {
    for (const send of this.clients) send(msg);
  }

  /**
   * A list read for GET /api/sessions with the version it is at: run in turn with the re-diffs, so
   * no re-diff is halfway while the version is read. The list read starts after that version's
   * diff, so every later `rows` frame is at least as fresh as what it returns.
   *
   * Every read waiting when a turn starts is answered by ONE read of its kind in that turn
   * (§app.session-list/list-builds): two windows' first reads, a first read and its page's resend, or
   * the repeat reads of a return to the page and a second device, arriving behind a slow one, cost one
   * build of that kind, never one build each. A first read and a repeat read (`again=1`) never share an
   * answer, so a repeat read is never answered by a rebuild of every row. The read is the ask with the
   * LATEST arrival, made with that arrival as its basis, so the one answer started after every ask
   * waiting for it asked (the latest PUSHED is not that: a saved read waits a turn of its own before it
   * asks). An ask that arrives while that read runs is the next turn's.
   *
   * A change-driven re-diff that is due by the clock when the turn starts runs first, inside it, so a change reaches
   * the windows behind at most the read already running, and these reads see it. It goes ahead of a batch of reads once:
   * a read starts after at most the read already running and one re-diff. Its failure fails no read.
   *
   * A request the page has given up on (`signal` aborted) is dropped at its turn, never read for:
   * the page sent again instead (§app.session-list/list-reads, LIST_STALL_MS). Its promise resolves
   * null; every other ask of its turn still gets the turn's answer.
   */
  snapshot<T>(read: (arrived: number) => Promise<T>): Promise<Snapshot<T>>;
  snapshot<T>(read: (arrived: number) => Promise<T>, opts: SnapshotOptions): Promise<Snapshot<T> | null>;
  snapshot<T>(read: (arrived: number) => Promise<T>, opts: SnapshotOptions = {}): Promise<Snapshot<T> | null> {
    // A read that didn't ask for saved rows waits for the check of a seeded base, and is at its version or later.
    if (this.seeded && this.checking) return this.checking.then(() => this.snapshot(read, opts));
    return new Promise<Snapshot<T> | null>((resolve, reject) => {
      this.reads.push({
        key: opts.key ?? "",
        arrived: opts.arrived ?? Date.now(),
        read,
        signal: opts.signal,
        answer: (body, version) => resolve({ body: body as T, ...version }),
        drop: () => resolve(null),
        fail: reject,
      });
      if (this.readsScheduled) return;
      this.readsScheduled = true;
      this.run(async () => {
        const turn = this.turn;
        if (turn && !this.readsOwed && Date.now() >= turn.due) await this.compare(turn).catch(warn);
        await opTrack("feed reads", () => this.readsTurn(), (n) => n);
      });
    });
  }

  /** One chain turn's reads, by key: the asks waiting when it started, one read each, made with the latest arrival
      among its live asks, and the version read before them. Asks that arrive while these read are the next turn's,
      never part of a read that began before they did. Returns how many reads it ran. */
  private async readsTurn(): Promise<number> {
    const reads = this.reads;
    this.reads = [];
    this.readsScheduled = false;
    this.readsOwed = false;
    const version = this.listVersion;
    const groups = new Map<string, PendingRead[]>();
    for (const r of reads) {
      const group = groups.get(r.key);
      if (group) group.push(r);
      else groups.set(r.key, [r]);
    }
    let ran = 0;
    for (const group of groups.values()) {
      const live: PendingRead[] = [];
      for (const r of group) {
        if (r.signal?.aborted) r.drop();
        else live.push(r);
      }
      if (!live.length) continue;
      // The latest arrival (the later pushed on a tie): the one answer is no older than what any of them asked for.
      const basis = live.reduce((a, r) => (r.arrived >= a.arrived ? r : a));
      try {
        const body = await basis.read(basis.arrived);
        for (const r of live) r.answer(body, version);
        ran++;
      } catch (err) {
        for (const r of live) r.fail(err);
      }
    }
    return ran;
  }

  /**
   * GET /api/sessions?saved=1 after a start (§app.decisions/list-rows): the saved copy's list and the version it is
   * at, seeding the feed from it when nothing is compared yet; null once a check (or any comparison) set the base.
   */
  async savedSnapshot(): Promise<{ body: SessionSummary[]; epoch: string; version: number } | null> {
    if (!this.opts.saved) return null;
    if (!this.seeded && this.base === null) {
      await new Promise<void>((done) =>
        this.run(async () => {
          try {
            await this.seedFromSaved();
          } finally {
            done();
          }
        }),
      );
    }
    const seeded = this.seeded;
    if (!seeded) return null;
    const { epoch, version } = this.listVersion;
    return { body: [...seeded], epoch, version };
  }

  /** Seeds an empty base from the saved copy and starts the one check, or says the base is already seeded. False
      when the base was set otherwise or no saved list stands. Runs in the chain. */
  private async seedFromSaved(): Promise<boolean> {
    if (this.seeded) return true;
    if (this.base !== null || !this.opts.saved) return false;
    let list: SessionSummary[] | null = null;
    try {
      list = await this.opts.saved();
    } catch (err) {
      console.warn("[session-feed] the saved list failed:", err instanceof Error ? err.message : String(err));
    }
    if (!list || this.base !== null) return false;
    // A new epoch: no version of an earlier run (another server's, before the restart) is ever read against it.
    this.epochId = newEpoch();
    this.version = 0;
    this.sent = diffMarks(new Map(), list).next;
    this.rows = new Map(list.map((s) => [s.path, rowSignature(s)]));
    this.diffRowsOf(list);
    this.last = null;
    this.seeded = list;
    this.check();
    return true;
  }

  /** The one check of a seeded base: a full build outside the chain (joins and saved reads answer meanwhile), then
      its differences as one comparison, with `rows_check` after its `rows`. Signals heard meanwhile compare again. */
  private check(): void {
    if (this.checking) return;
    this.checks++;
    this.diffs++;
    const heard = this.heard;
    const signal = this.signal;
    const at = Date.now();
    const generation = listGeneration();
    this.checking = (async () => {
      let list: SessionSummary[] | null = null;
      try {
        list = await this.opts.list({ join: false });
      } catch (err) {
        console.warn("[session-feed] the check failed:", err instanceof Error ? err.message : String(err));
      }
      await new Promise<void>((done) =>
        this.run(async () => {
          try {
            if (!this.seeded) return;
            this.seeded = null;
            if (list) {
              this.checkDue = true;
              await this.apply(list, heard, signal, at, generation);
            } else await this.diff(true);
          } finally {
            this.lastEnd = Date.now();
            done();
          }
        }),
      );
      this.checking = null;
      if (this.heard !== heard) this.nudge(0);
    })();
  }

  /** Settles once every queued diff has run (tests). */
  idle(): Promise<void> {
    return this.checking ? this.checking.then(() => this.chain) : this.chain;
  }

  /**
   * Arms the watch now and keeps it armed when the last listener leaves (the server, at its start): what it hears
   * still drops a kept list and keeps rows (sessions-index's tracker), and the background passes that read sessions
   * hear it (server/session-events.ts), so nothing needs to scan the list on a clock with no window open. With no
   * listener nothing is compared: a change is only heard.
   */
  watchAlways(): void {
    this.always = true;
    this.arm();
  }

  private arm(): void {
    if (this.unwatch) return;
    try {
      this.unwatch = this.opts.watch?.(() => this.nudge()) ?? null;
    } catch (err) {
      console.warn("[session-feed] watch failed:", err instanceof Error ? err.message : String(err));
    }
  }

  /** Stops everything, the watch an always-armed feed keeps included (a feed configured again replaces it). */
  dispose(): void {
    this.always = false;
    this.stop();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.pending) clearTimeout(this.pending);
    this.timer = this.pending = null;
    this.turn = null;
    // Reads still waiting keep their turn on the chain: a request outlives the last window's socket.
    this.readsOwed = false;
    const unwatch = this.always ? null : this.unwatch;
    if (!this.always) this.unwatch = null;
    try {
      unwatch?.();
    } catch {
      // a watch already gone
    }
    this.sent = new Map();
    this.rows = null;
    this.extras = new Map();
    this.last = null;
    // Its next run starts from a new baseline under a new epoch (add).
    this.base = null;
    this.labelled = false;
    this.version = 0;
    this.checkDue = false;
    this.seeded = null;
  }

  /** The rows frames of one re-diff: a `rows` delta when any row changed (or `list_changed` when
      it is too big), then the safety net's `rows_check`. */
  private diffRowsOf(plain: readonly SessionSummary[]): void {
    // The base the versions count: the list itself, or with the label sockets' union laid over it.
    const lab = this.opts.labels;
    const union = lab && (this.labelClients.size || this.joiningFilters.size) ? lab.union([...this.labelClients.values(), ...this.joiningFilters]) : null;
    const list = union ? lab!.overlay(plain, union) : plain;
    // Rows that may carry labels: each socket then gets them cut to its own pairs (none for the rest).
    const labelled = list !== plain || this.labelled;
    this.labelled = list !== plain;
    const prev = this.base;
    const { upsert, remove, next } = diffRows(prev ?? new Map(), list);
    this.base = next;
    // What a scope=open read counts of the rows it leaves out, at this version (labels never move a row in or out of it).
    const held = (): { archived: number; glance: [number, number] } => {
      const g = archivedGlance(next.values());
      return { archived: g.archive, glance: [g.main, g.folders] };
    };
    if (prev && (upsert.length || remove.length)) {
      const from = this.version++;
      if (this.rowClients.size) {
        const counts = held();
        const frame = (rows: SessionSummary[]): SessionFeedMessage => {
          const msg: SessionFeedMessage = { type: "rows", epoch: this.epochId, from, to: this.version, upsert: rows, remove, ...counts };
          const big = rows.length + remove.length > ROWS_MAX_ROWS || JSON.stringify(msg).length > ROWS_MAX_BYTES;
          return big ? { type: "list_changed" } : msg;
        };
        if (!labelled) {
          const msg = frame(upsert);
          for (const send of this.rowClients) send(msg);
        } else {
          // Each socket gets only the rows that changed as it sees them: a label it doesn't read moves its version
          // with an empty upsert, never a row it already holds.
          const seen = (r: SessionSummary, f: FeedLabelFilter | null): boolean => {
            const was = prev.get(r.path);
            return !was || rowEntry(lab!.project(was, f)).key !== rowEntry(lab!.project(r, f)).key;
          };
          this.sendCut((f) => frame(upsert.filter((r) => seen(r, f)).map((r) => lab!.project(r, f))));
        }
      }
    }
    if (this.checkDue && prev) {
      this.checkDue = false;
      if (this.rowClients.size) {
        const counts = held();
        const check = (rows: SessionSummary[]): SessionFeedMessage => ({
          type: "rows_check",
          epoch: this.epochId,
          version: this.version,
          digest: rowsDigest(rows),
          open: rowsDigest(rows.filter(inOpenScope)),
          ...counts,
        });
        if (!this.labelled) {
          const msg = check([...next.values()]);
          for (const send of this.rowClients) send(msg);
        } else this.sendCut((f) => check([...next.values()].map((r) => lab!.project(r, f))));
      }
    }
  }

  /** The last base carried labels (a socket named pairs and a label was stored). */
  private labelled = false;

  /** One frame per distinct label filter (null: the sockets that named none), each to its sockets. */
  private sendCut(build: (f: FeedLabelFilter | null) => SessionFeedMessage): void {
    const built = new Map<string, SessionFeedMessage>();
    for (const send of this.rowClients) {
      const f = this.labelClients.get(send) ?? null;
      const k = f ? `=${f.key}` : "";
      let msg = built.get(k);
      if (!msg) built.set(k, (msg = build(f)));
      send(msg);
    }
  }

  private run(fn: () => Promise<void>): void {
    this.chain = this.chain.then(fn).catch(warn);
  }

  private async diff(force = false): Promise<void> {
    if (this.clients.size === 0 && !force) return;
    // A seeded base compares only in its one check, which a signal heard meanwhile follows.
    if (this.seeded) return;
    const heard = this.heard;
    const generation = listGeneration();
    // Nothing heard since the last comparison started (a join's or the check's ran meanwhile): it already holds it.
    if (!force && this.last && this.last.heard === heard && this.last.generation === generation) return;
    const at = Date.now();
    this.diffs++;
    const signal = this.signal;
    try {
      // A listener's snapshot is read fresh: no re-diff would follow it (nudge needs a client). With
      // no stamps to tell an early list by, nor is any other.
      const list = await this.opts.list({ join: !force && !!this.opts.stamps });
      await this.apply(list, heard, signal, at, generation);
    } finally {
      this.lastEnd = Date.now();
    }
  }

  /** One comparison of `list` with the base: marks, list_changed, rows frames and `after` frames. */
  private async apply(list: SessionSummary[], heard: number, signal: number, at: number, generation: number): Promise<void> {
    // A shared list that started before the last signal hasn't told that change: compare again (a
    // nudge, so it isn't clean either). The next list is a newer one, so this ends, at the latest at
    // a build of the feed's own.
    this.last = { heard, at, generation, list };
    if (this.opts.stamps && this.opts.stamps.listed() <= signal) this.nudge(0);
    const { changes, next } = diffMarks(this.sent, list);
    this.sent = next;
    if (changes.length) this.broadcast({ type: "marks", sessions: changes });
    const rows = new Map(list.map((s) => [s.path, rowSignature(s)]));
    // The first diff is the baseline (a client that connects re-reads the list itself).
    if (this.rows && listChanged(this.rows, rows)) {
      // What changed a row (a Get Link, a share-page reply, a hand-off) may be on the attention
      // digest too, which is memoized: its next read, the one list_changed prompts, is fresh.
      this.announcing = true;
      try {
        attentionChanged();
      } finally {
        this.announcing = false;
      }
      for (const send of this.clients) if (!this.rowClients.has(send)) send({ type: "list_changed" });
    }
    this.rows = rows;
    this.diffRowsOf(list);
    if (!this.opts.after) return;
    const frames = await this.opts.after(list);
    for (const f of frames) {
      const json = this.opts.frameKey ? this.opts.frameKey(f) : JSON.stringify(f);
      // The first of each type is the baseline: a client reads the value itself when it connects.
      const before = this.extras.get(f.type);
      this.extras.set(f.type, json);
      if (before !== undefined && before !== json) this.broadcast(f);
    }
  }
}

let shared: SessionFeed | null = null;

/** The server's one feed; `list` is bound once at startup (index.ts), so this module imports no store. */
export function configureSessionFeed(opts: SessionFeedOptions): SessionFeed {
  shared?.dispose();
  shared = new SessionFeed(opts);
  return shared;
}

export function sessionFeed(): SessionFeed | null {
  return shared;
}

/** A store changed or a pane attached: re-diff soon. Safe before configuration and in tests. */
export function nudgeMarks(): void {
  listInputsMoved();
  shared?.nudge();
}

/** Send a message to every feed listener (tags backfill progress). A no-op with none. */
export function publishFeed(msg: SessionFeedMessage): void {
  shared?.publish(msg);
}
