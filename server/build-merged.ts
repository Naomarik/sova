import { buildSessionPath, withWorktreePath, type StatechartBuildRow } from "./build-loadout";
import { followRows, sessionRowChanged } from "./list-generation";
import { readWorktreeRefs, worktreeRefsToken, type WorktreeRecord } from "./project-worktrees";
import { idlePeriod, noteTimerWork } from "./idle-readout";

/**
 * Whether a project's coding session (a build) is merged, for the session list's `org.finished`
 * (§app.organizations/org-sessions): the project page's own answer — git's while the branch exists
 * and can be read, else the recorded merge or the branch's removal — read in the background, so a
 * listing never waits on git. Git is asked only when the branch's or its target's ref files moved
 * since the last answer (a stat of Git's own ref files, worktrees.ts gitRefsStamp), so an unmoved branch
 * costs a few stats and no Git run; refs that can't be stamped (a reftable store), and a read that
 * failed (a passing Git hiccup: a lock, a busy disk), are asked again at most every BUILD_TTL_MS. Until git has answered once, the list says what the build's statechart recorded;
 * a Merge Branch here updates it at once. When an answer changes what the list shows, the build's row
 * is told (sessionRowChanged), so a listing that keeps rows builds that one again.
 *
 * What is seen: each call (a listing building the row) and each `sweepBuildRefs` (the list's own stat
 * sweep) compares the stamps; a move starts one refs-only read (no `git status`).
 */
export const BUILD_TTL_MS = idlePeriod(30_000);

type Reading = { merged: boolean; branch: boolean; error?: string };
type Located = StatechartBuildRow & { worktree: WorktreeRecord };
type Reader = (row: Located, root: string) => Promise<Reading>;
type Stamper = (row: Located, root: string) => string | null;

const realReader: Reader = (row, root) => readWorktreeRefs(row.worktree, root);
const realStamper: Stamper = (row, root) => worktreeRefsToken(row.worktree, root);
let reader: Reader = realReader;
let stamper: Stamper = realStamper;

/** Each build's last answer: `token` the ref stamp it was read at (null: unstampable, `at` decides); `failed`: git
    couldn't answer, so `at` decides too. */
const known = new Map<string, { merged: boolean; at: number; token?: string | null; failed?: true }>();
const reading = new Set<string>();
/** Where each build's worktree is (located once per branch: an adopted one's from its conversation, else beside the
    repository's top), with the root its listing gave: what a sweep re-stamps. */
const located = new Map<string, { row: Located; root: string; recorded: boolean }>();

/** Counters for the idle read-out: Git reads started, and stamp checks that found nothing moved. */
export const buildMergedStats = { reads: 0, unmoved: 0, locates: 0 };

const recorded = (row: Pick<StatechartBuildRow, "merged" | "branchDeleted">): boolean => !!row.merged || !!row.branchDeleted;

/** What the list shows for the build now. */
const shown = (sessionId: string, rec: boolean): boolean => known.get(sessionId)?.merged ?? rec;

function settle(sessionId: string, merged: boolean, at: number, token: string | null | undefined, rec: boolean, failed = false): void {
  const before = shown(sessionId, rec);
  known.set(sessionId, { merged, at, token, ...(failed ? { failed: true as const } : {}) });
  if (before !== merged) {
    const path = buildSessionPath(sessionId);
    if (path) sessionRowChanged(path);
  }
}

/** Ask git (refs only) for one located build, unless a read of it is running. */
function readNow(loc: Located, root: string, token: string | null, now: number): void {
  const id = loc.sessionId;
  if (reading.has(id)) return;
  reading.add(id);
  buildMergedStats.reads++;
  noteTimerWork("build merged read");
  const rec = recorded(loc);
  void reader(loc, root)
    .then(
      (r) => settle(id, r.branch && !r.error ? r.merged : r.merged || rec, now, token, rec, !!r.error),
      () => settle(id, rec, now, token, rec, true),
    )
    .finally(() => reading.delete(id));
}

/** Read again when the stamp moved (or, unstampable or failed, the last answer is BUILD_TTL_MS old). */
function check(loc: Located, root: string, now: number): void {
  const had = known.get(loc.sessionId);
  const token = stamper(loc, root);
  const due = !had || (had.failed && now - had.at >= BUILD_TTL_MS) || (token === null ? had.token !== null || now - had.at >= BUILD_TTL_MS : had.token !== token);
  if (due) readNow(loc, root, token, now);
  else buildMergedStats.unmoved++;
}

export function buildMerged(row: StatechartBuildRow, root: string | null, now = Date.now()): boolean {
  const w = row.worktree;
  if (!w) return false; // it runs in the project root: nothing to merge
  const rec = recorded(row);
  if (root && !reading.has(row.sessionId)) {
    const loc = located.get(row.sessionId);
    if (loc && loc.row.worktree.branch === w.branch && loc.root === root) {
      // The statechart's facts as the listing has them now (a merge or removal recorded since); the path stays.
      loc.row = { ...row, worktree: { ...w, path: loc.row.worktree.path } } as Located;
      loc.recorded = rec;
      check(loc.row, root, now);
    } else {
      reading.add(row.sessionId);
      buildMergedStats.locates++;
      noteTimerWork("build merged locate");
      void withWorktreePath(row, root)
        .then((r) => {
          reading.delete(row.sessionId);
          if (!r) return settle(row.sessionId, rec, now, undefined, rec);
          located.set(row.sessionId, { row: r, root, recorded: rec });
          check(r, root, now);
        })
        .catch(() => {
          reading.delete(row.sessionId);
          settle(row.sessionId, rec, now, undefined, rec);
        });
    }
  }
  return shown(row.sessionId, rec);
}

/** Every build a listing has located: its stamps compared again, a moved one read (the list's stat sweep calls it, so
    a row the list keeps still follows its branch). Stats only while nothing moved. */
export function sweepBuildRefs(now = Date.now()): void {
  for (const [id, loc] of located) if (!reading.has(id)) check(loc.row, loc.root, now);
}

// Coding rows are told by event from here on: a listing that keeps rows runs this sweep at its start (stats only while
// nothing moved), so a build merged outside Sova with no listing in between still rebuilds its row.
followRows("coding", () => sweepBuildRefs());

/** Merge Branch just ran (or git was read elsewhere): the list knows now. `token`: the ref stamp taken before that
    read (worktreeRefsToken), so the list asks again only once the refs move; without one it asks once more. */
export function noteBuildMerged(sessionId: string, merged: boolean, now = Date.now(), token?: string | null): void {
  settle(sessionId, merged, now, token, located.get(sessionId)?.recorded ?? false);
}

/** Tests: a fresh process, and git's stand-in. */
export function resetBuildMerged(): void {
  known.clear();
  reading.clear();
  located.clear();
  reader = realReader;
  stamper = realStamper;
}
export function setBuildReader(r: Reader): void {
  reader = r;
}
export function setBuildStamper(s: Stamper | null): void {
  stamper = s ?? realStamper;
}
