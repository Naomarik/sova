import { inQueueDir, readOverride } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: (doc) => ({ how: readOverride(inQueueDir("strategy.json", doc))?.how ?? null }), base: {} };
