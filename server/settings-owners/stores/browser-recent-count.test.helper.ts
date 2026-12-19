// This browser's values, each one stored string read by its module's own parse (src/lib).
import { normalizeRecentCount } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => normalizeRecentCount(doc ?? null), base: {} };
