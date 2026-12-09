// When a session row's details card opens and closes (components/RowHoverCard.tsx). Pure: rows are opaque keys and
// the clock is passed in, so every rule is tested with a fake clock. The DOM side turns pointer and focus events
// into the calls below and ignores touch and pen (they never reach here).
//
// - A row opens after the pointer, or keyboard focus, rests on it for CARD_REST_MS: sweeping or Tabbing down the list
//   shows nothing, since each new row starts the wait again.
// - Once a card is open, moving to another row swaps it at once, and for CARD_GRACE_MS after the pointer or focus
//   left a row the next row opens with no wait, so reading down the list never waits on each row.
// - A press on a row closes its card and keeps it away until the pointer leaves that row (finding: a click opens
//   the chat while the pointer still rests on the row).
// - Every other close (scroll, Escape, a menu or dialog, a blur, the switch turned off, …) is `close()`, which keeps
//   no grace: the next row waits its rest again.

/** How long the pointer or focus rests on a row before its card opens. */
export const CARD_REST_MS = 500;
/** After a card closed because its row was left, how long the next row opens with no wait. */
export const CARD_GRACE_MS = 300;

export interface CardClock {
  now(): number;
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export const realClock: CardClock = {
  now: () => Date.now(),
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface RowCardControl<R> {
  /** The pointer (a mouse) or keyboard focus (:focus-visible) arrived on a row. */
  enter(row: R): void;
  /** The pointer or focus left a row for somewhere that is no row. `pointer`: it was the mouse that left. */
  leave(row: R, pointer: boolean): void;
  /** A press on a row (a click, a drag, a hold): close, and stay away from it until the pointer leaves it. */
  press(row: R): void;
  /** Close for any other reason; the next row waits its full rest. */
  close(): void;
  /** The row whose card is open, or null. */
  open(): R | null;
  dispose(): void;
}

export function createRowCardControl<R>(onChange: (open: R | null) => void, clock: CardClock = realClock): RowCardControl<R> {
  let open: R | null = null;
  let pending: R | null = null;
  let timer: unknown = null;
  let suppressed: R | null = null;
  /** When a card last closed because its row was left: the grace runs from here. */
  let leftAt = Number.NEGATIVE_INFINITY;

  const cancel = () => {
    if (timer !== null) clock.clear(timer);
    timer = null;
    pending = null;
  };
  const show = (row: R | null) => {
    if (open === row) return;
    open = row;
    onChange(row);
  };

  return {
    enter(row) {
      if (row === suppressed) return;
      // Reaching any other row ends the press's hold on the one pressed.
      suppressed = null;
      if (open === row || pending === row) return;
      cancel();
      if (open !== null || clock.now() - leftAt < CARD_GRACE_MS) {
        show(row);
        return;
      }
      pending = row;
      timer = clock.set(() => {
        timer = null;
        pending = null;
        show(row);
      }, CARD_REST_MS);
    },
    leave(row, pointer) {
      if (pointer && row === suppressed) suppressed = null;
      if (pending === row) cancel();
      if (open === row) {
        leftAt = clock.now();
        show(null);
      }
    },
    press(row) {
      cancel();
      suppressed = row;
      leftAt = Number.NEGATIVE_INFINITY;
      show(null);
    },
    close() {
      cancel();
      leftAt = Number.NEGATIVE_INFINITY;
      show(null);
    },
    open: () => open,
    dispose() {
      cancel();
      open = null;
    },
  };
}
