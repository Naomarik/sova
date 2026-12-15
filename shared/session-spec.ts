// One session's own Spec use, read in place from its saved record: the spec tool's calls and, apart,
// the shell runs of the tool's reading commands; the first answered call and the first confirmed
// edit; draft edits as attempts; and the landed wording the queue links to this exact session.
//
// Nothing that the pane doesn't already show leaves this contract: no message text, tool output,
// command text, draft name or prose, file path, session/entry/tool-call id, hash, promise id,
// revision or mode id. A session is read alone: a parent's answer never carries a worker's figures,
// nor a worker's its parent's (each opens its own tab). Types only.

/** The spec tool's own calls, by what the saved record shows of each. */
export interface SessionSpecToolCalls {
  attempted: number;
  /** Its answer was read: a finished spec answer. */
  answered: number;
  /** Refused, failed, cut off or unreadable: a call, never a look. */
  failed: number;
  /** The saved record doesn't hold its result, or the record is cut short. */
  unknown: number;
}

/** Spec command attempts (shell runs of the tool's reading commands), apart, never summed. */
export interface SessionSpecCommandCalls {
  attempted: number;
  /** Its result is an error or a non-zero exit: an attempt, never an answer. */
  failed: number;
  /** The saved record holds no result for it. */
  unknown: number;
  /** It returned, but its answer is never read as a delivery. */
  unconfirmed: number;
}

/**
 * Whether the first answered spec tool call came before the session's first confirmed edit.
 * `before`/`after` need both; `no` is a known "didn't look" (an edit, no answer, and no command or
 * unanswered call that could have answered); `no-edit` is a complete record with no confirmed edit
 * (nothing to compare, shown "No confirmed edit", never "didn't look"); `unknown` always says why.
 */
export type SessionSpecLookedFirst = "before" | "after" | "no" | "no-edit" | "unknown";

/**
 * Fixed, privacy-safe machine reasons; the page maps each to its own words. A landed `why` is the
 * landed read's own safe sentence, never session text.
 */
export type SessionSpecWhy =
  | "no-confirmed-edit"
  | "command-unconfirmed"
  | "answer-missing"
  | "record-cut"
  | "edit-not-read"
  | "mapping-not-read"
  | "no-result"
  | "no-path"
  | "no-time"
  | "outside-project";

/** Delivery counts only: no passage id ever leaves this read. */
export interface SessionSpecDelivered {
  whole: number;
  clipped: number;
  titleOnly: number;
}

/** One row of the tab's timeline, in the order the session recorded it. */
export type SessionSpecEvent =
  | // a spec tool call: answered, failed, or its result isn't held
    { kind: "read"; source: "tool"; at?: string; outcome: "answer" | "failure" | "unknown"; delivered: SessionSpecDelivered }
  | // an identifiable spec command attempt; never an answer
    { kind: "read"; source: "command"; at?: string; outcome: "failure" | "unknown" | "unconfirmed" }
  | // the session's first confirmed edit, marked; counts only, never the file path
    { kind: "edit"; at?: string; first: true; mapped?: number; promises?: number; why?: "mapping-not-read" | "no-path" | "outside-project" }
  | // every confirmed draft edit; `first` when it is also the first confirmed edit
    { kind: "draft"; at?: string; first?: true }
  | // a draft edit the record cannot confirm: named, never counted as a draft edit
    { kind: "edit-unconfirmed"; at?: string; draft: true; why: "no-result" | "no-time" | "outside-project" }
  | // a landing the queue links to this exact session; counts only, no revision or promise ids
    { kind: "landing"; at: string; wording: "updated" | "neutral" | "unknown"; updated: number };

/** Landed wording for this session, reduced to counts: exact session link only, else unknown. */
export type SessionSpecLanded =
  | { read: "ok"; landings: number; counts: { updated: number; neutral: number; unknown: number }; why?: string }
  | { read: "unknown"; why: string } // no landed entry names this session — not known
  | { read: "not-read"; why: string }; // relayed, or history unavailable — not read

/** One session's own figures: parent or worker, never merged with another session's. */
export interface SessionSpecActor {
  actor: "parent" | "worker";
  /** A saved line is not JSON: its absence proves nothing, so unknowns stay unknown. */
  record: "ok" | "incomplete";
  calls: { tool: SessionSpecToolCalls; command: SessionSpecCommandCalls };
  /** The first answered spec tool call, ISO 8601 UTC; absent when none or when its entry had no time. */
  firstAnswerAt?: string;
  /** The first confirmed edit, ISO 8601 UTC; absent when none or when its entry had no time. */
  firstEditAt?: string;
  lookedFirst: SessionSpecLookedFirst;
  /** The reason for `unknown` or `no-edit`, and for an edit whose mapping wasn't read. */
  why?: SessionSpecWhy;
  /** Confirmed edits under the spec's drafts folder: attempts, never updates. */
  draftEdits: number;
  /** The tab's rows in recorded order; landings merged by `at`. */
  events: SessionSpecEvent[];
  landed: SessionSpecLanded;
}

/**
 * A session read alone: a worker's own tab uses the same shape. No answer lists another session's
 * figures, so there is no worker list on the wire.
 */
export type SessionSpecWorker = SessionSpecActor;

/** GET /api/sessions/spec?path=… — one local session, its whole saved active branch, no period. */
export type SessionSpecView =
  | {
      read: "ok";
      session: SessionSpecActor;
      /** Whether current promise mapping was read; null = the session is outside a project. */
      project: { spec: "read" | "not-read" } | null;
    }
  | { read: "not-read"; why: string };
