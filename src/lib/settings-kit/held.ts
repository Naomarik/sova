/**
 * Gate G4 (held.ts): an own-confirm form's hold — createHeld(form) and its Held/HeldWait surface (moved here from
 * form.ts by item 151, so the shared page chunk carries none of this; held-state.ts holds the per-form slot form.ts
 * registers and closes). One hold per form: the page and the proof that share a form share its hold, with the form's
 * own lock.
 */
import type { FormBinding, SaveOutcome } from "../../../shared/settings-kit";
import { HELD, type Held, type HeldWait } from "./held-state";

export type { Held, HeldWait } from "./held-state";

export function createHeld(form: FormBinding<any>): Held {
  const entry = HELD.get(form);
  if (!entry) throw new Error(`settings kit: ${form.label} saves ${form.saves}: only an own-confirm form made by createForm has a hold`);
  if (entry.hold) return entry.hold;
  const { cells, locked } = entry;
  const open = cells.cell(false);
  const said = cells.cell<readonly string[] | null>(null);
  const waits = (): HeldWait | null => {
    if (!form.loaded()) return "not-loaded";
    if (form.saving()) return "busy";
    if (locked()) return "locked";
    if (!form.dirty()) return "clean";
    if (form.problem() !== null) return "invalid";
    return null;
  };
  const hold: Held & { close(): void } = {
    form,
    /** The form's own discard and reset call it: the confirm closes and what it said goes. Not on `Held`. */
    close() {
      open.set(false);
      said.set(null);
    },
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
      if (!cells.untracked(open.get)) throw new Error(`settings kit: ${form.label}'s confirm isn't open: begin() first`);
      const lock = cells.untracked(locked);
      if (lock) {
        open.set(false);
        return { status: "refused", message: lock, partial: false };
      }
      const w = cells.untracked(waits);
      if (w !== null && w !== "locked") return { status: "skipped", why: w };
      const out = await entry.save();
      if (out.status === "saved") {
        open.set(false);
        said.set(out.notes);
      } else if (out.status === "refused" && cells.untracked(locked)) open.set(false);
      return out;
    },
    // An edit after a landed save makes what it said old news.
    said: () => (form.dirty() ? null : said.get()),
    discard() {
      form.discard(); // closes this hold too
    },
  };
  entry.hold = hold;
  return hold;
}
