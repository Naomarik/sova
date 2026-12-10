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
// - Once a list has landed, nothing fails out loud: a read that fails (or hangs past its resends) is tried again quietly
//   after `retryMs`, doubling each time up to `retryMaxMs`, with the list kept on screen. A landing,
//   or the reader coming back (`request({ wake: true })`), starts the wait over; other requests
//   meanwhile are covered by the retry waiting (an overloaded server isn't asked again for each).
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

/** What a read is given: its abort signal, `sent()` when the request leaves the page, and `progress()` to call
    whenever bytes arrive. The hung and still-loading clocks start at `sent()`, never at the ask: a read waiting
    for a background slot (api.ts readSessionList) has not hung, and a queue is not "still loading" from the server. */
export interface ListReadIo {
  signal: AbortSignal;
  sent(): void;
  progress(): void;
}

export interface ListReadsOptions<T> {
  /** Send one read; reject on failure. Call `io.progress()` on the headers and on each chunk. */
  read(io: ListReadIo): Promise<T>;
  /** A read's answer. Every finished read lands, one at a time, in the order they were sent. */
  land(answer: T): void;
  /** A read failed (or hung `maxStalls + 1` times in a row) and no list has landed yet: say so. */
  fail(err: unknown): void;
  /** A read failed or hung with a list already landed: nothing to say, it is tried again in `delayMs`. */
  retrying?(err: unknown, delayMs: number): void;
  /** With a list landed, the first quiet retry's wait; each failure after doubles it. */
  retryMs?: number;
  /** The longest wait between quiet retries. */
  retryMaxMs?: number;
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
/** With a list on screen, a failed or hung read is tried again quietly after this, doubling each time… */
export const LIST_RETRY_MS = 20_000;
/** …up to this. */
export const LIST_RETRY_MAX_MS = 120_000;

/** The read that failed by hanging: nothing arrived for `stallMs`, `maxStalls + 1` times in a row. */
export class ListStallError extends Error {
  constructor(readonly tries: number) {
    super("The session list didn't arrive.");
  }
}

interface Attempt {
  ctrl: AbortController;
  startedAt: number;
  /** The request left the page (`io.sent()`): before that it waits for a background slot, which is not a hang. */
  sent: boolean;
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
  /** A read has landed: from here on failures are quiet. */
  private landed = false;
  /** The quiet retry waiting, and how many failed in a row since the last landing or wake. */
  private retryTimer: unknown = null;
  private failures = 0;
  private readonly timers: ListReadTimers;
  private readonly stallMs: number;
  private readonly maxStalls: number;
  private readonly slowMs: number;
  private readonly retryMs: number;
  private readonly retryMaxMs: number;
  /** Reads sent, aborts made (tests, measurement). */
  sent = 0;
  aborted = 0;

  constructor(private readonly opts: ListReadsOptions<T>) {
    this.timers = opts.timers ?? realTimers;
    this.stallMs = opts.stallMs ?? LIST_STALL_MS;
    this.maxStalls = opts.maxStalls ?? LIST_MAX_STALLS;
    this.slowMs = opts.slowMs ?? LIST_SLOW_MS;
    this.retryMs = opts.retryMs ?? LIST_RETRY_MS;
    this.retryMaxMs = opts.retryMaxMs ?? LIST_RETRY_MAX_MS;
  }

  /** A read is running. */
  get busy(): boolean {
    return this.current !== null;
  }

  /** The list says it is still loading (`slowMs` passed with a read running). */
  get slow(): boolean {
    return this.slowOn;
  }

  /** A quiet retry is waiting (a list landed, then a read failed or hung). */
  get retryWaiting(): boolean {
    return this.retryTimer !== null;
  }

  /**
   * Ask for a read. With one running, it goes once after it. `within`: a read sent at most that
   * many ms ago (running, or already landed) answers this request too, and nothing more is sent.
   * With a quiet retry waiting, the retry answers it, unless `wake` (the reader came back): the
   * wait starts over and the read goes now.
   */
  request(opts: { within?: number; wake?: boolean } = {}): void {
    if (this.disposed) return;
    if (opts.wake) {
      this.failures = 0;
      if (this.retryTimer !== null) {
        this.clearRetry();
        if (!this.current) this.start();
        return;
      }
    }
    // A read asked for and not yet sent is current too: it is waiting for a background slot (api.ts), and
    // its send is what `within` measures from. Without this, every ask during the wait sent one more behind it.
    const unsent = this.current !== null && !this.current.sent;
    const covered = opts.within !== undefined && (unsent || this.lastStart >= this.timers.now() - opts.within);
    if (this.current) {
      if (!covered) this.dirty = true;
      return;
    }
    if (covered || this.retryTimer !== null) return;
    this.start();
  }

  /** What a read asks for changed: abort the running one (its answer would be the old question's) and send anew. */
  replace(): void {
    if (this.disposed) return;
    this.abortCurrent();
    this.clearRetry();
    this.stalls = 0;
    this.start();
  }

  /** Stop: abort the running read, and send nothing more. */
  dispose(): void {
    this.disposed = true;
    this.abortCurrent();
    this.clearRetry();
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
    const a: Attempt = { ctrl: new AbortController(), startedAt: 0, sent: false };
    this.current = a;
    const io: ListReadIo = {
      signal: a.ctrl.signal,
      // The request is being sent now: the clocks and the ordering start here, not at the ask.
      sent: () => {
        if (this.current !== a) return;
        a.sent = true;
        a.startedAt = this.timers.now();
        this.lastStart = a.startedAt;
        this.sent++;
        if (this.slowTimer === null && !this.slowOn) this.slowTimer = this.timers.setTimeout(() => this.setSlow(true), this.slowMs);
        this.armStall(a);
      },
      progress: () => this.current === a && this.armStall(a),
    };
    let answer: Promise<T>;
    try {
      answer = this.opts.read(io);
    } catch (err) {
      answer = Promise.reject(err);
    }
    answer.then(
      (value) => {
        if (this.current !== a) return; // aborted: replaced, hung or disposed
        this.finish();
        this.landed = true;
        this.failures = 0;
        this.opts.land(value);
        this.next();
      },
      (err: unknown) => {
        if (this.current !== a) return;
        this.finish();
        this.failed(err);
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
    if (this.dirty && !this.disposed && !this.current && this.retryTimer === null) this.start();
  }

  /** The running read ended badly: with no list yet, said (`fail`); with one, tried again quietly later. */
  private failed(err: unknown): void {
    if (!this.landed) {
      this.opts.fail(err);
      this.next();
      return;
    }
    // The retry waiting covers whatever asked meanwhile.
    this.dirty = false;
    const delay = Math.min(this.retryMaxMs, this.retryMs * 2 ** this.failures);
    this.failures++;
    this.clearRetry();
    this.retryTimer = this.timers.setTimeout(() => {
      this.retryTimer = null;
      if (!this.disposed && !this.current) this.start();
    }, delay);
    this.opts.retrying?.(err, delay);
  }

  private clearRetry(): void {
    if (this.retryTimer !== null) this.timers.clearTimeout(this.retryTimer);
    this.retryTimer = null;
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
    this.failed(new ListStallError(tries));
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

/** Why the first list didn't come, as the sidebar's banner words it: a timeout (no answer in time) or another failure. */
export interface ListError {
  message: string;
  timedOut: boolean;
}

/** Statuses a proxy or a starting server answers with in its stead: the server itself didn't answer. */
const NO_ANSWER_STATUSES = new Set([502, 503, 504]);

/** The read got no answer from the server: it hung, the connection failed (a fetch `TypeError`, or the
    api's not-reachable error, status 0), or a gateway answered for it (502/503/504). */
function isNoAnswer(err: unknown): boolean {
  if (err instanceof ListStallError || err instanceof TypeError) return true;
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" && (status === 0 || NO_ANSWER_STATUSES.has(status));
}

/** The banner's error for a read that ended in `err`. */
export function listErrorOf(err: unknown): ListError {
  if (err instanceof ListStallError) return { message: listStallMessage(err.tries), timedOut: true };
  return { message: err instanceof Error ? err.message : String(err), timedOut: isNoAnswer(err) };
}
