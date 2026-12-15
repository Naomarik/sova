// One-session writes that more than one surface offers (the session pane, the Agents board): the
// request, and the one sentence it ends with.

import type { SessionSummary } from "../../shared/protocol";
import { createSignal } from "solid-js";
import { deleteAllScratchSessions, deleteScratchSession, regenerateSessionTitle, setSessionArchived, setSessionTitle } from "./api";
import { regenerateTitle } from "./auto-title";
import { archivedDropToast, unarchivedToast } from "./drag-archive";
import { quoted } from "./session-groups";
import { DELETE_UNCONFIRMED, deleteAllText, deletedText, deleteFailedText, SCRATCH_DELETED_EVENT, type ScratchDeleted } from "./scratch";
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

/** Archive or unarchive one session; says what happened, and resolves whether it landed. */
export async function archiveSession(path: string, archived: boolean, project?: string | null): Promise<boolean> {
  try {
    const res = await setSessionArchived(path, archived);
    // `project`: an organization's session, which goes to its group's Done list in that project, not the Archive.
    // `deleted`: an empty husk was deleted instead, and the toast says so.
    const done = archived ? archivedDropToast(!!res.deleted, project, !!res.notCompressed).text : unarchivedToast(project);
    toast(done);
    announce(done);
    return true;
  } catch (err) {
    toast(`Couldn't ${archived ? "archive" : "unarchive"} this session. ${(err as Error).message}`);
    return false;
  }
}

/** The scratch sessions whose Delete is in flight: every Delete of one is pending until the server answers. */
const [deleting, setDeleting] = createSignal<ReadonlySet<string>>(new Set());
export const deletingScratch = (path: string): boolean => deleting().has(path);
const markDeleting = (path: string, on: boolean) =>
  setDeleting((d) => {
    const next = new Set(d);
    if (on) next.add(path);
    else next.delete(path);
    return next;
  });

/** Tells the page these scratch sessions are gone (App leaves one that is open, and reads the list again). */
const sayDeleted = (gone: ScratchDeleted) => void window.dispatchEvent(new CustomEvent<ScratchDeleted>(SCRATCH_DELETED_EVENT, { detail: gone }));

/**
 * Delete one scratch session, at once and for good (no confirm, no undo). The toast comes only once the server says it
 * deleted it; a refusal says its reason, never nothing. Resolves whether it went.
 */
export async function deleteScratch(s: Pick<SessionSummary, "id" | "path" | "title">): Promise<boolean> {
  if (deletingScratch(s.path)) return false;
  markDeleting(s.path, true);
  try {
    // Said only once the server names this very id as deleted.
    const r = await deleteScratchSession(s.path);
    if (r.deletedId !== s.id) throw new Error(DELETE_UNCONFIRMED);
    const done = deletedText(s.title);
    toast(done);
    announce(done);
    sayDeleted({ paths: [s.path], ids: [] });
    return true;
  } catch (err) {
    const said = deleteFailedText(s.title, (err as Error).message || "Unknown error.");
    toast(said);
    announce(said);
    return false;
  } finally {
    markDeleting(s.path, false);
  }
}

/** Delete All on the Scratch heading, after its confirm: says how many went and each one left, with why. */
export async function deleteAllScratch(): Promise<boolean> {
  try {
    const r = await deleteAllScratchSessions();
    const said = deleteAllText(r);
    toast(said);
    announce(said);
    // The server names what it deleted by id: App matches the open session by its id.
    sayDeleted({ paths: [], ids: r.deletedIds });
    return true;
  } catch (err) {
    // The server may have deleted some before the answer was lost: read the list again rather than say nothing went.
    const said = `Couldn't finish deleting the scratch sessions. ${(err as Error).message}`;
    toast(said);
    announce(said);
    sayDeleted({ paths: [], ids: [] });
    return false;
  }
}
