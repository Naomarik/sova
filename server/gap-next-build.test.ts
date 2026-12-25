// A gap's next build (§app.project-overseer/gaps): a build that came to nothing holds its gap no longer once Remove
// Worktree took its worktree, and no failed read ever frees a gap. The real engine and its vendored charts, the real
// Remove Worktree route and real git, which a program of its name kills where a case says so.
import "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { Hono } from "hono";
import { askGapAgain, buildSetupEnded, seedBuildEffectsForTest } from "./build-loadout";
import { scratchRoot } from "./test-scratch";
import * as orgs from "./orgs";
import { envelopeFor, hostOf, setOrgClockForTest } from "./org-engine";
import { configureCleanup, resetCleanup } from "./worktree-cleanup";
import { readBranch } from "./harness/pi/reader";
import { mergeCodingWorktree, patchProjectOverseer, projectWorktrees, removeCodingWorktree } from "./project-overseer";
import { registerProjectOverseerRoutes } from "./project-overseer-routes";
import { pipelineInfo } from "./project-pipeline";
import { cutWorktree, gitRootOf } from "./project-worktrees";
import { settled } from "./workspace-git";
import { isReleaseBranch } from "../shared/release";
import { newReleaseId, releaseBranchOf } from "./project-services/release";
import { offersRemove, removeSentence } from "../src/lib/coding-worktrees";
import { sessionBranches, sessionGroup } from "../src/lib/project-sessions";

const tmp = scratchRoot("sova-gap-next-");
const real = process.env.PATH!.split(":").map((d) => join(d, "git")).find((f) => existsSync(f))!;
const bin = join(tmp, "bin");
mkdirSync(bin);
const kill = (what: string, unless = "", how = "kill -9 $$") => writeFileSync(join(bin, "git"), `#!/bin/sh\n${what ? `case "$*" in ${what}) ${unless} ${how};; esac\n` : ""}[ -z "$GIT_RUNS" ] || echo "$GIT_MERGE_AUTOEDIT $*" >> "$GIT_RUNS"\nexec '${real}' "$@"\n`, { mode: 0o755 });
kill("");
const PATH = process.env.PATH;
process.env.PATH = `${bin}:${PATH}`;
delete process.env.GIT_MERGE_AUTOEDIT; // set by the worktrees runner alone, which is how a count tells its git from others'
/** Every question a reading of a branch asks. */
const READS = "*rev-list*|*merge-base*|*'rev-parse --verify'*";

const org = await orgs.createOrg({ name: "Gaps", dir: join(tmp, "ws") });
after(async () => {
  process.env.PATH = PATH;
  await settled(join(tmp, "ws"));
  rmSync(tmp, { recursive: true, force: true });
});
const app = new Hono();
registerProjectOverseerRoutes(app);
const git = (cwd: string, ...a: string[]) => execFileSync(real, ["-c", "user.name=T", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const commit = (cwd: string, f: string) => (writeFileSync(join(cwd, f), f), git(cwd, "add", "-A"), git(cwd, "commit", "-q", "-m", f));

let n = 0;
/** A gap with one promoted decision and one build of it, its worktree cut and its turn over. `beside`: in that one's project. */
async function gap(level = "L0", beside?: { root: string; project: { id: string } }) {
  const id = `s${++n}`;
  const root = beside?.root ?? join(tmp, id, "repo");
  if (!beside) {
    mkdirSync(root, { recursive: true });
    git(root, "init", "-q", "-b", "master");
    commit(root, "first.txt");
  }
  const project = beside?.project ?? (await orgs.addProject(org.id, { name: `P${n}`, root }));
  if (!beside) await patchProjectOverseer(project.id, { autonomy: level });
  const host = hostOf(org.id);
  const { worktree } = await cutWorktree(await gitRootOf(root) as Exclude<Awaited<ReturnType<typeof gitRootOf>>, { reason: string }>, root, "Build it");
  const by = (who: string, attended: boolean) => envelopeFor(org.id, project.id, { by: who, attended } as never);
  await host.act(orgs.placementSid(org.id, project.id), "gap/file", { gapId: `g_${id}`, ideaId: beside ? `§gap/${id}` : "§gap/x" }, by("overseer", true), { settle: true });
  const item = `item/${org.id}/${project.id}/g_${id}`;
  const file = join(tmp, `${id}.jsonl`);
  writeFileSync(file, "");
  seedBuildEffectsForTest(id, { path: file, worktreePath: worktree.path, made: { branch: worktree.branch, base: worktree.base, target: worktree.target } });
  const start = (sessionId: string) => host.act(item, "build/start", { sessionId, title: "Build it", prompt: "" }, by("operator", true), { settle: true });
  const promote = () => host.act(item, "link/moved", { from: `decision/${org.id}/${project.id}/d1`, statechart: "decision", states: ["promoted"], running: true, exported: { state: "promoted", statement: "s", record: "§r/d1" } }, by("statechart", false), { settle: true });
  await promote();
  assert.ok((await start(id)).taken);
  await buildSetupEnded(project.id, `build/${project.id}/${id}`);
  return {
    root, worktree, project, id,
    data: () => host.data(`build/${project.id}/${id}`)!,
    phase: () => host.data(item)?.phase,
    builds: () => Object.keys(host.data(item)?.builds as object).length,
    read: () => projectWorktrees(project.id),
    remove: async () => {
      const r = await app.request(`/api/projects/${project.id}/overseer/worktrees/remove`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId: id }) });
      assert.equal(r.status, 200, await r.text());
    },
    /** Whether the gap takes its next build now, without starting one: the refusal's words, or null. */
    refusal: () => {
      const t = host.trial(item, "build/start", { sessionId: "trial", title: "t" }, by("operator", true)) as { taken: boolean; refusal?: { sentence: string } };
      return t.taken ? null : t.refusal!.sentence;
    },
    /** The Overseer's sova_correct, by the operator. */
    recordMerge: async () => assert.ok((await host.act(`build/${project.id}/${id}`, "correct/merged", { commit: worktree.base, reason: "nothing in it is needed" }, by("operator", true), { settle: true })).taken),
    host, item, file,
    start: () => {
      seedBuildEffectsForTest(`${id}-next`, { made: { branch: "sova/next", base: worktree.base, target: "master" } });
      return start(`${id}-next`);
    },
  };
}
type Gap = Awaited<ReturnType<typeof gap>>;
const says = (why: string) => `§gap/x already has an open build ("Build it"): ${why}; a decision promoted since is built after.`;
const MERGE_OR_REMOVE = says("merge it first, or remove its worktree if it has no commits");
const LEFT = (why: string) => says(`its worktree was removed, but ${why}`);
const UNSAID = LEFT("Git hasn't said what it left. Open the project page to read it again");
const UNREAD = LEFT("Git couldn't be read. Open the project page to read it again");
const RECORD = "ask the Project Overseer to record its merge";
const NO_RECORD = LEFT(`Sova has no whole record of what was committed in it. If nothing in it is needed, ${RECORD}`);
const ON = (branch: string) => `its session left commits on ${branch} that haven't landed. `;
const MISSING = says("its worktree folder is missing. Remove its worktree on the project page");
const others = (g: Gap) => (commit(g.root, "others.txt"), git(g.worktree.path, "merge", "-q", "master"));
const work = (g: Gap) => commit(g.worktree.path, "mine.txt");

const NOTHING: Record<string, (g: Gap) => void> = {
  "it did nothing": () => {},
  "it only took its target in": others,
  "its worker's branch landed by itself, and it took the target in": (g) => {
    const wk = join(g.root, "..", "wk");
    git(g.worktree.path, "worktree", "add", "-q", "-b", "feat/wk", wk);
    commit(wk, "worker.txt");
    git(g.root, "merge", "-q", "feat/wk");
    git(g.worktree.path, "merge", "-q", "master");
  },
};

describe("a build that came to nothing", () => {
  for (const [what, shape] of Object.entries(NOTHING))
    test(`${what}: its gap waits while its worktree is there, and takes the next build once Remove Worktree took it`, async () => {
      const g = await gap();
      shape(g);
      await g.read();
      assert.equal(g.refusal(), MERGE_OR_REMOVE);
      await g.remove();
      assert.deepEqual([g.refusal(), g.phase()], [null, "awaiting-build"]);
      assert.equal((await g.start()).taken, true);
      assert.equal(g.builds(), 2);
      assert.notEqual(g.refusal(), null, "the next one holds it in turn");
    });

  test("removed with no page ever having read it: the removal's own read says so", async () => {
    const g = await gap();
    await g.remove();
    assert.equal(g.refusal(), null);
  });

  test("a commit made on its kept branch after that: it holds the gap again", async () => {
    const g = await gap();
    await g.remove();
    git(g.root, "checkout", "-q", g.worktree.branch);
    commit(g.root, "late.txt");
    git(g.root, "checkout", "-q", "master");
    await g.read();
    assert.deepEqual([g.data().gitEmpty, g.refusal()], [false, MERGE_OR_REMOVE]);
  });
});

describe("no other build frees its gap", () => {
  test("commits its target lacks, the worktree removed: only merging them does, as the refusal says", async () => {
    const g = await gap();
    work(g);
    await g.read();
    await g.remove();
    assert.equal(g.refusal(), MERGE_OR_REMOVE);
    await g.read();
    assert.equal(g.refusal(), MERGE_OR_REMOVE);
    await mergeCodingWorktree(g.project.id, g.id);
    assert.equal(g.refusal(), null);
  });

  // The branch state reads no-commits in all of these but the last: it starts there, and a failed read leaves it there.
  const CASES: [string, (g: Gap) => unknown, string][] = [
    ["never read, unlanded work on it", (g) => work(g), UNREAD],
    ["read empty, then given work", async (g) => (await g.read(), work(g)), UNREAD],
    ["it did nothing", () => {}, UNREAD],
    ["read with unlanded work", async (g) => (work(g), await g.read()), MERGE_OR_REMOVE],
  ];
  for (const [what, shape, why] of CASES)
    test(`git killed at every read of the branch while it is removed: ${what}`, async () => {
      const g = await gap();
      await shape(g);
      kill(READS);
      try {
        await g.remove();
        assert.equal(existsSync(g.worktree.path), false);
        assert.equal(g.refusal(), why, "removed on a read that failed");
        await g.read();
        assert.equal(g.refusal(), why, "and a page that can't read it either");
      } finally {
        kill("");
      }
      await g.read();
      // Read again and well: git's word now decides, either way.
      assert.equal(g.refusal(), what === "it did nothing" ? null : MERGE_OR_REMOVE);
    });

  // Killed: the count and the history, which only the label asks. Its deletion asks if it is there and in its target.
  test("the label's read killed, the branch deleted all the same: its deletion and its history say what it held", async () => {
    for (const [what, shape] of [...Object.entries(NOTHING).slice(1), ["its own work landed", (g: Gap) => (work(g), git(g.root, "merge", "-q", g.worktree.branch))] as const]) {
      const g = await gap();
      shape(g);
      kill("*rev-list*|*--git-path*");
      try {
        await g.remove();
      } finally {
        kill("");
      }
      assert.equal(git(g.root, "branch", "--list", g.worktree.branch), "", `${what}: the branch went, as it would have`);
      const landed = what === "its own work landed";
      // Whether anything else is left was asked of the killed git too: no answer holds it, and the next page read gives one.
      if (!landed) assert.deepEqual([g.data().branchState, g.refusal()], ["no-commits", UNREAD], what);
      await g.read();
      assert.deepEqual([g.data().gitEmpty, g.data().branchState], [!landed, landed ? "merged" : "no-commits"], what);
      assert.deepEqual([g.phase(), g.refusal()], [landed ? "merged" : "awaiting-build", null], what);
    }
  });

  test("one read of many failing is enough to be no word", async () => {
    for (const one of ["*rev-list*", "*merge-base*", "*'rev-parse --verify'*"]) {
      const g = await gap();
      work(g);
      kill(one);
      try {
        await g.remove();
      } finally {
        kill("");
      }
      assert.notEqual(g.refusal(), null, one);
      assert.notEqual(g.data().gitEmpty, true, one);
    }
  });

  test("a removal recorded before its folder's history was kept: nothing says what was committed in it, until its merge is recorded", async () => {
    const g = await gap();
    // As an older Sova's effect answered.
    seedBuildEffectsForTest(g.id, { path: join(tmp, `${g.id}.jsonl`), worktreePath: g.worktree.path, made: {}, remove: { branchDeleted: false } });
    git(g.root, "worktree", "remove", g.worktree.path);
    kill(READS); // the route's own page read after it
    try {
      await g.remove();
    } finally {
      kill("");
    }
    assert.deepEqual([g.data().tree, g.data().branchState, g.refusal()], ["removed", "no-commits", UNREAD]);
    await g.read();
    assert.equal(g.refusal(), NO_RECORD);
    await g.recordMerge();
    assert.equal(g.refusal(), null, "as the refusal says");
    await g.read();
    assert.equal(g.refusal(), null);
  });

  test("its folder deleted by hand: still held, and the refusal says what to do", async () => {
    const g = await gap();
    const away = `${g.worktree.path}-away`;
    renameSync(g.worktree.path, away);
    await g.read();
    assert.equal(g.refusal(), MISSING);
    renameSync(away, g.worktree.path);
    await g.read();
    await g.remove();
    assert.equal(g.refusal(), null, "put back and removed");
  });
});

// What the page's confirm says of a missing folder, from the row the page gets (src/lib/coding-worktrees.ts).
test("Remove Worktree's confirm on a missing folder names it, and says what is gone already", async () => {
  const FATE: [string, (g: Gap) => unknown, (g: Gap) => string][] = [
    ["did nothing", () => {}, (g) => ` is already gone. The branch ${g.worktree.branch} keeps its commits. `],
    ["took its target in", others, (g) => ` is already gone. The branch ${g.worktree.branch}, which has no commits of its own, goes away. `],
    ["landed", (g) => (work(g), git(g.root, "merge", "-q", g.worktree.branch)), (g) => ` is already gone. The merged branch ${g.worktree.branch} goes away. `],
    ["its branch gone too", (g) => () => git(g.root, "branch", "-q", "-D", g.worktree.branch), (g) => ` and the branch ${g.worktree.branch} are already gone. `],
  ];
  for (const [what, shape, says] of FATE) {
    const g = await gap();
    const then = shape(g);
    assert.equal("folder" in (await g.read()).sessions[0]!, false, "sent only of a missing one");
    git(g.root, "worktree", "remove", g.worktree.path);
    if (typeof then === "function") then();
    const row = (await g.read()).sessions[0]!;
    assert.deepEqual([row.state, row.worktree, row.folder, offersRemove(row)], ["missing", null, g.worktree.path, true], what);
    // Where the page lists it: never under Landed when git says nothing was its own; a landed one, and one git can't speak for, stay.
    const at = () => sessionGroup({ needsYou: false, working: false, lastActive: Date.now(), stages: sessionBranches(row, undefined, () => undefined).map((b) => b.stage) }, Date.now());
    assert.equal(at(), what === "did nothing" || what === "took its target in" ? "idle" : "landed", what);
    assert.equal(removeSentence(row, row.worktree ?? row.folder!).map((p) => (typeof p === "string" ? p : p.code)).join(""), `The folder ${g.worktree.path}${says(g)}The session and its transcript stay.`, what);
  }
});

describe("the replacement Sova queues itself", () => {
  const held = (g: Gap) => pipelineInfo(org.id, g.project.id)!.held.length;
  test("coding sessions allowed: held once for the build that came to nothing, and not started", async () => {
    const g = await gap("L3");
    const before = held(g);
    await g.remove();
    assert.deepEqual([held(g), g.builds()], [before + 1, 1]);
    for (let i = 0; i < 3; i++) await g.read();
    assert.deepEqual([held(g), g.builds()], [before + 1, 1], "once, however often it is read");
  });
  test("not allowed: nothing is queued, and the gap waits for a build", async () => {
    const g = await gap("L2");
    await g.remove();
    await g.read();
    assert.deepEqual([held(g), g.builds(), g.phase()], [0, 1, "awaiting-build"]);
  });
});

/** The session files other chats' records are read from. */
const chats: string[] = [];
resetCleanup();
configureCleanup({ summary: async () => null as never, sessionFiles: async () => chats, readBranch });
const lines = (file: string, entries: Record<string, unknown>[]) =>
  writeFileSync(file, [{ type: "session", version: 3, id: "s", timestamp: new Date().toISOString(), cwd: "/" }, ...entries.map((e, i) => ({ type: "custom", id: `e${i}`, parentId: i ? `e${i - 1}` : null, timestamp: new Date().toISOString(), ...e }))].map((e) => JSON.stringify(e)).join("\n") + "\n");
const tracks = (path: string, branch: string, base: string, session = "s") => ({ customType: "worktrees", data: { version: 1, trees: [{ path, branch, base, baseBranch: "master", status: "active", session, how: "created", at: 1 }] } });
const worker = (cwd: string, sessionFile?: string) => ({ customType: "subagents-worker-manifest", data: { v: 1, kind: "worker-manifest", workerId: "ag_1", backend: "pi", at: 1, spec: { cwd }, ...(sessionFile ? { ref: { v: 1, backend: "pi", kind: "pi-session-file", locator: sessionFile } } : {}) } });
const wkOf = (g: Gap) => join(g.root, "..", "wk");
const wkTree = (g: Gap) => (git(g.root, "worktree", "add", "-q", "-b", "feat/wk", wkOf(g)), wkOf(g));
const sha = (cwd: string, at = "HEAD") => git(cwd, "rev-parse", at);

describe("what the session left elsewhere holds the gap", () => {
  const land = (g: Gap, what: string) => git(g.root, "merge", "-q", "--no-edit", what);
  /** What the session did, and what then lands it. Returns the refusal's words for what it left. */
  const LEFTOVERS: Record<string, (g: Gap) => [why: string, settle: () => unknown]> = {
    "on another branch it checked out": (g) => {
      git(g.worktree.path, "checkout", "-q", "-b", "feat/other");
      work(g);
      return [`${ON("feat/other")}Land them, or if they aren't needed, ${RECORD}`, () => land(g, "feat/other")];
    },
    "on another branch, then back on its own": (g) => {
      git(g.worktree.path, "checkout", "-q", "-b", "feat/other");
      work(g);
      git(g.worktree.path, "checkout", "-q", g.worktree.branch);
      return [`${ON("feat/other")}Land them, or if they aren't needed, ${RECORD}`, () => land(g, "feat/other")];
    },
    "on another branch another chat records": (g) => {
      git(g.worktree.path, "checkout", "-q", "-b", "feat/other");
      work(g);
      lines(join(tmp, `${g.id}-chat.jsonl`), [tracks(join(tmp, "elsewhere"), "feat/other", g.worktree.base)]);
      chats.push(join(tmp, `${g.id}-chat.jsonl`));
      return [`${ON("feat/other")}Land them, or if they aren't needed, ${RECORD}`, () => land(g, "feat/other")];
    },
    "on no branch": (g) => {
      git(g.worktree.path, "checkout", "-q", "--detach");
      work(g);
      const at = sha(g.worktree.path);
      return [`its session left commit ${at.slice(0, 7)}, on no branch, which hasn't landed. Land it, or if it isn't needed, ${RECORD}`, () => land(g, at)];
    },
    "on no branch, then back on its own": (g) => {
      git(g.worktree.path, "checkout", "-q", "--detach");
      work(g);
      const at = sha(g.worktree.path);
      git(g.worktree.path, "checkout", "-q", g.worktree.branch);
      return [`its session left commit ${at.slice(0, 7)}, on no branch, which hasn't landed. Land it, or if it isn't needed, ${RECORD}`, () => land(g, at)];
    },
    "on its own branch, then reset away": (g) => {
      work(g);
      const at = sha(g.worktree.path);
      git(g.worktree.path, "reset", "-q", "--hard", g.worktree.base);
      return [`its session left commit ${at.slice(0, 7)}, on no branch, which hasn't landed. Land it, or if it isn't needed, ${RECORD}`, () => land(g, at)];
    },
    "on a branch its own `worktree` tool made for a worker": (g) => {
      commit(wkTree(g), "worker.txt");
      lines(g.file, [tracks(wkOf(g), "feat/wk", g.worktree.base)]);
      return [`${ON("feat/wk")}Land them, or delete that branch if they aren't needed`, () => land(g, "feat/wk")];
    },
    "on the branch of the folder a worker ran in": (g) => {
      commit(wkTree(g), "worker.txt");
      lines(g.file, [worker(wkOf(g))]);
      return [`${ON("feat/wk")}Land them, or delete that branch if they aren't needed`, () => land(g, "feat/wk")];
    },
    "on a branch only the worker's own chat records": (g) => {
      commit(wkTree(g), "worker.txt");
      const own = join(tmp, `${g.id}-worker.jsonl`);
      lines(own, [tracks(wkOf(g), "feat/wk", g.worktree.base, "w")]);
      chats.push(own);
      lines(g.file, [worker(g.worktree.path, own)]);
      return [`${ON("feat/wk")}Land them, or delete that branch if they aren't needed`, () => land(g, "feat/wk")];
    },
    "on a worker's branch no chat records": (g) => {
      commit(wkTree(g), "worker.txt");
      return ["feat/wk has commits that haven't landed and no other chat records it, so they may be its session's. Land them, or delete that branch if they aren't needed", () => git(g.root, "worktree", "remove", "--force", wkOf(g)) + git(g.root, "branch", "-q", "-D", "feat/wk")];
    },
    "by a worker on no branch, its folder back on its branch since": (g) => {
      const wk = wkTree(g);
      git(wk, "checkout", "-q", "--detach");
      commit(wk, "worker.txt");
      const at = sha(wk);
      git(wk, "checkout", "-q", "feat/wk");
      lines(g.file, [worker(wk)]);
      return [`commit ${at.slice(0, 7)}, which a worker of its session made on no branch at ${wk}, hasn't landed. Land it, or remove that folder if it isn't needed`, () => land(g, at)];
    },
    "by a worker on no branch, its folder still there": (g) => {
      const wk = wkTree(g);
      git(wk, "checkout", "-q", "--detach");
      commit(wk, "worker.txt");
      const at = sha(wk);
      return [`commit ${at.slice(0, 7)}, on no branch at ${wk}, hasn't landed and no other chat records it, so it may be its session's. Land it, or remove that folder if it isn't needed`, () => git(g.root, "worktree", "remove", "--force", wk)];
    },
    "as uncommitted files in a worker's own folder": (g) => {
      const wk = wkTree(g);
      writeFileSync(join(wk, "worker.txt"), "not committed");
      lines(g.file, [worker(wk)]);
      return [`a worker of its session left uncommitted files at ${wk}. Commit and land them, or remove that folder if they aren't needed`, () => git(g.root, "worktree", "remove", "--force", wk)];
    },
    "in a stash": (g) => {
      writeFileSync(join(g.worktree.path, "first.txt"), "changed");
      git(g.worktree.path, "stash", "-q");
      return [`a stash made on ${g.worktree.branch} may hold its session's work. Commit what it holds, or drop it if it isn't needed`, () => git(g.root, "stash", "drop", "-q")];
    },
  };
  for (const [what, shape] of Object.entries(LEFTOVERS))
    test(`${what}: held, with no replacement queued, until it is settled as the refusal says`, async () => {
      const g = await gap("L3");
      const before = pipelineInfo(org.id, g.project.id)!.held.length;
      const [why, settle] = shape(g);
      await g.read();
      await g.remove();
      const held = () => pipelineInfo(org.id, g.project.id)!.held.length;
      assert.deepEqual([g.refusal(), held(), g.data().gitEmpty], [LEFT(why), before, false]);
      await g.read();
      assert.deepEqual([g.refusal(), held()], [LEFT(why), before], "and a page read, which finds its own branch empty, changes nothing");
      settle();
      await g.read();
      assert.deepEqual([g.refusal(), held()], [null, before + 1]);
      chats.length = 0;
    });

  test("what isn't its own holds nothing: another chat's branch, one from before it, one whose history expired", async () => {
    const g = await gap();
    const at = (when: string, ...a: string[]) => execFileSync(real, ["-c", "user.name=T", "-c", "user.email=t@example.invalid", ...a], { cwd: g.root, env: { ...process.env, GIT_COMMITTER_DATE: when }, stdio: "ignore" });
    for (const b of ["old", "older"]) {
      at("2026-01-02T00:00:00Z", "checkout", "-q", "-b", b);
      at("2026-01-02T00:00:00Z", "commit", "-q", "--allow-empty", "-m", b);
      at("2026-01-02T00:00:00Z", "checkout", "-q", "master");
    }
    writeFileSync(join(g.root, ".git", "logs", "refs", "heads", "older"), "");
    commit(wkTree(g), "theirs.txt");
    lines(join(tmp, `${g.id}-chat.jsonl`), [tracks(wkOf(g), "feat/wk", g.worktree.base)]);
    chats.push(join(tmp, `${g.id}-chat.jsonl`));
    await g.remove();
    assert.equal(g.refusal(), null);
    chats.length = 0;
  });

  test("a folder another chat records too stays the session's when its own records name it, or its worker's chat can't be asked", async () => {
    for (const how of ["its own record", "its worker's chat unknown", "its worker's chat gone"]) {
      const g = await gap("L3");
      const before = pipelineInfo(org.id, g.project.id)!.held.length;
      const wk = wkTree(g);
      git(wk, "checkout", "-q", "--detach"); // on no branch: only the folder says whose it is
      commit(wk, "worker.txt");
      const other = join(tmp, `${g.id}-chat.jsonl`);
      lines(other, [tracks(wk, "feat/wk", g.worktree.base)]);
      chats.push(other);
      lines(g.file, [how === "its own record" ? tracks(wk, "feat/wk", g.worktree.base) : worker(wk, how === "its worker's chat gone" ? join(tmp, "gone.jsonl") : undefined)]);
      await g.remove();
      assert.match(String(g.refusal()), /on no branch at .* hasn't landed\. Land it, or remove that folder/, how);
      assert.equal(pipelineInfo(org.id, g.project.id)!.held.length, before, how);
      chats.length = 0;
    }
  });

  test("a worker's commit on no branch in the main checkout holds; files there never do, and nobody is told to remove it", async () => {
    const g = await gap();
    lines(g.file, [worker(g.root)]);
    git(g.root, "checkout", "-q", "--detach");
    commit(g.root, "aside.txt");
    const at = sha(g.root);
    git(g.root, "checkout", "-q", "master");
    writeFileSync(join(g.root, "first.txt"), "edited");
    await g.remove();
    assert.equal(g.refusal(), LEFT(`commit ${at.slice(0, 7)}, which a worker of its session made on no branch at ${g.root}, hasn't landed. Land it, or if it isn't needed, ${RECORD}`));
    git(g.root, "checkout", "-q", "--", "first.txt");
    land(g, at);
    writeFileSync(join(g.root, "first.txt"), "edited");
    await g.read();
    assert.equal(g.refusal(), null);
  });

  test("a worker's folder is asked for uncommitted files once in 30 seconds by the page, every time by a start, and a failure holds", async () => {
    const g = await gap("L3");
    const before = pipelineInfo(org.id, g.project.id)!.held.length;
    const wk = wkTree(g);
    git(g.root, "config", "status.showUntrackedFiles", "no");
    lines(g.file, [worker(wk)]);
    kill("*status*", `[ "$(pwd -P)" != '${wk}' ] ||`);
    try {
      await g.remove();
      assert.deepEqual([g.refusal(), pipelineInfo(org.id, g.project.id)!.held.length], [UNREAD, before], "no answer holds it");
      const runs = join(tmp, "status.log");
      writeFileSync(runs, "");
      process.env.GIT_RUNS = runs;
      kill("nothing"); // answers again
      const asked = () => readFileSync(runs, "utf8").split("\n").filter((l) => / status .*--untracked-files=normal/.test(l)).length;
      const n = asked();
      for (let i = 0; i < 3; i++) (git(g.root, "branch", `s${i}`), await Promise.all([g.read(), g.read()]));
      assert.ok(asked() - n <= 1, `${asked() - n} by the page`);
      const m = asked();
      writeFileSync(join(wk, "late.txt"), "not committed"); // no ref says so
      assert.match(String(await askGapAgain(g.project.id, g.item)), /left uncommitted files/);
      await askGapAgain(g.project.id, g.item);
      assert.equal(asked() - m, 2, "a start each time");
    } finally {
      delete process.env.GIT_RUNS;
      kill("");
    }
    // Its folder deleted by hand: nothing is left in it, and git still says what was committed there.
    rmSync(wk, { recursive: true });
    assert.equal(await askGapAgain(g.project.id, g.item), null);
  });

  test("a worker that only ran in the main checkout or another chat's folder leaves what is there theirs", async () => {
    for (const where of ["the main checkout", "another chat's folder"]) {
      const g = await gap();
      const at = where === "the main checkout" ? g.root : wkTree(g);
      writeFileSync(join(at, "first.txt"), "edited");
      if (at === g.root) rmSync(join(g.root, ".git", "logs", "HEAD"));
      else {
        commit(at, "theirs.txt");
        writeFileSync(join(at, "more.txt"), "theirs");
        lines(join(tmp, `${g.id}-chat.jsonl`), [tracks(at, "feat/wk", g.worktree.base)]);
        chats.push(join(tmp, `${g.id}-chat.jsonl`));
      }
      const own = join(tmp, `${g.id}-worker.jsonl`); // its own chat, which records no worktree
      lines(own, []);
      lines(g.file, [worker(at, own)]);
      await g.remove();
      assert.equal(g.refusal(), null, where);
      chats.length = 0;
    }
  });

  test("a commit from before the build that its session only looked at holds nothing; a new one it checked out does", async () => {
    for (const old of [true, false]) {
      const g = await gap();
      const when = old ? "2026-01-02T00:00:00Z" : new Date().toISOString();
      const at = execFileSync(real, ["-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit-tree", "-p", "HEAD", "-m", "aside", "HEAD^{tree}"], { cwd: g.root, encoding: "utf8", env: { ...process.env, GIT_COMMITTER_DATE: when } }).trim();
      git(g.root, "tag", "aside", at);
      git(g.worktree.path, "checkout", "-q", "aside");
      git(g.worktree.path, "checkout", "-q", g.worktree.branch);
      await g.remove();
      assert.equal(g.refusal() === null, old, String(g.refusal()));
    }
  });

  test("a branch another build's session made by hand holds that build's gap, not this one's, its folder there or removed", async () => {
    for (const removed of [false, true]) {
      const g = await gap();
      const id = `${g.id}-other`;
      const { worktree: w } = await cutWorktree((await gitRootOf(g.root)) as Exclude<Awaited<ReturnType<typeof gitRootOf>>, { reason: string }>, g.root, "Other");
      writeFileSync(join(tmp, `${id}.jsonl`), "");
      seedBuildEffectsForTest(id, { path: join(tmp, `${id}.jsonl`), worktreePath: w.path, made: { branch: w.branch, base: w.base, target: w.target } });
      assert.ok((await g.host.act(`project/${g.project.id}`, "build/start", { sessionId: id, title: "Other", prompt: "" }, envelopeFor(org.id, g.project.id, { by: "operator", attended: true } as never), { settle: true })).taken);
      await buildSetupEnded(g.project.id, `build/${g.project.id}/${id}`);
      git(w.path, "checkout", "-q", "-b", "feat/by-hand");
      commit(w.path, "other.txt");
      if (removed) await removeCodingWorktree(g.project.id, id);
      await g.remove();
      assert.equal(g.refusal(), null);
      if (removed) assert.equal(g.host.data(`build/${g.project.id}/${id}`)?.gitEmpty, false, "its own is still held");
      // A commit no build's folder made is anyone's, a branch's tip or one below another build's.
      git(g.root, "worktree", "add", "-q", "-b", "feat/mixed", join(g.root, "..", "mixed"));
      commit(join(g.root, "..", "mixed"), "anyone.txt");
      git(g.root, "worktree", "remove", join(g.root, "..", "mixed"));
      if (!removed) {
        git(w.path, "checkout", "-q", "feat/mixed");
        commit(w.path, "on-top.txt");
        await g.read();
        assert.match(String(g.refusal()), /feat\/mixed has commits/);
      }
      git(g.root, "merge", "-q", "--no-edit", "feat/mixed");
      git(g.root, "branch", "loose", git(g.root, "commit-tree", "-p", "feat/by-hand", "-m", "loose", "feat/by-hand^{tree}"));
      await g.read();
      assert.match(String(g.refusal()), /loose has commits/);
    }
  });

  test("a release's own branch holds nothing; one whose name only begins like it does", async () => {
    for (const branch of [releaseBranchOf(newReleaseId()), "release/2.0", "release/rl_mine"]) {
      const g = await gap();
      const at = join(g.root, "..", "rel");
      git(g.root, "worktree", "add", "-q", "-b", branch, at);
      commit(at, "notes.txt");
      await g.remove();
      assert.equal(g.refusal() === null, isReleaseBranch(branch), `${branch}: ${g.refusal()}`);
      assert.equal(isReleaseBranch(branch), /rl_.{16}$/.test(branch), branch);
      if (!isReleaseBranch(branch)) continue;
      // A worker of the session's worked on it: held, and still nobody is told to delete it.
      lines(g.file, [worker(at)]);
      await g.read();
      assert.equal(g.refusal(), LEFT(`${ON(branch)}Land them, or if they aren't needed, ${RECORD}`));
    }
  });

  test("no whole record of the folder: held, until its merge is recorded", async () => {
    for (const lose of [
      (log: string) => rmSync(log),
      (log: string) => writeFileSync(log, ""),
      (log: string) => writeFileSync(log, readFileSync(log, "utf8").split("\n").slice(1).join("\n")),
    ]) {
      const g = await gap();
      others(g);
      lose(join(git(g.worktree.path, "rev-parse", "--absolute-git-dir"), "logs", "HEAD"));
      await g.remove();
      assert.equal(g.refusal(), NO_RECORD);
      await g.read();
      assert.equal(g.refusal(), NO_RECORD);
      await g.recordMerge();
      assert.equal(g.refusal(), null);
    }
  });

  test("its session's file unreadable: held. Deleted after the removal: what it said is kept", async () => {
    const h = await gap();
    writeFileSync(h.file, `{"type":"custom","customType":"subagents-worker-manifest","data":`);
    await h.remove();
    assert.equal(h.refusal(), LEFT("its session's file couldn't be read, so its workers' branches aren't known. Open the project page to read it again"));
    writeFileSync(h.file, "");
    await h.read();
    assert.equal(h.refusal(), null);
    // Never read whole, and gone by now: nothing is left to say it.
    rmSync(h.file);
    await h.read();
    assert.equal(h.refusal(), LEFT(`its session isn't on this computer, so its workers' branches aren't known. If nothing in them is needed, ${RECORD}`));
    const g = await gap();
    lines(g.file, [tracks(wkOf(g), "feat/wk", g.worktree.base)]);
    const wk = wkTree(g);
    await g.remove();
    assert.equal(g.refusal(), null);
    rmSync(g.file);
    commit(wk, "worker.txt");
    await g.read();
    assert.equal(g.refusal(), LEFT(`${ON("feat/wk")}Land them, or delete that branch if they aren't needed`));
  });

  test("its folder deleted by hand: what was committed in it is read from git's own copy of its history", async () => {
    for (const lost of [false, true]) {
      const g = await gap();
      if (lost) {
        git(g.worktree.path, "checkout", "-q", "--detach");
        work(g);
      }
      rmSync(g.worktree.path, { recursive: true });
      await g.read();
      assert.equal(g.refusal(), MISSING);
      await g.remove();
      assert.equal(g.refusal() === null, !lost, String(g.refusal()));
    }
  });

  test("its folder taken with its history, as the cleanup takes it: the first refusal says both steps, and they work", async () => {
    const g = await gap();
    git(g.root, "worktree", "remove", g.worktree.path);
    await g.read();
    const both = says(`its worktree folder is missing, and so is the record of what was committed in it. Remove its worktree on the project page, then, if nothing in it is needed, ${RECORD}`);
    assert.equal(g.refusal(), both);
    await g.remove();
    assert.equal(g.refusal(), NO_RECORD);
    await g.recordMerge();
    assert.equal(g.refusal(), null);
  });

  test("its folder made again since: the history of the first is gone, so it is held", async () => {
    const g = await gap();
    git(g.root, "worktree", "remove", g.worktree.path);
    // As if some time after it was cut.
    const log = join(g.root, ".git", "logs", "refs", "heads", g.worktree.branch);
    writeFileSync(log, readFileSync(log, "utf8").replace(/ (\d{10}) /, (_, t) => ` ${Number(t) - 3600} `));
    git(g.root, "worktree", "add", "-q", g.worktree.path, g.worktree.branch);
    await g.remove();
    assert.equal(g.refusal(), NO_RECORD);
  });

  test("its target renamed: the refusal says to bring it back, before its removal and after", async () => {
    const g = await gap();
    git(g.root, "branch", "-m", "master", "main");
    await g.read();
    assert.equal(g.refusal(), says("master is gone, so it can't be merged. Once it is back, merge it, or remove its worktree if it has no commits"));
    await g.remove();
    const why = LEFT("master, the branch it was to land on, is gone. Once it is back, open the project page to read it again");
    assert.equal(g.refusal(), why);
    await g.read();
    assert.equal(g.refusal(), why);
    git(g.root, "branch", "-m", "main", "master");
    await g.read();
    assert.equal(g.refusal(), null);
  });

  test("any one question about what it left killed: held, and the next good read says", async () => {
    for (const one of ["*'worktree list --porcelain'*", "*committerdate*", "*'refs/heads'", "*'rev-parse --verify --quiet'*"]) {
      const g = await gap("L3");
      if (one === "*'refs/heads'") (others(g), wkTree(g), lines(g.file, [worker(wkOf(g))]));
      const before = pipelineInfo(org.id, g.project.id)!.held.length;
      try {
        kill("*committerdate*"); // no answer at the removal, nor to a page that asks one question in vain
        await g.remove();
        // A ref moves, so the next read looks at the repository again, and hears this one killed the first time it asks.
        git(g.root, "branch", "nudge");
        kill(one);
        await g.read();
      } finally {
        kill("");
      }
      assert.deepEqual([g.refusal() !== null, g.data().gitEmpty, pipelineInfo(org.id, g.project.id)!.held.length], [true, false, before], one);
      await g.read();
      assert.equal(g.refusal(), null, one);
    }
  });
});

describe("a commit made after the removal, with no page read since", () => {
  const late = (g: Gap) => {
    git(g.root, "checkout", "-q", g.worktree.branch);
    commit(g.root, "late.txt");
    git(g.root, "checkout", "-q", "master");
  };
  test("asked before a start, the gap refuses it", async () => {
    const g = await gap();
    await g.remove();
    late(g);
    assert.equal(g.refusal(), null, "the old answer");
    assert.notEqual(await askGapAgain(g.project.id, g.item), null);
    assert.equal(g.refusal(), MERGE_OR_REMOVE);
  });
  test("a start that comes by no server path is asked at its worktree: nothing starts", async () => {
    const g = await gap();
    await g.remove();
    late(g);
    await g.start();
    await buildSetupEnded(g.project.id, `build/${g.project.id}/${g.id}-next`);
    assert.match(String(g.host.data(`build/${g.project.id}/${g.id}-next`)!.notStarted), /an earlier build of its gap may have left work/);
    assert.equal(g.refusal(), MERGE_OR_REMOVE);
  });
  test("a replacement already queued starts nothing when its hold ends, and no other is queued", async () => {
    const g = await gap("L3");
    const rows = () => pipelineInfo(org.id, g.project.id)!.held.length;
    const before = rows();
    await g.remove();
    assert.equal(rows(), before + 1);
    late(g);
    const seen = new Set(g.host.sessions("build").map((s) => s.id));
    try {
      setOrgClockForTest(() => Date.now() + 11 * 60_000);
      await g.host.fireDue();
      const next = () => g.host.sessions("build").filter((s) => !seen.has(s.id) && s.data.projectId === g.project.id); // other tests' holds end too
      for (let i = 0; i < 200 && !next().some((s) => s.configuration.includes("not-started")); i++) await new Promise((r) => setTimeout(r, 25));
      assert.deepEqual(next().map((s) => /may have left work/.test(String(s.data.notStarted))), [true]);
      assert.equal(g.refusal(), MERGE_OR_REMOVE);
      await g.read();
      assert.equal(rows(), 0);
    } finally {
      setOrgClockForTest(null);
    }
  });
  test("git gives no answer before a start: nothing starts, whether the build came to nothing or landed", async () => {
    for (const landed of [false, true]) {
      const g = await gap();
      if (landed) (work(g), git(g.root, "merge", "-q", g.worktree.branch));
      await g.remove();
      assert.equal(g.refusal(), null);
      if (landed) git(g.root, "branch", g.worktree.branch); // its branch kept
      kill(READS);
      try {
        assert.notEqual(await askGapAgain(g.project.id, g.item), null);
        await g.start();
        await buildSetupEnded(g.project.id, `build/${g.project.id}/${g.id}-next`);
        assert.match(String(g.host.data(`build/${g.project.id}/${g.id}-next`)?.notStarted ?? g.refusal()), /may have left work|Git couldn't be read/);
      } finally {
        kill("");
      }
      assert.equal(await askGapAgain(g.project.id, g.item), null, "read well again: free");
    }
  });
  test("git fails to look up a deleted branch before a start: it may be there again, with work", async () => {
    const g = await gap();
    others(g);
    await g.remove();
    assert.deepEqual([g.refusal(), git(g.root, "branch", "--list", g.worktree.branch)], [null, ""]);
    git(g.root, "branch", g.worktree.branch);
    late(g);
    kill(`*"rev-parse --verify --quiet refs/heads/${g.worktree.branch}^"*`, "", "exit 128");
    try {
      assert.notEqual(await askGapAgain(g.project.id, g.item), null);
      assert.equal(g.refusal(), UNREAD);
      await g.start();
      assert.equal(g.builds(), 1, "nothing starts");
    } finally {
      kill("");
    }
    // The page's failed reading stands a while; a start asks past it.
    assert.notEqual(await askGapAgain(g.project.id, g.item), null);
    assert.equal(g.refusal(), MERGE_OR_REMOVE);
  });
  test("a landed build whose kept branch: asked the same way", async () => {
    const g = await gap();
    work(g);
    git(g.root, "merge", "-q", g.worktree.branch);
    await g.remove();
    assert.equal(g.refusal(), null);
    git(g.root, "branch", g.worktree.branch);
    late(g);
    assert.notEqual(await askGapAgain(g.project.id, g.item), null);
    assert.notEqual(g.refusal(), null);
  });
});

test("git fails to name the branch's history while it is removed: a build that only took its target in isn't landed for it", async () => {
  const g = await gap("L3");
  others(g);
  git(g.worktree.path, "checkout", "-q", "-b", "feat/other");
  work(g);
  git(g.worktree.path, "checkout", "-q", g.worktree.branch);
  const before = pipelineInfo(org.id, g.project.id)!.held.length;
  kill("*--git-path*logs/refs/heads*", "", "exit 128");
  try {
    await g.remove();
  } finally {
    kill("");
  }
  await g.read();
  assert.notEqual(g.data().branchState, "merged");
  assert.equal(g.refusal(), LEFT(`${ON("feat/other")}Land them, or if they aren't needed, ${RECORD}`));
  assert.equal(pipelineInfo(org.id, g.project.id)!.held.length, before);
});

test("a deletion git couldn't check: the branch is still there, so nothing says it landed or held nothing", async () => {
  const g = await gap("L3");
  others(g);
  const before = pipelineInfo(org.id, g.project.id)!.held.length;
  // The tip as retireBranch reads it, once the folder is gone.
  kill(`*"rev-parse --verify -q refs/heads/${g.worktree.branch}"*`, `[ -e '${g.worktree.path}' ] ||`);
  try {
    await g.remove();
  } finally {
    kill("");
  }
  assert.notEqual(git(g.root, "branch", "--list", g.worktree.branch), "");
  assert.deepEqual([g.data().branchDeleted, g.data().branchState], [false, "no-commits"]);
  // Freed by the read after it, which found the branch there and empty: no claim of a deletion.
  assert.deepEqual([g.refusal(), pipelineInfo(org.id, g.project.id)!.held.length], [null, before + 1]);
});

test("a page read asks git the same few questions for many removed builds as for one, and none while nothing moved", async () => {
  const runs = join(tmp, "runs.log");
  const ran = async (read: () => Promise<unknown>): Promise<string[]> => {
    writeFileSync(runs, "");
    process.env.GIT_RUNS = runs;
    try {
      await read();
    } finally {
      delete process.env.GIT_RUNS;
    }
    // Every question of a page read goes through the worktrees runner. Half a second after an earlier read, the project's
    // Setup proposal is read again too (projects/runtime.ts setupSoon), whenever that falls: it asks for the landing target
    // in the very words the look does, through another runner. Those alone are left out.
    return readFileSync(runs, "utf8").split("\n").filter((l) => l && !/^ (symbolic-ref|show|rev-parse) /.test(l));
  };
  const g = await gap();
  const all = [g];
  // Any branch of the repository, not the target: each kept branch is read against that one again, as ever.
  let k = 0;
  const moved = () => git(g.root, "branch", `else-${++k}`);
  await g.remove();
  await g.read();
  moved();
  const one = await ran(g.read);
  assert.ok(one.length > 0 && one.length <= 4, one.join("\n"));
  for (let i = 0; i < 11; i++) all.push(await gap("L0", g));
  for (const x of all.slice(1, 6)) (others(x), rmSync(join(g.root, "others.txt")), commit(g.root, "cleared.txt")); // some took the target in: their branches go
  for (const x of all.slice(1)) await x.remove();
  await g.read();
  assert.deepEqual(all.map((x) => x.refusal()), all.map(() => null));
  moved();
  const many = await ran(g.read);
  assert.equal(many.length, one.length, many.join("\n"));
  assert.deepEqual(await ran(g.read), []);
  moved();
  const together = await ran(() => Promise.all([g.read(), g.read(), g.read()]));
  assert.equal(together.length, one.length, together.join("\n"));
  assert.deepEqual(all.map((x) => x.refusal()), all.map(() => null), "and the answers stand");
  // One look for all, but each its own answer: a commit on one's kept branch holds that gap alone.
  const kept = all.at(-1)!;
  git(g.root, "checkout", "-q", kept.worktree.branch);
  commit(g.root, "late.txt");
  git(g.root, "checkout", "-q", "master");
  await g.read();
  assert.deepEqual(all.map((x) => x.refusal() !== null), all.map((x) => x === kept));
});
