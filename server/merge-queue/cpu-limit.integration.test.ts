// Run: pnpm test:int server/merge-queue/cpu-limit.integration.test.ts
// A step under the agents' CPU limit in a real transient scope (server/merge-queue/cpu-limit.ts): the program keeps
// runProc's contract (its output, exit code, environment, the time limit's kill), and a scope cut at its time limit
// leaves no process behind, even one that left the process group. The scope goes in a stand-in slice of this file's own
// (top level, no dash), never sova.slice or sova-checks.slice. Needs Linux with the systemd user manager; skipped elsewhere.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { runInLimit, setChecksLimitForTest } from "./cpu-limit";
import { until } from "./testing/repo";

const can = (cmd: string, args: string[]) => spawnSync(cmd, args, { stdio: "ignore", timeout: 10_000 }).status === 0;
const ready = process.platform === "linux" && can("systemctl", ["--user", "show", "--property=Version"]) && can("systemd-run", ["--version"]);
const SLICE = `sovacheckstandin_${process.pid}.slice`;
const root = mkdtempSync(join(tmpdir(), "cpu-limit-int-"));
after(() => {
  setChecksLimitForTest(null);
  if (ready) spawnSync("systemctl", ["--user", "stop", SLICE], { stdio: "ignore", timeout: 30_000 });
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
});
