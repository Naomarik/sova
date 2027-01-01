// Which drafts are a chat's, and what a chat kept of its drafts before a piece of work had a record of its own
// (migrations/spec-kept-copies): records as those chats have them, no files.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { keptWorks } from '../migrations/spec-kept-copies/index';
import type { HEntry } from '../shared/harness';
import { SPEC_KEPT, type SpecKeptData } from './harness/state-kinds';
import { stateView } from './harness/state-view';
import { copyOf, ownDraft } from './spec-kept';

const HERE = '01a2b3c4-aaaa-7bbb-8ccc-000000000001', OTHER = '01a2b3c4-aaaa-7bbb-8ccc-000000000002';
const bare = { firstWording: false, division: false, reports: 0, check: false }, listOf = (words: string) => ({ hash: createHash('sha256').update(words).digest('hex'), text: `- A1. You said (ab12cd34): "${words}".` });
/** A chat's copies of its drafts, from its records in order. */
const works = (...records: Partial<SpecKeptData>[]) => keptWorks(stateView(records.map((r, i): HEntry => {
  const data = { v: 1, root: '/w', draft: 'views', at: i + 10, beside: bare, ...r };
  assert.ok(SPEC_KEPT.parse(data), JSON.stringify(data));
  return { id: `e${i}`, parentId: null, kind: 'state', key: SPEC_KEPT.type, data } as HEntry;
})));
const words = (...records: Partial<SpecKeptData>[]) => works(...records).map(w => /"([^"]*)"/.exec(w.list.text)![1]);

test('whose draft it is: every combination', () => {
  const own = (tracked: boolean, touched: boolean, chats: (string | null)[], session = HERE) => {
    const by = (more: { made?: number; touches?: number[]; copy?: boolean }) => ownDraft({ tracked, chats, session, made: undefined, touches: [], copy: false, ...more });
    const answers = touched ? [by({ made: 5, touches: [1, 5] }), by({ made: 5, copy: true })] : [by({}), by({ made: 5, touches: [1, 4] })];
    // A draft that doesn't say when it was made: a touch counts only while the list names nobody.
    for (const more of [{ touches: [9] }, { copy: true }]) assert.equal(by(more), chats.some(c => c) ? by({}) : true);
    assert.equal(new Set(answers).size, 1);
    return answers[0];
  };
  for (const touched of [true, false]) for (const tracked of [true, false]) {
    assert.equal(own(tracked, touched, [HERE]), true);
    assert.equal(own(tracked, touched, [OTHER, HERE]), true);
    assert.equal(own(tracked, touched, [OTHER]), touched);
    assert.equal(own(tracked, touched, [null, OTHER]), touched);
    for (const none of [[], [null]]) assert.equal(own(tracked, touched, none), touched || tracked);
    assert.equal(own(tracked, touched, [OTHER, ''], ''), touched, 'a chat with no id is named by no header');
  }
});

test('one copy for one draft, its newest list and rows, each with when it was saved itself; one from before rows were kept has none', () => {
  assert.deepEqual(works({ list: listOf('x') }), [{ root: '/w', draft: 'views', at: 10, list: listOf('x'), beside: bare, was: {} }]);
  const [w, ...more] = works({ list: listOf('x') }, { rows: [{ id: '§shop.page/a', title: 'A', change: 'details' }], beside: { ...bare, division: true } }, { list: listOf('y') });
  assert.deepEqual([more.length, w!.at, w!.rowsAt, w!.list, w!.rows!.length, w!.beside.division], [0, 12, 11, listOf('y'), 1, false]);
  assert.deepEqual(works({ beside: { ...bare, check: true } }), [], 'what sat beside a list nobody saved says nothing');
  assert.deepEqual(words({ list: listOf('x') }, { list: listOf('y'), draft: 'other' }, { list: listOf('z'), root: '/v' }), ['x', 'y', 'z']);
});

test('one name, two drafts, told by when each was made; a copy from before that was kept is of the draft there when it was saved after that was made', () => {
  assert.deepEqual(words({ made: 5, list: listOf('first') }, { made: 11, list: listOf('second') }, { made: 11, list: listOf('second, longer') }), ['first', 'second, longer']);
  const same = works({ at: 500, list: listOf('old') }, { made: 400, list: listOf('new words') });
  assert.deepEqual(same.map(w => [w.made, w.list]), [[400, listOf('new words')]], 'the same draft goes on in one copy');
  const copies = works({ at: 300, list: listOf('old') }, { made: 400, list: listOf('mine') });
  assert.deepEqual([copies.length, copyOf(copies, 400)?.made, copyOf(copies, 200)?.at, copyOf(copies, 350), copyOf(copies, undefined)], [2, 400, 300, undefined, undefined]);
});

test('rows saved as what is different read back whole and in order; where a record between was lost they are not known, never wrong', () => {
  type Row = NonNullable<SpecKeptData['rows']>[number];
  const row = (n: string, title = n): Row => ({ id: `§shop.page/${n}`, title, change: 'added', words: 'a'.repeat(64) }), [a, b, c, d] = ['a', 'b', 'c', 'd'].map(n => row(n)) as [Row, Row, Row, Row];
  const sum = (rows: Row[], moreRows = 0) => createHash('sha256').update(JSON.stringify([rows, moreRows])).digest('hex').slice(0, 16);
  const start = { list: listOf('x'), rows: [a, b, c] }, again = row('b', 'B again');
  // One changed; then one new before the others and one gone; then two that changed places, and more than are kept.
  const steps: [NonNullable<SpecKeptData['edits']>, Row[], number?][] = [
    [{ rows: [again], gone: [], sum: sum([a, again, c]) }, [a, again, c]],
    [{ rows: [{ ...d, at: 0 }], gone: [a.id], sum: sum([d, again, c]) }, [d, again, c]],
    [{ rows: [{ ...c, at: 0 }], gone: [], sum: sum([c, d, again], 7) }, [c, d, again], 7],
  ];
  const records = steps.map(([edits, , moreRows]) => ({ edits, ...(moreRows ? { moreRows } : {}) }));
  for (const [i, [, rows, moreRows]] of steps.entries()) {
    const [w] = works(start, ...records.slice(0, i + 1));
    assert.deepEqual([w!.rows, w!.moreRows, w!.rowsAt], [rows, moreRows, 11 + i]);
  }
  assert.deepEqual(works(start, records[0]!, { list: listOf('y') }, ...records.slice(1))[0]!.rows, steps[2]![1], 'a new list between them');
  const [lost] = works(start, records[0]!, records[2]!);
  assert.deepEqual([lost!.rows, lost!.rowsAt, lost!.moreRows, lost!.was.promises, lost!.list], [undefined, undefined, undefined, true, listOf('x')]);
  assert.deepEqual(works(start, records[2]!, { rows: [d] })[0]!.rows, [d], 'and whole again');
});

test("what any copy of a draft says was there stays said: whatever the later ones, or older ones that say less, no longer have", () => {
  const list = listOf('x'), row = { id: '§shop.page/a', title: 'A', change: 'rewritten' as const };
  const full = { firstWording: true, division: true, reports: 2, check: true, checkAt: 700 }, all = { promises: true, firstWording: true, division: true, reports: 2, check: true, checkAt: 700 };
  const was = (...records: Partial<SpecKeptData>[]) => works(...records.map((r, i) => ({ ...(i ? {} : { list }), ...r }))).map(w => w.was);
  const records = [{}, { beside: full }, { rows: [row] }, { rows: [] }, { beside: { ...full, reports: 1, checkAt: 600 } }, { beside: { ...bare, check: true } }];
  assert.deepEqual(was(...records), [all]);
  assert.deepEqual(was(...[...records].reverse()), [all], 'in whichever order');
  // Each record adds what it says and nothing else.
  assert.deepEqual(was({}), [{}]);
  assert.deepEqual(was({}, { rows: [] }), [{}], 'read, and none changed');
  assert.deepEqual(was({ beside: { ...bare, check: true } }), [{ check: true }], 'from before the time was kept');
  assert.deepEqual(was({}, { edits: { rows: [{ ...row, at: 0 }], gone: [], sum: 'x' } })[0], { promises: true }, 'though the rows before it were lost');
  // Another draft of the name has its own.
  assert.deepEqual(was({ made: 1, beside: full }, { made: 9, list }, { made: 9, rows: [row] }), [{ ...all, promises: undefined }, { promises: true }].map(w => JSON.parse(JSON.stringify(w))));
});
