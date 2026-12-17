// Whether an account here can answer a chat (shared/account-setup.ts): the yes / no / unknown rule the overview's setup
// card reads, and which chats it keeps from sending. Every expectation is written by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setupOf, sendBlock, type AccountSetup } from "./account-setup";

const noClaude = { program: false, signedIn: false };

test("an account here: any one way of answering is yes; nothing read and nothing found is no; an unread part is unknown, never no", () => {
  // [what it says of the case, providers, claude, antigravity, connected]
  const cases: [string, readonly string[] | null, AccountSetup["claude"], boolean | null, AccountSetup["connected"]][] = [
    ["nothing at all", [], noClaude, false, "no"],
    ["a provider pi lists with a credential", ["openai-codex"], noClaude, false, "yes"],
    ["Claude Code's models, listed with or without an account", ["claude-code-cli"], noClaude, false, "no"],
    ["Antigravity's models, listed while its switch is on", ["antigravity-cli"], noClaude, false, "no"],
    ["both placeholders beside a real provider", ["claude-code-cli", "antigravity-cli", "ollama-cloud"], noClaude, false, "yes"],
    ["the provider list couldn't be read", null, noClaude, false, "unknown"],
    ["the list couldn't be read, but Claude is signed in", null, { program: true, signedIn: true }, false, "yes"],
    ["Claude's program with a login", ["claude-code-cli"], { program: true, signedIn: true }, false, "yes"],
    ["Claude's program, signed out", ["claude-code-cli"], { program: true, signedIn: false }, false, "no"],
    ["Claude's program, which didn't say", ["claude-code-cli"], { program: true, signedIn: null }, false, "unknown"],
    ["a Claude login with no program to run it", ["claude-code-cli"], { program: false, signedIn: true }, false, "no"],
    ["no program, and its sign-in unknown", [], { program: false, signedIn: null }, false, "no"],
    ["Antigravity signed in", ["antigravity-cli"], noClaude, true, "yes"],
    ["Antigravity hasn't said yet", ["antigravity-cli"], noClaude, null, "unknown"],
    ["Antigravity hasn't said, a key works", ["openai-codex"], noClaude, null, "yes"],
  ];
  for (const [what, providers, claude, antigravity, connected] of cases) {
    assert.deepEqual(setupOf(providers, claude, antigravity), { connected, claude }, what);
  }
  assert.equal(setupOf([], noClaude).connected, "no", "Antigravity left out counts as switched off");
});

test("Send is held only for want of an account: none here, or a Claude model with no Claude to run it", () => {
  const setup = (connected: AccountSetup["connected"], program: boolean, signedIn: boolean | null): AccountSetup => ({ connected, claude: { program, signedIn } });
  const claudeModel = "claude-code-cli/claude-sonnet-4-5";
  // [what it says of the case, setup, model, block]
  const cases: [string, AccountSetup | null, string | null | undefined, ReturnType<typeof sendBlock>][] = [
    ["the server hasn't answered yet", null, claudeModel, null],
    ["no account, whatever the model", setup("no", false, false), "openai-codex/gpt-5", "no-account"],
    ["no account, and no model yet", setup("no", false, false), null, "no-account"],
    ["no account, on Claude's model with its program", setup("no", true, false), claudeModel, "no-account"],
    ["an account, another provider's model", setup("yes", false, false), "openai-codex/gpt-5", null],
    ["an account, no model yet", setup("yes", false, false), undefined, null],
    ["a provider whose name only starts like Claude Code's", setup("yes", false, false), "claude-code-cli-old/x", null],
    ["Claude's model with no program", setup("yes", false, false), claudeModel, "claude-missing"],
    ["Claude's model with no program, nobody knows of an account", setup("unknown", false, null), claudeModel, "claude-missing"],
    ["Claude's model, its program signed out", setup("yes", true, false), claudeModel, "claude-signed-out"],
    ["Claude's model, its program didn't say", setup("unknown", true, null), claudeModel, null],
    ["Claude's model, signed in", setup("yes", true, true), claudeModel, null],
    ["nobody knows, another model", setup("unknown", false, false), "openai-codex/gpt-5", null],
  ];
  for (const [what, s, model, block] of cases) assert.equal(sendBlock(s, model), block, what);
});
