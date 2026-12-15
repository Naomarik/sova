import type { Context, Hono } from "hono";
import { localRequest } from "./mesh/proxy";
import { resolveSessionPath } from "./paths";
import { readSessionSpec } from "./session-spec";
import type { SessionSpecView } from "../shared/session-spec";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * A session's own Spec tab read: one local `.jsonl`, in place, no
 * period and no other session. A valid path whose file is gone answers not-read with a reason, never
 * zeros; a relayed browser is refused, because the session file is this host's own.
 */
export function registerSessionSpecRoutes(app: Hono<any>, read: (path: string) => Promise<SessionSpecView> = readSessionSpec): void {
  app.get("/api/sessions/spec", async (c: Context) => {
    // A relayed browser reads nothing here, not even the path's shape.
    if (!localRequest(c)) return c.json({ read: "not-read", why: "Open this session on its host to read its spec use." } satisfies SessionSpecView, 200, NO_STORE);
    const path = resolveSessionPath(c.req.query("path") ?? null);
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    return c.json(await read(path), 200, NO_STORE);
  });
}
