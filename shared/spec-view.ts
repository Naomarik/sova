import type { SpecActivity } from "./spec-activity";

/** UTC calendar days. An event belongs to this interval iff since <= day < until. */
export interface SpecInterval {
  since: string;
  until: string;
  bounds: "[)";
}

export type SpecCountId = "promises" | "checked" | "with-decisions" | "with-tests" | "decisions" | "unlinked" | "results" | "edits";

export interface SpecCount {
  id: SpecCountId;
  label: string;
  definition: string;
  denominator: number | null;
  denominatorLabel: string;
  /** IDs in this list, not indexes. Results live under tests, activity under activity.rows. */
  of: "promises" | "decisions" | "unlinked" | "results" | "activity";
  /** The count is rows.length; null means not read. Empty and unread counts say why. */
  rows: string[] | null;
  why?: string;
}

export type SpecPromiseTestState = "passing" | "failed" | "stale" | "missing" | "partial" | "none-linked";

export interface SpecPromise {
  id: string;
  title: string;
  kind: string;
  file: string;
  labels: { authority?: string; evidence?: string };
  agreed?: { by: string; at: string };
  check: {
    mark: "checked" | "unchecked";
    binding: "matches" | "changed" | "no-check";
    at?: string;
    by?: string;
    revision?: string;
  };
  codeMoved: "moved" | "not-moved" | "no-check" | "unknown";
  decisionIds: string[];
  testState: SpecPromiseTestState;
}

interface DecisionFacts {
  id: string;
  statement?: string;
  statementGap?: "legacy";
  ask?: string;
  chosenOption?: string;
  basis: "stated" | "accepted-recommendation" | "automatic" | "unknown";
  rule?: string;
  by?: string;
  recordedBy?: string;
  at: string;
  reason?: string;
  supersedes?: string;
}

export interface SpecDecision extends DecisionFacts {
  promise: string;
  inPeriod: boolean;
}

export type SpecUnlinkedReason = "no-target" | "target-not-a-promise" | "target-a-note" | "target-absent-from-spec" | "export-missing";

/** Local decisions not held on a current promise, in the period only. */
export interface SpecUnlinkedDecision extends DecisionFacts {
  promise: null;
  unlinked: SpecUnlinkedReason;
  inPeriod: true;
}

export interface SpecTest {
  id: string;
  promise: string;
  name: string;
  state: "passing" | "failed" | "stale" | "missing";
  /** All observations, newest day first; empty when missing. */
  results: SpecResult[];
}

export interface SpecResult {
  id: string;
  outcome: "passing" | "failed";
  revision: string;
  day: string;
  atRevisionRead: boolean;
  inPeriod: boolean;
}

/** Only the readable checks and named tests contribute to a partial answer. */
export interface SpecChecks {
  read: "ok" | "partial" | "not-read";
  problems: { code: string; message: string }[];
}

/** GET /api/projects/:pid/spec?since=YYYY-MM-DD&until=YYYY-MM-DD */
export interface SpecView {
  state: "ok" | "no-spec" | "no-records" | "unreadable";
  /** Safe explanation when the spec could not be read. */
  why?: string;
  revisionRead: string | null;
  interval: SpecInterval;
  snapshot: SpecCount[];
  events: SpecCount[];
  promises: SpecPromise[];
  decisions: SpecDecision[];
  tests: SpecTest[];
  checks: SpecChecks;
  activity: SpecActivity;
  /** Recorded alignment decisions dated in this interval, response-local ids, no legacy text. */
  unlinked: { read: "ok"; decisions: SpecUnlinkedDecision[]; hasOutsidePeriod: boolean } | { read: "not-read"; why: string };
}

/** GET /api/projects/:pid/spec/promise?id=… ; related rows are in the view, keyed by promise ID. */
export type SpecDetailAnswer = SpecDetail | { state: "unreadable"; why: string };

export interface SpecDetail {
  promise: SpecPromise;
  checks: SpecChecks;
  text: string;
}
