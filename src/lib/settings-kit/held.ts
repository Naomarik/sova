/**
 * The Settings kit's edit held for its screen's own confirm (gate G4): a form whose settings save `own-confirm`
 * (shared/settings/declare.ts), such as Merge Queue's project-file values, which land as one commit on the project's
 * target. Save Changes never writes it (settings-draft.ts `joinHold` puts it in the close-hold, not the footer). The
 * screen draws its own confirm, with its own words for what will happen; this keeps only the steps:
 * - `begin` opens the confirm when the form has edits, none of them red, nothing locks it and no save runs;
 * - `confirm` sends the form's own save (form.ts: read afresh, rebase, write), the same function the proof calls (R2);
 *   what the server answers is the outcome, its refusal in its own words (an uncommitted edit in the project folder),
 *   its notes when it saved ("Committed…", "Waits for the check…", "Opened a pull request…");
 * - `cancel` closes it and keeps the edits.
 * A red value (a time limit that isn't one: the form's own rule or its `check`) never opens it and is never sent. A
 * lock the screen reads (FormOptions `locked`: an uncommitted edit, a save already waiting) closes it and sends
 * nothing. No DOM, no Solid: the cells are the form's kind.
 *
 * A link the save opens (Merge Queue's Open PR / Open MR) has no place in the contract's answer (`WriteAnswer` carries
 * notes only; the main chat's ruling keeps the freeze): the screen's own FormSpec keeps it in its closure, from the
 * answer its `write` reads, and draws it beside `said()`.
 */
import type { FormBinding, SaveOutcome } from "../../../shared/settings-kit";
import type { Cells } from "./cells";

/** Why the confirm can't open now. */
export type HeldWait = "not-loaded" | "clean" | "invalid" | "locked" | "busy";

export interface Held {
  /** The confirm is open, and still could be sent. */
  confirming(): boolean;
  /** Why it can't open (or be sent) now, or null when it can. */
  waits(): HeldWait | null;
  /** Open the confirm; false, and nothing opens, while it waits. */
  begin(): boolean;
  /** Close it; the edits stay. */
  cancel(): void;
  /** Send the form's save. Saved: the confirm closes and `said` holds the server's notes. Refused: it stays open. */
  confirm(): Promise<SaveOutcome>;
  /** What the last save that landed said, until the next edit or confirm. */
  said(): readonly string[] | null;
}

export function createHeld(form: FormBinding<any>, cells: Cells, opts: { locked?(): string | null } = {}): Held {
  if (form.saves !== "own-confirm") throw new Error(`settings kit: ${form.label} saves ${form.saves}: only an own-confirm form waits for its screen's confirm`);
  const open = cells.cell(false);
  const said = cells.cell<readonly string[] | null>(null);
  const lock = (): string | null => opts.locked?.() ?? null;
  const waits = (): HeldWait | null => {
    if (!form.loaded()) return "not-loaded";
    if (form.saving()) return "busy";
    if (lock()) return "locked";
    if (!form.dirty()) return "clean";
    if (form.problem() !== null) return "invalid";
    return null;
  };
  return {
    confirming: () => open.get() && (waits() === null || form.saving()),
    waits,
    begin() {
      if (cells.untracked(waits) !== null) return false;
      said.set(null);
      open.set(true);
      return true;
    },
    cancel() {
      open.set(false);
    },
    async confirm(): Promise<SaveOutcome> {
      const w = cells.untracked(waits);
      if (w === "locked") {
        open.set(false);
        return { status: "refused", message: cells.untracked(lock)!, partial: false };
      }
      if (w !== null) return { status: "skipped", why: w };
      const out = await form.save();
      if (out.status === "saved") {
        open.set(false);
        said.set(out.notes);
      }
      return out;
    },
    // An edit after a landed save makes what it said old news.
    said: () => (form.dirty() ? null : said.get()),
  };
}
