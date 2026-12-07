import assert from "node:assert/strict";
import { test } from "node:test";
import { mainViewNeedsArchived, needArchivedRows, onArchivedRowsWanted } from "./archived-rows";

test("a page needs the held-back rows when it lists them or opens one; the list, the overview and a chat the list carries never do", () => {
  const none = { listsSessions: false, missingSession: false };
  assert.equal(mainViewNeedsArchived(none), false);
  for (const k of Object.keys(none) as (keyof typeof none)[]) assert.equal(mainViewNeedsArchived({ ...none, [k]: true }), true, k);
});

test("wanted while any place needs them, told only on a change; the last place closing ends it", () => {
  const told: boolean[] = [];
  const off = onArchivedRowsWanted((w) => told.push(w));
  assert.deepEqual(told, [false], "told once on subscribing");
  needArchivedRows("sidebar", true);
  needArchivedRows("main", true);
  needArchivedRows("sidebar", true);
  assert.deepEqual(told, [false, true]);
  needArchivedRows("sidebar", false);
  assert.deepEqual(told, [false, true], "another place still needs them");
  needArchivedRows("main", false);
  assert.deepEqual(told, [false, true, false]);
  off();
  needArchivedRows("main", true);
  assert.deepEqual(told, [false, true, false], "no listener after off");
  needArchivedRows("main", false);
});
