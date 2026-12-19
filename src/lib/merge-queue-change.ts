// The merge queue's change notice: the Solid signal the session view and tab read (merge-queue-client re-exports it),
// and a plain listener list for DOM-free readers such as the Settings screen's live factory, so a queue event
// re-reads the open screen without a reactive effect (and works the same in unit tests and the page).
import { createSignal } from "solid-js";

const [changed, setChanged] = createSignal(0);
/** Bumped after every action and on the feed's `merge_queue` frame: readers reload on it. */
export const mergeChanged = changed;
const listeners = new Set<() => void>();
/** Subscribe to every bump of mergeChanged; answers the unsubscribe. */
export function onMergeChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
export function noteMergeChanged(): void {
  setChanged((n) => n + 1);
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      // a listener's failure never stops the others or the caller
    }
  }
}
