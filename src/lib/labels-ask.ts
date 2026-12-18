/**
 * Which chat labels this page reads (§app.extensions/labels): the `<extension id>:<key>` pairs, sent as
 * `labels=` on the reads that carry rows: GET /api/sessions, /api/sessions/summary, /api/mesh/sessions and
 * the session feed's socket. The one owner of the set, for the three places that name pairs: the list place's
 * declaration (its owner's pair, src/lib/list-place.ts), the options at the top of the list
 * (src/lib/list-top-page.ts), and the labels Sova shows on rows and in the header (src/lib/label-show-page.ts).
 * A request may name LABEL_PAIRS_MAX, here and on every linked computer: the owner's comes first, then the top of the
 * list's, then the shown labels'; what is over is not asked, and the place that named it says so (a shown label
 * past the 16 is not shown). A pair two places name is asked once, where it first comes.
 * Null while none names any: every URL is then exactly today's, so a server sends rows
 * without labels, byte for byte. Plain module state, no Solid: src/lib/api.ts reads it.
 *
 * The pairs are remembered per browser (LABELS_READ_KEY, LABELS_READ_TOP_KEY, LABELS_READ_SHOW_KEY): a page load where an extension named
 * them last time asks for them from its first list read and its first socket, so the answer arriving
 * changes nothing (no reconnect, no second list read). A browser that never had one stores nothing and
 * starts from null; each place clears its key once it knows nothing names a pair there.
 */

import { LABEL_KEY_RE, LABEL_PAIRS_MAX, validExtId } from "../../shared/session-labels";

/** Where the last owner's pair is kept: absent unless an extension declared one in this browser. */
export const LABELS_READ_KEY = "sova:labels-read";
/** Where the last pairs of the list's top are kept, the same way. */
export const LABELS_READ_TOP_KEY = "sova:labels-read-top";
/** Where the last pairs of the labels Sova shows are kept, the same way. */
export const LABELS_READ_SHOW_KEY = "sova:labels-read-show";
/** One `<extension id>:<label key>` pair by the server's rules. One bad pair and the server answers the whole request with no
    labels, everyone's included: an extension id longer than a label may be kept under is never asked. */
const validPair = (p: string): boolean => {
  const i = p.indexOf(":");
  return i > 0 && validExtId(p.slice(0, i)) && LABEL_KEY_RE.test(p.slice(i + 1));
};

const store = (): Storage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};
const readStored = (key: string): string | null => {
  try {
    return store()?.getItem(key) ?? null;
  } catch {
    return null;
  }
};
const keep = (key: string, v: string | null) => {
  try {
    if (v === null) store()?.removeItem(key);
    else store()?.setItem(key, v);
  } catch {
    // storage full or denied: this page still reads them
  }
};

let owner: string | null = readStored(LABELS_READ_KEY);
let top: string | null = readStored(LABELS_READ_TOP_KEY);
let shown: string | null = readStored(LABELS_READ_SHOW_KEY);
/** Owner first, then the top of the list, then the shown labels, each pair once, at most LABEL_PAIRS_MAX. */
const merged = (): string | null =>
  [...new Set([owner, top, shown].flatMap((v) => v?.split(",") ?? []))].filter(validPair).slice(0, LABEL_PAIRS_MAX).join(",") || null;
let pairs: string | null = merged();
let asked: ReadonlySet<string> = new Set(pairs?.split(","));
const listeners = new Set<() => void>();

/** The pairs this page reads, or null (none: today's URLs). */
export const labelsAsk = (): string | null => pairs;
/** Whether this page reads the pair: one past LABEL_PAIRS_MAX isn't. */
export const readsPair = (pair: string): boolean => asked.has(pair);
/** Whether the list place's own pair is there, its declaration's or last time's. */
export const ownerPairKept = (): boolean => owner !== null;

const change = () => {
  const next = merged();
  if (next === pairs) return;
  pairs = next;
  asked = new Set(pairs?.split(","));
  for (const fn of [...listeners]) fn();
};

/** Set the owner's pair (the list place, as its declaration changes); kept for the next load; listeners
    hear only a real change. */
export function setLabelsAsk(next: string | null): void {
  if (next === owner) return;
  owner = next;
  keep(LABELS_READ_KEY, next);
  change();
}

/** Set the pairs of the list's top, the most wanted first (the list top, as its answers change). `grow`: the ones there stay,
    behind them, while not every answer is known. */
export function setTopLabelsAsk(next: readonly string[], grow = false): void {
  const v = [...new Set([...next, ...(grow ? (top?.split(",") ?? []) : [])])].join(",") || null;
  if (v === top) return;
  top = v;
  keep(LABELS_READ_TOP_KEY, v);
  change();
}

/** Set the pairs of the labels Sova shows on rows and in the header, in the order they are drawn (the shown labels'
    lane, as its answers change); kept for the next load. */
export function setShownLabelsAsk(next: readonly string[]): void {
  const v = [...new Set(next)].join(",") || null;
  if (v === shown) return;
  shown = v;
  keep(LABELS_READ_SHOW_KEY, v);
  change();
}

/** Call `fn` whenever the pairs change; returns the unsubscribe. */
export function onLabelsAsk(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** `path` with `labels=<pairs>` appended while there are pairs; `path` itself otherwise. */
export const withLabels = (path: string): string => (pairs === null ? path : `${path}${path.includes("?") ? "&" : "?"}labels=${encodeURIComponent(pairs)}`);

// ---- what has arrived ----------------------------------------------------------------------------

/** By computer (null: this one), the pairs its rows on the page were read with. */
const landed = new Map<string | null, ReadonlySet<string>>();
const landedListeners = new Set<() => void>();

/** The rows of these computers are the answer to a read that named `sent` (labelsAsk when it was sent): a filter by one of those
    pairs may start on them. Said where the rows land (App), with them, never when the answer arrives: until then the page
    still holds rows without them. */
export function noteLabelsRead(hosts: Iterable<string | null>, sent: string | null): void {
  const now = new Set(sent?.split(","));
  let moved = false;
  for (const h of hosts) {
    const was = landed.get(h);
    if (now.size === (was?.size ?? 0) && [...now].every((p) => was!.has(p))) continue;
    landed.set(h, now);
    moved = true;
  }
  if (moved) for (const fn of [...landedListeners]) fn();
}
/** Whether this computer's rows on the page (null: this one's) were read with this pair. */
export const labelsLanded = (pair: string, host: string | null): boolean => landed.get(host)?.has(pair) ?? false;
/** This computer's rows on the page were read without a pair asked for now. */
export const labelsMissing = (): boolean => [...asked].some((p) => !labelsLanded(p, null));
export function onLabelsLanded(fn: () => void): () => void {
  landedListeners.add(fn);
  return () => void landedListeners.delete(fn);
}
