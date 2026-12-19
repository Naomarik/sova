// What the owner reads from the file is the summary line it runs: its stored summarizers as Settings names them,
// each kept entry with its own timeoutMs and maxBudgetUsd (item 76), else the extension's defaults, under the key it
// lives at.
import { lineModelsOfDoc } from "../../../pi-config/extensions/topic-outline/config.ts";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => ({ summarizers: lineModelsOfDoc(doc) }), base: {} };
