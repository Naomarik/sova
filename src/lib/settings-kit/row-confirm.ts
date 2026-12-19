/**
 * Item 142's row-raised confirm maker, moved here by item 147 (out of actions.ts, so screens that only draw buttons
 * never load it): a declared confirm with no opener, e.g. keyboard.sets' judged key confirm raised by KeyRecorderRow
 * from its `confirmBy`. Made from a declaration with `confirm`/`confirmBy`; `ask(question)` raises it with the screen's
 * words one at a time (ask-once), `answer` settles it, `cancel` answers no, and the visit's end
 * (`clearActionConfirms`) cancels it. Its options, gate and filled `confirmName` are the declaration's, as a button's.
 */
import type { ConfirmAnswer, ConfirmAsk, ConfirmOptionAsk, ConfirmQuestion, RowConfirmBinding } from "../../../shared/settings-kit";
import type { Action, ConfirmGate, ConfirmOption, Setting } from "../../../shared/settings/declare";
import { fillTemplate, setActionConfirmReset, setActionValues } from "./action-state";
import type { Cells } from "./cells";

export interface RowConfirmOptions {
  /** Plain-data values for the declaration's `confirmName` template (item 101). */
  values?: Readonly<Record<string, string>>;
}

/**
 * Makes a declared confirm with no opener (item 142: keyboard.sets' judged key confirm). The declaration must ask a
 * question (`confirm` or `confirmBy`); its `confirmOptions`, `confirmGate` and `confirmName` (filled from
 * `opts.values`) are the same a button's inline confirm carries. `ask` raises it with the screen's words (the
 * declaration's confirmBy builder's output, as createAction's `question`), one at a time: a second raise while one is
 * open answers `false` (ask-once). `answer` settles the open ask; the visit's end (`clearActionConfirms`) cancels it.
 */
export function createRowConfirm(decl: Action | Setting, cells: Cells, opts: RowConfirmOptions = {}): RowConfirmBinding {
  if (!decl.confirm?.trim() && !decl.confirmBy) throw new Error(`settings kit: ${decl.id} asks no question: give it confirm or confirmBy to raise its confirm`);
  const shape = decl as { confirmOptions?: readonly ConfirmOption[]; confirmGate?: ConfirmGate };
  const options: readonly ConfirmOptionAsk[] = (shape.confirmOptions ?? []).map((o) => ({ key: o.key, label: o.label, default: o.default === true }));
  const gate = shape.confirmGate;
  const declaredName: string | undefined = decl.confirmName === undefined ? undefined : fillTemplate(decl.id, decl.confirmName, opts.values, "confirm name");
  const asking = cells.cell<ConfirmAsk | null>(null);
  const typed = cells.cell("");
  let settle: ((reply: ConfirmAnswer) => void) | null = null;
  const settleWith = (reply: ConfirmAnswer) => {
    const resolve = settle;
    settle = null;
    asking.set(null);
    typed.set("");
    resolve?.(reply);
  };
  const binding: RowConfirmBinding = {
    decl,
    asking: () => asking.get(),
    typed: () => typed.get(),
    input: (raw: string) => typed.set(raw),
    ask(question: ConfirmQuestion) {
      if (asking.get() !== null) return Promise.resolve(false);
      asking.set({ question, options, ...(gate ? { gate } : {}), ...(declaredName !== undefined ? { name: declaredName } : {}) });
      typed.set("");
      return new Promise<ConfirmAnswer>((resolve) => {
        settle = resolve;
      });
    },
    answer(reply: ConfirmAnswer) {
      if (asking.get() === null) return;
      settleWith(reply);
    },
    cancel() {
      if (asking.get() === null) return;
      settleWith(false);
    },
  };
  setActionValues(binding, opts.values);
  setActionConfirmReset(binding, () => {
    if (asking.get() !== null) settleWith(false);
    else typed.set("");
  });
  return binding;
}
