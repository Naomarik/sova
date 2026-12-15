import { test } from "node:test";
import assert from "node:assert/strict";
import type { SessionSpecRow, SpecDraftStatus } from "../../shared/session-spec";
import { activityLabel, draftStage, markedWording, rowLabel, specLayout } from "./session-spec";

const pending: SpecDraftStatus = { draft: "update", status: "pending", change: "rewritten", checked: false, landing: "unknown" };
const row: SessionSpecRow = { key: "a", id: "action", title: "Save", drafts: [pending], read: "read" };

test("only the same promise in the same project links across worktrees, not a matching title, project label or branch name", () => {
  const base = { key: "root", project: "App", projectKey: "p", worktree: "main", rows: [row] };
  const other = { ...row, key: "b" };
  const view = specLayout([base, { ...base, key: "fork", rows: [other, { ...row, key: "c", id: "button" }] },
    { ...base, key: "copy", projectKey: "q", rows: [{ ...row, key: "d" }] }]);
  assert.deepEqual(view.others(base, row.id), [{ tree: "fork", row: other }]);
});

test("a change remains first after every read outcome; title-only search matches collapse only with other activity", () => {
  const hit: SessionSpecRow = { key: "hit", id: "get", drafts: [], read: "match" };
  const base = { key: "root", project: "App", projectKey: "p", worktree: "main", rows: [hit] };
  assert.equal(specLayout([base]).onlyMatches, true);
  for (const read of ["read", "partial", "match", "missing", "unreadable", "failed", "no-spec"] as const) {
    const view = specLayout([{ ...base, rows: [hit, { ...row, read }] }]);
    assert.equal(view.onlyMatches, false);
    assert.deepEqual(view.trees.get("root")?.work, [row.key]);
    assert.deepEqual(view.trees.get("root")?.matches, [hit.key]);
    assert.match(rowLabel({ ...row, read }), /Wording updated/);
  }
});

test("change, current review and landing are independent even after cleanup", () => {
  for (const change of ["added", "removed", "rewritten", "details", "unknown"] as const)
    for (const status of ["unavailable", "current", "pending", "conflict"] as const)
      for (const landing of ["unknown", "unreadable", "landed"] as const)
        for (const checked of [true, false]) {
          const result = draftStage({ ...pending, status, change, checked, landing });
          assert.equal(result.short.includes("Checked"), checked);
          assert.equal(result.short.includes("Landed"), landing === "landed");
          assert.equal(result.label === "Wording updated", change === "rewritten");
          assert.equal(result.short.includes("Needs checking"), !checked);
        }
});

test("an explicit unchanged review is not inferred from reading, drafting or recording a reason", () => {
  const explicit = activityLabel({ actor: "Chat", kind: "review", outcome: "unchanged" });
  assert.equal(explicit, "No wording change needed");
  for (const kind of ["review", "intent", "read", "change"] as const) assert.notEqual(activityLabel({ actor: "Chat", kind }), explicit);
});

test("diff marks never alter the text, duplicate an absent side or mark unchanged wording", () => {
  const text = "  This is the original text.\n";
  for (const before of [text, undefined, "  This is the old text.\n"])
    for (const after of [text, undefined, "A".repeat(2000)]) {
      const words = markedWording(before, after);
      assert.equal(words.Before.map(w => w.text).join(""), before ?? "");
      assert.equal(words.After.map(w => w.text).join(""), after ?? "");
      assert.equal([...words.Before, ...words.After].some(w => w.mark), before !== after);
    }
});
