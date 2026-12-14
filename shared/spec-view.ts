import type { SpecActivity, SpecActivityActor, SpecAdoption } from "./spec-activity";
export type { SpecAdoption } from "./spec-activity";

/** UTC calendar days. An event belongs to this interval iff since <= day < until. */
export interface SpecInterval {
  since: string;
  until: string;
  bounds: "[)";
}

export type SpecCountId = "promises" | "checked" | "with-decisions" | "with-tests" | "decisions" | "unlinked" | "results" | "edits";

export type SpecCount = {
  id: SpecCountId;
  label: string;
  definition: string;
  denominatorLabel: string;
  /** IDs in this list, not indexes. Results live under tests, activity under activity.rows. */
  of: "promises" | "decisions" | "unlinked" | "results" | "activity";
} & (
  | { rows: string[]; denominator: number; why?: string }
  | { rows: null; denominator: null; why: string }
);

/** "not-read": the promise's own check file wasn't read, so which results its tests have is unknown: never "missing" or "none-linked". */
export type SpecPromiseTestState = "passing" | "failed" | "local" | "stale" | "missing" | "partial" | "none-linked" | "not-read";

export interface SpecPromise {
  id: string;
  title: string;
  kind: string;
  file: string;
  labels: { authority?: string; evidence?: string };
  agreed?: { by: string; at: string };
  check: {
    /** "not-read": the promise's own check file wasn't read, so whether a check is kept is unknown: never "unchecked". */
    mark: "checked" | "unchecked" | "not-read";
    binding: "matches" | "changed" | "no-check";
    at?: string;
    by?: string;
    revision?: string;
  };
  codeMoved: "moved" | "not-moved" | "no-check" | "unknown" | "not-read";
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

export interface SpecLocalResult {
  state: "local";
  observed: "passing" | "failed";
  revision: string;
  day: string;
}

export interface SpecTest {
  id: string;
  promise: string;
  name: string;
  /** "not-read": named by the promise's record while its check file wasn't read; its results are unknown, not missing. */
  state: "passing" | "failed" | "local" | "stale" | "missing" | "not-read";
  /** All observations, newest day first; empty when missing or not read. */
  results: SpecResult[];
  /** Only on the owning host. Never counted in results or used to derive the test's state. */
  local?: SpecLocalResult[];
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
type CheckProblem = { code: string; message: string };
export type SpecChecks =
  | { read: "ok"; problems: []; why?: never }
  | { read: "partial"; problems: [CheckProblem, ...CheckProblem[]]; why?: never }
  | { read: "not-read"; problems: [CheckProblem, ...CheckProblem[]]; why: string };

export interface SpecLanding {
  id: string;
  day: string;
  revision?: string;
  state: "updated" | "neutral" | "unknown";
  promise: string | null;
  promiseTitle: string;
  why?: string;
}

export interface SpecPending {
  id: string;
  promise: string;
  promiseTitle: string;
}

export interface SpecMetricBucket {
  id: string;
  label: string;
  rows: string[];
  unknown?: true;
}

export interface SpecMetricGroup {
  actor: SpecActivityActor;
  denominator: number;
  buckets: SpecMetricBucket[];
  /** Row ids with a whole passage before the first edit, for this actor only. */
  timely: string[];
}

export interface SpecAdoptionExclusion {
  actor: SpecActivityActor;
  why: "session-missing" | "session-unreadable" | "session-ownership-unknown" | "first-turn-unknown";
}

export type SpecMetric = {
  id: "spec-adoption" | "rule-use" | "rule-updates" | "worker-handoffs";
  label: string;
  definition: string;
  denominatorLabel: string;
  of: "sessions" | "activity" | "landings";
  /** Candidate sessions whose ownership or first turn could not be established. Never part of adoption's denominator. */
  excluded?: SpecAdoptionExclusion[];
  /** The reader could not say how many more candidates lacked a first turn. */
  excludedWhy?: string;
  pendingWhy?: string;
} & (
  | { read: "not-read"; why: string; pending?: SpecPending[] }
  | {
      read: "ok";
      denominator: number;
      /** Disjoint period buckets. Per-actor timing comparisons stay separate in groups. */
      buckets: SpecMetricBucket[];
      groups: SpecMetricGroup[];
      sessions: SpecAdoption[];
      landings: SpecLanding[];
      pending: SpecPending[];
    }
);

/** GET /api/projects/:pid/spec?since=YYYY-MM-DD&until=YYYY-MM-DD */
export type SpecView = {
  revisionRead: string | null;
  interval: SpecInterval;
  snapshot: SpecCount[];
  events: SpecCount[];
  metrics: SpecMetric[];
  promises: SpecPromise[];
  decisions: SpecDecision[];
  tests: SpecTest[];
  checks: SpecChecks;
  activity: SpecActivity;
  /** Recorded alignment decisions dated in this interval, response-local ids, no legacy text. */
  unlinked: { read: "ok"; decisions: SpecUnlinkedDecision[]; hasOutsidePeriod: boolean } | { read: "not-read"; why: string };
} & (
  | { state: "ok" | "no-spec" | "no-records"; why?: never }
  | { state: "unreadable"; why: string }
);

/** GET /api/projects/:pid/spec/promise?id=… ; related rows are in the view, keyed by promise ID. */
export type SpecDetailAnswer = SpecDetail | { state: "unreadable"; why: string };

export interface SpecDetail {
  promise: SpecPromise;
  checks: SpecChecks;
  text: string;
}
