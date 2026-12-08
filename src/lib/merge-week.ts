/**
 * The Merge Queue tab's week (§app.merge-queue/health, §design.copy-deck/merge-queue): the readout's words, from the
 * queue's counted history (shared/merge-digest.ts), never counted here. Pure.
 */
import type { MergeDecisionKind, SentBackFor } from "../../shared/merge-queue";
import { hoursWords, type MergeDigest, periodWords, type RepeatCause, spanWords, WAIT_KINDS, type WaitKind } from "../../shared/merge-digest";

export const WEEK_DAYS = 7;

const DECISION_WORDS: Record<MergeDecisionKind, string> = {
  "behaviour-differs": "the branch and the target wanted different behaviour",
  "needs-you": "a question for you",
  unattributed: "it couldn't tell whose failure",
  "out-of-tries": "out of tries",
  "fix-ok": "a fix that needed your OK",
  "drafts-changed": "spec drafts changed",
  "private-names": "private names found",
};
const SENT_WORDS: Record<SentBackFor, string> = { drafts: "spec drafts", checks: "a failing check", conflict: "a conflict", user: "your Send Back", host: "the host", review: "the review", names: "private names" };
const VERDICT_WORDS: Record<string, string> = { conflict: "a conflict", failed: "a failing check", waiting: "a decision", machine: "a machine failure" };

/** What came before an extra Land, in words. */
export function causeWords(after: RepeatCause, detail: string | undefined, landed: boolean): string {
  const kind = detail as MergeDecisionKind & SentBackFor;
  switch (after) {
    case "decision":
      return `a decision you answered Land${detail ? ` (${DECISION_WORDS[kind] ?? detail})` : ""}`;
    case "removed": {
      const why = detail ? (DECISION_WORDS[kind] ?? SENT_WORDS[kind] ?? VERDICT_WORDS[detail] ?? detail) : "";
      return `removed${why ? ` after ${why}` : ""}, then ${landed ? "landed again" : "Land again"}`;
    }
    case "sent-back":
      return `sent back${detail ? ` (${SENT_WORDS[kind] ?? detail})` : ""}`;
    default:
      return "Land pressed again while it waited";
  }
}

export const decisionWords = (k: MergeDecisionKind): string => DECISION_WORDS[k] ?? k;

export const WAIT_WORDS: Record<WaitKind, string> = { line: "In line", checks: "Checks running", thread: "The merge thread", chat: "Its chat", you: "You", out: "Out of the queue" };

export interface WeekFigures {
  heading: string;
  /** null: nothing landed ("Nothing landed in the last 7 days."). */
  empty: string | null;
  landed: string;
  repeat: string;
  landTime: string | null;
  waited: string;
  /** What each landing waited on, those it happened in: "In line · typically 4 min, longest 2 h (feat/x)". */
  waits: { kind: WaitKind; line: string }[];
}

/** The week's figures in words (the copy deck's row "The week"). */
export function weekFigures(d: MergeDigest): WeekFigures {
  const heading = periodWords(d, WEEK_DAYS);
  const lt = d.landTime;
  return {
    heading,
    empty: d.landed.branches ? null : `Nothing landed in the last ${WEEK_DAYS} days.`,
    landed: `${d.landed.branches} ${d.landed.branches === 1 ? "branch" : "branches"} landed`,
    repeat: `${d.repeatLands.branches} needed more than one Land`,
    landTime: lt.typicalMs === null ? null : `Land to landed: typically ${spanWords(lt.typicalMs)}${lt.longest ? `, longest ${spanWords(lt.longest.ms)} (${lt.longest.branch})` : ""}`,
    waited: `Cards waited on you ${hoursWords(d.waitedOnYou.totalMs)}`,
    waits: WAIT_KINDS.flatMap((k) => {
      const w = lt.byWait[k];
      if (!w.landings || w.typicalMs === null) return [];
      return [{ kind: k, line: `${WAIT_WORDS[k]} · typically ${spanWords(w.typicalMs)}${w.longest ? `, longest ${spanWords(w.longest.ms)} (${w.longest.branch})` : ""}` }];
    }),
  };
}
