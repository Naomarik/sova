// §app.outreach/sender-health: the minute's sender watch stands only while a sender is in use. With outreach off
// nothing is read; a save that sets a sender arms it, a save that turns outreach off clears it. A throwaway
// PI_CODING_AGENT_DIR; no sender answers (each status read fails at once, as an unreachable sender's does).
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { Socket } from "node:net";
import { join } from "node:path";
import { after, test } from "node:test";
import { scratchRoot } from "./test-scratch";

const root = scratchRoot("sova-outreach-watch-");
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
mkdirSync(join(root, "agent"), { recursive: true });
after(() => rmSync(root, { recursive: true, force: true }));

const { startOutreach, watchSenders, senderWatchArmed } = await import("./outreach/core");
const { saveOutreach } = await import("./outreach/settings");
const { setSenderClientOptionsForTest } = await import("./outreach/whatsapp");
// No sender answers: each connection fails at once, as an absent sender's socket does.
setSenderClientOptionsForTest({
  retryMs: 0,
  connect: () => {
    const s = new Socket();
    queueMicrotask(() => s.destroy(new Error("no sender in this test")));
    return s;
  },
});

test("the sender watch stands only while a sender is in use, re-judged at each save's read", async () => {
  startOutreach();
  await watchSenders();
  assert.equal(senderWatchArmed(), false, "outreach off: no minute's watch");

  assert.ok("file" in saveOutreach({ sender: { local: { socket: join(root, "no-sender.sock") } } }));
  await watchSenders(); // what a save of Settings → Outreach or an organization's pick does next
  assert.equal(senderWatchArmed(), true, "a sender in use: read every minute");

  assert.ok("file" in saveOutreach({ sender: "off" }));
  await watchSenders();
  assert.equal(senderWatchArmed(), false, "outreach off again: the watch stops");
});
