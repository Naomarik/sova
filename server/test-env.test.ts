// The test runner drops the chat process's own variables it was started with (scripts/test-env.mjs), so tests are
// hermetic whoever runs them, a chat included.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CHAT_ENV, dropChatEnv, inAgentsSlice, isTestSlice, testSliceName } from "../scripts/test-env.mjs";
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
  const live = { SOVA_CHAT_SLICE: "sova-chats.slice" };
  dropChatEnv(live);
  assert.deepEqual(live, {});
  // A run's nested slice (a runner inside sova.slice named it) is kept the same way, so a run inside a test reuses it.
  const nested = { SOVA_CHAT_SLICE: "sova-test_1_ab.slice" };
  dropChatEnv(nested);
  assert.deepEqual(nested, { SOVA_CHAT_SLICE: "sova-test_1_ab.slice" });
});

const CHAT_CG = "0::/user.slice/user-1000.slice/user@1000.service/sova.slice/sova-chats.slice/sova-chat-abc.service\n";

test("a runner inside sova.slice names its chat slice sova-test_… (nested there by systemd); any other keeps sova_test_… at the top", () => {
  assert.equal(testSliceName(CHAT_CG, 42, "a1b2c3"), "sova-test_42_a1b2c3.slice");
  // a merge queue check's scope and a job's are inside sova.slice too
  assert.equal(testSliceName("0::/user.slice/user-1000.slice/user@1000.service/sova.slice/sova-checks.slice/sova-check-x.scope", 7, "ff"), "sova-test_7_ff.slice");
  // a shell, the installed server's own unit, a cgroup namespace's root, no Linux
  for (const cg of ["0::/user.slice/user-1000.slice/user@1000.service/app.slice/app-foot.scope\n", "0::/user.slice/user-1000.slice/user@1000.service/app.slice/sova-runtime.service\n", "0::/\n", null])
    assert.equal(testSliceName(cg, 42, "a1b2c3"), "sova_test_42_a1b2c3.slice", String(cg));
  // only the part itself: a lookalike unit name is not sova.slice
  assert.equal(inAgentsSlice("0::/user.slice/user-1000.slice/user@1000.service/app.slice/my-sova.slice.scope"), false);
  assert.equal(inAgentsSlice("1:name=systemd:/sova.slice/x\n0::/app.slice/x"), false, "the unified line, never a v1 one");
});

test("isTestSlice: both names a run gives, never the live slices or another name", () => {
  for (const s of ["sova_test_42_a1b2c3.slice", "sova-test_42_a1b2c3.slice"]) assert.ok(isTestSlice(s), s);
  for (const s of ["sova-chats.slice", "sova.slice", "sova-test.slice", "sova-test_x.service", "sova-test_a-b.slice", "", undefined])
    assert.ok(!isTestSlice(s), String(s));
});
