// A piece of work read from its draft's own files, on the wire of the Spec tab. Invented drafts in a scratch project.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import type { SessionSummary } from '../shared/protocol';
import type { SpecPart, SpecPartName, SpecWork } from '../shared/session-spec';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'session-spec-work-')));
after(() => rmSync(tmp, { recursive: true, force: true }));
const agent = join(tmp, 'agent');
process.env.PI_CODING_AGENT_DIR = agent;
const folder = join(agent, 'sessions', 'proj');
mkdirSync(folder, { recursive: true });
const { liveSessionSpec, readSessionSpec } = await import('./session-spec');
const { divisionLines, MAX_PART, namedFirst, readReport, scrub, cut } = await import('./session-spec-work');
const { reportOn } = await import('../src/lib/spec-work');
const { rewordedPromises } = await import('../pi-config/extensions/spec/core/agreed.mjs');
const { passages } = await import('./spec-comparison');

type Entry = Record<string, unknown>;
const P = '§app.page/export', Q = '§app.page/print', LONG = '§app.page/export-list';
/** Its words; a first line that opens with "# " is its title. */
const claim = (id: string, words: string) => {
  const [, title = `${id.split('/')[1]} title`, body] = /^(?:# (.*)\n)?([^]*)$/.exec(words)!;
  return `## ${id} — ${title}\n\n${body}\n\n`;
};
let seq = 0;

/** A project of its own, with one draft's files. `spec` and `base` are the words of each promise. */
function project(files: Record<string, string | Buffer> = {}, words: { base?: Record<string, string>; spec?: Record<string, string>; first?: Record<string, string> } = {}, draft = 'views') {
  const root = join(tmp, `project-${++seq}`), dir = join(root, '.sova/spec/drafts', draft);
  const put = (rel: string, body: string | Buffer) => { const file = join(dir, rel); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, body); };
  const manifest = JSON.stringify({ formatVersion: 2, grammar: { claimsRoot: 'claims/', directoryKinds: ['section'] } });
  const tree = (at: string, promises: Record<string, string>, whole = true) => {
    if (whole) put(`${at}/manifest.json`, manifest);
    put(`${at}/claims/app/page.md`, `# Page\n\n${Object.entries(promises).map(([id, text]) => claim(id, text)).join('')}`);
    put(`${at}/claims/app/page.json`, JSON.stringify(Object.fromEntries(Object.keys(promises).map(id => [id, { kind: 'behavior', code: ['src/a.ts'] }]))));
  };
  tree('base', words.base ?? { [P]: 'Old words.' });
  tree('spec', words.spec ?? { [P]: 'New words.', [Q]: 'Prints.' });
  if (words.first) tree('first-wording', words.first, false);
  const sha = (rel: string) => createHash('sha256').update(readFileSync(join(dir, 'base', rel))).digest('hex');
  put('draft.json', JSON.stringify({ createdAt: '1970-01-01T00:00:00.001Z', base: { files: Object.fromEntries(['manifest.json', 'claims/app/page.md', 'claims/app/page.json'].map(rel => [rel, sha(rel)])) } }));
  for (const [rel, body] of Object.entries(files)) put(rel, body);
  return { root, dir, put };
}
const change = (root: string, id: string, extra: Entry = {}): Entry[] => {
  const callId = `c${++seq}`;
  return [{ type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id: callId, name: 'edit', arguments: {} }] } },
    { type: 'custom', customType: 'sova-spec-history', data: { kind: 'change', id, root, title: `${id.split('/')[1]} title`, callId, draft: 'views', at: 5000, revision: 'v1', change: 'rewritten', before: 'a', after: 'b', ...extra } }];
};
const user = (id: string, text = 'words') => ({ id, type: 'message', message: { role: 'user', content: [{ type: 'text', text }] } });
const SPEC_ON = { type: 'custom', customType: 'mode', data: { active: { version: 1, mode: 'normal', strict: false, minorModes: ['spec', 'align'] } } };
function session(root: string, entries: Entry[], sessionId = `01a2b3c4-aaaa-7bbb-8ccc-${String(++seq).padStart(12, '0')}`) {
  const path = join(folder, `${sessionId}.jsonl`);
  let parent: unknown = null;
  const lines = entries.map((entry, i) => { const line = { id: `e${i}`, parentId: parent, ...entry }; parent = line.id; return line; });
  writeFileSync(path, [{ type: 'session', version: 3, id: sessionId, cwd: root }, ...lines].map(line => JSON.stringify(line)).join('\n') + '\n');
  return { path, id: sessionId };
}
const depsOf = (root: string): typeof liveSessionSpec => ({ ...liveSessionSpec, listSessions: async () => [] as SessionSummary[],
  projects: () => [{ id: 'prj_test', root, name: 'Test' }], titles: async () => new Map(), endReview: () => true,
  compare: async (at, draft, id) => {
    const now = (tree: string) => { try { return passages(readFileSync(join(at, '.sova/spec/drafts', draft!, tree, 'claims/app/page.md'), 'utf8')).get(id); } catch { return undefined; } };
    const before = now('base'), after = now('spec');
    return before === undefined && after === undefined ? undefined
      : { revision: 'v1', files: [], title: `${id} title`, before, after, change: before === after ? 'reverted' : 'rewritten', status: 'pending' };
  } });
async function view(path: string, root: string, over: Partial<typeof liveSessionSpec> = {}) {
  const answer = await readSessionSpec(path, { ...depsOf(root), ...over });
  assert.equal(answer.read, 'ok');
  return answer;
}
type View = Awaited<ReturnType<typeof view>>;
const workOf = (data: View): SpecWork => { const works = data.groups.flatMap(g => g.works ?? []); assert.equal(works.length, 1); return works[0]!; };
const rowOf = (data: View, id: string) => data.groups.flatMap(g => g.rows).find(r => r.id === id)!.drafts[0]!;
const partOf = (path: string, root: string, work: string, part: SpecPartName, report?: string): Promise<SpecPart> => readSessionSpec(path, depsOf(root), { part, work, report });
const LIST = '- A1. You said (aaaa1111): "words".\n- ~~A2. You accepted (bbbb2222): old.~~ (replaced by A3)\n- A3. You accepted (bbbb2222): new.\n';

/** One draft, a chat that changed two of its promises, and what the tab reads of it. */
async function read(files: Record<string, string | Buffer>, words: Parameters<typeof project>[1] = {}, entries: Entry[] = [SPEC_ON]) {
  const { root, dir, put } = project(files, words);
  const chat = session(root, [...entries, ...change(root, P), ...change(root, Q)]);
  const data = await view(chat.path, root);
  return { root, dir, put, chat, data, again: () => view(chat.path, root) };
}

// ---------------------------------------------------------------- without a list

test('work with no agreed list answers exactly as if nothing sat beside its draft', async () => {
  const plain = await read({});
  const beside = { 'reports/division.md': `- ${P} — nobody\n`, 'reports/w.md': `# Report: W\n\n## ${P}\n**Met**: yes\n`, 'reports/check.md': 'Fine.' };
  const full = project(beside, { first: { [P]: 'First words.' } });
  // The same chat, moved: only what sits beside the draft differs.
  const moved = readFileSync(plain.chat.path, 'utf8').replaceAll(plain.root, full.root);
  writeFileSync(plain.chat.path, moved);
  const data = await view(plain.chat.path, full.root);
  assert.deepEqual(Object.keys(data), ['read', 'spec', 'needs', 'groups', 'gaps', 'warnings']);
  const shape = (v: View) => JSON.stringify({ ...v, groups: v.groups.map(g => ({ ...g, key: '', projectKey: '', worktree: '', rows: g.rows.map(r => ({ ...r, key: '' })) })) });
  assert.equal(shape(data), shape(plain.data));
  assert.deepEqual(Object.keys(data.groups[0]!), ['key', 'projectKey', 'project', 'worktree', 'rows']);
  assert.deepEqual(Object.keys(data.groups[0]!.rows[0]!.drafts[0]!), Object.keys(plain.data.groups[0]!.rows[0]!.drafts[0]!));
});

test('with a list too, a worker still waiting for its brief is no missing activity', async () => {
  const waits = session('', []), ref = { type: 'custom_message', customType: 'subagent-complete', content: `### w (Test) — done\nSession: ${waits.path}\nModel: local\n` };
  const { data } = await read({ 'agreed.md': LIST }, {}, [SPEC_ON, ref]);
  assert.deepEqual([data.gaps, workOf(data).agreed.state], [[], 'ok']);
  writeFileSync(waits.path, `${readFileSync(waits.path, 'utf8')}${JSON.stringify(user('u1'))}\n`);
  assert.deepEqual((await read({ 'agreed.md': LIST }, {}, [SPEC_ON, ref])).data.gaps, ['Worker 1: ownership could not be confirmed.']);
});

test('another chat’s list in a shared checkout is neither shown nor opened; one of this chat’s is, by any of three signs', async () => {
  const { root, put } = project({ 'agreed.md': `Replies are message ids in chat someone-else-1.\n${LIST}` });
  const quiet = session(root, [SPEC_ON]);
  const none = await view(quiet.path, root);
  assert.deepEqual(none.groups, []);
  assert.doesNotMatch(JSON.stringify(none), /views/);
  const touched = await view(session(root, [SPEC_ON, ...change(root, P)]).path, root);
  assert.equal(workOf(touched).draft, 'views');
  put('agreed.md', `Replies are message ids in chat ${quiet.id}.\n${LIST}`);
  const named = await view(quiet.path, root);
  assert.deepEqual([named.groups[0]!.rows.map(r => r.id), workOf(named).agreed.state], [[P, Q], 'ok'], 'a block of its own, with what the draft changes, before any change on record');
  put('agreed.md', LIST);
  const elsewhere = join(tmp, `cwd-${++seq}`);
  mkdirSync(elsewhere);
  const tree = (status: string) => ({ type: 'custom', customType: 'worktrees', data: { version: 1, trees: [{ path: root, branch: 'feat/x', base: 'a'.repeat(40), status, session: 'any', how: 'created', at: 1,
    ...(status === 'merged' ? { merge: { target: 'master', sha: 'b'.repeat(40), at: 2, how: 'detected' } } : {}) }] } });
  assert.equal(workOf(await view(session(elsewhere, [SPEC_ON, tree('active')]).path, root)).draft, 'views', 'a tracked worktree');
  assert.equal(workOf(await view(session(elsewhere, [SPEC_ON, tree('merged')]).path, root)).source, 'files', 'landed, its folder still there');
  assert.deepEqual((await view(session(elsewhere, [SPEC_ON, tree('dropped')]).path, root)).groups, []);
});

test('two chats tracking one worktree don’t show each other’s list; one that takes over does once it touches the draft or signs the list', async () => {
  const { root, put } = project();
  const elsewhere = join(tmp, `cwd-${++seq}`);
  mkdirSync(elsewhere);
  const tracks = { type: 'custom', customType: 'worktrees', data: { version: 1, trees: [{ path: root, branch: 'feat/x', base: 'a'.repeat(40), status: 'active', session: 'any', how: 'attached', at: 1 }] } };
  const [writer, other] = [session(elsewhere, [SPEC_ON, tracks]), session(elsewhere, [SPEC_ON, tracks])];
  const list = `Replies are message ids in chat ${writer.id}.\n\n- A1. You said (aaaa1111): "their quoted words".\n\nNeeds you: their question?\n`;
  put('agreed.md', list);
  const worksIn = async (path: string) => (await view(path, root)).groups.flatMap(g => g.works ?? []);
  assert.equal((await worksIn(writer.path)).length, 1);
  const theirs = await view(other.path, root);
  assert.deepEqual([theirs.groups, theirs.needs], [[], []]);
  assert.equal((await partOf(other.path, root, (await worksIn(writer.path))[0]!.key, 'agreed')).read, 'not-read', 'nor with the other chat’s key');
  assert.equal((await worksIn(session(elsewhere, [SPEC_ON, tracks, ...change(root, P)]).path)).length, 1, 'after its first touch');
  put('agreed.md', `${list}\nReplies are message ids in chat ${other.id}.\n\n- A2. You said (bbbb1111): mine.\n`);
  assert.equal((await worksIn(other.path)).length, 1, 'after it signs the list');
});

// ---------------------------------------------------------------- the list

test('the list counts the lines that stand and the replaced ones, and is given whole, in order', async () => {
  const here = '01a2b3c4-aaaa-7bbb-8ccc-aaaaaaaaaaaa';
  const text = `Replies are message ids in chat ${here}.\n\n${LIST}\nLeft to us: the colour.\n\nReplies are message ids in chat 0f0f0f0f-aaaa-7bbb-8ccc-bbbbbbbbbbbb.\n\n- A4. You said (aaaa1111): there.\n\nNeeds you: which size?\n`;
  const { root } = project({ 'agreed.md': text });
  // aaaa1111 is one message of the user's; bbbb2222 is two.
  const chat = session(root, [user('aaaa1111'), user('bbbb22221'), user('bbbb22222'), { id: 'cccc', type: 'message', message: { role: 'assistant', content: [] } }], here);
  const data = await view(chat.path, root), work = workOf(data);
  assert.deepEqual([work.agreed.state === 'ok' && [work.agreed.lines, work.agreed.replaced], work.source], [[3, 1], 'files']);
  const part = await partOf(chat.path, root, work.key, 'agreed');
  assert.ok(part.read === 'ok' && part.part === 'agreed');
  assert.deepEqual(part.blocks.map(b => b.kind === 'chat' ? ['chat', b.here] : b.kind === 'line' ? [b.id, b.said, b.replaced, b.jump?.rowId] : [b.kind, 'body' in b ? b.body : b.text]), [
    ['chat', true], ['A1', 'said', false, 'aaaa1111'], ['A2', 'accepted', true, undefined], ['A3', 'accepted', false, undefined], ['left', 'the colour.'],
    ['chat', false], ['A4', 'said', false, undefined], ['needs', 'which size?'],
  ]);
  assert.match(JSON.stringify(part), /\(aaaa1111\)/, 'a short reply id stays as written');
  assert.doesNotMatch(JSON.stringify([part, data]), /01a2b3c4|0f0f0f0f/);
  assert.deepEqual(data.needs.map(n => [n.kind, n.text, n.work]), [['waiting', 'which size?', work.key]]);
});

test('Show Reply finds only a message of the user’s, on the branch on screen', async () => {
  const id = '01a2b3c4-aaaa-7bbb-8ccc-cccccccccccc';
  const { root } = project({ 'agreed.md': `Replies are message ids in chat ${id}.\n- A1. You said (aaaa1111).\n- A2. You said (dddd1111).\n- A3. You said (eeee1111, ffff1111).\n` });
  const chat = session(root, [{ id: 'aaaa1111', type: 'message', message: { role: 'assistant', content: [{ type: 'text', text: 'x' }] } },
    user('dddd1111'), { ...user('ffff1111'), parentId: 'aaaa1111' }], id);
  const part = await partOf(chat.path, root, workOf(await view(chat.path, root)).key, 'agreed');
  assert.ok(part.read === 'ok' && part.part === 'agreed');
  assert.deepEqual(part.blocks.flatMap(b => b.kind === 'line' ? [b.jump?.rowId] : []), [undefined, undefined, 'ffff1111'], 'the agent’s, rewound past, then the first that is found');
});

test('a quote that names message ids in chat titles is only the user\u2019s words: its line is whole, and the lines after it keep Show Reply', async () => {
  const id = '01a2b3c4-aaaa-7bbb-8ccc-cccccccccccc';
  const { root } = project({ 'agreed.md': `Replies are message ids in chat ${id}.\n\n- A1. You said (dddd1111): "hide message ids in chat titles, please".\n- A2. You said (ffff1111): "print it".\n` });
  const chat = session(root, [user('dddd1111'), user('ffff1111')], id), work = workOf(await view(chat.path, root));
  assert.deepEqual(work.agreed.state === 'ok' && [work.agreed.lines, work.agreed.replaced], [2, 0]);
  const part = await partOf(chat.path, root, work.key, 'agreed');
  assert.ok(part.read === 'ok' && part.part === 'agreed');
  assert.deepEqual(part.blocks.flatMap(b => b.kind === 'line' ? [[b.id, b.jump?.rowId, b.text]] : []),
    [['A1', 'dddd1111', '- A1. You said (dddd1111): "hide message ids in chat titles, please".'], ['A2', 'ffff1111', '- A2. You said (ffff1111): "print it".']]);
});

// ---------------------------------------------------------------- files that can't be read

const FILES = { agreed: 'agreed.md', division: 'reports/division.md', check: 'reports/check.md', report: 'reports/w.md' } as const;
for (const [part, file] of Object.entries(FILES) as [keyof typeof FILES, string][]) {
  test(`${file}: a link, a folder, binary or too much of it says why, and the rest of the block still reads`, async () => {
    const whole = { 'agreed.md': LIST, 'reports/division.md': `- ${P} — Ann\n`, 'reports/check.md': 'Fine.', 'reports/w.md': `# Report: Ann\n\n## ${P}\n**Met**: yes\n` };
    const state = (w: SpecWork) => ({ agreed: w.agreed, division: w.division, check: w.check, report: w.reports.find(r => r.name === 'w')?.unreadable })[part] as { why?: string; tooLong?: true } | undefined;
    const others = (w: SpecWork) => [part === 'agreed' || w.agreed.state === 'ok', part === 'division' || w.division.state === 'present', part === 'check' || w.check.state === 'present',
      part === 'report' || w.reports.some(r => r.name === 'Ann' && r.promises.length === 1)];
    const secret = join(tmp, 'outside.md');
    writeFileSync(secret, '- A1. You said: outside words\n');
    const cases: [string, (path: string) => void, RegExp, true | undefined][] = [
      ['link', path => symlinkSync(secret, path), /it is a link/, undefined],
      ['folder', path => mkdirSync(path), /it is a folder/, undefined],
      ['binary', path => writeFileSync(path, Buffer.from([0x41, 0xff, 0xfe, 0])), /it is not text/, undefined],
      ['too long', path => writeFileSync(path, 'é'.repeat(MAX_PART / 2) + 'x'), /over 256 KB/, true],
    ];
    for (const [name, make, why, tooLong] of cases) {
      const { root, dir, chat } = await read(whole);
      rmSync(join(dir, file));
      make(join(dir, file));
      const data = await view(chat.path, root), work = workOf(data);
      assert.match(state(work)?.why ?? '', why, name);
      assert.equal(state(work)?.tooLong, tooLong, name);
      assert.ok(others(work).every(Boolean), `${name}: the rest reads`);
      const opened = await partOf(chat.path, root, work.key, part, work.reports.find(r => r.name === 'w')?.key);
      assert.ok(opened.read === 'not-read');
      assert.match(opened.why, why, name);
      assert.equal(opened.tooLong, tooLong);
      assert.doesNotMatch(JSON.stringify([data, opened]), /outside words/);
    }
    // To the byte: 256 KB is shown, whole.
    const body = part === 'report' ? '# Report: w\n' : '';
    const { root, dir, chat } = await read(whole);
    writeFileSync(join(dir, file), body + 'x'.repeat(MAX_PART - body.length));
    const work = workOf(await view(chat.path, root));
    const opened = await partOf(chat.path, root, work.key, part, work.reports.find(r => r.name === 'w')?.key);
    assert.ok(opened.read === 'ok');
    assert.ok(JSON.stringify(opened).length > MAX_PART);
  });
}

test('a folder of the draft that is a link is not followed, whichever it is', async () => {
  const other = project({ 'agreed.md': '- A1. You said: outside words\n', 'reports/w.md': '# Report: Outside\n' }, { first: { [P]: 'outside words' } });
  for (const name of ['reports', 'first-wording']) {
    const { root, dir, chat } = await read({ 'agreed.md': LIST });
    symlinkSync(join(other.dir, name), join(dir, name));
    const data = await view(chat.path, root), work = workOf(data);
    if (name === 'reports') assert.deepEqual([work.reports, work.reportsUnread], [[], { why: 'it is a link' }]);
    else assert.deepEqual([work.firstWording, rowOf(data, P).first], [{ state: 'unreadable', why: 'it is a link' }, undefined]);
    assert.doesNotMatch(JSON.stringify(data), /outside|Outside/);
  }
  const { root } = project();
  symlinkSync(other.dir, join(root, '.sova/spec/drafts/linked'));
  assert.deepEqual((await view(session(root, change(root, P, { draft: 'linked' })).path, root)).groups.flatMap(g => g.works ?? []), []);
});

// ---------------------------------------------------------------- the first wording

const WORDS = {
  base: { [P]: 'Old.', [Q]: 'Old print.', '§app.page/kept': 'Same.' },
  spec: { [P]: 'Newer.', [LONG]: 'Added later.', [Q]: 'New print.', '§app.page/kept': 'Same.' },
  first: { [P]: 'New.', [Q]: 'New print.', '§app.page/gone': 'Was here.', '§app.page/kept': 'Same.' },
};
test('how each promise’s wording moved is what the draft tool says, reading only the files that matter', async () => {
  const { root, dir } = project({ 'agreed.md': LIST }, WORDS);
  // Another file broken in the whole trees, which the tab has no reason to open.
  const ids = [P, Q, LONG, '§app.page/gone'];
  const chat = session(root, ids.flatMap(id => change(root, id)));
  const data = await view(chat.path, root);
  const tool = new Map(rewordedPromises(dir, true).promises.map(p => [p.id, p.state]));
  assert.deepEqual(ids.map(id => rowOf(data, id).first), ids.map(id => tool.get(id)));
  assert.deepEqual(ids.map(id => rowOf(data, id).first), ['reworded', 'same', 'added', 'removed']);
  assert.doesNotMatch(JSON.stringify(data), /Newer|Was here/, 'wording only in an opened row');
  const row = data.groups[0]!.rows.find(r => r.id === P)!;
  const opened = await readSessionSpec(chat.path, depsOf(root), row.key);
  assert.ok(opened.read === 'ok');
  assert.match(opened.drafts[0]!.firstWords!, /New\./);
  assert.equal(opened.drafts[0]!.first, 'reworded', 'the opened row and the closed one agree');
});

test('with no first wording saved nothing is said of it; one that is empty or partly unreadable says why, and labels nothing', async () => {
  const list = { 'agreed.md': LIST };
  const none = await read(list);
  assert.deepEqual([workOf(none.data).firstWording, rowOf(none.data, P).first], [{ state: 'none' }, undefined]);
  mkdirSync(join(none.dir, 'first-wording'));
  const empty = await none.again();
  assert.deepEqual([workOf(empty).firstWording, rowOf(empty, P).first], [{ state: 'unreadable', why: 'it holds no file' }, undefined]);
  const broken = await read({ ...list, 'first-wording/claims/app/page.md': Buffer.from([0xff, 0xfe]) });
  assert.equal(workOf(broken.data).firstWording.state, 'present');
  assert.match(workOf(broken.data).firstUnread?.why ?? '', /claims\/app\/page\.md: it is not text/);
  assert.deepEqual([rowOf(broken.data, P).first, rowOf(broken.data, Q).first], [undefined, undefined], 'never called unchanged');
});

// ---------------------------------------------------------------- the division

test('a promise’s line in the division is the first that names its whole id, as written', () => {
  const lines = divisionLines(`# Division of ${LONG}\n- ${LONG} — Ann (all)\n- ${P} — Bo\n- ${P}: again\nSee ${Q}.\n`);
  assert.equal(lines.get(P)!.line, `- ${P} — Bo`);
  assert.equal(lines.get(LONG)!.line, `# Division of ${LONG}`);
  assert.equal(lines.get(Q)!.line, `See ${Q}.`);
});
test('a division that is there but blank is nothing on record; what the chat kept of one still says so', async () => {
  for (const blank of ['', ' \n\n']) {
    const { root, chat, data, put } = await read({ 'agreed.md': LIST, 'reports/division.md': blank });
    assert.deepEqual([workOf(data).division, workOf(data).was], [{ state: 'none' }, undefined]);
    const copied = workOf(await view(session(root, [SPEC_ON, kept(root, LIST), ...change(root, P)]).path, root));
    assert.deepEqual([copied.division, copied.was?.division], [{ state: 'none' }, true]);
    put('reports/division.md', `- ${P} — Ann\n`);
    assert.equal(workOf(await view(chat.path, root)).division.state, 'present');
  }
});

test('the names a division’s line gives come first, in its order; whole names only, a successor as the one it follows', () => {
  const order = (line: string | undefined, ...names: string[]) => namedFirst(names, n => n, line && `- ${P} — ${line}`).join(', ');
  const four = ['Checker-2', 'Checker-4', 'Facts builder', 'List builder'];
  assert.equal(order('List builder (page); Facts builder (wire)', ...four), 'List builder, Facts builder, Checker-2, Checker-4', 'the line’s own order');
  for (const line of ['Facts builder', '**facts builder**: all of it', 'the wire (Facts-Builder)', 'List maker and FACTS BUILDER with help', '| Facts builder | wire |', 'built by `Facts builder`.', 'x - Facts builder - wire', 'Facts builder/Ann'])
    assert.equal(order(line, ...four), 'Facts builder, Checker-2, Checker-4, List builder', line);
  assert.equal(order('Facts builder', 'Checker', 'Facts-builder'), 'Facts-builder, Checker', 'a file’s name for want of a title');
  assert.equal(order('Search and Filter, Ann', 'Bo', 'Search and Filter'), 'Search and Filter, Bo', 'a joining word inside a name');
  assert.equal(order('C++ (a) helper; Ann', 'Ann', 'C++ (a) helper'), 'C++ (a) helper, Ann', 'signs in a name');
  // Whoever took over: both in the order they had; one the line names itself stands where it is named.
  assert.equal(order('List builder; Facts builder', 'Checker', 'Facts builder-2', 'Facts builder', 'List builder-12'), 'List builder-12, Facts builder-2, Facts builder, Checker');
  assert.equal(order('Ann, Bo, Ann-2', 'Ann-2', 'Bo', 'Ann'), 'Ann, Bo, Ann-2');
  // Lookalikes, words beside a name, and lines that name nobody here or nothing at all.
  for (const [line, ...names] of [['Checker of the deck', 'Ann', 'Checker'], ['Facts builder', 'Ann', 'builder'], ['Facts builder', 'Ann', 'Facts'], ['Worker-20', 'Ann', 'Worker-2'], ['Worker-2', 'Ann', 'Worker-20'], ['Worker-2', 'Ann', 'Worker'],
    ['Annabel', 'Bo', 'Ann'], ['Bo’s helper', 'Ann', 'Bo'], ['Cy', 'Ann', 'Bo'], ['nobody: no phone', 'Ann', 'Bo'], ['', 'Bo', 'Ann'], ['…', 'Ann', '—'], ['Ann', 'Bo', '***'], [undefined, 'Bo', 'Ann']] as [string | undefined, ...string[]][])
    assert.equal(order(line, ...names), names.join(', '), `${line}: ${names}`);
  assert.equal(order(P, 'Ann', 'page'), 'Ann, page', 'nor is a part of the promise’s own id a name');
});
test('a row and its opened row name first who the division gives the promise; counts, says met and the Team section stay, and without a line so does the order', async () => {
  const report = (who: string, p: string, says = 'yes') => `# Report: ${who}\n\n## ${p}\n**Met**: ${says}\n`;
  const files = { 'agreed.md': LIST, 'reports/a.md': `${report('Checker-2', P)}\n## ${Q}\n**Met**: yes\n`, 'reports/b.md': report('Checker-4', P, 'no'), 'reports/c.md': `${report('Facts builder-2', P)}\n## ${Q}\n**Met**: yes\n`, 'reports/d.md': report('List builder', P) };
  const divided = await read({ ...files, 'reports/division.md': `- ${P} — List builder (page); Facts builder (wire). Checked by all.\n` }), before = await read(files);
  const names = (d: { reports?: { name: string }[] }) => d.reports!.map(r => r.name);
  const first = ['List builder', 'Facts builder-2', 'Checker-2', 'Checker-4'], today = ['Checker-2', 'Checker-4', 'Facts builder-2', 'List builder'];
  assert.deepEqual([names(rowOf(divided.data, P)), names(rowOf(before.data, P))], [first, today]);
  assert.deepEqual(names(rowOf(divided.data, Q)), ['Checker-2', 'Facts builder-2'], 'no line for it');
  assert.deepEqual(names(await openedRow(divided.chat.path, divided.root)), first);
  const met = (d: typeof divided) => Object.fromEntries(rowOf(d.data, P).reports!.map(r => [r.name, r.met]));
  assert.deepEqual([met(divided), met(divided)['Checker-4']], [met(before), 'said']);
  assert.deepEqual([names(workOf(divided.data)), names(workOf(before.data))], [today, today]);
});
test('nobody only when the line says nobody of the promise', () => {
  const says = (line: string) => divisionLines(line).get(P)!.nobody;
  for (const yes of [`- ${P} — nobody`, `- \`${P}\`: **Nobody**, no member may edit`, `| ${P} | nobody | why |`, `- ${P}, ${Q} — nobody: both need a phone`, `- ${P} — \`nobody\` can take it`]) assert.ok(says(yes), yes);
  for (const no of [`- ${P} — Ann, nobody else`, `- ${P} — nobody else but Ann`, `- ${P} — nobody's business but Ann's`, `- ${P} — Ann; the phone part is nobody's`, `- ${P}`, `- ${P} — nobodyknows`]) assert.ok(!says(no), no);
});
test('who has a promise is cut at 200 characters, the item that needs you at 300, and neither leaks half a path', async () => {
  const secret = '/home/someone/private/place/file.ts';
  const line = `- ${P} — nobody: ${'x'.repeat(160)} ${secret} ${'y'.repeat(300)}`;
  const { data } = await read({ 'agreed.md': LIST, 'reports/division.md': `${line}\n- ${Q} — Ann\n- §app.page/other — nobody\n` });
  const row = rowOf(data, P);
  assert.deepEqual([row.who!.length, row.who!.endsWith('…'), row.nobody], [200, true, true]);
  assert.deepEqual([rowOf(data, Q).who, rowOf(data, Q).nobody], [`- ${Q} — Ann`, undefined]);
  // The draft doesn't change §app.page/other: nobody is asked about it.
  assert.deepEqual(data.needs.map(n => [n.kind, n.id, n.text!.length]), [['nobody', P, 300]]);
  assert.doesNotMatch(JSON.stringify(data), /someone|\/home/);
});
test('a promise nobody has is asked about even when the chat has no record of changing it', async () => {
  const { root } = project({ 'agreed.md': LIST, 'reports/division.md': `- ${Q} — nobody\n` });
  const data = await view(session(root, [SPEC_ON, ...change(root, P)]).path, root);
  assert.deepEqual(data.needs.map(n => [n.kind, n.id, n.row]), [['nobody', Q, data.groups[0]!.rows.find(row => row.id === Q)!.key]], 'once, and its row is there to go to');
});

// ---------------------------------------------------------------- the reports

const met = (body: string, id = P) => readReport(`# Report: Ann\n\n## ${id} — title\n${body}\n`).promises.get(P);
test('says met takes a yes that is a sentence of its own, evidence after it or not, under the promise’s own heading', () => {
  for (const yes of ['**Met**: yes', '**Met:** yes', '- **Met**: Yes.', 'Met: yes', '**Met**: *yes*\n**Chose**: nothing', '**Met**: yes\n\n- **Not checked**: phones', '**Part**: all\n**Met** — yes\n\n### Notes',
    '**Met**: Yes. Checked in a browser.', '**Met**: **yes.** Checked at 390 and 576; both fit.', '**Met**: yes.\nChecked in a browser.', '**Met**: yes\n\nChecked in a browser.', '**Met**: yes\n- in a browser\n- on a phone',
    '**Met**: yes\n```\n12 pass\n```', '- **Met**: yes. Only the picture is missing.']) assert.equal(met(yes), 'yes', yes);
  for (const no of ['**Met**: yes, on phones', '**Met**: yes\nbut not on phones', '**Met**: yes for my part', '**Met**: yes; phones are left', '**Met**: yes (on desktop)', '**Met**: yes, checked.', '**Met**: yes - mostly', '**Met**: yes: my part', '**Met**: yes.no', '**Met**: Yesterday.', '**Met**: Mostly. Yes.',
    '**Met**: no', '**Met**: only my part', '**Met**:', '**Met** (yes)', '**Built**: all of it',
    '```\nMet: yes\n```', '```\n**Met**: yes\n**Chose**: x\n```', '**Met**: yes\n**Met**: no', 'All good, it is met: yes', '**Met**: ~~yes~~', '**Not met**: yes']) assert.equal(met(no), 'said', no);
  assert.equal(readReport(`# Report: Ann\n## ${P}\nNothing here.\n## Summary\n**Met**: yes\n`).promises.get(P), 'said', 'a yes under another heading');
  assert.equal(readReport(`# Report: Ann\n## ${P} and ${Q}\n**Met**: yes\n`).promises.get(P), 'said', 'a heading two promises share is neither’s own');
  assert.equal(readReport(`# Report: Ann\n## ${P}\n**Met**: yes\n## ${P}\n**Met**: no\n`).promises.get(P), 'said');
  assert.equal(readReport(`# Report: Ann\n## ${P}\n**Met**: no\n## ${P}\n**Met**: yes\n`).promises.get(P), 'said');
  assert.equal(readReport(`# Report: Ann\n## ${LONG}\n**Met**: yes\n`).promises.get(P), undefined, 'another promise whose id starts the same');
});

test('a report that holds nothing at all is blank; one just begun, with only its title, is not', async () => {
  const { data } = await read({ 'agreed.md': LIST, 'reports/a.md': '', 'reports/b.md': ' \n\n', 'reports/c.md': '# Report: Cy\n', 'reports/d.md': 'Done.\n' });
  assert.deepEqual(workOf(data).reports.map(r => [r.name, r.empty, r.blank]), [['a', true, true], ['b', true, true], ['Cy', true, undefined], ['d', undefined, undefined]]);
});

test('a row names each report that covers it; one with only its title, one in another form and one with no title each read as they are', async () => {
  const { data, chat, root } = await read({ 'agreed.md': LIST,
    'reports/ann.md': `# Report: Ann of /home/someone/x\n\n## ${P}\n**Met**: yes\n\n## ${Q}\n**Met**: no\n`, 'reports/bo.md': `# Report: Bo\n\n## ${P}\n**Met**: only my part\n`,
    'reports/cy.md': '# Report: Cy\n', 'reports/dee.md': 'All of it is done.\n', 'reports/division.md': '- free words, no ids\n', 'reports/check.md': ' \n', 'reports/notes.txt': 'x' });
  const work = workOf(data);
  assert.deepEqual(work.reports.map(r => [r.name, r.promises, r.empty]), [['Ann of [private]', [P, Q], undefined], ['Bo', [P], undefined], ['Cy', [], true], ['dee', [], undefined]]);
  assert.deepEqual(rowOf(data, P).reports, [{ report: work.reports[0]!.key, name: 'Ann of [private]', met: 'yes' }, { report: work.reports[1]!.key, name: 'Bo', met: 'said' }]);
  assert.equal(rowOf(data, Q).reports!.length, 1);
  assert.deepEqual([rowOf(data, P).who, work.division.state, work.check.state, work.owed], [undefined, 'present', 'empty', undefined]);
  const opened = await partOf(chat.path, root, work.key, 'report', work.reports[1]!.key);
  assert.ok(opened.read === 'ok' && opened.part === 'report');
  assert.match(opened.text, /only my part/);
});

test('a report with no section for any promise covers those named above its first heading, as reported and never as met', () => {
  const told = (text: string) => { const { name, empty, promises } = readReport(text); return [name, empty, [...promises]] as const; };
  const said = (...ids: string[]) => ids.map(id => [id, 'said']);
  // The two shapes a coordinator's own brief gave.
  assert.deepEqual(told(`# Report: quantity (builder)\n\nPromises: ${P}, \`${Q}\`. Draft: \`views\`.\n\n## What changed\n**Met**: yes\nYes. ${LONG} is not mine.\n\n## What I ran\nMet: yes\n`), ['quantity (builder)', false, said(P, Q)]);
  assert.deepEqual(told(`# Report: clear-confirm (${P})\n\n## What changed\n${Q} is not mine.\n`), ['clear-confirm', false, said(P)]);
  // Each once, whole, whatever it opens with.
  assert.deepEqual(told(`# Report: Ann (${P}, ${Q})\n\nYes. Met: yes, for ${P} and all of §app.page.\n\n${LONG}\n\n## What changed\n`)[2], said(P, Q, LONG));
  // One section of a promise's own, and it is read by its sections alone.
  assert.deepEqual(told(`# Report: Ann (${Q})\n\nSee ${LONG}.\n\n## What changed\nx\n\n## ${P}\n**Met**: yes\n`), ['Ann', false, [[P, 'yes']]]);
  // What a code block holds is no heading, no section and no promise named.
  assert.deepEqual(told(`# Report: Ann\n\n\`\`\`\n## ${LONG}\n### ran it\n**Met**: yes\n\`\`\`\n${P}\n\n## What changed\n${Q}\n`)[2], said(P));
  // A smaller heading ends the opening too, as another title does.
  for (const heading of ['### Notes', '# Notes']) assert.deepEqual(told(`# Report: Ann\n${P}\n${heading}\n${Q} is not mine.\n## What changed\n`)[2], said(P), heading);
  // With no heading below the title: the title and the first paragraph alone.
  assert.deepEqual(told(`# Report: Ann (${P})\n\n- ${Q}\n- the rest\n\n${LONG} is not mine.\n`)[2], said(P, Q));
  assert.deepEqual(told(`${P} is done.\nAll of it.\n\n${Q} is not mine.\n`), [undefined, false, said(P)]);
  assert.deepEqual(told(`## What changed\n${P} is not mine.\n`)[2], []);
  // Nothing in it yet but its title says nothing of anyone's promise.
  assert.deepEqual(told(`# Report: Ann (${P})\n\n`), ['Ann', true, []]);
});
test('a report’s name loses the promises in brackets at its end, and nothing else', () => {
  const name = (title: string) => readReport(`# Report: ${title}\n\n## What changed\n`).name;
  for (const [title, left] of [[`clear (${P})`, 'clear'], [`Facts builder-2 (${P}, ${Q})`, 'Facts builder-2'], [`clear (\`${P}\`)  `, 'clear'], [`clear (list) (${P})`, 'clear (list)'], [`clear (${P}) (${Q})`, 'clear'],
    ['quantity (builder)', 'quantity (builder)'], [`(${P}) clear`, `(${P}) clear`], [`clear ${P}`, `clear ${P}`], [`clear (all of ${P})`, `clear (all of ${P})`], [`(${P})`, undefined]] as const) assert.equal(name(title), left, title);
  assert.equal(readReport(`# Report: (${P})\n`).empty, true, 'a title that names nobody is still only a title');
});
test('a report in another form: its worker is on the row and first where the division says so, by one name everywhere, and the row opens it whole', async () => {
  const text = `# Report: clear-confirm (${P})\n\n## What changed\nYes. Kept at /home/someone/x, with \`make 2>/dev/null\`.\n${Q} is not mine.\n\n## What I ran\n**Met**: yes\n`;
  const { data, chat, root } = await read({ 'agreed.md': LIST, 'reports/a.md': `# Report: Ann\n\n## ${P}\n**Met**: yes\n`, 'reports/b.md': text, 'reports/division.md': `- ${P} — clear-confirm; Ann\n` });
  const work = workOf(data), [ann, own] = work.reports;
  assert.deepEqual([own!.name, own!.promises, own!.empty], ['clear-confirm', [P], undefined]);
  const reports = [{ report: own!.key, name: 'clear-confirm', met: 'said' }, { report: ann!.key, name: 'Ann', met: 'yes' }];
  assert.deepEqual([rowOf(data, P).reports, rowOf(data, Q).reports, (await openedRow(chat.path, root)).reports], [reports, undefined, reports]);
  const opened = await partOf(chat.path, root, work.key, 'report', own!.key);
  assert.ok(opened.read === 'ok' && opened.part === 'report');
  assert.equal(opened.text, text.replace('/home/someone/x', '[private]'));
  assert.equal(reportOn(opened.text, P), undefined, 'the page shows it whole then');
  const long = await read({ 'agreed.md': LIST, 'reports/b.md': `${text}${'x'.repeat(MAX_PART)}` });
  assert.deepEqual([workOf(long.data).reports[0]!.unreadable?.tooLong, rowOf(long.data, P).reports], [true, undefined]);
});

test('past 50 reports the rest is said, never dropped quietly', async () => {
  const many = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`reports/w-${String(i).padStart(2, '0')}.md`, `# Report: W${i}\n`]));
  const work = workOf((await read({ 'agreed.md': LIST, ...many })).data);
  assert.equal(work.reports.length, 50);
  assert.match(work.reportsUnread!.why, /there are 51/);
});

// ---------------------------------------------------------------- the end check

test('a check is owed only with a list, a first wording, Spec and End review on, and no report or done mark', async () => {
  const first = { first: { [P]: 'New words.' } };
  const { root, dir, chat, data } = await read({ 'agreed.md': LIST }, first);
  assert.equal(workOf(data).owed, true);
  assert.equal(workOf(await view(chat.path, root, { endReview: () => false })).owed, undefined);
  assert.equal(workOf((await read({ 'agreed.md': LIST }, first, [])).data).owed, undefined, 'Spec off');
  assert.equal(workOf((await read({ 'agreed.md': LIST })).data).owed, undefined, 'no first wording');
  const mark = [{ id: 'w1', type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id: 'w', name: 'worktree', arguments: { action: 'done' } }] } },
    { id: 'w2', type: 'message', message: { role: 'toolResult', toolCallId: 'w', toolName: 'worktree', content: [], details: { trees: [{ path: root, branch: 'feat/x' }], mark: { action: 'done', branch: 'feat/x', commit: '3f2a9c1d', state: 'ready', unchecked: 'phones, at /home/someone/x' } } } }];
  mkdirSync(join(root, '.git'));
  writeFileSync(join(root, '.git/HEAD'), 'ref: refs/heads/feat/x\n');
  const marked = await view(session(root, [SPEC_ON, ...change(root, P), ...mark]).path, root);
  assert.equal(workOf(marked).owed, undefined, 'marked done');
  assert.deepEqual([marked.groups[0]!.mark?.commit, marked.groups[0]!.mark?.line, marked.groups[0]!.mark?.jump?.rowId], ['3f2a9c1', 'phones, at [private]', 'w2']);
  mkdirSync(join(dir, 'reports'));
  writeFileSync(join(dir, 'reports/check.md'), 'Matches 3 of 5.\n');
  utimesSync(join(dir, 'reports/check.md'), 1_800_000_000, 1_800_000_000);
  const checked = workOf(await view(chat.path, root));
  assert.deepEqual([checked.owed, checked.check], [undefined, { state: 'present', at: '2027-01-15T08:00:00.000Z' }]);
});

test('no check is owed once every changed promise is official, and nobody is asked about one put back', async () => {
  const { root, dir, put, chat, data } = await read({ 'agreed.md': LIST, 'reports/division.md': `- ${P} — nobody\n` }, { first: { [P]: 'New words.' } });
  assert.deepEqual([workOf(data).owed, data.needs.length], [true, 1]);
  const over = (more: Entry) => ({ compare: async (...a: Parameters<typeof liveSessionSpec.compare>) => ({ ...(await depsOf(root).compare(...a))!, ...more }) });
  assert.equal(workOf(await view(chat.path, root, over({ status: 'current' }))).owed, undefined);
  put('spec/claims/app/page.md', readFileSync(join(dir, 'base/claims/app/page.md'), 'utf8'));
  const back = await view(session(root, [SPEC_ON, ...change(root, P, { change: 'reverted' })]).path, root);
  assert.deepEqual([back.needs, rowOf(back, P).change], [[], 'reverted']);
});

test('a worker’s own tab doesn’t ask for what only its chat can be told', async () => {
  const { root } = project({ 'agreed.md': `${LIST}\nNeeds you: which size?\n`, 'reports/division.md': `- ${P} — nobody\n` });
  const worker = session(root, [{ type: 'custom', customType: 'subagents-worker-session', data: {} }, SPEC_ON, ...change(root, P)]);
  const data = await view(worker.path, root);
  assert.equal(workOf(data).agreed.state, 'ok');
  assert.deepEqual(data.needs, []);
});

test('a worker that waits for the user goes by its name in Needs you and on the row, there or gone', async () => {
  const chatOf = (listed: boolean, name?: string) => {
    const { root } = project(listed ? { 'agreed.md': LIST } : {}), draft = join(root, '.sova/spec/drafts/views');
    const answers = { type: 'message', message: { role: 'assistant', content: [{ type: 'text', text: 'Stopped: A3\n\nThe printer has no such mode.' }], stopReason: 'stop' } };
    const [call, saved] = change(root, P);
    const stale = { ...saved, data: { ...saved!.data as Entry, kind: 'review', outcome: 'stale', reason: 'old', files: ['a.ts'], digest: '1'.repeat(64) } };
    const worker = session(root, [{ type: 'custom', customType: 'subagents-worker-session', data: { v: 1 } }, call!, saved!, stale, answers]);
    const manifest = { type: 'custom', customType: 'subagents-worker-manifest', data: { v: 1, kind: 'worker-manifest', workerId: 'ag_01', backend: 'pi', at: 1, ...(name === undefined ? {} : { name }), ref: { v: 1, backend: 'pi', kind: 'pi-session-file', locator: worker.path } } };
    const chat = session(root, [SPEC_ON, ...change(root, Q), ...(listed ? [kept(root, LIST)] : []), manifest]);
    const see = async () => view(chat.path, root, { review: async () => 'current' });
    return { see, gone: () => rmSync(draft, { recursive: true }) };
  };
  const { see, gone } = chatOf(true, 'Crew builder at /home/zoe/app/x');
  const data = await see(), said = (v: View) => v.needs.map(n => [n.kind, n.name, n.worker, !!n.jump]);
  assert.deepEqual(said(data).sort(), [['stale', 'Crew builder at [private]', 'Worker 1', false], ['stopped', 'Crew builder at [private]', 'Worker 1', false]]);
  assert.deepEqual(rowOf(data, P).workers, ['Crew builder at [private]']);
  assert.doesNotMatch(JSON.stringify(data), /zoe/);
  gone();
  assert.deepEqual(said(await see()), [['stopped', 'Crew builder at [private]', 'Worker 1', false]], 'opened again once the draft went');
  assert.deepEqual(said(await chatOf(true).see()).map(([, name, worker]) => [name, worker]), [[undefined, 'Worker 1'], [undefined, 'Worker 1']], 'no name on record');
  const plain = await chatOf(false, 'Crew builder').see();
  assert.deepEqual(plain.needs.map(n => [n.kind, n.worker, 'name' in n]), [['stale', 'Worker 1', false]]);
  assert.doesNotMatch(JSON.stringify(plain), /Crew/);
});

test('in one chat a review is reported by the worker’s name where its work has a list, and by Worker N where it has none', async () => {
  const { root } = project({ 'agreed.md': LIST }), plain = join(root, 'plain');
  cpSync(join(root, '.sova'), join(plain, '.sova'), { recursive: true });
  rmSync(join(plain, '.sova/spec/drafts/views/agreed.md'));
  const reviewer = (at: string, id: string, name: string) => {
    const [call, saved] = change(at, P);
    const stale = { ...saved, data: { ...saved!.data as Entry, kind: 'review', outcome: 'stale', reason: 'old', files: ['a.ts'], digest: '1'.repeat(64) } };
    const { path } = session(root, [{ type: 'custom', customType: 'subagents-worker-session', data: { v: 1 } }, call!, saved!, stale]);
    return { type: 'custom', customType: 'subagents-worker-manifest', data: { v: 1, kind: 'worker-manifest', workerId: id, backend: 'pi', at: 1, name, ref: { v: 1, backend: 'pi', kind: 'pi-session-file', locator: path } } };
  };
  const chat = session(root, [SPEC_ON, ...change(root, Q), reviewer(root, 'ag_01', 'Crew builder'), reviewer(plain, 'ag_02', 'Deck builder')]);
  const data = await view(chat.path, root, { review: async () => 'current' });
  const listed = new Map(data.groups.map(g => [g.key, !!g.works]));
  const said = data.needs.map(n => ({ kind: n.kind, listed: listed.get(n.group!), shown: n.name ?? n.worker!.replace(/\d+/, 'N'), named: 'name' in n, jump: n.jump }));
  assert.deepEqual(said.sort((a, b) => Number(b.listed) - Number(a.listed)), [
    { kind: 'stale', listed: true, shown: 'Crew builder', named: true, jump: undefined }, { kind: 'stale', listed: false, shown: 'Worker N', named: false, jump: undefined }]);
  assert.doesNotMatch(JSON.stringify(data), /Deck builder/);
});

test('the row and its history call a worker by its name, twins of one promise by Worker N; without a list nobody is, and nothing inside goes by a name', async () => {
  const { root } = project({ 'agreed.md': LIST }), plain = join(root, 'plain');
  cpSync(join(root, '.sova'), join(plain, '.sova'), { recursive: true });
  rmSync(join(plain, '.sova/spec/drafts/views/agreed.md'));
  const manifests: Entry[] = [], finishes: Entry[] = [];
  /** A worker that changes and reviews these promises, one after the other, and then finishes. */
  const works = (name: string | undefined, ids: string[], at: number, where = root, outcome = 'updated', finished = at + 100) => {
    const entries = ids.flatMap((id, i) => {
      const [call, saved] = change(where, id, { at: at + i }), data = saved!.data as Entry;
      return [call!, saved!, { ...saved, data: { ...data, kind: 'review', outcome, reason: 'r', files: ['a.ts'], digest: '1'.repeat(64) } }];
    });
    const { path } = session(root, [{ type: 'custom', customType: 'subagents-worker-session', data: { v: 1 } }, ...entries]), n = manifests.length + 1;
    manifests.push({ type: 'custom', customType: 'subagents-worker-manifest', data: { v: 1, kind: 'worker-manifest', workerId: `ag_0${n}`, backend: 'pi', at: 1, ...(name === undefined ? {} : { name }), ref: { v: 1, backend: 'pi', kind: 'pi-session-file', locator: path } } });
    finishes.push({ id: `done${n}`, type: 'custom_message', customType: 'subagent-complete', timestamp: new Date(finished).toISOString(), content: `### w (Test) — done\nSession: ${path}\nModel: local\nreport` });
  };
  works('Spec writer in /home/zoe/app/x', [P], 1000);
  works('Builder', [P, Q], 2000, root, 'updated', 3050); // it finishes after the other's review, and before the other does
  works('Builder', [P], 3000, root, 'stale');
  works('Worker 2', [P], 4000, plain);
  works(undefined, [Q], 5000);
  works('Deck builder', [P], 6000, plain);
  // Each worker's own order in the chat is what gives it its number.
  const chat = session(root, [SPEC_ON, ...manifests, kept(root, LIST), ...finishes]), deps = { ...depsOf(root), review: async () => 'current' as const };
  const see = () => view(chat.path, root, { review: async () => 'current' });
  const byKey = (data: View, listed: boolean) => data.groups.find(g => !!g.works === listed)!;
  const data = await see(), row = (id: string) => byKey(data, true).rows.find(r => r.id === id)!;
  const listedP = row(P).drafts[0]!.workers!;
  assert.equal(listedP.length, 3);
  assert.equal(listedP.filter(w => w === 'Spec writer in [private]').length, 1);
  assert.equal(new Set(listedP).size, 3, 'two called Builder can be told apart');
  assert.equal(listedP.filter(w => /^Worker \d$/.test(w)).length, 2);
  assert.deepEqual(row(Q).drafts[0]!.workers!.map(w => w.replace(/\d/, 'N')).sort(), ['Builder', 'Worker N'], 'on another promise there is one Builder; one with no name stays');
  assert.ok(byKey(data, false).rows.every(r => r.drafts.every(d => d.workers!.every(w => /^Worker \d$/.test(w)))), 'the block without a list');
  assert.equal(byKey(data, false).rows[0]!.drafts[0]!.workers!.length, 2);
  assert.doesNotMatch(JSON.stringify(data), /zoe|Deck builder/);
  for (const [listed, id] of [[true, P], [true, Q], [false, P]] as const) {
    const closed = byKey(data, listed).rows.find(r => r.id === id)!, opened = await readSessionSpec(chat.path, deps, closed.key);
    assert.ok(opened.read === 'ok');
    assert.deepEqual([...new Set(opened.events.map(e => e.actor))].sort(), [...closed.drafts[0]!.workers!].sort(), 'the history names them as the row does');
    assert.deepEqual(opened.drafts[0]!.workers, closed.drafts[0]!.workers);
  }
  // The stale review is one Builder's: its button goes to that one's finish, whatever the two are called.
  const [stale] = data.needs;
  assert.deepEqual([stale!.kind, stale!.jump?.rowId], ['stale', 'done3']);
  assert.match(stale!.worker!, /^Worker \d$/);
  // Once the draft went, the chat's record still has the names.
  rmSync(join(root, '.sova/spec/drafts/views'), { recursive: true });
  assert.deepEqual(byKey(await see(), true).rows.find(r => r.id === P)!.drafts[0]!.workers, listedP);
});

test('landed work asks for nothing more', async () => {
  const { root } = project({ 'agreed.md': `${LIST}\nNeeds you: which size?\n`, 'reports/division.md': `- ${P} — nobody\n` }, { first: { [P]: 'x' } });
  const chat = session(root, [SPEC_ON, ...change(root, P)]);
  assert.equal((await view(chat.path, root)).needs.length, 2);
  const data = await view(chat.path, root, { landings: () => async () => 'landed' });
  assert.deepEqual([data.needs, workOf(data).owed], [[], undefined]);
});

// ---------------------------------------------------------------- once the draft is gone

const kept = (root: string, text: string, over: Entry = {}) => ({ type: 'custom', customType: 'sova-spec-kept', data: { v: 1, root, draft: 'views', at: 1_800_000_000_000, list: { hash: 'a'.repeat(64), text },
  beside: { firstWording: true, division: true, reports: 2, check: false }, ...over } });
test('once the draft is gone the kept list shows, with only what was there marked not kept; while its own list is there it is never read', async () => {
  const { root, dir } = project({ 'agreed.md': LIST });
  const chat = session(root, [SPEC_ON, kept(root, '- A1. You said: kept words of /home/someone/x\n'), ...change(root, P)]);
  const there = workOf(await view(chat.path, root));
  assert.deepEqual([there.source, there.agreed.state === 'ok' && there.agreed.lines], ['files', 2]);
  rmSync(join(dir, 'agreed.md'));
  rmSync(dir, { recursive: true });
  const work = workOf(await view(chat.path, root));
  assert.deepEqual({ ...work, key: '' }, { key: '', draft: 'views', source: 'kept', keptAt: '2027-01-15T08:00:00.000Z', agreed: { state: 'ok', lines: 1, replaced: 0 }, was: { firstWording: true, division: true, reports: 2 },
    firstWording: { state: 'not-kept' }, division: { state: 'not-kept' }, reports: [], reportsNotKept: 2, check: { state: 'none' } });
  const part = await partOf(chat.path, root, work.key, 'agreed');
  assert.match(JSON.stringify(part), /kept words of \[private\]/);
  assert.equal((await partOf(chat.path, root, work.key, 'division')).read, 'not-read');
  const alone = session(root, [kept(root, LIST, { beside: { firstWording: false, division: false, reports: 0, check: true } })]);
  const { firstWording, division, reportsNotKept, check } = workOf(await view(alone.path, root));
  assert.deepEqual([firstWording.state, division.state, reportsNotKept, check.state], ['none', 'none', undefined, 'not-kept'], 'what was never there isn’t mentioned');
  const cutCopy = session(root, [kept(root, LIST, { list: { hash: 'a'.repeat(64), text: LIST, cut: true } })]);
  assert.equal((workOf(await view(cutCopy.path, root)).agreed as { cut?: true }).cut, true, 'and a list alone, with no promise on record, still has its block');
});
test('a worktree the chat dropped shows the kept copy though its folder still stands, and none of its files', async () => {
  const { root } = project({ 'agreed.md': '- A1. You said: words in the file\n' }), elsewhere = join(tmp, `cwd-${++seq}`);
  mkdirSync(elsewhere);
  const dropped = { type: 'custom', customType: 'worktrees', data: { version: 1, trees: [{ path: root, branch: 'feat/x', base: 'a'.repeat(40), status: 'dropped', session: 'any', how: 'created', at: 1 }] } };
  const chat = session(elsewhere, [dropped, kept(root, '- A1. You said: words kept\n'), ...change(root, P)]);
  const work = workOf(await view(chat.path, root));
  assert.equal(work.source, 'kept');
  assert.match(JSON.stringify(await partOf(chat.path, root, work.key, 'agreed')), /words kept/);
});
test('a removed worktree whose list was never saved is the block it was without one', async () => {
  const root = join(tmp, `gone-${++seq}`), chat = session(root, change(root, P));
  const data = await view(chat.path, root);
  assert.deepEqual(Object.keys(data), ['read', 'spec', 'needs', 'groups', 'gaps', 'warnings']);
  assert.equal(data.groups[0]!.works, undefined);
});

// ---------------------------------------------------------------- keys, privacy, reading only

test('a made-up key opens nothing, whatever it names', async () => {
  const { chat, root, data, dir } = await read({ 'agreed.md': LIST, 'reports/w.md': '# Report: W\nreport words\n', 'reports/secret.txt': 'secret words' });
  const work = workOf(data);
  for (const [w, part, report] of [['nope', 'agreed'], [dir, 'agreed'], ['../views', 'check'], [work.key, 'report'], [work.key, 'report', 'w.md'], [work.key, 'report', '../agreed.md'],
    [work.key, 'report', 'secret.txt'], [work.key, 'report', join(dir, 'agreed.md')], [work.key, 'report', '__proto__'], [work.key, 'differences'], ['nope', 'differences']] as [string, SpecPartName, string?][]) {
    const answer = await partOf(chat.path, root, w, part, report);
    assert.equal(answer.read, 'not-read', `${w} ${part} ${report}`);
    assert.doesNotMatch(JSON.stringify(answer), /words|\//);
  }
  // Another chat's work isn't opened with this chat's record.
  const other = await read({ 'agreed.md': LIST });
  assert.equal((await partOf(chat.path, root, workOf(other.data).key, 'agreed')).read, 'not-read');
});

test('absolute paths and whole session ids are taken out of every text; routes, relative files and short ids stay', () => {
  const id = '01a2b3c4-aaaa-7bbb-8ccc-0123456789ab';
  assert.equal(scrub(`see /home/me/a b.ts, \`/tmp/x/y\`, (file:///Users/me/z) C:\\Users\\me\\q ${id} pi-session:${id}#cd34ef5`), 'see [private] b.ts, `[private]`, ([private]) [private] [private] pi-session:[private]#cd34ef5');
  for (const [text, left] of [[`2026-12-30T09-33-07-057Z_${id}.jsonl`, '2026-12-30T09-33-07-057Z_[private].jsonl'], [`session_${id}`, 'session_[private]'], [`x-${id}_y`, 'x-[private]_y'],
    ['/Users/Zoe Smith/app/x.ts here', '[private] here'], ['/home/zoe/My\\ Files/x', '[private]'], ['-I/home/zoe/include', '-I[private]'], ['//home/zoe/x', '[private]'], ['cwd:/home/zoe/x', 'cwd:[private]'],
    ['/tmp/x and/or y', '[private] and/or y'],
    ['in "/srv/zoe/x"', 'in "[private]"'], ['(/var/zoe/x)', '([private])'], ['see /home/zoe/x.', 'see [private].'], ['at ~/work/x', 'at [private]'], ['`~zoe/x`', '`[private]`'],
    ['/home/zoe/My (old)/x.ts now', '[private] now'], ['\\\\wsl$\\Ubuntu\\home\\zoe', '[private]'], ['a line that ends in /home/zoe/x\nnext', 'a line that ends in [private]\nnext'], ['/bin/zoe', '[private]']] as const) assert.equal(scrub(text), left);
  for (const text of ['make 2>/dev/null', 'x > /dev/null 2>&1', '>/dev/null&', '>/dev/null&&x', '`/dev/null`', '"/dev/null"', '’/dev/null’', '(/dev/null)', 'to /dev/null.', 'to /dev/null, then', '/dev/null: nothing', 'of=/dev/null\nnext', '/dev/null Foo/bar', '/dev/null'])
    assert.equal(scrub(text), text);
  for (const [text, left] of [['/dev/nullx', '[private]'], ['/dev/null/x', '[private]'], ['/dev/null.bak', '[private]'], ['/dev/null-2', '[private]'], ['/dev/shm/x', '[private]'], ['/home/x/dev/null', '[private]'], ['~/dev/null', '[private]'],
    ['cat /home/zoe/x >/dev/null', 'cat [private] >/dev/null'], ['>/dev/null </home/zoe/x', '>/dev/null <[private]']] as const) assert.equal(scrub(text), left, text);
  const stays = 'GET /api/sessions/spec, /docs/modes/spec/, src/home/x.ts, ./tmp/x, https://a.example/home/x, https://home/x, reply ab12cd34, 1/2 and/or, §app.page/export, ~~/docs/old~~, ~5/10, commit 3f2a9c1d3f2a9c1d3f2a9c1d3f2a9c1d3f2a9c1d, server/tmp/x.ts, @scope/usr/x, http://127.0.0.1:4800/run/x';
  assert.equal(scrub(stays), stays);
  assert.equal(scrub('~/work/x and /home/zoe/x', false), '~/work/x and [private]', 'a promise’s own words keep ~');
  assert.equal(cut('abcdef', 6), 'abcdef');
  assert.equal(cut('abcdefg', 6), 'abcde…');
});

test('a path and a session id nobody recorded are in no text of the view, an opened row or a part', async () => {
  const id = '0f0f0f0f-aaaa-7bbb-8ccc-bbbbbbbbbbbb', at = `/home/canary/secret/${id}.jsonl`;
  // Planted so that a cut at 200 or 300 falls inside the path.
  const long = (max: number, head = 0) => `${'x'.repeat(max - 12 - head)} ${at} end`;
  const { root } = project({
    'agreed.md': `Replies are message ids in chat not-a-uuid-77.\n\n${at}\n\n- A1. You said (aaaa1111): "look in ${at} and \`${at}\`, 2026-12-30T09-33-07-057Z_${id}.jsonl".\n\nLeft to us: ${at}, not-a-uuid-77\n\nNeeds you: ${long(300)}\n\nAdded 2026-12-30, ${at}\n`,
    'reports/division.md': `- ${P} — Ann ${long(200, P.length + 9)}\n- ${Q} — nobody ${at}\n`, 'reports/w.md': `# Report: Ann (${at})\n\n## ${P}\n**Built**: "${at}"\n`, 'reports/check.md': `Read ${at}.`,
  }, { base: { [P]: `Old ${at}` }, spec: { [P]: `New ${at}`, [Q]: 'x' }, first: { [P]: `First ${at}` } });
  mkdirSync(join(root, '.git'));
  writeFileSync(join(root, '.git/HEAD'), 'ref: refs/heads/feat/x\n');
  const said = { text: at, by: 'user', at: '2026-12-01T00:00:00.000Z' };
  const question = { id: 'q1', topic: at, ask: at, context: at, spec: P, options: [{ label: at, tradeoff: at }, { label: 'b', tradeoff: at }], recommendation: { choice: at, why: at }, decision: said };
  const doc = { v: 1, id: 'al_1', title: `1 place where this work differs from what you agreed ${at}`, summary: at, findings: [], approach: [], rejected: [], differences: { draft: 'views' }, phase: 'open', next: { f: 1, a: 1, x: 1, q: 9 }, rev: 1,
    questions: [question, { ...question, id: 'q2', decision: undefined, dropped: { why: at, at: said.at } }], createdAt: said.at, updatedAt: said.at };
  const chat = session(root, [SPEC_ON, ...change(root, P, { title: `Export ${at}`, before: at, after: at }), ...change(root, Q),
    { type: 'custom', customType: 'sova-spec-history', data: { kind: 'intent', id: P, root, title: at, callId: `c${seq}`, draft: 'views', at: 5000, revision: 'v1', reason: at } },
    { type: 'message', message: { role: 'toolResult', toolCallId: 'a', toolName: 'align', content: [], details: { v: 1, changes: [], line: '', doc } } },
    { type: 'message', message: { role: 'toolResult', toolCallId: 'w', toolName: 'worktree', content: [], details: { mark: { action: 'done', branch: 'feat/x', commit: '3f2a9c1d', state: 'ready', unchecked: at } } } }]);
  const data = await view(chat.path, root), work = workOf(data);
  const unmarked = await view(session(root, [SPEC_ON, ...change(root, P), ...change(root, Q)]).path, root);
  assert.deepEqual(unmarked.needs.map(n => n.kind), ['waiting', 'nobody']);
  const row = data.groups[0]!.rows.find(r => r.id === P)!;
  const opened = await readSessionSpec(chat.path, depsOf(root), row.key);
  assert.ok(opened.read === 'ok');
  const { before, after, firstWords, reason } = opened.drafts[0]!;
  for (const [name, text] of Object.entries({ before, after, firstWords, reason })) assert.match(text ?? '', /\[private\]/, name);
  const parts = await Promise.all((['agreed', 'division', 'check', 'report', 'differences'] as const).map(part => partOf(chat.path, root, work.key, part, work.reports[0]!.key)));
  assert.deepEqual(parts.map(p => p.read), ['ok', 'ok', 'ok', 'ok', 'ok']);
  assert.ok(data.groups[0]!.mark?.line && work.differences);
  const wire = JSON.stringify([data, unmarked, opened, parts]);
  assert.doesNotMatch(wire, /canary|\/hom|0f0f0f0f|not-a-uuid/);
  assert.ok(!wire.includes(tmp));
  assert.match(wire, /\(aaaa1111\)/, 'the short reply id stays');
});

// Three things that still show, each decided with the user (2026-12-30): this is their own local tab, never on a share,
// so readable wording wins. Don't tighten them; a share and a relayed request have strict tests of their own.
const openedRow = async (path: string, root: string) => {
  const row = (await view(path, root)).groups[0]!.rows.find(r => r.id === P)!;
  const opened = await readSessionSpec(path, depsOf(root), row.key);
  assert.ok(opened.read === 'ok');
  return opened.drafts[0]!;
};

test('meant: promise wording in work without an agreed list still shows a path or id the chat never recorded', async () => {
  // Why: such work looks exactly as it did before there were lists. The chat's own folder is hidden, as it always was.
  const foreign = '/home/zoe/x.ts and 0f0f0f0f-aaaa-7bbb-8ccc-bbbbbbbbbbbb';
  for (const listed of [false, true]) {
    const { root, put } = project(listed ? { 'agreed.md': LIST } : {});
    if (listed) put('spec/claims/app/page.md', claim(P, `${foreign}, ${root}/src/a.ts`));
    const { after } = await openedRow(session(root, change(root, P, { after: `${foreign}, ${root}/src/a.ts` })).path, root);
    assert.equal(after?.split('\n')[listed ? 2 : 0], listed ? '[private] and [private], [private]/src/a.ts' : `${foreign}, [private]/src/a.ts`, listed ? 'with a list' : 'without one');
  }
});

test('meant: that holds beside work with a list too: each block of one chat keeps its own rule', async () => {
  // Why: a list in one worktree is no reason for another block to read differently.
  const foreign = 'Reads /home/zoe/x.ts';
  const { root } = project({ 'agreed.md': LIST }, { spec: { [P]: `# ${foreign}\n${foreign}` } });
  const plain = join(root, 'plain');
  mkdirSync(join(plain, '.sova/spec/drafts'), { recursive: true });
  const chat = session(root, [root, plain].flatMap(at => change(at, P, { title: foreign, after: foreign })));
  const data = await view(chat.path, root);
  const said = await Promise.all(data.groups.map(async g => {
    const opened = await readSessionSpec(chat.path, depsOf(root), g.rows[0]!.key);
    assert.ok(opened.read === 'ok');
    return [!!g.works, g.rows[0]!.title, opened.drafts[0]!.after?.split('\n').at(g.works ? 2 : 0)];
  }));
  assert.deepEqual(said, [[true, 'Reads [private]', 'Reads [private]'], [false, foreign, foreign]]);
});

test('meant: a ~ path stays in a promise’s own words, and goes from everything else', async () => {
  // Why: a product's promises name places such as ~/.app/token, and it says nothing of whose computer this is.
  const says = 'Reads ~/.app/token.';
  const { root } = project({ 'agreed.md': `- A1. You said: ${says}\n`, 'reports/w.md': `# Report: W\n${says}\n`, 'reports/division.md': `- ${P} — Ann. ${says}\n`, 'reports/check.md': says }, { base: { [P]: `Then. ${says}` }, spec: { [P]: `# ${says}\n${says}` }, first: { [P]: says } });
  const chat = session(root, change(root, P));
  const { before, after, firstWords } = await openedRow(chat.path, root);
  for (const words of [before, after, firstWords]) assert.ok(words?.includes(says), words);
  const data = await view(chat.path, root), work = workOf(data);
  assert.equal(data.groups[0]!.rows[0]!.title, says);
  const parts = await Promise.all((['agreed', 'report', 'division', 'check'] as const).map(part => partOf(chat.path, root, work.key, part, work.reports[0]!.key)));
  for (const text of [...parts.map(p => JSON.stringify(p)), rowOf(data, P).who!]) assert.ok(text.includes('Reads [private].') && !text.includes('~/'), text);
});

test('meant: a path under a root folder this computer doesn’t have stays, in a list and in a report', async () => {
  // Why: nothing tells it from a route such as /docs/x, and it can't be a place on this computer.
  let missing = 'no-such-root';
  while (existsSync(`/${missing}`)) missing += 'x';
  const says = `Reads /${missing}/zoe/x.ts and /docs/x`;
  const { root, chat, data } = await read({ 'agreed.md': `- A1. You said: ${says}\n`, 'reports/w.md': `# Report: W\n${says}\n` });
  const work = workOf(data);
  for (const part of ['agreed', 'report'] as const) assert.ok(JSON.stringify(await partOf(chat.path, root, work.key, part, work.reports[0]!.key)).includes(says), part);
});

test('reading writes nothing, in the chat or beside the draft', async () => {
  const { root, chat, data } = await read({ 'agreed.md': LIST, 'reports/w.md': '# Report: W\n' }, { first: { [P]: 'x' } });
  const all = () => readdirSync(tmp, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => { const f = join(e.parentPath, e.name), s = statSync(f); return `${f} ${s.size} ${s.mtimeMs}`; }).sort();
  const before = all();
  await view(chat.path, root);
  for (const part of ['agreed', 'report', 'check', 'division', 'differences'] as const) await partOf(chat.path, root, workOf(data).key, part);
  assert.deepEqual(all(), before);
});
