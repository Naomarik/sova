// The records as their read point reads them: an empty record when the file is missing, unreadable or malformed.
import { devModeInForce } from "../../extension-dev";
import { inState } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = {
  read: (doc) => ({ version: 1, dev: inState("extension-dev.json", doc, () => devModeInForce()["extensions.dev-mode"].value) }),
  base: { version: 1, dev: {} },
};
