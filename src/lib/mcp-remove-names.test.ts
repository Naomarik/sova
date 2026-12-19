// Run: pnpm test -- src/lib/mcp-remove-names.test.ts
// Desk 4 P8: each server's Remove is named "Remove <server>" on its card button and its confirm (Kit 82/78 via
// ButtonRow name + confirmCopy), and the secret's Remove is named "Remove API_KEY". Rendered with Solid's SSR build
// over the live factory and its cards form (the same editor McpSettings.tsx hands PageView).
// Time (R6): about 2–3 s fresh (the component graph is compiled for SSR once per run, in a temp dir).
import assert from "node:assert/strict";
import { test } from "node:test";

// The SSR helper stays plain .mjs (node runs it uncompiled), so it has no types; its one export.
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const { makeMcpEditors } = await importSsr(new URL("../components/McpSettings.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const { createMcpServersLive } = await import("./mcp-servers-screen");
const { plainCells } = await import("./settings-kit/cells");
const { sampleRow, serversOf } = await import("./mcp-servers-states.test.helper");

const row = sampleRow({ id: "notes", name: "notes", state: "connected", secrets: [{ name: "API_KEY", saved: true }], tools: [] });

test("Remove is named 'Remove notes' on the card and its confirm, and the secret's Remove is 'Remove API_KEY'", async () => {
  const live = createMcpServersLive({
    transport: async () => new Response("no route", { status: 404 }),
    cells: plainCells,
    fetchServers: async () => serversOf([row]),
    every: () => () => {},
    openBlank: () => null,
  });
  await live.open();
  live.patchRow("notes", { opened: true });
  const p = {
    fields: {
      "mcp-servers.new-chats": live.formRows.field("mcp-servers.new-chats"),
      "mcp-servers.tools": live.formRows.field("mcp-servers.tools"),
      "mcp-servers.secrets": live.formRows.field("mcp-servers.secrets"),
      "mcp-servers.sign-ins": live.formRows.field("mcp-servers.sign-ins"),
    },
    part: (id: string, spec: never) => live.formRows.part(id as never, spec),
  } as never;
  const editors = makeMcpEditors(live.source);
  const cardHtml = renderToString(() => editors["server-details"](p));
  const removeBtn = /<div\b[^>]*data-item="mcp-servers\.remove-server"[^>]*>[\s\S]*?(<button\b[^>]*>)/.exec(cardHtml)?.[1];
  assert.ok(removeBtn, `the server Remove button is drawn: ${cardHtml.slice(0, 300)}`);
  assert.match(removeBtn, /\saria-label="Remove notes"/, `the server Remove button is named "Remove notes": ${removeBtn}`);
  const secretBtn = /<div\b[^>]*data-item="mcp-servers\.remove-secret"[^>]*>[\s\S]*?(<button\b[^>]*>)/.exec(cardHtml)?.[1];
  assert.ok(secretBtn, "the secret Remove button is drawn");
  assert.match(secretBtn, /\saria-label="Remove API_KEY"/, `the secret Remove is named "Remove API_KEY": ${secretBtn}`);
  // Its confirm (Kit's confirm, item 65) is named "Remove notes?" and its own button keeps the visible "Remove".
  const binding = live.source.removeAction(row);
  void binding.press(() => new Promise(() => {}));
  const openHtml = renderToString(() => editors["server-details"](p));
  const group = /<div\b[^>]*role="group"[^>]*data-item="mcp-servers\.remove-server#confirm"[^>]*>/.exec(openHtml)?.[0];
  assert.ok(group, "the confirm group is drawn");
  assert.match(group, /\saria-label="Remove notes\?"/, `the confirm group is named "Remove notes?": ${group}`);
  live.dispose();
});
