// A session row's context reading, the one rule the sidebar, the Agents board and a project's Sessions tab share:
// the open chat's live value (this tab's sessionContext) wins over the list's tail value, which can lag a reply
// behind; right after a compaction there is no reading (the chat's head says "compacted" in words); a reading
// counts only with a known window.

import type { ContextInfo, SessionSummary } from "../../shared/protocol";
import { contextReading } from "./context";
import { sessionContext } from "./ui-state";

/** The row's reading now: the live value this tab holds for it, else the list's. */
export const rowContext = (s: Pick<SessionSummary, "path" | "context">): ContextInfo | null => contextReading(sessionContext()[s.path], s.context);
