import { readSearchSettings, viaFile } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: viaFile(readSearchSettings), base: { version: 1 } };
