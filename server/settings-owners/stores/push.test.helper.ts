import { parsePushSettings } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => parsePushSettings(doc, false), base: { version: 1 } };
