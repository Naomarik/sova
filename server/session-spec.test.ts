// Real saved files through the neutral reader. No model, merge queue, or real project needed.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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
  assert.deepEqual(await view(file), { read: 'ok', groups: [], gaps: [], warnings: [] });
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
  assert.deepEqual(await view(file), { read: 'ok', groups: [], gaps: [], warnings: [] });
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

test('later reads preserve changes, independent drafts, version reasons and review history after invalidation or cleanup', async () => {
  const file = session([call('c', 'edit', {}), history(), history({ kind: 'intent', reason: 'this reason' }), history({ kind: 'intent', revision: 'old', reason: 'old reason' }),
    history({ kind: 'review', files: ['a.ts'], digest: '1'.repeat(64), outcome: 'updated', reason: 'verified' }),
    history({ draft: 'second', change: 'removed', after: undefined }), ...read()]);
  let valid = true;
  const live = { ...deps, compare: async () => ({ revision: 'v1', files: [], title: '', change: 'rewritten' as const, status: 'pending' as const }), review: async () => valid };
  const data = await view(file, live);
  const row = data.groups[0]!.rows[0]!;
  assert.doesNotMatch(JSON.stringify(data), /words|reason|verified|digest/);
  assert.deepEqual(row.drafts.map(d => [d.draft, d.change, d.checked]), [['first', 'rewritten', true], ['second', 'removed', false]]);
  valid = false;
  for (const sources of [live, deps]) {
    const expanded = await detail(file, row.key, sources);
    assert.equal(expanded.drafts[0]!.checked, false);
    assert.equal(expanded.drafts[0]!.before, 'old words');
    assert.equal(expanded.drafts[0]!.reason, 'this reason');
    assert.equal(expanded.events.filter(e => e.kind === 'review').length, 1);
  }
});

test('a later parent disagreement supersedes a worker approval of the same revision and implementation', async () => {
  const { implementationDigest } = await import('./spec-review');
  const { draftStage } = await import('../src/lib/session-spec');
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
    assert.equal(draft.checked, false);
    assert.equal(draft.outcome, 'disagreement');
    assert.match(draftStage(draft).short, /Decision needed/);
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

test('the route refuses a bad path, answers a relayed browser not-read, and sends no-store', async () => {
  const app = new Hono();
  const calls: string[] = [];
  registerSessionSpecRoutes(app, async path => { calls.push(path); return { read: 'ok', groups: [], gaps: [] }; });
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
