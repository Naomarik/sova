// Run: pnpm test -- server/spec-review-needed.test.ts. Whether a piece of work's done mark waits for its review.
import { dropScratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { appendFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { writeEndReview } from "../pi-config/extensions/mode/end-review.ts";
import { reviewNeeded, specModeOn } from "./spec-review-needed";
import { Shop } from "./spec-work/work.test.helper";
import { agentRoot } from "./state-root";
import { scratchRoot } from "./test-scratch";

const shops: Shop[] = [];
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
let n = 0;
const line = (o: object) => `${JSON.stringify({ id: `e${++n}`, parentId: n > 1 ? `e${n - 1}` : null, timestamp: "2027-01-01T00:00:00.000Z", ...o })}\n`;
const mode = (minorModes: string[]) => line({ type: "custom", customType: "mode", data: { version: 1, active: { version: 1, mode: "normal", strict: false, minorModes } } });
function chat(minorModes: string[]) {
  n = 0;
  const path = join(scratchRoot("spec-needed-"), "2027-01-01T00-00-00-000Z_c1.jsonl");
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id: "c1", timestamp: "2027-01-01T00:00:00.000Z", cwd: "/" })}\n${mode(minorModes)}`);
  return path;
}

test("spec mode is read from the chat's own conversation, again once it moved, and said when it can't be read", async () => {
  const path = chat(["spec"]);
  assert.equal(await specModeOn(path), true);
  appendFileSync(path, mode([]));
  assert.equal(await specModeOn(path), false);
  rmSync(path);
  assert.ok(typeof (await specModeOn(path)) === "object");
});

test("only a draft with a list and a first wording needs it, with End review on; a chat Sova can't find is said, never guessed", async () => {
  const shop = (o: { first?: boolean } = {}) => { const s = new Shop(["bread"], o); shops.push(s); return s; };
  const full = shop(), noFirst = shop({ first: false }), noList = shop({ first: false });
  rmSync(join(noList.dir, "agreed.md"));
  assert.deepEqual([await reviewNeeded("c1", noFirst.root, noFirst.draft), await reviewNeeded("c1", noList.root, noList.draft), await reviewNeeded("c1", full.root, "other")], [false, false, false]);
  const unknown = await reviewNeeded("nobody", full.root, full.draft);
  assert.ok(typeof unknown === "object" && /can't tell whether it has Spec on/.test(unknown.why));
  assert.equal(writeEndReview(agentRoot(), false), null);
  assert.equal(await reviewNeeded("nobody", full.root, full.draft), false);
  writeEndReview(agentRoot(), true);
});
