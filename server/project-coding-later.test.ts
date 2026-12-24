// Run: pnpm test -- server/project-coding-later.test.ts
// New Session's Project tab (`worktree: "later"`): a project coding session started in the project root, whose row
// adopts the first worktree its session makes itself with the `worktree` tool. REAL hosted runtimes in a throwaway
// PI_CODING_AGENT_DIR (no extension listed; Sova's mode engine), a git client project under a scratch root. The `worktree` tool's
// work is done here by hand, as it does it: `git worktree add -b feat/<name>` beside the repository, then its
// `worktrees` entry in the session file. No model request is made.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, test } from "node:test";
import { piSession } from "./harness/pi/testing/handle";
import { scratchRoot } from "./test-scratch";

const here = dirname(fileURLToPath(import.meta.url));
const tmp = realpathSync(scratchRoot("sova-po-later-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
const agentDir = join(tmp, "agent");
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({}));
writeFileSync(join(agentDir, "mode.json"), JSON.stringify({ version: 1, mode: "normal", strict: false, minorModes: [] }));
process.env.PI_CODING_AGENT_DIR = agentDir;
await import("./testing/in-process-chats"); // chats open in this process (the server hosts none)
const { buildApp } = await import("./app");
buildApp({ extensionEntriesOf: async () => [] });
const orgs = await import("./orgs");
const po = await import("./project-overseer");
const { acquireChat, disposeAllChats, disposeHeldChat } = await import("./chat-manager");
const { WORKTREES } = await import("./harness/state-kinds");
const { settled } = await import("./workspace-git");
const { adoptableTree, landedAsRecorded, noteBuildSettled, pruneBuildWorktrees, readBuild, sessionTreesStats, forgetSessionTreesForTest, withWorktreePath } = await import("./build-loadout");
const { buildWorktreesFile, rememberBuildWorktree, rememberedBuildWorktree, resetBuildWorktreesForTest } = await import("./build-worktree-paths");
const { buildMerged, resetBuildMerged, setBuildReader } = await import("./build-merged");
const { readWorktreeRefs } = await import("./project-worktrees");
const { ownerHome } = await import("./owner-page");
const { setOwner } = await import("./owner");
const { offersMerge, removeSentence } = await import("../src/lib/coding-worktrees");
const { Hono } = await import("hono");
const { registerProjectOverseerRoutes } = await import("./project-overseer-routes");

after(async () => {
  await disposeAllChats();
  await settled(join(tmp, "ws"));
  rmSync(tmp, { recursive: true, force: true });
});

const ID = ["-c", "user.email=t@example.invalid", "-c", "user.name=T", "-c", "commit.gpgsign=false"];
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const commit = (cwd: string, file: string, text: string) => {
  writeFileSync(join(cwd, file), text);
  git(cwd, "add", file);
  git(cwd, ...ID, "commit", "-q", "-m", file);
};
const initRepo = (dir: string) => {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "master");
  commit(dir, "README", "hello\n");
};
const lines = (path: string) =>
  readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Record<string, unknown>);
const notes = (path: string) => lines(path).filter((e) => e.type === "custom_message" && e.customType === po.CODING_WORKTREE_NOTE);

/** What the `worktree` tool's `create <name>` does: a branch feat/<name> in a worktree beside the repository. */
const toolCreate = (repo: string, name: string) => {
  const path = join(dirname(repo), ".worktrees", `${repo.split("/").pop()}-${name}`);
  git(repo, "worktree", "add", "-q", "-b", `feat/${name}`, "--", path, "HEAD");
  return { path: realpathSync(path), branch: `feat/${name}`, base: git(repo, "rev-parse", "HEAD") };
};
type Tree = { path: string; branch: string; base: string; baseBranch?: string; status: string; session: string; how: string; at: number };
/** The tool's `worktrees` entry (the whole set), written as the tool writes it: through the session's own runtime. */
async function writeTrees(sessionPath: string, trees: Tree[]): Promise<void> {
  (await acquireChat(sessionPath)).harness.state.append(WORKTREES, { version: 1, trees } as never);
}
/** The same entry written by a pi in a terminal: another process appends it, and no runtime here holds the file. */
async function writeTreesElsewhere(sessionPath: string, trees: Tree[]): Promise<void> {
  await disposeHeldChat(sessionPath, "test: the worktree tool writes");
  const last = lines(sessionPath).at(-1)!;
  const id = `wt${Math.random().toString(16).slice(2, 10)}`;
  appendFileSync(sessionPath, `${JSON.stringify({ type: "custom", customType: "worktrees", id, parentId: last.id ?? null, timestamp: new Date().toISOString(), data: { version: 1, trees } })}\n`);
}
/** The note goes in through the statechart's effect, after its act: wait for it (bounded). */
async function noteIn(path: string, n = 1): Promise<Record<string, unknown>[]> {
  for (let i = 0; i < 200 && notes(path).length < n; i++) await new Promise((r) => setTimeout(r, 10));
  return notes(path);
}

describe("New Session's Project tab: a coding session in the root, adopting the worktree it makes", async () => {
  const org = await orgs.createOrg({ name: "Later", dir: join(tmp, "ws") });
  const client = join(tmp, "src", "client");
  initRepo(client);
  const project = await orgs.addProject(org.id, { name: "Portal", root: client });
  const app = new Hono();
  registerProjectOverseerRoutes(app);
  const post = (pid: string, body: unknown) =>
    app.request(`/api/projects/${pid}/overseer/coding`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const sovaBranches = () => git(client, "branch", "--list", "sova/*");

  let first: { path: string; sessionId: string } | null = null;

  test('worktree "later" starts in the project root: no worktree, no branch, no note, nothing sent', async () => {
    const res = await post(project.id, { worktree: "later" });
    assert.equal(res.status, 201);
    const made = (await res.json()) as { path: string; sessionId: string; worktree?: unknown; note?: string; modeNotSet?: string };
    first = made;
    assert.deepEqual([made.worktree, made.note, made.modeNotSet], [undefined, undefined, undefined]);
    assert.equal(lines(made.path)[0]!.cwd, client, "its cwd is the project root");
    assert.equal(sovaBranches(), "", "Sova cut and named nothing");
    assert.equal(readdirSync(join(tmp, "src")).includes(".worktrees"), false);
    assert.deepEqual(notes(made.path), [], "no commit paragraph before it has a branch");
    assert.ok(!lines(made.path).some((e) => e.type === "message"), "nothing was sent");
    assert.ok(!lines(made.path).some((e) => e.customType === "worktrees"), "Sova records no worktree for it: its own tool writes the first");
    const row = readBuild(project.id, made.sessionId)!;
    assert.deepEqual([row.kind, row.later, row.worktree, row.inRoot], ["operator-coding", true, undefined, undefined]);
    const info = await po.projectWorktrees(project.id);
    const listed = info.sessions.find((s) => s.sessionId === made.sessionId)!;
    assert.deepEqual([listed.state, listed.later, listed.branch, listed.inRoot], ["root", true, null, undefined]);
    assert.equal(offersMerge(listed), false);
    const reads = sessionTreesStats.reads;
    await po.projectWorktrees(project.id);
    assert.equal(sessionTreesStats.reads, reads, "the page's next read: its unchanged conversation isn't read again");
    // The overseer's listing says the same.
    const list = po.toolsForTest(project.id).find((t) => t.name === "sova_list_sessions")!;
    const out = ((await list.execute("t", {}, undefined, undefined, undefined as never)).content[0] as { text: string }).text;
    assert.match(out, new RegExp(`${made.sessionId} .* in the project root until it makes a worktree`), out);
  });

  test("before it makes one, Merge Branch and Remove Worktree are refused with its own sentence", async () => {
    await assert.rejects(po.mergeCodingWorktree(project.id, first!.sessionId), /It runs in the project root until it makes a worktree\./);
    await assert.rejects(po.removeCodingWorktree(project.id, first!.sessionId), /It runs in the project root until it makes a worktree\./);
  });

  test("worktree is \"now\" or \"later\": anything else is refused and starts nothing", async () => {
    const sessionsDir = dirname(first!.path);
    const before = readdirSync(sessionsDir).length;
    const res = await post(project.id, { worktree: "bogus" });
    assert.equal(res.status, 400);
    assert.equal(((await res.json()) as { error: string }).error, 'worktree is "now" or "later".');
    assert.equal(readdirSync(sessionsDir).length, before);
  });

  test("at its turn's end it adopts the first worktree its session made, as named; never an attached, dropped, other-repo or other session's", async () => {
    const { path, sessionId } = first!;
    const other = join(tmp, "src", "other");
    initRepo(other);
    const foreign = toolCreate(other, "elsewhere");
    const dropped = toolCreate(client, "gone");
    const attached = toolCreate(client, "borrowed");
    const theirs = toolCreate(client, "theirs");
    const mine = toolCreate(client, "pay");
    await writeTrees(path, [
      { ...foreign, baseBranch: "master", status: "active", session: sessionId, how: "created", at: 1 },
      { ...dropped, baseBranch: "master", status: "dropped", session: sessionId, how: "created", at: 2 },
      { ...attached, baseBranch: "master", status: "active", session: sessionId, how: "attached", at: 3 },
      { ...theirs, baseBranch: "master", status: "active", session: "someone-else", how: "created", at: 4 },
      { ...mine, baseBranch: "master", status: "active", session: sessionId, how: "created", at: 5 },
    ]);
    await noteBuildSettled(path, false);
    const row = readBuild(project.id, sessionId)!;
    assert.deepEqual(row.worktree && { branch: row.worktree.branch, base: row.worktree.base, target: row.worktree.target }, { branch: "feat/pay", base: mine.base, target: "master" });
    assert.ok(row.adoptedAt);
    assert.equal(row.later, undefined);
    assert.equal((await withWorktreePath(row, client))?.worktree.path, mine.path, "the tool's own path, never a derived sova/ one");
    // Remembered on this host when adopted, across a restart: the conversation is never read again to find it.
    resetBuildWorktreesForTest();
    assert.equal(rememberedBuildWorktree(sessionId, "feat/pay"), mine.path);
    assert.ok(readFileSync(buildWorktreesFile(), "utf8").includes(mine.path));
    assert.equal(rememberedBuildWorktree(sessionId, "feat/other"), undefined, "for its branch only");
    forgetSessionTreesForTest(); // a restart: no reading of its conversation in memory
    const reads = sessionTreesStats.reads;
    await withWorktreePath(row, client);
    await po.projectWorktrees(project.id);
    assert.equal(sessionTreesStats.reads, reads, "located and listed with no read of its conversation");

    // Its session makes it again elsewhere (same branch): the remembered folder is gone, so it is looked up again.
    const moved = `${mine.path}-moved`;
    git(client, "worktree", "move", mine.path, moved);
    await writeTrees(path, [{ ...mine, path: moved, baseBranch: "master", status: "active", session: sessionId, how: "created", at: 5 }]);
    assert.equal((await withWorktreePath(row, client))?.worktree.path, moved, "the new folder");
    assert.equal(rememberedBuildWorktree(sessionId, "feat/pay"), moved, "remembered in its place");
    git(client, "worktree", "move", moved, mine.path);
    await writeTrees(path, [{ ...mine, baseBranch: "master", status: "active", session: sessionId, how: "created", at: 5 }]);
    assert.equal((await withWorktreePath(row, client))?.worktree.path, mine.path);
    assert.equal(sovaBranches(), "", "no sova/ branch, ever");
    const [note] = await noteIn(path);
    assert.equal(note?.content, po.codingWorktreeParagraph({ branch: "feat/pay", target: "master" }), "the commit paragraph names the adopted branch");
    const listed = (await po.projectWorktrees(project.id)).sessions.find((s) => s.sessionId === sessionId)!;
    assert.deepEqual([listed.state, listed.branch, listed.worktree, listed.later], ["open", "feat/pay", mine.path, undefined]);

    // A later tree, at a later turn's end: the row keeps the one it adopted, and no second note.
    const next = toolCreate(client, "next");
    await writeTrees(path, [
      { ...mine, baseBranch: "master", status: "active", session: sessionId, how: "created", at: 5 },
      { ...next, baseBranch: "master", status: "active", session: sessionId, how: "created", at: 6 },
    ]);
    await noteBuildSettled(path, false);
    assert.equal(readBuild(project.id, sessionId)!.worktree?.branch, "feat/pay");
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(notes(path).length, 1);
  });

  test("at start, a remembered worktree whose build no engine holds is forgotten; with an engine not open, or a damaged projects list or org index, nothing is", async () => {
    const { sessionId } = first!;
    const mine = rememberedBuildWorktree(sessionId, "feat/pay");
    assert.ok(mine);
    const { orgIndexReadsWhole } = await import("./orgs");
    const { registryReadsWhole } = await import("./projects/registry");
    const { stateRoot } = await import("./state-root");
    const whole = () => orgIndexReadsWhole() && registryReadsWhole();
    assert.equal(whole(), true, "both stores read whole here");
    rememberBuildWorktree("a-build-whose-project-was-removed", "feat/old", join(tmp, "old"));
    assert.deepEqual(pruneBuildWorktrees([org.id, "an-engine-that-did-not-open"], whole()), [], "an engine's builds unknown: nothing goes");
    assert.deepEqual(pruneBuildWorktrees([org.id], false), [], "a list of engines not known whole: nothing goes");
    assert.deepEqual(pruneBuildWorktrees([org.id], whole()), ["a-build-whose-project-was-removed"]);
    resetBuildWorktreesForTest();
    assert.equal(rememberedBuildWorktree("a-build-whose-project-was-removed", "feat/old"), undefined, "gone from the file");
    assert.equal(rememberedBuildWorktree(sessionId, "feat/pay"), mine, "a build its engine holds stays");
    assert.deepEqual(pruneBuildWorktrees([org.id], whole()), [], "nothing more to forget");

    // A build whose snapshot didn't load is in no engine's list (only its problems): unknown, never gone.
    const { buildSid } = await import("./projects/spaces");
    const { closeOrgHost, hostOf } = await import("./org-engine");
    const name = `${encodeURIComponent(buildSid(project.id, sessionId))}.edn`;
    const paths = hostOf(org.id).paths;
    const snapshot = [paths.portable, paths.local].flatMap((root) => readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(name)).map((f) => join(root, f)))[0]!;
    const text = readFileSync(snapshot, "utf8");
    try {
      await closeOrgHost(org.id);
      writeFileSync(snapshot, "{ not edn");
      await orgs.openAttachedOrgs();
      assert.equal(hostOf(org.id).problems()[0]?.kind, "snapshot", "the build's snapshot is broken");
      assert.deepEqual(pruneBuildWorktrees([org.id], whole()), [], "nothing is forgotten");
      resetBuildWorktreesForTest();
      assert.equal(rememberedBuildWorktree(sessionId, "feat/pay"), mine, "the broken build's worktree is remembered");
    } finally {
      await closeOrgHost(org.id);
      writeFileSync(snapshot, text);
      await orgs.openAttachedOrgs();
    }
    assert.deepEqual(hostOf(org.id).problems(), []);

    // A damaged projects list reads as fewer projects than there are (none, or a rebuild): never proof that a build's
    // project is gone, for as long as this server runs.
    writeFileSync(join(stateRoot(), "projects.json"), "{ not json");
    assert.equal(registryReadsWhole(), false, "a damaged projects list");
    rememberBuildWorktree("a-project-build-the-damage-hides", "feat/hidden", join(tmp, "hidden"));
    assert.deepEqual(pruneBuildWorktrees([org.id], whole()), [], "nothing is forgotten");
    resetBuildWorktreesForTest();
    assert.equal(rememberedBuildWorktree("a-project-build-the-damage-hides", "feat/hidden"), join(tmp, "hidden"));
  });

  test("then Merge Branch merges the adopted branch into its target, and Remove Worktree removes the tool's folder", async () => {
    const { sessionId } = first!;
    const wt = (await withWorktreePath(readBuild(project.id, sessionId)!, client))!.worktree;
    await assert.rejects(po.mergeCodingWorktree(project.id, sessionId), /feat\/pay has nothing to merge into master/);
    commit(wt.path, "pay.txt", "pay\n");
    const info = await po.mergeCodingWorktree(project.id, sessionId);
    assert.equal(readFileSync(join(client, "pay.txt"), "utf8"), "pay\n");
    const listed = info.sessions.find((s) => s.sessionId === sessionId)!;
    assert.deepEqual([listed.state, listed.merged], ["merged", true]);
    await po.removeCodingWorktree(project.id, sessionId);
    assert.equal(existsSync(wt.path), false);
    assert.equal(git(client, "branch", "--list", "feat/pay"), "", "a merged branch goes with it");
    forgetSessionTreesForTest(); // a restart
    const reads = sessionTreesStats.reads;
    const removed = readBuild(project.id, sessionId)!;
    assert.ok(removed.removed);
    assert.equal((await withWorktreePath(removed, client))?.worktree.path, wt.path, "the folder it had");
    await po.projectWorktrees(project.id);
    assert.equal(sessionTreesStats.reads, reads, "a removed build's conversation is never read to locate it");
  });

  test("an empty branch that took its target in goes with its worktree, and then reads Removed: nothing of it landed", async () => {
    setOwner(org.id, (await orgs.addPerson(org.id, { name: "Kim Lee", role: "Coach" })).id);
    let clock = Date.now();
    const made = (await (await post(project.id, { worktree: "later" })).json()) as { path: string; sessionId: string };
    const tree = toolCreate(client, "looked");
    await writeTreesElsewhere(made.path, [{ ...tree, baseBranch: "master", status: "active", session: made.sessionId, how: "created", at: 1 }]);
    await po.projectWorktrees(project.id);
    // The owner page's count before the branch takes anything in; every look a fresh one.
    const finished = async () => (await ownerHome(org.id, (clock += 3_600_000))).projects.find((p) => p.name === "Portal")!.finished;
    const before = await finished();
    commit(client, "elsewhere.txt", "e\n");
    git(tree.path, "merge", "-q", "master");
    assert.equal(await finished(), before, "taking its target in finishes nothing");
    const row = async () => (await po.projectWorktrees(project.id)).sessions.find((x) => x.sessionId === made.sessionId)!;
    const open = await row();
    assert.deepEqual([open.state, open.merged, open.ahead, offersMerge(open)], ["open", false, 0, false]);
    // Its target renamed: still none of its own, and nowhere to merge it.
    git(client, "branch", "-m", "master", "trunk");
    const lost = await row();
    assert.deepEqual([lost.merged, lost.ahead, offersMerge(lost)], [false, 0, false]);
    git(client, "branch", "-m", "trunk", "master");
    const confirm = (w: typeof open) => removeSentence(w, "f").filter((p) => typeof p === "string").join("");
    assert.match(confirm(open), /which has no commits of its own, go away/, "the confirm says what the removal below does");
    // The sidebar's Done, through its own reader; every look a fresh one.
    const done = async (id: string) => {
      resetBuildMerged(); // a fresh server
      const read = new Promise<void>((ok) => setBuildReader(async (r, root) => readWorktreeRefs(r.worktree, root).finally(() => setImmediate(ok))));
      buildMerged(readBuild(project.id, id)!, client);
      await read;
      return buildMerged(readBuild(project.id, id)!, client);
    };
    assert.equal(await done(made.sessionId), false, "not Done while its folder is there");
    await po.removeCodingWorktree(project.id, made.sessionId);
    assert.equal(git(client, "branch", "--list", "feat/looked"), "", "its branch goes, as before");
    assert.equal(await done(made.sessionId), false, "nor once it is removed");
    assert.equal(await finished(), before, "and the owner page never counts it finished");
    const gone = await row();
    assert.deepEqual([gone.state, gone.merged, gone.branchGone], ["removed", false, true]);
    assert.equal(landedAsRecorded(readBuild(project.id, made.sessionId)!), false, "and the session list and owner page say the same");
    // One removed before any page read it: what it held is read as it goes.
    const late = (await (await post(project.id, { worktree: "later" })).json()) as { path: string; sessionId: string };
    const worked = toolCreate(client, "worked");
    await writeTreesElsewhere(late.path, [{ ...worked, baseBranch: "master", status: "active", session: late.sessionId, how: "created", at: 1 }]);
    await po.projectWorktrees(project.id);
    commit(worked.path, "worked.txt", "w\n");
    const kept = (await po.projectWorktrees(project.id)).sessions.find((x) => x.sessionId === late.sessionId)!;
    assert.match(confirm(kept), /keeps its commits/);
    git(client, "merge", "-q", "feat/worked");
    assert.equal(await done(late.sessionId), true, "Done once its work landed");
    assert.equal(await finished(), before + 1);
    await po.removeCodingWorktree(project.id, late.sessionId);
    assert.equal(await done(late.sessionId), true);
    assert.equal(await finished(), before + 1, "and it stays so once removed");
    resetBuildMerged();
    assert.equal(landedAsRecorded(readBuild(project.id, late.sessionId)!), true, "work that landed still reads landed");
    // One committed and landed since the last read of it: its removal reads it first.
    const unread = (await (await post(project.id, { worktree: "later" })).json()) as { path: string; sessionId: string };
    const quick = toolCreate(client, "quick");
    await writeTreesElsewhere(unread.path, [{ ...quick, baseBranch: "master", status: "active", session: unread.sessionId, how: "created", at: 1 }]);
    await po.projectWorktrees(project.id);
    commit(quick.path, "quick.txt", "q\n");
    git(client, "merge", "-q", "feat/quick");
    await po.removeCodingWorktree(project.id, unread.sessionId);
    assert.equal(landedAsRecorded(readBuild(project.id, unread.sessionId)!), true, "work no page read before its removal still reads landed");
  });

  test("merged once, then given a new commit: whatever git fails at, and with its target gone, no place calls it finished", async () => {
    const made = (await (await post(project.id, { worktree: "later" })).json()) as { path: string; sessionId: string };
    const tree = toolCreate(client, "again");
    await writeTreesElsewhere(made.path, [{ ...tree, baseBranch: "master", status: "active", session: made.sessionId, how: "created", at: 1 }]);
    await po.projectWorktrees(project.id);
    commit(tree.path, "one.txt", "1\n");
    await po.mergeCodingWorktree(project.id, made.sessionId);
    let clock = Date.now() + 10 * 86_400_000;
    const finished = async () => (await ownerHome(org.id, (clock += 3_600_000))).projects.find((p) => p.name === "Portal")!.finished;
    const merged = await finished();
    // Git fails or is killed at the calls named, wherever they are made: a program of its name, first on PATH.
    const bin = join(tmp, "bin");
    mkdirSync(bin);
    const real = process.env.PATH!.split(":").map((d) => join(d, "git")).find((f) => existsSync(f))!;
    const fault = (how: string, what: string) => writeFileSync(join(bin, "git"), `#!/bin/sh\ncase "$*" in ${what ? `*"${what}"*) ${how};;` : ""} esac\nexec '${real}' "$@"\n`, { mode: 0o755 });
    const path = process.env.PATH;
    fault("", "");
    process.env.PATH = `${bin}:${path}`;
    try {
      let n = 0;
      for (const [how, what] of [["", ""], ["exit 128", "rev-list --count"], ["kill -9 $$", "rev-list --count"], ["kill -9 $$", "merge-base --is-ancestor"], ["kill -9 $$", "rev-parse --verify"], ["exit 128", "status --porcelain"], ["", "no target"]] as const) {
        const why = `${how} ${what}`;
        // Each look follows a new commit, so none is answered from one kept before.
        commit(tree.path, `new${n}.txt`, `${n++}\n`);
        if (what === "no target") git(client, "branch", "-m", "master", "trunk");
        else fault(how, what);
        const row = (await po.projectWorktrees(project.id)).sessions.find((x) => x.sessionId === made.sessionId)!;
        assert.deepEqual([row.merged, row.state, offersMerge(row)], [false, "open", true], why);
        resetBuildMerged();
        const read = new Promise<void>((ok) => setBuildReader(async (r, root) => readWorktreeRefs(r.worktree, root).finally(() => setImmediate(ok))));
        buildMerged(readBuild(project.id, made.sessionId)!, client);
        await read;
        assert.equal(buildMerged(readBuild(project.id, made.sessionId)!, client), false, `not Done: ${why}`);
        assert.equal(await finished(), merged - 1, `the owner page: ${why}`);
        assert.ok(readBuild(project.id, made.sessionId)!.configuration.includes(what === "no target" ? "unmerged" : "new-since-merge"), `the record: ${why}`);
      }
    } finally {
      process.env.PATH = path;
      git(client, "branch", "-m", "trunk", "master");
      resetBuildMerged();
    }
  });

  test("with the project's merge queue set up, Merge Branch is Land: the branch is queued at its head, nothing merged in the root; not set up, it merges", async () => {
    const { MergeQueues } = await import("./merge-queue/queue");
    const { setMergeQueuesForTest } = await import("./merge-queue/wire");
    const { ServedRule, setServedRule } = await import("./merge-queue/served");
    // The project is on the list; its setup is what each case's checks say (served.ts).
    const servedWith = (checks: "declared" | "unset") => setServedRule(new ServedRule({ listed: () => [{ root: client }], definitionAt: async () => ({ def: null, error: null }), checksOf: () => checks, ttlMs: 0 }));
    const held: string[] = [];
    const queuesWith = (checks: "declared" | "unset") =>
      new MergeQueues({
        base: join(tmp, "mq-state", checks),
        // The run waits: the entry stays in line while the test reads it.
        runMerge: (input) => new Promise((done) => (held.push(input.runId), input.signal.addEventListener("abort", () => done({ verdict: "void", notes: [], checks: [] })))),
        checksOf: () => checks,
        definitionAt: async () => ({ def: null, error: null }),
        log: () => {},
      });
    const res = await post(project.id, { worktree: "later" });
    const made = (await res.json()) as { path: string; sessionId: string };
    const tree = toolCreate(client, "queued");
    await writeTreesElsewhere(made.path, [{ ...tree, baseBranch: "master", status: "active", session: made.sessionId, how: "created", at: 1 }]);
    await po.projectWorktrees(project.id);
    commit(tree.path, "queued.txt", "q\n");
    const before = git(client, "rev-parse", "master");
    const setUp = queuesWith("declared");
    setMergeQueuesForTest(setUp);
    servedWith("declared");
    try {
      // Land pins the head the page showed, even when the branch moved past it since.
      const shown = (await po.projectWorktrees(project.id)).sessions.find((x) => x.sessionId === made.sessionId)!.head!;
      assert.equal(shown, git(tree.path, "rev-parse", "HEAD"));
      commit(tree.path, "later.txt", "later\n");
      await po.mergeCodingWorktree(project.id, made.sessionId, shown);
      const q = await setUp.get(client);
      const e = q.entries().find((x) => x.branch === "feat/queued")!;
      assert.ok(e, "queued");
      assert.equal(e.commit, shown, "the shown head, not the newer one");
      assert.equal(e.approval.by, "land-button");
      assert.equal(e.session, made.sessionId);
      assert.equal(git(client, "rev-parse", "master"), before, "nothing merged in the root");
      // The queue's refusal is the row's: already queued at that head is no error; a dirty tree is.
      writeFileSync(join(tree.path, "loose.txt"), "x\n");
      await assert.rejects(po.mergeCodingWorktree(project.id, made.sessionId), /uncommitted file/);
      rmSync(join(tree.path, "loose.txt"));
      // Any direct merge into the queue's target is refused, whoever sends it (the build's own merge act).
      const { actOrThrow } = await import("./org-engine");
      const { engineOrThrow, projectEnvelope } = await import("./projects/spaces");
      const { buildSid } = await import("./build-loadout");
      const out = await actOrThrow(engineOrThrow(project.id), buildSid(project.id, made.sessionId), "build/merge", { elsewhere: false }, projectEnvelope(project.id, { by: "operator", attended: true }), { settle: true }).catch((err: Error) => ({ effects: [{ error: err.message }] }));
      const refused = (out.effects ?? []).find((x: { error?: string }) => x.error)?.error ?? "";
      assert.match(refused, /master takes branches only through the merge queue: Land the branch instead \(nothing was merged\)/);
      assert.equal(git(client, "rev-parse", "master"), before, "still nothing merged");
      await setUp.stop();
      // Not set up: Merge Branch merges in the root as before.
      setMergeQueuesForTest(queuesWith("unset"));
      servedWith("unset");
      await po.mergeCodingWorktree(project.id, made.sessionId);
      assert.equal(readFileSync(join(client, "queued.txt"), "utf8"), "q\n");
    } finally {
      await (await import("./merge-queue/wire")).mergeQueues()?.stop();
      setMergeQueuesForTest(null);
      setServedRule(null);
    }
  });

  test("the page's read adopts too (a session run in a terminal); with no base branch recorded, the target is the root's branch then", async () => {
    const res = await post(project.id, { worktree: "later" });
    const made = (await res.json()) as { path: string; sessionId: string };
    git(client, "checkout", "-q", "-b", "trunk");
    const tree = toolCreate(client, "terminal");
    await writeTreesElsewhere(made.path, [{ ...tree, status: "active", session: made.sessionId, how: "created", at: 1 }]);
    const listed = (await po.projectWorktrees(project.id)).sessions.find((s) => s.sessionId === made.sessionId)!;
    assert.deepEqual([listed.branch, listed.target, listed.worktree, listed.state], ["feat/terminal", "trunk", tree.path, "open"]);
    git(client, "checkout", "-q", "master");
  });

  test("adopted mid-turn by the page's read, its commit note waits for the turn's end (a running turn refuses notes)", async () => {
    const res = await post(project.id, { worktree: "later" });
    const made = (await res.json()) as { path: string; sessionId: string };
    const tree = toolCreate(client, "midturn");
    await writeTrees(made.path, [{ ...tree, baseBranch: "master", status: "active", session: made.sessionId, how: "created", at: 1 }]);
    const session = piSession(await acquireChat(made.path)) as unknown as { _emit(e: unknown): void; isStreaming?: boolean };
    Object.defineProperty(session, "isStreaming", { get: () => true, configurable: true });
    const listed = (await po.projectWorktrees(project.id)).sessions.find((s) => s.sessionId === made.sessionId)!;
    assert.equal(listed.branch, "feat/midturn", "adopted on the page's read, mid-turn");
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(notes(made.path), [], "no note while its turn runs");
    delete session.isStreaming;
    session._emit({ type: "agent_settled" });
    const [note] = await noteIn(made.path);
    assert.equal(note?.content, po.codingWorktreeParagraph({ branch: "feat/midturn", target: "master" }));
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(notes(made.path).length, 1, "once");
  });

  test("a worktree the session merged already is adopted (it offers Remove Worktree); none of its own: nothing", async () => {
    const res = await post(project.id, { worktree: "later" });
    const made = (await res.json()) as { path: string; sessionId: string };
    assert.equal(await adoptableTree(undefined, made.sessionId, client), null);
    assert.equal(await adoptableTree({ version: 1, trees: [] }, made.sessionId, client), null);
    const tree = toolCreate(client, "quick");
    const set = { version: 1 as const, trees: [{ ...tree, baseBranch: "master", status: "merged" as const, session: made.sessionId, how: "created" as const, at: 1 }] };
    assert.equal((await adoptableTree(set, made.sessionId, client))?.branch, "feat/quick");
  });

  test('the project page\'s New Coding Session still cuts its worktree at create ("now")', async () => {
    const res = await post(project.id, { worktree: "now" });
    assert.equal(res.status, 201);
    const made = (await res.json()) as { worktree?: { branch: string } };
    assert.match(made.worktree?.branch ?? "", /^sova\/coding-[0-9a-f]{6}$/);
  });
});
