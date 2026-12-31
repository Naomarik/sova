import { test } from "node:test";
import assert from "node:assert/strict";
import type { SessionWorktreeInfo } from "../../shared/protocol";
import type { SessionSpecGroup, SessionSpecRow, SessionSpecView, SpecAgreedBlock, SpecDifference, SpecDifferences, SpecDraftStatus, SpecEarlier, SpecMark, SpecNeed, SpecWas, SpecWork } from "../../shared/session-spec";
import { needBranch, agreedParts, changeLines, differenceState, draftLanding, earlierViews, landingOf, lineParts, newerWork, notAnswered, liveLine, liveNamed, notKeptLine, optionalBlocks, reportLine, reportOn, rowFacts, saidLine, type SectionKey, type StepKey, type StepsView, unreadLine, type WorkContext, type WorkView, workView, writtenAgain } from "./spec-work";
import { agreedBlocks } from "../../server/session-spec-work";
import { asWritten } from "./spec-prose";
import { type DifferKey, leadDraft, needLine, needsAnswer, needTitle, pageRows, rowName, specPage } from "./session-spec";

const DRAFT = "alerts";
let made = 0;
const row = (over: Partial<SpecDraftStatus> = {}, key = `r${++made}`): SessionSpecRow => ({ key, id: `§pantry.alerts/${key}`, title: `Promise ${key}`,
  drafts: [{ draft: DRAFT, change: "added", status: "pending", landing: "unknown", check: "never", ...over }] });
const rows = (n: number, over: Partial<SpecDraftStatus> = {}) => Array.from({ length: n }, () => row(over));
const landed = { landing: "landed" } as const, current = { check: "current", outcome: "updated" } as const;
const says = (met: "yes" | "said", name = "Alerts builder") => ({ reports: [{ report: name, name, met }] });

const q = (n: number, state: SpecDifference["state"] = "open", over: Partial<SpecDifference> = {}): SpecDifference => ({ q: `q${n}`, id: `§pantry.alerts/d${n}`, state, ...over });
const notApplied = (x: SpecDifference) => x.state === "answered" && !!x.unsettled && !x.fix;
/** As the server counts them: answered with no change recorded, and the promise still says it isn't settled. */
const card = (...questions: SpecDifference[]): SpecDifferences => ({ card: "al_2", phase: "open", jump: { rowId: "card" }, questions,
  ...(questions.some(notApplied) && { notApplied: questions.filter(notApplied).length }) });
const work = (over: Partial<SpecWork> = {}): SpecWork => ({ key: "w1", draft: DRAFT, source: "files", agreed: { state: "ok", lines: 7, replaced: 1, at: "2026-12-30T10:00:00Z" },
  firstWording: { state: "none" }, division: { state: "none" }, reports: [], check: { state: "none" }, ...over });
const report = (over: Partial<SpecWork["reports"][number]> = {}) => ({ key: "Alerts builder", name: "Alerts builder", promises: [], ...over });
const checkedNow = { check: { state: "present", at: "2026-12-30T14:00:00Z" } } as const;
type Fix = NonNullable<SpecDifference["fix"]>;
const fix = (over: Partial<Fix> = {}): Fix => ({ step: "matches", at: "2026-12-30T17:10:00Z", ...over });
const mark = (line?: string, left?: number): SpecMark => ({ commit: "3f2a9c1", at: "2026-12-30T15:00:00Z", ...(line && { line }), ...(left !== undefined && { left }) });
const group = (list: SessionSpecRow[], over: Partial<SessionSpecGroup> = {}): SessionSpecGroup => ({ projectKey: "p", project: "Pantry", key: "g", worktree: "pantry-alerts", branch: "feat/alerts", rows: list, ...over });
const tree = { path: "/x/pantry-alerts", branch: "feat/alerts", status: "merged", exists: true, merge: { target: "main", sha: "9c41e07aa", how: "tool", at: 5 } } as unknown as SessionWorktreeInfo;

interface At { group?: Partial<SessionSpecGroup>; rows?: SessionSpecRow[]; work?: Partial<SpecWork>; mark?: SpecMark; ctx?: Partial<WorkContext> }
const seen = ({ rows: list = [], work: w = {}, mark: m, ctx, group: over }: At) => {
  const g = group(list, { ...(m && { mark: m }), ...over });
  return workView(work(w), list, { group: g, align: "on", endReview: "on", ...ctx, landing: ctx?.landing ?? landingOf(g, []) });
};
const PLACE = { target: "main", commit: "9c41e07" };
/** The branch reads landed now, and this draft's landing is on record. */
const LANDED = { landing: PLACE, landed: PLACE };

test("the sentence: one per row of the copy table, the first that holds", () => {
  const is = (expected: string, at: At) => assert.equal(seen(at).sentence, expected);
  const three = card(q(1, "answered"), q(2), q(3)), one = card(q(1)), done = card(q(1, "answered"), q(2, "answered"), q(3, "answered")), dropped = q(9, "dropped");
  // Before the done mark.
  is("What you agreed is written: 7 lines. No promise is written yet.", {});
  is("What you agreed is written: 1 line. No promise is written yet.", { work: { agreed: { state: "ok", lines: 1, replaced: 0 } } });
  is("What you agreed is written. No promise is written yet.", { work: { agreed: { state: "ok", lines: 0, replaced: 0 } } });
  is("The agreed list can't be read.", { work: { agreed: { state: "unreadable", why: "it is a link" } } });
  is("6 promises written.", { rows: rows(6) });
  is("1 promise written.", { rows: rows(1) });
  is("6 promises, 4 reported.", { rows: [...rows(4, says("said")), ...rows(2)], work: { reports: [report()] } });
  is("1 promise, reported.", { rows: rows(1, says("yes")), work: { reports: [report()] } });
  is("6 promises written.", { rows: rows(6), work: { reports: [report({ empty: true })] } });
  is("1 promise written.", { rows: rows(1), work: { reports: [report()] } });
  is("The end check has run.", { rows: rows(6), work: checkedNow });
  is("The end check has run. Any differences come in the chat's reply.", { rows: rows(6), work: checkedNow, ctx: { align: "off" } });
  is("The end check has run.", { rows: rows(6), work: checkedNow, ctx: { align: "unknown" } });
  is("Checked. 3 differences from what you agreed, 2 not answered.", { rows: rows(6), work: { ...checkedNow, differences: three } });
  is("Checked. 3 differences from what you agreed, 2 not answered.", { work: { differences: { ...three, questions: [...three.questions, dropped] } } });
  is("Checked. 3 differences from what you agreed.", { work: { differences: card(q(1), q(2), q(3), dropped) } });
  is("Checked. 1 difference from what you agreed.", { work: { differences: one } });
  is("Checked. All 3 differences are answered.", { work: { differences: done } });
  is("Checked. The difference is answered.", { work: { differences: card(q(1, "answered"), dropped) } });
  is("The end check has run.", { rows: rows(2), work: { ...checkedNow, differences: card(dropped) } });
  // Marked done.
  is("Checked; 3 differences not settled.", { rows: rows(6), mark: mark("checked; 3 differences not settled", 3), work: { ...checkedNow, differences: three } });
  is("Checked. 2 differences not settled.", { rows: rows(6), mark: mark(), work: { ...checkedNow, differences: three } });
  is("Checked. 1 difference not settled.", { rows: rows(6), mark: mark(), work: { ...checkedNow, differences: one } });
  is("Checked. No open difference on record.", { rows: rows(6), mark: mark(), work: { ...checkedNow, differences: done } });
  is("Checked. No open difference on record.", { rows: rows(6), mark: mark("the phone layout"), work: checkedNow });
  is("6 promises changed, 4 checked.", { rows: [...rows(4, current), ...rows(2)], mark: mark() });
  // Landed.
  is("Landed. The promises are official.", { rows: rows(6, landed), ctx: LANDED });
  is("Landed. The promises are official. 2 differences are not settled.", { rows: rows(6, landed), ctx: LANDED, work: { differences: three } });
  is("Landed. The promises are official. 1 difference is not settled.", { rows: rows(6, landed), ctx: LANDED, work: { differences: one } });
  const told = { unsettled: true } as const;
  is("Landed. The promises are official. 2 differences are not settled, and their promises say so.", { rows: rows(6, landed), work: { differences: card(q(1, "answered"), q(2, "open", told), q(3, "open", told)) } });
  is("Landed. The promises are official. 2 differences are not settled.", { rows: rows(6, landed), work: { differences: card(q(2, "open", told), q(3)) } });
  is("Landed. The promises are official. 1 difference is not settled, and its promise says so.", { rows: rows(6, landed), work: { differences: card(q(2, "open", told)) } });
  is("Landed. The promises are official. 3 differences are not settled.", { rows: rows(6, landed), mark: mark("checked; 3 differences not settled", 3), ctx: { align: "off" }, work: checkedNow });
  is("2 of 6 promises landed. None of the other 4 are checked.", { rows: [...rows(2, landed), ...rows(4)], ctx: LANDED });
  is("6 of 6 promises landed. 1 couldn't be read.", { rows: [...rows(6, landed), row({ change: undefined, status: "unavailable", check: "unreadable" })], ctx: LANDED });
  // Some promises may not be among the rows: "all" and "official" are never said.
  for (const left of [{ promisesUnread: { why: "x" } }, { source: "kept", promisesNotKept: 1 }] as const) {
    is("6 of 6 promises landed.", { rows: rows(6, landed), work: left });
    is("6 promises changed, 6 checked.", { rows: rows(6, current), mark: mark(), work: { ...left, source: "files" } });
    assert.equal(step({ rows: rows(2, says("yes")), work: { ...left, source: "files" } }, "built")!.state, "todo");
  }
  // Only the kept copy left.
  is("Landed. The promises are official. What you agreed is kept with this chat. 2 differences are not settled.", { rows: rows(6, landed), work: { source: "kept", differences: three } });
  is("No landing is on record. What you agreed is kept with this chat.", { rows: rows(6), mark: mark(), work: { source: "kept" } });
});

test("with only the kept copy left, no landing is denied above a row that landed: not by the sentence, nor by the steps", () => {
  const place = { target: "main", commit: "9c41e07", at: "2026-12-30T16:00:00Z" }, none = "No landing is on record. What you agreed is kept with this chat.";
  const at = (list: SessionSpecRow[], over: Partial<SessionSpecGroup> = {}, trees: SessionWorktreeInfo[] = [], works = [work({ source: "kept" })]) => {
    const w = { ...works[0]!, ...(over.landing && { landed: over.landing }) }, g = group(list, { works, ...over }), v = workView(w, list, { group: g, align: "on", endReview: "on", landing: landingOf(g, trees), landed: draftLanding(w, g, trees) }), step = v.steps.find(s => s.key === "landed")!;
    return [v.sentence, step.state, step.fact];
  };
  const some = "1 of 2 promises landed. The other isn't checked yet.";
  assert.deepEqual(at([row(landed), row()], { landing: place }), [some, "done", "main at 9c41e07"]);
  assert.equal(at([row(landed), row()])[0], some, "a landed row says it alone");
  assert.deepEqual(at([row(landed), row(landed)], { landing: place }), ["Landed. The promises are official. What you agreed is kept with this chat.", "done", "main at 9c41e07"]);
  assert.deepEqual(at([row(), row()]), [none, "todo", undefined]);
  assert.deepEqual(at([row(), row()], { landing: place }), ["2 promises changed, none checked yet.", "done", "main at 9c41e07"], "a landing without its promises is one on record");
  // The same words as a branch whose own row says it landed, and as one whose folder went with work left.
  const gone = { ...tree, status: "active", merge: undefined, exists: false, gone: "unmerged" } as SessionWorktreeInfo;
  assert.equal(at([row(landed), row()], {}, [tree])[0], some);
  assert.deepEqual(at([row(landed), row()], { landing: place, gone: true }, [gone]), [some, "done", "main at 9c41e07"]);
  // The folder is still there and its row says there is work: the branch isn't landed now, but the draft's landing stays on record.
  const working = { ...tree, status: "active", merge: undefined, readiness: { state: "in-progress", at: 0 } } as unknown as SessionWorktreeInfo;
  assert.deepEqual(at([row(landed), row()], { landing: place }, [working]), [some, "done", "main at 9c41e07"]);
});

test("with only the kept copy left and a landing history that can't be read, no landing is denied, nor is \"all\" said", () => {
  const at = (list: SessionSpecRow[], over: Partial<SessionSpecGroup> = {}) => {
    const g = group(list, { works: [work({ source: "kept" })], ...over }), v = workView(g.works![0]!, list, { group: g, align: "on", endReview: "on", landing: landingOf(g, []) }), step = v.steps.find(s => s.key === "landed")!;
    return [v.sentence, step.state, step.fact, v.now.key];
  };
  const unread = { landing: "unreadable" } as const, gone = { status: "unavailable", check: "unreadable" } as const;
  assert.deepEqual(at(rows(2, unread)), ["2 promises changed, none checked yet.", "todo", "Can't be read", "promises"]);
  assert.deepEqual(at(rows(2, { ...unread, ...gone })), ["2 promises changed, none checked yet. 2 couldn't be read.", "todo", "Can't be read", "promises"], "as the server says it once the draft is gone");
  assert.deepEqual(at(rows(2, { ...unread, ...current })), ["2 promises changed, 2 checked.", "todo", "Can't be read", "promises"]);
  assert.deepEqual(at([row(unread), row()])[0], "2 promises changed, none checked yet.", "one unread is enough");
  assert.deepEqual(at([row(landed), row(unread)])[0], "1 of 2 promises landed. The other isn't checked yet.");
  // Said for the whole block: rows of details alone never ask for a proof, and a list may have been kept before any promise.
  assert.deepEqual(at(rows(2, { change: "details" }), { landingUnread: true }), ["2 promises changed, none checked yet.", "todo", "Can't be read", "promises"]);
  assert.deepEqual(at(rows(2, current), { landingUnread: true })[0], "2 promises changed, 2 checked.", "never \"all\"");
  assert.deepEqual(at([], { landingUnread: true }), ["What you agreed is kept with this chat.", "todo", "Can't be read", "agreed"], "nor that no wording changed");
  assert.deepEqual(at([])[0], "No landing is on record. What you agreed is kept with this chat.");
});

test("the promises are official only once every changed one here landed, and nothing says all of it is met", () => {
  for (const mix of [[landed, landed], [landed, {}], [{}, {}], [landed, { landing: "unreadable" }], [landed, { ...landed, ...current, outcome: "stale" }]] as Partial<SpecDraftStatus>[][])
    for (const marked of [undefined, mark(), mark("checked; 0 differences not settled", 0)]) for (const source of ["files", "kept"] as const) for (const ctx of [{}, LANDED]) {
      const list = mix.map(m => row(m)), { sentence } = seen({ rows: list, mark: marked, ctx, work: { source, ...checkedNow } });
      assert.equal(/official/.test(sentence), mix.every(m => m === landed), `${sentence} ${JSON.stringify(mix)}`);
      assert.doesNotMatch(sentence, /\bmet\b|all of it/i);
    }
});

const stepIn = (v: WorkView, key: StepKey) => [...v.steps, ...v.optional].find(s => s.key === key);
const step = (at: At, key: StepKey) => stepIn(seen(at), key);
const told = (at: At, key: StepKey) => { const s = step(at, key); return s && [s.state, s.fact]; };
test("each step is ticked only for its own fact, with that fact and its time", () => {
  const is = (key: StepKey, expected: unknown, at: At) => assert.deepEqual(told(at, key), expected, JSON.stringify(at));
  is("agreed", ["done", "7 lines · 1 replaced"], {});
  is("agreed", ["done", "1 line"], { work: { agreed: { state: "ok", lines: 1, replaced: 0 } } });
  is("agreed", ["todo", "Can't be read"], { work: { agreed: { state: "unreadable", why: "x" } } });
  is("promises", ["todo", undefined], {});
  is("promises", ["todo", "Can't be read"], { work: { promisesUnread: { why: "x" } } });
  is("promises", ["done", "6 promises · first wording saved"], { rows: rows(6), work: { firstWording: { state: "present" } } });
  is("promises", ["done", "1 promise · first wording not kept"], { rows: rows(1), work: { firstWording: { state: "not-kept" } } });
  is("promises", ["done", "2 promises"], { rows: rows(2) });
  is("divided", undefined, {});
  is("divided", ["done", "On record"], { work: { division: { state: "present" } } });
  is("divided", ["done", "Not kept"], { work: { division: { state: "not-kept" } } });
  is("divided", ["todo", "Can't be read"], { work: { division: { state: "unreadable", why: "x" } } });
  // Built: every changed promise's reports all plainly say met; or a check, a mark or a landing.
  is("built", ["todo", undefined], { rows: rows(2) });
  is("built", ["todo", "1 of 2 promises reported"], { rows: [row(says("yes")), row()] });
  is("built", ["todo", "2 of 2 promises reported"], { rows: [row(says("yes")), row(says("said"))] });
  is("built", ["done", "2 of 2 promises reported"], { rows: rows(2, says("yes")) });
  is("built", ["todo", "2 of 2 promises reported"], { rows: rows(2, says("yes")), work: { reports: [report({ unreadable: { why: "x" } })] } });
  is("built", ["todo", "2 of 2 promises reported"], { rows: rows(2, says("yes")), work: { reportsUnread: { why: "x" } } });
  is("built", ["done", undefined], { rows: rows(2), work: checkedNow });
  is("built", ["done", undefined], { rows: rows(2), work: { source: "kept", check: { state: "not-kept" } } });
  is("built", ["done", undefined], { rows: rows(2), mark: mark() });
  is("built", ["done", undefined], { rows: rows(2, landed), ctx: LANDED });
  is("built", ["done", "Reports not kept"], { rows: rows(2, landed), ctx: LANDED, work: { source: "kept", reportsNotKept: 2 } });
  is("built", ["not-kept", "Reports not kept"], { rows: rows(2), work: { source: "kept", reportsNotKept: 2 } });
  is("check", undefined, { rows: rows(2) });
  is("check", ["todo", "None on record yet"], { work: { owed: true } });
  is("check", ["todo", undefined], { work: { check: { state: "empty" } } });
  is("check", ["done", "Report written"], { work: checkedNow });
  is("check", ["done", "Report written"], { work: { check: { state: "unreadable", why: "x", tooLong: true } } });
  is("check", ["todo", "Can't be read"], { work: { check: { state: "unreadable", why: "x" } } });
  is("check", ["done", "Report not kept"], { work: { check: { state: "not-kept" } } });
  is("marked", ["todo", undefined], {});
  is("marked", ["done", "at 3f2a9c1 · the phone layout"], { mark: mark("the phone layout") });
  is("landed", ["todo", undefined], { mark: mark() });
  is("landed", ["done", "main at 9c41e07"], { ctx: LANDED });
  assert.equal(step({ work: checkedNow }, "check")!.at, "2026-12-30T14:00:00Z");
  assert.equal(step({ mark: mark() }, "marked")!.at, "2026-12-30T15:00:00Z");
  assert.deepEqual(landingOf(group([]), [tree]), { target: "main", commit: "9c41e07", at: 5 });
  assert.equal(landingOf(group(rows(2)), []), undefined);
  // One landing's words, whole: the row's own while it has a commit, else the queue's history. Never a tick by itself.
  const kept = { target: "trunk", commit: "1a2b3c4", at: "2026-12-30T16:00:00Z" }, gone = { ...tree, status: "active", merge: undefined, exists: false, gone: "merged" } as SessionWorktreeInfo;
  assert.deepEqual(landingOf(group([], { landing: kept }), [tree]), { target: "main", commit: "9c41e07", at: 5 });
  assert.deepEqual(landingOf(group([], { landing: kept }), [gone]), kept, "the folder is gone");
  assert.deepEqual(landingOf(group(rows(2, landed), { landing: kept }), []), kept, "no row at all");
  assert.equal(landingOf(group(rows(2), { landing: kept }), []), undefined, "newer work, or landed without its promises");
  assert.equal(landingOf(group(rows(2), { landing: kept }), [{ ...gone, gone: "unmerged" } as SessionWorktreeInfo]), undefined);
  assert.deepEqual(landingOf(group([]), [gone]), { target: undefined, commit: undefined, at: undefined }, "a merge by hand has no record");
});

test("a step a saved copy says happened stays ticked, and its words say what became of the file; the block's sentence goes by none of it", () => {
  const unread = { state: "unreadable", why: "x" } as const, saved = "2026-12-30T14:00:00Z", all: SpecWas = { promises: true, firstWording: true, division: true, reports: 2, check: true, checkAt: saved };
  const is = (key: StepKey, expected: unknown, w: Partial<SpecWork>, more: Omit<At, "work"> = {}) => assert.deepEqual(told({ ...more, work: w }, key), expected, JSON.stringify([key, w]));
  is("agreed", ["done", "Can't be read"], { agreed: unread, was: {} });
  is("promises", ["done", "Can't be read"], { promisesUnread: { why: "x" }, was: all });
  is("promises", ["done", undefined], { was: all });
  is("promises", ["done", "2 promises · first wording not kept"], { was: all }, { rows: rows(2) });
  is("divided", ["done", "Not kept"], { was: all });
  is("divided", ["done", "Can't be read"], { division: unread, was: all });
  is("check", ["done", "Report not kept"], { was: all });
  is("check", ["done", "Report not kept"], { was: all, owed: true });
  is("check", ["done", "Report not kept"], { was: all, check: { state: "empty" } });
  is("check", ["done", "Can't be read"], { was: all, check: unread });
  // Another part's word proves nothing of this one.
  is("agreed", ["todo", "Can't be read"], { agreed: unread });
  is("divided", undefined, { was: { reports: 2 } });
  is("check", ["todo", "None on record yet"], { was: { division: true }, owed: true });
  // The time is the file's while it is there, else the newest a copy has; never an old one beside "Report written".
  const at = (w: Partial<SpecWork>) => step({ work: { was: all, ...w } }, "check")!.at;
  assert.deepEqual([at({}), at({ check: unread }), at({ check: { state: "not-kept" } }), at({ check: { state: "present", at: SENT } }), at({ check: { ...unread, tooLong: true } })], [saved, saved, saved, SENT, undefined]);
  // Built: once checked, marked or landed it stays; before that it goes by the reports there are, and dashed once all went.
  const were = { was: { reports: 2 } }, two = rows(2, says("yes"));
  is("built", ["done", "Reports not kept"], { was: all });
  is("built", ["done", "Reports not kept"], were, { mark: mark() });
  is("built", ["done", "Reports not kept"], were, { ctx: LANDED });
  is("built", ["not-kept", "Reports not kept"], were, { rows: rows(2) });
  is("built", ["done", "2 of 2 promises reported"], { ...were, reports: [report()] }, { rows: two });
  is("built", ["todo", "1 of 2 promises reported"], { ...were, reports: [report()] }, { rows: [two[0]!, row()] });
  assert.deepEqual([seen({ rows: rows(2), work: were }).now.name, seen({ rows: rows(2), work: { was: all } }).now.fact], ["Built", "Report not kept"]);
  // The sentence and the optional pair say what is there now.
  for (const m of [undefined, mark()]) for (const ctx of [{}, LANDED]) {
    const [now, had] = [{}, { was: all }].map(w => seen({ rows: rows(2), mark: m, ctx, work: { ...w, differences: card(q(1)) } }));
    assert.deepEqual([had!.sentence, had!.optional, had!.optionalFirst, had!.left, had!.opens], [now!.sentence, now!.optional, now!.optionalFirst, now!.left, now!.opens]);
  }
});

test("Built before any check, mark or landing, where a copy says there were reports: dashed for one that can't be read, then for one emptied or none left, else the live count", () => {
  const no = { why: "x" }, bad = report({ key: "b", unreadable: no }), long = report({ key: "b", unreadable: { ...no, tooLong: true } }), blank = report({ key: "b", empty: true, blank: true }), begun = report({ key: "b", empty: true });
  const both = rows(2, says("yes")), half = [both[0]!, row()], were = { was: { reports: 2 } };
  const is = (expected: [string, string | undefined], w: Partial<SpecWork>, list = half) => {
    const v = seen({ rows: list, work: w }), s = stepIn(v, "built")!;
    assert.deepEqual([s.state, s.fact], expected, JSON.stringify(w));
    if (s.state === "not-kept") assert.deepEqual([v.now.name, v.now.fact], ["Built", s.fact], "the closed line names it");
  };
  const dashed = (fact: string): [string, string] => ["not-kept", fact], one: [string, string] = ["todo", "1 of 2 promises reported"];
  is(dashed("Can't be read"), { ...were, reports: [report(), bad] });
  is(dashed("Can't be read"), { ...were, reports: [report(), long] });
  is(dashed("Can't be read"), { ...were, reports: [bad, blank] });
  is(dashed("Can't be read"), { ...were, reports: [bad] }, both);
  is(dashed("Can't be read"), { ...were, reportsUnread: no }, rows(2));
  is(dashed("Reports not kept"), { ...were, reports: [report(), blank] });
  is(dashed("Reports not kept"), were, rows(2));
  // The others all say met: the emptied one may have said no.
  is(dashed("Reports not kept"), { ...were, reports: [report(), blank] }, both);
  // Every report there to read is today's count, one just begun and one deleted from beside others included.
  is(["done", "2 of 2 promises reported"], { ...were, reports: [report()] }, both);
  is(["done", "2 of 2 promises reported"], { ...were, reports: [report(), begun] }, both);
  is(one, { ...were, reports: [report()] });
  is(one, { ...were, reports: [report(), begun] });
  is(one, { ...were, reports: [report()], reportsUnread: no });
  is(["done", "2 of 2 promises reported"], { reports: [report(), blank] }, both);
  // No copy says there were any: nothing is dashed.
  for (const w of [{ reports: [report(), bad] }, { reports: [report(), blank] }, { was: { division: true as const }, reports: [report(), blank] }]) is(one, w);
  is(["todo", undefined], { reportsUnread: no }, rows(2));
  // Once checked, marked or landed it is filled, with the same words under it.
  for (const more of [{ work: checkedNow }, { mark: mark() }, { ctx: LANDED }]) for (const [r, fact] of [[bad, "Can't be read"], [blank, "Reports not kept"], [begun, "1 of 2 promises reported"]] as const) {
    assert.deepEqual(told({ rows: half, ...more, work: { ...more.work, ...were, reports: [report(), r] } }, "built"), ["done", fact]);
  }
});

test("cards off: the optional block, the Differences section and the way to the reply stay while a copy says there was a report, as they stand with it", () => {
  const unread = { state: "unreadable", why: "x" } as const, reply = { rowId: "said" }, was: SpecWas = { check: true };
  const at = (w: Partial<SpecWork>, align: "on" | "off" = "off", over: Partial<SessionSpecGroup> = {}) => {
    const mine = work({ reply, ...w }), g = group(rows(2), { works: [mine], ...over }), v = workView(mine, g.rows, { group: g, align, endReview: "on", landed: draftLanding(mine, g, []) });
    return { blocks: optionalBlocks(view([g], { align }), specPage([g]), []).map(b => [b.title, b.button, b.jump]), section: v.sections.find(s => s.key === "differences")?.meta, sentence: v.sentence };
  };
  const gone: Partial<SpecWork>[] = [{ check: { state: "none" } }, { check: { state: "none" }, owed: true }, { check: { state: "empty" } }, { check: unread }];
  for (const over of [{}, { mark: mark("a real phone") }]) {
    const there = at(checkedNow, "off", over);
    assert.deepEqual([there.blocks, there.section], [[["The end check has run", "Open the Reply", reply]], ""]);
    for (const w of gone) {
      const { blocks, section, sentence } = at({ ...w, was }, "off", over), without = at(w, "off", over);
      assert.deepEqual([blocks, section], [there.blocks, there.section], JSON.stringify(w));
      assert.deepEqual([without.blocks, without.section, without.sentence], [[], undefined, sentence], "no copy, no block; the sentence is the same with one and without");
      assert.deepEqual(at({ ...w, was }, "on", over), at(w, "on", over), "cards on: nothing changes");
    }
  }
  // As with the report there: once the draft has landed the block goes and the section stays.
  for (const w of [checkedNow, ...gone.map(g => ({ ...g, was }))]) { const { blocks, section } = at({ ...w, landed: PLACE }); assert.deepEqual([blocks, section], [[], ""]); }
});

test("a part deleted while the draft stands: its section's head says so and there is nothing to open; what else there is still opens", () => {
  const sections = (at: At) => seen(at).sections.filter(s => s.key === "team" || s.key === "check").map(s => [s.meta, !!s.bare]);
  const was: SpecWas = { division: true, reports: 2, check: true };
  assert.deepEqual(sections({ work: { was, owed: true } }), [["Not kept", true], ["Report not kept", true]]);
  assert.deepEqual(sections({ work: { was, reports: [report()] } }), [["1 report", false], ["Report not kept", true]]);
  assert.deepEqual(sections({ work: { was, division: { state: "present" }, check: { state: "empty" } } }), [["Not kept", false], ["Report not kept", false]]);
  assert.deepEqual(sections({ work: { was, reportsUnread: { why: "x" } }, mark: mark("the phone layout") }), [["Not kept", false], ["Report not kept", false]], "what wasn't checked stands under it");
  assert.deepEqual(sections({ work: { was, source: "kept" } }), [["Not kept", false], ["Report not kept", false]], "gone with the draft: said inside");
  assert.deepEqual(sections({ work: { owed: true, check: { state: "none" } } }), [["None on record yet", false]]);
  assert.equal(seen({ work: { was }, ctx: { endReview: "off" } }).reviewOff, false, "a check was on record");
});

const SENT = "2026-12-30T16:10:00Z", DONE = "2026-12-30T16:50:00Z";
/** A question answered, applied unless it says otherwise, and one whose change got as far as `step`. */
const kept = (n: number, over: Partial<SpecDifference> = {}) => q(n, "answered", { at: SENT, ...over });
const change = (n: number, step: Fix["step"], over: Partial<Fix> = {}, at = DONE) => kept(n, { fix: fix({ step, at, ...over }) });
const early = { ...PLACE, at: "2026-12-30T16:45:00Z", approvedAt: "2026-12-30T16:00:00Z" }, late = { ...PLACE, at: "2026-12-30T18:05:00Z", approvedAt: "2026-12-30T18:00:00Z" };
/** The main steps from Marked done on, and the optional ones, as they are drawn. */
const drawn = (v: StepsView, all = false) => {
  const dot = (s: { key: string; state: string }) => (s.state === "done" ? "●" : s.state === "todo" ? "○" : "┄") + { agreed: "A", promises: "P", divided: "V", built: "B", check: "E", marked: "M", landed: "L", differences: "D", fixes: "F" }[s.key];
  const main = v.steps.slice(all ? 0 : v.steps.findIndex(s => s.key === "check") + 1).map(dot), at = v.optionalFirst ? main.length - 1 : main.length;
  return [...main.slice(0, at), ...v.optional.map(dot), ...main.slice(at)].join(" ");
};
const HOLE = /○.*●/;

test("the step line in every state: the optional steps stand in the order it happens, and never an empty one before a ticked one", () => {
  const TOLD = { unsettled: true } as const;
  type State = [name: string, expected: string, questions: SpecDifference[], landed?: WorkContext["landed"], more?: { mark?: null; group?: Partial<SessionSpecGroup> }];
  const states: State[] = [
    ["1 just checked", "●M ○L ○D ○F", [q(1), q(2)]],
    ["2 ignored and landed", "●M ●L ○D ○F", [q(1), q(2)], early],
    ["3 half answered, then landed", "●M ●L ○D ○F", [kept(1, TOLD), q(2)], late],
    ["4a all accepted", "●M ●D ○L", [kept(1), kept(2)]],
    ["4b then landed", "●M ●D ●L", [kept(1), kept(2)], late],
    ["5a answered with a change, being changed", "●M ●D ○F ○L", [kept(1), change(2, "sent")]],
    ["5b landed before the fix is done", "●M ●L ●D ○F", [kept(1), change(2, "sent", {}, SENT)], late],
    ["5c then fixed", "●M ●L ●D ●F", [kept(1), change(2, "matches")], early],
    ["5d as 5b, no fix on record", "●M ●L ○D ○F", [kept(1), kept(2, TOLD)], late],
    ["6a fixed before landing", "●M ●D ●F ○L", [kept(1), change(2, "matches")]],
    ["6b then landed", "●M ●D ●F ●L", [kept(1), change(2, "matches")], late],
    ["7a landed, then answered", "●M ●L ○D ○F", [kept(1), kept(2, TOLD)], early],
    ["7b then fixed", "●M ●L ●D ●F", [kept(1), change(2, "matches")], early],
    ["8a second round before landing", "●M ○D ○F ○L", [change(1, "differs", { over: true }), q(2)]],
    ["8b landed with it open", "●M ●L ○D ○F", [change(1, "differs", { over: true }), q(2)], late],
    ["8c fixed and landed, then a new question", "●M ●L ○D ○F", [change(1, "matches"), q(2)], late],
    ["9a reopened before landing", "●M ○L ○D ○F", [kept(1), q(2)]],
    ["9b then landed", "●M ●L ○D ○F", [kept(1), q(2)], late],
    ["10 go ahead with 1 of 2, fixed, landed", "●M ●L ○D ○F", [change(1, "matches"), q(2)], late],
    // Beside the review's 19.
    ["answered with a change, not sent yet", "●M ○L ○D ○F", [kept(1), kept(2, TOLD)]],
    ["fixed, not checked again", "●M ●D ○F ○L", [change(1, "fixed")]],
    ["still differs, no new question yet", "●M ●D ○F ○L", [change(1, "differs")]],
    ["a second round, fixed", "●M ●D ●F ○L", [change(1, "differs", { over: true }), change(2, "matches")]],
    ["matched between the approval and the merge", "●M ●L ●D ●F", [change(1, "matches", {}, "2026-12-30T18:02:00Z")], late],
    ["no approval on record: the merge's own time", "●M ●D ●F ●L", [change(1, "matches", {}, "2026-12-30T18:02:00Z")], { ...PLACE, at: late.at }],
    ["nothing left but dropped questions", "●M ○L", [q(1, "dropped", { at: SENT })]],
    ["a question dropped after the landing", "●M ●L ●D", [kept(1), q(2, "dropped", { at: DONE })], early],
    ["when it was answered isn't known", "●M ●L ●D", [q(1, "answered")], late],
    ["when it landed isn't known", "●M ●L ●D ●F", [change(1, "matches")], PLACE],
    ["the landing history can't be read", "●M ○L ●D ●F", [kept(1), change(2, "matches")], undefined, { group: { landingUnread: true } }],
    ["an old chat that applied its answers before the mark", "○M ○D ○F ○L", [kept(1), change(2, "matches")], undefined, { mark: null }],
    ["an old chat, all accepted before the mark", "○M ○L ○D", [kept(1), kept(2)], undefined, { mark: null }],
    ["landed with no mark", "●L ○D ○F", [q(1)], early, { mark: null }],
  ];
  for (const [name, expected, questions, landed, { mark: m = mark(), group: g = {} } = {}] of states) {
    const w = work({ ...checkedNow, differences: card(...questions) }), v = workView(w, [], { group: group(rows(2), { works: [w], ...(m && { mark: m }), ...g }), align: "on", endReview: "on", landed });
    const line = drawn(v);
    assert.equal(line, expected, name);
    if (!g.landingUnread) assert.doesNotMatch(drawn(v, true), HOLE, name);
  }
});

test("cards off: Differences stands alone after Landed while the mark counts some, never ticked", () => {
  const off = (left: number | undefined, landed?: WorkContext["landed"]) => { const v = seen({ rows: rows(2), work: checkedNow, mark: mark(left === undefined ? "a real phone" : `checked; ${left} differences not settled`, left), ctx: { align: "off", landed } }); return [drawn(v), stepIn(v, "differences")?.fact, v.beside]; };
  assert.deepEqual([off(2), off(2, late), off(undefined)], [["●M ○L ○D", "2 not settled, in the chat's reply", undefined], ["●M ●L ○D", "2 not settled, in the chat's reply", undefined], ["●M ○L", undefined, undefined]]);
});

test("no main step is drawn empty before a ticked one, in every combination of what is on record; only one that can't be read stays there, and none that a saved copy says happened", () => {
  const no = { why: "x" }, unread = { state: "unreadable", ...no } as const, there = { state: "present" } as const, gone = { state: "not-kept" } as const, none = { state: "none" } as const;
  const lists: Partial<SpecWork>[] = [{}, { agreed: unread }], divisions = [none, there, gone, unread, { ...unread, tooLong: true as const }];
  const checks: Partial<SpecWork>[] = [{ check: none }, { check: none, owed: true }, { check: there }, { check: gone }, { check: unread }, { check: { ...unread, tooLong: true } }, { check: { state: "empty" } }];
  const written: Pick<At, "rows" | "work">[] = [{}, { work: { promisesUnread: no } }, { rows: rows(2) }, { rows: [row(says("yes")), row()] }, { rows: rows(2, says("yes")) }, { rows: rows(2, says("said")) }, { rows: rows(2), work: { reportsNotKept: 2 } }, { rows: rows(2), work: { reportsUnread: no } },
    ...[{ unreadable: no }, { empty: true as const, blank: true as const }, { empty: true as const }].map(over => ({ rows: [row(says("yes")), row()], work: { reports: [report(), report({ key: "b", ...over })] } }))];
  const copies: (SpecWas | undefined)[] = [undefined, {}, { promises: true }, { division: true }, { reports: 2 }, { check: true }, { promises: true, firstWording: true, division: true, reports: 2, check: true }];
  const holes = new Set<string>(), checkedOf = ({ check: c }: Partial<SpecWork>) => c?.state === "present" || c?.state === "not-kept" || (c?.state === "unreadable" && !!c.tooLong);
  let n = 0;
  for (const was of copies) for (const history of [{}, { landingUnread: true as const }]) for (const list of lists) for (const division of divisions) for (const check of checks) for (const w of written) for (const m of [undefined, mark()]) for (const landed of history.landingUnread ? [undefined] : [undefined, late])
    for (const differences of [undefined, card(q(1)), card(kept(1)), card(change(1, "sent"))]) {
      n++;
      const v = seen({ rows: w.rows, mark: m, ctx: { landed }, work: { ...list, ...check, ...w.work, division, differences, ...(was && { was }) }, group: history });
      // Beside each other: what a copy says, and that step.
      const happened: [unknown, StepKey][] = [[was, "agreed"], [was?.promises, "promises"], [was?.division, "divided"], [was?.check, "check"], [was?.check || m || landed, "built"], [m, "marked"], [landed, "landed"]];
      for (const [did, key] of happened) if (did && stepIn(v, key)?.state !== "done") assert.fail(`${key}: ${JSON.stringify([was, list, division, check, w.work, stepIn(v, key)])}`);
      if (v.steps.some(s => s.state === "not-kept" && s.key !== "built")) assert.fail("dashed");
      // Reports a copy says were there, and nothing after them: a dash, unless each one there now can be read.
      const { reports = [] } = (w.work ?? {}) as Partial<SpecWork>;
      if (was?.reports && !(was.check || checkedOf(check) || m || landed) && (!reports.length || reports.some(r => r.unreadable || r.blank)) !== (stepIn(v, "built")?.state === "not-kept")) assert.fail(`built: ${JSON.stringify([was, w.work])}`);
      assert.equal(v.steps.at(-1)!.key, "landed");
      const line = [...v.steps.slice(0, -1), ...(v.optionalFirst ? v.optional : []), v.steps.at(-1)!, ...(v.optionalFirst ? [] : v.optional)], last = line.map(s => s.state).lastIndexOf("done");
      for (const s of line.slice(0, Math.max(0, last))) if (s.state === "todo" && !was) holes.add(`${s.name} · ${s.fact}`);
    }
  assert.equal(n, 7 * 2 * 5 * 7 * 11 * 2 * 3 * 4);
  assert.deepEqual([...holes].sort(), ["Agreed list · Can't be read", "Divided · Can't be read", "End check · Can't be read", "Landed · Can't be read", "Promises written · Can't be read"]);
});

test("the optional steps' facts, before the landing and after it, and the one the closed line names", () => {
  const TOLD = { unsettled: true } as const;
  const is = (expected: [differences: string, fixes: string | undefined, beside: string], questions: SpecDifference[], landed?: WorkContext["landed"]) => {
    const v = seen({ rows: rows(2), mark: mark(), ctx: { landed }, work: { ...checkedNow, differences: card(...questions) } });
    assert.deepEqual([stepIn(v, "differences")?.fact, stepIn(v, "fixes") && (stepIn(v, "fixes")!.fact ?? "no fact"), v.beside?.name], expected);
  };
  is(["2 not answered", "no fact", "Differences"], [q(1), q(2), q(3, "dropped")]);
  is(["1 of 2 answered", "no fact", "Differences"], [kept(1), q(2)]);
  is(["2 left open", "no fact", "Differences"], [q(1), q(2)], late);
  is(["1 left open", "no fact", "Differences"], [kept(1), q(2)], late);
  is(["1 answered, not applied", "no fact", "Differences"], [kept(1), kept(2, TOLD)]);
  is(["2 answered", undefined, "Differences"], [kept(1), kept(2)]);
  is(["3 answered", "1 still differs", "Fixes"], [change(1, "differs"), change(2, "sent"), change(3, "fixed")]);
  is(["2 answered", "2 still differ", "Fixes"], [change(1, "differs"), change(2, "differs")]);
  is(["3 answered", "2 being changed", "Fixes"], [change(1, "sent"), change(2, "sent"), change(3, "fixed")]);
  is(["2 answered", "1 not checked again yet", "Fixes"], [change(1, "fixed"), change(2, "matches")]);
  is(["2 answered", "1 changed, said to be checked again", "Fixes"], [change(1, "matches", { report: "before" }), change(2, "matches")]);
  is(["2 answered", "2 changed and checked again", "Fixes"], [change(1, "matches", { report: "after" }), change(2, "matches")]);
  // Taken over by a later question, which speaks for it now.
  is(["1 of 2 answered", "no fact", "Differences"], [change(1, "differs", { over: true }), q(2)]);
});

test("a draft's landing is its own and stays: the queue's first for it, else the worktree's own merge, never one from before it was made", () => {
  const first = { ...PLACE, at: late.at }, plain = { target: "main", commit: "9c41e07", at: 5 };
  const of = (w: Partial<SpecWork>, over: Partial<SessionSpecGroup> = {}, trees: SessionWorktreeInfo[] = []) => draftLanding(work(w), group(rows(1), over), trees);
  assert.deepEqual(of({ landed: first }, { landing: PLACE }), first);
  assert.deepEqual(of({}, {}, [tree]), plain, "no queue: the merge the chat recorded");
  assert.equal(of({ made: "2026-12-30T10:00:00Z" }, {}, [tree]), undefined, "merged before this draft was made");
  // Merged by hand: git shows it, with no time. The chat's own mark says whether this draft was there by then.
  const byHand = { ...tree, status: "active", merge: undefined, mergedInto: { target: "main", sha: "9c41e07aa" } } as unknown as SessionWorktreeInfo, made = "2026-12-30T14:30:00Z";
  assert.deepEqual(of({ made }, { mark: mark() }, [byHand]), { ...PLACE, at: undefined }, "marked at 15:00");
  for (const [w, over] of [[{ made: "2026-12-30T15:30:00Z" }, { mark: mark() }], [{ made }, {}], [{}, { mark: mark() }], [{ made }, { mark: { commit: "3f2a9c1" } }]] as const) assert.equal(of(w, over, [byHand]), undefined, JSON.stringify([w, over]));
  assert.equal(of({}, { landing: PLACE }, [tree]), undefined, "the queue landed another draft of this worktree, not this one");
  assert.equal(of({}, { landingUnread: true }, [tree]), undefined, "and with its history unread nobody can say which");
  assert.equal(of({}), undefined);
  // Follow-up work: the row's own word is no longer landed, and the draft's landing is on record all the same.
  const goesOn = { ...tree, readiness: { state: "ready", at: 0, left: "drafts" } } as unknown as SessionWorktreeInfo, w = { landed: first, ...checkedNow, differences: card(kept(1, { unsettled: true })) };
  const g = group(rows(2), { mark: mark(), landing: PLACE, works: [work(w)] });
  assert.equal(landingOf(g, [goesOn]), undefined);
  assert.equal(drawn(workView(work(w), g.rows, { group: g, landing: landingOf(g, [goesOn]), landed: draftLanding(work(w), g, [goesOn]) })), "●M ●L ○D ○F");
});

test("an earlier work of the same folder and name: its own line from what the chat kept of it, with neither the later one's landing nor an optional step", () => {
  const earlier = (over: Partial<SpecEarlier> = {}): SpecEarlier => ({ key: "e1", agreed: { state: "ok", lines: 4, replaced: 0 }, promises: 3, keptAt: "2026-12-30T17:00:00Z", made: "2026-12-30T10:00:00Z",
    was: { promises: true, firstWording: true, division: true, reports: 2, check: true, checkAt: "2026-12-30T14:00:00Z" }, mark: mark("checked; 2 differences not settled", 2), landed: late, ...over });
  const made = "2026-12-30T20:00:00Z", at = (list: SpecEarlier[], over: Partial<SessionSpecGroup> = {}) => {
    const w = work({ made, earlier: list, differences: card(q(1)) });
    return earlierViews(w, group(rows(2), { works: [w], mark: { ...mark(), commit: "77aa00b", at: "2026-12-30T21:00:00Z" }, ...over })).map(v => [drawn(v, true), [v.now.name, v.now.fact].join(" · ")]);
  };
  assert.deepEqual(at([earlier()]), [["●A ●P ●V ●B ●E ●M ●L", "Landed · main at 9c41e07"]]);
  const [whole] = earlierViews(work({ earlier: [earlier()] }), group([]));
  assert.deepEqual(whole!.steps.map(s => s.fact), ["4 lines", "3 promises · first wording not kept", "Not kept", "Reports not kept", "Report not kept", "at 3f2a9c1", "main at 9c41e07"], "the mark's line stays out");
  assert.equal(whole!.steps.find(s => s.key === "check")!.at, "2026-12-30T14:00:00Z");
  assert.deepEqual([whole!.optional, whole!.beside], [[], undefined]);
  // Only marked, and further back: what the copy says and no more.
  assert.deepEqual(at([earlier({ landed: undefined })]), [["●A ●P ●V ●B ●E ●M ○L", "Marked done · at 3f2a9c1"]]);
  assert.deepEqual(at([earlier({ landed: undefined, mark: undefined, was: { promises: true, reports: 2 } })]), [["●A ●P ┄B ○M ○L", "Built · Reports not kept"]]);
  assert.deepEqual(at([earlier({ landed: undefined, mark: undefined, promises: undefined, was: {} })]), [["●A ○P ○B ○M ○L", "Agreed list · 4 lines"]]);
  assert.deepEqual(at([earlier({ promises: undefined, was: {}, mark: undefined })]), [["●A ●B ●L", "Landed · main at 9c41e07"]]);
  assert.deepEqual(at([earlier({ landed: undefined })], { landingUnread: true }), [["●A ●P ●V ●B ●E ●M ○L", "Marked done · at 3f2a9c1"]]);
  assert.deepEqual(at([earlier({ landed: undefined }), earlier({ key: "e2" })]).map(v => v[1]), ["Marked done · at 3f2a9c1", "Landed · main at 9c41e07"], "one line each, in the server's order");
  // It counts nowhere: the later work's own view is the same with it and without.
  const list = rows(2), own = (over: Partial<SpecWork>) => { const w = work({ made, ...checkedNow, differences: card(q(1)), ...over }), g = group(list, { works: [w], mark: mark() }); return [workView(w, list, { group: g, align: "on", endReview: "on" }), optionalBlocks(view([g]), specPage([g]), [])]; };
  assert.deepEqual(own({ earlier: [earlier()] }), own({}));
  assert.deepEqual(earlierViews(work(), group([])), []);
});

test("not settled counts a change under way, and agrees with the chat's own line once it marks done again", () => {
  const total = (questions: SpecDifference[], m: SpecMark | undefined, ctx: Partial<WorkContext> = {}, over: Partial<SpecDifferences> = {}) => {
    const v = seen({ rows: rows(2, ctx.landing ? landed : {}), mark: m, ctx, work: { ...checkedNow, differences: { ...card(...questions), ...over } } });
    return [v.sentence, v.sections.find(s => s.key === "differences")!.meta];
  };
  const told = { unsettled: true } as const, newer = { sinceMark: true as const }, first = mark("checked; 1 difference not settled", 1);
  for (const step of ["sent", "fixed", "differs"] as const) {
    assert.deepEqual(total([kept(1), change(2, step)], first, {}, newer), ["Checked. 1 difference not settled.", "1 not settled"]);
    // Its promise keeps the fixed sentence until the change matches.
    const under = { ...change(2, step), ...told };
    assert.deepEqual(total([kept(1), under], first, LANDED, newer), ["Landed. The promises are official. 1 difference is not settled, and its promise says so.", "1 not settled"]);
    assert.deepEqual(total([kept(1), change(2, step)], first, LANDED, newer)[0], "Landed. The promises are official. 1 difference is not settled.");
  }
  // Marked done again once the check matched: both say 0, by the mark's plain line and by the card.
  const again = [kept(1), change(2, "matches")];
  assert.deepEqual(total(again, mark()), ["Checked. No open difference on record. 1 changed and checked again.", "2 of 2 answered"]);
  assert.deepEqual(total(again, first, {}, newer), total(again, mark()));
  assert.deepEqual(total(again, mark(), LANDED), ["Landed. The promises are official. 1 changed and checked again.", "2 of 2 answered"]);
  // A second round: the change that still differed isn't counted beside the question that took it over.
  assert.deepEqual(total([change(1, "differs", { over: true }), q(2)], mark("checked; 1 difference not settled", 1)), ["Checked; 1 difference not settled.", "1 not settled"]);
  assert.equal(total([change(1, "differs", { over: true }), q(2)], mark())[0], "Checked. 1 difference not settled.");
  // Only those the report bears out, or where nothing is known.
  assert.equal(total([change(1, "matches", { report: "before" }), change(2, "matches")], mark())[0], "Checked. No open difference on record. 1 changed and checked again.");
  assert.equal(total([change(1, "matches", { report: "before" })], mark())[0], "Checked. No open difference on record.");
});

test("the closed step line names the furthest step on record, never one only owed", () => {
  const now = (at: At) => { const s = seen(at).now; return [s.name, s.fact].filter(Boolean).join(" · "); };
  assert.equal(now({ work: { owed: true } }), "Agreed list · 7 lines · 1 replaced");
  assert.equal(now({ rows: rows(6), work: { owed: true, firstWording: { state: "present" } } }), "Promises written · 6 promises · first wording saved");
  assert.equal(now({ rows: [row(says("yes")), row()], work: { owed: true, division: { state: "present" } } }), "Built · 1 of 2 promises reported");
  assert.equal(now({ rows: rows(2), work: { ...checkedNow, differences: card(q(1)) } }), "End check · Report written");
  assert.equal(now({ mark: mark() }), "Marked done · at 3f2a9c1");
  assert.equal(now({ mark: mark(), group: { landingUnread: true } }), "Marked done · at 3f2a9c1", "nor a landing that can't be read");
  assert.equal(now({ rows: rows(2, landed), ctx: LANDED, work: { source: "kept", check: { state: "not-kept" } } }), "Landed · main at 9c41e07");
});

test("the closed step doesn't repeat the mark's own line when that is the sentence above it; in every other state it keeps it", () => {
  const said = "checked; 2 differences not settled", two = card(q(1), q(2));
  const at = (over: At) => { const v = seen({ rows: rows(2), ...over }), whole = v.steps.find(s => s.key === "marked")!; assert.equal(v.now.key, "marked"); return [v.sentence, v.now.fact, whole.fact]; };
  const whole = `at 3f2a9c1 · ${said}`, sentence = "Checked; 2 differences not settled.";
  assert.deepEqual(at({ mark: mark(said, 2), work: { ...checkedNow, differences: two } }), [sentence, "at 3f2a9c1", whole]);
  assert.deepEqual(at({ mark: mark(said, 2), work: checkedNow, ctx: { align: "off" } }), [sentence, "at 3f2a9c1", whole]);
  // The sentence is the tab's own: what wasn't checked is said nowhere else there.
  const open = "the phone layout";
  assert.deepEqual(at({ mark: mark(open), work: checkedNow }), ["Checked. No open difference on record.", `at 3f2a9c1 · ${open}`, `at 3f2a9c1 · ${open}`]);
  assert.deepEqual(at({ mark: mark(open) }), ["2 promises changed, none checked yet.", `at 3f2a9c1 · ${open}`, `at 3f2a9c1 · ${open}`]);
  // Something is newer than the mark: its line stands nowhere.
  assert.deepEqual(at({ mark: mark(said, 2), work: { ...checkedNow, differences: { ...two, sinceMark: true } } }), ["Checked. 2 differences not settled.", "at 3f2a9c1", "at 3f2a9c1"]);
  // One mark over two drafts is neither's sentence.
  const list = rows(2), works = [work(), work({ key: "w2", draft: "other" })], g = group(list, { works, mark: mark(said, 2) });
  const v = workView(works[0]!, list, { group: g, align: "on", endReview: "on" });
  assert.deepEqual([v.sentence, v.now.fact], ["2 promises changed, none checked yet.", whole]);
});

test("a mark the branch has moved past says so, closed and opened, whatever the mark's line; one that holds, that landed, or that nobody can tell doesn't", () => {
  type Row = Partial<SessionWorktreeInfo>;
  const held = { commit: "3f2a9c1", at: 0 }, base = { ...tree, status: "active", merge: undefined } as SessionWorktreeInfo;
  const reads = (over: object): Row => ({ readiness: { path: base.path, branch: base.branch, state: "ready", ...over } as SessionWorktreeInfo["readiness"] });
  const past = (over: object = {}) => reads({ notReady: "its chat hasn't marked it done", ...over });
  const queued = (state: string, more: object = {}): Row => ({ queue: { id: "mq_1", state, commit: "3f2a9c1", notes: [], ...more } as never });
  const landedAt = queued("landed", { landed: { sha: "9c41e07b2", at: late.at } });
  const at = (row: Row | undefined, over: At = {}) => {
    const line = "checked; 1 difference not settled", list = rows(2), w = work({ ...checkedNow, differences: { ...card(change(1, "fixed")), sinceMark: true }, ...over.work });
    const g = group(list, { works: [w], mark: mark(line, 1), ...over.group }), trees = row ? [{ ...base, ...row }] : [];
    const v = workView(w, list, { group: g, align: "on", endReview: "on", landing: landingOf(g, trees), landed: draftLanding(w, g, trees), newer: newerWork(g, trees) }), s = stepIn(v, "marked");
    return [s?.fact, s?.state, v.now.key === "marked" ? v.now.fact : v.now.key];
  };
  const whole = "at 3f2a9c1", moved = "at 3f2a9c1, newer work since";
  const states: [name: string, row: Row | undefined, newer: boolean][] = [
    ["marked", reads({ mark: held, landing: { state: "ready", commit: "3f2a9c1" } }), false],
    ["a catch-up merge since", reads({ mark: { ...held, carried: true } }), false],
    ["a newer commit", past(), true],
    ["a newer commit, and files not committed", past({ state: "in-progress", why: "uncommitted changes", dirtyCount: 3 }), true],
    ["files not committed alone", past({ mark: held, dirtyCount: 1, markHeld: { kind: "uncommitted", why: "1 uncommitted file" } }), false],
    ["a newer commit while the marked one is in line", { ...past(), ...queued("queued") }, true],
    ["landed at the mark", { ...reads({ state: "merged", merged: true, left: "nothing" }), ...landedAt }, false],
    ["landed, files not committed since", { ...reads({ state: "stale", merged: true, left: "nothing", dirtyCount: 1 }), ...landedAt }, false],
    ["landed, only drafts left", { ...reads({ state: "merged", merged: true, left: "drafts", draftsLeft: 1 }), ...landedAt }, false],
    ["landed, a fix committed since", { ...past(), ...landedAt }, true],
    ["merged by the chat", { ...past(), status: "merged", merge: tree.merge }, false],
    ["dropped", { ...past(), status: "dropped" }, false],
    ["the folder is gone", { ...reads({ state: "removed" }), exists: false, gone: "unmerged" }, false],
    ["cleaned up", { ...reads({ state: "merged" }), exists: false, gone: "merged" }, false],
    ["no reading yet", {}, false],
    ["git can't read the folder", reads({ state: "in-progress", why: "git can't read this worktree" }), false],
    ["no row of its own", undefined, false],
  ];
  for (const [name, row, newer] of states) {
    const [fact, state, now] = at(row);
    assert.deepEqual([fact, state], [newer ? moved : whole, "done"], name);
    assert.equal(now, now === "landed" ? "landed" : fact, name);
  }
  // Beside a filled Landed too, and never the mark's own line behind it.
  assert.deepEqual(at({ ...past(), ...landedAt }, { work: { landed: late } }), [moved, "done", "landed"]);
  const open = { differences: card(q(1)) };
  assert.deepEqual([at(reads({ mark: held }), { work: open })[0], at(past(), { work: open })], ["at 3f2a9c1 · checked; 1 difference not settled", [moved, "done", moved]]);
  // Marked again: the mark on record is the new one, and the row counts it.
  assert.equal(at(reads({ mark: { ...held, commit: "77aa00b" } }), { group: { mark: { ...mark(), commit: "77aa00b" } } })[0], "at 77aa00b");
  assert.equal(at(past(), { group: { mark: undefined } })[1], "todo", "no mark on record: nothing to say");
});

test("a mark from before a draft was made is an earlier draft's: nothing of the new one starts ticked, whatever its line says", () => {
  const line = "the phone layout", earlier = { earlierMark: true } as const;
  const at = (over: Partial<SpecWork> = {}, m: SpecMark = mark(line), ctx: Partial<WorkContext> = {}) => seen({ rows: rows(2), mark: m, ctx, work: { owed: true, ...over } });
  const own = at(), next = at(earlier);
  assert.deepEqual([drawn(own, true), own.notChecked], ["●A ●P ●B ●M ○L", line], "the server doesn't say it is an earlier one's: as ever");
  assert.deepEqual([drawn(next, true), next.now.key, next.sentence, next.notChecked], ["●A ●P ○B ○E ○M ○L", "promises", "2 promises written.", undefined]);
  assert.equal(stepIn(at(earlier, mark(line), { newer: true }), "marked")!.fact, undefined, "newer work is no news to it");
  // The count of an earlier draft's line isn't its own, with cards off either: no step, and no quiet line.
  const counted = mark("checked; 2 differences not settled", 2), off = (over: object) => { const v = at({ ...checkedNow, ...over }, counted, { align: "off", ...LANDED }); return [stepIn(v, "differences")?.fact, v.left?.text]; };
  assert.deepEqual([off({}), off(earlier)], [["2 not settled, in the chat's reply", counted.line], [undefined, undefined]]);
  const w = work({ ...checkedNow, ...earlier }), g = group(rows(1), { works: [w], mark: counted });
  assert.equal(notAnswered(w, { group: g }), undefined);
});

test("a card taken over from an earlier draft is no check of this one, before its mark and after it, nor finished work of its own", () => {
  const made = "2026-12-30T16:55:00Z", taken = (earlier: boolean, ...qs: SpecDifference[]): Partial<SpecWork> => ({ made, differences: { ...card(...qs), ...(earlier && { earlier: true as const }) } });
  const done = [kept(1), change(2, "matches")], own = { ...mark(), at: "2026-12-30T17:30:00Z" };
  const at = (earlier: boolean, qs = done, over: Partial<SpecWork> = {}, m?: SpecMark, ctx: Partial<WorkContext> = {}) => seen({ rows: rows(2), mark: m, ctx, work: { ...taken(earlier, ...qs), ...over } });
  const again = " 1 changed and checked again.";
  assert.deepEqual([at(true).sentence, at(false).sentence], [`2 promises written.${again}`, `Checked. All 2 differences are answered.${again}`]);
  assert.deepEqual([at(true, [q(1)]).sentence, at(true, [q(1)], {}, own).sentence], ["2 promises written.", "2 promises changed, none checked yet."]);
  assert.deepEqual([at(true, done, {}, own).sentence, at(false, done, {}, own).sentence], [`2 promises changed, none checked yet.${again}`, `Checked. No open difference on record.${again}`]);
  // Its own check on record: as with any card.
  assert.deepEqual([at(true, done, checkedNow).sentence, at(true, done, checkedNow, own).sentence], [`Checked. All 2 differences are answered.${again}`, `Checked. No open difference on record.${again}`]);
  // It ticks nothing of the new draft's, and its entries and facts stay.
  const v = at(true, done, { owed: true });
  assert.deepEqual([drawn(v, true), stepIn(v, "fixes")!.fact], ["●A ●P ○B ○E ○M ○L ○D ○F", "1 changed and checked again"]);
  assert.equal(drawn(at(true, done, checkedNow, own)), "●M ●D ●F ○L", "once it is marked itself");
  assert.equal(drawn(at(true, done, { ...checkedNow, landed: late }, own, { landed: late })), "●M ●D ●F ●L");
  // Marked itself, a change on record counts as on any card, whenever it was made; a mark of the earlier draft doesn't do it.
  const half = [q(1), change(2, "matches")];
  assert.deepEqual([drawn(at(true, half, checkedNow)), drawn(at(true, half, { ...checkedNow, earlierMark: true }, own)), drawn(at(true, half, checkedNow, own))], ["○M ○L ○D ○F", "○M ○L ○D ○F", "●M ○D ○F ○L"]);
  // A change recorded since this draft was made is its own work, and stands in front.
  assert.equal(drawn(at(true, [kept(1), change(2, "sent", {}, "2026-12-30T17:00:00Z")], checkedNow)), "○M ○D ○F ○L");
  assert.equal(drawn(at(true, done, { ...checkedNow, made: undefined })), "○M ○D ○F ○L", "when it was made isn't known: as with any card");
});

test("sections: their order, their one line, and the one that opens by itself", () => {
  const is = (expected: [SectionKey, string][], opens: SectionKey | undefined, at: At) => {
    const v = seen(at);
    assert.deepEqual(v.sections.map(s => [s.key, s.meta]), expected);
    assert.equal(v.opens, opens);
  };
  const team = { division: { state: "present" }, reports: [report(), report({ key: "b" })] } satisfies Partial<SpecWork>, three = card(q(1), q(2), q(3));
  is([["agreed", "7 lines · 1 replaced"]], "agreed", {});
  is([["agreed", "7 lines · 1 replaced"], ["promises", "6"], ["check", "None on record yet"]], "promises", { rows: rows(6), work: { owed: true } });
  is([["differences", "3 · optional"], ["agreed", "7 lines · 1 replaced"], ["promises", "6"], ["team", "2 reports"], ["check", "Report written"]], "differences",
    { rows: rows(6), work: { ...team, ...checkedNow, differences: three } });
  is([["differences", "1 of 2 answered"], ["agreed", "7 lines · 1 replaced"], ["team", "1 report"]], "differences", { work: { reports: [report()], differences: card(q(1, "answered"), q(2)) } });
  is([["differences", "2 of 2 answered"], ["agreed", "7 lines · 1 replaced"], ["promises", "1"]], "promises", { rows: rows(1), work: { differences: card(q(1, "answered"), q(2, "answered")) } });
  // At the done mark "optional" goes. They open by themselves until this draft has landed, marked done or not.
  is([["differences", "3 not settled"], ["agreed", "7 lines · 1 replaced"], ["promises", "1"]], "differences", { rows: rows(1), mark: mark(), work: { differences: three } });
  is([["differences", "3 not settled"], ["agreed", "7 lines · 1 replaced"], ["promises", "1"]], "promises", { rows: rows(1), mark: mark(), ctx: { landed: PLACE }, work: { differences: three } });
  // Align off: said without a number, but for the mark's own.
  is([["differences", ""], ["agreed", "7 lines · 1 replaced"], ["promises", "1"], ["check", "Report written"]], "promises", { rows: rows(1), work: checkedNow, ctx: { align: "off" } });
  is([["differences", "3 not settled"], ["agreed", "7 lines · 1 replaced"], ["promises", "1"], ["check", "Report written"]], "promises",
    { rows: rows(1), work: checkedNow, mark: mark("checked; 3 differences not settled", 3), ctx: { align: "off" } });
  is([["agreed", "7 lines · 1 replaced"], ["promises", "1"], ["team", "Not kept"], ["check", "Report not kept"]], "promises",
    { rows: rows(1), work: { source: "kept", division: { state: "not-kept" }, reportsNotKept: 2, check: { state: "not-kept" } } });
});

test("a draft whose promises can't all be read says so under Promises, with rows or without", () => {
  const meta = (at: At) => seen(at).sections.find(s => s.key === "promises")?.meta;
  assert.deepEqual([meta({ work: { promisesUnread: { why: "x" } } }), meta({ rows: rows(2), work: { promisesUnread: { why: "x" } } }), meta({})], ["Can't be read", "2", undefined]);
});

test("End review off: no check and no differences unless one is on record", () => {
  const off = { endReview: "off" } as const, keys = (at: At) => [[...seen(at).steps, ...seen(at).optional].map(s => s.key), seen(at).sections.map(s => s.key)].flat().filter(k => k === "check" || k === "differences" || k === "fixes");
  assert.deepEqual([keys({ rows: rows(2), ctx: off }), seen({ rows: rows(2), ctx: off }).reviewOff], [[], true]);
  assert.deepEqual(keys({ rows: rows(2), mark: mark("checked; 3 differences not settled", 3), ctx: { ...off, align: "off" } }), [], "nor for the mark's own count");
  assert.deepEqual([keys({ work: checkedNow, ctx: off }), seen({ work: checkedNow, ctx: off }).reviewOff], [["check", "check"], false]);
  assert.deepEqual([keys({ work: { differences: card(q(1)) }, ctx: off }), seen({ work: { differences: card(q(1)) }, ctx: off }).reviewOff], [["differences", "fixes", "differences"], false]);
  assert.equal(seen({}).reviewOff, false);
});

const view = (groups: SessionSpecGroup[], over: Partial<Extract<SessionSpecView, { read: "ok" }>> = {}) => ({ read: "ok" as const, spec: "on" as const, align: "on" as const, needs: [], groups, gaps: [], ...over });
test("a live draft beside a kept, landed one isn't landed: its differences can still be answered or left", () => {
  const place = { target: "main", commit: "9c41e07" }, kept = work({ source: "kept" }), live = work({ key: "w2", draft: "snooze", differences: card(q(1), q(2)) });
  const fresh = row({ draft: "snooze" }), list = [row(landed), fresh];
  for (const works of [[kept, live], [live, kept]]) for (const over of [{}, { gone: true as const }]) {
    const g = group(list, { works, landing: place, ...over }), landing = landingOf(g, []), v = workView(live, [fresh], { group: g, align: "on", endReview: "on", landing });
    assert.equal(landing, undefined);
    assert.deepEqual(optionalBlocks(view([g]), specPage([g]), []).map(b => b.title), ["2 differences from what you agreed"]);
    assert.deepEqual([v.sentence, v.steps.find(s => s.key === "landed")!.state, v.opens, v.left], ["Checked. 2 differences from what you agreed.", "todo", "differences", undefined]);
  }
  assert.deepEqual(landingOf(group([row(landed), row()], { works: [kept], landing: place }), []), place, "the kept one alone is");
});

test("the optional block shows while a difference can be answered and the draft hasn't landed, marked done or not, and never beside the line on what was left", () => {
  const blocks = (over: Partial<SessionSpecGroup>, more = {}, trees: SessionWorktreeInfo[] = []) => { const g = group(rows(1), over); return optionalBlocks(view([g], more), specPage([g]), trees); };
  const cards = [card(q(1), q(2)), card(q(1, "answered"), q(2)), card(q(1), q(8, "dropped")), card(q(1, "answered")), card(q(1, "dropped")), { ...card(q(1)), phase: "done" as const }, { ...card(q(1)), phase: "dropped" as const }];
  assert.deepEqual(cards.map(c => blocks({ works: [work({ differences: c })] }).map(b => [b.title, b.answered])), [
    [["2 differences from what you agreed", undefined]], [["2 differences from what you agreed", "1 of 2 answered."]], [["1 difference from what you agreed", undefined]], [], [], [], [],
  ]);
  for (const c of cards) for (const m of [undefined, mark()]) for (const trees of [[], [tree]]) {
    const w = work({ differences: c }), g = group(rows(1), { works: [w], mark: m }), shown = optionalBlocks(view([g]), specPage([g]), trees).length;
    const left = workView(w, g.rows, { group: g, landing: landingOf(g, trees), landed: draftLanding(w, g, trees) }).left;
    assert.ok(!(shown && left), JSON.stringify(c));
    assert.equal(!!left, !!trees.length && c.phase === "open" && c.questions.some(x => x.state === "open"));
  }
  const [first] = blocks({ works: [work({ differences: cards[0] })] });
  assert.deepEqual([first!.button, first!.jump, first!.body], ["Review in Chat", { rowId: "card" }, "Answer them, tell the chat to go ahead, or land as it is. What you leave stays on record as open, never as accepted."]);
  // A card whose list was never saved still shows, and so does one whose block can't be told.
  assert.equal(blocks({ works: [work({ agreed: { state: "none" }, differences: cards[0] })] }).length, 1);
  assert.equal(blocks({}, { cards: [cards[0]!] }).length, 1);
  // By the draft's own landing: follow-up work doesn't bring it back, and another draft's landing doesn't take it away.
  assert.equal(blocks({ works: [work({ landed: PLACE, differences: cards[0] })] }).length, 0);
  assert.equal(blocks({ works: [work({ differences: cards[0] })], landing: PLACE }, {}, [tree]).length, 1);
  // An older card goes with its own draft; one whose draft can't be told stays.
  const older = (landed: boolean, of?: string) => blocks({ works: [work({ ...(landed && { landed: PLACE }), differences: cards[3] })] }, { cards: [{ ...cards[0]!, ...(of && { work: of }) }] }).length;
  assert.deepEqual([older(false, "w1"), older(true, "w1"), older(true, "w2"), older(true)], [1, 0, 1, 1]);
  // Align off.
  const off = { align: "off" as const }, [reply] = blocks({ works: [work({ ...checkedNow, reply: { rowId: "said" } })] }, off);
  assert.deepEqual([reply!.title, reply!.button, reply!.jump], ["The end check has run", "Open the Reply", { rowId: "said" }]);
  assert.equal(reply!.body, "Alignment cards are off in this chat, so any differences come in the chat's reply. Answer there, tell the chat to go ahead, or land as it is.");
  assert.equal(blocks({ works: [work(checkedNow)] }, off)[0]!.button, undefined);
  assert.equal(blocks({ works: [work(checkedNow)] }).length, 0);
  assert.equal(blocks({ works: [work()] }, off).length, 0);
  assert.equal(blocks({ works: [work(checkedNow)], mark: mark() }, off).length, 1, "until the landing");
  assert.equal(blocks({ works: [work(checkedNow)], mark: mark() }, off, [tree]).length, 0);
});

test("once landed a quiet line says how many are not answered, only while the card takes an answer", () => {
  const left = (at: At) => seen(at).left;
  const two = card(q(1, "answered"), q(2), q(3)), one = card(q(1));
  assert.deepEqual(left({ mark: mark(), ctx: LANDED, work: { differences: two } }), { text: "2 not answered. You can still answer them.", jump: { rowId: "card" } });
  assert.deepEqual(left({ ctx: LANDED, work: { differences: one } }), { text: "1 not answered. You can still answer it.", jump: { rowId: "card" } });
  assert.equal(left({ mark: mark(), ctx: LANDED, work: { differences: { ...two, phase: "done" } } }), undefined);
  assert.equal(left({ mark: mark(), work: { differences: two } }), undefined, "until then the optional block does");
  assert.equal(left({ mark: mark(), ctx: LANDED, work: { differences: card(q(1, "answered"), q(2, "dropped")) } }), undefined);
  // Align off: the mark's line as written, once.
  const line = mark("checked; 3 differences not settled", 3);
  assert.equal(left({ rows: rows(1), mark: line, ctx: { align: "off" } }), undefined, "the sentence is that line already");
  assert.deepEqual(left({ rows: rows(1, landed), mark: line, ctx: { align: "off" } }), { text: "checked; 3 differences not settled" });
});

test("two counts after the mark: not settled is the total, the mark's own when it gives one; not answered is what the card still asks", () => {
  const said = (at: At) => { const v = seen(at); return [v.sentence, stepIn(v, "differences")?.fact, v.sections.find(s => s.key === "differences")?.meta, v.left?.text]; };
  const told = { unsettled: true } as const, done = rows(2, landed);
  // A go-ahead: q1 answered and applied, q2 answered and not, q3 left.
  const three = card(q(1, "answered"), q(2, "answered", told), q(3, "open", told));
  assert.deepEqual(said({ rows: rows(2), mark: mark(), work: { ...checkedNow, differences: three } }),
    ["Checked. 2 differences not settled.", "2 of 3 answered", "2 not settled", undefined]);
  assert.deepEqual(said({ rows: rows(2), mark: mark("checked; 2 differences not settled", 2), work: { ...checkedNow, differences: three } }),
    ["Checked; 2 differences not settled.", "2 of 3 answered", "2 not settled", undefined]);
  // A bare landing: no mark, one answered and nothing applied.
  assert.deepEqual(said({ rows: done, ctx: LANDED, work: { ...checkedNow, differences: card(q(1, "answered", told), q(2, "open", told), q(3, "open", told)) } }),
    ["Landed. The promises are official. 3 differences are not settled, and their promises say so.", "2 left open", "3 not settled", "2 not answered. You can still answer them."]);
  // Two answers share a promise and one isn't applied: which can't be told, so neither says it, and the total still counts it.
  const shared = { ...card(q(1, "answered"), q(2, "answered"), q(3, "open", told)), notApplied: 1 };
  assert.deepEqual(said({ rows: done, ctx: LANDED, work: { ...checkedNow, differences: shared } }),
    ["Landed. The promises are official. 2 differences are not settled, and their promises say so.", "1 left open", "2 not settled", "1 not answered. You can still answer it."]);
  assert.deepEqual(said({ rows: done, ctx: LANDED, mark: mark("checked; 2 differences not settled", 2), work: { ...checkedNow, differences: shared } }),
    ["Landed. The promises are official. 2 differences are not settled, and their promises say so.", "1 left open", "2 not settled", "1 not answered. You can still answer it."]);
  // Something newer than the mark: its line and count give way to the card's own.
  const line = mark("checked; 3 differences not settled", 3), newer = (...qs: SpecDifference[]) => ({ ...card(...qs), sinceMark: true as const });
  assert.deepEqual(said({ rows: rows(2), mark: line, work: { ...checkedNow, differences: newer(q(1, "answered"), q(2, "answered", told), q(3)) } }),
    ["Checked. 2 differences not settled.", "2 of 3 answered", "2 not settled", undefined]);
  assert.deepEqual(said({ rows: rows(2), mark: line, work: { ...checkedNow, differences: newer(q(1, "answered"), q(2, "dropped")) } }), ["Checked. No open difference on record.", "1 answered", "1 of 1 answered", undefined]);
  assert.deepEqual([step({ mark: line, work: { differences: newer(q(1)) } }, "marked")!.fact, step({ mark: line, work: { differences: card(q(1)) } }, "marked")!.fact], ["at 3f2a9c1", "at 3f2a9c1 · checked; 3 differences not settled"]);
  assert.equal(step({ mark: line, work: { differences: newer(q(1, "answered")) } }, "differences")!.state, "done");
  // Two drafts share one mark, whose count covers both: each counts its own card.
  const shares = [work({ ...checkedNow, differences: card(q(1)) }), work({ key: "w2", draft: "other", ...checkedNow, differences: card(q(2), q(3)) })], both = group([], { works: shares, mark: line });
  assert.deepEqual(shares.map(w => workView(w, [], { group: both }).sentence), ["Checked. 1 difference not settled.", "Checked. 2 differences not settled."]);
  // All answered, one not applied: the step isn't ticked, before the mark or after it.
  const late = card(q(1, "answered"), q(2, "answered", told));
  assert.deepEqual([step({ work: { differences: late } }, "differences")!.state, step({ work: { differences: late } }, "differences")!.fact], ["todo", "1 answered, not applied"]);
  assert.deepEqual(said({ rows: rows(2), mark: mark(), work: { ...checkedNow, differences: late } }), ["Checked. 1 difference not settled.", "1 answered, not applied", "1 not settled", undefined]);
  // Align off: only the mark's count.
  assert.deepEqual(said({ rows: done, mark: mark("checked; 2 differences not settled", 2), ctx: { ...LANDED, align: "off" }, work: checkedNow }),
    ["Landed. The promises are official. 2 differences are not settled.", "2 not settled, in the chat's reply", "2 not settled", "checked; 2 differences not settled"]);
});

test("a difference's state is a fact, and its answer the card's own words", () => {
  const says = (x: SpecDifference, c = card(x), settled = false, words = {}) => { const s = differenceState(x, c, settled, { q: x.q, topic: "T", ask: "?", options: [], ...words }); return [s.text, s.adds].filter(Boolean).join(" "); };
  const answer = { answer: { text: "Accept as built, please", option: "Accept as built" } };
  assert.equal(says(q(1)), "Not answered");
  assert.equal(says(q(1), undefined, true), "Left open");
  assert.equal(says(q(1, "answered"), undefined, false, answer), "Answered: Accept as built");
  assert.equal(says(q(1, "answered"), undefined, false, { answer: { text: "Only on phones" } }), "Answered: Only on phones");
  assert.equal(says(q(1, "answered", { on: true }), undefined, false, answer), "Answered: Accept as built On the promise's record.");
  assert.equal(says(q(1, "answered", { unsettled: true }), undefined, false, answer), "Answered, not applied: the promise still says it isn't settled.");
  assert.equal(says(q(1, "dropped"), undefined, false, { dropped: "Fixed before you saw it" }), "Dropped: Fixed before you saw it");
  assert.equal(says(q(1), { ...card(q(1)), phase: "dropped" }), "Dropped", "the whole card was dropped");
  // How far a change got, from the card's own record: it speaks before what the promise still says.
  const changed = (over: Partial<Fix>, more: Partial<SpecDifference> = {}) => says(q(1, "answered", { fix: fix(over), ...more }), undefined, false, answer);
  assert.deepEqual([changed({ step: "sent" }), changed({ step: "sent", worker: "List builder" }, { unsettled: true }), changed({ step: "fixed", worker: "List builder" }, { unsettled: true }), changed({ step: "differs" }), changed({ step: "differs", over: true })],
    ["Being changed", "Being changed · List builder", "Changed, not checked again yet", "Checked again: it still differs", "Checked again: it still differs"]);
  assert.deepEqual([changed({}), changed({ report: "after" }), changed({ report: "before" })], ["Changed and checked again", "Changed and checked again", "Changed · the chat says it was checked again"], "the weaker words only for a report known to be older");
});

test("an opened change says the answer, and what the chat recorded, with the names it can tell", () => {
  const lines = (over: Partial<Fix> | undefined) => changeLines(q(1, "answered", over && { fix: fix(over) }), { q: "q1", topic: "T", ask: "?", options: [], answer: { text: "Hold it until 7" } }, at => at.slice(11, 16));
  assert.deepEqual(lines(undefined), []);
  assert.deepEqual(lines({ step: "sent", worker: "List builder" }), ["Answered: Hold it until 7"]);
  const fixed = { at: "2026-12-30T16:40:00Z", fixedAt: "2026-12-30T16:20:00Z" };
  assert.deepEqual(lines({ ...fixed, step: "fixed", worker: "List builder" }), ["Answered: Hold it until 7", "As the chat recorded it: fixed 16:20 · List builder"]);
  assert.deepEqual(lines({ ...fixed, worker: "List builder", checker: "Second checker" }), ["Answered: Hold it until 7", "As the chat recorded it: fixed 16:20 · List builder; checked again 16:40 · Second checker"]);
  assert.deepEqual(lines({ ...fixed, step: "differs", checker: "Second checker" }), ["Answered: Hold it until 7", "As the chat recorded it: fixed 16:20; checked again 16:40 · Second checker"], "a name that can't be told is left out");
});

test("the end check says whether it was written again after the last fix, and nothing where that isn't known", () => {
  const of = (...fixes: Partial<Fix>[]) => writtenAgain(card(...fixes.map((f, i) => q(i + 1, "answered", { fix: fix(f) }))));
  const early = { fixedAt: "2026-12-30T16:00:00Z", report: "after" } as const, late = { fixedAt: "2026-12-30T17:00:00Z", report: "before" } as const;
  assert.deepEqual([of(early), of(late), of(late, early), of({ ...late, report: undefined }, early), of({ step: "sent" }), of(), writtenAgain(undefined)],
    ["Written again after the last fix on record.", "Not written again since the last fix on record.", "Not written again since the last fix on record.", undefined, undefined, undefined, undefined]);
});

test("a row's words: says met only when every report plainly says so, and no word where nothing is on record", () => {
  const facts = (r: SessionSpecRow, over: Partial<SpecWork> = {}, differs?: DifferKey, landed = false) => rowFacts(r, [work(over)], differs && new Map([[DRAFT, differs]]), draft => landed && draft === DRAFT).map(f => f.text);
  assert.deepEqual(facts(row()), []);
  assert.deepEqual(facts(row({ first: "same" })), []);
  assert.deepEqual(facts(row({ first: "unknown" })), []);
  for (const a of ["yes", "said"] as const) for (const b of ["yes", "said", undefined] as const) for (const unread of [false, true]) {
    const both = row({ reports: [{ report: "a", name: "Alerts builder", met: a }, ...(b ? [{ report: "b", name: "List builder", met: b }] : [])] });
    const word = facts(both, unread ? { reports: [report({ unreadable: { why: "x" } })] } : {})[1];
    assert.equal(word, a === "yes" && b !== "said" && !unread ? "says met" : "reported");
    assert.equal(facts(both)[0], b ? "Alerts builder, List builder" : "Alerts builder");
  }
  const many = (...names: string[]) => row({ reports: names.map(name => ({ report: name, name, met: "yes" as const })) });
  assert.deepEqual([many("Ada", "Ben"), many("Ada", "Ben", "Cy"), many("Ada", "Ben", "Cy", "Dee", "Eve", "Flo")].map(r => facts(r)[0]), ["Ada, Ben", "Ada, Ben and 1 more", "Ada, Ben and 4 more"]);
  assert.match(rowName(many("Ada", "Ben", "Cy"), undefined, facts(many("Ada", "Ben", "Cy"))), /, Ada, Ben and 1 more, says met$/);
  assert.deepEqual(facts(row({ nobody: true, first: "reworded" })), ["Nobody can take it", "Reworded since first written"]);
  assert.deepEqual(facts(row({ nobody: true, ...landed })), [], "a landed promise no longer asks who takes it");
  assert.deepEqual(facts(row({ first: "added" })), ["Added after the first wording"]);
  assert.deepEqual(facts(row({ first: "removed" })), ["Removed since first written"]);
  assert.deepEqual([facts(row(), {}, "open"), facts(row(), {}, "answered"), facts(row(), {}, "open", true), facts(row(), {}, "answered", true)],
    [["Differs · not answered"], ["Differs · answered"], ["Difference left open"], ["Differs · answered"]]);
  assert.deepEqual((["unapplied", "sent", "fixed", "matches", "said", "differs"] as const).map(key => facts(row(), {}, key, true)[0]),
    ["Differs · answered", "Being changed", "Changed · not checked again", "Changed · checked again", "Changed · said to be checked again", "Changed · still differs"]);
  const heard = row(says("yes"));
  assert.match(rowName(heard, undefined, facts(heard)), /, Needs checking, Alerts builder, says met$/);
});

test("rows with a list: decision, nobody, conflict, not answered, answered, needs checking, Checked, Landed; filters past 25", () => {
  const list = [row(landed), row(current), row(), row({}, "answered"), row({}, "open"), row({ status: "conflict" }), row({ nobody: true }), row({ check: "current", outcome: "stale" })];
  const questions = [q(1, "answered", { row: "answered" }), q(2, "answered", { row: "open" }), q(3, "open", { row: "open" }), q(4, "dropped", { row: list[2]!.key })];
  const page = specPage([group(list, { works: [work({ differences: card(...questions) })] })]);
  assert.deepEqual(page.blocks.get("g")!.rows.map(r => list.indexOf(r)), [7, 6, 5, 4, 3, 2, 1, 0]);
  assert.deepEqual([...page.rows.get("open")!.differs!], [[DRAFT, "open"]]);
  assert.equal(page.rows.get(list[2]!.key)!.differs, undefined, "a dropped difference is none");
  // Of several on one promise, the one that got least far: a change under way before one settled as it was built.
  const least = (...qs: SpecDifference[]) => specPage([group([row({}, "x")], { works: [work({ differences: card(...qs.map(x => ({ ...x, row: "x" }))) })] })]).rows.get("x")!.differs?.get(DRAFT);
  const steps = [q(1), kept(2, { unsettled: true }), change(3, "differs"), change(4, "sent"), change(5, "fixed"), change(6, "matches", { report: "before" }), kept(7), change(8, "matches")];
  assert.deepEqual(steps.map((_, i) => least(...steps.slice(i).reverse())), ["open", "unapplied", "differs", "sent", "fixed", "said", "answered", "matches"]);
  assert.equal(least(change(1, "differs", { over: true }), change(2, "matches")), "matches", "one a later question took over is none");
  const many = [...list, row({ first: "added" }), row({ first: "reworded" }), row({ first: "removed" }), ...rows(20)];
  const keys = pageRows(many, "all", 25, key => page.rows.get(key)?.differs).filters.map(f => [f.label, f.count]);
  assert.deepEqual(keys, [["All", 31], ["Decision needed", 1], ["Differs", 2], ["Reworded", 3], ["New", 31]]);
  assert.deepEqual(pageRows(many, "differs", 25, key => page.rows.get(key)?.differs).shown.map(r => r.key), ["answered", "open"]);
  assert.equal(leadDraft(list[0]!)!.landing, "landed");
});

test("a check that found a difference the user may leave: its row reads Checked with its difference line, and the block needs no decision", () => {
  const at = (optional: boolean, state: SpecDifference["state"], done = false) => {
    const list = [row({ check: "current", outcome: "disagreement", ...(optional && { optional: true }), ...(done && landed) }, "x"), row({ ...current, ...(done && landed) }, "y")];
    const w = work({ differences: card(q(1, state, { row: "x" })) }), page = specPage([group(list, { works: [w] })]), differs = page.rows.get("x")!.differs;
    // Marked with no check on record, the block's sentence is that of the counts.
    const { sentence } = seen({ rows: list, mark: mark(), work: { owed: true }, ctx: done ? LANDED : {} });
    return [rowName(list[0]!, differs, rowFacts(list[0]!, [w], differs, () => done).map(f => f.text)).split(", ").slice(3).join(", "), sentence, page.blocks.get("g")!.rows[0]!.key];
  };
  assert.deepEqual(at(true, "open"), ["Checked, Differs · not answered", "2 promises changed, all checked.", "x"]);
  assert.deepEqual(at(true, "answered"), ["Checked, Differs · answered", "2 promises changed, all checked.", "x"]);
  assert.deepEqual(at(true, "open", true), ["Landed, Difference left open", "Landed. The promises are official.", "x"]);
  assert.deepEqual(at(false, "open"), ["Decision needed, Differs · not answered", "2 promises changed, 1 checked. 1 needs a decision.", "x"]);
  // With neither card nor sentence yet, the server's word still holds before the mark; marked with neither, it is gone.
  const alone = (optional: boolean) => rowName(row({ check: "current", outcome: "disagreement", ...(optional && { optional: true }) }, "x")).split(", ").at(-1);
  assert.deepEqual([alone(true), alone(false)], ["Checked", "Decision needed"]);
});

test("a worktree with several listed drafts keeps each one's rows apart; without a list nothing is added", () => {
  const a = row(), b = row({ draft: "other" }), loose = row({ draft: "old" });
  const g = group([a, b, loose], { works: [work(), work({ key: "w2", draft: "other" })] }), block = specPage([g]).blocks.get("g")!;
  assert.deepEqual(block.listed.map(p => p.rows), [[a], [b]]);
  assert.deepEqual(block.rest, [loose]);
  // One list speaks for the whole block, and a work with neither list nor card adds nothing.
  assert.deepEqual(specPage([group([a, b, loose], { works: [work()] })]).blocks.get("g")!.listed.map(p => p.rows.length), [3]);
  const plain = specPage([group([a], { works: [work({ agreed: { state: "none" } })] })]).blocks.get("g")!;
  assert.deepEqual([plain.listed, plain.unlisted, plain.rest], [[], [], [a]]);
  // A list with no promise yet is a block; a worktree with neither isn't.
  assert.equal(specPage([group([], { works: [work()] })]).blocks.size, 1);
  assert.equal(specPage([group([])]).blocks.size, 0);
});

test("Needs you: a stopped worker, a waiting line, a promise nobody can take", () => {
  const need = (over: Partial<SpecNeed>): SpecNeed => ({ key: "n", kind: "stopped", ...over });
  assert.deepEqual([need({ worker: "Worker 2", line: "A3" }), need({ name: "Alerts builder", worker: "Worker 1", id: "§a/b", title: "A quiet night" }), need({ kind: "waiting", text: "Which hour?" }), need({ kind: "nobody", id: "§a/b", title: "A quiet night", text: "§a/b: nobody" })]
    .map(n => [needTitle(n), needLine(n), needsAnswer(n)]), [
    ["Worker 2 stopped on A3", "That part waits for your answer.", false],
    ["Alerts builder stopped on A quiet night", "That part waits for your answer.", false],
    ["What you agreed has a line waiting for you", "Which hour?", true],
    ["Nobody can take A quiet night", "§a/b: nobody", true],
  ]);
  const page = specPage([group([], { works: [work()] })]);
  assert.equal(needBranch(need({ work: "w1" }), page), "feat/alerts");
  assert.equal(needBranch(need({ line: "A3" }), page), undefined);
});

test("the live line, a report's line, and why something can't be shown", () => {
  assert.deepEqual([liveLine(true, 0), liveLine(false, 1), liveLine(true, 2), liveLine(false, 0)], ["The chat is working now", "1 worker running", "The chat is working now · 2 workers running", ""]);
  const met = [row(says("yes")), row(says("yes")), row(says("said"))], ids = met.map(r => r.id);
  assert.equal(reportLine(report({ promises: ids }), met), "3 promises · 2 say met");
  assert.equal(reportLine(report({ promises: ids.slice(0, 1) }), met.slice(0, 1)), "1 promise · says met");
  assert.equal(reportLine(report({ promises: ids.slice(2) }), met.slice(2)), "1 promise");
  // Two live workers with one name: neither one's status can stand beside the report.
  const worker = (id: string, name: string, status: string) => ({ id, name, status }) as never;
  const team = [worker("w1", "Alerts builder", "running"), worker("w2", "List builder", "waiting"), worker("w3", "List builder", "running"), worker("w4", "Alerts builder", "done")];
  assert.deepEqual(["Alerts builder", "List builder", "Docs builder"].map(name => liveNamed(team, name)?.id), ["w1", undefined, undefined]);
  assert.equal(reportLine(report({ empty: true }), []), "Nothing reported yet.");
  assert.equal(reportLine(report(), []), "", "a report in a form of its own is only named");
  assert.equal(reportLine(report({ unreadable: { why: "it is a link" } }), []), "Can't be read: it is a link");
  assert.deepEqual([notKeptLine(1), notKeptLine(12)], ["1 more promise wasn't kept.", "12 more promises weren't kept."]);
  assert.equal(unreadLine({ why: "300 KB", tooLong: true }), "This is too long to show here.");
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
