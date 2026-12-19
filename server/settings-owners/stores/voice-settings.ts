import { voiceOf } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: (doc) => voiceOf(doc), base: { version: 1, models: {}, devices: {} } };
