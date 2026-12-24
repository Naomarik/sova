import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createWorktree, forkPoint, type Git, GitError, GitNoAnswer, inspectWorktree, landedStats, mergedReviewBase, mergeStats, mergeWorktree, probeMerge, REVIEW_LIMITS, reviewBase, runGit } from "./git.ts";
import { NO_ANSWER } from "./own-drafts.ts";

const sh = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } }).trim();

/** A throwaway repo `<root>/repo` on master with one commit; git identity set locally. */
function repo(): { root: string; main: string; done: () => void } {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "worktrees-git-")));
	const main = join(root, "repo");
	mkdirSync(main);
	sh(main, "init", "-q", "-b", "master");
	sh(main, "config", "user.email", "t@example.invalid");
	sh(main, "config", "user.name", "t");
	sh(main, "config", "commit.gpgsign", "false");
	writeFileSync(join(main, "a.txt"), "one\n");
	sh(main, "add", "a.txt");
	sh(main, "commit", "-q", "-m", "one");
	return { root, main, done: () => rmSync(root, { recursive: true, force: true }) };
}

function commit(dir: string, file: string, body: string, msg: string): void {
	writeFileSync(join(dir, file), body);
	sh(dir, "add", file);
	sh(dir, "commit", "-q", "-m", msg);
}

test("create puts feat/<name> under <parent>/.worktrees/<repo>-<name> and inspect reads it back", async () => {
	const r = repo();
	try {
		const f = await createWorktree(runGit, { repoCwd: r.main, name: "x" });
		assert.equal(f.path, join(r.root, ".worktrees", "repo-x"));
		assert.equal(f.branch, "feat/x");
		assert.equal(f.baseBranch, "master");
		assert.equal(f.base, sh(r.main, "rev-parse", "HEAD"));
		assert.deepEqual(await inspectWorktree(runGit, f.path), { path: f.path, branch: "feat/x", head: f.base, commonDir: realpathSync(join(r.main, ".git")) });
		// Refusals change nothing.
		await assert.rejects(createWorktree(runGit, { repoCwd: r.main, name: "x" }), GitError);
		await assert.rejects(createWorktree(runGit, { repoCwd: r.main, name: "--force" }), /Worktree name/);
		await assert.rejects(createWorktree(runGit, { repoCwd: r.main, name: "y", base: "--orphan" }), /Not a valid base/);
		mkdirSync(join(f.path, "sub"));
		await assert.rejects(inspectWorktree(runGit, join(f.path, "sub")), /inside the worktree/);
	} finally {
		r.done();
	}
});

test("merge: fast-forward where the target is checked out, stats counted", async () => {
	const r = repo();
	try {
		const f = await createWorktree(runGit, { repoCwd: r.main, name: "ff" });
		commit(f.path, "b.txt", "1\n2\n3\n", "b");
		commit(f.path, "a.txt", "uno\n", "a");
		const before = await probeMerge(runGit, f);
		assert.equal(before?.merged, false);
		const m = await mergeWorktree(runGit, { tree: f, target: "master" });
		assert.equal(m.fastForward, true);
		assert.equal(m.commits, 2);
		assert.equal(m.added, 4);
		assert.equal(m.removed, 1);
		assert.equal(m.sha, sh(r.main, "rev-parse", "master"));
		assert.equal(m.sha, sh(f.path, "rev-parse", "HEAD"));
		// The checked-out master's files moved with it.
		assert.ok(existsSync(join(r.main, "b.txt")));
		assert.equal((await probeMerge(runGit, f))?.merged, true);
		await assert.rejects(mergeWorktree(runGit, { tree: f, target: "master" }), /already merged/);
	} finally {
		r.done();
	}
});

test("merge: a merge commit when master moved on; a dirty checkout or a conflict refuses and changes nothing", async () => {
	const r = repo();
	try {
		const f = await createWorktree(runGit, { repoCwd: r.main, name: "mc" });
		commit(f.path, "b.txt", "b\n", "b");
		commit(r.main, "c.txt", "c\n", "c");
		writeFileSync(join(r.main, "a.txt"), "dirty\n");
		const master = sh(r.main, "rev-parse", "master");
		await assert.rejects(mergeWorktree(runGit, { tree: f, target: "master" }), /uncommitted changes/);
		assert.equal(sh(r.main, "rev-parse", "master"), master);
		sh(r.main, "checkout", "--", "a.txt");
		const m = await mergeWorktree(runGit, { tree: f, target: "master" });
		assert.equal(m.fastForward, false);
		assert.equal(m.commits, 1);
		assert.equal(sh(r.main, "rev-list", "--parents", "-n1", "master").split(" ").length, 3);

		const g = await createWorktree(runGit, { repoCwd: r.main, name: "conflict" });
		commit(g.path, "a.txt", "theirs\n", "theirs");
		commit(r.main, "a.txt", "ours\n", "ours");
		const head = sh(r.main, "rev-parse", "master");
		await assert.rejects(mergeWorktree(runGit, { tree: g, target: "master" }), /failed and was aborted/);
		assert.equal(sh(r.main, "rev-parse", "master"), head);
		assert.equal(sh(r.main, "status", "--porcelain", "--untracked-files=no"), "");
	} finally {
		r.done();
	}
});

test("merge into a branch checked out nowhere: fast-forward only", async () => {
	const r = repo();
	try {
		sh(r.main, "branch", "release");
		const f = await createWorktree(runGit, { repoCwd: r.main, name: "rel" });
		commit(f.path, "r.txt", "r\n", "r");
		const m = await mergeWorktree(runGit, { tree: f, target: "release" });
		assert.equal(m.fastForward, true);
		assert.equal(sh(r.main, "rev-parse", "release"), sh(f.path, "rev-parse", "HEAD"));
		commit(r.main, "m.txt", "m\n", "m");
		sh(r.main, "branch", "-f", "release", "master");
		commit(f.path, "r2.txt", "r\n", "r2");
		await assert.rejects(mergeWorktree(runGit, { tree: f, target: "release" }), /does not fast-forward/);
	} finally {
		r.done();
	}
});

test("probeMerge: a branch with no commits beyond its base is not merged", async () => {
	const r = repo();
	try {
		const f = await createWorktree(runGit, { repoCwd: r.main, name: "empty" });
		assert.equal((await probeMerge(runGit, f))?.merged, false);
		// Attached later: the fork point is the base, so earlier work still counts as unmerged.
		commit(f.path, "e.txt", "e\n", "e");
		assert.equal(await forkPoint(runGit, f.path, "feat/empty", "master"), f.base);
		assert.equal(await probeMerge(runGit, { ...f, path: join(r.root, "missing") }), undefined);
	} finally {
		r.done();
	}
});

test("a killed git gives no answer, and none is made of it: not \"not merged\", not \"no drafts changed\"", async () => {
	const r = repo();
	try {
		// The shell git starts kills the git that started it, as a time limit would.
		assert.equal((await runGit(["-c", "alias.die=!kill -9 $PPID", "die"], r.main)).code, NO_ANSWER);
		assert.equal((await runGit(["rev-parse", "--verify", "-q", "refs/heads/nope"], r.main)).code, 1, "the control: git's own no");
		assert.equal((await runGit(["status"], join(r.root, "missing"))).code, NO_ANSWER, "never started");
		const f = await createWorktree(runGit, { repoCwd: r.main, name: "cut" });
		commit(f.path, "c.txt", "c\n", "c");
		sh(r.main, "merge", "-q", "feat/cut");
		const killing = (what: string): Git => async (a, c, e) => (a.join(" ").includes(what) ? { code: NO_ANSWER, stdout: "", stderr: "" } : runGit(a, c, e));
		for (const what of ["refs/heads/feat/cut", "refs/heads/master", "--is-ancestor", "--git-path"]) await assert.rejects(probeMerge(killing(what), f), what === "--git-path" ? /no answer/ : GitNoAnswer, what);
		assert.equal((await probeMerge(runGit, f))?.merged, true);
		// Merging into the main branch: whether the branch changed drafts is never guessed.
		const g = await createWorktree(runGit, { repoCwd: r.main, name: "drafty" });
		commit(g.path, "d.txt", "d\n", "d");
		const before = sh(r.main, "rev-parse", "master");
		await assert.rejects(mergeWorktree(killing("diff --quiet"), { tree: { path: g.path, branch: "feat/drafty" }, target: "master", targetDrafts: true } as Parameters<typeof mergeWorktree>[1]), GitNoAnswer);
		assert.equal(sh(r.main, "rev-parse", "master"), before, "nothing was merged");
	} finally {
		r.done();
	}
});

test("probeMerge: a branch made from a feature branch is merged when master or its base branch has it", async () => {
	const r = repo();
	try {
		const parent = await createWorktree(runGit, { repoCwd: r.main, name: "goal" });
		commit(parent.path, "g.txt", "g\n", "goal");
		const told = await createWorktree(runGit, { repoCwd: r.main, name: "told", base: "feat/goal" });
		assert.equal(told.baseBranch, "feat/goal");
		// No commits beyond its base: never merged, though both branches have its tip.
		assert.equal((await probeMerge(runGit, told))?.merged, false);
		commit(told.path, "t.txt", "t\n", "told");
		const open = await probeMerge(runGit, told);
		assert.equal(open?.merged, false);
		assert.equal(open?.target, "feat/goal");
		// Merged into master only (parent never got it): merged, into master.
		sh(r.main, "merge", "-q", "--no-edit", "feat/told");
		const onMaster = await probeMerge(runGit, told);
		assert.equal(onMaster?.merged, true);
		assert.equal(onMaster?.target, "master");
		assert.equal(onMaster?.targetSha, sh(r.main, "rev-parse", "master"));
		// An explicit target is the only one checked.
		assert.equal((await probeMerge(runGit, told, "feat/goal"))?.merged, false);

		// Stacked and merged into its parent only: merged, into the parent.
		const stack = await createWorktree(runGit, { repoCwd: r.main, name: "stack", base: "feat/goal" });
		commit(stack.path, "s.txt", "s\n", "stack");
		sh(parent.path, "merge", "-q", "--no-edit", "feat/stack");
		const onParent = await probeMerge(runGit, stack);
		assert.equal(onParent?.merged, true);
		assert.equal(onParent?.target, "feat/goal");
		// Once master has it too, the base branch is still the one named.
		sh(r.main, "merge", "-q", "--no-edit", "feat/goal");
		assert.equal((await probeMerge(runGit, stack))?.target, "feat/goal");
	} finally {
		r.done();
	}
});

/** A branch `name` off master's current tip with one commit writing `file`; master stays checked out. */
function branchWith(main: string, name: string, file: string, body: string): string {
	sh(main, "checkout", "-q", "-b", name, "master");
	commit(main, file, body, name);
	sh(main, "checkout", "-q", "master");
	return sh(main, "rev-parse", name);
}

test("landedStats: two branches merged one after the other each name their own merge commit and lines", async () => {
	const r = repo();
	try {
		const x = branchWith(r.main, "x", "x.txt", "1\n2\n");
		sh(r.main, "checkout", "-q", "-b", "y", "master");
		commit(r.main, "y.txt", "1\n2\n3\n", "y");
		commit(r.main, "a.txt", "uno\n", "y2");
		const y = sh(r.main, "rev-parse", "HEAD");
		sh(r.main, "checkout", "-q", "master");
		const before = sh(r.main, "rev-parse", "master");
		sh(r.main, "merge", "-q", "--no-edit", "--no-ff", "x");
		const mx = sh(r.main, "rev-parse", "master");
		sh(r.main, "merge", "-q", "--no-edit", "--no-ff", "y");
		const my = sh(r.main, "rev-parse", "master");
		assert.deepEqual(await landedStats(runGit, r.main, before, my, x), { sha: mx, commits: 1, added: 2, removed: 0, fastForward: false });
		assert.deepEqual(await landedStats(runGit, r.main, before, my, y), { sha: my, commits: 2, added: 4, removed: 1, fastForward: false });
	} finally {
		r.done();
	}
});

test("landedStats: through an integration branch, a merged branch names the integration merge, one taken directly its own tip", async () => {
	const r = repo();
	try {
		const x = branchWith(r.main, "x", "x.txt", "x\n");
		const y = branchWith(r.main, "y", "y.txt", "y\ny\n");
		const before = sh(r.main, "rev-parse", "master");
		sh(r.main, "checkout", "-q", "-b", "i", "master");
		sh(r.main, "merge", "-q", "--ff-only", "y");
		sh(r.main, "merge", "-q", "--no-edit", "--no-ff", "x");
		const mi = sh(r.main, "rev-parse", "HEAD");
		sh(r.main, "checkout", "-q", "master");
		sh(r.main, "merge", "-q", "--ff-only", "i");
		const after = sh(r.main, "rev-parse", "master");
		assert.equal(after, mi);
		assert.deepEqual(await landedStats(runGit, r.main, before, after, x), { sha: mi, commits: 1, added: 1, removed: 0, fastForward: false });
		assert.deepEqual(await landedStats(runGit, r.main, before, after, y), { sha: y, commits: 1, added: 2, removed: 0, fastForward: true });
	} finally {
		r.done();
	}
});

test("landedStats: a commit made directly on the target during the run is in no branch's lines", async () => {
	const r = repo();
	try {
		const x = branchWith(r.main, "x", "x.txt", "x\n");
		const before = sh(r.main, "rev-parse", "master");
		commit(r.main, "m.txt", "m\nm\nm\n", "direct");
		commit(r.main, "a.txt", "changed\n", "direct2");
		sh(r.main, "merge", "-q", "--no-edit", "--no-ff", "x");
		const after = sh(r.main, "rev-parse", "master");
		assert.deepEqual(await landedStats(runGit, r.main, before, after, x), { sha: after, commits: 1, added: 1, removed: 0, fastForward: false });
		// The whole run's diff would have counted them.
		assert.deepEqual(await mergeStats(runGit, r.main, before, after, x), { commits: 1, added: 5, removed: 1, fastForward: false });
	} finally {
		r.done();
	}
});

test("landedStats: a single merge gives mergeStats' numbers at the target's new tip", async () => {
	const r = repo();
	try {
		const x = branchWith(r.main, "x", "x.txt", "1\n2\n");
		const before = sh(r.main, "rev-parse", "master");
		sh(r.main, "merge", "-q", "--no-edit", "--no-ff", "x");
		const after = sh(r.main, "rev-parse", "master");
		const { sha, ...stats } = await landedStats(runGit, r.main, before, after, x);
		assert.equal(sha, after);
		assert.deepEqual(stats, await mergeStats(runGit, r.main, before, after, x));
		assert.deepEqual(stats, { commits: 1, added: 2, removed: 0, fastForward: false });
	} finally {
		r.done();
	}
});

test("mergedReviewBase: the landing merge's first parent, a fast-forward's tracked base, else nothing", async () => {
	const r = repo();
	try {
		const c0 = sh(r.main, "rev-parse", "master");
		const x = branchWith(r.main, "x", "x.txt", "x\n");
		const tipOf = () => sh(r.main, "rev-parse", "master");
		// Not in the target yet: its merge-base is not the head.
		assert.equal(await mergedReviewBase(runGit, r.main, x, tipOf(), c0, c0), undefined);
		commit(r.main, "m.txt", "m\n", "direct");
		sh(r.main, "merge", "-q", "--no-edit", "--no-ff", "x");
		const landing = tipOf();
		commit(r.main, "after.txt", "later\n", "later");
		assert.deepEqual(await mergedReviewBase(runGit, r.main, x, tipOf(), x, c0), { base: c0, landing });
		// No commits beyond the tracked base: nothing.
		assert.equal(await mergedReviewBase(runGit, r.main, x, tipOf(), x, x), undefined);
		// A fast-forward: the tracked base when it is a full sha and an ancestor.
		const before = tipOf();
		const z = branchWith(r.main, "z", "z.txt", "z\n");
		sh(r.main, "merge", "-q", "--ff-only", "z");
		assert.deepEqual(await mergedReviewBase(runGit, r.main, z, tipOf(), z, before), { base: before });
		assert.equal(await mergedReviewBase(runGit, r.main, z, tipOf(), z, undefined), undefined);
		assert.equal(await mergedReviewBase(runGit, r.main, z, tipOf(), z, before.slice(0, 7)), undefined);
		assert.equal(await mergedReviewBase(runGit, r.main, z, tipOf(), z, landing.replace(/.$/, (c) => (c === "0" ? "1" : "0"))), undefined);
	} finally {
		r.done();
	}
});

const rev = (dir: string, ref = "HEAD") => sh(dir, "rev-parse", ref);
const at = (dir: string, tracked?: { baseBranch?: string; base?: string }) => ({ head: rev(dir), branch: sh(dir, "symbolic-ref", "--quiet", "--short", "HEAD"), ...(tracked ? { tracked } : {}) });

test("REVIEW_LIMITS: the limits both engines share, frozen", () => {
	assert.deepEqual({ ...REVIEW_LIMITS }, { gitTimeoutMs: 5000, maxFiles: 3000, patchCap: 1048576, untrackedRead: 1048576, untrackedBudget: 16777216 });
	assert.ok(Object.isFrozen(REVIEW_LIMITS));
});

test("reviewBase: the tracked base branch first, skipped when it is invalid, missing, the current branch or unrelated", async () => {
	const r = repo();
	try {
		const c0 = rev(r.main);
		sh(r.main, "checkout", "-q", "-b", "dev");
		commit(r.main, "d.txt", "d\n", "dev");
		const dev = rev(r.main);
		sh(r.main, "checkout", "-q", "-b", "feat/x");
		commit(r.main, "x.txt", "x\n", "x");
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main, { baseBranch: "dev" })), { ok: true, base: dev, how: "merge-base", label: "dev", ref: "dev", tipRef: "refs/heads/dev", tip: dev });
		// Without it (or an unusable one): master.
		const master = { ok: true, base: c0, how: "merge-base", label: "master", ref: "master", tipRef: "refs/heads/master", tip: c0 };
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main)), master);
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main, { baseBranch: "-dev" })), master);
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main, { baseBranch: "de v" })), master);
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main, { baseBranch: "gone" })), master);
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main, { baseBranch: "feat/x" })), master);
		sh(r.main, "checkout", "-q", "--orphan", "lone");
		commit(r.main, "l.txt", "l\n", "lone");
		sh(r.main, "checkout", "-q", "feat/x");
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main, { baseBranch: "lone" })), master);
	} finally {
		r.done();
	}
});

test("reviewBase: main when there is no master, then origin/HEAD's branch unless it is origin/<branch>", async () => {
	const r = repo();
	try {
		const c0 = rev(r.main);
		sh(r.main, "branch", "-m", "master", "main");
		sh(r.main, "checkout", "-q", "-b", "feat/x");
		commit(r.main, "x.txt", "x\n", "x");
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main)), { ok: true, base: c0, how: "merge-base", label: "main", ref: "main", tipRef: "refs/heads/main", tip: c0 });
		sh(r.main, "branch", "-m", "main", "trunk");
		sh(r.main, "update-ref", "refs/remotes/origin/trunk", c0);
		sh(r.main, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk");
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main)), { ok: true, base: c0, how: "merge-base", label: "origin/trunk", ref: "origin/trunk", tipRef: "refs/remotes/origin/trunk", tip: c0 });
		// On trunk, origin/HEAD is its own remote branch: nothing to compare against.
		sh(r.main, "checkout", "-q", "trunk");
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main)), { ok: false, refusal: "on-base-branch" });
	} finally {
		r.done();
	}
});

test("reviewBase: no base branch or no shared history falls back to the tracked created-from commit", async () => {
	const r = repo();
	try {
		const c0 = rev(r.main);
		sh(r.main, "branch", "-m", "master", "trunk");
		sh(r.main, "checkout", "-q", "-b", "feat/x");
		commit(r.main, "x.txt", "x\n", "x");
		const created = { ok: true, base: c0, how: "created-from", label: `${c0.slice(0, 7)} (created from)` };
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main, { base: c0 })), created);
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main)), { ok: false, refusal: "no-base" });
		// Not a full sha, HEAD itself, or not an ancestor: no fallback.
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main, { base: c0.slice(0, 7) })), { ok: false, refusal: "no-base" });
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main, { base: rev(r.main) })), { ok: false, refusal: "no-base" });
		sh(r.main, "checkout", "-q", "--orphan", "master");
		commit(r.main, "m.txt", "m\n", "unrelated master");
		const unrelated = rev(r.main);
		sh(r.main, "checkout", "-q", "feat/x");
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main, { base: unrelated })), { ok: false, refusal: "no-history" });
		// A master that shares no history: the created-from commit, else no-history.
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main, { base: c0 })), created);
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main)), { ok: false, refusal: "no-history" });
	} finally {
		r.done();
	}
});

test("reviewBase: a merged branch is compared against what its merge brought in", async () => {
	const r = repo();
	try {
		const c0 = rev(r.main);
		const x = branchWith(r.main, "x", "x.txt", "x\n");
		commit(r.main, "m.txt", "m\n", "direct");
		sh(r.main, "merge", "-q", "--no-edit", "--no-ff", "x");
		const landing = rev(r.main);
		sh(r.main, "checkout", "-q", "x");
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main, { base: c0 })), { ok: true, base: c0, how: "merged", label: `master before ${landing.slice(0, 7)}`, ref: "master", tipRef: "refs/heads/master", tip: landing, landing });
		// A fast-forward: the tracked base, named as created from.
		sh(r.main, "checkout", "-q", "master");
		const before = rev(r.main);
		const z = branchWith(r.main, "z", "z.txt", "z\n");
		sh(r.main, "merge", "-q", "--ff-only", "z");
		sh(r.main, "checkout", "-q", "z");
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main, { base: before })), { ok: true, base: before, how: "merged", label: `${before.slice(0, 7)} (created from)`, ref: "master", tipRef: "refs/heads/master", tip: z });
		// Without a tracked base the comparison stays empty (HEAD against itself).
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main)), { ok: true, base: z, how: "merge-base", label: "master", ref: "master", tipRef: "refs/heads/master", tip: z });
		assert.equal(x.length, 40);
	} finally {
		r.done();
	}
});

test("reviewBase: refuses a detached HEAD and a checkout on its base branch", async () => {
	const r = repo();
	try {
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main)), { ok: false, refusal: "on-base-branch" });
		assert.deepEqual(await reviewBase(runGit, r.main, { head: rev(r.main), branch: null }), { ok: false, refusal: "detached" });
		sh(r.main, "checkout", "-q", "--detach");
		assert.deepEqual(await reviewBase(runGit, r.main, { head: rev(r.main) }), { ok: false, refusal: "detached" });
		// On the tracked base branch itself, with master gone.
		sh(r.main, "checkout", "-q", "-b", "dev");
		sh(r.main, "branch", "-D", "master");
		assert.deepEqual(await reviewBase(runGit, r.main, at(r.main, { baseBranch: "dev" })), { ok: false, refusal: "on-base-branch" });
	} finally {
		r.done();
	}
});
