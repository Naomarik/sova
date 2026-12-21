// Run: pnpm test -- src/lib/models-view.test.ts
// Settings → Models' view rules (src/lib/models-view.ts): addition #16's account words on each provider group, in
// Accounts' today's words only (desk 6 S2): a key row's chip (Connected, Key refused, Not checked yet, Saved, not
// checked, No key), Claude Code's login standing (Ready, Off, Sign in again, Limited until …, Not signed in), the
// OpenAI sign-in word, and silence when Accounts' answer hasn't landed or couldn't be read.
// Time (R6): under 0.2 s fresh (plain TypeScript, no Solid, no DOM).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ClaudeAccountsInfo, ClaudeLoginRow, ProviderKeyRow, ProviderKeysInfo } from "../../shared/protocol";
import { clockTime } from "./format";
import { accountFor, accountWords } from "./models-view";

const NOW = 1_700_000_000_000;

const row = (provider: string, status: string): ProviderKeyRow => ({
  provider,
  name: provider,
  tab: "other",
  saved: status !== "none",
  source: status === "none" ? "none" : "saved",
  envSet: false,
  status: status as ProviderKeyRow["status"],
  checkable: true,
  providerEnabled: true,
});

const keys = (rows: ProviderKeyRow[], openaiSignIn = false): ProviderKeysInfo => ({
  rows,
  others: [],
  revealAllowed: false,
  meshSharesLogins: false,
  signIns: { claude: true, openai: openaiSignIn },
});

const login = (over: Partial<ClaudeLoginRow> = {}): ClaudeLoginRow => ({
  id: "default",
  identity: { email: "proof@example.com" },
  enabled: true,
  standing: { state: "ready" },
  signedIn: true,
  ...over,
});

const claude = (logins: ClaudeLoginRow[], over: Partial<ClaudeAccountsInfo> = {}): ClaudeAccountsInfo => ({
  device: { id: "local", label: "This device" },
  logins,
  elsewhere: [],
  flow: null,
  ...over,
});

test("S2 addition #16: a key row's account word is Accounts' chip word, in today's words only", () => {
  const info = keys([
    row("zai", "connected"),
    row("ollama-cloud", "refused"),
    row("fireworks", "unchecked"),
    row("openai-codex", "saved"),
    row("deepseek", "none"),
  ]);
  assert.equal(accountWords("zai", info, null), "Connected");
  assert.equal(accountWords("ollama-cloud", info, null), "Key refused");
  assert.equal(accountWords("fireworks", info, null), "Not checked yet");
  assert.equal(accountWords("openai-codex", info, null), "Saved, not checked");
  assert.equal(accountWords("deepseek", info, null), "No key");
  assert.equal(accountWords("unknown", info, null), undefined, "a provider Accounts doesn't list has no word");
  // The OpenAI sign-in word when there is no key row yet.
  assert.equal(accountWords("openai", keys([], true), null), "Signed in");
  assert.equal(accountWords("openai", keys([], false), null), undefined);
});

test("S2 addition #16: Claude Code's account word is its login standing, in today's words only", () => {
  assert.equal(accountWords("claude-code", null, claude([login()])), "Ready");
  assert.equal(accountWords("claude-code", null, claude([login({ enabled: false })])), "Off");
  assert.equal(accountWords("claude-code", null, claude([login({ standing: { state: "auth" } })])), "Sign in again");
  const until = NOW + 3_600_000;
  assert.equal(
    accountWords("claude-code", null, claude([login({ standing: { state: "limited", until } })])),
    `Limited until ${clockTime(until)}`,
  );
  assert.equal(accountWords("claude-code", null, claude([login({ signedIn: false })])), "Not signed in");
  assert.equal(accountWords("claude-code", null, claude([])), undefined, "no login: no word");
  // The default login is used when there is one; the first login otherwise.
  const both = claude([login({ id: "l-11111111", enabled: false }), login({ id: "default", enabled: true })]);
  assert.equal(accountWords("claude-code", null, both), "Ready");
});

test("S2 addition #16: account words are silent when Accounts' answer hasn't landed or its read failed", () => {
  assert.equal(accountFor("zai", null, null), undefined, "both reads not landed: no word");
  assert.equal(accountFor("claude-code", null, null), undefined);
  // One read landed, the other failed: only the landed one's providers have words.
  const info = keys([row("zai", "refused")]);
  assert.equal(accountFor("zai", info, null), "Key refused");
  assert.equal(accountFor("claude-code", info, null), undefined);
  assert.equal(accountFor("zai", null, claude([login()])), undefined);
  assert.equal(accountFor("claude-code", null, claude([login()])), "Ready");
});
