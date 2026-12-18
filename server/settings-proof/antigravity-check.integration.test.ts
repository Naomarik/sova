// Run: pnpm test:int server/settings-proof/antigravity-check.integration.test.ts
// Settings → Accounts → Antigravity's Check Again, pressed as the tab presses it (POST
// /api/settings/accounts/antigravity/check), on the real app in this process. The press asks agy, a program, so it is
// proven here, in the integration tier, where `agy` is the runner's stand-in (scripts/fake-agy.mjs, first on PATH): it
// answers as installed, new enough and signed in, with four models. Nothing reaches Google. The binding
// (bindings/accounts.test.helper.ts) names this file for its place, and settings-proof/bindings.test.ts checks it holds
// the proveOneEffect call.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ActionBinding } from "./engine.test.helper";

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });

await import("../testing/in-process-chats"); // chats open in this process (the server hosts none)
const { SETTINGS } = await import("../../shared/settings");
const { proveOneEffect } = await import("./engine.test.helper");
const { ACCOUNTS_BINDINGS, ANTIGRAVITY_CHECK_PLACE } = await import("./bindings/accounts.test.helper");
const { proofEnv } = await import("./harness.test.helper");
const { disposeAllChats } = await import("../chat-manager");
const env = await proofEnv(scratchAgentDir);
after(async () => {
  await disposeAllChats();
  dropScratchAgentDir();
});

test("Check Again asks agy and brings Antigravity's models into the model menu", async () => {
  const fails = await proveOneEffect(SETTINGS["accounts.antigravity-check"], "models", "server/antigravity/status.ts", ACCOUNTS_BINDINGS["accounts.antigravity-check"] as ActionBinding, ANTIGRAVITY_CHECK_PLACE, env);
  assert.deepEqual(fails, []);
});
