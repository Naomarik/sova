// The owners' readers for this screen's settings.
import { mcpListOf } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "mcp-servers.servers": {
    store: "mcp-list",
    pick: (s) => s.mcpServers,
    samples: [{ fs: { command: "npx", args: ["-y", "fs-server"] } }, { web: { url: "https://example.com/mcp" } }, { bad: { type: "nope" } }],
    parse: (_raw, doc) => {
      const r = mcpListOf(doc);
      return r.file === "ok" ? r.entries : undefined;
    },
  },
  "mcp-servers.new-chats": { store: "mcp-rows", pick: (s) => s.settings.newChats },
  "mcp-servers.tools": { store: "mcp-rows", pick: (s) => s.settings.offTools, samples: [["search"], ["a", "a", "b"], ["a", 3]] },
};
