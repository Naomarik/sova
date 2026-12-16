// Run: pnpm test server/worker-history.test.ts. When workers worked and how each ended, from their records.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { HEntry } from "../shared/harness";
import type { WorkerInfo } from "../shared/protocol";
import { workerHistory, workerRecords } from "./worker-history";

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 1, 10);
const ms = (min: number) => T0 + min * MIN;
let n = 0;
const rec = (workerId: string, min: number, fields: Record<string, unknown>): HEntry =>
  ({ kind: "state", id: `e${++n}`, parentId: null, at: new Date(ms(min)).toISOString(), key: "subagents-worker-manifest", data: { v: 1, kind: "worker-manifest", workerId, backend: "pi", at: ms(min), ...fields } }) as unknown as HEntry;
const minutes = (h: ReturnType<typeof read>) => h?.busy.map(([a, b]) => [(a - T0) / MIN, b === null ? null : (b - T0) / MIN]);
const read = (all: HEntry[], workers: Partial<WorkerInfo>[] = [], live = true, active = all) => {
  const records = workerRecords(all, active);
  return records && workerHistory(records, workers as WorkerInfo[], live);
};

test("busy is when at least one worker worked: overlaps joined, pauses under a minute left out", () => {
  const h = read([
    rec("ag_01", 0, { name: "a", status: "running" }),
    rec("ag_02", 5, { name: "b", status: "running" }),
    rec("ag_01", 10, { status: "waiting", settledAt: ms(10) }),
    rec("ag_02", 20, { status: "waiting", settledAt: ms(20) }),
    rec("ag_01", 20.5, { status: "running" }),
    rec("ag_01", 30, { status: "waiting", settledAt: ms(30) }),
    rec("ag_01", 50, { status: "running" }),
    rec("ag_01", 51, { status: "killed", endedAt: ms(51) }),
  ]);
  assert.deepEqual(minutes(h), [[0, 30], [50, 51]]);
});

test("an end is finished only when the worker ended on its own, its work done; each life ends once", () => {
  const ended = (fields: Record<string, unknown>) => read([rec("ag_01", 0, { name: "w", status: "running" }), rec("ag_01", 2, fields)])!.ends.map((e) => [e.name, e.how, (e.at - T0) / MIN]);
  assert.deepEqual(ended({ status: "done", endedAt: ms(1), taskOutcome: "success" }), [["w", "finished", 1]]);
  for (const f of [{ status: "done", taskOutcome: "error" }, { status: "error" }, { status: "killed", taskOutcome: "success" }]) assert.deepEqual(ended(f), [["w", "stopped", 2]], JSON.stringify(f));
  for (const f of [{ status: "waiting" }, { status: "lost" }]) assert.deepEqual(ended(f), [], JSON.stringify(f));
  const again = [rec("ag_01", 0, { name: "w", status: "killed" }), rec("ag_01", 1, { status: "killed" }), rec("ag_01", 5, { status: "waiting", resumedAt: ms(5) }), rec("ag_01", 9, { status: "killed" })];
  assert.deepEqual(read(again)!.ends.map((e) => (e.at - T0) / MIN), [0, 9]);
});

test("the ends are the active branch's; the time and the names are every branch's", () => {
  const off = [rec("ag_01", 0, { name: "a", status: "running" }), rec("ag_02", 0, { name: "b", status: "killed" })];
  const on = [rec("ag_01", 10, { status: "killed" })];
  const h = read([...off, ...on], [], true, on);
  assert.deepEqual(h!.ends.map((e) => [e.id, e.name]), [["ag_01", "a"]]);
  assert.deepEqual(minutes(h), [[0, 10]]);
});

test("a worker last recorded working: still at it, or as far as it is known to have got", () => {
  const all = [rec("ag_01", 0, { name: "w", status: "running" })];
  assert.deepEqual(minutes(read(all, [{ id: "ag_01", working: true }])), [[0, null]]);
  assert.deepEqual(minutes(read(all, [])), [[0, null]], "a live chat's list may leave it out");
  assert.deepEqual(minutes(read(all, [{ id: "ag_01", working: false, interruptedAt: ms(7) }], false)), [[0, 7]]);
  assert.deepEqual(minutes(read(all, [], false)), [[0, 0]]);
  // Cut off and brought back later: when its turn died isn't known, so all of it counts as work.
  assert.deepEqual(minutes(read([...all, rec("ag_01", 40, { status: "waiting", resumedAt: ms(40) })])), [[0, 40]]);
});

test("no record, or none this version reads: nothing is said", () => {
  assert.equal(read([]), undefined);
  assert.equal(read([rec("ag_01", 0, { v: 2, status: "running" })]), undefined);
});
