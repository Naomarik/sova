// Run: pnpm test src/lib/timeline-idle.test.ts. Idle means nobody worked.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { RewindInfo, TranscriptItem, WorkerHistory } from "../../shared/protocol";
import { GAP_MS, timelineRows, type AxisOptions } from "./timeline";

const at = (min: number) => new Date(Date.UTC(2026, 8, 21, 10, min)).toISOString();
const ms = (min: number) => Date.parse(at(min));
const user = (id: string, min: number): TranscriptItem => ({ id, kind: "user", text: id, at: at(min) });
const say = (id: string, min: number): TranscriptItem => ({ id, kind: "assistant-text", text: "ok", at: at(min) });
const call = (id: string, min: number, name = "bash"): TranscriptItem => ({ id, kind: "tool-call", text: name, toolCallId: id, at: at(min), tool: {} });
const result = (id: string, min: number): TranscriptItem => ({ id: `${id}-r`, kind: "tool-result", toolCallId: id, at: at(min), tool: {} });
const reported = (id: string, min: number): TranscriptItem => ({
  id, kind: "report", at: at(min), report: { source: "subagent-complete", agent: { id: "ag_01", name: "w", status: "waiting", outcome: "success" }, body: "", preview: "", truncated: false },
});
const busy = (...spans: [number, number | null][]): WorkerHistory => ({ ids: ["ag_01"], ends: [], busy: spans.map(([a, b]) => [ms(a), b === null ? null : ms(b)]) });

/** The axis as words: each idle line, and every other row's entry. Density lines left out. */
const axis = (items: TranscriptItem[], opts: AxisOptions = {}, rewinds: RewindInfo[] = []) =>
  timelineRows(items, null, rewinds, GAP_MS, opts).filter((r) => r.kind !== "density").map((r) => (r.kind === "gap" ? r.title : (r.entryId ?? r.marker)));

const ends = (middle: TranscriptItem[]) => [user("u1", 0), say("a1", 1), ...middle, user("u2", 60)];

test("an idle line is the longest stretch nobody worked in, not the time between the rows", () => {
  for (const [what, middle, opts, want] of [
    ["nobody", [], {}, ["u1", "idle 59m", "u2"]],
    ["the agent, with no row of its own", [say("x", 20)], {}, ["u1", "idle 40m", "u2"]],
    ["the agent, often enough", [10, 20, 30, 40, 50].map((m) => say(`x${m}`, m)), {}, ["u1", "u2"]],
    ["one long tool call, all through it", [call("t", 2), result("t", 55)], {}, ["u1", "u2"]],
    ["one tool call cut off with no result: how long it ran isn't known", [call("t", 2)], {}, ["u1", "u2"]],
    ["a worker, all the while", [], { workers: busy([2, 55]) }, ["u1", "u2"]],
    ["a worker, for a part", [], { workers: busy([5, 30]) }, ["u1", "idle 30m", "u2"]],
    ["a worker that is still at it", [], { workers: busy([15, null]) }, ["u1", "idle 14m", "u2"]],
    ["two silences: one line", [], { workers: busy([13, 14], [30, 31]) }, ["u1", "idle 29m", "u2"]],
  ] as [string, TranscriptItem[], AxisOptions, string[]][])
    assert.deepEqual(axis(ends(middle), opts), want, what);
});

test("a tool call with nothing after it but worker rows is running: no idle line across it", () => {
  assert.deepEqual(axis([user("u1", 0), call("t", 1)], { workers: { ids: ["ag_01"], ends: [{ id: "ag_01", name: "w", at: ms(40), how: "stopped" }], busy: [] } }), ["u1", "retire"]);
});

test("a reply's long thinking is work: the time from what it answers", () => {
  assert.deepEqual(axis([user("u1", 0), say("a1", 25), user("u2", 26)]), ["u1", "u2"]);
});

test("a summary written in a silence neither breaks it nor is doubled by it", () => {
  const snap = (id: string, min: number) => ({ id, timestamp: at(min), now: id, overall: "", generatedAt: ms(min) });
  assert.deepEqual(axis(ends([]), { outlines: [snap("o1", 3), snap("o2", 59)] }), ["u1", "outline", "idle 59m", "u2"]);
});

// What isn't known is never claimed as idle.
test("with no record of the workers' time, a stretch one may have worked in has no idle line", () => {
  const spawn = [call("s", 2, "agent_spawn"), result("s", 2)];
  assert.deepEqual(axis(ends([...spawn, reported("r", 30)])), ["u1", "s", "r", "idle 30m", "u2"], "from its start to its report");
  assert.deepEqual(axis(ends(spawn)), ["u1", "s", "u2"], "and on, when it never reported");
  assert.deepEqual(axis(ends([...spawn, reported("r", 30)]), { workers: busy([2, 4], [29, 30]) }), ["u1", "s", "idle 25m", "r", "idle 30m", "u2"], "a record says");
  assert.deepEqual(axis(ends([...spawn, reported("r", 30)]), { workers: { ids: ["ag_02"], ends: [], busy: [] } }), ["u1", "s", "r", "idle 30m", "u2"], "a record of other workers doesn't");
});

test("a start that was refused or never ran put nobody to work: later idle lines stay", () => {
  const spawn: TranscriptItem = { ...call("s", 2, "agent_ops"), tool: { spawnOf: "agent", spawn: "w" } };
  const refused: TranscriptItem = { ...result("s", 2), meta: { type: "message", role: "toolResult", isError: true } };
  assert.deepEqual(axis(ends([spawn, refused])), ["u1", "idle 58m", "u2"], "refused");
  assert.deepEqual(axis(ends([spawn, say("a2", 3)])), ["u1", "idle 57m", "u2"], "never ran");
  assert.deepEqual(axis([user("u1", 0), spawn, reported("r", 40)]), ["u1", "s", "r"], "still in flight: it may have started someone");
  assert.deepEqual(axis(ends([spawn, { ...refused, tool: { spawned: ["w"] } }])), ["u1", "s", "u2"], "it failed after starting one");
});

test("the stretch a rewind took turns from has no idle line", () => {
  assert.deepEqual(axis(ends([]), {}, [{ id: "rw", timestamp: at(40), targetId: "x", fromLeafId: "y" }]), ["u1", "rewind", "idle 20m", "u2"]);
});

test("Inputs Only measures the time between your messages, whoever worked", () => {
  assert.deepEqual(axis(ends([call("t", 2), result("t", 55)]), { workers: busy([2, 55]), inputsOnly: true }), ["u1", "idle 1h", "u2"]);
});
