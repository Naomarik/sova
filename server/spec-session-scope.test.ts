import { dropScratchAgentDir } from './testing/scratch-agent-dir';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { after, test } from 'node:test';
import type { Accounting } from '../pi-config/extensions/spec/core/accounting.mjs';
import { scratchRoot } from './test-scratch';
import { locate, publish, saveEntry, type Marker } from './spec-proof';
import { applySessionScope } from './spec-session-scope';
import { notifySpecWriter } from './spec-writer-followup';
import { rememberOwner } from './spec-writer-provenance';

const root = scratchRoot('spec-scope-');
after(() => { rmSync(root, { recursive: true, force: true }); dropScratchAgentDir(); });
const before = '§demo/preexisting', added = '§demo/new', edited = '§demo/edited';
function start(keys?: Record<string, string>) {
  const m: Marker = { ...locate({ root }), epoch: randomUUID(), sessionId: randomUUID(),
    status: { state: 'requested', ready: false, required: true, rows: [], issues: [], batches: 0, completed: 0 } };
  publish(m, 'activate');
  if (keys) {
    m.sessionBaseline = saveEntry({ feature: keys });
    publish(m, 'baseline');
  }
  return m;
}
function work(): Accounting {
  const keys = { [before]: 'old', [added]: 'new', [edited]: 'changed' };
  return { ids: Object.entries(keys).map(([id, key]) => ({ id, key, comparisonKey: key, changed: true, before: null, after: null, target: null, reasons: [], files: [] })),
    drafts: [{ name: 'feature', selected: true, reason: 'pending', pin: 'x', ids: Object.keys(keys), keys,
      blockers: { [added]: ['Missing note'], [before]: ['Other stale note'] } }], blockers: ['Missing note', 'Other stale note'] };
}

test('session and linked worker versions, not a shared draft, are the unit of attribution', async () => {
  const a = start({ [before]: 'old', [edited]: 'old words' });
  const single = work();
  await applySessionScope(a, single);
  assert.deepEqual(single.ids.map(i => i.id), [added, edited]);
  assert.deepEqual(single.blockers, ['Missing note']);
  const b = start({ [before]: 'old' });
  rememberOwner(root, 'feature', 'new', { epoch: a.epoch, actor: 'child' });
  rememberOwner(root, 'feature', 'changed', { epoch: b.epoch, actor: 'parent' });
  const first = work(), second = work();
  await applySessionScope(locate({ root, sessionId: a.sessionId }).marker!, first);
  await applySessionScope(b, second);
  assert.deepEqual(first.ids.map(i => i.id), [added]);
  assert.deepEqual(second.ids.map(i => i.id), [edited]);
  assert.deepEqual(second.blockers, []);
  const unfiltered = work();
  await applySessionScope({ ...a, delivery: true }, unfiltered);
  assert.deepEqual(unfiltered, work());
});

test('late activation requires exact surviving versions, never substitutes a project sweep', async () => {
  const late = start();
  const scope = work();
  scope.drafts[0]!.keys = { [before]: 'x', [added]: 'y', [edited]: 'z' };
  rememberOwner(root, 'other', 'x', { epoch: late.epoch, actor: 'worker' });
  rememberOwner(root, 'feature', 'y', { epoch: late.epoch, actor: 'worker' });
  await applySessionScope(late, scope);
  assert.deepEqual(scope.ids.map(i => i.id), [added]);
  assert.match(scope.blockers.join(' '), /coverage unknown/);
});

test('writer gets one batch for missing notes and routine corrections per version, never a delivery duplicate', async () => {
  const owner = start();
  const sent: string[] = [];
  const scope = work();
  const send = async (actor: string, prompt: string) => { assert.equal(actor, owner.sessionId); sent.push(prompt); };
  const fixes = [{ id: edited, reason: 'Routine correction' }];
  await Promise.all([1, 2].map(() => notifySpecWriter(owner, scope, fixes, send)));
  await notifySpecWriter(owner, scope, fixes, send);
  assert.equal(sent.length, 1);
  assert.ok(sent[0]!.includes(added) && sent[0]!.includes('Routine correction'));
  scope.ids[0]!.key = 'another version';
  await notifySpecWriter({ ...owner, delivery: true }, scope, fixes, send);
  assert.equal(sent.length, 1);
  await notifySpecWriter(owner, scope, fixes, send);
  assert.equal(sent.length, 2);
});
