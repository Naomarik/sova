// Real saved files through the neutral reader. No model, merge queue, or real project needed.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Hono } from 'hono';
import type { SessionSummary } from '../shared/protocol';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'session-spec-test-')));
after(() => rmSync(tmp, { recursive: true, force: true }));
const agent = join(tmp, 'agent');
process.env.PI_CODING_AGENT_DIR = agent;
const folder = join(agent, 'sessions', 'proj');
mkdirSync(folder, { recursive: true });
const { liveSessionSpec, readSessionSpec } = await import('./session-spec');
const { registerSessionSpecRoutes } = await import('./session-spec-routes');
const { RELAYED_HEADER } = await import('./mesh/proxy');
const root = join(tmp, 'project');
mkdirSync(join(root, 'second'), { recursive: true });
const id = '§test/promise';
let seq = 0;
type Entry = Record<string, unknown>;
function session(entries: Entry[], torn = false) {
  const sessionId = `private-${++seq}`;
  const path = join(folder, `${sessionId}.jsonl`);
  const lines = [{ type: 'session', version: 3, id: sessionId, cwd: root },
    ...entries.map((entry, i) => ({ id: `e${i}`, parentId: i ? `e${i - 1}` : null, ...entry }))];
  writeFileSync(path, lines.map(line => JSON.stringify(line)).join('\n') + (torn ? '\n{' : '\n'));
  return path;
}
const call = (callId: string, name: string, args: unknown) => ({
  type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id: callId, name, arguments: args }] },
});
const result = (callId: string, toolName: string, answer: unknown, isError = false) => ({
  type: 'message', message: { role: 'toolResult', toolCallId: callId, toolName, isError,
    content: [{ type: 'text', text: typeof answer === 'string' ? answer : JSON.stringify(answer) }] },
});
const answer = (extra: Entry = {}) => ({ command: 'read', status: 'done', exit: 0, id,
  items: [{ id, title: 'Promise', text: 'delivered words', fragment: { complete: true } }], ...extra });
const read = (out: unknown = answer(), args: Entry = {}) => {
  const cid = `c${++seq}`;
  return [call(cid, 'spec', { op: 'read', id, ...args }), result(cid, 'spec', out)];
};
const history = (extra: Entry = {}) => ({ type: 'custom', customType: 'sova-spec-history', data: {
  kind: 'change', id, root, title: 'Edited', callId: 'c', draft: 'first', at: 5000, revision: 'v1',
  change: 'rewritten', before: 'old words', after: 'proposed words', ...extra,
} });
const ref = (path: string) => ({ type: 'custom_message', customType: 'subagent-complete',
  content: `### w (Test) — done\nSession: ${path}\nModel: local\nPrivate report` });
const deps = {
  ...liveSessionSpec, listSessions: async () => [] as SessionSummary[],
  projects: () => [{ id: 'prj_test', root, name: 'Test' }], titles: async () => new Map([[id, 'Current']]),
  compare: async () => undefined,
};
const empty = { read: 'ok', spec: 'off', needs: [], groups: [], gaps: [], warnings: [] };
async function view(path: string, sources: typeof liveSessionSpec = deps) {
  const response = await readSessionSpec(path, sources);
  assert.equal(response.read, 'ok');
  return response;
}
async function detail(path: string, key: string, sources: typeof liveSessionSpec = deps) {
  const response = await readSessionSpec(path, sources, key);
  assert.equal(response.read, 'ok');
  return response;
}

test('requested, frame, matches and command outcomes stay separate; summaries omit wording and private inputs', async () => {
  const file = session([
    ...read(answer({ frame: { items: [{ id: '§test/frame', text: 'frame words' }, { id: '§test/title', title: 'Title' }] } })),
    ...read({ command: 'where', exit: 0, lines: [{ id: '§test/search', title: 'Search' }] }, { op: 'where' }),
    call('b', 'bash', { command: "node /x/sova-spec.mjs read '§test/secret'; false" }), result('b', 'bash', 'Private failure', true),
    call('c', 'bash', { command: "node /x/sova-spec.mjs read '§test/secret'" }), result('c', 'bash', 'Private failure', true),
    call('d', 'bash', { command: "node /x/sova-spec.mjs read '§test/secret'" }), result('d', 'bash', 'Private'),
  ]);
  const data = await view(file);
  assert.doesNotMatch(JSON.stringify(data), /private|secret|words|sova-spec|jsonl/i);
  assert.ok(!JSON.stringify(data).includes(root));
  const rows = data.groups[0]!.rows;
  assert.deepEqual(rows.map(r => [r.id, r.read]), [[id, 'read'], ['§test/frame', 'read'], ['§test/title', 'match'], ['§test/search', 'match']]);
  assert.equal(rows[0]!.projectId, 'prj_test');
  assert.equal(rows[1]!.projectId, undefined);
  assert.equal((await detail(file, rows[1]!.key)).events[0]!.frame, true);
  assert.deepEqual(data.gaps, []);
  assert.deepEqual(data.warnings, [
    { actor: 'Chat', kind: 'mixed', count: 1 },
    { actor: 'Chat', kind: 'lookup-failed', count: 1 },
    { actor: 'Chat', kind: 'unconfirmed', count: 1 },
  ]);
});

test('each shell invocation needs a later matching bash result, even in a batch', async () => {
  const cmd = 'node /x/sova-spec.mjs read private';
  const batch = call('b', 'bash', { command: `${cmd}; ${cmd}` });
  const saved = result('b', 'bash', 'private output', true);
  for (const returned of [false, true]) {
    const file = session([saved, batch, result('b', 'spec', answer()), ...(returned ? [saved, saved] : []),
      call('p', 'bash', { command: `core=/x; node "$core/sova-spec.mjs" where private | head` }), result('p', 'bash', 'private'),
      call('s', 'bash', { command: cmd })]);
    const data = await view(file);
    assert.deepEqual(data.groups, []);
    assert.deepEqual(data.gaps, [returned ? 'Chat: 1 lookup result missing.' : 'Chat: 3 lookup results missing.']);
    assert.deepEqual(data.warnings, [{ actor: 'Chat', kind: 'mixed', count: returned ? 3 : 1 }]);
    assert.deepEqual(await view(file), data);
  }
});

test('failed lookups and draft edits remain per actor after progress; unconfirmed edits stay gaps', async () => {
  const args = { path: '.sova/spec/drafts/first/spec/claims/private.md' };
  const attempts = ['a', 'b'].flatMap(cid => [call(cid, 'edit', args), result(cid, 'edit', 'private', true)]);
  const worker = session([{ type: 'custom', customType: 'subagents-worker-session', data: {} }, ...attempts,
    call('c', 'edit', args), result('c', 'edit', 'private'), history()]);
  const file = session([ref(worker), ...attempts, call('d', 'write', args), result('d', 'write', 'private'),
    ...read({ status: 'refused' }), ...read({ status: 'error' }), ...read()]);
  const data = await view(file);
  assert.deepEqual(data.warnings, [
    { actor: 'Chat', kind: 'edit-failed', count: 2 }, { actor: 'Chat', kind: 'lookup-failed', count: 2 },
    { actor: 'Worker 1', kind: 'edit-failed', count: 2 },
  ]);
  assert.deepEqual(data.gaps, ['Chat: Draft change not confirmed.']);
  assert.equal(data.groups[0]!.rows[0]!.drafts[0]!.change, 'rewritten');
  assert.doesNotMatch(JSON.stringify(data), /private|\.md/);
  assert.deepEqual((await view(worker)).warnings, [{ actor: 'Worker', kind: 'edit-failed', count: 2 }]);
});

test('a completed where with zero matches and exit 1 is an answer, not a failure or read', async () => {
  const file = session(read({ command: 'where', status: 'done', exit: 1, total: 0, shown: 0, lines: [] },
    { op: 'where', id: undefined, query: 'no matching promises' }));
  assert.deepEqual(await view(file), empty);
});

test('a malformed where match leaves an unreadable gap after a later successful lookup', async () => {
  const args = { op: 'where', id: undefined, query: 'test promise' };
  const page = { command: 'where', status: 'done', exit: 0, shown: 1 };
  const file = session([...read({ ...page, lines: [{}] }, args), ...read({ ...page, lines: [{ id, title: 'Promise' }] }, args)]);
  const data = await view(file);
  assert.deepEqual(data.gaps, ['Chat: 1 lookup result unreadable.']);
  assert.deepEqual(data.groups[0]!.rows.map(row => [row.id, row.read]), [[id, 'match']]);
});

test('valid empty and plain no-spec answers are neither failures nor gaps', async () => {
  const where = { op: 'where', id: undefined };
  const file = session([...read({ command: 'where', lines: [], exit: 0 }, where), ...read(answer({ items: [] })),
    ...read({ command: 'impact', exit: 0, id, consumers: [], containers: [], frontier: [], code: [] }, { op: 'impact' }),
    ...read('This project has no spec here.', where)]);
  assert.deepEqual(await view(file), empty);
});

test('missing and unreadable results survive a stronger read on the same row in an intact history', async () => {
  const file = session([call('s', 'spec', { op: 'read', id }), result('s', 'bash', answer()),
    call('t', 'spec', { op: 'read', id }), ...read('cut [cut at 3 bytes:'), ...read(),
    ...read({ command: 'where', lines: 'bad' }, { op: 'where', id: undefined }), ...read({}, { id: undefined }),
    ...read({ command: 'where', lines: [], exit: 0 }, { op: 'map', id: undefined })]);
  const data = await view(file);
  assert.deepEqual(data.gaps, ['Chat: 2 lookup results missing.', 'Chat: 4 lookup results unreadable.']);
  const row = data.groups[0]!.rows[0]!;
  assert.equal(row.read, 'read');
  assert.deepEqual((await detail(file, row.key)).events.map(e => e.kind), ['missing', 'missing', 'unreadable', 'read']);
});

test('only matching continuations complete a partial passage in that actor and root', async () => {
  const piece = (start: number) => answer({ items: [{ id, text: 'part', fragment: { start, total: 8, end: start + 4, complete: false } }],
    ...(start ? {} : { status: 'more', exit: 1, next: 'token' }) });
  for (const cursor of ['wrong', 'token']) {
    const file = session([...read(piece(0)), ...read(piece(4), { cursor }), ...read(piece(4), { cursor, root: 'second' })]);
    const data = await view(file);
    assert.deepEqual(data.groups.map(g => g.rows[0]!.read), [cursor === 'wrong' ? 'partial' : 'read', 'partial']);
    assert.equal(data.groups[0]!.projectKey, data.groups[1]!.projectKey);
    assert.notEqual(data.groups[0]!.rows[0]!.key, data.groups[1]!.rows[0]!.key);
  }
});

test('failed, missing, cut and no-spec results never count as delivery; empty and absent records differ', async () => {
  const file = session([call('missing', 'spec', { op: 'read', id }), ...read('This project has no spec here.'), ...read('cut [cut at 3 bytes:'),
    call('bad', 'spec', { op: 'read', id }), result('bad', 'spec', answer(), true)], true);
  const data = await view(file);
  assert.ok(data.gaps.length);
  const events = (await detail(file, data.groups[0]!.rows[0]!.key)).events;
  assert.deepEqual(events.map(e => e.kind), ['missing', 'no-spec', 'unreadable', 'failed']);
  assert.deepEqual((await view(session([]))).groups, []);
  assert.equal((await readSessionSpec(`${file}.gone`, deps)).read, 'not-read');
});

test('only active worker links count; an absent worker leaves a gap and a worker tab omits its parent', async () => {
  const sibling = session([{ type: 'custom', customType: 'subagents-worker-session', data: { v: 1 } }, ...read()]);
  const worker = session([ref(sibling), ...read(), call('old', 'edit', {}), history({ callId: 'old', draft: 'inherited' }),
    { type: 'custom', customType: 'subagents-worker-session', data: { v: 1 } }, ...read(), call('c', 'edit', {}), history()]);
  const other = session([...read(answer({ items: [{ id: '§test/other', title: 'Other' }] }))]);
  const file = session([ref(worker), ref(other), { ...ref(join(folder, 'missing.jsonl')), parentId: 'e0' }, ...read()]);
  const data = await view(file);
  assert.equal(data.groups[0]!.rows.length, 1);
  assert.ok(data.gaps.some(g => g.includes('unavailable')));
  const key = data.groups[0]!.rows[0]!.key;
  assert.deepEqual((await detail(file, key)).events.map(e => [e.actor, e.kind]), [['Chat', 'read'], ['Worker 1', 'read'], ['Worker 1', 'change']]);
  assert.equal((await detail(worker, key)).events.length, 2);
});

test('a worker still waiting for its brief leaves no gap and shifts no number; a cut record, or entries with no owner, still do', async () => {
  const MARK = { type: 'custom', customType: 'subagents-worker-session', data: { v: 1 } }, unowned = (n: number) => `Worker ${n}: ownership could not be confirmed.`;
  const works = () => session([MARK, ...read()]), gaps = async (...workers: string[]) => (await view(session([...workers.map(ref), ...read()]))).gaps;
  const waiting = session([]), after = works();
  const file = session([ref(works()), ref(waiting), ref(after), ...read()]);
  const data = await view(file), actors = async () => (await detail(file, data.groups[0]!.rows[0]!.key)).events.map(e => e.actor);
  assert.deepEqual([data.gaps, data.warnings, await actors()], [[], [], ['Chat', 'Worker 1', 'Worker 3']]);
  // Its brief came: the same worker, by the same number.
  const head = readFileSync(waiting, 'utf8'), [, ...lines] = readFileSync(after, 'utf8').split('\n');
  writeFileSync(waiting, head + lines.join('\n'));
  assert.deepEqual([(await view(file)).gaps, await actors()], [[], ['Chat', 'Worker 1', 'Worker 2', 'Worker 3']]);
  assert.deepEqual(await gaps(session([], true)), [unowned(1)], 'a line after the header that can\'t be read');
  assert.deepEqual(await gaps(session([]), session(read())), [unowned(2)], 'it did something, and nobody says whose it is');
  const headless = session([]);
  writeFileSync(headless, '');
  assert.deepEqual(await gaps(headless), ['Worker 1: saved record unavailable.']);
  // One the session list knows, in a copy of its parent's conversation: no boundary to look for yet.
  const forked = session([]), parent = session([ref(forked), ...read()]);
  writeFileSync(forked, `${JSON.stringify({ ...JSON.parse(readFileSync(forked, 'utf8')), timestamp: '2026-12-01T09:00:00.000Z', parentSession: parent })}\n`);
  const listed = { ...deps, listSessions: async () => [{ path: forked, id: 'forked-1', cwd: root, workerSession: true, workerOf: { path: parent, id: 'p', name: 'w' } } as unknown as SessionSummary] };
  assert.deepEqual((await view(parent, listed)).gaps, []);
});

test('later reads preserve changes, independent drafts, version reasons and review history after invalidation or cleanup', async () => {
  const file = session([call('c', 'edit', {}), history(), history({ kind: 'intent', reason: 'this reason' }), history({ kind: 'intent', revision: 'old', reason: 'old reason' }),
    history({ kind: 'review', files: ['a.ts'], digest: '1'.repeat(64), outcome: 'updated', reason: 'verified' }),
    history({ draft: 'second', change: 'removed', after: undefined }), ...read()]);
  let valid = true;
  const live = { ...deps, compare: async () => ({ revision: 'v1', files: [], title: '', change: 'rewritten' as const, status: 'pending' as const }), review: async () => valid ? 'current' as const : 'code' as const };
  const data = await view(file, live);
  const row = data.groups[0]!.rows[0]!;
  assert.doesNotMatch(JSON.stringify(data), /words|reason|verified|digest/);
  assert.deepEqual(row.drafts.map(d => [d.draft, d.change, d.check]), [['first', 'rewritten', 'current'], ['second', 'removed', 'never']]);
  valid = false;
  for (const sources of [live, deps]) {
    const expanded = await detail(file, row.key, sources);
    assert.equal(expanded.drafts[0]!.check, sources === live ? 'code' : 'unknown');
    assert.equal(expanded.drafts[0]!.outcome, undefined);
    assert.equal(expanded.drafts[0]!.before, 'old words');
    assert.equal(expanded.drafts[0]!.reason, 'this reason');
    assert.equal(expanded.events.filter(e => e.kind === 'review').length, 1);
  }
});

test('a later parent disagreement supersedes a worker approval of the same revision and implementation', async () => {
  const { implementationDigest } = await import('./spec-review');
  const files = ['a.ts'];
  writeFileSync(join(root, files[0]!), 'implementation');
  const digest = await implementationDigest(root, files);
  const review = (at: number, outcome: string) => history({ kind: 'review', files, digest, outcome, at, reason: outcome });
  const worker = session([{ type: 'custom', customType: 'subagents-worker-session', data: { v: 1 } },
    call('c', 'spec_review', {}), review(1000, 'updated')]);
  // The parent's clock moves backwards on a subsequent read. Branch order still wins.
  const parent = session([ref(worker), call('c', 'spec_review', {}), review(2000, 'disagreement'),
    call('read', 'spec', { op: 'read', id }), { ...result('read', 'spec', answer()), timestamp: new Date(500).toISOString() }]);
  const sources = { ...deps, compare: async () => ({ revision: 'v1', files, title: '', change: 'rewritten' as const, status: 'pending' as const }) };
  const row = (await view(parent, sources)).groups[0]!.rows[0]!;
  const expanded = await detail(parent, row.key, sources);
  for (const draft of [row.drafts[0]!, expanded.drafts[0]!]) {
    assert.equal(draft.check, 'current');
    assert.equal(draft.outcome, 'disagreement');
  }
  assert.deepEqual(expanded.events.map(e => [e.actor, e.outcome ?? e.kind]), [['Worker 1', 'updated'], ['Chat', 'disagreement'], ['Chat', 'read']]);
});

test('private local identifiers are removed even from authored fields; relative source references survive', async () => {
  const title = `At ${root}`;
  const text = `${root} src/total.ts`;
  const path = session([...read(answer({ items: [{ id, title, text, fragment: { complete: true } }] })),
    call('c', 'edit', {}), history({ title, after: text }), history({ kind: 'intent', title, reason: text })]);
  const data = await view(path);
  const expanded = await detail(path, data.groups[0]!.rows[0]!.key);
  assert.ok(!JSON.stringify([data, expanded]).includes(root));
  assert.match(expanded.events[0]!.wording!, /src\/total.ts/);
});

test('outside or missing roots keep IDs without links or file reads, and arbitrary detail keys cannot select files', async () => {
  const path = session([call('c', 'edit', {}), history({ root: tmp }), ...read(answer(), { root: tmp })]);
  let reads = 0;
  const sources = { ...deps, compare: async () => { reads++; return undefined; } };
  const data = await view(path, sources);
  assert.ok(!JSON.stringify(await view(session([...read(answer(), { root: '/elsewhere/secret' }), ...read(answer({ items: [{ id, title: 'In /elsewhere/secret', text: 'x', fragment: { complete: true } }] }))])))
    .includes('/elsewhere'), 'a root out of reach is redacted too');
  assert.equal(data.groups[0]!.rows[0]!.id, id);
  assert.equal(data.groups[0]!.rows[0]!.projectId, undefined);
  assert.equal((await readSessionSpec(path, sources, tmp)).read, 'not-read');
  assert.equal(reads, 0);
});

test('a landing belongs to the session whose pane was opened, not a worker who drafted that version', async () => {
  const worker = session([{ type: 'custom', customType: 'subagents-worker-session', data: {} }, call('c', 'edit', {}), history()]);
  const parent = session([ref(worker)]);
  const sources: typeof liveSessionSpec = { ...deps, landings: () => async (_, sessionId) =>
    parent.endsWith(`/${sessionId}.jsonl`) ? 'landed' : 'unknown' };
  for (const path of [parent, worker]) {
    const data = await view(path, sources);
    assert.equal(data.groups[0]!.rows[0]!.drafts[0]!.landing, path === parent ? 'landed' : 'unknown');
  }
});

test('an unrelated session reference and a history record whose call was rewound cannot claim work', async () => {
  const unrelated = session([...read()]);
  const path = session([ref(unrelated), call('c', 'edit', {}), { ...history(), parentId: 'e0' }]);
  const data = await view(path);
  assert.deepEqual(data.groups, []);
  assert.ok(data.gaps.length);
});

test('a details edit keeps attributable wording but does not claim another author’s words', async () => {
  for (const prior of [[], [history()], [history({ after: 'different' })]]) {
    const path = session([call('c', 'edit', {}), ...prior, history({ revision: 'v2', change: 'details' })]);
    const data = await view(path);
    assert.equal(data.groups[0]!.rows[0]!.drafts[0]!.change,
      prior[0]?.data.after === 'proposed words' ? 'rewritten' : 'details');
  }
});

// ---------------------------------------------------------------- facts beside each promise

const text = (words: string) => `## ${id} — Title\n\n${words}\n`;
const comparison = (over: Entry = {}) => ({ ...deps, compare: async () =>
  ({ revision: 'v1', files: [], title: '', after: 'proposed words', change: 'rewritten' as const, status: 'pending' as const, ...over }) });
const review = (over: Entry = {}) => history({ kind: 'review', files: ['a.ts'], digest: '1'.repeat(64), outcome: 'updated', reason: 'private reason', ...over });
const firstDraft = async (path: string, sources: typeof liveSessionSpec) => (await view(path, sources)).groups[0]!.rows[0]!.drafts[0]!;

test('an out-of-date check names its cause, and only one the record can prove', async () => {
  const { implementationDigest } = await import('./spec-review');
  writeFileSync(join(root, 'cause.ts'), 'checked');
  symlinkSync('cause.ts', join(root, 'linked.ts'));
  const digest = await implementationDigest(root, ['cause.ts']);
  const checked = review({ files: ['cause.ts'], digest });
  const official = review({ draft: undefined, files: ['cause.ts'], digest });
  const cases: [string, Entry[], Entry, string][] = [
    ['nothing changed', [history(), checked], {}, 'current'],
    ['the wording moved on', [history(), checked], { revision: 'v2', after: text('new') }, 'words'],
    ['wording gone', [history(), checked], { revision: 'v2', after: undefined }, 'words'],
    ['only the record moved on', [history(), checked], { revision: 'v2' }, 'unknown'],
    ['the reviewed wording is not on record', [checked], { revision: 'v2', after: text('new') }, 'unknown'],
    ['a code file can’t be read', [history(), review({ files: ['linked.ts'] })], {}, 'unreadable'],
    ['the draft can’t be compared', [history(), checked], { status: 'unavailable' }, 'unknown'],
    ['never reviewed', [history()], {}, 'never'],
    ['an official promise', [official], { status: 'current' }, 'current'],
    ['an official promise reworded', [official], { status: 'current', revision: 'v2' }, 'unknown'],
  ];
  const run = async (list: typeof cases) => {
    for (const [name, entries, today, check] of list) {
      const draft = await firstDraft(session([call('c', 'edit', {}), ...entries]), comparison(today));
      assert.equal(draft.check, check, name);
      assert.equal(draft.outcome, check === 'current' ? 'updated' : undefined, name);
    }
  };
  await run(cases);
  writeFileSync(join(root, 'cause.ts'), 'changed since');
  const words = { revision: 'v2', after: text('new') };
  await run([['the code moved on', [history(), checked], {}, 'code'], ['both moved on', [history(), checked], words, 'words'],
    ['an official promise’s code', [official], { status: 'current' }, 'code']]);
  rmSync(join(root, 'cause.ts'));
  await run([['the code was deleted', [history(), checked], {}, 'code']]);
});

test('an older review that still fits never overrules a newer one', async () => {
  const path = session([call('c', 'edit', {}), history(), review(), history({ revision: 'v2', after: 'later words' }), review({ revision: 'v2', outcome: 'stale' })]);
  const sources = { ...comparison(), review: async () => 'current' as const };
  assert.equal((await firstDraft(path, sources)).check, 'words');
  assert.deepEqual((await view(path, sources)).needs, []);
});

test('a draft someone else moved on keeps its real state; it is unavailable only when it can’t be read', async () => {
  const path = session([call('c', 'edit', {}), history()]);
  assert.equal((await firstDraft(path, comparison({ revision: 'v9', status: 'conflict' }))).status, 'conflict');
  assert.equal((await firstDraft(path, deps)).status, 'unavailable');
});

test('whether Spec is on comes from the chat’s newest mode, else the default; doubt is never off', async () => {
  const mode = (minorModes: string[]) => ({ type: 'custom', customType: 'mode', data: { active: { version: 1, mode: 'normal', strict: false, minorModes } } });
  const worked = [call('c', 'edit', {}), history(), ...read()];
  const spec = async (path: string) => (await view(path)).spec;
  const off = await view(session([...worked, mode(['spec']), mode([])]));
  assert.equal(off.spec, 'off');
  assert.equal(off.groups[0]!.rows.length, 1, 'earlier work stays listed');
  assert.equal(await spec(session([mode([]), mode(['spec'])])), 'on');
  assert.equal(await spec(session([mode(['spec'])], true)), 'unknown', 'a lost line may be the newest mode');
  const worker = [{ type: 'custom', customType: 'subagents-worker-session', data: {} }, ...read()];
  assert.equal(await spec(session([mode(['spec']), ...worker])), 'unknown', 'a mode inherited from the parent');
  const file = join(agent, 'mode.json');
  for (const [saved, expected] of [['{"minorModes":["spec"]}', 'on'], ['{', 'unknown']] as const) {
    writeFileSync(file, saved);
    assert.equal(await spec(session([])), expected);
  }
  rmSync(file);
});

/** A linked worktree as Git lays it out, without running Git. */
function worktree(name: string, head: string) {
  const path = join(tmp, '.worktrees', `project-${name}`);
  const gitDir = join(root, '.git', 'worktrees', name);
  mkdirSync(path, { recursive: true });
  mkdirSync(gitDir, { recursive: true });
  writeFileSync(join(path, '.git'), `gitdir: ${gitDir}\n`);
  writeFileSync(join(gitDir, 'commondir'), '../..');
  writeFileSync(join(gitDir, 'HEAD'), `${head}\n`);
  return path;
}
const tracks = (path: string, status = 'active') => ({ type: 'custom', customType: 'worktrees', data: { version: 1, trees: [
  { path, branch: 'feat/recorded', base: 'a'.repeat(40), status, session: 'any', how: 'created', at: 1 }] } });

test('a block has the branch checked out now, says when there is none, and keeps the recorded one once the folder is gone', async () => {
  const named = worktree('folder-name', 'ref: refs/heads/feat/real-name');
  const loose = worktree('loose', 'b'.repeat(40));
  const gone = join(tmp, '.worktrees', 'project-gone');
  const facts = async (path: string) => {
    const { worktree, branch, detached, gone, project } = (await view(session([tracks(path), ...read(answer(), { root: path })]))).groups[0]!;
    return { worktree, branch, detached, gone, project };
  };
  assert.deepEqual(await facts(named), { worktree: 'project-folder-name', branch: 'feat/real-name', detached: undefined, gone: undefined, project: 'Test' });
  assert.deepEqual(await facts(loose), { worktree: 'project-loose', branch: undefined, detached: true, gone: undefined, project: 'Test' });
  assert.deepEqual(await facts(gone), { worktree: 'project-gone', branch: 'feat/recorded', detached: undefined, gone: true, project: 'Test' });
  assert.equal((await view(session(read()))).groups[0]!.branch, undefined, 'not a checkout');
  const wrong = await view(session(read(answer(), { root: 'never-there' })));
  assert.deepEqual([wrong.groups[0]!.worktree, wrong.groups[0]!.gone], ['Source unavailable', undefined], 'a mistyped root');
});

test('a worktree this chat no longer has keeps its landing, and none of its files are read', async () => {
  const dropped = worktree('dropped', 'ref: refs/heads/feat/dropped');
  let landed = true, compared = 0;
  const sources: typeof liveSessionSpec = { ...deps, compare: async () => { compared++; return undefined; },
    landings: () => async (project, _, event) => { assert.equal(project, root); return landed && event.root.startsWith(join(tmp, '.worktrees')) ? 'landed' : 'unknown'; } };
  for (const [path, status] of [[join(tmp, '.worktrees', 'project-cleaned'), 'active'], [dropped, 'dropped']] as const) {
    const file = session([tracks(path, status), call('c', 'edit', {}), history({ root: path })]);
    landed = true;
    const data = await view(file, sources);
    assert.equal(data.groups[0]!.rows[0]!.drafts[0]!.landing, 'landed', status);
    assert.deepEqual(data.gaps, []);
    assert.ok(!JSON.stringify(data).includes(tmp));
    landed = false;
    assert.deepEqual((await view(file, sources)).gaps, ['Chat: A spec source is unavailable.'], 'unlanded work there can’t be told');
  }
  assert.equal(compared, 0);
});

test('a removed worktree with a name of its own gets its project from the queue’s record, or none', async () => {
  const path = join(tmp, 'by-hand');
  const file = session([tracks(path), call('c', 'edit', {}), history({ root: path })]);
  for (const proof of ['landed', 'unknown', 'unreadable'] as const) {
    const data = await view(file, { ...deps, projects: () => [{ id: 'prj_other', root: join(tmp, 'other'), name: 'Other' }, ...deps.projects()],
      landings: () => async project => project === root ? proof : 'unknown' });
    const group = data.groups[0]!;
    assert.deepEqual([group.project, group.rows[0]!.drafts[0]!.landing, data.gaps.length], proof === 'landed' ? ['Test', 'landed', 0] : ['Outside a project', 'unknown', 1]);
    assert.deepEqual([group.gone, group.branch], [true, 'feat/recorded']);
  }
});

test('a landing recorded while the chat is idle is in the next read', async () => {
  const path = session([call('c', 'edit', {}), history()]);
  const saved = readFileSync(path, 'utf8');
  let landed = false;
  const sources: typeof liveSessionSpec = { ...deps, landings: () => async () => landed ? 'landed' : 'unknown' };
  assert.equal((await firstDraft(path, sources)).landing, 'unknown');
  landed = true;
  assert.equal((await firstDraft(path, sources)).landing, 'landed');
  const moved = { ...comparison({ revision: 'v9' }), landings: sources.landings };
  assert.equal((await firstDraft(path, moved)).landing, 'unknown', 'a draft that moved on since');
  assert.equal(readFileSync(path, 'utf8'), saved);
});

test('a row names the workers who changed it, or who reviewed it when nobody changed it', async () => {
  const marker = { type: 'custom', customType: 'subagents-worker-session', data: {} };
  const author = session([marker, call('c', 'edit', {}), history()]);
  const reviewer = session([marker, call('c', 'spec_review', {}), review(), review({ draft: undefined })]);
  const path = session([ref(author), ref(reviewer), call('c', 'edit', {}), history()]);
  assert.deepEqual((await view(path, comparison())).groups[0]!.rows[0]!.drafts.map(d => [d.draft, d.workers]),
    [['first', ['Worker 1']], [undefined, ['Worker 2']]]);
});

// ---------------------------------------------------------------- what needs the user

const question = (qid: string, over: Entry = {}) => ({ id: qid, topic: 'secret topic', ask: 'secret ask?', spec: id,
  recommendation: { choice: 'secret choice', why: 'secret why' }, ...over });
const decided = { decision: { text: 'yes', by: 'user', at: '2026-12-01T00:00:00.000Z' } };
const card = (cardId: string, questions: unknown[], over: Entry = {}) => ({ type: 'message', message: { role: 'toolResult', toolCallId: 'align', toolName: 'align',
  content: [{ type: 'text', text: 'ok' }], details: { v: 1, changes: [], line: '', doc: { v: 1, id: cardId, title: 'secret title', summary: 'secret summary',
    findings: [], approach: [], rejected: [], questions, phase: 'open', next: { f: 1, a: 1, x: 1, q: 9 }, rev: 1,
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', ...over } } } });
const current = { ...comparison(), review: async () => 'current' as const };
const needs = async (entries: Entry[], sources: typeof liveSessionSpec = current) => (await view(session(entries), sources)).needs;

test('an open question that names a promise needs the user; its place goes out, never its words', async () => {
  const open = await needs([card('al_1', [question('q1'), question('q2', { spec: undefined }), question('q3', { spec: 'the cart' }), question('q4', decided),
    question('q5', { dropped: { why: 'gone', at: '2026-12-01T00:00:00.000Z' } })]), card('al_2', [question('q1', { spec: '§test/other' })])]);
  assert.deepEqual(open.map(({ key, ...need }) => need), [
    { kind: 'question', id: '§test/other', card: 'al_2', question: 'q1', jump: { rowId: 'e1', callId: 'align' } },
    { kind: 'question', id, card: 'al_1', question: 'q1', title: 'Current', jump: { rowId: 'e0', callId: 'align' } },
  ].map(need => ({ title: undefined, ...need })));
  assert.doesNotMatch(JSON.stringify(open), /secret/);
  assert.deepEqual(await needs([card('al_1', [question('q1')]), card('al_1', [question('q1', decided)])]), [], 'answered');
  for (const phase of ['done', 'dropped']) assert.deepEqual(await needs([card('al_1', [question('q1')]), card('al_1', [question('q1')], { phase, ...(phase === 'dropped' ? { droppedWhy: 'gone' } : {}) })]), [], phase);
  const worker = session([{ type: 'custom', customType: 'subagents-worker-session', data: {} }, card('al_1', [question('q1')])]);
  assert.deepEqual(await needs([ref(worker)]), [], 'a worker’s card is not this chat’s');
});

test('a current review that asks for a decision needs the user until it is out of date or superseded', async () => {
  const stale = [call('c', 'edit', {}), history(), review({ outcome: 'stale' })];
  const data = await view(session(stale), current);
  const row = data.groups[0]!.rows[0]!;
  assert.deepEqual(data.needs.map(({ key, ...need }) => need), [{ kind: 'stale', id, title: 'Edited', row: row.key, group: data.groups[0]!.key, jump: { rowId: 'e0:0', callId: 'c' } }]);
  assert.doesNotMatch(JSON.stringify(data), /private reason/);
  assert.deepEqual(await needs(stale, { ...current, review: async () => 'code' as const }), []);
  assert.deepEqual(await needs([...stale, review()]), []);
});

// ---- a review of the official promise gives way to a later one in a draft

const words = async (path: string, sources: typeof liveSessionSpec = current) => {
  const { rowWords, workersOf } = await import('../src/lib/session-spec');
  const data = await view(path, sources);
  return data.groups.flatMap(g => g.rows).map(row => ({ words: rowWords(row), workers: workersOf(row), needs: data.needs.filter(n => n.row === row.key).map(n => [n.kind, n.worker, n.jump?.rowId]) }));
};
const official = (outcome: string, over: Entry = {}) => review({ draft: undefined, outcome, ...over });
const edited = call('c', 'edit', {});

test('an answered review of the official promise stops asking once its draft is reviewed, and stays in the history', async () => {
  const path = session([edited, official('stale'), history(), review()]);
  assert.deepEqual(await words(path), [{ words: 'Matches', workers: [], needs: [] }]);
  const row = (await view(path, current)).groups[0]!.rows[0]!;
  const opened = await detail(path, row.key, current);
  assert.deepEqual(opened.events.filter(e => e.kind === 'review').map(e => [e.draft, e.outcome]), [[undefined, 'stale'], ['first', 'updated']]);
  assert.deepEqual(opened.drafts.map(d => d.draft), row.drafts.map(d => d.draft), 'the opened row and the closed one speak for the same drafts');
  assert.deepEqual((await words(session([edited, official('stale'), history()])))[0]!.words, 'Differs, Decision needed', 'the change alone answers nothing');
});

test('after that draft lands the row is Landed, whatever the landing did to the official promise', async () => {
  const path = session([edited, official('stale'), history(), review()]);
  // Landed: the official wording is no longer what the first review saw.
  const landed: typeof liveSessionSpec = { ...current, landings: () => async () => 'landed',
    compare: async (_, draft) => ({ revision: draft ? 'v1' : 'landed', files: [], title: '', after: 'proposed words', change: 'rewritten', status: 'current' }) };
  assert.deepEqual(await words(path, landed), [{ words: 'Landed', workers: [], needs: [] }]);
});

test('a draft whose own review asks is one item, its own', async () => {
  const path = session([edited, history(), official('stale'), call('d', 'spec_review', {}), review({ outcome: 'disagreement', callId: 'd' })]);
  assert.deepEqual(await words(path), [{ words: 'Differs, Decision needed', workers: [], needs: [['disagreement', undefined, 'e3:0']] }]);
});

test('a later review of the official promise asks again; so does one whose draft was put back', async () => {
  assert.deepEqual(await words(session([edited, official('stale'), history(), review(), official('stale')])),
    [{ words: 'Differs, Decision needed', workers: [], needs: [['stale', undefined, 'e0:0']] }]);
  const back = { ...comparison({ change: 'reverted' }), review: current.review };
  assert.equal((await words(session([edited, official('stale'), history(), review()]), back))[0]!.words, 'Differs, Decision needed');
});

test('a draft that never touched the promise isn’t one that put it back', async () => {
  // Words equal to the draft's own baseline read as reverted, whether or not anyone changed them.
  const same = { ...comparison({ change: 'reverted' }), review: current.review };
  assert.deepEqual(await words(session([edited, official('stale'), review({ outcome: 'unchanged' })]), same), [{ words: 'Matches', workers: [], needs: [] }]);
});

test('a recorded put-back still counts once the draft’s baseline is lost', async () => {
  const lost = { ...current,
    compare: async (_: string, draft: string | undefined) => ({ revision: 'v1', files: [], title: '', after: 'old words',
      ...(draft ? { change: 'unknown' as const, status: 'unavailable' as const } : { change: 'reverted' as const, status: 'current' as const }) }) };
  const path = session([edited, official('stale'), history({ change: 'reverted', after: 'old words' }), review()]);
  assert.deepEqual((await words(path, lost)).map(r => [r.words, r.needs.length]), [['Differs, Decision needed', 1]]);
});

test('a review in one worktree answers nothing in another', async () => {
  const there = { root: join(root, 'second') };
  assert.deepEqual((await words(session([edited, official('stale'), official('stale', there), history(there), review(there)]))).map(r => [r.words, r.needs.length]),
    [['Differs, Decision needed', 1], ['Matches', 0]]);
});

test('between two workers the later review speaks, and only its draft’s worker is named; equal times keep the reader’s order', async () => {
  const worker = (entries: Entry[]) => session([{ type: 'custom', customType: 'subagents-worker-session', data: {} }, edited, ...entries]);
  const run = async (staleAt: number, updatedAt: number, draftFirst = false) => {
    const files = [worker([official('stale', { at: staleAt })]), worker([history({ at: updatedAt }), review({ at: updatedAt })])];
    return (await words(session((draftFirst ? files.reverse() : files).map(ref))))[0]!;
  };
  assert.deepEqual(await run(1000, 2000), { words: 'Matches', workers: ['Worker 2'], needs: [] });
  assert.equal((await run(3000, 2000)).words, 'Differs, Decision needed');
  // The history lists the first worker's review first when both have one time: that same order decides.
  assert.equal((await run(2000, 2000)).words, 'Matches');
  assert.equal((await run(2000, 2000, true)).words, 'Differs, Decision needed');
});

test('a question about a promise takes over its review, which comes back when the question closes', async () => {
  const work = [call('c', 'edit', {}), history(), review({ outcome: 'disagreement' })];
  const both = await needs([...work, card('al_1', [question('q1'), question('q2')])]);
  assert.deepEqual(both.map(n => [n.kind, n.question, n.review, n.jump?.rowId]), [['question', 'q1', 'disagreement', 'e3'], ['question', 'q2', undefined, 'e3']]);
  assert.equal(new Set(both.map(n => n.key)).size, 2);
  assert.ok(both.every(n => n.row));
  const after = await needs([...work, card('al_1', [question('q1', decided), question('q2', decided)])]);
  assert.deepEqual(after.map(n => [n.kind, n.question, n.jump?.rowId]), [['disagreement', undefined, 'e0:0']]);
});

test('a question joins no review when its promise has one in several worktrees: each still shows, once', async () => {
  const work = ['.', 'second'].flatMap((dir, i) => [call(`c${i}`, 'edit', {}), ...[history(), review({ outcome: 'stale' })].map(h =>
    ({ ...h, data: { ...h.data as Entry, root: join(root, dir), callId: `c${i}` } }))]);
  const all = await needs([...work, card('al_1', [question('q1')])]);
  assert.deepEqual(all.map(n => [n.kind, !!n.row, n.review]), [['stale', true, undefined], ['stale', true, undefined], ['question', false, undefined]]);
  assert.equal(new Set(all.map(n => n.key)).size, 3);
});

test('a question points at a row only when its promise has one', async () => {
  const both = await needs([...read(), ...read(answer(), { root: 'second' }), card('al_1', [question('q1')])]);
  assert.deepEqual(both.map(n => [n.row, n.group, n.title]), [[undefined, undefined, 'Promise']]);
});

test('a worker’s review goes to its first finish message after it, else nowhere, and is named either way', async () => {
  const at = 5000;
  const worker = session([{ type: 'custom', customType: 'subagents-worker-session', data: {} }, call('c', 'spec_review', {}), review({ outcome: 'stale', at })]);
  const finished = (ms: number) => ({ ...ref(worker), timestamp: new Date(ms).toISOString() });
  for (const [notes, rowId] of [[[at - 1, at + 1, at + 2], 'e1'], [[at - 1], undefined]] as const) {
    const [need] = await needs(notes.map(finished));
    assert.deepEqual([need!.worker, need!.jump], ['Worker 1', rowId && { rowId }], 'a finish message is no call, and the worker’s own call is not in this chat');
  }
});

test('the route refuses a bad path, answers a relayed browser not-read, and sends no-store', async () => {
  const app = new Hono();
  const calls: string[] = [];
  registerSessionSpecRoutes(app, async path => { calls.push(path); return { read: 'ok', spec: 'on', needs: [], groups: [], gaps: [] }; });
  assert.equal((await app.request('/api/sessions/spec?path=/etc/passwd')).status, 400);
  assert.equal((await app.request('/api/sessions/spec')).status, 400);
  const local = join(folder, 'route.jsonl');
  const url = `/api/sessions/spec?path=${encodeURIComponent(local)}`;
  const relayed = await app.request(`${url}&detail=opaque`, { headers: { [RELAYED_HEADER]: '1' } });
  assert.equal((await relayed.json()).read, 'not-read');
  assert.equal(calls.length, 0);
  const answer = await app.request(url);
  assert.equal(answer.headers.get('cache-control'), 'no-store');
  assert.equal((await answer.json()).read, 'ok');
  assert.deepEqual(calls, [local]);
});

test('the route passes a part’s name and keys on, and refuses a part it doesn’t know or one with no work', async () => {
  const app = new Hono();
  const asks: unknown[] = [];
  registerSessionSpecRoutes(app, async (_, ask) => { asks.push(ask); return { read: 'not-read', why: 'x' }; });
  const url = `/api/sessions/spec?path=${encodeURIComponent(join(folder, 'route.jsonl'))}`;
  for (const bad of ['&part=spec&work=k', '&part=agreed', '&part=&work=k', '&part=../agreed.md&work=k']) assert.equal((await app.request(url + bad)).status, 400, bad);
  assert.equal((await app.request(`${url}&part=agreed&work=k`, { headers: { [RELAYED_HEADER]: '1' } })).status, 200);
  assert.deepEqual(asks, [], 'a relayed browser reads nothing');
  const answer = await app.request(`${url}&part=report&work=k&report=r`);
  assert.equal(answer.headers.get('cache-control'), 'no-store');
  await app.request(`${url}&part=check&work=k`);
  await app.request(`${url}&detail=d`);
  assert.deepEqual(asks, [{ part: 'report', work: 'k', report: 'r' }, { part: 'check', work: 'k' }, 'd']);
});
