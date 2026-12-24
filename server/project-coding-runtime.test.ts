// Run: pnpm exec tsx --test server/project-coding-runtime.test.ts
// A project's coding sessions against REAL hosted runtimes, in a throwaway PI_CODING_AGENT_DIR whose
// only mode owner is Sova's engine (no settings entry) and whose default (mode.json) is the busy host's
// delegate · align · spec. A git client project and a plain folder project, in the OS temp dir
// (deleted after). No model request is made: no auth exists, so each first turn fails after the
// session was created, its worktree cut and its mode set — which is what is checked.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, test } from "node:test";
import { piSession } from "./harness/pi/testing/handle";
import { scratchRoot } from "./test-scratch";

const here = dirname(fileURLToPath(import.meta.url));
// In no repository: the Plain project's coding sessions cut no worktree, and Portal's go in its own repo.
const tmp = scratchRoot("sova-po-coding-");
// A hosted runtime can still write here after after() ran (pi's catalogs, usage cache): exit is last.
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
const agentDir = join(tmp, "agent");
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({}));
const writeDefault = (mode: string, minorModes: string[]) => writeFileSync(join(agentDir, "mode.json"), JSON.stringify({ version: 1, mode, strict: false, minorModes }));
writeDefault("delegate", ["align", "spec"]);
process.env.PI_CODING_AGENT_DIR = agentDir;
await import("./testing/in-process-chats"); // chats open in this process (the server hosts none)
const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
/** The whole app, for a test whose own `app` holds only the overseer's routes. */
const serverApp = app;
// Wired as server/index.ts wires them: the Overseer's tools call the routes in-process, the link
// extension's tools would call back at the listener's origin (none is bound here), and the
// project overseer's listeners hear each build's turn start and end.
(await import("./overseer")).setOverseerDispatch((path, init) => app.request(path, init));
(await import("./link-delivery")).setLinkOrigin("http://127.0.0.1:47916");
const orgs = await import("./orgs");
const po = await import("./project-overseer");
po.startProjectOverseerLoop();
const store = await import("./project-overseer-store");
const { acquireChat, disposeAllChats, disposeHeldChat, getModelRuntime, onAgentStarted } = await import("./chat-manager");
const { addTodo } = await import("./overseer-todos");
const { resolveChatMode } = await import("./mode-state");
const { settled } = await import("./workspace-git");
const { offersMerge } = await import("../src/lib/coding-worktrees");
const { noteBuildStarted, readBuild, readBuilds, withWorktreePath } = await import("./build-loadout");
const { seedBuild } = await import("./org-test-fixtures");
const { envelopeFor, hostOf } = await import("./org-engine");
const { pipelineInfo } = await import("./project-pipeline");
const sids = await import("./projects/sids");
/** A project's builds with their worktree folders on this host. */
const buildsOf = async (projectId: string, root: string) => Promise.all(readBuilds(projectId).map(async (r) => ({ ...r, worktree: (await withWorktreePath(r, root))?.worktree })));

after(async () => {
  await disposeAllChats();
  await settled(join(tmp, "ws"));
  rmSync(tmp, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const modeEntries = (path: string) =>
  readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l))
    .filter((e) => e.type === "custom" && e.customType === "mode");
type Chat = Awaited<ReturnType<typeof acquireChat>>;
const { markOwned } = await import("./write-guard");
/**
 * Run `fn` with every chat refusing a mode switch, as a chat with no modes does (applyMode's "unsupported"). Sova's
 * engine runs in every ordinary chat, whatever the pi folder holds, so a pi folder can no longer take a chat's modes
 * away: the refusal is the chat's own answer, stood in for on ChatSession's prototype.
 */
async function withModesRefused<T>(fn: () => Promise<T>): Promise<T> {
  const dir = join(agentDir, "sessions", "--refuse--");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `2026-11-12T00-00-00-000Z_01234567-89ab-7cde-8f0f-${String(Date.now()).padStart(12, "0").slice(-12)}.jsonl`);
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id: "refuse", timestamp: "2026-11-12T00:00:00.000Z", cwd: tmp })}\n`);
  markOwned(path);
  const proto = Object.getPrototypeOf(await acquireChat(path)) as { applyMode: Chat["applyMode"] };
  await disposeHeldChat(path, "test probe");
  const real = proto.applyMode;
  proto.applyMode = async () => "unsupported";
  try {
    return await fn();
  } finally {
    proto.applyMode = real;
  }
}
const held = (chat: Chat) => ({ mode: chat.modeState.mode, minorModes: [...chat.modeState.minorModes] });
const onBranch = (chat: Chat) => {
  const s = resolveChatMode(piSession(chat).sessionManager.getBranch());
  return { mode: s.mode, minorModes: [...s.minorModes] };
};

describe("a project's coding sessions", async () => {
  const org = await orgs.createOrg({ name: "Gate", dir: join(tmp, "ws") });
  // The git client project, with a spec: Automatic is normal · spec.
  const client = join(tmp, "src", "client");
  mkdirSync(join(client, ".sova", "spec"), { recursive: true });
  writeFileSync(join(client, ".sova", "spec", "manifest.json"), "{}\n");
  git(client, "init", "-q", "-b", "master");
  git(client, "-c", "user.email=t@example.invalid", "-c", "user.name=T", "-c", "commit.gpgsign=false", "add", "-A");
  git(client, "-c", "user.email=t@example.invalid", "-c", "user.name=T", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "init");
  const project = await orgs.addProject(org.id, { name: "Portal", root: client });
  const plainRoot = join(tmp, "plain");
  mkdirSync(plainRoot);
  const plain = await orgs.addProject(org.id, { name: "Plain", root: plainRoot });
  await orgs.addPerson(org.id, { name: "Tony", role: "IT", voice: "Direct." });

  let started: { path: string; sessionId: string } | null = null;

  test("Start coding session: its own worktree cut from HEAD, on its statechart at once, mode set and pinned before the prompt", async () => {
    // A start names no mode: this computer's default, which the extension alone would write no entry for.
    writeDefault("normal", ["spec"]);
    const p = store.projectOverseerPaths(project.id);
    const todo = addTodo({ text: "Build the login page" }, p.todos, p.ideas);
    const err = await po.codeItem(project.id, { todoId: todo.id }).then(
      () => null,
      (e: Error) => e,
    );
    // No auth here: the prompt is accepted and its turn fails (or it is refused), after everything else.
    if (err) assert.doesNotMatch(err.message, /not prompted|worktree could not/, err.message);
    const row = (await buildsOf(project.id, client)).find((r) => r.kind === "operator-coding");
    assert.ok(row?.worktree && row.path, JSON.stringify(row));
    started = { path: row.path, sessionId: row.sessionId };
    assert.equal(row.title, "Build the login page", "its title travels with the build, for a host without its file");
    const w = row.worktree;
    assert.equal(w.path, join(tmp, "src", ".worktrees", `client-${w.branch.replace(/^sova\//, "")}`));
    assert.match(w.branch, /^sova\/build-the-login-page-[0-9a-f]{6}$/);
    assert.equal(w.base, git(client, "rev-parse", "HEAD"));
    assert.equal(w.target, "master");
    assert.equal(git(w.path, "symbolic-ref", "--short", "HEAD"), w.branch);
    const header = JSON.parse(readFileSync(row.path!, "utf8").split("\n")[0]!);
    assert.equal(header.cwd, w.path, "the session runs in its worktree");
    const pins = modeEntries(row.path);
    assert.equal(pins.length, 1, "Sova wrote the mode entry although it equals the default");
    assert.deepEqual(pins[0].data.active, { version: 1, mode: "normal", strict: false, minorModes: ["spec"] });
    const chat = await acquireChat(row.path);
    assert.deepEqual(held(chat), { mode: "normal", minorModes: ["spec"] });
    // The default moves; the pinned session doesn't, on its next open.
    writeDefault("delegate", ["align"]);
    await disposeHeldChat(row.path, "test: reopen");
    const again = await acquireChat(row.path);
    assert.deepEqual(held(again), { mode: "normal", minorModes: ["spec"] });
    assert.deepEqual(onBranch(again), { mode: "normal", minorModes: ["spec"] });
  });

  test("the project page lists the worktree; the operator merges it back and removes it", async () => {
    assert.ok(started);
    const p = store.projectOverseerPaths(project.id);
    const w = (await buildsOf(project.id, client)).find((r) => r.sessionId === started!.sessionId)!.worktree!;
    const info = await po.projectOverseerInfo(project.id);
    let wt = await po.projectWorktrees(project.id);
    assert.equal(wt.available, true);
    assert.deepEqual({ mode: info.codingModeNow.mode, minorModes: info.codingModeNow.minorModes }, { mode: "delegate", minorModes: ["align"] }, "what one started now gets: this computer's default");
    const rowOf = () => wt.sessions.find((s) => s.sessionId === started!.sessionId);
    const r0 = rowOf();
    assert.deepEqual(r0 && { state: r0.state, merged: r0.merged, ahead: r0.ahead, startedBy: r0.startedBy, branch: r0.branch, target: r0.target }, { state: "open", merged: false, ahead: 0, startedBy: "operator", branch: w.branch, target: "master" });
    await po.ensureProjectOverseer(project.id);
    // The watch's clock stands still from the first refusal to the merged reason's check: no tick comes due in
    // between, so the look these reasons ask for soon is still pending when they are read (a tick would start it,
    // and the run takes the reasons with it).
    const frozenAt = Date.now();
    po.setClockForTest(() => frozenAt);
    try {
      await assert.rejects(po.mergeCodingWorktree(project.id, started.sessionId), /has nothing to merge into master/);
      writeFileSync(join(w.path, "login.txt"), "login\n");
      // Uncommitted: refused, and the overseer is told (soon), so it can ask the session to commit.
      await assert.rejects(po.mergeCodingWorktree(project.id, started.sessionId), /uncommitted changes in 1 file \(login.txt\)/);
      const memo = store.readMemo(p);
      assert.ok(
        memo.pending.some((r) => r.startsWith('Merge Branch for "Build the login page" was refused: The worktree has uncommitted changes in 1 file')),
        JSON.stringify(memo.pending),
      );
      assert.ok(memo.soonAt, "a look soon");
      git(w.path, "add", "login.txt");
      git(w.path, "-c", "user.email=t@example.invalid", "-c", "user.name=T", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "login");
      // The reasons noted from here on (the watch keeps them until its next look).
      const seen = store.readMemo(p).pending.length;
      wt = await po.mergeCodingWorktree(project.id, started.sessionId);
      assert.equal(readFileSync(join(client, "login.txt"), "utf8"), "login\n");
      // Merged: the overseer is told, soon, so it never waits on a merge that already happened (NEW-MS-3).
      const merged = store.readMemo(p);
      assert.deepEqual(merged.pending.slice(seen), [`The operator merged "Build the login page" (${w.branch}) into master.`]);
      assert.ok(merged.soonAt, "a look soon");
    } finally {
      po.setClockForTest(null);
    }
    assert.deepEqual([rowOf()?.state, rowOf()?.merged, !!rowOf()?.mergedAt], ["merged", true, true]);
    // The session is sent more work and commits again: git, not the record, says it is merged.
    const firstMerge = rowOf()!.mergedAt;
    writeFileSync(join(w.path, "logout.txt"), "logout\n");
    git(w.path, "add", "logout.txt");
    git(w.path, "-c", "user.email=t@example.invalid", "-c", "user.name=T", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "logout");
    wt = await po.projectWorktrees(project.id);
    assert.deepEqual(
      [rowOf()?.state, rowOf()?.merged, rowOf()?.newSinceMerge, rowOf()?.mergedAt],
      ["open", false, 1, firstMerge],
      "a merged branch with a new commit is open again, and its last merge stays as history",
    );
    assert.equal(offersMerge(rowOf()!), true, "Merge Branch is offered again");
    // No merge guard (§chat.worktrees/landing-answers): a leftover mainMerges in master's own offers file does
    // nothing, and Merge Branch merges with no go-ahead recorded, asked any way.
    mkdirSync(join(client, ".sova"), { recursive: true });
    writeFileSync(join(client, ".sova", "offers.json"), JSON.stringify({ version: 1, mainMerges: "go-ahead", offers: {} }));
    git(client, "add", ".sova/offers.json");
    git(client, "-c", "user.email=t@example.invalid", "-c", "user.name=T", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "leftover switch");
    wt = await po.mergeCodingWorktree(project.id, started.sessionId);
    assert.equal(readFileSync(join(client, "logout.txt"), "utf8"), "logout\n");
    assert.deepEqual([rowOf()?.state, rowOf()?.merged, rowOf()?.newSinceMerge], ["merged", true, undefined]);
    assert.equal(offersMerge(rowOf()!), false);
    // Something git can't bring back keeps the folder (§chat.worktrees/leftovers): an ignored local.env.
    writeFileSync(join(client, ".git", "info", "exclude"), "local.env\n");
    writeFileSync(join(w.path, "local.env"), "TOKEN=x\n");
    await assert.rejects(po.removeCodingWorktree(project.id, started.sessionId), /Holds what can't be rebuilt: 1 ignored file: local\.env\. Nothing was removed\./);
    assert.ok(existsSync(join(w.path, "local.env")), "the folder and its file stay");
    assert.notEqual((await po.projectWorktrees(project.id)).sessions.find((s) => s.sessionId === started!.sessionId)?.state, "removed");
    // The page's dry run: the reason and exactly what Remove Anyway would delete.
    const hold = await po.codingWorktreeHold(project.id, started.sessionId);
    assert.equal(hold.reason, "Holds what can't be rebuilt: 1 ignored file: local.env. Nothing was removed.");
    assert.deepEqual([hold.removeAnyway?.ignored, hold.removeAnyway?.counts.ignored], [["local.env"], 1]);
    // A listing that no longer matches deletes nothing.
    writeFileSync(join(w.path, "local2.env"), "y\n");
    await assert.rejects(po.removeCodingWorktreeAnyway(project.id, started.sessionId, hold.removeAnyway!.digest), /^.*Changed since the list, nothing was deleted: /);
    assert.ok(existsSync(join(w.path, "local2.env")));
    const fresh = await po.codingWorktreeHold(project.id, started.sessionId);
    wt = await po.removeCodingWorktreeAnyway(project.id, started.sessionId, fresh.removeAnyway!.digest);
    assert.equal(existsSync(w.path), false);
    assert.equal(git(client, "branch", "--list", w.branch), "", "a merged branch goes with it");
    assert.deepEqual([rowOf()?.state, !!rowOf()?.removedAt, rowOf()?.merged, rowOf()?.branchGone], ["removed", true, true, true], "removed with its branch: still merged, nothing left to merge");
    assert.equal(offersMerge(rowOf()!), false, "merged and deleted: the record says merged, nothing to offer");
    const row = readBuilds(project.id).find((r) => r.sessionId === started!.sessionId)!;
    assert.ok(row.removed && row.merged?.commit, JSON.stringify(row));
    await assert.rejects(po.removeCodingWorktree(project.id, started.sessionId), /already removed/);
  });

  test("a coding row from another host: its recorded title, no link, not 'missing'", async () => {
    const gone = join(tmp, "elsewhere");
    await seedBuild(org.id, project.id, { sessionId: "01a0e321-a85c-74d4-9349-c48f99e8336d", kind: "operator-coding", path: join(gone, "s.jsonl"), title: "Add pickup hours", worktree: { path: join(gone, "wt"), branch: "sova/add-pickup-hours-abc123", base: git(client, "rev-parse", "HEAD"), target: "master" } });
    const info = await po.projectWorktrees(project.id);
    const row = info.sessions.find((s) => s.sessionId === "01a0e321-a85c-74d4-9349-c48f99e8336d");
    assert.deepEqual(row && { title: row.title, path: row.path, branch: row.branch }, { title: "Add pickup hours", path: null, branch: "sova/add-pickup-hours-abc123" });
  });

  test("a coding session in a worktree is told to commit on its branch; one in the root is not", () => {
    const told = po.codingFirstPrompt("Build the API", { branch: "sova/api-abc123", target: "master" });
    assert.equal(
      told,
      "Build the API\n\nYou work in your own git worktree on the branch sova/api-abc123. Commit your work on this branch before you end your turn: uncommitted changes can't be merged. Before you end your turn, also merge master into your branch and resolve any conflicts.",
    );
    assert.equal(po.codingFirstPrompt("Tidy up", undefined), "Tidy up");
  });

  test("the overseer's sova_create_session: a worktree too, this computer's default unnamed, any mode it names", async () => {
    writeDefault("delegate", ["align", "spec"]);
    await po.ensureProjectOverseer(project.id);
    const tool = po.toolsForTest(project.id).find((t) => t.name === "sova_create_session")!;
    // Unattended at L1: refused before anything. An unknown mode: refused before anything.
    await assert.rejects(tool.execute("t1", { gap: "none", prompt: "Build it" }, undefined, undefined, undefined as never), /Start coding sessions is off for the overseer on its own\./);
    store.patchPoSettings(store.projectOverseerPaths(project.id), { autonomy: "L3", holdMin: 0 });
    // q7: unattended, a build names the gap whose promoted decisions it builds; with none it is refused.
    await assert.rejects(tool.execute("t1b", { gap: "none", prompt: "Build it" }, undefined, undefined, undefined as never), /A coding session starts only in a turn the operator started: ask with sova_card\./);
    // In a turn the operator started it may start one tied to no gap.
    const asked = po.toolsForTest(project.id, { attended: true }).find((t) => t.name === "sova_create_session")!;
    const before = readBuilds(project.id).length;
    await assert.rejects(asked.execute("t2", { gap: "none", prompt: "Build it", mode: "turbo" }, undefined, undefined, undefined as never), /Unknown mode turbo: use normal or delegate\./);
    assert.equal(readBuilds(project.id).length, before, "nothing created");
    await asked.execute("t3", { gap: "none", prompt: "Build the API", title: "API" }, undefined, undefined, undefined as never).catch(() => {});
    const row = (await buildsOf(project.id, client)).find((r) => r.kind === "coding");
    assert.ok(row?.worktree && row.path, JSON.stringify(row));
    assert.match(row.worktree.branch, /^sova\/api-[0-9a-f]{6}$/);
    assert.equal(row.title, "API");
    // Untitled: the build still carries one, the prompt's first line (never Sova's commit paragraph).
    const before2 = readBuilds(project.id).length;
    await asked.execute("t4", { gap: "none", prompt: "Fix the footer\nIt overlaps the menu on phones." }, undefined, undefined, undefined as never).catch(() => {});
    const rows2 = readBuilds(project.id);
    assert.equal(rows2.length, before2 + 1);
    assert.equal(rows2.at(-1)!.title, "Fix the footer");
    const info2 = await po.projectOverseerInfo(project.id);
    assert.equal(info2.coding.find((s) => s.sessionId === rows2.at(-1)!.sessionId)?.title, "Fix the footer");
    assert.deepEqual(modeEntries(row.path).at(-1)?.data.active, { version: 1, mode: "delegate", strict: false, minorModes: ["align", "spec"] }, "unnamed: this computer's default");
    // Any mode it names, minor modes included: no ceiling. Already agreed, so exactly as named (otherwise align is
    // added: §app.project-overseer/confirm-brief).
    const before3 = readBuilds(project.id).length;
    store.patchPoSettings(store.projectOverseerPaths(project.id), { caps: { createPerTurn: 10 } });
    await asked.execute("t6", { gap: "none", prompt: "Draw it", mode: "normal", minor_modes: ["align", "spec", "vis"], subagent_profile: "openai", already_agreed: true }, undefined, undefined, undefined as never).catch(() => {});
    const named = readBuilds(project.id).slice(before3)[0];
    assert.ok(named?.path, "started");
    assert.deepEqual(modeEntries(named.path).at(-1)?.data.active, { version: 1, mode: "normal", strict: false, minorModes: ["align", "spec", "vis"] });
    const picked = (await acquireChat(named.path)).subagentProfileInfo().current;
    assert.equal(picked.id, "openai", "the profile it named, picked for that session");
  });

  test("an untitled coding session's history headline is never written from its prompt", async () => {
    await po.ensureProjectOverseer(plain.id);
    store.patchPoSettings(store.projectOverseerPaths(plain.id), { autonomy: "L3", holdMin: 0 });
    const asked = po.toolsForTest(plain.id, { attended: true }).find((t) => t.name === "sova_create_session")!;
    const EMAIL = "dana.untitled@example.com";
    await asked.execute("t5", { gap: "none", prompt: `Write to ${EMAIL} about the export\nThen tidy up.` }, undefined, undefined, undefined as never).catch(() => {});
    const made = readBuilds(plain.id).at(-1)!;
    assert.equal(made.title, `Write to ${EMAIL} about the export`, "the row still shows the prompt's first line");
    const h = hostOf(org.id).history;
    const id = [...h.index.byKey.values()].find((e) => {
      const ev = h.index.event(e);
      return ev?.kind === "build.started" && JSON.stringify(ev).includes(made.sessionId);
    });
    assert.ok(id, "its build.started recorded");
    assert.equal(h.event({ role: "operator" }, id!)?.rationale?.what, "Coding session started");
    const dir = join(orgs.orgDir(org.id), "history");
    const files = ["events", "rationale"].flatMap((d) => (existsSync(join(dir, d)) ? readdirSync(join(dir, d)).map((f) => join(dir, d, f)) : []));
    assert.ok(files.length);
    for (const f of files) assert.ok(!readFileSync(f, "utf8").includes(EMAIL), `${f} holds no word of the prompt`);
  });

  test("a plain folder: runs in the root with the reason, in this computer's default", async () => {
    writeDefault("normal", ["vis"]);
    const p = store.projectOverseerPaths(plain.id);
    const todo = addTodo({ text: "Tidy up" }, p.todos, p.ideas);
    await po.codeItem(plain.id, { todoId: todo.id }).catch(() => null);
    const row = readBuilds(plain.id).find((r) => r.kind === "operator-coding");
    assert.ok(row?.path && !row.worktree, JSON.stringify(row));
    assert.equal(row.inRoot, "it isn't a Git repository.");
    assert.equal(JSON.parse(readFileSync(row.path!, "utf8").split("\n")[0]!).cwd, plainRoot);
    assert.deepEqual(modeEntries(row.path).at(-1)?.data.active, { version: 1, mode: "normal", strict: false, minorModes: ["vis"] }, "the default as it is: nothing adds spec");
    const info = await po.projectWorktrees(plain.id);
    assert.deepEqual({ available: info.available, reason: info.reason }, { available: false, reason: row.inRoot });
    const listed = info.sessions.find((s) => s.sessionId === row.sessionId);
    assert.deepEqual(listed && { state: listed.state, branch: listed.branch, inRoot: listed.inRoot }, { state: "root", branch: null, inRoot: "it isn't a Git repository." });
  });

  test("the default profile reaches a coding session as its mode and models only: never its removals or grants (§app.project-overseer/coding-mode)", async () => {
    // This computer's default: a pair whose When a Chat Starts part removes the web and grants messaging, in delegate · vis.
    mkdirSync(join(agentDir, "sova"), { recursive: true });
    const w = (model: string) => ({ backend: "pi", model, effort: "high" });
    writeFileSync(join(agentDir, "subagent-profiles.json"), JSON.stringify({ version: 1, profiles: [{ id: "wide-lib", name: "Wide", delegate: { planning: { primary: w("zai/glm-5.3"), fallback: null }, investigation: { primary: w("zai/glm-5.3"), fallback: null }, routine: { primary: w("zai/glm-5.3"), fallback: null }, complex: { primary: w("zai/glm-5.3"), fallback: null } }, teams: null, members: null, specWriter: null }] }));
    writeFileSync(join(agentDir, "sova", "session-profiles.json"), JSON.stringify({ version: 1, profiles: [{ id: "wide", label: "Wide", remove: ["web"], grant: ["sessions.message"], mode: "delegate", minorModes: ["vis"], subagents: "wide-lib" }] }));
    writeFileSync(join(agentDir, "sova", "default-profile.json"), JSON.stringify({ version: 1, profile: "wide" }));
    // Choosing it wrote mode.json's default too (§chat.profiles/default); a coding session reads that.
    writeDefault("delegate", ["vis"]);
    try {
      const p = store.projectOverseerPaths(plain.id);
      const todo = addTodo({ text: "Wide default" }, p.todos, p.ideas);
      await po.codeItem(plain.id, { todoId: todo.id }).catch(() => null);
      const row = readBuilds(plain.id).find((r) => r.kind === "operator-coding" && r.title === "Wide default");
      assert.ok(row?.path, JSON.stringify(readBuilds(plain.id)));
      const entries = readFileSync(row.path!, "utf8").trim().split("\n").map((l) => JSON.parse(l));
      assert.deepEqual(entries.filter((e) => e.type === "custom" && e.customType === "sova-profile"), [], "no profile entry: its removals and grants never reach a coding session");
      assert.deepEqual(modeEntries(row.path).at(-1)?.data.active, { version: 1, mode: "delegate", strict: false, minorModes: ["vis"] }, "its mode and add-ons do");
      const info = await po.projectOverseerInfo(plain.id);
      assert.deepEqual(info.codingModeNow.profile, { id: "wide", name: "Wide" }, "the page names the default profile");
    } finally {
      for (const f of ["default-profile.json", "session-profiles.json"]) rmSync(join(agentDir, "sova", f), { force: true });
      rmSync(join(agentDir, "subagent-profiles.json"), { force: true });
    }
  });

  test("a standalone project's coding start naming a profile with session powers gets its session half whole, by the Overseer (§app.project-overseer/coding-mode)", async () => {
    const { registerProjectIn } = await import("./projects/spaces");
    const soloRoot = join(tmp, "solo-profile");
    mkdirSync(soloRoot, { recursive: true });
    const solo = (await registerProjectIn("standalone", soloRoot, { name: "Solo Reader", origin: "folder" })).project;
    mkdirSync(join(agentDir, "sova"), { recursive: true });
    writeFileSync(join(agentDir, "sova", "session-profiles.json"), JSON.stringify({ version: 1, profiles: [{ id: "reader", label: "Reader", grant: ["sessions.read"] }] }));
    try {
      // No auth here: the prompt is accepted and its turn fails (or it is refused), after everything else.
      const err = await po.codeItem(solo.id, { prompt: "Read around", title: "Reader", profile: "reader", already_agreed: true }, "overseer").then(
        (r) => (r.notPrompted ? new Error(r.notPrompted) : null),
        (e: Error) => e,
      );
      if (err) assert.doesNotMatch(err.message, /not prompted|profile was not/, err.message);
      const row = readBuilds(solo.id).find((r) => r.title === "Reader");
      assert.ok(row?.path, JSON.stringify(readBuilds(solo.id)));
      const entries = readFileSync(row.path!, "utf8").trim().split("\n").map((l) => JSON.parse(l));
      const prof = entries.filter((e) => e.type === "custom" && e.customType === "sova-profile").at(-1);
      assert.deepEqual(prof?.data.profile?.grant, ["sessions.read"], "its powers came with it");
      assert.equal(prof?.data.profile?.id, "reader");
      // The same profile in an organization's project is refused before anything.
      await assert.rejects(po.codeItem(plain.id, { prompt: "p", title: "t", profile: "reader" }, "overseer"), /Reader grants session powers, which an organization's coding sessions never take, so it can't start one\./);
    } finally {
      rmSync(join(agentDir, "sova", "session-profiles.json"), { force: true });
    }
  });

  test("a profile with session powers starts a coding session in the operator's turn, a message the global Overseer passed on included, never by the project overseer on its own: nothing made, held or counted (§app.project-overseer/coding-mode)", async () => {
    const { registerProjectIn } = await import("./projects/spaces");
    const root = join(tmp, "alone");
    mkdirSync(root, { recursive: true });
    const alone = (await registerProjectIn("standalone", root, { name: "Alone", origin: "folder" })).project;
    await po.ensureProjectOverseer(alone.id);
    await po.patchProjectOverseer(alone.id, { powers: { overseer: { codingStart: true } }, holdMin: 10, caps: { createPerTurn: null, createPerDay: null, promptsPerTurn: null, codingRunning: 10 } });
    mkdirSync(join(agentDir, "sova"), { recursive: true });
    writeFileSync(join(agentDir, "sova", "session-profiles.json"), JSON.stringify({ version: 1, profiles: [{ id: "reader", label: "Reader", grant: ["sessions.read"], mode: "normal" }] }));
    const run = (name: string, opts: { attended: boolean; own?: boolean }, p: Record<string, unknown>) => po.toolsForTest(alone.id, opts).find((t) => t.name === name)!.execute("tc", p as never, undefined, undefined, undefined as never);
    const start = (opts: { attended: boolean; own?: boolean }, title: string, profile?: string) => run("sova_create_session", opts, { prompt: "Read around", already_agreed: true, title, ...(profile ? { profile } : {}) });
    const host = hostOf(alone.id);
    const stood = () => ({ holds: host.holds().length, builds: readBuilds(alone.id).length, ledgers: JSON.stringify(host.data(sids.watchSid(alone.id))?.ledgers ?? null) });
    const powersOf = (title: string) =>
      readFileSync(readBuilds(alone.id).find((r) => r.title === title)!.path!, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.customType === "sova-profile").at(-1)?.data.profile?.grant;
    /** No auth here: a start's first turn may fail, after everything this checks. */
    const turnOnly = (e: Error) => assert.doesNotMatch(e.message, /session powers|profile was not|a turn the operator started/, e.message);
    try {
      const before = stood();
      await assert.rejects(start({ attended: false }, "Alone", "reader"), /Reader grants session powers, so it starts a coding session only in a turn the operator started: ask with sova_card\. No session was created\./);
      // The same act without the tool's check, as a start held by an older Sova is delivered at its release: the statechart refuses it too.
      const act = await host.act(sids.projectSid(alone.id), "build/start", { sessionId: "past-the-tool", title: "Past", prompt: "p", mode: { mode: "normal", minorModes: [], profile: "reader", profileStart: { source: "user", id: "reader" } } }, envelopeFor(alone.id, alone.id, { by: "overseer", attended: false }), { settle: true });
      assert.equal(act.taken, false);
      assert.deepEqual(stood(), before);
      for (const own of [true, false]) {
        const title = own ? "Typed" : "Passed on";
        await start({ attended: true, own }, title, "reader").catch(turnOnly);
        assert.deepEqual(powersOf(title), ["sessions.read"], title);
      }
      // A session already running takes only the profile's models: no session powers come with a switch.
      await start({ attended: true }, "Plain").catch(turnOnly);
      await run("sova_send", { attended: true }, { session: readBuilds(alone.id).find((r) => r.title === "Plain")!.sessionId, text: "go on", profile: "reader" }).catch(turnOnly);
      assert.equal(powersOf("Plain"), undefined);
    } finally {
      rmSync(join(agentDir, "sova", "session-profiles.json"), { force: true });
    }
  });

  test("a mode that can't be set sends no prompt; the session stays, listed", async () => {
    await withModesRefused(async () => {
      const p = store.projectOverseerPaths(plain.id);
      const todo = addTodo({ text: "Never prompted" }, p.todos, p.ideas);
      const made = await po.codeItem(plain.id, { todoId: todo.id });
      assert.equal(made.notPrompted, "Started, but not prompted: its mode could not be set.");
      assert.ok(readBuilds(plain.id).some((r) => r.sessionId === made.sessionId), "listed and counted");
      assert.doesNotMatch(readFileSync(made.path, "utf8"), /"role":"user"/, "no prompt reached it");
    });
  });

  test("New Coding Session: a worktree, pinned, the commit paragraph as a note, nothing sent, no reason to look", async () => {
    writeDefault("delegate", ["align", "spec"]);
    const { Hono } = await import("hono");
    const { registerProjectOverseerRoutes } = await import("./project-overseer-routes");
    const { readTodos } = await import("./overseer-todos");
    const { convertToLlm } = await import("@earendil-works/pi-coding-agent");
    const app = new Hono();
    registerProjectOverseerRoutes(app);
    const p = store.projectOverseerPaths(project.id);
    await po.ensureProjectOverseer(project.id);
    const pendingBefore = store.readMemo(p).pending;
    const todosBefore = JSON.stringify(readTodos(p.todos));
    const res = await app.request(`/api/projects/${project.id}/overseer/coding`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(res.status, 201);
    const made = (await res.json()) as { path: string; sessionId: string; worktree?: { branch: string; path: string }; modeNotSet?: string };
    assert.equal(made.modeNotSet, undefined);
    assert.match(made.worktree?.branch ?? "", /^sova\/coding-[0-9a-f]{6}$/);
    const row = readBuilds(project.id).find((r) => r.sessionId === made.sessionId)!;
    assert.deepEqual([row.kind, row.title, row.worktree?.branch], ["operator-coding", undefined, made.worktree!.branch], "the operator's, untitled, in its worktree");
    const lines = readFileSync(made.path, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(lines[0].cwd, made.worktree!.path);
    assert.deepEqual(modeEntries(made.path).at(-1)?.data.active, { version: 1, mode: "delegate", strict: false, minorModes: ["align", "spec"] }, "this computer's default, pinned");
    assert.ok(!lines.some((e) => e.type === "message"), "nothing was sent: no user message, no reply");
    const notes = lines.filter((e) => e.type === "custom_message" && e.customType === po.CODING_WORKTREE_NOTE);
    assert.equal(notes.length, 1);
    assert.equal(notes[0].content, po.codingWorktreeParagraph({ branch: made.worktree!.branch, target: "master" }));
    assert.equal(notes[0].display, true);
    // Persisted, and the model gets it: reopened from the file, it is in the context as a user message.
    await disposeHeldChat(made.path, "test: reopen");
    const chat = await acquireChat(made.path);
    const llm = convertToLlm(piSession(chat).sessionManager.buildSessionContext().messages);
    assert.ok(llm.some((m) => m.role === "user" && JSON.stringify(m.content).includes(`on the branch ${made.worktree!.branch}`)), JSON.stringify(llm));
    // Only its own: an earlier test's merge may still reach the watch in this window (master notes every merge).
    const added = store.readMemo(p).pending.filter((t) => !pendingBefore.includes(t));
    assert.deepEqual(added.filter((t) => t.includes(made.sessionId) || t.includes(made.worktree!.branch)), [], "no reason to look");
    assert.equal(JSON.stringify(readTodos(p.todos)), todosBefore, "no to-do touched");
    const info = await po.projectOverseerInfo(project.id);
    const listed = info.coding.find((s) => s.sessionId === made.sessionId);
    assert.deepEqual(listed && { startedBy: listed.startedBy, title: listed.title, branch: listed.branch }, { startedBy: "operator", title: "", branch: made.worktree!.branch });
    // The overseer sees it, as the operator's.
    const list = po.toolsForTest(project.id).find((t) => t.name === "sova_list_sessions")!;
    const out = ((await list.execute("t", {}, undefined, undefined, undefined as never)).content[0] as { text: string }).text;
    assert.ok(out.includes(`- ${made.sessionId} "Untitled coding session" · started by the operator · idle · ${made.worktree!.branch} · no commits yet`), out);
    // A minor mode like the others (§app.project-overseer/coding-mode): the mode menu's switch leaves spec out, and it stays out.
    const modeUrl = `/api/mode?path=${encodeURIComponent(made.path)}`;
    const post = (body: unknown) => serverApp.request(modeUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await post({ minorModes: ["align"] })).status, 200);
    assert.deepEqual(held(chat).minorModes, ["align"], "spec is off");
    assert.equal((await post({ mode: "normal" })).status, 200);
    assert.deepEqual(held(chat).minorModes, ["align"], "a switch naming no minor modes keeps the session's own");
    assert.equal((await post({ minorModes: ["align", "spec"] })).status, 200);
    assert.deepEqual(held(chat).minorModes, ["align", "spec"], "and on again");
    // Clean Up's husk sweep never takes it; an ordinary empty session of the same age is taken.
    const { cleanupSessions, idOf } = await import("./sessions-index");
    const husk = join(agentDir, "sessions", "--tmp-husk--", "2026-09-28T00-00-00-000Z_01a0e999-0000-7000-8000-000000000001.jsonl");
    mkdirSync(dirname(husk), { recursive: true });
    writeFileSync(husk, `${JSON.stringify({ type: "session", version: 3, id: "01a0e999-0000-7000-8000-000000000001", timestamp: new Date().toISOString(), cwd: tmp })}\n`);
    await disposeHeldChat(made.path, "test: sweep");
    const old = new Date(Date.now() - 3_600_000);
    utimesSync(husk, old, old);
    utimesSync(made.path, old, old);
    const swept = await cleanupSessions({ mode: "husks", dryRun: true });
    assert.ok(swept.deletedIds.includes(idOf(husk)), "the control husk is a candidate");
    assert.ok(!swept.deletedIds.includes(made.sessionId), "the project's coding session is not");
    rmSync(husk);
  });

  test("Set Up with a Chat (§app.project-setup/context, /start): its instructions as a hidden note the model reads, no worktree note, nothing sent on a set-up part", async () => {
    const { SETUP_NOTE, parseSetupStart } = await import("../shared/setup-start");
    const { convertToLlm } = await import("@earendil-works/pi-coding-agent");
    // Its own project, releases set up on master; a key for the model so its session can be made. Opened quietly from
    // the Releases tab, nothing is sent, so no model request is ever made.
    const root = join(tmp, "src", "setup");
    mkdirSync(join(root, ".sova"), { recursive: true });
    writeFileSync(join(root, ".sova", "project.json"), `${JSON.stringify({ version: 1, release: { playbook: ".sova/playbook-config/release" } })}\n`);
    git(root, "init", "-q", "-b", "master");
    git(root, "-c", "user.email=t@example.invalid", "-c", "user.name=T", "-c", "commit.gpgsign=false", "add", "-A");
    git(root, "-c", "user.email=t@example.invalid", "-c", "user.name=T", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "init");
    const sp = await orgs.addProject(org.id, { name: "Setup", root });
    const authFile = join(agentDir, "auth.json");
    writeFileSync(authFile, JSON.stringify({ zai: { type: "api_key", key: "test-key-never-sent" } }));
    try {
      // The clock stands still while the key exists: a watch's look now would open its overseer on this key's model, which later builds take.
      const frozenAt = Date.now();
      po.setClockForTest(() => frozenAt);
      const res = await serverApp.request(`/api/projects/${sp.id}/setup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: "releases", model: "zai/glm-5.3" }) });
      const made = (await res.json()) as { path: string; sessionId: string; worktree?: { branch: string }; error?: string };
      assert.equal(res.status, 201, made.error);
      const all = readFileSync(made.path, "utf8").trim().split("\n").map((l) => JSON.parse(l));
      const notes = all.filter((e) => e.type === "custom_message" && e.customType === SETUP_NOTE);
      assert.equal(notes.length, 1, "one note");
      assert.equal(all.filter((e) => e.type === "custom_message" && e.customType === po.CODING_WORKTREE_NOTE).length, 0, "no visible worktree note: the note carries its paragraph");
      const text = String(notes[0].content);
      assert.ok(text.includes(po.codingWorktreeParagraph({ branch: made.worktree!.branch, target: "master" })));
      assert.deepEqual(parseSetupStart(text), { line: "Setup chat started from the Releases tab", projectId: sp.id });
      assert.ok(!text.includes("## The flow"), "the playbook named, never inlined");
      assert.match(text, /Do nothing until they write/);
      assert.ok(!all.some((e) => e.type === "message"), "quiet: nothing sent, no turn");
      // The model reads it at its first turn: in the context, as a user message.
      const chat = await acquireChat(made.path);
      const llm = convertToLlm(piSession(chat).sessionManager.buildSessionContext().messages);
      assert.ok(llm.some((m) => m.role === "user" && JSON.stringify(m.content).includes("## This project")), JSON.stringify(llm).slice(0, 400));
      await disposeHeldChat(made.path, "test: done");
    } finally {
      rmSync(authFile, { force: true });
      try {
        await (await getModelRuntime()).getAvailable(); // pi forgets the key before a look can run
      } finally {
        po.setClockForTest(null);
      }
    }
  });

  test("a session Sova cuts a worktree for tracks it as its own: the `worktrees` entry its tool would write, in the file before its runtime opens", async () => {
    const { worktreesOf } = await import("./worktrees-state");
    const { readBranch } = await import("./harness/pi/reader");
    const { readReadinessScan } = await import("./merge-readiness");
    const { restoreActive } = await import("../pi-config/extensions/worktrees/state.ts");
    const head = git(client, "rev-parse", "HEAD");
    const made = await po.startCoding(project.id, {});
    assert.ok(made.worktree, JSON.stringify(made));
    const tree = { path: made.worktree.path, branch: made.worktree.branch, base: head, baseBranch: "master", status: "active", session: made.sessionId, how: "created" };
    const tracked = (set: { trees: { at: number }[] } | undefined) => set?.trees.map(({ at: _at, ...t }) => t);
    // What `worktree create` records (pi-config/extensions/worktrees/index.ts): the same tree, by the file's own fold.
    assert.deepEqual(tracked(worktreesOf(await readBranch(made.path))), [tree]);
    // Merge readiness reads a branch only from that entry: with it the session's branch can read Ready to land.
    const { facts } = await readReadinessScan(made.path, statSync(made.path).size, null);
    assert.deepEqual(tracked(facts ?? undefined), [tree], "merge readiness reads its branch");
    // Its runtime restores the set from its branch when it opens, so its `worktree` tool holds the tree (a later
    // `create` or merge writes the whole set: a tree it never restored would drop out of it). The mode pin and the
    // commit note went in after it, on the same branch.
    await disposeHeldChat(made.path, "test: reopen");
    const chat = await acquireChat(made.path);
    assert.deepEqual(tracked(restoreActive(piSession(chat).sessionManager.getBranch())), [tree], "the tool's own restore reads it");
    assert.equal(modeEntries(made.path).length, 1, "and the mode pin is on that branch too");
  });

  test("New Coding Session in a plain folder: in the root, with the reason and no note; an unknown project is 404", async () => {
    const { Hono } = await import("hono");
    const { registerProjectOverseerRoutes } = await import("./project-overseer-routes");
    const app = new Hono();
    registerProjectOverseerRoutes(app);
    const made = await po.startCoding(plain.id, {});
    assert.deepEqual([made.worktree, made.note], [undefined, "it isn't a Git repository."]);
    assert.equal(JSON.parse(readFileSync(made.path, "utf8").split("\n")[0]!).cwd, plainRoot);
    assert.doesNotMatch(readFileSync(made.path, "utf8"), /sova-coding-worktree|"type":"message"|"customType":"worktrees"/, "no note, nothing sent, no worktree tracked");
    const res = await app.request(`/api/projects/prj_zzzzzzzz/overseer/coding`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(res.status, 404);
    const listed = () => readdirSync(dirname(made.path)).length;
    const before = listed();
    const refused = await app.request(`/api/projects/${plain.id}/overseer/coding`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: "do it" }) });
    assert.equal(refused.status, 400);
    assert.equal((await refused.json()).error, "This starts a session with no first prompt. To send one, start it from a to-do or idea (items/code).");
    assert.equal(listed(), before, "no session was started");
    const ok = await app.request(`/api/projects/${plain.id}/overseer/coding`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "fine" }) });
    assert.equal(ok.status, 201);
  });

  test("New Coding Session whose mode can't be set: started and listed, and it says so", async () => {
    await withModesRefused(async () => {
      const made = await po.startCoding(project.id, {});
      assert.equal(made.modeNotSet, "Started, but its mode could not be set. Set it from the chat's mode menu before you send.");
      const info = await po.projectOverseerInfo(project.id);
      assert.ok(info.coding.some((s) => s.sessionId === made.sessionId), "listed");
      assert.doesNotMatch(readFileSync(made.path, "utf8"), /sova-coding-worktree|"type":"message"/, "no note, nothing sent");
    });
  });

  test("a loadout that loads no extension is handed no extension flag (no \"Unknown option\" line)", async () => {
    const { currentLinkOrigin, extensionFlagsFor } = await import("./chat-manager");
    assert.ok(currentLinkOrigin(), "the listener's origin is known, so ordinary runtimes get the link flag too");
    assert.deepEqual([...extensionFlagsFor(plainRoot, false, true)], [], "the project overseer and baton sessions: none, not even the always-on Claude Code provider");
    assert.deepEqual([...extensionFlagsFor(plainRoot, false, false).keys()], ["claude-code-provider", "slim-tools", "sova-link", "sova-link-token", "sova-link-tools"], "an ordinary session keeps them, the provider and the slim tools with no setting at all");
    assert.equal(extensionFlagsFor(plainRoot, false, false).get("sova-link-tools"), "legacy", "an ordinary session: only the link tools its transcript already declares");
    assert.equal(extensionFlagsFor(plainRoot, false, false, "member").get("sova-link-tools"), "member");
  });

  test("F20 (r3): at L3 the item statechart's own build of a gap's promoted decisions gets this computer's default, then its first prompt", async () => {
    writeDefault("delegate", ["align"]);
    // A codingMode an older overseer.json holds is ignored: the default wins.
    const pf = store.projectOverseerPaths(project.id).settings;
    writeFileSync(pf, JSON.stringify({ ...JSON.parse(readFileSync(pf, "utf8")), codingMode: { mode: "normal", minorModes: ["spec"] } }));
    await po.patchProjectOverseer(project.id, { autonomy: "L3", holdMin: 0 });
    const placement = orgs.placementSid(org.id, project.id);
    const itemSid = `item/${org.id}/${project.id}/g_build1`;
    const envelope = envelopeFor(org.id, project.id, { by: "overseer", attended: true });
    assert.equal((await hostOf(org.id).act(placement, "gap/file", { gapId: "g_build1", ideaId: "§gap/login" }, envelope, { settle: true })).taken, true);
    const before = readBuilds(project.id).length;
    // A promoted decision of the gap, as its decision session reports it: the statechart builds it itself.
    await hostOf(org.id).act(
      itemSid,
      "link/moved",
      { from: `decision/${org.id}/${project.id}/d_login1`, statechart: "decision", states: ["promoted"], running: true, exported: { state: "promoted", statement: "The login page asks for email and password.", record: "§req/login" } },
      envelopeFor(org.id, project.id, { by: "statechart", attended: false }),
      { settle: true },
    );
    let row: ReturnType<typeof readBuilds>[number] | undefined;
    const sidOf = (r: { sessionId: string }) => sids.buildSid(project.id, r.sessionId);
    for (let i = 0; i < 200 && !(row && hostOf(org.id).configuration(sidOf(row))?.includes("ready")); i++) {
      await new Promise((r) => setTimeout(r, 50));
      row = readBuilds(project.id).slice(before).find((r) => r.title === "Build §gap/login");
    }
    assert.ok(row?.path, `the statechart started a build: ${JSON.stringify(readBuilds(project.id).slice(before))}`);
    const sid = sidOf(row);
    const d = hostOf(org.id).data(sid) ?? {};
    assert.ok(hostOf(org.id).configuration(sid)?.includes("ready"), "its setup ended");
    assert.equal(d["modeNotSet"], undefined, "its mode was set");
    assert.deepEqual(modeEntries(row.path).at(-1)?.data.active, { version: 1, mode: "delegate", strict: false, minorModes: ["align"] }, "this computer's default, never a stored codingMode");
    assert.match((await buildsOf(project.id, client)).find((r) => r.sessionId === row!.sessionId)?.worktree?.branch ?? "", /^sova\/build-gap-login-[0-9a-f]{6}$/, "its branch is named after its title");
    // No auth here: the runtime takes the prompt and its turn fails, so the file may never show it; the statechart's
    // log shows the first prompt sent and answered.
    const rows = hostOf(org.id).log.rows({ sessions: [sid] });
    const setup = rows.map((r) => r.after.find((x) => ["making-worktree", "setting-mode", "prompting", "ready", "not-started"].includes(x)));
    assert.deepEqual([...new Set(setup)], ["making-worktree", "setting-mode", "prompting", "ready"], "mode set, then the first prompt");
    assert.ok(rows.some((r) => r.event === "effect/done" && r.before.includes("prompting") && r.after.includes("ready")), "the prompt was taken");
    assert.equal(d["promptError"], undefined);
  });

  test("F20: the statechart's own build whose mode can't be set is not prompted, and its Pipeline row says so", async () => {
    await withModesRefused(async () => {
      await po.patchProjectOverseer(project.id, { autonomy: "L3", holdMin: 0 });
      const envelope = envelopeFor(org.id, project.id, { by: "overseer", attended: true });
      await hostOf(org.id).act(orgs.placementSid(org.id, project.id), "gap/file", { gapId: "g_build2", ideaId: "§gap/logout" }, envelope, { settle: true });
      const before = readBuilds(project.id).length;
      await hostOf(org.id).act(
        `item/${org.id}/${project.id}/g_build2`,
        "link/moved",
        { from: `decision/${org.id}/${project.id}/d_logout1`, statechart: "decision", states: ["promoted"], running: true, exported: { state: "promoted", statement: "Logout clears the session.", record: "§req/logout" } },
        envelopeFor(org.id, project.id, { by: "statechart", attended: false }),
        { settle: true },
      );
      let row: ReturnType<typeof readBuilds>[number] | undefined;
      for (let i = 0; i < 200 && !(row && hostOf(org.id).configuration(sids.buildSid(project.id, row.sessionId))?.includes("ready")); i++) {
        await new Promise((r) => setTimeout(r, 50));
        row = readBuilds(project.id).slice(before).find((r) => r.title === "Build §gap/logout");
      }
      assert.ok(row?.modeNotSet, "its mode was not set");
      assert.doesNotMatch(readFileSync(row.path!, "utf8"), /"role":"user"/, "no prompt reached it");
      const b = pipelineInfo(org.id, project.id).rows.find((r) => r.gap === "§gap/logout")?.builds.find((x) => x.sessionId === row!.sessionId);
      assert.equal(b?.notPrompted, "Started, but not prompted: its mode could not be set.");
    });
  });

  test("F21: a build's turn start reaches its statechart: the Pipeline reads it working, and the at-once cap counts it", async () => {
    const p = store.projectOverseerPaths(project.id);
    store.patchPoSettings(p, { autonomy: "L3", holdMin: 0, caps: { codingRunning: 1, createPerTurn: null, createPerDay: null } });
    const asked = po.toolsForTest(project.id, { attended: true }).find((t) => t.name === "sova_create_session")!;
    // Another build may still run from an earlier test: the cap counts only this one's.
    for (const s of hostOf(org.id).sessions("build")) if (s.data.turn === "working") await hostOf(org.id).act(s.id, "turn/ended", {}, { by: "system" } as never);
    const before = readBuilds(project.id).length;
    await asked.execute("f21a", { gap: "none", prompt: "Cap test", title: "Cap test" }, undefined, undefined, undefined as never).catch((e: Error) => assert.fail(e.message));
    const row = readBuilds(project.id).slice(before).find((r) => r.title === "Cap test")!;
    assert.ok(row?.path);
    const sid = sids.buildSid(project.id, row.sessionId);
    // The runtime's own agent_start (its session's event; no model runs here) reaches the statechart.
    const seen: string[] = [];
    const off = onAgentStarted((path) => seen.push(path));
    const chat = await acquireChat(row.path!);
    (piSession(chat) as unknown as { _emit(e: unknown): void })._emit({ type: "agent_start" });
    off();
    assert.ok(seen.includes(row.path!), "agent_start reached the listener");
    for (let i = 0; i < 750 && hostOf(org.id).data(sid)?.turn !== "working"; i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(hostOf(org.id).log.rows({ sessions: [sid] }).some((r) => r.event === "turn/started"), "its statechart heard the turn start");
    // Mid-turn (as agent_start leaves it): the Pipeline's turn is working, and a second build is over the cap.
    assert.equal(readBuild(project.id, row.sessionId)?.turn, "working");
    await assert.rejects(
      () => asked.execute("f21b", { gap: "none", prompt: "Second", title: "Second" }, undefined, undefined, undefined as never),
      /1 of its coding sessions are running, and the limit is 1 at once\./,
    );
    // The turn's end, as the runtime's agent_settled says it: its history headline names the session's given title.
    await po.noteCodingSettled(row.path!);
    assert.notEqual(hostOf(org.id).data(sid)?.turn, "working", "its statechart heard the turn end");
    const h = hostOf(org.id).history;
    const finished = [...h.index.byKey.values()].map((e) => h.index.event(e)).filter((ev) => ev?.kind === "build.finished" && JSON.stringify(ev).includes(row.sessionId));
    // the second build's cap check heard the runtime idle (syncBuildTurn) and ended it too: each end names it
    assert.ok(finished.length >= 1);
    for (const ev of finished) assert.equal(h.event({ role: "operator" }, ev!.id)?.rationale?.what, "Coding session turn finished: Cap test");
    store.patchPoSettings(p, { caps: { codingRunning: 2 } });
  });

  test("the operator's Start coding on a §gap/… idea: the gap's own build when it has promoted decisions to build, else a plain one", async () => {
    await po.patchProjectOverseer(project.id, { autonomy: "L1", holdMin: 0 });
    const idea = po.toolsForTest(project.id, { attended: true }).find((t) => t.name === "sova_idea")!;
    await idea.execute("gx", { op: "add", id: "§gap/export", title: "Export to CSV" }, undefined, undefined, undefined as never);
    const itemSid = (await import("./overseer-org-part")).itemOfGap(org.id, project.id, "§gap/export")!;
    assert.ok(itemSid);
    const gapBuilds = () => pipelineInfo(org.id, project.id).rows.find((r) => r.gap === "§gap/export")?.builds ?? [];
    // Nothing promoted yet: a plain coding session, as before.
    const plain = await po.codeItem(project.id, { ideaId: "§gap/export" }).catch((e: Error) => assert.fail(e.message));
    assert.ok(!gapBuilds().some((b) => b.sessionId === plain.sessionId), "not the gap's");
    // Its history names the gap it was started from (the id its act carried), never as a cause.
    const hist = hostOf(org.id).history;
    const ev = (key: string) => hist.index.entry(hist.index.byKey.get(key)!)!;
    const gapEv = ev(`gap:${itemSid.slice(itemSid.lastIndexOf("/") + 1)}`);
    const buildEv = ev(`sc:build/${project.id}/${plain.sessionId}`);
    assert.equal(buildEv.kind, "build.started");
    assert.deepEqual(buildEv.rels, [{ type: "named-target", event: gapEv.id }], "the plain build names its gap");
    assert.deepEqual(buildEv.triggers, []);
    // A promoted decision of the gap: Start coding is the gap's build, on its Pipeline row.
    await hostOf(org.id).act(
      itemSid,
      "link/moved",
      { from: `decision/${org.id}/${project.id}/d_export1`, statechart: "decision", states: ["promoted"], running: true, exported: { state: "promoted", statement: "Export writes CSV.", record: "§req/export" } },
      envelopeFor(org.id, project.id, { by: "statechart", attended: false }),
      { settle: true },
    );
    const onGap = await po.codeItem(project.id, { ideaId: "§gap/export" }).catch((e: Error) => assert.fail(e.message));
    assert.ok(gapBuilds().some((b) => b.sessionId === onGap.sessionId), "the gap's build");
    assert.equal(readBuild(project.id, onGap.sessionId)?.kind, "operator-coding", "still the operator's (never on the overseer's caps)");
  });

  test("gathering sessions stay mode-less, whatever the default", async () => {
    const p = store.projectOverseerPaths(project.id);
    // No hold (q10): the unattended start goes at once, so its session exists to open.
    writeDefault("delegate", ["spec"]);
    store.patchPoSettings(p, { holdMin: 0 });
    const tool = po.toolsForTest(project.id).find((t) => t.name === "sova_start_gathering")!;
    const out = await tool.execute("g1", { gap: "none", person: "Tony", why: "Nobody has said this yet.", public_title: "Hosting", goal: "Where it runs", question: "Where does it run?" }, undefined, undefined, undefined as never);
    const path = (out.details as { path: string }).path;
    const chat = await acquireChat(path);
    assert.equal(chat.special, "baton");
    assert.equal(piSession(chat).extensionRunner.getCommand("mode"), undefined, "no mode engine: a gathering chat loads no extension");
    assert.deepEqual(modeEntries(path), [], "no mode entry");
  });
});
