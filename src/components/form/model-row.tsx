/**
 * Settings kit (items 138/158/168): the combined ModelRow entry, kept for screens and tests that draw any picker
 * through one import, over the split modules: ModelRefRow (model-ref.tsx, the open path's ref picker),
 * ModelWorkerRow (model-worker.tsx, the worker picker) and ModelPickRow (model-pick.tsx, the pick picker), each over
 * the shared shell (model-row-shell.tsx). A screen that knows which picker it draws passes that module's drawer
 * (MODEL_REF_ROW_DRAWER / MODEL_WORKER_ROW_DRAWER / MODEL_PICK_ROW_DRAWER) and loads only it.
 * Own module, never the shared page chunk.
 */
import type { RowDrawer, RowDrawerProps, RowProps, ModelWords } from "../../../shared/settings-kit";
import { ModelRefRow, MODEL_REF_ROW_DRAWER } from "./model-ref";
import { ModelWorkerRow, MODEL_WORKER_ROW_DRAWER } from "./model-worker";
import { ModelPickRow, MODEL_PICK_ROW_DRAWER } from "./model-pick";
import type { ModelRowProps } from "./model-row-shell";

export { ModelRefRow, MODEL_REF_ROW_DRAWER } from "./model-ref";
export { ModelWorkerRow, MODEL_WORKER_ROW_DRAWER, workerModelPick, workerBackendPick } from "./model-worker";
export { ModelPickRow, MODEL_PICK_ROW_DRAWER, chooseProvider } from "./model-pick";
export { nextChatEffort } from "./model-ref";
export { chooseNone, fillNoneSeed, ModelRowShell, type ModelRowProps, type ModelRowShellProps } from "./model-row-shell";
export type { ModelRowProps as ModelRowPropsT } from "./model-row-shell";

/** The model row: switch on `copy.picker` (worker | pick | ref); throws when a model row names none. */
export function ModelRow<T>(props: ModelRowProps<T>) {
  const picker = props.copy?.picker;
  if (!picker) throw new Error(`settings kit: ${props.field.decl.id} is a model row with no picker (copy.picker: "worker" | "pick" | "ref")`);
  if (picker === "worker") return ModelWorkerRow(props);
  if (picker === "pick") return ModelPickRow(props);
  return ModelRefRow(props);
}

/**
 * PageView's drawer for a page `model` row (item 138): draws the combined ModelRow (any picker). A screen that knows
 * its rows' pickers may pass MODEL_REF_ROW_DRAWER / MODEL_WORKER_ROW_DRAWER / MODEL_PICK_ROW_DRAWER instead.
 */
export const MODEL_ROW_DRAWER: RowDrawer = (props: RowDrawerProps) =>
  ModelRow({
    get field() {
      return props.field;
    },
    get copy() {
      return props.copy;
    },
    get values() {
      return props.values;
    },
    get optionsFailed() {
      return props.offer?.failed() === true;
    },
    get retryOptions() {
      return props.offer?.retry;
    },
  } as never);

export type { RowProps, ModelWords };
