// The owners' readers for this screen's settings.
import { parseProviderLimits, policy } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "models.providers-off": policy("disabledProviders"),
  "models.models-off": { ...policy("disabledModels"), samples: [["openai/gpt"], ["z/b", "a/c", "A/C"], ["noslash"], [1]] },
  "models.subagent-providers-off": policy("subagentDisabledProviders"),
  "models.subagent-models-off": { ...policy("subagentDisabledModels"), samples: [["openai/gpt"], ["z/b", "a/c", "A/C"], ["noslash"], [1]] },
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
