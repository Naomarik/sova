/**
 * Item 146: the card grid's keyboard and tab-stop index math, DOM-free (CompositeGrid, src/components/form/composite-grid.tsx,
 * feeds it the rendered cards' tops and keys). Matching today's Settings → Themes (bffc7920f:src/components/ThemesSettings.tsx:34-45,
 * 117-121, 143-181): one tab stop per grid — the checked usable option, else the first usable; broken options are skipped
 * (indexes count usable options only); Left/Right step one and wrap; Up/Down step one rendered row (its column count is
 * how many cards share the first card's top edge) and stop at the edges; Home/End go to the first and last usable.
 */
/**
 * The index (among usable options) of the grid's one tab stop: the checked usable option when it is usable, else the
 * first usable option (0), else -1 when none is usable.
 */
export function gridTabStop(count: number, checkedIndex: number): number {
  if (count <= 0) return -1;
  return checkedIndex >= 0 && checkedIndex < count ? checkedIndex : 0;
}

/**
 * The next usable index for a key, or null when nothing moves (an unknown key, no usable option, or an Up/Down at the
 * grid's edge — it stays, never wraps to another column): Left/Right step one and wrap; Up/Down step `columns` cards
 * (the rendered row's width) and stop at the edges; Home first, End last.
 */
export function gridNextIndex(key: string, index: number, count: number, columns: number): number | null {
  if (count <= 0) return null;
  const here = Math.min(count - 1, Math.max(0, index));
  const cols = Math.max(1, columns);
  switch (key) {
    case "ArrowRight":
      return (here + 1) % count;
    case "ArrowLeft":
      return (here - 1 + count) % count;
    case "ArrowDown": {
      const to = here + cols;
      return to < count ? to : null;
    }
    case "ArrowUp": {
      const to = here - cols;
      return to >= 0 ? to : null;
    }
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/**
 * The grid's column count as rendered: how many usable cards share the first card's top edge (`offsetTop`), at least 1.
 * With no rendered tops (a server render, where offsetTop is undefined for every card) every top equals the first, so
 * the count is the number of cards, as today's columnsOf read it.
 */
export function columnsFromTops(tops: readonly (number | undefined)[]): number {
  if (tops.length === 0) return 1;
  const first = tops[0];
  let n = 0;
  for (const t of tops) {
    if (t === first) n++;
    else break;
  }
  return Math.max(1, n);
}
