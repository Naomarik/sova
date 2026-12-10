// Run: pnpm test:int -- server/agent-cpu-hold.integration.test.ts, on Linux with a systemd user manager. al_1 a2's
// required check: the agents' work is held back as ONE allowance on the parent its leaves share, a unit of an earlier
// server (still in a legacy leaf) is inside it too, and a check keeps its share of the limit. The whole tree is a
// stand-in of this test's own (SOVA_CEILING_SLICE / SOVA_AGENTS_SLICE, server/agent-slices.ts): never the machine's
// real sova.slice, its chats, jobs, services or checks, and nothing an earlier run left behind. It sits at the top of
// the user manager, outside sova.slice's ceiling: its burners (a few threads times four units) use up to 4 cores of
// the machine for about 15 seconds, so the ceiling's numbers are the stand-in's own and never the user's limit.
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, loadavg, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { AgentCpu, heldQuotaPercent, legacyBusy, sliceTree } from "./agent-cpu";
import { sliceCgroupPath, userManagerCgroup } from "./project-services/drivers";

const ROOT = resolve(import.meta.dirname, "..");
const root = mkdtempSync(join(tmpdir(), "agent-cpu-hold-"));
after(() => rmSync(root, { recursive: true, force: true }));

/** A `systemctl --user`/`systemd-run --user` run, as the shell would do it. */
const run = (file: string, args: string[], timeoutMs = 20_000) =>
  new Promise<{ code: number; stdout: string; stderr: string }>((done) =>
    execFile(file, ["--user", ...args], { timeout: timeoutMs, maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1) : 0;
      done({ code, stdout: String(stdout), stderr: String(stderr || (err ? err.message : "")) });
    }),
  );
const systemctl = (args: string[]) => run("systemctl", args);

/** Whether a user manager answers (the other systemd integration tests' probe). */
const bus = spawnSync("systemctl", ["--user", "show-environment"], { stdio: "ignore" }).status === 0;
const manager = userManagerCgroup();

/** A cgroup's own and its descendants' counters now: `usage_usec`, and its `cpu.max` quota if it has one. */
function usageUsec(slice: string): number | null {
  if (!manager) return null;
  try {
    const text = readFileSync(join(manager, sliceCgroupPath(slice), "cpu.stat"), "utf8");
    const m = /^usage_usec (\d+)$/m.exec(text);
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}
function quotaUsec(slice: string): number | null {
  if (!manager) return null;
  try {
    const text = readFileSync(join(manager, sliceCgroupPath(slice), "cpu.max"), "utf8").trim();
    const [quota, period] = text.split(" ");
    if (!quota || quota === "max") return null;
    return (Number(quota) / Number(period)) * 1_000_000;
  } catch {
    return null;
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The machine's load, for a failure that is the machine's and not the allowance's. */
const loadWord = () => `load ${availableParallelism()} cores, avg ${loadavg().map((l) => l.toFixed(1)).join(" ")}`;
/** Whether `slice` reached `target` cores in one of up to three windows: a busy machine gets more than one try. */
async function reaches(slice: string, target: number, ms = 2_500): Promise<{ cores: number; tries: number }> {
  let best = 0;
  for (let i = 0; i < 3; i++) {
    best = Math.max(best, await coresDuring(slice, ms));
    if (best >= target) return { cores: best, tries: i + 1 };
  }
  return { cores: best, tries: 3 };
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
async function until(ok: () => boolean, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (ok()) return true;
  return ok();
}

test("al_1 a2: one allowance on the agents' parent — a busy group reaches all of it, the three never pass it, an old server's unit is inside it, and a check keeps its share", { skip: !bus || !manager ? "needs Linux, a systemd user bus and its cgroup tree" : availableParallelism() < 5 ? `needs 5 cores or more to measure a share of the limit (this one has ${availableParallelism()})` : false, timeout: 180_000 }, async () => {
  const tag = `sova_holdtest_${process.pid}_${Date.now().toString(36)}`;
  const tree = sliceTree({ SOVA_CEILING_SLICE: `${tag}.slice`, SOVA_AGENTS_SLICE: `${tag}-agents.slice` });
  const cores = availableParallelism();
  const limit = Math.min(4, Math.max(2, cores - 1));
  const allowance = heldQuotaPercent(limit) / 100; // 3 of 4: the three quarters as the quota grants them
  const checkShare = limit - allowance; // the quarter the checks keep at least
  assert.ok(allowance < limit && checkShare >= 1, `${limit} cores: ${allowance} for the agents, ${checkShare} or more for the checks`);
  const units: string[] = [];
  let seq = 0;
  /** A busy transient service in `slice`: `threads` spinning processes, so its demand is well over the allowance. A
      name of its own every time (a stopped unit's name may linger a moment), and its slice made first. */
  const burn = async (slice: string, threads = limit + 4): Promise<string> => {
    const unit = `${tag}-burn-${seq++}.service`;
    const made = await systemctl(["start", slice]);
    assert.equal(made.code, 0, `the leaf ${slice}: ${made.stderr.trim()}`);
    const r = await run("systemd-run", ["--collect", `--slice=${slice}`, `--unit=${unit}`, "--", "sh", "-c", `i=0; while [ $i -lt ${threads} ]; do (while :; do :; done) & i=$((i+1)); done; wait`]);
    assert.equal(r.code, 0, `a busy unit in ${slice}: ${r.stderr.trim()} ${r.stdout.trim()}`);
    units.push(unit);
    return unit;
  };
  const stop = async (unit: string) => {
    await systemctl(["stop", unit]).catch(() => undefined);
    const i = units.indexOf(unit);
    if (i >= 0) units.splice(i, 1);
  };
  const cpu = new AgentCpu({
    env: { SOVA_AGENT_CPU: "own", SOVA_CEILING_SLICE: tree.ceiling, SOVA_AGENTS_SLICE: tree.agents },
    platform: "linux",
    cores: () => cores,
    file: () => join(root, "agent-cpu.json"),
  });
  try {
    // The stand-in ceiling slice exists first, so the ceiling can be set on it (the leaves systemd makes as units start).
    const made = await systemctl(["start", tree.ceiling]);
    assert.equal(made.code, 0, `the stand-in ceiling slice: ${made.stderr.trim()}`);
    writeFileSync(join(root, "agent-cpu.json"), JSON.stringify({ maxCores: limit }));
    await cpu.set(limit);
    assert.equal(quotaUsec(tree.ceiling), limit * 1_000_000, "the ceiling is set on the stand-in tree, never sova.slice");

    // A unit of an earlier server: a busy chats unit in the ceiling's own chats leaf, started BEFORE any hold.
    const early = await burn(tree.legacy[0]!, limit + 4);
    assert.ok(await until(() => legacyBusy(tree), 10_000), "the old leaf reads as populated");
    await cpu.holdAgents(limit, "mr_old");
    assert.equal(quotaUsec(tree.agents), allowance * 1_000_000, "the agents' parent carries the one allowance");
    assert.equal(quotaUsec(tree.ceiling), allowance * 1_000_000, "and the ceiling is held to it while the old unit runs");
    // The old unit is inside it: everything under the ceiling used the allowance together, never more.
    const inside = await reaches(tree.ceiling, allowance * 0.85);
    assert.ok(inside.cores > allowance * 0.85, `the old server's unit is inside the allowance and uses it: ${inside.cores.toFixed(2)} of ${allowance} after ${inside.tries} window(s), ${loadWord()}`);
    assert.ok(inside.cores <= allowance * 1.15, `and never past it: ${inside.cores.toFixed(2)} of ${allowance}`);
    assert.ok(await until(() => usageUsec(tree.legacy[0]!) !== null, 5_000), "the old leaf is where that unit runs");
    // What a CHECK gets in that state, which is the window's cost and no promise of a cap-backed quarter (the ceiling
    // itself is at the share, the old leaf's units are not the parent's): measured and reported, not asserted.
    const legacyCheck = await burn(tree.checks, checkShare + 4);
    const legacyCheckCores = await coresDuring(tree.checks, 3_000);
    const legacyWhole = await coresDuring(tree.ceiling, 1_000);
    try {
      writeFileSync(join(ROOT, ".cache", "hold-proof", "transition.txt"), `legacy unit busy, a check beside it at ${limit} cores: the check ${legacyCheckCores.toFixed(2)} of the limit's ${checkShare}+, the ceiling whole ${legacyWhole.toFixed(2)} of ${limit}, ${loadWord()}\n`);
    } catch {
      /* the report carries it */
    }
    await stop(legacyCheck);

    // Once the old unit is gone, the hold is the parent's alone and the ceiling is back at the full limit.
    await stop(early);
    await cpu.releaseAgents();
    assert.ok(await until(() => !legacyBusy(tree), 15_000), "the old leaf empties");
    await cpu.holdAgents(limit, "mr_1");
    assert.equal(quotaUsec(tree.agents), allowance * 1_000_000, "the parent held again");
    assert.equal(quotaUsec(tree.ceiling), limit * 1_000_000, "the ceiling no longer held: nothing of an earlier server runs");

    // One group busy, the others idle: it reaches the whole allowance.
    const chats = await burn(tree.chats);
    const busyGroup = await reaches(tree.chats, allowance * 0.85);
    const agentsOne = await coresDuring(tree.agents, 2_500);
    assert.ok(busyGroup.cores > allowance * 0.85, `the busy group alone reaches the allowance: ${busyGroup.cores.toFixed(2)} of ${allowance} after ${busyGroup.tries} window(s), ${loadWord()}`);
    assert.ok(agentsOne <= allowance * 1.15, `the parent never past it: ${agentsOne.toFixed(2)}`);

    // All three busy: they share the one allowance by need, and never sum past it.
    const jobs = await burn(tree.jobs);
    const services = await burn(tree.services);
    const all = await reaches(tree.agents, allowance * 0.85, 3_000);
    assert.ok(all.cores > allowance * 0.85, `the three use the allowance together: ${all.cores.toFixed(2)} of ${allowance} after ${all.tries} window(s), ${loadWord()}`);
    assert.ok(all.cores <= allowance * 1.15, `and never past it: ${all.cores.toFixed(2)} of ${allowance}`);
    const per = await Promise.all([tree.chats, tree.jobs, tree.services].map((s) => coresDuring(s, 1_500)));
    // By need, not into fixed parts: with equal demand no group is starved of the one allowance.
    assert.ok(per.every((c) => c > 0.3), `no group is starved when all three are busy: ${per.map((c) => c.toFixed(2)).join(", ")} of ${allowance}`);

    // A busy check keeps its share of the limit, beside the three busy groups.
    const checks = await burn(tree.checks, checkShare + 4);
    const checkCores = await coresDuring(tree.checks, 3_000);
    const whole = await coresDuring(tree.ceiling, 1_000);
    assert.ok(checkCores >= checkShare * 0.8, `the check gets its quarter of the limit: ${checkCores.toFixed(2)} of ${checkShare}, ${loadWord()}`);
    assert.ok(whole <= limit * 1.15, `and the ceiling holds the limit: ${whole.toFixed(2)} of ${limit}`);
    for (const u of [chats, jobs, services, checks]) await stop(u);
  } finally {
    for (const u of [...units]) await stop(u);
    await cpu.releaseAgents().catch(() => undefined);
    // Nothing of this test's tree stays: every leaf, the parent, and the ceiling slice.
    for (const s of [tree.chats, tree.jobs, tree.services, tree.checks, tree.agents, tree.ceiling, tree.legacy[0]!]) await systemctl(["stop", s]).catch(() => undefined);
    assert.ok(await until(() => usageUsec(tree.ceiling) === null, 10_000), "the stand-in ceiling slice is gone");
  }
});

// The a6 load proof. It is a measurement, not a test of an everyday path: run it by selecting this file with
// `SOVA_HOLD_PROOF=1` in the environment, or with `.cache/hold-proof/run` present (the sandboxed worker that wrote it
// could set neither, and runs it that way). Everything is the copy's own: its slice tree, its ceiling, its hold, its
// busy chats and its stand-in check, never the machine's sova.slice.
const PROOF = process.env.SOVA_HOLD_PROOF === "1" || existsSync(join(ROOT, ".cache", "hold-proof", "run"));
/** The cap chats had while a step ran before this change: each of the three slices a third of a quarter of the limit
    (server/agent-cpu.ts heldQuotaPercent before it). */
const oldChatsCapPercent = (max: number) => Math.max(1, Math.round((max * 100 * 0.25) / 3));

test("al_1 a6 slice-level: on a copy with its own hold ON, 20 units started in its chats leaf, a busy group uses the whole allowance, and a check keeps its share", { skip: !PROOF ? "set SOVA_HOLD_PROOF=1 (a measurement, not an everyday path)" : !bus || !manager ? "needs Linux, a systemd user bus and its cgroup tree" : availableParallelism() < 5 ? "needs 5 cores or more" : false, timeout: 600_000 }, async () => {
  const tag = `sova_holdproof_${process.pid}_${Date.now().toString(36)}`;
  const tree = sliceTree({ SOVA_CEILING_SLICE: `${tag}.slice`, SOVA_AGENTS_SLICE: `${tag}-agents.slice` });
  const cores = availableParallelism();
  const limit = Math.min(28, cores); // the user's setting: all but 4 of this machine's cores
  const allowance = heldQuotaPercent(limit) / 100;
  const checkShare = limit - allowance;
  const units: string[] = [];
  let seq = 0;
  const lines: string[] = [];
  const wasLog = console.log;
  console.log = (l: string) => (typeof l === "string" && l.startsWith("[agent-cpu]") ? (lines.push(l), undefined) : wasLog(l));
  const cpu = new AgentCpu({
    env: { SOVA_AGENT_CPU: "own", SOVA_CEILING_SLICE: tree.ceiling, SOVA_AGENTS_SLICE: tree.agents },
    platform: "linux",
    cores: () => cores,
    file: () => join(root, "proof-agent-cpu.json"),
  });
  /** A transient service in a leaf, started as the copy's own driver starts units: `busy` spins, else sleeps. */
  const unit = async (slice: string, busy: boolean, threads: number, label: string): Promise<string> => {
    const name = `${tag}-${label}-${seq++}.service`;
    await systemctl(["start", slice]);
    const cmd = busy ? `i=0; while [ $i -lt ${threads} ]; do (while :; do :; done) & i=$((i+1)); done; wait` : "exec sleep 600";
    const r = await run("systemd-run", ["--collect", `--slice=${slice}`, `--unit=${name}`, "--", "sh", "-c", cmd]);
    assert.equal(r.code, 0, `${label} in ${slice}: ${r.stderr.trim()} ${r.stdout.trim()}`);
    units.push(name);
    return name;
  };
  /** 20 unit starts in the copy's chats leaf, as its supervisor starts chat and worker units (the units, not chat
      processes: each writes its marker as it gets its first CPU; the time from the start asked to that marker is its
      start, systemd-run's latency under the allowance). */
  const starts = async (label: string): Promise<number[]> => {
    const dir = mkdtempSync(join(root, `${label}-`));
    const asked: [number, string][] = [];
    for (let i = 0; i < 20; i++) {
      const kind = i < 10 ? "chat" : "worker";
      const name = `${tag}-${label}-${kind}-${i}.service`;
      const marker = join(dir, `${i}`);
      const at = Date.now();
      const p = run("systemd-run", ["--collect", `--slice=${tree.chats}`, `--unit=${name}`, "--", "sh", "-c", `echo started > ${marker}; exec sleep 120`]);
      units.push(name);
      asked.push([at, marker]);
      await p;
    }
    const ms: number[] = [];
    for (const [at, marker] of asked) {
      assert.ok(await until(() => existsSync(marker), 60_000), `a ${label} start reached its first CPU: ${marker}`);
      ms.push(Date.now() - at);
    }
    return ms.sort((a, b) => a - b);
  };
  try {
    const made = await systemctl(["start", tree.ceiling]);
    assert.equal(made.code, 0, `the copy's ceiling slice: ${made.stderr.trim()}`);
    writeFileSync(join(root, "proof-agent-cpu.json"), JSON.stringify({ maxCores: limit }));
    await cpu.set(limit);
    // A step of the merge queue's, running and idle, and the busy chats of this copy.
    await unit(tree.checks, false, 0, "step");
    await unit(tree.chats, true, cores * 2, "chats");
    await cpu.holdAgents(limit, "mr_proof");
    assert.equal(quotaUsec(tree.agents), allowance * 1_000_000, "the copy's own parent holds the allowance");
    // One group busy, the others idle: it uses the whole allowance (the check's step is running, using nothing).
    const oneGroup = await coresDuring(tree.agents, 3_000);
    // A busy check beside it still gets its share of the limit, and the ceiling holds the limit.
    await unit(tree.checks, true, checkShare + 8, "check");
    const checkCores = await coresDuring(tree.checks, 3_000);
    const whole = await coresDuring(tree.ceiling, 1_000);
    // The starts, all 20: under the hold, then under the cap chats had before the change (the same units, 9 times less
    // CPU), then with no hold at all.
    const held = await starts("held");
    await systemctl(["set-property", "--runtime", tree.agents, `CPUQuota=${oldChatsCapPercent(limit)}%`]);
    const before = await starts("before");
    await cpu.releaseAgents();
    assert.ok(await until(() => quotaUsec(tree.agents) === null, 5_000), "the hold is lifted");
    const free = await starts("free");
    // The transition window, at the user's limit: a unit of an earlier server left running in a legacy leaf (its own
    // chats' leaf of before the parent) holds the whole ceiling to the same share; what a busy check gets beside it.
    for (const u of [...units]) await systemctl(["stop", u]).catch(() => undefined);
    const legacy = await unit(tree.legacy[0]!, true, cores * 2, "legacy");
    assert.ok(await until(() => legacyBusy(tree), 10_000), "the old leaf reads as populated");
    await cpu.holdAgents(limit, "mr_transition");
    const heldCeiling = quotaUsec(tree.ceiling);
    const transCheck = await unit(tree.checks, true, checkShare + 8, "check_transition");
    const transCheckCores = await coresDuring(tree.checks, 3_000);
    const transWhole = await coresDuring(tree.ceiling, 1_000);
    await systemctl(["stop", legacy]);
    await systemctl(["stop", transCheck]);
    await cpu.releaseAgents();
    const med = (xs: number[]) => xs[Math.floor(xs.length / 2)] ?? 0;
    const p95 = (xs: number[]) => xs[Math.min(xs.length - 1, Math.floor(xs.length * 0.95))] ?? 0;
    const heldLines = lines.filter((l) => l.includes("holding the agents back"));
    // The numbers, in the log and in .cache/hold-proof/numbers.txt (the runner shows a test's output only when it fails).
    const report = [
      `[hold-proof] copy tree ${tree.ceiling} (ceiling ${limit} of ${cores} cores): the agents' allowance ${allowance} cores, a check's ${checkShare} or more`,
      `[hold-proof] its own log: ${heldLines.length} hold line(s), own parent named: ${heldLines.every((l) => l.includes(tree.agents))}, the machine's own slices named: ${heldLines.some((l) => /(^|[ /])sova(-chats|-jobs|-services)?\.slice/.test(l))}`,
      `[hold-proof] one group busy, the others idle: the agents' parent used ${oneGroup.toFixed(2)} of ${allowance} cores`,
      `[hold-proof] beside a busy check: the check used ${checkCores.toFixed(2)} cores (its share ${checkShare}+), the whole ceiling ${whole.toFixed(2)} of ${limit}`,
      `[hold-proof] 20 unit starts in the chats leaf (not chat processes: systemd-run + a marker each), all landed: hold ${Math.round(allowance * 100)}%: p50 ${med(held)} ms, p95 ${p95(held)} ms; before this change (chats' cap ${oldChatsCapPercent(limit)}%): p50 ${med(before)} ms, p95 ${p95(before)} ms; no hold: p50 ${med(free)} ms, p95 ${p95(free)} ms`,
      `[hold-proof] transition window (a busy unit of an earlier server keeps ${tree.ceiling} at ${(heldCeiling ?? 0) / 1e6} of ${limit} cores): a busy check got ${transCheckCores.toFixed(2)} cores, the whole ceiling ${transWhole.toFixed(2)} of ${limit}, ${loadWord()}`,
      ...[...heldLines],
    ];
    for (const l of report) console.log(l);
    try {
      writeFileSync(join(ROOT, ".cache", "hold-proof", "numbers.txt"), `${report.join("\n")}\n`);
    } catch {
      /* the numbers are in the log too */
    }
    // What the proof asserts: the hold is the copy's own, one busy group reaches the whole allowance without passing it,
    // a check keeps its share, and under the hold every one of the 20 starts lands, much sooner than under the cap chats
    // had before it.
    assert.ok(heldLines.length > 0, "the copy's log says it held the agents back");
    assert.ok(heldLines.every((l) => l.includes(tree.agents)), `its own parent named: ${heldLines.join(" | ")}`);
    assert.ok(heldLines.every((l) => !/(^|[ /])sova(-chats|-jobs|-services)?\.slice/.test(l)), `never the machine's slices: ${heldLines.join(" | ")}`);
    assert.ok(oneGroup > allowance * 0.85 && oneGroup <= allowance * 1.15, `the busy group uses the allowance: ${oneGroup.toFixed(2)} of ${allowance}`);
    assert.ok(checkCores >= checkShare * 0.6, `the busy check keeps its share: ${checkCores.toFixed(2)} of ${checkShare}+`);
    assert.ok(whole <= limit * 1.2, `the ceiling holds the limit: ${whole.toFixed(2)} of ${limit}`);
    assert.equal(held.length, 20, "all 20 starts under the hold landed");
    assert.equal(before.length, 20, "all 20 under the old cap landed too (slowly)");
    assert.equal(free.length, 20, "all 20 with no hold landed");
    assert.ok(med(held) < med(before), `the hold's starts are sooner than under the old cap: ${med(held)} vs ${med(before)} ms`);
    assert.ok(p95(held) < 10_000, `no start under the hold took the 10 s the old cap cost: p95 ${p95(held)} ms`);
  } finally {
    console.log = wasLog;
    for (const u of [...units]) await systemctl(["stop", u]).catch(() => undefined);
    await cpu.releaseAgents().catch(() => undefined);
    for (const s of [tree.chats, tree.jobs, tree.services, tree.checks, tree.agents, tree.ceiling]) await systemctl(["stop", s]).catch(() => undefined);
  }
});
