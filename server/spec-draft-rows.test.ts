// What a draft changes from its base, read from its files alone, and the Spec tab's rows of work with an agreed list that
// come from it (§app.subagents-pane/spec-tab-work): changes nobody recorded, as a shell script makes them. Invented words.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import type { SessionSummary } from '../shared/protocol';
import { blockSentence, rowWords } from '../src/lib/session-spec';
import { workView } from '../src/lib/spec-work';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'spec-draft-rows-')));
after(() => rmSync(tmp, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = join(tmp, 'agent');
const folder = join(tmp, 'agent/sessions/proj');
mkdirSync(folder, { recursive: true });
const { draftRows } = await import('./spec-draft-rows');
const { compareVersion, wordsOnly, wordsPin } = await import('./spec-comparison');
const { liveSessionSpec, readSessionSpec } = await import('./session-spec');

const [CART, TOTAL, TAX, SHIP, PAY] = ['§app/cart', '§app.cart/total', '§app.cart/tax', '§app.ship/cost', '§app.pay/card'];
const MANIFEST = JSON.stringify({ formatVersion: 2, grammar: { claimsRoot: 'claims/', directoryKinds: ['section'] } });
const record = (ids: string[], more: object = {}) => `${JSON.stringify(Object.fromEntries(ids.map(id => [id, { kind: 'behavior', code: ['src/a.ts'], ...more }])), null, 2)}\n`;
const say = (id: string, title: string, words: string) => `## ${id} — ${title}\n\n${words}\n`;
const BASE: Record<string, string> = {
  'manifest.json': MANIFEST,
  'claims/app/cart.md': `# §app/cart — Cart\n\nThe cart.\n\n${say(TOTAL, 'Total', 'Old total.')}\n${say(TAX, 'Tax', 'Old tax.')}`,
  'claims/app/cart.json': record([CART, TOTAL, TAX]),
  'claims/app/ship.md': `# §app/ship — Ship\n\nShipping.\n\n${say(SHIP, 'Cost', 'Old cost.')}`,
  'claims/app/ship.json': record(['§app/ship', SHIP]),
};
let n = 0;
function project(o: { listed?: boolean; draft?: string } = {}) {
  const root = join(tmp, `p${++n}`), draft = o.draft ?? 'cart', dir = join(root, '.sova/spec/drafts', draft);
  const put = (rel: string, body: string) => { const file = join(dir, rel); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, body); };
  const read = (rel: string) => readFileSync(join(dir, rel), 'utf8');
  const start = (into = dir) => {
    for (const [rel, body] of Object.entries(BASE)) for (const at of ['base', 'spec']) { mkdirSync(dirname(join(into, at, rel)), { recursive: true }); writeFileSync(join(into, at, rel), body); }
    writeFileSync(join(into, 'draft.json'), JSON.stringify({ createdAt: '1970-01-01T00:00:00.001Z', base: { files: Object.fromEntries(Object.entries(BASE).map(([rel, b]) => [rel, createHash('sha256').update(b).digest('hex')])) } }));
  };
  start();
  for (const [rel, body] of Object.entries(BASE)) { const file = join(root, '.sova/spec', rel); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, body); }
  if (o.listed ?? true) put('agreed.md', '- A1. You said (aaaa1111): "total".\n');
  /** As a shell script edits: nothing on any record. */
  const shell = (rel: string, from: string, to: string) => { const was = read(`spec/${rel}`); assert.ok(was.includes(from)); put(`spec/${rel}`, was.replace(from, to)); };
  return { root, dir, draft, put, read, shell, start, rows: () => draftRows(root, draft), kinds: () => draftRows(root, draft).rows.map(r => [r.id, r.change]) };
}

// ---------------------------------------------------------------- the function

test('new, changed and removed promises and a record alone are told, with title, words and the fingerprints a landing has', () => {
  const p = project();
  assert.deepEqual(p.rows(), { rows: [], problems: [] });
  p.shell('claims/app/cart.md', 'Old total.', 'New total.');
  p.shell('claims/app/cart.md', `\n${say(TAX, 'Tax', 'Old tax.')}`, '');
  p.put('spec/claims/app/cart.json', record([CART, TOTAL]));
  p.put('spec/claims/app/ship.json', record(['§app/ship', SHIP], { tests: ['a.test.ts'] }));
  p.put('spec/claims/app/pay.md', `# §app/pay — Pay\n\nPaying.\n\n${say(PAY, 'Card', 'Takes cards.')}`);
  p.put('spec/claims/app/pay.json', record(['§app/pay', PAY]));
  const { rows, problems } = p.rows();
  assert.deepEqual(problems, []);
  assert.deepEqual(Object.fromEntries(rows.map(r => [r.id, [r.change, r.title]])), {
    [TOTAL]: ['rewritten', 'Total'], [TAX]: ['removed', 'Tax'], '§app/pay': ['added', 'Pay'], [PAY]: ['added', 'Card'], '§app/ship': ['details', 'Ship'], [SHIP]: ['details', 'Cost'],
  });
  for (const row of rows) {
    const v = compareVersion(p.root, p.draft, row.id)!;
    assert.deepEqual([row.before, row.after, row.pin, row.words], [v.before, v.after, v.pin, wordsPin(row.id, v.before, v.after)], row.id);
    assert.ok(row.pin);
  }
});

test('an edit that keeps the file’s size, and its time, is found', () => {
  const p = project(), file = join(p.dir, 'spec/claims/app/cart.md'), was = statSync(file);
  p.shell('claims/app/cart.md', 'Old total.', 'New total.');
  utimesSync(file, was.atime, was.mtime);
  assert.deepEqual([statSync(file).size === was.size, p.kinds()], [true, [[TOTAL, 'rewritten']]]);
});

test('a promise in another file is the same promise; a title alone is a change; a heading inside a code block is none', () => {
  const p = project();
  p.shell('claims/app/cart.md', `\n${say(TAX, 'Tax', 'Old tax.')}`, '');
  p.put('spec/claims/app/ship.md', `${p.read('spec/claims/app/ship.md')}\n${say(TAX, 'Tax', 'Old tax.')}`);
  assert.deepEqual(p.kinds(), [], 'moved, its words as they were');
  p.shell('claims/app/ship.md', 'Old tax.', 'New tax.');
  assert.deepEqual(p.rows().rows.map(r => [r.id, r.change, r.before?.includes('Old tax.'), r.after?.includes('New tax.')]), [[TAX, 'rewritten', true, true]]);
  const q = project();
  q.shell('claims/app/cart.md', '— Total', '— Total, with tax');
  assert.deepEqual(q.rows().rows.map(r => [r.id, r.title]), [[TOTAL, 'Total, with tax']]);
  const f = project();
  f.shell('claims/app/cart.md', 'Old total.', `Old total.\n\n\`\`\`md\n## ${PAY} — Card\n\`\`\``);
  assert.deepEqual(f.kinds(), [[TOTAL, 'rewritten']]);
});

test('a whole claim file gone removes its promises, and its neighbours stay unchanged', () => {
  const p = project();
  for (const rel of ['claims/app/ship.md', 'claims/app/ship.json']) rmSync(join(p.dir, 'spec', rel));
  assert.deepEqual(p.kinds(), [['§app/ship', 'removed'], [SHIP, 'removed']]);
});

test('a file that can’t be read is said, and doesn’t blank the others', () => {
  for (const [what, spoil] of [
    ['records that aren’t JSON', p => p.put('spec/claims/app/ship.json', '{')], ['not text', p => writeFileSync(join(p.dir, 'spec/claims/app/ship.md'), Buffer.from([0xff, 0xfe, 0]))],
    ['a link', p => { const file = join(p.dir, 'spec/claims/app/ship.md'); rmSync(file); symlinkSync('cart.md', file); }], ['a changed base', p => p.put('base/claims/app/ship.md', 'spoiled')],
  ] as [string, (p: ReturnType<typeof project>) => void][]) {
    const p = project();
    p.shell('claims/app/cart.md', 'Old total.', 'New total.');
    spoil(p);
    const { rows, problems } = p.rows();
    assert.ok(rows.some(r => r.id === TOTAL && r.change === 'rewritten' && r.pin), what);
    assert.ok(problems.some(x => x.file.startsWith('claims/app/ship.')), what);
    for (const row of rows.filter(r => r.id !== TOTAL)) assert.deepEqual([row.change, row.pin], ['unknown', undefined], what);
  }
});

test('without its base, its manifest or its draft.json nothing is called new or removed, and it says why', () => {
  for (const gone of ['base', 'spec', 'spec/manifest.json', 'draft.json', 'base/manifest.json']) {
    const p = project();
    p.shell('claims/app/cart.md', 'Old total.', 'New total.');
    rmSync(join(p.dir, gone), { recursive: true });
    const { rows, problems } = p.rows();
    assert.deepEqual([rows, problems.length], [[], 1], gone);
  }
  assert.equal(draftRows(tmp, 'nowhere').problems.length, 1);
});

// ---------------------------------------------------------------- the tab's rows

const SPEC_ON = { type: 'custom', customType: 'mode', data: { active: { version: 1, mode: 'normal', strict: false, minorModes: ['spec', 'align'] } } };
type Entry = Record<string, unknown>;
function chat(root: string, entries: Entry[] = [], id = `01a2b3c4-aaaa-7bbb-8ccc-${String(++n).padStart(12, '0')}`) {
  const path = join(folder, `${id}.jsonl`);
  writeFileSync(path, [{ type: 'session', version: 3, id, cwd: root }, ...[SPEC_ON, ...entries].map((e, i) => ({ id: `e${i}`, parentId: i ? `e${i - 1}` : null, ...e }))].map(l => JSON.stringify(l)).join('\n') + '\n');
  const deps = { ...liveSessionSpec, listSessions: async () => [] as SessionSummary[], projects: () => [{ id: 'prj', root, name: 'Shop' }], titles: async () => new Map<string, string>(), review: async () => 'current' as const };
  const view = async () => { const v = await readSessionSpec(path, deps); assert.ok(v.read === 'ok'); return v; };
  const rows = async () => (await view()).groups.flatMap(g => g.rows);
  const open = async (key: string) => { const v = await readSessionSpec(path, deps, key); assert.ok(v.read === 'ok'); return v; };
  return { id, view, rows, open };
}
const tracks = (path: string) => ({ type: 'custom', customType: 'worktrees', data: { version: 1, trees: [{ path, branch: 'feat/x', base: 'a'.repeat(40), status: 'active', session: 'x', how: 'created', at: 1 }] } });
const call = (id: string, name: string, args: object = {}) => ({ type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id, name, arguments: args }] } });
/** What the chat keeps at a turn's end. */
const keptRows = (p: ReturnType<typeof project>, rows: ReturnType<typeof draftRows>['rows'], more?: number): Entry => ({ type: 'custom', customType: 'sova-spec-kept', data: { v: 1, root: p.root, draft: p.draft, at: 1000,
  list: { hash: 'a'.repeat(64), text: '- A1. You said: x\n' }, beside: { firstWording: false, division: false, reports: 0, check: false },
  rows: rows.map(({ id, title, change, words }) => ({ id, title, change, words })), ...(more ? { moreRows: more } : {}) } });
/** What the review tool, or a recorded edit, saves of the draft as it is now. */
function fact(p: ReturnType<typeof project>, id: string, data: Entry): Entry[] {
  const v = compareVersion(p.root, p.draft, id)!, callId = `c${++n}`;
  const { before, after, pin, change } = v;
  return [call(callId, 'spec_review'), { type: 'custom', customType: 'sova-spec-history', data: { root: p.root, draft: p.draft, id, title: v.title, revision: v.revision, callId, at: n,
    ...(data.kind === 'change' ? { change, before, after, pin } : {}), ...(data.kind === 'review' ? { outcome: 'updated', reason: 'fits', files: ['src/a.ts'], digest: '1'.repeat(64), words: wordsOnly(id, after) } : {}), ...data } }];
}

test('with a list every promise the draft changes is a row, though the chat recorded none; nobody is named and it needs checking', async () => {
  const p = project();
  p.shell('claims/app/cart.md', 'Old total.', 'New total.');
  p.shell('claims/app/cart.md', `\n${say(TAX, 'Tax', 'Old tax.')}`, '');
  p.put('spec/claims/app/pay.md', `# §app/pay — Pay\n\nPaying.\n\n${say(PAY, 'Card', 'Takes cards.')}`);
  const c = chat(p.root, [call('c1', 'bash')]);
  p.put('agreed.md', `Replies are message ids in chat ${c.id}.\n\n- A1. You said (aaaa1111): "total".\n`);
  const rows = await c.rows();
  assert.deepEqual(rows.map(r => [r.id, r.title, r.drafts[0]!.change, rowWords(r), r.drafts[0]!.workers]), [
    [TOTAL, 'Total', 'rewritten', 'Needs checking', undefined], [TAX, 'Tax', 'removed', 'Needs checking', undefined],
    ['§app/pay', 'Pay', 'added', 'Needs checking', undefined], [PAY, 'Card', 'added', 'Needs checking', undefined]]);
  assert.equal(blockSentence(rows), '4 promises changed, none checked yet.');
  const { events, drafts } = await c.open(rows[0]!.key);
  assert.deepEqual([events, drafts.length, drafts[0]!.before?.includes('Old total.'), drafts[0]!.after?.includes('New total.'), drafts[0]!.reason], [[], 1, true, true, undefined]);
});

test('work without a list still counts only recorded changes, beside work with one in the same worktree too', async () => {
  const p = project({ listed: false });
  p.shell('claims/app/cart.md', 'Old total.', 'New total.');
  assert.deepEqual((await chat(p.root).view()).groups, []);
  const only = await chat(p.root, fact(p, TAX, { kind: 'review' })).rows();
  assert.deepEqual(only.map(r => [r.id, r.drafts.map(d => d.change)]), [[TAX, [undefined]]]);
  // A second draft here has a list and changes the same promise: its row says nothing of the first.
  const other = join(p.root, '.sova/spec/drafts/other');
  p.start(other);
  writeFileSync(join(other, 'agreed.md'), '- A1. You said (aaaa1111): "total".\n');
  writeFileSync(join(other, 'spec/claims/app/cart.md'), BASE['claims/app/cart.md']!.replace('Old total.', 'Other total.'));
  const c = chat(p.root, [tracks(p.root)]), rows = await c.rows();
  assert.deepEqual(rows.map(r => [r.id, r.drafts.map(d => d.draft)]), [[TOTAL, ['other']]]);
  assert.ok((await c.open(rows[0]!.key)).drafts[0]!.after?.includes('Other total.'));
});

test('a listed draft that isn’t this chat’s gives no row, though the chat reviewed one of its promises elsewhere', async () => {
  const p = project();
  p.shell('claims/app/cart.md', 'Old total.', 'New total.');
  p.put('agreed.md', 'Replies are message ids in chat someone-else-1.\n\n- A1. You said (aaaa1111): "their words".\n');
  const official = fact(p, TOTAL, { kind: 'review', draft: undefined });
  const data = await chat(p.root, official).view();
  assert.deepEqual(data.groups.flatMap(g => g.rows.map(r => [r.id, r.drafts.map(d => [d.draft, d.change])])), [[TOTAL, [[undefined, undefined]]]]);
  assert.doesNotMatch(JSON.stringify(data), /their words/);
});

test('a promise read first and changed by a shell is one row, a change and not a read alone', async () => {
  const p = project();
  p.shell('claims/app/cart.md', 'Old total.', 'New total.');
  const read = [call('r1', 'spec', { op: 'read', id: TOTAL, draft: 'cart' }),
    { type: 'message', message: { role: 'toolResult', toolCallId: 'r1', toolName: 'spec', isError: false, content: [{ type: 'text', text: JSON.stringify({ id: TOTAL, title: 'Total', text: 'Old total.' }) }] } }];
  const rows = (await chat(p.root, [...read, ...fact(p, TAX, { kind: 'review' })]).rows()).filter(r => r.id === TOTAL);
  assert.deepEqual(rows.map(r => r.drafts.map(d => d.change)), [['rewritten']]);
});

test('reviewed though never recorded it matches; changed by a shell again, its words changed since', async () => {
  const p = project();
  p.shell('claims/app/cart.md', 'Old total.', 'New total.');
  const recorded = fact(p, TOTAL, { kind: 'change' }), review = fact(p, TOTAL, { kind: 'review' });
  const [alone, both] = [chat(p.root, review), chat(p.root, [...recorded, ...review])];
  assert.deepEqual([rowWords((await alone.rows())[0]!), rowWords((await both.rows())[0]!)], ['Matches', 'Matches']);
  p.shell('claims/app/cart.md', 'New total.', 'Newer total.');
  assert.equal(rowWords((await both.rows())[0]!), 'Words changed since its check');
  assert.equal(rowWords((await alone.rows())[0]!), 'Words changed since its check');
  // A review from before it said which words it was of can't tell. Nor does work without a list say more than it did.
  const [call1, saved] = review, { words: _, ...old } = saved!.data as Entry;
  assert.equal(rowWords((await chat(p.root, [call1!, { ...saved!, data: old }]).rows())[0]!), 'Needs checking');
  const plain = project({ listed: false });
  plain.shell('claims/app/cart.md', 'Old total.', 'New total.');
  const c = chat(plain.root, fact(plain, TOTAL, { kind: 'review' }));
  plain.shell('claims/app/cart.md', 'New total.', 'Newer total.');
  assert.equal(rowWords((await c.rows())[0]!), 'Needs checking');
});

test('the title and the words now are the draft’s own, never the last recorded version’s, and a reason stays with its words', async () => {
  const p = project();
  p.shell('claims/app/cart.md', 'Old total.', 'New total.');
  const c = chat(p.root, [...fact(p, TOTAL, { kind: 'change' }), ...fact(p, TOTAL, { kind: 'intent', reason: 'Asked for.' })]);
  const opened = async () => { const [row] = await c.rows(); return { title: row!.title, ...(await c.open(row!.key)).drafts[0]! }; };
  assert.equal((await opened()).reason, 'Asked for.');
  p.put('spec/claims/app/cart.json', record([CART, TOTAL, TAX], { tests: [] }));
  assert.equal((await opened()).reason, 'Asked for.', 'only its record moved');
  p.put('spec/claims/app/cart.json', BASE['claims/app/cart.json']!);
  p.shell('claims/app/cart.md', '— Total\n\nNew total.', '— Total with tax at /home/zoe/x\n\nNewer total.');
  const now = await opened();
  assert.deepEqual([now.title, now.after?.includes('Newer total.'), now.before?.includes('Old total.'), now.reason], ['Total with tax at [private]', true, true, undefined]);
  assert.doesNotMatch(JSON.stringify(now), /zoe/);
  p.shell('claims/app/cart.md', ' with tax at /home/zoe/x\n\nNewer total.', '\n\nOld total.');
  assert.deepEqual([(await opened()).change, blockSentence(await c.rows())], ['reverted', 'No wording changed.']);
  // Recorded under another title, and put back by a shell since.
  p.shell('claims/app/cart.md', '— Total', '— Grand total');
  const named = chat(p.root, fact(p, TOTAL, { kind: 'change' }));
  p.shell('claims/app/cart.md', '— Grand total', '— Total');
  assert.deepEqual((await named.rows()).map(r => [r.title, r.drafts[0]!.change]), [['Total', 'reverted']]);
});

test('a promise written new and then taken out by a shell is a row: reverted, removed since first written, and in no count', async () => {
  const p = project(), first = (body: string) => p.put('first-wording/claims/app/cart.md', body);
  first(`${BASE['claims/app/cart.md']}\n${say('§app.cart/tip', 'Tip', 'Takes a tip.')}`);
  p.shell('claims/app/ship.md', 'Old cost.', 'New cost.');
  const c = chat(p.root, [tracks(p.root)]), rows = await c.rows();
  assert.deepEqual(rows.map(r => [r.id, r.title, r.drafts[0]!.change, r.drafts[0]!.first, r.drafts[0]!.status]), [[SHIP, 'Cost', 'rewritten', 'added', 'pending'], ['§app.cart/tip', 'Tip', 'reverted', 'removed', 'current']]);
  assert.equal(blockSentence(rows), '1 promise changed, not checked yet.');
  assert.ok((await c.open(rows[1]!.key)).drafts[0]!.firstWords?.includes('Takes a tip.'));
  // Rewritten in the first wording and put back since.
  first(BASE['claims/app/cart.md']!.replace('Old total.', 'First total.'));
  assert.deepEqual((await c.rows()).map(r => [r.id, r.title, r.drafts[0]!.change, r.drafts[0]!.first]), [[SHIP, 'Cost', 'rewritten', 'added'], [TOTAL, 'Total', 'reverted', 'reworded']]);
  const back = (await c.open((await c.rows())[1]!.key)).drafts[0]!;
  assert.deepEqual([back.before, back.after, back.firstWords].map(w => w?.split('\n')[2]), ['Old total.', 'Old total.', 'First total.'], 'its words now, to compare the first with');
  first(BASE['claims/app/cart.md']!);
  assert.deepEqual((await c.rows()).map(r => r.id), [SHIP], 'one the first wording only repeats is none');
  // The same where the chat did record writing it.
  const v = { before: undefined, after: say('§app.cart/tip', 'Tip', 'Takes a tip.'), change: 'added', pin: 'x' };
  const recorded = await chat(p.root, [call('w1', 'edit'), { type: 'custom', customType: 'sova-spec-history', data: { kind: 'change', root: p.root, draft: p.draft, id: '§app.cart/tip', title: 'Tip', revision: 'r', callId: 'w1', at: 1, ...v } }]).rows();
  assert.equal(recorded.find(r => r.id === '§app.cart/tip')!.drafts[0]!.change, 'reverted');
});

test('where a file of the draft can’t be read the block says so, keeps the rest, and what is on record speaks', async () => {
  const p = project();
  p.shell('claims/app/cart.md', 'Old total.', 'New total.');
  p.shell('claims/app/ship.md', 'Old cost.', 'New cost.');
  const c = chat(p.root, fact(p, SHIP, { kind: 'change' }));
  p.put('spec/claims/app/ship.json', '{');
  const data = await c.view(), work = data.groups[0]!.works![0]!;
  assert.match(work.promisesUnread!.why, /^claims\/app\/ship\.json: /);
  assert.deepEqual(Object.fromEntries(data.groups[0]!.rows.map(r => [r.id, [r.drafts[0]!.change, r.drafts[0]!.status]])), { [SHIP]: ['rewritten', 'unavailable'], [TOTAL]: ['rewritten', 'pending'] });
  // One the list leaves out for a stray byte can still be compared.
  p.put('spec/claims/app/ship.json', BASE['claims/app/ship.json']!);
  appendFileSync(join(p.dir, 'spec/claims/app/ship.md'), Buffer.from([0xff, 0x0a]));
  const stray = await c.view();
  assert.deepEqual([stray.groups[0]!.rows.find(r => r.id === SHIP)!.drafts.map(d => [d.change, d.status]), !!stray.groups[0]!.works![0]!.promisesUnread], [[['rewritten', 'pending']], true]);
  rmSync(join(p.dir, 'base'), { recursive: true });
  const lost = await c.view();
  assert.deepEqual([lost.groups[0]!.rows.map(r => [r.id, r.drafts[0]!.change]), !!lost.groups[0]!.works![0]!.promisesUnread], [[[SHIP, 'rewritten']], true]);
});

test('the head of Promises never counts while a file of the draft can’t be read, whatever rows are still known', async () => {
  const p = project(), file = join(p.dir, 'draft.json'), had = readFileSync(file, 'utf8');
  p.shell('claims/app/ship.md', 'Old cost.', 'New cost.');
  const c = chat(p.root, fact(p, SHIP, { kind: 'change' })), head = async () => {
    const group = (await c.view()).groups[0]!;
    return [group.rows.length, workView(group.works![0]!, group.rows, { group, endReview: 'on' }).sections.find(s => s.key === 'promises')!.meta];
  };
  assert.deepEqual(await head(), [1, '1']);
  const losses = { gone: () => rmSync(file), emptied: () => writeFileSync(file, ''), 'cut short': () => writeFileSync(file, had.slice(0, 40)), 'chmod 0': () => chmodSync(file, 0) };
  for (const [what, lose] of Object.entries(losses)) {
    lose();
    // What was recorded under its name can be another draft's then, so none of it is a row of this one.
    assert.deepEqual(await head(), [0, "Can't be read"], what);
    rmSync(file, { force: true });
    writeFileSync(file, had);
  }
  assert.deepEqual(await head(), [1, '1'], 'put back');
  const claims = join(p.dir, 'spec/claims/app/ship.md'), words = readFileSync(claims, 'utf8');
  rmSync(claims);
  symlinkSync('cart.md', claims);
  assert.deepEqual(await head(), [1, "Can't be read"], "a promise's own file: its row stays");
  rmSync(claims);
  writeFileSync(claims, words);
  assert.deepEqual(await head(), [1, '1']);
});

test('while a promise’s file can’t be read, a recorded text shows only when it is what the chat kept last, and the readable ones stay the draft’s own', async () => {
  const p = project();
  p.shell('claims/app/ship.md', 'Old cost.', 'New cost.');
  const recorded = fact(p, SHIP, { kind: 'change' }), keep = () => keptRows(p, p.rows().rows);
  const same = keep();
  p.shell('claims/app/ship.md', 'New cost.', 'Newer cost.');
  const newer = keep(), file = join(p.dir, 'spec/claims/app/ship.md');
  rmSync(file);
  symlinkSync('cart.md', file);
  const words = async (more: Entry[]) => { const c = chat(p.root, [...recorded, ...more]), [row] = await c.rows(), [d] = (await c.open(row!.key)).drafts; return [row!.id, d!.change, d!.status, d!.after?.includes('New cost.')]; };
  assert.deepEqual(await words([same]), [SHIP, 'rewritten', 'unavailable', true]);
  assert.deepEqual(await words([same, newer]), [SHIP, 'rewritten', 'unavailable', undefined]);
  assert.deepEqual(await words([]), [SHIP, 'rewritten', 'unavailable', undefined], 'nothing kept: never the older text as now');
  // One promise nobody recorded, one readable, and the kept row of one put back since.
  p.shell('claims/app/cart.md', 'Old total.', 'New total.');
  const extra = { ...newer, data: { ...(newer.data as Entry), rows: [...(newer.data as { rows: object[] }).rows, { id: TAX, title: 'Kept tax', change: 'rewritten', words: 'a'.repeat(64) }, { id: TOTAL, title: 'Kept total', change: 'removed', words: 'a'.repeat(64) }] } };
  const c = chat(p.root, [extra]), rows = await c.rows();
  assert.deepEqual(rows.map(r => [r.id, r.title, r.drafts[0]!.change, r.drafts[0]!.status]).sort(), [[SHIP, 'Cost', 'rewritten', 'unavailable'], [TOTAL, 'Total', 'rewritten', 'pending']].sort());
  assert.ok((await c.open(rows.find(r => r.id === TOTAL)!.key)).drafts[0]!.after?.includes('New total.'));
});

test('a whole draft that can’t be read keeps its rows from the chat’s copy, and a recorded text only when it is the one kept last', async () => {
  for (const gone of ['spec', 'spec/manifest.json', 'base', 'chmod 0']) for (const moved of [false, true]) {
    const p = project();
    p.shell('claims/app/cart.md', 'Old total.', 'New total.');
    const recorded = fact(p, TOTAL, { kind: 'change' });
    p.shell('claims/app/ship.md', 'Old cost.', 'New cost.');
    if (moved) p.shell('claims/app/cart.md', 'New total.', 'Newer total.');
    const kept = keptRows(p, p.rows().rows);
    const locked = gone === 'chmod 0';
    if (locked) chmodSync(join(p.dir, 'spec'), 0);
    else rmSync(join(p.dir, gone), { recursive: true });
    const at = `${gone}, ${moved ? 'moved on since' : 'as recorded'}`, c = chat(p.root, [...recorded, kept]), rows = await c.rows();
    assert.deepEqual(rows.map(r => [r.id, r.title, r.drafts[0]!.change, rowWords(r)]), [[TOTAL, 'Total', 'rewritten', 'Draft unavailable'], [SHIP, 'Cost', 'rewritten', 'Draft unavailable']], at);
    const [total, ship] = await Promise.all(rows.map(async r => (await c.open(r.key)).drafts[0]!));
    assert.deepEqual([total!.after?.includes('New total.'), total!.before?.includes('Old total.'), ship!.after], moved ? [undefined, undefined, undefined] : [true, true, undefined], at);
    assert.ok((await c.view()).groups[0]!.works![0]!.promisesUnread, at);
    assert.equal(blockSentence(rows), "2 promises changed, none checked yet. 2 couldn't be read.", at);
    if (locked) chmodSync(join(p.dir, 'spec'), 0o700);
  }
});

test('a reading kept from an earlier look gives way to any edit, also one that keeps the size and the time', async () => {
  const make = () => {
    const p = project(), file = join(p.dir, 'spec/claims/app/cart.md');
    p.shell('claims/app/cart.md', 'Old total.', 'New total.');
    p.put('first-wording/claims/app/cart.md', p.read('spec/claims/app/cart.md'));
    utimesSync(file, 1000, 1000);
    const c = chat(p.root, [tracks(p.root)]);
    const now = async () => { const [row] = await c.rows(), [d] = (await c.open(row!.key)).drafts; return [d!.after?.split('\n')[2], d!.first, d!.firstWords?.split('\n')[2]]; };
    return { p, file, now };
  };
  const [words, first] = [make(), make()];
  await new Promise(done => setTimeout(done, 2100)); // only a draft at rest is kept
  for (const { now } of [words, words, first, first]) assert.deepEqual(await now(), ['New total.', 'same', 'New total.']);
  const was = statSync(words.file);
  words.p.shell('claims/app/cart.md', 'New total.', 'Now total.');
  utimesSync(words.file, 1000, 1000);
  const is = statSync(words.file);
  assert.deepEqual([is.size, is.mtimeMs, is.ino], [was.size, was.mtimeMs, was.ino]);
  assert.deepEqual(await words.now(), ['Now total.', 'reworded', 'New total.']);
  first.p.put('first-wording/claims/app/cart.md', first.p.read('spec/claims/app/cart.md').replace('New total.', 'Was total.'));
  assert.deepEqual(await first.now(), ['New total.', 'reworded', 'Was total.']);
});

test('a card of differences finds the row of a promise nobody recorded, and reads nothing from its words', async () => {
  const p = project();
  p.shell('claims/app/cart.md', 'Old total.', 'It was agreed that the total is live; this is not settled yet.');
  const at = '2026-12-30T10:00:00.000Z';
  const doc = { id: 'al_1', title: '1 place where this work differs from what you agreed', summary: 's', findings: [], approach: [], rejected: [], phase: 'open', next: { f: 0, a: 0, x: 0, q: 1 }, rev: 1, createdAt: at, updatedAt: at, differences: { draft: 'cart' },
    questions: [{ id: 'q1', topic: 'Total', ask: 'Which?', spec: TOTAL, recommendation: { choice: 'Keep', why: 'w' }, decision: { id: 'd1', text: 'Keep', ask: 'Which?', basis: 'stated', recordedBy: 'agent', at } }] };
  const c = chat(p.root, [tracks(p.root), call('a1', 'align'), { type: 'message', message: { role: 'toolResult', toolCallId: 'a1', toolName: 'align', isError: false, content: [{ type: 'text', text: 'ok' }], details: { v: 1, changes: [], line: '', doc } } }]);
  const data = await c.view(), group = data.groups[0]!, [question] = group.works![0]!.differing!.list;
  assert.deepEqual([question!.row, question!.state, group.rows[0]!.drafts[0]!.open], [group.rows[0]!.key, 'not-known', undefined]);
});

test('kept rows past the limit are said, and never make the work read as all landed', async () => {
  const p = project();
  p.shell('claims/app/cart.md', 'Old total.', 'New total.');
  const { rows } = p.rows();
  rmSync(p.dir, { recursive: true });
  const work = async (more?: number) => (await chat(p.root, [keptRows(p, rows, more)]).view()).groups[0]!;
  assert.deepEqual([(await work()).rows.map(r => [r.id, r.title, r.drafts[0]!.change]), (await work()).works![0]!.promisesNotKept], [[[TOTAL, 'Total', 'rewritten']], undefined]);
  assert.equal((await work(12)).works![0]!.promisesNotKept, 12);
  // A recorded change the copy doesn't have may be among those left out: it isn't called put back.
  const v = { kind: 'change', root: p.root, draft: 'cart', id: TAX, title: 'Tax', revision: 'r', callId: 'w1', at: 1, change: 'rewritten', before: 'a', after: 'b' };
  const tax = async (more?: number) => (await chat(p.root, [call('w1', 'edit'), { type: 'custom', customType: 'sova-spec-history', data: v }, keptRows(p, rows, more)]).rows()).find(r => r.id === TAX)!.drafts[0]!.change;
  assert.deepEqual([await tax(), await tax(12)], ['reverted', 'rewritten']);
});
