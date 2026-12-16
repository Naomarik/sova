// Optional checks have their own ledger. Nothing here writes gate proofs, asks
// decisions, changes the receipt or holds up a caller waiting for Required.
import { randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { advisory, type Accounting, type Obligation } from '../pi-config/extensions/spec/core/accounting.mjs';
import type { Snapshot } from '../pi-config/extensions/spec/core/capture.mjs';
import { checkMarkOf, readChecks } from '../pi-config/extensions/spec/core/checks.mjs';
import { digest, exact, policy } from '../pi-config/extensions/spec/core/readiness-receipt.mjs';
import { readStore, writeJsonStore } from './state-file';
import { locate, proofDir, visibleSpecHint, type Marker } from './spec-proof';
import type { SpecRow, SpecWork } from './spec-readiness';
import type { ReviewControl, runReview } from './spec-independent-review';

const limit = 10;
type Request = {
  work: SpecWork; marker: Marker; scope: Accounting; snapshot: Snapshot; store: string;
  control: ReviewControl & { assignments: number }; runner: typeof runReview;
};
type Selection = { project: string; root: string; generation?: string; row: SpecRow };
type Session = { selected: Selection[]; reason?: string };
type Project = { turn: number; attempts: Record<string, number>; results: Record<string, SpecRow> };
const active = new Map<string, AbortController>();
const reserved = new Set<string>();
const folder = () => join(proofDir(), 'advisory');
const sessionFile = (id: string) => join(folder(), `session-${digest(id)}.json`);
const projectFile = (key: string) => join(folder(), `project-${key}.json`);
const unavailable = 'Additional checks unavailable. Required review is unaffected.';

// Never replenish a session's allowance when the record can't be read.
function load<T>(file: string, initial: T): T {
  const read = readStore<T>(file, raw => {
    const saved = raw as { data: T; checksum: string };
    return saved?.data && saved.checksum === digest(saved.data)
      ? { ok: true, value: saved.data } : { ok: false, why: 'Unrecognized advisory data' };
  }, { label: 'Additional Spec checks', quarantine: false });
  if (read.state === 'missing') return initial;
  if (read.state !== 'ok') throw new Error(unavailable);
  return read.value;
}
function save(file: string, data: Session | Project) {
  writeJsonStore(file, { data, checksum: digest(data) }, { mode: 0o600 });
}
const session = (id: string) => load<Session>(sessionFile(id), { selected: [] });
const project = (key: string) => load<Project>(projectFile(key), { turn: 0, attempts: {}, results: {} });

export function advisoryStatus(work: SpecWork): { rows: SpecRow[]; active?: boolean; reason?: string } | undefined {
  const id = work.sessionId;
  if (!id) return;
  try {
    const data = session(id);
    const running = active.has(id);
    if (!running && !data.selected.length && !data.reason) return;
    const { root, project, marker } = locate(work);
    const required = new Set(marker?.status.rows.map(row => row.id));
    const rows = data.selected.flatMap(item => {
      const row = item.row;
      if (item.root !== root || item.project !== project || required.has(row.id)) return [];
      if (marker?.status.ready && item.generation === marker.status.generation && visibleSpecHint(marker.epoch)) return [row];
      return [{ ...row, passed: false, reused: false, history: row.finding ? [row.finding] : undefined, finding: undefined }];
    });
    if (running || rows.length || data.reason) return { rows, active: running, reason: data.reason };
  } catch { return { rows: [], reason: unavailable }; }
}

export function cancelAdvisory({ sessionId }: Pick<SpecWork, 'sessionId'>): boolean {
  const controller = sessionId && active.get(sessionId);
  if (!controller) return false;
  controller.abort();
  return true;
}

// Check only official promises whose own mapped implementation might have
// drifted. An unchecked implementation is uncertain, never a finding. The
// absence of a baseline doesn't turn the whole inventory into touched files.
function candidates({ marker, scope, store, snapshot }: Request, book: Project) {
  const required = new Set(scope.ids.map(item => item.id));
  const touched = new Set(snapshot.deltas.filter(d => d.kind !== 'full').map(d => d.path));
  const checks = readChecks(marker.root);
  return advisory({ store, snapshot }).flatMap(item => {
    const { id, after, files } = item;
    if (required.has(id) || after?.record.authority !== 'accepted' || !files.length ||
      files.some(file => !Object.hasOwn(snapshot.files, file) || snapshot.files[file]?.unavailable)) return [];
    const relevant = files.some(file => touched.has(file));
    const checked = checks.get(id);
    const current = checked && checkMarkOf(checks, id, after.record, after.text).check === 'checked' &&
      files.every(file => checked.files.some(pin => pin.path === file && pin.sha256 === snapshot.files[file]!.hash));
    if (current && !relevant) return [];
    const key = digest([policy, marker.project, id, item.key]);
    const result = book.results[key];
    return [{ item, key, relevant, result, last: book.attempts[digest(id)] ?? 0 }];
  }).sort((a, b) => Number(!!a.result) - Number(!!b.result) || a.last - b.last ||
    Number(b.relevant) - Number(a.relevant) || a.item.id.localeCompare(b.item.id));
}

async function compare(request: Request, id: string, signal: AbortSignal, leases: string[]) {
  const { marker, snapshot, store, runner } = request;
  const control = { ...request.control, signal };
  const { root, project: key, epoch } = marker;
  const book = project(key);
  const data = session(id);
  const pending: Obligation[] = [];
  const selected = new Map(data.selected.filter(s => s.project === key).map(s => [s.row.id, s]));
  const generation = marker.status.generation;
  delete data.reason;
  ++book.turn;
  for (const candidate of candidates(request, book)) {
    const { item, key: version, result, relevant } = candidate;
    let entry = selected.get(item.id);
    if (!entry && (data.selected.length >= limit || reserved.has(version))) continue;
    const row: SpecRow = result ? { ...result, reused: true } : {
      id: item.id, key: version, passed: false, depth: 'full', change: 'unchanged',
      reasons: [relevant ? 'Mapped implementation touched' : 'Implementation may have changed'],
    };
    if (!entry) {
      entry = { project: key, root, generation, row };
      data.selected.push(entry);
      selected.set(item.id, entry);
    } else Object.assign(entry, { root, generation, row });
    if (result || reserved.has(version)) continue;
    book.attempts[digest(item.id)] = book.turn;
    reserved.add(version);
    leases.push(version);
    pending.push(item);
  }
  if (!data.selected.length) return;
  // Reserve the session IDs durably before any paid work. Selection and the
  // in-flight leases above are synchronous in the single server owner.
  save(sessionFile(id), data);
  if (!pending.length) return;
  save(projectFile(key), book);
  const { planReview } = await import('./spec-independent-review');
  const ids = pending.map(item => item.id);
  const scope: Accounting = { ids: pending, drafts: [], blockers: [] };
  const batches = planReview({ store, snapshot, scope, generation: digest(leases), epoch, project: key,
    job: randomUUID(), ids, full: ids, paths: [], answers: [], sessionId: id });
  if (!exact(ids, batches.flatMap(batch => batch.ids))) throw new Error(unavailable);
  for (const batch of batches) {
    if (signal.aborted) return;
    if (control.assignments <= 0) {
      data.reason = 'Additional checks reached the remaining review limit.';
      save(sessionFile(id), data);
      return;
    }
    --control.assignments;
    const value = await runner(batch, control);
    if (signal.aborted) return;
    if (!value.session || value.session === id || !value.route || !value.packet ||
      !exact(batch.ids, value.verdicts.map(v => v.id)) || value.verdicts.some(v => v.depth !== 'full')) throw new Error(unavailable);
    const current = project(key);
    for (const verdict of value.verdicts) {
      const entry = selected.get(verdict.id)!;
      const row = entry.row;
      row.reviewedAt = new Date().toISOString();
      row.route = value.route;
      row.finding = verdict.reason;
      row.evidence = verdict.evidence;
      row.passed = verdict.outcome === 'pass';
      current.results[row.key] = row;
    }
    save(projectFile(key), current);
    save(sessionFile(id), data);
  }
}

// Take ownership of the frozen copy only after Required has finished. Return
// immediately to the gate and defer all planning until a later event-loop turn.
export function scheduleAdvisory(request: Request): Promise<void> | undefined {
  const id = request.work.sessionId;
  if (!id || request.work.candidate || request.control.signal.aborted || active.has(id)) return;
  const controller = new AbortController();
  const store = `${request.store}-extra`;
  try {
    mkdirSync(folder(), { recursive: true, mode: 0o700 });
    renameSync(request.store, store);
  } catch { return; }
  active.set(id, controller);
  const leases: string[] = [];
  const signal = controller.signal;
  return new Promise<void>(resolve => setImmediate(resolve)).then(async () => {
    if (!signal.aborted) await compare({ ...request, store }, id, signal, leases);
  }).catch(() => {
    try {
      if (!signal.aborted) save(sessionFile(id), { ...session(id), reason: unavailable });
    } catch { /* Unreadable state can't authorize another attempt. */ }
  }).finally(() => {
    active.delete(id);
    for (const version of leases) reserved.delete(version);
    try { rmSync(store, { recursive: true, force: true }); } catch { /* Cleaned on recovery. */ }
  });
}
