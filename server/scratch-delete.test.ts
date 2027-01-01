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
process.env.SOVA_SHARED_BASE = join(agentDir, "shared"); // an un-homed chat's shared folder, never the real home's
const sessionsDir = join(agentDir, "sessions", "--tmp-scratch--");
const liveDir = join(agentDir, "sessions", "live");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(liveDir, { recursive: true });

const { archiveSession, deleteAllScratch, deleteScratchSession, getSessionSummary, recentCwds, setWorkerStopper } = await import("./sessions-index");
const { forgetScratch, isScratch, isScratchFolder, makeScratchFolder, markScratch, removeScratchFolder, scratchIds, scratchRoot } = await import("./scratch-sessions");
const { chatSharedFolder } = await import("../pi-config/extensions/sandbox/shared-folder.ts");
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
function chat(o: { cwd?: string; agoMs?: number; scratch?: boolean; extra?: object[] } = {}): { id: string; path: string; cwd: string } {
  const id = `01a26400-0000-7000-8000-${String(++n).padStart(12, "0")}`;
  const cwd = o.cwd ?? (o.scratch === false ? "/tmp" : makeScratchFolder());
  const path = join(sessionsDir, `2026-12-11T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(
    path,
    `${[
      JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-12-11T00:00:00.000Z", cwd }),
      JSON.stringify({ type: "message", id: "m1", parentId: null, timestamp: "2026-12-11T00:00:01.000Z", message: { role: "user", content: "hi" } }),
      ...(o.extra ?? []).map((e) => JSON.stringify(e)),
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

test("a grouped scratch session's Delete takes it out of its group, which stays; a refused one leaves it there", async () => {
  const { assignSession, createGroup, readAssignments, readGroup } = await import("./session-groups");
  const made = createGroup("Mixed");
  assert.ok(made.ok);
  const g = made.group.id;
  const s = chat();
  const plain = chat({ scratch: false });
  for (const id of [s.id, plain.id]) assert.deepEqual(assignSession(id, g), { ok: true });
  const members = () => readGroup(g)?.members?.map((m) => m.id);

  live("own.json", process.pid, s.path, 1);
  assert.equal((await deleteScratchSession(s.path)).ok, false);
  assert.deepEqual(members(), [s.id, plain.id], "refused: still a member");

  rmSync(join(liveDir, "own.json"));
  assert.deepEqual(await deleteScratchSession(s.path), { ok: true, id: s.id });
  assert.deepEqual(members(), [plain.id]);
  assert.equal(readAssignments()[s.id], undefined);

  const last = chat();
  assert.deepEqual(assignSession(plain.id, null), { ok: true });
  assert.deepEqual(assignSession(last.id, g), { ok: true });
  assert.equal((await deleteScratchSession(last.path)).ok, true);
  assert.deepEqual(readGroup(g)?.members ?? [], [], "its last member gone, the group stands empty");
  assert.ok(readGroup(g));
});

test("a delete that fails partway leaves the group exactly when the file is gone, by Delete and by Delete All", async () => {
  const { assignSession, createGroup, readAssignments, readGroup } = await import("./session-groups");
  const { getDraft, setDraft } = await import("./drafts");
  const { stateRoot } = await import("./state-root");
  const made = createGroup("Partway");
  assert.ok(made.ok);
  const g = made.group.id;
  const [one, all, kept] = [chat(), chat(), chat()];
  for (const s of [one, all, kept]) assert.deepEqual(assignSession(s.id, g), { ok: true });
  const members = () => readGroup(g)?.members?.map((m) => m.id);
  for (const s of [one, all]) setDraft(s.id, "unsent");
  // A folder where the drafts file's temp copy goes: dropping a draft, a step after the unlink, throws for any user.
  const blocker = join(stateRoot(), `drafts.json.${process.pid}.tmp`);
  mkdirSync(blocker);
  // The file can't be unlinked: a folder takes its place once the delete has begun (root can't unlink one either).
  setWorkerStopper(async (sid) => {
    if (sid !== kept.id) return;
    rmSync(kept.path, { force: true });
    mkdirSync(kept.path);
  });
  try {
    assert.deepEqual(await deleteScratchSession(one.path), { ok: true, id: one.id });
    assert.equal(existsSync(one.path), false);
    assert.ok(getDraft(one.id), "the later step did fail");
    assert.deepEqual(members(), [all.id, kept.id]);
    assert.equal(readAssignments()[one.id], undefined);

    const r = await deleteAllScratch();
    assert.ok(r.deletedIds.includes(all.id), JSON.stringify(r));
    assert.ok(getDraft(all.id), "the later step did fail");
    assert.ok(r.refused.some((x) => x.id === kept.id), JSON.stringify(r));
    assert.deepEqual(members(), [kept.id], "not deleted: still a member");
    assert.equal(readAssignments()[kept.id], g);
  } finally {
    setWorkerStopper(null);
    rmSync(blocker, { recursive: true, force: true });
    rmSync(kept.path, { recursive: true, force: true });
    forgetScratch(kept.id);
  }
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

test("the folder guard: only a direct child of the scratch root is a scratch folder; nothing else is ever removed", () => {
  const root = scratchRoot();
  const inside = makeScratchFolder();
  const sibling = mkdtempSync(join(agentDir, "beside-scratch-"));
  const deep = join(inside, "b");
  mkdirSync(deep, { recursive: true });
  writeFileSync(join(sibling, "keep.txt"), "x");
  for (const [what, dir] of [["a sibling", sibling], ["the parent", agentDir], ["the scratch root itself", root], ["<root>/a/b", deep], ["nothing", ""]] as const) {
    assert.equal(isScratchFolder(dir), false, what);
    assert.equal(removeScratchFolder(dir), false, what);
  }
  assert.equal(existsSync(join(sibling, "keep.txt")) && existsSync(deep) && existsSync(root), true, "each stays");
  assert.equal(isScratchFolder(inside), true);
});

test("a scratch-marked chat whose folder is outside the scratch root: Delete leaves that folder and what is in it", async () => {
  const outside = mkdtempSync(join(agentDir, "users-folder-"));
  writeFileSync(join(outside, "work.txt"), "the user's");
  const s = chat({ cwd: outside });
  assert.deepEqual(await deleteScratchSession(s.path), { ok: true, id: s.id });
  assert.equal(existsSync(s.path), false);
  assert.equal(existsSync(join(outside, "work.txt")), true);
});

test("an ordinary chat in a scratch folder (named another way) keeps it when the scratch session there is deleted", async () => {
  const s = chat();
  // The same folder, as a header may name it: with a trailing separator.
  const plain = chat({ cwd: `${s.cwd}/`, scratch: false });
  assert.equal((await getSessionSummary(plain.path))?.cwd, `${s.cwd}/`, "the ordinary chat is listed");
  assert.equal((await deleteScratchSession(s.path)).ok, true);
  assert.equal(existsSync(s.cwd), true, "the ordinary chat still runs there");
  assert.equal(existsSync(plain.path), true);
});

test("Delete removes what an ordinary chat loses at archive: its commands' full-output files and its shared folder", async () => {
  const outDir = mkdtempSync(join(agentDir, "out-"));
  const full = join(outDir, "pi-bash-00112233445566aa.log");
  writeFileSync(full, "a long output");
  const s = chat({ extra: [{ type: "message", id: "b1", parentId: "m1", timestamp: "2026-12-11T00:00:02.000Z", message: { role: "bashExecution", command: "seq 1 100000", output: "99999\n100000", exitCode: 0, cancelled: false, truncated: true, fullOutputPath: full, timestamp: 1 } }] });
  const shared = chatSharedFolder(s.id);
  mkdirSync(shared, { recursive: true });
  writeFileSync(join(shared, "brief.md"), "a brief");
  assert.deepEqual(await deleteScratchSession(s.path), { ok: true, id: s.id });
  assert.equal(existsSync(full), false, "its full-output file goes");
  assert.equal(existsSync(shared), false, "its shared folder goes");
});

test("Delete All reads who holds each session as it reaches it: one opened in a terminal mid-run is refused and kept", async () => {
  const a = chat();
  const b = chat();
  // Between a's delete and b's: a terminal opens b (the stopper runs at the start of each delete).
  setWorkerStopper(async (sid) => {
    if (sid === a.id) live("other.json", process.ppid, b.path, 0);
  });
  try {
    const r = await deleteAllScratch();
    assert.ok(r.deletedIds.includes(a.id), JSON.stringify(r));
    assert.deepEqual(r.refused.filter((x) => x.id === b.id).map((x) => x.reason), [SCRATCH_IN_TERMINAL]);
    assert.equal(existsSync(b.path), true);
    assert.equal(isScratch(b.id), true);
  } finally {
    setWorkerStopper(null);
  }
});
