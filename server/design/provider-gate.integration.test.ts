// Every design session waits for its provider's At once limit: with the provider's one
// slot taken, its request waits in the queue under its session's id and reaches no provider; with the slot free it goes
// out and the turn ends, so it claimed one slot, not two, though the process's warm-up gated the provider already and
// the session loads the gate itself.
import { before, test } from "node:test";
import { ALL, PROVIDERS, setLimits, waitsForItsProvider, warm } from "./provider-gate.test.helper";

before(async () => {
  setLimits(ALL);
  await warm();
});

for (const [limitKey, model] of PROVIDERS)
  test(`a design waits for ${limitKey}'s slot, and takes one`, async () => {
    await waitsForItsProvider(limitKey, await model());
  });

test("a design on a Claude model Sova's list doesn't hold, which registers the provider again, waits too", async () => {
  await waitsForItsProvider("claude-code", "claude-code-cli/claude-nova-1-2");
});
