// A block of work with an agreed list (§app.subagents-pane/spec-tab-work, -agreed, -team, -differences, -kept): its
// sentence, steps, sections, the optional differences and a row's extra words. Every word is §design.copy-deck/spec-tab's.
// The server sends facts only; nothing here says more than one of them. Pure: no Solid, no DOM.
import type { SessionWorktreeInfo, WorkerInfo } from "../../shared/protocol";
import type { SessionSpecGroup, SessionSpecRow, SessionSpecView, SpecAgreedBlock, SpecDifference, SpecDifferences, SpecDifferenceWords, SpecEarlier, SpecJump, SpecMark, SpecReport, SpecUnread, SpecWork } from "../../shared/session-spec";
import { reportSections } from "../../shared/spec-report";
import { queueRow, sentence, short } from "./merge-queue";
import { allLanded, blockSentence, branchName, count, differKey, type DifferKey, firstMoved, isChanged, rowsMissing, type RowDiffers, type SpecPage, treeOf } from "./session-spec";

type View = Extract<SessionSpecView, { read: "ok" }>;
const dots = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" · ");
const promises = (n: number) => count(n, "promise");
const lines = (n: number) => count(n, "line");
const gaps = (n: number) => count(n, "difference");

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
const time = (at: string | number | undefined): number | undefined => {
  const ms = typeof at === "string" ? Date.parse(at) : at;
  return Number.isFinite(ms) ? ms : undefined;
};
/** The first landing of one draft, whatever was done since: the queue's, else, where its history was read and has none here at
    all, the worktree's own merge: a recorded one unless it is older than the draft, one only git shows, which has no time,
    when the chat marked the branch done since the draft was made. Its step and the optional ones go by it; how the
    branch stands now is landingOf's. */
export function draftLanding(work: SpecWork, group: SessionSpecGroup, trees: readonly SessionWorktreeInfo[]): Landing | undefined {
  if (work.landed) return work.landed;
  const tree = treeOf(group, trees), merged = tree?.merge ?? tree?.mergedInto;
  if (!tree || group.landing || landingUnread(group) || !(merged || LANDED.includes(queueRow(tree).key))) return;
  const queued = merged ? undefined : tree.queue?.landed, at = tree.merge?.at ?? queued?.at;
  const made = time(work.made), landedAt = time(at), marked = time(group.mark?.at);
  if (landedAt === undefined ? made === undefined || marked === undefined || marked < made : made !== undefined && landedAt < made) return;
  return { target: merged?.target ?? tree.mergeProject?.target, commit: short(merged?.sha ?? queued?.sha) || undefined, at };
}
/** The chat's mark is on record and its branch isn't marked any more, by the worktree row the chip reads: a commit of real
    work came after it, and nothing says that landed. A landing takes the mark back too, so its absence alone proves
    nothing: `notReady` is there only for a branch git could read, with work of its own that isn't merged. */
export function newerWork(group: SessionSpecGroup, trees: readonly SessionWorktreeInfo[]): boolean {
  const tree = group.mark && treeOf(group, trees), r = tree?.readiness;
  return !!r?.notReady && !r.mark && ![...LANDED, "removed", "dropped"].includes(queueRow(tree!).key);
}
/** Written, though it may be too long to show. An empty one, or one that can't be read at all, tells nothing. */
const written = (f: SpecWork["check"]) => f.state === "present" || (f.state === "unreadable" && !!f.tooLong);
/** The end check's report is there, or was. */
const checkOn = (w: SpecWork) => written(w.check) || w.check.state === "not-kept";
/** With cards off the way to the chat's reply stays once there was a report, whatever became of its file. */
const checkEver = (w: SpecWork) => checkOn(w) || !!w.was?.check;
/** What was there by the chat's word and isn't any more: gone with the draft, or deleted or emptied while that stands. A
    part that can't be read isn't gone. */
export function goneParts(w: StepWork) {
  const { was } = w, part = (now: SpecWork["check"], had?: boolean) => now.state === "not-kept" || (!!had && (now.state === "none" || now.state === "empty"));
  return { firstWording: part(w.firstWording, was?.firstWording), division: part(w.division, was?.division), check: part(w.check, was?.check),
    reports: !!w.reportsNotKept || (!!was?.reports && !w.reports.length && !w.reportsUnread) };
}
/** What the main steps go by. An earlier work has it too, from the chat's copy alone. */
type StepWork = Pick<SpecWork, "agreed" | "was" | "firstWording" | "promisesUnread" | "division" | "reports" | "reportsNotKept" | "reportsUnread" | "check" | "owed">;
/** This draft was checked: its report says so, or a card of its own, which only follows a check. One it took over from an
    earlier draft with its folder follows that draft's. */
const wasChecked = (w: SpecWork, differences: number) => checkOn(w) || (differences > 0 && !w.differences?.earlier);

/* ---- Differences ---- */

export const answerable = (c: SpecDifferences) => c.phase === "open" || c.phase === "implementing";
/** The mark's line, while nothing on the card or in its promises is newer than the mark. */
const lineOf = (mark: SpecMark | undefined, card: SpecDifferences | undefined) => (card?.sinceMark ? undefined : mark?.line);
/** A change the user asked for that isn't yet found to match. */
const CHANGING: readonly DifferKey[] = ["differs", "sent", "fixed"], UNSETTLED: readonly DifferKey[] = ["open", ...CHANGING];
/** The card's counts, the one place they are made. A dropped difference is none of them. `unsettled` is the total: not
    answered, not applied, and changes not found to match yet, but for one a later question took over; the mark's own count
    while that still stands. `told`: each one's promise says so. */
export function tallyOf(card: SpecDifferences | undefined, mark?: SpecMark) {
  const live = !card || card.phase === "dropped" ? [] : card.questions.filter(q => q.state !== "dropped");
  const standing = live.filter(q => !q.fix?.over).map(differKey), of = (...keys: DifferKey[]) => standing.filter(k => keys.includes(k)).length;
  const open = of("open"), notApplied = live.length ? card?.notApplied ?? 0 : 0, changing = of(...CHANGING), counted = open + notApplied + changing;
  const unsettled = (card?.sinceMark ? undefined : mark?.left) ?? counted;
  return { live, n: live.length, open, answered: live.length - open, notApplied, changing, unsettled, of, changed: live.some(q => q.fix),
    told: unsettled > 0 && unsettled === counted && live.every(q => q.unsettled || q.fix?.over || !UNSETTLED.includes(differKey(q))) };
}
export interface DifferenceState { key: DifferKey | "left" | "dropped"; text: string; adds?: string }
const CHANGE = { fixed: "Changed, not checked again yet", matches: "Changed and checked again", said: "Changed · the chat says it was checked again", differs: "Checked again: it still differs" } as const;
const answered = (words: SpecDifferenceWords | undefined) => (words?.answer ? `Answered: ${words.answer.option ?? words.answer.text}` : "Answered");
/** One difference's state. The answer is the card's own words, never a verdict. `landed`: this draft has. */
export function differenceState(q: SpecDifference, card: SpecDifferences, landed: boolean, words?: SpecDifferenceWords): DifferenceState {
  const why = words?.dropped;
  if (q.state === "dropped" || (q.state === "open" && card.phase === "dropped")) return { key: "dropped", text: why ? `Dropped: ${why}` : "Dropped" };
  const key = differKey(q);
  switch (key) {
    case "open": return landed ? { key: "left", text: "Left open" } : { key, text: "Not answered" };
    case "sent": return { key, text: dots("Being changed", q.fix!.worker) };
    case "unapplied": return { key, text: "Answered, not applied: the promise still says it isn't settled." };
    case "answered": return { key, text: answered(words), ...(q.on && { adds: "On the promise's record." }) };
    default: return { key, text: CHANGE[key] };
  }
}
/** What an opened difference says of its change: the answer, which its state no longer gives, and what the chat recorded. */
export function changeLines({ fix }: SpecDifference, words: SpecDifferenceWords | undefined, stamp: (at: string) => string): string[] {
  if (!fix) return [];
  const again = fix.step === "matches" || fix.step === "differs", fixed = fix.fixedAt ?? (fix.step === "fixed" ? fix.at : undefined);
  const parts = [fixed && dots(`fixed ${stamp(fixed)}`, fix.worker), again && dots(`checked again ${stamp(fix.at)}`, fix.checker)].filter(Boolean);
  return [answered(words), ...(parts.length ? [`As the chat recorded it: ${parts.join("; ")}`] : [])];
}
/** Whether the check's report was written after the last fix the card records. Nothing where that isn't known. */
export function writtenAgain(card: SpecDifferences | undefined): string | undefined {
  const last = (card?.questions ?? []).flatMap(q => (q.fix?.fixedAt ? [q.fix] : [])).sort((a, b) => time(a.fixedAt)! - time(b.fixedAt)!).at(-1);
  return last?.report && (last.report === "after" ? "Written again after the last fix on record." : "Not written again since the last fix on record.");
}

export interface OptionalBlock { key: string; title: string; answered?: string; body: string; button?: "Review in Chat" | "Open the Reply"; jump?: SpecJump; group?: string }
const LEAVE = "What you leave stays on record as open, never as accepted.";
function optionalCard(card: SpecDifferences, group?: string): OptionalBlock | undefined {
  const { n, open, answered } = tallyOf(card);
  if (!open || !answerable(card)) return;
  return { key: `${group ?? ""}:${card.card}`, title: `${gaps(n)} from what you agreed`, ...(answered && { answered: `${answered} of ${n} answered.` }),
    body: `Answer them, tell the chat to go ahead, or land as it is. ${LEAVE}`, ...(card.jump && { button: "Review in Chat", jump: card.jump }), group };
}
/** What may be looked at or left until its draft has landed, marked done or not: never something that needs you. */
export function optionalBlocks(view: View, page: SpecPage, trees: readonly SessionWorktreeInfo[]): OptionalBlock[] {
  const out: (OptionalBlock | undefined)[] = [], landed = new Set<string>();
  for (const { group, listed, unlisted } of page.blocks.values()) {
    for (const work of [...listed.map(p => p.work), ...unlisted]) {
      if (draftLanding(work, group, trees)) { landed.add(work.key); continue; }
      if (work.differences) out.push(optionalCard(work.differences, group.key));
      else if (view.align === "off" && checkEver(work)) out.push({ key: work.key, title: "The end check has run",
        body: "Alignment cards are off in this chat, so any differences come in the chat's reply. Answer there, tell the chat to go ahead, or land as it is.",
        ...(work.reply && { button: "Open the Reply", jump: work.reply }), group: group.key });
    }
  }
  return [...out, ...(view.cards ?? []).filter(card => !card.work || !landed.has(card.work)).map(card => optionalCard(card))].filter(b => !!b);
}

/* ---- A row's words ---- */

export interface RowFact { key: "who" | "report" | "nobody" | "first" | "differs"; text: string }
const FIRST = { reworded: "Reworded since first written", added: "Added after the first wording", removed: "Removed since first written" } as const;
/** A report that can't be read may cover the promise too, so then nothing reads "says met". */
const reportsWhole = (w: SpecWork) => !w.reportsUnread && !w.reports.some(r => r.unreadable);
const saysMet = (row: SessionSpecRow, works: readonly SpecWork[]) => row.drafts.every(d => !d.reports?.length ||
  (d.reports.every(r => r.met === "yes") && works.every(w => w.draft !== d.draft || reportsWhole(w))));
export const reporters = (row: SessionSpecRow): string[] => [...new Set(row.drafts.flatMap(d => d.reports?.map(r => r.name) ?? []))];
const DIFFERS: Record<DifferKey, string> = { open: "Differs · not answered", unapplied: "Differs · answered", answered: "Differs · answered", sent: "Being changed",
  fixed: "Changed · not checked again", matches: "Changed · checked again", said: "Changed · said to be checked again", differs: "Changed · still differs" };
/** What an agreed list adds to a row: who reported on it, their word for it, how its wording moved, and how it differs.
    `landed`: whether that draft has. */
export function rowFacts(row: SessionSpecRow, works: readonly SpecWork[], differs: RowDiffers | undefined, landed: (draft: string) => boolean): RowFact[] {
  const names = reporters(row), out: RowFact[] = [];
  if (names.length) out.push({ key: "who", text: names.length > 2 ? `${names[0]}, ${names[1]} and ${names.length - 2} more` : names.join(", ") }, { key: "report", text: saysMet(row, works) ? "says met" : "reported" });
  if (row.drafts.some(d => d.nobody && d.landing !== "landed")) out.push({ key: "nobody", text: "Nobody can take it" });
  for (const text of new Set(row.drafts.filter(firstMoved).map(d => FIRST[d.first as keyof typeof FIRST]))) out.push({ key: "first", text });
  if (differs) for (const text of new Set([...differs].map(([draft, key]) => (key === "open" && landed(draft) ? "Difference left open" : DIFFERS[key])))) out.push({ key: "differs", text });
  return out;
}

/* ---- A piece of work ---- */

export type StepKey = "agreed" | "promises" | "divided" | "built" | "check" | "marked" | "landed" | "differences" | "fixes";
export type StepState = "done" | "todo" | "not-kept";
export interface Step { key: StepKey; name: string; state: StepState; fact?: string; at?: string | number }
export const stepSaid: Record<StepState, string> = { done: "done", todo: "not yet", "not-kept": "not kept" };
export type SectionKey = "differences" | "agreed" | "promises" | "team" | "check";
/** `bare`: its line says all there is, so it doesn't open. */
export interface Section { key: SectionKey; name: string; meta: string; at?: string; bare?: true }
export interface NotAnswered { text: string; jump?: SpecJump }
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
  /** What the mark says wasn't checked. */
  notChecked?: string;
  /** End review is off and nothing of it is on record. */
  reviewOff: boolean;
}
/** `landing`: how the branch stands now (landingOf). `landed`: this draft's first landing (draftLanding). `newer`: work
    past the mark (newerWork). */
export interface WorkContext { group: SessionSpecGroup; align?: View["align"]; endReview?: View["endReview"]; landing?: Landing; landed?: Landing; newer?: boolean }

const opensChecked = (line: string | undefined) => !!line && /^checked\b/i.test(line.trim());
/** What a draft that landed still has to answer, with the way to it. Nothing once the card takes no answer. With no card,
    the mark's own line. */
export function notAnswered(work: SpecWork, ctx: WorkContext, said = ""): NotAnswered | undefined {
  const { mark } = forDraft(work, ctx).group, card = work.differences;
  const { open } = tallyOf(card);
  if (card) return ctx.landed && open && answerable(card) ? { text: `${open} not answered. You can still answer ${open === 1 ? "it" : "them"}.`, jump: card.jump } : undefined;
  // The mark's own line, unless the sentence above is that line already.
  return mark?.left && mark.line && !said.startsWith(sentence(mark.line)) ? { text: mark.line } : undefined;
}

/** What one draft goes by: a mark from before it was made is an earlier draft's, on a branch that was marked before. */
const forDraft = (work: SpecWork, ctx: WorkContext): WorkContext => (work.earlierMark ? { ...ctx, group: { ...ctx.group, mark: undefined } } : ctx);
/** Its mark covers every draft of the worktree: with several, none of them can take its line or its count as its own. */
const markOf = ({ group }: WorkContext): SpecMark | undefined =>
  group.mark && (group.works ?? []).filter(w => w.agreed.state !== "none" || w.differences).length > 1 ? { ...group.mark, line: undefined, left: undefined } : group.mark;

/** The mark's own line, when that is the block's sentence: marked done, not landed, and nothing newer than the mark. */
function saidByMark(work: SpecWork, ctx: WorkContext): string | undefined {
  const line = ctx.landing || work.source === "kept" ? undefined : lineOf(markOf(ctx), work.differences);
  return opensChecked(line) ? line : undefined;
}

/** What the closed line names beside the step: Fixes once a change is on record, else Differences. Only with a card. */
const besideOf = (optional: readonly Step[], card: SpecDifferences | undefined) => (card ? optional.find(s => s.key === "fixes" && s.fact) ?? optional[0] : undefined);

/** Whether the optional steps stand in front of Landed (§app.subagents-pane/spec-tab-work): never an empty one there with
    Landed ticked. Once landed that takes both finished before the user approved it; a time nobody knows proves nothing.
    Until this draft is marked, a change recorded before it was made is an earlier draft's, whose card it took over. */
function standFirst(optional: readonly Step[], tally: ReturnType<typeof tallyOf>, { differences: card, made }: SpecWork, { group, landed }: WorkContext): boolean {
  if (landingUnread(group) || !optional.length) return false;
  if (!landed) return optional[0]!.state === "done" || tally.live.some(q => q.fix && (group.mark || !((time(q.fix.at) ?? Infinity) < (time(made) ?? -Infinity))));
  const approved = time(landed.approvedAt ?? landed.at), times = (card?.questions ?? []).flatMap(q => [time(q.at), ...(q.fix ? [time(q.fix.at)] : [])]);
  return optional.every(s => s.state === "done") && approved !== undefined && times.every(t => t !== undefined && t < approved);
}

const NONE_YET = "None on record yet";
/** The first that holds: landed or only kept, marked done, then how far it has got. */
function workSentence(work: SpecWork, ctx: WorkContext, n: number, reported: number): string {
  const mark = markOf(ctx), { rows } = ctx.group, works = [work, ...(ctx.group.works ?? [])], card = tallyOf(work.differences, mark), has = wasChecked(work, card.n), kept = work.source === "kept";
  const left = card.unsettled, own = saidByMark(work, ctx);
  if (own) return sentence(own);
  if (ctx.landing || kept) {
    const stays = "What you agreed is kept with this chat.";
    if (allLanded(rows) && !rowsMissing(works)) {
      const told = card.told ? (left === 1 ? ", and its promise says so" : ", and their promises say so") : "";
      return ["Landed. The promises are official.", kept && stays, left && `${gaps(left)} ${left === 1 ? "is" : "are"} not settled${told}.`].filter(Boolean).join(" ");
    }
    if (ctx.landing || landingOnRecord(ctx.group)) return blockSentence(rows, works, ctx.group.landingUnread);
    if (!landingUnread(ctx.group)) return `No landing is on record. ${stays}`;
    // Neither a landing nor that there was none: the counts, and with no promise to count only what is known.
    return rows.length ? blockSentence(rows, works, true) : stays;
  }
  if (mark) return !has ? blockSentence(rows, works, ctx.group.landingUnread) : left ? `Checked. ${gaps(left)} not settled.` : "Checked. No open difference on record.";
  if (card.n && has) {
    if (!card.open) return card.n === 1 ? "Checked. The difference is answered." : `Checked. All ${card.n} differences are answered.`;
    return `Checked. ${gaps(card.n)} from what you agreed${card.answered ? `, ${card.open} not answered` : ""}.`;
  }
  if (has) return `The end check has run.${ctx.align === "off" ? " Any differences come in the chat's reply." : ""}`;
  if (n && reported) return n > 1 ? `${n} promises, ${reported} reported.` : "1 promise, reported.";
  if (n) return `${promises(n)} written.`;
  if (work.agreed.state === "unreadable") return "The agreed list can't be read.";
  // A list with no numbered line has nothing to count.
  const l = work.agreed.state === "ok" ? work.agreed.lines : 0;
  return `What you agreed is written${l ? `: ${lines(l)}` : ""}. No promise is written yet.`;
}

interface StepFacts {
  /** The promises it changes, how many of them have a report, and whether every report says met. */
  n: number;
  told: number;
  met: boolean;
  marked?: { fact: string; at?: string };
  landed?: Landing;
  landingUnread: boolean;
}
const stepOf = (key: StepKey, name: string, state: StepState | boolean, fact?: string | false, at?: string | number): Step =>
  ({ key, name, state: typeof state === "string" ? state : state ? "done" : "todo", ...(fact && { fact }), ...(at && { at }) });
const listSaid = (agreed: SpecWork["agreed"]) => (agreed.state === "ok" ? dots(!!agreed.lines && lines(agreed.lines), !!agreed.replaced && `${agreed.replaced} replaced`) : "Can't be read");
const checkSaid = (w: StepWork) => (written(w.check) ? "Report written" : goneParts(w).check ? "Report not kept" : w.check.state === "unreadable" ? "Can't be read" : w.owed ? NONE_YET : "");

/** The main steps of one work, a later or an earlier one. A step is ticked for what is
    there now, or what any copy the chat saved of that work says was there: a file that went, or can't be read, changes its
    words alone. Built can be the exception, with a dash: that there were reports doesn't say they said met. */
function mainSteps(work: StepWork, { n, told, met, marked, landed, landingUnread }: StepFacts): Pick<StepsView, "steps" | "now"> {
  const { agreed, was, firstWording: first, division, check } = work, gone = goneParts(work), checked = written(check) || gone.check || !!was?.check;
  const wording = gone.firstWording ? "first wording not kept" : first.state === "present" && "first wording saved";
  const all = [
    stepOf("agreed", "Agreed list", agreed.state === "ok" || !!was, listSaid(agreed), agreed.state === "ok" ? agreed.at : undefined),
    stepOf("promises", "Promises written", n > 0 || !!was?.promises, n ? dots(promises(n), wording) : work.promisesUnread && "Can't be read", n && first.state === "present" ? first.at : undefined),
  ];
  if (division.state !== "none" || gone.division) {
    all.push(stepOf("divided", "Divided", written(division) || gone.division || !!was?.division,
      written(division) ? "On record" : gone.division ? "Not kept" : "Can't be read", division.state === "present" ? division.at : undefined));
  }
  // Where a copy says there were reports, one nobody can read now, or one that went, may have said no: it comes before the count.
  const proven = checked || !!marked || !!landed, { reports } = work, had = !!was?.reports;
  const shut = had && (reports.some(r => r.unreadable) || (!!work.reportsUnread && !reports.length)), went = gone.reports || (had && reports.some(r => r.blank));
  all.push(stepOf("built", "Built", proven || (shut || went ? "not-kept" : n > 0 && told === n && met), shut ? "Can't be read" : went ? "Reports not kept" : told > 0 && `${told} of ${n} promises reported`));
  if (check.state !== "none" || work.owed || checked) {
    all.push(stepOf("check", "End check", checked, checkSaid(work), check.state === "present" ? check.at : written(check) ? undefined : was?.checkAt));
  }
  all.push(stepOf("marked", "Marked done", !!marked, marked?.fact, marked?.at));
  all.push(stepOf("landed", "Landed", !!landed, landed ? [landed.target, landed.commit && `at ${landed.commit}`].filter(Boolean).join(" ") : landingUnread && "Can't be read", landed?.at));
  // Once a later one is ticked, one with nothing on record is left out: never ticked, never an empty place in the line.
  const ticked = all.map(s => s.state).lastIndexOf("done"), steps = all.filter((s, i) => i > ticked || s.state !== "todo" || (s.fact && s.fact !== NONE_YET));
  // A step only counts as reached for something on record: a check that is owed isn't, nor one or a landing nobody can read.
  return { steps, now: steps.filter(s => s.state !== "todo" || (s.fact && s.key !== "landed" && s.key !== "check")).at(-1) ?? steps[0]! };
}

export interface EarlierView extends StepsView { work: SpecEarlier }
/** The works whose folder and name this one took over, oldest first, each by what the chat kept of it. The optional steps
    are the later work's alone. */
export function earlierViews(work: SpecWork, group: SessionSpecGroup): EarlierView[] {
  const none = { state: "none" } as const;
  return (work.earlier ?? []).map(e => ({ work: e, optional: [], optionalFirst: false,
    ...mainSteps({ agreed: e.agreed, was: e.was, firstWording: none, division: none, reports: [], check: none },
      { n: e.promises ?? 0, told: 0, met: false, marked: e.mark && { fact: `at ${e.mark.commit}`, at: e.mark.at }, landed: e.landed, landingUnread: landingUnread(group) }) }));
}

export function workView(work: SpecWork, rows: readonly SessionSpecRow[], whole: WorkContext): WorkView {
  const ctx = forDraft(work, whole);
  const mark = markOf(ctx), { landed, align } = ctx, settled = !!mark || !!landed;
  const mine = ctx.group.rows.filter(r => isChanged(r) && r.drafts.some(d => d.draft === work.draft));
  const told = mine.filter(r => r.drafts.some(d => d.draft === work.draft && d.reports?.length));
  const n = mine.length, card = work.differences, tally = tallyOf(card, mark), { n: gone, open, answered, notApplied, changing, unsettled, of } = tally, lost = goneParts(work);
  const reviewOff = ctx.endReview === "off" && work.check.state === "none" && !lost.check && !work.owed && !card;
  const { steps, now: last } = mainSteps(work, {
    n, told: told.length, met: !rowsMissing([work]) && mine.every(r => saysMet(r, [work])), landed, landingUnread: landingUnread(ctx.group),
    marked: mark && { fact: ctx.newer ? `at ${mark.commit}, newer work since` : dots(`at ${mark.commit}`, lineOf(ctx.group.mark, card)), at: mark.at },
  });
  const byMark = card || reviewOff ? 0 : mark?.left ?? 0;
  const cardMeta = !gone ? "" : settled && unsettled ? `${unsettled} not settled` : answered || settled ? `${answered} of ${gone} answered` : undefined;
  const optional: Step[] = [];
  // Neither is ticked before the mark or a landing: an old chat may answer and apply first.
  const over = settled && !open && !notApplied;
  if (gone) {
    optional.push(stepOf("differences", "Differences", over, open && landed ? `${open} left open` : open ? (answered ? `${answered} of ${gone} answered` : `${gone} not answered`)
      : notApplied ? `${notApplied} answered, not applied` : `${gone} answered`));
    if (open || notApplied || tally.changed) {
      const [differs, sent, fixed, said, matches] = (["differs", "sent", "fixed", "said", "matches"] as const).map(key => of(key)) as [number, number, number, number, number];
      optional.push(stepOf("fixes", "Fixes", over && !changing, differs ? `${differs} still ${differs === 1 ? "differs" : "differ"}` : sent ? `${sent} being changed` : fixed ? `${fixed} not checked again yet`
        : said ? `${said} changed, said to be checked again` : matches ? `${matches} changed and checked again` : undefined));
    }
  } else if (byMark) optional.push(stepOf("differences", "Differences", false, `${byMark} not settled${align === "off" ? ", in the chat's reply" : ""}`));
  // Closed, it doesn't repeat the line that is the sentence above it.
  const now = last.key === "marked" && mark && !ctx.newer && saidByMark(work, ctx) ? { ...last, fact: `at ${mark.commit}` } : last;

  const sections: Section[] = [];
  const replies = !card && align === "off" && (checkEver(work) || byMark > 0);
  if (card?.questions.length) sections.push({ key: "differences", name: "Differences", meta: cardMeta ?? `${gone} · optional` });
  else if (replies) sections.push({ key: "differences", name: "Differences", meta: byMark ? `${byMark} not settled` : "" });
  if (work.agreed.state !== "none") sections.push({ key: "agreed", name: "What you agreed", meta: listSaid(work.agreed) });
  if (rows.length || work.promisesUnread) sections.push({ key: "promises", name: "Promises", meta: rows.length ? String(rows.length) : "Can't be read" });
  // With the draft still there a part that went is said by its head alone; what else there is to read still opens.
  const { division } = work, kept = work.source === "kept", notChecked = ctx.group.mark?.line && !opensChecked(ctx.group.mark.line) ? ctx.group.mark.line : undefined;
  if (division.state !== "none" || work.reports.length || work.reportsUnread || lost.division || lost.reports) {
    const bare = !kept && division.state === "none" && !work.reports.length && !work.reportsUnread;
    sections.push({ key: "team", name: "Team", meta: work.reports.length ? count(work.reports.length, "report") : lost.division || lost.reports ? "Not kept" : "", ...(bare && { bare }) });
  }
  if (work.check.state !== "none" || work.owed || lost.check) {
    const bare = !kept && lost.check && work.check.state !== "empty" && !notChecked && !writtenAgain(card);
    sections.push({ key: "check", name: "End check", meta: checkSaid(work), ...(work.check.state === "present" && { at: work.check.at }), ...(bare && { bare }) });
  }
  const again = of("matches"), sentenceNow = [workSentence(work, ctx, n, told.length), again > 0 && `${again} changed and checked again.`].filter(Boolean).join(" ");
  return {
    sentence: sentenceNow, steps, now, beside: besideOf(optional, card), optional, optionalFirst: standFirst(optional, tally, work, ctx), sections,
    opens: open && !landed ? "differences" : rows.length ? "promises" : work.agreed.state !== "none" ? "agreed" : undefined,
    left: notAnswered(work, ctx, sentenceNow),
    ...(notChecked && { notChecked }),
    reviewOff,
  };
}

/** True now: the chat's own turn, and its workers. */
export const liveLine = (busy: boolean, workers: number): string =>
  dots(busy && "The chat is working now", workers > 0 && `${count(workers, "worker")} running`);

/* ---- Sections ---- */

/** At the end of a kept copy's rows. */
export const notKeptLine = (n: number): string => (n === 1 ? "1 more promise wasn't kept." : `${n} more promises weren't kept.`);
/** Why a part can't be shown, in the tab's words. */
export const unreadLine = (u: SpecUnread): string => (u.tooLong ? "This is too long to show here." : `Can't be read: ${u.why}`);

/** The one live worker with this name; with several, nobody can say whose report it is. */
export function liveNamed(workers: readonly WorkerInfo[], name: string): WorkerInfo | undefined {
  const mine = workers.filter(w => w.name === name && ["starting", "running", "waiting", "stopping"].includes(w.status));
  return mine.length === 1 ? mine[0] : undefined;
}

/** One report's line: how many promises it covers, how many it says are met. One in a form of its own has no count. */
export function reportLine(report: SpecReport, rows: readonly SessionSpecRow[]): string {
  if (report.unreadable) return unreadLine(report.unreadable);
  if (report.empty) return "Nothing reported yet.";
  const n = report.promises.length;
  const met = rows.filter(r => r.drafts.some(d => d.reports?.some(x => x.report === report.key && x.met === "yes"))).length;
  return !n ? "" : n === 1 ? dots("1 promise", met > 0 && "says met") : dots(promises(n), met > 0 && `${met} say met`);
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
