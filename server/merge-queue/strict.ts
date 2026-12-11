import { ENTRY_OPEN, type MergeEntry, type MergeEntryState } from "../../shared/merge-queue";

/**
 * Strict order (§app.merge-queue/run): an approval marked strict holds every approval made after it, from its approval
 * until it lands or is removed, whatever it waits for meanwhile. Which approval came first is its rank, given once
 * at the approval (never moved by a send-back or a requeue; only the chat's own reorder permutes ranks among its own
 * waiting entries). Pure: the queue, its view and the tests read the same rule.
 */

type Ranked = Pick<MergeEntry, "id" | "branch" | "state" | "approval" | "release"> & { seq?: number };

/** An approval's rank; an entry approved before ranks existed counts as approved before every ranked one. */
export const rankOf = (e: Pick<MergeEntry, "approval">): number => e.approval?.rank ?? 0;

export const isStrict = (e: Pick<MergeEntry, "approval" | "release">): boolean => e.approval?.order === "strict" && !e.release;

/** The states a strict entry holds the line from while it is out of it (its chat fixing, the thread or the user
 *  deciding, a failed dry run, waiting for a fix before joining): every open state but in line. */
export const HOLDING_STATES: readonly MergeEntryState[] = ENTRY_OPEN.filter((s) => s !== "queued" && s !== "checking");

/** The lowest rank among open strict entries (in line or out of it): nothing ranked after it may start. */
export function strictBarrier(entries: readonly Ranked[]): number {
  let min = Infinity;
  for (const e of entries) if (isStrict(e) && ENTRY_OPEN.includes(e.state)) min = Math.min(min, rankOf(e));
  return min;
}

/** May this queued entry start, as far as strict order goes (a release's always may). */
export const mayStart = (e: Ranked, barrier: number): boolean => !!e.release || rankOf(e) <= barrier;

/**
 * The landing order as the queue will start them (startNextRun's rule, simulated), which the cards, the worktrees box
 * and the waiting words read: checking first; then, again and again, the first queued entry (line order) strict order
 * lets start, else the earliest-approved strict entry out of line (it runs first once back). `heldBy`: each queued
 * entry placed after such a holder, held behind it (no eta: it starts once that one lands or is removed); `holding`:
 * how many queued entries each holder holds; `held`: the first holder holding any, and those it holds.
 */
export function strictPlan<T extends Ranked>(entries: readonly T[]): { order: T[]; heldBy: Map<string, T>; holding: Map<string, number>; held: { holder: T; waiting: T[] } | null } {
  const pending = entries.filter((e) => e.state === "queued").sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const holders = entries.filter((s) => isStrict(s) && HOLDING_STATES.includes(s.state)).sort((a, b) => rankOf(a) - rankOf(b));
  const order: T[] = entries.filter((e) => e.state === "checking");
  const heldBy = new Map<string, T>();
  const holding = new Map<string, number>();
  const placed: T[] = [];
  let held: { holder: T; waiting: T[] } | null = null;
  while (pending.length || holders.length) {
    const barrier = strictBarrier([...pending, ...holders]);
    const i = pending.findIndex((e) => mayStart(e, barrier));
    if (i >= 0) {
      const e = pending.splice(i, 1)[0]!;
      order.push(e);
      if (placed.length && !e.release) {
        heldBy.set(e.id, placed[0]!);
        for (const h of placed) holding.set(h.id, (holding.get(h.id) ?? 0) + 1);
        held?.waiting.push(e);
      }
      continue;
    }
    if (!holders.length) {
      order.push(...pending.splice(0));
      break;
    }
    const h = holders.shift()!;
    order.push(h);
    placed.push(h);
    held ??= { holder: h, waiting: [] };
  }
  if (held && !held.waiting.length) held = null;
  return { order, heldBy, holding, held };
}

/** The out-of-line strict entry a queued entry is held behind (strictPlan's); null when none. */
export function holderOf<T extends Ranked>(entries: readonly T[], e: T): T | null {
  return strictPlan(entries).heldBy.get(e.id) ?? null;
}

/** The hold the view shows (strictPlan's `held`). Null: nothing is held. */
export function heldLine<T extends Ranked>(entries: readonly T[]): { holder: T; waiting: T[] } | null {
  return strictPlan(entries).held;
}

/** The landing order (strictPlan's). */
export function landOrder<T extends Ranked>(entries: readonly T[]): T[] {
  return strictPlan(entries).order;
}

/** What an out-of-line strict entry waits for, in words ("back with its chat · try 1 of 3 · Integration failed"). */
export function waitsForWords(e: Pick<MergeEntry, "state" | "standing" | "reason" | "tries" | "decision">): string {
  const why = (e.reason ?? "").split("\n")[0]!.slice(0, 160);
  const tail = (s: string) => (why ? `${s} · ${why}` : s);
  const s = e.standing;
  switch (e.state) {
    case "with-chat":
      if (s?.phase === "with-chat") return tail(`back with its chat · try ${s.try} of ${s.of}`);
      if (s?.phase === "waiting-thread") return "its fix waits for the merge thread's check";
      if (s?.phase === "waiting-run") return "its fix waits for its run to end";
      if (s?.phase === "paused") return "paused: you stopped its chat";
      return tail("waiting for a fix before it joins");
    case "conflict":
      return "the merge thread is judging a conflict";
    case "needs-user":
      return `waiting for your decision${e.decision?.question ? ` · ${e.decision.question.split("\n")[0]!.slice(0, 160)}` : ""}`;
    case "behaviour-differs":
      return "waiting for your decision: it behaves differently";
    case "review-flagged":
      return "waiting for your look at its review";
    case "unattributed":
      return "can't tell whose failure: waiting for a ruling";
    case "drafts-changed":
      return "its spec drafts changed: waiting for your Land";
    default:
      return tail("out of line");
  }
}

/**
 * The chat's reorder (a8): the listed entries, all its own and waiting, take the slots (line place and approval rank)
 * they already hold among themselves, in the new order. Answers the new (seq, rank) for each id; nothing else moves.
 */
export function permuteSlots<T extends { id: string; seq: number; approval: { rank?: number } }>(now: readonly T[], next: readonly T[]): Map<string, { seq: number; rank: number }> {
  const seqs = now.map((e) => e.seq).sort((a, b) => a - b);
  const ranks = now.map((e) => e.approval.rank ?? 0).sort((a, b) => a - b);
  const out = new Map<string, { seq: number; rank: number }>();
  next.forEach((e, i) => out.set(e.id, { seq: seqs[i]!, rank: ranks[i]! }));
  return out;
}
