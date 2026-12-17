// Run: pnpm test -- server/fireworks-stub.test.ts
// The stand-in Fireworks itself (server/fireworks-stub.test.helper.ts): the tests that use it prove nothing
// unless it sees a key that goes anywhere else.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createFireworksStub, US_HOST } from "./fireworks-stub.test.helper";

test("any other host is refused and recorded, saying whether a key went with it; so is a key to models.dev", async () => {
  const stub = createFireworksStub();
  const key = stub.account("a");
  for (const host of [`${US_HOST}.example.invalid`, "eu.example.invalid"]) await assert.rejects(stub.fetch(`https://${host}/x`, { headers: { "x-api-key": key } }));
  await assert.rejects(stub.fetch("https://example.invalid/y"));
  await stub.fetch("https://models.dev/api.json");
  assert.deepEqual(stub.strays.map((s) => s.carriesKey), [true, true, false]);
  await stub.fetch("https://models.dev/api.json", { headers: { Authorization: `Bearer ${key}` } });
  assert.equal(stub.strays.length, 4);
  assert.ok(!JSON.stringify([stub.requests, stub.strays]).includes(key), "its own log holds no key");
});
