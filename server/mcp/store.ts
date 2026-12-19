// What Sova keeps per server beside its entry: the row's switches, its Check records (newest 8 versions), the last
// Check, and the error lines chats' copies report. `<state root>/mcp/<row key>.json`, and `.chat.json` for the lines,
// which chat processes write. Never synced: nothing in server/sync names it.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { McpErrorLine } from "../../shared/mcp";
import { MCP_SERVERS } from "../../shared/settings/mcp-servers";
import { inForce } from "../../shared/settings/in-force";
import type { InForceOf } from "../../shared/settings-kit/read-point";
import { stateRoot } from "../state-root";
import { MCP_VERSIONS_KEPT, type McpOwner } from "./trust";

/** A tool as the server declared it. */
export interface McpRecordTool {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  [key: string]: unknown;
}

/** What a Check recorded: the handshake's answer and the tools, in the server's own shape. */
export interface McpCheckRecord {
  protocolVersion: string;
  serverInfo: { name: string; version: string };
  instructions?: string;
  tools: McpRecordTool[];
}

export interface RowFile {
  settings: { newChats: boolean; offTools: string[] };
  versions: { version: string; record: McpCheckRecord; at: number }[];
  last?: { at: number; ok: boolean; version: string; errors: string[]; needsSignIn?: boolean };
}

const empty = (): RowFile => ({ settings: { newChats: true, offTools: [] }, versions: [] });
const CHAT_LINES = 20;

const keyOf = (owner: McpOwner, name: string) => createHash("sha256").update(`${owner.kind === "computer" ? "computer" : owner.checkout}\0${name}`).digest("hex").slice(0, 32);
const rowPath = (owner: McpOwner, name: string) => join(stateRoot(), "mcp", `${keyOf(owner, name)}.json`);
const chatPath = (owner: McpOwner, name: string) => join(stateRoot(), "mcp", `${keyOf(owner, name)}.chat.json`);

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value)}\n`, { mode: 0o600 });
  renameSync(tmp, path);
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Settings → MCP Servers' read point answer for one server's row: its New Chats and tools switches in force. */
export type McpRowInForce = InForceOf<"mcp-servers.new-chats" | "mcp-servers.tools">;

/** The row file's parsed JSON, undefined when it is missing, unreadable or not JSON. */
function rowDoc(owner: McpOwner, name: string): unknown {
  try {
    return JSON.parse(readFileSync(rowPath(owner, name), "utf8"));
  } catch {
    return undefined;
  }
}

/** The two switches' in-force answer for a parsed row document (undefined: no usable row). */
function rowAnswer(doc: unknown): McpRowInForce {
  return {
    "mcp-servers.new-chats": inForce(MCP_SERVERS["mcp-servers.new-chats"], { doc }),
    "mcp-servers.tools": inForce(MCP_SERVERS["mcp-servers.tools"], { doc }),
  };
}

/**
 * The one read point of a server's row settings (rule R3): `mcp-servers.new-chats` and `mcp-servers.tools` in force
 * for one server's row file (`<state root>/mcp/<row key>.json`), by the shared in-force rule over their declarations,
 * read afresh at every call. A value the declaration takes is stored; one it can't use (a New Chats that isn't true or
 * false reads as on; switched-off tools that aren't a list of names read as none) is the default; a missing, unreadable
 * or non-object file holds both defaults. `readRow` and every reader answer through it.
 */
export function mcpRowInForce(owner: McpOwner, name: string): McpRowInForce {
  const doc = rowDoc(owner, name);
  return rowAnswer(isRecord(doc) ? doc : undefined);
}

/**
 * The row as the file holds it, each field Sova can't use read as its default through the row's read point
 * (mcpRowInForce: a New Chats that isn't true or false is on; switched-off tools that aren't a list of names are none;
 * records or a last Check of the wrong shape are none), the rest kept as written. Reading never rewrites the file; a
 * later change writes the row as read.
 */
export function readRow(owner: McpOwner, name: string): RowFile {
  const raw = rowDoc(owner, name);
  if (!isRecord(raw)) return empty();
  const force = rowAnswer(raw);
  const s = isRecord(raw.settings) ? raw.settings : {};
  const row: RowFile = {
    ...(raw as Partial<RowFile>),
    settings: {
      ...s,
      newChats: force["mcp-servers.new-chats"].value,
      offTools: force["mcp-servers.tools"].value,
    },
    versions: Array.isArray(raw.versions) ? (raw.versions as RowFile["versions"]) : [],
  };
  if (!isRecord(raw.last)) delete row.last;
  return row;
}

export const changeRow = (owner: McpOwner, name: string, change: (row: RowFile) => void): RowFile => {
  const row = readRow(owner, name);
  change(row);
  writeJson(rowPath(owner, name), row);
  return row;
};

export const recordOf = (row: RowFile, version: string) => row.versions.find((v) => v.version === version)?.record;

/** A Check that worked: this version's record, newest first. */
export function saveCheck(owner: McpOwner, name: string, version: string, record: McpCheckRecord, at = Date.now()): RowFile {
  return changeRow(owner, name, (row) => {
    row.versions = [{ version, record, at }, ...row.versions.filter((v) => v.version !== version)].slice(0, MCP_VERSIONS_KEPT);
    row.last = { at, ok: true, version, errors: [] };
  });
}

/** A Check that failed: the record the same version had stays. */
export function saveFailedCheck(owner: McpOwner, name: string, version: string, errors: string[], needsSignIn = false, at = Date.now()): RowFile {
  return changeRow(owner, name, (row) => {
    row.last = { at, ok: false, version, errors, ...(needsSignIn ? { needsSignIn } : {}) };
  });
}

export function chatLines(owner: McpOwner, name: string): McpErrorLine[] {
  try {
    return JSON.parse(readFileSync(chatPath(owner, name), "utf8")) as McpErrorLine[];
  } catch {
    return [];
  }
}

/** A chat's copy failed: its line joins the row's, newest first. */
export const addChatLine = (owner: McpOwner, name: string, line: McpErrorLine): void => writeJson(chatPath(owner, name), [line, ...chatLines(owner, name)].slice(0, CHAT_LINES));

export function forgetRow(owner: McpOwner, name: string): void {
  rmSync(rowPath(owner, name), { force: true });
  rmSync(chatPath(owner, name), { force: true });
}
