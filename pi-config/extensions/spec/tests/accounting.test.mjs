import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { account, advisory, draftKeys, writerKey } from '../core/accounting.mjs';
import { captureBaseline, captureSnapshot } from '../core/capture.mjs';
import { writeSpec } from './spec-fixture.mjs';

async function fixture(t, layout) {
  const temp = mkdtempSync(join(tmpdir(), 'accounting-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const root = join(temp, 'project'), store = join(temp, 'store');
  mkdirSync(root);
  const records = {}, claims = {};
  for (const [name, requires] of [['p', ['§a/q']], ['q', []], ['r', ['§a/p']]]) {
    records[`§a/${name}`] = { kind: 'behavior', authority: 'accepted', requires, code: [name, 'shared'] };
    claims[`a/${name}.md`] = `# §a/${name}\n\nWords for ${name}.\n`;
    writeFileSync(join(root, name), name);
  }
  writeFileSync(join(root, 'shared'), 'shared');
  const spec = { layout, records, claims, meta: { boundary: { include: ['.'], exclude: [] } } };
  writeSpec(root, spec);
  const baseline = await captureBaseline({ root, store });
  const snapshot = () => captureSnapshot({ root, store, baseline });
  return { root, store, snapshot, spec };
}

for (const layout of [1, 2]) test(`layout ${layout}: only direct edits, with selective expiry and a frozen comparison`, async t => {
  const { root, store, snapshot } = await fixture(t, layout);
  const before = await snapshot();
  const path = join(root, '.sova/spec/claims/a/p.md');
  writeFileSync(path, '# §a/p\n\nChanged outside a draft.\n');
  const first = await snapshot();
  const compare = s => account({ store, snapshot: { ...s, old: before.files }, named: ['§a/r'], added: { '§a/r': ['p'] } });
  const scope = await compare(first);
  assert.deepEqual(scope.ids.map(i => i.id), ['§a/p']);
  assert.ok(scope.blockers.some(issue => issue.includes('§a/p') && issue.includes('verification note')));
  const p = scope.ids[0];
  assert.deepEqual(p.files, ['p', 'shared']);
  for (const other of ['r', 'q', 'missing.test.ts']) writeFileSync(join(root, other), 'unrelated');
  assert.equal((await compare(await snapshot())).ids[0].key, p.key);
  writeFileSync(join(root, 'shared'), 'another');
  assert.notEqual((await compare(await snapshot())).ids[0].key, p.key);
  assert.equal((await compare(first)).ids[0].key, p.key, 'frozen, not live');
  writeFileSync(path, '# §a/p\n\nWords for p.\n');
  const reverted = await snapshot();
  assert.deepEqual((await compare(reverted)).ids, []);
  assert.deepEqual((await compare(reverted)).blockers, []);
});

test('no history never introduces required work; advisory reads are separate', async t => {
  const { root, store } = await fixture(t, 2);
  const snapshot = await captureSnapshot({ root, store });
  assert.deepEqual((await account({ store, snapshot })).ids, []);
  const optional = advisory({ store, snapshot, ids: ['§a/q'] });
  assert.deepEqual(optional.map(i => i.id), ['§a/q']);
  assert.deepEqual(optional[0].files, ['q','shared']);
});

test('draft baseline contains only net changed records including removals', async t => {
  const { root, spec } = await fixture(t, 2);
  const dir = '.sova/spec/drafts/feature';
  writeSpec(root, { ...spec, spec: `${dir}/base` });
  delete spec.claims['a/r.md'];
  delete spec.records['§a/r'];
  spec.records['§a/p'].code = ['p'];
  writeSpec(root, { ...spec, spec: `${dir}/spec` });
  const keys = draftKeys(root).feature;
  assert.deepEqual(Object.keys(keys), ['§a/p','§a/r']);
  assert.equal(keys['§a/r'], writerKey('§a/r', null));
});

test('orphaned dotted drafts cannot hide behind an empty delivery selection', async t => {
  const { root, store, snapshot } = await fixture(t, 2);
  mkdirSync(join(root, '.sova/spec/drafts/My.Draft'), { recursive: true });
  await assert.rejects(account({ store, snapshot: await snapshot(), selected: [] }), /My\.Draft/);
});
