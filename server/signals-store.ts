import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ASK_KINDS, type AskKind, type DecisionProviderId, type SessionSignals, type SessionSummary, type SignalKind, TURN_OUTCOMES, type TurnCard, type TurnOutcome } from "../shared/protocol";
import type { Answer } from "./decide";
import { stateRoot } from "./state-root";
import { homesGeneration, splitOut, withHome } from "./chat-homes/records";
import { changedIds, ownStoreWrite, sessionIdsChanged } from "./list-generation";

/**
 * The attention-signals store: `<stateRoot>/signals.json`, the RAW answers of every classified
 * finished turn (one per session, the latest) and of every worker check (one per parent session and
 * worker id: `workerKey`; `ag_NN` alone repeats across sessions, and records keyed by it alone are
 * dropped on load).
 * Written only by server/attention-signals.ts; read by the session list's overlay (`signalsOverlay`; a stored worker check is
 * kept readable and shown nowhere: subagents are no longer checked). Never a byte of this goes into a session file.
 *
 * The thresholds live here and are applied at READ time, so moving one needs no re-classification.
 * Whether a turn FAILED is not a question here: that is the file's own stopReason, read by the
 * session list (SessionSummary.turnError). Whether a reply ASKS the user something is `asks_user`,
 * asked only of a session with no open alignment question (those are SessionSummary.align, counted
 * from the file). Records written before may still carry `outcome` or `work_failed` answers;
 * nothing reads them, and a worker "outcome" check is dropped on load.
 * Same store rules as seen.ts: re-read and merge before writing, atomic tmp+rename, ~1 s read cache.
 */

/** asks_user.p at or above → "asks-you". Real asks score ~0.95; courtesy offers 0.5–0.8. */
export const ASKS_USER_MIN = 0.85;
/** stuck score (0..2) at or above, with confidence at or above STUCK_CONFIDENCE_MIN → "looping". */
export const STUCK_SCORE_MIN = 1.5;
export const STUCK_CONFIDENCE_MIN = 0.5;
/** A turn card's guess (asks-you, unverified) stops showing once its reply is this old: 7 idle days. */
export const GUESS_IDLE_MS = 7 * 86_400_000;
/** A worker's "looping" is current only this long after its check (checks repeat every 5 min while it runs). */
export const WORKER_STUCK_FRESH_MS = 11 * 60_000;
/** A worker counts as looping after this many looping answers in a row in one turn. */
export const WORKER_STRIKES = 2;

/** One classified main-thread turn. */
export interface StoredTurn {
  /** Id of the last assistant entry on the active branch: the cache key with the session id. */
  turnId: string;
  /** ms epoch of that reply (the list's lastReplyAt compares against it). */
  replyAt: number;
  /** ms epoch it was classified. */
  at: number;
  provider: DecisionProviderId;
  model: string;
  answers: Record<string, Answer>;
  /** The reply's asking sentence (when `asks_user` was asked), redacted and capped: the digest's
      detail. Local only: never on the list or the feed. */
  detail?: string;
  /** 2: written since `asks_user` came back (§app.decisions/asks-user); 3: a turn card (every
      finished turn, five questions). An older record's `asks_user` answer (asked of every turn,
      before 28 Sep 2026, schema absent) is dropped on load. */
  schema?: 2 | 3;
  /** ms epoch Sova first found the version this reply's go-ahead ask was about landed (noteAskSettled,
      §app.decisions/asks-user). It belongs to this reply: a newer turn replaces the record, and with it
      this. From then on the ask stays off the row, whatever becomes of the worktree or this process.
      Queued is never noted: an entry can still be cancelled or stop short of landing. */
  settled?: number;
}

/** One "stuck" check of a running subagent worker's current turn (repeated while it runs). */
export interface StoredWorker {
  /** The parent session's id. */
  sessionId: string;
  /** The worker's own id (ag_NN). */
  workerId?: string;
  kind: "stuck";
  at: number;
  /** The worker's name, for the digest's detail. */
  name?: string;
  /** ms epoch the checked turn started (its last task item): strikes count within one turn. */
  turnStart?: number;
  /** Counted in code as making progress: no model was asked (`answers` is empty). */
  mechanical?: true;
  /** Looping answers in a row in this turn, this one included; 0 when this one is not looping. */
  strikes?: number;
  provider?: DecisionProviderId;
  model?: string;
  answers: Record<string, Answer>;
}

/** A worker's store key: its parent session's id and its own. */
export const workerKey = (sessionId: string, workerId: string) => `${sessionId}:${workerId}`;

/** A session waiting on subagents that have all gone quiet (§app.decisions/team-stall), counted in
    code: no model, no answers. Re-checked every scan; absent once any condition fails. */
export interface StoredStall {
  /** ms epoch the quiet began: the later of the last reply and the subagents' last activity. */
  since: number;
  /** ms epoch of the scan that found it. */
  at: number;
  /** The quiet subagents' names, for the digest's detail. */
  names: string[];
}

export interface SignalsFile {
  version: 1;
  sessions: Record<string, StoredTurn>;
  workers: Record<string, StoredWorker>;
  /** By session id. Older files have none. */
  stalls: Record<string, StoredStall>;
}

const empty = (): SignalsFile => ({ version: 1, sessions: {}, workers: {}, stalls: {} });
export const signalsFile = () => join(stateRoot(), "signals.json");

const isRec = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

/** A chat with a home keeps its entries (its own and its workers') in `<home>/chat/signals.json`
    (server/chat-homes/records.ts), one field per map of this file. */
const PARTS = ["sessions", "workers", "stalls"] as const;
const field = (part: (typeof PARTS)[number]) => `signals.json#${part}`;

function load(file: string): SignalsFile {
  const data = loadFile(file);
  return { version: 1, sessions: withHome(data.sessions, "signals", field("sessions")), workers: withHome(data.workers, "signals", field("workers")), stalls: withHome(data.stalls, "signals", field("stalls")) };
}

/** Tolerant read: a malformed file or record is dropped, never thrown. */
function loadFile(file: string): SignalsFile {
  try {
    const v = JSON.parse(readFileSync(file, "utf8"));
    if (!isRec(v) || v.version !== 1) return empty();
    const out = empty();
    if (isRec(v.sessions))
      for (const [k, t] of Object.entries(v.sessions))
        if (isRec(t) && typeof t.turnId === "string" && typeof t.at === "number" && isRec(t.answers)) {
          if (t.schema !== 2 && t.schema !== 3 && "asks_user" in t.answers) {
            const { asks_user: _old, ...answers } = t.answers;
            out.sessions[k] = { ...(t as StoredTurn), answers };
          } else out.sessions[k] = t as StoredTurn;
        }
    if (isRec(v.workers))
      for (const [k, w] of Object.entries(v.workers))
        // A key without its session (a bare ag_NN, from before) collided across sessions: dropped.
        if (k.includes(":") && isRec(w) && typeof w.sessionId === "string" && w.kind === "stuck" && typeof w.at === "number" && isRec(w.answers))
          out.workers[k] = w as StoredWorker;
    if (isRec(v.stalls))
      for (const [k, t] of Object.entries(v.stalls))
        if (isRec(t) && typeof t.since === "number" && typeof t.at === "number" && Array.isArray(t.names))
          out.stalls[k] = { since: t.since, at: t.at, names: t.names.filter((n: unknown): n is string => typeof n === "string") };
    return out;
  } catch {
    return empty();
  }
}

let cache: { file: string; at: number; gen: number; data: SignalsFile } | null = null;
const CACHE_MS = 1000;

export function readSignals(file = signalsFile()): SignalsFile {
  const now = Date.now();
  const gen = homesGeneration();
  if (cache && cache.file === file && cache.gen === gen && now - cache.at < CACHE_MS) return cache.data;
  const data = load(file);
  cache = { file, at: now, gen: homesGeneration(), data };
  return data;
}

/** Re-read, apply `fn`, write atomically. Returns the written data; on a write failure (a home's or the file's), logged,
    what is saved now, read again: the memo keeps what it held. */
export function updateSignals(fn: (data: SignalsFile) => void, file = signalsFile()): SignalsFile {
  const data = load(file);
  // What each session's record was, as text: `fn` may edit a record in place. A row reads only its own (sessions).
  const before = textOf(data.sessions);
  fn(data);
  try {
    const out: SignalsFile = empty();
    let legacyChanged = false;
    for (const part of PARTS) {
      const split = splitOut<any>(data[part], "signals", field(part));
      out[part] = split.legacy;
      legacyChanged ||= split.legacyChanged;
    }
    if (legacyChanged) {
      mkdirSync(dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      ownStoreWrite(file, () => {
        writeFileSync(tmp, JSON.stringify(out));
        renameSync(tmp, file);
      });
    }
    // Workers' checks and team stalls are no row's: they still bump (the feed compares, its digest reads them).
    sessionIdsChanged(changedIds(before, textOf(data.sessions)));
    cache = { file, at: Date.now(), gen: homesGeneration(), data };
  } catch (err) {
    console.warn("[signals] write failed:", err instanceof Error ? err.message : String(err));
    return load(file);
  }
  return data;
}

function textOf(records: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, v] of Object.entries(records)) out[id] = JSON.stringify(v);
  return out;
}

// ---- thresholds ---------------------------------------------------------------------------------

const boolP = (a: Answer | undefined) => (a?.type === "boolean" ? a.p : undefined);
const scoreOf = (a: Answer | undefined) => (a?.type === "score" ? a : undefined);

export function isLooping(answers: Record<string, Answer>): boolean {
  const s = scoreOf(answers.stuck);
  return !!s && s.score >= STUCK_SCORE_MIN && s.confidence >= STUCK_CONFIDENCE_MIN;
}

/** claims_unverified.p at or above, on a turn whose outcome is did-what-was-asked → "unverified". */
export const UNVERIFIED_MIN = 0.8;

const choiceOf = (a: Answer | undefined) => (a?.type === "choice" ? a.choice : undefined);

/** Ask kinds that never put a turn waiting on the user (a courtesy offer, no ask at all). */
const NOT_AN_ASK = new Set(["optional-offer", "none"]);

/** asks_user at the cutoff, and — on a turn card — an ask kind that waits on the user. A record from
    before the card (no `ask_kind`) needs only the first. */
export function asksUser(answers: Record<string, Answer>): boolean {
  const p = boolP(answers.asks_user);
  if (p === undefined || p < ASKS_USER_MIN) return false;
  const kind = choiceOf(answers.ask_kind);
  return kind === undefined || !NOT_AN_ASK.has(kind);
}

/** It says it did what was asked, and names something it didn't run, test or check. */
export function doneUnverified(answers: Record<string, Answer>): boolean {
  const p = boolP(answers.claims_unverified);
  return choiceOf(answers.outcome) === "did-what-was-asked" && p !== undefined && p >= UNVERIFIED_MIN;
}

/** A worker check that counts: fresh, and looping for the WORKER_STRIKES-th time in a row. */
export function workerStuck(w: StoredWorker, now: number): boolean {
  return w.kind === "stuck" && now - w.at <= WORKER_STUCK_FRESH_MS && isLooping(w.answers) && (w.strikes ?? 1) >= WORKER_STRIKES;
}

/** The kinds that fire for one turn's raw answers, most urgent first. A stored `stuck` answer
    (the retired question) fires nothing. */
export function signalKinds(answers: Record<string, Answer>): SignalKind[] {
  const out: SignalKind[] = [];
  if (asksUser(answers)) out.push("asks-you");
  else if (doneUnverified(answers)) out.push("unverified");
  return out;
}

/** An asking sentence that only asks for a server restart or a merge (or push) go-ahead. */
const RESTART_GO_RE = /\b(?:restart|merge|merging|land|landing|push|pushing|go live)\b/i;
export const isRestartGo = (sentence: string | undefined): boolean => !!sentence && RESTART_GO_RE.test(sentence);

/** Whether a stored turn's ask is for a restart, a Land, a merge or a push: the turn card's kind when
    it has one, and the sentence only for a record from before the card (the sentence alone also
    matches a needs-info ask such as "Landing still needs your answers"). */
export function isGoAsk(t: Pick<StoredTurn, "answers" | "detail">): boolean {
  const kind = choiceOf(t.answers.ask_kind);
  return kind !== undefined ? kind === "restart-or-merge-go" : isRestartGo(t.detail);
}

/** One worktree a session tracks, as the go-ahead check reads it (merge-readiness.ts askTreesOf). */
export interface AskTree {
  /** Git finds the branch in its target (WorktreeReadiness.merged), so whatever it held at the reply landed. */
  merged: boolean;
  /** The branch's head when the reply ended; absent: not known. */
  headAtReply?: string;
  /** The branch's newest queue entry: `began` is when it was approved (ms epoch). */
  entry?: { state: string; commit: string; began?: number };
}

const ENTRY_ON_ITS_WAY: ReadonlySet<string> = new Set(["queued", "checking"]);
const ENTRY_LANDED: ReadonlySet<string> = new Set(["landed", "pushed"]);

/** Whether a queue entry is for the version the reply was about: it holds the reply's head commit or began after the
    reply. An entry for an older commit isn't: a newer commit needs a new Land. */
const entryIsFor = (e: NonNullable<AskTree["entry"]>, t: AskTree, replyAt: number): boolean =>
  (t.headAtReply !== undefined && e.commit === t.headAtReply) || (e.began !== undefined && e.began > replyAt);

/** Whether the version a reply was about has landed on this worktree: merged, or a landed or pushed entry for it. */
export function versionLanded(t: AskTree, replyAt: number): boolean {
  return t.merged || (!!t.entry && ENTRY_LANDED.has(t.entry.state) && entryIsFor(t.entry, t, replyAt));
}

/** Whether the version a reply was about has landed on this worktree or is in the queue on its way right now. */
export function versionCovered(t: AskTree, replyAt: number): boolean {
  return versionLanded(t, replyAt) || (!!t.entry && ENTRY_ON_ITS_WAY.has(t.entry.state) && entryIsFor(t.entry, t, replyAt));
}

/**
 * Note on the stored signal that a go-ahead ask's version has landed in every worktree the session
 * tracks (§app.decisions/asks-user). Noted once, when first observed; a session tracking none notes
 * nothing. Returns the store to read on with.
 */
export function noteAskSettled(row: Pick<SessionSummary, "id" | "signals">, trees: readonly AskTree[] | undefined, data = readSignals(), file = signalsFile(), now = Date.now()): SignalsFile {
  const t = data.sessions[row.id];
  if (!t || t.settled || !trees?.length || !row.signals?.kinds.includes("asks-you") || row.signals.turnId !== t.turnId || !isGoAsk(t)) return data;
  if (!trees.every((x) => versionLanded(x, t.replyAt))) return data;
  return updateSignals((d) => {
    const cur = d.sessions[row.id];
    if (cur?.turnId === t.turnId) cur.settled = now;
  }, file);
}

/**
 * A row's signals without an `asks-you` that only asks for a restart or merge go, while merge
 * readiness says a restart is owed (the readiness badge says it), once the version it was about is
 * noted landed, or while `trees`, the queue's current view, has it queued or landed in every worktree
 * (§app.decisions/asks-user). Reads only what it is given: no Git, no note. Without `trees`, no live cover.
 */
export function withoutRestartAsk<R extends Pick<SessionSummary, "id" | "signals" | "readiness">>(row: R, data = readSignals(), trees?: readonly AskTree[]): R {
  const sig = row.signals;
  if (!sig?.kinds.includes("asks-you")) return row;
  const stored = data.sessions[row.id];
  if (!stored || !isGoAsk(stored)) return row;
  const live = !!trees?.length && sig.turnId === stored.turnId && trees.every((x) => versionCovered(x, stored.replyAt));
  if (!(stored.settled || row.readiness?.restartPending || live)) return row;
  const kinds = sig.kinds.filter((k) => k !== "asks-you");
  const { signals: _drop, ...rest } = row;
  return (kinds.length ? { ...rest, signals: { ...sig, kinds } } : rest) as R;
}

/** One row's go-ahead ask, as every listing path reads it: note what has landed, then leave out what is settled or
    queued. Returns the row and the store to read on with. */
export function settleGoAsk<R extends Pick<SessionSummary, "id" | "signals" | "readiness">>(row: R, trees: readonly AskTree[] | undefined, data = readSignals()): { row: R; data: SignalsFile } {
  const after = noteAskSettled(row, trees, data);
  return { row: withoutRestartAsk(row, after, trees), data: after };
}

/** The turn card's answers on the wire, or undefined for a record from before the card. */
export function cardOf(answers: Record<string, Answer>): TurnCard | undefined {
  const outcome = choiceOf(answers.outcome);
  const askKind = choiceOf(answers.ask_kind);
  const cu = boolP(answers.claims_unverified);
  const lo = boolP(answers.left_open);
  const card: TurnCard = {
    ...(outcome && (TURN_OUTCOMES as readonly string[]).includes(outcome) ? { outcome: outcome as TurnOutcome } : {}),
    ...(askKind && (ASK_KINDS as readonly string[]).includes(askKind) ? { askKind: askKind as AskKind } : {}),
    ...(cu !== undefined ? { claimsUnverified: cu } : {}),
    ...(lo !== undefined ? { leftOpen: lo } : {}),
  };
  return Object.keys(card).length ? card : undefined;
}

/** A stored turn as the wire carries it. */
export function toWire(t: StoredTurn): SessionSignals {
  const p = boolP(t.answers.asks_user);
  const s = scoreOf(t.answers.stuck);
  return {
    at: t.at,
    turnId: t.turnId,
    provider: t.provider,
    ...(t.model ? { model: t.model } : {}),
    ...(p !== undefined ? { asksUser: p } : {}),
    ...(cardOf(t.answers) ? { card: cardOf(t.answers)! } : {}),
    ...(s ? { stuck: { score: s.score, confidence: s.confidence } } : {}),
    kinds: signalKinds(t.answers),
  };
}

/**
 * The raw `asks_user` answer of a session's last classified turn, whatever the user has seen:
 * undefined when that turn was not asked (a newer turn with nothing to ask drops the record).
 * For merge readiness (a branch waiting on the user's go-ahead).
 */
export function asksUserOf(sessionId: string, data = readSignals()): { turnId: string; replyAt: number; p: number; asks: boolean } | undefined {
  const t = data.sessions[sessionId];
  const p = t ? boolP(t.answers.asks_user) : undefined;
  return t && p !== undefined ? { turnId: t.turnId, replyAt: t.replyAt, p, asks: p >= ASKS_USER_MIN } : undefined;
}

/**
 * The digest's words for a session's signals (server/attention.ts AttentionRow.signalText): the
 * stored asking sentence, and the names of workers whose stuck check counts. Read only to word
 * items the list's overlay already decided to show.
 */
export function signalTextOf(id: string, now = Date.now(), data = readSignals()): { sentence?: string; askKind?: AskKind; stuckWorkers: string[] } {
  const t = data.sessions[id];
  const stuckWorkers = Object.values(data.workers)
    .filter((w) => w.sessionId === id && workerStuck(w, now))
    .map((w) => w.name ?? "unnamed");
  const askKind = t ? cardOf(t.answers)?.askKind : undefined;
  return { ...(t?.detail ? { sentence: t.detail } : {}), ...(askKind ? { askKind } : {}), stuckWorkers };
}

/** A session's stalled team (§app.decisions/team-stall), for the digest: when the quiet began and
    who is quiet. The scan keeps it current; undefined when it does not hold. */
export function teamStallOf(id: string, data = readSignals()): { since: number; names: string[] } | undefined {
  const t = data.stalls[id];
  return t ? { since: t.since, names: t.names } : undefined;
}

// ---- the list overlay ---------------------------------------------------------------------------

export interface OverlayContext {
  /** The attention feature is on (Settings → Decisions). Off: nothing shows. */
  enabled: boolean;
  seenAt?: number;
  /** A pane has the session on screen. */
  viewing: boolean;
  /** The session is mid-turn (a signal is about the turn that finished before it). */
  running: boolean;
  /** An open card of differences the user hasn't written since (SessionDifferencesCard.noReplySince). It is optional, so
      a reply that shows one shouldn't read as waiting: an ask to choose between options, and "done, not checked", are
      held back. Any other ask, or one of no known kind, still shows (§app.decisions/asks-user). */
  optionalCard?: boolean;
}

/** Newer than the user's last look. A never-stamped session has not been looked at. */
const unseen = (at: number, ctx: OverlayContext) => !ctx.viewing && (ctx.seenAt === undefined || ctx.seenAt < at);

/**
 * `SessionSummary.signals`, present only while it should show: the feature is on, some kind
 * fires, no newer turn is running, and — for every kind but "asks-you" and "unverified", which
 * stay until the user acts — the user has not looked since (seen stamp, or a pane open now). "Present" =
 * "show the mark", for the sidebar, the feed and the digest alike.
 */
export function signalsOverlay(id: string, ctx: OverlayContext, data = readSignals(), now = Date.now()): SessionSignals | undefined {
  if (!ctx.enabled || ctx.running) return undefined;
  const t = data.sessions[id];
  if (!t) return undefined;
  // A guess goes after 7 idle days (§app.overseer/attention-digest): no reply since it was made.
  if (now - t.replyAt >= GUESS_IDLE_MS) return undefined;
  const wire = toWire(t);
  // A reply that asks, or says it is done unchecked, waits on the user until they act (a newer turn
  // replaces or drops it), like open questions: a look does not clear it. The other kinds are news,
  // gone once seen.
  const held = (k: SignalKind) => !!ctx.optionalCard && (k === "unverified" || (k === "asks-you" && wire.card?.askKind === "choose-between-options"));
  const kinds = (unseen(t.at, ctx) ? wire.kinds : wire.kinds.filter((k) => k === "asks-you" || k === "unverified")).filter((k) => !held(k));
  return kinds.length ? { ...wire, kinds } : undefined;
}

