// Exercise the real draft CLI, frozen checkout and persistent gate. The only fake is
// the independent reviewer; no model credentials, server or project definition.
import { dropScratchAgentDir } from './testing/scratch-agent-dir';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { scratchRoot } from './test-scratch';
import { deliveryWork } from './merge-queue/spec-gate';
import { makeKit, sh } from './merge-queue/testing/queue-kit';
import { activateSpec, checkSpec, ensureSpec, recoverSpec, specStatus, type SpecStatus } from './spec-readiness';
import type { SessionSummary } from '../shared/protocol';
import { worktreeGate } from './spec-worktree-gate';
import { landedReceiptOf } from './spec-drafts-state';
import type { runReview } from './spec-independent-review';

const scratch = scratchRoot('spec-signoff-');
after(() => { rmSync(scratch, { recursive: true, force: true }); dropScratchAgentDir(); });
const core = fileURLToPath(new URL('../pi-config/extensions/spec/core/', import.meta.url));
const fixtures = '../pi-config/extensions/spec/tests/spec-fixture.mjs';
const { writeSpec } = await import(fixtures) as { writeSpec(root: string, options: Record<string, unknown>): void };
const consumer = '§a/display', owner = '§a/value', unrelated = '§a/other';
function write(root: string, path: string, value: string) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), value);
}
function git(root: string, ...args: string[]) {
  return execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.org', ...args], { cwd: root, encoding: 'utf8' }).trim();
}
function commit(root: string) {
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'fixture');
  return git(root, 'rev-parse', 'HEAD');
}
function fixture(repo = true) {
  const root = join(scratch, randomUUID());
  const records: Record<string, unknown> = {}, claims: Record<string, string> = {};
  for (const id of [consumer, owner, unrelated]) {
    const path = `src/${id.split('/')[1]}`;
    write(root, path, 'return 1;\n');
    records[id] = { kind: 'behavior', authority: 'accepted', requires: id === consumer ? [owner] : [], code: [path] };
    claims[`${id.slice(1)}.md`] = `# ${id}\n\n${path} provides a number.\n`;
  }
  writeSpec(root, { layout: 2, meta: { boundary: { include: ['src'], exclude: [] } }, records, claims });
  write(root, '.sova/spec/.gitignore', '/drafts/\n');
  if (repo) { git(root, 'init', '-q', '-b', 'main'); commit(root); }
  return { root, project: root, sessionId: randomUUID() };
}
function draft(root: string, ...args: string[]) {
  execFileSync(process.execPath, [join(core, 'sova-spec-draft.mjs'), ...args, '--write', '--root', root, '--json'], { cwd: root });
}
function note(root: string, id = owner, name = 'edit') {
  draft(root, 'evidence', name, '--id', id, '--by', 'chat', '--verification', 'Checked that the result is positive', '--note');
}
function edit(root: string, id = owner, name = 'edit') {
  draft(root, 'new', name);
  write(root, `.sova/spec/drafts/${name}/spec/claims/${id.slice(1)}.md`, `# ${id}\n\nThe value is positive.\n`);
  note(root, id, name);
}
function reviewer() {
  const seen: string[] = [];
  const run: typeof runReview = async batch => {
    seen.push(...batch.ids);
    assert.ok(!('paths' in batch));
    return { session: randomUUID(), route: 'fixture/reviewer', fallback: false, packet: 'a'.repeat(64),
      verdicts: batch.ids.map(id => ({ id, depth: 'full', outcome: 'pass', code: 'matches', reason: 'The function returns a number.', evidence: ['src/value:1'] })) };
  };
  return { run, seen };
}
function ready(status: SpecStatus, ids: string[]) {
  assert.equal(status.required, true);
  assert.equal(status.ready, true, JSON.stringify(status));
  assert.deepEqual(status.rows.filter(r => r.passed).map(r => r.id).sort(), ids);
}

test('removing an old queue entry cannot abort a review in a recreated checkout of the same branch', async () => {
  let approval: AbortSignal | undefined;
  const k = makeKit({ deps: { specGate: async work => {
    approval = work.signal;
    return { required: true, ready: false, rows: [], reason: 'waiting' };
  } } });
  try {
    const branch = 'reused';
    const { path: root } = k.repo.branch(branch, { 'a.txt': 'approved' });
    const session = randomUUID();
    assert.ok((await activateSpec({ root, sessionId: session })).epoch);
    const q = await k.q();
    const { entry } = await q.add({ branch, session, by: 'land-button' });
    assert.equal(q.entry(entry.id)?.specRequired, true);
    assert.equal(entry.worktree, root);
    assert.equal(approval?.aborted, false);
    sh(k.repo.root, 'worktree', 'remove', root);
    sh(k.repo.root, 'worktree', 'add', root, branch);
    const source = fixture(false);
    cpSync(source.root, root, { recursive: true });
    commit(root);
    const work = { root, sessionId: randomUUID() };
    assert.ok((await activateSpec(work)).epoch);
    edit(root);
    const { run } = reviewer();
    let aborted: boolean | undefined;
    const status = await ensureSpec(work, async (batch, control) => {
      // Keep the replacement review pending until the old removal completes.
      await q.cancel(entry.id);
      aborted = control?.signal.aborted;
      return run(batch, control);
    });
    assert.equal(q.entry(entry.id)?.state, 'cancelled', status.reason);
    assert.equal(approval?.aborted, true, 'the cancelled approval still stops its own review');
    assert.equal(aborted, false, 'old removal must not abort the replacement review');
    ready(status, [owner]);
  } finally { await k.done(); }
});

for (const finding of [false, true]) {
  test(finding ? 'returning to A cannot resurrect a pass revoked by a finding on B' : 'returning to A after passing B reuses A without another call', async () => {
    const work = fixture(), { root } = work;
    await activateSpec(work);
    edit(root);
    const a = await ensureSpec(work, reviewer().run);
    ready(a, [owner]);
    const set = (n: number) => { write(root, 'src/value', `return ${n};\n`); note(root); };
    set(3);
    const second = reviewer();
    const b = await ensureSpec(work, async batch => {
      const reply = await second.run(batch);
      if (finding) for (const verdict of reply.verdicts) {
        verdict.outcome = 'fix'; verdict.code = 'mismatch'; verdict.reason = 'The documented behavior needs correction.';
      }
      return reply;
    });
    assert.deepEqual(second.seen, [owner]);
    assert.equal(b.ready, !finding);
    assert.notEqual(b.rows[0]?.key, a.rows[0]!.key);
    set(1);
    const third = reviewer();
    const again = await ensureSpec(work, third.run);
    ready(again, [owner]);
    assert.equal(again.rows[0]!.key, a.rows[0]!.key);
    assert.deepEqual(third.seen, finding ? [owner] : []);
  });
}

test('missing history never expands to a full project comparison; unattributed changes stay unknown', async () => {
  const work = fixture(false), model = reviewer();
  assert.equal(specStatus(work).required, false);
  edit(work.root);
  const status = await ensureSpec({ ...work, required: true, late: true }, model.run);
  assert.equal(status.ready, false);
  assert.match(status.issues.join(' '), /unknown/i);
  assert.deepEqual(model.seen, []);
});

test('no Git: a code-only edit after restart requires no unchanged owner or consumer', async () => {
  const work = fixture(false), model = reviewer();
  await activateSpec(work);
  write(work.root, 'src/value', 'return 2;\n');
  recoverSpec();
  ready(await ensureSpec(work, model.run), []);
  assert.deepEqual(model.seen, []);
});

test('the changed implementation reopens only its direct change, even with unchanged mtime', async () => {
  const work = fixture(), { root } = work;
  await activateSpec(work);
  edit(root);
  edit(root, unrelated, 'second');
  const model = reviewer();
  const first = await ensureSpec(work, model.run);
  ready(first, [unrelated, owner]);
  assert.deepEqual(model.seen.sort(), [unrelated, owner]);
  const file = join(root, 'src/value'), stamp = statSync(file);
  write(root, 'src/value', 'return 3;\n');
  utimesSync(file, stamp.atime, stamp.mtime);
  const stale = await checkSpec(work);
  assert.equal(stale.ready, false);
  assert.equal(stale.rows.find(r => r.id === unrelated)?.passed, true);
  assert.equal(stale.rows.find(r => r.id === owner)?.verification?.some(v => !v.current), true);
  note(root);
  const retry = reviewer();
  const second = await ensureSpec(work, retry.run);
  ready(second, [unrelated, owner]);
  assert.deepEqual(retry.seen, [owner]);
  for (const row of second.rows) assert.equal(first.rows.find(r => r.id === row.id)?.key === row.key, row.id === unrelated);
});

test('a sibling checkout may reuse matching verdicts, never another session’s receipt', async () => {
  const work = fixture(), { root } = work;
  const sibling = { root: join(scratch, randomUUID()), project: root, sessionId: randomUUID() };
  git(root, 'worktree', 'add', '-qb', 'peer', sibling.root);
  for (const checkout of [work, sibling]) { await activateSpec(checkout); edit(checkout.root); }
  const first = await ensureSpec(work, reviewer().run);
  ready(first, [owner]);
  const model = reviewer();
  const second = await ensureSpec(sibling, model.run);
  ready(second, [owner]);
  assert.notEqual(first.epoch, second.epoch);
  assert.deepEqual(model.seen, []);
});

test('a partial submission or a mutation during review cannot certify the checkout', async () => {
  for (const race of [false, true]) {
    const work = fixture(false), model = reviewer();
    await activateSpec(work);
    edit(work.root);
    const result = await ensureSpec(work, async batch => {
      const response = await model.run(batch);
      if (race) write(work.root, 'src/value', 'return 9;\n');
      else response.verdicts.length = 0;
      return response;
    });
    assert.deepEqual(model.seen, [owner]);
    assert.equal(result.ready, false);
    recoverSpec();
    assert.equal((await checkSpec(work)).ready, false);
  }
});

test('a mixed draft retains the proposal and sign-off excludes it', async () => {
  const work = fixture(), { root } = work;
  await activateSpec(work);
  edit(root);
  const dir = '.sova/spec/drafts/edit/spec/claims/a';
  const proposal = '§a/proposed';
  write(root, `${dir}/proposed.json`, JSON.stringify({ [proposal]: { kind: 'behavior', authority: 'candidate', requires: [], code: ['src/value'] } }));
  write(root, `${dir}/proposed.md`, `# ${proposal}\n\nOne day it might return a fraction.\n`);
  const before = readFileSync(join(root, '.sova/spec/claims/a/value.md'));
  const model = reviewer();
  const result = await ensureSpec(work, model.run);
  ready(result, [owner]);
  assert.deepEqual(result.proposals, [proposal]);
  assert.deepEqual(model.seen, [owner]);
  assert.deepEqual(readFileSync(join(root, '.sova/spec/claims/a/value.md')), before);
});

test('the unserved host records a landed draft only after confirming its proved official tip', async () => {
  const { root: cwd, sessionId } = fixture();
  const root = join(scratch, randomUUID()), branch = 'topic', target = 'main';
  git(cwd, 'worktree', 'add', '-qb', branch, root);
  const chat = { cwd, id: sessionId, path: join(scratch, `${sessionId}.jsonl`) } as SessionSummary;
  writeFileSync(chat.path, '');
  const work = { root, project: cwd, branch, target, sessionId };
  await activateSpec(work);
  const base = git(cwd, 'rev-parse', 'HEAD');
  write(root, 'src/value', 'return 2;\n');
  const head = commit(root);
  edit(root);
  const dir = join(root, '.sova/spec/drafts/edit');
  const candidate = { root, head, base, source: head, drafts: ['edit'], withoutSpecs: false };
  ready(await ensureSpec({ ...work, candidate }, reviewer().run), [owner]);
  const pins = { path: root, branch, target, commit: head, base, withoutDocs: false };
  assert.equal(await worktreeGate(chat, { ...pins, step: 'merge' }), 'tracked');
  const staging = join(scratch, randomUUID());
  git(root, 'worktree', 'add', '-q', '--detach', staging, head);
  cpSync(dir, join(staging, '.sova/spec/drafts/edit'), { recursive: true });
  draft(staging, 'land', '--commit', head, '--draft', 'edit', '--by', 'chat', '--verification', 'Checked that the result is positive');
  const tip = commit(staging);
  assert.equal(await worktreeGate(chat, { ...pins, step: 'candidate', tip }), 'verified');
  const confirm = { ...pins, step: 'confirm', tip };
  await assert.rejects(worktreeGate(chat, confirm), /target moved/);
  assert.equal(landedReceiptOf(dir), null);
  git(cwd, 'merge', '-q', '--ff-only', tip);
  assert.equal(await worktreeGate(chat, confirm), 'verified');
  assert.equal(landedReceiptOf(dir)?.commit, tip);
  assert.equal(landedReceiptOf(dir)?.target, target);
});

test('delivery reconciles the selected set independently of a late observer, including both skips', async () => {
  const work = fixture(), { root } = work;
  const base = git(root, 'rev-parse', 'HEAD');
  git(root, 'switch', '-qc', 'topic');
  write(root, 'src/value', 'return 2;\n');
  const head = commit(root);
  edit(root);
  await activateSpec(work);
  const model = reviewer();
  ready(await ensureSpec(work, model.run), []);
  for (const withoutSpecs of [true, false]) {
    const approval = { by: 'land-button' as const, at: new Date().toISOString(), commit: head,
      ...(withoutSpecs ? { withoutSpecs: true as const } : {}), withoutReview: true as const,
      drafts: { names: ['edit'], hash: 'fixture' } };
    const request = { branch: 'topic', session: work.sessionId, commit: head, worktree: root, approval };
    const gate = deliveryWork(root, 'main', request, base);
    ready(await ensureSpec(gate, model.run), withoutSpecs ? [] : [owner]);
    const final = await checkSpec(deliveryWork(root, 'main', request, base, head));
    assert.equal(final.ready, withoutSpecs, 'an included change must be made official, not just reviewed in a draft');
  }
  assert.deepEqual(model.seen, [owner]);
  ready(await checkSpec(work), []);
});
