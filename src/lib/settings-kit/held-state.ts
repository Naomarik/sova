/**
 * Kit-internal (item 151 trim, same idea as action-state.ts): the one hold slot each own-confirm form keeps, and the
 * Held/HeldWait types, kept out of form.ts so the shared page chunk carries none of createHeld's implementation (a
 * screen that saves by its own confirm imports createHeld from src/lib/settings-kit/held.ts; form.ts only registers
 * its own-confirm form's slot and closes its hold on discard/reset). No DOM, no Solid.
 */
import type { SaveOutcome } from "../../../shared/settings-kit";
import type { Cells } from "./cells";

/** Why the confirm can't open now. */
export type HeldWait = "not-loaded" | "clean" | "invalid" | "locked" | "busy";

/**
 * An own-confirm form's hold (gate G4; held.ts says how a screen uses it). One per form: the page and the proof that
 * share a form share its hold, with the form's own lock.
 */
export interface Held {
  readonly form: FormStatus;
  /** The confirm is open, and still could be sent. */
  confirming(): boolean;
  /** Why it can't open (or be sent) now, or null when it can. */
  waits(): HeldWait | null;
  /** Open the confirm; false, and nothing opens, while it waits. */
  begin(): boolean;
  /** Close it; the edits stay. */
  cancel(): void;
  /**
   * Send the form's save, only while the confirm is open (otherwise it throws: a stray handler can't commit). Locked
   * meanwhile: closed, refused in the lock's words, nothing sent. Saved: closed, `said` holds the server's notes.
   * Refused or failed: it stays open.
   */
  confirm(): Promise<SaveOutcome>;
  /** What the last save that landed said, until the next edit or confirm. */
  said(): readonly string[] | null;
  /** Discard: the edits go and the confirm closes, so a new edit never finds it open (the close-hold's discard). */
  discard(): void;
}

import type { FormStatus } from "../../../shared/settings-kit";

/** One own-confirm form's cells and save, with its hold once createHeld makes it. */
export interface HeldSlot {
  save: () => Promise<SaveOutcome>;
  locked: () => string | null;
  cells: Cells;
  hold?: Held & { close(): void };
}

/** Each own-confirm form's slot, by its binding. */
export const HELD = new WeakMap<object, HeldSlot>();

/** Closes an own-confirm form's hold when the form discards or resets (its edits left). */
export const closeHeld = (form: object): void => {
  HELD.get(form)?.hold?.close();
};
