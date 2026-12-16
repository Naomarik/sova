import { dropScratchAgentDir } from './testing/scratch-agent-dir';
import { randomUUID } from 'node:crypto';
import type { SessionSummary } from '../shared/protocol';
import { activateSpec } from './spec-readiness';
import { readIndex } from './spec-proof';
import { worktreeGate } from './spec-worktree-gate';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { reviewedMerge } from '../pi-config/extensions/worktrees/reviewed-merge.ts';
import { runGit } from '../pi-config/extensions/worktrees/git.ts';

after(dropScratchAgentDir);

test('the unserved host checks the caller, repository and both live refs, then confirms only the proved tip', async t => {
  const scratch = mkdtempSync(join(tmpdir(), 'spec-host-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const cwd = join(scratch, 'main'), path = join(scratch, 'branch'), branch = 'topic';
  const git = (...args: string[]) => execFileSync('git', args, { cwd: scratch, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main', cwd);
  git('-C', cwd, 'config', 'user.name', 'Test');
  git('-C', cwd, 'config', 'user.email', 'test@example.test');
  git('-C', cwd, 'commit', '--allow-empty', '-qm', 'base');
  const base = git('-C', cwd, 'rev-parse', 'HEAD');
  git('-C', cwd, 'worktree', 'add', '-qb', branch, path);
  const owner = { id: randomUUID(), cwd, path: join(scratch, 'owner.jsonl') } as SessionSummary;
  writeFileSync(owner.path, '');
  const start = { path, branch, target: 'main', step: 'create', commit: base };
  await assert.rejects(worktreeGate({ ...owner, workerSession: true }, start), /local owning chat/);
  await assert.rejects(worktreeGate({ ...owner, cwd: scratch }, start), /outside this chat/);
  assert.equal(await worktreeGate(owner, start), 'untracked');
  await activateSpec({ root: path, branch, project: cwd, target: 'main', sessionId: owner.id });
  assert.equal(await worktreeGate(owner, { ...start, step: 'attach' }), 'tracked');
  writeFileSync(join(path, 'code'), 'change');
  git('-C', path, 'add', 'code');
  git('-C', path, 'commit', '-qm', 'change');
  await assert.rejects(worktreeGate(owner, start), /branch moved/);
  const commit = git('-C', path, 'rev-parse', 'HEAD');
  const pins = { ...start, commit, base, withoutDocs: false };
  for (const step of ['request', 'merge']) assert.equal(await worktreeGate(owner, { ...pins, step }), 'tracked');
  const proof = { ...pins, step: 'candidate', tip: commit };
  const confirm = { ...proof, step: 'confirm' };
  await assert.rejects(worktreeGate(owner, confirm), /target moved/);
  assert.equal(await worktreeGate(owner, proof), 'verified');
  // An intervening commit isn't confirmed merely because it reached the target.
  git('-C', cwd, 'commit', '--allow-empty', '-qm', 'intervening');
  const other = git('-C', cwd, 'rev-parse', 'HEAD');
  await assert.rejects(worktreeGate(owner, proof), /target moved/);
  await assert.rejects(worktreeGate(owner, { ...confirm, tip: other }), /unconfirmed/);
  const markers = () => readIndex().active.filter(m => m.sessionId === owner.id);
  assert.deepEqual(markers().map(m => !!m.delivery), [false, true], 'unconfirmed work keeps both obligations');
  git('-C', cwd, 'update-ref', 'refs/heads/main', commit, other);
  assert.equal(await worktreeGate(owner, confirm), 'verified');
  assert.deepEqual(markers(), [], 'only exact, verified landing ends the session and delivery');
});

test('an unserved request or merge needs final proof even without docs; only the checked tree moves', async () => {
  const root = mkdtempSync(join(tmpdir(), 'spec-unserved-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  try {
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.test');
    git('config', 'user.name', 'Test');
    writeFileSync(join(root, 'a'), 'old');
    git('add', 'a');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    const branch = 'new-feature';
    const path = `${root}-feature`;
    git('worktree', 'add', '-q', '-b', branch, path);
    writeFileSync(join(path, 'a'), 'new');
    git('-C', path, 'commit', '-qam', 'change');
    const head = git('rev-parse', branch);
    for (const request of [true, false]) for (const without of [true, false]) {
      let seen = '';
      await assert.rejects(reviewedMerge(runGit, async q => {
        if (q.step !== 'candidate') return 'tracked';
        assert.equal(q.base, base);
        assert.equal(q.commit, head);
        assert.equal(q.withoutDocs, without);
        seen = git('show', `${q.tip}:a`);
        throw new Error('no receipt');
      }, { path, branch }, 'main', without, request), /no receipt/);
      assert.equal(seen, 'new');
      assert.equal(git('rev-parse', branch), head);
      assert.equal(git('rev-parse', 'main'), base);
      assert.equal(readFileSync(join(root, 'a'), 'utf8'), 'old');
      assert.equal(git('status', '--porcelain'), '');
    }
    let verified: string | undefined;
    await reviewedMerge(runGit, async q => {
      if (q.step === 'confirm') {
        assert.equal(git('rev-parse', 'main'), q.tip);
        return 'verified';
      }
      if (q.step !== 'candidate') return 'tracked';
      verified = q.tip;
      return 'verified';
    }, { path, branch }, 'main', false);
    assert.equal(git('rev-parse', 'main'), verified);
    assert.equal(readFileSync(join(root, 'a'), 'utf8'), 'new');
    assert.equal(git('status', '--porcelain'), '');
  } finally {
    rmSync(`${root}-feature`, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});
