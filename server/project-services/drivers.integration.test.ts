import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { DetachedDriver, HOURLY_LIMIT, RESTART_BURST, RESTART_SEC, restartTickMs, STABLE_RUN_SEC } from "./drivers";
import { hostProcTable, type ProcEntry, type ProcTable, psTable, realSyncExec } from "./proctable";
import { procsDir } from "./store";

/** A process's group, and whether it is gone (no such process, or a zombie not reaped yet): /proc on Linux, else `ps`. */
function proc(pid: number): { pgrp: number; gone: boolean } {
  try {
    if (process.platform === "linux") {
      const f = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1]!.split(" ");
      return { pgrp: Number(f[2]), gone: f[0]!.startsWith("Z") };
    }
    const [pgrp, stat] = execFileSync("ps", ["-o", "pgid=,stat=", "-p", String(pid)], { encoding: "utf8" }).trim().split(/\s+/);
    return { pgrp: Number(pgrp), gone: stat!.startsWith("Z") };
  } catch {
    return { pgrp: Number.NaN, gone: true };
  }
}

process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "sova-drivers-"));
after(() => rmSync(process.env.PI_CODING_AGENT_DIR!, { recursive: true, force: true }));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The detached driver on real processes; the systemd driver (a faked exec) and the pure parts are in drivers.test.ts.
test("the detached driver runs a process group, logs it, and stops the whole group", async () => {
  const d = new DetachedDriver(2_000);
  const unit = `sova-svc-test-${process.pid}-a`;
  // A parent that also starts a child in its group: stop must end both.
  const script = "const {spawn}=require('child_process'); const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'}); console.log('child', c.pid); setInterval(()=>{},1000);";
  await d.start({ unit, argv: [process.execPath, "-e", script], cwd: tmpdir(), env: { PATH: process.env.PATH ?? "" } });
  let st = await d.status(unit);
  assert.equal(st.state, "active");
  assert.ok(d.owns(unit, st.pid!), "its own pid is inside the unit");
  assert.ok(!d.owns(unit, process.pid), "the server is not");
  for (let i = 0; i < 50 && d.pids(unit).length < 2; i++) await sleep(50);
  const group = d.pids(unit);
  assert.equal(group.length, 2, `parent and child: ${group}`);
  for (let i = 0; i < 50 && !(await d.logs(unit, 10)).length; i++) await sleep(50);
  assert.match((await d.logs(unit, 10))[0]!.text, /^child \d+$/);
  assert.deepEqual(await d.units(`sova-svc-test-${process.pid}-`), [unit]);
  await d.start({ unit, argv: [process.execPath, "-e", "0"], cwd: tmpdir(), env: {} });
  assert.equal((await d.status(unit)).pid, st.pid, "start of a live unit leaves it alone");
  await d.stop(unit);
  st = await d.status(unit);
  assert.equal(st.state, "missing");
  // Gone, or a zombie its parent (this test process, for the group leader) has not reaped yet.
  for (const pid of group) assert.ok(proc(pid).gone, `pid ${pid} is gone`);
  assert.deepEqual(await d.units(`sova-svc-test-${process.pid}-`), []);
});

test("the detached driver tells a unit's log apart by its last start, through a stop and a new server; without its mark it says it can't", async () => {
  const logs = join(process.env.PI_CODING_AGENT_DIR!, "marked");
  const make = () => new DetachedDriver(2_000, { markStarts: true, procsDir: () => join(logs, "procs"), logsDir: () => logs });
  const unit = `sova-svc-test-${process.pid}-marks`;
  const run = async (script: string) => {
    const d = make();
    await d.start({ unit, argv: [process.execPath, "-e", script], cwd: tmpdir(), env: { PATH: process.env.PATH ?? "" } });
    for (let i = 0; i < 200 && (await d.status(unit)).state === "active"; i++) await sleep(50);
  };
  const read = async (lines = 40) => {
    const r = await make().runLogs(unit, lines);
    return [r.log.map((l) => l.text), r.from, r.silent];
  };
  assert.deepEqual(await read(), [[], 0, true]);
  // Its last word has no line end: the next run's first is still its own line.
  await run("console.log('one'); process.stdout.write('cut')");
  assert.deepEqual(await read(), [["one", "cut"], 0, false]);
  await make().stop(unit);
  await run("console.log('two'); console.log('three')");
  assert.deepEqual(await read(), [["one", "cut", "two", "three"], 2, false]);
  assert.deepEqual(await read(3), [["cut", "two", "three"], 1, false], "the newest lines first");
  assert.deepEqual(await read(1), [["three"], 0, false]);
  await run("0");
  assert.deepEqual(await read(1), [["three"], 1, true], "the last run said nothing");
  writeFileSync(join(logs, `${unit}.start`), "999999\n");
  assert.deepEqual((await read()).slice(1), [null, false], "a mark past the log's end");
  rmSync(join(logs, `${unit}.start`));
  assert.deepEqual((await read()).slice(1), [null, false], "no mark, as for a program an older Sova started");
});

test("the detached driver's unit is its whole session: a child in a process group of its own is still the unit's", async () => {
  // `pnpm exec` does this to its child; sh's job control (`set -m`) does it to `sleep`.
  const d = new DetachedDriver(2_000);
  const unit = `sova-svc-test-${process.pid}-grp`;
  await d.start({ unit, argv: ["sh", "-c", "set -m; sleep 60 & wait"], cwd: tmpdir(), env: { PATH: process.env.PATH ?? "" } });
  const st = await d.status(unit);
  let pids: number[] = [];
  for (let i = 0; i < 50 && (pids = d.pids(unit)).length < 2; i++) await sleep(50);
  assert.equal(pids.length, 2, `sh and sleep: ${pids}`);
  const sleeper = pids.find((p) => p !== st.pid)!;
  assert.notEqual(proc(sleeper).pgrp, proc(st.pid!).pgrp, "the child really is in another process group");
  assert.ok(d.owns(unit, sleeper), "and still the unit's");
  await d.stop(unit);
  for (const pid of pids) assert.ok(proc(pid).gone, `pid ${pid} stopped`);
});

test("the detached driver's runOnce: exit codes, a timeout kills it, leftovers are killed and counted", async () => {
  const d = new DetachedDriver(1_000);
  const base = { cwd: tmpdir(), env: { PATH: process.env.PATH ?? "" } };
  assert.equal((await d.runOnce({ ...base, unit: "sova-hook-t-ok", argv: [process.execPath, "-e", "process.exit(0)"], timeoutSec: 10 })).code, 0);
  assert.equal((await d.runOnce({ ...base, unit: "sova-hook-t-3", argv: [process.execPath, "-e", "process.exit(3)"], timeoutSec: 10 })).code, 3);
  const slow = await d.runOnce({ ...base, unit: "sova-hook-t-slow", argv: [process.execPath, "-e", "setInterval(()=>{},1000)"], timeoutSec: 1 });
  assert.equal(slow.timedOut, true);
  const leaky = await d.runOnce({
    ...base,
    unit: "sova-hook-t-leak",
    argv: [process.execPath, "-e", "require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'}).unref()"],
    timeoutSec: 10,
  });
  assert.equal(leaky.code, 0);
  assert.equal(leaky.leftover, 1, "the process it left behind is counted (and killed)");
  const missing = await d.runOnce({ ...base, unit: "sova-hook-t-missing", argv: ["/nonexistent/program"], timeoutSec: 5 });
  assert.equal(missing.code, null, "a program that never started has no exit");
  assert.match(missing.launchError ?? "", /cannot start \/nonexistent\/program/);
  assert.deepEqual((await d.logs("sova-hook-t-missing", 10)).map((l) => l.text), [missing.launchError], "its log says why");
});

/** The real `ps` of this host, its session column hidden as macOS's ps has none: no /proc read anywhere. */
const macLikePs = () => {
  const reads: string[] = [];
  const t = psTable((file, args) => {
    reads.push([file, ...args].join(" "));
    return args.includes("sid=") ? { code: 1, stdout: "" } : realSyncExec(file, args);
  });
  return { t, reads };
};

test("the detached driver on ps alone (no /proc, no session ids): tree and groups, status, stop", async () => {
  const { t, reads } = macLikePs();
  assert.equal(t.sessions, false);
  const d = new DetachedDriver(2_000, { table: t });
  assert.match((await d.available()).detail, /ps \(no session ids: process trees and groups\)/);
  const unit = `sova-svc-test-${process.pid}-ps`;
  // sh's job control puts sleep in a process group of its own, as `pnpm exec` does.
  await d.start({ unit, argv: ["sh", "-c", "set -m; sleep 60 & wait"], cwd: tmpdir(), env: { PATH: process.env.PATH ?? "" } });
  const st = await d.status(unit);
  assert.equal(st.state, "active");
  let pids: number[] = [];
  for (let i = 0; i < 50 && (pids = d.pids(unit)).length < 2; i++) await sleep(50);
  assert.equal(pids.length, 2, `sh and sleep: ${pids}`);
  const sleeper = pids.find((p) => p !== st.pid)!;
  assert.notEqual(t.get(sleeper)!.pgid, st.pid, "the child really is in another process group");
  assert.ok(d.owns(unit, sleeper) && d.owns(unit, st.pid!), "both are the unit's");
  assert.ok(!d.owns(unit, process.pid), "the server is not");
  const rec = JSON.parse(readFileSync(join(procsDir(), `${unit}.json`), "utf8"));
  assert.equal(rec.clock, "ps");
  assert.equal(rec.start, t.startOf(st.pid!), "the start time is ps's lstart");
  await d.stop(unit);
  assert.equal((await d.status(unit)).state, "missing");
  for (const pid of pids) {
    const e = t.get(pid);
    assert.ok(!e || e.zombie, `pid ${pid} stopped`);
  }
  assert.ok(reads.every((r) => r.startsWith("ps ")), "only ps was read");
});

test("the detached driver: a run it started reads up while a look at the process list fails, until its own exit is heard; a run it did not start reads from the list; a failed look is logged once a minute", async () => {
  const base = hostProcTable();
  let fail = false;
  // The host's table, made to fail on demand as a `ps` under load does: its look throws, its direct reads find nothing.
  const table: ProcTable = {
    kind: base.kind,
    get sessions() {
      return base.sessions;
    },
    list: () => (fail ? [] : base.list()),
    get: (pid) => (fail ? null : base.get(pid)),
    startOf: (pid) => (fail ? null : base.startOf(pid)),
    look: async (pids) => {
      if (fail) throw new Error("ps timed out");
      return base.look ? base.look(pids) : base;
    },
  };
  const root = mkdtempSync(join(tmpdir(), "sova-dd-look-"));
  const dirs = { procsDir: () => join(root, "procs"), logsDir: () => join(root, "logs") };
  const lines: string[] = [];
  const d = new DetachedDriver(2_000, { table, ...dirs, log: (l) => void lines.push(l) });
  // Another server's driver over the same records: it did not start the run (an adopted chat).
  const other = new DetachedDriver(2_000, { table, ...dirs, log: () => {} });
  const unit = `sova-chat-test-${process.pid}-look`;
  await d.start({ unit, argv: ["sleep", "30"], cwd: tmpdir(), env: { PATH: process.env.PATH ?? "" } });
  const up = await d.status(unit);
  assert.equal(up.state, "active");
  fail = true;
  assert.deepEqual(await d.status(unit), { state: "active", pid: up.pid }, "its own run, its exit not heard: up");
  assert.deepEqual(await d.status(unit), { state: "active", pid: up.pid });
  assert.equal((await other.status(unit)).state, "failed", "a run it did not start is read from the list alone");
  assert.equal(lines.filter((l) => /the process list could not be read \(ps timed out\)/.test(l)).length, 1, `said once: ${lines.join(" | ")}`);
  // Its real end, heard as its exit: no longer up, whatever the list says.
  process.kill(up.pid!, "SIGKILL");
  let st = await d.status(unit);
  for (let i = 0; i < 100 && st.state === "active"; i++) st = (await sleep(50), await d.status(unit));
  assert.equal(st.state, "failed");
  fail = false;
  await d.stop(unit);
  rmSync(root, { recursive: true, force: true });
});

test("the detached driver's restart watch: a crash is started again; a clean exit and a stop are not; a crash loop gives up", async () => {
  const d = new DetachedDriver(1_000, { restart: true, restartMs: 150 });
  const env = { PATH: process.env.PATH ?? "" };
  const crash = `sova-svc-test-${process.pid}-crash`;
  await d.start({ unit: crash, argv: [process.execPath, "-e", "setInterval(()=>{},1000)"], cwd: tmpdir(), env });
  const first = (await d.status(crash)).pid!;
  process.kill(first, "SIGKILL");
  let st = await d.status(crash);
  for (let i = 0; i < 20 && st.state === "active"; i++) st = (await sleep(25), await d.status(crash));
  assert.equal(st.state, "activating", "waiting to be started again, as systemd's auto-restart");
  assert.equal(st.detail, "auto-restart");
  for (let i = 0; i < 60 && !((st = await d.status(crash)).state === "active" && st.pid !== first); i++) await sleep(50);
  assert.equal(st.state, "active");
  assert.notEqual(st.pid, first, "a new process");
  await d.stop(crash);
  // The watch restarts only recorded units: a stopped one has no record, so no tick can start it again.
  assert.ok(!(await d.units("")).includes(crash), "its record is gone");
  assert.ok(!(await d.tick()).some((x) => x.startsWith(crash)), "a tick passes it by");
  assert.equal((await d.status(crash)).state, "missing", "a stop is never undone");

  const clean = `sova-svc-test-${process.pid}-clean`;
  await d.start({ unit: clean, argv: [process.execPath, "-e", "0"], cwd: tmpdir(), env });
  // Until it has exited (a poll with a generous hang guard); a failure would read activating (auto-restart) here.
  for (let i = 0; i < 600 && (st = await d.status(clean)).state === "active"; i++) await sleep(50);
  assert.equal(st.state, "inactive", "exit 0 is not a failure");
  assert.equal(st.exit, 0);
  await d.stop(clean);

  const loop = `sova-svc-test-${process.pid}-loop`;
  await d.start({ unit: loop, argv: [process.execPath, "-e", "process.exit(3)"], cwd: tmpdir(), env });
  for (let i = 0; i < 100 && (st = await d.status(loop)).state !== "failed"; i++) await sleep(50);
  assert.equal(st.state, "failed");
  assert.equal(st.gaveUp, true);
  assert.equal(st.detail, "failed 5 times in a row and stopped retrying; it waits to be started again");
  await d.stop(loop);
});

test("detached restart watch, where the start's look runs ps (off Linux): a run that fails before its record is written is still started again; a stopped one is not", async () => {
  const root = mkdtempSync(join(tmpdir(), "sova-detached-early-exit-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  const base = hostProcTable();
  const reaped = (pid: number) => {
    try {
      process.kill(pid, 0);
      return false;
    } catch {
      return true;
    }
  };
  // The first look at each new pid (the start's own, before its record is written) answers only once that process has
  // ended and its exit was told (it is reaped), or after 300 ms for one that lives: a slow ps, as macOS's can be.
  const seen = new Set<number>();
  const table: ProcTable = {
    kind: base.kind,
    sessions: base.sessions,
    list: () => base.list(),
    get: (pid) => base.get(pid),
    startOf: (pid) => base.startOf(pid),
    look: async (pids) => {
      const fresh = (pids ?? []).filter((p) => !seen.has(p));
      for (const p of fresh) seen.add(p);
      for (let i = 0; i < 30 && fresh.some((p) => !reaped(p)); i++) await sleep(10);
      return base;
    },
  };
  const d = new DetachedDriver(1_000, { table, restart: true, restartMs: 100, procsDir: () => join(root, "procs"), logsDir: () => join(root, "logs") });
  const env = { PATH: process.env.PATH ?? "" };
  const unit = `sova-svc-test-${process.pid}-early`;
  // Fails at once on its first run, stays up on the next.
  const mark = join(root, "ran-once");
  const script = `const fs=require('fs');if(!fs.existsSync(${JSON.stringify(mark)})){fs.writeFileSync(${JSON.stringify(mark)},'');process.exit(3)}setInterval(()=>{},1000)`;
  await d.start({ unit, argv: [process.execPath, "-e", script], cwd: tmpdir(), env });
  const first = (JSON.parse(readFileSync(join(root, "procs", `${unit}.json`), "utf8")) as { pid: number }).pid;
  assert.ok(reaped(first), "its first run ended before its start had written the record");
  let st = await d.status(unit);
  for (let i = 0; i < 100 && !(st.state === "active" && st.pid !== first); i++) st = (await sleep(25), await d.status(unit));
  assert.equal(st.state, "active", "started again");
  assert.notEqual(st.pid, first);
  await d.tick();
  assert.equal(d.watching, false, "its new run is this server's own: the watch stands down");

  await d.stop(unit);
  // The stopped run's exit may be told after the stop returned: wait until it was (reaped), then look.
  for (let i = 0; i < 100 && !reaped(st.pid!); i++) await sleep(10);
  await sleep(50);
  assert.equal(d.watching, false, "a stop never arms the watch");
  assert.deepEqual(await d.tick(), []);
  assert.equal((await d.status(unit)).state, "missing", "a stop is never undone");
});

test("detached restart watch: it stands only while something could need it; a run this server started arms it at its end, an adopted run is watched while it lives", async () => {
  const root = mkdtempSync(join(tmpdir(), "sova-detached-idle-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  const dirs = { procsDir: () => join(root, "procs"), logsDir: () => join(root, "logs") };
  const env = { PATH: process.env.PATH ?? "" };
  const argv = [process.execPath, "-e", "setInterval(()=>{},1000)"];
  const restarted = async (drv: DetachedDriver, unit: string, first: number) => {
    let st = await drv.status(unit);
    for (let i = 0; i < 100 && !(st.state === "active" && st.pid !== first); i++) st = (await sleep(25), await drv.status(unit));
    assert.equal(st.state, "active", "started again");
    assert.notEqual(st.pid, first);
    return st.pid!;
  };

  const d = new DetachedDriver(1_000, { restart: true, restartMs: 100, ...dirs });
  await d.adopt();
  assert.equal(d.watching, false, "no unit: no watch");
  const own = `sova-svc-test-${process.pid}-own`;
  await d.start({ unit: own, argv, cwd: tmpdir(), env });
  assert.equal(d.watching, false, "a run this server started tells its own end: no watch");
  const first = (await d.status(own)).pid!;
  process.kill(first, "SIGKILL");
  for (let i = 0; i < 100 && !d.watching; i++) await sleep(10);
  assert.equal(d.watching, true, "its end arms the watch");
  await restarted(d, own, first);
  await d.tick();
  assert.equal(d.watching, false, "started again and nothing else to watch: the watch stands down");
  await d.stop(own);

  // A run from an earlier server (started by a driver that is gone, here one with no restart watch): adopted, it
  // has no exit to hear, so the new server's watch stands while it lives, and its death is still seen.
  const earlier = new DetachedDriver(1_000, { restart: false, ...dirs });
  const adopted = `sova-svc-test-${process.pid}-adopted`;
  await earlier.start({ unit: adopted, argv, cwd: tmpdir(), env });
  const next = new DetachedDriver(1_000, { restart: true, restartMs: 100, ...dirs });
  await next.adopt();
  assert.equal(next.watching, true, "an adopted run: watched");
  await next.tick();
  assert.equal(next.watching, true, "still watched while it lives");
  const old = (await next.status(adopted)).pid!;
  process.kill(old, "SIGKILL");
  await restarted(next, adopted, old);
  await next.tick();
  assert.equal(next.watching, false, "its new run is this server's own: the watch stands down");
  await next.stop(adopted);
});

test("detached restart watch at the production ratio: a service that runs a moment and fails gives up, stays failed through a server restart, and a start clears it", async () => {
  const root = mkdtempSync(join(tmpdir(), "sova-detached-limit-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  const dirs = { procsDir: () => join(root, "procs"), logsDir: () => join(root, "logs") };
  // Production is a 2 s delay and a service that runs about a second; here the same ratio, scaled to 100 ms.
  const d = new DetachedDriver(1_000, { restart: true, restartMs: 100, ...dirs });
  const env = { PATH: process.env.PATH ?? "" };
  const unit = `sova-svc-test-${process.pid}-ratio`;
  await d.start({ unit, argv: [process.execPath, "-e", "setTimeout(()=>process.exit(3),50)"], cwd: tmpdir(), env });
  let st = await d.status(unit);
  for (let i = 0; i < 400 && !(st = await d.status(unit)).gaveUp; i++) await sleep(25);
  assert.equal(st.state, "failed", "it gave up");
  assert.equal(st.gaveUp, true);
  const rec = JSON.parse(readFileSync(join(root, "procs", `${unit}.json`), "utf8"));
  assert.ok(rec.gaveUp, "its record keeps it");

  // A server restart: a new driver reads the same records.
  const next = new DetachedDriver(1_000, { restart: true, restartMs: 100, ...dirs });
  await next.adopt();
  st = await next.status(unit);
  assert.equal(st.state, "failed", "still failed after the restart, not waiting to restart");
  assert.equal(st.gaveUp, true);
  await sleep(250);
  assert.ok(!(await next.tick()).some((x) => x.startsWith(unit)), "the watch never starts it again");
  assert.equal((await next.status(unit)).state, "failed");

  // Started by hand (up): a fresh count, and the mark is gone.
  await next.start({ unit, argv: [process.execPath, "-e", "setInterval(()=>{},1000)"], cwd: tmpdir(), env });
  st = await next.status(unit);
  assert.equal(st.state, "active");
  assert.equal(st.gaveUp, undefined);
  assert.equal(JSON.parse(readFileSync(join(root, "procs", `${unit}.json`), "utf8")).gaveUp, undefined, "the new record has no mark");
  await next.stop(unit);
  assert.equal((await next.status(unit)).state, "missing");
});

test("detached restart watch: a failed unit whose pid is now someone else's (another start) is started again without signalling that process", async () => {
  const root = mkdtempSync(join(tmpdir(), "sova-detached-reuse-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  const procs = join(root, "procs");
  mkdirSync(procs, { recursive: true });
  writeFileSync(join(procs, "u-reused.json"), JSON.stringify({ pid: 4242, start: "S0", clock: "ps", argv: ["true"], cwd: root, env: {}, at: "" }));
  const entries: ProcEntry[] = [
    { pid: 4242, ppid: 1, pgid: 4242, sid: null, zombie: false },
    { pid: 4243, ppid: 4242, pgid: 4242, sid: null, zombie: false },
  ];
  const table: ProcTable = { kind: "ps", sessions: false, list: () => entries, get: (pid) => entries.find((e) => e.pid === pid) ?? null, startOf: (pid) => (pid === 4242 ? "S9" : null) };
  // Signals are recorded, never sent (the pids are made up).
  const sent: number[] = [];
  const realKill = process.kill;
  process.kill = ((pid: number) => (sent.push(pid), entries.splice(0), true)) as typeof process.kill;
  const d = new DetachedDriver(200, { table, restart: true, restartMs: 100, procsDir: () => procs, logsDir: () => join(root, "logs") });
  let did: string[];
  try {
    await d.tick();
    await sleep(150);
    did = await d.tick();
  } finally {
    process.kill = realKill;
  }
  assert.deepEqual(did, ["u-reused: started again"]);
  assert.deepEqual(sent, [], "nothing signalled at the reused pid");
  await d.stop("u-reused");
});

test("detached restart watch at production timing (2 s delay, 1 s ticks): a service that fails at once gives up after 5 starts, and its record keeps it", async () => {
  const root = mkdtempSync(join(tmpdir(), "sova-detached-prod-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  // No process ever looks alive: each start fails at once. The clock is stepped a watch tick at a time.
  const table: ProcTable = { kind: "ps", sessions: false, list: () => [], get: () => null, startOf: () => null };
  let t = 1_700_000_000_000;
  const d = new DetachedDriver(100, { table, restart: true, restartMs: RESTART_SEC * 1000, procsDir: () => join(root, "procs"), logsDir: () => join(root, "logs"), now: () => t });
  const unit = "u-prod";
  await d.start({ unit, argv: [process.execPath, "-e", "process.exit(3)"], cwd: root, env: {} });
  let starts = 1;
  let gaveUpAt: number | null = null;
  for (let tick = 1; tick <= 60 && gaveUpAt === null; tick++) {
    t += restartTickMs(RESTART_SEC * 1000);
    for (const line of await d.tick()) {
      if (line === `${unit}: started again`) starts++;
      else if (line === `${unit}: failed 5 times in a row and stopped retrying; it waits to be started again`) gaveUpAt = tick;
      else assert.fail(line);
    }
  }
  // A fixed 10 s window never got here: a cycle is 3 s, so at most 4 starts fall in any 10 s.
  assert.notEqual(gaveUpAt, null, `gave up (${starts} starts)`);
  assert.equal(starts, RESTART_BURST, "5 starts, then failed");
  const st = await d.status(unit);
  assert.equal(st.state, "failed");
  assert.equal(st.gaveUp, true);
  assert.equal(st.detail, "failed 5 times in a row and stopped retrying; it waits to be started again");
  assert.deepEqual([st.giveUp?.rule, st.giveUp?.tries, st.giveUp?.lines], ["in-a-row", 5, []], "its record: the rule, the tries, the last lines (this run wrote none)");
  // Much later, still not started again: the mark is in its record.
  t += 10 * 60_000;
  assert.deepEqual(await d.tick(), []);
  assert.equal((await d.status(unit)).gaveUp, true);
  await d.stop(unit);
});

/** A process table on the fake clock: each spawned pid lives `lifeOf(n)` ms (n counts the spawns from 0), then is gone. */
function clockTable(clock: () => number, lifeOf: (n: number) => number) {
  const born = new Map<number, { at: number; life: number }>();
  const alive = (pid: number) => {
    const b = born.get(pid);
    return !!b && clock() - b.at < b.life;
  };
  const entry = (pid: number): ProcEntry => ({ pid, ppid: 1, pgid: pid, sid: null, zombie: false });
  const table: ProcTable = {
    kind: "ps",
    sessions: false,
    list: () => [...born.keys()].filter(alive).map(entry),
    get: (pid) => (alive(pid) ? entry(pid) : null),
    startOf: (pid) => {
      if (!born.has(pid)) born.set(pid, { at: clock(), life: lifeOf(born.size) });
      return `S${pid}`;
    },
  };
  return { table, spawns: () => born.size };
}

test("detached restart watch at production timing: a service that runs 4 s before each failure gives up after its 5th failed start in a row, counted through a server restart", async () => {
  const root = mkdtempSync(join(tmpdir(), "sova-detached-slow-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  let t = 1_700_000_000_000;
  // Each run stays up 4 s, then fails: a cycle of about 7 s (4 s up, a tick to see it dead, the 2 s delay),
  // so a 30 s window of starts holds only 4 of them and never reached its limit.
  const { table, spawns } = clockTable(() => t, () => 4_000);
  const opts = { table, restart: true, restartMs: RESTART_SEC * 1000, procsDir: () => join(root, "procs"), logsDir: () => join(root, "logs"), now: () => t };
  let d = new DetachedDriver(100, opts);
  const unit = "u-slow";
  await d.start({ unit, argv: [process.execPath, "-e", "process.exit(3)"], cwd: root, env: {} });
  const step = async () => {
    t += restartTickMs(RESTART_SEC * 1000);
    await d.tick();
  };
  // Three failed starts, then a server restart: a new driver reads the count from the record.
  for (let i = 0; i < 200 && spawns() < 3; i++) await step();
  assert.equal(spawns(), 3);
  d = new DetachedDriver(100, opts);
  await d.adopt();
  let st = await d.status(unit);
  for (let i = 0; i < 200 && !(st = await d.status(unit)).gaveUp; i++) await step();
  assert.equal(st.gaveUp, true, `gave up (${spawns()} starts)`);
  assert.equal(st.state, "failed");
  assert.equal(spawns(), RESTART_BURST, "5 failed starts in a row, then failed");
  assert.equal(st.detail, "failed 5 times in a row and stopped retrying; it waits to be started again");
  assert.ok(JSON.parse(readFileSync(join(root, "procs", `${unit}.json`), "utf8")).gaveUp, "its record keeps it");
  t += 10 * 60_000;
  await d.tick();
  assert.equal(spawns(), RESTART_BURST, "never started again");
  await d.stop(unit);
});

test("detached restart watch at production timing: a service that stays up past STABLE_RUN_SEC between its failures never gives up in a row, but does at its 10th failure within an hour", async () => {
  const root = mkdtempSync(join(tmpdir(), "sova-detached-stable-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  let t = 1_700_000_000_000;
  // Three quick failures (4 s each), then a run that stays up 61 s and fails too, over and over: never 5 quick
  // failures in a row, but its 10th failure comes about 4 minutes in, well within the hour.
  const { table, spawns } = clockTable(() => t, (n) => (n % 4 === 3 ? (STABLE_RUN_SEC + 1) * 1000 : 4_000));
  const d = new DetachedDriver(100, { table, restart: true, restartMs: RESTART_SEC * 1000, procsDir: () => join(root, "procs"), logsDir: () => join(root, "logs"), now: () => t });
  const unit = "u-stable";
  await d.start({ unit, argv: [process.execPath, "-e", "process.exit(3)"], cwd: root, env: {} });
  let st = await d.status(unit);
  for (let i = 0; i < 2_000 && !st.gaveUp; i++) {
    t += restartTickMs(RESTART_SEC * 1000);
    await d.tick();
    st = await d.status(unit);
    if (!st.gaveUp) assert.ok((st.failuresInRow ?? 0) < RESTART_BURST, `never 5 in a row (${spawns()} starts)`);
  }
  assert.equal(spawns(), HOURLY_LIMIT, "10 starts, every one failed, then it gave up");
  assert.equal(st.state, "failed");
  assert.equal(st.giveUp?.rule, "in-an-hour");
  assert.equal(st.giveUp?.tries, HOURLY_LIMIT);
  assert.equal(st.detail, "failed 10 times in an hour and stopped retrying; it waits to be started again");
  // Gone on the fake table, so the stop has nothing left to signal.
  t += 10 * 60_000;
  await d.stop(unit);
  assert.equal((await d.status(unit)).state, "missing");
});
