// The safety net for landed drafts still in a branch's Git (safety-net.ts, al_1 a15), against throwaway repositories
// landed the way Sova did before the set-aside (the drafts left out of master, the branch still tracking them): a plain
// catch-up that deletes a landed draft gets it back as an untracked local file; a draft still tracked after a one-commit
// landing is set aside; nothing happens while the folder holds work or git is busy, for a draft the chat removed
// itself, for one not proved landed, or in a folder without a spec.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { onlyKeptBeside } from "./draft-files.ts";
import { runGit } from "./git.ts";
import { settleLandedDrafts } from "./safety-net.ts";
import { KEEP_LOCAL, setAsideMessage } from "./set-aside.ts";

const DRAFTS = ".sova/spec/drafts";
const env = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"))), GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
const sh = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8", env: env() }).trim();
const put = (cwd: string, rel: string, text: string) => {
	mkdirSync(dirname(join(cwd, rel)), { recursive: true });
	writeFileSync(join(cwd, rel), text);
};
const status = (cwd: string) => sh(cwd, "status", "--porcelain", "--untracked-files=all");
const doc = (cwd: string) => join(cwd, DRAFTS, "doc", "spec/claims/b/doc.md");
const settle = (wt: string) => settleLandedDrafts(runGit, wt, { target: "master" });

/** master with a spec; `feat` in a linked worktree commits code and draft `doc`. */
function repo() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "safety-net-")));
	const main = join(root, "main");
	mkdirSync(main);
	sh(main, "init", "-q", "-b", "master");
	put(main, ".sova/spec/claims/a/top.md", "# §a/top\n");
	put(main, "src/app.txt", "v1\n");
	sh(main, "add", "-A");
	sh(main, "commit", "-q", "-m", "base");
	const wt = join(root, "wt");
	sh(main, "worktree", "add", "-q", "-b", "feat", wt);
	put(wt, "src/app.txt", "v2\n");
	put(wt, `${DRAFTS}/doc/draft.json`, `{"name":"doc"}\n`);
	put(wt, `${DRAFTS}/doc/spec/claims/b/doc.md`, "# §b/doc\n\nThe doc feature.\n");
	sh(wt, "add", "-A");
	sh(wt, "commit", "-q", "-m", "feat: code and its draft");
	return { root, main, wt, done: () => rmSync(root, { recursive: true, force: true }) };
}

/** The landing as built before the set-aside: a merge commit on master whose tree leaves the drafts out, then the
 *  official claim; the receipt in the worktree's receipt store. → master's head. */
function asBuiltMergeLanding(r: ReturnType<typeof repo>): string {
	sh(r.main, "merge", "-q", "--no-ff", "--no-commit", "feat");
	sh(r.main, "rm", "-r", "-q", "--cached", "--", DRAFTS);
	rmSync(join(r.main, DRAFTS), { recursive: true, force: true });
	sh(r.main, "commit", "-q", "-m", "Merge feat (drafts left out)");
	put(r.main, ".sova/spec/claims/b/doc.md", "# §b/doc\n\nThe doc feature.\n");
	sh(r.main, "add", "-A");
	sh(r.main, "commit", "-q", "-m", "Spec: doc official");
	const tip = sh(r.main, "rev-parse", "HEAD");
	const store = join(sh(r.wt, "rev-parse", "--absolute-git-dir"), "sova", "landed-drafts.json");
	put(dirname(store), "landed-drafts.json", JSON.stringify({ drafts: { doc: { landed: { commit: tip, target: "master" } } } }));
	return tip;
}

/** A one-commit landing as built: master gets the code and the claim, no draft; the receipt written into the branch's
 *  tracked draft.json (the folder then reads ` M draft.json`). */
function asBuiltOneCommitLanding(r: ReturnType<typeof repo>): string {
	put(r.main, "src/app.txt", "v2\n");
	put(r.main, ".sova/spec/claims/b/doc.md", "# §b/doc\n\nThe doc feature.\n");
	sh(r.main, "add", "-A");
	sh(r.main, "commit", "-q", "-m", "feat, as one commit");
	const tip = sh(r.main, "rev-parse", "HEAD");
	put(r.wt, `${DRAFTS}/doc/draft.json`, JSON.stringify({ name: "doc", landed: { commit: tip, target: "master" } }) + "\n");
	return tip;
}

const otherWork = (main: string) => {
	put(main, "other.txt", "other\n");
	sh(main, "add", "other.txt");
	sh(main, "commit", "-q", "-m", "other work");
};
const catchUp = (wt: string) => {
	const r = spawnSync("git", ["-c", "commit.gpgsign=false", "merge", "--no-edit", "master"], { cwd: wt, encoding: "utf8", env: env() });
	assert.equal(r.status, 0, r.stderr);
};

test("a landed draft a plain catch-up deleted (a fast-forward, or a true merge) comes back untracked and kept out of git; once", async () => {
	for (const how of ["fast-forward", "true merge"] as const) {
		const r = repo();
		try {
			const text = readFileSync(doc(r.wt), "utf8");
			asBuiltMergeLanding(r);
			assert.deepEqual(await settle(r.wt), { kind: "none" }, `${how}: still tracked after a merge-commit landing: left for the catch-up (a set-aside would make it a rename/delete conflict)`);
			otherWork(r.main);
			if (how === "true merge") {
				put(r.wt, "src/more.txt", "more\n");
				sh(r.wt, "add", "src/more.txt");
				sh(r.wt, "commit", "-q", "-m", "more work");
			}
			catchUp(r.wt);
			assert.ok(!existsSync(doc(r.wt)), `${how}: the catch-up deleted it (the flaw the safety net covers)`);
			const head = sh(r.wt, "rev-parse", "HEAD");
			const s = await settle(r.wt);
			assert.deepEqual(s, { kind: "settled", restored: ["doc"], setAside: [] }, `${how}: ${JSON.stringify(s)}`);
			assert.equal(readFileSync(doc(r.wt), "utf8"), text, `${how}: as the branch had it`);
			assert.equal(readFileSync(join(r.wt, DRAFTS, "doc", ".gitignore"), "utf8"), KEEP_LOCAL);
			assert.equal(sh(r.wt, "ls-files", "--", DRAFTS), "", `${how}: untracked`);
			assert.equal(status(r.wt), "", `${how}: the folder reads clean`);
			assert.equal(sh(r.wt, "rev-parse", "HEAD"), head, `${how}: no commit`);
			assert.deepEqual(await settle(r.wt), { kind: "none" }, `${how}: a second call does nothing`);
		} finally {
			r.done();
		}
	}
});

test("a landed draft still tracked after a one-commit landing (its receipt in draft.json) is set aside, the receipt kept", async () => {
	const r = repo();
	try {
		const head = sh(r.wt, "rev-parse", "HEAD");
		asBuiltOneCommitLanding(r);
		const receipt = readFileSync(join(r.wt, DRAFTS, "doc", "draft.json"), "utf8");
		const s = await settle(r.wt);
		assert.equal(s.kind, "settled", JSON.stringify(s));
		if (s.kind !== "settled") return;
		assert.deepEqual(s.setAside, ["doc"]);
		assert.equal(sh(r.wt, "rev-parse", "HEAD"), s.commit);
		assert.equal(sh(r.wt, "rev-parse", "HEAD^"), head);
		assert.equal(sh(r.wt, "log", "-1", "--format=%s"), setAsideMessage(["doc"]));
		assert.equal(sh(r.wt, "ls-files", "--", DRAFTS), "", "out of git");
		assert.equal(readFileSync(join(r.wt, DRAFTS, "doc", "draft.json"), "utf8"), receipt, "draft.json kept on disk with its receipt");
		assert.equal(status(r.wt), "", "the folder reads clean");
		// From then on a catch-up keeps it.
		otherWork(r.main);
		catchUp(r.wt);
		assert.ok(existsSync(doc(r.wt)));
	} finally {
		r.done();
	}
});

test("nothing happens: work in the folder, git busy, a draft the chat removed itself, a draft not proved landed, no spec", async () => {
	// Uncommitted work: not at rest, nothing restored.
	{
		const r = repo();
		try {
			asBuiltMergeLanding(r);
			otherWork(r.main);
			catchUp(r.wt);
			put(r.wt, "wip.txt", "wip\n");
			const head = sh(r.wt, "rev-parse", "HEAD");
			assert.equal((await settle(r.wt)).kind, "not-at-rest");
			assert.ok(!existsSync(doc(r.wt)), "not restored while the chat works");
			assert.equal(sh(r.wt, "rev-parse", "HEAD"), head);
			rmSync(join(r.wt, "wip.txt"));
			assert.equal((await settle(r.wt)).kind, "settled", "at rest, it is");
		} finally {
			r.done();
		}
	}
	// Git busy (the index locked) at a set-aside: busy, nothing changed.
	{
		const r = repo();
		try {
			const head = sh(r.wt, "rev-parse", "HEAD");
			asBuiltOneCommitLanding(r);
			const lock = `${sh(r.wt, "rev-parse", "--path-format=absolute", "--git-path", "index")}.lock`;
			writeFileSync(lock, "");
			const s = await settle(r.wt);
			rmSync(lock);
			assert.equal(s.kind, "busy", JSON.stringify(s));
			assert.equal(sh(r.wt, "rev-parse", "HEAD"), head);
			assert.notEqual(sh(r.wt, "ls-files", "--", DRAFTS), "", "still tracked");
			assert.ok(!existsSync(join(r.wt, DRAFTS, "doc", ".gitignore")));
		} finally {
			r.done();
		}
	}
	// The chat removed the landed draft itself (a commit): it stays removed.
	{
		const r = repo();
		try {
			asBuiltMergeLanding(r);
			sh(r.wt, "rm", "-r", "-q", "--", `${DRAFTS}/doc`);
			sh(r.wt, "commit", "-q", "-m", "drop the landed draft");
			assert.deepEqual(await settle(r.wt), { kind: "none" });
			assert.ok(!existsSync(doc(r.wt)));
		} finally {
			r.done();
		}
	}
	// A receipt whose landed commit master doesn't hold: not proved landed, never touched.
	{
		const r = repo();
		try {
			const head = sh(r.wt, "rev-parse", "HEAD");
			put(r.wt, `${DRAFTS}/doc/draft.json`, JSON.stringify({ name: "doc", landed: { commit: head, target: "master" } }) + "\n");
			sh(r.wt, "commit", "-q", "-am", "a receipt naming the branch's own commit");
			const at = sh(r.wt, "rev-parse", "HEAD");
			assert.deepEqual(await settle(r.wt), { kind: "none" });
			assert.equal(sh(r.wt, "rev-parse", "HEAD"), at);
			assert.notEqual(sh(r.wt, "ls-files", "--", DRAFTS), "");
		} finally {
			r.done();
		}
	}
	// No spec: nothing, and no git at all.
	{
		const r = repo();
		try {
			rmSync(join(r.wt, ".sova"), { recursive: true, force: true });
			const calls: string[][] = [];
			const s = await settleLandedDrafts((a, c, e) => (calls.push(a), runGit(a, c, e)), r.wt, { target: "master" });
			assert.deepEqual(s, { kind: "none" });
			assert.deepEqual(calls, []);
		} finally {
			r.done();
		}
	}
});

test("what a chat keeps beside a landed draft, ignored by git or not, never stops it coming back, and stays byte for byte", async () => {
	for (const ignored of [true, false]) {
		const r = repo();
		try {
			const text = readFileSync(doc(r.wt), "utf8");
			put(r.wt, `${DRAFTS}/doc/agreed.md`, "- A1. x\n");
			put(r.wt, `${DRAFTS}/doc/first-wording/claims/b/doc.md`, "first\n");
			put(r.wt, `${DRAFTS}/doc/reports/worker.md`, "# Report: worker\n");
			if (ignored) put(r.wt, `${DRAFTS}/doc/.gitignore`, "/agreed.md\n/first-wording/\n/reports/\n/.gitignore\n");
			asBuiltMergeLanding(r);
			otherWork(r.main);
			catchUp(r.wt);
			assert.ok(!existsSync(doc(r.wt)) && existsSync(join(r.wt, DRAFTS, "doc", "agreed.md")), "the catch-up deleted the draft and left the list");
			assert.deepEqual(await settle(r.wt), { kind: "settled", restored: ["doc"], setAside: [] }, `ignored: ${ignored}`);
			assert.equal(readFileSync(doc(r.wt), "utf8"), text);
			assert.equal(readFileSync(join(r.wt, DRAFTS, "doc", "agreed.md"), "utf8"), "- A1. x\n");
			assert.equal(readFileSync(join(r.wt, DRAFTS, "doc", "first-wording/claims/b/doc.md"), "utf8"), "first\n");
			assert.equal(readFileSync(join(r.wt, DRAFTS, "doc", "reports/worker.md"), "utf8"), "# Report: worker\n");
			assert.equal(status(r.wt), "");
		} finally {
			r.done();
		}
	}
});

test("a draft the chat removed with git rm, its list and wording left beside it: stays removed, and the folder is no draft", async () => {
	const r = repo();
	try {
		const d = join(r.wt, DRAFTS, "doc");
		put(r.wt, `${DRAFTS}/doc/agreed.md`, "- A1. x\n");
		put(r.wt, `${DRAFTS}/doc/first-wording/claims/b/doc.md`, "first\n");
		put(r.wt, `${DRAFTS}/doc/reports/worker.md`, "# Report: worker\n");
		put(r.wt, `${DRAFTS}/doc/.gitignore`, "/agreed.md\n/first-wording/\n/reports/\n/.gitignore\n");
		asBuiltMergeLanding(r);
		sh(r.wt, "rm", "-r", "-q", "--", `${DRAFTS}/doc`);
		sh(r.wt, "commit", "-q", "-m", "drop the draft");
		assert.deepEqual(readdirSync(d).sort(), [".gitignore", "agreed.md", "first-wording", "reports"]);
		assert.deepEqual(await settle(r.wt), { kind: "none" });
		assert.deepEqual(readdirSync(d).sort(), [".gitignore", "agreed.md", "first-wording", "reports"], "nothing put back, nothing lost");
		assert.equal(onlyKeptBeside(d), true);
		assert.equal(status(r.wt), "");
	} finally {
		r.done();
	}
});
