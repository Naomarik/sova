// Run: pnpm test -- server/settings-proof/merge-queue.test.ts
// Settings → Merge Queue, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/merge-queue.test.helper.ts): one served Git
// project whose queue is the server's own, each value saved through its control's route, then what the queue plans
// from it, the Land press, the cleanup, or the queue's own chats started; and one real landing doing what was planned.
import "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { after, test } from "node:test";

// A chat this file starts (the project's setup chat) gets no answer from outside the process.
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
// Time (R6): over the 5 s ceiling under load; its cause is the proof's own work, not a cached read: eleven settings
// each saved three times through the screen's own form write onto a scratch Git target (plus each refused write),
// four real queue chats (review/merge thread model), one setup chat and one real landing, on the server's own queue.
// Fresh alone: 5.7 s at load 28 (desk 5), 7-12 s at load 22-52. The redundant push/pause/resume and unchanged switch
// per prepare were cut; the remaining commits and chats are what this screen's promises ask the proof to do.

const { mergeQueueWorld, stopMergeQueueWorld, realLanding } = await import("./bindings/merge-queue.test.helper");
// Before the screen's own `after` drops the scratch dir.
after(stopMergeQueueWorld);
await (await import("./screen-proof.test.helper")).proveScreen("merge-queue", undefined, mergeQueueWorld);

test("a landing's run does what the queue planned from the project file: one commit, secrets only, pushed", async () => {
  assert.deepEqual(await realLanding(), { state: "landed", oneCommit: true, scan: "secrets only", pushed: true });
});
