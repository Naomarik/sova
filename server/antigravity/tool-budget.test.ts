// The pre-start tool budget check (§app/antigravity-provider): only eager tools count, the largest go first, and
// the chat is told by name which would be cut. Sova's own route keeps every tool lazy, so it never warns.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ANTIGRAVITY_TOOL_BUDGET_CHARS, declarationChars, toolBudget, toolBudgetWarning, type DeclaredTool } from "./tool-budget";
import { EAGER_TOOL_NAMES } from "./profile";

/** A tool whose declaration is about `chars` characters. */
const tool = (name: string, chars: number): DeclaredTool => {
  const base = declarationChars({ name, description: "" });
  return { name, description: "x".repeat(Math.max(0, chars - base)), parameters: {} };
};

test("a declaration is measured as agy is sent it: name, description and schema", () => {
  const t = { name: "sova_card", description: "Shows a card.", parameters: { type: "object", properties: { id: { type: "string" } } } };
  assert.equal(declarationChars(t), JSON.stringify({ name: t.name, description: t.description, inputSchema: t.parameters }).length);
  assert.equal(declarationChars(tool("a", 1_000)), 1_000);
});

test("Sova's lazy tools are never cut and never warned about, however large", () => {
  const huge = Array.from({ length: 80 }, (_, i) => tool(`t${i}`, 3_000)); // 240k chars, slimming off and big tool servers
  const b = toolBudget(huge, (n) => EAGER_TOOL_NAMES.includes(n));
  assert.deepEqual(b, { chars: 0, budget: ANTIGRAVITY_TOOL_BUDGET_CHARS, cut: [] });
  assert.equal(toolBudgetWarning(b), null);
});

test("eager tools past the budget are cut largest first, until the rest fits, and the warning names each", () => {
  const tools = [tool("small", 5_000), tool("biggest", 30_000), tool("big", 20_000), tool("mid", 10_000), tool("lazy", 50_000)];
  const b = toolBudget(tools, (n) => n !== "lazy");
  assert.equal(b.chars, 65_000);
  assert.deepEqual(b.cut, ["biggest"], "65k − 30k fits under 57k");
  const w = toolBudgetWarning(b)!;
  assert.match(w, /^1 of this chat's tools won't reach Antigravity's model: `biggest`\./);
  assert.match(w, /Slim tools/);
  const tight = toolBudget(tools, (n) => n !== "lazy", 12_000);
  assert.deepEqual(tight.cut, ["biggest", "big", "mid"]);
  assert.match(toolBudgetWarning(tight)!, /^3 of this chat's tools .*`biggest`, `big`, `mid`\./);
});

test("everything that fits gives no warning, at the budget exactly too", () => {
  const b = toolBudget([tool("a", 30_000), tool("b", 27_000)], () => true);
  assert.equal(b.chars, ANTIGRAVITY_TOOL_BUDGET_CHARS);
  assert.deepEqual(b.cut, []);
  assert.equal(toolBudgetWarning(b), null);
});
