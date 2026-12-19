/**
 * The one maker of a FactBinding. A declared fact is read-only: its line comes from the server over the
 * page's transport (a store's read, or a probe). `read` returns what the fact says now as text (null
 * when it has nothing to say); `createFact` starts the read at once and keeps its state in cells, so the
 * page (Solid signals) redraws from "Reading…" to the text or the error, and the proof and the tests
 * read the same code with plain cells. Loading again (a Retry, a fresh probe) is `reload()`.
 *
 * FactBinding (shared/settings-kit/field.ts) carries no brand: the contract is frozen and belongs to
 * Kit's lead, so branding it would change shared/settings-kit; this is the one maker by convention, as
 * createForm is for a form. A read that answers after a newer reload is ignored.
 */
import type { FactBinding, Transport } from "../../../shared/settings-kit";
import type { Fact } from "../../../shared/settings/declare";
import type { Cells } from "./cells";

/** What a fact says now: its line, or null when it has none. */
export type FactRead = (t: Transport) => Promise<string | null>;

/** A fact binding and the way to read it again. */
export interface FactHandle extends FactBinding {
  reload(): Promise<void>;
}

export function createFact(decl: Fact, read: FactRead, transport: Transport, cells: Cells): FactHandle {
  const text = cells.cell<string | null>(null);
  const loading = cells.cell(true);
  const error = cells.cell<string | null>(null);
  let generation = 0;

  const handle: FactHandle = {
    decl,
    text: () => text.get(),
    loading: () => loading.get(),
    error: () => error.get(),
    async reload() {
      const gen = ++generation;
      loading.set(true);
      error.set(null);
      try {
        const next = await read(transport);
        if (gen !== generation) return;
        text.set(next ?? null);
      } catch (err) {
        if (gen !== generation) return;
        error.set(err instanceof Error ? err.message : String(err));
      } finally {
        if (gen === generation) loading.set(false);
      }
    },
  };
  void handle.reload();
  return handle;
}
