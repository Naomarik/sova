/**
 * An open extension page in Development mode follows each reload: it waits on GET /api/extensions/:id/rev and refreshes
 * its frame once for each new one. Only the first answer has nothing to be newer than: there the reload's age tells
 * whether the frame, already loading, missed it. A mere save never answers, so what is typed in the page is lost only
 * to a reload. DOM-free; ExtensionView wires it, and SessionExtTab for its tab in the session pane.
 *
 * One request at a time, and none while the page isn't looked at (a browser gives one server six connections, shared by
 * every window): looked at again, it asks at once and catches up. A server that doesn't answer (a restart) is asked
 * ever more slowly.
 */

/** `ago`: ms since the last reload, when the server knows of one. `line`: why its description can't be used. */
export interface RevAnswer {
  rev: number;
  ago?: number;
  line?: string;
}

/** How long the server holds one wait. */
export const REV_WAIT_MS = 25_000;
const RETRY_FIRST_MS = 1000;
const RETRY_MAX_MS = 15_000;

export interface FollowOptions {
  /** One read: answered at once without `have` or when it is not the current one, else held up to `waitMs`. */
  ask(have: number | undefined, waitMs: number, signal: AbortSignal): Promise<RevAnswer>;
  /** When the frame's document last started loading, on `now`'s clock. */
  loadedAt(): number;
  /** The extension was reloaded since then: refresh the frame. */
  refresh(): void;
  /** The first answer, and each one that says something else, for the page's other places. */
  heard?(answer: RevAnswer): void;
  now?(): number;
  /** Call `fn` after `ms`; returns its cancel. */
  after?(ms: number, fn: () => void): () => void;
}

const later = (ms: number, fn: () => void) => {
  const t = setTimeout(fn, ms);
  return () => clearTimeout(t);
};

/** Follows until `stop`. `look(false)` lets go of the wait; `look(true)` asks at once; so does `now`, for a reload just made here. */
export function followReloads(o: FollowOptions): { look(on: boolean): void; now(): void; stop(): void } {
  const now = o.now ?? (() => performance.now());
  const after = o.after ?? later;
  let have: number | undefined;
  let line: string | undefined;
  let failures = 0;
  let out: AbortController | null = null;
  let cancel: (() => void) | null = null;
  let looked = false;
  let stopped = false;

  const letGo = () => {
    out?.abort();
    out = null;
    cancel?.();
    cancel = null;
  };
  const next = (ms: number) => {
    cancel = after(ms, () => {
      cancel = null;
      ask();
    });
  };
  const ask = (waitMs = REV_WAIT_MS) => {
    if (stopped || !looked || out) return;
    const mine = (out = new AbortController());
    const sent = now();
    o.ask(have, have === undefined ? 0 : waitMs, mine.signal).then(
      (a) => {
        if (out !== mine) return;
        out = null;
        failures = 0;
        const had = have;
        const news = a.rev !== had || a.line !== line;
        have = a.rev;
        line = a.line;
        // By its age a reload seems later than it was, by however long the answer took: good enough for a page just opened, never
        // asked again, or a slower answer about the same reload would refresh the page again.
        const reloaded = had !== undefined ? a.rev > had : a.ago !== undefined && now() - a.ago > o.loadedAt();
        if (news) o.heard?.(a);
        if (reloaded) o.refresh();
        // The same rev sooner than a wait lasts: the server let its waiters go. Not asked in a tight loop.
        if (had === a.rev && now() - sent < RETRY_FIRST_MS) next(RETRY_FIRST_MS);
        else ask();
      },
      () => {
        if (out !== mine) return;
        out = null;
        next(Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** failures++));
      },
    );
  };

  return {
    look(on) {
      if (stopped || on === looked) return;
      looked = on;
      failures = 0;
      if (on) ask();
      else letGo();
    },
    now() {
      letGo();
      failures = 0;
      ask(0);
    },
    stop() {
      stopped = true;
      letGo();
    },
  };
}
