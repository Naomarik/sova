// The card of differences, the done mark, align off's reply and what needs the user, from a branch's neutral entries.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { after, test } from 'node:test';
import type { AlignDocument, AlignQuestion } from '../pi-config/extensions/mode/align.ts';
import type { HEntry } from '../shared/harness';
import { checkedMarkLine } from '../shared/mark-line';
import type { SpecNeed } from '../shared/session-spec';
import { parseWakeNudge } from '../shared/wake';
import { toHEntry } from './harness/pi/reader';
import { differencesOf, differenceWords, doneMarks as marksOf, replyWith, type DifferenceWork } from './session-spec-differences';
import { nameWorkers, needsOf, oneNamed, openPromiseQuestions, stoppedNeeds, stoppedOn, workerNames, workNeeds, type StopWork, type WorkerRecord } from './session-spec-needs';
import { scrub } from './session-spec-work';
import { compareVersion } from './spec-comparison';
import { scratchRoot } from './test-scratch';

const root = scratchRoot('spec-differences-');
after(() => rmSync(root, { recursive: true, force: true }));
const T = (m: number) => new Date(Date.UTC(2026, 11, 1, 9, m)).toISOString();
const key = (...parts: string[]) => parts.join('/');
const doneMarks = (branch: HEntry[]) => marksOf(branch).newest;

let n = 0;
type Extra = Record<string, unknown>;
const entry = (kind: string, more: Extra, at = T(n)): HEntry => ({ id: `e${++n}`, parentId: null, at, kind, ...more }) as unknown as HEntry;
/** A record of the chat, as pi writes it. */
const state = (customType: string, data: Extra) => toHEntry({ type: 'custom', id: `e${++n}`, parentId: null, timestamp: T(n), customType, data })!;
const user = (text: string, at?: string) => entry('user', { blocks: [{ type: 'text', text }] }, at);
const says = (text: string, at?: string, more: Extra = {}) => entry('assistant', { blocks: [{ type: 'text', text }], ...more }, at);
const calls = (name: string, args: Extra, isError = false) => {
  const id = `c${n}`;
  return [entry('assistant', { blocks: [{ type: 'toolCall', id, name, arguments: args }] }), entry('tool-result', { callId: id, tool: name, blocks: [], isError })];
};
const P = '§app.page/export', Q = '§app.page/print';
const LABELS = { accept: 'Accept as built', change: 'Change it back' };
const question = (q: number, more: Partial<AlignQuestion> = {}): AlignQuestion => ({
  id: `q${q}`, topic: `Topic ${q}`, ask: `Ask ${q}?`, spec: P,
  options: [{ label: LABELS.accept, tradeoff: 'Keeps it' }, { label: LABELS.change, tradeoff: 'Costs a day' }], recommendation: { choice: LABELS.change, why: 'It was agreed' }, ...more,
});
const answered = (option?: string, id = `dec_${n++}`) => ({ decision: { id, text: option ?? 'In my own words', ask: 'Ask?', basis: 'stated' as const, recordedBy: 'agent', at: T(5), ...(option ? { chosenOption: option } : {}) } });
const dropped = { dropped: { why: 'No longer built', at: T(6) } };
const TITLE = '2 places where this work differs from what you agreed';
const card = (questions: AlignQuestion[], more: Partial<AlignDocument> = {}): HEntry => entry('tool-result', { tool: 'align', blocks: [], details: { v: 1, changes: [], line: '', doc: {
  id: 'al_2', title: TITLE, summary: 'Matches 3 of 5', findings: [], approach: [], rejected: [], questions, phase: 'open',
  next: { f: 0, a: 0, x: 0, q: questions.length }, rev: 1, createdAt: T(0), updatedAt: T(7), ...more,
} } });
const mark = { differences: { draft: 'views' } };
const work = (more: Partial<DifferenceWork> = {}): DifferenceWork => ({ key: 'w1', root: join(root, 'none'), draft: 'views', check: 'present', readable: true, rows: [{ id: P, key: 'row1', after: 'Words.' }], ...more });
const states = (branch: HEntry[], works = [work()]) => [...differencesOf(branch, works).byWork.values()].flatMap(c => c.questions.map(q => q.state));
const asks = (branch: HEntry[], works = [work()]) => openPromiseQuestions(branch, differencesOf(branch, works).cards).map(q => `${q.card} ${q.question}`);

test('a marked card keeps its questions out of Needs you, whatever its title; the same card without the mark is asked there', () => {
  const plain = { title: 'How should export work?' };
  assert.deepEqual(asks([card([question(1), question(2)], { ...plain, ...mark })]), []);
  assert.deepEqual(asks([card([question(1), question(2)], plain)]), ['al_2 q1', 'al_2 q2']);
  // A card of differences never takes an ordinary one with it.
  assert.deepEqual(asks([card([question(1)], { id: 'al_1', title: 'Plan' }), card([question(1)], mark)]), ['al_1 q1']);
});

test('a card with no mark needs all three: its title, a promise in every question left, and one checked draft', () => {
  const known = (questions: AlignQuestion[], more: Partial<AlignDocument>, works = [work()]) => differencesOf([card(questions, more)], works).cards.size === 1;
  const loose = question(2, { spec: undefined });
  for (const title of [TITLE, '1 place this work differs from what you agreed', '5 places this work differs from what you agreed (part 2)']) assert.ok(known([question(1)], { title }), title);
  assert.ok(known([question(1), { ...loose, ...dropped }], {}), 'a dropped question is not left');
  assert.ok(known([question(1)], {}, [work(), work({ key: 'w2', draft: 'other', check: 'none' })]));
  const not: [string, boolean][] = [
    ['another title', known([question(1)], { title: 'Where this work differs' })],
    ['a question with no promise', known([question(1), loose], {})],
    ['nothing left on it', known([{ ...question(1), ...dropped }], {})],
    ['no check', known([question(1)], {}, [work({ check: 'none' })])],
    ['an empty check', known([question(1)], {}, [work({ check: 'empty' })])],
    ['two checks', known([question(1)], {}, [work(), work({ key: 'w2', draft: 'other' })])],
    ['two checks of one name', known([question(1)], {}, [work(), work({ key: 'w2' })])],
    ['no draft', known([question(1)], {}, [])],
  ];
  for (const [why, yes] of not) assert.equal(yes, false, why);
});

test('states and answers as recorded: open, answered, dropped with why, and the option picked in its own words', () => {
  const branch = [card([question(1), question(2)], mark), card([question(1, answered(LABELS.accept)), question(2, answered()), question(3, dropped), question(4)], mark)];
  const { byWork } = differencesOf(branch, [work()]);
  const facts = byWork.get('w1')!;
  assert.deepEqual(facts.questions.map(q => [q.q, q.state, q.id, q.row, q.at]), [
    ['q1', 'answered', P, 'row1', T(5)], ['q2', 'answered', P, 'row1', T(5)], ['q3', 'dropped', P, 'row1', T(6)], ['q4', 'open', P, 'row1', undefined]]);
  assert.deepEqual([facts.card, facts.phase, facts.jump], ['al_2', 'open', { rowId: branch[1]!.id }], 'the button goes to the newest revision');
  const words = differenceWords(branch, 'al_2')!;
  assert.deepEqual(words.questions.map(q => [q.answer?.text, q.answer?.option, q.dropped]), [[LABELS.accept, LABELS.accept, undefined], ['In my own words', undefined, undefined], [undefined, undefined, 'No longer built'], [undefined, undefined, undefined]]);
  assert.deepEqual([words.title, words.summary, words.questions[0]!.ask, words.questions[0]!.options[1]], [TITLE, 'Matches 3 of 5', 'Ask 1?', { label: LABELS.change, tradeoff: 'Costs a day' }]);
  assert.equal(differenceWords(branch, 'al_9'), undefined);
  // An answer of a build with no decision ids is still the answer, and never on a record.
  const old = [card([question(1, { decision: { text: 'Keep it', by: 'user', at: T(5) } })], mark)];
  assert.deepEqual([states(old), differenceWords(old, 'al_2')!.questions[0]!.answer], [['answered'], { text: 'Keep it', at: T(5) }]);
  // A card dropped whole asks nothing more; what was answered stays answered.
  const gone = [card([question(1), question(2, answered(LABELS.accept))], { ...mark, phase: 'dropped', droppedWhy: 'Started over' })];
  assert.deepEqual([states(gone), differenceWords(gone, 'al_2')!.questions.map(q => q.dropped)], [['dropped', 'answered'], ['Started over', undefined]]);
  // A failed call is no answer.
  const failed = card([question(1, answered(LABELS.accept))], mark) as unknown as Extra;
  assert.deepEqual(states([card([question(1)], mark), { ...failed, isError: true } as unknown as HEntry]), ['open']);
});

test("a card's button carries the call of its newest revision, by which a turn that just ended knows it; a mark's and a reply's place have none", () => {
  const first = { ...card([question(1)], mark), callId: 'call_1' } as HEntry, second = { ...card([question(1), question(2)], mark), callId: 'call_2' } as HEntry;
  assert.deepEqual([...differencesOf([first, second], [work()]).byWork.values()].map(c => c.jump), [{ rowId: second.id, callId: 'call_2' }]);
  assert.deepEqual(differencesOf([first], []).unlisted.map(u => u.card.jump), [{ rowId: first.id, callId: 'call_1' }], 'its list never saved');
  const asks = card([question(1)]), ask = { ...asks, callId: 'call_3' } as HEntry;
  assert.deepEqual([ask, asks].map(h => openPromiseQuestions([h]).map(q => [q.rowId, q.callId])), [[[ask.id, 'call_3']], [[asks.id, undefined]]]);
  const done = entry('tool-result', { tool: 'worktree', callId: 'call_4', blocks: [], isError: false, details: { mark: { action: 'done', branch: 'feat/x', commit: '3f2a9c1d5e', state: 'marked' }, trees: [] } }, T(9));
  assert.deepEqual(doneMarks([done])('/p/a', 'feat/x')?.jump, { rowId: done.id });
});

test("on the promise's record only when that very decision is there, in the draft or once landed", () => {
  const at = join(root, 'tree'), main = join(root, 'main');
  const put = (dir: string, files: Record<string, unknown>) => { for (const [file, data] of Object.entries(files)) { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), JSON.stringify(data)); } };
  const record = (...ids: string[]) => ({ [P]: { kind: 'behavior', decisions: ids.map(id => ({ id })) } });
  put(join(at, '.sova/spec/drafts/views/spec'), { 'manifest.json': { formatVersion: 1, claims: record('dec_a') } });
  put(join(main, '.sova/spec'), { 'manifest.json': { formatVersion: 2, claims: 'beside' }, 'claims/app/page.json': record('dec_b') });
  const branch = [card([question(1, answered(LABELS.accept, 'dec_a')), question(2, answered(LABELS.change, 'dec_b')), question(3, answered(LABELS.change, 'dec_c'))], mark)];
  const on = (more: Partial<DifferenceWork>) => differencesOf(branch, [work({ root: at, ...more })]).byWork.get('w1')!.questions.map(q => q.on ?? false);
  assert.deepEqual(on({}), [true, false, false]);
  assert.deepEqual(on({ official: main }), [true, true, false]);
  assert.deepEqual(on({ readable: false }), [false, false, false]);
  assert.deepEqual(on({ root: join(root, 'gone'), official: main }), [false, true, false]);
});

test("not settled: a promise's fixed sentences go to its open differences first, then to answers that aren't on its record", () => {
  const at = join(root, 'applied');
  mkdirSync(join(at, '.sova/spec/drafts/views/spec'), { recursive: true });
  writeFileSync(join(at, '.sova/spec/drafts/views/spec/manifest.json'), JSON.stringify({ formatVersion: 1, claims: { [P]: { decisions: [{ id: 'dec_on' }] } } }));
  const S = (what: string) => `It was agreed that ${what}; this is not\nsettled yet.`;
  const open = {}, on = answered(LABELS.change, 'dec_on'), off = () => answered(LABELS.change);
  let kept: number | undefined;
  const read = (after: string | undefined, ...questions: Partial<AlignQuestion>[]) => {
    const f = differencesOf([card(questions.map((q, i) => question(i + 1, q)), mark)], [work({ root: at, rows: [{ id: P, key: 'r', after, open: kept }] })]).byWork.get('w1')!;
    return [f.questions.map(q => !!q.unsettled), f.notApplied ?? 0];
  };
  const one = `It exports PDF. ${S('export writes CSV')}`, two = `${one} And more. ${S('it is signed')}`;
  assert.deepEqual(read(one, open), [[true], 0]);
  assert.deepEqual(read(one, off()), [[true], 1], 'a bare Land: answered, not applied');
  assert.deepEqual(read(one, open, off()), [[true, false], 0], 'the sentence is the open one\'s');
  assert.deepEqual(read(two, open, off()), [[true, true], 1]);
  assert.deepEqual(read(one, on, off()), [[false, true], 1], 'the one that was applied is on the record');
  assert.deepEqual(read(one, off(), off()), [[false, false], 1], 'one of them, and which can\'t be told');
  assert.deepEqual(read(two, off(), off()), [[true, true], 2]);
  assert.deepEqual(read(one, dropped), [[false], 0]);
  for (const words of [undefined, 'This is not settled yet.', 'It exports CSV.']) assert.deepEqual(read(words, open, off()), [[false, false], 0]);
  // With its words gone, what the chat kept of them says it; words that are there speak for themselves.
  kept = 2;
  assert.deepEqual(read(undefined, open, off()), [[true, true], 1]);
  assert.deepEqual(read(undefined, off(), off()), [[true, true], 2]);
  assert.deepEqual(read('It exports CSV.', open, off()), [[false, false], 0]);
});

test("by the chat's own copy, of a draft that is gone and never landed, an answer on the promise's record is applied; while the draft's words can be read they speak", () => {
  const main = join(root, 'official'), there = join(root, 'words');
  const put = (file: string, text: string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
  const manifest = JSON.stringify({ formatVersion: 2, claimsRoot: 'claims' }), record = JSON.stringify({ [P]: { kind: 'behavior', decisions: [{ id: 'dec_on' }] } });
  put(join(main, '.sova/spec/manifest.json'), manifest);
  put(join(main, '.sova/spec/claims/app/page.json'), record);
  const S = 'It was agreed that export writes CSV; this is not settled yet.', draft = join(there, '.sova/spec/drafts/views/spec');
  const on = answered(LABELS.accept, 'dec_on'), off = () => answered(LABELS.accept);
  const read = (more: Partial<DifferenceWork>, row: { after?: string; open?: number }, ...questions: Partial<AlignQuestion>[]) => {
    const f = differencesOf([card(questions.map((q, i) => question(i + 1, q)), mark)], [work({ official: main, ...more, rows: [{ id: P, key: 'r', ...row }] })]).byWork.get('w1')!;
    return [f.questions.map(q => !!q.unsettled), f.notApplied ?? 0];
  };
  // Gone: by the count the chat kept, and by the words of its last recorded edit alike.
  for (const [what, once, twice] of [['the count kept', { open: 1 }, { open: 2 }], ['the last recorded words', { after: S }, { after: `${S} ${S}` }]] as const) {
    assert.deepEqual(read({}, once, on), [[false], 0], `${what}: accepted since, and official`);
    assert.deepEqual(read({}, twice, on, off()), [[false, true], 1], `${what}: only the one that isn't`);
    assert.deepEqual(read({}, once, off()), [[true], 1], what);
    assert.deepEqual(read({}, twice, on, {}), [[false, true], 0], `${what}: an open one keeps its own`);
  }
  // There: a promise that still says it isn't settled hasn't been put right, whatever its record has.
  put(join(draft, 'manifest.json'), manifest);
  put(join(draft, 'claims/app/page.json'), record);
  put(join(draft, 'claims/app/page.md'), `# §app/page — Pages\n\n## ${P} — Export\n\n${S}\n`);
  assert.deepEqual(read({ root: there }, { after: S }, on), [[true], 1]);
  // There, but this promise's file can't be read: what is left is as old as if it were gone.
  rmSync(join(draft, 'claims/app/page.md'));
  mkdirSync(join(draft, 'claims/app/page.md'));
  assert.deepEqual([read({ root: there }, { after: S }, on), read({ root: there }, { open: 1 }, on)], [[[false], 0], [[false], 0]]);
});

test('a card is of the newest draft of its name made before it was: a later one never takes it, nor keeps it from its own', () => {
  const at = (h: number) => Date.parse(T(h)), says = (more = {}) => ({ ...mark, ...more });
  const made = (key: string, h: number | undefined, more: Partial<DifferenceWork> = {}) => work({ key, ...(h === undefined ? {} : { made: at(h) }), ...more });
  const on = (m: number, h: HEntry) => ({ ...h, at: T(m) }) as HEntry;
  const where = (branch: HEntry[], ...works: DifferenceWork[]) => { const f = differencesOf(branch, works); return [Object.fromEntries([...f.byWork].map(([k, c]) => [k, c.card])), f.loose.map(c => c.card), f.unlisted.map(u => u.card.card)]; };
  const first = on(20, card([question(1)], says({ id: 'al_1' })));
  assert.deepEqual(where([first], made('old', 10), made('new', 30)), [{ old: 'al_1' }, [], []]);
  assert.deepEqual(where([first], made('new', 30), made('old', 10)), [{ old: 'al_1' }, [], []], 'in whatever order they are found');
  // By when it was made, not when it was last touched.
  const answeredLater = on(40, card([question(1, answered(LABELS.accept))], says({ id: 'al_1' })));
  assert.deepEqual(where([first, answeredLater], made('old', 10), made('new', 30)), [{ old: 'al_1' }, [], []]);
  // A round of its own for the second draft goes to that one, and the first keeps its own.
  const second = on(50, card([question(1)], says({ id: 'al_2' })));
  assert.deepEqual(where([first, answeredLater, second], made('old', 10), made('new', 30)), [{ old: 'al_1', new: 'al_2' }, [], []]);
  // Only a later one is known: the card's own draft left nothing behind, and the later one still isn't it.
  assert.deepEqual(where([first], made('new', 30)), [{}, [], ['al_1']]);
  assert.deepEqual(where([first], made('old', 20)), [{ old: 'al_1' }, [], []], 'made in the same moment');
  // Both there at one time in two worktrees: the promises it names tell them apart first, as before.
  const other = { rows: [{ id: Q, key: 'r' }] };
  assert.deepEqual(where([first], made('a', 10), made('b', 15, other)), [{ a: 'al_1' }, [], []]);
  assert.deepEqual(where([first], made('a', 10, other), made('b', 15)), [{ b: 'al_1' }, [], []]);
  assert.deepEqual(where([first], made('a', 10), made('b', 15)), [{ b: 'al_1' }, [], []], 'both change it: the newest');
  assert.deepEqual(where([first], made('a', 10), made('b', 10)), [{}, ['al_1'], []], 'neither is newer');
  // A time that isn't known decides nothing.
  assert.deepEqual(where([first], made('a', undefined), made('b', 10)), [{}, ['al_1'], []]);
  assert.deepEqual(where([first], made('a', undefined), made('b', 30)), [{ a: 'al_1' }, [], []], 'one of them is known to be later');
  assert.deepEqual(where([{ ...first, at: undefined } as HEntry], made('a', 10), made('b', 30)), [{}, ['al_1'], []], 'nor when the card was made');
});

test('a later draft in the very folder of the one a card is of takes the card over, until it has one of its own', () => {
  const at = (m: number) => Date.parse(T(m)), on = (m: number, h: HEntry) => ({ ...h, at: T(m) }) as HEntry;
  const made = (key: string, m: number, more: Partial<DifferenceWork> = {}) => work({ key, made: at(m), check: 'none', ...more });
  const before = (m: number, more = {}) => ({ earlier: [{ at: at(m), ...more }] });
  const where = (branch: HEntry[], ...works: DifferenceWork[]) => { const f = differencesOf(branch, works); return [Object.fromEntries([...f.byWork].map(([k, c]) => [k, c.card])), f.loose.map(c => `${c.card} ${c.work}`), f.unlisted.map(u => u.card.card)]; };
  const first = on(20, card([question(1)], { ...mark, id: 'al_1' })), yes = on(25, card([question(1, answered(LABELS.accept))], { ...mark, id: 'al_1' }));
  assert.deepEqual(where([first], made('here', 30, before(10))), [{ here: 'al_1' }, [], []]);
  assert.deepEqual(where([first], made('here', 30, before(22))), [{}, [], ['al_1']], 'one the card is older than, too, never was the card\'s');
  // By the draft that was there then: one made in another folder after it, and before the card, has the card.
  assert.deepEqual(where([first], made('here', 30, before(10)), made('there', 15)), [{ there: 'al_1' }, [], []]);
  assert.deepEqual(where([first], made('here', 30, before(15)), made('there', 10)), [{ here: 'al_1' }, [], []]);
  // Its own card speaks, answered or not; what is open on the older one is still there to answer.
  const own = (q = {}, more = {}) => on(40, card([question(1, q)], { ...mark, id: 'al_2', ...more })), later = made('here', 30, before(10));
  assert.deepEqual(where([yes, own()], later), [{ here: 'al_2' }, [], []]);
  assert.deepEqual(where([yes, own(answered(LABELS.accept))], later), [{ here: 'al_2' }, [], []]);
  assert.deepEqual(where([first, own(answered(LABELS.accept))], later), [{ here: 'al_2' }, ['al_1 here'], []]);
  assert.deepEqual(where([yes, own({}, { phase: 'dropped', droppedWhy: 'x' })], later), [{ here: 'al_1' }, [], []], 'one that was dropped says nothing');
  const taken = (branch: HEntry[], w: DifferenceWork) => differencesOf(branch, [w]).byWork.get('here')!.earlier;
  // An earlier draft that doesn't say when it was made was there for any card, and is neither newer nor older than another.
  const undated = (more = {}) => ({ earlier: [{ ...more }] });
  assert.deepEqual(where([first], made('here', 30, undated())), [{ here: 'al_1' }, [], []]);
  assert.deepEqual(where([first], made('here', 30, undated()), made('there', 15)), [{}, ['al_1 undefined'], []]);
  assert.deepEqual(where([first], made('here', 30, { earlier: [{}, { at: at(10) }] }), made('there', 5)), [{ here: 'al_1' }, [], []], 'one that does say speaks before it');
  assert.deepEqual([taken([yes], later), taken([yes, own()], later), taken([yes], made('here', 10))], [true, undefined, undefined]);
});

test('a change on a card taken over: the earlier draft\'s report is older than the fix until this one has its own', () => {
  const at = (m: number) => Date.parse(T(m)), on = (m: number, h: HEntry) => ({ ...h, at: T(m) }) as HEntry;
  const read = (more: Partial<DifferenceWork>) => differencesOf([on(20, card([question(1, fixed('matches', { at: T(50), fixedAt: T(45) }))], mark))], [work({ made: at(30), check: 'none', ...more })]).byWork.get('w1')!.questions[0]!.fix!.report;
  const earlier = (m?: number) => ({ earlier: [{ at: at(10), check: true, ...(m === undefined ? {} : { written: at(m) }) }] });
  assert.equal(read(earlier(15)), 'before');
  assert.equal(read({ ...earlier(15), check: 'present', written: at(48), last: true }), 'after');
  assert.equal(read({ ...earlier(15), check: 'present', written: at(40), last: true }), 'before');
  assert.equal(read({ ...earlier(15), check: 'present' }), undefined, 'its own report is there, from a time nobody knows');
  assert.equal(read(earlier()), undefined);
  assert.equal(read(earlier(47)), 'after', 'checked again before that folder went');
  // Another branch's own report, on the same promise, says it as for any card.
  const other = work({ key: 'w2', draft: 'other', written: at(48) }), here = work({ made: at(30), check: 'none', ...earlier(15) });
  assert.equal(differencesOf([on(20, card([question(1, fixed('matches', { at: T(50), fixedAt: T(45) }))], mark))], [here, other]).byWork.get('w1')!.questions[0]!.fix!.report, 'after');
});

test('one draft in two places at one time: the card is of the one that was checked', () => {
  const at = Date.parse(T(10)), first = { ...card([question(1)], mark), at: T(20) } as HEntry;
  const where = (...works: Partial<DifferenceWork>[]) => { const f = differencesOf([first], works.map((w, i) => work({ key: `w${i}`, made: at, ...w }))); return [[...f.byWork.keys()], f.loose.length]; };
  assert.deepEqual(where({ check: 'none' }, {}), [['w1'], 0]);
  assert.deepEqual(where({}, { check: 'none' }), [['w0'], 0]);
  assert.deepEqual(where({}, {}), [[], 1], 'both were');
  assert.deepEqual(where({ check: 'none' }, { check: 'none' }), [[], 1], 'neither was');
  assert.deepEqual(where({ check: 'none', made: undefined }, {}), [[], 1], 'and not known to be of one time');
  assert.deepEqual(where({ check: 'none', made: at + 1 }, {}), [['w0'], 0], 'the newer one has it, checked or not');
});

test('a card with no mark: only drafts made before it can be the one that was checked', () => {
  const at = (m: number) => Date.parse(T(m)), old = { ...card([question(1)]), at: T(20) } as HEntry;
  const read = (...works: Partial<DifferenceWork>[]) => { const list = works.map((w, i) => work({ key: `w${i}`, draft: `d${i}`, ...w })); return [[...differencesOf([old], list).byWork.keys()], asks([old], list)]; };
  assert.deepEqual(read({ made: at(10) }, { made: at(30) }), [['w0'], []]);
  assert.deepEqual(read({ made: at(10) }, { made: at(15) }), [[], ['al_2 q1']], 'two of them could be');
  assert.deepEqual(read({ made: at(30) }), [[], ['al_2 q1']]);
  assert.deepEqual(read({}, { made: at(30) }), [['w0'], []], 'a time nobody knows rules nothing out');
  // Its folder has a later draft of the name by now, checked or not: what counts is the one that was there.
  assert.deepEqual(read({ made: at(30), check: 'none', earlier: [{ at: at(10), check: true }] }), [['w0'], []]);
  assert.deepEqual(read({ made: at(30), earlier: [{ at: at(10), check: false }] }), [[], ['al_2 q1']]);
  assert.deepEqual(read({ made: at(30), earlier: [{}] }), [['w0'], []], 'where nobody knows whether that one was checked, as for any draft');
});

test('once landed and gone, the official promise as it is now says whether a difference is settled; else what the chat kept', () => {
  const main = join(root, 'official-words'), S = (what: string) => `It was agreed that ${what}; this is not settled yet.`, CSV = S('export writes CSV');
  const official = (words: string | undefined, ...decisions: string[]) => {
    rmSync(main, { recursive: true, force: true });
    const dir = join(main, '.sova/spec');
    mkdirSync(join(dir, 'claims/app'), { recursive: true });
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ formatVersion: 2, claimsRoot: 'claims' }));
    writeFileSync(join(dir, 'claims/app/page.md'), `# §app/page — Pages\n\n## ${Q} — Print\n\n${S('it prints')}\n${words === undefined ? '' : `\n## ${P} — Export\n\n${words}\n`}`);
    writeFileSync(join(dir, 'claims/app/page.json'), JSON.stringify({ [P]: { kind: 'behavior', decisions: decisions.map(id => ({ id })) } }));
  };
  const read = (more: Partial<DifferenceWork>, row: { after?: string; open?: number }, ...questions: Partial<AlignQuestion>[]) => {
    const f = differencesOf([card(questions.map((q, i) => question(i + 1, q)), mark)], [work({ official: main, landed: true, ...more, rows: [{ id: P, key: 'r', ...row }] })]).byWork.get('w1')!;
    return [f.questions.map(q => !!q.unsettled), f.notApplied ?? 0];
  };
  const off = () => answered(LABELS.accept), on = answered(LABELS.accept, 'dec_on');
  for (const [what, one, two] of [['the count kept', { open: 1 }, { open: 2 }], ['the last recorded words', { after: CSV }, { after: `${CSV} ${S('it is signed')}` }]] as const) {
    official('It exports PDF.');
    assert.deepEqual(read({}, one, off()), [[false], 0], `${what}: put right since, with nothing on the record`);
    assert.deepEqual(read({}, one, {}), [[false], 0], `${what}: an open one whose promise other work rewrote: it no longer says so`);
    assert.deepEqual(read({ landed: false }, one, off()), [[true], 1], `${what}: never landed, so that is another work's word`);
    official(CSV);
    assert.deepEqual([read({}, one, off()), read({}, one, {})], [[[true], 1], [[true], 0]], `${what}: really not applied, and it says so`);
    assert.deepEqual(read({}, two, off(), off()), [[false, false], 1], `${what}: one of two was`);
    // Side by side. The decision is official, but its words were never put right: the promise still says so, and the tab too.
    official(CSV, 'dec_on');
    assert.deepEqual(read({}, one, on), [[true], 1], `${what}: on the record, and the official words still say it`);
    assert.deepEqual(read({}, two, on, off()), [[false, true], 1], `${what}: of two, first the one that isn't on it`);
    official('It exports PDF.', 'dec_on');
    assert.deepEqual(read({}, one, on), [[false], 0], `${what}: on the record, and put right`);
    // No words to read, the draft's or the official ones: only the chat's copy, and an answer on the record is settled.
    official(CSV, 'dec_on');
    rmSync(join(main, '.sova/spec/claims/app/page.md'));
    mkdirSync(join(main, '.sova/spec/claims/app/page.md'));
    assert.deepEqual(read({}, one, on), [[false], 0], `${what}: on the record, and no words to read`);
    official(CSV, 'dec_on');
    assert.deepEqual(read({ landed: false }, one, on), [[false], 0], `${what}: on the record, and this draft never landed`);
    // Other work's own difference on that promise is none of these.
    official(`${CSV} ${S('it is signed')} ${S('it is stamped')}`);
    assert.deepEqual(read({}, one, off(), off()), [[false, false], 1], `${what}: never more than it landed with`);
    // The promise is gone, taken out or renamed: nothing there says it.
    official(undefined);
    assert.deepEqual(read({}, one, off()), [[false], 0], `${what}: no such promise any more`);
    // Not to be read: the chat's own copy.
    for (const spoil of [() => writeFileSync(join(main, '.sova/spec/manifest.json'), '{'), () => { rmSync(join(main, '.sova/spec/claims/app/page.md')); mkdirSync(join(main, '.sova/spec/claims/app/page.md')); }, () => rmSync(main, { recursive: true })]) {
      official('It exports PDF.');
      spoil();
      assert.deepEqual(read({}, one, off()), [[true], 1], what);
    }
  }
  // An older copy that never noted a count: the official words say it all the same.
  official(CSV);
  assert.deepEqual(read({}, {}, off()), [[true], 1]);
  // A promise the draft itself removed has no words and no sentence.
  official(undefined);
  assert.deepEqual(read({}, {}, off()), [[false], 0]);
});

test('accepted after the cleanup and landed from a new branch, its draft called the same or not: not applied until it lands, settled from then on', async () => {
  const { liveSessionSpec, readSessionSpec } = await import('./session-spec');
  const { KeptLists } = await import('./spec-kept'), { stateView } = await import('./harness/state-view');
  const HERE = '01a2b3c4-aaaa-7bbb-8ccc-000000000009', S = 'It exports PDF. It was agreed that export writes CSV; this is not settled yet.', DONE = 'It exports PDF.';
  const put = (file: string, text: string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
  const specOf = (words: string, ...decisions: string[]) => ({ 'manifest.json': JSON.stringify({ formatVersion: 2, claimsRoot: 'claims' }), 'claims/app/page.md': `# §app/page — Pages\n\n## ${P} — Export\n\n${words}\n`,
    'claims/app/page.json': JSON.stringify({ [P]: { kind: 'behavior', ...(decisions.length ? { decisions: decisions.map(id => ({ id })) } : {}) } }) });
  for (const recorded of [true, false]) for (const again of ['wording', 'views']) {
    const at = join(root, `after-cleanup-${recorded}-${again}`), project = join(at, 'shop'), first = join(at, '.worktrees/shop-first'), second = join(at, '.worktrees/shop-second');
    const spec = (dir: string, files: Record<string, string>) => { for (const [file, text] of Object.entries(files)) put(join(dir, file), text); };
    /** A worktree with a draft of one promise. */
    const branch = (tree: string, draft: string, before: Record<string, string>, now: Record<string, string>, made: string) => {
      const dir = join(tree, '.sova/spec/drafts', draft), git = join(project, '.git/worktrees', basename(tree));
      put(join(tree, '.git'), `gitdir: ${git}\n`); put(join(git, 'commondir'), '../..'); put(join(git, 'HEAD'), `ref: refs/heads/feat/${basename(tree)}\n`);
      spec(join(dir, 'base'), before); spec(join(dir, 'spec'), now); spec(join(tree, '.sova/spec'), before);
      put(join(dir, 'draft.json'), JSON.stringify({ name: draft, createdAt: made, base: { files: Object.fromEntries(Object.entries(before).map(([file, text]) => [file, createHash('sha256').update(text).digest('hex')])) } }));
      put(join(dir, 'agreed.md'), `Replies are message ids in chat ${HERE}.\n\n- A1. You said (ab12cd34): "CSV".\n`);
    };
    const old = specOf('Old words.');
    spec(join(project, '.sova/spec'), old);
    put(join(project, '.git/HEAD'), 'ref: refs/heads/master\n');
    const kept: { type: string; data: unknown }[] = [], lists = new KeptLists();
    let said = {};
    const trees = { type: 'custom', customType: 'worktrees', data: { version: 1, trees: [first, second].map(path => ({ path, branch: `feat/${basename(path)}`, base: 'a'.repeat(40), status: 'active', session: HERE, how: 'created', at: 1 })) } };
    /** What the tab says of the first draft's one difference. */
    const tab = async (q: Partial<AlignQuestion> = {}) => {
      const state = stateView([toHEntry({ ...trees, id: 's0', parentId: null, timestamp: T(0) })!, ...kept.map((k, i) => toHEntry({ type: 'custom', id: `s${i + 1}`, parentId: null, timestamp: T(0), customType: k.type, data: k.data })!)]);
      lists.check({ sessionId: HERE, cwd: project, state: () => state } as never, { append: (kind: { type: string }, data: unknown) => { kept.push({ type: kind.type, data: structuredClone(data) }); return ''; } } as never, true);
      const edit = { type: 'custom', customType: 'sova-spec-history', data: { kind: 'change', id: P, root: first, title: 'Export', callId: 'c1', draft: 'views', at: Date.parse(T(1)), revision: 'v1', change: 'rewritten', ...said } };
      const lines = [trees, { type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id: 'c1', name: 'edit', arguments: {} }] } }, ...(recorded ? [edit] : []),
        { type: 'message', message: { role: 'toolResult', toolCallId: 'a1', toolName: 'align', content: [], details: (card([question(1, q)], mark) as unknown as Extra).details } }, ...kept.map(k => ({ type: 'custom', customType: k.type, data: k.data }))];
      const file = join(at, 'chat.jsonl');
      put(file, [{ type: 'session', version: 3, id: HERE, timestamp: T(0), cwd: project }, ...lines.map((l, i) => ({ id: `e${i}`, parentId: i ? `e${i - 1}` : null, timestamp: T(2), ...l }))].map(l => JSON.stringify(l)).join('\n') + '\n');
      const view = await readSessionSpec(file, { ...liveSessionSpec, listSessions: async () => [], projects: () => [{ id: 'p', root: project, name: 'Shop' }], titles: async () => new Map<string, string>(), endReview: () => true,
        landings: () => Object.assign(async () => 'unknown' as const, { first: async (_p: string, _s: string, tree: string) => tree === first && landed ? { target: 'master', commit: 'aaaaaaa' } : undefined }) });
      assert.ok(view.read === 'ok');
      assert.deepEqual([view.cards, view.groups.find(g => g.worktree === 'shop-second')?.works?.map(w => w.differences)], [undefined, existsSync(second) || kept.some(k => (k.data as Extra).root === second) ? [undefined] : undefined], 'the card is the first draft\'s alone');
      const found = view.groups.find(g => g.worktree === 'shop-first')!.works![0]!, d = found.differences!;
      return [found.source, d.questions[0]!.state, !!d.questions[0]!.on, !!d.questions[0]!.unsettled, d.notApplied ?? 0];
    };
    const yes = answered(LABELS.accept, 'dec_late'), why = `${again}, ${recorded ? 'its last edit is on record' : 'written by a shell'}`;
    let landed = false;
    branch(first, 'views', old, specOf(S), '2026-12-01T08:00:00.000Z');
    // The words of the edit as the chat's own capture takes them.
    const { before, after: words } = compareVersion(first, 'views', P)!;
    said = { before, after: words };
    assert.deepEqual(await tab(), ['files', 'open', false, true, 0], why);
    spec(join(project, '.sova/spec'), specOf(S)); // landed with it open
    landed = true;
    rmSync(first, { recursive: true });
    assert.deepEqual(await tab(), ['kept', 'open', false, true, 0], why);
    assert.deepEqual(await tab(yes), ['kept', 'answered', false, true, 1], `${why}: accepted, and nothing done yet`);
    branch(second, again, specOf(S), specOf(DONE, 'dec_late'), '2026-12-01T10:00:00.000Z');
    assert.deepEqual(await tab(yes), ['kept', 'answered', false, true, 1], `${why}: worded on the new branch, not official yet`);
    spec(join(project, '.sova/spec'), specOf(DONE, 'dec_late'));
    assert.deepEqual(await tab(yes), ['kept', 'answered', true, false, 0], `${why}: landed from the new branch`);
    rmSync(second, { recursive: true });
    assert.deepEqual(await tab(yes), ['kept', 'answered', true, false, 0], `${why}: and that one cleaned up too`);
    // The same with nobody's decision on the record: the official words alone say it was put right, or that it wasn't.
    spec(join(project, '.sova/spec'), specOf(DONE));
    assert.deepEqual(await tab(yes), ['kept', 'answered', false, false, 0], `${why}: no decision on the record, and the promise has no such sentence any more`);
    spec(join(project, '.sova/spec'), specOf(S));
    assert.deepEqual(await tab(yes), ['kept', 'answered', false, true, 1], `${why}: it still says so`);
  }
});

test('the card goes to the block of its draft; where that can\'t be told, or no list was saved, it is still there', () => {
  const branch = [card([question(1)], mark)];
  const two = [work({ rows: [] }), work({ key: 'w2' })];
  const at = (works: DifferenceWork[], b = branch) => { const f = differencesOf(b, works); return [[...f.byWork.keys()], f.loose.map(c => c.card), f.unlisted.map(u => `${u.draft} ${u.card.card}`), [...f.cards]]; };
  assert.deepEqual(at([work(), work({ key: 'w9', draft: 'other' })]), [['w1'], [], [], ['al_2']]);
  assert.deepEqual(at(two), [['w2'], [], [], ['al_2']], 'the one whose promises it names');
  assert.deepEqual(at([work(), work({ key: 'w2' })]), [[], ['al_2'], [], ['al_2']]);
  assert.deepEqual(at([]), [[], [], ['views al_2'], ['al_2']]);
  // A second card of one draft: the one still asked about speaks for it, and no open question is lost.
  const first = (q: AlignQuestion, more = {}) => card([q], { id: 'al_1', ...mark, ...more }), second = (q: AlignQuestion, more = {}) => card([q], { id: 'al_2', ...mark, ...more });
  const cardOf = (...b: HEntry[]) => { const f = differencesOf(b, [work()]); return [f.byWork.get('w1')!.card, f.loose.map(c => c.card)]; };
  const done = question(1, answered(LABELS.accept));
  assert.deepEqual(cardOf(first(done), second(question(1))), ['al_2', []]);
  assert.deepEqual(cardOf(first(question(1)), second(done)), ['al_1', []]);
  assert.deepEqual(cardOf(first(question(1)), second(question(1))), ['al_2', ['al_1']]);
  assert.deepEqual(cardOf(first(done), second(question(1), { phase: 'dropped', droppedWhy: 'x' })), ['al_1', []]);
  // An older one says whose it is, so it can go with its draft; one whose block can't be told, or that has none, doesn't.
  const worksOf = (works: DifferenceWork[], ...b: HEntry[]) => { const f = differencesOf(b, works); return [f.loose.map(c => c.work), [...f.byWork.values(), ...f.unlisted.map(u => u.card)].filter(c => 'work' in c).length]; };
  const older = [first(question(1)), second(question(1))];
  assert.deepEqual([worksOf([work()], ...older), worksOf([work(), work({ key: 'w2' })], older[0]!), worksOf([], ...older)], [[['w1'], 0], [[undefined], 0], [[undefined], 0]]);
});

test('the done mark: newest per branch, taken back by undone, none for a refused call, never another project\'s', () => {
  const tree = (path: string, branch = 'feat/x') => ({ path, branch });
  const done = (more: Extra = {}, trees: Extra[] = [tree('/p/a')], isError = false) => entry('tool-result', { tool: 'worktree', blocks: [], isError, details: { mark: { action: 'done', branch: 'feat/x', commit: '3f2a9c1d5e', state: 'marked', ...more }, trees } }, T(9));
  const of = (b: HEntry[], at = '/p/a', name: string | undefined = 'feat/x') => doneMarks(b)(at, name);
  const one = done();
  assert.deepEqual(of([one]), { commit: '3f2a9c1', at: T(9), jump: { rowId: one.id } });
  assert.equal(of([done(), done({ action: 'undone' })]), undefined);
  assert.equal(of([done(), done({ action: 'undone' }), done({ commit: 'bbbbbbbbbb' })])!.commit, 'bbbbbbb');
  assert.equal(of([done(), done({ commit: 'bbbbbbbbbb' }, [tree('/p/a')], true)])!.commit, '3f2a9c1');
  assert.equal(of([done({}, [], true)]), undefined);
  assert.deepEqual([of([done()], '/p/b'), of([done()], '/p/a', 'feat/y'), of([done({ branch: 'feat/y' }, [tree('/p/a', 'feat/y')])])], [undefined, undefined, undefined], 'another worktree, another branch');
  assert.ok(of([done()], '/p/a', undefined), 'a folder whose branch is not known keeps its own mark');
  assert.ok(of([done({}, [])], '/anywhere'), 'a result that names no worktree goes by the branch');
  assert.ok(of([done({}, [tree('/p/a'), tree('/q/a')])], '/q/a'));
  assert.equal(of([done(), done({ action: 'undone' }, [])]), undefined, 'taken back once the worktree is no longer tracked');
  for (const [line, left] of [[checkedMarkLine(1), 1], [checkedMarkLine(3), 3], [checkedMarkLine(0), 0], ['checked; phones not looked at', undefined], ['3 differences not settled', undefined], ['checked; 3 differences not settled, and the site', undefined]] as const) {
    const m = of([done({ unchecked: line })])!;
    assert.deepEqual([m.line, m.left], [line, left]);
  }
});

test('the mark\'s count is the total until the card or a promise it names moves on; a second mark counts again', () => {
  const done = (at: number) => entry('tool-result', { tool: 'worktree', blocks: [], details: { mark: { action: 'done', branch: 'feat/x', commit: 'abcdef0', unchecked: checkedMarkLine(2) }, trees: [] } }, T(at));
  const since = (branch: HEntry[], rows: DifferenceWork['rows'] = work().rows) => {
    const marked = work({ rows, mark: doneMarks(branch)('/p', 'feat/x') });
    return !!differencesOf(branch, [marked]).byWork.get('w1')!.sinceMark;
  };
  const first = card([question(1), question(2)], mark), yes = answered(LABELS.accept);
  const later: [string, HEntry][] = [
    ['an answer', card([question(1, yes), question(2)], mark)], ['a drop', card([question(1, dropped), question(2)], mark)], ['a new question', card([question(1), question(2), question(3)], mark)],
    ['the card dropped', card([question(1), question(2)], { ...mark, phase: 'dropped', droppedWhy: 'x' })],
  ];
  assert.equal(since([first, done(20)]), false);
  for (const [what, now] of later) {
    assert.equal(since([first, done(20), now]), true, what);
    assert.equal(since([first, now, done(21)]), false, `${what}, before the mark`);
    assert.equal(since([first, done(20), now, done(22)]), false, `${what}, and marked again`);
  }
  assert.equal(since([first, done(20), card([question(1), question(2)], { ...mark, summary: 'Reworded' })]), false, 'a card only touched');
  assert.equal(since([done(20), first]), true, 'a card made after the mark');
  const changed = (at: number, id = P) => since([first, done(20)], [{ id, key: 'r', changedAt: Date.parse(T(at)) }]);
  assert.deepEqual([changed(19), changed(21), changed(21, Q)], [false, true, false], 'a promise the card names, reconciled after it');
  assert.equal(since([first]), false, 'no mark');
  // An answer after the mark, then its promise put right by a shell command alone: no change is recorded, and the total is
  // still the card's and the promise's own, never the mark's 2.
  const S = 'It was agreed that export writes CSV; this is not settled yet.';
  const total = (after: string, ...questions: AlignQuestion[]) => {
    const branch = [card([question(1), question(2, { spec: Q })], mark), done(20), card(questions, mark)];
    const f = differencesOf(branch, [work({ rows: [{ id: P, key: 'r', after }, { id: Q, key: 's', after: S }], mark: doneMarks(branch)('/p', 'feat/x') })]).byWork.get('w1')!;
    return [f.sinceMark, f.questions.filter(q => q.state === 'open').length + (f.notApplied ?? 0)];
  };
  assert.deepEqual(total(S, question(1, yes), question(2, { spec: Q })), [true, 2], 'answered, not applied yet');
  assert.deepEqual(total('It exports PDF.', question(1, yes), question(2, { spec: Q })), [true, 1], 'and once the promise is put right');
});

test("align off: the reply after the first mark that counts some, whatever is fixed and marked since; before one, the first after the report", () => {
  const working = entry('assistant', { blocks: [{ type: 'text', text: 'The check has finished.' }, { type: 'toolCall', id: 'c', name: 'read', arguments: {} }] }, T(11));
  const done = (at: number, unchecked?: string, action = 'done') => entry('tool-result', { tool: 'worktree', blocks: [], details: { mark: { action, branch: 'feat/x', commit: 'abcdef0', ...(unchecked ? { unchecked } : {}) }, trees: [] } }, T(at));
  const from = (branch: HEntry[], written?: number, made?: number) => replyWith(branch, marksOf(branch).firstCounted('/p', 'feat/x', made), written && Date.parse(T(written)))?.rowId;
  const reply = says('1. The flag is small.', T(12)), later = says('Fixed, marked again.', T(20));
  // The report written again by the second check never moves it, nor does a mark that was taken back.
  const whole = [says('Building.', T(9)), user('go', T(10)), working, done(11, checkedMarkLine(2)), reply, user('fix 1', T(13)), done(14, undefined, 'undone'), done(19, checkedMarkLine(1)), later];
  assert.deepEqual([from(whole, 10), from(whole, 18), from(whole)], [reply.id, reply.id, reply.id]);
  // An older chat marked only once the answers were in: today's rule until then, and never a mark with no count.
  assert.equal(from([says('Building.', T(9)), working, reply, says('Later.', T(13))], 10), reply.id);
  assert.equal(from([done(5, 'checked; phones not looked at'), says('Marked.', T(6)), working, reply], 10), reply.id);
  assert.equal(from([working, reply]), undefined, 'no mark, and no report on record');
  assert.equal(from([says('Building.', T(9)), working, says('', T(12)), says('Cut', T(12), { stop: 'aborted' })], 10), undefined);
  // Rewound to between the mark and its answer: there is no such reply, and no other stands in for it.
  assert.equal(from([says('Earlier.', T(11)), done(12, checkedMarkLine(2))], 10), undefined);
  // The mark of an earlier draft in this worktree is not this draft's.
  const second = [done(5, checkedMarkLine(3)), says('The first draft\'s.', T(6)), done(11, checkedMarkLine(2)), reply];
  assert.deepEqual([from(second, 10, Date.parse(T(8))), from(second, 10)], [reply.id, second[1]!.id]);
});

// ---- how far a change got
/** An answer with its change recorded up to a step. */
const DEC = answered(LABELS.change, 'dec_fix');
const fixed = (step: 'sent' | 'fixed' | 'matches' | 'differs', more: Partial<NonNullable<AlignQuestion['fix']>> = {}): Partial<AlignQuestion> =>
  ({ ...DEC, fix: { decision: 'dec_fix', step, at: T(30), worker: 'Fixer', ...(step === 'sent' ? {} : { fixedAt: T(20) }), ...(step === 'matches' || step === 'differs' ? { checker: 'Checker' } : {}), ...more } });
const NAMES = new Map([['Worker 1', 'Fixer'], ['Worker 2', 'Checker']]);
const factsIn = (branch: HEntry[], works = [work()], names: ReadonlyMap<string, string> = NAMES) => differencesOf(branch, works, oneNamed(names)).byWork.get('w1')!;
const fixIn = (...a: Parameters<typeof factsIn>) => factsIn(...a).questions[0]!.fix;

test('a change is told only for the answer the card has now, with the names that are one linked worker\'s', () => {
  const one = (q: Partial<AlignQuestion>, names?: ReadonlyMap<string, string>) => fixIn([card([question(1, q)], mark)], undefined, names);
  assert.deepEqual(one(fixed('sent')), { step: 'sent', at: T(30), worker: 'Fixer' });
  assert.deepEqual(one(fixed('matches')), { step: 'matches', at: T(30), fixedAt: T(20), worker: 'Fixer', checker: 'Checker' });
  // Another answer, none, or a dropped question: what was recorded for the earlier answer says nothing.
  assert.equal(one({ ...fixed('matches'), ...answered(LABELS.accept, 'dec_new') }), undefined);
  assert.equal(one({ ...fixed('matches'), decision: undefined }), undefined);
  assert.equal(one({ ...fixed('matches'), ...dropped }), undefined);
  const shown = (names: [string, string][], more = {}) => { const f = one(fixed('matches', more), new Map(names))!; return [f.worker, f.checker]; };
  assert.deepEqual(shown([['Worker 1', 'Fixer'], ['Worker 2', 'fixer']]), [undefined, undefined], 'two of one name');
  assert.deepEqual(shown([['Worker 1', 'Fixer-2']]), [undefined, undefined], 'nobody of that name');
  assert.deepEqual(shown([['Worker 1', 'Fixer']], { worker: ' fixer ', checker: 'ag_02' }), ['Fixer', undefined], 'as the chat calls the worker, never as the card has it');
});

test('whether the check\'s report was written after the fix: said to be before only where that is known', () => {
  const at = (m: number) => Date.parse(T(m)), P2 = [{ id: P, key: 'r' }], other = (m: number, rows = P2) => work({ key: 'w2', draft: 'later', written: at(m), last: true, rows });
  const said = (mine: Partial<DifferenceWork>, ...others: DifferenceWork[]) => fixIn([card([question(1, fixed('matches'))], mark)], [work(mine), ...others])!.report;
  assert.deepEqual([said({ written: at(20), last: true }), said({ written: at(25), last: true }), said({ written: at(19), last: true })], ['after', 'after', 'before']);
  assert.equal(said({}), undefined, 'no time known');
  // The kept time while the report there can't be read: enough for after, never for before.
  assert.deepEqual([said({ written: at(19), last: false }), said({ written: at(25), last: false })], [undefined, 'after']);
  // Fixed on another branch once this one was cleaned up: that work's own report, where it changes the promise.
  assert.deepEqual([said({ written: at(5), last: true }, other(25)), said({ written: at(5), last: true }, other(19)), said({ written: at(5), last: true }, other(25, [{ id: Q, key: 'r' }]))], ['after', 'before', 'before']);
  assert.equal(said({}, other(19)), undefined, 'another work\'s older report says nothing of this one');
  // The same moment written with another offset, and a time that is none.
  const offset = (fixedAt: string) => fixIn([card([question(1, fixed('fixed', { fixedAt }))], mark)], [work({ written: at(19), last: true })])!.report;
  assert.deepEqual([offset('2026-12-01T10:19:00.000+01:00'), offset('2026-12-01T10:20:00.000+01:00'), offset('soon')], ['after', 'before', undefined]);
});

test('one that still differs is taken over only by a live question on its promise asked after that was found', () => {
  const over = (...revisions: AlignQuestion[][]) => !!fixIn(revisions.map(questions => card(questions, mark)))!.over;
  const q1 = question(1, fixed('differs')), before = question(1, fixed('fixed')), q2 = question(2);
  assert.equal(over([before], [q1], [q1, q2]), true);
  assert.equal(over([before], [q1, q2]), true, 'asked in the very call that found it');
  assert.equal(over([before, q2], [q1, q2]), false, 'both were there from the start');
  assert.equal(over([before, q2], [q1, q2], [q1, question(2, fixed('sent'))]), false);
  assert.equal(over([before], [q1], [q1, question(2, { spec: Q })]), false, 'another promise');
  assert.equal(over([before], [q1], [q1, q2], [q1, question(2, dropped)]), false, 'dropped since');
  assert.equal(over([before], [q1], [q1, question(2, answered(LABELS.accept))]), true, 'answered is still live');
  // Found again to differ, after the second question was there: that one speaks for the earlier finding only.
  const again = question(1, fixed('differs', { at: T(40) }));
  assert.equal(over([before], [q1], [q1, q2], [question(1, fixed('fixed', { at: T(35) })), q2], [again, q2]), false);
  // A rewind to before it was asked takes that back.
  assert.equal(over([before], [q1]), false);
  assert.equal(fixIn([card([before], mark), card([question(1, fixed('matches')), q2], mark)])!.over, undefined);
});

test("a change under way keeps its promise's sentence, so another answer there isn't called not applied, nor is the change itself", () => {
  const at = join(root, 'changing');
  mkdirSync(join(at, '.sova/spec/drafts/views/spec'), { recursive: true });
  writeFileSync(join(at, '.sova/spec/drafts/views/spec/manifest.json'), JSON.stringify({ formatVersion: 1, claims: { [P]: { decisions: [{ id: 'dec_on' }] } } }));
  mkdirSync(join(at, '.sova/spec/drafts/views/spec/claims/app'), { recursive: true });
  writeFileSync(join(at, '.sova/spec/drafts/views/spec/claims/app/page.md'), 'The prose is there to be read.\n');
  const S = (what: string) => `It was agreed that ${what}; this is not settled yet.`, one = `PDF. ${S('it writes CSV')}`, two = `${one} ${S('it is signed')}`;
  const read = (after: string, ...questions: Partial<AlignQuestion>[]) => {
    const f = factsIn([card(questions.map((q, i) => question(i + 1, q)), mark)], [work({ root: at, rows: [{ id: P, key: 'r', after }] })]);
    return [f.questions.map(q => !!q.unsettled), f.notApplied ?? 0];
  };
  const accepted = () => answered(LABELS.accept), on = answered(LABELS.accept, 'dec_on');
  for (const step of ['sent', 'fixed', 'differs'] as const) {
    assert.deepEqual(read(one, fixed(step)), [[true], 0], step);
    assert.deepEqual(read(one, fixed(step), accepted()), [[true, false], 0], `${step}: the sentence is its own`);
    assert.deepEqual(read(two, fixed(step), accepted()), [[true, true], 1], `${step}: and the other has one too`);
    assert.deepEqual(read(two, {}, fixed(step), accepted()), [[true, true, false], 0], `${step}: after the open one`);
  }
  // Found to match: the sentence goes next, and what is still there is its own while the other's answer is on the record.
  assert.deepEqual(read(one, fixed('matches')), [[false], 0]);
  assert.deepEqual(read(one, fixed('matches'), on), [[false, false], 0]);
  assert.deepEqual(read(one, fixed('matches'), accepted()), [[false, true], 1], 'an answer nobody put on the record');
  assert.deepEqual(read(two, fixed('matches'), on), [[false, true], 1], 'two sentences are more than the one it can have left');
  // Taken over: the later question has the sentence, and the first has none.
  const branch = [card([question(1, fixed('fixed'))], mark), card([question(1, fixed('differs'))], mark), card([question(1, fixed('differs')), question(2), question(3, accepted())], mark)];
  const f = (after: string) => { const c = factsIn(branch, [work({ root: at, rows: [{ id: P, key: 'r', after }] })]); return [c.questions.map(q => !!q.unsettled), c.notApplied ?? 0]; };
  assert.deepEqual([f(one), f(two)], [[[false, true, false], 0], [[false, true, true], 1]]);
});

test('a step of a change is newer than the mark, as an answer is, until the branch is marked again', () => {
  const done = (m: number) => entry('tool-result', { tool: 'worktree', blocks: [], details: { mark: { action: 'done', branch: 'feat/x', commit: 'abcdef0', unchecked: checkedMarkLine(1) }, trees: [] } }, T(m));
  const since = (...branch: HEntry[]) => !!factsIn(branch, [work({ mark: doneMarks(branch)('/p', 'feat/x') })]).sinceMark;
  const all = [DEC, fixed('sent', { at: T(18) }), fixed('fixed', { at: T(20) }), fixed('matches')].map(q => card([question(1, q)], mark));
  for (const i of [1, 2, 3]) assert.deepEqual([since(...all.slice(0, i), done(25), all[i]!), since(...all.slice(0, i + 1), done(25))], [true, false], `step ${i}`);
  assert.equal(since(all[1]!, done(25), card([question(1, fixed('sent', { at: T(26) }))], mark)), true, 'the same step again');
});

// ---- Needs you
const stop = (more: Partial<StopWork> = {}): StopWork => ({ key: 'w1', group: 'g1', landed: false, promises: [P], lines: ['A1', 'A3'], ...more });
const worker = (...branch: HEntry[]): WorkerRecord => ({ worker: 'Worker 1', id: 'ag_01', branch });
const stopped = (own: HEntry[], workers: WorkerRecord[], works = [stop()], finishes: { worker: string; rowId: string; at?: string }[] = []) =>
  stoppedNeeds(own, workers, finishes, works, key, id => id === P ? 'Export' : undefined);
const HALT = 'Stopped: A3\n\nThe printer has no such mode.';

test('what an answer says it stopped on: only at its opening, an agreed line or a whole promise id', () => {
  const read: [string, string | undefined][] = [
    [HALT, 'A3'], ['Stopped: A12', 'A12'], [`Stopped: ${P}.`, P], ['\n**Stopped: A3**\n', 'A3'], ['`Stopped: A3`', 'A3'], ['Stopped: `A3`, A5', 'A3'],
    ['I Stopped: A3', undefined], ['Done.\nStopped: A3', undefined], ['Stopped: the build', undefined], ['Stopped: A3b', undefined], ['Stopped A3', undefined], ['Stopped: §app.page/Export', undefined], ['', undefined],
  ];
  for (const [text, on] of read) assert.equal(stoppedOn(text), on, text);
});

test('a worker stands stopped by its newest answer until the chat sends it anything', () => {
  const asked = [user('Build it', T(1)), says(HALT, T(2))];
  const [item] = stopped([], [worker(...asked)], undefined, [{ worker: 'Worker 1', rowId: 'early', at: T(1) }, { worker: 'Worker 2', rowId: 'other', at: T(3) }, { worker: 'Worker 1', rowId: 'here', at: T(3) }]);
  assert.deepEqual(item, { key: 'stopped/Worker 1/A3', kind: 'stopped', line: 'A3', work: 'w1', group: 'g1', worker: 'Worker 1', jump: { rowId: 'here' } });
  assert.equal(stopped([], [worker(...asked)])[0]!.jump, undefined, 'no finish message here, no button');
  const about = (text: string) => stopped([], [worker(user('x'), says(text))])[0]!;
  assert.deepEqual([about(`Stopped: ${P}`).id, about(`Stopped: ${P}`).title, about(`Stopped: ${P}`).line], [P, 'Export', undefined]);
  const count = (...more: HEntry[]) => stopped([], [worker(...asked, ...more)]).length;
  assert.equal(count(user('Use the other printer')), 0);
  assert.equal(count(user('Never mind'), says('Done.')), 0);
  assert.equal(count(user('Go on'), says(HALT)), 1, 'stopped again');
  assert.equal(count(user('[Team inbox: 1 new — team_inbox open <ids>]')), 1, 'a teammate is not the chat');
  const wake = '[schedule s1] Scheduled run fired (every 6h).\nReason: Look again';
  assert.ok(parseWakeNudge(wake));
  assert.equal(count(user(wake)), 1, 'nor is a wake-up');
  assert.equal(count(user(`Look at this:\n${wake}`)), 0, 'words that only quote one are the chat\'s');
  assert.equal(count(...calls('read', { path: 'x' })), 1, 'working on is no newer answer');
  assert.equal(stopped([], [worker(user('x'), says('Half done. Stopped: A3'))]).length, 0);
});

test('a stopped worker leaves when the work it is about has landed, and is no item without an agreed list', () => {
  const w = [worker(user('x'), says(HALT))];
  assert.deepEqual(stopped([], w, []), []);
  assert.deepEqual(stopped([], w, [stop({ landed: true })]), []);
  assert.deepEqual(stopped([], w, [stop({ landed: true }), stop({ key: 'w2', lines: ['A1'] })]), []);
  assert.equal(stopped([], w, [stop({ landed: true }), stop({ key: 'w2' })])[0]!.work, 'w2');
  const both = stopped([], w, [stop(), stop({ key: 'w2' })])[0]!;
  assert.deepEqual([both.work, both.line], [undefined, 'A3'], 'which work can\'t be told, so none is named');
  assert.equal(stopped([], w, [stop({ lines: ['A1'] })]).length, 1, 'a line no list has is still a question');
});

test("a stop from before a draft was made isn't about that draft", () => {
  const at = (m: number) => Date.parse(T(m)), alone = [worker(user('x', T(1)), says(HALT, T(20)))], asked = [question$(HALT, 'ag_02', T(20))];
  for (const [own, workers] of [[[], alone], [asked, []]] as [HEntry[], WorkerRecord[]][]) {
    const works = (...w: Partial<StopWork>[]) => stopped(own, workers, w.map((more, i) => stop({ key: `w${i}`, ...more }))).map(need => need.work ?? '-');
    assert.deepEqual(works({ made: at(10) }), ['w0']);
    assert.deepEqual(works({ made: at(20) }), ['w0'], 'in that very moment');
    assert.deepEqual(works({ made: at(30) }), []);
    assert.deepEqual(works({ made: at(10), landed: true }, { made: at(30) }), [], 'the one it was about has landed');
    assert.deepEqual(works({ made: at(10), landed: true }, { made: at(30), lines: ['A1'] }), []);
    assert.deepEqual(works({ made: at(10) }, { made: at(30) }), ['w0'], 'and it is about the other alone');
    assert.deepEqual(works({ made: at(10), landed: true }, {}), ['w1'], 'a time nobody knows rules nothing out');
  }
  for (const [own, workers] of [[[], [worker(user('x', T(1)), { ...says(HALT), at: undefined } as HEntry)]], [[{ ...question$(HALT), at: undefined } as HEntry], []]] as [HEntry[], WorkerRecord[]][]) {
    assert.equal(stopped(own, workers, [stop({ made: at(30) })]).length, 1, 'nor does a stop whose time nobody knows');
  }
});

const question$ = (body: string, id = 'ag_02', at?: string) => entry('note', { noteType: 'team-question', inMessage: false, display: true, content:
  `[Team question from coordinator (${id}), team_01 — export]\n${body}\n\nAnswer with agent_ops steer { id: "${id}", message: "<answer>" }; the member continues.` }, at);

test("a team's question stands until the chat answers that member, by either tool's name", () => {
  const q = question$(HALT);
  assert.deepEqual(stopped([q], []), [{ key: 'stopped/ag_02/A3', kind: 'stopped', line: 'A3', work: 'w1', group: 'g1', name: 'coordinator', jump: { rowId: q.id } }]);
  const left = (...more: HEntry[]) => stopped([q, ...more], []).length;
  const to = (id: string, isError = false) => calls('agent_ops', { op: 'steer', id, message: 'x' }, isError);
  assert.equal(left(...to('ag_02')), 0);
  assert.equal(left(...calls('agent_steer', { id: 'ag_02', message: 'x' })), 0);
  assert.equal(left(...to('ag_03')), 1, 'another worker');
  assert.equal(left(...to('ag_02', true)), 1, 'refused');
  assert.equal(left(...calls('agent_ops', { op: 'transcript', id: 'ag_02' })), 1, 'only looked at');
  assert.equal(stopped([...to('ag_02'), q], []).length, 1, 'sent before the question');
  assert.equal(left(...to('ag_02'), question$(HALT)), 1, 'asked again');
  assert.equal(left(question$('Which colour?')), 1, 'a question that opens another way answers nothing');
  assert.equal(left(question$(`Stopped: ${P}`)), 2);
  // Whoever took over its work can take the answer.
  const handed = state('subagents-team-event-v1', { version: 1, teamId: 'team_01', kind: 'handover', workerId: 'ag_02', role: 'coordinator', at: 5, detail: 'successor coordinator-2 (ag_07) on pi/x' });
  assert.deepEqual([left(handed), left(handed, ...to('ag_07'))], [1, 0]);
  // The user's own words to a member, which the chat's record keeps as its instruction.
  assert.equal(left(state('subagents-team-assignment-v1', { version: 1, teamId: 'team_01', workerId: 'ag_02', op: 'steer', steer: 'x' })), 0);
  // Typed into the member's own page: only its own record has it.
  const own = (...b: HEntry[]) => stopped([q], [{ ...worker(...b), id: 'ag_02' }]).length;
  assert.deepEqual([own(user('early', T(0))), own(user('[Team inbox: 1 new]', '2027-01-01T00:00:00.000Z')), own(user('A5 it is', '2027-01-01T00:00:00.000Z'))], [1, 1, 0]);
});

test("a member's own stop is its team's question, not a second item; another team's or a worker's alone is", () => {
  const member = (id: string, teamId?: string) => state('subagents-worker-manifest', { v: 1, kind: 'worker-manifest', workerId: id, backend: 'pi', at: 1, name: id, ...(teamId ? { team: { teamId, role: 'x' } } : {}) });
  const names = (team?: string, text = HALT) => stopped([member('ag_01', team), question$(HALT)], [worker(user('x'), says(text))]).map(i => i.name ?? i.worker);
  assert.deepEqual(names('team_01'), ['coordinator']);
  assert.deepEqual(names('team_02'), ['coordinator', 'Worker 1']);
  assert.deepEqual(names(), ['coordinator', 'Worker 1']);
  assert.deepEqual(names('team_01', 'Stopped: A1'), ['coordinator', 'Worker 1'], 'another line');
});

const manifest = (id: string, more: Extra = {}) => state('subagents-worker-manifest', { v: 1, kind: 'worker-manifest', workerId: id, backend: 'pi', at: 1, ...more });
const nameOf = (more: Extra, clean = (text: string) => scrub(text)) => workerNames([manifest('ag_01', more)], [worker()], clean).get('Worker 1');

test("a stopped worker goes by the name on the chat's record; none, an id or only something hidden leaves Worker N", () => {
  assert.equal(nameOf({ name: 'Crew builder' }), 'Crew builder');
  assert.equal(nameOf({ name: 'ag_01', team: { teamId: 'team_01', role: 'Checker-2' } }), 'Checker-2', 'a member: its role');
  assert.equal(nameOf({ name: 'x', team: { teamId: 'team_01', role: ' ' } }), 'x');
  for (const name of [undefined, '', '  ', 'ag_01', '…', '/home/zoe/app/x', '01a2b3c4-aaaa-7bbb-8ccc-0123456789ab', 'Worker 2', 'chat']) assert.equal(nameOf({ name }), undefined, name);
  assert.equal(nameOf({ name: 'Builds /home/zoe/app/x\nfor 01a2b3c4-aaaa-7bbb-8ccc-0123456789ab\u0000\t now' }), 'Builds [private] for [private] now');
  assert.equal(nameOf({ name: 'long '.repeat(100) })!.length, 80);
  assert.equal(workerNames([manifest('ag_01', { name: 'Crew builder' })], [{ ...worker(), id: undefined }], text => text).size, 0, 'no id on record: whose name it is can\'t be told');
  // A successor and the one it follows are two workers, each with its own name.
  const both = workerNames([manifest('ag_01', { name: 'Builder' }), manifest('ag_02', { name: 'Builder-2' }), manifest('ag_01', { status: 'ended' })], [worker(), { ...worker(), worker: 'Worker 2', id: 'ag_02' }], text => text);
  assert.deepEqual([...both], [['Worker 1', 'Builder'], ['Worker 2', 'Builder-2']]);
});

test('two workers of one name on the same thing keep Worker N, a role that asked stays; on different things both are named', () => {
  const need = (n: number, more: Partial<SpecNeed> = {}): SpecNeed => ({ key: `k${n}`, kind: 'stopped', line: 'A3', worker: `Worker ${n}`, ...more });
  const names = new Map([['Worker 1', 'Builder'], ['Worker 2', 'Builder'], ['Worker 3', 'Checker']]);
  const said = (needs: SpecNeed[], listed = true) => nameWorkers(needs, names, () => listed).map(n => n.name);
  assert.deepEqual(said([need(1), need(2), need(3)]), [undefined, undefined, 'Checker']);
  assert.deepEqual(said([need(1), need(2, { line: 'A1' })]), ['Builder', 'Builder']);
  assert.deepEqual(said([need(1), need(1, { key: 'k', line: 'A1' })]), ['Builder', 'Builder']);
  assert.deepEqual(said([need(9, { name: 'Builder', worker: undefined }), need(1)]), ['Builder', undefined]);
  assert.deepEqual(said([need(4)]), [undefined]);
  assert.deepEqual(said([need(1, { name: 'Coordinator' })]), ['Coordinator'], 'a name it came with stays');
  assert.deepEqual(said([need(1), need(1, { key: 'k', work: 'w2' })]), ['Builder', 'Builder'], 'one worker twice is no mix-up');
  // A review: only where its worker is shown, and only in work with a list.
  const review = { kind: 'stale' as const, line: undefined, id: P, title: 'Export' };
  assert.deepEqual([said([need(1, review)]), said([need(1, review)], false), said([need(1, { ...review, jump: { rowId: 'e1' } })])], [['Builder'], [undefined], [undefined]]);
  const item = need(1, { jump: { rowId: 'e1' } });
  assert.deepEqual(nameWorkers([item], names, () => true), [{ ...item, name: 'Builder' }], 'its key, place and worker stay');
});

test('waiting and nobody: whole texts, no button target, gone once marked done or landed', () => {
  const w = { key: 'w1', group: 'g1', landed: false, marked: false, needs: ['Which paper size?', 'Who signs?'], nobody: [{ id: Q, title: 'Print', row: 'r2', line: `- ${Q} — nobody: no Windows machine` }] };
  assert.deepEqual(workNeeds([w], key), [
    { key: 'waiting/w1', kind: 'waiting', text: 'Which paper size?\nWho signs?', work: 'w1', group: 'g1' },
    { key: `nobody/w1/${Q}`, kind: 'nobody', id: Q, title: 'Print', row: 'r2', text: `- ${Q} — nobody: no Windows machine`, work: 'w1', group: 'g1' },
  ]);
  assert.deepEqual(workNeeds([{ ...w, marked: true }, { ...w, landed: true }, { ...w, needs: [], nobody: [] }], key), []);
});

test('part 1 is as it was: a review and a question on one promise make one item', () => {
  const review = { id: P, title: 'Export', row: 'r1', group: 'g1', outcome: 'stale' as const };
  const needs = needsOf([review], openPromiseQuestions([card([question(1)], { title: 'Plan' })]), () => [], key, () => undefined);
  assert.deepEqual(needs.map(x => [x.kind, x.review, x.question]), [['question', 'stale', 'q1']]);
});
