/**
 * The api `runStartSession` (src/lib/start-session.ts) uses in the page: New Session's own create
 * (`POST /api/sessions`, through `/peer/<id>` for a linked computer) and the Host field's own rule for
 * which computers can take a session now.
 */
import { createSignal } from "solid-js";
import { createSession } from "./api";
import { meshPeers, meshState, noteHost, peerUnavailable } from "./mesh";
import { BUSY, createStartGuard, createStartLock, type StartApi } from "./start-session";

export const sovaStartApi: StartApi = {
  create: (where, host) => createSession(where, host),
  hostProblem: (host) => {
    const p = meshPeers().find((x) => x.id === host);
    return p ? peerUnavailable(p) : `${host} isn't linked to this computer.`;
  },
  noteHost,
  selfId: () => meshState()?.self.id ?? null,
};

/** The page's one session-start lock (src/lib/start-session.ts createStartLock): every start in the page takes it. */
export const startLock = createStartLock();
const [busy, setBusy] = createSignal(false);
startLock.subscribe(() => setBusy(startLock.busy()));
/** A session start runs somewhere in the page, reactive: the buttons that start one read it. */
export const startBusy = busy;
/** The toast a start refused by the lock says. */
export const START_BUSY_WORDS = "Another session is still starting. Try again once it opens.";
export { BUSY };
/** Runs one session start under the page's lock; refused (another start runs) it throws START_BUSY_WORDS, which the
    caller's own failure path says. */
export async function lockedStart<T>(fn: () => Promise<T>): Promise<T> {
  const out = await startLock.run(fn);
  if (out === BUSY) throw new Error(START_BUSY_WORDS);
  return out;
}

/** The page's one start guard for `sova:start-session` (src/lib/start-session.ts createStartGuard), on the page's lock. */
export const sovaStart = createStartGuard(sovaStartApi, startLock);
