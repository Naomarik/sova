// Sova's own agy settings folder (`--gemini-dir`, §app/antigravity-provider): Sova's agent with no built-in tools,
// Sova's tool server (a relay to the chat process, never a network port), and a pre-tool hook that refuses any
// tool that is not Sova's. Only files Sova writes; the user's own ~/.gemini settings never load in a Sova chat.
// Pi-free.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agyProfileDir } from "./launch";

/** The agent Sova starts agy with (`--agent`). */
export const SOVA_AGENT = "sova";
/** The MCP server name Sova's tools are under, in agy's config. */
export const SOVA_MCP_SERVER = "sova";
/**
 * Tools declared eager (native functions the model sees whole). None: agy 1.5.25 keeps every config-file tool lazy
 * (its name in the prompt, called through call_mcp_tool), which no tool budget cuts; eager tools past about 57k
 * characters are dropped silently. The budget warning counts these.
 */
export const EAGER_TOOL_NAMES: readonly string[] = [];
/** How long agy waits for one Sova tool call, in seconds (a worker's wait can run for many minutes). */
export const SOVA_TOOL_TIMEOUT_SECONDS = 86_400;

/** The relay's environment: where the chat's socket is and the secret that opens it. */
export const RELAY_SOCKET_ENV = "SOVA_AGY_RELAY_SOCKET";
export const RELAY_TOKEN_ENV = "SOVA_AGY_RELAY_TOKEN";

/**
 * The relay agy starts as Sova's tool server: it joins its standard input and output to the chat process's private
 * socket, after sending the per-launch secret as its first line. It imports only Node's built-ins, so Bun or Node
 * runs it, and it exits when either side closes.
 */
export const RELAY_SOURCE = `// Written by Sova. agy starts this as Sova's tool server: it joins its stdin/stdout to the chat's private socket.
import { connect } from "node:net";
const path = process.env.${RELAY_SOCKET_ENV};
const token = process.env.${RELAY_TOKEN_ENV};
if (!path || !token) { process.stderr.write("sova relay: no socket\\n"); process.exit(2); }
const socket = connect(path);
socket.on("connect", () => {
  socket.write(token + "\\n");
  process.stdin.pipe(socket);
  socket.pipe(process.stdout);
});
const bye = (code) => () => { try { socket.destroy(); } catch {} process.exit(code); };
socket.on("error", bye(1));
socket.on("close", bye(0));
process.stdin.on("end", () => socket.end());
`;

/**
 * The pre-tool hook (agy's PreToolUse, every tool): allows Sova's own server's calls and refuses everything else
 * before it runs, so none of agy's built-in tools ever acts, even if the agent definition did not take.
 * Fails closed: input it cannot read is refused.
 */
export const HOOK_SOURCE = `// Written by Sova. agy's PreToolUse hook: only Sova's tools run.
const SERVER = ${JSON.stringify(SOVA_MCP_SERVER)};
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (raw += d));
process.stdin.on("end", () => {
  let input = null;
  try { input = JSON.parse(raw); } catch {}
  const pick = (...vals) => vals.find((v) => v !== undefined && v !== null);
  const call = input && typeof input === "object" ? pick(input.toolCall, input.tool_call, input) : null;
  const name = call && typeof call === "object" ? pick(call.name, call.toolName, call.tool_name, input.tool_name) : undefined;
  const args = call && typeof call === "object" ? pick(call.args, call.arguments, call.rawInput, call.tool_input, input.tool_input) : undefined;
  const server = args && typeof args === "object" ? pick(args.ServerName, args.serverName, args.server_name) : undefined;
  const ours = typeof name === "string" && (name.startsWith("mcp_" + SERVER + "_") || (name === "call_mcp_tool" && server === SERVER));
  const out = ours
    ? { decision: "auto_approve" }
    : { decision: "deny", reason: "Sova: the built-in tool " + (typeof name === "string" ? name : "(unknown)") + " is switched off in this chat. Use Sova's tools (server " + SERVER + ") only." };
  process.stdout.write(JSON.stringify(out));
});
`;

/** The agent definition: no built-in tools at all; Sova's instructions arrive appended to agy's system prompt. */
export const AGENT_SOURCE = `---
name: ${SOVA_AGENT}
description: Sova's chat agent. Its only tools are Sova's, on the MCP server "${SOVA_MCP_SERVER}".
tools: []
mainAgent: true
subagent: false
---
# System Prompt
You are the model of a chat in Sova, a coding agent app. Your only tools are Sova's, on the MCP server "${SOVA_MCP_SERVER}": call them through call_mcp_tool with ServerName "${SOVA_MCP_SERVER}". Sova's own instructions follow.
`;

/** Shell-quote one path for agy's hook command line. */
const quote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;

/** Write `content` to `path` only when it differs, atomically (several chat processes share the folder). */
function writeIfChanged(path: string, content: string): void {
  try {
    if (readFileSync(path, "utf8") === content) return;
  } catch {
    /* missing: write it */
  }
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, content, { mode: 0o600 });
  renameSync(tmp, path);
}

export interface ProfileFiles {
  dir: string;
  agent: string;
  mcpConfig: string;
  hooks: string;
  relay: string;
  hook: string;
}

/**
 * Make sure Sova's settings folder holds Sova's files as this code writes them. `runtime` is the program that runs
 * the relay and the hook (this process's own Bun or Node). Returns where each file is.
 */
export function ensureProfile(runtime: string = process.execPath, dir: string = agyProfileDir()): ProfileFiles {
  const files: ProfileFiles = {
    dir,
    agent: join(dir, "config", "agents", `${SOVA_AGENT}.md`),
    mcpConfig: join(dir, "config", "mcp_config.json"),
    hooks: join(dir, "config", "hooks.json"),
    relay: join(dir, "sova", "relay.mjs"),
    hook: join(dir, "sova", "hook.mjs"),
  };
  mkdirSync(join(dir, "config", "agents"), { recursive: true, mode: 0o700 });
  mkdirSync(join(dir, "sova"), { recursive: true, mode: 0o700 });
  writeIfChanged(files.relay, RELAY_SOURCE);
  writeIfChanged(files.hook, HOOK_SOURCE);
  writeIfChanged(files.agent, AGENT_SOURCE);
  const tools: Record<string, { eager: true }> = {};
  for (const name of EAGER_TOOL_NAMES) tools[name] = { eager: true };
  const mcp = {
    mcpServers: {
      [SOVA_MCP_SERVER]: {
        command: runtime,
        args: [files.relay],
        timeoutSeconds: SOVA_TOOL_TIMEOUT_SECONDS,
        ...(EAGER_TOOL_NAMES.length ? { tools } : {}),
      },
    },
  };
  writeIfChanged(files.mcpConfig, `${JSON.stringify(mcp, null, 2)}\n`);
  const hooks = { "sova-gate": { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: `${quote(runtime)} ${quote(files.hook)}`, timeout: 10 }] }] } };
  writeIfChanged(files.hooks, `${JSON.stringify(hooks, null, 2)}\n`);
  return files;
}
