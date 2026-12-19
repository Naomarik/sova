// The policy file is read from its one place (fixed when the module loads, under the scratch agent dir); while it is
// missing the owner reads the older Subagent models file, which the store declares as its legacy file (item 105).
import { LEGACY_POLICY, policyOf } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => policyOf(doc), legacy: { file: "subagents/settings.json", doc: LEGACY_POLICY }, base: { version: 1, subagentDisabledModels: [] } };
