// The command palette's active row (components/CommandPalette), as one piece of reactive state: held by the row's key,
// never its place, so a list that refreshes under it (a session moving up in Recent, a new one) leaves the same row
// active, or none once it's gone. The arrows, the pointer, Enter and aria-activedescendant all go through it.
// Unit-tested with Solid's reactive build in palette-active.browser.test.ts.

import { createMemo, createSignal, type Accessor } from "solid-js";
import { activeIndexOf, enterTarget, moveActive } from "./palette";

export interface ActiveRow<R extends { key: string; disabled: string | null }> {
  /** The active row's key, or null (reactive). */
  key: Accessor<string | null>;
  /** The active row's place in the rows on show; NO_ROW when none is active or it's gone (reactive). */
  index: Accessor<number>;
  /** The active row on show, if any (reactive). */
  row(): R | undefined;
  /** Make the row at this place active (none past the ends); its key is what's held. */
  setIndex(i: number): void;
  /** Make the row with this key active (the pointer over it). */
  setKey(key: string | null): void;
  /** ↓ (1) or ↑ (-1) from the active row, wrapping; the new place. */
  move(dir: 1 | -1): number;
  /** The row Enter acts on: the active one, if it can act. */
  enterRow(): R | null;
}

/** The active row over `shown`, the rows on show in order. */
export function activeRowOf<R extends { key: string; disabled: string | null }>(shown: Accessor<readonly R[]>): ActiveRow<R> {
  const [key, setKey] = createSignal<string | null>(null);
  const index = createMemo(() => activeIndexOf(shown(), key()));
  const setIndex = (i: number) => void setKey(shown()[i]?.key ?? null);
  return {
    key,
    index,
    row: () => shown()[index()],
    setIndex,
    setKey: (k) => void setKey(k),
    move(dir) {
      const i = moveActive(index(), shown().length, dir);
      setIndex(i);
      return i;
    },
    enterRow: () => enterTarget(shown(), index()),
  };
}
