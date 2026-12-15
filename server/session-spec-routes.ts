import type { Context, Hono } from "hono";
import { localRequest } from "./mesh/proxy";
import { resolveSessionPath } from "./paths";
import { readSessionSpec } from "./session-spec";
import type { SessionSpecView, SessionSpecDetail } from "../shared/session-spec";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * The saved branch and its linked workers. Details take only an opaque row key, never
 * a caller-supplied project, worktree, draft or file.
 */
export function registerSessionSpecRoutes(app: Hono<any>, read: (path: string, detail?: string) => Promise<SessionSpecView | SessionSpecDetail> =
  (path, detail) => detail === undefined ? readSessionSpec(path) : readSessionSpec(path, undefined, detail)): void {
  app.get("/api/sessions/spec", async (c: Context) => {
    // A relayed browser reads nothing here, not even the path's shape.
    if (!localRequest(c)) return c.json({ read: "not-read", why: "Open this session on its host to read its spec use." } satisfies SessionSpecView, 200, NO_STORE);
    const path = resolveSessionPath(c.req.query("path") ?? null);
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    return c.json(await read(path, c.req.query('detail')), 200, NO_STORE);
  });
}
