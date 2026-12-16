import { join } from 'node:path';
import { instructions, packets, validateReply, type Packet, type PlanInput, type Verdict, type Disposition } from '../pi-config/extensions/spec/core/review-packet.mjs';
import { digest } from '../pi-config/extensions/spec/core/readiness-receipt.mjs';
import { readBook } from './spec-proof';
import { callReviewModel } from './spec-review-model';
import { readStore, writeJsonStore } from './state-file';
import { stateRoot } from './state-root';

export type { Verdict, Disposition };
export const reviewLimits = Object.freeze({ remaining: 96, bytes: 16 * 1024 * 1024, assignments: 32 });
export type ReviewBatch = { ids: string[]; paths: string[]; calls?: number; bytes?: number };
export type ReviewControl = { signal: AbortSignal; remaining: number; bytes?: number; assignments?: number };
export type ReviewResult = {
  session: string; route: string; packet: string; fallback: boolean;
  verdicts: Verdict[]; dispositions: Disposition[];
};

type Part = { packet: Packet; bytes: number; key?: string; saved?: ReviewResult };
const file = (key: string) => join(stateRoot(), 'spec-review-fragments', key);
const live = new Map<string, Promise<ReviewResult>>();
// Only the in-memory capability issued to the coordinator may start a batch.
const pending = new WeakMap<ReviewBatch, { parts: Part[]; sessionId?: string }>();

function checked(packet: Packet, result: ReviewResult, writer?: string) {
  if (result.packet !== packet.digest || typeof result.route !== 'string' || !result.route.trim() ||
      typeof result.session !== 'string' || !result.session || result.session === writer || typeof result.fallback !== 'boolean') {
    throw new Error('Missing or stale review fragment. Retry the comparison.');
  }
  const { verdicts, dispositions } = result;
  validateReply(packet, { verdicts, dispositions });
  return result;
}

// A completion is not a sign-off. Store only validated findings, never source
// bytes, and recheck evidence against the newly planned packet on every resume.
function resume(key: string, packet: Packet, writer?: string) {
  const entry = readStore<ReviewResult>(file(key), raw => {
    const record = raw as { result: ReviewResult; checksum: string };
    if (record?.result && record.checksum === digest([key, record.result])) return { ok: true, value: record.result };
    return { ok: false, why: 'Damaged Spec review fragment.' };
  }, { quarantine: false });
  if (entry.state === 'missing') return;
  if (entry.state !== 'ok') throw new Error('Could not verify saved review fragments. Restore local review state.');
  return checked(packet, entry.value, writer);
}

export function planReview(input: PlanInput): ReviewBatch[] {
  const groups: Packet[][] = [];
  for (const packet of packets(input)) {
    if (!packet.part || packet.part.index === 1) groups.push([]);
    groups.at(-1)!.push(packet);
  }
  const latest = input.project && readBook(input.project).latest;
  return groups.map(group => {
    const ids = [...new Set(group.flatMap(p => p.ids))];
    // A later finding revokes even a cached pass. Bind the entire assignment,
    // not only one window, so new premises invalidate every affected fragment.
    const assignment = latest && digest([input.project, instructions, ids.map(id => latest[digest(id)]), group.map(p => p.digest)]);
    const parts = group.map((packet, index): Part => {
      const bytes = Buffer.byteLength(packet.json) + Buffer.byteLength(instructions) + 64;
      const key = assignment && digest([assignment, index]);
      return { packet, bytes, key, saved: key ? resume(key, packet, input.sessionId) : undefined };
    });
    const needed = parts.filter(p => !p.saved);
    const handle = { ids, paths: [], calls: needed.length, bytes: needed.reduce((n, p) => n + p.bytes, 0) };
    Object.freeze(handle.ids); Object.freeze(handle.paths); Object.freeze(handle);
    pending.set(handle, { parts, sessionId: input.sessionId });
    return handle;
  });
}

// No partial result goes to the proof journal. A request for more context
// cannot obscure a fix or a decision raised by a different fragment.
export function combineParts(parts: Packet[], results: ReviewResult[]): ReviewResult {
  if (!parts.length || parts.length !== results.length || parts.some((p, i) =>
    p.part?.index !== i + 1 || p.part.total !== parts.length || results[i]!.packet !== p.digest)) {
    throw new Error('Missing or stale review fragments. Retry the comparison.');
  }
  const byId = new Map<string, Verdict[]>();
  for (const [i, packet] of parts.entries()) {
    for (const row of checked(packet, results[i]!).verdicts) {
      const rows = byId.get(row.id) ?? [];
      if (rows.length && rows[0]!.depth !== row.depth) throw new Error('Inconsistent review depths. Retry review.');
      rows.push(row);
      byId.set(row.id, rows);
    }
  }
  const verdicts = Array.from(byId.values(), rows => {
    const finding = rows.find(r => r.outcome === 'fix') ?? rows.find(r => r.outcome === 'decision') ??
      rows.find(r => r.outcome === 'expand') ?? rows[0]!;
    return { ...finding, reason: rows.map(r => r.reason).join('\n'), evidence: rows.flatMap(r => r.evidence) };
  });
  return { session: results.map(r => r.session).join(','), route: [...new Set(results.map(r => r.route))].join(', '),
    packet: digest(results.map(r => r.packet)), fallback: results.some(r => r.fallback), verdicts, dispositions: [] };
}

export async function runReview(batch: ReviewBatch, control: ReviewControl = { signal: new AbortController().signal, ...reviewLimits }, call: typeof callReviewModel = callReviewModel): Promise<ReviewResult> {
  const assignment = pending.get(batch);
  if (!assignment || !pending.delete(batch)) throw new Error('Unknown or expired review batch. Restart the review.');
  const { parts, sessionId } = assignment;
  async function run({ packet, key, bytes }: Part) {
    if (control.remaining < 1 || (control.bytes !== undefined && control.bytes < bytes)) {
      throw new Error('Spec review spending limit reached. Continue review from Spec.');
    }
    // The production model debits each actual attempt (including fallback).
    if (call !== callReviewModel) {
      control.remaining--;
      if (control.bytes !== undefined) control.bytes -= bytes;
    }
    const result = checked(packet, await call(packet, sessionId, control), sessionId);
    control.signal.throwIfAborted();
    if (key) writeJsonStore(file(key), { result, checksum: digest([key, result]) }, { durable: true, mode: 0o600 });
    return result;
  }
  const results: ReviewResult[] = [];
  for (const part of parts) {
    control.signal.throwIfAborted();
    const { key, packet } = part;
    const saved = part.saved ?? (key ? resume(key, packet, sessionId) : undefined);
    if (saved) { results.push(saved); continue; }
    let request = key && live.get(key);
    if (!request) {
      request = run(part);
      if (key) live.set(key, request);
    }
    try {
      const result = await request;
      control.signal.throwIfAborted();
      results.push(checked(packet, result, sessionId));
    } finally {
      if (key && live.get(key) === request) live.delete(key);
    }
  }
  return parts[0]!.packet.part ? combineParts(parts.map(p => p.packet), results) : results[0]!;
}
