import { loadDefaults, viaFile } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: viaFile((file) => loadDefaults(file)), base: { version: 1, model: "prov/model", thinking: "high" } };
