// Run: pnpm test -- server/settings-proof/merge-queue.test.ts
// Settings → Merge Queue, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/merge-queue.test.helper.ts): one served Git
// project whose queue is the server's own, each value saved through the screen's own write, then what the queue plans
// from it or the queue's own chats started.
// Split by cost into three files (every setting × context with two distinct values is proven across the parts):
// part 1 (this file) proves merge-queue.on, merge-queue.review-model, merge-queue.thread-model and the setup chat;
// merge-queue-settings.test.ts proves land-here, squash, push, scan-here, reuse and review;
// merge-queue-landing.test.ts proves delete-branches, scan, the save action and one real landing.
// Time (R6): each file pays the app/queue setup once; the tests are the proof's own work on the server's queue (real
// target commits, four real queue chats), split so each file is under the 5 s ceiling.
import "../testing/scratch-agent-dir";
import { after } from "node:test";

// A chat this file starts (the review / merge-thread model chats) gets no answer from outside the process.
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

const { mergeQueueWorld, stopMergeQueueWorld } = await import("./bindings/merge-queue.test.helper");
// Before the screen's own `after` drops the scratch dir.
after(stopMergeQueueWorld);
await (await import("./screen-proof.test.helper")).proveScreen("merge-queue", undefined, mergeQueueWorld, {
  only: ["merge-queue.on", "merge-queue.review-model", "merge-queue.thread-model", "merge-queue.setup-chat"],
});
