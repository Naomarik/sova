import { parseTextSize } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: (doc) => parseTextSize(typeof doc === "string" ? doc : null), base: {} };
