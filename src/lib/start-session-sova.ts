/**
 * The api `runStartSession` (src/lib/start-session.ts) uses in the page: New Session's own create
 * (`POST /api/sessions`, through `/peer/<id>` for a linked computer) and the Host field's own rule for
 * which computers can take a session now.
 */
import { createSession } from "./api";
import { meshPeers, meshState, noteHost, peerUnavailable } from "./mesh";
import { createStartGuard, type StartApi } from "./start-session";

export const sovaStartApi: StartApi = {
  create: (where, host) => createSession(where, host),
  hostProblem: (host) => {
    const p = meshPeers().find((x) => x.id === host);
    return p ? peerUnavailable(p) : `${host} isn't linked to this computer.`;
  },
  noteHost,
  selfId: () => meshState()?.self.id ?? null,
};

/** The page's one start guard (src/lib/start-session.ts createStartGuard). */
export const sovaStart = createStartGuard(sovaStartApi);
