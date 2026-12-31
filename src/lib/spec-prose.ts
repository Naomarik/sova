// A promise's wording as prose: paragraphs and list items, with what changed between two versions marked in one flow.
// Pure: no Solid, no DOM. The Spec tab's opened row draws it.
import { WORD_MAX_CHANGED } from "./diff/intraline";
import { lineDiff } from "./diff/line-diff";
import { align, columnPairs, type PlainTable, rowPairs, sameTable, sureThenLikely, tableAt } from "./spec-table";

export type Mark = "same" | "del" | "ins";
export interface Run { text: string; mark: Mark; strong?: boolean; code?: boolean; struck?: boolean }
/** `mark`: the whole row went or came. */
export interface Table { head: Run[][]; rows: { cells: Run[][]; mark: Mark }[] }
/** `pre`: lines kept as they stand (a code block, pipes that make no table). `number`: a numbered item's own, as written.
    A `table` has its words in `table`, and no runs. */
export interface Block { kind: "p" | "li" | "heading" | "pre" | "table"; depth: number; runs: Run[]; number?: string; table?: Table }
type Plain = Omit<Block, "runs" | "table"> & { text: string; table?: PlainTable };

const HEADING = /^\s*#{1,6}[ \t]+(§\S+)(?:[ \t]+[—–-][ \t]+([^\n]*))?[ \t]*(?:\n|$)/u;

/** The wording without the "## § id — Title" line that repeats the row's own head. A line that says another id or
    title stays: hiding it would hide a rename. */
export function withoutHeading(text: string, id: string, titles: readonly (string | undefined)[]): string {
  const found = HEADING.exec(text);
  if (!found || found[1] !== id) return text;
  const body = text.slice(found[0].length);
  const title = found[2]?.trim();
  return !title || titles.every(t => t === title) ? body : `# ${title}\n\n${body}`;
}
export const headingTitle = (text: string | undefined): string | undefined => text && HEADING.exec(text)?.[2]?.trim() || undefined;

const FENCE = /^(\s*)(`{3,}|~{3,})/;
const closes = (line: string, fence: string) => { const mark = FENCE.exec(line)?.[2]; return !!mark && mark[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length); };
/** The code block that starts at this line, without its fences and the indent they stand at, and the line after it. */
function codeAt(lines: readonly string[], from: number): { text: string; end: number } | undefined {
  const [, indent, fence] = FENCE.exec(lines[from]!) ?? [];
  if (!fence) return;
  let end = from + 1;
  while (end < lines.length && !closes(lines[end]!, fence)) end++;
  const kept = lines.slice(from + 1, end).map(l => (l.startsWith(indent!) ? l.slice(indent!.length) : l.trimStart()).trimEnd());
  return { text: kept.join("\n"), end: Math.min(lines.length, end + 1) };
}

/** Source lines are wrapped by hand: a line that only continues joins the one above, so re-wrapping is no change.
    `tables`: draw them, and keep a code block's lines; without it both are paragraphs. `headings`: without it a line
    that opens with # is words like any other. */
function plainBlocks(text: string, { numbered = false, tables = false, headings = true } = {}): Plain[] {
  const out: Plain[] = [], lines = text.split("\n");
  let open = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!, words = line.trim();
    const code = tables ? codeAt(lines, i) : undefined;
    if (code) {
      if (code.text) out.push({ kind: "pre", depth: 0, text: code.text });
      i = code.end - 1;
      open = false;
      continue;
    }
    const found = tables ? tableAt(lines, i) : undefined;
    if (found) {
      out.push({ kind: "table", depth: 0, text: JSON.stringify(found.table), table: found.table });
      i = found.end - 1;
      open = false;
      continue;
    }
    const item = /^(\s*)(?:[-*+]|(\d+[.)]))\s+(.*)$/.exec(line);
    const heading = headings ? /^#{1,6}\s+(.*)$/.exec(words) : null;
    if (!words) open = false;
    else if (heading) {
      out.push({ kind: "heading", depth: 0, text: heading[1]! });
      open = false;
    } else if (item) {
      out.push({ kind: "li", depth: Math.min(3, item[1]!.length >> 1), text: item[3]!.trim(), ...(numbered && item[2] && { number: item[2] }) });
      open = true;
    } else if (open && !words.startsWith("|")) out.at(-1)!.text += ` ${words}`;
    else {
      out.push({ kind: "p", depth: 0, text: words });
      open = !words.startsWith("|");
    }
  }
  return out;
}

/** `code` and **bold** become a face and a weight. An unpaired mark stays as written. */
function styled(runs: Run[], strikes = false): Run[] {
  const text = runs.map(r => r.text).join("");
  const hidden = new Set<number>(), strong = new Set<number>(), code = new Set<number>(), struck = new Set<number>();
  const pair = (from: number, length: number, width: number, set: Set<number>) => {
    for (let i = from; i < from + length; i++) set.add(i);
    for (let i = 0; i < width; i++) hidden.add(from + i).add(from + length - 1 - i);
  };
  for (const m of text.matchAll(/`[^`]+`/g)) pair(m.index, m[0].length, 1, code);
  for (const m of text.matchAll(/\*\*(?=\S).+?(?<=\S)\*\*/g)) if (!code.has(m.index)) pair(m.index, m[0].length, 2, strong);
  if (strikes) for (const m of text.matchAll(/~~(?=\S).+?(?<=\S)~~/gs)) if (!code.has(m.index)) pair(m.index, m[0].length, 2, struck);
  const out: Run[] = [];
  let at = 0;
  for (const run of runs) {
    for (let k = 0; k < run.text.length; k++, at++) {
      if (hidden.has(at)) continue;
      const last = out.at(-1), bold = strong.has(at), mono = code.has(at), gone = struck.has(at);
      if (last && last.mark === run.mark && !!last.strong === bold && !!last.code === mono && !!last.struck === gone) last.text += run.text[k];
      else out.push({ text: run.text[k]!, mark: run.mark, ...(bold && { strong: true }), ...(mono && { code: true }), ...(gone && { struck: true }) });
    }
  }
  return out;
}
const cellOf = (text: string | undefined, mark: Mark, strikes = false): Run[] => (text ? styled([{ text, mark }], strikes) : []);
const drawTable = (t: PlainTable, mark: Mark, strikes = false): Table =>
  ({ head: t.head.map(c => cellOf(c, mark, strikes)), rows: t.rows.map(r => ({ mark, cells: r.map(c => cellOf(c, mark, strikes)) })) });
const whole = ({ text, table, ...block }: Plain, mark: Mark): Block => (block.kind === "pre" ? { ...block, runs: [{ text, mark }] } : table ? { ...block, runs: [], table: drawTable(table, mark) } : { ...block, runs: styled([{ text, mark }]) });

const words = (s: string) => s.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? [];

/** Both versions of one passage in one flow, what went before what came. Null when so much changed that two whole
    passages read better. */
function merged(before: string, after: string): Run[] | null {
  const a = words(before), b = words(after);
  const ops = lineDiff(a, b, 400);
  const out: Run[] = [];
  let i = 0, j = 0, kept = 0;
  for (let k = 0; k < ops.length;) {
    if (ops[k] === "=") {
      const last = out.at(-1);
      kept += b[j]!.trim().length;
      if (last?.mark === "same") last.text += b[j]!;
      else out.push({ text: b[j]!, mark: "same" });
      i++; j++; k++;
      continue;
    }
    let gone = "", come = "";
    // A lone space between two changes belongs to both, so a changed phrase reads as one mark.
    for (; k < ops.length && (ops[k] !== "=" || (!b[j]!.trim() && ops[k + 1] && ops[k + 1] !== "=")); k++) {
      if (ops[k] !== "+") gone += a[i++]!;
      if (ops[k] !== "-") come += b[j++]!;
    }
    if (gone) out.push({ text: gone, mark: "del" });
    if (come) out.push({ text: come, mark: "ins" });
  }
  const size = Math.min(...[a, b].map(side => side.reduce((n, w) => n + w.trim().length, 0)));
  return size && 1 - kept / size > WORD_MAX_CHANGED ? null : out;
}

const linesOf = (code: string) => code.split("\n");
/** One code block became the other: half its lines are still there. */
const sameCode = (a: string, b: string) => {
  const [x, y] = [linesOf(a), new Set(linesOf(b))];
  return x.filter(l => y.has(l)).length * 2 >= Math.min(x.length, y.size);
};
/** Two versions of one code block, marked by whole lines. */
function mergedCode(a: string, b: string): Run[] {
  const x = linesOf(a), y = linesOf(b), out: Run[] = [];
  let i = 0, j = 0;
  for (const op of lineDiff(x, y)) {
    const mark: Mark = op === "=" ? "same" : op === "-" ? "del" : "ins", text = `${op === "-" ? x[i] : y[j]}\n`;
    if (op !== "+") i++;
    if (op !== "-") j++;
    if (out.at(-1)?.mark === mark) out.at(-1)!.text += text;
    else out.push({ text, mark });
  }
  return out;
}
/** Two versions of one table: marked in the cells that changed, and whole where a row or a column went or came. */
function mergedTable(a: PlainTable, b: PlainTable): Table {
  const columns = columnPairs(a, b);
  const cell = (before: string | undefined, after: string | undefined): Run[] => {
    if (before === after) return cellOf(after, "same");
    const both = before && after ? merged(before, after) : null;
    return both ? styled(both) : [...cellOf(before, "del"), ...cellOf(after, "ins")];
  };
  return {
    head: columns.map(([i, j]) => cell(i === undefined ? undefined : a.head[i], j === undefined ? undefined : b.head[j])),
    rows: rowPairs(a, b).map(([x, y]) => {
      const before = x === undefined ? undefined : a.rows[x], after = y === undefined ? undefined : b.rows[y];
      return { mark: !after ? "del" : !before ? "ins" : "same", cells: columns.map(([i, j]) => cell(i === undefined ? undefined : before?.[i], j === undefined ? undefined : after?.[j])) };
    }),
  };
}

export const prose = (text: string, tables = false): Block[] => plainBlocks(text, { tables }).map(b => whole(b, "same"));

/** A person's or a worker's text shown as it was written: prose, but a list keeps its numbers, a code block
    keeps its lines, a table is drawn, and what is struck through reads so. `headings`: false for one agreed line, which
    has none of its own: a # there is in what it quotes. `unclosed`: false for the agreed list, where a fence that never
    closes is no code block. */
export function asWritten(text: string, { headings = true, unclosed = true } = {}): Block[] {
  const out: Block[] = [];
  let plain: string[] = [], kept: string[] | undefined, fence = "";
  const flush = () => {
    for (const { text: words, table: _, ...block } of plainBlocks(plain.join("\n"), { numbered: true, headings })) out.push({ ...block, runs: styled([{ text: words, mark: "same" }], true) });
    plain = [];
  };
  const keep = () => {
    if (kept?.length) out.push({ kind: "pre", depth: 0, runs: [{ text: kept.join("\n"), mark: "same" }] });
    kept = undefined;
  };
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!, found = fence ? undefined : tableAt(lines, i);
    if (found) {
      flush(); keep();
      out.push({ kind: "table", depth: 0, runs: [], table: drawTable(found.table, "same", true) });
      i = found.end - 1;
      continue;
    }
    const mark = FENCE.exec(line)?.[2];
    if (fence) {
      if (closes(line, fence)) { keep(); fence = ""; }
      else kept!.push(line);
    } else if (mark && (unclosed || lines.some((l, j) => j > i && closes(l, mark)))) {
      flush(); keep();
      fence = mark;
      kept = [];
    } else if (/^\s*\|/.test(line)) {
      flush();
      (kept ??= []).push(line.trim());
    } else {
      keep();
      plain.push(line);
    }
  }
  keep(); flush();
  return out;
}

export function proseChanges(before: string, after: string, tables = false): Block[] {
  const a = plainBlocks(before, { tables }), b = plainBlocks(after, { tables });
  const line = (p: Plain) => `${p.kind} ${p.depth} ${p.text}`, words = (p: Plain, none: string) => (p.table || p.kind === "pre" ? none : p.text);
  // A table or a code block is never likely another: only surely the same one, or not.
  return align(a.map(line), b.map(line), (dels, adds) => sureThenLikely(dels.map(i => words(a[i]!, "-")), adds.map(j => words(b[j]!, "+")), (d, n) => {
    const x = a[dels[d]!]!, y = b[adds[n]!]!;
    return x.table && y.table ? sameTable(x.table, y.table) : x.kind === "pre" && y.kind === "pre" && sameCode(x.text, y.text);
  })).flatMap(([i, j]): Block[] => {
    const x = i === undefined ? undefined : a[i], y = j === undefined ? undefined : b[j];
    if (!x || !y) return x ? [whole(x, "del")] : [whole(y!, "ins")];
    if (line(x) === line(y)) return [whole(y, "same")];
    const { text, table, ...block } = y;
    if (x.table && table) return [{ ...block, runs: [], table: mergedTable(x.table, table) }];
    if (y.kind === "pre") return [{ ...block, runs: mergedCode(x.text, text) }];
    const runs = merged(x.text, text);
    return runs ? [{ ...block, runs: styled(runs) }] : [whole(x, "del"), whole(y, "ins")];
  });
}

/* ---- A comparison's unchanged stretches ---- */

const textOf = (runs: readonly Run[][]): string => runs.map(cell => cell.map(r => r.text).join("")).join(" ");
const stillRow = (row: Table["rows"][number]) => row.mark === "same" && row.cells.flat().every(r => r.mark === "same");
const still = (b: Block) => (b.table ? b.table.head.flat().every(r => r.mark === "same") && b.table.rows.every(stillRow) : b.runs.every(r => r.mark === "same"));
export interface Part<T> { key: string; items: T[]; folds: boolean }
/** 3 or more unchanged ones in a row fold, so what changed can be found. A part's key is its first words, so the one a
    reader opened is still that one after a reread. */
function stretches<T>(items: readonly T[], unchanged: (item: T) => boolean, words: (item: T) => string): Part<T>[] {
  const out: Part<T>[] = [], seen = new Map<string, number>();
  for (let i = 0; i < items.length;) {
    let end = i + 1;
    while (end < items.length && unchanged(items[end]!) === unchanged(items[i]!)) end++;
    const run = items.slice(i, end), last = out.at(-1);
    i = end;
    if (unchanged(run[0]!) && run.length >= 3) {
      const first = words(run[0]!).slice(0, 80), n = seen.get(first) ?? 0;
      seen.set(first, n + 1);
      out.push({ key: `fold:${n}:${first}`, items: run, folds: true });
    } else if (last && !last.folds) last.items.push(...run);
    else out.push({ key: `part:${out.length}`, items: run, folds: false });
  }
  return out;
}
/** A long comparison in parts. A table is one block here, whatever its size. */
export const comparisonParts = (blocks: readonly Block[]): Part<Block>[] =>
  stretches(blocks, still, b => (b.table ? textOf(b.table.head) : textOf([b.runs])));
/** The same of one table's rows. Its head is no row. */
export const tableParts = (table: Table): Part<Table["rows"][number]>[] => stretches(table.rows, stillRow, r => textOf(r.cells));
/** What each table of a comparison is known by, for the rows a reader opened in it: its head, and which of those it is. */
export function tableNames(blocks: readonly Block[]): Map<Table, string> {
  const out = new Map<Table, string>(), seen = new Map<string, number>();
  for (const { table } of blocks) {
    if (!table) continue;
    const head = textOf(table.head), n = seen.get(head) ?? 0;
    seen.set(head, n + 1);
    out.set(table, `rows:${n}:${head}`);
  }
  return out;
}

/* ---- A title ---- */

/** A title's inline code: what stands between as many backticks as opened it. Any other backtick stays as written. */
const TITLE_CODE = /(?<!`)(`+)(?!`)(.*?[^`])\1(?!`)/g;
/** A promise's title in the parts it is drawn from. The one place its backticks go. */
export function titleRuns(title: string): Run[] {
  const out: Run[] = [];
  let at = 0;
  for (const m of title.matchAll(TITLE_CODE)) {
    if (m.index > at) out.push({ text: title.slice(at, m.index), mark: "same" });
    out.push({ text: m[2]!.replace(/^ (.*\S.*) $/, "$1"), mark: "same", code: true });
    at = m.index + m[0].length;
  }
  if (at < title.length) out.push({ text: title.slice(at), mark: "same" });
  return out;
}
/** The same title as plain text, for a name that is only heard. */
export const titleText = (title: string): string => textOf([titleRuns(title)]);
