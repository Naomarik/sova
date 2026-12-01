// The chat message cap on the HTTP roads into a chat (POST /api/chat/frames, /api/chat/action, /api/sessions,
// /api/sessions/prompt, /api/session-groups/:id/prompt): CHAT_FRAME_MAX_BYTES, as a chat socket holds, plus a little
// room for the JSON around the message. PUT /api/sessions/draft has none, so a draft the composer kept always saves.
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { CHAT_FRAME_MAX_BYTES } from "../shared/chat-frame";

/** Room for the request's own JSON (path, ids, options) beside a message at the cap. */
export const CHAT_BODY_SLACK_BYTES = 64 * 1024;
/** The most a request into a chat may carry. */
export const CHAT_BODY_MAX_BYTES = CHAT_FRAME_MAX_BYTES + CHAT_BODY_SLACK_BYTES;
/** What an oversized request hears, with 413. */
export const CHAT_BODY_TOO_BIG_TEXT = `That message is too big to send (over ${CHAT_FRAME_MAX_BYTES / (1024 * 1024)} MB).`;

const limit = bodyLimit({ maxSize: CHAT_BODY_MAX_BYTES, onError: (c) => c.json({ error: CHAT_BODY_TOO_BIG_TEXT }, 413) });

/**
 * `handler` behind the cap: 413 with the sentence before the body is read past it. One handler, so the route stays one
 * registration in app.routes (server/merge-routes.test.ts counts them).
 */
export function chatBodyLimited<H extends (c: any) => Response | Promise<Response>>(handler: H): H {
  return (async (c: Context) => {
    let res: Response | undefined;
    const refused = await limit(c, async () => {
      res = await handler(c);
    });
    return refused ?? res!;
  }) as H;
}
