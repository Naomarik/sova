import type { Context, Hono } from "hono";
import { localRequest } from "./mesh/proxy";
import { resolveSessionPath } from "./paths";
import { readSessionSpec } from "./session-spec";
import { sessionReview } from "./spec-review-status";
import type { SessionSpecView, SessionSpecDetail } from "../shared/session-spec";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * The saved branch and its linked workers. Details take only an opaque row key, never
 * a caller-supplied project, worktree, draft or file.
 */
export function registerSessionSpecRoutes(app: Hono<any>, read: (path: string, detail?: string) => Promise<SessionSpecView | SessionSpecDetail> =
  (path, detail) => detail === undefined ? readSessionSpec(path) : readSessionSpec(path, undefined, detail),
  review = sessionReview): void {
  app.get("/api/sessions/spec/review", async (c) => {
    if (!localRequest(c)) return c.json({ error: "Open this chat on its host." }, 403, NO_STORE);
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid session path." }, 400, NO_STORE);
    return c.json(await review(path, undefined, c.req.query("summary") === "1"), 200, NO_STORE);
  });
  app.post("/api/sessions/spec/review", async (c) => {
    if (!localRequest(c)) return c.json({ error: "Open this chat on its host." }, 403, NO_STORE);
    const body = await c.req.json().catch(() => null);
    const path = typeof body?.path === "string" && resolveSessionPath(body.path);
    if (!path || !["start", "retry"].includes(body.action) || Object.keys(body).some(key => key !== "path" && key !== "action")) {
      return c.json({ error: "Expected a session path and start or retry." }, 400, NO_STORE);
    }
    const status = await review(path, body.action);
    if (!status.canStart) return c.json({ error: status.reason || "Turn on Spec in this local chat first." }, 409, NO_STORE);
    return c.json(status, 200, NO_STORE);
  });
  app.get("/api/sessions/spec", async (c: Context) => {
    // A relayed browser reads nothing here, not even the path's shape.
    if (!localRequest(c)) return c.json({ read: "not-read", why: "Open this session on its host to read its spec use." } satisfies SessionSpecView, 200, NO_STORE);
    const path = resolveSessionPath(c.req.query("path") ?? null);
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    const view = await read(path, c.req.query('detail'));
    if (view.read === 'ok' && 'groups' in view) view.review = await review(path);
    return c.json(view, 200, NO_STORE);
  });
}
