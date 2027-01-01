// A block of work with an agreed list (§app.subagents-pane/spec-tab-work, -agreed, -team, -differences, -review, -kept):
// its sentence, steps, sections, the optional differences, the end check and a row's extra words. Every word is
// §design.copy-deck/spec-tab's. The server sends facts from the work's record; nothing here says more than one of them, and
// no state is read from a sentence, a name or a time. Pure: no Solid, no DOM.
import { checkedLine, differencesOf, reviewedLine, verdictCounts } from "../../shared/mark-line";
import type { SessionWorktreeInfo, WorkerInfo } from "../../shared/protocol";
import { type SessionSpecGroup, type SessionSpecRow, type SessionSpecView, SPEC_LEAST_FAR, type SpecAgreedBlock, type SpecDifferenceEntry, type SpecDifferenceList, type SpecDifferenceState, type SpecDifferenceText, type SpecDraftStatus, type SpecEarlier, type SpecJump, type SpecMark, type SpecReviewProgress, type SpecResultSaid, type SpecSignOff, type SpecTeamLine, type SpecUnread, type SpecWork } from "../../shared/session-spec";
import { reportSections } from "../../shared/spec-report";
import { queueRow, short } from "./merge-queue";
import { agreedLine, allLanded, blockSentence, branchName, count, farWords, firstMoved, isChanged, JOURNEY_WORDS, rowsMissing, type SpecPage, treeOf, verdictLabel } from "./session-spec";

type View = Extract<SessionSpecView, { read: "ok" }>;
const dots = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" · ");
const promises = (n: number) => count(n, "promise");
const lines = (n: number) => count(n, "line");

/* ---- Landed, marked, on record ---- */

const LANDED = ["landed", "merged", "cleaned-up"];
export interface Landing { target?: string; commit?: string; at?: number | string; approvedAt?: string }
/** A landing of something here is on record: the queue's own, or a promise it proves. Newer work may stand beside it. */
const landingOnRecord = (group: SessionSpecGroup) => !!group.landing || group.rows.some(r => r.drafts.some(d => d.landing === "landed"));
/** The queue's history couldn't be read, so nobody can say that nothing landed. */
const landingUnread = (group: SessionSpecGroup) => !!group.landingUnread || group.rows.some(r => r.drafts.some(d => d.landing === "unreadable"));
/** The branch's landing, from the chat's own worktree row; with no row, the queue's proof of every promise says it. Once
    only kept copies are left, and no folder's own word to go by, whatever landed is the last there was. */
export function landingOf(group: SessionSpecGroup, trees: readonly SessionWorktreeInfo[]): Landing | undefined {
  const tree = treeOf(group, trees), landed = tree && LANDED.includes(queueRow(tree).key);
  const over = !!group.works?.length && group.works.every(w => w.source === "kept") && (!!group.gone || !tree);
  if (!landed && !allLanded(group.rows) && !(over && landingOnRecord(group))) return;
  // One landing's words, whole: the row's, or the queue's history once the row has none.
  const merged = landed ? tree.merge ?? tree.mergedInto : undefined, queued = landed ? tree.queue?.landed : undefined;
  const commit = short(merged?.sha ?? queued?.sha) || undefined;
  if (!commit && group.landing) return group.landing;
  return landed ? { target: merged?.target ?? tree.mergeProject?.target, commit, at: tree.merge?.at ?? queued?.at } : {};
}
/** The chat's mark is on record and its branch isn't marked any more, by the worktree row the chip reads: a commit of real
    work came after it, and nothing says that landed. A landing takes the mark back too, so its absence alone proves
    nothing: `notReady` is there only for a branch git could read, with work of its own that isn't merged. Of a mark another
    chat gave, this chat's row says nothing: the work's record does. */
export function newerWork(group: SessionSpecGroup, trees: readonly SessionWorktreeInfo[]): boolean {
  if (group.mark?.ended !== undefined) return group.mark.ended;
  const tree = group.mark && treeOf(group, trees), r = tree?.readiness;
  return !!r?.notReady && !r.mark && ![...LANDED, "removed", "dropped"].includes(queueRow(tree!).key);
}
/** Written, though it may be too long to show. An empty one, or one that can't be read at all, tells nothing. */
const written = (f: SpecWork["division"]) => f.state === "present" || (f.state === "unreadable" && !!f.tooLong);
/** What was there by the chat's word and isn't any more: gone with the draft, or deleted or emptied while that stands. A
    part that can't be read isn't gone. */
export function goneParts(w: Pick<SpecWork, "was" | "firstWording" | "division" | "reports" | "reportsNotKept" | "reportsUnread">) {
  const { was } = w, part = (now: SpecWork["division"], had?: boolean) => now.state === "not-kept" || (!!had && now.state === "none");
  return { firstWording: part(w.firstWording, was?.firstWording), division: part(w.division, was?.division),
    reports: !!w.reportsNotKept || (!!was?.reports && !w.reports.length && !w.reportsUnread) };
}

/* ---- Differences ---- */

const OPEN: ReadonlySet<SpecDifferenceState> = new Set(SPEC_LEAST_FAR), UNANSWERED: ReadonlySet<SpecDifferenceState> = new Set(["asked", "left", "still"]);
const isOpen = (d: SpecDifferenceEntry) => OPEN.has(d.state) && !d.older;
/** The counts of a work's differences, the one place they are made. `open`: not settled yet, whatever its answer, and never
    an older one. The rest are of those put to the user alone: `n` of them, `unanswered` and `answered`. One found by mistake
    is in none: it was never a difference, and its question has nothing left to answer. */
export function tallyOf(differing: SpecDifferenceList | undefined) {
  const list = differing?.list ?? [], put = list.filter(d => d.put && d.state !== "settled-mistake");
  const unanswered = put.filter(d => UNANSWERED.has(d.state)).length;
  const open = list.filter(isOpen), old = (of: readonly SpecDifferenceEntry[]) => of.some(d => d.stale);
  return { n: put.length, unanswered, answered: put.length - unanswered, open: open.length, staleOpen: old(open), stalePut: old(put), of: (state: SpecDifferenceState) => put.filter(d => d.state === state).length };
}
/** Whether an answer can still be given: on a card that takes one, or in the chat with alignment cards off. */
export const answerable = (d: SpecDifferenceList) => !d.cards.length || d.cards.some(c => c.phase === "open" || c.phase === "implementing");
const wayTo = (d: SpecDifferenceList): { button: "Review in Chat" | "Open the Reply"; jump: SpecJump } | undefined => d.jump && { button: d.cards.length ? "Review in Chat" : "Open the Reply", jump: d.jump };

type Round = SpecDifferenceText["rounds"][number];
const answerOf = (round: Round | undefined) => round?.answer && (round.answer.option ?? round.answer.text);
/** The newest answer: the round it is in may still wait for one. */
const lastAnswer = (words: SpecDifferenceText | undefined) => answerOf(words?.rounds.filter(r => r.answer).at(-1));
/** One difference's state in words. An answer is what was picked or recorded, never a verdict. */
export function differenceState(entry: SpecDifferenceEntry, words?: SpecDifferenceText): string {
  const { state } = entry, answer = lastAnswer(words), later = entry.unlanded && "not landed yet";
  if (state === "dropped" && words?.dropped) return `Dropped: ${words.dropped}`;
  if (state === "settled-mistake") {
    const last = words?.rounds.at(-1)?.reviewed;
    return dots(last?.why ? `Found by mistake: ${last.why}` : farWords(state), last?.reviewer, later);
  }
  if (state === "waiting" && answer) return `Answered: ${answer} · waiting for your go-ahead`;
  if (state === "not-known") return dots(answer && `Answered: ${answer}`, farWords(state));
  return farWords(state, entry);
}
/** What it differs from, and where it is kept: the agreed line, then the promise or the area's heading. One with neither is the
    journey's, in an area with no heading yet. */
export const differencePlace = (d: SpecDifferenceEntry, titleOf: (id: string) => string | undefined): string =>
  dots(d.line && agreedLine(d.line), d.id && (d.title ?? titleOf(d.id) ?? d.id)) || (d.older ? "" : JOURNEY_WORDS);
/** What a round of an opened difference says of itself: its answer, its fix and the review after it. */
export function roundLines(round: Round, stamp: (at: string) => string): string[] {
  const answer = answerOf(round), { fixed, reviewed } = round;
  return [
    answer && `Answered: ${answer}${round.answer!.from === "reply" ? ", as the chat recorded it" : ""}`,
    [fixed && dots(`Fixed ${stamp(fixed.at)}`, fixed.worker), reviewed && dots(`${fixed ? "reviewed" : "Reviewed"} again ${stamp(reviewed.at)}`, reviewed.reviewer)].filter(Boolean).join("; "),
    reviewed?.found,
  ].filter((l): l is string => !!l);
}
/** Its rounds as they are listed: none for a single one with nothing to say yet. A later one says that it waits for an
    answer, so its head never stands alone. */
export const roundsOf = ({ rounds }: SpecDifferenceText, stamp: (at: string) => string, state?: SpecDifferenceState): { n: number; lines: string[] }[] =>
  rounds.map((r, i) => {
    const lines = roundLines(r, stamp), waits = !lines.length && i > 0 && i === rounds.length - 1 && state;
    return { n: r.n, lines: waits ? [farWords(UNANSWERED.has(state) ? "asked" : state)] : lines };
  }).filter(r => rounds.length > 1 || r.lines.length);

export interface OptionalBlock { key: string; title: string; answered?: string; body: string; button?: "Review in Chat" | "Open the Reply"; jump?: SpecJump; group?: string }
const LEAVE = "or land as it is. What you leave stays on record as open, never as accepted.";
function optionalOf(d: SpecDifferenceList, key: string, group?: string): OptionalBlock | undefined {
  const { n, unanswered, answered, stalePut } = tallyOf(d);
  if (!unanswered || !answerable(d)) return;
  return { key, title: differencesOf(n, stalePut), ...(answered && { answered: `${answered} of ${n} answered.` }),
    body: d.cards.length ? `Answer them, tell the chat to go ahead, ${LEAVE}` : `Answer in the chat, tell it to go ahead, ${LEAVE}`, ...wayTo(d), group };
}
/** What may be looked at or left until its work has landed, marked done or not: never something that needs you. */
export function optionalBlocks(view: View, page: SpecPage): OptionalBlock[] {
  const out: (OptionalBlock | undefined)[] = [], landed = new Set<string>();
  for (const { group, listed, unlisted } of page.blocks.values()) for (const work of [...listed.map(p => p.work), ...unlisted]) {
    if (work.landed) landed.add(work.key);
    else if (work.differing) out.push(optionalOf(work.differing, work.key, group.key));
  }
  return [...out, ...(view.loose ?? []).filter(d => !d.work || !landed.has(d.work)).map((d, i) => optionalOf(d, `loose:${d.cards.at(-1)?.card ?? i}`))].filter(b => !!b);
}

/* ---- A row's words ---- */

export interface RowFact { key: "who" | "result" | "nobody" | "first"; text: string }
const FIRST = { reworded: "Reworded since first written", added: "Added after the first wording", removed: "Removed since first written" } as const;
/** The least far first. A result on a part is one of its own: parts never add up to met. */
const RESULTS = ["stopped", "not-met", "partly", "part", "met"] as const;
const resultKey = (r: SpecResultSaid): (typeof RESULTS)[number] => (r.said === "met" && r.part ? "part" : r.said);
export function resultWords(r: SpecResultSaid, titleOf: (id: string) => string | undefined): string {
  const said = { stopped: "Stopped", "not-met": "Not met", partly: "Met in part", part: "Part met", met: "Met" }[resultKey(r)];
  return `${said}${r.said === "stopped" && r.on ? `, asks about ${titleOf(r.on) ?? r.on}` : ""} (${r.name})`;
}
const byFar = (a: SpecResultSaid, b: SpecResultSaid) => RESULTS.indexOf(resultKey(a)) - RESULTS.indexOf(resultKey(b));
export const resultsOf = (d: Pick<SpecDraftStatus, "results">): SpecResultSaid[] => [...(d.results ?? [])].sort(byFar);
/** Everyone whose result or report covers it, those the division names first as the server sends them. */
export const holders = (row: SessionSpecRow): string[] => [...new Set(row.drafts.flatMap(d => [...(d.results ?? []), ...(d.reports ?? [])].map(r => r.name)))];
/** What an agreed list adds to a row: who has it, what they recorded of it until a review speaks for it, and how its
    wording moved. */
export function rowFacts(row: SessionSpecRow, titleOf: (id: string) => string | undefined = () => undefined): RowFact[] {
  const names = holders(row), out: RowFact[] = [], open = row.drafts.filter(d => (d.review ?? "never") === "never" && !d.reviewed && d.landing !== "landed");
  if (names.length) out.push({ key: "who", text: names.length > 2 ? `${names[0]}, ${names[1]} and ${names.length - 2} more` : names.join(", ") });
  const results = open.flatMap(d => d.results ?? []).sort(byFar);
  for (const text of new Set(results.map(r => resultWords(r, titleOf)))) out.push({ key: "result", text });
  if (!results.length && open.some(d => d.reports?.length && !d.results?.length)) out.push({ key: "result", text: "No result recorded" });
  if (row.drafts.some(d => d.nobody)) out.push({ key: "nobody", text: "Nobody can take it" });
  for (const text of new Set(row.drafts.filter(firstMoved).map(d => FIRST[d.first as keyof typeof FIRST]))) out.push({ key: "first", text });
  return out;
}

/* ---- A piece of work ---- */

export type StepKey = "agreed" | "promises" | "divided" | "built" | "check" | "marked" | "landed" | "differences" | "fixes";
export type StepState = "done" | "todo";
export interface Step { key: StepKey; name: string; state: StepState; fact?: string; at?: string | number }
export const stepSaid: Record<StepState, string> = { done: "done", todo: "not yet" };
export type SectionKey = "differences" | "agreed" | "promises" | "team" | "check";
/** `bare`: its line says all there is, so it doesn't open. `bar`: the review's progress, the tab's one bar. */
export interface Section { key: SectionKey; name: string; meta: string; at?: string; bare?: true; bar?: { done: number; of: number } }
export interface NotAnswered { text: string; button?: "Review in Chat" | "Open the Reply"; jump?: SpecJump }
/** One line of steps, closed and opened. */
export interface StepsView {
  steps: Step[];
  /** The furthest step anything is on record for, as the closed line says it, and the optional one it names beside it. */
  now: Step;
  beside?: Step;
  /** Differences and Fixes, apart from the steps: in front of Landed, or after it. */
  optional: Step[];
  optionalFirst: boolean;
}
export interface WorkView extends StepsView {
  sentence: string;
  sections: Section[];
  /** The one that opens by itself. */
  opens?: SectionKey;
  left?: NotAnswered;
  /** The chat's own line on its mark, said as its own. */
  note?: string;
  /** End review is off and nothing of it is on record. */
  reviewOff: boolean;
}
/** `landing`: how the branch stands now (landingOf). `newer`: work past the mark (newerWork). */
export interface WorkContext { group: SessionSpecGroup; endReview?: View["endReview"]; landing?: Landing; newer?: boolean }

/** What a work that landed still has to answer, with the way to it. Nothing once no answer is taken. */
export function notAnswered(work: Pick<SpecWork, "landed" | "differing">): NotAnswered | undefined {
  const { landed, differing } = work, { unanswered: u } = tallyOf(differing);
  return landed && differing && u && answerable(differing) ? { text: `${u} not answered. You can still answer ${u === 1 ? "it" : "them"}.`, ...wayTo(differing) } : undefined;
}
/** A mark from before this draft was made is an earlier draft's, on a branch that was marked before. */
const markOf = (work: SpecWork, { group }: WorkContext): SpecMark | undefined => (work.earlierMark ? undefined : group.mark);

const NONE_YET = "None on record yet", UNREAD = "Can't be read";
/** A review has begun, and what it has found can be counted. */
const begun = (r: SpecReviewProgress | undefined): boolean => !!r && (r.state === "running" || r.state === "done" || (r.state === "owed" && (!!r.begun || r.again > 0)));
const again = (r: SpecReviewProgress) => r.again > 0 && `${r.again} to review again`;
const reviewedOf = (r: SpecReviewProgress) => `${r.done} of ${r.of} reviewed`;

const LOST = "This draft's own file is missing or can't be read, so its review can't be shown. Put draft.json back.";
/** The first that holds: its own file lost, landed or only kept, reviewed, under review, then how far it has got before that. */
function workSentence(work: SpecWork, ctx: WorkContext, n: number): string {
  if (work.lost) return LOST;
  const { rows, landingUnread: unread } = ctx.group, works = [work, ...(ctx.group.works ?? [])], { open, staleOpen } = tallyOf(work.differing), { review } = work, kept = work.source === "kept";
  if (ctx.landing || kept) {
    const stays = "What you agreed is kept with this chat.";
    if (allLanded(rows) && !rowsMissing(works)) return ["Landed. The promises are official.", kept && stays, open > 0 && `${differencesOf(open, staleOpen)} ${open === 1 ? "is still open, and its promise says so." : "are still open, and their promises say so."}`].filter(Boolean).join(" ");
    if (ctx.landing || landingOnRecord(ctx.group)) return blockSentence(rows, works, unread);
    if (!landingUnread(ctx.group)) return `No landing is on record. ${stays}`;
    // Neither a landing nor that there was none: the counts, and with no promise to count only what is known.
    return rows.length ? blockSentence(rows, works, true) : stays;
  }
  if (review?.state === "done") {
    // A question from before differences were recorded is a difference all the same, though nobody knows how it ended.
    const { all, ...came } = review.promises, own = tallyOf(work.differing && { ...work.differing, list: work.differing.list.filter(d => !d.earlier) });
    return reviewedLine({ ...came, open: own.open, ...(own.staleOpen && { stale: true }), ...(all && !work.differing?.list.length && { all }) });
  }
  if (review && begun(review)) return [`${reviewedOf(review)}.`, again(review) && `${again(review)}.`].filter(Boolean).join(" ");
  if (markOf(work, ctx) || review?.state === "unreadable") return blockSentence(rows, works, unread);
  const any = work.results?.any ?? 0;
  if (n) return !any ? `${promises(n)} written.` : n > 1 ? `${n} promises, ${any} with a result.` : "1 promise, with a result.";
  if (work.agreed.state === "unreadable") return "The agreed list can't be read.";
  // A list with no numbered line has nothing to count.
  const l = work.agreed.state === "ok" ? work.agreed.lines : 0;
  // Written once and all put back since: that none is written yet would be untrue.
  const were = work.was?.promises || rows.some(r => r.drafts.some(d => d.draft === work.draft && d.change));
  return `What you agreed is written${l ? `: ${lines(l)}` : ""}.${were ? "" : " No promise is written yet."}`;
}

const stepOf = (key: StepKey, name: string, done: boolean, fact?: string | false, at?: string | number): Step => ({ key, name, state: done ? "done" : "todo", ...(fact && { fact }), ...(at && { at }) });
const listSaid = (agreed: SpecWork["agreed"]) => (agreed.state === "ok" ? dots(!!agreed.lines && lines(agreed.lines), !!agreed.replaced && `${agreed.replaced} replaced`) : UNREAD);
const reportSaid = (r: SpecReviewProgress) => (r.report?.state === "present" ? "Report written" : r.report?.state === "unreadable" ? (r.report.tooLong ? "Report written" : UNREAD) : "Report not kept");
const checkSaid = (r: SpecReviewProgress | undefined): string =>
  r?.state === "unreadable" ? UNREAD : r?.state === "older" ? reportSaid(r) : r?.state === "done" ? verdictCounts(r.promises) || "Reviewed" : r?.state === "uncounted" ? "" : r && begun(r) ? dots(reviewedOf(r), again(r)) : r ? NONE_YET : "Not kept";

/** What the main steps go by. An earlier work has it too, from what is on record of it. */
type StepWork = Pick<SpecWork, "agreed" | "was" | "firstWording" | "promisesUnread" | "division" | "reports" | "reportsNotKept" | "reportsUnread" | "review" | "results" | "landed">;
/** The main steps of one work, a later or an earlier one. A step is ticked for what is there now, or for what any copy
    kept of that work says was there: a file that went, or can't be read, changes its words alone. `n`: the promises it
    changes, all of them among the rows when `whole`. */
function mainSteps(work: StepWork, { n, whole, marked, unread }: { n: number; whole: boolean; marked?: { fact: string; at?: string }; unread: boolean }): Pick<StepsView, "steps" | "now"> {
  const { agreed, was, firstWording: first, division, review, results, landed } = work, gone = goneParts(work);
  const checked = !!was?.check || !!review?.once || review?.state === "done" || (review?.state === "older" && reportSaid(review) !== UNREAD);
  const wording = gone.firstWording ? "first wording not kept" : first.state === "present" && "first wording saved";
  const all = [
    stepOf("agreed", "Agreed list", agreed.state === "ok" || !!was, listSaid(agreed), agreed.state === "ok" ? agreed.at : undefined),
    stepOf("promises", "Promises written", n > 0 || !!was?.promises, n ? dots(promises(n), wording) : !!work.promisesUnread && UNREAD, n && first.state === "present" ? first.at : undefined),
  ];
  if (division.state !== "none" || gone.division) {
    all.push(stepOf("divided", "Divided", written(division) || gone.division || !!was?.division, written(division) ? "On record" : gone.division ? "Not kept" : UNREAD, division.state === "present" ? division.at : undefined));
  }
  all.push(stepOf("built", "Built", checked || !!marked || !!landed || (whole && !!results?.of && results.whole === results.of), !!results?.whole && `${results.whole} of ${promises(results.of)} recorded as met`));
  if (review || checked) all.push(stepOf("check", "End check", checked, checkSaid(review), review?.at ?? (review?.report?.state === "present" ? review.report.at : was?.checkAt)));
  all.push(stepOf("marked", "Marked done", !!marked, marked?.fact, marked?.at));
  all.push(stepOf("landed", "Landed", !!landed, landed ? [landed.target, landed.commit && `at ${landed.commit}`].filter(Boolean).join(" ") : unread && UNREAD, landed?.at));
  // Once a later one is ticked, one that didn't happen is left out, a review begun and never finished too: never ticked, never
  // an empty place in the line. One that can't be read stays and says so.
  const ticked = all.map(s => s.state).lastIndexOf("done"), steps = all.filter((s, i) => i > ticked || s.state !== "todo" || s.fact === UNREAD);
  // A step only counts as reached for something on record: a check that is only owed isn't, nor one or a landing nobody can read.
  const reached = (s: Step) => s.state === "done" || (s.fact && s.key !== "landed" && (s.key !== "check" || begun(review)));
  return { steps, now: steps.filter(reached).at(-1) ?? steps[0]! };
}

/** Differences and Fixes, for what was put to the user alone, ticked as the server says; none with nothing put. */
function optionalSteps({ differing, steps, landed }: Pick<SpecWork, "differing" | "steps" | "landed">): Pick<StepsView, "optional" | "optionalFirst" | "beside"> {
  const { n, unanswered, answered, of } = tallyOf(differing);
  if (!n || !steps) return { optional: [], optionalFirst: false };
  const waiting = of("waiting"), accepted = of("accepted"), still = of("still");
  const optional = [stepOf("differences", "Differences", steps.differences,
    unanswered ? (landed ? `${unanswered} left open` : answered ? `${answered} of ${n} answered` : `${n} not answered`)
      : waiting ? `${waiting} waiting for your go-ahead` : accepted ? `${accepted} accepted, not on the promise yet` : `${n} answered`)];
  if (steps.fixes !== undefined) {
    const ways: [number, string][] = [[still, still === 1 ? "still differs" : "still differ"], [of("to-change"), "to be changed"], [of("changing"), "being changed"], [of("changed"), "not reviewed again yet"], [of("settled-changed"), "changed and reviewed again"]];
    const first = ways.find(([k]) => k);
    optional.push(stepOf("fixes", "Fixes", steps.fixes, first && first.join(" ")));
  }
  return { optional, optionalFirst: steps.first, beside: optional.find(s => s.key === "fixes" && s.fact) ?? optional[0] };
}

function differencesMeta(work: Pick<SpecWork, "differing" | "landed">, settled: boolean): string {
  const { n, answered, open } = tallyOf(work.differing), all = work.differing!.list.length;
  if (settled && open) return `${open} open`;
  if (!n) {
    const mistakes = work.differing!.list.filter(d => d.state === "settled-mistake").length, fixed = all - mistakes;
    return open ? `${open} open` : dots(fixed > 0 && `${fixed} fixed before you were asked`, mistakes > 0 && `${mistakes} found by mistake`);
  }
  return answered || settled ? `${answered} of ${n} answered` : `${n} · optional`;
}

export interface EarlierView extends StepsView { work: SpecEarlier; differences?: Section }
/** The works whose folder and name this one took over, oldest first, each by what is on record of it. Each keeps its own
    Differences and Fixes. */
export function earlierViews(work: SpecWork, group: SessionSpecGroup): EarlierView[] {
  const none = { state: "none" } as const;
  return (work.earlier ?? []).map(e => ({ work: e, ...optionalSteps(e),
    ...(e.differing?.list.length && { differences: { key: "differences" as const, name: "Differences", meta: differencesMeta(e, true) } }),
    ...mainSteps({ agreed: e.agreed, was: e.was, firstWording: none, division: none, reports: [], review: e.review, landed: e.landed },
      { n: e.promises ?? 0, whole: false, marked: e.mark && { fact: `at ${e.mark.commit}`, at: e.mark.at }, unread: landingUnread(group) }) }));
}

export function workView(work: SpecWork, rows: readonly SessionSpecRow[], ctx: WorkContext): WorkView {
  const mark = markOf(work, ctx), { landed, review, differing } = work, settled = !!mark || !!landed, gone = goneParts(work), kept = work.source === "kept";
  const n = ctx.group.rows.filter(r => isChanged(r) && r.drafts.some(d => d.draft === work.draft)).length;
  const { unanswered, of } = tallyOf(differing), older = mark?.note && checkedLine(mark.note), note = mark?.note && (older ?? `Not checked: ${mark.note}`);
  const reviewOff = ctx.endReview === "off" && !work.lost && !review && !work.was?.check && !differing?.list.length;

  const sections: Section[] = [];
  if (differing?.list.length) sections.push({ key: "differences", name: "Differences", meta: differencesMeta(work, settled) });
  if (work.agreed.state !== "none") sections.push({ key: "agreed", name: "What you agreed", meta: listSaid(work.agreed) });
  if (rows.length || work.promisesUnread) sections.push({ key: "promises", name: "Promises", meta: work.promisesUnread ? UNREAD : String(rows.length) });
  // With the draft still there a part that went is said by its head alone; what else there is to read still opens.
  const team = work.team?.length ?? 0, saidIn = work.reports.filter(r => !r.empty).length + (work.reportsMore ?? 0);
  if (work.division.state !== "none" || team || work.reports.length || work.reportsUnread || gone.division || gone.reports) {
    const bare = !kept && work.division.state === "none" && !team && !work.reports.length && !work.reportsUnread;
    sections.push({ key: "team", name: "Team", meta: work.reports.length ? (saidIn > 0 ? count(saidIn, "report") : "") : gone.division || gone.reports ? "Not kept" : "", ...(bare && { bare }) });
  }
  if (review || work.was?.check) {
    // Before its first review nothing has moved: words, and no bar. Nor while the mark stands, or once the work landed.
    const bar = review && begun(review) && review.state !== "done" && !landed && (!mark || ctx.newer) ? { done: review.done, of: review.of } : undefined;
    const meta = !review ? "Not kept" : review.state === "unreadable" ? "The review record can't be read." : review.state === "done" ? dots("Reviewed", verdictCounts(review.promises)) : begun(review) ? reviewedOf(review) : checkSaid(review);
    const bare = (!review || review.state === "unreadable") && !note;
    sections.push({ key: "check", name: "End check", meta, ...(bar && { bar }), ...(review?.report?.state === "present" && { at: review.report.at }), ...(bare && { bare }) });
  }
  const changed = of("settled-changed");
  return {
    sentence: [workSentence(work, ctx, n), changed > 0 && `${changed} changed and reviewed again.`].filter(Boolean).join(" "),
    ...mainSteps(work, { n, whole: !rowsMissing([work]), unread: landingUnread(ctx.group), marked: mark && { fact: `at ${mark.commit}${mark.ended === undefined ? "" : ", by another chat"}${ctx.newer ? ", newer work since" : ""}`, at: mark.at } }),
    ...optionalSteps(work), sections,
    opens: unanswered && !landed ? "differences" : rows.length ? "promises" : work.agreed.state !== "none" ? "agreed" : undefined,
    left: notAnswered(work), ...(note && { note }), reviewOff,
  };
}

/* ---- The end check ---- */

const subjectSaid = { ...verdictLabel, never: "Not reviewed yet", again: "To review again" } as const;
export interface CheckLine { key: string; text: string; part: "results" | "group" | "lines" | "line" | "links" | "journey"; /** A group's own number, or the agreed line's. */ of?: string; /** Its reviews can be opened. */ subject?: string }
/** What the opened section says, a line each, in its order. */
export function checkLines(r: SpecReviewProgress): CheckLine[] {
  // Uncounted: what on record can be opened, a line each, and nothing counted.
  if (!begun(r) && (r.state !== "uncounted" || !r.at)) return [];
  const out: CheckLine[] = [], { promises: p } = r;
  const results = dots(verdictCounts(p).replaceAll(", ", " · "), again(r));
  if (results) out.push({ key: "results", part: "results", text: results });
  const who = (x: NonNullable<SpecReviewProgress["reviewer"]>) => dots(x.name, x.state === "between" ? "between turns" : x.state);
  if (r.groups) for (const g of r.groups) {
    const area = new Set(g.area ? r.groups.filter(x => x.area === g.area).flatMap(x => x.reviewers.map(y => y.name)) : []).size;
    out.push({ key: `group:${g.n}`, part: "group", of: String(g.n), text: dots(`Group ${g.n}`, promises(g.promises), `${g.reviewed} reviewed`, ...g.reviewers.map(who), g.waits && "waiting for a reviewer", area > 1 && `Large area, ${area} reviewers`, g.tooLarge && `Flagged as too large: ${g.tooLarge}`) });
  } else if (r.reviewer) out.push({ key: "reviewer", part: "group", text: who(r.reviewer) });
  if (r.lines.of) out.push({ key: "lines", part: "lines", text: `${r.lines.done} of ${r.lines.of} agreed lines reviewed` });
  for (const l of r.lines.open) out.push({ key: `line:${l.line}`, part: "line", of: l.line, ...(l.state !== "never" && { subject: l.key }), text: `${l.line}: ${subjectSaid[l.state]}` });
  if (r.links?.of) out.push({ key: "links", part: "links", text: `${r.links.done} of ${r.links.of} links between groups checked` });
  out.push({ key: "journey", part: "journey", ...(r.journey.key && { subject: r.journey.key }), text: `The whole journey: ${subjectSaid[r.journey.state]}` });
  return out;
}

const AS: Record<SpecSignOff["as"], string> = { team: "Review team", reviewer: "The reviewer", chat: "This chat itself", "another-chat": "Another chat", worker: "Another worker" };
const TRIED = { test: "Ran a test", ran: "Ran it", read: "Read the code" } as const;
/** One review in words: who, what it found, which wording, and what was tried. */
export function signOffWords(r: SpecSignOff): { who: string; verdict: string; wording?: string; tried: string[]; why?: string; notCounted?: string } {
  const recorded = r.words || r.tried;
  return {
    who: dots(r.reviewer, AS[r.as]), verdict: verdictLabel[r.verdict],
    ...(r.words && { wording: r.words === "now" ? "Read as it is now" : "Read an earlier wording" }),
    tried: recorded ? (r.tried ?? []).map(t => `${TRIED[t.how]}: ${t.what}`) : ["What was tried, and which wording was read, weren't recorded."],
    ...(r.why && { why: r.verdict === "unchecked" ? `Couldn't be checked: ${r.why}` : r.why }),
    ...(r.counts === false && { notCounted: "Doesn't count for the done mark." }),
  };
}

/** True now: the chat's own turn, and its workers. */
export const liveLine = (busy: boolean, workers: number): string =>
  dots(busy && "The chat is working now", workers > 0 && `${count(workers, "worker")} running`);

/* ---- Sections ---- */

/** At the end of a kept copy's rows. */
export const notKeptLine = (n: number): string => (n === 1 ? "1 more promise wasn't kept." : `${n} more promises weren't kept.`);
/** Under the reports that are shown. */
export const moreReportsLine = (n: number): string => (n === 1 ? "1 more report isn't shown." : `${n} more reports aren't shown.`);
/** Why a part can't be shown, in the tab's words. */
export const unreadLine = (u: SpecUnread): string => (u.tooLong ? "This is too long to show here." : `Can't be read: ${u.why}`);

/** The one live worker with this name; with several, nobody can say whose report it is. */
export function liveNamed(workers: readonly WorkerInfo[], name: string): WorkerInfo | undefined {
  const mine = workers.filter(w => w.name === name && ["starting", "running", "waiting", "stopping"].includes(w.status));
  return mine.length === 1 ? mine[0] : undefined;
}

/** One worker's line: how many promises it covers, and how many it recorded as met. */
export function teamLine(t: SpecTeamLine): string {
  const met = t.met === undefined ? "No result recorded" : t.promises === 1 ? !!t.met && "met" : `${t.met} met`;
  return dots(t.promises > 0 && promises(t.promises), met);
}

const MARKS = "((?:~~|\\*\\*|__)*)";
const LINE_HEAD = new RegExp(`^\\s*(?:(?:[-*+]|\\d+[.)])\\s+)?${MARKS}A\\d+(?![0-9A-Za-z])`, "i");
/** "You said (a1b2c3d4, "their words", to q1 of al_1):", the one form a citation has. Its quotes may hold anything. */
const CITED = new RegExp(`^${MARKS}you (said|accepted)${MARKS}\\s*\\(\\s*((?:\`?[0-9a-f]{6,}|\\[private\\])(?:"[^"]*"|“[^”]*”|[^()"“])*)\\)${MARKS}\\s*:`, "i");
/** An agreed line without its number, which has a column of its own. A citation in the usual form is told apart from
    the words; a line in any other form is all words. A mark opened in what is cut away stays open for the words, unless
    it closes right there. */
export function lineParts(text: string): { cite?: string; words: string } {
  const head = LINE_HEAD.exec(text);
  if (!head) return { words: text };
  const open = new Set<string>();
  const turn = (marks: string) => { for (const m of marks.match(/~~|\*\*|__/g) ?? []) if (!open.delete(m)) open.add(m); };
  turn(head[1]!);
  let rest = text.slice(head[0].length);
  /** Past what stands right after the cut part: its full stop or colon, and marks that close on it. */
  const past = () => {
    for (let end; (end = /^(?:~~|\*\*|__|\.(?!\.)|[:),])/.exec(rest)?.[0]) && (end.length === 1 || open.delete(end));) rest = rest.slice(end.length);
    rest = rest.trimStart();
  };
  past();
  const cited = CITED.exec(rest);
  if (cited) {
    turn(`${cited[1]}${cited[3]}${cited[5]}`);
    rest = rest.slice(cited[0].length);
    past();
  }
  // The words open with the mark that is still open. A pair of its own inside says it twice; any other closes the outer one.
  for (const m of [...open].filter(m => rest.startsWith(m))) {
    const n = rest.split(m).length - 1;
    if (n > 1 && n % 2) rest = rest.slice(m.length).replace(m, "");
    else { open.delete(m); if (n === 1) rest = rest.slice(m.length).trimStart(); }
  }
  const words = rest && [...open].join("") + rest;
  return cited ? { cite: `You ${cited[2]!.toLowerCase()} · ${cited[4]!.replaceAll("`", "").replace(/\s+/g, " ").trim()}`, words } : { words };
}
/** The small line over an agreed line's words. */
export const saidLine = (b: Extract<SpecAgreedBlock, { kind: "line" }>): string => dots(lineParts(b.text).cite, b.replaced && "Replaced");
/** A heading that only says the section's own name again. */
const OWN_HEAD = /^\s*#{1,6}[ \t]+(?:\*\*|__)?(?:what you agreed|(?:the )?agreed list)(?:\*\*|__)?[ \t]*[.:]?[ \t#]*(?:\n|$)/i;
/** The list in its file's order, cut where the writing chat changes. Heads only when more than one chat wrote it. */
export function agreedParts(blocks: readonly SpecAgreedBlock[]): { head?: string; blocks: SpecAgreedBlock[] }[] {
  const parts: { head?: string; blocks: SpecAgreedBlock[] }[] = [{ blocks: [] }];
  let here: boolean | undefined;
  for (const block of blocks) {
    const b = block.kind === "text" ? { ...block, text: block.text.replace(OWN_HEAD, "").trimStart() } : block;
    if (b.kind === "text" && !b.text) continue;
    if (b.kind !== "chat") { parts.at(-1)!.blocks.push(b); continue; }
    if (b.here !== here) parts.push({ head: b.here ? "From this chat" : "From another chat", blocks: [] });
    here = b.here;
    if (b.text) parts.at(-1)!.blocks.push({ kind: "text", text: b.text });
  }
  const filled = parts.filter(p => p.head || p.blocks.length);
  return filled.filter(p => p.head).length > 1 ? filled : filled.map(({ blocks }) => ({ blocks }));
}

/** What a report says on one promise, as written: everything under that promise's own headings, in the file's order. */
export function reportOn(text: string, id: string): string | undefined {
  const mine = reportSections(text).filter(s => s.ids.includes(id));
  return mine.length ? mine.map(s => s.lines.map(l => l.text).join("\n").trim()).join("\n\n") : undefined;
}

/** Where a need belongs, when there is more than one block: its branch. */
export function needBranch(need: { group?: string; work?: string }, page: SpecPage): string | undefined {
  const group = [...page.blocks.values()].find(b => b.group.key === need.group || (!!need.work && b.group.works?.some(w => w.key === need.work)))?.group;
  return group && branchName(group);
}
