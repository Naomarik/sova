import { parseAlignWorkerCard, strictOr } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: (doc) => strictOr(parseAlignWorkerCard, doc, { version: 1, on: false }), base: { version: 1 } };
