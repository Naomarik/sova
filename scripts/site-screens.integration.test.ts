// The site's screens tooling (site/scripts/screens), through its own node:test files: the deploy's
// video check and the story check's messages.
import { test } from "node:test";
import { runNodeTests } from "./node-test-suite.test.helper.ts";

test("site/scripts/screens/add-video.test.mjs passes", { timeout: 120_000 }, () => {
  runNodeTests(["site/scripts/screens/add-video.test.mjs"]);
});

test("site/scripts/screens/story-check.test.mjs passes", { timeout: 120_000 }, () => {
  runNodeTests(["site/scripts/screens/story-check.test.mjs"]);
});
