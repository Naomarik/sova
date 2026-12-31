import assert from "node:assert/strict";
import { test } from "node:test";
import type { SpecActivityActor, SpecActivityClass, SpecActivityGroup, SpecActivityMappingGap, SpecActivityRow, SpecActivityUnread, SpecActivityUse, SpecUseAnswer, SpecUseTotals } from "../../shared/spec-activity";
import type { SpecAdoption, SpecChecks, SpecCount, SpecDecision, SpecDistinctLandings, SpecLanding, SpecMetric, SpecMetricGroup, SpecPromise, SpecResult, SpecTest, SpecUnlinkedDecision, SpecView } from "../../shared/spec-view";
import {
  activityEmptyLine,
  activityFallbackSummary,
  activityLine,
  activityMark,
  adoptionLine,
  actorLine,
  actorName,
  actorsOf,
  answersPeriod,
  basisLine,
  bucketFigure,
  byActor,
  changesOf,
  CHECK_CHANGE_NOT_READ,
  noChangesLine,
  checksNote,
  checkWasRead,
  checksRead,
  checkMark,
  codeMovedLine,
  codeMovedWord,
  commandAttemptsLine,
  commandCallsOf,
  completeMetric,
  completeSpecUse,
  completeView,
  countFigure,
  countOf,
  countRows,
  countWhy,
  distinctLandingsLine,
  draftAttemptsLine,
  emptyState,
  groupBucketsLine,
  handoffLine,
  groupLine,
  indexView,
  labelsLine,
  localLine,
  lookedFirstLine,
  lookedFirstWhy,
  lookedFirstWhyLine,
  modeLine,
  noResultsLine,
  landingLine,
  metricOf,
  metricRows,
  metricsInOrder,
  missingLine,
  mappingGapLine,
  missingRowsLine,
  ownWords,
  passageLine,
  periodDays,
  periodOf,
  periodRule,
  preExistingLine,
  resultLine,
  ruleBeforeLine,
  SPEC_PERIOD_DAYS,
  SPEC_USE_MISSING,
  statementLine,
  testLine,
  testMark,
  timelyLine,
  toolCallsLine,
  toolCallsOf,
  unlinkedEmptyLine,
  unlinkedLine,
  unlinkedOutsideLine,
  unlinkedPart,
  unreadableState,
  unreadLine,
  USE_NOT_REPORTED,
  useFilterCounts,
  useGroup,
  useSharesLine,
  useSummaryData,
  useSummaryLine,
  utcDay,
  utcStamp,
  CHECKS_NOT_READ,
  CHECKS_NOT_REPORTED,
  PROMISE_CHECKS_NOT_REPORTED,
} from "./spec-tab";

const NOW = Date.UTC(2026, 11, 14, 9, 30);
const interval = { since: "2026-11-15", until: "2026-12-15", bounds: "[)" as const };

const promise = (id: string, over: Partial<SpecPromise> = {}): SpecPromise => ({
  id,
  title: `Title of ${id}`,
  kind: "behavior",
  file: `claims/${id}.md`,
  labels: { authority: "accepted", evidence: "verified" },
  check: { mark: "checked", binding: "matches", at: "2026-12-01T10:00:00Z", by: "ana", revision: "0123456789abcdef0123" },
  codeMoved: "not-moved",
  decisionIds: [],
  testState: "none-linked",
  ...over,
});
const decision = (id: string, over: Partial<SpecDecision> = {}): SpecDecision => ({ id, statement: `Statement ${id}`, basis: "stated", recordedBy: "agent", at: "2026-12-02T10:00:00Z", promise: "p/one", inPeriod: true, ...over });
/** A decision on no current promise: it comes in the read's own list, apart, with the read's reason. */
const onNoPromise = (id: string, over: Partial<SpecUnlinkedDecision> = {}): SpecUnlinkedDecision => ({ id, statement: `Statement ${id}`, basis: "stated", recordedBy: "agent", at: "2026-12-02T10:00:00Z", promise: null, unlinked: "no-target", inPeriod: true, ...over });
const result = (id: string, over: Partial<SpecResult> = {}): SpecResult => ({ id, outcome: "passing", revision: "0123456789abcdef0123", day: "2026-12-03", atRevisionRead: true, inPeriod: true, ...over });
const named = (id: string, promiseId: string, results: SpecResult[], state: SpecTest["state"] = "passing"): SpecTest => ({ id, promise: promiseId, name: `${id}.test.ts`, state, results });
const chat: SpecActivityActor = { key: "a1", kind: "parent", label: "Chat" };
const worker: SpecActivityActor = { key: "a2", kind: "worker", label: "Worker 1", parent: "a1" };
const edit = (id: string, promiseId: string, actor: SpecActivityActor, classification: SpecActivityClass = "before", over: Partial<SpecActivityRow> = {}): SpecActivityRow => ({
  id,
  promise: promiseId,
  promiseTitle: `Title of ${promiseId}`,
  actor,
  edit: { at: "2026-12-04T08:00:00Z", path: "src/a.ts", tool: "edit" },
  classification,
  preExisting: true,
  ...over,
});
const count = (over: Partial<SpecCount>): SpecCount => ({ id: "promises", label: "Promises", definition: "All of them.", denominator: 2, denominatorLabel: "current promises", of: "promises", rows: [], ...over }) as SpecCount;
/** A count that wasn't read: no rows, no denominator, and always the read's reason. */
const unreadCount = (why: string, over: Partial<SpecCount> = {}): SpecCount => count({ ...over, rows: null, denominator: null, why });

function view(over: Record<string, unknown> = {}): SpecView {
  const base = {
    state: "ok",
    revisionRead: "0123456789abcdef0123",
    interval,
    snapshot: [],
    events: [],
    metrics: [],
    promises: [promise("p/one"), promise("p/two")],
    decisions: [],
    tests: [],
    checks: { read: "ok", problems: [] },
    activity: { read: "ok", interval, rows: [], mappingGaps: [], unread: [], actors: [] },
    unlinked: { read: "ok", decisions: [], hasOutsidePeriod: false },
  };
  return { ...base, ...over } as unknown as SpecView;
}

const zeroUseTotals = (over: Partial<SpecUseTotals> = {}): SpecUseTotals => ({
  editingSessions: 0, resumedSessions: 0, zeroCallSessions: 0, answeredSessions: 0,
  lookedFirstSessions: 0, lookedFirstUnknown: 0, draftSessions: 0,
  toolCalls: 0, toolAnswered: 0, toolFailed: 0, toolUnknown: 0,
  commandAttempts: 0, commandFailed: 0, commandUnknown: 0, commandUnconfirmed: 0,
  draftEdits: 0, answersBeforeFirstEdit: 0, mappedPromises: 0, rulesBeforeEditing: 0,
  ruleSessions: 0, averageToolCalls: null,
  ...over,
});
const useSession = (over: Partial<SpecActivityUse> = {}): SpecActivityUse => ({
  actor: chat, editing: true, firstEditAt: "2026-12-04T08:00:00Z", firstTurn: "in-period",
  startedNew: true, resumed: false, mode: { spec: true, rest: "normal" },
  zeroCalls: false, toolCalls: 1, toolAnswered: 1, toolFailed: 0, toolUnknown: 0,
  commandAttempts: 0, commandFailed: 0, commandUnknown: 0, commandUnconfirmed: 0,
  draftEdits: 0, firstAnswerAt: "2026-12-04T07:00:00Z", lookedFirst: "before",
  answersBeforeFirstEdit: 1, mappedPromises: 1, rulesBeforeEditing: 1,
  ...over,
});
const emptyUse = (over: Partial<Extract<SpecUseAnswer, { read: "ok" }>> = {}): Extract<SpecUseAnswer, { read: "ok" }> => ({ read: "ok", sessions: [], excluded: [], totals: zeroUseTotals(), ...over });
/** The page as the component sees it: completeView makes every part whole. */
function usePage(activity: Partial<SpecView["activity"]> = {}, over: Record<string, unknown> = {}) {
  return completeView(view({ activity: { read: "ok", interval, rows: [], mappingGaps: [], unread: [], actors: [], use: emptyUse(), ...activity }, ...over }), interval);
}

test("a period is whole UTC days ending with today: its end is tomorrow, and an instant on a day's boundary belongs to the day it starts", () => {
  for (const days of SPEC_PERIOD_DAYS) {
    for (const [now, today] of [
      [Date.UTC(2026, 11, 14, 0, 0, 0, 0), "2026-12-14"],
      [Date.UTC(2026, 11, 14, 23, 59, 59, 999), "2026-12-14"],
      [Date.UTC(2026, 11, 15, 0, 0, 0, 0), "2026-12-15"],
      [Date.UTC(2027, 0, 1, 0, 0, 0, 0), "2027-01-01"],
    ] as const) {
      const p = periodOf(days, now);
      assert.equal(Date.parse(p.until) - Date.parse(today), 86_400_000, `${days} ${today}`);
      assert.equal((Date.parse(p.until) - Date.parse(p.since)) / 86_400_000, days, `${days} ${today}`);
      assert.ok(answersPeriod({ ...p, bounds: "[)" }, days, now));
      // A read for another length, or for yesterday's days, is not this period's answer.
      assert.ok(!answersPeriod({ ...p, bounds: "[)" }, days + 1, now));
      assert.ok(!answersPeriod({ ...p, bounds: "[)" }, days, now + 86_400_000));
    }
  }
  assert.deepEqual(periodOf(30, NOW), { since: "2026-11-15", until: "2026-12-15" });
});

test("days and instants are written in UTC, as recorded: never shifted, a year only when it isn't this one, and anything unreadable kept as it is", () => {
  assert.equal(utcDay("2026-12-03", NOW), "Dec 3");
  assert.equal(utcDay("2025-12-03", NOW), "Dec 3, 2025");
  for (const kept of ["2026-02-30", "2026-13-01", "soon", ""]) assert.equal(utcDay(kept, NOW), kept, kept);
  // The last minute of a UTC day stays on that day, whatever the reader's zone.
  assert.equal(utcStamp("2026-12-03T23:59:00Z", NOW), "Dec 3, 23:59 UTC");
  assert.equal(utcStamp("2026-12-04T01:30:00+02:00", NOW), "Dec 3, 23:30 UTC");
  assert.equal(utcStamp("2026-12-09T20:15Z", NOW), "Dec 9, 20:15 UTC");
  assert.equal(utcStamp("2026-12-03", NOW), "Dec 3");
  assert.equal(utcStamp("not a time", NOW), "not a time");
});

test("the period's words: its last day is the day before its end, and the rule names both boundary days and which one counts", () => {
  assert.equal(periodDays(interval, NOW), "Nov 15 to Dec 14");
  assert.equal(periodDays({ since: "2026-12-14", until: "2026-12-15", bounds: "[)" }, NOW), "Dec 14");
  const rule = periodRule(interval, NOW);
  assert.match(rule, /UTC/);
  assert.match(rule, /starts at 00:00 on Nov 15/);
  assert.match(rule, /before 00:00 on Dec 15/);
  assert.match(rule, /at the start counts/);
  assert.match(rule, /at the end doesn't/);
});

test("a count's figure is the number of rows it names; an unread count is words with a reason, never a digit", () => {
  assert.equal(countFigure(count({ rows: ["a", "b", "c"] })), "3");
  assert.equal(countFigure(count({ rows: Array.from({ length: 1852 }, (_, i) => `r${i}`) })), "1,852");
  assert.equal(countFigure(count({ rows: [] })), "0");
  const unread = unreadCount("Read on the host that holds the sessions.", { denominatorLabel: "recorded test results" });
  assert.doesNotMatch(countFigure(unread), /\d/);
  assert.equal(countWhy(unread), "Read on the host that holds the sessions.");
  // Its denominator wasn't read either: what it would be out of is named, with no figure.
  assert.equal(countOf(unread), "Would be out of recorded test results");
  assert.doesNotMatch(countOf(unread), /\d/);
  assert.equal(countWhy(count({ rows: ["a"] })), null);
  assert.equal(countWhy(count({ rows: [], why: "No current promise matches." })), "No current promise matches.");
  assert.equal(countOf(count({ denominator: 1852 })), "of 1,852 current promises");
});

test("a count opens the rows it counted: each id is looked up in the one list the count keys into, and an id the read lacks is counted apart", () => {
  const v = view({
    decisions: [decision("x1", { statement: "linked" })],
    unlinked: { read: "ok", decisions: [onNoPromise("x1", { statement: "apart" })], hasOutsidePeriod: false },
    tests: [named("t1", "p/one", [result("x1")])],
    activity: { read: "ok", interval, rows: [edit("x1", "p/two", chat)], mappingGaps: [], unread: [], actors: [] },
    promises: [promise("x1"), promise("p/two")],
  });
  const index = indexView(v);
  // One id, five lists: each count gets its own list's row.
  const promises = countRows(count({ of: "promises", rows: ["x1", "p/two"] }), index);
  assert.deepEqual(promises?.of === "promises" && promises.rows.map((p) => p.id), ["x1", "p/two"]);
  const linked = countRows(count({ of: "decisions", rows: ["x1"] }), index);
  assert.equal(linked?.of === "decisions" && linked.rows[0]?.statement, "linked");
  const apart = countRows(count({ of: "unlinked", rows: ["x1"] }), index);
  assert.equal(apart?.of === "unlinked" && apart.rows[0]?.statement, "apart");
  const results = countRows(count({ of: "results", rows: ["x1"] }), index);
  assert.equal(results?.of === "results" && results.rows[0]?.test.id, "t1");
  const edits = countRows(count({ of: "activity", rows: ["x1"] }), index);
  assert.equal(edits?.of === "activity" && edits.rows[0]?.promise, "p/two");
  // Named but not carried: listed rows are only the real ones, and the rest is said.
  const short = countRows(count({ of: "promises", rows: ["x1", "gone", "also-gone"] }), index);
  assert.equal(short?.rows.length, 1);
  assert.equal(short?.missing, 2);
  assert.match(missingRowsLine(2) ?? "", /^2 rows/);
  assert.match(missingRowsLine(1) ?? "", /^1 row /);
  assert.equal(missingRowsLine(0), null);
  assert.equal(countRows(unreadCount("Not read here."), index), null);
});

test("a decision is its promise's only by the link the read gives: one on no promise is never listed under one, and replacements read in order", () => {
  const first = decision("d1", { at: "2026-11-20T10:00:00Z" });
  const second = decision("d2", { at: "2026-12-05T10:00:00Z", supersedes: "d1" });
  const other = decision("d3", { promise: "p/two" });
  // Worded exactly like one of p/one's decisions, and dated between them: still on no promise.
  const loose = onNoPromise("d4", { statement: first.statement, at: "2026-11-25T10:00:00Z" });
  const index = indexView(view({ decisions: [second, first, other], unlinked: { read: "ok", decisions: [loose], hasOutsidePeriod: false } }));
  assert.deepEqual(index.decisionsOf("p/one").map((d) => d.id), ["d1", "d2"]);
  assert.deepEqual(index.decisionsOf("p/two").map((d) => d.id), ["d3"]);
  assert.deepEqual(index.decisionsOf("p/none"), []);
  assert.equal(index.decision("d4"), undefined);
  assert.equal(index.unlinked("d4")?.statement, first.statement);
  assert.equal(index.replacedBy("d1")?.id, "d2");
  assert.equal(index.replacedBy("d2"), undefined);
});

test("every state has its own words: no two test states, activity readings, unlinked reasons or unread reasons read alike", () => {
  const distinct = (words: string[], what: string) => assert.equal(new Set(words).size, words.length, `${what}: ${words.join(" | ")}`);
  const states = ["passing", "failed", "local", "stale", "partial", "missing", "none-linked", "not-read"] as const;
  distinct(states.map((s) => testMark(s).word), "test words");
  distinct(states.map(testLine), "test lines");
  // Only a pass at the revision read is drawn as a pass.
  assert.deepEqual(states.filter((s) => testMark(s).tone === "success"), ["passing"]);
  // A test observed only on this computer never reads as passing, in its mark, its sentence or its rows.
  assert.doesNotMatch(testMark("local").word, /pass/i);
  assert.match(testLine("local"), /doesn't read as passing/);
  assert.notEqual(localLine({ observed: "passing" }), localLine({ observed: "failed" }));
  for (const observed of ["passing", "failed"] as const) assert.match(localLine({ observed }), /locally/);
  const classes: SpecActivityClass[] = ["before", "after", "partial", "title-only", "none-full-capture", "incomplete-record", "unknown"];
  distinct(classes.map((c) => activityMark(c).word), "activity words");
  distinct(classes.map(activityLine), "activity lines");
  assert.deepEqual(classes.filter((c) => activityMark(c).tone === "success"), ["before"]);
  // "None" is only ever said of a session whose full read was captured.
  assert.deepEqual(classes.filter((c) => /none/i.test(activityMark(c).word)), ["none-full-capture"]);
  const codes = ["no-target", "target-not-a-promise", "target-a-note", "target-absent-from-spec", "export-missing"] as const;
  distinct(codes.map((c) => unlinkedLine(onNoPromise("d", { unlinked: c }))), "unlinked reasons");
  const unread = ["session-missing", "session-unreadable", "session-ownership-unknown", "edit-unconfirmed"] as const;
  distinct(unread.map((why) => unreadLine({ actor: chat, why })), "unread reasons");
  for (const why of unread) assert.match(unreadLine({ actor: chat, why }), /unknown/);
  const gaps = ["no-path", "no-time", "outside-project", "edit-unconfirmed", undefined] as const;
  distinct(gaps.map((why) => mappingGapLine({ id: "g1", actor: chat, at: "2026-12-04T08:00:00Z", why }, NOW)), "gap reasons");
});

test("a promise's check and code: checked is the only success, and a promise with no check never says its code moved or didn't", () => {
  assert.deepEqual(checkMark(promise("p")), { word: "Checked", tone: "success" });
  assert.equal(checkMark(promise("p", { check: { mark: "unchecked", binding: "no-check" } })).tone, undefined);
  for (const [codeMoved, state] of [["moved", /\bchanged\b/], ["not-moved", /\bunchanged\b/], ["unknown", /unavailable/]] as const) {
    for (const line of [codeMovedLine, codeMovedWord]) {
      assert.match(line(promise("p", { codeMoved })), state);
      const stale = line(promise("p", { codeMoved, check: { mark: "unchecked", binding: "changed" } }));
      assert.match(stale, /promise changed/i);
      assert.match(stale.slice(stale.toLowerCase().indexOf("code")), state);
    }
  }
  for (const p of [promise("p", { codeMoved: "no-check" }), promise("p", { check: { mark: "unchecked", binding: "no-check" }, codeMoved: "moved" })]) {
    assert.match(codeMovedLine(p), /no check/i);
    assert.match(codeMovedWord(p), /no check/i);
  }
  assert.equal(labelsLine(promise("p", { labels: {} })), "Authority: not labelled · Evidence: not labelled");
  assert.equal(labelsLine(promise("p", { labels: { authority: "migrated", evidence: "unreviewed" } })), "Authority: migrated · Evidence: unreviewed");
});

test("a result belongs to the revision it ran at: one from another revision says which, and which revision the read is at", () => {
  assert.equal(resultLine(result("r1"), "0123456789abcdef0123"), "Ran at the revision read.");
  const stale = resultLine(result("r2", { atRevisionRead: false, revision: "fedcba9876543210fedc" }), "0123456789abcdef0123");
  assert.match(stale, /^Stale/);
  assert.match(stale, /fedcba987/);
  assert.match(stale, /012345678/);
  assert.match(resultLine(result("r3", { atRevisionRead: false }), null), /revision read is unknown/);
});

test("a decision's words: a withheld statement is never shown, an automatic basis names its rule or says it wasn't kept, an unknown basis says so", () => {
  assert.equal(statementLine(decision("d")), "Statement d");
  const legacy = decision("d", { statement: undefined, statementGap: "legacy" });
  assert.match(statementLine(legacy), /isn't shown/);
  assert.match(statementLine(decision("d", { statement: undefined })), /wasn't recorded/);
  assert.match(basisLine(decision("d", { basis: "automatic", rule: "Tabs keep their order." })), /Tabs keep their order\./);
  assert.match(basisLine(decision("d", { basis: "automatic" })), /not recorded/);
  assert.match(basisLine(decision("d", { basis: "unknown" })), /no basis was recorded/);
  assert.notEqual(basisLine(decision("d", { basis: "stated" })), basisLine(decision("d", { basis: "accepted-recommendation" })));
});

test("unlinked decisions: an unread part says why and shows no figure; a read one says what it knows of the days outside the period", () => {
  const unread = unlinkedPart(view({ unlinked: { read: "not-read", why: "They're read on the host that holds the sessions." } }));
  assert.equal(unread.read, "not-read");
  const line = unlinkedEmptyLine(unread, interval, NOW);
  assert.match(line, /weren't read\. They're read on the host that holds the sessions\./);
  assert.doesNotMatch(line, /\bNo\b|\b0\b/);
  assert.equal(unlinkedOutsideLine(unread), null);

  const rows = [onNoPromise("d2", { at: "2026-12-05T10:00:00Z" }), onNoPromise("d1", { at: "2026-12-01T10:00:00Z" })];
  const some = unlinkedPart(view({ unlinked: { read: "ok", decisions: rows, hasOutsidePeriod: true } }));
  assert.deepEqual(some.read === "ok" && some.rows.map((d) => d.id), ["d1", "d2"]);
  assert.match(unlinkedOutsideLine(some) ?? "", /outside this period/);
  const none = unlinkedPart(view({ unlinked: { read: "ok", decisions: [], hasOutsidePeriod: false } }));
  assert.equal(unlinkedOutsideLine(none), null);
  assert.match(unlinkedEmptyLine(none, interval, NOW), /Nov 15 to Dec 14/);
});

test("a promise's changes are only what its records date, oldest first, a decision outside the period marked so", () => {
  const p = promise("p/one", { agreed: { by: "ana", at: "2026-10-01T09:00:00Z" } });
  const changes = changesOf(p, [decision("d2", { at: "2026-12-05T10:00:00Z", supersedes: "d1" }), decision("d1", { at: "2026-11-01T10:00:00Z", inPeriod: false })]);
  assert.deepEqual(changes.map((c) => c.at), ["2026-10-01T09:00:00Z", "2026-11-01T10:00:00Z", "2026-12-01T10:00:00Z", "2026-12-05T10:00:00Z"]);
  assert.deepEqual(changes.map((c) => !!c.outside), [false, true, false, false]);
  assert.match(changes[3]!.text, /replaced/);
  assert.match(changes[2]!.text, /Checked by ana/);
  // No agreement, no decision, no check: nothing is made up.
  assert.deepEqual(changesOf(promise("p", { check: { mark: "unchecked", binding: "no-check" } }), []), []);
  // A check that wasn't read dates nothing: its entry is left out, and the empty line never says "no check".
  assert.deepEqual(changesOf(promise("p"), []).map((c) => c.text), ["Checked by ana."]);
  assert.deepEqual(changesOf(promise("p"), [], false), []);
  // q8: a promise whose text carries the fixed open-difference sentence shows its agreed stamp as older than the text.
  assert.ok(changesOf(promise("p/open", { agreed: { by: "ana", at: "2026-10-01T09:00:00Z", older: true } }), []).some((c) => c.text === "Agreed by ana, older than the text."));
  assert.match(noChangesLine(true), /no check\.$/);
  assert.doesNotMatch(noChangesLine(false), /check/);
  assert.match(CHECK_CHANGE_NOT_READ, /wasn't read/);
});

test("local activity: sessions stay apart, a worker names the chat that ran it, and a session's figures are the read's own", () => {
  const rows = [edit("r1", "p/one", chat), edit("r2", "p/one", worker, "after"), edit("r3", "p/two", chat, "unknown")];
  const groups = byActor(rows);
  assert.deepEqual(groups.map((g) => [g.actor.key, g.rows.map((r) => r.id)]), [["a1", ["r1", "r3"]], ["a2", ["r2"]]]);
  assert.equal(actorName(chat), "Chat a1");
  assert.notEqual(actorName(chat), actorName({ ...chat, key: "a3" }));
  assert.equal(actorLine(chat, undefined), null);
  assert.equal(actorLine(worker, chat), "A worker of Chat a1.");
  assert.match(actorLine(worker, undefined) ?? "", /the chat a1/);
  assert.match(actorLine({ ...worker, parent: undefined }, undefined) ?? "", /isn't in this read/);

  const zero = { before: 0, after: 0, partial: 0, "title-only": 0, "none-full-capture": 0, "incomplete-record": 0, unknown: 0 };
  const sent: SpecActivityGroup[] = [{ actor: chat, rows: ["r1", "r3"], counts: { ...zero, before: 1, unknown: 1 } }];
  const v = view({ activity: { read: "ok", interval, rows, mappingGaps: [{ id: "g1", actor: { key: "a4", kind: "parent", label: "Chat" } }], unread: [{ actor: { key: "a5", kind: "parent", label: "Chat" }, why: "session-missing" }], actors: sent } });
  assert.equal(groupLine(v.activity.actors[0]!), "Before 1 · Unknown 1");
  assert.deepEqual([...actorsOf(v).keys()].sort(), ["a1", "a2", "a4", "a5"]);
  assert.deepEqual(indexView(v).activityOf("p/one").map((r) => r.id), ["r1", "r2"]);
});

test("a passage and an empty activity part: what was returned is said as recorded, and an unread part never reads as none", () => {
  assert.equal(passageLine(edit("r1", "p/one", chat), NOW), "No passage returned");
  const whole = edit("r1", "p/one", chat, "before", { passage: { id: "p/one", version: { kind: "agreed", at: "2026-12-01T10:00:00Z" }, delivery: "whole", at: "2026-12-04T07:00:00Z" } });
  assert.equal(passageLine(whole, NOW), "Returned whole, as agreed Dec 1, 10:00 UTC, at Dec 4, 07:00 UTC");
  assert.match(passageLine(edit("r1", "p/one", chat, "partial", { passage: { id: "p/one", version: null, delivery: "clipped" } }), NOW), /^Returned clipped, carrying no agreement$/);
  assert.match(activityEmptyLine(view(), NOW), /No local session edited a file this promise maps from Nov 15 to Dec 14/);
  const unread = activityEmptyLine(view({ activity: { read: "not-read", why: "It's read on the host that holds the sessions.", interval, rows: [], mappingGaps: [], unread: [], actors: [] } }), NOW);
  assert.match(unread, /wasn't read\. It's read on the host that holds the sessions\./);
  assert.doesNotMatch(unread, /\bNo\b|\b0\b/);
});

test("Find matches each linked public field across history, never a different promise, a private field or a local session", () => {
  const p = promise("area.part/name", { title: "The card in the list", file: "claims/area/part.md", text: "Freeze the\ncolumn.", decisionIds: ["old", "new"] });
  const other = promise("area.part/name-child"); // Host without search text, same id prefix.
  const rows = [other, p];
  const prior = decision("old", { promise: p.id, statement: "Replace pagination", inPeriod: false, basis: "delegated", decidedByModel: "design-model", reason: "Fewer clicks" });
  const current = decision("new", {
    promise: p.id, statement: "Keep controls visible", ask: "What about scrolling?", chosenOption: "Sticky toolbar",
    recommendation: "Floating menu", rationale: "Save space", reason: "Avoid overlap", reasonBy: "analyst", supersedes: prior.id,
    by: "operator", recommendedBy: "helper", recordedByModel: "scribe",
  });
  const { find } = indexView(view({
    promises: rows, tests: [named("sticky-test", p.id, [], "not-read")], decisions: [prior, { ...current, source: "private-note" }],
    unlinked: { read: "ok", decisions: [onNoPromise("loose", { statement: "Orphaned" })], hasOutsidePeriod: false },
  }));
  for (const q of ["", "  ", "area.part"]) assert.deepEqual(find(rows, q).rows, rows);
  for (const q of ["CARD", "part.md", "freeze the COLUMN", "sticky-test", "pagination", "fewer clicks", "controls", "scrolling", "toolbar", "floating", "save space", "avoid overlap", "analyst", "operator", "helper", "scribe"]) {
    assert.deepEqual(find(rows, q).rows, [p], q);
    assert.deepEqual(find([other], q).rows, [], `count stays scoped: ${q}`);
  }
  assert.equal(find(rows, "delegated clicks design-model").matches.get(p.id), "replaced decision");
  assert.equal(find(rows, "stated overlap operator").matches.get(p.id), "current decision");
  for (const q of ["cards", "private-note", "orphaned", "pagination What", "delegated clicks operator", "stated clicks design-model"]) {
    assert.deepEqual(find(rows, q).rows, [], q);
  }
  assert.deepEqual(find(rows, "child").rows, [other]);
});

test("the two empty reads: a project with no spec and a spec with no records are different sentences", () => {
  const none = emptyState(view({ state: "no-spec" }), "Harbor");
  const bare = emptyState(view({ state: "no-records" }), "Harbor");
  assert.match(none!.title, /^Harbor has no spec\.$/);
  assert.notEqual(none!.title, bare!.title);
  assert.equal(emptyState(view(), "Harbor"), null);
  // A spec that couldn't be read is neither of them: it says the read's reason, and is no empty state.
  const unreadable = view({ state: "unreadable", why: "Its claims folder is a link, which isn't followed." });
  assert.equal(emptyState(unreadable, "Harbor"), null);
  assert.match(unreadableState(unreadable)!.body, /^Its claims folder is a link, which isn't followed\. /);
  assert.equal(unreadableState(view()), null);
});

test("a promise's own words: only its heading line is left out, and a passage with no heading is shown whole", () => {
  assert.equal(ownWords("## area/one — The title\n\nFirst line.\n\n### Not the heading\nLast."), "First line.\n\n### Not the heading\nLast.");
  assert.equal(ownWords("\n\n# Title\nBody"), "Body");
  for (const whole of ["First line.\n## Later heading\nMore.", "#hashtag first\nMore.", "", "   "]) assert.equal(ownWords(whole), whole, whole);
});

test("checks that weren't all read: the read's own words are shown, a partial read keeps its states, and an unread one shows none", () => {
  assert.equal(checksNote({ read: "ok", problems: [] }), null);
  assert.ok(checksRead({ read: "ok", problems: [] }));
  const partial: SpecChecks = { read: "partial", problems: [{ code: "check-unreadable", message: "One check file isn't readable." }, { code: "tests-unreadable", message: "One test list isn't readable." }] };
  assert.ok(checksRead(partial));
  assert.equal(checksNote(partial)!.body, "One check file isn't readable. One test list isn't readable.");
  const unread: SpecChecks = { read: "not-read", why: "The checks folder isn't readable.", problems: [{ code: "checks-unreadable", message: "The checks folder isn't readable." }, { code: "tests-unreadable", message: "One test list isn't readable." }] };
  assert.ok(!checksRead(unread));
  assert.match(checksNote(unread)!.title, /weren't read/);
  // The read's reason first, then its other messages; the same sentence is never said twice.
  assert.equal(checksNote(unread)!.body, "The checks folder isn't readable. One test list isn't readable.");
  assert.notEqual(checksNote(partial)!.title, checksNote(unread)!.title);
});

test("a measure is the read's rows in the read's buckets: figures are row counts, unknown is a bucket of its own, and sessions are never added up", () => {
  const session = (id: string, mode?: SpecAdoption["mode"]): SpecAdoption => ({ id, actor: { key: id, kind: "parent", label: "Chat" }, firstTurnAt: "2026-12-04T08:00:00Z", ...(mode && { mode }) });
  const sessions = [session("s1", { spec: true, rest: "align on" }), session("s2", { spec: false, rest: "" }), session("s3")];
  const adoption = { id: "spec-adoption", label: "Spec adoption", definition: "d", denominatorLabel: "sessions", of: "sessions", read: "ok", denominator: 3, buckets: [{ id: "on", label: "Spec on", rows: ["s1"] }, { id: "off", label: "Spec off", rows: ["s2"] }, { id: "unknown", label: "Unknown", rows: ["s3", "gone"], unknown: true }], groups: [], sessions, landings: [], pending: [] } as SpecMetric & { read: "ok" };
  assert.equal(metricOf(adoption), "Out of 3 sessions");
  assert.deepEqual(adoption.buckets.map(bucketFigure), ["1", "1", "2"]);
  // A bucket opens exactly its own rows, in its measure's own list; a row the read lacks is counted apart.
  const index = indexView(view({ activity: { read: "ok", interval, rows: [edit("s1", "p/one", chat)], mappingGaps: [], unread: [], actors: [] } }));
  const unknown = metricRows(adoption, adoption.buckets[2]!.rows, index);
  assert.deepEqual(unknown.of === "sessions" && unknown.rows.map((r) => r.id), ["s3"]);
  assert.equal(unknown.missing, 1);
  // The three mode lines are three sentences, and an unrecorded mode never reads as on or off.
  assert.deepEqual(sessions.map(adoptionLine), ["Spec on · align on", "Spec off", "Unknown: its mode at that turn wasn't recorded"]);
  assert.doesNotMatch(adoptionLine(sessions[2]!), /\bon\b|\boff\b/);

  // The same id in another measure's list is another row: activity rows are looked up in the activity list.
  const use = { ...adoption, id: "rule-use", of: "activity", buckets: [], sessions: [] } as SpecMetric & { read: "ok" };
  const rows = metricRows(use, ["s1"], index);
  assert.equal(rows.of === "activity" && rows.rows[0]?.promise, "p/one");
  const landing: SpecLanding = { id: "l1", day: "2026-12-05", state: "neutral", promise: "p/one", promiseTitle: "One" };
  const updates = { ...adoption, id: "rule-updates", of: "landings", sessions: [], landings: [landing] } as SpecMetric & { read: "ok" };
  assert.deepEqual(metricRows(updates, ["l1", "s1"], index), { of: "landings", rows: [landing], missing: 1 });
  assert.equal(new Set((["updated", "neutral", "unknown"] as const).map(landingLine)).size, 3);

  // One session's figures: every bucket is named, an empty and an unknown one too, and timely is two figures, never a rate.
  const group: SpecMetricGroup = { actor: worker, denominator: 4, timely: ["r1", "r2"], buckets: [{ id: "before", label: "Full before", rows: ["r1", "r2"] }, { id: "late", label: "Late", rows: [] }, { id: "unknown", label: "Unknown", rows: ["r3", "r4"], unknown: true }] };
  assert.equal(groupBucketsLine(group), "Full before 2 · Late 0 · Unknown 2");
  assert.equal(timelyLine(group), "2 of 4 timely");
  assert.doesNotMatch(timelyLine(group), /%/);
  assert.equal(timelyLine({ ...group, denominator: 0, timely: [], buckets: [] }), "No rows");

  // The page's order is fixed, whatever order the reads land in; rule updates keeps its place while its own read is out.
  const handoffsMetric = { ...use, id: "worker-handoffs" } as SpecMetric;
  const three = view({ metrics: [handoffsMetric, use, adoption] });
  assert.deepEqual(metricsInOrder(three, undefined).map((s) => [s.id, !!s.metric]), [["spec-adoption", true], ["rule-use", true], ["rule-updates", false], ["worker-handoffs", true]]);
  assert.deepEqual(metricsInOrder(three, updates).map((s) => s.metric?.id), ["spec-adoption", "rule-use", "rule-updates", "worker-handoffs"]);

  // A row's own facts for these measures: a promise added later, or of unknown age, says so; a handoff reads as recorded.
  assert.equal(preExistingLine(edit("r1", "p/one", chat)), null);
  assert.match(preExistingLine(edit("r1", "p/one", chat, "before", { preExisting: false })) ?? "", /added after/);
  assert.match(preExistingLine(edit("r1", "p/one", chat, "before", { preExisting: null })) ?? "", /unknown/);
  assert.equal(handoffLine(edit("r1", "p/one", chat)), null);
  const handoffs = (["attached", "independent", "unknown"] as const).map((handoff) => handoffLine(edit("r1", "p/one", worker, "before", { handoff })));
  assert.equal(new Set(handoffs).size, 3);
});

test("headings with an open difference come through the read whole; none is never a missing part, and one that lists nothing isn't kept", () => {
  const asked = { since: "2026-09-01", until: "2026-10-01" }, heading = { id: "§shop/cart", title: "The cart", text: "# The cart", open: 1 };
  assert.deepEqual(completeView(view({ headings: [heading, { ...heading, id: "§shop/pay", open: 0 }] }), asked).headings, [heading]);
  const none = completeView(view(), asked);
  assert.deepEqual([none.headings, none.missing.some(m => /heading/.test(m))], [undefined, false]);
});

test("an answer that omits its checks: they read as not read with why, and no row is given a check or a test state it wasn't sent", () => {
  const asked = { since: "2026-11-15", until: "2026-12-15" };
  const whole = { state: "ok", revisionRead: "0123456789abcdef0123", interval, snapshot: [], events: [], metrics: [], promises: [promise("p/one"), promise("p/two", { testState: "passing" })], decisions: [], tests: [], activity: { read: "ok", interval, adoption: [], rows: [], mappingGaps: [], unread: [], actors: [], use: emptyUse() }, unlinked: { read: "ok", decisions: [], hasOutsidePeriod: false } };

  // The missing-checks fixture: every part but `checks`.
  const silent = completeView(whole, asked);
  assert.deepEqual(silent.missing, ["how its checks were read"]);
  assert.equal(silent.checks.read, "not-read");
  assert.equal(checksRead(silent.checks), false);
  assert.equal(silent.checks.why, CHECKS_NOT_REPORTED);
  // What the page says in their place: the note with its reason, once, and "Not read" where a mark would be.
  const note = checksNote(silent.checks);
  assert.match(note?.title ?? "", /weren't read, so no promise shows a check or a test state/);
  assert.equal(note?.body, CHECKS_NOT_REPORTED);
  assert.equal(CHECKS_NOT_READ, "Not read");

  // A malformed `checks` is the same silence, not a pass.
  for (const checks of [null, "ok", {}, { read: "ok" }, { read: "fine", problems: [] }]) assert.equal(completeView({ ...whole, checks }, asked).checks.read, "not-read", JSON.stringify(checks));

  // Checks reported as read, and one promise sent without its check or its test state: the values that keep it
  // drawable are never shown as the host's, so the checks read as not read for the page.
  const { testState: _state, ...noState } = promise("p/two");
  const { check: _check, ...noCheck } = promise("p/two");
  for (const [what, lacking] of [["test state", noState], ["check", noCheck]] as const) {
    const part = completeView({ ...whole, checks: { read: "ok", problems: [] }, promises: [promise("p/one"), lacking] }, asked);
    assert.equal(checksRead(part.checks), false, what);
    assert.equal(part.checks.why, PROMISE_CHECKS_NOT_REPORTED, what);
    assert.deepEqual(part.missing, ["some promises' check or test state"], what);
  }
  // The host's own not-read, with its own reason, is kept as sent; and checks it did read stay read.
  const own = completeView({ ...whole, checks: { read: "not-read", problems: [{ code: "x", message: "The spec tool failed." }], why: "The spec tool failed." } }, asked);
  assert.equal(own.checks.why, "The spec tool failed.");
  const read = completeView({ ...whole, checks: { read: "ok", problems: [] } }, asked);
  assert.ok(checksRead(read.checks));
  assert.deepEqual(read.missing, []);
  assert.equal(checksNote(read.checks), null);
});

test("an answer is made whole at the boundary: a host on older code lacks parts, each is named, and nothing past it meets a missing list", () => {
  const asked = { since: "2026-11-15", until: "2026-12-15" };
  // As a host from before the measures answers: no metrics, no checks, unlinked without its list, activity without its groups.
  const old = { state: "ok", revisionRead: "0123456789abcdef0123", interval, snapshot: [count({ rows: ["p/one"] })], events: [], promises: [promise("p/one")], decisions: [decision("d1")], tests: [{ id: "t1", promise: "p/one", name: "a.test.ts", state: "missing" }], activity: { read: "ok", interval, rows: [edit("r1", "p/one", chat)] }, unlinked: { read: "ok", hasOutsidePeriod: false } };
  const page = completeView(old, asked);
  assert.equal(page.measured, false);
  assert.deepEqual(page.metrics, []);
  assert.deepEqual(page.missing.sort(), ["how its checks were read", "local activity's Spec use", "the period's measures", "unlinked decisions"]);
  assert.match(missingLine(page.missing) ?? "", /^This host doesn't report .*the period's measures.*\.$/);
  // One part, two parts, many: a plain list each time, no trailing clause.
  assert.equal(missingLine(["local activity"]), "This host doesn't report local activity.");
  assert.equal(missingLine(["a", "b"]), "This host doesn't report a and b.");
  assert.equal(missingLine(["a", "b", "c"]), "This host doesn't report a, b, and c.");
  // Every reader past the boundary runs on it: lookups, the measures' order, the unlinked and activity parts.
  const index = indexView(page);
  assert.equal(index.activity("r1")?.promise, "p/one");
  assert.deepEqual(index.testsOf("p/one")[0]?.results, []);
  assert.deepEqual(metricsInOrder(page, undefined).map((s) => s.id), ["rule-updates"]);
  assert.equal(unlinkedPart(page).read, "not-read");
  assert.deepEqual([page.activity.actors, page.activity.mappingGaps, page.activity.unread], [[], [], []]);
  // It said nothing of its checks: they read as not read, with why, never as read with nothing wrong.
  assert.equal(checksRead(page.checks), false);
  assert.deepEqual([page.checks.read, page.checks.why], ["not-read", CHECKS_NOT_REPORTED]);

  // The least an answer can be: an empty object. Still a page, with every part named as lacking; never a throw.
  const bare = completeView({}, asked);
  assert.deepEqual([bare.state, bare.interval.since, bare.interval.until, bare.promises.length], ["no-records", asked.since, asked.until, 0]);
  assert.equal(bare.activity.read, "not-read");
  for (const part of ["promises", "decisions", "named tests", "snapshot counts", "period events", "local activity", "unlinked decisions", "the period's measures", "its state", "the period it answers"]) assert.ok(bare.missing.includes(part), part);
  for (const junk of [{ promises: "x", snapshot: [null, 3, {}], metrics: [null, { id: "nope" }, { id: "rule-use", read: "ok" }], activity: [], unlinked: 7, checks: "ok", tests: [{}] }]) {
    const page2 = completeView(junk, asked);
    assert.doesNotThrow(() => indexView(page2));
    // A read measure with nothing to be out of is not read, with words; one that isn't a measure is dropped and said.
    assert.deepEqual(page2.metrics.map((m) => [m.id, m.read]), [["rule-use", "not-read"]]);
    assert.ok(page2.missing.includes("some of the period's measures"));
  }
  // Only an answer that is no object at all is a failed read.
  for (const none of [null, "x", 3, []]) assert.throws(() => completeView(none, asked));

  // A whole answer passes through with nothing named, and a measure keeps its rows.
  const whole = completeView({ ...old, metrics: [{ id: "spec-adoption", label: "Spec adoption", definition: "d", denominatorLabel: "sessions", of: "sessions", read: "ok", denominator: 1, buckets: [{ id: "on", label: "Spec on", rows: ["s1"] }], groups: [], sessions: [], landings: [], pending: [] }], checks: { read: "ok", problems: [] }, unlinked: { read: "ok", decisions: [], hasOutsidePeriod: true }, activity: { read: "ok", interval, adoption: [], rows: [], mappingGaps: [], unread: [], actors: [], use: emptyUse() } }, asked);
  assert.deepEqual(whole.missing, []);
  assert.equal(missingLine(whole.missing), null);
  assert.ok(whole.measured);
  const first = whole.metrics[0]!;
  assert.deepEqual(first.read === "ok" && first.buckets[0]?.rows, ["s1"]);
  assert.equal(completeMetric({ id: "rule-updates", label: "Rule updates", read: "not-read", why: "Not here." })?.read, "not-read");
  assert.equal(completeMetric("x"), null);
});

test("a promise whose own check file wasn't read says Not read for its tests: never No result, No test linked or a pass", () => {
  // The same words as a read with no checks at all, so an unread test state reads one way wherever it is drawn.
  assert.deepEqual(testMark("not-read"), { word: CHECKS_NOT_READ, tone: undefined });
  assert.notEqual(testMark("not-read").word, testMark("missing").word);
  assert.notEqual(testMark("not-read").word, testMark("none-linked").word);
  assert.match(testLine("not-read"), /weren't read/);
  assert.match(testLine("not-read"), /unknown/);
  assert.doesNotMatch(testLine("not-read"), /no result|none has a result|no test|pass/i);
  // One of its tests: its results weren't read, which is not the same as none being recorded.
  assert.match(noResultsLine("not-read"), /weren't read/);
  assert.match(noResultsLine("missing"), /No shared result/);
  assert.notEqual(noResultsLine("not-read"), noResultsLine("missing"));
});

test("a promise whose own check file wasn't read says Not read for its check and its code: never Unchecked or No check kept", () => {
  const unread = promise("p/one", { check: { mark: "not-read", binding: "no-check" }, codeMoved: "unknown", testState: "not-read" });
  const none = promise("p/two", { check: { mark: "unchecked", binding: "no-check" }, codeMoved: "no-check" });
  assert.equal(checkWasRead(unread), false);
  assert.ok(checkWasRead(none) && checkWasRead(promise("p/three")));
  assert.deepEqual(checkMark(unread), { word: CHECKS_NOT_READ, tone: undefined });
  assert.equal(codeMovedWord(unread), CHECKS_NOT_READ);
  assert.equal(codeMovedLine(unread), "Its check wasn't read.");
  for (const words of [checkMark(unread).word, codeMovedWord(unread), codeMovedLine(unread)]) assert.doesNotMatch(words, /unchecked|no check|kept/i);
  // A promise that was read and keeps no check still says exactly that.
  assert.equal(checkMark(none).word, "Unchecked");
  assert.equal(codeMovedWord(none), "No check kept");
  assert.equal(codeMovedLine(none), "No check is kept for it.");
  // Its check dates nothing among its changes.
  assert.deepEqual(changesOf(unread, [], checkWasRead(unread)), []);
  assert.match(noChangesLine(checkWasRead(unread)), /no agreement and no decision\.$/);
});

test("a promise's tests are the read's rows, each once: a name its record and its check file both give is one row", () => {
  const kept = result("r1");
  const tests: SpecTest[] = [
    named("both", "p/one", [kept]),
    named("record-only", "p/one", [], "missing"),
    named("unread", "p/two", [], "not-read"),
  ];
  const page = view({ promises: [promise("p/one", { testState: "partial" }), promise("p/two", { testState: "not-read" })], tests, checks: { read: "partial", problems: [{ code: "checks-not-json", message: "A check file doesn't contain a JSON object." }] } });
  const index = indexView(page);
  assert.deepEqual(index.testsOf("p/one").map((t) => [t.name, t.state, t.results.length]), [["both.test.ts", "passing", 1], ["record-only.test.ts", "missing", 0]]);
  assert.deepEqual(index.testsOf("p/two").map((t) => [t.name, t.state, t.results]), [["unread.test.ts", "not-read", []]]);
  // The host's answer made whole keeps the state and the rows as sent: nothing is added, merged or renamed.
  const whole = completeView(JSON.parse(JSON.stringify(page)), interval);
  assert.deepEqual(whole.tests.map((t) => [t.promise, t.name, t.state]), tests.map((t) => [t.promise, t.name, t.state]));
  assert.deepEqual(whole.promises.map((p) => p.testState), ["partial", "not-read"]);
  assert.ok(checksRead(whole.checks), "a partial read with one unread promise is still a read");
});

test("Spec use's closed line is the project's counts: editing sessions, tool calls, command attempts apart, draft attempts, then what is outside it", () => {
  const sessions = [
    useSession({ actor: chat, toolCalls: 3, toolAnswered: 2, toolFailed: 1, commandAttempts: 1, commandUnconfirmed: 1, draftEdits: 2, mappedPromises: 3, rulesBeforeEditing: 2 }),
    useSession({ actor: worker, resumed: true, firstTurn: "before", startedNew: false, zeroCalls: true, toolCalls: 0, toolAnswered: 0, lookedFirst: "no", answersBeforeFirstEdit: 0, mappedPromises: 0, rulesBeforeEditing: 0 }),
  ];
  const totals = zeroUseTotals({ editingSessions: 2, resumedSessions: 1, zeroCallSessions: 1, answeredSessions: 1, lookedFirstSessions: 1, draftSessions: 1, toolCalls: 3, toolAnswered: 2, toolFailed: 1, commandAttempts: 1, commandUnconfirmed: 1, draftEdits: 2, mappedPromises: 3, rulesBeforeEditing: 2, ruleSessions: 1, averageToolCalls: 1.5 });
  const gaps: SpecActivityMappingGap[] = [{ id: "g1", actor: worker, at: "2026-12-04T08:00:00Z" }];
  const unread: SpecActivityUnread[] = [{ actor: worker, why: "session-unreadable" }];
  const page = usePage({ use: { read: "ok", sessions, excluded: [{ actor: worker, why: "edit-unconfirmed" }, { actor: worker, why: "session-unreadable" }], totals }, mappingGaps: gaps, unread });
  assert.equal(useSummaryLine(page), "2 editing · 3 tool calls · 1 command attempt · 2 draft attempts · 1 mapping gap · 1 not read · 1 with unconfirmed edits");
  const singular = usePage({ use: { read: "ok", sessions: [useSession({ toolCalls: 1, commandAttempts: 1, draftEdits: 1 })], excluded: [], totals: zeroUseTotals({ editingSessions: 1, answeredSessions: 1, lookedFirstSessions: 1, toolCalls: 1, toolAnswered: 1, commandAttempts: 1, commandUnconfirmed: 1, draftEdits: 1, averageToolCalls: 1 }) } });
  assert.equal(useSummaryLine(singular), "1 editing · 1 tool call · 1 command attempt · 1 draft attempt");
  const data = useSummaryData(page, "worker");
  assert.deepEqual(data, {
    "data-spec-kind": "workers", "data-spec-editing": 2, "data-spec-looked": 1, "data-spec-before": 1,
    "data-spec-avg-tool-calls": "1.5", "data-spec-tool-calls": 3, "data-spec-command-attempts": 1,
    "data-spec-draft-attempts": 2, "data-spec-not-read": 1, "data-spec-unconfirmed-edits": 1, "data-spec-gaps": 1,
  });
  // The shares and the tool-only average are words in the open section, not in the closed row.
  assert.match(useSharesLine(page) ?? "", /1 of 2 looked at the spec · 1 of 2 had a first answer before editing · 1.5 tool calls each · 1 of 2 received a rule before editing/);
  // The filter narrows only the lists: the line and its figures are the same for Chats, which names another list.
  assert.deepEqual(useSummaryData(page, "parent"), { ...data, "data-spec-kind": "chats" });

  // Zero editing sessions: the fact, then only what lies outside the empty denominator. No zero shares.
  const none = usePage({ use: emptyUse({ excluded: [{ actor: worker, why: "session-missing" }] }) });
  assert.equal(useSummaryLine(none), "No local session edited this project's code in this period · 1 not read");
  assert.equal(useSummaryData(none, "parent")["data-spec-editing"], 0);
  assert.equal(useSharesLine(none), null);

  // A host that read activity but not Spec use keeps the old line, names the missing part, and never shows a zero.
  const old = completeView(view({ activity: { read: "ok", interval, rows: [edit("r1", "p/one", chat)], mappingGaps: [], unread: [], actors: [] } }), interval);
  assert.equal(old.useReported, false);
  assert.equal(old.activity.use.read, "not-read");
  assert.equal((old.activity.use as Extract<SpecUseAnswer, { read: "not-read" }>).why, USE_NOT_REPORTED);
  assert.ok(old.missing.includes(SPEC_USE_MISSING));
  assert.equal(useSummaryLine(old), "1 row");
  assert.equal(activityFallbackSummary(old), "1 row");
  assert.deepEqual(useSummaryData(old, "worker"), { "data-spec-kind": "workers", "data-spec-unreported": "true" });

  // A host's own not-read keeps its words; the section says it, not zero.
  const notRead = completeView(view({ activity: { read: "ok", interval, rows: [], mappingGaps: [], unread: [], actors: [], use: { read: "not-read", why: "Its session files aren't on this host." } } }), interval);
  assert.equal(notRead.useReported, true);
  assert.equal(useSummaryLine(notRead), "Spec use not read");
});

test("Spec use groups the read by actor kind, never merging a chat with its workers; the filter's counts are its editing sessions", () => {
  const parent = useSession({ actor: chat, toolCalls: 2, toolAnswered: 1, commandAttempts: 1, commandUnconfirmed: 1, draftEdits: 1, mappedPromises: 2, rulesBeforeEditing: 1, lookedFirst: "after", zeroCalls: false });
  const child = useSession({ actor: worker, toolCalls: 0, toolAnswered: 0, lookedFirst: "no", zeroCalls: true, mappedPromises: 0, rulesBeforeEditing: 0, resumed: true, firstTurn: "before", startedNew: false });
  const use = emptyUse({ sessions: [parent, child], excluded: [{ actor: worker, why: "edit-unconfirmed" }] });
  const workers = useGroup(use, "worker");
  assert.deepEqual(workers.sessions.map((s) => s.actor.key), ["a2"]);
  assert.equal(workers.totals.editingSessions, 1);
  assert.equal(workers.totals.zeroCallSessions, 1);
  assert.equal(workers.totals.resumedSessions, 1);
  assert.equal(workers.totals.lookedFirstSessions, 0);
  assert.equal(workers.totals.averageToolCalls, 0);
  assert.equal(workers.excluded.length, 1);
  const chats = useGroup(use, "parent");
  assert.deepEqual(chats.sessions.map((s) => s.actor.key), ["a1"]);
  assert.equal(chats.totals.editingSessions, 1);
  assert.equal(chats.totals.toolCalls, 2);
  assert.equal(chats.totals.commandAttempts, 1);
  assert.equal(chats.totals.draftEdits, 1);
  assert.equal(chats.totals.mappedPromises, 2);
  assert.equal(chats.totals.rulesBeforeEditing, 1);
  assert.equal(chats.totals.ruleSessions, 1);
  assert.equal(chats.totals.averageToolCalls, 2);
  assert.equal(chats.excluded.length, 0);
  assert.deepEqual(useFilterCounts(use), { workers: 1, chats: 1 });
  // The read's own totals are the unfiltered sum; the grouped one is only for the filter's list.
  assert.equal(useGroup(use, "parent").totals.editingSessions + useGroup(use, "worker").totals.editingSessions, 2);
});

test("Spec use's row words keep tool and command sources apart, say zero and unknown, and never call a command confirmed", () => {
  assert.equal(toolCallsLine({ attempted: 3, answered: 2, failed: 1, unknown: 0 }), "Spec tool: 3 calls · 2 answered · 1 failed · 0 unknown.");
  assert.equal(toolCallsLine({ attempted: 1, answered: 0, failed: 0, unknown: 1 }), "Spec tool: 1 call · 0 answered · 0 failed · 1 unknown.");
  assert.equal(toolCallsLine({ attempted: 0, answered: 0, failed: 0, unknown: 0 }), "No spec tool calls.");
  assert.equal(commandAttemptsLine({ attempted: 1, failed: 0, unknown: 0, unconfirmed: 1 }), "Spec commands: 1 attempt · 0 failed · 0 unknown · 1 unconfirmed.");
  assert.equal(commandAttemptsLine({ attempted: 3, failed: 1, unknown: 1, unconfirmed: 1 }), "Spec commands: 3 attempts · 1 failed · 1 unknown · 1 unconfirmed.");
  assert.equal(commandAttemptsLine({ attempted: 0, failed: 0, unknown: 0, unconfirmed: 0 }), "No command attempts.");
  for (const words of [commandAttemptsLine({ attempted: 2, failed: 0, unknown: 1, unconfirmed: 1 }), commandAttemptsLine({ attempted: 0, failed: 0, unknown: 0, unconfirmed: 0 })]) {
    assert.doesNotMatch(words, /\banswered\b|\bconfirmed\b/i, words);
  }
  assert.equal(draftAttemptsLine(2), "Draft attempts: 2.");
  assert.equal(draftAttemptsLine(0), "No draft attempts.");
  assert.doesNotMatch(draftAttemptsLine(2), /saved|wrote|success/i);
  assert.equal(lookedFirstLine("before"), "Looked first: yes. Its first answer came before its first edit.");
  assert.match(lookedFirstLine("after"), /^Looked first: no\./);
  assert.match(lookedFirstLine("no"), /^Looked first: no\./);
  assert.match(lookedFirstLine("no-edit"), /no first edit/i);
  assert.match(lookedFirstLine("unknown"), /^Looked first: unknown\./);
  assert.match(lookedFirstLine("unknown", "Its saved record is cut short."), /Its saved record is cut short\./);
  // A safe count-derived reason for an unknown order; no conversation text, no invented cause.
  assert.match(lookedFirstWhy(useSession({ toolUnknown: 1 })) ?? "", /tool call's result/);
  assert.match(lookedFirstWhy(useSession({ toolUnknown: 0, commandUnknown: 1 })) ?? "", /command attempt's result/);
  assert.match(lookedFirstWhy(useSession({ commandAttempts: 1, zeroCalls: false })) ?? "", /never confirmed/);
  assert.equal(lookedFirstWhy(useSession({ toolUnknown: 0, commandAttempts: 0, zeroCalls: true })), undefined);
  assert.equal(lookedFirstWhyLine("command-unconfirmed"), "A command attempt's answer is never confirmed.");
  assert.equal(lookedFirstWhyLine("answer-missing"), "A tool call's result isn't in the saved record.");
  assert.equal(lookedFirstWhyLine("record-cut"), "Its saved record is cut short.");
  assert.equal(lookedFirstWhyLine(undefined), undefined);
  assert.equal(modeLine({ spec: true, rest: "normal" }), "Mode at first turn: Spec on · normal.");
  assert.equal(modeLine({ spec: false, rest: "" }), "Mode at first turn: Spec off.");
  assert.equal(modeLine(undefined), "Mode at first turn: not recorded.");
  assert.equal(ruleBeforeLine(5, 2), "Rule before edit: 2 of 5 mapped promises.");
  assert.equal(ruleBeforeLine(1, 1), "Rule before edit: 1 of 1 mapped promise.");
  assert.equal(ruleBeforeLine(0, 0), "Mapped no promise in this period.");
  const s = useSession({ toolCalls: 4, toolAnswered: 2, toolFailed: 1, toolUnknown: 1, commandAttempts: 2, commandFailed: 0, commandUnknown: 1, commandUnconfirmed: 1 });
  assert.deepEqual(toolCallsOf(s), { attempted: 4, answered: 2, failed: 1, unknown: 1 });
  assert.deepEqual(commandCallsOf(s), { attempted: 2, failed: 0, unknown: 1, unconfirmed: 1 });
});

test("Spec use's shares are x of y over editing sessions, the average is tool calls only, and the t4 example reads 1 of 2 and 0.5", () => {
  const resumed = useSession({ actor: worker, resumed: true, firstTurn: "before", startedNew: false, zeroCalls: true, toolCalls: 0, toolAnswered: 0, lookedFirst: "no", answersBeforeFirstEdit: 0, mappedPromises: 0, rulesBeforeEditing: 0 });
  const good = useSession({ actor: chat, toolCalls: 1, toolAnswered: 1, lookedFirst: "before", commandAttempts: 0, mappedPromises: 2, rulesBeforeEditing: 1 });
  const totals = zeroUseTotals({ editingSessions: 2, resumedSessions: 1, zeroCallSessions: 1, answeredSessions: 1, lookedFirstSessions: 1, toolCalls: 1, toolAnswered: 1, mappedPromises: 2, rulesBeforeEditing: 1, ruleSessions: 1, averageToolCalls: 0.5 });
  const page = usePage({ use: { read: "ok", sessions: [resumed, good], excluded: [], totals } });
  assert.equal(useSharesLine(page), "1 of 2 looked at the spec · 1 of 2 had a first answer before editing · 0.5 tool calls each · 1 of 2 received a rule before editing · 1 made no spec call at all · 1 resumed");
  // Unknown timing is its own count, and never read as a look.
  const unknown = usePage({ use: { read: "ok", sessions: [useSession({ lookedFirst: "unknown" })], excluded: [], totals: zeroUseTotals({ editingSessions: 1, lookedFirstUnknown: 1, toolCalls: 2, averageToolCalls: 2 }) } });
  assert.match(useSharesLine(unknown) ?? "", /1 timing unknown/);
  assert.equal(useSharesLine(usePage()), null);
});

test("the distinct landings line counts one landing once, outside the actor filter, and completeMetric keeps it only when its parts add up", () => {
  const distinct: SpecDistinctLandings = { definition: "Landed changes that changed wording, once per landing.", denominatorLabel: "landed changes in this period that touched a promise's mapped code", total: 5, updated: 2, neutral: 2, unknown: 1 };
  assert.equal(distinctLandingsLine(distinct), "Wording updated: 2 of 5 landings changed wording. Every session, not split by Workers or Chats. 2 neutral · 1 unknown.");
  assert.equal(distinctLandingsLine({ ...distinct, total: 0, updated: 0, neutral: 0, unknown: 0 }), "No landed change touched a promise's code in this period.");
  const metricRaw = { id: "rule-updates", label: "Rule updates", definition: "Pair rows.", denominatorLabel: "landing and promise pairs", of: "landings", read: "ok", denominator: 3, buckets: [], groups: [], sessions: [], landings: [], pending: [], distinctLandings: distinct };
  const metric = completeMetric(metricRaw) as (SpecMetric & { distinctLandings?: SpecDistinctLandings }) | null;
  assert.deepEqual(metric?.distinctLandings, distinct);
  // A count whose parts don't add up is not this page's to repair: it is left out, not shown as a wrong total.
  assert.equal((completeMetric({ ...metricRaw, distinctLandings: { ...distinct, total: 4 } }) as (SpecMetric & { distinctLandings?: SpecDistinctLandings }) | null)?.distinctLandings, undefined);
  assert.equal((completeMetric(metricRaw) as (SpecMetric & { distinctLandings?: SpecDistinctLandings }) | null)?.distinctLandings?.total, 5);
  // The pair measure's own fields are untouched by the additive figure.
  assert.equal(metric && metric.read === "ok" ? metric.denominator : undefined, 3);
  assert.equal(metric && metric.read === "ok" ? metric.denominatorLabel : undefined, "landing and promise pairs");
  // The line and its data read from the updates answer, not from the pair rows.
  const page = usePage({ use: { read: "ok", sessions: [useSession()], excluded: [], totals: zeroUseTotals({ editingSessions: 1, toolCalls: 1, toolAnswered: 1, averageToolCalls: 1 }) } });
  const data = useSummaryData(page, "worker", metric ?? undefined);
  assert.equal(data["data-spec-landings-updated"], 2);
  assert.equal(data["data-spec-landings-total"], 5);
});

test("Spec use made whole: a valid read keeps its sessions and totals, a malformed part is a named not-read, never zeros", () => {
  const valid = useSession({ actor: worker, toolCalls: 2, toolAnswered: 1, commandAttempts: 1, commandUnknown: 1, draftEdits: 1 });
  const answer = { read: "ok", sessions: [valid], excluded: [{ actor: chat, why: "session-unreadable" }], totals: zeroUseTotals({ editingSessions: 1, toolCalls: 2, toolAnswered: 1, commandAttempts: 1, commandUnknown: 1, draftEdits: 1, averageToolCalls: 2 }) };
  const whole = completeSpecUse(answer);
  assert.equal(whole.reported, true);
  assert.equal(whole.use.read, "ok");
  assert.deepEqual(whole.use.read === "ok" && whole.use.sessions.map((s) => [s.actor.key, s.toolCalls, s.commandUnknown]), [["a2", 2, 1]]);
  assert.equal(whole.use.read === "ok" && whole.use.excluded[0]?.why, "session-unreadable");
  // The host's own not-read is reported, with its words.
  const own = completeSpecUse({ read: "not-read", why: "This host doesn't read local sessions." });
  assert.deepEqual(own, { use: { read: "not-read", why: "This host doesn't read local sessions." }, reported: true });
  // Missing, malformed, a bad total or a bad session: a named not-read, never an empty zero.
  for (const raw of [undefined, {}, { read: "ok" }, { read: "ok", sessions: [{ ...valid, editing: false }], excluded: [], totals: answer.totals }, { read: "ok", sessions: [valid], excluded: [], totals: { ...answer.totals, toolCalls: -1 } }, { read: "ok", sessions: [valid], excluded: [], totals: { ...answer.totals, averageToolCalls: "x" } }]) {
    const part = completeSpecUse(raw);
    assert.equal(part.reported, false, JSON.stringify(raw));
    assert.equal(part.use.read, "not-read");
    assert.equal((part.use as Extract<SpecUseAnswer, { read: "not-read" }>).why, USE_NOT_REPORTED);
  }
  // A mode the host sent malformed is unknown at that turn, not the project's default.
  const noMode = completeSpecUse({ ...answer, sessions: [{ ...valid, mode: undefined }] });
  assert.equal(noMode.use.read === "ok" && noMode.use.sessions[0]?.mode, undefined);
});
