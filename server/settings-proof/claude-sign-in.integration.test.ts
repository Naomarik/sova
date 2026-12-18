// Run: pnpm test:int server/settings-proof/claude-sign-in.integration.test.ts
// Settings → Accounts' Add Login and Sign In Again (and Remove Login of a login signed in, which signs it out), pressed as their panels press them (POST /api/claude/accounts/flow,
// then the code the sign-in page shows, POST …/flow/code), on the real app in this process. Each sign-in runs `claude
// auth login`, a program, so it is proven here, in the integration tier, where `claude` is the runner's stand-in
// (scripts/fake-claude.mjs, first on PATH): it prints a sign-in URL and takes a code `ok-<name>#<state>` as a sign-in
// to `<name>@example.com`, writing its credentials and account into the directory Sova runs it in. Nothing reaches
// Anthropic. The bindings (bindings/accounts.test.helper.ts) name this file for these places, and
// settings-proof/bindings.test.ts checks it holds each proveOneEffect call.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ActionBinding } from "./engine.test.helper";

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
// Claude Code's own login: a directory of the test's, never signed in, so no sign-in reaches the user's.
process.env.CLAUDE_CONFIG_DIR = join(scratchAgentDir, "own-claude");
mkdirSync(process.env.CLAUDE_CONFIG_DIR, { recursive: true });
mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });
// Each login the stand-in signs out is named here (scripts/fake-claude.mjs).
process.env.FAKE_CLAUDE_LOGOUTS = join(scratchAgentDir, "claude-logouts.txt");

await import("../testing/in-process-chats"); // chats open in this process (the server hosts none)
const { SETTINGS } = await import("../../shared/settings");
const { proveOneEffect } = await import("./engine.test.helper");
const { ACCOUNTS_BINDINGS, ADD_LOGIN_PLACES, REMOVE_LAST_PLACES, REMOVE_SIGNED_IN_PLACE, SIGN_IN_AGAIN_PLACE } = await import("./bindings/accounts.test.helper");
const { proofEnv } = await import("./harness.test.helper");
const { disposeAllChats } = await import("../chat-manager");
const env = await proofEnv(scratchAgentDir);
after(async () => {
  await disposeAllChats();
  dropScratchAgentDir();
});
const bound = (id: keyof typeof ACCOUNTS_BINDINGS) => ACCOUNTS_BINDINGS[id] as ActionBinding;

test("Sign In Again signs the login in again, here, to its account; a login no device has is refused", async () => {
  const fails = await proveOneEffect(SETTINGS["accounts.sign-in-again"], "accounts", "server/claude-accounts.ts", bound("accounts.sign-in-again"), SIGN_IN_AGAIN_PLACE, env);
  assert.deepEqual(fails, []);
});

test("Add Login lists the new login signed in; a second sign-in while one waits is refused", async () => {
  const fails = await proveOneEffect(SETTINGS["accounts.add-login"], "accounts", "server/claude-accounts.ts", bound("accounts.add-login"), ADD_LOGIN_PLACES.accounts, env);
  assert.deepEqual(fails, []);
});

test("Remove Login of a login signed in signs it out in its directory, then it is gone with the directory", async () => {
  const fails = await proveOneEffect(SETTINGS["accounts.remove-login"], "accounts", "server/claude-accounts.ts", bound("accounts.remove-login"), REMOVE_SIGNED_IN_PLACE, env);
  assert.deepEqual(fails, []);
});

// Connected means signed in (the user's decision): a sign-in here moves the Connect an account card and the built-in
// Claude profile, whatever the logins' Use switches; Remove Login of the last one signed in moves them back.
test("Add Login, with nobody signed in before, connects Claude at the card and the built-in profile, whatever its Use", async () => {
  assert.deepEqual(await proveOneEffect(SETTINGS["accounts.add-login"], "accounts", "server/account-setup.ts", bound("accounts.add-login"), ADD_LOGIN_PLACES.connected, env), []);
  assert.deepEqual(await proveOneEffect(SETTINGS["accounts.add-login"], "new-chats", "pi-config/extensions/subagents/builtin-profiles.ts", bound("accounts.add-login"), ADD_LOGIN_PLACES.profile, env), []);
});

test("Remove Login of the last login signed in leaves Claude unconnected at the card and the built-in profile, whatever its Use", async () => {
  assert.deepEqual(await proveOneEffect(SETTINGS["accounts.remove-login"], "accounts", "server/account-setup.ts", bound("accounts.remove-login"), REMOVE_LAST_PLACES.connected, env), []);
  assert.deepEqual(await proveOneEffect(SETTINGS["accounts.remove-login"], "new-chats", "pi-config/extensions/subagents/builtin-profiles.ts", bound("accounts.remove-login"), REMOVE_LAST_PLACES.profile, env), []);
});

// Last: the mesh stays on once it is.
test("Add Login with the mesh on puts the new login in the pool, held by this host", async () => {
  const fails = await proveOneEffect(SETTINGS["accounts.add-login"], "mesh", "server/claude-pool/agent.ts", bound("accounts.add-login"), ADD_LOGIN_PLACES.mesh, env);
  assert.deepEqual(fails, []);
});

// The mesh on (as the test above leaves it): the card counts a pooled login this device can borrow, and no longer once
// the last such login leaves the pool.
test("Remove Login of the last pooled login this device could borrow leaves Claude unconnected at the card", async () => {
  assert.deepEqual(await proveOneEffect(SETTINGS["accounts.remove-login"], "accounts", "server/account-setup.ts", bound("accounts.remove-login"), REMOVE_LAST_PLACES.pooled, env), []);
});
