// The owners' readers for this screen's settings.
import { parseInstructionsFile } from "../../../shared/model-instructions";
import { LEGACY_POLICY, parseProviderLimits, policy } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

type PolicyKey = "disabledProviders" | "disabledModels" | "subagentDisabledProviders" | "subagentDisabledModels";
const EMPTY_LISTS: Record<PolicyKey, string[]> = { disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const cleanList = (value: unknown, kind: "provider" | "model"): string[] | null => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") return null;
    const v = entry.trim().toLowerCase();
    if (!v) continue;
    if (kind === "provider" ? v.includes("/") : !v.includes("/")) return null;
    if (!out.includes(v)) out.push(v);
    if (out.length > 200) return null;
  }
  return out.sort();
};
/** The policy server/model-policy.ts read before the read point: a tolerant whole-document parse, the legacy file when the primary is missing. */
function handPolicy(doc: unknown): Record<PolicyKey, string[]> {
  const source = doc === undefined ? LEGACY_POLICY : doc;
  if (!isObj(source) || source.version !== 1) return EMPTY_LISTS;
  const unified = "subagentDisabledProviders" in source || "subagentDisabledModels" in source;
  const providers = cleanList(source.disabledProviders, "provider");
  const models = cleanList(source.disabledModels, "model");
  const subProviders = cleanList(source.subagentDisabledProviders, "provider");
  const subModels = cleanList(source.subagentDisabledModels, "model");
  if (!providers || !models || !subProviders || !subModels) return EMPTY_LISTS;
  return unified
    ? { disabledProviders: providers, disabledModels: models, subagentDisabledProviders: subProviders, subagentDisabledModels: subModels }
    : { ...EMPTY_LISTS, subagentDisabledProviders: providers, subagentDisabledModels: models };
}

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "models.providers-off": policy("disabledProviders"),
  "models.models-off": { ...policy("disabledModels"), samples: [["openai/gpt"], ["z/b", "a/c", "A/C"], ["noslash"], [1]] },
  "models.subagent-providers-off": policy("subagentDisabledProviders"),
  "models.subagent-models-off": { ...policy("subagentDisabledModels"), samples: [["openai/gpt"], ["z/b", "a/c", "A/C"], ["noslash"], [1]] },
  "models.instructions": {
    store: "model-instructions",
    pick: (s) => s.models,
    samples: [{ "openai/gpt": { main: "Draw diagrams." } }, { "a/b": { main: "x", subagents: "y" }, "a/c": { subagents: "z" } }, { "a/b": { main: "x".repeat(8001), subagents: "kept" } }, { noslash: { main: "x" } }, {}],
    parse: (_raw, doc) => {
      const r = parseInstructionsFile(doc);
      return r.ok ? r.value.models : undefined;
    },
  },
  "models.request-limits": {
    store: "provider-limits",
    pick: (s) => s.limits,
    samples: [{ openai: 3 }, { zai: 1, x: 999 }, { zai: 0 }, { "bad id!": 2 }, {}],
    parse: (_raw, doc) => {
      const r = parseProviderLimits(doc);
      return r.ok ? r.value.limits : undefined;
    },
  },
};
