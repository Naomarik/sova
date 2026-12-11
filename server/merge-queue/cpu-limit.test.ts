// The merge queue's heavy steps under the agents' CPU limit (server/merge-queue/cpu-limit.ts), in-process: the scope's
// argv, the gate (limit on and nothing keeping this server from it), the plain fallback when systemd refuses the scope,
// the stop of a scope cut short, the time-out rule's measure, and the counters read from a cgroup tree. Every program
// is stood in for: nothing here reaches systemd (cpu-limit.integration.test.ts runs a real scope).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, describe, test } from "node:test";
import { AgentCpu, HELD_SHARE, heldQuotaPercent, setAgentCpuForTest } from "../agent-cpu";
import type { Exec } from "../project-services/drivers";
import type { Proc } from "./copy";
import { sliceCgroupPath } from "../project-services/drivers";
import { sliceTree } from "../agent-slices";
import { CHECKS_SLICE, OTHER_SLICES, type CpuSample, runInLimit, sampleCpu, savedLimitCores, scopeArgv, scopeRefusal, scopeUnit, expandsArgs, ownServiceUnit, setChecksLimitForTest, slowedByLimit, contended, OTHERS_SHARE, OWN_CORES, THROTTLED_SHARE } from "./cpu-limit";

const root = mkdtempSync(join(tmpdir(), "cpu-limit-"));
after(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => {
  setChecksLimitForTest(null);
  setAgentCpuForTest(null);
});

/** The stand-ins for a test: Linux, and a systemd 262 that answers every systemctl (no program ever runs), over `d`. */
const systemd262: Exec = async (file) => ({ code: 0, stdout: file === "systemd-run" ? "systemd 262 (262.1)\n" : "", stderr: "" });
const limit = (d: Parameters<typeof setChecksLimitForTest>[0]) => setChecksLimitForTest({ exec: systemd262, platform: "linux", bindsTo: () => "sova-runtime.service", sweep: async () => {}, hold: async () => {}, release: async () => {}, ...d });

const proc = (o: Partial<Proc> = {}): Proc => ({ code: 0, timedOut: false, aborted: false, ms: 5, out: "", ...o });

/** A stand-in runProc recording each argv; `answer` decides each call's result. */
function recorder(answer: (argv: string[], n: number) => Proc = () => proc()) {
  const calls: string[][] = [];
  // As runProc: a time limit or an abort kills the group, telling onKill.
  const run = async (argv: string[], o: { onKill?: () => void }) => {
    calls.push(argv);
    const p = answer(argv, calls.length);
    if (p.timedOut || p.aborted) o.onKill?.();
    return p;
  };
  return { calls, run: run as never };
}

describe("the scope", () => {
  test("runs the step's argv as a transient scope of the checks' slice, the argv untouched after --", () => {
    const argv = ["pnpm", "test:int", "--", "--landing", "a b"];
    assert.deepEqual(scopeArgv(argv, "sova-check-mr_1-1.scope", { bindsTo: "sova-runtime.service" }), ["systemd-run", "--user", "--scope", "--quiet", "--collect", "--expand-environment=no", "--property=BindsTo=sova-runtime.service", "--slice=sova-checks.slice", "--unit=sova-check-mr_1-1.scope", "--", ...argv]);
    assert.deepEqual(scopeArgv(argv, "u.scope", { slice: "x.slice", expand: false }).slice(0, 7), ["systemd-run", "--user", "--scope", "--quiet", "--collect", "--slice=x.slice", "--unit=u.scope"]);
    assert.equal(CHECKS_SLICE, "sova-checks.slice", "a dash nests it in sova.slice, beside sova-agents.slice");
  });

  test("the program's argv is never expanded: told so to every systemd that would, and to one it can't read", () => {
    for (const [version, expand] of [["systemd 253 (253.1)", false], ["systemd 254", true], ["systemd 262 (262.1-1-arch)\n+PAM", true], ["", true], ["what?", true]] as const) assert.equal(expandsArgs(version), expand, version);
  });

  test("each scope is bound to the server's own unit, so it stops with the server as a plain child does", async () => {
    const at = (unit: string) => () => `0::/user.slice/user-1000.slice/user@1000.service/app.slice/${unit}\n`;
    assert.equal(ownServiceUnit(at("sova-runtime.service")), "sova-runtime.service");
    assert.equal(ownServiceUnit(at("sova.service")), "sova.service");
    assert.equal(ownServiceUnit(at("app-foot-1.scope")), null, "never another unit");
    assert.equal(ownServiceUnit(() => { throw new Error("no /proc"); }), null);
    const r = recorder();
    limit({ limitCores: async () => 2, run: r.run, sample: () => null, bindsTo: () => "sova.service" });
    await runInLimit(["make"], { cwd: root, env: {}, label: "b" });
    assert.ok(r.calls[0]?.includes("--property=BindsTo=sova.service"), JSON.stringify(r.calls[0]));
  });

  test("what an earlier server left in the checks' slice is stopped once, before this server's first step under the limit; never while it is off", async () => {
    const order: string[] = [];
    const r = recorder((argv) => (order.push(argv[0]!), proc()));
    let cores: number | null = null;
    limit({ limitCores: async () => cores, run: r.run, sample: () => null, sweep: async () => void order.push("sweep") });
    await runInLimit(["a"], { cwd: root, env: {}, label: "s" });
    cores = 2;
    await runInLimit(["b"], { cwd: root, env: {}, label: "s" });
    await runInLimit(["c"], { cwd: root, env: {}, label: "s" });
    assert.deepEqual(order, ["a", "sweep", "systemd-run", "systemd-run"]);
  });

  test("a unit name holds only what systemd allows, whatever the label", () => {
    for (const label of ["mr_abc123", "test_mq-1/../x", "", "build", "a".repeat(200), "ünïcode name"]) {
      const unit = scopeUnit(label, 7);
      assert.match(unit, /^sova-check-[A-Za-z0-9_]{1,60}-7\.scope$/, label);
    }
  });

  test("systemd's own refusals before the program starts are told apart from the program's failures", () => {
    for (const out of ["Failed to start transient scope unit: Unit sova-check-x-1.scope already exists.\n", "Failed to connect to user scope bus via local transport: No such file or directory\n", "Failed to connect to bus: No medium found\n", "Failed to create bus connection: Permission denied\n", "could not start systemd-run: spawn systemd-run ENOENT\n", "systemd-run: unrecognized option '--expand-environment=no'\n"])
      assert.equal(scopeRefusal(proc({ code: out.startsWith("could") ? 127 : 1, out })), out.trim(), out);
    // A step that ran past the moment systemd-run refuses ran the program, whatever it printed first.
    assert.equal(scopeRefusal(proc({ code: 1, ms: 30_000, out: "Failed to connect to bus: No medium found\n" })), null);
    // Not systemd-run's: a program's own complaint about an option.
    assert.equal(scopeRefusal(proc({ code: 2, out: "tsc: unrecognized option '--x'\n" })), null);
    // The program ran: its own output, even naming the same words later, a pass, a time-out or an abort.
    for (const p of [proc({ code: 1, out: "building…\nFailed to start transient scope unit: x\n" }), proc({ code: 1, out: "Failed to compile src/a.ts\n" }), proc({ code: 0, out: "Failed to start transient scope unit\n" }), proc({ code: null, timedOut: true, out: "Failed to connect to bus\n" }), proc({ code: 1, aborted: true, out: "Failed to connect to bus\n" })])
      assert.equal(scopeRefusal(p), null, p.out);
  });
});

describe("on macOS", () => {
  test("a step runs as itself, under the agents' QoS clamp exactly when the limit is on (off: its very argv); systemd is never asked", async () => {
    for (const on of [true, false]) {
      const r = recorder(() => proc({ code: 3 }));
      const asked: string[] = [];
      const mac = { cores: () => (on ? 2 : null), register: () => {}, release: () => {}, openWindow: () => ({ end: () => ({ othersNs: 0, heldMs: 0, ownNs: 0 }) }) };
      setChecksLimitForTest({ platform: "darwin", run: r.run, exec: async (file) => (asked.push(file), { code: 0, stdout: "", stderr: "" }), limitCores: async () => 2, mac: () => mac, qos: (argv) => ["clamp", ...argv] });
      const argv = ["make", "check"];
      const p = await runInLimit(argv, { cwd: root, env: { PATH: "/usr/bin" }, label: "mr_1" });
      assert.deepEqual(r.calls, [on ? ["clamp", "make", "check"] : ["make", "check"]], `on: ${on}`);
      if (!on) assert.equal(r.calls[0], argv, "off: the same argv, untouched");
      assert.equal(p.code, 3);
      assert.deepEqual(asked, []);
    }
  });

  test("with the limit on, the throttler holds the step as a landing from its start, and lets it go right after a SIGTERM and at its end", async () => {
    for (const killed of [false, true]) {
      const seen: string[] = [];
      const mac = {
        cores: () => 2,
        register: (r: { id: string; kind: string; pid: number }) => void seen.push(`register ${r.kind} ${r.pid}`),
        release: (id: string) => void seen.push(`release ${id.replace(/#\d+$/, "")}`),
        openWindow: () => ({ end: () => ({ othersNs: 0, heldMs: 0, ownNs: 0 }) }),
      };
      // As runProc: the leader starts, then (when killed) the group gets SIGTERM.
      const run = async (_argv: string[], o: { onSpawn?: (pid: number) => void; afterTerm?: () => void }) => {
        o.onSpawn?.(4242);
        seen.push("running");
        if (killed) (seen.push("SIGTERM"), o.afterTerm?.());
        return proc({ code: killed ? null : 0, timedOut: killed });
      };
      setChecksLimitForTest({ platform: "darwin", run: run as never, mac: () => mac, qos: (argv) => [...argv] });
      const p = await runInLimit(["make", "check"], { cwd: root, env: {}, label: "mr_1" });
      assert.deepEqual(seen, ["register landing 4242", "running", ...(killed ? ["SIGTERM", "release mr_1"] : []), "release mr_1"], `killed: ${killed}`);
      assert.equal(p.limit?.placed, true);
      assert.equal(p.limit?.cores, 2);
    }
  });

  test("the time-out rule's window comes from the throttler's count over the step, and the same rule reads it", async () => {
    // Over a 10 s step at a 2-core limit: the agents' CPU, how long anything was held paused, the step's own CPU.
    // The step lasts 5 s at 2 cores: the agents' held quarter fully used is 0.5 core × 5 s = 2.5e9 ns.
    const cases: [string, { othersNs: number; heldMs: number; ownNs: number }][] = [
      ["slowed: the agents use their whole three-quarter share, the limit holding, the check running", { othersNs: 7.5e9, heldMs: 4_000, ownNs: 5e9 }],
      ["slowed at exactly OTHERS_SHARE (a quarter of the limit)", { othersNs: 2.5e9, heldMs: 4_000, ownNs: 5e9 }],
      ["a hang beside a fully used share", { othersNs: 7.5e9, heldMs: 4_000, ownNs: 0 }],
      ["alone under the limit", { othersNs: 0, heldMs: 4_000, ownNs: 7.5e9 }],
      ["nothing held back", { othersNs: 7.5e9, heldMs: 0, ownNs: 5e9 }],
      ["a machine a quarter busy, just under the line: not a slow check", { othersNs: 2.4e9, heldMs: 4_000, ownNs: 5e9 }],
    ];
    for (const [what, stats] of cases) {
      let t = 0;
      const mac = { cores: () => 2, register: () => {}, release: () => {}, openWindow: () => ({ end: () => stats }) };
      setChecksLimitForTest({ platform: "darwin", run: recorder(() => proc({ code: null, timedOut: true })).run, mac: () => mac, qos: (argv) => [...argv], now: () => (t += 5_000) });
      const p = await runInLimit(["make", "check"], { cwd: root, env: {}, label: "mr_1" });
      const want = { ms: 5_000, cores: 2, othersUsec: stats.othersNs / 1000, throttledUsec: stats.heldMs * 1000, ownUsec: stats.ownNs / 1000 };
      assert.deepEqual(p.limit?.placed && p.limit.window, want, what);
      assert.equal(p.limit?.placed && p.limit.slowed, slowedByLimit(want), what);
    }
    // The first two read as slowed, the others don't: the rule is Linux's, its threshold OTHERS_SHARE's.
    assert.deepEqual(cases.map(([, st]) => slowedByLimit({ ms: 5_000, cores: 2, othersUsec: st.othersNs / 1000, throttledUsec: st.heldMs * 1000, ownUsec: st.ownNs / 1000 })), [true, true, false, false, false, false]);
    assert.ok(OTHERS_SHARE < HELD_SHARE, "the line sits inside the agents' own share: a fully used share always reads as one");
  });
});

describe("the gate", () => {
  const service = "0::/user.slice/user-1000.slice/user@1000.service/app.slice/sova-runtime.service\n";
  const systemd: Exec = async (_f, args) => (args[1] === "show" && args[2] === "--property=Version" ? { code: 0, stdout: "Version=258\n", stderr: "" } : { code: 1, stdout: "", stderr: "Failed to connect to bus" });
  let n = 0;
  const cpuWith = (o: { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; cgroup?: string; exec?: Exec; saved?: number | null }) => {
    const file = join(root, `agent-cpu-${++n}.json`);
    if (o.saved != null) writeFileSync(file, JSON.stringify({ maxCores: o.saved }));
    return new AgentCpu({ exec: o.exec ?? systemd, env: o.env ?? {}, platform: o.platform ?? "linux", cores: () => 16, ownCgroup: () => o.cgroup ?? service, file: () => file });
  };

  test("a step goes in the scope only with the limit on and nothing keeping this server from it; else as today", async () => {
    const cases: [string, AgentCpu, number | null][] = [
      ["on, the installed service", cpuWith({ saved: 2 }), 2],
      ["off", cpuWith({ saved: null }), null],
      ["macOS", cpuWith({ platform: "darwin", saved: 2 }), null],
      ["SOVA_AGENT_CPU=off (hermetic, test, merge-copy servers)", cpuWith({ env: { SOVA_AGENT_CPU: "off" }, saved: 2 }), null],
      ["detached chats", cpuWith({ env: { SOVA_CHAT_DRIVER: "detached" }, saved: 2 }), null],
      ["a test run's own chat slice", cpuWith({ env: { SOVA_CHAT_SLICE: "sova_test_1_ab.slice" }, saved: 2 }), null],
      ["the server inside sova.slice", cpuWith({ cgroup: "0::/user.slice/user-1000.slice/user@1000.service/sova.slice/sova-x.service\n", saved: 2 }), null],
      ["a dev server", cpuWith({ cgroup: "0::/user.slice/user-1000.slice/user@1000.service/app.slice/app-foot-1.scope\n", saved: 2 }), null],
      ["no user manager", cpuWith({ exec: async () => ({ code: 1, stdout: "", stderr: "Failed to connect to bus" }), saved: 2 }), null],
    ];
    for (const [what, cpu, cores] of cases) {
      setAgentCpuForTest(cpu);
      assert.equal(await savedLimitCores(), cores, what);
      const r = recorder();
      limit({ run: r.run, sample: () => null });
      const p = await runInLimit(["make", "check"], { cwd: root, env: {}, label: "mr_1" });
      if (cores === null) {
        assert.deepEqual(r.calls, [["make", "check"]], what);
        assert.equal(p.limit, undefined, what);
      } else {
        assert.deepEqual(r.calls[0]?.slice(0, 3), ["systemd-run", "--user", "--scope"], what);
        assert.ok(r.calls[0]?.includes("--slice=sova-checks.slice"), what);
        assert.deepEqual(r.calls[0]?.slice(-3), ["--", "make", "check"], what);
        assert.equal(p.limit?.placed, true, what);
      }
    }
  });

  test("each step reads the setting when it starts", async () => {
    let cores: number | null = null;
    const r = recorder();
    limit({ limitCores: async () => cores, run: r.run, sample: () => null });
    await runInLimit(["a"], { cwd: root, env: {}, label: "x" });
    cores = 3;
    await runInLimit(["b"], { cwd: root, env: {}, label: "x" });
    cores = null;
    await runInLimit(["c"], { cwd: root, env: {}, label: "x" });
    assert.deepEqual(r.calls.map((c) => c[0]), ["a", "systemd-run", "c"]);
  });
});

describe("landing first: the other agents' work held back while steps run", () => {
  /** A stand-in runProc whose steps end when the test says; records hold and release in order with the steps. */
  function held(cores: () => number | null) {
    const log: string[] = [];
    const ends = new Map<string, () => void>();
    const run = (argv: string[]) =>
      new Promise<Proc>((done) => {
        const name = argv.at(-1)!;
        log.push(`start ${name}`);
        ends.set(name, () => (log.push(`end ${name}`), done(proc())));
      });
    limit({ limitCores: async () => cores(), run: run as never, sample: () => null, hold: async (n) => void log.push(`hold ${n}`), release: async () => void log.push("release") });
    const step = (name: string) => runInLimit(["make", name], { cwd: root, env: {}, label: "h" });
    const started = (name: string) => until(() => ends.has(name));
    return { log, step, started, end: (name: string) => ends.get(name)!() };
  }
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 1000 && !ok(); i++) await new Promise((r) => setImmediate(r));
    assert.ok(ok());
  };

  test("held as a step starts, lifted as it ends", async () => {
    const h = held(() => 4);
    const a = h.step("a");
    await h.started("a");
    h.end("a");
    await a;
    assert.deepEqual(h.log, ["hold 4", "start a", "end a", "release"]);
  });

  test("overlapping steps: held at each start, lifted only when the last one ends, whichever order they end in", async () => {
    for (const order of [["a", "b"], ["b", "a"]]) {
      const h = held(() => 4);
      const a = h.step("a");
      await h.started("a");
      const b = h.step("b");
      await h.started("b");
      h.end(order[0]!);
      await (order[0] === "a" ? a : b);
      assert.equal(h.log.includes("release"), false, `still one running (${order.join(" then ")})`);
      h.end(order[1]!);
      await Promise.all([a, b]);
      assert.deepEqual(h.log, ["hold 4", "start a", "hold 4", "start b", `end ${order[0]}`, `end ${order[1]}`, "release"], order.join(" then "));
    }
  });

  test("with the limit off, nothing is held or lifted", async () => {
    const h = held(() => null);
    const a = h.step("a");
    await h.started("a");
    h.end("a");
    await a;
    assert.deepEqual(h.log, ["start a", "end a"]);
  });

  test("a step whose scope systemd refused, run plainly, still lifts the hold at its end", async () => {
    const log: string[] = [];
    const r = recorder((argv) => (argv[0] === "systemd-run" ? proc({ code: 1, out: "Failed to connect to bus: No medium found\n" }) : proc()));
    limit({ limitCores: async () => 2, run: r.run, sample: () => null, hold: async (n) => void log.push(`hold ${n}`), release: async () => void log.push("release") });
    await runInLimit(["make"], { cwd: root, env: {}, label: "x" });
    assert.deepEqual(log, ["hold 2", "release"]);
  });
});

describe("a scope systemd refuses", () => {
  test("runs the step plainly instead, saying so in the step's log and the server's; never a failure of its own", async () => {
    const r = recorder((argv) => (argv[0] === "systemd-run" ? proc({ code: 1, out: "Failed to start transient scope unit: Unit sova-check-mr_9-1.scope already exists.\n" }) : proc({ code: 0, out: "ok\n" })));
    const lines: string[] = [];
    const logged: string[] = [];
    const was = console.log;
    console.log = (s: string) => void logged.push(s);
    try {
      limit({ limitCores: async () => 2, run: r.run, sample: () => null });
      const p = await runInLimit(["pnpm", "build"], { cwd: root, env: {}, label: "mr_9", log: (s) => lines.push(s) });
      assert.deepEqual(r.calls.at(-1), ["pnpm", "build"]);
      assert.deepEqual([p.code, p.out], [0, "ok\n"], "the plain run's result, not systemd-run's");
      assert.deepEqual(p.limit, { placed: false, cores: 2, why: "Failed to start transient scope unit: Unit sova-check-mr_9-1.scope already exists." });
    } finally {
      console.log = was;
    }
    assert.ok(lines.includes("[ran outside the agents' CPU limit: Failed to start transient scope unit: Unit sova-check-mr_9-1.scope already exists.]\n"), lines.join(""));
    assert.ok(logged.some((l) => l.includes("ran outside the agents' CPU limit: Failed to start transient scope unit")), logged.join("\n"));
  });

  test("a program that fails on its own is never run twice", async () => {
    const r = recorder(() => proc({ code: 1, out: "Failed to compile\n" }));
    limit({ limitCores: async () => 2, run: r.run, sample: () => null });
    const p = await runInLimit(["tsc"], { cwd: root, env: {}, label: "x" });
    assert.equal(r.calls.length, 1);
    assert.deepEqual([p.code, p.limit?.placed], [1, true]);
  });
});

test("a scope is stopped as its time limit or an abort kills the step, so nothing it started stays; a finished one is left to systemd", async () => {
  for (const [what, end, stops] of [["timed out", { code: null, timedOut: true }, true], ["aborted", { code: null, aborted: true }, true], ["passed", { code: 0 }, false], ["failed", { code: 2 }, false]] as const) {
    const stopped: string[][] = [];
    const exec: Exec = async (file, args) => (file === "systemctl" && stopped.push([file, ...args]), systemd262(file, args, {}));
    limit({ limitCores: async () => 2, run: recorder(() => proc(end)).run, exec, sample: () => null });
    const p = await runInLimit(["sleep", "600"], { cwd: root, env: {}, label: "mr_2" });
    await new Promise((r) => setImmediate(r));
    const unit = p.limit?.placed ? p.limit.unit : "";
    assert.deepEqual(stopped, stops ? [["systemctl", "--user", "stop", unit]] : [], what);
  }
});

describe("the time-out rule's measure", () => {
  test("slowed only when the other work used a real share of the limit, the limit held the agents back AND the check wanted the CPU", () => {
    const ms = 60_000;
    const cores = 2;
    const wall = ms * 1000;
    const ofLimit = (share: number) => share * cores * wall;
    for (const others of [0, OTHERS_SHARE - 0.01, OTHERS_SHARE, 1])
      for (const held of [0, THROTTLED_SHARE - 0.01, THROTTLED_SHARE, 1])
        for (const own of [0, OWN_CORES - 0.01, OWN_CORES, 1]) {
          const expect = others >= OTHERS_SHARE && held >= THROTTLED_SHARE && own >= OWN_CORES;
          assert.equal(slowedByLimit({ ms, cores, othersUsec: ofLimit(others), throttledUsec: held * wall, ownUsec: own * wall }), expect, `others ${others}, held ${held}, own ${own} cores`);
        }
    // A check alone under the limit throttles it by its own demand; a hanging one under busy chats uses no CPU: neither is excused.
    assert.equal(slowedByLimit({ ms, cores, othersUsec: 0, throttledUsec: wall, ownUsec: ofLimit(1) }), false);
    assert.equal(slowedByLimit({ ms, cores, othersUsec: ofLimit(1), throttledUsec: wall, ownUsec: 0 }), false);
    // Real readings (checker's stand-in: a 1-core limit, busy loops beside it), as cores averaged over the window: a
    // check starved by more and more other work still runs, and stays excused; a sleeping one never is.
    const real = (own: number, others: number, throttled: number) => slowedByLimit({ ms, cores: 1, ownUsec: own * wall, othersUsec: others * wall, throttledUsec: throttled * wall });
    assert.equal(real(0.5, 0.5, 0.99), true, "1 busy thread beside 1 busy agent");
    // Measured ~0.25 (just under: the old floor, a quarter of the limit, blamed it); 0.2 keeps the case.
    assert.equal(real(0.2, 0.75, 3.0), true, "1 busy thread starved by 3 busy agents");
    assert.equal(real(0.56, 0.44, 5.99), true, "4 busy threads beside 3 busy agents");
    assert.equal(real(0, 1.0, 2.0), false, "sleeping beside 3 busy agents");
    assert.equal(real(0.99, 0, 0), false, "1 busy thread alone");
    // Held back while the step runs, the other work keeps three quarters of the limit: using all of it is a real share,
    // for every limit (the threshold sits well under the hold's cap, never at its rounding).
    for (let n = 1; n <= 64; n++) {
      const heldCores = heldQuotaPercent(n) / 100;
      assert.equal(slowedByLimit({ ms, cores: n, othersUsec: heldCores * wall, throttledUsec: wall, ownUsec: wall }), true, `${n} cores`);
      // A hang beside the same fully used held quarter is never excused.
      assert.equal(slowedByLimit({ ms, cores: n, othersUsec: heldCores * wall, throttledUsec: wall, ownUsec: 0 }), false, `${n} cores, hanging`);
      // Just under the line is never excused, however idle the step.
      assert.equal(slowedByLimit({ ms, cores: n, othersUsec: OTHERS_SHARE * n * wall - 1, throttledUsec: wall, ownUsec: wall }), false, `${n} cores, under the line`);
    }
    // Nothing measured is never excused.
    assert.equal(slowedByLimit({ ms: 0, cores, othersUsec: 1e12, throttledUsec: 1e12, ownUsec: 1e12 }), false);
    // contended is the same rule without the step's own demand.
    for (const others of [0, OTHERS_SHARE, 1])
      for (const held of [0, THROTTLED_SHARE, 1]) assert.equal(contended({ ms, cores, othersUsec: ofLimit(others), throttledUsec: held * wall, ownUsec: 0 }), others >= OTHERS_SHARE && held >= THROTTLED_SHARE, `others ${others}, held ${held}`);
  });

  test("a placed step measures its own window: the counters' growth over it, and its own scope's use read while it runs", async () => {
    const samples: CpuSample[] = [{ othersUsec: 1_000, throttledUsec: 50, ownUsec: null }, { othersUsec: 1_000 + 2_000_000, throttledUsec: 50 + 400_000, ownUsec: 1_500_000 }, { othersUsec: 1_000 + 2_000_000, throttledUsec: 50 + 400_000, ownUsec: null }];
    const asked: string[] = [];
    let t = 0;
    limit({ limitCores: async () => 2, run: recorder(() => proc({ code: null, timedOut: true })).run, sample: (unit) => (asked.push(unit), samples.shift() ?? null), now: () => (t += 2_000) });
    const p = await runInLimit(["x"], { cwd: root, env: {}, label: "w" });
    assert.ok(p.limit?.placed);
    // Read at the start, at the kill (the scope's last reading) and at the end, once it is gone.
    assert.deepEqual(asked, [p.limit.unit, p.limit.unit, p.limit.unit]);
    assert.deepEqual(p.limit.window, { ms: 2_000, cores: 2, othersUsec: 2_000_000, throttledUsec: 400_000, ownUsec: 1_500_000 });
    assert.equal(p.limit.slowed, true);
  });

  test("the counters come from the ceiling, the other work's slices and the step's own scope, nested the systemd way", () => {
    const manager = join(root, "user@1000.service");
    const stat = (rel: string, body: string) => {
      mkdirSync(join(manager, rel), { recursive: true });
      writeFileSync(join(manager, rel, "cpu.stat"), body);
    };
    // This server's tree as it runs here (a test run names its own chat slice, server/agent-slices.ts).
    const tree = sliceTree();
    const path = (slice: string) => sliceCgroupPath(slice);
    assert.equal(sampleCpu(manager), null, "no ceiling slice: nothing to read");
    stat(path(tree.ceiling), "usage_usec 999\nnr_throttled 3\nthrottled_usec 1234\n");
    stat(path(tree.chats), "usage_usec 100\n");
    stat(path(tree.services), "usage_usec 20\n");
    // A unit of an earlier server, still in a legacy leaf, is the other work too.
    stat("sova.slice/sova-chats.slice", "usage_usec 7\n");
    // The checks' own slice is never the other work.
    stat(path(tree.checks), "usage_usec 5000\n");
    stat(`${path(tree.checks)}/sova-check-mr_1-1.scope`, "usage_usec 4000\n");
    assert.deepEqual(OTHER_SLICES, [tree.chats, tree.jobs, tree.services, ...tree.legacy]);
    assert.deepEqual(sampleCpu(manager), { othersUsec: 127, throttledUsec: 1234, ownUsec: null });
    assert.deepEqual(sampleCpu(manager, "sova-check-mr_1-1.scope"), { othersUsec: 127, throttledUsec: 1234, ownUsec: 4000 });
    assert.equal(sampleCpu(manager, "sova-check-gone-2.scope")?.ownUsec, null);
    assert.equal(sampleCpu(null), null);
  });
});
