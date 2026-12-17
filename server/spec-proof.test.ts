import { dropScratchAgentDir, scratchAgentDir } from './testing/scratch-agent-dir';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { digest, policy, verifyReceipt } from '../pi-config/extensions/spec/core/readiness-receipt.mjs';
import { proofDir, publish, readIndex, retireMarkers, type Marker, writerFields, trackSpecHint, visibleSpecHint, expireSpecHint } from './spec-proof';
import { activateSpec, checkSpec, specStatus } from './spec-readiness';

after(dropScratchAgentDir);
const project = digest('project');
const generation = digest('candidate');
const item = { id: 'one', key: digest('text'), full: true };
const scope = { policy, enumerated: true, epoch: 'start', project, generation, snapshot: digest('snapshot'),
  notes: digest('notes'), decisions: digest('decisions'), blockers: [], ids: [item] };
const stamp = { policy, role: 'independent', project, generation, route: 'reviewer', session: 'fresh', job: 'job',
  packet: digest('packet'), reason: 'Matches the implementation', evidence: ['src:1'] };
const proof = { ...stamp, ...item, outcome: 'pass', depth: 'full', code: 'matches' };

test('receipt requires independent coverage of the exact selection', () => {
  assert.match(verifyReceipt(scope, [proof]), /^[a-f0-9]{64}$/);
  const reject = (p: unknown[], s: unknown = scope) =>
    assert.throws(() => verifyReceipt(s, p), /incomplete/);
  reject([]);
  reject([proof, proof]);
  reject([proof], { ...scope, ids: [] });
  for (const change of [{ role: 'author' }, { role: 'operator' }, { session: '' }, { project: digest('other') },
    { key: digest('old') }, { depth: 'focused', prior: digest('old') }, { outcome: 'decision' }, { evidence: [] }]) reject([{ ...proof, ...change }]);
  for (const change of [{ blockers: ['fix'] }, { policy: 'old' }, { enumerated: false }, { notes: null }]) reject([proof], { ...scope, ...change });
});

test('only matching host writer provenance supplies the route, role and time', () => {
  const at = '2026-12-16T00:00:00.000Z';
  const writers = new Map([['verified', { route: 'actual-model', actor: 'worker', at }],
    ['incomplete', { route: 'today-profile', actor: 'worker', at: '' }]]);
  assert.deepEqual(writerFields(writers, 'verified'), { writer: 'actual-model', writerActor: 'worker', writerAt: at });
  assert.deepEqual(writerFields(writers, 'historical'), { writer: 'Unknown' });
  assert.deepEqual(writerFields(writers, 'incomplete'), { writer: 'Unknown' });
});

test('an empty complete comparison is different from an unavailable comparison', () => {
  const empty = { ...scope, ids: [] };
  assert.ok(verifyReceipt(empty, []));
  assert.throws(() => verifyReceipt({ ...empty, enumerated: undefined }, []));
});

test('focused proof needs a trusted prior and explicit eligibility', () => {
  const focused = { ...scope, ids: [{ ...item, full: false }] };
  const result = { ...proof, depth: 'focused', code: 'unaffected' };
  assert.throws(() => verifyReceipt(focused, [result]));
  assert.ok(verifyReceipt(focused, [{ ...result, prior: digest('prior') }]));
});

test('an external edit invalidates a checked snapshot hint without starting another job', async () => {
  const root = join(scratchAgentDir, 'work');
  const file = join(root, 'src', 'main');
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(file, 'before');
  trackSpecHint(root, root, ['src/main']);
  try {
    assert.ok(visibleSpecHint(root));
    writeFileSync(file, 'change');
    for (let n = 0; n < 100 && visibleSpecHint(root); n++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(visibleSpecHint(root), false);
    assert.equal(readIndex().active.length, 0);
  } finally { expireSpecHint(root); }
});

test('only passive status can ignore a missing or switched checkout with no Spec obligation', async () => {
  const root = join(scratchAgentDir, 'topic');
  const work = { root, branch: 'topic', sessionId: 'owner' };
  const head = join(root, '.git', 'HEAD');
  mkdirSync(join(root, '.git'), { recursive: true });
  writeFileSync(head, 'ref: refs/heads/topic\n');
  const saved = await activateSpec({ ...work, late: true });
  assert.ok(saved.epoch);
  try {
    for (const change of ['switch', 'delete']) {
      if (change === 'switch') writeFileSync(head, 'ref: refs/heads/other\n');
      else rmSync(root, { recursive: true });
      assert.match(specStatus(work).reason ?? '', /work moved/i);
      const bare = { ...work, root: join(scratchAgentDir, change), sessionId: 'another' };
      if (change === 'switch') {
        mkdirSync(join(bare.root, '.git'), { recursive: true });
        writeFileSync(join(bare.root, '.git', 'HEAD'), 'ref: refs/heads/other\n');
      }
      assert.equal(specStatus(bare).state, 'none', change);
      assert.equal(specStatus({ ...bare, required: true }).ready, false);
      const delivery = { ...bare, candidate: { root: bare.root, base: 'base', source: 'source', head: 'tip', drafts: [] } };
      assert.equal(specStatus(delivery).ready, false);
      assert.equal((await checkSpec(delivery)).ready, false);
      if (change === 'switch') {
        mkdirSync(join(bare.root, '.sova', 'spec', 'drafts', 'pending'), { recursive: true });
        assert.equal(specStatus(bare).ready, false);
      }
    }
  } finally { retireMarkers(readIndex().active.filter(m => m.epoch === saved.epoch), 'discard', 'topic'); }
});

test('a missing or changed proof index is never interpreted as an untracked checkout', () => {
  const marker: Marker = { epoch: 'epoch', root: 'root', project, checkout: 'inode',
    status: { ready: false, required: true, state: 'blocked', rows: [], issues: [], batches: 0, completed: 0 } };
  publish(marker, 'activate');
  assert.equal(readIndex().active[0]?.epoch, marker.epoch);
  assert.throws(() => publish({ ...marker, epoch: 'other' }, 'ready'), /changed/);
  const file = join(proofDir(), 'index.json');
  writeFileSync(file, JSON.stringify({ version: 1, active: [] }));
  const absent = { root: join(scratchAgentDir, 'absent'), branch: 'topic' };
  assert.throws(readIndex, /Restore local/);
  assert.match(specStatus(absent).reason ?? '', /Restore local/);
  rmSync(file);
  assert.throws(readIndex, /Restore local/);
  assert.match(specStatus(absent).reason ?? '', /Restore local/);
});
