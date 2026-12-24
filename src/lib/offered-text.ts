/**
 * Text someone other than the user offers for the message box: what a card's view stages
 * (§chat.transcript-cards/view-api). This is the one guard for it, and the only maker of an OfferedText, the type the way
 * in takes. What it lets through is never a command, never reads as the user's word to land and never as a pick of theirs
 * on a card or an alignment: Sova's own recognisers say so (land-word.ts), so the two can't drift apart. A view may stage
 * code, so its text goes in as it is. Text Sova itself puts in the box (its own cards' choices) isn't offered text.
 */
import { linesOf, pickLine, saysLanding } from "../../pi-config/extensions/worktrees/land-word.ts";

declare const offered: unique symbol;
export type OfferedText = string & { readonly [offered]: true };
export type Offered = { ok: true; text: OfferedText } | { ok: false; error: string };

/** Whether a line is a pick's, or looks like one: what no one sees in it, and a list marker, a quote mark or any other sign
 *  before its first word, make no difference. */
const looksPicked = (line: string): boolean =>
  !!pickLine(line.replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "").replace(/^(?:[^\p{L}\p{N}]|(?:\p{N}+|\p{L})[.)\]]\s)+/u, ""));

/** The text as it is, or why it may not go in the box. */
export function offeredText(text: string): Offered {
  if (!text.trim()) return { ok: false, error: "text must be some text." };
  if (/^[\s\p{Default_Ignorable_Code_Point}]*[/!]/u.test(text)) return { ok: false, error: 'text can\'t start with "/" or "!": it would be a command.' };
  if (saysLanding(text)) return { ok: false, error: "text can't say to land or merge, or to skip the specs or the review: only the user types that." };
  if (linesOf(text).some(looksPicked)) return { ok: false, error: 'text can\'t have a line that starts with "al_N:" or "cd_N:": Sova writes that for what the user picked.' };
  return { ok: true, text: text as OfferedText };
}
