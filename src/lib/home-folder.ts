// This computer's home folder, which every local path shows as `~` (`tildePath`): read from the
// server's own answer (GET /api/sessions/dir), never guessed from a path, since a chat's sessions
// may live anywhere (its chat home) and the newest row says nothing about where home is.
import type { SessionsDirInfo } from "../../shared/protocol";
import { sessionsDir } from "./api";
import { home, setHome } from "./ui-state";

let inFlight: Promise<void> | null = null;

/**
 * Learn the home folder once. Concurrent callers share one request; it never rejects; a failure
 * leaves `home` as it was (unknown stays unknown, so the next call asks again, and a known home is
 * never cleared); once known it asks nothing more.
 */
export function ensureHome(fetcher: () => Promise<SessionsDirInfo> = sessionsDir): Promise<void> {
  if (home()) return Promise.resolve();
  inFlight ??= fetcher()
    .then((d) => {
      if (typeof d?.home === "string" && d.home) setHome(d.home);
    })
    .catch(() => {})
    .finally(() => (inFlight = null));
  return inFlight;
}
