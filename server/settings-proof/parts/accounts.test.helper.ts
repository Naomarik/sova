// Settings whose places are proven in several test files, for this screen. The Claude logins and order (open pages,
// the login card, the Transport agent) are proven in accounts-claude.test.ts (part 1); the pool, the keys, the mesh
// world and every button stay in accounts.test.ts (part 0).
import type { Context } from "../../../shared/settings";

export const PARTS: Readonly<Record<string, readonly (readonly Context[])[]>> = {
  "accounts.claude-logins": [[], ["open-chats", "workers", "project-sessions", "search", "summaries", "usage", "server", "mesh"]],
  "accounts.claude-order": [[], ["open-chats", "workers", "project-sessions", "search", "summaries", "usage", "server", "mesh"]],
  "accounts.add-login": [["accounts", "mesh", "new-chats"], []],
  "accounts.sign-in-again": [["accounts"], []],
  "accounts.clear-login": [["accounts"], []],
  "accounts.remove-login": [["accounts", "mesh", "new-chats"], []],
  "accounts.return-login": [["mesh"], []],
  "accounts.take-back": [["mesh"], []],
  "accounts.remove-key": [["models", "mesh"], []],
  "accounts.test-key": [["accounts", "models", "decisions"], []],
  "accounts.openai-sign-in": [["open-chats", "models"], []],
  "accounts.openai-sign-out": [["open-chats", "models", "mesh"], []],
  "accounts.antigravity-check": [["models"], []],
};
