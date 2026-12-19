// R5 layer 2 receiver contract: the plan hand-off file as the code that runs in a chat's process reads
// it (`pi-config/extensions/mode/align-worker-card.ts`). Hand-off: `align-worker-card.json` at the agent
// dir root, written by Settings → Experimental's "Hand a chat's plan to its workers".
// Setting covered: `experimental.plan-to-workers` (on/off switch). Outcome asserted: whether the engine's
// reader says workers are handed the agreed plan, read at each use.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";

const root = mkdtempSync(join(tmpdir(), "sova-receiver-align-card-"));
after(() => rmSync(root, { recursive: true, force: true }));

const { writeAlignWorkerCard, readAlignWorkerCard, alignWorkerCardOn, alignWorkerCardPath, alignWorkerCardText } = await import("../../pi-config/extensions/mode/align-worker-card.ts");
const file = alignWorkerCardPath(root);

test("the switch is read at each worker start: both states follow the saved file", () => {
  assert.equal(writeAlignWorkerCard(root, false), null);
  assert.equal(alignWorkerCardOn(root), false, "off after saving off");
  assert.equal(readFileSync(file, "utf8"), alignWorkerCardText(false));
  // The same held file path read again after a second save: the value changes with the file.
  assert.equal(writeAlignWorkerCard(root, true), null);
  assert.equal(alignWorkerCardOn(root), true, "on after saving on");
  assert.deepEqual(readAlignWorkerCard(root), { state: "ok", file, value: { version: 1, on: true } });
  assert.equal(writeAlignWorkerCard(root, false), null);
  assert.equal(alignWorkerCardOn(root), false);
});

test("a hand-edited file is what the next worker start reads", () => {
  writeAlignWorkerCard(root, false);
  writeFileSync(file, JSON.stringify({ version: 1, on: true }));
  assert.equal(alignWorkerCardOn(root), true, "an edited file turns it on with no restart");
  writeFileSync(file, JSON.stringify({ version: 1, on: false }));
  assert.equal(alignWorkerCardOn(root), false, "and back off");
});

test("no file is off; a malformed file is off and is never overwritten", () => {
  rmSync(file, { force: true });
  assert.equal(readAlignWorkerCard(root).state, "absent");
  assert.equal(alignWorkerCardOn(root), false, "absent: off");
  writeFileSync(file, JSON.stringify({ version: 1, on: "yes" }));
  const read = readAlignWorkerCard(root);
  assert.equal(read.state, "malformed");
  assert.equal(alignWorkerCardOn(root), false, "a file that can't be read is off");
  const refused = writeAlignWorkerCard(root, true);
  assert.ok(refused && /can't be read/.test(refused.error), `says why: ${JSON.stringify(refused)}`);
  assert.equal(readFileSync(file, "utf8"), JSON.stringify({ version: 1, on: "yes" }), "left exactly as it was");
});
