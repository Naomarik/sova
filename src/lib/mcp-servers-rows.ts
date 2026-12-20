/**
 * Settings → MCP Servers' card rows, keyed by row id and reconciled in place: a switch's answer, Check Again or the
 * 30 s list read updates each row's fields on its existing object, so every card keeps its element — focus, a secret
 * box being typed in, and scroll survive (Desk 3 P6, as today's list did through lib/poll.ts). Solid's store does the
 * keyed reconcile (reconcile by `id`); the screen factory itself stays DOM-free. Must be called under a reactive
 * owner: McpSettings.tsx, or solid.createRoot in src/lib/mcp-servers-rows.browser.test.ts.
 */
import { createEffect } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { McpServerRow } from "../../shared/mcp";

/** The standing rows as store proxies keyed by `id`: the same row keeps its object (and its card) across every read. */
export function createKeyedRows(read: () => readonly McpServerRow[]): () => readonly McpServerRow[] {
  // The first render (SSR has no effects) draws the standing rows as they are; in the browser the effect below keeps
  // the store reconciled with every later answer.
  const [state, setState] = createStore<{ rows: McpServerRow[] }>({ rows: [...read()] });
  createEffect(() => {
    setState("rows", reconcile([...read()], { key: "id" }));
  });
  return () => state.rows;
}
