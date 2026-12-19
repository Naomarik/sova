/**
 * The state a Settings form keeps, as cells: a value you get and set. The page hands the form Solid's signals
 * (src/lib/settings-kit/solid.ts), so a row redraws as the form changes; the proof and the unit tests hand it plain
 * cells. The form's code is the same in both (rule R2): no DOM, no Solid here.
 */
export interface Cell<T> {
  get(): T;
  set(value: T): void;
}

export interface Cells {
  cell<T>(initial: T): Cell<T>;
  /** Run `fn` without tracking what it reads (a write inside a reactive read). Plain cells just run it. */
  untracked<T>(fn: () => T): T;
}

/** Cells that are only values: for the proof, the tests and any caller with no page. */
export const plainCells: Cells = {
  cell<T>(initial: T): Cell<T> {
    let value = initial;
    return {
      get: () => value,
      set: (next) => {
        value = next;
      },
    };
  },
  untracked: (fn) => fn(),
};
