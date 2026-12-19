/**
 * The Settings kit's edit held for its screen's own confirm (gate G4): a form whose settings save `own-confirm`
 * (shared/settings/declare.ts), such as Merge Queue's project-file values, which land as one commit on the project's
 * target. Save Changes never writes it (settings-draft.ts `joinHold` puts it in the close-hold, not the footer). The
 * screen draws its own confirm, with its own words for what will happen; this keeps only the steps:
 * - `begin` opens the confirm when the form has edits, none of them red, nothing locks it and no save runs;
 * - `confirm` sends the form's own save (form.ts: read afresh, rebase, write), the same function the proof calls (R2);
 *   what the server answers is the outcome, its refusal in its own words (an uncommitted edit in the project folder),
 *   its notes when it saved ("Committed…", "Waits for the check…", "Opened a pull request…");
 * - `cancel` closes it and keeps the edits; `discard` drops the edits and closes it (the close-hold's discard).
 * The hold is the only way the write goes out: an own-confirm form's public `save` sends nothing, `confirm` sends
 * only while the confirm is open, and the lock is the form's own (FormOptions `locked`), checked inside its save, so
 * every caller is refused in its words. One hold per form, made by `createHeld(form)`; the page and the proof share it.
 * A red value (a time limit that isn't one: the form's own rule or its `check`) never opens it and is never sent. A
 * lock the screen reads (FormOptions `locked`: an uncommitted edit, a save already waiting) disables the fields,
 * closes the confirm and sends nothing. No DOM, no Solid: the cells are the form's kind.
 *
 * A link the save opens (Merge Queue's Open PR / Open MR) has no place in the contract's answer (`WriteAnswer` carries
 * notes only; the main chat's ruling keeps the freeze): the screen's own FormSpec keeps it in its closure, from the
 * answer its `write` reads, and draws it beside `said()`.
 */
export { createHeld, type Held, type HeldWait } from "./form";
