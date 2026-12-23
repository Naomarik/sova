// The rules behind a Show in Chat landing (lib/jump `jumpToTarget`): where a list holds a row and what
// hides it there, and where on screen the thing landed on goes and stays. No DOM, no Solid: Thread.tsx
// opens what these say and does the scrolling.

import { rowIndexFor } from "./tail-render";

/** A row's place in a transcript's list: among the rows it shows (`unfold`: the folded run of work it
    is a step of, by the run's key), or among the ones the hide settings took out (one disclosure). */
export type RowPlace = { in: "shown"; id: string; at: number; unfold?: string } | { in: "hidden"; id: string };

/**
 * Where the list holds `rowId`. The row itself is looked for among the shown and the hidden rows before
 * any other row of its entry is taken for it: a reply's text never stands in for the hidden step beside
 * it. Null: the list has no row of that entry. `foldedRun` gives the key of the folded run a shown row
 * is in, if any.
 */
export function placeOfRow(
  rowId: string,
  shown: readonly (string | null)[],
  hidden: readonly (string | null)[],
  foldedRun: (id: string) => string | undefined,
): RowPlace | null {
  const colon = rowId.indexOf(":");
  for (const id of colon < 0 ? [rowId] : [rowId, rowId.slice(0, colon)]) {
    const own = (ids: readonly (string | null)[]) => {
      const i = rowIndexFor(ids, id);
      // `rowIndexFor` falls back to the block's entry itself: here that waits for the hidden rows' turn.
      return i >= 0 && (ids[i] === id || ids[i]!.startsWith(`${id}:`)) ? i : -1;
    };
    const at = own(shown);
    if (at >= 0) {
      const unfold = foldedRun(shown[at]!);
      return { in: "shown", id: shown[at]!, at, ...(unfold !== undefined ? { unfold } : {}) };
    }
    const h = own(hidden);
    if (h >= 0) return { in: "hidden", id: hidden[h]! };
  }
  return null;
}

/** The air kept between a landing and the view's edge. */
export const LAND_EDGE_PX = 16;

/** How far below the view's top something `height` tall lands: in the middle, or by its top when the view
    can't hold it whole. `cover`: how much of the view's top something lies over (a sticky banner). */
export const landingOffset = (height: number, view: number, cover = 0): number => Math.max(cover + LAND_EDGE_PX, (view - height) / 2);

/** Where it is held once it stands at `height` (a drawing that mounted, a picture that loaded): where it
    landed (nearer the edge than LAND_EDGE_PX at the top of the rows), moved up only as far as it takes to
    stay whole in the view, never past its own top. */
export const heldOffset = (offset: number, height: number, view: number, cover = 0): number =>
  Math.max(Math.min(offset, cover + LAND_EDGE_PX), Math.min(offset, view - LAND_EDGE_PX - height));
