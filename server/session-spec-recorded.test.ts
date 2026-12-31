// The Spec tab over a real record: a made-up project, the review as the review tool makes it, and what the page is sent.
// Each row state, each difference state and each step here comes from what was recorded, never from words or times.
import { dropScratchAgentDir, scratchAgentDir } from './testing/scratch-agent-dir';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { SessionSpecDetail, SessionSpecView, SpecDraftStatus, SpecPart, SpecWork } from '../shared/session-spec';
import type { AnswerItem, LedgerFact, LineBy } from '../shared/spec-ledger';
import { rowWords } from '../src/lib/session-spec';
import { liveSessionSpec, readSessionSpec } from './session-spec';
import { store } from './spec-work/works';
import { review } from './spec-work/tool';
import { differs, Hands, pid, Shop } from './spec-work/work.test.helper';

const shops: Shop[] = [];
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
const folder = join(scratchAgentDir, 'sessions/proj');
mkdirSync(folder, { recursive: true });
type Row = Record<string, unknown>;
export type Ok = Extract<SessionSpecView, { read: 'ok' }>;
let n = 0;
const TOTAL = pid('total'), TAX = pid('tax'), SHA = 'a'.repeat(40);
const T0 = Date.UTC(2027, 0, 1, 9);
const MODE: Row = { type: 'custom', customType: 'mode', data: { active: { version: 1, mode: 'normal', strict: false, minorModes: ['spec', 'align'] } } };
const say = (id: string, text = 'words'): Row => ({ id, type: 'message', message: { role: 'assistant', content: [{ type: 'text', text }] } });

/** A chat on one draft, whose record the review tool writes. */
function chat(names: string[], o: ConstructorParameters<typeof Shop>[1] = {}) {
  const s = new Shop(names, { draft: `prices-${++n}`, ...o }), id = `01a2b3c4-aaaa-7bbb-8ccc-${String(n).padStart(12, '0')}`;
  shops.push(s);
  const as = (who: ConstructorParameters<typeof Hands>[0]) => new Hands(who, review), entries: Row[] = [MODE], by: LineBy = { role: 'chat', session: id, chat: id, name: 'Chat' };
  const path = join(folder, `${id}.jsonl`);
  const it = {
    s, id, entries, path, on: { endReview: true },
    chat: as(s.chat(id)), ann: as({ ...s.seat(`${id}-ann`), chat: id, name: 'Ann' }), ben: as({ ...s.worker(`${id}-ben`), chat: id, name: 'Ben', worker: 'ag_2' }),
    /** A fact as the op of its kind saves it. */
    add: (fact: LedgerFact, who: LineBy = by) => store.locked([s.work], () => store.append(s.work, fact, who, { draft: s.draft, made: '2027-01-01T08:00:00.000Z' })),
    step: (find: string, step: AnswerItem['step'], more: Partial<AnswerItem> = {}, round = 1) => it.add({ kind: 'answer', items: [{ find, round, step, source: { from: 'reply', session: id }, ...more }] }),
    marks: (m: number, line?: string, action = 'done') => entries.push({ id: `mark${m}`, type: 'message', timestamp: new Date(T0 + m * 60000).toISOString(), message: { role: 'toolResult', toolCallId: `m${m}`, toolName: 'worktree', isError: false, content: [], details: { mark: { action, branch: 'feat/x', commit: SHA, ...(line ? { unchecked: line } : {}) }, trees: [{ path: s.root, branch: 'feat/x' }] } } }),
    lands: (pins: Record<string, string>, open: Record<string, string[]> = {}) => it.add({ kind: 'landed', root: s.root, run: 'mr_1', target: 'main', commit: SHA, landedAt: '2027-01-01T12:00:00Z', approvedAt: '2027-01-01T11:00:00Z', pins, open }, { role: 'server' }),
    deps: () => ({ ...liveSessionSpec, listSessions: async () => [], projects: () => [{ id: 'shop', root: s.root, name: 'Shop' }], titles: async () => new Map<string, string>(), endReview: () => it.on.endReview, merged: async () => undefined }) as typeof liveSessionSpec,
    write() {
      const lines = entries.map((e, i): Row => ({ id: `e${i}`, timestamp: new Date(T0 + i).toISOString(), ...e }));
      writeFileSync(path, [{ type: 'session', version: 3, id, cwd: s.root }, ...lines.map((l, i) => ({ ...l, parentId: i ? lines[i - 1]!.id : null }))].map(l => JSON.stringify(l)).join('\n') + '\n');
      return path;
    },
    async view(): Promise<Ok> { const v = await readSessionSpec(it.write(), it.deps()); assert.ok(v.read === 'ok'); return v; },
    async work(): Promise<SpecWork> { const works = (await it.view()).groups.flatMap(g => g.works ?? []); assert.equal(works.length, 1); return works[0]!; },
    async row(promise = TOTAL): Promise<SpecDraftStatus> { return (await it.view()).groups.flatMap(g => g.rows).find(r => r.id === promise)!.drafts[0]!; },
    async words(promise = TOTAL): Promise<string> { return rowWords((await it.view()).groups.flatMap(g => g.rows).find(r => r.id === promise)!); },
    async opened(promise = TOTAL): Promise<Extract<SessionSpecDetail, { read: 'ok' }>> {
      const row = (await it.view()).groups.flatMap(g => g.rows).find(r => r.id === promise)!, d = await readSessionSpec(path, it.deps(), row.key);
      assert.ok(d.read === 'ok');
      return d;
    },
    async part(part: 'differing' | 'review' | 'summary' | 'agreed', subject?: string): Promise<SpecPart> { return readSessionSpec(it.write(), it.deps(), { part, work: (await it.work()).key, ...(subject ? { subject } : {}) }); },
  };
  return it;
}
/** Planned and taken by one reviewer. */
async function begun(names = ['total', 'tax'], o: Parameters<typeof chat>[1] = {}) {
  const it = chat(names, o);
  await it.chat.call({ op: 'plan' });
  await it.ann.call({ op: 'take' });
  return it;
}

test('a review from its start to its end: owed, how far it is, and each promise as it was found', async () => {
  const it = chat(['total', 'tax']);
  const before = await it.work();
  assert.deepEqual([before.review?.state, before.review?.begun, before.review?.done, before.review?.of, await it.words()], ['owed', undefined, 0, 5, 'Needs checking'], 'nothing on record yet: 2 promises, 2 lines and the journey');
  await it.chat.call({ op: 'plan' });
  await it.ann.call({ op: 'take' });
  await it.ann.reviews(TOTAL);
  const mid = (await it.work()).review!;
  assert.deepEqual([mid.done, mid.of, mid.promises, mid.reviewer?.name, mid.journey.state], [1, 5, { matches: 1, differs: 0, unchecked: 0 }, 'Ann', 'never']);
  assert.deepEqual([await it.words(), await it.words(TAX)], ['Matches', 'Needs checking']);
  await it.ann.reviews(TAX, { result: 'differs', found: [differs()] });
  assert.equal(await it.words(TAX), 'Differs, 1 difference open', 'not put to the user, and no mark: it asks nothing');
  assert.equal((await it.view()).needs.length, 0);
  await it.ann.reviews('A1');
  await it.ann.reviews('A2', { result: 'unchecked', why: 'No server here' });
  await it.ann.all();
  const done = await it.work(), { review } = done;
  assert.deepEqual([review?.state, review?.done, review?.promises, review?.lines.open.map(l => [l.line, l.state]), review?.journey.state, done.was?.check], ['done', 5, { matches: 1, differs: 1, unchecked: 0 }, [['A2', 'unchecked']], 'matches', true]);
  const line = await it.part('review', review!.lines.open[0]!.key);
  assert.ok(line.read === 'ok' && line.part === 'review');
  assert.deepEqual(line.reviews.map(r => [r.verdict, r.why, r.reviewer, r.as]), [['unchecked', 'No server here', 'Ann', 'reviewer']]);
});

test('each out-of-date state of a row, by what changed', async () => {
  const it = await begun();
  await it.ann.reviews(TOTAL);
  await it.ann.reviews(TAX, { result: 'unchecked', why: 'No server' });
  assert.deepEqual([await it.words(), await it.words(TAX)], ['Matches', "Couldn't check"]);
  it.s.code('total', 2);
  assert.equal(await it.words(), 'Code changed since its check');
  it.s.says('total', 'The total is shown twice.');
  assert.equal(await it.words(), 'Words changed since its check', 'whether or not the code does too');
  const opened = await it.opened();
  assert.deepEqual(opened.reviews?.map(r => [r.verdict, r.words, r.tried?.[0]?.how]), [['matches', 'earlier', 'read']]);
});
test('a review nobody assigned says what it is and gives no state where the mark needs the review; with End review off it speaks', async () => {
  const it = await begun();
  await it.chat.report(await it.chat.begin(TOTAL, { draft: it.s.draft }));
  assert.equal(await it.words(), 'Needs checking');
  const [own] = (await it.opened()).reviews!;
  assert.deepEqual([own!.as, own!.counts, own!.reviewer], ['chat', false, undefined]);
  it.on.endReview = false;
  assert.equal(await it.words(), 'Matches');
});
test('a record that can\u2019t be read is said on the row and in the end check, with no count', async () => {
  const it = await begun();
  await it.ann.reviews(TOTAL);
  const path = (store as unknown as { file(w: string): string }).file(it.s.work);
  writeFileSync(path, `{"v":1,"work":"${it.s.work}","draft":"${it.s.draft}","at":"x"}\nnot a line\n{"seq":3}\n`);
  assert.equal(await it.words(), "Couldn't read its review");
  const { review } = await it.work();
  assert.deepEqual([review?.state, review?.done, review?.of, !!review?.unread], ['unreadable', 0, 0, true]);
});

test('a difference, step by step: what the row, the list, the steps and Needs you say', async () => {
  const it = await begun();
  const [find] = await it.ann.reviews(TOTAL, { result: 'differs', found: [differs()] }) as [string];
  await it.ann.all();
  const says = async () => { const v = await it.view(), w = v.groups[0]!.works![0]!, d = v.groups[0]!.rows.find(r => r.id === TOTAL)!.drafts[0]!; return [w.differing?.list[0]?.state, w.differing?.list[0]?.round, d.open?.far, w.steps && [w.steps.differences, w.steps.fixes], v.needs.length]; };
  assert.deepEqual(await says(), ['found', 1, 'found', undefined, 0]);
  it.marks(1);
  assert.deepEqual(await says(), ['found', 1, 'found', undefined, 1], 'marked, and never put to the user');
  await it.step(find, 'asked');
  assert.deepEqual(await says(), ['asked', 1, 'asked', [false, false], 0], 'put to the user: optional');
  await it.step(find, 'given', { choice: 'change', decision: 'dec_1', text: 'With numbers' });
  assert.deepEqual(await says(), ['waiting', 1, 'waiting', [false, false], 0]);
  await it.step(find, 'released', { decision: 'dec_1' });
  assert.deepEqual(await says(), ['to-change', 1, 'to-change', [true, false], 0]);
  await it.add({ kind: 'sent', items: [{ find, round: 1, to: `${it.id}-ben`, name: 'Ben' }] });
  assert.deepEqual([...await says(), (await it.row()).open?.worker], ['changing', 1, 'changing', [true, false], 0, 'Ben']);
  await it.add({ kind: 'result', root: it.s.root, items: [{ promise: TOTAL, said: 'met', fixes: { find, round: 1 } }] }, { role: 'worker', session: `${it.id}-ben`, chat: it.id, name: 'Ben' });
  assert.deepEqual(await says(), ['changed', 1, 'changed', [true, false], 0]);
  await it.chat.call({ op: 'again' });
  await it.ann.call({ op: 'take' });
  await it.ann.reviews(TOTAL, { result: 'differs', still: [find], why: 'Still words' });
  assert.deepEqual(await says(), ['still', 2, 'still', [false, false], 0], 'a second round, open again');
  const whole = await it.part('differing');
  assert.ok(whole.read === 'ok' && whole.part === 'differing');
  assert.deepEqual(whole.differences[0]!.rounds.map(r => [r.n, r.answer?.text, r.fixed?.worker, r.reviewed?.settled, r.reviewed?.found]), [[1, 'With numbers', 'Ben', false, 'Still words'], [2, undefined, undefined, undefined, undefined]]);
  assert.equal(whole.revision, (await it.view()).revision, 'one moment, one revision');
  await it.step(find, 'dropped', { why: 'Not worth it' }, 2);
  assert.deepEqual(await says(), ['dropped', 2, 'dropped', undefined, 1], 'its question dropped: it asks at once');
});
test('landed: the row by the version that landed, and what is open then is left open', async () => {
  const it = await begun();
  const [find] = await it.ann.reviews(TOTAL, { result: 'differs', found: [differs()] }) as [string];
  await it.step(find, 'asked');
  const { draftRows } = await import('./spec-draft-rows');
  const pins = Object.fromEntries(draftRows(it.s.root, it.s.draft).rows.map(r => [r.id, r.pin!]));
  await it.lands(pins, { [TOTAL]: [find] });
  assert.deepEqual([await it.words(), await it.words(TAX)], ['Landed, Left open', 'Landed']);
  assert.deepEqual((await it.work()).landed, { target: 'main', commit: 'aaaaaaa', at: '2027-01-01T12:00:00Z', approvedAt: '2027-01-01T11:00:00Z' });
  it.s.record('tax', { decisions: [{ id: 'dec_9', statement: 'x' }] });
  assert.equal((await it.row(TAX)).landing, 'unknown', 'only its record moved: that version never landed');
});
