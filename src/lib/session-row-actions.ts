/**
 * What a page listing sessions in place of a chat (the Agents board, a project's Sessions tab) gets from the app
 * shell for its rows' controls: the Session details pane beside that page, and the list's own refresh. App owns the
 * pane; the page only asks for it. Types only.
 */
export interface SessionRowActions {
  /** The session whose Session details pane is open beside this page, if any. A getter: reading it tracks. */
  readonly detailsPath: string | null;
  /** The row's Session details button and its menu's Session Details: the pane in place, on its Session tab; that
      session's own button closes it, another row's switches it. */
  onOpenDetails(path: string): void;
  /** A team chip: that session's pane in place, on its Agents tab (never closes it). */
  onOpenAgents(path: string): void;
  /** The menu's Open Subagents: opens the chat, then its pane on the Agents tab. */
  onOpenSubagents(path: string): void;
  /** The session list's refetch, after a rename, a new title or a group move of the session at `path` (another
      host's: that host's list is read again too). */
  onRefresh(path?: string): void;
  /** An Archive or Unarchive landed. */
  onArchiveChanged(path: string, archived: boolean): void;
}
