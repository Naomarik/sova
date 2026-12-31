// What a chat keeps of its agreed lists: real files, the state view, no chat. Real chats: spec-kept.integration.test.ts.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { HEntry, StateKind } from '../shared/harness';
import { SPEC_HISTORY, SPEC_KEPT, SPEC_KEPT_BYTES, SPEC_KEPT_ROWS, WORKTREES, type SpecKeptData } from './harness/state-kinds';
import { stateView } from './harness/state-view';
import { compareVersion, wordsPin } from './spec-comparison';
import { draftRows } from './spec-draft-rows';
import { copyOf, cutList, fileStamp, KeptLists, keptWorks, ownDraft } from './spec-kept';
import { scratchRoot } from './test-scratch';

const root = scratchRoot('spec-kept-');
after(() => rmSync(root, { recursive: true, force: true }));
const HERE = '01a2b3c4-aaaa-7bbb-8ccc-000000000001', OTHER = '01a2b3c4-aaaa-7bbb-8ccc-000000000002';
const listBy = (chat: string, ...lines: string[]) => `Replies are message ids in chat ${chat}.\n\n${lines.map((l, i) => `- A${i + 1}. You said (ab12cd34): "${l}".`).join('\n')}\n`;

let n = 0;
/** A chat over real folders: its branch, its writer and a check at each step. */
function chat(opts: { trees?: { path: string; status?: string }[]; sessionId?: string; changes?: typeof draftRows } = {}) {
  const cwd = join(root, `p${++n}`);
  mkdirSync(cwd);
  const branch: HEntry[] = [];
  const put = (key: string, data: unknown) => { branch.push({ id: `e${branch.length}`, parentId: null, kind: 'state', key, data } as HEntry); };
  const writer = { append<T>(kind: StateKind<T>, data: T) { assert.notEqual(kind.parse(data), null, 'parses as its kind'); put(kind.type, structuredClone(data)); return ''; } };
  const track = (trees: { path: string; status?: string }[]) => put(WORKTREES.type, { version: 1, trees: trees.map(t => ({
    branch: 'feat/x', base: 'a'.repeat(40), status: 'active', session: HERE, how: 'created', at: 1, ...t })) });
  if (opts.trees) track(opts.trees);
  let lists = new KeptLists(opts.changes);
  const ctx = { sessionId: opts.sessionId ?? HERE, cwd, state: () => stateView(branch) };
  const file = (name: string, text: string, draft = 'views', at = cwd) => {
    const path = join(at, '.sova/spec/drafts', draft, name);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, text);
  };
  /** A draft the draft tool made at `at`: its draft.json, and its list. */
  const make = (made: number, list: string, draft = 'views', at = cwd) => { file('draft.json', JSON.stringify({ format: 'sova-spec-draft/1', name: draft, createdAt: new Date(made).toISOString() }), draft, at); file('agreed.md', list, draft, at); };
  const touch = (at: number, draft = 'views', root = cwd) => put(SPEC_HISTORY.type, { root, draft, id: '§a/b', title: 'T', revision: 'r', at, callId: 'c', kind: 'intent', reason: 'why' });
  return {
    make, touch,
    cwd, branch, file, put, track, ctx, writer,
    draft: (name = 'views', at = cwd) => join(at, '.sova/spec/drafts', name),
    check() { lists.check(ctx, writer); return this.saved(); },
    /** The end of a turn. */
    end() { lists.check(ctx, writer, true); return this.saved(); },
    reopen() { lists = new KeptLists(opts.changes); },
    saved: () => branch.flatMap(h => h.kind === 'state' && h.key === SPEC_KEPT.type ? [h.data as SpecKeptData] : []),
    works: () => keptWorks(stateView(branch)),
    rows: () => keptWorks(stateView(branch))[0]?.rows?.map(r => `${r.change} ${r.id.split('/')[1]} ${r.title}`),
  };
}

test('one record per change, the words only when they changed, none when nothing did', () => {
  const c = chat();
  assert.equal(c.check().length, 0, 'no draft at all');
  c.file('agreed.md', listBy(HERE, 'blue paper'));
  assert.equal(c.check().length, 1);
  for (let i = 0; i < 5; i++) c.check();
  assert.equal(c.saved().length, 1, 'a check that finds nothing new writes nothing');
  // The same bytes again: a new time, not new words.
  c.file('agreed.md', listBy(HERE, 'blue paper'));
  utimesSync(join(c.draft(), 'agreed.md'), 1, 1);
  assert.equal(c.check().length, 1);
  c.file('first-wording/claims/a.md', 'x');
  c.file('reports/division.md', 'x');
  c.file('reports/builder.md', '# Report: Builder\n');
  c.file('reports/check.md', '');
  assert.equal(c.check().length, 2);
  assert.deepEqual([c.saved()[1]!.list, c.saved()[1]!.beside], [undefined, { firstWording: true, division: true, reports: 1, check: false }], 'an empty check is none');
  c.file('agreed.md', listBy(HERE, 'blue paper', 'two staples'));
  c.reopen();
  assert.equal(c.check().length, 3);
  c.reopen();
  assert.equal(c.check().length, 3, 'a reload knows what the branch holds');
  assert.match(c.saved()[2]!.list!.text, /two staples/);
  assert.deepEqual(c.works().map(w => [w.root, w.draft, w.list.text, w.beside.division]), [[c.cwd, 'views', c.saved()[2]!.list!.text, true]]);
});

test("when the check's report was last written is kept with the copy, for as long as there is one, and an older copy still reads", () => {
  const c = chat(), at = (s: number) => utimesSync(join(c.draft(), 'reports/check.md'), s, s), last = () => c.works()[0]!.beside;
  c.file('agreed.md', listBy(HERE, 'blue paper'));
  c.check();
  assert.ok(!('checkAt' in last()), 'no report, no time');
  c.file('reports/check.md', 'Two differ.\n');
  at(1000);
  assert.equal(c.check().length, 2);
  assert.deepEqual([last().check, last().checkAt], [true, 1_000_000]);
  assert.equal(c.check().length, 2, 'nothing new, nothing written');
  // Written again by the second check: the newest time alone.
  c.file('reports/check.md', 'One differs.\n');
  at(2000.5);
  c.reopen();
  assert.deepEqual([c.check().length, last().checkAt, 'list' in c.saved()[2]!], [3, 2_000_500, false]);
  rmSync(c.draft(), { recursive: true });
  c.check();
  c.check();
  assert.equal(last().checkAt, 2_000_500, 'it outlives the draft');
  const { checkAt: _, ...older } = last();
  c.put(SPEC_KEPT.type, { ...c.saved()[0]!, beside: older });
  assert.deepEqual(last(), older);
});

test('the copy outlives the draft: the newest words and what sat beside them, whatever order the folder went in', () => {
  const c = chat();
  c.file('agreed.md', listBy(HERE, 'keep me'));
  c.file('reports/division.md', 'x');
  c.file('reports/check.md', 'x');
  c.check();
  // Half deleted when the next step ends.
  rmSync(join(c.draft(), 'reports'), { recursive: true });
  c.check();
  assert.deepEqual([c.saved().length, c.works()[0]!.beside.check], [1, true]);
  rmSync(c.draft(), { recursive: true });
  c.check(); c.check();
  const { checkAt, ...beside } = c.works()[0]!.beside;
  assert.deepEqual([c.saved().length, beside, typeof checkAt], [1, { firstWording: false, division: true, reports: 0, check: true }, 'number']);
  // Really gone while the draft stays: said once.
  const d = chat();
  d.file('agreed.md', listBy(HERE, 'x')); d.file('reports/check.md', 'x'); d.check();
  rmSync(join(d.draft(), 'reports/check.md'));
  for (let i = 0; i < 4; i++) d.check();
  assert.deepEqual([d.saved().length, d.works()[0]!.beside.check], [2, false]);
});

test('a rewind to before a copy drops it, and the unchanged list is saved again on the new branch', () => {
  const c = chat();
  c.file('agreed.md', listBy(HERE, 'x'));
  c.check();
  c.branch.length = 0;
  assert.deepEqual(c.works(), []);
  assert.equal(c.check().length, 1);
  assert.match(c.works()[0]!.list.text, /"x"/);
});

test('a list caught half written is replaced by the whole one; an emptied or broken one never replaces a copy', () => {
  const c = chat();
  const whole = listBy(HERE, 'first', 'second'), path = join(c.draft(), 'agreed.md');
  c.file('agreed.md', whole.slice(0, -20));
  c.check();
  c.file('agreed.md', whole);
  c.check();
  assert.equal(c.works()[0]!.list.text, whole);
  for (const bad of ['', '\n \n', Buffer.concat([Buffer.from(whole), Buffer.from('é').subarray(0, 1)])]) {
    writeFileSync(path, bad);
    c.check();
    assert.equal(c.works()[0]!.list.text, whole);
  }
  writeFileSync(path, `${whole}\nmore\n`);
  c.check();
  assert.match(c.works()[0]!.list.text, /more/);
});

test("only this chat's drafts, saved or shown: another chat's quoted words never get into its record", () => {
  const tree = join(root, 'tree'), dropped = join(root, 'dropped');
  const c = chat({ trees: [{ path: tree }, { path: dropped, status: 'dropped' }] });
  c.file('agreed.md', listBy(OTHER, 'secret of another chat'), 'theirs');
  c.file('agreed.md', '- A1. You said (ab12cd34): "secret with no header".\n', 'headless');
  c.file('agreed.md', '- A1. You said (ab12cd34): "secret of a dropped tree".\n', 'views', dropped);
  c.file('agreed.md', listBy(OTHER, 'secret in a shared tree'), 'theirs', tree);
  assert.deepEqual(c.check(), []);
  c.file('agreed.md', '- A1. You said (ab12cd34): "no header".\n', 'mine', tree);
  c.file('agreed.md', listBy(OTHER, 'first chat') + listBy(HERE, 'second chat'), 'shared');
  assert.deepEqual(c.check().map(k => k.draft).sort(), ['mine', 'shared']);
  assert.doesNotMatch(JSON.stringify(c.branch), /secret/);
});

test('a dropped worktree is no longer tracked, even for the chat that stands in it; a merged one still is', () => {
  const headless = '- A1. You said (ab12cd34): "no header".\n';
  const kept = (status: string) => {
    const c = chat();
    c.track([{ path: c.cwd, status, ...(status === 'merged' ? { merge: { target: 'master', sha: 'b'.repeat(40), how: 'tool', at: 1 } } : {}) }]);
    assert.equal(stateView(c.branch).latest(WORKTREES)?.data.trees[0]?.status, status, 'the record is read');
    c.file('agreed.md', headless);
    return c.check().length;
  };
  assert.deepEqual([kept('active'), kept('merged'), kept('dropped')], [1, 1, 0]);
});

test('two chats track one worktree: each keeps its own list, and one that takes work over has it from its first touch or its own header', () => {
  const tree = join(root, 'both');
  const one = chat({ trees: [{ path: tree }] }), two = chat({ trees: [{ path: tree }], sessionId: OTHER });
  one.make(100, listBy(HERE, 'words of one'), 'first', tree);
  two.file('agreed.md', listBy(OTHER, 'words of two'), 'second', tree);
  const drafts = (c: typeof one) => c.check().map(k => k.draft);
  assert.deepEqual([drafts(one), drafts(two)], [['first'], ['second']]);
  two.touch(99, 'first', tree);
  assert.deepEqual(drafts(two), ['second'], 'a touch from before this draft was made was of another one');
  two.touch(100, 'first', tree);
  assert.deepEqual([drafts(one), drafts(two)], [['first'], ['second', 'first']], 'taken over by a touch');
  one.file('agreed.md', listBy(OTHER, 'words of two') + listBy(HERE, 'and of one'), 'second', tree);
  assert.deepEqual(drafts(one), ['first', 'second'], 'and by a header');
});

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

test('a fork keeps saving the lists it came with', () => {
  const c = chat();
  c.make(100, listBy(HERE, 'x')); c.check();
  c.ctx.sessionId = OTHER;
  c.file('agreed.md', listBy(HERE, 'x', 'y')); c.reopen();
  assert.equal(c.check().length, 2);
});

// ---------------------------------------------------------------- the promises a draft changes
type Said = Record<string, string | null>;
const claims = (said: Said) => Object.entries(said).flatMap(([name, words]) => words === null ? [] : [`## §shop.page/${name} — The ${name}\n\n${words}\n`]).join('\n');
const records = (said: Said) => `${JSON.stringify(Object.fromEntries(Object.keys(said).filter(k => said[k] !== null).map(k => [`§shop.page/${k}`, { kind: 'behavior' }])), null, 2)}\n`;
const side = (said: Said) => ({ 'manifest.json': '{"formatVersion":2,"claimsRoot":"claims"}\n', 'claims/shop/page.md': `# §shop/page — Pages\n\n${claims(said)}`, 'claims/shop/page.json': records(said) });
const baseOf = (was: Said) => ({ specExisted: true, claimsRoot: 'claims', files: Object.fromEntries(Object.entries(side(was)).map(([k, v]) => [k, createHash('sha256').update(v).digest('hex')])) });
/** A real draft: what it began from, with its hashes, and what it says now. */
function drafted(c: ReturnType<typeof chat>, was: Said, now: Said, name = 'views') {
  const files = side(was);
  for (const [rel, text] of Object.entries(files)) c.file(`base/${rel}`, text, name);
  c.file('draft.json', JSON.stringify({ format: 'sova-spec-draft/1', name, base: { specExisted: true, claimsRoot: 'claims', files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, createHash('sha256').update(v).digest('hex')])) } }), name);
  says(c, now, name);
}
const says = (c: ReturnType<typeof chat>, now: Said, name = 'views') => { for (const [rel, text] of Object.entries(side(now))) c.file(`spec/${rel}`, text, name); };
const WAS = { export: 'It exports.', print: 'It prints 3 pages.', share: 'It shares.' };

test("a turn's end keeps each promise the draft changes, with the fingerprint its landing proves; a tool call doesn't look", () => {
  const c = chat();
  c.file('agreed.md', listBy(HERE, 'x'));
  drafted(c, WAS, { export: 'It exports to a file.', print: WAS.print, share: null, copy: 'It copies.' });
  assert.deepEqual([c.check().length, c.works()[0]!.rows], [1, undefined], 'not looked at yet, which is not the same as none');
  const [, record, ...more] = c.end();
  assert.deepEqual([more.length, record!.list, record!.moreRows], [0, undefined, undefined]);
  const row = (name: string, change: string) => {
    const id = `§shop.page/${name}`, v = compareVersion(c.cwd, 'views', id)!;
    return { id, title: `The ${name}`, change, words: wordsPin(id, v.before, v.after) };
  };
  assert.deepEqual(record!.rows, [row('export', 'rewritten'), row('copy', 'added'), row('share', 'removed')]);
  assert.equal(new Set(record!.rows!.map(r => r.words)).size, 3);
  assert.doesNotMatch(JSON.stringify(record), /It exports|It copies|It shares/, 'the wording is not kept');
  for (let i = 0; i < 4; i++) { c.check(); c.end(); }
  c.reopen(); c.end();
  assert.equal(c.saved().length, 2, 'and nothing more while nothing moves, a reload included');
});

test("how many differences a promise's words call unsettled is kept, never the words, and an older copy gets it at the next turn's end", () => {
  const S = (what: string) => `It was agreed that ${what}; this is not\nsettled yet.`, c = chat();
  c.file('agreed.md', listBy(HERE, 'x'));
  drafted(c, WAS, { export: `It exports. ${S('it has a date')} And ${S('it has a logo')}`, print: `It prints. ${S('it is blue')}`, share: 'This is not settled yet.' });
  c.end();
  const open = () => Object.fromEntries(c.works()[0]!.rows!.map(r => [r.id.split('/')[1], r.open]));
  assert.deepEqual(open(), { export: 2, print: 1, share: undefined });
  assert.doesNotMatch(JSON.stringify(c.saved()), /was agreed that/);
  says(c, { export: `It exports. ${S('it has a logo')}`, print: 'It prints.', share: null });
  assert.equal(c.end().length, 2);
  assert.deepEqual(open(), { export: 1, print: undefined, share: undefined });
  // As a chat kept it before this was noted.
  const old = chat(), rows = c.works()[0]!.rows!.map(({ open: _, ...r }) => r), { list, beside } = c.works()[0]!;
  old.file('agreed.md', listBy(HERE, 'x'));
  drafted(old, WAS, { export: `It exports. ${S('it has a logo')}`, print: 'It prints.', share: null });
  old.put(SPEC_KEPT.type, { v: 1, root: old.works()[0]?.root ?? old.cwd, draft: 'views', at: 1, list, beside, rows });
  assert.equal(old.works()[0]!.rows![0]!.open, undefined);
  old.end();
  assert.equal(old.works()[0]!.rows![0]!.open, 1);
  const record = c.saved()[0]!, first = record.rows![0]!;
  // A value that makes no sense reads as none: it never costs the row, the list or the rest of the record.
  const { open: _, ...plain } = first;
  for (const [n, reads] of [[1, 1], [0], [-1], [1.5], ['1'], [true], [null], [{}]] as const) {
    const bad = { ...record, rows: [{ ...first, open: n }, first] };
    assert.deepEqual(SPEC_KEPT.parse(bad), { ...record, rows: [reads ? { ...plain, open: reads } : plain, first] }, JSON.stringify(n));
    assert.equal(bad.rows[0]!.open, n, 'what was saved is not touched');
    const edits = { rows: [{ ...first, open: n }], gone: [], sum: 'x' };
    assert.deepEqual(SPEC_KEPT.parse({ ...record, rows: undefined, edits })?.edits?.rows, [reads ? { ...plain, open: reads } : plain], 'nor in a record of what is different');
  }
});

test('an edit of the same size is seen, one that changes no promise writes nothing, a promise put back is dropped', () => {
  const c = chat(), now = { ...WAS, print: 'It prints 4 pages.' };
  c.file('agreed.md', listBy(HERE, 'x'));
  drafted(c, WAS, now);
  assert.equal(c.end().length, 1, 'the list and the rows in one record');
  const first = c.works()[0]!.rows![0]!.words;
  says(c, { ...WAS, print: 'It prints 5 pages.' });
  assert.equal(c.end().length, 2);
  assert.notEqual(c.works()[0]!.rows![0]!.words, first);
  says(c, { ...WAS, print: 'It prints 5 pages.' });
  c.file('spec/notes.txt', 'x');
  assert.equal(c.end().length, 2);
  says(c, WAS);
  assert.deepEqual([c.end().length, c.works()[0]!.rows], [3, []], 'it changes none: said, not left out');
});

test('the rows outlive the draft, a new copy of the list carries them, and a rewind drops them with the rest', () => {
  const c = chat(), now = { ...WAS, export: 'It exports to a file.' };
  c.file('agreed.md', listBy(HERE, 'x'));
  drafted(c, WAS, now);
  c.end();
  const kept = c.works()[0]!, at = c.branch.length;
  c.file('agreed.md', listBy(HERE, 'x', 'y'));
  c.check();
  assert.match(c.works()[0]!.list.text, /"y"/);
  assert.deepEqual([c.works()[0]!.rows, c.works()[0]!.rowsAt], [kept.rows, kept.rowsAt]);
  rmSync(c.draft(), { recursive: true });
  c.check(); c.end(); c.reopen(); c.end();
  assert.deepEqual(c.rows(), ['rewritten export The export']);
  // Another draft of the same name: its own rows, not the first one's.
  c.file('agreed.md', listBy(HERE, 'a second piece of work'));
  drafted(c, WAS, { ...WAS, share: 'It shares a link.' });
  c.check(); c.end();
  assert.deepEqual(c.rows(), ['rewritten share The share']);
  c.branch.length = at;
  assert.deepEqual(c.rows(), ['rewritten export The export'], 'back before it');
  c.branch.length = 0;
  assert.equal(c.rows(), undefined);
  c.end();
  assert.deepEqual([c.saved().length, c.rows()], [1, ['rewritten share The share']], 'as the draft stands now, though no file moved');
});

test('a draft half deleted, half written or without its baseline never replaces the rows, and never says all were removed', () => {
  const now = { ...WAS, export: 'It exports to a file.' };
  const kept = (spoil: (c: ReturnType<typeof chat>) => void, ends = 3) => {
    const c = chat();
    c.file('agreed.md', listBy(HERE, 'x'));
    drafted(c, WAS, now);
    c.end();
    spoil(c);
    for (let i = 0; i < ends; i++) c.end();
    return c.rows();
  };
  const same = ['rewritten export The export'];
  assert.deepEqual(kept(c => rmSync(join(c.draft(), 'spec'), { recursive: true })), same);
  assert.deepEqual(kept(c => rmSync(join(c.draft(), 'spec/manifest.json'))), same);
  assert.deepEqual(kept(c => rmSync(join(c.draft(), 'base'), { recursive: true })), same);
  assert.deepEqual(kept(c => rmSync(join(c.draft(), 'draft.json'))), same);
  assert.deepEqual(kept(c => c.file('spec/claims/shop/page.json', '{ "half')), same);
  assert.deepEqual(kept(c => c.file('base/claims/shop/page.md', 'edited by hand')), same);
  const gone = (c: ReturnType<typeof chat>) => { for (const f of ['page.md', 'page.json']) rmSync(join(c.draft(), 'spec/claims/shop', f)); };
  assert.deepEqual(kept(gone, 1), same, 'its file is gone, seen once');
  assert.deepEqual(kept(gone, 2)?.length, 4, 'and at the next turn still: really removed');
  // A promise removed from a file that stays is removed at once.
  const c = chat();
  c.file('agreed.md', listBy(HERE, 'x'));
  drafted(c, WAS, { ...WAS, share: null });
  c.end();
  assert.deepEqual(c.rows(), ['removed share The share']);
});

test('one file that can\'t be read beside others: its rows stay as they were, neither dropped nor removed, and all are kept once it reads again', () => {
  const till = '# §shop/till — Till\n\n## §shop.till/coins — Coins\n\nIt takes coins.\n', both = '{"§shop.till/coins":{"kind":"behavior"}}\n';
  for (const spoil of ['bytes', 'link'] as const) {
    const c = chat(), path = join(c.draft(), 'spec/claims/shop/till.md');
    c.file('agreed.md', listBy(HERE, 'x'));
    drafted(c, WAS, { ...WAS, export: 'It exports to a file.' });
    c.file('spec/claims/shop/till.md', till); c.file('spec/claims/shop/till.json', both);
    c.end();
    const before = known(c);
    assert.deepEqual(c.rows()!.map(r => r.split(' ')[1]), ['export', 'till', 'coins']);
    rmSync(path);
    if (spoil === 'bytes') writeFileSync(path, Buffer.from([0x23, 0xff, 0xfe])); else symlinkSync('page.md', path);
    says(c, { ...WAS, export: 'It exports to two files.', print: 'It prints 4 pages.' });
    for (let i = 0; i < 3; i++) c.end();
    c.reopen(); c.end();
    assert.deepEqual([c.saved().length, known(c)], [1, before], `${spoil}: what else changed waits too`);
    rmSync(path); writeFileSync(path, till);
    c.end();
    assert.deepEqual([known(c), c.works()[0]!.rows!.length], [whole(c), 4]);
  }
});

test('past 500 promises it says how many were left out, and a change among those is no new record', () => {
  const c = chat(), many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`p-${'abcdefghij'[i % 10]}${'abcdefghij'[Math.floor(i / 10) % 10]}${'abcdefghij'[Math.floor(i / 100)]}`, `It is ${i}.`]));
  c.file('agreed.md', listBy(HERE, 'x'));
  drafted(c, {}, many(SPEC_KEPT_ROWS));
  c.end();
  assert.deepEqual([c.works()[0]!.rows!.length, c.works()[0]!.moreRows], [SPEC_KEPT_ROWS, undefined]);
  says(c, many(SPEC_KEPT_ROWS + 12));
  c.end();
  assert.deepEqual([c.works()[0]!.rows!.length, c.works()[0]!.moreRows, c.saved().length], [SPEC_KEPT_ROWS, 12, 2]);
  says(c, { ...many(SPEC_KEPT_ROWS + 11), 'p-zzz': 'One of those left out.' });
  c.end();
  assert.equal(c.saved().length, 2);
  says(c, many(3));
  c.end();
  assert.deepEqual([c.works()[0]!.rows!.length, c.works()[0]!.moreRows], [3, undefined]);
});

const names = Array.from({ length: SPEC_KEPT_ROWS + 20 }, (_, i) => `p-${[i / 100, i / 10, i].map(x => 'abcdefghij'[Math.floor(x) % 10]).join('')}`);
/** What the draft really changes now, as it would be kept whole. */
const whole = (c: ReturnType<typeof chat>) => { const all = draftRows(c.cwd, 'views').rows; return [all.slice(0, SPEC_KEPT_ROWS).map(({ id, title, change, words }) => ({ id, title, change, words })), Math.max(0, all.length - SPEC_KEPT_ROWS)]; };
const known = (c: ReturnType<typeof chat>) => [c.works()[0]!.rows, c.works()[0]!.moreRows ?? 0];

test('after the first record only what changed is saved, and it reads back as the draft stands, in its order', () => {
  const c = chat(), few = names.slice(0, 18), was = Object.fromEntries(few.map(n => [n, 'Before.']));
  let now: Said = Object.fromEntries(few.map(n => [n, 'After.']));
  c.file('agreed.md', listBy(HERE, 'x'));
  drafted(c, was, now);
  c.end();
  assert.equal(c.saved()[0]!.rows!.length, 18);
  const step = (what: string, next: Said, kind: 'edits' | 'rows' = 'edits') => {
    says(c, now = next);
    c.reopen(); c.end();
    const last = c.saved().at(-1)!;
    assert.deepEqual([!!last.edits, !!last.rows], [kind === 'edits', kind === 'rows'], what);
    assert.deepEqual(known(c), whole(c), what);
    return last.edits!;
  };
  assert.deepEqual(step('one changed', { ...now, [few[5]!]: 'After all.' }).rows.map(r => r.id), [`§shop.page/${few[5]}`]);
  const first = { 'a-new': 'First of all.', ...now }, added = step('one new, before the others', first);
  assert.deepEqual([added.rows.length, added.rows[0]!.at, added.gone], [1, 0, []]);
  step('two new, apart', Object.fromEntries(Object.entries(now).flatMap(([k, v], i) => i === 3 || i === 9 ? [[`n-${'abcdefghij'[i]}`, 'New.'], [k, v]] : [[k, v]])));
  assert.deepEqual(step('one put back', { ...now, [few[2]!]: 'Before.' }).gone, [`§shop.page/${few[2]}`]);
  step('one removed, one changed and one new', { ...now, [few[4]!]: null, [few[7]!]: 'Again.', 'z-new': 'Last.' });
  const [one, two, ...rest] = Object.entries(now);
  assert.equal(step('two changed places', Object.fromEntries([two!, one!, ...rest])).rows.length, 1);
  step('the last one first, the first one last', Object.fromEntries([rest.at(-1)!, ...rest.slice(0, -1), two!, one!]));
  says(c, now = Object.fromEntries(Object.keys(now).map(k => [k, 'All of them again.']))); c.end();
  assert.ok(c.saved().at(-1)!.rows, 'whole where that is shorter');
  // The list between two edits carries them, and a rewind goes back to what stood there.
  const at = c.branch.length, then = known(c);
  step('one more', { ...now, [few[8]!]: 'More.' });
  c.file('agreed.md', listBy(HERE, 'x', 'y')); c.check();
  step('and one after a new list', { ...now, [few[9]!]: 'More.' });
  c.branch.length = at;
  assert.deepEqual(known(c), then);
  c.end();
  assert.deepEqual(known(c), whole(c));
});

test('two writes of one size whose times are one number in milliseconds are still two states of a file', () => {
  const at = (ns: bigint) => ({ ino: 1n, size: 3n, mtimeNs: ns, ctimeNs: ns, mtimeMs: ns / 1_000_000n, ctimeMs: ns / 1_000_000n });
  const one = 1798697125712336003n, two = one + 7n;
  assert.equal(Number(one) / 1e6, Number(two) / 1e6);
  assert.notEqual(fileStamp(at(one)), fileStamp(at(two)));
  assert.equal(fileStamp(at(one)), fileStamp(at(one)));
});

test('300 random steps of a draft, saved as edits, always read back as the draft stands', () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const base = names.slice(0, 12), id = (n: string) => `§shop.page/${n}`;
  type Row = ReturnType<typeof draftRows>['rows'][number];
  let rows: Row[] = [];
  // The rows as the draft's reader would give them, in any order: a folder's stamp needs a file to move.
  const c = chat({ changes: () => ({ rows, problems: [] }) });
  c.file('agreed.md', listBy(HERE, 'x'));
  for (let i = 0; i < 300; i++) {
    for (let k = random(3); k >= 0; k--) {
      const at = random(rows.length + 1), name = base[random(base.length)]!, there = rows.findIndex(r => r.id === id(name));
      if (there >= 0 && random(2)) { const [row] = rows.splice(there, 1); if (random(2)) rows.splice(random(rows.length + 1), 0, row!); }
      else if (there >= 0) rows[there] = { ...rows[there]!, title: `T${i}` };
      else rows.splice(at, 0, { id: id(name), title: `T${i}`, change: 'added', words: 'a'.repeat(64), file: 'f' });
    }
    c.file('spec/step.txt', String(i));
    c.end();
    assert.deepEqual(c.works()[0]!.rows, rows.map(({ id, title, change, words }) => ({ id, title, change, words })), `step ${i}`);
  }
  assert.ok(c.saved().filter(s => s.edits).length > 200);
});

test('past 500 the edits keep the left-out count and let in the next one when one goes', () => {
  const c = chat(), all = Object.fromEntries(names.map(n => [n, 'It is.']));
  c.file('agreed.md', listBy(HERE, 'x'));
  drafted(c, {}, all);
  c.end();
  assert.deepEqual(known(c), whole(c));
  for (const next of [{ ...all, [names[3]!]: null }, { ...all, [names[3]!]: null, [names[4]!]: null, [names[510]!]: 'Out of reach.' }, all, { ...all, 'z-last': 'One more.' }]) {
    says(c, next); c.end();
    assert.ok(c.saved().at(-1)!.edits, 'only what changed');
    assert.deepEqual(known(c), whole(c));
  }
  assert.equal(c.works()[0]!.moreRows, 21);
});

test('a lost record between two edits: the rows are not known, never wrong, and the next turn keeps them whole again', () => {
  const c = chat(), now = Object.fromEntries(names.slice(0, 9).map(n => [n, 'It is.']));
  c.file('agreed.md', listBy(HERE, 'x'));
  drafted(c, {}, now); c.end();
  says(c, { ...now, [names[0]!]: 'One.' }); c.end();
  says(c, { ...now, [names[0]!]: 'One.', [names[1]!]: 'Two.' }); c.end();
  assert.equal(c.saved().length, 3);
  c.branch.splice(1, 1);
  const work = c.works()[0]!;
  assert.deepEqual([work.rows, work.rowsAt, work.list.text.length > 0], [undefined, undefined, true]);
  c.end();
  assert.ok(c.saved().at(-1)!.rows);
  assert.deepEqual(known(c), whole(c));
});

test('a file that moves while the draft is read: nothing is saved of it, and the next turn keeps what then stands', () => {
  let during = () => {};
  const c = chat({ changes: (...of) => { const read = draftRows(...of); during(); return read; } });
  c.file('agreed.md', listBy(HERE, 'x'));
  drafted(c, WAS, { ...WAS, print: 'It prints 4 pages.' });
  c.end();
  const before = known(c);
  says(c, { ...WAS, print: 'It prints 5 pages.' });
  during = () => says(c, { ...WAS, print: 'It prints 6 pages.' });
  assert.equal(c.end().length, 1);
  assert.deepEqual(known(c), before);
  during = () => {};
  assert.equal(c.end().length, 2);
  assert.deepEqual(known(c), whole(c));
});

test("another chat's draft, and a copy from before rows were kept", () => {
  const c = chat();
  c.file('agreed.md', listBy(OTHER, 'theirs'));
  drafted(c, WAS, { ...WAS, share: null });
  assert.deepEqual(c.end(), []);
  const old = chat(), beside = { firstWording: false, division: false, reports: 0, check: false };
  old.put(SPEC_KEPT.type, { v: 1, root: old.cwd, draft: 'views', at: 5, list: { hash: 'a'.repeat(64), text: 'x' }, beside });
  assert.deepEqual(old.works(), [{ root: old.cwd, draft: 'views', at: 5, list: { hash: 'a'.repeat(64), text: 'x' }, beside, was: {} }], 'reads as it did');
  const more = { v: 1, root: old.cwd, draft: 'views', beside };
  old.put(SPEC_KEPT.type, { ...more, at: 7, rows: [{ id: '§shop.page/a', title: 'A', change: 'details' }] });
  old.put(SPEC_KEPT.type, { ...more, at: 9, list: { hash: 'b'.repeat(64), text: 'y' } });
  assert.deepEqual(old.works().map(w => [w.at, w.rowsAt, w.list.text, w.rows!.length]), [[9, 7, 'y', 1]], 'each says when it was saved itself');
});

// ---------------------------------------------------------------- one name, two drafts
const lists = (c: ReturnType<typeof chat>) => c.works().map(w => /"([^"]*)"/.exec(w.list.text)![1]);

test("a name used again by another chat: its list is never saved, and the first draft's copy stays", () => {
  // The code reviewer's check, as given: no draft.json, so nothing says when either was made.
  const bare = chat();
  bare.file('agreed.md', listBy(HERE, 'mine'));
  bare.check();
  rmSync(bare.draft(), { recursive: true });
  bare.file('agreed.md', listBy(OTHER, 'secret'));
  assert.equal(bare.check().length, 1);
  assert.deepEqual(lists(bare), ['mine']);
  // As the draft tool makes them, the first one touched and its rows kept.
  const c = chat(), t = Date.now();
  c.make(t - 5000, listBy(HERE, 'mine'));
  c.touch(t - 4000);
  c.end();
  rmSync(c.draft(), { recursive: true });
  c.make(t + 60_000, listBy(OTHER, 'secret'));
  for (let i = 0; i < 3; i++) { c.check(); c.end(); }
  c.reopen(); c.end();
  assert.deepEqual([c.saved().length, lists(c)], [1, ['mine']]);
  assert.doesNotMatch(JSON.stringify(c.branch), /secret/);
  // Taken over since: touched, or named in the list. Both copies are there, each its own.
  c.touch(t + 60_001);
  c.check();
  assert.deepEqual(lists(c), ['mine', 'secret']);
  const d = chat();
  d.make(t - 5000, listBy(HERE, 'mine')); d.check();
  d.make(t + 60_000, listBy(OTHER, 'theirs') + listBy(HERE, 'and mine')); d.check();
  assert.deepEqual(lists(d), ['mine', 'theirs']);
});

test('a second draft of one name by the same chat: each copy keeps its own list and rows, and a rewind to between them has only the first', () => {
  const c = chat(), t = Date.now(), says = (made: number, words: string, now: Said) => { drafted(c, WAS, now); c.make(made, listBy(HERE, words)); const j = JSON.parse(readFileSync(join(c.draft(), 'draft.json'), 'utf8')); c.file('draft.json', JSON.stringify({ ...j, base: baseOf(WAS) })); };
  says(t - 5000, 'first', { ...WAS, export: 'It exports to a file.' });
  c.end();
  const between = c.branch.length;
  rmSync(c.draft(), { recursive: true });
  says(t - 1000, 'second', { ...WAS, share: null });
  c.check(); c.end();
  c.make(t - 1000, listBy(HERE, 'second, longer'));
  c.file('draft.json', JSON.stringify({ createdAt: new Date(t - 1000).toISOString(), base: baseOf(WAS) }));
  c.end();
  assert.deepEqual(c.works().map(w => [/"([^"]*)"/.exec(w.list.text)![1], w.made, w.rows?.map(r => `${r.change} ${r.title}`)]),
    [['first', t - 5000, ['rewritten The export']], ['second, longer', t - 1000, ['removed The share']]]);
  c.branch.length = between;
  assert.deepEqual(lists(c), ['first']);
  c.end();
  assert.deepEqual(lists(c), ['first', 'second, longer'], 'and the one there now is saved again');
});

test('the same draft, whatever its list names now: a rewritten list that names only other chats is still kept by the chat that had it', () => {
  const c = chat(), t = Date.now();
  c.make(t - 5000, listBy(HERE, 'before'));
  c.check();
  c.file('agreed.md', listBy(OTHER, 'after'));
  assert.equal(c.check().length, 2);
  assert.deepEqual(lists(c), ['after']);
});

test('a copy from before a draft said when it was made: of the draft there when it was saved after that was made, else of an earlier one', () => {
  const old = (at: number) => { const c = chat(); c.put(SPEC_KEPT.type, { v: 1, root: c.cwd, draft: 'views', at, list: { hash: 'a'.repeat(64), text: listBy(HERE, 'old') }, beside: { firstWording: false, division: false, reports: 0, check: false } }); return c; };
  const same = old(500);
  same.make(400, listBy(OTHER, 'new words')); same.check();
  assert.deepEqual([lists(same), same.works()[0]!.made], [['new words'], 400], 'the same draft goes on in one copy');
  same.check(); same.end();
  assert.equal(same.works().length, 1);
  const earlier = old(300);
  earlier.make(400, listBy(OTHER, 'secret')); earlier.check();
  assert.deepEqual(lists(earlier), ['old']);
  earlier.make(400, listBy(HERE, 'mine')); earlier.check();
  assert.deepEqual(lists(earlier), ['old', 'mine']);
  const copies = earlier.works();
  assert.deepEqual([copyOf(copies, 400)?.made, copyOf(copies, 200)?.at, copyOf(copies, 350), copyOf(copies, undefined)], [400, 300, undefined, undefined]);
});

test('a draft made again with the same base and the same words is another draft: only the time it was made tells them apart', () => {
  const c = chat(), t = Date.now(), now = { ...WAS, share: null };
  const make = (made: number, by: string) => { drafted(c, WAS, now); c.make(made, listBy(by, 'same words')); };
  make(t - 5000, HERE); c.check();
  rmSync(c.draft(), { recursive: true });
  make(t + 60_000, OTHER);
  assert.equal(c.check().length, 1);
  // Its draft.json copied with its time, by hand or from a backup: taken for the first draft.
  make(t - 5000, OTHER);
  assert.equal(c.check().length, 2);
});

test("what any copy of a draft says was there stays said: whatever the later ones, or older ones that say less, no longer have", () => {
  const list = { hash: 'a'.repeat(64), text: listBy(HERE, 'x') }, bare = { firstWording: false, division: false, reports: 0, check: false }, row = { id: '§shop.page/a', title: 'A', change: 'rewritten' };
  const full = { firstWording: true, division: true, reports: 2, check: true, checkAt: 700 }, all = { promises: true, firstWording: true, division: true, reports: 2, check: true, checkAt: 700 };
  const was = (...records: object[]) => { const c = chat(); records.forEach((r, i) => c.put(SPEC_KEPT.type, { v: 1, root: c.cwd, draft: 'views', at: i + 10, ...(i ? {} : { list }), beside: bare, ...r })); return c.works().map(w => w.was); };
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
  // A rewind takes the copies after it along.
  const c = chat(); c.file('agreed.md', listBy(HERE, 'x')); c.check();
  const at = c.branch.length;
  c.file('reports/check.md', 'x'); c.file('reports/ann.md', 'x'); c.check(); rmSync(join(c.draft(), 'reports'), { recursive: true }); c.check(); c.check();
  assert.deepEqual([c.works()[0]!.beside.check, c.works()[0]!.was.check, c.works()[0]!.was.reports], [false, true, 1]);
  c.branch.length = at;
  assert.deepEqual(c.works()[0]!.was, {});
});

// ---------------------------------------------------------------- a spec below the chat's folder
test("a list in a spec below the chat's folder or worktree is kept where the chat's record says it worked, and nowhere else", () => {
  // The code reviewer's check, as given.
  const c = chat(), shop = join(c.cwd, 'apps/shop');
  c.file('agreed.md', listBy(HERE, 'in the shop'), 'views', shop);
  assert.deepEqual(c.end(), [], 'no search of the disk');
  c.touch(1, 'views', shop);
  assert.equal(c.end().length, 1);
  assert.deepEqual([c.works()[0]!.root, lists(c)], [shop, ['in the shop']]);
  for (let i = 0; i < 3; i++) { c.check(); c.end(); }
  assert.equal(c.saved().length, 1);
  // Whose it is, as anywhere.
  c.make(100, listBy(OTHER, 'secret'), 'theirs', shop);
  assert.equal(c.end().length, 1);
  // In a worktree it tracks; not in one it dropped, nor in a folder that is neither.
  const tree = join(root, 'deep'), gone = join(root, 'deep-dropped'), out = join(root, 'elsewhere');
  const d = chat({ trees: [{ path: tree }, { path: gone, status: 'dropped' }] });
  for (const at of [tree, gone, out]) { d.make(100, listBy(HERE, at === tree ? 'kept' : 'secret'), 'views', join(at, 'apps/shop')); d.touch(200, 'views', join(at, 'apps/shop')); }
  d.make(100, '- A1. You said (ab12cd34): "no header".\n', 'headless', join(tree, 'apps/shop'));
  assert.deepEqual(d.end().map(k => k.draft).sort(), ['headless', 'views']);
  assert.doesNotMatch(JSON.stringify(d.branch), /secret/);
});

test('links are never followed, and nothing thrown reaches the chat', () => {
  const outside = join(root, 'outside');
  mkdirSync(join(outside, 'views'), { recursive: true });
  writeFileSync(join(outside, 'views/agreed.md'), listBy(HERE, 'linked'));
  const byFile = chat(), byDraft = chat(), byDrafts = chat();
  mkdirSync(byFile.draft(), { recursive: true });
  symlinkSync(join(outside, 'views/agreed.md'), join(byFile.draft(), 'agreed.md'));
  mkdirSync(join(byDraft.draft(), '..'), { recursive: true });
  symlinkSync(join(outside, 'views'), byDraft.draft());
  mkdirSync(join(byDrafts.cwd, '.sova/spec'), { recursive: true });
  symlinkSync(outside, join(byDrafts.cwd, '.sova/spec/drafts'));
  for (const c of [byFile, byDraft, byDrafts]) assert.deepEqual(c.check(), []);
  const c = chat();
  c.file('agreed.md', listBy(HERE, 'x'));
  assert.doesNotThrow(() => new KeptLists().check(c.ctx, { append() { throw Error('full disk'); } }));
});

test('64 KB, cut at a line end; a longer line gives what fits, never half a character', () => {
  const line = `- A1. ${'é'.repeat(50)}\n`;
  const long = line.repeat(Math.ceil(SPEC_KEPT_BYTES / Buffer.byteLength(line)) + 3);
  const cut = cutList(long);
  assert.ok(cut.cut && Buffer.byteLength(cut.text) <= SPEC_KEPT_BYTES);
  assert.ok(long.startsWith(`${cut.text}\n`) && cut.text.endsWith('é'), 'ends with a whole line');
  assert.ok(Buffer.byteLength(cut.text) + Buffer.byteLength(line) > SPEC_KEPT_BYTES - 1, 'and no line that fits is left out');
  const exact = 'x'.repeat(SPEC_KEPT_BYTES);
  assert.deepEqual([cutList(exact), cutList(`${exact}\nmore`), cutList('é')], [{ text: exact }, { text: exact, cut: true }, { text: 'é' }]);
  for (const pad of ['', 'x']) {
    const one = cutList(pad + 'é'.repeat(SPEC_KEPT_BYTES));
    assert.ok(one.cut && one.text.length > 1000 && !one.text.includes('\ufffd') && Buffer.byteLength(one.text) <= SPEC_KEPT_BYTES);
  }
  const c = chat();
  c.file('agreed.md', listBy(HERE, 'x') + long);
  c.check();
  assert.equal(c.saved()[0]!.list!.cut, true);
  // A change past the cut is still a change: the copy says when the list last stood like this.
  appendFileSync(join(c.draft(), 'agreed.md'), 'tail\n');
  c.check(); c.check();
  assert.equal(c.saved().length, 2);
});

test('a chat with no list, and one whose project went away, save nothing', () => {
  const c = chat();
  c.file('draft.json', '{}');
  c.file('reports/check.md', 'x');
  assert.deepEqual(c.check(), []);
  renameSync(c.cwd, `${c.cwd}-gone`);
  assert.deepEqual(c.check(), []);
});
