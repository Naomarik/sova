// A merge_queue feed frame is sent only when a project's view says something new (server/merge-queue/view-repeat.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MergeQueueView } from "../../shared/merge-queue";
import { ViewRepeats } from "./view-repeat";

const view = (project: string, over: Record<string, unknown> = {}) => ({ project, root: `/r/${project}`, checking: [], waiting: [], at: new Date().toISOString(), ...over }) as unknown as MergeQueueView;

test("a view equal to its project's last one but for `at` repeats; any other change, or another project's view, doesn't", () => {
  const r = new ViewRepeats();
  assert.equal(r.repeats(view("p")), false, "the first view of a project is sent");
  assert.equal(r.repeats(view("p", { at: "2030-01-01T00:00:00.000Z" })), true, "only its read time moved");
  assert.equal(r.repeats(view("q")), false, "another project's own first view");
  assert.equal(r.repeats(view("p", { waiting: [{ id: "mq_1" }] })), false, "a change is sent");
  assert.equal(r.repeats(view("p", { waiting: [{ id: "mq_1" }] })), true);
  assert.equal(r.repeats(view("p")), false, "back to the earlier view is a change from the last one sent");
});
