// The card of differences, the done mark, align off's reply and what needs the user, from a branch's neutral entries.
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import type { AlignDocument, AlignQuestion } from '../pi-config/extensions/mode/align.ts';
import type { HEntry } from '../shared/harness';
import { checkedMarkLine } from '../shared/mark-line';
import type { SpecNeed } from '../shared/session-spec';
import { parseWakeNudge } from '../shared/wake';
import { toHEntry } from './harness/pi/reader';
import { differencesOf, differenceWords, doneMarks, replyAfter, type DifferenceWork } from './session-spec-differences';
import { nameWorkers, needsOf, openPromiseQuestions, stoppedNeeds, stoppedOn, workerNames, workNeeds, type StopWork, type WorkerRecord } from './session-spec-needs';
import { scrub } from './session-spec-work';
import { scratchRoot } from './test-scratch';

const root = scratchRoot('spec-differences-');
after(() => rmSync(root, { recursive: true, force: true }));
const T = (m: number) => new Date(Date.UTC(2026, 11, 1, 9, m)).toISOString();
const key = (...parts: string[]) => parts.join('/');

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

test("align off: the chat's first answer after the check's report, never what it said on the way to a tool", () => {
  const working = entry('assistant', { blocks: [{ type: 'text', text: 'The check has finished.' }, { type: 'toolCall', id: 'c', name: 'read', arguments: {} }] }, T(11));
  const reply = says('Three differences.', T(12));
  assert.deepEqual(replyAfter([says('Building.', T(9)), user('go', T(10)), working, reply, says('Later.', T(13))], T(10)), { rowId: reply.id });
  assert.equal(replyAfter([says('Building.', T(9)), working, says('', T(12)), says('Cut', T(12), { stop: 'aborted' })], T(10)), undefined);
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
