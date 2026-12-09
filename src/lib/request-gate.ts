/**
 * The page's six-requests-per-origin limit is the browser's, not Sova's: background reads (the app's
 * polls and the refreshes a screen runs behind the user) go through this one gate, so they share at
 * most four of the six and a click — New chat, Send, an upload, opening a chat — always finds one
 * free. A read a click starts, and every write, never waits here.
 *
 * The gate knows nothing about fetch: `run` takes the start of one background request and a signal
 * that abandons it while it waits. A queued read that is abandoned never starts; one already running
 * is its own fetch's to stop (the caller passes the signal to `fetch`, which rejects on abort). The
 * queue is first in, first out, so a poll's next read waits its turn, never jumping the line.
 */

/** Background reads allowed at once (of the browser's six requests). */
export const BACKGROUND_READS = 4;

export interface RequestGate {
  /** Start `start` now, or when a slot frees, in ask order. A signal aborted while it waits stops it
      from ever starting. */
  run<T>(start: () => Promise<T>, signal?: AbortSignal): Promise<T>;
  /** The background reads in flight now (tests, and the page's own diagnostics). */
  readonly running: number;
  /** The reads waiting for a slot (tests). */
  readonly waiting: number;
}

const abortReason = (signal: AbortSignal): unknown => signal.reason ?? new DOMException("The read was stopped.", "AbortError");

export function requestGate(limit: number = BACKGROUND_READS): RequestGate {
  let running = 0;
  const waiting: { begin: () => void; signal?: AbortSignal; onAbort?: () => void }[] = [];

  /** Start the next queued reads, while slots are free. */
  const pump = () => {
    while (running < limit && waiting.length) {
      const next = waiting.shift()!;
      if (next.signal && next.onAbort) next.signal.removeEventListener("abort", next.onAbort);
      if (next.signal?.aborted) continue; // given up on after it was queued
      running++;
      next.begin();
    }
  };

  return {
    run<T>(start: () => Promise<T>, signal?: AbortSignal): Promise<T> {
      // An ask already given up on is not a read at all.
      if (signal?.aborted) return Promise.reject(abortReason(signal));
      return new Promise<T>((resolve, reject) => {
        let settled = false;
        const settle = (work: () => void) => {
          if (settled) return;
          settled = true;
          running--;
          try {
            work();
          } finally {
            pump();
          }
        };
        const begin = () => {
          let request: Promise<T>;
          try {
            request = start();
          } catch (error) {
            settle(() => reject(error));
            return;
          }
          request.then(
            (value) => settle(() => resolve(value)),
            (error) => settle(() => reject(error)),
          );
        };
        if (running < limit) {
          running++;
          begin();
          return;
        }
        const entry: { begin: () => void; signal?: AbortSignal; onAbort?: () => void } = { begin, signal };
        if (signal) {
          const onAbort = () => {
            const i = waiting.indexOf(entry);
            if (i >= 0) waiting.splice(i, 1);
            reject(abortReason(signal));
          };
          entry.onAbort = onAbort;
          signal.addEventListener("abort", onAbort, { once: true });
        }
        waiting.push(entry);
      });
    },
    get running() {
      return running;
    },
    get waiting() {
      return waiting.length;
    },
  };
}

/** The page's one gate: every poll and every background refresh shares these four slots. */
export const backgroundReads: RequestGate = requestGate();
