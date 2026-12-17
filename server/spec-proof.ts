// The server is the only writer. Immutable, content-addressed journal entries are durable
// before moving the index. A torn write leaves unreachable entries, never half a proof.
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, readdirSync, statSync, watch, type FSWatcher } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { digest } from '../pi-config/extensions/spec/core/readiness-receipt.mjs';
import { reviewRootAllowed, type Baseline, type Inventory } from '../pi-config/extensions/spec/core/capture.mjs';
import type { ReviewResult } from './spec-independent-review';
import type { SpecStatus, SpecWork } from './spec-readiness';
import { readStore, writeJsonStore } from './state-file';
import { stateRoot } from './state-root';

export type Marker = {
  root: string; project: string; checkout: string; branch?: string; target?: string; sessionId?: string;
  epoch: string; baseline?: string; status: SpecStatus; receipt?: string; candidate?: string;
  delivery?: boolean; sessionBaseline?: string; sessionEpoch?: string; promotion?: string; paused?: string; pausedGeneration?: string;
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
    reconcileLegacy(index, index.head);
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
  const at = index.active.findIndex(item => sameCheckout(item, marker) && sameScope(item, marker.sessionId, marker.delivery));
  if (event === 'activate' ? at !== -1 : index.active[at]?.epoch !== marker.epoch) throw new Error('Spec work changed. Retry review.');
  if (at < 0) index.active.push(marker);
  else index.active[at] = marker;
  mkdirSync(proofDir(), { recursive: true, mode: 0o700 });
  if (book) index.books[marker.project] = saveEntry(book);
  index.head = saveEntry({ previous: index.head, at: Date.now(), event, epoch: marker.epoch,
    root: marker.root, project: marker.project, baseline: marker.baseline, generation: marker.status.generation, detail });
  writeJsonStore(indexPath(), { data: index, checksum: digest(index) }, options);
}

// Remove the proved epochs together. The journal (including the project proof book)
// survives; a late result for a retired epoch can no longer publish into the new one.
export function retireMarkers(markers: Marker[], event: 'complete' | 'discard', detail: string) {
  if (!markers.length) return;
  const index = readIndex();
  const epochs = new Set(markers.map(m => m.epoch));
  index.active = index.active.filter(m => !epochs.has(m.epoch));
  index.head = saveEntry({ previous: index.head, at: Date.now(), event, epochs: [...epochs], detail });
  writeJsonStore(indexPath(), { data: index, checksum: digest(index) }, options);
  for (const epoch of epochs) expireSpecHint(epoch);
}

function canonical(path: string) {
  try { return realpathSync(path); } catch { return resolve(path); }
}
function identity(path: string) {
  // Directory inodes can be reused immediately after a worktree is removed.
  const stat = statSync(path, { bigint: true });
  if (!stat.isDirectory()) throw new Error(moved);
  return { id: `${stat.dev}:${stat.ino}:${stat.birthtimeNs}`, born: stat.birthtimeNs, legacy: `${Number(stat.dev)}:${Number(stat.ino)}` };
}
const moved = 'Spec work moved. Restore its checkout and branch to resume review.';
type Checkout = Pick<Marker, 'project' | 'root' | 'checkout' | 'branch'>;
export function sameCheckout(a: Checkout, b: Checkout) {
  return a.root === b.root && a.checkout === b.checkout && a.project === b.project && a.branch === b.branch;
}

// Capture before removal: after a successful discard only these exact epochs ended,
// never a replacement checkout or another folder that once used this branch name.
export function discardSpecAfterRemoval(project: string, root: string, branch: string): () => void {
  const info = locate({ root, project, branch });
  const markers = readIndex().active.filter(m => sameCheckout(m, info));
  return () => retireMarkers(markers, 'discard', branch);
}
// A delivery can cover another session's work, but it cannot replace that session's
// baseline, pending comparisons or display. Keep the approval lane separate.
function sameScope(marker: Marker, sessionId?: string, delivery = false) {
  return !!marker.delivery === delivery && marker.sessionId === sessionId;
}
// Earlier indexes used only dev:ino. Reconcile in memory (the next ordinary
// publication persists it), never by adopting the present files as a new baseline.
// Both directory births must predate the original journaled activation, not a
// later review or restart. Leave ambiguous rows intact for recovery by their owner.
function reconcileLegacy(index: Index, head: string) {
  const pending = new Map<string, { marker: Marker; checkout: string; project: string; born: bigint }>();
  for (const marker of index.active) {
    if (!/^\d+:\d+$/.test(marker.checkout) || !reviewRootAllowed(marker.root)) continue;
    try {
      const dir = identity(marker.root);
      if (dir.legacy !== marker.checkout || canonical(marker.root) !== marker.root) continue;
      const { project } = repository(marker.root);
      const main = project === marker.root ? dir : identity(project);
      if (marker.project !== digest([project, main.legacy]) || dir.born <= 0n || main.born <= 0n) continue;
      pending.set(marker.epoch, { marker, checkout: dir.id, project: digest([project, main.id]), born: dir.born > main.born ? dir.born : main.born });
    } catch { /* Missing or unreadable: a path isn't proof of identity. */ }
  }
  type Event = { previous?: string; event: string; epoch: string; root: string; project: string; at: number };
  for (let hash: string | undefined = head; hash && pending.size;) {
    const entry: Event = readEntry<Event>(hash);
    hash = entry.previous;
    const match = pending.get(entry.epoch);
    if (!match || entry.event !== 'activate') continue;
    pending.delete(entry.epoch);
    const { marker, checkout, project, born } = match;
    if (entry.root !== marker.root || entry.project !== marker.project ||
        !Number.isSafeInteger(entry.at) || born >= BigInt(entry.at) * 1_000_000n) continue;
    marker.checkout = checkout;
    marker.project = project;
    delete marker.receipt;
    if (marker.status.ready) marker.status = { ...marker.status, ready: false, state: 'blocked', reason: 'Recheck this version in Spec to resume review.' };
  }
}

// Do not invoke Git on status reads. Recognize linked worktrees via their private gitdir
// and its common directory. Verify caller-provided branch pins against the checkout.
function repository(root: string, pinned?: string) {
  let project = canonical(pinned ?? root);
  let current: string | undefined;
  let git = join(root, '.git');
  try {
    if (lstatSync(git).isFile()) {
      const link = readFileSync(git, 'utf8').trim();
      if (link.startsWith('gitdir: ')) {
        git = resolve(root, link.slice(8));
        const common = canonical(resolve(git, readFileSync(join(git, 'commondir'), 'utf8').trim()));
        if (!pinned && common.endsWith('/.git') && canonical(readFileSync(join(git, 'gitdir'), 'utf8').trim()) === join(root, '.git')) project = dirname(common);
      }
    }
    current = /^ref: refs\/heads\/(.+)$/.exec(readFileSync(join(git, 'HEAD'), 'utf8').trim())?.[1];
  } catch { /* No Git or unreadable HEAD. A prior branch cannot match this. */ }
  return { project, current };
}
export function locate(work: SpecWork) {
  const info = lookup(work, false);
  if (!info) throw new Error(moved);
  return info;
}

// Only a passive status read may find no work without a usable checkout.
// Never manufacture a checkout identity for activation, approval or discard.
export function statusMarker(work: SpecWork) {
  const optional = !work.required && !work.candidate && !work.promotion && !work.objectsOnly;
  return lookup(work, optional)?.marker;
}

function lookup(work: SpecWork, optional: boolean) {
  const root = canonical(work.root);
  if (!reviewRootAllowed(work.root) || (root !== work.root && !reviewRootAllowed(root))) {
    throw new Error('Spec needs a project folder. Choose one outside private folders, not the home folder or its parents.');
  }
  const active = readIndex().active;
  const { project, current } = repository(root, work.project);
  const branch = work.branch ?? current;
  const unrelated = (checkout?: string) => optional && !active.some(item =>
    item.root === root || item.checkout === checkout ||
    (work.sessionId && item.sessionId === work.sessionId && branch && item.branch === branch));
  let checkout: string, projectKey: string;
  try { checkout = identity(root).id; }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT' && unrelated()) return;
    throw new Error(moved);
  }
  try { projectKey = digest([project, root === project ? checkout : identity(project).id]); }
  catch { throw new Error(moved); }
  // Branch-only queue entries read objects in the main repository, not a
  // checkout of the source branch. Otherwise a stale pin must not mask a switch.
  if (work.objectsOnly) checkout = `objects:${digest([projectKey, branch])}`;
  else if (work.branch && current !== work.branch) {
    if (unrelated(checkout)) return;
    throw new Error(moved);
  }
  const info = { root, checkout, project: projectKey, branch };
  const matches = active.filter(item => {
    if (sameCheckout(item, info)) return true;
    // Preserve ambiguous moves for their owner. An unrelated new checkout does
    // not acquire that history merely by reusing the old path or branch name.
    const owner = work.sessionId && item.sessionId === work.sessionId;
    const samePath = !work.objectsOnly && !item.checkout.startsWith('objects:') && item.root === root;
    const sameBranch = branch && item.branch === branch && item.project === projectKey;
    if (item.checkout === checkout || owner && (samePath || sameBranch)) throw new Error(moved);
    return false;
  });
  const scoped = matches.filter(item => sameScope(item, work.sessionId, !!(work.candidate || work.promotion)));
  if (scoped.length > 1) throw new Error(moved);
  return { ...info, marker: scoped[0], tracked: matches.length > 0 };
}
// A watcher is a display hint, never evidence. It has no persistence or write path.
// A restart, missing watch or error leaves only the historical checked snapshot.
const visible = new Map<string, FSWatcher[]>();
export function expireSpecHint(key: string) {
  const previous = visible.get(key);
  visible.delete(key);
  for (const watcher of previous ?? []) watcher.close();
}
export function trackSpecHint(root: string, key: string, files: string[]) {
  expireSpecHint(key);
  // Recursive watch enumerates skipped private directories too. Only install
  // watches on ancestors of captured files, never through a replaced link.
  const dirs = new Set([root]);
  for (const file of files) {
    for (let dir = dirname(join(root, file)); !dirs.has(dir); dir = dirname(dir)) dirs.add(dir);
  }
  const watchers: FSWatcher[] = [];
  visible.set(key, watchers);
  const expire = () => { if (visible.get(key) === watchers) expireSpecHint(key); };
  try {
    for (const dir of dirs) {
      if (realpathSync(dir) !== dir) return expire();
      const watcher = watch(dir, { persistent: false });
      watchers.push(watcher);
      watcher.once('change', expire);
      watcher.once('error', expire);
      watcher.once('close', expire);
    }
  } catch { expire(); }
}
export const visibleSpecHint = (root: string) => visible.has(root);

export function baselineOf(marker: Marker) {
  return marker.baseline ? readEntry<Baseline>(marker.baseline) : null;
}
