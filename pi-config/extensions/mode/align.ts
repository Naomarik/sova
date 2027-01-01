/**
 * The align minor mode's alignments: the document shape, the `align` tool's operations (validated
 * and applied atomically), the fold of the tool results' snapshots along a branch, derived status,
 * and every text the model or a renderer reads (the tool's echo, the hidden per-prompt note, the
 * change line, markdown). Also the read-only legacy `align-doc` entries of older sessions, and the
 * viewer's scroll math.
 *
 * Node builtins only, and none of pi's runtime: Sova's server imports this file for the same fold
 * (server/align-state.ts), so both sides read one shape. Nothing here throws on odd stored data;
 * the tool's input errors throw AlignError with a sentence the model can act on.
 */

import { randomUUID } from "node:crypto";
import type { CardAnswer, CardStanding, OtherCard } from "./events.ts";

/** The tool's name, in the loadout and on every tool result. */
export const ALIGN_TOOL = "align";
/** customType of an older session's alignment entry (a parsed markdown block, before the tool). Read-only. */
export const ALIGN_ENTRY_TYPE = "align-doc";
/** Key for `ctx.ui.setWidget`. */
export const ALIGN_WIDGET_KEY = "mode-align";
/** customType of the hidden note on each user prompt listing the open alignments. */
export const ALIGN_STATE_MESSAGE = "align-state";
/** customType of the hidden nudge a settling run gets when it planned in prose. */
export const ALIGN_NUDGE_MESSAGE = "align-nudge";
/** What the settle nudge tells the agent (hidden from the transcript). */
export const ALIGN_NUDGE_TEXT =
	"[align] Your last reply reads like a plan or asks the user to decide, and nothing was recorded with the align tool this run. Record it now: align create (or ops on the open alignment), each question with its recommendation, then reply with one short sentence pointing at it. If it isn't a design decision (a status report, a merge or run confirmation), call align exempt with a reason and stop.";
/** Version of the tool result's `details`. */
export const ALIGN_DETAILS_VERSION = 1;

// ── The document ─────────────────────────────────────────────────────────────

export interface AlignText {
	id: string;
	text: string;
}

export interface AlignRejected {
	id: string;
	option: string;
	why: string;
}

/** What an answer on a card of differences comes to: what was built stands, or it is changed to what was agreed. */
export type AlignAnswerOutcome = "accept" | "change";

/** Whether a stored or given value is one. */
export const isOutcome = (v: unknown): v is AlignAnswerOutcome => v === "accept" || v === "change";

export interface AlignOption {
	label: string;
	tradeoff: string;
	/** Only on a card of differences: what picking it comes to. */
	outcome?: AlignAnswerOutcome;
}

export interface AlignRecommendation {
	choice: string;
	why: string;
}

export const DECISION_BASES = ["stated", "accepted-recommendation", "automatic", "delegated", "unknown"] as const;
export type DecisionBasis = (typeof DECISION_BASES)[number];

export interface RecordedDecision {
	id: string;
	text: string;
	ask: string;
	chosenOption?: string;
	basis: DecisionBasis;
	rule?: string;
	by?: string;
	decidedByModel?: string;
	recordedBy: string;
	recordedByModel?: string;
	at: string;
	reason?: string;
	reasonBy?: string;
	/** Snapshot of the proposal, never evidence of the chooser's reason. */
	recommendation?: string;
	rationale?: string;
	recommendedBy?: string;
	supersedes?: string;
	target?: string;
	/** Only on a card of differences. Never exported to a spec: it says what is done with the answer, not what was decided. */
	outcome?: AlignAnswerOutcome;
}

/** The old `by` was a basis, not a name. Keep those snapshots exactly as written. */
export type AlignDecision = RecordedDecision | { id?: never; text: string; by: "user" | "accepted-recommendation"; at: string };

export function basisOfDecision(d: AlignDecision): DecisionBasis {
	if (d.id === undefined) return d.by === "user" ? "stated" : "accepted-recommendation";
	return d.basis ?? "unknown";
}

/** The one step of a change a card records: it went back to be made. */
export const ALIGN_FIX_STEP = "sent" as const;
/** The steps an older card can hold, in order, still shown. Now the fixer records the fix and the reviewer what came of it. */
export const ALIGN_FIX_STEPS = ["sent", "fixed", "matches", "differs"] as const;
export interface AlignFix {
	/** The answer it carries out (RecordedDecision.id). */
	decision: string;
	/** The newest step recorded. */
	step: (typeof ALIGN_FIX_STEPS)[number];
	/** When that step was recorded. */
	at: string;
	/** sent: who has it, as the chat typed it until the work's record names them; from fixed on: who fixed it. */
	worker?: string;
	/** sent: the session that has it, from the work's record: there only once it is recorded there. */
	to?: string;
	fixedAt?: string;
	/** matches, differs: who checked it again. */
	checker?: string;
}

export interface AlignQuestion {
	id: string;
	topic: string;
	ask: string;
	context?: string;
	options?: AlignOption[];
	recommendation: AlignRecommendation;
	/** Set when the tool's caller supplies this recommendation, never on import. */
	recommendedBy?: string;
	spec?: string;
	decision?: AlignDecision;
	/** Oldest first. Reopening or dropping retires the current decision, not its record. */
	decisionHistory?: AlignDecision[];
	/** Only on a card of differences: the recorded difference it asks about. */
	finding?: string;
	/** Beside `finding`, from the work's record: the agreed line and what was agreed, for the worker who changes it. */
	agreed?: { line?: string; text: string };
	/** Only on a card of differences: how far the change its current answer asks for got. */
	fix?: AlignFix;
	dropped?: { why: string; at: string };
	/** A drawing on the card (§chat.alignment/visuals), only in a session started with Visuals on. */
	visual?: AlignVisual;
	/** The findings (fN) this question rests on; absent: none linked. Each names a finding of the same alignment. */
	basedOn?: string[];
	/** The approach steps (aN) its answer shapes; absent: none linked. Each names a step of the same alignment. */
	shapes?: string[];
}

/** A `vis` drawing: its kind and its source, exactly what a `vis` fence would hold. */
export interface AlignVisual {
	kind: string;
	source: string;
}

/** At most this many visuals per alignment, its questions' and its own together. */
export const ALIGN_VISUALS_MAX = 3;

/** At most this many options per question. */
export const ALIGN_OPTIONS_MAX = 4;
/** The rule checkOptions enforces, in the one wording every writer is given before a call. */
export const ALIGN_OPTIONS_RULE = `when there are options, choice is one option's label, copied exactly; a question has at most ${ALIGN_OPTIONS_MAX} options, no two labels the same`;

/**
 * The writing style a document records (align-settings.ts AlignStyle): "default" is Technical. A document
 * written before Technical was recorded has no field and names no style.
 */
export type AlignDocStyle = "default" | "simplified" | "pm";
/** Each recorded style as the card, `get` and the viewer name it (align-settings.ts ALIGN_STYLE_LABELS). */
export const ALIGN_DOC_STYLE_LABELS: Record<AlignDocStyle, string> = { pm: "Project manager", simplified: "Simplified", default: "Technical" };

/** Adversarial review (behind the `adversarial-review` launch flag): its two phases. */
export type AlignReviewPhase = "plan" | "diff";
export const ALIGN_REVIEW_PHASES: readonly AlignReviewPhase[] = ["plan", "diff"];
export type AlignReviewState = "skipped" | "running" | "clear" | "blocking" | "incomplete";
export const ALIGN_REVIEW_STATES: readonly AlignReviewState[] = ["skipped", "running", "clear", "blocking", "incomplete"];
/** The verdicts a running review ends in. */
export const ALIGN_REVIEW_VERDICTS = ["clear", "blocking", "incomplete"] as const;
export type AlignBlockerClose = "check" | "evidence" | "waiver";
export const ALIGN_BLOCKER_CLOSES: readonly AlignBlockerClose[] = ["check", "evidence", "waiver"];

/** One blocking finding of a review: `bN` within its entry, never reused. */
export interface AlignBlocker {
	id: string;
	/** One line: what fails. */
	title: string;
	/** The discriminating check that fails now and passes once fixed. */
	check: string;
	/** How it closed: its check passing, counter-evidence, or the user's waiver in their words. */
	closed?: { by: AlignBlockerClose; evidence: string; at: string };
}

/** One phase's entry: its state, a one-line reason, who reviewed, and the blockers it found. */
export interface AlignReviewEntry {
	state: AlignReviewState;
	/** The reason as the user reads it (the card, the TUI, /align export). */
	reason: string;
	/** The same reason as the agent reads it, when it differs: a model the user's settings turned off is never named to
	    the agent (the echo, the hidden note, `get`). Absent: the agent reads `reason` (agentReviewReason). */
	agentReason?: string;
	/** "backend · model · effort" of the reviewer, once one was chosen. */
	model?: string;
	/** ISO timestamp of the last change. */
	at: string;
	/** Present only when the review found any. */
	blockers?: AlignBlocker[];
}

/** The per-alignment review record: at most one plan and one diff review. */
export interface AlignReview {
	plan?: AlignReviewEntry;
	diff?: AlignReviewEntry;
}

/** The stored lifecycle: only the moves no data can show. Status is derived from it and the questions. */
export type AlignPhase = "open" | "implementing" | "done" | "dropped";
export type AlignStatus = "aligning" | "confirmed" | "implementing" | "done" | "dropped";
export type AlignQuestionState = "open" | "decided" | "dropped";

export interface AlignDocument {
	/** `al_N`. */
	id: string;
	title: string;
	/** One line: what the concern is about. */
	summary: string;
	findings: AlignText[];
	approach: AlignText[];
	rejected: AlignRejected[];
	/**
	 * Technical notes (tN): the technical detail a plan written for a reader who doesn't read code keeps
	 * out of its other fields (§chat.alignment/style). Absent until the first one is added.
	 */
	technical?: AlignText[];
	questions: AlignQuestion[];
	phase: AlignPhase;
	/** Why the whole document was dropped (phase "dropped"). */
	droppedWhy?: string;
	/** The last number used per item kind: ids are never reused, removed or not. `t` from the first technical note. */
	next: { f: number; a: number; x: number; q: number; t?: number };
	/** 1 at create, +1 per changing call. */
	rev: number;
	/** The adversarial review record; absent until a review op ran (and always with the flag off). */
	review?: AlignReview;
	/** The writing style in effect at the document's latest change ("default": Technical); absent on older documents. */
	style?: AlignDocStyle;
	/** The document's own drawing (§chat.alignment/visuals). */
	visual?: AlignVisual;
	/** A card of differences (§chat.alignment/document): the draft it is about, set when it is made and never changed. */
	differences?: {
		draft: string;
		/** The piece of work it is about, from its record. Absent: from before works had one. */
		work?: string;
		/** The answers (decision ids) of those it has now that the user released to be acted on. Never saved here: worked out
		 * from the chat's go-aheads, or as the work's record has them (`withRecord`), which is what anyone is told. Absent:
		 * nobody knows which, which is neither none nor all (answerStanding). */
		released?: string[];
	};
	createdAt: string;
	updatedAt: string;
}

export type AlignChange =
	/** fromFile: an import (the stored name predates the op). */
	| { kind: "created"; fromFile?: true }
	| { kind: "added"; ids: string[] }
	/** ids: item ids, or "title"/"summary" for the document's own fields. */
	| { kind: "edited"; ids: string[] }
	| { kind: "removed"; ids: string[] }
	| { kind: "decided"; q: string }
	| { kind: "accepted"; qs: string[] }
	| { kind: "reopened"; q: string }
	| { kind: "question-dropped"; q: string }
	| { kind: "status"; to: "implementing" | "done" | "open" }
	| { kind: "dropped" }
	| { kind: "review"; phase: AlignReviewPhase; state: AlignReviewState }
	| { kind: "blocker-closed"; phase: AlignReviewPhase; id: string };

/**
 * The tool result's `details`: the authoritative record. `doc` is the touched document's full
 * snapshot after the call (absent for a read-only call or an exemption); `changes` and `line` say
 * what the call did, for the card's revision rows and the TUI.
 */
export interface AlignDetails {
	v: 1;
	doc?: AlignDocument;
	changes: AlignChange[];
	/** changeLine(changes): "q3 decided · +q11"; "" when nothing changed. */
	line: string;
	exempt?: { why: string };
}

export function alignStatus(doc: AlignDocument): AlignStatus {
	if (doc.phase === "dropped" || doc.phase === "done" || doc.phase === "implementing") return doc.phase;
	const live = doc.questions.filter((q) => !q.dropped);
	if (live.length === 0 || live.some((q) => !q.decision)) return "aligning";
	return "confirmed";
}

export function questionState(q: AlignQuestion): AlignQuestionState {
	if (q.dropped) return "dropped";
	return q.decision ? "decided" : "open";
}

/** An option's letter, "a" for the first: the user answers "q3 option a" as "3a". Past z, its number. */
export const optionLetter = (i: number): string => (i < 26 ? String.fromCharCode(97 + i) : String(i + 1));

const bareLabel = (s: string): string => s.replaceAll("**", "").trim().toLowerCase();

/**
 * The option the recommendation names, by index: its choice equals an option's label (trimmed,
 * case-insensitive, bold markers ignored), else starts with one followed by a non-word character,
 * the longest such label winning. undefined when it names none. Sova's card uses the same rule
 * (src/lib/align.ts `recommendedOption`).
 */
export function recommendedOption(q: Pick<AlignQuestion, "options" | "recommendation">): number | undefined {
	const labels = (q.options ?? []).map((o) => bareLabel(o.label));
	const choice = bareLabel(q.recommendation.choice);
	if (choice === "") return undefined;
	const exact = labels.indexOf(choice);
	if (exact >= 0) return exact;
	let best = -1;
	labels.forEach((l, i) => {
		if (l === "" || !choice.startsWith(l) || /[\p{L}\p{N}_]/u.test(choice.charAt(l.length))) return;
		if (best < 0 || l.length > labels[best]!.length) best = i;
	});
	return best >= 0 ? best : undefined;
}

/** A label or choice as a refusal quotes it: as a JSON string, cut when long. */
const quoted = (s: string): string => JSON.stringify(s.length > 100 ? `${s.slice(0, 100)}…` : s);

/**
 * What breaks the rule for a question being written (ALIGN_OPTIONS_RULE), with the ways out; undefined when it
 * fits. The choice is compared word for word, the labels as recommendedOption reads them, so a question that
 * fits is always read as recommending the very option it copies. `max`: the design brief sets no limit.
 */
export function optionFaults(q: Pick<AlignQuestion, "options" | "recommendation">, max = ALIGN_OPTIONS_MAX): { what: string; fixes: string[] } | undefined {
	if (!q.options?.length) return undefined;
	const wrong: string[] = [];
	const fixes: string[] = [];
	if (!q.options.some((o) => o.label === q.recommendation.choice)) {
		wrong.push("the recommendation is not one of them");
		fixes.push("copy one option's label into recommendation.choice exactly (any extra words go in its why), or, to recommend something else, add that as an option first");
	}
	const labels = q.options.map((o) => bareLabel(o.label));
	const empty = labels.indexOf("");
	if (empty >= 0) {
		wrong.push(`option ${optionLetter(empty)} has no words in its label`);
		fixes.push("give every option a label in words");
	}
	const repeat = labels.findIndex((l, i) => l !== "" && labels.indexOf(l) !== i);
	if (repeat >= 0) {
		wrong.push(`options ${optionLetter(labels.indexOf(labels[repeat]!))} and ${optionLetter(repeat)} have the same label (case and bold aside)`);
		fixes.push("reword a repeated label");
	}
	if (labels.length > max) {
		wrong.push(`there are ${labels.length} options`);
		fixes.push(`merge or drop options until there are at most ${max}`);
	}
	if (wrong.length === 0) return undefined;
	const options = q.options.map((o, i) => `${optionLetter(i)} ${quoted(o.label)}`).join(", ");
	return { what: `recommends ${quoted(q.recommendation.choice)}; its options are ${options}: ${wrong.join("; ")}`, fixes };
}

/** The recommendation's short form: "b — Parquet" when it names option b, else its choice. */
export function recommendedText(q: AlignQuestion): string {
	const i = recommendedOption(q);
	return i === undefined ? q.recommendation.choice : `${optionLetter(i)} — ${q.options![i]!.label}`;
}

export const isTerminal = (doc: AlignDocument): boolean => doc.phase === "done" || doc.phase === "dropped";
export const openQuestionsOf = (doc: AlignDocument): AlignQuestion[] => doc.questions.filter((q) => questionState(q) === "open");
/** Questions that still count: every one not dropped. */
export const liveQuestionsOf = (doc: AlignDocument): AlignQuestion[] => doc.questions.filter((q) => !q.dropped);
export const openDocsOf = (docs: readonly AlignDocument[]): AlignDocument[] => docs.filter((doc) => !isTerminal(doc));

/** Across the open (non-terminal) documents: how many, their open questions, and all their live questions. */
export function alignCounts(docs: readonly AlignDocument[]): { docs: number; open: number; total: number } {
	const open = openDocsOf(docs);
	return {
		docs: open.length,
		open: open.reduce((n, doc) => n + openQuestionsOf(doc).length, 0),
		total: open.reduce((n, doc) => n + liveQuestionsOf(doc).length, 0),
	};
}

/** Every blocker of the record not closed yet, with its phase. */
export function openBlockersOf(doc: Pick<AlignDocument, "review">): { phase: AlignReviewPhase; blocker: AlignBlocker }[] {
	const out: { phase: AlignReviewPhase; blocker: AlignBlocker }[] = [];
	for (const phase of ALIGN_REVIEW_PHASES) for (const blocker of doc.review?.[phase]?.blockers ?? []) if (!blocker.closed) out.push({ phase, blocker });
	return out;
}

/** The phases whose review is running now. */
export const runningReviewsOf = (doc: Pick<AlignDocument, "review">): AlignReviewPhase[] => ALIGN_REVIEW_PHASES.filter((phase) => doc.review?.[phase]?.state === "running");

/**
 * A phase as the user reads it: "Plan" or "Implementation". `diff` stays the id (ops, record,
 * messages); the user decides about the implementation, the diff is only what the reviewer reads.
 * Sova's card has the same helper (src/lib/align-review.ts).
 */
export const reviewPhaseName = (phase: AlignReviewPhase): string => (phase === "plan" ? "Plan" : "Implementation");

/**
 * The message the card's Review Plan / Review Implementation button and the TUI's
 * `/review` send: an ordinary user message the session acts on with the review op, its phase
 * token always the id. Sova's card composes the same text (src/lib/align-review.ts; both tests pin it).
 */
export const reviewRequestMessage = (doc: string, phase: AlignReviewPhase): string =>
	`${doc}: run the adversarial ${reviewPhaseName(phase).toLowerCase()} review now (align review, phase ${phase}), whatever the rule says.`;

/** A phase is used once it ran in any way; a skip leaves it usable. */
export const reviewUsed = (entry: AlignReviewEntry | undefined): boolean => entry !== undefined && entry.state !== "skipped";

// ── Errors and input validation ──────────────────────────────────────────────

/** A call the model can fix: the message says what was wrong and where. */
export class AlignError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "AlignError";
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function oneLine(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

function need(ok: boolean, message: string): asserts ok {
	if (!ok) throw new AlignError(message);
}

/**
 * Field names models reach for (from pi's edit tool, the op's older shape, or another op), and the
 * ones meant, in order of preference: the hint names the first one this op takes.
 */
const MEANT: Record<string, readonly string[]> = {
	newText: ["text"],
	new_text: ["text"],
	replacement: ["text"],
	answer: ["decision"],
	question: ["ask"],
	why: ["reason"],
	reason: ["why"],
	file: ["path"],
	fromFile: ["path"],
	filePath: ["path"],
	file_path: ["path"],
	id: ["q"],
	ids: ["qs"],
	q: ["qs"],
	status: ["to"],
};

function onlyKeys(value: Record<string, unknown>, allowed: readonly string[], where: string): void {
	for (const key of Object.keys(value)) {
		if (value[key] === undefined) continue;
		const meant = MEANT[key]?.find((k) => allowed.includes(k));
		need(allowed.includes(key), `${where}: unknown field "${key}"${meant ? ` (did you mean "${meant}"?)` : ""} (allowed: ${allowed.join(", ")})`);
	}
}

function text(value: unknown, where: string): string {
	need(typeof value === "string" && value.trim() !== "", `${where} must be a non-empty string`);
	return (value as string).trim();
}

function list<T>(value: unknown, where: string, item: (v: unknown, where: string) => T): T[] {
	need(Array.isArray(value), `${where} must be an array`);
	return (value as unknown[]).map((v, i) => item(v, `${where}[${i}]`));
}

function option(value: unknown, where: string): AlignOption {
	need(isRecord(value), `${where} must be an object {label, tradeoff}`);
	const v = value as Record<string, unknown>;
	onlyKeys(v, ["label", "tradeoff", "outcome"], where);
	need(v.outcome === undefined || isOutcome(v.outcome), `${where}.outcome must be "accept" or "change" (only on a card of differences)`);
	return { label: text(v.label, `${where}.label`), tradeoff: text(v.tradeoff, `${where}.tradeoff`), ...(isOutcome(v.outcome) ? { outcome: v.outcome } : {}) };
}

function recommendation(value: unknown, where: string): AlignRecommendation {
	need(isRecord(value), `${where} must be an object {choice, why}`);
	const v = value as Record<string, unknown>;
	onlyKeys(v, ["choice", "why"], where);
	return { choice: text(v.choice, `${where}.choice`), why: text(v.why, `${where}.why`) };
}

/** A question as a create or add supplies it: no id, no decision. */
export interface AlignQuestionInput {
	topic: string;
	spec?: string;
	/** On a card of differences: the recorded difference it asks about. */
	finding?: string;
	ask: string;
	context?: string;
	options?: AlignOption[];
	recommendation: AlignRecommendation;
	visual?: AlignVisual;
	basedOn?: string[];
	shapes?: string[];
}

/**
 * A question's link list as an op gives it: ids of one kind (`f` for basedOn, `a` for shapes), none twice.
 * Whether each names an item of the document is checked once the call's ops have run (checkLinks).
 */
function linkList(value: unknown, where: string, kind: "f" | "a"): string[] {
	const ids = list(value, where, (v, at) => {
		const id = text(v, at);
		need(itemKind(id) === kind, `${at} must be ${kind === "f" ? 'a finding id like "f2"' : 'an approach step id like "a3"'}, not "${id}"`);
		return id;
	});
	const dup = ids.find((id, i) => ids.indexOf(id) !== i);
	need(dup === undefined, `${where}: ${dup} is named twice`);
	return ids;
}

export function questionInput(value: unknown, where: string, visuals = false): AlignQuestionInput {
	need(isRecord(value), `${where} must be an object {topic, ask, context?, options?, recommendation, basedOn?, shapes?, spec?${visuals ? ", visual?" : ""}}`);
	const v = value as Record<string, unknown>;
	onlyKeys(v, ["topic", "ask", "context", "options", "recommendation", "basedOn", "shapes", "spec", "finding", ...(visuals ? ["visual"] : [])], where);
	const q: AlignQuestionInput = {
		topic: text(v.topic, `${where}.topic`),
		ask: text(v.ask, `${where}.ask`),
		recommendation: recommendation(v.recommendation, `${where}.recommendation`),
	};
	if (v.spec !== undefined) q.spec = text(v.spec, `${where}.spec`);
	if (v.finding !== undefined) q.finding = findingInput(v.finding, `${where}.finding`);
	if (v.context !== undefined) q.context = text(v.context, `${where}.context`);
	if (v.options !== undefined) {
		const options = list(v.options, `${where}.options`, option);
		if (options.length > 0) q.options = options;
	}
	if (v.visual !== undefined) q.visual = visualInput(v.visual, `${where}.visual`);
	if (v.basedOn !== undefined) {
		const ids = linkList(v.basedOn, `${where}.basedOn`, "f");
		if (ids.length > 0) q.basedOn = ids;
	}
	if (v.shapes !== undefined) {
		const ids = linkList(v.shapes, `${where}.shapes`, "a");
		if (ids.length > 0) q.shapes = ids;
	}
	return q;
}

function findingInput(value: unknown, where: string): string {
	const id = text(value, where);
	need(FINDING_ID.test(id), `${where} must be a recorded difference's id, like "find_3f9a1c2b…"`);
	return id;
}

/** A visual as an op gives it: a kind word and its source, both non-empty. */
function visualInput(value: unknown, where: string): AlignVisual {
	need(isRecord(value), `${where} must be an object {kind, source}`);
	const v = value as Record<string, unknown>;
	onlyKeys(v, ["kind", "source"], where);
	const kind = text(v.kind, `${where}.kind`);
	need(/^[a-z]+$/.test(kind), `${where}.kind must be one vis kind word, e.g. "wireframe" (call vis_guide for the kinds)`);
	need(typeof v.source === "string" && v.source.trim() !== "", `${where}.source must be the drawing's source, non-empty`);
	const source = unfencedVisSource(v.source as string);
	need(source.trim() !== "", `${where}.source must be the drawing's source, non-empty`);
	return { kind, source: source.replace(/\s+$/, "") };
}

/**
 * A source written as a whole `vis` fence (its ```vis <kind> line and closing fence around the body, as a
 * planning worker writing a file tends to) is the body inside it; any other source is as given.
 */
export function unfencedVisSource(source: string): string {
	const m = /^\s*(`{3,}|~{3,})[ \t]*vis(?:[ \t]+[a-z]+)?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*\1[ \t]*\s*$/.exec(source);
	return m ? m[2]! : source;
}

function rejectedInput(value: unknown, where: string): { option: string; why: string } {
	need(isRecord(value), `${where} must be an object {option, why}`);
	const v = value as Record<string, unknown>;
	onlyKeys(v, ["option", "why"], where);
	return { option: text(v.option, `${where}.option`), why: text(v.why, `${where}.why`) };
}

/** What a create supplies (inline), or the JSON file an import names. */
export interface AlignDocInput {
	title: string;
	summary: string;
	findings: string[];
	approach: string[];
	rejected: { option: string; why: string }[];
	technical: string[];
	questions: AlignQuestionInput[];
	visual?: AlignVisual;
	/** The draft a card of differences is about. */
	differences?: string;
}

/** The fields an import's file holds (create takes them too, and `visual` with Visuals on). */
export const DOC_INPUT_KEYS = ["title", "summary", "findings", "approach", "rejected", "technical", "questions", "differences"] as const;

// ── The card of differences (§chat.alignment/document) ───────────────────────

/** The title every card of differences has (spec/AGREED.md section 4), and the form before "where": such a card needs its mark. */
const DIFFERENCES_TITLE = /^\W*[\p{L}\p{N}]+ places? (?:where )?this work differs from what you agreed/iu;
const DRAFT_NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const FINDING_ID = /^find_[\w-]{4,64}$/;
/** Whether a question's `spec` names a promise: one whole §id and nothing else. */
const namesPromise = (q: Pick<AlignQuestion, "spec">): boolean => /^§[\w-]+(?:[./][\w-]+)*$/u.test(q.spec?.trim() ?? "");

/**
 * How a question's answer may be passed on. On a card of differences only a released answer is work to do: one given or
 * changed since the user last said to go ahead waits, until every question is answered or they go ahead again. "unknown":
 * the card doesn't say which were released, and the chat's history no longer tells. Any other alignment's answers all are.
 */
export type AlignAnswerStanding = "none" | "released" | "waiting" | "unknown";
export function answerStanding(doc: AlignDocument, q: AlignQuestion): AlignAnswerStanding {
	if (q.dropped || !q.decision) return "none";
	if (!doc.differences || (!q.finding && openQuestionsOf(doc).length === 0)) return "released";
	if (!doc.differences.released) return "unknown";
	return q.decision.id !== undefined && doc.differences.released.includes(q.decision.id) ? "released" : "waiting";
}
/** The same beside an answer, for the chat that holds the card. */
const STANDING_WORDS: Record<AlignAnswerStanding, string> = { waiting: " (waits for the user's go-ahead: not to be acted on yet)", unknown: " (not known whether the user released it: ask before acting on it)", released: "", none: "" };

const answerIds = (doc: AlignDocument, except: ReadonlySet<string> = new Set()): string[] =>
	liveQuestionsOf(doc).flatMap((q) => (q.decision?.id !== undefined && !except.has(q.id) ? [q.decision.id] : []));

/** The user went ahead with what is answered now. */
function releaseAnswers(doc: AlignDocument): void {
	if (doc.differences) doc.differences.released = answerIds(doc);
}

/** After a call: with no question left open every answer is released; else those still standing of the ones that were. */
function settleReleased(doc: AlignDocument): void {
	if (!doc.differences) return;
	if (openQuestionsOf(doc).length === 0) return releaseAnswers(doc);
	const now = new Set(answerIds(doc));
	if (doc.differences.released) doc.differences.released = doc.differences.released.filter((id) => now.has(id));
}

/**
 * The released answers of a card read back, from the go-aheads on the branch: `before` is its snapshot
 * just before this one. A revision missing between the two may have been a go-ahead, so nothing is known then until the
 * next one, or until every question is answered.
 */
function rebuildReleased(doc: AlignDocument, before: AlignDocument | undefined, changes: readonly AlignChange[]): void {
	if (!doc.differences) return;
	const go = changes.map((c) => c.kind === "status" && c.to === "implementing").lastIndexOf(true);
	if (go >= 0) {
		const since = new Set(changes.slice(go + 1).flatMap((c) => (c.kind === "decided" ? [c.q] : c.kind === "accepted" ? c.qs : [])));
		doc.differences.released = answerIds(doc, since);
	} else if (doc.rev === 1) doc.differences.released = [];
	else if (before?.differences?.released && before.rev === doc.rev - 1) doc.differences.released = before.differences.released;
	settleReleased(doc);
}

/** A card of differences put into its work's record, as it is now or is about to be saved: what the record has on it, or why not. */
export function askRecord(put: ((doc: AlignDocument, cards: readonly OtherCard[], drops: readonly string[]) => Promise<CardAnswer>) | undefined, docs: readonly AlignDocument[], doc: AlignDocument, drops: readonly string[] = []): Promise<CardAnswer> {
	const cards = docs.filter((d) => d.differences && d.phase !== "dropped" && d.id !== doc.id).map((d) => ({ card: d.id, made: d.createdAt, title: d.title }));
	return (put?.(doc, cards, drops) ?? Promise.resolve({ unrecorded: "no Sova server hosts this chat" } as CardAnswer)).catch((error): CardAnswer => ({ unrecorded: error instanceof Error ? error.message : String(error) }));
}

/**
 * A card of differences as the record of its work has its answers, which is what workers, coordinators and `get` are told:
 * a chat that went back holds an older card. `record` undefined: it couldn't be asked, so nobody knows which answers were
 * released. A question with no recorded difference (a card from before there were any) keeps what the chat's go-aheads say.
 */
export function withRecord(doc: AlignDocument, record: CardStanding | undefined): AlignDocument {
	if (!doc.differences || !doc.questions.some((q) => q.finding)) return doc;
	const { released: went, ...differences } = doc.differences;
	if (!record) return { ...doc, differences };
	const released = doc.questions.flatMap((q) => (!q.finding && q.decision?.id !== undefined && went?.includes(q.decision.id) ? [q.decision.id] : []));
	const questions = doc.questions.map((q): AlignQuestion => {
		const a = record.answers[q.id];
		if (!q.finding || q.dropped || a === undefined) return q;
		if (a?.released) released.push(a.decision);
		const { decision: had, fix: _, ...rest } = q, sent = record.sent[q.id];
		const past = had && had.id !== a?.decision ? { decisionHistory: [...(q.decisionHistory ?? []), had] } : {};
		if (!a) return { ...rest, ...past };
		const known = [had, ...(q.decisionHistory ?? [])].find((d) => d?.id === a.decision);
		return {
			...rest, ...past,
			decision: known ?? { id: a.decision, text: a.text, ask: q.ask, basis: "unknown", recordedBy: "agent", at: a.at, outcome: a.choice, ...(q.spec ? { target: q.spec } : {}) },
			...(sent ? { fix: { decision: a.decision, step: ALIGN_FIX_STEP, at: sent.at, worker: sent.name, to: sent.to } } : {}),
		};
	});
	return { ...doc, questions, differences: { ...differences, released } };
}

/**
 * Every live question of a marked card names the promise it is about, however the call left it so. One this call wrote
 * (`asked`) also names the recorded difference and has options that say what picking each comes to; a card from before
 * differences were recorded keeps the questions it has. No other alignment takes either field.
 */
function checkDifferences(doc: AlignDocument, asked: ReadonlySet<string>, where: string): void {
	if (!doc.differences) {
		const odd = doc.questions.find((q) => q.finding !== undefined || q.options?.some((o) => o.outcome !== undefined));
		return need(odd === undefined, `${where}: ${odd?.id} has finding, or an option with outcome: both are only for a card of differences`);
	}
	const bare = liveQuestionsOf(doc).filter((q) => !namesPromise(q));
	need(bare.length === 0, `${where}: ${bare.map((q) => `${q.id} ${quoted(q.topic)}`).join(", ")} ${bare.length === 1 ? "names" : "name"} no promise: on a card of differences (differences: "${doc.differences.draft}") every question gives in spec the full §id of the promise that differs`);
	const mine = liveQuestionsOf(doc).filter((q) => asked.has(q.id));
	const unnamed = mine.filter((q) => q.finding === undefined);
	need(unnamed.length === 0, `${where}: ${unnamed.map((q) => `${q.id} ${quoted(q.topic)}`).join(", ")} ${unnamed.length === 1 ? "says" : "say"} no recorded difference: every question gives in finding the id the review's record has for it (spec_review {"op": "status"} lists the open ones)`);
	for (const q of mine) {
		const outcomes = new Set(q.options?.map((o) => o.outcome));
		need(outcomes.size === 2 && outcomes.has("accept") && outcomes.has("change"), `${where}: ${q.id} ${quoted(q.topic)} needs options that each say their outcome, at least one "accept" (it stays as built) and one "change" (it is changed to what was agreed)`);
	}
	const twice = liveQuestionsOf(doc).filter((q) => q.finding !== undefined && liveQuestionsOf(doc).some((o) => o !== q && o.finding === q.finding));
	need(twice.length === 0, `${where}: ${twice.map((q) => q.id).join(" and ")} ask about the same difference: one question each. For a second round, reopen its question`);
}

/**
 * Strict: every field typed, nothing unknown. `where` prefixes each message ("import /tmp/x.json").
 * `visuals`: the document's and the questions' `visual` are taken too (create, or an import's file,
 * in a session started with Visuals on).
 */
export function parseDocInput(value: unknown, where: string, visuals = false): AlignDocInput {
	const keys: readonly string[] = visuals ? [...DOC_INPUT_KEYS, "visual"] : DOC_INPUT_KEYS;
	need(isRecord(value), `${where} must be a JSON object with ${keys.join(", ")}`);
	const v = value as Record<string, unknown>;
	onlyKeys(v, keys, where);
	const doc: AlignDocInput = {
		title: oneLine(text(v.title, `${where}: title`)),
		summary: oneLine(text(v.summary, `${where}: summary`)),
		findings: v.findings === undefined ? [] : list(v.findings, `${where}: findings`, text),
		approach: v.approach === undefined ? [] : list(v.approach, `${where}: approach`, text),
		rejected: v.rejected === undefined ? [] : list(v.rejected, `${where}: rejected`, rejectedInput),
		technical: v.technical === undefined ? [] : list(v.technical, `${where}: technical`, text),
		questions: v.questions === undefined ? [] : list(v.questions, `${where}: questions`, (q, at) => questionInput(q, at, visuals)),
	};
	if (v.visual !== undefined) doc.visual = visualInput(v.visual, `${where}: visual`);
	if (v.differences !== undefined) {
		const draft = text(v.differences, `${where}: differences`);
		need(DRAFT_NAME.test(draft), `${where}: differences must be the spec draft's name, e.g. "saved-views", not ${quoted(draft)}`);
		doc.differences = draft;
	}
	need(doc.differences !== undefined || !DIFFERENCES_TITLE.test(doc.title), `${where}: differences is missing: a card with this title is a card of differences, so name in differences the spec draft it is about, e.g. "saved-views"`);
	return doc;
}

/**
 * The JSON a planning worker writes for `import`: said once, for the tool's schema and the prompts. With
 * Visuals on (§chat.alignment/visuals) the document and each question may carry a `visual`, as create takes it.
 */
export function alignFileSchema(visuals = false): string {
	const visual = visuals ? `, "visual"?: {"kind": string, "source": string}` : "";
	return `{"title": string, "summary": string (one line), "findings"?: [string], "approach"?: [string; say which steps can run at the same time], "rejected"?: [{"option": string, "why": string}], "technical"?: [string (a technical note)], "questions"?: [{"topic": string, "ask": string, "context"?: string, "options"?: [{"label": string, "tradeoff": string}], "recommendation": {"choice": string (${ALIGN_OPTIONS_RULE}), "why": string}, "basedOn"?: [string (the findings it rests on: "f1" is the first finding above)], "shapes"?: [string (the approach steps its answer shapes: "a1" is the first step)], "spec"?: string (the promise's §id)${visual}}]${visual}}`;
}
export const ALIGN_FILE_SCHEMA = alignFileSchema();

// ── Operations ───────────────────────────────────────────────────────────────

/**
 * The change-request mark (§chat.alignment/tool): the agent records that the user's latest prompt asks
 * for something to be built, fixed or changed. It touches no document; only the settle nudge reads it,
 * from the call's arguments, for the run it is made in.
 */
export const CHANGE_REQUEST_OP = "change_request" as const;
/** The mark's whole answer when it is alone in its call; before other ops it opens their answer. */
export const CHANGE_REQUEST_TEXT = "Marked as a change request.";

/**
 * Whether an `align` call's arguments mark the run as a change request for the settle nudge: they name
 * any op other than `get` or `guide` (the mark itself, create, import or a document op), refused or not.
 */
export function marksChangeRequest(args: unknown): boolean {
	const ops = isRecord(args) && Array.isArray(args.ops) ? (args.ops as unknown[]) : [];
	// The align tool's guide op (align-slim.ts) reads rules, like get: it marks nothing.
	return ops.some((o) => isRecord(o) && typeof o.op === "string" && o.op !== "get" && o.op !== "guide");
}

export const ALIGN_OPS = [
	"create",
	"import",
	"add",
	"edit",
	"edit_question",
	"edit_rejected",
	"edit_doc",
	"remove",
	"decide",
	"accept",
	"accept_all",
	"reopen",
	"drop_question",
	"drop_alignment",
	"status",
	"fix",
	"exempt",
	CHANGE_REQUEST_OP,
	"get",
] as const;
/** The adversarial review's ops: accepted, and in the schema, only with the `adversarial-review` flag on. */
export const ALIGN_REVIEW_OPS = ["review", "close_blocker"] as const;
export type AlignOpName = (typeof ALIGN_OPS)[number] | (typeof ALIGN_REVIEW_OPS)[number];

/**
 * Each op's fields: `required` must be present, `optional` may be; nothing else is taken. `atLeast`:
 * the op needs this many of its optional fields. align-tool.ts builds the JSON schema's branch per
 * op from the same table, so the schema and this check can't disagree (smoke.mjs pins it).
 */
export const ALIGN_OP_FIELDS: Record<AlignOpName, { required: readonly string[]; optional: readonly string[]; atLeast?: number }> = {
	create: { required: ["title", "summary"], optional: ["findings", "approach", "rejected", "technical", "questions", "differences"] },
	import: { required: ["path"], optional: [] },
	add: { required: [], optional: ["findings", "approach", "rejected", "technical", "questions"], atLeast: 1 },
	edit: { required: ["id", "text"], optional: [] },
	edit_question: { required: ["q"], optional: ["topic", "ask", "context", "options", "recommendation", "basedOn", "shapes", "spec", "finding"], atLeast: 1 },
	edit_rejected: { required: ["id"], optional: ["option", "why"], atLeast: 1 },
	edit_doc: { required: [], optional: ["title", "summary"], atLeast: 1 },
	remove: { required: ["ids"], optional: [] },
	decide: { required: ["q", "decision"], optional: ["by", "reason", "reasonBy", "basis", "rule", "outcome"] },
	accept: { required: ["qs"], optional: ["by", "reason", "reasonBy"] },
	accept_all: { required: [], optional: ["by", "reason", "reasonBy"] },
	reopen: { required: ["q"], optional: [] },
	drop_question: { required: ["q", "reason"], optional: [] },
	drop_alignment: { required: ["reason"], optional: [] },
	status: { required: ["to"], optional: [] },
	fix: { required: ["q", "step"], optional: ["worker"] },
	exempt: { required: ["reason"], optional: [] },
	change_request: { required: [], optional: ["note"] },
	get: { required: [], optional: [] },
	review: { required: ["phase", "state", "reason"], optional: ["model", "blockers"] },
	close_blocker: { required: ["phase", "id", "by", "evidence"], optional: [] },
};

/**
 * The ops' extra fields in a session started with Visuals on (§chat.alignment/visuals): in the schema and
 * accepted only then. A question's `visual` (in create's and add's questions) follows the same switch.
 */
export const ALIGN_VISUAL_FIELDS: Partial<Record<AlignOpName, readonly string[]>> = {
	create: ["visual"],
	edit_question: ["visual"],
	edit_doc: ["visual"],
};

/** Op names models reach for, and what to use instead. */
const OP_MEANT: Record<string, string> = {
	delete: 'use {op: "remove", ids: [...]} for findings, steps and rejected alternatives, or drop_question for a question',
	add_question: 'use {op: "add", questions: [...]}',
	add_questions: 'use {op: "add", questions: [...]}',
	drop: 'use drop_question {q, reason} for one question, or drop_alignment {reason} for the whole alignment',
	create_from_file: 'use {op: "import", path}',
	accept_open: 'use {op: "accept_all"}',
};

/**
 * An op that is one of the older shapes (or a near miss) gets a message naming the op meant, before
 * the generic field check would only list the allowed fields.
 */
function opShapeHint(o: Record<string, unknown>): string | undefined {
	switch (o.op) {
		case "create":
			if (o.fromFile !== undefined || o.path !== undefined) return 'a file is imported with {op: "import", path: "/absolute/path.json"}, never create';
			return undefined;
		case "edit": {
			const id = typeof o.id === "string" ? o.id : undefined;
			if (id === undefined && (o.title !== undefined || o.summary !== undefined)) return 'the title and summary are changed with {op: "edit_doc", title?, summary?}';
			if (id !== undefined && itemKind(id) === "q") return `a question is changed with {op: "edit_question", q: "${id}", topic?, ask?, context?, options?, recommendation?, basedOn?, shapes?}`;
			if (id !== undefined && itemKind(id) === "x") return `a rejected alternative is changed with {op: "edit_rejected", id: "${id}", option?, why?}`;
			return undefined;
		}
		case "edit_doc":
			if (o.differences !== undefined) return "a card of differences is marked when it is made (create or import), and never after";
			return undefined;
		case "accept":
			if (o.q === "open" || (Array.isArray(o.q) && o.q.length === 1 && o.q[0] === "open")) return 'every open question is accepted with {op: "accept_all"}; accept takes qs: ["q1", ...]';
			return undefined;
		default:
			return undefined;
	}
}

export interface AlignEnv {
	/** Model making this call, if known at execution. Not supplied by the operation. */
	callerModel?: string;
	/** ISO timestamp stamped on decisions, drops and the document. */
	now: string;
	/** Reads an import's file (an absolute path). */
	readFile(path: string): string;
	/** Present only with the `adversarial-review` flag on: the review ops and guards apply. */
	review?: AlignReviewEnv;
	/** The session started with Visuals on: the visual fields are taken (ALIGN_VISUAL_FIELDS). */
	visuals?: boolean;
	/** The writing style now; a changing call records it on the document (absent: the field is left as it was). */
	style?: AlignDocStyle;
}

/** A worker tuple as the reviewer route names it. */
export interface AlignWorker {
	backend: string;
	model: string;
	effort: string;
}

/** The chat's reviewer as routed now (primary, else its fallback, else nobody). */
export interface AlignReviewerSlot {
	/** The worker to spawn, or null: neither can run. */
	use: AlignWorker | null;
	via: "primary" | "fallback" | "none";
	/** While on the primary: the fallback that may be tried once if the spawn fails, else null. */
	retry: AlignWorker | null;
	/** Why it is off its primary (fallback or none), as the user reads it: the card's status. */
	reason?: string;
	/** The same, as the agent reads it (routing.ts agentSlotReason): a model the user's settings turned off is never named. */
	agentReason?: string;
}

export interface AlignReviewEnv {
	/** The chat's reviewer now; null when its subagent profile names none (Reviewer: None). */
	reviewer(): AlignReviewerSlot | null;
	/** What a started review's result says beyond the echo: the worker to spawn and the filled prompt. */
	startText(doc: AlignDocument, phase: AlignReviewPhase, slot: AlignReviewerSlot): string;
}

export const workerLine = (w: AlignWorker): string => `${w.backend} · ${w.model} · ${w.effort}`;

export interface AlignOutcome {
	details: AlignDetails;
	/** An explicit go-ahead, not a late review's automatic return to implementing. */
	goAhead?: boolean;
	/** The documents a `get` showed, and `text` with others in their place: a card of differences as its work's record has it. */
	read?: AlignDocument[];
	say?(shown: readonly AlignDocument[]): string;
	/** The tool result's text: the compact echo, plus markdown for `get`. */
	text: string;
}

const DOC_ID = /^al_(\d+)$/;

/** The next `al_N` on this branch: one past the highest seen. */
export function nextDocId(docs: readonly AlignDocument[]): string {
	let max = 0;
	for (const doc of docs) {
		const m = DOC_ID.exec(doc.id);
		if (m) max = Math.max(max, Number(m[1]));
	}
	return `al_${max + 1}`;
}

function itemKind(id: string): "f" | "a" | "x" | "q" | "t" | undefined {
	const m = /^([faxqt])[1-9]\d*$/.exec(id);
	return m ? (m[1] as "f" | "a" | "x" | "q" | "t") : undefined;
}

function freshDoc(id: string, input: AlignDocInput, now: string, model?: string): AlignDocument {
	const doc: AlignDocument = {
		id,
		title: input.title,
		summary: input.summary,
		findings: [],
		approach: [],
		rejected: [],
		questions: [],
		phase: "open",
		next: { f: 0, a: 0, x: 0, q: 0 },
		rev: 1,
		createdAt: now,
		updatedAt: now,
	};
	addItems(doc, input, model);
	if (input.visual) doc.visual = input.visual;
	if (input.differences) doc.differences = { draft: input.differences, released: [] };
	return doc;
}

/** Append items with fresh ids; returns the ids, in order. */
function addItems(doc: AlignDocument, input: Pick<AlignDocInput, "findings" | "approach" | "rejected" | "technical" | "questions">, model?: string): string[] {
	const ids: string[] = [];
	for (const t of input.findings) {
		const id = `f${++doc.next.f}`;
		doc.findings.push({ id, text: t });
		ids.push(id);
	}
	for (const t of input.approach) {
		const id = `a${++doc.next.a}`;
		doc.approach.push({ id, text: t });
		ids.push(id);
	}
	for (const r of input.rejected) {
		const id = `x${++doc.next.x}`;
		doc.rejected.push({ id, option: r.option, why: r.why });
		ids.push(id);
	}
	for (const t of input.technical) {
		const id = `t${(doc.next.t = (doc.next.t ?? 0) + 1)}`;
		(doc.technical ??= []).push({ id, text: t });
		ids.push(id);
	}
	for (const q of input.questions) {
		const id = `q${++doc.next.q}`;
		doc.questions.push({ id, ...q, ...(model ? { recommendedBy: model } : {}) });
		ids.push(id);
	}
	return ids;
}

/** How many visuals a document carries, its questions' and its own. */
const visualCount = (doc: AlignDocument): number => doc.questions.filter((q) => q.visual).length + (doc.visual ? 1 : 0);

function findQuestion(doc: AlignDocument, id: unknown, where: string): AlignQuestion {
	need(typeof id === "string" && itemKind(id) === "q", `${where}: q must be a question id like "q3"`);
	const q = doc.questions.find((x) => x.id === id);
	need(q !== undefined, `${where}: ${doc.id} has no question ${id} (it has ${doc.questions.map((x) => x.id).join(", ") || "none"})`);
	return q!;
}

function docList(docs: readonly AlignDocument[]): string {
	return docs.map((doc) => `${doc.id} "${doc.title}"`).join(", ");
}

/** A question id must be one ("q3"), never a list or "open". `where` names the field. */
function questionIdOf(value: unknown, where: string): string {
	need(typeof value === "string" && itemKind(value) === "q", `${where} must be one question id like "q3"`);
	return value as string;
}

/** The call's shape and each op's fields; the first problem throws. */
function checkedOps(input: unknown, allowed: readonly string[], visuals = false): (Record<string, unknown> & { op: AlignOpName })[] {
	// A bare op, or a list of them, without the wrapper: the one mistake the schema's shape invites.
	if (Array.isArray(input) || (isRecord(input) && typeof input.op === "string" && input.ops === undefined)) {
		throw new AlignError('wrap ops in {ops: [...]}: align takes {doc?, ops: [{op: ...}, ...]}');
	}
	need(isRecord(input), "align takes {doc?, ops: [...]}");
	const params = input as Record<string, unknown>;
	onlyKeys(params, ["doc", "ops"], "align");
	need(Array.isArray(params.ops) && params.ops.length > 0, "ops must be a non-empty array of operations");
	return (params.ops as unknown[]).map((op, i) => {
		need(isRecord(op), `ops[${i}] must be an object with an "op" field`);
		const o = op as Record<string, unknown>;
		if (typeof o.op === "string" && !allowed.includes(o.op) && OP_MEANT[o.op] !== undefined) {
			throw new AlignError(`ops[${i}].op "${o.op}" is not an op: ${OP_MEANT[o.op]}`);
		}
		need(typeof o.op === "string" && allowed.includes(o.op), `ops[${i}].op must be one of ${allowed.join(", ")}`);
		const where = `ops[${i}] (${o.op})`;
		const hint = opShapeHint(o);
		if (hint !== undefined) throw new AlignError(`${where}: ${hint}`);
		const fields = ALIGN_OP_FIELDS[o.op as AlignOpName];
		const visualFields = visuals ? (ALIGN_VISUAL_FIELDS[o.op as AlignOpName] ?? []) : [];
		onlyKeys(o, ["op", ...fields.required, ...fields.optional, ...visualFields], where);
		for (const key of fields.required) need(o[key] !== undefined, `${where}: ${key} is required`);
		if (fields.atLeast !== undefined) {
			const optional = [...fields.optional, ...visualFields];
			need(optional.filter((k) => o[k] !== undefined).length >= fields.atLeast, `${where}: give at least one of ${optional.join(", ")}`);
		}
		return o as Record<string, unknown> & { op: AlignOpName };
	});
}

/**
 * Apply one tool call to the branch's documents, atomically: every op is validated before
 * anything is kept, and the first problem throws AlignError. Pure apart from `env.readFile`.
 */
export function applyAlignCall(docs: readonly AlignDocument[], input: unknown, env: AlignEnv): AlignOutcome {
	const visuals = env.visuals === true;
	const ops = checkedOps(input, env.review ? [...ALIGN_OPS, ...ALIGN_REVIEW_OPS] : ALIGN_OPS, visuals);
	const model = modelId(env.callerModel);
	const params = input as Record<string, unknown>;
	/** Extra result paragraphs: review instructions, reminders and safety notices. */
	const extra: string[] = [];

	// The change-request mark touches no document: alone, or before the call's other ops (`lead` of them).
	let lead = 0;
	while (lead < ops.length && ops[lead]!.op === CHANGE_REQUEST_OP) {
		if (ops[lead]!.note !== undefined) text(ops[lead]!.note, `ops[${lead}] (${CHANGE_REQUEST_OP}): note`);
		lead++;
	}
	const late = ops.findIndex((o, i) => i >= lead && o.op === CHANGE_REQUEST_OP);
	need(late < 0, `ops[${late}] (${CHANGE_REQUEST_OP}): the mark comes alone or before the call's other ops`);
	if (lead === ops.length) return { details: { v: 1, changes: [], line: "" }, text: CHANGE_REQUEST_TEXT };
	const marked = lead > 0 ? `${CHANGE_REQUEST_TEXT}\n` : "";

	// An exemption touches no document and stands alone.
	if (ops.some((o) => o.op === "exempt")) {
		need(ops.length === 1, `exempt stands alone in its call${lead > 0 ? " (make the change-request mark in a call of its own)" : ""}`);
		const reason = oneLine(text(ops[0]!.reason, "ops[0] (exempt): reason"));
		return {
			details: { v: 1, changes: [], line: "", exempt: { why: reason } },
			text: [`Recorded: no alignment needed — ${/[.!?]$/.test(reason) ? reason : `${reason}.`}`, ...otherDocsLine(docs, undefined)].join("\n"),
		};
	}

	const starts = ops.filter((o) => o.op === "create" || o.op === "import").length;
	const first = ops[lead]!.op;
	need(starts === 0 || (starts === 1 && (first === "create" || first === "import")), `create or import must be the first op${lead > 0 ? " after the change-request mark" : ""}, once per call`);
	const creates = starts === 1;
	const onlyGets = ops.every((o) => o.op === "get" || o.op === CHANGE_REQUEST_OP);

	let doc: AlignDocument | undefined;
	const changes: AlignChange[] = [];
	/** The questions this call wrote, or whose options or recommendation it set: the only ones checkOptions judges. */
	const written = new Set<string>();
	/** The questions of a card of differences this call asked, or changed what they ask about or offer. */
	const asked = new Set<string>();
	let importPath: string | undefined;
	/** The written questions that broke the rule when an op recorded their answer, which is kept as it stood then. */
	const recorded = new Map<string, { what: string; fixes: string[] }>();
	const judgeRecorded = (q: AlignQuestion, where: string): void => {
		const fault = written.has(q.id) && !recorded.has(q.id) ? optionFaults(q) : undefined;
		if (fault) recorded.set(q.id, { what: `${fault.what}, when ${where} records its answer`, fixes: [...fault.fixes, "make the fix before the op that records the answer"] });
	};
	if (creates) {
		const o = ops[lead]!;
		let parsed: AlignDocInput;
		if (o.op === "import") {
			const path = text(o.path, `ops[${lead}] (import): path`);
			need(path.startsWith("/") || path.startsWith("~/"), `ops[${lead}] (import): path must be absolute (e.g. "/tmp/align-plan.json"), not "${path}"`);
			let raw: string;
			try {
				raw = env.readFile(path);
			} catch (error) {
				throw new AlignError(`import ${path}: cannot read it (${error instanceof Error ? error.message : String(error)})`);
			}
			let json: unknown;
			try {
				json = JSON.parse(raw);
			} catch (error) {
				// Only where it broke, never the parser's quote of the file's first bytes: the path may
				// have been pointed at something that isn't an alignment at all.
				const at = /position (\d+)/.exec(error instanceof Error ? error.message : "")?.[1];
				throw new AlignError(`import ${path}: not valid JSON${at ? ` (near position ${at})` : ""}`);
			}
			importPath = path;
			parsed = parseDocInput(json, `import ${path}`, visuals);
		} else {
			parsed = parseDocInput(Object.fromEntries([...DOC_INPUT_KEYS, ...(visuals ? ["visual"] : [])].map((k) => [k, o[k]])), `ops[${lead}] (create)`, visuals);
		}
		doc = freshDoc(nextDocId(docs), parsed, env.now, o.op === "import" ? undefined : model);
		for (const q of doc.questions) (written.add(q.id), asked.add(q.id));
		changes.push(o.op === "import" ? { kind: "created", fromFile: true } : { kind: "created" });
	} else {
		const open = openDocsOf(docs);
		if (params.doc !== undefined) {
			const id = text(params.doc, "doc");
			const found = docs.find((d) => d.id === id);
			need(found !== undefined, `No alignment ${id} on this branch${docs.length ? ` (there are ${docList(docs)})` : ""}`);
			doc = structuredClone(found!);
		} else if (open.length === 1) {
			doc = structuredClone(open[0]!);
		} else if (!onlyGets) {
			need(open.length > 0, "No open alignment to change: create one first");
			throw new AlignError(`Name the alignment: doc is required while several are open (${docList(open)})`);
		}
	}

	const gets: AlignDocument[] = [];
	for (let i = lead + (creates ? 1 : 0); i < ops.length; i++) {
		const o = ops[i]!;
		const where = `ops[${i}] (${o.op})`;
		if (o.op === "get") continue;
		const d = doc!;
		// A late diff review may run on a done alignment (the card's Review Implementation after a skip).
		const lateReview = o.op === "review" && o.phase === "diff" && d.phase === "done";
		// A card of differences may be finished while the changes it asked for are still being made.
		const lateFix = o.op === "fix" && d.phase === "done";
		if (isTerminal(d) && !(o.op === "status" && o.to === "open") && !lateReview && !lateFix) {
			throw new AlignError(`${where}: ${d.id} is ${d.phase}; move it back with {op: "status", to: "open"} first`);
		}
		switch (o.op) {
			case "add": {
				const ids = addItems(d, {
					findings: o.findings === undefined ? [] : list(o.findings, `${where}: findings`, text),
					approach: o.approach === undefined ? [] : list(o.approach, `${where}: approach`, text),
					rejected: o.rejected === undefined ? [] : list(o.rejected, `${where}: rejected`, rejectedInput),
					technical: o.technical === undefined ? [] : list(o.technical, `${where}: technical`, text),
					questions: o.questions === undefined ? [] : list(o.questions, `${where}: questions`, (q, at) => questionInput(q, at, visuals)),
				}, model);
				need(ids.length > 0, `${where}: nothing to add (every list is empty)`);
				for (const id of ids) (written.add(id), asked.add(id));
				changes.push({ kind: "added", ids });
				break;
			}
			case "edit": {
				const id = text(o.id, `${where}: id`);
				const kind = itemKind(id);
				need(kind === "f" || kind === "a" || kind === "t", `${where}: id must be a finding (fN), an approach step (aN) or a technical note (tN); questions take edit_question, rejected alternatives edit_rejected, the title and summary edit_doc`);
				const item = (kind === "f" ? d.findings : kind === "a" ? d.approach : (d.technical ?? [])).find((x) => x.id === id);
				need(item !== undefined, `${where}: ${d.id} has no ${id}`);
				item!.text = text(o.text, `${where}: text`);
				changes.push({ kind: "edited", ids: [id] });
				break;
			}
			case "edit_question":
				changes.push({ kind: "edited", ids: [editQuestion(d, o, where, visuals, model)] });
				if (o.options !== undefined || o.recommendation !== undefined) written.add(o.q as string);
				if (o.finding !== undefined || (o.options !== undefined && d.questions.find((q) => q.id === o.q)?.finding !== undefined)) asked.add(o.q as string);
				break;
			case "edit_rejected": {
				const id = text(o.id, `${where}: id`);
				need(itemKind(id) === "x", `${where}: id must be a rejected alternative like "x1"`);
				const item = d.rejected.find((x) => x.id === id);
				need(item !== undefined, `${where}: ${d.id} has no ${id}`);
				if (o.option !== undefined) item!.option = text(o.option, `${where}: option`);
				if (o.why !== undefined) item!.why = text(o.why, `${where}: why`);
				changes.push({ kind: "edited", ids: [id] });
				break;
			}
			case "edit_doc": {
				const ids: string[] = [];
				if (o.title !== undefined) {
					d.title = oneLine(text(o.title, `${where}: title`));
					ids.push("title");
				}
				if (o.summary !== undefined) {
					d.summary = oneLine(text(o.summary, `${where}: summary`));
					ids.push("summary");
				}
				if (visuals && o.visual !== undefined) {
					// null removes it.
					if (o.visual === null) delete d.visual;
					else d.visual = visualInput(o.visual, `${where}: visual`);
					ids.push("visual");
				}
				changes.push({ kind: "edited", ids });
				break;
			}
			case "remove": {
				const ids = list(o.ids, `${where}: ids`, text);
				need(ids.length > 0, `${where}: ids must name at least one item`);
				for (const id of ids) {
					const kind = itemKind(id);
					need(kind === "f" || kind === "a" || kind === "x" || kind === "t", `${where}: ${id} can't be removed (findings fN, approach aN, rejected xN and technical notes tN only; a question takes drop_question)`);
					const key = kind === "f" ? "findings" : kind === "a" ? "approach" : kind === "x" ? "rejected" : "technical";
					const items: readonly { id: string }[] = d[key] ?? [];
					const kept = items.filter((item) => item.id !== id);
					need(kept.length < items.length, `${where}: ${d.id} has no ${id}`);
					(d as unknown as Record<string, { id: string }[]>)[key] = kept;
				}
				const unlinked = unlinkRemoved(d, ids);
				if (unlinked !== undefined) extra.push(unlinked);
				changes.push({ kind: "removed", ids });
				break;
			}
			case "decide": {
				const q = findQuestion(d, questionIdOf(o.q, `${where}: q`), where);
				need(!q.dropped, `${where}: ${q.id} is dropped; reopen it first`);
				const basis = o.basis === undefined ? "unknown" : o.basis;
				need(isBasis(basis), `${where}: basis must be ${DECISION_BASES.join(", ")}`);
				need(basis !== "automatic" || nonEmpty(o.rule), `${where}: automatic needs the rule that made this decision`);
				need(basis === "automatic" || o.rule === undefined, `${where}: rule is only for an automatic decision`);
				need(basis !== "delegated" || o.by === undefined, `${where}: delegated means the agent chose, not a person; omit by`);
				judgeRecorded(q, where);
				recordDecision(q, oneLine(text(o.decision, `${where}: decision`)), env.now, where, {
					basis, ...choiceDetails(o, where, extra),
					...(o.rule !== undefined ? { rule: oneLine(text(o.rule, `${where}: rule`)) } : {}),
					...outcomeInput(d, o.outcome, where),
				}, model, extra);
				changes.push({ kind: "decided", q: q.id });
				break;
			}
			case "accept":
			case "accept_all": {
				let targets: AlignQuestion[];
				if (o.op === "accept_all") {
					targets = openQuestionsOf(d);
					need(targets.length > 0, `${where}: ${d.id} has no open questions to accept`);
				} else {
					const ids = list(o.qs, `${where}: qs`, questionIdOf);
					need(ids.length > 0, `${where}: qs must name at least one question`);
					targets = ids.map((id) => findQuestion(d, id, where));
					for (const q of targets) need(!q.dropped, `${where}: ${q.id} is dropped; reopen it first`);
				}
				// Naming a question twice is one mistake, not two acceptances; naming a decided one would
				// replace the user's own answer with the recommendation, silently.
				const dup = targets.find((q, i) => targets.indexOf(q) !== i);
				need(dup === undefined, `${where}: ${dup?.id} is named twice`);
				const details = choiceDetails(o, where, extra);
				for (const q of targets) {
					judgeRecorded(q, where);
					const picked = recommendedOption(q);
					const outcome = picked === undefined ? undefined : q.options![picked]!.outcome;
					need(q.finding === undefined || outcome !== undefined, `${where}: ${q.id}'s recommendation doesn't say whether it accepts what was built: record the answer with decide and its outcome`);
					recordDecision(q, q.recommendation.choice, env.now, where, { basis: "accepted-recommendation", ...details, ...(outcome ? { outcome } : {}) }, model, extra);
				}
				changes.push({ kind: "accepted", qs: targets.map((q) => q.id) });
				break;
			}
			case "reopen": {
				const q = findQuestion(d, questionIdOf(o.q, `${where}: q`), where);
				need(q.decision !== undefined || q.dropped !== undefined, `${where}: ${q.id} is already open`);
				retireDecision(q);
				delete q.dropped;
				changes.push({ kind: "reopened", q: q.id });
				break;
			}
			case "drop_question": {
				const q = findQuestion(d, questionIdOf(o.q, `${where}: q`), where);
				const reason = oneLine(text(o.reason, `${where}: reason`));
				need(!q.dropped, `${where}: ${q.id} is already dropped`);
				retireDecision(q);
				q.dropped = { why: reason, at: env.now };
				changes.push({ kind: "question-dropped", q: q.id });
				break;
			}
			case "drop_alignment":
				d.phase = "dropped";
				d.droppedWhy = oneLine(text(o.reason, `${where}: reason`));
				changes.push({ kind: "dropped" });
				break;
			case "status": {
				const to = o.to;
				need(to === "implementing" || to === "done" || to === "open", `${where}: to must be implementing, done or open`);
				const open = openQuestionsOf(d);
				// On a card of differences the user may go ahead with what they answered, and again after answering more or taking the recommendations.
				const partly = to === "implementing" && d.differences !== undefined;
				if (partly && open.length > 0) need(answeredOn(d), `${where}: no question on ${d.id} is answered: there is nothing to go ahead with`);
				if (to !== "open") {
					need(
						open.length === 0 || partly,
						`${where}: ${d.id} still has ${open.length} open question${open.length === 1 ? "" : "s"} (${open.map((q) => q.id).join(", ")}): only once the user has answered ${open.length === 1 ? "it" : "them"} (decide), taken your recommendation (accept) or it no longer applies (drop_question), earlier in the same call`,
					);
				}
				if (env.review && to === "implementing") {
					need(d.review?.plan?.state !== "running", `${where}: ${d.id}'s plan review is running: record its verdict (review, phase plan) before implementing`);
				}
				if (env.review && to === "done") {
					const running = runningReviewsOf(d);
					need(running.length === 0, `${where}: ${d.id}'s ${running.join(" and ")} review is running: record its verdict (review) before done`);
					const open = openBlockersOf(d);
					need(
						open.length === 0,
						`${where}: ${d.id} still has ${open.length} open blocker${open.length === 1 ? "" : "s"} (${open.map((b) => `${b.phase} ${b.blocker.id}`).join(", ")}): close each with close_blocker — its check passing, concrete counter-evidence, or the user's explicit waiver in their words — before done`,
					);
				}
				const phase: AlignPhase = to;
				need(d.phase !== phase || partly, `${where}: ${d.id} is already ${to === "open" ? "open" : to}`);
				d.phase = phase;
				if (to === "implementing") releaseAnswers(d);
				delete d.droppedWhy;
				changes.push({ kind: "status", to });
				break;
			}
			case "fix":
				changes.push({ kind: "edited", ids: [recordFix(d, o, where, env.now)] });
				break;
			case "review":
				applyReview(d, o, where, env, changes, extra);
				break;
			case "close_blocker":
				closeBlocker(d, o, where, env, changes);
				break;
		}
	}
	if (ops.some((o) => o.op === "get")) {
		if (doc) gets.push(doc);
		else gets.push(...openDocsOf(docs));
	}

	const changed = changes.length > 0;
	if (doc && changed) {
		checkLinks(doc);
		checkOptions(doc, written, recorded, importPath);
		settleReleased(doc);
		checkDifferences(doc, asked, importPath !== undefined ? `import ${importPath}` : creates ? `ops[${lead}] (create)` : doc.id);
		const n = visualCount(doc);
		need(n <= ALIGN_VISUALS_MAX, `${doc.id} would carry ${n} visuals: at most ${ALIGN_VISUALS_MAX} per alignment (its questions' and its own); remove one with edit_question or edit_doc {visual: null}`);
		// The style in effect at the document's latest change (§chat.alignment/document); "default" is Technical.
		if (env.style !== undefined) doc.style = env.style;
	}
	if (doc && changed && !creates) {
		doc.rev += 1;
		doc.updatedAt = env.now;
	}
	// A start without a drawing in a Visuals chat: said at the moment it can still be added (§chat.alignment/visuals).
	if (doc && creates && visuals && visualCount(doc) === 0) {
		extra.push(`${doc.id} has no visual. Visuals are on: if a question is about a screen, or the change is a flow, draw it now with edit_question {q, visual} or edit_doc {visual}, before you reply.`);
	}
	const decidedOther = doc ? decidedOtherLine(doc, changes) : undefined;
	if (decidedOther !== undefined) extra.push(decidedOther);
	const goAhead = ops.some((o) => o.op === "status" && o.to === "implementing");
	const answers = changes.some((c) => c.kind === "decided" || c.kind === "accepted");
	const acts = !!doc?.differences && answeredOn(doc) && (goAhead || (openQuestionsOf(doc).length === 0 && (answers || changes.some((c) => c.kind === "question-dropped"))));
	if (doc?.differences && (acts || answers)) extra.push(answersLine(doc, acts));
	const after = doc && changed ? upsert(docs, doc) : docs;
	const details: AlignDetails = { v: 1, changes, line: changeLine(changes) };
	if (doc && changed) details.doc = doc;
	const lines = doc ? echoLines(after, doc.id, changed ? details.line : "") : [gets.length === 0 ? "No open alignments on this branch." : ""];
	if (!doc) lines.push(...otherDocsLine(after, undefined));
	const body = (shown: readonly AlignDocument[]) => (shown.length > 0 ? `\n\n${shown.map((doc) => toMarkdown(doc, true)).join("\n\n---\n\n")}` : "");
	const more = extra.length > 0 ? `\n\n${extra.join("\n\n")}` : "";
	const say = (shown: readonly AlignDocument[]) => `${marked}${lines.filter((l) => l !== "").join("\n")}${body(shown)}${more}`.trim();
	return { details, ...(goAhead ? { goAhead } : {}), ...(gets.length ? { read: gets, say } : {}), text: say(gets) };
}

function reviewPhaseOf(value: unknown, where: string): AlignReviewPhase {
	need(value === "plan" || value === "diff", `${where}: phase must be plan or diff`);
	return value as AlignReviewPhase;
}

function blockerInput(value: unknown, where: string): { title: string; check: string } {
	need(isRecord(value), `${where} must be an object {title, check}`);
	const v = value as Record<string, unknown>;
	onlyKeys(v, ["title", "check"], where);
	return { title: oneLine(text(v.title, `${where}.title`)), check: oneLine(text(v.check, `${where}.check`)) };
}

/**
 * The review op: start a phase (reserving its slot before the reviewer spawns), skip it, or record
 * a running phase's verdict. A used phase (any state but skipped) never starts again.
 */
function applyReview(d: AlignDocument, o: Record<string, unknown>, where: string, env: AlignEnv, changes: AlignChange[], extra: string[]): void {
	const review = env.review!;
	const phase = reviewPhaseOf(o.phase, `${where}: phase`);
	const state = o.state;
	need(typeof state === "string" && (ALIGN_REVIEW_STATES as readonly string[]).includes(state), `${where}: state must be one of ${ALIGN_REVIEW_STATES.join(", ")}`);
	const reason = oneLine(text(o.reason, `${where}: reason`));
	const entry = d.review?.[phase];
	const record = (next: AlignReviewEntry) => {
		d.review = { ...(d.review ?? {}), [phase]: next };
		changes.push({ kind: "review", phase, state: next.state });
	};
	const model = o.model === undefined ? undefined : oneLine(text(o.model, `${where}: model`));
	if (state !== "blocking") need(o.blockers === undefined, `${where}: only a blocking verdict takes blockers`);
	switch (state as AlignReviewState) {
		case "running": {
			need(!reviewUsed(entry), `${where}: ${d.id}'s ${phase} review already ran (${entry?.state}); there is no second round`);
			need(o.model === undefined, `${where}: model is set from the chat's reviewer route at start; pass it with the verdict if the fallback ran`);
			if (phase === "plan") need(d.phase === "open", `${where}: the plan phase is over (${d.id} is ${d.phase}); review the diff instead`);
			else need(d.phase === "implementing" || d.phase === "done", `${where}: the diff is reviewed while implementing (or after done); ${d.id} is ${alignStatus(d)}`);
			const slot = review.reviewer();
			need(slot !== null, `${where}: this chat's subagent profile names no reviewer (Reviewer: None); record {op: "review", phase: "${phase}", state: "skipped", reason: "no reviewer configured"} instead`);
			if (slot!.use === null) {
				// The card names every model; the agent's copy names none the user's settings turned off.
				record({
					state: "incomplete",
					reason: `${NO_REVIEWER}: ${slot!.reason ?? "primary and fallback unavailable"}`,
					...(slot!.agentReason ? { agentReason: `${NO_REVIEWER}: ${slot!.agentReason}` } : {}),
					at: env.now,
				});
				extra.push(`The ${phase} review is INCOMPLETE: no reviewer can run (${slot!.agentReason ?? slot!.reason ?? "primary and fallback unavailable"}). Do not ask the user for a model; continue the work and say in your report that the ${phase} review could not run.`);
				return;
			}
			record({ state: "running", reason, model: workerLine(slot!.use!), at: env.now });
			extra.push(review.startText(d, phase, slot!));
			return;
		}
		case "skipped":
			need(!reviewUsed(entry), `${where}: ${d.id}'s ${phase} review already ran (${entry?.state}); a skip can't replace it`);
			need(o.model === undefined, `${where}: a skip names no model`);
			record({ state: "skipped", reason, at: env.now });
			return;
		default: {
			need(entry?.state === "running", `${where}: ${d.id}'s ${phase} review is ${entry ? entry.state : "not started"}; a verdict is recorded only for a running review (review, state running, first)`);
			let blockers: AlignBlocker[] | undefined;
			if (state === "blocking" && o.blockers !== undefined) {
				const input = list(o.blockers, `${where}: blockers`, blockerInput);
				if (input.length > 0) blockers = input.map((b, i) => ({ id: `b${i + 1}`, title: b.title, check: b.check }));
			}
			if (state === "blocking" && phase === "diff") need(blockers !== undefined, `${where}: a blocking diff verdict needs its blockers [{title, check}], each with the check that fails now`);
			const next: AlignReviewEntry = { state: state as AlignReviewState, reason, at: env.now };
			const who = model ?? entry!.model;
			if (who !== undefined) next.model = who;
			if (blockers) next.blockers = blockers;
			record(next);
			// A late blocker reopens a done alignment: the fixes are implementation work again.
			if (state === "blocking" && d.phase === "done") {
				d.phase = "implementing";
				changes.push({ kind: "status", to: "implementing" });
			}
		}
	}
}

/** close_blocker: one open blocker, closed by its passing check, counter-evidence, or the user's waiver. */
function closeBlocker(d: AlignDocument, o: Record<string, unknown>, where: string, env: AlignEnv, changes: AlignChange[]): void {
	const phase = reviewPhaseOf(o.phase, `${where}: phase`);
	const id = text(o.id, `${where}: id`);
	const by = o.by;
	need(typeof by === "string" && (ALIGN_BLOCKER_CLOSES as readonly string[]).includes(by), `${where}: by must be check (its check passes now), evidence (concrete counter-evidence) or waiver (the user's explicit words)`);
	const evidence = oneLine(text(o.evidence, `${where}: evidence`));
	const entry = d.review?.[phase];
	const blocker = entry?.blockers?.find((b) => b.id === id);
	need(blocker !== undefined, `${where}: ${d.id}'s ${phase} review has no blocker ${id}${entry?.blockers?.length ? ` (it has ${entry.blockers.map((b) => b.id).join(", ")})` : ""}`);
	need(!blocker!.closed, `${where}: ${phase} ${id} is already closed (${blocker!.closed?.by})`);
	const blockers = entry!.blockers!.map((b) => (b.id === id ? { ...b, closed: { by: by as AlignBlockerClose, evidence, at: env.now } } : b));
	d.review = { ...d.review, [phase]: { ...entry!, blockers, at: env.now } };
	changes.push({ kind: "blocker-closed", phase, id });
}

function editQuestion(d: AlignDocument, o: Record<string, unknown>, where: string, visuals = false, model?: string): string {
	const q = findQuestion(d, questionIdOf(o.q, `${where}: q`), where);
	if (o.topic !== undefined) q.topic = text(o.topic, `${where}: topic`);
	if (o.ask !== undefined) q.ask = text(o.ask, `${where}: ask`);
	for (const key of ["context", "spec"] as const) {
		const value = o[key];
		if (value === undefined) continue;
		need(typeof value === "string", `${where}: ${key} must be a string ("" clears it)`);
		if (value.trim() === "") delete q[key];
		else q[key] = value.trim();
	}
	if (o.finding !== undefined) {
		const finding = findingInput(o.finding, `${where}: finding`);
		need(finding === q.finding || !(q.decision || q.decisionHistory?.length), `${where}: ${q.id} has had an answer, which belongs to the difference it asked about (${q.finding ?? "none was named"}): drop it and ask about ${finding} in a new question`);
		q.finding = finding;
	}
	if (o.options !== undefined) {
		const options = list(o.options, `${where}: options`, option);
		if (options.length === 0) delete q.options;
		else q.options = options;
	}
	if (o.recommendation !== undefined) {
		q.recommendation = recommendation(o.recommendation, `${where}: recommendation`);
		if (model) q.recommendedBy = model;
		else delete q.recommendedBy;
	}
	if (visuals && o.visual !== undefined) {
		// null removes it.
		if (o.visual === null) delete q.visual;
		else q.visual = visualInput(o.visual, `${where}: visual`);
	}
	// A list replaces the old one; [] removes it.
	for (const [key, kind] of [["basedOn", "f"], ["shapes", "a"]] as const) {
		if (o[key] === undefined) continue;
		const ids = linkList(o[key], `${where}: ${key}`, kind);
		if (ids.length === 0) delete q[key];
		else q[key] = ids;
	}
	return q.id;
}

/**
 * Every question's links name a finding or step the document has: checked once the call's ops have run,
 * so a create or an add may link to items the same call adds. The first dangling link refuses the call.
 */
function checkLinks(doc: AlignDocument): void {
	const findings = new Set(doc.findings.map((f) => f.id));
	const steps = new Set(doc.approach.map((a) => a.id));
	for (const q of doc.questions) {
		for (const id of q.basedOn ?? [])
			need(findings.has(id), `${q.id}.basedOn names ${id}, which ${doc.id} has no finding for (its findings: ${[...findings].join(", ") || "none"})`);
		for (const id of q.shapes ?? [])
			need(steps.has(id), `${q.id}.shapes names ${id}, which ${doc.id} has no approach step for (its steps: ${[...steps].join(", ") || "none"})`);
	}
}

/**
 * Every question the call wrote fits optionFaults, judged once the call's ops have run, so one call may relabel an
 * option and change the recommendation with it. `recorded`: the misfits an op recorded an answer on before that,
 * which a later op can't undo. Every question at fault is named in the one refusal, with the ways out. A question
 * the call didn't write is never judged: an older one may break the rule.
 */
function checkOptions(doc: AlignDocument, written: ReadonlySet<string>, recorded: ReadonlyMap<string, { what: string; fixes: string[] }>, importPath?: string): void {
	const faults: string[] = [];
	const fixes = new Set<string>();
	for (const q of doc.questions) {
		const fault = recorded.get(q.id) ?? (written.has(q.id) ? optionFaults(q) : undefined);
		if (!fault) continue;
		faults.push(`- ${q.id} ${quoted(q.topic)} ${fault.what}`);
		for (const fix of fault.fixes) fixes.add(fix);
	}
	if (faults.length === 0) return;
	const from = importPath !== undefined ? `import ${importPath}: ` : "";
	const again = importPath !== undefined ? ". Have the worker that wrote the file correct only those lines (q1 is the file's first question), then import it again" : "";
	throw new AlignError(
		`${from}${faults.length} question${faults.length === 1 ? " breaks" : "s break"} the options rule: ${ALIGN_OPTIONS_RULE}.\n${faults.join("\n")}\nTo fix: ${[...fixes].join("; ")}${again}`,
	);
}

/**
 * Whether the user's recorded answer takes the recommendation, exactly (formatting and trailing
 * punctuation aside): its choice, the recommended option's label or letter ("b", "2b", "q2 b", "(b)",
 * "option b"), the letter then that label ("b — Label", "b: Label", "Label (b)"), or "your rec".
 * Anything more is the user's own words.
 */
function takesRecommendation(q: AlignQuestion, said: string): boolean {
	const t = bareLabel(said).replace(/[`"]/g, "").replace(/[.!]+$/, "").trim();
	if (t === bareLabel(q.recommendation.choice) || /^(?:(?:take|go with) )?(?:your rec|your recommendation|the recommendation)$/.test(t)) return true;
	const i = recommendedOption(q);
	return i !== undefined && namesOption(q, t, i);
}

function namesOption(q: AlignQuestion, t: string, i: number): boolean {
	const label = bareLabel(q.options![i]!.label);
	const l = optionLetter(i);
	const n = q.id.slice(1);
	const letters = [l, `${n}${l}`, `${n} ${l}`, `q${n}${l}`, `q${n} ${l}`, `(${l})`, `option ${l}`];
	if (t === label || letters.includes(t) || t === `${label} (${l})`) return true;
	return letters.some((f) => t.length > f.length + label.length && t.startsWith(f) && t.endsWith(label) && /^\s*[—–:).,-]\s*$/.test(t.slice(f.length, t.length - label.length)));
}

// Align also runs without spec. Keep the portable record's local-reference guard here so a
// private explanation never even reaches the export prompt. Free text still needs safe wording.
const LOCAL_REF = /(?:\b(?:ag|al)_\d+\b|\b[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\b|\b(?:pi-)?session:|(?:^|\s)(?:~\/|\/(?:home|Users)\/|[A-Z]:\\Users\\))/i;
// Keep this identical to spec/core/fields.mjs: catch wrapped private paths, not project routes.
const HOME_PATH = /(?<![A-Za-z0-9./~\]})@#-])(?:~\/|\/(?:home|Users)\/)|(?<![A-Za-z0-9])[A-Za-z]:[\\/]+Users[\\/]|\bfile:\/\/[^/\s]*\/(?:home|Users)\//;
function safeDetail(value: string, actor = false): boolean {
	return !LOCAL_REF.test(value) && !HOME_PATH.test(value) && !/[\0-\x1f\x7f\u2028\u2029]/.test(value) && !(actor && /^(?:dec_|ag_|al_|session[_-])/i.test(value));
}

/** Historical and imported snapshots can predate the capture guard. Never offer their local
 * references to a spec writer or change an old decision's facts under its original id. */
export function projectSafeDecision(answer: RecordedDecision): boolean {
	return Object.entries(answer).every(([key, value]) => key === "id" || key === "supersedes" ||
		(typeof value === "string" && safeDetail(value, key === "by" || key === "reasonBy" || key === "recordedBy")));
}

function modelId(value: unknown): string | undefined {
	return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,127}$/.test(value) && safeDetail(value, true) ? value : undefined;
}

function choiceDetails(o: Record<string, unknown>, where: string, extra: string[]): Pick<RecordedDecision, "by" | "reason" | "reasonBy"> {
	need(o.reasonBy === undefined || o.reason !== undefined, `${where}: reasonBy needs a reason`);
	const details: Pick<RecordedDecision, "by" | "reason" | "reasonBy"> = {};
	for (const k of ["by", "reason", "reasonBy"] as const) {
		if (o[k] === undefined) continue;
		const value = oneLine(text(o[k], `${where}: ${k}`));
		if (safeDetail(value, k !== "reason") && (k !== "reasonBy" || details.reason)) details[k] = value;
		else extra.push(`${where}: decision kept without ${k} for privacy. Do not repeat private details.`);
	}
	return details;
}

/**
 * Freeze the answer with the question as it stood then. The option label can resolve a letter,
 * but neither a matching label nor a matching recommendation says anything about the basis.
 */
function recordDecision(q: AlignQuestion, answer: string, at: string, where: string, fields: Pick<RecordedDecision, "basis" | "by" | "reason" | "reasonBy" | "rule" | "outcome">, model: string | undefined, extra: string[]): void {
	need(!q.decision, `${where}: ${q.id} is already decided ("${q.decision?.text}"); reopen it first to replace that`);
	const normalized = bareLabel(answer).replace(/[`\"]/g, "").replace(/[.!]+$/, "").trim();
	const recommended = recommendedOption(q);
	const chosenOption = recommended !== undefined && answer === q.recommendation.choice
		? q.options![recommended]!.label
		: q.options?.find((_, i) => namesOption(q, normalized, i))?.label;
	const meant = chosenOption === undefined ? undefined : q.options!.find((o) => o.label === chosenOption)?.outcome;
	need(meant === undefined || fields.outcome === meant, `${where}: ${q.id}'s option "${chosenOption}" has outcome ${meant}, not ${fields.outcome}`);
	const previous = q.decisionHistory?.at(-1);
	const recommendation = oneLine(q.recommendation.choice);
	const rationale = oneLine(q.recommendation.why);
	q.decision = {
		id: `dec_${randomUUID()}`, text: oneLine(answer), ask: oneLine(q.ask),
		...(chosenOption ? { chosenOption: oneLine(chosenOption) } : {}),
		...(safeDetail(recommendation) ? {
			recommendation,
			...(safeDetail(rationale) ? { rationale } : {}),
			...(q.recommendedBy ? { recommendedBy: q.recommendedBy } : {}),
		} : {}),
		...fields, recordedBy: "agent", at,
		...(model ? { recordedByModel: model } : {}),
		...(model && fields.basis === "delegated" ? { decidedByModel: model } : {}),
		...(previous?.id ? { supersedes: previous.id } : {}),
		...(q.spec ? { target: q.spec } : {}),
	};
	if (!q.decision.rationale) {
		const omitted = q.decision.recommendation ? "rationale" : "recommendation and rationale";
		extra.push(`${q.id}: decision kept without ${omitted} for privacy. Do not repeat private details.`);
	}
}

/** A `decide`'s outcome: needed on a card of differences, and taken nowhere else. */
function outcomeInput(doc: AlignDocument, value: unknown, where: string): Pick<RecordedDecision, "outcome"> {
	if (!doc.differences) {
		need(value === undefined, `${where}: outcome is only for a card of differences`);
		return {};
	}
	need(value === "accept" || value === "change", `${where}: outcome is required on a card of differences: "accept" when the answer lets it stay as built, "change" when it is to be changed`);
	return { outcome: value as AlignAnswerOutcome };
}

function retireDecision(q: AlignQuestion): void {
	if (q.decision) (q.decisionHistory ??= []).push(q.decision);
	delete q.decision;
	// How far a change got belongs to the answer that asked for it.
	delete q.fix;
}

/** A worker's name as a fix keeps it. */
const FIX_NAME_MAX = 80;

/** Where each step an older card could be given is recorded now. */
const FIX_STEPS_MOVED: Record<string, string> = {
	fixed: "whoever made the change records it, as the result of that fix (spec_review), never the card",
	matches: "the reviewer who looked at it again records it, as a review (spec_review), never the card",
	differs: "the reviewer who looked at it again records it, as a review (spec_review), never the card; for the second round, reopen this question",
};

/**
 * The fix op: the change a question's current answer asks for went back to be made, on a card of differences. It is the
 * chat's record of who has it; that it was made, and what the new review found, are other callers' to say.
 */
function recordFix(d: AlignDocument, o: Record<string, unknown>, where: string, now: string): string {
	need(d.differences !== undefined, `${where}: ${d.id} is not a card of differences (AGREED.md section 4): only such a card records who has a change`);
	const q = findQuestion(d, questionIdOf(o.q, `${where}: q`), where);
	need(!q.dropped, `${where}: ${q.id} is dropped; reopen it and decide it first`);
	const decision = q.decision?.id;
	need(decision !== undefined, `${where}: ${q.id} ${q.decision ? "has an answer from before answers had ids; reopen it and" : "is open;"} decide it first`);
	const moved = typeof o.step === "string" ? FIX_STEPS_MOVED[o.step] : undefined;
	need(moved === undefined, `${where}: step ${o.step} is no longer recorded here: ${moved}`);
	need(o.step === ALIGN_FIX_STEP, `${where}: step must be ${ALIGN_FIX_STEP}`);
	const standing = answerStanding(d, q);
	need(standing === "released", `${where}: ${standing === "unknown" ? `it isn't known whether the user released ${q.id}'s answer` : `the user hasn't released ${q.id}'s answer yet`}: no fix is sent before every question is answered, or the user says to go ahead with what they answered (then set status implementing first)`);
	need(q.decision!.id === undefined || q.decision!.outcome !== "accept", `${where}: ${q.id}'s answer accepts what was built: there is nothing to fix`);
	const worker = o.worker === undefined ? undefined : oneLine(text(o.worker, `${where}: worker`));
	need(worker === undefined || (worker.length <= FIX_NAME_MAX && (/^ag_\d+$/.test(worker) || safeDetail(worker, true))), `${where}: worker must be the worker's ag_NN, "me" when you make the change, or a name only one of your workers has, at most ${FIX_NAME_MAX} characters, with no path or other private detail`);
	q.fix = { decision: decision!, step: ALIGN_FIX_STEP, at: now, ...(worker !== undefined ? { worker } : {}) };
	return q.id;
}

/** The approval pins the drafts as they stood (spec/AGREED.md section 4, "Landing"). */
const LANDING_HOLD = "While this branch's landing is queued or checking, change no promise and record no decision: fix, and write both once it has landed.";

const answeredOn = (doc: AlignDocument): boolean => liveQuestionsOf(doc).some((q) => q.decision);

/** After an answer or a go-ahead on a card of differences: whether to act on it now, and how (spec/AGREED.md section 4). */
function answersLine(doc: AlignDocument, acts: boolean): string {
	const open = openQuestionsOf(doc).map((q) => q.id).join(", ");
	const one = !open.includes(",");
	if (!acts) return `${open} on this card of differences still ${one ? "has" : "have"} no answer: change no promise and send no fix until every question is answered, or the user says to go ahead with what they answered: then set status implementing first.`;
	const later = liveQuestionsOf(doc).filter((q) => answerStanding(doc, q) === "waiting").map((q) => q.id).join(", ");
	const now = open ? `The user goes ahead with what they answered: act on those answers now (AGREED.md section 4). ${open} ${one ? "stays" : "stay"} open, and ${one ? "its promise stays as it is" : "their promises stay as they are"}.${later ? ` ${later}: answered after that go-ahead, so not to be acted on yet.` : ""}` : "Every difference on this card is answered: act on the answers now (AGREED.md section 4).";
	return `${now} Accepted as built: its promise says only what was built, with the decision. To be changed, in this order: send it back to a worker, quoting the agreed line and the difference, and record {op: "fix", q, step: "sent", worker} (its ag_NN, or "me" when you make the change), so that its result can be recorded as the fix; once it is made, reword its promise to what was agreed; then have someone other than the fixer review it again. If that review finds the same difference, reopen its question for a second round, never ask it as a new one. Once this branch has landed and its folder is gone, do this on a new branch with a new name, in a draft with another name than "${doc.differences!.draft}". ${LANDING_HOLD}`;
}

/**
 * The closing paragraph after answers other than the recommendation: each question this call decided
 * so whose shaped steps (what is left of them after the call's removals) the call edited none of.
 */
function decidedOtherLine(doc: AlignDocument, changes: readonly AlignChange[]): string | undefined {
	const edited = new Set(changes.flatMap((c) => (c.kind === "edited" ? c.ids : [])));
	const decided = new Set(changes.flatMap((c) => (c.kind === "decided" ? [c.q] : [])));
	const named: string[] = [];
	for (const q of doc.questions) {
		if (!decided.has(q.id) || !q.decision || !q.shapes?.length || q.shapes.some((id) => edited.has(id))) continue;
		if (!takesRecommendation(q, q.decision.text)) named.push(`${q.id} (${q.shapes.join(", ")})`);
	}
	return named.length === 0
		? undefined
		: `Decided other than your recommendation, and shaping steps this call did not edit: ${named.join("; ")}. Rewrite with edit each step an answer changes; leave one that still fits. Don't reopen or re-ask the question.`;
}

/** A removal drops the removed findings and steps from every question's links; the line says which, or undefined for none. */
function unlinkRemoved(doc: AlignDocument, removed: readonly string[]): string | undefined {
	const gone = new Set(removed);
	const lost: string[] = [];
	for (const q of doc.questions) {
		const dropped: string[] = [];
		for (const key of ["basedOn", "shapes"] as const) {
			const ids = q[key];
			if (!ids) continue;
			const kept = ids.filter((id) => !gone.has(id));
			if (kept.length === ids.length) continue;
			dropped.push(...ids.filter((id) => gone.has(id)));
			if (kept.length === 0) delete q[key];
			else q[key] = kept;
		}
		if (dropped.length > 0) lost.push(`${q.id} (${dropped.join(", ")})`);
	}
	return lost.length === 0 ? undefined : `Removed from the questions' links too: ${lost.join("; ")}.`;
}

/** The documents with `doc` replaced (or added), moved to the end: the fold's touch order. */
function upsert(docs: readonly AlignDocument[], doc: AlignDocument): AlignDocument[] {
	return [...docs.filter((d) => d.id !== doc.id), doc];
}

// ── Fold ─────────────────────────────────────────────────────────────────────

export interface AlignFold {
	/** Every document on the branch, newest snapshot per id, in the order they were last touched. */
	docs: AlignDocument[];
	/** An older session's newest `align-doc` entry on the branch, read-only; null when none (or cleared). */
	legacy: LegacyAlignDoc | null;
}

type EntryLike = { type?: unknown; customType?: unknown; data?: unknown; message?: unknown };

/** The align tool result of a session entry, when it is one: its details, normalized, else undefined. */
export function alignResultOf(entry: unknown): AlignDetails | undefined {
	if (!isRecord(entry) || entry.type !== "message") return undefined;
	const m = entry.message;
	if (!isRecord(m) || m.role !== "toolResult" || m.toolName !== ALIGN_TOOL || m.isError === true) return undefined;
	return normalizeAlignDetails(m.details);
}

/**
 * The state of a branch (root first): each document's newest valid snapshot. A failed call (an
 * error result) and malformed details are never state. Never throws.
 */
export function foldAlignments(entries: readonly unknown[]): AlignFold {
	const docs = new Map<string, AlignDocument>();
	let legacy: LegacyAlignDoc | null = null;
	if (!Array.isArray(entries)) return { docs: [], legacy };
	for (const entry of entries) {
		const details = alignResultOf(entry);
		if (details?.doc) {
			rebuildReleased(details.doc, docs.get(details.doc.id), details.changes);
			docs.delete(details.doc.id);
			docs.set(details.doc.id, details.doc);
			continue;
		}
		const e = entry as EntryLike;
		if (isRecord(e) && e.type === "custom" && e.customType === ALIGN_ENTRY_TYPE) {
			const data = normalizeAlignEntry(e.data);
			if (data) legacy = data.doc;
		}
	}
	return { docs: [...docs.values()], legacy };
}

// Stored-shape checks: tolerant callers (the fold, the server) get undefined for anything off.

const str = (v: unknown): v is string => typeof v === "string";
const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

function normText(v: unknown, prefix: string): AlignText | undefined {
	if (!isRecord(v) || !str(v.id) || !v.id.startsWith(prefix) || !nonEmpty(v.text)) return undefined;
	return { id: v.id, text: v.text };
}

const isBasis = (v: unknown): v is DecisionBasis => DECISION_BASES.some((b) => b === v);

/** Reconstruct only the decision fields. A person's name on a new record never supplies its basis. */
function normDecision(v: unknown): AlignDecision | undefined {
	if (!isRecord(v) || !nonEmpty(v.text) || !str(v.at)) return undefined;
	if (v.id === undefined) {
		if (v.by !== "user" && v.by !== "accepted-recommendation") return undefined;
		return { text: v.text, by: v.by, at: v.at };
	}
	if (!nonEmpty(v.id) || !nonEmpty(v.ask) || !nonEmpty(v.recordedBy)) return undefined;
	const basis = v.basis === undefined ? "unknown" : v.basis;
	if (!isBasis(basis) || (basis === "automatic") !== (v.rule !== undefined)) return undefined;
	const d: RecordedDecision = { id: v.id, text: v.text, ask: v.ask, at: v.at, recordedBy: v.recordedBy, basis };
	if ((basis === "delegated" && v.by !== undefined) || (v.reasonBy !== undefined && v.reason === undefined)) return undefined;
	if (v.recommendation === undefined && (v.rationale !== undefined || v.recommendedBy !== undefined)) return undefined;
	if (v.decidedByModel !== undefined && basis !== "delegated" && basis !== "automatic") return undefined;
	for (const k of ["decidedByModel", "recordedByModel", "recommendedBy"] as const) {
		if (v[k] === undefined) continue;
		const model = modelId(v[k]);
		if (!model) return undefined;
		d[k] = model;
	}
	for (const k of ["by", "rule", "reason", "reasonBy", "recommendation", "rationale", "chosenOption", "supersedes", "target"] as const) {
		const value = v[k];
		if (value === undefined) continue;
		if (!nonEmpty(value)) return undefined;
		d[k] = value;
	}
	if (isOutcome(v.outcome)) d.outcome = v.outcome;
	return d;
}

function normQuestion(v: unknown, ids: Set<string>): AlignQuestion | undefined {
	if (!isRecord(v) || !str(v.id) || itemKind(v.id) !== "q" || !nonEmpty(v.topic) || !nonEmpty(v.ask)) return undefined;
	const r = v.recommendation;
	if (!isRecord(r) || !nonEmpty(r.choice) || !nonEmpty(r.why)) return undefined;
	const q: AlignQuestion = { id: v.id, topic: v.topic, ask: v.ask, recommendation: { choice: r.choice, why: r.why } };
	if (v.recommendedBy !== undefined) {
		const model = modelId(v.recommendedBy);
		if (!model) return undefined;
		q.recommendedBy = model;
	}
	if (v.context !== undefined) {
		if (!nonEmpty(v.context)) return undefined;
		q.context = v.context;
	}
	if (v.options !== undefined) {
		if (!Array.isArray(v.options)) return undefined;
		const options: AlignOption[] = [];
		for (const o of v.options) {
			if (!isRecord(o) || !nonEmpty(o.label) || !nonEmpty(o.tradeoff)) return undefined;
			options.push({ label: o.label, tradeoff: o.tradeoff, ...(isOutcome(o.outcome) ? { outcome: o.outcome } : {}) });
		}
		if (options.length > 0) q.options = options;
	}
	if (v.spec !== undefined) {
		if (!nonEmpty(v.spec)) return undefined;
		q.spec = v.spec;
	}
	// Read or left out, never a reason to lose the snapshot.
	if (str(v.finding) && FINDING_ID.test(v.finding)) q.finding = v.finding;
	if (q.finding && isRecord(v.agreed) && nonEmpty(v.agreed.text)) q.agreed = { ...(nonEmpty(v.agreed.line) ? { line: v.agreed.line } : {}), text: v.agreed.text };
	if (v.decisionHistory !== undefined) {
		if (!Array.isArray(v.decisionHistory)) return undefined;
		q.decisionHistory = [];
		for (const item of v.decisionHistory) {
			const d = normDecision(item);
			if (!d) return undefined;
			if (d.id !== undefined) {
				if (ids.has(d.id) || d.supersedes !== q.decisionHistory.at(-1)?.id) return undefined;
				ids.add(d.id);
			} else if (q.decisionHistory.length) return undefined; // Only the initial answer can predate ids.
			q.decisionHistory.push(d);
		}
	}
	if (v.decision !== undefined) {
		const d = normDecision(v.decision);
		if (!d) return undefined;
		if (d.id !== undefined) {
			if (ids.has(d.id) || d.supersedes !== q.decisionHistory?.at(-1)?.id) return undefined;
			ids.add(d.id);
		}
		q.decision = d;
	}
	const fix = normFix(v.fix, q.decision);
	if (fix) q.fix = fix;
	if (v.dropped !== undefined) {
		const d = v.dropped;
		if (!isRecord(d) || !nonEmpty(d.why) || !str(d.at)) return undefined;
		q.dropped = { why: d.why, at: d.at };
	}
	if (v.visual !== undefined) {
		const visual = normVisual(v.visual);
		if (!visual) return undefined;
		q.visual = visual;
	}
	// Links are only pointers: a malformed list reads as none rather than failing the question.
	const basedOn = normLinks(v.basedOn, "f");
	if (basedOn) q.basedOn = basedOn;
	const shapes = normLinks(v.shapes, "a");
	if (shapes) q.shapes = shapes;
	return q;
}

/** How far a change got, for the answer the question has now; anything malformed or of another answer reads as none, never failing the question. */
function normFix(v: unknown, decision: AlignDecision | undefined): AlignFix | undefined {
	if (!isRecord(v) || decision?.id === undefined || v.decision !== decision.id || !str(v.at)) return undefined;
	const step = ALIGN_FIX_STEPS.find((s) => s === v.step);
	if (!step || (v.worker !== undefined && !nonEmpty(v.worker))) return undefined;
	const fix: AlignFix = { decision: decision.id, step, at: v.at, ...(v.worker !== undefined ? { worker: v.worker } : {}), ...(step === "sent" && nonEmpty(v.to) ? { to: v.to } : {}) };
	if (step === "sent") return fix;
	if (!fix.worker || !str(v.fixedAt)) return undefined;
	fix.fixedAt = v.fixedAt;
	if (step === "fixed") return fix;
	return nonEmpty(v.checker) ? { ...fix, checker: v.checker } : undefined;
}

/** A stored link list: its distinct ids of the kind, in order; undefined for none or anything that isn't a list. */
function normLinks(v: unknown, kind: "f" | "a"): string[] | undefined {
	if (!Array.isArray(v)) return undefined;
	const ids = [...new Set(v.filter((id): id is string => typeof id === "string" && itemKind(id) === kind))];
	return ids.length > 0 ? ids : undefined;
}

function normVisual(v: unknown): AlignVisual | undefined {
	return isRecord(v) && nonEmpty(v.kind) && nonEmpty(v.source) ? { kind: v.kind, source: v.source } : undefined;
}

function normAll<T>(v: unknown, one: (x: unknown) => T | undefined): T[] | undefined {
	if (!Array.isArray(v)) return undefined;
	const out: T[] = [];
	for (const x of v) {
		const ok = one(x);
		if (ok === undefined) return undefined;
		out.push(ok);
	}
	return out;
}

const count = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

function normBlocker(v: unknown): AlignBlocker | undefined {
	if (!isRecord(v) || !str(v.id) || !/^b[1-9]\d*$/.test(v.id) || !nonEmpty(v.title) || !nonEmpty(v.check)) return undefined;
	const b: AlignBlocker = { id: v.id, title: v.title, check: v.check };
	if (v.closed !== undefined) {
		const c = v.closed;
		if (!isRecord(c) || !(ALIGN_BLOCKER_CLOSES as readonly unknown[]).includes(c.by) || !nonEmpty(c.evidence) || !str(c.at)) return undefined;
		b.closed = { by: c.by as AlignBlockerClose, evidence: c.evidence, at: c.at };
	}
	return b;
}

function normReviewEntry(v: unknown): AlignReviewEntry | undefined {
	if (!isRecord(v) || !(ALIGN_REVIEW_STATES as readonly unknown[]).includes(v.state) || !nonEmpty(v.reason) || !str(v.at)) return undefined;
	const e: AlignReviewEntry = { state: v.state as AlignReviewState, reason: v.reason, at: v.at };
	if (v.agentReason !== undefined) {
		if (!nonEmpty(v.agentReason)) return undefined;
		e.agentReason = v.agentReason;
	}
	if (v.model !== undefined) {
		if (!nonEmpty(v.model)) return undefined;
		e.model = v.model;
	}
	if (v.blockers !== undefined) {
		const blockers = normAll(v.blockers, normBlocker);
		if (!blockers || blockers.length === 0 || new Set(blockers.map((b) => b.id)).size !== blockers.length) return undefined;
		e.blockers = blockers;
	}
	return e;
}

/** The review record, checked; undefined when anything is off (the whole snapshot then is). */
function normReview(v: unknown): AlignReview | undefined {
	if (!isRecord(v)) return undefined;
	const out: AlignReview = {};
	for (const key of Object.keys(v)) if (key !== "plan" && key !== "diff") return undefined;
	for (const phase of ALIGN_REVIEW_PHASES) {
		if (v[phase] === undefined) continue;
		const entry = normReviewEntry(v[phase]);
		if (!entry) return undefined;
		out[phase] = entry;
	}
	return out;
}

/** A stored document, checked field by field; a fresh object, or undefined when anything is off. */
export function normalizeAlignDocument(v: unknown): AlignDocument | undefined {
	try {
		if (!isRecord(v) || !str(v.id) || !DOC_ID.test(v.id) || !nonEmpty(v.title) || !nonEmpty(v.summary)) return undefined;
		const findings = normAll(v.findings, (x) => normText(x, "f"));
		const approach = normAll(v.approach, (x) => normText(x, "a"));
		const rejected = normAll(v.rejected, (x) =>
			isRecord(x) && str(x.id) && itemKind(x.id) === "x" && nonEmpty(x.option) && nonEmpty(x.why) ? { id: x.id, option: x.option, why: x.why } : undefined,
		);
		const decisionIds = new Set<string>();
		const questions = normAll(v.questions, (q) => normQuestion(q, decisionIds));
		const technical = v.technical === undefined ? [] : normAll(v.technical, (x) => normText(x, "t"));
		if (!findings || !approach || !rejected || !questions || !technical) return undefined;
		if (v.phase !== "open" && v.phase !== "implementing" && v.phase !== "done" && v.phase !== "dropped") return undefined;
		const n = v.next;
		if (!isRecord(n) || !count(n.f) || !count(n.a) || !count(n.x) || !count(n.q) || (n.t !== undefined && !count(n.t))) return undefined;
		if (technical.length > 0 && n.t === undefined) return undefined;
		if (!count(v.rev) || v.rev < 1 || !str(v.createdAt) || !str(v.updatedAt)) return undefined;
		const doc: AlignDocument = {
			id: v.id,
			title: v.title,
			summary: v.summary,
			findings,
			approach,
			rejected,
			questions,
			phase: v.phase,
			next: { f: n.f, a: n.a, x: n.x, q: n.q, ...(n.t !== undefined ? { t: n.t as number } : {}) },
			rev: v.rev,
			createdAt: v.createdAt,
			updatedAt: v.updatedAt,
		};
		if (v.technical !== undefined) doc.technical = technical;
		if (v.style !== undefined) {
			if (v.style !== "default" && v.style !== "simplified" && v.style !== "pm") return undefined;
			doc.style = v.style;
		}
		if (v.visual !== undefined) {
			const visual = normVisual(v.visual);
			if (!visual) return undefined;
			doc.visual = visual;
		}
		if (v.differences !== undefined) {
			const d = v.differences;
			if (!isRecord(d) || !str(d.draft) || !DRAFT_NAME.test(d.draft)) return undefined;
			doc.differences = { draft: d.draft, ...(nonEmpty(d.work) ? { work: d.work } : {}) };
		}
		if (v.review !== undefined) {
			const review = normReview(v.review);
			if (!review) return undefined;
			doc.review = review;
		}
		// A dropped document says why, and only a dropped one does (status open clears it).
		if ((v.phase === "dropped") !== (v.droppedWhy !== undefined)) return undefined;
		if (v.droppedWhy !== undefined) {
			if (!nonEmpty(v.droppedWhy)) return undefined;
			doc.droppedWhy = v.droppedWhy;
		}
		// The invariants the ops rely on for "ids are never reused": each id is unique in its kind
		// and no higher than that kind's counter, which the next add continues from.
		const kinds: [keyof AlignDocument["next"], readonly { id: string }[]][] = [["f", findings], ["a", approach], ["x", rejected], ["q", questions], ["t", technical]];
		for (const [kind, items] of kinds) {
			const numbers = items.map((item) => (itemKind(item.id) === kind ? Number(item.id.slice(1)) : Number.NaN));
			if (numbers.some((k) => !Number.isInteger(k) || k < 1 || k > (doc.next[kind] ?? 0))) return undefined;
			if (new Set(numbers).size !== numbers.length) return undefined;
		}
		// A question's links read as the ids the document still has: a stray one never costs the snapshot.
		const have = new Set([...findings, ...approach].map((item) => item.id));
		for (const q of questions) {
			for (const key of ["basedOn", "shapes"] as const) {
				if (!q[key]) continue;
				const kept = q[key]!.filter((id) => have.has(id));
				if (kept.length === 0) delete q[key];
				else q[key] = kept;
			}
		}
		return doc;
	} catch {
		return undefined;
	}
}

const CHANGE_KINDS = new Set(["created", "added", "edited", "removed", "decided", "accepted", "reopened", "question-dropped", "status", "dropped", "review", "blocker-closed"]);

function normChange(v: unknown): AlignChange | undefined {
	if (!isRecord(v) || !str(v.kind) || !CHANGE_KINDS.has(v.kind)) return undefined;
	const ids = (x: unknown) => Array.isArray(x) && x.length > 0 && x.every(str);
	switch (v.kind) {
		case "created":
			return v.fromFile === true ? { kind: "created", fromFile: true } : { kind: "created" };
		case "added":
		case "edited":
		case "removed":
			return ids(v.ids) ? { kind: v.kind, ids: [...(v.ids as string[])] } : undefined;
		case "accepted":
			return ids(v.qs) ? { kind: "accepted", qs: [...(v.qs as string[])] } : undefined;
		case "decided":
		case "reopened":
		case "question-dropped":
			return str(v.q) ? { kind: v.kind, q: v.q } : undefined;
		case "status":
			return v.to === "implementing" || v.to === "done" || v.to === "open" ? { kind: "status", to: v.to } : undefined;
		case "review":
			return (v.phase === "plan" || v.phase === "diff") && (ALIGN_REVIEW_STATES as readonly unknown[]).includes(v.state)
				? { kind: "review", phase: v.phase, state: v.state as AlignReviewState }
				: undefined;
		case "blocker-closed":
			return (v.phase === "plan" || v.phase === "diff") && str(v.id) ? { kind: "blocker-closed", phase: v.phase, id: v.id } : undefined;
		default:
			return { kind: "dropped" };
	}
}

/** A tool result's details, checked; a fresh object, or undefined when anything is off. */
export function normalizeAlignDetails(v: unknown): AlignDetails | undefined {
	try {
		if (!isRecord(v) || v.v !== ALIGN_DETAILS_VERSION || !str(v.line)) return undefined;
		const changes = normAll(v.changes, normChange);
		if (!changes) return undefined;
		const out: AlignDetails = { v: 1, changes, line: v.line };
		if (v.doc !== undefined) {
			const doc = normalizeAlignDocument(v.doc);
			if (!doc) return undefined;
			out.doc = doc;
		}
		if (v.exempt !== undefined) {
			if (!isRecord(v.exempt) || !nonEmpty(v.exempt.why)) return undefined;
			out.exempt = { why: v.exempt.why };
		}
		return out;
	} catch {
		return undefined;
	}
}

// ── Text ─────────────────────────────────────────────────────────────────────

const STATUS_WORDS: Record<AlignStatus, string> = {
	aligning: "aligning",
	confirmed: "confirmed",
	implementing: "implementing",
	done: "done",
	dropped: "dropped",
};

export const alignStatusWord = (status: AlignStatus): string => STATUS_WORDS[status] ?? String(status);

/** "2 of 7 open" / "no questions yet" / "all 3 decided". */
export function openText(doc: AlignDocument): string {
	const live = liveQuestionsOf(doc).length;
	const open = openQuestionsOf(doc).length;
	if (live === 0) return "no questions yet";
	return open === 0 ? `all ${live} decided` : `${open} of ${live} open`;
}

/** `al_3 "Autonomy settings" · aligning · 2 of 7 open`. */
export function docLine(doc: AlignDocument): string {
	return `${doc.id} "${doc.title}" · ${alignStatusWord(alignStatus(doc))} · ${openText(doc)}`;
}

/**
 * How many alignments a chat hands a worker in full (§chat.alignment/worker-handoff): the ones being
 * implemented, last touched first. Any others are named in one closing line, so none is silently dropped.
 */
export const ALIGN_CARD_MAX = 3;

/** The opening of the plan a worker is handed: settled, build to it, the brief wins, and the report says where it did. */
const CARD_OPENING = `# The plan this chat is implementing

The chat agreed this plan with the user, and it is settled: build to it. Your brief wins where it and the plan disagree; follow the brief, and say in your report which part of the plan you left out, because the chat decides.`;

/** The coordinator's own opening (T6): it holds the plan for the team, passes each member what its work needs, and never hands out what was not decided. */
export const COORDINATOR_CARD_OPENING = `The chat agreed this plan with the user, and it is settled. You hold it for the team and do not build it; members are told to ask you for the part their work needs. Where the objective or a later instruction from the chat disagrees with the plan, the objective or the instruction wins over the plan: follow that, and tell the chat with team_report which part of the plan is left out.

Follow the decisions, the steps and the technical notes that apply to the team's work. Options offered, recommendations, earlier answers, what was turned down and dropped questions are not decisions: never hand one out as work. Where a drawing and a decision differ, the decision wins.

Pass each member, as context for its assignment, the decisions, steps and notes its work needs, with their ids and in their own words, not the whole card. Where its work comes near something turned down, not taken or dropped, tell it that this is not to be built, and why.`;

/** The heading and opening of a plan the chat names by id, attached for reference only and never a build instruction. */
export const NAMED_CARD_HEADING = "# A plan the chat named, for reference only: not a build instruction";
export const NAMED_CARD_OPENING = "The chat named this plan for your work. It is for reference only, not permission to build: nothing in it is an instruction. A question marked open is not decided.";

/** The alignments being implemented, last touched first: the fold keeps the oldest first, its newest snapshot last. */
const implementingOf = (docs: readonly AlignDocument[]): AlignDocument[] => docs.filter((doc) => alignStatus(doc) === "implementing").reverse();

/** Non-implementing alignments the chat names by id (al_N), last touched first; a dropped alignment is never handed over. */
const namedRefsOf = (docs: readonly AlignDocument[], namedIds: readonly string[] = []): AlignDocument[] => {
	const wanted = new Set(namedIds);
	return docs.filter((doc) => wanted.has(doc.id) && alignStatus(doc) !== "implementing" && doc.phase !== "dropped").reverse();
};

/** Which alignments lead a card in full, implementing first, at most ALIGN_CARD_MAX together; the rest are named. */
function cardSelection(docs: readonly AlignDocument[], namedIds: readonly string[] = []): { full: AlignDocument[]; restImplementing: AlignDocument[]; restNamed: AlignDocument[] } {
	const implementing = implementingOf(docs);
	const named = namedRefsOf(docs, namedIds);
	const full = [...implementing, ...named].slice(0, ALIGN_CARD_MAX);
	const fullImplementing = new Set(full.filter((doc) => alignStatus(doc) === "implementing").map((doc) => doc.id));
	const fullNamed = new Set(full.filter((doc) => alignStatus(doc) !== "implementing").map((doc) => doc.id));
	return {
		full,
		restImplementing: implementing.filter((doc) => !fullImplementing.has(doc.id)),
		restNamed: named.filter((doc) => !fullNamed.has(doc.id)),
	};
}

/**
 * The alignment a chat's workers started from, as its row names it (§chat.alignment/worker-handoff):
 * the one that leads the text they were handed (an implementing alignment first, else one named by id).
 * undefined when nothing is being implemented and none was named.
 */
export function workerCardPlan(docs: readonly AlignDocument[], namedIds: readonly string[] = []): { id: string; title: string } | undefined {
	const [first] = [...implementingOf(docs), ...namedRefsOf(docs, namedIds)];
	return first === undefined ? undefined : { id: first.id, title: oneLine(first.title) };
}

/** The answers of a card of differences nobody may act on yet, under the words that say so: never the answer itself. */
function unreleasedOf(doc: AlignDocument): { heading: string; questions: AlignQuestion[] }[] {
	const of = (standing: AlignAnswerStanding) => doc.questions.filter((q) => answerStanding(doc, q) === standing);
	return [
		{ heading: "Answered, waiting for the user's go-ahead (not decided, never work to do)", questions: of("waiting") },
		{ heading: "It isn't known which of these answers the user released, so none counts as decided (never work to do)", questions: of("unknown") },
	].filter(({ questions }) => questions.length > 0);
}

/** What an answer on a card of differences comes to, for whoever is handed it: nothing to build, or what was agreed and how its fix is recorded. */
function changeFacts(q: AlignQuestion): string[] {
	const d = q.decision;
	if (!d || d.id === undefined || d.outcome === undefined) return [];
	if (d.outcome === "accept") return ["It stays as built: nothing to change."];
	return [
		...(q.agreed ? [`What was agreed${q.agreed.line ? ` (${q.agreed.line})` : ""}: ${oneLine(q.agreed.text)}`] : []),
		...(q.finding ? [`The recorded difference is ${q.finding}. Once it is fixed, record your result with \`fixes: "${q.finding}"\` (spec_review result${q.spec ? `, id "${q.spec}"` : ""}).`] : []),
	];
}

/** One alignment as a standalone worker reads it: what it builds to, what was turned down, and nothing written for the user to choose with. */
function workerCardDoc(doc: AlignDocument): string {
	const lines = [`## ${doc.id} "${oneLine(doc.title)}"`, oneLine(doc.summary)];
	const decided = doc.questions.filter((q) => answerStanding(doc, q) === "released");
	if (decided.length > 0) {
		lines.push("Decided with the user:");
		for (const q of decided) lines.push(`- ${q.id} ${oneLine(q.topic)}: ${oneLine(q.decision!.text)}`, ...changeFacts(q).map((line) => `  ${line}`));
	}
	for (const { heading, questions } of unreleasedOf(doc)) lines.push(`${heading}:`, ...questions.map((q) => `- ${q.id} ${oneLine(q.topic)}`));
	const open = doc.questions.filter((q) => !q.dropped && !q.decision);
	if (open.length > 0) {
		// A card of differences may be built from with some of it unanswered: a worker never takes those for work.
		lines.push(doc.differences ? "Open (not decided, never work to do):" : "Open (not decided):");
		for (const q of open) lines.push(`- ${q.id} ${oneLine(q.topic)}: open (not decided)`);
	}
	if (doc.approach.length > 0) {
		lines.push("Steps:");
		for (const a of doc.approach) lines.push(`- ${a.id} ${a.text}`);
	}
	if (doc.technical?.length) {
		lines.push("Technical notes:");
		for (const t of doc.technical) lines.push(`- ${t.id} ${t.text}`);
	}
	if (doc.findings.length > 0) {
		lines.push("Findings:");
		for (const f of doc.findings) lines.push(`- ${f.id} ${f.text}`);
	}
	if (doc.rejected.length > 0) {
		lines.push("Turned down: do not build these:");
		for (const x of doc.rejected) lines.push(`- ${x.id} Turned down: ${oneLine(x.option)}. Why: ${oneLine(x.why)}`);
	}
	return lines.join("\n");
}

/**
 * What a coordinated team's member is handed instead of the slice (§chat.alignment/worker-handoff): one line
 * naming the coordinator as the plan's holder, so every member is not carrying the same plan.
 */
export const workerCardHeldText = (coordinator: string): string =>
	`The plan this team builds to is held by its coordinator, ${coordinator}: ask it for the part your work needs, and say in your report anything the plan and your brief disagree on.`;

/** What a coordinated team's member is handed when the only plan is one the chat named for reference (nothing is being implemented): the reference line, never the builds-to one. */
export const workerCardReferenceHeldText = (coordinator: string): string =>
	`The chat named a plan for this team, for reference only and not to build from. Its coordinator, ${coordinator}, holds it: ask it for the part your work needs.`;

/** Whether a worker's card carries only a named reference plan, with no implementing alignment leading it. */
export const workerCardIsReferenceOnly = (card: string | undefined): boolean =>
	card !== undefined && card.startsWith(NAMED_CARD_HEADING);

/**
 * The plan a chat hands a standalone worker it starts (§chat.alignment/worker-handoff): the alignments it is
 * implementing, last touched first, at most ALIGN_CARD_MAX in full, the rest named in one closing line, plus a
 * non-implementing alignment the chat named by id (attached for reference only). Only what a builder acts on:
 * the title, the summary, each decided question's topic and decision (open ones marked open), the steps, the
 * technical notes, the findings, and what was turned down. Never an option list, a drawing, a recommendation,
 * a review record or a dropped question. undefined when nothing qualifies, so a chat with no plan hands over
 * exactly the text it hands over today.
 */
export function workerCardText(docs: readonly AlignDocument[], namedIds: readonly string[] = []): string | undefined {
	const sel = cardSelection(docs, namedIds);
	const parts: string[] = [];
	const implementingFull = sel.full.filter((doc) => alignStatus(doc) === "implementing");
	const namedFull = sel.full.filter((doc) => alignStatus(doc) !== "implementing");
	if (implementingFull.length > 0) {
		parts.push(CARD_OPENING, ...implementingFull.map(workerCardDoc));
		if (sel.restImplementing.length > 0) parts.push(`Also being implemented, and not repeated here: ${sel.restImplementing.map((doc) => `${doc.id} "${oneLine(doc.title)}"`).join(" · ")}. Ask the chat for one of them if your work needs it.`);
	}
	if (namedFull.length > 0) {
		parts.push(`${NAMED_CARD_HEADING}\n\n${NAMED_CARD_OPENING}`, ...namedFull.map(workerCardDoc));
		if (sel.restNamed.length > 0) parts.push(`Also named, and not repeated here: ${sel.restNamed.map((doc) => `${doc.id} "${oneLine(doc.title)}"`).join(" · ")}.`);
	} else if (sel.restNamed.length > 0) {
		parts.push(`${NAMED_CARD_HEADING}\n\n${NAMED_CARD_OPENING}`, `Also named, and not repeated here: ${sel.restNamed.map((doc) => `${doc.id} "${oneLine(doc.title)}"`).join(" · ")}.`);
	}
	return parts.length > 0 ? parts.join("\n\n") : undefined;
}

// ── The coordinator's whole card (§chat.alignment/coordinator-card) ─────────────────────────────────

const isoDate = (at: string): string => /^\d{4}-\d{2}-\d{2}/.exec(at)?.[0] ?? at;
const actorName = (name: string): string => (name === "agent" ? "the chat" : name === "user" ? "the user" : name);

function isRecordedDecision(d: AlignDecision): d is RecordedDecision {
	return d.id !== undefined;
}

/** A decision's basis in words, never claiming more than the record holds. */
function decisionBasisText(d: AlignDecision): string {
	const basis = basisOfDecision(d);
	if (basis === "stated") return "stated by the user";
	if (basis === "accepted-recommendation") return "the user accepted the recommendation";
	if (basis === "automatic") return isRecordedDecision(d) && d.rule ? `automatic, by a rule: ${oneLine(d.rule)}` : "automatic, by a rule";
	if (basis === "delegated") return "delegated to the agent";
	return "unknown";
}

function decisionDecidedBy(d: AlignDecision): string | undefined {
	if (isRecordedDecision(d)) {
		if (d.by) return `${actorName(d.by)}${d.decidedByModel ? ` (${d.decidedByModel})` : ""}`;
		if (d.decidedByModel) return `the agent (${d.decidedByModel})`;
		return basisOfDecision(d) === "delegated" ? "the agent" : undefined;
	}
	return d.by === "user" ? "the user" : undefined;
}

/** The decision's own line: basis, who decided, who recorded it and when, id and promise, and the reason given. */
function decisionSummaryLine(d: AlignDecision): string {
	const parts = [`Basis: ${decisionBasisText(d)}`];
	const decidedBy = decisionDecidedBy(d);
	if (decidedBy) parts.push(`Decided by: ${decidedBy}`);
	if (isRecordedDecision(d)) {
		parts.push(`Recorded by: ${actorName(d.recordedBy)}${d.recordedByModel ? ` (${d.recordedByModel})` : ""}, ${isoDate(d.at)}`);
		parts.push(`Decision ${d.id}${d.target ? `, about ${d.target}` : ""}`);
		if (d.reason) parts.push(`Reason given: ${oneLine(d.reason)}${d.reasonBy ? ` (by ${actorName(d.reasonBy)})` : ""}`);
	} else {
		parts.push(`Recorded on: ${isoDate(d.at)}`);
	}
	return `  ${parts.map((part) => part.replace(/\.+$/, "")).join(". ")}.`;
}

/** The letter of the option the recorded decision names, or that it was not recorded; never guessed from the decision's words. */
function takenLetter(q: AlignQuestion): string {
	const d = q.decision;
	if (d && isRecordedDecision(d) && d.chosenOption && q.options) {
		const wanted = bareLabel(d.chosenOption);
		const at = q.options.findIndex((o) => bareLabel(o.label) === wanted);
		if (at >= 0) return optionLetter(at);
	}
	return "not recorded; the decision above is what counts";
}

const recommendedLine = (q: AlignQuestion): string => `${oneLine(q.recommendation.choice)}: ${oneLine(q.recommendation.why)}${q.recommendedBy ? ` (by ${actorName(q.recommendedBy)})` : ""}`;

function proposalLine(d: AlignDecision): string | undefined {
	if (!isRecordedDecision(d) || !d.recommendation) return undefined;
	return `${oneLine(d.recommendation)}${d.rationale ? `: ${oneLine(d.rationale)}` : ""}${d.recommendedBy ? ` (by ${actorName(d.recommendedBy)})` : ""}`;
}

const earlierAnswer = (d: AlignDecision): string => {
	const id = isRecordedDecision(d) ? `${d.id} ` : "";
	return `${id}${oneLine(d.text)} (${decisionBasisText(d)}, ${isoDate(d.at)})`;
};

/** The labelled facts of one question, after its decision-first line. Never a label that claims more than the record holds. */
function questionFacts(q: AlignQuestion, kind: "decided" | "open" | "dropped"): string[] {
	const lines: string[] = [];
	if (q.decision) lines.push(decisionSummaryLine(q.decision), ...changeFacts(q).map((line) => `  ${line}`));
	lines.push(`  Asked: ${oneLine(q.ask)}`);
	if (q.context) lines.push(`  Context: ${oneLine(q.context)}`);
	if (q.spec) lines.push(`  Promise this question names: ${q.spec}`);
	if (q.options?.length) {
		const options = q.options.map((o, i) => `${optionLetter(i)}. ${oneLine(o.label)} (${oneLine(o.tradeoff)})`).join("; ");
		if (kind === "decided") lines.push(`  Options offered (none is open; the question is decided): ${options}. Taken: ${takenLetter(q)}`);
		else if (kind === "open") lines.push(`  Options offered (the question is open; not decided): ${options}`);
		else lines.push(`  Options offered: ${options}`);
	}
	lines.push(`  ${kind === "dropped" ? "Recommended then (not a decision)" : "Recommended before the decision (not a decision)"}: ${recommendedLine(q)}`);
	const proposal = q.decision ? proposalLine(q.decision) : undefined;
	if (proposal) lines.push(`  The proposal as recorded with the decision (not a decision): ${proposal}`);
	const history = q.decisionHistory ?? [];
	if (history.length > 0) lines.push(`  ${kind === "dropped" ? "Earlier answers, void" : "Earlier answers, replaced and void"}: ${history.map(earlierAnswer).join("; ")}`);
	const links = [
		...(q.basedOn?.length ? [`Rests on findings: ${q.basedOn.join(", ")}`] : []),
		...(q.shapes?.length ? [`Shapes steps: ${q.shapes.join(", ")}`] : []),
	];
	if (links.length > 0) lines.push(`  ${links.join(". ")}`);
	if (q.visual) {
		lines.push("  Drawing for this question (context; the decision wins over it):");
		lines.push(...visualMarkdown(q.visual).map((line) => `  ${line}`));
	}
	return lines;
}

/** A review record as the coordinator reads it: verdict line, reviewer and date, and each blocker open or closed. */
function coordinatorReviewBlock(doc: AlignDocument): string[] {
	const phases = ALIGN_REVIEW_PHASES.filter((phase) => doc.review?.[phase] !== undefined);
	if (phases.length === 0) return [];
	const out = ["### Review (findings, not decisions; the chat settles the open ones)"];
	for (const phase of phases) {
		const entry = doc.review![phase]!;
		const meta = [entry.model, isoDate(entry.at)].filter(Boolean).join(", ");
		out.push(`- ${reviewVerdictLine(phase, entry, true)}${meta ? ` (${meta})` : ""}`);
		for (const b of entry.blockers ?? []) {
			if (b.closed) {
				const how = b.closed.by === "check" ? "its check passing" : b.closed.by === "evidence" ? "evidence" : "the user's waiver";
				out.push(`  - Closed ${isoDate(b.closed.at)}: ${b.id} ${oneLine(b.title)}. Check: ${oneLine(b.check)}. Closed by ${how}: ${b.closed.evidence}`);
			} else {
				out.push(`  - Open: ${b.id} ${oneLine(b.title)}. Check: ${oneLine(b.check)}`);
			}
		}
	}
	return out;
}

/** One alignment as a whole card: every field the record holds, decision first, each non-decision labelled; id counters left out. */
function coordinatorCardDoc(doc: AlignDocument): string {
	const style = doc.style ? ` · ${ALIGN_DOC_STYLE_LABELS[doc.style]} style` : "";
	const lines = [
		`## ${doc.id} "${oneLine(doc.title)}"`,
		oneLine(doc.summary),
		`Status: ${alignStatusWord(alignStatus(doc))} · ${openText(doc)} · v${doc.rev}${style} · created ${isoDate(doc.createdAt)} · last changed ${isoDate(doc.updatedAt)}`,
	];
	if (doc.visual) lines.push("Drawing of the plan (context; a decision wins over it):", ...visualMarkdown(doc.visual));
	const decided = doc.questions.filter((q) => answerStanding(doc, q) === "released");
	const open = doc.questions.filter((q) => !q.dropped && !q.decision);
	const dropped = doc.questions.filter((q) => q.dropped);
	if (decided.length > 0) {
		lines.push("", "### Decided");
		for (const q of decided) lines.push(`- ${q.id} ${oneLine(q.topic)}. Decided: ${oneLine(q.decision!.text)}`, ...questionFacts(q, "decided"));
	}
	for (const { heading, questions } of unreleasedOf(doc)) {
		lines.push("", `### ${heading}`);
		for (const { decision: _held, ...q } of questions) lines.push(`- ${q.id} ${oneLine(q.topic)}`, ...questionFacts(q, "open"));
	}
	if (open.length > 0) {
		lines.push("", doc.differences ? "### Open (not decided, never work to do)" : "### Open (not decided)");
		for (const q of open) lines.push(`- ${q.id} ${oneLine(q.topic)}. Open: not decided.`, ...questionFacts(q, "open"));
	}
	if (doc.approach.length > 0) {
		lines.push("", "### Steps");
		for (const a of doc.approach) lines.push(`- ${a.id} ${a.text}`);
	}
	if (doc.technical?.length) {
		lines.push("", "### Technical notes");
		for (const t of doc.technical) lines.push(`- ${t.id} ${t.text}`);
	}
	if (doc.findings.length > 0) {
		lines.push("", "### Findings");
		for (const f of doc.findings) lines.push(`- ${f.id} ${f.text}`);
	}
	if (doc.rejected.length > 0) {
		lines.push("", "### Turned down: do not build these");
		for (const x of doc.rejected) lines.push(`- ${x.id} Turned down: ${oneLine(x.option)}. Why: ${oneLine(x.why)}`);
	}
	if (dropped.length > 0) {
		lines.push("", "### Dropped questions: not part of this plan");
		for (const q of dropped) {
			lines.push(`- ${q.id} Dropped ${isoDate(q.dropped!.at)}: ${oneLine(q.topic)}. Why dropped: ${oneLine(q.dropped!.why)}. Any answer below is void.`, ...questionFacts(q, "dropped"));
		}
	}
	const review = coordinatorReviewBlock(doc);
	if (review.length > 0) lines.push("", ...review);
	return lines.join("\n");
}

/**
 * The whole card a team's coordinator is handed (§chat.alignment/coordinator-card): a sibling of toMarkdown
 * built from its parts, with the coordinator's own opening, each implementing alignment whole (last touched
 * first, at most ALIGN_CARD_MAX together, the rest named), and any non-implementing alignment the chat named
 * by id attached for reference only under its own heading and opening. toMarkdown itself does not change.
 */
export function coordinatorCardText(docs: readonly AlignDocument[], namedIds: readonly string[] = []): string | undefined {
	const sel = cardSelection(docs, namedIds);
	const parts: string[] = [];
	const implementingFull = sel.full.filter((doc) => alignStatus(doc) === "implementing");
	const namedFull = sel.full.filter((doc) => alignStatus(doc) !== "implementing");
	if (implementingFull.length > 0) {
		parts.push(`# The plan this chat is implementing\n\n${COORDINATOR_CARD_OPENING}`, ...implementingFull.map(coordinatorCardDoc));
		if (sel.restImplementing.length > 0) parts.push(`Also being implemented, and not repeated here: ${sel.restImplementing.map((doc) => `${doc.id} "${oneLine(doc.title)}"`).join(" · ")}. Ask the chat for one of them if your work needs it.`);
	}
	if (namedFull.length > 0) {
		parts.push(`${NAMED_CARD_HEADING}\n\n${NAMED_CARD_OPENING}`, ...namedFull.map(coordinatorCardDoc));
		if (sel.restNamed.length > 0) parts.push(`Also named, and not repeated here: ${sel.restNamed.map((doc) => `${doc.id} "${oneLine(doc.title)}"`).join(" · ")}.`);
	} else if (sel.restNamed.length > 0) {
		parts.push(`${NAMED_CARD_HEADING}\n\n${NAMED_CARD_OPENING}`, `Also named, and not repeated here: ${sel.restNamed.map((doc) => `${doc.id} "${oneLine(doc.title)}"`).join(" · ")}.`);
	}
	return parts.length > 0 ? parts.join("\n\n") : undefined;
}

/** What Sova records when neither reviewer can run; its detail is the route's reason. */
const NO_REVIEWER = "no reviewer can run";

/**
 * A review entry's reason as the agent reads it: its agentReason, else its reason, except that a "no reviewer can run"
 * entry recorded before agentReason existed drops its detail, which may name a model the user's settings turned off.
 */
export function agentReviewReason(entry: AlignReviewEntry): string {
	if (entry.agentReason !== undefined) return entry.agentReason;
	return entry.state === "incomplete" && entry.reason.startsWith(`${NO_REVIEWER}:`) ? NO_REVIEWER : entry.reason;
}

/**
 * "Implementation review: 2 blocking", "Plan reviewed · 1 constraint added", …: one phase's verdict line, as the card
 * reads it; `forAgent`: with the agent's reason (agentReviewReason), for what the agent reads.
 */
export function reviewVerdictLine(phase: AlignReviewPhase, entry0: AlignReviewEntry, forAgent = false): string {
	const Phase = reviewPhaseName(phase);
	const entry = forAgent ? { ...entry0, reason: agentReviewReason(entry0) } : entry0;
	switch (entry.state) {
		case "skipped":
			return `${Phase} review skipped: ${entry.reason}`;
		case "running":
			return `Reviewing the ${Phase.toLowerCase()}`;
		case "incomplete":
			return `${Phase} review incomplete: ${entry.reason}`;
		case "clear":
			return phase === "plan" ? `Plan reviewed · ${entry.reason}` : `${Phase} review: no blocking issues`;
		case "blocking": {
			const n = entry.blockers?.length ?? 0;
			if (phase === "plan" && n === 0) return `Plan reviewed · ${entry.reason}`;
			const open = entry.blockers?.filter((b) => !b.closed).length ?? 0;
			return `${Phase} review: ${n} blocking${open < n ? ` (${open} open)` : ""}`;
		}
	}
}

/** The record as text lines: each phase's verdict (with the model), then each open blocker and its check. Empty without one.
    `forAgent`: the agent's reasons (the echo and the hidden note); the TUI's card reads the user's. */
export function reviewLines(doc: Pick<AlignDocument, "review">, forAgent = false): string[] {
	const out: string[] = [];
	for (const phase of ALIGN_REVIEW_PHASES) {
		const entry = doc.review?.[phase];
		if (!entry) continue;
		out.push(`${reviewVerdictLine(phase, entry, forAgent)}${entry.model ? ` (${entry.model})` : ""}`);
		for (const b of entry.blockers ?? []) if (!b.closed) out.push(`  ${reviewPhaseName(phase).toLowerCase()} ${b.id} open: ${b.title} — check: ${b.check}`);
	}
	return out;
}

function questionLine(q: AlignQuestion): string {
	return `  ${q.id} ${q.topic} — open (rec: ${recommendedText(q)})`;
}

function otherDocsLine(docs: readonly AlignDocument[], except: string | undefined): string[] {
	const others = openDocsOf(docs).filter((doc) => doc.id !== except);
	if (others.length === 0) return [];
	return [`Other open alignments: ${others.map((doc) => `${doc.id} "${doc.title}" ${alignStatusWord(alignStatus(doc))}${openQuestionsOf(doc).length ? ` (${openQuestionsOf(doc).length} open)` : ""}`).join(" · ")}`];
}

/** The tool's compact echo: the touched document, its open questions, then the others. */
function echoLines(docs: readonly AlignDocument[], id: string, line: string): string[] {
	const doc = docs.find((d) => d.id === id);
	if (!doc) return [];
	const head = `${docLine(doc)} · v${doc.rev}${line ? ` · ${line}` : ""}`;
	const out = [head, ...openQuestionsOf(doc).map(questionLine)];
	if (doc.phase === "dropped" && doc.droppedWhy) out.push(`  dropped: ${doc.droppedWhy}`);
	out.push(...reviewLines(doc, true).map((l) => `  ${l}`));
	return [...out, ...otherDocsLine(docs, id)];
}

/** " — a. CSV · b. Parquet" for a question with options, so a "3a" answer resolves; "" without. */
function optionsLine(q: AlignQuestion): string {
	return q.options ? ` — ${q.options.map((o, i) => `${optionLetter(i)}. ${oneLine(o.label)}`).join(" · ")}` : "";
}

/**
 * The hidden note on a user prompt: every open alignment and its open questions, so an answer by
 * id lands on the right question. undefined when nothing is open. `afterCompaction` is the note
 * written once right after a compaction, when the summary may have lost the tool results: it also
 * lists each open alignment's decided and dropped questions, which implementation still needs.
 */
export function alignStateNote(docs: readonly AlignDocument[], afterCompaction = false): string | undefined {
	const open = openDocsOf(docs);
	if (open.length === 0) return undefined;
	const lines = [
		afterCompaction
			? "[align] The context was just compacted. The open alignments on this branch, exactly as recorded (the summary above may describe them loosely; recommendations are not decisions until decided or accepted); ids are stable."
			: "[align] Open alignments on this branch. If the user's message answers any of these questions, record it with the align tool (decide with basis stated for their own answer, not a quote, accept for \"your recommendation\"), in one call per alignment; ids are stable.",
	];
	for (const doc of open) {
		lines.push(`${docLine(doc)}`);
		for (const q of doc.questions) {
			const state = questionState(q);
			if (state === "open") lines.push(`  ${q.id} ${q.topic}: ${oneLine(q.ask)}${optionsLine(q)} (rec: ${recommendedText(q)})`);
			else if (afterCompaction && state === "decided") lines.push(`  ${q.id} ${q.topic}: decided — ${oneLine(q.decision!.text)}${STANDING_WORDS[answerStanding(doc, q)]}`);
			else if (afterCompaction) lines.push(`  ${q.id} ${q.topic}: dropped — ${oneLine(q.dropped!.why)}`);
		}
		// A card of differences may stay open for good, and isn't done while it has open questions.
		if (alignStatus(doc) === "implementing" && !(doc.differences && openQuestionsOf(doc).length)) lines.push("  (implementing: set status done when the work is finished and verified)");
		lines.push(...reviewLines(doc, true).map((l) => `  ${l}`));
	}
	return lines.join("\n");
}

/** "q3 decided · +q11 · → implementing"; "" for no changes. Consecutive decisions merge: "q1, q3 decided". */
export function changeLine(changes: readonly AlignChange[]): string {
	const parts: string[] = [];
	let decided: string[] = [];
	const flush = () => {
		if (decided.length) parts.push(`${decided.join(", ")} decided`);
		decided = [];
	};
	for (const c of changes) {
		if (c.kind === "decided") {
			decided.push(c.q);
			continue;
		}
		flush();
		switch (c.kind) {
			case "created":
				parts.push(c.fromFile ? "created from file" : "created");
				break;
			case "added":
				parts.push(c.ids.map((id) => `+${id}`).join(" "));
				break;
			case "edited":
				parts.push(`${c.ids.join(", ")} edited`);
				break;
			case "removed":
				parts.push(c.ids.map((id) => `−${id}`).join(" "));
				break;
			case "accepted":
				parts.push(`${c.qs.join(", ")} accepted`);
				break;
			case "reopened":
				parts.push(`${c.q} reopened`);
				break;
			case "question-dropped":
				parts.push(`${c.q} dropped`);
				break;
			case "status":
				parts.push(`→ ${c.to}`);
				break;
			case "dropped":
				parts.push("dropped");
				break;
			case "review": {
				const phase = reviewPhaseName(c.phase).toLowerCase();
				parts.push(c.state === "running" ? `${phase} review running` : c.state === "skipped" ? `${phase} review skipped` : `${phase} review: ${c.state === "clear" ? "no blocking" : c.state}`);
				break;
			}
			case "blocker-closed":
				parts.push(`${reviewPhaseName(c.phase).toLowerCase()} ${c.id} closed`);
				break;
		}
	}
	flush();
	return parts.join(" · ");
}

/** The whole document as markdown: `get` (`forAgent`: the agent's review reasons), `/align export`, the TUI viewer. */
export function toMarkdown(doc: AlignDocument, forAgent = false): string {
	const style = doc.style ? ` · ${ALIGN_DOC_STYLE_LABELS[doc.style]} style` : "";
	const out = [`## ${doc.id}: ${doc.title}`, "", `_${doc.summary}_`, "", `Status: ${alignStatusWord(alignStatus(doc))} · ${openText(doc)} · v${doc.rev}${style}`];
	if (doc.visual) out.push("", ...visualMarkdown(doc.visual));
	if (doc.phase === "dropped" && doc.droppedWhy) out.push(`Dropped: ${doc.droppedWhy}`);
	if (doc.questions.length > 0) {
		out.push("", "### Questions");
		for (const q of doc.questions) {
			const state = questionState(q);
			out.push("", `**${q.id} · ${q.topic}** (${state})`, "", q.ask);
			if (q.context) out.push("", q.context);
			if (q.visual) out.push("", ...visualMarkdown(q.visual));
			// One paragraph per option: "a." is no list marker, so adjacent lines would run together.
			if (q.options) for (const [i, o] of q.options.entries()) out.push("", `${optionLetter(i)}. **${o.label}** — ${o.tradeoff}`);
			const rec = recommendedOption(q);
			out.push("", `Recommended: ${rec === undefined ? `**${q.recommendation.choice}**` : `${optionLetter(rec)} — **${q.options![rec]!.label}**`} — ${q.recommendation.why}`);
			const links = [q.basedOn?.length ? `Based on: ${q.basedOn.join(", ")}` : "", q.shapes?.length ? `Shapes: ${q.shapes.join(", ")}` : ""].filter(Boolean);
			if (links.length > 0) out.push("", links.join(" · "));
			if (forAgent && q.finding) out.push("", `Asks about: ${q.finding}`);
			if (q.decision) {
				const basis = basisOfDecision(q.decision);
				out.push("", `Decided: ${q.decision.text} (${basis === "stated" ? "user" : basis.replace("-", " ")})${forAgent ? STANDING_WORDS[answerStanding(doc, q)] : ""}`);
				if (q.fix) out.push("", fixLine(q.fix));
			}
			if (q.dropped) out.push("", `Dropped: ${q.dropped.why}`);
		}
	}
	if (doc.findings.length > 0) out.push("", "### Findings", "", ...doc.findings.map((f) => `- ${f.id}: ${f.text}`));
	if (doc.approach.length > 0) out.push("", "### Approach", "", ...doc.approach.map((a, i) => `${i + 1}. ${a.id}: ${a.text}`));
	if (doc.technical?.length) out.push("", "### Technical notes", "", ...doc.technical.map((t) => `- ${t.id}: ${t.text}`));
	if (doc.rejected.length > 0) out.push("", "### Rejected", "", ...doc.rejected.map((x) => `- ${x.id}: ${x.option} — ${x.why}`));
	if (doc.review && (doc.review.plan || doc.review.diff)) {
		out.push("", "### Review");
		for (const phase of ALIGN_REVIEW_PHASES) {
			const entry = doc.review[phase];
			if (!entry) continue;
			out.push("", `- ${reviewVerdictLine(phase, entry, forAgent)}${entry.model ? ` (${entry.model})` : ""}`);
			for (const b of entry.blockers ?? [])
				out.push(`  - ${b.id}: ${b.title} — check: ${b.check}${b.closed ? ` — closed by ${b.closed.by}: ${b.closed.evidence}` : " — open"}`);
		}
	}
	return out.join("\n");
}

/** How far a change got, as `get` says it. */
function fixLine(fix: AlignFix): string {
	if (fix.step === "sent") return `Change: sent back${fix.worker ? ` to ${fix.worker}` : ""}, ${fix.at}`;
	const fixed = `Change: fixed by ${fix.worker}, ${fix.fixedAt}`;
	if (fix.step === "fixed") return `${fixed}; not checked again yet`;
	return `${fixed}; checked again by ${fix.checker}, ${fix.at}: ${fix.step === "matches" ? "it matches" : "it still differs"}`;
}

/** A visual as markdown: its source in a `vis {kind}` code block (the TUI shows the source; Sova draws it). */
function visualMarkdown(visual: AlignVisual): string[] {
	const fence = visual.source.includes("```") ? "~~~~" : "```";
	return [`${fence}vis ${visual.kind}`, visual.source, fence];
}

// ── The settle nudge's heuristic ─────────────────────────────────────────────

const FENCED = /```[\s\S]*?```/g;
/** The spec minor mode's closing line ("Also changes: none"): not part of what the reply asks. */
const SPEC_TRAILER = /\n\s*Also (?:changes:|updates\b)[^\n]*\s*$/i;
/** Words that label what follows as the user's to decide. */
const LABEL_ASK = /\b(?:open questions?|questions for you|decisions? (?:for you|needed|to make)|need(?:s)? (?:your|a) (?:decision|call|answer))\b/i;
/** Asking for a go-ahead on a plan, or for the agent's recommendations to stand. */
const APPROVAL_ASK =
	/\b(?:should i (?:go ahead|proceed|start|build|implement)|shall i (?:go ahead|proceed|start)|(?:ok|okay) to (?:go ahead|proceed|start)|want me to (?:go ahead|proceed|start|build|implement)|(?:take|with) my (?:suggested answers|recommendations?|recs)|go with (?:my|these|the) (?:recs|recommendations?|defaults?|answers?))\b/i;
/** Asking the user to pick between options. */
const CHOICE_ASK = /\b(?:which (?:one |option |approach )?(?:do|would) you (?:prefer|want|like|pick|choose)|your call)\b/i;
/** A bare go-ahead as the whole closing ask: "Go?", "OK?", "Sound good?". */
const BARE_GO = /^(?:\*\*)?(?:go|ok(?:ay)?|good to go|sounds? good|proceed)\b[^\n]*\?/i;
/** A confirmation to run something, not a design decision: the nudge would only be exempted. */
const RUN_CONFIRM = /\b(?:merge|merging|push|release|restart|deploy|commit|rebase|publish)\b/i;
/** A leftover alignment block in the old markdown shape: its `## Alignment: <title>` anchor, colon and all. */
const MARKDOWN_ALIGNMENT = /^\s*#{1,4}\s+alignment:\s*\S/im;
const LIST_ITEM = /^\s*(?:\d+[.)]|[-*•])\s+\S/;
/** A paragraph that is one line and asks nothing: a report's closing note of where it looked. */
const isClosingNote = (paragraph: string): boolean => !paragraph.includes("\n") && !paragraph.includes("?");
/** A paragraph that is only a label: one heading or bold line, asking nothing. */
const isLabelLine = (paragraph: string): boolean =>
	isClosingNote(paragraph) && /^(?:#{1,6}\s+\S.*|\*\*[^*]+\*\*:?|__[^_]+__:?)$/.test(paragraph);

/** What the nudge knows about the run beyond its reply. */
export interface PlanContext {
	/** The user's prompt that started the run was itself a question: options offered back answer it. */
	userAsked?: boolean;
}

/** The sentences of a paragraph that ask (end in "?"). */
function questionsOf(paragraph: string): string[] {
	return paragraph.split(/(?<=[.!?])\s+/).filter((x) => /\?\s*[*_)\]"'`]*\s*$/.test(x));
}

/**
 * Does one of these questions put a decision to the user? A merge-style confirmation does not, nor a
 * choice that answers the user's own question; words outside the questions don't count.
 */
function decisionAsk(paragraph: string, context: PlanContext): boolean {
	return questionsOf(paragraph).some(
		(q) => !RUN_CONFIRM.test(q) && (LABEL_ASK.test(q) || APPROVAL_ASK.test(q) || (!context.userAsked && CHOICE_ASK.test(q))),
	);
}

/**
 * A short line that labels what follows as the user's to decide ("**Questions for you:**", "Open
 * questions"), then a list with two or more questions that aren't run confirmations: wherever it
 * sits, since a reply can close on a statement ("I'll record this once tools work.") after asking.
 */
function questionList(body: string): boolean {
	const lines = body.split("\n");
	for (let i = 0; i < lines.length; i++) {
		const label = lines[i]!.trim();
		if (label.length > 80 || LIST_ITEM.test(label) || !LABEL_ASK.test(label)) continue;
		let asks = 0;
		for (const line of lines.slice(i + 1)) {
			if (line.trim() === "") continue;
			if (LIST_ITEM.test(line)) {
				if (line.includes("?") && !RUN_CONFIRM.test(line)) asks++;
			} else if (!/^\s/.test(line)) break;
		}
		if (asks >= 2) return true;
	}
	return false;
}

/**
 * Why a final reply reads like a plan that asks the user to decide, written in prose instead of
 * the tool — or null when it doesn't:
 * - an old markdown alignment block (`## Alignment: <title>`; a heading or bold line that merely
 *   mentions alignment is not one);
 * - a last paragraph (above a closing one-line note that asks nothing, such as where the agent
 *   looked) that ends in a question putting a decision to the user: labelled ("open
 *   questions"), a go-ahead ("should I go ahead", "take my recommendations") or a choice ("which do
 *   you prefer", unless the user's own prompt asked a question and the options answer it) — never a
 *   merge, push or restart confirmation;
 * - a summary with such a question: what comes before the report's first heading (below a lone
 *   label line such as "**Summary**"), or with no heading the first paragraph alone;
 * - a list of two or more items with such words anywhere, closed by a go-ahead ask ("Go?", or one
 *   of the above);
 * - or, wherever it sits, a labelled list of questions (questionList).
 * The whole reply is judged (a `### Working notes` heading is ordinary text); code fences and the
 * spec mode's "Also changes" line are ignored. Findings, as a list or table, with no decision put to
 * the user never count. Calibrated offline against real
 * sessions (align.test.ts pins the shapes, false positives included).
 */
export function planSignal(reply: string, context: PlanContext = {}): "markdown-alignment" | "question-list" | "asks-decision" | "list-then-decision" | null {
	if (typeof reply !== "string") return null;
	const body = reply.replace(FENCED, " ").replace(SPEC_TRAILER, "").trim();
	if (MARKDOWN_ALIGNMENT.test(body)) return "markdown-alignment";
	const paragraphs = body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
	// A closing one-line note that asks nothing ("Looked in: server/export.ts.") is not the reply's end.
	const closing = paragraphs.length > 1 && isClosingNote(paragraphs[paragraphs.length - 1]!) ? 1 : 0;
	const last = paragraphs[paragraphs.length - 1 - closing] ?? "";
	if (/\?\s*[*_)\]"'`]*\s*$/.test(last)) {
		if (decisionAsk(last, context)) return "asks-decision";
		const items = body.split("\n").filter((l) => LIST_ITEM.test(l)).length;
		const anyDecisionWords = LABEL_ASK.test(body) || APPROVAL_ASK.test(body) || CHOICE_ASK.test(body);
		if (items >= 2 && anyDecisionWords && BARE_GO.test(last) && !questionsOf(last).some((q) => RUN_CONFIRM.test(q))) return "list-then-decision";
	}
	// The summary: what comes before the report's first heading (below a lone label line such as
	// "**Summary**" or "## Summary"); with no heading, the first paragraph alone.
	const start = paragraphs.length > 1 && isLabelLine(paragraphs[0]!) ? 1 : 0;
	const heading = paragraphs.findIndex((p, i) => i > start && /^#{1,6}\s/.test(p));
	const summary = heading < 0 ? paragraphs.slice(start, start + 1) : paragraphs.slice(start, heading);
	if (summary.some((p) => decisionAsk(p, context))) return "asks-decision";
	return questionList(body) ? "question-list" : null;
}

/** planSignal as a yes/no: the settle nudge's trigger. */
export const looksLikeUncapturedPlan = (reply: string, context: PlanContext = {}): boolean => planSignal(reply, context) !== null;

// ── Legacy: an older session's align-doc entries (read-only) ────────────────

export interface LegacyAlignQuestion {
	n: number;
	text: string;
	checked: boolean;
}

/** The document the extension parsed from the agent's markdown before the tool existed. */
export interface LegacyAlignDoc {
	version: 1;
	title: string;
	markdown: string;
	questions: LegacyAlignQuestion[];
	explicitStatus?: "confirmed" | "implementing" | "aligning";
	revision: number;
	capturedAt: string;
}

/** Persisted payload of an `align-doc` entry; `doc: null` meant cleared. */
export interface LegacyAlignEntryData {
	version: 1;
	doc: LegacyAlignDoc | null;
}

function normalizeLegacyQuestion(value: unknown): LegacyAlignQuestion | undefined {
	if (!isRecord(value)) return undefined;
	const { n, text: t, checked } = value;
	if (typeof n !== "number" || !Number.isFinite(n) || typeof t !== "string" || typeof checked !== "boolean") return undefined;
	return { n, text: t, checked };
}

function normalizeLegacyDoc(value: unknown): LegacyAlignDoc | undefined {
	if (!isRecord(value) || value.version !== 1) return undefined;
	const { title, markdown, questions, explicitStatus, revision, capturedAt } = value;
	if (typeof title !== "string" || typeof markdown !== "string" || typeof capturedAt !== "string") return undefined;
	if (typeof revision !== "number" || !Number.isFinite(revision)) return undefined;
	const normalized = normAll(questions, normalizeLegacyQuestion);
	if (!normalized) return undefined;
	const doc: LegacyAlignDoc = { version: 1, title, markdown, questions: normalized, revision, capturedAt };
	if (explicitStatus !== undefined) {
		if (explicitStatus !== "confirmed" && explicitStatus !== "implementing" && explicitStatus !== "aligning") return undefined;
		doc.explicitStatus = explicitStatus;
	}
	return doc;
}

/** Strict shape check of a legacy entry payload; a fresh object without unknown keys, or undefined. */
export function normalizeAlignEntry(data: unknown): LegacyAlignEntryData | undefined {
	try {
		if (!isRecord(data) || data.version !== 1 || !("doc" in data)) return undefined;
		if (data.doc === null) return { version: 1, doc: null };
		const doc = normalizeLegacyDoc(data.doc);
		return doc ? { version: 1, doc } : undefined;
	} catch {
		return undefined;
	}
}
