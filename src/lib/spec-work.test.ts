import { test } from "node:test";
import assert from "node:assert/strict";
import type { SessionWorktreeInfo } from "../../shared/protocol";
import type { SessionSpecGroup, SessionSpecRow, SpecAgreedBlock, SpecDifferenceEntry, SpecDifferenceState, SpecDraftStatus, SpecEarlier, SpecMark, SpecNeed, SpecReviewProgress, SpecWas, SpecWork } from "../../shared/session-spec";
import { agreedBlocks } from "../../server/session-spec-work";
import { needLine, needsAnswer, needTitle, rowName, specPage } from "./session-spec";
import { asWritten } from "./spec-prose";
import { card, difference as d, DRAFT, group, landed, mark, matches, owed, PLACE, progress, reply, reviewed, row, rows, signOff, view, words, work } from "./spec-record.test.helper";
import { agreedParts, checkLines, differencePlace, differenceState, earlierViews, landingOf, lineParts, liveLine, liveNamed, moreReportsLine, needBranch, newerWork, notAnswered, notKeptLine, optionalBlocks, reportOn, resultsOf, resultWords, roundsOf, rowFacts, saidLine, type SectionKey,
  signOffWords, type StepKey, type StepsView, teamLine, unreadLine, type WorkContext, workView, type WorkView } from "./spec-work";

const tree = { path: "/x/pantry-alerts", branch: "feat/alerts", status: "merged", exists: true, merge: { target: "main", sha: "9c41e07aa", how: "tool", at: 5 } } as unknown as SessionWorktreeInfo;
interface At { group?: Partial<SessionSpecGroup>; rows?: SessionSpecRow[]; work?: Partial<SpecWork>; mark?: SpecMark; ctx?: Partial<WorkContext> }
const seen = ({ rows: list = [], work: w = {}, mark: m, ctx, group: over }: At) => {
  const g = group(list, { ...(m && { mark: m }), ...over });
  return workView(work(w), list, { group: g, endReview: "on", ...ctx, landing: ctx?.landing ?? landingOf(g, []) });
};
/** The branch reads landed now, and this draft's landing is on record. */
const LANDED: At = { ctx: { landing: PLACE }, work: { landed: PLACE } };
const withLanding = (w: Partial<SpecWork> = {}): Partial<SpecWork> => ({ landed: PLACE, ...w });
const recorded = (whole: number, any: number, of: number) => ({ results: { whole, any, of } });

test("the sentence: one per row of the copy table, the first that holds", () => {
  const is = (expected: string, at: At) => assert.equal(seen(at).sentence, expected);
  // Before a review.
  is("What you agreed is written: 7 lines. No promise is written yet.", {});
  is("What you agreed is written: 1 line. No promise is written yet.", { work: { agreed: { state: "ok", lines: 1, replaced: 0 } } });
  is("What you agreed is written. No promise is written yet.", { work: { agreed: { state: "ok", lines: 0, replaced: 0 } } });
  is("What you agreed is written: 7 lines.", { rows: [row({ change: "reverted", first: "removed" })] });
  is("What you agreed is written: 7 lines.", { work: { was: { promises: true } } });
  is("The agreed list can't be read.", { work: { agreed: { state: "unreadable", why: "it is a link" } } });
  is("6 promises written.", { rows: rows(6), work: { review: owed, ...recorded(0, 0, 6) } });
  is("1 promise written.", { rows: rows(1) });
  is("6 promises, 4 with a result.", { rows: rows(6), work: recorded(2, 4, 6) });
  is("1 promise, with a result.", { rows: rows(1), work: recorded(1, 1, 1) });
  // While it runs, and when it is owed again: promises, agreed lines and the journey together.
  is("8 of 12 reviewed.", { rows: rows(6), work: { review: progress() } });
  is("0 of 12 reviewed.", { rows: rows(6), work: { review: progress({ done: 0 }) } });
  is("8 of 12 reviewed. 3 to review again.", { rows: rows(6), work: { review: progress({ state: "owed", again: 3 }) } });
  is("11 of 12 reviewed. 1 to review again.", { rows: rows(6), mark: mark(), work: { review: progress({ state: "owed", done: 11, again: 1 }) } });
  // Reviewed, marked done or not: the promises alone.
  for (const m of [undefined, mark(), mark("the phone layout")]) {
    is("Reviewed: everything matches what you agreed.", { rows: rows(6, matches), mark: m, work: { review: reviewed(6, 0, 0, { all: true }) } });
    is("Reviewed. 1 couldn't be checked.", { rows: rows(6), mark: m, work: { review: reviewed(5, 0, 1) } });
    is("Reviewed. The whole journey couldn't be checked.", { rows: rows(6, matches), mark: m, work: { review: reviewed(6, 0, 0, { journey: true }) } });
    is("Reviewed. Nothing is left open.", { rows: rows(6, matches), mark: m, work: { review: reviewed(6, 0, 0, { settled: true }), differing: card(d(1, "settled-accepted"), d(2, "settled-mistake")) } });
    is("Reviewed. 2 differences from what you agreed are open.", { rows: rows(6, matches), mark: m, work: { review: reviewed(6), differing: card(d(1), d(2, "found"), d(3, "settled-changed", { put: undefined })) } });
    is("Reviewed. 1 difference from what you agreed is open. 1 changed and reviewed again.", { rows: rows(6), mark: m, work: { review: reviewed(5, 1), differing: card(d(1), d(2, "settled-changed")) } });
  }
  is("6 promises changed, 4 checked.", { rows: [...rows(4, matches), ...rows(2)], mark: mark() });
  is("6 promises changed, 4 checked.", { rows: [...rows(4, matches), ...rows(2)], mark: mark(), work: { review: owed } });
  is("2 promises changed. 2 couldn't be read.", { rows: rows(2, { review: "review-unreadable" }), work: { review: progress({ state: "unreadable" }) } });
  // Landed.
  const done = rows(6, landed), open = card(d(1, "left"), d(2, "accepted"), d(3, "settled-accepted"));
  is("Landed. The promises are official.", { rows: done, ...LANDED });
  is("Landed. The promises are official. 2 differences from what you agreed are still open, and their promises say so.", { rows: done, ctx: LANDED.ctx, work: withLanding({ review: reviewed(6), differing: open }) });
  is("Landed. The promises are official. 1 difference from what you agreed is still open, and its promise says so.", { rows: done, ctx: LANDED.ctx, work: withLanding({ differing: card(d(1, "left")) }) });
  // Out-of-date wording is never from what was agreed, so nor are two that one of them is.
  const old = { stale: true } as const, both = card(d(1, "left", old), d(2, "left", old), d(3, "settled-accepted")), mixed = card(d(1, "left", old), d(2, "left"));
  is("Reviewed. 2 differences are still open.", { rows: rows(6, matches), mark: mark(), work: { review: reviewed(6), differing: both } });
  is("Landed. The promises are official. 2 differences are still open, and their promises say so.", { rows: done, ctx: LANDED.ctx, work: withLanding({ differing: both }) });
  is("Landed. The promises are official. 2 differences are still open, and their promises say so.", { rows: done, ctx: LANDED.ctx, work: withLanding({ differing: mixed }) });
  is("Reviewed. 2 differences are still open.", { rows: rows(6, matches), work: { review: reviewed(6), differing: mixed } });
  // One of earlier work is counted apart, also where a card of this work asks about it or nothing here has its details.
  const left = (n: number, settled?: true) => ({ review: reviewed(6, 0, 0, { earlier: n, ...(settled && { settled }) }) });
  is("Reviewed. 1 difference from earlier work is still open.", { rows: rows(6, matches), work: left(1) });
  is("Reviewed. 2 differences from earlier work are still open.", { rows: rows(6, matches), mark: mark(), work: { ...left(2), differing: card(d(1, "asked", { earlier: true }), d(2, "elsewhere", { earlier: true })) } });
  is("Reviewed. 1 difference from what you agreed is open. 1 difference from earlier work is still open.", { rows: rows(6, matches), work: { ...left(1), differing: card(d(1), d(2, "asked", { earlier: true, stale: true })) } });
  is("2 of 6 promises landed. None of the other 4 are checked.", { rows: [...rows(2, landed), ...rows(4)], ...LANDED });
  is("6 of 6 promises landed. 1 couldn't be read.", { rows: [...done, row({ change: undefined, status: "unavailable" })], ...LANDED });
  // Some promises may not be among the rows: "all" and "official" are never said.
  for (const left of [{ promisesUnread: { why: "x" } }, { source: "kept", promisesNotKept: 1 }] as const) {
    is("6 of 6 promises landed.", { rows: done, work: left });
    is("6 promises changed, 6 checked.", { rows: rows(6, matches), mark: mark(), work: { ...left, source: "files" } });
    assert.equal(step({ rows: rows(2), work: { ...left, source: "files", ...recorded(2, 2, 2) } }, "built")!.state, "todo");
  }
  // Only the kept copy left.
  is("Landed. The promises are official. What you agreed is kept with this chat. 2 differences from what you agreed are still open, and their promises say so.", { rows: done, work: { source: "kept", differing: open } });
  is("No landing is on record. What you agreed is kept with this chat.", { rows: rows(6), mark: mark(), work: { source: "kept" } });
  is("2 promises changed, none checked yet.", { rows: rows(2), work: { source: "kept" }, group: { landingUnread: true } });
  is("What you agreed is kept with this chat.", { work: { source: "kept" }, group: { landingUnread: true } });
});

test("a draft whose own file is lost says that alone: no review is owed, and no branch's landing or mark is said to be its", () => {
  const LOST = "This draft's own file is missing or can't be read, so its review can't be shown. Put draft.json back.";
  for (const at of [{}, { mark: mark() }, { ctx: { endReview: "off" } }, { ctx: { landing: PLACE } }] as At[]) {
    const v = seen({ rows: rows(2), ...at, work: { lost: true, earlierMark: true } });
    assert.deepEqual([v.sentence, v.sections.map(s => s.key), v.reviewOff, v.note], [LOST, ["agreed", "promises"], false, undefined]);
  }
});

test("the promises are official only once every changed one here landed, and nothing says all of it is met", () => {
  for (const mix of [[landed, landed], [landed, {}], [{}, {}], [landed, { landing: "unreadable" }], [landed, { ...matches, review: "differs" }]] as Partial<SpecDraftStatus>[][])
    for (const marked of [undefined, mark(), mark("a real phone")]) for (const source of ["files", "kept"] as const) for (const ctx of [{}, LANDED.ctx]) for (const review of [undefined, reviewed(2), reviewed(1, 1), progress(), owed]) {
      const list = mix.map(m => row(m)), { sentence } = seen({ rows: list, mark: marked, ctx, work: { source, review } });
      assert.equal(/official/.test(sentence), mix.every(m => m === landed), `${sentence} ${JSON.stringify(mix)}`);
      assert.doesNotMatch(sentence, /\bmet\b|all of it/i);
      assert.doesNotMatch(sentence, /everything/, "no review here says so");
    }
});

const stepIn = (v: StepsView, key: StepKey) => [...v.steps, ...v.optional].find(s => s.key === key);
const step = (at: At, key: StepKey) => stepIn(seen(at), key);
const told = (at: At, key: StepKey) => { const s = step(at, key); return s && [s.state, s.fact]; };
test("each step is ticked only for its own fact, with that fact and its time", () => {
  const is = (key: StepKey, expected: unknown, at: At) => assert.deepEqual(told(at, key), expected, `${key} ${JSON.stringify(at)}`);
  is("agreed", ["done", "7 lines · 1 replaced"], {});
  is("agreed", ["todo", "Can't be read"], { work: { agreed: { state: "unreadable", why: "x" } } });
  is("promises", ["todo", undefined], {});
  is("promises", ["todo", "Can't be read"], { work: { promisesUnread: { why: "x" } } });
  is("promises", ["done", "6 promises · first wording saved"], { rows: rows(6), work: { firstWording: { state: "present" } } });
  is("promises", ["done", "1 promise · first wording not kept"], { rows: rows(1), work: { firstWording: { state: "not-kept" } } });
  is("divided", undefined, {});
  is("divided", ["done", "On record"], { work: { division: { state: "present" } } });
  is("divided", ["todo", "Can't be read"], { work: { division: { state: "unreadable", why: "x" } } });
  // Built: every changed promise met as a whole; or the end check done, a mark or a landing.
  is("built", ["todo", undefined], { rows: rows(2) });
  is("built", ["todo", undefined], { rows: rows(2), work: recorded(0, 2, 2) });
  is("built", ["todo", "1 of 2 promises recorded as met"], { rows: rows(2), work: recorded(1, 2, 2) });
  is("built", ["done", "2 of 2 promises recorded as met"], { rows: rows(2), work: recorded(2, 2, 2) });
  is("built", ["done", "1 of 1 promise recorded as met"], { rows: rows(1), work: recorded(1, 1, 1) });
  is("built", ["done", undefined], { rows: rows(2), work: { review: reviewed(2) } });
  is("built", ["todo", undefined], { rows: rows(2), work: { review: progress() } });
  is("built", ["done", "1 of 2 promises recorded as met"], { rows: rows(2), mark: mark(), work: recorded(1, 1, 2) });
  is("built", ["done", undefined], { rows: rows(2), ...LANDED });
  // The end check: every promise, line and the journey have a result, whatever it is.
  is("check", undefined, { rows: rows(2) });
  is("check", ["todo", "None on record yet"], { work: { review: owed } });
  is("check", ["todo", "8 of 12 reviewed"], { work: { review: progress() } });
  is("check", ["done", "3 promises match the code, 2 differ, 1 couldn't be checked"], { work: { review: reviewed(3, 2, 1) } });
  is("check", ["done", "1 differs"], { work: { review: reviewed(0, 1) } });
  is("check", ["todo", "Can't be read"], { work: { review: progress({ state: "unreadable" }) } });
  is("check", ["done", "Report written"], { work: { review: progress({ state: "older", report: { state: "present", at: "2026-12-30T13:00:00Z" } }) } });
  is("check", ["done", "Report not kept"], { work: { review: progress({ state: "older", report: { state: "not-kept" } }) } });
  is("check", ["todo", "Can't be read"], { work: { review: progress({ state: "older", report: { state: "unreadable", why: "x" } }) } });
  // Once complete it stays ticked: after a fix, with a record nobody can read, and once it is gone.
  const was: SpecWas = { check: true };
  is("check", ["done", "9 of 12 reviewed · 3 to review again"], { work: { was, review: progress({ state: "owed", done: 9, again: 3 }) } });
  is("check", ["done", "Can't be read"], { work: { was, review: progress({ state: "unreadable" }) } });
  is("check", ["done", "Not kept"], { work: { was } });
  is("built", ["done", undefined], { rows: rows(2), work: { was, review: progress({ again: 1 }) } });
  is("marked", ["todo", undefined], {});
  is("marked", ["done", "at 3f2a9c1"], { mark: mark("the phone layout") });
  is("marked", ["done", "at 3f2a9c1, newer work since"], { mark: mark(), ctx: { newer: true } });
  is("landed", ["todo", undefined], { mark: mark() });
  is("landed", ["todo", "Can't be read"], { mark: mark(), group: { landingUnread: true } });
  is("landed", ["done", "main at 9c41e07"], LANDED);
  is("landed", ["done", "main at 9c41e07"], { work: { landed: PLACE }, group: { landingUnread: true } });
  assert.equal(step({ work: { review: { ...reviewed(2), at: "2026-12-30T14:00:00Z" } } }, "check")!.at, "2026-12-30T14:00:00Z");
  assert.equal(step({ mark: mark() }, "marked")!.at, "2026-12-30T15:00:00Z");
});

test("a review begun and never finished is left out of the line once a later step is ticked; its section and the sentence still say how far it got", () => {
  const review = progress({ done: 2, of: 5 }), half = { mark: mark(), work: { review }, ctx: { endReview: "off" } } satisfies At;
  const check = (at: At) => told(at, "check"), section = (at: At) => seen({ rows: rows(3), ...at }).sections.find(x => x.key === "check");
  for (const at of [half, { ...LANDED, work: { ...LANDED.work, review } }]) assert.deepEqual([check(at), section(at)?.meta, section(at)?.bar], [undefined, "2 of 5 reviewed", undefined]);
  assert.equal(seen({ rows: rows(3), ...half }).sentence, "2 of 5 reviewed.");
  assert.equal(seen({ rows: rows(3), ...half }).now.key, "marked");
  assert.deepEqual([check({ work: { review } }), check({ mark: mark(), work: { review: progress({ state: "unreadable" }) } }), check({ mark: mark(), work: { was: { check: true }, review } })],
    [["todo", "2 of 5 reviewed"], ["todo", "Can't be read"], ["done", "2 of 5 reviewed"]], "before the mark, unreadable, and once finished");
});

test("how the branch stands now: its own row's landing whole, else the queue's; follow-up work takes it back", () => {
  assert.deepEqual(landingOf(group([]), [tree]), { target: "main", commit: "9c41e07", at: 5 });
  assert.equal(landingOf(group(rows(2)), []), undefined);
  const kept = { target: "trunk", commit: "1a2b3c4", at: "2026-12-30T16:00:00Z" }, gone = { ...tree, status: "active", merge: undefined, exists: false, gone: "merged" } as SessionWorktreeInfo;
  assert.deepEqual(landingOf(group([], { landing: kept }), [tree]), { target: "main", commit: "9c41e07", at: 5 });
  assert.deepEqual(landingOf(group([], { landing: kept }), [gone]), kept, "the folder is gone");
  assert.deepEqual(landingOf(group(rows(2, landed), { landing: kept }), []), kept, "no row at all");
  assert.equal(landingOf(group(rows(2), { landing: kept }), []), undefined, "newer work, or landed without its promises");
  assert.deepEqual(landingOf(group([row(landed), row()], { works: [work({ source: "kept" })], landing: PLACE }), []), PLACE, "only a kept copy is left");
  assert.equal(landingOf(group([row(landed), row()], { works: [work({ source: "kept" }), work({ key: "w2", draft: "other" })], landing: PLACE }), []), undefined, "beside a live draft");
});

/** The main steps, and the optional ones, as they are drawn. */
const drawn = (v: StepsView, all = false) => {
  const dot = (s: { key: string; state: string }) => (s.state === "done" ? "●" : "○") + { agreed: "A", promises: "P", divided: "V", built: "B", check: "E", marked: "M", landed: "L", differences: "D", fixes: "F" }[s.key];
  const main = v.steps.slice(all ? 0 : v.steps.findIndex(s => s.key === "check") + 1).map(dot), at = v.optionalFirst ? main.length - 1 : main.length;
  return [...main.slice(0, at), ...v.optional.map(dot), ...main.slice(at)].join(" ");
};

test("the optional steps are the server's: ticked, there and placed as it says; only for what was put to the user", () => {
  const at = (steps: SpecWork["steps"], differing = card(d(1)), over: At = {}) => drawn(seen({ mark: mark(), ...over, work: { review: reviewed(2), differing, steps, ...over.work } }));
  assert.equal(at({ differences: false, fixes: false, first: false }), "●M ○L ○D ○F");
  assert.equal(at({ differences: true, first: true }), "●M ●D ○L");
  assert.equal(at({ differences: true, fixes: false, first: true }), "●M ●D ○F ○L");
  assert.equal(at({ differences: true, fixes: true, first: true }, undefined, { work: { landed: PLACE } }), "●M ●D ●F ●L");
  assert.equal(at({ differences: false, fixes: false, first: false }, undefined, { work: { landed: PLACE } }), "●M ●L ○D ○F");
  // Found and not put, fixed first, dropped: none of them brings the two.
  assert.equal(at({ differences: false, fixes: false, first: false }, card(d(1, "found"), d(2, "settled-before"), d(3, "dropped"))), "●M ○L");
  assert.equal(at(undefined), "●M ○L");
});

test("the optional steps' facts, and the one the closed line names", () => {
  const is = (expected: [differences: string, fixes: string | undefined, beside: string], list: SpecDifferenceEntry[], isLanded = false) => {
    const v = seen({ rows: rows(2), mark: mark(), work: { review: reviewed(2), differing: card(...list), steps: { differences: false, ...(expected[1] !== undefined && { fixes: false }), first: false }, ...(isLanded && { landed: PLACE }) } });
    assert.deepEqual([stepIn(v, "differences")?.fact, stepIn(v, "fixes") && (stepIn(v, "fixes")!.fact ?? "no fact"), v.beside?.name], expected);
  };
  is(["2 not answered", "no fact", "Differences"], [d(1), d(2), d(3, "dropped"), d(4, "found"), d(5, "changing", { put: undefined })]);
  is(["1 of 2 answered", "no fact", "Differences"], [d(1, "waiting"), d(2)]);
  is(["2 left open", "no fact", "Differences"], [d(1, "left"), d(2, "left"), d(3, "settled-accepted")], true);
  is(["2 waiting for your go-ahead", "no fact", "Differences"], [d(1, "waiting"), d(2, "waiting"), d(3, "accepted")]);
  is(["1 accepted, not on the promise yet", undefined, "Differences"], [d(1, "accepted"), d(2, "settled-accepted")]);
  is(["2 answered", undefined, "Differences"], [d(1, "settled-accepted"), d(2, "not-known")]);
  is(["2 of 3 answered", "1 still differs", "Fixes"], [d(1, "still", { round: 2 }), d(2, "to-change"), d(3, "changing")]);
  is(["2 not answered", "2 still differ", "Fixes"], [d(1, "still"), d(2, "still")]);
  is(["3 answered", "1 to be changed", "Fixes"], [d(1, "to-change"), d(2, "changing"), d(3, "changed")]);
  is(["3 answered", "2 being changed", "Fixes"], [d(1, "changing"), d(2, "changing"), d(3, "changed")]);
  is(["2 answered", "1 not reviewed again yet", "Fixes"], [d(1, "changed"), d(2, "settled-changed")]);
  is(["2 answered", "2 changed and reviewed again", "Fixes"], [d(1, "settled-changed"), d(2, "settled-changed")]);
});

test("no main step is drawn empty before a ticked one but one that can't be read, in every combination; none that is on record as having happened is empty", () => {
  const no = { why: "x" }, unread = { state: "unreadable", ...no } as const, there = { state: "present" } as const, gone = { state: "not-kept" } as const, none = { state: "none" } as const;
  const lists: Partial<SpecWork>[] = [{}, { agreed: unread }], divisions = [none, there, gone, unread, { ...unread, tooLong: true as const }];
  const reviews: (SpecReviewProgress | undefined)[] = [undefined, owed, progress(), progress({ state: "owed", again: 2 }), reviewed(2), reviewed(1, 1), progress({ state: "unreadable" }), progress({ state: "older", report: there }), progress({ state: "older", report: unread })];
  const written: Pick<At, "rows" | "work">[] = [{}, { work: { promisesUnread: no } }, { rows: rows(2) }, { rows: rows(2), work: recorded(1, 1, 2) }, { rows: rows(2), work: recorded(2, 2, 2) }];
  const copies: (SpecWas | undefined)[] = [undefined, {}, { promises: true }, { division: true }, { check: true }, { promises: true, firstWording: true, division: true, reports: 2, check: true }];
  const holes = new Set<string>();
  let n = 0;
  for (const was of copies) for (const history of [{}, { landingUnread: true as const }]) for (const list of lists) for (const division of divisions) for (const review of reviews) for (const w of written) for (const m of [undefined, mark()]) for (const isLanded of [undefined, PLACE]) {
    n++;
    const v = seen({ rows: w.rows, mark: m, work: { ...list, ...w.work, division, review, landed: isLanded, ...(was && { was }) }, group: history });
    const happened: [unknown, StepKey][] = [[was, "agreed"], [was?.promises, "promises"], [was?.division, "divided"], [was?.check || review?.state === "done", "check"], [was?.check || review?.state === "done" || m || isLanded, "built"], [m, "marked"], [isLanded, "landed"]];
    for (const [did, key] of happened) if (did && stepIn(v, key)?.state !== "done") assert.fail(`${key}: ${JSON.stringify([was, list, division, review, w.work, stepIn(v, key)])}`);
    assert.equal(v.steps.at(-1)!.key, "landed");
    const last = v.steps.map(s => s.state).lastIndexOf("done");
    for (const s of v.steps.slice(0, Math.max(0, last))) if (s.state === "todo") holes.add(`${s.name} · ${s.fact}`);
  }
  assert.equal(n, 6 * 2 * 2 * 5 * 9 * 5 * 2 * 2);
  assert.deepEqual([...holes].sort(), ["Agreed list · Can't be read", "Divided · Can't be read", "End check · Can't be read", "Promises written · Can't be read"]);
});

test("the closed step line names the furthest step on record, never one only owed", () => {
  const now = (at: At) => { const s = seen(at).now; return [s.name, s.fact].filter(Boolean).join(" · "); };
  assert.equal(now({ work: { review: owed } }), "Agreed list · 7 lines · 1 replaced");
  assert.equal(now({ rows: rows(6), work: { review: owed, firstWording: { state: "present" } } }), "Promises written · 6 promises · first wording saved");
  assert.equal(now({ rows: rows(2), work: { review: owed, division: { state: "present" }, ...recorded(1, 1, 2) } }), "Built · 1 of 2 promises recorded as met");
  assert.equal(now({ rows: rows(2), work: { review: progress(), ...recorded(2, 2, 2) } }), "End check · 8 of 12 reviewed");
  assert.equal(now({ rows: rows(2), work: { review: reviewed(1, 1) } }), "End check · 1 promise matches the code, 1 differs");
  assert.equal(now({ mark: mark(), group: { landingUnread: true } }), "Marked done · at 3f2a9c1", "nor a landing that can't be read");
  assert.equal(now({ rows: rows(2, landed), ...LANDED }), "Landed · main at 9c41e07");
});

test("a mark the branch has moved past says so; one that holds, that landed, or that nobody can tell doesn't", () => {
  type Row = Partial<SessionWorktreeInfo>;
  const held = { commit: "3f2a9c1", at: 0 }, base = { ...tree, status: "active", merge: undefined } as SessionWorktreeInfo;
  const reads = (over: object): Row => ({ readiness: { path: base.path, branch: base.branch, state: "ready", ...over } as SessionWorktreeInfo["readiness"] });
  const past = (over: object = {}) => reads({ notReady: "its chat hasn't marked it done", ...over });
  const landedAt: Row = { queue: { id: "mq_1", state: "landed", commit: "3f2a9c1", notes: [], landed: { sha: "9c41e07b2", at: "2026-12-30T18:05:00Z" } } as never };
  const states: [name: string, row: Row | undefined, newer: boolean][] = [
    ["marked", reads({ mark: held, landing: { state: "ready", commit: "3f2a9c1" } }), false],
    ["a catch-up merge since", reads({ mark: { ...held, carried: true } }), false],
    ["a newer commit", past(), true],
    ["a newer commit, and files not committed", past({ state: "in-progress", why: "uncommitted changes", dirtyCount: 3 }), true],
    ["files not committed alone", past({ mark: held, dirtyCount: 1, markHeld: { kind: "uncommitted", why: "1 uncommitted file" } }), false],
    ["landed at the mark", { ...reads({ state: "merged", merged: true, left: "nothing" }), ...landedAt }, false],
    ["landed, a fix committed since", { ...past(), ...landedAt }, true],
    ["merged by the chat", { ...past(), status: "merged", merge: tree.merge }, false],
    ["dropped", { ...past(), status: "dropped" }, false],
    ["the folder is gone", { ...reads({ state: "removed" }), exists: false, gone: "unmerged" }, false],
    ["git can't read the folder", reads({ state: "in-progress", why: "git can't read this worktree" }), false],
    ["no row of its own", undefined, false],
  ];
  for (const [name, row, newer] of states) assert.equal(newerWork(group(rows(2), { mark: mark() }), row ? [{ ...base, ...row }] : []), newer, name);
  assert.equal(newerWork(group(rows(2)), [{ ...base, ...past() }]), false, "no mark on record: nothing to say");
});

test("a mark from before a draft was made is an earlier draft's: nothing of the new one starts ticked, nor does its note show", () => {
  const at = (over: Partial<SpecWork> = {}) => seen({ rows: rows(2), mark: mark("the phone layout"), work: { review: owed, ...over } });
  const own = at(), next = at({ earlierMark: true });
  assert.deepEqual([drawn(own, true), own.note], ["●A ●P ●B ●M ○L", "Not checked: the phone layout"]);
  assert.deepEqual([drawn(next, true), next.now.key, next.sentence, next.note], ["●A ●P ○B ○E ○M ○L", "promises", "2 promises written.", undefined]);
  assert.equal(at({}).sections.at(-1)!.meta, "None on record yet");
  assert.equal(seen({ mark: mark("checked; 2 differences not settled"), work: { review: owed } }).note, "Checked; 2 differences not settled", "an older line, as it was written, counted by nobody");
});

test("an earlier work of the same folder and name keeps its own steps, its Differences and Fixes and how they ended; the later one has only its own", () => {
  const earlier = (over: Partial<SpecEarlier> = {}): SpecEarlier => ({ key: "e1", agreed: { state: "ok", lines: 4, replaced: 0 }, promises: 3, was: { promises: true, firstWording: true, division: true, reports: 2, check: true }, mark: mark("x"), landed: PLACE,
    review: reviewed(2, 1), differing: card(d(1, "settled-changed"), d(2, "settled-accepted")), steps: { differences: true, fixes: true, first: true }, ...over });
  const at = (...list: SpecEarlier[]) => earlierViews(work({ earlier: list }), group(rows(2), { mark: { ...mark(), commit: "77aa00b" } }));
  const [whole] = at(earlier());
  assert.equal(drawn(whole!, true), "●A ●P ●V ●B ●E ●M ●D ●F ●L");
  assert.deepEqual([...whole!.steps, ...whole!.optional].map(s => s.fact), ["4 lines", "3 promises · first wording not kept", "Not kept", undefined, "2 promises match the code, 1 differs", "at 3f2a9c1", "main at 9c41e07", "2 answered", "1 changed and reviewed again"]);
  assert.deepEqual([whole!.now.name, whole!.beside?.name, whole!.differences?.meta], ["Landed", "Fixes", "2 of 2 answered"]);
  // Only accepted, left open, or without any.
  const accepted = at(earlier({ differing: card(d(1, "settled-accepted"), d(2, "settled-accepted"), d(3, "settled-accepted")), steps: { differences: true, first: true } }))[0]!;
  assert.deepEqual([accepted.beside?.name, accepted.beside?.fact], ["Differences", "3 answered"]);
  assert.equal(at(earlier({ differing: card(d(1, "left")), steps: { differences: false, fixes: false, first: false } }))[0]!.differences?.meta, "1 open");
  assert.deepEqual([at(earlier({ differing: undefined, steps: undefined }))[0]!.optional, at(earlier({ differing: undefined, steps: undefined }))[0]!.differences], [[], undefined]);
  // Further back, and from a copy with no record: what it says and no more.
  assert.equal(drawn(at(earlier({ landed: undefined, mark: undefined, promises: undefined, was: {}, review: undefined, differing: undefined, steps: undefined }))[0]!, true), "●A ○P ○B ○M ○L");
  assert.deepEqual(at(earlier({ landed: undefined }), earlier({ key: "e2" })).map(v => v.now.name), ["Marked done", "Landed"], "one line each, in the server's order");
  // It counts nowhere: the later work's own view is the same with it and without, and has no optional step.
  const list = rows(2), own = (over: Partial<SpecWork>) => { const w = work({ review: owed, ...over }), g = group(list, { works: [w] }); return [workView(w, list, { group: g }), optionalBlocks(view([g]), specPage([g]))] as const; };
  assert.deepEqual(own({ earlier: [earlier({ differing: card(d(1, "left")) })] }), own({}));
  assert.deepEqual(own({ earlier: [earlier()] })[0].optional, []);
});

test("sections: their order, their one line, and the one that opens by itself", () => {
  const is = (expected: [SectionKey, string][], opens: SectionKey | undefined, at: At) => {
    const v = seen(at);
    assert.deepEqual(v.sections.map(s => [s.key, s.meta]), expected);
    assert.equal(v.opens, opens);
  };
  const report = (key: string) => ({ key, name: key, promises: [] }), team = { division: { state: "present" }, reports: [report("a"), report("b")] } satisfies Partial<SpecWork>, list: [SectionKey, string] = ["agreed", "7 lines · 1 replaced"];
  is([list], "agreed", {});
  is([list, ["promises", "6"], ["check", "None on record yet"]], "promises", { rows: rows(6), work: { review: owed } });
  is([["differences", "3 · optional"], list, ["promises", "6"], ["team", "2 reports"], ["check", "Reviewed · 4 promises match the code, 2 differ"]], "differences", { rows: rows(6), work: { ...team, review: reviewed(4, 2), differing: card(d(1), d(2), d(3)) } });
  is([["differences", "1 of 2 answered"], list], "differences", { work: { differing: card(d(1, "waiting"), d(2)) } });
  // Marked done or landed it says how many are open, whatever their answer; with none, how many were answered.
  is([["differences", "2 open"], list, ["promises", "1"]], "differences", { rows: rows(1), mark: mark(), work: { differing: card(d(1), d(2, "accepted"), d(3, "settled-accepted")) } });
  is([["differences", "1 open"], list, ["promises", "1"]], "promises", { rows: rows(1), mark: mark(), work: { landed: PLACE, differing: card(d(1, "left")) } });
  is([["differences", "2 of 2 answered"], list, ["promises", "1"]], "promises", { rows: rows(1), mark: mark(), work: { differing: card(d(1, "settled-accepted"), d(2, "settled-changed")) } });
  // None put to the user yet, or all of them fixed first.
  is([["differences", "2 open"], list, ["promises", "1"]], "promises", { rows: rows(1), work: { differing: { cards: [], list: [d(1, "found"), d(2, "changing", { put: undefined }), d(3, "settled-before")] } } });
  is([["differences", "2 fixed before you were asked"], list, ["promises", "1"]], "promises", { rows: rows(1), work: { differing: { cards: [], list: [d(1, "settled-before"), d(2, "settled-before")] } } });
  // Alignment cards off: the very same.
  is([["differences", "2 · optional"], list, ["promises", "1"]], "differences", { rows: rows(1), work: { differing: reply(d(1), d(2)) } });
  is([list, ["promises", "Can't be read"]], "agreed", { work: { promisesUnread: { why: "x" } } });
  is([list, ["promises", "Can't be read"]], "promises", { rows: rows(2), work: { promisesUnread: { why: "x" } } });
  is([list, ["promises", "1"], ["team", "Not kept"], ["check", "Report not kept"]], "promises", { rows: rows(1), work: { source: "kept", division: { state: "not-kept" }, reportsNotKept: 2, review: progress({ state: "older", report: { state: "not-kept" } }) } });
  // A part deleted while the draft stands: its head says so and there is nothing to open.
  const bare = (w: Partial<SpecWork>, m?: SpecMark) => seen({ work: w, mark: m }).sections.filter(s => s.key === "team" || s.key === "check").map(s => [s.meta, !!s.bare]);
  assert.deepEqual(bare({ was: { division: true, reports: 2, check: true } }), [["Not kept", true], ["Not kept", true]]);
  // A report with nothing in it yet isn't counted as one; its worker still has a line to open.
  const heads = (...empty: boolean[]) => seen({ rows: rows(1), work: { reports: empty.map((e, i) => ({ key: `r${i}`, name: `r${i}`, promises: [], ...(e && { empty: true as const }) })) } }).sections.find(x => x.key === "team");
  assert.deepEqual([heads(true, false)?.meta, heads(true)?.meta, heads(true)?.bare], ["1 report", "", undefined]);
  assert.deepEqual(bare({ review: progress({ state: "unreadable" }) }), [["The review record can't be read.", true]]);
  assert.deepEqual(bare({ review: progress({ state: "unreadable" }) }, mark("a real phone")), [["The review record can't be read.", false]], "what wasn't checked stands under it");
});

test("the bar: while a review that has begun isn't finished, also once new work took the mark back; none while the mark stands or once it landed; with the very numbers beside it", () => {
  const bar = (at: At) => { const s = seen(at).sections.find(x => x.key === "check")!; return [s.bar && `${s.bar.done} of ${s.bar.of} reviewed`, s.meta]; };
  assert.deepEqual(bar({ work: { review: owed } }), [undefined, "None on record yet"]);
  for (const review of [progress(), progress({ state: "owed", again: 2 }), progress({ done: 0 })]) { const [shown, beside] = bar({ work: { review } }); assert.ok(shown && shown === beside, JSON.stringify(review)); }
  assert.deepEqual(bar({ work: { review: reviewed(2) } }), [undefined, "Reviewed · 2 promises match the code"]);
  const back = (over: At) => bar({ ...over, work: { ...over.work, review: progress({ state: "owed", again: 1 }) } }), NEWER: At = { mark: mark(), ctx: { newer: true } };
  for (const over of [{ mark: mark() }, LANDED, { ...LANDED, ...NEWER, ctx: { ...LANDED.ctx, newer: true } }, { work: LANDED.work, ...NEWER }]) assert.deepEqual(back(over), [undefined, "8 of 12 reviewed"]);
  assert.deepEqual(back(NEWER), ["8 of 12 reviewed", "8 of 12 reviewed"]);
  assert.equal(bar({ ...NEWER, work: { review: reviewed(2) } })[0], undefined, "nothing is owed");
  for (const state of ["older", "unreadable"] as const) assert.equal(bar({ work: { review: progress({ state }) } })[0], undefined);
});

test("the end check's step stays ticked once every result was there, however many a fix has put out of date since", () => {
  const step = (review: SpecReviewProgress) => { const s = stepIn(seen({ work: { review } }), "check")!; return [s.state, s.fact]; };
  assert.deepEqual(step(progress({ state: "owed", again: 1, done: 11, once: true })), ["done", "11 of 12 reviewed · 1 to review again"]);
  assert.deepEqual(step(progress({ state: "owed", again: 1 })), ["todo", "8 of 12 reviewed · 1 to review again"]);
});

test("End review off: no check and no differences unless one is on record", () => {
  const ctx = { endReview: "off" } as const, keys = (w: Partial<SpecWork>) => { const v = seen({ rows: rows(2), ctx, work: w }); return [[...v.steps, ...v.optional].map(s => s.key), v.sections.map(s => s.key)].flat().filter(k => k === "check" || k === "differences" || k === "fixes").concat(v.reviewOff ? ["off" as never] : []); };
  assert.deepEqual(keys({}), ["off"]);
  assert.deepEqual(keys({ review: reviewed(2) }), ["check", "check"]);
  assert.deepEqual(keys({ differing: card(d(1)), steps: { differences: false, fixes: false, first: false } }), ["differences", "fixes", "differences"]);
  assert.deepEqual(keys({ was: { check: true } }), ["check", "check"]);
  assert.equal(seen({}).reviewOff, false);
});

test("the optional block shows while something put to the user has no answer and its work hasn't landed, marked done or not; never beside the line on what was left", () => {
  const blocks = (over: Partial<SessionSpecGroup>, more = {}) => { const g = group(rows(1), over); return optionalBlocks(view([g], more), specPage([g])); };
  const closed = (phase: "done" | "dropped") => ({ ...card(d(1)), cards: [{ card: "al_2", phase }] });
  const lists = [card(d(1), d(2)), card(d(1, "waiting"), d(2)), card(d(1), d(8, "dropped"), d(9, "found")), card(d(1, "still", { round: 2 }), d(2, "settled-accepted")), card(d(1, "settled-accepted")), card(d(1, "found")), closed("done"), closed("dropped")];
  assert.deepEqual(lists.map(c => blocks({ works: [work({ differing: c })] }).map(b => [b.title, b.answered])), [
    [["2 differences from what you agreed", undefined]], [["2 differences from what you agreed", "1 of 2 answered."]], [["1 difference from what you agreed", undefined]], [["2 differences from what you agreed", "1 of 2 answered."]], [], [], [], []]);
  assert.deepEqual([card(d(1, "asked", { stale: true })), card(d(1), d(2, "asked", { stale: true }))].map(c => blocks({ works: [work({ differing: c })] })[0]!.title), ["1 difference", "2 differences"], "wording that is out of date is from nothing that was agreed");
  for (const c of lists) for (const m of [undefined, mark()]) for (const isLanded of [undefined, PLACE]) {
    const w = work({ differing: c, landed: isLanded }), g = group(rows(1), { works: [w], mark: m });
    assert.ok(!(optionalBlocks(view([g]), specPage([g])).length && workView(w, g.rows, { group: g }).left), JSON.stringify(c));
  }
  const [first] = blocks({ works: [work({ differing: lists[0] })] }), [off] = blocks({ works: [work({ differing: reply(d(1), d(2, "waiting")) })] }, { align: "off" });
  assert.deepEqual([first!.button, first!.jump, first!.body], ["Review in Chat", { rowId: "card" }, "Answer them, tell the chat to go ahead, or land as it is. What you leave stays on record as open, never as accepted."]);
  assert.deepEqual([off!.title, off!.answered, off!.button, off!.jump, off!.body], ["2 differences from what you agreed", "1 of 2 answered.", "Open the Reply", { rowId: "said" }, "Answer in the chat, tell it to go ahead, or land as it is. What you leave stays on record as open, never as accepted."]);
  assert.equal(blocks({ works: [work({ differing: { ...reply(d(1)), jump: undefined } })] })[0]!.button, undefined, "no such reply on screen: no button");
  // A card whose list was never saved still shows, and so does one whose block can't be told, until its own work lands.
  assert.equal(blocks({ works: [work({ agreed: { state: "none" }, differing: lists[0] })] }).length, 1);
  const loose = (isLanded: boolean, of?: string) => blocks({ works: [work({ ...(isLanded && { landed: PLACE }) })] }, { loose: [{ ...lists[0]!, ...(of && { work: of }) }] }).length;
  assert.deepEqual([loose(false, "w1"), loose(true, "w1"), loose(true, "w2"), loose(true)], [1, 0, 1, 1]);
});

test("once landed a quiet line says how many are not answered, only while an answer is taken", () => {
  const left = (differing: SpecWork["differing"], isLanded = true) => notAnswered(work({ differing, ...(isLanded && { landed: PLACE }) }));
  const way = { button: "Review in Chat", jump: { rowId: "card" } };
  assert.deepEqual(left(card(d(1, "waiting"), d(2, "left"), d(3, "left"))), { text: "2 not answered. You can still answer them.", ...way });
  assert.deepEqual(left(card(d(1, "left"))), { text: "1 not answered. You can still answer it.", ...way });
  assert.deepEqual(left(reply(d(1, "left"))), { text: "1 not answered. You can still answer it.", button: "Open the Reply", jump: { rowId: "said" } });
  assert.equal(left({ ...card(d(1, "left")), cards: [{ card: "al_2", phase: "done" }] }), undefined);
  assert.equal(left(card(d(1)), false), undefined, "until then the optional block does");
  assert.equal(left(card(d(1, "settled-accepted"), d(2, "dropped"), d(3, "found"))), undefined);
});

test("open and not answered are two counts: whatever is not settled, and what was put with no answer", () => {
  const differing = card(d(1, "left"), d(2, "accepted"), d(3, "changing"), d(4, "found"), d(5, "dropped"), d(6, "elsewhere"), d(7, "settled-accepted"), d(8, "settled-before"), d(9, "not-known"));
  const v = seen({ rows: rows(2, landed), ctx: LANDED.ctx, work: withLanding({ differing, steps: { differences: false, fixes: false, first: false } }) });
  assert.match(v.sentence, /6 differences from what you agreed are still open/);
  assert.deepEqual([v.sections[0]!.meta, stepIn(v, "differences")!.fact, v.left!.text], ["6 open", "1 left open", "1 not answered. You can still answer it."]);
  // A question from before differences had an identity can be answered and is never open; one found by mistake is neither.
  const steps = { differences: false, fixes: false, first: false }, old = seen({ mark: mark(), work: { differing: card(d(1, "asked", { older: true }), d(2, "settled-mistake")), review: reviewed(2, 0, 0, { all: true }), steps } });
  assert.deepEqual([old.sentence, old.sections[0]!.meta, stepIn(old, "differences")!.fact], ["Reviewed.", "0 of 1 answered", "1 not answered"]);
  assert.equal(seen({ work: { differing: card(d(1, "settled-mistake"), d(2, "settled-before")), review: reviewed(2) } }).sections[0]!.meta, "1 fixed before you were asked · 1 found by mistake");
});

test("a difference's state in words, every row of the table, the answer the card's own", () => {
  const says = (state: SpecDifferenceState, over: Partial<SpecDifferenceEntry> = {}, rounds: ReturnType<typeof words>["rounds"] = [{ n: 1, answer: { text: "Hold it, please", option: "Accept as built", from: "card" } }], more = {}) => differenceState(d(1, state, over), words("d1", { rounds, ...more }));
  assert.deepEqual([says("found"), says("asked"), says("left"), says("waiting"), says("accepted"), says("to-change"), says("changing"), says("changing", { worker: "List builder" }), says("changed"), says("still", { round: 2 }), says("settled-accepted"), says("settled-changed"),
    says("settled-before"), says("dropped", {}, undefined, { dropped: "Fixed before you saw it" }), says("dropped", {}, undefined, { dropped: "" }), says("elsewhere"), says("not-known")], [
    "Found, not put to you yet", "Not answered", "Left open", "Answered: Accept as built · waiting for your go-ahead", "Accepted, not on the promise yet", "To be changed", "Being changed", "Being changed · List builder", "Changed, not reviewed again yet",
    "Reviewed again: it still differs · round 2", "Accepted. On the promise's record.", "Changed and reviewed again", "Fixed before you were asked", "Dropped: Fixed before you saw it", "Dropped", "Open, details not on this computer",
    "Answered: Accept as built · It isn't known whether this was applied."]);
  const mistaken = { at: "2026-12-30T16:40:00Z", settled: true, mistaken: true as const };
  assert.deepEqual([{ reviewer: "Reviewer 2", why: "It was the test's own item" }, {}].map(x => says("settled-mistake", {}, [{ n: 1, reviewed: { ...mistaken, ...x } }])), ["Found by mistake: It was the test's own item · Reviewer 2", "Found by mistake"]);
  assert.equal(says("waiting", {}, [{ n: 1, answer: { text: "Only on phones", from: "reply" } }]), "Answered: Only on phones · waiting for your go-ahead");
  assert.equal(differenceState(d(1, "waiting")), "Answered, waiting for your go-ahead", "its words aren't read yet");
});

test("one that later work settled says that this hasn't landed, whichever way it was settled; what it differs from stands before where it is kept", () => {
  const says = (state: SpecDifferenceState, rounds?: Parameters<typeof words>[1]) => differenceState(d(1, state, { unlanded: true }), rounds && words("d1", rounds));
  assert.deepEqual([says("settled-accepted"), says("settled-changed"), says("settled-before"), says("settled-mistake", { rounds: [{ n: 1, reviewed: { at: "x", settled: true, mistaken: true, why: "It is there", reviewer: "Rita" } }] })],
    ["Accepted, not landed yet", "Changed and reviewed again, not landed yet", "Fixed before you were asked, not landed yet", "Found by mistake: It is there · Rita · not landed yet"]);
  const place = (over: Partial<SpecDifferenceEntry>) => differencePlace(d(1, "asked", over), id => (id === "§pantry.alerts/d1" ? "One alert an hour" : undefined));
  assert.deepEqual([place({}), place({ line: "A3" }), place({ line: "A3", id: "§pantry/alerts" }), place({ line: "A3", id: undefined }), place({ id: undefined }), place({ id: undefined, older: true })],
    ["One alert an hour", "A3 of your agreed list · One alert an hour", "A3 of your agreed list · §pantry/alerts", "A3 of your agreed list", "The whole journey", ""]);
});

test("every round stays, each with its answer, its fix and the review after it, and the names that can be told", () => {
  const at = (t: string) => t.slice(11, 16), first = { n: 1, answer: { text: "Change it", from: "card" as const }, fixed: { at: "2026-12-30T16:20:00Z", worker: "List builder" }, reviewed: { at: "2026-12-30T16:40:00Z", reviewer: "Reviewer 2", settled: false, found: "It still groups them at night." } };
  assert.deepEqual(roundsOf(words("d1", { rounds: [first, { n: 2 }] }), at), [
    { n: 1, lines: ["Answered: Change it", "Fixed 16:20 · List builder; reviewed again 16:40 · Reviewer 2", "It still groups them at night."] }, { n: 2, lines: [] }]);
  assert.deepEqual((["still", "waiting", undefined] as const).map(state => roundsOf(words("d1", { rounds: [first, { n: 2 }] }), at, state)[1]!.lines), [["Not answered"], ["Answered, waiting for your go-ahead"], []], "a round that waits says for what");
  assert.deepEqual(roundsOf(words("d1"), at), [], "one round with nothing said of it yet");
  assert.deepEqual(roundsOf(words("d1", { rounds: [{ n: 1, answer: { text: "Yes, fine", option: "Accept as built", from: "reply" } }] }), at)[0]!.lines, ["Answered: Accept as built, as the chat recorded it"]);
  assert.deepEqual(roundsOf(words("d1", { rounds: [{ n: 1, fixed: { at: first.fixed.at } }] }), at)[0]!.lines, ["Fixed 16:20"]);
  assert.deepEqual(roundsOf(words("d1", { rounds: [{ n: 1, reviewed: { at: first.reviewed.at, settled: true } }] }), at)[0]!.lines, ["Reviewed again 16:40"], "nobody recorded the fix");
});

test("the end check opened: a line for the results, each group, the agreed lines that don't match, the links and the journey", () => {
  const review = progress({ again: 2, promises: { matches: 3, differs: 1, unchecked: 1 }, links: { done: 4, of: 9 },
    groups: [{ n: 1, promises: 7, reviewed: 7, reviewers: [{ name: "Reviewer 1", state: "between" }] }, { n: 3, promises: 9, reviewed: 2, area: "shop", tooLarge: "it holds the whole checkout", reviewers: [{ name: "Reviewer 2", state: "running" }] },
      { n: 4, promises: 1, reviewed: 0, area: "shop", waits: true, reviewers: [] }, { n: 5, promises: 2, reviewed: 1, area: "shop", waits: true, reviewers: [{ name: "Reviewer 2", state: "running" }, { name: "Reviewer 4", state: "ended" }] }],
    lines: { done: 3, of: 5, open: [{ line: "A3", key: "l3", state: "differs" }, { line: "A5", key: "l5", state: "never" }, { line: "A6", key: "l6", state: "again" }, { line: "A7", key: "l7", state: "unchecked" }] } });
  assert.deepEqual(checkLines(review).map(l => l.text), ["3 promises match the code · 1 differs · 1 couldn't be checked · 2 to review again", "Group 1 · 7 promises · 7 reviewed · Reviewer 1 · between turns",
    "Group 3 · 9 promises · 2 reviewed · Reviewer 2 · running · Large area, 2 reviewers · Flagged as too large: it holds the whole checkout", "Group 4 · 1 promise · 0 reviewed · waiting for a reviewer · Large area, 2 reviewers",
    "Group 5 · 2 promises · 1 reviewed · Reviewer 2 · running · Reviewer 4 · ended · waiting for a reviewer · Large area, 2 reviewers",
    "3 of 5 agreed lines reviewed", "A3: Differs", "A5: Not reviewed yet", "A6: To review again", "A7: Couldn't check", "4 of 9 links between groups checked", "The whole journey: Not reviewed yet"]);
  // One reviewer alone: one line and no groups.
  assert.deepEqual(checkLines({ ...reviewed(2), reviewer: { name: "Reviewer 1", state: "ended" } }).map(l => [l.part, l.text, l.subject]), [["results", "2 promises match the code", undefined], ["group", "Reviewer 1 · ended", undefined], ["lines", "5 of 5 agreed lines reviewed", undefined], ["journey", "The whole journey: Matches", "journey"]]);
  assert.equal(checkLines(progress({ journey: { state: "again", key: "journey" } })).at(-1)!.text, "The whole journey: To review again");
  assert.deepEqual([checkLines(owed), checkLines(progress({ state: "unreadable" })), checkLines(progress({ state: "older" }))], [[], [], []], "nothing begun, or nothing to count");
});

test("a sign-off in words: who, for whom, which wording, what was tried; an older one says what isn't known", () => {
  assert.deepEqual(signOffWords(signOff({ tried: [{ how: "test", what: "alerts.test.ts" }, { how: "ran", what: "two alerts in one hour" }, { how: "read", what: "src/alerts.ts" }] })),
    { who: "Reviewer 1 · Review team", verdict: "Matches", wording: "Read as it is now", tried: ["Ran a test: alerts.test.ts", "Ran it: two alerts in one hour", "Read the code: src/alerts.ts"] });
  assert.deepEqual(signOffWords(signOff({ as: "worker", reviewer: undefined, verdict: "unchecked", words: "earlier", why: "the phone isn't here", counts: false, tried: [] })),
    { who: "Another worker", verdict: "Couldn't check", wording: "Read an earlier wording", tried: [], why: "Couldn't be checked: the phone isn't here", notCounted: "Doesn't count for the done mark." });
  assert.deepEqual([signOffWords(signOff({ as: "reviewer" })).who, signOffWords(signOff({ as: "chat", reviewer: undefined })).who], ["Reviewer 1 · The reviewer", "This chat itself"]);
  assert.deepEqual(signOffWords(signOff({ as: "chat", reviewer: undefined, words: undefined, tried: undefined, older: "stale", verdict: "differs" })).tried, ["What was tried, and which wording was read, weren't recorded."]);
});

test("a row's words: who has it, what they recorded with their name, the least far first; a part never reads as met; a review speaks for itself once there is one", () => {
  const facts = (over: Partial<SpecDraftStatus>) => rowFacts(row(over), id => (id === "§pantry.alerts/quiet" ? "Quiet nights" : undefined)).map(f => f.text), who = { report: "a", name: "Ada", met: "yes" as const };
  assert.deepEqual(facts({}), []);
  assert.deepEqual([facts({ first: "same" }), facts({ first: "unknown" })], [[], []]);
  assert.deepEqual(facts({ results: [{ name: "Ada", said: "met" }], reports: [who] }), ["Ada", "Met (Ada)"]);
  assert.deepEqual(facts({ results: [{ name: "Ada", said: "met", part: "the page" }] }), ["Ada", "Part met (Ada)"]);
  assert.deepEqual(facts({ results: [{ name: "Ada", said: "met", part: "the page" }, { name: "Ben", said: "met", part: "the server" }] }), ["Ada, Ben", "Part met (Ada)", "Part met (Ben)"], "parts never add up to met");
  assert.deepEqual(facts({ results: [{ name: "Ada", said: "met" }, { name: "Ben", said: "partly" }, { name: "Cy", said: "not-met" }, { name: "Dee", said: "stopped", on: "A3" }] }),
    ["Ada, Ben and 2 more", "Stopped, asks about A3 (Dee)", "Not met (Cy)", "Met in part (Ben)", "Met (Ada)"]);
  assert.deepEqual(facts({ results: [{ name: "Dee", said: "stopped", on: "§pantry.alerts/quiet" }] })[1], "Stopped, asks about Quiet nights (Dee)");
  assert.deepEqual(facts({ reports: [who] }), ["Ada", "No result recorded"]);
  for (const review of ["matches", "differs", "unchecked", "words", "code"] as const) assert.deepEqual(facts({ review, results: [{ name: "Ada", said: "met" }], reports: [who] }), ["Ada"], review);
  const gone: Partial<SpecDraftStatus> = { status: "unavailable", results: [{ name: "Ada", said: "met" }] };
  assert.deepEqual([facts({ ...gone, reviewed: true }), facts(gone)], [["Ada"], ["Ada", "Met (Ada)"]], "its worktree gone: a builder's word comes back only where nobody reviewed it");
  assert.deepEqual(resultsOf({ results: [{ name: "Ada", said: "met" }, { name: "Ben", said: "partly" }] }).map(r => resultWords(r, () => undefined)), ["Met in part (Ben)", "Met (Ada)"], "the opened row still has them");
  assert.deepEqual(facts({ nobody: true, first: "reworded" }), ["Nobody can take it", "Reworded since first written"]);
  assert.deepEqual(facts({ nobody: true, ...landed }), ["Nobody can take it"], "until the question is ended, a landing or not");
  assert.deepEqual([facts({ first: "added" }), facts({ first: "removed" })], [["Added after the first wording"], ["Removed since first written"]]);
  const heard = row({ results: [{ name: "Ada", said: "met" }] });
  assert.match(rowName(heard, rowFacts(heard).map(f => f.text)), /, Needs checking, Ada, Met \(Ada\)$/);
});

test("a worktree with several listed drafts keeps each one's rows and reviews apart; without a list nothing is added", () => {
  const a = row(), b = row({ draft: "other" }), loose = row({ draft: "old" }), works = [work({ review: reviewed(1, 0, 0, { all: true }) }), work({ key: "w2", draft: "other", review: progress() })];
  const g = group([a, b, loose], { works, mark: mark() }), block = specPage([g]).blocks.get("g")!;
  assert.deepEqual(block.listed.map(p => p.rows), [[a], [b]]);
  assert.deepEqual(block.rest, [loose]);
  assert.deepEqual(works.map(w => workView(w, [], { group: g }).sentence), ["Reviewed: everything matches what you agreed.", "8 of 12 reviewed."]);
  assert.deepEqual(specPage([group([a, b, loose], { works: [work()] })]).blocks.get("g")!.listed.map(p => p.rows.length), [3], "one list speaks for the whole block");
  const plain = specPage([group([a], { works: [work({ agreed: { state: "none" } })] })]).blocks.get("g")!;
  assert.deepEqual([plain.listed, plain.unlisted, plain.rest], [[], [], [a]]);
  assert.equal(specPage([group([a], { works: [work({ agreed: { state: "none" }, differing: card(d(1)) })] })]).blocks.get("g")!.unlisted.length, 1);
  assert.equal(specPage([group([], { works: [work()] })]).blocks.size, 1);
  assert.equal(specPage([group([])]).blocks.size, 0);
});

test("Needs you: a stopped worker with its question, a waiting line, a promise nobody can take", () => {
  const need = (over: Partial<SpecNeed>): SpecNeed => ({ key: "n", kind: "stopped", ...over });
  assert.deepEqual([need({ worker: "Worker 2", line: "A3", text: "May it wait until 8?" }), need({ name: "Alerts builder", worker: "Worker 1", id: "§a/b", title: "A quiet night" }), need({ kind: "waiting", text: "Which hour?" }), need({ kind: "nobody", id: "§a/b", title: "A quiet night", text: "No phone here" })]
    .map(n => [needTitle(n), needLine(n), needsAnswer(n)]), [
    ["Worker 2 stopped on A3", "May it wait until 8?\nThat part waits for your answer.", false],
    ["Alerts builder stopped on A quiet night", "That part waits for your answer.", false],
    ["What you agreed has a line waiting for you", "Which hour?", true],
    ["Nobody can take A quiet night", "No phone here", true],
  ]);
  const page = specPage([group([], { works: [work()] })]);
  assert.equal(needBranch(need({ work: "w1" }), page), "feat/alerts");
  assert.equal(needBranch(need({ line: "A3" }), page), undefined);
});

test("the live line, a worker's line, and why something can't be shown", () => {
  assert.deepEqual([liveLine(false, 0), liveLine(true, 0), liveLine(false, 1), liveLine(true, 3)], ["", "The chat is working now", "1 worker running", "The chat is working now · 3 workers running"]);
  const worker = (name: string, status: string) => ({ name, status }) as Parameters<typeof liveNamed>[0][number];
  assert.equal(liveNamed([worker("a", "running"), worker("a", "done"), worker("b", "running")], "a")?.status, "running");
  assert.equal(liveNamed([worker("a", "running"), worker("a", "waiting")], "a"), undefined, "nobody can say whose it is");
  assert.deepEqual([{ promises: 4, met: 3 }, { promises: 4, met: 0 }, { promises: 1, met: 1 }, { promises: 1, met: 0 }, { promises: 3 }, { promises: 0 }].map(t => teamLine({ name: "Ada", ...t })),
    ["4 promises · 3 met", "4 promises · 0 met", "1 promise · met", "1 promise", "3 promises · No result recorded", "No result recorded"]);
  assert.deepEqual([moreReportsLine(1), moreReportsLine(11)], ["1 more report isn't shown.", "11 more reports aren't shown."]);
  assert.deepEqual([notKeptLine(1), notKeptLine(12)], ["1 more promise wasn't kept.", "12 more promises weren't kept."]);
  assert.deepEqual([unreadLine({ why: "it is a link" }), unreadLine({ why: "300 KB", tooLong: true })], ["Can't be read: it is a link", "This is too long to show here."]);
});

test("the agreed list keeps every word: only the number and a citation in the usual form move to their own places", () => {
  const cut = (text: string) => { const { cite, words } = lineParts(text); return [cite, words]; };
  assert.deepEqual(cut('- A1. You said (ab12cd34): the export "keeps its notes".'), ["You said · ab12cd34", 'the export "keeps its notes".']);
  assert.deepEqual(cut("- A3. You accepted (ef56ab78, \"the short one (all of it): yes\",\n  to q1 of al_1): one file a month."), ['You accepted · ef56ab78, "the short one (all of it): yes", to q1 of al_1', "one file a month."]);
  assert.deepEqual(cut("- A3. You accepted (`ef56ab78`, `90ab12cd`): x"), ["You accepted · ef56ab78, 90ab12cd", "x"]);
  assert.deepEqual(cut("- ~~A9. You accepted (90ab12cd): the CSV first.~~ (replaced 2026-12-30 by A10)"), ["You accepted · 90ab12cd", "~~the CSV first.~~ (replaced 2026-12-30 by A10)"]);
  assert.deepEqual(cut("- ~~A4~~ ~~You said (90ab12cd): x~~"), ["You said · 90ab12cd", "~~x~~"]);
  // Bold or struck, wherever the mark closes: no word goes and no mark is left over.
  const boat = ["You said · ab12cd34", "boat"];
  for (const text of ["- **A2.** You said (ab12cd34): boat", "- **A2**. You said (ab12cd34): boat", "- **A2:** You said (ab12cd34): boat", "- **A2. You said** (ab12cd34): boat", "- **A2. You said (ab12cd34):** boat",
    "- **A2. You said (ab12cd34)**: boat", "- **A2.** **You said (ab12cd34):** boat", "- __A2.__ You said (ab12cd34): boat"]) assert.deepEqual(cut(text), boat, text);
  for (const text of ["- **A2.** two boats", "- **A2:** two boats", "- __A2.__ two boats", "- ~~A2.~~ two boats", "- **A2** two boats", "- A2) two boats"]) assert.deepEqual(cut(text), [undefined, "two boats"], text);
  assert.deepEqual(cut("- **A2. two boats**"), [undefined, "**two boats**"]);
  assert.deepEqual(cut("- ~~A4. You said (ab12cd34): ~~gone~~ boat~~ (replaced by A9)"), ["You said · ab12cd34", "~~gone boat~~ (replaced by A9)"]);
  assert.deepEqual(cut("- **A4. You said (ab12cd34): **gone** boat"), ["You said · ab12cd34", "**gone** boat"]);
  assert.deepEqual(cut("- ~~**A4. You said (ab12cd34):** boat~~"), ["You said · ab12cd34", "~~boat~~"]);
  assert.deepEqual(cut("- A4. ~~gone~~ boat"), [undefined, "~~gone~~ boat"]);
  assert.deepEqual(cut("- A4... and more"), [undefined, "... and more"]);
  // Any other form stays as it is, but for its number.
  for (const words of ["One a day.", "You said: x", "You said (twice): x", "You said (90ab12cd) that x", 'You said (90ab12cd, "open): x', "You said (90ab12cd (late)): x", "~~You said: x~~", "stays, A13 goes"]) {
    assert.deepEqual(cut(`- A12. ${words}`), [undefined, words]);
  }
  assert.deepEqual(cut("1. **A2** One a day."), [undefined, "One a day."]);
  const line = (id: string, over = {}): SpecAgreedBlock => ({ kind: "line", id, text: `- ${id}. x`, replaced: false, ...over });
  assert.deepEqual([line("A1", { said: "said", text: "- A1. You said (90ab12cd): x" }), line("A2", { text: "- ~~A2. You accepted (90ab12cd): x~~", replaced: true }), line("A3", { said: "said", text: "- A3. You said: x" })].map(b => saidLine(b as never)),
    ["You said · 90ab12cd", "You accepted · 90ab12cd · Replaced", ""]);
  // The list's own heading isn't said twice; one that says anything else stays, and so does what is under it.
  const texts = (...all: string[]) => agreedParts(all.map(text => ({ kind: "text", text }))).flatMap(p => p.blocks.map(b => "text" in b && b.text));
  assert.deepEqual(texts("# What you agreed", "## **What you agreed**:\n\nIn short.", "# The agreed list", "Agreed list, first draft", "# What you agreed on Monday", "What you agreed is below."), ["In short.", "Agreed list, first draft", "# What you agreed on Monday", "What you agreed is below."]);
  const chat = (here: boolean): SpecAgreedBlock => ({ kind: "chat", here });
  assert.deepEqual(agreedParts([chat(true), line("A1")]).map(p => p.head), [undefined], "one chat's list needs no head");
  assert.deepEqual(agreedParts([line("A0"), chat(true), line("A1"), chat(true), line("A2"), chat(false), line("A3")]).map(p => [p.head, p.blocks.length]), [[undefined, 1], ["From this chat", 2], ["From another chat", 1]]);
});

test("from the file to the page: a line shows whole whatever its quote or code holds, and the lines after it keep their numbers and Show Reply", () => {
  const chat = "0a1b2c3d-1111-2222-3333-444455556666", header = `Replies are message ids in chat ${chat}.`;
  const branch = [{ kind: "user", id: "a1b2c3d4", blocks: [] }, { kind: "user", id: "b2c3d4e5", blocks: [] }] as unknown as Parameters<typeof agreedBlocks>[2];
  /** Each part as it is drawn: what it is, and its words, one space between them and no list or code marks. */
  const drawn = (lines: string) => agreedParts(agreedBlocks(`${header}\n\n${lines}`, chat, branch)).flatMap(p => p.blocks.map(b => {
    const text = b.kind === "line" ? lineParts(b.text).words : "body" in b ? b.body : b.text;
    const words = asWritten(text ?? "", { headings: b.kind !== "line", unclosed: false }).map(x => x.runs.map(r => r.text).join("")).join(" ").replace(/\s+/g, " ");
    return b.kind === "line" ? [b.id, saidLine(b), words, !!b.jump] : [b.kind, words];
  }));
  const NEXT = ["A2", "You accepted · b2c3d4e5", "next.", true];
  const is = (after: string, words: string, cite = "You said · a1b2c3d4") =>
    assert.deepEqual(drawn(`- A1. You said (a1b2c3d4${after}\n- A2. You accepted (b2c3d4e5): next.`), [["A1", cite, words, true], NEXT], after);
  is('): "the message ids in chat pantry look odd".', '"the message ids in chat pantry look odd".');
  is('): "it\nneeds you to look\nand left to us is fine".', '"it needs you to look and left to us is fine".');
  is('): "first\nLeft to us: nothing\nadded 2026-01-02 by hand".', '"first Left to us: nothing added 2026-01-02 by hand".');
  is('): "first\n- A2. not a line\n# not a head\nend".', '"first A2. not a line # not a head end".');
  is('): "first\n\nNeeds you: that".', '"first Needs you: that".');
  is(', "go (now)\nneeds you", to q1 of al_1): words.', "words.", 'You said · a1b2c3d4, "go (now) needs you", to q1 of al_1');
  is("): “it\nneeds you now”.", "“it needs you now”.");
  is('): "x\n# What you agreed\ny".', '"x # What you agreed y".');
  is("): see\n```\nReplies are message ids in chat pantry1.\nNeeds you: x\n- A9. no\n```", "see Replies are message ids in chat pantry1. Needs you: x - A9. no");
  // A quote nobody closed is no quote: it hides nothing of the list, and the list's own parts are still its parts.
  is('): "never closed.', '"never closed.');
  is("): see\n```\nnever closed", "see ``` never closed");
  assert.deepEqual(drawn('- A1. You said (a1b2c3d4): "x".\n\nNeeds you: the "red" one?'), [["A1", "You said · a1b2c3d4", '"x".', true], ["needs", 'the "red" one?']]);
});

test("a report's part on one promise is that promise's own, up to the next one", () => {
  const text = "# Report: Alerts builder\n\n## §a/quiet — Nights\n**Met:** yes\n### More\nKept.\n\n## §a/quiet-hours\n**Met:** no\n";
  assert.equal(reportOn(text, "§a/quiet"), "**Met:** yes\n### More\nKept.");
  assert.equal(reportOn(text, "§a/quiet-hours"), "**Met:** no");
  assert.equal(reportOn(text, "§a/qui"), undefined);
  // A comment in a code block ends nothing, and a promise reported twice shows both.
  const twice = "## §a/b\n**Met**: yes\n```sh\n# install first\n```\n~~~\n## §a/c\n~~~\nSo far.\n\n## §a/c\nOther.\n\n## §a/b\n**Met**: no, it broke\n";
  assert.equal(reportOn(twice, "§a/b"), "**Met**: yes\n```sh\n# install first\n```\n~~~\n## §a/c\n~~~\nSo far.\n\n**Met**: no, it broke");
  for (const heading of ["`§a/b`", "**§a/b**", "§a/b.", "§a/c and §a/b — Both"]) assert.equal(reportOn(`## ${heading}\nMet: yes`, "§a/b"), "Met: yes", heading);
});
