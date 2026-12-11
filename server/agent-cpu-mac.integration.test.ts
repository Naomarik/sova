// Run: pnpm test:int server/agent-cpu-mac.integration.test.ts
// The agents' CPU limit on macOS on real processes, every one of them started by this file (busy `yes` and shell loops)
// and tagged with ids of its own: libSystem's process table read through bun:ffi (server/agent-cpu-mac/libproc.ts),
// and the throttler (throttler.ts) holding a unit to its cores with real SIGSTOP/SIGCONT, a bash command's orphans
// held through pi's tag, a paused step that a kill path ends, and a paused process an abandoned throttler left behind
// continued from its file. macOS on Bun only. Times are generous: the machine may be busy.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, describe, test } from "node:test";
import { HELD_SHARE } from "./agent-cpu";
import { fileStore, MacCpu } from "./agent-cpu-mac";
import { loadLibproc } from "./agent-cpu-mac/libproc";
import { forgetSession, readSessions, sessionLine } from "./agent-cpu-mac/sessions";
import { resumeRecorded, Throttler, type ProcReader } from "./agent-cpu-mac/throttler";
import { runInLimit, setChecksLimitForTest } from "./merge-queue/cpu-limit";

const reader = loadLibproc();
const ready = process.platform === "darwin" && !!reader;
const root = mkdtempSync(join(tmpdir(), "mac-cpu-int-"));
const started: ChildProcess[] = [];
const ours = new Set<number>();
const killAll = () => {
  for (const pid of ours)
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      /* gone */
    }
};
after(() => {
  killAll();
  rmSync(root, { recursive: true, force: true });
});
afterEach(() => setChecksLimitForTest(null));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const env = (extra: Record<string, string> = {}) => ({ PATH: "/usr/bin:/bin", ...extra });
/** A detached program of this file's (its own session), remembered for the cleanup. */
function start(argv: string[], extra: Record<string, string> = {}): number {
  const c = spawn(argv[0]!, argv.slice(1), { detached: true, stdio: "ignore", env: env(extra) });
  started.push(c);
  ours.add(c.pid!);
  c.on("exit", () => ours.delete(c.pid!));
  return c.pid!;
}
/** Every live process of a session (this file's own sessions only), remembered for the cleanup. */
function session(r: ProcReader, sid: number): number[] {
  const out = r.pids().filter((p) => r.info(p)?.sid === sid);
  for (const p of out) ours.add(p);
  return out;
}
const cpu = (r: ProcReader, pids: number[]) => pids.reduce((s, p) => s + (r.cpuNs(p) ?? 0), 0);

describe("the macOS process table", { skip: !ready && "macOS on Bun only" }, () => {
  test("a child's parent, session, owner, start, CPU and its environment's tags", async () => {
    const r = reader!;
    const tag = `t-${process.pid}-env`;
    // A program of the user's (macOS hides the environment of its own: sh, yes, git…).
    const pid = start([process.execPath, "-e", "let i = 0; while (i < 3e7) i++; await Bun.sleep(30000)"], { SOVA_CHAT_ID: tag, PI_SESSION_ID: "p-1" });
    await sleep(300);
    const i = r.info(pid)!;
    assert.deepEqual([i.pid, i.ppid, i.sid, i.pgid, i.uid, i.zombie, i.traced, i.stopped], [pid, process.pid, pid, pid, process.getuid!(), false, false, false]);
    assert.ok(Math.abs(i.start - Date.now()) < 5_000, `${i.start}`);
    assert.ok(r.cpuNs(pid)! > 1e6, `${r.cpuNs(pid)}`);
    assert.deepEqual(r.env(pid, ["SOVA_CHAT_ID", "PI_SESSION_ID", "NOPE"]), { SOVA_CHAT_ID: tag, PI_SESSION_ID: "p-1" });
    assert.ok(r.pids().includes(pid));
    r.kill(pid, "SIGSTOP");
    await sleep(50);
    assert.equal(r.info(pid)!.stopped, true);
    r.kill(pid, "SIGCONT");
    process.kill(pid, "SIGKILL");
  });
});

describe("the throttler on real processes", { skip: !ready && "macOS on Bun only" }, () => {
  test("a unit asking for 4 cores is held to 1; a bash command's orphans are held through the session it noted", async () => {
    const r = reader!;
    const m = new MacCpu({ store: fileStore(() => join(root, "paused-1.json")) });
    const tag = `t-${process.pid}-chat`;
    // A chat: its leader, and its bash command (a session of its own that notes it, as a chat's command prefix does)
    // that leaves two busy processes behind and exits: `( yes & yes & ); exit`.
    const chat = start(["sleep", "60"], { SOVA_CHAT_ID: tag });
    const notes = join(root, "notes-1");
    mkdirSync(notes, { recursive: true });
    const unit = start(["sh", "-c", "yes >/dev/null & yes >/dev/null & yes >/dev/null & yes >/dev/null & wait"]);
    try {
      assert.ok(m.set(1));
      m.register({ id: "unit", kind: "agent", pid: unit, startedAt: Date.now() });
      m.register({ id: "chat", kind: "agent", pid: chat, startedAt: Date.now(), tags: [tag], sessions: () => readSessions(notes), forget: (pid) => forgetSession(notes, pid) });
      await sleep(600);
      const busy = session(r, unit);
      assert.equal(busy.length, 5, JSON.stringify(busy));
      const c0 = cpu(r, busy);
      const t0 = Date.now();
      await sleep(3_000);
      const used = (cpu(r, busy) - c0) / ((Date.now() - t0) * 1e6);
      assert.ok(used > 0.6 && used < 1.35, `the unit used ${used.toFixed(2)} cores`);

      m.release("unit");
      for (const p of busy) process.kill(p, "SIGKILL");
      const cmd = start(["/bin/zsh", "-c", `${sessionLine(notes)}\n( yes >/dev/null & yes >/dev/null & ) ; exit`], { PI_SESSION_ID: tag });
      await sleep(600);
      const orphans = session(r, cmd);
      assert.equal(orphans.length, 2, JSON.stringify(orphans));
      assert.ok(orphans.every((p) => r.info(p)!.ppid === 1), "adopted by launchd");
      const o0 = cpu(r, orphans);
      const t1 = Date.now();
      await sleep(3_000);
      const usedO = (cpu(r, orphans) - o0) / ((Date.now() - t1) * 1e6);
      assert.ok(usedO > 0.6 && usedO < 1.35, `the orphans used ${usedO.toFixed(2)} cores`);
      // Once nothing of the session is left, its note goes.
      for (const p of orphans) process.kill(p, "SIGKILL");
      await sleep(600);
      assert.deepEqual(readSessions(notes), []);
    } finally {
      m.set(null);
      killAll();
    }
  });

  test("landing first: at 2 cores a step gets what it uses, the agents at most three quarters and a quarter while it is held back", async () => {
    const r = reader!;
    // [the landing's busy processes, what it should get, what the agents should get]: a one-core step fits in what the
    // limit leaves and the agents keep the rest (1); a two-core one wants more than the three quarters it is left, is
    // held back, and the agents keep their quarter (0.5). Checks first, as Linux's weights make them.
    for (const [n, want, wantA] of [[1, 1, 1], [2, 1.5, 0.5]] as const) {
      const m = new MacCpu({ store: fileStore(() => join(root, `paused-4-${n}.json`)) });
      const agents = start(["sh", "-c", "yes >/dev/null & yes >/dev/null & yes >/dev/null & yes >/dev/null & wait"]);
      const landing = start(["sh", "-c", `${"yes >/dev/null & ".repeat(n)}wait`]);
      try {
        assert.ok(m.set(2, HELD_SHARE));
        m.register({ id: "agents", kind: "agent", pid: agents, startedAt: Date.now() });
        m.register({ id: "check", kind: "landing", pid: landing, startedAt: Date.now() });
        await sleep(600);
        const a = session(r, agents);
        const l = session(r, landing);
        const a0 = cpu(r, a);
        const l0 = cpu(r, l);
        const t0 = Date.now();
        await sleep(4_000);
        const ms = Date.now() - t0;
        const usedL = (cpu(r, l) - l0) / (ms * 1e6);
        const usedA = (cpu(r, a) - a0) / (ms * 1e6);
        assert.ok(Math.abs(usedL - want) <= 0.2, `${n}: the landing used ${usedL.toFixed(2)} cores`);
        assert.ok(Math.abs(usedA - wantA) <= 0.2, `${n}: the agents used ${usedA.toFixed(2)} cores, not ${wantA}`);
        if (n === 1) assert.ok(!m.throttler()!.snapshot().paused.some((p) => l.includes(p)), "a step within the limit's three quarters is never paused");
      } finally {
        m.set(null);
        killAll();
      }
    }
  });

  test("a step paused when its abort comes still ends at once, on its own SIGTERM handler", async () => {
    const m = new MacCpu({ store: fileStore(() => join(root, "paused-2.json")) });
    try {
      assert.ok(m.set(1));
      setChecksLimitForTest({ mac: () => m });
      const ac = new AbortController();
      let leader = 0;
      const watch = (async () => {
        // Abort only once the throttler holds the step paused.
        for (let i = 0; i < 400; i++) {
          await sleep(10);
          if (leader && m.throttler()!.snapshot().paused.includes(leader)) return ac.abort();
        }
      })();
      const t0 = Date.now();
      const p = await runInLimit(["sh", "-c", 'trap "exit 9" TERM; yes >/dev/null & yes >/dev/null & yes >/dev/null & while :; do :; done'], {
        cwd: root,
        env: env(),
        signal: ac.signal,
        graceMs: 20_000,
        label: "int",
        onSpawn: (pid) => void (ours.add(pid), (leader = pid)),
      });
      await watch;
      assert.equal(ac.signal.aborted, true, "never seen paused");
      assert.equal(p.aborted, true);
      assert.equal(p.code, 9, "its SIGTERM handler ran: it was continued");
      assert.ok(Date.now() - t0 < 10_000, `${Date.now() - t0} ms`);
    } finally {
      m.set(null);
      killAll();
    }
  });

  test("what an abandoned throttler left paused (a server killed with SIGKILL) is continued from its file", async () => {
    const r = reader!;
    const store = fileStore(() => join(root, "paused-3.json"));
    const t = new Throttler({ reader: r, now: Date.now, paused: store, selfPid: process.pid, uid: process.getuid!() });
    // A leader whose child forks a grandchild, and exits: the grandchild is adopted by launchd.
    const lead = start(["sh", "-c", "(sh -c 'while :; do :; done' &) ; while :; do :; done"]);
    t.setCores(1);
    t.register({ id: "u", kind: "agent", pid: lead, startedAt: Date.now() });
    let paused: number[] = [];
    for (let i = 0; i < 200 && paused.length < 2; i++) {
      await sleep(25);
      t.tick();
      paused = t.snapshot().paused;
    }
    // Abandoned with its processes paused: no more ticks, nothing continued.
    const all = session(r, lead);
    assert.ok(paused.length >= 2 && all.some((p) => r.info(p)!.ppid === 1), JSON.stringify({ paused, all }));
    await sleep(100);
    assert.ok(paused.every((p) => r.info(p)?.stopped), "still stopped");
    const resumed = resumeRecorded(r, store);
    assert.ok(paused.every((p) => resumed.includes(p)), JSON.stringify({ paused, resumed }));
    await sleep(50);
    assert.ok(all.every((p) => !r.info(p)?.stopped), "running again");
    assert.deepEqual(store.read(), []);
    killAll();
  });
});
