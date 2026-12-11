// Run: pnpm test server/live.test.ts
// A throwaway PI_CODING_AGENT_DIR; ~/.pi is never read or written.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-live-test-"));
after(() => rmSync(agentDir, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths
const liveDir = join(agentDir, "sessions", "live");
mkdirSync(liveDir, { recursive: true });

const { addOwnPid, isOwnPid, readLiveRecords, readLive, readOwnLiveRecords } = await import("./live");
const { LIVE_SCHEMA_VERSION, parseLiveDetails, parseLiveOwner } = await import("./live-record");

// The sessions extension's public examples, read as data (Sova imports nothing from pi-config).
const examplesDir = join(import.meta.dirname, "..", "pi-config", "extensions", "sessions", "public", "examples");
const example = (name: string): any => JSON.parse(readFileSync(join(examplesDir, name), "utf8"));
/** Every file in the live folder with its bytes and stamp: what a reader must leave as it was. */
const folderState = () =>
  readdirSync(liveDir)
    .sort()
    .map((n) => {
      const st = statSync(join(liveDir, n), { bigint: true });
      return `${n}:${st.ino}:${st.mtimeNs}:${st.ctimeNs}:${readFileSync(join(liveDir, n), "utf8")}`;
    });

const record = (sessionFile: string, status: string, pid = process.ppid) => JSON.stringify({ v: 1, session: { pid, sessionFile, status: "active" }, presence: { status }, heartbeat: Date.now() });

test("a record is parsed again whenever it changes, by rename or in place, and leaves with its file", () => {
  const a = join(agentDir, "sessions", "a.jsonl");
  writeFileSync(join(liveDir, "p1-a.json"), record(a, "idle"));
  assert.equal(readLive().get(a)?.status, "idle");
  assert.equal(readLive().get(a)?.status, "idle", "unchanged, the same answer");
  // A heartbeat: written to a dotfile, renamed over the record.
  writeFileSync(join(liveDir, ".p1-a.json.tmp"), record(a, "busy"));
  renameSync(join(liveDir, ".p1-a.json.tmp"), join(liveDir, "p1-a.json"));
  assert.equal(readLive().get(a)?.status, "busy", "a rename is seen at once");
  writeFileSync(join(liveDir, "p1-a.json"), record(a, "waiting-for-you"));
  assert.equal(readLive().get(a)?.status, "waiting-for-you", "an in-place rewrite is seen at once");
  rmSync(join(liveDir, "p1-a.json"));
  assert.equal(readLive().get(a), undefined, "a removed record is gone");
});

test("a malformed record is skipped until it changes; dead pids and our own pid are filtered on every call", () => {
  const b = join(agentDir, "sessions", "b.jsonl");
  writeFileSync(join(liveDir, "p2-b.json"), "{ half");
  assert.equal(readLiveRecords().length, 0);
  writeFileSync(join(liveDir, "p2-b.json"), record(b, "idle"));
  assert.equal(readLiveRecords().length, 1, "fixed, it is read");
  writeFileSync(join(liveDir, "p3-own.json"), record(b, "idle", process.pid));
  assert.equal(readLiveRecords().length, 1, "our own records are left out by default");
  assert.equal(readLiveRecords({ includeOwn: true }).length, 2);
  writeFileSync(join(liveDir, "p4-dead.json"), record(b, "idle", 2 ** 22 + 12345));
  assert.equal(readLiveRecords({ includeOwn: true }).length, 2, "a dead pid never counts");
  for (const f of ["p2-b.json", "p3-own.json", "p4-dead.json"]) rmSync(join(liveDir, f));
});

test("own records are those of every process hosting this server's chats, not only this one", () => {
  const c = join(agentDir, "sessions", "c.jsonl");
  // process.ppid stands in for a chat this server hosts in a process of its own: alive, not this pid.
  writeFileSync(join(liveDir, "p5-c.json"), record(c, "idle"));
  assert.equal(isOwnPid(process.pid), true, "this process always hosts");
  assert.equal(isOwnPid(process.ppid), false);
  assert.equal(readLive().get(c)?.status, "idle", "another process's record reads as another writer");
  assert.equal(readOwnLiveRecords().has(c), false);
  const remove = addOwnPid(process.ppid);
  assert.equal(readLive().get(c), undefined, "a hosted chat's process is never an outside writer");
  assert.equal(readOwnLiveRecords().get(c)?.pid, process.ppid, "its record is this server's own");
  remove();
  assert.equal(readLive().get(c)?.status, "idle", "gone from the set, it is a writer again");
  rmSync(join(liveDir, "p5-c.json"));
});

test("every public example parses: its owner and its details", () => {
  const names = readdirSync(examplesDir).filter((n) => n.endsWith(".json"));
  assert.deepEqual(names.sort(), ["legacy.json", "v1.json", "v2.json"], "the examples this test knows; a new one is read here too");
  for (const name of names) {
    const raw = example(name);
    assert.deepEqual(parseLiveOwner(raw), { pid: raw.session.pid, sessionFile: raw.session.sessionFile ?? null }, name);
    const details = parseLiveDetails(raw);
    assert.ok(details.ok, `${name}: ${details.ok ? "" : details.why}`);
    assert.equal(details.value.heartbeat, raw.heartbeat, name);
  }
  assert.equal(example("v2.json").schemaVersion, LIVE_SCHEMA_VERSION, "the newest example is the newest version this reader supports");
});

test("the owner is read leniently, the details strictly", () => {
  const v2 = example("v2.json");
  for (const pid of [0, -1, 1.5, "48213", null]) assert.equal(parseLiveOwner({ ...v2, session: { ...v2.session, pid } }), null, `pid ${JSON.stringify(pid)} names no owner`);
  assert.equal(parseLiveOwner({ session: { pid: 7, sessionFile: "" } })?.sessionFile, null, "an empty transcript path names none");
  assert.deepEqual(parseLiveOwner({ v: 9, session: { pid: 7 } }), { pid: 7, sessionFile: null }, "an owner with nothing else is still an owner");
  const why = (raw: unknown) => {
    const d = parseLiveDetails(raw);
    return d.ok ? null : d;
  };
  assert.equal(why({ ...v2, schemaVersion: LIVE_SCHEMA_VERSION + 1 })?.newer, true, "a newer schemaVersion is refused as newer");
  for (const bad of [{ ...v2, v: 2 }, { ...v2, schemaVersion: "2" }, { ...v2, schemaVersion: 0 }, { ...v2, v: undefined }, { ...v2, session: [] }, [v2], null])
    assert.ok(why(bad) && !why(bad)?.newer, `refused, not as newer: ${JSON.stringify(bad)?.slice(0, 60)}`);
  const d = parseLiveDetails({ ...v2, presence: "busy" });
  assert.ok(d.ok && !("presence" in d.value), "a malformed presence is dropped by itself");
});

test("a record a newer writer saved still marks its transcript live, with no details; the folder is left as it was", () => {
  const h = join(agentDir, "sessions", "h.jsonl");
  const v2 = example("v2.json");
  const at = (schemaVersion: number) => JSON.stringify({ ...v2, schemaVersion, heartbeat: Date.now(), session: { ...v2.session, pid: process.ppid, sessionFile: h } });
  writeFileSync(join(liveDir, "p10-h.json"), at(LIVE_SCHEMA_VERSION));
  assert.deepEqual(readLive().get(h), { pid: process.ppid, status: "Running: edit", mode: "tui", workers: { working: 1, total: 3 }, outline: v2.presence.outline, activity: { state: "working", since: v2.presence.activity.since, lastAssistantAt: v2.presence.activity.lastAssistantAt } }, "the supported version is read in full");
  writeFileSync(join(liveDir, "p10-h.json"), at(LIVE_SCHEMA_VERSION + 1));
  const before = folderState();
  assert.deepEqual(readLive().get(h), { pid: process.ppid, status: "unknown", mode: null }, "still a TUI's, nothing else trusted");
  const [raw] = readLiveRecords().filter((r) => r.sessionFile === h);
  assert.deepEqual(raw?.rec, { session: { pid: process.ppid, sessionFile: h } }, "consumers see only the owner");
  assert.deepEqual(folderState(), before, "nothing in the folder moved, changed or went");
  rmSync(join(liveDir, "p10-h.json"));
});

test("a record with no readable owner is skipped and left in place; it is read again once it changes", () => {
  const i = join(agentDir, "sessions", "i.jsonl");
  const bad = ["\u0000\u0001garbage", "[]", JSON.stringify({ v: 1, session: { pid: "x", sessionFile: i } })];
  for (const [n, bytes] of bad.entries()) writeFileSync(join(liveDir, `p11-${n}.json`), bytes);
  const before = folderState();
  assert.equal(readLiveRecords({ includeOwn: true }).length, 0);
  assert.equal(readLive().size, 0);
  assert.deepEqual(folderState(), before, "nothing in the folder moved, changed or went");
  writeFileSync(join(liveDir, "p11-2.json"), record(i, "idle"));
  assert.equal(readLive().get(i)?.status, "idle", "once rewritten with an owner, it is read");
  for (const n of bad.keys()) rmSync(join(liveDir, `p11-${n}.json`));
});

const settle = () => new Promise((r) => setTimeout(r, 80)); // past the folder's settle window
async function eventually(check: () => boolean, ms = 2_000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return true;
    await new Promise((r) => setTimeout(r, 5));
  }
  return check();
}

test("callers share one listing while the folder is unchanged; a rename, a new record or a removal is seen at once", async () => {
  const live = await import("./live");
  const d = join(agentDir, "sessions", "d.jsonl");
  writeFileSync(join(liveDir, "p6-d.json"), record(d, "idle"));
  await settle();
  readLiveRecords();
  const before = live.liveListings;
  for (let i = 0; i < 20; i++) {
    assert.equal(readLive().get(d)?.status, "idle");
    readOwnLiveRecords();
    readLiveRecords({ includeOwn: true });
  }
  assert.equal(live.liveListings, before, "sixty reads of a settled folder list it no more");
  writeFileSync(join(liveDir, ".p6-d.json.tmp"), record(d, "busy"));
  renameSync(join(liveDir, ".p6-d.json.tmp"), join(liveDir, "p6-d.json"));
  assert.equal(readLive().get(d)?.status, "busy", "a heartbeat's rename is seen in the same tick");
  await settle();
  const e = join(agentDir, "sessions", "e.jsonl");
  writeFileSync(join(liveDir, "p7-e.json"), record(e, "idle"));
  assert.equal(readLive().get(e)?.status, "idle", "a new record is seen in the same tick");
  await settle();
  rmSync(join(liveDir, "p7-e.json"));
  assert.equal(readLive().get(e), undefined, "a removed record is gone in the same tick");
  rmSync(join(liveDir, "p6-d.json"));
});

test("an in-place rewrite of a settled folder is seen once its watch reports it", async () => {
  const f = join(agentDir, "sessions", "f.jsonl");
  writeFileSync(join(liveDir, "p8-f.json"), record(f, "idle"));
  await settle();
  assert.equal(readLive().get(f)?.status, "idle");
  writeFileSync(join(liveDir, "p8-f.json"), record(f, "waiting-for-you"));
  // Well under VIEW_MAX_AGE_MS: the watch clears the view, not its age.
  const { VIEW_MAX_AGE_MS } = await import("./live");
  const t0 = Date.now();
  assert.ok(await eventually(() => readLive().get(f)?.status === "waiting-for-you", VIEW_MAX_AGE_MS / 4), "the rewrite reaches readers");
  assert.ok(Date.now() - t0 < VIEW_MAX_AGE_MS / 4, "seen by the watch's event, long before the view would age out");
  rmSync(join(liveDir, "p8-f.json"));
});

test("a heartbeat the watch names is read alone: no listing of the folder, one read of its own record", async () => {
  const live = await import("./live");
  const h = join(agentDir, "sessions", "h.jsonl");
  const other = join(agentDir, "sessions", "h2.jsonl");
  writeFileSync(join(liveDir, "p12-h.json"), record(h, "idle"));
  writeFileSync(join(liveDir, "p13-h2.json"), record(other, "idle"));
  await settle();
  readLiveRecords();
  const before = live.liveListings;
  for (const status of ["busy", "idle", "waiting-for-you"]) {
    writeFileSync(join(liveDir, ".p12-h.json.tmp"), record(h, status));
    renameSync(join(liveDir, ".p12-h.json.tmp"), join(liveDir, "p12-h.json"));
    // Past the record's settle window, so the event (the trigger every reader waits on) has named it.
    await settle();
    assert.equal(readLive().get(h)?.status, status, `the ${status} heartbeat is read`);
    assert.equal(readLive().get(other)?.status, "idle", "the other record stands");
  }
  assert.equal(live.liveListings, before, "three heartbeats list the folder no more");
  rmSync(join(liveDir, "p12-h.json"));
  rmSync(join(liveDir, "p13-h2.json"));
  await settle();
  assert.equal(readLive().get(h), undefined, "a removal the watch names is gone");
});

test("a heartbeat read the moment the watch names it is read alone, and again once its stamp can be trusted", async () => {
  const live = await import("./live");
  const h = join(agentDir, "sessions", "y.jsonl");
  writeFileSync(join(liveDir, "p14-y.json"), record(h, "idle"));
  await settle();
  readLiveRecords();
  const before = live.liveListings;
  for (const status of ["busy", "idle"]) {
    writeFileSync(join(liveDir, ".p14-y.json.tmp"), record(h, status));
    renameSync(join(liveDir, ".p14-y.json.tmp"), join(liveDir, "p14-y.json"));
    // As soon as the watch names it (the trigger every reader waits on): well inside the record's settle window.
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(readLive().get(h)?.status, status, `the ${status} heartbeat is read at once`);
    assert.equal(readLive().get(h)?.status, status, "and read again while its stamp is young");
    await settle();
    assert.equal(readLive().get(h)?.status, status, "and still, once settled");
  }
  assert.equal(live.liveListings, before, "a young record is never a reason to list the folder");
  rmSync(join(liveDir, "p14-y.json"));
  await settle();
});

test("the own-pid filter applies on each call to a shared listing", async () => {
  const g = join(agentDir, "sessions", "g.jsonl");
  writeFileSync(join(liveDir, "p9-g.json"), record(g, "idle"));
  await settle();
  assert.equal(readLive().get(g)?.status, "idle");
  const remove = addOwnPid(process.ppid);
  assert.equal(readLive().get(g), undefined, "the own-pid filter applies to the shared listing");
  assert.equal(readLiveRecords({ includeOwn: true }).length, 1);
  remove();
  rmSync(join(liveDir, "p9-g.json"));
});

test("each heartbeat is read once, alone; the signature signs only its own record and moves only when what it signs does", async () => {
  const live = await import("./live");
  const feed = await import("./session-feed-watch");
  const { idleCounters } = await import("./idle-readout");
  const reads = () => idleCounters().reads["live records"]?.count ?? 0;
  const files = [0, 1, 2, 3, 4].map((n) => join(agentDir, "sessions", `sig-${n}.jsonl`));
  files.forEach((f, n) => writeFileSync(join(liveDir, `p20-${n}.json`), record(f, "idle")));
  await settle();
  readLiveRecords();
  let sig = feed.liveSignature();
  const listed = live.liveListings;
  const beat = async (status: string) => {
    writeFileSync(join(liveDir, ".p20-0.json.tmp"), record(files[0]!, status));
    renameSync(join(liveDir, ".p20-0.json.tmp"), join(liveDir, "p20-0.json"));
    await settle(); // the event has named it, as for the feed watch's check 200 ms after it
    const r0 = reads();
    const s0 = feed.livePartsSigned;
    const next = feed.liveSignature();
    // Every reader after it shares that read.
    readLive();
    readOwnLiveRecords();
    assert.equal(feed.liveSignature(), next, "unchanged without a write");
    return { reads: reads() - r0, signed: feed.livePartsSigned - s0, moved: next !== sig, next };
  };
  for (const status of ["idle", "idle", "busy", "busy", "idle"]) {
    const was = readLive().get(files[0]!)?.status;
    const b = await beat(status);
    assert.equal(b.reads, 1, `a ${status} heartbeat is read once`);
    assert.equal(b.signed, 1, "only the written record is signed again");
    assert.equal(b.moved, was !== status, `the signature moves only when the status does (${was} → ${status})`);
    sig = b.next;
  }
  assert.equal(live.liveListings, listed, "heartbeats list the folder no more");
  for (let n = 0; n < files.length; n++) rmSync(join(liveDir, `p20-${n}.json`));
  await settle();
  assert.equal(readLiveRecords().filter((r) => files.includes(r.sessionFile ?? "")).length, 0, "removals the watch names are gone");
});

test("an aged view compares the folder's names only: the records it holds are not read again", async () => {
  const live = await import("./live");
  const { idleCounters } = await import("./idle-readout");
  const reads = () => idleCounters().reads["live records"]?.count ?? 0;
  const a = join(agentDir, "sessions", "age-a.jsonl");
  writeFileSync(join(liveDir, "p21-a.json"), record(a, "idle"));
  await settle();
  assert.equal(readLive().get(a)?.status, "idle");
  const r0 = reads();
  const l0 = live.liveListings;
  live.ageLiveViewForTest();
  assert.equal(readLive().get(a)?.status, "idle");
  assert.equal(live.liveListings, l0 + 1, "one look at the names");
  assert.equal(reads(), r0, "no record read again");
  assert.equal(readLive().get(a)?.status, "idle");
  assert.equal(live.liveListings, l0 + 1, "and the view stands again for a while");
  rmSync(join(liveDir, "p21-a.json"));
  await settle();
  assert.equal(readLive().get(a), undefined);
});

test("a read in a write's own turn catches up with it: counted as a catch-up (at most two), never as the folder's listing", async () => {
  const live = await import("./live");
  const f = join(agentDir, "sessions", "catch.jsonl");
  const beat = (status: string) => {
    writeFileSync(join(liveDir, ".p23-c.json.tmp"), record(f, status));
    renameSync(join(liveDir, ".p23-c.json.tmp"), join(liveDir, "p23-c.json"));
  };
  beat("idle");
  await settle();
  readLive();
  const l0 = live.liveListings;
  const c0 = live.liveCatchUps;
  beat("busy");
  assert.equal(readLive().get(f)?.status, "busy", "seen in the write's own turn");
  await settle();
  assert.equal(readLive().get(f)?.status, "busy");
  assert.equal(live.liveListings, l0, "not the folder's listing");
  const n = live.liveCatchUps - c0;
  assert.ok(n >= 1 && n <= 2, `one catch-up, or two when the folder was too young to keep (${n})`);
  rmSync(join(liveDir, "p23-c.json"));
  await settle();
});

test("a record added while another heartbeats is seen at once, even when the watch drops its event", async () => {
  const live = await import("./live");
  const beating = join(agentDir, "sessions", "beat.jsonl");
  const opened = join(agentDir, "sessions", "opened.jsonl");
  const beat = (status: string) => {
    writeFileSync(join(liveDir, ".p30-beat.json.tmp"), record(beating, status));
    renameSync(join(liveDir, ".p30-beat.json.tmp"), join(liveDir, "p30-beat.json"));
  };
  beat("idle");
  await settle();
  assert.equal(readLive().get(beating)?.status, "idle");
  const l0 = live.liveListings;
  const n0 = live.liveNameChecks;
  // A terminal opens a session just after the other chat's heartbeat; the watch names the heartbeat but drops the
  // new record's event (Bun can drop an event that follows another by a few ms).
  live.dropLiveEventsForTest((name) => name === "p30-opened.json");
  try {
    beat("busy");
    writeFileSync(join(liveDir, "p30-opened.json"), record(opened, "idle"));
    await settle(); // the heartbeat's event has named it; the new record's never comes
    assert.equal(readLive().get(beating)?.status, "busy", "the heartbeat the watch named is read");
    assert.equal(readLive().get(opened)?.status, "idle", "the new record is seen by the same call, not when the view ages out");
    assert.equal(live.liveListings, l0, "no listing of the folder, periodic or full");
    assert.equal(live.liveNameChecks, n0 + 1, "one look at the folder's names, counted apart");
    // Removed, its event dropped too, while the other beats again: gone at once.
    rmSync(join(liveDir, "p30-opened.json"));
    beat("idle");
    await settle();
    assert.equal(readLive().get(beating)?.status, "idle");
    assert.equal(readLive().get(opened), undefined, "a removal whose event was dropped is gone at once");
  } finally {
    live.dropLiveEventsForTest(null);
  }
  rmSync(join(liveDir, "p30-beat.json"));
  await settle();
});

test("a look at the folder's names made while its stamp is young is made again by each call until the stamp has settled", async () => {
  const live = await import("./live");
  const f = join(agentDir, "sessions", "young.jsonl");
  const name = "p31-young.json";
  let named = 0;
  const beat = (status: string) => {
    writeFileSync(join(liveDir, `.${name}.tmp`), record(f, status));
    renameSync(join(liveDir, `.${name}.tmp`), join(liveDir, name));
    return Date.now();
  };
  beat("idle");
  await settle();
  readLive();
  // Every event is delivered; this only notes when the heartbeat's has come, the moment a reader would act on it.
  live.dropLiveEventsForTest((n) => (n === name && named++, false));
  try {
    // Tried again when this machine took the folder's whole settle window to deliver the event (rare, under load).
    for (let tries = 0; ; tries++) {
      const before = named;
      const at = beat(tries % 2 ? "idle" : "busy");
      assert.ok(await eventually(() => named > before), "the watch names the heartbeat");
      const n0 = live.liveNameChecks;
      readLive();
      const n1 = live.liveNameChecks;
      readLive();
      const n2 = live.liveNameChecks;
      if (Date.now() - at >= 40) {
        assert.ok(tries < 5, "the event came within the settle window at least once in five tries");
        await settle();
        readLive();
        continue;
      }
      assert.equal(n1, n0 + 1, "the folder's stamp moved: one look at its names");
      assert.equal(n2, n0 + 2, "its stamp as it was, but too young to vouch for: looked at again");
      await settle();
      readLive();
      assert.equal(live.liveNameChecks, n0 + 3, "once more, now settled");
      readLive();
      assert.equal(live.liveNameChecks, n0 + 3, "then no more");
      break;
    }
  } finally {
    live.dropLiveEventsForTest(null);
  }
  rmSync(join(liveDir, name));
  await settle();
});

test("a record rewritten while the view ages, its event dropped, is read by the names check's call, not served stale", async () => {
  const live = await import("./live");
  const f = join(agentDir, "sessions", "aged.jsonl");
  const name = "p32-aged.json";
  const beat = (status: string) => {
    writeFileSync(join(liveDir, `.${name}.tmp`), record(f, status));
    renameSync(join(liveDir, `.${name}.tmp`), join(liveDir, name));
  };
  beat("idle");
  await settle();
  assert.equal(readLive().get(f)?.status, "idle");
  live.dropLiveEventsForTest((n) => n === name);
  try {
    beat("busy");
    await settle(); // its event never comes; the folder's stamp has moved
    live.ageLiveViewForTest();
    assert.equal(readLive().get(f)?.status, "busy", "the folder moved with nothing named: read, not vouched for by the names alone");
  } finally {
    live.dropLiveEventsForTest(null);
  }
  rmSync(join(liveDir, name));
  await settle();
});
