// Run through tests/run.mjs (pi imports resolve from the installed package).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import worktrees, { queueServes, SETUP_BRANCH_REFUSED, SETUP_UNCONFIRMED, WORKTREE_DESCRIPTION, WORKTREE_GUIDELINES } from "./index.ts";
import { SLIM_TOOLS_FLAG } from "../mode/slim-tools.ts";
import { runGit } from "./git.ts";
import { restoreActive, WORKTREE_MERGE_MESSAGE, WORKTREES_ENTRY_TYPE, WORKTREES_STATE_EVENT } from "./state.ts";

// A run from inside a chat inherits these; each test says for itself which kind of chat it is.
delete process.env.SOVA_CHAT_STATE_ROOT;
delete process.env.SOVA_CHAT_SOCK;

const sh = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function repo() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "worktrees-ext-")));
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

/** Just enough of ExtensionAPI: handlers, the bus, the tool, entries and messages. */
function fakePi(sessionId = "s1") {
	const handlers = new Map<string, ((e: unknown, ctx: unknown) => unknown)[]>();
	const bus = new Map<string, ((d: unknown) => void)[]>();
	const entries: { type: string; customType: string; data: unknown }[] = [];
	const messages: { customType: string; content: unknown; details: unknown; options: unknown }[] = [];
	const events: unknown[] = [];
	let tool: any;
	let confirmAnswer = true;
	const confirms: string[] = [];
	const pi: any = {
		on: (name: string, fn: any) => handlers.set(name, [...(handlers.get(name) ?? []), fn]),
		events: {
			on: (name: string, fn: any) => bus.set(name, [...(bus.get(name) ?? []), fn]),
			emit: (name: string, data: unknown) => {
				if (name === WORKTREES_STATE_EVENT) events.push(data);
				for (const fn of bus.get(name) ?? []) fn(data);
			},
		},
		registerTool: (t: any) => (tool = t),
		registerMessageRenderer: () => {},
		appendEntry: (customType: string, data: unknown) => entries.push({ type: "custom", customType, data: structuredClone(data) }),
		sendMessage: (m: any, options: unknown) => messages.push({ ...m, options }),
	};
	const ctx = (cwd: string, hasUI = true): any => ({
		cwd,
		hasUI,
		sessionManager: { getSessionId: () => sessionId, getBranch: () => entries },
		ui: { confirm: async (title: string) => (confirms.push(title), confirmAnswer) },
	});
	const fire = async (name: string, c: unknown) => {
		for (const fn of handlers.get(name) ?? []) await fn({ type: name }, c);
	};
	const call = (c: unknown, params: Record<string, unknown>) => tool.execute("t1", params, undefined, undefined, c);
	return { pi, ctx, fire, call, entries, messages, events, confirms, setConfirm: (v: boolean) => (confirmAnswer = v), emit: pi.events.emit };
}

test("one form, whatever the slim-tools flag: the actions alone in the description, the rules said once in its guidelines", async () => {
	const r = repo();
	try {
		for (const flag of [undefined, "off", "fold"]) {
			const f = fakePi();
			const declared: any[] = [];
			const register = f.pi.registerTool;
			f.pi.registerTool = (t: any) => (declared.push(t), register(t));
			f.pi.registerFlag = () => {};
			f.pi.getFlag = (name: string) => (name === SLIM_TOOLS_FLAG ? flag : undefined);
			worktrees(f.pi);
			await f.fire("session_start", f.ctx(r.main));
			assert.equal(declared.length, 1, `${flag}: registered once, at load`);
			const [tool] = declared;
			assert.equal(tool.description, WORKTREE_DESCRIPTION);
			assert.deepEqual(tool.promptGuidelines, WORKTREE_GUIDELINES);
			// What the short description leaves out is in the guidelines (where to merge, when to land, when to mark done and
			// take it back, where workers start, the merge thread's question).
			for (const rule of [/only as this turn's Sova landing note/, /"land it", "merge it"/, /call worktree done on it before you tell the user/, /call worktree undone at once/, /workers may only start in this session's cwd or inside a worktree the session tracks/, /merge thread needs the user/])
				assert.ok(!rule.test(tool.description) && tool.promptGuidelines.some((g: string) => rule.test(g)), String(rule));
			assert.deepEqual(Object.keys(tool.parameters.properties), ["action", "name", "base", "path", "unchecked", "paths", "order", "target", "withoutDocs"]);
			assert.ok(!JSON.stringify(tool.parameters).includes('"~'), "no TypeBox marker in the declaration");
		}
	} finally {
		r.done();
	}
});

test("create, attach, detach record whole snapshots; the bus hears the active set", async () => {
	const r = repo();
	try {
		const f = fakePi();
		worktrees(f.pi);
		const c = f.ctx(r.main);
		await f.fire("session_start", c);
		await f.call(c, { action: "create", name: "a" });
		const a = join(r.root, ".worktrees", "repo-a");
		sh(r.main, "worktree", "add", "-q", "-b", "feat/b", join(r.root, "other-b"));
		const b = join(r.root, "other-b");
		await f.call(c, { action: "attach", path: b });
		assert.deepEqual(restoreActive(f.entries)?.trees.map((t) => [t.path, t.status, t.how, t.session]), [
			[a, "active", "created", "s1"],
			[b, "active", "attached", "s1"],
		]);
		assert.deepEqual((f.events.at(-1) as { active: string[] }).active, [a, b]);
		const out = await f.call(c, { action: "detach", path: "feat/a" });
		assert.match(out.content[0].text, /Detached .*repo-a; nothing on disk was touched/);
		assert.deepEqual(Object.fromEntries(restoreActive(f.entries)!.trees.map((t) => [t.path, t.status])), { [a]: "dropped", [b]: "active" });
		assert.deepEqual((f.events.at(-1) as { active: string[] }).active, [b]);
		// A subdirectory is refused; nothing is appended.
		const n = f.entries.length;
		mkdirSync(join(b, "sub"));
		await assert.rejects(f.call(c, { action: "attach", path: join(b, "sub") }), /inside the worktree/);
		assert.equal(f.entries.length, n);
		// A fork (another session id reading the same entries) sees them as shared.
		const g = fakePi("s2");
		worktrees(g.pi);
		g.entries.push(...f.entries);
		await g.fire("session_start", g.ctx(r.main));
		const listed = await g.call(g.ctx(r.main), { action: "list" });
		assert.match(listed.content[0].text, /shared with session s1/);
	} finally {
		r.done();
	}
});

test("with the sandbox on, create and attach ask first; declined or unanswerable changes nothing", async () => {
	const r = repo();
	try {
		const f = fakePi();
		worktrees(f.pi);
		await f.fire("session_start", f.ctx(r.main));
		f.emit("sandbox:state", { version: 1, on: true });
		f.setConfirm(false);
		await assert.rejects(f.call(f.ctx(r.main), { action: "create", name: "no" }), /declined/);
		await assert.rejects(f.call(f.ctx(r.main, false), { action: "create", name: "no" }), /no one to ask/);
		assert.equal(f.entries.length, 0);
		assert.equal(sh(r.main, "branch", "--list", "feat/no"), "");
		f.setConfirm(true);
		await f.call(f.ctx(r.main), { action: "create", name: "yes" });
		assert.deepEqual(f.confirms, ["Create a worktree?", "Create a worktree?"]);
		assert.equal(restoreActive(f.entries)?.trees.length, 1);
		// Off: no question.
		f.emit("sandbox:state", { version: 1, on: false });
		await f.call(f.ctx(r.main), { action: "create", name: "free" });
		assert.equal(f.confirms.length, 2);
	} finally {
		r.done();
	}
});

test("under Sova, worktree merge into the branch others land into is refused (the merge queue lands it); into another branch it merges", async () => {
	const r = repo();
	try {
		const f = fakePi();
		worktrees(f.pi, { mergeQueue: true });
		const c = f.ctx(r.main);
		await f.fire("session_start", c);
		await f.call(c, { action: "create", name: "q" });
		const t = join(r.root, ".worktrees", "repo-q");
		writeFileSync(join(t, "q.txt"), "q\n");
		sh(t, "add", "q.txt");
		sh(t, "commit", "-q", "-m", "q");
		const before = sh(r.main, "rev-parse", "master");
		await assert.rejects(f.call(c, { action: "merge", path: t }), /master is the branch others land into: branches reach it only through Sova's merge queue/);
		await assert.rejects(f.call(c, { action: "merge", path: t, target: "master" }), /only through Sova's merge queue/);
		assert.equal(sh(r.main, "rev-parse", "master"), before);
		assert.equal(f.messages.length, 0);
		sh(r.main, "branch", "side");
		const out = await f.call(c, { action: "merge", path: t, target: "side" });
		assert.match(out.content[0].text, /^Merged feat\/q into side/);
	} finally {
		r.done();
	}
});

test("a merge into another branch first asks whether the worktree's drafts may be official there; into the default branch, without them, or with none there it doesn't", async () => {
	const r = repo();
	try {
		const f = fakePi(), asked: string[] = [], landed: string[] = [];
		let error = "nobody reviewed them.";
		worktrees(f.pi, { mergeQueue: false, docs: async (_git, req) => (landed.push(req.target!), { state: "none" }) as never, mark: async (q) => (asked.push(`${q.action} ${q.branch}`), error ? { ok: false, error } : { ok: true, state: "official", text: "" }) });
		const c = f.ctx(r.main), t = join(r.root, ".worktrees", "repo-q"), commits = (name: string) => { writeFileSync(join(t, name), "q\n"); sh(t, "add", name); sh(t, "commit", "-q", "-m", name); };
		await f.fire("session_start", c);
		await f.call(c, { action: "create", name: "q" });
		sh(r.main, "branch", "side");
		// A merged worktree has to be taken up again before its next merge.
		const into = async (target: string, more: object = {}) => { await f.call(c, { action: "attach", path: t }); return f.call(c, { action: "merge", path: t, target, ...more }); };
		commits("none.txt");
		await into("side");
		assert.deepEqual(asked, [], "no draft");
		mkdirSync(join(t, ".sova/spec/drafts/mine"), { recursive: true });
		writeFileSync(join(t, ".sova/spec/drafts/mine/draft.json"), "{}");
		commits("one.txt");
		const side = sh(r.main, "rev-parse", "side"), docs = landed.length;
		await assert.rejects(into("side"), /^Error: Nothing was merged: nobody reviewed them\.$/);
		assert.deepEqual([asked, sh(r.main, "rev-parse", "side"), landed.length], [["official feat/q"], side, docs], "nothing was made official or merged");
		await into("side", { withoutDocs: true });
		await into("master");
		assert.equal(asked.length, 1);
		error = "";
		commits("two.txt");
		await into("side");
		assert.deepEqual([asked.length, landed.at(-1)], [2, "side"]);
	} finally {
		r.done();
	}
});

test("under Sova, merge into the merge queue's declared target (merge.target, not master) is refused too; with no declaration it merges", async () => {
	const r = repo();
	try {
		sh(r.main, "branch", "release");
		sh(r.main, "branch", "other");
		mkdirSync(join(r.main, ".sova"));
		writeFileSync(join(r.main, ".sova", "project.json"), JSON.stringify({ version: 1, merge: { target: "release", checks: "none" } }));
		sh(r.main, "add", ".sova/project.json");
		sh(r.main, "commit", "-q", "-m", "declare release");
		const f = fakePi();
		worktrees(f.pi, { mergeQueue: true });
		const c = f.ctx(r.main);
		await f.fire("session_start", c);
		await f.call(c, { action: "create", name: "d" });
		const t = join(r.root, ".worktrees", "repo-d");
		writeFileSync(join(t, "d.txt"), "d\n");
		sh(t, "add", "d.txt");
		sh(t, "commit", "-q", "-m", "d");
		const before = sh(r.main, "rev-parse", "release");
		await assert.rejects(f.call(c, { action: "merge", path: t, target: "release" }), /release is the branch others land into: branches reach it only through Sova's merge queue/);
		assert.equal(sh(r.main, "rev-parse", "release"), before, "nothing merged");
		const out = await f.call(c, { action: "merge", path: t, target: "other" });
		assert.match(out.content[0].text, /^Merged feat\/d into other/);
	} finally {
		r.done();
	}
});

test("worktree merge records the merge and sends the card; a plain-git merge in a turn is detected after it", async () => {
	const r = repo();
	try {
		const f = fakePi();
		worktrees(f.pi);
		const c = f.ctx(r.main);
		await f.fire("session_start", c);
		await f.call(c, { action: "create", name: "tool" });
		await f.call(c, { action: "create", name: "plain" });
		const t = join(r.root, ".worktrees", "repo-tool");
		const p = join(r.root, ".worktrees", "repo-plain");
		writeFileSync(join(t, "t.txt"), "t\n");
		sh(t, "add", "t.txt");
		sh(t, "commit", "-q", "-m", "t");
		const out = await f.call(c, { action: "merge", path: t });
		assert.match(out.content[0].text, /^Merged feat\/tool into master at [0-9a-f]{7}, 1 commit, \+1 −0 \(fast-forward\)/);
		assert.equal(f.messages.length, 1);
		assert.equal(f.messages[0]!.customType, WORKTREE_MERGE_MESSAGE);
		assert.deepEqual(f.messages[0]!.options, { triggerTurn: false });
		assert.equal((f.messages[0]!.details as { how: string }).how, "tool");
		const merged = restoreActive(f.entries)!.trees.find((x) => x.path === t)!;
		assert.equal(merged.status, "merged");
		assert.equal(merged.merge?.sha, sh(r.main, "rev-parse", "master"));

		// A turn: the agent commits on feat/plain and merges it with plain git.
		await f.fire("agent_start", c);
		writeFileSync(join(p, "p.txt"), "p\nq\n");
		sh(p, "add", "p.txt");
		sh(p, "commit", "-q", "-m", "p");
		sh(r.main, "merge", "-q", "--no-edit", "--no-ff", "feat/plain");
		await f.fire("agent_settled", c);
		assert.equal(f.messages.length, 2);
		const d = f.messages[1]!.details as Record<string, unknown>;
		assert.deepEqual([d.branch, d.target, d.commits, d.added, d.removed, d.fastForward, d.how], ["feat/plain", "master", 1, 2, 0, false, "detected"]);
		assert.equal(f.messages[1]!.content, `Merged feat/plain into master at ${sh(r.main, "rev-parse", "--short=7", "master")}, 1 commit, +2 −0`);
		assert.equal(restoreActive(f.entries)!.trees.find((x) => x.path === p)!.merge?.how, "detected");
		// A turn that merges nothing records nothing; nor does one whose empty branch only takes master in.
		await f.call(c, { action: "create", name: "empty" });
		const e = join(r.root, ".worktrees", "repo-empty");
		sh(r.main, "commit", "-q", "--allow-empty", "-m", "someone else's");
		await f.fire("agent_start", c);
		sh(e, "merge", "-q", "master");
		await f.fire("agent_settled", c);
		assert.equal(f.messages.length, 2);
		assert.equal(restoreActive(f.entries)!.trees.find((x) => x.path === e)!.status, "active");
		// Its first real commit, landed in a later turn, is detected as any other.
		await f.fire("agent_start", c);
		sh(e, "commit", "-q", "--allow-empty", "-m", "its own");
		sh(r.main, "merge", "-q", "feat/empty");
		await f.fire("agent_settled", c);
		assert.equal((f.messages[2]!.details as { branch: string }).branch, "feat/empty");
		// An empty branch whose reflog expires during a turn: it was in master at this commit before, so nothing landed.
		await f.call(c, { action: "create", name: "idle" });
		const i = join(r.root, ".worktrees", "repo-idle");
		sh(r.main, "commit", "-q", "--allow-empty", "-m", "more of someone else's");
		sh(i, "merge", "-q", "master");
		await f.fire("agent_start", c);
		sh(i, "reflog", "expire", "--expire=all", "refs/heads/feat/idle");
		await f.fire("agent_settled", c);
		assert.equal(f.messages.length, 3);
		assert.equal(restoreActive(f.entries)!.trees.find((x) => x.path === i)!.status, "active");
	} finally {
		r.done();
	}
});

test("branches merged into an integration branch that the tool then merges each get their own detected card", async () => {
	const r = repo();
	try {
		const f = fakePi();
		worktrees(f.pi);
		const c = f.ctx(r.main);
		await f.fire("session_start", c);
		for (const name of ["a", "b", "i"]) await f.call(c, { action: "create", name });
		const [a, b, i] = ["a", "b", "i"].map((n) => join(r.root, ".worktrees", `repo-${n}`)) as [string, string, string];
		const before = sh(r.main, "rev-parse", "master");
		await f.fire("agent_start", c);
		writeFileSync(join(a, "a2.txt"), "a\n");
		sh(a, "add", "a2.txt");
		sh(a, "commit", "-q", "-m", "a");
		writeFileSync(join(b, "b.txt"), "b\nb\nb\n");
		sh(b, "add", "b.txt");
		sh(b, "commit", "-q", "-m", "b");
		sh(i, "merge", "-q", "--no-edit", "--no-ff", "feat/a");
		const ma = sh(i, "rev-parse", "HEAD");
		sh(i, "merge", "-q", "--no-edit", "--no-ff", "feat/b");
		const mb = sh(i, "rev-parse", "HEAD");
		await f.call(c, { action: "merge", path: i });
		await f.fire("agent_settled", c);
		const cards = f.messages.map((m) => m.details as Record<string, unknown>);
		assert.deepEqual(
			cards.map((d) => [d.branch, d.sha, d.commits, d.added, d.removed, d.fastForward, d.how]),
			[
				["feat/i", mb, 4, 4, 0, true, "tool"],
				["feat/a", ma, 1, 1, 0, false, "detected"],
				["feat/b", mb, 1, 3, 0, false, "detected"],
			],
		);
		assert.equal(sh(r.main, "rev-parse", "master"), mb);
		assert.notEqual(before, mb);
		// The pane's record and the model's line name the same commit as the card.
		const trees = restoreActive(f.entries)!.trees;
		assert.equal(trees.find((x) => x.path === a)!.merge?.sha, ma);
		assert.equal(trees.find((x) => x.path === b)!.merge?.sha, mb);
		assert.equal(f.messages[1]!.content, `Merged feat/a into master at ${ma.slice(0, 7)}, 1 commit, +1 −0`);
	} finally {
		r.done();
	}
});

test("a merge made outside this session's turns gets no card", async () => {
	const r = repo();
	try {
		const f = fakePi();
		worktrees(f.pi);
		const c = f.ctx(r.main);
		await f.fire("session_start", c);
		await f.call(c, { action: "create", name: "x" });
		const x = join(r.root, ".worktrees", "repo-x");
		writeFileSync(join(x, "x.txt"), "x\n");
		sh(x, "add", "x.txt");
		sh(x, "commit", "-q", "-m", "x");
		// Merged by someone else between turns: the next turn starts with it already merged.
		sh(r.main, "merge", "-q", "--no-edit", "feat/x");
		await f.fire("agent_start", c);
		await f.fire("agent_settled", c);
		assert.equal(f.messages.length, 0);
		assert.equal(restoreActive(f.entries)!.trees[0]!.status, "active");
	} finally {
		r.done();
	}
});

test("in a spec project the warnings are said once: a tool merge's answer (its card is the merge line), a detected merge's message", async () => {
	const r = repo();
	try {
		const seen: unknown[] = [];
		const calls: unknown[] = [];
		const f = fakePi();
		f.pi.events.on("worktrees:merged", (d: unknown) => seen.push(d));
		const draft = { text: "draft d has 1 unpromoted record (§a/b): promote what shipped", key: "d§a/b" };
		let warnings = [draft, { text: "1 changed file no claim maps (x.txt): spec any whose change a user sees" }];
		worktrees(f.pi, { specReport: async (_git, req) => (calls.push(req), { warnings }) });
		const c = f.ctx(r.main);
		await f.fire("session_start", c);
		await f.call(c, { action: "create", name: "s" });
		await f.call(c, { action: "create", name: "p" });
		const t = join(r.root, ".worktrees", "repo-s");
		const p = join(r.root, ".worktrees", "repo-p");
		const before = sh(r.main, "rev-parse", "master");
		writeFileSync(join(t, "s.txt"), "s\n");
		sh(t, "add", "s.txt");
		sh(t, "commit", "-q", "-m", "s");
		const out = await f.call(c, { action: "merge", path: t });
		const tip = sh(r.main, "rev-parse", "master");
		assert.deepEqual(calls, [{ path: t, branch: "feat/s", before, after: tip, branchSha: tip, onDefault: true }], "into master, the default branch (q14)");
		assert.match(out.content[0].text, /\(fast-forward\)\.\nSpec warning: draft d has 1 unpromoted record \(§a\/b\): promote what shipped\nSpec warning: 1 changed file no claim maps \(x\.txt\): spec any whose change a user sees\n/);
		assert.doesNotMatch(out.content[0].text, /Foreign §|last line|Plumbing|Deferred/);
		assert.equal(f.messages[0]!.content, `Merged feat/s into master at ${tip.slice(0, 7)}, 1 commit, +1 −0`, "the card's message is the merge line alone");
		assert.deepEqual(Object.keys(f.messages[0]!.details as object).sort(), ["added", "branch", "commits", "fastForward", "how", "path", "removed", "sha", "target", "version"], "the card's details are unchanged");

		// A merge seen after a turn: its message carries the warnings, the draft already said left out.
		await f.fire("agent_start", c);
		writeFileSync(join(p, "p.txt"), "p\n");
		sh(p, "add", "p.txt");
		sh(p, "commit", "-q", "-m", "p");
		sh(r.main, "merge", "-q", "--no-edit", "--no-ff", "feat/p");
		await f.fire("agent_settled", c);
		assert.equal(f.messages.length, 2);
		assert.equal(f.messages[1]!.content, `Merged feat/p into master at ${sh(r.main, "rev-parse", "--short=7", "master")}, 1 commit, +1 −0\nSpec warning: 1 changed file no claim maps (x.txt): spec any whose change a user sees`);

		// Its pending § changed: said again.
		warnings = [{ ...draft, key: "d§a/b,§a/c" }];
		await f.call(c, { action: "create", name: "q" });
		const q = join(r.root, ".worktrees", "repo-q");
		writeFileSync(join(q, "q.txt"), "q\n");
		sh(q, "add", "q.txt");
		sh(q, "commit", "-q", "-m", "q");
		const again = await f.call(c, { action: "merge", path: q });
		assert.match(again.content[0].text, /\nSpec warning: draft d has 1 unpromoted record/);
		assert.deepEqual(seen, [], "no merge event on the bus");
	} finally {
		r.done();
	}
});

test("outside Sova's merge queue, merge brings a branch into master at once, with no go-ahead recorded; a retired mainMerges switch left in the repo changes nothing", async () => {
	const r = repo();
	try {
		// The retired switch, as master may still hold it: it does nothing.
		mkdirSync(join(r.main, ".sova"));
		writeFileSync(join(r.main, ".sova", "offers.json"), JSON.stringify({ version: 1, mainMerges: "go-ahead", offers: {} }));
		sh(r.main, "add", ".sova/offers.json");
		sh(r.main, "commit", "-q", "-m", "leftover switch");
		const f = fakePi();
		// A chat Sova didn't start (no SOVA_CHAT_STATE_ROOT): no merge queue.
		worktrees(f.pi, { mergeQueue: (root) => queueServes(root, {}) });
		const c = f.ctx(r.main);
		await f.fire("session_start", c);
		await f.call(c, { action: "create", name: "g" });
		const t = join(r.root, ".worktrees", "repo-g");
		writeFileSync(join(t, "g.txt"), "g\n");
		sh(t, "add", "g.txt");
		sh(t, "commit", "-q", "-m", "g");
		const head = sh(t, "rev-parse", "HEAD");
		const out = await f.call(c, { action: "merge", path: t });
		assert.match(out.content[0].text, /^Merged feat\/g into master/);
		assert.equal(sh(r.main, "rev-parse", "master"), head, "master is the branch's head");
	} finally {
		r.done();
	}
});

test("queueServes: a terminal chat merges plainly; a chat Sova started and missing its state root fails closed", () => {
	const root = mkdtempSync(join(tmpdir(), "served-"));
	try {
		assert.equal(queueServes("/repo", {}), false, "neither variable: a chat Sova didn't start");
		assert.equal(queueServes("/repo", { SOVA_CHAT_SOCK: "/s/c.sock" }), true, "Sova's socket and no state root: served, whatever the repo");
		assert.equal(queueServes("/repo", { SOVA_CHAT_STATE_ROOT: root, SOVA_CHAT_SOCK: "/s/c.sock" }), true, "no file yet: served");
		writeFileSync(join(root, "merge-served.json"), JSON.stringify({ v: 1, at: "2026-01-01T00:00:00Z", roots: [{ root: "/repo", target: "master" }] }));
		const env = { SOVA_CHAT_STATE_ROOT: root, SOVA_CHAT_SOCK: "/s/c.sock" };
		assert.equal(queueServes("/repo", env), "master");
		assert.equal(queueServes("/other", env), false, "the file's answer holds for a repo it doesn't serve");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

/** Runs `fn` as a chat Sova started with state root `root` (undefined: a chat Sova didn't start), restoring the env after. */
async function asChat<T>(root: string | undefined, fn: () => Promise<T>): Promise<T> {
	const was = process.env.SOVA_CHAT_STATE_ROOT;
	if (root === undefined) delete process.env.SOVA_CHAT_STATE_ROOT;
	else process.env.SOVA_CHAT_STATE_ROOT = root;
	try {
		return await fn();
	} finally {
		if (was === undefined) delete process.env.SOVA_CHAT_STATE_ROOT;
		else process.env.SOVA_CHAT_STATE_ROOT = was;
	}
}

/** The server's merge-served.json in state root `state`, serving `roots` (null: no file). */
function serve(state: string, roots: { root: string; target: string }[] | null) {
	mkdirSync(state, { recursive: true });
	const file = join(state, "merge-served.json");
	if (roots === null) rmSync(file, { force: true });
	else writeFileSync(file, JSON.stringify({ v: 1, at: "2026-11-03T12:00:00.000Z", roots }));
}

test("in a chat Sova started, worktree merge into master is a plain merge where the merge queue doesn't serve the repo, refused where it does, and refused when the served answer is missing or damaged", async () => {
	const r = repo();
	try {
		const state = join(r.root, "state");
		await asChat(state, async () => {
			const f = fakePi();
			worktrees(f.pi);
			const c = f.ctx(r.main);
			await f.fire("session_start", c);
			await f.call(c, { action: "create", name: "s" });
			const t = join(r.root, ".worktrees", "repo-s");
			writeFileSync(join(t, "s.txt"), "s\n");
			sh(t, "add", "s.txt");
			sh(t, "commit", "-q", "-m", "s");
			const head = sh(t, "rev-parse", "HEAD");
			const before = sh(r.main, "rev-parse", "master");
			// Served (the file names this repo's main checkout): refused, nothing merged.
			serve(state, [{ root: r.main, target: "master" }]);
			await assert.rejects(f.call(c, { action: "merge", path: t }), /master is the branch others land into: branches reach it only through Sova's merge queue/);
			// Fail closed: no answer, or a damaged one, reads as served.
			serve(state, null);
			await assert.rejects(f.call(c, { action: "merge", path: t }), /only through Sova's merge queue/);
			writeFileSync(join(state, "merge-served.json"), "{damaged");
			await assert.rejects(f.call(c, { action: "merge", path: t }), /only through Sova's merge queue/);
			assert.equal(sh(r.main, "rev-parse", "master"), before, "nothing merged while served");
			assert.equal(f.messages.length, 0);
			// Not served (another repo listed, read afresh at this call, no restart): a plain merge into master.
			serve(state, [{ root: join(r.root, "elsewhere"), target: "master" }]);
			const out = await f.call(c, { action: "merge", path: t });
			assert.match(out.content[0].text, /^Merged feat\/s into master/);
			assert.equal(sh(r.main, "rev-parse", "master"), head, "master is the branch's head");
			assert.equal(f.messages.length, 1, "the merge card");
			assert.equal(existsSync(join(state, "landing.json")), false, "no go-ahead recorded");
		});
	} finally {
		r.done();
	}
});

test("served under its declared target (merge-served.json's target, not master): merge into it is refused, into master it merges", async () => {
	const r = repo();
	try {
		const state = join(r.root, "state");
		sh(r.main, "branch", "release");
		await asChat(state, async () => {
			const f = fakePi();
			worktrees(f.pi);
			const c = f.ctx(r.main);
			await f.fire("session_start", c);
			await f.call(c, { action: "create", name: "t" });
			const t = join(r.root, ".worktrees", "repo-t");
			writeFileSync(join(t, "t.txt"), "t\n");
			sh(t, "add", "t.txt");
			sh(t, "commit", "-q", "-m", "t");
			serve(state, [{ root: r.main, target: "release" }]);
			await assert.rejects(f.call(c, { action: "merge", path: t, target: "release" }), /release is the branch others land into/);
		});
	} finally {
		r.done();
	}
});

test("land, where the merge queue doesn't serve the repo: the user's word is a plain merge into the main checkout's branch, drafts made official first unless they said without its specs; nothing is recorded", async () => {
	const r = repo();
	try {
		const state = join(r.root, "state");
		const docsCalls: unknown[] = [];
		await asChat(state, async () => {
			serve(state, []);
			const f = fakePi();
			worktrees(f.pi, { docs: async (_git, req) => (docsCalls.push(req), { state: "none" }) as never });
			const tree = join(r.root, "wt-u");
			sh(r.main, "worktree", "add", "-q", "-b", "feat/u", tree);
			writeFileSync(join(tree, "u.txt"), "u\n");
			sh(tree, "add", "u.txt");
			sh(tree, "commit", "-q", "-m", "u");
			const c = f.ctx(tree);
			await f.fire("session_start", c);
			const say = (text: string) => f.entries.push({ type: "message", message: { role: "user", content: [{ type: "text", text }] } } as never);
			// Still only the user's own word.
			say("what's left before we land?");
			await assert.rejects(f.call(c, { action: "land" }), /Only the user's own word lands a branch/);
			say("land it");
			const out = await f.call(c, { action: "land" });
			assert.match(out.content[0].text, /^Merged feat\/u into master/);
			assert.match(out.content[0].text, /No merge queue serves this repo/);
			assert.doesNotMatch(out.content[0].text, /Queued/);
			assert.equal(sh(r.main, "rev-parse", "master"), sh(tree, "rev-parse", "HEAD"));
			assert.deepEqual(docsCalls, [{ path: tree, branch: "feat/u", target: "master", targetDrafts: true }], "drafts made official first");
			assert.equal(f.messages.length, 1, "the merge card");
			assert.equal(existsSync(join(state, "landing.json")), false, "no go-ahead recorded");
			// "without its specs": the drafts step is skipped.
			writeFileSync(join(tree, "v.txt"), "v\n");
			sh(tree, "add", "v.txt");
			sh(tree, "commit", "-q", "-m", "v");
			say("merge it without its specs");
			await f.call(c, { action: "land" });
			assert.equal(docsCalls.length, 1);
			assert.equal(sh(r.main, "rev-parse", "master"), sh(tree, "rev-parse", "HEAD"));
			assert.equal(existsSync(join(state, "landing.json")), false, "still no go-ahead recorded");
		});
	} finally {
		r.done();
	}
});

test("land, where the merge queue doesn't serve the repo, with the sandbox on: asks first like merge; declined or unanswerable merges nothing", async () => {
	const r = repo();
	try {
		const state = join(r.root, "state");
		await asChat(state, async () => {
			serve(state, []);
			const f = fakePi();
			worktrees(f.pi, { docs: async () => ({ state: "none" }) as never });
			const tree = join(r.root, "wt-z");
			sh(r.main, "worktree", "add", "-q", "-b", "feat/z", tree);
			writeFileSync(join(tree, "z.txt"), "z\n");
			sh(tree, "add", "z.txt");
			sh(tree, "commit", "-q", "-m", "z");
			const before = sh(r.main, "rev-parse", "master");
			await f.fire("session_start", f.ctx(tree));
			f.emit("sandbox:state", { version: 1, on: true });
			f.entries.push({ type: "message", message: { role: "user", content: [{ type: "text", text: "land it" }] } } as never);
			f.setConfirm(false);
			await assert.rejects(f.call(f.ctx(tree), { action: "land" }), /declined/);
			await assert.rejects(f.call(f.ctx(tree, false), { action: "land" }), /no one to ask/);
			assert.equal(sh(r.main, "rev-parse", "master"), before, "nothing merged");
			assert.equal(f.messages.length, 0);
			f.setConfirm(true);
			const out = await f.call(f.ctx(tree), { action: "land" });
			assert.match(out.content[0].text, /^Merged feat\/z into master/);
			assert.deepEqual(f.confirms, ["Merge a worktree?", "Merge a worktree?"]);
			assert.equal(existsSync(join(state, "landing.json")), false);
		});
	} finally {
		r.done();
	}
});

test("land, where the merge queue serves the repo: the go-ahead is recorded and nothing is merged", async () => {
	const r = repo();
	try {
		const state = join(r.root, "state");
		await asChat(state, async () => {
			serve(state, [{ root: r.main, target: "master" }]);
			const f = fakePi();
			worktrees(f.pi);
			const tree = join(r.root, "wt-w");
			sh(r.main, "worktree", "add", "-q", "-b", "feat/w", tree);
			writeFileSync(join(tree, "w.txt"), "w\n");
			sh(tree, "add", "w.txt");
			sh(tree, "commit", "-q", "-m", "w");
			const before = sh(r.main, "rev-parse", "master");
			const c = f.ctx(tree);
			await f.fire("session_start", c);
			f.entries.push({ type: "message", message: { role: "user", content: [{ type: "text", text: "land it" }] } } as never);
			const out = await f.call(c, { action: "land" });
			assert.match(out.content[0].text, /^Queued feat\/w at [0-9a-f]{7} to land/);
			assert.equal(sh(r.main, "rev-parse", "master"), before);
			assert.equal(JSON.parse(readFileSync(join(state, "landing.json"), "utf8")).goAheads.at(-1).branch, "feat/w");
		});
	} finally {
		r.done();
	}
});

test("land records the user's go-ahead typed in this chat for the branch at its head, and only then", async () => {
	const r = repo();
	try {
		const file = join(r.root, "state", "landing.json");
		const f = fakePi();
		worktrees(f.pi, { mergeQueue: true, landingFile: () => file, now: () => Date.parse("2026-10-26T10:00:00Z") });
		const tree = join(r.root, "wt-x");
		sh(r.main, "worktree", "add", "-q", "-b", "feat/x", tree);
		writeFileSync(join(tree, "b.txt"), "two\n");
		sh(tree, "add", "b.txt");
		sh(tree, "commit", "-q", "-m", "two");
		const head = sh(tree, "rev-parse", "HEAD");
		const c = f.ctx(tree); // the session runs in the worktree: it needn't track it
		await f.fire("session_start", c);
		const say = (text: string) => f.entries.push({ type: "message", message: { role: "user", content: [{ type: "text", text }] } } as never);
		const recorded = () => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).goAheads : []);
		// Not the user's word: refused, nothing recorded.
		say("Sova: feat/x is finished. Once nothing blocks it, the user can type \"land it\" here.");
		await assert.rejects(f.call(c, { action: "land" }), /Only the user's own word lands a branch/);
		say("don't merge it yet");
		await assert.rejects(f.call(c, { action: "land" }), /Only the user's own word/);
		assert.deepEqual(recorded(), []);
		// Their word, but something is uncommitted: the go-ahead is for a commit.
		say("land it");
		writeFileSync(join(tree, "c.txt"), "loose\n");
		await assert.rejects(f.call(c, { action: "land" }), /1 uncommitted file: the go-ahead is for a commit/);
		assert.deepEqual(recorded(), []);
		rmSync(join(tree, "c.txt"));
		const out = await f.call(c, { action: "land" });
		assert.match(out.content[0].text, /Queued feat\/x at [0-9a-f]{7} to land\. Sova's merge queue merges it onto the newest master in its own copy/);
		assert.match(out.content[0].text, /Leave it alone until it lands: don't merge master into it\. The queue handles any conflict and asks for any fix it needs\. Real new commits are fine: they stay on the branch as new work for a later Land\./);
		assert.doesNotMatch(out.content[0].text, /captain|landing card/i);
		assert.doesNotMatch(out.content[0].text, /press|Land It/);
		assert.deepEqual(recorded(), [{ branch: "feat/x", commit: head, session: "s1", at: "2026-10-26T10:00:00.000Z", by: "owner-chat" }]);
		// Without its specs, as the user said; by its branch name once tracked.
		await f.call(c, { action: "attach", path: tree });
		say("ok, merge it without its specs");
		await f.call(c, { action: "land", path: "feat/x" });
		assert.equal(recorded().at(-1).withoutSpecs, true);
		// "skip review": the queue lands it without its review step.
		say("land it, skip review");
		const skipped = await f.call(c, { action: "land", path: "feat/x" });
		assert.equal(recorded().at(-1).withoutReview, true);
		assert.match(skipped.content[0].text, /to land, without review\./);
		// The branch everything lands into has nothing to land.
		say("land it");
		await assert.rejects(f.call(f.ctx(r.main), { action: "land" }), /on master, which branches land into/);
	} finally {
		r.done();
	}
});

test("land several: one record naming the set in the chat's order, the user's words over it; reorder records the chat's new order", async () => {
	const r = repo();
	try {
		const file = join(r.root, "state", "landing.json");
		const f = fakePi();
		worktrees(f.pi, { mergeQueue: true, landingFile: () => file, now: () => Date.parse("2026-10-26T10:00:00Z") });
		const heads: Record<string, string> = {};
		for (const n of ["a", "b", "c"]) {
			const tree = join(r.root, `wt-${n}`);
			sh(r.main, "worktree", "add", "-q", "-b", `feat/${n}`, tree);
			writeFileSync(join(tree, `${n}.txt`), `${n}\n`);
			sh(tree, "add", `${n}.txt`);
			sh(tree, "commit", "-q", "-m", n);
			heads[n] = sh(tree, "rev-parse", "HEAD");
		}
		const c = f.ctx(r.main);
		await f.fire("session_start", c);
		for (const n of ["a", "b", "c"]) await f.call(c, { action: "attach", path: join(r.root, `wt-${n}`) });
		const say = (text: string) => f.entries.push({ type: "message", message: { role: "user", content: [{ type: "text", text }] } } as never);
		const recorded = () => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).goAheads : []);
		say("land them all");
		// Both path and paths, a name twice, an untracked one, the main checkout: refused, nothing recorded.
		await assert.rejects(f.call(c, { action: "land", path: "feat/a", paths: ["feat/b"] }), /path \(one worktree\) or paths \(several\), not both/);
		await assert.rejects(f.call(c, { action: "land", paths: ["feat/a", "feat/a"] }), /feat\/a is named twice/);
		await assert.rejects(f.call(c, { action: "land", paths: ["feat/a", "feat/zz"] }), /No tracked worktree feat\/zz/);
		writeFileSync(join(r.root, "wt-b", "loose.txt"), "x\n");
		await assert.rejects(f.call(c, { action: "land", paths: ["feat/a", "feat/b"] }), /feat\/b has 1 uncommitted file/);
		rmSync(join(r.root, "wt-b", "loose.txt"));
		assert.deepEqual(recorded(), []);
		// The chat's order and its "in order".
		const out = await f.call(c, { action: "land", paths: ["feat/b", "feat/a"], order: "strict" });
		assert.match(out.content[0].text, /^Queued 2 branches to land, in order \(each holds the next in line while it is fixed\): 1st feat\/b at [0-9a-f]{7}; 2nd feat\/a at [0-9a-f]{7} · after feat\/b\. They join the line after everything already in it, all or none/);
		assert.match(out.content[0].text, /Tell the user what is queued, in which order, and each branch you left out and why/);
		assert.deepEqual(out.details.landing, {
			branch: "feat/b",
			commit: heads.b,
			withoutSpecs: false,
			withoutReview: false,
			order: "strict",
			set: [
				{ branch: "feat/b", commit: heads.b, position: 1 },
				{ branch: "feat/a", commit: heads.a, position: 2 },
			],
		});
		assert.deepEqual(recorded(), [{ branch: "feat/b", commit: heads.b, session: "s1", at: "2026-10-26T10:00:00.000Z", by: "owner-chat", set: [{ branch: "feat/b", commit: heads.b }, { branch: "feat/a", commit: heads.a }], order: "strict" }]);
		// The user's "any order" overrides the chat's strict; "a then c" puts a before c in the places they hold.
		say("land them in any order");
		assert.equal((await f.call(c, { action: "land", paths: ["feat/a", "feat/b"], order: "strict" })).details.landing.order, "any");
		say("land c then a");
		const seq = (await f.call(c, { action: "land", paths: ["feat/a", "feat/b", "feat/c"], order: "any" })).details.landing;
		assert.deepEqual(seq.set.map((b: { branch: string }) => b.branch), ["feat/c", "feat/b", "feat/a"]);
		assert.equal(seq.order, "strict", "an order the user said is in order");
		// One branch: strict only on the user's word, whatever the chat chose.
		say("land it");
		const one = (await f.call(c, { action: "land", path: "feat/a", order: "strict" })).details.landing;
		assert.deepEqual(one, { branch: "feat/a", commit: heads.a, withoutSpecs: false, withoutReview: false }, "the old shape, no set, no order");
		say("land it in strict order");
		assert.equal((await f.call(c, { action: "land", path: "feat/a" })).details.landing.order, "strict");
		// Reorder: no new user word needed; one record with its id, the same id in the result.
		const n = recorded().length;
		const ro = await f.call(c, { action: "reorder", paths: ["feat/a", "feat/b"], order: "any" });
		assert.match(ro.content[0].text, /^Asked Sova's merge queue to land 1st feat\/a, 2nd feat\/b, in any order\. It moves only branches still waiting .* never ahead of another chat's/);
		const rec = recorded().at(-1);
		assert.equal(recorded().length, n + 1);
		assert.equal(rec.by, "chat-reorder");
		assert.equal(rec.id, ro.details.reorder.id);
		assert.deepEqual(rec.set, [{ branch: "feat/a", commit: heads.a }, { branch: "feat/b", commit: heads.b }]);
		assert.deepEqual(ro.details.reorder.set.map((b: { position: number }) => b.position), [1, 2]);
		// One branch alone, with or without an order: refused, nothing recorded (only the user makes one branch strict).
		const m = recorded().length;
		await assert.rejects(f.call(c, { action: "reorder", paths: ["feat/a"] }), /reorder needs paths: two or more/);
		await assert.rejects(f.call(c, { action: "reorder", paths: ["feat/a"], order: "strict" }), /Only the user's own word makes one branch hold the line/);
		assert.equal(recorded().length, m);
	} finally {
		r.done();
	}
});

test("land several where no merge queue serves the repo: each merged in order; a refusal stops the rest", async () => {
	const r = repo();
	try {
		const f = fakePi();
		worktrees(f.pi, { mergeQueue: false, specReport: async () => undefined as never });
		for (const n of ["a", "b"]) {
			const tree = join(r.root, `wt-${n}`);
			sh(r.main, "worktree", "add", "-q", "-b", `feat/${n}`, tree);
			writeFileSync(join(tree, `${n}.txt`), `${n}\n`);
			sh(tree, "add", `${n}.txt`);
			sh(tree, "commit", "-q", "-m", n);
		}
		const c = f.ctx(r.main);
		await f.fire("session_start", c);
		for (const n of ["a", "b"]) await f.call(c, { action: "attach", path: join(r.root, `wt-${n}`) });
		f.entries.push({ type: "message", message: { role: "user", content: [{ type: "text", text: "land both" }] } } as never);
		const out = await f.call(c, { action: "land", paths: ["feat/b", "feat/a"] });
		assert.match(out.content[0].text, /Merged feat\/b into master[\s\S]*Merged feat\/a into master[\s\S]*merged them, in that order, here/);
		assert.equal(out.details.merges.length, 2);
		await assert.rejects(f.call(c, { action: "reorder", paths: ["feat/a", "feat/b"] }), /No merge queue serves this repo/);
		// Two that clash, and one after them: the 1st merges, the 2nd is refused and the 3rd never tried.
		for (const [n, text] of [["c", "c\n"], ["d", "d\n"], ["e", null]] as const) {
			const tree = join(r.root, `wt-${n}`);
			sh(r.main, "worktree", "add", "-q", "-b", `feat/${n}`, tree);
			writeFileSync(join(tree, text ? "a.txt" : "e.txt"), text ?? "e\n");
			sh(tree, "add", "-A");
			sh(tree, "commit", "-q", "-m", n);
			await f.call(c, { action: "attach", path: tree });
		}
		f.entries.push({ type: "message", message: { role: "user", content: [{ type: "text", text: "land them" }] } } as never);
		const before = sh(r.main, "rev-parse", "master");
		await assert.rejects(f.call(c, { action: "land", paths: ["feat/c", "feat/d", "feat/e"] }), /Merged feat\/c into master[\s\S]*feat\/d wasn't merged: [\s\S]*Nor, after it, feat\/e\./);
		assert.notEqual(sh(r.main, "rev-parse", "master"), before, "feat/c merged");
		assert.throws(() => sh(r.main, "merge-base", "--is-ancestor", "feat/e", "master"), "feat/e never merged");
	} finally {
		r.done();
	}
});

test("'open a PR/MR': on a served repo a go-ahead naming the request; unserved, nothing recorded and the chat opens it itself", async () => {
	const r = repo();
	try {
		const file = join(r.root, "state", "landing.json");
		const tree = join(r.root, "wt-pr");
		sh(r.main, "worktree", "add", "-q", "-b", "feat/pr", tree);
		writeFileSync(join(tree, "p.txt"), "p\n");
		sh(tree, "add", "p.txt");
		sh(tree, "commit", "-q", "-m", "p");
		const recorded = () => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).goAheads : []);
		let served = false;
		const asked: string[] = [];
		const f = fakePi();
		worktrees(f.pi, { landingFile: () => file, mergeQueue: (root) => (asked.push(root), served ? "master" : false) });
		const c = f.ctx(tree);
		await f.fire("session_start", c);
		const say = (text: string) => f.entries.push({ type: "message", message: { role: "user", content: [{ type: "text", text }] } } as never);
		say("open a PR");
		const unserved = await f.call(c, { action: "land" });
		assert.match(unserved.content[0].text, /doesn't serve this repo, so nothing was queued: open the request yourself, as the user asked, with gh pr create or glab mr create, whichever origin's host uses/);
		assert.deepEqual(recorded(), []);
		assert.equal(asked.length, 1);
		say("open an MR");
		assert.match((await f.call(c, { action: "land" })).content[0].text, /open the request yourself, as the user asked, with gh pr create or glab mr create/);
		served = true;
		say("open a PR");
		const queued = await f.call(c, { action: "land" });
		assert.match(queued.content[0].text, /^Queued feat\/pr at [0-9a-f]{7} to land as a request on origin's host \(a merge request on GitLab, a pull request on GitHub\)\./);
		assert.equal(recorded().at(-1).via, "github-pr");
		say("open an MR, skip review");
		assert.match((await f.call(c, { action: "land" })).content[0].text, /to land as a request on origin's host \(a merge request on GitLab, a pull request on GitHub\), without review\./);
		assert.equal(recorded().at(-1).via, "gitlab-mr");
		// Plain "land it" on the served repo records no request.
		say("land it");
		await f.call(c, { action: "land" });
		assert.equal(recorded().at(-1).via, undefined);
	} finally {
		r.done();
	}
});

test("land refuses a newest message the Overseer, a baton, another session or a chat queue sent, whatever it says, and never looks past it", async () => {
	const r = repo();
	try {
		const file = join(r.root, "state", "landing.json");
		const f = fakePi();
		worktrees(f.pi, { mergeQueue: true, landingFile: () => file, now: () => Date.parse("2026-10-26T10:00:00Z") });
		const tree = join(r.root, "wt-y");
		sh(r.main, "worktree", "add", "-q", "-b", "feat/y", tree);
		writeFileSync(join(tree, "b.txt"), "two\n");
		sh(tree, "add", "b.txt");
		sh(tree, "commit", "-q", "-m", "two");
		const c = f.ctx(tree);
		await f.fire("session_start", c);
		let n = 0;
		const say = (text: string) => {
			const id = `u${++n}`;
			f.entries.push({ type: "message", id, message: { role: "user", content: [{ type: "text", text }] } } as never);
			return id;
		};
		// As the server writes them: the marker after its message, then the reply after the marker.
		const mark = (customType: string, targetId: string) => f.entries.push({ type: "custom", id: `m${++n}`, customType, data: { v: 1, targetId } } as never);
		const reply = () => f.entries.push({ type: "message", id: `a${++n}`, message: { role: "assistant", content: [{ type: "text", text: "ok" }] } } as never);
		const recorded = () => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).goAheads : []);
		// The user's own "land it" came first; the newest is another sender's: refused, and the older one isn't used.
		say("land it");
		reply();
		for (const [customType, who] of [["sova-overseer-sent", "the Overseer"], ["sova-baton-sent", "a baton participant"], ["sova-session-sent", "another session"], ["sova-topic-delivered", "a chat queue"]] as const) {
			mark(customType, say("land it"));
			reply();
			await assert.rejects(f.call(c, { action: "land" }), new RegExp(`sent by ${who}, not typed by the user.*Nothing was recorded`));
			assert.deepEqual(recorded(), []);
		}
		// A marker naming an older message doesn't touch the user's newest one.
		const older = say("please look at the build");
		reply();
		say("land it");
		mark("sova-overseer-sent", older);
		await f.call(c, { action: "land" });
		assert.equal(recorded().length, 1);
		assert.equal(recorded()[0].by, "owner-chat");
	} finally {
		r.done();
	}
});

test("unserved: merge and land refuse a setup branch (pipeline sections or the release playbook) with Merge Branch's words, merge a plain one, and refuse when Git can't tell", async () => {
	const r = repo();
	try {
		// The project as set up: a definition with a merge section and services no check requires.
		mkdirSync(join(r.main, ".sova"));
		writeFileSync(join(r.main, ".sova", "project.json"), JSON.stringify({ v: 1, merge: { checks: [{ id: "t", run: ["true"] }] }, services: { web: { run: ["a"] } } }));
		sh(r.main, "add", ".sova/project.json");
		sh(r.main, "commit", "-q", "-m", "def");
		const state = join(r.root, "state");
		await asChat(state, async () => {
			serve(state, []);
			const f = fakePi();
			let failDiff = false;
			const git: any = async (args: string[], cwd: string) => (failDiff && args[0] === "diff" && args.includes("--name-only") ? { code: 128, stdout: "", stderr: "boom" } : runGit(args, cwd));
			worktrees(f.pi, { git, docs: async () => ({ state: "none" }) as never });
			const c = f.ctx(r.main);
			await f.fire("session_start", c);
			const branch = async (name: string, file: string, body: string) => {
				await f.call(c, { action: "create", name });
				const t = join(r.root, ".worktrees", `repo-${name}`);
				mkdirSync(join(t, file, ".."), { recursive: true });
				writeFileSync(join(t, file), body);
				sh(t, "add", file);
				sh(t, "commit", "-q", "-m", name);
				return t;
			};
			const before = sh(r.main, "rev-parse", "master");
			// The merge section changed: refused, master unmoved.
			const s1 = await branch("s1", ".sova/project.json", JSON.stringify({ v: 1, merge: { checks: [{ id: "t", run: ["false"] }] }, services: { web: { run: ["a"] } } }));
			await assert.rejects(f.call(c, { action: "merge", path: s1 }), (e: Error) => e.message === SETUP_BRANCH_REFUSED);
			// A release playbook file: refused through land too, on the user's own word.
			const s2 = await branch("s2", ".sova/playbooks/release/PLAYBOOK.md", "# release\n");
			f.entries.push({ type: "message", message: { role: "user", content: [{ type: "text", text: "land it" }] } } as never);
			await assert.rejects(f.call(c, { action: "land", path: s2 }), (e: Error) => e.message === SETUP_BRANCH_REFUSED);
			assert.equal(sh(r.main, "rev-parse", "master"), before, "nothing merged");
			// A service no check requires is conformance's, not setup: it merges, as a plain file does.
			const p1 = await branch("p1", ".sova/project.json", JSON.stringify({ v: 1, merge: { checks: [{ id: "t", run: ["true"] }] }, services: { web: { run: ["b"] } } }));
			const out = await f.call(c, { action: "merge", path: p1 });
			assert.match(out.content[0].text, /^Merged feat\/p1 into master/);
			// Git can't tell: refused (fail closed), even for a plain branch.
			const p2 = await branch("p2", "p2.txt", "p\n");
			failDiff = true;
			await assert.rejects(f.call(c, { action: "merge", path: p2 }), (e: Error) => e.message === SETUP_UNCONFIRMED);
			failDiff = false;
			await f.call(c, { action: "merge", path: p2 });
			assert.equal(sh(r.main, "rev-parse", "master"), sh(p2, "rev-parse", "HEAD"));
		});
	} finally {
		r.done();
	}
});

test("unserved: a branch editing only the release playbook folder the definition names (ops/release) is refused as a setup branch", async () => {
	const r = repo();
	try {
		mkdirSync(join(r.main, ".sova"));
		mkdirSync(join(r.main, "ops", "release"), { recursive: true });
		writeFileSync(join(r.main, ".sova", "project.json"), JSON.stringify({ v: 1, release: { playbook: "ops/release" } }));
		writeFileSync(join(r.main, "ops", "release", "PLAYBOOK.md"), "# steps\n");
		sh(r.main, "add", ".");
		sh(r.main, "commit", "-q", "-m", "def");
		const state = join(r.root, "state");
		await asChat(state, async () => {
			serve(state, []);
			const f = fakePi();
			worktrees(f.pi, { docs: async () => ({ state: "none" }) as never });
			const c = f.ctx(r.main);
			await f.fire("session_start", c);
			await f.call(c, { action: "create", name: "ops" });
			const t = join(r.root, ".worktrees", "repo-ops");
			writeFileSync(join(t, "ops", "release", "PLAYBOOK.md"), "# steps, changed\n");
			sh(t, "commit", "-q", "-am", "playbook");
			const before = sh(r.main, "rev-parse", "master");
			await assert.rejects(f.call(c, { action: "merge", path: t }), (e: Error) => e.message === SETUP_BRANCH_REFUSED);
			assert.equal(sh(r.main, "rev-parse", "master"), before, "nothing merged");
		});
	} finally {
		r.done();
	}
});

test("a project's main checkout can't be attached; a linked worktree beside it can", async () => {
	const r = repo();
	try {
		const f = fakePi();
		worktrees(f.pi);
		const c = f.ctx(r.main);
		await f.fire("session_start", c);
		await assert.rejects(f.call(c, { action: "attach", path: r.main }), /That folder is the project's main checkout, not a worktree\. Nothing was attached\./);
		assert.equal(f.entries.length, 0, "nothing recorded");
		const made = await f.call(c, { action: "create", name: "beside" });
		assert.match(made.content[0].text, /Created/);
	} finally {
		r.done();
	}
});

test("done marks the branch at its head through Sova's server and prints its answer; undone takes it back; the answer's details name the mark", async () => {
	const r = repo();
	try {
		const sent: unknown[] = [];
		const answers: { ok: true; state: "ready" | "cleared"; text: string; covers?: string[] }[] = [
			{ ok: true, state: "ready", text: "feat/m is Ready to land at abc1234.", covers: ["prices"] },
			{ ok: true, state: "cleared", text: "Took back the done mark on feat/m." },
		];
		const f = fakePi();
		worktrees(f.pi, { mark: async (req) => (sent.push(req), answers.shift()!) });
		const c = f.ctx(r.main);
		await f.fire("session_start", c);
		await f.call(c, { action: "create", name: "m" });
		const tree = join(r.root, ".worktrees", "repo-m");
		writeFileSync(join(tree, "m.txt"), "m\n");
		sh(tree, "add", "m.txt");
		sh(tree, "commit", "-q", "-m", "m");
		const head = sh(tree, "rev-parse", "HEAD");
		const out = await f.call(c, { action: "done", path: "feat/m", unchecked: "  the browser\n view " });
		assert.equal(out.content[0].text, "feat/m is Ready to land at abc1234.");
		assert.deepEqual(out.details.mark, { action: "done", path: tree, branch: "feat/m", commit: head, state: "ready", unchecked: "the browser view", covers: ["prices"] });
		// The default is the worktree this session's folder is in; undone needs no clean tree and sends no line.
		writeFileSync(join(tree, "scratch.txt"), "x\n");
		const back = await f.call(f.ctx(tree), { action: "undone", unchecked: "ignored" });
		assert.equal(back.content[0].text, "Took back the done mark on feat/m.");
		assert.deepEqual(sent, [
			{ action: "done", path: tree, branch: "feat/m", commit: head, unchecked: "the browser view", call: "t1" },
			{ action: "undone", path: tree, branch: "feat/m", commit: head, call: "t1" },
		]);
	} finally {
		r.done();
	}
});

test("done is refused before Sova is asked: uncommitted files, the branch others land into, an untracked name; a refusal Sova gives is the tool's error in its words", async () => {
	const r = repo();
	try {
		let asked = 0;
		const f = fakePi();
		worktrees(f.pi, { mark: async () => (asked++, { ok: false, error: "Only the chat that owns feat/n can mark it done. Nothing was marked." }) });
		const c = f.ctx(r.main);
		await f.fire("session_start", c);
		await f.call(c, { action: "create", name: "n" });
		const tree = join(r.root, ".worktrees", "repo-n");
		writeFileSync(join(tree, "n.txt"), "n\n");
		await assert.rejects(f.call(c, { action: "done", path: "feat/n" }), /feat\/n has 1 uncommitted file: the mark is for a commit\..*Nothing was marked\./);
		await assert.rejects(f.call(c, { action: "done" }), /is on master, which branches land into: there is nothing to mark done\. Nothing was marked/);
		await assert.rejects(f.call(c, { action: "undone" }), /is on master, .*Nothing changed/);
		await assert.rejects(f.call(c, { action: "done", path: "feat/nope" }), /No tracked worktree feat\/nope/);
		assert.equal(asked, 0);
		sh(tree, "add", "n.txt");
		sh(tree, "commit", "-q", "-m", "n");
		await assert.rejects(f.call(c, { action: "done", path: "feat/n" }), /^Error: Only the chat that owns feat\/n can mark it done\. Nothing was marked\.$/);
		assert.equal(asked, 1);
	} finally {
		r.done();
	}
});

test("done outside a chat Sova started asks nothing and marks nothing", async () => {
	const r = repo();
	const saved = { url: process.env.SOVA_URL, key: process.env.SOVA_CALLER_KEY };
	delete process.env.SOVA_URL;
	delete process.env.SOVA_CALLER_KEY;
	try {
		const f = fakePi();
		worktrees(f.pi);
		const c = f.ctx(r.main);
		await f.fire("session_start", c);
		await f.call(c, { action: "create", name: "o" });
		const tree = join(r.root, ".worktrees", "repo-o");
		writeFileSync(join(tree, "o.txt"), "o\n");
		sh(tree, "add", "o.txt");
		sh(tree, "commit", "-q", "-m", "o");
		await assert.rejects(f.call(c, { action: "done", path: "feat/o" }), /wasn't started by Sova .*Nothing was marked/);
	} finally {
		if (saved.url !== undefined) process.env.SOVA_URL = saved.url;
		if (saved.key !== undefined) process.env.SOVA_CALLER_KEY = saved.key;
		r.done();
	}
});
