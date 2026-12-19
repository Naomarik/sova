// The owners' readers for this screen's settings.
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "search.local-service": { store: "search-settings", pick: (s) => s.localService },
};
