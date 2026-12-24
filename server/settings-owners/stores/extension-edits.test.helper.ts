// The extensions switched off, as their read point reads them: none when the file is missing, unreadable or malformed.
import { editsInForce } from "../../extension-edits";
import { inState } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = {
  read: (doc) => ({ version: 1, off: inState("extension-edits.json", doc, () => editsInForce()["extensions.edits"].value) }),
  base: { version: 1, off: {} },
};
