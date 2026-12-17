// Run: pnpm exec tsx --test src/lib/legacy-rows.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TranscriptItem } from "../../shared/protocol";
import { isLegacy, upgradeLegacyRows } from "./legacy-rows";
import { toolCallArgs, toolResultView } from "./message";

const T = "2026-10-01T09:00:00.000Z";
const reply = {
  type: "message",
  id: "a1",
  timestamp: T,
  message: {
    role: "assistant",
    provider: "zai",
    model: "glm-5.3",
    usage: { input: 10, cacheRead: 5, cacheWrite: 0 },
    stopReason: "toolUse",
    content: [
      { type: "thinking", thinking: "hm", thinkingSignature: "SIG" },
      { type: "toolCall", id: "c1", name: "agent_spawn", arguments: { name: "scout", task: "look" } },
    ],
  },
};
const out = { type: "message", id: "r1", timestamp: T, message: { role: "toolResult", toolCallId: "c1", toolName: "edit", isError: true, content: [{ type: "text", text: "whole output" }], details: { patch: "@@ -1,1 +1,2 @@\n-a\n+b\n+c\n" } } };

test("a folded agent_ops spawn reads as a spawn (Slim tools); its other ops don't", () => {
  const call = (id: string, name: string, args: unknown) =>
    ({ id, kind: "tool-call", text: name, toolCallId: id, raw: { type: "message", id, timestamp: T, message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }] } } }) as unknown as TranscriptItem;
  const [spawn, team, steer] = upgradeLegacyRows([
    call("c1", "agent_ops", { op: "spawn", name: "scout", prompt: "look" }),
    call("c2", "team_ops", { op: "create", name: "Alpha", objective: "o", members: [] }),
    call("c3", "agent_ops", { op: "steer", id: "ag_1", message: "go" }),
  ]);
  assert.equal(spawn!.tool?.spawn, "scout");
  assert.equal(spawn!.tool?.spawnOf, "agent");
  assert.equal(spawn!.tool?.summary, "spawn · scout");
  assert.equal(team!.tool?.spawnOf, "team");
  assert.equal(steer!.tool?.spawnOf, undefined);
  assert.equal(steer!.tool?.spawn, undefined);
  assert.equal(steer!.tool?.summary, "steer · ag_1");
});

test("an older peer's spawn of several and its kill say who, as this build's rows do", () => {
  const row = (id: string, kind: string, message: unknown, text?: string) => ({ id, kind, text, toolCallId: "c1", raw: { type: "message", id, timestamp: T, message } }) as unknown as TranscriptItem;
  const answer = (id: string, details: unknown, text: string) => row(id, "tool-result", { role: "toolResult", toolCallId: "c1", toolName: "agent_ops", content: [{ type: "text", text }], details });
  const [call, spawned, killed] = upgradeLegacyRows([
    row("a1", "tool-call", { role: "assistant", content: [{ type: "toolCall", id: "c1", name: "agent_ops", arguments: { op: "spawn", agents: [{ name: "a" }, { prompt: "x" }] } }] }, "agent_ops"),
    answer("r1", { spawned: [{ id: "ag_01", name: "a" }, { id: "ag_02", name: "agent" }] }, "Started 2"),
    answer("r2", { killed: ["ag_01", "ag_02"] }, "ag_01 (a) \u2014 killed\nag_02 (b (2)) \u2014 killed"),
  ]);
  assert.deepEqual([call!.tool?.spawns, call!.tool?.spawn, call!.tool?.spawnOf], [["a", ""], undefined, "agent"]);
  assert.deepEqual(spawned!.tool?.spawned, ["a", "agent"]);
  assert.deepEqual(killed!.tool?.stopped, [{ id: "ag_01", name: "a" }, { id: "ag_02", name: "b (2)" }]);
});

test("an older peer's rows read as this build's: time, the entry's facts once, tool parts with their content", () => {
  const legacy = [
    { id: "a1:0", kind: "thinking", text: "hm", raw: reply },
    { id: "a1:1", kind: "tool-call", text: "agent_spawn", toolCallId: "c1", raw: JSON.parse(JSON.stringify(reply)) },
    { id: "r1", kind: "tool-result", text: "whole o…", toolCallId: "c1", raw: out },
    { id: "x1", kind: "unknown", raw: { type: "mystery", id: "x1", nested: [{ thinkingSignature: "SIG", keep: 1 }] } },
  ] as unknown as TranscriptItem[];
  assert.equal(isLegacy(legacy), true);
  const [think, call, result, unknown] = upgradeLegacyRows(legacy);
  assert.equal("raw" in think!, false);
  assert.equal(think!.at, T);
  assert.deepEqual(think!.meta, { type: "message", role: "assistant", provider: "zai", model: "glm-5.3", stopReason: "toolUse", usage: { input: 10, cacheRead: 5, cacheWrite: 0 } });
  assert.equal(call!.meta, undefined, "a reply's facts ride its first row only");
  assert.deepEqual(call!.tool, { summary: "scout", args: { name: "scout", task: "look" }, spawn: "scout" });
  assert.deepEqual(toolCallArgs(call), { name: "scout", task: "look" });
  assert.deepEqual(toolResultView(result!), { output: "whole output", isError: true });
  assert.deepEqual(result!.tool?.stats, { added: 2, removed: 1 });
  assert.equal(result!.tool?.lazy, undefined, "nothing to fetch from an older peer");
  assert.deepEqual(unknown!.entry, { type: "mystery", id: "x1", nested: [{ keep: 1 }] });
});

test("rows already in this build's shape pass through as the same list", () => {
  const rows: TranscriptItem[] = [{ id: "u1", kind: "user", text: "hi", at: T }];
  assert.equal(isLegacy(rows), false);
  assert.equal(upgradeLegacyRows(rows), rows);
  assert.deepEqual(upgradeLegacyRows([]), []);
});
