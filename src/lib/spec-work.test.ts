import { test } from "node:test";
import assert from "node:assert/strict";
import type { SessionWorktreeInfo } from "../../shared/protocol";
import type { SessionSpecGroup, SessionSpecRow, SessionSpecView, SpecAgreedBlock, SpecDifference, SpecDifferences, SpecDraftStatus, SpecMark, SpecNeed, SpecWork } from "../../shared/session-spec";
import { needBranch, agreedParts, differenceState, landingOf, lineParts, liveLine, liveNamed, notKeptLine, optionalBlocks, reportLine, reportOn, rowFacts, saidLine, type SectionKey, type StepKey, unreadLine, type WorkContext, workView } from "./spec-work";
import { leadDraft, needLine, needsAnswer, needTitle, pageRows, rowName, specPage } from "./session-spec";

const DRAFT = "alerts";
let made = 0;
const row = (over: Partial<SpecDraftStatus> = {}, key = `r${++made}`): SessionSpecRow => ({ key, id: `§pantry.alerts/${key}`, title: `Promise ${key}`,
  drafts: [{ draft: DRAFT, change: "added", status: "pending", landing: "unknown", check: "never", ...over }] });
const rows = (n: number, over: Partial<SpecDraftStatus> = {}) => Array.from({ length: n }, () => row(over));
const landed = { landing: "landed" } as const, current = { check: "current", outcome: "updated" } as const;
const says = (met: "yes" | "said", name = "Alerts builder") => ({ reports: [{ report: name, name, met }] });

const q = (n: number, state: SpecDifference["state"] = "open", over: Partial<SpecDifference> = {}): SpecDifference => ({ q: `q${n}`, id: `§pantry.alerts/d${n}`, state, ...over });
/** As the server counts them: answered, and the promise still says it isn't settled. */
const card = (...questions: SpecDifference[]): SpecDifferences => ({ card: "al_2", phase: "open", jump: { rowId: "card" }, questions,
  ...(questions.some(x => x.state === "answered" && x.unsettled) && { notApplied: questions.filter(x => x.state === "answered" && x.unsettled).length }) });
const work = (over: Partial<SpecWork> = {}): SpecWork => ({ key: "w1", draft: DRAFT, source: "files", agreed: { state: "ok", lines: 7, replaced: 1, at: "2026-12-30T10:00:00Z" },
  firstWording: { state: "none" }, division: { state: "none" }, reports: [], check: { state: "none" }, ...over });
const report = (over: Partial<SpecWork["reports"][number]> = {}) => ({ key: "Alerts builder", name: "Alerts builder", promises: [], ...over });
const checkedNow = { check: { state: "present", at: "2026-12-30T14:00:00Z" } } as const;
const mark = (line?: string, left?: number): SpecMark => ({ commit: "3f2a9c1", at: "2026-12-30T15:00:00Z", ...(line && { line }), ...(left !== undefined && { left }) });
const group = (list: SessionSpecRow[], over: Partial<SessionSpecGroup> = {}): SessionSpecGroup => ({ projectKey: "p", project: "Pantry", key: "g", worktree: "pantry-alerts", branch: "feat/alerts", rows: list, ...over });
const tree = { path: "/x/pantry-alerts", branch: "feat/alerts", status: "merged", exists: true, merge: { target: "main", sha: "9c41e07aa", how: "tool", at: 5 } } as unknown as SessionWorktreeInfo;

interface At { rows?: SessionSpecRow[]; work?: Partial<SpecWork>; mark?: SpecMark; ctx?: Partial<WorkContext> }
const seen = ({ rows: list = [], work: w = {}, mark: m, ctx }: At) => {
  const g = group(list, m && { mark: m });
  return workView(work(w), list, { group: g, align: "on", endReview: "on", ...ctx, landing: ctx?.landing ?? landingOf(g, []) });
};
const LANDED = { landing: { target: "main", commit: "9c41e07" } };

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
    const g = group(list, { works, ...over }), v = workView(works[0]!, list, { group: g, align: "on", endReview: "on", landing: landingOf(g, trees) }), step = v.steps.find(s => s.key === "landed")!;
    return [v.sentence, step.state, step.fact];
  };
  const some = "1 of 2 promises landed. The other isn't checked yet.";
  assert.deepEqual(at([row(landed), row()], { landing: place }), [some, "done", "main at 9c41e07"]);
  assert.deepEqual(at([row(landed), row()]), [some, "done", undefined], "a landed row says it alone");
  assert.deepEqual(at([row(landed), row(landed)], { landing: place }), ["Landed. The promises are official. What you agreed is kept with this chat.", "done", "main at 9c41e07"]);
  assert.deepEqual(at([row(), row()]), [none, "todo", undefined]);
  assert.deepEqual(at([row(), row()], { landing: place }), ["2 promises changed, none checked yet.", "done", "main at 9c41e07"], "a landing without its promises is one on record");
  // The same words as a branch whose own row says it landed, and as one whose folder went with work left.
  const gone = { ...tree, status: "active", merge: undefined, exists: false, gone: "unmerged" } as SessionWorktreeInfo;
  assert.equal(at([row(landed), row()], {}, [tree])[0], some);
  assert.deepEqual(at([row(landed), row()], { landing: place, gone: true }, [gone]), [some, "done", "main at 9c41e07"]);
  // The folder is still there and its row says there is work: that isn't a landed branch, but no landing is denied either.
  const working = { ...tree, status: "active", merge: undefined, readiness: { state: "in-progress", at: 0 } } as unknown as SessionWorktreeInfo;
  assert.deepEqual(at([row(landed), row()], { landing: place }, [working]), [some, "todo", undefined]);
  assert.deepEqual(at([row(landed), row()], { landing: place }, [], [work()])[1], "todo", "a draft that is still there goes on");
});

test("with only the kept copy left and a landing history that can't be read, no landing is denied, nor is \"all\" said", () => {
  const at = (list: SessionSpecRow[], over: Partial<SessionSpecGroup> = {}) => {
    const g = group(list, { works: [work({ source: "kept" })], ...over }), v = workView(g.works![0]!, list, { group: g, align: "on", endReview: "on", landing: landingOf(g, []) }), step = v.steps.find(s => s.key === "landed")!;
    return [v.sentence, step.state, step.fact, v.now.key];
  };
  const unread = { landing: "unreadable" } as const, gone = { status: "unavailable", check: "unreadable" } as const;
  assert.deepEqual(at(rows(2, unread)), ["2 promises changed, none checked yet.", "todo", undefined, "promises"]);
  assert.deepEqual(at(rows(2, { ...unread, ...gone })), ["2 promises changed, none checked yet. 2 couldn't be read.", "todo", undefined, "promises"], "as the server says it once the draft is gone");
  assert.deepEqual(at(rows(2, { ...unread, ...current })), ["2 promises changed, 2 checked.", "todo", undefined, "promises"]);
  assert.deepEqual(at([row(unread), row()])[0], "2 promises changed, none checked yet.", "one unread is enough");
  assert.deepEqual(at([row(landed), row(unread)])[0], "1 of 2 promises landed. The other isn't checked yet.");
  // Said for the whole block: rows of details alone never ask for a proof, and a list may have been kept before any promise.
  assert.deepEqual(at(rows(2, { change: "details" }), { landingUnread: true }), ["2 promises changed, none checked yet.", "todo", undefined, "promises"]);
  assert.deepEqual(at(rows(2, current), { landingUnread: true })[0], "2 promises changed, 2 checked.", "never \"all\"");
  assert.deepEqual(at([], { landingUnread: true }), ["What you agreed is kept with this chat.", "todo", undefined, "agreed"], "nor that no wording changed");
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

const step = (at: At, key: StepKey) => seen(at).steps.find(s => s.key === key);
const told = (at: At, key: StepKey) => { const s = step(at, key); return s && [s.state, s.fact]; };
test("each step is ticked only for its own fact, with that fact and its time", () => {
  const is = (key: StepKey, expected: unknown, at: At) => assert.deepEqual(told(at, key), expected, JSON.stringify(at));
  is("agreed", ["done", "7 lines · 1 replaced"], {});
  is("agreed", ["done", "1 line"], { work: { agreed: { state: "ok", lines: 1, replaced: 0 } } });
  is("agreed", ["todo", "Can't be read"], { work: { agreed: { state: "unreadable", why: "x" } } });
  is("promises", ["todo", undefined], {});
  is("promises", ["done", "6 promises · first wording saved"], { rows: rows(6), work: { firstWording: { state: "present" } } });
  is("promises", ["done", "1 promise · first wording not kept"], { rows: rows(1), work: { firstWording: { state: "not-kept" } } });
  is("promises", ["done", "2 promises"], { rows: rows(2) });
  is("divided", undefined, {});
  is("divided", ["todo", undefined], { ctx: { workers: 2 } });
  is("divided", ["done", "On record"], { work: { division: { state: "present" } } });
  is("divided", ["not-kept", "Not kept"], { work: { division: { state: "not-kept" } } });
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
  is("built", ["done", undefined], { rows: rows(2, landed) });
  is("built", ["not-kept", "Reports not kept"], { rows: rows(2, landed), work: { source: "kept", reportsNotKept: 2 } });
  is("check", undefined, { rows: rows(2) });
  is("check", ["todo", "None on record yet"], { work: { owed: true } });
  is("check", ["todo", undefined], { work: { check: { state: "empty" } } });
  is("check", ["done", "Report written"], { work: checkedNow });
  is("check", ["done", "Report written"], { work: { check: { state: "unreadable", why: "x", tooLong: true } } });
  is("check", ["todo", "Can't be read"], { work: { check: { state: "unreadable", why: "x" } } });
  is("check", ["not-kept", "Report not kept"], { work: { check: { state: "not-kept" } } });
  const some = { differences: card(q(1, "answered"), q(2), q(3), q(4, "dropped")) };
  is("differences", undefined, { work: checkedNow });
  is("differences", ["todo", "3, optional"], { work: { differences: card(q(1), q(2), q(3)) } });
  is("differences", ["todo", "1 of 3 answered"], { work: some });
  is("differences", ["done", "1 of 1 answered"], { work: { differences: card(q(1, "answered")) } });
  is("differences", ["todo", "2 not settled"], { work: some, mark: mark() });
  is("differences", ["todo", "3 not settled, in the chat's reply"], { mark: mark("checked; 3 differences not settled", 3), ctx: { align: "off" } });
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

test("the closed step line names the furthest step on record, never one only owed", () => {
  const now = (at: At) => { const s = seen(at).now; return [s.name, s.fact].filter(Boolean).join(" · "); };
  assert.equal(now({ work: { owed: true } }), "Agreed list · 7 lines · 1 replaced");
  assert.equal(now({ rows: rows(6), work: { owed: true, firstWording: { state: "present" } }, ctx: { workers: 2 } }), "Promises written · 6 promises · first wording saved");
  assert.equal(now({ rows: [row(says("yes")), row()], work: { owed: true, division: { state: "present" } } }), "Built · 1 of 2 promises reported");
  assert.equal(now({ rows: rows(2), work: { ...checkedNow, differences: card(q(1)) } }), "Differences · 1, optional");
  assert.equal(now({ mark: mark() }), "Marked done · at 3f2a9c1");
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
  // At the done mark "optional" goes, and the differences no longer open by themselves.
  is([["differences", "3 not settled"], ["agreed", "7 lines · 1 replaced"], ["promises", "1"]], "promises", { rows: rows(1), mark: mark(), work: { differences: three } });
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
  const off = { endReview: "off" } as const, keys = (at: At) => [seen(at).steps.map(s => s.key), seen(at).sections.map(s => s.key)].flat().filter(k => k === "check" || k === "differences");
  assert.deepEqual([keys({ rows: rows(2), ctx: off }), seen({ rows: rows(2), ctx: off }).reviewOff], [[], true]);
  assert.deepEqual([keys({ work: checkedNow, ctx: off }), seen({ work: checkedNow, ctx: off }).reviewOff], [["check", "check"], false]);
  assert.deepEqual([keys({ work: { differences: card(q(1)) }, ctx: off }), seen({ work: { differences: card(q(1)) }, ctx: off }).reviewOff], [["differences", "differences"], false]);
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

test("the optional block shows only while a difference can be answered before the done mark, and never beside the line on what was left", () => {
  const blocks = (over: Partial<SessionSpecGroup>, more = {}, trees: SessionWorktreeInfo[] = []) => { const g = group(rows(1), over); return optionalBlocks(view([g], more), specPage([g]), trees); };
  const cards = [card(q(1), q(2)), card(q(1, "answered"), q(2)), card(q(1), q(8, "dropped")), card(q(1, "answered")), card(q(1, "dropped")), { ...card(q(1)), phase: "done" as const }, { ...card(q(1)), phase: "dropped" as const }];
  assert.deepEqual(cards.map(c => blocks({ works: [work({ differences: c })] }).map(b => [b.title, b.answered])), [
    [["2 differences from what you agreed", undefined]], [["2 differences from what you agreed", "1 of 2 answered."]], [["1 difference from what you agreed", undefined]], [], [], [], [],
  ]);
  for (const c of cards) for (const m of [undefined, mark()]) for (const trees of [[], [tree]]) {
    const w = work({ differences: c }), g = group(rows(1), { works: [w], mark: m }), shown = optionalBlocks(view([g]), specPage([g]), trees).length;
    const left = workView(w, g.rows, { group: g, landing: landingOf(g, trees) }).left;
    assert.ok(!(shown && left), JSON.stringify(c));
    assert.equal(!!left, !!(m || trees.length) && c.phase === "open" && c.questions.some(x => x.state === "open"));
  }
  const [first] = blocks({ works: [work({ differences: cards[0] })] });
  assert.deepEqual([first!.button, first!.jump, first!.body], ["Review in Chat", { rowId: "card" }, "Answer them, tell the chat to go ahead, or land as it is. What you leave stays on record as open, never as accepted."]);
  // A card whose list was never saved still shows, and so does one whose block can't be told.
  assert.equal(blocks({ works: [work({ agreed: { state: "none" }, differences: cards[0] })] }).length, 1);
  assert.equal(blocks({}, { cards: [cards[0]!] }).length, 1);
  // Align off.
  const off = { align: "off" as const }, [reply] = blocks({ works: [work({ ...checkedNow, reply: { rowId: "said" } })] }, off);
  assert.deepEqual([reply!.title, reply!.button, reply!.jump], ["The end check has run", "Open the Reply", { rowId: "said" }]);
  assert.equal(reply!.body, "Alignment cards are off in this chat, so any differences come in the chat's reply. Answer there, tell the chat to go ahead, or land as it is.");
  assert.equal(blocks({ works: [work(checkedNow)] }, off)[0]!.button, undefined);
  assert.equal(blocks({ works: [work(checkedNow)] }).length, 0);
  assert.equal(blocks({ works: [work()] }, off).length, 0);
  assert.equal(blocks({ works: [work(checkedNow)], mark: mark() }, off).length, 0);
});

test("after the mark a quiet line says how many are not answered, only while the card takes an answer", () => {
  const left = (at: At) => seen(at).left;
  const two = card(q(1, "answered"), q(2), q(3)), one = card(q(1));
  assert.deepEqual(left({ mark: mark(), work: { differences: two } }), { text: "2 not answered. You can still answer them.", jump: { rowId: "card" } });
  assert.deepEqual(left({ mark: mark(), work: { differences: one } }), { text: "1 not answered. You can still answer it.", jump: { rowId: "card" } });
  assert.equal(left({ mark: mark(), work: { differences: { ...two, phase: "done" } } }), undefined);
  assert.equal(left({ work: { differences: two } }), undefined);
  assert.equal(left({ mark: mark(), work: { differences: card(q(1, "answered"), q(2, "dropped")) } }), undefined);
  // Align off: the mark's line as written, once.
  const line = mark("checked; 3 differences not settled", 3);
  assert.equal(left({ rows: rows(1), mark: line, ctx: { align: "off" } }), undefined, "the sentence is that line already");
  assert.deepEqual(left({ rows: rows(1, landed), mark: line, ctx: { align: "off" } }), { text: "checked; 3 differences not settled" });
});

test("two counts after the mark: not settled is the total, the mark's own when it gives one; not answered is what the card still asks", () => {
  const said = (at: At) => { const v = seen(at); return [v.sentence, v.steps.find(s => s.key === "differences")?.fact, v.sections.find(s => s.key === "differences")?.meta, v.left?.text]; };
  const told = { unsettled: true } as const, done = rows(2, landed);
  // A go-ahead: q1 answered and applied, q2 answered and not, q3 left.
  const three = card(q(1, "answered"), q(2, "answered", told), q(3, "open", told));
  assert.deepEqual(said({ rows: rows(2), mark: mark(), work: { ...checkedNow, differences: three } }),
    ["Checked. 2 differences not settled.", "2 not settled", "2 not settled", "1 not answered. You can still answer it."]);
  assert.deepEqual(said({ rows: rows(2), mark: mark("checked; 2 differences not settled", 2), work: { ...checkedNow, differences: three } }),
    ["Checked; 2 differences not settled.", "2 not settled", "2 not settled", "1 not answered. You can still answer it."]);
  // A bare landing: no mark, one answered and nothing applied.
  assert.deepEqual(said({ rows: done, work: { ...checkedNow, differences: card(q(1, "answered", told), q(2, "open", told), q(3, "open", told)) } }),
    ["Landed. The promises are official. 3 differences are not settled, and their promises say so.", "3 not settled", "3 not settled", "2 not answered. You can still answer them."]);
  // Two answers share a promise and one isn't applied: which can't be told, so neither says it, and the total still counts it.
  const shared = { ...card(q(1, "answered"), q(2, "answered"), q(3, "open", told)), notApplied: 1 };
  assert.deepEqual(said({ rows: done, work: { ...checkedNow, differences: shared } }),
    ["Landed. The promises are official. 2 differences are not settled, and their promises say so.", "2 not settled", "2 not settled", "1 not answered. You can still answer it."]);
  assert.deepEqual(said({ rows: done, mark: mark("checked; 2 differences not settled", 2), work: { ...checkedNow, differences: shared } }),
    ["Landed. The promises are official. 2 differences are not settled, and their promises say so.", "2 not settled", "2 not settled", "1 not answered. You can still answer it."]);
  // Something newer than the mark: its line and count give way to the card's own.
  const line = mark("checked; 3 differences not settled", 3), newer = (...qs: SpecDifference[]) => ({ ...card(...qs), sinceMark: true as const });
  assert.deepEqual(said({ rows: rows(2), mark: line, work: { ...checkedNow, differences: newer(q(1, "answered"), q(2, "answered", told), q(3)) } }),
    ["Checked. 2 differences not settled.", "2 not settled", "2 not settled", "1 not answered. You can still answer it."]);
  assert.deepEqual(said({ rows: rows(2), mark: line, work: { ...checkedNow, differences: newer(q(1, "answered"), q(2, "dropped")) } }), ["Checked. No open difference on record.", "1 of 1 answered", "1 of 1 answered", undefined]);
  assert.deepEqual([step({ mark: line, work: { differences: newer(q(1)) } }, "marked")!.fact, step({ mark: line, work: { differences: card(q(1)) } }, "marked")!.fact], ["at 3f2a9c1", "at 3f2a9c1 · checked; 3 differences not settled"]);
  assert.equal(step({ mark: line, work: { differences: newer(q(1, "answered")) } }, "differences")!.state, "done");
  // Two drafts share one mark, whose count covers both: each counts its own card.
  const shares = [work({ ...checkedNow, differences: card(q(1)) }), work({ key: "w2", draft: "other", ...checkedNow, differences: card(q(2), q(3)) })], both = group([], { works: shares, mark: line });
  assert.deepEqual(shares.map(w => workView(w, [], { group: both }).sentence), ["Checked. 1 difference not settled.", "Checked. 2 differences not settled."]);
  // All answered, one not applied: the step isn't ticked, before the mark or after it.
  const late = card(q(1, "answered"), q(2, "answered", told));
  assert.deepEqual([step({ work: { differences: late } }, "differences")!.state, step({ work: { differences: late } }, "differences")!.fact], ["todo", "2 of 2 answered"]);
  assert.deepEqual(said({ rows: rows(2), mark: mark(), work: { ...checkedNow, differences: late } }), ["Checked. 1 difference not settled.", "1 not settled", "1 not settled", undefined]);
  // Align off: only the mark's count.
  assert.deepEqual(said({ rows: done, mark: mark("checked; 2 differences not settled", 2), ctx: { align: "off" }, work: checkedNow }),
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
});

test("a row's words: says met only when every report plainly says so, and no word where nothing is on record", () => {
  const facts = (r: SessionSpecRow, over: Partial<SpecWork> = {}, differs?: "open" | "answered", settled = false) => rowFacts(r, [work(over)], differs && new Map([[DRAFT, differs]]), settled).map(f => f.text);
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
  const many = [...list, row({ first: "added" }), row({ first: "reworded" }), row({ first: "removed" }), ...rows(20)];
  const keys = pageRows(many, "all", 25, key => page.rows.get(key)?.differs).filters.map(f => [f.label, f.count]);
  assert.deepEqual(keys, [["All", 31], ["Decision needed", 1], ["Differs", 2], ["Reworded", 3], ["New", 31]]);
  assert.deepEqual(pageRows(many, "differs", 25, key => page.rows.get(key)?.differs).shown.map(r => r.key), ["answered", "open"]);
  assert.equal(leadDraft(list[0]!)!.landing, "landed");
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
