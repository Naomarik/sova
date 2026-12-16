import { strict as assert } from 'node:assert';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { packets, instructions, validateReply, type PlanInput, type Packet } from '../pi-config/extensions/spec/core/review-packet.mjs';
import type { LlmRuntime } from './decide-llm';
import { askReviewer } from './spec-review-model';
import { planReview, reviewLimits, runReview } from './spec-independent-review';

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, {recursive: true, force: true}); });
function fixture(): PlanInput {
  const store = mkdtempSync(join(tmpdir(), 'review-'));
  dirs.push(store);
  function inventory(value: string) {
    const hash = createHash('sha256').update(value).digest('hex');
    writeFileSync(join(store, hash), value);
    return { a: {hash, mode: 0o100644, size: Buffer.byteLength(value)} };
  }
  const files = inventory('current\nvalue\n');
  const old = inventory('initial\nvalue\n');
  const text = { text: 'returns value', record: { code: ['a'] } };
  const q = { id: 'q', before: text, after: text, target: text };
  return {
    job: 'job', epoch: 'epoch', generation: 'generation', store, ids: ['p'], paths: [], full: [], answers: [],
    snapshot: { root: 'not-a-directory', digest: 'snapshot', head: null, target: null, base: null, files, index: {}, drafts: [], git: false,
      hasOrigin: true, old, targetFiles: old, bytesHashed: 0, deltas: [{ path: 'a', kind: 'edit', before: old.a, after: files.a }] },
    scope: { ids: [{ ...q, id: 'p', changed: false, reasons: [], files: ['a'], comparisonKey: 'key', key: 'key' }], drafts: [], blockers: [] },
    prior: { p: { files: inventory('last checked\nvalue\n'), reason: 'previous result', evidence: ['a'] } },
  };
}
function reply(packet: Packet) {
  const { promises } = JSON.parse(packet.json);
  const reason = 'a:2 still returns value';
  return {
    verdicts: promises.map(({ id, depth, evidence }: {id: string; depth: string; evidence: string[]}) =>
      ({ id, depth, evidence, outcome: 'pass', code: depth === 'full' ? 'matches' : 'unaffected', reason })),
    dispositions: [],
  };
}

test('focused means since the trusted version, never the work baseline; no dependencies and fall back to full', () => {
  const input = fixture();
  const row = () => JSON.parse(packets(input)[0]!.json).promises[0];
  assert.equal(row().depth, 'focused');
  assert.equal(row().dependencies, undefined);
  assert.deepEqual(row().fragments[0].hunk, {line: 1, before: 'last checked\nvalue\n', after: 'current\nvalue\n'});
  input.full = ['p'];
  assert.equal(row().depth, 'full');
  input.full = [];
  rmSync(join(input.store, input.prior!.p!.files.a!.hash));
  assert.equal(row().depth, 'full');
  delete input.prior;
  assert.equal(row().depth, 'full');
  writeFileSync(join(input.store, input.snapshot.files.a!.hash), 'altered\nvalue\n');
  assert.throws(row, /Damaged/);
});

test('historical bytes discarded by policy permit only the surviving current file, never an unverified deletion', () => {
  const input = fixture();
  input.full = ['p'];
  const old = input.snapshot.old.a!;
  Object.assign(old, { unavailable: true });
  rmSync(join(input.store, old.hash));
  const body = JSON.parse(packets(input)[0]!.json);
  assert.equal(body.promises[0].fragments[0].before, undefined);
  assert.equal(body.texts[input.snapshot.files.a!.hash], 'current\nvalue\n');
  delete input.snapshot.files.a;
  assert.throws(() => packets(input), /trusted copy/);
});

test('evidence binds every assigned fragment; reject partial, duplicate, forged and downgraded passes', () => {
  const input = fixture(), packet = packets(input)[0]!;
  const good = reply(packet);
  assert.deepEqual(validateReply(packet, good), good);
  const v = good.verdicts[0]!;
  for (const bad of [
    { verdicts: [] }, { verdicts: [v, v] }, { dispositions: [{}] }, { by: 'reviewer' }, { session: 'writer' }, { fallback: false },
    { verdicts: [{...v, evidence: v.evidence.slice(0, -1)}] }, { verdicts: [{...v, code: 'screened'}] },
    { verdicts: [{...v, id: 'other'}] }, { verdicts: [{ ...v, outcome: 'expand', code: 'context', addIds: ['other'] }] },
  ]) assert.throws(() => validateReply(packet, {...good, ...bad}), /assignment/);
  assert.throws(() => validateReply({...packet, json: packet.json.replace('current','cut')}, good));
  input.scope.ids[0]!.changed = true;
  const full = packets(input)[0]!;
  const downgraded = reply(full);
  assert.equal(downgraded.verdicts[0]!.depth, 'full');
  downgraded.verdicts[0]!.depth = 'focused';
  assert.throws(() => validateReply(full, downgraded));
});

test('split by actual bytes without clipping; do not accept a serialized or invented batch capability', async () => {
  const input = fixture();
  input.scope.ids[0]!.after!.text = 'x'.repeat(70_000);
  const batches = planReview(input);
  assert.equal(batches.length, 1);
  await assert.rejects(runReview(structuredClone(batches[0]!)), /expired/);
  input.scope.ids[0]!.after!.text = 'x'.repeat(400_000);
  assert.throws(() => planReview(input), /budget/);
});

test('multipart review shares every source window and cannot pass on a partial or negative answer', async () => {
  const input = fixture();
  input.full = ['p'];
  input.project = randomUUID();
  const item = input.scope.ids[0]!;
  item.changed = true;
  const source = 'line of code\r\n'.repeat(40_000);
  const hash = createHash('sha256').update(source).digest('hex');
  writeFileSync(join(input.store, hash), source);
  input.snapshot.files.b = { hash, size: Buffer.byteLength(source), mode: 0o100644 };
  item.files.push('b');
  input.ids.push('r');
  input.scope.ids.push({ ...item, id: 'r', files: ['b'] });
  const parts = packets(input);
  const claims = parts.map(p => JSON.parse(p.json).promises[0]);
  assert.ok(parts.every(p => Buffer.byteLength(p.json) <= 384 * 1024));
  assert.equal(parts.map(p => JSON.parse(p.json).texts[hash]).filter(x => x !== undefined).join('\n'), source);
  const [batch] = planReview(input);
  assert.equal(batch!.calls, parts.length);
  const seen = new Set<string>();
  async function call(packet: Packet) {
    assert.ok(!seen.has(packet.digest));
    seen.add(packet.digest);
    const payload = validateReply(packet, reply(packet));
    if (packet.part!.index === 2) Object.assign(payload.verdicts[0]!, { outcome: 'fix', code: 'mismatch' });
    return { session: randomUUID(), route: 'fixture', packet: packet.digest, fallback: false, ...payload };
  }
  const signal = new AbortController().signal;
  await assert.rejects(runReview(batch!, { signal, remaining: 1 }, call), /limit/);
  input.job = input.generation = randomUUID();
  const next = planReview(input)[0]!;
  assert.equal(next.calls, parts.length - 1);
  const result = await runReview(next, undefined, call);
  assert.deepEqual(result.verdicts.map(v => v.outcome), ['fix', 'pass']);
  assert.deepEqual(result.verdicts[0]!.evidence, claims.flatMap(c => c.evidence));
  assert.deepEqual(await runReview(planReview(input)[0]!, { signal, remaining: 0 }, call), result);
  assert.equal(seen.size, parts.length);
  item.after!.text += ' changed';
  assert.equal(planReview(input)[0]!.calls, parts.length);
});

test('a comparison larger than the real spending window resumes without repeating calls, even concurrently', async () => {
  const input = fixture();
  input.project = randomUUID();
  input.full = input.ids;
  const source = ('x'.repeat(4095) + '\n').repeat(reviewLimits.bytes / 4096 + 1);
  const hash = createHash('sha256').update(source).digest('hex');
  writeFileSync(join(input.store, hash), source);
  input.snapshot.files.a = { hash, size: source.length, mode: 0o100644 };
  const signal = new AbortController().signal;
  const [batch] = planReview(input);
  const costs = { signal, ...reviewLimits };
  assert.ok(batch!.bytes! > costs.bytes);
  const seen = new Set<string>();
  async function call(packet: Packet) {
    assert.ok(!seen.has(packet.digest));
    seen.add(packet.digest);
    return { session: randomUUID(), route: 'fixture', packet: packet.digest, fallback: false, ...validateReply(packet, reply(packet)) };
  }
  await assert.rejects(runReview(batch!, costs, call), /limit/);
  assert.ok(seen.size > 0 && seen.size < batch!.calls!);
  assert.equal(costs.remaining, reviewLimits.remaining - seen.size);
  assert.ok(costs.bytes >= 0);
  const retry = () => runReview(planReview(input)[0]!, { signal, ...reviewLimits }, call);
  const [first, second] = await Promise.all([retry(), retry()]);
  assert.deepEqual(first, second);
  assert.equal(first.verdicts[0]!.outcome, 'pass');
  assert.equal(seen.size, batch!.calls);
  assert.equal(planReview(input)[0]!.calls, 0);
});

test('binary comparisons are explicit, lossless and full; a corrupted pin is not a fallback', () => {
  const input = fixture();
  const bytes = Buffer.from([0xff, 0x01, 0]);
  const hash = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(join(input.store, hash), bytes);
  input.snapshot.files.a = { hash, size: bytes.length, mode: 0o100644 };
  const packet = JSON.parse(packets(input)[0]!.json);
  assert.equal(packet.promises[0].depth, 'full');
  assert.deepEqual(packet.binary, [hash]);
  assert.deepEqual(Buffer.from(packet.texts[hash], 'base64'), bytes);
  writeFileSync(join(input.store, hash), 'bad');
  assert.throws(() => packets(input), /Damaged/);
});

test('review runtime has no tools or writer history; host binds the response to one fresh session and ignores no extra fields', async () => {
  const input = fixture(), packet = packets(input)[0]!;
  const sessions = new Set<string>();
  let answer = '', reuse = false, stopReason = 'stop';
  const runtime: LlmRuntime = {
    getModel: () => ({}), hasConfiguredAuth: () => true,
    async completeSimple(_, context, options) {
      const { sessionId } = options as { sessionId: string };
      assert.ok(sessionId && !sessions.has(sessionId));
      sessions.add(sessionId);
      const { messages } = context as { messages: Array<{content: Array<{text:string}>; timestamp:number}> };
      const prompt = messages[0]!.content[0]!.text;
      assert.deepEqual(context, { systemPrompt: instructions, messages: [{ role: 'user', content: [{type: 'text', text: prompt}], timestamp: messages[0]!.timestamp }] });
      const { challenge, packet: delivered } = JSON.parse(prompt);
      assert.deepEqual(delivered, JSON.parse(packet.json));
      if (!reuse) answer = JSON.stringify({challenge, ...reply(packet)});
      return { stopReason, responseModel: 'actual', content: [{type:'text', text:answer}] };
    },
  };
  const ask = () => askReviewer(packet, { backend: 'pi', model: 'fake/example', effort: 'off' }, { runtime: async () => runtime, agentDir: () => input.store });
  const choice = { backend: 'pi' as const, model: 'fake/example', effort: 'off' };
  const controller = new AbortController();
  const control = { signal: controller.signal, remaining: 1, bytes: 1 };
  await assert.rejects(askReviewer(packet, choice, { runtime: async () => runtime }, control), /budget/);
  controller.abort();
  await assert.rejects(askReviewer(packet, choice, { runtime: async () => runtime }, control), /abort/i);
  const result = await ask();
  assert.ok(sessions.has(result.session));
  assert.match(result.route, /actual/);
  reuse = true;
  await assert.rejects(ask());
  reuse = false;
  stopReason = 'length';
  await assert.rejects(ask());
  assert.equal(sessions.size, 3);
});
