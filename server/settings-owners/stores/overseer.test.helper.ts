import { readOverseerSettings, viaFile } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: viaFile(readOverseerSettings), base: { version: 2 } };
