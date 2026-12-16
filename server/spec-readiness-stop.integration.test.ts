import { dropScratchAgentDir } from './testing/scratch-agent-dir';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { scratchRoot } from './test-scratch';
import { activateSpec, cancelSpecSession, checkSpec, ensureSpec } from './spec-readiness';
import type { runReview } from './spec-independent-review';

const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  dropScratchAgentDir();
});
const fixtures = '../pi-config/extensions/spec/tests/spec-fixture.mjs';
const { writeSpec } = await import(fixtures);
const cli = fileURLToPath(new URL('../pi-config/extensions/spec/core/sova-spec-draft.mjs', import.meta.url));
const total = 257; // 32 assignments of eight promises, plus one.
async function work(count = total) {
  const root = scratchRoot('spec-stop-');
  roots.push(root);
  const records: Record<string, unknown> = {}, claims: Record<string, string> = {};
  const ids = Array.from({ length: count }, (_, i) => `§a/item-${String.fromCharCode(97 + Math.floor(i / 26), 97 + i % 26)}`);
  writeFileSync(join(root, 'value'), 'return 1;');
  for (const id of ids) {
    records[id] = { kind: 'behavior', authority: 'accepted', requires: [], code: ['value'] };
    claims[`${id.slice(1)}.md`] = `# ${id}\n\nReturns a number.\n`;
  }
  writeSpec(root, { layout: 2, records, claims });
  const request = { root, sessionId: randomUUID(), required: true };
  await activateSpec(request);
  const draft = (...args: string[]) => execFileSync(process.execPath, [cli, ...args, '--write', '--json', '--root', root], { cwd: root, maxBuffer: 8 * 1024 * 1024 });
  draft('new', 'change');
  for (const id of ids) writeFileSync(join(root, `.sova/spec/drafts/change/spec/claims/${id.slice(1)}.md`), `# ${id}\n\nReturns one.\n`);
  draft('evidence', 'change', ...ids.flatMap(id => ['--id', id]), '--by', 'writer', '--verification', 'Checked the return value', '--note');
  return request;
}
const respond: typeof runReview = async batch => ({
  session: randomUUID(), packet: 'a'.repeat(64), route: 'fixture', fallback: false, dispositions: [],
  verdicts: batch.ids.map(id => ({ id, depth: 'full', outcome: 'pass', code: 'matches', reason: 'Returns the correct value.', evidence: ['value:1'] })),
});

test('Stop revokes pending submissions and prevents scheduling or issuing a receipt', async () => {
  const request = await work(1);
  let calls = 0;
  const result = await ensureSpec(request, async (batch, control) => {
    calls++;
    assert.equal(cancelSpecSession(request.sessionId), true);
    assert.ok(control?.signal.aborted);
    return respond(batch);
  });
  assert.equal(calls, 1);
  assert.equal(result.ready, false);
  assert.equal(result.completed, 0);
  assert.match(result.reason!, /stopped/);
  assert.equal((await checkSpec(request)).ready, false);
});

test('spending checkpoint holds automatic repeats and a retry only submits missing promises', async () => {
  const request = await work();
  const seen: string[] = [];
  const run: typeof runReview = async batch => { seen.push(...batch.ids); return respond(batch); };
  const first = await ensureSpec(request, run);
  assert.equal(first.ready, false, JSON.stringify(first));
  assert.match(first.reason!, /spending limit/);
  assert.equal(first.completed, 32);
  const count = seen.length;
  assert.equal((await ensureSpec({ ...request, automatic: true }, run)).ready, false);
  assert.equal(seen.length, count);
  const next = await ensureSpec(request, run);
  assert.equal(next.ready, true, JSON.stringify(next));
  assert.equal(seen.length, total);
  assert.equal(new Set(seen).size, total);
});
