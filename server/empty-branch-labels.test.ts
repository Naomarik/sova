// A branch with no commit of its own reads "No commits yet" wherever a branch's state is said, however far it moved by
// taking its target in; one that held commits, its workers' included, reads unmerged before it lands and merged after.
// The project page's reading (project-worktrees.ts) and the chat's (readiness, the branch rows, git's "already merged")
// rest on one proof, pi-config/extensions/worktrees/followed.ts: every case asks them all, of real git, and holds them
// to one answer.
import "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { probeMerge, runGit } from "../pi-config/extensions/worktrees/git.ts";
import type { TrackedWorktree } from "../pi-config/extensions/worktrees/state.ts";
import type { SessionSummary } from "../shared/protocol";
import { rowKeyOf, type RowKeyInput } from "../src/lib/merge-queue";
import { recordedBranchState } from "../src/lib/project-sessions";
import { computeBranches, computeReadiness, configureReadiness } from "./merge-readiness";
import { readWorktree, readWorktreeRefs, refReadingStats, removeWorktree, type WorktreeRecord } from "./project-worktrees";
import { goneTreeState, resetRemovedWorktrees } from "./removed-worktrees";
import { scratchRoot } from "./test-scratch";
import { classifyRepo } from "./worktree-cleanup";
import { describeWorktrees } from "./worktrees-state";

const tmp = scratchRoot("sova-empty-branch-");
after(() => rmSync(tmp, { recursive: true, force: true }));
configureReadiness({ served: async () => true });

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const SESSION = "0199aaaa-bbbb-7ccc-8ddd-000000000001";

interface World {
  root: string;
  wt: string;
  record: WorktreeRecord;
  tracked: TrackedWorktree;
  commit(dir: string, name: string): void;
  /** Someone else's commit reaches the target. */
  targetMoves(): void;
}
let n = 0;
function world(target = "master"): World {
  const root = join(tmp, `r${n++}`, "app");
  mkdirSync(root, { recursive: true });
  git(root, "init", "-q", "-b", target);
  appendFileSync(join(root, ".git/config"), "[user]\n\temail = t@example.invalid\n\tname = T\n[commit]\n\tgpgsign = false\n");
  const commit = (dir: string, name: string) => {
    writeFileSync(join(dir, `${name}.txt`), `${name}\n`);
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", name);
  };
  commit(root, "first");
  const wt = join(root, "..", ".worktrees", "app-mine");
  git(root, "worktree", "add", "-q", "-b", "feat/mine", wt);
  const base = git(root, "rev-parse", "HEAD");
  let m = 0;
  return {
    root,
    wt,
    record: { path: wt, branch: "feat/mine", base, target },
    tracked: { path: wt, branch: "feat/mine", base, baseBranch: target, session: SESSION, status: "active", how: "created", at: 1 },
    commit,
    targetMoves: () => commit(root, `other${m++}`),
  };
}

type Word = "empty" | "open" | "merged";
const ofKey = (k: string): Word => (k === "no-commits" ? "empty" : k === "merged" || k === "landed" ? "merged" : "open");

/** What each place says of the branch now. */
async function said(w: World): Promise<Record<string, Word>> {
  const facts = { trees: [w.tracked], merges: [] };
  const s = { id: SESSION, path: join(tmp, "s.jsonl"), cwd: w.wt, lastActiveAt: new Date(0).toISOString() } as unknown as SessionSummary;
  const page = await readWorktree(w.record, w.root);
  const refs = await readWorktreeRefs(w.record, w.root);
  const reading = (await computeReadiness(s, facts as unknown as Parameters<typeof computeReadiness>[1], () => false, true))!.trees[0]!;
  const row = (await computeBranches(s, facts))![0]!.row;
  const pane = (await describeWorktrees({ version: 1, trees: [w.tracked] }, SESSION, [], Date.now() + 60_000 * ++n))![0]!;
  const probe = (await probeMerge(runGit, w.tracked))!;
  assert.equal(refs.merged, page.merged, "the session list's Builds read the page's answer");
  const tab = recordedBranchState({ branch: "feat/mine", state: page.state, merged: page.merged, target: w.record.target, dirty: page.dirty, ahead: page.ahead }, null);
  return {
    page: page.merged ? "merged" : page.ahead ? "open" : "empty",
    tab: tab.word === "No commits yet" ? "empty" : tab.stage === "done" ? "merged" : "open",
    readiness: reading.noCommits ? "empty" : reading.merged ? "merged" : "open",
    row: ofKey(rowKeyOf({ ...row, readiness: reading } as RowKeyInput)),
    // A fork's inherited tree has no readiness of the chat's own: the row alone says it, and work left has no word there.
    inherited: ofKey(rowKeyOf(row as RowKeyInput)),
    pane: ofKey(rowKeyOf({ ...pane, readiness: reading } as RowKeyInput)),
    // What the worktree tool records as a merge, and the pane's "already merged".
    probe: probe.merged ? "merged" : reading.noCommits ? "empty" : "open",
  };
}
async function reads(w: World, want: Word, why: string): Promise<void> {
  const got = await said(w);
  assert.deepEqual(got, Object.fromEntries(Object.keys(got).map((k) => [k, want])), why);
}

const reflog = (w: World) => join(w.root, ".git/logs/refs/heads/feat/mine");
/** master tracks a branch of another name, on a remote that isn't origin. */
const UPSTREAM = '[remote "up"]\n\turl = x\n\tfetch = +refs/heads/*:refs/remotes/up/*\n[branch "master"]\n\tremote = up\n\tmerge = refs/heads/trunk\n';
const syncs: Record<string, (w: World) => void> = {
  "git merge master": (w) => git(w.wt, "merge", "-q", "master"),
  "git merge -m, as a tool writes it": (w) => git(w.wt, "merge", "-q", "-m", "sync", "master"),
  "git pull . master": (w) => git(w.wt, "pull", "-q", "--ff-only", ".", "master"),
  "git reset --hard master": (w) => git(w.wt, "reset", "-q", "--hard", "master"),
  "git reset --hard, then git merge refs/heads/master": (w) => void (git(w.wt, "reset", "-q", "--hard"), git(w.wt, "merge", "-q", "refs/heads/master")),
  "origin/master": (w) => void (git(w.root, "update-ref", "refs/remotes/origin/master", "master"), git(w.wt, "merge", "-q", "origin/master")),
  "the target's upstream, of another name": (w) => {
    appendFileSync(join(w.root, ".git/config"), UPSTREAM);
    git(w.root, "update-ref", "refs/remotes/up/trunk", "master");
    git(w.wt, "merge", "-q", "up/trunk");
  },
};

/** A branch's work, whoever committed it. */
const works: Record<string, (w: World) => void> = {
  "its own commits": (w) => w.commit(w.wt, "mine"),
  "its workers' commits, fast-forwarded in": (w) => {
    const worker = join(w.wt, "..", "worker");
    git(w.wt, "worktree", "add", "-q", "-b", "feat/worker", worker);
    w.commit(worker, "w1");
    w.commit(worker, "w2");
    git(w.wt, "merge", "-q", "feat/worker");
  },
  "its workers' commits, by the worktree tool's merge (named by commit)": (w) => {
    const worker = join(w.wt, "..", "worker");
    git(w.wt, "worktree", "add", "-q", "-b", "feat/worker", worker);
    w.commit(worker, "w1");
    git(w.wt, "merge", "-q", "--no-edit", "-m", "Merge branch 'feat/worker'", git(worker, "rev-parse", "HEAD"));
  },
  "commits made after it had taken the target in": (w) => void (w.targetMoves(), git(w.wt, "merge", "-q", "master"), w.commit(w.wt, "mine")),
};

/** What can become of a reflog. `proof`: it still proves a branch empty. */
const reflogs: { name: string; proof: boolean; do: (w: World) => void }[] = [
  { name: "whole", proof: true, do: () => {} },
  { name: "missing", proof: false, do: (w) => rmSync(reflog(w)) },
  { name: "expired", proof: false, do: (w) => git(w.root, "reflog", "expire", "--expire=all", "refs/heads/feat/mine") },
  // The lines between the cut and the last sync are gone: what they were can't be told.
  { name: "gapped", proof: false, do: (w) => (writeFileSync(reflog(w), readFileSync(reflog(w), "utf8").split("\n").filter((_, i, all) => i === 0 || i >= all.length - 2).join("\n"))) },
];

async function withReflog(w: World, log: (typeof reflogs)[number], read: () => Promise<void>): Promise<void> {
  const was = readFileSync(reflog(w), "utf8");
  log.do(w);
  await read();
  writeFileSync(reflog(w), was);
}

describe("a branch with no commit of its own", () => {
  test("untouched, or moved only by taking its target in, whichever way it named it: no commits yet", async () => {
    const still = world();
    await reads(still, "empty", "untouched");
    still.targetMoves();
    await reads(still, "empty", "untouched, the target moved on");
    for (const [how, sync] of Object.entries(syncs)) {
      const w = world();
      w.targetMoves();
      sync(w);
      assert.equal(git(w.wt, "rev-parse", "HEAD"), git(w.root, "rev-parse", "master"), "it sits on the target");
      w.targetMoves();
      await reads(w, "empty", how);
    }
  });

  test("a worker's branch that landed by itself, then taken in with the target: no commits yet", async () => {
    const w = world();
    git(w.root, "worktree", "add", "-q", "-b", "feat/worker", join(w.wt, "..", "worker"));
    w.commit(join(w.wt, "..", "worker"), "w1");
    git(w.root, "merge", "-q", "feat/worker");
    git(w.wt, "merge", "-q", "master");
    await reads(w, "empty", "the worker's work landed as the worker's");
  });

  test("a target of any name, special characters included, and never one that only looks like it", async () => {
    const w = world("release/1.x+a");
    w.targetMoves();
    git(w.wt, "merge", "-q", "release/1.x+a");
    const page = await readWorktree(w.record, w.root);
    assert.deepEqual([page.merged, page.ahead, page.unmerged], [false, 0, 0]);
    const other = world("release/1.x");
    git(other.root, "branch", "release/1yx");
    git(other.root, "checkout", "-q", "release/1yx");
    other.commit(other.root, "theirs");
    git(other.wt, "merge", "-q", "release/1yx");
    git(other.root, "checkout", "-q", "release/1.x");
    git(other.root, "merge", "-q", "release/1yx");
    assert.equal((await readWorktree(other.record, other.root)).merged, true);
  });
});

test("commits a branch held, its workers' included, are never hidden: unmerged before it lands, merged after, whatever its reflog says", async () => {
  for (const [whose, work] of Object.entries(works)) {
    const w = world();
    work(w);
    // One read with its reflog and one without: before it lands git's count answers, not the reflog.
    await reads(w, "open", `${whose}, not landed`);
    await withReflog(w, reflogs[1]!, () => reads(w, "open", `${whose}, not landed, reflog missing`));
    assert.equal((await readWorktree(w.record, w.root)).unmerged, Number(git(w.root, "rev-list", "--count", "master..feat/mine")), "every commit the target lacks is counted");
    git(w.root, "merge", "-q", "--no-edit", "feat/mine");
    await reads(w, "merged", `${whose}, landed`);
    w.targetMoves();
    git(w.wt, "merge", "-q", "master");
    for (const log of reflogs) await withReflog(w, log, () => reads(w, "merged", `${whose}, landed and synced since, reflog ${log.name}`));
  }
});

test("with no whole reflog to prove it empty, a branch inside its target reads as git's ancestry says, in every place at once", async () => {
  const w = world();
  for (let i = 0; i < 3; i++) {
    w.targetMoves();
    git(w.wt, "merge", "-q", "master");
  }
  // No ref moves when a reflog expires, so each reading here is one a kept answer must not stand for.
  for (const log of reflogs) await withReflog(w, log, () => reads(w, log.proof ? "empty" : "merged", log.name));
  await reads(w, "empty", "whole again");
});

test("a kept page reading follows what its answer rests on: the target's upstream named later is read at once, and nothing moving asks git nothing", async () => {
  const w = world();
  w.targetMoves();
  git(w.root, "update-ref", "refs/remotes/up/trunk", "master");
  git(w.wt, "merge", "-q", "up/trunk");
  assert.equal((await readWorktreeRefs(w.record, w.root)).merged, true, "a branch nobody said the target follows");
  const runs = refReadingStats.git;
  await readWorktreeRefs(w.record, w.root);
  assert.equal(refReadingStats.git, runs);
  appendFileSync(join(w.root, ".git/config"), UPSTREAM);
  assert.equal((await readWorktreeRefs(w.record, w.root)).merged, false);
});

test("a branch in its target that nobody can tell from an empty one keeps its word: moves by commit id and rebases read merged", async () => {
  for (const args of [["merge", "-q"], ["rebase", "-q"]]) {
    const w = world();
    w.targetMoves();
    git(w.wt, ...args, args[0] === "merge" ? git(w.root, "rev-parse", "master") : "master");
    await reads(w, "merged", args[0]!);
  }
});

describe("its folder gone", () => {
  const goneOf = (w: World) => (resetRemovedWorktrees(), goneTreeState(w.tracked, [w.root]));

  test("the branch kept: an empty one was removed with no commits, one with work landed", async () => {
    const empty = world();
    empty.targetMoves();
    git(empty.wt, "merge", "-q", "master");
    const worked = world();
    works["its workers' commits, fast-forwarded in"]!(worked);
    git(worked.root, "merge", "-q", "feat/mine");
    for (const [w, want] of [[empty, "empty"], [worked, "merged"]] as const) {
      git(w.root, "worktree", "remove", w.wt);
      assert.equal(await goneOf(w), want);
      const page = await readWorktree(w.record, w.root);
      assert.deepEqual([page.state, page.merged, page.branch], ["missing", want === "merged", true]);
    }
  });

  test("the word changes no removal: Remove Worktree still takes an empty branch in its target, and cleanup may take its folder as soon as before", async () => {
    const w = world();
    w.targetMoves();
    git(w.wt, "merge", "-q", "master");
    const tree = (await classifyRepo(w.root, { git: (args, o) => runGit([...args], o.cwd) }))!.trees.find((t) => t.branch === "feat/mine")!;
    assert.deepEqual([tree.class, tree.merged, tree.followed], ["merged", "ancestor", true], "class decides when it goes; followed is only what is said of it");
    assert.deepEqual(await removeWorktree(w.record, w.root), { branchDeleted: true });
    assert.equal(existsSync(w.wt), false);
    // Work the target lacks stays.
    const open = world();
    works["its workers' commits, fast-forwarded in"]!(open);
    assert.deepEqual(await removeWorktree(open.record, open.root), { branchDeleted: false });
    assert.equal(git(open.root, "rev-list", "--count", "master..feat/mine"), "2");
  });
});
