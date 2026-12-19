import { parseRowHoverCard } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => parseRowHoverCard(typeof doc === "string" ? doc : null), base: {} };
