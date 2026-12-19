// Run: pnpm test -- server/settings-proof/registry-totals.test.ts
// The settings registries' totals, frozen for the shared-file split: the same counts before and after the
// one-file registries move into one file per screen or store. No entry is added or lost by moving files.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SCREENS, placesOf, settingsList } from "../../shared/settings";
import { readRegistry, registryFiles } from "./registry.test.helper";

const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as T;

for (const name of ["pending", "none", "restart"] as const)
  test(`settings-proof/${name} has one file per screen`, () => {
    assert.deepEqual(registryFiles(name), [...SCREENS].sort().map((s) => `${s}.json`));
  });

test("the settings registries hold today's totals", () => {
  const pairs = settingsList().reduce((n, d) => n + placesOf(d).length, 0);
  assert.equal(pairs, 444, "declaration × place pairs");
  assert.equal(readRegistry("pending", "pending").length, 123, "pending places");
  assert.equal(readRegistry("none", "none").length, 123, "reviewed {none} places");
  assert.equal(readRegistry("restart", "restart").length, 3, "reviewed restart places");
  const parity = read<{ items: Record<string, unknown> }>("../../shared/settings/parity.json");
  assert.equal(Object.keys(parity.items).length, 1257, "parity inventory items");
});
