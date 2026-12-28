import type { ModelInstructions } from "../../../shared/model-instructions";
import type { ProviderLimits, ProviderLimitsInfo } from "../../../shared/provider-limits";
import type { FormRead, FormSpec, ScreenForm, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import type { ScreenFormOptions } from "../settings-kit/form";
import { MODELS } from "../../../shared/settings/models";
import { changedInstructions, type InstructionTexts } from "../model-instructions";
import { cacheModelPolicy, rebasePolicy, samePolicy, type ModelPolicy } from "../model-policy";
import { modelsData, modelsLiveState } from "../models-state";
import { limitsDraftOf, limitsOfDraft, rebaseLimits, sameLimits } from "../provider-limits";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, route } from "../settings-kit/http";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(MODELS);

/** Settings → Models' three staged routes: the model policy (four lists), the request limits and the instructions (a record each). */
export const MODEL_POLICY_ROUTE = "/api/settings/models";
export const PROVIDER_LIMITS_ROUTE = "/api/settings/provider-limits";
export const MODEL_INSTRUCTIONS_ROUTE = "/api/settings/model-instructions";

type PolicyIds = "models.providers-off" | "models.models-off" | "models.subagent-providers-off" | "models.subagent-models-off";
type LimitIds = "models.request-limits";
type InstructionIds = "models.instructions";

/** The policy file's four lists as the two forms' values. */
export const policyValuesOf = (p: ModelPolicy): Values<PolicyIds> => ({
  "models.providers-off": p.disabledProviders,
  "models.models-off": p.disabledModels,
  "models.subagent-providers-off": p.subagentDisabledProviders,
  "models.subagent-models-off": p.subagentDisabledModels,
});

/** The form's values back as the whole policy the route writes. */
export const policyOfValues = (v: Values<PolicyIds>): ModelPolicy => ({
  disabledProviders: [...v["models.providers-off"]],
  disabledModels: [...v["models.models-off"]],
  subagentDisabledProviders: [...v["models.subagent-providers-off"]],
  subagentDisabledModels: [...v["models.subagent-models-off"]],
});

/** The reads this form made, per transport: the one before the latest is the base its draft was edited from. */
const priorPolicy = new WeakMap<Transport, ModelPolicy>();
const latestPolicy = new WeakMap<Transport, ModelPolicy>();
const priorLimits = new WeakMap<Transport, ProviderLimits>();
const latestLimits = new WeakMap<Transport, ProviderLimits>();

async function readPolicy(t: Transport): Promise<FormRead<PolicyIds>> {
  const policy = await readRoute<ModelPolicy>(t, MODEL_POLICY_ROUTE);
  // The model picker follows the policy this screen reads and writes (src/lib/model-policy.ts cache).
  cacheModelPolicy(policy);
  const previous = latestPolicy.get(t);
  if (previous) priorPolicy.set(t, previous);
  latestPolicy.set(t, policy);
  return { values: policyValuesOf(policy) };
}

/**
 * The model policy, written whole (PUT /api/settings/models), as today: a list the person didn't move follows the
 * fresh read, and a list they moved is rebased onto it entry by entry (rebasePolicy), so an entry the TUI or a
 * linked computer wrote meanwhile on another switch stays.
 */
async function writePolicy(t: Transport, next: Values<PolicyIds>, fresh: FormRead<PolicyIds>): Promise<WriteAnswer<PolicyIds>> {
  const freshPolicy = policyOfValues(fresh.values);
  const base = priorPolicy.get(t) ?? freshPolicy;
  const merged = rebasePolicy(policyOfValues(next), base, freshPolicy);
  if (samePolicy(merged, freshPolicy)) return { ok: true, read: { values: policyValuesOf(freshPolicy) } };
  const a = await route<ModelPolicy>(t, MODEL_POLICY_ROUTE, { method: "PUT", body: merged });
  if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
  cacheModelPolicy(a.body);
  latestPolicy.set(t, a.body);
  return { ok: true, read: { values: policyValuesOf(a.body) } };
}

/** Settings → Models' switch form (the footer's "Models"): the four policy lists, each switch a part of one. */
export const MODELS_POLICY_FORM: FormSpec<PolicyIds> & { readonly screen: "models" } = {
  screen: "models",
  label: "Models",
  save: "staged",
  settings: ["models.providers-off", "models.models-off", "models.subagent-providers-off", "models.subagent-models-off"],
  read: readPolicy,
  write: writePolicy,
};

async function readLimits(t: Transport): Promise<FormRead<LimitIds>> {
  const info = await readRoute<ProviderLimitsInfo>(t, PROVIDER_LIMITS_ROUTE);
  // The screen's views read the last answer beside the form (the lowered limits, a file that can't be read).
  modelsLiveState.setLimits(info);
  const previous = latestLimits.get(t);
  if (previous) priorLimits.set(t, previous);
  latestLimits.set(t, info.limits);
  return { values: { "models.request-limits": info.limits } };
}

/**
 * The request limits, written whole (PUT /api/settings/provider-limits { limits }), as today: a provider the
 * person didn't touch follows the fresh read, an edited or cleared box is kept (rebaseLimits).
 */
async function writeLimits(t: Transport, next: Values<LimitIds>, fresh: FormRead<LimitIds>): Promise<WriteAnswer<LimitIds>> {
  const freshLimits = fresh.values["models.request-limits"];
  const base = priorLimits.get(t) ?? freshLimits;
  const draft = limitsDraftOf(next["models.request-limits"]);
  const rebased = limitsOfDraft(rebaseLimits(draft, base, freshLimits));
  if ("invalid" in rebased) return { ok: false, outcome: "refused", message: "The limits aren't valid.", partial: false };
  if (sameLimits(limitsDraftOf(rebased.limits), freshLimits)) return { ok: true, read: { values: { "models.request-limits": freshLimits } } };
  const a = await route<ProviderLimitsInfo>(t, PROVIDER_LIMITS_ROUTE, { method: "PUT", body: { limits: rebased.limits } });
  if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
  modelsLiveState.setLimits(a.body);
  latestLimits.set(t, a.body.limits);
  return { ok: true, read: { values: { "models.request-limits": a.body.limits } } };
}

/** Settings → Models' At once form (the footer's "Request limits"): one composite record over provider-limits.json. */
export const MODELS_LIMITS_FORM: FormSpec<LimitIds> & { readonly screen: "models" } = {
  screen: "models",
  label: "Request limits",
  save: "staged",
  settings: ["models.request-limits"],
  read: readLimits,
  write: writeLimits,
};

/** As the limits' reads above: the read before the latest is what the draft was edited from. */
const priorInstructions = new WeakMap<Transport, InstructionTexts>();
const latestInstructions = new WeakMap<Transport, InstructionTexts>();

async function readInstructions(t: Transport): Promise<FormRead<InstructionIds>> {
  const { models } = await readRoute<ModelInstructions>(t, MODEL_INSTRUCTIONS_ROUTE);
  const previous = latestInstructions.get(t);
  if (previous) priorInstructions.set(t, previous);
  latestInstructions.set(t, models);
  return { values: { "models.instructions": models } };
}

/**
 * Only the texts the person changed (PUT /api/settings/model-instructions is a patch by field), so one a linked
 * computer's sync wrote meanwhile stays.
 */
async function writeInstructions(t: Transport, next: Values<InstructionIds>, fresh: FormRead<InstructionIds>): Promise<WriteAnswer<InstructionIds>> {
  const base = priorInstructions.get(t) ?? fresh.values["models.instructions"];
  const a = await route<ModelInstructions>(t, MODEL_INSTRUCTIONS_ROUTE, { method: "PUT", body: changedInstructions(base, next["models.instructions"]) });
  if (!a.ok) {
    // The draft is still an edit of `base`: the save's own read is not what the next save compares with.
    latestInstructions.set(t, base);
    return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
  }
  latestInstructions.set(t, a.body.models);
  return { ok: true, read: { values: { "models.instructions": a.body.models } } };
}

/** Settings → Models' instructions form (the footer's "Model instructions"): each box a part of one record. */
export const MODELS_INSTRUCTIONS_FORM: FormSpec<InstructionIds> & { readonly screen: "models" } = {
  screen: "models",
  label: "Model instructions",
  save: "staged",
  settings: ["models.instructions"],
  read: readInstructions,
  write: writeInstructions,
};

/**
 * The screen's form options, shared by the page and R1 (ScreenFormOptions): while the limits file can't be read
 * (a 200 carrying its error), every At once box is off with the screen's own reason, so nothing can be staged and
 * Save won't overwrite the file; the switches of the policy form stay as they are.
 */
export const MODELS_FORM_OPTIONS: ScreenFormOptions = (spec) => {
  if (spec.label !== MODELS_LIMITS_FORM.label) return {};
  return { locked: (): string | null => (modelsData.limits()?.error ? "Couldn't read the request limits." : null) };
};

/** Settings → Models' forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"models">[] = [MODELS_POLICY_FORM, MODELS_LIMITS_FORM, MODELS_INSTRUCTIONS_FORM];
