import { createSignal, onCleanup, type Accessor } from "solid-js";
import { CHAT_SLOW_START_CLOSE_CODE } from "../../shared/protocol";
import { checkAccess, isUnlocked } from "./auth";
import { onPageBack, type PageBack } from "./page-back";
import { isLegacy, upgradeLegacyRows } from "./legacy-rows";

export type SocketStatus = "connecting" | "open" | "reconnecting" | "failed" | "closed";

/** Delay before retry N (1-based). Max 5 retries, then the user retries by hand. */
const BACKOFF_MS = [1000, 2000, 5000, 5000, 5000];

/**
 * Close codes for a condition no reconnect can fix: the server would fail the same way and the
 * client would bank another banner each time (shared/protocol.ts, 4422 "config" — the session's
 * stored cwd is gone; 4423 — the chat's start was only slow, and another 60 s start is not what the
 * person asked for). Retrying is the user's move, after changing what's outside the server.
 * Transient closes (4500 "internal", a dropped link, a restarted server) are not in here.
 */
const PERMANENT_CLOSE = new Set([4422, CHAT_SLOW_START_CLOSE_CODE]);

/** Hidden at least this long, a socket that looks open is reconnected when the reader comes back:
    a phone or a sleeping laptop can lose a connection without either end seeing a close. */
export const AWAY_RECONNECT_MS = 5 * 60_000;
/** The least time between two dials one socket makes for the reader coming back to the page. */
export const PAGE_BACK_GAP_MS = 1_000;

export const isPermanentClose = (code: number): boolean => PERMANENT_CLOSE.has(code);

/**
 * Whether a close may be the token gate refusing the upgrade: 1008 (policy) or
 * 4401 from a server that accepted and then refused, or a socket that closed before it ever opened —
 * a browser reports an upgrade answered 401 only as 1006, with no status to read.
 */
export const mayBeRefused = (code: number, opened: boolean): boolean => code === 1008 || code === 4401 || (!opened && code === 1006);

const [reconnects, setReconnects] = createSignal(0);
/** Bumped whenever any socket reconnects after having been open: the server may have changed
    under the page (a restart, or the front door moving it to another host). */
export const socketReconnects = reconnects;

export interface ReconnectingSocket {
  status: Accessor<SocketStatus>;
  /** Retry number currently scheduled/in flight (0 when connected). */
  attempt: Accessor<number>;
  send(msg: unknown): boolean;
  /** Manual retry after "failed" or a permanent "closed" (resets the backoff). */
  retry(): void;
  /** Drop the current connection and open a fresh one now (backoff reset). */
  reconnect(): void;
  /** Close for good; no reconnect. */
  close(): void;
  /** Stop for good, like close, but hand over the connection (open or still connecting) instead of
      closing it, or null when there is none: what was sent on it can still be answered
      (lib/chat-outbox courier). Its handlers are the taker's to set. */
  release(): WebSocket | null;
}

export interface SocketHandlers<M> {
  onMessage(msg: M): void;
  /** Called on every successful (re)connect, before any message. */
  onOpen?(isReconnect: boolean): void;
  /** The current connection ended without the client closing it, with the server's close code: told
      before the status changes (and before any retry), so what was sent on it can be answered first. */
  onClose?(code: number): void;
  /** The first connect waits for this (settled either way); status reads "connecting" meanwhile. */
  after?: Promise<unknown>;
  /** …but no longer than this many ms: past it, the first connect goes ahead. */
  afterMs?: number;
}

/**
 * A WebSocket that reconnects with backoff. Must be created inside a reactive owner
 * (component or createRoot); the socket is closed cleanly on cleanup. A `url` function is read at
 * every connect, so each one can say what the view holds by then.
 */
export function createReconnectingSocket<M>(url: string | (() => string), handlers: SocketHandlers<M>): ReconnectingSocket {
  const [status, setStatus] = createSignal<SocketStatus>("connecting");
  const [attempt, setAttempt] = createSignal(0);
  let ws: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let everOpened = false;
  /** The dial chain's generation: every fresh start (retry, reconnect, coming back to the page,
      close) bumps it, so a scheduled retry or an access check answered for an older chain does
      nothing. One chain, so never more than one socket open or connecting. */
  let chain = 0;
  /** When the reader coming back to the page last made this socket dial (Date ms). */
  let lastBack = -Infinity;
  const restart = () => {
    chain++;
    clearTimeout(timer);
    timer = undefined;
  };
  const retryIn = (ms: number, of: number) => {
    timer = setTimeout(() => {
      if (of === chain) connect();
    }, ms);
  };

  const connect = () => {
    if (stopped) return;
    // Never a second socket beside one still open or connecting.
    const old = ws;
    ws = null;
    if (old) old.close(1000, "client reconnect");
    const sock = new WebSocket(typeof url === "string" ? url : url());
    ws = sock;
    let opened = false;
    sock.onopen = () => {
      if (ws !== sock) return;
      opened = true;
      setAttempt(0);
      setStatus("open");
      handlers.onOpen?.(everOpened);
      if (everOpened) setReconnects((n) => n + 1);
      everOpened = true;
    };
    sock.onmessage = (ev) => {
      if (ws !== sock || typeof ev.data !== "string") return;
      let msg: M;
      try {
        msg = JSON.parse(ev.data) as M;
      } catch {
        return;
      }
      // Rows from a peer on an older Sova, in the shape this build reads (lib/legacy-rows).
      const rows = msg && typeof msg === "object" ? (msg as { items?: unknown }).items : undefined;
      if (Array.isArray(rows) && isLegacy(rows)) (msg as { items: unknown[] }).items = upgradeLegacyRows(rows);
      handlers.onMessage(msg);
    };
    sock.onclose = (ev) => {
      if (ws !== sock) return;
      ws = null;
      if (!stopped) handlers.onClose?.(ev.code);
      if (stopped) {
        setStatus("closed");
        return;
      }
      const of = chain;
      // Permanent: stay down. The server sent its `error` message before closing, so the view
      // has already shown the reason once — reconnecting would only repeat it.
      if (isPermanentClose(ev.code)) {
        stopped = true;
        restart();
        setStatus("closed");
        return;
      }
      const next = attempt() + 1;
      if (next > BACKOFF_MS.length) {
        setStatus("failed");
        return;
      }
      setAttempt(next);
      setStatus("reconnecting");
      if (!mayBeRefused(ev.code, opened)) {
        retryIn(BACKOFF_MS[next - 1]!, of);
        return;
      }
      // Ask the gate before retrying: a refused token stays down (the shell shows the unlock
      // screen), so a missing cookie is one probe, never a reconnect storm.
      void checkAccess().then((allowed) => {
        // A newer chain (the reader came back meanwhile, a retry) has its own tries and its own check.
        if (stopped || ws || of !== chain) return;
        if (!allowed) {
          stopped = true;
          setStatus("closed");
          return;
        }
        retryIn(BACKOFF_MS[next - 1]!, of);
      });
    };
  };

  const close = () => {
    stopped = true;
    restart();
    const sock = ws;
    ws = null;
    if (sock && (sock.readyState === WebSocket.OPEN || sock.readyState === WebSocket.CONNECTING)) {
      sock.close(1000, "client closed");
    }
    setStatus("closed");
  };

  // The first connect, unless something else connected or closed it meanwhile (retry, reconnect, close).
  if (handlers.after) {
    const first = () => {
      if (!ws && !stopped && status() === "connecting" && attempt() === 0) connect();
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = () => {
      clearTimeout(timer);
      first();
    };
    if (handlers.afterMs !== undefined) timer = setTimeout(go, handlers.afterMs);
    onCleanup(() => clearTimeout(timer));
    void handlers.after.then(go, go);
  } else connect();
  onCleanup(close);

  // The reader came back to the page (lib/page-back): a socket that dropped by accident, backing
  // off or given up, tries again at once with fresh tries; after 5 minutes or more hidden, one that
  // looks open is reconnected too. Never one closed on purpose (asleep, archived, a permanent close,
  // a refused token, released), never on a locked page, never beside a dial already in flight.
  const pageBack = (back: PageBack) => {
    if (stopped || !isUnlocked()) return;
    const was = status();
    const stale = was === "open" && ws !== null && back.awayMs >= AWAY_RECONNECT_MS;
    const down = (was === "reconnecting" || was === "failed") && ws === null;
    if (!stale && !down) return;
    const t = Date.now();
    if (t - lastBack < PAGE_BACK_GAP_MS) return;
    lastBack = t;
    restart();
    setAttempt(0);
    // Backing off stays "reconnecting", so its banner doesn't blink; from failed or open it reads as a retry's.
    if (was !== "reconnecting") setStatus("connecting");
    connect();
  };
  const stopBack = onPageBack(pageBack);
  onCleanup(stopBack);

  return {
    status,
    attempt,
    send(msg) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return false;
      ws.send(JSON.stringify(msg));
      return true;
    },
    retry() {
      // "closed" too: a permanent close (or a view that closed us on a permanent error) stays
      // down on its own, but the user asking for it by hand is always allowed.
      if (status() !== "failed" && status() !== "closed") return;
      stopped = false;
      restart();
      setAttempt(0);
      setStatus("connecting");
      connect();
    },
    reconnect() {
      if (stopped && status() !== "failed") return;
      stopped = false;
      restart();
      const old = ws;
      ws = null; // detach first so its onclose doesn't schedule a retry
      old?.close(1000, "client reconnect");
      setAttempt(0);
      setStatus("connecting");
      connect();
    },
    close,
    release() {
      const sock = ws;
      ws = null;
      stopped = true;
      restart();
      stopBack();
      setStatus("closed");
      if (!sock || (sock.readyState !== WebSocket.OPEN && sock.readyState !== WebSocket.CONNECTING)) return null;
      sock.onopen = sock.onmessage = sock.onclose = null;
      return sock;
    },
  };
}
