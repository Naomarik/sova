/**
 * Settings kit (items 61/182): the worker picker's background offer (Summaries' summary line SUM-010/SUM-032) in its
 * own module over the shared worker core: Backend + Model (no Effort when effort: false), the models a background job
 * may run on (Antigravity's left out), marked " — turned off" by the global model policy only — never Delegate's
 * subagent `denied` — and a stored model the list doesn't hold kept listed with the screen's not-verified /
 * not-offered suffix, in the screen's plain-data words and backend order; copy.none is supported (Summaries'
 * fallback switch). The combined ModelRow dispatches offer: "background" here; Summaries passes
 * MODEL_WORKER_BACKGROUND_DRAWER, so its open loads no overseer or delegate-row code. Own module, never the shared
 * page chunk.
 */
import type { DelegateBackendId, DelegateOptions } from "../../../shared/protocol";
import type { ModelWords, RowDrawer } from "../../../shared/settings-kit";
import { backendModels, findListedModel, modelSelectOptions, sessionScoped, unlistedClaudeAlias, type DraftChoice, type SelectOption } from "../../lib/delegate-form";
import { refLabels } from "../../lib/model-names";
import { claudeName as claudeModelName } from "../../../pi-config/extensions/claude-code/catalog.ts";
import { loadModelPolicy, type ModelPolicy } from "../../lib/model-policy";
import { forBackgroundJobs } from "../../../shared/antigravity";
import { ensureModelPolicy, modelPolicy } from "./model-catalog";
import { workerDrawer, workerRow, type WorkerPickerHooks } from "./model-worker-core";
import { orderedBackends, wordedOptions } from "./model-worker-words";
import { NONE_SUPPORT } from "./model-none";
import { UnusableBanner } from "./model-unusable";
import type { ModelRowProps } from "./model-row-shell";
import { followField } from "./follow-field";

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

/** The model row with the worker picker, the background offer (item 61): its words validation, policy reads and options, then the shared shell. */
export function ModelWorkerBackgroundRow<T>(props: ModelRowProps<T>) {
  return followField(props, ModelWorkerBackgroundRowFor);
}
function ModelWorkerBackgroundRowFor<T>(props: ModelRowProps<T>) {
  const id = props.field.decl.id;
  const background = () => props.copy?.offer === "background";
  // Item 61: a background offer needs the screen's own words for every mark (plain data, required with the offer).
  if (background()) {
    const missing = (["turnedOff", "notVerified", "notOffered", "choose", "checking"] as const).filter((k) => {
      const w = props.copy?.words?.[k];
      return typeof w !== "string" || w.trim() === "";
    });
    if (missing.length > 0) throw new Error(`settings kit: ${id} is a background model row with no copy.words for ${missing.join(", ")}`);
  }
  const hooks: WorkerPickerHooks = {
    offerOptions: (options) => (background() ? forBackgroundJobs(options) : options),
    modelOptions: (options, choice, words) =>
      background() ? backgroundOptions(options, choice, modelPolicy(), words ?? {}) : wordedOptions(modelSelectOptions(options, choice), words),
    backends: orderedBackends,
  };
  return workerRow(props, {
    hooks,
    onMount: () => {
      if (background()) void ensureModelPolicy().catch(() => undefined);
    },
    retryExtra: () => {
      if (background()) void loadModelPolicy().catch(() => undefined);
    },
    none: NONE_SUPPORT,
    unusable: UnusableBanner,
  });
}

/** PageView's drawer for a page background worker model row (item 61/182): draw with rowDrawers.modelWorker. */
export const MODEL_WORKER_BACKGROUND_DRAWER: RowDrawer = workerDrawer(ModelWorkerBackgroundRow);
