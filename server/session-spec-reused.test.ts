// One draft name used twice in one folder, by two chats or by one, as the Spec tab shows it: whose list it is, from the
// draft there now or from the chat's copy (§app.subagents-pane/spec-tab-agreed, -kept). Such copies are from before a work had a record: session-spec-recorded.test.ts has the tab over records.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import type { HEntry } from '../shared/harness';
import type { LedgerFact, LineBy } from '../shared/spec-ledger';
import { scratchRoot } from './test-scratch';

const root = scratchRoot('session-spec-reused-');
after(() => rmSync(root, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = join(root, 'agent');
const { liveSessionSpec, readSessionSpec } = await import('./session-spec');
const { copiesToSave } = await import('./spec-kept-copies.test.helper');
const { stateView } = await import('./harness/state-view');
const { SPEC_HISTORY, SPEC_KEPT, WORKTREES } = await import('./harness/state-kinds');
const { store } = await import('./spec-work/works');

const HERE = '019a0000-0000-7000-8000-00000000abcd', OTHER = '019a0000-0000-7000-8000-00000000beef', P = '§app.page/export', Q = '§app.page/print', T0 = Date.UTC(2026, 11, 1, 9);
const put = (file: string, text: string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
const list = (chat: string, words: string) => `Replies are message ids in chat ${chat}.\n\n- A1. You said (ab12cd34): "${words}".\n`;
const MANIFEST = '{"formatVersion":2,"claimsRoot":"claims"}\n', RECORDS = JSON.stringify({ [P]: { kind: 'behavior' }, [Q]: { kind: 'behavior' } });
const claims = (exports: string, prints: string) => `# §app/page — Pages\n\n## ${P} — Export\n\n${exports}\n\n## ${Q} — Print\n\n${prints}\n`;
let n = 0;
/** One chat over a real folder: its record, what such a chat saved at a turn's end before there were records, and what its tab says. */
function chat(trees?: string[]) {
  const cwd = join(root, `p${++n}`), entries: { customType: string; data: unknown }[] = [];
  mkdirSync(cwd);
  const file = join(root, 'agent/sessions/--p--', `2026-12-01T09-00-00-000Z_${n}.jsonl`);
  const dir = (at = cwd) => join(at, '.sova/spec/drafts/views');
  const add = (customType: string, data: unknown) => { entries.push({ customType, data }); };
  if (trees) add(WORKTREES.type, { version: 1, trees: trees.map(path => ({ path, branch: 'feat/x', base: 'a'.repeat(40), status: 'active', session: HERE, how: 'created', at: 1 })) });
  const deps = { ...liveSessionSpec, listSessions: async () => [], projects: () => [{ id: 'p', root: cwd, name: 'Shop' }], titles: async () => new Map<string, string>(), endReview: () => true } as typeof liveSessionSpec;
  const extra: object[] = [];
  const written = () => {
    const calls = entries.map((_, i) => ({ type: 'toolCall', id: `c${i}`, name: 'edit', arguments: {} }));
    const lines = [{ type: 'message', message: { role: 'assistant', content: calls } }, ...extra, ...entries.map(e => ({ type: 'custom', ...e }))];
    put(file, [{ type: 'session', version: 3, id: HERE, timestamp: new Date(T0).toISOString(), cwd }, ...lines.map((l, i) => ({ id: `e${i}`, parentId: i ? `e${i - 1}` : null, timestamp: new Date(T0 + i).toISOString(), ...l }))].map(l => JSON.stringify(l)).join('\n') + '\n');
    return file;
  };
  return {
    cwd, dir,
    make(made: number, by: string, words: string, at = cwd) {
      rmSync(dir(at), { recursive: true, force: true });
      put(join(dir(at), 'draft.json'), JSON.stringify({ format: 'sova-spec-draft/1', name: 'views', createdAt: new Date(made).toISOString(), base: { specExisted: false, files: {} } }));
      put(join(dir(at), 'agreed.md'), list(by, words));
    },
    /** Something Sova recorded of the draft there, which gets its work's identity by it. */
    async recorded(work: string, fact: LedgerFact, by: LineBy = { role: 'chat', session: 'its-chat', chat: 'its-chat', name: 'Chat' }) {
      const file = join(dir(), 'draft.json'), json = JSON.parse(readFileSync(file, 'utf8'));
      put(file, JSON.stringify({ ...json, work }));
      return store.locked([work], () => store.append(work, fact, by, { draft: 'views', made: json.createdAt }));
    },
    /** What the draft there changes: the words of P and Q now, over what both were when it was made. */
    words(exports: string, prints: string, before: [string, string] = ['It exports.', 'It prints.'], tree = cwd) {
      const base = { 'manifest.json': MANIFEST, 'claims/app/page.md': claims(...before), 'claims/app/page.json': RECORDS }, file = join(dir(tree), 'draft.json');
      for (const [rel, text] of Object.entries(base)) for (const at of ['base', 'spec']) put(join(dir(tree), at, rel), text);
      put(join(dir(tree), 'spec/claims/app/page.md'), claims(exports, prints));
      const { base: _, ...draft } = JSON.parse(readFileSync(file, 'utf8'));
      put(file, JSON.stringify({ ...draft, base: { specExisted: true, claimsRoot: 'claims', files: Object.fromEntries(Object.entries(base).map(([rel, text]) => [rel, createHash('sha256').update(text).digest('hex')])) } }));
    },
    /** A change or a review on record, with the versions it was of. */
    record(at: number, data: Record<string, unknown>) { add(SPEC_HISTORY.type, { root: cwd, id: P, title: 'Export', callId: `c${entries.length}`, draft: 'views', at, revision: `v${at}`, ...data }); },
    entries, deps, extra, path: file,
    async opened(id: string) {
      const path = written(), view = await readSessionSpec(path, deps);
      assert.ok(view.read === 'ok');
      const row = view.groups.flatMap(g => g.rows).find(row => row.id === id), detail = row && await readSessionSpec(path, deps, row.key);
      assert.ok(!detail || detail.read === 'ok');
      return { row, detail: detail?.read === 'ok' ? detail : undefined, view };
    },
    touch(at: number, where = cwd) { add(SPEC_HISTORY.type, { kind: 'change', id: P, root: where, title: 'Export', callId: `c${entries.length}`, draft: 'views', at, revision: `v${at}`, change: 'rewritten', before: 'Old.', after: 'New.' }); },
    turnEnds() {
      const state = stateView(entries.map((e, i): HEntry => ({ id: `s${i}`, parentId: null, kind: 'state', key: e.customType, data: e.data }) as HEntry));
      for (const copy of copiesToSave({ session: HERE, cwd, state })) add(SPEC_KEPT.type, copy);
    },
    /** Each block's source and its list's words, opened as the page opens it. */
    async tab() {
      const path = written(), view = await readSessionSpec(path, deps);
      assert.ok(view.read === 'ok');
      const works = view.groups.flatMap(g => g.works ?? []).filter(w => w.agreed.state !== 'none');
      const shown = await Promise.all(works.map(async w => {
        const part = await readSessionSpec(path, deps, { part: 'agreed', work: w.key });
        return `${w.source}: ${part.read === 'ok' && part.part === 'agreed' ? part.blocks.flatMap(b => b.kind === 'line' ? [/"([^"]*)"/.exec(b.text)![1]] : []).join() : 'not read'}`;
      }));
      return { shown, all: JSON.stringify(view), view };
    },
  };
}

test("another chat's draft under a name this chat used: its list is not shown, and this chat's own is, from its copy", async () => {
  const c = chat(), t = Date.now();
  c.make(t - 9000, HERE, 'mine'); c.touch(t - 8000); c.turnEnds();
  assert.deepEqual((await c.tab()).shown, ['files: mine']);
  c.make(t + 60_000, OTHER, 'secret');
  put(join(c.dir(), 'reports/check.md'), 'All read.\n');
  c.turnEnds();
  const seen = await c.tab();
  assert.deepEqual([seen.shown, seen.view.groups[0]!.works![0]!.review], [['kept: mine'], undefined], "nor is anything beside it the first draft's");
  // Without a copy of its own there is nothing of that draft to show.
  const bare = chat();
  bare.touch(t - 8000); bare.make(t, OTHER, 'secret');
  assert.deepEqual((await bare.tab()).shown, []);
  // Taken over: from the first touch, or its own header.
  bare.touch(t + 1);
  assert.deepEqual((await bare.tab()).shown, ['files: secret']);
  c.touch(t + 60_001); c.turnEnds();
  assert.deepEqual((await c.tab()).shown, ['files: secret']);
  rmSync(c.dir(), { recursive: true });
  assert.deepEqual((await c.tab()).shown, ['kept: secret'], 'one block for a name: the draft kept last');
});

test("a second draft of one name by the same chat: the one there shows, once it is gone its copy does, and a rewind shows the first again", async () => {
  const c = chat(), t = Date.now();
  c.make(t - 9000, HERE, 'first'); c.turnEnds();
  c.make(t - 1000, HERE, 'second');
  assert.deepEqual((await c.tab()).shown, ['files: second'], 'before its own copy is there too');
  c.turnEnds();
  rmSync(c.dir(), { recursive: true });
  assert.deepEqual((await c.tab()).shown, ['kept: second']);
});

test("where neither draft says when it was made, another chat's list still leaves this chat's own copy in view", async () => {
  const c = chat(), undated = (by: string, words: string) => { rmSync(c.dir(), { recursive: true, force: true }); put(join(c.dir(), 'agreed.md'), list(by, words)); };
  undated(HERE, 'mine'); c.turnEnds();
  undated(OTHER, 'secret'); c.turnEnds();
  const seen = await c.tab();
  assert.deepEqual(seen.shown, ['kept: mine']);
  assert.ok(!seen.all.includes('secret'));
});

test("only the list's file gone or blank: the block stays, with this chat's own copy of that very draft's list, until the file can be read again", async () => {
  const c = chat(), t = Date.now(), file = join(c.dir(), 'agreed.md'), WANTS = `${list(HERE, 'mine')}\n## Needs you\n\n- A header row?\n`;
  c.deps.mode = () => ({ mode: 'x', minorModes: ['spec', 'align'] }) as never;
  const seen = async () => { const { shown, view } = await c.tab(), w = view.groups[0]?.works?.[0]; return [shown, w?.agreed.state, !!w?.keptAt, w?.review?.state === 'owed' || undefined, w?.was && Object.keys(w.was), view.needs.map(need => need.kind)]; };
  c.make(t - 9000, HERE, 'mine'); c.words('It exports a file.', 'It prints.'); put(file, WANTS); put(join(c.dir(), 'first-wording/claims/app/page.md'), claims('It exports.', 'It prints.'));
  assert.deepEqual(await seen(), [['files: mine'], 'ok', false, true, undefined, ['waiting']], 'before anything was kept');
  c.turnEnds();
  const own = [['files: mine'], 'ok', false, true, ['promises', 'firstWording'], ['waiting']], fromCopy = [['files: mine'], 'ok', true, undefined, ['promises', 'firstWording'], []];
  assert.deepEqual(await seen(), own);
  for (const spoil of [() => rmSync(file), () => put(file, ''), () => put(file, ' \n\n')]) {
    spoil();
    assert.deepEqual(await seen(), fromCopy);
    c.turnEnds();
    assert.deepEqual(await seen(), fromCopy, 'and nothing is saved over the copy');
    put(file, WANTS);
    assert.deepEqual(await seen(), own, 'back again');
  }
  // One that can't be read says so, and what was kept of it still says that it was there.
  rmSync(file); mkdirSync(file);
  assert.deepEqual(await seen(), [['files: not read'], 'unreadable', false, true, ['promises', 'firstWording'], []]);
  // A folder being deleted, whichever of its files goes first; then the folder itself.
  rmSync(file, { recursive: true });
  for (const order of [['agreed.md', 'draft.json', 'spec', 'first-wording', 'base', '.'], ['draft.json', 'spec', 'agreed.md', 'base', 'first-wording', '.']]) {
    c.make(t - 9000, HERE, 'mine'); c.words('It exports a file.', 'It prints.'); put(join(c.dir(), 'first-wording/claims/app/page.md'), claims('It exports.', 'It prints.'));
    for (const part of order) {
      rmSync(join(c.dir(), part), { recursive: true });
      const { shown, view } = await c.tab(), work = view.groups[0]!.works![0]!;
      // With its draft.json gone first the folder's own block says so, and what was kept has a line beside it.
      const own = existsSync(join(c.dir(), 'draft.json')), lost = !own && existsSync(join(c.dir(), 'agreed.md')), { made, was } = lost ? work.earlier![0]! : work;
      assert.deepEqual([shown, work.lost, made, was], [[own || lost ? 'files: mine' : 'kept: mine'], lost || undefined, new Date(t - 9000).toISOString(), { promises: true, firstWording: true }], part);
      if (lost) assert.deepEqual([work.made, work.was, work.review, work.landed, work.steps], [undefined, undefined, undefined, undefined, undefined], 'nothing of it is the folder\u2019s own');
    }
  }
});

test("a list's file that is gone is never made up for by another draft's copy, nor another chat's draft by this one's", async () => {
  const t = Date.now(), bare = async (c: ReturnType<typeof chat>) => { rmSync(join(c.dir(), 'agreed.md')); return (await c.tab()).shown; };
  // A later draft of the name, this chat's own or another's: the earlier one is what it was, a block kept.
  for (const by of [HERE, OTHER]) {
    const c = chat();
    c.make(t - 9000, HERE, 'first'); c.turnEnds();
    c.make(t + 60_000, by, 'second');
    if (by === HERE) c.touch(t + 60_001);
    assert.deepEqual(await bare(c), ['kept: first'], by);
  }
  const theirs = chat();
  theirs.make(t - 9000, OTHER, 'secret'); theirs.turnEnds();
  assert.deepEqual(await bare(theirs), []);
  // A copy that doesn't say when its draft was made: of this one when it was saved after this one was made.
  for (const [made, shown] of [[t - 9000, 'files: mine'], [t + 60_000, 'kept: mine']] as const) {
    const c = chat();
    c.make(t - 9000, HERE, 'mine'); c.turnEnds();
    for (const e of c.entries) delete (e.data as { made?: number }).made;
    c.make(made, HERE, 'mine');
    assert.deepEqual(await bare(c), [shown]);
  }
});

test("a folder of a name this chat used, with neither a time nor a list in it, may be another chat's: nothing in it is read", async () => {
  const c = chat(), t = Date.now();
  c.make(t - 9000, HERE, 'mine'); c.words(OPEN, 'It prints.'); c.extra.push(cardAt(t - 8000, YES)); c.turnEnds();
  rmSync(c.dir(), { recursive: true });
  const { view: { groups: gone } } = await c.tab();
  // What another chat's draft of the name holds, as it is being deleted or was never whole.
  put(join(c.dir(), 'reports/division.md'), `- ${P} — nobody, secret\n`); put(join(c.dir(), 'reports/ann.md'), `# Report: secret\n\n## ${P}\n**Met**: yes\n`); put(join(c.dir(), 'reports/check.md'), 'secret\n');
  put(join(c.dir(), 'spec/manifest.json'), MANIFEST); put(join(c.dir(), 'spec/claims/app/page.md'), claims('It says secret.', 'It prints.')); put(join(c.dir(), 'spec/claims/app/page.json'), JSON.stringify({ [P]: { kind: 'behavior', decisions: [{ id: 'dec_1' }] } }));
  for (const blank of [undefined, '', '\n']) {
    if (blank !== undefined) put(join(c.dir(), 'agreed.md'), blank);
    const { shown, all, view } = await c.tab();
    assert.deepEqual([shown, view.groups, view.needs], [['kept: mine'], gone, []]);
    assert.ok(!all.includes('secret'));
  }
});

test("while the list's file is missing, what only the user can settle still shows: a review, a stopped worker and a promise nobody has", async () => {
  const c = chat(), t = Date.now(), { wordsOnly } = await import('./spec-comparison');
  c.deps.endReview = () => false; c.deps.review = async () => 'current';
  c.make(t - 9000, HERE, 'mine'); c.words('It exports a file.', 'It prints in blue.');
  put(join(c.dir(), 'agreed.md'), `${list(HERE, 'mine')}\n## Needs you\n\n- A header row?\n`); 
  await c.recorded('wk_missing', { kind: 'nobody', root: c.cwd, promise: Q, why: 'Nobody has a printer' });
  await c.recorded('wk_missing', { kind: 'result', root: c.cwd, items: [{ said: 'stopped', line: 'A1', question: 'Which size?' }] }, { role: 'worker', session: 'w-2', chat: 'its-chat', name: 'coordinator', worker: 'ag_02' });
  const now = (await liveSessionSpec.compare(c.cwd, 'views', P))!;
  c.record(t - 8000, { ...REVIEW, revision: now.revision, words: wordsOnly(P, now.after) });
  c.turnEnds();
  const seen = async () => {
    const { needs, groups: [group] } = (await c.tab()).view, stop = needs.find(need => need.kind === 'stopped');
    assert.deepEqual([stop?.work, stop?.group], [group!.works![0]!.key, group!.key], 'the stop says which work it is about');
    return needs.map(need => `${need.kind} ${need.id ?? need.line ?? ''}`.trim()).sort();
  };
  assert.deepEqual(await seen(), [`nobody ${Q}`, `stale ${P}`, 'stopped A1', 'waiting']);
  rmSync(join(c.dir(), 'agreed.md'));
  assert.deepEqual(await seen(), [`nobody ${Q}`, `stale ${P}`, 'stopped A1']);
});

test("a list in a spec below the chat's folder, or below its worktree, is shown and is still there once the folder went", async () => {
  for (const inTree of [false, true]) {
    const tree = join(root, `tree${n}`), c = chat(inTree ? [tree] : undefined), t = Date.now(), shop = join(inTree ? tree : c.cwd, 'apps/shop');
    c.make(t - 9000, HERE, 'in the shop', shop); c.touch(t - 8000, shop); c.turnEnds();
    const there = await c.tab();
    assert.deepEqual(there.shown, ['files: in the shop']);
    assert.ok(!there.all.includes(root), 'no path on the wire');
    rmSync(inTree ? tree : join(c.cwd, 'apps'), { recursive: true });
    const gone = await c.tab();
    assert.deepEqual(gone.shown, ['kept: in the shop']);
    assert.ok(!gone.all.includes(root));
  }
});

const CHANGE = { kind: 'change', change: 'rewritten', before: `## ${P} — Export\n\nIt exports.\n`, after: `## ${P} — Export\n\nIt exports a file.\n` };
const REVIEW = { kind: 'review', outcome: 'stale', reason: 'r', files: ['a.ts'], digest: '1'.repeat(64) };
/** The promises of the block as the tab lists them, with what each is. */
const listed = (view: { groups: { rows: { id: string; read?: string; drafts: { change?: string }[] }[] }[] }) => view.groups.flatMap(g => g.rows.map(r => `${r.id.split('/')[1]}: ${r.drafts.map(d => d.change).join() || r.read}`));
/** A chat whose first draft changed P, and whose second, of the same name, changes Q. */
function twice(o: { list?: false; undated?: true } = {}) {
  const c = chat(), t = Date.now(), first = t - 9000, second = t - 1000;
  c.make(first, HERE, 'first'); c.words('It exports a file.', 'It prints.');
  c.record(first + 10, CHANGE); c.record(first + 20, REVIEW); c.turnEnds();
  const kept = c.entries.length;
  c.make(second, HERE, 'second'); c.words('It exports a file.', 'It prints in blue.', ['It exports a file.', 'It prints.']);
  if (o.list === false) rmSync(join(c.dir(), 'agreed.md'));
  if (o.undated) { const file = join(c.dir(), 'draft.json'), { createdAt: _, ...draft } = JSON.parse(readFileSync(file, 'utf8')); put(file, JSON.stringify(draft)); }
  return { c, first, second, kept };
}

test("a promise only an earlier draft of the same name changed is no row of the later one's, there or gone, and asks nothing", async () => {
  const { c } = twice(), card = { type: 'message', timestamp: new Date().toISOString(), message: { role: 'toolResult', toolCallId: 'x', toolName: 'align', content: [], details: { v: 1, changes: [], line: '', doc: { id: 'al_1', title: '1 place where this work differs from what you agreed', summary: 's', findings: [], approach: [], rejected: [], phase: 'open', next: { f: 0, a: 0, x: 0, q: 1 }, rev: 1, createdAt: new Date(T0).toISOString(), updatedAt: new Date(T0).toISOString(), differences: { draft: 'views' },
    questions: [{ id: 'q1', topic: 'Name', ask: 'Add it?', spec: P, options: [{ label: 'Add', tradeoff: 't' }, { label: 'Leave', tradeoff: 't' }], recommendation: { choice: 'Add', why: 'w' } }] } } } };
  c.extra.push(card);
  for (const gone of [false, true]) {
    if (gone) { c.turnEnds(); rmSync(c.dir(), { recursive: true }); }
    const { view, row } = await c.opened(P);
    assert.deepEqual([listed(view), row, view.needs], [['print: rewritten'], undefined, []], gone ? 'gone' : 'there');
    const asked = view.groups[0]!.works![0]!.differing!.list;
    assert.deepEqual([asked.length, asked[0]!.row], [1, undefined], 'nor is it a place to go to');
  }
});

test("a later draft that lost its own draft.json has none of the earlier one's promises as rows, and asks nothing of what was recorded before; put back, it is as it was", async () => {
  const c = chat(), t = Date.now(), file = join(c.dir(), 'draft.json');
  c.make(t - 9000, HERE, 'first');
  c.words('It exports twice.', 'It prints.');
  c.touch(t - 8000);
  c.record(t - 7000, { kind: 'review', outcome: 'stale', reason: 'Old words.', files: [] });
  c.turnEnds();
  c.make(t - 4000, HERE, 'second');
  c.words('It exports.', 'It prints twice.');
  c.record(t - 3000, { kind: 'change', id: Q, title: 'Print', change: 'rewritten', before: 'It prints.', after: 'It prints twice.' });
  c.turnEnds();
  const says = async () => { const { view } = await c.tab(), g = view.groups[0]!; return [g.rows.map(r => r.id), g.works?.map(w => [!!w.lost, w.earlier?.length ?? 0]), view.needs.map(x => [x.kind, x.id])]; };
  const whole = await says(), kept = readFileSync(file, 'utf8');
  assert.deepEqual(whole, [[Q], [[false, 1]], []]);
  for (const lose of [() => rmSync(file), () => writeFileSync(file, '{ not json')]) {
    lose();
    assert.deepEqual(await says(), [[], [[true, 2]], []]);
    writeFileSync(file, kept);
    assert.deepEqual(await says(), whole);
  }
});
test('one that was also read is still listed as read, with the earlier change in its history', async () => {
  const { c } = twice(), answer = { root: c.cwd, id: P };
  c.extra.push({ type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id: 'r1', name: 'spec', arguments: { op: 'read', id: P, root: c.cwd } }] } },
    { type: 'message', message: { role: 'toolResult', toolCallId: 'r1', toolName: 'spec', isError: true, content: [{ type: 'text', text: JSON.stringify(answer) }] } });
  const { row, detail } = await c.opened(P);
  assert.deepEqual([row!.read, row!.drafts, detail!.events.map(e => e.kind)], ['failed', [], ['failed', 'change', 'review']]);
});

test('a rewind to before the later draft was kept brings the earlier one back, with what was recorded in it', async () => {
  const { c, kept } = twice();
  c.turnEnds(); rmSync(c.dir(), { recursive: true });
  assert.deepEqual(listed((await c.opened(P)).view), ['print: rewritten']);
  c.entries.length = kept;
  assert.deepEqual([(await c.tab()).shown, listed((await c.opened(P)).view)], [['kept: first'], ['export: rewritten']]);
});

test('without a list, and where the draft does not say when it was made, every change of that name still counts', async () => {
  for (const o of [{ list: false }, { undated: true }] as const) {
    const { view, detail } = await twice(o).c.opened(P);
    assert.ok(listed(view).some(row => row.startsWith('export: ')), JSON.stringify(o));
    assert.deepEqual(detail!.events.map(e => e.kind), ['change', 'review']);
  }
});

test('what was recorded in the very moment the draft was made is that draft\'s, and a review of the official promise is nobody\'s earlier draft', async () => {
  const c = chat(), t = Date.now() - 5000;
  c.make(t, HERE, 'only'); c.words('It exports a file.', 'It prints.');
  c.record(t, CHANGE); c.record(t, { kind: 'intent', reason: 'at once', revision: `v${t}` });
  c.record(t - 1000, { ...REVIEW, id: Q, title: 'Print', draft: undefined, outcome: 'unchanged' });
  const { row, detail, view } = await c.opened(P), official = view.groups[0]!.rows.find(r => r.id === Q)!;
  assert.deepEqual([row!.drafts[0]!.change, detail!.drafts[0]!.reason], ['rewritten', 'at once']);
  assert.deepEqual([official.drafts.length, official.drafts[0]!.draft, official.drafts[0]!.review], [1, undefined, 'never'], 'its review is still there');
  assert.equal((await c.opened(Q)).detail!.events.length, 1);
});

test("a promise both drafts changed: the earlier one's landing, review and reason stay in its history and say nothing of the later draft", async () => {
  const c = chat(), t = Date.now();
  c.make(t - 9000, HERE, 'first'); c.words('It exports a file.', 'It prints.');
  c.record(t - 8000, { ...CHANGE, pin: 'first' }); c.record(t - 7990, { kind: 'intent', reason: 'the first reason' }); c.record(t - 7980, REVIEW); c.turnEnds();
  c.make(t - 1000, HERE, 'second');
  // The later draft's change is by shell: on nobody's record.
  c.words('It exports two files.', 'It prints.', ['It exports a file.', 'It prints.']);
  // The first version landed, by its own fingerprint; nothing else did.
  c.deps.landings = () => async (_: string, __: string, event: object) => 'pin' in event && event.pin === 'first' ? 'landed' : 'unknown';
  const says = async (what: string) => {
    const { row, detail, view } = await c.opened(P), [d] = detail!.drafts;
    assert.deepEqual([row!.drafts.length, d!.landing, d!.review, d!.reason, view.needs], [1, 'unknown', 'never', undefined, []], what);
    assert.deepEqual(detail!.events.map(e => e.kind), ['change', 'intent', 'review'], 'its history has them all');
  };
  await says('there');
  c.turnEnds(); rmSync(c.dir(), { recursive: true });
  await says('gone');
  // The later draft's rows couldn't be read when the chat kept it: all that is known of P is that the earlier version landed.
  const last = c.entries.filter(e => e.customType === 'sova-spec-kept').at(-1)!, { rows: _, edits: __, ...rest } = last.data as Record<string, unknown>;
  last.data = rest;
  const { row, view } = await c.opened(P);
  assert.equal(view.groups[0]!.works![0]!.source, 'kept');
  assert.ok(!row || row.drafts.every(d => d.landing !== 'landed'), 'no rows kept');
});

test("whoever changed or reviewed a promise in the earlier draft isn't named for the later one, nor did that answer a review of the official promise", async () => {
  const c = chat(), t = Date.now(), worker = join(root, 'agent/sessions/--p--', `worker-${n}.jsonl`);
  c.make(t - 9000, HERE, 'first'); c.words('It exports a file.', 'It prints.');
  c.record(t - 8500, { ...REVIEW, draft: undefined });
  const event = (at: number, data: object) => ({ type: 'custom', customType: SPEC_HISTORY.type, data: { root: c.cwd, id: P, title: 'Export', callId: 'w1', draft: 'views', at, revision: 'w', ...data } });
  put(worker, [{ type: 'session', version: 3, id: OTHER, timestamp: new Date(T0).toISOString(), cwd: c.cwd }, ...[{ type: 'custom', customType: 'subagents-worker-session', data: { v: 1 } },
    { type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id: 'w1', name: 'edit', arguments: {} }] } }, event(t - 8000, CHANGE), event(t - 7000, { ...REVIEW, outcome: 'updated' })].map((e, i) => ({ id: `w${i}`, parentId: i ? `w${i - 1}` : null, timestamp: new Date(T0 + i).toISOString(), ...e }))].map(l => JSON.stringify(l)).join('\n') + '\n');
  c.extra.push({ type: 'custom', customType: 'subagents-worker-manifest', data: { v: 1, kind: 'worker-manifest', workerId: 'ag_01', backend: 'pi', at: 1, name: 'Ann', ref: { v: 1, backend: 'pi', kind: 'pi-session-file', locator: worker } } });
  const said = async () => (await c.opened(P)).row!.drafts.map(d => [d.draft, d.workers]);
  assert.deepEqual(await said(), [['views', ['Ann']]]);
  c.make(t - 1000, HERE, 'second'); c.words('It exports two files.', 'It prints.', ['It exports a file.', 'It prints.']);
  assert.deepEqual((await said()).sort(), [['views', undefined], [undefined, undefined]].sort());
});

const OPEN = 'It exports a file. It was agreed that export writes CSV; this is not settled yet.', BUILT = 'It exports a file.';
/** One revision of a card of differences on P, and one done mark of the chat's branch. */
const YES = { decision: { id: 'dec_1', text: 'Leave', ask: 'Add it?', basis: 'stated', recordedBy: 'agent', at: new Date(T0).toISOString(), chosenOption: 'Leave' } };
const cardAt = (at: number, q: object = {}, id = 'al_1') => ({ type: 'message', timestamp: new Date(at).toISOString(), message: { role: 'toolResult', toolCallId: `x${at}`, toolName: 'align', content: [], details: { v: 1, changes: [], line: '', doc: { id, title: '1 place where this work differs from what you agreed', summary: 's', findings: [], approach: [], rejected: [], phase: 'open', next: { f: 0, a: 0, x: 0, q: 1 }, rev: 1, createdAt: new Date(T0).toISOString(), updatedAt: new Date(T0).toISOString(), differences: { draft: 'views' },
  questions: [{ id: 'q1', topic: 'Name', ask: 'Add it?', spec: P, options: [{ label: 'Add', tradeoff: 't' }, { label: 'Leave', tradeoff: 't' }], recommendation: { choice: 'Add', why: 'w' }, ...q }] } } } });
const markAt = (at: number, path: string, unchecked?: string) => ({ type: 'message', timestamp: new Date(at).toISOString(), message: { role: 'toolResult', toolCallId: `m${at}`, toolName: 'worktree', content: [], details: { mark: { action: 'done', branch: 'feat/x', commit: 'c'.repeat(40), state: 'ready', ...(unchecked ? { unchecked } : {}) }, trees: [{ path, branch: 'feat/x' }] } } });
/** The first landing of each draft made before it and, asked so, before the next one was, at these times. */
const landsAt = (c: ReturnType<typeof chat>, ...times: number[]) => { c.deps.landings = () => Object.assign(async () => 'unknown' as const, { first: async (_: string, __: string, ___: string, ____: string, made?: number, before = Infinity) => { const at = times.find(t => t >= (made ?? 0) && t < before); return at === undefined ? undefined : { target: 'master', commit: 'aaaaaaa', at: new Date(at).toISOString() }; } }); };
/** The draft there no longer says when it was made. */
const undate = (dir: string) => { const file = join(dir, 'draft.json'), { createdAt: _, ...draft } = JSON.parse(readFileSync(file, 'utf8')); put(file, JSON.stringify(draft)); };
type Listed = { cards: { card: string }[]; list: { state: string; row?: string }[] };
const said = (d: Listed | undefined) => d ? `${d.cards.map(c => c.card).join('+')} ${d.list.map(x => x.state).join('+')}` : '-';
const blocks = (view: { groups: { works?: { source: string; review?: { state: string }; earlierMark?: true; landed?: object; differing?: Listed; earlier?: { differing?: Listed }[] }[] }[]; loose?: Listed[] }) =>
  [view.groups.flatMap(g => (g.works ?? []).map(w => [w.source, said(w.differing), w.landed ? 'landed' : '-', w.review?.state === 'owed' ? 'owed' : '-', w.earlierMark ? 'earlier mark' : '-', ...(w.earlier ?? []).map(e => `before: ${said(e.differing)}`)].join(' · '))), (view.loose ?? []).map(said)];

test('landed with one open, the folder gone, and followed up in a folder, branch and draft of the same names: the card and its answer stay with the first work', async () => {
  const c = chat(), t = Date.now(), first = t - 9000, second = t - 4000;
  c.deps.mode = () => ({ mode: 'x', minorModes: ['spec', 'align'] }) as never;
  const seen = async () => blocks((await c.tab()).view);
  put(join(c.cwd, '.git/HEAD'), 'ref: refs/heads/feat/x\n');
  c.make(first, HERE, 'first'); c.words(OPEN, 'It prints.'); put(join(c.dir(), 'reports/check.md'), 'One differs.\n');
  c.extra.push(cardAt(first + 100), markAt(first + 200, c.cwd, 'one is left')); c.turnEnds();
  landsAt(c, first + 300);
  assert.deepEqual(await seen(), [['files · al_1 left · landed · - · -'], []]);
  rmSync(c.dir(), { recursive: true });
  c.extra.push(cardAt(first + 1000, YES));
  assert.deepEqual(await seen(), [['kept · al_1 not-known · landed · - · -'], []], 'answered: whether that was applied is not on record');
  // The follow-up has neither the card nor its two steps, and the first keeps both.
  c.make(second, HERE, 'second'); c.words(OPEN, 'It prints in blue.', [OPEN, 'It prints.']); put(join(c.dir(), 'first-wording/claims/app/page.md'), claims(OPEN, 'It prints.'));
  assert.deepEqual(await seen(), [['files · - · - · owed · earlier mark · before: al_1 not-known'], []]);
  c.turnEnds();
  const { view } = await c.tab(), [work] = view.groups[0]!.works!, [before] = work!.earlier!;
  assert.deepEqual([work!.steps, before!.steps, view.needs], [undefined, { differences: true, first: true }, []]);
  const part = await readSessionSpec(c.path, c.deps, { part: 'differing', work: before!.key });
  assert.ok(part.read === 'ok' && part.part === 'differing');
  assert.deepEqual([part.differences.map(d => [d.topic, d.rounds[0]!.answer?.text]), part.revision], [[['Name', 'Leave']], view.revision]);
  c.extra.push(markAt(second + 1000, c.cwd));
  landsAt(c, first + 300, second + 2000); rmSync(c.dir(), { recursive: true });
  assert.deepEqual(await seen(), [['kept · - · landed · - · - · before: al_1 not-known'], []], 'and that one cleaned up too');
  c.extra.push(cardAt(second + 3000, {}, 'al_2'));
  assert.deepEqual(await seen(), [['kept · al_2 left · landed · - · - · before: al_1 not-known'], []], 'a card of its own');
});

test("a card made before the draft there, of one the chat kept no copy of, is of no work that can be told", async () => {
  for (const before of [true, false]) {
    const c = chat(), t = Date.now();
    c.touch(before ? t - 9000 : t - 3000); c.extra.push(cardAt(t - 8000));
    c.make(t - 4000, HERE, 'second'); c.words(OPEN, 'It prints.');
    assert.deepEqual(blocks((await c.tab()).view), [['files · - · - · - · -'], ['al_1 asked']]);
  }
});

test("an older copy of the very draft that is there, kept without the draft's time, is no earlier one", async () => {
  const c = chat(), t = Date.now();
  c.make(t - 1000, HERE, 'only'); c.words(OPEN, 'It prints.'); c.turnEnds();
  for (const e of c.entries) delete (e.data as { made?: number }).made;
  c.extra.push(cardAt(t - 8000));
  assert.deepEqual(blocks((await c.tab()).view), [['files · - · - · - · -'], ['al_1 asked']]);
});

test("an earlier draft of the folder that doesn't say when it was made: its card stays with it once a later one is there", async () => {
  const c = chat(), t = Date.now();
  c.make(t - 9000, HERE, 'first'); c.words(OPEN, 'It prints.');
  undate(c.dir());
  c.extra.push(cardAt(t - 8000)); c.turnEnds(); // its list was last saved after the card
  assert.deepEqual(blocks((await c.tab()).view), [['files · al_1 asked · - · - · -'], []]);
  rmSync(c.dir(), { recursive: true });
  c.extra.push(cardAt(t - 7000, YES));
  c.make(Date.now() + 1000, HERE, 'second'); c.words(BUILT, 'It prints.', [OPEN, 'It prints.']);
  assert.deepEqual(blocks((await c.tab()).view), [['files · - · - · - · - · before: al_1 not-known'], []]);
});

test("the chat's own folder keeps its place before its worktrees", async () => {
  const tree = join(root, `behind${n}`), c = chat([tree]), t = Date.now();
  c.make(t - 9000, HERE, 'mine'); c.make(t - 8000, HERE, 'theirs', tree);
  assert.deepEqual((await c.tab()).shown, ['files: mine', 'files: theirs']);
});

test("a draft carried into a worktree the chat tracks is no work of the main checkout's any more, there or gone; another of its name is", async () => {
  const asks = async (o: { later?: number; dropped?: true; gone?: true; both?: true; undated?: true } = {}) => {
    const tree = join(root, `carried${n}`), c = chat([tree]), t = Date.now(), wants = `${list(HERE, 'mine')}\n## Needs you\n\n- A header row?\n`;
    if (o.dropped) (c.entries[0]!.data as { trees: { status: string }[] }).trees[0]!.status = 'dropped';
    c.make(t - 9000, HERE, 'mine'); c.words(OPEN, 'It prints.'); put(join(c.dir(), 'agreed.md'), wants); c.touch(t - 8500);
    if (o.both) put(join(c.dir(), 'reports/check.md'), 'One differs.\n');
    c.make(t - 9000 + (o.later ?? 0), HERE, 'mine', tree); c.words(OPEN, 'It prints.', undefined, tree);
    if (!o.dropped) put(join(c.dir(tree), 'reports/check.md'), 'One differs.\n');
    if (o.undated) for (const at of [c.dir(), c.dir(tree)]) undate(at);
    c.extra.push(cardAt(t - 8000)); c.turnEnds();
    if (o.gone) rmSync(tree, { recursive: true });
    const { view } = await c.tab();
    return [view.groups.flatMap(g => (g.works ?? []).map(w => `${g.worktree === `carried${n - 1}` ? 'tree' : 'main'} ${w.differing?.cards[0]?.card ?? '-'}`)), view.needs.map(need => need.kind), view.loose?.length ?? 0];
  };
  assert.deepEqual(await asks(), [['tree al_1'], [], 0]);
  assert.deepEqual(await asks({ gone: true }), [['tree al_1'], [], 0]);
  assert.deepEqual(await asks({ both: true }), [['tree al_1'], [], 0], 'checked before it was carried there');
  assert.deepEqual(await asks({ dropped: true }), [['main al_1'], [], 0], 'dropped: that worktree is nothing of the chat\'s');
  assert.deepEqual((await asks({ undated: true }))[0], ['main -', 'tree -'], 'a time nobody knows proves nothing: both, and the card in neither');
  assert.deepEqual((await asks({ later: 100 }))[0], ['main -', 'tree al_1'], 'made anew there: two drafts');
});

test("a mark from before a draft was made isn't that draft's: a check is owed and its own Needs you shows", async () => {
  const c = chat(), t = Date.now();
  c.deps.mode = () => ({ mode: 'x', minorModes: ['spec', 'align'] }) as never;
  put(join(c.cwd, '.git/HEAD'), 'ref: refs/heads/feat/x\n');
  c.make(t - 5000, HERE, 'mine'); c.words(BUILT, 'It prints.'); put(join(c.dir(), 'first-wording/claims/app/page.md'), claims(BUILT, 'It prints.'));
  put(join(c.dir(), 'agreed.md'), `${list(HERE, 'mine')}\n## Needs you\n\n- A header row?\n`);
  const seen = async () => { const { view } = await c.tab(), g = view.groups[0]!; return [g.mark?.commit, g.works![0]!.earlierMark, g.works![0]!.review?.state === 'owed' || undefined, view.needs.map(need => need.kind)]; };
  c.extra.push(markAt(t - 6000, c.cwd));
  assert.deepEqual(await seen(), ['ccccccc', true, true, ['waiting']]);
  c.extra.length = 1;
  c.extra.push(markAt(t - 5000, c.cwd));
  assert.deepEqual(await seen(), ['ccccccc', undefined, undefined, []], 'marked in the moment it was made, or since');
  c.extra.length = 0; c.extra.push({ ...markAt(t - 6000, c.cwd), timestamp: 'x' });
  assert.deepEqual((await seen())[1], undefined, 'a time nobody knows proves nothing');
  c.extra.length = 0; c.extra.push(markAt(t - 6000, c.cwd)); undate(c.dir());
  assert.deepEqual(await seen(), ['ccccccc', undefined, undefined, []], "the draft's own no more");
});

test("a later draft of the folder and name with no list of its own: the first one's block stays as it landed, its difference as it was", async () => {
  const { compareVersion, wordsPin } = await import('./spec-comparison');
  // Undated: a first draft whose copy doesn't say when it was made, saved before the later one was.
  for (const undated of [false, true]) for (const recorded of [true, false]) {
    const c = chat(), t = Date.now(), first = t - 9000, second = t + 60_000, official = new Set<string | undefined>(), why = `${recorded ? 'recorded' : 'by a shell'}${undated ? ', undated' : ''}`;
    c.deps.mode = () => ({ mode: 'x', minorModes: ['spec', 'align'] }) as never;
    const spec = (words: string) => put(join(c.cwd, '.sova/spec/claims/app/page.md'), claims(words, 'It prints.'));
    put(join(c.cwd, '.sova/spec/manifest.json'), MANIFEST); put(join(c.cwd, '.sova/spec/claims/app/page.json'), RECORDS);
    /** What the draft there says of P, as an edit records it; and that version landed. */
    const edited = (at: number, on = true) => { const { before, after } = compareVersion(c.cwd, 'views', P)!; if (on) c.record(at, { kind: 'change', change: 'rewritten', before, after }); return () => official.add(wordsPin(P, before, after)); };
    c.deps.landings = () => Object.assign(async (_: string, __: string, event: object, words?: string) => official.has(words ?? wordsPin(P, (event as { before?: string }).before, (event as { after?: string }).after)) ? 'landed' as const : 'unknown' as const,
      { first: async () => official.size ? { target: 'master', commit: 'aaaaaaa', at: new Date(first + 300).toISOString() } : undefined });
    const seen = async () => {
      const { row, detail, view } = await c.opened(P), g = view.groups[0]!, [d] = row!.drafts;
      return [g.works!.map(w => `${w.source} ${said(w.differing)}`).join(), row!.drafts.length, d!.landing, d!.change, detail!.events.length];
    };
    c.make(first, HERE, 'first'); c.words(OPEN, 'It prints.');
    const lands = edited(first + 50, recorded); c.extra.push(cardAt(first + 100)); c.turnEnds(); lands(); spec(OPEN);
    if (undated) for (const e of c.entries) delete (e.data as { made?: number }).made;
    rmSync(c.dir(), { recursive: true });
    c.make(second, HERE, 'second'); rmSync(join(c.dir(), 'agreed.md')); c.words(BUILT, 'It prints.', [OPEN, 'It prints.']);
    c.extra.push(cardAt(second + 500, YES));
    const changes = recorded ? 2 : 1, landsToo = edited(second + 100);
    assert.deepEqual(await seen(), ['kept al_1 not-known', 1, 'landed', 'rewritten', changes], why);
    landsToo(); spec(BUILT);
    assert.deepEqual(await seen(), ['kept al_1 not-known', 1, 'landed', 'rewritten', changes], `${why}: and that one landed`);
    c.turnEnds(); rmSync(c.dir(), { recursive: true });
    // Written by a shell, nothing tells the first draft's last version from the later one's any more.
    assert.deepEqual(await seen(), ['kept al_1 not-known', 1, recorded ? 'landed' : 'unknown', 'rewritten', changes], `${why}: that one gone too`);
  }
});

test("a change made in the same draft after the copy was kept is that draft's, and proves nothing landed", async () => {
  const { compareVersion, wordsPin } = await import('./spec-comparison');
  /** The words kept, those after them, and what the promise began from by then. */
  for (const [what, kept, base] of [['reworded', OPEN, 'It exports.'], ['on a newer base', OPEN, 'It exports PDF.'], ['only its record was changed before', 'It exports.', 'It exports.']] as const) {
    const c = chat(), t = Date.now();
    c.make(t - 9000, HERE, 'only'); c.words(kept, 'It prints.');
    if (kept === 'It exports.') put(join(c.dir(), 'spec/claims/app/page.json'), JSON.stringify({ [P]: { kind: 'design' }, [Q]: { kind: 'behavior' } }));
    const edit = (at: number, change: string) => { const { before, after } = compareVersion(c.cwd, 'views', P)!; c.record(at, { kind: 'change', change, before, after }); return wordsPin(P, before, after); };
    const landed = edit(t - 8000, kept === 'It exports.' ? 'details' : 'rewritten'); c.turnEnds();
    c.words(BUILT, 'It prints.', [base, 'It prints.']); edit(Date.now() + 1000, 'rewritten');
    c.deps.landings = () => async (_: string, __: string, ___: object, words?: string) => words === landed ? 'landed' : 'unknown';
    rmSync(c.dir(), { recursive: true });
    const { row, detail } = await c.opened(P);
    assert.deepEqual([row!.drafts[0]!.landing, row!.drafts[0]!.change, detail!.drafts[0]!.after], ['unknown', 'rewritten', undefined], what);
  }
});

test("an older draft of the name put in the folder again takes nothing from the one kept", async () => {
  const { compareVersion } = await import('./spec-comparison'), c = chat(), t = Date.now();
  c.make(t - 5000, HERE, 'mine'); c.words(BUILT, 'It prints.');
  const { before, after } = compareVersion(c.cwd, 'views', P)!; c.record(t - 4000, { kind: 'change', change: 'rewritten', before, after }); c.turnEnds();
  c.make(t - 9000, HERE, 'older'); rmSync(join(c.dir(), 'agreed.md'));
  assert.deepEqual((await c.tab()).shown, ['kept: mine']);
  assert.equal((await c.opened(P)).detail!.drafts[0]!.after, after);
  // Shown by a list of its own again, the one made after it is no earlier work.
  put(join(c.dir(), 'agreed.md'), list(HERE, 'older'));
  assert.deepEqual([(await c.tab()).shown, await earlierIn(c)], [['files: older'], []]);
});

// ---------------------------------------------------------------- the works before the one that has the block
/** One work's earlier ones, each with its list as opened, there and once the folder is gone. */
const earlierIn = async (c: ReturnType<typeof chat>) => {
  const { view } = await c.tab(), [work, ...more] = view.groups.flatMap(g => g.works ?? []);
  assert.equal(more.length, 0, 'one block for a name');
  return Promise.all((work!.earlier ?? []).map(async ({ key, ...e }) => {
    const part = await readSessionSpec(c.path, c.deps, { part: 'agreed', work: key });
    assert.ok(part.read === 'ok' && part.part === 'agreed');
    return { ...e, words: part.blocks.flatMap(b => b.kind === 'line' ? [/"([^"]*)"/.exec(b.text)![1]] : []).join(), key };
  }));
};
const at = (ms: number) => new Date(ms).toISOString();
const undone = (ms: number, path: string) => { const mark = markAt(ms, path); return { ...mark, message: { ...mark.message, details: { ...mark.message.details, mark: { ...mark.message.details.mark, action: 'undone' } } } }; };
/** A chat that made three drafts of one name in one folder, the last of them there now. */
function thrice() {
  const c = chat(), t = Date.now(), made = [t - 9000, t - 6000, t - 3000] as const;
  put(join(c.cwd, '.git/HEAD'), 'ref: refs/heads/feat/x\n');
  c.make(made[0], HERE, 'first'); c.words('It exports a file.', 'It prints in blue.');
  for (const name of ['division', 'ann', 'bo', 'check']) put(join(c.dir(), `reports/${name}.md`), 'x\n');
  utimesSync(join(c.dir(), 'reports/check.md'), (t - 8000) / 1000, (t - 8000) / 1000);
  c.turnEnds();
  c.make(made[1], HERE, 'second'); put(join(c.dir(), 'agreed.md'), `${list(HERE, 'second')}\n## Needs you\n\n- A header row?\n`); c.words('It exports.', 'It prints in red.'); c.turnEnds();
  c.make(made[2], HERE, 'third'); c.words('It exports two files.', 'It prints.');
  return { c, t, made };
}

/** A check from before reviews were recorded, whose report went with its draft. */
const OLDER = { state: 'older', report: { state: 'not-kept' }, done: 0, of: 0, promises: { matches: 0, differs: 0, unchecked: 0 }, again: 0, lines: { done: 0, of: 0, open: [] }, journey: { state: 'never' } };
test('each earlier work of the name stays, oldest first, with what its own copy says and its own mark and landing, the block there or gone', async () => {
  const { c, t, made } = thrice();
  c.extra.push(markAt(t - 7000, c.cwd, 'two are left'), markAt(t - 5000, c.cwd), undone(t - 4500, c.cwd));
  landsAt(c, t - 6500, t - 1000);
  const first = { words: 'first', agreed: { state: 'ok', lines: 1, replaced: 0 }, promises: 2, was: { promises: true, division: true, reports: 2, check: true, checkAt: at(t - 8000) }, made: at(made[0]),
    mark: { commit: 'ccccccc', at: at(t - 7000), jump: { rowId: 'e1' } }, landed: { target: 'master', commit: 'aaaaaaa', at: at(t - 6500) }, review: OLDER };
  const second = { words: 'second', agreed: { state: 'ok', lines: 1, replaced: 0 }, promises: 1, was: { promises: true }, made: at(made[1]) };
  const seen = async () => (await earlierIn(c)).map(({ key: _, keptAt, ...e }) => { assert.ok(keptAt); return e; });
  assert.deepEqual(await seen(), [first, second], 'the second was marked, and that taken back; neither has what came after');
  const { view } = await c.tab(), [group] = view.groups, [work] = group!.works!;
  assert.deepEqual([view.needs, group!.rows.map(r => r.id), work!.landed?.at, work!.agreed.state === 'ok' && work!.agreed.lines], [[], [P], at(t - 1000), 1], 'it asks for nothing and is counted nowhere');
  // Taken back once the next one was made: that was the next one's.
  c.extra.push(undone(t - 2000, c.cwd));
  assert.equal((await seen())[0]!.mark?.commit, 'ccccccc');
  c.turnEnds();
  for (const gone of [join(c.dir(), 'draft.json'), join(c.dir(), 'agreed.md'), c.dir(), c.cwd]) {
    rmSync(gone, { recursive: true });
    const now = await seen();
    if (gone.endsWith('draft.json')) assert.deepEqual(now.splice(2).map(e => [e.words, e.landed?.at]), [['third', at(t - 1000)]], 'what was there last is one of them while nobody can say what the folder holds');
    assert.deepEqual(now, [first, second], `without ${gone.slice(c.cwd.length)}`);
  }
});

test("an earlier work opens its list alone, by its own key, with no path and no chat's id in it", async () => {
  const c = chat(), t = Date.now(), secret = `/home/canary/x/${OTHER}.jsonl`;
  c.make(t - 9000, HERE, 'first');
  put(join(c.dir(), 'agreed.md'), `Replies are message ids in chat not-a-uuid-77.\n\n${secret}\n\n- A1. You said (ab12cd34): "see ${secret} and not-a-uuid-77".\n\nReplies are message ids in chat ${HERE}.\n\n- A2. You said (e0): "mine".\n`);
  c.turnEnds();
  c.make(t - 1000, HERE, 'second');
  const [first] = await earlierIn(c), { all } = await c.tab();
  assert.equal(first!.words, 'see [private] and [private],mine');
  assert.doesNotMatch(JSON.stringify([first, all]), /canary|not-a-uuid|019a0000/);
  assert.ok(!all.includes(root));
  for (const part of ['check', 'division', 'report', 'differing', 'review'] as const) assert.equal((await readSessionSpec(c.path, c.deps, { part, work: first!.key })).read, 'not-read', part);
  const other = thrice().c, [key] = (await earlierIn(other)).map(e => e.key);
  assert.equal((await readSessionSpec(c.path, c.deps, { part: 'agreed', work: key! })).read, 'not-read', "another chat's");
});

test('no earlier work without a copy of it, nor where the draft there does not say when it was made; one whose own time is unknown has what came before the next', async () => {
  const { c, t } = thrice(), names = async () => (await earlierIn(c)).map(e => `${e.words}${e.mark ? ' marked' : ''}${e.landed ? ' landed' : ''}`);
  c.extra.push(markAt(t - 8500, c.cwd));
  landsAt(c, t - 8400);
  assert.deepEqual(await names(), ['first marked landed', 'second']);
  const [one] = c.entries.filter(e => e.customType === 'sova-spec-kept').map(e => e.data as { made?: number; at: number });
  delete one!.made; one!.at = t - 8800;
  assert.deepEqual([await names(), (await earlierIn(c))[0]!.made], [['first marked landed', 'second'], undefined]);
  c.extra.push({ ...markAt(t - 5000, c.cwd), timestamp: 'x' });
  assert.deepEqual(await names(), ['first marked landed', 'second'], 'a mark nobody can place is no earlier work\'s');
  assert.deepEqual((await earlierIn(chatOnly('second'))), [], 'known by the work in it alone');
  const lone = chat(), now = Date.now();
  lone.make(now - 9000, HERE, 'first'); lone.turnEnds(); lone.make(now - 1000, HERE, 'second');
  assert.equal((await earlierIn(lone)).length, 1);
  rmSync(lone.dir(), { recursive: true }); lone.make(now - 500, HERE, 'undated'); undate(lone.dir());
  assert.deepEqual((await lone.tab()).shown, ['files: undated']);
  assert.deepEqual(await earlierIn(lone), []);
});
/** A chat with one draft there and only its work in an earlier one on record. */
function chatOnly(words: string) { const c = chat(), t = Date.now(); c.touch(t - 9000); c.make(t - 4000, HERE, words); return c; }

test('an earlier work marked under another branch name, or merged by the chat with no queue, keeps both; a landing history that has or hides others lends it nothing', async () => {
  const c = chat(), t = Date.now(), tree = (more: object) => c.entries.push({ customType: WORKTREES.type, data: { version: 1, trees: [{ path: c.cwd, branch: 'feat/x', base: 'a'.repeat(40), status: 'active', session: HERE, how: 'created', at: 1, ...more }] } });
  put(join(c.cwd, '.git/HEAD'), 'ref: refs/heads/feat/x\n');
  c.make(t - 9000, HERE, 'first'); c.turnEnds();
  c.extra.push(markAt(t - 8000, c.cwd), markAt(t - 7900, join(root, 'elsewhere')));
  tree({ status: 'merged', merge: { target: 'main', sha: 'd'.repeat(40), how: 'tool', at: t - 7000 } });
  put(join(c.cwd, '.git/HEAD'), 'ref: refs/heads/feat/next\n');
  tree({ branch: 'feat/next' });
  c.make(t - 4000, HERE, 'second');
  const seen = async () => { const [{ mark, landed }] = await earlierIn(c) as [Awaited<ReturnType<typeof earlierIn>>[number]]; return [mark?.at, landed]; };
  assert.deepEqual(await seen(), [at(t - 8000), { target: 'main', commit: 'ddddddd', at: at(t - 7000) }]);
  const none = async () => undefined;
  for (const newest of [async () => ({ target: 'main', commit: 'eeeeeee' }), async () => { throw new Error('unreadable'); }]) {
    c.deps.landings = () => Object.assign(async () => 'unknown' as const, { first: none, newest });
    assert.deepEqual(await seen(), [at(t - 8000), undefined]);
  }
});

test('a merge the chat recorded is the earlier work\'s own for as long as the queue had landed nothing here by the next one: a later landing takes nothing from it, one noticed late lends nothing', async () => {
  const { createLandingReader } = await import('./spec-landing'), { MergeHistory } = await import('./merge-queue/history'), { projectKey } = await import('./merge-queue/store'), { LANDED_DRAFTS_FILE } = await import('./merge-queue/landed-drafts');
  /** Three drafts, made at 1, 4 and 7. merged: when the chat recorded a merge. queue: when the queue landed, and which drafts; NaN: it doesn't say. */
  const landed = async (merged: number, ...queue: [at: number, draft: string][]) => {
    const c = chat(), t = Date.now() - 10_000, state = join(root, `state${n}`), base = join(state, 'merge-queue', projectKey(c.cwd)), hour = (h: number) => t + h * 1000;
    for (const [i, made] of [1, 4, 7].entries()) { c.make(hour(made), HERE, `${i}`); if (i < 2) c.turnEnds(); }
    c.entries.push({ customType: WORKTREES.type, data: { version: 1, trees: [{ path: c.cwd, branch: 'feat/x', base: 'a'.repeat(40), status: 'merged', merge: { target: 'master', sha: 'd'.repeat(40), how: 'detected', at: hour(merged) }, session: HERE, how: 'created', at: 1 }] } });
    for (const [h, draft] of queue) {
      const sha = String(h || 0).padStart(7, '0').padEnd(40, '0'), when = Number.isNaN(h) ? 'x' : at(hour(h)), run = `mr_${sha.slice(0, 7)}`;
      new MergeHistory(base).upsert([{ id: `mq_${sha.slice(0, 7)}`, finalAt: at(hour(h || 0)), state: 'landed', entry: { branch: 'feat/x', target: 'master', session: HERE, worktree: c.cwd, approval: {}, runs: [run], landed: { sha, at: when } } }] as never);
      put(join(base, 'runs', run, LANDED_DRAFTS_FILE), JSON.stringify({ commit: sha, drafts: { [draft]: { hash: 'h', promotions: [], pins: {} } } }));
    }
    c.deps.landings = () => createLandingReader(state);
    return (await earlierIn(c)).map(e => e.landed?.commit);
  };
  assert.deepEqual(await landed(2), ['ddddddd', undefined]);
  assert.deepEqual(await landed(2, [5, 'views']), ['ddddddd', '0000005'], 'the second landed since');
  assert.deepEqual(await landed(2, [8, 'views']), ['ddddddd', undefined], 'the third did');
  assert.deepEqual(await landed(2, [3, 'basket']), [undefined, undefined], "another draft's landing, seen as a merge");
  assert.deepEqual(await landed(5, [2, 'views']), ['0000002', undefined], "the first one's, noticed once the second was made");
  assert.deepEqual(await landed(2, [NaN, 'basket']), [undefined, undefined], 'one that does not say when');
});
