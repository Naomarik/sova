// The library as every reader reads it: absent or refused is an empty one (a refused one sends chats to the older
// helper files instead, which no setting here keeps).
// An absent library is empty (the built-ins apply); one that can't be read resolves from the older helper files.
import { legacyHelpers, libraryOf, resolvesFromLegacy } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => ({ version: 1, profiles: resolvesFromLegacy(doc) ? legacyHelpers() : (libraryOf(doc) ?? []) }), base: { version: 1, profiles: [] } };
