// The session list's full reads (GET /api/sessions), one at a time. Pure: no DOM, no Solid
// (list-reads.test.ts drives it with a fake clock).
//
// On a slow link one read takes longer than the gap between the things that ask for one (focus,
// the feed socket reopening, feed nudges, this tab's own actions). Sent as they come, each new read
// replaced the last before it landed, and the list never arrived. So:
//
// - Single flight: a read asked for while one runs is sent once, after it, however many asked.
// - A finished read always lands, whoever asked since: an answer is never thrown away for a newer
//   question, so the first list shows as soon as the first read finishes.
// - A read that is replaced (`replace`: what it asks for changed) or hangs is aborted, never left
//   running beside its successor.
// - Hanging is measured as no byte for `stallMs` (from the send, the headers, or the last chunk the
//   caller reports), not as total time: a big list on a slow link keeps arriving and is kept.
//   A hung read is sent again at once, up to `maxStalls` times in a row, then fails.
// - `slow` turns on when a read (and its retries) has run `slowMs` without landing, so the page can
//   say "Still loading…" instead of showing placeholder rows for ever.
// - A request may say a recent read covers it (`within`): one started that many ms ago or later,
//   running or landed. One return to the page (focus, the tab shown, the socket reopening) is then
//   one read, not one per event.

export interface ListReadTimers {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** What a read is given: its abort signal, and `progress()` to call whenever bytes arrive. */
export interface ListReadIo {
  signal: AbortSignal;
  progress(): void;
}

export interface ListReadsOptions<T> {
  /** Send one read; reject on failure. Call `io.progress()` on the headers and on each chunk. */
  read(io: ListReadIo): Promise<T>;
  /** A read's answer. Every finished read lands, one at a time, in the order they were sent. */
  land(answer: T): void;
  /** A read failed (or hung `maxStalls + 1` times in a row). */
  fail(err: unknown): void;
  /** No byte for this long: the read is aborted and sent again. */
  stallMs?: number;
  /** Hung reads sent again in a row before the last one fails. */
  maxStalls?: number;
  /** A read (with its retries) has run this long without landing: `onSlow(true)`. */
  slowMs?: number;
  /** Turns true at `slowMs`, false again when the read lands or fails. */
  onSlow?(slow: boolean): void;
  timers?: ListReadTimers;
}

/** No byte for this long and the read is sent again: a server rebuilding a cold list answers well inside it. */
export const LIST_STALL_MS = 20_000;
/** Hung reads sent again in a row before giving up. */
export const LIST_MAX_STALLS = 2;
/** After this long without a list, the list says it is still loading. */
export const LIST_SLOW_MS = 8_000;

/** The read that failed by hanging: nothing arrived for `stallMs`, `maxStalls + 1` times in a row. */
export class ListStallError extends Error {
  constructor(readonly tries: number) {
    super("The session list didn't arrive.");
  }
}

interface Attempt {
  ctrl: AbortController;
  startedAt: number;
}

const realTimers: ListReadTimers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export class ListReads<T> {
  private current: Attempt | null = null;
  /** Someone asked while a read ran: one more goes after it. */
  private dirty = false;
  /** When the last read (running or landed) was sent, for `within`. */
  private lastStart = -Infinity;
  private stalls = 0;
  private stallTimer: unknown = null;
  private slowTimer: unknown = null;
  private slowOn = false;
  private disposed = false;
  private readonly timers: ListReadTimers;
  private readonly stallMs: number;
  private readonly maxStalls: number;
  private readonly slowMs: number;
  /** Reads sent, aborts made (tests, measurement). */
  sent = 0;
  aborted = 0;

  constructor(private readonly opts: ListReadsOptions<T>) {
    this.timers = opts.timers ?? realTimers;
    this.stallMs = opts.stallMs ?? LIST_STALL_MS;
    this.maxStalls = opts.maxStalls ?? LIST_MAX_STALLS;
    this.slowMs = opts.slowMs ?? LIST_SLOW_MS;
  }

  /** A read is running. */
  get busy(): boolean {
    return this.current !== null;
  }

  /** The list says it is still loading (`slowMs` passed with a read running). */
  get slow(): boolean {
    return this.slowOn;
  }

  /**
   * Ask for a read. With one running, it goes once after it. `within`: a read sent at most that
   * many ms ago (running, or already landed) answers this request too, and nothing more is sent.
   */
  request(opts: { within?: number } = {}): void {
    if (this.disposed) return;
    const covered = opts.within !== undefined && this.lastStart >= this.timers.now() - opts.within;
    if (this.current) {
      if (!covered) this.dirty = true;
      return;
    }
    if (covered) return;
    this.start();
  }

  /** What a read asks for changed: abort the running one (its answer would be the old question's) and send anew. */
  replace(): void {
    if (this.disposed) return;
    this.abortCurrent();
    this.stalls = 0;
    this.start();
  }

  /** Stop: abort the running read, and send nothing more. */
  dispose(): void {
    this.disposed = true;
    this.abortCurrent();
    this.dirty = false;
    this.clearSlow();
  }

  private abortCurrent(): void {
    const a = this.current;
    if (!a) return;
    this.current = null;
    this.clearStall();
    this.aborted++;
    a.ctrl.abort();
  }

  private start(): void {
    this.dirty = false;
    const a: Attempt = { ctrl: new AbortController(), startedAt: this.timers.now() };
    this.current = a;
    this.lastStart = a.startedAt;
    this.sent++;
    if (this.slowTimer === null && !this.slowOn) this.slowTimer = this.timers.setTimeout(() => this.setSlow(true), this.slowMs);
    this.armStall(a);
    let answer: Promise<T>;
    try {
      answer = this.opts.read({ signal: a.ctrl.signal, progress: () => this.current === a && this.armStall(a) });
    } catch (err) {
      answer = Promise.reject(err);
    }
    answer.then(
      (value) => {
        if (this.current !== a) return; // aborted: replaced, hung or disposed
        this.finish();
        this.opts.land(value);
        this.next();
      },
      (err: unknown) => {
        if (this.current !== a) return;
        this.finish();
        this.opts.fail(err);
        this.next();
      },
    );
  }

  /** The running read ended (landed or failed): no more timers for it. */
  private finish(): void {
    this.current = null;
    this.stalls = 0;
    this.clearStall();
    this.clearSlow();
  }

  private next(): void {
    if (this.dirty && !this.disposed && !this.current) this.start();
  }

  private armStall(a: Attempt): void {
    this.clearStall();
    this.stallTimer = this.timers.setTimeout(() => this.stalled(a), this.stallMs);
  }

  private stalled(a: Attempt): void {
    if (this.current !== a) return;
    this.abortCurrent();
    if (++this.stalls <= this.maxStalls) {
      this.start();
      return;
    }
    const tries = this.stalls;
    this.stalls = 0;
    this.clearSlow();
    this.opts.fail(new ListStallError(tries));
    this.next();
  }

  private clearStall(): void {
    if (this.stallTimer !== null) this.timers.clearTimeout(this.stallTimer);
    this.stallTimer = null;
  }

  private setSlow(on: boolean): void {
    this.slowTimer = null;
    if (this.slowOn === on) return;
    this.slowOn = on;
    this.opts.onSlow?.(on);
  }

  private clearSlow(): void {
    if (this.slowTimer !== null) this.timers.clearTimeout(this.slowTimer);
    this.slowTimer = null;
    if (this.slowOn) this.setSlow(false);
  }
}

/** The still-loading note's line under its title: the live fact, the bytes received so far (binary KB/MB). */
export function stillLoadingDetail(bytes: number): string {
  if (bytes <= 0) return "Waiting for the server to answer.";
  const kb = bytes / 1024;
  const amount = kb < 1024 ? `${Math.max(1, Math.round(kb))} KB` : `${(kb / 1024).toFixed(1)} MB`;
  return `${amount} received so far.`;
}

/** The list error a hung read ends in (the sidebar's banner shows it in brackets). */
export const listStallMessage = (tries: number): string => `no answer after ${tries} tries`;
