// The tab last open, as Accounts opens on it with no link asking for one.
import { initialAccountTab } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => initialAccountTab(null, typeof doc === "string" ? doc : null), base: {} };
