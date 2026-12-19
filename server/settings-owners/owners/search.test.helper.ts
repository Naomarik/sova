// The owners' readers for this screen's settings.
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "search.local-service": {
    store: "search-settings",
    pick: (s) => s.localService,
    // server/web/local-service.ts reads it through inForce (searchInForce). By hand: on only when a version 1 file stores true.
    expect: (doc) => typeof doc === "object" && doc !== null && !Array.isArray(doc) && (doc as Record<string, unknown>).version === 1 && (doc as Record<string, unknown>).localService === true,
  },
};
