// Run: pnpm test -- src/lib/settings-r2-mcp-servers.test.ts
// Rule R2's per-setting tests for Settings → MCP Servers: generated from its five declarations
// (shared/settings/mcp-servers.ts) and run through the screen's own immediate forms
// (src/lib/settings-forms/mcp-servers.ts). Exempt from the generator: `mcp-servers.servers` (composite editor),
// `mcp-servers.secrets` and `mcp-servers.sign-ins` (secrets: never read back). `mcp-servers.new-chats` (switch) and
// `mcp-servers.tools` (list, G2) are per-row stores (`mcp-rows`: `~s/mcp/<row key>.json`), so Kit item 84's
// generator drives both through the form's per-row record keyed by row id (one seeded row's edges plus a
// second-row-untouched case). The hand-written proof over the same form is in
// src/lib/settings-kit-mcp-servers.test.ts.
// World: a small in-memory per-row store (newChats boolean, offTools list) behind the screen's own list/PATCH routes,
// so this file imports no server app and stays fast. Time (R6): 0.1-0.3 s fresh.
import type { McpServerRow } from "../../shared/mcp";
import type { Setting } from "../../shared/settings/declare";
import type { R2World } from "./settings-kit/r2.test.helper";
import { r2Suite } from "./settings-kit/r2.test.helper";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { FORMS } from "./settings-forms/index";

interface RowState {
  newChats: boolean;
  offTools: string[];
}

const rows = new Map<string, RowState>();
const rowOf = (key: string): RowState => rows.get(key) ?? { newChats: true, offTools: [] };
const serverRow = (key: string): McpServerRow => {
  const r = rowOf(key);
  return {
    id: key,
    name: key,
    source: "computer",
    kind: "command",
    state: "connected",
    toolCount: 0,
    newChats: r.newChats,
    tools: [],
    errors: [],
    signsIn: false,
    entry: { version: "v1", values: [], secrets: [], unpinned: false },
    secrets: [],
    edit: { command: "" },
  };
};

const transport = async (path: string, init?: RequestInit): Promise<Response> => {
  const method = init?.method ?? "GET";
  if (method === "GET" && path === "/api/mcp/servers") return Response.json({ servers: [...rows.keys()].map(serverRow) });
  const patch = /^\/api\/mcp\/rows\/([^/]+)$/.exec(path);
  if (method === "PATCH" && patch) {
    const key = decodeURIComponent(patch[1]!);
    const body = JSON.parse(String(init?.body)) as { newChats?: boolean; tool?: string; on?: boolean };
    const cur = { ...rowOf(key) };
    if (typeof body.newChats === "boolean") cur.newChats = body.newChats;
    else if (typeof body.tool === "string" && typeof body.on === "boolean") {
      const off = new Set(cur.offTools);
      if (body.on) off.delete(body.tool);
      else off.add(body.tool);
      cur.offTools = [...off];
    }
    rows.set(key, cur);
    return Response.json(serverRow(key));
  }
  return new Response("no route", { status: 404 });
};

const world: R2World = {
  makeForm: (spec) => createForm(spec, transport, plainCells),
  transport,
  readOwner: (id, rowKey) => {
    const row = rowOf(rowKey ?? "");
    if (id === "mcp-servers.new-chats") return row.newChats;
    if (id === "mcp-servers.tools") return [...row.offTools];
    return undefined;
  },
  remove: (_id, rowKey) => {
    if (rowKey !== undefined) rows.delete(rowKey);
    else rows.clear();
  },
  seedRow: (decl: Setting<any>, rowKey, value) => {
    const cur = { ...rowOf(rowKey) };
    if (decl.id === "mcp-servers.new-chats") cur.newChats = value === true;
    else if (decl.id === "mcp-servers.tools") cur.offTools = Array.isArray(value) ? [...(value as string[])] : [];
    rows.set(rowKey, cur);
  },
};

await r2Suite("mcp-servers", FORMS["mcp-servers"], { world });
