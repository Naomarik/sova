/**
 * The merge queue's counted summary over a period (merge.history, the Merge Queue tab's weekly readout, the Setup
 * chat's one line of landing health): types and the health line, pure. The counting itself is
 * server/merge-queue/digest.ts, over the queue's event memory and history; every reader reads that one count, so the
 * numbers never disagree between them. Every number names the branches, entries and runs behind it; every list is
 * capped, with how many it left out.
 */
import type { Blame, MergeDecisionKind, PauseKind, RestartCause, SentBackFor } from "./merge-queue";

/** A list capped at DIGEST_CAP rows; `more`: how many rows it left out. */
export interface Capped<T> {
  items: T[];
  more: number;
}
export const DIGEST_CAP = 20;
/** The default period, in days, ending now. */
export const DIGEST_DAYS = 30;

/** What came just before a Land that wasn't a branch's first in its landing: a decision answered with Land (`detail`
 *  its kind), the entry removed from the queue (`detail` what came before the removal), a send-back (`detail` its
 *  cause), or something else (a Land while the earlier one still stood; `detail` the event). */
export type RepeatCause = "decision" | "removed" | "sent-back" | "other";
export const REPEAT_CAUSES: readonly RepeatCause[] = ["decision", "removed", "sent-back", "other"];

/** How a conflict ended: the merge thread resolved it (no behaviour changed), the branch's chat fixed it, it was sent
 *  back and not answered before the entry moved on, the user decided (behaviour differs), it was removed from the
 *  queue, it ran out of tries, or it is still open. */
export type ConflictEnd = "thread-resolved" | "chat-fixed" | "sent-back" | "user-decided" | "removed" | "out-of-tries" | "open";
export const CONFLICT_ENDS: readonly ConflictEnd[] = ["thread-resolved", "chat-fixed", "sent-back", "user-decided", "removed", "out-of-tries", "open"];

/** What a landing waited on between its first Land and landed: its turn in line, its checks running, the merge thread
 *  (a ruling, a fix to check), the branch's chat (a send-back to answer), the user (a decision), or out of the queue
 *  (removed, before the next Land). */
export type WaitKind = "line" | "checks" | "thread" | "chat" | "you" | "out";
export const WAIT_KINDS: readonly WaitKind[] = ["line", "checks", "thread", "chat", "you", "out"];

/** Who a failing test is blamed on (the run's blame), or `unclear` (can't tell whose: the user decided). */
export type FailureBlame = Blame | "unclear";

export interface DigestRef {
  branch: string;
  entry: string;
  run?: string;
  at: string;
}
export interface DigestLongest {
  branch: string;
  entry: string;
  ms: number;
}

export interface MergeDigest {
  since: string;
  until: string;
  /** The event memory's first event: nothing before it is counted (a period that starts earlier counts from here). */
  eventsFrom?: string;
  /** Branches that landed in the period (each once; `landings` counts a branch landing twice twice), release commits
   *  apart. */
  landed: { branches: number; landings: number; releases: number; list: Capped<DigestRef & { sha: string }> };
  /** Landings (and Lands still open at the end) that took more than one Land: the user's Land, their typed "land it",
   *  or a decision answered Land. A branch's Lands since its previous landing count together. */
  repeatLands: {
    branches: number;
    /** Of those, how many hadn't landed by the period's end (their Lands still wait). */
    waiting: number;
    /** Lands beyond the first. */
    extra: number;
    byCause: Record<RepeatCause, number>;
    list: Capped<{ branch: string; lands: number; landed: boolean; extra: { entry: string; at: string; seq: number; after: RepeatCause; detail?: string }[] }>;
  };
  /** Each conflict (a run that conflicted): its files and how it ended. */
  conflicts: {
    runs: number;
    byEnd: Record<ConflictEnd, number>;
    byFile: Capped<{ file: string; count: number; runs: (DigestRef & { ended: ConflictEnd })[] }>;
    /** Conflict runs whose files are known only from their one-line reason, which lists a few: their other files go
     *  uncounted. */
    partial: number;
  };
  /** Failing tests by whom the run blamed, each with when it was first and last seen in the period. */
  failures: {
    byBlame: Partial<Record<FailureBlame, number>>;
    tests: Capped<{ check: string; file?: string; name?: string; blame: FailureBlame; count: number; firstSeen: string; lastSeen: string; runs: string[]; branches: string[] }>;
    /** Runs in the period whose record is gone (their failures can't be read). */
    runsMissing: number;
    /** The runs' records weren't read (the readout and the health line need no failures): nothing is counted here. */
    unread?: true;
  };
  /** Checks the merge thread added by hand, with its reasons (which name the files that led to them). */
  picks: Capped<{ check: string; count: number; list: (DigestRef & { why: string })[] }>;
  /** Send-backs to the branch's chat, by cause, and how the chat answered. */
  sendBacks: {
    total: number;
    byCause: Partial<Record<SentBackFor, { count: number; fixed: number; needsYou: number; cant: number; unanswered: number }>>;
    list: Capped<DigestRef & { cause: SentBackFor; answer?: "fixed" | "needs-you" | "cant" }>;
  };
  /** From a landing's first Land to landed, and what that time waited on. */
  landTime: {
    count: number;
    typicalMs: number | null;
    longest?: DigestLongest;
    byWait: Record<WaitKind, { landings: number; totalMs: number; typicalMs: number | null; longest?: DigestLongest }>;
  };
  /** Decisions raised in the period and how long each waited for the user (open ones until the period's end). */
  waitedOnYou: { totalMs: number; decisions: number; list: Capped<DigestRef & { kind: MergeDecisionKind; ms: number; open?: true }> };
  pauses: { count: number; byCause: Partial<Record<PauseKind, number>>; list: Capped<{ pause: PauseKind; self: boolean; at: string; ms?: number; run?: string; why: string }> };
  restarts: { count: number; byCause: Partial<Record<RestartCause, number>>; list: Capped<DigestRef & { cause: RestartCause }> };
  /** Each check's typical (median) and slowest passing time, slowest typical first. */
  checks: Capped<{ check: string; runs: number; failed: number; typicalMs: number; slowest: DigestRef & { ms: number } }>;
}

/** The one line of landing health (the Setup chat's opening; the readout's headline numbers). */
export interface MergeHealth {
  days: number;
  landed: number;
  repeatLands: number;
  conflicts: number;
  typicalLandMs: number | null;
  waitedOnYouMs: number;
  line: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Nov 22" (UTC). */
export const dayWords = (iso: string): string => {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}` : iso.slice(0, 10);
};

/** A span in a few characters: "40 s", "24 min", "3.5 h", "122 h" (hours past a day too: waits are read in hours). */
export function spanWords(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return hoursWords(ms);
}

/** Hours, always: "0.4 h", "3.5 h", "122 h" (one decimal under 10). */
export function hoursWords(ms: number): string {
  const h = Math.max(0, ms) / 3_600_000;
  return `${h < 10 ? Math.round(h * 10) / 10 : Math.round(h)} h`;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "3 needed more than one Land", with how many of them still wait: "3 needed more than one Land (1 still waiting)". */
export const repeatWords = (d: Pick<MergeDigest, "repeatLands">): string =>
  `${d.repeatLands.branches} needed more than one Land${d.repeatLands.waiting ? ` (${d.repeatLands.waiting} still waiting)` : ""}`;

/** The period in words: "Last 30 days", "Last 7 days", or "Since Nov 22" when the event memory starts inside it. */
export function periodWords(d: Pick<MergeDigest, "since" | "until" | "eventsFrom">, days: number): string {
  if (d.eventsFrom && d.eventsFrom > d.since) return `Since ${dayWords(d.eventsFrom)}`;
  return `Last ${days} day${days === 1 ? "" : "s"}`;
}

/** The health line from a digest (§design.copy-deck/project-setup, the Setup chat's opening): what landed, how many
 *  needed more than one Land, the typical Land to landed, the hours cards waited on the user. */
export function digestHealth(d: MergeDigest, days: number): MergeHealth {
  const typical = d.landTime.typicalMs;
  const base = { days, landed: d.landed.branches, repeatLands: d.repeatLands.branches, conflicts: d.conflicts.runs, typicalLandMs: typical, waitedOnYouMs: d.waitedOnYou.totalMs };
  const period = periodWords(d, days);
  if (!d.landed.branches) return { ...base, line: `${period}: nothing landed.` };
  const parts = [
    `${period}: ${plural(d.landed.branches, "branch", "branches")} landed`,
    repeatWords(d),
    ...(typical !== null ? [`typical Land to landed ${spanWords(typical)}`] : []),
    `cards waited on you ${hoursWords(d.waitedOnYou.totalMs)}`,
  ];
  return { ...base, line: parts.join(" · ") };
}
