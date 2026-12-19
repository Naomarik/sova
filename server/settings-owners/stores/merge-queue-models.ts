import { inQueueDir, readModels } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: (doc) => readModels(inQueueDir("models.json", doc)), base: {} };
