// Dropping a sidebar row on the drop overlay's Archive tile archives it (§app.session-list/drop-overlay).
// What the drag may do is decided once, when it starts. Pure, so it runs under `tsx --test`;
// Sidebar.tsx does the archive.

import type { SessionSummary } from "../../shared/protocol";
import { isTopSession, listedWithLocalProject } from "./regions";
import { archiveBlockReason, type ArchivableSession } from "./archive-block";

/**
 * What a drop on the Archive tile would do with this row. `none`: nothing at all, and nothing
 * shown — an archived row (even one a TUI keeps on top), or an external one the Archive region
 * already lists, is already where the gesture would put it. `blocked`: the rules refuse it, and `reason` is
 * archiveBlockReason's own words.
 */
export type ArchiveDrag = { kind: "archive" } | { kind: "blocked"; reason: string } | { kind: "none" };

export function archiveDragOf(s: ArchivableSession & { scratch?: boolean }): ArchiveDrag {
  // A scratch session is never archived (§app.session-list/scratch): the drop overlay shows no Archive tile for it.
  if (s.scratch || s.archived || !isTopSession(s)) return { kind: "none" };
  const reason = archiveBlockReason(s);
  return reason ? { kind: "blocked", reason } : { kind: "archive" };
}

/**
 * Why the drop overlay's Archive tile can't take this row, or null when it archives. Blocked:
 * archiveBlockReason's own words. Nothing to do: an archived row, or an external one the Archive
 * region already lists, is already where the gesture would put it.
 */
export function archiveTileReason(drag: ArchiveDrag, archived: boolean | undefined): string | null {
  if (drag.kind === "archive") return null;
  if (drag.kind === "blocked") return `Can't archive: ${drag.reason}`;
  return archived ? "Already archived." : "Already in the Archive.";
}

/**
 * What a drop that archived says, and whether it offers Undo. A never-sent session (no user
 * message, no stored draft) isn't archived at all: the server deletes the file instead
 * (`archiveSession`, server/sessions-index.ts), so there is nothing an Undo could bring back.
 * `deleted`: the session is gone from the list after the archive.
 */
export function archivedDropToast(deleted: boolean, project?: string | null, notCompressed?: boolean): { text: string; undo: boolean } {
  if (deleted) return { text: "Deleted. It had no messages, so there was nothing to archive.", undo: false };
  // An organization's session never enters the Archive: it goes to its group's Done list in its project.
  const where = project ? `Archived. Find it in ${project}, under Done.` : "Archived. Find it under Archive.";
  // Archive compresses the chat before it answers; when it couldn't yet, the background pass does (§app.session-list/archive-compression).
  return { text: notCompressed ? `${where} ${NOT_COMPRESSED_YET}` : where, undo: true };
}

/** What an Archive adds when its chat couldn't be compressed yet. */
export const NOT_COMPRESSED_YET = "It couldn't be compressed yet; Sova tries again in the background.";

/** What Undo (or Unarchive) says: a session that goes back to a project names it (`unarchivedProjectOf`), the rest go back
    to Folders. */
export const unarchivedToast = (project?: string | null): string => (project ? `Moved back to ${project}.` : "Moved back to Folders.");

/** The project an org or project row's unarchive toast names (it goes back there), or null for an ordinary session (a
    session only in a project's folder is one). */
export const orgProjectOf = (s: Pick<SessionSummary, "org" | "project">): string | null =>
  s.org ? (s.org.projectId ? s.org.projectName || "its project" : s.org.orgName || s.org.orgId) : s.project && s.project.kind !== "folder" ? s.project.projectName || "its project" : null;

/** The project an unarchive toast names: an org or project row's (`orgProjectOf`), or, for a session in the folder of a
    project of this computer (`here`: not a mesh peer's row), that project, since it goes back to the project's block and
    not to Folders (§app.session-list/regions-top-and-archive). Null: it goes back to Folders. */
export const unarchivedProjectOf = (s: Pick<SessionSummary, "org" | "project" | "folderOrg">, here: boolean): string | null =>
  orgProjectOf(s) ?? (listedWithLocalProject({ ...s, archived: false }, here) ? s.project!.projectName || "its project" : null);

/** The project an archive toast names: an org session's, which goes to its group's Done; null for every other session,
    a standalone project's build included (it goes to the Archive, §app.projects/list). */
export const archivedProjectOf = (s: Pick<SessionSummary, "org" | "project">): string | null => (s.org ? orgProjectOf(s) : null);

/** What a drop on a refused Archive tile says as a toast, or null when it archives (or does nothing). */
export function blockedDropSentence(drag: ArchiveDrag): string | null {
  return drag.kind === "blocked" ? `Can't archive this session: ${drag.reason}.` : null;
}
