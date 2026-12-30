import { parseEndReview, strictOr } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => strictOr(parseEndReview, doc, { version: 1, on: true }), base: { version: 1 } };
