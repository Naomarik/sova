// The states of a block of work with an agreed list, as the wire's own shapes: what the browser test of the Spec tab
// (session-spec-work-browser.integration.test.ts) puts in place of the server's answer, one state a test can name.
// Everything here is invented. The jumps name rows of the chat `CHAT` writes. A row's second fact, the counts and both
// optional steps are made from the differences by the server's own functions, so no state can tell two stories.
import { realpathSync, utimesSync } from "node:fs";
import { join } from "node:path";
import type { Page, Request } from "playwright-core";
import type { SessionWorktreeInfo } from "../shared/protocol";
import { SPEC_LEAST_FAR, type SessionSpecDetail, type SessionSpecGroup, type SessionSpecRow, type SessionSpecView, type SpecActivity, type SpecAgreedBlock, type SpecDifferenceEntry, type SpecDifferenceList, type SpecDifferenceState, type SpecDifferenceText, type SpecDifferenceWhole, type SpecDraftStatus, type SpecEarlier, type SpecNeed, type SpecPart, type SpecResultSaid, type SpecReviewProgress, type SpecSignOff, type SpecWork } from "../shared/session-spec";
import { countResults, optionalSteps } from "./session-spec-record";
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
const nameOf = (id: string) => id.split("/")[1]!;

/* ---- Differences ---- */

const SETTLED: readonly SpecDifferenceState[] = ["settled-accepted", "settled-changed", "settled-before", "settled-mistake", "not-known"];
const NOT_PUT: readonly SpecDifferenceState[] = ["found", "dropped", "elsewhere", "settled-before"];
/** A difference on a promise of `TITLES`. With no `q` it is on no card. */
const gap = (n: number, name: string, state: SpecDifferenceState = "asked", over: Partial<SpecDifferenceEntry> = {}): SpecDifferenceEntry =>
  ({ key: `d${n}`, ...(!["found", "elsewhere", "settled-before"].includes(state) && { q: `q${n}` }), id: idOf(name), ...(TITLES[name] && { row: `g-${name}` }), state, round: state === "still" ? 2 : 1, ...(!NOT_PUT.includes(state) && { put: true as const }), ...over });
const three = (...states: SpecDifferenceState[]) => ["expiry-warning", "quiet-hours", "expiring-first"].map((name, i) => gap(i + 1, name, states[i] ?? "asked"));
const said = (n: number, topic: string, name: string, over: Partial<SpecDifferenceText> = {}): Omit<SpecDifferenceText, "key" | "rounds"> => ({ topic, agreed: "A warning three days before anything expires (A1).", built: "Only items with an expiry date get a warning.",
  why: "Items saved before this update have no date, and a guessed one would warn on the wrong day.", question: { ask: `Is that fine for ${TITLES[name]?.toLowerCase() ?? name}?`, options: [{ label: "Accept as built", tradeoff: "Older items stay quiet until you add a date. The promise will say so." }, { label: "Ask for the date", tradeoff: "Opening an older item asks when it expires." }] }, ...over });
const SAID: Record<number, ReturnType<typeof said>> = {
  1: said(1, "Older items get no warning", "expiry-warning", { question: { ask: "Items saved before this update have no expiry date, so they get no warning. Accept that, or ask for the date?", options: [{ label: "Accept as built", tradeoff: "Older items stay quiet until you add a date. The promise will say so." }, { label: "Ask for the date", tradeoff: "Opening an older item asks when it expires." }] } }),
  2: said(2, "Notifications at night", "quiet-hours", { agreed: "Nothing buzzes at night (A2).", built: "It arrives without a sound, and the screen lights up.", why: "The phone lights its screen for every notification, silent or not.", cost: "Holding them needs a second job that runs at 7.",
    question: { ask: "At night the notification still arrives, silently, and the screen lights up. Is silent enough?", options: [{ label: "Silent is enough", tradeoff: "The screen may light up at night. The promise will say so." }, { label: "Hold it until 7", tradeoff: "Nothing arrives at night; you read it in the morning." }] } }),
  3: said(3, "Order of pinned items", "expiring-first", { agreed: "Your sort stays, and what's expiring goes to the top (A5).", built: "The pinned items have an order of their own.", why: "A pinned part sorted by name hides what expires first.",
    question: { ask: "Pinned items are ordered soonest first, whatever your sort is. Keep that?", options: [{ label: "Accept as built", tradeoff: "What expires first is always on top." }, { label: "Use my sort there too", tradeoff: "You may have to look for what expires first." }] } }),
  4: said(4, "The arrow on the `sort` button", "sort", { agreed: "Nothing was agreed on the arrow.", built: "The arrow points the other way.", why: "It was turned with the rest of the icons.", question: { ask: "The arrow points the other way now. Keep that?", options: [{ label: "Keep it", tradeoff: "It says which way the list runs." }, { label: "Turn it back", tradeoff: "It says what a press will do." }] } }),
};
const ANSWERS: Record<number, string> = { 2: "Hold it until 7, but only on weekdays" };
const FIXER = "Alerts builder", REVIEWER = "Second reviewer";
/** Its words and rounds, as its state has them. */
export function textOf(e: SpecDifferenceEntry): SpecDifferenceText {
  const n = Number(e.key.slice(1)), base = SAID[n] ?? said(n, `A name too long for its shelf, case ${n}`, nameOf(e.id ?? "/sort")), asked = !!e.q;
  if (e.state === "elsewhere") return { key: e.key, rounds: [{ n: 1 }] };
  const change = ["to-change", "changing", "changed", "still", "settled-changed"].includes(e.state), option = base.question!.options[change ? 1 : 0]!.label;
  const answer = (released = true) => ({ answer: { text: ANSWERS[n] ?? option, ...(!ANSWERS[n] && { option }), at: at("16:50"), choice: change ? "change" as const : "accept" as const, released, from: asked ? "card" as const : "reply" as const } });
  const fixed = { fixed: { at: at("17:20"), worker: FIXER } }, reviewed = (settled: boolean) => ({ reviewed: { at: at("17:40"), reviewer: REVIEWER, settled, ...(!settled && { found: "On a tablet the screen still lights up." }) } });
  const last = { found: {}, asked: {}, left: {}, still: {}, dropped: {}, elsewhere: {}, waiting: answer(false), "to-change": answer(), changing: answer(), changed: { ...answer(), ...fixed }, accepted: answer(),
    "settled-accepted": answer(), "settled-changed": { ...answer(), ...fixed, ...reviewed(true) }, "settled-before": { ...fixed, ...reviewed(true) }, "settled-mistake": { reviewed: { at: at("17:40"), reviewer: REVIEWER, settled: true, mistaken: true as const, why: "The items without a date were added by the test itself" } }, "not-known": { answer: { ...answer().answer, released: undefined } } }[e.state];
  const { topic, question, ...rest } = base;
  return { key: e.key, ...(asked && { topic, question }), ...(e.older ? {} : rest), ...(e.state === "dropped" && { dropped: n === 4 ? "" : "Pinned items follow your sort now, so nothing differs" }),
    rounds: [...Array.from({ length: e.round - 1 }, (_, i) => ({ n: i + 1, ...answer(), ...fixed, ...reviewed(false) })), { n: e.round, ...last }] };
}
const card = (list: SpecDifferenceEntry[], phase: "open" | "implementing" | "done" = "open"): SpecDifferenceList => ({ cards: [{ card: "al_2", phase, jump: { rowId: ROWS.card } }], list, jump: { rowId: ROWS.card } });
/** With alignment cards off: in the chat's reply. */
const inReply = (list: SpecDifferenceEntry[]): SpecDifferenceList => ({ cards: [], list: list.map(({ q: _, ...d }) => d), jump: { rowId: ROWS.after } });
/** Found, and put to nobody yet. */
const onlyFound = (list: SpecDifferenceEntry[]): SpecDifferenceList => ({ cards: [], list: list.map(({ q: _, put: __, ...d }) => ({ ...d, state: "found" })) });

/* ---- Rows ---- */

const row = (name: string, over: Partial<SpecDraftStatus> = {}, group = "g"): SessionSpecRow => ({ key: `${group}-${name}`, id: idOf(name), title: TITLES[name], projectId: "p1",
  drafts: [{ draft: "alerts", change: name === "weekly-email" ? "removed" : name === "sort" ? "rewritten" : "added", status: "pending", landing: "unknown", review: "never", ...over }] });
const rowsOf = (over: (name: string) => Partial<SpecDraftStatus> = () => ({})) => NAMES.map(n => row(n, over(n)));
const LIST = "List builder", held = (name: string) => (name === "expiring-first" || name === "sort" ? LIST : FIXER);
/** What a builder recorded: a part, a partial, one not recorded, the rest met as a whole. */
const RESULTS: Record<string, SpecResultSaid[]> = { "expiry-warning": [{ name: FIXER, said: "met", part: "for items that have an expiry date" }], "quiet-hours": [{ name: FIXER, said: "partly" }], "daily-digest": [{ name: FIXER, said: "met" }], "weekly-email": [{ name: FIXER, said: "met" }], "expiring-first": [], sort: [{ name: LIST, said: "met" }] };
const allMet = (name: string): SpecResultSaid[] => [{ name: held(name), said: "met" }];
const worked = (name: string, results = allMet(name)): Partial<SpecDraftStatus> => ({ reports: [{ report: `r-${held(name)}`, name: held(name) }], ...(results.length && { results }), first: name === "expiry-warning" || name === "sort" ? "reworded" : name === "daily-digest" ? "added" : "same" });
/** The rows once reviewers looked at them all, by what they found and how far each of it is. `asks`: promises with one that asks. */
const reviewedRows = (list: readonly SpecDifferenceEntry[], over: (name: string) => Partial<SpecDraftStatus> = () => ({}), asks: readonly string[] = []) => rowsOf(name => {
  const mine = list.filter(d => d.id === idOf(name) && !d.older), open = mine.filter(d => !SETTLED.includes(d.state)), far = (d: SpecDifferenceEntry) => (SPEC_LEAST_FAR as readonly SpecDifferenceState[]).indexOf(d.state);
  const least = [...open].sort((a, b) => far(a) - far(b))[0];
  return { ...worked(name), review: mine.some(d => d.state === "changed") ? "code" : open.length ? "differs" : "matches",
    ...(least && { open: { n: open.length, far: least.state, ...(asks.includes(name) && { asks: true as const }), ...(least.round > 1 && { round: least.round }), ...(least.state === "changing" && least.worker && { worker: least.worker }) } }), ...over(name) };
});

/* ---- Works ---- */

const work = (over: Partial<SpecWork> = {}): SpecWork => ({ key: "w1", draft: "alerts", source: "files", agreed: { state: "ok", lines: 5, replaced: 1, at: at("14:09") },
  firstWording: { state: "present", at: at("14:20") }, division: { state: "none" }, reports: [], ...over });
const team: Partial<SpecWork> = { division: { state: "present", at: at("14:24") }, reports: [
  { key: `r-${FIXER}`, name: FIXER, promises: NAMES.slice(0, 4).map(idOf), at: at("15:10") },
  { key: `r-${LIST}`, name: LIST, promises: NAMES.slice(4).map(idOf), at: at("15:30") },
  { key: "r-Docs builder", name: "Docs builder", promises: [], empty: true },
], team: [{ name: FIXER, report: `r-${FIXER}`, promises: 4, met: 4 }, { name: LIST, report: `r-${LIST}`, promises: 2, met: 2 }, { name: "Docs builder", report: "r-Docs builder", promises: 0 }], results: { whole: 6, any: 6, of: 6 } };
const halfway: Partial<SpecWork> = { ...team, team: [{ name: FIXER, report: `r-${FIXER}`, promises: 4, met: 2 }, { name: LIST, report: `r-${LIST}`, promises: 2, met: 1 }, { name: "Mail builder", promises: 1 }, { name: "Docs builder", report: "r-Docs builder", promises: 0 }], results: countResults(NAMES.map(n => RESULTS[n]!)) };
/** The end check over 6 promises, 5 agreed lines and the journey, all of it looked at but what `over` says. */
const progress = (over: Partial<SpecReviewProgress> = {}): SpecReviewProgress => ({ state: "done", begun: true, done: 12, of: 12, promises: { matches: 6, differs: 0, unchecked: 0 }, again: 0,
  groups: [{ n: 1, promises: 4, reviewed: 4, reviewers: [{ name: "Alerts reviewer", state: "ended" }] }, { n: 2, promises: 2, reviewed: 2, reviewers: [{ name: "List reviewer", state: "ended" }] }],
  lines: { done: 5, of: 5, open: [] }, links: { done: 3, of: 3 }, journey: { state: "matches", key: "s-journey" }, summary: true, at: at("16:30"), ...over });
/** The same counted from the rows. */
const counted = (rows: readonly SessionSpecRow[]): SpecReviewProgress => {
  const of = (...states: string[]) => rows.filter(r => states.includes(r.drafts[0]!.review!)).length, again = of("code", "words");
  return progress({ promises: { matches: of("matches"), differs: of("differs"), unchecked: of("unchecked") }, ...(again && { state: "owed" as const, once: true as const, done: 12 - again, again }) });
};
const owed = progress({ state: "owed", begun: undefined, done: 0, promises: { matches: 0, differs: 0, unchecked: 0 }, groups: undefined, lines: { done: 0, of: 5, open: [] }, links: undefined, journey: { state: "never" }, summary: undefined, at: undefined });
const running = progress({ state: "running", done: 6, promises: { matches: 3, differs: 1, unchecked: 0 },
  groups: [{ n: 1, promises: 2, reviewed: 2, area: "alerts", reviewers: [{ name: "Alerts reviewer", state: "between" }] }, { n: 2, promises: 2, reviewed: 2, area: "alerts", reviewers: [{ name: "Second alerts reviewer", state: "running" }], tooLarge: "one promise rests on the whole notification code, and reading it takes more than one reviewer has room for" }, { n: 4, promises: 2, reviewed: 0, waits: true, reviewers: [] }],
  lines: { done: 2, of: 5, open: [{ line: "A2", key: "s-A2", state: "differs" }, { line: "A3", key: "s-A3", state: "never" }, { line: "A4", key: "s-A4", state: "never" }, { line: "A5", key: "s-A5", state: "never" }] }, links: { done: 0, of: 3 }, journey: { state: "never" }, summary: undefined });

const landedAt = (clock: string, approved: string): NonNullable<SpecWork["landed"]> => ({ target: "main", commit: "9c41e07", at: at(clock), approvedAt: at(approved) });
/** This draft's own first landing, which its step, the optional ones and what is left open go by. */
const official: Partial<SpecWork> = { landed: landedAt("18:12", "18:10") };
/** A work's differences with both optional steps as the server ticks and places them. */
const settling = (differing: SpecDifferenceList, o: { over?: boolean; landed?: SpecWork["landed"]; unread?: boolean } = {}): Pick<SpecWork, "differing" | "steps" | "landed"> => {
  const steps = optionalSteps({ list: differing, texts: differing.list.map(textOf) }, { over: !!o.over || !!o.landed, approvedAt: o.landed?.approvedAt ?? null, known: !o.unread });
  return { differing, ...(steps && { steps }), ...(o.landed && { landed: o.landed }) };
};
const group = (rows: SessionSpecRow[], works: SpecWork[] | undefined, over: Partial<SessionSpecGroup> = {}): SessionSpecGroup =>
  ({ projectKey: "pantry", project: "Pantry", key: "g", worktree: "pantry-expiry-alerts", branch: "feat/expiry-alerts", rows, ...(works && { works }), ...over });
const view = (groups: SessionSpecGroup[], over: Partial<View> = {}): View => ({ read: "ok", revision: "1", spec: "on", align: "on", endReview: "on", workers: 2, needs: [], groups, gaps: [], ...over });
const mark = (note?: string) => ({ mark: { commit: "3f2a9c1", at: at("17:04"), ...(note && { note }) } });
const tree = (over: Partial<SessionWorktreeInfo>): Partial<SessionWorktreeInfo> => ({ path: "/work/pantry-expiry-alerts", branch: "feat/expiry-alerts", status: "active", how: "created", exists: true, hasAgentDir: false, runningWorkers: 0, mergeServed: true, ...over });
const inProgress = tree({ readiness: { state: "in-progress", at: 0 } as never }), landedTree = tree({ status: "merged", merge: { target: "main", sha: "9c41e07b2", how: "detected", at: Date.parse(at("18:12")) },
  queue: { id: "mq_1", state: "landed", commit: "3f2a9c1", notes: [], landed: { sha: "9c41e07b2", at: at("18:12") } } as never });
const landed = { landing: "landed" } as const;
const ready = tree({ readiness: { state: "ready", at: 0, landing: { state: "ready", commit: "3f2a9c1" }, mark: { commit: "3f2a9c1", at: 0 } } as never });
/** A commit newer than the mark: the row reads Not marked done. */
const unmarked = tree({ readiness: { state: "ready", at: 0, notReady: "its chat hasn't marked it done" } as never });
/** What it came to beside the promises' own results. */
const over = (r: SpecReviewProgress, list: readonly SpecDifferenceEntry[]): SpecReviewProgress =>
  ({ ...r, promises: { ...r.promises, ...(!list.length && r.promises.matches === 6 && { all: true as const }), ...(list.some(d => d.state.startsWith("settled")) && { settled: true as const }) } });
/** One block whose review is done, with these differences. `cards: false`: in the reply. */
const reviewedState = (list: SpecDifferenceEntry[], o: { marked?: boolean; note?: string; landed?: SpecWork["landed"]; tree?: Partial<SessionWorktreeInfo>; group?: Partial<SessionSpecGroup>; differing?: SpecDifferenceList; rows?: (name: string) => Partial<SpecDraftStatus>; asks?: string[]; needs?: SpecNeed[]; view?: Partial<View> } = {}): State => {
  const rows = reviewedRows(list, n => ({ ...(o.landed && landed), ...o.rows?.(n) }), o.asks), differing = o.differing ?? (list.length ? card(list) : undefined);
  return { view: view([group(rows, [work({ ...team, review: over(counted(rows), list), ...(differing && settling(differing, { over: o.marked, landed: o.landed, unread: o.group?.landingUnread })), ...(o.landed && { landed: o.landed }) })], { ...((o.marked || o.note) && mark(o.note)), ...o.group })], { needs: o.needs ?? [], ...o.view }),
    trees: [o.tree ?? (o.landed ? landedTree : o.marked ? ready : inProgress)] };
};
const done = { marked: true } as const, main = official.landed;
/** Three answers: the first and the last kept as built, the second one to be changed, and how far that got. */
const changed = (state: SpecDifferenceState, over: Partial<SpecDifferenceEntry> = {}) => [gap(1, "expiry-warning", "settled-accepted"), gap(2, "quiet-hours", state, over), gap(3, "expiring-first", "settled-accepted")];
/** What a copy says was there, and earlier work of the same folder and name that landed. */
const WAS = { promises: true, firstWording: true, division: true, reports: 2, check: true, checkAt: at("16:30") } as const;
const KEPT: Partial<SpecWork> = { source: "kept", keptAt: at("17:05"), agreed: { state: "ok", lines: 5, replaced: 1, cut: true }, firstWording: { state: "not-kept" }, division: { state: "not-kept" }, reportsNotKept: 2, was: WAS };
const before = (key: string, commit: string, over: Partial<SpecEarlier> = {}): SpecEarlier => ({ key, keptAt: at("12:05"), agreed: { state: "ok", lines: 5, replaced: 1 }, promises: 6, was: WAS, review: progress(),
  mark: { commit: "77aa001", at: at("12:00") }, landed: { target: "main", commit, at: at("12:10"), approvedAt: at("12:09") }, made: at("09:00"), ...over });
const read = (n: number): SessionSpecRow[] => Array.from({ length: n }, (_, i) => ({ key: `read-${i}`, id: `§pantry.items/part-${i}`, title: `How items are kept, part ${i + 1}`, projectId: "p1", read: "read", drafts: [] }));

const needs: SpecNeed[] = [
  { key: "n1", kind: "stopped", name: "Alerts builder", worker: "Worker 1", line: "A3", text: "An item added today that expires today: one warning at once, or none?", jump: { rowId: ROWS.stopped }, work: "w1", group: "g" },
  { key: "n2", kind: "waiting", work: "w1", text: "which hours count as night on a weekend?" },
  { key: "n3", kind: "nobody", id: idOf("weekly-email"), title: TITLES["weekly-email"], work: "w1", row: "g-weekly-email", group: "g", text: `${idOf("weekly-email")}: nobody, the mail service isn't in this project` },
  { key: "n4", kind: "question", id: idOf("sort"), title: TITLES.sort, card: "al_1", question: "q3", jump: { rowId: ROWS.said }, row: "g-sort", group: "g" },
];

const CREW = ["Alerts builder", "List builder", "Docs builder", "Mail builder", "Phone builder", "Second builder"];
/** Every first fact of a row, and every second one beside it. */
const EVERY: [string, Partial<SpecDraftStatus>][] = [
  ["decide", { review: "differs", open: { n: 1, far: "found", asks: true } }], ["dropped", { review: "never", open: { n: 2, far: "dropped", asks: true } }], ["nobody", { nobody: true }],
  ["conflict", { status: "conflict", review: "matches" }], ["found", { review: "never", open: { n: 1, far: "found" } }], ["left", { ...landed, open: { n: 1, far: "left" } }],
  ["still", { review: "differs", open: { n: 2, far: "still", round: 2 } }], ["waiting", { review: "differs", open: { n: 1, far: "waiting" } }], ["to-change", { review: "differs", open: { n: 1, far: "to-change" } }],
  ["changing", { review: "differs", open: { n: 1, far: "changing", worker: FIXER } }], ["changed", { review: "code", open: { n: 1, far: "changed" } }], ["accepted", { review: "words", open: { n: 1, far: "accepted" } }],
  ["elsewhere", { review: "matches", open: { n: 1, far: "elsewhere" } }], ["unchecked", { review: "unchecked" }], ["unavailable", { status: "unavailable" }], ["review-unreadable", { review: "review-unreadable" }],
  ["code-unreadable", { review: "code-unreadable" }], ["words", { review: "words" }], ["code", { review: "code", updating: true }], ["never", { review: "never" }], ["settled", { review: "differs", settled: true }],
  ["matches", { review: "matches" }], ["current", { review: "matches", status: "current" }], ["landed", landed], ["reverted", { change: "reverted" }],
];
const everyRow = EVERY.map(([name, over], i): SessionSpecRow => ({ ...row(name, { change: i % 3 ? "rewritten" : "added", ...over }), title: `Case ${i + 1}, a shelf keeps the order you gave it (${name})` }));
/** Every state a difference can have, in the server's order. */
const EVERY_GAP: SpecDifferenceEntry[] = (["asked", "left", "still", "waiting", "accepted", "to-change", "changing", "changing", "changed", "settled-accepted", "settled-changed", "dropped", "not-known", "found", "elsewhere", "settled-before", "settled-before", "settled-mistake"] as const)
  .map((state, i) => gap(i + 1, NAMES[i % NAMES.length]!, state, { ...(i === 6 && { worker: FIXER }), ...(state === "not-known" && { older: true as const }), ...(state === "found" && { id: "§pantry/alerts", row: undefined, line: "A3" }) }));

export const STATES = {
  "list-only": { view: view([group([], [work({ firstWording: { state: "none" } })])], { workers: 0 }), trees: [inProgress], busy: true },
  "list-unreadable": { view: view([group([], [work({ firstWording: { state: "none" }, agreed: { state: "unreadable", why: "it is a link" } })])], { workers: 0 }), trees: [inProgress] },
  written: { view: view([group([...rowsOf(), ...read(2)], [work({ review: owed })])], { workers: 0 }), trees: [inProgress] },
  building: { view: view([group([...rowsOf(n => ({ ...worked(n, n === "sort" ? [...RESULTS.sort!, { name: "Mail builder", said: "stopped", on: "A3" }] : RESULTS[n]), ...(n === "weekly-email" && { nobody: true as const, who: `${idOf(n)}: nobody, the mail service isn't in this project`, reports: undefined, results: undefined, first: "same" as const }) })), ...read(3)],
    [work({ ...halfway, review: owed })])], { needs }), trees: [inProgress], busy: true, workers: [{ id: "a1", name: FIXER, status: "waiting", working: false }, { id: "a2", name: LIST, status: "running", working: true }] },
  // Everything built, nobody has looked yet.
  owed: { view: view([group(rowsOf(n => worked(n)), [work({ ...team, review: owed })])]), trees: [inProgress] },
  reviewing: { view: view([group(rowsOf(n => ({ ...worked(n), ...(["expiry-warning", "daily-digest", "weekly-email"].includes(n) ? { review: "matches" as const } : n === "quiet-hours" ? { review: "differs" as const, open: { n: 1, far: "found" as const } } : {}) })), [work({ ...team, review: running, differing: onlyFound([gap(2, "quiet-hours")]) })])]),
    trees: [inProgress], workers: [{ id: "a3", name: "Second alerts reviewer", status: "running", working: true }] },
  "reviewing-one": { view: view([group(rowsOf(n => worked(n)), [work({ ...team, review: { ...running, done: 0, promises: { matches: 0, differs: 0, unchecked: 0 }, groups: undefined, reviewer: { name: "The reviewer", state: "running" }, links: undefined, lines: { done: 0, of: 5, open: ["A1", "A2", "A3", "A5"].map(line => ({ line, key: `s-${line}`, state: "never" as const })) } } })])]), trees: [inProgress] },
  /** Everything has its result: one couldn't be checked, nothing differs. */
  check: reviewedState([], { rows: n => (n === "sort" ? { review: "unchecked" } : {}) }),
  "all-match": reviewedState([]),
  // A follow-up, all of it as agreed: one of its promises still lists what earlier work left open.
  "earlier-open": { view: view([group(rowsOf(n => ({ ...worked(n), review: "matches", ...(n === "quiet-hours" && { open: { n: 1, far: "found" as const } }) })), [work({ ...team, review: progress({ promises: { matches: 6, differs: 0, unchecked: 0, earlier: 1 } }) })], mark())]),
    trees: [tree({ readiness: { state: "ready", at: 0, landing: { state: "ready", commit: "3f2a9c1" }, mark: { commit: "3f2a9c1", at: 0, reviewed: { matches: 6, differs: 0, unchecked: 0, open: 0, earlier: 1 } } } as never })] },
  // Found, and the chat still decides what to mend: nothing is put to anybody.
  found: reviewedState(three(), { differing: onlyFound(three()), rows: n => (["expiry-warning", "quiet-hours", "expiring-first"].includes(n) ? { open: { n: 1, far: "found" } } : {}) }),
  differences: reviewedState(three()),
  "one-answered": reviewedState([...three("waiting"), gap(4, "sort", "dropped")], { asks: ["sort"], needs: [{ key: "n9", kind: "disagreement", dropped: true, id: idOf("sort"), title: TITLES.sort, jump: { rowId: ROWS.card }, row: "g-sort", group: "g" }] }),
  marked: reviewedState(three("settled-accepted", "accepted"), done),
  // What wasn't checked, as long as a real chat writes it: 230 characters.
  "marked-long": reviewedState([], { ...done, note: "Not tapped by hand on a real phone, only in a phone-sized window; the weekly summary with no item in it; a pantry shared by two people who both change the same item; the first alert after the clocks go back; and Firefox and Safari" }),
  "every-row": { view: view([group(everyRow, [work({ ...team, review: progress({ state: "owed", done: 8, again: 3, promises: { matches: 3, differs: 2, unchecked: 1 } }) })])]), trees: [inProgress] },
  "every-difference": { view: view([group(rowsOf(n => ({ ...worked(n), review: "differs", open: { n: 2, far: "asked" } })), [work({ ...team, review: progress({ promises: { matches: 0, differs: 6, unchecked: 0 } }), ...settling(card(EVERY_GAP), { over: true }) })], mark())]), trees: [ready] },
  // No promise covers it and its area has no heading yet: it goes by its agreed line, or as the journey's. One more is kept on a heading.
  uncovered: reviewedState([gap(1, "expiry-warning", "found", { id: undefined, row: undefined, line: "A4" }), gap(2, "quiet-hours", "found", { id: undefined, row: undefined }), gap(3, "expiring-first", "settled-accepted", { unlanded: true, line: "A2" })],
    { ...done, rows: () => ({ review: "matches", open: undefined }), needs: [{ key: "n5", kind: "disagreement", from: ["A4"], name: "Alerts reviewer", group: "g", work: "w1" }, { key: "n6", kind: "disagreement", from: ["journey"], jump: { rowId: ROWS.said }, group: "g", work: "w1" }, { key: "n7", kind: "stale", both: true, from: ["A2", "promise"], id: idOf("sort"), title: TITLES.sort, name: "another chat", row: "g-sort", group: "g" }] }),
  // A decision that is asked at once: the words are out of date, and nothing put that to anybody.
  stale: reviewedState([gap(1, "expiry-warning", "found")], { asks: ["expiry-warning"], differing: onlyFound([gap(1, "expiry-warning")]), needs: [{ key: "n8", kind: "stale", both: true, id: idOf("expiry-warning"), title: TITLES["expiry-warning"], worker: "Worker 3", name: "Alerts reviewer", row: "g-expiry-warning", group: "g" }] }),
  "review-unread": { view: view([group(rowsOf(n => ({ ...worked(n), review: "review-unreadable" })), [work({ ...team, review: { ...owed, state: "unreadable", unread: { why: "line 14 isn't a record" } } })])]), trees: [inProgress] },
  "older-check": { view: view([group(rowsOf(n => worked(n, [])), [work({ ...team, results: undefined, team: team.team!.map(({ met: _, ...t }) => t), review: { ...owed, state: "older", report: { state: "present", at: at("16:30") } } })])]), trees: [inProgress] },
  "older-check-long": { view: view([group(rowsOf(n => worked(n, [])), [work({ ...team, review: { ...owed, state: "older", report: { state: "unreadable", why: "it is 301 KB", tooLong: true } } })])]), trees: [inProgress] },
  // The card is from before a difference had an identity.
  "older-card": reviewedState([], { ...done, differing: card([gap(1, "expiry-warning", "not-known", { older: true }), gap(2, "quiet-hours", "asked", { older: true })]) }),
  "align-off": reviewedState(three(), { differing: inReply(three()), view: { align: "off" } }),
  "align-off-marked": reviewedState(three("settled-changed"), { ...done, differing: inReply(three("settled-changed")), view: { align: "off" } }),
  "align-off-landed": reviewedState(three("settled-changed", "left", "left"), { ...done, landed: main, differing: inReply(three("settled-changed", "left", "left")), view: { align: "off" } }),
  "review-off": { view: view([group(rowsOf(n => worked(n)), [work(team)])], { endReview: "off" }), trees: [inProgress] },
  "review-off-marked": { view: view([group(rowsOf(n => worked(n)), [work(team)], mark("the phone layout"))], { endReview: "off" }), trees: [ready] },
  landed: reviewedState(three("settled-accepted", "left", "left"), { note: "the phone's own notification sound", landed: main }),
  kept: { view: view([group(rowsOf(() => landed), [work({ ...KEPT, review: progress(), ...settling(card(three("settled-accepted", "settled-changed", "settled-accepted"), "done"), { landed: main }) })], { ...mark(), gone: true, landing: { target: "main", commit: "9c41e07", at: at("18:12") } })]),
    trees: [tree({ exists: false, gone: "merged" })] },
  // Past 500 promises a kept copy leaves some out, and it holds no wording.
  "kept-more": { view: view([group([...rowsOf(() => landed), { ...row("mail-setting", { change: "rewritten", ...landed }), title: "Where the mail setting was" }], [work({ ...KEPT, promisesNotKept: 12, review: progress(), ...settling(card(three("settled-accepted", "settled-changed", "settled-accepted"), "done"), { landed: main }) })], { ...mark(), gone: true, landing: { target: "main", commit: "9c41e07", at: at("18:12") } })]),
    trees: [tree({ exists: false, gone: "merged" })] },
  unread: { view: view([group(rowsOf(n => ({ ...worked(n), first: "unknown" })), [work({ firstWording: { state: "unreadable", why: "it holds no file" }, division: { state: "unreadable", why: "it isn't text" }, review: { ...owed, state: "unreadable", unread: { why: "line 14 isn't a record" } },
    reports: [{ key: `r-${FIXER}`, name: FIXER, promises: [], unreadable: { why: "it is a link" } }], team: [{ name: FIXER, report: `r-${FIXER}`, promises: 0 }], reportsMore: 11 })])]), trees: [inProgress] },
  several: { view: view([...reviewedState(three()).view.groups,
    group(["sort", "daily-digest"].map(n => row(n, { draft: "old-sort", review: "matches" }, "h")), undefined, { key: "h", worktree: "pantry-sorting", branch: "fix/sorting" }),
    group([], [work({ key: "w9", draft: "mail", agreed: { state: "ok", lines: 1, replaced: 0 }, firstWording: { state: "none" } })], { key: "k", worktree: "post-mail", branch: "feat/mail-with-a-very-long-branch-name-that-has-to-wrap-somewhere", projectKey: "post", project: "Post" })],
    { needs: needs.slice(1, 2) }), trees: [inProgress], busy: true, workers: [{ id: "a2", name: LIST, status: "running", working: true }] },
  "two-drafts": { view: view([group([...rowsOf(n => worked(n)), { ...row("sort", { draft: "mail" }), key: "g-mail", id: "§pantry.mail/send", title: "Sending a list by mail" }], [work({ ...team }), work({ key: "w2", draft: "mail", agreed: { state: "ok", lines: 2, replaced: 0 }, firstWording: { state: "none" } })])]), trees: [inProgress] },
  "card-without-list": { view: view([group(rowsOf(), [work({ agreed: { state: "none" }, firstWording: { state: "none" }, ...settling(card(three("waiting"))) })])]), trees: [inProgress] },
  many: { view: view([group([...reviewedRows(three()), ...Array.from({ length: 28 }, (_, i): SessionSpecRow => ({ key: `m${i}`, id: `§pantry.items/kept-with-a-long-name-${i}`, title: `An item keeps its shelf, its box and its note, case ${i + 1}`, projectId: "p1",
    drafts: [{ draft: "alerts", change: i % 2 ? "added" : "rewritten", status: "pending", landing: "unknown", review: i % 7 ? "matches" : "unchecked", ...(i % 5 ? {} : { first: "reworded" as const }) }] }))], [work({ ...team, review: progress({ done: 40, of: 40, promises: { matches: 27, differs: 3, unchecked: 4 } }), ...settling(card(three())) })])]), trees: [inProgress] },
  // Changed only by shell: the draft says what changed, and the chat's record nothing. Its longest promise is LONG_PROMISE.
  long: { view: view([group([{ ...row("how-it-warns", { change: "rewritten", first: "reworded", reports: CREW.map(name => ({ report: `r-${name}`, name })), results: CREW.map(name => ({ name, said: "met" as const })) }), title: "How a warning is chosen, and what it says" },
    { ...row("every-word", { change: "rewritten" }), title: "Every word of the `alerts` screen" }, { ...row("put-back", { change: "reverted", first: "removed" }), title: "A list by post" }, ...rowsOf(() => ({})), ...Array.from({ length: 24 }, (_, i): SessionSpecRow => ({ key: `u${i}`, id: `§pantry.items/unrecorded-${i}`, title: `Shelf ${i + 1} keeps its own order`, projectId: "p1", drafts: [{ draft: "alerts", change: i % 3 ? "rewritten" : "added", status: "pending", landing: "unknown", review: "never" }] }))],
    [work({ ...team, results: { whole: 1, any: 1, of: 32 }, reports: CREW.map(name => ({ key: `r-${name}`, name, promises: [idOf("how-it-warns")], at: at("15:10") })), team: CREW.map(name => ({ name, report: `r-${name}`, promises: 1, met: 1 })) })])]), trees: [inProgress] },
  // The differences come after the mark: the optional pair in front of Landed or after it.
  "just-marked": reviewedState(three(), done),
  "to-be-released": reviewedState(three("waiting", "waiting", "waiting"), done),
  "being-changed": reviewedState(changed("changing", { worker: FIXER }), done),
  "not-reviewed-again": reviewedState(changed("changed", { worker: FIXER }), { ...done, tree: unmarked }),
  changed: reviewedState(changed("settled-changed"), done),
  "changed-landed": reviewedState(changed("settled-changed"), { ...done, landed: main }),
  "landed-changed": reviewedState(changed("settled-changed"), { ...done, landed: landedAt("17:00", "16:55") }),
  "still-differs": reviewedState(changed("still"), { ...done, tree: unmarked }),
  "landed-newer": reviewedState(changed("changed", { worker: FIXER }), { ...done, landed: landedAt("17:08", "17:06"), tree: unmarked }),
  "all-accepted": reviewedState(three("settled-accepted", "settled-accepted", "settled-accepted"), done),
  "history-unread": reviewedState(three("settled-accepted", "settled-accepted", "settled-accepted"), { ...done, group: { landingUnread: true } }),
  "landed-no-mark": reviewedState(three("left", "left", "left"), { landed: main }),
  // Landed before any review was divided, and reviewed afterwards: nothing is counted, and what is on record can be opened.
  "landed-uncounted": { view: view([group(rowsOf(() => landed), [work({ ...team, landed: main, review: progress({ state: "uncounted", begun: undefined, done: 0, of: 0, promises: { matches: 0, differs: 0, unchecked: 0 }, groups: undefined, links: undefined, summary: undefined,
    reviewer: { name: "Alerts reviewer", state: "ended" }, lines: { done: 0, of: 0, open: [{ line: "A2", key: "s-A2", state: "differs" }] } }) })])]), trees: [landedTree] },
  // A later draft in a folder and on a branch that were used before.
  "earlier-mark": { view: view([group(rowsOf(), [work({ earlierMark: true, review: owed })], mark())]), trees: [inProgress] },
  // The first work's line above it, which keeps its own Differences and Fixes; then two such lines above work that is itself cleaned up, one of them never landed.
  earlier: { view: view([group(rowsOf(), [work({ review: owed, made: at("18:00"), earlier: [before("e1", "9c41e07", { landed: main!, ...settling(card(changed("settled-changed"), "done"), { landed: main }) })] })])]), trees: [inProgress] },
  "earlier-two": { view: view([group(rowsOf(() => landed), [work({ ...KEPT, agreed: { state: "ok", lines: 5, replaced: 1 }, review: progress(), made: at("15:00"), ...official,
    earlier: [before("e1", "", { mark: undefined, landed: undefined, review: undefined, was: { promises: true, reports: 1 }, agreed: { state: "ok", lines: 2, replaced: 0, cut: true }, promises: 1 }), before("e2", "5d20b18", settling(card(three("left", "settled-accepted", "settled-accepted"), "implementing"), { landed: landedAt("12:10", "12:09") }))] })], { ...mark(), gone: true, landing: { target: "main", commit: "9c41e07", at: at("18:12") } })]), trees: [tree({ exists: false, gone: "merged" })] },
  // Gone before any check.
  "gone-before-check": { view: view([group(rowsOf(() => ({ status: "unavailable" })), [work({ ...KEPT, keptAt: at("15:35"), agreed: { state: "ok", lines: 5, replaced: 1 }, was: { promises: true, firstWording: true, division: true, reports: 2 } })], { gone: true })]), trees: [tree({ exists: false, gone: "removed" as never })] },
  // The folder stands, and the list, the division and both reports are gone from it.
  "parts-gone": { view: view([group(reviewedRows([]), [work({ keptAt: at("17:05"), agreed: { state: "ok", lines: 5, replaced: 1 }, firstWording: { state: "none" }, was: WAS, review: progress() })], mark())]), trees: [ready] },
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
  return mine ? [`## ${idOf(n)}\n\n- **Built**: ${BUILT[n]}.\n- **Chose**: ${n === "expiry-warning" ? "items with no date stay quiet, since a guess would be wrong" : "nothing beyond the promise"}.\n- **Not checked**: a real phone.\n`] : [];
}).join("\n")}`;
const CHECK = `# End check\n\nChecked at 3f2a9c1 against the agreed list.\n\n| Promise | Matches | Where it differs |\n|---|---|---|\n| ${idOf("expiry-warning")} | in part | items saved before this update have no date |\n| ${idOf("quiet-hours")} | no | the screen still lights up |\n| ${idOf("expiring-first")} | in part | pinned items have an order of their own |\n\n1. Read every line of the list.\n2. Ran the app, see ${LONG}\n\n\`\`\`sh\npnpm test  # 48 files, and a very long line that has to wrap because nothing here may scroll sideways at all\n\`\`\`\n`;
/** Every review of a promise, an agreed line or the journey, as its row has it: newest first. */
function reviewsOf(state: string | undefined, gaps: readonly SpecDifferenceEntry[], promise: boolean): SpecSignOff[] {
  if (state === "review-unreadable" || state === "never" || !state) return [];
  const found = gaps.map(d => d.key), first: SpecSignOff = { key: "s1", at: at("16:10"), reviewer: "Alerts reviewer", as: "team", verdict: found.length ? "differs" : state === "unchecked" ? "unchecked" : "matches",
    words: "earlier", tried: [{ how: "test", what: "pnpm test alerts, 48 files" }, { how: "ran", what: "added an item that expires in 3 days, on a phone-sized window" }, { how: "read", what: "src/alerts/daily.ts" }], found, ...(state === "unchecked" && { why: "The notification can't be seen without a phone." }) };
  if (state === "words" || state === "code") return [first];
  return [{ ...first, key: "s2", at: at("17:40"), reviewer: REVIEWER, as: "reviewer", words: "now" }, { ...first, key: "s0", at: at("15:50"), reviewer: FIXER, as: "worker", verdict: "matches", tried: [{ how: "read", what: "src/alerts/quiet.ts" }], found: [], counts: false },
    ...(promise ? [{ key: "s-old", as: "chat" as const, verdict: "differs" as const, older: "stale" as const, found: [] }] : [])];
}
const wholeOf = (list: readonly SpecDifferenceEntry[]): SpecDifferenceWhole[] => list.map(d => ({ ...d, ...textOf(d) }));
const SUMMARY = "# What the review came to\n\nTwo groups, and one more look at the links between them.\n\n- The alerts match, but for the screen at night.\n- Nobody tried a real phone.\n";
/** One part's words, for the state on the page: they never tell another story than its rows do. */
export function partOf(ask: URLSearchParams, view: View): SpecPart {
  const lines = (n: number) => AGREED.filter(b => b.kind === "chat" || (b.kind === "line" && Number(b.id.slice(1)) <= n));
  const nobody = view.groups.some(g => g.rows.some(r => r.drafts.some(d => d.nobody)));
  switch (ask.get("part")) {
    case "agreed": return { read: "ok", part: "agreed", blocks: ask.get("work") === "w9" ? lines(1) : ["w2", "e1"].includes(ask.get("work")!) && !(ask.get("work") === "e1" && view.groups[0]!.works![0]!.earlier!.length === 1) ? lines(2) : AGREED.filter(b => b.kind !== "needs" || view.needs.some(n => n.kind === "waiting")) };
    case "division": return { read: "ok", part: "division", text: `# Division\n\n${NAMES.map(n => `- ${idOf(n)} — ${n === "weekly-email" && nobody ? "nobody, the mail service isn't in this project" : n === "sort" || n === "expiring-first" ? "List builder" : "Alerts builder"}`).join("\n")}\n` };
    case "check": return { read: "ok", part: "check", text: CHECK };
    case "report": return { read: "ok", part: "report", text: reportText(view, ask.get("report")!) };
    case "summary": return { read: "ok", part: "summary", text: SUMMARY, at: at("16:30") };
    case "review": {
      const line = ask.get("subject")!.slice(2), gaps = line === "A2" ? [gap(2, "quiet-hours", "found", { line: "A2" })] : [];
      return { read: "ok", part: "review", revision: view.revision, reviews: reviewsOf(line === "journey" ? "matches" : line === "A2" ? "differs" : "never", gaps, false), differences: wholeOf(gaps) };
    }
    default: {
      const works = view.groups.flatMap(g => g.works ?? []), mine = [...works, ...works.flatMap(w => w.earlier ?? [])].find(w => w.key === ask.get("work"));
      return { read: "ok", part: "differing", revision: view.revision, differences: (mine?.differing?.list ?? []).map(textOf) };
    }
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
  const gaps = view.groups.flatMap(g => g.works ?? []).flatMap(w => w.differing?.list ?? []).filter(d => d.id === mine.id && !d.older), reviews = reviewsOf(mine.drafts[0]!.review, gaps, true);
  const looked = [...reviews].reverse().map((r): SpecActivity => ({ actor: r.reviewer ?? "Chat", ...(r.at && { at: r.at }), draft: "alerts", kind: "review", ...(r.older ? { older: r.older } : { verdict: r.verdict }), ...(r.counts === false && { counts: false as const }) }));
  return { read: "ok", ...(reviews.length && { reviews, differences: wholeOf(gaps) }), events: [{ actor: "Worker 1", at: at("14:31"), draft: "alerts", kind: "change", change: "added" }, { actor: "Chat", at: at("14:35"), draft: "alerts", kind: "intent", reason: "A warning is only useful while there is time to use the item." }, ...looked],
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
    questions: three().map(textOf).map(({ topic, agreed, built, question }, i) => ({ id: `q${i + 1}`, topic, ask: question!.ask, context: `You agreed: ${agreed} Built: ${built}`, options: question!.options, recommendation: { choice: question!.options[0]!.label, why: "It costs the least now." }, spec: idOf("quiet-hours") })) };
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

/** `part`: what becomes of a part's answer on its way, for a test of two reads that don't match. */
export interface Shown extends Opened { say(state: State): void; parts: string[]; part?: (answer: SpecPart) => SpecPart }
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
    const shown: { o?: Shown } = {};
    const o = await h.open(width, { path, setup: async page => {
      page.on("request", request => void asked.set(request, now));
      await page.route(u => u.pathname === "/api/sessions/spec", route => {
        const ask = new URL(route.request().url()).searchParams, { view } = asked.get(route.request()) ?? now;
        if (ask.has("part")) parts.push([ask.get("part"), ask.get("work"), ask.get("report")].filter(Boolean).join(" "));
        return route.fulfill({ json: ask.has("part") ? (shown.o?.part ?? (a => a))(partOf(ask, view)) : ask.has("detail") ? detailOf(view, ask.get("detail")!) : view });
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
    return shown.o = Object.assign(o, { parts, say: (state: State) => { now = state; } });
  }
  return { h, chat, show };
}
export const spec = (page: Page) => page.locator("#session-spec");
export const section = (page: Page, key: string) => spec(page).locator(`[data-section="${key}"]`).first();
export const head = (page: Page, key: string) => section(page, key).locator(".spec-fold").first();
export const opened = async (page: Page) => spec(page).locator("[data-section]").evaluateAll(all => all.filter(s => s.querySelector(".spec-fold")!.getAttribute("aria-expanded") === "true").map(s => s.getAttribute("data-section")));
export const setTheme = (page: Page, theme: string) => page.evaluate(t => document.documentElement.setAttribute("data-theme", t), theme);
