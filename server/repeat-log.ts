// A log line that can come back many times a second (a listener failing in a loop): the first goes out at once, the
// same line again within the minute is only counted, and the count goes out once that minute is over, as one line
// saying how many there were. A line that stops coming leaves its count behind within the minute; a line that keeps
// coming writes one line a minute.

const MINUTE_MS = 60_000;
/** Lines kept apart at once: past this, the one heard from longest ago is forgotten (its count goes out first). */
const KEPT = 64;

export interface RepeatLogDeps {
  write: (line: string) => void;
  now?: () => number;
  /** A timer that doesn't hold the process up (default an unref'd setTimeout). */
  later?: (ms: number, fn: () => void) => void;
  everyMs?: number;
}

interface Seen {
  /** When the last line went out. */
  at: number;
  /** How many came since, not written. */
  held: number;
  timer: boolean;
}

const defaultLater = (ms: number, fn: () => void): void => {
  const t = setTimeout(fn, ms);
  t.unref?.();
};

/** How a held count reads: `<line> (N more times in the last 60 s)`. */
export const repeatedLine = (line: string, held: number, ms: number): string =>
  `${line} (${held} more ${held === 1 ? "time" : "times"} in the last ${Math.max(1, Math.round(ms / 1000))} s)`;

export class RepeatLog {
  private readonly seen = new Map<string, Seen>();
  private readonly now: () => number;
  private readonly later: (ms: number, fn: () => void) => void;
  private readonly everyMs: number;

  constructor(private readonly deps: RepeatLogDeps) {
    this.now = deps.now ?? Date.now;
    this.later = deps.later ?? defaultLater;
    this.everyMs = deps.everyMs ?? MINUTE_MS;
  }

  /** Log `line`, or count it when the same line went out less than a minute ago. */
  say(line: string): void {
    const now = this.now();
    const s = this.seen.get(line);
    if (!s || now - s.at >= this.everyMs) {
      if (s?.held) this.flush(line, s, now);
      this.seen.delete(line);
      this.seen.set(line, { at: now, held: 0, timer: false });
      this.deps.write(line);
      this.trim();
      return;
    }
    s.held++;
    // Its count goes out when the minute since the last line is over.
    if (!s.timer) {
      s.timer = true;
      this.later(s.at + this.everyMs - now, () => this.due(line, s));
    }
  }

  private due(line: string, s: Seen): void {
    s.timer = false;
    if (this.seen.get(line) !== s || !s.held) return;
    this.flush(line, s, this.now());
  }

  private flush(line: string, s: Seen, now: number): void {
    this.deps.write(repeatedLine(line, s.held, now - s.at));
    s.at = now;
    s.held = 0;
  }

  private trim(): void {
    while (this.seen.size > KEPT) {
      const [line, s] = this.seen.entries().next().value as [string, Seen];
      if (s.held) this.flush(line, s, this.now());
      this.seen.delete(line);
    }
  }
}
