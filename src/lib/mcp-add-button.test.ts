// Run: pnpm test -- src/lib/mcp-add-button.test.ts
// Desks 3/4: Settings → MCP Servers' Add Server button is today's: off only while the Add/Edit form itself is being
// read, then on — while the list is still being read and after a failed read too (adding doesn't need the list; the
// server refuses a taken name itself). Rendered with Solid's SSR build: the form is loaded locally (its read is a
// promise, no network) while the list has never answered; a fresh unloaded form is the reading state.
// Time (R6): about 1–2 s fresh (the component graph is compiled for SSR once per run, in a temp dir).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { MCP_SERVERS_FORM } from "./settings-forms/mcp-servers";

// The SSR helper stays plain .mjs (node runs it uncompiled), so it has no types; its one export.
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const solid = await import("solid-js");
const { renderToString } = await import("solid-js/web");
const { makeMcpEditors } = await importSsr(new URL("../components/McpSettings.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const noNetwork = async (): Promise<Response> => {
  throw new TypeError("Failed to fetch");
};
/** The Add/Edit editor over one form binding (no list read happened: no list form is in this render). */
function addButton(form: ReturnType<typeof createForm<"mcp-servers.servers">>): string {
  const source = { add: () => ({ step: "closed" }), pressAddServer: () => {} } as never;
  const p = { fields: { "mcp-servers.servers": form.field("mcp-servers.servers") }, part: (id: string, spec: never) => form.part(id as never, spec) } as never;
  const html = renderToString(() => makeMcpEditors(source)["add-edit"](p));
  const button = /<button\b[^>]*data-item="mcp-servers\.servers#add"[^>]*>/.exec(html);
  assert.ok(button, `the Add Server button is drawn: ${html.slice(0, 400)}`);
  return button[0];
}

test("Add Server is enabled while the list has not answered, and off only while the Add/Edit form itself is unread", async () => {
  const loaded = createForm(MCP_SERVERS_FORM, noNetwork, plainCells);
  await loaded.load(); // its read is local: the form is ready, no list has answered
  assert.equal(loaded.loadError(), null);
  const on = addButton(loaded);
  assert.ok(!/\sdisabled(?:=""|\s|>|\/)/.test(on), `Add Server is on once its form is ready, before the list answers: ${on}`);
  const unread = createForm(MCP_SERVERS_FORM, noNetwork, plainCells);
  const off = addButton(unread);
  assert.ok(/\sdisabled(?:=""|\s|>|\/)/.test(off), `Add Server is off while its own form is still being read: ${off}`);
});
