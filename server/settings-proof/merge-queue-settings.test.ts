// Run: pnpm test -- server/settings-proof/merge-queue-settings.test.ts
// Settings → Merge Queue, second part of the proof (settings-proof/merge-queue.test.ts proves the switch and the two
// model rows; settings-proof/merge-queue-landing.test.ts proves the rest): merge-queue.land-here, squash, push,
// scan-here, reuse and review, each saved through the screen's own write and followed where the queue reads it.
// Time (R6): the proof's own target commits plus the app/queue setup once; under the 5 s ceiling.
import "../testing/scratch-agent-dir";
import { after } from "node:test";

globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

const { mergeQueueWorld, stopMergeQueueWorld } = await import("./bindings/merge-queue.test.helper");
after(stopMergeQueueWorld);
await (await import("./screen-proof.test.helper")).proveScreen("merge-queue", undefined, mergeQueueWorld, {
  only: ["merge-queue.land-here", "merge-queue.squash", "merge-queue.push", "merge-queue.scan-here", "merge-queue.reuse", "merge-queue.review"],
});
