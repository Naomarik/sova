import assert from 'node:assert/strict';
import { digest } from '../pi-config/extensions/spec/core/readiness-receipt.mjs';
import { captureBaseline } from '../pi-config/extensions/spec/core/capture.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const home = realpathSync(mkdtempSync(join(tmpdir(), 'spec-boot-')));
after(() => rmSync(home, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = home;
const folder = join(home, 'sessions', '--boot--');
mkdirSync(folder, { recursive: true });
const { recoverSessionReviews } = await import('./spec-review-boot');
const { sessionReview } = await import('./spec-review-status');
const { proofDir, publish, readIndex, saveEntry } = await import('./spec-proof');
const { addWebSession } = await import('./web-sessions');

function chat(id: string, enabled?: boolean, detached?: string, tracked: string[] = []) {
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
    ...(enabled === undefined ? [] : [{ type: 'custom', customType: 'mode', data: { mode: 'normal', active: { version: 1, mode: 'normal', strict: false, minorModes: enabled ? ['spec'] : [] } } }]),
    ...(tracked.length ? [{ type: 'custom', customType: 'worktrees', data: { version: 1, trees: tracked.map(branch => ({
      path: join(home, branch), branch, base: 'abc123', status: 'active', session: id, how: 'created', at: 1,
    })) } }] : []),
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
  const plain = chat('ambient');
  const { writeMode } = await import('./mode-state');
  writeMode({ minorModes: ['spec'] });
  try {
    await recoverSessionReviews();
    const { openSpecWork, askSpecWork } = await import('./spec-lifecycle');
    await openSpecWork(plain.path);
    assert.equal(readIndex().active.some(m => m.root === plain.root), false, 'an ambient default cannot adopt a plain folder');
    await askSpecWork(plain.path);
    assert.ok(readIndex().active.some(m => m.root === plain.root), 'explicit Spec activation needs neither Git nor setup');
  } finally { writeMode({ minorModes: [] }); }
  const index = readIndex();
  assert.deepEqual(index.active.map(marker => marker.root).sort(), [on.root, detached, plain.root].sort());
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

test('even explicit or late activation cannot claim the home folder or a private subtree', async () => {
  const { activateSpec } = await import('./spec-readiness');
  const privateRoot = join(home, '.claude', 'project');
  mkdirSync(privateRoot, { recursive: true });
  for (const root of [homedir(), privateRoot]) {
    const state = await activateSpec({ root, sessionId: 'unsafe', late: true });
    assert.equal(state.ready, false);
    assert.equal(state.epoch, undefined);
    assert.ok(!readIndex().active.some(m => m.root === root));
  }
});

test('a legacy session resumes its unchanged checkout, never its replacement even with a recycled inode', async () => {
  const { openSpecWork } = await import('./spec-lifecycle');
  const { activateSpec, specStatus } = await import('./spec-readiness');
  const legacyIdentity = (folder: string) => {
    const { dev, ino } = statSync(folder);
    return `${dev}:${ino}`;
  };
  for (const change of ['unchanged', 'replaced', 'recycled']) {
    const sessionId = `legacy-${change}`, branch = `work-${change}`;
    const { root: project, path } = chat(sessionId, true, undefined, [branch]);
    const git = (...args: string[]) => execFileSync('git', ['-C', project, ...args], { stdio: 'pipe' });
    git('init', '-b', 'main');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '--allow-empty', '-m', 'initial');
    const root = join(home, branch);
    git('worktree', 'add', '-b', branch, root);
    const work = { root, sessionId };
    const epoch = `saved-${change}`;
    const baseline = saveEntry(await captureBaseline({ root, store: join(home, `store-${change}`) }));
    // Pre-upgrade identity in both the index and its journaled activation.
    publish({ ...work, branch, epoch, baseline, checkout: legacyIdentity(root), project: digest([project, legacyIdentity(project)]),
      status: { epoch, ready: false, required: true, state: 'blocked', rows: [], issues: [], batches: 0, completed: 0 },
    }, 'activate');
    if (change !== 'unchanged') {
      git('worktree', 'move', root, `${root}-old`);
      git('worktree', 'add', '--force', root, branch);
      if (change === 'recycled') {
        const index = readIndex();
        index.active.find(m => m.epoch === epoch)!.checkout = legacyIdentity(root);
        writeFileSync(join(proofDir(), 'index.json'), JSON.stringify({ data: index, checksum: digest(index) }));
      }
    }
    await openSpecWork(path);
    const status = specStatus(work);
    if (change === 'unchanged') {
      assert.equal(status.epoch, epoch, 'unchanged legacy checkout must resume its original epoch');
    } else {
      assert.equal(status.ready, false);
      assert.equal(status.epoch, undefined, change);
      const replacement = await activateSpec({ root, sessionId: `new-${change}` });
      assert.ok(replacement.epoch && replacement.epoch !== epoch, change);
    }
    assert.equal(readIndex().active.find(m => m.epoch === epoch)?.baseline, baseline);
  }
});

test('a Spec chat still opens and tracks its other work when a saved checkout changes, but Ready stays held', async () => {
  const { openSpecWork, askSpecWork } = await import('./spec-lifecycle');
  const { activateSpec, specStatus, finishSpec } = await import('./spec-readiness');
  const { branchReview } = await import('./spec-worktree-gate');
  for (const change of ['switch', 'delete', 'move', 'replace']) {
    const sessionId = `chat-${change}`, branch = `topic-${change}`, other = `other-${change}`;
    const { root: project, path } = chat(sessionId, true, undefined, [branch, other]);
    const git = (...args: string[]) => execFileSync('git', ['-C', project, ...args], { stdio: 'pipe' });
    git('init', '-b', 'main');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '--allow-empty', '-m', 'initial');
    for (const name of [branch, other]) git('worktree', 'add', '-b', name, join(home, name));
    const root = join(home, branch);
    const work = { root, sessionId };
    const saved = await activateSpec({ ...work, late: true });
    assert.ok(saved.epoch);
    if (change === 'switch') git('-C', root, 'switch', '-c', 'different');
    if (change === 'delete') rmSync(root, { recursive: true });
    if (change === 'move' || change === 'replace') git('worktree', 'move', root, `${root}-moved`);
    if (change === 'replace') git('worktree', 'add', '-b', 'replacement', root);
    await openSpecWork(path);
    assert.ok(specStatus({ root: join(home, other), sessionId }).epoch, 'a broken checkout must not skip later roots');
    for (const status of [specStatus(work), await finishSpec(work)]) {
      assert.equal(status.ready, false, change);
      assert.equal(status.required, true);
      assert.match(status.reason ?? '', /work moved/i);
    }
    assert.ok(branchReview(root, branch, sessionId), 'the saved branch pin cannot hide a switch');
    assert.ok(readIndex().active.some(m => m.epoch === saved.epoch), 'the original obligation survives');
    await assert.rejects(askSpecWork(path), /work moved/i, 'explicit activation cannot report success');
    if (change === 'delete') {
      git('worktree', 'add', '--force', root, branch);
      // Force a collision with an earlier dev:ino record, even on filesystems
      // that don't immediately recycle a removed worktree's inode.
      const { dev, ino } = statSync(root, { bigint: true });
      const prior = readIndex().active.find(m => m.epoch === saved.epoch)!;
      const epoch = 'recycled-inode';
      publish({ ...prior, epoch, status: { ...prior.status, epoch }, root: `${root}-gone`, checkout: `${dev}:${ino}` }, 'activate');
      const fresh = await activateSpec({ root, sessionId: 'new-owner' });
      assert.ok(fresh.epoch && fresh.epoch !== saved.epoch, 'reusing a path and branch cannot inherit the old session');
      assert.ok(readIndex().active.find(m => m.epoch === fresh.epoch)?.baseline, 'a fresh checkout records its own baseline');
      assert.match(specStatus(work).reason ?? '', /work moved/i, 'same name does not restore the original checkout');
      assert.ok(readIndex().active.some(m => m.epoch === saved.epoch));
    }
    if (change === 'move') {
      assert.match(specStatus({ ...work, root: `${root}-moved` }).reason ?? '', /work moved/i, 'a moved checkout is not new work');
      git('worktree', 'move', `${root}-moved`, root);
      assert.equal(specStatus(work).epoch, saved.epoch, 'restoring the checkout resumes the original obligation');
    }
  }
});
