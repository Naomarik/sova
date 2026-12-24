// An extension's request that one of its places be read again (§app.extensions/read-again), as the session feed brings
// it to an open page. A place that asks extensions listens here and asks again by its own rules; the frame carries no
// content. DOM- and Solid-free.
import type { ReadAgainFeed, ReadAgainScreen } from "../../shared/extension-read-again";

/** Requests this close together are one ask: a burst costs the extension one read. */
export const READ_AGAIN_SETTLE_MS = 250;

const listeners = new Set<(m: ReadAgainFeed) => void>();

/** A frame of the feed's. */
export function noteReadAgain(m: ReadAgainFeed): void {
  for (const fn of [...listeners]) fn(m);
}

const missed = new Set<() => void>();
/** The feed came back after a gap: a request sent meanwhile never reached this page, and nothing says whether one was. */
export function noteReadAgainGap(): void {
  for (const fn of [...missed]) fn();
}
/** `fn` after such a gap: a place asks its extensions once, so none keeps what a lost request would have changed.
    Returns the unsubscribe. */
export function onReadAgainGap(fn: () => void): () => void {
  missed.add(fn);
  return () => void missed.delete(fn);
}

/**
 * `ask(extension)` when an extension asks for `place` to be read again in the session `session()` names now (or in every
 * one), once per extension per READ_AGAIN_SETTLE_MS. Returns the unsubscribe.
 */
export function onReadAgain(place: ReadAgainScreen, session: () => string | undefined, ask: (extension: string) => void, settleMs = READ_AGAIN_SETTLE_MS): () => void {
  const waiting = new Map<string, ReturnType<typeof setTimeout>>();
  const hear = (m: ReadAgainFeed) => {
    if (m.place !== place || (m.session !== undefined && m.session !== session()) || waiting.has(m.extension)) return;
    waiting.set(
      m.extension,
      setTimeout(() => {
        waiting.delete(m.extension);
        ask(m.extension);
      }, settleMs),
    );
  };
  listeners.add(hear);
  return () => {
    listeners.delete(hear);
    for (const t of waiting.values()) clearTimeout(t);
    waiting.clear();
  };
}
