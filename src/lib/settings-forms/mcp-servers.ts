import type { McpNewServer, McpServerRow, McpServers, McpSignIn } from "../../../shared/mcp";
import type { FormRead, FormSpec, ScreenForm, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { MCP_SERVERS } from "../../../shared/settings/mcp-servers";
import { editedServer, newServer, type AddFields, type AddWay } from "../mcp";
import { draftOf, recordOf } from "../mcp-servers-parts";
import { knowDeclarations } from "../settings-kit/declarations";
import { UNREACHABLE } from "../settings-kit/http";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(MCP_SERVERS);

/** The Add/Edit form's settings: its draft is the composite `mcp-servers.servers` (parts: Name, Address, …). */
type ServerIds = "mcp-servers.servers";
/** The cards' form: each server row's New Chats switch, Use {tool} switches, saved secrets and sign-in address. */
export type RowIdsOf = "mcp-servers.new-chats" | "mcp-servers.tools" | "mcp-servers.secrets" | "mcp-servers.sign-ins";
type RowIds = RowIdsOf;

const SERVERS = "/api/mcp/servers";
export const mcpRowPath = (id: string, tail = ""): string => `/api/mcp/rows/${encodeURIComponent(id)}${tail}`;

/** An answer of one of the screen's routes: the JSON body, or the server's refusal (its words, code and row). */
export type McpAnswer<T> =
  | { ok: true; body: T }
  | { ok: false; outcome: "refused" | "failed"; message: string; status?: number; code?: string; row?: McpServerRow };

/** One request to the screen's own routes over a transport: a refusal keeps the server's words, code and row; a
 * network failure says Sova's UNREACHABLE sentence (never a browser's "Failed to fetch"). */
export async function mcpCall<T>(t: Transport, path: string, init?: { method: "PUT" | "POST" | "PATCH" | "DELETE"; body?: unknown }): Promise<McpAnswer<T>> {
  let res: Response;
  try {
    res = await t(path, init ? { method: init.method, headers: { "Content-Type": "application/json" }, ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }) } : undefined);
  } catch (err) {
    const said = !(err instanceof TypeError) && err instanceof Error && err.message ? err.message : UNREACHABLE;
    return { ok: false, outcome: "failed", message: said };
  }
  if (res.ok) {
    try {
      return { ok: true, body: (await res.json()) as T };
    } catch {
      return { ok: false, outcome: "failed", message: "The server's answer couldn't be read.", status: res.status };
    }
  }
  let body: Record<string, unknown> | null = null;
  try {
    const parsed = (await res.json()) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
  } catch {
    // Not JSON: the status line says it.
  }
  const message = typeof body?.error === "string" && body.error.trim() ? body.error : `${res.status} ${res.statusText}`.trim();
  return {
    ok: false,
    outcome: res.status >= 400 && res.status < 500 ? "refused" : "failed",
    message,
    status: res.status,
    ...(typeof body?.code === "string" ? { code: body.code } : {}),
    ...(body?.row && typeof body.row === "object" ? { row: body.row as McpServerRow } : {}),
  };
}

/** The screen's routes, one place (the form's write, the screen's actions and the proof call these same functions). */
export const mcpApi = {
  list: (t: Transport) => mcpCall<McpServers>(t, SERVERS),
  add: (t: Transport, server: McpNewServer) => mcpCall<McpServerRow>(t, SERVERS, { method: "POST", body: server }),
  edit: (t: Transport, id: string, entry: ReturnType<typeof editedServer>) => mcpCall<McpServerRow>(t, mcpRowPath(id), { method: "PUT", body: entry }),
  remove: (t: Transport, id: string) => mcpCall<McpServers>(t, mcpRowPath(id), { method: "DELETE" }),
  switchRow: (t: Transport, id: string, change: { newChats: boolean } | { tool: string; on: boolean }) => mcpCall<McpServerRow>(t, mcpRowPath(id), { method: "PATCH", body: change }),
  approve: (t: Transport, id: string, version: string) => mcpCall<McpServerRow>(t, mcpRowPath(id, "/approve"), { method: "POST", body: { version } }),
  check: (t: Transport, id: string) => mcpCall<McpServerRow>(t, mcpRowPath(id, "/check"), { method: "POST" }),
  saveSecret: (t: Transport, id: string, name: string, value: string) => mcpCall<McpServerRow>(t, mcpRowPath(id, `/secrets/${encodeURIComponent(name)}`), { method: "PUT", body: { value } }),
  removeSecret: (t: Transport, id: string, name: string) => mcpCall<McpServerRow>(t, mcpRowPath(id, `/secrets/${encodeURIComponent(name)}`), { method: "DELETE" }),
  startSignIn: (t: Transport, id: string) => mcpCall<McpSignIn>(t, mcpRowPath(id, "/sign-in"), { method: "POST" }),
  readSignIn: (t: Transport, id: string) => mcpCall<McpSignIn>(t, mcpRowPath(id, "/sign-in")),
  finishSignIn: (t: Transport, id: string, address: string) => mcpCall<McpSignIn>(t, mcpRowPath(id, "/sign-in/address"), { method: "POST", body: { address } }),
  cancelSignIn: (t: Transport, id: string) => mcpCall<unknown>(t, mcpRowPath(id, "/sign-in"), { method: "DELETE" }),
};

/** Add and Check's route: POST /api/mcp/servers with the entry the draft describes. Shared by the form write and the action. */
export function postAddServer(t: Transport, way: AddWay, draft: ReturnType<typeof draftOf>): Promise<McpAnswer<McpServerRow>> {
  return mcpApi.add(t, newServer(way, draft.name, draft as AddFields));
}

/** Save and Check's route: PUT /api/mcp/rows/<id> with the edited entry and its optional secret. */
export function putEditServer(t: Transport, id: string, way: Exclude<AddWay, "paste">, draft: ReturnType<typeof draftOf>): Promise<McpAnswer<McpServerRow>> {
  return mcpApi.edit(t, id, editedServer(way, draft as AddFields));
}

/** The rows form's values from GET /api/mcp/servers: per-row records of the switches, and empty write-only boxes. */
export function rowValuesOf(info: McpServers): Values<RowIds> {
  const newChats: Record<string, boolean> = {};
  const tools: Record<string, string[]> = {};
  for (const row of info.servers) {
    newChats[row.id] = row.newChats;
    tools[row.id] = row.tools.filter((t) => !t.on).map((t) => t.name);
  }
  return {
    "mcp-servers.new-chats": newChats as unknown as boolean,
    "mcp-servers.tools": tools as unknown as string[],
    // A secret is never read back and never a form value: its box is write-only (Save Secret sends its own PUT), as
    // the sign-in address box is (Finish Sign-In posts its own route).
    "mcp-servers.secrets": "",
    "mcp-servers.sign-ins": "",
  };
}

/** The server holds no draft: the boxes start from what the screen opened the form for (`startDraftFrom`). */
async function readServers(_t: Transport): Promise<FormRead<ServerIds>> {
  return { values: { "mcp-servers.servers": [] } };
}

/**
 * The Add/Edit form's own immediate write: the draft becomes a new server through the Add and Check route. The
 * screen's Add and Check button (and Edit's Save and Check) call the same route functions above; a form save (Enter
 * in a box, the proof's hand-written save) lands the same POST and answers a fresh empty draft.
 */
async function writeServers(t: Transport, next: Values<ServerIds>): Promise<WriteAnswer<ServerIds>> {
  const draft = draftOf(next["mcp-servers.servers"]);
  const way: AddWay = draft.paste.trim() ? "paste" : draft.command.trim() ? "command" : "address";
  const a = await postAddServer(t, way, draft);
  if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, setting: "mcp-servers.servers", partial: false, ...(a.status ? { status: a.status } : {}) };
  return { ok: true, read: { values: { "mcp-servers.servers": [] } } };
}

async function readRows(t: Transport): Promise<FormRead<RowIds>> {
  const a = await mcpApi.list(t);
  if (!a.ok) throw new Error(a.message);
  return { values: rowValuesOf(a.body) };
}

/** The switch route answers the row: its settings are the form's new read, with no list read after the write. */
function withRow(values: Values<RowIds>, row: McpServerRow): Values<RowIds> {
  const base = values as unknown as Record<string, unknown>;
  const newChats = { ...recordOf(base["mcp-servers.new-chats"]), [row.id]: row.newChats };
  const tools = { ...recordOf(base["mcp-servers.tools"]), [row.id]: row.tools.filter((t) => !t.on).map((t) => t.name) };
  return { ...base, "mcp-servers.new-chats": newChats, "mcp-servers.tools": tools } as unknown as Values<RowIds>;
}

/**
 * The cards' immediate write: each row whose New Chats switch or Use {tool} switch changed is patched (PATCH
 * /api/mcp/rows/<id> {newChats} or {tool, on}); each answer is the row, so the read handed back is built from those
 * answers with no list read after the write (Desk 3 P3). A secret is never a form value: only Save Secret sends one
 * (PUT /api/mcp/rows/<id>/secrets/<name>). The sign-in dialog's address box is ephemeral too (Finish Sign-In posts
 * its own route), never a form value.
 */
async function writeRows(t: Transport, next: Values<RowIds>, fresh: FormRead<RowIds>): Promise<WriteAnswer<RowIds>> {
  const steps: { setting: RowIds; run: () => Promise<McpAnswer<McpServerRow>> }[] = [];
  const wasChats = recordOf(fresh.values["mcp-servers.new-chats"]);
  for (const [rowId, on] of Object.entries(recordOf(next["mcp-servers.new-chats"]))) {
    if (typeof on !== "boolean" || wasChats[rowId] === on) continue;
    steps.push({ setting: "mcp-servers.new-chats", run: () => mcpApi.switchRow(t, rowId, { newChats: on }) });
  }
  // Tools: each row's switched-off tool names, in the per-row record keyed by row id (the declaration's stored shape).
  const wasTools = recordOf(fresh.values["mcp-servers.tools"]);
  const nowTools = recordOf(next["mcp-servers.tools"]);
  for (const rowId of new Set([...Object.keys(wasTools), ...Object.keys(nowTools)])) {
    const wasOff = Array.isArray(wasTools[rowId]) ? (wasTools[rowId] as string[]) : [];
    const nowOff = Array.isArray(nowTools[rowId]) ? (nowTools[rowId] as string[]) : [];
    for (const tool of new Set([...wasOff, ...nowOff])) {
      const was = wasOff.includes(tool);
      const now = nowOff.includes(tool);
      if (was === now) continue;
      steps.push({ setting: "mcp-servers.tools", run: () => mcpApi.switchRow(t, rowId, { tool, on: !now }) });
    }
  }
  let values = fresh.values;
  let landed = 0;
  for (const step of steps) {
    const a = await step.run();
    if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, setting: step.setting, partial: landed > 0, ...(a.status ? { status: a.status } : {}) };
    values = withRow(values, a.body);
    landed++;
  }
  return { ok: true, read: { values } };
}

/** Settings → MCP Servers' Add/Edit form: the composite draft of a new or edited server (immediate). */
export const MCP_SERVERS_FORM: FormSpec<ServerIds> & { readonly screen: "mcp-servers" } = {
  screen: "mcp-servers",
  label: "MCP Servers",
  save: "immediate",
  settings: ["mcp-servers.servers"],
  read: readServers,
  write: writeServers,
};

/** Settings → MCP Servers' cards form: per-server New Chats, tools, secrets and sign-in (immediate). */
export const MCP_ROWS_FORM: FormSpec<RowIds> & { readonly screen: "mcp-servers" } = {
  screen: "mcp-servers",
  label: "MCP Servers",
  save: "immediate",
  settings: ["mcp-servers.new-chats", "mcp-servers.tools", "mcp-servers.secrets", "mcp-servers.sign-ins"],
  read: readRows,
  write: writeRows,
};

/** Settings → MCP Servers' forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"mcp-servers">[] = [MCP_SERVERS_FORM, MCP_ROWS_FORM];
