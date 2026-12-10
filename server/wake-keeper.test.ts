import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { publishWakes, readWakeRecords, wakesCancelledBefore } from "../pi-config/extensions/subagents/wake-store.ts";
import { cancelChatWakes } from "./wake-keeper-live";
import { chatEndedUntold, CONFIRM_MS, LEAD_MS, onChatEndedUntold, TRY_GAPS_MS, WAKE_HOMES_PASS_MS, WakeHomes, WakeKeeper, wakeRecordsOf, type WakeKeeperDeps, type WakeWorker } from "./wake-keeper";
import { idleCounters } from "./idle-readout";

const PATH = "/sessions/chat.jsonl";

function rig(o: Partial<WakeKeeperDeps> = {}, files?: { dir: string; triesFile: string }) {
  const root = mkdtempSync(join(tmpdir(), "wake-keeper-"));
  const where = files ?? { dir: join(root, "wake"), triesFile: join(root, "wake", "keeper", "tries.json") };
  const r = {
    now: 1_000_000,
    calls: [] as string[],
    running: new Set<string>(),
    summaries: new Map<string, { archived: boolean; live: boolean } | null>(),
    workers: new Map<string, WakeWorker>(),
    openFails: false,
    onOpen: undefined as undefined | ((path: string) => void | Promise<void>),
    root,
    ...where,
  };
  const deps: WakeKeeperDeps = {
    ...where,
    now: () => r.now,
    summary: async (p) => (r.summaries.has(p) ? r.summaries.get(p)! : { archived: false, live: false }),
    running: (p) => r.running.has(p),
    worker: (id) => r.workers.get(id),
    open: async (p) => {
      r.calls.push(`open ${p}`);
      await r.onOpen?.(p);
      if (r.openFails) throw new Error("no start");
    },
    resumeWorker: async (id) => void r.calls.push(`resume ${id}`),
    log: () => {},
    ...o,
  };
  return { ...r, r, deps, keeper: new WakeKeeper(deps), cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

const put = (dir: string, items: { id: string; at: number }[], o: { id?: string; path?: string; source?: string; now?: number } = {}) =>
  publishWakes({ dir, sessionId: o.id ?? "chat", path: o.path ?? PATH }, o.source ?? "nudges", items, o.now ?? 0);
const opens = (calls: string[]) => calls.filter((c) => c.startsWith("open")).length;

test("a shut-down chat is started just before its nudge is due, not sooner; a tick after that starts nothing more", async () => {
  const t = rig();
  put(t.dir, [{ id: "n1", at: t.r.now + LEAD_MS + 5000 }]);
  await t.keeper.tick();
  assert.equal(opens(t.r.calls), 0, "too early");
  t.r.now += 5000;
  await t.keeper.tick();
  assert.equal(opens(t.r.calls), 1);
  await t.keeper.tick();
  assert.equal(opens(t.r.calls), 1, "within the chat's time to fire");
  assert.equal(readWakeRecords(t.dir).length, 1, "and its record is not judged before that time is up");
  t.cleanup();
});

test("single start per chat: two sources due at once and overlapping sweeps start it once", async () => {
  const t = rig();
  put(t.dir, [{ id: "n1", at: t.r.now }, { id: "n2", at: t.r.now }]);
  put(t.dir, [{ id: "ag_01:n1", at: t.r.now }], { source: "team" });
  let release!: () => void;
  t.r.onOpen = () => new Promise<void>((done) => (release = done));
  const first = t.keeper.tick();
  while (!release) await new Promise((r) => setImmediate(r));
  await t.keeper.tick(); // a second sweep while the start is in flight
  release();
  await first;
  await t.keeper.tick();
  assert.equal(opens(t.r.calls), 1);
  t.cleanup();
});

test("catch-up goes one chat at a time, the longest overdue first", async () => {
  const t = rig();
  put(t.dir, [{ id: "n1", at: t.r.now - 100 }], { id: "b", path: "/b.jsonl" });
  put(t.dir, [{ id: "n1", at: t.r.now - 900 }], { id: "a", path: "/a.jsonl" });
  let inFlight = 0;
  let most = 0;
  t.r.onOpen = async () => {
    most = Math.max(most, ++inFlight);
    await new Promise((r) => setImmediate(r));
    inFlight--;
  };
  await t.keeper.tick();
  assert.deepEqual(t.r.calls, ["open /a.jsonl", "open /b.jsonl"]);
  assert.equal(most, 1);
  t.cleanup();
});

test("left alone: a running chat and a chat open in a terminal, with no try spent", async () => {
  const t = rig();
  put(t.dir, [{ id: "n1", at: t.r.now - 1000 }]);
  t.r.running.add(PATH);
  for (let i = 0; i < 5; i++) {
    await t.keeper.tick();
    t.r.now += 10 * 60_000;
  }
  t.r.running.clear();
  t.r.summaries.set(PATH, { archived: false, live: true });
  for (let i = 0; i < 5; i++) {
    await t.keeper.tick();
    t.r.now += 10 * 60_000;
  }
  assert.equal(opens(t.r.calls), 0);
  assert.equal(readWakeRecords(t.dir).length, 1);
  t.r.summaries.delete(PATH);
  await t.keeper.tick();
  assert.equal(opens(t.r.calls), 1, "free to start once it isn't");
  t.cleanup();
});

test("an archived chat is never started, and its record goes; so does a chat whose file is gone", async () => {
  const t = rig();
  put(t.dir, [{ id: "n1", at: t.r.now }]);
  put(t.dir, [{ id: "n1", at: t.r.now }], { id: "gone", path: "/gone.jsonl" });
  t.r.summaries.set(PATH, { archived: true, live: false });
  t.r.summaries.set("/gone.jsonl", null);
  await t.keeper.tick();
  assert.equal(opens(t.r.calls), 0);
  assert.deepEqual(readWakeRecords(t.dir), []);
  t.cleanup();
});

test("a chat that can't start: 3 tries with growing gaps, then the nudge waits for the next open", async () => {
  const t = rig();
  put(t.dir, [{ id: "n1", at: t.r.now }]);
  t.r.openFails = true;
  const at: number[] = [];
  const start = t.r.now;
  t.r.onOpen = () => void at.push(t.r.now - start);
  for (let i = 0; i < 200; i++) {
    await t.keeper.tick();
    t.r.now += 10_000;
  }
  assert.equal(at.length, 3);
  assert.ok(at[1]! - at[0]! >= TRY_GAPS_MS[0]!);
  assert.ok(at[2]! - at[1]! >= TRY_GAPS_MS[1]!);
  assert.ok(TRY_GAPS_MS[1]! > TRY_GAPS_MS[0]!, "the gaps grow");
  assert.equal(readWakeRecords(t.dir).length, 1, "still pending");
  t.cleanup();
});

test("a chat that starts and doesn't fire is a failed try, bounded the same, and a restart of Sova doesn't reset it", async () => {
  const t = rig();
  // Its extension publishes at each start (a live record, the nudge still in it), and never fires.
  put(t.dir, [{ id: "n1", at: t.r.now }]);
  t.r.onOpen = () => put(t.dir, [{ id: "n1", at: 1_000_000 }], { now: t.r.now });
  for (let i = 0; i < 30; i++) {
    await t.keeper.tick();
    t.r.now += 10_000;
  }
  assert.equal(opens(t.r.calls), 2, "two tries so far");
  const next = rig({}, { dir: t.dir, triesFile: t.triesFile });
  next.r.now = t.r.now;
  next.r.onOpen = () => put(t.dir, [{ id: "n1", at: 1_000_000 }], { now: next.r.now });
  for (let i = 0; i < 200; i++) {
    await next.keeper.tick();
    next.r.now += 10_000;
  }
  assert.equal(opens(next.r.calls), 1, "one try left, however long it runs");
  assert.equal(readWakeRecords(t.dir).length, 1, "the nudge waits for the next open");
  // Delivered at that open: its tries go with it, and the next nudge has its own.
  next.r.onOpen = undefined;
  put(t.dir, [], {});
  put(t.dir, [{ id: "n2", at: next.r.now }]);
  await next.keeper.tick();
  await next.keeper.tick();
  assert.equal(opens(next.r.calls), 2);
  t.cleanup();
  next.cleanup();
});

test("a given-up item doesn't hold back a later one: the later item starts its own count of tries", async () => {
  const t = rig();
  // A comes due; each start republishes it (a live record) and never delivers it.
  put(t.dir, [{ id: "a", at: t.r.now }]);
  t.r.onOpen = () => put(t.dir, [{ id: "a", at: 1_000_000 }], { now: t.r.now });
  for (let i = 0; i < 200; i++) {
    await t.keeper.tick();
    t.r.now += 10_000;
  }
  assert.equal(opens(t.r.calls), 3, "A had its 3 tries and waits for the user's open");
  // B comes due later, published with a fresh syncedAt; A is still in the record.
  const items = () => [{ id: "a", at: 1_000_000 }, { id: "b", at: t.r.now }];
  put(t.dir, items(), { now: t.r.now });
  t.r.onOpen = () => put(t.dir, items(), { now: t.r.now });
  await t.keeper.tick();
  assert.equal(opens(t.r.calls), 4, "B brings the chat back");
  for (let i = 0; i < 200; i++) {
    await t.keeper.tick();
    t.r.now += 10_000;
  }
  assert.equal(opens(t.r.calls), 6, "B has its own 3 tries, and A none more");
  assert.equal(readWakeRecords(t.dir).length, 1, "both still wait for the next open");
  t.cleanup();
});

test("a due record for a chat with no such nudge costs one start and goes, past two idle cycles", async () => {
  const t = rig();
  put(t.dir, [{ id: "n1", at: t.r.now }]);
  t.r.onOpen = () => put(t.dir, [], {}); // the chat rebuilds from its branch and publishes nothing
  for (let i = 0; i < 400; i++) {
    await t.keeper.tick();
    t.r.now += 10_000;
  }
  assert.equal(opens(t.r.calls), 1);
  assert.deepEqual(readWakeRecords(t.dir), []);
  t.cleanup();
});

test("a chat that starts and never publishes (the extension off) doesn't know the record: it goes", async () => {
  const t = rig();
  put(t.dir, [{ id: "n1", at: t.r.now }]);
  await t.keeper.tick();
  t.r.now += CONFIRM_MS + 1000;
  await t.keeper.tick();
  assert.equal(opens(t.r.calls), 1);
  assert.deepEqual(readWakeRecords(t.dir), []);
  assert.equal(existsSync(t.dir), true);
  t.cleanup();
});

test("a worker comes back through its parent: the parent starts, then the worker; only then does the keeper count on a fire", async () => {
  const t = rig();
  const worker: WakeWorker = { parentPath: "/parent.jsonl", parentSessionId: "p", workerId: "ag_01", running: false };
  t.r.workers.set("w", worker);
  put(t.dir, [{ id: "n1", at: t.r.now }], { id: "w", path: "/worker.jsonl" });
  await t.keeper.tick();
  assert.deepEqual(t.r.calls, ["open /parent.jsonl", "resume w"]);
  t.cleanup();
});

test("a worker's nudge stays through a failed resume, bounded; a running worker needs nothing", async () => {
  let resumes = 0;
  const t = rig({
    resumeWorker: async () => {
      resumes++;
      throw new Error("no such worker");
    },
  });
  t.r.workers.set("w", { parentPath: "/parent.jsonl", parentSessionId: "p", workerId: "ag_01", running: false });
  put(t.dir, [{ id: "n1", at: t.r.now }], { id: "w", path: "/worker.jsonl" });
  for (let i = 0; i < 100; i++) {
    await t.keeper.tick();
    t.r.now += 10_000;
  }
  assert.equal(resumes, 3);
  assert.equal(readWakeRecords(t.dir).length, 1, "never dropped because its worker wasn't running");

  const up = rig();
  up.r.workers.set("w", { parentPath: "/parent.jsonl", parentSessionId: "p", workerId: "ag_01", running: true });
  put(up.dir, [{ id: "n1", at: up.r.now }], { id: "w", path: "/worker.jsonl" });
  await up.keeper.tick();
  assert.deepEqual(up.r.calls, []);
  t.cleanup();
  up.cleanup();
});

test("a worker's record goes when it was stopped on purpose or its parent is archived; a parent in a terminal is left alone", async () => {
  const t = rig();
  t.r.workers.set("killed", { parentPath: "/parent.jsonl", parentSessionId: "p", workerId: "ag_01", running: false, ended: "killed" });
  t.r.workers.set("orphan", { parentPath: "/archived.jsonl", parentSessionId: "q", workerId: "ag_02", running: false });
  t.r.workers.set("tui", { parentPath: "/tui.jsonl", parentSessionId: "r", workerId: "ag_03", running: false });
  t.r.summaries.set("/archived.jsonl", { archived: true, live: false });
  t.r.summaries.set("/tui.jsonl", { archived: false, live: true });
  for (const id of ["killed", "orphan", "tui"]) put(t.dir, [{ id: "n1", at: t.r.now }], { id, path: `/${id}.jsonl` });
  await t.keeper.tick();
  assert.deepEqual(t.r.calls, []);
  assert.deepEqual(readWakeRecords(t.dir).map((r) => r.sessionId), ["tui"]);
  t.cleanup();
});

test("any source's item works the same: the keeper knows nothing of nudges", async () => {
  const t = rig();
  put(t.dir, [{ id: "job-7", at: t.r.now }], { source: "job-card" });
  t.r.onOpen = () => put(t.dir, [], { source: "job-card" });
  await t.keeper.tick();
  assert.equal(opens(t.r.calls), 1);
  assert.deepEqual(readWakeRecords(t.dir), []);
  t.cleanup();
});

test("archiving cancels for good, its workers' nudges with it, ended workers included", () => {
  const t = rig();
  put(t.dir, [{ id: "n1", at: 5 }], { id: "chat" });
  put(t.dir, [{ id: "n1", at: 5 }], { id: "w1", path: "/w1.jsonl" });
  put(t.dir, [{ id: "n1", at: 5 }], { id: "other", path: "/other.jsonl" });
  cancelChatWakes("chat", 777, t.dir, () => ["w1"]);
  assert.deepEqual(readWakeRecords(t.dir).map((r) => r.sessionId), ["other"]);
  assert.equal(wakesCancelledBefore(t.dir, "chat"), 777);
  assert.equal(wakesCancelledBefore(t.dir, "w1"), 777);
  assert.equal(wakesCancelledBefore(t.dir, "other"), 0);
  t.cleanup();
});

test("a wakes folder is read again only when it changed: a record published, replaced or removed; a missing one costs nothing to parse", async () => {
  const root = mkdtempSync(join(tmpdir(), "sova-wake-memo-"));
  try {
    const dir = join(root, "wakes");
    const reads = () => idleCounters().reads["wake records"]?.count ?? 0;
    const settle = () => new Promise((r) => setTimeout(r, 80));
    const r0 = reads();
    assert.deepEqual(wakeRecordsOf(dir), [], "missing: none");
    assert.equal(reads(), r0, "and nothing read");
    const store = { dir, sessionId: "chat", path: PATH };
    publishWakes(store, "nudges", [{ id: "a", at: 1 }], 0);
    await settle();
    assert.deepEqual(wakeRecordsOf(dir).map((r) => r.items.map((i) => i.id)), [["a"]]);
    const r1 = reads();
    for (let i = 0; i < 3; i++) assert.deepEqual(wakeRecordsOf(dir), readWakeRecords(dir), "unchanged: the same records");
    assert.equal(reads(), r1, "an unchanged folder is not read again");
    publishWakes(store, "nudges", [{ id: "b", at: 2 }], 0);
    await settle();
    assert.deepEqual(wakeRecordsOf(dir).map((r) => r.items.map((i) => i.id)), [["b"]], "a replaced record is read");
    publishWakes(store, "nudges", [], 0);
    await settle();
    assert.deepEqual(wakeRecordsOf(dir), [], "a removed one is gone");
    publishWakes(store, "nudges", [{ id: "c", at: 3 }], 0);
    assert.deepEqual(wakeRecordsOf(dir).map((r) => r.items.map((i) => i.id)), [["c"]], "read at once after its write");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("homes with no wakes cost nothing per tick: one counted pass, then only folders known to hold wakes; a wake written in any home still fires on time", async () => {
  const { mkdirSync } = await import("node:fs");
  const t = rig();
  const homesRoot = join(t.root, "homes");
  const homes = Array.from({ length: 200 }, (_, i) => join(homesRoot, `h${i}`));
  for (const h of homes) mkdirSync(join(h, "sessions"), { recursive: true });
  let stats = 0;
  const exists = (dir: string) => {
    stats++;
    return existsSync(dir);
  };
  const index = new WakeHomes({ stateDir: () => t.dir, homes: () => homes, homeOf: (p) => (p.startsWith(homesRoot + "/") ? join(homesRoot, p.slice(homesRoot.length + 1).split("/")[0]!) : null), now: () => t.r.now, exists });
  const keeper = new WakeKeeper({ ...t.deps, dirs: () => index.dirs() });
  await keeper.tick();
  assert.equal(stats, homes.length, "the first tick walks every home once");
  stats = 0;
  for (let i = 0; i < 5; i++) {
    t.r.now += 10_000;
    await keeper.tick();
  }
  assert.equal(stats, 0, "later ticks walk no home: the cost doesn't grow with the chats");
  // A chat in home 137 schedules a nudge and settles: its event names its session file.
  const home = homes[137]!;
  const path = join(home, "sessions", "c.jsonl");
  put(join(home, "wakes"), [{ id: "n1", at: t.r.now + 1000 }], { path, id: "c137" });
  index.note(path);
  assert.equal(stats, 1, "one stat for the chat that told");
  t.r.now += 1000;
  await keeper.tick();
  assert.deepEqual(t.r.calls, [`open ${path}`], "its wake fires on time");
  // A chat whose process died: the death tells of its home (chat-host's died → chatEndedUntold), no pass.
  const crashed = homes[99]!;
  const crashedPath = join(crashed, "sessions", "x.jsonl");
  put(join(crashed, "wakes"), [{ id: "nx", at: t.r.now + 1000 }], { path: crashedPath, id: "c99" });
  const off = onChatEndedUntold((p) => index.note(p));
  chatEndedUntold(crashedPath);
  off();
  t.r.now += 1000;
  await keeper.tick();
  assert.ok(t.r.calls.includes(`open ${crashedPath}`), "a crashed chat's wake fires on time");
  // One nothing told of: found by the next full pass, which is counted.
  const other = homes[42]!;
  put(join(other, "wakes"), [{ id: "n2", at: t.r.now + WAKE_HOMES_PASS_MS }], { path: join(other, "sessions", "d.jsonl"), id: "c42" });
  const passes = () => idleCounters().timers["wake keeper sweep"] ?? 0;
  const p0 = passes();
  t.r.now += WAKE_HOMES_PASS_MS;
  await keeper.tick();
  assert.equal(passes(), p0 + 1, "the safety pass is counted");
  assert.ok(t.r.calls.includes(`open ${join(other, "sessions", "d.jsonl")}`), "and finds it");
  // One this process wrote (a background job's end card for a closed chat): followed at once, no pass, no event.
  const third = homes[7]!;
  const thirdPath = join(third, "sessions", "e.jsonl");
  put(join(third, "wakes"), [{ id: "n3", at: t.r.now + 1000 }], { path: thirdPath, id: "c7" });
  index.follow(join(third, "wakes"));
  t.r.now += 1000;
  await keeper.tick();
  assert.ok(t.r.calls.includes(`open ${thirdPath}`), "a folder this process wrote fires on time");
  t.cleanup();
});

test("an empty wakes folder is skipped while no process of its home runs; a write any chat tells of, Sova's own, or one by a running chat that tells nothing (older code) still fires on time", async () => {
  const { mkdirSync } = await import("node:fs");
  const t = rig();
  const homesRoot = join(t.root, "homes");
  const homes = Array.from({ length: 30 }, (_, i) => join(homesRoot, `h${i}`));
  for (const h of homes) mkdirSync(join(h, "wakes"), { recursive: true }); // each has a folder, none a record
  const busy = new Set<string>();
  const homeOf = (p: string) => (p.startsWith(homesRoot + "/") ? join(homesRoot, p.slice(homesRoot.length + 1).split("/")[0]!) : null);
  const index = new WakeHomes({ stateDir: () => t.dir, homes: () => homes, homeOf, now: () => t.r.now, busy: () => busy });
  const keeper = new WakeKeeper({ ...t.deps, dirs: () => index.dirs(), swept: (d, n) => index.swept(d, n) });
  const checks = () => idleCounters().reads["wake folders checked"]?.count ?? 0;
  const tick = async () => {
    const c0 = checks();
    await keeper.tick();
    return checks() - c0;
  };
  // A running chat's home (its process may be on older code, which tells nothing of a write).
  const runningHome = homes[3]!;
  busy.add(join(runningHome, "wakes"));
  assert.equal(await tick(), homes.length + 1, "the pass's tick reads every home's folder once, and the state root's");
  for (let i = 0; i < 3; i++) {
    t.r.now += 10_000;
    assert.equal(await tick(), 2, "then only the state root's and the running chat's home: the empty idle folders cost nothing");
  }
  // The running chat writes a nudge and tells nothing: found at the next tick, as today.
  const runningPath = join(runningHome, "sessions", "r.jsonl");
  put(join(runningHome, "wakes"), [{ id: "r1", at: t.r.now + LEAD_MS + 10_000 }], { path: runningPath, id: "c3" });
  busy.clear(); // then its process ends, unheard (no close, no death told)
  t.r.now += 10_000;
  await keeper.tick();
  assert.deepEqual(t.r.calls, [`open ${runningPath}`], "its nudge fires on time");

  // A chat of a skipped home starts (a process on older code): its folder is followed again at the next tick.
  const oldHome = homes[11]!;
  const oldPath = join(oldHome, "sessions", "o.jsonl");
  busy.add(join(oldHome, "wakes"));
  t.r.now += 10_000;
  await keeper.tick();
  put(join(oldHome, "wakes"), [{ id: "o1", at: t.r.now + 1000 }], { path: oldPath, id: "c11" });
  busy.clear();
  t.r.now += 1000;
  await keeper.tick();
  assert.ok(t.r.calls.includes(`open ${oldPath}`), "an older chat's silent write in a skipped home fires on time");

  // A chat that tells of its write (its wakes event, a settle, a close): followed at once.
  const toldHome = homes[20]!;
  const toldPath = join(toldHome, "sessions", "n.jsonl");
  put(join(toldHome, "wakes"), [{ id: "n1", at: t.r.now + 1000 }], { path: toldPath, id: "c20" });
  index.note(toldPath);
  t.r.now += 1000;
  await keeper.tick();
  assert.ok(t.r.calls.includes(`open ${toldPath}`), "a told write in a skipped home fires on time");

  // Sova's own write (a background job's end card): followed at once.
  const jobHome = homes[25]!;
  const jobPath = join(jobHome, "sessions", "j.jsonl");
  put(join(jobHome, "wakes"), [{ id: "j1", at: t.r.now + 1000 }], { path: jobPath, id: "c25" });
  index.follow(join(jobHome, "wakes"));
  t.r.now += 1000;
  await keeper.tick();
  assert.ok(t.r.calls.includes(`open ${jobPath}`), "Sova's own write in a skipped home fires on time");
  t.cleanup();
});

test("with no way to tell which homes have a process, no wakes folder is ever skipped", async () => {
  const { mkdirSync } = await import("node:fs");
  const t = rig();
  const homes = Array.from({ length: 5 }, (_, i) => join(t.root, "homes", `h${i}`));
  for (const h of homes) mkdirSync(join(h, "wakes"), { recursive: true });
  const index = new WakeHomes({ stateDir: () => t.dir, homes: () => homes, homeOf: () => null, now: () => t.r.now });
  const keeper = new WakeKeeper({ ...t.deps, dirs: () => index.dirs(), swept: (d, n) => index.swept(d, n) });
  await keeper.tick();
  t.r.now += 10_000;
  assert.equal(index.dirs().length, homes.length + 1, "every folder still followed");
  t.cleanup();
});
