// One owner of finishing work, shared by interactive and delivery entry points. A status
// read never triggers a comparison. Only checkSpec / ensureSpec authorize a caller's pins.
import { randomUUID } from 'node:crypto';
import { mapLimit } from './map-limit';
import { lstatSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SPEC, ROOT_FILE } from '../pi-config/extensions/spec/core/layout.mjs';
import { account, type Accounting } from '../pi-config/extensions/spec/core/accounting.mjs';
import { captureBaseline, captureSnapshot, restoreBlob, type Snapshot } from '../pi-config/extensions/spec/core/capture.mjs';
import { digest, exact, policy, verifyReceipt } from '../pi-config/extensions/spec/core/readiness-receipt.mjs';
import type { PlanInput } from '../pi-config/extensions/spec/core/review-packet.mjs';
// Keep synchronous status projections out of the session history and provider graphs.
const specDecisions: typeof import('./spec-decisions').specDecisions = async (...args) =>
  (await import('./spec-decisions')).specDecisions(...args);
const runReview: typeof import('./spec-independent-review').runReview = async (...args) =>
  (await import('./spec-independent-review')).runReview(...args);
import { baselineOf, indexVerdict, expireSpecHint, trackSpecHint, visibleSpecHint, locate, statusMarker, proofDir, publish, retireMarkers, readBook, readEntry, readIndex, saveEntry,
  writerFields, type Writer, type Marker, type Verdict } from './spec-proof';
import { cancelAdvisory, scheduleAdvisory } from './spec-advisory';

export type SpecCandidate = {
  root: string; head: string; base: string; source: string; drafts: string[]; withoutSpecs?: boolean;
  approval?: string; draftsDir?: string; final?: boolean;
};
export type SpecWork = {
  root: string; project?: string; branch?: string; target?: string; sessionId?: string;
  required?: boolean; late?: boolean; candidate?: SpecCandidate; signal?: AbortSignal; automatic?: boolean;
  promotion?: string; objectsOnly?: boolean;
};
export type SpecRow = {
  id: string; key: string; change: 'added'|'edited'|'removed'|'unchanged'; reasons: string[];
  depth: 'full'|'focused'; passed: boolean; finding?: string; route?: string; evidence?: string[];
  writerAt?: string; writerActor?: string; reviewedAt?: string;
  verification?: { text: string; at?: string; current: boolean }[];
  reused?: boolean; note?: 'missing'|'current'; title?: string; history?: string[]; writer?: string;
};
export type SpecStatus = {
  required: boolean; ready: boolean; state: 'none'|'requested'|'capturing'|'reviewing'|'blocked'|'ready';
  reason?: string; epoch?: string; generation?: string; snapshot?: string; rows: SpecRow[]; issues: string[];
  batches: number; completed: number; needsDecision?: boolean;
  proposals?: string[]; incomplete?: boolean;
};
const empty = (): SpecStatus => ({ required: false, ready: true, state: 'none', rows: [], issues: [], batches: 0, completed: 0 });
function hold(reason: string, status = empty()): SpecStatus {
  return { ...status, ready: false, required: true, state: 'blocked', reason, issues: [...new Set([reason, ...status.issues])] };
}
const message = (e: unknown) => e instanceof Error ? e.message : 'Spec review failed. Retry from Spec.';
const stale = 'Work changed during Spec review. Retry for the new version.';
const waiting = 'Finish the Spec review before landing.';
const busy = 'Spec review is in progress. Wait for the result.';
const stores = () => join(proofDir(), 'copies');
const active = new Map<string, { key: string; result: Promise<SpecStatus>; controller: AbortController; sessions: Set<string>; paid: boolean }>();
const stopped = 'Spec review stopped. Retry in Spec to continue.';
const budget = 'This Spec review reached its spending limit. Retry in Spec to continue from the completed checks.';
export function cancelSpecSession(sessionId: string): boolean {
  let cancelled = cancelAdvisory({ sessionId });
  for (const job of active.values()) if (job.sessions.has(sessionId)) {
    job.controller.abort();
    cancelled = true;
  }
  return cancelled;
}
const activating = new Map<string, Promise<SpecStatus>>();

function hasDrafts(root: string) {
  const dir = join(root, '.sova', 'spec', 'drafts');
  try { return !lstatSync(dir).isDirectory() || readdirSync(dir).some(name => name !== '.gitignore'); }
  catch (e) { return (e as NodeJS.ErrnoException).code !== 'ENOENT'; }
}
function required(work: SpecWork) {
  return !!work.required || !!work.promotion || !!work.candidate?.drafts.length || hasDrafts(work.root);
}
export function hasOfficialSpec(root: string) {
  try { lstatSync(join(root, DEFAULT_SPEC, ROOT_FILE)); return true; }
  catch (e) { return (e as NodeJS.ErrnoException).code !== 'ENOENT'; }
}
export function hasSpecMarker(work: SpecWork): boolean {
  try { return locate(work).tracked; } catch { return true; }
}
export function specStatus(work: SpecWork): SpecStatus {
  try {
    const marker = statusMarker(work);
    if (!marker) return required(work) ? hold(waiting) : empty();
    if (marker.status.ready && !marker.delivery && !visibleSpecHint(marker.epoch)) {
      return hold('The earlier Spec check covers a saved snapshot. Recheck this version.', {
        ...marker.status, rows: marker.status.rows.map(row => ({ ...row, passed: false, history: row.finding ? [row.finding] : row.history, finding: undefined })),
      });
    }
    if (marker.status.ready && (marker.candidate !== digest(work.candidate ?? null) || !marker.receipt)) return hold(waiting, marker.status);
    return marker.status;
  } catch (e) { return hold(message(e)); }
}

async function activate(work: SpecWork, info: ReturnType<typeof locate>): Promise<SpecStatus> {
  const epoch = randomUUID();
  const marker: Marker = { root: info.root, branch: info.branch, checkout: info.checkout, project: info.project,
    target: work.target, sessionId: work.sessionId, epoch, delivery: !!(work.candidate || work.promotion), status: { ...hold(waiting), epoch } };
  // Record first. A failed capture never silently adopts a later version as the baseline.
  publish(marker, 'activate');
  if (!work.late) {
    const store = join(stores(), epoch);
    try {
      mkdirSync(store, { recursive: true, mode: 0o700 });
      if (marker.sessionId && !marker.delivery) {
        const { saveSessionBaseline } = await import('./spec-session-scope');
        await saveSessionBaseline(marker);
      }
      marker.baseline = saveEntry(await captureBaseline({ root: marker.root, store, target: work.target }));
      publish(marker, 'baseline');
    } catch (e) {
      marker.status = hold(message(e), marker.status);
      publish(marker, 'no-baseline');
    } finally { rmSync(store, { recursive: true, force: true }); }
  }
  return marker.status;
}
export async function activateSpec(work: SpecWork): Promise<SpecStatus> {
  try {
    const info = locate(work);
    const pending = activating.get(info.root);
    if (pending) { await pending; return activateSpec(work); }
    if (info.marker) return info.marker.status;
    const task = activate(work, info);
    activating.set(info.root, task);
    try { return await task; } finally { activating.delete(info.root); }
  } catch (e) { return hold(message(e)); }
}

export function recoverSpec(): void {
  try {
    rmSync(stores(), { recursive: true, force: true });
    for (const marker of readIndex().active) {
      expireSpecHint(marker.epoch);
      marker.status = hold('Recheck this version in Spec to resume review.', marker.status);
      // An interrupted landing may still confirm its prepared generation. Keep
      // that delivery's receipt as history only; the held status can't authorize it.
      if (!marker.delivery) delete marker.receipt;
      publish(marker, 'recovered');
    }
  } catch (e) { console.warn('[spec] Recovery blocked:', message(e)); }
}
// Called only after the actual target has been confirmed. A completed delivery
// cannot discharge another session, a new epoch, or work outside its selection.
export async function completeSpec(work: SpecWork, generation: string | undefined, landed: ReadonlyMap<string, string> = new Map()) {
  const c = work.candidate;
  if (!generation || c?.withoutSpecs || !(c?.final || work.promotion)) return;
  if (c && !work.objectsOnly) {
    const { realGit, revParse } = await import('./merge-queue/guard');
    const { unofficialDrafts, draftSpecHash } = await import('./spec-drafts-state');
    const state = await realGit(['status', '--porcelain', '--untracked-files=all'], work.root);
    if (state.code !== 0 || state.stdout || await revParse(realGit, work.root, 'HEAD') !== c.source) return;
    const dir = join(work.root, DEFAULT_SPEC, 'drafts');
    // Ignored drafts don't appear in Git status. Compare their current versions,
    // not just the approved names, before discarding a session's starting point.
    if (hasDrafts(work.root)) {
      try {
        if (!lstatSync(dir).isDirectory() || readdirSync(dir, { withFileTypes: true }).some(entry =>
          entry.name === '.gitignore' ? !entry.isFile() : !entry.isDirectory() || entry.name.startsWith('.'))) return;
      } catch { return; }
    }
    for (const name of unofficialDrafts(work.root) ?? []) {
      const hash = landed.get(name);
      if (!hash || !c.drafts.includes(name) || draftSpecHash(dir, name) !== hash) return;
    }
  }
  const { marker } = locate(work);
  if (!marker?.delivery || !marker.receipt || active.has(marker.root) || activating.has(marker.root) ||
      marker.status.generation !== generation || marker.promotion !== work.promotion ||
      marker.candidate !== digest(c ?? null)) return;
  const session = c && marker.sessionEpoch && locate({ ...work, candidate: undefined }).marker;
  const retire = [marker];
  if (session && session.epoch === marker.sessionEpoch && (!session.target || session.target === work.target)) retire.push(session);
  retireMarkers(retire, 'complete', generation);
}

async function freeze(work: SpecWork, marker: Marker, store: string) {
  const c = work.candidate;
  const options = { root: marker.root, target: work.target ?? marker.target, store, baseline: baselineOf(marker),
    candidate: c && { root: c.root, tip: c.head, head: c.source, target: c.base, draftsDir: c.draftsDir } };
  const snapshot = await captureSnapshot(options);
  const source = c?.final && options.candidate ? await captureSnapshot({ ...options, candidate: { ...options.candidate, tip: c.source } }) : undefined;
  const version = digest([policy, marker.epoch, snapshot.digest, source?.digest, c, work.promotion]);
  return { snapshot, source, version };
}

type View = Awaited<ReturnType<typeof freeze>>;
type Item = Accounting['ids'][number];
const semantics = (item: Item) => digest([item.before, item.after, item.files]);
const since = (p: Verdict) => ({ files: p.inventory, evidence: p.evidence, reason: p.reason });
function comparison(item: Item, prior: Verdict | undefined, snapshot: Snapshot, store: string) {
  if (!prior || prior.outcome !== 'pass' || prior.semantics !== semantics(item) || !item.after) return;
  for (const file of item.files) {
    if (!Object.hasOwn(prior.inventory, file)) return;
    const pin = prior.inventory[file];
    if (pin && snapshot.files[file]?.hash !== pin.hash && !restoreBlob(snapshot.root, store, pin)) return;
  }
  return since(prior);
}

async function scopeFor(work: SpecWork, marker: Marker, store: string, view: View) {
  const c = work.candidate;
  const options = { store, selected: work.promotion ? [work.promotion] : c?.withoutSpecs ? [] : c?.drafts };
  const source = view.source && await account({ ...options, snapshot: view.source });
  const scope = await account({ ...options, snapshot: view.snapshot, source });
  if (work.sessionId && !marker.delivery) {
    const { applySessionScope } = await import('./spec-session-scope');
    await applySessionScope(marker, scope);
  }
  const premises = scope.ids.map(i => ({ id: i.id, premise: i.key, before: i.before?.record, after: i.after?.record }));
  const epoch = (c && work.sessionId && locate({ ...work, candidate: undefined }).marker?.epoch) || marker.epoch;
  const decisions = await specDecisions(work, epoch, [], premises);
  scope.blockers.push(...decisions.open);
  for (const item of scope.ids) {
    const answers = decisions.answers.filter(a => a.id === item.id);
    item.key = digest([policy, item.id, item.key, answers]);
  }
  return { scope, premises, decisions, epoch, generation: digest([view.version, decisions, premises, scope.blockers]) };
}

function collect(scope: Accounting, marker: Marker, fresh: Set<string>, writers: ReadonlyMap<string, Writer>) {
  const book = readBook(marker.project);
  const latest = new Map<string, Verdict>();
  const proofs: Verdict[] = [];
  const rows: SpecRow[] = scope.ids.map(item => {
    const idKey = digest(item.id);
    const hash = book.passes?.[idKey]?.[item.key] ?? book.latest[idKey];
    const prev = hash && readEntry<Verdict>(hash);
    const p = prev && prev.policy === policy && prev.project === marker.project && prev.id === item.id ? prev : undefined;
    if (p) latest.set(item.id, p);
    const current = p?.key === item.key ? p : undefined;
    const passed = current?.outcome === 'pass' && (current.depth === 'full' || !!current.prior && current.semantics === semantics(item));
    if (passed && current) proofs.push(current);
    const verification = scope.drafts.flatMap(d => d.verification?.[item.id] ?? []);
    return { id: item.id, key: item.key, reasons: item.reasons, passed, reused: passed && !fresh.has(item.id),
      ...writerFields(writers, item.id), reviewedAt: current?.reviewedAt,
      verification, note: verification.length ? verification.some(v => v.current) ? 'current' : 'missing' : undefined,
      change: !item.before ? 'added' : !item.after ? 'removed' : 'edited',
      depth: current?.depth ?? 'full', finding: current?.reason, evidence: current?.evidence, route: current?.route,
      history: p && !current ? [[p.reviewedAt, p.route, p.reason].filter(Boolean).join(' · ')] : undefined };
  });
  return { latest, proofs, rows, ids: rows.filter(r => !r.passed).map(r => r.id) };
}

// All async boundaries above publication are followed by a fresh generation check.
// In particular there is no results endpoint: only the live await can journal a batch.
async function review(work: SpecWork, marker: Marker, signal: AbortSignal, runner?: typeof runReview): Promise<SpecStatus> {
  const live = () => { if (signal.aborted) throw new Error(stopped); };
  const store = join(stores(), randomUUID());
  const fresh = new Set<string>();
  const state = (change: Partial<SpecStatus>, event: string, detail?: unknown) => {
    marker.status = { ...marker.status, ...change };
    publish(marker, event, detail);
    return marker.status;
  };
  try {
    expireSpecHint(marker.epoch);
    delete marker.receipt;
    marker.candidate = digest(work.candidate ?? null);
    marker.promotion = work.promotion;
    if (work.candidate && work.sessionId) marker.sessionEpoch = locate({ ...work, candidate: undefined }).marker?.epoch;
    state({ ...empty(), epoch: marker.epoch, ready: false, required: true, state: 'requested', reason: busy,
      snapshot: undefined, generation: undefined, incomplete: true, proposals: [], needsDecision: false }, 'requested');
    mkdirSync(store, { recursive: true, mode: 0o700 });
    state({ state: 'capturing' }, 'capturing');
    const { reviewLimits, planReview } = await import('./spec-independent-review');
    const control = { signal, ...reviewLimits };
    const view = await freeze(work, marker, store);
    live();
    const { snapshot } = view;
    state({ snapshot: snapshot.digest }, 'snapshot', { snapshot: snapshot.digest, source: view.source?.digest, candidate: marker.candidate });
    const { scope, decisions, generation, premises, epoch } = await scopeFor(work, marker, store, view);
    const premise = (id: string) => premises.find(p => p.id === id)!.premise;
    const confirm = async () => {
      live();
      const now = await freeze(work, marker, store);
      const current = await scopeFor(work, marker, store, now);
      live();
      if (current.generation !== generation || locate(work).marker?.epoch !== marker.epoch) throw new Error(stale);
    };
    const { lookupWriters } = await import('./spec-writer-provenance');
    const writers = await lookupWriters(marker.root, scope);
    for (;;) {
      live();
      const need = collect(scope, marker, fresh, writers);
      const issues = scope.blockers;
      state({ generation, rows: need.rows, issues, incomplete: issues.some(issue => /coverage unknown/i.test(issue)), proposals: scope.drafts.flatMap(d => d.proposals ?? []), needsDecision: decisions.open.length > 0 }, 'scope', {
        ids: scope.ids.map(({id, key, reasons, files}) => ({id, key, reasons, files, ...writerFields(writers, id)})), drafts: scope.drafts, issues });
      if (issues.length) {
        if (runner) {
          const { notifySpecWriter } = await import('./spec-writer-followup');
          await confirm();
          await notifySpecWriter(marker, scope);
        }
        throw new Error(issues[0]);
      }
      if (!need.ids.length) {
        await confirm();
        // Another checkout can supersede a result during capture. Read the current
        // project proof index again, synchronously with receipt issuance.
        const current = collect(scope, marker, fresh, writers);
        const receipt = verifyReceipt({ policy, generation, epoch: marker.epoch, project: marker.project,
          snapshot: snapshot.digest, enumerated: true, notes: digest(scope.drafts), decisions: digest(decisions),
          ids: scope.ids.map(i => ({ id: i.id, key: i.key, full: current.latest.get(i.id)?.depth !== 'focused' })), blockers: issues,
        }, current.proofs);
        delete marker.paused;
        marker.receipt = receipt;
        if (!marker.delivery) trackSpecHint(marker.root, marker.epoch, Object.keys(snapshot.files));
        const ready = state({ rows: current.rows, state: 'ready', ready: true, reason: undefined }, 'ready', receipt);
        if (runner === runReview && work.sessionId && !marker.delivery) {
          try { void scheduleAdvisory({ work, marker, scope, runner, control, snapshot, store })?.catch(error => console.warn('[spec] Additional checks unavailable:', message(error))); }
          catch (error) { console.warn('[spec] Additional checks unavailable:', message(error)); }
        }
        return ready;
      }
      if (!runner) throw new Error(waiting);
      if (work.automatic && marker.paused && marker.pausedGeneration === generation) throw new Error(marker.paused);
      if (!control.assignments) throw new Error(budget);
      // Keep packet construction bounded too. The next iteration reconciles against
      // the complete scope, not just this window; the receipt always covers every ID.
      const ids = need.ids.slice(0, 32);
      const prior: NonNullable<PlanInput['prior']> = Object.create(null);
      const full: string[] = [];
      for (const id of ids) {
        const item = scope.ids.find(i => i.id === id)!;
        const previous = comparison(item, need.latest.get(id), snapshot, store);
        if (previous) prior[id] = previous;
        else full.push(id);
      }
      const job = randomUUID();
      const batches = planReview({ store, snapshot, scope, generation, epoch: marker.epoch, job, project: marker.project,
        ids, full, prior, answers: decisions.answers, sessionId: work.sessionId });
      if (!exact(ids, batches.flatMap(b => b.ids))) throw new Error('Incomplete Spec review plan. Retry from Spec.');
      state({ state: 'reviewing', batches: marker.status.batches + batches.length }, 'plan',
        { job, full, assignments: batches.map(({ids}) => ({ids})) });
      const questions: {id: string; topic: string; premise: string}[] = [];
      const failures: string[] = [];
      const fixes: { id: string; reason: string }[] = [];
      // One submission per bounded checkpoint rather than one inventory per pair of calls.
      // Returning from a model only stages its result. No pass or reusable proof is
      // published before rechecking the whole generation (including failed peers).
      const checkpoint = 8;
      for (let at = 0; at < batches.length; at += checkpoint) {
        live();
        const group = batches.slice(at, at + Math.min(checkpoint, control.assignments));
        if (!group.length) throw new Error(budget);
        control.assignments -= group.length;
        const results = await mapLimit(group, 2, async batch => {
          try {
            live();
            const value = await runner(batch, control);
            live();
            const ref = saveEntry({ job, generation, value });
            return { value, ref, reviewedAt: new Date().toISOString() };
          } catch (error) {
            failures.push(message(error));
            return undefined;
          }
        });
        await confirm();
        const book = readBook(marker.project);
        for (const [index, result] of results.entries()) {
          if (!result) continue;
          const batch = group[index]!;
          const { session, route, packet, fallback, verdicts } = result.value;
          if (!session || session === work.sessionId || !route || !packet || !exact(batch.ids, verdicts.map(v => v.id))) throw new Error('Invalid independent Spec review. Retry from Spec.');
          const stamp = { policy, reviewedAt: result.reviewedAt, project: marker.project, generation, epoch: marker.epoch, job, session, route, packet, fallback, role: 'independent' as const };
          for (const verdict of verdicts) {
            const item = scope.ids.find(i => i.id === verdict.id)!;
            const id = item.id;
            if (verdict.depth === 'focused' && !prior[id]) throw new Error('A full Spec review is required.');
            const proof: Verdict = { ...verdict, ...stamp, key: item.key, prior: prior[id] && digest(prior[id]),
              semantics: semantics(item), comparison: item.comparisonKey,
              inventory: Object.fromEntries(item.files.filter(f => Object.hasOwn(snapshot.files, f)).map(f => [f, snapshot.files[f]!])) };
            indexVerdict(book, proof);
            fresh.add(id);
            if (verdict.outcome === 'decision') questions.push({ id, topic: verdict.reason, premise: premise(id) });
            else if (verdict.outcome === 'expand' && prior[id]) continue; // same promise, full comparison next round
            else if (verdict.outcome !== 'pass') {
              if (verdict.outcome === 'fix') fixes.push({ id, reason: verdict.reason });
              failures.push(verdict.reason);
            }
          }
          marker.status.completed++;
        }
        publish(marker, 'checkpoint', results.map(r => r?.ref), book);
        state({ rows: collect(scope, marker, fresh, writers).rows }, 'progress');
        if (failures.length) break;
        if (group.length < Math.min(checkpoint, batches.length - at)) { failures.push(budget); break; }
      }
      live();
      if (fixes.length) {
        const { notifySpecWriter } = await import('./spec-writer-followup');
        live();
        await notifySpecWriter(marker, scope, fixes);
      }
      if (questions.length) {
        const updated = await specDecisions(work, epoch, questions, premises);
        marker.status.needsDecision = true;
        failures.push(...updated.open, 'Resolve the outstanding Spec decisions and retry.');
      }
      if (failures.length) {
        marker.status.issues = failures;
        throw new Error(failures[0]);
      }
    }
  } catch (e) {
    delete marker.receipt;
    const why = signal.aborted ? stopped : message(e);
    if (runner) { marker.paused = why; marker.pausedGeneration = marker.status.generation; }
    return state(hold(why, marker.status), 'blocked', why);
  } finally {
    rmSync(store, { recursive: true, force: true });
  }
}

async function request(work: SpecWork, runner?: typeof runReview, early = false): Promise<SpecStatus> {
  try {
    if (work.signal?.aborted) return hold(stopped);
    const { root } = locate(work);
    if (activating.has(root)) await activating.get(root);
    let { marker, tracked } = locate(work);
    if (!marker && !required(work) && !(work.candidate && (tracked || hasOfficialSpec(work.root) || hasOfficialSpec(work.candidate.root)))) return empty();
    if (!marker) await activateSpec({ ...work, late: true });
    marker = locate(work).marker;
    if (!marker) return hold(waiting);
    const key = digest([marker.epoch, work.promotion, work.candidate, work.target ?? marker.target, !!runner]);
    const previous = active.get(root);
    if (previous) {
      if (previous.key === key) return early ? marker.status : await previous.result;
      if (!runner) return hold(busy, marker.status);
      if (early) {
        // An approval can arrive while its session is finishing. Never hold
        // the queue's approval lock across a paid call for the other scope.
        void previous.result.then(() => request(work, runner, true));
        return hold(busy, marker.status);
      }
      await previous.result;
      return await request(work, runner, early);
    }
    if (work.signal?.aborted) return hold(stopped);
    if (runner && [...active.values()].filter(job => job.paid).length >= 2) return hold('Other Spec reviews are running. Retry when one finishes.');
    const controller = new AbortController();
    const abort = () => controller.abort();
    work.signal?.addEventListener('abort', abort, { once: true });
    const sessions = new Set([marker.sessionId, work.sessionId].filter((s): s is string => !!s));
    if (runner) cancelAdvisory(work);
    const result = review(work, marker, controller.signal, runner)
      .catch(e => hold(message(e))).finally(() => {
        work.signal?.removeEventListener('abort', abort);
        active.delete(root);
      });
    active.set(root, { key, result, sessions, controller, paid: !!runner });
    return early ? marker.status : await result;
  } catch (e) { return hold(message(e)); }
}
export const checkSpec = (work: SpecWork) => request(work);
export const ensureSpec = (work: SpecWork, runner = runReview) => request(work, runner);
export const finishSpec = (work: SpecWork) => request({ ...work, required: true }, runReview, true);
