/**
 * Settings kit (items 158/168/182): the worker picker's shared core — the Backend, Model and Effort selects over
 * Delegate's live options, the one shared live read (src/components/form/shared-read.ts) and the offer-neutral row
 * wiring (`workerRow`, `workerDrawer`). The offer rows draw over it in their own modules: model-worker.tsx (the
 * delegate row Memory and Decisions draw), model-worker-background.tsx (the background offer, Summaries) and
 * model-worker-overseer.tsx (the overseer offer, Overseer), each passing its own option hooks and lines so a screen
 * loads only its offer's code. Own module, never the shared page chunk.
 */
import { createSignal, For, mergeProps, onCleanup, onMount, Show, type JSX } from "solid-js";
import { isServer } from "solid-js/web";
import { liveDelegateOptions } from "../../lib/claude-catalog";
import { sharedRead } from "./shared-read";
import type { DelegateBackendId, DelegateOptions } from "../../../shared/protocol";
import type { ModelWords, RowCopy, RowDrawer, RowDrawerProps, RowProps } from "../../../shared/settings-kit";
import { effortSelectOptions, withModel, type DraftChoice, type SelectOption } from "../../lib/delegate-form";
import { Select } from "./index";
import { delegateBackends, delegateOptions, ensureDelegateCatalog } from "./model-catalog";
import { controlOff } from "./rows";
import { ModelRowShell, type ModelRowProps, type NoneSupport } from "./model-row-shell";

/** What an offer row hands the worker picker: Delegate's options shaped and worded for its offer. */
export interface WorkerPickerHooks {
  /** Delegate's options transformed for the offer before effort levels and model picks use them (background:
   * forBackgroundJobs; overseer: the explorer's Opus 5 filter; delegate: Delegate's own list). */
  offerOptions(options: DelegateOptions | undefined): DelegateOptions | undefined;
  /** The Model select's options for the offer (Delegate's list with the offer's filter and wording). */
  modelOptions(options: DelegateOptions | undefined, choice: DraftChoice, words: ModelWords | undefined): SelectOption[];
  /** The Backend select's order (item 165, copy.words.backends; the server's order when left out of the words). */
  backends(list: readonly { id: DelegateBackendId; label: string }[], words: ModelWords | undefined): { value: DelegateBackendId; label: string }[];
}

/**
 * What a worker row picks when its model changes (item 61): `{ backend, model }` with no effort key when `effort:
 * false` (Summaries' summary line); otherwise today's worker choice, keeping the effort the new model takes and
 * blanking one it doesn't (`withModel`).
 */
export function workerModelPick(
  prev: { effort?: unknown } | null | undefined,
  backend: DelegateBackendId,
  model: string,
  options: DelegateOptions | undefined,
  noEffort: boolean,
): { backend: DelegateBackendId; model: string; effort?: string } {
  if (noEffort) return { backend, model };
  return withModel({ backend, model: "", effort: typeof prev?.effort === "string" ? prev.effort : "" }, model, options);
}

/**
 * What a worker row picks when its backend changes (item 61): `{ backend, model: "" }` with `effort: false`
 * (Summaries' summary line: the model blanks and Save waits); null with effort, which only browses locally and
 * stages nothing (today's worker picker).
 */
export function workerBackendPick(next: DelegateBackendId, noEffort: boolean): { backend: DelegateBackendId; model: string } | null {
  return noEffort ? { backend: next, model: "" } : null;
}

/** The live list of Delegate's options, one read for every worker row on screen (src/components/form/shared-read.ts). */
const liveOptions = sharedRead(() => liveDelegateOptions());
export type LiveOptions = ReturnType<typeof liveDelegateOptions>;

/** Backend + Model (+ Effort unless `noEffort`) over Delegate's options, shaped by the offer's hooks. */
function WorkerPicker(props: {
  field: RowProps<unknown>["field"];
  fid: string;
  problem: string | null;
  describedBy: string | undefined;
  live: LiveOptions | null;
  words?: ModelWords;
  noEffort: boolean;
  compact?: boolean;
  hooks?: WorkerPickerHooks;
}) {
  const value = () => (props.field.value() as DraftChoice | null | undefined) ?? null;
  const noEffort = props.noEffort;
  const live = props.live;
  const options = () => (live && !live[0].error ? live[0]() : undefined) ?? delegateOptions();
  /** The offer's view of Delegate's options (background: no Antigravity; overseer: no Claude Opus 5). */
  const offerOptions = () => props.hooks!.offerOptions(options());
  const info = () => ({ backends: delegateBackends() ?? [] });
  const backends = () => props.hooks!.backends(info().backends, props.words);
  const word = <K extends keyof ModelWords>(key: K, fallback: string): string => (props.words?.[key] as string | undefined) ?? fallback;
  // With Effort, browsing stays local until a whole choice is picked: a backend or an effort alone stages nothing.
  // Without it (effort: false, item 61), a backend change picks { backend, model: "" } at once (the model blanks).
  const [browsingBackend, setBrowsingBackend] = createSignal<string | null>(null);
  const [browsingEffort, setBrowsingEffort] = createSignal<string | null>(null);
  // Before the read there is no backend to say: the select shows a blank, never its first option.
  const backend = () => browsingBackend() ?? value()?.backend ?? (props.field.form.loaded() ? (backends()[0]?.value ?? "claude-code") : "");
  const model = () => value()?.model ?? "";
  const effort = () => (noEffort ? "" : (browsingEffort() ?? value()?.effort ?? ""));
  const choice = (): DraftChoice => ({ backend: backend() as DelegateBackendId, model: model(), effort: effort() });
  const modelOptions = (): SelectOption[] => props.hooks!.modelOptions(options(), choice(), props.words);
  const off = () => controlOff(props.field);
  const invalid = (): "true" | undefined => (props.problem ? "true" : undefined);
  const levels = () => effortSelectOptions(info(), offerOptions(), choice());
  const settle = () => {
    setBrowsingBackend(null);
    setBrowsingEffort(null);
  };
  const pickModel = (next: string) => {
    props.field.pick(workerModelPick(value(), backend() as DelegateBackendId, next, offerOptions(), noEffort) as never);
    settle();
  };
  const pickEffort = (next: string) => {
    if (!model()) {
      setBrowsingEffort(next);
      return;
    }
    props.field.pick({ backend: backend() as DelegateBackendId, model: model(), effort: next } as never);
    settle();
  };
  return (
    <>
      <Select
        id={`${props.fid}-backend`}
        aria-invalid={invalid()}
        describedBy={props.describedBy}
        label="Backend"
        hideLabel={props.compact}
        row={noEffort ? "column" : undefined}
        value={choice().backend}
        options={props.field.form.loaded() ? backends() : [{ value: "", label: "" }, ...backends()]}
        disabled={off().disabled}
        aria-disabled={off().ariaDisabled}
        onChange={(v) => {
          if (noEffort) {
            if (v === backend()) return;
            props.field.pick(workerBackendPick(v as DelegateBackendId, true) as never);
            settle();
            return;
          }
          setBrowsingBackend(v);
          setBrowsingEffort(null);
        }}
      />
      <Select
        id={`${props.fid}-model`}
        aria-invalid={invalid()}
        describedBy={props.describedBy}
        label="Model"
        hideLabel={props.compact}
        row={noEffort ? "column" : undefined}
        data-item={`${props.field.decl.id}#value`}
        selectClass="text-mono"
        title={model() || undefined}
        value={model()}
        disabled={off().disabled}
        aria-disabled={off().ariaDisabled}
        onChange={pickModel}
      >
        <Show when={!model()}>
          <option value="" selected disabled>
            {options() ? word("choose", "Choose a model") : word("checking", "Checking…")}
          </option>
        </Show>
        <For each={modelOptions()}>
          {(o) => (
            <option value={o.value} selected={o.value === model()} title={o.title}>
              {o.label}
            </option>
          )}
        </For>
      </Select>
      <Show when={!noEffort}>
        <Select
          id={`${props.fid}-effort`}
          aria-invalid={invalid()}
          describedBy={props.describedBy}
          label="Effort"
          hideLabel={props.compact}
          value={choice().effort}
          disabled={off().ariaDisabled !== "true" && (off().disabled || !model())}
          aria-disabled={off().ariaDisabled === "true" || off().disabled || !model() ? "true" : undefined}
          onChange={pickEffort}
        >
          <Show when={!choice().effort}>
            <option value="" selected disabled>
              {word("chooseEffort", "Choose")}
            </option>
          </Show>
          <For each={levels()}>{(effortLevel) => <option value={effortLevel} selected={effortLevel === choice().effort}>{effortLevel}</option>}</For>
        </Select>
      </Show>
    </>
  );
}

/** What one offer's worker row adds over the shared worker core. */
export interface WorkerRowSpec<T> {
  /** The offer's plain-data words check at render (throws naming the setting and missing keys). */
  validate?(copy: RowCopy<T> | undefined): void;
  /** The offer's option hooks (Delegate's list shaped and worded for the offer). */
  hooks?: WorkerPickerHooks;
  /** More to read on mount (background reads the model policy). */
  onMount?(): void;
  /** More to retry with the catalogue (background re-reads the model policy). */
  retryExtra?(): void;
  /** The offer's line after the problem (overseer's loading/failed backends line). */
  pickerAfter?(args: { id: string; field: RowProps<unknown>["field"]; copy?: RowCopy<unknown> }): JSX.Element | undefined;
  /** Whether the picker is withheld now (overseer B3). */
  hidePicker?(copy: RowCopy<T> | undefined): boolean;
  /** The none control's drawing and rules (model-none.tsx NONE_SUPPORT); left out (Overseer's explorer row), the row
   * draws no none control. */
  none?: NoneSupport;
  /** copy.unusable's warn banner (SUM-019, model-unusable.tsx UnusableBanner); left out, the row draws none. */
  unusable?: (props: { id: string; copy?: RowCopy<unknown> }) => JSX.Element | undefined;
}

/**
 * One offer's worker row: validates the picker is "worker" (or none) and the offer's words, reads Delegate's
 * catalogue on mount, takes the one shared live read, and draws ModelRowShell with WorkerPicker, the offer's hooks
 * and lines, and the `none` support the offer's row gives.
 */
export function workerRow<T>(props: ModelRowProps<T>, spec: WorkerRowSpec<T>): JSX.Element {
  const id = props.field.decl.id;
  const picker = props.copy?.picker;
  if (picker !== undefined && picker !== "worker")
    throw new Error(
      `settings kit: ${id} is a ${picker} model row: pass ${picker === "pick" ? "MODEL_PICK_ROW_DRAWER as rowDrawers.modelPick" : "MODEL_REF_ROW_DRAWER as rowDrawers.model"} (or MODEL_ROW_DRAWER as rowDrawers.model)`,
    );
  spec.validate?.(props.copy);
  onMount(() => {
    ensureDelegateCatalog();
    spec.onMount?.();
  });
  const live = !isServer ? liveOptions.acquire() : null;
  if (!isServer) onCleanup(() => liveOptions.release());
  // Item 173: mergeProps keeps the caller's getters (optionsFailed/retryOptions from PageView's offer read) reactive
  // instead of freezing them by spreading props; the row's own live read failed when the resource's error is set (it
  // is the Error object, never `true`).
  return ModelRowShell(
    mergeProps(props, {
      kind: "worker" as const,
      Picker: WorkerPicker,
      live,
      workerHooks: spec.hooks,
      get noEffort() {
        return props.copy?.effort === false;
      },
      get hidePicker() {
        return spec.hidePicker?.(props.copy) === true;
      },
      pickerAfter: spec.pickerAfter
        ? () => spec.pickerAfter!({ id, field: props.field as RowProps<unknown>["field"], copy: props.copy as RowCopy<unknown> | undefined })
        : undefined,
      liveFailed: () => live !== null && live[0].error !== undefined,
      retryCatalog: () => {
        if (live) void live[1].refetch();
        else ensureDelegateCatalog();
        spec.retryExtra?.();
      },
      none: spec.none,
      unusable: spec.unusable,
    }) as never,
  );
}

/** PageView's drawer over one offer's worker row (item 158): the page passes `{ field, copy, values, offer }` getters. */
export function workerDrawer(Row: (props: ModelRowProps<any>) => unknown): RowDrawer {
  return (props: RowDrawerProps) =>
    Row({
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
}
