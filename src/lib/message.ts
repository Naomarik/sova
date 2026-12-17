// Defensive readers for pi message/entry shapes (docs/rpc.md "Types", docs/session-format.md).
// Everything arrives as `unknown` over the wire, so nothing here trusts a shape.

import type { ToolRowInfo, TranscriptItem } from "../../shared/protocol";
import { rowFacts } from "../../shared/wire-v1";
import { recallSummary } from "../../shared/memory";

export function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

/** Joins the text blocks of a string-or-array `content` field. */
export function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((c) => (isObj(c) && c.type === "text" && typeof c.text === "string" ? c.text : ""))
    .filter(Boolean)
    .join("\n");
}

/** A tool call row's arguments, when its row carries them (a card tool, EAGER_TOOLS); a lazy
    row's come from GET /api/transcript/tool (lib/tool-content). */
export function toolCallArgs(row: TranscriptItem | undefined): unknown {
  return row?.tool?.args;
}

export interface ToolResultView {
  output: string;
  isError: boolean;
}

/** A tool result row as its card reads it. A lazy row carries no output: its card fetches it. */
export function toolResultView(row: TranscriptItem): ToolResultView {
  return { output: row.tool?.output || row.text || "", isError: rowFacts(row)?.tool?.isError === true };
}

/** A tool result row's `details`, when its row carries them (a card tool). */
export function resultDetails(row: TranscriptItem | undefined): unknown {
  return row?.tool?.details;
}

/** One-line summary of tool args for a collapsed card header (`name`: the tool, when its args read their own way). */
export function argsSummary(args: unknown, name?: string): string {
  // A folded agent or team call reads as its op, then what that op's own arguments say: "steer · ag_3".
  if (name && name in FOLD_SPAWN_OPS && isObj(args) && typeof args.op === "string") {
    const { op, ...rest } = args;
    const inner = argsSummary(rest);
    return inner ? `${op} · ${inner}` : op;
  }
  // A memory recall reads what it opened (§chat.memory/recall): "Recalled messages 40–47".
  const recall = recallSummary(name, args);
  if (recall) return recall;
  if (!isObj(args)) return typeof args === "string" ? args : "";
  for (const key of ["command", "path", "file_path", "pattern", "query", "url"]) {
    const v = args[key];
    if (typeof v === "string") return v;
  }
  const first = Object.values(args).find((v) => typeof v === "string");
  return typeof first === "string" ? first : "";
}

/** The tools that start a subagent or a team: the Timeline marks each. */
export const SPAWN_TOOLS: ReadonlySet<string> = new Set(["agent_spawn", "team_create"]);

/** A main chat's folded agent and team tools, and the op of each that starts a worker or a team
    (pi-config/extensions/subagents/slim.ts FOLD_AGENT_TOOL, FOLD_TEAM_TOOL; spelled again: this file imports no pi-config). */
export const FOLD_SPAWN_OPS: Readonly<Record<string, string>> = { agent_ops: "spawn", team_ops: "create" };

/** What a tool call starts: "agent" (agent_spawn, agent_ops spawn), "team" (team_create, team_ops create), or
    undefined for any other call. */
export function spawnKindOf(name: string | undefined, args: unknown): "agent" | "team" | undefined {
  if (name === "agent_spawn") return "agent";
  if (name === "team_create") return "team";
  if (name && name in FOLD_SPAWN_OPS && isObj(args) && args.op === FOLD_SPAWN_OPS[name]) return name === "team_ops" ? "team" : "agent";
  return undefined;
}

const named = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** The name a call or one of its agents carries, "" without one. */
function spawnName(args: Record<string, unknown>): string {
  for (const key of ["name", "team", "agent", "id"]) if (named(args[key])) return named(args[key]);
  return "";
}

/** The workers a spawn call asks for, one entry each, "" for one it gave no name. The call is one worker, or
    an `agents` list of them, which may arrive as its JSON text; `count` asks for several numbered alike. */
function spawnNames(args: unknown): string[] {
  if (!isObj(args)) return [""];
  let list: unknown = args.agents;
  if (typeof list === "string") {
    try {
      list = JSON.parse(list);
    } catch {
      list = undefined;
    }
  }
  const specs = Array.isArray(list) && list.length > 0 ? list.map((a) => (isObj(a) ? a : {})) : [args];
  return specs.flatMap((spec) => {
    const name = spawnName(spec);
    const n = typeof spec.count === "number" && Number.isInteger(spec.count) ? Math.min(Math.max(spec.count, 1), 100) : 1;
    return n === 1 ? [name] : Array.from({ length: n }, (_, i) => (name ? `${name}-${i + 1}` : ""));
  });
}

/** What a tool-call row says of the workers or the team its call starts; {} for any other call. */
export function spawnFacts(tool: string | undefined, args: unknown): Pick<ToolRowInfo, "spawn" | "spawns" | "spawnOf"> {
  const kind = spawnKindOf(tool, args);
  if (!kind) return {};
  const names = kind === "team" ? [isObj(args) ? spawnName(args) : ""] : spawnNames(args);
  return {
    ...(names.length > 1 ? { spawns: names } : names[0] ? { spawn: names[0] } : {}),
    // A folded call's name says no spawn: the row says it.
    ...(SPAWN_TOOLS.has(tool ?? "") ? {} : { spawnOf: kind }),
  };
}

/** What a tool-result row says of the workers its call really started or stopped, by the details only a spawn
    (`spawned`) and a kill (`killed`) record; {} for any other result. A kill's list is what it stopped: a worker
    it refused, or one already over when asked by id, isn't in it. The names stand in the kill's own lines,
    "ag_03 (scout) — killed". */
export function workerFacts(details: unknown, output: string): Pick<ToolRowInfo, "spawned" | "stopped"> {
  if (!isObj(details)) return {};
  if (Array.isArray(details.spawned)) return { spawned: details.spawned.map((w) => (isObj(w) ? named(w.name) : "")) };
  if (!Array.isArray(details.killed)) return {};
  const names = new Map([...output.matchAll(/^(\S+) \((.*)\) — /gm)].map((m) => [m[1], m[2]!]));
  return { stopped: details.killed.filter((id) => typeof id === "string").map((id) => ({ id, name: names.get(id) ?? "" })) };
}
