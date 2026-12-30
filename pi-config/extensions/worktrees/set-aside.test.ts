// Setting a branch's spec drafts aside at Land (set-aside.ts, al_1 q6), against throwaway repositories: which folders
// go (tracked at HEAD, not by the target), that nothing else of the folder rides along (staged or not), that the files
// stay on disk out of git, and that anything at work in the folder in the same instant (a commit, git's index lock,
// before or after the branch moves) leaves everything as it was, answered busy.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { runGit } from "./git.ts";
import { type GitEnvRun, KEEP_LOCAL, setAsideDrafts, setAsideMessage, takeBackSetAside } from "./set-aside.ts";

const DRAFTS = ".sova/spec/drafts";
const env = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"))), GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
const sh = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8", env: env() }).trim();
const put = (cwd: string, rel: string, text: string) => {
	mkdirSync(dirname(join(cwd, rel)), { recursive: true });
	writeFileSync(join(cwd, rel), text);
};
const draft = (cwd: string, n: string, text = `draft ${n}\n`) => {
	put(cwd, `${DRAFTS}/${n}/draft.json`, `{"name":"${n}"}\n`);
	put(cwd, `${DRAFTS}/${n}/spec/claims/b/${n}.md`, text);
};
const tracked = (cwd: string, rev: string) => sh(cwd, "ls-tree", "-r", "--name-only", rev, "--", DRAFTS).split("\n").filter(Boolean);
const status = (cwd: string) => sh(cwd, "status", "--porcelain", "--untracked-files=all");
const ignoreFile = (cwd: string, n: string) => join(cwd, DRAFTS, n, ".gitignore");

/** master tracks `old` drafts (and a spec); the branch `feat`, in a linked worktree, adds `mine` and commits them. */
function repo(o: { old?: string[]; mine?: string[] } = {}) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "set-aside-")));
	const main = join(root, "main");
	mkdirSync(main);
	sh(main, "init", "-q", "-b", "master");
	put(main, ".sova/spec/claims/a/top.md", "# §a/top\n");
	put(main, "src/app.txt", "v1\n");
	for (const n of o.old ?? []) draft(main, n);
	sh(main, "add", "-A");
	sh(main, "commit", "-q", "-m", "base");
	const wt = join(root, "wt");
	sh(main, "worktree", "add", "-q", "-b", "feat", wt);
	put(wt, "src/app.txt", "v2\n");
	for (const n of o.mine ?? []) draft(wt, n);
	sh(wt, "add", "-A");
	sh(wt, "commit", "-q", "-m", "feat: code and its drafts");
	return { root, main, wt, head: sh(wt, "rev-parse", "HEAD"), done: () => rmSync(root, { recursive: true, force: true }) };
}

/** runGit, with `before(args)` run first for each call (to act in the folder at a chosen instant). */
const racing = (before: (args: string[]) => void): GitEnvRun => (args, cwd, e) => {
	before(args);
	return runGit(args, cwd, e);
};

test("which drafts: those HEAD tracks that the target doesn't, never an old one of the target (edited or not), nothing when none", async () => {
	// [old drafts on master, the branch's own, the old ones the branch edits] → the names set aside.
	const cases: [string[], string[], string[], string[]][] = [
		[[], [], [], []],
		[["legacy"], [], [], []],
		[["legacy"], [], ["legacy"], []],
		[[], ["doc"], [], ["doc"]],
		[[], ["b-two", "a-one"], [], ["a-one", "b-two"]],
		[["legacy"], ["doc"], ["legacy"], ["doc"]],
	];
	for (const [old, mine, edits, want] of cases) {
		const r = repo({ old, mine });
		try {
			for (const n of edits) {
				put(r.wt, `${DRAFTS}/${n}/spec/claims/b/${n}.md`, "edited on the branch\n");
				sh(r.wt, "commit", "-q", "-am", `edit ${n}`);
			}
			const head = sh(r.wt, "rev-parse", "HEAD");
			const before = tracked(r.wt, "HEAD");
			const s = await setAsideDrafts(runGit, r.wt, { target: "master", expect: head });
			const label = JSON.stringify({ old, mine, edits });
			if (!want.length) {
				assert.deepEqual(s, { kind: "none" }, label);
				assert.equal(sh(r.wt, "rev-parse", "HEAD"), head, `${label}: no commit`);
				continue;
			}
			assert.equal(s.kind, "set-aside", `${label}: ${JSON.stringify(s)}`);
			if (s.kind !== "set-aside") continue;
			assert.deepEqual(s.names, want, label);
			assert.equal(s.from, head);
			assert.equal(sh(r.wt, "rev-parse", "HEAD"), s.commit, `${label}: the branch moved to the set-aside commit`);
			assert.equal(sh(r.wt, "rev-parse", "HEAD^"), head, `${label}: on top of the chat's head`);
			assert.equal(sh(r.wt, "log", "-1", "--format=%s"), setAsideMessage(want), label);
			assert.equal(setAsideMessage(want), `Spec drafts set aside for landing: ${want.join(", ")}`);
			const gone = before.filter((p) => !tracked(r.wt, "HEAD").includes(p));
			assert.ok(gone.length > 0 && gone.every((p) => want.some((n) => p.startsWith(`${DRAFTS}/${n}/`))), `${label}: only the own drafts left git: ${gone}`);
			assert.deepEqual(tracked(r.wt, "HEAD"), before.filter((p) => !gone.includes(p)), `${label}: old drafts stay tracked`);
			for (const n of want) {
				assert.ok(existsSync(join(r.wt, DRAFTS, n, "draft.json")), `${label}: ${n} stays on disk`);
				assert.equal(readFileSync(ignoreFile(r.wt, n), "utf8"), KEEP_LOCAL, `${label}: ${n} keeps itself out of git`);
				assert.equal(sh(r.wt, "ls-files", "--", `${DRAFTS}/${n}`), "", `${label}: ${n} out of the index`);
			}
			assert.equal(status(r.wt), "", `${label}: the folder reads clean`);
		} finally {
			r.done();
		}
	}
});

test("no spec, or a never-committed draft: nothing set aside, nothing run past the first look", async () => {
	const r = repo();
	try {
		rmSync(join(r.wt, ".sova"), { recursive: true, force: true });
		sh(r.wt, "commit", "-q", "-am", "no spec");
		const calls: string[][] = [];
		assert.deepEqual(await setAsideDrafts(racing((a) => calls.push(a)), r.wt, { target: "master" }), { kind: "none" });
		assert.deepEqual(calls, [], "a folder with no .sova/spec runs no git at all");
	} finally {
		r.done();
	}
	const u = repo();
	try {
		draft(u.wt, "loose");
		assert.deepEqual(await setAsideDrafts(runGit, u.wt, { target: "master" }), { kind: "none" }, "an untracked draft is not the set-aside's");
		assert.equal(sh(u.wt, "rev-parse", "HEAD"), u.head);
		assert.ok(!existsSync(ignoreFile(u.wt, "loose")));
	} finally {
		u.done();
	}
});

test("the chat's other work stays as it was: a staged file stays staged and out of Sova's commit, an unstaged edit stays", async () => {
	const r = repo({ mine: ["doc"] });
	try {
		put(r.wt, "staged.txt", "staged\n");
		sh(r.wt, "add", "staged.txt");
		put(r.wt, "src/app.txt", "v3, not staged\n");
		const s = await setAsideDrafts(runGit, r.wt, { target: "master", expect: r.head });
		assert.equal(s.kind, "set-aside", JSON.stringify(s));
		assert.deepEqual(sh(r.wt, "diff", "--name-only", `${r.head}`, "HEAD").split("\n").filter((p) => !p.startsWith(`${DRAFTS}/doc/`)), [], "Sova's commit holds only the draft");
		assert.equal(sh(r.wt, "diff", "--cached", "--name-only"), "staged.txt", "the staged file still staged, and only it");
		assert.equal(readFileSync(join(r.wt, "src/app.txt"), "utf8"), "v3, not staged\n");
		const st = execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: r.wt, encoding: "utf8", env: env() });
		assert.deepEqual(st.split("\n").filter(Boolean).sort(), ["A  staged.txt", " M src/app.txt"].sort(), "nothing of the draft in status");
	} finally {
		r.done();
	}
});

test("busy, nothing changed: a commit in the same instant, a locked index before or after the branch moves, a head other than the one Land read", async () => {
	const runs: { name: string; git: (r: ReturnType<typeof repo>) => GitEnvRun; expect?: (r: ReturnType<typeof repo>) => string; extra?: (r: ReturnType<typeof repo>) => void; chatCommits?: boolean }[] = [
		{
			name: "the chat commits just before the branch moves",
			chatCommits: true,
			git: (r) => {
				let once = false;
				return racing((a) => {
					if (a[0] !== "update-ref" || once) return;
					once = true;
					put(r.wt, "chat.txt", "chat\n");
					sh(r.wt, "add", "chat.txt");
					sh(r.wt, "commit", "-q", "-m", "chat: same instant");
				});
			},
		},
		{ name: "git's index lock is held at the start", git: () => runGit, extra: (r) => writeFileSync(`${sh(r.wt, "rev-parse", "--path-format=absolute", "--git-path", "index")}.lock`, "") },
		{
			name: "git's index lock appears after the branch moved",
			git: (r) => {
				let moved = false;
				return async (a, cwd, e) => {
					const out = await runGit(a, cwd, e);
					if (a[0] === "update-ref" && !moved) {
						moved = true;
						writeFileSync(`${sh(r.wt, "rev-parse", "--path-format=absolute", "--git-path", "index")}.lock`, "");
					}
					return out;
				};
			},
		},
		{ name: "HEAD isn't the head Land read", git: () => runGit, expect: (r) => sh(r.wt, "rev-parse", "HEAD^") },
	];
	for (const c of runs) {
		const r = repo({ old: ["legacy"], mine: ["doc"] });
		try {
			c.extra?.(r);
			const index = sh(r.wt, "ls-files", "-s");
			const s = await setAsideDrafts(c.git(r), r.wt, { target: "master", expect: c.expect ? c.expect(r) : r.head });
			assert.equal(s.kind, "busy", `${c.name}: ${JSON.stringify(s)}`);
			rmSync(`${sh(r.wt, "rev-parse", "--path-format=absolute", "--git-path", "index")}.lock`, { force: true });
			if (c.chatCommits) {
				assert.equal(sh(r.wt, "log", "-1", "--format=%s"), "chat: same instant", `${c.name}: the chat's commit, nothing of Sova's`);
				assert.equal(sh(r.wt, "rev-parse", "HEAD^"), r.head, c.name);
			} else {
				assert.equal(sh(r.wt, "rev-parse", "HEAD"), r.head, `${c.name}: the branch where it was`);
				assert.equal(sh(r.wt, "ls-files", "-s"), index, `${c.name}: the index as it was`);
			}
			assert.notEqual(sh(r.wt, "ls-files", "--", `${DRAFTS}/doc`), "", `${c.name}: the draft still tracked`);
			assert.ok(!existsSync(ignoreFile(r.wt, "doc")), `${c.name}: no ignore file left behind`);
			assert.equal(status(r.wt), "", `${c.name}: the folder as it was`);
			assert.ok(!sh(r.wt, "log", "--format=%s", "feat").split("\n").includes(setAsideMessage(["doc"])), `${c.name}: no set-aside commit on the branch`);
		} finally {
			r.done();
		}
	}
});

test("a set-aside taken back: the branch, the index and the folder as before", async () => {
	const r = repo({ mine: ["doc"] });
	try {
		const s = await setAsideDrafts(runGit, r.wt, { target: "master", expect: r.head });
		assert.equal(s.kind, "set-aside");
		if (s.kind !== "set-aside") return;
		assert.equal(await takeBackSetAside(runGit, r.wt, s), true);
		assert.equal(sh(r.wt, "rev-parse", "HEAD"), r.head);
		assert.notEqual(sh(r.wt, "ls-files", "--", `${DRAFTS}/doc`), "");
		assert.ok(!existsSync(ignoreFile(r.wt, "doc")));
		assert.equal(status(r.wt), "");
		// Once the branch moved on, it is never taken back.
		const again = await setAsideDrafts(runGit, r.wt, { target: "master", expect: r.head });
		assert.equal(again.kind, "set-aside");
		if (again.kind !== "set-aside") return;
		put(r.wt, "later.txt", "later\n");
		sh(r.wt, "add", "later.txt");
		sh(r.wt, "commit", "-q", "-m", "later");
		const later = sh(r.wt, "rev-parse", "HEAD");
		assert.equal(await takeBackSetAside(runGit, r.wt, again), false);
		assert.equal(sh(r.wt, "rev-parse", "HEAD"), later);
	} finally {
		r.done();
	}
});

test("after the set-aside, plain git can't reach the kept draft: add -A adds nothing, clean -fd and a catch-up over its removal keep it", async () => {
	const r = repo({ mine: ["doc"] });
	try {
		const s = await setAsideDrafts(runGit, r.wt, { target: "master", expect: r.head });
		assert.equal(s.kind, "set-aside");
		sh(r.wt, "add", "-A");
		assert.equal(sh(r.wt, "diff", "--cached", "--name-only"), "", "git add -A adds nothing");
		sh(r.wt, "clean", "-fdq");
		assert.ok(existsSync(join(r.wt, DRAFTS, "doc", "spec/claims/b/doc.md")), "git clean -fd keeps it");
		// The branch lands by a merge commit on master; a catch-up of the branch then fast-forwards and keeps the draft.
		sh(r.main, "merge", "-q", "--no-ff", "--no-edit", "feat");
		put(r.main, "other.txt", "other\n");
		sh(r.main, "add", "other.txt");
		sh(r.main, "commit", "-q", "-m", "other work");
		assert.deepEqual(tracked(r.main, "master"), [], "master holds no draft");
		const up = spawnSync("git", ["merge", "--no-edit", "master"], { cwd: r.wt, encoding: "utf8", env: env() });
		assert.equal(up.status, 0, up.stderr);
		assert.equal(readFileSync(join(r.wt, DRAFTS, "doc", "spec/claims/b/doc.md"), "utf8"), "draft doc\n", "the catch-up keeps it");
		assert.equal(status(r.wt), "");
	} finally {
		r.done();
	}
});

test("a set-aside taken back leaves each draft's own ignore file as it was, so what a chat keeps beside the draft stays out of git", async () => {
	for (const had of ["/agreed.md\n/first-wording/\n/reports/\n/.gitignore\n", KEEP_LOCAL]) {
		const r = repo({ mine: ["doc"] });
		try {
			put(r.wt, `${DRAFTS}/doc/.gitignore`, had);
			put(r.wt, `${DRAFTS}/doc/agreed.md`, "- A1. x\n");
			put(r.wt, `${DRAFTS}/doc/reports/worker.md`, "# Report: worker\n");
			assert.equal(status(r.wt), "");
			const s = await setAsideDrafts(runGit, r.wt, { target: "master", expect: r.head });
			assert.equal(s.kind, "set-aside");
			if (s.kind !== "set-aside") return;
			assert.equal(await takeBackSetAside(runGit, r.wt, s), true);
			assert.equal(readFileSync(ignoreFile(r.wt, "doc"), "utf8"), had);
			assert.equal(status(r.wt), "", "the folder reads clean");
		} finally {
			r.done();
		}
	}
});
