// Settings whose places are proven in several test files, for this screen. The Claude logins and order (open pages,
// the login card, the Transport agent) are proven in accounts-claude.test.ts (part 1); the pool, the keys, the mesh
// world and every button stay in accounts.test.ts (part 0).
import type { Context } from "../../../shared/settings";

export const PARTS: Readonly<Record<string, readonly (readonly Context[])[]>> = {
  "accounts.claude-logins": [[], ["open-chats", "workers", "project-sessions", "search", "summaries", "usage", "server", "mesh"]],
  "accounts.claude-order": [[], ["open-chats", "workers", "project-sessions", "search", "summaries", "usage", "server", "mesh"]],
};
