import { parsePushSettings } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: (doc) => parsePushSettings(doc, false), base: { version: 1 } };
