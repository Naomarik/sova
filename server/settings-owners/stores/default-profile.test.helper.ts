// The chosen default: none while the file is missing or refused, or an older build's "off".
import { chosenDefault } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => ({ version: 1, profile: chosenDefault(doc) ?? null }), base: { version: 1, profile: "mine" } };
