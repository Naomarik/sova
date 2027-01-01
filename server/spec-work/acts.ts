// What is recorded beside the reviews: builders' results and questions, who has a fix, and with alignments off what the
// user was shown and said. Each runs on one Desk.
import { randomUUID } from "node:crypto";
import type { HEntry } from "../../shared/harness";
import type { AnswerItem, FindingRound, LedgerCaller, LineOf, ResultItem, ReviewCall, WorkId } from "../../shared/spec-ledger";
import { SENT_MARKERS } from "../../pi-config/extensions/worktrees/landing.ts";
import { decisionTextProblem } from "../../pi-config/extensions/spec/core/fields.mjs";
import { stateWords } from "./answers";
import { Desk, isAt, isMine, type Known, numberIn, type Place, placeOf, reachOf, Refused, refuse, rootsFor } from "./desk";
import { fold, type Folded, lastOf, onHeading, roundOf } from "./fold";
import { draftIdentity, officialPromise } from "./held";
import { sessions } from "./sessions";
import { isChoice, settled } from "./standing";
import { byOf, officialWork, store } from "./works";

type Of<K extends ReviewCall["op"]> = Extract<ReviewCall, { op: K }>;
const mineOf = (c: LedgerCaller) => new Set([c.session, ...(c.took ?? [])]);
const theDifference = (d: Desk, id: string): Known => d.known(id.trim()) ?? refuse(`${id} is no difference of ${d.place.draft}.`);
/** The question of its round is on a card. */
export const onCard = (k: Known): boolean => { const r = roundOf(k.x); return r.asked?.source.from === "card" && !r.dropped && k.x.lastStep?.step !== "dropped"; };

// ── builders ─────────────────────────────────────────────────────────────────

export async function result(caller: LedgerCaller, call: Of<"result">): Promise<string> {
  if (!call.results.length) refuse("Name at least one result.");
  const place = await placeOf(caller, call), told = new Map<string, { id: string; work: WorkId }>();
  for (const r of call.results) { const q = r.question?.trim(); if (q && NUMBER.test(q)) { const at = await askedIn(caller, { question: q, draft: place.draft, root: place.root }); told.set(q, { id: at.id, work: at.place.work! }); } }
  return Desk.at(caller, place, async (d) => {
    const isLine = (id: string) => /^A\d+$/.test(id), agreed = (x: string) => d.held.lines.some((l) => l.id === x), round = (id: string) => { const k = d.known(id.trim()); return k && { find: k.x.finding.id, round: roundOf(k.x).n }; };
    const items = call.results.map((r): ResultItem => {
      const id = r.id?.trim() ?? "", line = r.line?.trim(), fixes = r.fixes ? round(r.fixes) : undefined, question = r.question?.trim(), asked = question ? told.get(question) : undefined;
      if (asked && asked.work !== d.place.work) refuse(`Question ${asked.work}:${asked.id} is of earlier work, not of this. Say in question what you ask now.`);
      return { ...(isLine(id) ? { line: id } : { promise: id }), said: r.result, ...(r.part?.trim() ? { part: r.part.trim() } : {}), ...(asked ? { asked: asked.id } : question ? { question } : {}), ...(line ? { line } : {}), ...(fixes ? { fixes } : {}) };
    });
    const number = items.some((i) => i.said === "stopped") ? await numberIn(caller, d.place.work) : String;
    const said = (l: LineOf<"result">) => [`Saved: ${l.items.map(saying).join(", ")}.`, ...l.items.flatMap((i, n) => {
      const about = i.promise ?? i.line, id = askedBy(i, l, n), over = d.f.asked.get(id)?.ended;
      return i.said !== "stopped" ? [] : over ? [`Question ${number(id)}, about ${about}, was ${over.how}: it isn't asked again.`] : [`Your question about ${about} is ${number(id)}. It stays open until the user answers it or you withdraw it.`];
    })].join("\n");
    // The very same said before: nothing is saved twice. A fix is another one where the difference was given out anew since.
    const mine = d.f.resultLines.filter((l) => l.by.session === caller.session && l.root === d.place.root), had = lastOf(mine, (l) => JSON.stringify(l.items) === JSON.stringify(items));
    // Each record counts its own lines: an earlier work's has the line that told it of this very result.
    const anew = ({ find }: FindingRound) => { const k = d.known(find)!, at = k.work === d.place.work ? had!.seq : [...k.from.from.values()].find((l) => l.work === d.place.work && l.line === had!.seq)?.seq; return at !== undefined && (roundOf(k.x).sent?.seq ?? 0) > at; };
    if (had && !items.some((i) => i.fixes && anew(i.fixes))) {
      const names = new Set(items.map((i) => i.promise ?? i.line)), now = d.f.results.filter((r) => r.by.session === caller.session && r.root === d.place.root && names.has(r.promise ?? r.line) && r.seq > had.seq);
      const over = had.items.flatMap((i, n) => (i.said === "stopped" ? d.f.asked.get(askedBy(i, had, n)) ?? [] : [])).filter((q) => q.ended);
      if (!now.length && !over.length) return said(had);
      if (!call.again) return [
        "You recorded just this before, so nothing was added.", ...(now.length ? [`You recorded something newer since, which stands: ${now.map(saying).join(", ")}.`] : []), ...over.map((q) => `Question ${number(q.id)} was ${q.ended!.how}.`), ANEW,
      ].join("\n");
    }
    for (const [n, i] of items.entries()) {
      const r = call.results[n]!, id = r.id?.trim() ?? "", stopped = i.said === "stopped";
      // A fix may have put the promise back to what it was: the work no longer changes it, and the fix is of it all the same.
      const k = r.fixes ? theDifference(d, r.fixes) : undefined, back = !!k && [k.x.subject, k.x.finding.home, k.x.finding.about].includes(id);
      if (isLine(id) ? !stopped || !agreed(id) : !back && !d.held.promises.some((p) => p.id === id)) refuse(isLine(id) ? (agreed(id) ? `A result is of a promise; only stopped can be about ${id} alone.` : `The agreed list has no line ${id} that stands.`) : `${d.place.draft} doesn't change ${id || "a promise with no id"}.`);
      if (i.line && !agreed(i.line)) refuse(`The agreed list has no line ${i.line} that stands.`);
      if (stopped && !i.question && !i.asked) refuse(`Say in question what you ask about ${id}.`);
      if (!stopped && (i.question || i.asked || i.line)) refuse("question and line go with stopped alone.");
      const q = i.asked && d.f.asked.get(i.asked);
      if (q && (q.kind !== "stopped" || !mineOf(caller).has(q.by.session ?? ""))) refuse(`Question ${number(q.id)} is ${q.by.name ?? "another worker"}'s, not yours. Say in question what you ask.`);
      if (q && !sameSubject(q, i)) refuse(`Question ${number(q.id)} is about ${q.promise ?? q.line}, not ${id}.`);
      if (k) {
        const { sent } = roundOf(k.x);
        if (settled(d.state(k))) refuse(`${r.fixes} is settled already.`);
        if (!sent || !mineOf(caller).has(sent.to)) refuse(sent ? `${r.fixes} was given to ${sent.name}, not to you.` : `${r.fixes} wasn't given to anyone. The chat records who has it first.`);
      }
    }
    // Whether it is one of those or one more, its words don't say: the worker does.
    const before = call.again ? [] : items.flatMap((i) => { const had = i.question ? [...d.f.asked.values()].filter((q) => q.kind === "stopped" && mineOf(caller).has(q.by.session ?? "") && sameSubject(q, i)) : []; return had.length ? [{ about: i.promise ?? i.line, had }] : []; });
    if (before.length) refuse([
      ...before.map(({ about, had }) => `You asked about ${about} before: ${had.map((q) => `question ${number(q.id)} ("${q.text}", ${q.ended?.how ?? "open"})`).join(", ")}.`),
      `If it is that question, make the call again with its number in question, in place of the words: "${number(before[0]!.had.at(-1)!.id)}". If it is one more, keep the words and add again: true. A call can have both: the number for the one, the words and again: true for the other.`,
    ].join("\n"));
    const line = d.add({ kind: "result", root: d.place.root, items }) as LineOf<"result">;
    d.tell();
    return said(line);
  }, { reach: reachOf(caller, call.results.flatMap((r) => r.fixes ?? [])) });
}
/** A question's number, alone or with its work. */
const NUMBER = /^(?:wk_[\w-]+:)?\d+\.\d+$/;
const askedBy = (i: ResultItem, l: { seq: number }, n: number): string => i.asked ?? `${l.seq}.${n}`;
const sameSubject = (q: { promise?: string; line?: string }, i: ResultItem): boolean => (!!i.promise && q.promise === i.promise) || (!!i.line && q.line === i.line);
const saying = (i: ResultItem) => `${i.promise ?? i.line} ${i.said}${i.part ? ` (${i.part})` : ""}`;
const ANEW = "To record it once more all the same, make this call with again: true.";

export async function nobody(caller: LedgerCaller, call: Of<"nobody">): Promise<string> {
  const why = call.why.trim();
  if (!why) refuse("Say in why nobody can take it.");
  return Desk.at(caller, await placeOf(caller, call), async (d) => {
    if (!d.held.promises.some((p) => p.id === call.id)) refuse(`${d.place.draft} doesn't change ${call.id}.`);
    const asked = [...d.f.asked.values()].filter((q) => q.kind === "nobody" && q.promise === call.id), open = asked.find((q) => !q.ended);
    // The very same call of this caller again. Of any other, its words say nothing of whether it is another question.
    const had = lastOf(asked, (q) => q.by.session === caller.session && q.text === why), number = await numberIn(caller, d.place.work);
    if (had?.ended && !call.again) return `You recorded just this before, so nothing was added. Question ${number(had.id)} was ${had.ended.how}.\n${ANEW}`;
    if (open && open !== had) refuse(`Another question isn't needed: question ${number(open.id)} from ${open.by.name ?? "another worker"} already asks what becomes of ${call.id}, which nobody can take ("${open.text}"). It stays open until the user answers it.`);
    return `Saved as question ${number(open?.id ?? `${d.add({ kind: "nobody", root: d.place.root, promise: call.id, why }).seq}.0`)}: nobody can take ${call.id}. It stays open until the user answers it.`;
  });
}
/**
 * The work a question is of. Its number is a line of one record, so a follow-up that took an earlier work's name can have
 * the same one: where two fit, open or not, each is named with its work, and that is how the next call names it. An open
 * one is no better guess: a call made again may be of the other, which it ended.
 */
async function askedIn(caller: LedgerCaller, call: { question: string; draft?: string; root?: string }): Promise<{ place: Place; id: string }> {
  const [, work, id = ""] = /^(?:(\S+):)?(\S*)$/.exec(call.question.trim()) ?? [];
  const here = await placeOf(caller, call, true).catch((e: unknown) => { if (e instanceof Refused) return e; throw e; });
  const at = new Map<WorkId, Place>(), index = await store.index();
  for (const e of index.values()) if (isMine(caller)(e) && isAt(caller, call.root)(e) && e.work.startsWith("wk_") && (call.draft === undefined || e.header.draft === call.draft)) at.set(e.work, { root: [...e.roots].at(-1)!, draft: e.header.draft, work: e.work });
  if (!(here instanceof Refused)) { const who = draftIdentity(here.root, here.draft), own = here.work ?? (who && "work" in who ? who.work : undefined), e = own && index.get(own); if (own && (!e || isAt(caller, call.root)(e))) at.set(own, { ...here, work: own }); }
  const all = [...at].flatMap(([w, place]) => { const got = store.read(w); return got && "lines" in got ? [{ w, place, asked: fold(got.lines).asked }] : []; });
  const fits = all.filter((x) => (!work || x.w === work) && x.asked.has(id));
  if (fits.length === 1) return { place: fits[0]!.place, id };
  if (fits.length) refuse(`${id} is a question of ${fits.length} works: make the call again with ${fits.map((x) => { const q = x.asked.get(id)!; return `${x.w}:${id} ("${q.text}", ${q.ended?.how ?? "open"})`; }).join(" or ")}.`);
  const others = all.flatMap((x) => [...x.asked.values()].filter((q) => !q.ended).map((q) => `${all.length > 1 ? `${x.w}:` : ""}${q.id}`));
  if (!others.length && here instanceof Refused) throw here;
  return refuse(`There is no question ${call.question} here${others.length ? `. Open ones: ${others.join(", ")}` : ""}.`);
}
async function ends(caller: LedgerCaller, call: { question: string; draft?: string; root?: string }, how: "answered" | "withdrawn"): Promise<string> {
  const { place, id } = await askedIn(caller, call);
  return Desk.at(caller, place, async (d) => {
    const q = d.f.asked.get(id)!;
    if (how === "withdrawn" && !mineOf(caller).has(q.by.session ?? "")) refuse(`Question ${q.id} is ${q.by.name ?? "another worker"}'s: only who asked it withdraws it.`);
    if (q.ended && q.ended.how !== how) refuse(`Question ${q.id} was ${q.ended.how} already.`);
    if (!q.ended) d.add({ kind: "ask-end", ask: q.id, how });
    return `Saved: question ${(await numberIn(caller, d.place.work))(q.id)} is ${how}.`;
  });
}
export const answered = (caller: LedgerCaller, call: Of<"question_answered">) => ends(caller, call, "answered");
export const withdraw = (caller: LedgerCaller, call: Of<"withdraw">) => ends(caller, call, "withdrawn");

export async function intent(caller: LedgerCaller, call: Of<"intent">): Promise<string> {
  const why = call.reason.trim(), authored = call.authored ? { authored: true as const } : {};
  if (!why) refuse("Say in reason why its words changed.");
  /** The same said before of this version: nothing more is saved. What was said since stands, unless it is meant anew. */
  const given = (f: Folded, root: string, pin: string): string | undefined => {
    const mine = f.intents.filter((i) => i.promise === call.id && i.root === root && i.by.session === caller.session), had = lastOf(mine, (i) => i.pin === pin && i.why === why && !!i.authored === !!call.authored), last = mine.at(-1)!;
    return !had || (had !== last && call.again) ? undefined : had === last ? "" : `You recorded just this before, so nothing was added. You recorded something newer since, which stands: "${last.why}"\n${ANEW}`;
  };
  if (call.draft === undefined) {
    const root = rootsFor(caller, call.root)[0]!, work = officialWork(caller.chat), p = officialPromise(root, call.id);
    if (!p) refuse(`There is no promise ${call.id} in the spec of ${root}. For one in a draft, name the draft.`);
    const had = await store.locked([work], () => {
      const got = store.read(work), had = given(fold(got && "lines" in got ? got.lines : []), root, p!.rev);
      if (had === undefined) store.append(work, { kind: "intent", root, promise: call.id, pin: p!.rev, ...authored, why }, byOf(caller), { draft: "" });
      return had;
    });
    return had || "Saved for the official promise. For a change in a draft, name the draft.";
  }
  return Desk.at(caller, await placeOf(caller, call), async (d) => {
    const p = d.held.promises.find((x) => x.id === call.id) ?? refuse(`${d.place.draft} doesn't change ${call.id}.`), pin = p.pin ?? p.rev;
    const had = given(d.f, d.place.root, pin);
    if (had === undefined) d.add({ kind: "intent", root: d.place.root, promise: p.id, pin, ...authored, why });
    return had || `Saved: why ${p.id} changed. It is no review.`;
  });
}

// ── the chat ─────────────────────────────────────────────────────────────────

/** Whoever `to` names: a worker of this chat, or the chat itself. */
export function takerOf(caller: LedgerCaller, to: string): { to: string; name: string } {
  if (to.trim().toLowerCase() === "me") return { to: caller.session, name: caller.name };
  const got = sessions().workerOf(caller.chat, to.trim());
  return "refused" in got ? refuse(got.refused) : { to: got.session, name: got.name };
}
/** Who reviews this work changes nothing in it, or nobody could say that it was mended. */
export function noReviewer(d: Desk, who: { to: string; name: string }): void {
  if ([...d.f.assigns.values()].some((a) => a.line.to === who.to)) refuse(`${who.name} reviews this work, so it can't have a change to make: give it to somebody else.`);
}
export async function sent(caller: LedgerCaller, call: Of<"sent">): Promise<string> {
  if (!call.differences.length) refuse("Name at least one difference.");
  const who = takerOf(caller, call.to);
  return Desk.at(caller, await placeOf(caller, call, true), async (d) => {
    noReviewer(d, who);
    const out = new Map<WorkId, FindingRound[]>();
    for (const id of new Set(call.differences)) {
      const k = theDifference(d, id), r = roundOf(k.x), state = d.state(k);
      if (settled(state)) refuse(`${id} is settled already: ${stateWords(state)}.`);
      if (onCard(k)) refuse(`${id} has a question on a card: record who has it with align's fix.`);
      if (r.answer && !r.answer.released) refuse(`The user's answer to ${id} isn't released yet: they say go ahead first.`);
      if (r.answer?.choice === "accept") refuse(`The user accepted ${id} as it was built: there is nothing to change.`);
      if (r.sent?.to === who.to && (r.fixed?.seq ?? 0) < r.sent.seq) continue;
      out.set(k.work, [...(out.get(k.work) ?? []), { find: id, round: r.n }]);
    }
    for (const [w, them] of out) { const fact = { kind: "sent" as const, items: them.map((x) => ({ ...x, ...who })) }; if (w === d.place.work) d.add(fact); else d.addTo(w, fact); }
    return `Saved: ${who.name} has ${call.differences.join(", ")}. ${who.to === caller.session ? "When it is fixed, record it" : "When it is fixed, that worker records it"} with result and fixes; then someone who didn't fix it reviews it again.`;
  }, { reach: reachOf(caller, call.differences) });
}

/** With a card for this work, the card is where the user is asked and answers. */
const noCard = (d: Desk) => { if (d.f.card) refuse(`This work has a card of differences (${d.f.card.card}): ask and record answers there.`); };

export async function shown(caller: LedgerCaller, call: Of<"shown">): Promise<string> {
  const asks = new Map(call.questions.map((q) => [q.difference.trim(), q.ask?.trim() ?? ""]));
  if (!asks.size) refuse("Name at least one difference.");
  if (asks.size !== call.questions.length) refuse("One difference is asked about twice.");
  for (const [id, ask] of asks) if (ask && (QUOTE.test(ask) || RECORD_ID.test(ask) || decisionTextProblem("ask", ask))) refuse(`The question about ${id} can end up in the published spec: put it on one line, in your own words, with no quotation marks or backticks (an apostrophe only inside a word), ids or home paths, or leave ask out.`);
  return Desk.at(caller, await placeOf(caller, call, true), async (d) => {
    noCard(d);
    const items = new Map<WorkId, AnswerItem[]>();
    for (const [id, ask] of asks) {
      const k = theDifference(d, id), r = roundOf(k.x);
      if (isChoice(k.x)) refuse(`${id} is a choice left to you: list it under Choices made, it asks nothing.`);
      const over = settled(d.state(k));
      if (!over && r.asked && !r.answer && !r.dropped && (!ask || ask === r.asked.ask)) continue;
      items.set(k.work, [...(items.get(k.work) ?? []), { find: id, round: r.n, step: "asked", ...(ask ? { ask } : {}), source: { from: "reply", session: caller.session } }]);
    }
    for (const [w, them] of items) if (w === d.place.work) d.add({ kind: "answer", items: them }); else d.addTo(w, { kind: "answer", items: them });
    return `Saved: your reply puts ${[...asks.keys()].join(", ")} to the user. Record each answer with answer once they gave it.`;
  }, { reach: reachOf(caller, [...asks.keys()]) });
}

/** The user's own message: typed by them in this chat, never one another session, a chat queue or the Overseer sent. */
export function typedMessage(branch: readonly HEntry[], id?: string): { id: string } | { refused: string } {
  const sentBy = new Map(branch.flatMap((h) => { const to = h.kind === "state" && Object.hasOwn(SENT_MARKERS, h.key) ? (h.data as { targetId?: unknown } | null)?.targetId : undefined; return typeof to === "string" ? [[to, SENT_MARKERS[(h as { key: string }).key]!] as const] : []; }));
  const users = branch.filter((h) => h.kind === "user" && typeof h.id === "string"), hits = id === undefined ? users.slice(-1) : users.filter((h) => h.id!.startsWith(id));
  if (hits.length !== 1) return { refused: id === undefined ? "There is no message of the user's in this chat yet." : `${id} is ${hits.length ? "more than one message" : "no message"} of the user's in this chat.` };
  const by = sentBy.get(hits[0]!.id!);
  return by ? { refused: `${id ?? "The newest message"} was sent by ${by}, not typed by the user. Name theirs in message.` } : { id: hits[0]!.id! };
}

export async function answer(caller: LedgerCaller, call: Of<"answer">, branch: () => readonly HEntry[]): Promise<string> {
  if (!call.answers.length) refuse("Name at least one answer.");
  if (new Set(call.answers.map((a) => a.difference)).size !== call.answers.length) refuse("One difference has two answers.");
  const from = typedMessage(branch(), call.message?.trim() || undefined);
  if ("refused" in from) return refuse(from.refused);
  return Desk.at(caller, await placeOf(caller, call, true), async (d) => {
    noCard(d);
    const source = { from: "reply" as const, session: caller.session, message: from.id }, items = new Map<WorkId, AnswerItem[]>(), after: (() => string)[] = [];
    for (const a of call.answers) {
      const k = theDifference(d, a.difference), r = roundOf(k.x), now = r.answer, text = a.text?.trim() ?? "", own: AnswerItem[] = [], at = { find: k.x.finding.id, round: r.n, source };
      if (isChoice(k.x)) refuse(`${a.difference} is a choice left to you: it asks nothing.`);
      if (!text) refuse(`Give in text what the user said about ${a.difference}.`);
      const over = settled(d.state(k)), same = now && now.choice === a.choice && now.text === text;
      if (over && !(same && now.released)) refuse(`${a.difference} is settled: ${stateWords(d.state(k))}. To ask again, put it to the user with shown first.`);
      if (!r.asked && !same) own.push({ ...at, step: "asked" });
      const decision = same ? now.decision! : `dec_${randomUUID()}`;
      if (!same) own.push(...(now ? [{ ...at, step: "replaced" as const, choice: now.choice, ...(now.decision ? { decision: now.decision } : {}) }] : []), { ...at, step: "given", choice: a.choice, decision, text });
      if (a.released && !(same && now.released)) own.push({ ...at, step: "released", choice: a.choice, decision });
      if (own.length) items.set(k.work, [...(items.get(k.work) ?? []), ...own]);
      const released = a.released || (same && now.released);
      after.push(() => `${a.difference}: ${!released ? `${a.choice}, recorded. It waits until the user says go ahead: then make the same call with released true.` : a.choice === "change" ? "to be changed. Record who has it with sent. No decision goes on the promise." : !d.now.held && !onHeading(k.x) ? "accepted. This work's draft is gone, so its decision has no place yet: begin a follow-up draft, then make this same call again with that draft's name, and you get the command that records it, with write_open to call after it." : d.undecided(k) ? "accepted. No decision can go where it is kept, so no decision is recorded." : !d.held.open.has(k.x.finding.home!) ? elsewhere(d, k) : `accepted. First record it on the promise, as it is here, then call write_open for ${d.place.draft}. Do both before the branch is next marked done.\n${decisionCommand(d.place, d.known(a.difference.trim())!)}`}`);
    }
    for (const [w, them] of items) if (w === d.place.work) d.add({ kind: "answer", items: them }); else d.addTo(w, { kind: "answer", items: them });
    return ["Saved.", ...after.map((words) => words())].join("\n");
  }, { reach: reachOf(caller, call.answers.map((a) => a.difference)) });
}
/** The draft the call names isn't the one its decision belongs in. */
function elsewhere(d: Desk, { x, work }: Known): string {
  const got = store.read(work), its = got && "header" in got ? got.header.draft : "";
  return `accepted, and it waits: ${d.place.draft} doesn't have ${x.finding.home}, so its decision has no place there. Make this same call again with ${its}, or a follow-up's draft that has the promise, and you get the command that records it, with write_open to call after it. Where no spec has that promise any more, call write_open first.`;
}
/** Somebody's own words can stand between these. An apostrophe inside a word is no quotation mark. */
const QUOTE = /["“”„‟«»‹›‘`]|(?<!\p{L})['’]|['’](?!\p{L})/u;
const RECORD_ID = /\b[a-z]+_[0-9a-f]{8}-/i;
/** One argument of a shell command, whatever is in it. */
const arg = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
/** The draft tool's own call for an accepted difference, with the id this record waits for. What it writes is published, so
 * it holds the chat's question and fixed words: nothing of a reviewer's, and nothing the user said. */
function decisionCommand(at: { root: string; draft: string }, k: Known): string {
  const { home } = k.x.finding, { answer, asked } = roundOf(k.x);
  const decision = { id: answer!.decision, at: answer!.at, target: home, statement: "Keep what was built.", ask: asked?.ask ?? "Is what was built here fine?", basis: "stated", recordedBy: "the chat" };
  return `node "$core/sova-spec-draft.mjs" decision ${arg(at.draft)} --id ${arg(home!)} --from-align ${arg(JSON.stringify({ spec: home, decision }))} --root ${arg(at.root)} --json --write`;
}
