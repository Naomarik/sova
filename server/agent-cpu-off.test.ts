// Off means nothing of the agents' CPU limit runs (al_3, §app.load-priority/ceiling): with the saved setting off, a
// server's start and stop, a merge queue step and a chat's commands do exactly what they did before the limit existed,
// on Linux and on macOS. Every program is stood in for and spied on (systemctl, launchctl, the process table, the
// throttler's timer, signals, the paused set's file): nothing here reaches systemd, launchd or a real process. Also
// the switch-off order (release first, then the file says off) with a failure between, and the start after a crash.
// DetachedDriver and the leftovers' kill run real processes: agent-cpu-off.integration.test.ts.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, describe, test } from "node:test";
import { withPriorityPrefix } from "../pi-config/extensions/subagents/priority.ts";
import { AgentCpu, AGENTS_SLICE, CEILING_SLICE, CHECKS_SLICE, LEGACY_SLICES, setAgentCpuForTest } from "./agent-cpu";
import { MacCpu } from "./agent-cpu-mac";
import { chatSessionLine } from "./agent-cpu-mac/sessions";
import { TICK_MS, type PausedEntry, type PausedStore, type ProcInfo, type ProcReader } from "./agent-cpu-mac/throttler";
import type { Proc } from "./merge-queue/copy";
import { runInLimit, setChecksLimitForTest } from "./merge-queue/cpu-limit";
import { hostedCommandPrefix } from "./process-priority";
import type { Exec } from "./project-services/drivers";

const root = mkdtempSync(join(tmpdir(), "agent-cpu-off-"));
after(() => {
  chmodSync(root, 0o700);
  rmSync(root, { recursive: true, force: true });
});
afterEach(() => {
  setChecksLimitForTest(null);
  setAgentCpuForTest(null);
});
let n = 0;

/** Where a hold can sit: the agents' parent (this server's), the ceiling (a transition hold, or what a server before
    this one left on a legacy leaf), and those legacy leaves. */
const HOLD_PLACES: readonly string[] = [AGENTS_SLICE, ...LEGACY_SLICES];

const SERVER = 7034;
const LABEL = "io.github.naomarik.sova";
const LINUX_CGROUP = "0::/user.slice/user-1000.slice/user@1000.service/app.slice/sova-runtime.service\n";

/** systemctl and launchctl, stood in for and recorded: the installed service, a user manager that answers, slices
    holding what `slices` says (CPUWeight, quota as systemd shows it). `failSet`: refuse set-property on these slices. */
function programs(o: { slices?: Record<string, { weight?: string; quota?: string }>; failSet?: string[] } = {}) {
  const calls: string[][] = [];
  const slices = new Map<string, { weight: string; quota: string }>();
  const of = (name: string) => {
    if (!slices.has(name)) slices.set(name, { weight: o.slices?.[name]?.weight ?? "[not set]", quota: o.slices?.[name]?.quota ?? "infinity" });
    return slices.get(name)!;
  };
  const exec: Exec = async (file, args) => {
    calls.push([file, ...args]);
    if (file === "launchctl") return { code: 0, stdout: `gui/501/${LABEL} = {\n\tpid = ${SERVER}\n}\n`, stderr: "" };
    const [, verb, ...rest] = args;
    if (verb === "show" && rest[0] === "--property=Version") return { code: 0, stdout: "Version=258\n", stderr: "" };
    if (verb === "show") return { code: 0, stdout: `CPUWeight=${of(rest[0]!).weight}\nCPUQuotaPerSecUSec=${of(rest[0]!).quota}\n`, stderr: "" };
    if (verb === "set-property") {
      if (o.failSet?.includes(rest[1]!)) return { code: 1, stdout: "", stderr: "Access denied" };
      const s = of(rest[1]!);
      for (const a of rest.slice(2)) {
        const [k, v] = a.split("=") as [string, string];
        if (k === "CPUWeight") s.weight = v;
        if (k === "CPUQuota") s.quota = v === "" ? "infinity" : `${Number(v.replace("%", "")) / 100}s`;
      }
      return { code: 0, stdout: "", stderr: "" };
    }
    return { code: 1, stdout: "", stderr: `unexpected ${file} ${args.join(" ")}` };
  };
  return { exec, calls, slices: (name: string) => of(name) };
}

/** A process table on a clock (processes burn CPU while not stopped; signals only flip a flag), recording every read
    and signal, and a paused set's file in memory recording its writes. */
class Table implements ProcReader {
  readonly procs = new Map<number, { info: ProcInfo; own: number; demand: number }>();
  readonly sent: [number, string][] = [];
  reads = 0;
  now = 1_000_000;
  spawn(pid: number, ppid: number, demand = 0): void {
    const parent = this.procs.get(ppid);
    this.procs.set(pid, { info: { pid, ppid, sid: parent?.info.sid ?? pid, pgid: parent?.info.pgid ?? pid, uid: process.getuid?.() ?? 0, stopped: false, zombie: false, traced: false, start: this.now }, own: 0, demand });
  }
  advance(ms: number): void {
    this.now += ms;
    for (const p of this.procs.values()) if (!p.info.stopped) p.own += p.demand * ms * 1e6;
  }
  pids() {
    this.reads++;
    return [...this.procs.keys()];
  }
  info(pid: number) {
    this.reads++;
    const p = this.procs.get(pid);
    return p ? { ...p.info } : null;
  }
  cpuNs(pid: number) {
    this.reads++;
    return this.procs.get(pid)?.own ?? null;
  }
  env() {
    this.reads++;
    return {};
  }
  kill(pid: number, sig: "SIGSTOP" | "SIGCONT") {
    const p = this.procs.get(pid);
    if (!p) throw new Error("ESRCH");
    p.info.stopped = sig === "SIGSTOP";
    this.sent.push([pid, sig]);
  }
}
class Mem implements PausedStore {
  entries: PausedEntry[] = [];
  reads = 0;
  writes = 0;
  read() {
    this.reads++;
    return [...this.entries];
  }
  write(e: PausedEntry[]) {
    this.writes++;
    this.entries = [...e];
  }
}

/** A real MacCpu on stand-ins, every touch of the machine counted: loading the process table, the timer, the file. */
function macOn(t = new Table(), store = new Mem()) {
  let loads = 0;
  let timers = 0;
  let tick: (() => void) | null = null;
  const m = new MacCpu({ reader: () => (loads++, t), store, now: () => t.now, every: (_ms, fn) => (timers++, (tick = fn), () => (tick = null)) });
  const touched = () => ({ loads, timers, reads: t.reads, sent: t.sent.length, writes: store.writes });
  return { m, t, store, touched, tick: () => tick?.(), ticking: () => tick !== null };
}

function cpuFile(saved: number | null): string {
  const file = join(root, `agent-cpu-${++n}.json`);
  if (saved !== null) writeFileSync(file, JSON.stringify({ maxCores: saved }));
  return file;
}
const linuxCpu = (p: ReturnType<typeof programs>, file: string, mac?: MacCpu) =>
  new AgentCpu({ exec: p.exec, env: {}, platform: "linux", cores: () => 16, ownCgroup: () => LINUX_CGROUP, file: () => file, legacyBusy: () => false, mac: () => mac ?? assert.fail("never the Mac throttler on Linux") });
const darwinCpu = (p: ReturnType<typeof programs>, file: string, mac: MacCpu) =>
  new AgentCpu({ exec: p.exec, env: { XPC_SERVICE_NAME: LABEL }, platform: "darwin", cores: () => 10, ownCgroup: () => assert.fail("no cgroup on macOS"), file: () => file, pid: SERVER, ppid: () => 1, mac: () => mac });

/** What master's server asked systemd at start (before this branch): whether a user manager answers, then sova.slice's
    weight and ceiling. Nothing else of systemd may be asked with the limit off. */
const masterCalls = (calls: string[][]) => calls.filter((c) => c[0] === "systemctl" && (c[3] === "--property=Version" || (c[2] === "show" && c[3] === CEILING_SLICE) || (c[2] === "set-property" && c[4] === CEILING_SLICE)));

/** A stand-in runProc that records the very argv arrays it is handed. */
function runner() {
  const argvs: string[][] = [];
  const run = async (argv: string[]): Promise<Proc> => (argvs.push(argv), { code: 0, timedOut: false, aborted: false, ms: 1, out: "" });
  return { argvs, run: run as never };
}

describe("off: none of the limit's machinery runs", () => {
  test("a server's start: on Linux only what master asked (sova.slice's weight); on macOS nothing at all, the availability probe included", async () => {
    const p = programs();
    const mac = macOn();
    await linuxCpu(p, cpuFile(null), mac.m).applyAtStart();
    assert.deepEqual(masterCalls(p.calls), p.calls, "only master's calls");
    assert.ok(!p.calls.some((c) => c.includes(CHECKS_SLICE) || HOLD_PLACES.some((h) => c.includes(h))), JSON.stringify(p.calls));
    const q = programs();
    await darwinCpu(q, cpuFile(null), mac.m).applyAtStart();
    assert.deepEqual(q.calls, [], "no launchctl");
    // What a server before this one left paused: with nothing recorded, the process table is never opened.
    assert.deepEqual(mac.m.resumeLeftover(), []);
    assert.deepEqual(mac.touched(), { loads: 0, timers: 0, reads: 0, sent: 0, writes: 0 });
  });

  test("the setting as the server knows it is read from the file once, then kept by every change Sova makes and by a file put back", async () => {
    const file = cpuFile(null);
    const p = programs({ slices: { [CEILING_SLICE]: { weight: "20" } } });
    const cpu = linuxCpu(p, file);
    assert.equal(cpu.savedKnown(), null);
    // Written behind Sova's back: not read again until Sova reads it (matchFile, a refused card putting it back).
    writeFileSync(file, JSON.stringify({ maxCores: 3 }));
    assert.equal(cpu.savedKnown(), null);
    await cpu.matchFile();
    assert.equal(cpu.savedKnown(), 3);
    await cpu.set(5);
    assert.equal(cpu.savedKnown(), 5);
    await cpu.set(null);
    assert.equal(cpu.savedKnown(), null);
  });

  test("a server's stop: no hold to lift, nothing to continue, nothing asked", async () => {
    const p = programs();
    await linuxCpu(p, cpuFile(null)).releaseAgents();
    assert.deepEqual(p.calls, [], "not even whether a user manager answers");
    const mac = macOn();
    assert.equal(mac.m.letGo(), 0);
    assert.deepEqual(mac.touched(), { loads: 0, timers: 0, reads: 0, sent: 0, writes: 0 });
    assert.equal(mac.m.cores(), null);
  });

  test("Settings reading the setting is the one place macOS asks whether the limit can apply, once; it starts nothing", async () => {
    const p = programs();
    const mac = macOn();
    const cpu = darwinCpu(p, cpuFile(null), mac.m);
    for (let i = 0; i < 3; i++) assert.deepEqual(await cpu.state(), { available: true, why: null, cores: 10, maxCores: null, inForce: null, hold: null });
    assert.deepEqual(p.calls.map((c) => c[0]), ["launchctl"], "asked once");
    assert.deepEqual(mac.touched(), { loads: 1, timers: 0, reads: 0, sent: 0, writes: 0 });
  });

  test("a merge queue step runs as it always did: its very argv, and no sweep, probe, hold, scope or measure (Linux and macOS)", async () => {
    for (const platform of ["linux", "darwin"] as const) {
      const p = programs();
      const mac = macOn();
      setAgentCpuForTest(platform === "linux" ? linuxCpu(p, cpuFile(null), mac.m) : darwinCpu(p, cpuFile(null), mac.m));
      const r = runner();
      const told: string[] = [];
      setChecksLimitForTest({ platform, run: r.run, exec: p.exec, mac: () => mac.m, sample: () => (told.push("sample"), null), hold: async () => void told.push("hold"), release: async () => void told.push("release"), qos: () => assert.fail("no QoS clamp"), bindsTo: () => (told.push("bindsTo"), null) });
      const argv = ["pnpm", "test"];
      await runInLimit(argv, { cwd: root, env: { PATH: "/usr/bin" }, label: "mr_1" });
      assert.equal(r.argvs.length, 1, platform);
      assert.equal(r.argvs[0], argv, `${platform}: the same argv`);
      assert.deepEqual([p.calls, told], [[], []], platform);
      assert.deepEqual(mac.touched(), { loads: 0, timers: 0, reads: 0, sent: 0, writes: 0 }, platform);
    }
  });

  test("a chat launched with the limit off: its commands' prefix is exactly what it was without the limit", () => {
    for (const prefix of [undefined, "", "set -e", "export A=1\nset -u"]) {
      const session = chatSessionLine({ platform: "darwin", chatId: "c1", env: { SOVA_CHAT_ID: "c1" } });
      assert.equal(hostedCommandPrefix(prefix, session), withPriorityPrefix(prefix), JSON.stringify(prefix));
    }
  });
});

describe("on with agents running, then off", () => {
  test("macOS: the chats a driver lists are held; off continues them all, removes the paused set's file, and drops the throttler, its timer and its exit hook; then nothing of it runs", async () => {
    const mac = macOn();
    const { m, t, store } = mac;
    // A chat a driver records (the provider map), with three busy processes, over a 1-core limit.
    t.spawn(2000, process.pid);
    for (const k of [2001, 2002, 2003]) t.spawn(k, 2000, 2);
    m.addProvider({ key: "detached:chats", units: () => [{ id: "chat-a", kind: "agent", pid: 2000, startedAt: t.now }] });
    const p = programs();
    const file = cpuFile(null);
    const cpu = darwinCpu(p, file, m);
    const exits = process.listenerCount("exit");
    await cpu.set(1);
    assert.equal(process.listenerCount("exit"), exits + 1, "an exit hook while it holds");
    for (let i = 0; i < 60 && !t.sent.some(([, s]) => s === "SIGSTOP"); i++) (t.advance(TICK_MS), mac.tick());
    assert.ok(t.sent.some(([, s]) => s === "SIGSTOP"), "held: something paused");
    assert.ok(store.entries.length, "the paused set on file");
    // Off: at the moment the throttler lets go, the file still says on (release first).
    const off = await cpu.set(null);
    assert.equal(off.maxCores, null);
    assert.equal(existsSync(file), false);
    assert.ok([...t.procs.values()].every((x) => !x.info.stopped), "all continued");
    assert.deepEqual(store.entries, [], "the paused set's file gone");
    assert.equal(m.throttler(), null, "the throttler dropped");
    assert.equal(mac.ticking(), false, "its timer stopped");
    assert.equal(process.listenerCount("exit"), exits, "its exit hook removed");
    // Then off, again: nothing of it runs.
    const before = mac.touched();
    m.afterTerm([2001]);
    m.register({ id: "x", kind: "agent", pid: 2001 });
    m.release("x");
    assert.equal(m.letGo(), 0);
    await cpu.applyAtStart();
    await cpu.releaseAgents();
    setChecksLimitForTest({ platform: "darwin", run: runner().run, mac: () => m, qos: () => assert.fail("no QoS clamp") });
    await runInLimit(["make"], { cwd: root, env: {}, label: "mr_2" });
    assert.deepEqual(mac.touched(), before);
    assert.deepEqual(p.calls.filter((c) => c[0] !== "launchctl"), []);
  });

  test("Linux: a hold placed by a step is lifted before the file says off; then nothing beyond master's start is asked", async () => {
    const p = programs({ slices: { [CEILING_SLICE]: { weight: "20", quota: "4s" } } });
    const file = cpuFile(4);
    const cpu = linuxCpu(p, file);
    await cpu.holdAgents(4);
    assert.notEqual(p.slices(AGENTS_SLICE).quota, "infinity", "the agents' parent held");
    // A hold on a legacy leaf (a server before the parent) is cleared too; the ceiling is never touched with none busy.
    assert.deepEqual([...LEGACY_SLICES, CEILING_SLICE].map((h) => p.slices(h).quota), ["infinity", "infinity", "infinity", "4s"]);
    await cpu.set(null);
    assert.equal(p.slices(AGENTS_SLICE).quota, "infinity", "lifted");
    assert.equal(p.slices(CEILING_SLICE).quota, "infinity");
    assert.equal(existsSync(file), false);
    const mark = p.calls.length;
    await cpu.releaseAgents();
    await cpu.applyAtStart();
    const since = p.calls.slice(mark);
    assert.deepEqual(masterCalls(since), since, JSON.stringify(since));
  });
});

describe("a crash, and the switch-off order", () => {
  test("macOS: what a killed server left paused is continued at the next start when the limit is saved on", () => {
    const mac = macOn();
    mac.t.spawn(3000, 1);
    mac.t.procs.get(3000)!.info.stopped = true;
    mac.store.entries = [{ pid: 3000, start: mac.t.procs.get(3000)!.info.start }];
    assert.deepEqual(mac.m.resumeLeftover(), [3000]);
    assert.equal(mac.t.procs.get(3000)!.info.stopped, false);
    assert.deepEqual(mac.store.entries, []);
  });

  test("Linux: a hold a crashed server left is lifted at the next start when the limit is saved on", async () => {
    const p = programs({ slices: Object.fromEntries(HOLD_PLACES.map((h) => [h, { quota: "0.33s" }])) });
    await linuxCpu(p, cpuFile(4)).applyAtStart();
    assert.ok(HOLD_PLACES.every((h) => p.slices(h).quota === "infinity"));
  });

  test("Linux: the installed service lifts a crash's hold at start with the limit saved on, even when something now keeps it from the limit; no other copy asks systemd anything", async () => {
    const held = Object.fromEntries(HOLD_PLACES.map((h) => [h, { quota: "0.33s" }]));
    const at = (unit: string) => `0::/user.slice/user-1000.slice/user@1000.service/app.slice/${unit}\n`;
    const make = (p: ReturnType<typeof programs>, unit: string, env: NodeJS.ProcessEnv) => new AgentCpu({ exec: p.exec, env, platform: "linux", cores: () => 16, ownCgroup: () => at(unit), file: () => cpuFile(4), legacyBusy: () => false, mac: () => assert.fail("never the Mac throttler on Linux") });
    // Installed, with an obstacle (this copy now leaves the agents' CPU alone): lifted.
    for (const unit of ["sova-runtime.service", "sova.service"]) {
      const p = programs({ slices: held });
      await make(p, unit, { SOVA_AGENT_CPU: "off" }).applyAtStart();
      assert.ok(HOLD_PLACES.every((h) => p.slices(h).quota === "infinity"), unit);
    }
    // Any other copy (dev, hermetic, test, merge copy), saved on: no systemctl call at all.
    for (const unit of ["sova-svc-x-server.service", "app-foot-1.scope", "run-u7.service"]) {
      const p = programs({ slices: held });
      await make(p, unit, {}).applyAtStart();
      assert.deepEqual(p.calls, [], unit);
    }
    // systemd not answering: the failure is logged and the start goes on.
    const down: Exec = async () => ({ code: 1, stdout: "", stderr: "Failed to connect to bus" });
    const logged: string[] = [];
    const was = console.log;
    console.log = (l: string) => void logged.push(l);
    try {
      await new AgentCpu({ exec: down, env: {}, platform: "linux", cores: () => 16, ownCgroup: () => at("sova-runtime.service"), file: () => cpuFile(4), legacyBusy: () => false, mac: () => assert.fail("no") }).applyAtStart();
    } finally {
      console.log = was;
    }
    assert.ok(logged.some((l) => l.startsWith("[agent-cpu] couldn't lift the agents' hold (at start): ")), logged.join("\n"));
  });

  test("Linux: release first, then the file; a failure between them leaves 'on' saved, and the next start puts the limit back", async () => {
    const dir = join(root, `ro-${++n}`);
    mkdirSync(dir);
    const file = join(dir, "agent-cpu.json");
    writeFileSync(file, JSON.stringify({ maxCores: 4 }));
    chmodSync(dir, 0o500);
    try {
      const p = programs({ slices: { [CEILING_SLICE]: { weight: "20", quota: "4s" } } });
      const cpu = linuxCpu(p, file);
      await cpu.holdAgents(4);
      const mark = p.calls.length;
      await assert.rejects(cpu.set(null), (e: Error & { status?: number }) => e.status === 502 && /Nothing changed\.$/.test(e.message));
      const sets = p.calls.slice(mark).filter((c) => c[2] === "set-property").map((c) => `${c[4]} ${c.slice(5).join(" ")}`);
      // The hold is lifted first, then sova.slice's ceiling; the file can't be written, so the ceiling is put back.
      assert.deepEqual(sets, [`${AGENTS_SLICE} CPUQuota=`, `${CEILING_SLICE} CPUQuota=`, `${CEILING_SLICE} CPUQuota=400%`]);
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { maxCores: 4 }, "still on");
      // The next start (after a crash, say) follows the file.
      await linuxCpu(p, file).applyAtStart();
      assert.equal(p.slices(CEILING_SLICE).quota, "4s");
    } finally {
      chmodSync(dir, 0o700);
    }
  });

  test("Linux: a hold systemd won't lift stops the switch-off before anything else: nothing changed, still on", async () => {
    const file = cpuFile(4);
    const p = programs({ slices: { [CEILING_SLICE]: { weight: "20", quota: "4s" }, ...Object.fromEntries(HOLD_PLACES.map((h) => [h, { quota: "1.33s" }])) }, failSet: [...HOLD_PLACES] });
    await assert.rejects(linuxCpu(p, file).set(null), (e: Error & { status?: number }) => e.status === 502 && /Nothing changed\.$/.test(e.message));
    assert.equal(p.slices(CEILING_SLICE).quota, "4s");
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { maxCores: 4 });
  });

  test("macOS: everything let go first, then the file; a failure between them leaves 'on' saved and the agents held again", async () => {
    const dir = join(root, `ro-${++n}`);
    mkdirSync(dir);
    const file = join(dir, "agent-cpu.json");
    writeFileSync(file, JSON.stringify({ maxCores: 2 }));
    const told: (number | null)[] = [];
    const seenOnFile: unknown[] = [];
    const m = {
      readable: () => true,
      cores: () => told.at(-1) ?? null,
      landings: () => 0,
      set: (c: number | null) => (told.push(c), seenOnFile.push(JSON.parse(readFileSync(file, "utf8")).maxCores), true),
    } as unknown as MacCpu;
    const cpu = darwinCpu(programs(), file, m);
    await cpu.applyAtStart();
    chmodSync(dir, 0o500);
    try {
      await assert.rejects(cpu.set(null), (e: Error & { status?: number }) => e.status === 502);
    } finally {
      chmodSync(dir, 0o700);
    }
    assert.deepEqual(told, [2, null, 2], "held, let go, held again");
    assert.deepEqual(seenOnFile, [2, 2, 2], "let go while the file still said on");
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { maxCores: 2 });
    // And when the file can be written: let go first, then off.
    await cpu.set(null);
    assert.deepEqual(told.at(-1), null);
    assert.equal(seenOnFile.at(-1), 2);
    assert.equal(existsSync(file), false);
  });
});
