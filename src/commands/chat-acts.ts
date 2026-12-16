// What the key table's chat rows (commands/app-keys) and the command palette's chat actions share, so the
// two act the same: the sentences that say why a chat action can't act, the project a chat belongs to, and
// each chat view's last reply (for "Copy the last reply", the text its own Copy puts on the clipboard).
//
// Tiny, pure and DOM-free: the palette's model (lib/palette) imports it, and App's keys do too.

import type { SessionSummary } from "../../shared/protocol";

/** Why a chat action can't act now (the palette shows them under the row; a key says them in a toast). */
export const CHAT_REASON = {
  noComposer: "This chat has no message box on screen.",
  noProject: "This chat isn't in a project.",
  noReply: "This chat has no reply to copy yet.",
  noTranscript: "This chat's transcript isn't on screen.",
  noPlaybooks: "Only a chat open in Sova can send a playbook.",
  notListed: "This chat isn't in the sessions list.",
} as const;

/** The project whose page a chat opens: a project's session, an organization's (when a project claims it), or a
    project overseer's own conversation; null for any other session. */
export const projectIdOf = (s: Pick<SessionSummary, "project" | "org" | "projectOverseer"> | undefined): string | null =>
  s?.project?.projectId ?? s?.org?.projectId ?? s?.projectOverseer?.projectId ?? null;

// ---- each chat view's last reply ----

interface ReplyReader {
  text(): string;
  has(): boolean;
}
const replies = new Map<string, ReplyReader[]>();

/** A mounted chat view registers how to read its last reply's text ("" with none yet) and, cheaper, whether it has one
    (lib/message-actions hasReplyText: what the palette's "Copy the last reply" row reads on every streamed update);
    returns the unregister. */
export function registerReplies(path: string, lastReply: () => string, hasReply: () => boolean = () => lastReply() !== ""): () => void {
  const reader: ReplyReader = { text: lastReply, has: hasReply };
  replies.set(path, [...(replies.get(path) ?? []), reader]);
  return () => {
    const rest = (replies.get(path) ?? []).filter((r) => r !== reader);
    if (rest.length) replies.set(path, rest);
    else replies.delete(path);
  };
}

/** The last reply's text of `path`'s chat view on screen (the newest view, when it shows in two places): "" when it has
    none yet, null when no view of it is on screen. */
export const lastReplyOf = (path: string | null): string | null => {
  const read = path ? replies.get(path)?.at(-1) : undefined;
  return read ? read.text() : null;
};

/** Whether `path`'s chat view on screen has a reply to copy (lastReplyOf would be non-empty), without building its text:
    null when no view of it is on screen. */
export const hasReplyOf = (path: string | null): boolean | null => {
  const read = path ? replies.get(path)?.at(-1) : undefined;
  return read ? read.has() : null;
};
