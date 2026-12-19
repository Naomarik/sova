import { normalizeMemorySettings } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: normalizeMemorySettings, base: { version: 1, summarizer: { primary: { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" }, fallback: null } } };
