// The list as every reader reads it: one that can't be read, or has no mcpServers object, lists no server.
import { mcpListOf } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => ({ mcpServers: mcpListOf(doc).entries }), base: { mcpServers: {} } };
