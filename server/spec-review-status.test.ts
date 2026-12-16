import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Hono } from 'hono';
import type { SpecStatus } from './spec-readiness';

const home = realpathSync(mkdtempSync(join(tmpdir(), 'spec-review-status-')));
after(() => rmSync(home, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = home;
const folder = join(home, 'sessions', 'proj');
mkdirSync(folder, { recursive: true });
const { registerSessionSpecRoutes } = await import('./session-spec-routes');
const { RELAYED_HEADER } = await import('./mesh/proxy');
const { projectSpecReview } = await import('./spec-review-status');

const state: SpecStatus = {
  state: 'blocked', required: true, ready: false, completed: 1, batches: 2,
  issues: ['Cannot read /private/folder/file'], reason: 'Session secret-id',
  rows: [{ id: 'one', key: 'private-key', depth: 'full', passed: true, reasons: ['Added by the chat'], change: 'added' },
    { id: 'two', key: 'private-key', depth: 'focused', passed: false, reasons: ['Removed by worker'], change: 'removed', history: ['expired'], evidence: ['app.ts:2'] }],
};

test('projection excludes private values and expired verdicts, summary returns no details', () => {
  for (const summary of [false, true]) {
    const status = projectSpecReview(state, { root: home, sessionId: 'secret-id' }, summary);
    assert.equal(status.total, 2);
    assert.equal(status.passed, 1);
    assert.equal(status.added, 1);
    assert.equal(status.removed, 1);
    assert.deepEqual(status.rows.map(r => r.state), summary ? [] : ['passed', 'expired']);
    assert.doesNotMatch(JSON.stringify(status), /private|secret-id/);
  }
});

test('additional checks are private to the tab, never double-counted or part of readiness', () => {
  const work = { root: home, sessionId: 'secret-id' };
  const ready: SpecStatus = { ...state, state: 'ready', ready: true, rows: [state.rows[0]!], issues: [], reason: undefined };
  const findings = { active: true, reason: 'secret-id', rows: [state.rows[0]!,
    { ...state.rows[1]!, change: 'unchanged' as const, finding: 'Review /private/folder/file' }] };
  for (const summary of [true, false]) {
    const { advisory, ...required } = projectSpecReview(ready, work, summary, findings);
    assert.deepEqual(required, projectSpecReview(ready, work, summary));
    if (summary) assert.equal(advisory, undefined);
    else {
      assert.equal(advisory?.total, 1);
      assert.equal(advisory?.passed, 0);
      assert.equal(advisory?.active, true);
      assert.equal(advisory?.rows[0]?.id, 'two');
      assert.equal(advisory?.rows[0]?.state, 'blocked');
      assert.doesNotMatch(JSON.stringify(advisory), /private|secret-id/);
    }
    const legacy = projectSpecReview({ ...ready, rows: findings.rows }, work, summary);
    assert.equal(legacy.incomplete, true);
    assert.equal(legacy.state, 'blocked');
    assert.equal(legacy.passed, 0);
  }
});

test('only the current actors and their own times are projected; earlier notes never name a writer', () => {
  const writerAt = '2026-12-16T10:00:00.000Z', reviewedAt = '2026-12-16T12:00:00.000Z';
  const verification = [{ text: 'Earlier verification', current: false }, { text: 'Verified change', at: writerAt, current: true }];
  const proof = { ...state.rows[0]!, writer: 'pi/model high', writerActor: 'Worker', writerAt, route: 'pi/other medium', reviewedAt, verification };
  const [current, past] = projectSpecReview({ ...state, rows: [proof, { ...state.rows[1]!, verification: verification.slice(0, 1) }] }, { root: home }).rows;
  assert.equal(current?.writerActor, 'Worker');
  assert.equal(current?.writer, proof.writer);
  assert.equal(current?.reviewer, proof.route);
  assert.equal(current?.writerAt, writerAt);
  assert.equal(current?.reviewedAt, reviewedAt);
  assert.equal(current?.verification?.[1]?.current, true);
  assert.equal(past?.verification?.[0]?.current, false);
  assert.equal(past?.writer, undefined);
  assert.equal(past?.reviewer, undefined);
  assert.equal(past?.reviewedAt, undefined);
});

test('tab, polling and denied writes never request jobs; caller cannot set roots, actor, approval or verdict', async () => {
  const app = new Hono();
  const requests: string[] = [];
  registerSessionSpecRoutes(app, async () => ({ read: 'ok', groups: [], gaps: [] }), async (_, action) => {
    if (action) requests.push(action);
    return { ...projectSpecReview(state, { root: home }), canStart: true };
  });
  const path = join(folder, 'chat.jsonl');
  const route = '/api/sessions/spec/review';
  const post = (data: unknown, headers = {}) => app.request(route, { method: 'POST', body: JSON.stringify(data), headers });
  for (const url of ['/api/sessions/spec', route]) {
    const answer = await app.request(`${url}?path=${encodeURIComponent(path)}&summary=1&action=start`);
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get('cache-control'), 'no-store');
  }
  assert.equal((await post({ path, action: 'start' }, { [RELAYED_HEADER]: '1' })).status, 403);
  assert.equal((await post({ path: '/elsewhere.jsonl', action: 'start' })).status, 400);
  for (const other of [{ root: home }, { reviewer: 'self' }, { approved: true }, { verdict: 'passed' }, { action: 'pass' }]) {
    assert.equal((await post({ path, action: 'start', ...other })).status, 400);
  }
  assert.deepEqual(requests, []);
  for (const action of ['start', 'retry']) assert.equal((await post({ path, action })).status, 200);
  assert.deepEqual(requests, ['start', 'retry']);
});
