// R5 layer 2 receiver contract: the Claude login registry as every Claude spawn's resolver reads it
// (`pi-config/extensions/claude-code/accounts.ts` `ClaudeLogins`).
// Settings covered:
// - `accounts.claude-logins` (file claude-accounts.json `logins`): each login's Use switch and its
//   presence; the first ready, enabled login in this device's order is chosen, and its directory is
//   the `CLAUDE_CONFIG_DIR` the spawn is handed;
// - `accounts.claude-order` (claude-accounts.json `devices`): this device's order and Claude Code's
//   own login's Use switch (`defaultEnabled`).
// One held ClaudeLogins object is used across every save: the resolver re-reads the registry each time.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";

const root = mkdtempSync(join(tmpdir(), "sova-receiver-claude-accounts-"));
after(() => rmSync(root, { recursive: true, force: true }));

const { ClaudeLogins, writeAccounts, loginDir, DEFAULT_LOGIN_ID, loginEnabled } = await import("../../pi-config/extensions/claude-code/accounts.ts");

const A = "l-0000000a";
const B = "l-0000000b";
const C = "l-0000000c";

test("the login a spawn takes follows the registry's Use switch and this device's order, read again at each call", () => {
  const dir = join(root, "one");
  const agentDir = join(dir, "agent");
  const claudeDir = join(dir, "claude");
  mkdirSync(agentDir, { recursive: true });
  mkdirSync(claudeDir, { recursive: true });
  const env: NodeJS.ProcessEnv = { PI_CODING_AGENT_DIR: agentDir, CLAUDE_CONFIG_DIR: claudeDir, SOVA_DEVICE_ID: "local" };
  const logins = new ClaudeLogins({ agentDir, env, now: () => 1_000 });
  const reg = (entries: unknown[], order: string[], defaultEnabled?: boolean) =>
    writeAccounts(agentDir, {
      version: 1,
      logins: entries as never,
      devices: { local: { order: order as never, ...(defaultEnabled === undefined ? {} : { defaultEnabled }) } },
    });
  const login = (id: string, enabled: boolean, addedAt: number, label: string) => ({ id, addedAt, enabled, device: "local", identity: null, label });

  reg([login(A, true, 1, "A"), login(B, false, 2, "B")], [A, B, DEFAULT_LOGIN_ID]);
  assert.equal(logins.selectId(), A, "the first ready, enabled login in this device's order");
  let chosen = logins.select();
  assert.equal(chosen.id, A);
  assert.equal(chosen.label, "A");
  assert.equal(chosen.env.CLAUDE_CONFIG_DIR, loginDir(agentDir, A), "the spawn's CLAUDE_CONFIG_DIR is that login's directory");

  // The same held resolver after a save of the Use switch: A off, B on -> B is chosen.
  reg([login(A, false, 1, "A"), login(B, true, 2, "B")], [A, B, DEFAULT_LOGIN_ID]);
  assert.equal(logins.selectId(), B, "a login switched off is skipped at the next call");
  chosen = logins.select();
  assert.equal(chosen.id, B);
  assert.equal(chosen.env.CLAUDE_CONFIG_DIR, loginDir(agentDir, B));

  // Order changed while both are on (accounts.claude-order): C first now.
  reg([login(A, true, 1, "A"), login(B, true, 2, "B"), login(C, true, 3, "C")], [C, A, B, DEFAULT_LOGIN_ID]);
  assert.equal(logins.selectId(), C, "the device's order decides among ready logins");
  // Hand-edited order back to A first: the next call follows the file.
  writeFileSync(
    join(agentDir, "claude-accounts.json"),
    JSON.stringify({ version: 1, logins: [{ id: A, addedAt: 1, enabled: true, device: "local", identity: null, label: "A" }, { id: B, addedAt: 2, enabled: true, device: "local", identity: null, label: "B" }, { id: C, addedAt: 3, enabled: true, device: "local", identity: null, label: "C" }], devices: { local: { order: [A, B, C, DEFAULT_LOGIN_ID] } } }),
  );
  assert.equal(logins.selectId(), A, "an edited registry is read at the next spawn");

  // A running spawn's current login stays while it is usable; once switched off it moves to the next usable one.
  assert.equal(logins.selectId(A), A, "current login A is still usable: kept");
  reg([login(A, false, 1, "A"), login(B, true, 2, "B"), login(C, true, 3, "C")], [A, B, C, DEFAULT_LOGIN_ID]);
  assert.equal(logins.selectId(A), B, "current login switched off: the next usable login runs");
});

test("accounts.claude-order's own-login Use switch (defaultEnabled): a chat on Claude Code's own login moves only while the switch is off", () => {
  const dir = join(root, "two");
  const agentDir = join(dir, "agent");
  const claudeDir = join(dir, "claude");
  mkdirSync(agentDir, { recursive: true });
  mkdirSync(claudeDir, { recursive: true });
  const env: NodeJS.ProcessEnv = { PI_CODING_AGENT_DIR: agentDir, CLAUDE_CONFIG_DIR: claudeDir, SOVA_DEVICE_ID: "local" };
  const logins = new ClaudeLogins({ agentDir, env, now: () => 1_000 });
  const entry = { id: A, addedAt: 1, enabled: true, device: "local", identity: null };
  const setDefaultEnabled = (v: boolean) => {
    writeAccounts(agentDir, {
      version: 1,
      logins: [entry] as never,
      devices: { local: { order: [A, DEFAULT_LOGIN_ID] as never, defaultEnabled: v } },
    });
  };

  setDefaultEnabled(true);
  const accounts = logins.accounts();
  assert.equal(loginEnabled(accounts, "local", DEFAULT_LOGIN_ID), true, "on: Claude Code's own login is used");
  assert.equal(logins.selectId(DEFAULT_LOGIN_ID), DEFAULT_LOGIN_ID, "a chat already on it keeps it while usable");

  setDefaultEnabled(false);
  const off = logins.accounts();
  assert.equal(loginEnabled(off, "local", DEFAULT_LOGIN_ID), false, "off: Claude Code's own login is not used");
  assert.equal(logins.selectId(DEFAULT_LOGIN_ID), A, "a chat on it moves to the first usable added login");
  const pickable = logins.pickable(DEFAULT_LOGIN_ID);
  assert.ok("refused" in pickable && pickable.refused === "That Claude login is off in Settings → Accounts.", "and it can't be picked");
});
