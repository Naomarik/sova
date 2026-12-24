import type { Context, Hono } from "hono";
import { parseCheckStart } from "../shared/check-chats";
import { requestExtension } from "./auth";
import { CheckChats, CheckRefusal, liveCheckDeps, type CheckCreate, type CheckDeps } from "./check-chats";
import { extensionSenderOf } from "./extension-sender";
import { listedExtension, listedExtensions } from "./extensions";

/** Anyone but an extension's key: a check chat always belongs to an extension. */
export const CHECK_CHATS_KEY_ONLY = "Only an extension's key starts, reads and stops check chats (x-sova-token: its key).";
const NOT_YOURS = "This extension has no check chat with that id.";
const NO_STORE = { "cache-control": "no-store" };

let live: CheckChats | null = null;
/** The keeper a server start resumes (server/index.ts); null before the routes are registered. */
export const checkChats = (): CheckChats | null => live;

/** Whether the extension's check chats go on running: not once it is off or off the list, asked at each look of the watch.
    A list that can't be read whole says nothing about anyone. */
export const checkChatsRunFor = (id: string): boolean => {
  if (listedExtensions() === null) return true;
  const l = listedExtension(id);
  return !!l && l.state !== "off";
};

/**
 * POST /api/extensions/check-chats starts one, GET lists the asking extension's own with how each stands, GET
 * …/:id answers one, POST …/:id/stop stops one. `deps.create` makes the session file for the request that asked, so its record of who
 * started the chat is the extension.
 */
export function registerCheckChatRoutes(app: Hono<any>, deps: { create(c: Context, ...a: Parameters<CheckCreate>): ReturnType<CheckCreate>; folderError: CheckDeps["folderError"] }): CheckChats {
  const keeper = new CheckChats(liveCheckDeps({ folderError: deps.folderError, extensionOn: checkChatsRunFor }));
  live = keeper;
  const own = (c: Context): string | null => ((c.env as { meshPeer?: unknown } | undefined)?.meshPeer ? null : requestExtension(c));

  app.post("/api/extensions/check-chats", async (c) => {
    const ext = own(c);
    const from = ext ? extensionSenderOf(c) : null;
    if (!ext || !from) return c.json({ error: CHECK_CHATS_KEY_ONLY }, 403, NO_STORE);
    const body = parseCheckStart(await c.req.json().catch(() => null));
    if (!body.ok) return c.json({ error: body.error, code: "invalid" }, 400, NO_STORE);
    try {
      return c.json(await keeper.start({ id: ext, title: from.title }, from, body.start, (...a) => deps.create(c, ...a)), 201, NO_STORE);
    } catch (err) {
      if (err instanceof CheckRefusal) return c.json({ error: err.message, code: err.code }, err.status, NO_STORE);
      throw err;
    }
  });
  app.get("/api/extensions/check-chats", (c) => {
    const ext = own(c);
    return ext ? c.json({ checks: keeper.list(ext) }, 200, NO_STORE) : c.json({ error: CHECK_CHATS_KEY_ONLY }, 403, NO_STORE);
  });
  // One of its own, running or ended: what a program that was down when it ended asks.
  app.get("/api/extensions/check-chats/:id", (c) => {
    const ext = own(c);
    if (!ext) return c.json({ error: CHECK_CHATS_KEY_ONLY }, 403, NO_STORE);
    const r = keeper.get(ext, c.req.param("id"));
    return r ? c.json(r, 200, NO_STORE) : c.json({ error: NOT_YOURS }, 404, NO_STORE);
  });
  app.post("/api/extensions/check-chats/:id/stop", async (c) => {
    const ext = own(c);
    if (!ext) return c.json({ error: CHECK_CHATS_KEY_ONLY }, 403, NO_STORE);
    const r = await keeper.stop(ext, c.req.param("id"));
    return r ? c.json(r, 200, NO_STORE) : c.json({ error: NOT_YOURS }, 404, NO_STORE);
  });
  return keeper;
}

/**
 * At a server start: running ones are watched again with the time they have left, once the chats a previous server left
 * are taken back. One made by a start that a crash cut short, so on no record, is put away like a leftover reviewer.
 */
export async function resumeCheckChats(): Promise<void> {
  const keeper = live;
  if (!keeper) return;
  const bootedAt = Date.now();
  const { chatsReady } = await import("./chat-handle");
  await chatsReady();
  keeper.resume();
  // Not in the start's first moments, as the reviewer sweep isn't (server/merge-queue/reviewer.ts).
  const [{ SWEEP_DELAY_MS }, { liveRetireDeps, retireChat }, { listSessions }] = await Promise.all([import("./merge-queue/reviewer"), import("./merge-queue/retire"), import("./sessions-index")]);
  const t = setTimeout(() => {
    void (async () => {
      const left = (await listSessions()).filter((s) => s.checkChat && !s.archived && !keeper.knows(s.id) && Date.parse(s.createdAt) < bootedAt);
      const deps = await liveRetireDeps();
      for (const s of left) await retireChat(s.path, { ...deps, waitMs: 0, log: (l) => console.warn(`[check-chats] ${l}`) });
    })().catch((err) => console.warn(`[check-chats] sweep failed: ${err instanceof Error ? err.message : String(err)}`));
  }, SWEEP_DELAY_MS);
  (t as { unref?: () => void }).unref?.();
}
