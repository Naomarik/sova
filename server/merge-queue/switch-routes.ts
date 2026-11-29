import type { Context, Hono } from "hono";
import { pageOnlyRefusal } from "../page-only";
import { queueSwitch as sw } from "./switch";

/**
 * A project's merge queue switch (al_1 q1, a2): Settings → Merge Queue's Turn Off / Turn On, and the project page's
 * Turn On. Kept on this computer (switch.ts); a flip commits nothing and shows everywhere at once.
 *
 *   POST /api/merge-queue/projects/:project/switch {on: boolean, confirm?: boolean}
 *     → 200 {on, changed, removed?}
 *     → 409 needs-confirm {error: {code, message, inLine: {waiting, checking, branches}}}: turning off with branches
 *       in line; sent again with confirm: true, they are all removed from the queue (nothing of theirs deleted)
 *     → 409 busy: a release is open, or a settings save waits for the queue
 *     → 403 forbidden: not the user's own page (§app.access/your-click); 404 not-found; 400 invalid-request
 *
 * `:project` is the registered project's id (not archived). Turning it back on re-queues nothing.
 */

export interface InLine {
  waiting: number;
  checking: number;
  branches: string[];
}

export interface SwitchRouteDeps {
  /** The listed (not archived) project's main checkout, or null. */
  rootOf(projectId: string): Promise<string | null>;
  isOn(root: string): boolean;
  /** Write the switch; true: it changed. */
  set(root: string, on: boolean): boolean;
  /** Why turning `root` off is refused now (switch-off.ts switchBlocked), or null. */
  blocked(root: string): Promise<string | null>;
  /** The branches its queue holds (switch-off.ts inLineOf). */
  inLine(root: string): Promise<InLine>;
  /** After the switch reads off: remove every branch from the queue and unload it (switch-off.ts turnOff). */
  turnOff(root: string): Promise<{ removed: number }>;
  /** After any flip: nothing kept of the old answer stands (wire.ts queueSwitched). */
  switched(root: string): Promise<void>;
  /** Why this request isn't the operator's own page (server/page-only.ts), or null. */
  notPage?: (c: Context) => string | null;
}

class SwitchFailure extends Error {
  constructor(
    readonly code: "invalid-request" | "not-found" | "busy" | "needs-confirm" | "forbidden",
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

const STATUS = { "invalid-request": 400, "not-found": 404, busy: 409, "needs-confirm": 409, forbidden: 403 } as const;

/** "2 in line, 1 checking": the confirm's count (also the needs-confirm message's head). */
export function inLineWords(n: Pick<InLine, "waiting" | "checking">): string {
  const parts = [...(n.waiting ? [`${n.waiting} in line`] : []), ...(n.checking ? [`${n.checking} checking`] : [])];
  return parts.join(", ");
}

export const NEEDS_CONFIRM_TAIL =
  "turning the merge queue off removes them from the queue and stops the check that runs; their branches, commits and drafts stay. Confirm it (confirm: true).";

export function registerMergeSwitchRoutes(app: Hono<any>, deps: SwitchRouteDeps): void {
  // One flip at a time per project: a second click waits for the first to finish.
  const flips = new Map<string, Promise<unknown>>();
  const serial = <T>(root: string, fn: () => Promise<T>): Promise<T> => {
    const prev = flips.get(root) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const kept = next.catch(() => {});
    flips.set(root, kept);
    void kept.then(() => {
      if (flips.get(root) === kept) flips.delete(root);
    });
    return next;
  };

  app.post("/api/merge-queue/projects/:project/switch", async (c) => {
    try {
      const why = deps.notPage?.(c) ?? null;
      if (why) throw new SwitchFailure("forbidden", why);
      const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
      if (!b || typeof b !== "object" || Array.isArray(b) || typeof b.on !== "boolean") throw new SwitchFailure("invalid-request", "the body is {on: true | false, confirm?: true}");
      if (b.confirm !== undefined && typeof b.confirm !== "boolean") throw new SwitchFailure("invalid-request", "confirm is true or false");
      const on = b.on;
      const confirm = b.confirm === true;
      const id = c.req.param("project") ?? "";
      const root = await deps.rootOf(id);
      if (!root) throw new SwitchFailure("not-found", `no project ${id}`);
      const out = await serial(root, async () => {
        if (deps.isOn(root) === on) return { on, changed: false };
        if (!on) {
          const blocked = await deps.blocked(root);
          if (blocked) throw new SwitchFailure("busy", blocked);
          const inLine = await deps.inLine(root);
          if (inLine.waiting + inLine.checking > 0 && !confirm) throw new SwitchFailure("needs-confirm", `${inLineWords(inLine)}: ${NEEDS_CONFIRM_TAIL}`, { inLine });
        }
        // Back on: whatever a cut-short turn-off left held is removed first, while the switch still reads off, so turning
        // the queue back on never re-queues anything.
        if (on) await deps.turnOff(root);
        deps.set(root, on);
        let removed: number | undefined;
        if (!on) {
          try {
            removed = (await deps.turnOff(root)).removed;
          } catch (err) {
            // Never left off with branches still held: the switch goes back on, and the user can try again.
            deps.set(root, true);
            await deps.switched(root).catch(() => {});
            throw new SwitchFailure("busy", `The merge queue couldn't be turned off (${err instanceof Error ? err.message : String(err)}); it is still on.`);
          }
        }
        await deps.switched(root);
        return { on, changed: true, ...(removed !== undefined ? { removed } : {}) };
      });
      return c.json(out, 200, { "Cache-Control": "no-store" });
    } catch (e) {
      const f = e instanceof SwitchFailure ? e : new SwitchFailure("busy", e instanceof Error ? e.message : String(e));
      return c.json({ error: { code: f.code, message: f.message, ...f.extra } }, STATUS[f.code]);
    }
  });
}

const WORDS = {
  overseer: "Only you turn a project's merge queue on or off: the Overseer can't.",
  local: "A project's merge queue is turned on or off only on this computer.",
  chat: "A chat can't turn the merge queue on or off: turn it yourself in Settings → Merge Queue.",
  script: "A script can't turn the merge queue on or off: turn it yourself in Settings → Merge Queue.",
  extension: "An extension can't turn the merge queue on or off: turn it yourself in Settings → Merge Queue.",
};

/** The live wiring: listed projects by id, the switch, the turn-off flow, the page-only rule. */
export function registerLiveMergeSwitchRoutes(app: Hono<any>): void {
  registerMergeSwitchRoutes(app, {
    rootOf: async (id) => {
      const { listProjects } = await import("../projects/spaces");
      try {
        return listProjects().find((p) => p.id === id && !p.archived)?.root ?? null;
      } catch {
        return null;
      }
    },
    isOn: (root) => sw().isOn(root),
    set: (root, on) => sw().set(root, on),
    blocked: async (root) => (await import("./switch-off")).switchBlocked(root),
    inLine: async (root) => (await import("./switch-off")).inLineOf(root),
    turnOff: async (root) => (await import("./switch-off")).turnOff(root),
    switched: async (root) => (await import("./wire")).queueSwitched(root),
    notPage: (c) => pageOnlyRefusal(c, WORDS),
  });
}
