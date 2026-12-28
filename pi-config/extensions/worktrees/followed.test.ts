// The proof behind "No commits yet" (followed.ts), on real git in throwaway repositories: every case here is work that
// must NEVER read as a branch that only followed its target. Each was a break the wider suites let through.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { movesSince, onlyFollowed } from "./followed.ts";
import { type Git, GitNoAnswer, probeMerge, runGit } from "./git.ts";

const sh = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } }).trim();
const roots: string[] = [];
test.after(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));

function commit(dir: string, file: string): void {
	writeFileSync(join(dir, file), `${file}\n`);
	sh(dir, "add", file);
	sh(dir, "commit", "-q", "-m", file);
}
function ident(dir: string): void {
	sh(dir, "config", "user.email", "t@example.invalid");
	sh(dir, "config", "user.name", "t");
	sh(dir, "config", "commit.gpgsign", "false");
}
/** A repository on master with one commit, and an empty branch feat/x cut from it in its own worktree. */
function cut(): { root: string; main: string; wt: string; tree: { path: string; branch: string; base: string; baseBranch: string } } {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "worktrees-followed-")));
	roots.push(root);
	const main = join(root, "repo");
	mkdirSync(main);
	sh(main, "init", "-q", "-b", "master");
	ident(main);
	commit(main, "one.txt");
	const wt = join(root, "x");
	sh(main, "worktree", "add", "-q", "-b", "feat/x", wt);
	return { root, main, wt, tree: { path: wt, branch: "feat/x", base: sh(main, "rev-parse", "HEAD"), baseBranch: "master" } };
}
const land = (r: ReturnType<typeof cut>) => sh(r.main, "merge", "-q", "--ff-only", "feat/x");
const merged = async (r: ReturnType<typeof cut>, git: Git = runGit) => (await probeMerge(git, r.tree))?.merged;

test("the control: an empty branch that took master in is not merged; with a commit of its own that landed, it is", async () => {
	const r = cut();
	commit(r.main, "others.txt");
	sh(r.wt, "merge", "-q", "master");
	assert.equal(await merged(r), false);
	commit(r.wt, "mine.txt");
	land(r);
	assert.equal(await merged(r), true);
});

test("commits pulled from another repository's master are work: only `.` and origin name the target", async () => {
	const r = cut();
	const fork = join(r.root, "fork");
	sh(r.main, "clone", "-q", ".", fork);
	ident(fork);
	commit(fork, "theirs.txt");
	sh(r.wt, "pull", "-q", fork, "master");
	land(r);
	assert.match(sh(r.main, "reflog", "show", "--format=%gs", "-1", "refs/heads/feat/x"), /^pull -q .*fork master: Fast-forward$/);
	assert.equal(await merged(r), true);
});

test("another remote's branch of the target's name is work: only origin's is the target's", async () => {
	const r = cut();
	const fork = join(r.root, "fork");
	sh(r.main, "clone", "-q", ".", fork);
	ident(fork);
	commit(fork, "theirs.txt");
	sh(r.main, "remote", "add", "contrib", fork);
	sh(r.main, "fetch", "-q", "contrib");
	sh(r.wt, "merge", "-q", "contrib/master");
	land(r);
	assert.equal(await merged(r), true);
});

test("a move onto another branch is no answer when git can't say what the target tracks, and work when it tracks a local branch", async () => {
	const r = cut();
	const w = join(r.root, "w");
	sh(r.wt, "worktree", "add", "-q", "-b", "feat/w", w);
	commit(w, "worker.txt");
	sh(r.wt, "merge", "-q", "feat/w");
	land(r);
	assert.equal(await merged(r), true, "a worker's commits fast-forwarded in");
	const failing: Git = (args, cwd, env) => (args[0] === "for-each-ref" ? Promise.resolve({ code: 128, stdout: "", stderr: "fatal" }) : runGit(args, cwd, env));
	await assert.rejects(merged(r, failing), GitNoAnswer, "the upstream couldn't be read: neither merged nor empty");
	sh(r.main, "branch", "-q", "-u", "feat/w", "master");
	assert.equal(await merged(r), true, "master set to track the worker's local branch: still the worker's commits");
});

test("commits made before the recorded base are work: the whole log must be moves, not only what follows the base", async () => {
	const r = cut();
	commit(r.wt, "before-1.txt");
	commit(r.wt, "before-2.txt");
	// Tracked from here on (an attach of a branch whose commits then land): its recorded base is its head now.
	r.tree.base = sh(r.wt, "rev-parse", "HEAD");
	land(r);
	commit(r.main, "others.txt");
	sh(r.wt, "merge", "-q", "master");
	assert.equal(await merged(r), true);
});

test("a branch made again at its tip (restored, moved from another host) keeps its work: a reflog's first line is no base", async () => {
	const r = cut();
	commit(r.wt, "mine.txt");
	land(r);
	const tip = sh(r.wt, "rev-parse", "HEAD");
	sh(r.wt, "checkout", "-q", "--detach");
	sh(r.main, "branch", "-q", "-D", "feat/x");
	sh(r.main, "branch", "-q", "feat/x", tip);
	sh(r.wt, "checkout", "-q", "feat/x");
	commit(r.main, "others.txt");
	sh(r.wt, "merge", "-q", "master");
	assert.deepEqual(sh(r.main, "reflog", "show", "--format=%gs", "refs/heads/feat/x").split("\n").map((l) => l.replace(/ [0-9a-f]{40}$/, "")), ["merge master: Fast-forward", "branch: Created from"]);
	assert.equal(await merged(r), true, "asked with its recorded base");
	// And no caller may ask without one: with the tip it was made again at as its start, the same log would prove it empty.
	assert.equal(await onlyFollowed(runGit, { cwd: r.wt, branch: "feat/x", base: tip, tip: sh(r.wt, "rev-parse", "HEAD"), targets: ["master"] }), true, "the control: this log is all moves from that tip");
});

test("a log whose head expired proves nothing, even when a later line returns to the base", () => {
	const [base, x, m] = ["1".repeat(40), "2".repeat(40), "3".repeat(40)];
	const who = "T <t@example.invalid> 1700000000 +0000";
	const whole = [`${"0".repeat(40)} ${base} ${who}\tbranch: Created from HEAD`, `${base} ${m} ${who}\tmerge master: Fast-forward`].join("\n");
	assert.deepEqual(movesSince(whole, base, m), ["master"], "the control");
	// Its commit landed and its line expired with the head; then reset --hard <base> and merge master.
	const pruned = [`${x} ${base} ${who}\treset: moving to ${base}`, `${base} ${m} ${who}\tmerge master: Fast-forward`].join("\n");
	assert.equal(movesSince(pruned, base, m), null);
	assert.equal(movesSince(whole, base, x), null, "the last line must end at the tip");
});

test("a history that couldn't be read is no answer, never no history: an empty branch doesn't read merged for it", async () => {
	const r = cut();
	commit(r.main, "two.txt");
	sh(r.wt, "merge", "-q", "master");
	assert.equal(await merged(r), false);
	const failing: Git = (args, cwd, env) => (args.includes("--git-path") ? Promise.resolve({ code: 128, stdout: "", stderr: "fatal" }) : runGit(args, cwd, env));
	await assert.rejects(merged(r, failing), GitNoAnswer, "git can't name the file");
	// There, and not a file that can be read.
	const log = join(r.main, ".git", "logs", "refs", "heads", "feat", "x");
	rmSync(log);
	assert.equal(await merged(r), true, "none kept: git's ancestry stands");
	mkdirSync(log);
	await assert.rejects(merged(r), GitNoAnswer);
});
