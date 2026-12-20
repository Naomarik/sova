/**
 * Settings kit (items 158/168/182): the delegate worker row — the default offer Memory and Decisions draw, and the
 * row the combined ModelRow draws for no offer or offer "delegate" — over the shared worker core
 * (model-worker-core.tsx): Delegate's own options and subagent marks, item 113's plain-data wording
 * (model-worker-words.ts), item 165's backend order and copy.none (model-none.tsx NONE_SUPPORT). The background and
 * overseer offers live in model-worker-background.tsx and model-worker-overseer.tsx so a screen loads only its
 * offer's code. Own module, never the shared page chunk.
 */
import type { RowDrawer } from "../../../shared/settings-kit";
import { modelSelectOptions } from "../../lib/delegate-form";
import { workerDrawer, workerRow, type WorkerPickerHooks } from "./model-worker-core";
import { orderedBackends, wordedOptions } from "./model-worker-words";
import { NONE_SUPPORT } from "./model-none";
import { UnusableBanner } from "./model-unusable";
import type { ModelRowProps } from "./model-row-shell";
import { followField } from "./follow-field";

export { workerModelPick, workerBackendPick } from "./model-worker-core";

/** The delegate offer's option hooks: Delegate's model list with the screen's plain-data wording and backend order. */
const DELEGATE_HOOKS: WorkerPickerHooks = {
  offerOptions: (options) => options,
  modelOptions: (options, choice, words) => wordedOptions(modelSelectOptions(options, choice), words),
  backends: orderedBackends,
};

/** The model row with the worker picker (item 158), the delegate offer: live options, plain-data words and copy.none, then the shared shell. */
export function ModelWorkerRow<T>(props: ModelRowProps<T>) {
  return followField(props, ModelWorkerRowFor);
}
function ModelWorkerRowFor<T>(props: ModelRowProps<T>) {
  return workerRow(props, { hooks: DELEGATE_HOOKS, none: NONE_SUPPORT, unusable: UnusableBanner });
}

/** PageView's drawer for a page delegate worker model row (item 158): draw with rowDrawers.modelWorker. */
export const MODEL_WORKER_ROW_DRAWER: RowDrawer = workerDrawer(ModelWorkerRow);
