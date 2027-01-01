// The card of differences and the record: one call for each change of the card, before that change is saved. It finds the
// work, checks what the questions are about, binds the card to it and records the steps that moved.
import { answerStanding, type AlignDocument, type AlignQuestion } from "../../pi-config/extensions/mode/align.ts";
import type { AnswerItem, AnswerSource, FindingId, LedgerCaller, WorkId } from "../../shared/spec-ledger";
import { noReviewer, takerOf } from "./acts";
import { Desk, isMine, type Known, placeOf, type Place, Refused, refuse } from "./desk";
import { roundOf } from "./fold";
import { sessions } from "./sessions";
import { isChoice, settled } from "./standing";
import { LedgerBroken, unusable } from "./store";
import { type Reach, store } from "./works";

export interface OtherCard { card: string; made: string; title: string }
export interface CardOnRecord {
  /** Not there for a card from before differences were recorded, where its work can't be told. */
  work?: WorkId;
  /** What each difference is, for the worker's card. */
  findings: Record<FindingId, { line?: string; agreed: string }>;
  /** What the user's answer to each question is, null where it has none that stands. */
  answers: Record<string, { decision: string; choice: "accept" | "change"; text: string; at: string; released: boolean } | null>;
  /** Who has each question's change, by the question. */
  sent: Record<string, { to: string; name: string; at: string }>;
  /** Live questions about a difference that was found by mistake, with why. */
  mistaken?: Record<string, string>;
}

/** One question for each difference: the live one, else the one dropped last. */
function questionsOf(doc: AlignDocument): AlignQuestion[] {
  const at = new Map<string, AlignQuestion>();
  for (const q of doc.questions) {
    if (!q.finding) continue;
    const had = at.get(q.finding);
    if (had && !had.dropped && !q.dropped) refuse(`${had.id} and ${q.id} ask about the same difference, ${q.finding}: keep one.`);
    if (!had || had.dropped) at.set(q.finding, q);
  }
  return [...at.values()];
}

async function workOf(caller: LedgerCaller, doc: AlignDocument, finds: readonly string[]): Promise<Place> {
  const { draft, work } = doc.differences!, e = work && (await store.index()).get(work);
  if (e) {
    const root = [...e.roots].filter((r) => caller.roots.includes(r)).at(-1) ?? (isMine(caller)(e) ? [...e.roots].at(-1) : undefined);
    if (root) return { root, draft: e.header.draft, work: e.work };
  }
  return placeOf(caller, { draft, finds }, true);
}
/** A card asks about its own work's differences and those its promises list, and goes on with one it asked about before. */
const reachOf = (caller: LedgerCaller, doc: AlignDocument, named: readonly string[]): Reach => ({
  named, mine: (_, x) => x.rounds.some(({ asked }) => asked?.source.from === "card" && asked.source.session === caller.session && asked.source.card === doc.id && asked.source.made === doc.createdAt),
});

/** Every answer the question had or has on this card. */
const answersOf = (q: AlignQuestion) => new Set([...(q.decisionHistory ?? []), q.decision].map((d) => d?.id));
/** The record's answer to it, when this card never had that one: the chat went back to before it was given. */
const newer = (k: Known, q: AlignQuestion) => { const { answer } = roundOf(k.x); return answer && !answersOf(q).has(answer.decision) ? answer : undefined; };

/** What moved on one question since the record last heard of it. Only what the card itself says takes a step back: a chat
 * that went back in its history sends an older card, and what that one lacks stays as it is. `drops`: this call drops it. */
function steps(k: Known, over: boolean, q: AlignQuestion, doc: AlignDocument, source: Extract<AnswerSource, { from: "card" }>, drops: boolean): AnswerItem[] {
  const { x } = k, r = roundOf(x), out: AnswerItem[] = [], find = x.finding.id, last = x.lastStep;
  const past = new Set((q.decisionHistory ?? []).map((d) => d.id)), now = q.decision?.id;
  const later = newer(k, q);
  if (q.dropped && later && !over) return drops ? refuse(`${q.id} can't be dropped from here: ${heldWords(later)}`) : [];
  if (q.dropped) return over || last?.step === "dropped" ? [] : [{ find, round: r.n, step: "dropped", why: q.dropped.why, source }];
  const again = () => over || !!(r.answer && (r.sent || r.fixed));
  let round = r.n;
  const at = (step: AnswerItem["step"], more: Partial<AnswerItem> = {}) => out.push({ find, round, step, ...more, source });
  // Its question is there again: another one, or the same one opened after it was dropped.
  const back = last?.step === "dropped" && (last.source.from !== "card" || last.source.q !== q.id || last.source.card !== source.card || last.source.made !== source.made || last.source.rev < source.rev);
  const withdrawn = !!r.answer?.decision && past.has(r.answer.decision), given = now !== undefined && !x.decided.has(now), choice = q.decision?.id === undefined ? undefined : q.decision.outcome;
  if (given && !choice) refuse(`${q.id}'s answer doesn't say whether it accepts what was built or asks for a change.`);
  const asks = back || (over ? withdrawn || given || (!r.asked && !r.answer) : withdrawn && (!given || again()) || (!r.asked && (now === undefined || given)));
  if (asks) { if (again()) round++; at("asked"); }
  if (given) {
    if (r.answer && !asks) at("replaced", { choice: r.answer.choice, ...(r.answer.decision ? { decision: r.answer.decision } : {}) });
    at("given", { choice, decision: now, text: q.decision!.text });
  }
  if (now !== undefined && (given || r.answer?.decision === now) && answerStanding(doc, q) === "released" && (given || !r.answer!.released)) at("released", { ...(choice ? { choice } : {}), decision: now });
  return out;
}

const heldWords = (a: { text?: string; choice: string; released: boolean }) => `the record of this work has the user's answer "${a.text ?? a.choice}"${a.released ? "" : ", not released yet"}, which this card doesn't: the chat went back to before it. That answer stands until the user gives another one here.`;

/**
 * Records what a card of differences says now, and answers what the record has on each of its questions. `cards`: the
 * chat's other cards of differences on its branch that aren't dropped. `drops`: the questions this call drops, and the
 * differences (find_…) it pointed a question away from.
 * `refused`: the change to the card isn't made. `unrecorded`: the record couldn't take it; the next call does.
 */
export async function putCard(caller: LedgerCaller, { doc, cards = [], drops = [] }: { doc: AlignDocument; cards?: readonly OtherCard[]; drops?: readonly string[] }): Promise<CardOnRecord | { refused: string } | { unrecorded: string }> {
  try {
    if (!doc.differences) return { refused: `${doc.id} is no card of differences.` };
    const questions = questionsOf(doc), finds = questions.map((q) => q.finding!), left = drops.filter((x) => x.startsWith("find_"));
    const place = await workOf(caller, doc, finds).catch((e: unknown) => { if (e instanceof Refused && !finds.length && doc.rev > 1) return undefined; throw e; });
    // None of its questions names a recorded difference, so there is nothing to check or to record: it goes on as it was.
    if (!place) return { findings: {}, answers: {}, sent: {} };
    return await Desk.at(caller, place, async (d) => {
      const had = d.f.card, mine = !!had && had.session === caller.session && had.card === doc.id && had.made === doc.createdAt;
      if (had && had.session !== caller.session && !(await sessions().gone(had.session))) refuse(`Another chat has this work's card of differences (${had.card}): differences are asked about there.`);
      const other = had && !mine ? cards.find((c) => c.card === had.card && c.made === had.made) : undefined;
      if (other && had!.session === caller.session) refuse(`${other.card} "${other.title}" is this work's card of differences: add the question to it.`);
      const source = { from: "card" as const, session: caller.session, card: doc.id, made: doc.createdAt, rev: doc.rev }, facts: { work: WorkId; items: AnswerItem[] }[] = [], give: { k: Known; to: string; name: string }[] = [];
      for (const q of questions) {
        const k = d.known(q.finding!);
        if (!k) { if (q.dropped) continue; refuse(`${q.id} asks about ${q.finding}, which is no difference of this work.`); }
        if (isChoice(k!.x)) refuse(`${q.id} asks about ${q.finding}, a choice left to you: mend it or keep it, and list it in your reply. It is never on the card.`);
        const items = steps(k!, settled(d.state(k!)), q, doc, { ...source, q: q.id }, drops.includes(q.id));
        const to = facts.find((x) => x.work === k!.work);
        if (items.length) { if (to) to.items.push(...items); else facts.push({ work: k!.work, items }); }
        // Who has the change, when the chat gives it in this call: one with `to` is this record's own answer to an earlier one.
        const { fix } = q, r = roundOf(k!.x), standing = items.find((i) => i.step === "given")?.decision ?? r.answer?.decision;
        if (!fix || fix.step !== "sent" || !fix.worker || fix.to || q.dropped) continue;
        if (fix.decision !== standing) { const later = newer(k!, q); refuse(later ? `${q.id}'s change can't be given from here: ${heldWords(later)}` : `${q.id}'s answer doesn't stand any more on the record of this work: reopen it and ask the user again first.`); }
        if (settled(d.state(k!)) && !items.length) refuse(`${q.id}'s difference is settled already: there is nothing to change.`);
        const who = takerOf(caller, fix.worker);
        noReviewer(d, who);
        if (r.sent?.to !== who.to || (r.fixed?.seq ?? 0) > r.sent.seq) give.push({ k: k!, ...who });
      }
      // What this call pointed a question away from is asked about no more, unless another question of the card does. An
      // older card only lacks it, which says nothing.
      for (const id of left) {
        const k = questions.some((q) => q.finding === id && !q.dropped) ? undefined : d.known(id), r = k && roundOf(k.x), was = r?.asked?.source;
        if (!k || !r || was?.from !== "card" || was.card !== doc.id || was.session !== caller.session || r.answer || r.dropped || r.ended) continue;
        const to = facts.find((x) => x.work === k.work), item: AnswerItem = { find: id, round: r.n, step: "dropped", why: "Its question asks about another difference now.", source: { ...source, q: was.q } };
        if (to) to.items.push(item); else facts.push({ work: k.work, items: [item] });
      }
      if (!mine) d.add({ kind: "card", session: caller.session, card: doc.id, made: doc.createdAt });
      const put = (work: WorkId, fact: Parameters<Desk["add"]>[0]) => (work === d.place.work ? d.add(fact) : d.addTo(work, fact));
      for (const { work, items } of facts) put(work, { kind: "answer", items });
      for (const { k, to, name } of give) put(k.work, { kind: "sent", items: [{ find: k.x.finding.id, round: roundOf(d.known(k.x.finding.id)!.x).n, to, name }] });
      const now = questions.flatMap((q) => { const k = d.known(q.finding!); return k ? [{ q, k, r: roundOf(k.x) }] : []; });
      const mistaken = Object.fromEntries(now.flatMap(({ q, r }) => (r.ended?.mistaken && !q.dropped && !q.decision ? [[q.id, r.ended.why!]] : [])));
      return {
        ...(Object.keys(mistaken).length ? { mistaken } : {}),
        work: d.place.work,
        findings: Object.fromEntries(now.map(({ k }) => [k.x.finding.id, { ...(k.x.finding.line ? { line: k.x.finding.line } : {}), agreed: k.x.finding.agreed }])),
        answers: Object.fromEntries(now.map(({ q, r: { answer: a } }) => [q.id, a?.decision ? { decision: a.decision, choice: a.choice, text: a.text ?? a.choice, at: a.at, released: a.released } : null])),
        sent: Object.fromEntries(now.flatMap(({ q, r }) => (r.sent && !q.dropped ? [[q.id, { to: r.sent.to, name: r.sent.name, at: r.sent.at }]] : []))),
      };
    }, { reach: reachOf(caller, doc, [...finds, ...left]) });
  } catch (e) {
    if (e instanceof Refused) return { refused: e.message };
    return { unrecorded: e instanceof LedgerBroken ? `the work's record can't be used: ${unusable(e.unread)}` : e instanceof Error ? e.message : String(e) };
  }
}
