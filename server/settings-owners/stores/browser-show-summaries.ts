import { parseShowSummaries } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: (doc) => parseShowSummaries(typeof doc === "string" ? doc : null), base: {} };
