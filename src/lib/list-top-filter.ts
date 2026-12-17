/**
 * Which sessions the top of the list shows (lib/list-top): the conditions in force over the pane's
 * rows, in one pass per change. A row is read by its labels alone; a helper chat with no value of its
 * own follows the chat that started it. Nothing here hides a row without counting it. Pure.
 */
import type { SessionSummary } from "../../shared/protocol";
import { labelValue, parentLookup, type ParentOf } from "./list-place";
import { pairOf, type ListTopAnswer, type TopExtension, type TopShow } from "./list-top";
import { hostOf } from "./mesh";
import { inArchive } from "./regions";

/** Whether a computer's rows on the page (null: this one's) were read with this label pair. */
export type LabelsLanded = (pair: string, host: string | null) => boolean;

export interface TopRead {
  /** The pool's rows that pass, and the open session's: the pool itself when nothing is hidden. */
  rows: readonly SessionSummary[];
  /** The same rule for any row, true for the open session too: Needs you and search filter what they had before
      the place with it. */
  passes(s: SessionSummary): boolean;
  /** It hides something, or might (a filter has started and archived rows aren't read yet): Sova's line stands, and
      nothing that acts on all rows is offered. */
  hides: boolean;
  /** The pool's rows it doesn't show. */
  outside: readonly SessionSummary[];
  /** How many those are: the ones the pane's Archive would hold, and the rest. */
  hidden: { open: number; archived: number };
}

/** The parent lookup, its map built only once a row asks for a parent (no row of the pane's does). */
const lazyParents = (all: readonly SessionSummary[]): ParentOf => {
  let of: ParentOf | null = null;
  return (s) => (of ??= parentLookup(all))(s);
};

/** Whether a pair has landed on a computer, looked up once per computer. */
const landedOn = (pair: string, landed: LabelsLanded) => {
  const known = new Map<string | null, boolean>();
  return (host: string | null): boolean => {
    let v = known.get(host);
    if (v === undefined) known.set(host, (v = landed(pair, host)));
    return v;
  };
};

/** One condition as a test of a row; a row whose labels haven't arrived yet passes. */
const testOf = (show: TopShow, parentOf: ParentOf, landed: LabelsLanded) => {
  const is = new Set(show.is);
  const ready = landedOn(pairOf(show), landed);
  return (s: SessionSummary, host: string | null): boolean => {
    if (!ready(host)) return true;
    const v = labelValue(s, show.ext, show.key, parentOf);
    return v !== undefined ? is.has(v) : show.unlabelled === "all" || (show.unlabelled === "here" && host === null);
  };
};

/** `pool` through every condition. `all`: every row the page holds, for a helper's parent. */
export function readTop(opts: { conditions: readonly TopShow[]; all: readonly SessionSummary[]; pool: readonly SessionSummary[]; selected?: string | null; archivedUnread?: number; landed: LabelsLanded }): TopRead {
  const { pool, selected } = opts;
  if (!opts.conditions.length) return { rows: pool, passes: () => true, hides: false, outside: [], hidden: { open: 0, archived: 0 } };
  const parentOf = lazyParents(opts.all);
  // The rows not read yet are this computer's: before its labels are there, nothing is said of them.
  const mayHide = (opts.archivedUnread ?? 0) > 0 && opts.conditions.some((c) => opts.landed(pairOf(c), null));
  const tests = opts.conditions.map((c) => testOf(c, parentOf, opts.landed));
  const meets = (s: SessionSummary) => {
    const host = hostOf(s.path);
    return tests.every((t) => t(s, host));
  };
  const isOpen = (s: SessionSummary) => selected != null && s.path === selected;
  const rows: SessionSummary[] = [];
  const outside: SessionSummary[] = [];
  for (const s of pool) (isOpen(s) || meets(s) ? rows : outside).push(s);
  const archived = outside.filter(inArchive).length;
  const hidden = { open: outside.length - archived, archived };
  return { rows: outside.length ? rows : pool, passes: (s) => isOpen(s) || meets(s), hides: mayHide || outside.length > 0, outside, hidden };
}

/** An option's number: null while this computer's rows don't carry its label yet. */
export type TopCounts = (ext: string, control: string, option: string) => number | null;

const countKey = (ext: string, control: string, option: string) => `${ext}\n${control}\n${option}`;

/** How many of the pool's rows each tab and menu option shows by itself, the Archive's left out, in one pass. */
export function countTop(opts: { answers: readonly { ext: Pick<TopExtension, "id">; answer: ListTopAnswer }[]; all: readonly SessionSummary[]; pool: readonly SessionSummary[]; landed: LabelsLanded }): TopCounts {
  const counts = new Map<string, number | null>();
  /** Options by the label they read: a row's value is looked up once per label, not per option. */
  const byPair = new Map<string, { show: TopShow; byValue: Map<string, string[]>; here: string[]; everywhere: string[] }>();
  const free: string[] = [];
  for (const { ext, answer } of opts.answers)
    for (const c of answer.controls) {
      if (c.kind !== "tabs" && c.kind !== "menu") continue;
      for (const o of c.options) {
        const key = countKey(ext.id, c.id, o.id);
        if (!o.show) {
          free.push(key);
          continue;
        }
        const pair = pairOf(o.show);
        if (!opts.landed(pair, null)) {
          counts.set(key, null);
          continue;
        }
        counts.set(key, 0);
        let p = byPair.get(pair);
        if (!p) byPair.set(pair, (p = { show: o.show, byValue: new Map(), here: [], everywhere: [] }));
        for (const v of o.show.is) {
          const at = p.byValue.get(v);
          if (at) at.push(key);
          else p.byValue.set(v, [key]);
        }
        if (o.show.unlabelled === "here") p.here.push(key);
        else if (o.show.unlabelled === "all") p.everywhere.push(key);
      }
    }
  const parentOf = lazyParents(opts.all);
  const add = (keys: readonly string[] | undefined) => {
    for (const k of keys ?? []) counts.set(k, counts.get(k)! + 1);
  };
  const pairs = [...byPair].map(([pair, p]) => ({ ...p, ready: landedOn(pair, opts.landed) }));
  let open = 0;
  if (counts.size || free.length)
    for (const s of opts.pool) {
      if (inArchive(s)) continue;
      open++;
      if (!pairs.length) continue;
      const host = hostOf(s.path);
      for (const p of pairs) {
        if (!p.ready(host)) continue;
        const v = labelValue(s, p.show.ext, p.show.key, parentOf);
        if (v !== undefined) add(p.byValue.get(v));
        else {
          add(p.everywhere);
          if (host === null) add(p.here);
        }
      }
    }
  for (const k of free) counts.set(k, open);
  return (ext, control, option) => counts.get(countKey(ext, control, option)) ?? null;
}
