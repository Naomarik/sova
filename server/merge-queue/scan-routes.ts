import type { Context, Hono } from "hono";
import { isScanLevel, type MergeSettingsSaveResult, type ScanLevel } from "../../shared/merge-queue-settings";
import { pageOnlyRefusal } from "../page-only";
import { NOT_SERVED, QUEUE_OFF } from "./served";
import { SettingsEditError } from "./settings-edit";

/**
 * The private names and secrets scan's setting (scan-level.ts), Settings → Merge Queue's "Scan for private names and
 * secrets": REST beside the merge verbs, never a verb, so the merge thread, a reviewer and the Overseer have no call
 * that reaches it. Only the user's own page on this computer changes it (§app.access/your-click); every other caller
 * is refused with where they click. The Setup chat sets `merge.scan` in the project file on its branch instead, which
 * lands with the user's Land.
 *
 *   PUT    /api/merge-queue/projects/:project/scan {level, where}  where "computer": this computer's choice (no commit);
 *                                                                  "project": the project file, one commit (or waits)
 *   DELETE /api/merge-queue/projects/:project/scan/override         clear this computer's choice
 *
 * Refusals answer {error: {code, message}}: 400 invalid-request, 403 forbidden, 404 not-found, 409 busy/dirty.
 * A change applies from the next run, push and publication; nothing already held is released.
 */

export interface ScanQueue {
  setScan(level: ScanLevel, where: "project" | "computer"): Promise<{ state: "saved" } | MergeSettingsSaveResult>;
  clearScanOverride(): Promise<void>;
}

export interface ScanRouteDeps {
  /** The project's queue when the queue serves it; "unserved": a listed project it doesn't serve; null: no project. */
  queueOf(projectId: string): Promise<ScanQueue | "unserved" | "off" | null>;
  /** Why this request isn't the operator's own page (server/page-only.ts), or null. */
  notPage?: (c: Context) => string | null;
}

const STATUS: Record<string, 400 | 403 | 404 | 409> = { "invalid-request": 400, forbidden: 403, "not-found": 404, busy: 409, dirty: 409, unsupported: 400 };

function fail(c: Context, err: unknown) {
  let code = typeof (err as { code?: unknown })?.code === "string" ? (err as { code: string }).code : "busy";
  const message = err instanceof Error ? err.message : String(err);
  if (err instanceof SettingsEditError) code = "invalid-request";
  if (code === "invalid-request" && /^Commit or discard the edit|has uncommitted changes/.test(message)) code = "dirty";
  return c.json({ error: { code, message } }, STATUS[code] ?? 409);
}

export function registerMergeScanRoutes(app: Hono<any>, deps: ScanRouteDeps): void {
  const refused = (c: Context) => {
    const why = deps.notPage?.(c) ?? null;
    return why ? c.json({ error: { code: "forbidden", message: why } }, 403) : null;
  };
  const queue = async (c: Context): Promise<ScanQueue | Response> => {
    const id = c.req.param("project") ?? "";
    const q = await deps.queueOf(id);
    if (!q) return c.json({ error: { code: "not-found", message: `no project ${id}` } }, 404);
    if (q === "unserved" || q === "off") return c.json({ error: { code: "unsupported", message: q === "off" ? QUEUE_OFF : NOT_SERVED } }, 400);
    return q;
  };

  app.put("/api/merge-queue/projects/:project/scan", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b || typeof b !== "object" || Array.isArray(b)) return c.json({ error: { code: "invalid-request", message: 'the body is {level, where}' } }, 400);
    // A value of the wrong type is refused for itself, before what's missing.
    for (const k of ["level", "where"] as const) if (b[k] !== undefined && typeof b[k] !== "string") return c.json({ error: { code: "invalid-request", message: `"${k}" must be text` } }, 400);
    if (!isScanLevel(b.level)) return c.json({ error: { code: "invalid-request", message: '"level" is "names-and-secrets", "secrets-only" or "off"' } }, 400);
    if (b.where !== "project" && b.where !== "computer") return c.json({ error: { code: "invalid-request", message: '"where" is "project" (the project\'s file) or "computer" (this computer only)' } }, 400);
    const q = await queue(c);
    if (q instanceof Response) return q;
    try {
      return c.json(await q.setScan(b.level, b.where), 200, { "Cache-Control": "no-store" });
    } catch (err) {
      return fail(c, err);
    }
  });

  app.delete("/api/merge-queue/projects/:project/scan/override", async (c) => {
    const no = refused(c);
    if (no) return no;
    const q = await queue(c);
    if (q instanceof Response) return q;
    try {
      await q.clearScanOverride();
      return c.json({ ok: true }, 200, { "Cache-Control": "no-store" });
    } catch (err) {
      return fail(c, err);
    }
  });
}

/** The refusals, one per kind of caller that isn't the user's own page here. */
export const SCAN_WORDS_NOT_PAGE = {
  overseer: "Only you change the private names and secrets scan: the Overseer can't. Change it yourself in Settings → Merge Queue.",
  local: "The private names and secrets scan is changed only on the computer it applies to: open Sova there, Settings → Merge Queue.",
  chat: "A chat can't change the private names and secrets scan: change it yourself in Settings → Merge Queue.",
  script: "A script can't change the private names and secrets scan: change it yourself in Settings → Merge Queue.",
  extension: "An extension can't change the private names and secrets scan: change it yourself in Settings → Merge Queue.",
};

/** The live wiring: the served queues by project id, the page-only rule. */
export function registerLiveMergeScanRoutes(app: Hono<any>): void {
  registerMergeScanRoutes(app, {
    async queueOf(id) {
      const [{ mergeQueues }, { listProjects }, { servedRule }] = await Promise.all([import("./wire"), import("../projects/spaces"), import("./served")]);
      const qs = mergeQueues();
      if (!qs) return null;
      let root: string | null = null;
      try {
        root = listProjects().find((p) => p.id === id && !p.archived)?.root ?? null;
      } catch {}
      if (!root) return null;
      const rule = await servedRule();
      if (rule.isOff(root)) return "off";
      if (!(await rule.served(root))) return "unserved";
      return qs.get(root);
    },
    notPage: (c) => pageOnlyRefusal(c, SCAN_WORDS_NOT_PAGE),
  });
}
