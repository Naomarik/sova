// Scratch sessions: throwaway chats that run in an empty folder of Sova's own, never archived, deleted only by hand
// (POST /api/sessions/delete, POST /api/sessions/delete-scratch). The sentences every refusal answers with, shared by
// the server's routes and the page, which shows them as they come.

/** Delete of a chat that isn't scratch (409): the route deletes scratch sessions only. */
export const SCRATCH_ONLY = "Only scratch sessions can be deleted this way.";
/** Delete while its agent is mid-reply, a helper works, or a shell-mode command runs (409); the page's disabled Delete says it too. */
export const SCRATCH_WORKING = "The agent is working. Stop it first.";
/** Delete while it is open in a terminal (409). */
export const SCRATCH_IN_TERMINAL = "It is open in a terminal. Close it there first.";
/** Archive of a scratch session, by anyone: the Archive route, the Overseer's sova_archive, every other archiver (409). */
export const SCRATCH_NO_ARCHIVE = "That is a scratch session: only you delete scratch sessions, and they are never archived.";
/** A scratch session put in a group (409): Move to Group is disabled for it. */
export const SCRATCH_NO_GROUP = "Scratch sessions stay in Scratch.";
/** A scratch session moved to another computer (409). */
export const SCRATCH_NO_MOVE = "A scratch session stays on this computer.";
/** POST /api/sessions with scratch and a target (400). */
export const SCRATCH_LOCAL_ONLY = "A scratch session runs on this computer.";

/** The minor modes a new scratch session never starts with; every other one (vis, memory) stays as its start left it. */
export const SCRATCH_MINORS_OFF: readonly string[] = ["align", "spec"];

/**
 * What a new scratch session's modes change to, after the default or a named profile was applied and before its first
 * message: normal (Delegate, or any other major mode, off) and align and spec off, the rest kept in order. `{}` when it
 * is so already; the caller pins the chat's modes either way, so a later change of the default never moves them.
 */
export function scratchModePatch<M extends string>(now: { mode: string; minorModes: readonly M[] }): { mode?: "normal"; minorModes?: M[] } {
  const minors = now.minorModes.filter((m) => !SCRATCH_MINORS_OFF.includes(m));
  return {
    ...(now.mode !== "normal" ? { mode: "normal" as const } : {}),
    ...(minors.length !== now.minorModes.length ? { minorModes: minors } : {}),
  };
}
