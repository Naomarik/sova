// ext-suites.mjs starts each extension suite on a throwaway home of its own, in the ENVIRONMENT the suite
// starts with: a probe suite (one node step, one bun step, whose os.homedir() reads HOME once, at start)
// records what it started with, in a scratch tree holding a copy of the check and a README Tests block.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { scratchRoot } from "../../server/test-scratch.ts";
import { CHAT_ENV } from "../test-env.mjs";

const HERE = import.meta.dirname;

test("each suite starts with a fresh HOME that isn't the caller's, under node and bun, and it is gone afterwards", { timeout: 120_000 }, () => {
  const root = scratchRoot("ext-suites-home-");
  mkdirSync(join(root, "scripts", "merge-checks"), { recursive: true });
  for (const f of ["ext-suites.mjs", "lib.mjs"]) copyFileSync(join(HERE, f), join(root, "scripts", "merge-checks", f));
  copyFileSync(join(HERE, "..", "test-env.mjs"), join(root, "scripts", "test-env.mjs"));
  const out = join(root, "seen");
  mkdirSync(out);
  for (const ext of ["one", "two"]) {
    mkdirSync(join(root, "pi-config", "extensions", ext), { recursive: true });
    writeFileSync(
      join(root, "pi-config", "extensions", ext, "probe.mjs"),
      `import { homedir } from "node:os"; import { writeFileSync } from "node:fs";
const rt = process.versions.bun ? "bun" : "node";
writeFileSync(${JSON.stringify(out)} + "/${ext}-" + rt + ".json", JSON.stringify({ HOME: process.env.HOME, homedir: homedir(), SOVA_TEST_HOME: process.env.SOVA_TEST_HOME, PI_CODING_AGENT_DIR: process.env.PI_CODING_AGENT_DIR ?? null, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR ?? null, chat: Object.keys(process.env).filter((k) => k.startsWith("SOVA_CHAT_") || ${JSON.stringify(CHAT_ENV)}.includes(k)) }));\n`,
    );
  }
  writeFileSync(
    join(root, "pi-config", "README.md"),
    "# x\n\n## Tests\n\n```sh\ncd extensions/one && node probe.mjs && bun probe.mjs\ncd extensions/two && node probe.mjs && bun probe.mjs\n```\n",
  );
  writeFileSync(join(root, "changed.txt"), "pi-config/extensions/one/x\npi-config/extensions/two/x\n");
  const callerHome = process.env.HOME;
  const r = spawnSync("node", [join(root, "scripts", "merge-checks", "ext-suites.mjs"), "--changed", join(root, "changed.txt"), "--base", "HEAD"], {
    cwd: root,
    encoding: "utf8",
    // Started from a chat (the merge thread is one): its own variables too.
    env: { ...process.env, ...Object.fromEntries(CHAT_ENV.map((k) => [k, "from-the-chat"])), SOVA_CHAT_OTHER: "x", PI_CODING_AGENT_DIR: join(String(callerHome), ".pi", "agent"), CLAUDE_CONFIG_DIR: join(String(callerHome), ".claude"), SOVA_MERGE_CHANGED: "" },
  });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  const seen = (name: string) => JSON.parse(readFileSync(join(out, `${name}.json`), "utf8"));
  const homes = new Set<string>();
  for (const ext of ["one", "two"]) {
    const node = seen(`${ext}-node`);
    const bun = seen(`${ext}-bun`);
    for (const s of [node, bun]) {
      assert.notEqual(s.HOME, callerHome, "never the caller's home");
      assert.notEqual(s.HOME, homedir());
      assert.equal(s.homedir, s.HOME, "os.homedir() is it from the start, Bun's included");
      assert.equal(s.HOME, join(s.SOVA_TEST_HOME, "home"), "hermetic-env.mjs keeps it rather than making another");
      assert.equal(s.PI_CODING_AGENT_DIR, null, "no agent dir of the caller's");
      assert.equal(s.CLAUDE_CONFIG_DIR, null, "no Claude directory of the caller's");
      // SOVA_CHAT_SLICE and SOVA_CHAT_CODE are this test runner's own, which dropChatEnv keeps (scripts/test-env.mjs).
      assert.deepEqual(s.chat.filter((k: string) => k !== "SOVA_CHAT_SLICE" && k !== "SOVA_CHAT_CODE"), [], "none of the chat's own variables");
    }
    assert.equal(node.HOME, bun.HOME, "one home for a suite's steps");
    homes.add(node.HOME);
    assert.ok(!existsSync(dirname(node.HOME)), `${ext}'s home is removed once its suite ends`);
  }
  assert.equal(homes.size, 2, "each suite its own");
});

test("hermetic-env.mjs drops every chat variable scripts/test-env.mjs names, and keeps what Sova's runner sets for its tests", { timeout: 60_000 }, () => {
  const hermetic = join(HERE, "..", "..", "pi-config", "extensions", "claude-code", "tests", "hermetic-env.mjs");
  const kept = { SOVA_CHAT_HOMES: "/r/chat-homes", SOVA_CHAT_CODE: "live", SOVA_CHAT_SLICE: "sova_test_x.slice" };
  const r = spawnSync("node", ["--import", hermetic, "-e", "console.log(JSON.stringify(process.env))"], {
    encoding: "utf8",
    env: { ...process.env, ...Object.fromEntries(CHAT_ENV.map((k) => [k, "from-the-chat"])), ...kept },
  });
  assert.equal(r.status, 0, r.stderr);
  const env = JSON.parse(r.stdout) as Record<string, string>;
  assert.ok(CHAT_ENV.length >= 20, `${CHAT_ENV.length} names`);
  assert.deepEqual(CHAT_ENV.filter((k) => k in env), [], "each name of the list is dropped (the two lists are one)");
  for (const [k, v] of Object.entries(kept)) assert.equal(env[k], v, `${k} is the runner's own: kept`);
});
