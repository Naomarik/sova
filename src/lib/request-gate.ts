/**
 * The page's six-requests-per-origin limit is the browser's, not Sova's: background reads (the app's
 * polls and the refreshes a screen runs behind the user) go through this one gate, so they share at
 * most four of the six and a click — New chat, Send, an upload, opening a chat — always finds one
 * free. A read a click starts, and every write, never waits here.
 *
 * A read is gated at exactly ONE level: a wrapper that holds a slot while its inner read waits for one
 * takes two, and four of those queued behind a full gate never finish. So a timer that wraps a gated
 * `load` is not itself wrapped, and a poll's own reads are asked of the gate once.
 *
 * The gate knows nothing about fetch: `run` takes the start of one background request and a signal
 * that abandons it while it waits. A queued read that is abandoned never starts; one already running
 * is its own fetch's to stop (the caller passes the signal to `fetch`, which rejects on abort). The
 * queue is first in, first out, so a poll's next read waits its turn, never jumping the line — except
 * a read asked with `front`, which is the page's own list and takes the next free slot ahead of them.
 */

/** Background reads allowed at once (of the browser's six requests). */
export const BACKGROUND_READS = 4;

export interface RequestGate {
  /** Start `start` now, or when a slot frees, in ask order — or ahead of every queued read with
      `front` (the session list, the page's own screen). A signal aborted while it waits stops it from
      ever starting. `start` may answer with a value, not only a promise: either way its slot comes
      back, so a read that answers nothing cannot lose one. */
  run<T>(start: () => T | Promise<T>, signal?: AbortSignal, opts?: { front?: boolean }): Promise<T>;
  /** The background reads in flight now (tests, and the page's own diagnostics). */
  readonly running: number;
  /** The reads waiting for a slot (tests). */
  readonly waiting: number;
}

const abortReason = (signal: AbortSignal): unknown => signal.reason ?? new DOMException("The read was stopped.", "AbortError");

export function requestGate(limit: number = BACKGROUND_READS): RequestGate {
  let running = 0;
  const waiting: { begin: () => void; signal?: AbortSignal; onAbort?: () => void; front?: boolean }[] = [];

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
    run<T>(start: () => T | Promise<T>, signal?: AbortSignal, opts?: { front?: boolean }): Promise<T> {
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
            // Inside the try, and through Promise.resolve: a start that throws, or one that answers
            // without a promise at all (a function that returned early), still gives its slot back. A
            // slot lost here is lost for the page's lifetime — four of them and no background read starts.
            request = Promise.resolve(start());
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
        const entry: { begin: () => void; signal?: AbortSignal; onAbort?: () => void; front?: boolean } = { begin, signal, front: opts?.front };
        if (signal) {
          const onAbort = () => {
            const i = waiting.indexOf(entry);
            if (i >= 0) waiting.splice(i, 1);
            reject(abortReason(signal));
          };
          entry.onAbort = onAbort;
          signal.addEventListener("abort", onAbort, { once: true });
        }
        // A priority ask goes to the head of the line — behind the priority asks already there, so they keep
        // their ask order — and ahead of every ordinary read. It starts only when a slot frees like any other.
        if (opts?.front) {
          let at = 0;
          while (at < waiting.length && waiting[at]!.front) at++;
          waiting.splice(at, 0, entry);
        } else waiting.push(entry);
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

/** Run `read` on a timer through the gate, with at most one read waiting: a tick while the last read still
    waits keeps its place in line and runs instead of it, so a poll cannot fall behind the queue. Returns the
    stopper (call it in `onCleanup`). The caller keeps any visibility check inside `read`. */
export function pollEvery(read: () => unknown, ms: number): () => void {
  const reads = pollReads();
  const timer = setInterval(() => void reads.run(async () => read()), ms);
  return () => {
    reads.stop();
    clearInterval(timer);
  };
}

export interface PollReads {
  /** Read once through the gate, or null when a newer ask (or `stop`) took this ask's place while it waited: a
      poll's superseded ask has nothing to say, so it is never an error. A read already running finishes. */
  run<T>(start: () => T | Promise<T>): Promise<T | null>;
  /** The poll's owner is gone: withdraw the read still waiting, and start nothing more. */
  stop(): void;
}

/** One poll's reads: through the page's gate, with at most ONE waiting — and that one keeps its place in line.
    A tick while the poll's read still waits does not ask the gate again (asking again would put the poll at the
    back of the line, so a poll that ticks faster than the queue drains would never read at all): the newest
    tick's `start` is what the waiting entry runs when its turn comes, and the tick it replaced resolves null.
    A tick while the poll's read is running asks normally and never stops the running one. */
export function pollReads(): PollReads {
  /** This poll's read that is asked of the gate and has not started: its place in line. */
  interface Entry {
    /** The read it runs: the newest tick's. */
    start: () => unknown;
    /** The ask this entry's answer settles; null once a newer tick took its place. */
    owner: { resolve(value: unknown): void; reject(error: unknown): void } | null;
    /** Withdraws the entry from the gate's queue (`stop`): it never starts. */
    withdraw: AbortController;
  }
  let waiting: Entry | null = null;
  let stopped = false;
  const dropped = (err: unknown) => (err as { name?: unknown } | null)?.name === "AbortError";
  const forget = (entry: Entry) => {
    if (waiting === entry) waiting = null;
  };
  return {
    run<T>(start: () => T | Promise<T>): Promise<T | null> {
      if (stopped) return Promise.resolve(null);
      if (waiting) {
        // Its turn is still to come: the newest read rides this place in line, and the tick it replaced
        // has nothing to say.
        const entry = waiting;
        const replaced = entry.owner;
        entry.start = start;
        const next = new Promise<T | null>((resolve, reject) => {
          entry.owner = { resolve: (value) => resolve(value as T | null), reject };
        });
        replaced?.resolve(null);
        return next;
      }
      const entry: Entry = { start, owner: null, withdraw: new AbortController() };
      const ask = new Promise<T | null>((resolve, reject) => {
        entry.owner = { resolve: (value) => resolve(value as T | null), reject };
      });
      waiting = entry;
      backgroundReads
        .run(() => {
          forget(entry); // its turn came: not waiting any more, whatever it answers
          return entry.start();
        }, entry.withdraw.signal)
        .then(
          (value) => entry.owner?.resolve(value),
          (error) => {
            forget(entry);
            if (dropped(error)) entry.owner?.resolve(null);
            else entry.owner?.reject(error);
          },
        );
      return ask;
    },
    stop() {
      stopped = true;
      const entry = waiting;
      waiting = null;
      if (!entry) return;
      // Withdrawing is the signal's: the entry never starts, and the ask it served has nothing to say.
      entry.withdraw.abort();
      entry.owner?.resolve(null);
      entry.owner = null;
    },
  };
}

/** A background read with a bounded wait in line: through the gate — at the FRONT of the line, like the list's own
    reads — but sent anyway after `ms` waiting. The page is its list: four reads that never answer must not keep it
    off the screen. It is five requests at most, never six: the escape is this one read, and ListReads sends one read
    at a time (a stalled one is aborted before the next is asked), so two escaped reloads are never open at once.
    Withdrawing the gate entry before going anyway keeps it one read, never two; once its turn came, the gate's
    answer is the only one. */
export async function runWithin<T>(start: () => T | Promise<T>, signal: AbortSignal | undefined, ms: number, gate: RequestGate = backgroundReads): Promise<T> {
  const held = new AbortController();
  const forward = () => held.abort(signal?.reason);
  signal?.addEventListener("abort", forward, { once: true });
  let began = false;
  let goingAnyway = false;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve, reject) => {
    deadline = setTimeout(() => {
      deadline = undefined;
      if (began) return; // its turn came, so the gate's promise is the answer
      goingAnyway = true;
      held.abort(); // out of the queue first: one read, never two
      try {
        resolve(start());
      } catch (err) {
        reject(err);
      }
    }, ms);
  });
  const gated = gate
    .run(() => {
      began = true;
      if (deadline !== undefined) clearTimeout(deadline); // started in time: nothing goes anyway
      return start();
    }, held.signal, { front: true })
    // The AbortError of our own withdrawal is not an answer: the read sent anyway is.
    .catch((err) => (goingAnyway ? late : Promise.reject(err)));
  try {
    return await Promise.race([gated, late]);
  } finally {
    if (deadline !== undefined) clearTimeout(deadline);
    signal?.removeEventListener("abort", forward);
  }
}
