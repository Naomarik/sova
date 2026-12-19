/** The one maker of a declared action binding over one screen's transport and cells. */
import type { ActionBinding } from "../../shared/settings-kit";
import type { Action } from "../../shared/settings/declare";
import type { Cells } from "./settings-kit/cells";
import type { Transport } from "../../shared/settings-kit";
import { createAction, type ActionOptions, type ActionRun } from "./settings-kit/actions";

/** One maker per declared action, with a running action not also natively disabled (Kit 119: aria-disabled only). */
export function makeAction(decl: Action, run: ActionRun, t: Transport, cells: Cells, opts: ActionOptions = {}): ActionBinding {
  let b!: ActionBinding;
  const base = opts.disabled;
  b = createAction(decl, run, t, cells, { ...opts, disabled: () => (b?.running() ? null : (base?.() ?? null)) });
  return b;
}
