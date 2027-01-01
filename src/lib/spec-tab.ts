// A project's Spec tab: what the page says about the view the server reads
// (`shared/spec-view.ts`). Every count, state and gap is worded here from the fields the view carries and nothing
// else: a figure is the length of the rows a count names, a missing field is said in words, and an unread part is
// never a zero. No DOM and no Solid: the page draws these, the tests read them.

import type { SpecActivityActor, SpecActivityClass, SpecActivityGroup, SpecActivityMappingGap, SpecActivityRow, SpecActivityUnread, SpecActivityUse, SpecFirstTurn, SpecLookedFirst, SpecUseAnswer, SpecUseExcluded, SpecUseTotals } from "../../shared/spec-activity";
import type { SpecAdoption, SpecAdoptionExclusion, SpecChecks, SpecCount, SpecDecision, SpecDistinctLandings, SpecLanding, SpecMetric, SpecMetricBucket, SpecMetricGroup, SpecInterval, SpecPromise, SpecResult, SpecTest, SpecUnlinkedDecision, SpecUnlinkedReason, SpecView } from "../../shared/spec-view";

// ---- the period ---------------------------------------------------------------------------------

/** The periods the page offers, in UTC days ending with today; the first listed is where it opens. */
export const SPEC_PERIOD_DAYS = [30, 7, 90] as const;
export type SpecPeriodDays = (typeof SPEC_PERIOD_DAYS)[number];
export const periodLabel = (days: number): string => `Last ${days} days`;

const DAY_MS = 86_400_000;
const ymd = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const dayMs = (day: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return ymd(ms) === day ? ms : null;
};

/** The last `days` UTC days, today included: it starts at `since` and ends before `until` (tomorrow). */
export function periodOf(days: number, now = Date.now()): { since: string; until: string } {
  const until = Math.floor(now / DAY_MS) * DAY_MS + DAY_MS;
  return { since: ymd(until - days * DAY_MS), until: ymd(until) };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A UTC calendar day as written, never shifted by the reader's time zone: "Dec 3" ("Dec 3, 2025" in another year). */
export function utcDay(day: string, now = Date.now()): string {
  const ms = dayMs(day);
  if (ms === null) return day;
  const d = new Date(ms);
  const year = d.getUTCFullYear() === new Date(now).getUTCFullYear() ? "" : `, ${d.getUTCFullYear()}`;
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}${year}`;
}

/** A recorded instant in UTC, to the minute: "Dec 3, 14:06 UTC". A bare day stays a day; anything unreadable is shown as kept. */
export function utcStamp(at: string, now = Date.now()): string {
  if (dayMs(at) !== null) return utcDay(at, now);
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return at;
  const iso = new Date(ms).toISOString();
  return `${utcDay(iso.slice(0, 10), now)}, ${iso.slice(11, 16)} UTC`;
}

/** The period in a few words, by its first and last day: "Nov 15 to Dec 14". */
export function periodDays(i: SpecInterval, now = Date.now()): string {
  const end = dayMs(i.until);
  const last = end === null ? i.until : ymd(end - DAY_MS);
  return last === i.since ? utcDay(i.since, now) : `${utcDay(i.since, now)} to ${utcDay(last, now)}`;
}

/** The rule the period keeps, said once on the page: its start counts, its end doesn't. */
export const periodRule = (i: SpecInterval, now = Date.now()): string =>
  `UTC days. It starts at 00:00 on ${utcDay(i.since, now)} and ends just before 00:00 on ${utcDay(i.until, now)}: an event exactly at the start counts, one exactly at the end doesn't.`;

/** Whether the view shown answers the period picked (a remembered or earlier answer may not, until its read lands). */
export const answersPeriod = (i: SpecInterval, days: number, now = Date.now()): boolean => {
  const p = periodOf(days, now);
  return i.since === p.since && i.until === p.until;
};

// ---- lookups: every row by the id its list gives it ---------------------------------------------

export interface SpecResultRow {
  result: SpecResult;
  test: SpecTest;
}

export interface SpecIndex {
  promise(id: string): SpecPromise | undefined;
  find(rows: readonly SpecPromise[], typed: string): { rows: readonly SpecPromise[]; matches: Map<string, string> };
  decision(id: string): SpecDecision | undefined;
  /** A decision on no current promise, from the list the read keeps apart. */
  unlinked(id: string): SpecUnlinkedDecision | undefined;
  /** A heading with an open difference, and those the typed words are in. No promise, so in no count and no list of them. */
  heading(id: string): SpecHeading | undefined;
  findHeadings(typed: string): SpecHeading[];
  result(id: string): SpecResultRow | undefined;
  activity(id: string): SpecActivityRow | undefined;
  /** A promise's decisions, in the order they were made; the one each replaces comes before it. */
  decisionsOf(promise: string): SpecDecision[];
  testsOf(promise: string): SpecTest[];
  activityOf(promise: string): SpecActivityRow[];
  /** The decision that replaced this one, when the read holds it. */
  replacedBy(decision: string): SpecDecision | undefined;
}

const byAt = (a: { at: string }, b: { at: string }): number => {
  const [x, y] = [Date.parse(a.at), Date.parse(b.at)];
  return Number.isFinite(x) && Number.isFinite(y) && x !== y ? x - y : 0;
};

export function indexView(view: SpecView): SpecIndex {
  const promises = new Map(view.promises.map((p) => [p.id, p]));
  const decisions = new Map(view.decisions.map((d) => [d.id, d]));
  const unlinked = new Map((view.unlinked.read === "ok" ? view.unlinked.decisions : []).map((d) => [d.id, d]));
  const results = new Map<string, SpecResultRow>();
  for (const test of view.tests) for (const result of test.results) results.set(result.id, { result, test });
  const rows = view.activity.read === "ok" ? view.activity.rows : [];
  const activity = new Map(rows.map((r) => [r.id, r]));
  const replacedBy = new Map<string, SpecDecision>();
  for (const d of view.decisions) if (d.supersedes) replacedBy.set(d.supersedes, d);
  // Fold the searchable fields once, only when someone uses Find. Opening a detail still reads its own words.
  let fields: Map<string, SearchField[]> | undefined;
  return {
    promise: (id) => promises.get(id),
    find: (rows, typed) => {
      const query = searchText(typed.trim());
      const matches = new Map<string, string>();
      if (!query) return { rows, matches };
      const index = fields ??= searchableFields(view, replacedBy);
      const terms = query.split(" ");
      for (const p of rows) {
        const hit = index.get(p.id)?.find((field) => field.decision ? terms.every((term) => field.text.includes(term)) : field.text.includes(query));
        if (hit) matches.set(p.id, hit.label);
      }
      return { rows: rows.filter((p) => matches.has(p.id)), matches };
    },
    heading: (id) => view.headings?.find((h) => h.id === id),
    findHeadings: (typed) => (view.headings ?? []).filter((h) => [h.title, h.id, h.text].some((t) => searchText(t).includes(searchText(typed.trim())))),
    decision: (id) => decisions.get(id),
    unlinked: (id) => unlinked.get(id),
    result: (id) => results.get(id),
    activity: (id) => activity.get(id),
    // A decision is its promise's by the link the read gives it, never by where it sits or what it says.
    decisionsOf: (promise) => view.decisions.filter((d) => d.promise === promise).sort(byAt),
    testsOf: (promise) => view.tests.filter((t) => t.promise === promise),
    activityOf: (promise) => rows.filter((r) => r.promise === promise),
    replacedBy: (id) => replacedBy.get(id),
  };
}

// ---- counts -------------------------------------------------------------------------------------

/** A count's figure: the number of rows it names, or that it wasn't read. Never a number of its own. */
export const countFigure = (c: SpecCount): string => (c.rows === null ? "Not read" : c.rows.length.toLocaleString("en-US"));

/** What the figure is out of, in the read's own unit. An unread count has no figure and no denominator: it says only what it would be out of. */
export function countOf(c: SpecCount): string {
  if (c.denominator === null) return `Would be out of ${c.denominatorLabel}`.trimEnd();
  return `of ${c.denominator.toLocaleString("en-US")} ${c.denominatorLabel}`.trimEnd();
}

/** Why a count is empty or unread, as the read says it; an unread count always carries its reason. */
export const countWhy = (c: SpecCount): string | null => c.why ?? null;

/** The rows a count names, each looked up in the list it keys into; an id the read doesn't hold is counted apart, never dropped. */
export type SpecCountRows =
  | { of: "promises"; rows: SpecPromise[]; missing: number }
  | { of: "decisions"; rows: SpecDecision[]; missing: number }
  | { of: "unlinked"; rows: SpecUnlinkedDecision[]; missing: number }
  | { of: "results"; rows: SpecResultRow[]; missing: number }
  | { of: "activity"; rows: SpecActivityRow[]; missing: number };

export function countRows(c: SpecCount, index: SpecIndex): SpecCountRows | null {
  if (c.rows === null) return null;
  const pick = <T,>(get: (id: string) => T | undefined): { rows: T[]; missing: number } => {
    const rows: T[] = [];
    for (const id of c.rows!) {
      const row = get(id);
      if (row !== undefined) rows.push(row);
    }
    return { rows, missing: c.rows!.length - rows.length };
  };
  if (c.of === "promises") return { of: "promises", ...pick(index.promise) };
  if (c.of === "decisions") return { of: "decisions", ...pick(index.decision) };
  if (c.of === "unlinked") return { of: "unlinked", ...pick(index.unlinked) };
  if (c.of === "results") return { of: "results", ...pick(index.result) };
  return { of: "activity", ...pick(index.activity) };
}

/** A count's rows that the read named but didn't carry. */
export const missingRowsLine = (n: number): string | null => (n > 0 ? `${n} ${n === 1 ? "row" : "rows"} this count names ${n === 1 ? "isn't" : "aren't"} in the read, so ${n === 1 ? "it isn't" : "they aren't"} listed.` : null);

// ---- a promise's row ----------------------------------------------------------------------------

export type ChipTone = "success" | "warn" | "error" | "info" | undefined;
export interface Mark {
  word: string;
  tone: ChipTone;
}

/** Whether the read has checks and named tests to show at all; when it doesn't, no promise shows a check or a test state. */
export const checksRead = (c: SpecChecks): boolean => c.read !== "not-read";
/** What stands where a check or a test state would, when the checks weren't read. */
export const CHECKS_NOT_READ = "Not read";

/** What the read says went wrong with its checks and named tests, in its own words; null when it read them all. */
export function checksNote(c: SpecChecks): { title: string; body: string } | null {
  if (c.read === "ok") return null;
  const messages = c.problems.map((p) => p.message);
  if (c.read === "partial") return { title: "Some checks or named tests couldn't be read. A promise among them shows only what was read for it.", body: messages.join(" ") };
  return { title: "Checks and named tests weren't read, so no promise shows a check or a test state.", body: [c.why, ...messages.filter((m) => m !== c.why)].join(" ") };
}

/** Whether this promise's own check was read; false when its check file wasn't, whatever the rest of the read says. */
export const checkWasRead = (p: SpecPromise): boolean => p.check.mark !== "not-read";

export const checkMark = (p: SpecPromise): Mark =>
  !checkWasRead(p) ? { word: CHECKS_NOT_READ, tone: undefined } : p.check.mark === "checked" ? { word: "Checked", tone: "success" } : { word: "Unchecked", tone: undefined };

/** Whether the code moved since the check, in words; a promise with no check says that instead. */
export function codeMovedLine(p: SpecPromise): string {
  if (!checkWasRead(p)) return "Its check wasn't read.";
  if (p.check.binding === "no-check" || p.codeMoved === "no-check") return "No check is kept for it.";
  const moved = p.codeMoved === "moved" ? "The code changed since the check." : p.codeMoved === "not-moved" ? "The code is unchanged since the check." : "The code comparison is unavailable.";
  return p.check.binding === "changed" ? `The promise changed since the check. ${moved}` : moved;
}

/** The short form of `codeMovedLine`, for a row. */
export function codeMovedWord(p: SpecPromise): string {
  if (!checkWasRead(p)) return CHECKS_NOT_READ;
  if (p.check.binding === "no-check" || p.codeMoved === "no-check") return "No check kept";
  const code = p.codeMoved === "moved" ? "Code changed" : p.codeMoved === "not-moved" ? "Code unchanged" : "Code comparison unavailable";
  return p.check.binding === "changed" ? `Promise changed · ${code}` : code;
}

const TEST_MARK: Record<SpecPromise["testState"], Mark> = {
  passing: { word: "Passing", tone: "success" },
  failed: { word: "Failed", tone: "error" },
  // Seen on this computer only: never drawn as a pass, whatever was observed.
  local: { word: "Local only", tone: undefined },
  stale: { word: "Stale", tone: "warn" },
  partial: { word: "Partial", tone: "warn" },
  missing: { word: "No result", tone: undefined },
  "none-linked": { word: "No test linked", tone: undefined },
  // Its own check file wasn't read: the same words as a read with no checks at all, never "No result".
  "not-read": { word: CHECKS_NOT_READ, tone: undefined },
};
export const testMark = (state: SpecPromise["testState"]): Mark => TEST_MARK[state];

const TEST_LINE: Record<SpecPromise["testState"], string> = {
  passing: "Every named test passed at the revision read.",
  failed: "A named test failed at the revision read.",
  local: "Its tests were only observed on this computer. No shared result counts for it, so it doesn't read as passing.",
  stale: "Its results are from another revision, so none counts as passing here.",
  partial: "Some named tests have a result and some don't.",
  missing: "Tests are named for it, and none has a result.",
  "none-linked": "No test is named for this promise.",
  "not-read": "Its checks weren't read, so whether its tests ran is unknown.",
};
export const testLine = (state: SpecPromise["testState"]): string => TEST_LINE[state];
/** What stands where one named test's shared results would. */
export const noResultsLine = (state: SpecTest["state"]): string => (state === "not-read" ? "Its results weren't read." : "No shared result is recorded for this test.");

/** What stands apart from the shared results: observations made on this computer, which count toward no state and no figure. */
export const LOCAL_NOTE = "Seen on this computer only. They aren't shared results, and they count toward no state or figure here.";
/** One local observation, as recorded; a pass seen locally is still only an observation. */
export const localLine = (r: { observed: "passing" | "failed" }): string => (r.observed === "passing" ? "Observed passing, locally" : "Observed failing, locally");

/** One result, against the revision the read was taken at. */
export function resultLine(r: SpecResult, revisionRead: string | null): string {
  if (r.atRevisionRead) return "Ran at the revision read.";
  return revisionRead ? `Stale: it ran at ${shortRevision(r.revision)}, and this read is at ${shortRevision(revisionRead)}.` : `Stale: it ran at ${shortRevision(r.revision)}, and the revision read is unknown.`;
}
/** A revision as a row shows it; the whole one is the cell's title. */
export const shortRevision = (rev: string): string => (/^[0-9a-f]{12,}$/i.test(rev) ? rev.slice(0, 9) : rev);

export const decisionsWord = (n: number): string => (n === 0 ? "No decision" : `${n} ${n === 1 ? "decision" : "decisions"}`);

export type SpecHeading = NonNullable<SpecView["headings"]>[number];
/** What a record that lists open differences says, whatever its words say; undefined when it lists none. */
export const openLine = (open: number | undefined): string | undefined => (open ? `Differs from what was agreed · ${open} open` : undefined);
/** Under it once opened: this page never says what differs. */
export const OPEN_WHERE = "What differs is in the Spec tab of the chat that did the work, on its computer.";
/** What stands where a heading's check, tests and decisions would. */
export const HEADING_LINE = "A heading, not a promise. No promise covers what differs.";

/** The labels a record carries, as it writes them; one it doesn't carry says so. */
export const labelsLine = (p: SpecPromise): string => `Authority: ${p.labels.authority ?? "not labelled"} · Evidence: ${p.labels.evidence ?? "not labelled"}`;

/** A promise's own words as the page shows them under its title: the passage as kept, without its heading line (the
    title and id above it are that line). Nothing else is cut, reworded or picked out. */
export function ownWords(text: string): string {
  const lines = text.split("\n");
  const first = lines.findIndex((l) => l.trim() !== "");
  if (first < 0 || !/^#{1,6}\s/.test(lines[first]!)) return text;
  return lines.slice(first + 1).join("\n").replace(/^\n+/, "");
}

/** The exceptions line: the spec keeps a promise's conditions and exclusions only in its words, never as a list. */
export const EXCEPTIONS_LINE = "The spec keeps no separate list of conditions or exclusions. Any this promise states are in its own words above.";
export const EXCEPTIONS_UNREAD = "Its words weren't read, so any condition or exclusion it states isn't shown here.";

interface SearchField { label: string; text: string; decision?: boolean }
const searchText = (s: string) => s.toLowerCase().replace(/\s+/g, " ");

/** Index only a promise's own words and the public fields linked to it, including replaced decisions.
    Terms can match different facts of a single decision, never different decisions or tests. */
function searchableFields(view: SpecView, replacedBy: ReadonlyMap<string, SpecDecision>): Map<string, SearchField[]> {
  const fields = new Map<string, SearchField[]>();
  const add = (id: string, label: string, ...values: (string | undefined)[]) => {
    for (const value of values) if (typeof value === "string") fields.get(id)?.push({ label, text: searchText(value) });
  };
  for (const p of view.promises) {
    fields.set(p.id, []);
    add(p.id, "title", p.title);
    add(p.id, "ID", p.id);
    add(p.id, "file", p.file);
    add(p.id, "promise text", p.text);
  }
  for (const test of view.tests) add(test.promise, "named test", test.name);
  for (const d of view.decisions) {
    const origin = replacedBy.has(d.id) ? "replaced decision" : "current decision";
    const reason = [d.reason, d.reasonBy];
    const advice = [d.recommendation, d.recommendedBy, d.rationale];
    // Prefer a precise match label before the broader, multi-term decision match.
    add(d.promise, `${origin} · choice reason`, ...reason);
    add(d.promise, `${origin} · recommendation`, ...advice);
    const facts = [d.statement, d.ask, d.chosenOption, d.basis, d.rule, d.by, d.decidedByModel, d.recordedBy, d.recordedByModel, ...reason, ...advice];
    const text = searchText(facts.filter((s) => typeof s === "string").join(" "));
    fields.get(d.promise)?.push({ label: origin, text, decision: true });
  }
  return fields;
}

// ---- a decision ---------------------------------------------------------------------------------

/** What the page shows of a decision, whichever list carries it: a promise's own, or one a local session recorded. */
export type DecisionFacts = Omit<SpecDecision, "promise" | "inPeriod">;

/** A decision's statement, in the spec's own wording; one kept from before that wording is withheld, and says so. */
export const statementLine = (d: DecisionFacts): string =>
  d.statement ?? (d.statementGap === "legacy" ? "Its wording isn't shown: it was recorded before decisions kept a statement that is safe to show." : "Its statement wasn't recorded.");
export const hasStatement = (d: DecisionFacts): boolean => d.statement !== undefined;

const BASIS: Record<SpecDecision["basis"], string> = {
  stated: "Stated",
  "accepted-recommendation": "Accepted the recommendation",
  delegated: "Delegated to a model",
  automatic: "Automatic",
  unknown: "Unknown: no basis was recorded",
};
/** A decision's basis as recorded; an automatic one names its rule, or says the rule wasn't kept. */
export const basisLine = (d: DecisionFacts): string => (d.basis === "automatic" ? `Automatic, by this rule: ${d.rule ?? "not recorded"}` : BASIS[d.basis] ?? "Unknown basis");

export const OUTSIDE_PERIOD = "Outside the selected period";

/** The decisions local sessions recorded that are on no current promise: read (the period's only), or not read.
    `outside`: whether others are dated outside the period, which the read never lists. */
export type UnlinkedPart = { read: "ok"; rows: SpecUnlinkedDecision[]; outside: boolean } | { read: "not-read"; why: string };

export function unlinkedPart(view: SpecView): UnlinkedPart {
  const u = view.unlinked;
  if (u.read !== "ok") return { read: "not-read", why: u.why };
  return { read: "ok", rows: [...u.decisions].sort(byAt), outside: u.hasOutsidePeriod };
}

const UNLINKED: Record<SpecUnlinkedReason, string> = {
  "no-target": "It names no promise.",
  "target-not-a-promise": "It names a record that isn't a promise.",
  "target-a-note": "It names a note, and a note isn't a promise.",
  "target-absent-from-spec": "It names a promise this spec doesn't hold.",
  "export-missing": "It names a promise this spec holds, and the spec doesn't carry the decision yet.",
};
/** Why a decision is on no promise: the reason the read gives it, and nothing worked out past that. */
export const unlinkedLine = (d: SpecUnlinkedDecision): string => UNLINKED[d.unlinked];

/** Under the unlinked list: that others are dated outside the period, which the read never lists. */
export const unlinkedOutsideLine = (part: UnlinkedPart): string | null =>
  part.read === "ok" && part.outside ? "Others are dated outside this period and aren't listed. Pick a longer period to see them." : null;

/** The unlinked part when it lists none: not read, or read for this period and empty. Never a zero for an unread part. */
export function unlinkedEmptyLine(part: UnlinkedPart, interval: SpecInterval, now = Date.now()): string {
  if (part.read === "not-read") return `Unlinked decisions weren't read. ${part.why}`;
  return `No unlinked decision is dated from ${periodDays(interval, now)}.`;
}

// ---- a promise's changes: only what its records date ---------------------------------------------

export interface SpecChange {
  /** The instant the record keeps, as kept; absent when it keeps none. */
  at?: string;
  text: string;
  outside?: boolean;
}

/** What the records date for one promise, oldest first, undated last: its agreement, each decision and what it replaced, its check. */
export function changesOf(p: SpecPromise, decisions: readonly SpecDecision[], /** False: its check wasn't read, so no check is dated here. */ checkRead = true): SpecChange[] {
  const out: SpecChange[] = [];
  if (p.agreed) out.push({ at: p.agreed.at, text: `Agreed by ${p.agreed.by}${p.agreed.older ? ", older than the text" : ""}.` });
  for (const d of decisions) out.push({ at: d.at, text: d.supersedes ? "A decision replaced an earlier one." : "A decision was recorded.", outside: !d.inPeriod });
  if (checkRead && p.check.at) out.push({ at: p.check.at, text: p.check.by ? `Checked by ${p.check.by}.` : "Checked." });
  const t = (c: SpecChange) => (c.at ? Date.parse(c.at) : NaN);
  return out
    .map((c, i) => ({ c, i }))
    .sort((a, b) => {
      const [x, y] = [t(a.c), t(b.c)];
      if (Number.isFinite(x) && Number.isFinite(y) && x !== y) return x - y;
      if (Number.isFinite(x) !== Number.isFinite(y)) return Number.isFinite(x) ? -1 : 1;
      return a.i - b.i;
    })
    .map(({ c }) => c);
}

/** Under a promise's dated changes when they are none: what its records don't date, and never "no check" for a check that wasn't read. */
export const noChangesLine = (checkRead: boolean): string => (checkRead ? "Its records date no change: no agreement, no decision, no check." : "Its records date no agreement and no decision.");
/** Said under them when its check wasn't read: the list above is silent on it, not empty of it. */
export const CHECK_CHANGE_NOT_READ = "Its check wasn't read, so no check is dated here.";

// ---- local activity -----------------------------------------------------------------------------

const ACTIVITY_MARK: Record<SpecActivityClass, Mark> = {
  before: { word: "Before", tone: "success" },
  after: { word: "Late", tone: "warn" },
  partial: { word: "Partial", tone: "warn" },
  "title-only": { word: "Title only", tone: "warn" },
  "none-full-capture": { word: "None returned", tone: undefined },
  "incomplete-record": { word: "Incomplete record", tone: undefined },
  unknown: { word: "Unknown", tone: undefined },
};
export const activityMark = (c: SpecActivityClass): Mark => ACTIVITY_MARK[c];

const ACTIVITY_LINE: Record<SpecActivityClass, string> = {
  before: "The full passage was returned before the first mapped edit.",
  after: "Late: the first mapped edit came before the passage was returned.",
  partial: "The passage was returned clipped.",
  "title-only": "Only the promise's title was returned.",
  "none-full-capture": "The session's full read was captured, and it held no passage for this promise.",
  "incomplete-record": "The session's saved record is cut short, so what it read can't be told.",
  unknown: "The session is missing, or no earlier read can be observed.",
};
export const activityLine = (c: SpecActivityClass): string => ACTIVITY_LINE[c];

const DELIVERY: Record<NonNullable<SpecActivityRow["passage"]>["delivery"], string> = { whole: "whole", clipped: "clipped", "title-only": "title only" };
/** The passage a session's own spec result returned, or that none was. */
export function passageLine(row: SpecActivityRow, now = Date.now()): string {
  const p = row.passage;
  if (!p) return "No passage returned";
  const version = p.version ? `, as agreed ${utcStamp(p.version.at, now)}` : ", carrying no agreement";
  return `Returned ${DELIVERY[p.delivery]}${version}${p.at ? `, at ${utcStamp(p.at, now)}` : ""}`;
}

/** A session as the read names it: its made-up label and its key in this read (two chats share the label "Chat"). */
export const actorName = (actor: SpecActivityActor): string => `${actor.label} ${actor.key}`;

/** A worker's relationship to the chat that ran it, by that chat's key in this read; a chat says nothing more. */
export function actorLine(actor: SpecActivityActor, parent: SpecActivityActor | undefined): string | null {
  if (actor.kind === "parent") return null;
  if (!actor.parent) return "A worker; the chat that ran it isn't in this read.";
  return `A worker of ${parent ? actorName(parent) : `the chat ${actor.parent}`}.`;
}

/** Every session the activity names, by its key: a row's, a mapping gap's or an unread one's. */
export function actorsOf(view: SpecView): Map<string, SpecActivityActor> {
  const out = new Map<string, SpecActivityActor>();
  for (const list of [view.activity.rows, view.activity.mappingGaps, view.activity.unread]) for (const { actor } of list) out.set(actor.key, actor);
  return out;
}

/** One session's figures in words, a reading with none left out: "Before 2 · Late 1". */
export function groupLine(g: SpecActivityGroup): string {
  const parts = (Object.keys(ACTIVITY_MARK) as SpecActivityClass[]).filter((c) => g.counts[c] > 0).map((c) => `${ACTIVITY_MARK[c].word} ${g.counts[c]}`);
  return parts.join(" · ");
}

/** One session's rows together, in the read's order; sessions are never merged or added up. */
export function byActor(rows: readonly SpecActivityRow[]): { actor: SpecActivityActor; rows: SpecActivityRow[] }[] {
  const groups = new Map<string, { actor: SpecActivityActor; rows: SpecActivityRow[] }>();
  for (const row of rows) {
    const g = groups.get(row.actor.key) ?? { actor: row.actor, rows: [] };
    g.rows.push(row);
    groups.set(row.actor.key, g);
  }
  return [...groups.values()];
}

const UNREAD: Record<SpecActivityUnread["why"], string> = {
  "session-missing": "Its saved record is gone, so its activity is unknown.",
  "session-unreadable": "Its saved record couldn't be read, so its activity is unknown.",
  "session-ownership-unknown": "Whether it belongs to this project couldn't be told, so its activity is unknown.",
  "edit-unconfirmed": "Its edits couldn't be confirmed, so its activity is unknown.",
};
export const unreadLine = (u: SpecActivityUnread): string => UNREAD[u.why];

const GAP: Record<NonNullable<SpecActivityMappingGap["why"]>, string> = {
  "no-path": "Its edit recorded no file.",
  "no-time": "Its edit recorded no time.",
  "outside-project": "Its edit was outside this project.",
  "edit-unconfirmed": "Its edit couldn't be confirmed.",
};
/** A session that edited in the period and mapped no promise: charged to none, with the reason when the read gives one. */
export function mappingGapLine(g: SpecActivityMappingGap, now = Date.now()): string {
  const first = g.at ? `First edit ${utcStamp(g.at, now)}.` : "It made no dated edit in the period.";
  return `${first} ${g.why ? GAP[g.why] : "No file it edited is mapped by a promise."}`;
}

/** A promise's local activity when it lists no row: not read, or read and none mapped it. */
export function activityEmptyLine(view: SpecView, now = Date.now()): string {
  return activityUnreadLine(view) ?? `No local session edited a file this promise maps from ${periodDays(view.interval, now)}.`;
}

/** Local activity that wasn't read, with the read's reason; null when it was read. Nothing is counted or listed under it. */
export const activityUnreadLine = (view: SpecView): string | null => (view.activity.read === "not-read" ? `Local activity wasn't read. ${view.activity.why}` : null);

// ---- spec use: how often a project's editing sessions used the spec ------------------------------
// The draft's Spec use block. The denominator is every editing session in the period (the chat and
// each worker are rows, never merged); the figures are project-wide, and the Workers/Chats filter
// only narrows the list below them. Tool calls and command attempts are always separate. No command
// answer is ever confirmed, and a draft edit is an attempt, never a successful write.

export type UseKind = SpecActivityActor["kind"];
export const useKindWord = (kind: UseKind, cap = false): string => (kind === "worker" ? (cap ? "Workers" : "workers") : cap ? "Chats" : "chats");

/** The project UI's reason for a Spec use part an older host didn't carry. */
export const USE_NOT_REPORTED = "This host's answer doesn't report Spec use.";
/** The name that part takes in the missing-parts banner. */
export const SPEC_USE_MISSING = "local activity's Spec use";

export interface UseToolCalls { attempted: number; answered: number; failed: number; unknown: number }
export interface UseCommandCalls { attempted: number; failed: number; unknown: number; unconfirmed: number }

const num = (n: number): string => n.toLocaleString("en-US");
const countWord = (n: number, one: string, many = `${one}s`): string => `${num(n)} ${n === 1 ? one : many}`;

/** The same sums the server sends, for one actor kind: the filter's chips and its list. */
export function useGroup(use: Extract<SpecUseAnswer, { read: "ok" }>, kind: UseKind): { sessions: SpecActivityUse[]; excluded: SpecUseExcluded[]; totals: SpecUseTotals } {
  const sessions = use.sessions.filter((s) => s.actor.kind === kind);
  const excluded = use.excluded.filter((e) => e.actor.kind === kind);
  const t: SpecUseTotals = {
    editingSessions: sessions.length, resumedSessions: 0, zeroCallSessions: 0, answeredSessions: 0,
    lookedFirstSessions: 0, lookedFirstUnknown: 0, draftSessions: 0,
    toolCalls: 0, toolAnswered: 0, toolFailed: 0, toolUnknown: 0,
    commandAttempts: 0, commandFailed: 0, commandUnknown: 0, commandUnconfirmed: 0,
    draftEdits: 0, answersBeforeFirstEdit: 0, mappedPromises: 0, rulesBeforeEditing: 0,
    ruleSessions: 0, averageToolCalls: null,
  };
  for (const s of sessions) {
    if (s.resumed) t.resumedSessions++;
    if (s.zeroCalls) t.zeroCallSessions++;
    if (s.looked === true || (s.looked === undefined && s.toolAnswered > 0)) t.answeredSessions++;
    if (s.lookedFirst === "before") t.lookedFirstSessions++;
    if (s.lookedFirst === "unknown") t.lookedFirstUnknown++;
    if (s.draftEdits > 0) t.draftSessions++;
    t.toolCalls += s.toolCalls; t.toolAnswered += s.toolAnswered; t.toolFailed += s.toolFailed; t.toolUnknown += s.toolUnknown;
    t.commandAttempts += s.commandAttempts; t.commandFailed += s.commandFailed; t.commandUnknown += s.commandUnknown; t.commandUnconfirmed += s.commandUnconfirmed;
    t.draftEdits += s.draftEdits; t.answersBeforeFirstEdit += s.answersBeforeFirstEdit;
    t.mappedPromises += s.mappedPromises; t.rulesBeforeEditing += s.rulesBeforeEditing;
    if (s.rulesBeforeEditing > 0) t.ruleSessions++;
  }
  t.averageToolCalls = t.editingSessions ? t.toolCalls / t.editingSessions : null;
  return { sessions, excluded, totals: t };
}

/** The filter's two counts: editing sessions of each kind. */
export function useFilterCounts(use: SpecUseAnswer): { workers: number; chats: number } {
  if (use.read !== "ok") return { workers: 0, chats: 0 };
  return { workers: use.sessions.filter((s) => s.actor.kind === "worker").length, chats: use.sessions.filter((s) => s.actor.kind === "parent").length };
}

/** A host that read local activity but didn't report Spec use: the section keeps its old line. */
export function activityFallbackSummary(view: SpecView): string {
  const a = view.activity;
  if (a.read !== "ok") return "Activity not read";
  return [countWord(a.rows.length, "row"), a.mappingGaps.length && countWord(a.mappingGaps.length, "mapping gap"), a.unread.length && `${num(a.unread.length)} unread`].filter(Boolean).join(" · ");
}

/** The closed Local activity line: the period's Spec use figures, then the sessions outside them. */
export function useSummaryLine(view: SpecPage): string {
  const a = view.activity;
  if (!view.useReported) return activityFallbackSummary(view);
  if (a.read !== "ok") return "Activity not read";
  const use = a.use;
  if (use.read !== "ok") return "Spec use not read";
  const t = use.totals;
  // A session outside the editing denominator is disclosed here: its record unread, or its edits
  // all unconfirmed. The mapping-gap list below names each with its own reason.
  const notRead = use.excluded.filter((e) => e.why !== "edit-unconfirmed").length;
  const unconfirmed = use.excluded.filter((e) => e.why === "edit-unconfirmed").length;
  const tail = [a.mappingGaps.length && countWord(a.mappingGaps.length, "mapping gap"), notRead && `${num(notRead)} not read`, unconfirmed && `${num(unconfirmed)} with unconfirmed edits`].filter(Boolean);
  if (!t.editingSessions) return ["No local session edited this project's code in this period", ...tail].join(" · ");
  return [
    `${num(t.editingSessions)} editing`,
    countWord(t.toolCalls, "tool call"),
    countWord(t.commandAttempts, "command attempt"),
    countWord(t.draftEdits, "draft attempt"),
    ...tail,
  ].join(" · ");
}

/** The line's stable figures, project-wide; the kind names the list the filter is showing. */
export function useSummaryData(view: SpecPage, kind: UseKind, updates?: SpecMetric): Record<string, string | number | undefined> {
  const out: Record<string, string | number | undefined> = { "data-spec-kind": kind === "worker" ? "workers" : "chats" };
  if (!view.useReported) { out["data-spec-unreported"] = "true"; return out; }
  const a = view.activity;
  if (a.read !== "ok" || a.use.read !== "ok") return out;
  const t = a.use.totals;
  Object.assign(out, {
    "data-spec-editing": t.editingSessions,
    "data-spec-looked": t.answeredSessions,
    "data-spec-before": t.lookedFirstSessions,
    ...(t.averageToolCalls !== null && { "data-spec-avg-tool-calls": t.averageToolCalls.toFixed(1) }),
    "data-spec-tool-calls": t.toolCalls,
    "data-spec-command-attempts": t.commandAttempts,
    "data-spec-draft-attempts": t.draftEdits,
    "data-spec-not-read": a.use.excluded.filter((e) => e.why !== "edit-unconfirmed").length,
    "data-spec-unconfirmed-edits": a.use.excluded.filter((e) => e.why === "edit-unconfirmed").length,
    "data-spec-gaps": a.mappingGaps.length,
  });
  const d = updates && updates.read === "ok" ? updates.distinctLandings : undefined;
  if (d) { out["data-spec-landings-updated"] = d.updated; out["data-spec-landings-total"] = d.total; }
  return out;
}

/** The open section's project-wide shares: looking, before editing, tool-only average, and rule delivery. */
export function useSharesLine(view: SpecPage): string | null {
  if (!view.useReported || view.activity.read !== "ok" || view.activity.use.read !== "ok") return null;
  const t = view.activity.use.totals;
  if (!t.editingSessions) return null;
  const parts = [
    `${num(t.answeredSessions)} of ${num(t.editingSessions)} looked at the spec`,
    `${num(t.lookedFirstSessions)} of ${num(t.editingSessions)} had a first answer before editing`,
    t.averageToolCalls === null ? "no tool calls each" : `${t.averageToolCalls.toFixed(1)} tool calls each`,
    `${num(t.ruleSessions)} of ${num(t.editingSessions)} received a rule before editing`,
  ];
  if (t.zeroCallSessions) parts.push(`${num(t.zeroCallSessions)} made no spec call at all`);
  if (t.resumedSessions) parts.push(`${num(t.resumedSessions)} resumed`);
  if (t.lookedFirstUnknown) parts.push(`${num(t.lookedFirstUnknown)} timing unknown`);
  return parts.join(" · ");
}

/** One session's tool calls, with every outcome kept apart. Zero is said, never a silent blank. */
export function toolCallsLine(c: UseToolCalls): string {
  if (!c.attempted) return "No spec tool calls.";
  return `Spec tool: ${countWord(c.attempted, "call")} · ${num(c.answered)} answered · ${num(c.failed)} failed · ${num(c.unknown)} unknown.`;
}

/** One session's identifiable command attempts. There is no command answer and no confirmed state. */
export function commandAttemptsLine(c: UseCommandCalls): string {
  if (!c.attempted) return "No command attempts.";
  return `Spec commands: ${countWord(c.attempted, "attempt")} · ${num(c.failed)} failed · ${num(c.unknown)} unknown · ${num(c.unconfirmed)} unconfirmed.`;
}
/** The same fields the project's activity carries, in the helper's own shape. */
export const toolCallsOf = (s: SpecActivityUse): UseToolCalls => ({ attempted: s.toolCalls, answered: s.toolAnswered, failed: s.toolFailed, unknown: s.toolUnknown });
export const commandCallsOf = (s: SpecActivityUse): UseCommandCalls => ({ attempted: s.commandAttempts, failed: s.commandFailed, unknown: s.commandUnknown, unconfirmed: s.commandUnconfirmed });

/** Whether the first answered tool call came before the first edit; never inferred from a command. */
export function lookedFirstLine(state: SpecLookedFirst, why?: string): string {
  if (state === "before") return "Looked first: yes. Its first answer came before its first edit.";
  if (state === "after") return "Looked first: no. Its first edit came first.";
  if (state === "no") return "Looked first: no. No tool call was answered before its first edit.";
  if (state === "no-edit") return "Looked first: no first edit in this period.";
  return why ? `Looked first: unknown. ${why}` : "Looked first: unknown. The order of its first answer and first edit can't be told.";
}

/** A reason for an unknown first look that is safe and comes from counts, never from conversation text. */
export function lookedFirstWhy(s: Pick<SpecActivityUse, "toolUnknown" | "commandUnknown" | "commandAttempts">): string | undefined {
  if (s.toolUnknown > 0) return "A tool call's result isn't in the saved record.";
  if (s.commandUnknown > 0) return "A command attempt's result isn't in the saved record.";
  if (s.commandAttempts > 0) return "A command attempt's answer is never confirmed.";
  return undefined;
}

const LOOKED_FIRST_WHY: Record<NonNullable<SpecActivityUse["lookedFirstWhy"]>, string> = {
  "command-unconfirmed": "A command attempt's answer is never confirmed.",
  "answer-missing": "A tool call's result isn't in the saved record.",
  "record-cut": "Its saved record is cut short.",
};
/** The read's own safe reason for an unknown first look; absent when it gave none. */
export const lookedFirstWhyLine = (why?: SpecActivityUse["lookedFirstWhy"]): string | undefined => (why ? LOOKED_FIRST_WHY[why] : undefined);

/** A confirmed edit or write under the spec's drafts folder: an attempt, never an update. */
export const draftAttemptsLine = (n: number): string => (n ? `Draft attempts: ${num(n)}.` : "No draft attempts.");

/** The mode in force at the first user turn; absent is unknown, never the project's default. */
export const modeLine = (mode?: { spec: boolean; rest: string }): string => (mode ? `Mode at first turn: Spec ${mode.spec ? "on" : "off"}${mode.rest ? ` · ${mode.rest}` : ""}.` : "Mode at first turn: not recorded.");

/** Of the promises this session maps, those that existed and delivered the full rule before its first edit. */
export function ruleBeforeLine(mapped: number, before: number): string {
  if (!mapped) return "Mapped no promise in this period.";
  return `Rule before edit: ${num(before)} of ${countWord(mapped, "mapped promise")}.`;
}

/** The period's distinct landings, counted once each even when a landing touched several promises. */
export function distinctLandingsLine(d: SpecDistinctLandings): string {
  if (!d.total) return "No landed change touched a promise's code in this period.";
  const head = `Wording updated: ${num(d.updated)} of ${num(d.total)} landings changed wording. Every session, not split by Workers or Chats.`;
  const detail = d.neutral || d.unknown ? `${num(d.neutral)} neutral · ${num(d.unknown)} unknown.` : "";
  return [head, detail].filter(Boolean).join(" ");
}

// ---- measures: adoption, rule use, rule updates, worker handoffs ---------------------------------
// Each is the read's own rows in the read's own buckets. The page adds nothing up and works out no rate:
// a figure is the number of rows a bucket names, and what it is out of is the denominator the read sent.

export type SpecMetricRead = Extract<SpecMetric, { read: "ok" }>;

/** The measures in the page's order. Rule updates is read on its own, from landed history: `updates` is that read once it lands. */
export const METRIC_ORDER: readonly SpecMetric["id"][] = ["spec-adoption", "rule-use", "rule-updates", "worker-handoffs"];
export function metricsInOrder(view: SpecView, updates: SpecMetric | undefined): { id: SpecMetric["id"]; metric: SpecMetric | undefined }[] {
  const all = [...view.metrics, ...(updates ? [updates] : [])];
  return METRIC_ORDER.map((id) => ({ id, metric: all.find((m) => m.id === id) })).filter((slot) => slot.metric || slot.id === "rule-updates");
}

/** A bucket's figure: the number of rows it names. */
export const bucketFigure = (b: SpecMetricBucket): string => b.rows.length.toLocaleString("en-US");

/** What a measure's buckets are out of, as the read counted it. */
export const metricOf = (m: SpecMetricRead): string => `Out of ${m.denominator.toLocaleString("en-US")} ${m.denominatorLabel}`.trimEnd();

/** One session's buckets in words, every bucket named, an empty or unknown one included: "Full before 2 · Late 0 · Unknown 1". */
export const groupBucketsLine = (g: SpecMetricGroup): string => g.buckets.map((b) => `${b.label} ${bucketFigure(b)}`).join(" · ");

/** One session's timely deliveries out of its own rows, as two figures the read sent; never a percentage. */
export const timelyLine = (g: SpecMetricGroup): string => (g.denominator === 0 ? "No rows" : `${g.timely.length.toLocaleString("en-US")} of ${g.denominator.toLocaleString("en-US")} timely`);

/**
 * The rows a session's group can list: every bucket's; or, for a session in no bucket (the chat under worker handoffs,
 * counted for timely delivery only), its timely rows, which are all the measure names for it. `timelyOnly` says which.
 */
export function groupRowIds(g: SpecMetricGroup): { ids: string[]; timelyOnly: boolean } {
  return g.buckets.length ? { ids: g.buckets.flatMap((b) => b.rows), timelyOnly: false } : { ids: g.timely, timelyOnly: true };
}
/** Said over a bucketless session's rows: what the list is, and that it isn't the session's every row. */
export const TIMELY_ONLY_NOTE = "These are its timely rows. This measure names no others for it.";

const EXCLUDED: Record<SpecAdoptionExclusion["why"], string> = {
  "session-missing": "Its saved record is gone.",
  "session-unreadable": "Its saved record couldn't be read.",
  "session-ownership-unknown": "Whether it belongs to this project couldn't be told.",
  "first-turn-unknown": "When its first user turn was couldn't be told.",
};
/** Why a candidate session is in no bucket of adoption and not in what it is out of, as the read says it. */
export const excludedLine = (x: SpecAdoptionExclusion): string => EXCLUDED[x.why] ?? "The read gave a reason this page doesn't know.";
/** Over the list of them: how many, and that none is counted. Never a figure of the measure. */
export const excludedHead = (n: number): string => `${n.toLocaleString("en-US")} candidate ${n === 1 ? "session isn't" : "sessions aren't"} counted`;
/** When the read couldn't say how many more there are: that more may be uncounted, then the read's own reason. Never a figure. */
export const excludedUnknownLine = (why: string): string => `More sessions may be uncounted. ${why}`;
export const EXCLUDED_NOTE = "Whether each belongs in this period couldn't be established. They're in no bucket and not in what this is out of.";

/** The mode in force at a session's first turn in the period, as recorded; one with none recorded is unknown, and says so. */
export const adoptionLine = (s: SpecAdoption): string => (s.mode ? `Spec ${s.mode.spec ? "on" : "off"}${s.mode.rest ? ` · ${s.mode.rest}` : ""}` : "Unknown: its mode at that turn wasn't recorded");

const LANDING: Record<SpecLanding["state"], string> = {
  updated: "Updated the wording",
  neutral: "Neutral: wording unchanged",
  unknown: "Unknown: its history is missing",
};
/** What a landed change did to a promise's wording: updated it, left it (neutral), or unknown where its history is missing. */
export const landingLine = (state: SpecLanding["state"]): string => LANDING[state];

/** Whether the promise already existed when the session first edited its code; null when it did (nothing to add to the row). */
export function preExistingLine(row: SpecActivityRow): string | null {
  if (row.preExisting === true) return null;
  return row.preExisting === false ? "The promise was added after this edit." : "Whether the promise existed at this edit is unknown.";
}

const HANDOFF: Record<NonNullable<SpecActivityRow["handoff"]>, string> = {
  attached: "The rule was attached by the handoff.",
  independent: "The worker delivered the rule itself.",
  unknown: "Whether the handoff attached the rule is unknown.",
};
/** A worker row's handoff, as the read records it; null on a row that carries none. */
export const handoffLine = (row: SpecActivityRow): string | null => (row.handoff ? HANDOFF[row.handoff] : null);

/** The rows a bucket (or a session's buckets) names, looked up in the one list its measure keys into; an id the read lacks is counted apart. */
export type SpecMetricRows =
  | { of: "sessions"; rows: SpecAdoption[]; missing: number }
  | { of: "landings"; rows: SpecLanding[]; missing: number }
  | { of: "activity"; rows: SpecActivityRow[]; missing: number };

export function metricRows(m: SpecMetricRead, ids: readonly string[], index: SpecIndex): SpecMetricRows {
  const pick = <T,>(get: (id: string) => T | undefined): { rows: T[]; missing: number } => {
    const rows: T[] = [];
    for (const id of ids) {
      const row = get(id);
      if (row !== undefined) rows.push(row);
    }
    return { rows, missing: ids.length - rows.length };
  };
  if (m.of === "sessions") return { of: "sessions", ...pick((id) => m.sessions.find((s) => s.id === id)) };
  if (m.of === "landings") return { of: "landings", ...pick((id) => m.landings.find((l) => l.id === id)) };
  return { of: "activity", ...pick(index.activity) };
}

// ---- the data boundary: an answer made whole ------------------------------------------------------
// A host on older code answers without parts this page reads. Nothing past this point may meet a missing list or
// object: `completeView` gives every part a value, and names each part the answer lacked so the page can say so.
// It never throws on a part; only an answer that isn't an object at all is a failed read.

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const listOf = <T,>(v: unknown): T[] | null => (Array.isArray(v) ? (v as T[]) : null);
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** A view every part of which is there, with what the host's answer lacked. */
export type SpecPage = SpecView & {
  /** The activity, with Spec use made whole even for a host that didn't send it. */
  activity: SpecView["activity"] & { use: SpecUseAnswer };
  /** Parts the answer didn't carry, each as the page names it. */
  missing: string[];
  /** Whether the answer reports the period's measures at all (an older host reports none). */
  measured: boolean;
  /** Whether the answer reports Spec use (an older host reports local activity without it). */
  useReported: boolean;
};

const NOT_REPORTED = "This host's answer doesn't report it.";
/** Why the checks read as not read when the host said nothing of them, or nothing for some promises. */
export const CHECKS_NOT_REPORTED = "This host doesn't report them.";
export const PROMISE_CHECKS_NOT_REPORTED = "This host doesn't report them for every promise.";
const checksNotReported = (why: string): SpecChecks => ({ read: "not-read", problems: [{ code: "not-reported", message: why }], why });

const nonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const nonNegNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const USE_EXCLUDED_WHY = ["edit-unconfirmed", "session-missing", "session-unreadable", "session-ownership-unknown"] as const;
const USE_LOOKED_WHY = ["command-unconfirmed", "answer-missing", "record-cut"] as const;
const USE_LOOKED = ["before", "after", "no", "no-edit", "unknown"] as const;
const USE_TURNS = ["in-period", "before", "unknown"] as const;

function useActorOf(v: unknown): SpecActivityActor | null {
  if (!isObj(v) || text(v.key) === null || text(v.label) === null || (v.kind !== "parent" && v.kind !== "worker")) return null;
  const actor: SpecActivityActor = { key: v.key as string, kind: v.kind as "parent" | "worker", label: v.label as string };
  if (text(v.parent) !== null) actor.parent = v.parent as string;
  return actor;
}

function useSessionOf(v: unknown): SpecActivityUse | null {
  if (!isObj(v)) return null;
  const actor = useActorOf(v.actor);
  if (!actor || v.editing !== true || text(v.firstEditAt) === null) return null;
  if (!USE_TURNS.includes(v.firstTurn as SpecFirstTurn) || !USE_LOOKED.includes(v.lookedFirst as SpecLookedFirst)) return null;
  if (typeof v.startedNew !== "boolean" || typeof v.resumed !== "boolean" || typeof v.zeroCalls !== "boolean") return null;
  const numbers = ["toolCalls", "toolAnswered", "toolFailed", "toolUnknown", "commandAttempts", "commandFailed", "commandUnknown", "commandUnconfirmed", "draftEdits", "answersBeforeFirstEdit", "mappedPromises", "rulesBeforeEditing"] as const;
  if (!numbers.every((key) => nonNegInt(v[key]))) return null;
  const mode = isObj(v.mode) && typeof v.mode.spec === "boolean" && text(v.mode.rest) !== null
    ? { spec: v.mode.spec as boolean, rest: v.mode.rest as string }
    : undefined;
  const session: SpecActivityUse = {
    actor,
    editing: true,
    firstEditAt: v.firstEditAt as string,
    firstTurn: v.firstTurn as SpecFirstTurn,
    startedNew: v.startedNew as boolean,
    resumed: v.resumed as boolean,
    zeroCalls: v.zeroCalls as boolean,
    toolCalls: v.toolCalls as number,
    toolAnswered: v.toolAnswered as number,
    toolFailed: v.toolFailed as number,
    toolUnknown: v.toolUnknown as number,
    commandAttempts: v.commandAttempts as number,
    commandFailed: v.commandFailed as number,
    commandUnknown: v.commandUnknown as number,
    commandUnconfirmed: v.commandUnconfirmed as number,
    draftEdits: v.draftEdits as number,
    lookedFirst: v.lookedFirst as SpecLookedFirst,
    answersBeforeFirstEdit: v.answersBeforeFirstEdit as number,
    mappedPromises: v.mappedPromises as number,
    rulesBeforeEditing: v.rulesBeforeEditing as number,
  };
  if (text(v.firstAnswerAt) !== null) session.firstAnswerAt = v.firstAnswerAt as string;
  session.looked = typeof v.looked === "boolean" ? v.looked : (v.toolAnswered as number) > 0;
  if (USE_LOOKED_WHY.includes(v.lookedFirstWhy as NonNullable<SpecActivityUse["lookedFirstWhy"]>)) session.lookedFirstWhy = v.lookedFirstWhy as NonNullable<SpecActivityUse["lookedFirstWhy"]>;
  if (mode) session.mode = mode;
  return session;
}

function useExcludedOf(v: unknown): SpecUseExcluded | null {
  if (!isObj(v)) return null;
  const actor = useActorOf(v.actor);
  if (!actor || !USE_EXCLUDED_WHY.includes(v.why as SpecUseExcluded["why"])) return null;
  return { actor, why: v.why as SpecUseExcluded["why"] };
}

function useTotalsOf(v: unknown): SpecUseTotals | null {
  if (!isObj(v)) return null;
  const numbers = ["editingSessions", "resumedSessions", "zeroCallSessions", "answeredSessions", "lookedFirstSessions", "lookedFirstUnknown", "draftSessions", "toolCalls", "toolAnswered", "toolFailed", "toolUnknown", "commandAttempts", "commandFailed", "commandUnknown", "commandUnconfirmed", "draftEdits", "answersBeforeFirstEdit", "mappedPromises", "rulesBeforeEditing", "ruleSessions"] as const;
  if (!numbers.every((key) => nonNegInt(v[key]))) return null;
  if (v.averageToolCalls !== null && !nonNegNumber(v.averageToolCalls)) return null;
  return {
    editingSessions: v.editingSessions as number,
    resumedSessions: v.resumedSessions as number,
    zeroCallSessions: v.zeroCallSessions as number,
    answeredSessions: v.answeredSessions as number,
    lookedFirstSessions: v.lookedFirstSessions as number,
    lookedFirstUnknown: v.lookedFirstUnknown as number,
    draftSessions: v.draftSessions as number,
    toolCalls: v.toolCalls as number,
    toolAnswered: v.toolAnswered as number,
    toolFailed: v.toolFailed as number,
    toolUnknown: v.toolUnknown as number,
    commandAttempts: v.commandAttempts as number,
    commandFailed: v.commandFailed as number,
    commandUnknown: v.commandUnknown as number,
    commandUnconfirmed: v.commandUnconfirmed as number,
    draftEdits: v.draftEdits as number,
    answersBeforeFirstEdit: v.answersBeforeFirstEdit as number,
    mappedPromises: v.mappedPromises as number,
    rulesBeforeEditing: v.rulesBeforeEditing as number,
    ruleSessions: v.ruleSessions as number,
    averageToolCalls: v.averageToolCalls as number | null,
  };
}

/** Spec use made whole; a host that didn't carry it is a named not-read, never an empty zero. */
export function completeSpecUse(raw: unknown): { use: SpecUseAnswer; reported: boolean } {
  const missing = { use: { read: "not-read", why: USE_NOT_REPORTED } as SpecUseAnswer, reported: false };
  if (!isObj(raw)) return missing;
  if (raw.read === "not-read" && text(raw.why) !== null) return { use: { read: "not-read", why: raw.why as string }, reported: true };
  if (raw.read !== "ok" || !Array.isArray(raw.sessions) || !Array.isArray(raw.excluded)) return missing;
  const sessions = raw.sessions.map(useSessionOf);
  const excluded = raw.excluded.map(useExcludedOf);
  const totals = useTotalsOf(raw.totals);
  if (sessions.some((s) => s === null) || excluded.some((e) => e === null) || !totals) return missing;
  return { use: { read: "ok", sessions: sessions as SpecActivityUse[], excluded: excluded as SpecUseExcluded[], totals }, reported: true };
}

function distinctLandingsOf(raw: unknown): SpecDistinctLandings | undefined {
  if (!isObj(raw)) return undefined;
  const { total, updated, neutral, unknown } = raw;
  if (!nonNegInt(total) || !nonNegInt(updated) || !nonNegInt(neutral) || !nonNegInt(unknown)) return undefined;
  if (total !== updated + neutral + unknown) return undefined;
  return { definition: text(raw.definition) ?? "", denominatorLabel: text(raw.denominatorLabel) ?? "", total, updated, neutral, unknown };
}


/** One measure made whole; null when it isn't one. A read measure with no figure to be out of reads as not read. */
export function completeMetric(raw: unknown): SpecMetric | null {
  if (!isObj(raw) || !METRIC_ORDER.includes(raw.id as SpecMetric["id"])) return null;
  // Candidate sessions adoption couldn't place: kept whichever way the measure read, each with its session and reason.
  const excluded = (listOf<SpecAdoptionExclusion>(raw.excluded) ?? []).filter((x) => isObj(x) && isObj(x.actor) && text(x.why) !== null);
  const head = { id: raw.id as SpecMetric["id"], label: text(raw.label) ?? String(raw.id), definition: text(raw.definition) ?? "", denominatorLabel: text(raw.denominatorLabel) ?? "", of: (["sessions", "activity", "landings"].includes(raw.of as string) ? raw.of : "activity") as SpecMetric["of"], ...(text(raw.pendingWhy) !== null && { pendingWhy: raw.pendingWhy as string }), ...(excluded.length > 0 && { excluded }), ...(text(raw.excludedWhy) !== null && { excludedWhy: raw.excludedWhy as string }) };
  const distinctLandings = distinctLandingsOf(raw.distinctLandings);
  const pending = listOf<SpecMetricRead["pending"][number]>(raw.pending);
  if (raw.read !== "ok" || typeof raw.denominator !== "number") return { ...head, read: "not-read", why: text(raw.why) ?? NOT_REPORTED, ...(pending && { pending }) };
  const buckets = (v: unknown): SpecMetricBucket[] => (listOf<SpecMetricBucket>(v) ?? []).filter(isObj).map((b) => ({ ...b, rows: listOf<string>(b.rows) ?? [] }));
  return {
    ...head,
    read: "ok",
    denominator: raw.denominator,
    buckets: buckets(raw.buckets),
    groups: (listOf<SpecMetricGroup>(raw.groups) ?? []).filter((g) => isObj(g) && isObj(g.actor)).map((g) => ({ ...g, buckets: buckets(g.buckets), timely: listOf<string>(g.timely) ?? [], denominator: typeof g.denominator === "number" ? g.denominator : 0 })),
    sessions: listOf(raw.sessions) ?? [],
    landings: listOf(raw.landings) ?? [],
    pending: pending ?? [],
    ...(distinctLandings && { distinctLandings }),
  };
}

/** The host's answer as a view with every part present. `asked`: the period the page asked for, used when the answer echoes none. */
export function completeView(raw: unknown, asked: { since: string; until: string }): SpecPage {
  if (!isObj(raw)) throw new Error("The answer isn't one this page can read.");
  const missing: string[] = [];
  const lacks = (name: string) => void (missing.includes(name) || missing.push(name));
  const list = <T,>(key: string, name: string): T[] => listOf<T>(raw[key]) ?? (lacks(name), []);

  const interval: SpecInterval = isObj(raw.interval) && text(raw.interval.since) && text(raw.interval.until) ? { since: raw.interval.since as string, until: raw.interval.until as string, bounds: "[)" } : (lacks("the period it answers"), { ...asked, bounds: "[)" });
  // A promise without its check or its test state: the values put in below only keep it drawable, and are never shown
  // (the checks then read as not read, so no row says "No test linked" or "No check kept" on the host's silence).
  let unchecked = false;
  const promises = list<SpecPromise>("promises", "promises")
    .filter((p) => isObj(p) && text(p.id) !== null)
    .map((p): SpecPromise => {
      if (!isObj(p.check) || !text(p.testState)) {
        unchecked = true;
        lacks("some promises' check or test state");
      }
      return {
        ...p,
        title: text(p.title) ?? p.id,
        kind: text(p.kind) ?? "",
        file: text(p.file) ?? "",
        labels: isObj(p.labels) ? p.labels : {},
        check: isObj(p.check) ? p.check : { mark: "unchecked", binding: "no-check" },
        codeMoved: p.codeMoved ?? "unknown",
        decisionIds: listOf<string>(p.decisionIds) ?? [],
        testState: p.testState ?? "none-linked",
      };
    });
  // Absent is how the read says that no heading has an open difference, so it is never one of the missing parts.
  const headings = (listOf<SpecHeading>(raw.headings) ?? []).filter((h) => isObj(h) && text(h.id) !== null && typeof h.open === "number" && h.open > 0).map((h) => ({ ...h, title: text(h.title) ?? h.id, text: text(h.text) ?? "" }));
  const counts = (key: "snapshot" | "events", name: string): SpecCount[] => {
    const all = list<SpecCount>(key, name);
    const good = all.filter((c) => isObj(c) && text(c.label) !== null && (c.rows === null ? text(c.why) !== null : Array.isArray(c.rows) && typeof c.denominator === "number"));
    if (good.length !== all.length) lacks(`some ${name}`);
    return good;
  };
  const tests = list<SpecTest>("tests", "named tests").filter(isObj).map((t) => ({ ...t, results: listOf<SpecResult>(t.results) ?? [] }));

  const a = raw.activity;
  const activityOk = isObj(a) && (a.read === "ok" || (a.read === "not-read" && text(a.why) !== null));
  if (!activityOk) lacks("local activity");
  const part = isObj(a) ? a : {};
  const activityLists = { interval: (isObj(part.interval) ? part.interval : interval) as SpecView["activity"]["interval"], adoption: listOf(part.adoption) ?? [], rows: listOf<SpecActivityRow>(part.rows) ?? [], mappingGaps: listOf<SpecActivityMappingGap>(part.mappingGaps) ?? [], actors: listOf<SpecActivityGroup>(part.actors) ?? [], unread: listOf<SpecActivityUnread>(part.unread) ?? [] };
  const specUse = completeSpecUse(part.use);
  if (activityOk && part.read === "ok" && !specUse.reported) lacks(SPEC_USE_MISSING);
  const activity = (activityOk && part.read === "ok" ? { ...part, ...activityLists, use: specUse.use, read: "ok" } : { ...part, ...activityLists, use: specUse.use, read: "not-read", why: text(part.why) ?? NOT_REPORTED }) as SpecView["activity"] & { use: SpecUseAnswer };

  const u = raw.unlinked;
  let unlinked: SpecView["unlinked"];
  if (isObj(u) && u.read === "ok" && Array.isArray(u.decisions)) unlinked = { read: "ok", decisions: u.decisions as SpecUnlinkedDecision[], hasOutsidePeriod: u.hasOutsidePeriod === true };
  else if (isObj(u) && u.read === "not-read" && text(u.why) !== null) unlinked = { read: "not-read", why: u.why as string };
  else unlinked = (lacks("unlinked decisions"), { read: "not-read", why: NOT_REPORTED });

  const c = raw.checks;
  let checks: SpecChecks;
  if (isObj(c) && (c.read === "ok" || c.read === "partial" || c.read === "not-read") && Array.isArray(c.problems)) checks = (c.read === "not-read" && text(c.why) === null ? { ...c, why: NOT_REPORTED } : c) as SpecChecks;
  // Silence about the checks is never "read, with no problem": they weren't read, and the page says so in their place.
  else checks = (lacks("how its checks were read"), checksNotReported(CHECKS_NOT_REPORTED));
  if (unchecked && checks.read !== "not-read") checks = checksNotReported(PROMISE_CHECKS_NOT_REPORTED);

  const measures = listOf<unknown>(raw.metrics);
  if (!measures) lacks("the period's measures");
  const metrics = (measures ?? []).map(completeMetric).filter((m): m is SpecMetric => m !== null);
  if (measures && metrics.length !== measures.length) lacks("some of the period's measures");

  const known = raw.state === "ok" || raw.state === "no-spec" || raw.state === "no-records";
  if (!known && raw.state !== "unreadable") lacks("its state");
  const rest = { revisionRead: text(raw.revisionRead), interval, snapshot: counts("snapshot", "snapshot counts"), events: counts("events", "period events"), metrics, promises, ...(headings.length && { headings }), decisions: list<SpecDecision>("decisions", "decisions").filter(isObj), tests, checks, activity, unlinked, missing, measured: !!measures, useReported: specUse.reported };
  if (raw.state === "unreadable") return { ...rest, state: "unreadable", why: text(raw.why) ?? NOT_REPORTED };
  return { ...rest, state: known ? (raw.state as "ok" | "no-spec" | "no-records") : promises.length ? "ok" : "no-records" };
}

/** What the host's answer lacked, in one short sentence; null when it carried every part. */
export function missingLine(missing: readonly string[]): string | null {
  if (!missing.length) return null;
  // "a", "a and b", "a, b, and c".
  const list = missing.length <= 2 ? missing.join(" and ") : `${missing.slice(0, -1).join(", ")}, and ${missing[missing.length - 1]}`;
  return `This host doesn't report ${list}.`;
}
/** What that means, once, under it. */
export const MISSING_NOTE = "It may be running older code.";

// ---- the whole read -----------------------------------------------------------------------------

/** A spec that is there and couldn't be read: the read's own reason, and nothing listed or counted under it. */
export function unreadableState(view: SpecView): { title: string; body: string } | null {
  if (view.state !== "unreadable") return null;
  return { title: "This project's spec couldn't be read.", body: `${view.why} Nothing was changed.` };
}

/** The page's empty state when the read holds nothing to list: a project with no spec, or a spec with no records. */
export function emptyState(view: SpecView, name: string): { title: string; body: string } | null {
  if (view.state === "no-spec") return { title: `${name} has no spec.`, body: "Its promises, the decisions behind them and the tests named for them show here once it keeps one." };
  if (view.state === "no-records") return { title: `${name} has a spec, and it holds no records.`, body: "Promises show here as its spec gains them." };
  return null;
}
