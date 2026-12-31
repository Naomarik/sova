import type { Context, Hono } from "hono";
import { localRequest } from "./mesh/proxy";
import { resolveSessionPath } from "./paths";
import { readSessionSpec, type PartAsk } from "./session-spec";
import type { SessionSpecDetail, SessionSpecView, SpecPart, SpecPartName } from "../shared/session-spec";

const NO_STORE = { "Cache-Control": "no-store" };
const PARTS: readonly string[] = ["agreed", "division", "check", "report", "differing", "review", "summary"] satisfies SpecPartName[];

/**
 * The saved branch and its linked workers. Details and parts take only opaque keys an earlier
 * answer gave out, never a caller-supplied project, worktree, draft or file.
 */
export function registerSessionSpecRoutes(app: Hono<any>, read: (path: string, ask?: string | PartAsk) => Promise<SessionSpecView | SessionSpecDetail | SpecPart> =
  (path, ask) => ask === undefined ? readSessionSpec(path) : typeof ask === "string" ? readSessionSpec(path, undefined, ask) : readSessionSpec(path, undefined, ask)): void {
  app.get("/api/sessions/spec", async (c: Context) => {
    // A relayed browser reads nothing here, not even the path's shape.
    if (!localRequest(c)) return c.json({ read: "not-read", why: "Open this session on its host to read its spec use." } satisfies SessionSpecView, 200, NO_STORE);
    const path = resolveSessionPath(c.req.query("path") ?? null);
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    const part = c.req.query("part");
    if (part === undefined) return c.json(await read(path, c.req.query("detail")), 200, NO_STORE);
    const work = c.req.query("work"), report = c.req.query("report"), subject = c.req.query("subject");
    if (!PARTS.includes(part) || !work) return c.json({ error: "Invalid ?part= or missing ?work=" }, 400);
    return c.json(await read(path, { part: part as SpecPartName, work, ...(report === undefined ? {} : { report }), ...(subject === undefined ? {} : { subject }) }), 200, NO_STORE);
  });
}
