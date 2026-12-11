// Starting agy for real (the stand-in, scripts/fake-agy.mjs, which the runner puts first on PATH as `agy`): the
// program found is the stand-in, never the user's signed-in agy that mise's paths also hold; the environment the
// process actually gets has no key or sign-in mover; each copy runs in its own temp folder on disk, gone once it
// exits. The environment rule itself is launch.test.ts's.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { antigravityRoot, launchAgy } from "./launch";
import { fakeAgyEvents, until } from "./fake-agy.test.helper";

after(() => dropScratchAgentDir());

test("a launch runs the stand-in, hides keys from it, and gives it a temp folder of its own that goes when it exits", async () => {
  const record = join(scratchAgentDir, "agy-record.jsonl");
  const cwd = join(scratchAgentDir, "empty-cwd");
  mkdirSync(cwd, { recursive: true });
  const saved = { ...process.env };
  Object.assign(process.env, { FAKE_AGY_RECORD: record, GEMINI_API_KEY: "fake-gem-01", GOOGLE_API_KEY: "fake-goo-01", SSH_CONNECTION: "10.0.0.1 1 10.0.0.2 22", AGY_ACP_FORCE_FILE_STORAGE: "1" });
  try {
    const copies = [0, 1].map(() => launchAgy({ args: ["acp", "--gemini-dir", join(scratchAgentDir, "profile")], cwd, graceMs: 2_000 }));
    await until(() => fakeAgyEvents(record).filter((e) => e.kind === "start").length === 2, "both copies to start");
    const starts = fakeAgyEvents(record).filter((e) => e.kind === "start");
    const temps = starts.map((s) => s.tmpdir!);
    for (const s of starts) {
      assert.equal(s.cwd, cwd);
      for (const k of ["GEMINI_API_KEY", "GOOGLE_API_KEY", "SSH_CONNECTION", "AGY_ACP_FORCE_FILE_STORAGE"]) assert.ok(!s.envKeys!.includes(k), `${k} reached agy`);
      assert.ok(s.tmpdir!.startsWith(join(antigravityRoot(), "tmp") + "/"), `temp folder ${s.tmpdir}`);
      assert.ok(existsSync(s.tmpdir!));
    }
    assert.notEqual(temps[0], temps[1], "each copy has its own temp folder");
    await Promise.all(copies.map((c) => c.stop()));
    for (const t of temps) assert.equal(existsSync(t), false, `${t} left behind`);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});
