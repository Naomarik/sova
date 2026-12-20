import { readSearchSettings, viaFile } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: viaFile(readSearchSettings), base: { version: 1 } };
