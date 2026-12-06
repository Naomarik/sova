// The agents' CPU (server/agent-cpu.ts) against a stand-in systemctl: never the real user manager. When Sova leaves
// sova.slice alone, the lower weight at start, and the optional ceiling's set and removal (systemd first, then the
// file; a refusal changes neither), through the class and its two routes.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { Hono } from "hono";
import { AGENTS_CPU_WEIGHT, AgentCpu, CHECKS_CPU_WEIGHT, CHECKS_SLICE, HELD_SLICES, heldQuotaPercent, launchdPid, ownUnit, quotaProperty, registerAgentCpuRoutes, staticObstacle, timespanSeconds } from "./agent-cpu";
import { pageHeaders } from "./testing/page";
import type { Exec } from "./project-services/drivers";

const root = mkdtempSync(join(tmpdir(), "agent-cpu-"));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;

/** A user manager holding sova.slice's weight and quota (and the checks' slice's, `checksWeight`); `failSet` refuses
    set-property, `down` answers nothing. `sets()` are sova.slice's, `sets(CHECKS_SLICE)` the checks' slice's. */
function fakeSystemd(o: { weight?: string; quota?: string; failSet?: boolean; down?: boolean; checksWeight?: string; held?: string } = {}) {
  const calls: string[][] = [];
  const slice = { weight: o.weight ?? "[not set]", quota: o.quota ?? "infinity" };
  const checks = { weight: o.checksWeight ?? String(CHECKS_CPU_WEIGHT), quota: "infinity" };
  // The held slices' quotas (`held`: what a crashed server left on each, as systemd shows it).
  const held: Record<string, { weight: string; quota: string }> = Object.fromEntries(HELD_SLICES.map((h) => [h, { weight: "[not set]", quota: o.held ?? "infinity" }]));
  const of = (name: string | undefined) => (name === CHECKS_SLICE ? checks : name && held[name] ? held[name] : slice);
  const exec: Exec = async (file, args) => {
    assert.equal(file, "systemctl");
    assert.equal(args[0], "--user");
    calls.push(args.slice(1));
    if (o.down) return { code: 1, stdout: "", stderr: "Failed to connect to bus" };
    const [verb, ...rest] = args.slice(1);
    if (verb === "show" && rest[0] === "--property=Version") return { code: 0, stdout: "Version=258\n", stderr: "" };
    if (verb === "show") return { code: 0, stdout: `CPUWeight=${of(rest[0]).weight}\nCPUQuotaPerSecUSec=${of(rest[0]).quota}\n`, stderr: "" };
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
  const sets = (name = "sova.slice") => calls.filter((c) => c[0] === "set-property" && c[2] === name);
  return { exec, calls, sets, slice, checks, held };
}

function make(sd: ReturnType<typeof fakeSystemd>, o: { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; cgroup?: string; saved?: unknown } = {}) {
  const file = join(root, `agent-cpu-${++n}.json`);
  if (o.saved !== undefined) writeFileSync(file, JSON.stringify(o.saved));
  const cpu = new AgentCpu({ exec: sd.exec, env: o.env ?? {}, platform: o.platform ?? "linux", cores: () => 16, ownCgroup: () => o.cgroup ?? "0::/user.slice/user-1000.slice/user@1000.service/app.slice/sova-runtime.service\n", file: () => file, ppid: () => 4321, mac: () => fakeMac().mac });
  return { cpu, file };
}

/** A stand-in throttler: what it was told, and whether the process table can be read. */
function fakeMac(readable = true) {
  const told: (number | null)[] = [];
  let cores: number | null = null;
  return { told, mac: { readable: () => readable, set: (c: number | null) => (told.push(c), (cores = c), true), cores: () => cores } };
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
    assert.match(staticObstacle({ SOVA_CHAT_SLICE: "sova_test_ab12.slice" }, "linux", app)!, /own slice \(sova_test_ab12\.slice\)/);
    assert.match(staticObstacle({ SOVA_JOBS_SLICE: "trial.slice" }, "linux", app)!, /own slice \(trial\.slice\)/);
    assert.match(staticObstacle({}, "linux", "0::/user.slice/user-1000.slice/user@1000.service/sova.slice/sova-x.service\n")!, /runs inside sova\.slice/);
    assert.equal(staticObstacle({ SOVA_CHAT_SLICE: "sova-chats.slice", SOVA_JOBS_SLICE: "sova-jobs.slice", SOVA_AGENT_CPU: "on" }, "linux", app), null);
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
    assert.deepEqual(st, { available: true, why: null, cores: 16, maxCores: 4, inForce: 4 });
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
    // Linux keeps refusing what macOS's `own` allows: there the slice is the whole machine's.
    assert.match(staticObstacle({ SOVA_AGENT_CPU: "own" }, "linux", "0::/user.slice/app.slice/sova-svc-x.service\n")!, /Only Sova's installed service/);
  });

  test("the saved ceiling goes to the throttler at start and on a change, the file first; systemd is never asked", async () => {
    const l = launchd(SERVER);
    const { cpu, file, told } = mac({ exec: l.exec, saved: 4 });
    await cpu.applyAtStart();
    assert.deepEqual(told, [4]);
    assert.deepEqual(await cpu.state(), { available: true, why: null, cores: 10, maxCores: 4, inForce: 4 });
    assert.deepEqual(await cpu.set(2), { available: true, why: null, cores: 10, maxCores: 2, inForce: 2 });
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
    assert.deepEqual(await headless.cpu.state(), { available: false, why: NOT_INSTALLED, cores: 10, maxCores: 4, inForce: null });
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
    assert.deepEqual(await got.json(), { available: true, why: null, cores: 16, maxCores: null, inForce: null });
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
  const heldQuotas = (sd: ReturnType<typeof fakeSystemd>) => HELD_SLICES.map((h) => sd.held[h]!.quota);

  test("each held slice gets an equal third of a quarter of the limit, at least 1%", () => {
    for (const [max, pct] of [[1, 8], [2, 17], [3, 25], [4, 33], [12, 100], [32, 267]] as const) assert.equal(heldQuotaPercent(max), pct, String(max));
    // Together about a quarter: never more than a quarter plus rounding, for every limit a computer allows.
    for (let max = 1; max <= 256; max++) assert.ok(Math.abs(heldQuotaPercent(max) * HELD_SLICES.length - max * 25) <= 2, String(max));
  });

  test("held while a step runs, runtime only; lifted when the last ends", async () => {
    const sd = fakeSystemd({ weight: "20" });
    const { cpu } = make(sd, { saved: { maxCores: 4 } });
    await cpu.holdAgents(4);
    for (const h of HELD_SLICES) assert.deepEqual(sd.sets(h), [["set-property", "--runtime", h, "CPUQuota=33%"]], h);
    assert.deepEqual(heldQuotas(sd), ["0.33s", "0.33s", "0.33s"]);
    await cpu.releaseAgents();
    assert.deepEqual(heldQuotas(sd), ["infinity", "infinity", "infinity"]);
    for (const h of HELD_SLICES) assert.deepEqual(sd.sets(h).at(-1), ["set-property", "--runtime", h, "CPUQuota="], h);
  });

  test("a server that stopped mid-landing leaves no hold: the next start lifts it", async () => {
    const sd = fakeSystemd({ weight: "20", held: "0.33s" });
    const { cpu } = make(sd, { saved: { maxCores: 4 } });
    await cpu.applyAtStart();
    assert.deepEqual(heldQuotas(sd), ["infinity", "infinity", "infinity"]);
    // Nothing held: nothing set at the next start.
    const before = HELD_SLICES.map((h) => sd.sets(h).length);
    await cpu.applyAtStart();
    assert.deepEqual(HELD_SLICES.map((h) => sd.sets(h).length), before);
  });

  test("turning the limit off or changing its cores lifts the hold; the same cores again keep it", async () => {
    for (const [what, to, lifted] of [["off", null, true], ["other cores", 6, true], ["same cores", 4, false]] as const) {
      const sd = fakeSystemd({ weight: "20", quota: "4s" });
      const { cpu } = make(sd, { saved: { maxCores: 4 } });
      await cpu.holdAgents(4);
      await cpu.set(to);
      assert.deepEqual(heldQuotas(sd), lifted ? ["infinity", "infinity", "infinity"] : ["0.33s", "0.33s", "0.33s"], what);
    }
  });

  test("where Sova leaves sova.slice alone, nothing is held or lifted", async () => {
    const sd = fakeSystemd();
    const { cpu } = make(sd, { platform: "darwin" });
    await cpu.holdAgents(4);
    await cpu.releaseAgents();
    assert.deepEqual(sd.calls, []);
  });
});

