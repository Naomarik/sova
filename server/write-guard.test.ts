// Run: npx tsx --test server/write-guard.test.ts
// The recent-write guard across a server restart: the stat a runtime verified as its own is
// persisted, so the next process opens the file it was just writing; any other change still
// refuses; a TUI-live session refuses whatever was recorded.
// Throwaway PI_CODING_AGENT_DIR in the OS temp dir; ~/.pi is never read or written.
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const agentDir = realpathSync(mkdtempSync(join(tmpdir(), "sova-write-guard-test-")));
// A hosted runtime can still write here after after() ran (pi's catalogs, usage cache): exit is last.
process.on("exit", () => rmSync(agentDir, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths
const sessionsDir = join(agentDir, "sessions", "--tmp-write-guard--");
const liveDir = join(agentDir, "sessions", "live");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(liveDir, { recursive: true });

const { ForeignWriteGuard, markOwned, markOwnedStat, ownedWriteReading, recentForeignWriteAgeSec, setOwnedLockForTest } = await import("./write-guard");
const { canonicalPath } = await import("./paths");
const { acquireChat, BusyError } = await import("./chat-manager");

after(() => rmSync(agentDir, { recursive: true, force: true }));

const line = (id: string) => `${JSON.stringify({ type: "message", id, parentId: null, message: { role: "user", content: "x" } })}\n`;
let n = 0;
function session(): string {
  const path = canonicalPath(join(sessionsDir, `2026-09-24T00-00-0${n}-000Z_s${n++}.jsonl`));
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id: `s${n}`, timestamp: new Date().toISOString(), cwd: "/tmp" })}\n`);
  return path;
}

/** One runtime's view: the guard over the file, knowing the ids its SessionManager wrote. */
function runtime(path: string) {
  const ours = new Set<string>();
  const guard = new ForeignWriteGuard(path, (id) => ours.has(id));
  return {
    write(id: string) {
      ours.add(id);
      appendFileSync(path, line(id));
    },
    /** What ChatSession does on each guard tick and at dispose. */
    record(): string | null {
      const reason = guard.check();
      const v = guard.verified();
      if (!reason && v) markOwnedStat(path, v);
      return reason;
    },
    guard,
  };
}

test("a file our previous process verified and left unchanged opens after a restart", () => {
  const path = session();
  const r = runtime(path);
  r.write("a1");
  r.write("a2");
  assert.notEqual(recentForeignWriteAgeSec(path), null, "unrecorded: read as a recent foreign write, as before");
  assert.equal(r.record(), null);
  // The record is on disk, not in this process: a restarted server reads the same file.
  const owned = JSON.parse(readFileSync(join(agentDir, "sova", "owned-writes.json"), "utf8"));
  assert.ok(owned[path], "persisted under the state root");
  assert.equal(recentForeignWriteAgeSec(path), null, "ours and unchanged: no refusal");
});

test("an append after our last verified write refuses, whoever made it", () => {
  const path = session();
  const r = runtime(path);
  r.write("b1");
  r.record();
  assert.equal(recentForeignWriteAgeSec(path), null);
  appendFileSync(path, line("foreign-1")); // another process, after the stat we recorded
  const age = recentForeignWriteAgeSec(path);
  assert.equal(typeof age, "number", "size and mtime moved: refused");
});

test("a foreign line the guard catches records nothing, so it can't be laundered into ours", () => {
  const path = session();
  const r = runtime(path);
  r.write("c1");
  appendFileSync(path, line("foreign-2"));
  assert.match(r.record() ?? "", /another process/);
  assert.notEqual(recentForeignWriteAgeSec(path), null);
});

test("a line still mid-write is not verified: nothing is recorded until it completes", () => {
  const path = session();
  const r = runtime(path);
  r.write("d1");
  appendFileSync(path, '{"type":"message","id":"d2"'); // no newline yet
  assert.equal(r.guard.check(), null, "not judged while incomplete");
  assert.equal(r.guard.verified(), null);
  assert.notEqual(recentForeignWriteAgeSec(path), null);
});

test("a TUI-live session is refused even when its file is recorded as ours", async () => {
  const path = session();
  const r = runtime(path);
  r.write("e1");
  r.record();
  assert.equal(recentForeignWriteAgeSec(path), null);
  // process.ppid: an alive pid that isn't this process, so the live registry counts it.
  writeFileSync(join(liveDir, `p${process.ppid}-tui.json`), JSON.stringify({
    heartbeat: Date.now(), session: { sessionFile: path, pid: process.ppid, mode: "tui", status: "idle" }, presence: { status: "idle" },
  }));
  await assert.rejects(acquireChat(path), (err: unknown) => err instanceof BusyError && /open in another pi process/.test(String((err as Error).message)));
  await assert.rejects(acquireChat(path, true), BusyError, "force never helps against a TUI");
});

test("owned writes are recorded under a lock: a dead writer's lock is cleared, another process's record is kept", () => {
  const owned = join(agentDir, "sova", "owned-writes.json");
  const lock = `${owned}.lock`;
  const a = session();
  const b = session();
  writeFileSync(a, "x\n");
  writeFileSync(b, "y\n");
  markOwnedStat(a, { size: 2, mtimeMs: 1 });
  // A chat process recorded b meanwhile (the file changed under this process).
  const now = JSON.parse(readFileSync(owned, "utf8"));
  writeFileSync(owned, JSON.stringify({ ...now, [b]: { size: 2, mtimeMs: 2, at: Date.now() } }));
  // …and died holding the lock: older than a record ever takes.
  writeFileSync(lock, "");
  utimesSync(lock, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  markOwnedStat(a, { size: 3, mtimeMs: 3 });
  const after = JSON.parse(readFileSync(owned, "utf8"));
  assert.deepEqual([after[a].size, after[b].size], [3, 2], "both records kept");
  assert.equal(existsSync(lock), false, "the lock is let go");
});

const ownedFile = () => join(agentDir, "sova", "owned-writes.json");
const readOwned = () => JSON.parse(readFileSync(ownedFile(), "utf8")) as Record<string, { size: number; mtimeMs: number; at: number }>;
/** The file's stat, set back 10 s so a later write's mtime is certainly newer however coarse the clock. */
function backdatedStat(path: string) {
  const t = new Date(Date.now() - 10_000);
  utimesSync(path, t, t);
  const st = statSync(path);
  return { size: st.size, mtimeMs: st.mtimeMs };
}

test("a stale verified stat never replaces a newer record of the same file: the chat still opens", () => {
  const path = session();
  const before = backdatedStat(path); // what a guard verified, seconds before the append below
  appendFileSync(path, line("f1"));
  markOwned(path); // the append is ours, recorded at once
  markOwnedStat(path, before); // the guard's older reading arrives afterwards, stamped now
  assert.equal(readOwned()[path]!.size, statSync(path).size, "the newer size is kept");
  assert.equal(recentForeignWriteAgeSec(path), null, "the file as it is reads as ours");
});

test("a deletion replaces any record, however new", () => {
  const path = session();
  markOwned(path);
  assert.ok(readOwned()[path]);
  rmSync(path);
  markOwned(path); // the file is gone: its record goes
  assert.equal(readOwned()[path], undefined);
});

test("when the lock wait gives up, the unlocked write keeps the records made while it waited, and a newer one wins", () => {
  const a = session();
  const b = session();
  const st = backdatedStat(a);
  try {
    setOwnedLockForTest(() => {
      // Another process records meanwhile, during what would be the 2 s wait: a file of its own,
      // and a newer stat of `a` than the one being recorded here.
      const now = readOwned();
      writeFileSync(ownedFile(), JSON.stringify({ ...now, [b]: { size: 9, mtimeMs: 9, at: Date.now() }, [a]: { size: 99, mtimeMs: st.mtimeMs + 5_000, at: Date.now() } }));
      return null; // the wait gave up
    });
    markOwnedStat(a, st);
  } finally {
    setOwnedLockForTest(null);
  }
  const after = readOwned();
  assert.equal(after[b]?.size, 9, "the record made during the wait is kept");
  assert.equal(after[a]?.size, 99, "the newer record of a stands over the stale one");
  // And an incoming stat newer than the kept one still replaces it on the same path.
  setOwnedLockForTest(() => null);
  try {
    markOwnedStat(a, { size: 100, mtimeMs: st.mtimeMs + 6_000 });
  } finally {
    setOwnedLockForTest(null);
  }
  assert.equal(readOwned()[a]?.size, 100);
});

test("the refusal's log reading names the recorded stat and the file's stat now", () => {
  const path = session();
  markOwnedStat(path, { size: 7, mtimeMs: 70 });
  const st = statSync(path);
  const reading = ownedWriteReading(path);
  assert.match(reading, /recorded \{"size":7,"mtimeMs":70,"at":\d+\}/);
  assert.ok(reading.includes(`file now ${JSON.stringify({ size: st.size, mtimeMs: st.mtimeMs })}`), reading);
});
