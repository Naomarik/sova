import type { ToolSpec } from "../shared/harness";
import type { SessionSummary } from "../shared/protocol";
import { fixedNameRefusal } from "../shared/fixed-names";
import { cleanSessionTitle, SESSION_TITLE_MAX, setSessionTitle } from "./session-titles";

/**
 * `rename_chat`: an ordinary chat's agent renames its OWN chat, at its user's word (al_1 agent-rename). Served to a
 * plain chat only (server/chat-handle.ts servedToolsForChat), never to a worker, an overseer or a chat whose name Sova
 * fixes. It takes no chat id: the chat is the one the call came from. The name is stored as Sova's title with the
 * provenance "agent" (server/session-titles.ts), never written into the session file, and only in a turn the user's
 * own typed message started (the call's `own`); any other turn is refused with one sentence and changes nothing.
 * Nothing announces it beyond the tool's own step in the transcript.
 */

export const CHAT_RENAME_TOOL = "rename_chat";

export const CHAT_RENAME_DESCRIPTION =
  "Rename this chat: the name it shows in Sova's chat list and at the top of the chat. Use it only when the user asks you to rename the chat. " +
  `name: a short label, 2–5 words, at most 36 characters (up to ${SESSION_TITLE_MAX} are accepted); an empty name puts the chat's original title back. ` +
  "It renames only this chat, it replaces whatever name the chat had, and it works only in a turn the user's own message started.";

export const CHAT_RENAME_PARAMETERS = {
  type: "object",
  properties: {
    name: { type: "string", description: "The chat's new name; empty to put its original title back." },
  },
  required: ["name"],
  additionalProperties: false,
} as const;

/** The one sentence a call outside a turn the user's own message started is refused with. */
export const CHAT_RENAME_NOT_OWN = "Only the user's own message can have this chat renamed, so its name is unchanged.";
export const CHAT_RENAME_BAD_NAME = `A chat's name is 1–${SESSION_TITLE_MAX} characters with no control characters, so its name is unchanged.`;
export const CHAT_RENAME_NOT_FOUND = "This chat's session file wasn't found, so its name is unchanged.";

export interface ChatRenameHost {
  /** The call runs in a turn the user's own typed message started (the server-hosted call's `attended` and `own`). */
  own(): boolean;
  /** The chat's row now (its id and fixed name), read fresh. */
  summary(path: string): Promise<Pick<SessionSummary, "id" | "title" | "fixedName"> | null>;
}

const sessionsIndex = () => import("./sessions-index");
const defaultSummary = async (path: string) => (await sessionsIndex()).getSessionSummary(path);

/** The tool for the chat whose session file is `path`. */
export function chatRenameTool(path: string, host: Pick<ChatRenameHost, "own"> & Partial<ChatRenameHost>): ToolSpec {
  const summary = host.summary ?? defaultSummary;
  return {
    name: CHAT_RENAME_TOOL,
    label: "Rename chat",
    description: CHAT_RENAME_DESCRIPTION,
    promptSnippet: "rename this chat, only when the user asks",
    parameters: CHAT_RENAME_PARAMETERS as never,
    async execute(_id, params) {
      if (!host.own()) throw new Error(CHAT_RENAME_NOT_OWN);
      const raw = (params as { name?: unknown } | null)?.name;
      if (typeof raw !== "string") throw new Error(CHAT_RENAME_BAD_NAME);
      const title = raw.trim() === "" ? null : cleanSessionTitle(raw);
      if (title === null && raw.trim() !== "") throw new Error(CHAT_RENAME_BAD_NAME);
      const before = await summary(path);
      if (!before) throw new Error(CHAT_RENAME_NOT_FOUND);
      // The same rule as the rename route: a chat Sova names itself keeps that name, and nothing is stored.
      if (before.fixedName) throw new Error(fixedNameRefusal(before.fixedName));
      setSessionTitle(before.id, title, "agent");
      const text = title !== null ? `Renamed this chat to “${title}”.` : `Put this chat's original title back: “${(await summary(path))?.title ?? before.title}”.`;
      return { content: [{ type: "text", text }], details: { title } };
    },
  };
}
