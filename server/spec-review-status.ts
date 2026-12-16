import { stat } from 'node:fs/promises';
import { activeTrees } from '../pi-config/extensions/worktrees/state.ts';
import type { SessionSummary } from '../shared/protocol';
import type { SpecReviewItem, SpecReviewStatus } from '../shared/session-spec';
import { WORKTREES } from './harness/state-kinds';
import { stateView } from './harness/state-view';
import { chatModeOf } from './mode-state';
import { listedSessionAt } from './sessions-index';
import { readSessionRecord } from './spec-activity';
import { specRootFor } from './spec-coding-tool';
import { finishSpec, specStatus, type SpecRow, type SpecStatus, type SpecWork } from './spec-readiness';

type Advisory = ReturnType<typeof import('./spec-advisory').advisoryStatus>;
const advisoryUnavailable = 'Couldn’t read the additional checks. Refresh to try again.';

/** A projection, never an input to any gate. No private checkout paths, keys, actor ids or receipt. */
export function projectSpecReview(value: SpecStatus, work: SpecWork, summary = false, advisory?: Advisory): SpecReviewStatus {
  const clean = (text: string) => {
    for (const secret of [work.root, work.project, work.sessionId]) if (secret) text = text.replaceAll(secret, '…');
    return text.replace(/(^|[\s'"(])(?:[A-Z]:[\\/]|\/)[^\s'"),]+/gi, '$1…');
  };
  // A saved comparison that included unchanged promises used broader scope. It cannot
  // establish which changes belonged to this chat, even if every old row passed.
  if (value.rows.some(row => row.change === 'unchanged')) {
    return { state: 'blocked', incomplete: true, rows: [], passed: 0, total: 0,
      reason: 'The previous review covered a different set of promises. Retry for this session.' };
  }
  const state = value.state === 'none' ? 'idle' : value.state;
  const item = (row: SpecRow, active: boolean): SpecReviewItem => ({
    id: row.id, title: row.title && clean(row.title), change: row.change === 'added' ? 'new' : row.change,
    note: row.note, depth: row.depth, landed: row.landed, reused: row.reused,
    state: row.passed ? 'passed' : row.finding ? 'blocked' : active ? 'reviewing' : row.history?.length ? 'expired' : 'pending',
    reviewer: row.route && clean(row.route), reviewedAt: row.reviewedAt,
    writer: row.writer && clean(row.writer), writerActor: row.writerActor && clean(row.writerActor), writerAt: row.writerAt,
    reason: clean(row.finding ?? ''), reasons: row.reasons.map(clean),
    verification: row.verification?.map(({ text, at, current }) => ({ text: clean(text), at, current })),
    evidence: row.evidence?.map(clean), history: row.history?.map(clean),
  });
  const rows = summary ? [] : value.rows.map(row => item(row, state === 'reviewing'));
  const result: SpecReviewStatus = {
    state, rows, total: value.rows.length, passed: value.rows.filter(row => row.passed).length,
    added: value.rows.filter(row => row.change === 'added').length,
    edited: value.rows.filter(row => row.change === 'edited').length,
    removed: value.rows.filter(row => row.change === 'removed').length,
    incomplete: value.incomplete, landed: value.landed, proposals: summary ? undefined : value.proposals?.map(clean),
    generation: value.generation, needsDecision: value.needsDecision,
    reason: value.reason && clean(value.reason), issues: summary ? undefined : value.issues.map(clean),
    batches: { done: value.completed, total: value.batches },
  };
  if (!summary && advisory) {
    // A damaged saved selection must not make the required comparison unreadable.
    try {
      const required = new Set(rows.map(row => row.id));
      const extra = advisory.rows.filter(row => !required.has(row.id));
      result.advisory = {
        active: advisory.active, reason: advisory.reason && clean(advisory.reason),
        rows: extra.map(row => item(row, !!advisory.active)),
        total: extra.length, passed: extra.filter(row => row.passed).length,
      };
    } catch { result.advisory = { rows: [], total: 0, passed: 0, reason: advisoryUnavailable }; }
  }
  return result;
}

export function reviewableSession(session: SessionSummary) {
  return session.origin === 'web' && !session.archived && !session.target && !session.workerSession && !session.fixedName && !session.scratch;
}

/** Bound, display-only cache. A POST always re-reads ownership and the active branch. */
const contexts = new Map<string, {stamp: string; roots: SpecWork[]; enabled: boolean}>();
export async function sessionReviewRoots(session: SessionSummary, fresh = false) {
  const { path, id: sessionId, cwd } = session;
  const file = await stat(path, { bigint: true });
  const stamp = `${file.ino}:${file.ctimeNs}:${file.size}:${sessionId}`;
  const prior = contexts.get(path);
  if (!fresh && prior?.stamp === stamp) return prior;
  const { header, branch, torn } = await readSessionRecord(path);
  if (!header || torn || header.id !== sessionId || header.cwd !== cwd) throw new Error('Unreadable session');
  const view = stateView(branch);
  const enabled = chatModeOf(view).minorModes.includes('spec');
  const trees = activeTrees(view.latest(WORKTREES)?.data);
  const roots: SpecWork[] = trees.length ? trees.map(tree => ({
    root: specRootFor({ cwd, state: () => view }, tree.path), branch: tree.branch,
    target: tree.baseBranch, sessionId,
  })) : [{ root: specRootFor({ cwd, state: () => view }, undefined), sessionId }];
  if (contexts.size >= 128) contexts.delete(contexts.keys().next().value!);
  // History alone can include proposals or omit workers. Only count the net accepted changes
  // from the session's own comparison, never this cache of where to find that comparison.
  const saved = { stamp, roots, enabled };
  contexts.set(path, saved);
  return saved;
}

export type ReviewAction = 'start' | 'retry';
export async function sessionReview(path: string, action?: ReviewAction, summary = false): Promise<SpecReviewStatus> {
  const idle: SpecReviewStatus = { state: 'idle', total: 0, passed: 0, rows: [], canStart: false };
  const unavailable = (reason: string): SpecReviewStatus => ({ state: 'blocked', reason, incomplete: true, total: 0, passed: 0, rows: [], canStart: false });
  try {
    const session = await listedSessionAt(path);
    if (!session || !reviewableSession(session)) return idle;
    const { roots, enabled } = await sessionReviewRoots(session, !!action);
    if (roots.length !== 1) {
      if (!enabled && !roots.some(root => specStatus(root).required)) return idle;
      return unavailable('Finish each worktree separately with the Spec tool.');
    }
    const work = roots[0]!;
    const current = specStatus(work);
    if (!current.landed && !enabled && !current.required) return idle;
    const status = action && !current.landed ? await finishSpec({ ...work, late: true }) : current;
    let extra: Advisory;
    if (!summary) {
      try { extra = (await import('./spec-advisory')).advisoryStatus(work); }
      catch { extra = { rows: [], reason: advisoryUnavailable }; }
    }
    return { ...projectSpecReview(status, work, summary, extra), canStart: !status.landed,
      projectId: summary ? undefined : session.project?.projectId };
  } catch {
    return unavailable('Could not read the current work. Reopen this chat and retry.');
  }
}
