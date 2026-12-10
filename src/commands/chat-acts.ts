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

const replies = new Map<string, (() => string)[]>();

/** A mounted chat view registers how to read its last reply's text ("" with none yet); returns the unregister. */
export function registerReplies(path: string, lastReply: () => string): () => void {
  replies.set(path, [...(replies.get(path) ?? []), lastReply]);
  return () => {
    const rest = (replies.get(path) ?? []).filter((r) => r !== lastReply);
    if (rest.length) replies.set(path, rest);
    else replies.delete(path);
  };
}

/** The last reply's text of `path`'s chat view on screen (the newest view, when it shows in two places): "" when it has
    none yet, null when no view of it is on screen. */
export const lastReplyOf = (path: string | null): string | null => {
  const read = path ? replies.get(path)?.at(-1) : undefined;
  return read ? read() : null;
};
