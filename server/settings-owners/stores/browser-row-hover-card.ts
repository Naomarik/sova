import { parseRowHoverCard } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: (doc) => parseRowHoverCard(typeof doc === "string" ? doc : null), base: {} };
