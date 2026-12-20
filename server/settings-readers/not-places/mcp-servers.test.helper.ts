// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/mcp/view.ts": { why: "Settings → MCP Servers' list and a project page's: the rows the screens show (only server/mcp/routes.ts answers with them)" },
  "server/mcp/rows.ts": { why: "a server's row as Settings → MCP Servers and a project page show it: its switches, tools, approval and state" },
};
