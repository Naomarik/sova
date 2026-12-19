import { voiceOf } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => voiceOf(doc), base: { version: 1, models: {}, devices: {} } };
