// Run: pnpm test -- src/lib/settings-kit-143.test.ts
// Item 143: Merge Queue's six parts in shared/settings/merge-queue.ts with today's words and find: false on parts shown
// only in a passing state or as a variant; the find row of the local save verb (a label template filled from 142's
// values); the widened 127 rule wording stays strict; the find table is regenerated.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MERGE_QUEUE } from "../../shared/settings/merge-queue";
import type { ActionPartSpec } from "../../shared/settings/declare";
import type { Transport } from "../../shared/settings-kit";
import { createActionPart } from "./settings-kit/actions";
import { plainCells } from "./settings-kit/cells";
import { partLabelProblems } from "./settings-kit/r1.test.helper";
import { buildIndex } from "./settings/search";
import { PAGES } from "./settings/pages";

const noTransport: Transport = async () => Response.json({});
const saved = async () => ({ status: "saved" as const, notes: [] });
const part = (id: keyof typeof MERGE_QUEUE, key: string): ActionPartSpec => {
  const p = (MERGE_QUEUE[id] as { parts?: readonly ActionPartSpec[] }).parts?.find((x) => x.key === key);
  assert.ok(p, `${id} declares part ${key}`);
  return p;
};
const keys = (id: keyof typeof MERGE_QUEUE): string[] => ((MERGE_QUEUE[id] as { parts?: readonly ActionPartSpec[] }).parts ?? []).map((p) => p.key);

test("item 143: the six parts with today's words, find: false where shown only in a passing state or as a method variant", () => {
  // (1)(2) Save on This Computer and Clear Override on both override editors (today:
  // MergeQueueLandHow.tsx:120,84 and MergeQueueScan.tsx:113,80; single-state parts, labels repeated across the two).
  for (const id of ["merge-queue.land-here", "merge-queue.scan-here"] as const) {
    assert.deepEqual(keys(id), ["save", "clear"]);
    assert.deepEqual(part(id, "save"), { key: "save", label: "Save on This Computer", find: false });
    assert.deepEqual(part(id, "clear"), { key: "clear", label: "Clear Override", find: false });
  }
  // (3) Turn Off Queue on the queue switch (today: queue-switch.ts:55, busy QueueSwitch.tsx:79), shown only in the
  // 409 needs-confirm panel.
  assert.deepEqual(keys("merge-queue.on"), ["turn-off"]);
  assert.deepEqual(part("merge-queue.on", "turn-off"), { key: "turn-off", label: "Turn Off Queue", find: false });
  // (4) Use New-Chat Model on both model rows (today: MergeQueueSettings.tsx:682), shown only with an explicit pick.
  for (const id of ["merge-queue.review-model", "merge-queue.thread-model"] as const) {
    assert.deepEqual(keys(id), ["use-new-chat-model"]);
    assert.deepEqual(part(id, "use-new-chat-model"), { key: "use-new-chat-model", label: "Use New-Chat Model", find: false });
  }
  // (5)(6) The save button's words by method and state (today: merge-queue-settings.ts:164,181; MergeQueueSettings.tsx:281,
  // 633, 359): commit is the local project's own verb (a 142 label template, findable); the other methods' verbs, the
  // waiting words and Cancel Save are variants or passing states (find: false).
  assert.deepEqual(keys("merge-queue.save-project"), ["commit", "when-it-finishes", "open-pr", "open-mr", "push-branch", "cancel-waiting"]);
  assert.deepEqual(part("merge-queue.save-project", "commit"), { key: "commit", label: "Save to {target}" });
  for (const [key, label] of [
    ["when-it-finishes", "Save When It Finishes"],
    ["open-pr", "Open a PR"],
    ["open-mr", "Open an MR"],
    ["push-branch", "Push a Branch"],
    ["cancel-waiting", "Cancel Save"],
  ] as const) {
    assert.deepEqual(part("merge-queue.save-project", key), { key, label, find: false });
  }
});

test("item 143: the find table lists only the findable save verb (filled from the template) and no find: false part", async () => {
  const { FIND_ROWS } = await import("./settings/find-table.generated");
  const ids = FIND_ROWS.map((r) => r[0]).filter((id) => id.startsWith("merge-queue."));
  assert.ok(ids.includes("merge-queue.save-project#commit"));
  for (const gone of [
    "merge-queue.land-here#save",
    "merge-queue.land-here#clear",
    "merge-queue.scan-here#save",
    "merge-queue.scan-here#clear",
    "merge-queue.on#turn-off",
    "merge-queue.review-model#use-new-chat-model",
    "merge-queue.thread-model#use-new-chat-model",
    "merge-queue.save-project#when-it-finishes",
    "merge-queue.save-project#open-pr",
    "merge-queue.save-project#open-mr",
    "merge-queue.save-project#push-branch",
    "merge-queue.save-project#cancel-waiting",
  ]) {
    assert.ok(!ids.includes(gone), `${gone} has no find row (find: false)`);
  }
  const listed = buildIndex(PAGES, { visibility: () => ({ shown: true, available: true }) });
  assert.ok(listed.some((e) => e.id === "merge-queue.save-project#commit"));
  for (const gone of ids.filter((id) => id.includes("#") && id !== "merge-queue.save-project#commit")) assert.ok(!listed.some((e) => e.id === gone), `${gone} isn't listed`);
  // The commit part's label is a template filled through 142's values: "Save to master".
  const commit = createActionPart(MERGE_QUEUE["merge-queue.save-project"], "commit", saved, noTransport, plainCells, { values: { target: "master" } });
  assert.equal(commit.decl.label, "Save to master");
});

test("item 143: the widened 127 rule stays strict: a findable part with a repeated label is red; find: false parts are not listed", async () => {
  // The rule itself is held in src/lib/settings/search.test.ts (name and messages widened); here the new parts pass it
  // and R1's part-label check reads the declared words (the filled template for commit).
  const decls = [MERGE_QUEUE["merge-queue.save-project"]];
  const btn = (mark: string, label: string, busy = false) =>
    `<div class="field row-button" data-row="${mark}" data-item="${mark}"><div class="cluster"><button type="button" class="button"${busy ? ' aria-busy="true"' : ""}>${label}</button></div></div>`;
  for (const [mark, label] of [
    ["merge-queue.save-project#commit", "Save to master"],
    ["merge-queue.save-project#when-it-finishes", "Save When It Finishes"],
    ["merge-queue.save-project#open-pr", "Open a PR"],
    ["merge-queue.save-project#open-mr", "Open an MR"],
    ["merge-queue.save-project#push-branch", "Push a Branch"],
    ["merge-queue.save-project#cancel-waiting", "Cancel Save"],
  ] as const) {
    assert.deepEqual(partLabelProblems("merge-queue", [btn(mark, label)], decls), [], `${mark}: "${label}"`);
  }
  assert.equal(partLabelProblems("merge-queue", [btn("merge-queue.save-project#open-pr", "Save to master")], decls).length, 1);
  assert.deepEqual(partLabelProblems("merge-queue", [btn("merge-queue.save-project#commit", "Saving…", true)], decls), [], "a busy button may show its busy word");
});
