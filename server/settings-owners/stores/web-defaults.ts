import { loadDefaults, viaFile } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: viaFile((file) => loadDefaults(file)), base: { version: 1, model: "prov/model", thinking: "high" } };
