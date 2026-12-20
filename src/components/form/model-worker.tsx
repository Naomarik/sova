/**
 * Settings kit (item 158): the worker picker (Backend, Model, Effort over Delegate's options; items 61/73's background
 * and overseer offers and the worker words) in its own module, so a screen that draws only ref or pick pickers on
 * open loads none of it: ModelWorkerRow draws the model row shell with this picker and MODEL_WORKER_ROW_DRAWER is the
 * PageView drawer for a page worker row. ModelRow (model-row.tsx) re-exports it for the combined entry. Own module.
 */
import { createSignal, For, mergeProps, onCleanup, onMount, Show } from "solid-js";
import { isServer } from "solid-js/web";
import { liveDelegateOptions } from "../../lib/claude-catalog";
import { sharedRead } from "./shared-read";
import type { DelegateBackendId, DelegateOptions } from "../../../shared/protocol";
import type { ModelWords, RowCopy, RowDrawer, RowDrawerProps, RowProps } from "../../../shared/settings-kit";
import { backendModels, effortSelectOptions, findListedModel, modelSelectOptions, sessionScoped, unlistedClaudeAlias, withModel, type DraftChoice, type SelectOption } from "../../lib/delegate-form";
import { refLabels } from "../../lib/model-names";
import { claudeName as claudeModelName } from "../../../pi-config/extensions/claude-code/catalog.ts";
import { loadModelPolicy, type ModelPolicy } from "../../lib/model-policy";
import { forBackgroundJobs } from "../../../shared/antigravity";
import { namedModel } from "../../../shared/fireworks";
import { fillTemplate } from "../../lib/settings-kit/action-state";
import { Select } from "./index";
import { checkAgain, delegateBackends, delegateBackendsFailed, delegateOptions, ensureDelegateCatalog, ensureModelPolicy, modelPolicy } from "./model-catalog";
import { controlOff } from "./rows";
import { ModelRowShell, type ModelRowProps } from "./model-row-shell";

/**
 * A worker row's plain-data words over delegate-form's options (item 113): each suffix delegate-form adds after a
 * model's name is replaced when the screen gives its own (plain data; left out, Delegate's wording stays).
 */
function wordedOptions(options: readonly SelectOption[], words: ModelWords | undefined): SelectOption[] {
  if (!words) return [...options];
  const swap = (label: string, from: string, to: string | undefined): string | null => (to !== undefined && label.endsWith(from) ? label.slice(0, -from.length) + to : null);
  return options.map((o) => {
    const label = swap(o.label, " — off for subagents", words.offForSubagents) ?? swap(o.label, " — not verified", words.notVerified) ?? swap(o.label, " — not offered", words.notOffered) ?? o.label;
    return label === o.label ? o : { ...o, label };
  });
}

/**
 * Whether the global model policy turned this backend/model off (the same rule today's Summaries rows obey,
 * src/lib/summarizer-form.ts summarizerDenial: a pi ref's provider prefix, for Claude Code the backend itself; a
 * Claude model matches its bare id or "claude-code/<id>"). Only the global list: a subagent switch never counts
 * (SUM-032).
 */
function turnedOffByPolicy(policy: ModelPolicy | null, backend: DelegateBackendId, model: string): boolean {
  if (!policy || !model) return false;
  const lower = (s: string) => s.trim().toLowerCase();
  const ref = lower(model);
  const provider = backend === "pi" ? ref.slice(0, Math.max(0, ref.indexOf("/"))) : backend;
  if (provider && policy.disabledProviders.some((p) => lower(p) === provider)) return true;
  const refs = backend === "pi" ? [ref] : [ref, `${backend}/${ref}`];
  return policy.disabledModels.some((m) => refs.includes(lower(m)));
}

/**
 * A worker row's Backends in the screen's plain-data order (item 165, copy.words.backends): the ids it names first in
 * that order, then any other backend the server lists in the server's order; left out, the server's order. Each keeps
 * the server's label.
 */
function orderedBackends(
  list: readonly { id: DelegateBackendId; label: string }[],
  words: ModelWords | undefined,
): { value: DelegateBackendId; label: string }[] {
  const options = list.map((b) => ({ value: b.id, label: b.label }));
  const order = words?.backends;
  if (!order?.length) return options;
  const rank = (id: string) => {
    const i = order.indexOf(id);
    return i < 0 ? order.length : i;
  };
  return options
    .map((o, i) => [o, i] as const)
    .sort((a, b) => rank(a[0].value) - rank(b[0].value) || a[1] - b[1])
    .map(([o]) => o);
}

/**
 * A background offer's model options (item 61; today's Summaries words and labels, src/lib/summarizer-form.ts
 * summarizerModelOptions): the models a background job may run on (Antigravity's left out), marked " — turned off"
 * by the global model policy only — never Delegate's subagent `denied` — and a stored model the list doesn't hold
 * kept listed with the screen's not-verified / not-offered suffix.
 */
function backgroundOptions(options: DelegateOptions | undefined, choice: DraftChoice, policy: ModelPolicy | null, words: ModelWords): SelectOption[] {
  const list = forBackgroundJobs(options);
  const models = backendModels(list, choice.backend);
  const claude = choice.backend === "claude-code";
  const word = refLabels([...(models ?? []).map((m) => m.id), ...(choice.model ? [choice.model] : [])]);
  const kept = (claude && claudeModelName(choice.model)) || (claude ? choice.model : word(choice.model));
  const turnedOff = words.turnedOff ?? " — turned off";
  const mark = (model: string) => (turnedOffByPolicy(policy, choice.backend, model) ? turnedOff : "");
  const out: SelectOption[] = (models ?? []).map((m) => {
    const name = claude ? m.name : word(m.id);
    return { value: m.id, label: `${name}${mark(m.id)}`, ...(name !== m.id ? { title: m.id } : {}) };
  });
  if (choice.model && !out.some((o) => o.value === choice.model)) {
    const listedAs = models ? findListedModel(models, choice.backend, choice.model) : undefined;
    if (listedAs) out.unshift({ value: choice.model, label: claude ? listedAs.name : word(choice.model), title: choice.model });
    else {
      const unseen = models === null || sessionScoped(list, choice) || unlistedClaudeAlias(choice);
      const suffix = unseen ? (words.notVerified ?? " — not verified") : (words.notOffered ?? " — not offered");
      out.unshift({ value: choice.model, label: `${kept}${suffix}`, ...(kept !== choice.model ? { title: choice.model } : {}) });
    }
  }
  return out;
}

/** Claude Opus 5 — never offered for the overseer explorer (plain or `[1m]`, bare or as a pi ref's id; today's
 * src/lib/overseer-draft.ts NEVER_EXPLORER_MODEL); Opus 5.5 is a different id and stays. */
const NEVER_EXPLORER_MODEL = /(^|\/)claude-opus-5(\[1m\])?$/;

/**
 * An overseer offer's Delegate options (item 73): Delegate's own list with its subagent marks, minus Claude Opus 5
 * from every backend that listed its models (`models: null` stays unlisted, never "no models").
 */
function explorerOfferOptions(options: DelegateOptions | undefined): DelegateOptions | undefined {
  if (!options) return undefined;
  return {
    backends: options.backends.map((b) =>
      b.models === null ? b : { ...b, models: b.models.filter((m) => !NEVER_EXPLORER_MODEL.test(m.id)) },
    ),
  };
}

/**
 * A worker row's model options as the row draws them (item 61/73): Delegate's worded options, the background offer's
 * global-policy list, or the overseer offer's filtered Delegate list. The model row also reads this for the failed
 * line's `{model}` (its option label when the list holds it).
 */
function workerModelOptions(
  options: DelegateOptions | undefined,
  choice: DraftChoice,
  offer: RowCopy<unknown>["offer"],
  policy: ModelPolicy | null,
  words: ModelWords | undefined,
): SelectOption[] {
  if (offer === "background") return backgroundOptions(options, choice, policy, words ?? {});
  const list = offer === "overseer" ? explorerOfferOptions(options) : options;
  return wordedOptions(modelSelectOptions(list, choice), words);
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
type LiveOptions = ReturnType<typeof liveDelegateOptions>;

/** Backend + Model (+ Effort unless `noEffort`) over Delegate's options (or the background offer; item 61). */
function WorkerPicker(props: {
  field: RowProps<unknown>["field"];
  fid: string;
  problem: string | null;
  describedBy: string | undefined;
  live: LiveOptions | null;
  words?: ModelWords;
  noEffort: boolean;
  offer?: RowCopy<unknown>["offer"];
}) {
  const value = () => (props.field.value() as DraftChoice | null | undefined) ?? null;
  const noEffort = props.noEffort;
  const background = props.offer === "background";
  const overseer = props.offer === "overseer";
  const live = props.live;
  const options = () => (live ? (live[0].error ? undefined : live[0]()) : undefined) ?? delegateOptions();
  /** A background offer's options: a background job may not run on Antigravity models. An overseer offer's: Delegate's
   * own list minus Claude Opus 5. */
  const offerOptions = () => (background ? forBackgroundJobs(options()) : overseer ? explorerOfferOptions(options()) : options());
  const info = () => ({ backends: delegateBackends() ?? [] });
  const backends = () => orderedBackends(info().backends, props.words);
  const word = <K extends keyof ModelWords>(key: K, fallback: string): string => (props.words?.[key] as string | undefined) ?? fallback;
  // With Effort, browsing stays local until a whole choice is picked: a backend or an effort alone stages nothing.
  // Without it (effort: false, item 61), a backend change picks { backend, model: "" } at once (the model blanks).
  const [browsingBackend, setBrowsingBackend] = createSignal<string | null>(null);
  const [browsingEffort, setBrowsingEffort] = createSignal<string | null>(null);
  const backend = () => browsingBackend() ?? value()?.backend ?? (backends()[0]?.value ?? "claude-code");
  const model = () => value()?.model ?? "";
  const effort = () => (noEffort ? "" : (browsingEffort() ?? value()?.effort ?? ""));
  const choice = (): DraftChoice => ({ backend: backend() as DelegateBackendId, model: model(), effort: effort() });
  const modelOptions = (): SelectOption[] => workerModelOptions(options(), choice(), props.offer, modelPolicy(), props.words);
  const off = () => controlOff(props.field);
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
        aria-invalid={props.problem ? "true" : undefined}
        describedBy={props.describedBy}
        label="Backend"
        value={choice().backend}
        options={backends()}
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
        aria-invalid={props.problem ? "true" : undefined}
        describedBy={props.describedBy}
        label="Model"
        data-item={`${props.field.decl.id}#value`}
        selectClass="text-mono"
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
          aria-invalid={props.problem ? "true" : undefined}
          describedBy={props.describedBy}
          label="Effort"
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


/** Item 73: the overseer offer's backends line under `<id>#loading` (loading, or the failed template filled from the draft). */
function WorkerLoadingLine(props: { id: string; field: RowProps<unknown>["field"]; copy?: RowCopy<unknown>; live: LiveOptions | null }) {
  if (props.copy?.offer !== "overseer") return undefined;
  const words = props.copy.words;
  if (delegateBackends() !== undefined || !words) return undefined;
  const workerOptions = () => (props.live ? (props.live[0].error ? undefined : props.live[0]()) : undefined) ?? delegateOptions();
  if (!delegateBackendsFailed()) return <p class="field-hint" data-item={`${props.id}#loading`}>{words.loading}</p>;
  const raw = props.field.value() as Partial<DraftChoice> | null | undefined;
  const choice: DraftChoice = { backend: (raw?.backend ?? "") as DelegateBackendId, model: raw?.model ?? "", effort: raw?.effort ?? "" };
  const list = explorerOfferOptions(workerOptions());
  const models = backendModels(list, choice.backend);
  const listed = models ? findListedModel(models, choice.backend, choice.model) : undefined;
  let model = namedModel(choice.model);
  if (listed) {
    const found = workerModelOptions(workerOptions(), choice, "overseer", modelPolicy(), words).find((o) => o.value === choice.model);
    if (found) model = found.label;
  }
  return (
    <p class="field-hint" data-item={`${props.id}#loading`}>
      {fillTemplate(props.id, words.failed ?? "", { backend: choice.backend, model, effort: choice.effort }, "failed words")}
    </p>
  );
}

/** The model row with the worker picker (item 158): its own words validation, live options and offer lines, then the shared shell. */
export function ModelWorkerRow<T>(props: ModelRowProps<T>) {
  const id = props.field.decl.id;
  const picker = props.copy?.picker;
  if (picker !== undefined && picker !== "worker") throw new Error(`settings kit: ${id} is a ${picker} model row: pass ${picker === "pick" ? "MODEL_PICK_ROW_DRAWER as rowDrawers.modelPick" : "MODEL_REF_ROW_DRAWER as rowDrawers.model"} (or MODEL_ROW_DRAWER as rowDrawers.model)`);
  // Item 61: a background offer needs the screen's own words for every mark (plain data, required with the offer).
  if (props.copy?.offer === "background") {
    const words = props.copy.words;
    const missing = (["turnedOff", "notVerified", "notOffered", "choose", "checking"] as const).filter((k) => {
      const w = words?.[k];
      return typeof w !== "string" || w.trim() === "";
    });
    if (missing.length > 0) throw new Error(`settings kit: ${id} is a background model row with no copy.words for ${missing.join(", ")}`);
  }
  // Item 73: the overseer offer's backends line needs the screen's loading and failed words (plain data).
  if (props.copy?.offer === "overseer") {
    const words = props.copy.words;
    const missing = (["loading", "failed"] as const).filter((k) => {
      const w = words?.[k];
      return typeof w !== "string" || w.trim() === "";
    });
    if (missing.length > 0) throw new Error(`settings kit: ${id} is an overseer model row with no copy.words for ${missing.join(", ")}`);
  }
  onMount(() => {
    ensureDelegateCatalog();
    if (props.copy?.offer === "background") void ensureModelPolicy().catch(() => undefined);
  });
  const live = !isServer ? liveOptions.acquire() : null;
  if (!isServer) onCleanup(() => liveOptions.release());
  // Item 173: mergeProps keeps the caller's getters (optionsFailed/retryOptions from PageView's offer read) reactive
  // instead of freezing them by spreading props; the row's own live read failed when the resource's error is set (it
  // is the Error object, never `true`).
  return ModelRowShell(
    mergeProps(props, {
      kind: "worker",
      Picker: WorkerPicker,
      live,
      get noEffort() {
        return props.copy?.effort === false;
      },
      get offer() {
        return props.copy?.offer;
      },
      pickerAfter: () => WorkerLoadingLine({ id, field: props.field as RowProps<unknown>["field"], copy: props.copy as RowCopy<unknown> | undefined, live }),
      liveFailed: () => live !== null && live[0].error !== undefined,
      retryCatalog: () => {
        if (live) void live[1].refetch();
        else ensureDelegateCatalog();
        if (props.copy?.offer === "background") void loadModelPolicy().catch(() => undefined);
      },
    }) as never,
  );
}

/** PageView's drawer for a page worker model row (item 158): draw with rowDrawers.modelWorker. */
export const MODEL_WORKER_ROW_DRAWER: RowDrawer = (props: RowDrawerProps) =>
  ModelWorkerRow({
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
