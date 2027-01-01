// What the record of a piece of work says, as the Spec tab gets it: a row's two facts, each difference with its rounds, the
// end check and what needs the user. States as keys, never a sentence; the order is the record's own. Pure: it reads no
// file, and asks the chat's side (its card, its messages) through ChatSide.
import { type AlignQuestion, questionState } from '../pi-config/extensions/mode/align.ts';
import { type FindingRound, type FindingStanding, JOURNEY, type LineBy, type ReviewStanding, type RoundStanding, type Standing, type Subject, type SubjectStanding } from '../shared/spec-ledger';
import { SPEC_LEAST_FAR, type SpecDifferenceEntry, type SpecDifferenceList, type SpecDifferenceState, type SpecDifferenceText, type SpecDraftStatus, type SpecJump, type SpecNeed, type SpecOpen, type SpecOptionalSteps, type SpecResultCount, type SpecResultSaid, type SpecReviewProgress, type SpecSignOff } from '../shared/session-spec';
import { type AlignCard, placeJump } from './session-spec-differences';
import { groupsLeft } from './spec-work/index';
import { promiseId } from './session-spec-reads';

type Key = (...parts: string[]) => string;
type Question = AlignQuestion & { /** The difference it asks about. */ finding?: string };
const questionsOf = (card: AlignCard): readonly Question[] => card.doc.questions;
const last = <T,>(all: readonly T[], is: (one: T) => unknown): T | undefined => all.filter(is).at(-1);
/** What only the opened chat knows. Every place is one on the branch on screen, or none. */
export interface ChatSide {
  key: Key;
  /** This work's cards of differences, oldest first. */
  cards: readonly AlignCard[];
  /** The row of a promise in the work's block. */
  row(id: string): string | undefined;
  /** The row a call of this chat drew. */
  call(by: LineBy): SpecJump | undefined;
  /** The first word a worker finished with, from a time on. */
  finish(by: LineBy, from: string): SpecJump | undefined;
  /** A message by its id. */
  message(at: { session: string; entry: string }): SpecJump | undefined;
  /** Who reported it, where this chat has no place to show it: none when it was this chat, or nobody can tell. */
  reporter(by: LineBy): string | undefined;
  /** The name to show for a worker an old card names; none where it isn't one linked worker's. */
  worker(name: string): string | undefined;
}

// ---------------------------------------------------------------- one difference
const same = (f: Pick<FindingStanding, 'id'>, r: FindingRound) => r.find === f.id;
export const keyOf = (key: Key, f: Pick<FindingStanding, 'id'>) => key('find', f.id);
/** It was put to the user, and its question wasn't dropped since. */
export const wasPut = (f: FindingStanding): boolean => !f.dropped && f.rounds.some(r => r.asked);
/** Whether the work's promises have to be reviewed before a difference is put to the user, by the difference: it is neither
 * marked done nor landed since it was found. */
export type Owed = (f: FindingStanding) => boolean;
/** `owed`: as Owed says of it. */
export const asksUser = (f: FindingStanding, owed: boolean): boolean =>
  f.open && f.kind !== 'choice' && (!!f.dropped || (!wasPut(f) && (f.kind === 'stale' || !owed)));
export const stateNow = (f: FindingStanding, landed: boolean): SpecDifferenceState => (f.state === 'asked' && landed ? 'left' : f.state);
const who = (r: RoundStanding | undefined) => r?.fixed?.by.name ?? r?.sent?.name;

const far = (state: SpecDifferenceState) => { const at = (SPEC_LEAST_FAR as readonly SpecDifferenceState[]).indexOf(state); return at < 0 ? Infinity : at; };
/** The second fact of a row. `ids`: what the promise's own record lists; one no record here knows is open all the same. */
export function openOf(st: Pick<Standing, 'findings'>, subject: SubjectStanding | undefined, ids: readonly string[], at: { owed: Owed; landed: boolean }): SpecOpen | undefined {
  const mine = new Set(subject?.open), known = new Set(st.findings.map(f => f.id));
  const open = st.findings.filter(f => mine.has(f.id)).map(f => ({ state: stateNow(f, at.landed), round: f.round, worker: f.state === 'changing' ? who(f.rounds.at(-1)) : undefined, asks: asksUser(f, at.owed(f)) }));
  const elsewhere = new Set(ids.filter(id => !known.has(id))).size;
  const n = open.length + elsewhere;
  if (!n) return;
  const least = open.reduce<(typeof open)[number] | undefined>((a, b) => (!a || far(b.state) < far(a.state) ? b : a), undefined);
  return {
    n, ...(open.some(o => o.asks) ? { asks: true as const } : {}), far: least?.state ?? 'elsewhere',
    ...(least && least.round > 1 ? { round: least.round } : {}), ...(least?.worker ? { worker: least.worker } : {}),
  };
}
export const factsOf = (s: SubjectStanding | undefined): Pick<SpecDraftStatus, 'review' | 'reviewed' | 'settled'> =>
  ({ review: s?.state ?? 'never', ...(s?.state === 'never' && s.reviews.some(r => r.counts) ? { reviewed: true as const } : {}), ...(s?.settledSince ? { settled: true as const } : {}) });

// ---------------------------------------------------------------- the list of differences
interface Placed { entry: SpecDifferenceEntry; text: SpecDifferenceText }
/** Where a difference is looked at: its question, else the review where this chat made it, else its reviewer's last word;
 * with no card, the reply that showed it. */
function placeOf(f: FindingStanding, card: AlignCard | undefined, side: ChatSide): SpecJump | undefined {
  if (card) return placeJump(card).jump;
  const reply = last(f.rounds, r => r.asked?.reply)?.asked?.reply;
  return (reply && side.message(reply)) ?? side.call(f.by) ?? side.finish(f.by, f.at);
}
const questionOf = (q: AlignQuestion): Pick<SpecDifferenceText, 'topic' | 'question'> => ({
  topic: q.topic,
  question: { ask: q.ask, ...(q.context ? { context: q.context } : {}), options: (q.options ?? []).map(({ label, tradeoff }) => ({ label, tradeoff })) },
});
function roundText(r: RoundStanding, q: AlignQuestion | undefined): SpecDifferenceText['rounds'][number] {
  const { answer: a, fixed, ended } = r;
  const d = a?.decision === undefined ? undefined : [q?.decision, ...(q?.decisionHistory ?? [])].find(x => x?.id === a.decision), option = d && 'chosenOption' in d ? d.chosenOption : undefined;
  return {
    n: r.n,
    ...(a ? { answer: { text: a.text ?? d?.text ?? '', ...(option ? { option } : {}), at: a.at, choice: a.choice, released: a.released, from: a.source.from } } : {}),
    ...(fixed ? { fixed: { at: fixed.at, ...(fixed.by.name ? { worker: fixed.by.name } : {}) } } : {}),
    ...(ended ? { reviewed: { at: ended.at, ...(ended.by.name ? { reviewer: ended.by.name } : {}), settled: ended.settled, ...(ended.mistaken ? { mistaken: true as const, ...(ended.why ? { why: ended.why } : {}) } : ended.why ? { found: ended.why } : {}) } } : {}),
  };
}
/** One recorded difference, whole. */
export function placed(f: FindingStanding, side: ChatSide, landed: boolean): Placed {
  const card = last(side.cards, c => questionsOf(c).some(q => q.finding === f.id)), q = card && questionsOf(card).find(x => x.finding === f.id);
  const key = keyOf(side.key, f), id = f.noHeading ? undefined : f.home, row = id && side.row(id), worker = who(f.rounds.at(-1)), jump = placeOf(f, card, side);
  const dropped = f.dropped || f.state === 'dropped' ? last(f.rounds, r => r.dropped)?.dropped?.why ?? '' : undefined;
  return {
    entry: { key, ...(q ? { q: q.id } : {}), ...(id ? { id } : {}), ...(f.line ? { line: f.line } : {}), ...(row ? { row } : {}), state: stateNow(f, landed), round: f.round,
      ...(wasPut(f) ? { put: true as const } : {}), ...(f.kind === 'stale' ? { stale: true as const } : {}), ...(f.unlanded ? { unlanded: true as const } : {}), ...(worker ? { worker } : {}) },
    text: { key, ...(q ? questionOf(q) : {}), ...(f.kind === 'choice' ? { choice: true as const } : {}), agreed: f.agreed, built: f.built, why: f.why, ...(f.cost ? { cost: f.cost } : {}),
      ...(dropped === undefined ? {} : { dropped }), ...(jump ? { jump } : {}), rounds: f.rounds.map(r => roundText(r, q)) },
  };
}
/** A question of a card from before differences had an identity: what the card says, and no more. */
function older(card: AlignCard, q: AlignQuestion, side: ChatSide, landed: boolean): Placed {
  const { doc } = card, key = side.key('question', doc.id, q.id), id = promiseId(q.spec), row = id && side.row(id), { fix, decision: d } = q;
  const state = questionState(q), dropped = state === 'dropped' || (state !== 'decided' && doc.phase === 'dropped');
  const worker = fix?.worker && side.worker(fix.worker), checker = fix?.checker && side.worker(fix.checker), again = fix && (fix.step === 'matches' || fix.step === 'differs');
  const fixedAt = fix?.fixedAt ?? (fix?.step === 'fixed' ? fix.at : undefined), jump = placeJump(card).jump;
  return {
    entry: { key, q: q.id, ...(id ? { id } : {}), ...(row ? { row } : {}), state: dropped ? 'dropped' : state === 'decided' ? 'not-known' : landed ? 'left' : 'asked', round: 1, older: true,
      ...(dropped ? {} : { put: true as const }), ...(worker ? { worker } : {}) },
    text: { key, ...questionOf(q), ...(dropped ? { dropped: q.dropped?.why ?? doc.droppedWhy ?? '' } : {}), ...(jump ? { jump } : {}), rounds: [{ n: 1,
      ...(d && !dropped ? { answer: { text: d.text, ...(d.id !== undefined && d.chosenOption ? { option: d.chosenOption } : {}), at: d.at, from: 'card' as const } } : {}),
      ...(fixedAt ? { fixed: { at: fixedAt, ...(worker ? { worker } : {}) } } : {}),
      ...(again ? { reviewed: { at: fix.at, ...(checker ? { reviewer: checker } : {}), settled: fix.step === 'matches' } } : {}) }] },
  };
}
export interface Differing { list: SpecDifferenceList; texts: SpecDifferenceText[] }
/** Every difference of a work, in its cards' order, then those on no card as they were found; those mended before the user
 * was asked after them, and those found by mistake last. One of another work that this one's promises carry is told of there,
 * and here only where a card of this work asks about it. `lists`: the ids each promise's record lists. Undefined: there is none, and no card. */
export function differing(st: Standing | undefined, side: ChatSide, at: { landed: boolean; lists?: ReadonlyMap<string, readonly string[]> }): Differing | undefined {
  const found = (st?.findings ?? []).filter(f => f.kind !== 'choice'), out: Placed[] = [], done = new Set<string>();
  const whose = (f: FindingStanding): Placed => { const p = placed(f, side, at.landed); return f.work === st!.work ? p : { ...p, entry: { ...p.entry, earlier: true } }; };
  for (const card of side.cards) for (const q of questionsOf(card)) {
    const f = q.finding && found.find(x => x.id === q.finding);
    if (f) { if (!done.has(f.id)) out.push(whose(f)); done.add(f.id); }
    else if (!q.finding) out.push(older(card, q, side, at.landed));
  }
  for (const f of found) if (!done.has(f.id) && f.work === st!.work) out.push(placed(f, side, at.landed));
  const known = new Set((st?.findings ?? []).map(f => f.id));
  for (const [id, ids] of at.lists ?? []) for (const find of ids) if (!known.has(find)) {
    known.add(find);
    const key = keyOf(side.key, { id: find }), row = side.row(id);
    out.push({ entry: { key, id, ...(row ? { row } : {}), state: 'elsewhere', round: 1, earlier: true }, text: { key, rounds: [{ n: 1 }] } });
  }
  if (!out.length && !side.cards.length) return;
  const place = ({ entry: { state } }: Placed) => (state === 'settled-mistake' ? 2 : state === 'settled-before' ? 1 : 0), all = [0, 1, 2].flatMap(n => out.filter(p => place(p) === n));
  const cards = side.cards.map(c => ({ card: c.doc.id, phase: c.doc.phase, ...placeJump(c) }));
  const jump = cards.at(-1)?.jump ?? last(found.flatMap(f => f.rounds.map(r => r.asked?.reply && side.message(r.asked.reply))), j => j);
  return { list: { cards, list: all.map(p => p.entry), ...(jump ? { jump } : {}) }, texts: all.map(p => p.text) };
}

// ---------------------------------------------------------------- the two optional steps
const ANSWERED: readonly SpecDifferenceState[] = ['to-change', 'changing', 'changed', 'settled-accepted', 'settled-changed', 'settled-before', 'not-known'];
const CHANGING: readonly SpecDifferenceState[] = ['to-change', 'changing', 'changed', 'still'];
/** `over`: marked done, or landed. `approvedAt`: of this draft's first landing, else when it landed; null: not landed.
 * `known`: the landing history could be read. */
export function optionalSteps(d: Differing | undefined, at: { over: boolean; approvedAt?: string | null; known: boolean }): SpecOptionalSteps | undefined {
  // One found by mistake was never the user's to settle.
  const put = (d?.list.list ?? []).filter(e => e.put && e.state !== 'settled-mistake');
  if (!put.length) return;
  const texts = new Map(d!.texts.map(t => [t.key, t])), rounds = put.flatMap(e => texts.get(e.key)?.rounds ?? []);
  const differences = at.over && put.every(e => ANSWERED.includes(e.state));
  const changed = rounds.some(r => r.fixed || r.reviewed || (r.answer?.choice === 'change' && r.answer.released)) || put.some(e => CHANGING.includes(e.state));
  const fixes = !differences || changed ? differences && !put.some(e => CHANGING.includes(e.state)) : undefined;
  let first = false;
  if (at.known && at.approvedAt === null) first = differences || rounds.some(r => r.fixed) || put.some(e => e.state === 'changing' || e.state === 'changed');
  else if (at.known && at.approvedAt) {
    // The one place where times decide: the approval of a landing is the queue's, and these are the record's.
    const times = rounds.flatMap(r => [r.answer, r.fixed, r.reviewed].flatMap(x => (x ? [x.at] : [])));
    const approved = Date.parse(at.approvedAt);
    first = differences && fixes !== false && times.every(t => t !== undefined && Date.parse(t) < approved);
  }
  return { differences, ...(fixes === undefined ? {} : { fixes }), first };
}

// ---------------------------------------------------------------- the end check
const LINE = { matches: 'matches', differs: 'differs', unchecked: 'unchecked' } as const;
const looked = (s: SubjectStanding) => LINE[s.state as keyof typeof LINE] ?? (s.outdated || s.state === 'words' || s.state === 'code' || s.state === 'code-unreadable' ? 'again' as const : 'never' as const);
export const subjectKey = (key: Key, st: Pick<Standing, 'work' | 'root'>, subject: Subject) => key('subject', st.work, st.root, subject);
/** What it landed with: the result of its newest review that counts, whatever its code has become. */
function resultLanded(st: Standing, s: SubjectStanding): SubjectStanding {
  const review = s.current ? undefined : s.reviews.find(r => r.counts);
  if (!review) return s;
  const { outdated: _, files: _f, ...rest } = s, said = [...review.found, ...review.still.map(x => x.find)].map(id => st.findings.find(f => f.id === id));
  return { ...rest, state: review.verdict, current: true, ...(review.verdict === 'differs' && said.length && said.every(f => f?.state.startsWith('settled')) ? { settledSince: true as const } : {}) };
}
/** The record as the page reads it. Once it landed from this folder, with the very promises and lines its review was divided
 * over, as they were reviewed, and nobody going on with it since (no review, no division, no change given out or made), each has
 * the result it landed with, and the mark or the whole check says the counts: what other work does to its code afterwards asks
 * for none of its reviews again. So has each that landed and that the draft no longer changes, whatever the draft went on to. */
export function asItLanded(st: Standing): Standing {
  const still = (st.still ?? []).map(x => resultLanded(st, x.standing)), as = (to: Standing): Standing => still.length ? { ...to, subjects: [...to.subjects, ...still] } : to;
  const at = last(st.landed, l => l.root === st.root)?.seq, kept = st.mark?.counts ?? st.completed?.counts;
  if (at === undefined || !kept || st.plan?.covers === false || (st.plan?.seq ?? 0) > at) return as(st);
  const rests = st.subjects.every(s => s.reviews.some(r => r.counts) && (s.kind === 'journey' || (s.state !== 'words' && (s.state !== 'never' || !!s.outdated))) && s.reviews.every(r => !r.counts || !!r.work || r.seq < at))
    && st.findings.every(f => f.work !== st.work || f.rounds.every(r => (r.sent?.seq ?? 0) < at && (r.fixed?.seq ?? 0) < at));
  if (!rests) return as(st);
  const { of } = st.links, seen = new Set(st.subjects.find(s => s.kind === 'journey')?.reviews.find(r => r.counts)?.links?.map(l => l.join())), links = { of, checked: of.filter(l => seen.has(l.join())).length };
  return as({ ...st, subjects: st.subjects.map(s => resultLanded(st, s)), links, groups: st.groups.map(({ waits: _, ...g }) => { const n = st.plan?.groups.find(x => x.g === g.g)?.promises.length ?? g.promises; return { ...g, promises: n, reviewed: n }; }), counts: { ...st.counts, ...kept, done: st.counts.of, again: 0 } });
}
/** `needed`: the done mark waits for it. `gone`: the checkout can't be compared any more, so what the mark or the finished
 * check counted then speaks. Undefined: this work needs none and has none. */
export function progressOf(st: Standing, key: Key, o: { needed: boolean; gone: boolean; summary: boolean }): SpecReviewProgress | undefined {
  const { counts, plan } = st, begun = st.subjects.some(s => s.reviews.some(r => r.counts)) || st.groups.some(g => g.reviewers.length > 0);
  if (!plan && !o.needed) return;
  const kept = o.gone ? st.mark?.counts ?? st.completed?.counts : undefined, finished = !!kept && (!!st.completed || !!st.mark);
  const { open: _, stale: _s, done: _d, of: _o, again: _a, ...came } = { ...counts, ...kept };
  const lines = st.subjects.filter(s => s.kind === 'line'), journey = st.subjects.find(s => s.kind === 'journey'), whole = !!counts.of && counts.done === counts.of && plan?.covers !== false;
  // With nothing left to compare with, what its newest counting review said is what stands.
  const verdict = (s: SubjectStanding) => { const last = finished ? s.reviews.find(r => r.counts) : undefined; return last ? LINE[last.verdict] : looked(s); };
  const person = (r: Standing['groups'][number]['reviewers'][number]) => ({ name: r.name, state: r.ended ? 'ended' as const : r.working ? 'running' as const : 'between' as const });
  const one = st.groups.length === 1 ? st.groups[0]!.reviewers.at(-1) : undefined, newest = st.subjects.flatMap(s => s.reviews.filter(r => r.counts)).reduce<ReviewStanding | undefined>((a, b) => (!a || b.seq > a.seq ? b : a), undefined);
  return {
    state: finished || whole ? 'done' : st.groups.some(g => g.reviewers.some(r => r.working)) ? 'running' : 'owed', ...(begun || plan ? { begun: true as const } : {}), ...(st.completed ? { once: true as const } : {}),
    done: finished ? counts.of : counts.done, of: counts.of,
    promises: came,
    again: finished ? 0 : counts.again,
    ...(st.groups.length > 1 ? { groups: groupsLeft(st).map(g => ({ n: Number(/\d+/.exec(g.g)?.[0] ?? 0), promises: g.promises, reviewed: g.reviewed, reviewers: g.reviewers.map(person), ...(g.waits && !o.gone ? { waits: true as const } : {}), ...(g.area ? { area: g.area } : {}), ...(g.tooLarge ? { tooLarge: g.tooLarge } : {}) })) } : {}),
    ...(one ? { reviewer: person(one) } : {}),
    lines: { done: lines.filter(s => s.current || (finished && s.reviews.some(r => r.counts))).length, of: lines.length,
      // One whose every difference is settled has nothing left to show here.
      open: lines.flatMap(s => { const state = verdict(s); return state === 'matches' || (state === 'differs' && s.settledSince) ? [] : [{ line: s.subject, key: subjectKey(key, st, s.subject), state }]; }) },
    ...(st.links.of.length ? { links: { done: st.links.checked, of: st.links.of.length } } : {}),
    journey: { state: journey ? verdict(journey) : 'never', ...(journey?.reviews.length ? { key: subjectKey(key, st, JOURNEY) } : {}) },
    ...(st.newer ? { newer: true as const } : {}), ...(o.summary ? { summary: true as const } : {}), ...(newest ? { at: newest.at } : {}),
  };
}

// ---------------------------------------------------------------- signed off
/** `session`: the chat whose tab it is. */
const asOf = (by: LineBy, session: string | undefined): SpecSignOff['as'] => (by.role === 'chat' ? session !== undefined && by.session !== session ? 'another-chat' : 'chat' : by.duty === 'alone' ? 'reviewer' : by.duty ? 'team' : 'worker');
/** A subject's reviews, newest first. `words`: what a promise says now
 * (SubjectVersion.words); a line or the journey goes by whether its newest review is current, or with
 * the checkout gone by that review alone. */
export function signOffs(st: Pick<Standing, 'work'> | undefined, s: SubjectStanding, key: Key, o: { words?: string; gone?: boolean; session?: string } = {}): SpecSignOff[] {
  return s.reviews.map((r, i): SpecSignOff => {
    const now = o.words !== undefined && r.version.words !== undefined ? r.version.words === o.words : s.kind !== 'promise' && (i === 0 || r.version.rev === s.reviews[0]!.version.rev) && (s.current || !!o.gone);
    return {
      key: key('review', r.work ?? st?.work ?? '', String(r.seq)), at: r.at, ...(r.by.role !== 'chat' && r.by.name ? { reviewer: r.by.name } : {}), as: asOf(r.by, o.session), verdict: r.verdict,
      ...(s.kind === 'promise' && r.version.words === undefined ? {} : { words: now ? 'now' as const : 'earlier' as const }), tried: r.tried, ...(r.why ? { why: r.why } : {}),
      ...(r.counts ? {} : { counts: false as const }), found: [...new Set([...r.found, ...r.still.map(x => x.find)])].map(id => keyOf(key, { id })),
    };
  });
}
/** The differences a subject's reviews name, in the order they name them. */
export const namedIn = (st: Pick<Standing, 'findings'>, s: SubjectStanding): FindingStanding[] => {
  const ids = [...new Set(s.reviews.flatMap(r => [...r.found, ...r.still.map(x => x.find), ...r.settled.map(x => x.find)]))];
  return ids.flatMap(id => st.findings.find(f => same(f, { find: id, round: 0 })) ?? []);
};

// ---------------------------------------------------------------- builders' results
/** What builders said of a promise, the names in `order` first. */
export function resultsOf(st: Standing, id: string, order: readonly string[] = []): SpecResultSaid[] {
  const at = (name: string) => { const i = order.indexOf(name); return i < 0 ? order.length : i; };
  return st.results.filter(r => r.promise === id || r.line === id).map((r): SpecResultSaid => ({
    name: r.by.name ?? (r.by.role === 'chat' ? 'Chat' : 'Worker'), said: r.said, ...(r.part ? { part: r.part } : {}), ...(r.said === 'stopped' ? { on: r.line ?? r.promise } : {}),
  })).sort((a, b) => at(a.name) - at(b.name));
}
/** A part never makes a whole, and one that says otherwise stands in the way of one that says met. */
export const metWhole = (results: readonly SpecResultSaid[]): boolean => results.some(r => r.said === 'met' && !r.part) && results.every(r => r.said === 'met');
export function countResults(of: readonly (readonly SpecResultSaid[])[]): SpecResultCount {
  return { of: of.length, any: of.filter(r => r.length > 0).length, whole: of.filter(metWhole).length };
}

// ---------------------------------------------------------------- what needs the user
/** One item for all the differences of one promise that ask. */
export function differenceNeed(asking: readonly FindingStanding[], side: ChatSide): Pick<SpecNeed, 'kind' | 'both' | 'dropped' | 'from' | 'jump' | 'name'> | undefined {
  const lead = asking.find(f => f.kind === 'stale') ?? asking[0];
  if (!lead) return;
  const { text } = placed(lead, side, false), name = side.reporter(lead.by), stale = asking.some(f => f.kind === 'stale');
  const from = [...new Set(asking.filter(f => f.kind !== 'stale').map(f => f.line ?? (f.about || f.subject !== JOURNEY ? 'promise' : 'journey')))];
  return { kind: stale ? 'stale' : 'disagreement', ...(stale && asking.some(f => f.kind === 'differs') ? { both: true as const } : {}), ...(asking.some(f => f.dropped) ? { dropped: true as const } : {}), ...(from.some(x => x !== 'promise') ? { from } : {}),
    ...(text.jump ? { jump: text.jump } : name ? { name } : {}) };
}
