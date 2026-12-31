/** The count phrase a checked mark carries: "1 difference not settled", "2 differences not settled". N counts every open difference on the card, an answered one not applied before a bare landing included. */
export function differencesNotSettled(count: number): string {
  const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return `${n} difference${n === 1 ? "" : "s"} not settled`;
}

/** The line a chat writes with its done mark for differences left open: "checked; 2 differences not settled". */
export function checkedMarkLine(count: number): string {
  return `checked; ${differencesNotSettled(count)}`;
}

/**
 * The line a chat gave with its done mark, when it says the work was checked ("checked; 2 differences not settled",
 * §chat.worktrees/ready-to-land): shown as a sentence of its own, never as something not checked. Undefined for every
 * other line. The rows (src/lib/ready-mark.ts) and the mark's answer (server/ready-to-land.ts) read this one rule; the
 * count phrase is built in one place (differencesNotSettled / checkedMarkLine).
 */
export function checkedLine(said: string): string | undefined {
  const line = said.trim();
  return line.startsWith("checked;") ? `C${line.slice(1)}` : undefined;
}

/** Sova's own counts of the review a done mark needed: promises, and the differences still open. */
export interface ReviewedCounts { matches: number; differs: number; unchecked: number; open: number }
type Verdicts = Omit<ReviewedCounts, "open">;
/** "36 match, 4 differ, 2 couldn't be checked": what isn't 0; "" when all are. */
export const verdictCounts = ({ matches, differs, unchecked }: Verdicts): string =>
  [matches && `${matches} ${matches === 1 ? "matches" : "match"}`, differs && `${differs} ${differs === 1 ? "differs" : "differ"}`, unchecked && `${unchecked} couldn't be checked`].filter(Boolean).join(", ");
/** "Reviewed: 36 match, 4 differ, 2 couldn't be checked." The mark's answer, a branch's row and the Spec tab say it with
 * these words. */
export function reviewedWords(v: Verdicts): string {
  const said = verdictCounts(v);
  if (v.matches && !v.differs && !v.unchecked) return v.matches === 1 ? "Reviewed: it matches." : `Reviewed: all ${v.matches} match.`;
  return said ? `Reviewed: ${said}.` : "Reviewed.";
}
/** The same with the open differences: "… 4 differences are open." */
export const reviewedLine = (c: ReviewedCounts): string => [reviewedWords(c), c.open > 0 && `${c.open} ${c.open === 1 ? "difference is" : "differences are"} open.`].filter(Boolean).join(" ");
