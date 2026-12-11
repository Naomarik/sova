// Sova's own leak check (scripts/merge-checks/leak-scan.mjs) hears the project's scan setting as SOVA_LEAK_SCAN
// (server/merge-queue/scan-level.ts): a real process, so the integration tier.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { makeRepo } from "./testing/queue-kit";

const NAME = "zorblaxcorp";

test("Sova's own leak script: off reports itself skipped and reads nothing; secrets only needs no names file", () => {
  const repo = makeRepo();
  try {
    const base = repo.head();
    const n = repo.branch("feat/n", { "n.txt": `${NAME}\n` });
    const script = join(process.cwd(), "scripts/merge-checks/leak-scan.mjs");
    const out = join(repo.state, "out.json");
    const run = (level: string) => {
      try {
        execFileSync(process.execPath, [script, "--range", `${base}..${n.head}`, "--repo", repo.root], { env: { ...process.env, SOVA_LEAK_SCAN: level, SOVA_LEAK_NAMES: join(repo.state, "none.json"), SOVA_OUT: out }, stdio: "pipe" });
        return 0;
      } catch (e) {
        return (e as { status: number }).status;
      }
    };
    assert.equal(run("off"), 0);
    assert.match(JSON.parse(readFileSync(out, "utf8")).skipped, /turned off/);
    assert.equal(run("secrets-only"), 0, "no names file needed");
    assert.equal(run("names-and-secrets"), 2, "without the setting, a missing names file still fails closed");
  } finally {
    repo.done();
  }
});
