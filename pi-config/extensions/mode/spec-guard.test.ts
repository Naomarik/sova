import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
	CensusHook,
	censusStep,
	freshCensusState,
	manifestConflict,
	claimsConflicts,
	mergeRecovery,
	unmergedPaths,
	coreDir,
	CENSUS_SKIP_TOOLS,
	DIGEST_TAG,
	digest,
	digestSaying,
	draftsCreated,
	draftToolRuns,
	localIO,
	NO_DRAFT_NOTE,
	unmappedNote,
	parsePorcelain,
	ranCensus,
	driftNote,
	driftWarningsIn,
	currentSpecPath,
	SpecWriteGuard,
	viewChanged,
	specReads,
	bashCommands,
	SPEC_TOOL_NAME,
	specToolReadCommand,
	unreadLine,
	parseRanked,
	UNREAD_PREFIX,
	PROCEDURE_HEAD,
	AGREED_PROCEDURE_FILE,
	AGREED_PROCEDURE_HEAD,
	agreedProcedurePath,
	procedurePath,
	procedureToldIn,
	readsProcedure,
	touchesListedDraft,
	workerFirst,
	type CensusView,
	type RankedView,
	type SpecIO,
} from "./spec-guard.ts";
import { SPEC_CORE_SHELL } from "./minor.ts";

const here = dirname(fileURLToPath(import.meta.url));
const CORE = resolve(here, "../spec/core");
const scratchRoot = process.env.MODE_TEST_SCRATCH ?? join(homedir(), ".cache", "mode-tests");

test("coreDir resolves like spec-mode.md's $core line", () => {
	assert.equal(coreDir({}, "/home/u"), "/home/u/.pi/agent/extensions/spec/core");
	assert.equal(coreDir({ PI_CODING_AGENT_DIR: "/x/agent" }, "/home/u"), "/x/agent/extensions/spec/core");
	assert.equal(coreDir({ PI_CODING_AGENT_DIR: "~/a" }, "/home/u"), "/home/u/a/extensions/spec/core");
	assert.equal(coreDir({ SOVA_SPEC_CORE: "/own/pi-config/extensions/spec/core", PI_CODING_AGENT_DIR: "/x/agent" }, "/home/u"), "/own/pi-config/extensions/spec/core", "Sova's own copy first");
	assert.ok(SPEC_CORE_SHELL.includes("/extensions/spec/core"), "the prompt's line names the same directory");
});

test("parsePorcelain: plain entries, and a rename's source is skipped", () => {
	assert.deepEqual(parsePorcelain(" M src/a.ts\0?? new file.md\0R  b2.ts\0b.ts\0 D gone.ts\0"), ["src/a.ts", "new file.md", "b2.ts", "gone.ts"]);
	assert.deepEqual(parsePorcelain(""), []);
});

test("viewChanged: HEAD, the path set, or a changed file's mtime", () => {
	const v = { top: "/r", head: "a", files: { x: 1 } };
	assert.ok(!viewChanged(v, { ...v, files: { x: 1 } }));
	assert.ok(viewChanged(v, { ...v, head: "b" }));
	assert.ok(viewChanged(v, { ...v, files: { x: 2 } }), "an already-dirty file edited again");
	assert.ok(viewChanged(v, { ...v, files: { x: 1, y: 1 } }));
	assert.ok(!viewChanged(undefined, v));
});

/** A promote that writes the current spec, as draftToolRuns reads it (the drift note and the write guard read commands the same way). */
const promoteWrites = (command: string) => draftToolRuns(command).some((r) => r.verb === "promote" && r.args.includes("--write"));

test("command detection: promote --write, draft names, a census already run", () => {
	assert.ok(promoteWrites('node "$core/sova-spec-draft.mjs" promote feat --id \'§a/b\' --plan abc --write --root . --json'));
	assert.ok(!promoteWrites('node "$core/sova-spec-draft.mjs" promote feat --id \'§a/b\' --json'), "a preview writes nothing");
	assert.deepEqual(draftsCreated(['node "$core/sova-spec-draft.mjs" new feat-a --write --root .', 'node "$core/sova-spec-draft.mjs" new dry --root .']), ["feat-a"]);
	assert.ok(ranCensus("bash", { command: 'node "$core/sova-spec.mjs" census --changed --json' }));
	assert.ok(!ranCensus("edit", { path: "a" }));
});

test("promoteWrites: every argv that runs the draft tool (named, or through a variable) with promote … --write; never heredoc, echo or quoted text", () => {
	const hits = [
		// R3-B-s3-2 / s3-3: the path in $d, set in the same command (`;` or a newline), output piped.
		"d=/r/cfg/.agent/extensions/spec/core/sova-spec-draft.mjs; node $d promote quiet-hold  --id '§app.notifications/delivery' --id '§app.notifications/settings' --plan 0206f1a8 --root . --write 2>&1 | tail -2",
		"d=/r/cfg/.agent/extensions/spec/core/sova-spec-draft.mjs\nnode $d promote no-send-test  --id '§app.notifications/send-test' --plan 9f1c --root . --write",
		// R3-B-s2-1: --all.
		"cd /r/repo && node $d promote usage-90-remerge --all --plan 0206f1a810c97b2ea4a1 --root . --write",
		// The quoted variable, and d set in an earlier call.
		'node "$d" promote feat --id \'§a/b\' --plan abc --write',
		"node ${d} promote feat --plan abc --write --root /w/t",
		// The path through $core, quoted or not; ids and the plan in variables (R3-B-s2-2's near-limit-90b).
		'node "$core/sova-spec-draft.mjs" promote feat --id \'§a/b\' --plan abc --write --root . --json',
		"node $core/sova-spec-draft.mjs promote feat --plan abc --write",
		'plan=$(node "$core/sova-spec-draft.mjs" promote near-limit-90b $IDS --root . --json 2>/dev/null | jq -r .plan); echo plan=$plan; node "$core/sova-spec-draft.mjs" promote near-limit-90b $IDS --plan $plan --root . --write 2>&1 | tail -12',
		// The script run directly, node options, a line continuation, an env assignment, a subshell.
		"$DRAFT promote feat --plan abc --write",
		"node --import ./kill.mjs \"$d\" promote f1 --id x --write --root . --json",
		"node \"$d\" promote feat \\\n  --plan abc \\\n  --write",
		"SOVA_X=1 node $d promote feat --plan abc --write",
		"(cd /w/t && node \"$d\" promote feat --plan abc --write)",
	];
	for (const command of hits) assert.ok(promoteWrites(command), command);
	const misses = [
		"node $d promote feat --id '§a/b' --root .", // a preview writes nothing
		'node "$core/sova-spec-draft.mjs" promote feat --id \'§a/b\' --json',
		'echo "node $d promote feat --write"',
		"printf 'node $d promote feat --write\\n'",
		"cat > notes.md <<'EOF'\nnode $d promote feat --plan abc --write\nEOF",
		"cat > notes.md <<-EOF\n\tnode \"$core/sova-spec-draft.mjs\" promote feat --write\n\tEOF\ngit add notes.md",
		'git commit -m "node $d promote feat --write"',
		"grep -n 'promote --write' README.md",
		"node $d new feat --write --root .",
		'node "$core/sova-spec.mjs" census --changed --root . --json # then promote --write',
		": sova-spec-draft.mjs promote feat --write",
		"node $d status feat --json; echo promote --write",
	];
	for (const command of misses) assert.ok(!promoteWrites(command), command);
	// A heredoc body is dropped, and the command after it is still read.
	assert.ok(promoteWrites("cat > n.md <<'EOF'\nnotes\nEOF\nnode $d promote feat --plan abc --write"));
	assert.deepEqual(draftsCreated(["d=/c/sova-spec-draft.mjs; node $d new feat-b --write --root .", "echo node $d new fake --write"]), ["feat-b"]);
});

const censusView = (over: Partial<CensusView> = {}): CensusView => ({
	claimed: [],
	unclaimed: [],
	mappedOutside: [],
	...over,
});

test("digest: the first in-boundary change and each new file; says when there is no draft; no foreign count", () => {
	const v = censusView({ claimed: [{ path: "src/App.tsx", claims: ["§app/shell"] }], unclaimed: ["src/new.ts"] });
	const first = digest(v, ["src/App.tsx"], { reported: false }, false);
	assert.ok(first?.startsWith(`${DIGEST_TAG} 2 changed file(s) in the boundary, 1 unclaimed.\n`), first);
	assert.ok(first?.includes(NO_DRAFT_NOTE));
	assert.ok(first?.includes("New: src/App.tsx → §app/shell"));
	assert.doesNotMatch(first ?? "", /Foreign|Rule:|foreign §/);
	assert.equal(digest(v, ["docs/notes.md"], { reported: true }, true), undefined, "nothing new in the boundary: silent");
	const again = digest(v, ["src/new.ts"], { reported: true }, true);
	assert.ok(again?.includes("New: src/new.ts → unclaimed"));
	assert.ok(!again?.includes(NO_DRAFT_NOTE));
	const outside = digest(censusView({ mappedOutside: [{ path: "pi-config/x.ts", claims: ["§app/worker"] }] }), ["pi-config/x.ts"], { reported: false }, true);
	assert.ok(outside?.startsWith(`${DIGEST_TAG} 0 changed file(s) in the boundary, 0 unclaimed; 1 mapped outside the boundary.`), outside);
	assert.ok(outside?.includes("pi-config/x.ts → outside the boundary, mapped by §app/worker"));
	assert.equal(digest(censusView(), ["README.md"], { reported: false }, false), undefined, "no in-boundary change: silent");
});

test("digest: each file in New: names at most 3 §, mapped outside the boundary too; at most 8 files; unclaimed stays", () => {
	const five = ["§a/1", "§a/2", "§a/3", "§a/4", "§a/5"];
	const v = censusView({ claimed: [{ path: "src/f.ts", claims: five }, { path: "src/t.ts", claims: five.slice(0, 3) }], unclaimed: ["src/u.ts"], mappedOutside: [{ path: "pi-config/g.ts", claims: five }] });
	const text = digest(v, ["src/f.ts", "src/t.ts", "src/u.ts", "pi-config/g.ts"], { reported: false }, true);
	assert.ok(
		text?.includes("New: src/f.ts → §a/1, §a/2, §a/3 (+2 more); src/t.ts → §a/1, §a/2, §a/3; src/u.ts → unclaimed; pi-config/g.ts → outside the boundary, mapped by §a/1, §a/2, §a/3 (+2 more)"),
		text,
	);
	const ten = Array.from({ length: 10 }, (_, i) => `src/n${i}.ts`);
	const many = digest(censusView({ unclaimed: ten }), ten, { reported: true }, true);
	assert.ok(many?.includes("src/n7.ts → unclaimed (+2 more)") && !many.includes("src/n8.ts"), many);
});

test("digest: the No draft line prints once, on the note that has it; the header every time", () => {
	const a = { path: "src/a.ts", claims: ["§a/x"] };
	const one = digestSaying(censusView({ claimed: [a] }), ["src/a.ts"], { reported: false }, false);
	assert.ok(one.text?.includes(NO_DRAFT_NOTE), one.text);
	assert.deepEqual(one.said, { noDraft: true });
	const two = digestSaying(censusView({ claimed: [a, { path: "src/b.ts", claims: ["§a/y"] }] }), ["src/b.ts"], { reported: true, said: one.said }, false);
	assert.ok(two.text?.startsWith(`${DIGEST_TAG} 2 changed file(s) in the boundary, 0 unclaimed.`), two.text);
	assert.ok(!two.text?.includes(NO_DRAFT_NOTE), two.text);
	// Not printed, not marked.
	const quiet = digestSaying(censusView({ claimed: [a] }), ["src/a.ts"], { reported: false }, true);
	assert.deepEqual(quiet.said, {});
});

test("digest: it fires on a first in-boundary change, a new file in the boundary or a new unmapped file outside, never on anything else", () => {
	const said = { noDraft: true };
	const cases: [string, CensusView, string[], { reported: boolean }, boolean][] = [
		["nothing new", censusView({ unclaimed: ["src/u.ts"] }), [], { reported: true }, false],
		["first in-boundary change", censusView({ unclaimed: ["src/u.ts"] }), [], { reported: false }, true],
		["a new file in the boundary", censusView({ unclaimed: ["src/u.ts"] }), ["src/u.ts"], { reported: true }, true],
		["a new unmapped file outside", censusView({ outside: ["README.md"] }), ["README.md"], { reported: true }, true],
		["the spec's own files", censusView({ outside: [".sova/spec/drafts/x/spec/manifest.json"] }), [".sova/spec/drafts/x/spec/manifest.json"], { reported: true }, false],
	];
	for (const [name, v, fresh, state, fires] of cases) {
		for (const s of [state, { ...state, said }]) assert.equal(digest(v, fresh, s, false) !== undefined, fires, name);
	}
});

test("census on a real Git tree: New: shows 3 §; a read-only tool is skipped, bash never; reset says No draft again; a failure is said once per cause until a census runs", async () => {
	mkdirSync(scratchRoot, { recursive: true });
	const project = mkdtempSync(join(scratchRoot, "census-note-"));
	try {
		const put = (rel: string, text: string) => {
			mkdirSync(dirname(join(project, rel)), { recursive: true });
			writeFileSync(join(project, rel), text);
		};
		const git = (...args: string[]) =>
			assert.equal(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-C", project, ...args]).status, 0, `git ${args.join(" ")}`);
		const claims: Record<string, { kind: string; code: string[] }> = {};
		for (const n of ["a", "b", "c", "d", "e"]) claims[`§app/a${n}`] = { kind: "surface", code: ["src/a.ts"] };
		for (const f of ["b", "c", "d"]) claims[`§app/${f}`] = { kind: "surface", code: [`src/${f}.ts`] };
		put(".sova/spec/manifest.json", JSON.stringify({ formatVersion: 1, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, boundary: { include: ["src"], exclude: [] }, claims }));
		for (const id of Object.keys(claims)) put(`.sova/spec/claims/app/${id.slice(5)}.md`, `# ${id}\n\nText.\n`);
		for (const f of ["a", "b", "c", "d"]) put(`src/${f}.ts`, "1\n");
		put(".sova/spec/.gitignore", "/drafts/\n");
		git("init", "-q");
		git("add", "-A");
		git("commit", "-qm", "base");

		let state = (await censusStep(freshCensusState(), { cwd: project, toolName: "", input: undefined }, CORE)).state;
		put("src/a.ts", "2\n");
		const step = await censusStep(state, { cwd: project, toolName: "edit", input: {} }, CORE);
		assert.ok(step.result.text?.includes("New: src/a.ts → §app/aa, §app/ab, §app/ac (+2 more)"), step.result.text);
		assert.doesNotMatch(step.result.text ?? "", /Foreign|Rule:|foreign/);
		assert.deepEqual(step.state.said, { noDraft: true });
		state = step.state;

		// The census can't run (no trusted tool): one line, once per cause, until a census runs again.
		const missing = join(project, "no-core");
		const line = `${DIGEST_TAG} incomplete: trusted census unavailable; run census by hand`;
		put("src/x1.ts", "1\n");
		const f1 = await censusStep(state, { cwd: project, toolName: "edit", input: {} }, missing);
		assert.equal(f1.result.failure, line);
		put("src/x2.ts", "1\n");
		const f2 = await censusStep(f1.state, { cwd: project, toolName: "edit", input: {} }, missing);
		assert.equal(f2.result.failure, undefined, "the same cause again: silent");
		put("src/x3.ts", "1\n");
		const ok = await censusStep(f2.state, { cwd: project, toolName: "edit", input: {} }, CORE);
		assert.equal(ok.result.failure, undefined);
		assert.ok(ok.result.text?.includes("src/x3.ts"), ok.result.text);
		assert.equal(ok.state.failSaid, undefined, "a census that ran clears what was said");
		put("src/x4.ts", "1\n");
		const f3 = await censusStep(ok.state, { cwd: project, toolName: "edit", input: {} }, missing);
		assert.equal(f3.result.failure, line, "said again after a census ran");
		assert.doesNotMatch(JSON.stringify([f1, f2, f3]), /\[spec check\]/);

		const execs: string[][] = [];
		const io: SpecIO = { ...localIO, exec: (cmd, args, o) => (execs.push([cmd, ...args]), localIO.exec(cmd, args, o)) };
		const hook = new CensusHook({ io, core: () => CORE });
		await hook.prime(project);
		put("src/b.ts", "2\n");
		execs.length = 0;
		for (const toolName of CENSUS_SKIP_TOOLS) {
			await hook.before({ cwd: project, toolName, input: { path: "src/b.ts" } });
			assert.deepEqual(await hook.after({ cwd: project, toolName, input: { path: "src/b.ts" } }), {}, toolName);
		}
		assert.deepEqual(execs, [], "a skipped tool neither looks nor runs the census");
		assert.ok(!CENSUS_SKIP_TOOLS.has("bash") && !CENSUS_SKIP_TOOLS.has("edit") && !CENSUS_SKIP_TOOLS.has("write"));
		const first = await hook.after({ cwd: project, toolName: "bash", input: { command: "true" } });
		assert.ok(first.text?.includes("New: src/b.ts → §app/b") && first.text.includes(NO_DRAFT_NOTE), `the next writing call reports it: ${first.text}`);
		put("src/c.ts", "2\n");
		const second = await hook.after({ cwd: project, toolName: "edit", input: { path: "src/c.ts" } });
		assert.ok(second.text?.includes("New: src/c.ts → §app/c") && !second.text.includes(NO_DRAFT_NOTE), second.text);
		hook.reset();
		await hook.prime(project);
		put("src/d.ts", "2\n");
		const fresh = await hook.after({ cwd: project, toolName: "edit", input: { path: "src/d.ts" } });
		assert.ok(fresh.text?.includes(NO_DRAFT_NOTE), `a new session says it again: ${fresh.text}`);
	} finally {
		rmSync(project, { recursive: true, force: true });
	}
});

test("CensusHook on a real Git tree: bash-style writes are caught by the git delta; one digest per new file", async () => {
	mkdirSync(scratchRoot, { recursive: true });
	const project = mkdtempSync(join(scratchRoot, "spec-guard-"));
	try {
		const put = (rel: string, text: string) => {
			mkdirSync(dirname(join(project, rel)), { recursive: true });
			writeFileSync(join(project, rel), text);
		};
		const git = (...args: string[]) =>
			assert.equal(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-C", project, ...args]).status, 0, `git ${args.join(" ")}`);
		put(
			".sova/spec/manifest.json",
			JSON.stringify({
				formatVersion: 1,
				grammar: { claimsRoot: "claims/", directoryKinds: ["section"] },
				boundary: { include: ["src"], exclude: [] },
				claims: { "§app/shell": { kind: "surface", code: ["src/App.tsx"] } },
			}),
		);
		put(".sova/spec/claims/app/shell.md", "# §app/shell\n\nShell.\n");
		put("src/App.tsx", "1\n");
		put("README.md", "r\n");
		put(".sova/spec/.gitignore", "/drafts/\n");
		git("init", "-q");
		git("add", "-A");
		git("commit", "-qm", "base");

		const hook = new CensusHook({ core: () => CORE });
		const after = (toolName = "bash") => hook.after({ cwd: project, toolName, input: { command: "cat > f <<EOF" } });
		assert.deepEqual(await hook.prime(project), {}, "the baseline says nothing");
		put("README.md", "changed\n");
		const outside = await after();
		assert.equal(outside.text, `${DIGEST_TAG} 0 changed file(s) in the boundary, 0 unclaimed.\n${unmappedNote(["README.md"])}`, "a change outside the boundary no claim maps: one line");
		put("src/App.tsx", "2\n");
		const first = await after("edit");
		assert.ok(first.text?.startsWith(DIGEST_TAG), `first in-boundary change: ${JSON.stringify(first)}`);
		assert.ok(first.text?.includes("§app/shell"));
		assert.ok(first.text?.includes(NO_DRAFT_NOTE));
		put("src/App.tsx", "3\n");
		assert.deepEqual(await after(), {}, "the same file again: silent");
		put("src/extra.ts", "x\n");
		const fresh = await after();
		assert.ok(fresh.text?.includes("New: src/extra.ts → unclaimed"), JSON.stringify(fresh));
		git("add", "-A");
		git("commit", "-qm", "work");
		put("src/later.ts", "y\n");
		git("add", "-A");
		git("commit", "-qm", "more");
		const committed = await after();
		assert.ok(committed.text?.includes("src/later.ts"), `a file created and committed in one call still counts: ${JSON.stringify(committed)}`);
	} finally {
		rmSync(project, { recursive: true, force: true });
	}
});

test("the writing procedure: handed over whole with the first note of any kind, once; again after a compaction; never after the agent read it", async () => {
	mkdirSync(scratchRoot, { recursive: true });
	const project = mkdtempSync(join(scratchRoot, "spec-procedure-"));
	try {
		const put = (rel: string, text: string) => {
			mkdirSync(dirname(join(project, rel)), { recursive: true });
			writeFileSync(join(project, rel), text);
		};
		const git = (...args: string[]) =>
			assert.equal(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-C", project, ...args]).status, 0, `git ${args.join(" ")}`);
		put(".sova/spec/manifest.json", JSON.stringify({ formatVersion: 1, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, boundary: { include: ["src"], exclude: [] }, claims: { "§app/shell": { kind: "surface", code: ["src/App.tsx"] } } }));
		put(".sova/spec/claims/app/shell.md", "# §app/shell\n\nShell.\n");
		put("src/App.tsx", "1\n");
		put("README.md", "r\n");
		put(".sova/spec/.gitignore", "/drafts/\n");
		git("init", "-q");
		git("add", "-A");
		git("commit", "-qm", "base");
		const writing = readFileSync(procedurePath(CORE), "utf8").trimEnd();
		const agreed = `${AGREED_PROCEDURE_HEAD}; also at ${agreedProcedurePath(CORE)}):\n\n${readFileSync(join(CORE, "..", "AGREED.md"), "utf8").trimEnd()}`;
		assert.equal(procedurePath(CORE), join(CORE, "..", "WRITING.md"), "the copy beside the trusted tools: $core/../WRITING.md");
		let n = 0;
		const edit = async (hook: CensusHook, toolName = "bash") => {
			put(`src/f${++n}.ts`, "x\n");
			return hook.after({ cwd: project, toolName, input: { command: "cat > f <<EOF" } });
		};

		// The first note of any kind (here: an unmapped file outside the boundary) carries it, whole.
		const hook = new CensusHook({ core: () => CORE });
		await hook.prime(project);
		put("README.md", "changed\n");
		const first = await hook.after({ cwd: project, toolName: "bash", input: { command: "true" } });
		assert.ok(first.text?.startsWith(DIGEST_TAG), "the census note itself is unchanged");
		assert.equal(first.procedure, `${PROCEDURE_HEAD}; also at ${procedurePath(CORE)}):\n\n${writing}\n\n${agreed}`, "a chat's: the writing procedure, then the agreed list's");
		assert.ok(!first.text?.includes(PROCEDURE_HEAD), "never folded into the digest's own lines");
		// Once per session: later notes don't repeat it.
		const second = await edit(hook);
		assert.ok(second.text?.startsWith(DIGEST_TAG));
		assert.equal(second.procedure, undefined, "said once");
		// A compaction re-arms it: the next note hands it over again.
		hook.rearmProcedure();
		const silent = await hook.after({ cwd: project, toolName: "bash", input: { command: "true" } });
		assert.equal(silent.procedure, undefined, "a call with no note hands nothing over");
		const rearmed = (await edit(hook)).procedure;
		assert.ok(rearmed?.startsWith(PROCEDURE_HEAD) && rearmed.endsWith(agreed), "after a compaction, with the next note, both");

		// The agent read it itself first: no hand-over. A read tool, or a shell command that prints it.
		for (const [toolName, input] of [["read", { path: procedurePath(CORE) }], ["bash", { command: 'core=/a/core; cat "$core/../WRITING.md"' }]] as const) {
			const reader = new CensusHook({ core: () => CORE });
			await reader.prime(project);
			assert.deepEqual(await reader.after({ cwd: project, toolName, input }), {}, `${toolName}: the read itself is no note`);
			const note = await edit(reader);
			assert.ok(note.text?.startsWith(DIGEST_TAG));
			assert.equal(note.procedure, agreed, `${toolName}: read first, never handed over; the agreed list's, unread, still is`);
			assert.equal((await edit(reader)).procedure, undefined, `${toolName}: and that once`);
			// F4: read, then compacted, then a note: it is handed over again.
			reader.rearmProcedure();
			assert.ok((await edit(reader)).procedure?.includes(writing), `${toolName}: read before a compaction is not read after it`);
		}

		// It read only the agreed list's: the writing procedure alone. Both: nothing.
		const other = new CensusHook({ core: () => CORE });
		await other.prime(project);
		await other.after({ cwd: project, toolName: "read", input: { path: agreedProcedurePath(CORE) } });
		assert.equal((await edit(other)).procedure, `${PROCEDURE_HEAD}; also at ${procedurePath(CORE)}):\n\n${writing}`);
		const both = new CensusHook({ core: () => CORE });
		await both.prime(project);
		await both.after({ cwd: project, toolName: "bash", input: { command: 'cat "$core/../WRITING.md" "$core/../AGREED.md"' } });
		assert.equal((await edit(both)).procedure, undefined);

		// A reopened session whose history shows it told starts told; reset() alone starts untold.
		const reopened = new CensusHook({ core: () => CORE });
		reopened.reset(true, true);
		await reopened.prime(project);
		assert.equal((await edit(reopened)).procedure, undefined);
		reopened.reset(true);
		await reopened.prime(project);
		assert.equal((await edit(reopened)).procedure, agreed, "a chat told only the writing procedure (before this file existed) gets the other");
		reopened.reset();
		await reopened.prime(project);
		assert.ok((await edit(reopened)).procedure);

		// An older install without the file: a one-line pointer, still once.
		const missing: SpecIO = { ...localIO, readFile: (path) => (/(WRITING|AGREED)\.md$/.test(path) ? (() => { throw new Error("ENOENT"); })() : localIO.readFile(path)) };
		const older = new CensusHook({ io: missing, core: () => CORE });
		await older.prime(project);
		assert.equal(
			(await edit(older)).procedure,
			`${PROCEDURE_HEAD}): before your next edit that changes behavior, read ${procedurePath(CORE)}.\n\n${AGREED_PROCEDURE_HEAD}): before your next edit that changes behavior, read ${agreedProcedurePath(CORE)}.`,
		);
		assert.equal((await edit(older)).procedure, undefined);

		// A worker: its Workers section first.
		const worker = new CensusHook({ core: () => CORE, worker: true });
		await worker.prime(project);
		const told = (await edit(worker)).procedure!;
		assert.ok(told.startsWith(`${PROCEDURE_HEAD}; also at ${procedurePath(CORE)}; you are a worker, so its Workers section comes first):\n\n## Workers\n`), told.slice(0, 200));
		assert.ok(told.includes("If you are a worker: a parent session started you"));
		assert.equal(told.split("\n").filter((l) => l.startsWith("Before coding:")).length, 1, "the whole procedure still follows");
		// Never the agreed list's: not with its own hand-over, not after it, not after a compaction.
		assert.equal((await edit(worker)).procedure, undefined, "nothing left to hand a worker");
		worker.rearmProcedure();
		for (const text of [told, (await edit(worker)).procedure!]) assert.ok(text.startsWith(PROCEDURE_HEAD) && !text.includes(AGREED_PROCEDURE_HEAD));
	} finally {
		rmSync(project, { recursive: true, force: true });
	}
});

test("a main chat's first touch of a draft holding an agreed list hands over WRITING.md and AGREED.md once, and a second touch gets nothing", async () => {
	mkdirSync(scratchRoot, { recursive: true });
	const project = mkdtempSync(join(scratchRoot, "spec-listed-"));
	try {
		const put = (rel: string, text: string) => {
			mkdirSync(dirname(join(project, rel)), { recursive: true });
			writeFileSync(join(project, rel), text);
		};
		const git = (...args: string[]) =>
			assert.equal(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-C", project, ...args]).status, 0, `git ${args.join(" ")}`);
		put(".sova/spec/manifest.json", JSON.stringify({ formatVersion: 1, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, boundary: { include: ["src"], exclude: [] }, claims: { "§app/shell": { kind: "surface", code: ["src/App.tsx"] } } }));
		put(".sova/spec/claims/app/shell.md", "# §app/shell\n\nShell.\n");
		put("src/App.tsx", "1\n");
		put("README.md", "r\n");
		put(".sova/spec/.gitignore", "/drafts/\n");
		put(".sova/spec/drafts/feat/draft.json", "{}\n");
		put(".sova/spec/drafts/feat/agreed.md", "- A1. You said (ab12cd34): \"x\".\n");
		put(".sova/spec/drafts/feat/first-wording/claims/app/shell.md", "# §app/shell\n");
		put(".sova/spec/drafts/feat/reports/check.md", "checked\n");
		put(".sova/spec/drafts/plain/draft.json", "{}\n");
		put(".sova/spec/drafts/plain/reports/check.md", "checked\n");
		git("init", "-q", "-b", "master");
		git("add", "-A");
		git("commit", "-qm", "base");

		const writing = readFileSync(procedurePath(CORE), "utf8").trimEnd();
		const agreed = `${AGREED_PROCEDURE_HEAD}; also at ${agreedProcedurePath(CORE)}):\n\n${readFileSync(join(CORE, "..", "AGREED.md"), "utf8").trimEnd()}`;
		const full = `${PROCEDURE_HEAD}; also at ${procedurePath(CORE)}):\n\n${writing}\n\n${agreed}`;
		const tool = join(CORE, "sova-spec-draft.mjs");
		const touch = (hook: CensusHook, toolName = "read", input: unknown = { path: ".sova/spec/drafts/feat/agreed.md" }, resultText?: string) =>
			hook.after({ cwd: project, toolName, input, ...(resultText ? { resultText } : {}) });
		const readOf = (path: string) => ({ path });

		// Reading the draft's list: the writing procedure and AGREED.md, attached to that call's result; a second touch gets nothing.
		let hook = new CensusHook({ core: () => CORE });
		let r = await touch(hook);
		assert.equal(r.procedure, full, "the pair, whole, on the first read of the list");
		assert.equal(r.text, undefined, "no census note: the hand-over rides the call's result");
		assert.deepEqual(await touch(hook, "read", readOf(".sova/spec/drafts/feat/reports/check.md")), {}, "second touch: nothing");
		assert.deepEqual(await touch(hook, "bash", { command: "cat .sova/spec/drafts/feat/agreed.md" }), {}, "still nothing");

		// Reading first-wording, listing reports, a shell read/list, each as a first touch.
		for (const [toolName, input] of [
			["read", readOf(".sova/spec/drafts/feat/first-wording/claims/app/shell.md")],
			["read", readOf(join(project, ".sova/spec/drafts/feat/agreed.md"))],
			["ls", { path: ".sova/spec/drafts/feat/reports" }],
			["ls", { path: ".sova/spec/drafts" }],
			["grep", { pattern: "A1", path: ".sova/spec/drafts/feat/reports" }],
			["find", { pattern: "*.md", path: ".sova/spec/drafts/feat" }],
			["bash", { command: `cat .sova/spec/drafts/feat/agreed.md` }],
			["bash", { command: `ls .sova/spec/drafts/feat/reports` }],
			["bash", { command: `cd ${project} && grep -n A1 .sova/spec/drafts/feat/agreed.md` }],
			["spec", { op: "read", id: "§app/shell", draft: "feat" }],
			["spec", { op: "read", id: "§app/shell", draft: "feat", root: project }],
		] as [string, unknown][]) {
			hook = new CensusHook({ core: () => CORE });
			assert.equal((await touch(hook, toolName, input)).procedure, full, `${toolName} ${JSON.stringify(input)}: first touch hands it over`);
			assert.deepEqual(await touch(hook, "read", readOf(".sova/spec/drafts/feat/agreed.md")), {}, `${toolName}: the second touch gets nothing`);
		}

		// Ordinary shell calls that name the draft path only in their input text or its result text.
		const textTouches: [string, string, string?][] = [
			["bash", "for f in .sova/spec/drafts/feat/reports/*.md; do cat $f; done"],
			["bash", "D=.sova/spec/drafts/feat; cat $D/agreed.md"],
			["bash", `find .sova/spec -name "*.md"`, ".sova/spec/drafts/feat/agreed.md\n.sova/spec/drafts/plain/reports/check.md\n"],
			["bash", "ls -R .sova", ".sova:\n\n.sova/spec:\ndrafts\n\n.sova/spec/drafts:\nfeat  plain\n\n.sova/spec/drafts/feat:\nagreed.md  draft.json\n"],
		];
		for (const [toolName, command, resultText] of textTouches) {
			hook = new CensusHook({ core: () => CORE });
			assert.equal((await touch(hook, toolName, { command }, resultText)).procedure, full, `${command}: first touch hands it over`);
			assert.deepEqual(await touch(hook, "read", readOf(".sova/spec/drafts/feat/agreed.md")), {}, `${command}: once`);
		}

		// Running the draft tool on the listed draft: status, check, reworded, evidence, decision, land, drafts.
		const runs = [
			`node "${tool}" status feat --root ${project} --json`,
			`node "${tool}" check feat --root ${project} --json`,
			`node "${tool}" diff feat --root ${project} --json`,
			`node "${tool}" reworded feat --root ${project} --json`,
			`node "${tool}" first-wording feat --root ${project} --json`,
			`node "${tool}" evidence feat --id '§a/b' --by t --verification v --note --root ${project} --json`,
			`node "${tool}" decision feat --id '§a/b' --decision '{}' --root ${project} --json`,
			`node "${tool}" land --commit HEAD --by t --verification v --draft feat --root ${project} --json`,
			`node "${tool}" drafts --root ${project} --json`,
		];
		for (const command of runs) {
			hook = new CensusHook({ core: () => CORE });
			assert.ok((await touch(hook, "bash", { command })).procedure?.startsWith(PROCEDURE_HEAD), command);
			assert.deepEqual(await touch(hook, "read", readOf(".sova/spec/drafts/feat/agreed.md")), {}, `${command}: once`);
		}
		// The draft tool through a variable path, as a chat runs its copy of the tools.
		hook = new CensusHook({ core: () => CORE });
		assert.ok((await touch(hook, "bash", { command: `d="${tool}"; node $d status feat --root . --json` })).procedure?.startsWith(PROCEDURE_HEAD), "a variable path runs the draft tool too");

		// A draft without an agreed list hands nothing, and leaves the listed draft's first touch still to come.
		hook = new CensusHook({ core: () => CORE });
		assert.deepEqual(await touch(hook, "read", readOf(".sova/spec/drafts/plain/reports/check.md")), {}, "no agreed list: nothing");
		assert.deepEqual(await touch(hook, "bash", { command: `node "${tool}" status plain --root ${project} --json` }), {}, "no agreed list via the draft tool: nothing");
		assert.deepEqual(await touch(hook, "bash", { command: `node "${tool}" status nope --root ${project} --json` }), {}, "no such draft: nothing");
		assert.equal((await touch(hook, "read", readOf(".sova/spec/drafts/feat/agreed.md"))).procedure, full, "the listed draft still gets its first touch later");

		// A worker hands nothing over on a draft touch (its own procedure comes with its first census note).
		hook = new CensusHook({ core: () => CORE, worker: true });
		assert.deepEqual(await touch(hook), {}, "worker read: nothing");
		assert.deepEqual(await touch(hook, "bash", { command: `node "${tool}" status feat --root ${project} --json` }), {}, "worker draft tool: nothing");

		// Already read AGREED.md: the draft touch gets nothing. Already read WRITING.md alone: only AGREED.md follows.
		hook = new CensusHook({ core: () => CORE });
		assert.deepEqual(await touch(hook, "read", readOf(agreedProcedurePath(CORE))), {}, "reading AGREED.md itself is no note");
		assert.deepEqual(await touch(hook), {}, "already read AGREED.md: the draft touch gets nothing");
		hook = new CensusHook({ core: () => CORE });
		await touch(hook, "read", readOf(procedurePath(CORE)));
		assert.equal((await touch(hook)).procedure, agreed, "read WRITING.md itself: the unread AGREED.md still follows");

		// A compaction re-arms it: the next draft touch hands it over again.
		hook = new CensusHook({ core: () => CORE });
		assert.equal((await touch(hook)).procedure, full);
		assert.deepEqual(await touch(hook), {}, "said once before compaction");
		hook.rearmProcedure();
		assert.equal((await touch(hook)).procedure, full, "again after a compaction");

		// End review off: the agreed list's hand-over carries its notice.
		hook = new CensusHook({ core: () => CORE, endReview: () => false });
		const off = (await touch(hook)).procedure!;
		assert.ok(off.includes("End review is off on this computer: do not run the end check and do not show a differences card"), off);
		assert.ok(off.includes(AGREED_PROCEDURE_HEAD), "AGREED.md still follows the notice");

		// A census hand-over already made: no draft touch second hand-over.
		hook = new CensusHook({ core: () => CORE });
		await hook.prime(project);
		put("README.md", "changed\n");
		assert.equal((await hook.after({ cwd: project, toolName: "bash", input: { command: "true" } })).procedure, full);
		assert.deepEqual(await touch(hook), {}, "already handed over with the census note");

		// A plain draft path in the input or result text: naming one by accident (echo) counts as one early hand-over.
		assert.equal(await touchesListedDraft({ cwd: project, toolName: "bash", input: { command: `echo .sova/spec/drafts/feat/agreed.md` } }), true);
		assert.equal(await touchesListedDraft({ cwd: project, toolName: "bash", input: { command: "find .sova/spec -name '*.md'" }, resultText: ".sova/spec/drafts/feat/agreed.md\n" }), true);
		assert.equal(await touchesListedDraft({ cwd: project, toolName: "bash", input: { command: "true" }, resultText: ".sova/spec/drafts/plain/reports/check.md\n" }), false, "a draft without an agreed list: nothing");
		assert.equal(await touchesListedDraft({ cwd: project, toolName: "read", input: { path: "src/App.tsx" } }), false);
		assert.equal(await touchesListedDraft({ cwd: project, toolName: "read", input: { path: ".sova/spec/drafts/plain/reports/check.md" } }), false);
		assert.equal(await touchesListedDraft({ cwd: project, toolName: "read", input: { path: ".sova/spec/drafts/feat/agreed.md" } }), true);
	} finally {
		rmSync(project, { recursive: true, force: true });
	}
});

test("a takeover chat outside a worktree hands over on a relative draft path in input or result text; the call's folders and tracked worktrees are bases", async () => {
	mkdirSync(scratchRoot, { recursive: true });
	const root = mkdtempSync(join(scratchRoot, "spec-bases-"));
	const main = join(root, "main");
	const wt = join(root, "wt");
	const wt2 = join(root, "wt2");
	try {
		const put = (at: string, rel: string, text: string) => {
			mkdirSync(dirname(join(at, rel)), { recursive: true });
			writeFileSync(join(at, rel), text);
		};
		const git = (at: string, ...args: string[]) =>
			assert.equal(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-C", at, ...args]).status, 0, args.join(" "));
		put(main, "README.md", "r\n");
		git(main, "init", "-q", "-b", "master");
		git(main, "add", "-A");
		git(main, "commit", "-qm", "base");
		git(main, "worktree", "add", "-q", "-b", "feat", wt);
		git(main, "worktree", "add", "-q", "-b", "other", wt2);
		put(wt, ".sova/spec/drafts/spec-agreed/agreed.md", "- A1. You said (ab12cd34): \"x\".\n");
		put(main, ".sova/spec/drafts/spec-agreed/draft.json", "{}\n");
		put(wt2, ".sova/spec/drafts/plain/draft.json", "{}\n");

		const call = (command: string, opts: { resultText?: string; worktreePaths?: string[] } = {}) =>
			touchesListedDraft({ cwd: main, toolName: "bash", input: { command }, ...opts });
		const firstThree: [string, string][] = [
			[`cd ${wt} && cat .sova/spec/drafts/spec-agreed/agreed.md`, ""],
			[`cd ${wt} && find .sova/spec/drafts -name agreed.md`, ".sova/spec/drafts/spec-agreed/agreed.md\n"],
			[`git -C ${wt} status --short --ignored`, "?? .sova/spec/drafts/spec-agreed/agreed.md\n"],
		];
		for (const [command, resultText] of firstThree) {
			assert.equal(await call(command, { resultText }), true, `without tracked worktrees: ${command}`);
			assert.equal(await call(command, { resultText, worktreePaths: [wt] }), true, `with tracked worktrees: ${command}`);
		}
		const variable = `W="${wt}"; cd "$W"; ls .sova/spec/drafts/spec-agreed`;
		assert.equal(await call(variable), false, "the variable form needs the tracked worktree");
		assert.equal(await call(variable, { worktreePaths: [wt] }), true, "the variable form resolves against the tracked worktree");

		// Two trees where the same draft exists and only the worktree's holds agreed.md; a second worktree holds neither.
		assert.equal(await call(`git -C ${wt} status --short --ignored`, { resultText: "?? .sova/spec/drafts/spec-agreed/agreed.md\n", worktreePaths: [wt2, wt] }), true, "the listed tree is checked after unlisted ones");
		assert.equal(await call(`git -C ${wt2} status --short --ignored`, { resultText: "?? .sova/spec/drafts/plain/draft.json\n", worktreePaths: [wt2, wt] }), false, "a draft without an agreed list: nothing");
		assert.equal(await touchesListedDraft({ cwd: main, toolName: "read", input: { path: ".sova/spec/drafts/spec-agreed/agreed.md" }, worktreePaths: [wt] }), true, "a relative read path under the tracked worktree");

		// Repeated names are deduplicated before any file is looked at; unique names are capped.
		const repeated = Array.from({ length: 20_000 }, () => ".sova/spec/drafts/plain").join(" ");
		let exists = 0;
		const counting: SpecIO = { ...localIO, exists: (p) => (exists++, localIO.exists(p)) };
		const started = Date.now();
		assert.equal(await touchesListedDraft({ cwd: main, toolName: "bash", input: { command: `echo ${repeated}` }, worktreePaths: [wt] }, counting), false);
		const elapsed = Date.now() - started;
		assert.ok(exists <= 2, `deduplicated: ${exists} exists calls`);
		assert.ok(elapsed < 2000, `bounded cost: ${elapsed} ms`);
		let manyExists = 0;
		const countingMany: SpecIO = { ...localIO, exists: (p) => (manyExists++, localIO.exists(p)) };
		const many = Array.from({ length: 500 }, (_, i) => `.sova/spec/drafts/plain${i}`).join(" ");
		assert.equal(await touchesListedDraft({ cwd: main, toolName: "bash", input: { command: `echo ${many}` }, worktreePaths: [wt] }, countingMany), false);
		assert.ok(manyExists <= 128, `capped unique names: ${manyExists} exists calls`);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("readsProcedure, workerFirst and procedureToldIn: a self-read, a worker's order, and what a session's history shows since its last compaction", () => {
	assert.ok(readsProcedure("read", { path: "/h/.pi/agent/extensions/spec/WRITING.md" }));
	assert.ok(readsProcedure("Read", { file_path: "WRITING.md" }));
	assert.ok(readsProcedure("bash", { command: 'core=/x; sed -n 1,80p "$core/../WRITING.md"' }));
	assert.ok(readsProcedure("bash", { command: "cd /p && head -100 pi-config/extensions/spec/WRITING.md" }));
	assert.ok(!readsProcedure("bash", { command: "echo WRITING.md" }), "naming it is no read");
	assert.ok(!readsProcedure("bash", { command: "cat NOTWRITING.md" }));
	assert.ok(!readsProcedure("read", { path: "/p/docs/PROMOTE.md" }));
	assert.ok(!readsProcedure("edit", { path: "/p/WRITING.md" }), "an edit is no read");
	assert.equal(workerFirst("# T\n\nA.\n\n## Workers\n\nW.\n"), "## Workers\n\nW.\n\n# T\n\nA.");
	assert.equal(workerFirst("# T\n\nA."), "# T\n\nA.", "no Workers section: as it is");
	// The agreed list's file, by name: neither stands for the other.
	assert.ok(readsProcedure("read", { path: "/a/spec/AGREED.md" }, AGREED_PROCEDURE_FILE));
	assert.ok(!readsProcedure("read", { path: "/a/spec/WRITING.md" }, AGREED_PROCEDURE_FILE));
	assert.ok(!readsProcedure("read", { path: "/a/spec/AGREED.md" }));
	const result = (text: string) => ({ type: "message", message: { role: "toolResult", content: [{ type: "text", text }] } });
	const call = (name: string, args: object) => ({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", name, arguments: args }] } });
	assert.equal(procedureToldIn([]), false);
	assert.equal(procedureToldIn([result(`out\n${DIGEST_TAG} x\n\n${PROCEDURE_HEAD}; also at /c/../WRITING.md):\n\nbody`)]), true, "handed over in a tool result");
	assert.equal(procedureToldIn([call("read", { path: "/a/spec/WRITING.md" })]), true, "read by the agent");
	assert.equal(procedureToldIn([result(`${PROCEDURE_HEAD}; …`), { type: "compaction" }]), false, "a compaction starts afresh");
	assert.equal(procedureToldIn([result(`${PROCEDURE_HEAD}; …`)], AGREED_PROCEDURE_FILE), false);
	assert.equal(procedureToldIn([result(`${AGREED_PROCEDURE_HEAD}; …`)], AGREED_PROCEDURE_FILE), true);
	assert.equal(procedureToldIn([call("read", { path: "/a/spec/AGREED.md" }), { type: "compaction" }], AGREED_PROCEDURE_FILE), false);
	assert.equal(procedureToldIn([{ type: "compaction" }, call("bash", { command: "cat x/WRITING.md" })]), true);
	assert.equal(procedureToldIn([{ type: "message", message: { role: "user", content: [{ type: "text", text: PROCEDURE_HEAD }] } }]), false, "only a tool result counts, never a user's words");
});

test("a manifest.json in a Git conflict: the census says to run merge-manifest, then the one recovery, once per conflict", async () => {
	assert.deepEqual(unmergedPaths("UU .sova/spec/manifest.json\0 M src/a.ts\0AA b\0"), [".sova/spec/manifest.json", "b"]);
	assert.equal(manifestConflict({ top: "/r", head: "a", files: {}, unmerged: ["sub/.sova/spec/manifest.json"] }), "sub/.sova/spec/manifest.json");
	assert.equal(manifestConflict({ top: "/r", head: "a", files: {} }), undefined);
	mkdirSync(scratchRoot, { recursive: true });
	const repo = mkdtempSync(join(scratchRoot, "spec-conflict-"));
	try {
		const put = (rel: string, text: string) => {
			mkdirSync(dirname(join(repo, rel)), { recursive: true });
			writeFileSync(join(repo, rel), text);
		};
		const git = (...args: string[]) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-C", repo, ...args], { encoding: "utf8" });
		const manifest = (id: string) => JSON.stringify({ formatVersion: 1, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, claims: { [id]: { kind: "note" } } }, null, 1);
		put(".sova/spec/manifest.json", manifest("§a/base"));
		git("init", "-q", "-b", "master");
		git("add", "-A");
		git("commit", "-qm", "base");
		git("checkout", "-qb", "side");
		put(".sova/spec/manifest.json", manifest("§a/side"));
		git("commit", "-qam", "side");
		git("checkout", "-q", "master");
		put(".sova/spec/manifest.json", manifest("§a/main"));
		git("commit", "-qam", "main");
		let state = (await censusStep(freshCensusState(), { cwd: repo, toolName: "", input: undefined }, CORE)).state;
		assert.notEqual(git("merge", "side").status, 0, "the merge conflicts");
		const first = await censusStep(state, { cwd: repo, toolName: "bash", input: { command: "git merge side" } }, CORE);
		assert.match(first.result.text ?? "", /\.sova\/spec\/manifest\.json is in conflict: run `node ".*sova-spec-draft\.mjs" merge-manifest --root .* --write --json` first/);
		assert.ok((first.result.text ?? "").includes(`If it refuses (manifest-conflict), or a claims file is in conflict: ${mergeRecovery("master")}. Never take a side before merge-manifest has run.`), first.result.text);
		assert.doesNotMatch(first.result.text ?? "", /merge-claims driver/, "no claim file conflicts, so no driver setup");
		state = first.state;
		assert.equal((await censusStep(state, { cwd: repo, toolName: "read", input: {} }, CORE)).result.text, undefined, "said once per conflict");
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
});

test("claim files alone in a Git conflict: the one recovery with the default branch, plus the merge-claims setup when it isn't configured", async () => {
	assert.deepEqual(claimsConflicts({ top: "/r", head: "a", files: {}, unmerged: [".sova/spec/claims/a/x.md", "sub/.sova/spec/claims/b.md", "src/c.ts", ".sova/spec/manifest.json"] }), [".sova/spec/claims/a/x.md", "sub/.sova/spec/claims/b.md"]);
	mkdirSync(scratchRoot, { recursive: true });
	const repo = mkdtempSync(join(scratchRoot, "spec-claims-conflict-"));
	// A clone's own config only: a merge-claims driver in the developer's global config would hide the setup line.
	const env = { global: process.env.GIT_CONFIG_GLOBAL, nosystem: process.env.GIT_CONFIG_NOSYSTEM };
	process.env.GIT_CONFIG_GLOBAL = join(repo, ".no-global-config");
	process.env.GIT_CONFIG_NOSYSTEM = "1";
	try {
		const put = (rel: string, text: string) => {
			mkdirSync(dirname(join(repo, rel)), { recursive: true });
			writeFileSync(join(repo, rel), text);
		};
		const git = (...args: string[]) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-C", repo, ...args], { encoding: "utf8" });
		put(".sova/spec/manifest.json", JSON.stringify({ formatVersion: 1, claims: { "§a/x": { kind: "note" } } }, null, 1));
		put(".sova/spec/claims/a/x.md", "# §a/x\n\nX says base.\n");
		git("init", "-q", "-b", "main");
		git("add", "-A");
		git("commit", "-qm", "base");
		git("checkout", "-qb", "side");
		put(".sova/spec/claims/a/x.md", "# §a/x\n\nX says side.\n");
		git("commit", "-qam", "side");
		git("checkout", "-q", "main");
		put(".sova/spec/claims/a/x.md", "# §a/x\n\nX says main.\n");
		git("commit", "-qam", "main");
		const conflictOnce = async () => {
			const state = (await censusStep(freshCensusState(), { cwd: repo, toolName: "", input: undefined }, CORE)).state;
			assert.notEqual(git("merge", "side").status, 0, "the merge conflicts");
			const text = (await censusStep(state, { cwd: repo, toolName: "bash", input: { command: "git merge side" } }, CORE)).result.text ?? "";
			git("merge", "--abort");
			return text;
		};
		const bare = await conflictOnce();
		assert.ok(bare.startsWith(`${DIGEST_TAG} .sova/spec/claims/a/x.md is in conflict: ${mergeRecovery("main")}.`), bare);
		assert.doesNotMatch(bare, /merge-manifest --root/, "the manifest merged: no merge-manifest step");
		assert.match(bare, /The merge-claims driver isn't set up here, so claim files merged line by line; to merge them per declaration from now on, add `\.sova\/spec\/claims\/\*\*\/\*\.md merge=sova-spec-claims` to \.gitattributes and run `git config merge\.sova-spec-claims\.driver 'node ".*sova-spec-draft\.mjs" merge-claims --root \. --base %O --ours %A --theirs %B --path %P --write'` once per clone\./);
		// The attribute in place: only the git config step is named.
		put(".gitattributes", ".sova/spec/claims/**/*.md merge=sova-spec-claims\n");
		git("add", ".gitattributes");
		git("commit", "-qm", "attr");
		const attrOnly = await conflictOnce();
		assert.doesNotMatch(attrOnly, /\.gitattributes/);
		assert.match(attrOnly, /to merge them per declaration from now on, run `git config merge\.sova-spec-claims\.driver/);
		// Both in place (a driver that conflicts anyway: the same declaration on both sides): the recovery alone.
		git("config", "merge.sova-spec-claims.driver", "false");
		const configured = await conflictOnce();
		assert.ok(configured.startsWith(`${DIGEST_TAG} .sova/spec/claims/a/x.md is in conflict: ${mergeRecovery("main")}.`), configured);
		assert.doesNotMatch(configured, /merge-claims driver/);
	} finally {
		for (const [k, v] of [["GIT_CONFIG_GLOBAL", env.global], ["GIT_CONFIG_NOSYSTEM", env.nosystem]] as const) if (v === undefined) delete process.env[k]; else process.env[k] = v;
		rmSync(repo, { recursive: true, force: true });
	}
});

test("digest: the new changed files outside the boundary that no claim maps get one line; mapped ones and the spec's own files don't", () => {
	const v = censusView({ outside: ["pi-config/usage-status/index.ts", "pi-config/x.ts", ".sova/spec/claims/app/a.md", "docs/a.md"], mappedOutside: [{ path: "pi-config/x.ts", claims: ["§app/worker"] }] });
	const text = digest(v, ["pi-config/usage-status/index.ts", "pi-config/x.ts", ".sova/spec/claims/app/a.md", "docs/a.md"], { reported: false }, true);
	assert.ok(text?.includes("Outside the boundary, no claim maps: pi-config/usage-status/index.ts, docs/a.md: spec any whose change a user sees"), text);
	assert.equal(text?.split("\n").filter((l) => l.startsWith("Outside the boundary")).length, 1, "one line");
	assert.doesNotMatch(text ?? "", /plumbing/);
	const many = Array.from({ length: 10 }, (_, i) => `docs/d${i}.md`);
	assert.equal(unmappedNote(many), `Outside the boundary, no claim maps: ${many.slice(0, 8).join(", ")} (+2 more): spec any whose change a user sees`);
	assert.ok(!text?.includes(".sova/spec/claims/app/a.md"), "the spec's own files are not behavior");
	assert.equal(digest(v, ["README.md"], { reported: true }, true), undefined, "only new files: said once per file");
	assert.equal(digest(censusView({ outside: null }), ["a.ts"], { reported: false }, true), undefined, "no boundary: nothing is outside");
});

test("SpecWriteGuard (M2-B-s2-1's shape): a rebase after evidence and a hand edit of the manifest are said at once; a merge, git and the draft tools are not", async () => {
	assert.ok(currentSpecPath("/w/.sova/spec/manifest.json") && currentSpecPath(".sova/spec/claims/app/x.md") && currentSpecPath("sub/.sova/spec/claims/a.md"));
	assert.ok(!currentSpecPath("/w/.sova/spec/drafts/d/spec/manifest.json") && !currentSpecPath("/w/.sova/spec/drafts/d/spec/claims/a.md") && !currentSpecPath("/w/src/claims/a.ts"));
	mkdirSync(scratchRoot, { recursive: true });
	const dir = mkdtempSync(join(scratchRoot, "spec-writes-"));
	const repo = join(dir, "repo");
	const wt = join(dir, "wt");
	try {
		const put = (at: string, rel: string, text: string) => {
			mkdirSync(dirname(join(at, rel)), { recursive: true });
			writeFileSync(join(at, rel), text);
		};
		const git = (at: string, ...args: string[]) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-C", at, ...args], { encoding: "utf8" });
		const head = (at: string) => git(at, "rev-parse", "HEAD").stdout.trim();
		const manifest = (evidence: string) =>
			JSON.stringify({ formatVersion: 1, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, boundary: { include: ["src"], exclude: [] }, claims: { "§a/x": { kind: "behavior", evidence, code: ["src/a.ts"] } } }, null, 1);
		mkdirSync(repo);
		put(repo, ".sova/spec/manifest.json", manifest("unreviewed"));
		put(repo, ".sova/spec/.gitignore", "drafts/\n");
		put(repo, "src/a.ts", "1\n");
		put(repo, ".sova/spec/claims/a/x.md", "# §a/x\n\nX.\n");
		git(repo, "init", "-q", "-b", "master");
		git(repo, "add", "-A");
		git(repo, "commit", "-qm", "base");
		git(repo, "worktree", "add", "-q", "-b", "feat", wt);
		put(wt, "src/a.ts", "2\n");
		git(wt, "commit", "-qam", "code");
		const code = head(wt);
		put(wt, ".sova/spec/drafts/d/draft.json", JSON.stringify({ evidence: [{ mode: "commit", commit: code, ids: [{ id: "§a/x" }] }] }));
		put(wt, ".sova/spec/manifest.json", manifest("verified"));
		git(wt, "commit", "-qam", "spec: promote d");
		put(repo, ".sova/spec/manifest.json", manifest("reviewed"));
		git(repo, "commit", "-qam", "master moves");

		const guard = new SpecWriteGuard();
		const bash = async (id: string, command: string, run: () => void) => {
			const call = { cwd: dir, toolName: "bash", input: { command } };
			await guard.before(id, call);
			run();
			return (await guard.after(id, call)).text;
		};
		// The merge PROMOTE.md asks for: evidence stays on the branch, nothing to say.
		const merged = await bash("m", `cd ${wt} && git merge master`, () => git(wt, "merge", "master"));
		assert.equal(merged, undefined);
		git(wt, "merge", "--abort");
		// The rebase: it stops on the manifest, and the evidence commit is already off the branch.
		const tip = head(wt);
		const census = new CensusHook({ core: () => CORE });
		const relay = new CensusHook({ core: () => CORE });
		for (const h of [census, relay]) await h.prime(wt);
		const call = { cwd: dir, toolName: "bash", input: { command: `cd ${wt} && git rebase master` } };
		await guard.before("r", call);
		assert.notEqual(git(wt, "rebase", "master").status, 0);
		const guarded = await guard.after("r", call);
		const rebased = guarded.text;
		assert.deepEqual(guarded.lost, [code]);
		// The census sees the same orphan (census --changed orphanedEvidence): said once, by the guard when it
		// saw the call; relayed by the census when it didn't (a worker's rebase, a later look).
		assert.doesNotMatch((await census.after({ cwd: wt, toolName: "bash", input: call.input, orphansSaid: guarded.lost })).text ?? "", /is no longer on this branch/);
		// Mid-rebase the manifest is in conflict (the census can't read it): the conflict note says abort, not merge-manifest.
		const midway = (await relay.after({ cwd: wt, toolName: "bash", input: call.input })).text ?? "";
		assert.match(midway, /\.sova\/spec\/manifest\.json is in conflict\. A rebase is under way: abort it \(`git rebase --abort`\) and merge master in instead/);
		assert.doesNotMatch(midway, /merge-manifest --root/);
		assert.equal(
			rebased,
			`${DIGEST_TAG} never rebase after evidence (PROMOTE.md): draft d's evidence commit ${code.slice(0, 12)} (§a/x) is no longer on this branch. Abort it (\`git rebase --abort\`) and merge master in instead.`,
		);
		// Resolving the conflict by hand is a direct write; so is a shell write; a draft's own files are not.
		const edit = (await guard.after("e", { cwd: dir, toolName: "edit", input: { path: join(wt, ".sova/spec/manifest.json") } })).text;
		assert.equal(edit, `${DIGEST_TAG} you wrote the current spec directly (${join(wt, ".sova/spec/manifest.json")}): undo it; change claims in a draft and promote (manifest conflicts: merge-manifest).`);
		assert.equal((await guard.after("e2", { cwd: wt, toolName: "write", input: { path: ".sova/spec/drafts/d/spec/manifest.json" } })).text, undefined);
		// Mid-rebase a shell write is the rebase's resolution: the file state (a Git operation under way) excuses it, whatever the command says.
		assert.equal(await bash("s", `cd ${wt} && printf x >> .sova/spec/claims/a.md`, () => put(wt, ".sova/spec/claims/a.md", "x")), undefined);
		assert.equal(await bash("p", `cd ${wt} && node "$core/sova-spec-draft.mjs" promote d --write`, () => put(wt, ".sova/spec/claims/a.md", "y")), undefined, "the draft tools write the current spec");
		assert.equal(await bash("c", `cd ${wt} && git checkout master -- .sova/spec/manifest.json`, () => git(wt, "checkout", "master", "--", ".sova/spec/manifest.json")), undefined);
		git(wt, "rebase", "--abort");
		assert.equal(head(wt), tip);
		// With no Git operation under way, a shell write is a direct write; git restoring HEAD's bytes is not.
		const shell = await bash("s2", `cd ${wt} && printf x >> .sova/spec/claims/a.md`, () => put(wt, ".sova/spec/claims/a.md", "x"));
		assert.match(shell ?? "", /you wrote the current spec directly \(\.sova\/spec\/claims\/a\.md\)/);
		assert.equal(await bash("s3", `cd ${wt} && git checkout -- .sova/spec/claims/a.md`, () => git(wt, "checkout", "--", ".sova/spec/claims/a.md")), undefined);
		// A reset (no rebase under way) past the evidence: restore the branch.
		const later = new CensusHook({ core: () => CORE });
		await later.prime(wt);
		const reset = await bash("h", `git -C ${wt} reset -q --hard HEAD~2`, () => git(wt, "reset", "-q", "--hard", "HEAD~2"));
		// A census that didn't see the guard's line relays census --changed orphanedEvidence, once.
		const relayed = (await later.after({ cwd: wt, toolName: "bash", input: {} })).text ?? "";
		assert.match(relayed, new RegExp(`never rebase after evidence \\(PROMOTE\\.md\\): draft d's evidence commit ${code.slice(0, 12)} \\(§a/x\\) is no longer on this branch\\. If a rebase is under way: Abort it \\(\`git rebase --abort\`\\) and merge master in instead\\. If not: find the pre-rebase tip in \`git reflog\`\\. With no uncommitted changes \\(commit them first\\), restore the old tip: \`git reset --hard <that tip>\`; then merge master in instead\\.`));
		assert.doesNotMatch(relayed, /ORIG_HEAD/);
		put(wt, "src/c.ts", "c\n");
		assert.doesNotMatch((await later.after({ cwd: wt, toolName: "bash", input: {} })).text ?? "", /is no longer on this branch/, "said once");
		assert.match(reset ?? "", new RegExp(`evidence commit ${code.slice(0, 12)} \\(§a/x\\) is no longer on this branch\\. With no uncommitted changes \\(commit them first\\), restore the old tip: \`git reset --hard ${tip}\`; then merge master in instead\\.$`));
		// A commit on top keeps the evidence: silent.
		git(wt, "reset", "-q", "--hard", tip);
		assert.equal(await bash("k", `cd ${wt} && git commit -q --allow-empty -m more`, () => git(wt, "commit", "-q", "--allow-empty", "-m", "more")), undefined);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("driftNote: promote's driftWarnings (--json or text form) are relayed as a warning; other calls and an empty list stay silent", () => {
	const w = 'the draft removed "≥80%" from §a/x, but §a/y still says it: read them; if the fact changed, change it there too (each is a foreign §)';
	const json = JSON.stringify({ name: "d", ids: ["§a/x"], driftWarnings: [w, 'a "quoted ] bracket"'], meta: [] }, null, 2);
	assert.deepEqual(driftWarningsIn(`noise [1]\n${json}`), [w, 'a "quoted ] bracket"']);
	assert.deepEqual(driftWarningsIn(`promote d: §a/x (written)\n  warn drift: ${w}\n`), [w]);
	const promote = { command: 'node "$core/sova-spec-draft.mjs" promote d --plan abc --write --json' };
	const note = driftNote("bash", promote, [{ type: "text", text: json }]);
	assert.match(note ?? "", /^\[spec census\] promote's drift warnings: \(1\) the draft removed "≥80%" from §a\/x, but §a\/y still says it/);
	assert.match(note ?? "", /For each: change the stale § in a draft and promote, or say why it stays\.$/);
	assert.doesNotMatch(note ?? "", /Also changes|\[spec check\]/);
	assert.equal(driftNote("bash", promote, [{ type: "text", text: JSON.stringify({ driftWarnings: [] }) }]), undefined);
	assert.equal(driftNote("bash", { command: "cat out.json" }, [{ type: "text", text: json }]), undefined);
	assert.equal(driftNote("read", promote, [{ type: "text", text: json }]), undefined);
});

test("F6/F7: the census follows the tree a call writes in (a parent's `cd <worktree> && …`, an edit's path); a worktree's draft is its workers' too", async () => {
	mkdirSync(scratchRoot, { recursive: true });
	const dir = mkdtempSync(join(scratchRoot, "spec-f6-"));
	const repo = join(dir, "repo");
	const wt = join(dir, "wt");
	try {
		const put = (at: string, rel: string, text: string) => {
			mkdirSync(dirname(join(at, rel)), { recursive: true });
			writeFileSync(join(at, rel), text);
		};
		const git = (at: string, ...args: string[]) => assert.equal(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-C", at, ...args]).status, 0, args.join(" "));
		mkdirSync(repo);
		put(repo, ".sova/spec/manifest.json", JSON.stringify({ formatVersion: 1, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, boundary: { include: ["src"], exclude: [] }, claims: { "§app/shell": { kind: "surface", code: ["src/App.tsx"] } } }));
		put(repo, ".sova/spec/claims/app/shell.md", "# §app/shell\n\nShell.\n");
		put(repo, "src/App.tsx", "1\n");
		put(repo, "src/Other.tsx", "1\n");
		git(repo, "init", "-q", "-b", "master");
		git(repo, "add", "-A");
		git(repo, "commit", "-qm", "base");
		git(repo, "worktree", "add", "-q", "-b", "feat", wt);
		const hook = new CensusHook({ core: () => CORE });
		await hook.prime(repo);
		const bash = { cwd: repo, toolName: "bash", input: { command: `cd ${wt} && printf '2\\n' > src/App.tsx` } };
		await hook.before(bash);
		writeFileSync(join(wt, "src/App.tsx"), "2\n");
		const r = await hook.after(bash);
		assert.match(r.text ?? "", /\[spec census\] 1 changed file\(s\) in the boundary/, "the worktree's first edit is a delta, not its baseline");
		assert.match(r.text ?? "", /src\/App\.tsx → §app\/shell/);
		const edit = { cwd: repo, toolName: "edit", input: { path: join(wt, "src/Other.tsx") } };
		await hook.before(edit);
		writeFileSync(join(wt, "src/Other.tsx"), "2\n");
		assert.match((await hook.after(edit)).text ?? "", /New: src\/Other\.tsx → unclaimed/);
		// F7: a draft the parent made in the worktree is the worker's too (its session started later, its
		// commands never created it): no false "No draft yet".
		assert.equal(spawnSync("node", [join(CORE, "sova-spec-draft.mjs"), "new", "task", "--write", "--root", wt, "--json"]).status, 0);
		const worker = new CensusHook({ core: () => CORE });
		await worker.prime(wt);
		writeFileSync(join(wt, "src/New.tsx"), "new\n");
		const w = await worker.after({ cwd: wt, toolName: "bash", input: { command: "true" }, commands: [], sessionStart: new Date(Date.now() + 60_000).toISOString() });
		assert.match(w.text ?? "", /changed file\(s\) in the boundary/);
		assert.doesNotMatch(w.text ?? "", /No draft yet/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("two trees failing with different causes in one call: both lines are said", async () => {
	mkdirSync(scratchRoot, { recursive: true });
	const dir = mkdtempSync(join(scratchRoot, "spec-2fail-"));
	try {
		const make = (name: string) => {
			const at = join(dir, name);
			mkdirSync(join(at, ".sova/spec/claims"), { recursive: true });
			mkdirSync(join(at, "src"), { recursive: true });
			writeFileSync(join(at, ".sova/spec/manifest.json"), JSON.stringify({ formatVersion: 1, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, boundary: { include: ["src"], exclude: [] }, claims: {} }));
			writeFileSync(join(at, "src/a.ts"), "1\n");
			for (const args of [["init", "-q", "-b", "master"], ["add", "-A"], ["commit", "-qm", "base"]])
				assert.equal(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-C", at, ...args]).status, 0);
			return at;
		};
		const a = make("a");
		const b = make("b");
		const io = { ...localIO, exec: (cmd: string, args: string[], opts: any) => cmd === "node" && args.includes("census") ? Promise.resolve(args.some((x) => x.endsWith("/a")) ? { stdout: "", code: 1 } : { stdout: "not json", code: 0 }) : localIO.exec(cmd, args, opts) };
		const hook = new CensusHook({ io, core: () => CORE });
		const edit = { cwd: a, toolName: "edit", input: { path: join(b, "src/a.ts") } };
		await hook.before(edit);
		writeFileSync(join(a, "src/a.ts"), "2\n");
		writeFileSync(join(b, "src/a.ts"), "2\n");
		const r = await hook.after(edit);
		assert.match(r.failure ?? "", /incomplete: the census produced no output/);
		assert.match(r.failure ?? "", /incomplete: unusable census output/);
		assert.equal((r.failure ?? "").split("\n").length, 2);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

// ── Quiet notes: only the session's own changes, the census failure's cause, the write guard on file state ──

const G = ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"];
/** A committed project under the scratch root: boundary src, §app/x claims src/a.txt; drafts ignored. */
function quietProject(): string {
	mkdirSync(scratchRoot, { recursive: true });
	const at = mkdtempSync(join(scratchRoot, "spec-quiet-"));
	const put = (rel: string, text: string) => (mkdirSync(dirname(join(at, rel)), { recursive: true }), writeFileSync(join(at, rel), text));
	put(".sova/spec/manifest.json", JSON.stringify({ formatVersion: 1, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, boundary: { include: ["src"], exclude: [] }, claims: { "§app/x": { kind: "behavior", requires: [], code: ["src/a.txt"] } } }, null, 2));
	put(".sova/spec/claims/app/x.md", "# §app/x\n\nX does a thing.\n");
	put("src/a.txt", "a\n");
	put(".gitignore", ".sova/spec/drafts/\n");
	for (const args of [["init", "-q", "-b", "main"], ["add", "-A"], ["commit", "-qm", "base"]]) assert.equal(spawnSync("git", [...G, "-C", at, ...args]).status, 0);
	return at;
}
/** pi's two hooks around one tool call, as Sova's mode engine (server/modes/engine.ts) runs them; a bash call's command really runs in between. */
function quietSession(core = CORE) {
	const census = new CensusHook({ core: () => core });
	const guard = new SpecWriteGuard();
	const commands: string[] = [];
	let n = 0;
	const call = async (cwd: string, toolName: string, input: Record<string, unknown>, effect: () => void) => {
		const id = `q${n++}`;
		const c = { cwd, toolName, input };
		await guard.before(id, c);
		await census.before(c);
		effect();
		if (toolName === "bash") commands.push(input.command as string);
		const g = await guard.after(id, c);
		const r = await census.after({ ...c, orphansSaid: g.lost, commands });
		return [g.text, r.text, r.failure].filter(Boolean).join("\n");
	};
	return {
		prime: (cwd: string) => census.prime(cwd),
		bash: (cwd: string, command: string) => call(cwd, "bash", { command }, () => void spawnSync("bash", ["-c", command], { cwd })),
		edit: (cwd: string, rel: string, text: string) => call(cwd, "edit", { path: rel }, () => (mkdirSync(dirname(join(cwd, rel)), { recursive: true }), writeFileSync(join(cwd, rel), text))),
	};
}
const DRAFT_TOOL = join(CORE, "sova-spec-draft.mjs");
const directWrites = (text: string) => (text.match(/you wrote the current spec directly/g) ?? []).length;

test("a commit another process made between calls is no census note; the session's own edit and own commit still are, naming only its files", async () => {
	const foreign = (at: string) => {
		writeFileSync(join(at, "src/b.txt"), "theirs\n");
		writeFileSync(join(at, "src/a.txt"), "theirs\n");
		for (const args of [["add", "-A"], ["commit", "-qm", "elsewhere"]]) assert.equal(spawnSync("git", [...G, "-C", at, ...args]).status, 0);
	};
	const roots = [quietProject(), quietProject(), quietProject(), quietProject()];
	try {
		const [r1, r2, r3, r4] = roots as [string, string, string, string];
		let s = quietSession();
		await s.prime(r1);
		foreign(r1);
		const quiet = [await s.bash(r1, "ls"), await s.bash(r1, "git log -1 --oneline")].join("\n");
		assert.doesNotMatch(quiet, /\[spec census\]|No draft yet/, `read-only calls after another process's commit: ${quiet}`);

		s = quietSession();
		await s.prime(r2);
		foreign(r2);
		const own = await s.edit(r2, "src/c.txt", "mine\n");
		const neu = own.split("\n").find((l) => l.startsWith("New:")) ?? "";
		assert.match(neu, /src\/c\.txt → unclaimed/, own);
		assert.doesNotMatch(neu, /src\/a\.txt|src\/b\.txt/, `another process's files are not this session's: ${own}`);

		s = quietSession();
		await s.prime(r3);
		const committed = await s.bash(r3, `echo d > src/d.txt && git ${G.join(" ")} add src/d.txt && git ${G.join(" ")} commit -qm d`);
		assert.match(committed, /New: src\/d\.txt → unclaimed/, "a commit the session's own call made still counts");

		s = quietSession();
		await s.prime(r4);
		assert.match(await s.bash(r4, "echo n > src/new.txt"), /src\/new\.txt → unclaimed/, "a planted unclaimed file is still flagged");
	} finally {
		for (const r of roots) rmSync(r, { recursive: true, force: true });
	}
});

test("a call that never ran (blocked or aborted: no tool_result) is closed by its id: another process's later commit is no note; an errored call's own write still is", async () => {
	const foreign = (at: string) => {
		writeFileSync(join(at, "src/b.txt"), "theirs\n");
		writeFileSync(join(at, "src/a.txt"), "theirs\n");
		for (const args of [["add", "-A"], ["commit", "-qm", "elsewhere"]]) assert.equal(spawnSync("git", [...G, "-C", at, ...args]).status, 0);
	};
	const roots = [quietProject(), quietProject()];
	try {
		const [r1, r2] = roots as [string, string];
		let hook = new CensusHook({ core: () => CORE });
		await hook.prime(r1);
		await hook.before({ id: "a", cwd: r1, toolName: "bash", input: { command: "true" } });
		hook.close("a");
		foreign(r1);
		const b = { id: "b", cwd: r1, toolName: "bash", input: { command: "git log -1 --oneline" } };
		await hook.before(b);
		const quiet = await hook.after(b);
		assert.doesNotMatch(`${quiet.text ?? ""}`, /\[spec census\]|No draft yet/, `after a closed call and another process's commit: ${quiet.text}`);

		// An errored call (its tool_result comes): its own write is still its own.
		hook = new CensusHook({ core: () => CORE });
		await hook.prime(r2);
		const c = { id: "c", cwd: r2, toolName: "bash", input: { command: "echo own > src/own.txt && false" } };
		await hook.before(c);
		writeFileSync(join(r2, "src/own.txt"), "own\n");
		const own = await hook.after(c);
		hook.close("c");
		assert.match(own.text ?? "", /New: src\/own\.txt → unclaimed/, `${own.text}`);
	} finally {
		for (const r of roots) rmSync(r, { recursive: true, force: true });
	}
});

test("a `node` on PATH that exits 1 (an untrusted mise.toml's shim) doesn't stop the census; a census that does crash says why: its first stderr line", async () => {
	const at = quietProject();
	const shim = mkdtempSync(join(scratchRoot, "node-shim-"));
	const broken = mkdtempSync(join(scratchRoot, "broken-core-"));
	const path = process.env.PATH;
	try {
		writeFileSync(join(shim, "node"), "#!/bin/sh\necho 'mise ERROR Config file /x/mise.toml is not trusted. Trust it with `mise trust`.' >&2\nexit 1\n", { mode: 0o755 });
		let s = quietSession();
		await s.prime(at);
		process.env.PATH = `${shim}:${path}`;
		const ran = await s.edit(at, "src/c.txt", "mine\n");
		process.env.PATH = path;
		assert.match(ran, /New: src\/c\.txt → unclaimed/, `the census ran: ${ran}`);
		assert.doesNotMatch(ran, /incomplete/);
		writeFileSync(join(broken, "sova-spec.mjs"), "process.stderr.write('warming up\\nError: cannot read the claim map (EACCES)\\n'); process.exit(1);\n");
		s = quietSession(broken);
		await s.prime(at);
		const text = await s.edit(at, "src/e.txt", "mine\n");
		assert.match(text, /\[spec census\] incomplete: .*cannot read the claim map \(EACCES\)/, text);
	} finally {
		process.env.PATH = path;
		for (const d of [at, shim, broken]) rmSync(d, { recursive: true, force: true });
	}
});

test("the write guard reads file state: a promote through a wrapper script and `git checkout --ours` through a shell function in a merge are not direct writes; sed -i on claims and an Edit still are", async () => {
	const roots = [quietProject(), quietProject(), quietProject()];
	const bin = mkdtempSync(join(scratchRoot, "wrapper-"));
	try {
		const [r1, r2, r3] = roots as [string, string, string];
		const claim = (at: string) => readFileSync(join(at, ".sova/spec/claims/app/x.md"), "utf8");
		// A draft rewriting §app/x, accepted, evidence on HEAD; promoted by ship.sh, whose text names no draft tool.
		let s = quietSession();
		await s.prime(r1);
		const setup = [await s.bash(r1, `node ${DRAFT_TOOL} new d1 --write --root . --json >/dev/null`)];
		setup.push(await s.edit(r1, ".sova/spec/drafts/d1/spec/claims/app/x.md", "# §app/x\n\nX does two things.\n"));
		const m = JSON.parse(readFileSync(join(r1, ".sova/spec/drafts/d1/spec/manifest.json"), "utf8"));
		m.claims["§app/x"].authority = "accepted";
		setup.push(await s.edit(r1, ".sova/spec/drafts/d1/spec/manifest.json", JSON.stringify(m, null, 2)));
		setup.push(await s.bash(r1, `node ${DRAFT_TOOL} evidence d1 --id '§app/x' --by t --verification v --commit HEAD --write --root . --json >/dev/null`));
		assert.equal(directWrites(setup.join("\n")), 0);
		const ship = join(bin, "ship.sh");
		writeFileSync(ship, `#!/bin/sh\nT="${DRAFT_TOOL}"\nP=$(node "$T" promote "$1" --id "$2" --root . --json | grep -o '"plan": *"[0-9a-f]*"' | grep -o '[0-9a-f]\\{64\\}')\nnode "$T" promote "$1" --id "$2" --root . --plan "$P" --write --json >/dev/null\n`, { mode: 0o755 });
		const promoted = await s.bash(r1, `${ship} d1 '§app/x'`);
		assert.match(claim(r1), /two things/, "the wrapper promoted");
		assert.equal(directWrites(promoted), 0, `bytes a promotion wrote: ${promoted}`);
		assert.equal(directWrites(await s.bash(r1, "sed -i 's/two/three/' .sova/spec/claims/app/x.md")), 1, "a hand edit after the promotion is still said");

		// A claims conflict, resolved with --ours through a function whose text names no git subcommand.
		const git = (...args: string[]) => assert.equal(spawnSync("git", [...G, "-C", r2, ...args]).status, 0, args.join(" "));
		git("checkout", "-qb", "feat");
		writeFileSync(join(r2, ".sova/spec/claims/app/x.md"), "# §app/x\n\nX does a feat thing.\n");
		git("commit", "-qam", "feat");
		git("checkout", "-q", "main");
		writeFileSync(join(r2, ".sova/spec/claims/app/x.md"), "# §app/x\n\nX does a main thing.\n");
		git("commit", "-qam", "main");
		git("checkout", "-q", "feat");
		s = quietSession();
		await s.prime(r2);
		const merge = await s.bash(r2, `git ${G.join(" ")} merge main`);
		assert.ok(existsSync(join(r2, ".git/MERGE_HEAD")), "a merge is in progress");
		const ours = await s.bash(r2, `g() { command git "$@"; }; g checkout --ours -- .sova/spec/claims/app/x.md`);
		assert.match(claim(r2), /feat thing/);
		assert.equal(directWrites(`${merge}\n${ours}`), 0, `merge resolution: ${merge} | ${ours}`);

		s = quietSession();
		await s.prime(r3);
		assert.equal(directWrites(await s.bash(r3, "sed -i 's/a thing/a hand thing/' .sova/spec/claims/app/x.md")), 1, "sed -i on claims is a direct write");
		assert.equal(directWrites(await s.edit(r3, ".sova/spec/claims/app/x.md", "# §app/x\n\nEdited.\n")), 1, "an Edit on claims is a direct write");
	} finally {
		for (const r of roots) rmSync(r, { recursive: true, force: true });
		rmSync(bin, { recursive: true, force: true });
	}
});

/** A committed project: six § map src/view.tsx (one names the head title's `aria-describedby`), §app/voice maps src/voice.ts. */
function rankedProject(others = ["a", "b", "c", "d", "e"]): string {
	mkdirSync(scratchRoot, { recursive: true });
	const at = mkdtempSync(join(scratchRoot, "spec-ranked-"));
	const put = (rel: string, text: string) => (mkdirSync(dirname(join(at, rel)), { recursive: true }), writeFileSync(join(at, rel), text));
	const claims: Record<string, unknown> = { "§app/head": { kind: "behavior", requires: [], code: ["src/view.tsx"] }, "§app/voice": { kind: "behavior", requires: [], code: ["src/voice.ts"] } };
	for (const n of others) claims[`§app/other-${n}`] = { kind: "behavior", requires: [], code: ["src/view.tsx"] };
	put(".sova/spec/manifest.json", JSON.stringify({ formatVersion: 1, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, boundary: { include: ["src"], exclude: [] }, claims }, null, 2));
	put(".sova/spec/claims/app/head.md", "# §app/head\n\nThe head title carries `aria-describedby` pointing at the context description.\n");
	put(".sova/spec/claims/app/voice.md", "# §app/voice\n\nA clip is at most 12 MB.\n");
	for (const n of others) put(`.sova/spec/claims/app/other-${n}.md`, `# §app/other-${n}\n\nPane ${n} lists its workers.\n`);
	put("src/view.tsx", "export const Head = () => <h1>title</h1>;\n");
	put("src/voice.ts", "export const MAX = 12 * 1024 * 1024;\n");
	put(".gitignore", ".sova/spec/drafts/\n");
	for (const args of [["init", "-q", "-b", "main"], ["add", "-A"], ["commit", "-qm", "base"]]) assert.equal(spawnSync("git", [...G, "-C", at, ...args]).status, 0);
	return at;
}
const UNREAD = /Unread § your change landed in:/;
const unreadLines = (text: string) => text.split("\n").filter((l) => UNREAD.test(l));
/** Runs the command after the unread line's "lower-ranked:" in a shell with $core set, from `root`: its output. */
function listedBy(line: string, root: string): string {
	const cmd = line.slice(line.search(/lower-ranked: node /)).replace(/^lower-ranked: /, "");
	const r = spawnSync("sh", ["-c", cmd], { cwd: root, env: { ...process.env, core: CORE }, encoding: "utf8" });
	return r.stdout;
}

test("the unread line: once at the first call after the last edit, naming every unread § the change landed in; never after they are read or repeated; again for a new edit's new §", async () => {
	const root = rankedProject();
	try {
		const s = quietSession();
		await s.prime(root);
		const view = ["§app/head", "§app/other-a", "§app/other-b", "§app/other-c", "§app/other-d", "§app/other-e"];
		const edited = await s.edit(root, "src/view.tsx", 'export const Head = () => <h1 aria-describedby="context-desc">title</h1>;\n');
		assert.match(edited, /§app\/head/, `the census digest maps the edit: ${edited}`);
		assert.equal(unreadLines(edited).length, 0, "not on the edit itself");
		const first = unreadLines(await s.bash(root, "git status --short"));
		assert.equal(first.length, 1, `one line at the first call after the edit: ${first.join(" | ")}`);
		assert.match(first[0]!, /read first §app\/head; lower-ranked: node "\$core\/sova-spec\.mjs" census --changed --related /, first[0]);
		assert.doesNotMatch(first[0]!, /\d+ (more|lower-ranked|unread)/, "no count: the line asks for what it names");
	const listed = listedBy(first[0]!, root);
	for (const id of view) assert.ok(listed.includes(id), `${id} listed by the line's command (none dropped): ${listed}`);
		assert.ok(!first[0]!.includes("§app/voice"), "a § the change didn't touch is not named");
				for (const id of view) assert.equal(unreadLines(await s.bash(root, `${process.execPath} ${CORE}/sova-spec.mjs read '${id}' --no-frame --root .`)).length, 0, `no line while reading ${id}`);
		assert.equal(unreadLines(await s.bash(root, "git status --short")).length, 0, "all read: no line, and never a repeat");
		assert.equal(unreadLines(await s.edit(root, "src/voice.ts", "export const MAX = 16 * 1024 * 1024;\n")).length, 0, "not on the edit itself");
		const again = unreadLines(await s.bash(root, "git status --short"));
		assert.equal(again.length, 1, `a new edit's new §: the line again: ${again.join(" | ")}`);
		assert.ok(again[0]!.includes("§app/voice"));
		for (const id of view) assert.ok(!again[0]!.includes(id), `${id} was read: not named again`);
		assert.equal(unreadLines(await s.bash(root, "git status --short")).length, 0, "said once");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("the unread line on a change touching 25 §: under 500 characters, and its command lists all 25", async () => {
	const others = Array.from({ length: 24 }, (_, i) => `p${String.fromCharCode(97 + i)}`);
	const root = rankedProject(others);
	try {
		const s = quietSession();
		await s.prime(root);
		const ed = await s.edit(root, "src/view.tsx", 'export const Head = () => <h1 aria-describedby="context-desc">title</h1>;\n');
		const out = await s.bash(root, "git status --short"), [line] = unreadLines(out);
		assert.ok(line, `the line is said: edit ${ed} / next ${out}`);
		const ids = ["§app/head", ...others.map((n) => `§app/other-${n}`)];
		console.log(`unread line, 25 §: ${line!.length} chars: ${line}`);
		assert.ok(line!.length <= 500, `${line!.length} chars: ${line}`);
		const listed = listedBy(line!, root);
		for (const id of ids) assert.ok(new RegExp(`${id.replace(/[/$]/g, "\\$&")}\\b`).test(listed), `${id} listed: ${listed}`);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("specReads: the § a shell command `read`s, a flag before the id or a loop variable included; toc and a heredoc body are no reads", () => {
	assert.deepEqual(specReads([`node "$core/sova-spec.mjs" read '§a/b' --no-frame --root .`]), ["§a/b"]);
	assert.deepEqual(specReads(["node sova-spec.mjs read --root /x '§a/b'"]), ["§a/b"], "a valued flag before the id");
	assert.deepEqual(specReads([`for id in '§a/b' '§c/d'; do node "$core/sova-spec.mjs" read "$id" --no-frame; done`]), ["§a/b", "§c/d"]);
	assert.deepEqual(specReads(["node sova-spec.mjs toc '§a/b' --dir out"]), [], "toc isn't a read");
	assert.deepEqual(specReads(["cat > notes.md <<'EOF'\nnode sova-spec.mjs read '§a/b'\nEOF"]), [], "a heredoc body is data");
	assert.deepEqual(specReads(["node sova-spec.mjs read '§a/b'", "node sova-spec.mjs read '§c/d' --no-frame"]), ["§a/b", "§c/d"], "across commands");
});

test("the spec tool: a `read` counts as the shell read it runs (aliases as the tools read them); other ops, other tools and bad ids don't; the census skips it", () => {
	const call = (name: string, args: unknown) => ({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", name, arguments: args }] } });
	const branch = [
		call("bash", { command: "node sova-spec.mjs read '§a/b'" }),
		call(SPEC_TOOL_NAME, { op: "read", id: "§c/d", noFrame: true }),
		call(SPEC_TOOL_NAME, { op: "read", id: "§app.shell" }),
		call(SPEC_TOOL_NAME, { op: "toc", id: "§e/f" }),
		call(SPEC_TOOL_NAME, { op: "read", id: "§x/y'; rm -rf ." }),
		call("other", { op: "read", id: "§g/h" }),
	];
	assert.deepEqual(specReads(bashCommands(branch)), ["§a/b", "§app/shell", "§c/d"]);
	assert.equal(specToolReadCommand(SPEC_TOOL_NAME, { op: "read", id: "§c/d" }), "sova-spec.mjs read '§c/d'");
	assert.deepEqual(draftsCreated(bashCommands(branch)), [], "a tool read is never taken for a draft");
	assert.equal(SPEC_TOOL_NAME, "spec");
	assert.ok(CENSUS_SKIP_TOOLS.has(SPEC_TOOL_NAME), "it can't write: the census neither looks nor moves its baseline after it");
});

test("unreadLine: at most 10 § read first, those at relevance ≥ 0.036 or with a stale literal, in rank order; the rest left, uncounted, to the command that lists them; read § and § the session's files didn't land in are left out", () => {
	const row = (id: string, relevance: number, stale: string[] = [], files = ["src/v.tsx"]) => ({ id, score: relevance * 40, relevance, stale, files });
	const top = "bcdefghijkl".split("").map((n, i) => row(`§a/${n}`, 0.3 - i * 0.01));
	const v: RankedView = { rank: [row("§a/s", 0.5, ["12"]), ...top, row("§a/low", 0.03), row("§a/lowstale", 0.02, ["40"]), row("§a/zero", 0), row("§a/other", 0.5, [], ["src/other.ts"])] };
	const { text, key } = unreadLine(v, new Set(["src/v.tsx"]), new Set(["§a/c"]));
	assert.ok(text?.includes(UNREAD_PREFIX), text);
	const [first, more] = text!.slice(text!.indexOf(UNREAD_PREFIX) + UNREAD_PREFIX.length).split("; ");
	assert.ok(first!.startsWith("read first "), text);
	assert.deepEqual(first!.slice("read first ".length).split(", ").map((s) => s.split(" ")[0]), ["§a/s", "§a/b", "§a/d", "§a/e", "§a/f", "§a/g", "§a/h", "§a/i", "§a/j", "§a/k"], "exactly 10, in rank order, the read one skipped");
	assert.match(first!, /§a\/s \(still states 12\)/);
	assert.equal(more, "lower-ranked: census --changed --related", "the rest (past the cap, below 0.036, a zero) left to the command that lists them, uncounted");
	const readAll = (ids: string[]) => new Set(["§a/s", ...top.map((r) => r.id), ...ids]);
	assert.match(unreadLine(v, new Set(["src/v.tsx"]), readAll(["§a/lowstale"]), "CMD").text!, /landed in: none read first; lower-ranked: CMD$/, "none at 0.036 or stale: only the command");
	assert.match(unreadLine(v, new Set(["src/v.tsx"]), readAll([]), "CMD").text!, /read first §a\/lowstale \(still states 40\); lower-ranked: CMD$/, "a stale literal is read first whatever its relevance");
	assert.match(unreadLine(v, new Set(["src/v.tsx"]), readAll(["§a/low", "§a/zero"]), "CMD").text!, /§a\/lowstale \(still states 40\)$/, "nothing more: no command");
	assert.ok(!text!.includes("§a/other"), "a § only another file maps is not the session's landing");
	assert.equal(key, [...v.rank.map((r) => r.id).filter((id) => id !== "§a/other")].sort().join(","), "the key is the landed set, reads included");
	assert.equal(unreadLine(v, new Set(["src/v.tsx"]), readAll(["§a/low", "§a/lowstale", "§a/zero"])).text, undefined, "all read: no line");
	assert.equal(unreadLine(v, new Set(["src/none.ts"]), new Set()).text, undefined, "nothing landed: no line");
});

test("unreadLine: a split topic is one entry with its best part named, landing through its parts' files; reading the topic or any touched part reads it", () => {
	const topic = { id: "§a/topic", score: 20, relevance: 0.5, stale: ["12"], files: ["src/p.ts"], part: "§a/topic-two", parts: ["§a/topic-one", "§a/topic-two"] };
	const v: RankedView = { rank: [topic, { id: "§a/plain", score: 10, relevance: 0.4, stale: [], files: ["src/p.ts"] }] };
	const own = new Set(["src/p.ts"]);
	assert.match(unreadLine(v, own, new Set()).text!, /read first §a\/topic \(best part §a\/topic-two; still states 12\), §a\/plain$/);
	assert.ok(!unreadLine(v, own, new Set()).text!.includes("§a/topic-one"), "no part as an entry of its own");
	for (const read of ["§a/topic", "§a/topic-one", "§a/topic-two"]) assert.match(unreadLine(v, own, new Set([read])).text!, /read first §a\/plain$/, `reading ${read} reads the topic`);
	const parsed = parseRanked(JSON.stringify({ exit: 0, census: { rank: [{ ...topic, files: ["src/p.ts"] }], touched: [{ id: "§a/topic-one", files: ["src/p.ts"] }] } }))!;
	assert.deepEqual(parsed.rank[0], topic, "the topic's row carries its own files, part and parts");
	assert.deepEqual(parseRanked(JSON.stringify({ exit: 0, census: { rank: [{ id: "§a/plain", score: 1, relevance: 1, stale: [] }], touched: [{ id: "§a/plain", files: ["src/p.ts"] }] } }))!.rank[0], { id: "§a/plain", score: 1, relevance: 1, stale: [], files: ["src/p.ts"] }, "an unsplit row reads its files from touched, as before");
});
