// Land All in the Worktrees box (the composer's window and the session pane's section): which rows it lands, the order
// they land in (the order the box lists them in before anything is pressed), the rows it leaves out and why, the one
// confirm's words, and the request. Pure: no Solid, no DOM.
import { queueRow, shownCommit, type QueueRow, type QueueRowInput } from "./merge-queue";
import { byLandOrder, landRank, UNTIL_LANDS, type LandOrderFacts } from "./land-order";
import type { SessionWorktreeInfo } from "../../shared/protocol";
import { type BranchCaution, cautionsForLand } from "../../shared/ready-asks";

/** A worktree row as Land All reads it: the queue's row facts, its folder and its queue entry's order facts. */
export type LandAllInput = QueueRowInput & Pick<SessionWorktreeInfo, "path"> & { queue?: LandOrderFacts & { state: string } };

/** One branch Land All queues: its folder and the commit the box showed (the queue pins exactly it). */
export interface LandAllItem {
  branch: string;
  path: string;
  commit?: string;
  /** What its own Land's confirm would say again: every line beside its word but a passed one. They hold nothing. */
  cautions?: BranchCaution[];
}

/** A branch Land All leaves out, and the one thing that keeps it (its row's own words). */
export interface LandAllLeftOut {
  branch: string;
  why: string;
}

/** The entry states that are no longer in line: a row with one of these reads as its worktree again. */
const OUT_OF_LINE = ["landed", "cancelled"];

/** Already in line (an open entry): Land All neither takes it nor leaves it out. */
const inLine = (w: LandAllInput): boolean => !!w.queue && !OUT_OF_LINE.includes(w.queue.state);

/** Ready to land: its chat marked it done at its head, nothing uncommitted, nothing in line for it, and Land offered. */
export function readyToLand(w: LandAllInput, row: QueueRow = queueRow(w)): boolean {
  return row.key === "ready" && row.action === "land" && !inLine(w);
}

/** The rows that have nothing left to land (or never had): Land All says nothing about them. */
const SETTLED: readonly string[] = ["merged", "cleaned-up", "dropped", "removed", "no-commits", "landed", "done", "stale"];

/** Land All's default order of ready rows: the one its chat marked done first lands first (a branch built on another
 *  is marked after it), then the order the chat tracks them in. Stable; never mutates. */
export function readyOrder<T extends LandAllInput>(rows: readonly T[]): T[] {
  return rows
    .map((w, i) => ({ w, i, at: w.readiness?.mark?.at }))
    .sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity) || a.i - b.i)
    .map((x) => x.w);
}

/**
 * The Worktrees box's order: the branches in line first, in land order (checking, the held one, 1st, 2nd…); then the
 * ready ones in the order Land All would land them, after those; then the rest in the order the chat tracks them.
 */
export function worktreeOrder<T extends LandAllInput>(rows: readonly T[]): T[] {
  const ranked = (w: T) => (w.queue ? landRank(w.queue) !== null : false);
  const line = byLandOrder(rows.filter(ranked), (w) => w.queue);
  const ready = readyOrder(rows.filter((w) => !ranked(w) && readyToLand(w)));
  const rest = rows.filter((w) => !ranked(w) && !ready.includes(w));
  return [...line, ...ready, ...rest];
}

/** What a worktree's row is kept by: its branch in its folder, so what is open on a row (a confirmation, a menu) goes when
    that branch does, and is never the next row's (the rows have no id, and a new reading is written over them by place). */
export const worktreeRowKey = (w: Pick<LandAllInput, "path" | "branch">): string => `${w.path}\0${w.branch}`;

/** Land All's plan over a chat's rows: the ready ones in land order, and the ones with work of their own it leaves out. */
export function landAllPlan(rows: readonly LandAllInput[]): { items: LandAllItem[]; leftOut: LandAllLeftOut[] } {
  const items = readyOrder(rows.filter((w) => readyToLand(w))).map((w): LandAllItem => {
    const [commit, cautions] = [shownCommit(w), cautionsForLand(queueRow(w).mark?.cautions ?? [])];
    return { branch: w.branch, path: w.path, ...(commit ? { commit } : {}), ...(cautions.length ? { cautions } : {}) };
  });
  const leftOut: LandAllLeftOut[] = [];
  for (const w of rows) {
    if (inLine(w)) continue;
    const row = queueRow(w);
    if (readyToLand(w, row) || SETTLED.includes(row.key) || w.status === "merged") continue;
    // The row's own chip word and its one fact: "Uncommitted · 3 files not committed", "Blocked · 2 open questions",
    // "Not marked done" (its chip says it all).
    const fact = row.detail ?? (row.key === "not-marked" ? undefined : (row.mark?.notReady ?? row.reason)?.replace(/^Not ready:\s*/, "").trim());
    leftOut.push({ branch: w.branch, why: fact ? `${row.label} · ${fact}` : row.label });
  }
  return { items, leftOut };
}

/** The list with the item at `i` moved one place earlier (-1) or later (+1); the same list at an edge. Never mutates. */
export function moveItem<T>(list: readonly T[], i: number, by: -1 | 1): T[] {
  const j = i + by;
  if (i < 0 || i >= list.length || j < 0 || j >= list.length) return [...list];
  const out = [...list];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

/** The branches of the confirm's list that have something said against them, in its order, with those lines: as the rows
 *  say now while they show the same commit, else as they did when it opened. */
export function landAllSaid(order: readonly LandAllItem[], now: readonly LandAllItem[]): { branch: string; cautions: BranchCaution[] }[] {
  return order.flatMap((i) => {
    const cautions = (now.find((n) => n.path === i.path && n.commit === i.commit) ?? i).cautions;
    return cautions?.length ? [{ branch: i.branch, cautions }] : [];
  });
}

/** Land All's request body (merge.add-set): the worktrees in the order they land, their commits when every one is
 *  known, and Land All in Order's `strict`. */
export function landAllBody(items: readonly Pick<LandAllItem, "path" | "commit">[], o: { strict?: boolean } = {}): Record<string, unknown> {
  const commits = items.map((i) => i.commit);
  return {
    checkouts: items.map((i) => i.path),
    ...(commits.every((c): c is string => !!c) ? { commits } : {}),
    ...(o.strict ? { strict: true } : {}),
  };
}

/** The button: "Land All (3)". */
export const landAllLabel = (n: number): string => `Land All (${n})`;

/** The one confirm's words, plain (any order) or in order. */
export function landAllWords(n: number, strict: boolean): { title: string; line: string; order: string; confirm: string } {
  return {
    title: strict ? `Land these ${n} branches in order?` : `Land these ${n} branches?`,
    line: `They join the merge queue together, after the branches already in line: all ${n} go in, or none do.`,
    order: strict
      ? `In order: each one holds the ones after it ${UNTIL_LANDS}.`
      : "Any order: they start in this order, and if one needs a fix, the ones after it go first.",
    confirm: strict ? `Land ${n} in Order` : `Land ${n} Branches`,
  };
}

/** The toast once the set is queued: "Landing 3 branches in order: feat/a, feat/b, feat/c." */
export const landAllDone = (branches: readonly string[], strict: boolean): string => `Landing ${branches.length} branches${strict ? " in order" : ""}: ${branches.join(", ")}.`;
