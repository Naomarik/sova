import type { SignalsDeps } from "./attention-signals";
import { chatHandle } from "./chat-handle";
import { decisions, decisionSettings, decisionsReady, redactForOutside } from "./decide-runtime";
import { decodeWorkers, teamDuties } from "./insights";
import { readLiveRecords } from "./live";
import type { FollowUpDeps } from "./merge-followup";
import { nudgeMarks } from "./session-feed";
import { getSessionSummary, lastReplyOf, listedSessionAt, listSessions } from "./sessions-index";

/**
 * The attention signals' wiring as the server runs it (§app.decisions/attention-signals): the Decisions
 * settings as saved, the server's one decision chain while it can answer, the session list and rows, the
 * live records, the redactor and the marks' push. Its own module so the settings proof
 * (server/settings-proof/) drives this very wiring with only the outer ports replaced, rather than a copy of it.
 */
export const attentionSignalsDeps = (): SignalsDeps => ({
  settings: decisionSettings,
  provider: () => (decisionsReady() ? decisions() : null),
  list: listSessions,
  row: listedSessionAt,
  summary: (path) => getSessionSummary(path),
  lastReply: lastReplyOf,
  held: (path) => !!chatHandle(path),
  liveRecords: () => readLiveRecords({ includeOwn: true }),
  decodeWorkers: (presence) => decodeWorkers(presence),
  duties: teamDuties,
  redact: (value) => redactForOutside(value),
  changed: nudgeMarks,
});

/** A merge's follow-up check as the server runs it (§app.decisions/merge-followup): the same chain and settings. */
export const mergeFollowUpDeps = (): FollowUpDeps => ({ provider: decisions, settings: decisionSettings, ready: decisionsReady });
