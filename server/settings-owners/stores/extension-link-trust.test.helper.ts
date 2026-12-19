// The link trusts as their owner reads them: one it can't read trusts none.
import { inState, readLinkTrustFile } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => inState("extension-link-trust.json", doc, readLinkTrustFile), base: { version: 1, trusted: {} } };
