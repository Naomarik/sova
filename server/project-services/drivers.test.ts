import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { DetachedDriver, parseShow, parseShowMany, parseUsUtc, RESTART_BURST, RESTART_SEC, SLICE, STABLE_RUN_SEC, startLimitIntervalSec, sliceCgroupPath, SystemdDriver, systemdRunArgv, unitCgroupPids, userManagerCgroup, type Exec } from "./drivers";
import type { ProcEntry, ProcTable } from "./proctable";
import { idleCounters } from "../idle-readout";

process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "sova-drivers-"));
after(() => rmSync(process.env.PI_CODING_AGENT_DIR!, { recursive: true, force: true }));

test("systemd-run argv: a transient user unit in the services slice, env sorted, argv after --", () => {
  const a = systemdRunArgv({ unit: "sova-svc-abc123-p-1-web", argv: ["node", "server.js", "--port", "4010"], cwd: "/w", env: { B: "2", A: "x y" } });
  // No --collect: a service that gave up stays loaded as failed (start-limit-hit), so a server restart still sees it.
  assert.deepEqual(a.slice(0, 6), ["--user", "--unit=sova-svc-abc123-p-1-web", "--slice=sova-agents-services.slice", "--quiet", "--working-directory=/w", "--property=StandardInput=null"]);
  assert.ok(a.includes("--property=KillMode=mixed") && a.includes("--property=Restart=on-failure"));
  assert.ok(a.includes("--property=RestartSec=2") && a.includes("--property=StartLimitIntervalSec=310") && a.includes("--property=StartLimitBurst=5"), "its own start limit, sized from RestartSec and the stable run");
  assert.ok(a.indexOf("--setenv=A=x y") < a.indexOf("--setenv=B=2"), "env in a fixed order");
  assert.deepEqual(a.slice(a.indexOf("--") + 1), ["node", "server.js", "--port", "4010"], "the argv is passed as is, never through a shell");
  const once = systemdRunArgv({ unit: "sova-hook-x", argv: ["true"], cwd: "/w", env: {} }, { timeoutSec: 30 });
  assert.ok(once.includes("--wait") && once.includes("--property=RuntimeMaxSec=30") && once.includes("--property=KillMode=control-group"));
  assert.ok(!once.includes("--property=Restart=on-failure"), "a hook is never restarted");
  assert.ok(once.includes("--collect") && !once.some((x) => x.startsWith("--property=StartLimit")), "a hook is collected and has no start limit");
  const chat = systemdRunArgv({ unit: "sova-chat-x", argv: ["true"], cwd: "/w", env: {} }, undefined, { restart: false });
  assert.ok(chat.includes("--collect") && !chat.some((x) => x.startsWith("--property=StartLimit")), "a unit with no Restart= is collected as before");
});

test("systemd's start limit catches 5 failed starts in a row however slowly each fails, and never a service that stays up between failures", () => {
  const interval = startLimitIntervalSec();
  assert.equal(interval, RESTART_BURST * (RESTART_SEC + STABLE_RUN_SEC));
  // systemd refuses the start after StartLimitBurst starts inside one interval (counted from the first).
  // A service that runs `ran` seconds then fails: its RESTART_BURST+1-th start comes RESTART_BURST cycles after the first.
  const refused = (ran: number) => RESTART_BURST * (ran + RESTART_SEC) < interval;
  for (const ran of [0, 1, 4, 30, STABLE_RUN_SEC - 1]) assert.ok(refused(ran), `a service failing after ${ran} s gives up`);
  // The fixed 30 s interval this replaces let a service that ran 4 s restart forever.
  assert.ok(!(RESTART_BURST * (4 + RESTART_SEC) < 30));
  for (const ran of [STABLE_RUN_SEC, STABLE_RUN_SEC + 10, 3_600]) assert.ok(!refused(ran), `a service up ${ran} s before each failure never gives up`);
});

test("systemctl show parses into the unit's state", () => {
  assert.deepEqual(parseShow("LoadState=not-found\nActiveState=inactive\n"), { state: "missing", pid: null });
  const up = parseShow("LoadState=loaded\nActiveState=active\nSubState=running\nMainPID=4242\nExecMainStatus=0\nResult=success\n");
  assert.equal(up.state, "active");
  assert.equal(up.pid, 4242);
  const failed = parseShow("LoadState=loaded\nActiveState=failed\nSubState=failed\nMainPID=0\nExecMainStatus=3\nResult=exit-code\n");
  assert.equal(failed.state, "failed");
  assert.equal(failed.exit, 3);
  assert.match(failed.detail!, /exit-code/);
  assert.equal(parseShow("LoadState=loaded\nActiveState=activating\nSubState=auto-restart\n").state, "activating");
  assert.equal(failed.gaveUp, undefined, "a failure is not a give-up");
  const limit = parseShow("LoadState=loaded\nActiveState=failed\nSubState=failed\nMainPID=0\nExecMainStatus=3\nResult=start-limit-hit\n");
  assert.equal(limit.state, "failed");
  assert.equal(limit.gaveUp, true, "systemd's start limit: it gave up");
  assert.equal(limit.detail, "stopped by the system limit after 5 tries; it waits to be started again");
});

test("systemctl show's restart facts: NRestarts, whether it is failing, the last run's times and exit, for one unit or several", () => {
  const unit = (id: string, more: string) => `Id=${id}.service\nLoadState=loaded\n${more}\nStartLimitBurst=5\n`;
  const text = [
    unit("a", "ActiveState=activating\nSubState=auto-restart\nResult=exit-code\nNRestarts=3\nExecMainStatus=3\nExecMainCode=1\nExecMainStartTimestamp=Sun 2026-11-22 07:15:40.250000 UTC\nExecMainExitTimestamp=Sun 2026-11-22 07:15:40.650000 UTC"),
    unit("b", "ActiveState=active\nSubState=running\nMainPID=9\nNRestarts=1\nExecMainStatus=9\nExecMainCode=2\nExecMainStartTimestamp=Sun 2026-11-22 07:15:42.650000 UTC\nExecMainExitTimestamp=Sun 2026-11-22 07:15:40.650000 UTC"),
    unit("c", "ActiveState=failed\nSubState=failed\nResult=start-limit-hit\nNRestarts=5\nExecMainStatus=3\nExecMainCode=1\nExecMainStartTimestamp=Sun 2026-11-22 07:15:40.250000 UTC\nExecMainExitTimestamp="),
    "Id=gone.service\nLoadState=not-found\nActiveState=inactive\nNRestarts=0\n",
  ].join("\n");
  const got = parseShowMany(text);
  const at = (s: string) => Date.parse(`2026-11-22T07:15:${s}Z`);
  assert.deepEqual(got.get("a")!.restarts, { restarts: 3, failing: true, limitHit: false, startAt: at("40.250"), exitAt: at("40.650"), exit: 3, burst: 5 });
  assert.deepEqual(got.get("b")!.restarts, { restarts: 1, failing: false, limitHit: false, startAt: at("42.650"), exitAt: at("40.650"), exit: null, burst: 5 }, "a signal leaves no exit code");
  assert.deepEqual([got.get("c")!.restarts!.failing, got.get("c")!.restarts!.limitHit, got.get("c")!.restarts!.exitAt], [true, true, null]);
  assert.equal(got.get("gone")!.state, "missing");
  assert.equal(parseUsUtc("Sun 2026-11-22 07:15:40 UTC"), at("40.000"));
  assert.equal(parseUsUtc(""), null);
  assert.equal(parseShow("LoadState=loaded\nActiveState=active\n").restarts, undefined, "no facts read, none made up");
});

test("the systemd driver only ever names its own unit, by argv", async () => {
  const calls: string[][] = [];
  const exec: Exec = async (file, args) => {
    calls.push([file, ...args]);
    if (file === "systemctl" && args[1] === "show") return { code: 0, stdout: "LoadState=loaded\nActiveState=active\nSubState=running\nMainPID=7\n", stderr: "" };
    return { code: 0, stdout: "", stderr: "" };
  };
  const d = new SystemdDriver(exec);
  await d.start({ unit: "sova-svc-h-i-web", argv: ["x"], cwd: "/w", env: {} });
  await d.stop("sova-svc-h-i-web");
  await d.signal("sova-svc-h-i-web", "HUP");
  assert.deepEqual((await d.status("sova-svc-h-i-web")).pid, 7);
  for (const c of calls) {
    assert.ok(c[0] === "systemctl" || c[0] === "systemd-run", c.join(" "));
    assert.ok(c.includes("--user"), `user manager only: ${c.join(" ")}`);
    assert.ok(c.some((a) => a.includes("sova-svc-h-i-web")), `names its unit: ${c.join(" ")}`);
  }
  assert.ok(calls.some((c) => c.join(" ") === "systemctl --user kill --signal=SIGHUP --kill-whom=main sova-svc-h-i-web.service"));
  const unreachable = new SystemdDriver(async () => ({ code: 1, stdout: "", stderr: "Failed to connect to bus" }));
  assert.deepEqual(await unreachable.available(), { ok: false, detail: "no systemd user manager reachable: Failed to connect to bus" });
});

test("systemd-run argv: a relative command is resolved against the unit's directory, not systemd-run's", () => {
  const rel = systemdRunArgv({ unit: "sova-hook-x", argv: [".sova/bin/setup", "a"], cwd: "/w/co", env: {} }, { timeoutSec: 30 });
  assert.deepEqual(rel.slice(rel.indexOf("--") + 1), ["/w/co/.sova/bin/setup", "a"]);
  for (const cmd of ["npm", "/usr/bin/env"]) {
    const a = systemdRunArgv({ unit: "sova-hook-x", argv: [cmd], cwd: "/w/co", env: {} }, { timeoutSec: 30 });
    assert.deepEqual(a.slice(a.indexOf("--") + 1), [cmd], "a bare name or an absolute path is passed as is");
  }
});

/** A systemd whose `systemd-run` answers `run` and whose journal holds `journal` (MESSAGE strings) for every unit. */
const fakeSystemd = (run: { code: number; stdout?: string; stderr: string }, journal: string[] = []) => {
  const calls: string[][] = [];
  const exec: Exec = async (file, args) => {
    calls.push([file, ...args]);
    if (file === "systemd-run") return { stdout: "", ...run };
    if (file === "journalctl") return { code: 0, stdout: journal.map((m, i) => JSON.stringify({ __REALTIME_TIMESTAMP: String(Date.now() * 1000 + i), MESSAGE: m })).join("\n"), stderr: "" };
    return { code: 0, stdout: "", stderr: "" };
  };
  return { calls, driver: new SystemdDriver(exec) };
};

test("systemd: a run systemd-run could not start reports systemd-run's message, never an exit, and logs it", async () => {
  const { calls, driver } = fakeSystemd({ code: 1, stderr: "Failed to start transient service unit: Unit sova-hook-h-i-setup-deps.service was already loaded or has a fragment file.\n" });
  const r = await driver.runOnce({ unit: "sova-hook-h-i-setup-deps", argv: [".sova/bin/setup"], cwd: "/w", env: {}, timeoutSec: 30 });
  assert.equal(r.code, null);
  assert.equal(r.timedOut, false);
  assert.match(r.launchError ?? "", /systemd-run could not start sova-hook-h-i-setup-deps: Failed to start transient service unit: Unit .* already loaded/);
  const lines = (await driver.logs("sova-hook-h-i-setup-deps", 80)).map((l) => l.text);
  assert.deepEqual(lines, ["systemd-run: Failed to start transient service unit: Unit sova-hook-h-i-setup-deps.service was already loaded or has a fragment file."]);
  assert.deepEqual((await driver.logs("sova-hook-h-i-other", 80)).map((l) => l.text), [], "another unit's log is not it");
  const run = calls.findIndex((c) => c[0] === "systemd-run");
  const stop = calls.findIndex((c) => c.join(" ") === "systemctl --user stop sova-hook-h-i-setup-deps.service");
  const reset = calls.findIndex((c) => c.join(" ") === "systemctl --user reset-failed sova-hook-h-i-setup-deps.service");
  assert.ok(stop >= 0 && reset > stop && run > reset, "a leftover unit of the name is stopped and cleared before the run");
});

test("systemd: a unit's log is told apart by its last start: the run seen first latest, its silence judged by its own words only, and not at all when the journal names no run", async () => {
  const own = (run: string, MESSAGE: string) => ({ _SYSTEMD_INVOCATION_ID: run, MESSAGE });
  const manager = (run: string, MESSAGE: string) => ({ USER_INVOCATION_ID: run, MESSAGE });
  const read = async (journal: object[]) => {
    const r = await new SystemdDriver(async () => ({ code: 0, stdout: journal.map((e) => JSON.stringify(e)).join("\n"), stderr: "" })).runLogs("u", 40);
    return [r.from === null ? null : r.log.slice(r.from).map((l) => l.text), r.log.length, r.silent];
  };
  const first = [manager("a", "Started"), own("a", "old error"), manager("a", "Failed")];
  assert.deepEqual(await read([...first, manager("b", "Started"), own("b", "new error"), manager("b", "Failed")]), [["Started", "new error", "Failed"], 6, false]);
  assert.deepEqual(await read([...first, manager("b", "Started")]), [["Started"], 4, true], "started, nothing said yet");
  assert.deepEqual(await read([own("b", "x"), own("b", "y")]), [["x", "y"], 2, false], "its start is further back than the lines read");
  assert.deepEqual(await read([...first, manager("b", "Started"), own("a", "late last word"), own("b", "up")]), [["Started", "up"], 6, false], "the old run's late word isn't the new one's");
  assert.deepEqual(await read([{ MESSAGE: "old" }, own("b", "new")]), [null, 2, false]);
  assert.deepEqual(await read([]), [[], 0, true]);
});

test("systemd: a hook that ran and failed keeps its exit and its journal, and peak", async () => {
  const said = "Running as unit: sova-hook-h-i-setup-deps.service; invocation ID: 0123\nFinished with result: exit-code\nMain processes terminated with: code=exited/status=1\nMemory peak: 2.0M\n";
  const { driver } = fakeSystemd({ code: 1, stderr: said }, ["npm ERR! missing package-lock.json"]);
  const r = await driver.runOnce({ unit: "sova-hook-h-i-setup-deps", argv: [".sova/bin/setup"], cwd: "/w", env: {}, timeoutSec: 30 });
  assert.equal(r.code, 1);
  assert.equal(r.launchError, undefined);
  assert.equal(r.peakBytes, 2 * 1024 * 1024);
  assert.deepEqual((await driver.logs("sova-hook-h-i-setup-deps", 80)).map((l) => l.text), ["npm ERR! missing package-lock.json"]);
});


test("detached: a recorded pid now someone else's (another start) is never signalled by a stop; a gone leader's own orphans still are (the restart watch: drivers.integration.test.ts)", async () => {
  const root = mkdtempSync(join(tmpdir(), "sova-detached-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  const procs = join(root, "procs");
  mkdirSync(procs, { recursive: true });
  const record = (unit: string, pid: number) =>
    writeFileSync(join(procs, `${unit}.json`), JSON.stringify({ pid, start: "S0", clock: "ps", argv: ["true"], cwd: root, env: {}, at: "" }));
  // Without session ids (macOS): a unit is its leader's tree and groups.
  let entries: ProcEntry[] = [];
  const starts = new Map<number, string>();
  const table: ProcTable = {
    kind: "ps",
    sessions: false,
    list: () => entries,
    get: (pid) => entries.find((e) => e.pid === pid) ?? null,
    startOf: (pid) => starts.get(pid) ?? null,
  };
  // Signals are recorded, never sent (the pids are made up).
  const sent: [number, string][] = [];
  const realKill = process.kill;
  process.kill = ((pid: number, sig: NodeJS.Signals) => {
    sent.push([pid, sig]);
    entries = entries.filter((e) => e.pid !== pid);
    return true;
  }) as typeof process.kill;
  after(() => void (process.kill = realKill));
  const d = new DetachedDriver(200, { table, procsDir: () => procs, logsDir: () => join(root, "logs") });
  // pid 4242 was the unit's; now an unrelated process (another start) leads its own tree there.
  entries = [
    { pid: 4242, ppid: 1, pgid: 4242, sid: null, zombie: false },
    { pid: 4243, ppid: 4242, pgid: 4242, sid: null, zombie: false },
  ];
  starts.set(4242, "S9");
  record("u-reused", 4242);
  assert.equal((await d.status("u-reused")).state === "active", false, "not taken for the unit");
  await d.stop("u-reused");
  assert.deepEqual(sent, [], "nothing signalled");
  assert.equal(existsSync(join(procs, "u-reused.json")), false, "the stale record goes");
  // The leader is gone, its group's members remain (the pid can't be reused while its group lives): they go.
  entries = [{ pid: 5001, ppid: 1, pgid: 5000, sid: null, zombie: false }];
  record("u-orphans", 5000);
  await d.stop("u-orphans");
  assert.deepEqual(sent, [[5001, "SIGTERM"]]);
  // The recorded process itself (same start): signalled.
  sent.length = 0;
  entries = [{ pid: 6000, ppid: 1, pgid: 6000, sid: null, zombie: false }];
  starts.set(6000, "S0");
  record("u-own", 6000);
  await d.stop("u-own");
  assert.deepEqual(sent, [[6000, "SIGTERM"]]);
  process.kill = realKill;
});

test("detached, where reading the table runs a program (ps, off Linux): status, start, stop and the restart watch read it through looks that don't block", async () => {
  const root = mkdtempSync(join(tmpdir(), "sova-detached-look-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  const procs = join(root, "procs");
  mkdirSync(procs, { recursive: true });
  const record = (unit: string, pid: number, start = "S0") =>
    writeFileSync(join(procs, `${unit}.json`), JSON.stringify({ pid, start, clock: "ps", argv: ["true"], cwd: root, env: {}, at: "" }));
  let entries: ProcEntry[] = [{ pid: 6000, ppid: 1, pgid: 6000, sid: null, zombie: false }];
  const starts = new Map([[6000, "S0"]]);
  const looks: (number[] | undefined)[] = [];
  const blocking = () => assert.fail("a synchronous read of a table that runs a program");
  const table: ProcTable = {
    kind: "ps",
    get sessions(): boolean {
      return blocking();
    },
    list: blocking,
    get: blocking,
    startOf: blocking,
    look: async (pids) => {
      looks.push(pids);
      const now = entries.filter((e) => !pids || pids.includes(e.pid));
      return { kind: "ps", sessions: false, list: () => now, get: (pid) => now.find((e) => e.pid === pid) ?? null, startOf: (pid) => (now.some((e) => e.pid === pid) ? (starts.get(pid) ?? null) : null) };
    },
  };
  const sent: [number, string][] = [];
  const realKill = process.kill;
  process.kill = ((pid: number, sig: NodeJS.Signals) => {
    sent.push([pid, sig]);
    entries = entries.filter((e) => e.pid !== pid);
    return true;
  }) as typeof process.kill;
  try {
    const d = new DetachedDriver(200, { table, procsDir: () => procs, logsDir: () => join(root, "logs"), restart: true });
    record("u", 6000);
    assert.deepEqual(await d.status("u"), { state: "active", pid: 6000 });
    assert.deepEqual(looks.at(-1), [6000], "a status looks at the recorded pid alone");
    starts.set(6000, "S9");
    assert.equal((await d.status("u")).state === "active", false, "a later process on the pid is not the unit");
    starts.set(6000, "S0");
    await d.start({ unit: "u", argv: ["true"], cwd: root, env: {} });
    assert.deepEqual(await d.tick(), [], "the watch: the live unit is left as it is");
    await d.stop("u");
    assert.deepEqual(sent, [[6000, "SIGTERM"]]);
    assert.ok(looks.some((p) => p === undefined), "a stop's members come from a look at the whole table");
  } finally {
    process.kill = realKill;
  }
});

test("detached: a look ps could not read is never every process gone: the decision reads the table itself", async () => {
  const root = mkdtempSync(join(tmpdir(), "sova-detached-failed-look-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  const procs = join(root, "procs");
  mkdirSync(procs, { recursive: true });
  writeFileSync(join(procs, "u.json"), JSON.stringify({ pid: 6100, start: "S0", clock: "ps", argv: ["true"], cwd: root, env: {}, at: "" }));
  let entries: ProcEntry[] = [{ pid: 6100, ppid: 1, pgid: 6100, sid: null, zombie: false }];
  const table: ProcTable = {
    kind: "ps",
    sessions: false,
    list: () => entries,
    get: (pid) => entries.find((e) => e.pid === pid) ?? null,
    startOf: (pid) => (entries.some((e) => e.pid === pid) ? "S0" : null),
    look: () => Promise.reject(new Error("ps could not be read (exit 1: ps: process id too large: 999999)")),
  };
  const sent: [number, string][] = [];
  const realKill = process.kill;
  process.kill = ((pid: number, sig: NodeJS.Signals) => {
    sent.push([pid, sig]);
    entries = entries.filter((e) => e.pid !== pid);
    return true;
  }) as typeof process.kill;
  try {
    const d = new DetachedDriver(200, { table, procsDir: () => procs, logsDir: () => join(root, "logs"), restart: true });
    assert.deepEqual(await d.status("u"), { state: "active", pid: 6100 }, "a live unit stays active");
    assert.deepEqual(await d.tick(), [], "the watch starts no second copy");
    await d.stop("u");
    assert.deepEqual(sent, [[6100, "SIGTERM"]], "a stop still finds the unit's processes");
  } finally {
    process.kill = realKill;
  }
});

test("detached: a stop or a start of a unit while the restart watch's look of it runs is left to stand: the watch starts nothing", async () => {
  const root = mkdtempSync(join(tmpdir(), "sova-detached-race-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  const procs = join(root, "procs");
  mkdirSync(procs, { recursive: true });
  // A dead unit due a restart now (restartMs 0); its program never runs, whatever the watch does.
  const record = (pid: number) =>
    writeFileSync(join(procs, "u.json"), JSON.stringify({ pid, start: "S0", clock: "ps", argv: ["/nonexistent/sova-never-run"], cwd: root, env: {}, at: "" }));
  let hold: Promise<void> | null = null;
  let entered: () => void = () => {};
  const empty: ProcTable = { kind: "ps", sessions: false, list: () => [], get: () => null, startOf: () => null };
  const table: ProcTable = {
    ...empty,
    look: async () => {
      const h = hold;
      hold = null; // only the watch's first look waits
      if (h) {
        entered();
        await h;
      }
      return empty;
    },
  };
  const d = new DetachedDriver(200, { table, procsDir: () => procs, logsDir: () => join(root, "logs"), restart: true, restartMs: 0 });
  /** Hold the next look; resolves once the watch is inside it, with its release. */
  const held = (): { inside: Promise<void>; release: () => void } => {
    let release!: () => void;
    hold = new Promise<void>((r) => (release = r));
    const inside = new Promise<void>((r) => (entered = r));
    return { inside, release };
  };

  record(6000);
  let h = held();
  const pass = d.tick();
  await h.inside;
  await d.stop("u");
  assert.equal(existsSync(join(procs, "u.json")), false, "the stop removed the record");
  h.release();
  assert.deepEqual(await pass, [], "the watch started nothing after the stop");
  assert.equal(existsSync(join(procs, "u.json")), false);

  record(6000);
  h = held();
  const again = d.tick();
  await h.inside;
  record(6001); // a start meanwhile wrote its own record
  h.release();
  assert.deepEqual(await again, [], "no second copy beside the start's");
  assert.match(readFileSync(join(procs, "u.json"), "utf8"), /"pid":6001/);
});

test("detached, with session ids: a process in the session of a recorded pid now someone else's is not the unit's", () => {
  const root = mkdtempSync(join(tmpdir(), "sova-detached-own-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  const procs = join(root, "procs");
  mkdirSync(procs, { recursive: true });
  writeFileSync(join(procs, "u.json"), JSON.stringify({ pid: 7000, start: "S0", clock: "procfs", argv: ["true"], cwd: root, env: {}, at: "" }));
  const entries: ProcEntry[] = [
    { pid: 7000, ppid: 1, pgid: 7000, sid: 7000, zombie: false },
    { pid: 7001, ppid: 7000, pgid: 7000, sid: 7000, zombie: false },
  ];
  let start = "S9";
  const table: ProcTable = { kind: "procfs", sessions: true, list: () => entries, get: (pid) => entries.find((e) => e.pid === pid) ?? null, startOf: (pid) => (pid === 7000 ? start : null) };
  const d = new DetachedDriver(200, { table, procsDir: () => procs, logsDir: () => join(root, "logs") });
  assert.equal(d.owns("u", 7001), false, "a later session leader's member");
  start = "S0";
  assert.equal(d.owns("u", 7001), true, "the unit's own");
});

test("detached: a unit's record unchanged since the last read is never read again (one stat a look); a rewrite or removal is seen at the next look", async () => {
  const root = mkdtempSync(join(tmpdir(), "sova-detached-memo-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  const procs = join(root, "procs");
  mkdirSync(procs, { recursive: true });
  const file = join(procs, "u.json");
  // Written whole by a rename, as the driver writes it.
  const write = (pid: number) => {
    writeFileSync(`${file}.tmp`, JSON.stringify({ pid, start: "S0", clock: "procfs", argv: ["true"], cwd: root, env: { BIG: "x".repeat(4000) }, at: "" }));
    renameSync(`${file}.tmp`, file);
  };
  write(7000);
  const entries: ProcEntry[] = [7000, 7100].map((pid) => ({ pid, ppid: 1, pgid: pid, sid: pid, zombie: false }));
  const table: ProcTable = { kind: "procfs", sessions: true, list: () => entries, get: (pid) => entries.find((e) => e.pid === pid) ?? null, startOf: () => "S0" };
  const d = new DetachedDriver(200, { table, procsDir: () => procs, logsDir: () => join(root, "logs") });
  const reads = () => idleCounters().reads["detached unit records"]?.count ?? 0;
  const r0 = reads();
  // A supervisor's 30 passes over the chat (its own look, and the driver's status every 15th).
  for (let i = 0; i < 30; i++) {
    assert.equal(d.owns("u", 7000), true);
    if (i % 15 === 0) assert.equal((await d.status("u")).pid, 7000);
  }
  assert.equal(reads() - r0, 1, "read once");
  write(7100);
  assert.equal(d.owns("u", 7000), false, "the rewrite is seen at once");
  assert.equal((await d.status("u")).pid, 7100);
  assert.equal(reads() - r0, 2);
  rmSync(file);
  assert.equal((await d.status("u")).state, "missing", "a removed record is gone at once");
  write(7000);
  assert.equal(d.owns("u", 7000), true);
  assert.equal(reads() - r0, 3);
});

test("sliceCgroupPath: a dash in a slice's name is a level, as systemd nests it", () => {
  assert.equal(sliceCgroupPath("sova-services.slice"), "sova.slice/sova-services.slice");
  assert.equal(sliceCgroupPath("sova-agents-services.slice"), "sova.slice/sova-agents.slice/sova-agents-services.slice");
  assert.equal(sliceCgroupPath(SLICE), "sova.slice/sova-agents.slice/sova-agents-services.slice");
  assert.equal(sliceCgroupPath("app.slice"), "app.slice");
  assert.equal(sliceCgroupPath("a-b-c.slice"), "a.slice/a-b.slice/a-b-c.slice");
  assert.equal(sliceCgroupPath("-.slice"), "");
  assert.equal(sliceCgroupPath(""), "");
});

test("unitCgroupPids: a services-slice unit is found where systemd puts it (sova.slice/sova-agents.slice/sova-agents-services.slice), not in a flat one", () => {
  const root = mkdtempSync(join(tmpdir(), "sova-cgroup-"));
  try {
    const manager = join(root, "user.slice", "user-1000.slice", "user@1000.service");
    mkdirSync(manager, { recursive: true });
    writeFileSync(join(manager, "cgroup.procs"), "");
    assert.equal(userManagerCgroup(1000, root), manager);
    assert.equal(userManagerCgroup(1001, root), null, "no manager for that user");
    const unit = "sova-svc-abc123-p-1-web.service";
    const nested = join(manager, "sova.slice", "sova-agents.slice", "sova-agents-services.slice", unit);
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(nested, "cgroup.procs"), "4242\n4243\n\n");
    assert.deepEqual(unitCgroupPids(unit, manager), [4242, 4243]);
    // A unit of an earlier server, still in the ceiling's old services leaf, is found there too.
    const old = join(manager, "sova.slice", "sova-services.slice", unit);
    mkdirSync(old, { recursive: true });
    writeFileSync(join(old, "cgroup.procs"), "99\n");
    rmSync(nested, { recursive: true, force: true });
    assert.deepEqual(unitCgroupPids(unit, manager), [99], "the legacy services leaf is read as well");
    // The old, wrong place alone finds nothing: a flat slice is not where systemd puts it.
    const flat = join(root, "flat", "user@1000.service");
    mkdirSync(join(flat, "sova-services.slice", unit), { recursive: true });
    writeFileSync(join(flat, "sova-services.slice", unit, "cgroup.procs"), "77\n");
    assert.deepEqual(unitCgroupPids(unit, flat), []);
    // app.slice and the manager's top still answer for adopted units.
    mkdirSync(join(manager, "app.slice", "shop.service"), { recursive: true });
    writeFileSync(join(manager, "app.slice", "shop.service", "cgroup.procs"), "9\n");
    assert.deepEqual(unitCgroupPids("shop.service", manager), [9]);
    mkdirSync(join(manager, "top.service"), { recursive: true });
    writeFileSync(join(manager, "top.service", "cgroup.procs"), "8\n");
    assert.deepEqual(unitCgroupPids("top.service", manager), [8]);
    assert.deepEqual(unitCgroupPids("gone.service", manager), [], "no cgroup: not running");
    assert.equal(unitCgroupPids(unit, null), null, "no user manager: nothing to read");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
