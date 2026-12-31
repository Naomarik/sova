import assert from "node:assert/strict";
import { rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { implementationDigest } from "./spec-review";
import { scratchRoot } from "./test-scratch";

test("no review of paths outside the tree, including symlinked parents and absent descendants", async () => {
  const root = scratchRoot("review-links-");
  symlinkSync("..", join(root, "link"));
  for (const path of ["/x", "../x", "x/../x", "link", "link/missing", "x\\..\\x"]) {
    await assert.rejects(implementationDigest(root, [path]), /project-relative/);
  }
  rmSync(root, { recursive: true, force: true });
});
