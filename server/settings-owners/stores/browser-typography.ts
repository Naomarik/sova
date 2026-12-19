import { parseTypography } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: (doc) => parseTypography(doc === undefined ? null : JSON.stringify(doc)), base: {} };
