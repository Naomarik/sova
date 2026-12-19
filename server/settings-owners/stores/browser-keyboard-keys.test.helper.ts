// The keys last in force, kept as the set in force's table is written (src/lib/keyboard-sets.ts putInForce): action ids.
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => (doc !== null && typeof doc === "object" && !Array.isArray(doc) ? doc : {}), base: {} };
