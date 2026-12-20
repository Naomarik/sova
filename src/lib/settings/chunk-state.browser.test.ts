// Run: pnpm test -- src/lib/settings/chunk-state.browser.test.ts (Solid's reactive build).
// A screen whose chunk fails to load says so and offers Try Again; Try Again imports afresh and the screen recovers.
// The panel (SettingsDialog's ScreenPanel) draws these states: loading under the heading, the failure's banner with
// Try Again, the screen once ready.
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");
const { chunkCache } = await import("./chunk-cache");
const { chunkState } = await import("./chunk-state");

const settle = () => new Promise((r) => setTimeout(r, 0));

test("a failed chunk is shown as failed; Try Again imports afresh and the screen gets its chunk", async () => {
  let calls = 0;
  const cache = chunkCache({ general: () => (++calls === 1 ? Promise.reject(new Error("offline")) : Promise.resolve("General's panel")) });
  const { state, retry } = chunkState(() => cache.load("general"));
  assert.deepEqual(state(), { kind: "loading" }, "the heading shows at once, with the loading line");
  await settle();
  assert.deepEqual(state(), { kind: "failed" });
  retry();
  assert.deepEqual(state(), { kind: "loading" });
  await settle();
  assert.deepEqual(state(), { kind: "ready", value: "General's panel" });
  assert.equal(calls, 2);
});

test("only the newest ask counts: a slow failure answered after a later success doesn't overwrite it", async () => {
  let failFirst!: (e: Error) => void;
  let calls = 0;
  const { state, retry } = chunkState(() => (++calls === 1 ? new Promise<string>((_, reject) => (failFirst = reject)) : Promise.resolve("ok")));
  retry();
  await settle();
  assert.deepEqual(state(), { kind: "ready", value: "ok" });
  failFirst(new Error("late"));
  await settle();
  assert.deepEqual(state(), { kind: "ready", value: "ok" });
});
