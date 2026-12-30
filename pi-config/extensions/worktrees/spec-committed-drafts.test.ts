// Run through tests/run.mjs (pi imports resolve from the installed package).
// Drafts kept in git (al_1 revision 2): a project with no ignore rule for `.sova/spec/drafts/`, a branch that commits
// its drafts, merged into the main branch by the worktree tool (no merge queue). The merge sets the branch's own drafts
// aside on the branch (one commit, the files kept in the folder out of git) and makes them official; master never gets a
// draft path, not even on its own first-parent line. Then a plain catch-up keeps the kept draft, an uncommitted edit to
// it lands with the next merge, a draft merged withoutDocs lands later; old drafts on master stay as they are, a
// branch's removal of one lands and its edit is left out and named (q8); a busy folder is refused, nothing changed.
// Asserted on trees and files.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runGit } from "./git.ts";
import worktrees from "./index.ts";
import { carryAgreedDrafts } from "./spec.ts";

const DRAFT_TOOL = fileURLToPath(new URL("../spec/core/sova-spec-draft.mjs", import.meta.url));
const DRAFTS = ".sova/spec/drafts";
const TOP = "# §a/top\n\nThe top does X.\n";

const env = () => {
	const e = { ...process.env };
	for (const k of Object.keys(e)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE)$/.test(k) || k === "SPEC_AGREE_SOURCE" || k === "SPEC_AGREE_GIVEN") delete e[k];
	return e;
};
const sh = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", env: env() }).trim();
const put = (cwd: string, rel: string, text: string) => {
	mkdirSync(dirname(join(cwd, rel)), { recursive: true });
	writeFileSync(join(cwd, rel), text);
};
function draftTool(cwd: string, ...args: string[]): any {
	const r = spawnSync(process.execPath, [DRAFT_TOOL, ...args, "--root", cwd, "--json"], { cwd, encoding: "utf8", env: env() });
	try {
		return JSON.parse(r.stdout);
	} catch {
		assert.fail(`draft tool ${args[0]}: no JSON (status ${r.status}): ${r.stdout}\n${r.stderr}`);
	}
}
const pendingOf = (cwd: string, name: string): string[] => {
	const d = draftTool(cwd, "drafts").drafts.find((x: { name: string }) => x.name === name);
	assert.ok(d, `no draft ${name}`);
	return [...d.pending, ...d.conflict];
};
/** Every draft path of `ref`'s tree, with its blob. */
const draftTree = (cwd: string, ref: string) => sh(cwd, "ls-tree", "-r", ref, "--", DRAFTS).split("\n").filter(Boolean);
const status = (cwd: string) => sh(cwd, "status", "--porcelain", "--untracked-files=all");
const show = (cwd: string, ref: string, rel: string) => {
	const r = spawnSync("git", ["show", `${ref}:${rel}`], { cwd, encoding: "utf8", env: env() });
	return r.status === 0 ? r.stdout : null;
};

/** A project with a spec and NO ignore rule for drafts (neither .gitignore nor .sova/spec/.gitignore). */
function repo() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "worktrees-kept-drafts-")));
	const main = join(root, "repo");
	mkdirSync(main);
	sh(main, "init", "-q", "-b", "master");
	sh(main, "config", "user.email", "t@example.invalid");
	sh(main, "config", "user.name", "t");
	sh(main, "config", "commit.gpgsign", "false");
	put(main, ".sova/spec/manifest.json", JSON.stringify({ formatVersion: 1, claims: { "§a/top": { kind: "behavior", authority: "accepted", requires: [], code: ["lib/top.txt"] } } }, null, 2) + "\n");
	put(main, ".sova/spec/claims/a/top.md", TOP);
	put(main, "lib/top.txt", "top v1\n");
	sh(main, "add", "-A");
	sh(main, "commit", "-q", "-m", "base: a spec with one claim");
	assert.equal(spawnSync("git", ["check-ignore", "-q", "--no-index", `${DRAFTS}/x/draft.json`], { cwd: main }).status, 1, "drafts are not ignored");
	return { root, main, done: () => rmSync(root, { recursive: true, force: true }) };
}

/** Just enough of ExtensionAPI for the tool (as spec-landing.test.ts's fakePi). */
function fakePi() {
	const handlers = new Map<string, ((e: unknown, ctx: unknown) => unknown)[]>();
	const entries: { type: string; customType: string; data: unknown }[] = [];
	let tool: any;
	const pi: any = {
		on: (name: string, fn: any) => handlers.set(name, [...(handlers.get(name) ?? []), fn]),
		events: { on: () => {}, emit: () => {} },
		registerTool: (t: any) => (tool = t),
		registerMessageRenderer: () => {},
		appendEntry: (customType: string, data: unknown) => entries.push({ type: "custom", customType, data: structuredClone(data) }),
		sendMessage: () => {},
	};
	const ctx = (cwd: string): any => ({ cwd, hasUI: false, sessionManager: { getSessionId: () => "s1", getBranch: () => entries }, ui: { confirm: async () => true } });
	const fire = async (name: string, c: unknown) => {
		for (const fn of handlers.get(name) ?? []) await fn({ type: name }, c);
	};
	const call = async (c: unknown, params: Record<string, unknown>): Promise<{ ok: boolean; text: string }> => {
		try {
			const out = await tool.execute("t1", params, undefined, undefined, c);
			return { ok: !out?.isError, text: (out?.content ?? []).map((x: { text?: string }) => x.text ?? "").join("\n") };
		} catch (e) {
			return { ok: false, text: (e as Error).message };
		}
	};
	return { pi, ctx, fire, call };
}

/** Draft `name` in `cwd` adding §b/<name> mapping lib/<name>.txt, with a verification note. */
function draft(cwd: string, name: string, prose = `The ${name} feature does its one thing.`) {
	assert.equal(draftTool(cwd, "new", name, "--write").exit, 0);
	const spec = join(cwd, DRAFTS, name, "spec");
	const id = `§b/${name}`;
	const m = JSON.parse(readFileSync(join(spec, "manifest.json"), "utf8"));
	m.claims[id] = { kind: "behavior", authority: "accepted", requires: [], code: [`lib/${name}.txt`] };
	writeFileSync(join(spec, "manifest.json"), JSON.stringify(m, null, 2) + "\n");
	put(spec, `claims/b/${name}.md`, `# ${id}\n\n${prose}\n`);
	const ev = draftTool(cwd, "evidence", name, "--id", id, "--by", "s1", "--verification", `ran ${name} by hand`, "--note", "--write");
	assert.equal(ev.exit, 0, `evidence --note: ${JSON.stringify(ev)}`);
	return id;
}

/** A tracked worktree with a code commit and its draft committed on the branch. */
async function branchCommittingDraft(f: ReturnType<typeof fakePi>, c: unknown, r: ReturnType<typeof repo>, name: string) {
	await f.call(c, { action: "create", name });
	const t = join(r.root, ".worktrees", `repo-${name}`);
	assert.ok(existsSync(t), "the tool made the worktree");
	put(t, `lib/${name}.txt`, `${name} v1\n`);
	const id = draft(t, name);
	sh(t, "add", "--", `lib/${name}.txt`, DRAFTS);
	sh(t, "commit", "-q", "-m", `${name}: the feature and its draft`);
	assert.equal(status(t), "", "everything committed");
	assert.ok(draftTree(t, "HEAD").length > 0, "the draft is in the branch's tree");
	return { t, id, head: sh(t, "rev-parse", "HEAD") };
}

const SET_ASIDE = (names: string[]) => `Spec drafts set aside for landing: ${names.join(", ")}`;

/** The files of draft `name` on disk in `cwd`, path → text; its set-aside ignore file left out, and draft.json with `receipt: false`. */
function kept(cwd: string, name: string, o: { receipt?: boolean } = {}): Record<string, string> {
	const dir = join(cwd, DRAFTS, name);
	const out: Record<string, string> = {};
	const walk = (d: string) => {
		for (const e of readdirSync(d, { withFileTypes: true })) {
			const p = join(d, e.name);
			if (e.isDirectory()) walk(p);
			else out[relative(dir, p)] = readFileSync(p, "utf8");
		}
	};
	if (existsSync(dir)) walk(dir);
	delete out[".gitignore"];
	if (o.receipt === false) delete out["draft.json"];
	return out;
}

/** The set-aside as the branch folder shows it (al_1 q6): one commit "Spec drafts set aside for landing: <names>" since
 *  the chat's `head`, holding only those folders' removals; none of their paths in HEAD's tree or the index; the files
 *  on disk, kept out of git by each folder's own untracked `*` ignore file; the folder clean. */
function assertSetAside(t: string, head: string, names: string[]): string {
	const log = sh(t, "log", "--format=%H %s", `${head}..HEAD`).split("\n").filter(Boolean);
	const mine = log.filter((l) => l.slice(41) === SET_ASIDE(names));
	assert.equal(mine.length, 1, `one set-aside commit since the chat's ${head.slice(0, 7)}: ${JSON.stringify(log)}`);
	const sha = mine[0]!.slice(0, 40);
	const changed = sh(t, "diff", "--name-status", `${sha}^`, sha).split("\n").filter(Boolean);
	assert.ok(changed.length > 0 && changed.every((l) => l.startsWith("D\t") && names.some((n) => l.slice(2).startsWith(`${DRAFTS}/${n}/`))), `only the drafts leave git: ${JSON.stringify(changed)}`);
	for (const n of names) {
		assert.equal(sh(t, "ls-tree", "-r", "--name-only", "HEAD", "--", `${DRAFTS}/${n}`), "", `${n}: no path in HEAD's tree`);
		assert.equal(sh(t, "ls-files", "--", `${DRAFTS}/${n}`), "", `${n}: no path in the index`);
		assert.ok(existsSync(join(t, DRAFTS, n, "draft.json")), `${n}: the draft stays in the folder (q3)`);
		assert.match(readFileSync(join(t, DRAFTS, n, ".gitignore"), "utf8"), /^\*$/m, `${n}: its own ignore file keeps it out of git`);
	}
	assert.equal(status(t), "", "the folder reads clean");
	return sha;
}

/** A plain catch-up in the branch folder: `git merge --no-edit <ref>` (what a chat or a person runs). */
function catchUp(t: string, ref: string) {
	const r = spawnSync("git", ["-c", "commit.gpgsign=false", "merge", "--no-edit", ref], { cwd: t, encoding: "utf8", env: env() });
	return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

/** No commit on master's own first-parent line ever held a draft beyond `old` (a fast-forward over a branch whose
 *  history carried drafts would put one there: such a branch merges with a merge commit, t25). */
function firstParentClean(main: string, from: string, old: string[] = []) {
	for (const c of sh(main, "rev-list", "--first-parent", `${from}..master`).split("\n").filter(Boolean)) assert.deepEqual(draftTree(main, c), old, `master's own line, ${c.slice(0, 7)}, holds no new draft`);
}

/** Commit on master as another landing would (the main checkout's own commit). */
function moveMaster(main: string, rel = "lib/other.txt") {
	put(main, rel, "other work\n");
	sh(main, "add", "--", rel);
	sh(main, "commit", "-q", "-m", "master: other work");
}

async function started(r: ReturnType<typeof repo>) {
	const f = fakePi();
	worktrees(f.pi);
	const c = f.ctx(r.main);
	await f.fire("session_start", c);
	return { f, c };
}

/** Edit kept draft `name` where it is, with no commit, and note it again. */
function editKept(t: string, name: string, prose: string) {
	put(join(t, DRAFTS, name, "spec"), `claims/b/${name}.md`, `# §b/${name}\n\n${prose}\n`);
	assert.equal(draftTool(t, "evidence", name, "--id", `§b/${name}`, "--by", "s1", "--verification", "ran it again", "--note", "--write").exit, 0);
}

test("a committed draft: set aside, made official by the merge, no draft path on master; a plain catch-up keeps it; an uncommitted edit lands with the next merge", async () => {
	const r = repo();
	try {
		const { f, c } = await started(r);
		const { t, id, head } = await branchCommittingDraft(f, c, r, "kept");
		const spec = kept(t, "kept", { receipt: false });
		const before = sh(r.main, "rev-parse", "master");
		const out = await f.call(c, { action: "merge", path: t });
		assert.ok(out.ok, out.text);
		const aside = assertSetAside(t, head, ["kept"]);
		assert.ok(spawnSync("git", ["merge-base", "--is-ancestor", aside, "master"], { cwd: r.main }).status === 0, "the set-aside commit is what merged");
		assert.match(show(r.main, "master", ".sova/spec/claims/b/kept.md") ?? "", /does its one thing/, `${id} official on master`);
		assert.equal(show(r.main, "master", "lib/kept.txt"), "kept v1\n", "the code landed");
		assert.deepEqual(draftTree(r.main, "master"), [], "no draft path on master");
		firstParentClean(r.main, before);
		assert.deepEqual(kept(t, "kept", { receipt: false }), spec, "q3: the draft stays in the branch folder as committed");
		assert.deepEqual(pendingOf(t, "kept"), [], "it reads landed there");
		assert.equal(status(r.main), "", "master's checkout clean, no draft in it");

		// Plain catch-up after master moved on.
		moveMaster(r.main);
		const landed = kept(t, "kept");
		const up = catchUp(t, "master");
		assert.equal(up.status, 0, up.out);
		assert.deepEqual(kept(t, "kept"), landed, "the catch-up left the kept draft as it was");
		assert.equal(status(t), "");
		assert.deepEqual(pendingOf(t, "kept"), []);

		// Edit the kept draft where it is (no commit), commit a code change, merge again.
		assert.ok((await f.call(c, { action: "attach", path: t })).ok);
		editKept(t, "kept", "The kept feature now does two things.");
		assert.equal(status(t), "", "an edit to a kept draft is never an uncommitted file");
		put(t, "lib/kept.txt", "kept v2\n");
		sh(t, "commit", "-q", "-am", "kept: a second thing");
		const mid = sh(r.main, "rev-parse", "master");
		const second = await f.call(c, { action: "merge", path: t });
		assert.ok(second.ok, second.text);
		assert.match(show(r.main, "master", ".sova/spec/claims/b/kept.md") ?? "", /now does two things/, "the uncommitted edit made official");
		assert.equal(show(r.main, "master", "lib/kept.txt"), "kept v2\n");
		assert.deepEqual(draftTree(r.main, "master"), []);
		firstParentClean(r.main, mid);
		assert.match(kept(t, "kept")["spec/claims/b/kept.md"] ?? "", /now does two things/, "the edit stays in the folder");
		assert.deepEqual(pendingOf(t, "kept"), []);
		assert.equal(sh(t, "ls-files", "--", `${DRAFTS}/kept`), "", "the kept draft stays out of git");
		assert.equal(JSON.parse(readFileSync(join(t, DRAFTS, "kept", "draft.json"), "utf8")).promotions?.length, 2, "q3: both landings marked in the kept draft.json");
		assert.equal(status(t), "");
		assert.equal(status(r.main), "");
		const up2 = catchUp(t, "master");
		assert.equal(up2.status, 0, up2.out);
		assert.match(kept(t, "kept")["spec/claims/b/kept.md"] ?? "", /now does two things/, "a second catch-up keeps it too");
	} finally {
		r.done();
	}
});

test("master carries old drafts, one that no longer fits: left exactly as they are, never made official, never stop the merge", async () => {
	const r = repo();
	try {
		// An old draft committed on master, whose §a/top edit master has since changed under it (a stale draft).
		assert.equal(draftTool(r.main, "new", "legacy", "--write").exit, 0);
		put(join(r.main, DRAFTS, "legacy", "spec"), "claims/a/top.md", "# §a/top\n\nThe top does X, and L from the legacy draft.\n");
		draft(r.main, "oldie");
		// Committed before drafts on the main branch stayed out of commits: forced past the main checkout's rule (q4).
		sh(r.main, "add", "-f", "--", `${DRAFTS}/legacy`, `${DRAFTS}/oldie`);
		sh(r.main, "commit", "-q", "-m", "old drafts committed on master");
		put(r.main, ".sova/spec/claims/a/top.md", "# §a/top\n\nThe top does X, and Z on master.\n");
		sh(r.main, "commit", "-q", "-am", "master: §a/top changed");
		const old = draftTree(r.main, "master");
		assert.ok(old.length > 0);

		const { f, c } = await started(r);
		const { t, head } = await branchCommittingDraft(f, c, r, "fresh");
		const out = await f.call(c, { action: "merge", path: t });
		assert.ok(out.ok, out.text);
		assertSetAside(t, head, ["fresh"]);
		assert.notEqual(sh(t, "ls-tree", "-r", "--name-only", "HEAD", "--", `${DRAFTS}/legacy`), "", "an old draft of master is never set aside");
		assert.match(show(r.main, "master", ".sova/spec/claims/b/fresh.md") ?? "", /does its one thing/, "the branch's own draft made official");
		assert.deepEqual(draftTree(r.main, "master"), old, "master's old drafts byte for byte, nothing beside them");
		assert.equal(show(r.main, "master", ".sova/spec/claims/b/oldie.md"), null, "an old draft is never made official");
		assert.match(show(r.main, "master", ".sova/spec/claims/a/top.md") ?? "", /Z on master/, "the stale draft changed nothing");
		assert.equal(status(t), "");
		assert.equal(status(r.main), "");
	} finally {
		r.done();
	}
});

test("q8: a branch's removal of an old draft on master lands; its edit of one is left out, and the merge says so", async () => {
	const r = repo();
	try {
		draft(r.main, "legacy");
		sh(r.main, "add", "-f", "--", `${DRAFTS}/legacy`);
		sh(r.main, "commit", "-q", "-m", "an old draft committed on master");
		const old = draftTree(r.main, "master");
		const { f, c } = await started(r);

		await f.call(c, { action: "create", name: "edit" });
		const e = join(r.root, ".worktrees", "repo-edit");
		put(join(e, DRAFTS, "legacy", "spec"), "claims/b/legacy.md", "# §b/legacy\n\nThe branch's word on legacy.\n");
		put(e, "lib/edit.txt", "edit v1\n");
		sh(e, "add", "--", "lib/edit.txt", DRAFTS);
		sh(e, "commit", "-q", "-m", "edit: code and a change to the old draft");
		const edited = await f.call(c, { action: "merge", path: e });
		assert.ok(edited.ok, edited.text);
		assert.deepEqual(draftTree(r.main, "master"), old, "the edit is left out: master's old draft as it was");
		assert.equal(show(r.main, "master", ".sova/spec/claims/b/legacy.md"), null, "never made official");
		assert.equal(show(r.main, "master", "lib/edit.txt"), "edit v1\n", "the code landed");
		assert.match(edited.text, /[Ii]ts change to legacy was left out: old drafts on main are only changed there/);

		await f.call(c, { action: "create", name: "cleanup" });
		const w = join(r.root, ".worktrees", "repo-cleanup");
		sh(w, "rm", "-r", "-q", "--", `${DRAFTS}/legacy`);
		sh(w, "commit", "-q", "-m", "cleanup: the old draft goes");
		const removed = await f.call(c, { action: "merge", path: w });
		assert.ok(removed.ok, removed.text);
		assert.deepEqual(draftTree(r.main, "master"), [], "the removal landed");
		assert.equal(status(r.main), "");
	} finally {
		r.done();
	}
});

test("b1's limit: when another landing changed D's claim after D landed, the edited D is refused, nothing changed", async () => {
	const r = repo();
	try {
		const { f, c } = await started(r);
		const { t } = await branchCommittingDraft(f, c, r, "again");
		const first = await f.call(c, { action: "merge", path: t });
		assert.ok(first.ok, first.text);
		const re = await f.call(c, { action: "attach", path: t });
		assert.ok(re.ok, re.text);
		// Meanwhile master's §b/again moves past what the draft made official.
		put(r.main, ".sova/spec/claims/b/again.md", "# §b/again\n\nThe again feature, as another landing says it.\n");
		sh(r.main, "commit", "-q", "-am", "master: §b/again changed by another landing");
		const before = sh(r.main, "rev-parse", "master");

		editKept(t, "again", "The again feature now does two things.");
		put(t, "lib/again.txt", "again v2\n");
		sh(t, "commit", "-q", "-am", "again: a second thing");
		const head = sh(t, "rev-parse", "HEAD");
		const keptBefore = kept(t, "again");
		const second = await f.call(c, { action: "merge", path: t });
		assert.equal(second.ok, false, `refused: ${second.text}`);
		assert.match(second.text, /§b\/again/, "names the claim");
		assert.equal(sh(r.main, "rev-parse", "master"), before, "master unchanged");
		assert.equal(sh(t, "rev-parse", "HEAD"), head, "the branch unchanged");
		assert.deepEqual(kept(t, "again"), keptBefore, "the kept draft unchanged");
		assert.equal(status(t), "", "the worktree clean");
		assert.match(show(r.main, "master", ".sova/spec/claims/b/again.md") ?? "", /as another landing says it/);
	} finally {
		r.done();
	}
});

test("withoutDocs into master: the drafts are set aside, the code lands, nothing is made official; the draft lands with a later merge", async () => {
	const r = repo();
	try {
		const { f, c } = await started(r);
		const { t, head } = await branchCommittingDraft(f, c, r, "skip");
		const spec = kept(t, "skip", { receipt: false });
		const out = await f.call(c, { action: "merge", path: t, withoutDocs: true });
		assert.ok(out.ok, out.text);
		assertSetAside(t, head, ["skip"]);
		assert.equal(show(r.main, "master", "lib/skip.txt"), "skip v1\n", "the code landed");
		assert.deepEqual(draftTree(r.main, "master"), [], "no draft path on master");
		assert.equal(show(r.main, "master", ".sova/spec/claims/b/skip.md"), null, "nothing made official");
		assert.deepEqual(kept(t, "skip", { receipt: false }), spec, "the draft stays in the folder");
		assert.deepEqual(pendingOf(t, "skip"), ["§b/skip"], "the draft still pending in its folder");
		assert.equal(status(r.main), "");

		moveMaster(r.main);
		const up = catchUp(t, "master");
		assert.equal(up.status, 0, up.out);
		assert.deepEqual(kept(t, "skip", { receipt: false }), spec, "a catch-up keeps it");
		assert.ok((await f.call(c, { action: "attach", path: t })).ok);
		const later = await f.call(c, { action: "merge", path: t });
		assert.ok(later.ok, later.text);
		assert.match(show(r.main, "master", ".sova/spec/claims/b/skip.md") ?? "", /does its one thing/, "the draft landed later");
		assert.deepEqual(draftTree(r.main, "master"), []);
		assert.deepEqual(pendingOf(t, "skip"), []);
		assert.equal(status(t), "");
	} finally {
		r.done();
	}
});

test("the folder busy at the merge (git's index lock): refused, nothing changed", async () => {
	const r = repo();
	try {
		const { f, c } = await started(r);
		const { t, head } = await branchCommittingDraft(f, c, r, "busy");
		const spec = kept(t, "busy");
		const lock = `${sh(t, "rev-parse", "--path-format=absolute", "--git-path", "index")}.lock`;
		writeFileSync(lock, "");
		const before = sh(r.main, "rev-parse", "master");
		const out = await f.call(c, { action: "merge", path: t });
		rmSync(lock);
		assert.equal(out.ok, false, out.text);
		assert.match(out.text, /busy/i, out.text);
		assert.equal(sh(r.main, "rev-parse", "master"), before, "master unchanged");
		assert.equal(sh(t, "rev-parse", "HEAD"), head, "the branch unchanged");
		assert.notEqual(sh(t, "ls-files", "--", `${DRAFTS}/busy`), "", "the draft still tracked");
		assert.deepEqual(kept(t, "busy"), spec, "its files unchanged");
		assert.ok(!existsSync(join(t, DRAFTS, "busy", ".gitignore")), "no ignore file left behind");
		assert.equal(status(t), "", "nothing changed in the folder");
	} finally {
		r.done();
	}
});

test("a project whose main branch is neither master nor main (origin's HEAD names it): the drafts are set aside all the same", async () => {
	const r = repo();
	try {
		sh(r.main, "branch", "-m", "master", "trunk");
		const origin = join(r.root, "origin.git");
		sh(r.root, "init", "-q", "--bare", "-b", "trunk", origin);
		sh(r.main, "remote", "add", "origin", origin);
		sh(r.main, "push", "-q", "-u", "origin", "trunk");
		sh(r.main, "remote", "set-head", "origin", "trunk");
		const { f, c } = await started(r);
		const { t, head } = await branchCommittingDraft(f, c, r, "trunky");
		const out = await f.call(c, { action: "merge", path: t, target: "trunk" });
		assert.ok(out.ok, out.text);
		assertSetAside(t, head, ["trunky"]);
		assert.deepEqual(draftTree(r.main, "trunk"), [], "no draft path on the main branch");
		assert.match(show(r.main, "trunk", ".sova/spec/claims/b/trunky.md") ?? "", /does its one thing/);
	} finally {
		r.done();
	}
});

test("the chat commits in the same instant as the merge's set-aside: refused, nothing changed but the chat's commit", async () => {
	const r = repo();
	try {
		const { f, c } = await started(r);
		const { t, head } = await branchCommittingDraft(f, c, r, "race");
		const spec = kept(t, "race");
		// A hook that commits in the folder, once, while the set-aside writes its private index (set-aside.ts names it
		// `sova-set-aside-*`): between reading HEAD and moving it.
		const marker = join(r.root, "raced");
		const hook = join(sh(r.main, "rev-parse", "--path-format=absolute", "--git-common-dir"), "hooks", "post-index-change");
		mkdirSync(dirname(hook), { recursive: true });
		writeFileSync(
			hook,
			`#!/bin/sh\ncase "$GIT_INDEX_FILE" in *sova-set-aside-*) ;; *) exit 0 ;; esac\n[ -e "${marker}" ] && exit 0\n: > "${marker}"\n(unset GIT_INDEX_FILE; cd "${t}" && echo chat > chat.txt && git add chat.txt && git commit -q -m "chat: same instant") >/dev/null 2>&1\nexit 0\n`,
			{ mode: 0o755 },
		);
		const before = sh(r.main, "rev-parse", "master");
		const out = await f.call(c, { action: "merge", path: t });
		rmSync(hook);
		assert.ok(existsSync(marker), "the race was staged: the chat committed while the set-aside's private index was written");
		assert.equal(out.ok, false, out.text);
		assert.match(out.text, /busy/i, out.text);
		assert.equal(sh(r.main, "rev-parse", "master"), before, "master unchanged");
		assert.equal(sh(t, "log", "-1", "--format=%s"), "chat: same instant", "the branch holds the chat's commit, nothing of Sova's");
		assert.equal(sh(t, "rev-parse", "HEAD^"), head);
		assert.notEqual(sh(t, "ls-files", "--", `${DRAFTS}/race`), "", "the draft still tracked");
		assert.deepEqual(kept(t, "race"), spec, "its files unchanged");
		assert.ok(!existsSync(join(t, DRAFTS, "race", ".gitignore")), "no ignore file left behind");
		assert.equal(status(t), "", "nothing changed in the folder");
	} finally {
		r.done();
	}
});

test("a committed draft edited since, uncommitted: the merge takes it as it is on disk, the edit made official (opus 2)", async () => {
	const r = repo();
	try {
		const { f, c } = await started(r);
		const { t, head } = await branchCommittingDraft(f, c, r, "ed");
		put(join(t, DRAFTS, "ed", "spec"), "claims/b/ed.md", "# §b/ed\n\nThe ed feature, edited uncommitted.\n");
		assert.equal(draftTool(t, "evidence", "ed", "--id", "§b/ed", "--by", "s1", "--verification", "again", "--note", "--write").exit, 0);
		const out = await f.call(c, { action: "merge", path: t });
		assert.ok(out.ok, out.text);
		assertSetAside(t, head, ["ed"]);
		assert.match(show(r.main, "master", ".sova/spec/claims/b/ed.md") ?? "", /edited uncommitted/, "the edit on disk made official");
		assert.match(kept(t, "ed")["spec/claims/b/ed.md"] ?? "", /edited uncommitted/, "and kept in the folder");
		assert.deepEqual(draftTree(r.main, "master"), []);
		assert.equal(status(r.main), "");
	} finally {
		r.done();
	}
});

/** What a chat may keep beside draft `dir`, in each state it can be in, its ignore file with it. */
const BESIDE: Record<string, (dir: string) => void> = {
	"as written": (d) => (put(d, "agreed.md", "- A1. x\n"), put(d, "first-wording/claims/b/x.md", "first\n"), put(d, "reports/worker.md", "# Report: worker\n")),
	"a folder for the list, links to nothing for the wording and reports": (d) => (put(d, "agreed.md/x", "x"), symlinkSync("gone", join(d, "first-wording")), symlinkSync("gone", join(d, "reports"))),
	unreadable: (d) => {
		put(d, "agreed.md", "\0{{");
		put(d, "first-wording/claims/b/x.md", "first\n");
		put(d, "reports/worker.md", "# Report: worker\n");
		chmodSync(join(d, "agreed.md"), 0);
		chmodSync(join(d, "first-wording"), 0);
		chmodSync(join(d, "reports"), 0);
	},
};
const IGNORE = "/agreed.md\n/first-wording/\n/first-wording\n/reports/\n/reports\n/.gitignore\n";
/** The very same entries, never moved, copied or written: inode and times. */
const same = (d: string) => ["agreed.md", "first-wording", "reports"].map((n) => { const s = lstatSync(join(d, n)); return [n, s.ino, s.mode, s.mtimeMs]; });

test("what a chat keeps beside a draft: a refused merge and one taken back leave it untouched, and in any state it stops no merge", async () => {
	for (const [what, beside] of Object.entries(BESIDE)) {
		const r = repo();
		const d = join(r.root, ".worktrees", "repo-kept", DRAFTS, "kept");
		try {
			const { f, c } = await started(r);
			const { t, head } = await branchCommittingDraft(f, c, r, "kept");
			beside(d);
			writeFileSync(join(d, ".gitignore"), IGNORE);
			const was = same(d);
			// Refused by the draft tool, after the set-aside: its note is older than its prose.
			const prose = readFileSync(join(d, "spec/claims/b/kept.md"), "utf8");
			put(d, "spec/claims/b/kept.md", `${prose}\nMore.\n`);
			const no = await f.call(c, { action: "merge", path: t });
			assert.equal(no.ok, false, `${what}: ${no.text}`);
			assert.match(no.text, /§b\/kept/, `${what}: the draft is what doesn't fit`);
			assert.equal(sh(t, "rev-parse", "HEAD"), head, `${what}: the set-aside taken back`);
			assert.deepEqual(same(d), was, `${what}: untouched by the refusal`);
			assert.equal(readFileSync(join(d, ".gitignore"), "utf8"), IGNORE, what);
			assert.equal(readFileSync(join(d, "spec/claims/b/kept.md"), "utf8"), `${prose}\nMore.\n`, `${what}: the draft as it was`);
			put(d, "spec/claims/b/kept.md", prose);
			assert.equal(status(t), "", what);
			const yes = await f.call(c, { action: "merge", path: t });
			assert.ok(yes.ok, `${what}: ${yes.text}`);
			assert.deepEqual(same(d), was, `${what}: untouched by the landing`);
			assert.deepEqual(draftTree(r.main, "master"), [], what);
			assert.equal(status(t), "", what);
		} finally {
			for (const n of ["agreed.md", "first-wording", "reports"]) if (existsSync(join(d, n))) chmodSync(join(d, n), 0o700);
			r.done();
		}
	}
});

test("putBack, by both its ways in (land refuses, the docs commit clashes with master): the draft as it was, the agreed list and first wording byte for byte", async () => {
	for (const way of ["land refuses", "docs clash"] as const) {
		const r = repo();
		try {
			const { f, c } = await started(r);
			const { t, head } = await branchCommittingDraft(f, c, r, "kept");
			const d = join(t, DRAFTS, "kept");
			const bytes: Record<string, Buffer> = { "agreed.md": Buffer.from([0x2d, 0x20, 0x41, 0x31, 0, 0xff, 0x0d, 0x0a]), "first-wording/manifest.json": Buffer.from("{}"), "first-wording/claims/b/kept.md": Buffer.from("# first\r\n"), "reports/worker.md": Buffer.from("# Report\r\n"), "reports/check.md": Buffer.from("checked\n") };
			for (const [n, b] of Object.entries(bytes)) {
				mkdirSync(dirname(join(d, n)), { recursive: true });
				writeFileSync(join(d, n), b);
			}
			writeFileSync(join(d, ".gitignore"), IGNORE);
			if (way === "land refuses") put(d, "spec/claims/b/kept.md", "# §b/kept\n\nReworded after its note.\n");
			else {
				put(r.main, ".sova/spec/claims/b/kept.md", "# §b/kept\n\nAnother landing's words.\n");
				sh(r.main, "add", "-A");
				sh(r.main, "commit", "-q", "-m", "master: §b/kept by another landing");
			}
			const master = sh(r.main, "rev-parse", "master");
			const before = kept(t, "kept");
			const m = await f.call(c, { action: "merge", path: t });
			assert.equal(m.ok, false, `${way}: ${m.text}`);
			assert.match(m.text, way === "docs clash" ? /changed on master since the drafts were made/ : /changed in the draft after its verification note/, way);
			for (const [n, b] of Object.entries(bytes)) assert.ok(readFileSync(join(d, n)).equals(b), `${way}: ${n}`);
			assert.deepEqual(kept(t, "kept"), before, `${way}: every file of the folder`);
			assert.equal(readFileSync(join(d, ".gitignore"), "utf8"), IGNORE, way);
			assert.deepEqual([sh(t, "rev-parse", "HEAD"), sh(r.main, "rev-parse", "master")], [head, master], way);
		} finally {
			r.done();
		}
	}
});

test("a draft carried into a new worktree takes along what a chat keeps beside it; one that can't be copied stops nothing", async () => {
	for (const [what, beside] of Object.entries(BESIDE)) {
		const r = repo();
		const d = join(r.main, DRAFTS, "told");
		try {
			const id = draft(r.main, "told");
			const file = join(d, "spec/manifest.json");
			const m = JSON.parse(readFileSync(file, "utf8"));
			m.claims[id].agreed = { by: "the user", at: "2026-12-23", source: "session s1" };
			writeFileSync(file, JSON.stringify(m, null, 2) + "\n");
			beside(d);
			const to = join(r.root, "wt");
			sh(r.main, "worktree", "add", "-q", "-b", "feat", to);
			assert.deepEqual(await carryAgreedDrafts(runGit, { from: r.main, to }), ["told"], what);
			const got = readdirSync(join(to, DRAFTS, "told")).filter((n) => ["agreed.md", "first-wording", "draft.json"].includes(n)).sort();
			assert.deepEqual(got, what === "unreadable" ? ["draft.json"] : ["agreed.md", "draft.json", "first-wording"], what);
			if (what === "as written") assert.equal(readFileSync(join(to, DRAFTS, "told", "agreed.md"), "utf8"), "- A1. x\n");
		} finally {
			for (const n of ["agreed.md", "first-wording", "reports"]) if (existsSync(join(d, n))) chmodSync(join(d, n), 0o700);
			r.done();
		}
	}
});

test("a folder holding only what a chat keeps beside a draft is no draft to the merge: nothing made official, nothing said of it, and it stays", async () => {
	const r = repo();
	try {
		const { f, c } = await started(r);
		await f.call(c, { action: "create", name: "alone" });
		const t = join(r.root, ".worktrees", "repo-alone");
		const d = join(t, DRAFTS, "alone");
		BESIDE["as written"]!(d);
		writeFileSync(join(d, ".gitignore"), IGNORE);
		const was = same(d);
		put(t, "lib/top.txt", "top v2\n");
		sh(t, "commit", "-q", "-am", "top: code only");
		const head = sh(t, "rev-parse", "HEAD");
		const m = await f.call(c, { action: "merge", path: t });
		assert.ok(m.ok, m.text);
		assert.match(m.text, /^Merged feat\/alone into master at \w+, 1 commit, \+1 −1 \(fast-forward\)\.\nThis session's worktrees:/, "the answer of a merge with no draft");
		assert.equal(sh(t, "rev-parse", "HEAD"), head, "no docs commit, no set-aside");
		assert.equal(show(r.main, "master", "lib/top.txt"), "top v2\n");
		assert.deepEqual(same(d), was);
		assert.equal(status(t), "");
	} finally {
		r.done();
	}
});

test("an agreed list, first wording and reports beside a committed draft never count as uncommitted: done is taken with no ignore file, untracked, tracked, staged or modified", async () => {
	for (const state of ["untracked", "tracked-clean", "modified-tracked", "staged"] as const) {
		const r = repo();
		try {
			const f = fakePi();
			let asked = 0;
			worktrees(f.pi, { mark: async () => (asked++, { ok: true, state: "ready", text: "Marked." }) });
			const c = f.ctx(r.main);
			await f.fire("session_start", c);
			await f.call(c, { action: "create", name: "kept" });
			const t = join(r.root, ".worktrees", "repo-kept");
			draft(t, "kept");
			sh(t, "add", "--", ...["draft.json", "base", "spec"].map((n) => `${DRAFTS}/kept/${n}`));
			sh(t, "commit", "-q", "-m", "kept: its draft");
			put(t, `${DRAFTS}/kept/agreed.md`, "- A1. x\n");
			put(t, `${DRAFTS}/kept/first-wording/claims/b/kept.md`, "first\n");
			put(t, `${DRAFTS}/kept/reports/check.md`, "checked\n");
			put(t, `${DRAFTS}/kept/reports/worker.md`, "# Report\n");
			if (state === "tracked-clean" || state === "modified-tracked") {
				sh(t, "add", "--", `${DRAFTS}/kept/agreed.md`, `${DRAFTS}/kept/first-wording`, `${DRAFTS}/kept/reports`);
				sh(t, "commit", "-q", "-m", "kept: its kept files");
				if (state === "modified-tracked") put(t, `${DRAFTS}/kept/agreed.md`, "- A1. changed\n");
			} else if (state === "staged") {
				sh(t, "add", "--", `${DRAFTS}/kept/agreed.md`, `${DRAFTS}/kept/first-wording`, `${DRAFTS}/kept/reports`);
			}
			const yes = await f.call(c, { action: "done", path: "feat/kept" });
			assert.ok(yes.ok, `${state}: ${yes.text}`);
			assert.equal(asked, 1, state);
			assert.equal(readFileSync(join(t, DRAFTS, "kept", "reports/check.md"), "utf8"), "checked\n", state);
			assert.equal(readFileSync(join(t, DRAFTS, "kept", "first-wording/claims/b/kept.md"), "utf8"), "first\n", state);
			assert.ok(readFileSync(join(t, DRAFTS, "kept", "agreed.md"), "utf8").startsWith("- A1."), state);
		} finally {
			r.done();
		}
	}
});

test("first-wording --write still writes Git's ignore file without changing what Sova counts as uncommitted", async () => {
	const r = repo();
	try {
		const f = fakePi();
		let asked = 0;
		worktrees(f.pi, { mark: async () => (asked++, { ok: true, state: "ready", text: "Marked." }) });
		const c = f.ctx(r.main);
		await f.fire("session_start", c);
		await f.call(c, { action: "create", name: "kept" });
		const t = join(r.root, ".worktrees", "repo-kept");
		draft(t, "kept");
		sh(t, "add", "--", ...["draft.json", "base", "spec"].map((n) => `${DRAFTS}/kept/${n}`));
		sh(t, "commit", "-q", "-m", "kept: its draft");
		put(t, `${DRAFTS}/kept/agreed.md`, "- A1. x\n");
		put(t, `${DRAFTS}/kept/reports/check.md`, "checked\n");
		const yes = await f.call(c, { action: "done", path: "feat/kept" });
		assert.ok(yes.ok, yes.text);
		assert.equal(asked, 1);
		const run = draftTool(t, "first-wording", "kept", "--write");
		assert.equal(run.exit, 0, JSON.stringify(run));
		assert.match(run.localRule ?? "", /\.gitignore$/);
		assert.match(readFileSync(join(t, DRAFTS, "kept", ".gitignore"), "utf8"), /^\/agreed\.md$/m);
		assert.equal(status(t), "", "Git shows none of them");
	} finally {
		r.done();
	}
});
