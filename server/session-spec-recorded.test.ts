// The Spec tab over a real record: a made-up project, the review as the review tool makes it, and what the page is sent.
// Each row state, each difference state and each step here comes from what was recorded, never from words or times.
import { dropScratchAgentDir, scratchAgentDir } from './testing/scratch-agent-dir';
import assert from 'node:assert/strict';
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import type { SessionSpecDetail, SessionSpecView, SpecDraftStatus, SpecPart, SpecWork } from '../shared/session-spec';
import type { AlignDocument } from '../pi-config/extensions/mode/align.ts';
import { agreedStateFile, workerKeyOf } from '../pi-config/extensions/mode/agreed-watch.ts';
import type { AnswerItem, LedgerFact, LineBy } from '../shared/spec-ledger';
import { needLine, needReporter, needTitle, rowWords } from '../src/lib/session-spec';
import { markLines } from '../src/lib/ready-mark';
import { checkLines, differencePlace, landingOf, newerWork, signOffWords, workView } from '../src/lib/spec-work';
import { markAnswerText } from './ready-to-land';
import { liveSessionSpec, readSessionSpec } from './session-spec';
import { ReviewedCode } from './session-spec-code';
import { completeMark, prepareMark, saveSnapshot, undoMark } from './spec-work';
import { store } from './spec-work/works';
import { review } from './spec-work/tool';
import { wordsOnly } from './spec-comparison';
import { SPEC_HISTORY } from './harness/state-kinds';
import { differs, Hands, pid, Shop } from './spec-work/work.test.helper';

const shops: Shop[] = [];
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
const folder = join(scratchAgentDir, 'sessions/proj');
mkdirSync(folder, { recursive: true });
type Row = Record<string, unknown>;
export type Ok = Extract<SessionSpecView, { read: 'ok' }>;
let n = 0;
const TOTAL = pid('total'), TAX = pid('tax'), SHA = 'a'.repeat(40);
// The record's own lines get the real time, so the rest is told from when this file starts: what a job records comes before its landing's approval, and a draft of the same name after that landing.
const T0 = Date.now(), hours = (n: number) => new Date(T0 + n * 3_600_000).toISOString();
const APPROVED = hours(2), LANDED = hours(3), LATER = hours(4);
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
    marks: (m: number, line?: string, action = 'done', more: object = {}) => entries.push({ id: `mark${m}`, type: 'message', timestamp: new Date(T0 + m * 60000).toISOString(), message: { role: 'toolResult', toolCallId: `m${m}`, toolName: 'worktree', isError: false, content: [], details: { mark: { action, branch: 'feat/x', commit: SHA, ...(line ? { unchecked: line } : {}), ...more }, trees: [{ path: s.root, branch: 'feat/x' }] } } }),
    lands: (pins: Record<string, string>, open: Record<string, string[]> = {}) => it.add({ kind: 'landed', root: s.root, run: 'mr_1', target: 'main', commit: SHA, landedAt: LANDED, approvedAt: APPROVED, pins, open }, { role: 'server' }),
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
  assert.deepEqual([review?.state, review?.done, review?.promises, review?.lines.open.map(l => [l.line, l.state]), review?.journey.state, done.was?.check], ['done', 5, { matches: 1, differs: 1, unchecked: 0, lines: 1 }, [['A2', 'unchecked']], 'matches', true]);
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
  assert.deepEqual((await it.work()).landed, { target: 'main', commit: 'aaaaaaa', at: LANDED, approvedAt: APPROVED });
  it.s.record('tax', { decisions: [{ id: 'dec_9', statement: 'x' }] });
  assert.equal((await it.row(TAX)).landing, 'unknown', 'only its record moved: that version never landed');
});
test('landed, then other work changes its code: no row, opened or not, and nothing of its end check asks for a review again; taken up again in its own draft it does', async () => {
  const it = await begun(), { draftRows } = await import('./spec-draft-rows');
  await it.ann.all();
  await it.lands(Object.fromEntries(draftRows(it.s.root, it.s.draft).rows.map(r => [r.id, r.pin!])));
  const says = async () => { const { review } = await it.work(), { landing, review: row } = (await it.opened()).drafts[0]!; return [await it.words(), landing, row, review?.state, review?.done, review?.again]; };
  const landed = ['Landed', 'landed', 'matches', 'done', 5, 0];
  assert.deepEqual(await says(), landed);
  it.s.code('total', 2);
  assert.deepEqual(await says(), landed, 'later work on its code');
  it.s.says('total', 'The total is shown twice.');
  const [words, landing, row, , done, again] = await says();
  assert.deepEqual([words, landing, row, done, again], ['Words changed since its check', 'unknown', 'words', 3, 2], 'this work itself went on: the promise and the journey');
});
test('landed, the end check rests just as long as the done mark asks for nothing, and shows what landed: its list, its counts and its results, never an old result beside what is there now', async () => {
  const { draftRows } = await import('./spec-draft-rows'), { draftNeed } = await import('./spec-review-needed');
  const says = async (it: Awaited<ReturnType<typeof begun>>) => { const { review } = await it.work(); return [review?.done, review?.of, review?.again, review?.journey.state]; };
  const LANDED = [5, 5, 0, 'matches'];
  for (const [what, later, want] of [
    ['one of two agreed lines struck', it => { const at = join(it.s.dir, 'agreed.md'); writeFileSync(at, readFileSync(at, 'utf8').replace(/- (A2\..*)/, '- ~~$1~~')); }, LANDED],
    ['a promise put back', it => it.s.says('tax', it.s.words.get('tax')!.was), LANDED],
    ['other work on its code', it => it.s.code('total', 2), LANDED],
    ['a promise reviewed again', async it => { it.s.code('total', 2); await it.chat.call({ op: 'again' }); await it.ann.call({ op: 'take' }); await it.ann.reviews(TOTAL); }, LANDED],
    ['a decision alone', it => it.s.record('total', { decisions: [{ id: 'dec_1' }] }), [5, 5, 0, 'matches']],
    ['a decision, and its code changed', it => { it.s.record('total', { decisions: [{ id: 'dec_1' }] }); it.s.code('total', 2); }, [3, 5, 2, 'again']],
    ['a promise reworded', it => it.s.says('total', 'The total is shown twice.'), [3, 5, 2, 'again']],
  ] as [string, (it: Awaited<ReturnType<typeof begun>>) => unknown, unknown[]][]) {
    const it = await begun();
    await it.ann.all();
    await it.lands(Object.fromEntries(draftRows(it.s.root, it.s.draft).rows.map(r => [r.id, r.pin!])));
    assert.deepEqual(await says(it), LANDED, what);
    await later(it);
    assert.deepEqual(await says(it), want, what);
    // The mark, status and the end check say one thing.
    const asks = await draftNeed(it.s.root, it.s.draft), { review } = await it.work(), status = (await it.chat.call({ op: 'status' })).split('\n\n');
    assert.equal(/waits for no review/.test(status.at(-1)!), !asks, what);
    for (const said of [status.join(), await it.chat.call({ op: 'plan' })]) assert.equal(/call spec_review with op "again" first/i.test(said), !!want[2], `${what}: a reviewer gets nothing of it before that, and while it rests nobody is sent to ask`);
    assert.ok(status.some(l => l.startsWith(`Reviewed: ${review!.done} of ${review!.of} `)), what);
    if (!asks) assert.deepEqual([review!.state, review!.lines.done, review!.lines.of, review!.promises.matches], ['done', 2, 2, 2], what);
    if (what === 'a promise put back') assert.deepEqual((await it.view()).groups.flatMap(g => g.rows).filter(r => r.id === TAX), [], 'the draft changes it no more, so no row of it says an old result');
  }
  const it = await begun(), pins = Object.fromEntries(draftRows(it.s.root, it.s.draft).rows.map(r => [r.id, r.pin!]));
  await it.ann.all();
  it.s.code('total', 2);
  await it.add({ kind: 'landed', root: '/another/folder', run: 'mr_9', target: 'main', commit: SHA, pins, open: {} }, { role: 'server' });
  assert.deepEqual([await says(it), await it.words(), (await it.work()).landed], [[3, 5, 2, 'again'], 'Code changed since its check', undefined]);
});
test('an agreed line added after the done mark, as an accepted answer adds one, and landed with it: it is owed its review while the draft is there, and once that is gone the end check has the mark\u2019s counts and asks for nothing; with no mark standing it says how far it had got', async () => {
  const { draftRows } = await import('./spec-draft-rows');
  for (const how of ['marked', 'no mark', 'mark ended'] as const) {
    const it = await begun(), list = join(it.s.dir, 'agreed.md'), says = async () => { const { review: r } = await it.work(); return [r!.state, r!.done, r!.of, r!.again, r!.promises.matches, r!.journey.state, [r!.lines.done, r!.lines.of], r!.lines.open.map(l => [l.line, l.state])]; };
    await it.ann.all();
    if (how !== 'no mark') {
      const got = await prepareMark({ root: it.s.root, branch: 'feat/prices', commit: SHA, by: it.s.chat(it.id), drafts: [it.s.draft] });
      assert.ok('id' in got, JSON.stringify(got));
      await completeMark(got.id);
      if (how === 'mark ended') await undoMark(got.id, 'new-commit');
    }
    writeFileSync(list, `${readFileSync(list, 'utf8')}\n- A9. You accepted (cccc3333): "as built".\n`);
    await saveSnapshot(it.s.chat(it.id), 'turn-end');
    const owed = [4, 6, 1, 2, 'again', [2, 3], [['A9', 'never']]];
    assert.deepEqual((await says()).slice(1), owed, how);
    await it.lands(Object.fromEntries(draftRows(it.s.root, it.s.draft).rows.map(r => [r.id, r.pin!])));
    assert.deepEqual((await says()).slice(1), how === 'no mark' ? LEFT : owed, `${how}, landed`);
    it.s.removes();
    assert.deepEqual(await says(), how === 'marked' ? ['done', 5, 5, 0, 2, 'matches', [2, 3], [['A9', 'never']]] : ['running', ...LEFT], `${how}, and its draft gone`);
  }
});
const LEFT = [4, 6, 0, 2, 'again', [2, 3], [['A9', 'never']]];
test('marked again after its landing, once what an accepted answer added was reviewed: from then on the end check and status are as of that mark; a mark taken back, and one that new work ended, are not used', async () => {
  const { draftRows } = await import('./spec-draft-rows');
  for (const then of ['it stands', 'it is taken back', 'new work ended it', 'the folder is another\u2019s'] as const) {
    const it = await begun(), list = join(it.s.dir, 'agreed.md'), words = async () => { const { review: r } = await it.work(); return [r!.done, r!.of, r!.again, r!.promises.matches, r!.journey.state, [r!.lines.done, r!.lines.of], r!.lines.open.map(l => [l.line, l.state])]; };
    const says = async () => { const got = await words(), status = await it.chat.call({ op: 'status' }); assert.match(status, new RegExp(`^Reviewed: ${got[0]} of ${got[1]} `, 'm'), then); return got; };
    const lands = (root = it.s.root) => it.add({ kind: 'landed', root, run: 'mr_1', target: 'main', commit: SHA, pins: Object.fromEntries(draftRows(it.s.root, it.s.draft).rows.map(r => [r.id, r.pin!])), open: {} }, { role: 'server' });
    const mark = async () => {
      const got = await prepareMark({ root: it.s.root, branch: 'feat/prices', commit: SHA, by: it.s.chat(it.id), drafts: [it.s.draft] });
      assert.ok('id' in got, JSON.stringify(got));
      await completeMark(got.id);
      return got.id;
    };
    const adds = (n: number) => writeFileSync(list, `${readFileSync(list, 'utf8')}\n- A${n}. You accepted (cccc3333): "as built, ${n}".\n`);
    await it.ann.all();
    await mark();
    adds(3);
    await saveSnapshot(it.s.chat(it.id), 'turn-end');
    await lands();
    assert.deepEqual(await says(), [4, 6, 1, 2, 'again', [2, 3], [['A3', 'never']]], 'landed with a line nobody reviewed');
    await it.chat.call({ op: 'again' });
    await it.ann.all();
    const WHOLE = [6, 6, 0, 2, 'matches', [3, 3], []];
    assert.deepEqual(await says(), WHOLE, 'reviewed');
    const id = await mark();
    assert.deepEqual(await says(), WHOLE, `${then}: marked again`);
    it.s.code('total', 9);
    assert.deepEqual(await says(), WHOLE, `${then}: other work on its code`);
    if (then === 'it is taken back') await undoMark(id, 'taken-back');
    if (then === 'new work ended it') await undoMark(id, 'new-commit');
    if (then === 'the folder is another\u2019s') await lands('/another/folder');
    const AS_LANDED = [4, 6, 0, 2, 'again', [2, 3], [['A3', 'never']]], stands = then === 'it stands' || then.startsWith('the folder');
    if (stands) {
      // A line added after the newest mark is owed while the draft is there, and isn't what was marked.
      adds(4);
      await saveSnapshot(it.s.chat(it.id), 'turn-end');
      assert.deepEqual((await says())[6], [['A4', 'never']], `${then}: a line added after the mark`);
    }
    it.s.removes();
    const LATE = [4, 6, 0, 2, 'again', [3, 3], []];
    assert.deepEqual(await words(), stands ? WHOLE : LATE, `${then}: opened again, its draft gone`);
    it.s.drop();
    assert.deepEqual(await words(), stands ? WHOLE : LATE, `${then}: and its folder`);
  }
});
test('marked again and landed again after that: the end check stays whole, also with the draft and then the worktree gone', async () => {
  const { draftRows } = await import('./spec-draft-rows');
  const it = await begun(), list = join(it.s.dir, 'agreed.md'), says = async () => { const { review: r } = await it.work(); return [r!.done, r!.of, r!.again, r!.journey.state, [r!.lines.done, r!.lines.of]]; }, lands = () => it.lands(Object.fromEntries(draftRows(it.s.root, it.s.draft).rows.map(r => [r.id, r.pin!])));
  const mark = async () => { const got = await prepareMark({ root: it.s.root, branch: 'feat/prices', commit: SHA, by: it.s.chat(it.id), drafts: [it.s.draft] }); assert.ok('id' in got, JSON.stringify(got)); await completeMark(got.id); };
  await it.ann.all(); await mark();
  writeFileSync(list, `${readFileSync(list, 'utf8')}\n- A3. You accepted (cccc3333): "as built".\n`);
  await saveSnapshot(it.s.chat(it.id), 'turn-end');
  await lands();
  it.s.says('total', 'The total is shown in blue.');
  await it.chat.call({ op: 'again' });
  await it.ann.all();
  await mark();
  for (const [when, go] of [['marked again', () => {}], ['landed again', lands], ['its draft gone', () => it.s.removes()], ['its worktree gone', () => it.s.drop()]] as const) { await go(); assert.deepEqual(await says(), [6, 6, 0, 'matches', [3, 3]], when); }
});
test('a line added after the mark, landed, then reviewed with no new mark: with the draft gone it shows that result, and the head keeps the counts it landed with; only a line with no review of its words reads as not reviewed', async () => {
  const { draftRows } = await import('./spec-draft-rows');
  for (const how of ['matches', 'differs', 'reworded since', 'never'] as const) {
    const it = await begun(), list = join(it.s.dir, 'agreed.md'), says = async () => { const { review: r } = await it.work(); return [r!.state, r!.done, r!.of, r!.again, r!.journey.state, [r!.lines.done, r!.lines.of], r!.lines.open.map(l => [l.line, l.state])]; };
    const adds = (text: string) => writeFileSync(list, `${readFileSync(list, 'utf8').split('\n- A3.')[0]!.trimEnd()}\n- A3. You accepted (cccc3333): "${text}".\n`);
    await it.ann.all();
    const got = await prepareMark({ root: it.s.root, branch: 'feat/prices', commit: SHA, by: it.s.chat(it.id), drafts: [it.s.draft] });
    assert.ok('id' in got, JSON.stringify(got));
    await completeMark(got.id);
    if (how === 'reworded since') {
      // Reviewed as it read first, and landed as it reads now.
      adds('as first built');
      await it.chat.call({ op: 'plan' }); await it.ann.all();
    }
    adds('as built');
    await saveSnapshot(it.s.chat(it.id), 'turn-end');
    await it.lands(Object.fromEntries(draftRows(it.s.root, it.s.draft).rows.map(r => [r.id, r.pin!])));
    if (how === 'matches' || how === 'differs') {
      await it.chat.call({ op: 'again' });
      await it.ann.call({ op: 'take' });
      await it.ann.reviews('A3', how === 'differs' ? { result: 'differs', found: [differs()] } : {});
      await it.ann.all();
      assert.deepEqual((await says()).slice(1), [6, 6, 0, 'matches', [3, 3], how === 'differs' ? [['A3', 'differs']] : []], `${how}: with the draft there`);
    }
    it.s.removes();
    assert.deepEqual(await says(), ['done', 5, 5, 0, 'matches', ...(how === 'matches' ? [[3, 3], []] : how === 'differs' ? [[3, 3], [['A3', 'differs']]] : [[2, 3], [['A3', how === 'never' ? 'never' : 'again']]])], how);
    if (how === 'differs') { const part = await it.part('review', (await it.work()).review!.lines.open[0]!.key); assert.ok(part.read === 'ok' && part.part === 'review'); assert.deepEqual(part.reviews.map(r => [r.verdict, r.words]), [['differs', 'now']], 'and its review opens'); }
  }
});
test('struck or put back after the landing and marked again: the end check is of what was marked, never an old result beside what is there', async () => {
  const { draftRows } = await import('./spec-draft-rows');
  for (const how of ['struck', 'put back'] as const) {
    const it = await begun(), list = join(it.s.dir, 'agreed.md'), says = async () => { const { review: r } = await it.work(); return [r!.done, r!.of, r!.again, r!.promises.matches, r!.journey.state, [r!.lines.done, r!.lines.of]]; };
    await it.ann.all();
    await it.lands(Object.fromEntries(draftRows(it.s.root, it.s.draft).rows.map(r => [r.id, r.pin!])));
    if (how === 'struck') writeFileSync(list, readFileSync(list, 'utf8').replace(/- (A2\..*)/, '- ~~$1~~')); else it.s.says('tax', it.s.words.get('tax')!.was);
    assert.deepEqual(await says(), [5, 5, 0, 2, 'matches', [2, 2]], `${how}: it rests as it landed`);
    // Something to review brings the work on: then it is marked as it is.
    writeFileSync(list, `${readFileSync(list, 'utf8')}\n- A3. You said (cccc3333): "more".\n`);
    it.s.record('total', { decisions: [{ id: 'dec_1' }] });
    await it.chat.call({ op: 'again' });
    await it.ann.all();
    const got = await prepareMark({ root: it.s.root, branch: 'feat/prices', commit: SHA, by: it.s.chat(it.id), drafts: [it.s.draft] });
    assert.ok('id' in got, JSON.stringify(got));
    const now = await says();
    await completeMark(got.id);
    await it.lands(Object.fromEntries(draftRows(it.s.root, it.s.draft).rows.map(r => [r.id, r.pin!])));
    assert.deepEqual([now, await says()], how === 'struck' ? [[5, 5, 0, 2, 'matches', [2, 2]], [5, 5, 0, 2, 'matches', [2, 2]]] : [[5, 5, 0, 1, 'matches', [3, 3]], [5, 5, 0, 1, 'matches', [3, 3]]], how);
  }
});
test('landed before any review was divided, and reviewed afterwards: while it rests the end check and status name no count, no bar and nothing to review again, and the reviews can be opened; divided before, it keeps the counts it landed with', async () => {
  const { draftRows } = await import('./spec-draft-rows');
  for (const before of [false, true]) {
    const it = chat(['total', 'tax']), { s } = it, lands = () => it.lands(Object.fromEntries(draftRows(s.root, s.draft).rows.map(r => [r.id, r.pin!])));
    cpSync(join(s.dir, 'spec'), join(s.dir, 'first-wording'), { recursive: true });
    const list = join(s.dir, 'agreed.md');
    writeFileSync(list, readFileSync(list, 'utf8').replace(/in chat \S+\./, `in chat ${it.id}.`));
    await it.chat.call({ op: 'intent', id: TOTAL, reason: 'why' });
    const says = async () => {
      const { groups: [group] } = await it.view(), work = group!.works![0]!, view = workView(work, group!.rows, { group: group!, endReview: 'on', landing: landingOf(group!, []) }), check = view.sections.find(x => x.key === 'check');
      return { head: check && [check.meta, check.bar], lines: work.review ? checkLines(work.review).filter(l => l.key !== 'reviewer').map(l => [l.text, !!l.subject]) : [], sentence: view.sentence, status: await it.chat.call({ op: 'status' }) };
    };
    if (before) { await it.chat.call({ op: 'plan' }); await it.ann.call({ op: 'take' }); await it.ann.reviews(TOTAL); await lands(); }
    else {
      await lands();
      assert.equal((await says()).head, undefined, 'nothing of a review is on record');
      await it.chat.call({ op: 'plan' });
      assert.deepEqual((await says()).head, ['', undefined], 'divided since');
      await it.ann.call({ op: 'take' }); await it.ann.reviews('A1', { result: 'differs', found: [differs()] }); await it.ann.all();
    }
    for (const moved of [false, true]) {
      if (moved) s.code('total', 9);
      const { head, lines, sentence, status } = await says(), name = `${before ? 'divided before' : 'divided since'}, ${moved ? 'its code changed by other work' : 'nothing moved'}`;
      assert.match(sentence, /^Landed\. The promises are official\./, name);
      assert.match(status, /The done mark waits for no review of this work now\.$/, name);
      assert.doesNotMatch(status, /To review again/, name);
      if (before) { assert.deepEqual(head, ['1 of 5 reviewed', undefined], name); assert.match(status, /^Reviewed: 1 of 5 /m, name); continue; }
      assert.deepEqual(head, ['', undefined], name);
      assert.deepEqual(lines, [['A1: Differs', true], ['The whole journey: Matches', true]], name);
      assert.doesNotMatch(status, /\d+ of \d+|\d+ match|Reviewed:/, name);
      assert.match(status, /What its review had come to when it landed isn't on record, so there is no count\./, name);
      assert.deepEqual((await it.opened()).reviews?.map(r => r.verdict), ['matches'], `${name}: a promise's reviews open from its row`);
    }
  }
});
test('landed, the folder caught up with the target and the draft refreshed: it changes nothing any more and reads Landed as before, also once it is gone; one really put back reads Reverted, and going on in it asks for what is new alone', async () => {
  const { draftRows } = await import('./spec-draft-rows');
  const landed = async () => {
    const it = chat(['total', 'tax']), { s } = it;
    cpSync(join(s.dir, 'spec'), join(s.dir, 'first-wording'), { recursive: true });
    await it.chat.call({ op: 'plan' }); await it.ann.call({ op: 'take' }); await it.ann.all();
    await it.lands(Object.fromEntries(draftRows(s.root, s.draft).rows.map(r => [r.id, r.pin!])));
    /** As `refresh` leaves it: what is official in the folder is what the draft begins from. */
    const refreshed = () => { for (const w of s.words.values()) Object.assign(w, { was: w.now, recWas: w.rec }); s.writes(); s.json(); };
    return { it, s, refreshed };
  };
  const says = async (it: ReturnType<typeof chat>) => {
    const { groups: [group] } = await it.view(), work = group!.works![0]!, rows = Object.fromEntries(group!.rows.map(r => [r.id, [r.drafts[0]!.change, rowWords(r)]]));
    return { rows, sentence: workView(work, group!.rows, { group: group!, endReview: 'on', landing: landingOf(group!, []) }).sentence, check: [work.review?.state, work.review?.again, work.review?.promises.matches] };
  };
  const { it, s, refreshed } = await landed(), before = await says(it);
  assert.deepEqual(before, { rows: { [TAX]: ['rewritten', 'Landed'], [TOTAL]: ['rewritten', 'Landed'] }, sentence: 'Landed. The promises are official.', check: ['done', 0, 2] });
  refreshed();
  assert.deepEqual(draftRows(s.root, s.draft).rows, [], 'the draft itself changes nothing');
  assert.deepEqual(await says(it), before);
  await saveSnapshot(s.chat(it.id), 'turn-end');
  const status = async (w: ReturnType<typeof chat>) => (await w.chat.call({ op: 'status' })).split('\n\n').at(-1)!;
  assert.match(await status(it), /^The done mark waits for no review/, 'the journey included');
  const opened = await it.opened();
  assert.deepEqual([opened.drafts[0]!.review, opened.reviews?.map(r => [r.verdict, r.words])], ['matches', [['matches', 'now']]], 'opened it keeps its review');
  // Its open list, a decision and a label on the official record are no other version of it.
  const file = join(s.root, '.sova/spec/claims/shop/total.json'), rec = JSON.parse(readFileSync(file, 'utf8')) as Record<string, object>;
  writeFileSync(file, JSON.stringify({ [TOTAL]: { ...rec[TOTAL], authority: 'accepted', openFindings: ['find_00000000-0000-4000-8000-000000000001'], decisions: [{ id: 'dec_7', statement: 'x' }] } }));
  assert.deepEqual(await says(it), before);
  s.code('total', 9);
  assert.deepEqual(await says(it), before, 'nor is other work on its code');
  s.removes();
  assert.deepEqual((await says(it)).rows, before.rows, 'the draft gone');

  // Put back in both: what the draft says and what the project has is what there was before.
  const back = await landed(), total = back.s.words.get('total')!;
  total.now = total.was;
  back.refreshed();
  const put = await says(back.it);
  assert.deepEqual([put.rows[TOTAL], put.rows[TAX]], [['reverted', 'Already current'], ['rewritten', 'Landed']]);
  // In the draft alone, whatever the folder has.
  const alone = await landed();
  alone.s.says('total', alone.s.words.get('total')!.was);
  assert.deepEqual((await says(alone.it)).rows[TOTAL], ['reverted', 'Already current']);

  // A real change after the refresh asks for what it touches and for the journey; a line struck or a promise put back for nothing.
  const line = (w: Awaited<ReturnType<typeof landed>>, of: (text: string) => string) => { const at = join(w.s.dir, 'agreed.md'); writeFileSync(at, of(readFileSync(at, 'utf8'))); };
  for (const [what, change, want] of [
    ['reworded', w => w.s.says('total', 'The total is shown twice.'), [TOTAL, 'journey']],
    ['a line struck', w => line(w, text => text.replace(/- (A2\..*)/, '- ~~$1~~')), null],
    ['a line added', w => line(w, text => `${text}- A3. You said (cccc3333): "it is quick".\n`), ['A3', 'journey']],
    ['put back', w => { const x = w.s.words.get('total')!; x.now = x.was = 'The total is shown.'; w.refreshed(); }, null],
    ['a new promise', w => w.s.adds('fee', 'The fee is shown.'), [pid('fee'), 'journey']],
  ] as [string, (w: Awaited<ReturnType<typeof landed>>) => void, string[] | null][]) {
    const on = await landed();
    on.refreshed();
    change(on);
    const { check, rows } = await says(on.it);
    assert.deepEqual([check[0] === 'done', rows[TAX]![1]], [!want, 'Landed'], what);
    if (!want) { assert.deepEqual([check, /waits for no review/.test(await status(on.it))], [before.check, true], `${what}: what landed stands, and nothing is asked for`); continue; }
    assert.doesNotMatch(await status(on.it), /^Every review/, what);
    await on.it.chat.call({ op: 'again' });
    assert.deepEqual((await on.it.ann.all()).flat(), want, what);
    assert.deepEqual([(await on.it.work()).review?.state, /^Every review the done mark needs is there/.test(await status(on.it))], ['done', true], `${what}: and then it is whole again`);
  }
});
test('the version the record kept is what a landing has to name, also in the queue\u2019s own history once the draft is gone: its words alone don\u2019t do', async () => {
  const it = await begun(), { draftRows } = await import('./spec-draft-rows'), pins = new Set(draftRows(it.s.root, it.s.draft).rows.map(r => r.pin));
  it.s.removes();
  const live = it.deps, by = (is: (pin?: string, words?: string) => boolean) => { it.deps = () => ({ ...live(), landings: () => async (_: string, __: string, e: { pin?: string }, words?: string) => (is(e.pin, words) ? 'landed' : 'unknown') }) as never; };
  by((_, words) => !!words);
  assert.equal((await it.row()).landing, 'unknown');
  by(pin => pins.has(pin));
  assert.deepEqual([(await it.row()).landing, (await it.row()).landedWords], ['landed', undefined]);
});

// ---------------------------------------------------------------- builders' results and questions
const ben = (it: ReturnType<typeof chat>, name = 'Ben'): LineBy => ({ role: 'worker', session: `${it.id}-${name.toLowerCase()}`, chat: it.id, name, worker: name === 'Ben' ? 'ag_2' : 'ag_3' });
const result = (it: ReturnType<typeof chat>, items: Extract<LedgerFact, { kind: 'result' }>['items'], who = ben(it)) => it.add({ kind: 'result', root: it.s.root, items }, who);
test('a part never counts as the whole promise, whatever a report says of it, and one that says otherwise stands in the way', async () => {
  const it = await begun();
  const handed = agreedStateFile(scratchAgentDir, workerKeyOf(it.id, 'ag_2'));
  mkdirSync(dirname(handed), { recursive: true });
  writeFileSync(handed, JSON.stringify({ v: 1, roots: [it.s.root], worker: { name: 'Ben', writes: true }, drafts: { [it.s.draft]: { promises: {}, report: join(it.s.dir, 'reports/ben.md') } } }));
  it.entries.push({ type: 'custom', customType: 'subagents-worker-manifest', data: { v: 1, kind: 'worker-manifest', workerId: 'ag_2', backend: 'pi', at: 1, name: 'Ben', status: 'waiting' } });
  it.s.put(`${it.s.dir}/reports/ben.md`, `# Report: Ben\n\n## ${TOTAL} \u2014 Total\n- **Met**: Yes. Only my part.\n`);
  const says = async () => { const w = await it.work(), { results } = await it.row(); return [results?.map(r => `${r.name} ${r.said}${r.part ? ` (${r.part})` : ''}`), w.results && [w.results.whole, w.results.any, w.results.of], w.team?.map(t => [t.name, !!t.report, t.promises, t.met])]; };
  assert.deepEqual(await says(), [undefined, [0, 0, 2], [['Ben', true, 1, undefined]]], 'a report with no recorded result says nothing of having met it');
  await result(it, [{ promise: TOTAL, said: 'met', part: 'only the button' }]);
  await result(it, [{ promise: TOTAL, said: 'met', part: 'the rest' }], ben(it, 'Cleo'));
  assert.deepEqual(await says(), [['Ben met (only the button)', 'Cleo met (the rest)'], [0, 1, 2], [['Ben', true, 1, 0], ['Cleo', false, 1, 0]]]);
  await result(it, [{ promise: TOTAL, said: 'met' }]);
  assert.deepEqual((await says())[1], [1, 1, 2]);
  await result(it, [{ promise: TOTAL, said: 'not-met', part: 'the rest' }], ben(it, 'Cleo'));
  assert.deepEqual((await says())[1], [0, 1, 2]);
});
test('a worker\u2019s question stays until that very question is answered or withdrawn: not a steer, a mark, a landing or another result ends it', async () => {
  const it = await begun();
  const asks = async () => (await it.view()).needs.map(n => [n.kind, n.name, n.line ?? n.id, n.text]);
  const stopped = await result(it, [{ said: 'stopped', line: 'A1', question: 'Which paper?' }]);
  const other = await result(it, [{ said: 'stopped', line: 'A1', question: 'Which ink?' }], ben(it, 'Cleo'));
  await it.add({ kind: 'nobody', root: it.s.root, promise: TAX, why: 'Nobody has a printer' });
  const all = [['stopped', 'Ben', 'A1', 'Which paper?'], ['stopped', 'Cleo', 'A1', 'Which ink?'], ['nobody', undefined, TAX, 'Nobody has a printer']];
  assert.deepEqual(await asks(), all);
  assert.equal((await it.row(TAX)).nobody, true);
  it.entries.push({ type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id: 's1', name: 'agent_steer', arguments: { id: 'ag_2', message: 'carry on with A2' } }] } }, { type: 'message', message: { role: 'toolResult', toolCallId: 's1', toolName: 'agent_steer', content: [] } });
  await result(it, [{ promise: TAX, said: 'met' }]);
  it.marks(1);
  await it.lands({});
  assert.deepEqual(await asks(), all, 'none of these is an answer');
  await it.add({ kind: 'ask-end', ask: `${stopped.seq}.0`, how: 'answered' });
  assert.deepEqual(await asks(), all.slice(1));
  await it.add({ kind: 'ask-end', ask: `${other.seq}.0`, how: 'withdrawn' });
  assert.deepEqual(await asks(), all.slice(2));
});

// ---------------------------------------------------------------- the card, and the reply with cards off
const card = (it: ReturnType<typeof chat>, questions: Row[], more: Row = {}, rev = 1): Row => ({ type: 'message', message: { role: 'toolResult', toolCallId: `card${rev}`, toolName: 'align', isError: false, content: [], details: { v: 1, changes: [], line: '', doc: {
  id: 'al_1', title: 'Places', summary: 's', findings: [], approach: [], rejected: [], phase: 'open', next: { f: 0, a: 0, x: 0, q: questions.length }, rev, createdAt: '2027-01-01T09:00:00Z', updatedAt: '2027-01-01T09:00:00Z', differences: { draft: it.s.draft, work: it.s.work },
  questions: questions.map((q, i) => ({ id: `q${i + 1}`, topic: `Topic ${i + 1}`, ask: 'Keep it?', spec: TOTAL, options: [{ label: 'Keep', tradeoff: 'x' }, { label: 'Change', tradeoff: 'y' }], recommendation: { choice: 'Keep', why: 'z' }, ...q })), ...more } satisfies Row as unknown as AlignDocument } } });
test('a question belongs to the difference it names, and another one on the same promise asks for itself', async () => {
  const it = await begun(), stale = { ...differs({ kind: 'stale' }), built: 'It is shown twice' };
  const [one, two] = await it.ann.reviews(TOTAL, { result: 'differs', found: [differs(), stale] }) as [string, string];
  it.entries.push(card(it, [{ finding: one }]));
  await it.step(one, 'asked', { source: { from: 'card', session: it.id, card: 'al_1', made: '2027-01-01T09:00:00Z', rev: 1, q: 'q1' } });
  const v = await it.view(), list = v.groups[0]!.works![0]!.differing!;
  assert.deepEqual([list.cards.map(c => c.card), list.list.map(d => [d.q, d.state, d.put])], [['al_1'], [['q1', 'asked', true], [undefined, 'found', undefined]]]);
  assert.deepEqual([v.needs.map(n => [n.kind, n.both]), (await it.row()).open], [[['stale', undefined]], { n: 2, asks: true, far: 'found' }]);
  // The card moves on by itself: the revision says that the two answers are of two moments.
  const before = await it.part('differing');
  it.entries.push(card(it, [{ finding: one, topic: 'Another topic' }], {}, 2));
  const after = await it.view();
  assert.ok(before.read === 'ok' && before.revision && after.revision && before.revision !== after.revision);
});
test('with cards off each difference and how it ended is listed the same, and its button goes to the reply that showed it, once there is one', async () => {
  const it = await begun();
  const [find] = await it.ann.reviews(TOTAL, { result: 'differs', found: [differs()] }) as [string], asked = await it.step(find, 'asked');
  const seen = async () => { const w = await it.work(); return [w.differing!.cards.length, w.differing!.list.map(d => [d.state, d.put]), w.differing!.jump?.rowId, w.steps?.differences]; };
  assert.deepEqual(await seen(), [0, [['asked', true]], undefined, false], 'its reply not written yet: no button');
  it.entries.push(say('r1', '1. The total.'));
  await it.add({ kind: 'reply', of: asked.seq, session: it.id, entry: 'r1' }, { role: 'server' });
  it.marks(1);
  it.entries.push(say('r2', 'Anything else?'));
  assert.deepEqual(await seen(), [0, [['asked', true]], 'r1', false], 'a later reply moves nothing');
  await it.step(find, 'given', { choice: 'accept', decision: 'dec_1', text: 'Fine, as it is' });
  await it.step(find, 'released', { decision: 'dec_1' });
  assert.deepEqual(await seen(), [0, [['accepted', true]], 'r1', false], 'accepted, and not on the promise\u2019s record: whatever the words of the answer');
  it.s.record('total', { decisions: [{ id: 'dec_1', statement: 'Fine, as it is' }] });
  assert.deepEqual(await seen(), [0, [['settled-accepted', true]], 'r1', true]);
  assert.equal((await it.row()).open, undefined);
});

test('one chat with work in two projects, both on a promise of the same id: a review in the one says nothing of a fix in the other', async () => {
  const it = await begun(), other = new Shop(['total', 'tax'], { draft: 'till' });
  shops.push(other);
  const [find] = await it.ann.reviews(TOTAL, { result: 'differs', found: [differs()] }) as [string];
  await it.step(find, 'asked');
  await it.step(find, 'given', { choice: 'change', decision: 'dec_1', text: 'With numbers' });
  await it.step(find, 'released', { decision: 'dec_1' });
  await result(it, [{ promise: TOTAL, said: 'met', fixes: { find, round: 1 } }]);
  await new Hands(other.chat(it.id), review).call({ op: 'plan' });
  const dora = new Hands({ ...other.seat(`${it.id}-dora`), chat: it.id, name: 'Dora' }, review);
  await dora.call({ op: 'take' });
  await dora.reviews(TOTAL);
  it.marks(1);
  it.entries.push({ type: 'custom', customType: 'worktrees', data: { version: 1, trees: [it.s.root, other.root].map((path, i) => ({ path, branch: `feat/${i}`, base: SHA, status: 'active', session: it.id, how: 'created', at: 1 })) } });
  const { groups } = await it.view(), works = groups.flatMap(g => g.works ?? []);
  assert.deepEqual(works.map(w => [w.draft, w.differing?.list.map(d => d.state), w.steps?.fixes]).sort(), [[it.s.draft, ['changed'], false], ['till', undefined, undefined]].sort());
  assert.deepEqual(groups.map(g => g.rows.find(r => r.id === TOTAL)!.drafts[0]!.review), ['differs', 'matches']);
});

/** One difference through 2 rounds: a change that still differs, then accepted; and one never answered. As its card or its reply has it. */
async function twoRounds(it: ReturnType<typeof chat>, cards: boolean) {
  const [one, two] = [...await it.ann.reviews(TOTAL, { result: 'differs', found: [differs()] }), ...await it.ann.reviews(TAX, { result: 'differs', found: [differs()] })] as [string, string];
  await it.ann.all();
  const source = (rev: number): AnswerItem['source'] => cards ? { from: 'card', session: it.id, card: 'al_1', made: '2027-01-01T09:00:00Z', rev, q: 'q1' } : { from: 'reply', session: it.id };
  const shown = await it.add({ kind: 'answer', items: [one, two].map(find => ({ find, round: 1, step: 'asked' as const, source: source(1) })) });
  if (cards) it.entries.push(card(it, [{ finding: one }, { finding: two, spec: TAX }]));
  else { it.entries.push(say('r1', '1. The total. 2. The tax.')); await it.add({ kind: 'reply', of: shown.seq, session: it.id, entry: 'r1' }, { role: 'server' }); }
  it.marks(1);
  const answer = async (round: number, choice: 'accept' | 'change', text: string) => { for (const step of ['given', 'released'] as const) await it.step(one, step, { source: source(2), decision: `dec_${round}`, ...(step === 'given' ? { choice, text } : {}) }, round); };
  await answer(1, 'change', 'With numbers');
  await it.add({ kind: 'sent', items: [{ find: one, round: 1, to: `${it.id}-ben`, name: 'Ben' }] });
  await result(it, [{ promise: TOTAL, said: 'met', fixes: { find: one, round: 1 } }]);
  await it.chat.call({ op: 'again' });
  await it.ann.call({ op: 'take' });
  await it.ann.reviews(TOTAL, { result: 'differs', still: [one], why: 'Still words' });
  await it.ann.all();
  await it.step(one, 'asked', { source: source(3) }, 2);
  await answer(2, 'accept', 'Then as it is');
  it.s.record('total', { decisions: [{ id: 'dec_2', statement: 'Words are fine' }] });
  await saveSnapshot(it.chat.who, 'turn-end');
  return [one, two] as const;
}
/** What the tab says of a work's differences: the entries, their rounds, both counts' states and the two steps. */
async function differencesIn(it: ReturnType<typeof chat>) {
  const w = await it.work(), whole = await it.part('differing');
  assert.ok(whole.read === 'ok' && whole.part === 'differing');
  return { list: w.differing!.list.map(({ key: _, q: __, ...d }) => ({ ...d, row: !!d.row })), steps: w.steps, needs: (await it.view()).needs.length, jump: w.differing!.jump?.rowId,
    rounds: whole.differences.map(d => [d.agreed, d.built, d.why, d.rounds.map(r => [r.n, r.answer?.text, r.answer?.choice, r.answer?.released, r.fixed?.worker, r.reviewed?.settled, r.reviewed?.found])]) };
}
test('with cards off the tab says the same as with them on: each difference, every round, how it ended and both steps, also reopened with no worktree', async () => {
  const seen = [];
  for (const cards of [true, false]) {
    const it = await begun();
    await twoRounds(it, cards);
    const there = await differencesIn(it);
    it.s.removes();
    assert.deepEqual(await differencesIn(it), there, `cards ${cards}: reopened, the draft gone`);
    const { jump, ...said } = there;
    seen.push(said);
    assert.ok(jump && (cards ? jump !== 'r1' : jump === 'r1'), 'to the card, or to the reply that showed them');
  }
  assert.deepEqual(seen[1], seen[0]);
  assert.deepEqual([seen[0]!.list.map(d => [d.id, d.state, d.round, d.put]), seen[0]!.steps, seen[0]!.needs], [[[TOTAL, 'settled-accepted', 2, true], [TAX, 'asked', 1, true]], { differences: false, fixes: false, first: true }, 0]);
  assert.deepEqual(seen[0]!.rounds, [['Numbers too.', 'Words only.', 'Nobody built it.', [[1, 'With numbers', 'change', true, 'Ben', false, 'Still words'], [2, 'Then as it is', 'accept', true, undefined, undefined, undefined]]],
    ['Numbers too.', 'Words only.', 'Nobody built it.', [[1, undefined, undefined, undefined, undefined, undefined, undefined]]]]);
});

test('a difference found by mistake: last in the list with who said so and why, open nowhere, asked of nobody, and no step for it, on a card or not', async () => {
  for (const cards of [true, false]) {
    const it = await begun(), dora = new Hands({ ...it.s.seat(`${it.id}-dora`), chat: it.id, name: 'Dora' }, review);
    const [find] = await it.ann.reviews(TOTAL, { result: 'differs', found: [differs()] }) as [string], [other] = await it.ann.reviews(TAX, { result: 'differs', found: [differs()] }) as [string];
    await it.ann.all();
    if (cards) { it.entries.push(card(it, [{ finding: find }])); await it.step(find, 'asked'); }
    await it.chat.call({ op: 'second_look', difference: find });
    await dora.call({ op: 'take' });
    await dora.report(await dora.begin(TOTAL), { mistaken: [{ difference: find, why: 'The numbers are in the footer' }] });
    it.marks(1);
    const v = await it.view(), w = v.groups[0]!.works![0]!, part = await it.part('differing');
    assert.ok(part.read === 'ok' && part.part === 'differing');
    assert.deepEqual(w.differing!.list.map(d => [d.id, d.state]), [[TAX, 'found'], [TOTAL, 'settled-mistake']], `cards ${cards}: last, though it is on the card`);
    const { at: _, ...said } = part.differences.at(-1)!.rounds[0]!.reviewed!;
    assert.deepEqual(said, { reviewer: 'Dora', settled: true, mistaken: true, why: 'The numbers are in the footer' });
    assert.deepEqual([w.steps, (await it.row()).open, await it.words(), v.needs.map(n => n.id)], [undefined, undefined, 'Matches', [TAX]], other);
  }
});

// ---------------------------------------------------------------- once the draft is gone, and a name used again
test('a reopened chat whose draft went lists the same promises, differences and steps from the record alone', async () => {
  const it = await begun();
  const [find] = await it.ann.reviews(TOTAL, { result: 'differs', found: [differs()] }) as [string];
  await it.ann.all();
  await it.step(find, 'asked');
  await it.step(find, 'given', { choice: 'change', decision: 'dec_1', text: 'With numbers' });
  it.marks(1, 'phones not looked at');
  await result(it, [{ promise: TOTAL, said: 'met' }, { promise: TAX, said: 'met', part: 'the label' }]);
  const facts = async () => { const v = await it.view(), g = v.groups[0]!, w = g.works![0]!; return { rows: g.rows.map(r => [r.id, r.title, r.drafts[0]!.change]), list: w.differing!.list.map(d => [d.state, d.round]), steps: w.steps, check: [w.was?.check, w.review?.state, w.review?.promises], note: g.mark?.note, results: [w.results, w.team, g.rows.map(r => r.drafts[0]!.results)], agreed: w.agreed.state === 'ok' && w.agreed.lines }; };
  const before = await facts();
  assert.deepEqual(before.results.slice(0, 2), [{ of: 2, any: 2, whole: 1 }, [{ name: 'Ben', promises: 2, met: 1 }]]);
  it.s.removes();
  assert.deepEqual(await facts(), before);
  assert.equal((await it.work()).source, 'kept');
  const list = await it.part('agreed');
  assert.ok(list.read === 'ok' && list.part === 'agreed');
  assert.deepEqual(list.blocks.flatMap(b => b.kind === 'line' ? [b.id] : []), ['A1', 'A2']);
});

test('with the draft gone the end check says of each agreed line and the journey what it said before, and which wording was read', async () => {
  const it = await begun();
  await it.ann.reviews(TOTAL);
  await it.ann.reviews(TAX);
  await it.ann.reviews('A1', { result: 'differs', found: [differs()] });
  await it.ann.reviews('A2', { result: 'unchecked', why: 'No server here' });
  await it.ann.all();
  it.marks(1);
  const says = async () => {
    const { review } = await it.work(), signed = await Promise.all([review!.lines.open[0]!.key, review!.journey.key!].map(k => it.part('review', k)));
    return [review!.state, review!.lines, review!.journey, signed.map(p => p.read === 'ok' && p.part === 'review' && p.reviews.map(r => [r.verdict, r.words]))];
  };
  const before = await says();
  assert.deepEqual([(before[1] as { done: number }).done, before[3]], [2, [[['differs', 'now']], [['matches', 'now']]]]);
  it.s.removes();
  assert.deepEqual(await says(), before);
});
test('a row whose worktree is gone says that it was reviewed, and one nobody reviewed for the mark says nothing of it', async () => {
  const it = await begun(), state = async (promise: string) => { const { review, reviewed } = await it.row(promise); return [review, reviewed]; };
  await it.ann.reviews(TOTAL);
  await it.chat.report(await it.chat.begin(TAX, { draft: it.s.draft }));
  await saveSnapshot(it.chat.who, 'turn-end');
  assert.deepEqual([await state(TOTAL), await state(TAX)], [['matches', undefined], ['never', undefined]]);
  rmSync(it.s.root, { recursive: true });
  const gone = [await state(TOTAL), await state(TAX)];
  assert.deepEqual(gone.map(x => x[1]), [true, undefined], JSON.stringify(gone));
});

test('the agreed list alone gone or emptied: the end check says what it said, marked or not, and a promise reworded since is still seen', async () => {
  const it = await begun(), list = join(it.s.dir, 'agreed.md'), text = readFileSync(list, 'utf8');
  await it.ann.reviews(TOTAL);
  await it.ann.reviews('A1');
  const says = async () => { const w = await it.work(); return [w.review, await it.words(), await it.words(TAX), w.agreed.state === 'ok' && w.agreed.lines, (await it.view()).needs.length]; };
  await saveSnapshot(it.chat.who, 'turn-end');
  for (const marked of [false, true]) {
    if (marked) { await it.ann.reviews(TAX); await it.ann.reviews('A2'); await it.ann.all(); it.marks(1); }
    const before = await says(), { done, of } = before[0] as { done: number; of: number };
    assert.deepEqual([done, of], [marked ? 5 : 2, 5]);
    for (const gone of [() => rmSync(list), () => writeFileSync(list, '')]) {
      gone();
      assert.ok((await it.work()).keptAt, 'the list shown is the kept one');
      assert.deepEqual(await says(), before, `marked ${marked}`);
      writeFileSync(list, text);
    }
  }
  rmSync(list);
  it.s.says('tax', 'The tax is not shown.');
  assert.deepEqual([(await it.work()).review?.again, await it.words(TAX)], [2, 'Words changed since its check'], 'the promise and the journey');
});

/** The draft's folder gone, and another draft made there under its name: a work of its own. */
function madeAgain(it: ReturnType<typeof chat>, made: string) {
  it.s.removes();
  const next = new Shop(['total', 'tax'], { draft: it.s.draft, work: `wk_again${n}` });
  shops.push(next);
  for (const [n, w] of next.words) { it.s.words.set(n, { ...w, now: `The ${n} is shown in colour.` }); }
  it.s.writes();
  it.s.list(['in colour']);
  it.s.put(`${it.s.dir}/first-wording/manifest.json`, '{}');
  const file = `${it.s.dir}/draft.json`;
  it.s.json();
  it.s.put(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), work: next.work, createdAt: made }));
  return next.work;
}
test('a follow-up that reuses the name: the first work keeps its own two steps and how its differences ended, and the follow-up has none until it has its own', async () => {
  const it = await begun(), first = it.s.work;
  const [find] = await it.ann.reviews(TOTAL, { result: 'differs', found: [differs()] }) as [string];
  await it.ann.all();
  it.entries.push(card(it, [{ finding: find }]));
  await it.step(find, 'asked');
  await it.step(find, 'given', { choice: 'change', decision: 'dec_1', text: 'With numbers' });
  await it.step(find, 'released', { decision: 'dec_1' });
  await result(it, [{ promise: TOTAL, said: 'met', fixes: { find, round: 1 } }]);
  await it.chat.call({ op: 'again' });
  await it.ann.call({ op: 'take' });
  await it.ann.reviews(TOTAL, { settled: [find] });
  await it.ann.all();
  it.marks(1);
  await it.lands({});
  const before = await it.work();
  assert.deepEqual([before.steps, before.differing!.list.map(d => d.state)], [{ differences: true, fixes: true, first: true }, ['settled-changed']]);
  const work = madeAgain(it, LATER);
  assert.notEqual(work, first);
  await it.chat.call({ op: 'plan' });
  for (const there of [true, false]) {
    const now = await it.work(), [old] = now.earlier!;
    assert.deepEqual([now.steps, now.differing, now.landed, now.source], [undefined, undefined, undefined, there ? 'files' : 'kept'], 'the follow-up\u2019s own');
    assert.deepEqual([old!.steps, old!.differing!.list.map(d => d.state), old!.landed?.commit, old!.was.check, old!.mark?.commit, old!.review?.promises], [before.steps, ['settled-changed'], 'aaaaaaa', true, 'aaaaaaa', { matches: 2, differs: 0, unchecked: 0, settled: true }]);
    assert.equal(differencePlace(old!.differing!.list[0]!, () => undefined), 'total', 'its promise by the title it had, whether or not the follow-up changes it');
    const part = await readSessionSpec(it.path, it.deps(), { part: 'differing', work: old!.key });
    assert.ok(part.read === 'ok' && part.part === 'differing');
    assert.deepEqual([part.differences[0]!.topic, part.differences[0]!.rounds.map(r => [r.answer?.text, r.fixed?.worker, r.reviewed?.settled])], ['Topic 1', [['With numbers', 'Ben', true]]]);
    if (there) it.s.removes();
  }
});
test('a follow-up of the same name with differences of its own: neither work has the other\u2019s, cards on or off, and the first one asks for nothing', async () => {
  for (const cards of [true, false]) {
    const it = await begun();
    await twoRounds(it, cards);
    await saveSnapshot(it.s.chat(it.id), 'turn-end');
    await it.lands(Object.fromEntries((await import('./spec-draft-rows')).draftRows(it.s.root, it.s.draft).rows.map(r => [r.id, r.pin!])));
    const was = await it.work(), first = await differencesIn(it);
    assert.deepEqual(was.differing!.list.map(d => d.state), ['settled-accepted', 'left']);
    // From here on what the chat records is the second work's, whose reviewer is another.
    (it.s as unknown as { work_: string }).work_ = madeAgain(it, LATER);
    const dora = new Hands({ ...it.s.seat(`${it.id}-dora`), chat: it.id, name: 'Dora' }, review);
    await it.chat.call({ op: 'plan' });
    await dora.call({ op: 'take' });
    const [own] = await dora.reviews(TAX, { result: 'differs', found: [differs()] }) as [string];
    await it.step(own, 'asked', { source: { from: 'reply', session: it.id } });
    for (const there of [true, false]) {
      const now = await it.work(), [before] = now.earlier!, name = `cards ${cards}, ${there ? 'there' : 'gone'}`;
      assert.deepEqual([now.differing!.list.map(d => [d.id, d.state, d.round]), now.steps], [[[TAX, 'asked', 1]], { differences: false, fixes: false, first: false }], name);
      const { row: _, ...entry } = before!.differing!.list[0]!, { row: __, ...had } = was.differing!.list[0]!;
      assert.deepEqual([entry, before!.steps, before!.differing!.jump, before!.differing!.cards.length], [{ ...had, title: 'total' }, was.steps, was.differing!.jump, cards ? 1 : 0], name);
      const part = await readSessionSpec(it.path, it.deps(), { part: 'differing', work: before!.key });
      assert.ok(part.read === 'ok' && part.part === 'differing');
      assert.deepEqual(part.differences.map(d => d.rounds.map(r => r.answer?.text)), first.rounds.map(r => (r[3] as unknown[][]).map(x => x[1])), name);
      assert.equal((await it.view()).needs.length, 0, name);
      if (there) it.s.removes();
    }
  }
});

test('a draft.json gone, emptied, cut short or unreadable: the block says so and claims nothing, and what is on record of work made there has a line of its own, as it was', async () => {
  const it = chat(['total', 'tax']), file = join(it.s.dir, 'draft.json'), list = join(it.s.dir, 'agreed.md');
  // As a chat writes it: its list names it.
  const names = () => writeFileSync(list, readFileSync(list, 'utf8').replace(/in chat \S+\./, `in chat ${it.id}.`));
  names();
  await it.chat.call({ op: 'plan' });
  await it.ann.call({ op: 'take' });
  await it.ann.reviews(TOTAL);
  await it.ann.all();
  await result(it, [{ promise: TOTAL, said: 'met' }, { promise: TAX, said: 'met' }]);
  await saveSnapshot(it.chat.who, 'turn-end');
  it.marks(1);
  const own = async () => { const { source, lost, was, review, results, landed, steps, made, earlierMark } = await it.work(); return { source, lost, was, review, results, landed, steps, made, earlierMark }; };
  const before = await it.work(), had = readFileSync(file, 'utf8'), first = readFileSync(list, 'utf8'), NOTHING = { source: 'files', lost: true, was: undefined, review: undefined, results: undefined, landed: undefined, steps: undefined, made: undefined, earlierMark: true };
  assert.deepEqual([before.lost, before.review?.state, before.review?.done, before.was?.check, before.earlier], [undefined, 'done', 5, true, undefined]);
  const losses = { gone: () => rmSync(file), emptied: () => writeFileSync(file, ''), 'cut short': () => writeFileSync(file, had.slice(0, 40)), unreadable: () => chmodSync(file, 0) };
  for (const [what, lose] of Object.entries(losses)) {
    lose();
    try {
      assert.deepEqual(await own(), NOTHING, what);
      const [old, ...more] = (await it.work()).earlier!;
      assert.deepEqual([more, old!.review?.state, old!.review?.promises, old!.was.check, old!.mark?.commit, old!.made], [[], 'done', { matches: 2, differs: 0, unchecked: 0, all: true }, true, before.was && 'aaaaaaa', before.made], what);
    } finally { rmSync(file, { force: true }); writeFileSync(file, had); }
    assert.deepEqual(await it.work(), before, `${what}, and put back`);
  }
  // Another draft of that name there, of which nothing is on record yet, its list its own or word for word the first one's: still nothing of the first is claimed for it.
  madeAgain(it, LATER);
  names();
  const words = readFileSync(list, 'utf8'), later = readFileSync(file, 'utf8');
  for (const lose of Object.values(losses)) for (const text of [words, first]) {
    writeFileSync(list, text);
    lose();
    try { assert.deepEqual([await own(), (await it.work()).earlier?.map(e => e.made)], [NOTHING, [before.made]]); } finally { rmSync(file, { force: true }); writeFileSync(file, later); }
  }
});
test('two builders of one name, given one report by a folder and draft used again: it is hers who recorded in this work, once; before that it goes by its file', async () => {
  const it = await begun(), report = join(it.s.dir, 'reports/Ann.md'), dir = (worker: string) => agreedStateFile(scratchAgentDir, workerKeyOf(it.id, worker));
  it.s.put(report, `# Report: Ann\n\n## ${TOTAL} \u2014 Total\nDone.\n`);
  // The earlier work's Ann started first.
  for (const id of ['ag_1', 'ag_5']) {
    it.entries.push({ type: 'custom', customType: 'subagents-worker-manifest', data: { v: 1, kind: 'worker-manifest', workerId: id, backend: 'pi', at: 1, name: 'Ann', status: 'waiting' } });
    mkdirSync(dirname(dir(id)), { recursive: true });
    writeFileSync(dir(id), JSON.stringify({ v: 1, roots: [it.s.root], worker: { name: 'Ann', writes: true }, drafts: { [it.s.draft]: { promises: {}, report } } }));
  }
  const team = async () => (await it.work()).team?.map(t => [t.name, !!t.report, t.promises, t.met]);
  assert.deepEqual(await team(), [['Ann', true, 1, undefined]]);
  await it.add({ kind: 'result', root: it.s.root, items: [{ promise: TOTAL, said: 'met' }] }, { role: 'worker', session: `${it.id}-later`, chat: it.id, name: 'Ann', worker: 'ag_5' });
  assert.deepEqual(await team(), [['Ann', true, 1, 1]]);
});
test('later work on a promise with a difference from earlier work: the row still says it, and the difference, its steps and how far it is stay the first work\u2019s', async () => {
  const it = await begun(), [find] = await it.ann.reviews(TOTAL, { result: 'differs', found: [differs()] }) as [string];
  await it.ann.all();
  it.entries.push(card(it, [{ finding: find }]));
  await it.step(find, 'asked');
  it.marks(1);
  await it.lands({}, { [TOTAL]: [find] });
  madeAgain(it, LATER);
  it.s.record('total', { openFindings: [find] });
  await it.chat.call({ op: 'plan' });
  const now = await it.work(), [first] = now.earlier!;
  assert.deepEqual([now.steps, now.differing, (await it.row()).open?.n], [undefined, undefined, 1]);
  assert.deepEqual([first!.steps, first!.differing!.list.map(d => d.state)], [{ differences: false, fixes: false, first: false }, ['left']]);
});

test('a follow-up whose promise still lists an earlier work\u2019s open difference: the tab, the mark\u2019s answer and the branch\u2019s row say that it is open, never that everything matches', async () => {
  const it = await begun(), [find] = await it.ann.reviews(TOTAL, { result: 'differs', found: [differs()] }) as [string], unknown = 'find_00000000-0000-4000-8000-000000000001';
  await it.ann.all();
  await it.lands({}, { [TOTAL]: [find] });
  const again = madeAgain(it, LATER);
  /** As the spec it began from lists them. */
  const lists = (open: string[]) => {
    const file = `${it.s.dir}/draft.json`, { work, createdAt } = JSON.parse(readFileSync(file, 'utf8'));
    it.s.words.get('total')!.recWas = { code: ['src/total.ts'], openFindings: open };
    it.s.record('total', { openFindings: open });
    it.s.json();
    it.s.put(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), work, createdAt }));
  };
  const says = async (open: string[]) => {
    lists(open);
    const { groups: [group] } = await it.view(), work = group!.works![0]!, got = await prepareMark({ root: it.s.root, branch: 'feat/x', commit: SHA, by: it.s.chat(it.id), drafts: [it.s.draft] });
    const counts = 'counts' in got ? got.counts : assert.fail(got.refused), row = markLines({ state: 'ready', landing: { state: 'ready', commit: SHA }, mark: { commit: SHA, at: 1, reviewed: counts } } as never, 1);
    const said = workView(work, group!.rows, { group: group!, endReview: 'on' }).sentence;
    assert.ok(markAnswerText({ branch: 'feat/x', commit: SHA, served: true, blockers: [], landing: { state: 'ready', commit: SHA }, reviewed: counts }).text.includes(said));
    return [said, row.reviewed];
  };
  lists([find]);
  await it.chat.call({ op: 'plan' });
  const ben = new Hands({ ...it.s.worker('ben'), chat: it.id, name: 'Ben', seat: { id: 'seat-ben', work: again, root: it.s.root, draft: it.s.draft, duty: 'alone' } }, review);
  await ben.call({ op: 'take' });
  await ben.reviews(TOTAL, { still: [find] });
  await ben.all();
  assert.deepEqual(await says([find]), ['Reviewed. 1 difference from earlier work is still open.', 'Reviewed when marked: 1 difference from earlier work is open.']);
  assert.equal(await it.words(), 'Matches, 1 difference open', 'the row above which it stands');
  assert.deepEqual(await says([find, unknown]), ['Reviewed. 2 differences from earlier work are still open.', 'Reviewed when marked: 2 differences from earlier work are open.'], 'one that nothing here has a record of too');
});

// ---------------------------------------------------------------- what stands apart from the work's own promises
test('a difference no promise covers is kept on its area\u2019s heading: listed with no row, and it asks from the mark on', async () => {
  const it = await begun(['page.total', 'page.tax']);
  await it.ann.reviews(pid('page.total'));
  await it.ann.reviews(pid('page.tax'));
  await it.ann.reviews('A1', { result: 'differs', found: [differs()] });
  await it.ann.all();
  const says = async () => { const v = await it.view(), w = v.groups[0]!.works![0]!; return { list: w.differing!.list.map(d => [d.id, d.line, d.row, d.state]), needs: v.needs.map(n => [n.kind, n.id, n.row, needLine(n)]), rows: v.groups[0]!.rows.map(r => r.drafts[0]!.open) }; };
  const area = pid('page');
  assert.deepEqual(await says(), { list: [[area, 'A1', undefined, 'found']], needs: [], rows: [undefined, undefined] });
  it.marks(1);
  assert.deepEqual((await says()).needs, [['disagreement', area, undefined, 'What was built differs from A1 of your agreed list.']]);
});
test('one whose area has no heading yet goes by the agreed line it differs from, or as the journey\u2019s, and by no promise', async () => {
  const it = await begun();
  for (const p of [TOTAL, TAX]) await it.ann.reviews(p);
  await it.ann.reviews('A1', { result: 'differs', found: [differs()] });
  await it.ann.reviews('A2');
  await it.ann.call({ op: 'take' });
  await it.ann.reviews('journey', { result: 'differs', found: [differs()] });
  it.marks(1);
  const v = await it.view(), w = v.groups[0]!.works![0]!;
  assert.deepEqual(w.differing!.list.map(d => [d.id, d.line, differencePlace(d, () => undefined)]), [[undefined, 'A1', 'A1 of your agreed list'], [undefined, undefined, 'The whole journey']]);
  assert.deepEqual(v.needs.map(n => [n.id, n.row, needTitle(n), needLine(n)]), [[undefined, undefined, 'A1 of your agreed list', 'What was built differs from it.'], [undefined, undefined, 'The whole journey', 'It differs from what you agreed.']]);
  assert.deepEqual([await it.words(), await it.words(TAX)], ['Matches', 'Matches']);
  assert.equal(new Set(v.needs.map(n => n.key)).size, 2);
});
test('two chats on one work: an item for what the other\u2019s reviewer, or the other chat itself, found says who reported it, and the other chat is never this one', async () => {
  const id = '01a2b3c4-bbbb-7bbb-8ccc-000000000077', seen = async (who: object) => {
    const it = await begun();
    it.on.endReview = false;
    const far = new Hands({ kind: 'worker', session: 'far', chat: id, name: 'Cleo', worker: 'ag_9', roots: [it.s.root], ...who }, review);
    await far.report(await far.begin(TOTAL, { draft: it.s.draft }), { result: 'differs', found: [differs({ kind: 'stale' })] });
    const { needs } = await it.view();
    return [needs.map(n => [needReporter(n), n.jump]), (await it.opened()).reviews!.map(r => signOffWords(r).who)];
  };
  assert.deepEqual(await seen({}), [[['Cleo', undefined]], ['Cleo \u00b7 Another worker']]);
  assert.deepEqual(await seen({ kind: 'chat', session: id, name: 'Chat', worker: undefined }), [[['another chat', undefined]], ['Another chat']]);
  assert.deepEqual((await seen({ name: 'Worker 2' }))[0], [['another chat', undefined]], 'the number it has there says nothing here');
});
test('marked done by another chat on the work: whether that mark stands is its record\u2019s to say, not this chat\u2019s own row, which never has it', async () => {
  const it = await chat(['total', 'tax']);
  await it.chat.call({ op: 'plan' });
  await it.ann.all();
  const other = it.s.chat('another-chat'), got = await prepareMark({ root: it.s.root, branch: 'feat/x', commit: SHA, by: other, drafts: [it.s.draft] });
  assert.ok('id' in got, JSON.stringify(got));
  await completeMark(got.id);
  // A new agreed line has no review yet, and takes no mark back.
  it.s.list([...it.s.lines, 'the fee is shown too']);
  const says = async () => {
    const g = { ...(await it.view()).groups[0]!, branch: 'feat/x' }, row = { path: it.s.root, branch: 'feat/x', status: 'active', exists: true, readiness: { state: 'ready', merged: false, notReady: "its chat hasn't marked it done" } } as never;
    const newer = newerWork(g, [row]), v = workView(g.works![0]!, g.rows, { group: g, endReview: 'on', newer });
    return [v.sections.find(x => x.key === 'check')!.bar, v.steps.find(x => x.key === 'marked')!.fact];
  };
  assert.deepEqual(await says(), [undefined, 'at aaaaaaa, by another chat']);
  // A worker's own tab: the mark is its chat's, and it has no row to say more.
  const worker = join(folder, `${it.id}-w.jsonl`);
  writeFileSync(worker, [{ type: 'session', version: 3, id: `${it.id}-ann`, cwd: it.s.root }, { type: 'custom', customType: 'subagents-worker-session', data: { v: 1, workerId: 'ag_1' } }, MODE].map((l, i) => JSON.stringify(i ? { id: `w${i}`, parentId: i > 1 ? `w${i - 1}` : null, timestamp: new Date(T0).toISOString(), ...l } : l)).join('\n') + '\n');
  const own = await readSessionSpec(worker, it.deps());
  assert.ok(own.read === 'ok');
  assert.deepEqual(own.groups.map(g => [g.mark?.commit, g.mark?.ended]), [['aaaaaaa', undefined]]);
  await undoMark(got.id, 'new-commit');
  assert.deepEqual(await says(), [{ done: 4, of: 6 }, 'at aaaaaaa, by another chat, newer work since']);
});
test('a stopped worker whose question reached the chat in the team\u2019s own message has no button, whichever message came after it', async () => {
  const it = await begun();
  await result(it, [{ said: 'stopped', line: 'A1', question: 'Which paper?' }]);
  it.entries.push({ type: 'custom_message', customType: 'team-question', display: true, timestamp: '2099-01-01T00:00:00Z', content: '[Team question from Ben (ag_2), team_01 \u2014 prices]\nMay I start the next part?' });
  assert.deepEqual((await it.view()).needs.map(n => [n.kind, n.name, n.text, n.jump]), [['stopped', 'Ben', 'Which paper?', undefined]]);
});
test('a difference the promise lists and nothing here has a record of: open, its details not on this computer, and it asks nothing', async () => {
  const it = await begun(), find = 'find_00000000-0000-4000-8000-000000000001';
  it.s.record('total', { openFindings: [find] });
  const v = await it.view();
  assert.deepEqual([v.groups[0]!.works![0]!.differing!.list.map(d => [d.id, d.state, !!d.row]), v.groups[0]!.rows.find(r => r.id === TOTAL)!.drafts[0]!.open, v.needs.length], [[[TOTAL, 'elsewhere', true]], { n: 1, far: 'elsewhere' }, 0]);
  await it.lands({}, { [TOTAL]: [find] });
  it.s.removes();
  assert.deepEqual((await it.work()).differing!.list.map(d => [d.id, d.state]), [[TOTAL, 'elsewhere']], 'as it landed, once the draft is gone');
});
test('a review of the official promise says nothing of the draft, and asks when it finds the wording out of date', async () => {
  const it = await begun();
  await it.chat.report(await it.chat.begin(TOTAL));
  const drafts = async () => (await it.view()).groups[0]!.rows.find(r => r.id === TOTAL)!.drafts.map(d => [d.draft, d.review, d.open?.asks]);
  assert.deepEqual(await drafts(), [[undefined, 'matches', undefined], [it.s.draft, 'never', undefined]].sort((a) => (a[0] ? -1 : 1)));
  await it.chat.report(await it.chat.begin(TOTAL), { result: 'differs', found: [differs({ kind: 'stale' })] });
  assert.deepEqual([(await drafts()).find(d => !d[0]), (await it.view()).needs.map(n => [n.kind, n.id])], [[undefined, 'differs', true], [['stale', TOTAL]]]);
});
test('a landing the queue never made: one the chat merged by its record, one only Git shows by the mark; neither says a promise landed', async () => {
  const merged = { target: 'main', sha: SHA, at: T0 + 5 * 60000, how: 'detected' };
  const tree = (it: ReturnType<typeof chat>, more: Row = {}): Row => ({ type: 'custom', customType: 'worktrees', data: { version: 1, trees: [{ path: it.s.root, branch: 'feat/x', base: SHA, status: 'active', session: it.id, how: 'created', at: 1, ...more }] } });
  const byChat = await begun();
  byChat.entries.push(tree(byChat, { status: 'merged', merge: merged }));
  assert.deepEqual([(await byChat.work()).landed, (await byChat.row()).landing], [{ target: 'main', commit: 'aaaaaaa', at: new Date(merged.at).toISOString() }, 'unknown']);
  const byGit = await begun();
  byGit.entries.push(tree(byGit));
  const live = byGit.deps;
  byGit.deps = () => ({ ...live(), merged: async () => ({ target: 'main', sha: SHA }) }) as never;
  assert.equal((await byGit.work()).landed, undefined, 'no mark: nothing says it is this work\u2019s');
  byGit.marks(1);
  assert.deepEqual((await byGit.work()).landed, { target: 'main', commit: 'aaaaaaa' });
});
test('a draft whose folder can\u2019t be read: the page stays, each promise with what was kept of it, and it says so', async () => {
  const it = await begun(), spec = join(it.s.dir, 'spec');
  await it.ann.reviews(TOTAL);
  await saveSnapshot(it.chat.who, 'turn-end');
  chmodSync(spec, 0);
  try {
    const { rows, works } = (await it.view()).groups[0]!;
    assert.deepEqual(rows.map(r => [r.id, r.title, r.drafts[0]!.change, r.drafts[0]!.status]), [[TAX, 'tax', 'rewritten', 'unavailable'], [TOTAL, 'total', 'rewritten', 'unavailable']]);
    assert.deepEqual([await it.words(), works![0]!.agreed.state, !!works![0]!.promisesUnread], ['Draft unavailable', 'ok', true]);
  } finally { chmodSync(spec, 0o755); }
});
test('a record that broke once the draft was gone: it is said, with no count, and nothing of it is made up', async () => {
  const it = await begun();
  await it.ann.all();
  it.entries.push({ type: 'custom', customType: 'sova-spec-kept', data: { v: 1, root: it.s.root, draft: it.s.draft, at: T0, made: Date.parse('2027-01-01T08:00:00Z'), list: { hash: 'a'.repeat(64), text: '- A1. You said (aaaa1111): "total".\n' }, beside: { firstWording: false, division: false, reports: 0, check: false }, rows: [{ id: TOTAL, title: 'Total', change: 'rewritten' }] } });
  it.s.removes();
  const path = (store as unknown as { file(w: string): string }).file(it.s.work), text = readFileSync(path, 'utf8');
  writeFileSync(path, `${text.split('\n')[0]}\nnot a line\n{"seq":3}\n`);
  const { review, source } = await it.work();
  assert.deepEqual([source, review?.state, review?.of, (await it.row()).review, await it.words()], ['kept', 'unreadable', 0, 'review-unreadable', 'Draft unavailable'], 'a draft that is gone comes first on the row');
});
test('a worker\u2019s own tab: what it was asked and what it found itself, nobody else\u2019s name and nothing only the chat can answer', async () => {
  const it = await begun(), id = `${it.id}-ben`, by = ben(it);
  await result(it, [{ said: 'stopped', line: 'A1', question: 'Which paper?' }]);
  await result(it, [{ said: 'stopped', line: 'A2', question: 'Which ink?' }], ben(it, 'Cleo'));
  await it.add({ kind: 'nobody', root: it.s.root, promise: TAX, why: 'Nobody has a printer' });
  await it.ann.reviews(TOTAL, { result: 'differs', found: [differs({ kind: 'stale' })] });
  const path = join(folder, `${id}.jsonl`);
  writeFileSync(path, [{ type: 'session', version: 3, id, cwd: it.s.root }, { type: 'custom', customType: 'subagents-worker-session', data: { v: 1, workerId: by.worker } }, MODE].map((l, i) => JSON.stringify(i ? { id: `w${i}`, parentId: i > 1 ? `w${i - 1}` : null, timestamp: new Date(T0).toISOString(), ...l } : l)).join('\n') + '\n');
  const v = await readSessionSpec(path, it.deps());
  assert.ok(v.read === 'ok');
  assert.deepEqual(v.needs.map(n => [n.kind, n.line, n.text]), [['stopped', 'A1', 'Which paper?']]);
});

test('marked again with End review off, over a reviewed mark that new work ended: the tab shows the newer mark and asks for nothing more', async () => {
  const it = await begun(), HEAD = 'b'.repeat(40);
  await it.ann.all();
  const got = await prepareMark({ root: it.s.root, branch: 'feat/prices', commit: SHA, by: it.s.chat(it.id), drafts: [it.s.draft] });
  assert.ok('id' in got);
  await completeMark(got.id);
  it.marks(1);
  it.s.code('total', 2);
  await undoMark(got.id, 'new-commit');
  it.on.endReview = false;
  it.marks(2);
  Object.assign((it.entries.at(-1) as { message: { details: { mark: object } } }).message.details.mark, { commit: HEAD });
  // The record keeps real times: this mark comes after the one it has.
  Object.assign(it.entries.at(-1)!, { timestamp: new Date(Math.max(Date.now(), T0) + 120_000).toISOString() });
  const says = async () => { const v = await it.view(), [g] = v.groups, work = g!.works![0]!; return { at: g!.mark?.commit, earlier: work.earlierMark, needs: v.needs.length, newer: newerWork(g!, [{ path: it.s.root, branch: 'feat/prices', exists: true, status: 'active', readiness: { path: it.s.root, branch: 'feat/prices', state: 'ready', mark: { commit: HEAD, at: 1 } } } as never]) }; };
  assert.deepEqual(await says(), { at: HEAD.slice(0, 7), earlier: undefined, needs: 0, newer: false });
  it.on.endReview = true;
  assert.deepEqual(await says(), { at: HEAD.slice(0, 7), earlier: undefined, needs: 0, newer: false }, 'switched on again');
});
test('a mark on the record counts in a chat that went back to before it, and in one that took the work over; only taking it back unticks it', async () => {
  const it = await begun(), [find] = await it.ann.reviews(TOTAL, { result: 'differs', found: [differs()] }) as [string];
  await it.ann.all();
  await it.chat.call({ op: 'write_open' });
  const says = async () => { const v = await it.view(), g = v.groups[0]!; return [g.mark?.commit, g.works![0]!.earlierMark, v.needs.map(n => [n.kind, n.id])]; };
  assert.deepEqual(await says(), [undefined, undefined, []], 'not marked: what differs waits');
  const got = await prepareMark({ root: it.s.root, branch: 'feat/prices', commit: SHA, by: it.s.chat('another-chat'), drafts: [it.s.draft] });
  assert.ok('id' in got, JSON.stringify(got));
  assert.deepEqual((await says())[0], undefined, 'one that is only prepared is none');
  await completeMark(got.id);
  // No message of this chat says so.
  assert.deepEqual(await says(), ['aaaaaaa', undefined, [['disagreement', TOTAL]]], 'marked: it asks from now on');
  await it.step(find, 'asked');
  assert.deepEqual([(await it.work()).steps, (await it.view()).needs.length], [{ differences: false, fixes: false, first: false }, 0]);
  await undoMark(got.id, 'taken-back');
  assert.deepEqual(await says(), [undefined, undefined, []]);
  // This chat marked it, took it back and went back to before that: its messages have the mark and not the taking back.
  it.marks(1, undefined, 'done', { path: it.s.root, covers: [it.s.draft] });
  assert.deepEqual([(await says())[0], (await it.work()).steps?.differences], [undefined, false], 'taken back stays taken back');
  it.marks(2, undefined, 'done', { path: it.s.root });
  assert.equal((await says())[0], 'aaaaaaa', 'one that asked for no review is the chat\u2019s own word');
});
test('a marked work whose record is gone or can\u2019t be read keeps its Marked done by the chat\u2019s saved answer, where that names this draft', async () => {
  const it = await begun(), file = join(scratchAgentDir, 'sova', 'spec-work', `${it.s.work}.jsonl`);
  await it.ann.all();
  const got = await prepareMark({ root: it.s.root, branch: 'feat/x', commit: SHA, by: it.s.chat(it.id), drafts: [it.s.draft] });
  assert.ok('id' in got);
  await completeMark(got.id);
  it.marks(1, undefined, 'done', { path: it.s.root, covers: [it.s.draft] });
  const says = async () => { const g = (await it.view()).groups[0]!; return [g.mark?.commit, g.works![0]!.earlierMark]; }, whole = readFileSync(file, 'utf8');
  assert.deepEqual(await says(), ['aaaaaaa', undefined]);
  for (const lose of [() => writeFileSync(file, `${whole}rubbish\n`), () => rmSync(file)]) { lose(); assert.deepEqual(await says(), ['aaaaaaa', undefined]); }
  it.marks(2, undefined, 'done', { path: it.s.root, covers: ['another'] });
  assert.deepEqual((await says())[0], undefined, 'one that covers other work says nothing of this');
});
test('marked done before marks asked for a review: its older reviews go on saying how each promise stands, also once its work has a record, until words or the mark change', async () => {
  const it = chat(['total', 'tax']), code = new ReviewedCode();
  for (const [i, id] of [TOTAL, TAX].entries()) {
    const files = [`src/${i ? 'tax' : 'total'}.ts`], now = (await liveSessionSpec.compare(it.s.root, it.s.draft, id))!;
    it.entries.push({ type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id: `c${i}`, name: 'spec_review', arguments: {} }] } }, { type: 'custom', customType: SPEC_HISTORY.type, timestamp: new Date(T0 + i).toISOString(), data: { root: it.s.root, id, title: 'T', callId: `c${i}`, draft: it.s.draft, at: T0 + i, kind: 'review', outcome: 'updated', reason: 'r', files, digest: await code.digest(it.s.root, files), revision: now.revision, words: wordsOnly(id, now.after) } });
  }
  const says = async () => Promise.all([it.words(), it.words(TAX)]);
  it.marks(1);
  assert.deepEqual(await says(), ['Matches', 'Matches']);
  await it.add({ kind: 'card', session: it.id, card: 'al_1', made: '2027-01-01T09:00:00.000Z' });
  assert.deepEqual(await says(), ['Matches', 'Matches'], 'a record, and no mark on it');
  it.s.says('tax', 'The tax is not shown.');
  assert.deepEqual((await says())[0], 'Matches');
  assert.notEqual((await says())[1], 'Matches', 'its words are others now');
  it.marks(2, undefined, 'undone');
  assert.deepEqual((await says())[0], 'Needs checking', 'taken back: the ordinary rule');
});
test('a mark of another project\u2019s branch of the same name, or one that covers other work, ticks nothing here', async () => {
  const it = await begun(), says = async () => { const v = await it.view(), w = v.groups[0]!.works![0]!; return [v.groups[0]!.mark?.commit, w.earlierMark, w.review?.state]; };
  const was = await says();
  assert.equal(was[0], undefined);
  it.marks(1, undefined, 'done', { path: '/p/harbor', covers: [it.s.draft] });
  assert.deepEqual(await says(), was, 'its own folder is named');
  it.marks(2, undefined, 'done', { path: it.s.root, covers: [] });
  assert.deepEqual(await says(), was, 'given here while this draft was not there: its record has no mark');
});
