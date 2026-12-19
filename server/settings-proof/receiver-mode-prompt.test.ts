// R5 layer 2 receiver contract: the Delegate prompt a chat is built with (the code that runs in a chat's
// own process) acts on two Experimental switches through the hand-off each produces:
// - `experimental.team-briefing`: the file `team-briefing.json` (owner briefing.ts), read at each prompt
//   composition here; on, the chat is told its coordinator writes every team member's brief.
// - `experimental.plan-to-workers`: given the worker-card flag the mode engine hands it, `composePrompt` /
//   `buildDelegateAlignBridge` tell the chat its workers are handed the plan instead of being told to copy
//   the decided questions. The test reads the flag from `align-worker-card.json` itself and passes it in;
//   the engine's own read of the switch at each turn (server/modes/engine.ts) is proven by the worker
//   witness, experimental-teams.integration.test.ts (a worker's first request carries the plan).
// Receiver under test: `pi-config/extensions/mode/prompt.ts`.
import { utimesSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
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
  WORKER_PROMPTS,
  WORKER_PROMPTS_BRIEFED,
  WORKER_CARD_PARAGRAPH,
  buildDelegatePrompt,
  buildDelegateAlignBridge,
  composePrompt,
} = await import("../../pi-config/extensions/mode/prompt.ts");
const { writeTeamBriefing } = await import("../../pi-config/extensions/subagents/briefing.ts");
const { writeAlignWorkerCard, alignWorkerCardOn } = await import("../../pi-config/extensions/mode/align-worker-card.ts");

const DELEGATE = { mode: "delegate", strict: true, minorModes: ["align"] } as Parameters<typeof composePrompt>[0];
const ALIGN_ONLY = { mode: "normal", strict: false, minorModes: ["align"] } as Parameters<typeof composePrompt>[0];

test("team briefing off: the Delegate prompt says every worker's prompt is self-contained; on (both modes): the coordinator writes team briefs", () => {
  assert.equal(writeTeamBriefing(root, { on: false, mode: "all" }), null);
  const off = buildDelegatePrompt(DEFAULT_ROUTES);
  assert.ok(off.includes(WORKER_PROMPTS), "off: today's worker-prompts sentence");
  assert.ok(!off.includes(WORKER_PROMPTS_BRIEFED), "off: not the briefed variant");
  assert.ok(composePrompt(DELEGATE, DEFAULT_ROUTES)!.includes(WORKER_PROMPTS), "off: the composed Delegate prompt carries today's sentence");
  // No helper profile (routes empty) takes the other branch of buildDelegatePrompt: same switch, same outcome.
  assert.ok(composePrompt(DELEGATE, [])!.includes(WORKER_PROMPTS));
  assert.ok(!composePrompt(DELEGATE, [])!.includes(WORKER_PROMPTS_BRIEFED));

  for (const mode of ["all", "one"] as const) {
    assert.equal(writeTeamBriefing(root, { on: true, mode }), null);
    const on = buildDelegatePrompt(DEFAULT_ROUTES);
    assert.ok(on.includes(WORKER_PROMPTS_BRIEFED), `on/${mode}: the coordinator writes the briefs`);
    assert.ok(!on.includes(WORKER_PROMPTS), `on/${mode}: the self-contained sentence is replaced`);
    assert.ok(composePrompt(DELEGATE, DEFAULT_ROUTES)!.includes(WORKER_PROMPTS_BRIEFED), `on/${mode}: composed prompt follows the same held file`);
    assert.ok(composePrompt(DELEGATE, [])!.includes(WORKER_PROMPTS_BRIEFED), `on/${mode}: no-helper branch follows too`);
  }

  // Saved off again through the owner writer: the next composition reads the changed file anew.
  assert.equal(writeTeamBriefing(root, { on: false, mode: "all" }), null);
  utimesSync(join(root, "team-briefing.json"), 1_700_100_000, 1_700_100_000);
  assert.ok(buildDelegatePrompt(DEFAULT_ROUTES).includes(WORKER_PROMPTS), "the saved-off file is read at the next composition");
});

test("plan hand-off off: the align bridge tells the chat to give workers the decided questions; on: the workers are handed the plan instead", () => {
  const offBridge = buildDelegateAlignBridge(false, false);
  assert.ok(offBridge.includes("Give implementation workers the decided questions (align get)."), "off: the old clause");
  assert.ok(!offBridge.includes(WORKER_CARD_PARAGRAPH), "off: no worker-card paragraph");
  const onBridge = buildDelegateAlignBridge(false, true);
  assert.ok(onBridge.includes(WORKER_CARD_PARAGRAPH), "on: the chat is told its workers get the plan");
  assert.ok(!onBridge.includes("Give implementation workers the decided questions (align get)."), "on: the old clause is superseded");

  // The flag the engine hands composePrompt (its read of align-worker-card.json at each turn is the worker witness's): on, the chat is told.
  assert.equal(writeAlignWorkerCard(root, false), null);
  const off = composePrompt(ALIGN_ONLY, [], null, ["align"], undefined, [], alignWorkerCardOn(root) && true);
  assert.ok(!off!.includes(WORKER_CARD_PARAGRAPH), "switch off: no plan paragraph in an align chat");
  assert.equal(writeAlignWorkerCard(root, true), null);
  const on = composePrompt(ALIGN_ONLY, [], null, ["align"], undefined, [], alignWorkerCardOn(root) && true);
  assert.ok(on!.includes(WORKER_CARD_PARAGRAPH), "switch on: the align-only chat is told its workers are handed the plan");
  // Delegate + align: the bridge carries the paragraph once, never twice.
  const delegateOn = composePrompt(DELEGATE, DEFAULT_ROUTES, null, ["align"], undefined, [], alignWorkerCardOn(root));
  assert.equal(delegateOn!.split(WORKER_CARD_PARAGRAPH).length - 1, 1, "once, in the bridge");
  writeAlignWorkerCard(root, false);
  const delegateOff = composePrompt(DELEGATE, DEFAULT_ROUTES, null, ["align"], undefined, [], alignWorkerCardOn(root));
  assert.ok(!delegateOff!.includes(WORKER_CARD_PARAGRAPH), "off again: the old clause returns");
  assert.ok(delegateOff!.includes("Give implementation workers the decided questions (align get)."));
});
