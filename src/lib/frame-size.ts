// The most one chat message may carry, as the page measures it before anything goes
// (§chat.composer/message-limit): the frame as the socket writes it, JSON in UTF-8, against the one
// constant the server enforces (shared/chat-frame). Pure, for the unit tier.

import { CHAT_FRAME_MAX_BYTES } from "../../shared/chat-frame";

/** What the composer's strip says when Send would carry more than a chat takes (nothing goes, the text
    stays), and when sends come back from a connection the server closed for size (§chat.composer/message-limit). */
export const TOO_BIG_TO_SEND = `That message is too big to send (over ${CHAT_FRAME_MAX_BYTES / (1024 * 1024)} MB). It's still in the composer.`;

/** What a dialog says when its answer is over the limit: nothing goes, and the dialog stays open with it. */
export const ANSWER_TOO_BIG = `That answer is too big to send (over ${CHAT_FRAME_MAX_BYTES / (1024 * 1024)} MB). The dialog is still open.`;

/** Whether `frame`, as the socket writes it (JSON, UTF-8), is over `max` bytes, the most a chat
    message may carry (shared/chat-frame). A UTF-16 unit is 1 to 3 UTF-8 bytes once JSON has escaped
    every lone surrogate, so only a frame between max/3 and max units is counted byte by byte. */
export function frameTooBig(frame: unknown, max = CHAT_FRAME_MAX_BYTES): boolean {
  const s = JSON.stringify(frame) ?? "";
  if (s.length > max) return true;
  if (s.length * 3 <= max) return false;
  return new TextEncoder().encode(s).length > max;
}
