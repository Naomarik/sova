import { alignMenuRows, isOpenDoc, liveCount, openCount, questionStateOf, type AlignEntry } from "./align";
import type { AlignDocInfo, ContextInfo } from "../../shared/protocol";
import type { CardInfo } from "../../shared/transcript-cards";
import { cardHeading } from "./card-heading";
import { contextStep, formatPercent, formatTokens } from "./context";

/**
 * The composer's waiting badge and its dialog (§chat.composer/waiting-badge,
 * §chat.composer/waiting-dialog): what in this chat waits for the user's answer, its open
 * alignments and its open option cards. Pure: counts, the ring's geometry, the numeral, the names.
 */

export interface WaitingCounts {
  /** Open alignments on the branch, a card of differences left out. */
  alignments: number;
  /** Their decided live questions. */
  decided: number;
  /** All their live (not dropped) questions. */
  total: number;
  /** Their open (undecided) questions. */
  open: number;
  /** Open option cards: offer cards, or the Overseer's open cards. */
  cards: number;
}

/** The open alignments that wait: never a card of differences, which is optional (§chat.alignment/session-mark). */
const waits = (e: AlignEntry): boolean => isOpenDoc(e.doc) && !e.doc.differences;

export function waitingCounts(entries: readonly AlignEntry[], cards: number): WaitingCounts {
  const docs = entries.filter(waits).map((e) => e.doc);
  const total = docs.reduce((n, d) => n + liveCount(d), 0);
  const open = docs.reduce((n, d) => n + openCount(d), 0);
  return { alignments: docs.length, decided: total - open, total, open, cards };
}

/**
 * How the badge draws: not there (nothing waiting and no context reading), the context alone (the
 * ring and its arc: nothing waits), cards only (the ring and the numeral), faded (open alignments,
 * nothing undecided, no card) or full. The context arc draws in every look that shows.
 */
export type WaitingLook = "hidden" | "context" | "cards" | "faded" | "full";

export function waitingLook(c: WaitingCounts, reading = false): WaitingLook {
  if (c.alignments === 0) return c.cards > 0 ? "cards" : reading ? "context" : "hidden";
  return c.open === 0 && c.cards === 0 ? "faded" : "full";
}

/** The ring: r 14, a 270° arc open at the bottom (the reference glyph's numbers). */
export const RING_R = 14;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RING_R;
export const RING_ARC = RING_CIRCUMFERENCE * 0.75;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The share of the context window used, 0 to 1: 0 with no reading or no window. */
export function contextFraction(ctx: ContextInfo | null | undefined): number {
  if (!ctx || !ctx.window || ctx.window <= 0) return 0;
  return Math.max(0, Math.min(1, ctx.tokens / ctx.window));
}

/** The arc's length on a ring whose open 270° is `arc` long: the context window used. */
export const contextArc = (ctx: ContextInfo | null | undefined, arc = RING_ARC): number => contextFraction(ctx) * arc;

/** The arc's step class (warn from 80%, error from 95%), as the head gauge's. */
export const arcStep = (ctx: ContextInfo | null | undefined): "" | "context-warn" | "context-error" => (ctx && ctx.window ? contextStep(ctx.tokens, ctx.window) : "");

/** The glyph's context words: "Context: 24% used, as of the last reply". */
export function contextClause(ctx: ContextInfo): string {
  if (!ctx.window) return `Context: ${formatTokens(ctx.tokens)} tokens, as of the last reply`;
  return `Context: ${formatPercent(ctx.tokens, ctx.window)}% used, as of the last reply`;
}

/**
 * The session row's glyph (the composer's, smaller): r 9.2 in a 22-unit box, the same open 270°.
 * One unit is one pixel at its drawn size.
 */
export const ROW_R = 9.2;
export const ROW_CIRCUMFERENCE = 2 * Math.PI * ROW_R;
export const ROW_ARC = ROW_CIRCUMFERENCE * 0.75;

/** The row glyph's number size in px: the composer glyph's number at the row ring's scale (its size
    × ROW_R / RING_R), so both read alike: 9.2 for one digit, 7.56 for two, 6.05 for "99+". */
export const rowCountSize = (n: number): number => Math.round((countSize(n) * ROW_R) / RING_R * 100) / 100;

/** The sidebar sigil's drawn size in px: the row glyph's 22-unit box drawn smaller, so the time column under the
    time is narrower. The Agents board's and the project Sessions tab's glyphs stay 22px. */
export const SIGIL_PX = 18;

/** The sigil's number, in the glyph's units, at the size it is drawn on the 22px glyph: the ring shrinks, the number
    doesn't (9.2px for one digit, 7.56 for two, 6.05 for "99+"), so it stays legible. */
export const sigilCountSize = (n: number): number => Math.round(((rowCountSize(n) * 22) / SIGIL_PX) * 100) / 100;

/** The row glyph's words, for its title and accessible name: "Context: 24% used, as of the last reply · 4 open questions"; "" with neither.
    Given open alignments with nothing undecided (the sidebar's sigil, its dots alone): "1 alignment open, all decided". */
export function rowGlyphLabel(ctx: ContextInfo | null | undefined, questions: number, alignments = 0): string {
  const parts: string[] = [];
  if (ctx) parts.push(contextClause(ctx));
  if (questions > 0) parts.push(plural(questions, "open question"));
  else if (alignments > 0) parts.push(`${plural(alignments, "alignment")} open, all decided`);
  return parts.join(" · ");
}

/** The composer glyph's dots at the row ring's scale: the same place under the ring, the same spacing, one per open
    alignment (the sidebar's sigil; the Agents board's glyph draws none). */
const ROW_SCALE = ROW_R / RING_R;
const hundredths = (n: number) => Math.round(n * 100) / 100;
export const ROW_DOT_Y = hundredths(17 * ROW_SCALE);
export const ROW_DOT_R = hundredths(2 * ROW_SCALE);
export const rowDotXs = (n: number): number[] => dotXs(n).map((x) => hundredths(x * ROW_SCALE));

/** A dash array as the SVG takes it, to two decimals. */
export const dash = (len: number, circumference = RING_CIRCUMFERENCE): string => `${len.toFixed(2)} ${circumference.toFixed(2)}`;

/** The middle number as drawn: the count, "99+" above 99, nothing at 0 (left out). */
export const countText = (n: number): string => (n <= 0 ? "" : n > 99 ? "99+" : String(n));

/** The middle number's size in the glyph's units: 14, 11.5 for two digits, 9.2 for "99+". */
export const countSize = (n: number): number => (n > 99 ? 9.2 : n >= 10 ? 11.5 : 14);

/** Its baseline below the centre: 0.36 × its size, to one decimal. */
export const countY = (n: number): number => Math.round(countSize(n) * 3.6) / 10;

const NUMERALS = ["", "I", "II", "III", "IV"] as const;

/** The option cards' numeral: I, II, III, IV, then V+; "" at 0 (left out). */
export function cardNumeral(n: number): string {
  if (n <= 0) return "";
  return n < 5 ? NUMERALS[n]! : "V+";
}

/** The dots' x positions: one per open alignment, centred, 6 units apart (closer past 6, so they
    stay inside the ring's width). */
export function dotXs(n: number): number[] {
  if (n <= 0) return [];
  const gap = n > 6 ? 30 / (n - 1) : 6;
  return Array.from({ length: n }, (_, i) => Math.round((i - (n - 1) / 2) * gap * 100) / 100);
}

/** The badge's accessible name: "Context: 24% used, as of the last reply · 3 questions open in 2
    alignments, 1 card waiting — show what's waiting"; the context clause alone with nothing to list. */
export function waitingLabel(c: WaitingCounts, ctx?: ContextInfo | null): string {
  const parts: string[] = [];
  if (c.alignments > 0) {
    const where = plural(c.alignments, "alignment");
    if (c.open > 0) parts.push(`${plural(c.open, "question")} open in ${where}`);
    else if (c.total > 0) parts.push(`All questions decided in ${where}`);
    else parts.push(`${where} open`);
  }
  if (c.cards > 0) parts.push(`${plural(c.cards, "card")} waiting`);
  if (parts.length === 0) return `${ctx ? contextClause(ctx) : "Nothing waiting"} — show what's waiting`;
  return `${ctx ? `${contextClause(ctx)} · ` : ""}${parts.join(", ")} — show what's waiting`;
}

/** The dialog's alignments: those with an open question first, each group the last touched first. */
export const waitingAlignments = (entries: readonly AlignEntry[]): AlignEntry[] => alignMenuRows(entries.filter(waits));

/** The topic of a document's next open question, in question order; undefined when none is open. */
export function nextOpenTopic(doc: Pick<AlignDocInfo, "questions">): string | undefined {
  return doc.questions.find((q) => questionStateOf(q) === "open")?.topic;
}

/** An alignment's line in the dialog: its meter's numbers and its next question's words. */
export function alignmentLine(doc: AlignDocInfo): { decided: number; live: number; next: string } {
  const live = liveCount(doc);
  const topic = nextOpenTopic(doc);
  return { decided: live - openCount(doc), live, next: topic ? `Next: ${topic}` : "All decided" };
}

/** Newest first, by the time each was shown (ISO strings sort as times). */
export function newestFirst<T extends { at?: string }>(cards: readonly T[]): T[] {
  return [...cards].map((c, i) => ({ c, i })).sort((a, b) => (b.c.at ?? "").localeCompare(a.c.at ?? "") || b.i - a.i).map((x) => x.c);
}

/** The dialog's title: "Waiting on you · 3"; no count when nothing waits. */
export const waitingTitle = (items: number): string => (items > 0 ? `Waiting on you · ${items}` : "Waiting on you");

/** An extension's card in this chat that waits for your answer, as the dialog lists it. */
export interface WaitingExtensionCard {
  id: string;
  title: string;
  /** The extension's title. */
  from: string;
  at: string;
}

/**
 * The extensions' cards that wait for an answer: open, answerable, and a Needs You item (§chat.transcript-cards/answering),
 * so not one whose extension isn't active (`down`: off, gone, blocked) or, for a view, reads Changed.
 */
export function waitingExtensionCards(cards: readonly CardInfo[], of: { owner(type: string): { id: string; title: string } | undefined; down(type: string): boolean; changed(extension: string): boolean }): WaitingExtensionCard[] {
  return cards.flatMap((c) => {
    const ext = of.owner(c.type);
    if (!ext || c.state !== "open" || c.answerMode === "none" || of.down(c.type) || (c.draws === "view" && of.changed(ext.id))) return [];
    return [{ id: c.id, title: cardHeading(c), from: ext.title, at: c.at }];
  });
}
