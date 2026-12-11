// The test runner drops the chat process's own variables it was started with (scripts/test-env.mjs), so tests are
// hermetic whoever runs them, a chat included.
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { agentCpuFile, agentCpuLimitOn, CHAT_ENV, dropChatEnv, inAgentsSlice, isTestSlice, testSliceName } from "../scripts/test-env.mjs";
import { CHAT_PROCESS_ENV } from "./chat-runtime/supervisor";

test("every variable a chat process is started with is one the runner drops", () => {
  for (const k of CHAT_PROCESS_ENV) assert.ok(CHAT_ENV.includes(k), k);
});

test("dropChatEnv removes a chat's variables, any SOVA_CHAT_*, and keeps the runner's own slice and code pin", () => {
  const env: Record<string, string> = {
    SOVA_CHAT_UNIT: "sova-chat-x.service",
    SOVA_CHAT_ID: "c1",
    SOVA_CALLER_KEY: "k",
    PI_SESSION_ID: "s",
    SOVA_CHAT_SOMETHING_NEW: "x",
    SOVA_CHAT_SLICE: "sova_test_1_ab.slice",
    SOVA_CHAT_CODE: "live",
    PATH: "/bin",
    SOVA_PORT: "4810",
  };
  const gone = dropChatEnv(env);
  assert.deepEqual(gone.sort(), ["PI_SESSION_ID", "SOVA_CALLER_KEY", "SOVA_CHAT_ID", "SOVA_CHAT_SOMETHING_NEW", "SOVA_CHAT_UNIT"]);
  assert.deepEqual(env, { SOVA_CHAT_SLICE: "sova_test_1_ab.slice", SOVA_CHAT_CODE: "live", PATH: "/bin", SOVA_PORT: "4810" });
  // A chat's own slice is not a test run's: dropped.
  const live = { SOVA_CHAT_SLICE: "sova-agents-chats.slice" };
  dropChatEnv(live);
  assert.deepEqual(live, {});
  // A run's nested slice (a runner inside sova.slice named it, under the agents' parent) is kept the same way, so a
  // run inside a test reuses it.
  const nested = { SOVA_CHAT_SLICE: "sova-agents-test_1_ab.slice" };
  dropChatEnv(nested);
  assert.deepEqual(nested, { SOVA_CHAT_SLICE: "sova-agents-test_1_ab.slice" });
});

const CHAT_CG = "0::/user.slice/user-1000.slice/user@1000.service/sova.slice/sova-chats.slice/sova-chat-abc.service\n";

test("with the agents' CPU limit on, a runner inside sova.slice names its chat slice sova-agents-test_… (nested there by systemd, in the agents' parent); any other keeps sova_test_… at the top", () => {
  assert.equal(testSliceName(CHAT_CG, 42, "a1b2c3", true), "sova-agents-test_42_a1b2c3.slice");
  // a job's or a project service's is inside sova.slice too, under the agents' parent for its chats
  assert.equal(testSliceName("0::/user.slice/user-1000.slice/user@1000.service/sova.slice/sova-agents.slice/sova-jobs.slice/x.scope", 7, "ff", true), "sova-agents-test_7_ff.slice");
  // a merge queue check's scope: its run keeps the checks' slice (their weight, never held, swept with it)
  assert.equal(testSliceName("0::/user.slice/user-1000.slice/user@1000.service/sova.slice/sova-checks.slice/sova-check-x.scope", 7, "ff", true), "sova-checks-test_7_ff.slice");
  // a shell, the installed server's own unit, a cgroup namespace's root, no Linux
  for (const cg of ["0::/user.slice/user-1000.slice/user@1000.service/app.slice/app-foot.scope\n", "0::/user.slice/user-1000.slice/user@1000.service/app.slice/sova-runtime.service\n", "0::/\n", null])
    assert.equal(testSliceName(cg, 42, "a1b2c3", true), "sova_test_42_a1b2c3.slice", String(cg));
  // With the limit off, a runner inside sova.slice is placed as before the limit existed: at the top.
  assert.equal(testSliceName(CHAT_CG, 42, "a1b2c3", false), "sova_test_42_a1b2c3.slice");
  // only the part itself: a lookalike unit name is not sova.slice
  assert.equal(inAgentsSlice("0::/user.slice/user-1000.slice/user@1000.service/app.slice/my-sova.slice.scope"), false);
  assert.equal(inAgentsSlice("1:name=systemd:/sova.slice/x\n0::/app.slice/x"), false, "the unified line, never a v1 one");
});

test("agentCpuFile: the starting server's state root (SOVA_CHAT_STATE_ROOT), else the agent dir's sova/, as the server finds it", () => {
  assert.equal(agentCpuFile({ SOVA_CHAT_STATE_ROOT: "/s/root", PI_CODING_AGENT_DIR: "/a" }, "/h"), "/s/root/agent-cpu.json");
  assert.equal(agentCpuFile({ PI_CODING_AGENT_DIR: "/a" }, "/h"), "/a/sova/agent-cpu.json");
  assert.equal(agentCpuFile({ PI_CODING_AGENT_DIR: "~/x/agent" }, "/h"), "/h/x/agent/sova/agent-cpu.json");
  assert.equal(agentCpuFile({ PI_CODING_AGENT_DIR: "~" }, "/h"), "/h/sova/agent-cpu.json");
  assert.equal(agentCpuFile({}, "/h"), "/h/.pi/agent/sova/agent-cpu.json");
});

test("agentCpuLimitOn: on only for a whole maxCores of at least 1; a missing, unreadable or other file is off", () => {
  const dir = mkdtempSync(join(tmpdir(), "agent-cpu-"));
  const file = (name: string, text: string) => {
    const f = join(dir, name);
    writeFileSync(f, text);
    return f;
  };
  assert.equal(agentCpuLimitOn(file("on.json", '{"maxCores": 4}')), true, "on");
  assert.equal(agentCpuLimitOn(file("one.json", '{"maxCores": 1}')), true, "one core");
  assert.equal(agentCpuLimitOn(join(dir, "missing.json")), false, "missing");
  assert.equal(agentCpuLimitOn(file("off.json", '{"maxCores": null}')), false, "off");
  for (const [i, text] of ['{"maxCores": 0}', '{"maxCores": 2.5}', '{"maxCores": "4"}', "{}", "null", "x", ""].entries())
    assert.equal(agentCpuLimitOn(file(`bad${i}.json`, text)), false, text);
  // unreadable: a folder in its place, a file without read permission, any read error
  mkdirSync(join(dir, "folder.json"));
  assert.equal(agentCpuLimitOn(join(dir, "folder.json")), false, "a folder");
  const locked = file("locked.json", '{"maxCores": 4}');
  chmodSync(locked, 0o000);
  if (process.getuid?.() !== 0) assert.equal(agentCpuLimitOn(locked), false, "no read permission");
  assert.equal(
    agentCpuLimitOn("/any", () => {
      throw Object.assign(new Error("EACCES"), { code: "EACCES" });
    }),
    false,
  );
});

test("isTestSlice: both names a run gives, never the live slices or another name", () => {
  for (const s of ["sova_test_42_a1b2c3.slice", "sova-agents-test_42_a1b2c3.slice", "sova-checks-test_42_a1b2c3.slice"]) assert.ok(isTestSlice(s), s);
  for (const s of ["sova-chats.slice", "sova.slice", "sova-test.slice", "sova-test_x.service", "sova-test_a-b.slice", "", undefined])
    assert.ok(!isTestSlice(s), String(s));
});
