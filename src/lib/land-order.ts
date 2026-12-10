// Land order on screen (strict order in the merge queue): the place each branch lands in, the line held behind a
// strict branch, and a set of branches approved together. The queue derives the facts (`lands`, `holding`, `heldBy`
// on an entry or card, `held` on the view); this file only words and sorts them. Pure: no Solid, no DOM.
import { ordinal } from "../../shared/merge-queue";

/** Where a branch lands, as the queue reads it now: the checking one is 1st, then the line. */
export interface LandPlace {
  place: number;
  /** The branch landing just before it. */
  after?: string;
}

/** The order facts an entry, a card or a worktree row may carry (all optional: an older server sends none). */
export interface LandOrderFacts {
  state: string;
  lands?: LandPlace;
  /** A strict branch out of line: how many branches wait behind it. */
  holding?: number;
  /** Held behind this strict branch: it starts once that one lands or you remove it. */
  heldBy?: string;
  /** The approval's order and set, where the facts carry them (an entry's `approval`, a card's own fields). */
  order?: "strict";
  set?: LandSet;
}

/** A set of branches from one go-ahead: in order (each holds the next) or any order. */
export interface LandSet {
  id: string;
  order: "in-order" | "any";
  place: number;
  size: number;
}

/** The order facts of an entry (order and set on its approval) or of a card or row (on itself). */
export function orderFactsOf(x: LandOrderFacts & { approval?: { order?: "strict"; set?: LandSet } }): LandOrderFacts {
  const order = x.order ?? x.approval?.order;
  const set = x.set ?? x.approval?.set;
  return {
    state: x.state,
    ...(x.lands ? { lands: x.lands } : {}),
    ...(x.holding ? { holding: x.holding } : {}),
    ...(x.heldBy ? { heldBy: x.heldBy } : {}),
    ...(order ? { order } : {}),
    ...(set ? { set } : {}),
  };
}

/** "Lands 2nd · after feat/a"; "Lands 1st" with nothing before it; null with no place (landed, removed, out of line). */
export function landsWords(l: LandPlace | undefined): string | null {
  if (!l || !(l.place > 0)) return null;
  return `Lands ${ordinal(l.place)}${l.after ? ` · after ${l.after}` : ""}`;
}

/** The one ending every strict-order sentence uses (menu item, confirm, card, landing bar): "until it lands or you remove it". */
export const UNTIL_LANDS = "until it lands or you remove it";

/** "starts once feat/a lands or you remove it": a waiting branch's line while the line is held (never an estimate). */
export const heldByWords = (branch: string): string => `starts once ${branch} lands or you remove it`;

/** The Waiting head while the line is holding: "Waiting · 3 · holding for feat/a". */
export const heldWaitingHead = (n: number, branch: string): string => `Waiting · ${n} · holding for ${branch}`;

/** "2 approved after it wait", "1 approved after it waits": the branches a strict branch out of line holds. */
export const approvedAfterWords = (n: number): string => `${n} approved after it ${n === 1 ? "waits" : "wait"}`;

/** "Holding: 2 approved after it wait" on the held branch's rows. */
export const holdingWords = (n: number): string => `Holding: ${approvedAfterWords(n)}`;

/** The held branch's own card in its chat: "Holding: 2 approved after it wait until it lands or you remove it." */
export const holdingCardWords = (n: number): string => `Holding: ${approvedAfterWords(n)} ${UNTIL_LANDS}.`;

/** The order mark: "Strict order" on every strict approval, a set's in it too ("Strict order · In order · 2 of 3"), then
 *  the set ("In order · 2 of 3" / "Any order · 3 together"); null on a plain one. */
export function orderMark(f: Pick<LandOrderFacts, "order" | "set">): string | null {
  const set = f.set && f.set.size > 1 ? f.set : undefined;
  const strict = f.order === "strict" || set?.order === "in-order";
  const parts = [strict ? "Strict order" : null, set ? (set.order === "in-order" ? `In order · ${set.place} of ${set.size}` : `Any order · ${set.size} together`) : null].filter((p): p is string => !!p);
  return parts.length ? parts.join(" · ") : null;
}

/**
 * A row's or card's order line: its place, its order mark, what it holds ("Lands 2nd · after feat/a · Strict order",
 * "Lands 1st · Strict order · Holding: 2 approved after it wait"); null when it has none of them. The checking one says Checking already, and a
 * branch held behind another says so instead of a place it can't count on.
 */
export function orderLine(f: LandOrderFacts | undefined): string | null {
  if (!f || f.state === "landed" || f.state === "cancelled") return null;
  const parts = [
    f.state === "checking" ? null : landsWords(f.lands),
    f.heldBy && f.state === "queued" ? heldByWords(f.heldBy) : null,
    orderMark(f),
    f.holding ? holdingWords(f.holding) : null,
  ].filter((p): p is string => !!p);
  return parts.length ? parts.join(" · ") : null;
}

/** One line for the confirm under a row: which order this Land uses. */
export function orderConfirmLine(strict: boolean, decided?: boolean): string {
  if (decided) return strict ? `It keeps its place, in strict order: nothing approved after it starts ${UNTIL_LANDS}.` : "It keeps its place in line.";
  return strict ? `Strict order: nothing approved after it starts ${UNTIL_LANDS}.` : "If it needs a fix, the branches behind it go first.";
}

/** The toast after Remove from Queue on the held branch: which branch starts next, when one does. */
export function heldRemovedWords(branch: string, next: string | undefined): string {
  return next ? `Removed ${branch} from the merge queue. ${next} starts next.` : `Removed ${branch} from the merge queue.`;
}

/**
 * A row's rank in land order: the checking one first (0), then the held branch (it runs first once back), then each
 * place in line; null for rows outside the line (they keep their own order after the ranked ones).
 */
export function landRank(f: Pick<LandOrderFacts, "state" | "lands" | "holding">): number | null {
  if (f.state === "checking") return 0;
  if (f.lands && f.lands.place > 0) return f.lands.place;
  if (f.holding && f.holding > 0) return 0.5;
  return null;
}

/** Rows sorted by land order: ranked rows first by rank, the rest after in their own order. Stable; never mutates. */
export function byLandOrder<T>(rows: readonly T[], facts: (row: T) => Pick<LandOrderFacts, "state" | "lands" | "holding"> | undefined): T[] {
  const ranked = rows.map((r, i) => {
    const f = facts(r);
    return { r, i, k: f ? landRank(f) : null };
  });
  return ranked
    .sort((a, b) => {
      if (a.k === null && b.k === null) return a.i - b.i;
      if (a.k === null) return 1;
      if (b.k === null) return -1;
      return a.k - b.k || a.i - b.i;
    })
    .map((x) => x.r);
}

/** What a Land's toast adds after the branch: " in strict order", " without review", " without its specs". */
export const landHowWords = (o: { strict?: boolean; withoutReview?: boolean; withoutSpecs?: boolean }): string =>
  `${o.strict ? " in strict order" : ""}${o.withoutReview ? " without review" : ""}${o.withoutSpecs ? " without its specs" : ""}`;
