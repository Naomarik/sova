import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SessionWorktreeInfo } from "../../shared/protocol";
import { type SessionSpecGroup, type SessionSpecRow, SPEC_LEAST_FAR, type SpecChange, type SpecDraftStatus, type SpecNeed, type SpecReviewState } from "../../shared/session-spec";
import { blockSentence, branchName, draftFacts, draftState, farWords, history, leadDraft, needLine, openWords, pageRows, rowName, SPEC_ROWS, specPage, workChip } from "./session-spec";

const draft = (over: Partial<SpecDraftStatus> = {}): SpecDraftStatus => ({ draft: "update", change: "rewritten", status: "pending", landing: "unknown", review: "never", ...over });
let made = 0;
const row = (...drafts: Partial<SpecDraftStatus>[]): SessionSpecRow => ({ key: `r${++made}`, id: `§app.cart/r${made}`, title: "Save", drafts: drafts.map(draft) });
const rows = (n: number, over: Partial<SpecDraftStatus> = {}) => Array.from({ length: n }, () => row(over));
const group = (key: string, list: SessionSpecRow[], over: Partial<SessionSpecGroup> = {}): SessionSpecGroup => ({ projectKey: "p", project: "Shop", key, worktree: key, branch: `feat/${key}`, rows: list, ...over });

const checked = { review: "matches" } as const, landed = { landing: "landed" } as const;
const decision = { review: "differs", open: { n: 1, asks: true, far: "found" } } as const, gone = { status: "unavailable" } as const;

test("a row's first fact: the first that holds of the table, whatever is open beside it; nothing unread reads as finished", () => {
  const reviews: SpecReviewState[] = ["never", "words", "code", "review-unreadable", "code-unreadable", "matches", "differs", "unchecked"];
  const changes: (SpecChange | undefined)[] = ["added", "removed", "rewritten", "details", "reverted", "unknown", undefined];
  const said = { never: "Needs checking", words: "Words changed since its check", code: "Code changed since its check", "review-unreadable": "Couldn't read its review", "code-unreadable": "Couldn't read its code", matches: "Matches", differs: "Differs", unchecked: "Couldn't check" };
  for (const review of reviews) for (const open of [undefined, decision.open, { n: 2, far: "left" } as const]) for (const landing of ["landed", "unknown", "unreadable"] as const)
    for (const status of ["pending", "conflict", "current", "unavailable"] as const) for (const change of changes) {
      const d = draft({ review, landing, status, change, open }), { label, note } = draftState(d);
      const expected = landing === "landed" ? "Landed" : status === "unavailable" ? "Draft unavailable" : change === "reverted" && review === "never" ? "" : said[review];
      assert.equal(label, expected, JSON.stringify(d));
      // A closed row never calls a landed promise a draft.
      if (landing === "landed") assert.doesNotMatch(`${label} ${note ?? ""}`, /draft/i);
    }
  assert.equal(draftState(draft({ review: "differs", settled: true })).label, "Differs · settled since");
  assert.equal(draftState(draft({ review: "differs", settled: true, ...landed })).label, "Landed");
  assert.equal(draftState({ ...draft(), review: undefined }).label, "Needs checking", "no word on it is no review");
});

test("a row's second fact: a decision, else how far the one that has got least far is; nothing with none open", () => {
  const says = (open: SpecDraftStatus["open"]) => openWords(open)?.label;
  assert.equal(says(undefined), undefined);
  assert.equal(says({ n: 3, asks: true, far: "found" }), "Decision needed");
  assert.deepEqual(SPEC_LEAST_FAR.map(far => says({ n: 1, far, round: 2, worker: "List builder" })), [
    "Dropped", "1 difference open", "1 difference open", "Left open", "Reviewed again: it still differs · round 2", "Answered, waiting for your go-ahead", "To be changed", "Being changed · List builder",
    "Changed, not reviewed again yet", "Accepted, not on the promise yet", "Open, details not on this computer"]);
  assert.equal(says({ n: 2, far: "asked" }), "2 differences open, the least far: Not answered");
  assert.equal(says({ n: 2, far: "changing" }), "2 differences open, the least far: Being changed", "a name that can't be told is left out");
  assert.deepEqual((["settled-accepted", "settled-changed", "settled-before", "not-known"] as const).map(s => farWords(s)),
    ["Accepted. On the promise's record.", "Changed and reviewed again", "Fixed before you were asked", "It isn't known whether this was applied."]);
  // Side by side, to a reader too: neither stands for the other.
  const heard = (over: Partial<SpecDraftStatus>) => rowName(row(over)).split(", ").slice(3).join(", ");
  assert.deepEqual([heard({ open: { n: 1, far: "found" } }), heard({ ...checked, open: { n: 1, far: "found" } }), heard({ ...checked, open: { n: 1, far: "left" } }), heard({ ...landed, open: { n: 1, far: "left" } }), heard(decision)],
    ["Needs checking, 1 difference open", "Matches, 1 difference open", "Matches, Left open", "Landed, Left open", "Differs, Decision needed"]);
});

test("rows go by what needs most, in recorded order within one rank, and a row with several drafts stands with its neediest", () => {
  const open = (far: (typeof SPEC_LEAST_FAR)[number]) => ({ ...checked, open: { n: 1, far } });
  const list = [row({ change: "reverted" }), row(landed), row(checked), row({ review: "differs", settled: true }), row({ review: "code" }), row({ review: "code-unreadable" }), row({ review: "unchecked" }), row({ ...landed, open: { n: 1, far: "left" } }),
    row(open("changed")), row(open("asked")), row({ status: "conflict", ...checked }), row({ nobody: true }), row(decision), row({ review: "never" }), row(landed, decision), row({ nobody: true, ...landed })];
  const block = specPage([group("a", list)]).blocks.get("a")!;
  assert.deepEqual(block.rows.map(r => list.indexOf(r)), [12, 14, 11, 15, 10, 9, 7, 8, 6, 4, 5, 13, 3, 2, 1, 0]);
  assert.equal(leadDraft(list[14]!), list[14]!.drafts[1]);
  assert.match(rowName(list[10]!), /^Save, §app\.cart\/r\d+, Changed, Matches, Draft conflict$/);
});

test("the block's sentence", () => {
  const says = (expected: string, ...list: SessionSpecRow[][]) => assert.equal(blockSentence(list.flat()), expected);
  says("6 promises changed, none checked yet.", rows(6));
  says("6 promises changed, 4 checked.", rows(4, checked), rows(2));
  says("6 promises changed, all checked.", rows(6, checked));
  says("6 promises changed, 5 checked. 1 couldn't be read.", rows(5, checked), rows(1, gone));
  says("2 promises changed, 2 checked. 1 couldn't be read.", rows(2, checked), rows(1, { ...gone, change: undefined }));
  says("6 promises changed, 6 checked.", rows(6, { ...checked, landing: "unreadable" }));
  says("2 of 6 promises landed. 3 of the other 4 are checked.", rows(2, landed), rows(3, checked), rows(1));
  says("2 of 6 promises landed. 1 of the other 4 is checked.", rows(2, landed), rows(1, checked), rows(3));
  says("2 of 6 promises landed. None of the other 4 are checked.", rows(2, landed), rows(4));
  says("2 of 6 promises landed. The other 4 are checked.", rows(2, landed), rows(4, checked));
  says("5 of 6 promises landed. The other is checked.", rows(5, landed), rows(1, checked));
  says("5 of 6 promises landed. The other isn't checked yet.", rows(5, landed), rows(1));
  says("All 6 promises landed.", rows(5, landed), rows(1, { ...landed, ...gone }));
  says("1 promise changed, not checked yet.", rows(1));
  says("1 promise changed and checked.", rows(1, { ...checked, change: "details" }));
  says("1 promise changed and landed.", rows(1, landed));
  says("3 promises changed, none checked yet. 1 needs a decision.", rows(2), rows(1, decision));
  says("No wording changed. 2 promises checked. 2 need a decision.", rows(2, { ...checked, change: undefined }), rows(2, { ...decision, change: undefined }));
  says("No wording changed, and no check is current.", rows(2, { change: undefined, review: "code" }));
  says("No wording changed.", rows(2, { change: "reverted" }));
  // A review that differs or couldn't check isn't a promise that was found in order.
  says("4 promises changed, 1 checked.", rows(1, checked), rows(1, { review: "differs", settled: true }), rows(1, { review: "unchecked" }), rows(1, { ...landed, landing: "unknown" }));
  says("2 promises changed, 1 checked. 1 couldn't be read.", rows(1, checked), rows(1, { review: "review-unreadable" }));
  // Where a review can't be read nobody knows that none was made.
  const lost = { review: "review-unreadable" } as const;
  says("2 promises changed. 1 couldn't be read.", rows(1), rows(1, lost));
  says("1 promise changed. 1 couldn't be read.", rows(1, lost));
  says("1 of 3 promises landed. 2 couldn't be read.", rows(1, landed), rows(2, lost));
  says("No wording changed. 1 couldn't be read.", rows(1, { ...lost, change: undefined }));
});

test("25 rows show whole; one more brings pages and only the filters that have rows, and a filter whose rows went reads as All", () => {
  const few = rows(SPEC_ROWS);
  assert.deepEqual([pageRows(few, "added", SPEC_ROWS).filters, pageRows(few, "added", SPEC_ROWS).shown.length, pageRows(few, "all", SPEC_ROWS).next], [[], SPEC_ROWS, 0]);
  const many = [...rows(30), ...rows(2, { change: "removed", ...decision }), ...rows(2, { change: "details" })];
  const page = pageRows(many, "all", SPEC_ROWS);
  assert.deepEqual(page.filters.map(f => [f.key, f.count]), [["all", 34], ["decision", 2], ["differs", 2], ["rewritten", 30], ["removed", 2]]);
  assert.deepEqual([page.shown.length, page.next], [25, 9]);
  assert.deepEqual([pageRows(many, "rewritten", 25).next, pageRows(many, "rewritten", 50).next], [5, 0]);
  assert.equal(pageRows(many, "added", 25).filter, "all");
});

test("only the same promise in the same project is elsewhere, and a read never hides a change", () => {
  const same = (key: string, over: Partial<SessionSpecRow> = {}): SessionSpecRow => ({ key, id: "§app.cart/total", title: "Total", drafts: [], read: "read", ...over });
  const page = specPage([group("one", [same("a", { drafts: [draft()] }), same("m", { id: "§app.cart/tax", read: "match" })]),
    group("two", [same("b"), same("n", { id: "§app.cart/sum" })]), group("other", [same("c")], { projectKey: "q" })]);
  assert.deepEqual(page.elsewhere("a").map(r => r.row.key), ["b"]);
  assert.deepEqual([[...page.blocks.keys()], page.reads, page.matches], [["one"], ["b", "n", "c"], ["m"]]);
});

test("a block is named by its branch, and has a chip only from the chat's one row for that worktree", () => {
  const g = group("shop", []);
  const tree = (path: string, branch: string) => ({ path, branch, status: "active", how: "created", exists: true, hasAgentDir: false, runningWorkers: 0, readiness: { path, branch, state: "in-progress" } }) as SessionWorktreeInfo;
  assert.equal(workChip(g, [tree("/w/shop", "feat/shop"), tree("/w/cart", "feat/cart")])?.label, "In progress");
  for (const trees of [[], [tree("/w/shop", "main")], [tree("/a/shop", "feat/shop"), tree("/b/shop", "feat/shop")], [{ ...tree("/w/shop", "feat/shop"), readiness: undefined }]])
    assert.equal(workChip(g, trees), undefined);
  assert.deepEqual([{}, { branch: undefined, detached: true as const }, { gone: true as const }, { gone: true as const, branch: undefined }, { branch: undefined }].map(over => branchName({ ...g, ...over })),
    ["feat/shop", "No branch", "feat/shop · Worktree removed", "Worktree removed", "Folder shop"]);
});

test("a branch the queue landed says Landed, also once the queue has dropped its entry; one merged by hand keeps Merged", () => {
  const base = { path: "/w/shop", branch: "feat/shop", status: "merged", merge: { target: "main", sha: "9c41e07b2", how: "detected", at: 5 }, how: "created", exists: true, hasAgentDir: false, runningWorkers: 0 };
  const entry = { state: "landed", commit: "3f2a9c1", landed: { sha: "9c41e07b2", at: "2026-12-14T18:12:00.000Z" }, notes: [] };
  const chip = (over: object, landing: "landed" | "none") => workChip(group("shop", [{ key: "a", id: "§a/b", drafts: [{ draft: "d", status: "landed", landing, review: "never" } as never] }]), [{ ...base, ...over } as unknown as SessionWorktreeInfo]);
  assert.deepEqual([chip({ queue: entry }, "landed"), chip({}, "landed"), chip({}, "none")].map(c => [c?.key, c?.label]), [["landed", "Landed"], ["landed", "Landed"], ["merged", "Merged"]]);
});

test("a removed worktree's block has no chip that only says so again, and keeps every other word", () => {
  const says = (gone: SessionWorktreeInfo["gone"], over: Partial<SessionSpecGroup> = { gone: true }) =>
    workChip(group("shop", [], over), [{ path: "/w/shop", branch: "feat/shop", status: "active", how: "created", exists: false, hasAgentDir: false, runningWorkers: 0, gone }])?.label;
  for (const gone of ["unmerged", "empty", "unknown"] as const) assert.equal(says(gone), undefined);
  assert.equal(says("merged"), "Landed · cleaned up");
  // A block that doesn't say it keeps the word.
  assert.equal(says("unmerged", {}), "Removed");
});

test("the history says each text once, each review its result and never that it asked; a tick only for the newest that matches", () => {
  const actor = "Chat", text = "## §app.cart/total — Total\n\nThe total is the sum of the items in the cart, tax included.";
  const body = "The total is the sum of the items in the cart, tax included.";
  const review = { actor, kind: "review" as const, draft: "update" };
  const detail = { read: "ok" as const, drafts: [{ ...draft(checked), before: text, after: `${text} Always.`, reason: "Tax was left out." }], events: [
    { actor, kind: "read" as const, wording: text },
    { actor, kind: "read" as const, wording: "Another passage." }, { actor, kind: "read" as const, wording: "Another  passage." },
    { actor, kind: "change" as const, draft: "update", change: "rewritten" as const },
    { actor, kind: "intent" as const, draft: "update", reason: "Tax was left out." },
    { ...review, older: "stale" as const, reason: "Words lag." }, { ...review, older: "disagreement" as const }, { ...review, older: "unchanged" as const }, { ...review, older: "updated" as const },
    { ...review, verdict: "differs" as const }, { ...review, verdict: "unchecked" as const }, { ...review, verdict: "matches" as const, counts: false as const },
    { ...review, verdict: "matches" as const, reason: "Fits." },
  ] };
  const row = { id: "§app.cart/total", title: "Total" }, lines = history(detail, row);
  assert.deepEqual(lines.map(l => [l.label, l.mark, l.wording ?? l.reason ?? ""]), [
    ["Read · requested", "none", ""], ["Read · requested", "none", "Another passage."], ["Read · requested", "none", ""], ["Changed", "none", ""],
    ["Words out of date", "none", "Words lag."], ["What was built differs", "none", ""], ["No wording change needed", "none", ""], ["Reviewed update", "none", ""],
    ["Differs", "none", ""], ["Couldn't check", "none", ""], ["Matches · doesn't count for the done mark", "none", ""], ["Matches", "check", "Fits."],
  ]);
  assert.ok(!JSON.stringify(lines.map(l => l.wording)).includes(body));
  assert.equal(history({ ...detail, drafts: [{ ...detail.drafts[0]!, review: "code" }] }, row).at(-1)?.mark, "none");
  assert.doesNotMatch(JSON.stringify(lines.map(l => l.label)), /decision/i);
  // What a review says for itself stands with who signed it off, above.
  const signed = history({ ...detail, reviews: [{ key: "s1", as: "chat", verdict: "matches", why: "Fits.", found: [] }] }, row);
  assert.deepEqual([signed.length, signed.at(-1)!.label, signed.at(-1)!.reason], [lines.length, "Matches", undefined]);
});

test("why a promise needs you: a line for each reason", () => {
  const says = (over: Partial<SpecNeed>) => needLine({ key: "n", kind: "stale", ...over });
  const stale = "The promise's words are out of date.", built = "What was built differs from the promise.", dropped = "The chat dropped the question about it.";
  assert.deepEqual([says({}), says({ kind: "disagreement" }), says({ both: true }), says({ dropped: true }), says({ kind: "disagreement", dropped: true })],
    [stale, built, `${stale}\n${built}`, `${stale}\n${dropped}`, `${built}\n${dropped}`]);
});

test("an opened row's only draft doesn't repeat its head; one of several says all of its own", () => {
  const says = (over: Partial<SpecDraftStatus>, only: boolean) => draftFacts(draft(over), only);
  assert.deepEqual(says({}, false), ["Needs checking", "Draft · pending", "No landing on record"]);
  assert.deepEqual(says({}, true), ["Draft · pending", "No landing on record"]);
  assert.deepEqual(says({ status: "conflict", ...checked, landing: "unreadable" }, true), ["Landing history not read"]);
  // Landed says nothing of the check, so the opened row does.
  assert.deepEqual(says({ ...landed, review: "code" }, true), ["Code changed since its check"]);
  assert.deepEqual(says({ ...landed, review: "differs", settled: true }, true), ["Differs · settled since"]);
  // Only its words prove the landing: the closed row says Landed, the opened one how far that goes.
  assert.deepEqual([says({ ...landed, ...checked, landedWords: true }, true), draftState(draft({ ...landed, landedWords: true })).label], [["Matches", "Landed, as far as its words show"], "Landed"]);
  assert.deepEqual(says({ draft: undefined, change: undefined, ...checked }, true), []);
  // A draft that is gone can't be compared: nobody is told to check it.
  assert.deepEqual([says({ ...landed, status: "unavailable" }, true), says({ status: "unavailable" }, false)], [["Draft unavailable"], ["Draft unavailable", "No landing on record"]]);
});

test("no class has a rule in both this tab's stylesheet and the project page's: whoever goes from one to the other has both loaded", () => {
  const classes = (file: string) => new Set(readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").match(/\.spec-[a-z0-9-]+/g));
  const project = classes("spec-tab.css");
  assert.ok(project.size > 20);
  assert.deepEqual([...classes("session-spec.css")].filter(c => project.has(c)), []);
});
