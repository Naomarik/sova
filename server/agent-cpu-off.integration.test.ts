// Off means nothing of the agents' CPU limit runs (al_3, §app.load-priority/ceiling), on the code that starts and stops
// real processes: the detached driver (chats on macOS, project services, their waited-for runs) and the leftovers'
// kill. With the limit off, a driver of agents' work (cpuLimit "agent") starts each unit with its very argv and never
// hands anything to the throttler, nor reads the process table for it: it behaves as a driver without the option.
// The throttler is a real MacCpu on stand-ins counting every touch; the agents' unit tests: agent-cpu-off.test.ts.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, test } from "node:test";

process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "sova-cpu-off-"));
const { MacCpu, setMacCpuForTest } = await import("./agent-cpu-mac");
const { DetachedDriver } = await import("./project-services/drivers");
const { realLeftoverHost } = await import("./project-services/leftovers");
type UnitReg = import("./agent-cpu-mac/throttler").UnitReg;
after(() => rmSync(process.env.PI_CODING_AGENT_DIR!, { recursive: true, force: true }));
afterEach(() => setMacCpuForTest(null));

/** A MacCpu that is off and counts every call into it and every touch of the machine through it. */
class Spy extends MacCpu {
  readonly calls: string[] = [];
  loads = 0;
  timers = 0;
  constructor() {
    // The stand-ins count on the spy this is (set below, before anything can call them).
    super({ reader: () => (void spy.loads++, null), store: { read: () => [], write: () => void spy.calls.push("store.write") }, every: () => (spy.timers++, () => {}) });
    spy = this;
  }
  override register(reg: UnitReg) {
    this.calls.push(`register ${reg.id}`);
    super.register(reg);
  }
  override release(id: string) {
    this.calls.push(`release ${id}`);
    super.release(id);
  }
  override afterTerm(pids: readonly number[]) {
    this.calls.push(`afterTerm ${pids.join(",")}`);
    super.afterTerm(pids);
  }
}
let spy: Spy;

const cmdline = (pid: number) => readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean);
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const until = async (ok: () => boolean, ms = 10_000) => {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
  assert.ok(ok());
};

test("off: a driver of agents' work starts, signals, stops and waits for its units exactly as a driver without the limit", { skip: process.platform !== "linux" && "reads /proc for each process's argv" }, async () => {
  for (const cpuLimit of [undefined, "agent"] as const) {
    const m = new Spy();
    setMacCpuForTest(m);
    const d = new DetachedDriver(2_000, { restart: false, procsDir: () => join(process.env.PI_CODING_AGENT_DIR!, `procs-${cpuLimit}`), logsDir: () => join(process.env.PI_CODING_AGENT_DIR!, `logs-${cpuLimit}`), ...(cpuLimit ? { cpuLimit } : {}) });
    const argv = ["sleep", "30"];
    const env = { PATH: process.env.PATH ?? "" };
    // Started, then ended by a signal.
    await d.start({ unit: "a", argv, cwd: tmpdir(), env });
    const a = (await d.status("a")).pid!;
    assert.deepEqual(cmdline(a), argv, `${cpuLimit}: its very argv`);
    await d.signal("a", "TERM");
    await until(() => !alive(a) || /State:\s+Z/.test(readFileSync(`/proc/${a}/status`, "utf8")));
    // Started, then stopped.
    await d.start({ unit: "b", argv, cwd: tmpdir(), env });
    await d.stop("b");
    assert.equal((await d.status("b")).state, "missing");
    // A waited-for run.
    const r = await d.runOnce({ unit: "c", argv: ["true"], cwd: tmpdir(), env, timeoutSec: 30 });
    assert.equal(r.code, 0);
    assert.deepEqual([m.calls, m.loads, m.timers], [[], 0, 0], `${cpuLimit}: nothing handed to the throttler, nothing of it touched`);
  }
});

test("off: the leftovers' kill signals the process and nothing more", async () => {
  const m = new Spy();
  setMacCpuForTest(m);
  const { spawn } = await import("node:child_process");
  const child = spawn("sleep", ["30"], { stdio: "ignore" });
  const host = realLeftoverHost({ ownedByCopy: () => false, isChatProcess: () => false, redact: (t) => t, stopUnit: async () => ({ code: 0, stderr: "" }) });
  host.signal(child.pid!, "SIGTERM");
  await new Promise((r) => child.once("exit", r));
  assert.deepEqual([m.calls, m.loads, m.timers], [[], 0, 0]);
});
