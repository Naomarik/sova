// A promise's wording as prose: paragraphs and list items, with what changed between two versions marked in one flow.
// Pure: no Solid, no DOM. The Spec tab's opened row draws it.
import { pairLines, WORD_MAX_CHANGED } from "./diff/intraline";
import { lineDiff } from "./diff/line-diff";

export type Mark = "same" | "del" | "ins";
export interface Run { text: string; mark: Mark; strong?: boolean; code?: boolean }
export interface Block { kind: "p" | "li" | "heading"; depth: number; runs: Run[] }
type Plain = Omit<Block, "runs"> & { text: string };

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

/** Source lines are wrapped by hand: a line that only continues joins the one above, so re-wrapping is no change. */
function plainBlocks(text: string): Plain[] {
  const out: Plain[] = [];
  let open = false;
  for (const line of text.split("\n")) {
    const words = line.trim();
    const item = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(words);
    if (!words) open = false;
    else if (heading) {
      out.push({ kind: "heading", depth: 0, text: heading[1]! });
      open = false;
    } else if (item) {
      out.push({ kind: "li", depth: Math.min(3, item[1]!.length >> 1), text: item[2]!.trim() });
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
function styled(runs: Run[]): Run[] {
  const text = runs.map(r => r.text).join("");
  const hidden = new Set<number>(), strong = new Set<number>(), code = new Set<number>();
  const pair = (from: number, length: number, width: number, set: Set<number>) => {
    for (let i = from; i < from + length; i++) set.add(i);
    for (let i = 0; i < width; i++) hidden.add(from + i).add(from + length - 1 - i);
  };
  for (const m of text.matchAll(/`[^`]+`/g)) pair(m.index, m[0].length, 1, code);
  for (const m of text.matchAll(/\*\*(?=\S).+?(?<=\S)\*\*/g)) if (!code.has(m.index)) pair(m.index, m[0].length, 2, strong);
  const out: Run[] = [];
  let at = 0;
  for (const run of runs) {
    for (let k = 0; k < run.text.length; k++, at++) {
      if (hidden.has(at)) continue;
      const last = out.at(-1), bold = strong.has(at), mono = code.has(at);
      if (last && last.mark === run.mark && !!last.strong === bold && !!last.code === mono) last.text += run.text[k];
      else out.push({ text: run.text[k]!, mark: run.mark, ...(bold && { strong: true }), ...(mono && { code: true }) });
    }
  }
  return out;
}
const whole = ({ text, ...block }: Plain, mark: Mark): Block => ({ ...block, runs: styled([{ text, mark }]) });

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

export const prose = (text: string): Block[] => plainBlocks(text).map(b => whole(b, "same"));

export function proseChanges(before: string, after: string): Block[] {
  const a = plainBlocks(before), b = plainBlocks(after);
  const line = (p: Plain) => `${p.kind} ${p.depth} ${p.text}`;
  const ops = lineDiff(a.map(line), b.map(line));
  const out: Block[] = [];
  let i = 0, j = 0;
  for (let k = 0; k < ops.length;) {
    if (ops[k] === "=") {
      out.push(whole(b[j]!, "same"));
      i++; j++; k++;
      continue;
    }
    const dels: Plain[] = [], adds: Plain[] = [];
    for (; k < ops.length && ops[k] !== "="; k++) {
      if (ops[k] === "-") dels.push(a[i++]!);
      else adds.push(b[j++]!);
    }
    let d = 0, n = 0;
    const until = (del: number, add: number) => {
      while (d < del) out.push(whole(dels[d++]!, "del"));
      while (n < add) out.push(whole(adds[n++]!, "ins"));
    };
    for (const [del, add] of pairLines(dels.map(p => p.text), adds.map(p => p.text))) {
      until(del, add);
      const { text, ...block } = adds[add]!;
      const runs = merged(dels[del]!.text, text);
      if (runs) {
        out.push({ ...block, runs: styled(runs) });
        d++; n++;
      } else until(del + 1, add + 1);
    }
    until(dels.length, adds.length);
  }
  return out;
}
