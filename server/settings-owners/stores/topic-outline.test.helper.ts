// What the owner reads from the file is the chain it runs: kept here under the key it lives at.
import { readSummarizerSettings, viaFile } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => ({ summarizers: viaFile(readSummarizerSettings)(doc).settings }), base: {} };
