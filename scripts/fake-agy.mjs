#!/usr/bin/env node
// A stand-in for Google's Antigravity CLI (`agy`), for tests and hermetic runs: it never contacts Google, holds
// no credential and reads no sign-in. The runner puts it first on every test process's PATH as `agy`
// (scripts/run-tests.mjs), since mise's tool paths hold the real one. It mirrors agy 1.5.21–1.5.25 as measured on
// the real program (the shared agy-experiments notes and the lazy-load check): ACP v1 over stdio, one JSON-RPC message per line.
//
//   agy --version                          prints FAKE_AGY_VERSION (default 1.5.25)
//   agy -p /usage --output-format json     prints a usage envelope like the real one (no model call)
//   agy acp [--gemini-dir D] [--agent N] [other flags ignored]
//     initialize                           the real capabilities, _meta.antigravity.systemPrompt.append included
//     session/new {cwd, mcpServers, _meta} models, modes, configOptions, tier; FAKE_AGY_SIGNED_OUT=1 answers
//                                          -32000 "Authentication required" instead (no sign-in)
//     session/load | session/resume        the conversation from D/antigravity-cli/conversations/<id>.json; load
//                                          replays its messages as user_/agent_message_chunk, resume replays none;
//                                          model and thinking level come back at their defaults, as on the real one
//     session/list | close | set_model | set_config_option | set_mode | cancel (notification)
//     session/prompt                       one turn of "the model", driven by directives in the user text:
//       [fake-tool <name> <json>]          calls an MCP tool once (tool_call, the hook, a permission request unless
//                                          the hook auto-approves, tools/call, tool_call_update); <name> is the tool's
//                                          own name or mcp_<server>_<tool>. A config-file server's tool that is not
//                                          `eager` goes through call_mcp_tool {ServerName, ToolName, Arguments}, as on
//                                          the real one. Its answer then says "Fake tool result: <text, cut>".
//       [fake-builtin <name> <json>]       tries one of agy's own tools (read_file, run_command, …): unknown under a
//                                          `tools: []` agent, else the PreToolUse hook decides; one that is not denied
//                                          "runs" and is recorded as {kind:"builtin-ran"}.
//       [fake-parallel]                    dispatches the turn's [fake-tool …] calls all at once (agy 1.5.25 sent two
//                                          tools/call 2 ms apart), not one after the other
//       [fake-crash]                       streams a first chunk, then exits 1 mid-turn
//       [fake-crash-after-tool]            exits 1 right after the turn's first tool result arrives
//       [fake-slow <ms>]                   streams a first chunk, then waits <ms> before finishing (Stop/steer target)
//       [fake-limit]                       fails the prompt with a quota error naming a reset time
//       [fake-overloaded]                  streams a first chunk, then fails the prompt with a 503 "overloaded" error
//                                          (one pi classes as worth an automatic retry)
//       [fake-429]                         agy giving up on Google's 429 after its own retries: nothing for
//                                          FAKE_AGY_429_MS (default 50), then the error as plain reply text
//                                          ("⚠ RESOURCE_EXHAUSTED (code 429): …"), end_turn with zero usage
//       [fake-429-mid]                     the same after a first sentence of reply (an error mid-reply); usage counts
//                                          that first step's tokens, as a give-up on a turn's later step would
//       [fake-429-twice]                   the same banner chunk twice in one turn
//       [fake-executor-error <CODE>]       the same shape with "⚠ <CODE> (code 500): …"
//       [fake-chunk x {"text": "…"}]     one text chunk of exactly that text, in the reply's normal flow
//       [fake-last-chunk x {"text": "…"}] the same as the reply's very last chunk (a normal reply, tokens used)
//       [fake-only-chunk x {"text": "…"}] a reply that is only that one chunk, tokens used
//       [fake-fill]                        reports the context as full (usage_update used = size)
//     A second session/prompt during a turn is a steer: the first request answers end_turn at once and the second
//     owns the rest of the turn. Answers name the model: "Fake agy (<model>, <thinking>): …".
//     Under --agent, session/new mcpServers are dropped (agy #1603); an --agent name with no D/config/agents/<N>.md
//     silently gives the default agent with every built-in, as the real one does; FAKE_AGY_IGNORE_AGENT=1 makes any
//     --agent name fall back so (a release that no longer finds Sova's agent). D/config/mcp_config.json
//     {mcpServers: {name: {command, args, env, timeoutSeconds, tools: {<tool>: {eager}}}}} and D/config/hooks.json
//     {<name>: {PreToolUse: [{matcher, hooks: [{type: "command", command, timeout}]}]}} are read as the real one does.
//     Session tools past FAKE_AGY_BUDGET_CHARS (default 57000) of {name, description, inputSchema} JSON are dropped
//     silently, largest first, and cannot be called.
//   With FAKE_AGY_LOAD_REPLAY=late, session/load answers first and its history replay (the conversation's messages as
//   user_/agent_message_chunk) is sent when the next session/prompt arrives, before that turn's own output.
//   With FAKE_AGY_REPEAT_GIVEUP=1, a session whose last turn gave up ([fake-429] and the like) sends that banner chunk
//   again when its next session/prompt arrives, before that turn's own output.
//   With FAKE_AGY_REJECT_PROMPT=<file>, while <file> exists the next session/prompt is refused (-32603) before agy
//   takes it into the conversation, and <file> is removed: a prompt agy never accepted.
//   With FAKE_AGY_RECORD=<file>, every run appends one JSON line per event: {kind:"start", argv, cwd, envKeys}
//   (the environment's NAMES only, never a value), {kind:"request", method, params}, {kind:"mcp", server, method},
//   {kind:"builtin-ran"|"builtin-denied", name}, {kind:"prompt-rejected"}, {kind:"exit"}.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { createInterface } from "node:readline";

const VERSION = process.env.FAKE_AGY_VERSION || "1.5.25";
const args = process.argv.slice(2);
const record = (v) => {
  if (process.env.FAKE_AGY_RECORD) appendFileSync(process.env.FAKE_AGY_RECORD, `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid, ...v })}\n`);
};
const flag = (name) => {
  const i = args.indexOf(name);
  if (i >= 0) return args[i + 1];
  const eq = args.find((a) => a.startsWith(`${name}=`));
  return eq ? eq.slice(name.length + 1) : undefined;
};

record({ kind: "start", argv: args, cwd: process.cwd(), envKeys: Object.keys(process.env).sort(), tmpdir: process.env.TMPDIR ?? null });

if (args[0] === "--version" || args[0] === "-v" || args[0] === "version") {
  process.stdout.write(`${VERSION}\n`);
  process.exit(0);
}

if ((args[0] === "-p" || args[0] === "--print") && args[1] === "/usage") {
  const reset = (h) => new Date(Date.now() + h * 3600_000).toISOString().replace(/\.\d+Z$/, "Z");
  const remaining = Number(process.env.FAKE_AGY_USAGE_REMAINING ?? "0.75");
  const groups = [
    { name: "Gemini Models", description: "Models within this group: Gemini 4 Neon, Gemini 4 Carbon, Gemini 4 Hydrogen",
      buckets: [
        { id: "gemini-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: remaining, reset_time: reset(100) },
        { id: "gemini-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: remaining, reset_time: reset(3) },
      ] },
    { name: "Claude and GPT models", description: "Models within this group: Claude Opus 5.5, Claude Sonnet 5.5",
      buckets: [
        { id: "3p-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
        { id: "3p-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
      ] },
  ];
  const response = groups.flatMap((g) => g.buckets.map((b) => `${g.name}\t${b.name}\t${Math.round(b.remaining_fraction * 100)}%\t${b.reset_time}`)).join("\n");
  process.stdout.write(`${JSON.stringify({ conversation_id: "", status: "SUCCESS", num_turns: 0,
    usage: { input_tokens: 0, output_tokens: 0, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 0 },
    response, command: { name: "usage", data: { description: "Within each group, models share a weekly limit and a 5-hour limit.", groups } } })}\n`);
  process.exit(0);
}

if (args[0] !== "acp") {
  process.stderr.write(`fake agy: unsupported arguments: ${args.join(" ")}\n`);
  process.exit(2);
}

// ---------------------------------------------------------------- ACP agent

const geminiDir = flag("--gemini-dir") || join(process.env.HOME || ".", ".gemini");
const agentName = flag("--agent");
const CONTEXT_SIZE = 1048576;
const BUDGET = Number(process.env.FAKE_AGY_BUDGET_CHARS || 57000);
const BUILTINS = ["run_command", "manage_task", "read_file", "write_file", "edit_file", "search_web", "schedule", "define_subagent",
  "invoke_subagent", "manage_subagents", "send_message", "run_workflow", "swarm", "update_steps", "ask_question", "list_resources", "read_resource"];
const BARE_BUILTINS = ["call_mcp_tool", "list_resources", "read_resource", "manage_task"];
const ALL_COMMANDS = ["goal", "compact", "schedule", "browser", "plan", "grill-me", "teamwork", "learn", "boost", "agy-customizations",
  "antigravity-guide", "run-workflow", "swarm"];
const BARE_COMMANDS = ["plan", "grill-me", "learn"];
const MODELS = { "gemini-4-neon": ["low", "medium", "high", "xhigh"], "gemini-4-carbon": ["low", "medium", "high"],
  "gemini-4-hydrogen": ["low", "medium", "high", "xhigh"], "claude-sonnet-5-5": ["low", "medium", "high"] };
const NAMES = { "gemini-4-neon": "Gemini 4 Neon", "gemini-4-carbon": "Gemini 4 Carbon", "gemini-4-hydrogen": "Gemini 4 Hydrogen", "claude-sonnet-5-5": "Claude Sonnet 5.5" };
const DEFAULT_MODEL = "gemini-4-neon";
const DEFAULT_LEVEL = "high";

/** The custom agent: its definition when D/config/agents/<name>.md exists; otherwise the default agent (silently). */
function loadAgent() {
  // FAKE_AGY_IGNORE_AGENT=1: a named agent never takes (as a release that moved the agents folder would behave).
  if (!agentName || process.env.FAKE_AGY_IGNORE_AGENT === "1") return { custom: false, tools: BUILTINS };
  const file = join(geminiDir, "config", "agents", `${agentName}.md`);
  if (!existsSync(file)) return { custom: false, tools: BUILTINS };
  const text = readFileSync(file, "utf8");
  const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "";
  const toolsLine = /^tools:\s*(.*)$/m.exec(front)?.[1]?.trim();
  const listed = toolsLine === undefined ? ["read_file", "list_resources", "read_resource"] : (toolsLine === "[]" ? [] : toolsLine.replace(/[[\]]/g, "").split(",").map((s) => s.trim()).filter(Boolean));
  return { custom: true, tools: [...new Set([...BARE_BUILTINS, ...listed])], body: text.slice(text.indexOf("---", 3) + 3).trim() };
}
const agent = loadAgent();

const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, "utf8")); } catch { return undefined; }
};
const configServers = () => Object.entries(readJson(join(geminiDir, "config", "mcp_config.json"))?.mcpServers ?? {}).map(([name, s]) => ({ name, ...s, fromConfig: true }));

function preToolHooks() {
  const all = readJson(join(geminiDir, "config", "hooks.json")) ?? {};
  return Object.values(all).flatMap((h) => h?.PreToolUse ?? []).flatMap((m) => (m.matcher === "*" || !m.matcher ? m.hooks ?? [] : [])).filter((h) => h.type === "command");
}

/** Runs the PreToolUse hooks for one call: "deny" (with its reason), "auto_approve" or undefined. */
async function runHooks(toolCall) {
  for (const h of preToolHooks()) {
    const out = await new Promise((resolve) => {
      const child = spawn("sh", ["-c", h.command], { stdio: ["pipe", "pipe", "ignore"] });
      let buf = "";
      child.stdout.on("data", (d) => { buf += d; });
      const timer = setTimeout(() => child.kill("SIGKILL"), (h.timeout ?? 10) * 1000);
      child.on("close", () => { clearTimeout(timer); resolve(buf); });
      child.on("error", () => { clearTimeout(timer); resolve(""); });
      child.stdin.end(JSON.stringify({ hook_event_name: "PreToolUse", toolCall }));
    });
    let d;
    try { d = JSON.parse(out.trim().split("\n").pop() || "{}"); } catch { d = {}; }
    if (d.decision === "deny") return { decision: "deny", reason: d.reason ?? "" };
    if (d.decision === "auto_approve") return { decision: "auto_approve" };
  }
  return undefined;
}

// ---- stdout / requests to the client

const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);
let nextOutId = 1;
const pendingOut = new Map();
const requestClient = (method, params) => new Promise((resolve, reject) => {
  const id = nextOutId++;
  pendingOut.set(id, { resolve, reject });
  send({ id, method, params });
});
const update = (sessionId, u) => send({ method: "session/update", params: { sessionId, update: u } });

// ---- MCP servers (stdio, one JSON-RPC message per line)

class McpServer {
  constructor(spec) {
    this.spec = spec;
    this.name = spec.name;
    this.next = 1;
    this.pending = new Map();
    this.tools = [];
    const env = { ...process.env, ...(Array.isArray(spec.env) ? Object.fromEntries(spec.env.map((e) => [e.name, e.value])) : spec.env ?? {}) };
    this.child = spawn(spec.command, spec.args ?? [], { stdio: ["pipe", "pipe", "ignore"], env, cwd: spec.cwd });
    this.child.on("error", () => this.fail("could not start"));
    this.child.on("exit", () => this.fail("exited"));
    createInterface({ input: this.child.stdout }).on("line", (line) => {
      let m;
      try { m = JSON.parse(line); } catch { return; }
      if (m.id !== undefined && this.pending.has(m.id)) {
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) p.reject(new Error(m.error.message ?? "MCP error")); else p.resolve(m.result);
      } else if (m.method === "notifications/tools/list_changed") {
        this.request("tools/list", {}).then((r) => { this.tools = r?.tools ?? this.tools; }, () => {});
      }
    });
  }
  fail(why) {
    for (const p of this.pending.values()) p.reject(new Error(`MCP server "${this.name}" ${why}`));
    this.pending.clear();
  }
  request(method, params, timeoutMs) {
    record({ kind: "mcp", server: this.name, method, params });
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const timer = timeoutMs ? setTimeout(() => {
        this.pending.delete(id);
        this.notify("notifications/cancelled", { requestId: id, reason: "context deadline exceeded" });
        reject(new Error(`MCP tool call to server "${this.name}" timed out after ${timeoutMs / 1000}s: context deadline exceeded`));
      }, timeoutMs) : undefined;
      this.pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      this.currentId = id;
      try { this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`); } catch { reject(new Error("MCP write failed")); }
    });
  }
  notify(method, params) {
    try { this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`); } catch { /* gone */ }
  }
  async start() {
    await this.request("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "antigravity-client", version: "1.0.0" } }, 30_000);
    this.notify("notifications/initialized", {});
    this.tools = (await this.request("tools/list", {}, 30_000))?.tools ?? [];
  }
  eager(tool) {
    return !this.spec.fromConfig || this.spec.tools?.[tool]?.eager === true;
  }
  timeoutMs() {
    if (process.env.FAKE_AGY_MCP_TIMEOUT_MS) return Number(process.env.FAKE_AGY_MCP_TIMEOUT_MS);
    const t = this.spec.timeoutSeconds;
    if (this.spec.fromConfig && typeof t === "number") return t < 0 ? 0 : t * 1000;
    return 180_000;
  }
  close() {
    try { this.child.kill("SIGTERM"); } catch { /* gone */ }
  }
}

/** The model's native MCP tools after the silent budget cut: largest dropped first. */
function offeredTools(servers) {
  const all = servers.flatMap((s) => s.tools.filter((t) => s.eager(t.name)).map((t) => ({ s, t, size: JSON.stringify({ name: t.name, description: t.description, inputSchema: t.inputSchema }).length })));
  let total = all.reduce((n, x) => n + x.size, 0);
  const kept = new Set(all);
  for (const x of [...all].sort((a, b) => b.size - a.size)) {
    if (total <= BUDGET) break;
    kept.delete(x);
    total -= x.size;
  }
  return [...kept];
}

// ---- sessions

const convDir = join(geminiDir, "antigravity-cli", "conversations");
const sessions = new Map();
const saveConv = (s) => {
  mkdirSync(convDir, { recursive: true });
  writeFileSync(join(convDir, `${s.id}.json`), JSON.stringify({ id: s.id, cwd: s.cwd, title: s.title, append: s.append, history: s.history, updatedAt: new Date().toISOString() }));
};
const loadConv = (id) => readJson(join(convDir, `${id}.json`));

function sessionInfo(s) {
  const levels = MODELS[s.model];
  return {
    sessionId: s.id,
    models: { currentModelId: `${s.model}-${s.level}`, availableModels: Object.entries(MODELS).flatMap(([m, ls]) => ls.map((l) => ({ modelId: `${m}-${l}`, name: `${NAMES[m]} (${l})` }))) },
    modes: { currentModeId: s.mode, availableModes: ["default", "accept-edits", "auto", "plan"].map((id) => ({ id, name: id })) },
    configOptions: [
      { id: "model", name: "Model", category: "model", type: "select", currentValue: s.model, options: Object.keys(MODELS).map((value) => ({ value, name: NAMES[value] })) },
      { id: "thought_level", name: "Thinking", category: "thought_level", type: "select", currentValue: s.level, options: levels.map((value) => ({ value, name: value === "xhigh" ? "Extra" : value })) },
      { id: "mode", name: "Mode", category: "mode", type: "select", currentValue: s.mode, options: ["default", "accept-edits", "auto", "plan"].map((value) => ({ value, name: value })) },
    ],
    _meta: { antigravity: { tier: { name: "Google AI Pro", id: "g1-pro-tier", upgradeUri: "https://antigravity.google/g1-upgrade" } } },
  };
}

async function openSession(id, params, saved) {
  const sessionServers = agent.custom ? [] : (params.mcpServers ?? []);
  const servers = [...configServers(), ...sessionServers.map((s) => ({ ...s, fromConfig: false }))].map((spec) => new McpServer(spec));
  await Promise.all(servers.map((s) => s.start().catch(() => {})));
  const s = { id, cwd: params.cwd, servers, model: DEFAULT_MODEL, level: DEFAULT_LEVEL, mode: "default", used: 3674,
    append: saved?.append ?? params._meta?.antigravity?.systemPrompt?.append ?? "", history: saved?.history ?? [], title: saved?.title ?? null, turn: null };
  sessions.set(id, s);
  saveConv(s);
  setTimeout(() => {
    update(id, { sessionUpdate: "available_commands_update", availableCommands: (agent.custom ? BARE_COMMANDS : ALL_COMMANDS).map((name) => ({ name, description: name })) });
    update(id, { sessionUpdate: "usage_update", used: 0, size: CONTEXT_SIZE });
  }, 0);
  return s;
}

const sessionOf = (params) => {
  const s = sessions.get(params?.sessionId);
  if (!s) throw rpcError(-32602, `Session not found: ${params?.sessionId}`);
  return s;
};
const rpcError = (code, message) => Object.assign(new Error(message), { rpc: { code, message } });
const sleep = (ms, signal) => new Promise((resolve) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
});

/** Directives in the prompt's text, in order. */
function directives(text) {
  const out = [];
  const re = /\[fake-(tool|builtin|crash-after-tool|crash|slow|limit|fill|parallel|overloaded|429-mid|429-twice|429|executor-error|last-chunk|only-chunk|chunk)(?:\s+([^\s\]]+))?(?:\s+(\{.*?\}))?\]/g;
  for (let m; (m = re.exec(text));) out.push({ kind: m[1], name: m[2], json: m[3] });
  return out;
}

let callSeq = 0;
/** One tool call of the model: the hook, a permission request unless approved, then the MCP call or the built-in. */
async function callTool(s, turn, d) {
  const toolCallId = `call_${++callSeq}`;
  let input = {};
  try { input = d.json ? JSON.parse(d.json) : {}; } catch { /* the model's own bad JSON: sent as {} */ }
  if (d.kind === "builtin") {
    const name = d.name;
    update(s.id, { sessionUpdate: "tool_call", toolCallId, title: name, kind: "other", status: "in_progress", name, args: input, rawInput: input });
    if (!agent.tools.includes(name)) {
      update(s.id, { sessionUpdate: "tool_call_update", toolCallId, status: "failed", content: [{ type: "content", content: { type: "text", text: `unknown tool: "${name}" — check spelling` } }] });
      return `unknown tool ${name}`;
    }
    const hook = await runHooks({ name, args: input });
    if (hook?.decision === "deny") {
      record({ kind: "builtin-denied", name });
      update(s.id, { sessionUpdate: "tool_call_update", toolCallId, status: "failed", content: [{ type: "content", content: { type: "text", text: `tool call denied by pre-tool hook: ${hook.reason}` } }] });
      return `denied ${name}`;
    }
    record({ kind: "builtin-ran", name });
    update(s.id, { sessionUpdate: "tool_call_update", toolCallId, status: "completed", content: [{ type: "content", content: { type: "text", text: `${name} ran` } }] });
    return `${name} ran`;
  }
  // An MCP tool: find it by its own name or mcp_<server>_<tool>.
  const want = d.name ?? "";
  let server; let tool;
  for (const sv of s.servers) {
    const t = sv.tools.find((x) => x.name === want || `mcp_${sv.name}_${x.name}` === want);
    if (t) { server = sv; tool = t; break; }
  }
  const offered = offeredTools(s.servers);
  const native = server && offered.some((x) => x.s === server && x.t === tool);
  const lazy = server && !server.eager(tool.name);
  if (!server || (!native && !lazy)) {
    update(s.id, { sessionUpdate: "tool_call", toolCallId, title: `Run ${want}`, kind: "other", status: "in_progress", name: want, args: input, rawInput: input });
    update(s.id, { sessionUpdate: "tool_call_update", toolCallId, status: "failed", content: [{ type: "content", content: { type: "text", text: `unknown tool: "${want}" — check spelling` } }] });
    return `unknown tool ${want}`;
  }
  const fullName = `mcp_${server.name}_${tool.name}`;
  const shown = lazy
    ? { name: "call_mcp_tool", title: `MCP Tool ${tool.name}`, rawInput: { ServerName: server.name, ToolName: tool.name, Arguments: input, toolSummary: "calling a tool" } }
    : { name: fullName, title: `Run ${fullName}`, rawInput: { ...input, toolSummary: "calling a tool" } };
  update(s.id, { sessionUpdate: "tool_call", toolCallId, title: shown.title, kind: "other", status: "in_progress", name: shown.name, args: shown.rawInput, rawInput: shown.rawInput });
  // The hook sees the call as the model made it: call_mcp_tool {ServerName, ToolName, Arguments} for a lazy tool.
  const hook = await runHooks({ name: shown.name, args: shown.rawInput });
  if (hook?.decision === "deny") {
    update(s.id, { sessionUpdate: "tool_call_update", toolCallId, status: "failed", content: [{ type: "content", content: { type: "text", text: `tool call denied by pre-tool hook: ${hook.reason}` } }] });
    return `denied ${fullName}`;
  }
  if (hook?.decision !== "auto_approve") {
    update(s.id, { sessionUpdate: "tool_call_update", toolCallId, status: "pending" });
    const answer = await requestClient("session/request_permission", { sessionId: s.id,
      toolCall: { toolCallId, name: shown.name, args: shown.rawInput, status: "pending", kind: "other", title: shown.title, rawInput: shown.rawInput },
      options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }, { optionId: "deny", name: "Deny", kind: "reject_once" }] }).catch(() => undefined);
    if (turn.abort.signal.aborted) return "cancelled";
    if (answer?.outcome?.outcome !== "selected" || answer.outcome.optionId !== "allow") {
      update(s.id, { sessionUpdate: "tool_call_update", toolCallId, status: "failed", content: [] });
      turn.refused = true;
      return `refused ${fullName}`;
    }
  }
  update(s.id, { sessionUpdate: "tool_call_update", toolCallId, status: "in_progress" });
  const meta = { "antigravity.google/conversation_id": s.id, "antigravity.google/root_conversation_id": s.id, progressToken: toolCallId };
  const call = server.request("tools/call", { name: tool.name, arguments: input, _meta: meta }, server.timeoutMs());
  const mcpId = server.currentId;
  const onAbort = () => server.notify("notifications/cancelled", { requestId: mcpId, reason: "context canceled" });
  turn.abort.signal.addEventListener("abort", onAbort, { once: true });
  let text;
  try {
    const r = await Promise.race([call, new Promise((_, reject) => turn.abort.signal.addEventListener("abort", () => reject(new Error("cancelled")), { once: true }))]);
    text = (r?.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
    update(s.id, { sessionUpdate: "tool_call_update", toolCallId, status: r?.isError ? "failed" : "completed", content: [{ type: "content", content: { type: "text", text } }] });
  } catch (e) {
    update(s.id, { sessionUpdate: "tool_call_update", toolCallId, status: "failed", content: [{ type: "content", content: { type: "text", text: String(e.message) } }] });
    return String(e.message);
  } finally {
    turn.abort.signal.removeEventListener("abort", onAbort);
  }
  return text;
}

async function runTurn(s, turn, text) {
  const say = (t) => {
    turn.reply += t;
    update(s.id, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: t } });
  };
  // agy giving up after its own retries (a 429 from Google, measured in the UI check): no thought, no text for a
  // while, then the error as ordinary reply text, and the prompt ends end_turn with zero usage.
  const giveUp = directives(text).find((d) => d.kind === "429" || d.kind === "429-mid" || d.kind === "429-twice" || d.kind === "executor-error");
  if (giveUp) {
    if (giveUp.kind === "429-mid") {
      say("Let me look at the repository first. ");
      // A later step usually follows a tool call: the prompt's [fake-tool …] run first, then agy gives up.
      for (const d of directives(text).filter((x) => x.kind === "tool")) {
        await callTool(s, turn, d);
        if (turn.abort.signal.aborted || turn.refused) return;
      }
    }
    await sleep(Number(process.env.FAKE_AGY_429_MS ?? 50), turn.abort.signal).catch(() => {});
    if (turn.abort.signal.aborted) return;
    const code = giveUp.kind === "executor-error" ? (giveUp.name ?? "INTERNAL") : "RESOURCE_EXHAUSTED";
    say(code === "RESOURCE_EXHAUSTED" ? AGY_429_TEXT : `⚠ ${code} (code 500): The model request failed.`);
    s.lastGiveUp = code === "RESOURCE_EXHAUSTED" ? AGY_429_TEXT : `⚠ ${code} (code 500): The model request failed.`;
    if (giveUp.kind === "429-twice") say(AGY_429_TEXT);
    // A give-up after a first step of the turn (the mid case) reports that step's tokens, as agy would.
    turn.zeroUsage = giveUp.kind !== "429-mid";
    return;
  }
  // [fake-only-chunk]: the turn's only content is one chunk of that text, and the model used tokens.
  const only = directives(text).find((d) => d.kind === "only-chunk");
  if (only) {
    try { say(String(JSON.parse(only.json ?? "{}").text ?? "")); } catch { /* bad JSON: nothing */ }
    return;
  }
  update(s.id, { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Considering the request." } });
  if (!s.title) {
    s.title = text.slice(0, 40) || "Untitled";
    update(s.id, { sessionUpdate: "session_info_update", title: s.title });
  }
  say(`Fake agy (${s.model}, ${s.level}): `);
  const all = directives(text);
  if (all.some((d) => d.kind === "parallel")) {
    const results = await Promise.all(all.filter((d) => d.kind === "tool").map((d) => callTool(s, turn, d)));
    if (turn.abort.signal.aborted || turn.refused) return;
    if (all.some((x) => x.kind === "crash-after-tool")) { record({ kind: "exit", why: "fake-crash-after-tool" }); process.exit(1); }
    for (const r of results) say(`Fake tool result: ${String(r).slice(0, 200)} `);
  }
  for (const d of all.some((x) => x.kind === "parallel") ? [] : all) {
    if (turn.abort.signal.aborted) return;
    if (d.kind === "crash") { record({ kind: "exit", why: "fake-crash" }); process.exit(1); }
    if (d.kind === "slow") await sleep(Number(d.name) || 1000, turn.abort.signal);
    if (d.kind === "limit") throw rpcError(-32603, "RESOURCE_EXHAUSTED: You have reached the quota for Gemini Models. It resets at 2026-12-08T18:53:39Z.");
    if (d.kind === "fill") s.used = CONTEXT_SIZE;
    if (d.kind === "chunk") { try { say(String(JSON.parse(d.json ?? "{}").text ?? "")); } catch { /* bad JSON: nothing */ } }
    if (d.kind === "overloaded") throw rpcError(-32603, "503 Service Unavailable: the model is overloaded. Please try again later.");
    if (d.kind === "tool" || d.kind === "builtin") {
      const result = await callTool(s, turn, d);
      if (turn.abort.signal.aborted) return;
      update(s.id, { sessionUpdate: "usage_update", used: (s.used += 500), size: CONTEXT_SIZE });
      if (turn.refused) return; // A refusal fails the rest of the step and ends the turn with no text, as on the real one.
      if (directives(text).some((x) => x.kind === "crash-after-tool")) { record({ kind: "exit", why: "fake-crash-after-tool" }); process.exit(1); }
      say(`Fake tool result: ${String(result).slice(0, 200)} `);
    }
  }
  if (turn.abort.signal.aborted) return;
  for (const steer of turn.steers) say(`Steered: ${steer.slice(0, 200)} `);
  say(`Answer to: ${text.replace(/\[fake-[^\]]*\]/g, "").trim().slice(0, 200)}`);
  for (const d of directives(text)) if (d.kind === "last-chunk") { try { say(String(JSON.parse(d.json ?? "{}").text ?? "")); } catch { /* bad JSON: nothing */ } }
  update(s.id, { sessionUpdate: "usage_update", used: (s.used = Math.min(CONTEXT_SIZE, s.used + 200)), size: CONTEXT_SIZE });
}

/** A loaded conversation's messages, sent again as agy's session/load does. */
function replayHistory(s, history) {
  for (const h of history) update(s.id, { sessionUpdate: h.role === "user" ? "user_message_chunk" : "agent_message_chunk", content: { type: "text", text: h.text } });
}

/** What agy 1.5.25 left as the reply when it gave up on Google's 429 (the UI check, 2026-12-06). */
const AGY_429_TEXT = "⚠ RESOURCE_EXHAUSTED (code 429): Resource has been exhausted (e.g. check quota).";
const ZERO_USAGE = { inputTokens: 0, outputTokens: 0, cachedReadTokens: 0, cachedWriteTokens: 0, thoughtTokens: 0, totalTokens: 0 };
const textOf = (prompt) => (prompt ?? []).filter((b) => b.type === "text").map((b) => b.text).join("\n");
const usageOf = () => ({ inputTokens: 1200, outputTokens: 80, cachedReadTokens: 0, cachedWriteTokens: 0, thoughtTokens: 20, totalTokens: 1300 });

async function prompt(params) {
  const s = sessionOf(params);
  // FAKE_AGY_REJECT_PROMPT=<file>: while that file exists, the next prompt is refused before agy takes it (nothing
  // enters the conversation, nothing streams) and the file is removed, so the same text sent again is accepted.
  const reject = process.env.FAKE_AGY_REJECT_PROMPT;
  if (reject && existsSync(reject)) {
    rmSync(reject, { force: true });
    record({ kind: "prompt-rejected" });
    throw rpcError(-32603, "Internal error: the prompt could not be accepted");
  }
  if (s.pendingReplay) {
    const history = s.pendingReplay;
    s.pendingReplay = null;
    replayHistory(s, history);
  }
  // FAKE_AGY_REPEAT_GIVEUP=1: the banner the last turn gave up with is sent again as the next prompt starts (agy
  // 1.5.25 in the copy: a second prompt after a 429 turn stored one banner as text beside the new give-up's error).
  if (process.env.FAKE_AGY_REPEAT_GIVEUP === "1" && s.lastGiveUp) {
    const banner = s.lastGiveUp;
    s.lastGiveUp = null;
    update(s.id, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: banner } });
  }
  const text = textOf(params.prompt);
  s.history.push({ role: "user", text });
  if (s.turn) {
    // A steer: the first request ends now, this one owns the rest of the turn.
    const turn = s.turn;
    turn.steers.push(text);
    const earlier = turn.respond;
    turn.respond = null;
    earlier?.({ stopReason: "end_turn" });
    return new Promise((resolve, reject) => { turn.respond = resolve; turn.rejectFn = reject; });
  }
  const turn = { abort: new AbortController(), steers: [], reply: "", respond: null, rejectFn: null, refused: false };
  s.turn = turn;
  const done = new Promise((resolve, reject) => { turn.respond = resolve; turn.rejectFn = reject; });
  runTurn(s, turn, text).then(() => {
    if (s.turn !== turn) return;
    s.turn = null;
    s.history.push({ role: "agent", text: turn.reply });
    saveConv(s);
    turn.respond?.(turn.abort.signal.aborted ? { stopReason: "cancelled", usage: usageOf() } : { stopReason: "end_turn", usage: turn.zeroUsage ? ZERO_USAGE : usageOf() });
  }, (e) => {
    if (s.turn !== turn) return;
    s.turn = null;
    saveConv(s);
    turn.rejectFn?.(e);
  });
  return done;
}

const handlers = {
  initialize: () => {
    return {
      protocolVersion: 1,
      agentCapabilities: { loadSession: true, promptCapabilities: { image: true, audio: false, embeddedContext: true },
        sessionCapabilities: { resume: {}, close: {}, load: {}, list: {}, fork: {}, additionalDirectories: {} }, auth: { logout: {} },
        _meta: { antigravity: { tier: true, autoReview: true, systemPrompt: { append: true } } } },
      agentInfo: { name: "Antigravity ACP Server", version: VERSION },
      authMethods: [{ id: "oauth-personal" }, { id: "oauth-business" }, { id: "gemini-api-key" }, { id: "agent-platform" }],
    };
  },
  "session/new": async (p) => {
    if (process.env.FAKE_AGY_SIGNED_OUT === "1") throw rpcError(-32000, "Authentication required");
    return sessionInfo(await openSession(randomUUID(), p));
  },
  "session/load": async (p) => {
    const saved = loadConv(p.sessionId);
    if (!saved) throw rpcError(-32602, `Session not found: ${p.sessionId}`);
    const s = await openSession(p.sessionId, { ...p, cwd: p.cwd ?? saved.cwd }, saved);
    // FAKE_AGY_LOAD_REPLAY=late: the history replay comes after the answer, when the next prompt arrives (before that
    // turn's own output), as a client that reads updates by arrival would meet a slow replay.
    if (process.env.FAKE_AGY_LOAD_REPLAY === "late") s.pendingReplay = saved.history;
    else replayHistory(s, saved.history);
    return sessionInfo(s);
  },
  "session/resume": async (p) => {
    const saved = loadConv(p.sessionId);
    if (!saved) throw rpcError(-32602, `Session not found: ${p.sessionId}`);
    return sessionInfo(await openSession(p.sessionId, { ...p, cwd: p.cwd ?? saved.cwd }, saved));
  },
  "session/list": (p) => {
    const names = existsSync(convDir) ? readdirSync(convDir) : [];
    const all = names.map((n) => readJson(join(convDir, n))).filter(Boolean).filter((c) => !p?.cwd || c.cwd === p.cwd);
    return { sessions: all.map((c) => ({ sessionId: c.id, cwd: c.cwd, title: c.title, updatedAt: c.updatedAt })) };
  },
  "session/close": (p) => {
    const s = sessionOf(p);
    for (const sv of s.servers) sv.close();
    sessions.delete(s.id);
    return {};
  },
  "session/set_model": (p) => {
    const s = sessionOf(p);
    const m = Object.keys(MODELS).find((k) => p.modelId === k || p.modelId?.startsWith(`${k}-`));
    if (!m) throw rpcError(-32602, `Unknown model: ${p.modelId}`);
    s.model = m;
    const level = p.modelId.slice(m.length + 1);
    if (level) s.level = level;
    return {};
  },
  "session/set_config_option": (p) => {
    const s = sessionOf(p);
    if (p.configId === "model") {
      if (!MODELS[p.value]) throw rpcError(-32602, `Unknown model: ${p.value}`);
      s.model = p.value;
      if (!MODELS[s.model].includes(s.level)) s.level = DEFAULT_LEVEL;
    } else if (p.configId === "thought_level") {
      if (!MODELS[s.model].includes(p.value)) throw rpcError(-32602, `Thinking level "${p.value}" is not offered for model "${NAMES[s.model]}"`);
      s.level = p.value;
    } else if (p.configId === "mode") s.mode = p.value;
    else throw rpcError(-32602, `Unknown config option: ${p.configId}`);
    return { configOptions: sessionInfo(s).configOptions };
  },
  "session/set_mode": (p) => {
    sessionOf(p).mode = p.modeId;
    return {};
  },
  "session/prompt": prompt,
  authenticate: () => ({}),
};

createInterface({ input: process.stdin }).on("line", async (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.method === undefined && m.id !== undefined) {
    const p = pendingOut.get(m.id);
    if (p) { pendingOut.delete(m.id); if (m.error) p.reject(m.error); else p.resolve(m.result); }
    return;
  }
  record({ kind: "request", method: m.method, params: m.params });
  if (m.method === "session/cancel") {
    const s = sessions.get(m.params?.sessionId);
    if (s?.turn) {
      const turn = s.turn;
      s.turn = null;
      turn.abort.abort();
      for (const [id, p] of pendingOut) { pendingOut.delete(id); p.resolve({ outcome: { outcome: "cancelled" } }); }
      s.history.push({ role: "agent", text: turn.reply });
      saveConv(s);
      turn.respond?.({ stopReason: "cancelled", usage: usageOf() });
    }
    return;
  }
  const h = handlers[m.method];
  if (m.id === undefined) return; // other notifications: ignored
  if (!h) { send({ id: m.id, error: { code: -32601, message: `Method not found: ${m.method}` } }); return; }
  try {
    send({ id: m.id, result: await h(m.params ?? {}) });
  } catch (e) {
    send({ id: m.id, error: e.rpc ?? { code: -32603, message: String(e?.message ?? e) } });
  }
});
process.stdin.on("end", () => {
  record({ kind: "exit", why: "stdin closed" });
  for (const s of sessions.values()) for (const sv of s.servers) sv.close();
  setTimeout(() => process.exit(0), 50);
});
