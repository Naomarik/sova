import { parseAlignWorkerCard, strictOr } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => strictOr(parseAlignWorkerCard, doc, { version: 1, on: false }), base: { version: 1 } };
