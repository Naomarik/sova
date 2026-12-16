import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const home = realpathSync(mkdtempSync(join(tmpdir(), 'spec-boot-')));
after(() => rmSync(home, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = home;
const folder = join(home, 'sessions', '--boot--');
mkdirSync(folder, { recursive: true });
const { recoverSessionReviews } = await import('./spec-review-boot');
const { sessionReview } = await import('./spec-review-status');
const { proofDir, readIndex } = await import('./spec-proof');
const { addWebSession } = await import('./web-sessions');

function chat(id: string, enabled: boolean, detached?: string) {
  const root = join(home, id);
  mkdirSync(root);
  const path = join(folder, `2026-10-17T00-00-00-000Z_${id}.jsonl`);
  const changes = !enabled ? [] : [['one', 'added'], ['one', 'added'], ['two', 'rewritten'], ['three', 'added'], ['three', 'reverted']];
  const entries = [
    { type: 'message', message: { role: 'user', content: 'hi' } },
    ...(detached ? [
      { type: 'custom', customType: 'mode', data: { mode: 'normal', active: { version: 1, mode: 'normal', strict: false, minorModes: ['spec'] } } },
      { type: 'custom', customType: 'worktrees', data: { version: 1, trees: [{ path: detached, branch: 'topic', base: 'abc123', status: 'dropped', session: id, how: 'attached', at: 1 }] } },
    ] : []),
    { type: 'custom', customType: 'mode', data: { mode: 'normal', active: { version: 1, mode: 'normal', strict: false, minorModes: enabled ? ['spec'] : [] } } },
    ...changes.map(([promise, change]) => ({ type: 'custom', customType: 'sova-spec-history', data: {
      kind: 'change', id: `§sample/${promise}`, root, title: 'Edited', callId: 'c', draft: 'first', at: 5000, revision: 'v1', change,
    } })),
  ];
  const timestamp = '2026-10-17T00:00:00.000Z';
  const lines = [{ type: 'session', version: 3, id, timestamp, cwd: root },
    ...entries.map((entry, i) => ({ ...entry, timestamp, id: `e${i}`, parentId: i ? `e${i - 1}` : null }))];
  writeFileSync(path, lines.map(line => JSON.stringify(line)).join('\n') + '\n');
  addWebSession(id);
  return { root, path };
}

test('only boot migrates open Spec work; history alone gives neither accepted change counts nor proof', async () => {
  const on = chat('legacy', true);
  const off = chat('unrelated', false);
  const detached = join(home, 'detached');
  const previous = chat('previous', false, detached);
  const git = (...args: string[]) => execFileSync('git', ['-C', previous.root, ...args], { stdio: 'pipe' });
  git('init', '-b', 'main');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-m', 'initial');
  git('worktree', 'add', '-b', 'topic', detached);
  for (const summary of [true, false]) {
    const status = await sessionReview(on.path, undefined, summary);
    assert.equal(status.canStart, true);
    assert.equal(status.added, 0);
    assert.equal(status.edited, 0);
    assert.equal(status.passed, 0);
    assert.equal(status.total, 0);
  }
  assert.equal((await sessionReview(off.path)).canStart, false);
  assert.equal(existsSync(proofDir()), false);
  await recoverSessionReviews();
  const index = readIndex();
  assert.deepEqual(index.active.map(marker => marker.root).sort(), [on.root, detached].sort());
  assert.equal(index.active.find(marker => marker.root === detached)?.status.ready, false);
  const marker = index.active.find(marker => marker.root === on.root)!;
  assert.equal(marker.baseline, undefined);
  assert.equal(marker.receipt, undefined);
  assert.equal(marker.status.ready, false);
  await sessionReview(on.path);
  assert.equal(readIndex().head, index.head);
  rmSync(on.path);
  await recoverSessionReviews();
  assert.equal(readIndex().active.find(m => m.root === on.root)?.epoch, marker.epoch, 'missing chat cannot clear its obligation');
});
