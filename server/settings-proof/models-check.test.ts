// Run: pnpm test -- server/settings-proof/models-check.test.ts
// Settings → Models' Check Now for Ollama Cloud, and Settings → Accounts' Test on the Ollama Cloud row, proven at their
// effect on the model list (al_1 a3; the bindings are settings-proof/bindings/models.test.helper.ts and
// bindings/accounts.test.helper.ts). Its own file for three reasons: this world's models.json lists Ollama Cloud (the
// model runtime reads it once, at its making); the round's check (server/harness/pi/model-sync.ts modelCheck) is a
// process singleton that reads whether checks may run once, when it is made, so it is made here with them on, and
// the switch is put back at once (nothing else in the process reads it on); and the process's fetch is the
// stand-in's, so nothing leaves the process. settings-proof/bindings.test.ts checks this file holds both calls.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { OLLAMA_AUTH, OLLAMA_MODELS, standInFetch } from "./bindings/models.test.helper";

writeFileSync(join(scratchAgentDir, "models.json"), JSON.stringify(OLLAMA_MODELS));
writeFileSync(join(scratchAgentDir, "auth.json"), JSON.stringify(OLLAMA_AUTH));
globalThis.fetch = standInFetch;

const { modelCheck } = await import("../harness/pi/model-sync");
{
  const was = process.env.SOVA_MODELS_FETCH;
  process.env.SOVA_MODELS_FETCH = "on";
  modelCheck();
  if (was === undefined) delete process.env.SOVA_MODELS_FETCH;
  else process.env.SOVA_MODELS_FETCH = was;
}

const { SETTINGS } = await import("../../shared/settings");
const { proveOneEffect } = await import("./engine.test.helper");
const { CHECK_NOW_LIST, CHECK_OLLAMA, pressOllamaTest, TEST_ROUND_LIST } = await import("./bindings/models.test.helper");
const { ACCOUNTS_BINDINGS } = await import("./bindings/accounts.test.helper");
const { proofEnv } = await import("./harness.test.helper");
const env = await proofEnv(scratchAgentDir);
after(() => dropScratchAgentDir());

test("Check Now checks Ollama Cloud's list now: a model the list names for the first time is offered, and a listed model's levels are the ones Ollama gives it now", async () => {
  const fails = await proveOneEffect(SETTINGS["models.check-ollama"], "models", "server/app.ts", CHECK_OLLAMA, CHECK_NOW_LIST, env);
  assert.deepEqual(fails, []);
});

test("Test on the Ollama Cloud row is that round: the model list follows it as it follows Check Now", async () => {
  const fails = await proveOneEffect(SETTINGS["accounts.test-key"], "models", "server/harness/pi/model-sync.ts", { ...ACCOUNTS_BINDINGS["accounts.test-key"], press: pressOllamaTest }, TEST_ROUND_LIST, env);
  assert.deepEqual(fails, []);
});
