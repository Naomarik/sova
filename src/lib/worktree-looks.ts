import { createEffect, createMemo, on } from "solid-js";

/**
 * When a chat's worktree rows are read again (§chat.worktrees/dirty-freshness): a look, or a new readiness answer.
 */

/** Opening the Worktrees window is a look: it opens, and the rows are read again (the server re-reads an idle chat's
    trees, hand edits included, whose answer is 10 s old; that shows when it lands). */
export function openWorktreesWindow(open: (on: true) => void, reload: (() => void) | undefined): void {
  open(true);
  reload?.();
}

/** Each new readiness answer for the chat (a look's re-read, a commit the feed's watch saw) reloads its worktree
    rows. Compared as JSON, so only a changed answer reloads (the row object is rebuilt on every list frame). Call it
    inside a reactive owner (a component). */
export function reloadOnReadiness(readiness: () => unknown, reload: () => void): void {
  const seen = createMemo(() => JSON.stringify(readiness() ?? null));
  createEffect(on(seen, () => reload(), { defer: true }));
}
