// R5 layer 2 receiver contract: the command palette's model picker (the code that runs in a chat's own
// process) acts on Settings → Models' model policy file (model-policy.json). Receiver under test:
// `pi-config/extensions/command-palette/index.ts` `modelItems`, which reads the policy at each open.
// Settings covered: `models.providers-off` (a provider's models leave the palette) and
// `models.models-off` (one model leaves it). The policy file is the hand-off the save writes; the
// observed outcome is the model rows the palette would show.
import { readFileSync, utimesSync, writeFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";

const root = mkdtempSync(join(tmpdir(), "sova-receiver-palette-"));
after(() => rmSync(root, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = root; // before the extension's policy module is evaluated

const { modelItems } = await import("../../pi-config/extensions/command-palette/index.ts");
// The model-policy store owner writes the file the palette reads (its canonical shape, through its parser).
const { writeModelPolicy } = await import("../model-policy");

const policyFile = join(root, "model-policy.json");
let stamp = 1_700_000_000;
/** Save the policy through the store owner (Settings → Models' writer), with a distinct mtime so the reader's stat cache moves. */
function savePolicy(policy: Record<string, unknown> | undefined): void {
  if (policy === undefined) {
    rmSync(policyFile, { force: true });
    return;
  }
  const saved = writeModelPolicy(policy);
  if ("error" in saved) throw new Error(`the policy wasn't saved: ${saved.error}`);
  utimesSync(policyFile, stamp, stamp);
  stamp += 10;
}
const policy = (over: Partial<Record<"disabledProviders" | "disabledModels" | "subagentDisabledProviders" | "subagentDisabledModels", string[]>>) => ({
  version: 1,
  disabledProviders: [],
  disabledModels: [],
  subagentDisabledProviders: [],
  subagentDisabledModels: [],
  ...over,
});

/** A palette harness: four models on three providers; one ctx object held across every save. */
function harness() {
  const models = [
    { provider: "zai", id: "glm-5.3", name: "GLM 5.3", reasoning: false, input: ["text"] },
    { provider: "zai", id: "glm-4.6", name: "GLM 4.6", reasoning: false, input: ["text"] },
    { provider: "openai", id: "gpt-4o", name: "GPT-4o", reasoning: false, input: ["text"] },
    { provider: "anthropic", id: "claude-sonnet-5-5", name: "Sonnet 5.5", reasoning: false, input: ["text"] },
  ];
  const ctx = {
    model: models[0],
    thinkingLevel: "high",
    scopedModels: [],
    modelRegistry: { getAvailable: () => models },
    ui: { notify() {} },
  };
  const pi = { getThinkingLevel: () => "high", setModel: async () => true, setThinkingLevel() {} };
  return { pi, ctx };
}
const ids = (rows: readonly { id: string }[]) => rows.map((r) => r.id).sort();

test("Enable <provider> takes its provider's models out of the palette now, and putting the provider back returns them", () => {
  const { pi, ctx } = harness();
  savePolicy(policy({ disabledProviders: ["zai"] }));
  assert.deepEqual(ids(modelItems(pi as never, ctx as never, undefined, policyFile)), ["model:anthropic/claude-sonnet-5-5", "model:openai/gpt-4o"], "zai's models are not offered");
  // Same held ctx and pi across the save: the palette re-reads the file at each open.
  savePolicy(policy({ disabledProviders: ["openai"] }));
  assert.deepEqual(ids(modelItems(pi as never, ctx as never, undefined, policyFile)), ["model:anthropic/claude-sonnet-5-5", "model:zai/glm-4.6", "model:zai/glm-5.3"], "zai is back, openai is gone");
  savePolicy(policy({}));
  assert.equal(modelItems(pi as never, ctx as never, undefined, policyFile).length, 4, "nothing off: every model is offered");
});

test("Enable <model> takes one exact model out, leaving its provider's other models offered", () => {
  const { pi, ctx } = harness();
  savePolicy(policy({ disabledModels: ["zai/glm-5.3"] }));
  assert.deepEqual(ids(modelItems(pi as never, ctx as never, undefined, policyFile)), ["model:anthropic/claude-sonnet-5-5", "model:openai/gpt-4o", "model:zai/glm-4.6"], "only zai/glm-5.3 is gone: its sibling stays");
  // Hand edit of the file, not through the writer: the next open sees it (key names taken from the owner's own text).
  const edited = JSON.parse(readFileSync(policyFile, "utf8"));
  edited.disabledModels = ["openai/gpt-4o"];
  writeFileSync(policyFile, JSON.stringify(edited));
  utimesSync(policyFile, stamp, stamp);
  stamp += 10;
  assert.deepEqual(ids(modelItems(pi as never, ctx as never, undefined, policyFile)), ["model:anthropic/claude-sonnet-5-5", "model:zai/glm-4.6", "model:zai/glm-5.3"], "the hand-edited model is the one gone");
});

test("a missing policy file is the default: no model is turned off", () => {
  const { pi, ctx } = harness();
  savePolicy(undefined);
  assert.equal(modelItems(pi as never, ctx as never, undefined, policyFile).length, 4);
});
