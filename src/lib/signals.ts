// The session row's marks: line 1's leading state mark (the turn-error mark, else the unread dot)
// and its "needs you" mark (open alignment questions, else attention signals), the search text of
// its manual tags, plus the live feed's overlay of these onto the list (WS /ws/watch?feed=sessions). Pure: the sidebar
// reads these, the tests pin them.

import type { AskKind, AttentionDigest, DecisionProviderId, SessionMarks, SessionSummary, SessionTags, SignalKind } from "../../shared/protocol";
import { fireworksModelName } from "../../shared/fireworks";

/** The line-1 mark's kinds: open alignment questions (§chat.alignment/session-mark), a signal, or a
    team gone quiet (§app.decisions/team-stall, the digest's decide item for the session). */
export type NeedsYouKind = "questions" | SignalKind | "team-stalled";

/** The mark's kinds, most urgent first: one mark per row, the first of these that applies. */
export const SIGNAL_PRECEDENCE: readonly NeedsYouKind[] = ["questions", "asks-you", "team-stalled", "unverified", "looping"];

/** What a row's line-1 mark says: the kind, whether it is about a subagent rather than the session,
    and, for open questions, the session's counts. */
export interface NeedsYouMark {
  kind: NeedsYouKind;
  worker: boolean;
  align?: NonNullable<SessionSummary["align"]>;
  /** An ask's kind, when the turn card gave one (asks-you only). */
  askKind?: AskKind;
  /** Where the mark came from: "code" (counted from the file or the live records), or the decision
      provider that actually answered. Absent: unknown (a subagent's check). */
  source?: "code" | { provider: DecisionProviderId; model?: string };
}

/** The name of the provider that answered: Jev by its id, a model by its own name. */
export function providerName(provider: DecisionProviderId, model?: string): string {
  if (provider === "jev") return "Jev";
  const name = (model ? fireworksModelName(model) : null) ?? model?.split("/").pop()?.trim();
  return name || "the configured model";
}

/** The tooltip's last sentence: who said so ("Guessed by Jev.", "From code."); "" when unknown. */
export function signalSource(m: Pick<NeedsYouMark, "source">): string {
  if (!m.source) return "";
  return m.source === "code" ? "From code." : `Guessed by ${providerName(m.source.provider, m.source.model)}.`;
}

/**
 * Line 1's leading state mark, or null: "error" when the last turn stopped with an error
 * (`turnError`), else "unread" for the unread dot. One mark in one slot: an errored reply since you
 * looked is new activity too, so the dot is implied. The server sends both only while they apply;
 * the open session never shows either (you're looking at it).
 */
export function rowLeadMark(s: Pick<SessionSummary, "path" | "turnError" | "unread">, selected: string | null): "error" | "unread" | null {
  if (s.path === selected) return null;
  if (s.turnError) return "error";
  return s.unread ? "unread" : null;
}

/** The turn-error mark's tooltip: the fact, then pi's own error message when there is one. */
export function turnErrorTitle(e: NonNullable<SessionSummary["turnError"]>): string {
  return e.message ? `The last turn stopped with an error: ${e.message}` : "The last turn stopped with an error.";
}

/**
 * The row's needs-you mark, or null. Open alignment questions come first: a fact of the file
 * (`align`), not news, so a visit never clears them. Otherwise the server decides the signal kinds
 * (its thresholds, never re-derived here) and sends `signals` only while the mark should show;
 * `seenAt ≥ at` is checked again because it is the rule. This tab adds what it knows sooner than
 * the last list: the open session never shows a mark (you're looking at it), and neither does one
 * this tab is running a turn in. The session's own kinds win a tie with its subagents'.
 */
export function rowNeedsYou(
  s: Pick<SessionSummary, "path" | "signals" | "workerSignals" | "seenAt" | "align">,
  opts: { selected: string | null; busy: boolean; stalled?: boolean },
): NeedsYouMark | null {
  if (s.path === opts.selected || opts.busy) return null;
  if (s.align && s.align.openQuestions > 0) return { kind: "questions", worker: false, align: s.align, source: "code" };
  return signalMark(s, !!opts.stalled);
}

/**
 * The needs-you kind a sidebar row's lead mark shows (design G): rowNeedsYou's rule with open questions left out,
 * since the row's sigil counts those. So a session with open questions whose last reply also asks shows the ask.
 * The Agents board keeps rowNeedsYou, questions first.
 */
export function rowLeadNeedsYou(
  s: Pick<SessionSummary, "path" | "signals" | "workerSignals" | "seenAt">,
  opts: { selected: string | null; busy: boolean; stalled?: boolean },
): NeedsYouMark | null {
  if (s.path === opts.selected || opts.busy) return null;
  return signalMark(s, !!opts.stalled);
}

/** The server's kinds, a quiet team, and a subagent's: the first that holds, by SIGNAL_PRECEDENCE. */
function signalMark(s: Pick<SessionSummary, "signals" | "workerSignals" | "seenAt">, stalled: boolean): NeedsYouMark | null {
  // A reply that asks stays until the user answers; the other kinds are news, gone once seen.
  const seen = !!s.signals && s.seenAt !== undefined && s.seenAt >= s.signals.at;
  const own = s.signals ? (seen ? s.signals.kinds.filter((k) => k === "asks-you") : s.signals.kinds) : [];
  const w = s.workerSignals;
  const workers: SignalKind[] = w && w.stuck > 0 ? ["looping"] : [];
  for (const kind of SIGNAL_PRECEDENCE) {
    if (kind === "questions") continue;
    if (kind === "team-stalled") {
      if (stalled) return { kind, worker: false, source: "code" };
      continue;
    }
    if (own.includes(kind) && s.signals) {
      const askKind = kind === "asks-you" ? s.signals.card?.askKind : undefined;
      return { kind, worker: false, ...(askKind ? { askKind } : {}), source: { provider: s.signals.provider, ...(s.signals.model ? { model: s.signals.model } : {}) } };
    }
    if (workers.includes(kind)) return { kind, worker: true };
  }
  return null;
}

/** A sidebar row's one lead mark before its title, the first that holds: the last turn failed, open in a TUI, what it
    needs from you (never open questions: the sigil counts those), new activity. Replying and subagents working are
    not lead marks: the row's left column shows them (rowActivity). */
export type RowLead =
  | { kind: "error"; error: NonNullable<SessionSummary["turnError"]> }
  | { kind: "tui" }
  | { kind: "needs"; mark: NeedsYouMark }
  | { kind: "unread" };

/**
 * The row's lead mark, or null. Each keeps its own rule for the open session: the error and the unread dot and a
 * needs-you kind never show on it (you are looking at it), TUI does (it is what it is doing). `busy` is the row's own
 * reading (this tab's run wins over the list): a needs-you kind never shows while this tab runs a turn there.
 */
export function rowLead(
  s: Pick<SessionSummary, "path" | "turnError" | "unread" | "live" | "signals" | "workerSignals" | "seenAt">,
  opts: { selected: string | null; busy: boolean; stalled?: boolean },
): RowLead | null {
  const lead = rowLeadMark(s, opts.selected);
  if (lead === "error" && s.turnError) return { kind: "error", error: s.turnError };
  if (s.live) return { kind: "tui" };
  const mark = rowLeadNeedsYou(s, opts);
  if (mark) return { kind: "needs", mark };
  return lead === "unread" ? { kind: "unread" } : null;
}

/** The figure the left column shows for this many subagents: the number, capped so two digits fit its 24px. */
export const ROW_ACTIVITY_CAP = 99;

/**
 * A sidebar row's left column: the replying dot, the number of subagents working, both (the dot over the number),
 * or null (nothing drawn). Only one thing pulses: the dot, or the number when there is no dot. It shows on the open
 * row too (it is what the chat is doing). `busy` and `working` are the row's own readings (this tab's run wins over
 * the list; workers.ts sessionWorking).
 */
export function rowActivity(busy: boolean, working: number): { dot: boolean; count: string | null; pulse: "dot" | "count" } | null {
  const n = working > 0 ? Math.floor(working) : 0;
  if (!busy && n === 0) return null;
  const count = n === 0 ? null : n > ROW_ACTIVITY_CAP ? `${ROW_ACTIVITY_CAP}+` : String(n);
  return { dot: busy, count, pulse: busy ? "dot" : "count" };
}

/** The sessions waiting on a team gone quiet: the digest's team-stalled items, by path. A quiet
    row mark only, never Needs you. */
export const stalledPaths = (digest: Pick<AttentionDigest, "items"> | undefined): Set<string> =>
  new Set((digest?.items ?? []).filter((i) => i.kind === "team-stalled" && i.path).map((i) => i.path));

/** The mark's glyph and class (src/design/base.css, "DECISIONS"): the shape differs per kind, so hue isn't alone. */
export const SIGNAL_ICON = { questions: "chat", "asks-you": "chat", "team-stalled": "clock", unverified: "check", looping: "refresh" } as const satisfies Record<NeedsYouKind, string>;
export const SIGNAL_CLASS: Record<NeedsYouKind, string> = {
  questions: "session-signal session-signal-questions",
  "asks-you": "session-signal session-signal-asks",
  "team-stalled": "session-signal session-signal-stalled",
  unverified: "session-signal session-signal-unverified",
  looping: "session-signal session-signal-looping",
};

const questionsText = (n: number) => `${n} open question${n === 1 ? "" : "s"}`;

/** The mark's hidden words, read as part of the row's name (trailing space: the title follows). */
export function signalWords(m: NeedsYouMark): string {
  if (m.kind === "questions") return `${questionsText(m.align?.openQuestions ?? 0)}. `;
  if (m.kind === "asks-you") return "Asks you something. ";
  if (m.kind === "unverified") return "Done, not checked. ";
  if (m.kind === "team-stalled") return "Waiting on a quiet team. ";
  if (m.worker) return "A subagent may be stuck. ";
  return "May be looping. ";
}

/** An ask's sentence by its kind; a kind that isn't waiting (or none) keeps the plain sentence. */
const ASK_TITLE: Partial<Record<AskKind, string>> = {
  "choose-between-options": "The last reply waits on your decision.",
  "approve-risky-action": "The last reply waits on your approval.",
  "restart-or-merge-go": "The last reply waits on your approval.",
  "needs-info": "The last reply waits on information from you.",
};

/** The word an ask's kind gives a waiting state: "decision", "approval", "info"; null when unknown. */
export function askKindWord(kind: AskKind | undefined): "decision" | "approval" | "info" | null {
  if (kind === "choose-between-options") return "decision";
  if (kind === "approve-risky-action" || kind === "restart-or-merge-go") return "approval";
  if (kind === "needs-info") return "info";
  return null;
}

/** The mark's tooltip: the same fact, one sentence. Open questions name their alignment when one asks. */
export function signalTitle(m: NeedsYouMark): string {
  if (m.kind === "questions") {
    const a = m.align;
    if (!a) return "Open questions";
    return a.questionDocs === 1 && a.lead ? `${questionsText(a.openQuestions)} in ${a.lead.id} ${a.lead.title}` : `${questionsText(a.openQuestions)} in ${a.questionDocs} alignments`;
  }
  if (m.kind === "asks-you") return ASK_TITLE[m.askKind ?? "none"] ?? "The last reply asks you something.";
  if (m.kind === "unverified") return "The last reply says it's done, but names something it didn't run or check.";
  if (m.kind === "team-stalled") return "Waiting on subagents that have gone quiet.";
  if (m.worker) return "A subagent looks stuck.";
  return "The last turn looks like it went in circles.";
}

/** The mark's tooltip with its source: "The last reply asks you something. Guessed by Jev." */
export function signalTooltip(m: NeedsYouMark): string {
  const src = signalSource(m);
  const title = signalTitle(m);
  if (!src) return title;
  return /[.!?]$/.test(title) ? `${title} ${src}` : `${title}. ${src}`;
}

/** What the session search matches in a row's tags: the user's own tags only (automatic topics are
    retired, §app.decisions/session-tags; one an older server sends is never matched). */
export function tagSearchText(tags: SessionTags | undefined): string {
  return (tags?.user ?? []).join(" ");
}

// ---- The live feed's overlay ---------------------------------------------------------------------

/** The overlaid fields, one session's worth. */
type Marks = Pick<SessionSummary, "signals" | "workerSignals" | "tags" | "turnError">;
const MARK_FIELDS = ["signals", "workerSignals", "tags", "turnError"] as const;

/**
 * What the feed has said, keyed by session path. `complete` is true once a full snapshot arrived on
 * this connection: then a path the feed never named has no marks at all, whatever the last list
 * said. Before that (connecting, or down) the overlay holds nothing and the list is the truth.
 */
export interface MarksOverlay {
  complete: boolean;
  byPath: ReadonlyMap<string, Marks>;
}

export const EMPTY_OVERLAY: MarksOverlay = { complete: false, byPath: new Map() };

/** Folds one `marks` message in: `full` replaces everything; a delta sets a field, `null` clears it, absence keeps it. */
export function applyMarks(overlay: MarksOverlay, msg: { full?: true; sessions: SessionMarks[] }): MarksOverlay {
  const byPath = new Map(msg.full ? [] : overlay.byPath);
  for (const m of msg.sessions) {
    const next: Record<string, unknown> = { ...(byPath.get(m.path) ?? {}) };
    for (const k of MARK_FIELDS) {
      if (m[k] === null) delete next[k];
      else if (m[k] !== undefined) next[k] = m[k];
    }
    byPath.set(m.path, next as Marks);
  }
  return { complete: overlay.complete || !!msg.full, byPath };
}

/**
 * The row as the feed has it: the list's summary with the overlay's marks in place of its own. Rows
 * the feed doesn't speak for keep the list's fields — every row until the first full snapshot, and
 * always a peer's row (`foreign`: the feed is this host's). An untouched row comes back as the same
 * object; a caller keeps identity across feed messages with `reuseUnchanged`.
 */
export function overlaid(s: SessionSummary, overlay: MarksOverlay, foreign = false): SessionSummary {
  if (foreign || !overlay.complete) return s;
  const m = overlay.byPath.get(s.path);
  if (MARK_FIELDS.every((k) => JSON.stringify(m?.[k]) === JSON.stringify(s[k]))) return s;
  const out: SessionSummary = { ...s };
  for (const k of MARK_FIELDS) {
    const v = m?.[k];
    if (v === undefined) delete out[k];
    else Object.assign(out, { [k]: v });
  }
  return out;
}

// ---- List nudges -------------------------------------------------------------------------------

/** The least time between two list re-reads the feed asks for. */
export const LIST_NUDGE_GAP_MS = 1000;

export interface NudgeTimers {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/**
 * The feed's `list_changed` nudges, turned into list re-reads: the first runs at once, and any that
 * arrive within `gapMs` of the last run fold into ONE trailing run, `gapMs` after it. A burst (a TUI
 * starting, its first turn, a busy flip) costs two reads, not one per message, and the last nudge of
 * a burst is always followed by a read, so the list never stops short of the change that caused it.
 */
export function createNudgeThrottle(run: () => void, gapMs = LIST_NUDGE_GAP_MS, timers: NudgeTimers = globalTimers) {
  let last = -Infinity;
  let pending: unknown = null;
  const fire = () => {
    pending = null;
    last = timers.now();
    run();
  };
  return {
    nudge() {
      if (pending !== null) return;
      const wait = last + gapMs - timers.now();
      if (wait <= 0) fire();
      else pending = timers.setTimeout(fire, wait);
    },
    cancel() {
      if (pending !== null) timers.clearTimeout(pending);
      pending = null;
    },
  };
}

const globalTimers: NudgeTimers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};
