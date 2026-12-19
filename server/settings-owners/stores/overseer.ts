import { readOverseerSettings, viaFile } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: viaFile(readOverseerSettings), base: { version: 2 } };
