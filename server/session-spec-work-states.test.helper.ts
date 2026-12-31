// The states of a block of work with an agreed list, as the wire's own shapes: what the browser test of the Spec tab
// (session-spec-work-browser.integration.test.ts) puts in place of the server's answer, one state a test can name.
// Everything here is invented. The jumps name rows of the chat `CHAT` writes.
import { realpathSync, utimesSync } from "node:fs";
import { join } from "node:path";
import type { Page, Request } from "playwright-core";
import type { SessionWorktreeInfo } from "../shared/protocol";
import type { SessionSpecDetail, SessionSpecGroup, SessionSpecRow, SessionSpecView, SpecAgreedBlock, SpecDifference, SpecDifferenceWords, SpecDraftStatus, SpecEarlier, SpecNeed, SpecPart, SpecWork } from "../shared/session-spec";
import { MANIFEST, type Opened, repo, specHarness, write } from "./session-spec-tab-browser.test.helper";

type View = Extract<SessionSpecView, { read: "ok" }>;
export interface State { view: View; trees?: Partial<SessionWorktreeInfo>[]; busy?: boolean; workers?: { id: string; name: string; status: string; working: boolean }[] }

const day = "2026-12-14T";
const at = (clock: string) => `${day}${clock}:00.000Z`;
/** The rows of the chat every jump lands on. */
export const ROWS = { said: "a1b2c3d4", card: "c0ffee04", stopped: "dead0005", after: "beef0006", checked: "feed0007" };

const TITLES: Record<string, string> = {
  "expiry-warning": "A warning before an item expires", "quiet-hours": "Nothing buzzes at night", "daily-digest": "One notification a day",
  "weekly-email": "A weekly email lists expired items", "expiring-first": "Expiring items are pinned to the top", sort: "Sorting the pantry list",
};
const NAMES = Object.keys(TITLES);
const idOf = (name: string) => `§pantry.${name === "expiring-first" || name === "sort" ? "list" : "alerts"}/${name}`;
const row = (name: string, over: Partial<SpecDraftStatus> = {}, group = "g"): SessionSpecRow => ({ key: `${group}-${name}`, id: idOf(name), title: TITLES[name], projectId: "p1",
  drafts: [{ draft: "alerts", change: name === "weekly-email" ? "removed" : name === "sort" ? "rewritten" : "added", status: "pending", landing: "unknown", check: "never", ...over }] });
const rowsOf = (over: (name: string) => Partial<SpecDraftStatus> = () => ({})) => NAMES.map(n => row(n, over(n)));
const told = (name: string, met: "yes" | "said") => ({ reports: [{ report: `r-${name}`, name, met }] });
const reported = (name: string): Partial<SpecDraftStatus> => name === "expiring-first" || name === "sort"
  ? { ...told("List builder", "said"), first: name === "sort" ? "reworded" : "same" }
  : { ...told("Alerts builder", name === "expiry-warning" ? "said" : "yes"), first: name === "expiry-warning" ? "reworded" : name === "daily-digest" ? "added" : "same" };

const work = (over: Partial<SpecWork> = {}): SpecWork => ({ key: "w1", draft: "alerts", source: "files", agreed: { state: "ok", lines: 5, replaced: 1, at: at("14:09") },
  firstWording: { state: "present", at: at("14:20") }, division: { state: "none" }, reports: [], check: { state: "none" }, ...over });
const team: Partial<SpecWork> = { division: { state: "present", at: at("14:24") }, reports: [
  { key: "r-Alerts builder", name: "Alerts builder", promises: NAMES.slice(0, 4).map(idOf), at: at("15:10") },
  { key: "r-List builder", name: "List builder", promises: NAMES.slice(4).map(idOf), at: at("15:30") },
  { key: "r-Docs builder", name: "Docs builder", promises: [], empty: true },
] };
const check: Partial<SpecWork> = { check: { state: "present", at: at("16:30") } };
const question = (n: number, name: string, state: SpecDifference["state"] = "open", over: Partial<SpecDifference> = {}): SpecDifference => ({ q: `q${n}`, id: idOf(name), row: `g-${name}`, state, ...(state !== "open" && { at: at("16:50") }), ...over });
const card = (questions: SpecDifference[], phase: "open" | "implementing" | "done" = "open"): Partial<SpecWork> => ({ differences: { card: "al_2", phase, jump: { rowId: ROWS.card }, questions } });
const three = (...states: SpecDifference["state"][]) => ["expiry-warning", "quiet-hours", "expiring-first"].map((name, i) => question(i + 1, name, states[i] ?? "open"));

const group = (rows: SessionSpecRow[], works: SpecWork[] | undefined, over: Partial<SessionSpecGroup> = {}): SessionSpecGroup =>
  ({ projectKey: "pantry", project: "Pantry", key: "g", worktree: "pantry-expiry-alerts", branch: "feat/expiry-alerts", rows, ...(works && { works }), ...over });
const view = (groups: SessionSpecGroup[], over: Partial<View> = {}): View => ({ read: "ok", spec: "on", align: "on", endReview: "on", workers: 2, needs: [], groups, gaps: [], ...over });
const mark = (line?: string, left?: number) => ({ mark: { commit: "3f2a9c1", at: at("17:04"), ...(line && { line }), ...(left !== undefined && { left }) } });
const tree = (over: Partial<SessionWorktreeInfo>): Partial<SessionWorktreeInfo> => ({ path: "/work/pantry-expiry-alerts", branch: "feat/expiry-alerts", status: "active", how: "created", exists: true, hasAgentDir: false, runningWorkers: 0, mergeServed: true, ...over });
const progress = tree({ readiness: { state: "in-progress", at: 0 } as never }), landedTree = tree({ status: "merged", merge: { target: "main", sha: "9c41e07b2", how: "detected", at: Date.parse(at("18:12")) },
  queue: { id: "mq_1", state: "landed", commit: "3f2a9c1", notes: [], landed: { sha: "9c41e07b2", at: at("18:12") } } as never });
const landed = { landing: "landed" } as const;
/** This draft's own first landing, which its step, the optional ones and what is left open go by. */
const landedAt = (clock: string, approved: string): Partial<SpecWork> => ({ landed: { target: "main", commit: "9c41e07", at: at(clock), approvedAt: at(approved) } });
const official = landedAt("18:12", "18:10");
/** Three answers: the first and the last kept as built, the second one to be changed, and how far that got. */
const FIXED = { fixedAt: at("17:20"), worker: "Alerts builder" }, MATCHES = { step: "matches", at: at("17:40"), ...FIXED, checker: "Second checker", report: "after" } as const;
const changed = (fix?: SpecDifference["fix"], over: Partial<SpecDifference> = {}) => [question(1, "expiry-warning", "answered", { on: true }), question(2, "quiet-hours", "answered", fix ? { fix, ...over } : { on: true }), question(3, "expiring-first", "answered", { on: true })];
const ready = tree({ readiness: { state: "ready", at: 0, landing: { state: "ready", commit: "3f2a9c1" }, mark: { commit: "3f2a9c1", at: 0 } } as never });
/** A commit newer than the mark: the row reads Not marked done. */
const unmarked = tree({ readiness: { state: "ready", at: 0, notReady: "its chat hasn't marked it done" } as never });
const three3 = mark("checked; 3 differences not settled", 3);
const sinceMark = (questions: SpecDifference[]) => { const c = card(questions); return { differences: { ...c.differences!, sinceMark: true as const } }; };
/** One block with this card. */
const settling = (differences: Partial<SpecWork>, marked: Partial<SessionSpecGroup>, over: { landed?: Partial<SpecWork>; tree?: Partial<SessionWorktreeInfo>; group?: Partial<SessionSpecGroup>; rows?: (name: string) => Partial<SpecDraftStatus> } = {}): State =>
  ({ view: view([group(rowsOf(n => ({ ...reported(n), ...(over.landed && landed), ...over.rows?.(n) })), [work({ ...team, ...check, ...differences, ...over.landed })], { ...marked, ...over.group })]), trees: [over.tree ?? (over.landed ? landedTree : ready)] });
/** What a copy says was there, and earlier work of the same folder and name that landed. */
const WAS = { promises: true, firstWording: true, division: true, reports: 2, check: true, checkAt: at("16:30") } as const;
const before = (key: string, commit: string, over: Partial<SpecEarlier> = {}): SpecEarlier => ({ key, keptAt: at("12:05"), agreed: { state: "ok", lines: 5, replaced: 1 }, promises: 6, was: WAS,
  mark: { commit: "77aa001", at: at("12:00") }, landed: { target: "main", commit, at: at("12:10"), approvedAt: at("12:09") }, made: at("09:00"), ...over });
const read = (n: number): SessionSpecRow[] => Array.from({ length: n }, (_, i) => ({ key: `read-${i}`, id: `§pantry.items/part-${i}`, title: `How items are kept, part ${i + 1}`, projectId: "p1", read: "read", drafts: [] }));

const needs: SpecNeed[] = [
  { key: "n1", kind: "stopped", name: "Alerts builder", worker: "Worker 1", line: "A3", jump: { rowId: ROWS.stopped }, work: "w1", group: "g" },
  { key: "n2", kind: "waiting", work: "w1", text: "which hours count as night on a weekend?" },
  { key: "n3", kind: "nobody", id: idOf("weekly-email"), title: TITLES["weekly-email"], work: "w1", row: "g-weekly-email", group: "g", text: `${idOf("weekly-email")}: nobody, the mail service isn't in this project` },
  { key: "n4", kind: "question", id: idOf("sort"), title: TITLES.sort, card: "al_1", question: "q3", jump: { rowId: ROWS.said }, row: "g-sort", group: "g" },
];

export const STATES = {
  "list-only": { view: view([group([], [work({ firstWording: { state: "none" } })])], { workers: 0 }), trees: [progress], busy: true },
  "list-unreadable": { view: view([group([], [work({ firstWording: { state: "none" }, agreed: { state: "unreadable", why: "it is a link" } })])], { workers: 0 }), trees: [progress] },
  written: { view: view([group([...rowsOf(), ...read(2)], [work({ owed: true })])], { workers: 0 }), trees: [progress] },
  building: { view: view([group([...rowsOf(n => (n === "weekly-email" ? { nobody: true, who: `${idOf(n)}: nobody, the mail service isn't in this project`, first: "same" } : n === "sort" ? { first: "reworded" } : reported(n))), ...read(3)], [work({ ...team, reports: [{ ...team.reports![0]!, promises: NAMES.slice(0, 3).map(idOf) }, { ...team.reports![1]!, promises: [idOf("expiring-first")] }, team.reports![2]!], owed: true })])], { needs }),
    trees: [progress], busy: true, workers: [{ id: "a1", name: "Alerts builder", status: "waiting", working: false }, { id: "a2", name: "List builder", status: "running", working: true }] },
  check: { view: view([group(rowsOf(reported), [work({ ...team, ...check })])]), trees: [progress] },
  differences: { view: view([group(rowsOf(reported), [work({ ...team, ...check, ...card(three()) })])]), trees: [progress] },
  "one-answered": { view: view([group(rowsOf(reported), [work({ ...team, ...check, ...card([...three("answered"), question(4, "sort", "dropped")]) })])]), trees: [progress] },
  marked: { view: view([group(rowsOf(reported), [work({ ...team, ...check, ...card([question(1, "expiry-warning", "answered", { on: true }), question(2, "quiet-hours", "answered", { unsettled: true }), question(3, "expiring-first", "open", { unsettled: true })]) })], mark("checked; 2 differences not settled", 2))]),
    trees: [tree({ readiness: { state: "ready", at: 0, landing: { state: "ready", commit: "3f2a9c1" }, mark: { commit: "3f2a9c1", at: 0 } } as never })] },
  // What wasn't checked, as long as a real chat writes it: 230 characters.
  "marked-long": { view: view([group(rowsOf(reported), [work({ ...team, ...check })], mark("Not tapped by hand on a real phone, only in a phone-sized window; the weekly summary with no item in it; a pantry shared by two people who both change the same item; the first alert after the clocks go back; and Firefox and Safari"))]), trees: [tree({ readiness: { state: "ready", at: 0, landing: { state: "ready", commit: "3f2a9c1" }, mark: { commit: "3f2a9c1", at: 0 } } as never })] },
  "align-off": { view: view([group(rowsOf(reported), [work({ ...team, ...check, reply: { rowId: ROWS.after } })])], { align: "off" }), trees: [progress] },
  "align-off-landed": { view: view([group(rowsOf(n => ({ ...reported(n), ...landed })), [work({ ...team, ...check, reply: { rowId: ROWS.after }, ...official })], three3)], { align: "off" }), trees: [landedTree] },
  "align-off-marked": { view: view([group(rowsOf(reported), [work({ ...team, ...check, reply: { rowId: ROWS.after } })], three3)], { align: "off" }), trees: [ready] },
  "review-off": { view: view([group(rowsOf(reported), [work(team)])], { endReview: "off" }), trees: [progress] },
  landed: { view: view([group(rowsOf(n => ({ ...reported(n), ...landed })), [work({ ...team, ...check, ...card(three("answered", "open", "open").map(q => (q.state === "open" ? { ...q, unsettled: true } : q))), ...official })], mark("the phone's own notification sound"))]), trees: [landedTree] },
  kept: { view: view([group(rowsOf(() => landed), [work({ source: "kept", keptAt: at("17:05"), agreed: { state: "ok", lines: 5, replaced: 1, cut: true }, firstWording: { state: "not-kept" }, division: { state: "not-kept" }, reportsNotKept: 2, check: { state: "not-kept" }, was: WAS, ...card(three("answered", "answered", "dropped"), "done"), ...official })], { ...mark(), gone: true, landing: { target: "main", commit: "9c41e07", at: at("18:12") } })]),
    trees: [tree({ exists: false, gone: "merged" })] },
  // Past 500 promises a kept copy leaves some out, and it holds no wording.
  "kept-more": { view: view([group([...rowsOf(() => landed), { ...row("mail-setting", { change: "rewritten", ...landed }), title: "Where the mail setting was" }], [work({ source: "kept", promisesNotKept: 12, keptAt: at("17:05"), agreed: { state: "ok", lines: 5, replaced: 1, cut: true }, firstWording: { state: "not-kept" }, division: { state: "not-kept" }, reportsNotKept: 2, check: { state: "not-kept" }, was: WAS, ...card(three("answered", "answered", "dropped"), "done"), ...official })], { ...mark(), gone: true, landing: { target: "main", commit: "9c41e07", at: at("18:12") } })]),
    trees: [tree({ exists: false, gone: "merged" })] },
  unread: { view: view([group(rowsOf(n => ({ ...reported(n), first: "unknown" })), [work({ firstWording: { state: "unreadable", why: "it holds no file" }, division: { state: "unreadable", why: "it isn't text" }, check: { state: "unreadable", why: "it is 301 KB", tooLong: true },
    reports: [{ key: "r-Alerts builder", name: "Alerts builder", promises: [], unreadable: { why: "it is a link" } }], reportsUnread: { why: "there are 61, and only the first 50 are read" } })])]), trees: [progress] },
  several: { view: view([group(rowsOf(reported), [work({ ...team, ...check, ...card(three()) })]),
    group(["sort", "daily-digest"].map(n => row(n, { draft: "old-sort", check: "current", outcome: "updated" }, "h")), undefined, { key: "h", worktree: "pantry-sorting", branch: "fix/sorting" }),
    group([], [work({ key: "w9", draft: "mail", agreed: { state: "ok", lines: 1, replaced: 0 }, firstWording: { state: "none" } })], { key: "k", worktree: "post-mail", branch: "feat/mail-with-a-very-long-branch-name-that-has-to-wrap-somewhere", projectKey: "post", project: "Post" })],
    { needs: needs.slice(1, 2) }), trees: [progress], busy: true, workers: [{ id: "a2", name: "List builder", status: "running", working: true }] },
  "two-drafts": { view: view([group([...rowsOf(reported), { ...row("sort", { draft: "mail" }), key: "g-mail", id: "§pantry.mail/send", title: "Sending a list by mail" }], [work({ ...team }), work({ key: "w2", draft: "mail", agreed: { state: "ok", lines: 2, replaced: 0 }, firstWording: { state: "none" } })])]), trees: [progress] },
  "card-without-list": { view: view([group(rowsOf(), [work({ agreed: { state: "none" }, firstWording: { state: "none" }, ...card(three("answered")) })])]), trees: [progress] },
  many: { view: view([group([...rowsOf(reported), ...Array.from({ length: 28 }, (_, i): SessionSpecRow => ({ key: `m${i}`, id: `§pantry.items/kept-with-a-long-name-${i}`, title: `An item keeps its shelf, its box and its note, case ${i + 1}`, projectId: "p1",
    drafts: [{ draft: "alerts", change: i % 2 ? "added" : "rewritten", status: "pending", landing: "unknown", check: "never", ...(i % 5 ? {} : { first: "reworded" as const }) }] }))], [work({ ...team, ...check, ...card(three()) })])]), trees: [progress] },
  // Changed only by shell: the draft says what changed, and the chat's record nothing. Its longest promise is LONG_PROMISE.
  long: { view: view([group([{ ...row("how-it-warns", { change: "rewritten", first: "reworded", reports: [...["Alerts builder", "List builder", "Docs builder", "Mail builder", "Phone builder", "Second checker"].map(name => ({ report: `r-${name}`, name, met: "yes" as const }))] }), title: "How a warning is chosen, and what it says" },
    { ...row("every-word", { change: "rewritten" }), title: "Every word of the `alerts` screen" }, { ...row("put-back", { change: "reverted", first: "removed" }), title: "A list by post" }, ...rowsOf(() => ({})), ...Array.from({ length: 24 }, (_, i): SessionSpecRow => ({ key: `u${i}`, id: `§pantry.items/unrecorded-${i}`, title: `Shelf ${i + 1} keeps its own order`, projectId: "p1", drafts: [{ draft: "alerts", change: i % 3 ? "rewritten" : "added", status: "pending", landing: "unknown", check: "never" }] }))],
    [work({ ...team, ...check, reports: ["Alerts builder", "List builder", "Docs builder", "Mail builder", "Phone builder", "Second checker"].map(name => ({ key: `r-${name}`, name, promises: [idOf("how-it-warns")], at: at("15:10") })) })])]), trees: [progress] },
  // The differences come after the mark (§app.subagents-pane/spec-tab-work): the optional pair in front of Landed or after it.
  "just-marked": settling(card(three().map(q => ({ ...q, unsettled: true }))), three3),
  // As a real chat leaves it: each of them reviewed too, and the review says that it differs.
  "just-marked-reviewed": settling(card(three().map(q => ({ ...q, unsettled: true }))), three3, { rows: n => (n === "expiry-warning" || n === "quiet-hours" || n === "expiring-first" ? { check: "current", outcome: "disagreement", optional: true } : { check: "current", outcome: "updated" }) }),
  "being-changed": settling(sinceMark(changed({ step: "sent", at: at("17:10"), worker: "Alerts builder" }, { unsettled: true })), three3),
  "not-checked-again": settling(sinceMark(changed({ step: "fixed", at: at("17:20"), ...FIXED }, { unsettled: true })), three3, { tree: unmarked }),
  changed: settling(card(changed(MATCHES)), mark()),
  "changed-landed": settling(card(changed(MATCHES)), mark(), { landed: official }),
  "landed-changed": settling(card(changed(MATCHES)), mark(), { landed: landedAt("17:00", "16:55") }),
  "still-differs": settling(sinceMark([...changed({ ...MATCHES, step: "differs", over: true }), question(4, "quiet-hours", "open", { unsettled: true })]), three3, { tree: unmarked }),
  "landed-newer": settling(sinceMark(changed({ step: "fixed", at: at("17:20"), ...FIXED }, { unsettled: true })), three3, { landed: landedAt("17:08", "17:06"), tree: unmarked }),
  "said-checked": settling(card(changed({ ...MATCHES, report: "before" })), mark()),
  "all-accepted": settling(card(changed()), mark()),
  "history-unread": settling(card(changed()), mark(), { group: { landingUnread: true } }),
  "landed-no-mark": settling(card(three().map(q => ({ ...q, unsettled: true }))), {}, { landed: official }),
  // A later draft in a folder and on a branch that were used before.
  "earlier-mark": { view: view([group(rowsOf(), [work({ earlierMark: true, owed: true })], mark())]), trees: [tree({ readiness: { state: "in-progress", at: 0 } as never })] },
  "card-taken-over": { view: view([group(rowsOf(), [work({ owed: true, made: at("18:00"), differences: { card: "al_2", phase: "open", earlier: true, jump: { rowId: ROWS.card }, questions: [question(1, "expiry-warning", "answered", { on: true }), question(2, "quiet-hours", "answered", { fix: MATCHES })] } })])]), trees: [progress] },
  // The same with the first work's line above it; then two such lines above work that is itself cleaned up, one of them never landed.
  earlier: { view: view([group(rowsOf(), [work({ owed: true, made: at("18:00"), earlier: [before("e1", "9c41e07")], differences: { card: "al_2", phase: "open", earlier: true, jump: { rowId: ROWS.card }, questions: [question(1, "expiry-warning", "answered", { on: true }), question(2, "quiet-hours", "answered", { fix: MATCHES })] } })])]), trees: [progress] },
  "earlier-two": { view: view([group(rowsOf(() => landed), [work({ source: "kept", keptAt: at("17:05"), firstWording: { state: "not-kept" }, division: { state: "not-kept" }, reportsNotKept: 2, check: { state: "not-kept" }, was: WAS, made: at("15:00"), ...official,
    earlier: [before("e1", "", { mark: undefined, landed: undefined, was: { promises: true, reports: 1 }, agreed: { state: "ok", lines: 2, replaced: 0, cut: true }, promises: 1 }), before("e2", "5d20b18")] })], { ...mark(), gone: true, landing: { target: "main", commit: "9c41e07", at: at("18:12") } })]), trees: [tree({ exists: false, gone: "merged" })] },
  // Gone before any check: Built alone has a dash.
  "gone-before-check": { view: view([group(rowsOf(() => ({ status: "unavailable" })), [work({ source: "kept", keptAt: at("15:35"), firstWording: { state: "not-kept" }, division: { state: "not-kept" }, reportsNotKept: 2, was: { promises: true, firstWording: true, division: true, reports: 2 } })], { gone: true })]), trees: [tree({ exists: false, gone: "removed" as never })] },
  // The folder stands, and the list, the division, both reports and the check's report are gone from it.
  "parts-gone": { view: view([group(rowsOf(), [work({ keptAt: at("17:05"), agreed: { state: "ok", lines: 5, replaced: 1 }, firstWording: { state: "none" }, was: WAS })], mark())]), trees: [ready] },
} satisfies Record<string, State>;
export type StateName = keyof typeof STATES;

/* ---- What a section or a row asks for ---- */

const AGREED: SpecAgreedBlock[] = [
  { kind: "text", text: "# What you agreed" },
  { kind: "chat", here: true },
  { kind: "line", id: "A1", said: "said", text: '- A1. You said (a1b2c3d4): "Warn me three days before something expires."', replaced: false, jump: { rowId: ROWS.said } },
  { kind: "line", id: "A2", said: "said", text: '- A2. You said (a1b2c3d4): "Nothing should buzz at night."', replaced: false, jump: { rowId: ROWS.said } },
  { kind: "line", id: "A3", said: "accepted", text: "- A3. You accepted (b2c3d4e5, to q1 of al_1): one notification a day,\n  in place of the weekly email.", replaced: false },
  { kind: "line", id: "A4", said: "accepted", text: "- ~~A4. You accepted (b2c3d4e5): the list sorts by expiry date.~~ (replaced 2026-12-14 by A5)", replaced: true },
  { kind: "added", text: "Added 2026-12-14, after the user's reply c3d4e5f6:" },
  { kind: "line", id: "A5", said: "said", text: '- A5. You said (c3d4e5f6): "Don\'t change my sort. Just pin what\'s expiring to the top."', replaced: false, jump: { rowId: ROWS.said } },
  { kind: "left", text: "Left to us: the notification's wording, and where the night hours are read from.", body: "the notification's wording, and where the night hours are read from." },
  { kind: "needs", text: "Needs you: which hours count as night on a weekend?", body: "which hours count as night on a weekend?" },
];
const LONG = "https://example.invalid/pantry/a-very-long-address-that-never-breaks/with/many/parts/and-more-of-it-still?query=0123456789012345678901234567890123456789";
const BUILT: Record<string, string> = {
  "expiry-warning": "a job that runs once a day and collects the items that expire within 3 days, in `src/alerts/daily.ts`", "quiet-hours": "a notification between 22 and 7 makes no sound, in `src/alerts/quiet.ts`",
  "daily-digest": "everything that expires goes into one notification", "weekly-email": "the email and its setting are gone", "expiring-first": "a pinned part above the list, in `src/list/pinned.ts`", sort: "the sort leaves the pinned part alone", "how-it-warns": "the words of a warning, and the table they come from",
};
/** A worker's report as the page's rows have it: the promises it covers, met as its row says. */
const reportText = (view: View, key: string) => `# Report: ${key.slice(2)}\n\n${Object.keys(BUILT).flatMap(n => {
  const mine = view.groups.flatMap(g => g.rows).filter(r => r.id === idOf(n)).flatMap(r => r.drafts.flatMap(d => d.reports ?? [])).find(r => r.report === key);
  return mine ? [`## ${idOf(n)}\n\n- **Built**: ${BUILT[n]}.\n- **Met**: ${mine.met === "yes" ? "yes" : n === "expiry-warning" ? "yes, for items that have an expiry date" : "the first part only"}\n- **Not checked**: a real phone.\n`] : [];
}).join("\n")}`;
const CHECK = `# End check\n\nChecked at 3f2a9c1 against the agreed list.\n\n| Promise | Matches | Where it differs |\n|---|---|---|\n| ${idOf("expiry-warning")} | in part | items saved before this update have no date |\n| ${idOf("quiet-hours")} | no | the screen still lights up |\n| ${idOf("expiring-first")} | in part | pinned items have an order of their own |\n\n1. Read every line of the list.\n2. Ran the app, see ${LONG}\n\n\`\`\`sh\npnpm test  # 48 files, and a very long line that has to wrap because nothing here may scroll sideways at all\n\`\`\`\n`;
const words = (n: number, topic: string, ask: string, over: Partial<SpecDifferenceWords> = {}): SpecDifferenceWords => ({ q: `q${n}`, topic, ask,
  context: "You agreed (A1): a warning three days before anything expires. Built: only items with an expiry date get one.",
  options: [{ label: "Accept as built", tradeoff: "Older items stay quiet until you add a date. The promise will say so." }, { label: "Ask for the date", tradeoff: "Opening an older item asks when it expires." }],
  recommended: { choice: "Accept as built", why: "A guessed date would warn on the wrong day." }, ...over });
const DIFFERENCES: SpecDifferenceWords[] = [
  words(1, "Older items get no warning", "Items saved before this update have no expiry date, so they get no warning. Accept that, or ask for the date?", { answer: { text: "Accept as built", option: "Accept as built" } }),
  words(2, "Notifications at night", "At night the notification still arrives, silently, and the screen lights up. Is silent enough?", { answer: { text: "Hold it until 7, but only on weekdays" },
    context: "You agreed (A2): nothing buzzes at night. Built: it arrives without a sound.", options: [{ label: "Silent is enough", tradeoff: "The screen may light up at night. The promise will say so." }, { label: "Hold it until 7", tradeoff: "Nothing arrives at night; you read it in the morning." }],
    recommended: { choice: "Hold it until 7", why: "A lit screen can wake you too." } }),
  words(3, "Order of pinned items", "Pinned items are ordered soonest first, whatever your sort is. Keep that?", { dropped: "Pinned items follow your sort now, so nothing differs",
    context: "You agreed (A5): your sort stays, and what's expiring goes to the top. Built: the pinned items have an order of their own.", options: [{ label: "Accept as built", tradeoff: "What expires first is always on top." }, { label: "Use my sort there too", tradeoff: "You may have to look for what expires first." }] }),
  words(4, "The arrow on the `sort` button", "The arrow points the other way now. Keep that?", { dropped: "It was turned back before you saw it", context: "Nothing was agreed on the arrow." }),
];
/** One part's words, for the state on the page: they never tell another story than its rows do. */
export function partOf(ask: URLSearchParams, view: View): SpecPart {
  const lines = (n: number) => AGREED.filter(b => b.kind === "chat" || (b.kind === "line" && Number(b.id.slice(1)) <= n));
  const nobody = view.groups.some(g => g.rows.some(r => r.drafts.some(d => d.nobody)));
  switch (ask.get("part")) {
    case "agreed": return { read: "ok", part: "agreed", blocks: ask.get("work") === "w9" ? lines(1) : ["w2", "e1"].includes(ask.get("work")!) && !(ask.get("work") === "e1" && view.groups[0]!.works![0]!.earlier!.length === 1) ? lines(2) : AGREED.filter(b => b.kind !== "needs" || view.needs.some(n => n.kind === "waiting")) };
    case "division": return { read: "ok", part: "division", text: `# Division\n\n${NAMES.map(n => `- ${idOf(n)} — ${n === "weekly-email" && nobody ? "nobody, the mail service isn't in this project" : n === "sort" || n === "expiring-first" ? "List builder" : "Alerts builder"}`).join("\n")}\n` };
    case "check": return { read: "ok", part: "check", text: CHECK };
    case "report": return { read: "ok", part: "report", text: reportText(view, ask.get("report")!) };
    default: return { read: "ok", part: "differences", title: "3 places where this work differs from what you agreed", summary: "Three places differ.", questions: DIFFERENCES };
  }
}
/** A promise as long as Sova's own: many paragraphs, a list, and tables; a few places in it differ. */
const LONG_PROMISE = (now: boolean) => `The app looks once a day at everything that has a date.\n\n${Array.from({ length: 9 }, (_, i) => `**Shelf ${i + 1}.** Each shelf is read on its own, in the order you gave it, and a shelf that can't be read is named, never skipped without a word. What was read a moment ago isn't read again, so shelf ${i + 1} costs nothing when nothing on it moved.`).join("\n\n")}

What a row says depends on its item:

| State | When | Shown as |
|---|---|---|
| Expires soon | ${now ? "3 days or less are left, and it has a date" : "3 days or less are left"} | \`soon \\| {n} days\` |
| Expired | its date has passed | **Expired**, with the date |
${now ? "| No date | nobody gave it one, and it was added before this update | nothing at all, so that an old item with a name as long as strawberry-rhubarb-jam-with-vanilla stays quiet |\n" : "| Unknown | the item can't be read | a dash |\n"}| Kept | you said to keep it | nothing |

- **By hand.** You can turn a warning off for one item.
- **By shelf.** Or for a whole shelf.
- **At night.** ${now ? "Nothing arrives between 22 and 7." : "Everything arrives without a sound."}

\`\`\`html
<article class="warning" data-days="{n}">
  <h3>{item}</h3>   <!-- a name as long as strawberry-rhubarb-jam-with-vanilla wraps -->
${now ? '  <time datetime="{date}">{date}</time>' : "  <p>{date}</p>"}

  <!-- | not | a table | -->
  <button type="button">Keep It</button>
${now ? '  <button type="button">Not at Night</button>\n' : ""}</article>
\`\`\`

| Setting | Phone | Tablet | Watch | Mail | Starts as |
|---|---|---|---|---|---|
| Quiet hours | yes | yes | ${now ? "yes" : "no"} | no | 22 to 7 |
| Sound | yes | yes | no | no | off |

${Array.from({ length: 5 }, (_, i) => `Rule ${i + 1} of the same kind holds for every other place, and says so there: a rule is written once, where it is used first, and only named elsewhere.`).join("\n\n")}`;
/** One table of 60 rows, a dozen of them changed, as a promise that lists words is; then one with no change of its own. */
const WORDS_TABLE = (now: boolean) => `| Where | Words |\n|---|---|\n${Array.from({ length: 60 }, (_, i) => `| Place ${i + 1} | ${now && i % 5 === 4 ? `new words for it` : "the words shown there"} ${i + 1} |`).join("\n")}\n\n${now ? "Keys do the same everywhere, on a phone too." : "Keys do the same everywhere."}\n\n| Key | Does |\n|---|---|\n${["Enter", "Space", "Escape", "Tab", "Home"].map(k => `| ${k} | what it always did |`).join("\n")}`;
export function detailOf(view: View, key: string): SessionSpecDetail {
  const mine = view.groups.flatMap(g => g.rows).find(r => r.key === key);
  // Asked for from the view before this one.
  if (!mine) return { read: "not-read", why: "This promise is no longer in the saved record." };
  const title = `## ${mine.id} — ${mine.title}\n\n`;
  if (key === "g-mail-setting") return { read: "ok", events: [], drafts: mine.drafts };
  if (key === "g-every-word") return { read: "ok", events: [], drafts: mine.drafts.map(d => ({ ...d, before: title + WORDS_TABLE(false), after: title + WORDS_TABLE(true) })) };
  if (key === "u1") return { read: "ok", events: [], drafts: mine.drafts.map(d => ({ ...d, after: `${title}A shelf keeps the order you gave it.` })) };
  if (key === "g-put-back") return { read: "ok", events: [], drafts: mine.drafts.map(d => ({ ...d, before: `${title}Nothing goes by post.`, after: `${title}Nothing goes by post.`, firstWords: `${title}The app sends a list by post every week.` })) };
  if (view.groups.some(g => g.rows.some(r => r.key === "g-how-it-warns"))) return { read: "ok", events: [], drafts: mine.drafts.map(d => ({ ...d,
    ...(d.change !== "added" && { before: title + (d.first ? LONG_PROMISE(false) : "Every shelf had one order.") }), ...(d.change !== "removed" && { after: title + (d.first ? LONG_PROMISE(true) : "A shelf keeps the order you gave it.") }), ...(d.first && { firstWords: title + LONG_PROMISE(false) }) })) };
  return { read: "ok", events: [{ actor: "Worker 1", at: at("14:31"), draft: "alerts", kind: "change", change: "added" }, { actor: "Chat", at: at("14:35"), draft: "alerts", kind: "intent", reason: "A warning is only useful while there is time to use the item." }],
    drafts: mine.drafts.map(d => ({ ...d, ...(d.change === "added" ? {} : { before: `${title}The list sorts by name, and by nothing else.` }), ...(d.change === "removed" ? {} : { after: `${title}The app warns you 3 days before an item expires, if it has an expiry date.` }),
      ...(d.first && { firstWords: d.first === "added" ? "" : `${title}The app warns you 3 days before any item expires.` }), reason: "A warning is only useful while there is time to use the item." })) };
}

/* ---- The chat ---- */

const CHAT_ID = "019f9999-0000-7000-8000-00000000c4a7", ANSWERED_ID = "019f9999-0000-7000-8000-00000000c4a8";
/** A saved chat with every place a button goes to, and a project to say it in. Its list is a real file, for the server's own answer.
 * `answered`: a second chat, with an ordinary alignment and a card of differences, every question of both decided and neither begun. */
export function writeChat(dirs: { agentDir: string; work: string }): { path: string; root: string; draft: string; answered: string } {
  const root = join(dirs.work, "pantry"), draft = join(root, ".sova/spec/drafts/alerts");
  const claims = `# §pantry/alerts — Alerts\n\n## ${idOf("quiet-hours")} — ${TITLES["quiet-hours"]}\n\nNothing buzzes between 22 and 7.\n`;
  const record = JSON.stringify({ [idOf("quiet-hours")]: { kind: "behavior", code: ["alerts.ts"] } });
  repo(root, { ".sova/spec/manifest.json": MANIFEST, ".sova/spec/claims/pantry/alerts.md": claims, ".sova/spec/claims/pantry/alerts.json": record, "alerts.ts": "export {};\n" });
  for (const side of ["base", "spec"]) for (const [rel, text] of Object.entries({ "manifest.json": MANIFEST, "claims/pantry/alerts.md": claims, "claims/pantry/alerts.json": record })) write(join(draft, side, rel), text);
  write(join(draft, "draft.json"), JSON.stringify({ format: "sova-spec-draft/1", name: "alerts", createdAt: at("14:00"), base: { specExisted: true, claimsRoot: "claims", files: {} }, evidence: [], promotions: [] }));
  write(join(draft, "agreed.md"), `# What you agreed\n\nReplies are message ids in chat ${CHAT_ID}.\n\n- A1. You said (${ROWS.said}): "Warn me three days before something expires."\n- ~~A2. You accepted (${ROWS.said}): the list sorts by date.~~ (replaced 2026-12-14 by A1)\n- A3. You said (0badc0de): "Not in this chat."\n\nLeft to us: the wording.\n`);
  const text = (t: string) => [{ type: "text", text: t }];
  const filler = (n: number) => Array.from({ length: 14 }, (_, i) => ({ id: `f${n}${String(i).padStart(6, "0")}`, message: { role: i % 2 ? "assistant" : "user", content: text(`${i % 2 ? "Working on" : "Then do"} step ${n}.${i + 1}. `.repeat(8)) } }));
  const doc = { id: "al_2", title: "3 places where this work differs from what you agreed", summary: "Three places differ.", findings: [], approach: [], rejected: [], phase: "open", differences: { draft: "alerts" }, next: { f: 1, a: 1, x: 1, q: 4 }, rev: 1, createdAt: at("16:32"), updatedAt: at("16:32"),
    questions: DIFFERENCES.slice(0, 3).map(({ q, topic, ask, context, options, recommended }) => ({ id: q, topic, ask, context, options, recommendation: recommended, spec: idOf("quiet-hours") })) };
  const plain = { ...doc, id: "al_1", title: "Expiry alerts for the pantry", differences: undefined, questions: doc.questions.slice(0, 1) };
  const align = (id: string, d: object) => [
    { id: `${id.slice(0, 7)}a`, message: { role: "assistant", content: [{ type: "toolCall", id: `call-${id}`, name: "align", arguments: { ops: [{ op: "create" }] } }] } },
    { id, message: { role: "toolResult", toolCallId: `call-${id}`, toolName: "align", content: text("created"), details: { v: 1, doc: d, changes: [{ kind: "created" }], line: "created" } } },
  ];
  const entries: Record<string, unknown>[] = [
    { id: ROWS.said, message: { role: "user", content: text("Warn me three days before something expires. Nothing should buzz at night.") } },
    ...align("ab000001", plain),
    ...filler(1),
    { id: ROWS.stopped, type: "custom_message", customType: "subagent-complete", display: true, content: "### worker-1 (Alerts builder) — done\nSession: none\nModel: mock/m1\n\nStopped: A3. An item added today that expires today gets no warning." },
    ...filler(2),
    ...align(ROWS.card, doc),
    { id: ROWS.after, message: { role: "assistant", content: text("The check is back. Three places differ from what you agreed.") } },
    ...filler(3),
  ];
  const decided = (d: typeof doc | typeof plain) => ({ ...d, questions: d.questions.map((q, i) => ({ ...q, decision: { id: `dec-${d.id}-${i}`, text: q.options[0]!.label, ask: q.ask, chosenOption: q.options[0]!.label, basis: "stated", by: "user", recordedBy: "chat", at: at("16:50") } })) });
  const file = (id: string, all: Record<string, unknown>[]) => {
    let parent: string | null = null;
    const lines = [JSON.stringify({ type: "session", version: 3, id, timestamp: at("14:00"), cwd: root })];
    all.forEach((e, i) => {
      lines.push(JSON.stringify({ type: "message", ...e, parentId: parent, timestamp: new Date(Date.parse(at("14:01")) + i * 60_000).toISOString() }));
      parent = e.id as string;
    });
    const path = join(dirs.agentDir, "sessions", "pantry", `2026-12-14T14-00-00-000Z_${id}.jsonl`);
    write(path, lines.join("\n") + "\n");
    // Written long ago: a file that just changed may be another program's, and its chat is read-only.
    utimesSync(path, new Date(at("18:00")), new Date(at("18:00")));
    return path;
  };
  const path = file(CHAT_ID, entries), alignOn = { id: "ab000000", type: "custom", customType: "mode", data: { version: 1, active: { version: 1, mode: "normal", strict: false, minorModes: ["align", "spec"] } } };
  const answered = file(ANSWERED_ID, [alignOn, entries[0]!, ...align("ab000001", decided(plain)), ...align(ROWS.card, decided(doc)), { id: ROWS.after, message: { role: "assistant", content: text("Your answers are on the card.") } }]);
  return { path, root, draft, answered };
}

/* ---- The page ---- */

export interface Shown extends Opened { say(state: State): void; parts: string[] }
/** Registers the server and Chrome for the calling test file. `show`: the Spec tab of the chat, answering with a state;
    `say` changes the answer for the next read; `path`: another chat than the written one (`chat.answered`). */
export function workHarness() {
  const chat = {} as ReturnType<typeof writeChat>;
  const h = specHarness({ async write({ agentDir, work }) {
    Object.assign(chat, writeChat({ agentDir: realpathSync(agentDir), work }));
    return { projects: [{ root: chat.root, name: "Pantry" }] };
  } });
  // The page asks for its lists on its own: an answer still on its way when a test ends is let go, never a failure.
  const close = h.close;
  h.close = async o => {
    await o.page.unrouteAll({ behavior: "ignoreErrors" });
    await close(o);
  };
  async function show(name: StateName, width = 1440, path = chat.path): Promise<Shown> {
    let now: State = STATES[name];
    const parts: string[] = [];
    // A read answers what stood when the page asked, however late it comes: what is said after that takes another read.
    const asked = new WeakMap<Request, State>();
    const o = await h.open(width, { path, setup: async page => {
      page.on("request", request => void asked.set(request, now));
      await page.route(u => u.pathname === "/api/sessions/spec", route => {
        const ask = new URL(route.request().url()).searchParams, { view } = asked.get(route.request()) ?? now;
        if (ask.has("part")) parts.push([ask.get("part"), ask.get("work"), ask.get("report")].filter(Boolean).join(" "));
        return route.fulfill({ json: ask.has("part") ? partOf(ask, view) : ask.has("detail") ? detailOf(view, ask.get("detail")!) : view });
      });
      await page.route(u => u.pathname === "/api/insights/session", async route => {
        const body = await (await route.fetch()).json();
        return route.fulfill({ json: { ...body, worktrees: now.trees ?? [], workers: now.workers ?? [] } });
      });
      await page.route(u => u.pathname === "/api/sessions", async route => {
        const rows = await (await route.fetch()).json();
        return route.fulfill({ json: Array.isArray(rows) ? rows.map(r => (r.path === path ? { ...r, busy: !!now.busy } : r)) : rows });
      });
    } });
    await h.openSpec(o);
    return Object.assign(o, { parts, say: (state: State) => { now = state; } });
  }
  return { h, chat, show };
}
export const spec = (page: Page) => page.locator("#session-spec");
export const section = (page: Page, key: string) => spec(page).locator(`[data-section="${key}"]`).first();
export const head = (page: Page, key: string) => section(page, key).locator(".spec-fold").first();
export const opened = async (page: Page) => spec(page).locator("[data-section]").evaluateAll(all => all.filter(s => s.querySelector(".spec-fold")!.getAttribute("aria-expanded") === "true").map(s => s.getAttribute("data-section")));
export const setTheme = (page: Page, theme: string) => page.evaluate(t => document.documentElement.setAttribute("data-theme", t), theme);
