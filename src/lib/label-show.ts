/**
 * Labels Sova shows (§app.extensions/shown-labels, ext-contract-v1.26): an extension names a few of its own chat labels
 * (shared/session-labels.ts) and Sova draws their values as one extra muted line on every session row, this computer's
 * and a linked computer's alike, and as one line under the folder in the open session's header. The rules here, no
 * Solid and no DOM: the answer of the `labels` place (which the page's lane asks for), what a value must be to be
 * drawn, and what one row or one header draws from every extension together. The page's lane is
 * src/lib/label-show-page.ts.
 *
 * The answer, `{"show": [{"key": "project", "name": "Project", "on": ["row", "head"]}, …]}`: at most LABEL_SHOW_MAX
 * entries, each a key by LABEL_KEY_RE, always under the declaring extension's own id (it can only name labels it
 * wrote), a short plain name, and where it shows. A bad entry, one past the 4 or a second one for a key is dropped
 * alone and quietly: it never counts toward the mute, so a steady declaration keeps its good labels, and a newer
 * extension's entry this Sova can't read costs nothing else. A word in `on` Sova doesn't know is ignored, so a later
 * place can be added. A 204 or `null` declares nothing.
 *
 * Who decides is the computer you are looking at: this page's own extensions, in their listed order. A linked
 * computer's rows are read by the same `<extension id>:<key>` pair, so they show only where that computer's extension
 * of the same id wrote the label; the linked computer never says what is shown here.
 */
import type { SessionSummary } from "../../shared/protocol";
import { cleanLabelValue, LABEL_KEY_RE, validExtId } from "../../shared/session-labels";
import { isRowSovaWord, type RowExtension } from "./row-place";
import { labelValue, type ParentOf } from "./list-place";
import { CARD_FACT_NAMES } from "./row-card";

/** Entries read from one answer; one past it is never read (dropped quietly). */
export const LABEL_SHOW_MAX = 4;
/** A shown label's name ("Project"): the row chip's length. */
export const LABEL_SHOW_NAME_MAX = 16;
/** Values on one row's line, from every extension together. */
export const ROW_LABELS_MAX = 4;
/** Values on one header's line, from every extension together. */
export const HEAD_LABELS_MAX = 6;
/** The declaration is small: 64 KB holds it many times over. */
export const LABEL_SHOW_ANSWER_MAX_BYTES = 64 * 1024;
/** Where a label may show: on session rows, in the open session's header. */
export const LABEL_SHOW_ON = ["row", "head"] as const;
export type LabelShowOn = (typeof LABEL_SHOW_ON)[number];

/** One label an extension shows, as its answer named it. */
export interface ShownLabel {
  extension: string;
  extensionTitle: string;
  key: string;
  name: string;
  row: boolean;
  head: boolean;
}

/** One value to draw: the label it is, and its value on this session. */
export interface LabelItem {
  extension: string;
  extensionTitle: string;
  key: string;
  name: string;
  value: string;
}

/** Letters, digits, spaces and plain punctuation: the row chip's rule (src/lib/row-place.ts). */
const PLAIN = /^[\p{L}\p{N} .,:;!?()/+#%_-]+$/u;
const plainName = (v: unknown): v is string => typeof v === "string" && v.trim() === v && v.length > 0 && v.length <= LABEL_SHOW_NAME_MAX && PLAIN.test(v);
/** The names Sova gives its own facts on a row's details card and in the header: a shown label's name takes none. */
const SOVA_FACT_NAMES = new Set<string>([...CARD_FACT_NAMES, "Host"].map((n) => n.toLowerCase()));
/** Whether a name is one of Sova's own: a row word ("TUI") or a fact's name ("Folder", "Computer"), in any case. */
export const isSovaName = (name: string): boolean => isRowSovaWord(name) || SOVA_FACT_NAMES.has(name.toLowerCase());

/** One entry, `null` when it is bad (dropped alone), or `"nowhere"` when it is good but names no place this Sova
    knows (a newer extension's: no fault, and nothing to show). */
function validEntry(raw: unknown, ext: RowExtension): ShownLabel | null | "nowhere" {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== "string" || !LABEL_KEY_RE.test(r.key)) return null;
  if (!plainName(r.name) || isSovaName(r.name)) return null;
  if (!Array.isArray(r.on) || r.on.length === 0 || r.on.length > 8) return null;
  if (r.on.some((w) => typeof w !== "string")) return null;
  const row = r.on.includes("row");
  const head = r.on.includes("head");
  if (!row && !head) return "nowhere";
  return { extension: ext.id, extensionTitle: ext.title, key: r.key, name: r.name, row, head };
}

/**
 * One extension's answer into the labels it shows, how many entries were left out, and whether it was malformed (not
 * that shape at all: dropped whole, the last good one stays, and it counts toward the mute). `null` (a 204) declares
 * nothing and is no fault. Entries past LABEL_SHOW_MAX, a key named twice (its first entry kept) and an entry that
 * breaks a rule are left out alone and never make the answer bad (`bad` is `malformed`).
 */
export function validateShowAnswer(raw: unknown, ext: RowExtension): { answer: ShownLabel[]; bad: boolean; malformed: boolean; dropped: number } {
  if (raw === null) return { answer: [], bad: false, malformed: false, dropped: 0 };
  const malformed = { answer: [], bad: true, malformed: true, dropped: 0 };
  if (typeof raw !== "object" || Array.isArray(raw)) return malformed;
  const all = (raw as Record<string, unknown>).show;
  if (!Array.isArray(all)) return malformed;
  let dropped = Math.max(0, all.length - LABEL_SHOW_MAX);
  const answer: ShownLabel[] = [];
  const keys = new Set<string>();
  for (const e of all.slice(0, LABEL_SHOW_MAX)) {
    const got = validEntry(e, ext);
    if (got === "nowhere") continue;
    if (!got || keys.has(got.key)) {
      dropped++;
      continue;
    }
    keys.add(got.key);
    answer.push(got);
  }
  return { answer, bad: false, malformed: false, dropped };
}

/** Shown labels kept from last time (the lane's LABELS_SHOWN_KEY), each checked again by the answer's own rules:
    anything else is dropped. At most LABEL_SHOW_MAX per extension. */
export function restoreShown(raw: unknown): ShownLabel[] {
  if (!Array.isArray(raw)) return [];
  const out: ShownLabel[] = [];
  const per = new Map<string, Set<string>>();
  for (const r of raw.slice(0, 64)) {
    if (typeof r !== "object" || r === null) continue;
    const { extension, extensionTitle, key, name, row, head } = r as Record<string, unknown>;
    if (typeof extension !== "string" || !validExtId(extension) || typeof extensionTitle !== "string" || !extensionTitle || extensionTitle.length > 128) continue;
    const on = [...(row === true ? ["row"] : []), ...(head === true ? ["head"] : [])];
    const got = validEntry({ key, name, on }, { id: extension, title: extensionTitle });
    const keys = per.get(extension) ?? new Set<string>();
    if (!got || got === "nowhere" || keys.has(got.key) || keys.size >= LABEL_SHOW_MAX) continue;
    per.set(extension, keys.add(got.key));
    out.push(got);
  }
  return out;
}

/** The `<extension id>:<key>` pair each shown label is read by (lib/labels-ask), in order, each once. */
export const shownPairs = (shown: readonly ShownLabel[]): string[] => [...new Set(shown.map((l) => `${l.extension}:${l.key}`))];

/** Same labels, field by field: a re-ask that changes nothing redraws nothing. */
export const sameShown = (a: readonly ShownLabel[], b: readonly ShownLabel[]): boolean =>
  a === b ||
  (a.length === b.length &&
    a.every((x, i) => {
      const y = b[i]!;
      return x.extension === y.extension && x.extensionTitle === y.extensionTitle && x.key === y.key && x.name === y.name && x.row === y.row && x.head === y.head;
    }));

// ---- what may be drawn -------------------------------------------------------------------------------

/** Characters that draw nothing or change the text's direction: format characters (bidi marks and overrides,
    zero-width spaces and joiners, the byte-order mark, the soft hyphen), every default-ignorable one (fillers,
    variation selectors), line and paragraph separators, and control characters. */
const INVISIBLE_RE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;

/** Whether a value may be drawn: a stored label's value (one line, 1–64 characters), with no invisible or
    direction-changing character, that doesn't read exactly like one of Sova's own row words ("TUI", "5m ago").
    A linked computer's value and this computer's alike. */
export const showableValue = (v: unknown): v is string => {
  const clean = cleanLabelValue(v);
  return clean !== null && clean === v && !INVISIBLE_RE.test(clean) && !isRowSovaWord(clean);
};

/** What the page reads with: the parent lookup for a helper chat, and whether a pair is read at all (one past the
    page's 16 isn't, so its label isn't shown). */
export interface LabelReading {
  parentOf?: ParentOf;
  reads: (pair: string) => boolean;
}

/** The values one session shows `on` a place, from every shown label in order (extensions as listed, then each
    one's answer order), at most `max`: a label it doesn't carry, or one not drawable, is skipped. A helper chat
    shows the labels of the chat that started it (lib/list-place labelValue). */
function itemsOn(on: LabelShowOn, max: number, shown: readonly ShownLabel[], s: SessionSummary, r: LabelReading): LabelItem[] {
  const out: LabelItem[] = [];
  for (const l of shown) {
    if (out.length >= max) break;
    if (!l[on] || !r.reads(`${l.extension}:${l.key}`)) continue;
    const value = labelValue(s, l.extension, l.key, r.parentOf);
    if (!showableValue(value)) continue;
    out.push({ extension: l.extension, extensionTitle: l.extensionTitle, key: l.key, name: l.name, value });
  }
  return out;
}

/** A row's values, at most ROW_LABELS_MAX. Empty: the row draws no line, exactly as before. */
export const rowItems = (shown: readonly ShownLabel[], s: SessionSummary, r: LabelReading): LabelItem[] => itemsOn("row", ROW_LABELS_MAX, shown, s, r);
/** The open session's header values, at most HEAD_LABELS_MAX. Empty: no line. */
export const headItems = (shown: readonly ShownLabel[], s: SessionSummary, r: LabelReading): LabelItem[] => itemsOn("head", HEAD_LABELS_MAX, shown, s, r);

/** Same values, field by field: a list poll that changes nothing redraws nothing. */
export const sameItems = (a: readonly LabelItem[], b: readonly LabelItem[]): boolean =>
  a === b ||
  (a.length === b.length &&
    a.every((x, i) => {
      const y = b[i]!;
      return x.extension === y.extension && x.extensionTitle === y.extensionTitle && x.key === y.key && x.name === y.name && x.value === y.value;
    }));

/** The row's line: the values only ("web-shop · fix-rounding"). */
export const rowLabelsText = (items: readonly LabelItem[]): string => items.map((i) => i.value).join(" · ");
/** The header's line: each value with its name ("Project web-shop · Branch fix-rounding"). */
export const headLabelsText = (items: readonly LabelItem[]): string => items.map((i) => `${i.name} ${i.value}`).join(" · ");
/** What hovering says, and what a screen reader hears: each value with its name, each extension's ending with where
    it comes from ("Project web-shop · Branch fix-rounding · From Boxes"). */
export const labelsTitle = (items: readonly LabelItem[]): string => {
  const parts: string[] = [];
  items.forEach((i, n) => {
    parts.push(`${i.name} ${i.value}`);
    const next = items[n + 1];
    if (!next || next.extension !== i.extension) parts.push(`From ${i.extensionTitle}`);
  });
  return parts.join(" · ");
};
