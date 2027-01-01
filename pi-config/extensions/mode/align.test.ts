import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TSchema } from "typebox";
import { Value } from "typebox/value";
import { ALIGN_FILE_MAX_BYTES, readAlignFile } from "./align-file.ts";
import { alignGuideText } from "./align-slim.ts";
import type { CardAnswer, CardStanding, OtherCard } from "./events.ts";
import { alignSpecAgreeText, readAlignArgs, registerAlignTool } from "./align-tool.ts";
import {
	ALIGN_ENTRY_TYPE,
	ALIGN_OP_FIELDS,
	ALIGN_OPS,
	ALIGN_TOOL,
	AlignError,
	alignCounts,
	alignStateNote,
	alignStatus,
	answerStanding,
	applyAlignCall,
	basisOfDecision,
	changeLine,
	CHANGE_REQUEST_TEXT,
	marksChangeRequest,
	foldAlignments,
	normalizeAlignDocument,
	nextDocId,
	normalizeAlignDetails,
	normalizeAlignEntry,
	openText,
	optionFaults,
	optionLetter,
	planSignal,
	recommendedOption,
	recommendedText,
	toMarkdown,
	type AlignDetails,
	type AlignDocument,
	type AlignEnv,
	type AlignOpName,
	ALIGN_FILE_SCHEMA,
	alignFileSchema,
	unfencedVisSource,
	ALIGN_OPTIONS_RULE,
	ALIGN_VISUALS_MAX,
	ALIGN_VISUAL_FIELDS,
	ALIGN_CARD_MAX,
	COORDINATOR_CARD_OPENING,
	coordinatorCardText,
	NAMED_CARD_HEADING,
	NAMED_CARD_OPENING,
	workerCardHeldText,
	workerCardIsReferenceOnly,
	workerCardPlan,
	workerCardReferenceHeldText,
	workerCardText,
	withRecord,
} from "./align.ts";

const NOW = "2026-09-28T10:00:00.000Z";
const files: Record<string, string> = {};
const env: AlignEnv = {
	now: NOW,
	readFile: (path) => {
		if (!(path in files)) throw new Error(`ENOENT: no such file, open '${path}'`);
		return files[path]!;
	},
};

const Q = (topic: string, choice = "yes") => ({ topic, ask: `${topic}?`, recommendation: { choice, why: `because ${topic}` } });

const CREATE = {
	op: "create",
	title: "Session export",
	summary: "Let the user download a session as a file.",
	findings: ["The exporter lives in server/export.ts.", "Big sessions are 4 MB."],
	approach: ["Add a route.", "Stream the JSONL."],
	rejected: [{ option: "Client-side export", why: "too slow for big sessions" }],
	questions: [
		{ ...Q("Tool output", "Collapsed"), context: "Tool output is most of the bytes.", options: [{ label: "Collapsed", tradeoff: "smaller" }, { label: "Full", tradeoff: "complete" }] },
		Q("Format", "plain JSONL"),
		Q("Zip", "no"),
	],
};

/** Apply calls in order, like a branch of tool results: each outcome's snapshot replaces its doc. */
function run(calls: unknown[], start: AlignDocument[] = []): { docs: AlignDocument[]; last: ReturnType<typeof applyAlignCall> } {
	let docs = start;
	let last!: ReturnType<typeof applyAlignCall>;
	for (const call of calls) {
		last = applyAlignCall(docs, call, env);
		const doc = last.details.doc;
		if (doc) docs = [...docs.filter((d) => d.id !== doc.id), doc];
	}
	return { docs, last };
}

const throwsAlign = (fn: () => unknown, message: RegExp, why?: string) =>
	assert.throws(fn, (error: unknown) => error instanceof AlignError && message.test(error.message), why ?? `expected AlignError ${message}`);

test("create: a complete document with fresh ids, rev 1, derived status aligning, and a snapshot in details", () => {
	const { last, docs } = run([{ ops: [CREATE] }]);
	const doc = last.details.doc!;
	assert.equal(doc.id, "al_1");
	assert.deepEqual(doc.findings.map((f) => f.id), ["f1", "f2"]);
	assert.deepEqual(doc.approach.map((a) => a.id), ["a1", "a2"]);
	assert.deepEqual(doc.rejected, [{ id: "x1", option: "Client-side export", why: "too slow for big sessions" }]);
	assert.deepEqual(doc.questions.map((q) => q.id), ["q1", "q2", "q3"]);
	assert.deepEqual(doc.questions[0]!.options, [{ label: "Collapsed", tradeoff: "smaller" }, { label: "Full", tradeoff: "complete" }]);
	assert.equal(doc.questions[0]!.context, "Tool output is most of the bytes.");
	assert.equal(doc.rev, 1);
	assert.equal(doc.createdAt, NOW);
	assert.equal(alignStatus(doc), "aligning");
	assert.deepEqual(last.details.changes, [{ kind: "created" }]);
	assert.equal(last.details.line, "created");
	assert.equal(docs.length, 1);
	// The echo: the doc's line and one line per open question with its recommendation.
	assert.match(last.text, /^al_1 "Session export" · aligning · 3 of 3 open · v1 · created$/m);
	assert.match(last.text, /^ {2}q2 Format — open \(rec: plain JSONL\)$/m);
});

test("create: strict — every question needs a recommendation, unknown fields are named, empty strings refused", () => {
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "create", title: "t", summary: "s", questions: [{ topic: "x", ask: "y" }] }] }, env), /questions\[0\]\.recommendation must be an object/);
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "create", title: "t", summary: "s", questions: [{ ...Q("x"), answer: "no" }] }] }, env), /unknown field "answer"/);
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "create", title: " ", summary: "s" }] }, env), /title must be a non-empty string/);
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "create", title: "t" }] }, env), /ops\[0\] \(create\): summary is required/);
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "create", title: "t", summary: "" }] }, env), /summary must be a non-empty string/);
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "decide", q: "q1", decision: "x", topic: "nope" }] }, env), /ops\[0\] \(decide\): unknown field "topic"/);
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "create", title: "t", summary: "s", questions: [{ ...Q("x"), answer: "no" }] }] }, env), /unknown field "answer" \(allowed/, "no hint where the meant field isn't allowed either");
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "frobnicate" }] }, env), /ops\[0\]\.op must be one of/);
	throwsAlign(() => applyAlignCall([], { ops: [] }, env), /non-empty array/);
	throwsAlign(() => applyAlignCall([], { ops: [Q("a")] }, env), /ops\[0\]\.op must be one of/);
});

test("import: the same document from a JSON file at an absolute path, strictly validated, with the file named in every error", () => {
	files["/plans/plan.json"] = JSON.stringify({ title: "From a worker", summary: "Planned elsewhere.", approach: ["one"], questions: [Q("Scope")] });
	const { last } = run([{ ops: [{ op: "import", path: "/plans/plan.json" }] }]);
	assert.equal(last.details.doc!.title, "From a worker");
	assert.deepEqual(last.details.changes, [{ kind: "created", fromFile: true }], "the stored change keeps its name");
	assert.equal(last.details.line, "created from file");
	files["~/plans/home.json"] = files["/plans/plan.json"]!;
	assert.equal(run([{ ops: [{ op: "import", path: "~/plans/home.json" }] }]).last.details.doc!.title, "From a worker", "~/ counts as absolute");

	throwsAlign(() => applyAlignCall([], { ops: [{ op: "import", path: "plan.json" }] }, env), /ops\[0\] \(import\): path must be absolute \(e\.g\. "\/tmp\/align-plan\.json"\), not "plan\.json"/);
	files["/p/bad.json"] = "{ title: nope";
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "import", path: "/p/bad.json" }] }, env), /^import \/p\/bad\.json: not valid JSON/);
	files["/p/extra.json"] = JSON.stringify({ title: "t", summary: "s", status: "aligning" });
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "import", path: "/p/extra.json" }] }, env), /^import \/p\/extra\.json: unknown field "status"/);
	files["/p/types.json"] = JSON.stringify({ title: "t", summary: "s", findings: "one string" });
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "import", path: "/p/types.json" }] }, env), /^import \/p\/types\.json: findings must be an array/);
	files["/p/deep.json"] = JSON.stringify({ title: "t", summary: "s", questions: [Q("a"), { ...Q("b"), options: [{ label: "x" }] }] });
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "import", path: "/p/deep.json" }] }, env), /questions\[1\]\.options\[0\]\.tradeoff must be a non-empty string/);
	files["/p/array.json"] = "[]";
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "import", path: "/p/array.json" }] }, env), /must be a JSON object/);
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "import", path: "/p/missing.json" }] }, env), /^import \/p\/missing\.json: cannot read it \(ENOENT/);
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "import", path: "/plans/plan.json", title: "both" }] }, env), /ops\[0\] \(import\): unknown field "title" \(allowed: op, path\)/);
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "create", title: "t", summary: "s" }, { op: "import", path: "/plans/plan.json" }] }, env), /create or import must be the first op, once per call/);
	// A parse error says where, never what: no quote of the file's first bytes.
	files["/p/secret.txt"] = "SECRET_TOKEN=abc123";
	assert.throws(
		() => applyAlignCall([], { ops: [{ op: "import", path: "/p/secret.txt" }] }, env),
		(error: Error) => /^import \/p\/secret\.txt: not valid JSON/.test(error.message) && !/SECRET|abc123/.test(error.message),
	);
});

test("hints: the names models reached for in the eval point at the op or field meant", () => {
	const { docs } = run([{ ops: [CREATE] }]);
	const hint = (call: unknown, message: RegExp, start = docs) => throwsAlign(() => applyAlignCall(start, call, env), message);
	// Fields borrowed from pi's edit, the older shape, or a sibling op.
	hint({ ops: [{ op: "edit", id: "a1", newText: "x" }] }, /ops\[0\] \(edit\): unknown field "newText" \(did you mean "text"\?\)/);
	hint({ ops: [{ op: "edit", id: "a1", replacement: "x" }] }, /unknown field "replacement" \(did you mean "text"\?\)/);
	hint({ ops: [{ op: "import", file: "/plans/plan.json" }] }, /ops\[0\] \(import\): unknown field "file" \(did you mean "path"\?\)/, []);
	hint({ ops: [{ op: "drop_question", q: "q1", why: "later" }] }, /\(drop_question\): unknown field "why" \(did you mean "reason"\?\)/);
	hint({ ops: [{ op: "drop_alignment", why: "later" }] }, /\(drop_alignment\): unknown field "why" \(did you mean "reason"\?\)/);
	hint({ ops: [{ op: "exempt", why: "trivial" }] }, /\(exempt\): unknown field "why" \(did you mean "reason"\?\)/, []);
	hint({ ops: [{ op: "edit_rejected", id: "x1", reason: "slow" }] }, /\(edit_rejected\): unknown field "reason" \(did you mean "why"\?\)/);
	hint({ ops: [{ op: "accept", q: ["q1"] }] }, /\(accept\): unknown field "q" \(did you mean "qs"\?\)/);
	hint({ ops: [{ op: "edit_question", id: "q1", ask: "x" }] }, /\(edit_question\): unknown field "id" \(did you mean "q"\?\)/);
	hint({ ops: [{ op: "status", status: "implementing" }] }, /\(status\): unknown field "status" \(did you mean "to"\?\)/);
	// Op names.
	hint({ ops: [{ op: "delete", ids: ["f1"] }] }, /ops\[0\]\.op "delete" is not an op: use \{op: "remove", ids: \[\.\.\.\]\}/);
	hint({ ops: [{ op: "add_question", questions: [Q("x")] }] }, /ops\[0\]\.op "add_question" is not an op: use \{op: "add", questions: \[\.\.\.\]\}/);
	hint({ ops: [{ op: "drop", q: "q1", why: "x" }] }, /ops\[0\]\.op "drop" is not an op: use drop_question \{q, reason\} for one question, or drop_alignment \{reason\}/);
	// The older shapes of ops that kept their name.
	hint({ ops: [{ op: "create", fromFile: "/plans/plan.json" }] }, /ops\[0\] \(create\): a file is imported with \{op: "import", path: "\/absolute\/path\.json"\}/, []);
	hint({ ops: [{ op: "accept", q: "open" }] }, /ops\[0\] \(accept\): every open question is accepted with \{op: "accept_all"\}/);
	hint({ ops: [{ op: "edit", id: "q2", ask: "x" }] }, /ops\[0\] \(edit\): a question is changed with \{op: "edit_question", q: "q2"/);
	hint({ ops: [{ op: "edit", id: "x1", why: "x" }] }, /ops\[0\] \(edit\): a rejected alternative is changed with \{op: "edit_rejected", id: "x1"/);
	hint({ ops: [{ op: "edit", title: "x" }] }, /ops\[0\] \(edit\): the title and summary are changed with \{op: "edit_doc"/);
	// No wrapper.
	hint({ op: "decide", q: "q1", decision: "yes" }, /^wrap ops in \{ops: \[\.\.\.\]\}/);
	hint([{ op: "decide", q: "q1", decision: "yes" }], /^wrap ops in \{ops: \[\.\.\.\]\}/);
	// Required fields are named when missing.
	hint({ ops: [{ op: "edit", id: "a1" }] }, /ops\[0\] \(edit\): text is required/);
	hint({ ops: [{ op: "drop_question", q: "q1" }] }, /ops\[0\] \(drop_question\): reason is required/);
	hint({ ops: [{ op: "accept", qs: "q1" }] }, /ops\[0\] \(accept\): qs must be an array/);
	hint({ ops: [{ op: "decide", q: ["q1"], decision: "x" }] }, /ops\[0\] \(decide\): q must be one question id like "q3"/);
});

test("\"1 yes, 2 your rec\": decide one, accept the other, the third stays open and blocks implementing", () => {
	const { docs, last } = run([{ ops: [CREATE] }, { ops: [{ op: "decide", q: "q1", decision: "yes" }, { op: "accept", qs: ["q2"] }] }]);
	assert.equal(last.details.line, "q1 decided · q2 accepted");
	assert.deepEqual(docs[0]!.questions.map((q) => q.decision ? basisOfDecision(q.decision) : "open"), ["unknown", "accepted-recommendation", "open"]);
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "status", to: "implementing" }] }, env), /still has 1 open question \(q3\): only once the user has answered it/);
	// "go": a plain go-ahead takes the recommendation for what is left.
	const going = run([{ ops: [{ op: "accept_all" }, { op: "status", to: "implementing" }] }], docs).last.details;
	assert.equal(going.line, "q3 accepted · → implementing");
});

test("ALIGN_OP_FIELDS is what applyAlignCall enforces: each op's minimal call applies, and each required field is required", () => {
	const minimal: Record<(typeof ALIGN_OPS)[number], Record<string, unknown>> = {
		create: { title: "t", summary: "s" },
		import: { path: "/plans/plan.json" },
		add: { findings: ["x"] },
		edit: { id: "a1", text: "x" },
		edit_question: { q: "q1", ask: "x" },
		edit_rejected: { id: "x1", why: "x" },
		edit_doc: { title: "x" },
		remove: { ids: ["f1"] },
		decide: { q: "q1", decision: "x" },
		accept: { qs: ["q1"] },
		accept_all: {},
		reopen: { q: "q1" },
		drop_question: { q: "q1", reason: "x" },
		drop_alignment: { reason: "x" },
		status: { to: "done" },
		fix: { q: "q1", step: "sent" },
		exempt: { reason: "x" },
		change_request: {},
		get: {},
	};
	assert.deepEqual(Object.keys(minimal).sort(), [...ALIGN_OPS].sort());
	files["/plans/plan.json"] = JSON.stringify({ title: "t", summary: "s" });
	// A start where each op applies: q1 decided (reopen), q2 open, everything else open.
	const start = run([{ ops: [CREATE] }, { ops: [{ op: "decide", q: "q1", decision: "yes" }] }]).docs;
	const startFor = (op: AlignOpName) => (op === "fix" ? goingCard() : op === "reopen" ? start : op === "status" ? run([{ ops: [{ op: "accept_all" }] }], start).docs : op === "decide" || op === "accept" || op === "edit_question" || op === "drop_question" ? run([{ ops: [{ op: "reopen", q: "q1" }] }], start).docs : start);
	for (const op of ALIGN_OPS) {
		const docs = op === "create" || op === "import" || op === "exempt" || op === "change_request" ? [] : startFor(op);
		applyAlignCall(docs, { ops: [{ op, ...minimal[op] }] }, env);
		const { required, optional } = ALIGN_OP_FIELDS[op];
		assert.deepEqual([...required, ...optional].filter((k) => !(k in minimal[op]) && required.includes(k)), [], `${op}: the minimal call has every required field`);
		for (const key of required) {
			const { [key]: _gone, ...rest } = minimal[op];
			throwsAlign(() => applyAlignCall(docs, { ops: [{ op, ...rest }] }, env), new RegExp(`\\(${op}\\): ${key} is required`));
		}
	}
});

const DIFF_TITLE = "2 places where this work differs from what you agreed";
/** A question of such a card: its promise, the recorded difference it asks about, and what picking each option comes to. */
const DIFFQ = (topic: string, spec: string | undefined = "§shop.orders/list") => ({
	...Q(topic), ...(spec === undefined ? {} : { spec }), finding: `find_${topic.toLowerCase().replace(/\W/g, "-")}-1`,
	options: [{ label: "yes", tradeoff: "It stays as built.", outcome: "accept" }, { label: "Change it", tradeoff: "It is changed to what was agreed.", outcome: "change" }],
});
const DIFF_CARD = { op: "create", title: DIFF_TITLE, summary: "Matches 4 of 6; two differ.", differences: "saved-views", questions: [DIFFQ("Sort order"), DIFFQ("Empty page", "§shop.orders.list/empty")] };

test("a card of differences: its mark stays through every later change, a reopened chat and an import, and is never added or taken off", () => {
	const mark = { draft: "saved-views" };
	let docs = run([{ ops: [DIFF_CARD] }]).docs;
	assert.equal(docs[0]!.differences!.draft, "saved-views");
	const steps: unknown[] = [
		{ op: "edit_doc", title: "Something else", summary: "s" },
		{ op: "add", findings: ["Choices made: none"], questions: [DIFFQ("Third")] },
		{ op: "edit_question", q: "q1", ask: "Which order?", spec: "§shop.orders/order" },
		{ op: "decide", q: "q1", decision: "yes", basis: "stated", outcome: "accept" },
		{ op: "drop_question", q: "q3", reason: "fixed" },
		{ op: "accept", qs: ["q2"] },
		{ op: "status", to: "implementing" },
		{ op: "reopen", q: "q2" },
		{ op: "accept_all" },
		{ op: "status", to: "done" },
		{ op: "status", to: "open" },
		{ op: "drop_alignment", reason: "r" },
	];
	const markOf = (doc: AlignDocument) => ({ draft: doc.differences?.draft });
	for (const op of steps) {
		const { last } = run([{ doc: "al_1", ops: [op] }], docs);
		assert.deepEqual(markOf(last.details.doc!), mark, JSON.stringify(op));
		// As a reopened chat reads it: the saved result, folded.
		docs = foldAlignments([{ type: "message", message: { role: "toolResult", toolName: "align", isError: false, details: JSON.parse(JSON.stringify(last.details)) } }]).docs;
		assert.deepEqual(markOf(docs[0]!), mark, `${JSON.stringify(op)}, read back`);
	}
	files["/plans/differences.json"] = JSON.stringify({ ...DIFF_CARD, op: undefined });
	assert.deepEqual(markOf(run([{ ops: [{ op: "import", path: "/plans/differences.json" }] }]).docs[0]!), mark);
	// Never afterwards, on a marked card or a plain one.
	const card = run([{ ops: [DIFF_CARD] }]).docs, plain = run([{ ops: [CREATE] }]).docs;
	for (const start of [card, plain]) {
		throwsAlign(() => applyAlignCall(start, { ops: [{ op: "edit_doc", title: "t", differences: "other" }] }, env), /edit_doc\): a card of differences is marked when it is made/);
		throwsAlign(() => applyAlignCall(start, { ops: [{ op: "add", findings: ["x"], differences: "other" }] }, env), /unknown field "differences"/);
	}
});

test("a card of differences: refused under its title without the mark, and with a question that names no promise, saying what is missing", () => {
	const { differences: _, ...rest } = DIFF_CARD, unmarked = { ...rest, questions: [Q("Sort order")] };
	for (const title of [DIFF_TITLE, "1 place where this work differs from what you agreed", "5 places this work differs from what you agreed", "**12 PLACES where this work differs from what you agreed**", "Two places where this work differs from what you agreed: the list"]) {
		throwsAlign(() => applyAlignCall([], { ops: [{ ...unmarked, title }] }, env), /ops\[0\] \(create\): differences is missing/, title);
		files["/plans/differences.json"] = JSON.stringify({ ...unmarked, op: undefined, title });
		throwsAlign(() => applyAlignCall([], { ops: [{ op: "import", path: "/plans/differences.json" }] }, env), /^import \/plans\/differences\.json: differences is missing/, title);
	}
	for (const title of ["Where this work differs", "Places to eat", "How the two differ from what you agreed"]) assert.equal(run([{ ops: [{ ...unmarked, title }] }]).docs[0]!.differences, undefined, title);
	for (const spec of [undefined, "later", "§shop.orders/list and §shop.orders/empty", "shop.orders/list"]) {
		const call = { ...DIFF_CARD, questions: [DIFFQ("Fine"), { ...Q("Bare"), ...(spec === undefined ? {} : { spec }) }] };
		throwsAlign(() => applyAlignCall([], { ops: [call] }, env), /\(create\): q2 "Bare" names no promise.*every question gives in spec/, String(spec));
	}
	// Nor does a later call leave one so; a dropped question asks nothing.
	const docs = run([{ ops: [DIFF_CARD] }]).docs;
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "add", questions: [Q("Late")] }] }, env), /al_1: q3 "Late" names no promise/);
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "edit_question", q: "q1", spec: "" }] }, env), /al_1: q1 "Sort order" names no promise/);
	run([{ ops: [{ op: "drop_question", q: "q1", reason: "fixed" }, { op: "edit_question", q: "q1", spec: "" }] }], docs);
	for (const differences of ["", "Saved Views", "../saved-views", 5]) throwsAlign(() => applyAlignCall([], { ops: [{ ...DIFF_CARD, differences }] }, env), /differences must be/, String(differences));
});

/** A card of differences with q1 answered and q2 open. */
const answeredCard = () => run([{ ops: [DIFF_CARD] }, { ops: [{ op: "decide", q: "q1", decision: "Change it", basis: "stated", outcome: "change" }] }]).docs;
/** The same, once the user said to go ahead with that answer. */
const goingCard = () => run([{ ops: [{ op: "status", to: "implementing" }] }], answeredCard()).docs;
/** The results of the calls that made it, as a reopened chat reads them: what was released comes from the go-ahead among them. */
const goingCalls = () => played([[DIFF_CARD], [SAY("q1", "Change it")], [GO_AHEAD]]).all;
const FIX = (step: string, worker?: string, q = "q1") => ({ op: "fix", q, step, ...(worker === undefined ? {} : { worker }) });
/** A saved result read back, as a reopened chat does. */
const reread = (details: AlignDetails) => foldAlignments([{ type: "message", message: { role: "toolResult", toolName: "align", isError: false, details: JSON.parse(JSON.stringify(details)) } }]).docs;

/** What holds promises and decisions still while a landing waits: the approval covers them as they stood. */
const LANDING = /While this branch's landing is queued or checking, change no promise and record no decision: fix, and write both once it has landed\.$/;

test("fix: a change that went back to be made is kept on its answer, with who has it, and shown by get", () => {
	const all = goingCalls();
	let docs = foldAlignments(saved(all)).docs;
	const decision = docs[0]!.questions[0]!.decision!.id!, at = "2026-09-28T11:00:00.000Z";
	const send = (op: Record<string, unknown>) => {
		const out = applyAlignCall(docs, { doc: "al_1", ops: [op] }, { ...env, now: at });
		assert.deepEqual(out.details.changes, [{ kind: "edited", ids: [op.q] }], "an ordinary edit to every reader of changes");
		all.push(out.details);
		docs = foldAlignments(saved(all)).docs;
		return docs[0]!.questions.find((q) => q.id === op.q)!.fix;
	};
	assert.deepEqual(send(FIX("sent", " Ann  B ")), { decision, step: "sent", at, worker: "Ann B" });
	assert.match(toMarkdown(docs[0]!), /Change: sent back to Ann B, 2026-09-28T11/);
	assert.deepEqual(send(FIX("sent")), { decision, step: "sent", at }, "sent again: nobody named, nobody kept");
	// A finished card still takes it, without opening again; each question keeps its own.
	all.push(applyAlignCall(docs, { ops: [{ op: "decide", q: "q2", decision: "Change it", outcome: "change" }, { op: "status", to: "done" }] }, env).details);
	docs = foldAlignments(saved(all)).docs;
	assert.equal(send(FIX("sent", "Di", "q2"))!.worker, "Di");
	assert.deepEqual([docs[0]!.phase, docs[0]!.questions[0]!.fix!.step], ["done", "sent"]);
});

test("fix: refused where it would record what the card can't know, and nothing is kept", () => {
	const card = goingCard();
	const legacy = structuredClone(card);
	legacy[0]!.questions[0]!.decision = { text: "Change it", by: "user", at: NOW };
	const plain = run([{ ops: [CREATE, { op: "decide", q: "q1", decision: "yes" }] }]).docs;
	const cases: [string, readonly AlignDocument[], unknown, RegExp][] = [
		["an ordinary alignment", plain, FIX("sent"), /al_1 is not a card of differences/],
		["an ordinary alignment that is done", run([{ ops: [{ op: "accept_all" }, { op: "status", to: "done" }] }], plain).docs, FIX("sent"), /not a card of differences/],
		["an open question", card, FIX("sent", "Ann", "q2"), /q2 is open; decide it first/],
		["a dropped question", run([{ ops: [{ op: "drop_question", q: "q1", reason: "r" }] }], card).docs, FIX("sent"), /q1 is dropped; reopen it and decide it first/],
		["an answer without an id", legacy, FIX("sent"), /q1 has an answer from before answers had ids; reopen it and decide it first/],
		["another step", card, FIX("done", "Ann"), /step must be sent/],
		["that it was made", card, FIX("fixed", "Ann"), /step fixed is no longer recorded here: whoever made the change records it, as the result of that fix/],
		["that it matches", card, FIX("matches", "Cy"), /step matches is no longer recorded here: the reviewer who looked at it again records it/],
		["that it still differs", card, FIX("differs", "Cy"), /step differs is no longer recorded here: the reviewer .* for the second round, reopen this question/],
		["a name too long", card, FIX("sent", "x".repeat(81)), /at most 80 characters/],
		["a home path", card, FIX("sent", "Ann in /home/ann/x"), /no path or other private detail/],
	];
	for (const [what, docs, op, message] of cases) {
		const before = JSON.stringify(docs);
		throwsAlign(() => applyAlignCall(docs, { doc: "al_1", ops: [op] }, env), message, what);
		assert.equal(JSON.stringify(docs), before, what);
	}
	run([{ ops: [FIX("sent", "x".repeat(80))] }], card);
});

test("fix: it belongs to one answer, a broken one reads as none, and every step an older card holds still shows", () => {
	const sent = run([{ ops: [FIX("sent", "Ann")] }], goingCard()).docs;
	for (const ops of [[{ op: "reopen", q: "q1" }], [{ op: "reopen", q: "q1" }, { op: "decide", q: "q1", decision: "Accept it", outcome: "accept" }], [{ op: "drop_question", q: "q1", reason: "r" }]])
		assert.ok(!("fix" in run([{ ops }], sent).docs[0]!.questions[0]!), JSON.stringify(ops));
	const doc = sent[0]!, fixed = { ...doc.questions[0]!.fix!, step: "fixed", fixedAt: NOW };
	const read = (v: unknown) => normalizeAlignDocument({ ...doc, questions: [{ ...doc.questions[0]!, fix: v }, doc.questions[1]!] })!;
	for (const [v, shown] of [[fixed, /Change: fixed by Ann, .*; not checked again yet/], [{ ...fixed, step: "matches", checker: "Cy" }, /checked again by Cy, .*: it matches/], [{ ...fixed, step: "differs", checker: "Cy" }, /checked again by Cy, .*: it still differs/]] as const) {
		assert.deepEqual(read(v).questions[0]!.fix, v);
		assert.match(toMarkdown(read(v)), shown);
	}
	for (const v of [null, "fixed", {}, { ...fixed, decision: "dec_other" }, { ...fixed, step: "done" }, { ...fixed, at: 1 }, { ...fixed, worker: undefined }, { ...fixed, worker: "" }, { ...fixed, fixedAt: undefined }, { ...fixed, step: "matches" }]) {
		const q = read(v).questions[0]!;
		assert.ok(!("fix" in q), JSON.stringify(v));
		assert.equal(q.decision!.text, "Change it", "the answer stands");
	}
});

test("an answer on a card of differences says whether to act on it yet; an ordinary alignment's says nothing", () => {
	const answer = (docs: readonly AlignDocument[], ops: unknown[]) => applyAlignCall(docs, { ops }, env).text;
	const card = run([{ ops: [DIFF_CARD] }]).docs;
	assert.match(answer(card, [{ op: "accept", qs: ["q1"] }]), /q2 on this card of differences still has no answer: change no promise and send no fix until every question is answered, or the user says to go ahead with what they answered: then set status implementing first\.$/);
	assert.match(answer(answeredCard(), [{ op: "decide", q: "q2", decision: "Accept", outcome: "accept" }]), /Every difference on this card is answered: act on the answers now.*step: "sent"/);
	assert.match(answer(answeredCard(), [{ op: "decide", q: "q2", decision: "Accept", outcome: "accept" }]), LANDING, "this is what the chat reads last");
	// A follow-up that took the first draft's name again would take its place in the Spec tab. The tool knows of no landing, so it says when.
	const ANEW = /Once this branch has landed and its folder is gone, do this on a new branch with a new name, in a draft with another name than "saved-views"\. While/, all = [{ op: "decide", q: "q2", decision: "Accept", outcome: "accept" }];
	assert.match(answer(answeredCard(), all), ANEW);
	const elsewhere = run([{ ops: [{ ...DIFF_CARD, differences: "boat-rules" }, { op: "accept_all" }] }]).last.text;
	assert.match(elsewhere, /another name than "boat-rules"/, "the card's own draft");
	assert.match(answer(answeredCard(), [{ op: "status", to: "implementing" }]), ANEW, "gone ahead with some left open");
	assert.doesNotMatch(answer(card, [{ op: "accept", qs: ["q1"] }]), /has landed|new branch/, "half answered");
	assert.doesNotMatch(answer(run([{ ops: [CREATE] }]).docs, [{ op: "accept_all" }, { op: "status", to: "implementing" }]), /has landed|new branch/, "an ordinary alignment");
	// A drop that leaves nothing open finishes the card, when an answer is left to act on.
	assert.match(answer(answeredCard(), [{ op: "drop_question", q: "q2", reason: "r" }]), /Every difference on this card is answered: act on the answers now/);
	assert.doesNotMatch(answer(card, [{ op: "drop_question", q: "q1", reason: "r" }]), /difference/);
	assert.doesNotMatch(answer(card, [{ op: "drop_question", q: "q1", reason: "r" }, { op: "drop_question", q: "q2", reason: "r" }]), /act on/, "nothing was answered");
	assert.doesNotMatch(answer(answeredCard(), [{ op: "edit_doc", summary: "s" }]), /difference on this card|card of differences still/);
	assert.doesNotMatch(answer(run([{ ops: [CREATE] }]).docs, [{ op: "accept_all" }]), /difference/);
});

test("the user goes ahead with what they answered: a card of differences may be implementing with questions open, and still takes answers", () => {
	const three = { ...DIFF_CARD, questions: [...DIFF_CARD.questions, DIFFQ("Third")] };
	const GO = { op: "status", to: "implementing" };
	const none = run([{ ops: [three] }]).docs;
	assert.match(alignGuideText({ review: false, visual: false }, "status"), /never while a question is open .*, except on a card of differences, for the answers the user goes ahead with;/, "the tool's own rule allows it");
	throwsAlign(() => applyAlignCall(none, { ops: [GO] }, env), /no question on al_1 is answered: there is nothing to go ahead with/);
	const one = run([{ ops: [{ op: "decide", q: "q1", decision: "yes", basis: "stated", outcome: "accept" }] }], none).docs;
	const first = run([{ ops: [GO] }], one);
	assert.equal(first.last.details.doc!.phase, "implementing");
	assert.match(first.last.text, /The user goes ahead with what they answered: act on those answers now \(AGREED\.md section 4\)\. q2, q3 stay open, and their promises stay as they are\./);
	assert.match(first.last.text, LANDING);
	assert.doesNotMatch(first.last.text, /Every difference/);
	// Read back, the open ones are open: answered as before, and a half-answered card says to wait again.
	const later = run([{ ops: [{ op: "accept", qs: ["q2"] }] }], reread(first.last.details));
	assert.deepEqual([later.last.details.doc!.phase, later.last.details.doc!.questions[1]!.decision!.text], ["implementing", "yes"]);
	assert.match(later.last.text, /q3 on this card of differences still has no answer: change no promise/);
	assert.match(run([{ ops: [GO] }], later.docs).last.text, /act on those answers now.* q3 stays open, and its promise stays as it is/, "a second go-ahead");
	throwsAlign(() => applyAlignCall(later.docs, { ops: [{ op: "status", to: "done" }] }, env), /still has 1 open question \(q3\)/, "done needs them all");
	// The card's Go With Recommendations on one that is implementing already: accept_all, then the go-ahead.
	const rest = run([{ ops: [{ op: "accept_all" }, GO] }], later.docs);
	assert.match(rest.last.text, /Every difference on this card is answered/);
	run([{ ops: [{ op: "status", to: "done" }] }], rest.docs);
	// The hidden note never says to set done while it has open questions.
	assert.doesNotMatch(alignStateNote(first.docs)!, /set status done/);
	assert.match(alignStateNote(rest.docs)!, /set status done/);
	// An ordinary alignment as before.
	const plain = run([{ ops: [CREATE] }, { ops: [{ op: "accept", qs: ["q1"] }] }]).docs;
	throwsAlign(() => applyAlignCall(plain, { ops: [GO] }, env), /still has 2 open questions/);
	const going = run([{ ops: [{ op: "accept_all" }, GO] }], plain).docs;
	throwsAlign(() => applyAlignCall(going, { ops: [GO] }, env), /al_1 is already implementing/);
	assert.match(alignStateNote(run([{ ops: [{ op: "add", questions: [Q("Late")] }] }], going).docs)!, /set status done/);
});

test("a worker fixing one difference is handed the card with its open questions as not decided, never as work to do", () => {
	const going = run([{ ops: [{ op: "status", to: "implementing" }] }], answeredCard()).docs;
	const worker = workerCardText(going)!, coordinator = coordinatorCardText(going)!;
	assert.match(worker, /Decided with the user:\n- q1 Sort order: Change it\n {2}The recorded difference is find_sort-order-1\. .*\nOpen \(not decided, never work to do\):\n- q2 Empty page: open \(not decided\)/);
	assert.match(coordinator, /### Decided\n- q1 Sort order\. Decided: Change it[\s\S]*### Open \(not decided, never work to do\)\n- q2 Empty page\. Open: not decided\./);
	const plain = run([{ ops: [CREATE, { op: "accept_all" }, { op: "status", to: "implementing" }, { op: "add", questions: [Q("Late")] }] }]).docs;
	assert.match(workerCardText(plain)!, /\nOpen \(not decided\):\n/);
	assert.match(coordinatorCardText(plain)!, /\n### Open \(not decided\)\n/);
});

/** A branch's align results as they are saved; `old`: a card from before its questions named a recorded difference. */
const saved = (all: readonly AlignDetails[], old = false) =>
	all.map((details) => {
		const copy = JSON.parse(JSON.stringify(details)) as AlignDetails;
		delete (copy.doc?.differences as { released?: unknown } | undefined)?.released;
		if (old) for (const q of copy.doc?.questions ?? []) delete q.finding;
		return { type: "message", message: { role: "toolResult", toolName: "align", isError: false, details: copy } };
	});
/** Calls in turn on what a chat reads back from its saved results, and the results so far. */
function played(calls: unknown[][], old = false): { docs: AlignDocument[]; all: AlignDetails[] } {
	const all: AlignDetails[] = [];
	const docs = () => foldAlignments(saved(all, old)).docs;
	for (const ops of calls) all.push(applyAlignCall(docs(), { ops }, env).details);
	return { docs: docs(), all };
}
/** Under which words each question of the first card stands in a card handed over: the nearest line before it that is no item. */
const standsUnder = (card: string, q: string) => {
	const lines = card.split("\n"), at = lines.findIndex((l) => l.startsWith(`- ${q} `));
	assert.ok(at >= 0, `${q} is there: ${card}`);
	return lines.slice(0, at).filter((l) => !/^(- | {2})/.test(l)).at(-1)!;
};

const THREE = { ...DIFF_CARD, questions: [DIFFQ("Sort order"), DIFFQ("Imports"), DIFFQ("Paper size")] };
const SAY = (q: string, decision: string, outcome: string | undefined = decision.startsWith("Keep") ? "accept" : "change") => ({ op: "decide", q, decision, basis: "stated", ...(outcome ? { outcome } : {}) });
const GO_AHEAD = { op: "status", to: "implementing" };

test("a card of differences hands over only the answers the user released: to a worker, a coordinator and as a card named for reference, on either saved shape", () => {
	const cases: { what: string; calls: unknown[][]; given: string[]; waits: string[] }[] = [
		{ what: "one answered after the go-ahead", calls: [[THREE], [SAY("q1", "Change it")], [GO_AHEAD], [SAY("q2", "Remove imports")]], given: ["q1"], waits: ["q2"] },
		{ what: "both answered in the call with the go-ahead, one after it", calls: [[THREE], [SAY("q1", "Change it"), GO_AHEAD, SAY("q2", "Remove imports")]], given: ["q1"], waits: ["q2"] },
		{ what: "a second go-ahead", calls: [[THREE], [SAY("q1", "Change it")], [GO_AHEAD], [SAY("q2", "Remove imports")], [GO_AHEAD]], given: ["q1", "q2"], waits: [] },
		{ what: "every question answered, with no second go-ahead", calls: [[THREE], [SAY("q1", "Change it")], [GO_AHEAD], [SAY("q2", "Remove imports")], [SAY("q3", "Keep A4")]], given: ["q1", "q2", "q3"], waits: [] },
		{ what: "the last one dropped", calls: [[THREE], [SAY("q1", "Change it")], [GO_AHEAD], [SAY("q2", "Remove imports")], [{ op: "drop_question", q: "q3", reason: "r" }]], given: ["q1", "q2"], waits: [] },
		{ what: "an answer changed after its go-ahead", calls: [[THREE], [SAY("q1", "Change it")], [GO_AHEAD], [{ op: "reopen", q: "q1" }], [SAY("q1", "Remove imports")]], given: [], waits: ["q1"] },
		{ what: "a question added once all were released", calls: [[THREE], [SAY("q1", "Change it"), SAY("q2", "Two"), SAY("q3", "Three")], [GO_AHEAD], [{ op: "add", questions: [DIFFQ("Late"), DIFFQ("Later")] }], [SAY("q4", "Remove imports")]], given: ["q1", "q2", "q3"], waits: ["q4"] },
		{ what: "no go-ahead at all, the card named for reference", calls: [[THREE], [SAY("q2", "Remove imports")]], given: [], waits: ["q2"] },
	];
	for (const old of [false, true]) {
		for (const { what, calls, given, waits } of cases) {
			const { docs } = played(calls, old), doc = docs[0]!;
			for (const [who, card] of [["worker", workerCardText(docs, ["al_1"])!], ["coordinator", coordinatorCardText(docs, ["al_1"])!]] as const) {
				const label = `${what}, ${who}${old ? ", an old saved card" : ""}`;
				for (const q of given) assert.match(standsUnder(card, q), /^(Decided with the user:|### Decided)$/, `${label}: ${q}`);
				for (const q of waits) {
					assert.match(standsUnder(card, q), /^(### )?Answered, waiting for the user's go-ahead \(not decided, never work to do\):?$/, `${label}: ${q}`);
					assert.doesNotMatch(card.split("Earlier answers, replaced and void:")[0]!, /Remove imports/, `${label}: the answer itself isn't handed over`);
				}
				for (const q of doc.questions.filter((x) => !x.decision && !x.dropped)) assert.match(standsUnder(card, q.id), /^(### )?Open \(not decided, never work to do\):?$/, `${label}: ${q.id}`);
			}
			for (const q of waits) throwsAlign(() => applyAlignCall(docs, { ops: [FIX("sent", "Ann", q)] }, env), /hasn't released/, `${what}: no fix of ${q} is sent`);
			for (const q of given) {
				const fix = () => applyAlignCall(docs, { ops: [FIX("sent", "Ann", q)] }, env);
				if ((doc.questions.find((x) => x.id === q)!.decision as { outcome?: string }).outcome === "change") fix();
				else throwsAlign(fix, /accepts what was built: there is nothing to fix/);
			}
		}
	}
});

test("an old card whose go-aheads can't be read back: nobody knows which answers were released, it says so, and none is handed over as decided", () => {
	const { all } = played([[THREE], [SAY("q1", "Change it")], [GO_AHEAD], [SAY("q2", "Remove imports")]], true);
	// The chat's history before the last result is gone, or a result in the middle of it is.
	for (const left of [all.slice(-1), [all[0]!, all[1]!, all[3]!]]) {
		const docs = foldAlignments(saved(left, true)).docs;
		for (const card of [workerCardText(docs)!, coordinatorCardText(docs)!]) {
			for (const q of ["q1", "q2"]) assert.match(standsUnder(card, q), /isn't known which of these answers the user released.*none counts as decided.*never work to do/);
			assert.doesNotMatch(card, /Remove imports|: Change it|Decided with the user|### Decided/);
		}
		throwsAlign(() => applyAlignCall(docs, { ops: [FIX("sent", "Ann")] }, env), /isn't known whether/);
		// The next go-ahead settles it.
		assert.match(workerCardText(run([{ ops: [GO_AHEAD] }], docs).docs)!, /Decided with the user:\n- q1 Sort order: Change it\n- q2 Imports: Remove imports\n/);
	}
});

test("an ordinary alignment hands over an answer given while it is implemented at once", () => {
	const { docs } = played([[CREATE, { op: "accept_all" }, GO_AHEAD], [{ op: "add", questions: [Q("Late")] }], [{ op: "decide", q: "q4", decision: "At once", basis: "stated" }]]);
	assert.match(workerCardText(docs)!, /Decided with the user:[\s\S]*- q4 Late: At once/);
	assert.match(coordinatorCardText(docs)!, /- q4 Late\. Decided: At once/);
});

type CardOn = Extract<CardAnswer, CardStanding>;
/** A record that has on its card exactly what the card itself says. */
const onRecord = (doc: AlignDocument, more: Partial<CardStanding> & { findings?: Record<string, { line?: string; agreed: string }>; mistaken?: Record<string, string> } = {}): CardAnswer => ({
	work: "wk_1", findings: {}, sent: {},
	answers: Object.fromEntries(doc.questions.map((q) => [q.id, q.decision?.id && !q.dropped ? { decision: q.decision.id, choice: q.decision.outcome ?? "change", text: q.decision.text, at: q.decision.at, released: answerStanding(doc, q) === "released" } : null])),
	...more,
});

/** The align tool in a chat with align on: each answer goes on the branch, as pi keeps it. */
function toolChat(o: { spec?: boolean; record?: (doc: AlignDocument) => CardAnswer } = {}) {
	const asked: { doc: AlignDocument; cards: readonly OtherCard[]; drops: readonly string[] }[] = [];
	let docs: AlignDocument[] = [], handed = 0, tool!: { parameters: TSchema; execute(...args: unknown[]): Promise<{ content: { text: string }[]; details: AlignDetails }> };
	let branch: unknown[] = [];
	registerAlignTool({ registerTool: (t: typeof tool) => void (tool = t), on: () => {} } as never, {
		docs: () => docs, changed: (doc) => void (docs = [...docs.filter((d) => d.id !== doc.id), doc]), remoteTarget: () => undefined,
		specOn: () => o.spec !== false, specProcedure: async () => (handed++ ? undefined : "PROCEDURE"),
		putCard: async (doc, cards, drops) => (asked.push({ doc: structuredClone(doc), cards, drops }), o.record ? o.record(doc) : onRecord(doc)),
	});
	return {
		async call(...ops: unknown[]): Promise<string> {
			assert.ok(Value.Check(tool.parameters, { ops }), `the schema takes ${JSON.stringify(ops)}`);
			const { content, details } = await tool.execute("c", { ops }, undefined, undefined, { cwd: "/", sessionManager: { getBranch: () => branch } });
			branch = [...branch, { type: "message", message: { role: "toolResult", toolName: ALIGN_TOOL, isError: false, content: content.map((c) => ({ type: "text", ...c })), details: JSON.parse(JSON.stringify(details)) } }];
			return content[0]!.text;
		},
		doc: () => docs.at(-1)!,
		saved: () => branch,
		asked,
		at: () => branch.length,
		rewind(to: number) { branch = branch.slice(0, to); docs = foldAlignments(branch).docs; },
	};
}
/** The records an answer hands over: each one's question and the answer's id. */
const recordsIn = (text: string) => text.split("\n").filter((l) => l.startsWith('{"spec":')).map((l) => JSON.parse(l) as { spec: string; decision: { id: string; statement: string; ask: string } });
const says = (text: string) => recordsIn(text).map((r) => r.decision.statement);
const ANSWER = SAY;

test("a card of differences hands over its answers' records when they are acted on, with words of its own, each answer once", async () => {
	const c = toolChat();
	await c.call(DIFF_CARD);
	const half = await c.call(ANSWER("q1", "Change it"));
	assert.doesNotMatch(half, /--from-align|Agree step|PROCEDURE/, "half answered, no go-ahead: neither text nor records");
	assert.deepEqual(says(half), []);
	const all = await c.call(ANSWER("q2", "Keep it"));
	assert.deepEqual(says(all), ["Change it", "Keep it"]);
	assert.deepEqual(recordsIn(all).map((r) => [r.spec, r.decision.id]), c.doc().questions.map((q) => [q.spec, q.decision!.id]), "each with its promise and the answer's own id");
	assert.match(all, /act on the answers now[\s\S]*Record each answer's decision below once, intact, on its promise at the moment that promise gets its settled words, not before: `node "\$core\/sova-spec-draft\.mjs" decision <draft> --id '<§id>' --from-align '<JSON>' --root <project root> --json --write`\./);
	assert.match(all, /Then, only for answers the user made: `node "\$core\/sova-spec-draft\.mjs" agree <draft> --id '<§id>' --by <who answered> --verification "al_1 answer"/);
	assert.match(all, /Once a record is on its promise, call `spec_review` with op `write_open` for that draft\. Do both before the branch is next marked done\./);
	assert.doesNotMatch(all, /before building|Agree step|as a promise in a spec draft/, "never the ordinary words: a change keeps its promise as it is");
	assert.equal(all.split("queued or checking").length, 2, "the landing is said once");
	assert.match(all, /PROCEDURE$/);
	// Nothing again on later calls, whatever they are.
	for (const op of [{ op: "status", to: "implementing" }, FIX("sent", "Ann"), { op: "edit_doc", summary: "s" }]) assert.deepEqual(says(await c.call(op)), [], JSON.stringify(op));
	// One that still differs comes back as a new question: only its answer's record.
	await c.call({ op: "add", questions: [DIFFQ("Again")] });
	assert.deepEqual(says(await c.call(ANSWER("q3", "Change it more"))), ["Change it more"]);
	// Asked again: only the new answer's.
	await c.call({ op: "reopen", q: "q2" });
	assert.deepEqual(says(await c.call(ANSWER("q2", "Change it too"))), ["Change it too"]);
	// Rewound to before an answer was recorded: what is answered then has a record of its own.
	const before = c.at();
	await c.call({ op: "reopen", q: "q1" });
	const at = c.at();
	assert.deepEqual(says(await c.call(ANSWER("q1", "One way"))), ["One way"]);
	c.rewind(at);
	assert.deepEqual(says(await c.call(ANSWER("q1", "Another way"))), ["Another way"]);
	assert.ok(at > before);
});

test("a fix step of an older card gets past the schema, so the chat reads where it is recorded now", async () => {
	const c = toolChat();
	await c.call(DIFF_CARD);
	await c.call(ANSWER("q1", "Change it"), ANSWER("q2", "Keep it"));
	for (const [step, where] of [["fixed", /as the result of that fix \(spec_review\)/], ["matches", /as a review \(spec_review\)/], ["differs", /for the second round, reopen this question/]] as const) await assert.rejects(c.call(FIX(step, "Ann")), where, step);
	await assert.rejects(c.call(FIX("later")), /step must be sent/);
});

test("a go-ahead with some open hands over the answered ones' records, the rest theirs once they are answered; a drop that finishes the card does too", async () => {
	const c = toolChat();
	await c.call({ ...DIFF_CARD, questions: [...DIFF_CARD.questions, DIFFQ("Third")] });
	await c.call(ANSWER("q1", "One"));
	const go = await c.call({ op: "status", to: "implementing" });
	assert.deepEqual(says(go), ["One"]);
	assert.match(go, /PROCEDURE$/);
	assert.deepEqual(says(await c.call(ANSWER("q2", "Two"))), [], "answered since, with no go-ahead for it");
	assert.deepEqual(says(await c.call({ op: "status", to: "implementing" })), ["Two"], "a second go-ahead");
	assert.deepEqual(says(await c.call({ op: "accept_all" }, { op: "status", to: "implementing" })), ["yes"], "Go With Recommendations");
	const d = toolChat();
	await d.call(DIFF_CARD);
	await d.call(ANSWER("q1", "One"));
	assert.deepEqual(says(await d.call({ op: "drop_question", q: "q2", reason: "r" })), ["One"]);
});

test("get gives a card's records back once its answers are acted on, and never counts as having given them", async () => {
	const c = toolChat();
	await c.call(DIFF_CARD);
	await c.call(ANSWER("q1", "One"));
	assert.deepEqual(says(await c.call({ op: "get" })), [], "half answered");
	await c.call({ op: "status", to: "implementing" });
	const got = await c.call({ op: "get" });
	assert.deepEqual(says(got), ["One"]);
	assert.match(got, /The decision records of al_1's answers, each for its promise once that has its settled words \(AGREED\.md section 4\):/);
	await c.call(ANSWER("q2", "Two"));
	assert.deepEqual(says(await c.call({ op: "get" })), ["One", "Two"]);
	const d = toolChat();
	await d.call(DIFF_CARD);
	await d.call(ANSWER("q1", "One"));
	assert.deepEqual(says(await d.call(ANSWER("q2", "Two"), { op: "get" })), ["One", "Two", "One", "Two"], "asked for in the same call");
	const plain = toolChat();
	await plain.call(CREATE);
	await plain.call({ op: "accept_all" }, { op: "status", to: "implementing" });
	assert.doesNotMatch(await plain.call({ op: "get" }), /decision records|"decision":/, "an ordinary alignment's get is as it was");
	const e = toolChat();
	await e.call({ ...DIFF_CARD, questions: [...DIFF_CARD.questions, DIFFQ("Third")] });
	await e.call(ANSWER("q1", "One"), { op: "status", to: "implementing" });
	await e.call(ANSWER("q2", "Two"));
	assert.deepEqual(says(await e.call({ op: "get" })), ["One"], "answered since, and not released");
	assert.deepEqual(says(await e.call({ op: "status", to: "implementing" })), ["Two"], "handed over with how to write it down, though get showed it");
});

test("a question a call writes on a card of differences names its recorded difference and says what each option comes to; nothing else takes either", () => {
	const Y = { label: "yes", tradeoff: "It stays." }, N = { label: "Change it", tradeoff: "It is changed." };
	const make = (q: Record<string, unknown>) => () => applyAlignCall([], { ops: [{ ...DIFF_CARD, questions: [{ ...DIFFQ("One"), ...q }] }] }, env);
	const { finding: _, ...unnamed } = DIFFQ("One");
	throwsAlign(() => applyAlignCall([], { ops: [{ ...DIFF_CARD, questions: [unnamed] }] }, env), /q1 "One" says no recorded difference: every question gives in finding/);
	throwsAlign(make({ finding: "the first one" }), /finding must be a recorded difference's id/);
	for (const options of [[Y, N], [{ ...Y, outcome: "accept" }, N], [{ ...Y, outcome: "accept" }, { ...N, outcome: "accept" }], [{ ...Y, outcome: "change" }, { ...N, outcome: "change" }], undefined])
		throwsAlign(make({ options }), /q1 "One" needs options that each say their outcome, at least one "accept" .* and one "change"/, JSON.stringify(options));
	throwsAlign(make({ options: [{ ...Y, outcome: "keep" }, N] }), /outcome must be "accept" or "change"/);
	throwsAlign(() => applyAlignCall([], { ops: [{ ...DIFF_CARD, questions: [DIFFQ("One"), DIFFQ("One")] }] }, env), /q1 and q2 ask about the same difference: one question each\. For a second round, reopen its question/);
	// A dropped question leaves its difference free to be asked about again.
	const card = run([{ ops: [DIFF_CARD] }]).docs;
	run([{ ops: [{ op: "drop_question", q: "q1", reason: "r" }, { op: "add", questions: [DIFFQ("Sort order")] }] }], card);
	throwsAlign(() => applyAlignCall(card, { ops: [{ op: "edit_question", q: "q1", options: [Y, N] }] }, env), /q1 .* needs options that each say their outcome/);
	throwsAlign(() => applyAlignCall(card, { ops: [{ op: "edit_question", q: "q1", finding: DIFFQ("Empty page").finding }] }, env), /ask about the same difference/);
	// An ordinary alignment takes neither.
	for (const q of [{ ...Q("Plain"), finding: "find_abcd" }, { ...Q("Plain"), options: DIFFQ("One").options }]) throwsAlign(() => applyAlignCall([], { ops: [{ ...CREATE, questions: [q] }] }, env), /only for a card of differences/);
	const plain = run([{ ops: [CREATE] }]).docs;
	throwsAlign(() => applyAlignCall(plain, { ops: [{ op: "decide", q: "q1", decision: "yes", outcome: "accept" }] }, env), /outcome is only for a card of differences/);
});

test("an answer on a card of differences says what it comes to: required, never against its own option, and the recommendation's own when that is taken", () => {
	const card = run([{ ops: [DIFF_CARD] }]).docs;
	const decide = (more: Record<string, unknown>) => () => applyAlignCall(card, { ops: [{ op: "decide", q: "q1", basis: "stated", decision: "yes", ...more }] }, env);
	throwsAlign(decide({}), /outcome is required on a card of differences/);
	throwsAlign(decide({ outcome: "later" }), /outcome is required on a card of differences/);
	throwsAlign(decide({ outcome: "change" }), /q1's option "yes" has outcome accept, not change/);
	throwsAlign(decide({ decision: "b", outcome: "accept" }), /q1's option "Change it" has outcome change, not accept/);
	const outcome = (ops: unknown[]) => { const d = run([{ ops }], card).docs[0]!.questions[0]!.decision!; return "outcome" in d ? d.outcome : undefined; };
	assert.equal(outcome([{ op: "decide", q: "q1", basis: "stated", decision: "Only for new lists", outcome: "change" }]), "change", "in the user's own words");
	assert.equal(outcome([{ op: "accept", qs: ["q1"] }]), "accept");
	assert.equal(outcome([{ op: "edit_question", q: "q1", recommendation: { choice: "Change it", why: "w" } }, { op: "accept_all" }]), "change");
	// A card from before: its questions name no difference and its options say nothing. It takes every answer still.
	const older = structuredClone(card) as AlignDocument[];
	for (const q of older[0]!.questions) { delete q.finding; for (const o of q.options!) delete o.outcome; }
	const read = [normalizeAlignDocument(JSON.parse(JSON.stringify(older[0])))!];
	assert.equal(run([{ ops: [{ op: "accept", qs: ["q1"] }, { op: "decide", q: "q2", decision: "Change it", basis: "stated", outcome: "change" }] }], read).docs[0]!.questions.filter((q) => q.decision).length, 2);
	throwsAlign(() => applyAlignCall(read, { ops: [{ op: "add", questions: [{ ...DIFFQ("New"), finding: undefined }] }] }, env), /q3 "New" says no recorded difference/, "but a new question is held to it");
});

test("a card of differences goes into its work's record before it is saved: what the record answers is on the card, and a refusal changes nothing", async () => {
	const ONE = DIFFQ("Sort order").finding, sent: CardStanding["sent"] = {};
	let answer: ((doc: AlignDocument) => CardAnswer) | undefined;
	const c = toolChat({ record: (doc) => answer?.(doc) ?? { ...onRecord(doc, { sent, findings: { [ONE]: { line: "A3", agreed: "Newest first" } } }), work: "wk_7" } as CardAnswer });
	await c.call(DIFF_CARD);
	assert.deepEqual(c.asked.map((a) => [a.doc.questions.length, a.cards]), [[2, []]], "asked about the card as it will be");
	assert.equal(c.doc().differences!.work, "wk_7");
	assert.deepEqual(c.doc().questions.map((q) => q.agreed), [{ line: "A3", text: "Newest first" }, undefined]);
	await c.call(ANSWER("q1", "Change it"), GO_AHEAD);
	sent.q1 = { to: "s-ann", name: "Ann", at: NOW };
	await c.call(FIX("sent", "ag_03"));
	assert.deepEqual([c.asked.at(-1)!.doc.questions[0]!.fix!.worker, c.asked.at(-1)!.doc.questions[0]!.fix!.to], ["ag_03", undefined], "as the chat wrote it");
	assert.deepEqual([c.doc().questions[0]!.fix!.worker, c.doc().questions[0]!.fix!.to], ["Ann", "s-ann"], "as the record names them");
	// What the worker who changes it reads, and the coordinator.
	for (const card of [workerCardText([c.doc()])!, coordinatorCardText([c.doc()])!]) {
		assert.match(card, /What was agreed \(A3\): Newest first/);
		assert.match(card, new RegExp(`Once it is fixed, record your result with \`fixes: "${ONE}"\` \\(spec_review result, id "§shop\\.orders/list"\\)`));
	}
	const before = JSON.stringify(c.doc());
	answer = () => ({ refused: "Another chat has this work's card of differences (al_1). Nothing was saved." });
	await assert.rejects(c.call({ op: "edit_doc", summary: "Other." }), /^Error: Another chat has this work's card of differences \(al_1\)\. Nothing was changed\./);
	assert.equal(JSON.stringify(c.doc()), before);
	answer = (doc) => onRecord(doc, { mistaken: { q2: "The page was empty before too." } });
	assert.match(await c.call({ op: "edit_doc", summary: "Other." }), /Found by mistake, so there is nothing left to ask\. Drop each with drop_question and its reason, and name it in your reply: q2 \(The page was empty before too\)\./);
	// The chat's other cards of differences go with it; an ordinary alignment and a dropped card don't, and an ordinary one is never recorded.
	answer = undefined;
	await c.call({ op: "drop_alignment", reason: "r" });
	const asked = c.asked.length;
	await c.call(CREATE);
	assert.equal(c.asked.length, asked);
	await c.call({ ...DIFF_CARD, differences: "boats" });
	assert.deepEqual(c.asked.at(-1)!.cards, []);
	await c.call({ ...DIFF_CARD, differences: "carts" });
	assert.deepEqual(c.asked.at(-1)!.cards.map((x) => x.card), ["al_3"]);
});

test("a record that can't be reached: what only it can judge is refused, everything else is saved and says so", async () => {
	let down = false;
	const c = toolChat({ record: (doc) => (down ? { unrecorded: "the work's record is damaged (line 3)." } : onRecord(doc)) });
	await c.call({ ...DIFF_CARD, questions: [...DIFF_CARD.questions, DIFFQ("Third")] });
	await c.call(ANSWER("q1", "Change it"), GO_AHEAD);
	down = true;
	const refused = (what: string) => new RegExp(`${what} can't be checked, because the record of this work can't be reached \\(the work's record is damaged \\(line 3\\)\\)\\. Try again; if it stays so, tell the user\\. Nothing was changed`);
	await assert.rejects(c.call({ op: "add", questions: [DIFFQ("Late")] }), refused("which difference a question asks about"));
	await assert.rejects(c.call({ op: "edit_question", q: "q3", finding: "find_other" }), refused("which difference a question asks about"));
	await assert.rejects(c.call(FIX("sent", "ag_03")), refused("who a change was given to"));
	for (const op of [ANSWER("q2", "Keep it"), { op: "reopen", q: "q2" }, { op: "edit_doc", summary: "s" }, FIX("sent"), { op: "drop_question", q: "q3", reason: "r" }]) assert.match(await c.call(op), /Saved on this card, but not in the record of its work \(the work's record is damaged \(line 3\)\), so the Spec tab doesn't have it yet, and no worker is handed an answer as released\. The next call on this card makes up for it\./, JSON.stringify(op));
	// Released while it couldn't be recorded: how to write the decision down comes with the call that makes up for it, once.
	const later = toolChat({ record: (doc) => (down ? { unrecorded: "away" } : onRecord(doc)) });
	down = false;
	await later.call(DIFF_CARD);
	down = true;
	assert.deepEqual(says(await later.call(ANSWER("q1", "Change it"), GO_AHEAD)), []);
	down = false;
	assert.deepEqual(says(await later.call({ op: "edit_doc", summary: "s" })), ["Change it"]);
	assert.deepEqual(says(await later.call({ op: "edit_doc", summary: "t" })), []);
	const d = toolChat({ record: () => ({ unrecorded: "no Sova server hosts this chat" }) });
	await assert.rejects(d.call(DIFF_CARD), /a new card of differences can't be checked/);
});

test("a question that ever had an answer keeps the difference it asked about: another one gets a question of its own", () => {
	const other = { op: "edit_question", q: "q1", finding: "find_another-1" }, same = { ...other, finding: DIFFQ("Sort order").finding };
	run([{ ops: [other] }], run([{ ops: [DIFF_CARD] }]).docs);
	for (const [what, docs] of [["answered", answeredCard()], ["reopened", run([{ ops: [{ op: "reopen", q: "q1" }] }], answeredCard()).docs]] as const) {
		throwsAlign(() => applyAlignCall(docs, { ops: [other] }, env), /q1 has had an answer, which belongs to the difference it asked about \(find_sort-order-1\): drop it and ask about find_another-1 in a new question/, what);
		run([{ ops: [same] }], docs);
		run([{ ops: [{ op: "drop_question", q: "q1", reason: "asked about the wrong one" }, { op: "add", questions: [{ ...DIFFQ("Sort order"), finding: "find_another-1" }] }] }], docs);
	}
	throwsAlign(() => applyAlignCall(answeredCard(), { ops: [{ op: "reopen", q: "q1" }, other] }, env), /has had an answer/, "nor by opening it in the same call");
});

test("a question pointed at another difference says which one it left, in that call alone", async () => {
	const c = toolChat();
	await c.call(DIFF_CARD);
	await c.call({ op: "edit_question", q: "q1", finding: "find_another-1" });
	await c.call({ op: "edit_doc", summary: "s" });
	assert.deepEqual(c.asked.slice(-2).map((a) => a.drops), [[DIFFQ("Sort order").finding], []]);
});

test("what was released is never saved on the card: only the record of its work has it", async () => {
	const c = toolChat();
	await c.call(DIFF_CARD);
	await c.call(ANSWER("q1", "Change it"), GO_AHEAD);
	assert.doesNotMatch(JSON.stringify(c.saved()), /"released"/);
	assert.equal(answerStanding(c.doc(), c.doc().questions[0]!), "released", "the chat's own go-ahead is what it tells the record");
});

test("who is handed a card, and get, are told what the record has: a later answer than the card's, one that no longer stands, and no answer as decided where it can't be asked", async () => {
	const three = { ...DIFF_CARD, questions: [...DIFF_CARD.questions, DIFFQ("Third")] };
	let record: (doc: AlignDocument) => CardAnswer = onRecord;
	const c = toolChat({ record: (doc) => record(doc) });
	await c.call(three);
	await c.call(ANSWER("q1", "Change it"), ANSWER("q2", "Keep it"), GO_AHEAD);
	const later = { decision: "dec_later", choice: "accept" as const, text: "Leave the order", at: NOW };
	const on = (q1: CardStanding["answers"][string]) => (doc: AlignDocument) => { const all = onRecord(doc) as CardOn; return { ...all, answers: { ...all.answers, q1 } }; };
	const handed = (answer: CardAnswer) => { const doc = withRecord(c.doc(), "answers" in answer ? answer : undefined); return [workerCardText([doc])!, coordinatorCardText([doc])!]; };

	record = on({ ...later, released: false });
	for (const card of handed(record(c.doc()))) {
		assert.match(standsUnder(card, "q1"), /Answered, waiting for the user's go-ahead/);
		assert.match(standsUnder(card, "q2"), /Decided/, "one question's older answer holds up no other");
		assert.doesNotMatch(card, /q1[^\n]*Change it|Leave the order/, "neither answer");
	}
	let got = await c.call({ op: "get" });
	assert.match(got, /Decided: Leave the order \(unknown\) \(waits for the user's go-ahead: not to be acted on yet\)/);
	assert.match(got, /q1: the record of this work has the user's answer "Leave the order", not released yet, which this card doesn't, because the chat went back to before it\. That answer counts/);
	assert.deepEqual(says(got), ["Keep it"]);

	record = on({ ...later, released: true });
	for (const card of handed(record(c.doc()))) assert.match(card, /q1 Sort order[.:] (Decided: )?Leave the order/);
	got = await c.call({ op: "get" });
	assert.deepEqual(says(got), ["Leave the order", "Keep it"]);

	record = on(null);
	for (const card of handed(record(c.doc()))) assert.match(standsUnder(card, "q1"), /Open \(not decided, never work to do\)/);
	assert.match(await c.call({ op: "get" }), /q1: its answer on this card doesn't stand any more on the record of this work\.\nTell the user/);

	for (const answer of [{ unrecorded: "the work's record is damaged (line 3)." }, { refused: "Another chat has this work's card of differences (al_1)." }]) {
		record = () => answer;
		for (const card of handed(answer)) {
			for (const q of ["q1", "q2"]) assert.match(standsUnder(card, q), /isn't known which of these answers the user released.*none counts as decided/);
			assert.doesNotMatch(card, /Decided with the user|### Decided/);
		}
		got = await c.call({ op: "get" });
		assert.match(got, /can't be told \(.*(damaged|Another chat).*\), so it isn't known which of its answers the user released\./);
		assert.deepEqual(says(got), []);
	}
});

test("a call on a card the chat went back with says what the record has; its own go-ahead hands that question's answer to nobody", async () => {
	const c = toolChat({ record: (doc) => { const all = onRecord(doc) as CardOn, mine = doc.questions[0]!; return { ...all, answers: { ...all.answers, q1: mine.decision?.text === "Once more" ? all.answers.q1! : { decision: "dec_later", choice: "accept", text: "Leave it", at: NOW, released: true } } }; } });
	assert.deepEqual(says(await c.call(DIFF_CARD)), ["Leave it"], "the one the record has is to be written down, once");
	const said = await c.call(ANSWER("q2", "Keep it"), GO_AHEAD);
	assert.match(said, /q1: the record of this work has the user's answer "Leave it", which this card doesn't/);
	assert.deepEqual(says(said), ["Keep it"]);
	assert.doesNotMatch(await c.call(ANSWER("q1", "Once more")), /the record of this work has the user's answer/, "answered again here, that answer counts");
});

test("with spec off a card of differences says what comes next and hands nothing over", async () => {
	const c = toolChat({ spec: false });
	await c.call(DIFF_CARD);
	const all = await c.call({ op: "accept_all" }, { op: "status", to: "implementing" });
	assert.match(all, /act on the answers now/);
	assert.doesNotMatch(`${all}${await c.call({ op: "get" })}`, /--from-align|PROCEDURE|"spec":/);
});

test("a document without the mark is what it was, and one with a broken mark isn't read", () => {
	const plain = run([{ ops: [CREATE] }]).docs[0]!;
	assert.ok(!("differences" in plain));
	assert.ok(!("differences" in normalizeAlignDocument(JSON.parse(JSON.stringify(plain)))!));
	for (const differences of [null, "saved-views", {}, { draft: "../x" }, { draft: 1 }]) assert.equal(normalizeAlignDocument({ ...plain, differences }), undefined, JSON.stringify(differences));
});

test("readAlignFile: regular files up to the cap, relative to the cwd or absolute; never a pipe, a device or a remote session's path", () => {
	const dir = mkdtempSync(join(tmpdir(), "align-file-"));
	try {
		writeFileSync(join(dir, "plan.json"), "{}");
		assert.equal(readAlignFile(dir, "plan.json"), "{}", "relative to the cwd");
		assert.equal(readAlignFile("/nowhere", join(dir, "plan.json")), "{}", "an absolute path as is");
		writeFileSync(join(dir, "big.json"), "x".repeat(ALIGN_FILE_MAX_BYTES + 1));
		assert.throws(() => readAlignFile(dir, "big.json"), /is too large for an alignment \(the limit is 256 KB\)/);
		writeFileSync(join(dir, "edge.json"), "x".repeat(ALIGN_FILE_MAX_BYTES));
		assert.equal(readAlignFile(dir, "edge.json").length, ALIGN_FILE_MAX_BYTES, "exactly the cap is fine");
		assert.throws(() => readAlignFile(dir, "/dev/zero"), /not a regular file/, "a device never grows memory");
		assert.throws(() => readAlignFile(dir, "."), /not a regular file|EISDIR/);
		// A FIFO with no writer: opened non-blocking and refused at once, never hanging the process.
		if (spawnSync("mkfifo", [join(dir, "pipe")]).status === 0) assert.throws(() => readAlignFile(dir, "pipe"), /not a regular file/);
		assert.throws(() => readAlignFile(dir, "missing.json"), /ENOENT/);
		// A remote session's tools run on its target: the local disk is the wrong machine.
		assert.throws(() => readAlignFile(dir, "plan.json", "box"), /target "box", and import reads this machine's disk; use create instead/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("ids are never reused: add after remove continues the count; a question is dropped, never removed", () => {
	const { docs, last } = run([
		{ ops: [CREATE] },
		{ ops: [{ op: "remove", ids: ["f2", "x1"] }] },
		{ ops: [{ op: "add", findings: ["Third"], rejected: [{ option: "Zip always", why: "slower" }], questions: [Q("Name")] }] },
	]);
	const doc = docs[0]!;
	assert.deepEqual(doc.findings.map((f) => f.id), ["f1", "f3"]);
	assert.deepEqual(doc.rejected.map((x) => x.id), ["x2"]);
	assert.deepEqual(doc.questions.map((q) => q.id), ["q1", "q2", "q3", "q4"]);
	assert.equal(doc.rev, 3);
	assert.deepEqual(last.details.changes, [{ kind: "added", ids: ["f3", "x2", "q4"] }]);
	assert.equal(last.details.line, "+f3 +x2 +q4");
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "remove", ids: ["q1"] }] }, env), /q1 can't be removed .*a question takes drop_question/);
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "remove", ids: ["f2"] }] }, env), /al_1 has no f2/);
});

test("edit, edit_question, edit_rejected, edit_doc: each target takes its own fields", () => {
	const { docs, last } = run([
		{ ops: [CREATE] },
		{
			ops: [
				{ op: "edit_question", q: "q2", ask: "Which format?", context: "Readers vary.", recommendation: { choice: "markdown", why: "humans read it" } },
				{ op: "edit_question", q: "q1", context: "" },
				{ op: "edit", id: "a1", text: "Add GET /api/export." },
				{ op: "edit_rejected", id: "x1", why: "4 MB in the browser" },
				{ op: "edit_doc", title: "Export a session" },
			],
		},
	]);
	const doc = docs[0]!;
	assert.equal(doc.questions[1]!.recommendation.choice, "markdown");
	assert.equal(doc.questions[1]!.context, "Readers vary.");
	assert.equal(doc.questions[0]!.context, undefined, '"" clears the context');
	assert.equal(doc.approach[0]!.text, "Add GET /api/export.");
	assert.equal(doc.rejected[0]!.why, "4 MB in the browser");
	assert.equal(doc.title, "Export a session");
	assert.equal(last.details.line, "q2 edited · q1 edited · a1 edited · x1 edited · title edited");
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "edit", id: "f1", topic: "x" }] }, env), /ops\[0\] \(edit\): unknown field "topic" \(allowed: op, id, text\)/);
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "edit_question", q: "q9", ask: "x" }] }, env), /al_1 has no question q9/);
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "edit_question", q: "q1" }] }, env), /give at least one of topic, ask, context, options, recommendation/);
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "edit", id: "a9", text: "x" }] }, env), /al_1 has no a9/);
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "edit_doc", ask: "x" }] }, env), /ops\[0\] \(edit_doc\): unknown field "ask"/);
});

test("the call alone supplies basis and person, even for the exact recommendation; another chat's same answer gets its own id", () => {
	const decide = { op: "decide", q: "q2", decision: "plain JSONL" };
	const ids = new Set<string>();
	for (const fields of [{}, { basis: "stated" }, { basis: "unknown", by: "user" }, { basis: "automatic", rule: "Use the source format" }]) {
		for (let chat = 0; chat < 2; chat++) {
			const { last } = run([{ ops: [CREATE, { ...decide, ...fields }, { op: "accept_all" }] }]);
			const doc = normalizeAlignDetails(last.details)!.doc!;
			const d = doc.questions[1]!.decision!;
			assert.deepEqual(d, { id: d.id, text: decide.decision, ask: "Format?", recommendation: "plain JSONL", rationale: "because Format", basis: "unknown", ...fields, recordedBy: "agent", at: NOW });
			for (const q of doc.questions) {
				const id = q.decision!.id!;
				assert.ok(id && !ids.has(id), `missing or reused id ${id}`);
				ids.add(id);
			}
		}
	}
	for (const [op, error] of [
		[{ ...decide, basis: "automatic" }, /rule/], [{ ...decide, basis: "guessed" }, /basis/],
		[{ ...decide, by: " " }, /by/], [{ ...decide, rule: "default" }, /only for an automatic/],
		[{ ...decide, supersedes: "other" }, /unknown field "supersedes"/],
		[{ ...decide, basis: "delegated", by: "Sam" }, /delegated/],
		[{ ...decide, reasonBy: "Sam" }, /reasonBy/],
		[{ ...decide, recommendedBy: "me" }, /unknown field "recommendedBy"/],
		[{ op: "accept", qs: ["q2"], basis: "automatic" }, /unknown field "basis"/],
		[{ op: "accept_all", rule: "x" }, /unknown field "rule"/],
		[decide, /already decided/],
	] as const) throwsAlign(() => run([{ ops: [CREATE, decide, op] }]), error);
});

test("edit, drop and reopen keep the original decision frozen; replacements and their exports follow the same chain across calls", () => {
	const ops = [
		{ ...CREATE, questions: [{ ...CREATE.questions[0], spec: "original target" }] },
		{ op: "decide", q: "q1", decision: "Full", basis: "stated", by: "Sam", reason: "Keep all data" },
		{ op: "edit_question", q: "q1", spec: "another target", ask: "Which?", options: [{ label: "Weekly", tradeoff: "Less often" }], recommendation: { choice: "Weekly", why: "Not a decision reason" } },
		{ op: "drop_question", q: "q1", reason: "Later" }, { op: "reopen", q: "q1" }, { op: "accept_all" },
		{ op: "edit_question", q: "q1", spec: "" }, { op: "status", to: "implementing" },
	];
	for (const calls of [[{ ops }], ops.map((op) => ({ ops: [op] }))]) {
		const { last } = run(calls);
		assert.equal(last.goAhead, true);
		const doc = normalizeAlignDetails(JSON.parse(JSON.stringify(last.details)))!.doc!;
		const q = doc.questions[0]!;
		assert.equal(q.spec, undefined);
		const a = q.decisionHistory![0]!;
		assert.ok(a.id);
		assert.deepEqual(a, { id: a.id, text: "Full", ask: "Tool output?", chosenOption: "Full", target: "original target", recommendation: "Collapsed", rationale: "because Tool output", basis: "stated", by: "Sam", recordedBy: "agent", reason: "Keep all data", at: NOW });
		assert.deepEqual(q.decision, { id: q.decision!.id, supersedes: a.id, text: "Weekly", ask: "Which?", chosenOption: "Weekly", target: "another target", recommendation: "Weekly", rationale: "Not a decision reason", basis: "accepted-recommendation", recordedBy: "agent", at: NOW });
		const { docs } = run([{ ops: [{ op: "reopen", q: "q1" }, { op: "decide", q: "q1", decision: "Daily" }] }], [doc]);
		const changed = docs[0]!.questions[0]!;
		assert.deepEqual(changed.decisionHistory, [a, q.decision]);
		const c = changed.decision!;
		assert.ok(c.id && q.decision?.id);
		assert.equal(c.supersedes, q.decision.id);
		assert.equal(c.target, undefined);
		const [step, ...rows] = alignSpecAgreeText(docs[0]!).split("\n");
		assert.match(step!, /With no spec, decisions stay in the alignment and session; write nothing to a spec/);
		assert.match(step!, /decisions list.*--from-align.*unlinked.*absent or ambiguous/);
		assert.deepEqual(rows.map((r) => JSON.parse(r).spec), ["original target", "another target", undefined]);
	}
});

test("the proposer, recorder, chooser and source of a reason survive reload separately; private details stay out", () => {
	const call = (docs: AlignDocument[], callerModel: string, ...ops: unknown[]) =>
		normalizeAlignDetails(JSON.parse(JSON.stringify(applyAlignCall(docs, { ops }, { ...env, callerModel }).details)))!.doc!;
	const initial = call([], "planner", CREATE, { op: "add", questions: [Q("Rate")] });
	const open = call([initial], "editor",
		{ op: "edit_question", q: "q1", ask: "How\nmuch?", recommendation: { choice: "Full", why: "Don't\nlose data" } },
		{ op: "edit_question", q: "q2", topic: "File" },
		{ op: "edit_question", q: "q3", recommendation: { choice: "Zip", why: "session:private" } });
	const doc = call([open], "builder",
		{ op: "accept", qs: ["q1"], by: "Lee", reason: "Keep\narchives", reasonBy: "Kai" },
		{ op: "decide", q: "q2", decision: "CSV", basis: "delegated", reason: "Smaller", reasonBy: "builder" },
		{ op: "accept_all", reason: "Look in /home/p/example", reasonBy: "Pat" });
	const rows = alignSpecAgreeText(doc).split("\n").slice(1);
	assert.doesNotMatch(rows.join(""), /'|session:|\/home\/|Pat/);
	const [first, second, third, fourth] = rows.map((r) => JSON.parse(r).decision);
	assert.deepEqual(first, { id: doc.questions[0]!.decision!.id, statement: "Full", ask: "How much?", chosenOption: "Full", recommendation: "Full", rationale: "Don't lose data", recommendedBy: "editor", basis: "accepted-recommendation", by: "Lee", reason: "Keep archives", reasonBy: "Kai", recordedBy: "agent", recordedByModel: "builder", at: NOW });
	assert.deepEqual(second, { id: doc.questions[1]!.decision!.id, statement: "CSV", ask: "Format?", recommendation: "plain JSONL", rationale: "because Format", recommendedBy: "planner", basis: "delegated", decidedByModel: "builder", reason: "Smaller", reasonBy: "builder", recordedBy: "agent", recordedByModel: "builder", at: NOW });
	assert.equal(third.rationale, undefined);
	assert.equal(third.reason, undefined);
	assert.equal(fourth.recommendedBy, "planner");
	const unsafe = call([], "planner", { ...CREATE, questions: [Q("Destination", "session:private")] }, { op: "accept_all" });
	assert.doesNotMatch(alignSpecAgreeText(unsafe), /session:private/);
	assert.match(alignSpecAgreeText(unsafe), /unlinked; do not export/);
	const { op: _, ...source } = CREATE;
	files["/plan.json"] = JSON.stringify(source);
	const imported = call([], "importer", { op: "import", path: "/plan.json" });
	const legacy = call([imported], "session:private", { op: "accept_all" });
	assert.doesNotMatch(alignSpecAgreeText(legacy), /recommendedBy|recordedByModel|decidedByModel/);
});

test("backticks and parentheses around a private home path never let it reach the decision export", () => {
	for (const path of ["/home/fixture/private-export", "/Users/fixture/private-export", "~/private-export", "C:\\Users\\fixture\\private-export"]) {
		for (const wrapped of [`\`${path}\``, `(${path})`]) {
			const { last } = run([{ ops: [
				{ ...CREATE, questions: [{ ...Q("Export"), recommendation: { choice: "CSV", why: `See ${wrapped}` } }] },
				{ op: "accept_all", reason: `Needed for ${wrapped}` },
			] }]);
			const exported = alignSpecAgreeText(last.details.doc!);
			assert.doesNotMatch(exported, /private-export/);
			assert.match(exported, /"statement":"CSV"/);
		}
	}
});

test("a privacy omission names the field, never its value, without losing the decision", () => {
	for (const [choice, why, fields, omitted] of [
		["CSV", "Standard", { reason: "session:private", reasonBy: "Source", by: "ag_9" }, ["reason", "reasonBy", "by"]],
		["CSV", "session:private", { reason: "Portable", reasonBy: "ag_9" }, ["rationale", "reasonBy"]],
		["session:private", "Standard", {}, ["recommendation", "rationale"]],
	] as const) {
		const { last } = run([{ ops: [
			{ ...CREATE, questions: [{ ...Q("Export"), recommendation: { choice, why } }] },
			{ op: "decide", q: "q1", decision: "JSON", ...fields },
		] }]);
		assert.doesNotMatch(last.text, /session:private|ag_9/);
		const answer = last.details.doc!.questions[0]!.decision!;
		assert.equal(answer.text, "JSON");
		for (const key of omitted) {
			assert.equal(key in answer, false);
			assert.match(last.text, new RegExp(`\\b${key}\\b`));
		}
	}
});

test("retrying the go-ahead's actual JSON against a draft records each answer just once, oldest first", (t) => {
	const root = mkdtempSync(join(tmpdir(), "align-draft-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const spec = join(root, ".sova/spec");
	const target = "§files/export";
	const claim = "claims/files/export";
	mkdirSync(join(spec, "claims/files"), { recursive: true });
	writeFileSync(join(spec, "manifest.json"), JSON.stringify({ formatVersion: 2, claims: "records live beside each claim file, in claims/**/*.json" }));
	writeFileSync(join(spec, `${claim}.md`), `# ${target} — Export\n\nChoose the export format.\n`);
	writeFileSync(join(spec, `${claim}.json`), JSON.stringify({ [target]: { kind: "surface", authority: "accepted", requires: [] } }));
	const draft = (...args: string[]) => {
		const result = spawnSync(process.execPath, [join(import.meta.dirname, "../spec/core/sova-spec-draft.mjs"), ...args, "--root", root, "--json", "--write"], { cwd: root, encoding: "utf8" });
		assert.equal(result.status, 0, result.stdout + result.stderr);
	};
	draft("new", "export");
	const { docs } = run([{ ops: [
		{ ...CREATE, questions: [{ ...CREATE.questions[0], spec: target, recommendation: { choice: "Full", why: "Not a decision reason" } }] },
		{ op: "decide", q: "q1", decision: "Collapsed", basis: "stated", by: "Sam", reason: "Save space" },
		{ op: "reopen", q: "q1" }, { op: "accept_all" }, { op: "status", to: "implementing" },
	] }]);
	const doc = docs[0]!;
	const q = doc.questions[0]!;
	const stored = () => readFileSync(join(spec, "drafts/export/spec", `${claim}.json`), "utf8");
	let once: string | undefined;
	for (let i = 0; i < 2; i++) {
		const rows = alignSpecAgreeText(doc).split("\n").slice(1);
		assert.equal(rows.length, 2);
		for (const row of rows) draft("decision", "export", "--id", target, "--from-align", row);
		once ??= stored();
		assert.equal(stored(), once);
	}
	const first = q.decisionHistory![0]!.id;
	assert.deepEqual(JSON.parse(stored())[target].decisions, [
		{ id: first, statement: "Collapsed", ask: "Tool output?", chosenOption: "Collapsed", recommendation: "Full", rationale: "Not a decision reason", by: "Sam", reason: "Save space", basis: "stated", recordedBy: "agent", at: NOW },
		{ id: q.decision!.id, statement: "Full", ask: "Tool output?", chosenOption: "Full", recommendation: "Full", rationale: "Not a decision reason", supersedes: first, basis: "accepted-recommendation", recordedBy: "agent", at: NOW },
	]);
});

test("answers: decide records the answer, accept takes the recommendation, reopen and drop; status follows the data", () => {
	const { docs } = run([{ ops: [CREATE] }, { ops: [{ op: "decide", q: "q1", decision: "collapsed, like the web" }, { op: "accept", qs: ["q2"] }] }]);
	const doc = docs[0]!;
	assert.equal(doc.questions[0]!.decision!.text, "collapsed, like the web");
	assert.equal(doc.questions[1]!.decision!.text, "plain JSONL");
	assert.equal(openText(doc), "1 of 3 open");
	assert.equal(alignStatus(doc), "aligning");
	// accept never replaces what the user said, and one id named twice is refused, not doubled.
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "accept", qs: ["q1"] }] }, env), /q1 is already decided \("collapsed, like the web"\); reopen it first/);
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "accept", qs: ["q3", "q3"] }] }, env), /q3 is named twice/);
	assert.deepEqual(run([{ ops: [{ op: "accept_all" }] }], docs).docs[0]!.questions[0]!.decision, doc.questions[0]!.decision, "accept_all leaves decided questions alone");

	const dropped = run([{ ops: [{ op: "drop_question", q: "q3", reason: "out of scope" }] }], docs).docs[0]!;
	assert.equal(alignStatus(dropped), "confirmed", "every live question decided: confirmed, with no explicit op");
	assert.equal(openText(dropped), "all 2 decided");
	throwsAlign(() => applyAlignCall([dropped], { ops: [{ op: "decide", q: "q3", decision: "x" }] }, env), /q3 is dropped; reopen it first/);

	const reopened = run([{ ops: [{ op: "reopen", q: "q1" }] }], [dropped]).docs[0]!;
	assert.equal(reopened.questions[0]!.decision, undefined);
	assert.equal(alignStatus(reopened), "aligning");
	throwsAlign(() => applyAlignCall([reopened], { ops: [{ op: "reopen", q: "q1" }] }, env), /q1 is already open/);
});

test("lifecycle: implementing and done need no open questions; accept_all + status in one call is the 'your recs' path", () => {
	const { docs } = run([{ ops: [CREATE] }]);
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "status", to: "implementing" }] }, env), /still has 3 open questions \(q1, q2, q3\)/);
	const { docs: going, last } = run([{ ops: [{ op: "accept_all" }, { op: "status", to: "implementing" }] }], docs);
	assert.equal(alignStatus(going[0]!), "implementing");
	assert.equal(last.details.line, "q1, q2, q3 accepted · → implementing");
	throwsAlign(() => applyAlignCall(going, { ops: [{ op: "accept_all" }] }, env), /no open questions to accept/);
	const done = run([{ ops: [{ op: "status", to: "done" }] }], going).docs[0]!;
	assert.equal(alignStatus(done), "done");
	// A finished document takes nothing but a move back to open.
	throwsAlign(() => applyAlignCall([done], { doc: "al_1", ops: [{ op: "add", findings: ["late"] }] }, env), /al_1 is done; move it back/);
	const back = run([{ doc: "al_1", ops: [{ op: "status", to: "open" }, { op: "add", findings: ["late"] }] }], [done]).docs[0]!;
	assert.equal(alignStatus(back), "confirmed");
	const gone = run([{ ops: [{ op: "drop_alignment", reason: "user changed course" }] }], [back]).docs[0]!;
	assert.equal(alignStatus(gone), "dropped");
	assert.equal(gone.droppedWhy, "user changed course");
});

test("atomic: one bad op fails the whole call and the documents passed in are untouched", () => {
	const { docs } = run([{ ops: [CREATE] }]);
	const before = structuredClone(docs);
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "decide", q: "q1", decision: "yes" }, { op: "add", findings: ["x"] }, { op: "decide", q: "q7", decision: "no" }] }, env), /no question q7/);
	assert.deepEqual(docs, before);
});

test("targets: one open doc is the default; with several, doc is required; an unknown doc is named", () => {
	const { docs } = run([{ ops: [CREATE] }, { ops: [{ ...CREATE, title: "Second concern" }] }]);
	assert.deepEqual(docs.map((d) => d.id), ["al_1", "al_2"]);
	assert.equal(nextDocId(docs), "al_3");
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "accept_all" }] }, env), /doc is required while several are open \(al_1 "Session export", al_2 "Second concern"\)/);
	throwsAlign(() => applyAlignCall(docs, { doc: "al_9", ops: [{ op: "get" }] }, env), /No alignment al_9 on this branch/);
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "add", findings: ["x"] }] }, env), /No open alignment to change: create one first/);
	const { last } = run([{ doc: "al_1", ops: [{ op: "decide", q: "q1", decision: "full" }] }], docs);
	assert.equal(last.details.doc!.id, "al_1");
	assert.equal(last.details.doc!.rev, 2);
	assert.match(last.text, /^Other open alignments: al_2 "Second concern" aligning \(3 open\)$/m);
});

test("exempt stands alone and touches nothing; get reads without a snapshot", () => {
	const ex = applyAlignCall([], { ops: [{ op: "exempt", reason: "a question about the code, no change" }] }, env);
	assert.deepEqual(ex.details, { v: 1, changes: [], line: "", exempt: { why: "a question about the code, no change" } });
	assert.match(ex.text, /^Recorded: no alignment needed — a question about the code, no change\.$/m);
	const dotted = applyAlignCall([], { ops: [{ op: "exempt", reason: "Just a command run." }] }, env);
	assert.match(dotted.text, /— Just a command run\.$/m, "a reason that ends a sentence gets no second period");
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "exempt", reason: "x" }, { op: "get" }] }, env), /exempt stands alone/);
	const { docs } = run([{ ops: [CREATE] }]);
	const got = applyAlignCall(docs, { ops: [{ op: "get" }] }, env);
	assert.equal(got.details.doc, undefined, "no change, no snapshot: a get is never state");
	assert.match(got.text, /## al_1: Session export/);
	assert.match(got.text, /Recommended: \*\*plain JSONL\*\* — because Format/);
	assert.equal(applyAlignCall([], { ops: [{ op: "get" }] }, env).text, "No open alignments on this branch.");
});

const toolResult = (id: string, details: unknown, isError = false) => ({
	type: "message",
	id,
	message: { role: "toolResult", toolCallId: `c-${id}`, toolName: ALIGN_TOOL, content: [{ type: "text", text: "…" }], details, isError },
});

test("fold: newest snapshot per id in touch order; errors, other tools and malformed details are never state", () => {
	const a = run([{ ops: [CREATE] }]).last.details;
	const b = run([{ ops: [{ ...CREATE, title: "B" }] }], [a.doc!]).last.details;
	const a2 = run([{ doc: "al_1", ops: [{ op: "accept_all" }] }], [a.doc!, b.doc!]).last.details;
	const entries = [
		{ type: "session", id: "h" },
		toolResult("1", JSON.parse(JSON.stringify(a))),
		toolResult("2", JSON.parse(JSON.stringify(b))),
		toolResult("3", JSON.parse(JSON.stringify(a2))),
		toolResult("4", { ...a2, doc: { ...a2.doc, title: "failed call" } }, true),
		toolResult("5", { v: 2, changes: [], line: "", doc: a2.doc }),
		toolResult("6", { ...a2, doc: { ...a2.doc, questions: [{ id: "q1" }] } }),
		{ type: "message", id: "7", message: { role: "toolResult", toolName: "bash", details: a2 } },
		{ type: "custom", customType: "mode", data: {} },
	];
	const fold = foldAlignments(entries);
	assert.deepEqual(fold.docs.map((d) => [d.id, d.title, d.rev]), [["al_2", "B", 1], ["al_1", "Session export", 2]]);
	assert.equal(fold.legacy, null);
	// A rewind is just a shorter branch: the fold lands on the earlier state.
	assert.deepEqual(foldAlignments(entries.slice(0, 3)).docs.map((d) => [d.id, d.rev]), [["al_1", 1], ["al_2", 1]]);
	assert.deepEqual(foldAlignments(null as unknown as unknown[]), { docs: [], legacy: null });
});

test("fold: a session written with the old op names (create + fromFile, accept \"open\", drop, edit of a question, exempt {why}) folds from its results, never its args", () => {
	// Written by align.ts as of 9eb0af2, before the op rename; the args are the old shapes.
	const entries = readFileSync(new URL("./tests/align-old-ops.jsonl", import.meta.url), "utf8").trim().split("\n").map((line) => JSON.parse(line));
	const args = entries.filter((e) => e.message.role === "assistant").flatMap((e) => e.message.content[0].arguments.ops.map((o: { op: string }) => o.op));
	assert.ok(args.includes("drop") && entries.some((e) => e.message.content[0]?.arguments?.ops?.[0]?.fromFile), "the fixture really is the old format");
	const { docs } = foldAlignments(entries);
	assert.deepEqual(docs.map((d) => [d.id, d.title, alignStatus(d), d.rev]), [["al_1", "Old import", "implementing", 3], ["al_2", "Old second", "dropped", 2]]);
	const [imported, dropped] = docs;
	assert.deepEqual(imported!.questions.map((q) => [q.id, q.decision?.by ?? (q.dropped ? `dropped: ${q.dropped.why}` : "open")]), [
		["q1", "accepted-recommendation"],
		["q2", "dropped: out of scope"],
		["q3", "accepted-recommendation"],
	]);
	assert.equal(imported!.questions[2]!.ask, "Call it export or dump?");
	assert.equal(dropped!.droppedWhy, "user changed course");
	// Reopening a legacy decision preserves it exactly; it has no id to supersede or safe text to export.
	const old = imported!.questions[0]!.decision!;
	// The fixture's answer equals its recommendation, which legitimately travels with the new decision.
	old.text = "private legacy answer";
	const revised = applyAlignCall(docs, { doc: "al_1", ops: [{ op: "reopen", q: "q1" }, { op: "decide", q: "q1", decision: "New answer" }] }, env);
	const revision = normalizeAlignDetails(revised.details)!.doc!;
	assert.deepEqual(revision.questions[0]!.decisionHistory, [old]);
	assert.ok(!("supersedes" in revision.questions[0]!.decision!));
	const exported = alignSpecAgreeText(revision);
	assert.match(exported, /q1: legacy decision, unlinked/);
	assert.ok(!exported.includes(old.text));
	assert.ok(exported.includes('"recommendation":"400"'));
	// New ops continue from the old state.
	const done = applyAlignCall(docs, { doc: "al_1", ops: [{ op: "status", to: "done" }] }, env).details.doc!;
	assert.equal(done.rev, 4);
	assert.equal(alignStatus(done), "done");
});

test("details round-trip through JSON and normalizeAlignDetails; the stored shape is checked field by field", () => {
	const { last } = run([{ ops: [CREATE] }, { ops: [{ op: "decide", q: "q1", decision: "full" }, { op: "drop_question", q: "q3", reason: "later" }] }]);
	const stored = JSON.parse(JSON.stringify(last.details)) as AlignDetails;
	assert.deepEqual(normalizeAlignDetails(stored), last.details);
	for (const bad of [
		null,
		{ ...stored, v: 2 },
		{ ...stored, line: 1 },
		{ ...stored, changes: [{ kind: "teleported" }] },
		{ ...stored, doc: { ...stored.doc, id: "doc1" } },
		{ ...stored, doc: { ...stored.doc, phase: "aligning" } },
		{ ...stored, doc: { ...stored.doc, rev: 0 } },
		{ ...stored, doc: { ...stored.doc, questions: [{ ...stored.doc!.questions[0], decision: { text: "x", by: "robot", at: NOW } }] } },
		{ ...stored, exempt: { why: "" } },
		// The invariants ids depend on: unique per kind, never past the counter, dropped iff why.
		{ ...stored, doc: { ...stored.doc, questions: [stored.doc!.questions[0], { ...stored.doc!.questions[1], id: "q1" }, stored.doc!.questions[2]] } },
		{ ...stored, doc: { ...stored.doc, next: { ...stored.doc!.next, q: 2 } } },
		{ ...stored, doc: { ...stored.doc, findings: [{ id: "f0", text: "zero" }] } },
		{ ...stored, doc: { ...stored.doc, findings: [{ id: "fx1", text: "not an id" }] } },
		{ ...stored, doc: { ...stored.doc, phase: "dropped" } },
		{ ...stored, doc: { ...stored.doc, droppedWhy: "why, while open" } },
	]) {
		assert.equal(normalizeAlignDetails(bad), undefined, JSON.stringify(bad).slice(0, 80));
	}
	// A stored snapshot whose ids ran past its counter would make the next add reuse one.
	const dropped = run([{ ops: [{ op: "drop_alignment", reason: "moved on" }] }], [last.details.doc!]).last.details;
	assert.deepEqual(normalizeAlignDetails(JSON.parse(JSON.stringify(dropped))), dropped, "a dropped document with its why is valid");
});

test("counts, the hidden note and the widget cover open documents only", () => {
	const { docs } = run([
		{ ops: [CREATE] },
		{ ops: [{ ...CREATE, title: "Second", questions: [Q("Only")] }] },
		{ doc: "al_2", ops: [{ op: "accept_all" }, { op: "status", to: "done" }] },
		{ ops: [{ ...CREATE, title: "Third", questions: [Q("One"), Q("Two")] }] },
		{ doc: "al_3", ops: [{ op: "decide", q: "q1", decision: "no" }] },
	]);
	assert.deepEqual(alignCounts(docs), { docs: 2, open: 4, total: 5 });
	const note = alignStateNote(docs)!;
	assert.match(note, /^\[align\] Open alignments on this branch/);
	assert.match(note, /^al_1 "Session export" · aligning · 3 of 3 open$/m);
	assert.match(note, /^ {2}q2 Format: Format\? \(rec: plain JSONL\)$/m);
	assert.match(note, /^al_3 "Third" · aligning · 1 of 2 open$/m);
	assert.doesNotMatch(note, /al_2/, "a finished alignment is not in the note");
	assert.equal(alignStateNote(docs.filter((d) => d.id === "al_2")), undefined);
	// A user prompt's note lists only what is open; the one after a compaction adds what was decided.
	assert.doesNotMatch(note, /q1 One/, "a decided question is not in a prompt's note");
	const compacted = alignStateNote(docs, true)!;
	assert.match(compacted, /^\[align\] The context was just compacted/);
	assert.match(compacted, /recommendations are not decisions/);
	assert.match(compacted, /^al_3 "Third" · aligning · 1 of 2 open\n {2}q1 One: decided — no\n {2}q2 Two: Two\? \(rec: /m);
	assert.doesNotMatch(compacted, /al_2/, "a finished alignment is not in it either");
});

test("changeLine: one short word per change, consecutive decisions merged", () => {
	assert.equal(changeLine([]), "");
	assert.equal(
		changeLine([
			{ kind: "decided", q: "q1" },
			{ kind: "decided", q: "q3" },
			{ kind: "added", ids: ["q11"] },
			{ kind: "removed", ids: ["f2", "a1"] },
			{ kind: "question-dropped", q: "q4" },
			{ kind: "reopened", q: "q2" },
			{ kind: "status", to: "open" },
			{ kind: "dropped" },
		]),
		"q1, q3 decided · +q11 · −f2 −a1 · q4 dropped · q2 reopened · → open · dropped",
	);
});

test("toMarkdown: every section and every question's parts", () => {
	const { docs } = run([{ ops: [CREATE] }, { ops: [{ op: "decide", q: "q1", decision: "full" }] }]);
	const md = toMarkdown(docs[0]!);
	for (const needle of ["## al_1: Session export", "_Let the user download a session as a file._", "### Questions", "**q1 · Tool output** (decided)", "a. **Collapsed** — smaller", "b. **Full** — complete", "Recommended: a — **Collapsed** — because Tool output", "Decided: full (unknown)", "### Findings", "- f1: The exporter", "### Approach", "1. a1: Add a route.", "### Rejected", "- x1: Client-side export — too slow"]) {
		assert.ok(md.includes(needle), needle);
	}
});

test("options are lettered; a recommendation naming one reads by letter and label", () => {
	const opts = [{ label: "CSV", tradeoff: "readable" }, { label: "CSV + gzip", tradeoff: "smaller" }, { label: "**Parquet**", tradeoff: "compact" }];
	const q = (choice: string, options: typeof opts | undefined = opts) => ({ options, recommendation: { choice, why: "w" } });
	assert.deepEqual([0, 1, 25, 26].map(optionLetter), ["a", "b", "z", "27"]);
	assert.equal(recommendedOption(q(" csv ")), 0, "trimmed, case-insensitive");
	assert.equal(recommendedOption(q("CSV + gzip")), 1, "the exact label beats a shorter prefix");
	assert.equal(recommendedOption(q("CSV + gzip, since it is smaller")), 1, "the longest label the choice starts with");
	assert.equal(recommendedOption(q("CSV — it reads anywhere")), 0);
	assert.equal(recommendedOption(q("parquet")), 2, "bold markers on the label are ignored");
	assert.equal(recommendedOption(q("**Parquet**")), 2, "and on the choice");
	assert.equal(recommendedOption(q("CSVs")), undefined, "a prefix must end at a word boundary");
	assert.equal(recommendedOption(q("Avro")), undefined);
	assert.equal(recommendedOption({ recommendation: { choice: "CSV", why: "w" } }), undefined, "no options, no letter");

	const { docs } = run([{ ops: [{ ...CREATE, questions: [{ topic: "Format", ask: "Which?", options: opts, recommendation: { choice: "CSV + gzip", why: "the warehouse reads it" } }, Q("Zip", "no")] }] }]);
	const [format, zip] = docs[0]!.questions;
	assert.equal(recommendedText(format!), "b — CSV + gzip");
	assert.equal(recommendedText({ ...format!, recommendation: { choice: "csv + GZIP", why: "w" } }), "b — CSV + gzip", "an older one: the option's own label, not the choice's spelling");
	assert.equal(recommendedText(zip!), "no");
	const md = toMarkdown(docs[0]!);
	assert.ok(md.includes("a. **CSV** — readable\n\nb. **CSV + gzip** — smaller\n\nc. "), md);
	assert.ok(md.includes("Recommended: b — **CSV + gzip** — the warehouse reads it"), md);
	assert.ok(md.includes("Recommended: **no** — because Zip"), md);
	const note = alignStateNote(docs)!;
	assert.match(note, /^ {2}q1 Format: Which\? — a\. CSV · b\. CSV \+ gzip · c\. \*\*Parquet\*\* \(rec: b — CSV \+ gzip\)$/m);
	assert.match(note, /^ {2}q2 Zip: Zip\? \(rec: no\)$/m);
	const echo = applyAlignCall(docs, { ops: [{ op: "get" }] }, env).text;
	assert.match(echo, /^ {2}q1 Format — open \(rec: b — CSV \+ gzip\)$/m);
});

// The settle nudge's heuristic, calibrated offline against the two sessions the design report names
// (a delegate · align · spec session with 114 final replies, and the freeform-plan session). There
// it fired on every markdown alignment block, on the freeform plans ("…take my recommendations on
// 1–6?", "Should I go ahead with those answers?", "Which do you want: …?"), and on one of ~80 other
// replies; status reports, lane reports and merge questions stayed quiet. A live glm run then
// closed a prose plan on a statement after its "Questions for you:" list, which that rule missed;
// the labelled-list rule added for it changes nothing in those two sessions and adds 29 of ~3,200
// final replies across 222 others, nearly all prose plans asking for decisions (the rest: lists of
// merge or follow-up questions, which the nudge text sends to exempt). The shapes below are written
// for this test, after those replies.
test("planSignal: catches a plan that asks the user to decide, and leaves reports and plain questions alone", () => {
	const freeform = [
		"The planning worker is done, and nothing has been changed yet. The full plan is in `~/.cache/x/PLAN.md`.",
		"",
		"**Open questions, with my suggested answers:**",
		"1. **Cap:** raise it to 400. I suggest yes.",
		"2. **Grouping:** by worker. I suggest yes.",
		"",
		"Should I go ahead with those answers?",
	].join("\n");
	assert.equal(planSignal(freeform), "asks-decision");
	assert.equal(planSignal(`${freeform}\n\nAlso changes: none`), "asks-decision", "the spec mode's last line is not the reply's end");
	assert.equal(planSignal(`${freeform}\n\nAlso updates §chat.input/send: the new button`), "asks-decision", "nor is an Also updates line");
	assert.equal(planSignal("## Alignment: Export\n### Findings\nx\n### Open questions\n- [ ] **1. Zip:** yes?"), "markdown-alignment");
	assert.equal(planSignal("Options:\n- **Daily 6** — simple\n- **3 per run** — bursty\n\nWhich do you want: the daily 6 or 3 per run?"), "asks-decision");
	assert.equal(planSignal("Here is the plan, and its open questions are in the doc:\n1. Add the route\n2. Stream it\n\nGo?"), "list-then-decision");

	// A labelled list of questions counts wherever it sits: a reply may close on a statement.
	const closesOnStatement = [
		"Sketch for weekly goals:",
		"- Count completions per week",
		"- Show progress per habit",
		"",
		"Questions for you:",
		"",
		"1. **Week start** — Monday or Sunday?",
		"2. **Data shape** — a separate section, or a field on each habit?",
		"",
		"Once the tool runner is stable I'll record this as an alignment.",
	].join("\n");
	assert.equal(planSignal(closesOnStatement), "question-list");
	assert.equal(planSignal(closesOnStatement.replace("2. **Data shape** — a separate section, or a field on each habit?", "2. **Data shape** — a separate section.")), null, "one question under the label is not a list of them");
	assert.equal(planSignal(closesOnStatement.replace("Questions for you:", "Things I checked:")), null, "questions without a label that hands them to the user");
	assert.equal(planSignal("**Open questions:**\n1. Zip or tar?\n\nMore context here.\n\n2. Cap at 400?\n\nDone."), null, "a paragraph between ends the list");

	assert.equal(planSignal("Lane E is finished. It found 2 bugs:\n- the guard\n- the restart\n\nLanes B, C and D are still running."), null);
	assert.equal(planSignal("The fix is on `feat/x`, 3 commits, tests pass.\n\nWant me to merge it?"), null);
	assert.equal(planSignal("Merged. The open questions from before are recorded in al_2.\n\nAnything else?"), null, "decision words above, but no list and no asking end");
	assert.equal(planSignal("```\nShould I go ahead?\n```\nDone."), null, "code fences are ignored");

	// False positives from the review, pinned: none of these asks the user to decide a design.
	assert.equal(planSignal("Fixed it.\n\n**Alignment card**: the chip now shows counts.\n\nAll tests pass."), null, "a bold line that mentions alignment");
	assert.equal(planSignal("## Alignment fixes shipped\n\n- a\n- b\n\nDone."), null, "a heading that mentions alignment, with no colon and title");
	assert.equal(planSignal("## Alignment: Export\n\nx"), "markdown-alignment", "the old anchor itself still counts");
	assert.equal(planSignal("Tests pass.\n\n- a\n- b\n\nShould I proceed with the merge?"), null, "a merge confirmation");
	assert.equal(planSignal("Built on `feat/x`.\n\nShould I go ahead and push it?"), null, "a push confirmation");
	assert.equal(planSignal("I looked at the open questions in the issue tracker:\n- q1\n- q2\n\nAnything else you need?"), null, "decision words and a list, closed by an ordinary question");
	assert.equal(planSignal("Partly true.\n\n- the guard\n- the restart\n\nNeither is covered by the open questions. Should I steer the worker to check it?"), null, "a steer question after a list");
	const options = "The two options are:\n- A: a flag\n- B: a subcommand\n\nWhich do you prefer?";
	assert.equal(planSignal(options, { userAsked: true }), null, "options answering the user's own question");
	assert.equal(planSignal(options), "asks-decision", "the same choice, when the user asked for work, is a decision");
	assert.equal(planSignal("**Decisions for you:**\n1. Should I merge `feat/x`?\n2. Should I restart the server?\n\nFull report in the cache."), null, "a list of run confirmations");
	assert.equal(planSignal("Questions for you:\n1. Merge now?\n2. Keep UTC or local dates?\n3. Streaks too?\n\nI'll wait."), "question-list", "run confirmations don't count, design questions do");
	assert.equal(planSignal(""), null);
	assert.equal(planSignal(undefined as unknown as string), null);
});

test("legacy align-doc entries: read-only, strictly shaped, newest on the branch wins in the fold", () => {
	const legacyDoc = { version: 1, title: "Old", markdown: "## Alignment: Old", questions: [{ n: 1, text: "a", checked: true }, { n: 2, text: "b", checked: false }], revision: 3, capturedAt: NOW };
	assert.deepEqual(normalizeAlignEntry({ version: 1, doc: legacyDoc }), { version: 1, doc: legacyDoc });
	assert.deepEqual(normalizeAlignEntry({ version: 1, doc: null }), { version: 1, doc: null });
	for (const bad of [null, {}, { version: 2, doc: null }, { version: 1, doc: { ...legacyDoc, questions: [{ n: "1" }] } }, { version: 1, doc: { ...legacyDoc, explicitStatus: "done" } }]) {
		assert.equal(normalizeAlignEntry(bad), undefined);
	}
	const entry = (doc: unknown) => ({ type: "custom", customType: ALIGN_ENTRY_TYPE, data: { version: 1, doc } });
	assert.equal(foldAlignments([entry(legacyDoc), entry({ ...legacyDoc, revision: 4 })]).legacy?.revision, 4);
	assert.equal(foldAlignments([entry(legacyDoc), entry(null)]).legacy, null);
	assert.deepEqual(foldAlignments([entry(legacyDoc)]).docs, [], "a legacy doc is never a tool document");
});

// ── Technical notes, visuals and the writing style (§chat.alignment/document, §chat.alignment/visuals) ──

// The rule for options and recommendations (§chat.alignment/document), over every way a question is written.
const OPTS = (...labels: string[]) => labels.map((label) => ({ label, tradeoff: "t" }));
const REC = (choice: string) => ({ choice, why: "w" });
const QO = (topic: string, choice: string, ...labels: string[]) => ({ topic, ask: `${topic}?`, options: OPTS(...labels), recommendation: REC(choice) });
/** The message a call is refused with. */
const refusal = (call: unknown, docs: AlignDocument[] = []): string => {
	try {
		applyAlignCall(docs, call, env);
	} catch (error) {
		assert.ok(error instanceof AlignError);
		return error.message;
	}
	return assert.fail("the call was taken");
};

test("options rule: create, import, add and edit_question take a question exactly when its recommendation is one label, its labels differ and they are at most 4", () => {
	const cases: [why: string, options: string[], choice: string, fits: boolean][] = [
		["the label", ["CSV", "Parquet"], "Parquet", true],
		["trimmed", ["CSV", " Parquet "], "Parquet ", true],
		["one option", ["CSV"], "CSV", true],
		["4 options", ["A", "B", "C", "D"], "D", true],
		["no options: own words", [], "Whatever fits", true],
		["another case", ["CSV", "Parquet"], "parquet", false],
		["a shortened label", ["CSV", "A closed section on the tab"], "A closed section", false],
		["a bare letter", ["CSV", "Parquet"], "b", false],
		["the letter and the label", ["CSV", "Parquet"], "b — Parquet", false],
		["extra words", ["CSV", "Parquet"], "Parquet, since it is smaller", false],
		["something else", ["CSV", "Parquet"], "Avro", false],
		["the same label twice", ["CSV", "Parquet", "csv"], "CSV", false],
		["the same label but for bold", ["CSV", "**CSV**"], "**CSV**", false],
		["a bold label", ["CSV", "**Parquet**"], "**Parquet**", true],
		["a label of bold marks alone", ["**", "None"], "**", false],
		["such a label beside the one recommended", ["****", "None"], "None", false],
		["5 options", ["A", "B", "C", "D", "E"], "A", false],
	];
	const base = run([{ ops: [{ op: "create", title: "T", summary: "S.", questions: [QO("First", "X", "X", "Y")] }] }]).docs;
	for (const [why, labels, choice, fits] of cases) {
		const question = QO("Format", choice, ...labels);
		files["/p/rule.json"] = JSON.stringify({ title: "T", summary: "S.", questions: [question] });
		const ways: [way: string, docs: AlignDocument[], op: Record<string, unknown>][] = [
			["create", [], { op: "create", title: "T", summary: "S.", questions: [question] }],
			["import", [], { op: "import", path: "/p/rule.json" }],
			["add", base, { op: "add", questions: [question] }],
			["edit_question", base, { op: "edit_question", q: "q1", options: question.options, recommendation: question.recommendation }],
		];
		for (const [way, docs, op] of ways) {
			const before = structuredClone(docs);
			if (fits) {
				const q = applyAlignCall(docs, { ops: [op] }, env).details.doc!.questions.at(-1)!;
				assert.ok(!q.options || q.options[recommendedOption(q) ?? -1]?.label === q.recommendation.choice, `${way}: ${why}`);
			} else {
				assert.match(refusal({ ops: [op] }, docs), /q\d+ "Format"|q1 "First"/, `${way}: ${why}`);
				assert.deepEqual(docs, before, `${way}: ${why}: nothing changed`);
			}
		}
	}
});

test("options rule: judged once the call's ops have run, so options and recommendation may change together, in one op or two", () => {
	const { docs } = run([{ ops: [{ op: "create", title: "T", summary: "S.", questions: [QO("Format", "CSV", "CSV", "Parquet")] }] }]);
	const edit = (fields: Record<string, unknown>) => ({ op: "edit_question", q: "q1", ...fields });
	const relabel = { options: OPTS("Plain CSV", "Parquet") };
	refusal({ ops: [edit(relabel)] }, docs);
	refusal({ ops: [edit({ recommendation: REC("Plain CSV") })] }, docs);
	for (const ops of [[edit({ ...relabel, recommendation: REC("Plain CSV") })], [edit(relabel), edit({ recommendation: REC("Plain CSV") })], [edit({ recommendation: REC("Plain CSV") }), edit(relabel)]])
		assert.equal(recommendedText(applyAlignCall(docs, { ops }, env).details.doc!.questions[0]!), "a — Plain CSV");
	assert.equal(applyAlignCall(docs, { ops: [edit({ recommendation: REC("Parquet") })] }, env).details.doc!.questions[0]!.recommendation.choice, "Parquet");
	const free = applyAlignCall(docs, { ops: [edit({ options: [], recommendation: REC("Whatever fits") })] }, env).details.doc!.questions[0]!;
	assert.deepEqual([free.options, free.recommendation.choice], [undefined, "Whatever fits"]);
});

test("options rule: a question is judged when an op of the same call records its answer too, so a later op can't leave a misfit answer behind", () => {
	const { docs } = run([{ ops: [{ op: "create", title: "T", summary: "S.", questions: [QO("Format", "CSV", "CSV", "Parquet"), QO("Zip", "Yes", "Yes", "No")] }] }]);
	const before = structuredClone(docs);
	const rec = (choice: string) => ({ op: "edit_question", q: "q1", recommendation: REC(choice) });
	const fresh = (choice: string) => ({ op: "create", title: "T", summary: "S.", questions: [QO("Format", choice, "CSV", "Parquet")] });
	for (const record of [{ op: "accept", qs: ["q1"] }, { op: "accept_all" }, { op: "decide", q: "q1", decision: "CSV" }]) {
		const said = refusal({ ops: [rec("JSON"), record, rec("CSV")] }, docs);
		assert.ok(said.includes('q1 "Format" recommends "JSON"') && said.includes(`when ops[1] (${record.op}) records its answer`) && !said.includes("q2"), said);
		assert.deepEqual(docs, before, `${record.op}: nothing changed`);
		refusal({ ops: [fresh("JSON"), record, rec("CSV")] });
		refusal({ ops: [rec("JSON"), record, { op: "reopen", q: "q1" }, rec("CSV")] }, docs);
		// Fixed before the answer, in one op or two, it is taken.
		const relabel = { op: "edit_question", q: "q1", options: OPTS("JSON", "Parquet") };
		for (const ops of [[rec("JSON"), relabel, record], [{ ...relabel, ...rec("JSON") }, record]]) {
			const q = applyAlignCall(docs, { ops }, env).details.doc!.questions[0]!;
			if (record.op !== "decide") assert.equal((q.decision as { chosenOption?: string }).chosenOption, "JSON");
		}
	}
});

test("options rule: a question that fits is always read as recommending the option it copies", () => {
	// Every list of up to 3 labels from parts that bold marks, case, spaces and prefixes bring close together.
	const labels = ["A", "a", "**A**", "A b", "a **b**", "A, b", "**", "** **", "****a", "*", "-", "İ", "i̇", "ẞ", "ß"];
	const lists = [...labels.map((a) => [a]), ...labels.flatMap((a) => labels.map((b) => [a, b])), ...labels.flatMap((a) => labels.flatMap((b) => labels.map((c) => [a, b, c])))];
	let taken = 0;
	for (const list of lists)
		list.forEach((choice, i) => {
			const q = QO("T", choice, ...list);
			if (optionFaults(q) !== undefined) return;
			taken++;
			assert.equal(recommendedOption(q), i, JSON.stringify([list, choice]));
		});
	assert.ok(taken > 1000, `only ${taken} questions fit: the property was hardly tested`);
});

test("options rule: one refusal names every question at fault, with what it recommended, its lettered options and the ways out", () => {
	const long = "x".repeat(300);
	const questions = [QO("Place", "A closed section", "A closed Spec section", "A tab"), QO("Fine", "Yes", "Yes", "No"), QO("Both", "Both, apart", "Apart", long), QO("Many", "A", "A", "B", "C", "D", "a")];
	files["/p/faults.json"] = JSON.stringify({ title: "T", summary: "S.", questions });
	const said = refusal({ ops: [{ op: "import", path: "/p/faults.json" }] });
	for (const part of ["import /p/faults.json: 3 questions", ALIGN_OPTIONS_RULE, 'q1 "Place"', '"A closed section"', 'a "A closed Spec section", b "A tab"', 'q3 "Both"', '"Both, apart"', 'q4 "Many"', 'recommends "A"; its options are a "A"', "options a and e have the same label", "there are 5 options", "add that as an option", "reword", "merge or drop", "import it again"])
		assert.ok(said.includes(part), part);
	assert.ok(!said.includes("Fine"), "a question that fits is not named");
	assert.ok(!said.includes("x".repeat(120)), "long texts are cut");
	// Outside an import there is no file to correct, and only the ways out that apply are named.
	const made = refusal({ ops: [{ op: "create", title: "T", summary: "S.", questions: [questions[0]] }] });
	assert.doesNotMatch(made, /import|merge or drop|reword/);
});

test("options rule: an alignment recorded before it folds and takes everything but a misfit of its options or recommendation", () => {
	const { last } = run([{ ops: [{ op: "create", title: "T", summary: "S.", questions: [QO("Place", "A", "A", "B"), QO("Many", "A", "A", "B"), QO("Open", "A", "A", "B")] }] }]);
	const stored = structuredClone(last.details);
	stored.doc!.questions[0]!.recommendation.choice = "Something else";
	stored.doc!.questions[1]!.options = OPTS("A", "B", "C", "D", "E");
	const { docs } = foldAlignments([{ type: "message", message: { role: "toolResult", toolName: ALIGN_TOOL, isError: false, details: JSON.parse(JSON.stringify(stored)) } }]);
	assert.deepEqual(docs[0], stored.doc, "folded as recorded");
	const done = applyAlignCall(docs, { ops: [
		{ op: "edit_question", q: "q1", ask: "Where now?" },
		{ op: "add", questions: [QO("New", "A", "A", "B")] },
		{ op: "accept", qs: ["q1"] },
		{ op: "decide", q: "q2", decision: "E" },
		{ op: "accept_all" },
		{ op: "status", to: "implementing" },
	] }, env).details.doc!;
	assert.deepEqual(done.questions.map((q) => [q.decision!.text, (q.decision as { chosenOption?: string }).chosenOption]), [["Something else", undefined], ["E", "E"], ["A", "A"], ["A", "A"]]);
	assert.deepEqual(done.questions[0]!.recommendation, stored.doc!.questions[0]!.recommendation, "nothing rewritten");
	assert.doesNotMatch(refusal({ ops: [{ op: "edit_question", q: "q1", options: OPTS("C", "D") }] }, docs), /q2/, "the untouched question beside it is not judged");
	refusal({ ops: [{ op: "edit_question", q: "q2", recommendation: REC("B") }] }, docs);
	assert.ok(applyAlignCall(docs, { ops: [{ op: "edit_question", q: "q1", recommendation: REC("B") }] }, env).details.doc);
});

test("technical notes: tN ids from create, add, edit and remove like findings; absent until the first one", () => {
	const plain = run([{ ops: [CREATE] }]).docs[0]!;
	assert.equal("technical" in plain, false, "a document without technical notes has no field");
	assert.equal("t" in plain.next, false, "nor a counter");
	const { docs } = run([{ ops: [{ ...CREATE, technical: ["server/export.ts streams it.", "Use node:stream."] }] }]);
	assert.deepEqual(docs[0]!.technical, [{ id: "t1", text: "server/export.ts streams it." }, { id: "t2", text: "Use node:stream." }]);
	const { docs: after, last } = run([{ ops: [{ op: "edit", id: "t2", text: "Use pipeline()." }, { op: "remove", ids: ["t1"] }, { op: "add", technical: ["A third."] }] }], docs);
	assert.deepEqual(after[0]!.technical, [{ id: "t2", text: "Use pipeline()." }, { id: "t3", text: "A third." }], "ids never reused");
	assert.equal(last.details.line, "t2 edited · −t1 · +t3");
	throwsAlign(() => applyAlignCall(after, { ops: [{ op: "edit", id: "t9", text: "x" }] }, env), /has no t9/);
	assert.match(toMarkdown(after[0]!), /### Technical notes\n\n- t2: Use pipeline\(\)\.\n- t3: A third\./);
	// The snapshot round-trips, and a counter behind its ids is refused like any other kind's.
	assert.deepEqual(normalizeAlignDetails(JSON.parse(JSON.stringify(last.details)))?.doc, after[0]);
	const broken = { ...last.details, doc: { ...after[0]!, next: { ...after[0]!.next, t: 1 } } };
	assert.equal(normalizeAlignDetails(broken)?.doc, undefined);
});

test("import: the file takes technical always, and visual exactly when the session started with Visuals on", () => {
	files["/tmp/tech.json"] = JSON.stringify({ title: "T", summary: "S.", technical: ["a note"] });
	assert.deepEqual(run([{ ops: [{ op: "import", path: "/tmp/tech.json" }] }]).docs[0]!.technical, [{ id: "t1", text: "a note" }]);
	const visual = { kind: "wireframe", source: 'screen "Export"' };
	files["/tmp/vis.json"] = JSON.stringify({ title: "T", summary: "S.", visual, questions: [{ ...Q("Screen"), visual }] });
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "import", path: "/tmp/vis.json" }] }, env), /unknown field "visual"/);
	const imported = applyAlignCall([], { ops: [{ op: "import", path: "/tmp/vis.json" }] }, { ...env, visuals: true });
	assert.deepEqual(imported.details.doc!.visual, visual);
	assert.deepEqual(imported.details.doc!.questions[0]!.visual, visual);
	assert.deepEqual(imported.details.changes, [{ kind: "created", fromFile: true }]);
	// The file's own visuals count toward the cap like create's.
	files["/tmp/four.json"] = JSON.stringify({ title: "T", summary: "S.", visual, questions: [1, 2, 3].map((n) => ({ ...Q(`S${n}`), visual })) });
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "import", path: "/tmp/four.json" }] }, { ...env, visuals: true }), /would carry 4 visuals: at most 3/);
	// The schema the worker is given says so, and only with Visuals.
	assert.equal(ALIGN_FILE_SCHEMA, alignFileSchema(false));
	assert.match(ALIGN_FILE_SCHEMA, /"technical"\?: \[string/);
	assert.doesNotMatch(ALIGN_FILE_SCHEMA, /visual/);
	assert.equal(alignFileSchema(true).match(/"visual"\?: \{"kind": string, "source": string\}/g)?.length, 2, "the document's and each question's");
	assert.equal(alignFileSchema(true).replaceAll(`, "visual"?: {"kind": string, "source": string}`, ""), ALIGN_FILE_SCHEMA, "nothing else differs");
});

test("visuals: a source written as a whole vis fence is stored as its body; any other source as given", () => {
	const body = 'screen "Sessions"\nheader "Sessions"\n  icon "search"';
	const on = { ...env, visuals: true };
	for (const wrapped of [`\`\`\`vis wireframe\n${body}\n\`\`\``, `\n\`\`\`\`vis\n${body}\n\`\`\`\`\n`, `~~~vis wireframe\n${body}\n~~~`]) {
		assert.equal(unfencedVisSource(wrapped), body);
		files["/tmp/fenced.json"] = JSON.stringify({ title: "T", summary: "S.", questions: [{ ...Q("Screen"), visual: { kind: "wireframe", source: wrapped } }] });
		assert.equal(applyAlignCall([], { ops: [{ op: "import", path: "/tmp/fenced.json" }] }, on).details.doc!.questions[0]!.visual!.source, body);
	}
	// Not a whole fence: kept as given (a mismatched closer, another language, text around it, a bare body).
	for (const kept of [`\`\`\`vis wireframe\n${body}\n~~~`, `\`\`\`mermaid\n${body}\n\`\`\``, `see:\n\`\`\`vis\n${body}\n\`\`\``, body]) assert.equal(unfencedVisSource(kept), kept);
	throwsAlign(() => applyAlignCall([], { ops: [{ ...CREATE, visual: { kind: "flow", source: "```vis flow\n\n```" } }] }, on), /source must be the drawing's source, non-empty/);
});

test("visuals: a create or import that leaves the new alignment without a visual says so, only with Visuals on", () => {
	const REMINDER = /al_1 has no visual\. Visuals are on: if a question is about a screen, or the change is a flow, draw it now with edit_question \{q, visual\} or edit_doc \{visual\}, before you reply\./;
	const on = { ...env, visuals: true };
	files["/tmp/plain.json"] = JSON.stringify({ title: "T", summary: "S.", questions: [Q("Screen")] });
	for (const op of [CREATE, { op: "import", path: "/tmp/plain.json" }]) {
		const bare = applyAlignCall([], { ops: [op] }, on);
		assert.match(bare.text, REMINDER, `${op.op}: none drawn`);
		assert.doesNotMatch(applyAlignCall([], { ops: [op] }, env).text, /has no visual/, `${op.op}: Visuals off`);
		// The details are the same as without the line: only the answer's text carries it.
		assert.deepEqual(bare.details, applyAlignCall([], { ops: [op] }, env).details);
	}
	const drawn = applyAlignCall([], { ops: [{ ...CREATE, visual: { kind: "flow", source: "a -> b" } }] }, on);
	assert.doesNotMatch(drawn.text, /has no visual/, "one drawn: no line");
	// Added in the same call: no line either.
	assert.doesNotMatch(applyAlignCall([], { ops: [CREATE, { op: "edit_doc", visual: { kind: "flow", source: "a -> b" } }] }, on).text, /has no visual/);
	// Only at a start: a later change to an alignment with no visual stays quiet.
	const created = applyAlignCall([], { ops: [CREATE] }, on).details.doc!;
	assert.doesNotMatch(applyAlignCall([created], { ops: [{ op: "decide", q: "q1", decision: "Full" }] }, on).text, /has no visual/);
});

test("visuals: only in a session started with Visuals on; on questions and the document, at most 3, null removes", () => {
	const visual = { kind: "wireframe", source: "screen: phone\n  title: Export" };
	const withVisual = { ...CREATE, visual, questions: [{ ...Q("Screen"), visual }] };
	throwsAlign(() => applyAlignCall([], { ops: [withVisual] }, env), /unknown field "visual"/);
	throwsAlign(() => applyAlignCall([], { ops: [{ ...CREATE, questions: [{ ...Q("Screen"), visual }] }] }, env), /unknown field "visual"/);
	const on = { ...env, visuals: true };
	const created = applyAlignCall([], { ops: [withVisual] }, on).details.doc!;
	assert.deepEqual(created.visual, visual);
	assert.deepEqual(created.questions[0]!.visual, visual);
	throwsAlign(() => applyAlignCall([], { ops: [{ ...CREATE, visual: { kind: "Flow chart", source: "x" } }] }, on), /one vis kind word/);
	throwsAlign(() => applyAlignCall([], { ops: [{ ...CREATE, visual: { kind: "flow", source: "  " } }] }, on), /source must be/);
	// One more reaches the cap; a fourth is refused, whole call.
	const added = applyAlignCall([created], { ops: [{ op: "add", questions: [{ ...Q("Flow"), visual: { kind: "flow", source: "a -> b" } }, Q("Plain")] }] }, on).details.doc!;
	assert.equal(ALIGN_VISUALS_MAX, 3);
	throwsAlign(() => applyAlignCall([added], { ops: [{ op: "edit_question", q: "q3", visual: { kind: "steps", source: "s" } }] }, on), /would carry 4 visuals: at most 3/);
	assert.ok(applyAlignCall([added], { ops: [{ op: "edit_question", q: "q2", visual: { kind: "steps", source: "s" } }] }, on).details.doc, "replacing one keeps the count");
	const removed = applyAlignCall([added], { ops: [{ op: "edit_doc", visual: null }, { op: "edit_question", q: "q3", visual: { kind: "steps", source: "s" } }] }, on);
	assert.equal(removed.details.doc!.visual, undefined);
	assert.deepEqual(removed.details.doc!.questions[2]!.visual, { kind: "steps", source: "s" });
	assert.equal(removed.details.line, "visual edited · q3 edited");
	// Without Visuals the edits that carry them are refused, whatever the document holds.
	throwsAlign(() => applyAlignCall([added], { ops: [{ op: "edit_doc", visual: null }] }, env), /unknown field "visual"/);
	// Markdown: the source in a vis code block, under the summary's status line (and under its question).
	const fence = "```";
	assert.ok(toMarkdown(created).includes(`v1\n\n${fence}vis wireframe\nscreen: phone\n  title: Export\n${fence}`), "the document's visual after the status line");
	assert.ok(toMarkdown(created).includes(`Screen?\n\n${fence}vis wireframe\n`), "a question's after its ask");
	assert.deepEqual(normalizeAlignDetails(JSON.parse(JSON.stringify({ v: 1, doc: created, changes: [], line: "" })))?.doc, created);
	assert.deepEqual(Object.keys(ALIGN_VISUAL_FIELDS).sort(), ["create", "edit_doc", "edit_question"]);
});

test("style: a changing call records the style in effect, Technical (\"default\") included; a doc with none names none", () => {
	const pm = applyAlignCall([], { ops: [CREATE] }, { ...env, style: "pm" }).details.doc!;
	assert.equal(pm.style, "pm");
	assert.match(toMarkdown(pm), /· v1 · Project manager style/);
	const read = applyAlignCall([pm], { ops: [{ op: "get" }] }, { ...env, style: "simplified" });
	assert.equal(read.details.doc, undefined, "a get changes nothing, so records nothing");
	const simple = applyAlignCall([pm], { ops: [{ op: "decide", q: "q1", decision: "Full" }] }, { ...env, style: "simplified" }).details.doc!;
	assert.equal(simple.style, "simplified", "the latest change's style");
	const plain = applyAlignCall([simple], { ops: [{ op: "decide", q: "q2", decision: "JSONL" }] }, { ...env, style: "default" }).details.doc!;
	assert.equal(plain.style, "default", "Technical is recorded, so its card can name it");
	assert.match(toMarkdown(plain), /· v\d+ · Technical style/);
	assert.deepEqual(normalizeAlignDetails(JSON.parse(JSON.stringify({ v: 1, doc: plain, changes: [], line: "" })))?.doc, plain, "a recorded \"default\" reads back");
	const none = applyAlignCall([], { ops: [CREATE] }, env).details.doc!;
	assert.equal("style" in none, false, "no style given (an older host): no field");
	assert.doesNotMatch(toMarkdown(none), / style/, "an older document with no style names none");
	assert.equal(normalizeAlignDetails({ v: 1, doc: { ...pm, style: "expert" }, changes: [], line: "" })?.doc, undefined, "an unknown style is malformed");
});

test("change_request: the mark touches no document, alone or before the call's other ops", () => {
	const alone = applyAlignCall([], { ops: [{ op: "change_request" }] }, env);
	assert.deepEqual(alone.details, { v: 1, changes: [], line: "" }, "no document, no exemption: a working row");
	assert.equal(alone.text, CHANGE_REQUEST_TEXT);
	assert.equal(alone.text, "Marked as a change request.");
	// A note is taken and changes nothing; made twice it is answered the same.
	assert.deepEqual(applyAlignCall([], { ops: [{ op: "change_request", note: "an export" }, { op: "change_request" }] }, env), alone);
	// Before a create: the document is made, the answer opens with the mark's line.
	const created = applyAlignCall([], { ops: [{ op: "change_request" }, CREATE] }, env);
	assert.equal(created.details.doc?.id, "al_1");
	assert.match(created.text, /^Marked as a change request\.\nal_1 "Session export"/);
	// Before a document op on the open alignment.
	const { docs } = run([{ ops: [CREATE] }]);
	const decided = applyAlignCall(docs, { ops: [{ op: "change_request" }, { op: "decide", q: "q2", decision: "plain JSONL" }] }, env);
	assert.equal(decided.details.doc?.questions[1]?.decision?.text, "plain JSONL");
	// Never after another op; never with exempt, which stands alone; refused errors name the true index.
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "get" }, { op: "change_request" }] }, env), /ops\[1\] \(change_request\): the mark comes alone or before/);
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "change_request" }, { op: "exempt", reason: "trivial" }] }, env), /exempt stands alone/);
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "change_request" }, { op: "change_request", extra: 1 }] }, env), /ops\[1\] \(change_request\)/);
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "change_request" }, { op: "create", title: "t" }] }, env), /ops\[1\] \(create\): summary is required/);
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "change_request" }, { op: "import", path: "plans/x.json" }] }, env), /ops\[1\] \(import\): path must be absolute/);
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "change_request" }, { op: "decide", q: "q2", decision: "x" }, CREATE] }, env), /create or import must be the first op after the change-request mark/);
	assert.equal(normalizeAlignDetails(alone.details)?.doc, undefined, "Sova's reader takes the mark's details as a working row");
});

test("marksChangeRequest: any align op but get marks the run, refused or not; nothing else does", () => {
	assert.equal(marksChangeRequest({ ops: [{ op: "change_request" }] }), true);
	assert.equal(marksChangeRequest({ ops: [{ op: "create" }] }), true, "a refused create still names an op");
	assert.equal(marksChangeRequest({ doc: "al_1", ops: [{ op: "get" }, { op: "decide" }] }), true);
	assert.equal(marksChangeRequest({ ops: [{ op: "get" }] }), false, "a bare get is no mark");
	assert.equal(marksChangeRequest({ ops: [] }), false);
	assert.equal(marksChangeRequest({}), false);
	assert.equal(marksChangeRequest(undefined), false);
	assert.equal(marksChangeRequest({ ops: [{}] }), false);
});

test("planSignal: the whole reply is judged; a findings report with no ask never reads like a plan", () => {
	// The reply shape: a short summary, then the full report (findings as a list and a table), then where it looked.
	const report = [
		"The export drops rows when a session has a fork; nothing changed yet.",
		"",
		"## Findings",
		"- `server/export.ts` skips entries after the fork point (read, line 88).",
		"- Does the TUI export keep them? Yes: it walks the whole tree.",
		"- The open questions in al_2 are all decided, so none of this is blocked.",
		"",
		"| Case | Rows | Expected |",
		"|---|---|---|",
		"| no fork | 12 | 12 |",
		"| one fork | 7 | 12 |",
		"",
		"Looked in: server/export.ts, the export tests.",
	].join("\n");
	assert.equal(planSignal(report), null);
	assert.equal(planSignal(`${report}\n\nAlso changes: none`), null, "with the spec mode's closing line");
	// An old reply's `### Working notes` heading is ordinary text: what follows it is the reply's end.
	assert.equal(planSignal("Done: the export works.\n\n### Working notes\nRead a.ts. Ran the tests."), null);
	assert.equal(planSignal("Done.\n\n### Working notes\nOpen questions: which format do you prefer? Should I go ahead?"), "asks-decision", "an ask after the heading is the reply's end, no longer hidden");
	assert.equal(planSignal("Done.\n\n### Working notes\n## Alignment: Export\n- q1"), "markdown-alignment", "so is an old alignment block after it");
	// A plan that asks reads like one, whether the ask closes the reply or sits in its summary above the report.
	assert.equal(planSignal(`${report.replace("Looked in: server/export.ts, the export tests.", "Plan:\n- a\n- b")}\n\nShould I go ahead?`), "asks-decision", "an ask at the end");
	const summaryAsks = report.replace("nothing changed yet.", "I'd walk the whole tree instead. Should I go ahead?");
	assert.equal(planSignal(summaryAsks), "asks-decision", "an ask in the summary");
	assert.equal(planSignal(report.replace("nothing changed yet.", "which do you prefer for the fix, JSONL or CSV?")), "asks-decision", "a choice in the summary");
	assert.equal(planSignal(report.replace("nothing changed yet.", "which do you prefer for the fix, JSONL or CSV?"), { userAsked: true }), null, "unless it answers the user's own question");
	assert.equal(planSignal(report.replace("nothing changed yet.", "the fix is on `feat/x`. Want me to merge it?")), null, "a merge confirmation in the summary");
	// The report's closing note of where it looked is not the reply's end; a lone label line is not its summary.
	assert.equal(planSignal("The export drops forked rows; nothing changed.\n\n## Plan\n- walk the tree\n- add a test\n\nShould I go ahead?\n\nLooked in: server/export.ts."), "asks-decision", "an ask above the closing note");
	assert.equal(planSignal("Two ways to fix it.\n\n## Options\n- A: walk the tree\n- B: copy the rows\n\nWhich do you prefer?\n\nLooked in: server/export.ts."), "asks-decision", "a choice above the closing note");
	assert.equal(planSignal("**Summary**\n\n- The export drops forked rows.\n- Fix: walk the whole tree. Should I go ahead?\n\n## Findings\n- a\n\nLooked in: x."), "asks-decision", "an ask in the summary under a label");
	assert.equal(planSignal("**Summary**\n\n- The export drops forked rows.\n- Nothing changed.\n\n## Findings\n- a\n\nLooked in: x."), null, "the same report asking nothing");
	assert.equal(planSignal("Tests pass.\n\n- a\n- b\n\nShould I proceed with the merge?\n\nLooked in: the test log."), null, "a merge confirmation above the closing note");
	// The summary runs to the report's first heading: a plan and its ask above it, an old reply's working notes included.
	assert.equal(planSignal("Plan:\n- a\n- b\n\nShould I go ahead?\n\n### Working notes\nRead the code. Nothing else."), "asks-decision", "an ask above an old reply's heading");
	assert.equal(planSignal("Plan:\n- a\n- b\n\nShould I go ahead?\n\n## Findings\n- x\n\nLooked in: y."), "asks-decision", "an ask above the report");
	assert.equal(planSignal("Done; nothing changed.\n\n## Findings\n- The issue asks: should I go ahead with the rewrite?\n- x\n\nMore detail.\n\nLooked in: y."), null, "a question quoted inside the report is not the summary's");
	assert.equal(planSignal("Should I go ahead with the plan below?\n\n### Working notes\nRead the code. Nothing else."), "asks-decision", "an ask in its first paragraph");
});

test("align's arguments: ops written as JSON text read as the list they mean; anything else is left for the schema check", () => {
	const ops = [{ op: "change_request" }];
	const text = JSON.stringify(ops);
	assert.deepEqual(readAlignArgs({ ops: text }), { ops });
	assert.deepEqual(readAlignArgs({ doc: "al_1", ops: [JSON.stringify(ops[0]), { op: "add" }] }), { doc: "al_1", ops: [ops[0], { op: "add" }] });
	assert.deepEqual(readAlignArgs({ ops: [text] }), { ops }, "a list inside the list");
	assert.deepEqual(readAlignArgs({ ops: ops[0] }), { ops }, "a lone op");
	const fine = { ops };
	assert.equal(readAlignArgs(fine), fine, "a good call is passed through untouched");
	const bad = { ops: "not json" };
	assert.equal(readAlignArgs(bad), bad, "the check refuses it, in its own words");
	assert.deepEqual(readAlignArgs({ ops: ["not json"] }), { ops: ["not json"] });
	for (const other of [null, "x", [1], {}]) assert.deepEqual(readAlignArgs(other), other);
});

test("links: a question names the findings it rests on (basedOn) and the steps it shapes (shapes), checked once the call's ops ran", () => {
	// create: f1/a1 are the create's own first finding and step.
	const linked = { ...CREATE, questions: [{ ...Q("Tool output"), basedOn: ["f2", "f1"], shapes: ["a2"] }, Q("Format")] };
	const { docs } = run([{ ops: [linked] }]);
	const q1 = docs[0]!.questions[0]!;
	assert.deepEqual([q1.basedOn, q1.shapes], [["f2", "f1"], ["a2"]], "kept in the order given");
	assert.equal("basedOn" in docs[0]!.questions[1]! || "shapes" in docs[0]!.questions[1]!, false, "a question with no links has no fields");
	assert.equal("basedOn" in run([{ ops: [{ ...CREATE, questions: [{ ...Q("x"), basedOn: [], shapes: [] }] }] }]).docs[0]!.questions[0]!, false, "[] in a create is none");
	// add: a question may link to a finding a later op of the same call adds.
	const added = run([{ ops: [{ op: "add", questions: [{ ...Q("Later"), basedOn: ["f3"] }] }, { op: "add", findings: ["A third."] }] }], docs).docs[0]!;
	assert.deepEqual(added.questions.at(-1)!.basedOn, ["f3"]);
	// edit_question replaces the list; [] removes it.
	const edited = run([{ ops: [{ op: "edit_question", q: "q1", basedOn: ["f1"] }, { op: "edit_question", q: "q2", shapes: ["a1", "a2"] }] }], docs).docs[0]!;
	assert.deepEqual([edited.questions[0]!.basedOn, edited.questions[0]!.shapes, edited.questions[1]!.shapes], [["f1"], ["a2"], ["a1", "a2"]]);
	const cleared = run([{ ops: [{ op: "edit_question", q: "q1", basedOn: [], shapes: [] }] }], docs).docs[0]!.questions[0]!;
	assert.equal("basedOn" in cleared || "shapes" in cleared, false);
	// get lists them per question.
	assert.match(toMarkdown(docs[0]!), /Recommended: \*\*yes\*\* — because Tool output\n\nBased on: f2, f1 · Shapes: a2\n/);
	assert.doesNotMatch(toMarkdown(edited).split("**q2")[0]!, /Shapes: a1/);
});

test("links: an unknown id, the wrong kind or an id named twice refuses the whole call", () => {
	const { docs } = run([{ ops: [CREATE] }]);
	throwsAlign(() => applyAlignCall([], { ops: [{ ...CREATE, questions: [{ ...Q("x"), basedOn: ["f9"] }] }] }, env), /q1\.basedOn names f9, which al_1 has no finding for \(its findings: f1, f2\)/);
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "edit_question", q: "q2", shapes: ["a7"] }] }, env), /q2\.shapes names a7, which al_1 has no approach step for \(its steps: a1, a2\)/);
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "edit_question", q: "q2", basedOn: ["a1"] }] }, env), /basedOn\[0\] must be a finding id like "f2", not "a1"/);
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "edit_question", q: "q2", shapes: ["q1"] }] }, env), /shapes\[0\] must be an approach step id like "a3", not "q1"/);
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "add", questions: [{ ...Q("x"), basedOn: ["f1", "f1"] }] }] }, env), /basedOn: f1 is named twice/);
	// A link to an item removed earlier in the same call is as unknown as any other.
	throwsAlign(() => applyAlignCall(docs, { ops: [{ op: "remove", ids: ["f1"] }, { op: "edit_question", q: "q1", basedOn: ["f1"] }] }, env), /has no finding for \(its findings: f2\)/);
	// import: the file's questions take the links, checked the same way.
	files["/plans/links.json"] = JSON.stringify({ title: "T", summary: "S.", findings: ["one"], approach: ["step"], questions: [{ ...Q("x"), basedOn: ["f1"], shapes: ["a1"] }] });
	const imported = applyAlignCall([], { ops: [{ op: "import", path: "/plans/links.json" }] }, env).details.doc!;
	assert.deepEqual([imported.questions[0]!.basedOn, imported.questions[0]!.shapes], [["f1"], ["a1"]]);
	files["/plans/bad-links.json"] = JSON.stringify({ title: "T", summary: "S.", questions: [{ ...Q("x"), shapes: ["a1"] }] });
	throwsAlign(() => applyAlignCall([], { ops: [{ op: "import", path: "/plans/bad-links.json" }] }, env), /q1\.shapes names a1, which al_1 has no approach step for \(its steps: none\)/);
	assert.match(ALIGN_FILE_SCHEMA, /"basedOn"\?: \[string \(the findings it rests on: "f1" is the first finding above\)\], "shapes"\?: \[string/);
});

test("links: removing a finding or step drops it from every question's links, and the answer says which", () => {
	const linked = { ...CREATE, questions: [{ ...Q("A"), basedOn: ["f1", "f2"], shapes: ["a1"] }, { ...Q("B"), basedOn: ["f2"] }, Q("C")] };
	const { docs } = run([{ ops: [linked] }]);
	const { docs: after, last } = run([{ ops: [{ op: "remove", ids: ["f2", "a1"] }] }], docs);
	const [a, b, c] = after[0]!.questions;
	assert.deepEqual(a!.basedOn, ["f1"]);
	assert.equal("shapes" in a!, false, "the last link gone removes the list");
	assert.equal("basedOn" in b!, false);
	assert.equal("basedOn" in c!, false);
	assert.match(last.text, /Removed from the questions' links too: q1 \(f2, a1\); q2 \(f2\)\./);
	assert.equal(last.details.line, "−f2 −a1");
	assert.doesNotMatch(run([{ ops: [{ op: "remove", ids: ["x1"] }] }], docs).last.text, /links/, "nothing said when no link was touched");
});

test("links: stored snapshots without them load unchanged; stray stored ids are read as none, never cost the snapshot", () => {
	// An entry written before the fields existed.
	const { last } = run([{ ops: [CREATE] }]);
	const old = JSON.parse(JSON.stringify(last.details)) as AlignDetails;
	assert.deepEqual(normalizeAlignDetails(old), last.details);
	for (const q of normalizeAlignDetails(old)!.doc!.questions) assert.equal("basedOn" in q || "shapes" in q, false);
	// A stored link to an item the document doesn't have, of the wrong kind, twice, or not a list.
	const q0 = old.doc!.questions[0]!;
	const stray = { ...old, doc: { ...old.doc!, questions: [{ ...q0, basedOn: ["f1", "f9", "a1", "f1", 3], shapes: "a1" }, ...old.doc!.questions.slice(1)] } };
	const read = normalizeAlignDetails(stray)!.doc!.questions[0]!;
	assert.deepEqual(read.basedOn, ["f1"]);
	assert.equal("shapes" in read, false);
	const allStray = { ...old, doc: { ...old.doc!, questions: [{ ...q0, basedOn: ["f9"] }, ...old.doc!.questions.slice(1)] } };
	assert.equal("basedOn" in normalizeAlignDetails(allStray)!.doc!.questions[0]!, false);
	// The fold of the older session's recording still reads as before.
	const lines = readFileSync(new URL("./tests/align-old-ops.jsonl", import.meta.url), "utf8").trim().split("\n").map((l) => JSON.parse(l));
	for (const doc of foldAlignments(lines).docs) for (const q of doc.questions) assert.equal("basedOn" in q || "shapes" in q, false);
});

// An answer other than the recommendation, on a question that shapes steps the call left alone: one closing paragraph names them.
const SHAPED = {
	...CREATE,
	approach: ["Add a route.", "Stream the JSONL.", "Zip it."],
	questions: [
		{ ...Q("Tool output", "Collapsed"), options: [{ label: "Full", tradeoff: "complete" }, { label: "Collapsed", tradeoff: "smaller" }], shapes: ["a1"] },
		{ ...Q("Format", "plain JSONL"), shapes: ["a2", "a3"] },
		Q("Zip", "no"),
	],
};
const DECIDED_OTHER = /other than your recommendation/;
const shapedDocs = () => run([{ ops: [SHAPED] }]).docs;
const answer = (ops: unknown[]) => applyAlignCall(shapedDocs(), { ops }, env);

test("decide reminder: the recommended option by letter, label or bold, the recommendation's words, accept and accept_all say nothing", () => {
	for (const decision of ["1b", "b", "**b**", "q1 b", "(b)", "option b", "b — Collapsed", "b: Collapsed", "1b — Collapsed", "Collapsed", "**Collapsed**", "Collapsed.", "collapsed (b)", "your rec", "your recommendation", "the recommendation", "take your rec", "go with your recommendation"]) {
		assert.doesNotMatch(answer([{ op: "decide", q: "q1", decision }]).text, DECIDED_OTHER, decision);
	}
	assert.doesNotMatch(answer([{ op: "decide", q: "q2", decision: "plain JSONL" }]).text, DECIDED_OTHER, "the choice itself, no options");
	assert.doesNotMatch(answer([{ op: "accept", qs: ["q1", "q2"] }]).text, DECIDED_OTHER);
	assert.doesNotMatch(answer([{ op: "accept_all" }]).text, DECIDED_OTHER);
});

test("decide reminder: another listed option, or the user's own words, names the question and the steps it shapes", () => {
	for (const decision of ["1a", "a", "a — Full", "Full", "Collapsed, but expand failed calls", "b, except errors", "your rec but keep errors full", "b — Full"]) {
		const out = answer([{ op: "decide", q: "q1", decision }]);
		assert.ok(
			out.text.endsWith(
				"\n\nDecided other than your recommendation, and shaping steps this call did not edit: q1 (a1). Rewrite with edit each step an answer changes; leave one that still fits. Don't reopen or re-ask the question.",
			),
			`${decision}: ${out.text}`,
		);
		assert.equal(out.details.line, "q1 decided", "the change line is as before");
	}
	assert.match(answer([{ op: "decide", q: "q2", decision: "Parquet, zstd" }]).text, /did not edit: q2 \(a2, a3\)\./);
	assert.match(answer([{ op: "decide", q: "q1", decision: "a different table per user" }]).text, /did not edit: q1 \(a1\)\./, "a leading English 'a' is not option a");
	// Another option's label that the recommended one starts with is that other option.
	const prefixed = { ...SHAPED, questions: [{ ...Q("Tool output", "Full table"), options: [{ label: "Full", tradeoff: "x" }, { label: "Full table", tradeoff: "y" }], shapes: ["a1"] }] };
	const prefixedDocs = run([{ ops: [prefixed] }]).docs;
	assert.match(applyAlignCall(prefixedDocs, { ops: [{ op: "decide", q: "q1", decision: "Full" }] }, env).text, /did not edit: q1 \(a1\)\./);
	assert.doesNotMatch(applyAlignCall(prefixedDocs, { ops: [{ op: "decide", q: "q1", decision: "b — Full table" }] }, env).text, DECIDED_OTHER);
});

test("decide reminder: silent when the call edits a step the answer shapes, or the question shapes none", () => {
	assert.doesNotMatch(answer([{ op: "decide", q: "q2", decision: "Parquet" }, { op: "edit", id: "a3", text: "Write Parquet." }]).text, DECIDED_OTHER);
	assert.doesNotMatch(answer([{ op: "edit", id: "a1", text: "Show it all." }, { op: "decide", q: "q1", decision: "Full" }]).text, DECIDED_OTHER);
	assert.doesNotMatch(answer([{ op: "decide", q: "q3", decision: "yes, gzip it" }]).text, DECIDED_OTHER);
});

test("decide reminder: several questions in one paragraph; a step removed in the same call is not named", () => {
	const both = answer([{ op: "decide", q: "q1", decision: "Full" }, { op: "decide", q: "q2", decision: "Parquet" }]).text;
	assert.equal(both.split("other than your recommendation").length, 2, "one paragraph");
	assert.match(both, /did not edit: q1 \(a1\); q2 \(a2, a3\)\./);
	assert.match(answer([{ op: "decide", q: "q2", decision: "Parquet" }, { op: "remove", ids: ["a3"] }]).text, /did not edit: q2 \(a2\)\./);
	const gone = answer([{ op: "decide", q: "q1", decision: "Full" }, { op: "remove", ids: ["a1"] }]).text;
	assert.match(gone, /Removed from the questions' links too: q1 \(a1\)\./);
	assert.doesNotMatch(gone, DECIDED_OTHER);
});

// ── The plan a chat hands its workers (§chat.alignment/worker-handoff) ──────────────────────────────

/** A decided alignment, implementing, with every field a document can hold: what a worker's plan is cut from. */
const PLAN_ENV: AlignEnv = { ...env, visuals: true, style: "pm" };
function implementing(): AlignDocument[] {
	const out = applyAlignCall(
		[],
		{
			ops: [
				{
					op: "create",
					title: "Session export",
					summary: "Let the user download a session as a file.",
					findings: ["The exporter lives in server/export.ts."],
					approach: ["Add a route beside settings.", "Stream the JSONL."],
					rejected: [{ option: "Client-side export", why: "too slow for big sessions" }],
					technical: ["Reuse `streamJsonl` from server/export.ts."],
					questions: [
						{
							topic: "Tool output",
							ask: "How much tool output?",
							recommendation: { choice: "Collapsed", why: "smaller by default" },
							context: "Tool output is most of the bytes.",
							options: [{ label: "Collapsed", tradeoff: "smaller" }, { label: "Full", tradeoff: "complete" }],
							visual: { kind: "flow", source: "a -> b" },
							basedOn: ["f1"],
							shapes: ["a1"],
						},
						Q("Format", "plain JSONL"),
						Q("Zip", "no"),
					],
					visual: { kind: "flow", source: "chat -> file" },
				},
				{ op: "decide", q: "q1", decision: "Show it all by default" },
				{ op: "accept_all" },
				{ op: "status", to: "implementing" },
			],
		},
		PLAN_ENV,
	);
	return out.details.doc ? [out.details.doc] : [];
}

test("workerCardText: the title, summary, each decided question with its decision, the steps, the technical notes, the findings and what was turned down — and nothing written to choose with", () => {
	const docs = implementing();
	const text = workerCardText(docs);
	assert.equal(
		text,
		[
			"# The plan this chat is implementing",
			"",
			"The chat agreed this plan with the user, and it is settled: build to it. Your brief wins where it and the plan disagree; follow the brief, and say in your report which part of the plan you left out, because the chat decides.",
			"",
			'## al_1 "Session export"',
			"Let the user download a session as a file.",
			"Decided with the user:",
			"- q1 Tool output: Show it all by default",
			"- q2 Format: plain JSONL",
			"- q3 Zip: no",
			"Steps:",
			"- a1 Add a route beside settings.",
			"- a2 Stream the JSONL.",
			"Technical notes:",
			"- t1 Reuse `streamJsonl` from server/export.ts.",
			"Findings:",
			"- f1 The exporter lives in server/export.ts.",
			"Turned down: do not build these:",
			"- x1 Turned down: Client-side export. Why: too slow for big sessions",
		].join("\n"),
	);
	// Every exclusion a reader could act on wrongly: the options and their trade-offs, the recommendation's why,
	// the drawings, the links and the ask.
	for (const gone of ["Collapsed", "Full", "smaller", "complete", "smaller by default", "a -> b", "chat -> file", "How much tool output?", "Tool output is most of the bytes", "because Format", "basedOn", "shapes"])
		assert.ok(!text.includes(gone), `the slice never carries ${gone}`);
});

test("workerCardText: only an implementing alignment qualifies automatically; a plan the chat names by id attaches as reference only, and a dropped one never does", () => {
	const create = run([{ ops: [{ op: "create", title: "Import", summary: "Import a file.", rejected: [{ option: "Manual upload", why: "slow" }], questions: [{ ...Q("Format", "CSV"), options: [{ label: "CSV", tradeoff: "plain" }] }] }] }]).docs;
	assert.equal(alignStatus(create[0]!), "aligning");
	assert.equal(workerCardText(create), undefined, "aligning: nothing on its own");
	const namedAligning = workerCardText(create, ["al_1"])!;
	assert.ok(namedAligning.startsWith(`${NAMED_CARD_HEADING}\n\n${NAMED_CARD_OPENING}`), namedAligning);
	assert.match(namedAligning, /Open \(not decided\):/);
	assert.match(namedAligning, /- q1 Format: open \(not decided\)/);
	assert.match(namedAligning, /- x1 Turned down: Manual upload\. Why: slow/);
	assert.ok(!namedAligning.includes("CSV"), "even a named reference never carries the options");
	const confirmed = run([{ ops: [{ op: "decide", q: "q1", decision: "CSV" }] }], create).docs;
	assert.equal(alignStatus(confirmed[0]!), "confirmed");
	assert.equal(workerCardText(confirmed), undefined, "confirmed: nothing on its own");
	const namedConfirmed = workerCardText(confirmed, ["al_1"])!;
	assert.ok(namedConfirmed.includes('- q1 Format: CSV'));
	assert.ok(namedConfirmed.includes("Turned down: do not build these"));
	const done = run([{ ops: [{ op: "status", to: "implementing" }, { op: "status", to: "done" }] }], confirmed).docs;
	assert.equal(alignStatus(done[0]!), "done");
	assert.equal(workerCardText(done), undefined, "done: nothing");
	const dropped = run([{ ops: [{ op: "drop_alignment", reason: "not doing it" }] }], confirmed).docs;
	assert.equal(alignStatus(dropped[0]!), "dropped");
	assert.equal(workerCardText(dropped), undefined, "dropped: nothing, even named");
	assert.equal(workerCardText(dropped, ["al_1"]), undefined, "a dropped plan is never handed over");
	assert.equal(workerCardText([]), undefined, "no alignments at all");
});

test("workerCardText: the one last touched leads, and a fourth is named by id and title rather than dropped", () => {
	let docs = run(["One", "Two", "Three", "Four"].map((title) => ({ ops: [{ op: "create", title, summary: `${title} summary.`, questions: [Q(`${title} question`)] }] }))).docs;
	for (const id of ["al_1", "al_2", "al_3", "al_4"]) docs = run([{ doc: id, ops: [{ op: "accept_all" }, { op: "status", to: "implementing" }] }], docs).docs;
	const text = workerCardText(docs)!;
	assert.equal(ALIGN_CARD_MAX, 3);
	assert.equal(text.split("## al_").length - 1, 3, "three in full");
	assert.ok(!text.includes('## al_1 "One"'), "the one touched first is the one left out of the full cards");
	assert.match(text, /Also being implemented, and not repeated here: al_1 "One"\. Ask the chat for one of them if your work needs it\.$/, "named by id and title in one closing line, so no plan is silently dropped");
	const leads = ["al_4", "al_3", "al_2"].map((id) => text.indexOf(`## ${id} "`));
	assert.ok(leads.every((at) => at > 0), "the three newest are the cards");
	assert.deepEqual([...leads].sort((a, b) => a - b), leads, "last touched first");
	assert.equal(text.split("Also being implemented").length - 1, 1, "one line, never one per left-out plan");
});

test("workerCardPlan: the alignment that leads the card (implementing first, else one named by id), and nothing when there is none", () => {
	assert.deepEqual(workerCardPlan(implementing()), { id: "al_1", title: "Session export" });
	const confirmed = run([{ ops: [{ op: "create", title: "Import", summary: "s", questions: [Q("Format")] }] }]).docs;
	assert.equal(workerCardPlan(confirmed), undefined, "confirmed only, not named: no mark");
	assert.deepEqual(workerCardPlan(confirmed, ["al_1"]), { id: "al_1", title: "Import" }, "named by id: its mark");
	assert.equal(workerCardPlan([]), undefined);
});

// ── The coordinator's whole card (§chat.alignment/coordinator-card) ─────────────────────────────────

/** A small card with every field a record holds: decisions of each basis, history, dropped question, review, drawings. */
function richCard(): AlignDocument[] {
	const reviewEnv: AlignEnv = {
		...env,
		visuals: true,
		review: {
			reviewer: () => ({ use: { backend: "pi", model: "reviewer-model", effort: "high" }, via: "primary", retry: null }),
			startText: () => "started",
		},
	};
	let docs: AlignDocument[] = [];
	const apply = (ops: unknown[]) => {
		const out = applyAlignCall(docs, { ops }, reviewEnv);
		if (out.details.doc) docs = [out.details.doc];
		return out;
	};
	apply([{ op: "create", title: "Archive toggle", summary: "Show or hide archived chats.", findings: ["Archived chats are already sent."], approach: ["Add a header toggle.", "Filter the list."], rejected: [{ option: "A separate Archive page", why: "the user wants one list" }], technical: ["Filter in the browser."], visual: { kind: "flow", source: "list -> filter" }, questions: [
		{ topic: "Where the toggle sits", ask: "Where should it go?", context: "The list head is always visible.", recommendation: { choice: "In Settings", why: "fewer controls" }, options: [{ label: "In the header", tradeoff: "always in view" }, { label: "In Settings", tradeoff: "out of sight" }], spec: "§app.chat-list/archive", basedOn: ["f1"], shapes: ["a1"], visual: { kind: "wireframe", source: "btn" } },
		{ topic: "What it remembers", ask: "Survive a reload?", recommendation: { choice: "Per browser", why: "survives a reload" }, options: [{ label: "Per browser", tradeoff: "survives reload" }, { label: "Reset", tradeoff: "simplest" }] },
		{ topic: "Bulk restore", ask: "Restore several at once?", recommendation: { choice: "Checkboxes", why: "the user picks" }, options: [{ label: "Checkboxes", tradeoff: "more to build" }, { label: "Restore all", tradeoff: "no choice" }] },
		{ topic: "Keyboard shortcut", ask: "Which key?", recommendation: { choice: "Ctrl+K", why: "quick" }, options: [{ label: "Ctrl+K", tradeoff: "quick" }, { label: "Ctrl+Shift+K", tradeoff: "safer" }] },
	] }]);
	apply([{ op: "decide", q: "q1", decision: "In the header", basis: "stated", by: "user", reason: "Always in view.", reasonBy: "user" }]);
	apply([{ op: "accept", qs: ["q2"] }]);
	apply([{ op: "drop_question", q: "q3", reason: "not now" }]);
	apply([{ op: "decide", q: "q4", decision: "Ctrl+K", basis: "stated", by: "user" }]);
	apply([{ op: "reopen", q: "q4" }]);
	apply([{ op: "decide", q: "q4", decision: "None of them", basis: "automatic", rule: "no shortcut fits", reason: "Avoid clashes." }]);
	apply([{ op: "review", phase: "plan", state: "running", reason: "check the toggle" }]);
	apply([{ op: "review", phase: "plan", state: "blocking", reason: "1 blocking", blockers: [{ title: "State is lost on reload", check: "reload the list" }] }]);
	apply([{ op: "close_blocker", phase: "plan", id: "b1", by: "check", evidence: "the reload test passes" }]);
	apply([{ op: "status", to: "implementing" }]);
	apply([{ op: "review", phase: "diff", state: "running", reason: "check the filter" }]);
	apply([{ op: "review", phase: "diff", state: "clear", reason: "no blocking issues", model: "pi · reviewer-model · high" }]);
	return docs;
}

test("coordinatorCardText: the T6 opening and a whole card with every field labelled, decision first, nothing unpicked reading as a decision", () => {
	const docs = richCard();
	const text = coordinatorCardText(docs)!;
	assert.ok(text.startsWith(`# The plan this chat is implementing\n\n${COORDINATOR_CARD_OPENING}`), text.slice(0, 1200));
	assert.match(text, /^## al_1 "Archive toggle"$/m);
	assert.match(text, /^Show or hide archived chats\.$/m);
	assert.match(text, /^Status: implementing · all 3 decided · v\d+(?: · [A-Za-z ]+ style)? · created 2026-09-28 · last changed 2026-09-28$/m);
	assert.ok(text.includes("Drawing of the plan (context; a decision wins over it):"));
	assert.ok(text.includes("```vis flow"));
	assert.ok(text.includes("- q1 Where the toggle sits. Decided: In the header"), "decision first in the question");
	assert.match(text, /Basis: stated by the user\. Decided by: the user\. Recorded by: the chat(?: \(\S+\))?, 2026-09-28\. Decision dec_[0-9a-f-]+, about §app\.chat-list\/archive\. Reason given: Always in view\. \(by the user\)\./);
	assert.ok(text.includes("Asked: Where should it go?"));
	assert.ok(text.includes("Context: The list head is always visible."));
	assert.ok(text.includes("Promise this question names: §app.chat-list/archive"));
	assert.ok(text.includes("Options offered (none is open; the question is decided): a. In the header (always in view); b. In Settings (out of sight). Taken: a"));
	assert.ok(text.includes("Recommended before the decision (not a decision): In Settings: fewer controls"));
	assert.ok(text.includes("The proposal as recorded with the decision (not a decision): In Settings: fewer controls"));
	assert.ok(text.includes("Rests on findings: f1. Shapes steps: a1"));
	assert.ok(text.includes("Drawing for this question (context; the decision wins over it):"));
	assert.ok(text.includes("```vis wireframe"));
	// Accepted recommendation and automatic rule: never guessed as a decision option.
	const q2 = text.slice(text.indexOf("- q2 "), text.indexOf("- q4 "));
	assert.match(q2, /Basis: the user accepted the recommendation\./);
	assert.ok(!q2.includes("Decided by:"), "no decider recorded: no claim");
	assert.ok(q2.includes("Taken: a"), "the accepted recommendation names option a");
	assert.ok(text.includes("Decision dec_"), "and is recorded with its id");
	const q4 = text.slice(text.indexOf("- q4 "), text.indexOf("### Steps"));
	assert.ok(q4.includes("Taken: not recorded; the decision above is what counts"), "a decision naming no option never guesses a letter");
	assert.match(text, /Basis: automatic, by a rule: no shortcut fits\..*Reason given: Avoid clashes\./);
	assert.ok(text.includes("Earlier answers, replaced and void: dec_"), "the replaced answer stays, marked void");
	assert.ok(text.includes("Ctrl+K (stated by the user, 2026-09-28)"));
	// Sections after the questions.
	assert.ok(text.includes("### Steps\n- a1 Add a header toggle.\n- a2 Filter the list."));
	assert.ok(text.includes("### Technical notes\n- t1 Filter in the browser."));
	assert.ok(text.includes("### Findings\n- f1 Archived chats are already sent."));
	assert.ok(text.includes("### Turned down: do not build these\n- x1 Turned down: A separate Archive page. Why: the user wants one list"));
	// Dropped questions last, marked void, with their facts and their own labels.
	const droppedAt = text.indexOf("### Dropped questions: not part of this plan");
	assert.ok(droppedAt > text.indexOf("### Turned down"));
	assert.ok(text.includes("- q3 Dropped 2026-09-28: Bulk restore. Why dropped: not now. Any answer below is void."));
	const dropped = text.slice(droppedAt);
	assert.ok(dropped.includes("Options offered: a. Checkboxes (more to build); b. Restore all (no choice)"));
	assert.ok(dropped.includes("Recommended then (not a decision): Checkboxes: the user picks"));
	assert.ok(!dropped.includes("Decided:"), "a dropped question never reads as decided");
	// Reviews: verdict line, reviewer and date, closed blocker with check and evidence.
	const review = text.slice(text.indexOf("### Review (findings, not decisions; the chat settles the open ones)"));
	assert.ok(review.includes("- Plan review: 1 blocking (0 open) (pi · reviewer-model · high, 2026-09-28)"), review);
	assert.ok(review.includes("- Closed 2026-09-28: b1 State is lost on reload. Check: reload the list. Closed by its check passing: the reload test passes"));
	assert.ok(review.includes("- Implementation review: no blocking issues (pi · reviewer-model · high, 2026-09-28)"));
	// Left out: the id counters are bookkeeping no screen shows.
	assert.ok(!/next\b|"f":\d|"q":\d/.test(text));
});

test("coordinatorCardText: an open question is labelled open, a plan named by id attaches as reference only under its own heading and opening, and toMarkdown is unchanged", () => {
	const open = run([{ ops: [{ op: "create", title: "Draft plan", summary: "Not settled.", questions: [{ ...Q("Scope", "small"), options: [{ label: "small", tradeoff: "quick" }, { label: "big", tradeoff: "complete" }] }] }] }]).docs;
	assert.equal(coordinatorCardText(open), undefined, "nothing implementing and not named: nothing");
	assert.ok(coordinatorCardText(open, ["al_9"]) === undefined, "an unknown id attaches nothing");
	const named = coordinatorCardText(open, ["al_1"])!;
	assert.ok(named.startsWith(`${NAMED_CARD_HEADING}\n\n${NAMED_CARD_OPENING}`), named);
	assert.ok(named.includes("A question marked open is not decided."));
	assert.ok(named.includes("- q1 Scope. Open: not decided."));
	assert.ok(!named.includes("- q1 Scope. Decided:"), "open never reads as decided");
	assert.ok(named.includes("Options offered (the question is open; not decided): a. small (quick); b. big (complete)"));
	// toMarkdown keeps its own output shape byte for byte beside the sibling renderer.
	const md = toMarkdown(open[0]!);
	assert.ok(md.startsWith("## al_1: Draft plan"));
	assert.ok(md.includes("**q1 · Scope** (open)"));
	assert.ok(!md.includes("Open (not decided)"));
});

test("workerCardHeldText: a coordinated team's member is handed the coordinator's name, never the slice; a named reference only gets the reference line", () => {
	const held = workerCardHeldText("coordinator");
	assert.equal(held, "The plan this team builds to is held by its coordinator, coordinator: ask it for the part your work needs, and say in your report anything the plan and your brief disagree on.");
	assert.ok(!held.includes("# The plan this chat is implementing"), "not the slice");
	const ref = workerCardReferenceHeldText("coordinator");
	assert.equal(ref, "The chat named a plan for this team, for reference only and not to build from. Its coordinator, coordinator, holds it: ask it for the part your work needs.");
	assert.ok(!ref.includes("builds to"), "never the builds-to line");
	assert.equal(workerCardIsReferenceOnly(`${NAMED_CARD_HEADING}\n\n${NAMED_CARD_OPENING}`), true);
	assert.equal(workerCardIsReferenceOnly(`# The plan this chat is implementing\n\n...\n\n${NAMED_CARD_HEADING}`), false);
	assert.equal(workerCardIsReferenceOnly(undefined), false);
});
