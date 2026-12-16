// Run: pnpm test src/lib/timeline-workers.test.ts. Who started, who reported and who is gone (§chat.timeline/rows).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReportInfo, ToolRowInfo, TranscriptItem, WorkerHistory } from "../../shared/protocol";
import { spawnFacts, workerFacts } from "./message";
import { workerRows } from "./timeline-workers";

const at = (min: number, sec = 0) => new Date(Date.UTC(2026, 8, 21, 10, min, sec)).toISOString();
const ms = (min: number, sec = 0) => Date.parse(at(min, sec));

/** A call with the facts its row carries, as the server reads them off its arguments. */
const call = (id: string, min: number, name: string, args: unknown): TranscriptItem => ({ id, kind: "tool-call", text: name, toolCallId: id, at: at(min), tool: spawnFacts(name, args) });
const result = (id: string, min: number, details: unknown, output = "", isError = false): TranscriptItem => ({
  id: `${id}-r`, kind: "tool-result", toolCallId: id, at: at(min, 2), meta: { type: "message", role: "toolResult", isError }, tool: workerFacts(details, output) as ToolRowInfo,
});
const say = (id: string, min: number): TranscriptItem => ({ id, kind: "assistant-text", text: "ok", at: at(min) });
const report = (id: string, min: number, agent: ReportInfo["agent"], over: Partial<ReportInfo> = {}): TranscriptItem => ({
  id, kind: "report", at: at(min, 3), report: { source: "subagent-complete", agent, body: "", preview: `${id} says`, truncated: false, ...over },
});
const spawnOf = (args: unknown, spawned?: string[]) => {
  const id = "s";
  return workerRows([call(id, 1, "agent_spawn", args), ...(spawned ? [result(id, 1, { spawned: spawned.map((name, i) => ({ id: `ag_0${i}`, name })) })] : [])]);
};
const kill = (id: string, min: number, workers: [string, string][]) => [
  call(id, min, "agent_kill", {}),
  result(id, min, { killed: workers.map(([w]) => w) }, workers.map(([w, name]) => `${w} (${name}) — killed`).join("\n")),
];
const gone = (id: string, name: string, min: number, sec = 1, how: "finished" | "stopped" = "stopped") => ({ id, name, at: ms(min, sec), how });
const history = (...ends: WorkerHistory["ends"]): WorkerHistory => ({ ids: ends.map((e) => e.id), ends, busy: [] });
const told = (rows: ReturnType<typeof workerRows>) => rows.map((r) => [r.title, r.meta]);

test("a start names who started, however the call named them", () => {
  for (const [args, spawned, want] of [
    [{ name: "scout" }, undefined, ["scout started", undefined]],
    [{ agents: [{ name: "scout" }] }, undefined, ["scout started", undefined]],
    [{ agents: JSON.stringify([{ name: "a" }, { name: "b" }]) }, undefined, ["2 workers started", "a, b"]],
    [{ name: "w", count: 3 }, undefined, ["3 workers started", "w-1, w-2, w-3"]],
    [{ agents: [{ prompt: "x" }, { name: "b" }] }, undefined, ["2 workers started", "b"]],
    [{ agents: [{ prompt: "x" }, { name: "b" }] }, ["agent", "b"], ["2 workers started", "agent, b"]],
    [{ prompt: "x" }, ["agent"], ["agent started", undefined]],
    [{ prompt: "x" }, undefined, ["A subagent started", undefined]],
    [{ agents: "[not json" }, undefined, ["A subagent started", undefined]],
  ] as const)
    assert.deepEqual(told(spawnOf(args, spawned && [...spawned])), [want], JSON.stringify(args));
  const [row] = spawnOf({ agents: [{ name: "a" }, { name: "b" }] });
  assert.equal(row!.full, "a, b", "the tooltip has the whole list");
});

test("a start that was refused, or never ran, is no start; one still running is", () => {
  const team = (id: string, min: number) => call(id, min, "team_ops", { op: "create", name: "Alpha" });
  const rows = workerRows([team("t1", 1), result("t1", 1, {}, "Unsupported default", true), team("t2", 2), result("t2", 2, { teamId: "team_01" }), call("cut", 3, "agent_spawn", { name: "never" }), say("a", 4), call("now", 5, "agent_spawn", { name: "scout" })]);
  assert.deepEqual(rows.map((r) => [r.title, r.entryId]), [["Team Alpha started", "t2"], ["scout started", "now"]]);
});

test("only a worker that is gone finished or stopped; its line is what it said, or the error", () => {
  const agent = (status: string, outcome?: string, name = "w") => ({ id: "ag_01", name, status, ...(outcome ? { outcome } : {}) });
  for (const [a, over, want] of [
    [agent("waiting", "success"), {}, ["w reported", "r says"]],
    [agent("waiting", "error"), { error: "Usage limit\nmore" }, ["w reported", "Usage limit"]],
    [agent("waiting", "error"), {}, ["w reported", "r says"]],
    [agent("waiting", "success"), { preview: "" }, ["w reported", undefined]],
    [agent("waiting", "success"), { preview: "(no output for this task)" }, ["w reported", undefined]],
    [agent("done", "success"), {}, ["w finished", "r says"]],
    [agent("done", "error"), { error: "Broke" }, ["w stopped", "Broke"]],
    [agent("error", "error"), { error: "Broke" }, ["w stopped", "Broke"]],
    [agent("killed", "aborted"), { error: "Not needed" }, ["w stopped", "Not needed"]],
    // An older build's "finished its task": a task's end, not the worker's.
    [agent("done"), {}, ["w reported", "r says"]],
    [agent("waiting", "success", ""), {}, ["A subagent reported", "r says"]],
    [agent("done", "success", ""), {}, ["A subagent finished", "r says"]],
    [agent("killed", "aborted", ""), {}, ["A subagent stopped", "r says"]],
  ] as const)
    assert.deepEqual(told(workerRows([report("r", 1, a, over)])), [want], JSON.stringify([a, over]));
});

// A stop is known from the insight's record, the command's result and a busy worker's last report. Whichever
// of them are there, and in whatever order the record lists them, it is said once.
test("every stop is one row, from any mix of what records it", () => {
  const workers: [string, string][] = [["ag_01", "idle"], ["ag_02", "busy"]];
  const killed = report("r2", 1, { id: "ag_02", name: "busy", status: "killed", outcome: "aborted" }, { error: "enough" });
  const record = history(gone("ag_02", "busy", 1), gone("ag_01", "idle", 1, 2));
  for (const known of [undefined, record])
    for (const last of [[], [killed]]) {
      const rows = workerRows([...kill("k", 1, workers), ...last], known);
      assert.deepEqual(rows.map((r) => [r.title, r.meta, r.entryId]), [["2 workers stopped", "idle, busy", "k"]], `${!!known} ${last.length}`);
    }
  // One worker: its last words when it had any, else the command.
  const one = (last: TranscriptItem[]) => workerRows([...kill("k", 1, [["ag_02", "busy"]]), ...last], history(gone("ag_02", "busy", 1))).map((r) => [r.title, r.meta, r.entryId]);
  assert.deepEqual(one([]), [["busy stopped", undefined, "k"]]);
  assert.deepEqual(one([killed]), [["busy stopped", "enough", "r2"]]);
});

test("a stop nothing in the chat asked for still has its row, those of one moment together", () => {
  const rows = workerRows([], history(gone("ag_01", "a", 1), gone("ag_02", "b", 1, 2), gone("ag_03", "c", 9), gone("ag_04", "d", 9, 1, "finished")));
  assert.deepEqual(rows.map((r) => [r.title, r.meta, r.entryId]), [["2 workers stopped", "a, b", undefined], ["c stopped", undefined, undefined], ["d finished", undefined, undefined]]);
});

test("workers handed over in the same moment each have their own row, on the team's note", () => {
  const retired = (id: string, workerId: string, role: string): TranscriptItem => ({ id, kind: "info", at: at(1), teamEvent: { id, teamId: "team_01", kind: "retire", workerId, role, at: at(1), text: "" } });
  const rows = workerRows([retired("e1", "ag_01", "writer"), retired("e2", "ag_02", "lead")], history(gone("ag_01", "writer", 1), gone("ag_02", "lead", 1)));
  assert.deepEqual(rows.map((r) => [r.title, r.entryId]), [["writer stopped", "e1"], ["lead stopped", "e2"]]);
});

test("stopping a whole run names a worker already over: it isn't stopped again", () => {
  const rows = workerRows(kill("k", 30, [["ag_01", "early"], ["ag_02", "late"]]), history(gone("ag_01", "early", 2, 0, "finished"), gone("ag_02", "late", 30)));
  assert.deepEqual(rows.map((r) => r.title).sort(), ["early finished", "late stopped"]);
});

test("a worker brought back and stopped again stopped twice", () => {
  const rows = workerRows([...kill("k1", 1, [["ag_01", "w"]]), ...kill("k2", 30, [["ag_01", "w"]])], history(gone("ag_01", "w", 1), gone("ag_01", "w", 30)));
  assert.deepEqual(rows.map((r) => [r.title, r.entryId]), [["w stopped", "k1"], ["w stopped", "k2"]]);
});

test("a refused kill, the kill guide and other calls stop no one", () => {
  const rows = workerRows([
    call("k", 1, "agent_kill", {}), result("k", 1, {}, "ag_09 — unknown: no such worker", true),
    call("g", 2, "agent_ops", { op: "guide", about: "kill" }), result("g", 2, { op: "guide" }, "kill {id | ids}"),
    call("l", 3, "agent_ops", { op: "list" }), result("l", 3, { op: "list" }, "ag_01 (w) — killed"),
  ]);
  assert.deepEqual(rows, []);
});
