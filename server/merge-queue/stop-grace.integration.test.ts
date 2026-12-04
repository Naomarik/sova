import { describe, test } from "node:test";
import { expect } from "./testing/expect";
import { runProc, STOP_GRACE_MS } from "./copy";

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const until = async (ok: () => boolean, ms: number): Promise<boolean> => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (ok()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return ok();
};
const env = { PATH: process.env.PATH ?? "/usr/bin:/bin" };

describe("a stopped queue step: SIGTERM first, SIGKILL after the grace", () => {
  test("the grace is 5 s", () => {
    expect(STOP_GRACE_MS).toBe(5_000);
  });

  test("a step cut off at its time limit gets SIGTERM and may clean up before it goes", async () => {
    const p = await runProc(["sh", "-c", "trap 'echo cleaned; exit 3' TERM; echo ready; while :; do sleep 0.05; done"], { cwd: "/", env, timeoutMs: 500, graceMs: 2_000 });
    expect(p.timedOut).toBe(true);
    expect(p.out).toContain("cleaned");
    expect(p.code).toBe(3);
  });

  test("a stopped step that exits 0 on the SIGTERM still never passes", async () => {
    const p = await runProc(["sh", "-c", "trap 'exit 0' TERM; while :; do sleep 0.05; done"], { cwd: "/", env, timeoutMs: 300, graceMs: 2_000 });
    expect(p.timedOut).toBe(true);
    expect(p.code).toBe(143);
  });

  test("an aborted step gets SIGTERM too", async () => {
    const ac = new AbortController();
    const running = runProc(["sh", "-c", "trap 'echo cleaned; exit 3' TERM; echo ready; while :; do sleep 0.05; done"], {
      cwd: "/",
      env,
      graceMs: 2_000,
      signal: ac.signal,
      log: (s) => void (s.includes("ready") && ac.abort()),
    });
    const p = await running;
    expect(p.aborted).toBe(true);
    expect(p.out).toContain("cleaned");
    expect(p.code).toBe(3);
  });

  test("a step that ignores SIGTERM is SIGKILLed when the grace ends", async () => {
    const t0 = Date.now();
    const p = await runProc(["sh", "-c", "trap '' TERM; while :; do sleep 0.05; done"], { cwd: "/", env, timeoutMs: 300, graceMs: 400 });
    expect(p.timedOut).toBe(true);
    expect(Date.now() - t0 >= 650).toBe(true);
  });

  test("what else in the group ignored SIGTERM is SIGKILLed at the grace's end, even after the leader has gone", async () => {
    // The leader leaves a child that ignores SIGTERM and holds none of its pipes, then waits to be stopped.
    let straggler = 0;
    const p = await runProc(["sh", "-c", "(trap '' TERM; exec sleep 30) >/dev/null 2>&1 </dev/null & echo pid=$!; trap 'exit 0' TERM; while :; do sleep 0.05; done"], {
      cwd: "/",
      env,
      timeoutMs: 500,
      graceMs: 600,
      log: (s) => void (straggler ||= Number(s.match(/pid=(\d+)/)?.[1] ?? 0)),
    });
    expect(p.timedOut).toBe(true);
    expect(straggler > 0).toBe(true);
    expect(alive(straggler)).toBe(true); // the leader is done; the straggler is still in its grace
    expect(await until(() => !alive(straggler), 3_000)).toBe(true);
  });
});
