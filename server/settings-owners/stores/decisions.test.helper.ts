import { normalizeDecisionSettings } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = {
    read: normalizeDecisionSettings,
    base: { version: 1, jev: { enabled: true }, fallback: null, features: { attention: false, tags: false }, exclusions: [], neverSendTui: false },
  };
