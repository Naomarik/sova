// The size of one message on Sova's sockets, and the shape a chat frame must have to be read at all.
// Shared by the server (server/ws.ts, the HTTP roads into a chat) and the page (the composer's send).

/** The most one chat message may carry, on every road into a chat (the socket, POSTed frames, a first prompt). */
export const CHAT_FRAME_MAX_BYTES = 16 * 1024 * 1024;

/** The most a read-only socket (/ws/watch: a transcript, the session feed, the LLM feed) takes from its client. */
export const WATCH_FRAME_MAX_BYTES = 4 * 1024;

/** The chat cap in the MB the sentences name, so they follow the constant. */
const CAP_MB = CHAT_FRAME_MAX_BYTES / (1024 * 1024);

/**
 * When the messages a chat socket sent while its chat was opening already fill CHAT_FRAME_MAX_BYTES (server/ws.ts),
 * a prompt or steer is refused back to its composer with this, as `{type:"error", code:"refused", clientId}`.
 */
export const CHAT_HOLD_FULL_TEXT = `That message is too big to send while this chat starts (over ${CAP_MB} MB waiting). It's back in the composer.`;

/** The same case for any other kind of frame: `{type:"error", code:"internal"}` naming no send; nothing is handed
    back (the sends still held go on once the chat opens). */
export const CHAT_HOLD_FULL_OTHER_TEXT = `This chat is still starting with over ${CAP_MB} MB waiting, so that wasn't done. Try again once it's open.`;

/** A chat frame Sova can read: a non-null, non-array object with a string `type`. */
export type ChatFrame = { type: string } & Record<string, unknown>;

/**
 * The frame when `raw` (an already-parsed JSON value) has a chat frame's shape, else null. Which
 * kinds exist is not this rule's business: an unknown `type` passes, as it always has.
 */
export function parseChatClientMessage(raw: unknown): ChatFrame | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  return typeof (raw as { type?: unknown }).type === "string" ? (raw as ChatFrame) : null;
}
