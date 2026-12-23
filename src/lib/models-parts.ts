/**
 * Settings → Models' part specs, DOM-free: each provider/model switch is a part of one of the four policy lists, and
 * each At once box a part of the request-limits record, and each Instructions box a part of the instructions record (Kit item 93: editor-drawn per-item switches marked
 * `<id>#<item>`, named by filling the declared template). The editor and the tests bind these same specs.
 */
import { namedModel } from "../../shared/fireworks";
import { INSTRUCTION_LABEL, modelInstructionsRule, type InstructionField } from "../../shared/model-instructions";
import { LIMIT_RULE, type ProviderLimits } from "../../shared/provider-limits";
import { instructionOf, withInstruction, type InstructionTexts } from "./model-instructions";
import { providerName } from "./models-view";

const LIMIT_MIN = LIMIT_RULE.min;
const LIMIT_MAX = LIMIT_RULE.max;

export const hasRef = (list: readonly string[] | undefined, value: string): boolean => (list ?? []).some((e) => e.toLowerCase() === value.toLowerCase());
export const withoutRef = (list: readonly string[] | undefined, value: string): string[] => (list ?? []).filter((e) => e.toLowerCase() !== value.toLowerCase());
export const withRef = (list: readonly string[] | undefined, value: string): string[] => (hasRef(list, value) ? [...(list ?? [])] : [...(list ?? []), value.toLowerCase()]);

/** The declared template's words, filled for one item ("Enable <provider>" → "Enable zai"). */
export const filledLabel = (template: string, item: string): string => template.replace(/<[^>]+>/g, item);

const SPECS = new Map<string, unknown>();
const spec = <P,>(cacheKey: string, make: () => unknown): P => {
  let s = SPECS.get(cacheKey);
  if (!s) SPECS.set(cacheKey, (s = make()));
  return s as P;
};

export const providerOffSpec = (provider: string) =>
  spec(`providers-off#${provider}`, () => ({
    key: provider,
    label: filledLabel("Enable <provider>", providerName(provider)),
    kind: "switch",
    read: (whole: string[] | undefined) => !hasRef(whole, provider),
    toValue: (whole: string[] | undefined, on: boolean) => (on ? withoutRef(whole, provider) : withRef(whole, provider)),
  }));

export const subagentProviderSpec = (provider: string) =>
  spec(`subagent-providers-off#${provider}`, () => ({
    key: provider,
    label: filledLabel("Allow subagents to use <provider>", providerName(provider)),
    kind: "switch",
    read: (whole: string[] | undefined) => !hasRef(whole, provider),
    toValue: (whole: string[] | undefined, on: boolean) => (on ? withoutRef(whole, provider) : withRef(whole, provider)),
  }));

export const modelOffSpec = (ref: string, name: string) =>
  spec(`models-off#${ref}`, () => ({
    key: ref,
    label: filledLabel("Enable <model>", name),
    kind: "switch",
    read: (whole: string[] | undefined) => !hasRef(whole, ref),
    toValue: (whole: string[] | undefined, on: boolean) => (on ? withoutRef(whole, ref) : withRef(whole, ref)),
  }));

export const subagentModelSpec = (ref: string, name: string) =>
  spec(`subagent-models-off#${ref}`, () => ({
    key: ref,
    label: filledLabel("Allow subagents to use <model>", name),
    kind: "switch",
    read: (whole: string[] | undefined) => !hasRef(whole, ref),
    toValue: (whole: string[] | undefined, on: boolean) => (on ? withoutRef(whole, ref) : withRef(whole, ref)),
  }));

export const limitPartSpec = (provider: string) =>
  spec(`request-limits#${provider}`, () => ({
    key: provider,
    label: `Requests at once for ${providerName(provider)}`,
    kind: "number",
    rule: { ...LIMIT_RULE, label: `${providerName(provider)}'s At once` },
    read: (whole: ProviderLimits | undefined) => whole?.[provider] ?? null,
    toValue: (whole: ProviderLimits | undefined, part: number | null) => {
      const next: ProviderLimits = { ...(whole ?? {}) };
      if (part === null || part === undefined) delete next[provider];
      else next[provider] = part;
      return next;
    },
  }));

/** One model's Main chat or Subagents text, a part of the instructions record. `name`: the model as its row's switches name it. */
export const instructionSpec = (ref: string, field: InstructionField, name = namedModel(ref)) =>
  spec(`instructions#${ref}#${field}`, () => ({
    key: `${ref}#${field}`,
    label: `${INSTRUCTION_LABEL[field]} instructions for ${name}`,
    kind: "text",
    rule: modelInstructionsRule(ref, field, name),
    read: (whole: InstructionTexts | undefined) => instructionOf(whole, ref, field),
    toValue: (whole: InstructionTexts | undefined, text: string) => withInstruction(whole, ref, field, text),
  }));

/** The whole number rule's edges the screen's At once boxes are checked by (the shared LIMIT_RULE). */
export const LIMIT_EDGES = { min: LIMIT_MIN, max: LIMIT_MAX };
