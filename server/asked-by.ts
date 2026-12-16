// Who a session Sova itself makes belongs to when someone asked for it (§app.claude-logins/reserved-chats): a project's
// coding session, a Setup or Project verbs chat, a baton session, a card's button. One thing is carried, the asker's own
// request, and it is read as POST /api/sessions reads its own (session-senders.ts starterFor), only when a session is
// about to be made and only once login reservations are set up:
// - into a request Sova makes to itself, beside it (askedThrough): no header, field or query says it, so none from
//   outside can;
// - into a session made later by a statechart (askedBy, noteAsked): its id is minted as it is asked for, so its starter
//   is recorded under that id at once, before anything is queued. A hold, a slow setup or a restart then loses nothing.
// Nothing passed (a schedule, the merge queue, an overseer's own tool, a statechart's own build): as it was.
import type { Context } from "hono";
import { chatsKnown } from "./chat-handle";
import { OrgError } from "./org-error";
import { ASKER, noteStartedBy, reservationsSetUp, type Starter, starterFor } from "./session-senders";

/** Who asked for a session about to be made; null when it isn't known, so none may be made. */
export type AskedBy = () => Promise<Starter | null>;

export const askedBy = (c: Context): AskedBy => () => starterFor(c, chatsKnown);

/** The third argument of an in-process `app.request` made for `c`'s caller. */
export const askedThrough = (c: Context | undefined): Record<PropertyKey, unknown> | undefined => (c ? { [ASKER]: c } : undefined);

/** Record who asked for session `sessionId`, before anything of it is made. Throws when it must be recorded and can't. */
export async function noteAsked(sessionId: string, asked: AskedBy | undefined): Promise<void> {
  if (!asked || !reservationsSetUp()) return;
  const starter = await asked();
  if (!starter || !noteStartedBy(sessionId, starter)) throw new OrgError("Couldn't record who started this session, so it wasn't made. Try again.", 500);
}
