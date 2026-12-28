// The line of messages waiting for one target, over a stand-in target: what a message handed over and then not mentioned
// again becomes. The targets themselves are in batch.test.ts and coordinator.test.ts.
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, beforeEach, test } from "node:test";
import type { HandedOver, Lane } from "./waiting";

const agentDir = mkdtempSync(join(tmpdir(), "design-waiting-"));
process.env.PI_CODING_AGENT_DIR = agentDir;
after(() => rmSync(agentDir, { recursive: true, force: true }));
const { enqueue, forgetLanes, laneIdle, laneUnsure, noteHandOver, sendTaken, setWaitingRecheckMsForTest } = await import("./waiting");
const { readDesigns } = await import("./store");

let n = 0;
let sent: string[] = [];
let working = false;
/** Handed something, and neither its turn nor its end was seen since. */
let given = false;
let how: HandedOver = "starting";
let lane: Lane;
let file: string;
beforeEach(() => {
  setWaitingRecheckMsForTest(20);
  sent = [];
  working = given = false;
  how = "starting";
  file = join(agentDir, `s${++n}.jsonl`);
  writeFileSync(file, "");
  lane = {
    sid: `s${n}`,
    id: "A",
    working: () => working,
    busy: () => working || given,
    atRest: () => void (given = false),
    file: () => file,
    hand: async (m) => {
      noteHandOver(lane, m.key, { body: m.text, from: 0 });
      given = true;
      sent.push(m.text);
      return how;
    },
  };
});
afterEach(() => {
  forgetLanes();
  setWaitingRecheckMsForTest(10_000);
});
const say = (text: string) => enqueue(lane, { key: text, sendKey: text, text, where: "chat", by: "user", job: null }).done;
const waits = () => (readDesigns(lane.sid).waiting?.A ?? []).map((m) => `${m.text}: ${m.state}`);
const ms = (t: number) => new Promise((r) => setTimeout(r, t));
const holds = (text: string) => appendFileSync(file, `${JSON.stringify({ type: "message", id: "u", parentId: null, timestamp: new Date().toISOString(), message: { role: "user", content: [{ type: "text", text }], timestamp: Date.now() } })}\n`);

test("a message waiting in its session's own queue is never given back for being silent: only its session's file, or its session gone, decides", async () => {
  how = "queued";
  await say("one");
  await ms(120);
  assert.deepEqual(waits(), ["one: queued"], "many looks later it still waits");
  holds("one");
  await ms(60);
  assert.deepEqual(waits(), []);
  // Its process went and took the queue along, and the file never got it.
  await say("two");
  laneUnsure(lane);
  await ms(60);
  assert.deepEqual(waits(), ["two: undelivered"]);
  // The process went, but the message had arrived.
  await say("three");
  laneUnsure(lane);
  holds("three");
  await ms(60);
  assert.deepEqual(waits(), ["two: undelivered"]);
});

test("a session at work is asked nothing: a message in its queue waits however long the turn is", async () => {
  how = "queued";
  await say("one");
  laneUnsure(lane);
  working = true;
  await ms(80);
  assert.deepEqual(waits(), ["one: queued"]);
});

test("a turn whose start and end were both missed doesn't hold the next message for ever", async () => {
  await say("m1");
  // Taken, and nothing more was ever heard of that turn.
  sendTaken(lane, "m1");
  await say("m2");
  assert.deepEqual(sent, ["m1"]);
  await ms(60);
  assert.deepEqual(sent, ["m1", "m2"]);
  // The same when the look comes while the line is empty.
  sendTaken(lane, "m2");
  laneIdle(lane);
  await ms(60);
  await say("m3");
  await ms(60);
  assert.deepEqual(sent, ["m1", "m2", "m3"]);
});
