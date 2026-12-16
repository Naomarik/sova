import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { resolveSessionPath } from './paths';
import { listSessions } from './sessions-index';
import { activateSpec, recoverSpec } from './spec-readiness';
import { reviewableSession, sessionReviewRoots } from './spec-review-status';
import { recoverWorktreeReviews } from './spec-worktree-gate';
import { writeJsonStore } from './state-file';
import { stateRoot } from './state-root';

/** Before queue recovery. Open legacy sessions have no reliable baseline: never backdate today's
 * files. Draft-only and detached approvals are checked independently at the worktree/queue gates. */
export async function recoverSessionReviews() {
  recoverSpec();
  const stamp = join(stateRoot(), 'spec-session-migration-v1.json');
  if (existsSync(stamp)) return;
  let unavailable = 0;
  for (const session of await listSessions()) {
    if (!reviewableSession(session)) continue;
    try {
      if (resolveSessionPath(session.path) !== session.path) throw new Error('Session unavailable');
      await recoverWorktreeReviews(session);
      const { enabled, roots } = await sessionReviewRoots(session, true);
      if (!enabled) continue;
      for (const work of roots) {
        const result = await activateSpec({ ...work, late: true });
        if (!result.epoch) throw new Error('Spec state unavailable');
      }
    } catch {
      // Older open chats may name retired folders. Never count missing evidence as review.
      unavailable++;
    }
  }
  if (unavailable) console.warn(`[spec] ${unavailable} open chats could not be read. Reopen them to check their work.`);
  writeJsonStore(stamp, { unavailable, at: Date.now() }, { mode: 0o600, durable: true });
}
