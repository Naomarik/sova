// Run: pnpm test:int server/merge-queue/scenarios-cpu-limit.integration.test.ts
import { setup, settled } from "./testing/scenario-kit";
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { runProc } from "./copy";
import { type CpuSample, setChecksLimitForTest } from "./cpu-limit";

/**
 * The time-out rule under the agents' CPU limit (§app.merge-queue/time-limit, cpu-limit.ts), on the real queue and the
 * real run (testing/harness.ts). The limit is on at 2 cores; systemd is stood in for: each scoped step runs its own
 * argv plainly (what systemd-run would exec), and the CPU counters are a stand-in clock: "no other work" grows only
 * sova.slice's throttled time (the check's own demand), "other work" also grows the chats' usage by a core.
 */

const CORES = 2;
afterEach(() => setChecksLimitForTest(null));

/** The limit on, scopes stood in for; `others`: the cores the other work under the limit uses meanwhile. */
function limitOn(others: number): { scoped: string[][] } {
  const scoped: string[][] = [];
  const t0 = Date.now();
  const sample = (): CpuSample => {
    const us = (Date.now() - t0) * 1000;
    // Throttled half the time either way: the check alone hits the limit by its own demand too.
    return { othersUsec: us * others, throttledUsec: us * 0.5 };
  };
  setChecksLimitForTest({
    limitCores: async () => CORES,
    sample,
    exec: async () => ({ code: 0, stdout: "", stderr: "" }),
    run: (argv, o) => {
      if (argv[0] !== "systemd-run") return runProc(argv, o);
      scoped.push(argv);
      return runProc(argv.slice(argv.indexOf("--") + 1), o);
    },
  });
  return { scoped };
}

describe("a check past its time limit under the agents' CPU limit", () => {
  test("with no other work under the limit, it is still the branch's: timed on the target alone and sent back", async () => {
    const { scoped } = limitOn(0);
    const { fx, h } = await setup({ unitTimeout: 3 });
    const b = fx.branch("b", { "tests/x.txt": "hang\n" });
    const e = await h.waitEntry((await h.add({ branch: b.branch })).id, settled);
    assert.ok(e.state === "with-chat" || e.state === "needs-fix", `${e.state}: ${e.reason}`);
    const run = h.run(e.run!);
    assert.deepEqual([run.verdict, run.blame], ["failed", "branch"]);
    assert.match(run.why ?? "", /Unit tests ran past its 3 s time limit with your branch and finishes in \d+ s on master alone/);
    assert.ok(run.steps.some((s) => s.id === "rerun-master:unit" && /the time-out is the branch's/.test(s.detail ?? "")), JSON.stringify(run.steps.map((s) => [s.id, s.detail])));
    // Every step ran in the checks' slice.
    assert.ok(scoped.length >= 3 && scoped.every((a) => a.includes("--slice=sova-checks.slice")), JSON.stringify(scoped.map((a) => a.slice(0, 8))));
  });

  test("with other work using a real share: excused, run again once by itself, then it waits for the user, never the chat", async () => {
    limitOn(1);
    const { fx, h } = await setup({ unitTimeout: 3 });
    const b = fx.branch("b", { "tests/x.txt": "hang\n" });
    const e = await h.add({ branch: b.branch });
    const v = await h.waitView((x) => x.paused?.kind === "machine", "paused: slowed by the limit twice");
    assert.match(v.paused!.why, /^Slowed by the agents' CPU limit twice: Unit tests ran past its 3 s time limit, slowed by the agents' CPU limit \(other work under the limit used [\d.]+ of its 2 cores; the limit held the agents back \d+% of the time\)\. No branch is blamed\./);
    const now = await h.entry(e.id);
    assert.equal(now.state, "queued", "it keeps its place in line");
    assert.equal(now.runs.length, 2, "run again once, by itself");
    for (const id of now.runs) {
      const run = h.run(id);
      assert.deepEqual([run.verdict, run.blame], ["machine", "machine"]);
      assert.ok(run.steps.some((s) => s.id === "check:unit" && s.detail === "ran past its time limit (3 s), slowed by the agents' CPU limit"), JSON.stringify(run.steps.map((s) => [s.id, s.detail])));
      assert.equal(run.steps.some((s) => s.id.startsWith("rerun-master:")), false, "never timed on the target: nobody is blamed");
    }
  });
});
