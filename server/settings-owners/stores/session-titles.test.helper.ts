import { normalizeSessionTitleSettings } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: normalizeSessionTitleSettings, base: { version: 1 } };
