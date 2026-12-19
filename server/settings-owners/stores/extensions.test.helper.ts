// The manifest as its read point reads it: the entries in force, [] when the file is missing, unreadable or malformed.
import { extensionsInForce } from "../../extensions";
import { inState } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = {
  read: (doc) => ({ version: 1, extensions: inState("extensions.json", doc, () => extensionsInForce()["extensions.installed"].value) }),
  base: { version: 1, extensions: [] },
};
