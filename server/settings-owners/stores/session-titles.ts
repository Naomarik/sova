import { normalizeSessionTitleSettings } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: normalizeSessionTitleSettings, base: { version: 1 } };
