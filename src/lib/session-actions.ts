// One-session writes that more than one surface offers (the session pane, the Agents board): the
// request, and the one sentence it ends with.

import type { SessionSummary } from "../../shared/protocol";
import { regenerateSessionTitle, setSessionArchived, setSessionTitle } from "./api";
import { regenerateTitle } from "./auto-title";
import { archivedDropToast, unarchivedToast } from "./drag-archive";
import type { ArchiveMutation } from "./optimistic-archive";
import { quoted } from "./session-groups";
import { announce, toast } from "./ui-state";

/**
 * Rename a session in Sova, or clear its title with `null` so the derived one comes back.
 * Resolves `undefined` when there is nothing to write (the same title back, or clearing a session
 * that has no title of its own — no `originalTitle` means nothing is overriding anything), else
 * whether the write landed. Says what happened either way.
 */
export async function renameSession(s: Pick<SessionSummary, "path" | "title" | "originalTitle">, title: string | null): Promise<boolean | undefined> {
  if (title === s.title || (title === null && s.originalTitle === undefined)) return undefined;
  try {
    await setSessionTitle(s.path, title);
    const done = title ? `Renamed to ${quoted(title)}.` : `Title cleared. Back to ${quoted(s.originalTitle ?? s.title)}.`;
    toast(done);
    announce(done);
    return true;
  } catch (err) {
    toast(`Couldn't rename this session. ${(err as Error).message}`);
    return false;
  }
}

/**
 * Regenerate Title, from a session menu or the open session's head: one AI rename, its keyed toast
 * with Undo (lib/auto-title), then `refresh` so the row shows the outcome.
 */
export const regenerateSessionTitleNow = (s: Pick<SessionSummary, "path" | "title" | "titleBy" | "originalTitle">, refresh: () => void) =>
  regenerateTitle(s, { post: regenerateSessionTitle, rename: setSessionTitle, toast, announce, refresh });

/** App's optimistic archive (lib/optimistic-archive): the row moves now, and the mutation settles it once the server
    answers. */
export type ArchiveStart = (path: string, archived: boolean) => ArchiveMutation;

/** What an archive with Undo needs of the session (lib/drag-overlay's DragInfo carries both, as do the keys). */
export interface UndoableArchive {
  path: string;
  /** The project the archive toast names: an org session's only (drag-archive's `archivedProjectOf`). */
  archivedProject: string | null;
  /** The project the Undo toast names (drag-archive's `unarchivedProjectOf`). */
  orgProject: string | null;
}

/**
 * Archive one session with Undo: the sidebar's drop on Archive, the archive key and the palette's Archive. The row
 * moves at once; the toast says where it went and offers Undo (keyed, so only the latest Undo is on screen). A
 * never-sent session is deleted instead, and its toast offers none. Resolves whether it landed.
 */
export async function archiveWithUndo(d: UndoableArchive, start: ArchiveStart): Promise<boolean> {
  const mutation = start(d.path, true);
  let deleted: boolean;
  try {
    // A never-sent session is deleted rather than archived (lib/drag-archive); the answer says which.
    deleted = !!(await setSessionArchived(d.path, true)).deleted;
  } catch (err) {
    mutation.rollback();
    const failed = `Couldn't archive this session. ${(err as Error).message}`;
    toast(failed);
    announce(failed);
    return false;
  }
  mutation.commit(deleted);
  const done = archivedDropToast(deleted, d.archivedProject);
  toast(done.text, done.undo ? { key: "archive-undo", action: { label: "Undo", run: () => void undoArchive(d.path, d.orgProject, start) } } : undefined);
  announce(done.text);
  return true;
}

/** Undo (or Unarchive) of an archive with Undo: the row comes back at once, and the toast names where. */
export async function undoArchive(path: string, org: string | null, start: ArchiveStart): Promise<boolean> {
  const mutation = start(path, false);
  try {
    await setSessionArchived(path, false);
  } catch (err) {
    mutation.rollback();
    const failed = `Couldn't unarchive this session. ${(err as Error).message}`;
    toast(failed);
    announce(failed);
    return false;
  }
  mutation.commit();
  const done = unarchivedToast(org);
  toast(done);
  announce(done);
  return true;
}

/** Archive or unarchive one session; says what happened, and resolves whether it landed. */
export async function archiveSession(path: string, archived: boolean, project?: string | null): Promise<boolean> {
  try {
    const res = await setSessionArchived(path, archived);
    // `project`: an organization's session, which goes to its group's Done list in that project, not the Archive.
    // `deleted`: an empty husk was deleted instead, and the toast says so.
    const done = archived ? archivedDropToast(!!res.deleted, project).text : unarchivedToast(project);
    toast(done);
    announce(done);
    return true;
  } catch (err) {
    toast(`Couldn't ${archived ? "archive" : "unarchive"} this session. ${(err as Error).message}`);
    return false;
  }
}
