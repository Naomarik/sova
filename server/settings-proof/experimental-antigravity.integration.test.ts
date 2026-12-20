// Run: pnpm test:int server/settings-proof/experimental-antigravity.integration.test.ts
// Settings → Experimental's Antigravity (Google), saved as the screen's Save Changes saves it (PUT /api/settings), on the
// real app in this process. Saving it on asks agy, a program, so its places are proven here, in the integration tier,
// where `agy` is the runner's stand-in (scripts/fake-agy.mjs, first on PATH): it answers as installed, new enough and
// signed in, with four models. Nothing reaches Google. The binding (bindings/experimental.test.helper.ts) names this file
// for both places, and settings-proof/bindings.test.ts checks it holds their proveOnePlace calls.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });

await import("../testing/in-process-chats"); // chats open in this process (the server hosts none)
const { SETTINGS } = await import("../../shared/settings");
const { proveOnePlace } = await import("./engine.test.helper");
const { EXPERIMENTAL_BINDINGS, ANTIGRAVITY_MODELS_PLACE, ANTIGRAVITY_REFRESH_PLACE, ANTIGRAVITY_ACCOUNTS_PLACE, agyWorld } = await import("./bindings/experimental.test.helper");
const { proofEnv } = await import("./harness.test.helper");
const { disposeAllChats } = await import("../chat-manager");
const env = await proofEnv(scratchAgentDir);
after(async () => {
  await disposeAllChats();
  dropScratchAgentDir();
});
/** The binding as bound, with agy asked once first, so its models are known before any save. */
const binding = { ...EXPERIMENTAL_BINDINGS["experimental.antigravity"], prepare: agyWorld };

test("Antigravity on lists agy's models in the model menu, at once; off drops them", async () => {
  assert.deepEqual(await proveOnePlace(SETTINGS["experimental.antigravity"], "models", "server/models.ts", binding, ANTIGRAVITY_MODELS_PLACE, env), []);
});

test("Antigravity on shows agy's answer on the Accounts tab, at once; off reads off", async () => {
  assert.deepEqual(await proveOnePlace(SETTINGS["experimental.antigravity"], "accounts", "server/antigravity/status.ts", binding, ANTIGRAVITY_ACCOUNTS_PLACE, env), []);
});

test("the pi provider's own model refresh follows the switch: on lists agy's models, off keeps only the model a chat recorded", async () => {
  assert.deepEqual(await proveOnePlace(SETTINGS["experimental.antigravity"], "models", "server/harness/pi/antigravity.ts", binding, ANTIGRAVITY_REFRESH_PLACE, env), []);
});
