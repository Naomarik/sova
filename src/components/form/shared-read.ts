/**
 * One read shared by every row of a screen that needs it (the worker picker's live model list): the first row to
 * mount makes it, under a root of its own, the rest take the same one, and the last row to go disposes of it, so a
 * screen with many such rows makes one request when it opens and one each time the list changes, never one per row.
 * The next screen to open reads afresh.
 */
import { createRoot } from "solid-js";

export interface SharedRead<T> {
  /** Take the shared read, making it if no row holds it now. */
  acquire(): T;
  /** Give it back; the last one disposes of it. */
  release(): void;
}

export function sharedRead<T>(make: () => T): SharedRead<T> {
  let holders = 0;
  let value: T | undefined;
  let dispose: (() => void) | undefined;
  return {
    acquire() {
      if (holders++ === 0) {
        createRoot((d) => {
          dispose = d;
          value = make();
        });
      }
      return value as T;
    },
    release() {
      if (holders === 0) return;
      if (--holders === 0) {
        dispose?.();
        dispose = undefined;
        value = undefined;
      }
    },
  };
}
