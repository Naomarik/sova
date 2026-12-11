// Small state files read by their stamp (server/stamp-memo.ts): one read per change, each caller its own copy.
import assert from "node:assert/strict";
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import * as memo from "./stamp-memo";

const dir = mkdtempSync(join(tmpdir(), "sova-stamp-memo-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const settle = () => new Promise((r) => setTimeout(r, 80));

test("an unchanged file is read once; a rename over it, an in-place rewrite or a removal is seen; copies are the caller's", async () => {
  const file = join(dir, "state.json");
  assert.equal(memo.readJsonByStamp(file), undefined, "missing");
  writeFileSync(file, JSON.stringify({ current: "a", list: [1] }));
  await settle();
  const n0 = memo.stampedReads;
  const first = memo.readJsonByStamp(file) as { current: string; list: number[] };
  first.list.push(2);
  for (let i = 0; i < 3; i++) assert.deepEqual(memo.readJsonByStamp(file), { current: "a", list: [1] }, "the caller's change stays its own");
  assert.equal(memo.stampedReads, n0 + 1, "read once while unchanged");
  writeFileSync(`${file}.tmp`, JSON.stringify({ current: "b", list: [1] }));
  renameSync(`${file}.tmp`, file);
  assert.deepEqual(memo.readJsonByStamp(file), { current: "b", list: [1] }, "a rename over it is read at once");
  await settle();
  writeFileSync(file, JSON.stringify({ current: "c", list: [1] }));
  assert.deepEqual(memo.readJsonByStamp(file), { current: "c", list: [1] }, "an in-place rewrite of the same size is read");
  writeFileSync(file, JSON.stringify({ current: "d", list: [1] }));
  assert.deepEqual(memo.readJsonByStamp(file), { current: "d", list: [1] }, "and a second one in the same moment too: a young file is never kept");
  rmSync(file);
  assert.equal(memo.readJsonByStamp(file), undefined, "removed");
});
