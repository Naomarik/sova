// Run: pnpm test -- server/settings-proof/models-check.test.ts
// Settings → Models' Check Now for Ollama Cloud and for Fireworks, and Settings → Accounts' Test on the Ollama Cloud row, proven at their
// effect on the model list (al_1 a3; the bindings are settings-proof/bindings/models.test.helper.ts and
// bindings/accounts.test.helper.ts). Its own file for three reasons: this world's models.json lists Ollama Cloud (the
// model runtime reads it once, at its making); each check (server/harness/pi/model-sync.ts modelCheck, server/harness/pi/fireworks.ts
// fireworksCheck) is a process singleton that reads whether checks may run once, when it is made, so both are made here
// with them on, and the switch is put back at once (nothing else in the process reads it on); and the process's fetch is the
// stand-in's, so nothing leaves the process. settings-proof/bindings.test.ts checks this file holds each call.
// Time (R6): 2.1 s fresh alone at load 49-59 (under the 5 s ceiling); cause: the in-process app import (proofEnv) plus
// two stood-in check rounds over the model runtime.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { OLLAMA_MODELS, PROOF_AUTH, standInFetch } from "./bindings/models.test.helper";

writeFileSync(join(scratchAgentDir, "models.json"), JSON.stringify(OLLAMA_MODELS));
writeFileSync(join(scratchAgentDir, "auth.json"), JSON.stringify(PROOF_AUTH));
globalThis.fetch = standInFetch;

const { modelCheck } = await import("../harness/pi/model-sync");
const { fireworksCheck } = await import("../harness/pi/fireworks");
{
  const was = process.env.SOVA_MODELS_FETCH;
  process.env.SOVA_MODELS_FETCH = "on";
  modelCheck();
  fireworksCheck();
  if (was === undefined) delete process.env.SOVA_MODELS_FETCH;
  else process.env.SOVA_MODELS_FETCH = was;
}

const { SETTINGS } = await import("../../shared/settings");
const { proveOneEffect } = await import("./engine.test.helper");
const { CHECK_FIREWORKS, CHECK_NOW_LIST, CHECK_OLLAMA, FIREWORKS_LIST, pressOllamaTest, TEST_ROUND_LIST } = await import("./bindings/models.test.helper");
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

test("Fireworks' Check Now asks Fireworks now which models this key can use: the model menu offers exactly those", async () => {
  const fails = await proveOneEffect(SETTINGS["models.check-fireworks"], "models", "server/fireworks/routes.ts", CHECK_FIREWORKS, FIREWORKS_LIST, env);
  assert.deepEqual(fails, []);
});
