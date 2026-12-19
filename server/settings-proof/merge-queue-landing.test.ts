// Run: pnpm test -- server/settings-proof/merge-queue-landing.test.ts
// Settings → Merge Queue, third part of the proof: merge-queue.delete-branches, merge-queue.scan, the save action and
// one real landing doing what the queue planned from the project file (one commit, secrets only, pushed).
// Time (R6): the proof's own target commit, setup chat and one real landing plus the app/queue setup once; under the
// 5 s ceiling.
import "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { after, test } from "node:test";

// A chat this file starts (the project's setup chat) gets no answer from outside the process.
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

const { mergeQueueWorld, stopMergeQueueWorld, realLanding } = await import("./bindings/merge-queue.test.helper");
after(stopMergeQueueWorld);
await (await import("./screen-proof.test.helper")).proveScreen("merge-queue", undefined, mergeQueueWorld, {
  only: ["merge-queue.delete-branches", "merge-queue.scan", "merge-queue.save-project"],
});

test("a landing's run does what the queue planned from the project file: one commit, secrets only, pushed", async () => {
  assert.deepEqual(await realLanding(), { state: "landed", oneCommit: true, scan: "secrets only", pushed: true });
});
