// The card of differences and the record: one call for each change of the card, before that change is saved. It finds the
// work, checks what the questions are about, binds the card to it and records the steps that moved.
import { answerStanding, type AlignDocument, type AlignQuestion } from "../../pi-config/extensions/mode/align.ts";
import type { AnswerItem, AnswerSource, FindingId, LedgerCaller, WorkId } from "../../shared/spec-ledger";
import { noReviewer, takerOf } from "./acts";
import { Desk, type Known, placeOf, type Place, Refused, refuse } from "./desk";
import { roundOf } from "./fold";
import { sessions } from "./sessions";
import { isChoice, settled } from "./standing";
import { LedgerBroken } from "./store";
import { store } from "./works";

export interface OtherCard { card: string; made: string; title: string }
export interface CardOnRecord {
  work: WorkId;
  /** What each difference is, for the worker's card. */
  findings: Record<FindingId, { line?: string; agreed: string }>;
  /** Who has each question's change, by the question. */
  sent: Record<string, { to: string; name: string }>;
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
  const { draft, work } = doc.differences!, index = await store.index();
  if (work) {
    const e = index.get(work);
    if (e) {
      const at = [...e.roots].filter((r) => caller.roots.includes(r)), root = at.at(-1) ?? [...e.roots].at(-1);
      if (root) return { root, draft: e.header.draft, work };
    }
  }
  try { return await placeOf(caller, { draft }, true); } catch (e) {
    // The folder may be gone and the name used again: whichever work of this chat has every difference it asks about.
    const mine = [...index.values()].filter((x) => x.chats.has(caller.chat) && finds.length && finds.every((f) => x.finds.has(f)));
    if (mine.length === 1) return { root: [...mine[0]!.roots].at(-1)!, draft: mine[0]!.header.draft, work: mine[0]!.work };
    throw e;
  }
}

/** What moved on one question since the record last heard of it. Only what the card itself says takes a step back: a chat
 * that went back in its history sends an older card, and what that one lacks stays as it is. */
function steps(k: Known, over: boolean, q: AlignQuestion, doc: AlignDocument, source: Extract<AnswerSource, { from: "card" }>): AnswerItem[] {
  const { x } = k, r = roundOf(x), out: AnswerItem[] = [], find = x.finding.id, last = x.lastStep;
  const past = new Set((q.decisionHistory ?? []).map((d) => d.id)), now = q.decision?.id;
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

/**
 * Records what a card of differences says now. `cards`: the chat's other cards of differences on its branch that aren't
 * dropped. `refused`: the change to the card isn't made. `unrecorded`: the record couldn't take it; the next call does.
 */
export async function putCard(caller: LedgerCaller, { doc, cards = [] }: { doc: AlignDocument; cards?: readonly OtherCard[] }): Promise<CardOnRecord | { refused: string } | { unrecorded: string }> {
  try {
    if (!doc.differences) return { refused: `${doc.id} is no card of differences.` };
    const questions = questionsOf(doc), finds = questions.map((q) => q.finding!), place = await workOf(caller, doc, finds);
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
        const items = steps(k!, settled(d.state(k!)), q, doc, { ...source, q: q.id });
        const to = facts.find((x) => x.work === k!.work);
        if (items.length) { if (to) to.items.push(...items); else facts.push({ work: k!.work, items }); }
        // Who has the change, as the chat wrote it; one with `to` is this record's own answer to an earlier call.
        const { fix } = q, r = roundOf(k!.x), standing = items.some((i) => i.step === "given") ? items.find((i) => i.step === "given")!.decision : r.answer?.decision;
        if (!fix || fix.step !== "sent" || !fix.worker || fix.decision !== standing || q.dropped || q.decision?.id !== standing) continue;
        if (fix.to) { if (r.sent?.to !== fix.to && !r.fixed) give.push({ k: k!, to: fix.to, name: fix.worker }); continue; }
        const who = takerOf(caller, fix.worker);
        noReviewer(d, who);
        if (r.sent?.to !== who.to || (r.fixed?.seq ?? 0) > r.sent.seq) give.push({ k: k!, ...who });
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
        sent: Object.fromEntries(now.flatMap(({ q, r }) => (r.sent && !q.dropped ? [[q.id, { to: r.sent.to, name: r.sent.name }]] : []))),
      };
    }, { finds });
  } catch (e) {
    if (e instanceof Refused) return { refused: e.message };
    return { unrecorded: e instanceof LedgerBroken ? `the work's record ${e.unread.read === "damaged" ? "is damaged" : "can't be read"} (${e.unread.why})` : e instanceof Error ? e.message : String(e) };
  }
}
