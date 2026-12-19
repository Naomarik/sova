// The registry as every reader reads it: absent or malformed is no added login and no device entry.
import { accountsOf } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: (doc) => accountsOf(doc).value, base: { version: 1, logins: [], devices: {} } };
