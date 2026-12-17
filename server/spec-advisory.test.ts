import { dropScratchAgentDir } from './testing/scratch-agent-dir';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, after } from 'node:test';
import { scratchRoot } from './test-scratch';
import { activateSpec, recoverSpec } from './spec-readiness';
import { locate } from './spec-proof';
import { advisoryStatus, scheduleAdvisory } from './spec-advisory';
import type { runReview } from './spec-independent-review';
import { captureBaseline, captureSnapshot, type Baseline } from '../pi-config/extensions/spec/core/capture.mjs';
import { advisory } from '../pi-config/extensions/spec/core/accounting.mjs';

const scratch = scratchRoot('spec-advisory-');
after(() => { rmSync(scratch, { recursive: true, force: true }); dropScratchAgentDir(); });
const fixtures = '../pi-config/extensions/spec/tests/spec-fixture.mjs';
const { writeSpec } = await import(fixtures) as { writeSpec(root: string, options: Record<string, unknown>): void };
const id = (i: number) => `§a/claim${String.fromCharCode(97 + i)}`;
function fixture(count: number) {
  const root = join(scratch, randomUUID());
  mkdirSync(join(root, 'src'), { recursive: true });
  const records: Record<string, unknown> = {}, claims: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    const path = `src/f${i}`;
    writeFileSync(join(root, path), 'return 1;\n');
    records[id(i)] = { kind: 'behavior', authority: 'accepted', requires: [], code: [path] };
    claims[`${id(i).slice(1)}.md`] = `# ${id(i)}\n\nReturns a number.\n`;
  }
  writeSpec(root, { layout: 2, meta: { boundary: { include: ['src'], exclude: [] } }, records, claims });
  return { root, sessionId: randomUUID(), late: true };
}
type Work = ReturnType<typeof fixture>;
async function prepare(work: Work, required: string[] = [], baseline?: Baseline, targetDeletes: string[] = []) {
  await activateSpec(work);
  const marker = locate(work).marker!;
  const store = join(scratch, randomUUID());
  mkdirSync(store);
  const snapshot = await captureSnapshot({ root: work.root, store, baseline });
  for (const path of targetDeletes) snapshot.deltas.push({ kind: 'target-change', path, before: snapshot.old[path]!, after: null });
  const scope = { ids: advisory({ store, snapshot, ids: required }), drafts: [], blockers: [] };
  const control = { signal: new AbortController().signal, remaining: 2, bytes: 30000, assignments: 10 };
  return (runner: typeof runReview) => scheduleAdvisory({ work, marker, store, snapshot, scope, control, runner });
}
function reviewer(seen: string[]): typeof runReview {
  return async batch => {
    seen.push(...batch.ids);
    return { session: randomUUID(), route: 'fixture', packet: 'a'.repeat(64), fallback: false,
      verdicts: batch.ids.map(id => ({ id, outcome: 'pass', depth: 'full', code: 'match', reason: 'Returns a number.', evidence: ['source'] })) };
  };
}

test('even without a baseline: ten additional IDs for the session, not ten more per retry, recovery or new checkout', async () => {
  const work = fixture(23);
  const first: string[] = [];
  await (await prepare(work, [id(0)]))(async b => { first.push(...b.ids); throw new Error('offline'); });
  assert.ok(first.length);
  const selected = advisoryStatus(work)!.rows.map(r => r.id);
  assert.equal(new Set(selected).size, 10);
  assert.ok(!selected.includes(id(0)));
  recoverSpec();
  const retry: string[] = [];
  await (await prepare(work, [id(0), selected[0]!]))(reviewer(retry));
  assert.deepEqual(retry.sort(), selected.slice(1).sort());
  const later: string[] = [];
  await (await prepare({ ...fixture(12), sessionId: work.sessionId }))(reviewer(later));
  assert.deepEqual(later, []);
  await (await prepare({ ...work, sessionId: randomUUID() }))(reviewer(later));
  assert.equal(later.length, 10);
  assert.ok(later.every(id => !selected.includes(id)));
});

test('local edits take precedence over unchecked promises, but target-only changes do not', async () => {
  const work = fixture(14);
  const store = join(scratch, randomUUID());
  mkdirSync(store);
  const baseline = await captureBaseline({ root: work.root, store });
  writeFileSync(join(work.root, 'src/f13'), 'return 3;\n');
  const seen: string[] = [];
  await (await prepare(work, [], baseline, ['src/f12', 'src/f13']))(reviewer(seen));
  assert.equal(seen.length, 10);
  assert.ok(seen.includes(id(13)));
  assert.ok(!seen.includes(id(12)));
});

test('other sessions skip in-flight checks, reuse exact results and recheck only changed implementation', async () => {
  const work = fixture(4);
  const sibling = () => ({ ...work, sessionId: randomUUID() });
  const first: string[] = [], other: string[] = [];
  const run = await prepare(work);
  const concurrent = await prepare(sibling());
  await run(async (batch, control) => {
    assert.equal(advisoryStatus(work)?.active, true);
    await concurrent(reviewer(other));
    return reviewer(first)(batch, control);
  });
  assert.equal(first.length, 4);
  assert.deepEqual(other, []);
  await (await prepare(sibling()))(reviewer(other));
  assert.deepEqual(other, []);
  writeFileSync(join(work.root, 'src/f3'), 'return 2;\n');
  await (await prepare(sibling()))(reviewer(other));
  assert.deepEqual(other, [id(3)]);
});
