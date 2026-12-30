// A block of work with an agreed list (§app.subagents-pane/spec-tab-work, -agreed, -team, -differences, -kept): its
// sentence, steps, sections, the optional differences and a row's extra words. Every word is §design.copy-deck/spec-tab's.
// The server sends facts only; nothing here says more than one of them. Pure: no Solid, no DOM.
import type { SessionWorktreeInfo, WorkerInfo } from "../../shared/protocol";
import type { SessionSpecGroup, SessionSpecRow, SessionSpecView, SpecAgreedBlock, SpecDifference, SpecDifferences, SpecDifferenceWords, SpecJump, SpecMark, SpecReport, SpecUnread, SpecWork } from "../../shared/session-spec";
import { reportSections } from "../../shared/spec-report";
import { queueRow, sentence, short } from "./merge-queue";
import { allLanded, blockSentence, branchName, count, firstMoved, isChanged, rowsMissing, type RowDiffers, type SpecPage, treeOf } from "./session-spec";

type View = Extract<SessionSpecView, { read: "ok" }>;
const dots = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" · ");
const promises = (n: number) => count(n, "promise");
const lines = (n: number) => count(n, "line");
const gaps = (n: number) => count(n, "difference");

/* ---- Landed, marked, on record ---- */

const LANDED = ["landed", "merged", "cleaned-up"];
export interface Landing { target?: string; commit?: string; at?: number | string }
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
/** Written, though it may be too long to show. An empty one, or one that can't be read at all, tells nothing. */
const written = (f: SpecWork["check"]) => f.state === "present" || (f.state === "unreadable" && !!f.tooLong);
/** The end check's report is there, or was. */
const checkOn = (w: SpecWork) => written(w.check) || w.check.state === "not-kept";

/* ---- Differences ---- */

export const answerable = (c: SpecDifferences) => c.phase === "open" || c.phase === "implementing";
/** The mark's line, while nothing on the card or in its promises is newer than the mark. */
const lineOf = (mark: SpecMark | undefined, card: SpecDifferences | undefined) => (card?.sinceMark ? undefined : mark?.line);
/** The card's counts, the one place they are made. A dropped difference is none of them. `unsettled` is the total, not
    answered and not applied: the mark's own count while that still stands. `told`: each one's promise says so. */
export function tallyOf(card: SpecDifferences | undefined, mark?: SpecMark) {
  const live = !card || card.phase === "dropped" ? [] : card.questions.filter(q => q.state !== "dropped");
  const open = live.filter(q => q.state === "open"), counted = open.length + (live.length ? card?.notApplied ?? 0 : 0);
  const unsettled = (card?.sinceMark ? undefined : mark?.left) ?? counted;
  return { n: live.length, open: open.length, answered: live.length - open.length, unsettled, told: unsettled > 0 && unsettled === counted && open.every(q => q.unsettled) };
}
export interface DifferenceState { key: "open" | "answered" | "unapplied" | "left" | "dropped"; text: string; adds?: string }
/** One difference's state. The answer is the card's own words, never a verdict. */
export function differenceState(q: SpecDifference, card: SpecDifferences, settled: boolean, words?: SpecDifferenceWords): DifferenceState {
  const why = words?.dropped;
  if (q.state === "dropped" || (q.state === "open" && card.phase === "dropped")) return { key: "dropped", text: why ? `Dropped: ${why}` : "Dropped" };
  if (q.state === "open") return settled ? { key: "left", text: "Left open" } : { key: "open", text: "Not answered" };
  if (q.unsettled) return { key: "unapplied", text: "Answered, not applied: the promise still says it isn't settled." };
  const answer = words?.answer;
  return { key: "answered", text: answer ? `Answered: ${answer.option ?? answer.text}` : "Answered", ...(q.on && { adds: "On the promise's record." }) };
}

export interface OptionalBlock { key: string; title: string; answered?: string; body: string; button?: "Review in Chat" | "Open the Reply"; jump?: SpecJump; group?: string }
const LEAVE = "What you leave stays on record as open, never as accepted.";
function optionalCard(card: SpecDifferences, group?: string): OptionalBlock | undefined {
  const { n, open, answered } = tallyOf(card);
  if (!open || !answerable(card)) return;
  return { key: `${group ?? ""}:${card.card}`, title: `${gaps(n)} from what you agreed`, ...(answered && { answered: `${answered} of ${n} answered.` }),
    body: `Answer them, tell the chat to go ahead, or land as it is. ${LEAVE}`, ...(card.jump && { button: "Review in Chat", jump: card.jump }), group };
}
/** What may be looked at or left before the branch is marked done: never something that needs you. */
export function optionalBlocks(view: View, page: SpecPage, trees: readonly SessionWorktreeInfo[]): OptionalBlock[] {
  const out: (OptionalBlock | undefined)[] = [];
  for (const { group, listed, unlisted } of page.blocks.values()) {
    if (group.mark || landingOf(group, trees)) continue;
    for (const work of [...listed.map(p => p.work), ...unlisted]) {
      if (work.differences) out.push(optionalCard(work.differences, group.key));
      else if (view.align === "off" && checkOn(work)) out.push({ key: work.key, title: "The end check has run",
        body: "Alignment cards are off in this chat, so any differences come in the chat's reply. Answer there, tell the chat to go ahead, or land as it is.",
        ...(work.reply && { button: "Open the Reply", jump: work.reply }), group: group.key });
    }
  }
  return [...out, ...(view.cards ?? []).map(card => optionalCard(card))].filter(b => !!b);
}

/* ---- A row's words ---- */

export interface RowFact { key: "who" | "report" | "nobody" | "first" | "differs"; text: string }
const FIRST = { reworded: "Reworded since first written", added: "Added after the first wording", removed: "Removed since first written" } as const;
/** A report that can't be read may cover the promise too, so then nothing reads "says met". */
const reportsWhole = (w: SpecWork) => !w.reportsUnread && !w.reports.some(r => r.unreadable);
const saysMet = (row: SessionSpecRow, works: readonly SpecWork[]) => row.drafts.every(d => !d.reports?.length ||
  (d.reports.every(r => r.met === "yes") && works.every(w => w.draft !== d.draft || reportsWhole(w))));
export const reporters = (row: SessionSpecRow): string[] => [...new Set(row.drafts.flatMap(d => d.reports?.map(r => r.name) ?? []))];
/** What an agreed list adds to a row: who reported on it, their word for it, how its wording moved, and how it differs. */
export function rowFacts(row: SessionSpecRow, works: readonly SpecWork[], differs: RowDiffers | undefined, settled: boolean): RowFact[] {
  const names = reporters(row), out: RowFact[] = [];
  if (names.length) out.push({ key: "who", text: names.length > 2 ? `${names[0]}, ${names[1]} and ${names.length - 2} more` : names.join(", ") }, { key: "report", text: saysMet(row, works) ? "says met" : "reported" });
  if (row.drafts.some(d => d.nobody && d.landing !== "landed")) out.push({ key: "nobody", text: "Nobody can take it" });
  for (const text of new Set(row.drafts.filter(firstMoved).map(d => FIRST[d.first as keyof typeof FIRST]))) out.push({ key: "first", text });
  if (differs?.size) out.push({ key: "differs", text: ![...differs.values()].includes("open") ? "Differs · answered" : settled ? "Difference left open" : "Differs · not answered" });
  return out;
}

/* ---- A piece of work ---- */

export type StepKey = "agreed" | "promises" | "divided" | "built" | "check" | "differences" | "marked" | "landed";
export type StepState = "done" | "todo" | "not-kept";
export interface Step { key: StepKey; name: string; state: StepState; fact?: string; at?: string | number }
export const stepSaid: Record<StepState, string> = { done: "done", todo: "not yet", "not-kept": "not kept" };
export type SectionKey = "differences" | "agreed" | "promises" | "team" | "check";
export interface Section { key: SectionKey; name: string; meta: string; at?: string }
export interface NotAnswered { text: string; jump?: SpecJump }
export interface WorkView {
  sentence: string;
  steps: Step[];
  /** The furthest step anything is on record for, as the closed line says it. */
  now: Step;
  sections: Section[];
  /** The one that opens by itself. */
  opens?: SectionKey;
  left?: NotAnswered;
  /** End review is off and nothing of it is on record. */
  reviewOff: boolean;
}
export interface WorkContext { group: SessionSpecGroup; align?: View["align"]; endReview?: View["endReview"]; workers?: number; landing?: Landing }

export const opensChecked = (line: string | undefined) => !!line && /^checked\b/i.test(line.trim());
/** What a branch marked done or landed still has to answer, with the way to it. Nothing once the card takes no answer. */
export function notAnswered(work: SpecWork, ctx: WorkContext, said = ""): NotAnswered | undefined {
  const { mark } = ctx.group, card = work.differences;
  if (!mark && !ctx.landing) return;
  const { open } = tallyOf(card);
  if (card) return open && answerable(card) ? { text: `${open} not answered. You can still answer ${open === 1 ? "it" : "them"}.`, jump: card.jump } : undefined;
  // The mark's own line, unless the sentence above is that line already.
  return mark?.left && mark.line && !said.startsWith(sentence(mark.line)) ? { text: mark.line } : undefined;
}

/** Its mark covers every draft of the worktree: with several, none of them can take its line or its count as its own. */
const markOf = ({ group }: WorkContext): SpecMark | undefined =>
  group.mark && (group.works ?? []).filter(w => w.agreed.state !== "none" || w.differences).length > 1 ? { ...group.mark, line: undefined, left: undefined } : group.mark;

/** The mark's own line, when that is the block's sentence: marked done, not landed, and nothing newer than the mark. */
function saidByMark(work: SpecWork, ctx: WorkContext): string | undefined {
  const line = ctx.landing || work.source === "kept" ? undefined : lineOf(markOf(ctx), work.differences);
  return opensChecked(line) ? line : undefined;
}

/** The first that holds: landed or only kept, marked done, then how far it has got. */
function workSentence(work: SpecWork, ctx: WorkContext, n: number, reported: number): string {
  const mark = markOf(ctx), { rows } = ctx.group, works = [work, ...(ctx.group.works ?? [])], card = tallyOf(work.differences, mark), has = checkOn(work) || card.n > 0, kept = work.source === "kept";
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
  if (card.n) {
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

export function workView(work: SpecWork, rows: readonly SessionSpecRow[], ctx: WorkContext): WorkView {
  const mark = markOf(ctx), { landing, align } = ctx, settled = !!mark || !!landing;
  const mine = ctx.group.rows.filter(r => isChanged(r) && r.drafts.some(d => d.draft === work.draft));
  const told = mine.filter(r => r.drafts.some(d => d.draft === work.draft && d.reports?.length));
  const n = mine.length, card = work.differences, { n: gone, open, answered, unsettled } = tallyOf(card, mark), check = checkOn(work);
  const checkMeta = written(work.check) ? "Report written" : work.check.state === "not-kept" ? "Report not kept" : work.check.state === "unreadable" ? "Can't be read" : work.owed ? "None on record yet" : "";
  const steps: Step[] = [];
  const step = (key: StepKey, name: string, state: StepState | boolean, fact?: string, at?: string | number) =>
    void steps.push({ key, name, state: typeof state === "string" ? state : state ? "done" : "todo", ...(fact && { fact }), ...(at && { at }) });

  const { agreed } = work, listMeta = agreed.state === "ok" ? dots(!!agreed.lines && lines(agreed.lines), !!agreed.replaced && `${agreed.replaced} replaced`) : "Can't be read";
  step("agreed", "Agreed list", agreed.state === "ok", listMeta, agreed.state === "ok" ? agreed.at : undefined);
  const wording = { present: "first wording saved", "not-kept": "first wording not kept", none: "", unreadable: "" }[work.firstWording.state];
  step("promises", "Promises written", n > 0, n ? dots(promises(n), wording) : undefined, n && work.firstWording.state === "present" ? work.firstWording.at : undefined);
  const { division } = work;
  if (division.state !== "none" || ctx.workers) {
    step("divided", "Divided", division.state === "not-kept" ? "not-kept" : written(division),
      written(division) ? "On record" : division.state === "not-kept" ? "Not kept" : division.state === "unreadable" ? "Can't be read" : undefined, division.state === "present" ? division.at : undefined);
  }
  if (work.reportsNotKept) step("built", "Built", "not-kept", "Reports not kept");
  else step("built", "Built", check || settled || (n > 0 && !rowsMissing([work]) && told.length === n && mine.every(r => saysMet(r, [work]))), told.length ? `${told.length} of ${n} promises reported` : undefined);
  if (work.check.state !== "none" || work.owed) {
    step("check", "End check", work.check.state === "not-kept" ? "not-kept" : check, checkMeta || undefined,
      work.check.state === "present" ? work.check.at : undefined);
  }
  const byMark = card ? 0 : mark?.left ?? 0;
  const cardMeta = !gone ? "" : settled && unsettled ? `${unsettled} not settled` : answered || settled ? `${answered} of ${gone} answered` : undefined;
  if (card) step("differences", "Differences", !unsettled, cardMeta ?? `${gone}, optional`);
  else if (byMark) step("differences", "Differences", false, `${byMark} not settled${align === "off" ? ", in the chat's reply" : ""}`);
  step("marked", "Marked done", !!mark, mark && dots(`at ${mark.commit}`, lineOf(ctx.group.mark, card)), mark?.at);
  step("landed", "Landed", !!landing, landing && [landing.target, landing.commit && `at ${landing.commit}`].filter(Boolean).join(" "), landing?.at);
  // A step only counts as reached for something on record: a check that is owed isn't.
  const last = steps.filter(s => s.state === "done" || (s.fact && s.state === "todo" && (s.key !== "check" || check))).at(-1) ?? steps[0]!;
  // Closed, it doesn't repeat the line that is the sentence above it.
  const now = last.key === "marked" && mark && saidByMark(work, ctx) ? { ...last, fact: `at ${mark.commit}` } : last;

  const sections: Section[] = [];
  const replies = !card && align === "off" && (check || byMark > 0);
  if (card?.questions.length) sections.push({ key: "differences", name: "Differences", meta: cardMeta ?? `${gone} · optional` });
  else if (replies) sections.push({ key: "differences", name: "Differences", meta: byMark ? `${byMark} not settled` : "" });
  if (agreed.state !== "none") sections.push({ key: "agreed", name: "What you agreed", meta: listMeta });
  if (rows.length || work.promisesUnread) sections.push({ key: "promises", name: "Promises", meta: rows.length ? String(rows.length) : "Can't be read" });
  if (division.state !== "none" || work.reports.length || work.reportsNotKept || work.reportsUnread) {
    sections.push({ key: "team", name: "Team", meta: work.reports.length ? count(work.reports.length, "report") : division.state === "not-kept" || work.reportsNotKept ? "Not kept" : "" });
  }
  if (work.check.state !== "none" || work.owed) {
    sections.push({ key: "check", name: "End check", meta: checkMeta, ...(work.check.state === "present" && { at: work.check.at }) });
  }
  const sentenceNow = workSentence(work, ctx, n, told.length);
  return {
    sentence: sentenceNow, steps, now, sections,
    opens: open && !settled ? "differences" : rows.length ? "promises" : agreed.state !== "none" ? "agreed" : undefined,
    left: notAnswered(work, ctx, sentenceNow),
    reviewOff: ctx.endReview === "off" && work.check.state === "none" && !work.owed && !card,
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
