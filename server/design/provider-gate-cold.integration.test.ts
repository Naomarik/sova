// A design waits for its provider's limit even in a process whose warm-up gated nothing (it failed, and only warned):
// its session loads the gate itself.
import { test } from "node:test";
import { ALL, PROVIDERS, setLimits, waitsForItsProvider } from "./provider-gate.test.helper";

for (const [limitKey, model] of PROVIDERS)
  test(`a design waits for ${limitKey}'s slot with no warm-up`, async () => {
    setLimits(ALL);
    await waitsForItsProvider(limitKey, await model());
  });
