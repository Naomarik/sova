import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { SystemdDriver, type Exec } from "./drivers";
import { ProjectEngine, type Caller } from "./engine";
import { FakeHost } from "./fake-host";
import { LIMIT_TICK_MS } from "./restart-limit";
import { FakeSystemd, SimUnitWatch } from "./systemd-sim.test.helper";
import { UNIT_LOOK_DELAY_MS } from "./unit-watch";

/**
 * The restart-limit watch with the services slice's unit events armed (unit-watch.ts; here its stand-in over a systemd
 * in memory): an idle server looks at nothing, a unit's end wakes it and the limit holds as on the tick, and with the
 * events lost it looks on the tick again until they are back. Driven through the engine's own watch loop on the fake
 * clock; whether the count follows the rule when looks come on events: restart-limit.test.ts.
 */

after(dropScratchAgentDir);

const S = 1_000;
const MIN = 60 * S;
const op: Caller = { kind: "operator" };
const host = new FakeHost();
const systemd = new FakeSystemd(() => host.clock.now());
const events = new SimUnitWatch(systemd, host.clock);
/** When each of the watch's looks read its state root's loaded units (`systemctl list-units`, once a look). */
const lookTimes: number[] = [];
/** How the state read (`systemctl show`) fails now, if it does: it answers an error, or the call itself throws. */
let showFails: "answers" | "throws" | null = null;
const exec: Exec = (file, args, opts) => {
  if (file === "systemctl" && args[1] === "list-units") lookTimes.push(host.clock.now());
  if (file === "systemctl" && args[1] === "show" && showFails === "answers") return Promise.resolve({ code: 1, stdout: "", stderr: "Failed to connect to bus" });
  if (file === "systemctl" && args[1] === "show" && showFails === "throws") return Promise.reject(new Error("spawn systemctl EAGAIN"));
  return systemd.exec(file, args, opts);
};
const newEngine = (watched = true) => new ProjectEngine(host.deps({ driver: new SystemdDriver(exec), ...(watched ? { unitWatch: events.factory } : {}) }));
let parent = "";
let demo = "";
let unit = "";
let inst = "";
let engine: ProjectEngine | null = null;

const looks = () => lookTimes.length;
/** Run the clock `ms`, a second at a time (a look under way plans its next one before the clock moves on). */
async function run(ms: number): Promise<void> {
  for (const end = host.clock.now() + ms; host.clock.now() < end; ) await host.clock.sleep(Math.min(S, end - host.clock.now()));
}
/** Looks the watch makes while the clock runs `ms`. */
async function looksOver(ms: number): Promise<number> {
  const before = looks();
  await run(ms);
  return looks() - before;
}

before(async () => {
  parent = realpathSync(mkdtempSync(join(tmpdir(), "sova-restart-limit-events-")));
  demo = join(parent, "demo");
  mkdirSync(join(demo, ".sova"), { recursive: true });
  writeFileSync(join(demo, ".sova", "project.json"), JSON.stringify({ version: 1, services: { web: { cmd: ["node", "web.mjs"] } } }));
  writeFileSync(join(demo, "web.mjs"), "");
  const git = (args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: demo });
  git(["init", "-q", "-b", "main"]);
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "fixture"]);
  const up = await newEngine(false).run("up", { project: demo }, op);
  assert.equal(up.ok, true, up.error?.message);
  inst = up.instance!;
  unit = newEngine(false).unitOf(inst, "web");
});
after(() => rmSync(parent, { recursive: true, force: true }));
afterEach(() => {
  engine?.stopLimitWatch();
  engine = null;
  events.armed = true;
  events.covers = () => true;
  showFails = null;
});

/** A server start's watch over a web service up for good, past its start's busy looks. */
async function settled(watched = true): Promise<ProjectEngine> {
  systemd.lengthOf = () => () => null;
  if (!systemd.units.has(unit)) assert.equal((await newEngine(false).run("up", { instance: inst }, op)).ok, true);
  const e = (engine = newEngine(watched));
  e.startLimitWatch();
  await run(MIN);
  return e;
}

test("idle: with the unit events armed, a server whose services run on looks at nothing for 10 minutes; on the tick it looks every 10 s", async () => {
  await settled();
  assert.equal(await looksOver(10 * MIN), 0);
  engine!.stopLimitWatch();
  // The same 10 minutes without events: the watch's counter sees the tick's looks (what the events remove).
  await settled(false);
  assert.equal(await looksOver(10 * MIN), (10 * MIN) / LIMIT_TICK_MS);
});

test("a service that runs on for an hour, then fails at each start: its first end wakes the watch, which gives up at its 5th failure in a row", async () => {
  await settled();
  await run(60 * MIN);
  const before = looks();
  const sim = systemd.units.get(unit)!;
  sim.behave(host.clock.now(), () => 400);
  events.replan();
  const failedAt = host.clock.now() + 400;
  await run(MIN);
  assert.equal(systemd.units.has(unit), false, "stopped at the limit");
  const s = (await engine!.run("status", { instance: inst }, op)).services.find((x) => x.name === "web")!;
  assert.deepEqual([s.state, s.giveUp?.rule, s.giveUp?.tries], ["failed", "in-a-row", 5]);
  // Its end was told at once, the first look came UNIT_LOOK_DELAY_MS after it (not at a tick), then a look a second while it failed.
  assert.ok(events.told.some((t) => t.at === failedAt && t.units.includes(unit)), "its end was told at once");
  assert.equal(lookTimes[before], failedAt + UNIT_LOOK_DELAY_MS);
  // Given up and stopped: quiet again.
  assert.equal(await looksOver(10 * MIN), 0);
});

test("a look that can't read its units' state, events armed: the watch looks on the tick until it can, then is quiet", async () => {
  for (const how of ["answers", "throws"] as const) {
    await settled();
    const { warn, error } = console;
    console.warn = console.error = () => {};
    try {
      showFails = how;
      events.rearm(); // an event: a look, which fails to read
      assert.equal(await looksOver(MIN), MIN / LIMIT_TICK_MS, `show ${how}: a look every tick, none waits for an event`);
      showFails = null;
      assert.equal(await looksOver(LIMIT_TICK_MS), 1, `show ${how}: the next tick reads again`);
      assert.equal(await looksOver(10 * MIN), 0, `show ${how}: then quiet`);
    } finally {
      console.warn = warn;
      console.error = error;
      engine!.stopLimitWatch();
    }
  }
});

test("the events lost: the watch looks every 10 s until they are back, says so once each way, then is quiet again", async () => {
  await settled();
  const said: string[] = [];
  const { warn, log } = console;
  console.warn = (...a: unknown[]) => void said.push(a.join(" "));
  console.log = (...a: unknown[]) => void said.push(a.join(" "));
  try {
    events.lose("inotify gone");
    assert.equal(await looksOver(MIN), MIN / LIMIT_TICK_MS);
    events.rearm();
    // One look to catch up on what the lost events missed, then none.
    assert.equal(await looksOver(MIN), 1);
    assert.equal(await looksOver(10 * MIN), 0);
  } finally {
    console.warn = warn;
    console.log = log;
  }
  assert.deepEqual(
    said.filter((l) => l.includes("restart limit watch")),
    [
      "[project-services] restart limit watch: service unit events stopped (inotify gone); it looks every 10 s until they are back",
      "[project-services] restart limit watch: service unit events are back (armed again); it looks at each start and end again",
    ],
  );
});

test("a running unit outside the watched slice is never told: the watch keeps its 10 s tick for it", async () => {
  events.covers = (u) => u !== unit;
  await settled();
  assert.equal(await looksOver(10 * MIN), (10 * MIN) / LIMIT_TICK_MS);
});
