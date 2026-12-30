// A table in a promise's wording or a report: its cells, and which column and row of the old one became which of the new.
// Pure strings: spec-prose.ts styles and marks them.
import { pairLines } from "./diff/intraline";
import { lineDiff } from "./diff/line-diff";

/** Every row has as many cells as the widest, so nothing written is lost. */
export interface PlainTable { head: string[]; rows: string[][] }

/** One line's cells. An escaped pipe is a character of its cell. */
function cellsOf(line: string): string[] {
  const out = line.trim().replace(/^\|/, "").split(/(?<!\\)\|/).map(c => c.replaceAll("\\|", "|").trim());
  if (out.length > 1 && !out.at(-1)) out.pop();
  return out;
}
const isRow = (line: string | undefined) => !!line?.trim().startsWith("|");

/** The table that starts at this line, and the line after it. Without the row of dashes under its head it is text. Rows of
    the same width after an empty line are still its own, unless a table of their own starts there. */
export function tableAt(lines: readonly string[], from: number): { table: PlainTable; end: number } | undefined {
  if (!isRow(lines[from]) || !isRow(lines[from + 1]) || !cellsOf(lines[from + 1]!).every(c => /^:?-+:?$/.test(c))) return;
  const columns = cellsOf(lines[from]!).length;
  let end = from + 2;
  for (let next = end; ; next = end) {
    while (isRow(lines[next])) end = ++next;
    while (next < lines.length && !lines[next]!.trim()) next++;
    if (next === end || !isRow(lines[next]) || cellsOf(lines[next]!).length !== columns || tableAt(lines, next)) break;
    end = next;
  }
  const all = [lines[from]!, ...lines.slice(from + 2, end).filter(l => l.trim())].map(cellsOf), width = Math.max(...all.map(r => r.length));
  const [head, ...rows] = all.map(r => [...r, ...new Array<string>(width - r.length).fill("")]);
  return { table: { head: head!, rows }, end };
}

export type Pair = [number | undefined, number | undefined];
type Near = (dels: readonly number[], adds: readonly number[]) => [number, number][];
/** Both sides in one order, what went before what came. `near` pairs what is left between the equal ones, by its place in
    the two lists it is given. */
export function align(a: readonly string[], b: readonly string[], near: Near): Pair[] {
  const ops = lineDiff(a, b), out: Pair[] = [];
  let i = 0, j = 0;
  for (let k = 0; k < ops.length;) {
    if (ops[k] === "=") { out.push([i++, j++]); k++; continue; }
    const dels: number[] = [], adds: number[] = [];
    for (; k < ops.length && ops[k] !== "="; k++) ops[k] === "-" ? dels.push(i++) : adds.push(j++);
    let d = 0, n = 0;
    for (const [del, add] of [...near(dels, adds), [dels.length, adds.length] as const]) {
      while (d < del) out.push([dels[d++], undefined]);
      while (n < add) out.push([undefined, adds[n++]]);
      if (d < dels.length && n < adds.length) out.push([dels[d++], adds[n++]]);
    }
  }
  return out;
}
/** Sure pairs first, in order, then the likeliest between them. */
export function sureThenLikely(dels: readonly string[], adds: readonly string[], sure: (del: number, add: number) => boolean): [number, number][] {
  const out: [number, number][] = [];
  let d = 0, n = 0;
  const likely = (del: number, add: number) => out.push(...pairLines(dels.slice(d, del), adds.slice(n, add)).map(([x, y]): [number, number] => [x + d, y + n]));
  for (let del = 0; del < dels.length; del++) {
    let add = n;
    while (add < adds.length && !sure(del, add)) add++;
    if (add === adds.length) continue;
    likely(del, add);
    out.push([del, add]);
    [d, n] = [del + 1, add + 1];
  }
  likely(dels.length, adds.length);
  return out;
}

/** One table became the other: some of its columns still have their names. */
export const sameTable = (a: PlainTable, b: PlainTable) => a.head.filter(h => b.head.includes(h)).length * 2 >= Math.min(a.head.length, b.head.length);
/** As many columns gone as came between the same neighbours: renamed ones. */
export const columnPairs = (a: PlainTable, b: PlainTable): Pair[] => align(a.head, b.head, (dels, adds) =>
  dels.length === adds.length ? dels.map((_, i) => [i, i]) : pairLines(dels.map(i => a.head[i]!), adds.map(j => b.head[j]!)));
/** A row is known by its first cell, else by its words. */
export const rowPairs = (a: PlainTable, b: PlainTable): Pair[] => align(a.rows.map(r => JSON.stringify(r)), b.rows.map(r => JSON.stringify(r)), (dels, adds) =>
  sureThenLikely(dels.map(i => a.rows[i]!.join(" ")), adds.map(j => b.rows[j]!.join(" ")), (d, n) => !!a.rows[dels[d]!]![0] && a.rows[dels[d]!]![0] === b.rows[adds[n]!]![0]));
