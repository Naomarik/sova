// Run: npx tsx --test server/insights-restored.test.ts
// Restored workers (§chat/subagents): a session nothing publishes live is rebuilt from its own
// durable worker records plus each worker's transcript, through the worker-transcript protocol.
// Uses a throwaway PI_CODING_AGENT_DIR and CLAUDE_CONFIG_DIR; ~/.pi and ~/.claude are never touched.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { WorkerInfo } from "../shared/protocol";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-restored-test-")));
const agentDir = join(root, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths
process.env.CLAUDE_CONFIG_DIR = join(root, "claude");
const sessionsDir = join(agentDir, "sessions", "--tmp-restored-test--");
const liveDir = join(agentDir, "sessions", "live");
const claudeProject = join(root, "claude", "projects", "-tmp-restored-test");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(liveDir, { recursive: true });
mkdirSync(claudeProject, { recursive: true });

const { decodeWorkers, getSessionInsight } = await import("./insights");
const { canonicalPath } = await import("./paths");
const { resumeWorker } = await import("./worker-resume");
const { resumeCommandOf } = await import("./harness/pi/commands");
const { resolvedModel } = await import("../pi-config/extensions/subagents/worker-transcript.ts");

after(() => rmSync(root, { recursive: true, force: true }));

const jsonl = (...lines: unknown[]) => lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
const T0 = Date.parse("2026-09-24T10:00:00.000Z");
const iso = (min: number) => new Date(T0 + min * 60_000).toISOString();

/** One manifest record as the subagents extension appends it. */
const manifest = (id: string, parentId: string, data: Record<string, unknown>) => ({
  type: "custom", id, parentId, timestamp: iso(1), customType: "subagents-worker-manifest",
  data: { v: 1, kind: "worker-manifest", at: T0 + 60_000, ...data },
});

// A pi worker's own session: two replies with cost, one cache-warm usage entry.
const piWorkerFile = canonicalPath(join(sessionsDir, "2026-09-24T10-01-00-000Z_pi-worker.jsonl"));
const piUsage = (input: number, output: number, cost: number) =>
  ({ input, output, cacheRead: 0, cacheWrite: 0, cost: { total: cost } });
writeFileSync(piWorkerFile, jsonl(
  { type: "session", version: 3, id: "pi-worker", timestamp: iso(1), cwd: "/tmp/restored-test" },
  { type: "custom", id: "w0", parentId: null, timestamp: iso(1), customType: "subagents-worker-session", data: { workerId: "ag_01" } },
  { type: "message", id: "w1", parentId: "w0", timestamp: iso(2), message: { role: "user", content: [{ type: "text", text: "go" }] } },
  { type: "message", id: "w2", parentId: "w1", timestamp: iso(3), message: { role: "assistant", provider: "zai", model: "glm-5.3", content: [{ type: "text", text: "done" }], usage: piUsage(100, 20, 0.5), stopReason: "stop" } },
  { type: "usage", id: "w3", parentId: "w2", timestamp: iso(4), kind: "cache_warm", provider: "zai", model: "glm-5.3", usage: piUsage(10, 0, 0.1) },
));

// A claude-code worker's record: tokens only, the same message repeated on two lines.
const claudeId = "0199aaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const ccLine = { type: "assistant", uuid: "c1", timestamp: iso(3), message: { id: "msg_1", role: "assistant", model: "claude-opus-4-6", content: [{ type: "text", text: "hi" }], usage: { input_tokens: 7, output_tokens: 70, cache_read_input_tokens: 700, cache_creation_input_tokens: 0 } } };
writeFileSync(join(claudeProject, `${claudeId}.jsonl`), jsonl(
  { type: "user", uuid: "c0", timestamp: iso(2), message: { role: "user", content: "go" } },
  ccLine,
  { ...ccLine, uuid: "c1b" },
));

/** The owner session: e1 → (x1 off-branch) and e1 → m1 → m2 → m3 → m4 (the active branch). */
function owner(): string {
  const path = canonicalPath(join(sessionsDir, "2026-09-24T10-00-00-000Z_owner.jsonl"));
  writeFileSync(path, jsonl(
    { type: "session", version: 3, id: "owner", timestamp: iso(0), cwd: "/tmp/restored-test" },
    { type: "message", id: "e1", parentId: null, timestamp: iso(0), message: { role: "user", content: [{ type: "text", text: "hi" }] } },
    // Rewound away: counted in the lifetime Σ (it was spent), never listed.
    manifest("x1", "e1", {
      workerId: "ag_05", backend: "pi", name: "abandoned",
      usageSnapshot: { input: 1000, output: 1000, cacheRead: 0, cacheWrite: 0, byModel: [], source: "snapshot", asOf: T0 + 5 * 60_000 },
    }),
    manifest("m1", "e1", {
      workerId: "ag_01", backend: "pi", name: "pi-worker", status: "running", modes: ["spec"],
      spec: { cwd: "/tmp/restored-test", model: "zai/glm-5.3", taskPreview: "go", wake: true },
      ref: { v: 1, backend: "pi", kind: "pi-session-file", locator: piWorkerFile },
    }),
    manifest("m2", "m1", {
      workerId: "ag_02", backend: "claude-code", name: "cc-worker", status: "waiting", modes: [],
      ref: { v: 1, backend: "claude-code", kind: "claude-session-id", locator: claudeId },
      // The live runner's last report: Claude's cost exists only here.
      usageSnapshot: { input: 7, output: 70, cacheRead: 700, cacheWrite: 0, cost: 0.42, byModel: [], source: "snapshot", asOf: T0 + 9 * 60_000 },
    }),
    // A backend Sova has no reader for, and nothing reported: unknown, which is not 0.
    manifest("m3", "m2", { workerId: "ag_03", backend: "future-backend", name: "future", status: "running" }),
    manifest("m4", "m3", {
      workerId: "ag_04", backend: "pi", name: "ended", status: "done", taskOutcome: "success", endedAt: T0 + 8 * 60_000,
      usageSnapshot: { input: 5, output: 5, cacheRead: 0, cacheWrite: 0, byModel: [], source: "snapshot", asOf: T0 + 8 * 60_000 },
    }),
  ));
  return path;
}

const byId = (workers: WorkerInfo[] | undefined) => new Map((workers ?? []).map((w) => [w.id, w]));

test("an unhosted session lists its active-branch workers, restored or ended, none working", async () => {
  const insight = await getSessionInsight(owner());
  const workers = byId(insight.workers);
  assert.deepEqual([...workers.keys()].sort(), ["ag_01", "ag_02", "ag_03", "ag_04"], "the rewound-away ag_05 is not listed");
  for (const w of workers.values()) assert.equal(w.working, false, `${w.id} has no process`);
  assert.equal(workers.get("ag_01")!.status, "restored");
  assert.ok(workers.get("ag_01")!.interruptedAt, "running at the restart: that turn never finished");
  assert.equal(workers.get("ag_02")!.status, "restored");
  assert.equal(workers.get("ag_02")!.interruptedAt, undefined, "idle at the restart: nothing was cut off");
  assert.equal(workers.get("ag_04")!.status, "done", "an ended worker keeps its ending");
  for (const w of workers.values()) assert.equal(w.resumable, undefined, "nothing can be resumed without a runtime");
});

test("a restored worker shows the modes its record names; none, or an older record, shows none", async () => {
  const workers = byId((await getSessionInsight(owner())).workers);
  assert.deepEqual(workers.get("ag_01")!.modes, ["spec"]);
  assert.ok(!("modes" in workers.get("ag_02")!), "given none: no field");
  assert.ok(!("modes" in workers.get("ag_04")!), "an older pi-config's record: no field");
});

test("restored workers name their transcripts and carry no spend (the usage ledger's)", async () => {
  const insight = await getSessionInsight(owner());
  const workers = byId(insight.workers);
  const pi = workers.get("ag_01")!;
  assert.equal(pi.sessionFile, piWorkerFile);
  const cc = workers.get("ag_02")!;
  assert.equal(cc.sessionId, claudeId);
  assert.equal(cc.provider, "claude code");
  for (const w of workers.values()) for (const k of ["usage", "usageSource", "usageAsOf"]) assert.ok(!(k in w), `${w.id}: ${k}`);
});

test("restored turns come from the transcript or the snapshot; started is the transcript's start, else the first record", async () => {
  const workers = byId((await getSessionInsight(owner())).workers);
  assert.equal(workers.get("ag_01")!.turns, 1, "one assistant reply in its pi transcript");
  assert.equal(workers.get("ag_02")!.turns, 1, "one Claude message, however many lines carry it");
  assert.ok(!("turns" in workers.get("ag_03")!), "unreadable and unreported: unknown, never 0");
  assert.ok(!("turns" in workers.get("ag_04")!), "a snapshot that never counted turns says nothing");
  assert.equal(workers.get("ag_01")!.startedAt, T0 + 60_000, "the pi transcript's header time");

  // No transcript: the FIRST record's time is its spawn; the newest record's is only its last word.
  const path = canonicalPath(join(sessionsDir, "2026-09-24T11-00-00-000Z_owner-first.jsonl"));
  writeFileSync(path, jsonl(
    { type: "session", version: 3, id: "owner-first", timestamp: iso(0), cwd: "/tmp/restored-test" },
    { type: "message", id: "e1", parentId: null, timestamp: iso(0), message: { role: "user", content: [{ type: "text", text: "hi" }] } },
    manifest("f1", "e1", { workerId: "ag_07", backend: "future-backend", name: "later", status: "running", at: T0 + 60_000 }),
    manifest("f2", "f1", {
      workerId: "ag_07", backend: "future-backend", status: "waiting", at: T0 + 30 * 60_000,
      usageSnapshot: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, turns: 3, byModel: [], source: "snapshot", asOf: T0 + 30 * 60_000 },
    }),
  ));
  const later = byId((await getSessionInsight(path)).workers).get("ag_07")!;
  assert.equal(later.startedAt, T0 + 60_000);
  assert.equal(later.lastActivity, T0 + 30 * 60_000);
  assert.equal(later.turns, 3, "the snapshot's count");
});

test("no lifetime Σ and no spend rows: what the workers spent is the usage ledger's", async () => {
  const insight = await getSessionInsight(owner());
  assert.equal("usageTotal" in insight, false);
  assert.equal("usage" in insight, false);
});

test("a live record wins: nothing is rebuilt from disk while a process publishes the workers", async () => {
  const path = owner();
  const file = join(liveDir, `p${process.pid}-restored.json`);
  writeFileSync(file, JSON.stringify({
    v: 1,
    heartbeat: Date.now(),
    session: { sessionFile: path, pid: process.pid, mode: "rpc", status: "idle" },
    presence: { status: "idle", workers: [
      { id: "ag_09", name: "live", status: "restored", backend: "claude-code", resumable: true, usageSource: "snapshot", usageAsOf: T0, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0.01 } },
    ], workerUsage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0.01, workers: 1, asOf: T0 } },
  }));
  try {
    const insight = await getSessionInsight(path);
    assert.deepEqual((insight.workers ?? []).map((w) => w.id), ["ag_09"]);
    assert.equal(insight.workers![0]!.resumable, true, "this server's own runtime: it can resume");
  } finally {
    rmSync(file, { force: true });
  }
});

test("restored workers carry their context fill; a claude-code window follows the spawn model, not the transcript's", async () => {
  // ag_02 of owner() names no spawn model: the transcript's bare id (claude-opus-4-6, not natively 1M) gives the 200k window.
  const plain = byId((await getSessionInsight(owner())).workers);
  assert.equal((plain.get("ag_01")!.context as { tokens: number }).tokens, 100, "input + cacheRead + cacheWrite of its last reply");
  assert.deepEqual(plain.get("ag_02")!.context, { tokens: 7 + 700, window: 200_000 });
  assert.equal(plain.get("ag_03")!.context, undefined, "no transcript: unknown, never 0");

  // Spawned as the [1m] variant: its transcript still writes the bare id (and so does its row).
  const ccId = "0199aaaa-bbbb-4ccc-8ddd-000000000011";
  writeFileSync(join(claudeProject, `${ccId}.jsonl`), jsonl({ ...ccLine, message: { ...ccLine.message, id: "msg_11" } }));
  // A pi worker whose last word is a compaction: explicitly compacted.
  const compacted = canonicalPath(join(sessionsDir, "2026-09-24T10-02-00-000Z_compacted.jsonl"));
  writeFileSync(compacted, jsonl(
    { type: "session", version: 3, id: "compacted", timestamp: iso(1), cwd: "/tmp/restored-test" },
    { type: "message", id: "k1", parentId: null, timestamp: iso(2), message: { role: "assistant", provider: "zai", model: "glm-5.3", content: [], usage: piUsage(500, 5, 0), stopReason: "stop" } },
    { type: "compaction", id: "k2", parentId: "k1", timestamp: iso(3), summary: "…" },
  ));
  const path = canonicalPath(join(sessionsDir, "2026-09-24T10-00-00-000Z_owner-1m.jsonl"));
  writeFileSync(path, jsonl(
    { type: "session", version: 3, id: "owner-1m", timestamp: iso(0), cwd: "/tmp/restored-test" },
    manifest("n1", null as never, {
      workerId: "ag_11", backend: "claude-code", name: "opus-1m", status: "waiting",
      spec: { cwd: "/tmp/restored-test", model: "claude-opus-4-6[1m]", taskPreview: "go", wake: true },
      ref: { v: 1, backend: "claude-code", kind: "claude-session-id", locator: ccId },
    }),
    manifest("n2", "n1", {
      workerId: "ag_12", backend: "pi", name: "compacted", status: "waiting",
      ref: { v: 1, backend: "pi", kind: "pi-session-file", locator: compacted },
    }),
  ));
  const workers = byId((await getSessionInsight(path)).workers);
  const cc = workers.get("ag_11")!;
  assert.equal(cc.model, "claude-opus-4-6", "the row names what it ran under (labelled \"Opus 4.6\"); the window is the spawn model's");
  assert.equal(cc.contextWindow, 1_000_000);
  assert.deepEqual(cc.context, { tokens: 707, window: 1_000_000 });
  assert.equal(workers.get("ag_12")!.context, "compacted");
});

test("live workers' fill comes off their transcripts' tails; a remote placeholder path says nothing", async () => {
  const path = owner();
  // The owner's manifests know ag_02 as a claude-code worker; give this session a [1m] spawn record.
  const withSpawn = canonicalPath(join(sessionsDir, "2026-09-24T10-00-00-000Z_owner-live.jsonl"));
  writeFileSync(withSpawn, readFileSync(path, "utf8") + jsonl(manifest("m9", "m4", {
    workerId: "ag_21", backend: "claude-code", name: "live-cc", status: "waiting",
    spec: { cwd: "/tmp/restored-test", model: "claude-opus-4-6[1m]", taskPreview: "go", wake: true },
  })));
  const { targetsRoot } = await import("./targets");
  const remote = join(targetsRoot(), "box", "home", "x.jsonl");
  mkdirSync(join(targetsRoot(), "box", "home"), { recursive: true });
  writeFileSync(remote, readFileSync(piWorkerFile));
  const file = join(liveDir, `p${process.pid}-context.json`);
  writeFileSync(file, JSON.stringify({
    v: 1,
    heartbeat: Date.now(),
    session: { sessionFile: withSpawn, pid: process.pid, mode: "rpc", status: "idle" },
    presence: { status: "idle", workers: [
      { id: "ag_20", name: "pi", status: "running", backend: "pi", model: "zai/glm-5.3", sessionFile: piWorkerFile },
      // An extension-restored claude-code worker: its record's model has lost the [1m].
      // claude-opus-4-6: not natively 1M, so only the spawn model can name a 1M window.
      { id: "ag_21", name: "cc", status: "restored", backend: "claude-code", model: "claude-opus-4-6", sessionId: claudeId },
      { id: "ag_22", name: "far", status: "running", backend: "pi", model: "zai/glm-5.3", sessionFile: remote },
    ] },
  }));
  try {
    const workers = byId((await getSessionInsight(withSpawn)).workers);
    assert.equal((workers.get("ag_20")!.context as { tokens: number }).tokens, 100);
    assert.equal(workers.get("ag_21")!.contextWindow, 1_000_000, "the manifest's spawn model names the window");
    assert.equal(workers.get("ag_21")!.model, "claude-opus-4-6", "the label is the model that answered, with no variant");
    assert.deepEqual(workers.get("ag_21")!.context, { tokens: 707, window: 1_000_000 });
    assert.ok(!("context" in workers.get("ag_22")!), "a remote target's placeholder is never read");
  } finally {
    rmSync(file, { force: true });
  }
});

test("decodeWorkers: `resumable` only from this server's own runtime; a record's usage fields are not decoded", () => {
  const presence = { workers: [
    { id: "ag_01", name: "a", status: "restored", resumable: true, usageSource: "none", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
    { id: "ag_02", name: "b", status: "done", resumable: true, usageSource: "snapshot", usageAsOf: 5, interruptedAt: 4 },
  ] };
  const [a, b] = decodeWorkers(presence) as [WorkerInfo, WorkerInfo];
  assert.equal(a.resumable, undefined, "a TUI's ghost is not ours to start");
  assert.equal(a.working, false, "restored is idle");
  for (const k of ["usage", "usageSource", "usageAsOf"]) assert.ok(!(k in a) && !(k in b), k);
  assert.equal(b.interruptedAt, 4);
  const hosted = decodeWorkers(presence, true);
  assert.equal(hosted[0]!.resumable, true);
  assert.equal(hosted[1]!.resumable, true, "an ended worker can be resumable too");
});

test("resumeWorker runs only the subagents extension's own agent-resume, and passes its refusal through", async () => {
  const calls: string[] = [];
  const own = { sourceInfo: { path: "/x/pi-config/extensions/subagents/index.ts" }, handler: async (args: string) => void calls.push(args) };
  const foreign = { sourceInfo: { path: "/x/extensions/other/index.ts" }, handler: async () => void calls.push("foreign") };
  assert.equal(resumeCommandOf({ getCommand: () => foreign }), undefined, "a same-named command elsewhere never runs");
  assert.equal(resumeCommandOf({ getCommand: () => own }), own);

  let after = 0;
  const host = (cmd: typeof own | undefined, isForeign = false) => ({
    command: () => cmd, foreign: () => isForeign, commandContext: () => ({}), beforeCommand: () => {}, afterCommand: () => void after++,
  });
  assert.deepEqual(await resumeWorker(host(own), "ag_03"), { ok: true });
  assert.deepEqual(calls, ["ag_03"]);
  const none = await resumeWorker(host(undefined), "ag_03");
  assert.equal(none.ok, false);
  const busy = await resumeWorker(host(own, true), "ag_03");
  assert.ok(!busy.ok && busy.status === 409);
  assert.deepEqual(calls, ["ag_03"], "a foreign writer: nothing started");
  const refusing = { ...own, handler: async () => { throw new Error("ag_03 is already running."); } };
  const refused = await resumeWorker(host(refusing), "ag_03");
  assert.deepEqual(refused, { ok: false, status: 409, error: "ag_03 is already running." });
  assert.equal(after, 2, "afterCommand runs whether the handler took it or threw");
});

test("a team member is a team worker, hosted or not, under the model it actually ran", async () => {
  const path = canonicalPath(join(sessionsDir, "2026-09-24T11-00-00-000Z_team.jsonl"));
  const team = {
    type: "custom", id: "t1", parentId: "e1", timestamp: iso(1), customType: "subagents-team-v1",
    data: { version: 1, op: "create", team: { id: "team_01", name: "duo", objective: "", createdAt: T0 },
      members: [{ workerId: "ag_02", role: "checker", backend: "claude-code", model: "haiku", ownedPaths: [], addedAt: T0 }] },
  };
  writeFileSync(path, jsonl(
    { type: "session", version: 3, id: "team", timestamp: iso(0), cwd: "/tmp/restored-test" },
    { type: "message", id: "e1", parentId: null, timestamp: iso(0), message: { role: "user", content: [{ type: "text", text: "hi" }] } },
    team,
    manifest("m1", "t1", {
      workerId: "ag_02", backend: "claude-code", name: "checker", status: "waiting",
      spec: { cwd: "/tmp/restored-test", model: "haiku", taskPreview: "check", wake: true },
      team: { teamId: "team_01", role: "checker" },
      ref: { v: 1, backend: "claude-code", kind: "claude-session-id", locator: claudeId },
    }),
  ));
  const rowsOf = (insight: Awaited<ReturnType<typeof getSessionInsight>>) =>
    (insight.workers ?? []).map((w) => `${w.teamId ? "team" : "subagents"}:${w.model}`);

  const unhosted = await getSessionInsight(path);
  // The transcript's resolved id, as the running record names it (no "claude/" prefix), not the
  // spawn alias "haiku": one label running, restored and resumed.
  assert.deepEqual(rowsOf(unhosted), ["team:claude-opus-4-6"]);

  const file = join(liveDir, `p${process.pid}-team.json`);
  writeFileSync(file, JSON.stringify({
    v: 1,
    heartbeat: Date.now(),
    session: { sessionFile: path, pid: process.pid, mode: "rpc", status: "idle" },
    presence: { status: "idle", workers: [
      { id: "ag_02", name: "checker", status: "restored", backend: "claude-code", model: "claude-opus-4-6", usageSource: "transcript", usage: { input: 7, output: 70, cacheRead: 700, cacheWrite: 0 } },
    ] },
  }));
  try {
    assert.deepEqual(rowsOf(await getSessionInsight(path)), ["team:claude-opus-4-6"], "hosted: the same row, not subagents");
  } finally {
    rmSync(file, { force: true });
  }
});

test("resolvedModel (the protocol's one copy): transcript model, else the snapshot's biggest row, else the spawn model", () => {
  const row = (model: string, input: number) => ({ model, input, output: 0, cacheRead: 0, cacheWrite: 0 });
  const m = (byModel: ReturnType<typeof row>[] = [], backend = "claude-code") => ({
    v: 1, workerId: "ag_09", backend, at: 0, spec: { cwd: "/tmp", model: "haiku", taskPreview: "", wake: false },
    usageSnapshot: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, byModel, source: "snapshot" },
  }) as any;
  assert.equal(resolvedModel(m(), { summary: { model: "claude/claude-haiku-4-5-20251001" } as any }), "claude-haiku-4-5-20251001", "the running record's form: no claude/ prefix");
  assert.equal(resolvedModel(m([row("claude/claude-sonnet-5", 1), row("claude/claude-haiku-4-5-20251001", 9)]), undefined), "claude-haiku-4-5-20251001");
  assert.equal(resolvedModel(m(), undefined), "haiku", "nothing resolved yet: the spawn model");
  assert.equal(resolvedModel(m([], "pi"), { summary: { model: "zai/glm-5.3" } as any }), "zai/glm-5.3", "pi refs keep their provider");
});

// ── A team member that never ran (§app.team-briefing/switch) ────────────────────────────────────
test("a member created with its role alone and never briefed reads restored, never interrupted", async () => {
  // Its own worker file holds nothing but the header: the record the extension writes for such a member says
  // it is waiting (the idle form), which is what says "Restored" rather than a turn that was cut off.
  const unbriefedFile = canonicalPath(join(sessionsDir, "2026-09-24T10-01-30-000Z_brief-waiting.jsonl"));
  writeFileSync(unbriefedFile, jsonl(
    { type: "session", version: 3, id: "brief-waiting", timestamp: iso(1), cwd: "/tmp/restored-test" },
    { type: "custom", id: "b0", parentId: null, timestamp: iso(1), customType: "subagents-worker-session", data: { workerId: "ag_06" } },
  ));
  const path = canonicalPath(join(sessionsDir, "2026-09-24T10-00-30-000Z_team-waiting.jsonl"));
  writeFileSync(path, jsonl(
    { type: "session", version: 3, id: "team-waiting", timestamp: iso(0), cwd: "/tmp/restored-test" },
    { type: "message", id: "t1", parentId: null, timestamp: iso(0), message: { role: "user", content: [{ type: "text", text: "team?" }] } },
    manifest("w1", "t1", {
      workerId: "ag_06", backend: "pi", name: "brief-waiting", status: "waiting",
      team: { teamId: "team_01", role: "writer" },
      spec: { cwd: "/tmp/restored-test", model: "zai/glm-5.3", wake: false },
      ref: { v: 1, backend: "pi", kind: "pi-session-file", locator: unbriefedFile },
    }),
  ));
  const worker = byId((await getSessionInsight(path)).workers).get("ag_06")!;
  assert.equal(worker.status, "restored", "a member with no turn is restored, as any idle worker is");
  assert.equal(worker.interruptedAt, undefined, "nothing was cut off: it never ran");
  assert.equal(worker.working, false, "nothing runs it: its row is never working");
  assert.equal(worker.preview, undefined, "no task, so nothing to preview");
});
