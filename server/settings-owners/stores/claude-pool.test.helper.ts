// The pool document as the pool agent reads its file: one it refuses is the empty pool.
import { emptyDoc, parseDoc } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => parseDoc(doc) ?? emptyDoc(), base: { version: 1, keeper: { value: "dev-a", at: 1, by: "dev-a" }, order: { value: [], at: 1, by: "dev-a" }, logins: {} } };
