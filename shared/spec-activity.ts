// A project's local Spec activity, as one provider answers it: the first edit in the selected UTC
// interval of a file a promise maps, the passage the session's own spec tool result delivered for
// that promise, and the recorded alignment decisions of those sessions. Read in place from the local
// session files through the neutral history reader; no copy is kept.
//
// Nothing host-local reaches this contract. Actors are response-local (a1, a2, ...), their labels are
// synthetic, and every row, gap, group and decision refers to those keys only: no session id, worker
// id, parent session id, path below the project, entry id or hash of one. Types only.
import type { SpecDecision } from "./spec-view";

/** One promise as the page has it now: the id, its safe title, and the code files its record maps. */
export interface SpecActivityPromise {
  /** The promise's id, as the spec writes it. */
  id: string;
  /** The promise's title: spec text, never a conversation's. */
  title: string;
  /** The record's `code` files, project-relative with `/` separators. */
  code: readonly string[];
  /**
   * For each of the promise's code files, the earliest landed revision that carried the promise and
   * mapped that file, with the revision's id and time. Existence is per promise and file: the
   * record's own `agreed` is restamped on every rewrite, so it never proves when the promise began.
   * Absent means the landed history was not readable: existence is unknown, never false.
   */
  mappedSince?: readonly { file: string; revision: string; at: string }[];
}

/** One actor session: the parent chat, or one worker it ran. The parent and each worker are separate. */
export interface SpecActivityActor {
  /** Response-local: a1, a2, ... The same session in another answer may be another key. */
  key: string;
  kind: "parent" | "worker";
  /** Synthetic: "Chat" for a parent, "Worker 1", "Worker 2", ... for workers in a deterministic order. */
  label: string;
  /** For a worker: the response-local key of its parent actor, when the parent is an actor in this answer. */
  parent?: string;
}

/** The first edit in the interval, in the project's own relative paths. */
export interface SpecActivityEdit {
  /** ISO 8601 UTC, from the session's own record. */
  at: string;
  /** Project-relative, `/`-separated: the file the promise maps that the edit touched. Never absolute. */
  path: string;
  /** The harness tool that made the edit: `edit` or `write`. */
  tool: string;
}

/** The promise's version as the delivered passage carried it: never a content digest. */
export interface SpecActivityVersion {
  kind: "agreed";
  /** The promise's recorded agreement time (`agreed.at`) the result carried. */
  at: string;
}

/** The passage the session's own spec tool result delivered for the promise. */
export interface SpecActivityPassage {
  /** The id the result delivered; the promise's id when it delivered the promise itself. */
  id: string;
  /** The agreement the result carried, or null when it carried none. */
  version: SpecActivityVersion | null;
  /** `whole`: the full passage; `clipped`: a partial fragment; `title-only`: only its id and title. */
  delivery: "whole" | "clipped" | "title-only";
  /** When the session recorded the result, ISO 8601 UTC; absent when its record had no time. */
  at?: string;
}

/** The row's one classification. Seven values, each shown apart, never collapsed. */
export type SpecActivityClass =
  | "before"
  | "after"
  | "partial"
  | "title-only"
  | "none-full-capture"
  | "incomplete-record"
  | "unknown";

/** One actor session × one promise it mapped. */
export interface SpecActivityRow {
  /** Response-local row key: r1, r2, ... */
  id: string;
  /** The promise the edit mapped: data, never a conclusion about what the edit meant. */
  promise: string;
  /** The promise's title, spec text. */
  promiseTitle: string;
  actor: SpecActivityActor;
  edit: SpecActivityEdit;
  passage?: SpecActivityPassage;
  classification: SpecActivityClass;
  /** Whether the promise already existed at the edit: true, false, or unknown when no agreement time is kept. */
  preExisting: boolean | null;
  /** A worker row: the rule was attached by the handoff, delivered independently, or the evidence is missing. */
  handoff?: "attached" | "independent" | "unknown";
  /** A short machine reason for an unknown or incomplete row; never conversation text or guessed facts. */
  why?: string;
}

/** A session whose first user turn is in the interval that mapped no promise: a rule-use gap, not an adoption gap. */
export interface SpecActivityMappingGap {
  /** Response-local row key: g1, g2, ... */
  id: string;
  actor: SpecActivityActor;
  /** The session's first edit in the interval, ISO 8601 UTC; absent when it made none. */
  at?: string;
  /** Why a confirmed edit could not be charged: no path, no time, outside the project, or unconfirmed. */
  why?: "no-path" | "no-time" | "outside-project" | "edit-unconfirmed";
}

/** A candidate session whose saved record could not be read, so its activity is unknown, never zero. */
export interface SpecActivityUnread {
  actor: SpecActivityActor;
  why: "session-missing" | "session-unreadable" | "session-ownership-unknown" | "edit-unconfirmed";
}

/** One actor's rows, kept apart from the parent's and every other worker's. */
export interface SpecActivityGroup {
  actor: SpecActivityActor;
  /** The response-local row ids this actor contributed, in row order. */
  rows: string[];
  /** How many rows fall in each classification. */
  counts: Record<SpecActivityClass, number>;
}

/** A decision an alignment recorded in a local session: only the fields the spec may keep. */
export interface SpecRecordedDecision {
  /** Response-local: d1, d2, ... */
  id: string;
  /** The decision's durable spec id, for dedup before the response-local key; absent for a legacy decision. */
  durableId?: string;
  /** The project-safe statement; absent for a legacy decision, whose text is withheld. */
  statement?: string;
  /** Why a legacy decision has no statement; its text may be a private message. */
  statementGap?: "legacy";
  ask?: string;
  chosenOption?: string;
  basis: "stated" | "accepted-recommendation" | "automatic" | "unknown";
  rule?: string;
  /** Who decided, only when the decision recorded a person. */
  by?: string;
  /** Who recorded it; absent for a legacy decision, which recorded no caller. */
  recordedBy?: string;
  /** ISO 8601, the decision's own time. */
  at: string;
  /** The reason only when one was supplied. */
  reason?: string;
  /** The response-local d-key of the decision this replaces, when both are in this answer. */
  supersedes?: string;
  /** The record id the decision names, or null when it names none. The linked/unlinked check is the caller's. */
  promise: string | null;
}

/** The selected UTC interval: its start included, its end excluded. */
export interface SpecActivityInterval {
  since: string;
  until: string;
  bounds: "[)";
}

/** One session in the Spec adoption denominator: its first user turn and the mode then in force. */
export interface SpecAdoption {
  /** Response-local: ad1, ad2, ... */
  id: string;
  actor: SpecActivityActor;
  /** ISO 8601 UTC of the session's first user turn, inside the interval. */
  firstTurnAt: string;
  /** The mode in force at that turn; absent when the session did not record it (unknown, not a default). */
  mode?: { spec: boolean; rest: string };
}

interface SpecActivityBase {
  interval: SpecActivityInterval;
  /** Every readable project session whose first user turn is in the interval, no-edit and spec-off included. */
  adoption: SpecAdoption[];
  rows: SpecActivityRow[];
  mappingGaps: SpecActivityMappingGap[];
  /** One group for the parent chat and one for each worker; never merged or added together. */
  actors: SpecActivityGroup[];
  /** Candidate sessions whose files are gone or unreadable; never confused with a session that mapped nothing. */
  unread: SpecActivityUnread[];
  /**
   * Readable sessions with no observable first user turn: they cannot be placed in or out of the
   * period, so they are listed apart and never enter the adoption denominator. Response-local keys.
   */
  unknownFirstTurn?: SpecActivityActor[];
}

/** What the project Spec tab reads for one interval: a read part, or a not-read part that says why. */
export type SpecActivity =
  | (SpecActivityBase & { read: "ok"; why?: never })
  | (SpecActivityBase & { read: "not-read"; why: string });

/** What the reader needs: the project, its current promises, and the UTC interval. */
export interface SpecActivityQuery {
  projectId: string;
  /** The project's own root on this host, the folder its code paths are relative to. */
  projectRoot: string;
  promises: readonly SpecActivityPromise[];
  /** An ISO date or date-time; a bare date means 00:00:00.000Z. */
  since: string;
  /** An ISO date or date-time; a bare date means 00:00:00.000Z. */
  until: string;
}

/** The provider's complete answer: the activity, then the decisions the same sessions recorded. */
export interface SpecActivityAnswer {
  activity: SpecActivity;
  /** Every recorded local decision with its `at`, unfiltered: the API keeps the period and its own flag. */
  decisions: SpecLocalDecisions;
}

/** The Spec view's local-decisions part, apart from the activity rows; the caller filters its period. */
export type SpecLocalDecisions =
  | { read: "ok"; decisions: SpecRecordedDecision[] }
  | { read: "not-read"; why: string };

/** Re-exported for the view's decision type, which the local decisions mirror where they can. */
export type SpecViewDecision = SpecDecision;
