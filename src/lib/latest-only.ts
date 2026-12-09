/**
 * A "latest only" loader for a poll and the reads a screen starts: at most one request in flight, and while
 * it is, any number of asks become exactly one more after it. A slow server therefore never has two reads of
 * the same thing piling up (each answer already reflects everything up to its own read), and a fast one still
 * starts each ask at once. `abort()` drops what is in flight and the ask waiting behind it — a closed pane
 * stops its read — and leaves the loader ready for the next ask.
 *
 * The answer applied is the one the current request returned, in request order; a request the loader aborted
 * never reaches `apply`.
 */
export interface LatestOnly {
  /** Ask for a load. One in flight runs one more after it, never more. */
  trigger(): void;
  /** Drop the running request and the one queued: its answer never applies. Ready for a new trigger. */
  abort(): void;
}

export function latestOnly<T>(opts: {
  load(signal: AbortSignal): Promise<T>;
  apply(value: T): void;
  /** A request that failed on its own; never called for an aborted one. */
  fail?(error: unknown): void;
}): LatestOnly {
  let running = false;
  let queued = false;
  let current: AbortController | null = null;

  const start = () => {
    running = true;
    queued = false;
    const mine = new AbortController();
    current = mine;
    const done = () => {
      // An aborted request may settle long after a newer one started: only the current one may continue.
      if (current !== mine) return;
      running = false;
      current = null;
      if (queued) start();
    };
    opts.load(mine.signal).then(
      (value) => {
        if (current !== mine) return;
        opts.apply(value);
        done();
      },
      (error) => {
        if (current !== mine) return;
        opts.fail?.(error);
        done();
      },
    );
  };

  return {
    trigger() {
      if (running) {
        queued = true;
        return;
      }
      start();
    },
    abort() {
      const wasRunning = current;
      running = false;
      queued = false;
      current = null;
      wasRunning?.abort();
    },
  };
}
