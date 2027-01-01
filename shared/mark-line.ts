import type { MarkCounts } from "./spec-ledger";

/**
 * The line a chat gave with its done mark, when it says the work was checked ("checked; 2 differences not settled",
 * §chat.worktrees/ready-to-land): shown as a sentence of its own, never as something not checked. Undefined for every
 * other line. The rows (src/lib/ready-mark.ts) and the mark's answer (server/ready-to-land.ts) read this one rule.
 * No chat writes one any more: Sova counts the review itself (reviewedLine).
 */
export function checkedLine(said: string): string | undefined {
  const line = said.trim();
  return line.startsWith("checked;") ? `C${line.slice(1)}` : undefined;
}

/** "36 promises match the code, 4 differ, 2 couldn't be checked": what isn't 0; "" when all are. Matching is with what was
 * built, never with what the user agreed: a promise may have been reworded to it. */
export const verdictCounts = ({ matches, differs, unchecked }: Pick<MarkCounts, "matches" | "differs" | "unchecked">): string =>
  [matches && `${matches} ${matches === 1 ? "promise matches" : "promises match"} the code`, differs && `${differs} ${differs === 1 ? "differs" : "differ"}`, unchecked && `${unchecked} couldn't be checked`].filter(Boolean).join(", ");
/** "3 differences from what you agreed": without the last words where one of them is only about wording that is out of date. */
export const differencesOf = (n: number, stale?: boolean): string => `${n} ${n === 1 ? "difference" : "differences"}${stale ? "" : " from what you agreed"}`;
/** What a finished review came to. The mark's answer and the Spec tab say it with these words. `marked`: a branch's row says
 * them as what was so when the chat marked it, since its counts are the mark's and the tab's are of now. */
export function reviewedLine(c: MarkCounts, marked?: boolean): string {
  const still = marked ? "" : "still ", unchecked = c.unchecked + (c.lines ?? 0), all = c.all && !c.open;
  const came = all ? "everything matches what you agreed." : [
    c.open > 0 ? `${differencesOf(c.open, c.stale)} ${c.open === 1 ? "is" : "are"} ${c.stale ? still : ""}open.` : c.settled && !c.earlier && "Nothing is left open.",
    !!c.earlier && `${c.earlier} ${c.earlier === 1 ? "difference from earlier work is" : "differences from earlier work are"} ${still}open.`,
    !!c.choices && `${c.choices} ${c.choices === 1 ? "choice" : "choices"} came out differently.`,
    unchecked > 0 && `${unchecked} couldn't be checked.`, c.journey && "The whole journey couldn't be checked."].filter(Boolean).join(" ");
  if (!marked) return all ? `Reviewed: ${came}` : came ? `Reviewed. ${came}` : "Reviewed.";
  return came ? `Reviewed when marked: ${came[0]!.toLowerCase()}${came.slice(1)}` : "Reviewed when marked.";
}
