// Run: pnpm test server/session-summaries-saved.test.ts
// The session list's saved copy (§app.session-list/saved-listing) across a restart, simulated in-process
// (restartListForTest forgets every summary, scan and listing; the files and stores stay): a file whose stat matches
// its record is never opened, a changed or new one is; a copy of another summary version still gives the rows at
// once while every file is read again; a damaged or unknown copy loads nothing and leaves nothing aside; a delete
// leaves the copy on disk as it finishes. And the one build slot (§app.session-list/list-builds): five page loads
// during one held build cause at most two builds, the last with the file written mid-build.
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-saved-list-"));
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_CHAT_HOMES = join(agentDir, "homes");
const sessionsDir = join(agentDir, "sessions", "--tmp-saved-list--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
after(() => rmSync(agentDir, { recursive: true, force: true }));

const idx = await import("./sessions-index");
const { buildSlots, getSessionSummary, markArchived, saveSummariesOnStop, cleanupSessions, listIo, listPhases, listSessions, listSessionsAfresh, listStats, restartListForTest, saveSummariesNow, savedListing, savedListingStands, startSavedListing } = idx;
const { SAVED_FORMAT, SUMMARY_VERSION, savedStats, summariesPath } = await import("./session-summaries-store");
const { scanIo } = await import("./session-scan");
const { readReadinessScan, readinessIdle, readinessScanWork, resetReadiness, savedReadinessOf } = await import("./merge-readiness");
const { largeSessionText } = await import("./harness/pi/golden/fixtures/large");
const { sessionsChanged } = await import("./list-generation");
const { canonicalPath } = await import("./paths");
const { ensureChatHome } = await import("./chat-homes/root");

let n = 0;
function session(name: string): { id: string; path: string } {
  const id = `01234567-89ab-7cde-8f01-${String(++n).padStart(12, "0")}`;
  const path = canonicalPath(join(sessionsDir, `2026-10-01T00-00-${String(n).padStart(2, "0")}-000Z_${id}.jsonl`));
  const header = { type: "session", version: 3, id, timestamp: "2026-10-01T00:00:00.000Z", cwd: "/tmp" };
  const said = { type: "message", id: `m${n}`, parentId: null, message: { role: "user", content: `hello from ${name}` } };
  writeFileSync(path, `${JSON.stringify(header)}\n${JSON.stringify(said)}\n`);
  return { id, path };
}
const reply = (path: string, text: string) =>
  appendFileSync(path, `${JSON.stringify({ type: "message", id: `r${++n}`, parentId: null, message: { role: "assistant", content: [{ type: "text", text }], stopReason: "stop" } })}\n`);
const ids = (rows: readonly { id: string }[]) => rows.map((r) => r.id).sort();

beforeEach(() => {
  for (const f of readdirSync(sessionsDir)) rmSync(join(sessionsDir, f));
  rmSync(summariesPath(), { force: true });
  restartListForTest();
});

/** A server's life up to its stop: the copy loaded, a page's list, the copy saved. */
async function firstLife(): Promise<void> {
  await startSavedListing();
  await listSessionsAfresh();
  // Merge readiness reads the listed files in the background; the copy keeps what it read.
  await readinessIdle();
  assert.equal(saveSummariesNow(), true);
}

test("a restart opens only the files that changed; the saved rows stand until the first full build", async () => {
  const a = session("a");
  const b = session("b");
  const c = session("c");
  await firstLife();
  const st = statSync(summariesPath());
  assert.equal(st.mode & 0o777, 0o600, "the copy is private");
  const copy = JSON.parse(readFileSync(summariesPath(), "utf8"));
  assert.equal(copy.v, SAVED_FORMAT);
  assert.equal(copy.summaryVersion, SUMMARY_VERSION);
  assert.deepEqual(Object.keys(copy.files).sort(), [a.path, b.path, c.path].sort());

  // While the server is down: b grows, c is touched with the same size, d is new.
  reply(b.path, "a reply written while Sova was stopped");
  const later = new Date(Date.now() + 5_000);
  utimesSync(c.path, later, later);
  const d = session("d");

  restartListForTest();
  await startSavedListing();
  assert.equal(savedListingStands(), true);
  const opens = listIo.opens;
  const saved = await savedListing();
  assert.ok(saved);
  assert.deepEqual(ids(saved), ids([a, b, c]), "the saved rows: what was saved, nothing read");
  assert.equal(listIo.opens - opens, 0, "the saved rows open no file");

  const rows = await listSessionsAfresh();
  assert.deepEqual(ids(rows), ids([a, b, c, d]));
  assert.equal(listIo.opens - opens, 3, "b (grown), c (another mtime) and d (new) are read; a is not");
  assert.equal(savedListingStands(), false);
  assert.equal(await savedListing(), null, "after the first full build the saved rows stand in no more");
});

test("a copy of another summary version gives its rows at once, and every file is read again", async () => {
  const a = session("a");
  const b = session("b");
  // A helper's own chat: its saved worker scan keeps it a worker's row (out of a first read's open scope) meanwhile.
  const w = session("w");
  appendFileSync(w.path, `${JSON.stringify({ type: "custom", customType: "subagents-worker-session", data: { v: 1 } })}\n`);
  await firstLife();
  const copy = JSON.parse(readFileSync(summariesPath(), "utf8"));
  writeFileSync(summariesPath(), JSON.stringify({ ...copy, summaryVersion: SUMMARY_VERSION + 1000 }));

  restartListForTest();
  await startSavedListing();
  const saved = await savedListing();
  assert.deepEqual(ids(saved ?? []), ids([a, b, w]));
  assert.deepEqual(saved!.filter((r) => r.workerSession).map((r) => r.id), [w.id], "the worker's row stays a worker's");
  const opens = listIo.opens;
  await listSessionsAfresh();
  assert.equal(listIo.opens - opens, 3, "nothing of an other version's copy is trusted");
  saveSummariesNow();
  assert.equal(JSON.parse(readFileSync(summariesPath(), "utf8")).summaryVersion, SUMMARY_VERSION, "the next save is this version's");
});

for (const [what, text] of [
  ["not JSON", "{\"v\": 1, \"files\": {"],
  ["an unknown format", JSON.stringify({ v: SAVED_FORMAT + 1, summaryVersion: SUMMARY_VERSION, files: {} })],
  ["the wrong shape", JSON.stringify({ v: SAVED_FORMAT, summaryVersion: SUMMARY_VERSION, files: [] })],
] as const) {
  test(`a copy that is ${what} loads nothing, is kept nowhere and is overwritten`, async () => {
    session("a");
    session("b");
    mkdirSync(join(agentDir, "sova"), { recursive: true });
    writeFileSync(summariesPath(), text);
    await startSavedListing();
    assert.equal(savedListingStands(), false);
    assert.equal(await savedListing(), null);
    const opens = listIo.opens;
    await listSessionsAfresh();
    assert.equal(listIo.opens - opens, 2);
    assert.deepEqual(readdirSync(join(agentDir, "sova")).filter((f) => f.startsWith("session-summaries.json.")), [], "no copy kept aside");
    saveSummariesNow();
    assert.equal(Object.keys(JSON.parse(readFileSync(summariesPath(), "utf8")).files).length, 2);
  });
}

test("a damaged record is skipped, the rest load", async () => {
  const a = session("a");
  const b = session("b");
  await firstLife();
  const copy = JSON.parse(readFileSync(summariesPath(), "utf8"));
  copy.files[a.path].e.summary.path = "/elsewhere.jsonl";
  writeFileSync(summariesPath(), JSON.stringify(copy));
  restartListForTest();
  await startSavedListing();
  assert.deepEqual(ids((await savedListing()) ?? []), ids([b]));
  const opens = listIo.opens;
  await listSessionsAfresh();
  assert.equal(listIo.opens - opens, 1, "only the file whose record was damaged is read");
});

test("a deleted chat leaves the copy on disk as the delete finishes", async () => {
  const a = session("a");
  const b = session("b");
  // Clean Up never deletes a file written in the last moments.
  const old = new Date(Date.now() - 3_600_000);
  utimesSync(a.path, old, old);
  await firstLife();
  await markArchived(a.id, a.path);
  const res = await cleanupSessions({ mode: "paths", paths: [a.path], dryRun: false });
  assert.deepEqual(res.deletedIds, [a.id], JSON.stringify(res));
  const files = Object.keys(JSON.parse(readFileSync(summariesPath(), "utf8")).files);
  assert.deepEqual(files, [b.path], "no record of the deleted chat stays on disk");
});

test("five page loads during one held build: at most two builds, the last with the file written mid-build", async () => {
  session("a");
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let holds = 0;
  listPhases.openRead = () => (holds++ === 0 ? held : undefined);
  try {
    const listed = listStats.listed;
    const first = listSessionsAfresh();
    await new Promise((r) => setTimeout(r, 20));
    const mid = session("mid");
    sessionsChanged();
    // Each ask arrives after the one before it started (a hung-read resend 20 s on, a second device, the Overseer):
    // none may share a build that started before it, so each would have started one of its own.
    const asks: Promise<{ id: string }[]>[] = [];
    for (let i = 1; i <= 5; i++) {
      asks.push(i === 3 ? listSessions() : listSessionsAfresh(Date.now() + i));
      assert.ok(buildSlots() <= 2, `builds at once: ${buildSlots()}`);
    }
    release();
    await first;
    const lists = await Promise.all(asks);
    assert.ok(listStats.listed - listed <= 2, `${listStats.listed - listed} builds`);
    for (const l of lists) assert.ok(l.some((r) => r.id === mid.id), "each ask after the write sees it");
    assert.equal(buildSlots(), 0);
  } finally {
    listPhases.openRead = undefined;
    release();
  }
});

test("a chat home's conversations are saved and listed from the copy like any other", async () => {
  const id = "019a0000-0000-7000-8000-000000000777";
  ensureChatHome(id);
  const path = canonicalPath(join(agentDir, "homes", id, "sessions", `2026-10-01T00-00-00-000Z_${id}.jsonl`));
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-10-01T00:00:00.000Z", cwd: "/tmp" })}\n${JSON.stringify({ type: "message", id: "m1", parentId: null, message: { role: "user", content: "hi from a home" } })}\n`);
  const a = session("a");
  await firstLife();
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(summariesPath(), "utf8")).files).sort(), [a.path, path].sort());
  restartListForTest();
  await startSavedListing();
  assert.deepEqual(ids((await savedListing()) ?? []), [a.id, id].sort());
  const opens = listIo.opens;
  await listSessionsAfresh();
  assert.equal(listIo.opens - opens, 0, "nothing changed: nothing opened");
  rmSync(join(agentDir, "homes", id), { recursive: true, force: true });
});

test("a file with an alignment result that grew while Sova was stopped is read once from its start; one without, from the end", async () => {
  const large = largeSessionText();
  const marked = session("marked");
  const align = readFileSync(new URL("./harness/pi/golden/fixtures/synthetic/align-merge.jsonl", import.meta.url), "utf8").split("\n").slice(1).join("\n");
  writeFileSync(marked.path, large + align);
  const plain = session("plain");
  writeFileSync(plain.path, large);
  await firstLife();
  const before = (await getSessionSummary(marked.path))?.align;
  assert.ok(before, "the fixture has an alignment result");
  const rec = JSON.parse(readFileSync(summariesPath(), "utf8")).files[marked.path];
  assert.equal(rec.e.align.found, true);
  assert.equal(rec.e.align.entries, undefined, "the copy keeps no align entries");
  const openBefore = (await getSessionSummary(marked.path))?.alignOpen;
  assert.ok(openBefore, "the row glyph's count too");
  assert.deepEqual(rec.e.align.open, openBefore, "the copy keeps it with the align answer");

  // While stopped: both grow by a reply on their current branch.
  const onBranch = (path: string, text: string) => {
    const lines = readFileSync(path, "utf8").trimEnd().split("\n");
    const last = JSON.parse(lines[lines.length - 1]!) as { id?: string };
    appendFileSync(path, `${JSON.stringify({ type: "message", id: `g${++n}`, parentId: last.id ?? null, message: { role: "assistant", content: [{ type: "text", text }], stopReason: "stop" } })}\n`);
  };
  onBranch(marked.path, "grown while stopped");
  onBranch(plain.path, "grown while stopped");
  restartListForTest();
  await startSavedListing();
  const sizes = { marked: statSync(marked.path).size, plain: statSync(plain.path).size };
  let bytes = scanIo.bytes;
  await getSessionSummary(plain.path);
  const plainRead = scanIo.bytes - bytes;
  bytes = scanIo.bytes;
  const after = (await getSessionSummary(marked.path))?.align;
  const markedRead = scanIo.bytes - bytes;
  assert.ok(plainRead < sizes.plain / 4, `the file without a result is read from where it stopped (${plainRead} of ${sizes.plain} bytes)`);
  assert.ok(markedRead >= sizes.marked, `the file with a result is read from its start (${markedRead} of ${sizes.marked} bytes)`);
  assert.deepEqual(after, before, "the same alignment mark as before");
  assert.deepEqual((await getSessionSummary(marked.path))?.alignOpen, openBefore, "and the same glyph count");
});

test("the server's stop writes the copy when anything in it changed, and only then", async () => {
  const a = session("a");
  await firstLife();
  const saves = savedStats.saves;
  saveSummariesOnStop();
  assert.equal(savedStats.saves, saves, "nothing changed: nothing written");
  restartListForTest();
  await startSavedListing();
  reply(a.path, "after the last save");
  await listSessionsAfresh();
  saveSummariesOnStop();
  assert.equal(savedStats.saves, saves + 1);
  const rec = JSON.parse(readFileSync(summariesPath(), "utf8")).files[a.path];
  assert.equal(rec.e.size, statSync(a.path).size, "the copy holds the file as last read");
});

// Merge readiness asks whether a file holds a worktrees entry (§chat.worktrees/readiness): the list's one read answers
// it, and the answer is saved with the rest, so a restart searches no unchanged file again.
const worktreesLine = () => `${JSON.stringify({ type: "custom", customType: "worktrees", data: { version: 1, trees: [] }, timestamp: "2026-10-01T00:00:05.000Z", id: `w${++n}`, parentId: null })}\n`;
const readiness = async (path: string) => (await readReadinessScan(path, statSync(path).size, null)).scan.found;

test("after a restart with nothing changed, merge readiness searches no file for its marker", async () => {
  const marked = session("marked");
  appendFileSync(marked.path, worktreesLine());
  const plain = session("plain");
  await firstLife();
  assert.ok(JSON.parse(readFileSync(summariesPath(), "utf8")).files[marked.path].e.readiness, "the copy keeps the answer");
  restartListForTest();
  await startSavedListing();
  const opens = listIo.opens;
  await listSessionsAfresh();
  assert.equal(listIo.opens - opens, 0);
  const searches = readinessScanWork.searches;
  assert.equal(await readiness(marked.path), true);
  assert.equal(await readiness(plain.path), false);
  assert.equal(readinessScanWork.searches - searches, 0, "both answered from the saved copy, no search of either file");
});

test("a worktrees entry written while Sova was stopped is found after the restart", async () => {
  const a = session("a");
  await firstLife();
  appendFileSync(a.path, worktreesLine());
  restartListForTest();
  await startSavedListing();
  await listSessionsAfresh();
  assert.equal(await readiness(a.path), true);
});

test("a file that shrank or was rewritten while Sova was stopped is searched again from its start", async () => {
  const shrunk = session("shrunk");
  appendFileSync(shrunk.path, worktreesLine());
  const rewritten = session("rewritten");
  appendFileSync(rewritten.path, worktreesLine());
  await firstLife();
  // shrunk: back to its first two lines; rewritten: other bytes where the marker was, and longer than before.
  const head = readFileSync(shrunk.path, "utf8").split("\n").slice(0, 2).join("\n") + "\n";
  writeFileSync(shrunk.path, head);
  const lines = readFileSync(rewritten.path, "utf8").split("\n").slice(0, 2).join("\n") + "\n";
  writeFileSync(rewritten.path, lines + `${JSON.stringify({ type: "message", id: "x1", parentId: null, message: { role: "user", content: "x".repeat(4_000) } })}\n`);
  restartListForTest();
  await startSavedListing();
  const bytes = scanIo.bytes;
  await listSessionsAfresh();
  assert.ok(scanIo.bytes - bytes >= statSync(shrunk.path).size + statSync(rewritten.path).size, "both read whole by the list");
  assert.equal(await readiness(shrunk.path), false);
  assert.equal(await readiness(rewritten.path), false);
});

// Merge readiness's parsed reading of a file holding the marker is saved too (its facts, not its entries): after a
// restart an unchanged file is neither parsed nor hashed, and one that changed while Sova was stopped is read whole,
// giving what a full read gives.
const assistantLine = (path: string, text: string) => {
  const lines = readFileSync(path, "utf8").trimEnd().split("\n");
  const last = JSON.parse(lines[lines.length - 1]!) as { id?: string };
  return `${JSON.stringify({ type: "message", id: `a${++n}`, parentId: last.id ?? null, timestamp: "2026-10-01T00:00:09.000Z", message: { role: "assistant", content: [{ type: "text", text }], stopReason: "stop" } })}\n`;
};
/** A session with a worktrees entry and a reply after it. */
function markedSession(name: string, reply: string): { id: string; path: string } {
  const s = session(name);
  appendFileSync(s.path, worktreesLine());
  appendFileSync(s.path, assistantLine(s.path, reply));
  return s;
}
/** What a full read of the file gives (master's read, with nothing carried). */
const fullFacts = async (path: string) => (await readReadinessScan(path, statSync(path).size, null)).facts;
async function restart(): Promise<void> {
  restartListForTest();
  resetReadiness();
  await startSavedListing();
  await listSessionsAfresh();
  await readinessIdle();
}

test("after a restart with nothing changed, merge readiness neither parses nor hashes a file holding the marker", async () => {
  const a = markedSession("a", "first reply");
  await firstLife();
  const before = savedReadinessOf(a.path);
  assert.ok(before, "readiness read it");
  assert.ok(JSON.parse(readFileSync(summariesPath(), "utf8")).files[a.path].r, "the copy keeps its reading");
  const work = { ...readinessScanWork };
  await restart();
  assert.equal(readinessScanWork.reads - work.reads, 0, "no read of the file");
  assert.equal(readinessScanWork.lines - work.lines, 0, "no line parsed");
  assert.equal(readinessScanWork.hashed - work.hashed, 0, "no byte hashed");
  assert.equal(readinessScanWork.restored - work.restored, 1);
  assert.deepEqual(savedReadinessOf(a.path)?.facts, before.facts);
});

test("a file holding the marker that grew, or was rewritten, while Sova was stopped gives what a full read gives", async () => {
  const grown = markedSession("grown", "before the stop");
  const rewritten = markedSession("rewritten", "the old words");
  await firstLife();
  appendFileSync(grown.path, assistantLine(grown.path, "written while Sova was stopped"));
  const head = readFileSync(rewritten.path, "utf8").split("\n").slice(0, 3).join("\n") + "\n";
  writeFileSync(rewritten.path, head);
  appendFileSync(rewritten.path, assistantLine(rewritten.path, "other words entirely, rewritten in place"));
  const reads = readinessScanWork.reads;
  await restart();
  assert.ok(readinessScanWork.reads - reads >= 2, "both read again");
  for (const p of [grown.path, rewritten.path]) {
    const now = savedReadinessOf(p)?.facts;
    assert.deepEqual(now, await fullFacts(p));
  }
  assert.equal(savedReadinessOf(grown.path)?.facts.lastReply?.text, "written while Sova was stopped");
  assert.equal(savedReadinessOf(rewritten.path)?.facts.lastReply?.text, "other words entirely, rewritten in place");
});
