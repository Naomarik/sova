/**
 * Settings → MCP Servers' test-side snapshots (rule R1's named states; Desk 2: fixtures live in *.test.helper.*,
 * never in the screen module). Every value here is a server row as the wire carries it (shared/mcp.ts), so the R1
 * renders read the same fields the screen and the card editor draw.
 */
import type { McpServerRow, McpServers } from "../../shared/mcp";

/** A whole server row on this computer; override only the fields a state shows. */
export function sampleRow(over: Partial<McpServerRow> = {}): McpServerRow {
  return {
    id: "alpha",
    name: "alpha",
    source: "computer",
    kind: "command",
    state: "connected",
    toolCount: 2,
    newChats: true,
    tools: [
      { name: "read_notes", description: "Read the notes", tokens: 120, on: true },
      { name: "write_notes", tokens: 120, on: false },
    ],
    errors: [],
    lastCheck: { at: 1_700_000_000_000, ok: true },
    signsIn: false,
    entry: { version: "v1", runs: "node alpha.js", values: ["API_TOKEN"], secrets: ["API_TOKEN"], unpinned: false },
    secrets: [{ name: "API_TOKEN", saved: true }],
    edit: { command: "node alpha.js" },
    ...over,
  };
}

/** A connected address server that signs in (the sign-in dialog's row). */
export function addressRow(over: Partial<McpServerRow> = {}): McpServerRow {
  return sampleRow({
    id: "sentry",
    name: "sentry",
    kind: "address",
    signsIn: true,
    tools: [],
    secrets: [],
    entry: { version: "v2", address: "https://mcp.example/sse", values: [], secrets: [], unpinned: false },
    edit: { address: "https://mcp.example/sse" },
    ...over,
  });
}

export const serversOf = (rows: readonly McpServerRow[]): McpServers => ({ servers: [...rows] });
