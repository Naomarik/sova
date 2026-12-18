// Run: pnpm test -- server/settings-proof/merge-queue.test.ts
// Settings → Merge Queue, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/merge-queue.test.helper.ts): one served Git
// project whose queue is the server's own, each value saved through its control's route, then a branch Landed and what
// its landing did, or the queue's own chats started.
import "../testing/scratch-agent-dir";
import { after } from "node:test";

const { mergeQueueWorld, stopMergeQueueWorld } = await import("./bindings/merge-queue.test.helper");
// Before the screen's own `after` drops the scratch dir.
after(stopMergeQueueWorld);
await (await import("./screen-proof.test.helper")).proveScreen("merge-queue", undefined, mergeQueueWorld);
