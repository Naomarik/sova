import { inQueueDir, readScanOverride } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => ({ v: 1, level: readScanOverride(inQueueDir("scan.json", doc))?.level ?? null }), base: { v: 1 } };
