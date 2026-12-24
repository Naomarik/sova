// A gap's next build (§app.project-overseer/gaps): a build that came to nothing holds its gap no longer once Remove
// Worktree took its worktree, and no failed read ever frees a gap. The real engine and its vendored charts, the real
// Remove Worktree route and real git, which a program of its name kills where a case says so.
import "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { Hono } from "hono";
import { buildSetupEnded, seedBuildEffectsForTest } from "./build-loadout";
import { scratchRoot } from "./test-scratch";
import * as orgs from "./orgs";
import { envelopeFor, hostOf } from "./org-engine";
import { mergeCodingWorktree, patchProjectOverseer, projectWorktrees } from "./project-overseer";
import { registerProjectOverseerRoutes } from "./project-overseer-routes";
import { pipelineInfo } from "./project-pipeline";
import { cutWorktree, gitRootOf } from "./project-worktrees";
import { settled } from "./workspace-git";

const tmp = scratchRoot("sova-gap-next-");
const real = process.env.PATH!.split(":").map((d) => join(d, "git")).find((f) => existsSync(f))!;
const bin = join(tmp, "bin");
mkdirSync(bin);
const kill = (what: string) => writeFileSync(join(bin, "git"), `#!/bin/sh\n${what ? `case "$*" in ${what}) kill -9 $$;; esac\n` : ""}exec '${real}' "$@"\n`, { mode: 0o755 });
kill("");
const PATH = process.env.PATH;
process.env.PATH = `${bin}:${PATH}`;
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
/** A gap with one promoted decision and one build of it, its worktree cut and its turn over. */
async function gap(level = "L0") {
  const id = `s${++n}`;
  const root = join(tmp, id, "repo");
  mkdirSync(root, { recursive: true });
  git(root, "init", "-q", "-b", "master");
  commit(root, "first.txt");
  const project = await orgs.addProject(org.id, { name: `P${n}`, root });
  await patchProjectOverseer(project.id, { autonomy: level });
  const host = hostOf(org.id);
  const { worktree } = await cutWorktree(await gitRootOf(root) as Exclude<Awaited<ReturnType<typeof gitRootOf>>, { reason: string }>, root, "Build it");
  const by = (who: string, attended: boolean) => envelopeFor(org.id, project.id, { by: who, attended } as never);
  await host.act(orgs.placementSid(org.id, project.id), "gap/file", { gapId: `g_${id}`, ideaId: "§gap/x" }, by("overseer", true), { settle: true });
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
    start: () => {
      seedBuildEffectsForTest(`${id}-next`, { made: { branch: "sova/next", base: worktree.base, target: "master" } });
      return start(`${id}-next`);
    },
  };
}
type Gap = Awaited<ReturnType<typeof gap>>;
const says = (why: string) => `§gap/x already has an open build ("Build it"): ${why}; a decision promoted since is built after.`;
const MERGE_OR_REMOVE = says("merge it first, or remove its worktree if it has no commits");
const UNSAID = says("its worktree was removed, but Git hasn't said whether its branch held commits. Open the project page to read it again, or record its merge if its branch is gone");
const MISSING = says("its worktree folder is missing. Put the folder back (a message to its session does, if Sova cleaned it up), then remove its worktree");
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
    ["never read, unlanded work on it", (g) => work(g), UNSAID],
    ["read empty, then given work", async (g) => (await g.read(), work(g)), UNSAID],
    ["it did nothing", () => {}, UNSAID],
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

  test("a removal recorded before git's word was kept says nothing of it: the next good read of its branch does", async () => {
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
    assert.deepEqual([g.data().tree, g.data().branchState, g.refusal()], ["removed", "no-commits", UNSAID]);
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
