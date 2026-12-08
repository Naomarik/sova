// The job keeper follows running jobs by events, never by re-reading the store (§app.background-jobs/end-card,
// /limits): one pass over the store at start; afterwards a record another process writes is heard by its
// folder's watch, a job's end by its cgroup's `cgroup.events`, the 24-hour limit by a timer. With no job
// running it reads, writes and checks nothing. In-process: the watches are real (a scratch store, a
// scratch file standing in for each cgroup's `cgroup.events`), no unit is started.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { JOB_TIME_LIMIT_MS, readSessionJobs, writeJob, type JobRecord } from "../pi-config/extensions/subagents/job-store.ts";
import { readWakeRecords } from "../pi-config/extensions/subagents/wake-store.ts";
import { JOB_SAFETY_MS, JobKeeper, realWatch, stopJob, type WatchFn } from "./background-jobs";
import { idleCounters } from "./idle-readout";
import { scratchRoot } from "./test-scratch";

const job = (o: Partial<JobRecord> = {}): JobRecord => ({ v: 1, id: "j1", sessionId: "S", path: "/s.jsonl", kind: "kept", command: "make lab > lab.log &", cwd: "/w", unit: "u.scope", driver: "systemd", startedAt: Date.now(), bootId: "boot-a", output: "/w/lab.log", ...o });

/** Wait for `ok` with a generous deadline (an event, not the clock). */
async function until(ok: () => boolean, what: string, ms = 5_000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** A keeper over a scratch store, with real watches; a job is alive while its stand-in cgroup says populated 1. */
function rig(o: { watch?: WatchFn } = {}) {
  const root = scratchRoot("bgjobs-follow-");
  const dir = join(root, "jobs");
  const wakes = join(root, "wakes");
  const cgroups = join(root, "cg");
  mkdirSync(cgroups, { recursive: true });
  const changed: string[] = [];
  const stopped: string[] = [];
  const alive: JobRecord[] = [];
  /** A cgroup stand-in: its `cgroup.events` file, populated or not. */
  const cgroup = (name: string, populated = true) => {
    const cg = join(cgroups, name);
    mkdirSync(cg, { recursive: true });
    writeFileSync(join(cg, "cgroup.events"), `populated ${populated ? 1 : 0}\nfrozen 0\n`);
    return cg;
  };
  const empty = (cg: string) => writeFileSync(join(cg, "cgroup.events"), "populated 0\nfrozen 0\n");
  const keeper = new JobKeeper({
    dir,
    wakeDir: wakes,
    now: Date.now,
    bootId: () => "boot-a",
    alive: async (j) => {
      alive.push(j);
      if (!j.cgroup) return true;
      try {
        return readFileSync(join(j.cgroup, "cgroup.events"), "utf8").includes("populated 1");
      } catch {
        return false;
      }
    },
    exit: () => null,
    stopUnit: async (j) => void stopped.push(j.id),
    stateFile: join(dir, ".keeper"),
    log: () => {},
    watch: o.watch ?? realWatch,
    changed: (path) => void changed.push(path),
    tickMs: 60_000,
  });
  const items = () => readWakeRecords(wakes).flatMap((r) => r.items.map((i) => `${r.source}:${i.id}`));
  const ended = (sid: string, id: string) => readSessionJobs(dir, sid).find((j) => j.id === id)?.ended;
  return { root, dir, keeper, changed, stopped, alive, cgroup, empty, items, ended };
}

describe("background jobs: followed by events", () => {
  it("one pass over the store at start; finished jobs are never read again, and with no job running nothing is checked or written", async () => {
    const r = rig();
    // A history of finished jobs across many chats, as a long-used store has.
    for (let c = 0; c < 20; c++) for (let i = 1; i <= 5; i++) writeJob(r.dir, job({ sessionId: `C${c}`, path: `/c${c}.jsonl`, id: `j${i}`, ended: { at: 1, how: "exited", card: "wake" } }));
    await r.keeper.start();
    const counted = idleCounters();
    assert.deepEqual(r.keeper.stats, { storePasses: 1, recordReads: 0, sweeps: 1, stateWrites: 0, watchFailures: 0 });
    assert.deepEqual(r.keeper.following(), { jobs: 0, folders: 20, polled: 0, safetyMs: 0, pollMs: 0 }, "every chat's folder watched; no timer");
    // Checks asked for by hand (a Stop's) read no record and write no `.keeper`.
    for (let i = 0; i < 5; i++) await r.keeper.tick();
    assert.deepEqual(r.keeper.stats, { storePasses: 1, recordReads: 0, sweeps: 6, stateWrites: 0, watchFailures: 0 });
    // A wake card another process marks delivered (`j1.card`) is not a record: nothing is read.
    writeFileSync(join(r.dir, "C3", "j1.card"), "sent\n");
    await new Promise((res) => setTimeout(res, 100)); // after the write that would set off a read
    assert.equal(r.keeper.stats.recordReads, 0);
    const now = idleCounters();
    assert.deepEqual([now.timers["jobs keeper"], now.reads["job records"]], [counted.timers["jobs keeper"], counted.reads["job records"]], "the idle read-out's counts stay flat");
    r.keeper.stop();
  });

  it("a job kept by a chat's own process in a folder with only finished jobs is heard, its row told, and its end wakes the chat at once", async () => {
    const r = rig();
    writeJob(r.dir, job({ id: "j1", ended: { at: 1, how: "exited", card: "none" } }));
    await r.keeper.start();
    assert.equal(r.keeper.following().jobs, 0);
    const cg = r.cgroup("j2");
    writeJob(r.dir, job({ id: "j2", cgroup: cg }));
    await until(() => r.keeper.following().jobs === 1, "the new job followed");
    assert.deepEqual(r.changed, ["/s.jsonl"], "its chat's row moves");
    assert.deepEqual([r.keeper.following().safetyMs, r.keeper.following().pollMs], [JOB_SAFETY_MS, 0], "its end is an event: only the slow safety check besides");
    const before = r.keeper.stats.sweeps;
    r.empty(cg);
    await until(() => r.ended("S", "j2") !== undefined, "the end recorded");
    assert.equal(r.ended("S", "j2")!.how, "exited");
    assert.deepEqual(r.items(), ["jobs:j2"], "a jobs wake item is published");
    assert.ok(r.keeper.stats.sweeps - before <= 2, "one check per end, however many events it made");
    await until(() => r.changed.length === 2, "the row told again");
    assert.deepEqual(r.keeper.following(), { jobs: 0, folders: 1, polled: 0, safetyMs: 0, pollMs: 0 }, "nothing left to check");
    r.keeper.stop();
  });

  it("a new chat's folder is watched as it appears, and a job in it is followed", async () => {
    const r = rig();
    await r.keeper.start();
    writeJob(r.dir, job({ sessionId: "N", path: "/n.jsonl", cgroup: r.cgroup("n1") }));
    await until(() => r.keeper.following().jobs === 1, "the job in a new folder followed");
    assert.equal(r.keeper.following().folders, 1);
    assert.deepEqual(r.changed, ["/n.jsonl"]);
    r.keeper.stop();
  });

  it("a Stop's record is kept current, so the end is a quiet note, not a wake", async () => {
    const r = rig();
    const cg = r.cgroup("s1");
    writeJob(r.dir, job({ cgroup: cg }));
    await r.keeper.start();
    await stopJob("S", "j1", "stop", { dir: r.dir, stopUnit: async () => r.empty(cg) });
    await until(() => r.ended("S", "j1") !== undefined, "the stopped job's end");
    assert.equal(r.ended("S", "j1")!.card, "note");
    assert.deepEqual(r.items(), []);
    r.keeper.stop();
  });

  it("a job's end recorded by another writer while its cgroup is still watched leaves the count by its folder's watch, with no check", async () => {
    const r = rig();
    writeJob(r.dir, job({ cgroup: r.cgroup("o1") }));
    await r.keeper.start();
    const sweeps = r.keeper.stats.sweeps;
    writeJob(r.dir, job({ cgroup: join(r.root, "cg", "o1"), ended: { at: Date.now(), how: "exited", card: "wake" } }));
    await until(() => r.keeper.following().jobs === 0, "the ended record heard");
    assert.equal(r.keeper.stats.sweeps, sweeps, "no check ran");
    assert.deepEqual(r.changed, ["/s.jsonl"], "its row moves");
    r.keeper.stop();
  });

  it("a job whose end no event tells (no cgroup) is checked at the old tick; the check stops with its last such job", async () => {
    const r = rig();
    writeJob(r.dir, job({ cgroup: undefined }));
    await r.keeper.start();
    assert.equal(r.keeper.following().pollMs, 60_000, "tickMs");
    writeJob(r.dir, job({ ended: { at: Date.now(), how: "stopped", card: "note" } }));
    await until(() => r.keeper.following().jobs === 0, "its end, written elsewhere, heard");
    assert.deepEqual([r.keeper.following().safetyMs, r.keeper.following().pollMs], [0, 0]);
    r.keeper.stop();
  });

  it("a deleted chat's folder: its jobs are no longer followed", async () => {
    const r = rig();
    writeJob(r.dir, job({ cgroup: r.cgroup("d1") }));
    await r.keeper.start();
    assert.equal(r.keeper.following().jobs, 1);
    rmSync(join(r.dir, "S"), { recursive: true, force: true });
    await until(() => r.keeper.following().jobs === 0 && r.keeper.following().folders === 0, "the folder forgotten");
    assert.deepEqual([r.keeper.following().safetyMs, r.keeper.following().pollMs], [0, 0]);
    r.keeper.stop();
  });

  it("the 24-hour limit is a timer: the job is stopped at its limit with no check asked", async () => {
    const r = rig();
    writeJob(r.dir, job({ cgroup: r.cgroup("l1"), startedAt: Date.now() - JOB_TIME_LIMIT_MS + 150 }));
    await r.keeper.start();
    assert.deepEqual(r.stopped, [], "not before its 24 hours");
    await until(() => r.stopped.length > 0, "the limit's stop");
    assert.deepEqual(r.stopped, ["j1"]);
    r.keeper.stop();
  });

  it("`.keeper` holds when the running jobs were last known alive: written by a check or a stop while jobs run, never with none", async () => {
    const r = rig();
    await r.keeper.start();
    r.keeper.stop();
    assert.equal(r.keeper.stats.stateWrites, 0, "no job: nothing to date");
    const s = rig();
    writeJob(s.dir, job({ cgroup: s.cgroup("k1") }));
    await s.keeper.start();
    assert.equal(s.keeper.stats.stateWrites, 1);
    const t = Date.now();
    s.keeper.stop();
    assert.equal(s.keeper.stats.stateWrites, 2);
    assert.ok(Number(readFileSync(join(s.dir, ".keeper"), "utf8")) >= t, "the stop's time");
  });

  it("a folder whose watch can't be set is polled, it alone, until a watch is set again; its jobs are still heard", async () => {
    const refuse = new Set<string>();
    const watch: WatchFn = (path, on, lost) => (refuse.has(path) ? null : realWatch(path, on, lost));
    const r = rig({ watch });
    writeJob(r.dir, job({ sessionId: "A", path: "/a.jsonl", ended: { at: 1, how: "exited", card: "none" } }));
    writeJob(r.dir, job({ sessionId: "B", path: "/b.jsonl", ended: { at: 1, how: "exited", card: "none" } }));
    refuse.add(join(r.dir, "A"));
    await r.keeper.start();
    assert.deepEqual(r.keeper.following(), { jobs: 0, folders: 1, polled: 1, safetyMs: 0, pollMs: 60_000 });
    assert.equal(r.keeper.stats.watchFailures, 1);
    // A job kept in it is found by the poll.
    writeJob(r.dir, job({ sessionId: "A", path: "/a.jsonl", id: "j2", cgroup: r.cgroup("a2") }));
    const reads = r.keeper.stats.recordReads;
    await r.keeper.pollNow();
    assert.equal(r.keeper.following().jobs, 1);
    assert.equal(r.keeper.stats.recordReads - reads, 2, "the polled folder alone is read");
    // The watch can be set again: no more polling.
    refuse.clear();
    await r.keeper.pollNow();
    assert.deepEqual(r.keeper.following(), { jobs: 1, folders: 2, polled: 0, safetyMs: JOB_SAFETY_MS, pollMs: 0 });
    r.keeper.stop();
  });

  it("a watch that fails later: its folder is polled from then on, and watched again when it can be", async () => {
    const losers = new Map<string, () => void>();
    const watch: WatchFn = (path, on, lost) => {
      losers.set(path, lost);
      return realWatch(path, on, lost);
    };
    const r = rig({ watch });
    writeJob(r.dir, job({ ended: { at: 1, how: "exited", card: "none" } }));
    await r.keeper.start();
    losers.get(join(r.dir, "S"))!();
    assert.deepEqual([r.keeper.following().polled, r.keeper.following().pollMs], [1, 60_000]);
    await r.keeper.pollNow();
    assert.deepEqual([r.keeper.following().folders, r.keeper.following().polled, r.keeper.following().pollMs], [1, 0, 0]);
    // The store's own watch lost: its listing is polled, and a new chat's folder found by it.
    losers.get(r.dir)!();
    assert.equal(r.keeper.following().pollMs, 60_000);
    writeJob(r.dir, job({ sessionId: "N", path: "/n.jsonl", cgroup: r.cgroup("n2") }));
    await r.keeper.pollNow();
    assert.equal(r.keeper.following().jobs, 1);
    r.keeper.stop();
  });

  it("a job whose cgroup can't be watched is checked at the old tick, it alone; the others only by their events", async () => {
    const refuse = new Set<string>();
    const watch: WatchFn = (path, on, lost) => (refuse.has(path) ? null : realWatch(path, on, lost));
    const r = rig({ watch });
    const a = r.cgroup("w1");
    const b = r.cgroup("w2");
    refuse.add(join(b, "cgroup.events"));
    writeJob(r.dir, job({ id: "j1", cgroup: a }));
    writeJob(r.dir, job({ id: "j2", cgroup: b }));
    await r.keeper.start();
    assert.equal(r.keeper.following().pollMs, 60_000);
    r.alive.length = 0;
    await r.keeper.pollNow();
    assert.deepEqual(r.alive.map((j) => j.id), ["j2"], "the poll checks only the job no event follows");
    r.empty(b);
    await r.keeper.pollNow();
    assert.equal(r.ended("S", "j2")?.how, "exited");
    assert.deepEqual([r.keeper.following().jobs, r.keeper.following().pollMs], [1, 0], "polling stops with its job");
    r.keeper.stop();
  });

  it("a keeper with no watches (checked by hand) reads the store whole at each check, as before", async () => {
    const root = scratchRoot("bgjobs-nowatch-");
    const dir = join(root, "jobs");
    const k = new JobKeeper({ dir, wakeDir: null, now: Date.now, bootId: () => "boot-a", alive: async () => false, exit: () => null, stopUnit: async () => {}, stateFile: join(root, "k"), log: () => {} });
    await k.start();
    writeJob(dir, job());
    await k.tick();
    assert.equal(readSessionJobs(dir, "S")[0]!.ended?.how, "exited", "a record written after the start is read and its end recorded");
    assert.equal(k.stats.storePasses, 2);
  });
});
