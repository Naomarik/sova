// Run: pnpm test:int server/merge-queue/scenarios-cpu-limit.integration.test.ts
import { setup, settled } from "./testing/scenario-kit";
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { runProc } from "./copy";
import { type CpuSample, setChecksLimitForTest } from "./cpu-limit";

/**
 * The time-out rule under the agents' CPU limit (§app.merge-queue/time-limit, cpu-limit.ts), on the real queue and the
 * real run (testing/harness.ts). The limit is on at 2 cores; systemd is stood in for: each scoped step runs its own
 * argv plainly (what systemd-run would exec), and the CPU counters are a stand-in clock: sova.slice is throttled half
 * the time throughout; "other work" grows the chats' usage by a core (optionally not while a step runs on the target
 * alone); a CPU-hungry step uses a core itself, a hanging one (the fixture's `hang` sleeps) none.
 */

const CORES = 2;
afterEach(() => setChecksLimitForTest(null));

/** The limit on, scopes stood in for; `others`: the cores the other work under the limit uses meanwhile; `own`: the
 *  cores each step uses (from its own start: a scope's counter starts at 0). */
function limitOn(others: number, own: number, o: { quietOnTarget?: boolean } = {}): { scoped: string[][] } {
  const scoped: string[][] = [];
  const born = new Map<string, number>();
  // The other work's counter, grown at `others` cores while busy (`quietOnTarget`: not while a step runs on the
  // target alone, SOVA_STEP rerun-master:…).
  let othersUsec = 0;
  let busy = true;
  let at = Date.now();
  const tick = () => {
    const now = Date.now();
    if (busy) othersUsec += (now - at) * 1000 * others;
    at = now;
    return now;
  };
  const t0 = Date.now();
  const sample = (unit: string): CpuSample => {
    const now = tick();
    if (!born.has(unit)) born.set(unit, now);
    // Throttled half the time either way: the check alone hits the limit by its own demand too.
    return { othersUsec, throttledUsec: (now - t0) * 1000 * 0.5, ownUsec: (now - born.get(unit)!) * 1000 * own };
  };
  setChecksLimitForTest({
    platform: "linux",
    limitCores: async () => CORES,
    sample,
    exec: async () => ({ code: 0, stdout: "", stderr: "" }),
    run: (argv, opts) => {
      if (argv[0] !== "systemd-run") return runProc(argv, opts);
      scoped.push(argv);
      tick();
      busy = !(o.quietOnTarget && (opts.env.SOVA_STEP ?? "").startsWith("rerun-master:"));
      return runProc(argv.slice(argv.indexOf("--") + 1), opts);
    },
  });
  return { scoped };
}

describe("a check past its time limit under the agents' CPU limit", () => {
  test("with no other work under the limit, it is still the branch's: timed on the target alone and sent back", async () => {
    const { scoped } = limitOn(0, 1);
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

  test("hanging while other work is busy under the limit, it is still the branch's: a check that wants no CPU isn't slowed by the limit", async () => {
    limitOn(1, 0);
    const { fx, h } = await setup({ unitTimeout: 3 });
    const b = fx.branch("b", { "tests/x.txt": "hang\n" });
    const e = await h.waitEntry((await h.add({ branch: b.branch })).id, settled);
    assert.ok(e.state === "with-chat" || e.state === "needs-fix", `${e.state}: ${e.reason}`);
    const run = h.run(e.run!);
    assert.deepEqual([run.verdict, run.blame], ["failed", "branch"]);
    assert.match(run.why ?? "", /Unit tests ran past its 3 s time limit with your branch and finishes in \d+ s on master alone/);
  });

  test("busy other work while it ran with the branch AND while it was timed on the target, finishing there in time: still the branch's", async () => {
    limitOn(1, 1);
    const { fx, h } = await setup({ unitTimeout: 3 });
    const b = fx.branch("b", { "tests/x.txt": "hang\n" });
    const e = await h.waitEntry((await h.add({ branch: b.branch })).id, settled);
    assert.ok(e.state === "with-chat" || e.state === "needs-fix", `${e.state}: ${e.reason}`);
    assert.deepEqual([h.run(e.run!).verdict, h.run(e.run!).blame], ["failed", "branch"]);
  });

  test("with other work using a real share: excused, run again once by itself, then only that entry waits for the user, never the chat, and the next in line still runs", async () => {
    // Busy while it ran with the branch; quiet while it was timed on the target alone, where it finished in time.
    limitOn(1, 1, { quietOnTarget: true });
    const { fx, h } = await setup({ unitTimeout: 3 });
    const b = fx.branch("b", { "tests/x.txt": "hang\n" });
    const c = fx.branch("c", { "README.md": "# c\n" });
    const eb = await h.add({ branch: b.branch });
    const ec = await h.add({ branch: c.branch });
    const waits = await h.waitEntry(eb.id, settled);
    assert.equal(waits.state, "needs-user", `${waits.state}: ${waits.reason}`);
    assert.match(waits.decision?.question ?? "", /^Slowed by the agents' CPU limit twice: Unit tests ran past its 3 s time limit, slowed by the agents' CPU limit \(the check used [\d.]+ and other work under the limit [\d.]+ of its 2 cores; the limit held the agents back \d+% of the time\)\. Raise the limit in Settings → General, or Land it again once the other agents' work is done\.$/);
    assert.equal(waits.runs.length, 2, "run again once, by itself");
    for (const id of waits.runs) {
      const run = h.run(id);
      assert.deepEqual([run.verdict, run.blame], ["machine", "machine"]);
      const detail = (id: string) => run.steps.find((s) => s.id === id)?.detail ?? "";
      // Timed on the target alone as always; in time there, so the limit's doing, not the branch's.
      assert.equal(detail("check:unit"), "ran past its time limit (3 s), slowed by the agents' CPU limit: timed on master alone next");
      assert.match(detail("rerun-master:unit"), /^finishes on master alone in \d+ s \(limit 3 s\); with the branch it was slowed by the agents' CPU limit$/);
    }
    // Never the branch's chat: after its Land's acknowledgement, the only word to it is the user's decision on its card.
    assert.deepEqual(h.notices.filter((n) => n.branch === b.branch).map((n) => n.kind), ["approved", "decision"]);
    // The queue isn't paused: the next in line runs and lands.
    const next = await h.waitEntry(ec.id, settled);
    assert.equal(next.state, "landed", `${next.state}: ${next.reason}`);
    assert.equal((await h.view()).paused ?? null, null);
  });
});
