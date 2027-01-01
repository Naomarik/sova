// The card of differences, the done mark, align off's reply and what needs the user, from a branch's neutral entries.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { after, test } from 'node:test';
import type { AlignDocument, AlignQuestion } from '../pi-config/extensions/mode/align.ts';
import type { HEntry } from '../shared/harness';
import type { SpecNeed } from '../shared/session-spec';
import { parseWakeNudge } from '../shared/wake';
import { toHEntry } from './harness/pi/reader';
import { alignCards, differenceCards, doneMarks as marksOf, placeJump } from './session-spec-differences';
import { nameWorkers, needsOf, openPromiseQuestions, questionNeeds, teamQuestions, workerNames, workNeeds, type WorkerRecord } from './session-spec-needs';
import { scrub } from './session-spec-work';
import { compareVersion } from './spec-comparison';
import { scratchRoot } from './test-scratch';

const root = scratchRoot('spec-differences-');
after(() => rmSync(root, { recursive: true, force: true }));
const T = (m: number) => new Date(Date.UTC(2026, 11, 1, 9, m)).toISOString();
const key = (...parts: string[]) => parts.join('/');
const doneMarks = (branch: HEntry[]) => (root: string, name: string | undefined) => marksOf(branch).newest(root, name)?.wire;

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
const asks = (branch: HEntry[]) => openPromiseQuestions(branch, differenceCards(branch)).map(q => `${q.card} ${q.question}`);

test('a marked card keeps its questions out of Needs you, whatever its title; the same card without the mark is asked there', () => {
  const plain = { title: 'How should export work?' };
  assert.deepEqual(asks([card([question(1), question(2)], { ...plain, ...mark })]), []);
  assert.deepEqual(asks([card([question(1), question(2)], plain)]), ['al_2 q1', 'al_2 q2']);
  // A card of differences never takes an ordinary one with it.
  assert.deepEqual(asks([card([question(1)], { id: 'al_1', title: 'Plan' }), card([question(1)], mark)]), ['al_1 q1']);
});

test('a card with no mark is an ordinary alignment, though its title, its promises and one checked draft all look like one', () => {
  for (const title of [TITLE, '1 place this work differs from what you agreed', 'Plan']) {
    const branch = [card([question(1), question(2, dropped)], { title })];
    assert.equal(differenceCards(branch).size, 0, title);
    assert.deepEqual(asks(branch), ['al_2 q1'], `${title}: what it still asks needs you`);
  }
});

test("a card's button carries the call of its newest revision, by which a turn that just ended knows it; a mark's and a reply's place have none", () => {
  const first = { ...card([question(1)], mark), callId: 'call_1' } as HEntry, second = { ...card([question(1), question(2)], mark), callId: 'call_2' } as HEntry;
  assert.deepEqual(alignCards([first, second]).map(placeJump), [{ jump: { rowId: second.id, callId: 'call_2' } }]);
  const asks = card([question(1)]), ask = { ...asks, callId: 'call_3' } as HEntry;
  assert.deepEqual([ask, asks].map(h => openPromiseQuestions([h]).map(q => [q.rowId, q.callId])), [[[ask.id, 'call_3']], [[asks.id, undefined]]]);
  const done = entry('tool-result', { tool: 'worktree', callId: 'call_4', blocks: [], isError: false, details: { mark: { action: 'done', branch: 'feat/x', commit: '3f2a9c1d5e', state: 'marked' }, trees: [] } }, T(9));
  assert.deepEqual(doneMarks([done])('/p/a', 'feat/x')?.jump, { rowId: done.id });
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
  // One that names its own folder is that one's alone, also where two worktrees have the branch's name.
  const two = [tree('/p/a'), tree('/q/a')], own = [done({ path: '/p/a' }, two)];
  assert.deepEqual([!!of(own), of(own, '/q/a'), marksOf(own).newest('/p/a', 'feat/x')!.covers, marksOf([done({ path: '/p/a', covers: ['views'] }, two)]).newest('/p/a', 'feat/x')!.covers], [true, undefined, undefined, ['views']]);
  for (const line of ['checked; 3 differences not settled', 'phones not looked at']) assert.equal(of([done({ unchecked: line })])!.note, line, 'the words are the chat’s own: no count is read from them');
});

const worker = (...branch: HEntry[]): WorkerRecord => ({ worker: 'Worker 1', id: 'ag_01', branch });
const manifest = (id: string, more: Extra = {}) => state('subagents-worker-manifest', { v: 1, kind: 'worker-manifest', workerId: id, backend: 'pi', at: 1, ...more });
const nameOf = (more: Extra, clean = (text: string) => scrub(text)) => workerNames([manifest('ag_01', more)], [worker()], clean).get('Worker 1');

test("a worker goes by the name on the chat's record; none, an id or only something hidden leaves Worker N", () => {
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

test('what the agreed list leaves to the user: whole, no button target, gone once marked done or landed', () => {
  const w = { key: 'w1', group: 'g1', over: false, needs: ['Which paper size?', 'Who signs?'] };
  assert.deepEqual(workNeeds([w], key), [{ key: 'waiting/w1', kind: 'waiting', text: 'Which paper size?\nWho signs?', work: 'w1', group: 'g1' }]);
  assert.deepEqual(workNeeds([{ ...w, over: true }, { ...w, needs: [] }], key), []);
});

test('a question on record is an item with its own place, a promise nobody can take has none; both by what was recorded', () => {
  const by = { role: 'worker' as const, session: 's1', chat: 'c', name: 'Ann', worker: 'ag_02' };
  const at = { work: 'w1', group: 'g1', key, row: (id: string) => ({ [P]: 'r1' })[id], titleOf: (id: string) => ({ [P]: 'Export' })[id], place: () => ({ rowId: 'e7' }) };
  assert.deepEqual(questionNeeds([{ id: '4.0', kind: 'stopped', line: 'A3', text: 'Which printer?', at: T(4), by }, { id: '5.0', kind: 'stopped', promise: P, text: 'Which size?', at: T(5), by }, { id: '6.0', kind: 'nobody', promise: Q, text: 'No printer', at: T(6), by }], at), [
    { key: 'asked/w1/4.0', kind: 'stopped', line: 'A3', text: 'Which printer?', work: 'w1', group: 'g1', name: 'Ann', jump: { rowId: 'e7' } },
    { key: 'asked/w1/5.0', kind: 'stopped', id: P, title: 'Export', row: 'r1', text: 'Which size?', work: 'w1', group: 'g1', name: 'Ann', jump: { rowId: 'e7' } },
    { key: 'asked/w1/6.0', kind: 'nobody', id: Q, text: 'No printer', work: 'w1', group: 'g1' }]);
  // One the chat links goes by its Worker N until every item is named: then two of one name are told apart, and a name of nothing but a path isn't one.
  const twins = ['s1', 's2'].map((session, i) => ({ id: `${i}.0`, kind: 'stopped' as const, line: 'A3', text: 'Which?', at: T(4), by: { ...by, session } }));
  const linked = questionNeeds(twins, { ...at, worker: b => `Worker ${b.session!.slice(1)}` });
  const named = (names: [string, string][]) => nameWorkers(linked, new Map(names), () => true).map(x => [x.worker, x.name]);
  assert.deepEqual(named([['Worker 1', 'Ann'], ['Worker 2', 'Ben']]), [['Worker 1', 'Ann'], ['Worker 2', 'Ben']]);
  assert.deepEqual(named([['Worker 1', 'Ann'], ['Worker 2', 'Ann']]), [['Worker 1', undefined], ['Worker 2', undefined]]);
  const note = entry('note', { noteType: 'team-question', content: '[Team question from coordinator (ag_02), team_01 \u2014 export]\nWhich printer?' }, T(5));
  assert.deepEqual(teamQuestions([user('hello'), note]), [{ worker: 'ag_02', rowId: note.id, at: T(5) }]);
});

test('a review and a question on one promise make one item', () => {
  const review = { id: P, title: 'Export', row: 'r1', group: 'g1', outcome: 'stale' as const };
  const needs = needsOf([review], openPromiseQuestions([card([question(1)], { title: 'Plan' })]), () => [], key, () => undefined);
  assert.deepEqual(needs.map(x => [x.kind, x.review, x.question]), [['question', 'stale', 'q1']]);
});
