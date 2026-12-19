// The gate's whole-file strict read: a file it refuses is the defaults (limitsInEffect).
import { parseProviderLimits } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = {
    read: (doc) => {
      const r = parseProviderLimits(doc);
      return { version: 1, limits: r.ok ? r.value.limits : { zai: 5, "ollama-cloud": 10 } };
    },
    base: { version: 1, limits: {} },
  };
