// The agents' CPU (server/agent-cpu.ts) against a stand-in systemctl: never the real user manager. When Sova leaves
// sova.slice alone, the lower weight at start, and the optional ceiling's set and removal (systemd first, then the
// file; a refusal changes neither), through the class and its two routes.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { Hono } from "hono";
import { AGENTS_CPU_WEIGHT, AgentCpu, AGENTS_SLICE, CEILING_SLICE, CHECKS_CPU_WEIGHT, CHECKS_SLICE, childSlice, HELD_SHARE, heldQuotaPercent, launchdPid, LEGACY_SLICES, ownTreeObstacle, ownUnit, quotaProperty, REAL_TREE, registerAgentCpuRoutes, sliceTree, staticObstacle, timespanSeconds } from "./agent-cpu";
import { pageHeaders } from "./testing/page";
import type { Exec } from "./project-services/drivers";

const root = mkdtempSync(join(tmpdir(), "agent-cpu-"));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;

/** A stand-in user manager: every slice's weight and quota it holds, by name (a name it hasn't seen starts at
    `[not set]`/`infinity`); `initial` seeds some (what a crashed server left), `failSet` refuses set-property, `down`
    answers nothing. `sets(name)` are that slice's `set-property` calls; `calls` everything asked of `systemctl`. */
function fakeSystemd(o: { weight?: string; quota?: string; failSet?: boolean; down?: boolean; checksWeight?: string; held?: string; legacy?: string; initial?: Record<string, { weight?: string; quota?: string }> } = {}) {
  const calls: string[][] = [];
  const slices = new Map<string, { weight: string; quota: string }>();
  const defaults: Record<string, { weight: string; quota: string }> = {
    [CEILING_SLICE]: { weight: o.weight ?? "[not set]", quota: o.quota ?? "infinity" },
    [CHECKS_SLICE]: { weight: o.checksWeight ?? String(CHECKS_CPU_WEIGHT), quota: "infinity" },
  };
  for (const h of [AGENTS_SLICE, ...LEGACY_SLICES]) defaults[h] = { weight: "[not set]", quota: (h === AGENTS_SLICE ? o.held : o.legacy) ?? "infinity" };
  const of = (name: string | undefined) => {
    const key = name ?? CEILING_SLICE;
    if (!slices.has(key)) {
      const seed = o.initial?.[key];
      slices.set(key, { weight: seed?.weight ?? defaults[key]?.weight ?? "[not set]", quota: seed?.quota ?? defaults[key]?.quota ?? "infinity" });
    }
    return slices.get(key)!;
  };
  const exec: Exec = async (file, args) => {
    assert.equal(file, "systemctl");
    assert.equal(args[0], "--user");
    calls.push(args.slice(1));
    if (o.down) return { code: 1, stdout: "", stderr: "Failed to connect to bus" };
    const [verb, ...rest] = args.slice(1);
    if (verb === "show" && rest[0] === "--property=Version") return { code: 0, stdout: "Version=258\n", stderr: "" };
    if (verb === "show") return { code: 0, stdout: `CPUWeight=${of(rest[0]).weight}\nCPUQuotaPerSecUSec=${of(rest[0]).quota}\n`, stderr: "" };
    if (verb === "start") return { code: 0, stdout: "", stderr: "" };
    if (verb === "set-property") {
      if (o.failSet) return { code: 1, stdout: "", stderr: "Access denied" };
      const it = of(rest[1]);
      for (const a of rest.slice(2)) {
        const [k, v] = a.split("=") as [string, string];
        if (k === "CPUWeight") it.weight = v;
        if (k === "CPUQuota") it.quota = v === "" ? "infinity" : `${Number(v.replace("%", "")) / 100}s`;
      }
      return { code: 0, stdout: "", stderr: "" };
    }
    return { code: 1, stdout: "", stderr: `unexpected ${verb}` };
  };
  const sets = (name = CEILING_SLICE) => calls.filter((c) => c[0] === "set-property" && c[2] === name);
  return { exec, calls, sets, slice: of(CEILING_SLICE), checks: of(CHECKS_SLICE), held: of(AGENTS_SLICE), legacy: LEGACY_SLICES.map((h) => of(h)), of };
}

function make(sd: ReturnType<typeof fakeSystemd>, o: { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; cgroup?: string; saved?: unknown; legacyBusy?: () => boolean } = {}) {
  const file = join(root, `agent-cpu-${++n}.json`);
  if (o.saved !== undefined) writeFileSync(file, JSON.stringify(o.saved));
  const cpu = new AgentCpu({ exec: sd.exec, env: o.env ?? {}, platform: o.platform ?? "linux", cores: () => 16, ownCgroup: () => o.cgroup ?? "0::/user.slice/user-1000.slice/user@1000.service/app.slice/sova-runtime.service\n", file: () => file, ppid: () => 4321, mac: () => fakeMac().mac, legacyBusy: o.legacyBusy ?? (() => false) });
  return { cpu, file };
}

/** A stand-in throttler: what it was told, and whether the process table can be read. */
function fakeMac(readable = true) {
  const told: (number | null)[] = [];
  let cores: number | null = null;
  let landings = 0;
  return { told, mac: { readable: () => readable, set: (c: number | null) => (told.push(c), (cores = c), true), cores: () => cores, landings: () => landings }, land: (k: number) => void (landings = k) };
}

describe("when Sova leaves sova.slice alone", () => {
  const app = "0::/user.slice/user-1000.slice/user@1000.service/app.slice/sova.service\n";
  test("only Sova's installed service touches it: a dev, hermetic, test or load-experiment server never does", () => {
    const at = (unit: string) => `0::/user.slice/user-1000.slice/user@1000.service/app.slice/${unit}\n`;
    assert.equal(staticObstacle({}, "linux", at("sova.service")), null);
    assert.equal(staticObstacle({}, "linux", at("sova-runtime.service")), null);
    for (const unit of ["sova-svc-ab12-server.service", "app-foot-1234.scope", "run-u77.service", "sova-perf-load.scope", "sova-runtime-copy.service"])
      assert.match(staticObstacle({ SOVA_AGENT_CPU: "on" }, "linux", at(unit))!, new RegExp(`Only Sova's installed service sets this; this copy runs as ${unit.replace(/[.]/g, "\\.")}\\.`), unit);
    assert.match(staticObstacle({}, "linux", null)!, /runs outside a systemd service\./);
    assert.match(staticObstacle({}, "linux", "12:cpu:/foo\n")!, /outside a systemd service/);
    assert.equal(ownUnit("1:name=systemd:/x\n0::/user.slice/a.slice/sova.service\n"), "sova.service");
  });

  test("on a hybrid host only the unified (0::) line of /proc/self/cgroup counts", () => {
    const mgr = "/user.slice/user-1000.slice/user@1000.service";
    assert.equal(staticObstacle({}, "linux", `1:net_cls:/\n0::${mgr}/app.slice/sova.service\n`), null);
    assert.equal(staticObstacle({}, "linux", `1:name=systemd:${mgr}/sova.slice/old.scope\n0::${mgr}/app.slice/sova.service\n`), null, "a v1 line never puts it in sova.slice");
    assert.match(staticObstacle({}, "linux", `1:net_cls:/\n0::${mgr}/sova.slice/sova-chats.slice/x.service\n`)!, /runs inside sova\.slice itself/);
  });

  test("on a scratch server nothing asks systemd, at start or on a change", async () => {
    const sd = fakeSystemd();
    const { cpu } = make(sd, { env: { SOVA_AGENT_CPU: "on" }, cgroup: "0::/user.slice/user-1000.slice/user@1000.service/app.slice/sova-svc-x-server.service\n", saved: { maxCores: 2 } });
    await cpu.applyAtStart();
    await assert.rejects(cpu.set(4), (e: Error & { status?: number }) => e.status === 409);
    assert.equal((await cpu.state()).available, false);
    assert.deepEqual(sd.calls, []);
  });

  test("every reason, and none on a real server's Linux", () => {
    assert.match(staticObstacle({}, "freebsd", null)!, /needs Linux with systemd, or macOS\. On freebsd/);
    // An installed Mac identity: launchd's job (its label in the environment, launchd the parent).
    assert.equal(staticObstacle({ XPC_SERVICE_NAME: "io.github.naomarik.sova" }, "darwin", null, 1), null);
    assert.match(staticObstacle({ SOVA_AGENT_CPU: "off" }, "linux", app)!, /SOVA_AGENT_CPU=off/);
    assert.match(staticObstacle({ SOVA_CHAT_DRIVER: "detached" }, "linux", app)!, /detached processes/);
    for (const [name, value] of [["SOVA_CHAT_SLICE", "sova_test_ab12.slice"], ["SOVA_JOBS_SLICE", "trial.slice"], ["SOVA_SERVICES_SLICE", "x.slice"], ["SOVA_CEILING_SLICE", "limit.slice"], ["SOVA_AGENTS_SLICE", "p.slice"], ["SOVA_CHECKS_SLICE", "c.slice"]] as const)
      assert.match(staticObstacle({ [name]: value }, "linux", app)!, new RegExp(`own slice \\(${value.replace(/[.]/g, "\\.")}\\)`), name);
    assert.match(staticObstacle({}, "linux", "0::/user.slice/user-1000.slice/user@1000.service/sova.slice/sova-x.service\n")!, /runs inside sova\.slice/);
    // Naming the real tree's values changes nothing: that is what an ordinary server runs in.
    assert.equal(staticObstacle({ SOVA_CHAT_SLICE: REAL_TREE.chats, SOVA_JOBS_SLICE: REAL_TREE.jobs, SOVA_AGENT_CPU: "on" }, "linux", app), null);
  });

  test("own mode (a6): a copy may hold its own tree, never the machine's real slices or another program's", () => {
    const own = { SOVA_AGENT_CPU: "own", SOVA_CEILING_SLICE: "sova_proof_1.slice", SOVA_AGENTS_SLICE: "sova_proof_1-agents.slice" };
    const dev = "0::/user.slice/user-1000.slice/user@1000.service/app.slice/sova-svc-x-server.service\n";
    assert.equal(staticObstacle(own, "linux", dev), null);
    // The real names: refused, whichever one still points at them.
    for (const env of [{ SOVA_AGENT_CPU: "own" }, { ...own, SOVA_CEILING_SLICE: REAL_TREE.ceiling }, { ...own, SOVA_AGENTS_SLICE: REAL_TREE.agents }, { ...own, SOVA_CHAT_SLICE: REAL_TREE.legacy[0]! }])
      assert.match(staticObstacle(env, "linux", "0::/user.slice/app.slice/sova-svc-x.service\n")!, /own slice names/, JSON.stringify(env));
    // Another program's slices: refused too (a quota there would hit the user's desktop), and anything not nested
    // under the copy's own ceiling.
    assert.match(staticObstacle({ ...own, SOVA_CEILING_SLICE: "app.slice", SOVA_AGENTS_SLICE: "app-agents.slice" }, "linux", dev)!, /a copy's own shape/, "app.slice");
    assert.match(staticObstacle({ ...own, SOVA_CHECKS_SLICE: "user.slice" }, "linux", dev)!, /a copy's own shape/, "user.slice");
    assert.match(staticObstacle({ ...own, SOVA_AGENTS_SLICE: "sova_other_1-agents.slice" }, "linux", dev)!, /under its ceiling slice/, "another copy's tree");
    assert.equal(ownTreeObstacle(sliceTree(own)), null);
    // It still needs a user manager (asked past these): and detached chats stay refused.
    assert.match(staticObstacle({ ...own, SOVA_CHAT_DRIVER: "detached" }, "linux", null)!, /detached processes/);
    assert.match(staticObstacle({ SOVA_AGENT_CPU: "off" }, "linux", null)!, /SOVA_AGENT_CPU=off/);
  });

  test("the tree: one name per level, systemd's nesting rule, all of it nameable", () => {
    assert.deepEqual(REAL_TREE, {
      ceiling: "sova.slice",
      agents: "sova-agents.slice",
      chats: "sova-agents-chats.slice",
      jobs: "sova-agents-jobs.slice",
      services: "sova-agents-services.slice",
      checks: "sova-checks.slice",
      legacy: ["sova-chats.slice", "sova-jobs.slice", "sova-services.slice"],
    });
    assert.equal(childSlice("sova.slice", "chats"), "sova-chats.slice");
    assert.equal(childSlice("holdtest-1.slice", "agents"), "holdtest-1-agents.slice");
    // A copy's own names: its leaves follow its parent, its checks its ceiling; any leaf may be named directly.
    const tree = sliceTree({ SOVA_CEILING_SLICE: "h1.slice", SOVA_AGENTS_SLICE: "h1-a.slice", SOVA_CHAT_SLICE: "run.slice" });
    assert.deepEqual([tree.ceiling, tree.agents, tree.chats, tree.jobs, tree.services, tree.checks, tree.legacy[0]], ["h1.slice", "h1-a.slice", "run.slice", "h1-a-jobs.slice", "h1-a-services.slice", "h1-checks.slice", "h1-chats.slice"]);
  });

  test("on a Mac copy that isn't the installed service nothing asks systemd, at start or on a change", async () => {
    const sd = fakeSystemd();
    const { cpu, file } = make(sd, { platform: "darwin" });
    await cpu.applyAtStart();
    const st = await cpu.state();
    assert.equal(st.available, false);
    assert.match(st.why!, /isn't run by launchd/);
    await assert.rejects(cpu.set(4), (e: Error & { status?: number }) => e.status === 409 && /Nothing changed\.$/.test(e.message));
    assert.deepEqual(sd.calls, []);
    assert.equal(existsSync(file), false);
  });

  test("with no user manager answering, it is unavailable and never set", async () => {
    const sd = fakeSystemd({ down: true });
    const { cpu } = make(sd, { saved: { maxCores: 4 } });
    await cpu.applyAtStart();
    const st = await cpu.state();
    assert.deepEqual([st.available, st.maxCores, st.inForce], [false, 4, null]);
    assert.match(st.why!, /No systemd user manager/);
    assert.deepEqual(sd.sets(), []);
  });
});

describe("at a server's start", () => {
  test("the weight goes below the server's side, runtime only, and no ceiling by default", async () => {
    const sd = fakeSystemd();
    const { cpu } = make(sd);
    await cpu.applyAtStart();
    assert.deepEqual(sd.sets(), [["set-property", "--runtime", "sova.slice", `CPUWeight=${AGENTS_CPU_WEIGHT}`]]);
    assert.ok(AGENTS_CPU_WEIGHT < 100, "below app.slice's default 100");
  });

  test("a saved ceiling is put back; what systemd already holds is not set again", async () => {
    const sd = fakeSystemd({ weight: "18446744073709551615" });
    const { cpu } = make(sd, { saved: { maxCores: 6 } });
    await cpu.applyAtStart();
    assert.deepEqual(sd.sets(), [["set-property", "--runtime", "sova.slice", "CPUWeight=20", "CPUQuota=600%"]]);
    await cpu.applyAtStart();
    assert.equal(sd.sets().length, 1);
  });

  test("a ceiling systemd holds that Sova no longer has is removed", async () => {
    const sd = fakeSystemd({ weight: "20", quota: "4s" });
    const { cpu } = make(sd);
    await cpu.applyAtStart();
    assert.deepEqual(sd.sets(), [["set-property", "--runtime", "sova.slice", "CPUQuota="]]);
  });

  test("a file that isn't a whole number of cores counts as no ceiling", async () => {
    for (const saved of [{ maxCores: 0 }, { maxCores: 2.5 }, { maxCores: "4" }, "x"]) {
      const sd = fakeSystemd({ weight: "20" });
      const { cpu } = make(sd, { saved });
      await cpu.applyAtStart();
      assert.deepEqual(sd.sets(), [], JSON.stringify(saved));
      assert.equal((await cpu.state()).maxCores, null);
    }
  });

  test("the checks' slice weighs more than its siblings within the limit, set at start and on a change, only when systemd holds another", async () => {
    assert.ok(CHECKS_CPU_WEIGHT > 100, "above the chats', jobs' and services' default 100");
    const sd = fakeSystemd({ weight: "20", quota: "2s", checksWeight: "[not set]" });
    const { cpu } = make(sd, { saved: { maxCores: 2 } });
    await cpu.applyAtStart();
    assert.deepEqual(sd.sets(CHECKS_SLICE), [["set-property", "--runtime", CHECKS_SLICE, `CPUWeight=${CHECKS_CPU_WEIGHT}`]]);
    await cpu.applyAtStart();
    assert.equal(sd.sets(CHECKS_SLICE).length, 1, "already so: nothing set");
    sd.checks.weight = "100";
    await cpu.set(4);
    assert.deepEqual(sd.sets(CHECKS_SLICE).at(-1), ["set-property", "--runtime", CHECKS_SLICE, `CPUWeight=${CHECKS_CPU_WEIGHT}`]);
    // Where Sova leaves sova.slice alone it leaves the checks' slice alone too.
    const away = fakeSystemd({ checksWeight: "[not set]" });
    await make(away, { platform: "darwin" }).cpu.applyAtStart();
    assert.deepEqual(away.calls, []);
  });

  test("a refusal is logged, never thrown", async () => {
    const sd = fakeSystemd({ failSet: true });
    const { cpu } = make(sd);
    await cpu.applyAtStart();
    assert.equal(sd.sets().length, 1);
  });
});

describe("the ceiling", () => {
  test("set: systemd first, then the file; the state says it is in force", async () => {
    const sd = fakeSystemd({ weight: "20" });
    const { cpu, file } = make(sd);
    const st = await cpu.set(4);
    assert.deepEqual(sd.sets(), [["set-property", "--runtime", "sova.slice", "CPUQuota=400%"]]);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { maxCores: 4 });
    assert.deepEqual(st, { available: true, why: null, cores: 16, maxCores: 4, inForce: 4, hold: null });
  });

  test("off: the quota is removed and the file goes", async () => {
    const sd = fakeSystemd({ weight: "20", quota: "4s" });
    const { cpu, file } = make(sd, { saved: { maxCores: 4 } });
    const st = await cpu.set(null);
    assert.deepEqual(sd.sets(), [["set-property", "--runtime", "sova.slice", "CPUQuota="]]);
    assert.equal(existsSync(file), false);
    assert.deepEqual([st.maxCores, st.inForce], [null, null]);
  });

  test("the rule's edges: 1 and the computer's cores pass, 0, one more and non-numbers are refused untouched", async () => {
    for (const ok of [1, 16, "8"]) {
      const sd = fakeSystemd();
      assert.equal((await make(sd).cpu.set(ok)).maxCores, Number(ok));
    }
    for (const bad of [0, 17, -1, 2.5, "x", "", true]) {
      const sd = fakeSystemd();
      const { cpu, file } = make(sd);
      await assert.rejects(cpu.set(bad), (e: Error & { status?: number }) => e.status === 400 && /Cores must be a whole number from 1 to 16\./.test(e.message), String(bad));
      assert.deepEqual(sd.sets(), []);
      assert.equal(existsSync(file), false);
    }
  });

  test("a file that can't be written puts systemd back as it was", async () => {
    const sd = fakeSystemd({ weight: "20", quota: "2s" });
    // The file's folder is a file: the write fails after systemd took the change.
    const blocker = join(root, `blocker-${++n}`);
    writeFileSync(blocker, "");
    const cpu = new AgentCpu({ exec: sd.exec, env: {}, platform: "linux", cores: () => 16, ownCgroup: () => "0::/user.slice/user-1000.slice/user@1000.service/app.slice/sova.service\n", file: () => join(blocker, "agent-cpu.json") });
    await assert.rejects(cpu.set(8), (e: Error & { status?: number }) => e.status === 502 && /Couldn't save the setting/.test(e.message) && /Nothing changed\.$/.test(e.message));
    assert.deepEqual(sd.sets(), [["set-property", "--runtime", "sova.slice", "CPUQuota=800%"], ["set-property", "--runtime", "sova.slice", "CPUQuota="]]);
    assert.equal(sd.slice.quota, "infinity", "the file had no ceiling, so systemd holds none");
  });

  test("matchFile: systemd follows a file someone else put back", async () => {
    const sd = fakeSystemd({ weight: "20", quota: "4s" });
    const { cpu } = make(sd, { saved: { maxCores: 2 } });
    await cpu.matchFile();
    assert.deepEqual(sd.sets(), [["set-property", "--runtime", "sova.slice", "CPUQuota=200%"]]);
    await cpu.matchFile();
    assert.equal(sd.sets().length, 1, "already so: nothing set");
  });

  test("matchFile: a live hold is placed again for the limit the file now names", async () => {
    const sd = fakeSystemd({ weight: "20", quota: "4s" });
    const { cpu, file } = make(sd, { saved: { maxCores: 4 } });
    await cpu.holdAgents(4, "x");
    assert.equal(sd.held.quota, "3s", "the hold at four cores (three quarters)");
    assert.deepEqual(cpu.holdFact(), { step: "x", max: 4, cores: 3 });
    // The card's refusal put the file back with another limit: the step's hold follows it.
    writeFileSync(file, JSON.stringify({ maxCores: 8 }));
    await cpu.matchFile();
    assert.deepEqual(cpu.holdFact(), { step: "x", max: 8, cores: 6 });
    assert.equal(sd.held.quota, "6s", "the agents' parent carries the new limit's three quarters");
  });

  test("systemd's refusal keeps the saved ceiling", async () => {
    const sd = fakeSystemd({ failSet: true });
    const { cpu, file } = make(sd, { saved: { maxCores: 2 } });
    await assert.rejects(cpu.set(8), (e: Error & { status?: number }) => e.status === 502 && /Access denied/.test(e.message) && /Nothing changed\.$/.test(e.message));
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { maxCores: 2 });
  });
});

describe("on macOS", () => {
  const SERVER = 7034;
  const label = "io.github.naomarik.sova";
  /** launchctl's print of the job: running as `pid`, or exiting `code`. Anything else (systemctl) fails the test. */
  const launchd = (pid: number | null, code = 0) => {
    const calls: string[][] = [];
    const exec: Exec = async (file, args) => {
      assert.equal(file, "launchctl");
      calls.push(args);
      return { code, stdout: `gui/501/${label} = {\n\tactive count = 1\n\tstate = running\n${pid ? `\tpid = ${pid}\n` : ""}\tendpoints = {\n\t\tpid = 1\n\t}\n}\n`, stderr: "" };
    };
    return { exec, calls };
  };
  const mac = (o: { exec: Exec; env?: NodeJS.ProcessEnv; ppid?: number; saved?: number | null; readable?: boolean }) => {
    const file = join(root, `agent-cpu-mac-${++n}.json`);
    if (o.saved != null) writeFileSync(file, JSON.stringify({ maxCores: o.saved }));
    const m = fakeMac(o.readable ?? true);
    const cpu = new AgentCpu({ exec: o.exec, env: o.env ?? { XPC_SERVICE_NAME: label }, platform: "darwin", cores: () => 10, ownCgroup: () => assert.fail("no cgroup on macOS"), file: () => file, pid: SERVER, ppid: () => o.ppid ?? 1, mac: () => m.mac });
    return { cpu, file, told: m.told };
  };

  test("only the process launchd runs as the job its environment names; a chat's tools, a dev or hermetic copy never", async () => {
    const cases: [string, ReturnType<typeof mac>, RegExp | null][] = [
      ["the installed service", mac({ exec: launchd(SERVER).exec }), null],
      ["the label inherited by a server a chat started (its parent isn't launchd)", mac({ exec: launchd(SERVER).exec, ppid: 999 }), /isn't run by launchd as Sova/],
      ["launchd runs another process as that job", mac({ exec: launchd(SERVER + 1).exec }), /isn't run by launchd as Sova/],
      ["launchd knows no such job", mac({ exec: launchd(null, 113).exec }), /isn't run by launchd as Sova/],
      ["no label (a terminal's server)", mac({ exec: launchd(SERVER).exec, env: { XPC_SERVICE_NAME: "0" } }), /isn't run by launchd as Sova/],
      ["SOVA_AGENT_CPU=off (dev:hermetic, the test runner)", mac({ exec: launchd(SERVER).exec, env: { XPC_SERVICE_NAME: label, SOVA_AGENT_CPU: "off" } }), /SOVA_AGENT_CPU=off/],
      ["SOVA_AGENT_CPU=own: a copy that holds its own agents", mac({ exec: launchd(null, 113).exec, env: { SOVA_AGENT_CPU: "own" }, ppid: 999 }), null],
      ["not on Bun", mac({ exec: launchd(SERVER).exec, readable: false }), /needs Sova on Bun/],
    ];
    for (const [what, { cpu }, why] of cases) {
      const got = await cpu.obstacle();
      if (why) assert.match(got ?? "", why, what);
      else assert.equal(got, null, what);
    }
    assert.equal(launchdPid("\tpid = 12\n\t\tpid = 1\n"), 12);
    assert.equal(launchdPid("\t\tpid = 1\n"), null);
    // Linux's own mode needs its own names: `own` with the machine's real tree would hold the real chats.
    assert.match(staticObstacle({ SOVA_AGENT_CPU: "own" }, "linux", "0::/user.slice/app.slice/sova-svc-x.service\n")!, /own slice names/);
  });

  test("the saved ceiling goes to the throttler at start and on a change, the file first; systemd is never asked", async () => {
    const l = launchd(SERVER);
    const { cpu, file, told } = mac({ exec: l.exec, saved: 4 });
    await cpu.applyAtStart();
    assert.deepEqual(told, [4]);
    assert.deepEqual(await cpu.state(), { available: true, why: null, cores: 10, maxCores: 4, inForce: 4, hold: null });
    assert.deepEqual(await cpu.set(2), { available: true, why: null, cores: 10, maxCores: 2, inForce: 2, hold: null });
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { maxCores: 2 });
    const off = await cpu.set(null);
    assert.equal(existsSync(file), false);
    assert.deepEqual([off.maxCores, off.inForce], [null, null]);
    // Off with nothing held: a file put back as off asks nothing more of the throttler.
    await cpu.matchFile();
    assert.deepEqual(told, [4, 2, null]);
    await assert.rejects(cpu.set(11), (e: Error & { status?: number }) => e.status === 400);
    // launchd was asked once, and nothing else.
    assert.deepEqual(l.calls, [["print", `gui/${process.getuid?.() ?? 0}/${label}`]]);
  });

  test("desktop installs only: one loaded into user/<uid> with no GUI session keeps the switch disabled, with today's reason; one in gui/<uid> still works", async () => {
    const uid = process.getuid?.() ?? 0;
    const NOT_INSTALLED = "Only Sova's installed service sets this; this copy isn't run by launchd as Sova.";
    /** launchctl knows the job only in `where`, run as the server's pid; every other domain answers 113. */
    const domain = (where: "gui" | "user") => {
      const calls: string[][] = [];
      const exec: Exec = async (file, args) => {
        assert.equal(file, "launchctl");
        calls.push(args);
        if (args[1] !== `${where}/${uid}/${label}`) return { code: 113, stdout: "", stderr: `Could not find service "${label}" in domain for ${args[1]}` };
        return { code: 0, stdout: `${where}/${uid}/${label} = {\n\tstate = running\n\tpid = ${SERVER}\n}\n`, stderr: "" };
      };
      return { exec, calls };
    };
    // No GUI session: the gui/<uid> lookup fails, user/<uid> would name this very server. Refused, as before.
    const user = domain("user");
    const headless = mac({ exec: user.exec, saved: 4 });
    assert.equal(await headless.cpu.obstacle(), NOT_INSTALLED);
    await headless.cpu.applyAtStart();
    assert.deepEqual(headless.told, [], "a saved cap never reaches the throttler");
    assert.deepEqual(await headless.cpu.state(), { available: false, why: NOT_INSTALLED, cores: 10, maxCores: 4, inForce: null, hold: null });
    await assert.rejects(headless.cpu.set(2), (e: Error & { status?: number }) => e.status === 409);
    assert.deepEqual(user.calls, [["print", `gui/${uid}/${label}`]], "only the GUI domain is asked");
    // The desktop install: gui/<uid> names the server. It works.
    const gui = domain("gui");
    const desktop = mac({ exec: gui.exec, saved: 4 });
    assert.equal(await desktop.cpu.obstacle(), null);
    await desktop.cpu.applyAtStart();
    assert.deepEqual(desktop.told, [4]);
  });

  test("a copy that isn't the installed service leaves the throttler alone", async () => {
    const { cpu, told } = mac({ exec: launchd(SERVER + 1).exec, saved: 4 });
    await cpu.applyAtStart();
    await assert.rejects(cpu.set(2), (e: Error & { status?: number }) => e.status === 409);
    assert.deepEqual(told, []);
    assert.equal((await cpu.state()).inForce, null);
  });
});

test("systemd's timespans in seconds", () => {
  assert.equal(timespanSeconds("infinity"), null);
  assert.equal(timespanSeconds(""), null);
  assert.equal(timespanSeconds("4s"), 4);
  assert.equal(timespanSeconds("1.500000s"), 1.5);
  assert.equal(timespanSeconds("500ms"), 0.5);
  assert.equal(timespanSeconds("1min 4s"), 64);
  assert.equal(timespanSeconds("4 parsecs"), null);
  assert.equal(quotaProperty(3), "CPUQuota=300%");
  assert.equal(quotaProperty(null), "CPUQuota=");
});

describe("GET and PUT /api/settings/agent-cpu", () => {
  const sd = fakeSystemd({ weight: "20" });
  const { cpu } = make(sd);
  const app = new Hono();
  registerAgentCpuRoutes(app, () => cpu);
  const put = (body: string, headers: Record<string, string> = pageHeaders()) => app.request("/api/settings/agent-cpu", { method: "PUT", headers: { "content-type": "application/json", ...headers }, body });

  test("reads the state, sets and removes the ceiling", async () => {
    const got = await app.request("/api/settings/agent-cpu");
    assert.equal(got.status, 200);
    assert.equal(got.headers.get("cache-control"), "no-store");
    assert.deepEqual(await got.json(), { available: true, why: null, cores: 16, maxCores: null, inForce: null, hold: null });
    const on = await put(JSON.stringify({ maxCores: 3 }));
    assert.equal(on.status, 200);
    assert.equal(((await on.json()) as { maxCores: number }).maxCores, 3);
    const off = await put(JSON.stringify({ maxCores: null }));
    assert.equal(((await off.json()) as { maxCores: null }).maxCores, null);
  });

  test("only the user's own page changes it: a chat, a script or no page at all is refused, nothing changed", async () => {
    const before = sd.sets().length;
    for (const [who, headers] of [
      ["a chat", { "x-sova-token": "t", "x-sova-caller": "k" }],
      ["a script", { "x-sova-token": "t" }],
      ["no page", {}],
    ] as const) {
      const r = await put(JSON.stringify({ maxCores: 2 }), headers);
      assert.equal(r.status, 403, who);
      const body = (await r.json()) as { error: string; yourClick: boolean };
      assert.equal(body.error, "Only the user changes how much CPU agents may use. Ask them to do it in Settings → General. Nothing was changed.", who);
      assert.equal(body.yourClick, true);
    }
    assert.equal(sd.sets().length, before);
    assert.equal((await cpu.state()).maxCores, null);
  });

  test("a body without maxCores, or no JSON, is a 400 that changes nothing", async () => {
    const before = sd.sets().length;
    for (const body of ["{}", "nope", JSON.stringify({ maxCores: 99 })]) {
      const r = await put(body);
      assert.equal(r.status, 400, body);
      assert.match(((await r.json()) as { error: string }).error, /maxCores|Cores must be/);
    }
    assert.equal(sd.sets().length, before);
  });
});

describe("holding the agents back while the merge queue checks (landing first)", () => {
  test("three quarters of the limit, on the one parent its leaves share: 21 of 28 cores", () => {
    for (const [max, pct] of [[1, 75], [2, 150], [3, 225], [4, 300], [12, 900], [28, 2100], [32, 2400]] as const) assert.equal(heldQuotaPercent(max), pct, String(max));
    // Never past three quarters, and never under it by more than a rounding step, for every limit a computer allows.
    for (let max = 1; max <= 256; max++) assert.ok(Math.abs(heldQuotaPercent(max) - max * 75) <= 0.5, String(max));
  });

  test("held while a step runs, runtime only; lifted when the last ends", async () => {
    const sd = fakeSystemd({ weight: "20" });
    const { cpu } = make(sd, { saved: { maxCores: 4 } });
    await cpu.holdAgents(4, "mr_1");
    // The parent, created if needed, and one quota on it: not one per leaf.
    assert.deepEqual(sd.calls.filter((c) => c[0] === "start"), [["start", AGENTS_SLICE]]);
    assert.deepEqual(sd.sets(AGENTS_SLICE), [["set-property", "--runtime", AGENTS_SLICE, "CPUQuota=300%"]], "one allowance");
    assert.deepEqual(sd.held.quota, "3s");
    for (const slice of [...REAL_TREE.legacy, CHECKS_SLICE]) assert.deepEqual(sd.sets(slice), [], `${slice} untouched`);
    assert.equal((await cpu.state()).hold?.cores, 3, "the fact says what the agents may use");
    await cpu.releaseAgents();
    assert.deepEqual(sd.held.quota, "infinity");
    assert.deepEqual(sd.sets(AGENTS_SLICE).at(-1), ["set-property", "--runtime", AGENTS_SLICE, "CPUQuota="]);
  });

  test("a unit an earlier server started in a legacy leaf is inside it too: the ceiling is held to the same share", async () => {
    const sd = fakeSystemd({ weight: "20", quota: "4s", held: "infinity", legacy: "2.33s" });
    const { cpu } = make(sd, { saved: { maxCores: 4 }, legacyBusy: () => true });
    await cpu.holdAgents(4, "mr_2");
    assert.deepEqual(sd.sets(AGENTS_SLICE), [["set-property", "--runtime", AGENTS_SLICE, "CPUQuota=300%"]]);
    assert.deepEqual(sd.sets(CEILING_SLICE), [["set-property", "--runtime", CEILING_SLICE, "CPUQuota=300%"]], "the old slices' parent, held with them");
    // The saved ceiling is what is in force, whatever systemd shows while Sova holds it: never drift in the section.
    assert.equal((await cpu.state()).inForce, 4);
    assert.equal((await cpu.state()).hold?.step, "mr_2");
    await cpu.releaseAgents();
    assert.deepEqual(sd.sets(CEILING_SLICE).at(-1), ["set-property", "--runtime", CEILING_SLICE, "CPUQuota=400%"], "the ceiling is put back");
    assert.equal(sd.of(CEILING_SLICE).quota, "4s");
    // The legacy leaves' own quotas (what a server from before the parent placed) are cleared at the lift.
    assert.deepEqual(sd.legacy.map((l) => l.quota), ["infinity", "infinity", "infinity"]);
  });

  test("a server that stopped mid-landing leaves no hold: the next start lifts the parent's and a legacy leaf's", async () => {
    const sd = fakeSystemd({ weight: "20", held: "3s", legacy: "0.33s" });
    const { cpu } = make(sd, { saved: { maxCores: 4 } });
    await cpu.applyAtStart();
    assert.equal(sd.held.quota, "infinity");
    assert.deepEqual(sd.legacy.map((l) => l.quota), ["infinity", "infinity", "infinity"]);
    // Nothing held: nothing set on them at the next start.
    const before = [AGENTS_SLICE, ...LEGACY_SLICES].map((h) => sd.sets(h).length);
    await cpu.applyAtStart();
    assert.deepEqual([AGENTS_SLICE, ...LEGACY_SLICES].map((h) => sd.sets(h).length), before);
  });

  test("turning the limit off lifts the hold; a new number re-places it for that limit; the same number keeps it", async () => {
    // Off: nothing stays held.
    const off = fakeSystemd({ weight: "20", quota: "4s" });
    const offCpu = make(off, { saved: { maxCores: 4 } }).cpu;
    await offCpu.holdAgents(4, "mr_3");
    await offCpu.set(null);
    assert.equal(off.held.quota, "infinity", "off");
    assert.equal(offCpu.holdFact(), null, "off");
    // Another number while a step runs: the hold follows it at once (three quarters of 6 = 4.5), never unheld mid-step.
    const changed = fakeSystemd({ weight: "20", quota: "4s" });
    const changedCpu = make(changed, { saved: { maxCores: 4 } }).cpu;
    await changedCpu.holdAgents(4, "mr_3");
    await changedCpu.set(6);
    assert.equal(changed.held.quota, "4.5s", "other cores");
    assert.deepEqual(changedCpu.holdFact(), { step: "mr_3", max: 6, cores: 4.5 });
    // The same number again: the hold stands.
    const same = fakeSystemd({ weight: "20", quota: "4s" });
    const sameCpu = make(same, { saved: { maxCores: 4 } }).cpu;
    await sameCpu.holdAgents(4, "mr_3");
    await sameCpu.set(4);
    assert.equal(same.held.quota, "3s", "same cores");
  });

  test("the step's label is the fact's, and one step's hold stands while another runs", async () => {
    const sd = fakeSystemd({ weight: "20", quota: "4s" });
    const { cpu } = make(sd, { saved: { maxCores: 4 } });
    await cpu.holdAgents(4, "build");
    assert.deepEqual((await cpu.state()).hold, { step: "build", max: 4, cores: 3 });
    await cpu.holdAgents(4, "mr_9");
    assert.deepEqual((await cpu.state()).hold, { step: "mr_9", max: 4, cores: 3 });
    await cpu.releaseAgents();
    assert.equal((await cpu.state()).hold, null);
    assert.equal((await cpu.state()).inForce, 4, "the ceiling systemd holds, after the hold");
  });

  test("where Sova leaves the agents' slices alone, nothing is held or lifted", async () => {
    const sd = fakeSystemd();
    const { cpu } = make(sd, { platform: "darwin" });
    await cpu.holdAgents(4, "mr_1");
    await cpu.releaseAgents();
    assert.deepEqual(sd.calls, []);
    // And the fact is the throttler's: a landing it holds is a hold; none is none.
    const m = fakeMac();
    const macFile = join(root, `mac-${++n}.json`);
    writeFileSync(macFile, JSON.stringify({ maxCores: 4 }));
    const mac = new AgentCpu({ exec: sd.exec, env: { XPC_SERVICE_NAME: "io.github.naomarik.sova" }, platform: "darwin", cores: () => 10, ownCgroup: () => assert.fail("no cgroup on macOS"), file: () => macFile, pid: 7034, ppid: () => 1, mac: () => m.mac });
    assert.equal(mac.holdFact(), null);
    m.land(1);
    assert.deepEqual(mac.holdFact(), { step: "", max: 4, cores: 3 });
  });

  test("the fact's cores are exactly what the hold places, at every ceiling", async () => {
    for (const max of [1, 2, 10, 28]) {
      const sd = fakeSystemd({ weight: "20" });
      const { cpu } = make(sd, { saved: { maxCores: max } });
      await cpu.holdAgents(max, "mr_1");
      assert.deepEqual(sd.sets(AGENTS_SLICE), [["set-property", "--runtime", AGENTS_SLICE, `CPUQuota=${heldQuotaPercent(max)}%`]], String(max));
      assert.equal(cpu.holdFact()?.cores, heldQuotaPercent(max) / 100, `${max} cores`);
      assert.equal(sd.held.quota, `${heldQuotaPercent(max) / 100}s`, String(max));
    }
  });

  test("a hold systemd refuses is no hold to the notices, and the end still tries to lift it", async () => {
    const sd = fakeSystemd({ weight: "20", failSet: true });
    const { cpu } = make(sd, { saved: { maxCores: 4 } });
    await cpu.holdAgents(4, "mr_1");
    assert.equal(cpu.holdFact(), null, "nothing was placed: the screens say nothing");
    assert.equal((await cpu.state()).hold, null);
    // The end still runs its lift (a refused hold may have left part of one behind); nothing throws.
    await cpu.releaseAgents();
    assert.equal(cpu.holdFact(), null);
  });

  test("a transition hold left by a crashed server is put back to the saved ceiling by a lift", async () => {
    // sova.slice at 0.75N, the parent at 0.75N, no flag of this process: the next lift restores the ceiling.
    const sd = fakeSystemd({ weight: "20", initial: { [CEILING_SLICE]: { weight: "20", quota: "3s" }, [AGENTS_SLICE]: { quota: "3s" } } });
    const { cpu } = make(sd, { saved: { maxCores: 4 } });
    await cpu.releaseAgents();
    assert.equal(sd.of(CEILING_SLICE).quota, "4s", "the saved ceiling is back");
    assert.equal(sd.held.quota, "infinity", "and the parent's hold is gone");
  });

  test("a parent systemd won't create is said, and the quota still tried", async () => {
    const sd = fakeSystemd({ weight: "20" });
    const was = sd.exec;
    const calls: string[][] = [];
    const logged: string[] = [];
    const log = console.log;
    console.log = (l: string) => void logged.push(l);
    try {
      const cpu = new AgentCpu({ exec: async (file, args, o) => (calls.push(args), args.includes("start") ? { code: 1, stdout: "", stderr: "Job failed" } : was(file, args, o)), env: {}, platform: "linux", cores: () => 16, ownCgroup: () => "0::/user.slice/user-1000.slice/user@1000.service/app.slice/sova-runtime.service\n", file: () => {
        const f = join(root, `agent-cpu-${++n}.json`);
        writeFileSync(f, JSON.stringify({ maxCores: 4 }));
        return f;
      }, legacyBusy: () => false });
      await cpu.holdAgents(4);
      assert.deepEqual(calls.filter((c) => c[1] === "set-property"), [["--user", "set-property", "--runtime", AGENTS_SLICE, "CPUQuota=300%"]]);
      assert.ok(logged.some((l) => l.includes("couldn't create sova-agents.slice")), logged.join("\n"));
    } finally {
      console.log = log;
    }
  });
});

