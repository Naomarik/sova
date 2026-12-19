import { parseKeyboardPick } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: (doc) => parseKeyboardPick(typeof doc === "string" ? doc : null), base: {} };
