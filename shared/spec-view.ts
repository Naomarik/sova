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
  /** The promise's own declaration text as the spec keeps it (its heading included), its own span only:
      children and following declarations excluded. The same text the detail route returns. The view carries
      every promise's own text eagerly (about 6 MB on Sova's own spec); absent from an older host. */
  text?: string;
  labels: { authority?: string; evidence?: string };
  /** `older`: the promise text contains the fixed open-difference sentence `It was agreed that <what was agreed>; this is not settled yet.` word for word (even hard-wrapped at single line breaks), so the stamp is older than the text. */
  agreed?: { by: string; at: string; older?: true };
  /** How many differences its record lists as open (`openFindings`). Absent: none. */
  open?: number;
  check: {
    /** "not-read": the promise's own check file wasn't read, so whether a check is kept is unknown: never "unchecked". */
    mark: "checked" | "unchecked" | "not-read";
    binding: "matches" | "changed" | "no-check";
    at?: string;
    by?: string;
    revision?: string;
  };
  /** Compared against the revision read, never the working tree: `moved` is a known difference (changed,
      including a file appearing or disappearing), `not-moved` all files known to match (including paths
      still absent), `unknown` an unavailable comparison (unreadable bytes, malformed check, no revision or
      unread check), `no-check` no check kept. Wording freshness stays in `check.mark`/`check.binding`. */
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
  basis: "stated" | "accepted-recommendation" | "automatic" | "delegated" | "unknown";
  rule?: string;
  by?: string;
  recordedBy?: string;
  at: string;
  /** Why the actual choice was made, whoever gave it (a person, or the model for its own delegated choice).
      Never the recommendation's rationale. */
  reason?: string;
  /** Who supplied `reason`, when recorded: the person as recorded, or a model id. Absent = not recorded. */
  reasonBy?: string;
  /** What was recommended, as it stood when answered; it may differ from the chosen option. */
  recommendation?: string;
  /** Why the recommendation was made (never the reason for the choice, even when accepted). */
  rationale?: string;
  /** Who recommended it (model id), when recorded. */
  recommendedBy?: string;
  /** The model that decided; recorded only with `delegated` or `automatic`. */
  decidedByModel?: string;
  /** The recorder's model, when recorded; `recordedBy` is unchanged. */
  recordedByModel?: string;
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

/**
 * The Rule updates landings counted once each, however many promises a landing touched. Additive to the
 * landing-and-promise table, which keeps its own pair denominator.
 */
export interface SpecDistinctLandings {
  /** What the count is: one landed change per landing, by whether it changed a touched promise's wording. */
  definition: string;
  /** What its unit is out of: landed changes in the period that touched a promise's mapped code. */
  denominatorLabel: string;
  /** Landed changes in the period that touched a promise's mapped code, one per landing; unknown history included. */
  total: number;
  /** Landings that changed the wording of at least one promise whose mapped code they touched. */
  updated: number;
  /** Landings that left every touched promise's wording unchanged. */
  neutral: number;
  /** Landings with no observed wording change whose history or a touched promise's wording couldn't be read. */
  unknown: number;
}

/** A promise a landed change touched, and what that landing did to its wording. */
export interface SpecSessionLandingPromise {
  /** The promise's id, as the spec writes it. */
  id: string;
  /** Its title: spec text, never a conversation's. */
  title: string;
  /** True when the landing changed this promise's wording; false when it was read and unchanged; null when unreadable. */
  changed: boolean | null;
  why?: string;
}

/** One landed change the merge queue links to this exact session, counted once however many promises it touched. */
export interface SpecSessionLanding {
  /** Response-local row key: s1, s2, ... */
  id: string;
  /** ISO 8601 UTC, the landing's time. */
  at: string;
  revision?: string;
  /** True when at least one touched promise's wording changed; false when all were read and unchanged; null when unreadable. */
  updated: boolean | null;
  /** Every promise whose mapped code the landing touched, each with its own outcome. */
  promises: SpecSessionLandingPromise[];
  why?: string;
}

/** A session's landed wording, read from the queue entries whose own session is exactly this session. */
export type SpecSessionLandings =
  | {
      state: "linked";
      /** Distinct landings the session owns that touched a promise's mapped code; equals landings.length. */
      denominator: number;
      counts: { updated: number; neutral: number; unknown: number };
      landings: SpecSessionLanding[];
      /** A known-zero reason when no linked landing touched a promise's mapped code. */
      why?: string;
    }
  | { state: "unknown"; why: string }
  | { state: "not-read"; why: string };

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
      /** Rule updates only: the same landings counted once each, beside the pair breakdown. */
      distinctLandings?: SpecDistinctLandings;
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
  /** Headings whose record lists open differences: something agreed that no promise covers. In no count. Absent: none. */
  headings?: { id: string; title: string; text: string; open: number }[];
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
