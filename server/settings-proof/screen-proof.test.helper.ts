/**
 * One screen's proof as a test file runs it: every setting and button of the screen with a binding, proven in
 * every place it names (engine.test.helper.ts), in this process on the scratch agent dir the test file made
 * first (server/testing/scratch-agent-dir.ts). Test code only.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Screen } from "../../shared/settings";
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import { pathWithoutClaude } from "../testing/path-without-claude";

export async function proveScreen(screen: Screen): Promise<void> {
  // A claude-code pick's checks would run the runner's stand-in `claude`; with none on PATH they answer
  // without a spawn (the unit tier starts no program).
  process.env.PATH = pathWithoutClaude();
  mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });
  await import("../testing/in-process-chats");
  const { SETTINGS, isSetting, isAction } = await import("../../shared/settings");
  const { proveSetting, proveAction, isPending, isActionBinding } = await import("./engine.test.helper");
  const { SERVER_BINDINGS } = await import("./bindings.test.helper");
  const { proofEnv } = await import("./harness.test.helper");
  const { disposeAllChats } = await import("../chat-manager");
  const env = await proofEnv(scratchAgentDir);
  after(async () => {
    await disposeAllChats();
    dropScratchAgentDir();
  });
  for (const decl of Object.values(SETTINGS)) {
    if (!decl.id.startsWith(`${screen}.`)) continue;
    const b = (SERVER_BINDINGS as Record<string, Parameters<typeof isPending>[0]>)[decl.id];
    if (!b || isPending(b)) continue;
    if (isSetting(decl) && !isActionBinding(b))
      test(`${decl.id} is followed everywhere it says`, async () => {
        assert.deepEqual(await proveSetting(decl, b, env), []);
      });
    else if (isAction(decl) && isActionBinding(b))
      test(`${decl.id} does what it says where it says, and refuses what it must`, async () => {
        assert.deepEqual(await proveAction(decl, b, env), []);
      });
  }
}
