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
}

export const ALIGN_TOOL_DESCRIPTION = `Record alignments with the user: one document per concern (id al_N) with a title, a one-line summary, findings (f1, f2…), approach steps (a1…), rejected alternatives (x1…), technical notes (t1…) and questions for the user (q1…), each question carrying your recommendation. Ids are assigned in order and never change or get reused.

${ALIGN_TRIGGER_SHARED} The mark is {"ops": [{"op": "change_request"}]} (alone, or as the first op of a call). Any other prompt is answered in chat with no align call.

A call applies its ops in order to ONE alignment, atomically: if any op is invalid nothing changes and the error says why. To change an existing alignment pass doc ("al_2"); it is required while more than one is open. Each op takes only the fields its schema lists. The result lists the alignment's open questions.

The user's answers: decide each question they answered, in their words; accept only the questions they told you to take your recommendation on (accept_all only when they said it for every open one); leave every other question open. Never set status implementing while a question is open.

Example: start one.
{"ops": [{"op": "create", "title": "Nightly export", "summary": "Export orders to the warehouse each night.", "findings": ["Orders table has 40M rows"], "approach": ["Add an export job", "Upload to S3"], "questions": [{"topic": "Format", "ask": "CSV or Parquet?", "options": [{"label": "CSV", "tradeoff": "readable, large"}, {"label": "Parquet", "tradeoff": "compact, needs tooling"}], "recommendation": {"choice": "Parquet", "why": "the warehouse reads it natively"}, "basedOn": ["f1"], "shapes": ["a1"]}]}]}

Example: the user replied "q2: weekly is fine; take your rec on q4", and asked to upload to GCS instead. q1 and q3 stay open.
{"doc": "al_3", "ops": [{"op": "decide", "q": "q2", "decision": "Weekly"}, {"op": "accept", "qs": ["q4"]}, {"op": "edit", "id": "a2", "text": "Upload to GCS"}]}`;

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
 * Appended to the description with the `adversarial-review` flag on (§chat.alignment-review/rules):
 * when to review, how to fold a review, and the guards. Never in the mode prompt.
 */
export const ALIGN_REVIEW_DESCRIPTION = `Adversarial review (op review, at most once per phase per alignment). Decide by one rule, at two points: right after create or import (phase plan), and while implementing once the build and tests pass, before done (phase diff). Review when the work is Complex by Delegate's definition — ambiguous, cross-cutting, or high-risk — or touches permissions or trust boundaries, persistence, migrations or data formats, shared or public contracts, concurrency or process lifecycle, or anything hard to roll back. Without Delegate, apply the same definition to your own work. Docs-only, test-only and one-line changes skip. Record every skip: {op: "review", phase, state: "skipped", reason: "<one line>"}.
The user asking for a phase's review (the card's Review Plan or Review Implementation, or /review) starts it, whatever the rule says, unless that phase already ran.
To review: {op: "review", phase, state: "running", reason} first (it reserves the phase; its result names the read-only reviewer worker and carries the filled prompt), then spawn it with agent_spawn exactly as the result says, never with your transcript. The reviewer only reports; you run its checks. Then record its verdict with review (clear, blocking with its blockers, or incomplete).
Plan review: fold the findings into the same alignment with ordinary ops (fix findings, adjust approach steps, rejected items marked "(review)", a question only for a real choice, one finding "Review (plan, <model>): …"), then reply once; no extra approval. Status can't move to implementing while it runs.
Implementation review (phase diff): run each blocker's check to confirm it, send all accepted fixes in ONE batch to whoever implemented (a worker, or yourself), re-run each check, and close each blocker with close_blocker (by check, evidence, or the user's explicit waiver in their words). A blocker that needs a different approach becomes a question, with status back to open. No automatic second review. Status done is refused while a review runs or a blocker is open. If the reviewer can't run, the phase is incomplete: say so in your report and continue.`;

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
	pi.registerTool({
		name: ALIGN_TOOL,
		label: "Align",
		// Alignments are folded from this tool's recorded results, which a call another tool made never has.
		exposure: "model-only",
		description: review ? `${ALIGN_TOOL_DESCRIPTION}\n\n${ALIGN_REVIEW_DESCRIPTION}` : ALIGN_TOOL_DESCRIPTION,
		promptSnippet: ALIGN_PROMPT_SNIPPET,
		promptGuidelines: review ? [...ALIGN_TOOL_GUIDELINES, ALIGN_REVIEW_GUIDELINE] : ALIGN_TOOL_GUIDELINES,
		parameters: alignParameters(form),
		prepareArguments: (args: unknown) => readAlignArgs(args) as never,
		// The state is shared: calls in one message apply one after another.
		executionMode: "sequential",
		async execute(_id, params, signal, _update, ctx) {
			signal?.throwIfAborted();
			try {
				const reviewEnv = review ? host.review?.() : undefined;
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
				if (error instanceof AlignError) throw new Error(`${error.message}. Nothing was changed.`);
				throw error;
			}
		},
		renderCall: (args, theme) => renderAlignCall(args, theme),
		renderResult: (result, options, theme) => renderAlignResult(result, options.expanded, theme),
	});
}
