import { parseTypography } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => parseTypography(doc === undefined ? null : JSON.stringify(doc)), base: {} };
