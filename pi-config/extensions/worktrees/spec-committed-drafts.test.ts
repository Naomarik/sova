// Run through tests/run.mjs (pi imports resolve from the installed package).
// Drafts kept in git (al_1): a project with no ignore rule for `.sova/spec/drafts/`, a branch that commits its drafts,
// merged by the worktree tool (no merge queue). Only the branch's own drafts are made official; no draft folder of the
// branch reaches the target; drafts the target already carries stay exactly as they are and are never made official
// (nor stop the merge when they don't fit); a draft-only conflict never stops it (b1). Asserted on the landed tree.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import worktrees from "./index.ts";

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

/** Draft paths in the commits Sova added on the branch since the chat's own `head` (its docs commit): none, a6. */
const sovaDraftPaths = (t: string, head: string) => sh(t, "diff", "--name-only", head, "HEAD", "--", DRAFTS).split("\n").filter(Boolean);

async function started(r: ReturnType<typeof repo>) {
	const f = fakePi();
	worktrees(f.pi);
	const c = f.ctx(r.main);
	await f.fire("session_start", c);
	return { f, c };
}

test("drafts committed on the branch: made official by the merge, no draft path reaches master, nothing left dirty", async () => {
	const r = repo();
	try {
		const { f, c } = await started(r);
		const { t, id, head } = await branchCommittingDraft(f, c, r, "kept");
		const before = sh(r.main, "rev-parse", "master");
		const out = await f.call(c, { action: "merge", path: t });
		assert.ok(out.ok, out.text);
		assert.notEqual(sh(r.main, "rev-parse", "master"), before);
		assert.match(show(r.main, "master", ".sova/spec/claims/b/kept.md") ?? "", /does its one thing/, `${id} official on master`);
		assert.equal(show(r.main, "master", "lib/kept.txt"), "kept v1\n", "the code landed");
		assert.deepEqual(draftTree(r.main, "master"), [], "no draft path on master");
		assert.ok(existsSync(join(t, DRAFTS, "kept", "draft.json")), "q3: the draft stays in the branch folder");
		assert.deepEqual(pendingOf(t, "kept"), [], "it reads landed there");
		assert.equal(status(t), "", "the worktree is left with nothing uncommitted");
		assert.deepEqual(sovaDraftPaths(t, head), [], "a6: no receipt in any commit Sova made on the branch");
		assert.equal(status(r.main), "", "master's checkout clean, no draft in it");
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
		const { t } = await branchCommittingDraft(f, c, r, "fresh");
		const out = await f.call(c, { action: "merge", path: t });
		assert.ok(out.ok, out.text);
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

test("b1: a branch that merged draft D commits an edit to D and a code change: the next merge lands, not a conflict", async () => {
	const r = repo();
	try {
		const { f, c } = await started(r);
		const { t } = await branchCommittingDraft(f, c, r, "again");
		const first = await f.call(c, { action: "merge", path: t });
		assert.ok(first.ok, first.text);
		assert.deepEqual(draftTree(r.main, "master"), []);
		// The merged worktree is tracked again for the next merge (the tool merges only an active one).
		const re = await f.call(c, { action: "attach", path: t });
		assert.ok(re.ok, re.text);

		put(join(t, DRAFTS, "again", "spec"), "claims/b/again.md", "# §b/again\n\nThe again feature now does two things.\n");
		assert.equal(draftTool(t, "evidence", "again", "--id", "§b/again", "--by", "s1", "--verification", "ran it again", "--note", "--write").exit, 0);
		put(t, "lib/again.txt", "again v2\n");
		sh(t, "add", "--", "lib/again.txt", DRAFTS);
		sh(t, "commit", "-q", "-m", "again: a second thing");
		const mine = sh(t, "rev-parse", "HEAD");
		const second = await f.call(c, { action: "merge", path: t });
		assert.ok(second.ok, second.text);
		assert.deepEqual(sovaDraftPaths(t, mine), [], "a6: no receipt in any commit Sova made on the branch");
		assert.doesNotMatch(second.text, /conflict/i);
		assert.match(second.text, /made official first/, "the second merge made a docs commit");
		const docs = sh(t, "rev-parse", "HEAD");
		assert.notEqual(docs, mine, "the docs commit sits on the branch");
		assert.equal(show(r.main, "master", ".sova/spec/claims/b/again.md"), show(t, docs, ".sova/spec/claims/b/again.md"), "master holds the docs commit's claim");
		// a6: the receipt is kept in the worktree's own git dir, the tracked draft.json as committed.
		const store = JSON.parse(readFileSync(join(sh(t, "rev-parse", "--absolute-git-dir"), "sova", "landed-drafts.json"), "utf8"));
		assert.equal(store.drafts?.again?.promotions?.length, 2, `two landings recorded: ${JSON.stringify(store)}`);
		assert.equal(spawnSync("git", ["diff", "--quiet", "HEAD", "--", `${DRAFTS}/again/draft.json`], { cwd: t, env: env() }).status, 0, "draft.json as committed");
		assert.match(show(r.main, "master", ".sova/spec/claims/b/again.md") ?? "", /now does two things/, "the edit made official");
		assert.equal(show(r.main, "master", "lib/again.txt"), "again v2\n", "the code change landed");
		assert.deepEqual(draftTree(r.main, "master"), [], "still no draft path on master");
		assert.deepEqual(pendingOf(t, "again"), []);
		assert.equal(status(t), "");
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

		put(join(t, DRAFTS, "again", "spec"), "claims/b/again.md", "# §b/again\n\nThe again feature now does two things.\n");
		assert.equal(draftTool(t, "evidence", "again", "--id", "§b/again", "--by", "s1", "--verification", "ran it again", "--note", "--write").exit, 0);
		put(t, "lib/again.txt", "again v2\n");
		sh(t, "add", "--", "lib/again.txt", DRAFTS);
		sh(t, "commit", "-q", "-m", "again: a second thing");
		const head = sh(t, "rev-parse", "HEAD");
		const second = await f.call(c, { action: "merge", path: t });
		assert.equal(second.ok, false, `refused: ${second.text}`);
		assert.match(second.text, /§b\/again/, "names the claim");
		assert.equal(sh(r.main, "rev-parse", "master"), before, "master unchanged");
		assert.equal(sh(t, "rev-parse", "HEAD"), head, "the branch unchanged");
		assert.equal(status(t), "", "the worktree clean");
		assert.match(show(r.main, "master", ".sova/spec/claims/b/again.md") ?? "", /as another landing says it/);
	} finally {
		r.done();
	}
});

test("withoutDocs into master: the code lands, the branch's committed drafts still don't, and nothing is made official", async () => {
	const r = repo();
	try {
		const { f, c } = await started(r);
		const { t } = await branchCommittingDraft(f, c, r, "skip");
		const out = await f.call(c, { action: "merge", path: t, withoutDocs: true });
		assert.ok(out.ok, out.text);
		assert.equal(show(r.main, "master", "lib/skip.txt"), "skip v1\n", "the code landed");
		assert.deepEqual(draftTree(r.main, "master"), [], "no draft path on master");
		assert.equal(show(r.main, "master", ".sova/spec/claims/b/skip.md"), null, "nothing made official");
		assert.deepEqual(pendingOf(t, "skip"), ["§b/skip"], "the draft still pending in its folder");
		assert.equal(status(t), "");
		assert.equal(status(r.main), "");
	} finally {
		r.done();
	}
});
