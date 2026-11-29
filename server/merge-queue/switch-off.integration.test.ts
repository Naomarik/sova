/**
 * al_1 q2/q5 through the server's own wiring (startMergeQueue): a registered project's branch rows keep their facts
 * and summary whether its merge queue is on, off or not set up (only a served one reads mergeServed); turning the queue
 * off with a branch in line removes it and unloads the queue, and turning it back on puts nothing back in line.
 * The state root is a temp agent dir, set before any product module loads (the first import); both repos are real.
 */
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { makeRepo } from "./testing/queue-kit";

const DEF = { version: 1, merge: { checks: [{ id: "ok", label: "OK", run: ["true"] }] } };

const setUp = makeRepo({ prefix: "mq-switch-a-" });
const bare = makeRepo({ prefix: "mq-switch-u-" });
const agentDir = scratchAgentDir;
const base = join(agentDir, "sova", "merge-queue");
const listedRows = [
  { root: setUp.root, id: "p-a", name: "A" },
  { root: bare.root, id: "p-u", name: "U" },
];
let wa: { path: string; head: string };
let wu: { path: string; head: string };

before(async () => {
  setUp.commitOn(setUp.root, { ".sova/project.json": `${JSON.stringify(DEF, null, 2)}\n` }, "definition");
  wa = setUp.branch("feat/a", { "a.txt": "one\ntwo\n" });
  wu = bare.branch("feat/u", { "u.txt": "one\n" });
  // Each branch's summary, as the writer leaves it, at its head.
  const { projectKey } = await import("./store");
  for (const [r, w, branch] of [[setUp, wa, "feat/a"], [bare, wu, "feat/u"]] as const) {
    mkdirSync(join(base, projectKey(r.root)), { recursive: true });
    writeFileSync(join(base, projectKey(r.root), "branch-summaries.json"), JSON.stringify({ version: 1, commits: { [w.head]: { branch, at: new Date().toISOString(), bullets: [`What ${branch} does.`], model: "test/model" } } }));
  }
  const { setMergeThread } = await import("./thread");
  setMergeThread({ notify: () => undefined, isThreadChat: () => false, record: () => undefined, history: () => [] } as never);
  const { startMergeQueue } = await import("./wire");
  await startMergeQueue({ listed: () => listedRows });
});

after(async () => {
  const { stopMergeQueue } = await import("./wire");
  await stopMergeQueue();
  (await import("./thread")).setMergeThread(null);
  setUp.done();
  bare.done();
  dropScratchAgentDir();
});

test("q5: a registered project's branch row has its facts and summary whether the queue is on, off or not set up; only a served one reads mergeServed", async () => {
  const { worktreeQueueOf } = await import("./wire");
  const on = await worktreeQueueOf(wa.path, "feat/a");
  assert.equal(on.mergeServed, true);
  assert.equal(on.mergeStats?.ahead, 1);
  assert.deepEqual(on.mergeSummary?.bullets, ["What feat/a does."]);

  const unset = await worktreeQueueOf(wu.path, "feat/u");
  assert.equal(unset.mergeServed, undefined, "not set up: never served");
  assert.equal(unset.mergeProject?.checks, "unset");
  assert.deepEqual([unset.mergeStats?.ahead, unset.mergeStats?.head, unset.mergeStats?.added], [1, wu.head, 1]);
  assert.deepEqual(unset.mergeSummary?.bullets, ["What feat/u does."]);

  const { queueSwitch } = await import("./switch");
  const { queueSwitched } = await import("./wire");
  queueSwitch(base).set(setUp.root, false);
  await queueSwitched(setUp.root);
  try {
    const off = await worktreeQueueOf(wa.path, "feat/a");
    assert.equal(off.mergeServed, undefined, "off: never served");
    assert.equal(off.mergeProject?.off, true);
    assert.equal(off.queue, undefined);
    assert.deepEqual([off.mergeStats?.ahead, off.mergeStats?.head], [1, wa.head], "the same facts as when on");
    assert.deepEqual(off.mergeSummary?.bullets, ["What feat/a does."]);
  } finally {
    queueSwitch(base).set(setUp.root, true);
    await queueSwitched(setUp.root);
  }
});

test("q2/a6: turned off with a branch in line, it leaves the line and the queue unloads; turned back on, nothing is back in line", async () => {
  const { mergeQueues, queueSwitched, worktreeQueueOf } = await import("./wire");
  const qs = mergeQueues()!;
  const q = await qs.get(setUp.root);
  await q.pause("held for the test");
  const { entry } = await q.add({ branch: "feat/a", commit: wa.head, by: "land-button" });
  assert.equal((await worktreeQueueOf(wa.path, "feat/a")).queue?.state, "queued");

  const { inLineOf, switchBlocked, turnOff } = await import("./switch-off");
  assert.equal(await switchBlocked(setUp.root), null);
  assert.deepEqual(await inLineOf(setUp.root), { waiting: 1, checking: 0, branches: ["feat/a"], openRequests: [] });
  const { queueSwitch } = await import("./switch");
  queueSwitch(base).set(setUp.root, false);
  assert.deepEqual(await turnOff(setUp.root), { removed: 1 });
  await queueSwitched(setUp.root);
  assert.equal(qs.peek(setUp.root), null, "the queue is unloaded");
  assert.equal((await worktreeQueueOf(wa.path, "feat/a")).queue, undefined, "an off row shows no entry");
  assert.equal(qs.peek(setUp.root), null, "reading the row loads no queue");

  queueSwitch(base).set(setUp.root, true);
  await queueSwitched(setUp.root);
  const back = await qs.get(setUp.root);
  const e = back.entry(entry.id)!;
  assert.equal(e.state, "cancelled");
  assert.equal(e.reason, "merge queue switched off");
  assert.equal(back.queued().length, 0, "nothing is put back in line");
  const row = await worktreeQueueOf(wa.path, "feat/a");
  assert.equal(row.mergeServed, true, "served again");
  assert.notEqual(row.queue?.state, "queued");
});
