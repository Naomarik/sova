// Run: pnpm test -- src/lib/mcp-add-button.test.ts
// Desks 3/4: Settings → MCP Servers' Add Server button is never disabled, as today: it opens the inline form while
// the first list read is in flight and after a failed read (adding doesn't need the list; the server refuses a taken
// name itself). Rendered with Solid's SSR build; the screen has no list answer yet when it first draws.
// Time (R6): about 1–2 s fresh (the component graph is compiled for SSR once per run, in a temp dir).
import assert from "node:assert/strict";
import { test } from "node:test";

// The SSR helper stays plain .mjs (node runs it uncompiled), so it has no types; its one export.
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const solid = await import("solid-js");
const { renderToString } = await import("solid-js/web");
const { McpSettingsSection } = await importSsr(new URL("../components/McpSettings.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

test("Add Server is enabled before the list has answered (never disabled, as today)", () => {
  const html = renderToString(() => solid.createComponent(McpSettingsSection as never, {} as never));
  const button = /<button\b[^>]*data-item="mcp-servers\.servers#add"[^>]*>/.exec(html);
  assert.ok(button, `the Add Server button is drawn: ${html.slice(0, 400)}`);
  assert.ok(!/\sdisabled(?:=""|\s|>|\/)/.test(button[0]), `Add Server is never disabled: ${button[0]}`);
});
