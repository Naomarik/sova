// The rows the page's first list read leaves out (GET /api/sessions?scope=open, lib/summary-diff `inOpenScope`:
// archived chats and helpers' own sessions that aren't live). A place that shows or counts them says so while it
// is on screen (`needArchivedRows(who, true)`, then false when it closes); App reads every row while any place
// needs them, and only the open scope again once none does. Plain and Solid-free.

const needs = new Set<string>();
let listener: ((wanted: boolean) => void) | null = null;

/** App's: told whenever "some place needs the held-back rows" changes, and once now. Until the returned function. */
export function onArchivedRowsWanted(fn: (wanted: boolean) => void): () => void {
  listener = fn;
  fn(needs.size > 0);
  return () => {
    if (listener === fn) listener = null;
  };
}

/** The place `who` shows or counts held-back rows (`on`), or no longer does. */
export function needArchivedRows(who: string, on: boolean): void {
  const before = needs.size > 0;
  if (on) needs.add(who);
  else needs.delete(who);
  const now = needs.size > 0;
  if (now !== before) listener?.(now);
}

/** What the main column shows, as far as held-back rows go (App's routes). */
export interface MainView {
  /** A group's workspace, the projects pages, the organizations pages, the Overseer page, the Agents board, the
      explanations or the resource monitor: each lists, counts or names archived sessions or helpers' own sessions. */
  listsSessions: boolean;
  /** A session route whose row the list held doesn't carry (an archived chat or a helper's session, opened by link or reload). */
  missingSession: boolean;
}

/** Whether the page on screen needs the held-back rows: the session list (a phone's first screen), the overview
    (the server counts what it leaves out) and an open chat the list carries never do. */
export const mainViewNeedsArchived = (v: MainView): boolean => v.listsSessions || v.missingSession;
