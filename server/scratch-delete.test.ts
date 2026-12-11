// Scratch sessions' Delete and its guards (shared/scratch-sessions.ts sentences): a throwaway agent dir, real session
// files, the live records the sessions extension writes (this process's pid: a Sova-hosted runtime; process.ppid, alive
// for the whole run: a terminal holding the file). Claude Code's own config dir is a temp folder too.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-scratch-delete-"));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths
process.env.SOVA_CHAT_HOMES = join(agentDir, "chat-homes");
const claudeOwn = join(agentDir, "claude-own");
process.env.CLAUDE_CONFIG_DIR = claudeOwn;
const sessionsDir = join(agentDir, "sessions", "--tmp-scratch--");
const liveDir = join(agentDir, "sessions", "live");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(liveDir, { recursive: true });

const { archiveSession, deleteAllScratch, deleteScratchSession, getSessionSummary, recentCwds } = await import("./sessions-index");
const { isScratch, makeScratchFolder, markScratch, scratchIds } = await import("./scratch-sessions");
const { isArchived } = await import("./archived-sessions");
const { addWebSession } = await import("./web-sessions");
const { canonicalPath } = await import("./paths");
const { claudeProjectSlug, claudeSessionId } = await import("../pi-config/extensions/claude-code/provider/session-records.ts");
const { SCRATCH_IN_TERMINAL, SCRATCH_NO_ARCHIVE, SCRATCH_ONLY, SCRATCH_WORKING } = await import("../shared/scratch-sessions");

after(() => rmSync(agentDir, { recursive: true, force: true }));
afterEach(() => {
  for (const name of ["own.json", "other.json"]) rmSync(join(liveDir, name), { force: true });
});

let n = 0;
/** A web-started chat with a user message in `cwd`, last written `agoMs` ago; scratch unless told otherwise. */
function chat(o: { cwd?: string; agoMs?: number; scratch?: boolean } = {}): { id: string; path: string; cwd: string } {
  const id = `01a26400-0000-7000-8000-${String(++n).padStart(12, "0")}`;
  const cwd = o.cwd ?? (o.scratch === false ? "/tmp" : makeScratchFolder());
  const path = join(sessionsDir, `2026-12-11T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(
    path,
    `${[
      JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-12-11T00:00:00.000Z", cwd }),
      JSON.stringify({ type: "message", id: "m1", parentId: null, timestamp: "2026-12-11T00:00:01.000Z", message: { role: "user", content: "hi" } }),
    ].join("\n")}\n`,
  );
  const at = new Date(Date.now() - (o.agoMs ?? 10_000));
  utimesSync(path, at, at);
  addWebSession(id);
  if (o.scratch !== false) markScratch(id);
  return { id, path: canonicalPath(path), cwd };
}

/** A live record as the sessions extension writes it: a temp dotfile renamed over the name. */
function live(name: string, pid: number, sessionFile: string, working: number): void {
  writeFileSync(join(liveDir, `.${name}.tmp`), JSON.stringify({ v: 1, heartbeat: Date.now(), session: { pid, sessionFile, mode: "rpc" }, presence: { status: "Idle", workerCounts: { working, total: working + 1 } } }));
  renameSync(join(liveDir, `.${name}.tmp`), join(liveDir, name));
}

/** A Claude Code record the provider bridge would have made for `id`'s `launch`-th child, under `configDir`. */
function claudeRecord(configDir: string, cwd: string, id: string, launch = 0): string {
  const dir = join(configDir, "projects", claudeProjectSlug(cwd));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${claudeSessionId(id, launch)}.jsonl`);
  writeFileSync(file, "{}\n");
  mkdirSync(join(dir, claudeSessionId(id, launch)), { recursive: true });
  return file;
}

test("a scratch session written 10 s ago is deleted at once: its file, mark, folder and Claude Code's copy in every login go", async () => {
  const s = chat({ agoMs: 10_000 });
  writeFileSync(join(s.cwd, "notes.txt"), "made by the agent");
  const own = claudeRecord(claudeOwn, s.cwd, s.id, 0);
  const login = claudeRecord(join(agentDir, "claude-accounts", "l-0000beef"), s.cwd, s.id, 1);
  const other = claudeRecord(claudeOwn, s.cwd, "01a26400-0000-7000-8000-ffffffffffff", 0);
  assert.equal((await getSessionSummary(s.path))?.scratch, true, "its row says scratch");

  assert.deepEqual(await deleteScratchSession(s.path), { ok: true, id: s.id });
  assert.equal(existsSync(s.path), false);
  assert.equal(isScratch(s.id), false);
  assert.equal(existsSync(s.cwd), false, "its folder goes with it");
  assert.equal(existsSync(own), false);
  assert.equal(existsSync(own.replace(/\.jsonl$/, "")), false, "the CLI's folder beside the record goes too");
  assert.equal(existsSync(login), false, "an added login's copy goes too");
  assert.equal(existsSync(other), true, "another chat's record stays");
});

test("while its agent works (this server's runtime with a helper working) Delete is refused with the reason; nothing goes", async () => {
  const s = chat();
  live("own.json", process.pid, s.path, 1);
  assert.deepEqual(await deleteScratchSession(s.path), { ok: false, status: 409, error: SCRATCH_WORKING });
  assert.equal(existsSync(s.path), true);
  assert.equal(existsSync(s.cwd), true);
  assert.equal(isScratch(s.id), true);
});

test("open in a terminal, Delete is refused with that reason", async () => {
  const s = chat();
  live("other.json", process.ppid, s.path, 0);
  assert.deepEqual(await deleteScratchSession(s.path), { ok: false, status: 409, error: SCRATCH_IN_TERMINAL });
  assert.equal(existsSync(s.path), true);
});

test("an ordinary session is never deleted here: 409, its file kept", async () => {
  const s = chat({ scratch: false });
  assert.deepEqual(await deleteScratchSession(s.path), { ok: false, status: 409, error: SCRATCH_ONLY });
  assert.equal(existsSync(s.path), true);
});

test("a homed scratch session with an idle helper (record not ended, its file written just now) is deleted, home and helper with it", async () => {
  const { chatHome, ensureChatHome, homeSessionsDir } = await import("./chat-homes/root");
  const id = "01a26400-0000-7000-8000-00000000aaaa";
  const helperId = "01a26400-0000-7000-8000-00000000aaab";
  const cwd = makeScratchFolder();
  ensureChatHome(id);
  const header = (sid: string) => JSON.stringify({ type: "session", version: 3, id: sid, timestamp: "2026-12-11T00:00:00.000Z", cwd });
  const msg = JSON.stringify({ type: "message", id: "m1", parentId: null, timestamp: "2026-12-11T00:00:01.000Z", message: { role: "user", content: "hi" } });
  const path = join(homeSessionsDir(id), `2026-12-11T00-00-00-000Z_${id}.jsonl`);
  const helper = join(homeSessionsDir(id), `2026-12-11T00-00-02-000Z_${helperId}.jsonl`);
  writeFileSync(path, `${header(id)}\n${msg}\n`);
  writeFileSync(helper, `${header(helperId)}\n${msg}\n`);
  mkdirSync(join(chatHome(id), "workers"), { recursive: true });
  writeFileSync(join(chatHome(id), "workers", `${helperId}.json`), JSON.stringify({ chatId: helperId, path: helper, parent: { path }, state: "idle" }));
  addWebSession(id);
  markScratch(id);
  assert.deepEqual(await deleteScratchSession(canonicalPath(path)), { ok: true, id });
  assert.equal(existsSync(chatHome(id)), false, "its home, helper included, is gone");
  assert.equal(existsSync(cwd), false);
  assert.equal(isScratch(id), false);
});

test("a homed scratch session's helpers' Claude Code copies go with it, in every login; another chat's stays", async () => {
  const { chatHome, ensureChatHome, homeSessionsDir } = await import("./chat-homes/root");
  const id = "01a26400-0000-7000-8000-00000000cccc";
  const helperId = "01a26400-0000-7000-8000-00000000cccd";
  const cwd = makeScratchFolder();
  ensureChatHome(id);
  const head = (sid: string) => JSON.stringify({ type: "session", version: 3, id: sid, timestamp: "2026-12-11T00:00:00.000Z", cwd });
  const msg = JSON.stringify({ type: "message", id: "m1", parentId: null, timestamp: "2026-12-11T00:00:01.000Z", message: { role: "user", content: "hi" } });
  const path = join(homeSessionsDir(id), `2026-12-11T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(path, `${head(id)}\n${msg}\n`);
  writeFileSync(join(homeSessionsDir(id), `2026-12-11T00-00-02-000Z_${helperId}.jsonl`), `${head(helperId)}\n${msg}\n`);
  addWebSession(id);
  markScratch(id);
  const own = claudeRecord(claudeOwn, cwd, id, 0);
  const helperOwn = claudeRecord(claudeOwn, cwd, helperId, 0);
  const helperLogin = claudeRecord(join(agentDir, "claude-accounts", "l-0000cafe"), cwd, helperId, 1);
  const other = claudeRecord(claudeOwn, cwd, "01a26400-0000-7000-8000-fffffffffffe", 0);
  assert.deepEqual(await deleteScratchSession(canonicalPath(path)), { ok: true, id });
  assert.equal(existsSync(chatHome(id)), false);
  assert.equal(existsSync(own), false);
  assert.equal(existsSync(helperOwn), false, "the helper's copy goes too");
  assert.equal(existsSync(helperOwn.replace(/\.jsonl$/, "")), false, "with the CLI's folder beside it");
  assert.equal(existsSync(helperLogin), false, "in an added login's folder too");
  assert.equal(existsSync(other), true, "another chat's record stays");
});

test("a helper whose own helpers work (its live record says so) refuses Delete with the same reason; nothing goes", async () => {
  const { chatHome, ensureChatHome, homeSessionsDir } = await import("./chat-homes/root");
  const id = "01a26400-0000-7000-8000-00000000bbbb";
  const cwd = makeScratchFolder();
  ensureChatHome(id);
  const head = (sid: string) => JSON.stringify({ type: "session", version: 3, id: sid, timestamp: "2026-12-11T00:00:00.000Z", cwd });
  const path = join(homeSessionsDir(id), `2026-12-11T00-00-00-000Z_${id}.jsonl`);
  const helper = join(homeSessionsDir(id), "2026-12-11T00-00-02-000Z_01a26400-0000-7000-8000-00000000bbbc.jsonl");
  writeFileSync(path, `${head(id)}\n`);
  writeFileSync(helper, `${head("01a26400-0000-7000-8000-00000000bbbc")}\n`);
  markScratch(id);
  live("own.json", process.pid, canonicalPath(helper), 1);
  assert.deepEqual(await deleteScratchSession(canonicalPath(path)), { ok: false, status: 409, error: SCRATCH_WORKING });
  assert.equal(existsSync(chatHome(id)) && existsSync(cwd) && isScratch(id), true);
});

test("a scratch session is never archived: the archive gesture refuses it, so every archiver does", async () => {
  const s = chat();
  assert.deepEqual(await archiveSession(s.path, true), { ok: false, status: 409, error: SCRATCH_NO_ARCHIVE });
  assert.equal(isArchived(s.id), false);
  assert.equal(existsSync(s.path), true);
});

test("a fork shares its source's folder: deleting one keeps it, deleting the last removes it", async () => {
  const a = chat();
  const b = chat({ cwd: a.cwd });
  assert.equal((await deleteScratchSession(a.path)).ok, true);
  assert.equal(existsSync(a.cwd), true, "the other still runs there");
  assert.equal((await deleteScratchSession(b.path)).ok, true);
  assert.equal(existsSync(a.cwd), false);
});

test("Delete All deletes every scratch session it may and lists the working one with its reason; ordinary ones stay", async () => {
  // Scratch sessions earlier tests left go too (their records are gone): only these three are asserted.
  const free = chat();
  const busy = chat();
  const plain = chat({ scratch: false });
  live("own.json", process.pid, busy.path, 2);
  const r = await deleteAllScratch();
  assert.ok(r.deletedIds.includes(free.id), JSON.stringify(r));
  assert.deepEqual(r.refused.filter((x) => x.id === busy.id).map((x) => x.reason), [SCRATCH_WORKING]);
  assert.equal(existsSync(free.path), false);
  assert.equal(existsSync(busy.path), true);
  assert.equal(existsSync(plain.path), true);
  assert.deepEqual(scratchIds(), [busy.id], "only the refused one keeps its mark");
});

test("a scratch folder is never offered as a folder to start in", () => {
  assert.deepEqual(recentCwds([{ cwd: "/a", scratch: true }, { cwd: "/b" }], "/overseer", () => true), ["/b"]);
});

test("Clean Up by age may take a scratch session: its mark and folder go with it", async () => {
  const { cleanupSessions } = await import("./sessions-index");
  const s = chat({ agoMs: 40 * 86_400_000 });
  const r = await cleanupSessions({ mode: "age", minAgeDays: 30, dryRun: false });
  assert.ok(r.deletedIds.includes(s.id), JSON.stringify(r));
  assert.equal(existsSync(s.path), false);
  assert.equal(isScratch(s.id), false);
  assert.equal(existsSync(s.cwd), false);
});
