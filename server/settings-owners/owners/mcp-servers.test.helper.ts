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
  "mcp-servers.new-chats": {
    store: "mcp-rows",
    pick: (s) => s.settings.newChats,
    // server/mcp/store.ts reads it through inForce (mcpRowInForce). By hand: the stored boolean when it is one, else on (true).
    expect: (doc) => {
      const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
      const s = obj(doc) && obj(doc.settings) ? doc.settings : {};
      return typeof s.newChats === "boolean" ? s.newChats : true;
    },
  },
  "mcp-servers.tools": {
    store: "mcp-rows",
    pick: (s) => s.settings.offTools,
    // server/mcp/store.ts reads it through inForce (mcpRowInForce). By hand: a list of strings as stored, else none ([]).
    expect: (doc) => {
      const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
      const s = obj(doc) && obj(doc.settings) ? doc.settings : {};
      return Array.isArray(s.offTools) && s.offTools.every((t) => typeof t === "string") ? s.offTools : [];
    },
    samples: [["search"], ["a", "a", "b"], ["a", 3]],
  },
};
