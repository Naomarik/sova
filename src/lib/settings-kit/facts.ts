/**
 * The one maker of a FactBinding. A declared fact is read-only: its line comes from the server over the
 * page's transport (a store's read, or a probe). `read` returns what the fact says now as text (null
 * when it has nothing to say); `createFact` starts the read at once and keeps its state in cells, so the
 * page (Solid signals) redraws from "Reading…" to the text or the screen's failure words, and the proof and the tests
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

/**
 * What a fact says from a field's unsaved draft, when the draft says something the server can't yet: a string (or
 * null, nothing to say) speaks instead of the server's read; undefined leaves the server's read to speak. A screen
 * passes it when the fact describes a setting being edited (Hand-off defaults' price of the model being picked), so
 * an unsaved pick shows its own price, not "shows once saved". Read through the field binding, so it is reactive
 * wherever the field is.
 */
export type FactDraft = () => string | null | undefined;

/** What a fact's row says when its read fails and its screen gives no words of its own (FactOptions.failed). */
export const FACT_READ_FAILED = "Couldn't read it.";

export interface FactOptions {
  draft?: FactDraft;
  /**
   * What the row says when the read fails, in the screen's words (today's wording where there is one). The server's
   * own text is never drawn: `error()` is these words, or FACT_READ_FAILED.
   */
  failed?: string;
}

/** A fact binding and the way to read it again. */
export interface FactHandle extends FactBinding {
  reload(): Promise<void>;
  /** The last failed read's own text, for a log; never drawn. */
  reason(): string | null;
}

export function createFact(decl: Fact, read: FactRead, transport: Transport, cells: Cells, opts: FactOptions = {}): FactHandle {
  const text = cells.cell<string | null>(null);
  const loading = cells.cell(true);
  const error = cells.cell<string | null>(null);
  let generation = 0;

  const handle: FactHandle = {
    decl,
    // While the draft speaks, it is the fact's line: nothing to wait for and nothing failed.
    text: () => {
      const d = opts.draft?.();
      return d !== undefined ? d : text.get();
    },
    loading: () => opts.draft?.() === undefined && loading.get(),
    error: () => (opts.draft?.() === undefined && error.get() !== null ? (opts.failed ?? FACT_READ_FAILED) : null),
    reason: () => error.get(),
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
