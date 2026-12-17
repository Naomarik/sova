// Run: pnpm test:int server/plain-node.integration.test.ts. The throwaway server loads in plain Node, which
// only strips types: scripts/sova-scenario.mjs imports it there, so nothing it reaches (the pi-config files behind the
// built-in profiles included) may use TypeScript that needs translating, such as a parameter property.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

test("hermetic-server.ts and what it imports load in plain Node", () => {
  const url = new URL("./testing/hermetic-server.ts", import.meta.url).href;
  const r = spawnSync("node", ["--input-type=module", "-e", `await import(${JSON.stringify(url)})`], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});
