import { inQueueDir, readOverride } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => ({ how: readOverride(inQueueDir("strategy.json", doc))?.how ?? null }), base: {} };
