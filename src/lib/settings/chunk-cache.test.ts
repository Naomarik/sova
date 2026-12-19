import assert from "node:assert/strict";
import { test } from "node:test";
import { chunkCache } from "./chunk-cache";

/** A loader that fails its first `fails` calls, then answers its call count. */
function flaky(fails: number) {
  let calls = 0;
  const loader = () => {
    calls += 1;
    return calls <= fails ? Promise.reject(new Error(`load ${calls} failed`)) : Promise.resolve(calls);
  };
  return { loader, calls: () => calls };
}

test("asks made while a chunk loads, and after, share one import", async () => {
  const a = flaky(0);
  const cache = chunkCache({ a: a.loader });
  const [x, y] = await Promise.all([cache.load("a"), cache.load("a")]);
  assert.equal(await cache.load("a"), 1);
  assert.deepEqual([x, y, a.calls()], [1, 1, 1]);
});

test("a failed load is forgotten: the failure reaches its ask, and the next ask imports again and recovers", async () => {
  const a = flaky(1);
  const cache = chunkCache({ a: a.loader });
  await assert.rejects(cache.load("a"), /load 1 failed/);
  assert.equal(await cache.load("a"), 2, "Try Again imports afresh rather than handing back the old failure");
  assert.equal(await cache.load("a"), 2, "and the chunk it got is kept");
  assert.equal(a.calls(), 2);
});

test("a loader that throws before returning a promise fails its ask the same way", async () => {
  let calls = 0;
  const cache = chunkCache({
    a: () => {
      calls += 1;
      if (calls === 1) throw new Error("no chunk");
      return Promise.resolve("ok");
    },
  });
  await assert.rejects(cache.load("a"), /no chunk/);
  assert.equal(await cache.load("a"), "ok");
});

test("a preload starts the one import the screen's ask then shares, and its failure is silent and forgotten", async () => {
  const a = flaky(1);
  const cache = chunkCache({ a: a.loader, b: flaky(0).loader });
  cache.preload("a");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(a.calls(), 1, "the preload imported");
  assert.equal(await cache.load("a"), 2, "its failure isn't handed to the screen's ask: that ask imports again");
  cache.preload("a");
  assert.equal(await cache.load("a"), 2, "a preload of a loaded chunk imports nothing");
  assert.equal(a.calls(), 2);
});
