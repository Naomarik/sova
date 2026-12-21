// The effective setting every reader reads, with no environment pin: no file is Free, one that can't be read is off.
import { publicLinksOf } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => publicLinksOf(doc).file, base: { version: 1, route: "quick" } };
