// Run: pnpm test server/archived-sessions.test.ts
// Uses a throwaway PI_CODING_AGENT_DIR in the OS temp dir; ~/.pi is never read or written.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-archive-test-"));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths
const sessionsDir = join(agentDir, "sessions", "--tmp-archive-test--");
const liveDir = join(agentDir, "sessions", "live");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(liveDir, { recursive: true });
const archiveFile = join(agentDir, "sova", "archived-sessions.json");

const { isArchived, setArchived } = await import("./archived-sessions");
const { archiveSession } = await import("./sessions-index");
// Archive compresses at the click (archive-compress/at-archive.test.ts); this file is about an archived chat that stays a plain file, so compressing is off (a test-only seam).
(await import("./archive-compress/auto")).compressAtArchiveForTests(false);
const { addWebSession } = await import("./web-sessions");
const { canonicalPath } = await import("./paths");

// The runner that started this file, alive for all of it, stands in for another live process.
const otherPid = process.ppid;
after(() => {
  rmSync(agentDir, { recursive: true, force: true });
});

function session(id: string): string {
  const path = join(sessionsDir, `2026-09-19T00-00-00-000Z_${id}.jsonl`);
  // A real session, not a husk: a header-only file is deleted outright when archived now
  // (sessions-index), which is not what these store tests are about.
  const lines = [
    JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-09-19T00:00:00.000Z", cwd: "/tmp" }),
    JSON.stringify({ type: "message", id: "m1", parentId: null, timestamp: "2026-09-19T00:00:01.000Z", message: { role: "user", content: "hi" } }),
  ];
  writeFileSync(path, `${lines.join("\n")}\n`);
  return canonicalPath(path);
}
const onDisk = () => JSON.parse(readFileSync(archiveFile, "utf8")) as string[];

test("store: set and clear an id, atomically and merged with other writers", () => {
  assert.equal(isArchived("a"), false);
  setArchived("a", true);
  assert.equal(isArchived("a"), true);
  assert.deepEqual(onDisk(), ["a"]);
  // Another server instance adds an id; our next write keeps it and refreshes our copy.
  writeFileSync(archiveFile, JSON.stringify(["a", "other"]));
  setArchived("b", true);
  assert.deepEqual(onDisk().sort(), ["a", "b", "other"]);
  assert.equal(isArchived("other"), true);
  setArchived("a", false);
  setArchived("b", false);
  setArchived("other", false);
  assert.deepEqual(onDisk(), []);
});

/** Waits for `f` to hold; the set re-checks the file's stat at most once a second. */
async function until(f: () => boolean, what: string, ms = 5_000): Promise<void> {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

// Seen to fail on the earlier store, which loaded the set once at start and re-read it only in setArchived.
test("store: a change another process makes to the file shows without a write of ours", async () => {
  setArchived("mine", true);
  // Written whole and renamed in, as another server writes it: one id added, ours removed.
  writeFileSync(`${archiveFile}.x`, JSON.stringify(["theirs"]));
  renameSync(`${archiveFile}.x`, archiveFile);
  await until(() => isArchived("theirs") && !isArchived("mine"), "the outside change");
  rmSync(archiveFile); // deleted: nothing is archived
  await until(() => !isArchived("theirs"), "the file's removal");
});

test("store: a corrupt file counts as empty and is replaced on the next write", () => {
  writeFileSync(archiveFile, "{not json");
  setArchived("c", true);
  assert.deepEqual(onDisk(), ["c"]);
  setArchived("c", false);
});

test("archiveSession: archive and unarchive a web session without touching its file", async () => {
  const path = session("web-1");
  addWebSession("web-1");
  const before = readFileSync(path, "utf8");
  const on = await archiveSession(path, true);
  assert.ok(on.ok);
  assert.equal(on.summary.archived, true);
  assert.equal(on.summary.origin, "web");
  assert.equal(isArchived("web-1"), true);
  const off = await archiveSession(path, false);
  assert.ok(off.ok);
  assert.equal(off.summary.archived, false);
  assert.equal(isArchived("web-1"), false);
  assert.equal(readFileSync(path, "utf8"), before);
});

test("archiveSession: refuses archiving a live session, still allows unarchiving it", async () => {
  const path = session("web-live");
  addWebSession("web-live");
  setArchived("web-live", true); // archived before a TUI opened it
  writeFileSync(
    join(liveDir, "p-test.json"),
    JSON.stringify({ session: { pid: otherPid, sessionFile: path, mode: "tui" }, presence: { status: "idle" } }),
  );
  try {
    const off = await archiveSession(path, false);
    assert.ok(off.ok);
    assert.equal(off.summary.live?.pid, otherPid);
    const on = await archiveSession(path, true);
    assert.equal(on.ok, false);
    assert.ok(!on.ok && on.status === 409 && /open in a TUI/.test(on.error));
    assert.equal(isArchived("web-live"), false);
  } finally {
    rmSync(join(liveDir, "p-test.json"));
  }
});

test("archiveSession: refuses archiving an external session", async () => {
  const r = await archiveSession(session("ext-1"), true);
  assert.ok(!r.ok && r.status === 409);
  assert.equal(isArchived("ext-1"), false);
});

test("archiveSession: unknown session is 404", async () => {
  const r = await archiveSession(join(sessionsDir, "missing.jsonl"), true);
  assert.deepEqual(r, { ok: false, status: 404, error: "Session file not found" });
});
