// scripts/hermetic-agent-dir.mjs through its own suite (scripts/hermetic-agent-dir.test.mjs, plain
// node:test): the script runs for real against a throwaway HOME and agent dir.
import { test } from "node:test";
import { runNodeTests } from "./node-test-suite.test.helper.ts";

test("scripts/hermetic-agent-dir.test.mjs passes", { timeout: 300_000 }, () => {
  runNodeTests(["scripts/hermetic-agent-dir.test.mjs"]);
});
