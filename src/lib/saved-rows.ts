// A chat's rows as they are saved during a run, for a list read from its file (the session pane's Gallery): the chat
// on screen says when a message or a tool's result was written, and the list reads again soon after. Only a finished
// message counts, never what streams.

import { createEffect, createSignal, on, onCleanup, untrack } from "solid-js";
import type { SovaEvent } from "../../shared/harness-wire";

/** Whether a live event says a row was just saved: a message written as an entry, or a finished tool (its result is
    written right after). A call another tool made has no row of its own. */
export const savesRow = (ev: SovaEvent): boolean => (ev.type === "message.end" && !!ev.entryId) || (ev.type === "tool.end" && !ev.parentCallId);

const [counts, setCounts] = createSignal<Readonly<Record<string, number>>>({});
/** How many times the chat at `path` said so, since this page opened. */
export const savedRows = (path: string): number => counts()[path] ?? 0;
export const noteSavedRows = (path: string): void => void setCounts((m) => ({ ...m, [path]: (m[path] ?? 0) + 1 }));

/** Rows saved close together become one read, this long after the first of them. */
export const SAVED_READ_MS = 1000;

/**
 * Asks for a read after rows were saved, while the list is watched: one per `waitMs` at most, however fast they come.
 * Unwatched (another tab, a hidden page) it asks for nothing, and catches up at once when watched again.
 * `caughtUp` says a read for another reason has just been asked for, which takes these rows in too.
 */
export function followSavedRows(o: { saved(): number; watched(): boolean; read(): void; waitMs?: number }): { caughtUp(): void } {
  let had = untrack(o.saved);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const caughtUp = () => {
    clearTimeout(timer);
    timer = undefined;
    had = untrack(o.saved);
  };
  const read = () => {
    caughtUp();
    o.read();
  };
  createEffect(
    on([o.watched, o.saved], ([watched, saved], before) => {
      if (!watched) {
        clearTimeout(timer);
        timer = undefined;
      } else if (saved !== had) {
        if (before && !before[0]) read();
        else timer ??= setTimeout(read, o.waitMs ?? SAVED_READ_MS);
      }
    }),
  );
  onCleanup(() => clearTimeout(timer));
  return { caughtUp };
}
