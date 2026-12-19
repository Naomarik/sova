// Yours as the listings read the file: one profile it refuses and none of yours is listed.
import { mineOf } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: (doc) => ({ version: 1, profiles: mineOf(doc) ?? [] }), base: { version: 1, profiles: [] } };
