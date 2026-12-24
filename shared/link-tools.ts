/**
 * The tools that open one web page by its address, whose call's line is that address. One copy of the rule, so an
 * address the Gallery lists (src/lib/gallery.ts) is one the light rows keep whole (server/transcript-rows.ts). Pure:
 * no DOM, no fs, no Solid.
 */

/** Sova's own, and the names other web tools go by (Claude Code's WebFetch). */
const LINK_TOOLS: ReadonlySet<string> = new Set(["read_link", "fetch_content", "web_fetch", "webfetch"]);

/** Whether a tool opens a page by its address, whatever its name's case; Sova's own under its Claude Code name too.
    Another MCP server's `read_link` is not one. */
export const isLinkTool = (tool: string | undefined): boolean => LINK_TOOLS.has((tool ?? "").toLowerCase().replace(/^mcp__sova__/, ""));
