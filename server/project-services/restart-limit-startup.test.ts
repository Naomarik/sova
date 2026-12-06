import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { HOURLY_LIMIT, SystemdDriver, type Exec } from "./drivers";
import { ProjectEngine, type Caller } from "./engine";
import { FakeHost } from "./fake-host";
import { forgetLimit, readLimit } from "./restart-limit";
import { FakeSystemd, SimUnit } from "./systemd-sim.test.helper";

/**
 * The restart-limit watch at a server start (§app.project-services/supervisor, §app.project-services/reconcile): it
 * watches from the moment the supervisor is chosen, before the startup pass brings any copy back, so a service that
 * pass starts is held to the limit while the pass still waits on other copies' readiness. Driven through the
 * engine's own startup path on one fake clock (the readiness waits' and the watch's), over a systemd in memory;
 * nothing here calls a look by hand. The rule itself, over every failure pattern: restart-limit.test.ts.
 */

after(dropScratchAgentDir);

const S = 1_000;
const RUN_MS = 80 * S;
const op: Caller = { kind: "operator" };
const host = new FakeHost();
const systemd = new FakeSystemd(() => host.clock.now());
/** Every unit a `systemctl stop` named, and when (the watch's stop of a given-up unit). */
const stops: { unit: string; at: number }[] = [];
const exec: Exec = async (file, args, opts) => {
  if (file === "systemctl" && args[1] === "stop") for (const a of args.filter((x) => x.endsWith(".service"))) stops.push({ unit: a.slice(0, -".service".length), at: host.clock.now() });
  return systemd.exec(file, args, opts);
};
/** Whether a copy's web port answers: yes while the copies are set up, never once they fail. A port that answered
    is held from then on (by a listener this user can't read: as its own); `serve(false)` clears them. */
let answers = true;
const held = new Set<number>();
const serve = (on: boolean) => {
  answers = on;
  held.clear();
};
const newEngine = () =>
  new ProjectEngine(
    host.deps({
      driver: new SystemdDriver(exec),
      pollMs: S,
      readiness: { tcp: async (port) => (answers && held.add(port), answers), http: async () => answers },
      portOwner: (port) => (held.has(port) ? "unknown" : "none"),
    }),
  );

let parent = "";
const copies: { inst: string; unit: string }[] = [];

before(async () => {
  parent = realpathSync(mkdtempSync(join(tmpdir(), "sova-restart-limit-startup-")));
  const engine = newEngine();
  // Two projects, a copy each, its web service given the 10 min readiness wait.
  for (const [i, name] of ["alpha", "beta"].entries()) {
    const root = join(parent, name);
    mkdirSync(join(root, ".sova"), { recursive: true });
    writeFileSync(join(root, ".sova", "project.json"), JSON.stringify({ version: 1, services: { web: { cmd: ["node", "web.mjs"], ports: { http: { base: 41_000 + i * 100 } }, ready: { tcp: "http", timeout: 600 } } } }));
    writeFileSync(join(root, "web.mjs"), "");
    const git = (args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root });
    git(["init", "-q", "-b", "main"]);
    git(["add", "-A"]);
    git(["commit", "-q", "-m", "fixture"]);
    const up = await engine.run("up", { project: root }, op);
    assert.equal(up.ok, true, up.error?.message);
    copies.push({ inst: up.instance!, unit: engine.unitOf(up.instance!, "web") });
  }
});
after(() => rmSync(parent, { recursive: true, force: true }));

const web = async (e: ProjectEngine, inst: string) => (await e.run("status", { instance: inst }, op)).services.find((s) => s.name === "web")!;
const TEN_IN_AN_HOUR = `failed ${HOURLY_LIMIT} times in an hour and stopped retrying; it waits to be started again`;

/** Step the clock (the watch's timer fires as it passes) until `done`, at most `maxMs`. */
async function until(done: () => boolean, maxMs: number): Promise<void> {
  for (const end = host.clock.now() + maxMs; !done() && host.clock.now() < end; ) await host.clock.sleep(S);
}

test("at a server start, a copy whose web service fails every 80 s and never gets ready is stopped at its 10th failure, while the startup pass still waits on the next copy", async () => {
  // The machine restarted: the transient units are gone; both copies want web running, and each run fails after 80 s.
  systemd.units.clear();
  systemd.lengthOf = () => () => RUN_MS;
  serve(false);
  const engine = newEngine();
  const t0 = host.clock.now();
  let finished: number | null = null;
  const did = await engine.startup().then((d) => ((finished = host.clock.now()), d));
  const [a, b] = copies.map((c) => ({ ...c, sim: systemd.units.get(c.unit) }));
  // b's unit is the one still loaded; a's was stopped, so find its run history through the stop.
  const aStop = stops.find((s) => s.unit === a!.unit);
  assert.ok(aStop, `a's unit was stopped (startup did: ${JSON.stringify(did)})`);
  assert.ok(did.some((d) => d.startsWith(`${a!.inst}: web failed to start (web was not ready within 600s`)), JSON.stringify(did));
  assert.ok(b!.sim, "b's unit runs on through the startup pass");
  // a started at t0 and failed every 82 s (80 s up, 2 s to start again): its 10th failure is at 818 s, b's wait began at 600 s.
  const bStarted = b!.sim!.runs[0]!.start;
  assert.ok(aStop!.at > bStarted && aStop!.at < finished!, `stopped while startup waited on b (stop at ${(aStop!.at - t0) / S} s, b started ${(bStarted - t0) / S} s, startup ended ${(finished! - t0) / S} s)`);
  const aFailedAt = (n: number) => t0 + n * RUN_MS + (n - 1) * 2 * S;
  assert.ok(aStop!.at >= aFailedAt(10) && aStop!.at < aFailedAt(11), `stopped at its 10th failure (${(aStop!.at - t0) / S} s)`);
  const s = await web(engine, a!.inst);
  assert.deepEqual([s.state, s.detail, s.giveUp?.rule, s.giveUp?.tries], ["failed", TEN_IN_AN_HOUR, "in-an-hour", HOURLY_LIMIT]);
  // b, started at 600 s, is held to the same limit once the pass is over: stopped at its own 10th failure.
  await until(() => !systemd.units.has(b!.unit), 10 * 60 * S);
  const bStop = stops.find((x) => x.unit === b!.unit)!;
  assert.ok(bStop.at >= bStarted + 10 * RUN_MS + 9 * 2 * S && bStop.at < bStarted + 11 * RUN_MS + 10 * 2 * S, `b stopped at its 10th failure (${(bStop.at - bStarted) / S} s after its start)`);
  assert.equal(b!.sim!.limitHit, false, "systemd's own start limit never trips on an 80 s loop");
  assert.equal((await web(engine, b!.inst)).giveUp?.tries, HOURLY_LIMIT);
  engine.stopLimitWatch();
});

test("only Sova restarts: a copy looping every 80 s carries its count on, to exactly 10; one with no count record is counted from the first look", async () => {
  // Both run again by hand, a fresh count each; a loops every 80 s from its start.
  serve(true);
  const before = newEngine();
  for (const c of copies) assert.equal((await before.run("up", { instance: c.inst }, op)).ok, true);
  const [a, b] = copies;
  systemd.lengthOf = () => () => RUN_MS;
  systemd.units.get(a!.unit)!.behave(host.clock.now(), () => RUN_MS);
  before.startLimitWatch();
  const simA = systemd.units.get(a!.unit)!;
  await until(() => simA.failures(host.clock.now()).length >= 6, 20 * 60 * S);
  before.stopLimitWatch();
  assert.equal(readLimit(a!.unit)?.recent.length, 6, "6 counted before Sova stops");
  // Sova is down 100 s (a's 7th failure comes and goes unseen). Meanwhile b is found looping every 80 s with no count
  // record (as a unit from before the watch): the 3 failures it had are never counted.
  systemd.load(b!.unit, new SimUnit(host.clock.now() - 3 * (RUN_MS + 2 * S) - 10 * S, () => RUN_MS));
  forgetLimit(b!.unit);
  await host.clock.sleep(100 * S);
  stops.length = 0;
  const engine = newEngine();
  const t0 = host.clock.now();
  const did = await engine.startup();
  assert.ok(!did.some((d) => d.includes("started web")), `startup starts nothing (a fresh count would reset them): ${JSON.stringify(did)}`);
  const simB = systemd.units.get(b!.unit)!;
  await until(() => !systemd.units.has(a!.unit) && !systemd.units.has(b!.unit), 20 * 60 * S);
  const stopOf = (u: string) => stops.find((x) => x.unit === u)!.at;
  assert.equal(simA.failures(stopOf(a!.unit)).length, HOURLY_LIMIT, "a: stopped at its 10th failure in all");
  assert.equal(simB.failures(stopOf(b!.unit)).filter((f) => f.at >= t0).length, HOURLY_LIMIT, "b: stopped at its 10th failure since the first look");
  for (const c of copies) assert.deepEqual([(await web(engine, c.inst)).giveUp?.rule, (await web(engine, c.inst)).giveUp?.tries], ["in-an-hour", HOURLY_LIMIT]);
  engine.stopLimitWatch();
});

test("the watch says once in the server log when it can't read its units' state, and once when it can again; never on a driver without systemd", async () => {
  let fail = false;
  const blind: Exec = async (file, args, opts) => (fail && file === "systemctl" && args[1] === "show" ? { code: 1, stdout: "", stderr: "Failed to connect to bus" } : systemd.exec(file, args, opts));
  const engine = new ProjectEngine(host.deps({ driver: new SystemdDriver(blind) }));
  // One unit of this state root, up for good (no copy records it).
  const unit = copies[0]!.unit.replace(`${copies[0]!.inst}-web`, "loose-web");
  systemd.load(unit, new SimUnit(host.clock.now(), () => null));
  const said: string[] = [];
  for (const f of [false, false, true, true, true, false, false, true]) {
    fail = f;
    said.push(...(await engine.limitTick()).said);
  }
  const cant = "can't read the state of 1 service unit (systemctl show failed): nothing is counted until it can";
  assert.deepEqual(said, [cant, "reads its service units' state again", cant]);
  assert.equal(systemd.units.has(unit), true);
  // The detached driver (host.driver) keeps its own count: the watch reads nothing and says nothing.
  assert.deepEqual((await new ProjectEngine(host.deps()).limitTick()).said, []);
});
