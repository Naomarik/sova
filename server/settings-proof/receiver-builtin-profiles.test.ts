// R5 layer 2 receiver contract: the connected accounts as the built-in helper profiles read them in a
// chat's process. Receiver under test: `pi-config/extensions/subagents/builtin-profiles.ts`
// (`readConnectedAccounts`, `builtinDefaultFor`, `builtinsFor`, `pickableHelpers`).
// Settings covered:
// - `accounts.claude-logins` / `accounts.claude-order` (file claude-accounts.json plus the login's
//   credentials): the built-in Claude profile is offered and is the fallback while a Claude login is
//   signed in here, whatever its Use switch; signed out or removed, it isn't;
// - `accounts.api-keys` (file auth.json): the OpenAI sign-in / Ollama Cloud key give the built-in
//   OpenAI / DeepSeek profiles.
// The hand-off is the files the settings save; the observed outcome is the connected accounts and the
// profiles a new chat with no default is offered.
import { utimesSync, writeFileSync } from "node:fs";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";

const root = mkdtempSync(join(tmpdir(), "sova-receiver-builtin-"));
after(() => rmSync(root, { recursive: true, force: true }));

const { readConnectedAccounts, builtinsFor, builtinDefaultFor, shadowOf } = await import("../../pi-config/extensions/subagents/builtin-profiles.ts");

const LOGIN_A = "l-0000000a";
let n = 0;
let stamp = 1_700_000_000;
/** A scratch agent dir, a Claude Code home of its own (no host ~/.claude is read), and a device id. */
function fixture() {
  const dir = join(root, `case-${++n}`);
  const agentDir = join(dir, "agent");
  const claudeDir = join(dir, "claude");
  const home = join(dir, "home");
  mkdirSync(agentDir, { recursive: true });
  mkdirSync(claudeDir, { recursive: true });
  mkdirSync(home, { recursive: true });
  const env: NodeJS.ProcessEnv = { PI_CODING_AGENT_DIR: agentDir, CLAUDE_CONFIG_DIR: claudeDir, SOVA_DEVICE_ID: "local" };
  return { agentDir, claudeDir, home, env };
}
const writeStamped = (file: string, value: unknown) => {
  writeFileSync(file, JSON.stringify(value));
  utimesSync(file, stamp, stamp);
  stamp += 10;
};
const registry = (logins: unknown[], devices: Record<string, unknown> = {}) => ({ version: 1, logins, devices });
const login = (id: string, enabled: boolean, extra: Record<string, unknown> = {}) => ({ id, addedAt: 1, enabled, device: "local", identity: null, ...extra });
/** The login's own credentials file: a signed-in login as Claude Code leaves it. */
const signIn = (agentDir: string, id: string) => {
  const dir = join(agentDir, "claude-accounts", id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "token" } }));
};
const connected = (f: ReturnType<typeof fixture>) => readConnectedAccounts(f.agentDir, f.env, f.home);

test("accounts.claude-logins: a signed-in Claude login offers the built-in Claude profile whatever its Use switch; signed out or removed it does not", () => {
  const f = fixture();
  // No accounts at all: nothing connected, no built-in profile, no fallback.
  assert.deepEqual(connected(f), { claude: false, openai: false, ollamaCloud: false });
  assert.deepEqual(builtinsFor(connected(f)), []);
  assert.equal(builtinDefaultFor(connected(f)), null);

  // A login signed in with Use off: still connected ("whatever its Use") and the default fallback.
  writeStamped(join(f.agentDir, "claude-accounts.json"), registry([login(LOGIN_A, false, { label: "Work" })]));
  signIn(f.agentDir, LOGIN_A);
  const off = connected(f);
  assert.equal(off.claude, true, "a signed-in login counts even switched off");
  assert.deepEqual(builtinsFor(off), ["claude"]);
  assert.equal(builtinDefaultFor(off), "claude", "the built-in Claude profile is what a new chat with no default falls back to");
  assert.equal(shadowOf("claude", [{ id: "mine", name: "My setup" }]), undefined, "a profile named otherwise does not take Claude's place");

  // Use on: still connected.
  writeStamped(join(f.agentDir, "claude-accounts.json"), registry([login(LOGIN_A, true, { label: "Work" })]));
  assert.equal(connected(f).claude, true);

  // The login's sign-in removed (no credentials file): no longer connected, no built-in profile.
  rmSync(join(f.agentDir, "claude-accounts", LOGIN_A), { recursive: true, force: true });
  const gone = connected(f);
  assert.equal(gone.claude, false, "a login without a sign-in does not count");
  assert.deepEqual(builtinsFor(gone), []);
  assert.equal(builtinDefaultFor(gone), null);

  // Signed in again and then the login removed from the registry: it no longer counts.
  signIn(f.agentDir, LOGIN_A);
  assert.equal(connected(f).claude, true);
  writeStamped(join(f.agentDir, "claude-accounts.json"), registry([]));
  assert.equal(connected(f).claude, false, "a login removed from the registry no longer counts");
});

test("Claude Code's own login counts while signed in, whatever this device's Use switch says (the switch chooses which login runs, not whether Claude is connected)", () => {
  const f = fixture();
  // Claude Code's own login, signed in: connected by default.
  writeStamped(join(f.claudeDir, ".credentials.json"), { claudeAiOauth: { accessToken: "default-token" } });
  assert.equal(connected(f).claude, true, "Claude Code's own login counts");
  // This device's switch turns its Use off (defaultEnabled: false): the built-in Claude profile stays offered.
  writeStamped(join(f.agentDir, "claude-accounts.json"), registry([], { local: { order: ["default"], defaultEnabled: false } }));
  assert.equal(connected(f).claude, true, "a signed-in login counts whatever its Use");
  // Signed out (credentials removed): no longer connected.
  rmSync(join(f.claudeDir, ".credentials.json"));
  assert.equal(connected(f).claude, false, "signed out: not connected");
});

test("accounts.api-keys: auth.json's OpenAI sign-in and Ollama Cloud key offer their built-in profiles, and removing one takes it away", () => {
  const f = fixture();
  const authFile = join(f.agentDir, "auth.json");
  writeStamped(authFile, { "openai-codex": { access: "openai-token" }, "ollama-cloud": { key: "ollama-key" } });
  const both = connected(f);
  assert.equal(both.openai, true);
  assert.equal(both.ollamaCloud, true);
  assert.deepEqual(builtinsFor(both), ["openai", "deepseek"], "Claude absent: OpenAI then DeepSeek are the built-in profiles offered");
  assert.equal(builtinDefaultFor(both), "openai", "the connected accounts' first built-in is the fallback");

  // One key removed (hand edit): only the other built-in remains.
  writeStamped(authFile, { "openai-codex": { access: "openai-token" } });
  const openaiOnly = connected(f);
  assert.equal(openaiOnly.ollamaCloud, false);
  assert.deepEqual(builtinsFor(openaiOnly), ["openai"]);

  // And with Claude signed in too, Claude is first and the fallback while both remain offered.
  writeStamped(join(f.agentDir, "claude-accounts.json"), registry([login(LOGIN_A, false)]));
  signIn(f.agentDir, LOGIN_A);
  const all = connected(f);
  assert.deepEqual(builtinsFor(all), ["claude", "openai"], "all three kinds in order, Claude first");
  assert.equal(builtinDefaultFor(all), "claude");
});
