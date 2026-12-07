// A read document in parts of at most PART characters with Sova's footer saying how to go on, the
// passages that match a `find`, and a small cache so a later part or find needn't fetch again.
import { notice } from "./untrusted";

/** The most characters of document text one Read returns (q5). */
export const PART = 40_000;

/** What one Read produced, before parting: its text and what it is. */
export interface WebDoc {
  /** The link as asked, and where it ended up (after redirects). */
  url: string;
  finalUrl: string;
  title: string;
  /** "page", "pdf", "youtube", "github", "text". */
  kind: string;
  /** Who read it: "local service", "plain reader", "pdftotext", "yt-dlp", "GitHub". */
  via: string;
  text: string;
  /** Server facts for the header (cut at a size limit, captions language). */
  notes: string[];
}

/** Where a part ends: at `limit`, pulled back to the last line or sentence end in its last 10% when there is one. Pure. */
export function partEnd(text: string, start: number, limit = PART): number {
  const hard = Math.min(text.length, start + limit);
  if (hard >= text.length) return text.length;
  const floor = start + Math.floor(limit * 0.9);
  const nlAt = text.lastIndexOf("\n", hard - 1);
  if (nlAt >= floor) return nlAt + 1;
  const sp = text.lastIndexOf(" ", hard - 1);
  return sp >= floor ? sp + 1 : hard;
}

export interface Part {
  start: number;
  end: number;
  text: string;
  /** Sova's footer: how much is left and the offset to ask for next, or that this is the end. */
  footer: string;
}

/** The part of `doc` from `offset`. Pure. */
export function partOf(doc: Pick<WebDoc, "text">, offset: number, tool = "read_link"): Part {
  const total = doc.text.length;
  if (total === 0) return { start: 0, end: 0, text: "", footer: notice("The page has no readable text.") };
  const start = Math.max(0, Math.min(Math.floor(offset) || 0, total));
  if (start >= total) return { start, end: start, text: "", footer: notice(`Offset ${start} is past the end (${total} characters). Use an offset below ${total}.`) };
  const end = partEnd(doc.text, start);
  const footer =
    end < total
      ? notice(`Characters ${start}-${end} of ${total}. ${total - end} more: call ${tool} with the same url and offset ${end} to continue, or find to jump to a passage.`)
      : notice(start > 0 ? `Characters ${start}-${end} of ${total}: the end.` : `All ${total} characters.`);
  return { start, end, text: doc.text.slice(start, end), footer };
}

export interface Passage {
  at: number;
  text: string;
}

/** The query's words worth matching: lower case, 2+ letters, no duplicates. Pure. */
const termsOf = (query: string): string[] => [...new Set(query.toLowerCase().split(/[^\p{L}\p{N}_.-]+/u).filter((w) => w.length >= 2))];

/**
 * The passages of `text` that match `query`: every place the whole phrase appears (case-insensitive),
 * else the paragraphs holding the most of its words. Each passage is `context` characters around the
 * match, overlapping ones merged, at most `max`, in document order. Pure.
 */
export function findPassages(text: string, query: string, max = 8, context = 600): Passage[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const lower = text.toLowerCase();
  const hits: [number, number][] = [];
  for (let i = lower.indexOf(q); i >= 0 && hits.length < max * 4; i = lower.indexOf(q, i + q.length)) hits.push([i, i + q.length]);
  if (!hits.length) {
    const terms = termsOf(q);
    if (!terms.length) return [];
    const paras: { at: number; end: number; score: number }[] = [];
    const re = /[^\n]+(?:\n(?!\s*\n)[^\n]*)*/g;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const p = m[0].toLowerCase();
      const score = terms.filter((t) => p.includes(t)).length;
      if (score >= Math.max(1, Math.ceil(terms.length / 2))) paras.push({ at: m.index, end: m.index + m[0].length, score });
    }
    paras.sort((a, b) => b.score - a.score || a.at - b.at);
    for (const p of paras.slice(0, max)) hits.push([p.at, Math.min(p.end, p.at + context * 2)]);
    hits.sort((a, b) => a[0] - b[0]);
  }
  const windows: [number, number][] = [];
  for (const [s, e] of hits) {
    const half = Math.max(0, Math.floor((context - (e - s)) / 2));
    let a = Math.max(0, s - half);
    let b = Math.min(text.length, e + half);
    // Start and end on a word.
    const sp = text.lastIndexOf(" ", a);
    if (a > 0 && sp > a - 40 && sp >= 0) a = sp + 1;
    const ep = text.indexOf(" ", b);
    if (b < text.length && ep >= 0 && ep < b + 40) b = ep;
    const last = windows.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else windows.push([a, b]);
  }
  return windows.slice(0, max).map(([a, b]) => ({ at: a, text: text.slice(a, b).trim() }));
}

/** Documents read lately, by link, so a later offset or find reads from here. Small: a few pages, a few minutes. */
export class DocCache {
  private docs = new Map<string, { doc: WebDoc; at: number }>();
  constructor(
    private readonly maxDocs = 24,
    private readonly maxChars = 24_000_000,
    private readonly ttlMs = 20 * 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  get(url: string): WebDoc | undefined {
    const hit = this.docs.get(url);
    if (!hit) return undefined;
    if (this.now() - hit.at > this.ttlMs) {
      this.docs.delete(url);
      return undefined;
    }
    // Most recently used last.
    this.docs.delete(url);
    this.docs.set(url, hit);
    return hit.doc;
  }

  set(url: string, doc: WebDoc): void {
    this.docs.delete(url);
    this.docs.set(url, { doc, at: this.now() });
    let chars = 0;
    for (const { doc: d } of this.docs.values()) chars += d.text.length;
    while (this.docs.size > this.maxDocs || (chars > this.maxChars && this.docs.size > 1)) {
      const [oldest, v] = this.docs.entries().next().value as [string, { doc: WebDoc }];
      chars -= v.doc.text.length;
      this.docs.delete(oldest);
    }
  }

  clear(): void {
    this.docs.clear();
  }
}
