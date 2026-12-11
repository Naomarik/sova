// Run: npx tsx --test server/insights-workers.test.ts
// Uses a throwaway PI_CODING_AGENT_DIR in the OS temp dir; ~/.pi is never read or written.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { WorkerInfo } from "../shared/protocol";

const agentDir = mkdtempSync(join(tmpdir(), "sova-insights-test-"));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths
const sessionsDir = join(agentDir, "sessions", "--tmp-insights-test--");
const liveDir = join(agentDir, "sessions", "live");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(liveDir, { recursive: true });

const { decodeWorkers, getAgentsInsight, getSessionInsight } = await import("./insights");
const { canonicalPath } = await import("./paths");

after(() => rmSync(agentDir, { recursive: true, force: true }));

function session(id: string): string {
  const path = join(sessionsDir, `2026-09-20T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-09-20T00:00:00.000Z", cwd: "/tmp" })}\n`);
  return canonicalPath(path);
}

const workerFile = join(sessionsDir, "2026-09-20T00-01-00-000Z_worker.jsonl");

test("decodeWorkers carries the worker's sessionFile/sessionId, dropping non-strings and empties", () => {
  const workers = decodeWorkers({ workers: [
    { id: "ag_01", name: "pi", status: "running", backend: "pi", sessionFile: workerFile, sessionId: "0199-w" },
    { id: "ag_02", name: "claude", status: "waiting", backend: "claude-code", sessionId: "claude-123" },
    { id: "ag_03", name: "bad", status: "running", sessionFile: 42, sessionId: "" },
  ] });
  assert.equal(workers.length, 3);
  const [pi, claude, bad] = workers as [WorkerInfo, WorkerInfo, WorkerInfo];
  assert.equal(pi.sessionFile, workerFile);
  assert.equal(pi.sessionId, "0199-w");
  assert.equal(claude.sessionFile, undefined);
  assert.equal(claude.sessionId, "claude-123");
  assert.ok(!("sessionFile" in bad) && !("sessionId" in bad));
  assert.equal(bad.name, "bad");
});

test("decodeWorkers carries the modes a worker was given, whole or not at all", () => {
  const workers = decodeWorkers({ workers: [
    { id: "ag_01", name: "a", status: "running", modes: ["spec"] },
    { id: "ag_02", name: "b", status: "running" },
    { id: "ag_03", name: "c", status: "running", modes: [] },
    { id: "ag_04", name: "d", status: "running", modes: ["spec", 7] },
    { id: "ag_05", name: "e", status: "running", modes: "spec" },
  ] }) as WorkerInfo[];
  assert.deepEqual(workers[0]!.modes, ["spec"]);
  for (const w of workers.slice(1)) assert.ok(!("modes" in w), `${w.id}: absent, never a partial list`);
  // Round trip through the wire: what the pane reads is exactly what was published.
  assert.deepEqual((JSON.parse(JSON.stringify(workers[0])) as WorkerInfo).modes, ["spec"]);
});

test("decodeWorkers carries the plan a worker started from (§chat.alignment/worker-handoff): its id and title, whole or not at all", () => {
  const plan = { id: "al_3", title: "Export settings" };
  const workers = decodeWorkers({ workers: [
    { id: "ag_01", name: "a", status: "running", plan },
    { id: "ag_02", name: "b", status: "running" },
    { id: "ag_03", name: "c", status: "running", plan: { id: "al_3" } },
    { id: "ag_04", name: "d", status: "running", plan: { id: "3", title: "Export settings" } },
    { id: "ag_05", name: "e", status: "running", plan: { id: "al_3", title: "" } },
    { id: "ag_06", name: "f", status: "running", plan: { id: "al_3", title: "x".repeat(121) } },
    { id: "ag_07", name: "g", status: "running", plan: "al_3" },
    { id: "ag_08", name: "h", status: "running", plan: { id: "al_3", title: "Export settings" }, modes: ["spec"] },
  ] }) as WorkerInfo[];
  assert.deepEqual(workers[0]!.plan, plan, "the row's mark names the plan");
  for (const w of workers.slice(1, 7)) assert.ok(!("plan" in w), `${w.id}: absent, never half a plan`);
  assert.deepEqual(workers[7]!.plan, plan, "and it sits beside the modes a worker was given, never in them");
  assert.deepEqual(workers[7]!.modes, ["spec"]);
  assert.deepEqual((JSON.parse(JSON.stringify(workers[0])) as WorkerInfo).plan, plan, "the wire keeps it as published");
});

test("decodeWorkers carries a worker's turns (model replies): a non-negative integer, else unknown", () => {
  const workers = decodeWorkers({ workers: [
    { id: "ag_01", name: "a", status: "running", turns: 12 },
    { id: "ag_02", name: "b", status: "running", turns: 0 },
    { id: "ag_03", name: "c", status: "running" },
    { id: "ag_04", name: "d", status: "running", turns: -2 },
    { id: "ag_05", name: "e", status: "running", turns: 1.5 },
    { id: "ag_06", name: "f", status: "running", turns: "4" },
    // Beside usage, not in it: a record whose usage was trimmed keeps its count.
    { id: "ag_07", name: "g", status: "running", turns: 3, usage: "trimmed" },
  ] }) as WorkerInfo[];
  assert.deepEqual(workers.map((w) => w.turns), [12, 0, undefined, undefined, undefined, undefined, 3]);
  for (const w of workers.slice(2, 6)) assert.ok(!("turns" in w), `${w.id}: unknown is absent, never 0`);
  assert.ok(!("usage" in workers[6]!), "a record's usage is the TUI's, never decoded");
});

test("decodeWorkers carries a worker's team id: a non-empty string, else absent", () => {
  const workers = decodeWorkers({ workers: [
    { id: "ag_01", name: "a", status: "running", teamId: "team_01" },
    { id: "ag_02", name: "b", status: "running" },
    { id: "ag_03", name: "c", status: "running", teamId: "" },
    { id: "ag_04", name: "d", status: "running", teamId: 2 },
  ] }, true) as WorkerInfo[];
  assert.equal(workers[0]!.teamId, "team_01");
  for (const w of workers.slice(1)) assert.ok(!("teamId" in w), `${w.id}: absent`);
  // The ws `workers` rows are this decode of the session's own record (ChatSession.workersSnapshot).
  assert.equal((JSON.parse(JSON.stringify(workers[0])) as WorkerInfo).teamId, "team_01");
});

test("decodeWorkers names each worker's provider: the ref's, the catalog's, or claude code", () => {
  // A bare id resolves through pi's cached catalogs — models-store.json in this throwaway dir.
  writeFileSync(join(agentDir, "models-store.json"), JSON.stringify({ zai: { models: [{ id: "glm-5.3" }] } }));
  const byId = new Map(
    decodeWorkers({ workers: [
      { id: "ag_11", name: "ref", status: "running", backend: "pi", model: "zai/glm-5.4" },
      { id: "ag_12", name: "bare", status: "running", backend: "pi", model: "glm-5.3" },
      { id: "ag_13", name: "cc", status: "waiting", backend: "claude-code", model: "opus[1m]" },
      { id: "ag_14", name: "unknown", status: "waiting", backend: "pi", model: "made-up-model" },
      { id: "ag_15", name: "none", status: "waiting", backend: "pi" },
    ] }).map((w) => [w.id, w]),
  );
  assert.equal(byId.get("ag_11")!.provider, "zai", "a ref keeps its own prefix");
  assert.equal(byId.get("ag_12")!.provider, "zai", "a bare id comes from the cached catalog");
  assert.equal(byId.get("ag_13")!.provider, "claude code", "the claude-code backend names its own route");
  assert.equal(byId.get("ag_14")!.provider, undefined, "an unknown model gets no provider, never a guess");
  assert.equal(byId.get("ag_15")!.provider, undefined, "no model, no provider");
});

test("getSessionInsight returns this session's own live workers", async () => {
  const own = session("own-workers");
  writeFileSync(join(liveDir, `p${process.pid}-aaaaaaaa.json`), JSON.stringify({
    v: 1,
    heartbeat: Date.now(),
    session: { sessionFile: own, pid: process.pid, mode: "rpc", status: "idle" },
    presence: { status: "idle", workers: [
      { id: "ag_01", name: "reviewer", status: "running", backend: "pi", sessionFile: workerFile, sessionId: "0199-w" },
    ] },
  }));
  const insight = await getSessionInsight(own);
  assert.equal(insight.workers?.length, 1);
  const worker = insight.workers![0]!;
  assert.equal(worker.id, "ag_01");
  assert.equal(worker.working, true);
  assert.equal(worker.sessionFile, workerFile);
  assert.equal(worker.sessionId, "0199-w");
});

test("a never-live session yields workers: []", async () => {
  const insight = await getSessionInsight(session("never-live"));
  assert.deepEqual(insight.workers, []);
});

test("no spend is counted here: a spent branch and a record with worker usage carry no usage, usageTotal", async () => {
  const path = session("usage-main");
  writeFileSync(path, [
    JSON.stringify({ type: "session", version: 3, id: "usage-main", timestamp: "2026-09-20T00:00:00.000Z", cwd: "/tmp" }),
    JSON.stringify({ type: "message", id: "m1", parentId: null, message: { role: "user", content: [{ type: "text", text: "hi" }] } }),
    JSON.stringify({ type: "model_change", id: "c1", parentId: "m1", model: { provider: "zai", id: "glm-5.3" } }),
    JSON.stringify({ type: "message", id: "m2", parentId: "c1", message: { role: "assistant", provider: "zai", model: "glm-5.3", usage: { input: 100, output: 10, cacheRead: 5, cacheWrite: 0, cost: { total: 0.25 } }, content: [] } }),
    JSON.stringify({ type: "model_change", id: "c2", parentId: "m2", model: { provider: "anthropic", id: "claude-opus-5" } }),
    JSON.stringify({ type: "message", id: "m3", parentId: "c2", message: { role: "assistant", provider: "anthropic", model: "claude-opus-5", usage: { input: 200, output: 20, cacheRead: 0, cacheWrite: 7, cost: { total: 0.5 } }, content: [] } }),
    JSON.stringify({ type: "message", id: "m4", parentId: "m3", message: { role: "assistant", provider: "anthropic", model: "claude-opus-5", usage: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }, content: [] } }), // same model: one row
    JSON.stringify({ type: "message", id: "m5", parentId: "m4", message: { role: "assistant", provider: "anthropic", model: "claude-opus-5", usage: null, content: [] } }), // no usage: skipped
  ].join("\n") + "\n");
  const own = session("usage-own");
  writeFileSync(own, [
    JSON.stringify({ type: "session", version: 3, id: "usage-own", timestamp: "2026-09-20T00:00:00.000Z", cwd: "/tmp" }),
    JSON.stringify({ type: "message", id: "m1", parentId: null, message: { role: "user", content: [{ type: "text", text: "hi" }] } }),
    JSON.stringify({ type: "model_change", id: "c1", parentId: "m1", model: { provider: "zai", id: "glm-5.3" } }),
    JSON.stringify({ type: "message", id: "m2", parentId: "c1", message: { role: "assistant", provider: "zai", model: "glm-5.3", usage: { input: 100, output: 10, cacheRead: 5, cacheWrite: 0, cost: { total: 0.25 } }, content: [] } }),
    JSON.stringify({ type: "model_change", id: "c2", parentId: "m2", model: { provider: "anthropic", id: "claude-opus-5" } }),
    JSON.stringify({ type: "message", id: "m3", parentId: "c2", message: { role: "assistant", provider: "anthropic", model: "claude-opus-5", usage: { input: 200, output: 20, cacheRead: 0, cacheWrite: 7, cost: { total: 0.5 } }, content: [] } }),
    JSON.stringify({ type: "message", id: "m4", parentId: "m3", message: { role: "assistant", provider: "anthropic", model: "claude-opus-5", usage: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }, content: [] } }), // same model: one row
    JSON.stringify({ type: "message", id: "m5", parentId: "m4", message: { role: "assistant", provider: "anthropic", model: "claude-opus-5", usage: null, content: [] } }), // no usage: skipped
  ].join("\n") + "\n");
  writeFileSync(join(liveDir, `p${process.pid}-bbbbbbbb.json`), JSON.stringify({
    v: 1,
    heartbeat: Date.now(),
    session: { sessionFile: own, pid: process.pid, mode: "rpc", status: "idle" },
    presence: {
      status: "idle",
      workers: [
        { id: "ag_1", name: "coder", status: "done", backend: "pi", model: "zai/glm-5.3", usage: { input: 50, output: 5, cacheRead: 0, cacheWrite: 0, cost: 0.1 } },
        { id: "ag_2", name: "planner", status: "done", backend: "claude-code", model: "opus[1m]", usage: { input: 70, output: 8, cacheRead: 2, cacheWrite: 0 } },
        { id: "ag_3", name: "fresh", status: "running", backend: "pi", model: "zai/glm-5.3" }, // no usage yet
      ],
      workerUsage: { input: 120, output: 13, cacheRead: 2, cacheWrite: 0, workers: 3 },
    },
  }));
  const insight = await getSessionInsight(own);
  assert.equal(insight.workers?.length, 3, "the workers are still listed");
  for (const i of [insight, await getSessionInsight(path)]) {
    assert.equal("usage" in i, false, "spend is the usage ledger's: no branch tally");
    assert.equal("usageTotal" in i, false, "nor the record's lifetime worker Σ");
  }
  const agents = await getAgentsInsight();
  assert.equal(agents.sessions.some((s) => "usageTotal" in s), false);
});
