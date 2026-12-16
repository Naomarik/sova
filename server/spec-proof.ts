// The server is the only writer. Immutable, content-addressed journal entries are durable
// before moving the index. A torn write leaves unreachable entries, never half a proof.
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, readdirSync, statSync, watch, type FSWatcher } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { digest } from '../pi-config/extensions/spec/core/readiness-receipt.mjs';
import type { Baseline, Inventory } from '../pi-config/extensions/spec/core/capture.mjs';
import type { ReviewResult } from './spec-independent-review';
import type { SpecStatus, SpecWork } from './spec-readiness';
import { readStore, writeJsonStore } from './state-file';
import { stateRoot } from './state-root';

export type Marker = {
  root: string; project: string; checkout: string; branch?: string; target?: string; sessionId?: string;
  epoch: string; baseline?: string; status: SpecStatus; receipt?: string; candidate?: string;
  delivery?: boolean; sessionBaseline?: string; paused?: string; pausedGeneration?: string;
};
export type Writer = { route: string; actor: string; at: string };
export function writerFields(writers: ReadonlyMap<string, Writer>, id: string) {
  // Neither a draft's `by` field nor today's profile identifies a historical writer.
  const source = writers.get(id);
  if (!source || !source.route.trim() || !source.actor.trim() || !Number.isFinite(Date.parse(source.at))) return { writer: 'Unknown' };
  return { writer: source.route, writerActor: source.actor, writerAt: source.at };
}
type Stamp = {
  reviewedAt?: string;
  policy: string; project: string; job: string; session: string; route: string; fallback: boolean;
  epoch: string; generation: string; packet: string; role: 'independent'; key: string;
};
export type Verdict = ReviewResult['verdicts'][number] & Stamp & { prior?: string; semantics: string; inventory: Inventory; comparison?: string };
type Book = {
  latest: Record<string, string>;
  // Project-local ID -> reviewed content key -> authenticated journal entry.
  // Optional for existing journals, where only the most recent check is indexed.
  passes?: Record<string, Record<string, string>>;
};

export function indexVerdict(book: Book, verdict: Verdict) {
  const id = digest(verdict.id);
  const hash = saveEntry(verdict);
  const passes: NonNullable<Book['passes']> = book.passes ??= {};
  // A superseding finding revokes every earlier signoff for this promise. A later
  // pass must not resurrect unrelated pre-finding checks by walking the journal.
  if (verdict.outcome !== 'pass') delete passes[id];
  else {
    const entries: Record<string, string> = passes[id] ??= {};
    const previous = book.latest[id];
    if (previous) {
      const prior = readEntry<Verdict>(previous);
      if (prior.outcome === 'pass') entries[prior.key] = previous;
    }
    entries[verdict.key] = hash;
  }
  book.latest[id] = hash;
}
type Index = { version: 1; active: Marker[]; books: Record<string, string>; head?: string };
const options = { mode: 0o600, durable: true };
const error = 'Spec review records could not be verified. Restore local review state before retrying.';
export const proofDir = () => join(stateRoot(), 'spec-readiness');
const indexPath = () => join(proofDir(), 'index.json');

function load<T>(file: string, hash?: string): T | undefined {
  const result = readStore<T>(file, raw => {
    if (raw && typeof raw === 'object') {
      const { data, checksum } = raw as { data: T; checksum: string };
      if (data && checksum === digest(data) && (!hash || hash === checksum)) return { ok: true, value: data };
    }
    return { ok: false, why: error };
  }, { quarantine: false });
  if (result.state === 'ok') return result.value;
  if (result.state === 'missing' && !hash) return;
  throw new Error(error);
}

export function readEntry<T>(hash: string): T {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error(error);
  return load<T>(join(proofDir(), 'journal', hash), hash)!;
}
export function saveEntry(data: unknown): string {
  const checksum = digest(data);
  const file = join(proofDir(), 'journal', checksum);
  if (!existsSync(file)) writeJsonStore(file, { data, checksum }, options);
  else readEntry(checksum);
  return checksum;
}
export function readIndex(): Index {
  const index = load<Index>(indexPath());
  if (index) {
    if (index.version !== 1 || !Array.isArray(index.active) || !index.head || !index.books) throw new Error(error);
    readEntry(index.head);
    return index;
  }
  // A missing index beside a journal is damage, not an opt-out.
  if (existsSync(proofDir()) && readdirSync(proofDir()).length) throw new Error(error);
  return { version: 1, active: [], books: {} };
}
export function readBook(project: string): Book {
  const hash = readIndex().books[project];
  return hash ? readEntry<Book>(hash) : { latest: {} };
}
export function publish(marker: Marker, event: string, detail?: unknown, book?: Book) {
  const index = readIndex();
  const at = index.active.findIndex(item => item.root === marker.root && sameScope(item, marker.sessionId, marker.delivery));
  if (event === 'activate' ? at !== -1 : index.active[at]?.epoch !== marker.epoch) throw new Error('Spec work changed. Retry review.');
  if (event === 'complete') index.active.splice(at, 1);
  else if (at < 0) index.active.push(marker);
  else index.active[at] = marker;
  mkdirSync(proofDir(), { recursive: true, mode: 0o700 });
  if (book) index.books[marker.project] = saveEntry(book);
  index.head = saveEntry({ previous: index.head, at: Date.now(), event, epoch: marker.epoch,
    root: marker.root, project: marker.project, baseline: marker.baseline, generation: marker.status.generation, detail });
  writeJsonStore(indexPath(), { data: index, checksum: digest(index) }, options);
}

function canonical(path: string) {
  try { return realpathSync(path); } catch { return resolve(path); }
}
function identity(path: string) {
  try { const stat = statSync(path); return `${stat.dev}:${stat.ino}`; } catch { return path; }
}
// A delivery can cover another session's work, but it cannot replace that session's
// baseline, pending comparisons or display. Keep the approval lane separate.
function sameScope(marker: Marker, sessionId?: string, delivery = false) {
  return !!marker.delivery === delivery && marker.sessionId === sessionId;
}
// Do not invoke Git on status reads. Recognize linked worktrees via their private gitdir
// and its common directory. Caller-provided branch/project pins also work after detach.
export function locate(work: SpecWork) {
  const root = canonical(work.root);
  let project = canonical(work.project ?? root);
  let branch = work.branch;
  let git = join(root, '.git');
  try {
    if (lstatSync(git).isFile()) {
      const link = readFileSync(git, 'utf8').trim();
      if (link.startsWith('gitdir: ')) {
        git = resolve(root, link.slice(8));
        const common = canonical(resolve(git, readFileSync(join(git, 'commondir'), 'utf8').trim()));
        if (!work.project && common.endsWith('/.git') && canonical(readFileSync(join(git, 'gitdir'), 'utf8').trim()) === join(root, '.git')) project = dirname(common);
      }
    }
    branch ??= /^ref: refs\/heads\/(.+)$/.exec(readFileSync(join(git, 'HEAD'), 'utf8').trim())?.[1];
  } catch { /* No Git, detached, removed or missing checkout. Capture decides eligibility. */ }
  const projectKey = digest([project, identity(project)]);
  const checkout = identity(root);
  const matches = readIndex().active.filter(item => item.root === root || item.checkout === checkout ||
    (branch && item.branch === branch && item.project === projectKey));
  const scoped = matches.filter(item => sameScope(item, work.sessionId, !!(work.candidate || work.promotion)));
  const marker = scoped[0];
  if (scoped.length > 1 || matches.some(item => item.root !== root || item.checkout !== checkout ||
      branch && item.branch && item.branch !== branch || item.project !== projectKey)) {
    throw new Error('Spec work moved. Restore its checkout and branch to resume review.');
  }
  return { root, checkout, project: projectKey, branch, marker, tracked: matches.length > 0 };
}
// A watcher is a display hint, never evidence. It has no persistence or write path.
// A restart, missing watch or error leaves only the historical checked snapshot.
const visible = new Map<string, FSWatcher>();
export function expireSpecHint(root: string) {
  const previous = visible.get(root);
  visible.delete(root);
  previous?.close();
}
export function trackSpecHint(root: string, key = root) {
  expireSpecHint(key);
  try {
    const watcher = watch(root, { persistent: false, recursive: true });
    visible.set(key, watcher);
    const expire = () => { if (visible.get(key) === watcher) expireSpecHint(key); };
    watcher.once('change', expire);
    watcher.once('error', expire);
    watcher.once('close', () => { if (visible.get(key) === watcher) visible.delete(key); });
  } catch { /* read only as an earlier snapshot */ }
}
export const visibleSpecHint = (root: string) => visible.has(root);

export function baselineOf(marker: Marker) {
  return marker.baseline ? readEntry<Baseline>(marker.baseline) : null;
}
