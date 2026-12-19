/**
 * Receiver contract for pi-config/extensions/topic-outline/summarizers/claude-cli.ts: the Claude Code
 * summary one-shot runs on the login accounts.claude-logins and accounts.claude-order pick for this
 * host (the first usable login in this device's order), handed to the child as CLAUDE_CONFIG_DIR. The
 * module reads the registry afresh at each call; the extension calls claudeCliEnv(process.env,
 * claudeCliLoginEnv()) when it spawns its child.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

const dir = mkdtempSync(join(tmpdir(), "sova-recv-outline-claude-cli-"));
const previous = { PI_CODING_AGENT_DIR: process.env.PI_CODING_AGENT_DIR, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, SOVA_DEVICE_ID: process.env.SOVA_DEVICE_ID };
process.env.PI_CODING_AGENT_DIR = dir;
process.env.CLAUDE_CONFIG_DIR = join(dir, "claude");
process.env.SOVA_DEVICE_ID = "local";
const accounts = await import("../../pi-config/extensions/claude-code/accounts.ts");
const { claudeCliEnv, claudeCliLoginEnv } = await import("../../pi-config/extensions/topic-outline/summarizers/claude-cli.ts");
const { DEFAULT_LOGIN_ID, loginDir, writeAccounts } = accounts;
after(() => {
  for (const [name, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(dir, { recursive: true, force: true });
});

const A = "l-0000000a";
const B = "l-0000000b";
const C = "l-0000000c";
const login = (id: string, addedAt: number, over: Record<string, unknown> = {}) => ({ id, addedAt, enabled: true, device: "local", ...over });
const save = (logins: Record<string, unknown>[], order: string[]) =>
  writeAccounts(dir, { version: 1, logins: logins as never, devices: { local: { order } } });

test("accounts.claude-logins and accounts.claude-order: the summary child gets the chosen login's config dir, read afresh and merged into its env", () => {
  // Save A: A first in this device's order.
  save([login(A, 1), login(B, 2)], [A, DEFAULT_LOGIN_ID, B]);
  assert.deepEqual(claudeCliLoginEnv(), { CLAUDE_CONFIG_DIR: loginDir(dir, A) });
  const childEnv = claudeCliEnv(process.env, claudeCliLoginEnv());
  assert.equal(childEnv.CLAUDE_CONFIG_DIR, loginDir(dir, A), "the chosen login's directory is handed to the child");
  assert.equal(childEnv.CLAUDE_CODE_DISABLE_AUTO_MEMORY, "1", "the fixed one-shot env still wins");

  // Save B: B first; the same loaded module follows the second order with no reload.
  save([login(A, 1), login(B, 2)], [B, DEFAULT_LOGIN_ID, A]);
  assert.deepEqual(claudeCliLoginEnv(), { CLAUDE_CONFIG_DIR: loginDir(dir, B) });

  // Save C: the Use switch and device assignment: A off, C on another device, B on -> B.
  save([login(A, 1, { enabled: false }), login(B, 2), login(C, 3, { device: "other-device" })], [A, B, C, DEFAULT_LOGIN_ID]);
  assert.deepEqual(claudeCliLoginEnv(), { CLAUDE_CONFIG_DIR: loginDir(dir, B) });

  // Save D: C moves to this device and B is turned off -> C.
  save([login(A, 1, { enabled: false }), login(B, 2, { enabled: false }), login(C, 3)], [A, B, C, DEFAULT_LOGIN_ID]);
  assert.deepEqual(claudeCliLoginEnv(), { CLAUDE_CONFIG_DIR: loginDir(dir, C) });

  // Save E: every added login off -> Claude Code's own login, no CLAUDE_CONFIG_DIR handed over.
  save([login(A, 1, { enabled: false }), login(B, 2, { enabled: false }), login(C, 3, { enabled: false })], [A, B, C, DEFAULT_LOGIN_ID]);
  assert.deepEqual(claudeCliLoginEnv(), {});
});
