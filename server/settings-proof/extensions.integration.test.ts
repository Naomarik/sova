// Run: pnpm test:int -- server/settings-proof/extensions.integration.test.ts
// Settings → Extensions' Start and Restart Program, proven at the extension's program, and the installed list's place
// at the Overseer (al_1 a3; the bindings are settings-proof/bindings/extensions-program.test.helper.ts). Its own file, in
// the integration tier: each press runs the program, a process of its own (the detached driver, as on a computer with no
// service manager), which the unit tier never starts; and an extension offers the Overseer a command only with a program
// to answer it. settings-proof/bindings.test.ts checks this file holds the proveOneEffect and proveOnePlace calls.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { after, test } from "node:test";

process.env.SOVA_PROJECT_NO_SYSTEMD = "1";
// A named list skips the approval check a start makes: the list is the state root's own, as on a computer.
delete process.env.SOVA_EXTENSIONS_FILE;

const { SETTINGS } = await import("../../shared/settings");
const { proveAction, proveOneEffect, proveOnePlace } = await import("./engine.test.helper");
const { LINK_TRUST, LINK_TRUST_PLACE, OVERSEER_INSTALLED, OVERSEER_PLACE, PROGRAM, PROGRAM_ID, PROGRAM_PLACE, RESTART_STEP } = await import("./bindings/extensions-program.test.helper");
const { proofEnv } = await import("./harness.test.helper");
const env = await proofEnv(scratchAgentDir);
after(async () => {
  await (await import("../extension-program")).stopProgram(PROGRAM_ID).catch(() => {});
  dropScratchAgentDir();
});

test("Start runs a stopped program, and its row says Running; it is refused while the extension is off, or its code changed since you approved it", { timeout: 120_000 }, async () => {
  const fails = await proveOneEffect(SETTINGS["extensions.program"], "extensions", "server/extension-loader.ts", PROGRAM, PROGRAM_PLACE, env);
  assert.deepEqual(fails, []);
});

test("Restart Program runs a new process of a running program", { timeout: 120_000 }, async () => {
  const fails = await proveAction(SETTINGS["extensions.program"], { ...PROGRAM, places: { extensions: PROGRAM_PLACE }, parts: { restart: RESTART_STEP } }, env);
  assert.deepEqual(fails, []);
});

test("the extension commands the Overseer may call follow the list: a new conversation's prompt and its About panel name the command while the extension is on, and a conversation already open is told at its next run", { timeout: 120_000 }, async () => {
  const fails = await proveOnePlace(SETTINGS["extensions.installed"], "overseer", "server/overseer.ts", OVERSEER_INSTALLED, OVERSEER_PLACE, env);
  assert.deepEqual(fails, []);
});

test("Let it link computers without asking: a pair its program proposes is applied at once while it's on, and waits for your answer while it's off", { timeout: 120_000 }, async () => {
  const fails = await proveOnePlace(SETTINGS["extensions.link-trust"], "mesh", "server/mesh/index.ts", LINK_TRUST, LINK_TRUST_PLACE, env);
  assert.deepEqual(fails, []);
});
