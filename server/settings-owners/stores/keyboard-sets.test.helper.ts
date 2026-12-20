// The sets as the server reads the file, with a release of no actions: freezing Sova's defaults into each set is the
// owner's upkeep of every value alike, and would hide which value is in force.
import { keyboardSetsOf } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => keyboardSetsOf(doc), base: { version: 2, revision: 3, sets: [{ id: "default", name: "Default", defaults: {}, overrides: {} }] } };
