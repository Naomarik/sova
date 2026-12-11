// The agents' CPU hold on a merge queue's view (server/merge-queue/queue.ts, shared/agent-cpu.ts AgentCpuHold): the
// Checking now row and the Resource monitor show "Agents may use at most N cores while this runs", so a view carries the
// hold only while its queue checks (a dry run's included) and only while the server really holds the agents.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgentCpu } from "../agent-cpu";
import { setAgentCpuForTest } from "../agent-cpu";
import { agentsHoldFor } from "./queue";
import { makeKit, until } from "./testing/queue-kit";
import type { MergeQueueView } from "../../shared/merge-queue";

const FACT = { step: "mr_1", max: 28, cores: 21 };
const view = (o: Partial<Pick<MergeQueueView, "current" | "trialNow">>) => o as Pick<MergeQueueView, "current">;
const trial = { trial: { run: "mr_1" }, run: {}, progress: { at: 1, of: 1 } } as unknown as MergeQueueView["trialNow"];

test("a view carries the hold only while its own run or dry run checks, and only when the server holds", () => {
  assert.equal(agentsHoldFor(view({ current: {} as never }), undefined, FACT), FACT, "a run checking");
  assert.equal(agentsHoldFor(view({}), trial, FACT), FACT, "a dry run checking");
  assert.equal(agentsHoldFor(view({}), undefined, FACT), null, "an idle queue, even while another project's step holds");
  assert.equal(agentsHoldFor(view({ current: {} as never }), undefined, null), null, "no hold: the limit is off, or can't apply");
});

const withCpu = (hold: typeof FACT | null) => setAgentCpuForTest({ holdFact: () => hold } as unknown as AgentCpu);

test("a real queue's view: the hold rides a run checking and a dry run checking, and is absent when idle", async () => {
  const k = makeKit();
  withCpu(FACT);
  try {
    const q = await k.q();
    assert.equal((await q.view()).hold, undefined, "idle at first");
    // A landing's run, held open.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    k.run.set(async () => (await held, {}));
    k.repo.branch("feat/held", { "held.txt": "x\n" });
    await q.add({ branch: "feat/held", by: "land-button" });
    await until(async () => !!(await q.view()).current, "the run starts");
    assert.deepEqual((await q.view()).hold, FACT, "the row's line has the server's hold");
    release();
    await until(async () => !(await q.view()).current, "the run ends");
    assert.equal((await q.view()).hold, undefined, "idle once the run ended");
    // A dry run's checks are placed the same way, and the DryRunNow card reads view.trialNow + view.hold.
    let releaseTrial!: () => void;
    const heldTrial = new Promise<void>((r) => (releaseTrial = r));
    k.run.set(async (input) => (input.tryOnly ? (await heldTrial, {}) : {}));
    k.repo.branch("feat/trial", { ".sova/project.json": `${JSON.stringify({ version: 1, merge: { checks: [{ id: "unit", label: "Unit", run: ["true"] }] } }, null, 2)}\n` });
    await q.trial({ branch: "feat/trial", by: { kind: "operator" } });
    await until(async () => !!(await q.view()).trialNow, "the dry run starts");
    assert.deepEqual((await q.view()).hold, FACT, "a dry run's step holds the agents too");
    releaseTrial();
    await until(async () => !(await q.view()).trialNow, "the dry run ends");
    assert.equal((await q.view()).hold, undefined);
  } finally {
    setAgentCpuForTest(null);
    await k.done();
  }
});
