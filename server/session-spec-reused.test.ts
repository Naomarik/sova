// One draft name used twice in one folder, by two chats or by one, as the Spec tab shows it: whose list it is, from the
// draft there now or from the chat's copy (§app.subagents-pane/spec-tab-agreed, -kept). The saving half: spec-kept.test.ts.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import type { HEntry } from '../shared/harness';
import { scratchRoot } from './test-scratch';

const root = scratchRoot('session-spec-reused-');
after(() => rmSync(root, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = join(root, 'agent');
const { liveSessionSpec, readSessionSpec } = await import('./session-spec');
const { KeptLists } = await import('./spec-kept');
const { stateView } = await import('./harness/state-view');
const { SPEC_HISTORY, WORKTREES } = await import('./harness/state-kinds');

const HERE = '019a0000-0000-7000-8000-00000000abcd', OTHER = '019a0000-0000-7000-8000-00000000beef', P = '§app.page/export', Q = '§app.page/print', T0 = Date.UTC(2026, 11, 1, 9);
const put = (file: string, text: string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
const list = (chat: string, words: string) => `Replies are message ids in chat ${chat}.\n\n- A1. You said (ab12cd34): "${words}".\n`;
const MANIFEST = '{"formatVersion":2,"claimsRoot":"claims"}\n', RECORDS = JSON.stringify({ [P]: { kind: 'behavior' }, [Q]: { kind: 'behavior' } });
const claims = (exports: string, prints: string) => `# §app/page — Pages\n\n## ${P} — Export\n\n${exports}\n\n## ${Q} — Print\n\n${prints}\n`;
let n = 0;
/** One chat over a real folder: its record, its own saving at a turn's end, and what its tab says. */
function chat(trees?: string[]) {
  const cwd = join(root, `p${++n}`), entries: { customType: string; data: unknown }[] = [];
  mkdirSync(cwd);
  const file = join(root, 'agent/sessions/--p--', `2026-12-01T09-00-00-000Z_${n}.jsonl`);
  const dir = (at = cwd) => join(at, '.sova/spec/drafts/views');
  const add = (customType: string, data: unknown) => { entries.push({ customType, data }); };
  if (trees) add(WORKTREES.type, { version: 1, trees: trees.map(path => ({ path, branch: 'feat/x', base: 'a'.repeat(40), status: 'active', session: HERE, how: 'created', at: 1 })) });
  const deps = { ...liveSessionSpec, listSessions: async () => [], projects: () => [{ id: 'p', root: cwd, name: 'Shop' }], titles: async () => new Map<string, string>(), endReview: () => true } as typeof liveSessionSpec;
  const lists = new KeptLists(), extra: object[] = [];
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
    /** What the draft there changes: the words of P and Q now, over what both were when it was made. */
    words(exports: string, prints: string, before: [string, string] = ['It exports.', 'It prints.']) {
      const base = { 'manifest.json': MANIFEST, 'claims/app/page.md': claims(...before), 'claims/app/page.json': RECORDS }, file = join(dir(), 'draft.json');
      for (const [rel, text] of Object.entries(base)) for (const at of ['base', 'spec']) put(join(dir(), at, rel), text);
      put(join(dir(), 'spec/claims/app/page.md'), claims(exports, prints));
      const { base: _, ...draft } = JSON.parse(readFileSync(file, 'utf8'));
      put(file, JSON.stringify({ ...draft, base: { specExisted: true, claimsRoot: 'claims', files: Object.fromEntries(Object.entries(base).map(([rel, text]) => [rel, createHash('sha256').update(text).digest('hex')])) } }));
    },
    /** A change or a review on record, with the versions it was of. */
    record(at: number, data: Record<string, unknown>) { add(SPEC_HISTORY.type, { root: cwd, id: P, title: 'Export', callId: `c${entries.length}`, draft: 'views', at, revision: `v${at}`, ...data }); },
    entries, deps, extra,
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
      lists.check({ sessionId: HERE, cwd, state: () => state } as never, { append: (kind: { type: string }, data: unknown) => { add(kind.type, structuredClone(data)); return ''; } } as never, true);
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
  assert.deepEqual([seen.shown, seen.view.groups[0]!.works![0]!.check.state], [['kept: mine'], 'none'], "nor is anything beside it the first draft's");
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

test('the same draft without its list any more is still read from its files, never from the copy', async () => {
  const c = chat(), t = Date.now();
  c.make(t - 9000, HERE, 'mine'); c.touch(t - 8000); c.turnEnds();
  rmSync(join(c.dir(), 'agreed.md'));
  assert.deepEqual((await c.tab()).shown, []);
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
  const { c } = twice(), card = { type: 'message', message: { role: 'toolResult', toolCallId: 'x', toolName: 'align', content: [], details: { v: 1, changes: [], line: '', doc: { id: 'al_1', title: '1 place where this work differs from what you agreed', summary: 's', findings: [], approach: [], rejected: [], phase: 'open', next: { f: 0, a: 0, x: 0, q: 1 }, rev: 1, createdAt: new Date(T0).toISOString(), updatedAt: new Date(T0).toISOString(), differences: { draft: 'views' },
    questions: [{ id: 'q1', topic: 'Name', ask: 'Add it?', spec: P, options: [{ label: 'Add', tradeoff: 't' }, { label: 'Leave', tradeoff: 't' }], recommendation: { choice: 'Add', why: 'w' } }] } } } };
  c.extra.push(card);
  for (const gone of [false, true]) {
    if (gone) { c.turnEnds(); rmSync(c.dir(), { recursive: true }); }
    const { view, row } = await c.opened(P);
    assert.deepEqual([listed(view), row, view.needs], [['print: rewritten'], undefined, []], gone ? 'gone' : 'there');
    const asked = view.groups[0]!.works![0]!.differences!.questions;
    assert.deepEqual([asked.length, asked[0]!.row], [1, undefined], 'nor is it a place to go to');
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
  assert.deepEqual([official.drafts.length, official.drafts[0]!.draft, official.drafts[0]!.check], [1, undefined, 'unknown'], 'its review is still there');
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
    assert.deepEqual([row!.drafts.length, d!.landing, d!.check, d!.reason, view.needs], [1, 'unknown', 'never', undefined, []], what);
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
