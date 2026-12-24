// A chat marked a branch done, for the event stream (§app.events/names `branch.marked`). server/merge-readiness.ts tells
// it once per mark that stands; with no listener this is one empty-set check.
export interface BranchMarked {
  /** The chat's session id and path. */
  id: string;
  path: string;
  /** The project's root. */
  project: string;
  branch: string;
  commit: string;
}

const listeners = new Set<(m: BranchMarked) => void>();

export function onBranchMarked(fn: (m: BranchMarked) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function emitBranchMarked(m: BranchMarked): void {
  for (const fn of [...listeners]) {
    try {
      fn(m);
    } catch {
      // a listener never undoes a mark
    }
  }
}
