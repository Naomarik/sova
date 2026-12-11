// The one rule of which spec drafts are a branch's own (own-drafts.ts), against a throwaway repository.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { draftsOnly, isDraftPath, nonDraftConflicts, ownDrafts } from "./own-drafts.ts";
import { runGit } from "./git.ts";

const env = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
const sh = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8", env: env() }).trim();
const put = (cwd: string, rel: string, text: string) => {
	mkdirSync(dirname(join(cwd, rel)), { recursive: true });
	writeFileSync(join(cwd, rel), text);
};
const D = (n: string) => `.sova/spec/drafts/${n}/draft.json`;

test("conflicts: draft paths alone are the landing's to resolve; any other file is a real conflict", () => {
	assert.ok(isDraftPath(".sova/spec/drafts/x/draft.json"));
	assert.ok(!isDraftPath(".sova/spec/drafts") && !isDraftPath(".sova/spec/claims/a.md") && !isDraftPath("x/.sova/spec/drafts/a"));
	assert.ok(draftsOnly([".sova/spec/drafts/x/a", ".sova/spec/drafts/y/b"]));
	assert.ok(!draftsOnly([]), "no conflict is not a draft-only one");
	assert.ok(!draftsOnly([".sova/spec/drafts/x/a", "lib/a.ts"]));
	assert.deepEqual(nonDraftConflicts([".sova/spec/drafts/x/a", "lib/a.ts", ".sova/spec/claims/a.md"]), ["lib/a.ts", ".sova/spec/claims/a.md"]);
});

test("own: carried uncommitted, or added or changed since the target; never a draft the target has, edited or not", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "own-drafts-")));
	try {
		sh(root, "init", "-q", "-b", "master");
		put(root, D("old"), "old v1\n");
		put(root, D("edited"), "edited v1\n");
		put(root, "a.txt", "a\n");
		sh(root, "add", "-A");
		sh(root, "commit", "-q", "-m", "master with old drafts");
		sh(root, "checkout", "-q", "-b", "feat");
		put(root, D("edited"), "edited v2\n");
		put(root, D("added"), "added v1\n");
		sh(root, "add", "-A");
		sh(root, "commit", "-q", "-m", "branch commits drafts");
		put(root, D("loose"), "never committed\n");
		const names = ["added", "edited", "loose", "old"];
		const own = (commit = "HEAD") => ownDrafts(runGit, root, { target: "master", commit, names });
		assert.deepEqual(await own(), ["added", "loose"], "an old draft the target has is never the branch's, even edited");

		// Landed: the target took the branch with its drafts left out. Unchanged since, none of them is the branch's again.
		const landed = sh(root, "rev-parse", "HEAD");
		sh(root, "checkout", "-q", "master");
		sh(root, "merge", "-q", "--no-ff", "--no-commit", landed);
		sh(root, "checkout", "HEAD", "--", ".sova/spec/drafts");
		sh(root, "rm", "-q", "--cached", "-r", "--", ".sova/spec/drafts/added");
		sh(root, "commit", "-q", "-m", "landed, drafts left out");
		sh(root, "checkout", "-q", "-f", "feat");
		assert.deepEqual(await own(), ["loose"], "after landing: only the one it still carries uncommitted");
		// An edit after landing makes it the branch's own again (the b1 case).
		put(root, D("added"), "added v2\n");
		sh(root, "commit", "-q", "-am", "edit a landed draft");
		assert.deepEqual(await own(), ["added", "loose"]);
		assert.deepEqual(await ownDrafts(runGit, root, { target: "master", commit: "HEAD", names: [] }), []);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
