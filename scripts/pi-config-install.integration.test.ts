// pi-config/install.sh's own suite (pi-config/install.test.mjs, plain node:test): each case in a
// sandboxed copy with a temp HOME and PI_AGENT_DIR; here it runs on the runner's throwaway home too.
import { test } from "node:test";
import { runNodeTests } from "./node-test-suite.test.helper.ts";

test("pi-config/install.test.mjs passes", { timeout: 300_000 }, () => {
  runNodeTests(["pi-config/install.test.mjs"]);
});
