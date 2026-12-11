/**
 * `sova:start-session` (ext-contract-v1.23, §app.extensions/new-session-tab): an extension's New Session
 * tab, or its own page, asks Sova to create a session on a host it names and open it. Sova creates it
 * exactly as New Session's This Computer and Remote tabs do (`POST /api/sessions` `{cwd}` or `{target,
 * remoteCwd}`, through the host for a peer) and opens it as they do. Pure and DOM-free: the request is
 * checked here, and the run takes its api, so both are tested without a browser.
 */
import type { SessionSummary } from "../../shared/protocol";
import { PEER_ID_RE } from "../../shared/mesh-id";

export const START_SESSION = "sova:start-session";
export const START_SESSION_RESULT = "sova:start-session-result";
/** The frame's word that it has handled an ok result: Sova closes and opens the session then, or after START_ACK_TIMEOUT_MS. */
export const START_SESSION_ACK = "sova:start-session-ack";
/** The longest Sova waits for START_SESSION_ACK before it opens the new session anyway. */
export const START_ACK_TIMEOUT_MS = 2000;
/** A target's name (server/targets.ts isTargetName). */
const TARGET_RE = /^[A-Za-z0-9._-]{1,128}$/;
/** No control characters in a path. */
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const PATH_MAX = 4096;
export const START_ID_MAX = 64;

export type StartWhere = string | { target: string; remoteCwd: string };

export interface StartRequest {
  /** undefined: the caller's default host; null: the host serving the page; else a linked computer's id. */
  host: string | null | undefined;
  where: StartWhere;
  /** Echoed in the result when the request carried one. */
  id?: string;
}

const absolute = (v: unknown): v is string => typeof v === "string" && v.startsWith("/") && v.length <= PATH_MAX && !CONTROL_RE.test(v);

/** Why a start was refused before it ran. `start` marks it as one that still gets its answer (ok: false). */
export interface StartRefusal {
  error: string;
  start: true;
}

/** A message's data → the request, or why it is not one. Never throws. */
export function parseStartSession(data: Record<string, unknown>): StartRequest | StartRefusal {
  const fail = (why: string): StartRefusal => ({ error: `${START_SESSION}: ${why}`, start: true });
  const { host, cwd, target, remoteCwd, id } = data;
  if (host !== undefined && host !== null && !(typeof host === "string" && PEER_ID_RE.test(host))) return fail("host must be a linked computer's id or null");
  if (id !== undefined && !(typeof id === "string" && id.length > 0 && id.length <= START_ID_MAX && !CONTROL_RE.test(id))) return fail(`id must be a string of 1-${START_ID_MAX} characters`);
  const hasCwd = cwd !== undefined;
  const hasTarget = target !== undefined || remoteCwd !== undefined;
  if (hasCwd === hasTarget) return fail("give exactly one of cwd, or target with remoteCwd");
  let where: StartWhere;
  if (hasCwd) {
    if (!absolute(cwd)) return fail("cwd must be an absolute path");
    where = cwd;
  } else {
    if (typeof target !== "string" || !TARGET_RE.test(target) || target === "." || target === "..") return fail("target must be a target's name");
    if (!absolute(remoteCwd)) return fail("remoteCwd must be an absolute path");
    where = { target, remoteCwd };
  }
  const out: StartRequest = { host: host as string | null | undefined, where };
  if (typeof id === "string") out.id = id;
  return out;
}

export type StartResult = { ok: true; session: SessionSummary; host: string | null } | { ok: false; error: string };

export interface StartApi {
  create(where: StartWhere, host: string | null): Promise<SessionSummary>;
  /** Why this host can't take a session now (not linked, down, refusing…), or null when it can. Only asked for a peer. */
  hostProblem(host: string): string | null;
  /** Record that a session made on a peer lives there, before anything asks for it. */
  noteHost(path: string, host: string): void;
  /** The mesh id of the host serving the page, which a request may name for itself; null when unknown. */
  selfId?(): string | null;
}

/**
 * Runs one request: the host checked, then the session created there. Never throws: every failure is
 * the result's `error`, the server's own message when it answered one.
 */
export async function runStartSession(req: StartRequest, fallbackHost: string | null, api: StartApi): Promise<StartResult> {
  const named = req.host === undefined ? fallbackHost : req.host;
  // This computer's own id is this computer, never a peer to route through.
  const host = named !== null && named === (api.selfId?.() ?? null) ? null : named;
  if (host !== null) {
    const problem = api.hostProblem(host);
    if (problem) return { ok: false, error: problem };
  }
  try {
    const session = await api.create(req.where, host);
    if (host !== null) api.noteHost(session.path, host);
    return { ok: true, session, host };
  } catch (err) {
    return { ok: false, error: (err instanceof Error && err.message) || "The session couldn't be created." };
  }
}

/** The message Sova posts back for one request. */
export function startResultMessage(r: StartResult, id?: string): Record<string, unknown> {
  const base = r.ok ? { type: START_SESSION_RESULT, ok: true, path: r.session.path, host: r.host } : { type: START_SESSION_RESULT, ok: false, error: r.error };
  return id === undefined ? base : { ...base, id };
}

/** The answer to a request that came while another was still running. */
export const BUSY_RESULT: StartResult = { ok: false, error: "busy" };

/** What a start the lock refused gives back instead of its value. */
export const BUSY = Symbol("busy");

/**
 * One session start at a time for the whole page: an extension's New Session tab or page, the dialog's own Create
 * Session, Connect and Create Scratch Session, and "/new" in a scratch chat. `run` calls `fn` only while nothing else
 * runs, and holds the lock until `fn` settles; a call meanwhile gets BUSY and runs nothing. `subscribe` is told each
 * time `busy()` changes.
 */
export function createStartLock() {
  let held = false;
  const listeners = new Set<() => void>();
  const set = (v: boolean) => {
    held = v;
    for (const fn of [...listeners]) fn();
  };
  return {
    busy: () => held,
    async run<T>(fn: () => Promise<T>): Promise<T | typeof BUSY> {
      if (held) return BUSY;
      set(true);
      try {
        return await fn();
      } finally {
        set(false);
      }
    },
    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}
export type StartLock = ReturnType<typeof createStartLock>;

/**
 * `sova:start-session` under the page's lock: a request while another start runs answers BUSY_RESULT. `settle` runs
 * with the result while the lock is still held (post the answer, wait for the frame's ack, open the session), so no
 * other start begins before this one has opened.
 */
export function createStartGuard(api: StartApi, lock: StartLock = createStartLock()) {
  return {
    busy: () => lock.busy(),
    async run(req: StartRequest, fallbackHost: string | null, settle?: (r: StartResult) => Promise<void> | void): Promise<StartResult> {
      const out = await lock.run(async () => {
        const r = await runStartSession(req, fallbackHost, api);
        await settle?.(r);
        return r;
      });
      return out === BUSY ? BUSY_RESULT : out;
    },
  };
}

/** A START_SESSION_ACK message's data → the id it acknowledges (undefined: none), or null when it isn't one. */
export function parseStartAck(data: Record<string, unknown>): { id: string | undefined } | null {
  if (data.type !== START_SESSION_ACK) return null;
  const id = data.id;
  if (id !== undefined && !(typeof id === "string" && id.length > 0 && id.length <= START_ID_MAX)) return null;
  return { id: id as string | undefined };
}

/**
 * Waits for the frame's ack of one ok result: true when an ack with the request's id came (both without an id
 * counts), false after `timeoutMs` or once `signal` aborts. `listen` registers the ack handler and returns its removal.
 */
export function waitForStartAck(
  listen: (onAck: (id: string | undefined) => void) => () => void,
  id: string | undefined,
  opts: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<boolean> {
  return new Promise((resolve) => {
    if (opts.signal?.aborted) return resolve(false);
    let done = false;
    let stop = () => {};
    const finish = (v: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stop();
      opts.signal?.removeEventListener("abort", onAbort);
      resolve(v);
    };
    const onAbort = () => finish(false);
    const timer = setTimeout(() => finish(false), opts.timeoutMs ?? START_ACK_TIMEOUT_MS);
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    const off = listen((got) => got === id && finish(true));
    // An ack told at once (inside listen) has finished already: drop the listener it can't remove yet.
    if (done) off();
    else stop = off;
  });
}
