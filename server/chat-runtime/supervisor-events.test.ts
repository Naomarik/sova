import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import type { UnitStatus } from "../project-services/drivers";
import { UNIT_LOOK_DELAY_MS, type UnitWatchFactory, type UnitWatchHandlers } from "../project-services/unit-watch";
import { FakeDriver } from "./fake-driver";
import { ChatSupervisor, RECONCILE_MS, type ChatDeath, type SupervisorDeps } from "./supervisor";

/**
 * The chat supervisor's watch on the chat units' events (§app.chat-processes/supervision; unit-watch.ts, here a
 * stand-in): idle chats cost no pass and no ask of the service manager; a chat's end comes with its unit's event; an
 * idle close comes at its own deadline; with the events lost the watch polls again until they are back. Every
 * timer and wait on one fake clock.
 */

process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "sova-chat-supervisor-events-"));
after(() => rmSync(process.env.PI_CODING_AGENT_DIR!, { recursive: true, force: true }));

const S = 1_000;
const MIN = 60 * S;
const IDLE_MS = 30 * MIN;
let dir: string;
let clock: number;
let timers: { at: number; seq: number; fn: () => void }[];
let seq: number;
beforeEach(() => {
  dir = mkdtempSync(join(process.env.PI_CODING_AGENT_DIR!, "t-"));
  clock = 1_000_000;
  timers = [];
  seq = 0;
});

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};
/** Run the clock `ms`: each timer at its own time, and what it started settles before the clock moves on. */
async function run(ms: number): Promise<void> {
  const end = clock + ms;
  for (;;) {
    const due = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
    if (!due) break;
    timers = timers.filter((x) => x !== due);
    clock = Math.max(clock, due.at);
    due.fn();
    await flush();
  }
  clock = end;
}
const timer = (ms: number, fn: () => void) => {
  const x = { at: clock + ms, seq: seq++, fn };
  timers.push(x);
  return () => void (timers = timers.filter((y) => y !== x));
};

/** A driver whose units' processes read as running chats in their own cgroups (`/proc`), and that counts its asks. */
class ProcDriver extends FakeDriver {
  asks = 0;
  override async status(unit: string): Promise<UnitStatus> {
    this.asks++;
    return super.status(unit);
  }
  override owns(unit: string, pid: number) {
    const st = this.table.get(unit)?.status;
    return !!st && st.state === "active" && st.pid === pid;
  }
  alive(pid: number) {
    return [...this.table.values()].some((u) => u.status.state === "active" && u.status.pid === pid);
  }
}

/** The chat units' events, as the slice watch tells them. */
class Events {
  h: UnitWatchHandlers | null = null;
  armed = true;
  covers: (unit: string) => boolean = () => true;
  readonly factory: UnitWatchFactory = (h) => {
    this.h = h;
    const self = this;
    return {
      get armed() {
        return self.armed;
      },
      covers: (u) => self.covers(u),
      close: () => void (self.h = null),
    };
  };
  tell(units: string[]) {
    this.h?.onChange(units);
  }
  lose() {
    this.armed = false;
    this.h?.onArmed?.(false, "inotify gone");
  }
  rearm() {
    this.armed = true;
    this.h?.onArmed?.(true, "armed again");
  }
}

function make(extra: Partial<SupervisorDeps> = {}, withEvents = true) {
  const driver = new ProcDriver();
  const events = new Events();
  const deaths: ChatDeath[] = [];
  const drains: string[] = [];
  const lines: string[] = [];
  const sup = new ChatSupervisor({
    driver,
    epoch: 7,
    launch: () => ({ argv: ["/opt/bun/bun", "server/chat-runtime/main.ts"], env: {} }),
    onDeath: (d) => void deaths.push(d),
    drain: async (id) => {
      drains.push(id);
      return { ok: false };
    },
    registryDir: () => join(dir, "registry"),
    deathsFile: () => join(dir, "deaths.jsonl"),
    envFile: (unit) => join(dir, "env", `${unit}.env`),
    socketPath: (id) => `/s/${id}.sock`,
    unitPrefix: "sova-chat-test01-",
    idleMs: IDLE_MS,
    isChatProcess: (pid) => driver.alive(pid),
    platform: "linux",
    now: () => clock,
    sleep: async (ms) => void (clock += ms),
    timer,
    log: (l) => void lines.push(l),
    ...(withEvents ? { unitWatch: events.factory } : {}),
    ...extra,
  });
  return { sup, driver, events, deaths, drains, lines };
}

const chats = ["c1", "c2", "c3"].map((chatId) => ({ chatId, sessionPath: `/s/${chatId}.jsonl`, cwd: "/w" }));

test("idle chats on the units' events: no pass and no ask of the service manager for 20 minutes; on the 2 s poll, one ask per chat every 30 s", async () => {
  for (const withEvents of [true, false]) {
    const { sup, driver } = make({}, withEvents);
    for (const c of chats) await sup.start(c);
    sup.watch(2 * S);
    // The first pass after the watch starts (each chat asked once under the events, if any) is behind us.
    await run(MIN);
    const asks = driver.asks;
    await run(20 * MIN);
    assert.equal(driver.asks - asks, withEvents ? 0 : chats.length * ((20 * MIN) / RECONCILE_MS), withEvents ? "events" : "poll");
    if (withEvents) assert.equal(timers.length, 0, "nothing planned: the next pass comes with an event");
    sup.detach();
    timers = [];
  }
});

test("a chat process that dies is reported once, UNIT_LOOK_DELAY_MS after its unit's end is told; another prefix's unit wakes nothing", async () => {
  const { sup, driver, events, deaths } = make();
  for (const c of chats) {
    await sup.start(c);
    sup.noteConnected(c.chatId);
  }
  sup.watch(2 * S);
  await run(MIN);
  const asks = driver.asks;
  events.tell(["sova-chat-other9-x"]);
  await run(MIN);
  assert.equal(driver.asks, asks, "nothing looked at");
  const unit = sup.record("c2")!.unit;
  driver.die(unit, ["Main process exited, code=killed, status=9/KILL"]);
  events.tell([unit]);
  await run(UNIT_LOOK_DELAY_MS - 1);
  assert.equal(deaths.length, 0);
  await run(1);
  assert.deepEqual(
    deaths.map((d) => [d.chatId, d.cause, d.signal]),
    [["c2", "crashed", "KILL"]],
  );
  // Asked about the dead one only: the others still read as running chats in their units.
  assert.equal(driver.asks - asks, 1);
  assert.deepEqual(
    sup.list().map((r) => r.chatId),
    ["c1", "c3"],
  );
  sup.detach();
});

test("an idle chat's close comes at its 30 minutes, with no pass before", async () => {
  const { sup, driver, drains } = make();
  await sup.start(chats[0]!);
  sup.watch(2 * S);
  await run(MIN);
  const asks = driver.asks;
  sup.noteIdle("c1", true, clock);
  await run(IDLE_MS - 1);
  assert.deepEqual(drains, []);
  assert.equal(driver.asks, asks, "no pass before its deadline");
  await run(1);
  assert.deepEqual(drains, ["c1"], "asked to drain at its 30 minutes");
  sup.detach();
});

test("the events lost: the watch polls every 2 s until they are back, says so once each way, then asks each chat once and is quiet again", async () => {
  const { sup, driver, events, lines } = make();
  for (const c of chats) await sup.start(c);
  sup.watch(2 * S);
  await run(MIN);
  events.lose();
  let asks = driver.asks;
  await run(2 * MIN);
  assert.equal(driver.asks - asks, chats.length * ((2 * MIN) / RECONCILE_MS), "the poll's slow reconcile: one ask per chat every 30 s");
  events.rearm();
  asks = driver.asks;
  await run(MIN);
  assert.equal(driver.asks - asks, chats.length, "each chat asked once under the events");
  asks = driver.asks;
  await run(20 * MIN);
  assert.equal(driver.asks, asks);
  assert.deepEqual(
    lines.filter((l) => l.startsWith("watch:")),
    ["watch: chat unit events stopped (inotify gone); it looks every 2 s until they are back", "watch: chat unit events are back (armed again); it runs on them again"],
  );
  sup.detach();
});

test("a chat in a unit the events don't cover is polled every 2 s, and asked about every 30 s", async () => {
  const { sup, driver, events } = make();
  for (const c of chats) await sup.start(c);
  events.covers = (u) => u !== sup.record("c1")!.unit;
  sup.watch(2 * S);
  await run(MIN);
  const asks = driver.asks;
  await run(10 * MIN);
  assert.equal(driver.asks - asks, (10 * MIN) / RECONCILE_MS);
  sup.detach();
});

test("on the poll (no unit events), the watch runs only while a chat is tracked: none, no timer and no pass; a start brings it back, the last chat's end stops it", async () => {
  const { sup, driver } = make({}, false);
  sup.watch(2 * S);
  await run(10 * MIN);
  assert.equal(timers.length, 0, "no chat: nothing planned");
  assert.equal(driver.asks, 0);
  await sup.start(chats[0]!);
  sup.noteConnected("c1");
  const asks = driver.asks;
  await run(MIN);
  assert.equal(driver.asks - asks, MIN / RECONCILE_MS, "polled while it runs: one ask every 30 s");
  await sup.stop("c1");
  assert.equal(timers.length, 0, "its end stops the poll");
  const after = driver.asks;
  await run(10 * MIN);
  assert.equal(driver.asks, after);
  sup.detach();
});

test("a 30-day idle timeout chunks its timer at 2^31 - 1 ms, does no work before 30 days, and drains cleanly at 30 days", async () => {
  const MAX_TIMER_MS = 2 ** 31 - 1;
  const idleMs = 30 * 24 * 60 * 60 * 1000;
  const seenMs: number[] = [];
  const { sup, driver, drains } = make({
    idleMs,
    timer: (ms, fn) => {
      seenMs.push(ms);
      return timer(ms, fn);
    },
  });
  await sup.start(chats[0]!);
  sup.watch(2 * S);
  await run(MIN);
  const asks = driver.asks;
  sup.noteIdle("c1", true, clock);
  await run(idleMs - 1);
  assert.deepEqual(drains, [], "no drain before 30 days");
  assert.equal(driver.asks, asks, "no extra driver asks before 30 days");
  assert.ok(seenMs.includes(MAX_TIMER_MS), "chunked at MAX_TIMER_MS");
  assert.ok(seenMs.every((ms) => ms <= MAX_TIMER_MS), `timer delays must stay <= ${MAX_TIMER_MS}: ${seenMs.join(", ")}`);
  await run(1);
  assert.deepEqual(drains, ["c1"], "idle drain fires cleanly at 30 days");
  assert.ok(seenMs.every((ms) => ms <= MAX_TIMER_MS), `timer delays must stay <= ${MAX_TIMER_MS}: ${seenMs.join(", ")}`);
  sup.detach();
});
