/**
 * Settings kit (items 73/182): the worker picker's overseer offer (Overseer's Idea explorer row OVR-048/049/050) in
 * its own module over the shared worker core: Delegate's own live options with its subagent marks, minus Claude Opus
 * 5 (plain or `[1m]`, bare or as a pi ref's id), keeping the saved/current choice listed; the backends' loading and
 * failed words drawn as one p.field-hint under the row marked `<id>#loading`; and B3 (while the backends load or
 * failed, only that line is drawn, no selects). The combined ModelRow dispatches offer: "overseer" here; Overseer
 * passes MODEL_WORKER_OVERSEER_DRAWER, so its open loads only this part — no background options, no delegate row,
 * no copy.none drawing. Own module, never the shared page chunk.
 */
import type { DelegateOptions } from "../../../shared/protocol";
import type { ModelWords, RowCopy, RowDrawer, RowProps } from "../../../shared/settings-kit";
import { modelSelectOptions, type DraftChoice } from "../../lib/delegate-form";
import { namedModel } from "../../../shared/fireworks";
import { fillTemplate } from "../../lib/settings-kit/action-state";
import { delegateBackends, delegateBackendsFailed } from "./model-catalog";
import { workerDrawer, workerRow, type WorkerPickerHooks } from "./model-worker-core";
import { orderedBackends, wordedOptions } from "./model-worker-words";
import type { ModelRowProps } from "./model-row-shell";
import { followField } from "./follow-field";

/** Claude Opus 5 — never offered for the overseer explorer (plain or `[1m]`, bare or as a pi ref's id; today's
 * src/lib/overseer-draft.ts NEVER_EXPLORER_MODEL); Opus 5.5 is a different id and stays. */
const NEVER_EXPLORER_MODEL = /(^|\/)claude-opus-5(\[1m\])?$/;

/**
 * An overseer offer's Delegate options (item 73): Delegate's own list with its subagent marks, minus Claude Opus 5
 * from every backend that listed its models (`models: null` stays unlisted, never "no models").
 */
function explorerOfferOptions(options: DelegateOptions | undefined): DelegateOptions | undefined {
  return options && { backends: options.backends.map((b) => (b.models === null ? b : { ...b, models: b.models.filter((m) => !NEVER_EXPLORER_MODEL.test(m.id)) })) };
}

/** Item 73: the overseer offer's backends line under `<id>#loading` (loading, or the failed template filled from the draft). */
function WorkerLoadingLine(props: { id: string; field: RowProps<unknown>["field"]; copy?: RowCopy<unknown> }) {
  if (props.copy?.offer !== "overseer") return undefined;
  const words = props.copy.words;
  if (delegateBackends() !== undefined || !words) return undefined;
  const line = (text: string | undefined) => <p class="field-hint" data-item={`${props.id}#loading`}>{text}</p>;
  if (!delegateBackendsFailed()) return line(words.loading);
  const raw = (props.field.value() as Partial<DraftChoice> | null) ?? {};
  const choice: DraftChoice = { backend: (raw.backend ?? "") as DraftChoice["backend"], model: raw.model ?? "", effort: raw.effort ?? "" };
  // Master's failed line names the stored model by namedModel (a raw id for Claude: master OverseerSettings.tsx:553).
  return line(fillTemplate(props.id, words.failed ?? "", { backend: choice.backend, model: namedModel(choice.model), effort: choice.effort }, "failed words"));
}

/** The model row with the worker picker, the overseer offer (item 73): Delegate's options minus Opus 5, its loading/failed line and B3 gating, then the shared shell. */
export function ModelWorkerOverseerRow<T>(props: ModelRowProps<T>) {
  return followField(props, ModelWorkerOverseerRowFor);
}
function ModelWorkerOverseerRowFor<T>(props: ModelRowProps<T>) {
  const id = props.field.decl.id;
  // Item 182b: the overseer offer draws no copy.none or copy.unusable — fail closed, naming the row, never drop them.
  if (props.copy?.none !== undefined) throw new Error(`model row ${id}: the overseer offer draws no copy.none`);
  if (props.copy?.unusable !== undefined) throw new Error(`model row ${id}: the overseer offer draws no copy.unusable`);
  const overseer = () => props.copy?.offer === "overseer";
  // Item 73: the overseer offer's backends line needs the screen's loading and failed words (plain data).
  if (overseer()) {
    const missing = (["loading", "failed"] as const).filter((k) => {
      const w = props.copy?.words?.[k];
      return typeof w !== "string" || w.trim() === "";
    });
    if (missing.length > 0) throw new Error(`settings kit: ${id} is an overseer model row with no copy.words for ${missing.join(", ")}`);
  }
  const offer = (options: DelegateOptions | undefined) => (overseer() ? explorerOfferOptions(options) : options);
  const hooks: WorkerPickerHooks = {
    offerOptions: offer,
    modelOptions: (options, choice, words) => wordedOptions(modelSelectOptions(offer(options), choice), words),
    backends: orderedBackends,
  };
  return workerRow(props, {
    hooks,
    pickerAfter: ({ id: rowId, field, copy }) => WorkerLoadingLine({ id: rowId, field, copy }),
    // B3: the overseer row draws ONLY the loading/failed line while the backends load or failed (no selects).
    hidePicker: (copy) => copy?.offer === "overseer" && delegateBackends() === undefined,
  });
}

/** PageView's drawer for a page overseer worker model row (item 73/182): draw with rowDrawers.modelWorker. */
export const MODEL_WORKER_OVERSEER_DRAWER: RowDrawer = workerDrawer(ModelWorkerOverseerRow);
