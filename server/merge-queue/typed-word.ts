import type { HEntry } from "../../shared/harness";
import { landingSetOf, type LandOrder, newestUserMessage, reorderOf, type RequestVia, sameSet, SENT_MARKERS, type SetBranch, typedGoAhead, userOrder } from "../../pi-config/extensions/worktrees/landing.ts";
import { isWithin } from "../../pi-config/extensions/worktrees/state.ts";
import { stateView } from "../harness/state-view";
import { WORKTREES } from "../harness/state-kinds";

/**
 * Whether a chat's saved conversation shows the user typed the go-ahead a `landing.json` record claims (pure, over
 * neutral HEntries of the chat's active branch, root first). A record is only a claim: the queue counts it when the
 * step it names is in the conversation (the `worktree` tool's own result for that branch and commit, not an error) and
 * the user's newest message before that step is their own typed word, read by the very rules the tool applied
 * (landing.ts `newestUserMessage`, `typedGoAhead`). The flags it lands with are the message's, never the record's.
 * A go-ahead may cover several branches: the record names the set, and the step is the result naming exactly that set
 * (each branch at its commit). Its landing order and its order (in order / any order) are the one thing taken from the
 * chat's own action, from that result, never from the record; the user's words override both (landing.ts `userOrder`).
 * A result of the older single-branch shape still counts, as a set of one.
 *
 * A reorder (the chat's own `worktree reorder`) needs no user word: its step is the result with the record's id and
 * set, and the new order and its order come from that result alone.
 *
 * One rule per KIND of recorded step (how to find it, which typed rule applies): `land` today; another kind plugs in
 * beside it, and the stores that keep steps pending or used (ingest.ts) don't know kinds apart.
 */

export type StepKind = "land" | "reorder";

/** What the user's words asked for. */
export interface TypedWord {
  withoutSpecs: boolean;
  withoutReview: boolean;
  via?: RequestVia;
}

/** The record's claim: a branch at one commit; a set of them (the 1st being `branch`); a reorder's id. */
export interface StepClaim {
  branch: string;
  commit: string;
  set?: readonly SetBranch[];
  id?: string;
}

/** The landing a verified go-ahead asks for: its branches in landing order (1st first), and its order (undefined: let
 *  others pass). Taken from the tool's result, then the user's words over it. */
export interface TypedLanding {
  set: SetBranch[];
  order?: LandOrder;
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
      const want = claim.set ?? [claim];
      return findResult(history, (d) => {
        const got = landingSetOf(d.landing);
        return !!got && sameSet(got.set, want);
      });
    },
    typed: (text) => typedGoAhead(text),
  },
  reorder: {
    findStep(history, claim) {
      return findResult(history, (d) => {
        const got = reorderOf(d.reorder);
        return !!got && got.id === claim.id && !!claim.set && sameSet(got.set, claim.set);
      });
    },
    // A reorder is the chat's own: no user word is asked of it.
    typed: () => null,
  },
};

/** The newest `worktree` result on the branch, not an error, whose details `match`: its index, -1 when none. */
function findResult(history: readonly HEntry[], match: (details: Record<string, unknown>) => boolean): number {
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i]!;
    if (h.kind !== "tool-result" || h.tool !== "worktree" || h.isError === true || !isRec(h.details)) continue;
    if (match(h.details)) return i;
  }
  return -1;
}

/** A step the queue took, once: its kind, the claim and the user message it rests on (the entry's id). */
export interface UsedStep {
  kind: StepKind;
  branch: string;
  commit: string;
  message: string;
}

export type StepVerdict =
  /** `steps`: one per branch of a set (the 1st is `step`); `landing`: a set's order, or an order the words said. */
  | { ok: true; step: UsedStep; word: TypedWord; steps?: UsedStep[]; landing?: TypedLanding }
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
  const step: UsedStep = { kind, branch: claim.branch, commit: claim.commit, message: user.id };
  const flags: TypedWord = { withoutSpecs: word.withoutSpecs, withoutReview: word.withoutReview, ...(word.via ? { via: word.via } : {}) };
  // The order and the landing order: the chat's, from its result (never the record's), then the user's words over it.
  const found = history[at]!;
  const result = landingSetOf(found.kind === "tool-result" && isRec(found.details) ? found.details.landing : null) ?? { set: [{ branch: claim.branch, commit: claim.commit }] };
  const { branches, order } = userOrder(result.set, result.order, typedGoAhead(newest.text) ?? {});
  if (branches.length === 1 && !order) return { ok: true, step, word: flags };
  const steps: UsedStep[] = branches.map((b) => ({ kind, branch: b.branch, commit: b.commit, message: step.message }));
  return { ok: true, step: steps.find((s) => s.branch === claim.branch) ?? step, word: flags, ...(branches.length > 1 ? { steps } : {}), landing: { set: branches, ...(order ? { order } : {}) } };
}

export type ReorderVerdict = { ok: true; step: UsedStep; reorder: TypedLanding } | { ok: false; why: "no result" | "one branch" };

/**
 * A chat's reorder (`worktree reorder`): its result with the record's id naming the same branches, on the chat's active
 * branch. The new order and its order are the result's. Switching the order needs two branches or more (the chat alone
 * never makes one branch strict: that is the user's word). The step is the result itself (its entry's id), taken once.
 */
export function verifyReorder(history: readonly HEntry[], claim: StepClaim): ReorderVerdict {
  if (!claim.id || !claim.set) return { ok: false, why: "no result" };
  const at = STEP_KINDS.reorder.findStep(history, claim);
  const h = at >= 0 ? history[at]! : null;
  if (!h || typeof h.id !== "string" || h.kind !== "tool-result" || !isRec(h.details)) return { ok: false, why: "no result" };
  const r = reorderOf(h.details.reorder)!;
  if (r.set.length < 2) return { ok: false, why: "one branch" };
  return { ok: true, step: { kind: "reorder", branch: r.set[0]!.branch, commit: r.set[0]!.commit, message: h.id }, reorder: { set: r.set, ...(r.order ? { order: r.order } : {}) } };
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
