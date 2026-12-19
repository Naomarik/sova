// The manifest as every reader lists it, from its place under the scratch state dir: one it can't read lists none.
import { extensionsOf } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => ({ version: 1, extensions: extensionsOf(doc) ?? [] }), base: { version: 1, extensions: [] } };
