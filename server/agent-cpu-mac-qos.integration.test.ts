// Run: pnpm test:int server/agent-cpu-mac-qos.integration.test.ts
// The agents' QoS clamp on macOS, on real processes this file starts (server/agent-cpu-mac/qos.ts through
// server/project-services/drivers.ts): a unit of an agents' driver runs at utility QoS while the limit is on (its CPU
// time lands in the utility bucket, as the kernel counts it), as the same process (taskpolicy execs in place), and
// at its usual QoS with the limit off; a waited-for run keeps its exit code; a missing program fails to start as it
// always did; a driver of other work (tunnels, extension programs) is never clamped. macOS on Bun only.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, describe, test } from "node:test";
import { setQosOn } from "./agent-cpu-mac/qos";
import { DetachedDriver, DriverError } from "./project-services/drivers";

const ready = process.platform === "darwin" && !!process.versions.bun;
const root = mkdtempSync(join(tmpdir(), "qos-int-"));
after(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => setQosOn(false));

/** A process's CPU time in the utility and legacy QoS buckets (rusage_info_v6 words 23 and 24), in mach ticks. */
function qosTimes(pid: number): { utility: number; legacy: number; total: number } | null {
  const name = "bun:ffi";
  const { dlopen, FFIType, ptr } = createRequire(import.meta.url)(name) as {
    dlopen(p: string, s: Record<string, { args: unknown[]; returns: unknown }>): { symbols: Record<string, (...a: unknown[]) => number> };
    FFIType: Record<string, unknown>;
    ptr(v: ArrayBufferView): unknown;
  };
  const lib = dlopen("/usr/lib/libSystem.B.dylib", { proc_pid_rusage: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 } });
  const ru = new BigUint64Array(64);
  if (lib.symbols.proc_pid_rusage!(pid, 6, ptr(ru)) !== 0) return null;
  return { utility: Number(ru[23]), legacy: Number(ru[24]), total: Number(ru[2]! + ru[3]!) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const driver = (cpuLimit?: "agent") => {
  const dir = join(root, `d${++n}`);
  return new DetachedDriver(2_000, { restart: false, procsDir: () => join(dir, "procs"), logsDir: () => join(dir, "logs"), ...(cpuLimit ? { cpuLimit } : {}) });
};
const env = { PATH: "/usr/bin:/bin" };

/** Start a busy unit, let it spin, and read where its CPU went; it is stopped after. */
async function spin(d: DetachedDriver, unit: string) {
  await d.start({ unit, argv: ["sh", "-c", "while :; do :; done"], cwd: root, env, nice: 5 });
  try {
    const { pid } = await d.status(unit);
    assert.ok(pid);
    let t = qosTimes(pid)!;
    for (let i = 0; i < 100 && t.total < 1e6; i++) {
      await sleep(20);
      t = qosTimes(pid)!;
    }
    return { pid, t, rec: JSON.parse(readFileSync(join((d as unknown as { opts: { procsDir: () => string } }).opts.procsDir(), `${unit}.json`), "utf8")) as { pid: number; argv: string[] } };
  } finally {
    await d.stop(unit);
  }
}

describe("an agents' unit on macOS", { skip: !ready && "macOS on Bun only" }, () => {
  test("runs at utility QoS while the limit is on, as the process its record names, its argv recorded as asked", async () => {
    setQosOn(true);
    const { pid, t, rec } = await spin(driver("agent"), "qos-on");
    assert.ok(t.utility > 0 && t.utility >= t.total * 0.9, JSON.stringify(t));
    assert.equal(rec.pid, pid);
    assert.deepEqual(rec.argv, ["sh", "-c", "while :; do :; done"]);
  });

  test("with the limit off, or on a driver of other work, it runs as it always did", async () => {
    for (const [what, d, on] of [["limit off", driver("agent"), false], ["not agents' work", driver(), true]] as const) {
      setQosOn(on);
      const { t } = await spin(d, `qos-${what.replace(/\W/g, "")}`);
      assert.equal(t.utility, 0, `${what}: ${JSON.stringify(t)}`);
      assert.ok(t.legacy > 0, `${what}: ${JSON.stringify(t)}`);
    }
  });

  test("a waited-for run keeps its exit code; a missing program fails to start as it always did", async () => {
    setQosOn(true);
    const d = driver("agent");
    const r = await d.runOnce({ unit: "once", argv: ["sh", "-c", "exit 7"], cwd: root, env, timeoutSec: 30 });
    assert.equal(r.code, 7);
    const missing = await d.runOnce({ unit: "missing", argv: ["no-such-program-xyz"], cwd: root, env, timeoutSec: 30 });
    assert.equal(missing.code, null);
    assert.match(missing.launchError ?? "", /cannot start no-such-program-xyz/);
    await assert.rejects(d.start({ unit: "missing2", argv: ["/no/such/program"], cwd: root, env }), DriverError);
  });
});
