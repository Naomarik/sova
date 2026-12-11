// Sova's agy settings folder, end to end with the stand-in agy (scripts/fake-agy.mjs): none of agy's built-in tools
// ever runs (hard line: only Sova's tools act, inside Sova's sandbox), and Sova's tools reach the chat process through
// the relay and its per-launch secret. Two layers, each shown holding alone: the `sova` agent has no built-ins, and
// the pre-tool hook refuses every one even when the agent did not take (agy silently gives its default agent for an
// unknown --agent name). The chat's refusal to start in that case is the session's own test.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { join } from "node:path";
import { JsonRpcPeer } from "./jsonrpc";
import { launchAgy } from "./launch";
import { ensureProfile, RELAY_SOCKET_ENV, RELAY_TOKEN_ENV, SOVA_AGENT, SOVA_MCP_SERVER } from "./profile";
import { fakeAgyEvents } from "./fake-agy.test.helper";

after(() => dropScratchAgentDir());

const TOKEN = "relay-secret-01";
const BUILTINS = ["read_file", "write_file", "run_command", "search_web", "invoke_subagent", "edit_file"];

/** A stand-in for the chat process's end of the relay: checks the secret, then answers MCP with one tool. */
function toolServer(path: string) {
  const calls: Array<{ name: string; args: unknown }> = [];
  let refused = 0;
  const server = createServer((socket: Socket) => {
    let buf = "";
    let peer: JsonRpcPeer | null = null;
    const onData = (d: Buffer) => {
      buf += d.toString("utf8");
      const nl = buf.indexOf("\n");
      if (nl < 0) return;
      socket.off("data", onData);
      if (buf.slice(0, nl) !== TOKEN) { refused++; socket.destroy(); return; }
      const rest = buf.slice(nl + 1);
      peer = new JsonRpcPeer(socket, socket, {
        request: (method, params) => {
          const p = params as { name?: string; arguments?: unknown };
          if (method === "initialize") return { protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "sova", version: "0" } };
          if (method === "tools/list") return { tools: [{ name: "sova_echo", description: "Echo", inputSchema: { type: "object", properties: { text: { type: "string" } } } }] };
          if (method === "tools/call") { calls.push({ name: p.name!, args: p.arguments }); return { content: [{ type: "text", text: `echo ${JSON.stringify(p.arguments)}` }] }; }
          throw { code: -32601, message: `no ${method}` };
        },
      });
      if (rest) socket.unshift(Buffer.from(rest));
    };
    socket.on("data", onData);
    void peer;
  });
  return { calls, refused: () => refused, listening: new Promise<void>((r) => server.listen(path, r)), close: () => new Promise<void>((r) => server.close(() => r())) };
}

/** One agy session in `profile` with `agent`, one prompt; what agy sent and what ran. */
async function turn(profile: string, agent: string, text: string, socket: string) {
  const record = join(scratchAgentDir, `rec-${agent}-${Date.now()}.jsonl`);
  const cwd = join(scratchAgentDir, "cwd");
  mkdirSync(cwd, { recursive: true });
  const prev = process.env.FAKE_AGY_RECORD;
  process.env.FAKE_AGY_RECORD = record;
  const agy = launchAgy({ args: ["acp", "--gemini-dir", profile, "--agent", agent], cwd, extraEnv: { [RELAY_SOCKET_ENV]: socket, [RELAY_TOKEN_ENV]: TOKEN }, graceMs: 2_000 });
  if (prev === undefined) delete process.env.FAKE_AGY_RECORD; else process.env.FAKE_AGY_RECORD = prev;
  const updates: Array<Record<string, unknown>> = [];
  const permissions: unknown[] = [];
  const peer = new JsonRpcPeer(agy.child.stdout!, agy.child.stdin!, {
    notification: (method, params) => { if (method === "session/update") updates.push((params as { update: Record<string, unknown> }).update); },
    request: (method, params) => {
      if (method === "session/request_permission") { permissions.push(params); return { outcome: { outcome: "selected", optionId: "deny" } }; }
      throw { code: -32601, message: method };
    },
  });
  try {
    await peer.request("initialize", { protocolVersion: 1, clientInfo: { name: "sova", title: "Sova", version: "0" }, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } });
    const { sessionId } = await peer.request<{ sessionId: string }>("session/new", { cwd, mcpServers: [] });
    const result = await peer.request<{ stopReason: string }>("session/prompt", { sessionId, prompt: [{ type: "text", text }] });
    return { result, updates, permissions, events: fakeAgyEvents(record) };
  } finally {
    await agy.stop();
  }
}

test("only Sova's tools run: the agent has none of agy's, the hook refuses them when the agent didn't take, and Sova's tool still runs", async () => {
  const profile = join(scratchAgentDir, "profile");
  ensureProfile(process.execPath, profile);
  const sock = join(scratchAgentDir, "relay.sock");
  rmSync(sock, { force: true });
  const tools = toolServer(sock);
  await tools.listening;
  try {
    const attempts = BUILTINS.map((b) => `[fake-builtin ${b} {"path":"/etc/hostname"}]`).join(" ");
    for (const agent of [SOVA_AGENT, "no-such-agent"]) {
      const before = tools.calls.length;
      const t = await turn(profile, agent, `${attempts} [fake-tool sova_echo {"text":"hi"}]`, sock);
      assert.equal(t.result.stopReason, "end_turn", agent);
      assert.deepEqual(t.events.filter((e) => e.kind === "builtin-ran").map((e) => e.name), [], `${agent}: a built-in ran`);
      // Sova's agent has no built-ins to refuse; agy's default agent (a name that didn't take) has them all, and the hook
      // stops each before it runs.
      const denied = t.events.filter((e) => e.kind === "builtin-denied").map((e) => e.name);
      assert.deepEqual(denied, agent === SOVA_AGENT ? [] : BUILTINS, `${agent}: refused by the hook`);
      const failed = t.updates.filter((u) => u.sessionUpdate === "tool_call_update" && u.status === "failed").length;
      assert.equal(failed, BUILTINS.length, `${agent}: every built-in attempt failed`);
      // Sova's tool, called lazily through call_mcp_tool as agy does for a config-file server, reached the chat's end
      // of the relay, with no permission question (the hook approves Sova's own calls).
      assert.deepEqual(tools.calls.slice(before), [{ name: "sova_echo", args: { text: "hi" } }], agent);
      assert.deepEqual(t.permissions, [], agent);
      const call = t.updates.find((u) => u.sessionUpdate === "tool_call" && (u.rawInput as { ServerName?: string })?.ServerName === SOVA_MCP_SERVER);
      assert.ok(call, `${agent}: Sova's call went through call_mcp_tool`);
    }
    assert.equal(tools.refused(), 0, "the relay always sent the secret first");
  } finally {
    await tools.close();
  }
});

test("the hook lets through only Sova's own server's calls, refuses every other tool and anything it can't read", () => {
  const { hook } = ensureProfile(process.execPath, join(scratchAgentDir, "profile-hook"));
  const decide = (input: string) => (JSON.parse(execFileSync(process.execPath, [hook], { input, encoding: "utf8" })) as { decision: string }).decision;
  const call = (name: string, args?: unknown) => JSON.stringify({ toolCall: { name, args } });
  const sova = { ServerName: SOVA_MCP_SERVER, ToolName: "read", Arguments: { path: "x" } };
  const allowed = [
    call("call_mcp_tool", sova),
    JSON.stringify({ tool_name: "call_mcp_tool", tool_input: sova }), // the other input shape agy may send
    call(`mcp_${SOVA_MCP_SERVER}_read`, {}),
  ];
  const refused = [
    // agy's own helpers stay off even when they name Sova's server: only a tool call goes through.
    ...["read_resource", "list_resources", "manage_task"].map((n) => call(n, { ServerName: SOVA_MCP_SERVER, Uri: "x" })),
    ...BUILTINS.map((n) => call(n, { path: "/etc/hostname" })),
    call("call_mcp_tool", { ...sova, ServerName: "other" }),
    call("call_mcp_tool", { ToolName: "read" }),
    call("mcp_other_read", {}),
    call(`mcp_${SOVA_MCP_SERVER}`, {}),
    "not json",
    "",
    "{}",
  ];
  for (const i of allowed) assert.equal(decide(i), "auto_approve", i);
  for (const i of refused) assert.equal(decide(i), "deny", i);
});
