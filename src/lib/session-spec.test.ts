import { test } from "node:test";
import assert from "node:assert/strict";
import type { SessionWorktreeInfo } from "../../shared/protocol";
import type { SessionSpecGroup, SessionSpecRow, SpecChange, SpecDraftStatus } from "../../shared/session-spec";
import { blockSentence, branchName, draftFacts, draftState, history, leadDraft, pageRows, rowName, SPEC_ROWS, specPage, workChip } from "./session-spec";

const draft = (over: Partial<SpecDraftStatus> = {}): SpecDraftStatus => ({ draft: "update", change: "rewritten", status: "pending", landing: "unknown", check: "never", ...over });
let made = 0;
const row = (...drafts: Partial<SpecDraftStatus>[]): SessionSpecRow => ({ key: `r${++made}`, id: `§app.cart/r${made}`, title: "Save", drafts: drafts.map(draft) });
const rows = (n: number, over: Partial<SpecDraftStatus> = {}) => Array.from({ length: n }, () => row(over));
const group = (key: string, list: SessionSpecRow[], over: Partial<SessionSpecGroup> = {}): SessionSpecGroup => ({ projectKey: "p", project: "Shop", key, worktree: key, branch: `feat/${key}`, rows: list, ...over });

const checked = { check: "current", outcome: "updated" } as const, landed = { landing: "landed" } as const;
const decision = { check: "current", outcome: "disagreement" } as const, gone = { status: "unavailable", check: "unreadable" } as const;

test("a row's state: a standing decision first, then the landing, then the check; nothing unread reads as finished", () => {
  const checks = ["never", "words", "code", "unreadable", "unknown", "current"] as const;
  const changes: (SpecChange | undefined)[] = ["added", "removed", "rewritten", "details", "reverted", "unknown", undefined];
  for (const check of checks) for (const outcome of ["unchanged", "updated", "stale", "disagreement"] as const)
    for (const landing of ["landed", "unknown", "unreadable"] as const) for (const status of ["pending", "conflict", "current", "unavailable"] as const)
      for (const change of changes) {
        const d = draft({ check, landing, status, change, ...(check === "current" && { outcome }) });
        const { label } = draftState(d), asks = check === "current" && (outcome === "stale" || outcome === "disagreement");
        const said = JSON.stringify(d);
        assert.equal(label === "Decision needed", asks, said);
        assert.equal(label === "Landed", !asks && landing === "landed", said);
        assert.equal(label === "Checked", check === "current" && !asks && landing !== "landed" && status !== "unavailable", said);
        assert.equal(label === "Draft unavailable", !asks && landing !== "landed" && status === "unavailable", said);
        // A closed row never calls a landed promise a draft.
        if (landing === "landed") assert.doesNotMatch(`${label} ${draftState(d).note ?? ""}`, /draft/i, said);
      }
  assert.deepEqual(checks.map(check => draftState(draft({ check, outcome: "updated" })).label),
    ["Needs checking", "Words changed since its check", "Code changed since its check", "Couldn't read its code", "Needs checking", "Checked"]);
});

test("a disagreement or stale wording that is only an optional difference is checked everywhere a row's state is read; without that fact it still asks", () => {
  const outcomes = ["disagreement", "stale", "updated"] as const, works = [{ key: "w", draft: "update", source: "files", agreed: { state: "ok", lines: 1, replaced: 0 }, firstWording: { state: "none" }, division: { state: "none" }, reports: [], check: { state: "none" } }] satisfies SessionSpecGroup["works"];
  for (const optional of [true, undefined]) for (const outcome of outcomes) for (const isLanded of [true, false]) for (const listed of [true, false]) {
    const it = row({ check: "current", outcome, ...(optional && { optional }), ...(isLanded && landed) }), said = JSON.stringify([it.drafts[0], listed]);
    const asks = outcome !== "updated" && !optional, state = draftState(it.drafts[0]!);
    const label = asks ? "Decision needed" : isLanded ? "Landed" : "Checked";
    assert.deepEqual([state.label, state.tone], [label, asks ? "warn" : "ok"], said);
    assert.equal(rowName(it), `Save, ${it.id}, Changed, ${label}`, said);
    assert.equal(draftFacts(it.drafts[0]!)[0], asks ? "Decision needed" : "Checked", said);
    // The counts, the filter and the order, among rows of every other kind.
    const open = row({}), list = [row({ status: "conflict" }), open, it, ...rows(23)], block = specPage([group("a", list, listed ? { works } : {})]).blocks.get("a")!;
    assert.equal(blockSentence([it, open]), isLanded && !asks ? "1 of 2 promises landed. The other isn't checked yet." : `2 promises changed, ${asks ? "none checked yet. 1 needs a decision." : "1 checked."}`, said);
    assert.equal(block.rows.indexOf(it), asks ? 0 : 25, said);
    assert.equal(pageRows(block.rows, "all", SPEC_ROWS).filters.some(f => f.key === "decision"), asks, said);
    const drafts = [draft({ draft: "other" }), it.drafts[0]!];
    assert.equal(leadDraft({ drafts }), drafts[asks ? 1 : 0], said);
  }
  // Out of date again, it needs checking like any other.
  assert.equal(draftState(draft({ check: "code", optional: true })).label, "Code changed since its check");
});

test("rows go by what needs most, in recorded order within one rank, and a row with several drafts stands with its neediest", () => {
  const list = [row(landed), row(checked), row({ check: "code" }), row({ status: "conflict", ...checked }), row(decision), row({ check: "never" }), row(landed, decision)];
  const block = specPage([group("a", list)]).blocks.get("a")!;
  assert.deepEqual(block.rows.map(r => list.indexOf(r)), [4, 6, 3, 2, 5, 1, 0]);
  assert.equal(leadDraft(list[6]!), list[6]!.drafts[1]);
  assert.match(rowName(list[3]!), /^Save, §app\.cart\/r\d+, Changed, Checked, Draft conflict$/);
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
  says("No wording changed, and no check is current.", rows(2, { change: undefined, check: "code" }));
  says("No wording changed.", rows(2, { change: "reverted" }));
});

test("25 rows show whole; one more brings pages and only the filters that have rows, and a filter whose rows went reads as All", () => {
  const few = rows(SPEC_ROWS);
  assert.deepEqual([pageRows(few, "added", SPEC_ROWS).filters, pageRows(few, "added", SPEC_ROWS).shown.length, pageRows(few, "all", SPEC_ROWS).next], [[], SPEC_ROWS, 0]);
  const many = [...rows(30), ...rows(2, { change: "removed", ...decision }), ...rows(2, { change: "details" })];
  const page = pageRows(many, "all", SPEC_ROWS);
  assert.deepEqual(page.filters.map(f => [f.key, f.count]), [["all", 34], ["decision", 2], ["rewritten", 30], ["removed", 2]]);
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
  const chip = (over: object, landing: "landed" | "none") => workChip(group("shop", [{ key: "a", id: "§a/b", drafts: [{ draft: "d", status: "landed", landing, check: "never" } as never] }]), [{ ...base, ...over } as unknown as SessionWorktreeInfo]);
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

test("the history says each text once, ticks only a review that stands and warns on every one that asks for a decision", () => {
  const actor = "Chat", text = "## §app.cart/total — Total\n\nThe total is the sum of the items in the cart, tax included.";
  const body = "The total is the sum of the items in the cart, tax included.";
  const detail = { read: "ok" as const, drafts: [{ ...draft(checked), before: text, after: `${text} Always.`, reason: "Tax was left out." }], events: [
    { actor, kind: "read" as const, wording: text },
    { actor, kind: "read" as const, wording: "Another passage." }, { actor, kind: "read" as const, wording: "Another  passage." },
    { actor, kind: "change" as const, draft: "update", change: "rewritten" as const },
    { actor, kind: "intent" as const, draft: "update", reason: "Tax was left out." },
    { actor, kind: "review" as const, draft: "update", outcome: "stale" as const, reason: "Words lag." },
    { actor, kind: "review" as const, draft: "update", outcome: "updated" as const, reason: "Fits." },
  ] };
  const lines = history(detail, { id: "§app.cart/total", title: "Total" });
  assert.deepEqual(lines.map(l => [l.label, l.mark, l.wording ?? l.reason ?? ""]), [
    ["Read · requested", "none", ""], ["Read · requested", "none", "Another passage."], ["Read · requested", "none", ""],
    ["Changed", "none", ""], ["Stale wording, decision needed", "warn", "Words lag."], ["Reviewed update", "check", "Fits."],
  ]);
  assert.ok(!JSON.stringify(lines.map(l => l.wording)).includes(body));
  const outdated = history({ ...detail, drafts: [{ ...detail.drafts[0]!, check: "code", outcome: undefined }] }, { id: "§app.cart/total", title: "Total" });
  assert.equal(outdated.at(-1)?.mark, "none");
});

test("in the history a review that found only an optional difference says no decision is needed, and has neither mark", () => {
  const review = (outcome: "disagreement" | "stale" | "updated", optional = false) => ({ actor: "Chat", kind: "review" as const, draft: "update", outcome, ...(optional && { optional: true as const }) });
  const says = (check: SpecDraftStatus["check"], ...events: ReturnType<typeof review>[]) => history({ read: "ok", events, drafts: [draft({ check })] }, { id: "§a/b" }).map(l => [l.label, l.mark]);
  const old = ["Implementation differs, decision needed", "warn"], open = ["Implementation differs", "none"];
  for (const check of ["current", "code"] as const) {
    assert.deepEqual(says(check, review("disagreement", true)), [open]);
    assert.deepEqual(says(check, review("disagreement")), [old]);
    assert.deepEqual(says(check, review("disagreement"), review("disagreement", true)), [old, open], "an older one without the fact keeps its words");
    assert.deepEqual(says(check, review("stale"), review("stale", true)), [["Stale wording, decision needed", "warn"], ["Stale wording", "none"]]);
  }
  assert.deepEqual(says("current", review("disagreement", true), review("updated")), [open, ["Reviewed update", "check"]]);
});

test("an opened row's only draft doesn't repeat its head; one of several says all of its own", () => {
  const says = (over: Partial<SpecDraftStatus>, only: boolean) => draftFacts(draft(over), only);
  assert.deepEqual(says({}, false), ["Needs checking", "Draft · pending", "No landing on record"]);
  assert.deepEqual(says({}, true), ["Draft · pending", "No landing on record"]);
  assert.deepEqual(says({ status: "conflict", ...checked, landing: "unreadable" }, true), ["Landing history not read"]);
  // Landed says nothing of the check, so the opened row does.
  assert.deepEqual(says({ ...landed, check: "code" }, true), ["Code changed since its check", "Draft · pending"]);
  assert.deepEqual(says({ draft: undefined, change: undefined, ...checked }, true), []);
});
