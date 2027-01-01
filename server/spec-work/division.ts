// How the review of a piece of work is divided: which promises belong together, by the links between them. A pure
// function of what the draft holds, so the same draft gives the same division each time.
// The sizes share out the reading. They say nothing about how well it is done.
import { createHash } from "node:crypto";
import type { PlanGroup, PlanLine } from "../../shared/spec-ledger";

/** A group holds at most this many promises, those not counted that are a heading with no words of its own, */
export const GROUP_PROMISES = 10;
/** and at most this much to read: a promise weighs its words, and its changed words three times more. */
export const GROUP_WEIGHT = 16_000;
const DEPENDS = 3;

export interface DivisionPromise {
  id: string;
  /** How many words it has, and how many of them the draft added or took out. */
  words: number;
  changed: number;
  requires: readonly string[];
  code: readonly string[];
  /** A title and nothing under it, before and now: it has its place and its review, and takes no promise's room. */
  bare?: boolean;
}
export interface ProposedGroup { promises: string[]; weight: number }

export const weightOf = (p: Pick<DivisionPromise, "words" | "changed">): number => p.words + 3 * p.changed;

/** Each dependency between two of these promises: [the one that depends, the one it depends on]. */
export function linksOf(promises: readonly Pick<DivisionPromise, "id" | "requires">[]): [string, string][] {
  const ids = new Set(promises.map((p) => p.id));
  return promises.flatMap((p) => [...new Set(p.requires)].filter((r) => r !== p.id && ids.has(r)).map((r): [string, string] => [p.id, r]));
}

/** The dependencies whose two ends are in different groups. */
export function crossing(links: readonly [string, string][], groups: readonly { promises: readonly string[] }[]): [string, string][] {
  const at = new Map(groups.flatMap((g, i) => g.promises.map((id) => [id, i] as const)));
  return links.filter(([a, b]) => at.get(a) !== at.get(b));
}

/**
 * How strongly each two promises are linked. `listers`: how many promises of the whole spec list a file; one that many
 * list says little about any two of them.
 */
export function strengths(promises: readonly DivisionPromise[], listers: (file: string) => number): Map<number, Map<number, number>> {
  const index = new Map(promises.map((p, i) => [p.id, i])), out = new Map<number, Map<number, number>>();
  const add = (a: number, b: number, w: number) => {
    for (const [x, y] of [[a, b], [b, a]] as const) {
      const row = out.get(x) ?? new Map<number, number>();
      out.set(x, row.set(y, (row.get(y) ?? 0) + w));
    }
  };
  for (const [a, b] of linksOf(promises)) add(index.get(a)!, index.get(b)!, DEPENDS);
  const lists = new Map<string, number[]>();
  promises.forEach((p, i) => { for (const f of new Set(p.code)) lists.set(f, [...(lists.get(f) ?? []), i]); });
  for (const [file, who] of lists) {
    const w = 1 / Math.log2(1 + Math.max(listers(file), who.length));
    who.forEach((a, i) => { for (const b of who.slice(i + 1)) add(a, b, w); });
  }
  return out;
}

/** The groups proposed: joined by their strongest link while the result stays within the sizes, then the small ones left over put together. */
export function propose(promises: readonly DivisionPromise[], listers: (file: string) => number, max = { promises: GROUP_PROMISES, weight: GROUP_WEIGHT }): ProposedGroup[] {
  const weights = promises.map(weightOf);
  const links = strengths(promises, listers);
  // Group by its first promise; a joined one is empty.
  const groups = promises.map((_, i) => ({ has: [i], weight: weights[i]!, to: new Map(links.get(i) ?? []) }));
  type Group = { has: number[]; weight: number };
  const full = (g: Group) => g.has.filter((i) => !promises[i]!.bare).length;
  const fits = (a: Group, b: Group) => full(a) + full(b) <= max.promises && a.weight + b.weight <= max.weight;
  for (;;) {
    let best: { a: number; b: number; s: number } | undefined;
    for (const [a, g] of groups.entries()) for (const [b, w] of g.to) {
      if (b <= a || !g.has.length || !groups[b]!.has.length || !fits(g, groups[b]!)) continue;
      const s = w / Math.sqrt(g.has.length * groups[b]!.has.length);
      if (!best || s > best.s || (s === best.s && (a < best.a || (a === best.a && b < best.b)))) best = { a, b, s };
    }
    if (!best) break;
    const into = groups[best.a]!, from = groups[best.b]!;
    into.has.push(...from.has);
    into.weight += from.weight;
    for (const [c, w] of from.to) {
      if (c === best.a) continue;
      into.to.set(c, (into.to.get(c) ?? 0) + w);
      const back = groups[c]!.to;
      back.set(best.a, (back.get(best.a) ?? 0) + w);
      back.delete(best.b);
    }
    into.to.delete(best.b);
    Object.assign(from, { has: [], weight: 0, to: new Map() });
  }
  const left = groups.filter((g) => g.has.length), small = (g: Group) => g.weight < max.weight / 3 && full(g) <= 3;
  const packed: Group[] = [];
  for (const g of left.filter(small)) {
    const into = packed.find((p) => fits(p, g));
    if (into) { into.has.push(...g.has); into.weight += g.weight; }
    else packed.push({ has: [...g.has], weight: g.weight });
  }
  // What is small still goes where there is room, or a handful of promises would ask for a team.
  const out = left.filter((g) => !small(g)).map(({ has, weight }) => ({ has: [...has], weight }));
  for (const g of packed) {
    const into = small(g) ? out.filter((p) => fits(p, g)).sort((a, b) => a.weight - b.weight)[0] : undefined;
    if (into) { into.has.push(...g.has); into.weight += g.weight; } else out.push(g);
  }
  return out
    .map((g) => ({ has: g.has.sort((a, b) => a - b), weight: g.weight }))
    .sort((a, b) => a.has[0]! - b.has[0]!)
    .map((g) => ({ promises: g.has.map((i) => promises[i]!.id), weight: g.weight }));
}

// ── From a proposal to the plan on record ────────────────────────────────────

export interface Divided {
  promises: readonly DivisionPromise[];
  /** The agreed lines that stand, with their versions. */
  lines: readonly { id: string; rev: string }[];
  listers(file: string): number;
}
type Plan = Omit<PlanLine, "kind">;
const nextGroup = (had: Iterable<string>) => 1 + Math.max(0, ...[...had].map((g) => Number(/^g(\d+)$/.exec(g)?.[1] ?? 0)));

/** Which promises and lines there are, what each line says, and the links between the promises: what tells one division's subject from another's. */
export function planVersion(promises: readonly { id: string; requires: readonly string[] }[], lines: readonly { id: string; rev: string }[]): string {
  const links = linksOf(promises).map((l) => l.join(" ")).sort();
  return createHash("sha256").update(JSON.stringify([promises.map((p) => p.id).sort(), lines.map((l) => [l.id, l.rev]).sort(), links])).digest("hex");
}

/**
 * The division of what a draft holds. `used`: every group name this work ever had, for a name is never given twice.
 * `settled`: the settled one there is. What it has keeps its place; a new promise joins the group with room it is linked to
 * most, or the lightest, and gets one of its own where none has room, and a new line goes to the last reviewer. That is settled at once: whoever settled the
 * first may be gone.
 */
export function divide(root: string, d: Divided, used: Iterable<string>, before?: Plan): Plan {
  const base = { root, version: planVersion(d.promises, d.lines), lines: Object.fromEntries(d.lines.map((l) => [l.id, l.rev])), links: linksOf(d.promises) };
  let next = nextGroup(used);
  if (!before?.settled) {
    const groups = propose(d.promises, d.listers).map((g): PlanGroup => ({ g: `g${next++}`, ...g, lines: [] })), ids = d.lines.map((l) => l.id);
    // One reviewer reads it all, so there is nothing to hand to a last one but the journey.
    if (groups.length === 1) groups[0]!.lines = ids;
    return { ...base, groups, last: { lines: groups.length === 1 ? [] : ids }, settled: groups.length <= 1 };
  }
  const there = new Map(d.promises.map((p) => [p.id, p])), lines = new Set(d.lines.map((l) => l.id)), placed = new Set<string>();
  const groups = before.groups.map((g): PlanGroup => {
    const promises = g.promises.filter((id) => there.has(id)), own = g.lines.filter((id) => lines.has(id));
    for (const id of [...promises, ...own]) placed.add(id);
    return { ...g, promises, lines: own, weight: promises.reduce((n, id) => n + weightOf(there.get(id)!), 0) };
  });
  const index = new Map(d.promises.map((p, i) => [p.id, i])), links = strengths(d.promises, d.listers), fresh = d.promises.filter((p) => !placed.has(p.id));
  for (const p of fresh) {
    const to = links.get(index.get(p.id)!), pull = (g: PlanGroup) => g.promises.reduce((n, id) => n + (to?.get(index.get(id)!) ?? 0), 0), weight = weightOf(p);
    const room = (g: PlanGroup) => p.bare || g.promises.filter((id) => !there.get(id)!.bare).length < GROUP_PROMISES;
    const best = groups.filter((g) => g.promises.length && room(g) && g.weight + weight <= GROUP_WEIGHT).sort((a, b) => pull(b) - pull(a) || a.weight - b.weight)[0];
    if (best) { best.promises.push(p.id); best.weight += weight; }
    else groups.push({ g: `g${next++}`, promises: [p.id], lines: [], weight });
  }
  const kept = groups.filter((g) => g.promises.length || g.lines.length);
  return { ...base, groups: kept, last: { lines: [...before.last.lines.filter((id) => lines.has(id)), ...d.lines.map((l) => l.id).filter((id) => !placed.has(id) && !before.last.lines.includes(id))] }, settled: true };
}

/** The division with what its coordinator moves and flags. Refused with why where a promise or line would have no place, or two. */
export function settle(plan: Plan, used: Iterable<string>, move: readonly { ids: string[]; to: string }[] = [], tooLarge: readonly { group: string; why: string }[] = [], weights: ReadonlyMap<string, number> = new Map()): Plan | { refused: string } {
  const groups = plan.groups.map((g): PlanGroup => ({ ...g, promises: [...g.promises], lines: [...g.lines] })), last = [...plan.last.lines], named = new Map<string, PlanGroup>(), moved = new Set<string>();
  let next = nextGroup(used);
  for (const { group, why } of tooLarge) {
    const g = groups.find((x) => x.g === group);
    if (!g) return { refused: `There is no group ${group}.` };
    if (!why.trim()) return { refused: `Say why ${group} is too large for one reviewer.` };
    g.tooLarge = why.trim();
    g.area ??= g.g;
  }
  for (const { ids, to } of move) for (const id of ids) {
    if (moved.has(id)) return { refused: `${id} is moved twice.` };
    moved.add(id);
    const from = groups.find((g) => g.promises.includes(id) || g.lines.includes(id)), line = from ? from.lines.includes(id) : last.includes(id);
    if (!from && !line) return { refused: `${id} is no promise or agreed line of this review.` };
    if (to === "last") {
      if (!line) return { refused: `${id} is a promise: only agreed lines go to the last reviewer.` };
      if (from) { from.lines = from.lines.filter((x) => x !== id); last.push(id); }
      continue;
    }
    let into = groups.find((g) => g.g === to) ?? named.get(to);
    if (!into) {
      if (/^g\d+$/.test(to)) return { refused: `There is no group ${to}. A new one needs a name of its own.` };
      into = { g: `g${next++}`, promises: [], lines: [], weight: 0 };
      named.set(to, into);
      groups.push(into);
    }
    if (from?.area && named.has(to)) into.area ??= from.area;
    if (from === into) continue;
    if (!from) { last.splice(last.indexOf(id), 1); into.lines.push(id); continue; }
    if (line) { from.lines = from.lines.filter((x) => x !== id); into.lines.push(id); continue; }
    from.promises = from.promises.filter((x) => x !== id);
    into.promises.push(id);
    const w = weights.get(id) ?? 0;
    from.weight -= w;
    into.weight += w;
  }
  return { ...plan, groups: groups.filter((g) => g.promises.length || g.lines.length), last: { lines: last }, settled: true };
}
