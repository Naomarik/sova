// The worktree tool is self-contained. Authority stays on the host: the caller can name a
// checkout and a Git object, never submit a verdict, a list of obligations or a receipt.
import { realpathSync } from 'node:fs';
import type { SessionSummary } from '../shared/protocol';
import { stateView } from './harness/state-view';
import { MODE, SPEC_HISTORY, WORKTREES } from './harness/state-kinds';
import { fileLandingStore } from './ready-to-land';
import { chatModeOf } from './mode-state';
import { readSessionRecord } from './spec-activity';
import { activateSpec, checkSpec, completeSpec, ensureSpec, finishSpec, hasOfficialSpec, hasSpecMarker, specStatus, type SpecStatus, type SpecWork } from './spec-readiness';
import { linkedCheckoutOf, queueTargetOfTree } from './worktrees';
import { realGit, revParse } from './merge-queue/guard';
import { join } from 'node:path';
import { draftNamesIn, draftSpecHash, storeLandedReceipt, withDraftsLock } from './spec-drafts-state';
import { ownDrafts } from '../pi-config/extensions/worktrees/own-drafts.ts';

const hold = (s: SpecStatus) => !s.ready ? `Spec review: ${s.reason || s.issues[0] || s.state}. See Spec for this version.` : undefined;

function workFor(root: string, branch: string | undefined, sessionId: string, target?: string): SpecWork {
  return { root, branch, project: linkedCheckoutOf(root) ?? root, target: queueTargetOfTree(root) ?? target, sessionId };
}

/** No job, no reconciliation from a readiness poll. */
export function branchReview(root: string, branch: string | undefined, sessionId: string): string | undefined {
  try { return hold(specStatus(workFor(root, branch, sessionId))); }
  catch { return 'Spec review is unavailable. Retry from Spec.'; }
}

/** One-time migration. Recover open folders even after detach and mode-off. A previous
 * mark, legacy sign-off or a draft is evidence of work, never of independent review.
 * Don't migrate an already merged tree or adopt a folder reused for another repo. */
export async function recoverWorktreeReviews(s: SessionSummary) {
  const record = await readSessionRecord(s.path);
  if (record.torn) throw new Error('Incomplete conversation');
  const view = stateView(record.branch);
  const historical = view.list(MODE).some(m => m.data.active?.minorModes.includes('spec')) || chatModeOf(view).minorModes.includes('spec');
  const changes = new Set(view.list(SPEC_HISTORY).flatMap(e => e.data.kind === 'change' ? [e.data.root] : []));
  const marks = fileLandingStore();
  const recent = new Map(view.list(WORKTREES).flatMap(e => e.data.trees.map(t => [t.path, t] as const)));
  for (const tree of recent.values()) {
    if (tree.status === 'merged') continue;
    const project = linkedCheckoutOf(tree.path);
    if (!project || project !== (linkedCheckoutOf(s.cwd) ?? realpathSync(s.cwd))) continue;
    const work = workFor(tree.path, tree.branch, s.id, tree.baseBranch);
    const marked = marks.mark(s.id, tree.path);
    if (!historical && !changes.has(tree.path) && !specStatus(work).required && !(marked && draftNamesIn(tree.path)?.length)) continue;
    const state = await activateSpec({ ...work, late: true });
    if (!state.epoch) throw new Error('Unable to restore Spec work.');
  }
  if (changes.has(s.cwd) && !recent.has(s.cwd)) {
    const result = await activateSpec({ root: s.cwd, sessionId: s.id, late: true });
    if (!result.epoch) throw new Error('Unable to restore previous Spec work.');
  }
}

async function active(s: SessionSummary) {
  const record = await readSessionRecord(s.path);
  if (record.torn) throw new Error('Cannot establish the chat’s Spec mode. Repair its conversation and retry.');
  return chatModeOf(stateView(record.branch)).minorModes.includes('spec');
}

export async function finishBranchReview(s: SessionSummary, root: string, branch: string, target?: string) {
  const work = workFor(root, branch, s.id, target);
  if (!specStatus(work).required) {
    if (!await active(s)) return;
    await activateSpec({ ...work, late: true });
  }
  return hold(await finishSpec(work));
}

const sha = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(v);
export async function worktreeGate(s: SessionSummary | undefined, body: Record<string, unknown>) {
  if (!s || s.workerSession || s.queueChat || s.overseer || s.projectOverseer || s.baton || s.target) throw new Error('Only a local owning chat can request this check.');
  const { path, branch, target, step, commit, base, tip } = body;
  if (typeof path !== 'string' || !path.startsWith('/') || typeof branch !== 'string' || !branch || !sha(commit) || (target !== undefined && typeof target !== 'string')) throw new Error('Invalid Spec gate request. Reload the chat.');
  const root = realpathSync(path);
  const main = linkedCheckoutOf(root);
  if (!main || main !== (linkedCheckoutOf(s.cwd) ?? realpathSync(s.cwd))) throw new Error('The checkout is outside this chat’s repository.');
  const work = workFor(root, branch, s.id, target);
  const valid = async () => (await realGit(['symbolic-ref', '-q', 'HEAD'], root)).stdout.trim() === `refs/heads/${branch}` && await revParse(realGit, root, 'HEAD') === commit;
  if (!await valid()) throw new Error('The branch moved. Retry for its current commit.');
  let state = specStatus(work);
  if (await active(s)) state = await activateSpec({ ...work, late: step !== 'create' });
  if (step === 'create' || step === 'attach') return state.required ? 'tracked' : 'untracked';
  // An older session's obligations, or edits to official records, still need
  // reconciliation when the owning session didn't start with Spec enabled.
  if (!state.required && !hasSpecMarker(work) && !hasOfficialSpec(root) && !hasOfficialSpec(main)) return 'untracked';
  work.required = true;
  if (step !== 'merge' && step !== 'request' && step !== 'candidate' && step !== 'confirm') throw new Error('Unknown Spec gate. Reload the chat.');
  if (!target || !sha(base) || typeof body.withoutDocs !== 'boolean' || await revParse(realGit, root, `refs/heads/${target}`) !== (step === 'confirm' ? tip : base)) throw new Error('The target moved. Retry with its current commit.');
  const names = draftNamesIn(root);
  const drafts = body.withoutDocs ? [] : await ownDrafts(realGit, root, { target: base, commit, names: names ?? [] });
  const candidate = { root, head: commit, base, source: commit, drafts, withoutSpecs: body.withoutDocs };
  if (step === 'merge' || step === 'request') {
    const blocker = hold(await ensureSpec({ ...work, candidate }));
    if (blocker) throw new Error(blocker);
    return 'tracked';
  }
  if (!sha(tip)) throw new Error('A final candidate is required.');
  const final = { ...work, candidate: { ...candidate, head: tip, final: true } };
  if (step === 'confirm') {
    // A successful push, a preview and a missing draft are not delivery. The target
    // must actually point at the proved object (including all official spec bytes).
    const checked = specStatus(final).ready && await checkSpec(final);
    if (!checked || !checked.ready || await revParse(realGit, root, `refs/heads/${target}`) !== tip) throw new Error('Merged, but the official result is unconfirmed.');
    const landed = new Map<string, string>();
    if (drafts.length) {
      const { backfillLandedDrafts } = await import('./merge-queue/landed-drafts');
      const dir = join(root, '.sova/spec/drafts');
      const hashes = new Map(drafts.map(n => [n, draftSpecHash(dir, n)]));
      const { rows } = await backfillLandedDrafts({ worktree: root, commit: tip, target, names: drafts, write: false });
      // A mixed draft is still owed. Never mark a whole folder landed using only
      // the eligible subset. The receipt store lives outside the working tree.
      if (rows.some(r => r.state === 'unreadable')) throw new Error('Cannot confirm the landed drafts.');
      const result = await withDraftsLock(dir, () => {
        for (const { draft, state } of rows) {
          if (state !== 'marked' && state !== 'current') continue;
          const hash = hashes.get(draft);
          if (!hash || draftSpecHash(dir, draft) !== hash || (state === 'marked' && !storeLandedReceipt(join(dir, draft), { hash, commit: tip, target, at: new Date().toISOString(), by: 'worktree merge' }))) throw new Error('Draft changed during confirmation.');
          landed.set(draft, hash);
        }
      });
      if (result.busy) throw new Error('Drafts busy during confirmation.');
      if (rows.some(r => r.state === 'not-landed')) return 'verified';
    }
    if (!body.withoutDocs) await completeSpec(final, checked.generation, landed);
    return 'verified';
  }
  const blocker = hold(await ensureSpec(final)) ?? hold(await checkSpec(final));
  if (blocker) throw new Error(blocker);
  if (!await valid() || await revParse(realGit, root, `refs/heads/${target}`) !== base) throw new Error('The branch or target moved during Spec review. Retry.');
  return 'verified';
}
