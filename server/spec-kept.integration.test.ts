// The agreed list kept with a chat, by real chats (the pi runtime, a scripted model, real tools): when it is saved, and
// that nothing of it reaches the model. The rule's own edges: spec-kept.test.ts; who else could read it: spec-kept-private.integration.test.ts.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { SPEC_HISTORY, SPEC_KEPT } from './harness/state-kinds';
import { readBranch } from './harness/pi/reader';
import { stateView } from './harness/state-view';
import { draftRows } from './spec-draft-rows';
import { keptWorks } from './spec-kept';

const { beginCase, cm, Recorded, sessionFile, workspace } = await import('./modes/tests/harness.fixture');
const { workerCase } = await import('./modes/tests/cases.fixture');
const { rowsOf } = await import('./transcript');
after(() => cm.disposeAllChats());

const DIR = '.sova/spec/drafts/views';
const bash = (command: string) => ({ toolCall: { name: 'bash', arguments: { command } } });
const place = (file: string, text: string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
const claims = (words: Record<string, string>) => `# §shop/page — Pages\n\n${Object.entries(words).map(([k, v]) => `## §shop.page/${k} — ${k} title\n\n${v}\n`).join('\n')}`;
/** A draft of the shop's spec as the draft tool leaves it, by its files. */
function draftFiles(was: Record<string, string>, now = was): Record<string, string> {
  const files = (words: Record<string, string>) => ({ 'manifest.json': '{"formatVersion":2,"claimsRoot":"claims"}\n', 'claims/shop/page.md': claims(words),
    'claims/shop/page.json': JSON.stringify(Object.fromEntries(Object.keys(words).map(k => [`§shop.page/${k}`, { kind: 'behavior' }]))) });
  const base = Object.entries(files(was)), hash = (v: string) => createHash('sha256').update(v).digest('hex');
  return Object.fromEntries([...base.map(([k, v]) => [`${DIR}/base/${k}`, v]), ...Object.entries(files(now)).map(([k, v]) => [`${DIR}/spec/${k}`, v]),
    [`${DIR}/draft.json`, JSON.stringify({ format: 'sova-spec-draft/1', name: 'views', base: { specExisted: true, claimsRoot: 'claims', files: Object.fromEntries(base.map(([k, v]) => [k, hash(v)])) } })]]);
}
const rows = (works: ReturnType<typeof keptWorks>) => works[0]?.rows?.map(r => `${r.change} ${r.title}`);
async function chat(name: string) {
  beginCase();
  const w = workspace(name, { files: { 'a.txt': 'a' } });
  const path = sessionFile(w);
  const id = JSON.parse(readFileSync(path, 'utf8').split('\n')[0]!).id as string;
  const r = await Recorded.open(path);
  return {
    w, r, path, header: `Replies are message ids in chat ${id}.\n\n`,
    list: join(w.cwd, DIR, 'agreed.md'),
    /** Rewinds to before a message, and waits until the file says so. */
    async back(entryId: string, done: () => Promise<boolean>) {
      await r.step('rewind', async r => { r.chat.handle({ send() {} } as never, { type: 'rewind', id: 'r1', entryId } as never); });
      for (let i = 0; i < 100 && !(await done()); i++) await new Promise(r => setTimeout(r, 20));
    },
    works: async () => keptWorks(stateView(await readBranch(path))),
    /** Every record in the file, those of a branch left behind included. */
    records: () => readFileSync(path, 'utf8').split('\n').filter(l => l.includes(`"${SPEC_KEPT.type}"`)).length,
  };
}

test('written and removed within one turn: the list is kept, by the step that wrote it', async () => {
  const c = await chat('kept-turn');
  const write = { name: 'write', arguments: { path: `${DIR}/agreed.md`, content: `${c.header}- A1. You said (ab12cd34): "blue paper".\n` } };
  // One message of the model's, whose tools run side by side: no turn ends before the folder goes, which it does once the
  // copy is in the chat's file, or after 5 s without one.
  const clear = `for i in $(seq 100); do grep -q '"${SPEC_KEPT.type}"' '${c.path}' && break; sleep 0.05; done; rm -r .sova`;
  await c.r.prompt('write the list and clean up', { toolCalls: [write, bash(clear).toolCall] }, { text: 'gone' });
  assert.ok(!existsSync(c.list));
  const [work, ...more] = await c.works();
  assert.equal(more.length, 0);
  assert.match(work!.list.text, /A1.*blue paper/);
  assert.deepEqual([work!.root, work!.draft, c.records()], [c.w.cwd, 'views', 1]);
  // A list grown step by step: one copy per change, none for the steps between.
  const add = (n: number) => bash(`mkdir -p ${DIR} && printf -- '- A${n}. You said (ab12cd34): "${n}".\\n' >> ${DIR}/agreed.md`);
  await c.r.prompt('again', bash(`mkdir -p ${DIR} && printf '%s\\n' '${c.header.trim()}' > ${DIR}/agreed.md`), add(1), bash('ls'), add(2), bash('cat a.txt'), { text: 'done' });
  assert.equal(c.records(), 4);
  await c.r.prompt('anything else', bash('ls'), { text: 'no' });
  assert.equal(c.records(), 4);
  await c.r.reopen();
  assert.match((await c.works())[0]!.list.text, /A2/);
});

test("a list a worker wrote while the chat was asleep is kept at the end of its next turn, never shown to its model or in its transcript", async () => {
  const c = await chat('kept-asleep');
  await c.r.prompt('hello', { text: 'hi' });
  place(c.list, `${c.header}- A1. You said (ab12cd34): "PLUMWORD".\n`);
  assert.equal(c.records(), 0);
  await c.r.reopen();
  assert.equal(c.records(), 0, 'opening a chat writes nothing');
  await c.r.prompt('how is it going', { text: 'well' });
  assert.match((await c.works())[0]!.list.text, /PLUMWORD/);
  const asked = c.r.model.calls.length;
  await c.r.prompt('and now', { text: 'still well' });
  await c.r.reopen();
  await c.r.prompt('and after a reload', { text: 'fine' });
  assert.ok(c.r.model.calls.length > asked);
  assert.doesNotMatch(JSON.stringify(c.r.model.calls.map(x => x.context)), /PLUMWORD/);
  const branch = await readBranch(c.path);
  assert.deepEqual(rowsOf(branch), rowsOf(branch.filter(h => !(h.kind === 'state' && h.key === SPEC_KEPT.type))), 'the transcript has no row of it');
});

test('a rewind to before the copy leaves it behind, and the next turn keeps the list as it stands now', async () => {
  const c = await chat('kept-rewind');
  await c.r.prompt('first', { text: 'one' });
  const branch = await readBranch(c.path);
  place(c.list, `${c.header}- A1. You said (ab12cd34): "old words".\n`);
  await c.r.prompt('second', { text: 'two' });
  assert.equal((await c.works()).length, 1);
  const second = (await readBranch(c.path)).find(h => h.kind === 'user' && !branch.some(b => b.id === h.id))!;
  await c.back(second.id!, async () => !(await c.works()).length);
  assert.deepEqual(await c.works(), []);
  await c.r.prompt('second again', { text: 'two again' });
  assert.match((await c.works())[0]!.list.text, /old words/, 'the file never changed, yet the new branch has its copy');
  assert.equal(c.records(), 2);
});

test('promises changed by shell alone are kept at the end of the turn, and stay when the draft goes in the next', async () => {
  const c = await chat('kept-rows');
  for (const [file, text] of Object.entries(draftFiles({ price: 'It costs 3.', photo: 'It has a photo.' }))) place(join(c.w.cwd, file), text);
  place(c.list, `${c.header}- A1. You said (ab12cd34): "blue paper".\n`);
  await c.r.prompt('hello', { text: 'hi' });
  assert.deepEqual([rows(await c.works()), c.records()], [[], 1], 'the draft changes nothing yet');
  // As many bytes as before, by a program: no edit is on record.
  await c.r.prompt('change it', bash(`sed -i 's/costs 3/costs 4/' ${DIR}/spec/claims/shop/page.md`), bash('ls'), { text: 'done' });
  assert.deepEqual([rows(await c.works()), c.records()], [['rewritten price title'], 2]);
  assert.equal(stateView(await readBranch(c.path)).has(SPEC_HISTORY), false);
  // Changed once more and cleaned up, all in one reply.
  await c.r.prompt('finish', bash(`printf '\\n## §shop.page/plum — PLUMWORD title\\n\\nIt is blue.\\n' >> ${DIR}/spec/claims/shop/page.md`), bash('rm -r .sova'), { text: 'gone' });
  assert.ok(!existsSync(c.list));
  assert.deepEqual([rows(await c.works()), c.records()], [['rewritten price title', 'added PLUMWORD title'], 3]);
  await c.r.reopen();
  const asked = c.r.model.calls.length;
  await c.r.prompt('and now', { text: 'nothing' });
  assert.deepEqual([rows(await c.works())?.length, c.records()], [2, 3]);
  assert.ok(c.r.model.calls.length > asked);
  // The model saw what it typed itself, and never the record.
  assert.doesNotMatch(JSON.stringify(c.r.model.calls.map(x => x.context)), /sova-spec-kept|rowsAt|moreRows|"words"/);
  const branch = await readBranch(c.path);
  assert.deepEqual(rowsOf(branch), rowsOf(branch.filter(h => !(h.kind === 'state' && h.key === SPEC_KEPT.type))));
});

test('saved a change at a time, the whole set is there: in a chat reopened with its draft gone, and after a rewind to between two of them', async () => {
  const c = await chat('kept-edits'), few = ['price', 'photo', 'stock', 'colour', 'weight', 'origin'];
  const all = (words: string) => Object.fromEntries(few.map(n => [n, words]));
  for (const [file, text] of Object.entries(draftFiles(all('Before.'), { ...all('After.'), price: 'It costs 3.' }))) place(join(c.w.cwd, file), text);
  const list = (n: number) => `${c.header}${Array.from({ length: n }, (_, i) => `- A${i + 1}. You said (ab12cd34): "words ${i + 1}".\n`).join('')}`;
  place(c.list, list(1));
  const now = () => draftRows(c.w.cwd, 'views').rows.map(({ id, title, change, words }) => ({ id, title, change, words }));
  const kept = async () => (await c.works())[0]!.rows;
  const page = `${DIR}/spec/claims/shop/page.md`, stood: ReturnType<typeof now>[] = [];
  const say = async (what: string, ...calls: ReturnType<typeof bash>[]) => {
    await c.r.prompt(what, ...calls, { text: 'done' });
    assert.deepEqual(await kept(), now(), what);
    stood.push(now());
  };
  await say('start');
  await say('price once', bash(`sed -i 's/costs 3/costs 4/' ${page}`));
  await say('the list', { toolCall: { name: 'write', arguments: { path: `${DIR}/agreed.md`, content: list(2) } } } as never);
  await say('price twice', bash(`sed -i 's/costs 4/costs 5/' ${page}`));
  await say('photo put back', bash(`python3 -c "import re;p='${page}';s=open(p).read();open(p,'w').write(re.sub(r'(photo title\\n\\n)After', r'\\1Before', s))"`));
  assert.deepEqual(stood.map(s => s.length), [6, 6, 6, 6, 5]);
  assert.equal(new Set(stood.map(s => s[0]!.words)).size, 3, 'the price in three versions');
  const saved = stateView(await readBranch(c.path)).list(SPEC_KEPT).map(r => r.data);
  assert.deepEqual(saved.map(s => s.rows ? 'whole' : s.edits ? 'edits' : 'list'), ['whole', 'edits', 'list', 'edits', 'edits']);
  // Its folder gone, and the chat opened anew from its file.
  rmSync(join(c.w.cwd, '.sova'), { recursive: true });
  await c.r.reopen();
  assert.deepEqual(await kept(), stood[4]);
  const said = (await readBranch(c.path)).filter(h => h.kind === 'user').map(h => h.id!);
  await c.back(said[4]!, async () => (await kept())?.length === 6);
  assert.deepEqual([await kept(), /words 2/.test((await c.works())[0]!.list.text)], [stood[3], true], 'as it stood after the price changed twice');
  await c.r.reopen();
  await c.back(said[2]!, async () => !/words 2/.test((await c.works())[0]!.list.text));
  assert.deepEqual([await kept(), /words 2/.test((await c.works())[0]!.list.text)], [stood[1], false], 'and before the list changed');
  await c.r.prompt('go on', { text: 'fine' });
  assert.deepEqual([await kept(), c.records()], [stood[1], 5], 'a turn without the draft saves nothing');
});

test("what a worker changed, or a chat that closed before its turn ended, is kept at the end of the next turn, unseen by the model", async () => {
  const c = await chat('kept-rows-late');
  await c.r.prompt('hello', { text: 'hi' });
  for (const [file, text] of Object.entries(draftFiles({ price: 'It costs 3.' }, { price: 'It costs 3.', plum: 'It is blue.' }))) place(join(c.w.cwd, file), text);
  const file = join(c.w.cwd, DIR, 'spec/claims/shop/page.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace('plum title', 'PLUMWORD title'));
  place(c.list, `${c.header}- A1. You said (ab12cd34): "blue paper".\n`);
  await c.r.reopen();
  assert.equal(c.records(), 0, 'opening a chat writes nothing');
  await c.r.prompt('how is it going', { text: 'well' });
  assert.deepEqual([rows(await c.works()), c.records()], [['added PLUMWORD title'], 1]);
  await c.r.prompt('and now', { text: 'still well' });
  assert.equal(c.records(), 1);
  assert.doesNotMatch(JSON.stringify(c.r.model.calls.map(x => x.context)), /PLUMWORD/);
});

test("a worker keeps no copy of its own, and what it records of its changes is as before", async () => {
  beginCase();
  const w = workspace('kept-worker', { git: true, files: { [`${DIR}/agreed.md`]: '- A1. You said (ab12cd34): "x".\n' } });
  await workerCase(w, { minorModes: ['spec'] }, {}, async r => {
    const id = readFileSync(r.path, 'utf8').split('\n')[0]!;
    writeFileSync(join(w.cwd, DIR, 'agreed.md'), `Replies are message ids in chat ${JSON.parse(id).id}.\n- A1. You said (ab12cd34): "y".\n`);
    await r.prompt('work', bash('ls'), { text: 'done' });
    const state = stateView(await readBranch(r.path));
    assert.deepEqual([state.has(SPEC_KEPT), state.has(SPEC_HISTORY)], [false, false]);
  });
  rmSync(join(w.cwd, '.sova'), { recursive: true });
});
