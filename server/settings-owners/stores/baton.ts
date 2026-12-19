import { readBatonSettings, viaFile } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: viaFile(readBatonSettings), base: {} };
