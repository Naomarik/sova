// The definition read whole and strictly, as the queue reads the target's: refused is no definition.
import { defOf } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => ({ version: 1, ...(defOf(doc) ?? {}) }), base: { version: 1 } };
