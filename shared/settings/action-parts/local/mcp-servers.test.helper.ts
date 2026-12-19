// Reviewed: buttons on this screen's settings' or actions' parts that change only the page, by item id.
export const LOCAL_PARTS: Readonly<Record<string, string>> = {
  "MCP-002": "src/components/McpSettings.tsx: Add Server opens the add dialog; its Save is the setting's own save",
  "MCP-021": "src/components/McpAddServer.tsx: Cancel closes the add dialog; nothing is sent",
  "MCP-024": "src/components/McpAddServer.tsx: Close dismisses the result row",
  "MCP-025": "src/components/McpServerRow.tsx: the row's name expands its details",
  "MCP-051": "src/components/McpServerRow.tsx: Edit opens the edit form; its Save is the setting's own save",
  "MCP-059": "src/components/McpServerRow.tsx: Replace opens a blank field; Save Secret sends it",
  "MCP-063": "src/components/McpServerRow.tsx: Cancel closes the replacement field; nothing is sent",
  "MCP-055": "src/components/McpServerRow.tsx: Keep declines the removal's question; the confirmation's proof declines it",
};
