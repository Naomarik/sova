/**
 * Event-bus contracts (pi.events) between the mode extension and the subagents extension. Imports
 * only project-format.ts, which imports nothing: both sides import this file, and so can an older or newer copy of either (a worktree's
 * own mode extension talks to the parent's worker marker), so every payload is versioned and a
 * listener ignores what it doesn't recognise.
 */

/**
 * The parent's side (§chat.mode-menu/workers). The mode extension emits `mode:worker` whenever its
 * session's state is (re)resolved or switched, and again whenever someone emits the discover event;
 * the subagents extension caches the newest one and appends `prompt` to each worker it starts,
 * without interpreting it. Like the sandbox's state event (sandbox/state.ts).
 */
import { isProjectModeId, isProjectModeSnapshot, type ProjectModeSnapshot } from "./project-format.ts";

export const MODE_WORKER_EVENT = "mode:worker";
export const MODE_WORKER_DISCOVER_EVENT = "mode:worker-discover";

export interface ModeWorkerEvent {
	version: 1;
	/** The worker-scope minor modes the session has on now, in registry order; what a worker is given. */
	minorModes: string[];
	/** The text to append to a worker's system prompt; absent when none of its modes reaches workers. */
	prompt?: string;
	/**
	 * The project modes a worker is given (§chat.mode-menu/workers): `workers: yes`, within the cap beside
	 * `minorModes`, their blocks already in `prompt`. Their saved copies, so a worker's tools are the parent's.
	 * Absent when none. A namespace of their own: never in `minorModes`.
	 */
	projectModes?: ProjectModeSnapshot[];
	/**
	 * The plan the chat hands a standalone worker (§chat.alignment/worker-handoff): the shortened slice (with what
	 * was turned down and any non-implementing alignment the chat named by id for reference only), appended to
	 * `prompt` with a blank line. Absent when nothing is being implemented and none was named, and for a worker
	 * handed only its coordinator's name (mode/align.ts workerCardHeldText, or workerCardReferenceHeldText when
	 * only a named reference plan is handed over). Never a mode, and never part of `prompt`: a consumer that doesn't
	 * know it appends exactly today's text.
	 */
	card?: string;
	/**
	 * The whole card a team's coordinator is handed instead of `card` (§chat.alignment/coordinator-card): every
	 * field of each implementing alignment, labelled so nothing unpicked or turned down reads as a decision, plus
	 * any plan the chat named by id. Absent when `card` is. Never a mode.
	 */
	coordinatorCard?: string;
	/**
	 * The plan the worker was handed with `card` or `coordinatorCard`, so its row can name what it started from: the
	 * alignment that leads the card (the first implementing one, else the first named by id). Never a mode:
	 * `minorModes` and the modes a worker is given are untouched.
	 */
	plan?: WorkerPlan;
}

/**
 * Asked before each worker start (§chat.alignment/worker-handoff): the plan ids (`al_N`) the chat named in the
 * objective or prompt, so the engine can attach those non-implementing alignments as reference only. Additive:
 * an engine that doesn't know it ignores it, and the newest announcement stands.
 */
export interface ModeWorkerDiscoverEvent {
	version: 1;
	named?: string[];
	/** Takes what this worker gets, where the one who asks can wait for it: what a card of differences hands over is asked
	 * of its work's record. Without it, and in every other announcement, none of such a card's answers counts as released. */
	reply?(event: Promise<ModeWorkerEvent>): void;
}

const PLAN_ID = /^al_[1-9][0-9]*$/;

/** A discovery question as a listener may trust it, or undefined for anything malformed or of another version. */
export function parseModeWorkerDiscoverEvent(data: unknown): ModeWorkerDiscoverEvent | undefined {
	if (typeof data !== "object" || data === null || Array.isArray(data)) return undefined;
	const e = data as Record<string, unknown>;
	if (e.version !== 1) return undefined;
	const named = Array.isArray(e.named) ? e.named.filter((id): id is string => typeof id === "string" && PLAN_ID.test(id)) : undefined;
	return { version: 1, ...(named && named.length > 0 ? { named: [...new Set(named)] } : {}), ...(typeof e.reply === "function" ? { reply: e.reply as ModeWorkerDiscoverEvent["reply"] } : {}) };
}

/** An alignment a worker started from: its id and its title, the two things a row names it by. */
export interface WorkerPlan {
	id: string;
	title: string;
}

/** The cap on a plan's title on the wire (sessions schema WorkerEntry.plan), in characters. */
export const WORKER_PLAN_TITLE_MAX = 120;

/** A plan as a listener may trust it (§chat.alignment/worker-handoff): an alignment id and a title, else undefined. */
export function parseWorkerPlan(value: unknown): WorkerPlan | undefined {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	const { id, title } = value as Record<string, unknown>;
	if (typeof id !== "string" || !/^al_[1-9][0-9]*$/.test(id)) return undefined;
	if (typeof title !== "string" || title === "" || title.length > WORKER_PLAN_TITLE_MAX) return undefined;
	return { id, title };
}

/** The event as a listener should trust it, or undefined for anything malformed or of another version. */
export function parseModeWorkerEvent(data: unknown): ModeWorkerEvent | undefined {
	if (typeof data !== "object" || data === null) return undefined;
	const e = data as Record<string, unknown>;
	if (e.version !== 1 || !Array.isArray(e.minorModes) || e.minorModes.some((m) => typeof m !== "string" || m === "")) return undefined;
	if (e.prompt !== undefined && (typeof e.prompt !== "string" || e.prompt.trim() === "")) return undefined;
	// Project modes are additive: a malformed list drops itself, never the event.
	const projects = Array.isArray(e.projectModes) && e.projectModes.every((p) => isProjectModeSnapshot(p) && isProjectModeId(p.id)) ? (e.projectModes as ProjectModeSnapshot[]) : [];
	// The plan is additive too, and a plan with no card to name is never published.
	const card = typeof e.card === "string" && e.card.trim() !== "" ? e.card : undefined;
	const coordinatorCard = typeof e.coordinatorCard === "string" && e.coordinatorCard.trim() !== "" ? e.coordinatorCard : undefined;
	const plan = card === undefined && coordinatorCard === undefined ? undefined : parseWorkerPlan(e.plan);
	return {
		version: 1,
		minorModes: [...(e.minorModes as string[])],
		...(e.prompt === undefined ? {} : { prompt: e.prompt as string }),
		...(projects.length > 0 ? { projectModes: [...projects] } : {}),
		...(card === undefined ? {} : { card }),
		...(coordinatorCard === undefined ? {} : { coordinatorCard }),
		...(plan === undefined ? {} : { plan }),
	};
}

/**
 * The worker's side. Every pi worker loads the subagents worker marker first; it emits
 * `subagents:worker` at load and answers `subagents:worker-discover` with it. A mode extension
 * loaded into that worker (a worker on its worktree's own agent dir, §chat.worktrees/worktree-config)
 * asks at load and, when answered, takes the worker role: branch snapshots a fork copied from the
 * parent and mode.json are ignored, only its worker-scope `--minor` modes apply, and it offers no spec
 * writer. A bus signal rather than a flag or an env variable: an older mode extension ignores it (an
 * unknown flag is a startup error), and nothing leaks into the worker's own shells.
 */
export const WORKER_ROLE_EVENT = "subagents:worker";
export const WORKER_ROLE_DISCOVER_EVENT = "subagents:worker-discover";

export interface WorkerRoleEvent {
	version: 1;
}

// ── A card of differences and the record of its work ─────────────────────────

/** The chat's other cards of differences on its branch that aren't dropped. */
export interface OtherCard { card: string; made: string; title: string }
/** What the record has on a card's questions: the user's answer to each, null where none stands, and who has its change. */
export interface CardStanding {
	answers: Record<string, { decision: string; choice: "accept" | "change"; text: string; at: string; released: boolean } | null>;
	sent: Record<string, { to: string; name: string; at: string }>;
}
/** What the work's record answers. unrecorded: it couldn't be written, or nobody knows whether it was. */
export type CardAnswer =
	| (CardStanding & { work?: string; findings: Record<string, { line?: string; agreed: string }>; mistaken?: Record<string, string> })
	| { refused: string }
	| { unrecorded: string };
/** Asks the chat's host to record a card, on its own event bus. drops: the questions this call drops, and the differences it pointed a question away from. Nobody listens where no Sova server hosts the chat. */
export const CARD_RECORD_EVENT = "sova:card-record";
export interface CardRecordAsk { version: 1; doc: unknown; cards: readonly OtherCard[]; drops: readonly string[]; reply(answer: Promise<CardAnswer>): void }
