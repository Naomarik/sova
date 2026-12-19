import { parseCompressWork } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: (doc) => parseCompressWork(typeof doc === "string" ? doc : null), base: {} };
