import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → MCP Servers' page (shared/settings-kit/page.ts), as its brief places the 71 inventory items
 * (settings-parallel/briefs/mcp-servers.md): the Add/Edit form at the top, then the server cards (design J's inline
 * form above the stack of cards; the inventory's "Server details" is a grouping label only — no on-screen heading).
 *
 * The screen has two openable section addresses (append-only): `add-edit` (the Add Server button and the inline
 * Add/Edit form) and `server-details` (the empty state and the server cards). Secrets and sign-in are parts of one
 * card, reached through that row, never openable sections of their own.
 *
 * Every control is a declaration's: the Add/Edit form is the screen's G3 editor over the `mcp-servers.servers`
 * composite (parts: Name, Address, Command, Paste from Another Tool, Secret's Name, Secret) with its two actions
 * (Add and Check, Save and Check); the cards are the screen's G3 editor over the per-server declarations
 * (`mcp-servers.new-chats`, `mcp-servers.tools`, `mcp-servers.secrets`, `mcp-servers.sign-ins`) with the four card
 * actions (Approve, Check Again, Remove, Remove secret). The when-line prints nothing (ruling 8); every label, hint
 * and warning is today's wording (src/lib/mcp.ts).
 */
export const PAGE = {
  screen: "mcp-servers",
  intro: "Servers on this computer. Each project's own servers are on its project page.",
  sections: [
    {
      id: "add-edit",
      items: [
        {
          editor: "add-edit",
          settings: ["mcp-servers.servers"],
          actions: ["mcp-servers.add-server", "mcp-servers.edit-server"],
        },
      ],
    },
    {
      id: "server-details",
      title: "Servers",
      end: "add-button",
      items: [
        { view: "empty", parts: ["frame:mcp-servers#empty"] },
        {
          editor: "server-details",
          settings: ["mcp-servers.new-chats", "mcp-servers.tools", "mcp-servers.secrets", "mcp-servers.sign-ins"],
          actions: ["mcp-servers.approve", "mcp-servers.check", "mcp-servers.remove-server", "mcp-servers.remove-secret"],
        },
      ],
    },
  ],
} as const satisfies Page<"mcp-servers">;
