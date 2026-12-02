/**
 * The `align` tool: its model-facing description and parameter schema, and the execute that
 * applies a call to the branch's alignments (align.ts `applyAlignCall`) and returns the touched
 * document's snapshot as the result's `details`. The host (Sova's mode engine) owns the state and when the
 * tool is in the loadout (only while the align minor mode is on).
 */
import { StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type, type TSchema } from "typebox";
import { ALIGN_FILE_MAX_BYTES, readAlignFile } from "./align-file.ts";
import { renderAlignCall, renderAlignResult } from "./align-ui.ts";
import { ALIGN_TRIGGER_SHARED } from "./minor.ts";
import {
	ALIGN_ANSWERS,
	ALIGN_EXAMPLES,
	ALIGN_GUIDE_OP,
	ALIGN_INTRO,
	ALIGN_MARK,
	ALIGN_REVIEW_ASKED,
	ALIGN_REVIEW_HOW_TO,
	ALIGN_REVIEW_PHASE_HOW_TO,
	ALIGN_REVIEW_RULE_LINE,
	alignCompactDescription,
	alignGuideText,
	alignRefusalRules,
	alignReviewHowTo,
	alignSlimOps,
} from "./align-slim.ts";
import { foldToolNames, type SlimTools } from "./slim-tools.ts";
import {
	ALIGN_BLOCKER_CLOSES,
	alignFileSchema,
	ALIGN_OP_FIELDS,
	ALIGN_OPS,
	ALIGN_REVIEW_OPS,
	ALIGN_REVIEW_STATES,
	ALIGN_TOOL,
	ALIGN_VISUAL_FIELDS,
	ALIGN_VISUALS_MAX,
	AlignError,
	applyAlignCall,
	type AlignDetails,
	type AlignDocument,
	type AlignOpName,
	type AlignReviewEnv,
	type AlignReviewerSlot,
	type AlignReviewPhase,
} from "./align.ts";

export interface AlignToolHost {
	/** The branch's alignments now. */
	docs(): readonly AlignDocument[];
	/** A call changed a document: the host keeps the new snapshot and refreshes its UI. */
	changed(doc: AlignDocument): void;
	/** The session's target while its tools run remotely (the remote extension's announcement). */
	remoteTarget(): string | undefined;
	/** The review ops' environment, only while the `adversarial-review` flag is on; undefined otherwise. */
	review?(): AlignReviewEnv | undefined;
	/** The writing style now (§chat.alignment/style), recorded on each document a call changes. */
	style?(): "default" | "simplified" | "pm";
	/** Whether the spec minor mode is on now: a go-ahead then is also the spec's Agree step. */
	specOn?(): boolean;
	/** The spec writing procedure, once per session: its text when the session hasn't been told it yet, else undefined. */
	specProcedure?(): Promise<string | undefined>;
}

/**
 * Appended to the result text (never `details`) of the call that sets an alignment implementing while
 * the spec minor mode is on: agreeing in align and changing the spec are one act. `$core` is the spec
 * block's trusted-tools prefix, which is in context whenever spec is on.
 */
export function alignSpecAgreeText(docId: string): string {
	return `Spec mode is on too, so this go-ahead is the Agree step. Before building, write each decision of ${docId} that changes behavior as a promise in a spec draft (a new claim, or the claim it changes), then run \`node "$core/sova-spec-draft.mjs" agree <draft> --id '<§id>' --by <who gave the go-ahead> --verification "${docId} go-ahead" --root <project root> --json --write\`. For records that map no code, \`agree\` records doc-only evidence; they become official when the branch lands. A changed claim that maps code keeps its new \`agreed\` in the draft and lands with the build. The build updates those same records. Skip this when no decision changes behavior.`;
}

/** Which form of the tool is registered: the review ops, and the visual fields (§chat.alignment/visuals). */
export interface AlignToolForm {
	review?: boolean;
	visual?: boolean;
	/** The Slim tools form (slim-tools.ts); absent or `off`: today's tool, byte for byte. */
	slim?: SlimTools;
}

export const ALIGN_TOOL_DESCRIPTION = `${ALIGN_INTRO}

${ALIGN_TRIGGER_SHARED} ${ALIGN_MARK}

A call applies its ops in order to ONE alignment, atomically: if any op is invalid nothing changes and the error says why. To change an existing alignment pass doc ("al_2"); it is required while more than one is open. Each op takes only the fields its schema lists. The result lists the alignment's open questions.

${ALIGN_ANSWERS}

${ALIGN_EXAMPLES}`;

export const ALIGN_TOOL_GUIDELINES = [
	`While the align minor mode is on: ${ALIGN_TRIGGER_SHARED} The mark is align change_request; answer any other prompt in chat.`,
	"While the align minor mode is on, record every alignment (a plan, open questions, decisions the user must make) with the align tool — never as reply text or a numbered list in prose; the user reads the alignment card, so keep the reply to a sentence or two.",
	"Record the user's answers by question id (\"3a\" is q3's option a: decide it with that option's label): decide the ones they answered, in their words; accept only the ones they told you to take your recommendation on (accept_all only when they said it for every open question); leave the rest open. Change an alignment only with ops; never create it again.",
	"Set status implementing before building, never while a question is open, and done when finished and verified; use exempt with a reason for a work request that needs no alignment.",
];

export const ALIGN_PROMPT_SNIPPET = "Record alignments with the user (plans, open questions, decisions) as structured documents";

// The schema: one branch per op, its fields exactly ALIGN_OP_FIELDS (required ones required), so a
// provider's own schema check already names a missing or unknown field.
const S = (description?: string, extra: Record<string, unknown> = {}) => Type.String({ minLength: 1, ...(description ? { description } : {}), ...extra });
const Strict = { additionalProperties: false } as const;

const QID = S('A question id, e.g. "q3".', { pattern: "^q[1-9][0-9]*$" });
const BasedOn = (edit: boolean) =>
	Type.Array(S('A finding id, e.g. "f2".', { pattern: "^f[1-9][0-9]*$" }), {
		description: `The findings this question rests on, by id (in a create, f1 is the first finding listed). Each must exist in the alignment by the end of the call.${edit ? " Replaces the list; [] removes it." : ""}`,
	});
const Shapes = (edit: boolean) =>
	Type.Array(S('An approach step id, e.g. "a3".', { pattern: "^a[1-9][0-9]*$" }), {
		description: `The approach steps the answer to this question shapes, by id (in a create, a1 is the first step listed). Each must exist in the alignment by the end of the call.${edit ? " Replaces the list; [] removes it." : ""}`,
	});
const Option = Type.Object(
	{ label: S("The choice, short."), tradeoff: S('What happens if the user picks this, in one plain line: what they will see, what it costs and what it buys (e.g. "Old rows are deleted for good; the export runs twice as fast").') },
	Strict,
);
const Recommendation = Type.Object(
	{ choice: S("The answer you recommend (one of the options' labels when there are options)."), why: S("Why, in a sentence.") },
	{ ...Strict, description: "Your recommended answer. Required: the user can accept it as is." },
);
const Visual = Type.Object(
	{
		kind: S('The vis kind, e.g. "wireframe", "flow", "state", "steps" (call vis_guide with it first).', { pattern: "^[a-z]+$" }),
		source: S("The drawing's source, exactly what the vis fence's body would be, in the syntax vis_guide returned."),
	},
	{ ...Strict, description: `A drawing on the alignment card, only when it explains faster than words; at most ${ALIGN_VISUALS_MAX} per alignment.` },
);
const questionSchema = (visual: boolean) =>
	Type.Object(
		{
			topic: S('Short label, e.g. "Counter store".'),
			ask: S("The question to the user, one sentence."),
			context: Type.Optional(S("What the user needs to know to answer it (optional).")),
			options: Type.Optional(Type.Array(Option, { description: "The real choices, each with a one-line consequence of picking it (optional)." })),
			recommendation: Recommendation,
			basedOn: Type.Optional(BasedOn(false)),
			shapes: Type.Optional(Shapes(false)),
			...(visual ? { visual: Type.Optional(Visual) } : {}),
		},
		Strict,
	);
const Rejected = Type.Object({ option: S("The alternative you considered."), why: S("Why not.") }, Strict);
const items = (visual: boolean) => ({
	findings: Type.Array(S(), { description: "Facts you established that shape the plan; each becomes fN." }),
	approach: Type.Array(S(), { description: "The plan's steps; each becomes aN. Say which can run at the same time." }),
	rejected: Type.Array(Rejected, { description: "Alternatives you ruled out; each becomes xN." }),
	technical: Type.Array(S(), { description: "Technical notes: the files, code and technical detail the other fields leave out (the writing style says when); each becomes tN." }),
	questions: Type.Array(questionSchema(visual), { description: "Decisions the user must make; each becomes qN." }),
});

/** The visual fields' schemas, on the ops ALIGN_VISUAL_FIELDS names, only with Visuals on. */
const VISUAL_FIELD_SCHEMAS: Record<string, TSchema> = {
	create: Visual,
	edit_question: Type.Union([Visual, Type.Null()], { description: "The question's drawing; null removes it." }),
	edit_doc: Type.Union([Visual, Type.Null()], { description: "The alignment's own drawing, under its summary; null removes it." }),
};

/** Each op's field schemas; which are required comes from ALIGN_OP_FIELDS. */
const opSchemas = (visual: boolean): Record<AlignOpName, { description: string; fields: Record<string, TSchema> }> => ({
	create: {
		description: "Start a new alignment (al_N) from the fields given here.",
		fields: { title: S('Short name of the concern, e.g. "API rate limiting".'), summary: S("One line: what the concern is about."), ...items(visual) },
	},
	import: {
		description: "Start a new alignment from a JSON file a planning worker wrote. Never retype its content.",
		fields: {
			path: S(
				`Absolute path of the JSON file (the worker writes it outside the repo, e.g. under ~/.cache). A regular file up to ${ALIGN_FILE_MAX_BYTES / 1024} KB, holding exactly: ${alignFileSchema(visual)}. Unknown keys are rejected. Refused in a remote session (tools on a target): there, use create with the file's fields.`,
			),
		},
	},
	add: { description: "Append items to the alignment; they get the next free ids. Give at least one list.", fields: items(visual) },
	edit: {
		description: "Replace the text of a finding (fN), an approach step (aN) or a technical note (tN).",
		fields: { id: S('The finding, step or technical note, e.g. "a2".', { pattern: "^[fat][1-9][0-9]*$" }), text: S("Its complete new text (the whole item, not a diff).") },
	},
	edit_question: {
		description: "Change fields of a question; omitted fields stay. Does not decide it.",
		fields: {
			q: QID,
			topic: S(),
			ask: S(),
			context: Type.String({ description: 'New context; "" removes it.' }),
			options: Type.Array(Option, { description: "Replaces all options; [] removes them." }),
			recommendation: Recommendation,
			basedOn: BasedOn(true),
			shapes: Shapes(true),
		},
	},
	edit_rejected: {
		description: "Change a rejected alternative (xN).",
		fields: { id: S('e.g. "x1".', { pattern: "^x[1-9][0-9]*$" }), option: S(), why: S("Why it was rejected.") },
	},
	edit_doc: { description: "Change the alignment's title and/or summary.", fields: { title: S(), summary: S() } },
	remove: {
		description: "Delete findings, approach steps, rejected alternatives or technical notes; a removed finding or step leaves every question's links too. Questions are dropped instead (drop_question).",
		fields: { ids: Type.Array(S(undefined, { pattern: "^[faxt][1-9][0-9]*$" }), { description: 'e.g. ["f2", "a4"].', minItems: 1 }) },
	},
	decide: {
		description: "Record the user's own answer to one question, in their words. Only a question the user answered.",
		fields: { q: QID, decision: S('The user\'s answer, e.g. "Yes, backfill existing rows".') },
	},
	accept: {
		description: "The user told you to take your recommendation for exactly these questions. Only those: one they answered is decide, one they didn't mention stays open.",
		fields: { qs: Type.Array(QID, { description: 'Question ids, e.g. ["q1", "q3"].', minItems: 1 }) },
	},
	accept_all: {
		description: 'The user told you to take your recommendation for every question still open ("your recs for all", or a go-ahead while questions are open). Not when they answered or named only some.',
		fields: {},
	},
	reopen: { description: "Make a decided or dropped question open again.", fields: { q: QID } },
	drop_question: { description: "Withdraw one question that no longer applies.", fields: { q: QID, reason: S("Why it no longer applies.") } },
	drop_alignment: { description: "Abandon the whole alignment.", fields: { reason: S("Why it is abandoned.") } },
	status: {
		description: "Move the alignment's lifecycle.",
		fields: {
			to: StringEnum(["implementing", "done", "open"] as const, {
				description:
					'"implementing" when you start building, never while a question is open (each decided, accepted or dropped first, possibly earlier in this call); "done" when the work is finished and verified; "open" to reopen a done or dropped alignment.',
			}),
		},
	},
	exempt: {
		description: "Record that the user's request needs no alignment (a trivial or mechanical change). Must be the only op in its call; no doc.",
		fields: { reason: S("Why no alignment is needed.") },
	},
	change_request: {
		description:
			"Mark this run as a change request: the user's latest prompt is one the align instructions say opens an alignment. Before anything else in the run; alone in its call or before its other ops. Touches no alignment. Never for a prompt that opens none.",
		fields: { note: S("Optional: what was asked, in a few words.") },
	},
	get: { description: "Return the alignment as markdown (every open one when there is no doc).", fields: {} },
	review: {
		description:
			'Adversarial review of this alignment, at most once per phase: state "running" reserves the phase before you spawn the reviewer (the result names the worker and carries its prompt); "skipped" records why you are not reviewing (the phase stays usable); "clear", "blocking" or "incomplete" records the running review\'s verdict.',
		fields: {
			phase: StringEnum(["plan", "diff"] as const, { description: '"plan" right after create or import; "diff" while implementing, once the build and tests pass, before done.' }),
			state: StringEnum(ALIGN_REVIEW_STATES as unknown as ["skipped", "running", "clear", "blocking", "incomplete"], { description: "running (start), skipped, or the verdict: clear (NO BLOCKING), blocking, incomplete." }),
			reason: S("One line: why you review or skip (the rule that hit), or the verdict's summary, e.g. \"1 constraint added\"."),
			model: S('With a verdict only, when the fallback ran instead: "backend · model · effort".'),
			blockers: Type.Array(Type.Object({ title: S("One line: what fails."), check: S("The reviewer's discriminating check: fails now, passes once fixed.") }, Strict), {
				description: "A blocking verdict's blockers (required for the diff phase); each becomes bN.",
				minItems: 1,
			}),
		},
	},
	close_blocker: {
		description: "Close one open blocker of a review. Only with its check passing, concrete counter-evidence, or the user's explicit waiver.",
		fields: {
			phase: StringEnum(["plan", "diff"] as const),
			id: S('The blocker, e.g. "b1".', { pattern: "^b[1-9][0-9]*$" }),
			by: StringEnum(ALIGN_BLOCKER_CLOSES as unknown as ["check", "evidence", "waiver"], { description: "check: its check passes now; evidence: concrete counter-evidence; waiver: the user waived it." }),
			evidence: S("One line: the check's passing result, the counter-evidence, or the user's words."),
		},
	},
});

function opSchema(name: AlignOpName, visual: boolean) {
	const { description, fields } = opSchemas(visual)[name];
	const { required, atLeast } = ALIGN_OP_FIELDS[name];
	const properties: Record<string, TSchema> = { op: Type.Literal(name) };
	for (const [key, schema] of Object.entries(fields)) properties[key] = required.includes(key) ? schema : Type.Optional(schema);
	if (visual) for (const key of ALIGN_VISUAL_FIELDS[name] ?? []) properties[key] = Type.Optional(VISUAL_FIELD_SCHEMAS[name]!);
	// minProperties counts op itself: the required fields, plus atLeast of the optional ones.
	return Type.Object(properties, { ...Strict, description, ...(atLeast ? { minProperties: 1 + required.length + atLeast } : {}) });
}

const parameters = (ops: readonly AlignOpName[], visual = false) =>
	Type.Object(
		{
			doc: Type.Optional(
				S('The alignment to change, e.g. "al_2". Required while more than one alignment is open; omit for create, import, exempt and change_request.', { pattern: "^al_[1-9][0-9]*$" }),
			),
			ops: Type.Array(Type.Union(ops.map((op) => opSchema(op, visual))), { description: "Operations, applied in order. change_request, when given, comes before every other op; create or import comes next (else first) and appears once.", minItems: 1 }),
		},
		Strict,
	);

export const ALIGN_PARAMETERS = parameters(ALIGN_OPS);
/** With the `adversarial-review` flag on: the same schema plus the review ops. */
export const ALIGN_REVIEW_PARAMETERS = parameters([...ALIGN_OPS, ...ALIGN_REVIEW_OPS]);
/** The schema for a form: the review ops with review, the visual fields with Visuals (§chat.alignment/visuals). */
export const alignParameters = (form: AlignToolForm) =>
	form.visual ? parameters(form.review ? [...ALIGN_OPS, ...ALIGN_REVIEW_OPS] : ALIGN_OPS, true) : form.review ? ALIGN_REVIEW_PARAMETERS : ALIGN_PARAMETERS;

/**
 * The Slim tools compact schema (align-slim.ts): ONE flat op object, the op enum plus each field once, every field
 * optional (applyAlignCall's per-op check names a missing or foreign field, atomically), each field's description
 * said once, and the guide op. It says each thing once: the drawing in the align block's Visuals paragraph, the review
 * fields' meaning in the review rule and the running review's result (a refused call carries its op's rules).
 */
export function alignCompactParameters(form: AlignToolForm): TSchema {
	const review = form.review === true;
	const visual = form.visual === true;
	const ops = alignSlimOps({ review, visual }, true);
	// Plain types: applyAlignCall checks every id, non-empty text and object's keys itself, and names what is wrong.
	const L = (description?: string) => Type.String(description ? { description } : {});
	const list = (items: TSchema, description?: string) => Type.Array(items, description ? { description } : {});
	const option = (prose: boolean) =>
		Type.Object({
			label: L(prose ? "The choice, short." : undefined),
			tradeoff: L(prose ? 'What happens if the user picks this, in one plain line: what they will see, what it costs and what it buys (e.g. "Old rows are deleted for good; the export runs twice as fast").' : undefined),
		});
	const recommendation = (prose: boolean) =>
		Type.Object(
			{ choice: L(prose ? "The answer you recommend (an option's label when there are options)." : undefined), why: L(prose ? "Why, in a sentence." : undefined) },
		);
	const drawing = Type.Object({ kind: L(), source: L() });
	const question = Type.Object({
		topic: L("Short label."),
		ask: L("The question to the user, one sentence."),
		context: Type.Optional(L("What the user needs to know to answer it.")),
		options: Type.Optional(list(option(true), "The real choices.")),
		recommendation: recommendation(true),
		basedOn: Type.Optional(list(L(), "Ids of the findings it rests on (in a create, f1 is the first listed).")),
		shapes: Type.Optional(list(L(), "Ids of the approach steps its answer shapes (in a create, a1 is the first listed).")),
		...(visual ? { visual: Type.Optional(drawing) } : {}),
	});
	const fields: Record<string, TSchema> = {
		op: StringEnum(ops as [string, ...string[]], { description: 'The operation; the table says which fields each takes. edit_question replaces the fields it is given ("" or [] removes one) and never decides.' }),
		title: L("Short name of the concern."),
		summary: L("One line: what the concern is about."),
		findings: list(L(), "Facts you established that shape the plan; each becomes fN."),
		approach: list(L(), "The plan's steps; each becomes aN. Say which can run at the same time."),
		rejected: list(Type.Object({ option: L("The alternative you considered."), why: L("Why not.") }), "Alternatives you ruled out; each becomes xN."),
		technical: list(L(), "Technical notes: the files, code and technical detail the other fields leave out (the writing style says when); each becomes tN."),
		questions: list(question, "Decisions the user must make; each becomes qN."),
		path: L("import: the planning worker's JSON file, by absolute path."),
		id: L(`edit: a finding, step or technical note ("a2"); edit_rejected: "x1"${review ? '; close_blocker: "b1"' : ""}.`),
		text: L("edit: the item's whole new text."),
		q: L('A question id, e.g. "q3".'),
		topic: L(),
		ask: L(),
		context: L(),
		options: list(option(false)),
		recommendation: recommendation(false),
		basedOn: list(L()),
		shapes: list(L()),
		option: L(),
		why: L(),
		ids: list(L(), "remove: f/a/x/t ids."),
		decision: L("decide: the user's answer, in their words."),
		qs: list(L(), "accept: question ids."),
		reason: L("Why (drop_question, drop_alignment, exempt), or a review's one line."),
		to: StringEnum(["implementing", "done", "open"] as const, {
			description: 'status: "implementing" (no question open), "done" (finished and verified) or "open" (reopen).',
		}),
		note: L("change_request: what was asked, in a few words."),
	};
	if (visual)
		fields.visual = Type.Union([drawing, Type.Null()], {
			description: "A drawing (the align block's Visuals paragraph). create, edit_doc: the alignment's own; edit_question: the question's; null removes it.",
		});
	if (review) {
		fields.phase = StringEnum(["plan", "diff"] as const);
		fields.state = StringEnum(ALIGN_REVIEW_STATES as unknown as ["skipped", "running", "clear", "blocking", "incomplete"]);
		fields.model = L('review verdict: only when the fallback ran, "backend · model · effort".');
		fields.blockers = list(Type.Object({ title: L(), check: L("Fails now, passes once fixed.") }), "review: a blocking verdict's blockers (required for diff); each becomes bN.");
		fields.by = StringEnum(ALIGN_BLOCKER_CLOSES as unknown as ["check", "evidence", "waiver"]);
		fields.evidence = L();
	}
	fields.about = L("guide: one op's name, for just its rules.");
	const properties: Record<string, TSchema> = {};
	for (const [key, schema] of Object.entries(fields)) properties[key] = key === "op" ? schema : Type.Optional(schema);
	const schema = Type.Object(
		{
			doc: Type.Optional(L()),
			ops: Type.Array(Type.Object(properties, Strict), { minItems: 1 }),
		},
		Strict,
	);
	return schema;
}

/**
 * Appended to the description with the `adversarial-review` flag on (§chat.alignment-review/rules):
 * when to review, how to fold a review, and the guards. Never in the mode prompt.
 */
export const ALIGN_REVIEW_DESCRIPTION = [ALIGN_REVIEW_RULE_LINE, ALIGN_REVIEW_ASKED, ALIGN_REVIEW_HOW_TO, ALIGN_REVIEW_PHASE_HOW_TO.plan, ALIGN_REVIEW_PHASE_HOW_TO.diff].join("\n");

export const ALIGN_REVIEW_GUIDELINE =
	"Adversarial review (align review op): after each create or import, and before done once the build and tests pass, review Complex or risky work (ambiguous, cross-cutting, high-risk, trust boundaries, persistence/migrations/data formats, shared contracts, concurrency/lifecycle, hard to roll back) with the read-only reviewer the op names; otherwise record a skip with a one-line reason. Never set done while a review runs or a blocker is open.";

const parsedJson = (value: unknown): unknown => {
	if (typeof value !== "string") return value;
	try {
		return JSON.parse(value);
	} catch {
		return value;
	}
};

/**
 * The call's arguments before pi's schema check: a model on the Claude Code CLI sometimes writes `ops`, or each op, as
 * JSON text, which would fail the check with "ops.0: must be object" though the call means what it says. Read as JSON;
 * text that isn't JSON is left for the check to refuse. A lone op object is a list of one.
 */
export function readAlignArgs(args: unknown): unknown {
	if (args === null || typeof args !== "object" || Array.isArray(args)) return args;
	const record = args as Record<string, unknown>;
	const read = parsedJson(record.ops);
	const list = Array.isArray(read) ? read.flatMap(parsedJson) : read !== null && typeof read === "object" ? [read] : read;
	const same = Array.isArray(list) && Array.isArray(record.ops) && list.length === record.ops.length && list.every((op, i) => op === (record.ops as unknown[])[i]);
	return same || list === record.ops ? args : { ...record, ops: list };
}

/**
 * Register the tool. `review`: the `adversarial-review` flag's form (the review ops in the schema,
 * the rules in the description and guidelines); without it, exactly the flag-off tool. `visual`: the
 * visual fields of a session started with Visuals on. The host re-registers at session_start whenever
 * its form changes (pi replaces a tool registered again under its name).
 */
export function registerAlignTool(pi: ExtensionAPI, host: AlignToolHost, form: AlignToolForm = {}): void {
	const review = form.review === true;
	const visual = form.visual === true;
	const slim = form.slim ?? "off";
	const shape = { review, visual };
	// The guide op and the refusal's rules: the fold form.
	const lookup = slim === "fold";
	pi.registerTool({
		name: ALIGN_TOOL,
		label: "Align",
		// Alignments are folded from this tool's recorded results, which a call another tool made never has.
		exposure: "model-only",
		description:
			slim === "off" ? (review ? `${ALIGN_TOOL_DESCRIPTION}\n\n${ALIGN_REVIEW_DESCRIPTION}` : ALIGN_TOOL_DESCRIPTION) : alignCompactDescription(shape),
		promptSnippet: ALIGN_PROMPT_SNIPPET,
		// The slim forms carry no guidelines: the trigger and the steps they restated are the align block's, said once.
		...(slim === "off" ? { promptGuidelines: review ? [...ALIGN_TOOL_GUIDELINES, ALIGN_REVIEW_GUIDELINE] : ALIGN_TOOL_GUIDELINES } : {}),
		parameters: slim === "off" ? alignParameters(form) : alignCompactParameters(form),
		prepareArguments: (args: unknown) => readAlignArgs(args) as never,
		// The state is shared: calls in one message apply one after another.
		executionMode: "sequential",
		async execute(_id, params, signal, _update, ctx) {
			signal?.throwIfAborted();
			if (lookup) {
				const guide = guideCall(params);
				if (guide !== undefined) return { content: [{ type: "text" as const, text: alignGuideText(shape, guide.about) }], details: { v: 1, changes: [], line: "" } as AlignDetails };
			}
			try {
				const env = review ? host.review?.() : undefined;
				// Fold's started review also carries the how-to-review paragraphs its description leaves out, naming the
				// helper tools fold has (agent_ops / team_ops).
				const reviewEnv = env && lookup ? { ...env, startText: (d: AlignDocument, phase: AlignReviewPhase, s: AlignReviewerSlot) => foldToolNames(`${env.startText(d, phase, s)}\n\n${alignReviewHowTo(phase)}`) } : env;
				const outcome = applyAlignCall(host.docs(), params, {
					now: new Date().toISOString(),
					readFile: (path) => readAlignFile(ctx.cwd, path, host.remoteTarget()),
					...(reviewEnv ? { review: reviewEnv } : {}),
					...(visual ? { visuals: true } : {}),
					...(host.style ? { style: host.style() } : {}),
				});
				if (outcome.details.doc) host.changed(outcome.details.doc);
				const goAhead = outcome.details.doc && outcome.details.changes.some((c) => c.kind === "status" && c.to === "implementing");
				const agree = goAhead && host.specOn?.();
				// The go-ahead is a moment to hand the writing procedure over, after the Agree step (§tools.spec/writing-on-demand).
				const procedure = agree ? await host.specProcedure?.() : undefined;
				const text = agree ? [outcome.text, alignSpecAgreeText(outcome.details.doc!.id), procedure].filter(Boolean).join("\n\n") : outcome.text;
				return { content: [{ type: "text" as const, text }], details: outcome.details as AlignDetails };
			} catch (error) {
				if (error instanceof AlignError) throw new Error(`${error.message}. Nothing was changed.${lookup ? `\n\n${alignRefusalRules(error.message, shape)}` : ""}`);
				throw error;
			}
		},
		renderCall: (args, theme) => renderAlignCall(args, theme),
		renderResult: (result, options, theme) => renderAlignResult(result, options.expanded, theme),
	});
}

/**
 * A slim form's guide call: `{ops: [{op: "guide", about?}]}`, the op alone in its call (undefined: not a guide call).
 * A guide op beside other ops is refused, so nothing half-applies.
 */
function guideCall(params: unknown): { about?: string } | undefined {
	const ops = (params as { ops?: unknown })?.ops;
	if (!Array.isArray(ops) || !ops.some((o) => (o as { op?: unknown } | null)?.op === ALIGN_GUIDE_OP)) return undefined;
	if (ops.length !== 1) throw new Error(`guide is alone in its call: send the other ops in a call of their own. Nothing was changed.`);
	const about = (ops[0] as { about?: unknown }).about;
	return typeof about === "string" && about.trim() ? { about: about.trim() } : {};
}
