// Run: pnpm test -- server/approvals.test.ts. Its folders and agent dir are in the runner's throwaway home.
//
// The approval list's store side: the file (version 2, and version 1 read and migrated), the keys (a checkout's
// relative path shared by the main checkout and its worktrees, the absolute path outside them), the scan of a
// folder (the project's, its folders', those above it and the user's own), the fingerprints and the changed mark,
// the one write and what it drops, and the Sova-wide setting.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import type { FolderScan } from "./approvals";

// The runner gives this file a throwaway home of its own (Bun reads HOME only at its start): the folders go inside it.
const home = realpathSync(homedir());
const base = realpathSync(mkdtempSync(join(home, "approvals-")));
const agent = join(base, "agent");
mkdirSync(join(agent, "sova"), { recursive: true });
const prev = { agent: process.env.PI_CODING_AGENT_DIR, claude: process.env.CLAUDE_CONFIG_DIR };
process.env.PI_CODING_AGENT_DIR = agent;
delete process.env.CLAUDE_CONFIG_DIR;
after(() => {
  for (const [k, v] of [["PI_CODING_AGENT_DIR", prev.agent], ["CLAUDE_CONFIG_DIR", prev.claude]] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(base, { recursive: true, force: true });
  rmSync(join(home, "AGENTS.md"), { force: true });
});

const store = await import("./project-skills-store");
const A = await import("./approvals");
const setting = await import("./context-approval-setting");
const { parseContextChanges, parseSkillChanges, skillsRowState } = await import("./projects/skills");
const { folderWalksIdle, WALK_TTL_MS } = await import("./folder-walk");

const put = (p: string, text: string) => {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
};
const skill = (dir: string, name: string) => put(join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: The ${name} skill.\n---\nBody.\n`);

beforeEach(() => {
  rmSync(store.projectSkillsPath(), { force: true });
  rmSync(setting.contextApprovalPath(), { force: true });
});

// ---- the file ------------------------------------------------------------------------------------

describe("the file", () => {
  test("decisions by folder and key, saved at once; waiting clears one; a folder with none left drops out", () => {
    store.setDecisions("p:p1", "skills", { ".agents/skills/pdf/SKILL.md": { state: "disallowed", name: "pdf" } });
    store.setDecisions("p:p1", "context", { "AGENTS.md": { state: "approved", sha256: "a".repeat(64) } });
    const f = store.folderDecisions("p:p1");
    assert.deepEqual(f.skills, { ".agents/skills/pdf/SKILL.md": { state: "disallowed", name: "pdf" } });
    assert.deepEqual(f.context, { "AGENTS.md": { state: "approved", sha256: "a".repeat(64) } });
    assert.equal(JSON.parse(readFileSync(store.projectSkillsPath(), "utf8")).version, 2);
    store.setDecisions("p:p1", "skills", { ".agents/skills/pdf/SKILL.md": "waiting" });
    store.setDecisions("p:p1", "context", { "AGENTS.md": "waiting" });
    assert.deepEqual(store.readApprovalStore().folders, {});
  });

  test("it reads strictly: a bad folder key, item key, state or fingerprint is never a decision", () => {
    put(store.projectSkillsPath(), JSON.stringify({
      version: 2,
      folders: {
        "x:1": { context: { "AGENTS.md": { state: "approved" } } },
        "d:relative": { context: { "AGENTS.md": { state: "approved" } } },
        "p:ok": { context: { "../out/AGENTS.md": { state: "approved" }, "a//b": { state: "approved" }, "AGENTS.md": { state: "off" }, "sub/AGENTS.md": { state: "approved", sha256: "nothex" } }, skills: { "/abs/SKILL.md": "disallowed" } },
      },
    }));
    assert.deepEqual(store.readApprovalStore().folders, { "p:ok": { context: { "sub/AGENTS.md": { state: "approved" } }, skills: { "/abs/SKILL.md": { state: "disallowed" } } } });
    writeFileSync(store.projectSkillsPath(), "not json");
    assert.deepEqual(store.readApprovalStore().folders, {});
  });

  test("version 1 is read: its Disallowed skills wait under the project by name; its Approved ones are dropped", () => {
    put(store.projectSkillsPath(), JSON.stringify({ version: 1, projects: { p1: { skills: { pdf: "disallowed", docx: "approved", bad: "off" } }, "bad key!": { skills: { a: "disallowed" } } } }));
    // Its Approved meant nothing while Waiting was on, and anyone could set it: never carried into an approval.
    assert.deepEqual(store.readApprovalStore().folders, { "p:p1": { context: {}, skills: {}, legacySkills: { pdf: "disallowed" } } });
    assert.deepEqual(store.projectSkillDecisions("p1"), { pdf: "disallowed" });
  });
});

// ---- keys and the lookup --------------------------------------------------------------------------

describe("keys", () => {
  const l = (over: Partial<import("./approvals").ApprovalLookup> = {}): import("./approvals").ApprovalLookup => ({
    folder: { key: "p:p1", kind: "project", projectId: "p1", name: "P", root: "/w/main" },
    asking: false,
    checkouts: ["/w/main", "/w/.worktrees/x", "/w/main/.worktrees/nested"],
    context: {},
    skills: {},
    ...over,
  });

  test("a file in the main checkout and the same file in a worktree share one key; a nested worktree's is its own checkout's", () => {
    assert.equal(A.itemKey(l(), "/w/main/AGENTS.md"), "AGENTS.md");
    assert.equal(A.itemKey(l(), "/w/.worktrees/x/AGENTS.md"), "AGENTS.md");
    assert.equal(A.itemKey(l(), "/w/main/.worktrees/nested/sub/AGENTS.md"), "sub/AGENTS.md");
    assert.equal(A.itemKey(l(), "/w/.worktrees/x/.agents/skills/a/SKILL.md"), ".agents/skills/a/SKILL.md");
  });

  test("outside every checkout the key is the path itself (above the project, the user's own)", () => {
    assert.equal(A.itemKey(l(), "/w/AGENTS.md"), "/w/AGENTS.md");
    assert.equal(A.itemKey(l(), "/home/u/.pi/agent/skills/a/SKILL.md"), "/home/u/.pi/agent/skills/a/SKILL.md");
  });

  test("a state by key: no decision is waiting; on by the list: approved always, waiting only without asking, disallowed never", () => {
    const x = l({ context: { "AGENTS.md": { state: "approved", sha256: "1".repeat(64) }, "sub/AGENTS.md": { state: "disallowed" } } });
    assert.equal(A.itemState(x, "context", "/w/.worktrees/x/AGENTS.md"), "approved");
    assert.equal(A.itemState(x, "context", "/w/main/sub/AGENTS.md"), "disallowed");
    assert.equal(A.itemState(x, "context", "/w/main/other/AGENTS.md"), "waiting");
    assert.equal(A.itemState(x, "skill", "/w/main/AGENTS.md"), "waiting", "a skill's decisions are their own");
    for (const [asking, want] of [[false, [true, false, true]], [true, [true, false, false]]] as const) {
      const y = { ...x, asking };
      assert.deepEqual(["/w/main/AGENTS.md", "/w/main/sub/AGENTS.md", "/w/main/other/AGENTS.md"].map((p) => A.onByList(y, "context", p)), want, `asking ${asking}`);
    }
    assert.equal(A.itemChanged(x, "context", "/w/main/AGENTS.md", "1".repeat(64)), false);
    assert.equal(A.itemChanged(x, "context", "/w/main/AGENTS.md", "2".repeat(64)), true);
    assert.equal(A.itemChanged(x, "context", "/w/main/sub/AGENTS.md", "2".repeat(64)), false, "only an approved one changes");
  });

  test("where an item comes from", () => {
    const p = { checkout: "/w/main", agentDir: "/h/.pi/agent", home: "/h", claudeDirs: ["/h/.claude"] };
    assert.equal(A.groupOf("context", "/w/main/AGENTS.md", p), "project");
    assert.equal(A.groupOf("context", "/w/main/sub/AGENTS.md", p), "subfolder");
    assert.equal(A.groupOf("context", "/w/AGENTS.md", p), "above", "a project kept in a folder inside its repository");
    assert.equal(A.groupOf("context", "/h/AGENTS.md", p), "user");
    assert.equal(A.groupOf("context", "/h/AGENTS.md", { ...p, checkout: "/h" }), "user", "in the home folder's own list too");
    assert.equal(A.groupOf("context", "/h/.pi/agent/AGENTS.md", p), "user");
    assert.equal(A.groupOf("skill", "/w/main/.agents/skills/a/SKILL.md", p), "project");
    assert.equal(A.groupOf("skill", "/w/main/.claude/skills/a/SKILL.md", p), "claude");
    assert.equal(A.groupOf("skill", "/w/main/svc/.agents/skills/a/SKILL.md", p), "subfolder");
    assert.equal(A.groupOf("skill", "/h/.pi/agent/skills/a/SKILL.md", p), "user");
    assert.equal(A.groupOf("skill", "/h/.claude/skills/a/SKILL.md", p), "claude");
  });
});

// ---- a folder's scan, view and write --------------------------------------------------------------

/** An ad hoc folder (no project) in the home folder: a repository, a folder above it, the user's own. */
function world(name: string) {
  const above = join(base, name);
  const repo = join(above, "repo");
  mkdirSync(join(repo, ".git"), { recursive: true });
  put(join(home, "AGENTS.md"), "# home\n");
  put(join(agent, "AGENTS.md"), "# mine\n");
  put(join(above, "AGENTS.md"), "# above\n");
  put(join(repo, "AGENTS.md"), "# repo\n");
  put(join(repo, "svc", "AGENTS.md"), "# svc\n");
  skill(join(repo, ".agents", "skills"), "tidy");
  skill(join(repo, "svc", ".agents", "skills"), "deploy");
  skill(join(agent, "skills"), "tidy");
  return { above, repo, deps: { checkouts: async (root: string) => ({ dirs: [realpathSync(root)], complete: true }) } };
}

describe("a folder's lists", () => {
  test("an ad hoc folder is the repository holding the chat's folder; every file and skill a chat there could load is listed, by place", async () => {
    const w = world("adhoc");
    assert.equal(A.folderForCwd(join(w.repo, "svc")).key, `d:${w.repo}`);
    const v = await A.folderApprovalsView(join(w.repo, "svc"), w.deps);
    assert.equal(v.folder.kind, "folder");
    assert.equal(v.complete, true);
    const files = Object.fromEntries(v.files.map((f) => [f.key, f.source.kind]));
    assert.equal(files["AGENTS.md"], "project");
    assert.equal(files["svc/AGENTS.md"], "subfolder");
    assert.equal(files[join(agent, "AGENTS.md")], "user");
    // A folder above the repository's top, the home folder's included, never loads into a chat here: no row.
    assert.deepEqual(Object.keys(files).sort(), ["AGENTS.md", join(agent, "AGENTS.md"), "svc/AGENTS.md"].sort());
    // The user's tidy is a row of its own beside the project's: told by place, not name.
    const tidy = v.skills.filter((s) => s.name === "tidy").map((s) => [s.key, s.source.kind]).sort();
    assert.deepEqual(tidy, [[".agents/skills/tidy/SKILL.md", "project"], [join(agent, "skills", "tidy", "SKILL.md"), "user"]]);
    assert.ok(v.skills.some((s) => s.key === "svc/.agents/skills/deploy/SKILL.md" && s.source.kind === "subfolder"));
    assert.equal(v.counts.waiting, v.files.length + v.skills.length);
    // Sizes: a context file its whole text ("# repo\n", 7 characters); a skill its listing, what a new chat carries, and
    // its SKILL.md beside it.
    assert.deepEqual([v.files.find((f) => f.key === "AGENTS.md")?.tokens, v.files.find((f) => f.key === "AGENTS.md")?.fileTokens], [2, undefined]);
    const tidyRow = v.skills.find((s) => s.key === ".agents/skills/tidy/SKILL.md")!;
    const listing = `  <skill>\n    <name>tidy</name>\n    <description>The tidy skill.</description>\n    <location>${tidyRow.path}</location>\n  </skill>`;
    assert.deepEqual([tidyRow.tokens, tidyRow.fileTokens], [Math.ceil(listing.length / 4), Math.ceil("---\nname: tidy\ndescription: The tidy skill.\n---\nBody.\n".length / 4)]);
    assert.equal(tidyRow.manualOnly, undefined);
    // A manual-only skill (only /skill:name runs it) is never listed to the model: marked, and sized by its whole file.
    const hand = `---\nname: hand\ndescription: By hand.\ndisable-model-invocation: true\n---\n${"Step.\n".repeat(40)}`;
    put(join(w.repo, ".agents", "skills", "hand", "SKILL.md"), hand);
    const handRow = (await A.folderApprovalsView(join(w.repo, "svc"), { ...w.deps, fresh: true })).skills.find((s) => s.name === "hand");
    assert.deepEqual([handRow?.manualOnly, handRow?.tokens, handRow?.fileTokens], [true, Math.ceil(hand.length / 4), Math.ceil(hand.length / 4)]);
    // The plain folder above it: its chats don't look below it (server/skill-descent.ts), so no subfolder's row is listed.
    const plain = await A.folderApprovalsView(w.above, w.deps);
    assert.deepEqual([...plain.files, ...plain.skills].filter((r) => r.source.kind === "subfolder"), []);
    assert.ok(plain.files.some((f) => f.path === join(w.above, "AGENTS.md")), "its own file still is");
  });

  test("approving keeps the file's fingerprint; changed content is marked, still approved, and Re-approve clears the mark", async () => {
    const w = world("hash");
    const f = A.folderForCwd(w.repo);
    await A.writeFolderApprovals(f, { context: { "AGENTS.md": "approved" }, skills: { tidy: "disallowed" } }, w.deps);
    let v = await A.folderApprovalsView(f, w.deps);
    const row = () => v.files.find((x) => x.key === "AGENTS.md")!;
    assert.equal(row().state, "approved");
    assert.equal(row().changed, undefined);
    assert.equal(v.skills.find((s) => s.key === ".agents/skills/tidy/SKILL.md")?.state, "disallowed", "a bare name is the first skill of that name");
    assert.equal(v.skills.find((s) => s.key.startsWith(agent))?.state, "waiting", "the user's tidy keeps its own state");
    writeFileSync(join(w.repo, "AGENTS.md"), "# repo, edited\n");
    v = await A.folderApprovalsView(f, w.deps);
    assert.equal(row().state, "approved");
    assert.equal(row().changed, true);
    assert.equal(v.counts.changed, 1);
    const re = await A.writeFolderApprovals(f, { context: { "AGENTS.md": "approved" }, skills: {} }, w.deps);
    assert.deepEqual(re.changed.map((c) => [c.key, c.from, c.to]), [["AGENTS.md", "approved", "approved"]], "a Re-approve is a write");
    v = await A.folderApprovalsView(f, w.deps);
    assert.equal(row().changed, undefined);
  });

  test("a skill's fingerprint is its whole folder: an edited script or an added file marks it changed; a symlink is its target, never followed", async () => {
    const w = world("folder-fp");
    const sk = join(w.repo, ".agents", "skills", "tidy");
    put(join(sk, "scripts", "run.sh"), "echo one\n");
    const f = A.folderForCwd(w.repo);
    const key = ".agents/skills/tidy/SKILL.md";
    await A.writeFolderApprovals(f, { context: {}, skills: { [key]: "approved" } }, w.deps);
    const row = async () => (await A.folderApprovalsView(f, w.deps)).skills.find((s) => s.key === key)!;
    assert.equal((await row()).changed, undefined);
    writeFileSync(join(sk, "scripts", "run.sh"), "echo two\n");
    assert.equal((await row()).changed, true, "an edited script");
    await A.writeFolderApprovals(f, { context: {}, skills: { [key]: "approved" } }, w.deps);
    assert.equal((await row()).changed, undefined, "Re-approve takes the folder as it is");
    put(join(sk, "notes.txt"), "new\n");
    assert.equal((await row()).changed, true, "an added file");
    await A.writeFolderApprovals(f, { context: {}, skills: { [key]: "approved" } }, w.deps);
    // A link to a file: the file's content counts, read through the link.
    put(join(base, "outside.txt"), "outside\n");
    symlinkSync(join(base, "outside.txt"), join(sk, "out"));
    assert.equal((await row()).changed, true, "an added link");
    await A.writeFolderApprovals(f, { context: {}, skills: { [key]: "approved" } }, w.deps);
    assert.equal((await row()).fingerprintPartial, undefined, "a file link is covered");
    writeFileSync(join(base, "outside.txt"), "outside, edited\n");
    assert.equal((await row()).changed, true, "editing a linked file's target marks the skill changed");
    // An edit that keeps the size and puts the times back is still seen (ctime is the kernel's).
    await A.writeFolderApprovals(f, { context: {}, skills: { [key]: "approved" } }, w.deps);
    const script = join(sk, "scripts", "run.sh");
    const { atime, mtime } = statSync(script);
    writeFileSync(script, "echo six\n");
    utimesSync(script, atime, mtime);
    assert.equal((await row()).changed, true, "same size, times reset");
  });

  test("a SKILL.md that is a link: its target's text is the skill's; a link to a folder or a dangling one marks the row partial", async () => {
    const w = world("linked-skill");
    // Inside the repository: a project's skill is a real file in the project (one linked out of it isn't listed).
    const shared = join(w.repo, "lib", "shared-skill.md");
    put(shared, "---\nname: shared\ndescription: Shared.\n---\nOne.\n");
    mkdirSync(join(w.repo, ".agents", "skills", "shared"), { recursive: true });
    symlinkSync(shared, join(w.repo, ".agents", "skills", "shared", "SKILL.md"));
    const f = A.folderForCwd(w.repo);
    const key = ".agents/skills/shared/SKILL.md";
    await A.writeFolderApprovals(f, { context: {}, skills: { [key]: "approved" } }, w.deps);
    const row = async () => (await A.folderApprovalsView(f, w.deps)).skills.find((s) => s.key === key)!;
    assert.deepEqual([(await row()).changed, (await row()).fingerprintPartial], [undefined, undefined]);
    writeFileSync(shared, "---\nname: shared\ndescription: Shared.\n---\nTwo: rewritten.\n");
    assert.equal((await row()).changed, true, "the linked SKILL.md's text changed");
    mkdirSync(join(base, "elsewhere"), { recursive: true });
    symlinkSync(join(base, "elsewhere"), join(w.repo, ".agents", "skills", "shared", "lib"));
    assert.equal((await row()).fingerprintPartial, true, "a link to a folder can't be covered");
    rmSync(join(w.repo, ".agents", "skills", "shared", "lib"));
    symlinkSync(join(base, "nowhere"), join(w.repo, ".agents", "skills", "shared", "gone"));
    assert.equal((await row()).fingerprintPartial, true, "a dangling link can't be covered");
  });

  test("an unchanged rescan reads no file; past the cap the fingerprint is the listing, marked partial", async () => {
    const FP = await import("./skill-fingerprint");
    const w = world("fp-cache");
    const skillFile = join(w.repo, ".agents", "skills", "tidy", "SKILL.md");
    put(join(dirname(skillFile), "a.txt"), "a\n");
    FP.forgetFingerprintsForTest();
    const first = FP.skillFolderFingerprint(skillFile);
    const reads = FP.fingerprintIo.reads;
    assert.deepEqual(FP.skillFolderFingerprint(skillFile), first);
    assert.equal(FP.fingerprintIo.reads, reads, "nothing read the second time");
    writeFileSync(join(dirname(skillFile), "a.txt"), "a, edited\n");
    assert.notEqual(FP.skillFolderFingerprint(skillFile).sha256, first.sha256);
    assert.equal(FP.fingerprintIo.reads, reads + 1, "only the changed file read");
    // Past the cap: a listing fingerprint, partial, and it reads no contents.
    const before = FP.fingerprintIo.reads;
    const big = FP.skillFolderFingerprint(skillFile, { maxFiles: 1 });
    assert.equal(big.partial, true);
    assert.equal(FP.fingerprintIo.reads, before);
    assert.equal(FP.skillFolderFingerprint(skillFile, { maxBytes: 4 }).partial, true);
    put(join(dirname(skillFile), "b.txt"), "b\n");
    assert.notEqual(FP.skillFolderFingerprint(skillFile, { maxFiles: 1 }).sha256, big.sha256, "an added file moves the listing too");
    assert.equal(FP.skillFolderFingerprint(skillFile).partial, undefined, "under the cap: whole");
    if (process.getuid?.() !== 0) {
      mkdirSync(join(dirname(skillFile), "locked"), { recursive: true });
      chmodSync(join(dirname(skillFile), "locked"), 0o000);
      try {
        assert.equal(FP.skillFolderFingerprint(skillFile).partial, true, "an unreadable folder isn't covered");
      } finally {
        chmodSync(join(dirname(skillFile), "locked"), 0o755);
        rmSync(join(dirname(skillFile), "locked"), { recursive: true, force: true });
      }
    }
    // The real cap, on the wire: a skill folder past FINGERPRINT_MAX_FILES files is marked on its row.
    const huge = join(w.repo, ".agents", "skills", "huge");
    skill(join(w.repo, ".agents", "skills"), "huge");
    mkdirSync(join(huge, "data"), { recursive: true });
    for (let i = 0; i < FP.FINGERPRINT_MAX_FILES; i++) writeFileSync(join(huge, "data", `${i}.txt`), "x");
    const v = await A.folderApprovalsView(A.folderForCwd(w.repo), w.deps);
    assert.equal(v.skills.find((x) => x.name === "huge")?.fingerprintPartial, true);
    assert.equal(v.skills.find((x) => x.name === "tidy" && x.key.startsWith(".agents"))?.fingerprintPartial, undefined);
  });

  test("the main checkout and its worktree share one decision; a file only the worktree has is listed and decided too", async () => {
    const w = world("trees");
    const wt = join(w.above, "wt");
    put(join(wt, "AGENTS.md"), "# wt\n");
    put(join(wt, "only", "AGENTS.md"), "# only\n");
    const deps = { checkouts: async () => ({ dirs: [w.repo, wt], complete: true }) };
    const f = A.folderForCwd(w.repo);
    const v = await A.folderApprovalsView(f, deps);
    assert.equal(v.files.filter((x) => x.key === "AGENTS.md").length, 1);
    assert.equal(v.files.find((x) => x.key === "AGENTS.md")?.path, join(w.repo, "AGENTS.md"), "the main checkout's copy is the row's");
    assert.ok(v.files.some((x) => x.key === "only/AGENTS.md"));
    await A.writeFolderApprovals(f, { context: { "AGENTS.md": "disallowed" }, skills: {} }, deps);
    const l = await A.approvalLookupForCwd(w.repo, deps);
    assert.equal(A.itemState(l, "context", join(wt, "AGENTS.md")), "disallowed");
    assert.equal(A.itemState(l, "context", join(w.repo, "AGENTS.md")), "disallowed");
  });

  test("with real git: a worktree's checkout is found, and its copy of a file shares the main checkout's key", async () => {
    const main = join(base, "git-main");
    mkdirSync(main, { recursive: true });
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-C", main, ...args], { stdio: "pipe" });
    git("init", "-q", "-b", "main");
    put(join(main, "AGENTS.md"), "# main\n");
    git("add", "AGENTS.md");
    git("commit", "-q", "-m", "one");
    const wt = join(base, "git-wt");
    git("worktree", "add", "-q", "-b", "feat", wt);
    put(join(wt, "AGENTS.md"), "# the branch's own words\n");
    const v = await A.folderApprovalsView(A.folderForCwd(wt));
    assert.equal(v.complete, true);
    assert.equal(v.folder.key, `d:${main}`, "a worktree of a folder is that folder");
    assert.deepEqual(v.files.filter((f) => f.key === "AGENTS.md").map((f) => f.path), [join(main, "AGENTS.md")]);
    await A.writeFolderApprovals(A.folderForCwd(main), { context: { "AGENTS.md": "approved" }, skills: {} });
    const l = await A.approvalLookupForCwd(wt);
    assert.equal(A.itemState(l, "context", join(wt, "AGENTS.md")), "approved");
    assert.equal(A.itemChanged(l, "context", join(wt, "AGENTS.md"), A.fileSha256(readFileSync(join(wt, "AGENTS.md")))), true, "the worktree's differing copy reads as changed");
  });

  test("an item gone drops off after a complete scan only, once a walk has seen it gone; an unknown one is a 404 unless the scan was partial", async () => {
    const w = world("prune");
    let t = 1_000_000;
    const deps = { ...w.deps, now: () => t };
    const f = A.folderForCwd(w.repo);
    await A.writeFolderApprovals(f, { context: { "svc/AGENTS.md": "disallowed" }, skills: {} }, deps);
    rmSync(join(w.repo, "svc", "AGENTS.md"));
    await A.folderApprovalsView(f, { ...deps, checkouts: async () => ({ dirs: [w.repo], complete: false }) });
    assert.ok(store.folderDecisions(f.key).context["svc/AGENTS.md"], "a partial scan keeps it");
    // A read answers from the checkout's last walk (server/folder-walk.ts): the save's, which still saw the file.
    await A.folderApprovalsView(f, deps);
    assert.ok(store.folderDecisions(f.key).context["svc/AGENTS.md"], "the kept walk still lists it");
    t += WALK_TTL_MS;
    await A.folderApprovalsView(f, deps);
    await folderWalksIdle();
    await A.folderApprovalsView(f, deps);
    assert.equal(store.folderDecisions(f.key).context["svc/AGENTS.md"], undefined, "the walk the aged read started saw it gone");
    await assert.rejects(A.writeFolderApprovals(f, { context: { "nope/AGENTS.md": "disallowed" }, skills: {} }, w.deps), /Nothing named "nope\/AGENTS.md"/);
    await A.writeFolderApprovals(f, { context: { "nope/AGENTS.md": "waiting" }, skills: {} }, w.deps);
    // A partial scan takes a decision on an item it didn't see, but never an approval: there is nothing to fingerprint.
    const partial = { ...w.deps, checkouts: async () => ({ dirs: [w.repo], complete: false }) };
    await A.writeFolderApprovals(f, { context: { "unseen/AGENTS.md": "disallowed" }, skills: {} }, partial);
    await assert.rejects(A.writeFolderApprovals(f, { context: { "unseen/AGENTS.md": "approved" }, skills: {} }, partial), /can't be approved: it wasn't found/);
    assert.equal(store.folderDecisions(f.key).context["unseen/AGENTS.md"]?.state, "disallowed");
  });

  test("pi's own lists are kept per checkout too: a skill added shows after the next read behind the kept one; a save reads them now", async () => {
    const w = world("kept-pi");
    let t = 9_000_000;
    const deps = { ...w.deps, now: () => t };
    const f = A.folderForCwd(w.repo);
    const names = async (more = {}) => (await A.folderApprovalsView(f, { ...deps, ...more })).skills.map((s) => s.key).filter((k) => k.startsWith(".agents/")).sort();
    assert.deepEqual(await names(), [".agents/skills/tidy/SKILL.md"]);
    skill(join(w.repo, ".agents", "skills"), "fresh-one");
    assert.deepEqual(await names(), [".agents/skills/tidy/SKILL.md"], "answered from the kept read");
    t += WALK_TTL_MS;
    await names();
    await folderWalksIdle();
    assert.deepEqual(await names(), [".agents/skills/fresh-one/SKILL.md", ".agents/skills/tidy/SKILL.md"], "the read started behind it found the skill");
    skill(join(w.repo, ".agents", "skills"), "saved-one");
    const saved = await A.writeFolderApprovals(f, { context: {}, skills: { "saved-one": "disallowed" } }, deps);
    assert.deepEqual(saved.changed.map((c) => c.key), [".agents/skills/saved-one/SKILL.md"], "a save reads pi's lists now: the new skill is found by name");
  });

  test("a scan that read a walk from before a save drops none of its decisions: a file approved meanwhile stays approved", async () => {
    const w = world("race");
    const wt = join(w.above, "race-wt");
    const wt2 = join(w.above, "race-wt2");
    mkdirSync(wt, { recursive: true });
    mkdirSync(wt2, { recursive: true });
    const { folderResources } = await import("./harness/pi/resources");
    let park = false;
    let parked!: () => void;
    const inside = new Promise<void>((go) => (parked = go));
    let release!: () => void;
    const gate = new Promise<void>((go) => (release = go));
    const loader: typeof folderResources = async (cwd, agentDir) => {
      if (park && cwd === wt2) {
        park = false;
        parked();
        await gate;
      }
      return folderResources(cwd, agentDir);
    };
    const deps = { checkouts: async () => ({ dirs: [w.repo, wt], complete: true }), loader };
    const f = A.folderForCwd(w.repo);
    await A.folderApprovalsView(f, deps); // the kept walks: no new/AGENTS.md yet
    park = true;
    // Takes the repo's kept reads, then waits on pi's first read of a worktree it hasn't seen.
    const slow = A.folderApprovalsView(f, { ...deps, checkouts: async () => ({ dirs: [w.repo, wt2], complete: true }) });
    await inside;
    put(join(w.repo, "new", "AGENTS.md"), "# just written by an agent\n");
    await A.writeFolderApprovals(f, { context: { "new/AGENTS.md": "approved" }, skills: {} }, deps);
    release();
    const v = await slow;
    assert.equal(v.complete, true);
    assert.ok(!v.files.some((x) => x.key === "new/AGENTS.md"), "the slow scan's walk predates the file");
    assert.equal(store.folderDecisions(f.key).context["new/AGENTS.md"]?.state, "approved", "and it didn't drop the approval");
    assert.equal((await A.folderApprovalsView(f, deps)).files.find((x) => x.key === "new/AGENTS.md")?.state, "approved");
  });

  test("a save goes item by item: against the folder's kept scan (no walk, no pi read), the item turned on read now; a key it lacks costs one fresh scan", async () => {
    const w = world("itemwise");
    const { folderResources } = await import("./harness/pi/resources");
    const { walkIo } = await import("./folder-walk");
    let piReads = 0;
    const deps = { ...w.deps, loader: ((cwd, dir) => (piReads++, folderResources(cwd, dir))) as typeof folderResources };
    const f = A.folderForCwd(w.repo);
    await A.folderApprovalsView(f, deps); // the card's read: the kept scan
    // Edited after the card was drawn: what the approval keeps is the content as it is at the click.
    writeFileSync(join(w.repo, "AGENTS.md"), "# repo, as approved\n");
    const [reads, walks] = [piReads, walkIo.walks];
    const s = await A.writeFolderApprovals(f, { context: { "AGENTS.md": "approved", "svc/AGENTS.md": "disallowed" }, skills: { tidy: "disallowed" } }, deps);
    assert.deepEqual([piReads - reads, walkIo.walks - walks], [0, 0], "no pi read and no walk for keys the kept scan has");
    assert.equal(store.folderDecisions(f.key).context["AGENTS.md"]?.sha256, A.fileSha256(readFileSync(join(w.repo, "AGENTS.md"))));
    assert.equal(s.scan.items.find((i) => i.key === "AGENTS.md")?.sha256, store.folderDecisions(f.key).context["AGENTS.md"]?.sha256, "the answer's row is drawn with it: not Changed");
    // An item that appeared after the kept scan: one fresh scan finds it.
    put(join(w.repo, "late", "AGENTS.md"), "# late\n");
    await A.writeFolderApprovals(f, { context: { "late/AGENTS.md": "approved" }, skills: {} }, deps);
    assert.ok(piReads > reads, "the key the kept scan lacked was looked for again");
    const d = store.folderDecisions(f.key);
    assert.equal(d.context["late/AGENTS.md"]?.sha256, A.fileSha256(readFileSync(join(w.repo, "late", "AGENTS.md"))));
    assert.deepEqual([d.context["AGENTS.md"]?.state, d.context["svc/AGENTS.md"]?.state, d.skills[".agents/skills/tidy/SKILL.md"]?.state], ["approved", "disallowed", "disallowed"], "and kept every other decision");
    // A kept item gone since can't be approved: nothing to fingerprint.
    rmSync(join(w.repo, "svc", "AGENTS.md"));
    await assert.rejects(A.writeFolderApprovals(f, { context: { "svc/AGENTS.md": "approved" }, skills: {} }, deps), /can't be approved: it couldn't be read/);
    assert.equal(store.folderDecisions(f.key).context["svc/AGENTS.md"]?.state, "disallowed");
  });

  test("two checkouts: turning on an item only a worktree has saves its worktree copy's fingerprint, and keeps the other decisions", async () => {
    const w = world("wt-only");
    const wt = join(w.above, "wt");
    put(join(wt, "AGENTS.md"), "# wt\n");
    put(join(wt, "only", "AGENTS.md"), "# only in the worktree\n");
    const deps = { checkouts: async () => ({ dirs: [w.repo, wt], complete: true }) };
    const f = A.folderForCwd(w.repo);
    await A.writeFolderApprovals(f, { context: { "AGENTS.md": "disallowed" }, skills: { tidy: "approved" } }, deps);
    await A.folderApprovalsView(f, deps);
    const s = await A.writeFolderApprovals(f, { context: { "only/AGENTS.md": "approved" }, skills: {} }, deps);
    assert.deepEqual(s.changed.map((c) => [c.key, c.from, c.to]), [["only/AGENTS.md", "waiting", "approved"]]);
    const d = store.folderDecisions(f.key);
    assert.equal(d.context["only/AGENTS.md"]?.sha256, A.fileSha256(readFileSync(join(wt, "only", "AGENTS.md"))));
    assert.deepEqual([d.context["AGENTS.md"]?.state, d.skills[".agents/skills/tidy/SKILL.md"]?.state], ["disallowed", "approved"]);
    const v = await A.folderApprovalsView(f, deps);
    assert.deepEqual(
      [v.files.find((x) => x.key === "only/AGENTS.md")?.state, v.files.find((x) => x.key === "only/AGENTS.md")?.changed],
      ["approved", undefined],
      "read back as on, not Changed",
    );
  });

  test("a group save never re-approves: a Changed item keeps its old fingerprint; it answers an Undo token, the folder's latest", async () => {
    const w = world("group");
    const f = A.folderForCwd(w.repo);
    await A.writeFolderApprovals(f, { context: { "AGENTS.md": "approved" }, skills: {} }, w.deps);
    const old = store.folderDecisions(f.key).context["AGENTS.md"]?.sha256;
    writeFileSync(join(w.repo, "AGENTS.md"), "# repo, changed since\n");
    await A.folderApprovalsView(f, w.deps);
    const on = await A.writeFolderApprovals(f, { context: { "AGENTS.md": "approved", "svc/AGENTS.md": "approved" }, skills: {} }, w.deps, { group: true });
    assert.deepEqual(on.changed.map((c) => c.key), ["svc/AGENTS.md"]);
    assert.equal(store.folderDecisions(f.key).context["AGENTS.md"]?.sha256, old, "the Changed row is still Changed");
    assert.ok(on.undo);
    // One key is no group save: Accept Change re-approves.
    const one = await A.writeFolderApprovals(f, { context: { "AGENTS.md": "approved" }, skills: {} }, w.deps);
    assert.equal(one.undo, undefined);
    assert.notEqual(store.folderDecisions(f.key).context["AGENTS.md"]?.sha256, old);
    // A group save that changes nothing answers no token, and leaves the latest one standing.
    const none = await A.writeFolderApprovals(f, { context: { "AGENTS.md": "approved", "svc/AGENTS.md": "approved" }, skills: {} }, w.deps, { group: true });
    assert.deepEqual([none.changed, none.undo], [[], undefined]);
    assert.ok(A.undoPlan(f, on.undo!));
  });

  test("Undo puts back each record exactly as it was, Changed ones included; a key changed since is left; a token is the folder's latest group save, used once", async () => {
    const w = world("undo");
    setting.setAllowWithoutAsking(false);
    const f = A.folderForCwd(w.repo);
    await A.writeFolderApprovals(f, { context: { "AGENTS.md": "approved", "svc/AGENTS.md": "disallowed" }, skills: {} }, w.deps);
    writeFileSync(join(w.repo, "AGENTS.md"), "# repo, changed since\n");
    const before = store.folderDecisions(f.key);
    // All off: the Changed approval, a waiting (New) one and a disallowed one left out.
    const off = await A.writeFolderApprovals(f, { context: { "AGENTS.md": "disallowed", [join(agent, "AGENTS.md")]: "disallowed" }, skills: { tidy: "disallowed" } }, w.deps, { group: true });
    assert.equal(off.changed.length, 3);
    // Turned on again by hand since: Undo leaves it.
    await A.writeFolderApprovals(f, { context: {}, skills: { tidy: "approved" } }, w.deps);
    const plan = A.undoPlan(f, off.undo!)!;
    assert.deepEqual(plan.changes, { context: { "AGENTS.md": "approved", [join(agent, "AGENTS.md")]: "waiting" }, skills: {} });
    assert.equal(A.changesNeedPage(f.key, plan.changes), true, "putting an approval back is the page's");
    // Turned off again after Undo was judged: back to what the group save wrote, but never judged, so never restored.
    await A.writeFolderApprovals(f, { context: {}, skills: { tidy: "disallowed" } }, w.deps);
    const u = await A.undoFolderApprovals(f, off.undo!, plan);
    assert.deepEqual([u.undone, u.kept], [2, 1]);
    const d = store.folderDecisions(f.key);
    assert.deepEqual(d.context["AGENTS.md"], before.context["AGENTS.md"], "verbatim: the old fingerprint, so it reads Changed again, never accepted");
    assert.equal(d.context[join(agent, "AGENTS.md")], undefined, "New again");
    assert.deepEqual(d.context["svc/AGENTS.md"], before.context["svc/AGENTS.md"]);
    assert.equal(d.skills[".agents/skills/tidy/SKILL.md"]?.state, "disallowed", "the hand's later change stands: Undo restores only what it judged");
    assert.equal((await A.folderApprovalsView(f, w.deps)).files.find((x) => x.key === "AGENTS.md")?.changed, true);
    await assert.rejects(A.undoFolderApprovals(f, off.undo!), (e: Error & { status?: number; code?: string }) => e.status === 409 && e.code === "undo-gone" && e.message === A.UNDO_GONE);
    // A newer save of the same group takes the place of its token; another group's never does.
    const skills = await A.writeFolderApprovals(f, { context: {}, skills: { tidy: "waiting", deploy: "disallowed" } }, w.deps, { group: "setup:skill" });
    const a = await A.writeFolderApprovals(f, { context: { "svc/AGENTS.md": "waiting", "AGENTS.md": "disallowed" }, skills: {} }, w.deps, { group: "setup:context" });
    const b = await A.writeFolderApprovals(f, { context: { "svc/AGENTS.md": "disallowed", "AGENTS.md": "waiting" }, skills: {} }, w.deps, { group: "setup:context" });
    assert.equal(A.undoPlan(f, a.undo!), null);
    assert.ok(A.undoPlan(f, b.undo!));
    assert.ok(A.undoPlan(f, skills.undo!), "the Skills group's Undo outlives the Context files group's saves");
    const u2 = await A.undoFolderApprovals(f, skills.undo!);
    assert.equal(u2.undone, 2);
    assert.deepEqual([store.folderDecisions(f.key).skills[".agents/skills/tidy/SKILL.md"]?.state, store.folderDecisions(f.key).skills["svc/.agents/skills/deploy/SKILL.md"]], ["disallowed", undefined]);
    assert.ok(A.undoPlan(f, b.undo!), "and undoing it leaves the other group's");
    // A folder keeps its newest UNDO_SLOTS groups' Undo: ids are the caller's word, and turning off is anyone's.
    const first = await A.writeFolderApprovals(f, { context: { "AGENTS.md": "waiting" }, skills: {} }, w.deps, { group: "g0" });
    let last = first;
    for (let i = 1; i <= A.UNDO_SLOTS; i++) last = await A.writeFolderApprovals(f, { context: { "AGENTS.md": i % 2 ? "disallowed" : "waiting" }, skills: {} }, w.deps, { group: `g${i}` });
    assert.equal(A.undoPlan(f, first.undo!), null, "the oldest group's went");
    assert.ok(A.undoPlan(f, last.undo!));
    // `true` names the group by what it saves: a files-only save and a skills-only one are two groups.
    const files = await A.writeFolderApprovals(f, { context: { "svc/AGENTS.md": "waiting", "AGENTS.md": "disallowed" }, skills: {} }, w.deps, { group: true });
    const sk = await A.writeFolderApprovals(f, { context: {}, skills: { tidy: "waiting", deploy: "disallowed" } }, w.deps, { group: true });
    assert.ok(A.undoPlan(f, files.undo!) && A.undoPlan(f, sk.undo!));
    setting.setAllowWithoutAsking(true);
  });

  test("a Disallowed by name (version 1) goes to the first skill of that name at the next scan; asking on, nothing is approved by it", async () => {
    const w = world("legacy");
    const key = `d:${w.repo}`;
    put(store.projectSkillsPath(), JSON.stringify({ version: 2, folders: { [key]: { context: {}, skills: {}, legacySkills: { tidy: "disallowed", deploy: "approved", gone: "disallowed" } } } }));
    setting.setAllowWithoutAsking(false);
    const l = await A.approvalLookupForCwd(w.repo, w.deps);
    assert.deepEqual(l.skills[".agents/skills/tidy/SKILL.md"], { state: "disallowed", name: "tidy" });
    assert.equal(A.itemState(l, "skill", join(w.repo, "svc", ".agents", "skills", "deploy", "SKILL.md")), "waiting");
    assert.equal(A.onByList(l, "skill", join(w.repo, "svc", ".agents", "skills", "deploy", "SKILL.md")), false);
    assert.equal(A.itemState(l, "skill", join(agent, "skills", "tidy", "SKILL.md")), "waiting", "the other tidy is its own");
    assert.equal(store.folderDecisions(key).legacySkills, undefined, "a name no skill has goes after a complete scan");
  });

  test("an approval with no fingerprint matches nothing: it reads as changed, still approved", async () => {
    const w = world("nohash");
    const key = `d:${w.repo}`;
    store.setDecisions(key, "context", { "AGENTS.md": { state: "approved" } });
    const v = await A.folderApprovalsView(A.folderForCwd(w.repo), w.deps);
    assert.deepEqual([v.files.find((f) => f.key === "AGENTS.md")?.state, v.files.find((f) => f.key === "AGENTS.md")?.changed], ["approved", true]);
    assert.equal(A.itemChanged(await A.approvalLookupForCwd(w.repo, w.deps), "context", join(w.repo, "AGENTS.md"), "0".repeat(64)), true);
  });

  test("a new chat's card reads its own checkout and the main folder: the full list's rows for that chat, no other worktree's, and no decision dropped", async () => {
    const w = world("card-scope");
    const wt = join(w.above, "card-scope-wt");
    const other = join(w.above, "card-scope-other");
    // A linked worktree by its marker (server/project-folder.ts reads the same `.git` file), so the chat's folder is the repo.
    put(join(wt, ".git"), `gitdir: ${join(w.repo, ".git", "worktrees", "card-scope-wt")}\n`);
    put(join(w.repo, ".git", "worktrees", "card-scope-wt", "commondir"), "../..\n");
    // A context file and a skill both worktrees hold: the full scan takes the first-listed checkout's copy, the card's own scan its own.
    put(join(other, "sub", "AGENTS.md"), "# the other worktree's\n");
    put(join(wt, "sub", "AGENTS.md"), "# this branch's\n");
    put(join(other, "sub", ".agents", "skills", "shared", "SKILL.md"), "---\nname: shared\ndescription: The other worktree's.\n---\nBody.\n");
    put(join(wt, "sub", ".agents", "skills", "shared", "SKILL.md"), "---\nname: shared\ndescription: This branch's.\n---\nBody.\n");
    put(join(other, "only", "AGENTS.md"), "# only in the other worktree\n");
    const deps = { checkouts: async () => ({ dirs: [w.repo, other, wt], complete: true }) };
    const f = A.folderForCwd(w.repo);
    const chat = wt; // the chat sits at the worktree's root, so its subfolder rows are the card's
    const full = await A.folderQuickScan(f, deps);
    const lookup = await A.approvalLookupForCwd(chat, deps);
    const scope = A.setupScanCheckouts(lookup, chat);
    assert.deepEqual(scope, [w.repo, wt], "its own checkout and the main folder");
    const scoped = await A.folderQuickScan(f, { ...deps, scope });
    // What the card uses: the keys below its folder that name a file in its own checkout (withApprovals joins each).
    const below = (dir: string, p: string) => {
      const r = relative(dir, p);
      return !!r && !r.startsWith("..") && !isAbsolute(r);
    };
    const card = (s: FolderScan) =>
      s.items
        .filter((i) => !i.key.startsWith("/") && below(chat, join(wt, i.key)) && existsSync(join(wt, i.key)))
        .map((i) => `${i.kind}\0${i.key}\0${i.group}\0${i.name}`)
        .sort();
    assert.deepEqual(card(scoped), card(full), "the chat's own rows, key for key");
    // Both worktrees hold the shared skill: the full list names the other worktree's copy, the card's own scan its own.
    const shared = (s: FolderScan) => s.items.find((i) => i.key === "sub/.agents/skills/shared/SKILL.md");
    assert.equal(shared(full)?.path, join(other, "sub", ".agents", "skills", "shared", "SKILL.md"));
    assert.equal(shared(scoped)?.path, join(wt, "sub", ".agents", "skills", "shared", "SKILL.md"));
    assert.equal(shared(scoped)?.description, "This branch's.");
    assert.ok(!scoped.items.some((i) => i.path === join(other, "only", "AGENTS.md")), "no other worktree is read");
    assert.ok(scoped.items.some((i) => i.path === join(w.repo, "AGENTS.md")), "the main folder is");
    assert.equal(scoped.complete, false, "a card's scan is partial and says so");
    // A decision in a checkout it didn't read survives it, and the folder's kept scan is still the full one a save uses.
    await A.writeFolderApprovals(f, { context: { "only/AGENTS.md": "disallowed" }, skills: {} }, deps);
    await A.folderQuickScan(f, { ...deps, fresh: true, scope });
    assert.equal(store.folderDecisions(f.key).context["only/AGENTS.md"]?.state, "disallowed");
    const kept = await A.keptScanFor(f, deps);
    assert.equal(kept.complete, true);
    assert.ok(kept.items.some((i) => i.key === "only/AGENTS.md"));
  });

  test("two reads of one folder at once share one scan", async () => {
    const w = world("shared-scan");
    let listed = 0;
    const deps = {
      checkouts: async () => {
        listed++;
        await new Promise((go) => setTimeout(go, 0));
        return { dirs: [realpathSync(w.repo)], complete: true };
      },
    };
    const f = A.folderForCwd(w.repo);
    const [a, b] = await Promise.all([A.folderApprovalsView(f, deps), A.folderApprovalsView(f, deps)]);
    assert.equal(listed, 1, "the second read joined the scan in flight");
    assert.deepEqual(a, b);
  });

  test("a full scan covers every checkout, a few per turn: a timer set before it runs while it reads them", async () => {
    const w = world("scan-turns");
    const trees = Array.from({ length: 8 }, (_, i) => {
      const dir = join(w.above, `scan-turns-${i}`);
      put(join(dir, `only-${i}`, "AGENTS.md"), "#\n");
      return dir;
    });
    const deps = { checkouts: async () => ({ dirs: [w.repo, ...trees], complete: true }) };
    const f = A.folderForCwd(w.repo);
    await A.folderQuickScan(f, deps); // every checkout's pi read and walk is kept: the next scan waits on no disk read
    let fired = false;
    const timer = setTimeout(() => (fired = true), 0);
    const again = await A.folderQuickScan(f, deps);
    clearTimeout(timer);
    assert.equal(fired, true, "the scan stepped aside between its turns of checkouts");
    for (let i = 0; i < trees.length; i++) assert.ok(again.items.some((x) => x.key === `only-${i}/AGENTS.md`), `checkout ${i} is covered`);
  });

  test("a full read never takes a scoped read's answer", async () => {
    const w = world("keys-scope");
    const wt = join(w.above, "keys-scope-wt");
    const other = join(w.above, "keys-scope-other");
    put(join(wt, "one", "AGENTS.md"), "# one\n");
    put(join(other, "two", "AGENTS.md"), "# two\n");
    const dirs = [w.repo, wt, other];
    let release!: () => void;
    const gate = new Promise<void>((go) => (release = go));
    const held = A.folderQuickScan(A.folderForCwd(w.repo), {
      scope: [w.repo, wt],
      checkouts: async () => {
        await gate;
        return { dirs, complete: true };
      },
    });
    await new Promise((go) => setTimeout(go, 0));
    const full = A.folderQuickScan(A.folderForCwd(w.repo), { checkouts: async () => ({ dirs, complete: true }) });
    await new Promise((go) => setTimeout(go, 0));
    release();
    const [partial, whole] = await Promise.all([held, full]);
    assert.equal(whole.complete, true, "the full read is its own, not the scoped one's");
    assert.ok(whole.items.some((i) => i.key === "two/AGENTS.md"), "and covers every checkout");
    assert.equal(partial.complete, false);
    assert.ok(!partial.items.some((i) => i.key === "two/AGENTS.md"));
  });

  test("a scoped read started while a full scan is held does not wait for the rest of that full scan", async () => {
    const w = world("keys-held");
    const wt = join(w.above, "keys-held-wt");
    const other = join(w.above, "keys-held-other");
    put(join(wt, "wt", "AGENTS.md"), "# wt\n");
    put(join(other, "other", "AGENTS.md"), "# other\n");
    const dirs = [w.repo, wt, other];
    const { folderResources } = await import("./harness/pi/resources");
    let parked!: () => void;
    const inside = new Promise<void>((go) => (parked = go));
    let release!: () => void;
    const gate = new Promise<void>((go) => (release = go));
    const loader: typeof folderResources = async (cwd, dir) => {
      if (cwd === other) {
        parked();
        await gate;
      }
      return folderResources(cwd, dir);
    };
    const deps = { checkouts: async () => ({ dirs, complete: true }), loader };
    const f = A.folderForCwd(w.repo);
    const full = A.folderQuickScan(f, deps); // held on the checkout the card doesn't read
    await inside;
    const done = await Promise.race([
      A.folderQuickScan(f, { ...deps, scope: [w.repo, wt] }).then(() => "done"),
      new Promise<string>((go) => setTimeout(() => go("waited"), 1000)),
    ]);
    assert.equal(done, "done", "the card's read is its own, not behind the full scan");
    release();
    await full;
  });

  test("a save's fresh scan is never joined to another", async () => {
    const w = world("keys-fresh");
    let listed = 0;
    let release!: () => void;
    const gate = new Promise<void>((go) => (release = go));
    const checkouts = async () => {
      listed++;
      await gate;
      return { dirs: [realpathSync(w.repo)], complete: true };
    };
    const f = A.folderForCwd(w.repo);
    const a = A.folderQuickScan(f, { fresh: true, checkouts });
    const b = A.folderQuickScan(f, { fresh: true, checkouts });
    await new Promise((go) => setTimeout(go, 0));
    assert.equal(listed, 2, "each fresh read runs its own scan");
    release();
    await Promise.all([a, b]);
  });

  test("a card's read whose scan holds a key the kept scan lacks starts the folder's full scan behind it", async () => {
    const w = world("kept-stale");
    const wt = join(w.above, "kept-stale-wt");
    const other = join(w.above, "kept-stale-other");
    put(join(wt, "wt", "AGENTS.md"), "# wt\n");
    const dirs = [w.repo, wt, other];
    const deps = { checkouts: async () => ({ dirs, complete: true }) };
    const f = A.folderForCwd(w.repo);
    const keptFirst = await A.folderQuickScan(f, deps); // the folder's kept scan, before the item below
    assert.ok(keptFirst.items.some((i) => i.key === "wt/AGENTS.md"));
    put(join(wt, "new", "AGENTS.md"), "# added since\n");
    const card = await A.folderQuickScan(f, { ...deps, fresh: true, scope: [w.repo, wt] }); // a card's read now
    assert.ok(card.items.some((i) => i.key === "new/AGENTS.md"));
    const before = A.scanIo.scans;
    A.ensureFolderScan(f, deps, card);
    assert.equal(A.scanIo.scans - before, 1, "a full read starts behind the card's new key, not behind a save");
    await A.folderScansIdle();
    const kept = A.keptScanOf(f);
    assert.ok(kept && kept !== keptFirst);
    assert.ok(kept.items.some((i) => i.key === "new/AGENTS.md"), "and it holds the item, so a save on it is answered from it");
  });

  test("a card's read with no kept scan leaves the folder's full scan running, and a save joins that one", async () => {
    const w = world("warm");
    const wt = join(w.above, "warm-wt");
    const other = join(w.above, "warm-other");
    put(join(wt, "wt", "AGENTS.md"), "# wt\n");
    put(join(other, "other", "AGENTS.md"), "# other\n");
    const dirs = [w.repo, wt, other];
    const { folderResources } = await import("./harness/pi/resources");
    let park = false;
    let parked!: () => void;
    const inside = new Promise<void>((go) => (parked = go));
    let release!: () => void;
    const gate = new Promise<void>((go) => (release = go));
    const loader: typeof folderResources = async (cwd, dir) => {
      if (park && cwd === other) {
        parked();
        await gate;
      }
      return folderResources(cwd, dir);
    };
    const deps = { checkouts: async () => ({ dirs, complete: true }), loader };
    const f = A.folderForCwd(w.repo);
    const scoped = await A.folderQuickScan(f, { ...deps, scope: [w.repo, wt] }); // the card's read
    assert.equal(scoped.complete, false);
    park = true;
    const before = A.scanIo.scans;
    A.ensureFolderScan(f, deps); // what the card's read does when the folder has no kept scan
    const started = await Promise.race([inside.then(() => true), new Promise<boolean>((go) => setTimeout(() => go(false), 1000))]);
    assert.equal(started, true, "the card's read left the folder's full scan running");
    assert.equal(A.scanIo.scans - before, 1);
    const save = A.writeFolderApprovals(f, { context: { "AGENTS.md": "disallowed" }, skills: {} }, deps);
    await new Promise((go) => setTimeout(go, 0));
    assert.equal(A.scanIo.scans - before, 1, "the save joined the full scan in flight");
    release();
    const written = await save;
    assert.deepEqual(written.changed.map((c) => c.key), ["AGENTS.md"]);
  });

  test("who must be the page: an approval, a Re-approve, or a disallowed item turned back on; a disallow or a clear of a waiting one is anyone's", () => {
    store.setDecisions("p:need", "context", { "A.md": { state: "disallowed" }, "B.md": { state: "approved" } });
    const need = (context: Record<string, import("../shared/approvals").ApprovalState>) => A.changesNeedPage("p:need", { context, skills: {} });
    assert.equal(need({ "C.md": "approved" }), true);
    assert.equal(need({ "B.md": "approved" }), true);
    assert.equal(need({ "A.md": "waiting" }), true);
    assert.equal(need({ "B.md": "disallowed", "C.md": "disallowed" }), false);
    assert.equal(need({ "C.md": "waiting", "B.md": "waiting" }), false);
  });
});

// ---- bodies, the row, the setting -----------------------------------------------------------------

test("a PUT body is strict: one or more keys (a skill also by name), each approved, disallowed or waiting", () => {
  assert.deepEqual(parseSkillChanges({ skills: { tidy: "approved", ".agents/skills/x/SKILL.md": "waiting" } }), { tidy: "approved", ".agents/skills/x/SKILL.md": "waiting" });
  assert.deepEqual(parseContextChanges({ files: { "AGENTS.md": "disallowed", "/abs/AGENTS.md": "approved" } }), { "AGENTS.md": "disallowed", "/abs/AGENTS.md": "approved" });
  for (const bad of [null, {}, { skills: {} }, { skills: [] }, { skills: { a: "off" } }, { skills: { "": "approved" } }]) assert.throws(() => parseSkillChanges(bad), /Expected/);
  for (const bad of [{ files: {} }, { files: { "../x/AGENTS.md": "approved" } }, { files: { "a\nb": "approved" } }]) assert.throws(() => parseContextChanges(bad), /Expected/);
});

test("the All settings row reads as its switches: on of all, and new and changed ones only while new ones start off", () => {
  const c = (approved: number, disallowed: number, waiting: number, changed = 0) => ({ approved, disallowed, waiting, changed });
  // New items start on: an unset item is on, and nothing is new.
  assert.equal(skillsRowState(c(0, 0, 4)), "4 of 4 on");
  assert.equal(skillsRowState(c(1, 2, 1)), "2 of 4 on");
  // New items start off: only what was turned on is on; the unset ones are new.
  assert.equal(skillsRowState(c(0, 0, 4), true), "0 of 4 on · 4 new");
  assert.equal(skillsRowState(c(1, 2, 1), true), "1 of 4 on · 1 new");
  // Changed ones (approved, so still on) are named too; no "· 0 new" or "· 0 changed".
  assert.equal(skillsRowState(c(3, 0, 2, 1), true), "3 of 5 on · 2 new · 1 changed");
  assert.equal(skillsRowState(c(3, 0, 0, 1), true), "3 of 3 on · 1 changed");
  assert.equal(skillsRowState(c(3, 0, 0), true), "3 of 3 on");
  assert.equal(skillsRowState(c(0, 0, 0), true), "0 of 0 on");
  // New items start on: no marks, so neither new nor changed is named.
  assert.equal(skillsRowState(c(3, 1, 2, 1)), "5 of 6 on");
});

test("the Sova-wide setting: no file is the default (allow); a file that can't be read or understood keeps asking on", () => {
  assert.equal(setting.allowWithoutAsking(), true, "missing file: the default");
  assert.equal(setting.askingFirst(), false);
  setting.setAllowWithoutAsking(false);
  assert.equal(setting.askingFirst(), true);
  setting.setAllowWithoutAsking(true);
  assert.equal(setting.askingFirst(), false);
  const warn = console.warn;
  const warnings: string[] = [];
  console.warn = (...a: unknown[]) => void warnings.push(a.join(" "));
  try {
    for (const bad of ["{", "garbage", "null", "[]", "{}", '{"allowWithoutAsking":"yes"}']) {
      writeFileSync(setting.contextApprovalPath(), bad);
      assert.equal(setting.askingFirst(), true, bad);
    }
    // Unreadable, not missing: a folder where the file should be.
    rmSync(setting.contextApprovalPath(), { force: true });
    mkdirSync(setting.contextApprovalPath());
    assert.equal(setting.askingFirst(), true, "unreadable");
    rmSync(setting.contextApprovalPath(), { recursive: true, force: true });
  } finally {
    console.warn = warn;
  }
  assert.ok(warnings.some((w) => /not JSON/.test(w)) && warnings.some((w) => /unreadable/.test(w)), warnings.join("\n"));
  assert.equal(setting.askingFirst(), false, "removed again: the default");
});
