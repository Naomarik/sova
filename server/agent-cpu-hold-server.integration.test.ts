// Run: SOVA_HOLD_PROOF=1 pnpm test:int -- server/agent-cpu-hold-server.integration.test.ts, on Linux with a systemd
// user manager. al_1 a6's server-level proof: a hermetic copy of this tree, its own slice names and its own hold ON
// (SOVA_AGENT_CPU=own), places the hold from a REAL merge-queue step through runInLimit (a dry run of a setup branch
// whose new check is a busy loop), while chats and workers started through the copy's own server run as systemd units
// of its chats leaf and stay inside the one allowance. It starts 10 chats + 10 workers under the hold and 10 + 10 with
// no hold, all landing well inside the 60 s budget, and it runs the same dry run on a server whose env leaves the hold
// off (the red control: no hold at all). Never the machine's real sova.slice, its chats, jobs, services or checks:
// every name is the copy's own (server/agent-slices.ts), and everything is thrown away at the end.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { processFacts } from "../pi-config/extensions/process-facts/process-facts.ts";
import { heldQuotaPercent, sliceTree, type SliceTree } from "./agent-slices";
import { sliceCgroupPath, userManagerCgroup } from "./project-services/drivers";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";

const ROOT = resolve(import.meta.dirname, "..");
/** A measurement, not an everyday path: `SOVA_HOLD_PROOF=1`, or the marker the sandboxed worker that wrote it can leave. */
const PROOF = process.env.SOVA_HOLD_PROOF === "1" || existsSync(join(ROOT, ".cache", "hold-proof", "run"));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, fn: () => Promise<T | undefined | false>, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(100);
  }
}
const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * 0.95))] ?? 0;

/** `systemctl --user` as a shell would run it. */
const run = (file: string, args: string[], timeoutMs = 30_000) =>
  new Promise<{ code: number; stdout: string; stderr: string }>((done) =>
    execFile(file, ["--user", ...args], { timeout: timeoutMs, maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1) : 0;
      done({ code, stdout: String(stdout), stderr: String(stderr || (err ? err.message : "")) });
    }),
  );
const systemctl = (args: string[]) => run("systemctl", args);

/** A slice's CPU quota in cores from the user manager's cgroup tree, or null (none, or not there). */
function quotaCores(slice: string): number | null {
  const manager = userManagerCgroup();
  if (!manager) return null;
  try {
    const [quota, period] = readFileSync(join(manager, sliceCgroupPath(slice), "cpu.max"), "utf8").trim().split(" ");
    if (!quota || quota === "max") return null;
    return Math.round((Number(quota) / Number(period)) * 100) / 100;
  } catch {
    return null;
  }
}
/** A slice's and its descendants' `usage_usec` now, or null. */
function usageUsec(slice: string): number | null {
  const manager = userManagerCgroup();
  if (!manager) return null;
  try {
    const m = /^usage_usec (\d+)$/m.exec(readFileSync(join(manager, sliceCgroupPath(slice), "cpu.stat"), "utf8"));
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}
/** Cores a slice used between two readings, over the wall time between them. */
async function coresDuring(slice: string, ms: number): Promise<number> {
  const a = usageUsec(slice);
  const started = Date.now();
  await sleep(ms);
  const b = usageUsec(slice);
  assert.notEqual(a, null, `${slice} has a cgroup to read`);
  assert.notEqual(b, null, `${slice} has a cgroup to read`);
  return (b! - a!) / ((Date.now() - started) * 1_000);
}
/** The slices a pid runs in, from its own cgroup line (Linux). */
const cgroupOf = (pid: number): string => {
  try {
    return readFileSync(`/proc/${pid}/cgroup`, "utf8");
  } catch {
    return "";
  }
};
/** Every live process whose environment names the agent dir (the chats and workers of the copy's server). */
function processesOf(agentDir: string, serverPid: number): Map<number, Record<string, string>> {
  const out = new Map<number, Record<string, string>>();
  for (const [pid, env] of processFacts().environments() ?? []) {
    if (pid === process.pid || pid === serverPid) continue;
    if (env.PI_CODING_AGENT_DIR === agentDir && env.SOVA_CHAT_ID) out.set(pid, env);
  }
  return out;
}

/** A throwaway git project: a target with no checks, and a setup branch that adds one bounded busy check. A dry run
    of the setup branch runs that check through runInLimit in the server's own process, which is the hold's one caller. */
function scratchProject(dir: string, busySeconds: number): { root: string; branch: string } {
  const root = join(dir, "busy-project");
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.email=proof@example.invalid", "-c", "user.name=proof", "-c", "commit.gpgsign=false", ...args], { cwd: root, stdio: "ignore" });
  mkdirSync(join(root, ".sova"), { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "master", root]);
  writeFileSync(join(root, ".sova", "project.json"), `${JSON.stringify({ version: 1, merge: { checks: "none" } }, null, 2)}\n`);
  writeFileSync(join(root, "README.md"), "# busy\n");
  git("add", "-A");
  git("commit", "-q", "-m", "target: no checks");
  git("checkout", "-q", "-b", "setup/busy");
  // Its own clock bounds it: the check spins `threads` worker threads for busySeconds and then passes, so it wants
  // more CPU than its quarter, the step ends by itself, the hold lifts, and no failure rerun starts a second step.
  const busyArgv = ["node", "-e", `const { Worker } = require("node:worker_threads"); for (let i = 0; i < 14; i++) new Worker("while (true) {}", { eval: true }); setTimeout(() => process.exit(0), ${busySeconds * 1000});`];
  writeFileSync(join(root, ".sova", "project.json"), `${JSON.stringify({ version: 1, merge: { checks: [{ id: "busy", label: "Busy", run: busyArgv, timeout: busySeconds + 120 }] } }, null, 2)}\n`);
  git("add", "-A");
  git("commit", "-q", "-m", "setup: one busy check");
  // The main checkout back on the target: the queue lands there, and the dry run compares the branch with it.
  git("checkout", "-q", "master");
  return { root, branch: "setup/busy" };
}

/** A copy's own tree, its server, and the pieces both rounds use. */
interface Copy {
  server: HermeticServer;
  tree: SliceTree;
  limit: number;
  allowance: number;
  api: (method: string, path: string, body?: unknown) => Promise<{ status: number; body: any }>;
  log: () => string;
}
async function startCopy(tree: SliceTree, limit: number, opts: { hold: boolean; project: { root: string } }): Promise<Copy> {
  const server = await startHermeticServer({
    extensions: ["subagents"],
    prepare: ({ agentDir }) => {
      mkdirSync(join(agentDir, "sova"), { recursive: true });
      writeFileSync(join(agentDir, "sova", "agent-cpu.json"), `${JSON.stringify({ maxCores: limit }, null, 2)}\n`);
    },
    env: {
      SOVA_AGENT_CPU: opts.hold ? "own" : "off",
      SOVA_CEILING_SLICE: tree.ceiling,
      SOVA_AGENTS_SLICE: tree.agents,
      SOVA_CHAT_DRIVER: "systemd",
      SOVA_CHAT_IDLE_MIN: "0",
      // The user manager the copy holds its own slices with (the hermetic server strips XDG_* to keep a server away from
      // the caller's session; this proof's copy is meant to reach it, and only its own slices).
      ...(process.env.XDG_RUNTIME_DIR ? { XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR } : {}),
      ...(process.env.DBUS_SESSION_BUS_ADDRESS ? { DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS } : {}),
    },
  });
  const headers = { "x-sova-token": server.token, "content-type": "application/json" };
  const api = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${server.base}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await r.text();
    try {
      return { status: r.status, body: JSON.parse(text) };
    } catch {
      return { status: r.status, body: text };
    }
  };
  const made = await api("POST", "/api/projects", { root: opts.project.root, name: "busy-project" });
  assert.equal(made.status, 201, `the project registered with the copy: ${JSON.stringify(made.body)}`);
  return { server, tree, limit, allowance: heldQuotaPercent(limit) / 100, api, log: () => server.log() };
}

/** One chat of the copy, its socket, and its hello. */
interface Open {
  path: string;
  ws: WebSocket;
  frames: any[];
  helloMs: number;
}
async function openChat(c: Copy): Promise<Open> {
  const ses = (await c.api("POST", "/api/sessions", { cwd: c.server.work })).body as { id: string; path: string };
  const ws = new WebSocket(`${c.server.base.replace("http", "ws")}/ws/chat?path=${encodeURIComponent(ses.path)}&wire=2`, { headers: { "x-sova-token": c.server.token } } as never);
  const frames: any[] = [];
  ws.addEventListener("message", (e) => frames.push(JSON.parse(String(e.data))));
  const t0 = performance.now();
  await until(`chat ${ses.id}'s hello`, async () => frames.some((f) => f.type === "hello"), 60_000);
  return { path: ses.path, ws, frames, helloMs: Math.round(performance.now() - t0) };
}
/** Send a prompt on the chat's socket, as the page does. */
const prompt = (o: Open, text: string, id: string) => o.ws.send(JSON.stringify({ type: "prompt", text, clientId: id }));
/** A chat's first tool result (the mock model's one tool call) within `ms`; the transcript's own rows. */
async function firstToolResult(c: Copy, path: string, ms: number): Promise<number> {
  const t0 = performance.now();
  await until(
    `a tool result in ${path.split("/").pop()}`,
    async () => {
      const t = await c.api("GET", `/api/transcript?path=${encodeURIComponent(path)}`);
      return Array.isArray(t.body?.items) && t.body.items.some((i: { kind?: string }) => i.kind === "tool-result");
    },
    ms,
  );
  return Math.round(performance.now() - t0);
}
/** Busy chats: `count` chats each spinning `threads` shells for about a minute (the [[bash:]] directive the stand-in
    model runs), so the copy's allowance is fully drawn while the measured starts run. */
async function busyChats(c: Copy, count: number, threads: number): Promise<void> {
  const chats = await Promise.all(Array.from({ length: count }, () => openChat(c)));
  const spins = Array.from({ length: threads }, () => "(while :; do :; done) &").join(" ");
  for (const [i, o] of chats.entries()) prompt(o, `[[bash:${spins} sleep 90]]`, `load-${i}`);
  // Each chat's own shell command started (its tool call row): only then is the allowance really drawn.
  await Promise.all(
    chats.map((o) =>
      until(
        "a busy chat's shell",
        async () => {
          const t = await c.api("GET", `/api/transcript?path=${encodeURIComponent(o.path)}`);
          return Array.isArray(t.body?.items) && t.body.items.some((i: { kind?: string }) => i.kind === "tool-call");
        },
        60_000,
      ),
    ),
  );
  await sleep(3_000);
}
/** 10 chats and 10 workers (one spawn from each chat), all started through the copy's server; their start times. */
async function starts(c: Copy): Promise<{ chats: number[]; workers: number[]; workerPids: number[] }> {
  const opened: Open[] = [];
  const chats = await Promise.all(
    Array.from({ length: 10 }, async () => {
      const o = await openChat(c);
      opened.push(o);
      return o.helloMs;
    }),
  );
  const pidsBefore = processesOf(c.server.agentDir, c.server.pid);
  const workers = await Promise.all(
    opened.map((o, i) => {
      const args = JSON.stringify({ op: "spawn", prompt: "Say hi in one word.", name: `w${i}`, wake: false });
      prompt(o, `[[call:agent_ops ${args}]]`, `spawn-${i}`);
      return firstToolResult(c, o.path, 60_000);
    }),
  );
  // The tool's answer is the start's answer; the processes are read after it (a short race: the last hello may land a
  // moment after the tool returns), so the count and cgroups below are the workers really running.
  const fresh = () => [...processesOf(c.server.agentDir, c.server.pid).keys()].filter((pid) => !pidsBefore.has(pid));
  await until("the 10 worker processes", async () => fresh().length >= 10, 30_000).catch(() => undefined);
  const workerPids = fresh();
  return { chats, workers, workerPids };
}

test("al_1 a6 server-level: a copy's own hold from a real queue step, 20 starts inside it, a red copy with the hold off", { skip: !PROOF ? "set SOVA_HOLD_PROOF=1 (a measurement, not an everyday path)" : process.platform !== "linux" ? "needs Linux and its cgroups" : !userManagerCgroup() ? "needs a systemd user manager" : availableParallelism() < 5 ? "needs 5 cores or more" : false, timeout: 900_000 }, async () => {
  const tag = `sova_holdproofsrv_${process.pid}_${Date.now().toString(36)}`;
  const tree = sliceTree({ SOVA_CEILING_SLICE: `${tag}.slice`, SOVA_AGENTS_SLICE: `${tag}-agents.slice` });
  const cores = availableParallelism();
  const limit = Math.min(28, cores);
  const allowance = heldQuotaPercent(limit) / 100;
  const scratch = mkdtempSync(join(tmpdir(), "hold-proof-server-"));
  const project = scratchProject(join(scratch, "green"), 60);
  const slices = [tree.ceiling, tree.agents, tree.chats, tree.jobs, tree.services, tree.checks];
  let green: Copy | null = null;
  let red: Copy | null = null;
  const stops: HermeticServer[] = [];
  try {
    // The copy's slices first, as the installed service's exist before it starts: the ceiling, the agents' parent and
    // its leaves, the checks' slice. They are the copy's own; starting a slice creates its parents.
    for (const slice of slices) {
      const made = await systemctl(["start", slice]);
      assert.equal(made.code, 0, `the copy's slice ${slice}: ${made.stderr.trim()}`);
    }
    green = await startCopy(tree, limit, { hold: true, project });
    stops.push(green.server);
    // A real step through the copy's queue: a dry run of the setup branch, its busy check run by runInLimit.
    const asked = await green.api("POST", "/api/project-services/merge.try", { project: project.root, branch: project.branch });
    assert.equal(asked.status, 200, `the dry run asked: ${JSON.stringify(asked.body)}`);
    const runId = asked.body?.merge?.run?.id as string | undefined;
    assert.ok(runId, `the dry run started: ${JSON.stringify(asked.body)}`);
    const holdLine = await until("the copy's hold line", async () => /\[agent-cpu\] holding the agents back[^\n]*/.exec(green!.log())?.[0], 90_000).catch(async (err: Error) => {
      const r = await green!.api("POST", "/api/project-services/merge.logs", { project: project.root, run: runId });
      throw new Error(`${err.message}\n--- server log ---\n${green!.log().slice(-4000)}\n--- steps ---\n${JSON.stringify(r.body?.merge?.run?.steps ?? [])}`);
    });
    assert.ok(holdLine.includes(tree.agents), `the hold names the copy's own parent: ${holdLine}`);
    assert.ok(!/(^|[ /])sova(-chats|-jobs|-services|-agents|-checks)?\.slice/.test(holdLine), `never the machine's slices: ${holdLine}`);
    const heldQuota = quotaCores(tree.agents);
    assert.equal(heldQuota, allowance, `the parent carries three quarters of the ${limit}-core limit: ${green.log().slice(-2000)}`);
    assert.equal(quotaCores(tree.checks), null, "the checks' slice itself is not capped (its weight 400 keeps them first)");
    assert.equal(/sova(-chats|-jobs|-services|-agents)?\.slice/.test(green.log()), false, "the copy's log never names the machine's slices");

    // The hold round: busy chats fill the allowance, then 10 chats + 10 workers start inside it while the step wants 14
    // cores of its own (its quarter is 7).
    await busyChats(green, 10, 6);
    const agentsCores = await coresDuring(tree.agents, 2_000);
    const wholeCores = await coresDuring(tree.ceiling, 1_000);
    const checkShare = limit - allowance;
    // The step's own scope in the copy's checks slice, read from its cgroup as the time-out rule reads it.
    const manager = userManagerCgroup()!;
    const checksRel = sliceCgroupPath(tree.checks);
    const scope = await until("the step's own scope", async () => {
      try {
        return readdirSync(join(manager, checksRel)).find((d) => /^sova-check-.*\.scope$/.test(d));
      } catch {
        return undefined; // the checks' slice isn't there yet
      }
    }, 30_000);
    const scopeUsage = () => {
      const m = /^usage_usec (\d+)$/m.exec(readFileSync(join(manager, checksRel, scope, "cpu.stat"), "utf8"));
      return m ? Number(m[1]) : null;
    };
    const c0 = scopeUsage();
    const t0 = Date.now();
    await sleep(3_000);
    const checkCores = ((scopeUsage() ?? 0) - (c0 ?? 0)) / ((Date.now() - t0) * 1_000);
    const held = await starts(green);
    // The chats get what the 400-weight step leaves them (never past their allowance: the cap is the hold), so the lower
    // bound is what the step's 14 cores leave, not the whole allowance, and together the two fill the limit.
    const stepDemand = 14;
    assert.ok(agentsCores >= (limit - stepDemand) * 0.85, `the chats get what the step leaves: ${agentsCores.toFixed(2)} of at least ${((limit - stepDemand) * 0.85).toFixed(1)}`);
    assert.ok(agentsCores + checkCores >= limit * 0.85, `the step and the chats fill the limit: ${(agentsCores + checkCores).toFixed(2)} of ${limit}`);
    assert.ok(agentsCores <= allowance * 1.15, `the busy chats never past the allowance: ${agentsCores.toFixed(2)} of ${allowance}`);
    assert.ok(checkCores >= checkShare * 0.8, `the step wanting 14 cores gets its quarter (${checkShare}+) beside the chats: ${checkCores.toFixed(2)} cores`);
    assert.ok(wholeCores <= limit * 1.15, `the ceiling holds the limit while both run: ${wholeCores.toFixed(2)} of ${limit}`);
    assert.equal(held.chats.length, 10, "all 10 chats under the hold started");
    assert.equal(held.workers.length, 10, `all 10 workers under the hold started: ${green.log().slice(-2000)}`);
    assert.ok(held.chats.every((ms) => ms < 60_000) && held.workers.every((ms) => ms < 60_000), `every start landed inside the 60 s budget: chats ${held.chats.join(", ")}; workers ${held.workers.join(", ")}`);
    assert.ok(held.workerPids.length >= 10, `10 worker processes run: ${held.workerPids.length}`);
    const pids = [...processesOf(green.server.agentDir, green.server.pid).keys()];
    const inChats = pids.filter((pid) => cgroupOf(pid).includes(tree.chats));
    assert.ok(inChats.length >= 20, `the copy's chats and workers are units of its own chats leaf ${tree.chats}: ${inChats.length} of ${pids.length}`);

    // The step ends by itself (its check's own time limit): the hold lifts, the copy's parent is free again, and the
    // copy's log says so (the line comes a moment after the quota goes: both are waited for).
    const lifted = (): boolean => quotaCores(tree.agents) === null && /agents no longer held back/.test(green!.log());
    await until("the hold lifted", async () => lifted(), 120_000).catch(async (err: Error) => {
      throw new Error(`${err.message}\n--- server log ---\n${green!.log().slice(-3000)}`);
    });
    assert.match(green.log(), /agents no longer held back/, "the copy's log says it lifted the hold");

    // No hold at all: the same 10 chats + 10 workers, with busy chats of their own, on the same copy.
    await busyChats(green, 10, 6);
    const free = await starts(green);
    assert.equal(free.chats.length + free.workers.length, 20, "all 20 starts with no hold landed");

    // The red control: a copy whose env leaves the hold off runs the same dry run and never holds anything.
    await green.server.stop();
    green = null;
    red = await startCopy(tree, limit, { hold: false, project });
    stops.push(red.server);
    const redAsked = await red.api("POST", "/api/project-services/merge.try", { project: project.root, branch: project.branch });
    assert.equal(redAsked.status, 200, `the red dry run asked: ${JSON.stringify(redAsked.body)}`);
    const redRun = redAsked.body?.merge?.run?.id as string | undefined;
    assert.ok(redRun, `the red dry run started: ${JSON.stringify(redAsked.body)}`);
    await until("the red control's check to run", async () => {
      const r = await red!.api("POST", "/api/project-services/merge.logs", { project: project.root, run: redRun });
      return (r.body?.merge?.run?.steps ?? []).some((x: { id: string; result: string }) => x.id.startsWith("check:") && x.result === "running");
    }, 90_000);
    assert.equal(/holding the agents back/.test(red.log()), false, `with the hold off, no hold is placed: ${red.log().slice(-2000)}`);
    assert.equal(quotaCores(tree.agents), null, "with the hold off, the agents' parent carries no allowance");

    // The numbers, in the log and in .cache/hold-proof/server-numbers.txt (the runner shows a test's output only when it fails).
    const report = [
      `[hold-proof] copy tree ${tree.ceiling} (ceiling ${limit} of ${cores} cores): the agents' allowance ${allowance} cores, its own slices only`,
      `[hold-proof] hold ON: a real dry-run step through runInLimit held ${tree.agents} at ${heldQuota} of ${limit} cores; the busy chats drew ${agentsCores.toFixed(2)} of ${allowance} (never past), the step wanting 14 cores got ${checkCores.toFixed(2)} of the ${checkShare} its quarter is, the ceiling ${wholeCores.toFixed(2)} of ${limit}`,
      `[hold-proof] under the hold, 20 starts (10 chats + 10 workers), all landed: chats p50 ${med(held.chats)} ms, p95 ${p95(held.chats)}; workers p50 ${med(held.workers)} ms, p95 ${p95(held.workers)}`,
      `[hold-proof] no hold (red round on the same copy): chats p50 ${med(free.chats)} ms, p95 ${p95(free.chats)}; workers p50 ${med(free.workers)} ms, p95 ${p95(free.workers)}`,
      `[hold-proof] red control (SOVA_AGENT_CPU=off, the same dry run): no hold line, no allowance on ${tree.agents}`,
      `[hold-proof] the copy's units: ${inChats.length} of ${pids.length} chat/worker processes in ${tree.chats}`,
      `[hold-proof] ${holdLine}`,
    ];
    for (const line of report) console.log(line);
    try {
      mkdirSync(join(ROOT, ".cache", "hold-proof"), { recursive: true });
      writeFileSync(join(ROOT, ".cache", "hold-proof", "server-numbers.txt"), `${report.join("\n")}\n`);
    } catch {
      /* the numbers are in the log too */
    }
  } finally {
    for (const s of stops) await s.stop().catch(() => undefined);
    for (const slice of [...slices].reverse()) await systemctl(["stop", slice]).catch(() => undefined);
    rmSync(scratch, { recursive: true, force: true });
  }
});
