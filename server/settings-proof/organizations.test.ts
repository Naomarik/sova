// Run: pnpm test -- server/settings-proof/organizations.test.ts
// Settings → Organizations, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts): each value saved through the screen's own route, then a new
// hand-off session started, a writing link's photo and file limits asked, the Project Assistant's model
// resolved, all in this process on a scratch agent dir, compared exactly with the promise.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { pathWithoutClaude } from "../testing/path-without-claude";

process.env.PATH = pathWithoutClaude();
mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });
await import("../testing/in-process-chats");
const { SETTINGS, isSetting } = await import("../../shared/settings");
const { proveSetting, isPending } = await import("./engine.test.helper");
const { SERVER_BINDINGS } = await import("./bindings.test.helper");
const { proofEnv } = await import("./harness.test.helper");
const { disposeAllChats } = await import("../chat-manager");
const env = await proofEnv(scratchAgentDir);
after(async () => {
  await disposeAllChats();
  dropScratchAgentDir();
});

for (const decl of Object.values(SETTINGS)) {
  if (!decl.id.startsWith("organizations.") || !isSetting(decl)) continue;
  const b = (SERVER_BINDINGS as Record<string, unknown>)[decl.id] as Parameters<typeof isPending>[0];
  if (!b || isPending(b)) continue;
  test(`${decl.id} is followed everywhere it says`, async () => {
    assert.deepEqual(await proveSetting(decl, b, env), []);
  });
}
