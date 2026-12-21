import { chatHandle } from "./chat-handle";
import { decisions, decisionSettings, decisionsReady } from "./decide-runtime";
import { sessionOwnMessages } from "./message-input";
import type { LabellerDeps } from "./message-labeller";
import { messageLabelStore } from "./message-labels";
import { listedSessionAt, listSessions } from "./sessions-index";

/**
 * The message labeller's wiring as the server runs it (§app.message-labels/labelling): the Decisions
 * switch as saved, the server's one decision chain while it can answer, the session list, the label
 * store. Its own module so the settings proof (server/settings-proof/) drives this very wiring with only
 * the outer ports replaced, rather than a copy of it.
 */
export const messageLabellerDeps = (): LabellerDeps => ({
  settings: decisionSettings,
  provider: () => (decisionsReady() ? decisions() : null),
  list: listSessions,
  row: listedSessionAt,
  held: (path) => !!chatHandle(path),
  read: sessionOwnMessages,
  store: messageLabelStore,
});
