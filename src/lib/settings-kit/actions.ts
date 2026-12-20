/**
 * Settings kit: the maker of a whole declared button's binding (createAction), over the shared action core
 * (action-core.ts). A screen with declared part buttons (createActionPart) imports from action-part.ts; actions.ts
 * re-exports it and the state helpers for existing imports. Own module, never the shared page chunk.
 */
import type { ActionBinding, Transport } from "../../../shared/settings-kit";
import type { Action } from "../../../shared/settings/declare";
import { made, type ActionOptions, type ActionRun, type ActionShape } from "./action-core";
import type { Cells } from "./cells";

export { actionLook, clearActionConfirms, clearActionErrors, fillConfirmName, fillTemplate } from "./action-state";
export type { ActionLook } from "./action-state";
export type { ActionChosen, ActionOptions, ActionRun } from "./action-core";
export { createActionPart } from "./action-part";

export function createAction(decl: Action, run: ActionRun, transport: Transport, cells: Cells, opts: ActionOptions = {}): ActionBinding {
  return made(decl, run, transport, cells, opts, (core) => ({ decl, ...core }));
}
