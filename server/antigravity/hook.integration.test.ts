// Sova's pre-tool hook as agy runs it (hard line q1: only Sova's tools act). Each case runs the hook file Sova writes
// into its settings folder, with the input shapes agy sends: on agy 1.5.25 the live check saw manage_task(list) and
// list_resources refused by it ("tool call denied by pre-tool hook"). It allows a call only when it is Sova's own
// server's (call_mcp_tool with ServerName "sova", or an eager mcp_sova_<tool>) and refuses everything else, failing
// closed on input it can't read.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { ensureProfile, SOVA_MCP_SERVER } from "./profile";

after(() => dropScratchAgentDir());

const files = ensureProfile(process.execPath, join(scratchAgentDir, "hook-profile"));

/** The hook's decision for one raw stdin. */
function decide(stdin: string): { decision?: string; reason?: string } {
  const r = spawnSync(process.execPath, [files.hook], { input: stdin, encoding: "utf8", timeout: 10_000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as { decision?: string; reason?: string };
}
const call = (name: string, args: Record<string, unknown> = {}) => decide(JSON.stringify({ toolCall: { name, args } }));

test("the hook allows Sova's own server's calls only", () => {
  assert.equal(SOVA_MCP_SERVER, "sova");
  assert.equal(call("call_mcp_tool", { ServerName: "sova", ToolName: "read", Arguments: { path: "x" } }).decision, "auto_approve");
  assert.equal(call("mcp_sova_read", { path: "x" }).decision, "auto_approve");
  // The snake_case shape a hook may also be handed.
  assert.equal(decide(JSON.stringify({ tool_name: "call_mcp_tool", tool_input: { ServerName: "sova", ToolName: "read" } })).decision, "auto_approve");
});

test("the hook refuses every other tool before it runs: the built-ins left under tools: [], another server, any other name", () => {
  const denied: [string, Record<string, unknown>][] = [
    ["manage_task", { action: "list" }],
    ["list_resources", { ServerName: "sova" }],
    ["read_resource", { ServerName: "sova", Uri: "x" }],
    ["call_mcp_tool", { ServerName: "other", ToolName: "read" }],
    ["call_mcp_tool", { ToolName: "read" }],
    ["mcp_other_read", {}],
    ["mcp_sovaX_read", {}],
    ["read_file", { path: "/etc/passwd" }],
    ["run_command", { command: "rm -rf ~" }],
    ["invoke_subagent", {}],
  ];
  for (const [name, args] of denied) {
    const out = call(name, args);
    assert.equal(out.decision, "deny", name);
    assert.match(out.reason ?? "", /Sova: the built-in tool .* is switched off/, name);
  }
});

test("the hook fails closed on input it can't read", () => {
  for (const raw of ["", "not json", "null", "[]", "{}", JSON.stringify({ toolCall: { args: { ServerName: "sova" } } })]) {
    assert.equal(decide(raw).decision, "deny", JSON.stringify(raw));
  }
});
