import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { reviewedMerge } from '../pi-config/extensions/worktrees/reviewed-merge.ts';
import { runGit } from '../pi-config/extensions/worktrees/git.ts';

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
