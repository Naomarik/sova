// Where a session row's details card sits (components/RowHoverCard.tsx). Pure, so the rule is tested without a DOM.
// From the unfolded width up: just right of the list, centred on the row, kept whole inside the window. Below it the
// list fills the window, so the card is a strip along the bottom edge, or the top when the row is in the lower half,
// never over the row being pointed at.

/** The gap from the list's right edge, and from every window edge. */
export const CARD_GAP = 8;
/** The one width the stylesheet branches on (the folded band ends here). */
export const UNFOLDED_MIN = 768;

export type CardPlace = { kind: "beside"; top: number; left: number } | { kind: "strip"; edge: "top" | "bottom" };

/**
 * The card's place for a row (`row`: its top and bottom in the window), beside a list whose right edge is `listRight`.
 * `narrow`: the window is under UNFOLDED_MIN wide. A card taller than the window starts at the top gap.
 */
export function placeRowCard(
  row: { top: number; bottom: number },
  listRight: number,
  card: { width: number; height: number },
  view: { width: number; height: number },
  narrow: boolean,
): CardPlace {
  const centre = (row.top + row.bottom) / 2;
  if (narrow) return { kind: "strip", edge: centre > view.height / 2 ? "top" : "bottom" };
  const maxTop = Math.max(CARD_GAP, view.height - CARD_GAP - card.height);
  const maxLeft = Math.max(CARD_GAP, view.width - CARD_GAP - card.width);
  return {
    kind: "beside",
    top: Math.round(Math.min(Math.max(centre - card.height / 2, CARD_GAP), maxTop)),
    left: Math.round(Math.min(Math.max(listRight + CARD_GAP, CARD_GAP), maxLeft)),
  };
}
