// Run: pnpm test -- src/lib/keep-same.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { keepSame } from "./keep-same";

const copy = <T>(x: T): T => structuredClone(x);

test("the same said again is the very same value; a change keeps every part that didn't change", () => {
  const was = { modes: [{ id: "a", tools: ["x"] }, { id: "b", tools: [] }], none: null, on: true };
  assert.equal(keepSame(was, copy(was)), was);
  const now = copy(was);
  now.modes[1]!.id = "c";
  const kept = keepSame(was, now);
  assert.deepEqual(kept, now);
  assert.equal(kept.modes[0], was.modes[0]);
  assert.equal(kept.modes[1]!.tools, was.modes[1]!.tools);
});

test("every difference is a difference", () => {
  const values = [null, undefined, 0, "", "0", false, [], {}, [null], [undefined], [[]], { a: undefined }, { b: undefined }, { a: null }, { a: 1 }, { a: 1, b: 1 }, [1], [1, 1], { 0: 1 }];
  for (const was of values)
    for (const now of values) {
      const kept = keepSame(was, now);
      assert.deepEqual(kept, now);
      assert.equal(kept, was === now ? was : now === kept ? now : kept);
      if (was !== now) assert.notEqual(kept, was && typeof was === "object" ? was : Symbol(), `${JSON.stringify(was)} → ${JSON.stringify(now)}`);
    }
});
