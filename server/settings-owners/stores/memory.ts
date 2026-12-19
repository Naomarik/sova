import { normalizeMemorySettings } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = { read: normalizeMemorySettings, base: { version: 1, summarizer: { primary: { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" }, fallback: null } } };
