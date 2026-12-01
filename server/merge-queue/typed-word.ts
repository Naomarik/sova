import type { HEntry } from "../../shared/harness";
import { newestUserMessage, type RequestVia, SENT_MARKERS, typedGoAhead } from "../../pi-config/extensions/worktrees/landing.ts";
import { isWithin } from "../../pi-config/extensions/worktrees/state.ts";
import { stateView } from "../harness/state-view";
import { WORKTREES } from "../harness/state-kinds";

/**
 * Whether a chat's saved conversation shows the user typed the go-ahead a `landing.json` record claims (pure, over
 * neutral HEntries of the chat's active branch, root first). A record is only a claim: the queue counts it when the
 * step it names is in the conversation (the `worktree` tool's own result for that branch and commit, not an error) and
 * the user's newest message before that step is their own typed word, read by the very rules the tool applied
 * (landing.ts `newestUserMessage`, `typedGoAhead`). The flags it lands with are the message's, never the record's.
 *
 * One rule per KIND of recorded step (how to find it, which typed rule applies): `land` today; another kind plugs in
 * beside it, and the stores that keep steps pending or used (ingest.ts) don't know kinds apart.
 */

export type StepKind = "land";

/** What the user's words asked for. */
export interface TypedWord {
  withoutSpecs: boolean;
  withoutReview: boolean;
  via?: RequestVia;
}

/** The record's claim: a branch at one commit. */
export interface StepClaim {
  branch: string;
  commit: string;
}

export interface KindRule {
  /** The newest recorded step on the branch for `claim`: its index in the history, -1 when there is none. */
  findStep(history: readonly HEntry[], claim: StepClaim): number;
  /** The user's words as this kind's go-ahead, null when they aren't one. */
  typed(text: string): TypedWord | null;
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export const STEP_KINDS: Readonly<Record<StepKind, KindRule>> = {
  land: {
    findStep(history, claim) {
      for (let i = history.length - 1; i >= 0; i--) {
        const h = history[i]!;
        if (h.kind !== "tool-result" || h.tool !== "worktree" || h.isError === true || !isRec(h.details)) continue;
        const landing = h.details.landing;
        if (isRec(landing) && landing.branch === claim.branch && landing.commit === claim.commit) return i;
      }
      return -1;
    },
    typed: (text) => typedGoAhead(text),
  },
};

/** A step the queue took, once: its kind, the claim and the user message it rests on (the entry's id). */
export interface UsedStep {
  kind: StepKind;
  branch: string;
  commit: string;
  message: string;
}

export type StepVerdict =
  | { ok: true; step: UsedStep; word: TypedWord }
  /** No such step in the conversation (yet: the tool's result is written after its record). */
  | { ok: false; why: "no result" }
  | { ok: false; why: "not typed" }
  | { ok: false; why: "sent"; sentBy: string };

/** A neutral entry as landing.ts reads pi's entries: a user message (its blocks as content) or a sent marker; null for
 *  anything else, which it passes over. */
function landingEntryOf(h: HEntry): Record<string, unknown> | null {
  if (h.kind === "user") return { type: "message", id: h.id, message: { role: "user", content: h.blocks } };
  if (h.kind === "state" && Object.hasOwn(SENT_MARKERS, h.key)) return { type: "custom", customType: h.key, data: h.data };
  return null;
}

/** landing.ts `newestUserMessage` over neutral entries (a branch, root first): the same text and sender the tool reads
 *  from pi's own entries. */
export const newestUserMessageIn = (history: readonly HEntry[]): { text: string; sentBy?: string } => newestUserMessage(history.map(landingEntryOf));

/**
 * The verdict for one claim of one kind. The user message is the newest before the step on its own branch (a later
 * message changes nothing); a sent marker naming it counts wherever it was written after it, before or after the step.
 */
export function verifyStep(kind: StepKind, history: readonly HEntry[], claim: StepClaim): StepVerdict {
  const rule = STEP_KINDS[kind];
  const at = rule.findStep(history, claim);
  if (at < 0) return { ok: false, why: "no result" };
  let msg = -1;
  for (let i = at - 1; i >= 0; i--)
    if (history[i]!.kind === "user") {
      msg = i;
      break;
    }
  const user = msg >= 0 ? history[msg]! : null;
  if (!user || typeof user.id !== "string") return { ok: false, why: "not typed" };
  // Up to the step as the tool saw it, then what came after it, less any later message (only its markers matter).
  const seen = [...history.slice(0, at + 1), ...history.slice(at + 1).filter((h) => h.kind !== "user")];
  const newest = newestUserMessageIn(seen);
  if (newest.sentBy) return { ok: false, why: "sent", sentBy: newest.sentBy };
  const word = rule.typed(newest.text);
  if (!word) return { ok: false, why: "not typed" };
  return { ok: true, step: { kind, branch: claim.branch, commit: claim.commit, message: user.id }, word: { withoutSpecs: word.withoutSpecs, withoutReview: word.withoutReview, ...(word.via ? { via: word.via } : {}) } };
}

/**
 * Whether a chat works on the branch whose worktree is `worktree` (canonical paths): its folder is that worktree or
 * inside it, or its newest tracked set lists that worktree (created or attached, whatever its status now).
 */
export function worksOnBranch(a: { cwd: string | undefined; history: readonly HEntry[]; worktree: string }): boolean {
  if (a.cwd && isWithin(a.cwd, a.worktree)) return true;
  const set = stateView(a.history).latest(WORKTREES)?.data;
  return !!set?.trees.some((t) => t.path === a.worktree);
}
