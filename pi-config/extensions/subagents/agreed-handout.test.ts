// Run: cd extensions/subagents && node tests/run.mjs, or pnpm test <this file>. Scratch specs under a mkdtemp
// dir; no process, no model. What a spec worker is handed (agreed-handout.ts) and told later (mode/agreed-watch.ts).
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";
import { AGREED_STATE_ENV, AgreedWatch, readAgreedState, TOOL_RESULT_CHARS, writeAgreedState } from "../mode/agreed-watch.ts";
import { handedLine, namedIds, namesDraft, specRootOf, startHandout, steerHandout, takeReport, type HandoutWorker } from "./agreed-handout.ts";
import { C, CD, LIST, put, scratch, tree } from "./tests/agreed-tree.ts";

const one = (list: string | undefined = LIST) => tree({ "feature-x": { list, claims: { "a/b.md": `${C}\n${CD}` } } });
const worker = (over: Partial<HandoutWorker> = {}): HandoutWorker => ({ name: "builder", writes: true, ...over });
const start = (t: ReturnType<typeof tree>, brief: string, over: Partial<HandoutWorker> = {}, more: object = {}) =>
	startHandout({ roots: [t.root], worker: worker(over), brief, ...more });

test("agreed hand-out: a § is read whole, and never out of a longer one", () => {
	const cases: [string, string[]][] = [
		["build §a.b/c.", ["§a.b/c"]], ["build §a.b/cd", ["§a.b/cd"]], ["(§a.b/c, §a/x)", ["§a.b/c", "§a/x"]],
		["§a.b/c-d and §a.b/c-", ["§a.b/c-d", "§a.b/c"]], ["§a.b/c9", []], ["§a.b/c-9", []], ["§a.b and a.b/c", []],
	];
	for (const [text, ids] of cases) assert.deepEqual([...namedIds(text)], ids, text);
});

test("agreed hand-out: a draft is named by its whole name; a plain word needs a sign that a draft is meant", () => {
	for (const [text, name, is] of [
		["work in feature-x now", "feature-x", true], ["work in feature-xy", "feature-x", false], ["pre-feature-x", "feature-x", false],
		["fix the login page", "login", false], ["draft login", "login", true], ["the login draft", "login", true], ["in `login`", "login", true], [".sova/spec/drafts/login/", "login", true],
	] as const) assert.equal(namesDraft(text, name), is, `${name} in "${text}"`);
});

test("agreed hand-out: the list and every title stand in the instructions, the named promise whole after the brief; none named gives all", () => {
	const t = one();
	const named = start(t, "Build §a.b/c.");
	assert.ok(named.standing.includes(LIST), "the list, byte for byte");
	assert.ok(named.standing.includes("§a.b/c — The short one") && named.standing.includes("§a.b/cd — The longer one"), "every changed promise by title");
	assert.ok(!named.standing.includes("Words of c,"), "no promise's words before the brief");
	assert.ok(named.brief!.includes(C) && !named.brief!.includes("Words of cd."), "only the one it names, word for word");
	assert.match(handedLine("ag_01", named.handed)!, /^Handed to ag_01: draft feature-x, 2 agreed lines and 1 promise \(\d+ B\)\.$/);
	const all = start(t, "Build it, and §other/thing too.");
	assert.ok(all.brief!.includes(C) && all.brief!.includes(CD), "a brief that names no changed promise gets them all");
	assert.equal(start(t, "§a.b/c", { coordinator: true }).handed[0]!.promises, 2, "a coordinator always gets all");
});

test("agreed hand-out: a taken-over list keeps every header and every section's lines, whole", () => {
	const HANDOVER = [
		"# Agreed",
		"",
		"Replies are message ids in chat chat-old.",
		"",
		'- A1. You said (aaaaaa01): "blue"',
		"",
		"Replies are message ids in chat chat-new.",
		"",
		'- A7. You said (bbbbbb02): "green"',
		'- A8. You accepted (cccccc03, "yes", replying to q1 of al_1): "red"',
	].join("\n") + "\n";
	const t = one(HANDOVER);
	const h = start(t, "Build §a.b/c.");
	assert.ok(h.standing.includes(HANDOVER), "both headers and every line of both sections, byte for byte");
	assert.match(handedLine("ag_01", h.handed)!, /3 agreed lines and 1 promise/);
});

test("agreed hand-out: with no list, a landed draft or no spec there is nothing at all, and no file is made", () => {
	for (const t of [tree({ "feature-x": { claims: { "a/b.md": C } } }), tree({})]) {
		const h = start(t, "§a.b/c");
		assert.deepEqual([h.standing, h.brief, h.handed, h.state.drafts], ["", undefined, [], {}]);
		assert.equal(handedLine("ag_01", h.handed), undefined);
		assert.deepEqual(steerHandout(h.state, "§a.b/c").text, undefined);
		assert.equal(fs.existsSync(t.reportsOf("feature-x")), false, "no reports folder for a draft with no list");
	}
	const official = one();
	put(path.join(official.root, ".sova/spec/claims/a/b.md"), `${C}\n${CD}`);
	assert.equal(start(official, "§a.b/c").standing, "", "its promises are official: nothing is being built against it");
	const bare = path.join(scratch, "bare");
	fs.mkdirSync(path.join(bare, ".git"), { recursive: true });
	assert.equal(specRootOf(bare), undefined);
	assert.equal(specRootOf(path.join(official.root, "src/deep")), official.root, "found from a folder below the top");
});

test("agreed hand-out: a list that can't be read never stops a worker: it is said, and the promises still come", () => {
	for (const make of [(f: string) => fs.mkdirSync(f), (f: string) => fs.writeFileSync(f, Buffer.from([0xff, 0xfe, 0, 1])), (f: string) => fs.symlinkSync("/nowhere", f)]) {
		const t = one(LIST);
		const file = path.join(t.dirOf("feature-x"), "agreed.md");
		fs.rmSync(file);
		make(file);
		const h = start(t, "§a.b/c");
		assert.match(h.standing, /agreed\.md can't be read/);
		assert.ok(h.brief!.includes(C));
		assert.match(handedLine("ag_01", h.handed)!, /the list itself was not handed over/);
	}
});

test("agreed hand-out: of two listed drafts, the ones the brief names; both when it names none", () => {
	const t = tree({ "feature-x": { list: LIST, claims: { "a/b.md": C } }, "feature-y": { list: "- A1. You said (cd0114b6): \"red\"\n", claims: { "a/z.md": "## §a.z/q — Q\n\nWords of q.\n" } } });
	const names = (h: ReturnType<typeof start>) => h.handed.map((x) => [x.draft, x.promises]);
	assert.deepEqual(names(start(t, "Work in draft feature-y.")), [["feature-y", 1]]);
	assert.deepEqual(names(start(t, "Build it.")), [["feature-x", 1], ["feature-y", 1]]);
	assert.deepEqual(names(start(t, "Build §a.z/q.")), [["feature-x", 0], ["feature-y", 1]], "a § of one draft never brings the other's promises");
});

test("agreed hand-out: a list written after the start brings the rules and a report file with it, once, and again after a compaction; a second draft only its report file", () => {
	const t = tree({ "feature-x": { claims: { "a/b.md": `${C}\n${CD}` } }, "feature-y": { claims: { "a/z.md": "## §a.z/q — Q\n\nWords of q.\n" } } });
	const began = start(t, "Build §a.b/c").state;
	assert.deepEqual(steerHandout(began, "§a.b/c").reports, [], "no list: no file");
	put(path.join(t.dirOf("feature-x"), "agreed.md"), LIST);
	const first = steerHandout(began, "Build §a.b/c");
	assert.equal(first.state.drafts["feature-x"]!.report, path.join(t.reportsOf("feature-x"), "builder.md"), "each report is beside its own draft");
	for (const rule of [/An agreed line outranks your brief/, /Stop that part and ask/, /a result `stopped` with your `question`/, /feature-x\/reports\/builder\.md/]) assert.match(first.text!, rule);
	const more = steerHandout(first.state, "And §a.b/cd");
	assert.ok(more.text!.includes(CD) && !/Working to it|builder/.test(more.text!), "said once");
	put(path.join(t.dirOf("feature-y"), "agreed.md"), LIST);
	const second = steerHandout(more.state, "And §a.z/q");
	assert.equal(second.state.drafts["feature-y"]!.report, path.join(t.reportsOf("feature-y"), "builder.md"), "a second draft's report goes in its own folder");
	assert.equal(second.state.drafts["feature-x"]!.report, path.join(t.reportsOf("feature-x"), "builder.md"), "the first draft's report stays where it was");
	assert.match(second.text!, /Your report for this draft goes in `[^`]*feature-y\/reports\/builder\.md`, by the same rules/);
	assert.ok(!second.text!.includes("Working to it"));

	const file = path.join(t.root, "state/late.json");
	writeAgreedState(file, second.state, true);
	const watch = new AgreedWatch(() => file, () => Date.now() + 1000);
	watch.rearm();
	assert.match(watch.note()!, /Stop that part and ask/, "they came in a message, which the compaction took");
	const early = path.join(t.root, "state/early.json");
	writeAgreedState(early, start(t, "§a.b/c").state, true);
	const other = new AgreedWatch(() => early, () => Date.now() + 1000);
	other.rearm();
	assert.ok(!other.note()!.includes("Stop that part and ask"), "a worker that started with them still has them");
});

test("agreed hand-out: one draft name in two work trees of a team: the coordinator is handed what differs in the other copy, with its folder, and nothing when they are alike", () => {
	const [first, same] = [one(), one()];
	const other = tree({ "feature-x": { list: LIST, claims: { "a/b.md": `${C.replace("Words", "Other words")}\n${CD}`, "a/z.md": "## §a.z/q — Q\n\nWords of q.\n" } } });
	const both = (second: ReturnType<typeof tree>) => startHandout({ roots: [first.root, second.root], only: ["feature-x"], worker: worker({ coordinator: true, divides: true }), brief: "" });
	const told = both(other);
	assert.ok(told.standing.includes(`and it differs**: ${other.dirOf("feature-x")}.`));
	assert.match(told.standing, /Different there: §a\.b\/c, §a\.z\/q\. Its words follow/, "the changed one and the added one, not the one alike, nor the list");
	assert.ok(told.standing.includes(C.replace("Words", "Other words")) && told.standing.includes("Words of q.") && !told.standing.includes("Words of cd."), "their words, whole");
	assert.equal(told.standing.split(LIST).length, 2, "one list: the other says the same");
	assert.ok(handedLine("ag_01", told.handed)!.includes(`; also what differs in its copy in ${other.dirOf("feature-x")}.`), "the chat too");
	const alike = both(same);
	assert.ok(!alike.standing.includes("own copy of this draft"));
	assert.match(handedLine("ag_01", alike.handed)!, /promises \([^)]*\)\.$/, "nor is the chat told of a problem there isn't");
});

test("agreed hand-out: each worker its own report file beside the draft; the division and the reviewers' summary keep their names; a read-only worker gets none", () => {
	const t = one();
	const reports = t.reportsOf("feature-x");
	const report = (h: ReturnType<typeof start>) => h.state.drafts["feature-x"]!.report ?? "";
	assert.equal(report(start(t, "x")), path.join(reports, "builder.md"));
	assert.equal(path.dirname(report(start(t, "x"))), reports, "inside the draft's own reports/ directory");
	assert.equal(path.basename(takeReport(reports, "division")), "division-2.md");
	const check = takeReport(reports, "check");
	assert.equal(check, path.join(reports, "check-2.md"), "check.md is the reviewers' summary");
	assert.match(path.basename(takeReport(reports, "Check")), /^Check-\d\.md$/, "on a disk that doesn't tell them apart too");
	assert.match(fs.readFileSync(check, "utf8"), /^# Report: check\n$/);
	assert.equal(path.basename(takeReport(reports, "../Äuth / UI")), path.basename(takeReport(reports, "../Äuth / UI")).replace("-2.md", ".md"), "a role is one safe file name");
	const reader = start(t, "x", { writes: false });
	assert.equal(reader.state.drafts["feature-x"]!.report, undefined);
	assert.match(reader.standing, /give your report in your final answer/);
	const divided = start(t, "x", { coordinator: true, divides: true });
	assert.ok(divided.standing.includes(path.join(reports, "division.md")), "the division goes in the same folder");
	assert.match(divided.standing, /It is no project file, so writing it is yours\./, "the division rule still reads true with reports beside the draft");
	assert.ok(divided.standing.includes(divided.state.drafts["feature-x"]!.report!), "the coordinator's report too");
	// The Spec tab finds a report's promises by these headings alone: a brief adds to them and never replaces them.
	for (const [who, text] of [["a worker", start(t, "Report what changed, what you ran and what you did not verify.").standing], ["the coordinator", divided.standing], ["one that can't write files", reader.standing]] as const) {
		assert.match(text, /Whatever your brief asks for in it, the report keeps one heading per promise you worked on, `## §id`, and has what the brief asks for as well/, who);
		assert.match(text, /If your brief names another file for your report, use that file\./, `${who}: the file is still the brief's`);
		assert.doesNotMatch(text, /instead/, `${who}: nothing takes the headings' place`);
		assert.doesNotMatch(text, /\*\*Met\*\*|\*\*Part\*\*|Stopped:/, `${who}: no status is written for Sova to read`);
	}
	assert.match(divided.standing, /\*\*Never ask for a report in another form\.\*\*.*every report keeps one `## §id` heading per promise/, "nor does a coordinator's brief ask for another");
	const asks = /Record it first: a result `stopped` with your `question`.*\(`"id": "A3"`\) when no promise covers it/;
	assert.match(start(t, "x", { teamAsk: true }).standing, asks);
	assert.match(start(t, "x", { teamAsk: true }).standing, /Then ask the same with `team_ask`\./);
	assert.match(reader.standing, asks);
	assert.match(reader.standing, /Then ask the same by ending your turn with an answer\./, "with no such tool it ends its turn");
	assert.match(divided.standing, /Ask the chat with `team_ask`\./);
	assert.match(divided.standing, /pass it to the chat with `team_ask` as the member put it/);
	// What it finished is a recorded fact; the coordinator builds nothing, so it has none, and records what nobody can take.
	for (const h of [start(t, "x"), reader]) assert.match(h.standing, /\*\*Record what you finished\*\*.*`met`, `partly`, `not-met` or `stopped`.*say which in `part`/);
	assert.doesNotMatch(divided.standing, /Record what you finished/);
	assert.match(divided.standing, /`spec_review \{"op": "nobody", "id": "§a\.b\/c", "why": "…"\}`/);
});

test("agreed hand-out: an old worker state with one shared reportsDir is still read safely; new reports still go beside the draft", () => {
	const t = one();
	const old = { v: 1, roots: [t.root], worker: { name: "builder", writes: true, reportsDir: path.join(t.root, "shared/reports") }, drafts: {} };
	const file = path.join(t.root, "state/old.json");
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, JSON.stringify(old));
	const read = readAgreedState(file);
	assert.equal(read?.worker?.name, "builder", "old state reads as it was");
	const steered = steerHandout(read!, "Build §a.b/c.");
	assert.deepEqual(steered.reports, [path.join(t.reportsOf("feature-x"), "builder.md")]);
	assert.equal(fs.existsSync(path.join(t.root, "shared/reports")), false, "nothing new is made in the old shared folder");
	assert.ok(fs.existsSync(steered.reports[0]!), "the report file is beside the draft");
});

test("agreed hand-out: a waiting member gets its promises with its brief, and a later instruction only what it wasn't given", () => {
	const t = one();
	const waiting = start(t, "", { unbriefed: true });
	assert.equal(waiting.brief, undefined);
	assert.equal(waiting.handed[0]!.promises, 0);
	const brief = steerHandout(waiting.state, "Your brief: §a.b/c");
	assert.ok(brief.text!.includes(C) && !brief.text!.includes(CD) && !brief.text!.includes(LIST), "its list stands in its instructions already");
	assert.equal(brief.state.unbriefed, undefined);
	assert.equal(steerHandout(brief.state, "Hurry with §a.b/c.").text, undefined, "given before");
	assert.equal(steerHandout(brief.state, "Hurry.").text, undefined, "a later word names none: nothing, never all");
	const more = steerHandout(brief.state, "Take §a.b/cd too.");
	assert.ok(more.text!.includes(CD) && !more.text!.includes(C));
	const none = steerHandout(waiting.state, "Your brief is in brief.md.");
	assert.ok(none.text!.includes(C) && none.text!.includes(CD) && none.state.drafts["feature-x"]!.all);
});

test("agreed hand-out: a resumed worker and a successor start with what it was given, as the draft has it now", () => {
	const t = one();
	const first = start(t, "§a.b/c");
	assert.equal(first.state.drafts["feature-x"]!.report, path.join(t.reportsOf("feature-x"), "builder.md"));
	const now = C.replace("Words", "New words");
	put(t.claims("feature-x", "a/b.md"), `${now}\n${CD}`);
	const resumed = start(t, "(resumed)", {}, { prior: first.state, resumed: true });
	assert.equal(resumed.brief, undefined, "a resume sends no message");
	assert.ok(resumed.standing.includes(now) && !resumed.standing.includes(CD));
	assert.equal(resumed.state.drafts["feature-x"]!.report, first.state.drafts["feature-x"]!.report, "it keeps its report");
	const successor = start(t, "Continue the work.", { name: "builder-2" }, { prior: first.state });
	assert.ok(successor.brief!.includes(now) && !successor.brief!.includes(CD));
	assert.equal(successor.state.drafts["feature-x"]!.report, path.join(t.reportsOf("feature-x"), "builder-2.md"), "a successor starts its own beside the draft");
});

/** Every spec_review call a text spells, as JSON. */
const calls = (text: string) => [...text.matchAll(/`spec_review (\{.*?\})`/g)].map((m) => JSON.parse(m[1]!) as Record<string, unknown>);

test("agreed hand-out: a reviewer has the list and the titles, its own rules in place of a builder's, no report file, and no promise from any message", () => {
	const t = tree({ "feature-x": { list: LIST, claims: { "a/b.md": `${C}\n${CD}` } }, "feature-y": { list: LIST, claims: { "a/z.md": "## §a.z/q — Q\n\nWords of q.\n" } } });
	for (const duty of ["alone", "reviewer", "last"] as const) {
		const h = start(t, "Review §a.b/c.", { review: { duty, draft: "feature-x" } });
		assert.ok(h.standing.includes(LIST) && h.standing.includes("§a.b/cd — The longer one") && !h.standing.includes("feature-y"), `${duty}: the draft it reviews, and no other`);
		assert.equal(h.brief, undefined, `${duty}: its promises come with the work it takes`);
		assert.equal(h.state.drafts["feature-x"]!.report, undefined);
		assert.equal(fs.existsSync(t.reportsOf("feature-x")), false, "and no file is made");
		for (const rule of [/## Reviewing it/, /\*\*You change nothing\*\*/, /`matches`:/, /`differs`:/, /`unchecked`:/, /An agreed line\*\* is judged by the user's own words\..*`matches` only if that reading was shown to the user and they then answered it\. Only their own reply is an answer, also one that a decision cites; a promise, a plan or a decision that merely reads it so is none\. Without one it `differs`/, /Rewording settles no difference from an agreed line; the line's own review says `differs`/, /found by mistake\*{0,2}.*`"mistaken"/, /make the same call again/]) assert.match(h.standing, rule, duty);
		assert.doesNotMatch(h.standing, /Record what you finished|Keep your own report|Stop that part and ask|Working to it/, `${duty}: none of a builder's`);
		assert.deepEqual(calls(h.standing).map((c) => c.op), ["take", "begin", "report"], `${duty}: only a reviewer's ops`);
		assert.equal(/\*\*The last part\*\*/.test(h.standing), duty !== "reviewer");
		const steered = steerHandout({ ...h.state, unbriefed: true }, "Your brief: §a.b/c, and it runs on port 1.");
		assert.equal(steered.text, undefined, "nor with a brief that names one");
		assert.equal(steered.state.unbriefed, undefined);
	}
	const lead = start(t, "Run it.", { coordinator: true, review: { duty: "coordinator", draft: "feature-x" } });
	assert.ok(lead.brief!.includes(C) && lead.brief!.includes(CD) && !lead.brief!.includes("Words of q."), "its coordinator has all of the draft's promises, to place the lines");
	assert.match(lead.standing, /## Running this review/);
	assert.deepEqual(calls(lead.standing).map((c) => c.op), ["status", "settle", "release"]);
	assert.doesNotMatch(lead.standing, /Dividing the promises|Record what you finished/);
});

test("agreed watch: a reviewer is told of a changed list, never of a promise, and after a compaction where its work is", () => {
	const t = one();
	const file = path.join(t.root, "state/r.json");
	let clock = 1_000;
	writeAgreedState(file, start(t, "x", { review: { duty: "reviewer", draft: "feature-x" } }, { now: clock }).state, true);
	const watch = new AgreedWatch(() => file, () => ++clock);
	put(t.claims("feature-x", "a/b.md"), C.replace("Words", "New words"));
	assert.equal(watch.note(), undefined);
	put(path.join(t.dirOf("feature-x"), "agreed.md"), `${LIST}- A3. You said (ab0114b6): "round"\n`);
	assert.match(watch.note()!, /What the work is reviewed against changed.*A3\./s);
	watch.rearm();
	const again = watch.note()!;
	assert.match(again, /call spec_review \{"op": "take"\} again/);
	assert.ok(!again.includes("New words"));
});

test("agreed watch: each change once with the new words whole, a change back too, never the worker's own edit; all again after a compaction", () => {
	const t = one();
	const file = path.join(t.root, "state/w.json");
	let clock = 1_000;
	const h = start(t, "§a.b/c", {}, { now: clock });
	writeAgreedState(file, h.state, true);
	const watch = new AgreedWatch(() => file, () => ++clock);
	const claims = t.claims("feature-x", "a/b.md");
	const list = path.join(t.dirOf("feature-x"), "agreed.md");
	assert.equal(watch.note(), undefined, "the copy it was just handed is not news");

	put(claims, `${C}\n${CD.replace("Words", "Other words")}`);
	assert.equal(watch.note(), undefined, "a promise it wasn't given");
	const changed = C.replace("Words", "New words");
	put(claims, `${changed}\n${CD}`);
	assert.ok(watch.note()!.includes(changed));
	assert.equal(watch.note(), undefined, "once");
	put(claims, `${C}\n${CD}`);
	assert.ok(watch.note()!.includes(C), "changed back is a change");

	put(list, `${LIST}- A3. You said (ab0114b6): "round"\n`);
	const told = watch.note()!;
	assert.ok(told.includes("A3.") && told.includes("A1.") && !told.includes("Words of c,"), "the whole list, and only the list");
	assert.equal(new AgreedWatch(() => file, () => ++clock).note(), undefined, "a reopened process repeats nothing");
	put(list, "");
	assert.equal(watch.note(), undefined, "a file caught empty is not a new list");
	put(list, LIST);
	assert.ok(watch.note()!.includes(LIST));

	const own = C.replace("Words", "My words");
	put(claims, `${own}\n${CD}`);
	assert.equal(watch.note("edit", { path: claims }, t.root), undefined, "its own edit is not told back");
	assert.equal(watch.note(), undefined);

	watch.rearm();
	const again = new AgreedWatch(() => file, () => ++clock).note()!;
	assert.ok(again.includes(LIST) && again.includes(own) && !again.includes(CD), "after a compaction, even through a reopen: its list and its promises");

	// A resume hands it all over anew: nothing told before counts, and nothing is told twice.
	put(claims, `${changed}\n${CD}`);
	writeAgreedState(file, start(t, "(resumed)", {}, { prior: readAgreedState(file), resumed: true, now: ++clock }).state, true);
	assert.equal(new AgreedWatch(() => file, () => ++clock).note(), undefined);
	put(claims, "## §a.b/cd — broken");
	fs.rmSync(t.dirOf("feature-x"), { recursive: true });
	assert.equal(watch.note(), undefined, "a draft that is gone says nothing");
});

/** A draft of `k` promises of some `size` characters, its worker given them all, and every one reworded since. */
function many(k: number, size: number, listSize = 0) {
	const id = (i: number) => `§m.x/p-${String.fromCharCode(97 + i)}`, words = (i: number, v: string) => `## ${id(i)} — Number ${i}\n\n${v} ${i}. ${`"Quoted" words.\n`.repeat(size / 16)}End of ${i}.\n`;
	const all = (v: string) => Array.from({ length: k }, (_, i) => words(i, v)).join("\n");
	const t = tree({ "feature-x": { list: LIST, claims: { "m/x.md": all("Old") } } });
	const file = path.join(t.root, "state/w.json");
	let clock = 1_000;
	writeAgreedState(file, start(t, "Build it.", {}, { now: clock }).state, true);
	put(t.claims("feature-x", "m/x.md"), all("New"));
	const list = `${LIST}- A3. You said (ab0114b6): "round${"!".repeat(listSize)}"\n`;
	put(path.join(t.dirOf("feature-x"), "agreed.md"), list);
	return { t, file, list, id, words, watch: () => new AgreedWatch(() => file, () => ++clock) };
}
/** As a result counts what it carries. */
const carried = (...texts: string[]) => texts.reduce((n, s) => n + JSON.stringify(s).length, 0);

test("agreed watch: many changes at once stay within what a tool result carries: the list first, each promise whole or named with its file, never cut, and told once", () => {
	const m = many(22, 4_000), watch = m.watch(), note = watch.note()!;
	assert.ok(carried(note) <= TOOL_RESULT_CHARS, `${carried(note)}`);
	const whole = Array.from({ length: 22 }, (_, i) => i).filter((i) => note.includes(m.words(i, "New")));
	assert.ok(whole.length > 3 && whole.length < 22, `${whole.length} whole`);
	assert.ok(note.indexOf(m.list) > 0 && note.indexOf(m.list) < note.indexOf("<promise "), "the list, whole and first");
	assert.equal(note.match(/<promise /g)!.length, whole.length, "none is cut");
	const named = note.slice(note.lastIndexOf("</promise>"));
	for (let i = 0; i < 22; i++) assert.equal(named.includes(m.id(i)), !whole.includes(i), m.id(i));
	assert.ok(named.includes(m.t.claims("feature-x", "m/x.md")), "and where to read them");
	assert.match(named, /changed too.*read each/is);
	assert.equal(watch.note(), undefined, "told once, the named ones too");
	watch.rearm();
	const again = watch.note()!;
	assert.ok(carried(again) <= TOOL_RESULT_CHARS && again.includes(m.list) && /Your history was compacted/.test(again) && again.includes(m.id(21)));
});

test("agreed watch: the tool's own output has its room; where not even the names fit beside it, the next call tells it", () => {
	const m = many(22, 4_000), watch = m.watch();
	assert.equal(watch.note(undefined, undefined, undefined, 500), undefined);
	assert.equal(m.watch().note(undefined, undefined, undefined, 500), undefined, "nor is it taken as told");
	const room = 3_000, note = watch.note(undefined, undefined, undefined, room)!;
	assert.ok(carried(note) <= room && note.includes(m.list) && note.includes(m.id(21)) && !note.includes("<promise "));
	assert.equal(watch.note(), undefined);
});

test("agreed watch: a list too long for it is named with its file, and the promises still come", () => {
	const m = many(1, 1_000, TOOL_RESULT_CHARS), note = m.watch().note()!;
	assert.ok(carried(note) <= TOOL_RESULT_CHARS && !note.includes("<agreed-list") && note.includes(m.words(0, "New")));
	assert.ok(note.includes(path.join(m.t.dirOf("feature-x"), "agreed.md")));
});

test("agreed watch in a pi worker (spec-worker.ts): a tool result carries the change once, and everything after a compaction; without a list it is untouched", async () => {
	const { default: specWorker } = await import("../mode/spec-worker.ts");
	const handlers = new Map<string, any>();
	specWorker({ on: (name: string, fn: any) => handlers.set(name, fn) } as any);
	const t = one();
	const ctx = { cwd: t.root, sessionManager: { getBranch: () => [], getHeader: () => undefined } };
	const result = () => handlers.get("tool_result")({ toolCallId: "1", toolName: "read", input: { path: "x" }, content: [{ type: "text", text: "own" }] }, ctx);
	const before = process.env[AGREED_STATE_ENV];
	try {
		process.env[AGREED_STATE_ENV] = path.join(t.root, "state/none.json");
		writeAgreedState(process.env[AGREED_STATE_ENV], start(tree({}), "x").state);
		assert.equal(await result(), undefined, "a worker with no list: the result as it was");
		process.env[AGREED_STATE_ENV] = path.join(t.root, "state/w.json");
		writeAgreedState(process.env[AGREED_STATE_ENV], start(t, "§a.b/c").state);
		await handlers.get("session_start")({}, ctx);
		assert.equal(await result(), undefined);
		put(path.join(t.dirOf("feature-x"), "agreed.md"), `${LIST}- A3. You said (ab0114b6): "round"\n`);
		const told = await result();
		assert.equal(told.content[0].text, "own", "the tool's own text stays first");
		assert.match(told.content[1].text, /A3\./);
		assert.equal(await result(), undefined, "once");
		await handlers.get("session_compact")({}, ctx);
		assert.ok((await result()).content[1].text.includes(C));
		const m = many(22, 4_000);
		process.env[AGREED_STATE_ENV] = m.file;
		await handlers.get("session_start")({}, ctx);
		const long = await handlers.get("tool_result")({ toolCallId: "2", toolName: "read", input: { path: "x" }, content: [{ type: "text", text: "own\n".repeat(6_000) }] }, ctx);
		assert.ok(carried(...long.content.map((c: { text: string }) => c.text)) <= TOOL_RESULT_CHARS && long.content[1].text.includes(m.id(21)), "the whole result, its own output with it");
	} finally {
		if (before === undefined) delete process.env[AGREED_STATE_ENV]; else process.env[AGREED_STATE_ENV] = before;
	}
});
