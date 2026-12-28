import type { HEntry, HookCtx } from "../shared/harness";
import { CARD_NOTE_MESSAGE } from "../shared/transcript-cards";

// The transcript cards' note (§chat.transcript-cards/answering), rendered for a chat's note hook. Its
// own module, importing only shared/, so the chat's loadout loads it without the card store.

/** When the last card note on the branch was given (the next note says only what came after it). */
export function lastCardNoteAt(branch: readonly HEntry[]): string | null {
  for (let i = branch.length - 1; i >= 0; i--) {
    const h = branch[i]!;
    if (h.kind === "note" && !h.inMessage && h.noteType === CARD_NOTE_MESSAGE) return h.at ?? null;
  }
  return null;
}

/** The type of a note of an extension's failed answer queued into a running turn (server/ready-ask-live.ts), before its id. */
export const READY_NOTE = "sova-ready-note:";
const HELD_MAX = 20;
/** The ids of the newest of those on the branch: what a Stop kept from its step isn't among them. */
export const readyNotesOn = (branch: readonly HEntry[]): string[] =>
  branch.flatMap((h) => (h.kind === "note" && !h.inMessage && h.noteType?.startsWith(READY_NOTE) ? [h.noteType.slice(READY_NOTE.length)] : [])).slice(-HELD_MAX);

/** The note's render for a chat: the answers given at once since the last note on its branch. */
export const cardNoteRender =
  (ask: (sessionId: string, since: string | null, holds: string[]) => Promise<string | null>) =>
  (ctx: HookCtx): Promise<string | null> =>
    // A server that knows no such ask (older code) answers an error: no note, never a failed turn.
    ask(ctx.sessionId, lastCardNoteAt(ctx.branch()), readyNotesOn(ctx.branch())).catch(() => null);
