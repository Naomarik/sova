// The file as every send reads it, strictly: one it can't use is off.
import { outreachOf } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => outreachOf(doc).file, base: { version: 1, sender: "off", acceptFrom: [], paused: false } };
