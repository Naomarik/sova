// The file as every reader has it (server/model-instructions.ts readModelInstructions), from its place under the scratch state dir.
import { readModelInstructions } from "../../model-instructions";
import { inState } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => ({ version: 1, ...inState("model-instructions.json", doc, readModelInstructions) }), base: { version: 1, models: {} } };
