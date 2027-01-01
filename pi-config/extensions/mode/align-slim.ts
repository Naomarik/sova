/**
 * The align tool's words (align-tool.ts registers it). Pure text over align.ts's op table (node builtins only).
 *
 * The compact tool, the one form every main chat gets: one flat op object, every field described once in the schema,
 * and a short op → fields table in the description (alignCompactDescription); `{"op": "guide"}` returns the full
 * per-op rules (alignGuideText), and a refused call carries its op's rules (alignRefusalRules). applyAlignCall's per-op
 * field check stays the gate, so a refusal is still atomic and names the field.
 *
 * With review it carries, always: the review decision rule, the Complex criteria, the skip record's shape, and that the
 * card's Review Plan / Review Implementation or /review start one (ALIGN_REVIEW_RULE). Only the how-to-review
 * paragraphs (ALIGN_REVIEW_HOW_TO, ALIGN_REVIEW_PHASE_HOW_TO) move into the result of `review` state running.
 */
import { ALIGN_FILE_MAX_BYTES } from "./align-file.ts";
import { ALIGN_OP_FIELDS, ALIGN_OPS, ALIGN_OPTIONS_RULE, ALIGN_REVIEW_OPS, ALIGN_VISUAL_FIELDS, ALIGN_VISUALS_MAX, type AlignOpName, type AlignReviewPhase } from "./align.ts";

/** Which form of the tool: the review ops, and the visual fields. */
export interface AlignSlimForm {
	review: boolean;
	visual: boolean;
}

/** The slim forms' extra op: the full rules, as text; touches no alignment. Never in ALIGN_OPS (applyAlignCall refuses it). */
export const ALIGN_GUIDE_OP = "guide";

// ── The rules' parts ───────────────────────────────────────────────────────────────────────────────────

export const ALIGN_ANSWERS =
	"The user's answers: decide each question they answered (basis stated, no quotes); accept only the questions they told you to take your recommendation on (accept_all only when they said it for every open one); leave every other question open. Never set status implementing while a question is open.";

/** The worked example of a create. */
export const ALIGN_EXAMPLE_CREATE = `Example: start one.
{"ops": [{"op": "create", "title": "Nightly export", "summary": "Export orders to the warehouse each night.", "findings": ["Orders table has 40M rows"], "approach": ["Add an export job", "Upload to S3"], "questions": [{"topic": "Format", "ask": "CSV or Parquet?", "options": [{"label": "CSV", "tradeoff": "readable, large"}, {"label": "Parquet", "tradeoff": "compact, needs tooling"}], "recommendation": {"choice": "Parquet", "why": "the warehouse reads it natively"}, "basedOn": ["f1"], "shapes": ["a1"]}]}]}`;
/** The worked example of recording a user's answers (the one example `fold` always carries). */
export const ALIGN_EXAMPLE_ANSWER = `Example: the user replied "q2: weekly is fine; take your rec on q4", and asked to upload to GCS instead. q1 and q3 stay open.
{"doc": "al_3", "ops": [{"op": "decide", "q": "q2", "decision": "Weekly", "basis": "stated"}, {"op": "accept", "qs": ["q4"]}, {"op": "edit", "id": "a2", "text": "Upload to GCS"}]}`;
export const ALIGN_EXAMPLES = `${ALIGN_EXAMPLE_CREATE}\n\n${ALIGN_EXAMPLE_ANSWER}`;

/** The review decision rule: when to review, the Complex criteria and the skip record (always carried with the review ops). */
export const ALIGN_REVIEW_RULE_LINE = `Adversarial review (op review, at most once per phase per alignment). Decide by one rule, at two points: right after create or import (phase plan), and while implementing once the build and tests pass, before done (phase diff). Review when the work is Complex by Delegate's definition — ambiguous, cross-cutting, or high-risk — or touches permissions or trust boundaries, persistence, migrations or data formats, shared or public contracts, concurrency or process lifecycle, or anything hard to roll back. Without Delegate, apply the same definition to your own work. Docs-only, test-only and one-line changes skip. Record every skip: {op: "review", phase, state: "skipped", reason: "<one line>"}.`;
/** What starts a review whatever the rule says (always carried with the review ops). */
export const ALIGN_REVIEW_ASKED = "The user asking for a phase's review (the card's Review Plan or Review Implementation, or /review) starts it, whatever the rule says, unless that phase already ran.";
/** How to run a review: today in the description; in the slim forms in the result of state running. */
export const ALIGN_REVIEW_HOW_TO = `To review: {op: "review", phase, state: "running", reason} first (it reserves the phase; its result names the read-only reviewer worker and carries the filled prompt), then spawn it with agent_spawn exactly as the result says, never with your transcript. The reviewer only reports; you run its checks. Then record its verdict with review (clear, blocking with its blockers, or incomplete).`;
/** How to fold each phase's review: today in the description; in the slim forms in that phase's running result. */
export const ALIGN_REVIEW_PHASE_HOW_TO: Record<AlignReviewPhase, string> = {
	plan: `Plan review: fold the findings into the same alignment with ordinary ops (fix findings, adjust approach steps, rejected items marked "(review)", a question only for a real choice, one finding "Review (plan, <model>): …"), then reply once; no extra approval. Status can't move to implementing while it runs.`,
	diff: "Implementation review (phase diff): run each blocker's check to confirm it, send all accepted fixes in ONE batch to whoever implemented (a worker, or yourself), re-run each check, and close each blocker with close_blocker (by check, evidence, or the user's explicit waiver in their words). A blocker that needs a different approach becomes a question, with status back to open. No automatic second review. Status done is refused while a review runs or a blocker is open. If the reviewer can't run, the phase is incomplete: say so in your report and continue.",
};

// ── The slim forms ─────────────────────────────────────────────────────────────────────────────────

/** The always-carried review part of a slim form: the rule, what starts one, and where the how-to arrives. */
const ALIGN_REVIEW_START = 'To review, record {op: "review", phase, state: "running", reason} first: it reserves the phase, and its result says how to run the reviewer and fold its verdict.';
export const ALIGN_REVIEW_RULE = `${ALIGN_REVIEW_RULE_LINE}\n${ALIGN_REVIEW_ASKED}\n${ALIGN_REVIEW_START} Never set done while a review runs or a blocker is open.`;
/** `fold`'s always-carried review part: the same, less the done guard (status done's refusal says it). */
export const ALIGN_REVIEW_RULE_FOLD = `${ALIGN_REVIEW_RULE_LINE}\n${ALIGN_REVIEW_ASKED}\n${ALIGN_REVIEW_START}`;

/** What a slim form's `review` state running result adds after the reviewer's start text: the moved how-to paragraphs. */
export function alignReviewHowTo(phase: AlignReviewPhase): string {
	return `How to run this review:\n${ALIGN_REVIEW_HOW_TO}\n${ALIGN_REVIEW_PHASE_HOW_TO[phase]}`;
}

/** The ops a form takes, in table order (the change-request mark first). */
export function alignSlimOps(form: AlignSlimForm, guide: boolean): string[] {
	const ops: string[] = ["change_request", ...ALIGN_OPS.filter((op) => op !== "change_request"), ...(form.review ? ALIGN_REVIEW_OPS : [])];
	return guide ? [...ops, ALIGN_GUIDE_OP] : ops;
}

/** One op's fields as the table writes them: `decide {q, decision}`; `?` optional, `+` give at least one of these. */
export function alignOpFields(op: string, form: AlignSlimForm): string {
	if (op === ALIGN_GUIDE_OP) return `${op} {about?}`;
	const fields = ALIGN_OP_FIELDS[op as AlignOpName];
	const visual = form.visual ? (ALIGN_VISUAL_FIELDS[op as AlignOpName] ?? []) : [];
	const mark = fields.atLeast ? "+" : "?";
	const parts = [...fields.required, ...[...fields.optional, ...visual].map((f) => `${f}${mark}`)];
	return `${op} {${parts.join(", ")}}`;
}

/** Each op's meaning and its own rules, said once (today's per-op schema descriptions, field notes folded in). */
const OP_RULES: Record<string, (form: AlignSlimForm) => string> = {
	change_request: () =>
		'Mark this run as a change request: the user\'s latest prompt is one the align instructions say opens an alignment. Before anything else in the run; alone in its call or before its other ops. Touches no alignment. Never for a prompt that opens none. note: optional, what was asked, in a few words.',
	create: (f) => `Start a new alignment (al_N). title: short name of the concern, e.g. "API rate limiting"; summary: one line, what the concern is about. differences: only on a card of differences from what the user agreed (AGREED.md section 4), the spec draft's name; every question then names its promise in spec. It can't be added or taken off later.${f.visual ? " visual: the alignment's own drawing, under its summary." : ""}`,
	import: () =>
		`Start a new alignment from a JSON file a planning worker wrote. Never retype its content. path: the file's absolute path (the worker writes it outside the repo); a regular file up to ${ALIGN_FILE_MAX_BYTES / 1024} KB holding exactly the alignment file shape the Delegate block quotes. Unknown keys are rejected. Refused in a remote session (tools on a target): there, use create with the file's fields.`,
	add: () => "Append items to the alignment; they get the next free ids. Give at least one list.",
	edit: () => 'Replace the text of a finding (fN), an approach step (aN) or a technical note (tN). text: its complete new text (the whole item, not a diff).',
	edit_question: (f) =>
		`Change fields of a question; omitted fields stay. Does not decide it. context or spec "" removes it; options, basedOn and shapes replace the list, [] removes it. Changing a label the recommendation uses, change the recommendation in the same call.${f.visual ? " visual: the question's drawing; null removes it." : ""}`,
	edit_rejected: () => "Change a rejected alternative (xN): option, why (why it was rejected).",
	edit_doc: (f) => `Change the alignment's title and/or summary.${f.visual ? " visual: the alignment's own drawing, under its summary; null removes it." : ""}`,
	remove: () => 'Delete findings, approach steps, rejected alternatives or technical notes, e.g. ids ["f2", "a4"]; a removed finding or step leaves every question\'s links too. Questions are dropped instead (drop_question).',
	decide: () => 'Record what was decided, not a quote. For the user\'s own answer pass basis "stated", e.g. decision "Backfill existing rows". Reopen first to replace a decision. On a card of differences also outcome: "accept" when the answer lets it stay as built, "change" when it is to be changed.',
	accept: () => 'The user told you to take your recommendation for exactly these questions, e.g. qs ["q1", "q3"]. Only those: one they answered is decide, one they didn\'t mention stays open.',
	accept_all: () => 'The user told you to take your recommendation for every question still open ("your recs for all", or a go-ahead while questions are open). Not when they answered or named only some.',
	reopen: () => "Make a decided or dropped question open again.",
	drop_question: () => "Withdraw one question that no longer applies; reason: why it no longer applies.",
	drop_alignment: () => "Abandon the whole alignment; reason: why it is abandoned.",
	status: () =>
		'Move the alignment\'s lifecycle. to: "implementing" when you start building, never while a question is open (each decided, accepted or dropped first, possibly earlier in this call), except on a card of differences, for the answers the user goes ahead with; "done" when the work is finished and verified; "open" to reopen a done or dropped alignment.',
	fix: () =>
		'On a card of differences only: the change an answer asks for went back to be made. step: "sent"; worker: who has it: the worker\'s ag_NN, or "me" when you make the change; its result can then be recorded as the fix. Only for an answer the user released (every question answered, or status implementing on their go-ahead). That it was made, and what the new review found, are recorded by the fixer and the reviewer (spec_review), never here. It belongs to the question\'s current answer; reopen clears it and starts the next round.',
	exempt: () => "Record that the user's request needs no alignment (a trivial or mechanical change); reason: why. Must be the only op in its call; no doc.",
	get: () => "Return the alignment as markdown (every open one when there is no doc).",
	review: () =>
		'Adversarial review of this alignment, at most once per phase. phase: "plan" right after create or import; "diff" while implementing, once the build and tests pass, before done. state: "running" reserves the phase before you spawn the reviewer (the result names the worker and carries its prompt); "skipped" records why you are not reviewing (the phase stays usable); "clear" (NO BLOCKING), "blocking" or "incomplete" records the running review\'s verdict. reason: one line, why you review or skip (the rule that hit), or the verdict\'s summary, e.g. "1 constraint added". model: with a verdict only, when the fallback ran instead: "backend · model · effort". blockers: a blocking verdict\'s blockers (required for the diff phase), each {title: one line, what fails; check: the reviewer\'s discriminating check, fails now, passes once fixed}; each becomes bN.',
	close_blocker: () =>
		'Close one open blocker of a review (id, e.g. "b1"). Only with its check passing, concrete counter-evidence, or the user\'s explicit waiver. by: check (its check passes now), evidence (concrete counter-evidence) or waiver (the user waived it); evidence: one line, the check\'s passing result, the counter-evidence, or the user\'s words.',
	guide: () => "Return these rules as text (about: one op's name for just its rules). Alone in its call; touches no alignment.",
};

/** The item lists and a question's fields, said once. */
function fieldRules(form: AlignSlimForm): string {
	const visual = form.visual
		? `\n- visual {kind, source}: a drawing on the alignment card, only when it explains faster than words; at most ${ALIGN_VISUALS_MAX} per alignment. kind: the vis kind, e.g. "wireframe", "flow", "state", "steps" (call vis_guide with it first); source: the drawing's source, exactly what the vis fence's body would be, in the syntax vis_guide returned.`
		: "";
	return `Fields:
- findings: facts you established that shape the plan; each becomes fN. approach: the plan's steps, saying which can run at the same time; each becomes aN. rejected: alternatives you ruled out, each {option, why}; each becomes xN. technical: technical notes, the files, code and technical detail the other fields leave out (the writing style says when); each becomes tN. questions: decisions the user must make; each becomes qN.
- A question: {topic, ask, context?, options?, recommendation, basedOn?, shapes?, spec?, finding?${form.visual ? ", visual?" : ""}}. topic: short label, e.g. "Counter store". ask: the question to the user, one sentence. context: what the user needs to know to answer it. options: the real choices, each {label, tradeoff}: label is the choice, short; tradeoff is what happens if the user picks this, in one plain line: what they will see, what it costs and what it buys (e.g. "Old rows are deleted for good; the export runs twice as fast"). recommendation {choice, why}, required (the user can accept it as is): choice is the answer you recommend; why, in a sentence. The rule: ${ALIGN_OPTIONS_RULE}. basedOn: the findings this question rests on, by id; shapes: the approach steps its answer shapes, by id (in a create, f1 and a1 are the first finding and step listed); each must exist in the alignment by the end of the call. spec: the promise's §id when known. Only on a card of differences (create's differences): finding, the recorded difference it asks about (find_…), and on each option outcome, "accept" (it stays as built) or "change" (it is changed to what was agreed), at least one of each.${visual}`;
}

/** One op's rule line: its fields, then its meaning. */
function opRule(op: string, form: AlignSlimForm): string {
	return `- ${alignOpFields(op, form)}: ${OP_RULES[op]!(form)}`;
}

/** The call's shape and the op order rule, said once. */
const CALL_RULES = `A call is {doc?, ops: [...]}: its ops apply in order to ONE alignment, atomically: if any op is invalid nothing changes and the error says why. To change an existing alignment pass doc ("al_2"); it is required while more than one is open; omit it for create, import, exempt and change_request. change_request, when given, comes before every other op; create or import comes next (else first) and appears once. Each op takes only its own fields (? optional; + give at least one of these). The result lists the alignment's open questions.`;

/** The full rules: every op, the fields, the answers and the worked examples. `guide`: the forms that have the guide op. */
function fullRules(form: AlignSlimForm, guide: boolean): string {
	return [`${CALL_RULES}\n\nOps:\n${alignSlimOps(form, guide).map((op) => opRule(op, form)).join("\n")}`, fieldRules(form), ALIGN_ANSWERS, ALIGN_EXAMPLES].join("\n\n");
}

/**
 * The `fold` description, each thing said once: the align block has the mark, the steps and the answer rules; the
 * schema each field; the guide op every op's rules and the create example. It keeps the call rules, the op → fields
 * table and the answer example; with review, the review rule.
 */
export function alignCompactDescription(form: AlignSlimForm): string {
	// edit_question's fields are a question's (the schema lists them): named once, not again in its row.
	const table = alignSlimOps(form, true)
		.map((op) => (op === "edit_question" ? "edit_question {q, a question's fields+}" : alignOpFields(op, form)))
		.join(" · ");
	const parts = [
		"Record alignments with the user, one per concern (al_N); item ids (f1, a1, x1, t1, q1…) are assigned in order and never reused.",
		`A call {doc?, ops: [...]} applies its ops in order to ONE alignment, atomically: an invalid op changes nothing, and the error says why with that op's rules. doc ("al_2") is required while more than one is open. change_request comes first, then create or import, once.`,
		`Ops (? optional; + at least one): ${table}. {"op": "guide"} returns every op's full rules and examples.`,
		ALIGN_EXAMPLE_ANSWER,
	];
	if (form.review) parts.push(ALIGN_REVIEW_RULE_FOLD);
	return parts.join("\n\n");
}

/** The full rules `{"op": "guide"}` returns (fold): every op, or just `about`'s. */
export function alignGuideText(form: AlignSlimForm, about?: string): string {
	if (about !== undefined && OP_RULES[about] && alignSlimOps(form, true).includes(about)) {
		const fields = about === "create" || about === "add" || about === "edit_question" ? `\n\n${fieldRules(form)}` : "";
		return `${opRule(about, form)}${fields}`;
	}
	const head = about === undefined ? "" : `No op "${about}"; every op's rules:\n\n`;
	return `${head}${fullRules(form, true)}${form.review ? `\n\n${ALIGN_REVIEW_RULE}` : ""}`;
}

/** What a refused call's error adds in fold: the failing op's rules, else the op table. */
export function alignRefusalRules(message: string, form: AlignSlimForm): string {
	const named = /ops\[\d+\] \(([a-z_]+)\)/.exec(message)?.[1];
	if (named && OP_RULES[named] && alignSlimOps(form, true).includes(named)) return `Rules for ${named}:\n${alignGuideText(form, named)}`;
	return `Ops: ${alignSlimOps(form, true)
		.map((op) => alignOpFields(op, form))
		.join(" · ")}. {"op": "guide"} returns every op's full rules.`;
}
