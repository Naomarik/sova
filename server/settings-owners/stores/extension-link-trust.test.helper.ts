// The trusts as their read point reads them: an empty record when the file is missing, unreadable or malformed.
import { linkTrustInForce } from "../../extension-link-trust";
import { inState } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = {
  read: (doc) => ({ version: 1, trusted: inState("extension-link-trust.json", doc, () => linkTrustInForce()["extensions.link-trust"].value) }),
  base: { version: 1, trusted: {} },
};
