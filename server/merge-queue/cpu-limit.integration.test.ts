// Run: pnpm test:int server/merge-queue/cpu-limit.integration.test.ts
// A step under the agents' CPU limit in a real transient scope (server/merge-queue/cpu-limit.ts): the program keeps
// runProc's contract (its output, exit code, environment, the time limit's kill), and a scope cut at its time limit
// leaves no process behind, even one that left the process group. The scope goes in a stand-in slice of this file's own
// (top level, no dash), never sova.slice or sova-checks.slice. Needs Linux with the systemd user manager; skipped elsewhere.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { sliceCgroupPath, userManagerCgroup } from "../project-services/drivers";
import { POLL_MS, runInLimit, setChecksLimitForTest, statField } from "./cpu-limit";
import { until } from "./testing/repo";

const can = (cmd: string, args: string[]) => spawnSync(cmd, args, { stdio: "ignore", timeout: 10_000 }).status === 0;
const ready = process.platform === "linux" && can("systemctl", ["--user", "show", "--property=Version"]) && can("systemd-run", ["--version"]);
const SLICE = `sovacheckstandin_${process.pid}.slice`;
const WEIGHED = `sovacheckweight_${process.pid}.slice`;
const SERVER = `sovacheckserver_${process.pid}.service`;
const root = mkdtempSync(join(tmpdir(), "cpu-limit-int-"));
after(() => {
  setChecksLimitForTest(null);
  if (ready) {
    for (const s of [SERVER, SLICE, WEIGHED]) spawnSync("systemctl", ["--user", "stop", s], { stdio: "ignore", timeout: 30_000 });
    // The runtime drop-in the weight test wrote goes too.
    spawnSync("systemctl", ["--user", "revert", WEIGHED], { stdio: "ignore", timeout: 30_000 });
  }
  rmSync(root, { recursive: true, force: true });
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const env = () => Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined));

describe("a step in a real scope", { skip: !ready && "needs the systemd user manager" }, () => {
  test("runs as the scope in the given slice, with runProc's output, exit code and environment", async () => {
    setChecksLimitForTest({ limitCores: async () => 2, slice: SLICE, sample: () => null });
    const p = await runInLimit(["sh", "-c", 'echo "mark=$MARK"; cat /proc/self/cgroup; exit 3'], { cwd: root, env: { ...env(), MARK: "m1" }, timeoutMs: 30_000, label: "int" });
    assert.ok(p.limit?.placed, JSON.stringify(p.limit));
    assert.equal(p.code, 3, p.out);
    assert.match(p.out, /^mark=m1$/m);
    assert.match(p.out, new RegExp(`/${SLICE.replace(".", "\\.")}/${p.limit.unit.replace(/\./g, "\\.")}$`, "m"), p.out);
  });

  test("past its time limit: timedOut, at once, and nothing it started is left, a process that left its group included", async () => {
    setChecksLimitForTest({ limitCores: async () => 2, slice: SLICE, sample: () => null });
    const started = Date.now();
    // (systemd-run would have turned `$$` into `$` without --expand-environment=no: the pids below prove it didn't.)
    // `setsid` puts the second sleep in a session of its own: killing the step's process group misses it; the scope's
    // stop doesn't.
    const p = await runInLimit(["sh", "-c", "echo sh=$$; setsid sleep 600 & echo away=$!; sleep 600"], { cwd: root, env: env(), timeoutMs: 1_000, label: "int" });
    assert.equal(p.timedOut, true, p.out);
    assert.ok(Date.now() - started < 20_000, `ended ${Date.now() - started} ms after it started`);
    const pids = [...p.out.matchAll(/^(?:sh|away)=(\d+)$/gm)].map((m) => Number(m[1]));
    assert.equal(pids.length, 2, p.out);
    await until("every process of the step gone", () => pids.every((pid) => !alive(pid)), 15_000);
    assert.ok(p.limit?.placed);
    const state = spawnSync("systemctl", ["--user", "show", p.limit.unit, "--property=ActiveState"], { encoding: "utf8" }).stdout.trim();
    assert.notEqual(state, "ActiveState=active", "the scope is stopped");
  });

  test("the step's own CPU is read from its scope while it runs", async () => {
    const own = (unit: string, slice: string) => {
      try {
        return statField(readFileSync(`${userManagerCgroup()}/${sliceCgroupPath(slice)}/${unit}/cpu.stat`, "utf8"), "usage_usec");
      } catch {
        return null;
      }
    };
    setChecksLimitForTest({ limitCores: async () => 2, slice: SLICE, sample: (unit, slice) => ({ othersUsec: 0, throttledUsec: 0, ownUsec: own(unit, slice) }) });
    // A busy loop past two polls, cut at its time limit.
    const p = await runInLimit(["sh", "-c", "while :; do :; done"], { cwd: root, env: env(), timeoutMs: POLL_MS * 2 + 500, label: "int" });
    assert.equal(p.timedOut, true);
    assert.ok(p.limit?.placed && p.limit.window, JSON.stringify(p.limit));
    assert.ok(p.limit.window.ownUsec >= 1_000_000, `own use ${p.limit.window.ownUsec} µs over ${p.limit.window.ms} ms`);
  });

  test("a weight set on a slice systemd hasn't made yet takes, and holds while scopes come and go in it", async () => {
    const weight = () => spawnSync("systemctl", ["--user", "show", WEIGHED, "--property=CPUWeight"], { encoding: "utf8" }).stdout.trim();
    assert.equal(spawnSync("systemctl", ["--user", "set-property", "--runtime", WEIGHED, "CPUWeight=400"], { encoding: "utf8" }).status, 0);
    assert.equal(weight(), "CPUWeight=400");
    setChecksLimitForTest({ limitCores: async () => 2, slice: WEIGHED, sample: () => null });
    // The scope's parent (the slice) from the unified `0::` line alone: a hybrid host adds v1 lines (`1:net_cls:/`).
    const p = await runInLimit(["sh", "-c", `cat "/sys/fs/cgroup$(sed -n 's/^0:://p' /proc/self/cgroup | sed 's|/[^/]*$||')/cpu.weight"`], { cwd: root, env: env(), timeoutMs: 30_000, label: "int" });
    assert.deepEqual([p.code, p.out.trim()], [0, "400"], p.out);
    spawnSync("systemctl", ["--user", "stop", WEIGHED], { stdio: "ignore", timeout: 30_000 });
    assert.equal(weight(), "CPUWeight=400", "after the slice is gone");
  });

  test("a step stops with the server it is bound to, as a plain child of the server does", async () => {
    // A stand-in server unit, never sova-runtime.service.
    assert.equal(spawnSync("systemd-run", ["--user", "--quiet", `--unit=${SERVER}`, "--", "sleep", "600"], { encoding: "utf8" }).status, 0);
    setChecksLimitForTest({ limitCores: async () => 2, slice: SLICE, sample: () => null, bindsTo: () => SERVER });
    let unit = "";
    const step = runInLimit(["sh", "-c", "echo started; exec sleep 600"], { cwd: root, env: env(), timeoutMs: 120_000, label: "bound", log: () => undefined });
    const active = (u: string) => spawnSync("systemctl", ["--user", "is-active", u], { encoding: "utf8" }).stdout.trim() === "active";
    await until("the step's scope running", () => {
      const list = spawnSync("systemctl", ["--user", "list-units", "--plain", "--no-legend", "sova-check-bound-*.scope"], { encoding: "utf8" }).stdout.trim();
      unit = list.split(/\s+/)[0] ?? "";
      return unit && active(unit);
    }, 15_000);
    const started = Date.now();
    spawnSync("systemctl", ["--user", "stop", SERVER], { stdio: "ignore", timeout: 30_000 });
    const p = await step;
    assert.ok(Date.now() - started < 20_000, `ended ${Date.now() - started} ms after the server stopped`);
    assert.equal(p.timedOut, false);
    assert.equal(active(unit), false, "the scope stopped with the server");
  });
});
