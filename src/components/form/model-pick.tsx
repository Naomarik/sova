/**
 * Settings kit (item 168): the pick picker (Provider, Model and Thinking over the model list) in its own module, so a
 * screen that draws no pick row on open loads none of it. ModelPickRow draws the model row shell with this picker and
 * MODEL_PICK_ROW_DRAWER is the PageView drawer for a page pick row. ModelRow re-exports chooseProvider for the
 * combined entry. Own module.
 */
import { createSignal, For, mergeProps, onMount, Show } from "solid-js";
import type { ModelPick } from "../../../shared/powers";
import { loadModelPolicy } from "../../lib/model-policy";
import type { RowDrawer, RowDrawerProps, RowProps } from "../../../shared/settings-kit";
import { loadModels, thinkingLevelsFor } from "../../lib/models";
import { controlOff } from "./rows";
import { pickWithModel } from "../../lib/model-pick";
import { THINKING_LEVELS } from "../../../shared/profiles.ts";
import { Select } from "./index";
import { ModelRowShell, type ModelRowProps } from "./model-row-shell";
import { followField } from "./follow-field";
import { NONE_SUPPORT } from "./model-none";
import { UnusableBanner } from "./model-unusable";
import { ensureModelCatalogue, providerGroups, providerOf } from "./model-catalog";

/**
 * The Provider select's change: which provider's models the row shows, and nothing staged. The value stays as saved
 * until a model is picked (a provider alone is never an edit, and never clears a saved model). Null: the saved model's
 * own provider, nothing to browse.
 */
export function chooseProvider(field: RowProps<unknown>["field"], provider: string): string | null {
  const ref = (field.value() as ModelPick | null | undefined)?.model ?? "";
  return ref && providerOf(ref, providerGroups()) === provider ? null : provider;
}

/** Provider + Model + Thinking over the model list (ModelPick, or null = none chosen yet). */
function PickPicker(props: { field: RowProps<unknown>["field"]; fid: string; problem: string | null; describedBy: string | undefined }) {
  const value = () => (props.field.value() as ModelPick | null | undefined) ?? null;
  const groups = () => providerGroups();
  const [pendingProvider, setPendingProvider] = createSignal<string | null>(null);
  const ref = () => value()?.model ?? "";
  // Another provider than the saved model's, browsed: its models show, the Model select asks for one, nothing staged.
  const browsing = () => pendingProvider() !== null && (!ref() || providerOf(ref(), groups()) !== pendingProvider());
  const provider = () => (browsing() ? pendingProvider()! : ref() ? providerOf(ref(), groups()) : "");
  const shownRef = () => (browsing() ? "" : ref());
  const providers = () => {
    const list = groups().map((g) => ({ value: g.provider, label: g.label }));
    const cur = provider();
    if (cur && !list.some((p) => p.value === cur)) list.push({ value: cur, label: cur });
    return list;
  };
  const models = () => groups().find((g) => g.provider === provider())?.models ?? [];
  const levels = () => thinkingLevelsFor(ref());
  const off = () => controlOff(props.field);
  const pickRef = (next: string) => {
    const current = value();
    props.field.pick(next ? pickWithModel(current, next, thinkingLevelsFor(next)) : null);
    setPendingProvider(null);
  };
  const pickThinking = (level: string) => {
    const current = value();
    if (!current) return;
    props.field.pick(level ? { model: current.model, thinking: level } : { model: current.model });
  };
  return (
    <>
      <Select
        id={`${props.fid}-provider`}
        aria-invalid={props.problem ? "true" : undefined}
        describedBy={props.describedBy}
        label="Provider"
        hideLabel
        value={provider()}
        disabled={off().disabled}
        aria-disabled={off().ariaDisabled}
        onChange={(v) => setPendingProvider(chooseProvider(props.field, v))}
      >
        <Show when={!provider()}>
          <option value="" selected disabled>
            Choose a provider
          </option>
        </Show>
        <For each={providers()}>{(p) => <option value={p.value} selected={p.value === provider()}>{p.label}</option>}</For>
      </Select>
      <Select
        id={`${props.fid}-model`}
        aria-invalid={props.problem ? "true" : undefined}
        describedBy={props.describedBy}
        label="Model"
        hideLabel
        data-item={`${props.field.decl.id}#value`}
        selectClass="text-mono"
        title={shownRef() || undefined}
        value={shownRef()}
        disabled={off().disabled}
        aria-disabled={off().ariaDisabled}
        onChange={(v) => pickRef(v)}
      >
        <Show when={!shownRef()}>
          <option value="" selected disabled>
            Choose a model
          </option>
        </Show>
        <Show when={shownRef() !== "" && !models().some((m) => m.ref === shownRef())}>
          <option value={shownRef()} selected title={shownRef()}>
            {shownRef()} — not available
          </option>
        </Show>
        <For each={models()}>
          {(m) => (
            <option value={m.ref} selected={m.ref === shownRef()} title={m.ref}>
              {m.label}
            </option>
          )}
        </For>
      </Select>
      <Select
        id={`${props.fid}-thinking`}
        aria-invalid={props.problem ? "true" : undefined}
        describedBy={props.describedBy}
        label="Thinking"
        hideLabel
        data-item={`${props.field.decl.id}#thinking`}
        value={value()?.thinking ?? ""}
        disabled={off().ariaDisabled !== "true" && (off().disabled || !ref() || levels().length <= 1)}
        aria-disabled={off().ariaDisabled === "true" || off().disabled || !ref() || levels().length <= 1 ? "true" : undefined}
        onChange={(v) => pickThinking(v)}
      >
        <option value="" selected={!value()?.thinking}>
          Model default
        </option>
        <For each={levels()}>{(level) => <option value={level} selected={value()?.thinking === level}>{level}</option>}</For>
      </Select>
    </>
  );
}


/** The model row with the pick picker (item 168): the shared shell and this picker alone. */
export function ModelPickRow<T>(props: ModelRowProps<T>) {
  return followField(props, ModelPickRowFor);
}
function ModelPickRowFor<T>(props: ModelRowProps<T>) {
  const id = props.field.decl.id;
  const picker = props.copy?.picker;
  if (picker !== undefined && picker !== "pick") throw new Error(`settings kit: ${id} is a ${picker} model row: pass ${picker === "worker" ? "MODEL_WORKER_ROW_DRAWER as rowDrawers.modelWorker" : "MODEL_REF_ROW_DRAWER as rowDrawers.model"} (or MODEL_ROW_DRAWER as rowDrawers.model)`);
  onMount(() => ensureModelCatalogue());
  // Item 173: mergeProps keeps the drawer's reactive getters (optionsFailed/retryOptions) instead of freezing them.
  return ModelRowShell(
    mergeProps(props, {
      kind: "pick",
      Picker: PickPicker,
      none: NONE_SUPPORT,
      unusable: UnusableBanner,
      retryCatalog: () => {
        void loadModels().catch(() => undefined);
        void loadModelPolicy().catch(() => undefined);
      },
    }) as never,
  );
}

/** PageView's drawer for a page pick model row (item 168): draw with rowDrawers.modelPick. */
export const MODEL_PICK_ROW_DRAWER: RowDrawer = (props: RowDrawerProps) =>
  ModelPickRow({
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
