// What the record says, as the Spec tab gets it: each state a difference and a row can have, who is asked, both optional
// steps, the end check's progress and its sign-offs. Fixtures typed by the record's own contract.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AlignDocument, AlignQuestion } from '../pi-config/extensions/mode/align.ts';
import type { Finding, FindingStanding, GroupStanding, LineBy, ResultStanding, ReviewStanding, RoundStanding, Standing, SubjectStanding } from '../shared/spec-ledger';
import { SPEC_LEAST_FAR, type SpecDifferenceState } from '../shared/session-spec';
import { differenceState } from '../src/lib/spec-work';
import type { AlignCard } from './session-spec-differences';
import { asItLanded } from './spec-work/index';
import { asksUser, type ChatSide, countResults, differenceNeed, differing, factsOf, metWhole, namedIn, openOf, optionalSteps, placed, progressOf, resultsOf, signOffs, wasPut } from './session-spec-record';

const T = (m: number) => new Date(Date.UTC(2027, 0, 1, 9, m)).toISOString();
const P = '§shop/prices', Q = '§shop/tax', AREA = '§shop/shop';
const ANN: LineBy = { role: 'worker', session: 's-ann', chat: 's-chat', name: 'Ann', duty: 'reviewer' }, BEN: LineBy = { role: 'worker', session: 's-ben', chat: 's-chat', name: 'Ben' }, CHAT: LineBy = { role: 'chat', session: 's-chat', chat: 's-chat', name: 'Chat', call: 'c1' };
const CARD = { from: 'card', session: 's-chat', card: 'al_1', made: T(0), rev: 1, q: 'q1' } as const, REPLY = { from: 'reply', session: 's-chat' } as const;
let seq = 0;
const round = (n = 1, more: Partial<RoundStanding> = {}): RoundStanding => ({ n, began: { seq: ++seq, at: T(1) }, ...more });
const asked = { asked: { seq: 5, at: T(5), source: CARD } }, answer = (choice: 'accept' | 'change', released: boolean) => ({ answer: { seq: 6, at: T(6), choice, text: 'In words', decision: 'dec_1', released, source: CARD } });
const sent = { sent: { seq: 7, at: T(7), to: 's-ben', name: 'Ben' } }, fixed = { fixed: { seq: 8, at: T(8), by: BEN } };
const ended = (settled: boolean) => ({ ended: { seq: 9, at: T(9), by: ANN, settled, why: 'It still has no tax' } });
const find = (id: string, state: FindingStanding['state'], rounds: RoundStanding[], more: Partial<FindingStanding> & Partial<Finding> = {}): FindingStanding => ({
  id, kind: 'differs', home: P, agreed: 'With tax', built: 'Without', why: 'Nobody built it', work: 'wk_1', subject: P, state, open: !state.startsWith('settled'), listed: true, round: rounds.length, rounds, at: T(1), by: ANN, ...more,
});
/** One of each state the record has, as it comes about. */
const STATES: Record<string, FindingStanding> = {
  found: find('find_found', 'found', [round()]),
  asked: find('find_asked', 'asked', [round(1, asked)]),
  dropped: find('find_dropped', 'dropped', [round(1, { ...asked, dropped: { seq: 6, at: T(6), why: 'No longer built' } })], { dropped: true }),
  waiting: find('find_waiting', 'waiting', [round(1, { ...asked, ...answer('change', false) })]),
  accepted: find('find_accepted', 'accepted', [round(1, { ...asked, ...answer('accept', true) })]),
  'to-change': find('find_to-change', 'to-change', [round(1, { ...asked, ...answer('change', true) })]),
  changing: find('find_changing', 'changing', [round(1, { ...asked, ...answer('change', true), ...sent })]),
  changed: find('find_changed', 'changed', [round(1, { ...asked, ...answer('change', true), ...sent, ...fixed })]),
  still: find('find_still', 'still', [round(1, { ...asked, ...answer('change', true), ...sent, ...fixed, ...ended(false) }), round(2)]),
  'settled-accepted': find('find_settled-accepted', 'settled-accepted', [round(1, { ...asked, ...answer('accept', true) })]),
  'settled-changed': find('find_settled-changed', 'settled-changed', [round(1, { ...asked, ...answer('change', true), ...sent, ...fixed, ...ended(true) })]),
  'settled-before': find('find_settled-before', 'settled-before', [round(1, { ...fixed, ...ended(true) })]),
};
const subject = (id: string, state: SubjectStanding['state'], more: Partial<SubjectStanding> = {}): SubjectStanding =>
  ({ subject: id, kind: id === 'journey' ? 'journey' : id.startsWith('A') ? 'line' : 'promise', state, current: ['matches', 'differs', 'unchecked'].includes(state), reviews: [], open: [], ...more });
const review = (s: number, more: Partial<ReviewStanding> = {}): ReviewStanding =>
  ({ seq: s, at: T(s), by: ANN, subject: P, counts: true, verdict: 'matches', tried: [{ how: 'read', what: 'its code' }], version: { rev: 'r1', words: 'w1', commit: 'c' }, found: [], still: [], settled: [], ...more });
const stands = (more: Partial<Standing> = {}): Standing => ({
  work: 'wk_1', root: '/w', draft: 'prices', upto: 40, needed: true, groups: [], subjects: [], links: { of: [], checked: 0 }, findings: [], results: [], questions: [], reasons: [],
  counts: { matches: 0, differs: 0, unchecked: 0, open: 0, done: 0, of: 0, again: 0 }, earlier: [], landed: [], missing: [], ...more,
});
const key = (...parts: string[]) => parts.join('/');
const question = (id: string, more: Partial<AlignQuestion> & { finding?: string } = {}): AlignQuestion => ({ id, topic: `Topic ${id}`, ask: 'Keep it?', spec: P, options: [{ label: 'Keep', tradeoff: 'x' }, { label: 'Change', tradeoff: 'y' }], recommendation: { choice: 'Keep', why: 'z' }, ...more }) as AlignQuestion;
const card = (id: string, questions: AlignQuestion[], more: Partial<AlignDocument> = {}): AlignCard => ({ rowId: `row-${id}`, callId: `call-${id}`, doc: { id, title: 't', summary: 's', findings: [], approach: [], rejected: [], questions, phase: 'open', rev: 1, createdAt: T(0), updatedAt: T(0), next: { f: 0, a: 0, x: 0, q: 9 }, differences: { draft: 'prices' }, ...more } as AlignDocument });
const side = (more: Partial<ChatSide> = {}): ChatSide => ({
  key, cards: [], row: id => ({ [P]: 'row-p', [Q]: 'row-q' })[id], call: by => (by.role === 'chat' ? { rowId: `call ${by.call}` } : undefined), finish: by => (by.name === 'Ann' ? { rowId: 'finish Ann' } : undefined),
  message: at => (at.session === 's-chat' ? { rowId: at.entry } : undefined), worker: name => (name === 'Ben' ? 'Ben' : undefined), reporter: by => (by.role === 'chat' ? undefined : by.name), ...more,
});
const listOf = (findings: FindingStanding[], landed = false, s = side(), lists?: Map<string, string[]>) => differing(stands({ findings }), s, { landed, lists })!;
test('one that later work settled, as the page says it: not landed yet', () => {
  assert.deepEqual(['settled-accepted', 'settled-changed', 'settled-before'].map(s => differenceState(placed({ ...STATES[s]!, unlanded: true }, side(), false).entry)),
    ['Accepted, not landed yet', 'Changed and reviewed again, not landed yet', 'Fixed before you were asked, not landed yet']);
});
const stateIn = (f: FindingStanding, landed = false) => listOf([f], landed).list.list[0]!.state;

// ---------------------------------------------------------------- a difference's states
for (const [name, f] of Object.entries(STATES)) test(`a difference: ${name}`, () => {
  assert.equal(stateIn(f), name);
  assert.equal(stateIn(f, true), name === 'asked' ? 'left' : name, 'and once the work has landed');
});
test('a difference the promise lists and no record here knows is open, its details elsewhere, once', () => {
  const { list, texts } = listOf([STATES.found!], false, side(), new Map([[P, ['find_found', 'find_far']], [Q, ['find_far']]]));
  assert.deepEqual(list.list.map(e => [e.id, e.state, e.row]), [[P, 'found', 'row-p'], [P, 'elsewhere', 'row-p']]);
  assert.deepEqual(texts[1]!.rounds, [{ n: 1 }]);
});
test('an older card: its answers aren\u2019t known to be applied, whatever their words, and what isn\u2019t answered is still to answer', () => {
  const decision = (text: string) => ({ decision: { id: 'dec_1', text, ask: 'a', basis: 'stated' as const, recordedBy: 'agent', at: T(6), chosenOption: 'Change' } });
  const fix = { step: 'matches' as const, decision: 'dec_1', at: T(9), fixedAt: T(8), worker: 'Ben', checker: 'Someone' };
  const old = card('al_1', [question('q1', decision('PDF; Word too')), question('q2', { ...decision('the U.S. states'), fix }), question('q3'), question('q4', { dropped: { why: 'Gone', at: T(6) } })]);
  const { list, texts } = differing(undefined, side({ cards: [old] }), { landed: false })!;
  assert.deepEqual(list.list.map(e => [e.q, e.state, e.put, e.older]), [['q1', 'not-known', true, true], ['q2', 'not-known', true, true], ['q3', 'asked', true, true], ['q4', 'dropped', undefined, true]]);
  assert.deepEqual(texts[1]!.rounds, [{ n: 1, answer: { text: 'the U.S. states', option: 'Change', at: T(6), from: 'card' }, fixed: { at: T(8), worker: 'Ben' }, reviewed: { at: T(9), settled: true } }], 'its steps as they were recorded; a name that is nobody\u2019s here isn\u2019t shown');
  assert.equal(texts[3]!.dropped, 'Gone');
  assert.equal(differing(undefined, side({ cards: [old] }), { landed: true })!.list.list[2]!.state, 'left');
});

// ---------------------------------------------------------------- a row
test('a row\u2019s first fact is the record\u2019s, whatever is open, and says when all it found is settled', () => {
  for (const state of ['code-unreadable', 'words', 'code', 'matches', 'differs', 'unchecked', 'never'] as const) assert.deepEqual(factsOf(subject(P, state, { open: ['find_found'] })), { review: state });
  assert.deepEqual(factsOf(undefined), { review: 'never' });
  assert.deepEqual(factsOf(subject(P, 'differs', { settledSince: true })), { review: 'differs', settled: true });
});
test('a row\u2019s second fact: how many are open, and the one that has got least far', () => {
  const st = stands({ findings: Object.values(STATES) }), open = (names: string[], ids: string[] = [], landed = false) => openOf(st, subject(P, 'matches', { open: names.map(n => `find_${n}`) }), ids, { owed: () => true, landed });
  assert.equal(open([]), undefined);
  assert.equal(openOf(st, undefined, [], { owed: () => true, landed: false }), undefined);
  assert.deepEqual(open(['asked']), { n: 1, far: 'asked' });
  assert.deepEqual(open(['asked'], [], true), { n: 1, far: 'left' });
  assert.deepEqual(open(['changing', 'accepted']), { n: 2, far: 'changing', worker: 'Ben' });
  assert.deepEqual(open(['still', 'changed']), { n: 2, far: 'still', round: 2 });
  assert.deepEqual(open(['accepted'], ['find_accepted', 'find_far']), { n: 2, far: 'accepted' });
  assert.deepEqual(open([], ['find_far']), { n: 1, far: 'elsewhere' });
  assert.deepEqual(open([], ['find_settled-changed']), undefined, 'one that is settled here and not yet off the promise');
  assert.deepEqual(open(['waiting', 'dropped']), { n: 2, asks: true, far: 'dropped' });
  // Every pair, in the one order.
  const names = SPEC_LEAST_FAR.filter((s): s is Exclude<typeof s, 'left' | 'elsewhere'> => s !== 'left' && s !== 'elsewhere');
  for (const [i, a] of names.entries()) for (const b of names.slice(i + 1)) assert.equal(open([b, a])!.far, a, `${a} before ${b}`);
});

// ---------------------------------------------------------------- who is asked
test('what asks for a decision: by the difference itself, its question, and whether the check is still to come', () => {
  const stale = (f: FindingStanding) => ({ ...f, kind: 'stale' as const }), choice = (f: FindingStanding) => ({ ...f, kind: 'choice' as const });
  const owed = (f: FindingStanding) => [asksUser(f, true), asksUser(f, false)];
  assert.deepEqual(owed(stale(STATES.found!)), [true, true], 'its words are out of date, and nothing put it to the user');
  assert.deepEqual(owed(STATES.found!), [false, true], 'what was built differs: from the mark, the landing, or with no check to come');
  for (const name of ['asked', 'waiting', 'accepted', 'to-change', 'changing', 'changed', 'still']) for (const f of [STATES[name]!, stale(STATES[name]!)]) assert.deepEqual(owed(f), [false, false], `${name}: on the card, so optional`);
  for (const f of [STATES.dropped!, stale(STATES.dropped!)]) assert.deepEqual(owed(f), [true, true], 'its question was dropped: at once');
  assert.deepEqual(owed({ ...STATES.changing!, dropped: true }), [true, true], 'though it is being changed meanwhile');
  assert.deepEqual(owed(find('f', 'changed', [round(1, fixed)])), [false, true], 'mended and not reviewed again: neither mended nor put to the user');
  for (const f of Object.values(STATES)) assert.deepEqual(owed(choice(f)), [false, false], 'a choice left to the chat never asks');
  for (const name of ['settled-accepted', 'settled-changed', 'settled-before']) assert.deepEqual(owed(stale(STATES[name]!)), [false, false]);
});
test('one item for a promise\u2019s differences, both reasons said, and where it goes', () => {
  const words = { ...STATES.found!, id: 'find_w', kind: 'stale' as const }, need = (...f: FindingStanding[]) => differenceNeed(f, side());
  assert.equal(need(), undefined);
  assert.deepEqual(need(STATES.found!), { kind: 'disagreement', jump: { rowId: 'finish Ann' } });
  assert.deepEqual([placed(words, side(), false).entry.stale, 'stale' in placed(STATES.found!, side(), false).entry], [true, false], 'the list tells which is only about words');
  assert.deepEqual(need(STATES.found!, words), { kind: 'stale', both: true, jump: { rowId: 'finish Ann' } });
  assert.deepEqual(need({ ...words, by: CHAT }), { kind: 'stale', jump: { rowId: 'call c1' } }, 'the review where this chat made it');
  assert.deepEqual(need({ ...words, by: BEN }), { kind: 'stale', name: 'Ben' }, 'no place in this chat: who said it');
  const onCard = side({ cards: [card('al_1', [question('q1', { finding: 'find_dropped' })])] });
  assert.deepEqual(differenceNeed([STATES.dropped!], onCard), { kind: 'disagreement', dropped: true, jump: { rowId: 'row-al_1', callId: 'call-al_1' } });
});

// ---------------------------------------------------------------- the list
test('the list: the cards\u2019 order, an older card first, then those on no card, those mended before the user was asked last; a choice is never one', () => {
  const cards = [card('al_1', [question('q1', { finding: 'find_waiting' }), question('q2')], { phase: 'done' }), card('al_2', [question('q1', { finding: 'find_asked' }), question('q2', { finding: 'find_waiting' })])];
  const { list, texts } = listOf([STATES['settled-before']!, STATES.found!, STATES.asked!, STATES.waiting!, { ...STATES.changing!, kind: 'choice' }], false, side({ cards }));
  assert.deepEqual(list.list.map(e => e.key), ['find/find_waiting', 'question/al_1/q2', 'find/find_asked', 'find/find_found', 'find/find_settled-before']);
  assert.deepEqual(texts.map(t => t.key), list.list.map(e => e.key), 'its words by the same keys');
  assert.deepEqual([list.cards, list.jump], [[{ card: 'al_1', phase: 'done', jump: { rowId: 'row-al_1', callId: 'call-al_1' } }, { card: 'al_2', phase: 'open', jump: { rowId: 'row-al_2', callId: 'call-al_2' } }], { rowId: 'row-al_2', callId: 'call-al_2' }]);
  assert.equal(differing(stands(), side(), { landed: false }), undefined, 'none, and no card');
});
test('a difference in words: every round with its answer, its fix and the review that ended it, and what it is about', () => {
  const s = side({ cards: [card('al_1', [question('q1', { finding: 'find_still', decisionHistory: [{ id: 'dec_1', text: 'Change it', ask: 'a', basis: 'stated', recordedBy: 'agent', at: T(6), chosenOption: 'Change' }] } as never)])] });
  const { list, texts } = listOf([{ ...STATES.still!, line: 'A3', cost: 'A day' }], false, s);
  assert.deepEqual(list.list[0], { key: 'find/find_still', q: 'q1', id: P, line: 'A3', row: 'row-p', state: 'still', round: 2, put: true });
  assert.deepEqual(texts[0], { key: 'find/find_still', topic: 'Topic q1', question: { ask: 'Keep it?', options: [{ label: 'Keep', tradeoff: 'x' }, { label: 'Change', tradeoff: 'y' }] }, agreed: 'With tax', built: 'Without', why: 'Nobody built it', cost: 'A day', jump: { rowId: 'row-al_1', callId: 'call-al_1' },
    rounds: [{ n: 1, answer: { text: 'In words', option: 'Change', at: T(6), choice: 'change', released: true, from: 'card' }, fixed: { at: T(8), worker: 'Ben' }, reviewed: { at: T(9), reviewer: 'Ann', settled: false, found: 'It still has no tax' } }, { n: 2 }] });
});
test('cards off: the same list, and its way is the reply that showed them, only where this chat has it', () => {
  const shown = (entry: string, session = 's-chat') => find('find_r', 'waiting', [round(1, { asked: { seq: 5, at: T(5), source: REPLY, reply: { session, entry } }, answer: { seq: 6, at: T(6), choice: 'change', text: 'Do it', released: false, source: { ...REPLY, message: 'm' } } })]);
  const { list, texts } = listOf([shown('m9')]);
  assert.deepEqual([list.cards, list.jump, texts[0]!.jump, list.list[0]!.put, texts[0]!.topic, texts[0]!.rounds[0]!.answer!.from], [[], { rowId: 'm9' }, { rowId: 'm9' }, true, undefined, 'reply']);
  assert.equal(listOf([shown('m9', 's-other')]).list.jump, undefined);
});
test('a second question on a promise takes nothing over: a failed fix stays, with the new one beside it', () => {
  const s = side({ cards: [card('al_1', [question('q1', { finding: 'find_still' }), question('q2', { finding: 'find_asked' })])] });
  assert.deepEqual(listOf([STATES.still!, STATES.asked!], false, s).list.list.map(e => [e.q, e.state]), [['q1', 'still'], ['q2', 'asked']]);
});

// ---------------------------------------------------------------- the two optional steps
test('Differences and Fixes: there while something was put to the user, ticked by what became of it', () => {
  const steps = (names: string[], over = true) => optionalSteps(listOf(names.map(n => STATES[n]!)), { over, approvedAt: null, known: true });
  assert.equal(steps(['found', 'dropped', 'settled-before']), undefined, 'nothing put to the user');
  const says: [string[], boolean, boolean | undefined][] = [
    [['asked'], false, false], [['waiting'], false, false], [['accepted'], false, false], [['still'], false, false],
    [['settled-accepted'], true, undefined], [['settled-accepted', 'found'], true, undefined],
    [['to-change'], true, false], [['changing'], true, false], [['changed'], true, false], [['settled-changed'], true, true], [['settled-changed', 'settled-accepted'], true, true],
  ];
  for (const [names, differences, fixes] of says) {
    const got = steps(names)!;
    assert.deepEqual([got.differences, got.fixes], [differences, fixes], names.join());
    assert.equal(steps(names, false)!.differences, false, `${names.join()}: not before the mark`);
  }
});
test('where the two stand: in front of Landed only with nothing empty behind a tick, by the approval once it has landed', () => {
  const first = (names: string[], at: Partial<Parameters<typeof optionalSteps>[1]>) => optionalSteps(listOf(names.map(n => STATES[n]!)), { over: true, approvedAt: null, known: true, ...at })!.first;
  assert.equal(first(['asked'], {}), false);
  assert.equal(first(['settled-accepted'], {}), true);
  assert.equal(first(['asked', 'changing'], {}), true, 'a change is on record');
  assert.equal(first(['settled-changed'], { approvedAt: T(10) }), true, 'all of it before the approval');
  assert.equal(first(['settled-changed'], { approvedAt: T(9) }), false, 'the review came after it');
  assert.equal(first(['changing'], { approvedAt: T(10) }), false, 'not finished');
  assert.equal(first(['settled-changed'], { approvedAt: undefined }), false, 'nobody knows when');
  assert.equal(first(['settled-changed'], { known: false }), false, 'the landing history can\u2019t be read');
});

// ---------------------------------------------------------------- the end check
const group = (g: string, more: Partial<GroupStanding> = {}): GroupStanding => ({ g, promises: 5, reviewed: 0, reviewers: [], ...more });
const plan = { kind: 'plan', root: '/w', version: 'v', lines: {}, links: [], groups: [], last: { lines: [] }, settled: true, seq: 2, covers: true } as unknown as Standing['plan'];
const progress = (more: Partial<Standing>, o: Partial<Parameters<typeof progressOf>[2]> = {}) => progressOf(stands(more), key, { needed: true, gone: false, summary: false, ...o });
test('the end check: owed, running, done and back, with one count of promises, lines and the journey', () => {
  assert.equal(progress({}, { needed: false }), undefined);
  assert.deepEqual([progress({})!.state, progress({})!.begun], ['owed', undefined]);
  const counts = (done: number, again = 0) => ({ matches: 3, differs: 1, unchecked: 0, open: 1, done, of: 7, again });
  assert.deepEqual([progress({ plan, counts: counts(3) })!.state, progress({ plan, counts: counts(3) })!.begun], ['owed', true]);
  const working = [group('g1', { reviewers: [{ session: 's', name: 'Ann', holds: true, working: true, ended: false }] })];
  const running = progress({ plan, groups: working, counts: counts(3) })!;
  assert.deepEqual([running.state, running.done, running.of, running.groups, running.reviewer], ['running', 3, 7, undefined, { name: 'Ann', state: 'running' }]);
  assert.equal(progress({ plan, counts: counts(7) })!.state, 'done');
  assert.equal(progress({ plan: { ...plan!, covers: false }, counts: counts(7) })!.state, 'owed', 'the draft has something the division hasn\u2019t');
  const back = progress({ plan, counts: counts(5, 2) })!;
  assert.deepEqual([back.state, back.again], ['owed', 2]);
  assert.deepEqual([progress({ plan, newer: true })!.newer, back.newer], [true, undefined], 'what a newer Sova wrote is told of');
  assert.ok(progress({ plan, counts: counts(3) }, { needed: false }), 'what is on record shows with the setting off');
  // The folder went: what the mark counted speaks, not a comparison nobody can make.
  const gone = progress({ plan, counts: { ...counts(0), matches: 0, differs: 0 }, completed: { seq: 9, at: T(9), counts: { matches: 4, differs: 1, unchecked: 0, open: 1 } } }, { gone: true })!;
  assert.deepEqual([gone.state, gone.promises, gone.done, gone.of, gone.again], ['done', { matches: 4, differs: 1, unchecked: 0 }, 7, 7, 0]);
});
test('landed, what other work does to its code later asks for none of its reviews again; taken up again itself, it does', () => {
  const landed = [{ kind: 'landed', root: '/w', run: 'r', target: 'main', commit: 'c', pins: {}, open: {}, seq: 20 }] as Standing['landed'], read = { outdated: true as const, files: ['src/prices.ts'], reviews: [review(8)] };
  const came = { matches: 2, differs: 0, unchecked: 0, open: 0 }, counts = { ...came, matches: 1, done: 2, of: 5, again: 3 };
  const moved = [subject(P, 'code', read), subject(Q, 'matches', { reviews: [review(9)] }), subject('A1', 'matches', { reviews: [review(10)] }), subject('A2', 'never', read), subject('journey', 'words', { outdated: true, reviews: [review(11, { links: [[P, Q]] })] })];
  const at = (more: Partial<Standing> = {}) => asItLanded(stands({ plan, landed, counts, completed: { seq: 12, at: T(12), counts: came }, subjects: moved, links: { of: [[P, Q], [Q, P]], checked: 0 }, groups: [group('g1', { reviewed: 2, waits: true }), group('g2')], ...more }));
  const says = (more: Partial<Standing> = {}) => { const r = progressOf(at(more), key, { needed: false, gone: false, summary: false })!; return [r.state, r.done, r.again, r.promises.matches]; };
  const OVER = ['done', 5, 0, 2], AGAIN = ['owed', 2, 3, 1];
  assert.deepEqual(says(), OVER);
  // The whole section, and an opened row: nothing of it says that something is to be checked again.
  const whole = progressOf(at(), key, { needed: false, gone: false, summary: false })!, fact = (more: Partial<Standing> = {}) => factsOf(at(more).subjects[0]);
  assert.deepEqual([whole.groups!.map(g => [g.reviewed, g.waits]), whole.lines, whole.links, whole.journey.state], [[[5, undefined], [5, undefined]], { done: 2, of: 2, open: [] }, { done: 1, of: 2 }, 'matches']);
  assert.deepEqual([fact(), fact({ landed: [] })], [{ review: 'matches' }, { review: 'code' }]);
  // Refreshed since, the draft changes none of them: at rest each group has what its division gave it, and taken up again only what there is now.
  const cut = { plan: { ...plan!, groups: [{ g: 'g1', promises: [P, Q], lines: [], weight: 1 }, { g: 'g2', promises: ['\u00a7shop/fee'], lines: [], weight: 1 }] }, groups: [group('g1', { promises: 0 }), group('g2', { promises: 1, waits: true })] };
  const counted = (more: Partial<Standing> = {}) => progressOf(at({ ...cut, ...more }), key, { needed: false, gone: false, summary: false })!.groups!.map(g => [g.n, g.reviewed, g.promises]);
  assert.deepEqual([counted(), counted({ plan: { ...cut.plan, seq: 21 } })], [[[1, 2, 2], [2, 1, 1]], [[2, 0, 1]]]);
  const differs = [subject(P, 'code', { outdated: true, reviews: [review(8, { verdict: 'differs', found: ['find_x'] })] }), ...moved.slice(1)];
  assert.deepEqual([fact({ subjects: differs, findings: [find('find_x', 'found', [round()])] }), fact({ subjects: differs, findings: [find('find_x', 'settled-accepted', [round()])] })], [{ review: 'differs' }, { review: 'differs', settled: true }]);
  for (const [what, more] of Object.entries({
    'not landed': { landed: [] }, 'landed from another folder': { landed: [{ ...landed[0]!, root: '/other' }] }, 'a line or a promise that landed isn\u2019t there any more': { plan: { ...plan!, covers: false } }, 'landed before its review was whole': { completed: undefined }, 'a promise reworded since': { subjects: [subject(P, 'words', read), ...moved.slice(1)] },
    'an agreed line added since': { subjects: [...moved, subject('A3', 'never')] }, 'divided again': { plan: { ...plan!, seq: 21 } }, 'reviewed again': { subjects: [subject(P, 'code', { outdated: true, reviews: [review(21)] }), ...moved.slice(1)] },
    'a change given out': { findings: [find('find_x', 'changing', [round(1, { ...asked, ...answer('change', true), sent: { ...sent.sent, seq: 21 } })])] },
  } satisfies Record<string, Partial<Standing>>)) assert.deepEqual(says(more), AGAIN, what);
  assert.deepEqual(says({ landed: [...landed, { ...landed[0]!, seq: 30 }], subjects: [subject(P, 'code', { outdated: true, reviews: [review(21)] }), ...moved.slice(1)] }), OVER, 'and landed again');
});
test('groups, the agreed lines that still say something, the links and the journey', () => {
  const said = progress({ plan, links: { of: [[P, Q]], checked: 0 },
    groups: [group('g1', { reviewed: 5, reviewers: [{ session: 'a', name: 'Ann', holds: false, working: false, ended: true }] }), group('g3', { area: 'Shop', tooLarge: 'Too long to read at once', reviewers: [{ session: 'b', name: 'Bo', holds: true, working: true, ended: false }, { session: 'c', name: 'Cy', holds: true, working: true, ended: false }] }), group('g4', { waits: true, reviewers: [{ session: 'd', name: 'Di', holds: false, working: false, ended: false }] })],
    subjects: [subject('A1', 'matches'), subject('A2', 'differs'), subject('A3', 'differs', { settledSince: true }), subject('A4', 'never'), subject('A5', 'unchecked'), subject('A6', 'words', { outdated: true }), subject('journey', 'words', { outdated: true, reviews: [review(4)] })] }, { summary: true })!;
  assert.deepEqual(said.groups!.map(g => [g.n, g.reviewed, g.reviewers.map(r => `${r.name} ${r.state}`), g.waits, g.area, g.tooLarge]), [[1, 5, ['Ann ended'], undefined, undefined, undefined], [3, 0, ['Bo running', 'Cy running'], undefined, 'Shop', 'Too long to read at once'], [4, 0, ['Di between'], true, undefined, undefined]]);
  assert.deepEqual([said.lines.done, said.lines.of, said.lines.open.map(l => `${l.line} ${l.state}`)], [4, 6, ['A2 differs', 'A4 never', 'A5 unchecked', 'A6 again']]);
  assert.deepEqual([said.links, said.journey, said.summary, said.at], [{ done: 0, of: 1 }, { state: 'again', key: 'subject/wk_1//w/journey' }, true, T(4)]);
});

// ---------------------------------------------------------------- signed off
test('each review newest first: who for whom, which wording, what was tried, what it found, and whether it counts', () => {
  const s = subject(P, 'differs', { reviews: [
    review(9, { verdict: 'differs', why: 'No tax', found: ['find_found'], still: [{ find: 'find_still', round: 2 }] }), review(7, { by: { ...ANN, duty: 'alone' }, version: { rev: 'r0', words: 'w0', commit: 'c' }, settled: [{ find: 'find_settled-changed', round: 1 }] }),
    review(5, { by: BEN, counts: false }), review(4, { by: CHAT, counts: false, verdict: 'unchecked', why: 'No server' })] });
  const got = signOffs({ work: 'wk_1' }, s, key, { words: 'w1' });
  assert.deepEqual(got.map(r => [r.as, r.reviewer, r.verdict, r.words, r.counts, r.found]), [
    ['team', 'Ann', 'differs', 'now', undefined, ['find/find_found', 'find/find_still']], ['reviewer', 'Ann', 'matches', 'earlier', undefined, []], ['worker', 'Ben', 'matches', 'now', false, []], ['chat', undefined, 'unchecked', 'now', false, []]]);
  assert.deepEqual([got[0]!.tried, got[0]!.why, got[3]!.why], [[{ how: 'read', what: 'its code' }], 'No tax', 'No server']);
  assert.deepEqual(namedIn(stands({ findings: Object.values(STATES) }), s).map(f => f.id), ['find_found', 'find_still', 'find_settled-changed']);
  const line = subject('A3', 'words', { outdated: true, reviews: [review(9, { version: { rev: 'x', commit: 'c' } })] });
  assert.deepEqual(signOffs(undefined, line, key)[0]!.words, 'earlier');
});

// ---------------------------------------------------------------- results, landed
test('a part never makes a whole, parts never add up, and one that says otherwise stands in the way', () => {
  const said = (name: string, said: ResultStanding['said'], part?: string, more: Partial<ResultStanding> = {}): ResultStanding => ({ promise: P, said, ...(part ? { part } : {}), seq: ++seq, at: T(3), by: { role: 'worker', name }, ...more });
  const of = (...r: ResultStanding[]) => resultsOf(stands({ results: r }), P, ['Ben', 'Ann']);
  assert.deepEqual(of(said('Ann', 'met', 'only the button'), said('Ben', 'met', 'the rest')), [{ name: 'Ben', said: 'met', part: 'the rest' }, { name: 'Ann', said: 'met', part: 'only the button' }], 'the division\u2019s names first');
  assert.deepEqual([metWhole(of(said('Ann', 'met', 'a'), said('Ben', 'met', 'b'))), metWhole(of(said('Ann', 'met'))), metWhole(of(said('Ann', 'met'), said('Ben', 'not-met', 'b'))), metWhole(of(said('Ann', 'met'), said('Ben', 'met', 'b'))), metWhole([])], [false, true, false, true, false]);
  assert.deepEqual(of(said('Ann', 'stopped', undefined, { line: 'A3', question: 'Which?' })), [{ name: 'Ann', said: 'stopped', on: 'A3' }]);
  assert.deepEqual(resultsOf(stands({ results: [said('Ann', 'met')] }), Q), []);
  assert.deepEqual(countResults([of(said('Ann', 'met')), of(said('Ann', 'met', 'a')), []]), { of: 3, any: 2, whole: 1 });
});
test('what was put to the user is known by its question, not by its promise', () => {
  assert.deepEqual([STATES.found!, STATES.asked!, STATES.dropped!, STATES.still!].map(wasPut), [false, true, false, true]);
  assert.equal((['asked'] as SpecDifferenceState[]).includes(stateIn({ ...STATES.asked!, home: AREA })), true);
});
