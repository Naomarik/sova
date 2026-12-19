// Run: pnpm test -- server/settings-proof/merge-queue-landing-run.test.ts
// Settings → Merge Queue's real landing (beside the generated proof files): a run doing what the queue planned from the
// project file: one commit, secrets only, pushed. The screen's proof files are generated from PARTS; this extra check
// needs the same world and runs on its own.
import "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { world } from "./worlds/merge-queue.test.helper";

process.env.PATH = (await import("../testing/path-without-claude")).pathWithoutClaude();
const { scratchAgentDir, dropScratchAgentDir } = await import("../testing/scratch-agent-dir");
mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });
await import("../testing/in-process-chats");
const { proofEnv } = await import("./harness.test.helper");
const { disposeAllChats } = await import("../chat-manager");
const { realLanding } = await import("./bindings/merge-queue.test.helper");
const env = await proofEnv(scratchAgentDir);
if (world) Object.assign(env.files, await world(env));
after(async () => {
  await disposeAllChats();
  dropScratchAgentDir();
});
test("a landing's run does what the queue planned from the project file: one commit, secrets only, pushed", async () => {
  assert.deepEqual(await realLanding(), { state: "landed", oneCommit: true, scan: "secrets only", pushed: true });
});
