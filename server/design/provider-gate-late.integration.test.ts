// A limit set while a design's session is open holds its next turn, though its process started with none.
import { before, test } from "node:test";
import { openDesign, PROVIDERS, setLimits, warm } from "./provider-gate.test.helper";

before(async () => {
  setLimits({});
  await warm();
});

for (const [limitKey, model] of PROVIDERS)
  test(`a design started while ${limitKey} had no limit waits from its next turn once one is set`, async () => {
    setLimits({});
    const design = await openDesign(await model());
    try {
      await design.free();
      setLimits({ [limitKey]: 1 });
      await design.turn(limitKey);
    } finally {
      await design.close();
    }
  });
