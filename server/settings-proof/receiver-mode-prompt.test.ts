// R5 layer 2 receiver contract: the Delegate prompt a chat is built with (the code that runs in a chat's own
// process) always uses team briefing and always hands the plan to workers:
// - team briefing is standard: buildDelegatePrompt and composePrompt always carry the briefed sentence
//   (the chat writes no team member a prompt; its coordinator does), with or without a helper profile, and the old
//   team-briefing.json is ignored wherever it remains;
// - plan hand-off is standard: composePrompt / buildDelegateAlignBridge always tell the chat its workers are handed
//   the plan instead of being told to copy the decided questions, once, and the old align-worker-card.json is ignored.
// Receiver under test: `pi-config/extensions/mode/prompt.ts`. The engine's own read at each turn (server/modes/engine.ts
// publishWorkerModes) is proven by the worker witness, experimental-teams.integration.test.ts.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";

const root = mkdtempSync(join(tmpdir(), "sova-receiver-prompt-"));
const heldEnv = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = root;
after(() => {
  if (heldEnv === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = heldEnv;
  rmSync(root, { recursive: true, force: true });
});

const {
  DEFAULT_ROUTES,
  TEAM_START_INSTRUCTIONS,
  WORKER_PROMPTS_BRIEFED,
  WORKER_CARD_PARAGRAPH,
  buildDelegatePrompt,
  buildDelegateAlignBridge,
  composePrompt,
} = await import("../../pi-config/extensions/mode/prompt.ts");

const DELEGATE = { mode: "delegate", strict: true, minorModes: ["align"] } as Parameters<typeof composePrompt>[0];
const ALIGN_ONLY = { mode: "normal", strict: false, minorModes: ["align"] } as Parameters<typeof composePrompt>[0];

test("team briefing is standard: the Delegate prompt always says the team's coordinator writes each member's brief, with either routes or none, and an old saved off is ignored", () => {
  for (const old of [
    undefined,
    { version: 1, on: false, mode: "all" },
    { version: 1, on: false, mode: "one" },
    { version: 1, on: true, mode: "all" },
  ]) {
    if (old === undefined) rmSync(join(root, "team-briefing.json"), { force: true });
    else writeFileSync(join(root, "team-briefing.json"), JSON.stringify(old));
    const text = buildDelegatePrompt(DEFAULT_ROUTES);
    assert.ok(text.includes(WORKER_PROMPTS_BRIEFED), "the briefed sentence is always there");
    assert.ok(text.includes(TEAM_START_INSTRUCTIONS), "T1's team part is there too");
    assert.ok(!text.includes("A team member gets none from your hand"), "the old unbriefed sentence is gone");
    assert.ok(composePrompt(DELEGATE, DEFAULT_ROUTES)!.includes("When you create a team, name each member with a role and no prompt"), "the composed Delegate prompt carries the team start text (tool names folded)");
    assert.ok(composePrompt(DELEGATE, [])!.includes("When you create a team, name each member with a role and no prompt"), "no helper profile branch carries it too");
    assert.ok(!composePrompt(DELEGATE, [])!.includes("A team member gets none from your hand"));
  }
});

test("plan hand-off is standard: the align bridge always tells the chat its workers get the plan, once, and an old saved off is ignored", () => {
  for (const old of [
    undefined,
    { version: 1, on: false },
    { version: 1, on: true },
    "{ broken",
  ]) {
    if (old === undefined) rmSync(join(root, "align-worker-card.json"), { force: true });
    else writeFileSync(join(root, "align-worker-card.json"), typeof old === "string" ? old : JSON.stringify(old));
    const bridge = buildDelegateAlignBridge();
    assert.ok(bridge.includes(WORKER_CARD_PARAGRAPH), "the chat is told its workers get the plan");
    assert.ok(!bridge.includes("Give implementation workers the decided questions (align get)."), "the old clause is superseded");
    assert.equal(buildDelegateAlignBridge(true).split(WORKER_CARD_PARAGRAPH).length - 1, 1, "with Visuals too, once");
    const align = composePrompt(ALIGN_ONLY, [], null, ["align"], undefined, [])!;
    assert.equal(align.split(WORKER_CARD_PARAGRAPH).length - 1, 1, "the align-only chat is told once");
    const delegate = composePrompt(DELEGATE, DEFAULT_ROUTES, null, ["align"], undefined, [])!;
    assert.equal(delegate.split(WORKER_CARD_PARAGRAPH).length - 1, 1, "Delegate + align: once, in the bridge");
    assert.ok(!delegate.includes("Give implementation workers the decided questions (align get)."));
  }
});
