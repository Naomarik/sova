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
import assert from "node:assert/strict";
import { after, test } from "node:test";

// A chat this file starts (the review / merge-thread model chats) gets no answer from outside the process.
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

const { mergeQueueWorld, stopMergeQueueWorld, MERGE_QUEUE_PROOF_PARTS } = await import("./bindings/merge-queue.test.helper");
// Before the screen's own `after` drops the scratch dir.
after(stopMergeQueueWorld);
await (await import("./screen-proof.test.helper")).proveScreen("merge-queue", undefined, mergeQueueWorld, {
  only: [...MERGE_QUEUE_PROOF_PARTS["merge-queue"]],
});

test("the three proof parts cover every proven merge-queue setting and action exactly once (no gaps, no overlaps)", async () => {
  const [{ SETTINGS, isSetting, isAction }, { SERVER_BINDINGS }, { isPending, isActionBinding }] = await Promise.all([
    import("../../shared/settings"),
    import("./bindings.test.helper"),
    import("./engine.test.helper"),
  ]);
  const bindings = SERVER_BINDINGS as Record<string, { parts?: readonly string[] } | undefined>;
  const expected = Object.values(SETTINGS)
    .filter((d) => d.id.startsWith("merge-queue.") && (isSetting(d) || isAction(d)))
    .filter((d) => {
      const b = bindings[d.id];
      return b !== undefined && !isPending(b as never);
    })
    .map((d) => d.id)
    .sort();
  const all = Object.values(MERGE_QUEUE_PROOF_PARTS).flat() as string[];
  const duplicates = all.filter((id, i) => all.indexOf(id) !== i);
  assert.deepEqual(duplicates, [], "a setting listed in more than one proof part");
  assert.deepEqual([...all].sort(), expected, "the three proof parts' union is every proven merge-queue setting and action (no gaps)");
  // Every listed id is bound and proven (not pending): a stale id in a list would otherwise pass the union silently.
  const stale = all.filter((id) => !expected.includes(id));
  assert.deepEqual(stale, [], "a proof part lists a setting that is not proven (pending, undeclared or not merge-queue)");
});
