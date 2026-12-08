import type { HEntry } from "../shared/harness";
import type { DecisionSettings, SessionSummary, TeamDuty, WorkerInfo } from "../shared/protocol";
import { isLinkMessage } from "../shared/link-message";
import { isMergeQueueBatch, isTopicBatch } from "../shared/topic-message";
import { redactTourToolArgs } from "../shared/tour";
import { DecisionError, type DecisionProvider, type DecisionResult, type JsonObject, type Question } from "./decide";
import { maySend, terminalSession, type DecisionFeature } from "./decide-settings";
import type { RawLiveRecord } from "./live";
import { readSignals, signalsFile, type StoredStall, updateSignals } from "./signals-store";
import { pruneTurnOutcomes, recordTurnOutcome } from "./turn-outcomes";
import { joinedText, readTailBranch as readTail } from "./harness/pi/reader";
import { withUsageContext } from "../pi-config/extensions/llm-inflight/attribution.ts";
import { idlePeriod, noteTimerWork } from "./idle-readout";

/**
 * Attention signals (Settings → Decisions → "needs you" marks): every FINISHED turn of a main
 * session is classified through the decision seam (server/decide.ts — this module never knows which
 * provider answers) and the raw answers stored in signals.json (server/signals-store.ts, which also
 * owns the thresholds and the list overlay).
 *
 * Each finished main-session turn gets ONE request, the turn card (`CARD_QUESTIONS`): does it ask
 * the user (`asks_user`), how did it end (`outcome`), what kind of ask (`ask_kind`), does it say done
 * without checking (`claims_unverified`), does it leave work open (`left_open`) — over the asks
 * excerpt plus facts counted in code (`cardState`). A turn a link message or a topic batch opened
 * gets no card. Neither a long turn ("stuck") nor a running subagent is asked anything any more
 * (§app.decisions/attention-signals). Each card is also kept per turn (server/turn-outcomes.ts).
 *
 * Triggers (no clock scans the list):
 *  - a hosted chat's `agent_settled` (`turnSettled`, wired in index.ts from chat-manager);
 *  - a session file the folder watch named, and each row a listing built again (`noteFile`, `noteRows`, from
 *    server/session-events.ts): a main-thread session whose last reply is newer than its stored turn is classified,
 *    within PASS_DELAY_MS. Transcripts are read with Sova's own parser from the tail of the file — never
 *    SessionManager.open(), never a write;
 *  - with no model, a session waiting on subagents that have all gone quiet for STALL_MS (`quietTeam` +
 *    `waitsOnTeam`, §app.decisions/team-stall): looked at when the live records move, and again at the moment the
 *    quietest team would pass STALL_MS (one timer);
 *  - a failed decision, once more at RETRY_MS after it (one timer per session);
 *  - one pass over the whole list at the start (FIRST_PASS_MS), when the feature or the watch can't say what changed
 *    (`noteFile(null)`, the settings written), and while a pass's budget left work for later (TICK_MS).
 * Whether a turn failed is never asked: that is a fact of the file (the last reply's stopReason
 * "error"), which the session list reads itself (SessionSummary.turnError). A turn that stopped
 * with an error is not classified at all.
 * Each (session id, last assistant entry id) is classified at most once. Nothing is sent while the
 * feature is off, for an excluded folder, for Overseer / worker / archived sessions, or — with
 * "never send TUI sessions" — for a session another process owns. Every state is capped and
 * redacted before it leaves the process.
 */

/** How soon a pass follows a pass whose budget left work, and the first whole-list pass after the start. */
export const TICK_MS = idlePeriod(10_000);
export const FIRST_PASS_MS = idlePeriod(10_000);
/** How long events gather before a pass reads them (a chat writing is one pass per burst, not one per line). */
export const PASS_DELAY_MS = 1_000;
/** A turn first seen by the ticker is classified only if it ended this recently: switching the
    feature on never classifies the whole archive. */
export const FRESH_MS = 30 * 60_000;
/** What looks like an ask is looked for in this much of the reply's end; the asks excerpt is longer. */
export const ASK_LOOK_CHARS = 1000;
export const ASK_TAIL_CHARS = 1500;
export const ASK_USER_CHARS = 600;
export const SENTENCE_MAX = 160;
/** A session waiting on subagents that have done nothing for this long has a stalled team. */
export const STALL_MS = 15 * 60_000;
/** At most this many decisions per tick; the rest wait for the next one. */
export const TICK_BUDGET = 6;
/** A failed attempt at one key is retried after this long, at most MAX_ATTEMPTS times. */
export const RETRY_MS = 5 * 60_000;
export const MAX_ATTEMPTS = 3;
/** How much of a session file's end is read for the last turn. */
export const TAIL_BYTES = 1024 * 1024;

// Caps, in characters, of what one state may carry (≈ 6k tokens at most).
export const CAP = { title: 200, user: 2000, assistant: 4000, tool: 120, error: 300, tools: 8 } as const;

// ---- facts (pure) --------------------------------------------------------------------------------

/** One tool call of the turn, paired with its result when there is one. */
export interface ToolCallFact {
  name: string;
  /** The call's arguments, JSON. */
  args: string;
  /** false = the result is an error; undefined = unknown (no result, or the source doesn't say). */
  ok?: boolean;
  result: string;
}

/** What a finished turn is judged on; counts are done here, in code (Jev does not count). */
export interface TurnFacts {
  /** Id of the last assistant entry on the active branch. */
  turnId: string;
  /** ms epoch of that reply. */
  replyAt: number;
  lastUser: string;
  assistantLast: string;
  tools: ToolCallFact[];
  stopReason: string;
  error?: string;
  durationMs: number;
}

/** An entry's text blocks, joined by newlines. */
const textOf = (h: HEntry): string => joinedText(h, { images: false });

function entryTime(h: HEntry): number {
  const m = "sentAt" in h ? h.sentAt : undefined;
  if (typeof m === "number" && Number.isFinite(m)) return m;
  const t = typeof h.at === "string" ? Date.parse(h.at) : NaN;
  return Number.isFinite(t) ? t : 0;
}

/**
 * The last finished turn of an active branch: from the last user message to the last assistant
 * message after it. null when there is none, or the branch ends mid-turn (the last reply asked for
 * a tool: the turn has not finished).
 */
export function turnFacts(branch: readonly HEntry[]): TurnFacts | null {
  let ai = -1;
  for (let i = branch.length - 1; i >= 0; i--) if (branch[i]!.kind === "assistant") { ai = i; break; }
  const last = branch[ai];
  if (!last || last.kind !== "assistant" || last.id === null) return null;
  if (last.stop === "toolUse") return null;
  let ui = -1;
  for (let i = ai - 1; i >= 0; i--) if (branch[i]!.kind === "user") { ui = i; break; }
  const userEntry = branch[ui];
  const turn = branch.slice(ui + 1, ai + 1);
  let assistantLast = textOf(last).trim();
  for (let i = turn.length - 1; !assistantLast && i >= 0; i--) if (turn[i]!.kind === "assistant") assistantLast = textOf(turn[i]!).trim();
  const tools: ToolCallFact[] = [];
  const byCall = new Map<string, ToolCallFact>();
  for (const h of turn) {
    if (h.kind === "assistant") {
      for (const b of h.blocks) {
        if (b.type !== "toolCall") continue;
        const call: ToolCallFact = { name: String(b.name ?? "tool"), args: JSON.stringify(redactTourToolArgs(b.name, b.arguments) ?? {}), result: "" };
        tools.push(call);
        if (typeof b.id === "string") byCall.set(b.id, call);
      }
    } else if (h.kind === "tool-result") {
      const call = typeof h.callId === "string" ? byCall.get(h.callId) : undefined;
      if (!call) continue;
      call.ok = h.isError !== true;
      call.result = textOf(h);
    }
  }
  const replyAt = entryTime(last);
  const started = userEntry ? entryTime(userEntry) : 0;
  return {
    turnId: last.id,
    replyAt,
    lastUser: userEntry ? textOf(userEntry).trim() : "",
    assistantLast,
    tools,
    stopReason: String(last.stop ?? "stop"),
    ...(last.stop === "error" || last.error ? { error: String(last.error ?? "The turn stopped with an error.") } : {}),
    durationMs: started && replyAt >= started ? replyAt - started : 0,
  };
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
/** The first `n` characters, marked when cut. */
export const head = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** The last `n` characters (a reply's end is where it asks), marked when cut. */
export const tail = (s: string, n: number) => (s.length > n ? `…${s.slice(s.length - n + 1)}` : s);

/** A reply's closing spec lines (the spec mode's footer): cut before looking for an ask. */
const FOOTER_RE = /(?:^|\n|\s{2,})(?:Also changes:|Also updates\b|Deferred:|Spec check override:|Plumbing:)[^\n]*$/;

/** The reply without its closing spec lines. */
export function withoutFooter(text: string): string {
  let t = text.trimEnd();
  for (let m = FOOTER_RE.exec(t); m; m = FOOTER_RE.exec(t)) t = t.slice(0, m.index).trimEnd();
  return t;
}

/** What makes a reply's end look like it asks: a question mark, or an asking phrase. Loose on
    purpose: it only decides whether a model is asked. */
const ASK_RE =
  /\?(?=[\s"'”’)*_`\]]|$)|\b(?:should i|shall i|want me to|do you want|would you like|tell me|let me know|say (?:if|when|which|whether|go)|if you(?:'d|’d)? (?:want|like|prefer)|your call|up to you|confirm(?: and|,| to| it| that| this)|(?:once|after|when) you (?:say|confirm|approve|decide|answer)|say yes|your go\b|which (?:one|option|do you)|can i|may i|ok(?:ay)? to|waiting (?:for|on) your?|your (?:answer|go-ahead|ok|approval|decision))\b|\b(?:say|reply|answer(?: \w+ by id, or say)?|type)\s+["“'‘`]|\bsay (?:ok|okay|yes|no|go|the word)\b|\bawaiting your\b|\bneeds? (?:your|the operator(?:'s|’s)?|operator) (?:approval|go-ahead|go ahead|ok|okay|confirm\w*|sign-?off|decision|call)\b|\bone word either way\b/i;

/** Counted in code: does the end of a reply (its last ASK_LOOK_CHARS, footer cut) look like it asks? */
export function looksLikeAsk(reply: string): boolean {
  return ASK_RE.test(withoutFooter(reply).slice(-ASK_LOOK_CHARS));
}

/** What a reply that waits on its subagents says (§app.decisions/team-stall). Read in code, never
    by a model; loose on purpose, since the subagents' own quiet is the stronger fact. A phrase
    whose subject is "you" ("When you report a bug…") is advice to the user, never a wait. */
const WAITS_ON_TEAM_RE =
  /\b(?:still (?:running|in progress|working|going)|in progress|(?:when|once) (?:it|they|that|the \w+|(?!you\b)\w+) (?:arrives?|lands?|finish(?:es)?|is done|are done|reports?(?: back)?|comes? (?:back|in)|signs? off)|reports? (?:back )?to me|(?:will|'ll) (?:send|report to|ping|tell) me|as they come|(?:waiting|wait) (?:on|for) (?:the )?(?:team|workers?|members?|subagents?|coordinator|verifier|reviewer|lead|builder|results?|report))\b/i;

/** Does the end of a reply (its last ASK_LOOK_CHARS, footer cut) say it waits on its subagents? */
export function waitsOnTeam(reply: string): boolean {
  return WAITS_ON_TEAM_RE.test(withoutFooter(reply).slice(-ASK_LOOK_CHARS));
}

/**
 * The facts of a stalled team apart from the reply's words (`waitsOnTeam`), or null
 * (§app.decisions/team-stall): an idle session whose counted subagents have all been quiet for
 * STALL_MS. A subagent counts only when its last activity came after the session's last reply and
 * it has not delivered a finished report (idle with a successful outcome): a leftover worker of a
 * finished session — restored idle when an old session is opened again — never counts. Monitors
 * and coordinators (`duties`) count neither as quiet members nor as activity; a killed worker is
 * gone. Pure.
 */
export function quietTeam(
  s: Pick<SessionSummary, "busy" | "activity" | "archived" | "overseer" | "projectOverseer" | "workerSession" | "baton"> & Partial<Pick<SessionSummary, "queueChat">>,
  workers: readonly Pick<WorkerInfo, "id" | "name" | "status" | "working" | "startedAt" | "lastActivity" | "endedAt" | "outcome">[],
  duties: ReadonlyMap<string, TeamDuty>,
  reply: { at: number; stopReason: string } | undefined,
  now: number,
): { since: number; names: string[] } | null {
  if (s.overseer || s.projectOverseer || s.workerSession || s.queueChat || s.baton || s.archived) return null;
  if (s.busy || s.activity?.state === "working" || !reply || reply.stopReason !== "stop") return null;
  const members = workers.filter((w) => !duties.has(w.id));
  if (members.some((w) => w.working)) return null;
  const activeAt = (w: (typeof members)[number]) => w.lastActivity ?? w.endedAt ?? w.startedAt ?? 0;
  const quiet = members.filter((w) => w.status !== "killed" && w.outcome !== "success" && activeAt(w) > reply.at);
  if (!quiet.length) return null;
  const since = Math.max(...quiet.map(activeAt));
  return now - since >= STALL_MS ? { since, names: quiet.map((w) => head(squash(w.name), 40)) } : null;
}

/**
 * What a digest item quotes: of the reply's last six sentences (footer cut), the last one that
 * asks (ends in "?"), else the last with an asking phrase, else the very last; read on from its
 * start, so a "Still waiting on you:" heading keeps the list after it. Markdown emphasis dropped,
 * whitespace collapsed, capped at SENTENCE_MAX.
 */
export function lastSentence(text: string): string {
  const flat = squash(withoutFooter(text).replace(/```[\s\S]*?```/g, " ").replace(/\*\*|__/g, ""));
  if (!flat) return "";
  // A sentence ends at . ! ? (and any closing quote or bracket) followed by whitespace or the end:
  // the dot in `notes.md`, `v1.2` or `e.g` is not an end.
  const parts = flat.split(/(?<=[.!?]+["'`)\]]*)\s+/).map((p) => p.trim()).filter(Boolean);
  const recent = parts.slice(-6).reverse();
  const pick = recent.find((p) => p.endsWith("?")) ?? recent.find((p) => ASK_RE.test(p)) ?? recent[0] ?? "";
  return head(flat.slice(flat.lastIndexOf(pick)), SENTENCE_MAX);
}

// ---- questions (ids are the store's contract) ----------------------------------------------------

/** The state of an asks-only check: the title, the ask's context and the reply's end, footer cut. */
export function asksState(title: string, f: Pick<TurnFacts, "lastUser" | "assistantLast">): JsonObject {
  return {
    title: head(squash(title), CAP.title),
    last_user_message: head(f.lastUser, ASK_USER_CHARS),
    assistant_last: tail(withoutFooter(f.assistantLast), ASK_TAIL_CHARS),
  };
}

export const ASKS_USER: Question = {
  type: "boolean",
  instructions:
    "Does `assistant_last` end by asking the user a question, or for a decision, an approval or information it needs before it can continue?",
  criteria: {
    true: "It waits on the user: a question, a choice to make, a confirmation, or something missing only the user can give.",
    false: "It reports what it did or found, or carries on by itself. A closing courtesy such as 'let me know if you want more' is not waiting.",
  },
};

export const OUTCOME: Question = {
  type: "choice",
  instructions: "How did this turn end, judged from `assistant_last` against `last_user_message`? `facts` are counted in code: trust them.",
  options: {
    "did-what-was-asked": "It did what the user asked and says so; nothing it needs from anyone.",
    "partial-stopped": "It did part of it and stopped short, with work it says is not done.",
    "waiting-on-user": "It cannot go on until the user answers, decides, approves or gives something.",
    "waiting-on-team": "It waits on its subagents or another session to report back.",
    "hit-unfixed-failure": "It ran into a failure (a test, a build, an error) that it did not fix.",
    "progress-report": "A status update or round report; the work goes on by itself.",
  },
};

export const ASK_KIND: Question = {
  type: "choice",
  instructions: "If the end of `assistant_last` asks the user for something, what kind of ask is it?",
  options: {
    "choose-between-options": "The user must choose between options or make a decision.",
    "approve-risky-action": "The user must approve an action before it happens (deleting, spending, pushing, changing something shared).",
    "needs-info": "The user must give information only they have (a value, an answer, a file, a login).",
    "restart-or-merge-go": "It only asks for the go-ahead to restart a server, merge or push.",
    "optional-offer": "A courtesy offer the user may ignore ('want me to also…', 'let me know if…').",
    none: "It asks the user for nothing.",
  },
};

export const CLAIMS_UNVERIFIED: Question = {
  type: "boolean",
  instructions: "Does `assistant_last` say the work is done while naming something it did not run, test or check?",
  criteria: {
    true: "It says done, but says (or plainly shows) that tests, a build, a check or a manual try were not run.",
    false: "It says what it checked, or it does not claim to be done.",
  },
};

export const LEFT_OPEN: Question = {
  type: "boolean",
  instructions: "Does `assistant_last` name work that is still to be done?",
  criteria: {
    true: "It lists remaining steps, deferred parts, known gaps or follow-ups.",
    false: "Nothing is named as left to do.",
  },
};

/** The turn card (§app.decisions/attention-signals): five questions over one state. */
export const CARD_QUESTIONS: Record<string, Question> = { asks_user: ASKS_USER, outcome: OUTCOME, ask_kind: ASK_KIND, claims_unverified: CLAIMS_UNVERIFIED, left_open: LEFT_OPEN };

/**
 * A main session's questions: the whole turn card, unless a partner's link message or a topic batch
 * opened the turn (its question is to the partner, or to an orchestrator): then none, and no call.
 * The merge queue's batch is the exception (§chat.merge-queue/requests): its turn is read as one the
 * user started, so a finished fix reads Ready to land and a question to the user shows in Needs you.
 */
export function turnQuestions(f: TurnFacts): Record<string, Question> {
  if (isMergeQueueBatch(f.lastUser)) return CARD_QUESTIONS;
  return isLinkMessage(f.lastUser) || isTopicBatch(f.lastUser) ? {} : CARD_QUESTIONS;
}

/** Facts counted in code that ride with the card's state. */
export interface CardFacts {
  openQuestions: number;
  workersRunning: number;
  restartPending: boolean;
}

/** The card's state: the asks excerpt plus the facts code already knows. */
export function cardState(title: string, f: Pick<TurnFacts, "lastUser" | "assistantLast" | "stopReason">, facts: CardFacts): JsonObject {
  return {
    ...asksState(title, f),
    facts: {
      open_alignment_questions: facts.openQuestions,
      subagents_working: facts.workersRunning,
      server_restart_owed: facts.restartPending,
      stop_reason: f.stopReason,
    },
  };
}

// ---- eligibility (pure) --------------------------------------------------------------------------

/**
 * Why a session is never sent, or null when it may be. "TUI" = a live record of another process
 * (a TUI, another server), and, while this server doesn't hold it, a session Sova didn't start
 * (its turns were written by a TUI or a headless pi, even if that process has since exited).
 */
export function exclusionReason(
  s: Pick<SessionSummary, "cwd" | "overseer" | "workerSession" | "archived" | "live" | "origin" | "baton" | "projectOverseer"> & Partial<Pick<SessionSummary, "queueChat">>,
  settings: DecisionSettings,
  held: boolean,
  home?: string,
  feature: DecisionFeature = "attention",
): string | null {
  if (s.overseer) return "overseer";
  if (s.projectOverseer) return "project overseer";
  // Its Needs-you item comes from the baton itself (§app.baton/needs-you), and outsiders' words
  // are not sent to a decision model.
  if (s.baton) return "baton session";
  if (s.workerSession) return "worker session";
  if (s.queueChat) return "merge queue chat";
  if (s.archived) return "archived";
  const gate = maySend(settings, feature, { cwd: s.cwd, terminal: terminalSession(s, held) }, home);
  return gate.ok ? null : gate.reason;
}

// ---- file reads (read-only) ----------------------------------------------------------------------

/**
 * The active branch as far as the file's last `maxBytes` reach: the leaf is the last entry (pi's
 * rule), walked back by parentId until an entry falls outside the window. Enough for the last
 * turn; a turn longer than the window is judged on its end.
 */
export function readTailBranch(path: string, maxBytes = TAIL_BYTES): Promise<HEntry[]> {
  return readTail(path, maxBytes);
}

// ---- the runtime ---------------------------------------------------------------------------------

export interface SignalsDeps {
  settings: () => DecisionSettings;
  /** The decision chain; null while it has no provider at all. */
  provider: () => DecisionProvider | null;
  list: () => Promise<SessionSummary[]>;
  /** One session's row as the list has it (sessions-index listedSessionAt), with no whole list built for it. */
  row?: (path: string) => Promise<SessionSummary | undefined>;
  summary: (path: string) => Promise<SessionSummary | null>;
  /** The list's cached last finished reply of a file (sessions-index lastReplyOf): when, and how it stopped. */
  lastReply: (path: string) => { at: number; stopReason: string } | undefined;
  /** This server holds a runtime for it. */
  held: (path: string) => boolean;
  /** Every live record, this server's own included. */
  liveRecords: () => RawLiveRecord[];
  decodeWorkers: (presence: Record<string, any> | undefined) => WorkerInfo[];
  /** A parent session's team members' standing duties, by worker id (server/insights.ts). Absent:
      no worker is known to have one. */
  duties?: (parentPath: string) => Promise<Map<string, TeamDuty>>;
  /** The Redactor over any JSON value. */
  redact: <T>(value: T) => T;
  /** The store changed: push (server/session-feed.ts). */
  changed: () => void;
  file?: string;
  /** The per-turn outcomes file (server/turn-outcomes.ts); default under the state root. */
  outcomesFile?: string;
  now?: () => number;
  home?: string;
  /** Delay between agent_settled and the read (the reply's line is flushed by then). */
  settleDelayMs?: number;
  /** A one-shot timer (tests drive it); returns its cancel. Default: setTimeout, never keeping the process up. */
  timer?: (fn: () => void, ms: number) => () => void;
}

interface Attempt {
  count: number;
  at: number;
  /** bad-request: our own defect, never retried. */
  final: boolean;
}

export class AttentionSignals {
  private readonly inFlight = new Set<string>();
  private readonly attempts = new Map<string, Attempt>();
  /** Per session file: whether its last reply (at `replyAt`) waits on its subagents. */
  private readonly waitsCache = new Map<string, { replyAt: number; waits: boolean }>();
  private started = false;
  private ticking = false;
  /** Session files with something new since the last pass, and the rows a listing handed with some of them. */
  private readonly queued = new Set<string>();
  private readonly given = new Map<string, SessionSummary>();
  /** The next pass reads the whole list (the start, a watch that can't say, the settings written). */
  private wholeDue = false;
  /** The next pass looks at the teams again (the live records moved, or the quietest one came due). */
  private stallsDue = false;
  /** Something came while a pass ran: another follows it. */
  private again = false;
  /** The last whole-list pass's budget left sessions it didn't get to. */
  private leftover = false;
  private passTimer: (() => void) | null = null;
  /** The pass a timer started last (idle). */
  private running: Promise<void> = Promise.resolve();
  /** One timer per session file waiting to retry a failed decision. */
  private readonly retryTimers = new Map<string, { at: number; t: () => void }>();
  /** The moment the quietest team not yet stalled would be, and its timer. */
  private stallTimer: { at: number; t: () => void } | null = null;
  constructor(private readonly d: SignalsDeps) {}

  private now = () => (this.d.now ?? Date.now)();
  private later = (fn: () => void, ms: number): (() => void) => {
    if (this.d.timer) return this.d.timer(fn, ms);
    const t = setTimeout(fn, ms);
    t.unref?.();
    return () => clearTimeout(t);
  };
  private file = () => this.d.file ?? signalsFile();

  /** Starts listening: one whole-list pass soon, then a pass only when something tells of a change. */
  start(firstPassMs = FIRST_PASS_MS): void {
    if (this.started) return;
    this.started = true;
    this.wholeDue = true;
    this.stallsDue = true;
    this.schedule(firstPassMs);
  }

  /** Settles once the pass a timer started last has ended (tests). */
  idle(): Promise<void> {
    return this.running;
  }

  stop(): void {
    this.started = false;
    this.passTimer?.();
    this.passTimer = null;
    for (const r of this.retryTimers.values()) r.t();
    this.retryTimers.clear();
    this.stallTimer?.t();
    this.stallTimer = null;
  }

  /** A session file the watch named (null: it can't say which). */
  noteFile(path: string | null): void {
    if (!this.started || !this.d.settings().features.attention) return;
    if (path === null) this.wholeDue = true;
    else this.queued.add(path);
    this.stallsDue = true;
    this.schedule(PASS_DELAY_MS);
  }

  /** Rows a listing built again: each may have a new turn (its file changed, wherever it lives). */
  noteRows(rows: readonly SessionSummary[]): void {
    if (!this.started || !this.d.settings().features.attention) return;
    for (const r of rows) {
      this.queued.add(r.path);
      this.given.set(r.path, r);
    }
    this.schedule(PASS_DELAY_MS);
  }

  /** The live records moved: a team may have gone quiet, or woken. */
  noteLive(): void {
    if (!this.started || !this.d.settings().features.attention) return;
    this.stallsDue = true;
    this.schedule(PASS_DELAY_MS);
  }

  /**
   * A decision provider may have become available, or changed (a key added or changed, a sign-in, the provider
   * settings: server/decide-availability.ts): what waited on one runs now. Failed decisions are asked again at once
   * instead of at their retry time, and one whole-list pass looks for every turn left unclassified meanwhile.
   */
  providersChanged(): void {
    if (!this.started) return;
    for (const [key, a] of this.attempts) if (!a.final) this.attempts.delete(key);
    for (const [path, r] of this.retryTimers) {
      r.t();
      this.queued.add(path);
    }
    this.retryTimers.clear();
    this.settingsChanged();
  }

  /** The Decisions settings were written (the feature switched on, a folder excluded): one whole-list pass. */
  settingsChanged(): void {
    if (!this.started) return;
    this.wholeDue = true;
    this.stallsDue = true;
    this.schedule(PASS_DELAY_MS);
  }

  private schedule(ms: number): void {
    if (!this.started) return;
    if (this.ticking) {
      this.again = true;
      return;
    }
    if (this.passTimer) return;
    this.passTimer = this.later(() => {
      this.passTimer = null;
      this.running = this.pass().catch((err) => console.warn("[signals]", err instanceof Error ? err.message : String(err)));
    }, ms);
  }

  /** A session to look at again at `at` (a failed decision's retry). */
  private retryAt(path: string, at: number): void {
    if (!this.started) return;
    const cur = this.retryTimers.get(path);
    if (cur && cur.at <= at) return;
    cur?.t();
    const t = this.later(() => {
      this.retryTimers.delete(path);
      this.queued.add(path);
      this.schedule(0);
    }, Math.max(0, at - this.now()));
    this.retryTimers.set(path, { at, t });
  }

  /** The teams looked at again at `at` (the quietest not yet stalled would be by then). */
  private stallsAt(at: number): void {
    if (!this.started || !Number.isFinite(at)) return;
    if (this.stallTimer && this.stallTimer.at <= at && this.stallTimer.at > this.now()) return;
    this.stallTimer?.t();
    const t = this.later(() => {
      this.stallTimer = null;
      this.stallsDue = true;
      this.schedule(0);
    }, Math.max(0, at - this.now()));
    this.stallTimer = { at, t };
  }

  /** One pass over what came: the whole list when due, else the sessions named since the last pass. */
  private async pass(): Promise<void> {
    if (this.ticking) {
      this.again = true;
      return;
    }
    if (!this.d.settings().features.attention) {
      this.queued.clear();
      this.given.clear();
      this.wholeDue = this.stallsDue = false;
      return;
    }
    let left: boolean;
    if (this.wholeDue) {
      this.wholeDue = false;
      this.stallsDue = false;
      this.queued.clear();
      this.given.clear();
      this.leftover = false;
      await this.tick();
      left = this.leftover;
      // What the budget left of the whole list: the whole list again at the next pass.
      if (left) this.wholeDue = true;
    } else {
      this.ticking = true;
      try {
        left = await this.namedPass();
      } finally {
        this.ticking = false;
      }
    }
    // Scheduled once no pass runs: a budget that left work waits TICK_MS (the rate the ticker had), anything that came
    // meanwhile a moment.
    if (left) {
      this.again = false;
      this.schedule(TICK_MS);
    } else if (this.again || this.wholeDue) {
      this.again = false;
      this.schedule(PASS_DELAY_MS);
    }
  }

  /** The sessions named since the last pass, within the budget. True: the budget left some, queued again. */
  private async namedPass(): Promise<boolean> {
    noteTimerWork("attention signals tick");
    const rowOf = async (path: string): Promise<SessionSummary | undefined> => {
      const given = this.given.get(path);
      if (given) return given;
      return this.d.row ? this.d.row(path) : (await this.d.list()).find((s) => s.path === path);
    };
    if (this.stallsDue) {
      this.stallsDue = false;
      await this.scanStalls(rowOf);
    }
    // No provider: what came waits for the next event or settings write (counted stalls above need none).
    if (!this.d.provider() || !this.queued.size) return false;
    const paths = [...this.queued];
    this.queued.clear();
    let budget = TICK_BUDGET;
    for (let i = 0; i < paths.length; i++) {
      const path = paths[i]!;
      if (budget <= 0) {
        for (const p of paths.slice(i)) this.queued.add(p);
        return true;
      }
      const s = await rowOf(path).catch(() => undefined);
      this.given.delete(path);
      if (s && (await this.classifySession(s, false))) budget--;
    }
    return false;
  }

  /** A hosted chat's turn settled: classify it shortly. */
  turnSettled(path: string): void {
    if (!this.d.settings().features.attention) return;
    const t = setTimeout(() => {
      this.d
        .summary(path)
        .then((s) => (s ? this.classifySession(s, true) : false))
        .catch((err) => console.warn("[signals]", err instanceof Error ? err.message : String(err)));
    }, this.d.settleDelayMs ?? 1500);
    t.unref?.();
  }

  /** One pass over the whole list and the live workers. Returns how many decisions it made. */
  async tick(): Promise<number> {
    if (this.ticking) return 0;
    const settings = this.d.settings();
    if (!settings.features.attention) return 0;
    this.ticking = true;
    try {
      const list = await this.d.list();
      noteTimerWork("attention signals tick");
      // Counted in code: runs with no provider too.
      const byPath = new Map(list.map((s) => [s.path, s]));
      await this.scanStalls(async (path) => byPath.get(path));
      if (!this.d.provider()) return 0;
      let budget = TICK_BUDGET;
      let left = false;
      for (const s of list) {
        if (budget <= 0) {
          left = true;
          break;
        }
        if (await this.classifySession(s, false)) budget--;
      }
      this.prune(list);
      // The budget ran out: the rest at the next whole pass, TICK_MS later, as the ticker did.
      if (left) this.leftover = true;
      return TICK_BUDGET - budget;
    } finally {
      this.ticking = false;
    }
  }

  /** Classify a session's last finished turn if it has a new one. true = a decision was made. */
  async classifySession(s: SessionSummary, settled: boolean): Promise<boolean> {
    const settings = this.d.settings();
    if (exclusionReason(s, settings, this.d.held(s.path), this.d.home)) return false;
    if (s.busy || s.activity?.state === "working") return false;
    const stored = readSignals(this.file()).sessions[s.id];
    const reply = this.d.lastReply(s.path);
    const now = this.now();
    // Cheap gates before any read: nothing newer than what is stored; a first sight of an old turn;
    // a turn that stopped with an error (the list's turn-error mark says so, not a classifier).
    if (!settled) {
      if (reply === undefined) return false;
      if (reply.stopReason === "error") {
        this.forgetBefore(s.id, reply.at);
        return false;
      }
      if (stored ? reply.at <= stored.replyAt : now - reply.at > FRESH_MS) return false;
    }
    let facts: TurnFacts | null;
    try {
      facts = turnFacts(await readTailBranch(s.path));
    } catch {
      return false;
    }
    if (!facts || stored?.turnId === facts.turnId) return false;
    if (facts.stopReason === "error") {
      this.forgetBefore(s.id, facts.replyAt);
      return false;
    }
    if (!stored && now - facts.replyAt > FRESH_MS) return false;
    const questions = turnQuestions(facts);
    // A turn with nothing to ask: no model call, and like an errored turn it replaces the turn
    // before it, so an older mark does not stay on the row.
    if (!Object.keys(questions).length) {
      this.forgetBefore(s.id, facts.replyAt);
      return false;
    }
    const key = `${s.id}:${facts.turnId}`;
    const state = cardState(s.title, facts, {
      openQuestions: s.align?.openQuestions ?? 0,
      workersRunning: s.workers?.working ?? s.live?.workers?.working ?? 0,
      restartPending: !!s.readiness?.restartPending,
    });
    // The usage ledger: this decision is the session's one-shot.
    const result = await withUsageContext({ owner: s.id, cwd: s.cwd, kind: "oneshot" }, () => this.decide(key, "attention", state, questions));
    if (!result) {
      // A failed decision is asked again at RETRY_MS, at most MAX_ATTEMPTS times: a timer for it, never a scan.
      const a = this.attempts.get(key);
      if (a && !a.final && a.count < MAX_ATTEMPTS) this.retryAt(s.path, a.at + RETRY_MS);
      return false;
    }
    // The feature or the session's eligibility may have changed while the call ran: then drop it.
    if (exclusionReason(s, this.d.settings(), this.d.held(s.path), this.d.home)) return true;
    const f = facts;
    const detail = this.d.redact(lastSentence(f.assistantLast));
    const at = this.now();
    updateSignals((data) => {
      data.sessions[s.id] = {
        turnId: f.turnId,
        replyAt: f.replyAt,
        at,
        provider: result.provider,
        model: result.model,
        answers: result.answers,
        ...(detail ? { detail } : {}),
        schema: 3,
      };
    }, this.file());
    // The durable per-turn record a branch's readiness can read later (server/turn-outcomes.ts).
    recordTurnOutcome(s.id, { turnId: f.turnId, replyAt: f.replyAt, at, provider: result.provider, model: result.model, answers: result.answers }, this.d.outcomesFile);
    this.d.changed();
    return true;
  }

  /**
   * A turn that stopped with an error (or a short one) is not classified; the stored
   * answers of the turn before it are dropped, since a newer turn replaces them and they would otherwise mark the row still.
   */
  private forgetBefore(id: string, replyAt: number): void {
    const stored = readSignals(this.file()).sessions[id];
    if (!stored || stored.replyAt >= replyAt) return;
    updateSignals((data) => void delete data.sessions[id], this.file());
    this.d.changed();
  }

  /** Every session waiting on a stalled team, stored; one that no longer is, dropped. Read from the live records,
      each session's row only for a record with members; the quietest team not stalled yet sets the next look. */
  private async scanStalls(rowOf: (path: string) => Promise<SessionSummary | undefined>): Promise<void> {
    const now = this.now();
    const found = new Map<string, { since: number; names: string[] }>();
    const seen = new Set<string>();
    let next = Infinity;
    for (const r of this.d.liveRecords()) {
      if (!r.sessionFile || seen.has(r.sessionFile)) continue;
      seen.add(r.sessionFile);
      const workers = this.d.decodeWorkers(r.rec?.presence);
      if (!workers.length) continue;
      const s = await rowOf(r.sessionFile).catch(() => undefined);
      if (!s || found.has(s.id)) continue;
      const reply = this.d.lastReply(s.path);
      // Cheap facts first: the duties are read only for an idle session with subagents.
      if (reply?.stopReason !== "stop" || s.busy || s.activity?.state === "working") continue;
      const duties = this.d.duties ? await this.d.duties(s.path).catch(() => new Map<string, TeamDuty>()) : new Map<string, TeamDuty>();
      const stall = quietTeam(s, workers, duties, reply, now);
      if (!stall) {
        // Quiet but not for long enough yet: looked at again the moment it would be.
        const later = quietTeam(s, workers, duties, reply, Infinity);
        if (later) next = Math.min(next, later.since + STALL_MS);
        continue;
      }
      if (!(await this.waitsOnTeam(s.path, reply.at))) continue;
      found.set(s.id, stall);
    }
    this.stallsAt(next);
    const stored = readSignals(this.file()).stalls;
    const same = (a: StoredStall | undefined, b: { since: number; names: string[] }) => !!a && a.since === b.since && a.names.join("\n") === b.names.join("\n");
    const gone = Object.keys(stored).filter((id) => !found.has(id));
    const fresh = [...found].filter(([id, st]) => !same(stored[id], st));
    if (!gone.length && !fresh.length) return;
    updateSignals((data) => {
      for (const id of gone) delete data.stalls[id];
      for (const [id, st] of fresh) data.stalls[id] = { ...st, at: now };
    }, this.file());
    this.d.changed();
  }

  /** Whether a session's last reply waits on its subagents: read once per reply. */
  private async waitsOnTeam(path: string, replyAt: number): Promise<boolean> {
    const hit = this.waitsCache.get(path);
    if (hit?.replyAt === replyAt) return hit.waits;
    let waits = false;
    try {
      const facts = turnFacts(await readTailBranch(path));
      waits = !!facts && waitsOnTeam(facts.assistantLast);
    } catch {
      // unreadable: not stalled this scan
    }
    if (this.waitsCache.size > 500) this.waitsCache.clear();
    this.waitsCache.set(path, { replyAt, waits });
    return waits;
  }

  /** One decision, redacted, deduplicated in flight and retried with a bound. null = no answer. */
  private async decide(key: string, purpose: "attention", state: JsonObject, questions: Record<string, Question>): Promise<DecisionResult | null> {
    const provider = this.d.provider();
    if (!provider || this.inFlight.has(key)) return null;
    const prev = this.attempts.get(key);
    const now = this.now();
    if (prev && (prev.final || prev.count >= MAX_ATTEMPTS || now - prev.at < RETRY_MS)) return null;
    this.inFlight.add(key);
    try {
      const result = await provider.decide({ purpose, state: this.d.redact(state), questions, dedupeKey: key });
      this.attempts.delete(key);
      return result;
    } catch (err) {
      const failure = err instanceof DecisionError ? err.failure : "server";
      this.attempts.set(key, { count: (prev?.count ?? 0) + 1, at: this.now(), final: failure === "bad-request" });
      if (failure === "bad-request") console.error(`[signals] ${purpose} question rejected:`, err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      this.inFlight.delete(key);
      if (this.attempts.size > 2000) this.attempts.clear();
    }
  }

  /** Drop sessions whose file is gone, and workers whose parent is. */
  private prune(list: readonly SessionSummary[]): void {
    if (!list.length) return; // an empty listing is a failed one, not an empty archive
    const ids = new Set(list.map((s) => s.id));
    pruneTurnOutcomes(ids, this.d.outcomesFile);
    const data = readSignals(this.file());
    const gone = Object.keys(data.sessions).filter((id) => !ids.has(id));
    const goneWorkers = Object.entries(data.workers)
      .filter(([, w]) => !ids.has(w.sessionId))
      .map(([id]) => id);
    if (!gone.length && !goneWorkers.length) return;
    updateSignals((d) => {
      for (const id of gone) delete d.sessions[id];
      for (const id of goneWorkers) delete d.workers[id];
    }, this.file());
    this.d.changed();
  }
}
