// The policy file is read from its one place (fixed when the module loads, under the scratch agent dir); the old
// Subagent models file it falls back to is never there.
import { policyOf } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: (doc) => policyOf(doc), base: { version: 1, subagentDisabledModels: [] } };
