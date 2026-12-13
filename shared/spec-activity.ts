// The project Spec tab's local activity (§app.organizations/project-spec-activity), as one provider
// answers it: the first edit in the selected UTC interval of a file a promise maps, the passage the
// session's own spec tool result delivered for that promise, and the recorded alignment decisions of
// those sessions. Read in place from the local session files through the neutral history reader; no
// copy is kept. Types only: no runtime code, no harness or pi import.
import type { SpecDecision } from "./spec-view";

/** One promise as the page has it now: the id, its safe title, and the code files its record maps. */
export interface SpecActivityPromise {
  /** The promise's § id, as the spec writes it. */
  id: string;
  /** The promise's title: spec text, never a conversation's. */
  title: string;
  /** The record's `code` files, project-relative with `/` separators. */
  code: readonly string[];
}

/** One actor session: the parent chat, or one worker it ran. The parent and each worker are separate. */
export interface SpecActivityActor {
  /** The session id. It is the actor's identity and its row key; never its conversation. */
  key: string;
  kind: "parent" | "worker";
  /** A project-safe name built from ids and worker names, never a session title or first message. */
  label: string;
  /** For a worker: the session id of the chat that ran it, when the record names one. */
  parentKey?: string;
  /** For a worker: its name in the parent (a team id or role), when the record names one. */
  name?: string;
}

/** The first edit in the interval, in the project's own relative paths. */
export interface SpecActivityEdit {
  /** ISO 8601 UTC, from the session's own record. */
  at: string;
  /** Project-relative, `/`-separated: the file the promise maps that the edit touched. */
  path: string;
  /** The harness tool that made the edit: `edit` or `write`. */
  tool: string;
}

/** The passage the session's own spec tool result delivered for the promise. */
export interface SpecActivityPassage {
  /** The § the result delivered; the promise's id when it delivered the promise itself. */
  id: string;
  /**
   * The record's version as the result carried it: its `agreed.at` when the result had one.
   * Absent when the result carried no agreement, never guessed.
   */
  version?: string;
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
  /** Unique in this answer: the actor's key and the promise id. */
  id: string;
  /** The promise the edit mapped: data, never a conclusion about what the edit meant. */
  promise: string;
  /** The promise's title, spec text. */
  promiseTitle: string;
  actor: SpecActivityActor;
  edit: SpecActivityEdit;
  passage?: SpecActivityPassage;
  classification: SpecActivityClass;
  /** A short machine reason for an unknown or incomplete row; never conversation text or guessed facts. */
  why?: string;
}

/** A session in the project that edited files in the interval but mapped no promise. */
export interface SpecActivityMappingGap {
  id: string;
  actor: SpecActivityActor;
  /** The session's first edit in the interval, ISO 8601 UTC; absent when it made none. */
  at?: string;
}

/** A candidate session whose saved record could not be read, so its activity is unknown, never zero. */
export interface SpecActivityUnread {
  actor: SpecActivityActor;
  why: "session-missing" | "session-unreadable";
}

/** One actor's rows, kept apart from the parent's and every other worker's. */
export interface SpecActivityGroup {
  actor: SpecActivityActor;
  /** The row ids this actor contributed, in row order. */
  rows: string[];
  /** How many rows fall in each classification. */
  counts: Record<SpecActivityClass, number>;
}

/** A decision an alignment recorded in a local session: only the fields the spec may keep. */
export type SpecRecordedDecision = Omit<SpecDecision, "promise" | "unlinked" | "inPeriod"> & {
  /** The § the decision names, or null when it names none. The target check is the caller's. */
  promise: string | null;
};

/** The selected UTC interval: its start included, its end excluded. */
export interface SpecActivityInterval {
  since: string;
  until: string;
  bounds: "[)";
}

/** What the project Spec tab reads for one interval. */
export interface SpecActivity {
  /** `not-read`: the project's local sessions could not be listed or read at all. */
  read: "ok" | "not-read";
  /** Why the whole part is not-read; a sentence the page can word, never a conversation's. */
  why?: string;
  interval: SpecActivityInterval;
  rows: SpecActivityRow[];
  mappingGaps: SpecActivityMappingGap[];
  /** One group for the parent chat and one for each worker; never merged or added together. */
  actors: SpecActivityGroup[];
  /** Local alignment decisions dated in the interval, for the caller's linked/unlinked check. */
  decisions: SpecRecordedDecision[];
  /** Candidate sessions whose files are gone or unreadable; never confused with a session that mapped nothing. */
  unread: SpecActivityUnread[];
}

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
