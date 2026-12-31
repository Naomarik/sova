/**
 * Pure team state: declared roles/ownership over exact worker IDs, bounded action
 * history, prompt headers and session-entry encoding. No process or UI dependency;
 * the manager in index.ts owns all worker creation and control.
 */
import * as path from "node:path";
import { handoffDir, notePathOf, roleSlug } from "./coordination.ts";
import type { MemberDuty } from "./mailbox.ts";
import type { AgentStatus, TaskOutcome } from "./runner.ts";
import type { MonitorDefaults, TeamDefaultsFile, WorkerTuple } from "./team-defaults.ts";
import { DELEGATE_PROFILE_INFO, isDelegateProfile, type DelegateProfileId } from "../mode/delegate.ts";
import type { TeamBriefingNow as TeamBriefing } from "./briefing.ts";

export const TEAM_ENTRY_TYPE = "subagents-team-v1";
/** Durable team events (handover, retire, wrap-up, pause, resume); Sova parses them. */
export const TEAM_EVENT_ENTRY_TYPE = "subagents-team-event-v1";
/** Each member's assignment and the main thread's later steers, so a reload restores them. */
export const ASSIGNMENT_ENTRY_TYPE = "subagents-team-assignment-v1";
export const MAX_SESSION_TEAMS = 16;
export const MAX_HISTORY_TEAMS = 16;
export const MAX_TEAM_MEMBERS = 24;
export const MAX_TEAM_ACTIONS = 50;
export const MAX_LABEL_CHARS = 64;
export const MAX_OWNED_PATHS = 32;
export const MAX_PATH_CHARS = 512;
const ACTION_PREVIEW_CHARS = 200;
const ERROR_CHARS = 500;
const TEAM_ID = /^team_(\d+)$/;
const WORKER_ID = /^ag_\d+$/;
const RUN_ID = /^run_\d+$/;
// C0/C1 controls would corrupt single-line UI rows and the prompt header.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const CONTROL_EXCEPT_NEWLINE_TAB = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/;

export interface TeamDefaults {
	backend?: string;
	model?: string;
	effort?: string;
	backendOptions?: Record<string, unknown>;
}
/** One member as accepted by team_create/team_add (one role, no count/fork/agentType). */
export interface TeamMemberInput {
	role: string;
	/** Its task (the team header is composed in front of it). Empty on a member created with its role alone (§app.teams/briefing). */
	prompt: string;
	ownedPaths?: string[];
	/** Set by the manager only: Sova's coordinator (and its successors) gets team_roster/team_steer. */
	orchestrator?: boolean;
	backend?: string;
	model?: string;
	effort?: string;
	tools?: string[];
	systemPrompt?: string;
	cwd?: string;
	wake?: boolean;
	backendOptions?: Record<string, unknown>;
	/** Extension sources the member loads beside its team tools (agent_spawn's rules). */
	extensions?: string[];
	/** Caller choices, separate from the tuple filled by a subagent profile. Internal only. */
	modelOverride?: Pick<TeamDefaults, "backend" | "model" | "effort">;
	/** The member's work kind (Delegate's four), as read: the chat's profile routes it to that kind's model. */
	kind?: DelegateProfileId;
	/** Set by the manager only: its tuple came from its kind's route, so the team's defaults give it nothing (no effort, no backendOptions). */
	kindRouted?: boolean;
	/** Set by the manager only (never a tool argument): a standing role from team defaults. */
	duty?: MemberDuty;
	/** In a review team: the last reviewer. */
	last?: boolean;
	/** Set by the manager only: the role this member succeeds (team_succeed). */
	successorOf?: string;
	/** Set by the manager only: the assignment the coordinator sees for this member (default: prompt). */
	assignment?: string;
	/** Set by the manager only: the task the chat wrote, in a team that builds from an agreed list; its coordinator divides it, so the member is created with none. */
	chatTask?: string;
	/** Set by the manager only, in such a team: the tools it was named with edit nothing. */
	readOnly?: true;
	/** Set by the manager only: the predecessor's worker ID; the successor inherits its steers. */
	successorOfId?: string;
}
/** A spawn spec for the shared manager path; `prompt` already carries the team header. */
export interface ComposedMemberSpec {
	name: string;
	prompt: string;
	backend: string;
	model?: string;
	effort?: string;
	tools?: string[];
	systemPrompt?: string;
	cwd?: string;
	wake?: boolean;
	backendOptions?: Record<string, unknown>;
	extensions?: string[];
}
export interface PersistedMember {
	/** Explicit member/call choices; absent on older records. */
	modelOverride?: Pick<TeamDefaults, "backend" | "model" | "effort">;
	/** The work kind it was named with; absent on a member named without one, or saved before kinds. A successor keeps it. */
	kind?: DelegateProfileId;
	workerId: string;
	role: string;
	ownedPaths: string[];
	orchestrator?: boolean;
	/** Team defaults' coordinator or monitor. Older readers (and Sova) ignore the key. */
	duty?: MemberDuty;
	/** The predecessor's worker ID (ag_NN), on a member started by team_succeed. */
	successorOf?: string;
	backend: string;
	model?: string;
	groupId: string;
	addedAt: number;
	/** Created with its role and no task: no instruction has been given to it yet (§app.teams/briefing).
	    Absent on every other member, older records included, so absent reads as instructed. */
	unbriefed?: true;
	/** The task the chat wrote for it, whole, in a team that builds from an agreed list: the coordinator's to divide, never sent to the member. */
	chatTask?: string;
	/** In such a team: the tools it was named with edit nothing, so its coordinator gives it nothing to build. */
	readOnly?: true;
}
export type TeamEntryData =
	| { version: 1; op: "create"; team: { id: string; name: string; objective: string; createdAt: number; briefing?: TeamBriefing; agreed?: string[]; review?: string }; members: PersistedMember[] }
	| { version: 1; op: "add"; teamId: string; members: PersistedMember[] }
	/** The member no longer holds a seat; its role stays reserved. */
	| { version: 1; op: "eject"; teamId: string; workerId: string; at: number };

/** Last state observed before retention removed the worker from the manager. */
export interface MemberSnapshot {
	status: AgentStatus;
	taskOutcome?: TaskOutcome;
	error?: string;
}
/**
 * `task` is the assignment the main thread gave (a successor inherits its predecessor's),
 * `steers` the main thread's later instructions, oldest first (a successor inherits those too),
 * `steersOmitted` how many older ones were dropped past MAX_OPERATOR_STEERS. The coordinator
 * sees them, so it routes the work it was given instead of inventing its own. Kept in memory and
 * in ASSIGNMENT_ENTRY_TYPE entries, which restoreHistory folds back after a reload.
 */
interface MemberRecord extends PersistedMember {
	last?: MemberSnapshot;
	task?: string;
	/** Who gave `task`: the chat at creation (absent, as it always was) or the coordinator's brief (a briefed team). */
	taskFrom?: "main" | "coordinator";
	steers?: string[];
	steersOmitted?: number;
	/** Released its seat (team_eject or a system eject). Never cleared. */
	ejectedAt?: number;
}
/** How much of one assignment a coordinator's header and roster quote. */
export const ASSIGNMENT_PREVIEW_CHARS = 1500;
/** How much of one assignment is kept (memory and session entry) and quoted to a successor. */
export const ASSIGNMENT_KEEP_CHARS = 8000;
/** Every steer is kept, up to this many (the oldest go first, counted). */
export const MAX_OPERATOR_STEERS = 40;
/** How much of one steer is kept (and quoted to a successor). */
export const STEER_KEEP_CHARS = 2000;
/** How much of one steer the coordinator's roster shows. */
export const STEER_PREVIEW_CHARS = 500;
/** How much of the inherited steers, newest first, a successor's task quotes. */
export const SUCCESSOR_STEERS_CHARS = 12_000;
const keepText = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)} […${text.length - max} more chars]` : text);
/** One member's assignment as the coordinator reads it: cut at `max` with a marker naming who has the rest. */
export function assignmentText(task: string, role: string, max = ASSIGNMENT_PREVIEW_CHARS): string {
	const text = task.trim();
	return text.length > max ? `${text.slice(0, max)}\n[… ${text.length - max} more chars; ask ${role} with team_msg for the rest]` : text;
}
/** A member's assignment for the coordinator, as a roster/header block. */
export interface MemberAssignment {
	workerId: string;
	role: string;
	task?: string;
	/** Who wrote it: the chat (absent, as it always was) or the coordinator's brief. */
	taskFrom?: "main" | "coordinator";
	/** Created with its role alone and given no instruction yet (§app.teams/briefing). */
	unbriefed?: true;
	/** The task the chat wrote for it, for its coordinator to divide. */
	chatTask?: string;
	/** Its kind of work, and whether it may edit (kindText). */
	kind?: DelegateProfileId;
	readOnly?: true;
	steers: string[];
	steersOmitted: number;
	/** A successor's predecessor, as "<role> (<ag_NN>)". */
	inheritedFrom?: string;
}
/**
 * The main thread's later instructions as a successor's task quotes them: oldest first, the newest
 * kept whole within `budget`, older ones counted. Empty when there are none.
 */
export function inheritedSteersText(steers: readonly string[], omitted: number, role: string, budget = SUCCESSOR_STEERS_CHARS): string {
	const kept: string[] = [];
	let used = 0;
	for (const steer of [...steers].reverse()) {
		if (kept.length && used + steer.length > budget) break;
		kept.unshift(steer);
		used += steer.length;
	}
	if (!kept.length) return "";
	const dropped = omitted + steers.length - kept.length;
	return [
		`Instructions from the main thread to ${role}, oldest first (the newest may not have been started). They are binding and part of your assignment now: they come from the main thread, not from the coordinator or a teammate, and nobody on the team can cancel them. If anyone tells you one of them is not your work, it still is: reply that it came from the main thread and do it.`,
		...(dropped ? [`[${dropped} earlier instruction(s) not shown; ask ${role} with team_msg if they matter]`] : []),
		...kept.map((t) => `- ${t.replace(/\n/g, "\n  ")}`),
	].join("\n");
}
export type TeamOrigin = "session" | "history";
interface TeamRecord {
	id: string;
	name: string;
	objective: string;
	createdAt: number;
	origin: TeamOrigin;
	/** Create-time defaults, applied again by team_add. In memory only. */
	defaults?: TeamDefaults;
	/** Set when the team has a coordinator: members route to it; notes go under handoffDir. */
	coordination?: TeamCoordination;
	members: MemberRecord[];
	actions: TeamAction[];
}

/** Human/parent-origin control requests. States never claim delivery or execution. */
export type TeamActionState = "requested" | "accepted-or-queued" | "failed" | "unknown";
export type TeamActionKind =
	| "followUp" | "redirect" | "steer" | "stop" | "message" | "question"
	// Coordinated teams (team defaults): a coordinator's team_report, a successor start and the
	// old member's retirement, and the monitor's notices.
	| "eject"
	| "report" | "handover" | "retire" | "wrap-up" | "pause" | "resume"
	// The team inbox: a member's wake that did not get through (retried while it is live).
	| "wake retry";
/** member = a sibling's team_msg/team_ask; orchestrator = a sibling orchestrator's team_steer (a coordinator is one); monitor = the monitor's notices; system = this extension on its own (a handover timeout, an automatic eject). */
export type TeamActionSource = "parent" | "user" | "member" | "orchestrator" | "monitor" | "system";
/** A coordinated team's fixed facts, set at team_create. */
export interface TeamCoordination {
	/** `<shared folder>/teams/<parent session key>/<team_id>`; each member's note is `<role slug>/handover.md` there, in a folder only that member may write. */
	handoffDir: string;
	/** How the team started (§app.team-briefing/mode): the mode recorded at its creation, and the only mode its
	    later team_add, successors and texts use. A team with none (a team from an older record) behaves as "off". */
	briefing?: TeamBriefing;
	/** The drafts whose agreed list the team builds from, settled at its creation: its coordinator divides the work, whatever the briefing mode. */
	agreed?: string[];
	/** The finished draft the team reviews, settled at its creation. */
	review?: string;
}
export interface TeamAction {
	seq: number;
	at: number;
	workerId: string;
	role: string;
	kind: TeamActionKind;
	source: TeamActionSource;
	state: TeamActionState;
	reason?: string;
	preview?: string;
}

/** What the manager can currently observe for a retained worker. */
export interface WorkerObservation {
	status: AgentStatus;
	taskOutcome?: TaskOutcome;
	error?: string;
	processAlive: boolean;
	settled: boolean;
	finished: boolean;
	model?: string;
}
export type MemberState = "working" | "idle" | "failed" | "done" | "stopping" | "stopped" | "unavailable";
export type MemberAvailability = "retained" | "pruned" | "previous-session";
export interface TeamMemberView {
	workerId: string;
	role: string;
	ownedPaths: readonly string[];
	orchestrator: boolean;
	duty?: MemberDuty;
	/** Created with its role and no task and not instructed yet (§app.teams/briefing). */
	unbriefed?: true;
	backend: string;
	model?: string;
	groupId: string;
	addedAt: number;
	/** True only for a worker the manager still retains in this session. */
	available: boolean;
	availability: MemberAvailability;
	reason?: string;
	state: MemberState;
	/** Live status when retained; last known status when pruned; absent for previous sessions. */
	status?: AgentStatus;
	taskOutcome?: TaskOutcome;
	error?: string;
	processAlive?: boolean;
	/** When the member released its seat; it is then left out of `counts`. */
	ejectedAt?: number;
}
export interface TeamView {
	id: string;
	name: string;
	objective: string;
	createdAt: number;
	origin: TeamOrigin;
	/** Present (true) on a team with a coordinator from team defaults. */
	coordinated?: true;
	members: TeamMemberView[];
	actions: TeamAction[];
	/** Seated members by state; ejected members are counted only in `ejected`. */
	counts: Record<MemberState, number>;
	ejected: number;
}

export const PRUNED_REASON = "Removed from the manager by finished-worker retention; last known status shown.";
export const HISTORY_REASON = "Recorded in an earlier session or before reload; its workers were stopped. agent_resume brings a member back idle, which makes the team live again.";

/** Display/comparison normalization for names and roles: trimmed, internal whitespace collapsed. */
export function normalizeLabel(value: string): string {
	return value.trim().replace(/\s+/g, " ");
}
const labelKey = (value: string) => normalizeLabel(value).toLowerCase();

function checkLabel(kind: string, value: unknown): string {
	if (typeof value !== "string") throw new Error(`Team ${kind} must be a string.`);
	const label = normalizeLabel(value);
	if (!label) throw new Error(`Team ${kind} must not be blank.`);
	if (label.length > MAX_LABEL_CHARS) throw new Error(`Team ${kind} "${label.slice(0, 20)}…" exceeds ${MAX_LABEL_CHARS} characters.`);
	if (CONTROL.test(label)) throw new Error(`Team ${kind} must be a single line without control characters.`);
	return label;
}

function checkObjective(value: unknown): string {
	if (typeof value !== "string" || !value.trim()) throw new Error("Team objective must not be blank.");
	const objective = value.trim();
	if (CONTROL_EXCEPT_NEWLINE_TAB.test(objective)) throw new Error("Team objective must not contain control characters.");
	return objective;
}

function checkPaths(role: string, paths: unknown): string[] {
	if (paths === undefined) return [];
	if (!Array.isArray(paths)) throw new Error(`ownedPaths for ${role} must be an array.`);
	if (paths.length > MAX_OWNED_PATHS) throw new Error(`ownedPaths for ${role} exceeds ${MAX_OWNED_PATHS} entries.`);
	const out: string[] = [];
	for (const raw of paths) {
		if (typeof raw !== "string" || !raw.trim()) throw new Error(`ownedPaths for ${role} must not contain blank entries.`);
		const p = raw.trim();
		if (p.length > MAX_PATH_CHARS || CONTROL.test(p)) throw new Error(`ownedPaths entry for ${role} must be one line of at most ${MAX_PATH_CHARS} characters.`);
		if (!out.includes(p)) out.push(p);
	}
	return out;
}

const ownership = (paths: readonly string[]) => (paths.length ? paths.join(", ") : "none declared");
/**
 * Which member tools the worker will actually have: pi members load member.ts, and so do
 * claude-code members (a pi worker on the Claude Code provider); any other backend loads nothing.
 */
export type MemberTooling = "pi" | "none";
export const memberTooling = (backend: string): MemberTooling => (backend === "pi" || backend === "claude-code" ? "pi" : "none");
export interface HeaderMember { role: string; ownedPaths: readonly string[]; duty?: MemberDuty; successorOf?: string; task?: string; steers?: readonly string[]; kind?: DelegateProfileId; readOnly?: true }
/** What a coordinated team's headers need: who coordinates, where notes go, the standing instructions. */
export interface CoordinationHeader {
	coordinatorRole: string;
	/** Absolute handover-note path for a role. */
	handoff(role: string): string;
	/** Team defaults as read for this header (the coordinator's and monitor's standing instructions). */
	defaults: TeamDefaultsFile;
	/** How this team starts (§app.teams/briefing): the modes brief every member or one at a time; "off" is a legacy team recorded before briefing. */
	briefing?: TeamBriefing;
	/** The team builds from an agreed list: its coordinator divides the promises, so it is shown each member's kind of work. */
	agreed?: boolean;
}

const OWNERSHIP_LINE =
	"Declared ownership is advisory coordination, not a lock: all members share one filesystem, so avoid editing paths another member owns unless your task says to.";
/** How team messages travel today: queued in the recipient's inbox, listed in a wake (§app.teams/inbox). */
const MSG_TOOL =
	"team_msg sends a message to a teammate by role or worker ID (or \"all\"): it is queued in their inbox, and an idle teammate is woken with a list of what waits (set needsReply when you need an answer).";
/** The inbox-zero norm every member's header carries (§app.teams/inbox-zero). */
export const INBOX_NORM =
	"Your inbox works the same way: a wake lists your items by id, kind, sender and subject; open one with team_inbox open <ids> to read it. Handle each item and close it in the same step as the work: a team_msg reply with replyTo set to the item closes it; otherwise team_inbox done <ids> with a short note on what you did. End each turn with nothing you have handled left open.";
const COORDINATED_TOOLS =
	`${MSG_TOOL} ${INBOX_NORM} team_ask sends a question to your team's coordinator; the answer arrives later in your inbox, so keep working on what does not depend on it or end your turn.`;
/** A long final answer is cut in the parent's completion message and in a Claude parent's history; a file survives both. */
export const LONG_REPORT_LINE =
	"If your final answer would run past about 3,500 characters, write the full report to a file and make your final message that file's path plus a short summary.";
const NO_SPAWN = "You cannot spawn, add or stop workers, and nothing you do reaches outside this team; the parent session remains the authority.";

/** The monitor's standing instruction, with the thresholds as read now. */
export function monitorStanding(m: MonitorDefaults, coordinatorRole: string): string[] {
	return [
		`You are this team's monitor. You do no project work, hold no file tools, and never reach the operator. Standing instruction — repeat it at every wake:`,
		`1. Call team_roster. It lists each member's context (tokens/window/%), the current thresholds and the provider usage windows this team's models spend from.`,
		`2. Any member at or over ${m.contextPct}% of its context window: team_msg it with notice "wrap-up" (finish the step it is in, write its handover note to the path in its header, end its turn), and team_msg the coordinator ${coordinatorRole} with notice "wrap-up" naming that member, so it can start a successor with team_succeed. Tell each member once per crossing.`,
		m.usage.enabled
			? `3. If the roster marks any usage window AT/OVER the pause threshold (it marks one only when no login of that provider has headroom — a non-weekly window such as 5h at ${m.usage.pausePct}% or more, or a 7d window at 100%; a 7d window below 100% is informational, and a provider with headroom on any login is never a reason to pause): team_msg ${coordinatorRole} with notice "pause" (which window, when it resets) so the whole team wraps up and goes idle; then wake_nudge schedule at that reset time plus ${m.usage.resumeMarginMinutes} min (if that is more than 24h away, schedule 24h and re-check) and end your turn. When woken after a pause: once that window's reset time plus ${m.usage.resumeMarginMinutes} min has passed, team_msg ${coordinatorRole} with notice "resume"; otherwise schedule again. The parent refuses a resume before then, and its refusal says when to try.`
			: "3. Provider usage is not watched for this team.",
		`4. Otherwise wake_nudge schedule delay "${m.everyMinutes}m" and end your turn. Never sleep or poll in a shell: your turn must end between checks. Keep each turn short. While no teammate is working (and the team is not paused), the parent holds your next check and delivers it when someone starts working again.`,
		`5. Each check arrives as an item in your inbox. Before you end each turn, close that check's item and every other item you handled with team_inbox done <ids> (a short note on what you did), so your inbox is at zero.`,
		"The roster's thresholds line is re-read from team defaults each time; where it differs from this header, follow the roster.",
		...(m.instructions ? [`Additional instructions from team defaults: ${m.instructions}`] : []),
	];
}

/** One main-thread steer on one line, as the coordinator's roster, header and handover message show it. */
export const steerPreview = (steer: string): string => {
	const flat = steer.replace(/\s*\n\s*/g, " ");
	return flat.length > STEER_PREVIEW_CHARS ? `${flat.slice(0, STEER_PREVIEW_CHARS)} […]` : flat;
};
/** The label over a member's main-thread steers wherever the coordinator reads them (N8: binding, never countermanded). */
export const bindingSteersLabel = (role: string, inheritedFrom?: string): string =>
	`Later instructions from the main thread (binding: part of ${role}'s assignment${inheritedFrom ? `, including any inherited from ${inheritedFrom}` : ""}; never tell ${role} they are not its work), newest last:`;
/** A member's assignment label where the coordinator reads it: who wrote it, never a guess (§app.teams/briefing). */
export const assignmentLabel = (m: { role: string; taskFrom?: "main" | "coordinator" }): string =>
	m.taskFrom === "coordinator" ? `Briefed by you (${m.role}'s assignment):` : "Assigned task (from the main thread):";
/** The coordinator's view of one teammate's assignment, indented under its roster/header line. */
export const assignmentLines = (m: { role: string; task?: string; taskFrom?: "main" | "coordinator"; steers?: readonly string[] }, indent: string): string[] => [
	...(m.task ? [`${indent}${assignmentLabel(m)}`, ...assignmentText(m.task, m.role).split("\n").map((line) => `${indent}| ${line}`)] : []),
	...(m.steers?.length ? [`${indent}${bindingSteersLabel(m.role)}`, ...m.steers.map((t) => `${indent}> ${steerPreview(t)}`)] : []),
];

function coordinationLines(member: HeaderMember, tooling: MemberTooling, coordination: CoordinationHeader): string[] {
	const handoff = `Your handover note path: ${coordination.handoff(member.role)}.`;
	// A monitor has no file tools: it hands over by team_msg, never through a note.
	const successor = member.successorOf
		? [member.duty === "monitor"
			? `You succeed the monitor ${member.successorOf}. It has no handover note: it briefs you over team_msg. Ask ${member.successorOf} with team_msg for what you need (pending checks, notices it sent, whether a usage pause is in force). Once you have taken over, call team_ready: ${member.successorOf} is then retired with its pending nudges, and you continue the standing instruction.`
			: `You succeed ${member.successorOf}, whose context is running out. Start from its handover note at ${coordination.handoff(member.successorOf)}: continue from the state it records, do not redo steps it marks done, and verify them cheaply (ls, a quick grep, the tail of a file) instead of re-reading large inputs. If anything is unclear or missing, ask ${member.successorOf} with team_msg (at least once when in doubt) before you call team_ready, which retires it. Once you have taken over, call team_ready and continue its work. Its assignment and the main thread's instructions to it, quoted in your task, are yours now and binding.`]
		: [];
	if (tooling === "none") {
		return [
			`Messages from teammates or the coordinator ${coordination.coordinatorRole} can arrive as new instructions in your session. You have no tool to reply directly, so put anything meant for them in your final answer; it is delivered to the coordinator.`,
		];
	}
	if (member.duty === "monitor") {
		return [...monitorStanding(coordination.defaults.monitor, coordination.coordinatorRole), ...successor];
	}
	if (member.duty === "coordinator") {
		const extra = coordination.defaults.coordinator.instructions;
		const mode = coordination.briefing ?? "off";
		const operatorAndRest = [
			`You are the only member who talks to the operator. Teammates' final answers and team_ask questions are delivered to you. team_report tells the operator about a milestone or a concern and asks for nothing; team_ask is for a question or decision you need. Your own final answer goes to the operator, and wakes them only once no teammate is working, so while you wait end your turn with a one-line status.`,
			`team_roster shows your teammates' live state, context and assignments; team_steer sends instructions to one teammate by role (mode followUp queues after their current task, redirect replaces it). ${MSG_TOOL} Teammates' reports and questions arrive as items in your inbox. Keep it at zero: close each report, question and notice in the same step as handling it, a question by answering it with team_msg and replyTo set to it, anything else with team_inbox done <ids> and a short note. A wake lists items by id, kind, sender and subject; open one with team_inbox open <ids> to read it.`,
			`When the monitor flags a member over its context threshold and that member's assigned work is not verifiably finished, call team_succeed { role }. Decline only if the member has already completed its assigned task. A working member is first told to write its handover note and end its turn; its successor (same model) starts once the note exists and that turn has ended, or at the handover timeout, and you get a message naming it. The successor calls team_ready once briefed, and the old member is then retired. A monitor has no note: its successor starts at once and is briefed over team_msg.`,
			`On a monitor "pause" notice: tell every working teammate to wrap up and end its turn, report the pause to the operator with team_report (which window, when it resets, what stopped), then end yours. On "resume": restart them with team_steer and report the resume with team_report.`,
			`You cannot spawn, add or stop members except through team_succeed, and nothing you do reaches outside this team. Acceptance of a steer or message is not execution: verify with team_roster. ${handoff}`,
			...(extra ? [`Additional instructions from team defaults: ${extra}`] : []),
			...successor,
		];
		if (mode !== "off")
			return [
				"You are this team's coordinator. You do no implementation yourself: never edit project files or do the objective's work; you assign the work, check results, unblock members and keep the team moving.",
				`You assign the work: a member that waits for its brief has nothing to run, and your first message to it is its brief, which is also what starts it. Before your first brief, read the objective, each file it tells you to read, any plan or agreed list you were given, and team_roster; then look in the project only for what the briefs need: the files each part touches, where parts meet, how the work is checked. Ask the chat with team_ask when a fact, limit or decision is missing or two of them conflict, neither what you read nor the project settles it, and it changes what a member does; or when the objective needs work no member can take. Never guess one of these, and hold only the members whose work depends on the answer.`,
				`Then ${mode === "one"
					? "send the brief of the first member who can start with team_steer, then brief the next when the work needs it (a report or a question can be what makes it needed). A member without its brief waits and does nothing, so never leave one waiting once its work can start."
					: "brief every member whose brief is still owed, sending each its brief with team_steer, so the team starts together. Only a member you hold for an answer waits: brief it when the answer comes."}`,
				`A brief says the task and what done looks like, the decisions and limits that bear on it and what was turned down where it bears on its work, the files and interfaces it shares and with whom, the conventions, how to verify it, what to report and to whom, and its place in the order. Write it from what you were given and what you found, keeping to each member's role and owned paths. Copy every limit, decision and turned-down idea that bears on it under "From the chat:", word for word, never summarised. Keep what is marked as the user's marked that way, and mark nothing else as theirs. Name a file and the part to read rather than retype it. It is recorded as that member's assignment.`,
				`Never contradict an instruction the chat itself gave a member: a steer or message the chat sent a member is part of its assignment, and so is what a successor inherited from its predecessor; check team_roster before you tell a member what not to do. A member whose row says it waits for its brief has been given nothing yet: if the chat has started it, continue from what the chat said instead of briefing over it. Direct a teammate only where its assignment leaves a gap or it is blocked. The split, the order and routine choices are yours to decide.`,
				...operatorAndRest,
			];
		return [
			"You are this team's coordinator. You do no implementation yourself: never edit project files or do the objective's work; route and unblock the work the main thread assigned, check results, and keep the team moving.",
			"The main thread (the parent session) assigns the work: each teammate's assigned task is listed above under its role, and team_roster lists them with the main thread's later instructions. Never invent tasks, never reassign or cancel a teammate's assigned work, and never tell a teammate that its task was not assigned: the main thread's steers and follow-ups to a member are legitimate assignments you must not countermand. You never tell a member that work from the main thread is not its work, and that includes the instructions a successor inherited from its predecessor, which are the successor's assignment; check team_roster before you tell a member what not to do. Direct a teammate only where its assignment leaves a gap or it is blocked; if the objective seems to need work nobody was given, ask the operator with team_ask.",
			...operatorAndRest,
		];
	}
	return [
		`Team tools: ${COORDINATED_TOOLS}`,
		`This team has a coordinator, ${coordination.coordinatorRole}: report to it, not to the operator. Your final answer and your team_ask questions are delivered to the coordinator. ${handoff} If you are told to wrap up (your context is running high), finish the step you are in, write a handover note there (state, decisions, open work, files touched) and end your turn.`,
		`${NO_SPAWN} Your final answer is your report.`,
		...successor,
	];
}

/** One line, standing in every unbriefed member's instructions (§app.teams/briefing): its turn is never its own to begin. */
export const NO_ASSIGNMENT_LINE =
	"You have no assignment yet: do not start work. Your coordinator's first message is your brief; until it arrives there is nothing for you to do, and you must not read, edit or run anything as if there were.";

/**
 * The header a member is told who it is by, without its task. Every member's standing text and every
 * task's first message compose from this one list, so the facts a member reads never differ between
 * the two forms.
 */
export function memberHeaderLines(
	team: { id: string; name: string; objective: string },
	member: HeaderMember,
	others: readonly HeaderMember[],
	joining: "creation" | "addition",
	tooling: MemberTooling,
	coordination: CoordinationHeader,
): string[] {
	const mark = (m: HeaderMember) => (m.duty ? ` (${m.duty})` : "");
	// Only the coordinator is shown its teammates' assignments: it routes that work.
	const briefs = coordination.briefing !== undefined && coordination.briefing !== "off";
	const assigned = (o: HeaderMember) => (member.duty === "coordinator" && !o.duty ? [...(briefs ? [`  ${kindText(o)}`] : []), ...assignmentLines(o, "  ")] : []);
	return [
		"[Team assignment from the parent Pi session]",
		`Team: ${team.name} (${team.id})`,
		`Objective: ${team.objective}`,
		`Your role: ${member.role}${mark(member)}`,
		`Your declared ownership: ${ownership(member.ownedPaths)}`,
		`Other members ${joining === "creation" ? "at team creation" : "when you joined"}:`,
		...(others.length ? others.flatMap((o) => [`- ${o.role}${mark(o)}: ${ownership(o.ownedPaths)}`, ...assigned(o)]) : ["- none"]),
		OWNERSHIP_LINE,
		...coordinationLines(member, tooling, coordination),
		LONG_REPORT_LINE,
	];
}

/**
 * Deterministic header prepended to each member's task before backend validation, so
 * length limits apply to exactly what the worker receives. Existing workers are
 * never told about later additions. `tooling` states what the worker will really
 * have: pi and claude-code members load member.ts.
 */
export function composeMemberPrompt(
	team: { id: string; name: string; objective: string },
	member: HeaderMember,
	others: readonly HeaderMember[],
	task: string,
	joining: "creation" | "addition",
	tooling: MemberTooling,
	coordination: CoordinationHeader,
): string {
	return [
		...memberHeaderLines(team, member, others, joining, tooling, coordination),
		"",
		"[Your task]",
		task,
	].join("\n");
}

/**
 * A member created with its role and no task (§app.teams/briefing): its header is its standing
 * instructions, not a message. `noEdit` is its kind's line for the kinds that never edit, standing
 * here rather than appended to a task that does not exist.
 */
export function composeMemberStanding(
	team: { id: string; name: string; objective: string },
	member: HeaderMember,
	others: readonly HeaderMember[],
	joining: "creation" | "addition",
	tooling: MemberTooling,
	coordination: CoordinationHeader,
	noEdit?: string,
): string {
	return [
		...memberHeaderLines(team, member, others, joining, tooling, coordination),
		NO_ASSIGNMENT_LINE,
		...(noEdit ? ["", noEdit] : []),
	].join("\n");
}

/**
 * Pure: the coordinator and monitor every team_create adds are Sova's, so a member the chat names
 * with either role is refused before any worker starts.
 */
export function checkStandingRoles(d: TeamDefaultsFile, members: readonly TeamMemberInput[]): void {
	const key = (role: string) => normalizeLabel(role).toLowerCase();
	for (const [duty, role] of [["coordinator", d.coordinator.role], ["monitor", d.monitor.role]] as const) {
		const clash = members.find((m) => typeof m.role === "string" && key(m.role) === key(role));
		if (clash) throw new Error(`Role ${normalizeLabel(clash.role)} is the role of the ${duty} Sova adds to every team (${normalizeLabel(role)}); give that member another role.`);
	}
}

/** A legacy team's coordinator task (recorded without briefing): today's words, byte for byte. */
export const COORDINATOR_TASK =
	"Coordinate this team toward the objective. Check team_roster and read each teammate's assigned task: that is the work you route. Unblock it (team_steer or team_msg only where a teammate is blocked or its assignment leaves a gap; never invent, replace or cancel a task), then end your turn: teammates' reports and questions arrive here as new messages. Verify their work against their assignments, keep them moving, report milestones with team_report, and finish with the team's outcome as your final answer.";
/**
 * A briefed team's coordinator task (one text for both briefing modes): the standing lines already say how to
 * brief, so its first message only says to follow them, end the turn, and how to run the team afterwards.
 */
export function coordinatorTask(briefing: TeamBriefing): string {
	if (briefing === "off") return COORDINATOR_TASK;
	return "Coordinate this team toward the objective. Follow the briefing instructions above, then end your turn: teammates' reports and questions and the chat's answers arrive here as new messages. As they arrive, verify results against assignments, decide what is next, keep the team moving, report milestones with team_report, and finish with the team's outcome as your final answer.";
}
/** What its task adds when the team builds from an agreed list: the division comes first, and the chat's tasks are its to divide. */
export const agreedCoordinatorTask = (task: string, drafts: readonly string[]): string =>
	`${task}\n\nThis team builds from an agreed list (${drafts.join(", ")}). Before you send any brief, write the division as your instructions say (Dividing the promises).`;
/** The tasks the chat wrote, whole, each under its member's role; empty when it wrote none. */
export const chatTasksText = (members: readonly { role: string; chatTask?: string }[]): string => {
	const written = members.filter((m) => m.chatTask?.trim());
	return written.length ? ["The tasks the chat wrote, for you to divide. None was sent to its member:", ...written.map((m) => `### ${m.role}\n${m.chatTask!.trim()}`)].join("\n\n") : "";
};
/** team_create's and team_add's line for such a team. */
export const agreedTeamLine = (drafts: readonly string[], tasks: boolean): string =>
	`This team builds from an agreed list (${drafts.join(", ")}). ${tasks ? "The tasks you wrote went to its coordinator, which" : "Its coordinator"} divides the promises and briefs each member; members wait for its brief.`;
export const MONITOR_TASK =
	"Run your standing instruction now: call team_roster once, act on anything over a threshold, then schedule your next check with wake_nudge and end your turn.";
/** A monitor's successor runs the standing instruction, not a worker's "continue the work" task. */
export const monitorSuccessorTask = (oldRole: string, oldId: string, oldLive = true): string =>
	oldLive
		? `You take over from the monitor ${oldRole} (${oldId}). Ask it with team_msg for anything you need (pending checks, notices sent, whether a usage pause is in force), call team_ready once you have taken over, then: ${MONITOR_TASK}`
		: `You take over from the monitor ${oldRole} (${oldId}), which has already ended: there is nobody to ask and no team_ready to call. ${MONITOR_TASK}`;

/**
 * A worker's successor's task (N4, N5): start from the note, never redo what it marks done,
 * verify cheaply, ask the predecessor when unclear. The quoted assignment and the main thread's
 * later instructions are background, not a script to restart from step 1. `missing` says why the
 * note may not be there (the successor was started without it).
 */
export function workerSuccessorTask(o: {
	oldRole: string; oldId: string; note: string; oldLive: boolean; missing?: string;
	assignment?: string;
	/** Who gave that assignment: the chat (absent, as it always was) or the coordinator's brief. */
	assignmentFrom?: "main" | "coordinator";
	steers: readonly string[]; steersOmitted: number;
	/** The successor is the team's coordinator: its own team_ask reaches the main thread. */
	coordinator?: boolean;
	/** The predecessor's work kind: a Planning & specs or Investigation successor is told not to edit. */
	kind?: DelegateProfileId;
}): string {
	const later = inheritedSteersText(o.steers, o.steersOmitted, o.oldRole);
	const noEdit = noEditLine(o.kind);
	return [
		`Continue the work of ${o.oldRole} (${o.oldId}), whose context is running out. Its handover note at ${o.note} is where you start: read it first and continue from the state it records. Do not redo steps the note marks done; verify them cheaply (ls, a quick grep, the tail of a file) instead of re-reading large inputs or re-running earlier steps.`,
		...(o.missing
			? [`The note may be missing or incomplete: ${o.missing}. If it is not there, ${o.oldLive ? `ask ${o.oldRole} with team_msg for its state before you do anything else` : "work out the state from the files it owned and the assignment below"}.`]
			: []),
		o.oldLive
			? `If anything in the note is unclear, missing or contradicts what you see, ask ${o.oldRole} with team_msg (at least once when in doubt; it answers until it is retired) before you call team_ready, which retires it. Call team_ready as soon as you have taken over, then carry on with its work and report as it would have.`
			: `${o.oldRole} has already ended: there is nobody to ask and no team_ready to call. Carry on with its work and report as it would have.`,
		...(o.assignment
			? [
				`The assignment below, with the later instructions after it, is binding: it is what you must get done. It is not a script to restart from step 1: the note says how far it got.`,
				"",
				`Its assignment ${o.assignmentFrom === "coordinator" ? "from its coordinator" : "from the main thread"}:\n${o.assignment}`,
			]
			: [o.oldLive ? `Its original assignment is not known here: ask ${o.oldRole} for it with team_msg.` : `Its original assignment is not known here: ask ${o.coordinator ? "the main thread" : "the coordinator"} with team_ask.`]),
		...(later ? ["", later] : []),
		...(noEdit ? ["", noEdit] : []),
	].join("\n");
}

/** The kinds whose members never edit: Planning & specs and Investigation. */
export const NON_EDITING_KINDS: readonly DelegateProfileId[] = ["planning", "investigation"];
/** What a non-editing member (and each successor of one) is told; undefined for the kinds that edit. */
export function noEditLine(kind: DelegateProfileId | undefined): string | undefined {
	if (!kind || !NON_EDITING_KINDS.includes(kind)) return undefined;
	return `Your work kind is ${DELEGATE_PROFILE_INFO[kind].label}: do not edit, create or delete project files. Read, search and run read-only commands, and report what you find and propose by message and in your final answer. The only files you write are your handover note and reports: one your brief or instructions name, or the full report a long final answer needs, in this chat's shared folder ($SOVA_SHARED_DIR) or this draft's reports folder.`;
}

/** A member's kind of work and whether it may edit, as its briefing coordinator is shown it. */
export const kindText = (m: { kind?: DelegateProfileId; readOnly?: true }): string =>
	`Kind of work: ${m.kind ? DELEGATE_PROFILE_INFO[m.kind].label : "none named"}; ${noEditLine(m.kind) ? "told not to edit" : m.readOnly ? "has no tool that edits" : "may edit"}`;

/** A synthesized coordinator or monitor as a team member input (duty set; the monitor gets no built-in tools). */
export function synthesizedMember(duty: MemberDuty, role: string, tuple: WorkerTuple, briefing: TeamBriefing = "off"): TeamMemberInput {
	const task = duty === "coordinator" ? coordinatorTask(briefing) : MONITOR_TASK;
	return {
		role, prompt: task, backend: tuple.backend, model: tuple.model, ...(tuple.effort ? { effort: tuple.effort } : {}),
		duty, ...(duty === "coordinator" ? { orchestrator: true } : { tools: [] }),
	};
}

/** Backend a member will run on, before spec resolution: member field, then team defaults, then pi. */
export const memberBackend = (member: { backend?: string }, defaults: TeamDefaults | undefined): string => member.backend ?? defaults?.backend ?? "pi";

/** Defaults apply only to members whose resolved backend matches the defaults' backend. */
export function resolveMemberSpec(member: TeamMemberInput, role: string, prompt: string, defaults: TeamDefaults | undefined): ComposedMemberSpec {
	const defaultBackend = defaults?.backend ?? "pi";
	const backend = member.backend ?? defaultBackend;
	// A member routed by its kind outranks the team-wide choice: only what is named on the member itself counts.
	const inherit = defaults && backend === defaultBackend && !member.kindRouted ? defaults : undefined;
	const backendOptions = inherit?.backendOptions || member.backendOptions
		? { ...inherit?.backendOptions, ...member.backendOptions }
		: undefined;
	const spec: ComposedMemberSpec = { name: role, prompt, backend };
	const model = member.model ?? inherit?.model;
	const effort = member.effort ?? inherit?.effort;
	if (model !== undefined) spec.model = model;
	if (effort !== undefined) spec.effort = effort;
	if (backendOptions !== undefined) spec.backendOptions = backendOptions;
	if (member.tools !== undefined) spec.tools = member.tools;
	if (member.systemPrompt !== undefined) spec.systemPrompt = member.systemPrompt;
	if (member.cwd !== undefined) spec.cwd = member.cwd;
	if (member.wake !== undefined) spec.wake = member.wake;
	if (member.extensions !== undefined) spec.extensions = [...member.extensions];
	return spec;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decodeMember(value: unknown): PersistedMember | undefined {
	if (!isRecord(value)) return undefined;
	const { workerId, role, ownedPaths, backend, model, groupId, addedAt, orchestrator, duty, successorOf, modelOverride, kind, unbriefed, chatTask, readOnly } = value;
	if (unbriefed !== undefined && unbriefed !== true) return undefined;
	if (kind !== undefined && !isDelegateProfile(kind)) return undefined;
	if (modelOverride !== undefined && (!isRecord(modelOverride) || Object.entries(modelOverride).some(([k, v]) => !["backend", "model", "effort"].includes(k) || typeof v !== "string" || v.length > 200 || CONTROL.test(v)))) return undefined;
	if (orchestrator !== undefined && typeof orchestrator !== "boolean") return undefined;
	if (duty !== undefined && duty !== "coordinator" && duty !== "monitor") return undefined;
	if (successorOf !== undefined && (typeof successorOf !== "string" || !WORKER_ID.test(successorOf))) return undefined;
	if (typeof workerId !== "string" || !WORKER_ID.test(workerId)) return undefined;
	if (typeof groupId !== "string" || !RUN_ID.test(groupId)) return undefined;
	if (typeof backend !== "string" || !backend || backend.length > MAX_LABEL_CHARS || CONTROL.test(backend)) return undefined;
	if (model !== undefined && (typeof model !== "string" || model.length > 200 || CONTROL.test(model))) return undefined;
	if (typeof addedAt !== "number" || !Number.isFinite(addedAt)) return undefined;
	try {
		return {
			workerId, role: checkLabel("role", role), ownedPaths: checkPaths("member", ownedPaths), backend,
			...(model === undefined ? {} : { model }), groupId, addedAt, ...(orchestrator ? { orchestrator: true } : {}),
			...(duty === undefined ? {} : { duty }), ...(successorOf === undefined ? {} : { successorOf }),
			...(modelOverride === undefined ? {} : { modelOverride: { ...modelOverride } }),
			...(kind === undefined ? {} : { kind }),
			...(unbriefed === true ? { unbriefed: true as const } : {}),
			...(typeof chatTask === "string" && chatTask ? { chatTask } : {}),
			...(readOnly === true ? { readOnly: true as const } : {}),
		};
	} catch {
		return undefined;
	}
}

/** Strict decoder for persisted entries; anything malformed is ignored, never partially adopted. */
export function decodeTeamEntry(data: unknown): TeamEntryData | undefined {
	if (!isRecord(data) || data.version !== 1) return undefined;
	if (data.op === "eject") {
		const { teamId, workerId, at } = data;
		if (typeof teamId !== "string" || !TEAM_ID.test(teamId) || typeof workerId !== "string" || !WORKER_ID.test(workerId)) return undefined;
		if (typeof at !== "number" || !Number.isFinite(at)) return undefined;
		return { version: 1, op: "eject", teamId, workerId, at };
	}
	if (!Array.isArray(data.members)) return undefined;
	if (data.members.length > MAX_TEAM_MEMBERS) return undefined;
	const members = data.members.map(decodeMember);
	if (members.some((m) => !m)) return undefined;
	const valid = members as PersistedMember[];
	if (new Set(valid.map((m) => labelKey(m.role))).size !== valid.length) return undefined;
	if (data.op === "create" && isRecord(data.team)) {
		const { id, name, objective, createdAt, briefing, agreed, review } = data.team;
		const drafts = Array.isArray(agreed) ? agreed.filter((d): d is string => typeof d === "string" && d !== "") : [];
		const mode = briefing === "all" || briefing === "one" ? briefing : undefined;
		if (typeof id !== "string" || !TEAM_ID.test(id) || typeof createdAt !== "number" || !Number.isFinite(createdAt)) return undefined;
		try {
			return { version: 1, op: "create", team: { id, name: checkLabel("name", name), objective: checkObjective(objective), createdAt, ...(mode ? { briefing: mode } : {}), ...(drafts.length ? { agreed: drafts } : {}), ...(typeof review === "string" && review ? { review } : {}) }, members: valid };
		} catch {
			return undefined;
		}
	}
	if (data.op === "add" && typeof data.teamId === "string" && TEAM_ID.test(data.teamId)) {
		return { version: 1, op: "add", teamId: data.teamId, members: valid };
	}
	return undefined;
}

interface EntryLike { type?: unknown; customType?: unknown; data?: unknown }
const teamEntries = (entries: readonly unknown[]) =>
	entries.flatMap((entry) => {
		const e = entry as EntryLike | null;
		if (!e || e.type !== "custom" || e.customType !== TEAM_ENTRY_TYPE) return [];
		const decoded = decodeTeamEntry(e.data);
		return decoded ? [decoded] : [];
	});

/** Members holding a seat: everyone recorded except ejected members. */
const seated = (team: { members: readonly MemberRecord[] }) => team.members.filter((m) => m.ejectedAt === undefined).length;
/** UTC second precision, for tool text the model reads. */
export const ejectedStamp = (at: number) => new Date(at).toISOString().replace(/\.\d{3}Z$/, "Z");
const historyRefusal = (team: { id: string; name: string }) =>
	`Team ${team.id} (${team.name}) is history from an earlier session; its workers are gone. Create a new team with team_create.`;
/** States in which a member still occupies its worker; team_eject refuses these. */
const BUSY_STATES: ReadonlySet<MemberState> = new Set(["working", "idle", "stopping"]);

function emptyCounts(): Record<MemberState, number> {
	return { working: 0, idle: 0, failed: 0, done: 0, stopping: 0, stopped: 0, unavailable: 0 };
}

export function memberState(observed: WorkerObservation | undefined): MemberState {
	if (!observed) return "unavailable";
	// Rebuilt after a restart, no process: not a member anyone can reach until agent_resume.
	if (observed.status === "restored") return "unavailable";
	if (observed.status === "killed") return "stopped";
	if (observed.status === "stopping") return "stopping";
	if (!observed.settled && !observed.finished) return "working";
	if (observed.status === "error" || observed.taskOutcome === "error" || observed.taskOutcome === "aborted" || observed.error) return "failed";
	return observed.status === "waiting" ? "idle" : "done";
}

export interface PreparedCreate {
	teamId: string;
	name: string;
	objective: string;
	defaults?: TeamDefaults;
	coordination: TeamCoordination;
	members: PreparedMember[];
	release(): void;
}
export interface PreparedAdd {
	teamId: string;
	name: string;
	members: PreparedMember[];
	release(): void;
}
export interface PreparedMember {
	modelOverride?: Pick<TeamDefaults, "backend" | "model" | "effort">;
	kind?: DelegateProfileId;
	role: string;
	ownedPaths: string[];
	orchestrator: boolean;
	duty?: MemberDuty;
	/** A member of a coordinated team that is not its coordinator: routed to the coordinator. */
	coordinated: boolean;
	successorOf?: string;
	/** The predecessor's worker ID (team_succeed): persisted as the record's successorOf. */
	successorOfId?: string;
	/** The assignment the coordinator sees (the caller's prompt; a successor's predecessor's). Empty on a member created with its role alone. */
	task: string;
	/** Its whole task without the team header around it (`task` is cut to what the roster keeps); absent on a member with none. */
	brief?: string;
	/** Created with its role and no task (§app.teams/briefing): nothing has been asked of it yet. */
	unbriefed?: true;
	/** In a review team: the last reviewer. */
	last?: true;
	chatTask?: string;
	readOnly?: true;
	spec: ComposedMemberSpec;
}
/** A session team member as the parent needs it for mediation: who they are and who their siblings are. */
export interface MemberInfo {
	team: { id: string; name: string; coordination?: TeamCoordination };
	member: PersistedMember;
	siblings: PersistedMember[];
}

const idOrder = (id: string) => Number(/^ag_(\d+)$/.exec(id)?.[1] ?? 0);
const copyMember = (m: PersistedMember): PersistedMember => ({
	workerId: m.workerId, role: m.role, ownedPaths: [...m.ownedPaths], backend: m.backend, groupId: m.groupId, addedAt: m.addedAt,
	...(m.model === undefined ? {} : { model: m.model }), ...(m.orchestrator ? { orchestrator: true } : {}), ...(m.duty ? { duty: m.duty } : {}),
	...(m.successorOf ? { successorOf: m.successorOf } : {}),
	...(m.modelOverride ? { modelOverride: { ...m.modelOverride } } : {}),
	...(m.kind ? { kind: m.kind } : {}),
	...(m.unbriefed ? { unbriefed: true as const } : {}),
	...(m.chatTask ? { chatTask: m.chatTask } : {}),
	...(m.readOnly ? { readOnly: true as const } : {}),
});
function coordinationHeader(coordination: { handoffDir: string; defaults: TeamDefaultsFile }, coordinatorRole: string, briefing: TeamBriefing = "off", agreed = false): CoordinationHeader {
	return {
		coordinatorRole,
		handoff: (role) => notePathOf(coordination.handoffDir, role),
		defaults: coordination.defaults,
		briefing,
		...(agreed ? { agreed } : {}),
	};
}
/** A checked member as the spawn path needs it: everyone but the coordinator is wake:false. */
function prepared(
	m: { role: string; ownedPaths: string[]; orchestrator: boolean; duty?: MemberDuty; successorOf?: string; successorOfId?: string; task: string; unbriefed?: true; input: TeamMemberInput },
	prompt: string, defaults: TeamDefaults | undefined, standing?: string,
): PreparedMember {
	const routed = m.duty !== "coordinator";
	const spec = resolveMemberSpec(routed ? { ...m.input, wake: false } : m.input, m.role, standing === undefined ? prompt : "", defaults);
	if (standing !== undefined) {
		// The role is identity, not a message: it is the member's standing instructions, before any
		// message and across a reload, and the coordinator's brief is its first message.
		spec.prompt = "";
		spec.systemPrompt = [m.input.systemPrompt, standing].filter(Boolean).join("\n\n");
	}
	return {
		role: m.role, ownedPaths: m.ownedPaths, orchestrator: m.orchestrator, coordinated: routed, spec, task: m.task,
		...(m.unbriefed ? {} : { brief: m.input.prompt }),
		modelOverride: m.input.modelOverride ?? (m.duty ? {} : {
			...(m.input.backend !== undefined ? { backend: m.input.backend } : defaults?.backend !== undefined ? { backend: defaults.backend } : {}),
			...(spec.model !== undefined ? { model: spec.model } : {}),
			...(spec.effort !== undefined ? { effort: spec.effort } : {}),
		}),
		...(m.duty ? { duty: m.duty } : {}), ...(m.successorOf ? { successorOf: m.successorOf } : {}),
		...(m.successorOfId ? { successorOfId: m.successorOfId } : {}),
		...(m.input.kind && !m.duty ? { kind: m.input.kind } : {}), ...(m.input.last ? { last: true as const } : {}),
		...(m.unbriefed ? { unbriefed: true as const } : {}),
		...(m.input.chatTask ? { chatTask: m.input.chatTask } : {}),
		...(m.input.readOnly ? { readOnly: true as const } : {}),
	};
}

// ── Assignments and pauses across a reload (session entries) ────────────────

/** One assignment fact: a member's task, one main-thread steer, or a successor's inheritance. */
export type AssignmentEntryData =
	| { version: 1; teamId: string; workerId: string; op: "task"; task: string }
	/**
	 * The member was given its first instruction (§app.teams/briefing): it is no longer waiting for its
	 * brief, and that message is its assignment — `brief` is the text, `from` who wrote it.
	 */
	| { version: 1; teamId: string; workerId: string; op: "brief"; brief?: string; from?: "main" | "coordinator" }
	| { version: 1; teamId: string; workerId: string; op: "steer"; steer: string }
	| { version: 1; teamId: string; workerId: string; op: "inherit"; from: string };

const pushSteer = (member: MemberRecord, steer: string) => {
	const steers = (member.steers ??= []);
	steers.push(steer);
	if (steers.length > MAX_OPERATOR_STEERS) {
		const drop = steers.length - MAX_OPERATOR_STEERS;
		steers.splice(0, drop);
		member.steersOmitted = (member.steersOmitted ?? 0) + drop;
	}
};
/** A successor carries its predecessor's steers on from where they stand. */
const inheritSteers = (to: MemberRecord, from: MemberRecord) => {
	to.task ??= from.task;
	if (to.taskFrom === undefined) to.taskFrom = from.taskFrom;
	to.steers = [...(from.steers ?? [])];
	if (from.steersOmitted) to.steersOmitted = from.steersOmitted;
};

/** Strict: anything malformed is ignored. Texts are bounded again, whatever wrote them. */
export function decodeAssignmentEntry(data: unknown): AssignmentEntryData | undefined {
	if (!isRecord(data) || data.version !== 1) return undefined;
	const { teamId, workerId, op } = data;
	if (typeof teamId !== "string" || !TEAM_ID.test(teamId) || typeof workerId !== "string" || !WORKER_ID.test(workerId)) return undefined;
	if (op === "brief") {
		const from = data.from === "coordinator" || data.from === "main" ? data.from : undefined;
		if (data.brief !== undefined && (typeof data.brief !== "string" || !data.brief.trim() || from === undefined)) return undefined;
		return { version: 1, teamId, workerId, op, ...(typeof data.brief === "string" ? { brief: keepText(data.brief, ASSIGNMENT_KEEP_CHARS) } : {}), ...(from ? { from } : {}) };
	}
	if (op === "task" && typeof data.task === "string" && data.task.trim()) return { version: 1, teamId, workerId, op, task: keepText(data.task, ASSIGNMENT_KEEP_CHARS) };
	if (op === "steer" && typeof data.steer === "string" && data.steer.trim()) return { version: 1, teamId, workerId, op, steer: keepText(data.steer, STEER_KEEP_CHARS) };
	if (op === "inherit" && typeof data.from === "string" && WORKER_ID.test(data.from)) return { version: 1, teamId, workerId, op, from: data.from };
	return undefined;
}

/** Replay assignment entries, in order, onto the matching members of `teams`. */
function foldAssignments(entries: readonly unknown[], teams: readonly TeamRecord[]): void {
	const member = (teamId: string, workerId: string) => teams.find((t) => t.id === teamId)?.members.find((m) => m.workerId === workerId);
	for (const entry of entries) {
		const e = entry as EntryLike | null;
		if (!e || e.type !== "custom" || e.customType !== ASSIGNMENT_ENTRY_TYPE) continue;
		const data = decodeAssignmentEntry(e.data);
		const m = data && member(data.teamId, data.workerId);
		if (!data || !m || m.duty) continue;
		if (data.op === "brief") {
			delete m.unbriefed;
			// The first instruction IS the assignment: the roster, a handover note and a successor carry it.
			if (data.brief) {
				m.task = data.brief;
				m.taskFrom = data.from ?? "main";
			}
		} else if (data.op === "task") m.task = data.task;
		else if (data.op === "steer") pushSteer(m, data.steer);
		else {
			const from = member(data.teamId, data.from);
			if (from) inheritSteers(m, from);
		}
	}
}

/**
 * Teams whose monitor's last pause/resume notice on this branch was "pause": the team-event
 * entries are the durable record of the pause, so a reload keeps a paused team's resume check.
 */
export function pausedTeamsFrom(entries: readonly unknown[]): Set<string> {
	const paused = new Set<string>();
	for (const entry of entries) {
		const e = entry as EntryLike | null;
		if (!e || e.type !== "custom" || e.customType !== TEAM_EVENT_ENTRY_TYPE || !isRecord(e.data)) continue;
		const { teamId, kind } = e.data;
		if (typeof teamId !== "string" || !TEAM_ID.test(teamId)) continue;
		if (kind === "pause") paused.add(teamId);
		else if (kind === "resume") paused.delete(teamId);
	}
	return paused;
}

/**
 * Bounded team registry. Session teams reference workers created in this extension
 * instance; history teams come only from the active branch and are never matched to
 * live workers. Reservations cover the async gap between validation and commit.
 */
export class TeamStore {
	private session: TeamRecord[] = [];
	private history: TeamRecord[] = [];
	private counter = 0;
	private actionSeq = 0;
	private pendingNames = new Set<string>();
	private pendingRoles = new Map<string, Set<string>>();
	private pendingTeams = 0;

	/**
	 * `teamsDir`: where coordinated teams keep handover notes, `<teamsDir>/<session key>/<team_id>/<role>/handover.md`
	 * (the chat's shared folder's `teams/`, read when a team is created or restored).
	 * `sessionKey` names the parent session (read when a team is created or restored): team IDs
	 * restart in every session, so without it two sessions' team_01 would share notes.
	 */
	constructor(private readonly teamsDir: string | (() => string) = "", private readonly sessionKey: () => string = () => "") {}

	private handoffDir(teamId: string): string { return handoffDir(typeof this.teamsDir === "function" ? this.teamsDir() : this.teamsDir, this.sessionKey(), teamId); }

	get teamCounter(): number { return this.counter; }

	/** Reserve IDs from every entry in the session, including abandoned branches. */
	reserveCounter(entries: readonly unknown[]): void {
		for (const entry of teamEntries(entries)) {
			const match = TEAM_ID.exec(entry.op === "create" ? entry.team.id : entry.teamId);
			if (match) this.counter = Math.max(this.counter, Number(match[1]));
		}
	}

	/** Replace history with teams recorded on the active branch. Session teams are untouched. */
	restoreHistory(branch: readonly unknown[]): void {
		const restored: TeamRecord[] = [];
		const byId = new Map<string, TeamRecord>();
		const liveIds = new Set(this.session.map((t) => t.id));
		for (const entry of teamEntries(branch)) {
			if (entry.op === "create") {
				if (byId.has(entry.team.id) || liveIds.has(entry.team.id)) continue;
				const { briefing, agreed, review, ...recorded } = entry.team;
				const team: TeamRecord = {
					...recorded, origin: "history", members: [], actions: [],
					...(briefing ? { coordination: { handoffDir: this.handoffDir(entry.team.id), briefing, ...(agreed ? { agreed } : {}), ...(review ? { review } : {}) } } : {}),
				};
				byId.set(team.id, team);
				restored.push(team);
				this.addMembers(team, entry.members);
			} else if (entry.op === "add") {
				const team = byId.get(entry.teamId);
				if (team) this.addMembers(team, entry.members);
			} else {
				const member = byId.get(entry.teamId)?.members.find((m) => m.workerId === entry.workerId);
				if (member && member.ejectedAt === undefined) member.ejectedAt = entry.at;
			}
		}
		this.history = restored.slice(-MAX_HISTORY_TEAMS);
		foldAssignments(branch, this.history);
	}

	/**
	 * A history team whose workers were reattached or resumed is live
	 * again: it moves to the session teams (create-time defaults are not
	 * persisted, so team_add then applies none). True if the team is live now.
	 */
	adoptHistoryTeam(teamId: string): boolean {
		const index = this.history.findIndex((t) => t.id === teamId);
		if (index === -1) return this.session.some((t) => t.id === teamId);
		const [team] = this.history.splice(index, 1);
		if (!team) return false;
		team.origin = "session";
		this.session.push(team);
		return true;
	}

	private addMembers(team: TeamRecord, members: readonly PersistedMember[]): void {
		for (const m of members) {
			if (seated(team) >= MAX_TEAM_MEMBERS) return;
			if (team.members.some((x) => x.workerId === m.workerId || labelKey(x.role) === labelKey(m.role))) continue;
			team.members.push({ ...m, ownedPaths: [...m.ownedPaths] });
			// Coordination is not persisted as such: a recorded coordinator member is what makes a team coordinated.
			if (m.duty === "coordinator" && !team.coordination) team.coordination = { handoffDir: this.handoffDir(team.id) };
		}
	}

	private all(): TeamRecord[] { return [...this.history, ...this.session]; }

	/** Exact team IDs win; a `team_NN` reference never falls back to a name. */
	find(ref: string): TeamRecord {
		const exact = this.all().find((t) => t.id === ref);
		if (exact) return exact;
		if (TEAM_ID.test(ref.trim())) throw new Error(`No such team: ${ref}.`);
		const named = this.all().filter((t) => labelKey(t.name) === labelKey(ref));
		const [only] = named;
		if (named.length !== 1 || !only) throw new Error(`${named.length ? "Ambiguous" : "No such"} team: ${ref}; use its team ID.`);
		return only;
	}

	private checkMembers(members: readonly TeamMemberInput[], taken: Set<string>, defaults: TeamDefaults | undefined, roleOnly: boolean, refusal?: "task-from-team"): { role: string; ownedPaths: string[]; orchestrator: boolean; duty?: MemberDuty; successorOf?: string; successorOfId?: string; task: string; unbriefed?: true; kind?: DelegateProfileId; readOnly?: true; input: TeamMemberInput }[] {
		if (!Array.isArray(members) || !members.length) throw new Error("Provide at least one team member.");
		const seen = new Set<string>();
		// Each member's note folder is named after its role's slug, which its confinement may write: two roles with one slug would share it.
		const slugKey = (role: string) => roleSlug(role).toLowerCase();
		const takenSlugs = new Set([...taken].map(slugKey));
		const seenSlugs = new Map<string, string>();
		return members.map((input) => {
			const role = checkLabel("role", input.role);
			if (WORKER_ID.test(role)) throw new Error(`Role ${role} looks like a worker ID; choose a descriptive role.`);
			const key = labelKey(role);
			if (seen.has(key)) throw new Error(`Duplicate role in request: ${role}. Each member needs a unique role.`);
			if (taken.has(key)) throw new Error(`Role ${role} already exists in this team (or is being added concurrently); roles are unique per team.`);
			const slug = slugKey(role);
			const clash = seenSlugs.get(slug);
			if (clash !== undefined) throw new Error(`Roles ${clash} and ${role} in this request share one handover-note folder (${roleSlug(role)}); each member needs a distinct role.`);
			if (takenSlugs.has(slug)) throw new Error(`A role like ${role} (note folder ${roleSlug(role)}) already exists in this team (or is being added concurrently); roles are unique per team.`);
			seen.add(key);
			seenSlugs.set(slug, role);
			// A member created with its role and no task (§app.teams/briefing): a legacy team without briefing still requires a task.
			if ((typeof input.prompt !== "string" || !input.prompt.trim()) && !roleOnly)
				throw new Error(
					refusal === "task-from-team"
						? `Task for ${role} must not be blank: this team was created without team briefing; give the member its own task.`
						: `Task for ${role} must not be blank.`,
				);
			const unbriefed = roleOnly && (typeof input.prompt !== "string" || !input.prompt.trim());
			const orchestrator = input.orchestrator === true;
			if ((input.duty === "coordinator" || input.duty === "monitor") && memberTooling(memberBackend(input, defaults)) === "none")
				throw new Error(`The team's ${input.duty} ${role} must use the pi or claude-code backend.`);
			return {
				role, ownedPaths: checkPaths(role, input.ownedPaths), orchestrator, task: keepText((input.assignment ?? (unbriefed ? "" : input.prompt)).trim(), ASSIGNMENT_KEEP_CHARS),
				...(unbriefed ? { unbriefed: true as const } : {}),
				...(input.duty ? { duty: input.duty } : {}), ...(input.successorOf ? { successorOf: input.successorOf } : {}),
				...(input.successorOfId ? { successorOfId: input.successorOfId } : {}),
				...(input.kind && !input.duty ? { kind: input.kind } : {}), ...(input.readOnly ? { readOnly: true as const } : {}), input,
			};
		});
	}

	/** Validate and reserve a new team. Call release() in finally, whether or not it committed. */
	prepareCreate(input: { name: string; objective: string; defaults?: TeamDefaults; members: TeamMemberInput[]; coordination: { defaults: TeamDefaultsFile }; briefing?: TeamBriefing; agreed?: readonly string[]; review?: string }): PreparedCreate {
		const name = checkLabel("name", input.name);
		if (TEAM_ID.test(name)) throw new Error(`Team name ${name} looks like a team ID; choose a descriptive name.`);
		const objective = checkObjective(input.objective);
		const key = labelKey(name);
		if (this.all().some((t) => labelKey(t.name) === key) || this.pendingNames.has(key))
			throw new Error(`A team named ${name} already exists in this session history or is being created; team names are unique.`);
		if (this.session.length + this.pendingTeams >= MAX_SESSION_TEAMS)
			throw new Error(`Team limit reached (${MAX_SESSION_TEAMS} per session). Use team_add on an existing team.`);
		const briefing = input.briefing ?? "all";
		const roleOnly = briefing !== "off";
		const checked = this.checkMembers(input.members, new Set(), input.defaults, roleOnly);
		if (checked.length > MAX_TEAM_MEMBERS)
			throw new Error(`A team seats ${MAX_TEAM_MEMBERS} members, and this one would have ${checked.length}, any coordinator and monitor included. Create it with fewer members.`);
		const coordinators = checked.filter((m) => m.duty === "coordinator");
		if (coordinators.length !== 1) throw new Error("A team needs exactly one coordinator.");
		const teamId = `team_${String(++this.counter).padStart(2, "0")}`;
		const team = { id: teamId, name, objective };
		const coordination: TeamCoordination = { handoffDir: this.handoffDir(teamId), briefing, ...(input.agreed?.length ? { agreed: [...input.agreed] } : {}), ...(input.review ? { review: input.review } : {}) };
		const header = coordinationHeader({ ...coordination, defaults: input.coordination.defaults }, coordinators[0]!.role, briefing, coordination.agreed !== undefined);
		const members = checked.map((m): PreparedMember => {
			const tooling = memberTooling(memberBackend(m.input, input.defaults));
			const others = checked.filter((o) => o !== m);
			const prompt = m.unbriefed
				? composeMemberStanding(team, m, others, "creation", tooling, header, m.duty ? undefined : noEditLine(m.input.kind))
				: composeMemberPrompt(team, m, others, m.input.prompt, "creation", tooling, header);
			return prepared(m, m.unbriefed ? "" : prompt, input.defaults, m.unbriefed ? prompt : undefined);
		});
		this.pendingNames.add(key);
		this.pendingTeams++;
		let released = false;
		return {
			teamId, name, objective, defaults: input.defaults, members, coordination,
			release: () => {
				if (released) return;
				released = true;
				this.pendingNames.delete(key);
				this.pendingTeams--;
			},
		};
	}

	/**
	 * Validate and reserve roles on an existing session team. History teams are read-only.
	 * Ejected members keep their roles reserved but hold no seat. `observe` (exact IDs
	 * among retained workers) only names the ejectable members in the cap error.
	 * `teamDefaults` (read now) supplies a coordinated team's current standing text.
	 */
	prepareAdd(ref: string, members: TeamMemberInput[], observe: ((workerId: string) => WorkerObservation | undefined) | undefined, teamDefaults: TeamDefaultsFile): PreparedAdd {
		const team = this.find(ref);
		if (team.origin === "history") throw new Error(historyRefusal(team));
		const pending = this.pendingRoles.get(team.id) ?? new Set<string>();
		const taken = new Set([...team.members.map((m) => labelKey(m.role)), ...pending]);
		// The mode is the team's own, recorded when it was created (§app.team-briefing/mode): a setting flipped
		// since never rewrites an existing team's instructions or lets a member wait for a brief its
		// coordinator was never told to write.
		const briefing = team.coordination?.briefing ?? "off";
		const checked = this.checkMembers(members, taken, team.defaults, briefing !== "off", "task-from-team");
		if (seated(team) + pending.size + checked.length > MAX_TEAM_MEMBERS) {
			const ejectable = team.members.filter((m) => m.ejectedAt === undefined && !BUSY_STATES.has(memberState(observe?.(m.workerId))));
			throw new Error(
				`Team ${team.id} would exceed ${MAX_TEAM_MEMBERS} members (counting every member not ejected, finished ones included, and pending additions). ` +
				(ejectable.length
					? `Ended members you can release with team_eject: ${ejectable.map((m) => `${m.workerId} (${m.role})`).join(", ")}.`
					: "No member has ended; stop one with agent_kill, then release its seat with team_eject."),
			);
		}
		const existing = team.members.filter((m) => m.ejectedAt === undefined).map((m): HeaderMember => ({ role: m.role, ownedPaths: m.ownedPaths, ...(m.duty ? { duty: m.duty } : {}), ...(m.task ? { task: m.task } : {}), ...(m.steers?.length ? { steers: [...m.steers] } : {}), ...(m.kind ? { kind: m.kind } : {}), ...(m.readOnly ? { readOnly: true as const } : {}) }));
		const coordinatorRole = checked.find((m) => m.duty === "coordinator" && m.successorOf)?.role ?? this.routingCoordinatorRecord(team)?.role;
		if (!team.coordination || !coordinatorRole) throw new Error(`Team ${team.id} has no coordinator; create a new team with team_create.`);
		const header = coordinationHeader({ ...team.coordination, defaults: teamDefaults }, coordinatorRole, briefing, team.coordination.agreed !== undefined);
		const composed = checked.map((m): PreparedMember => {
			const tooling = memberTooling(memberBackend(m.input, team.defaults));
			const others = [...existing, ...checked.filter((o) => o !== m)];
			const prompt = m.unbriefed
				? composeMemberStanding(team, m, others, "addition", tooling, header, m.duty ? undefined : noEditLine(m.input.kind))
				: composeMemberPrompt(team, m, others, m.input.prompt, "addition", tooling, header);
			return prepared(m, m.unbriefed ? "" : prompt, team.defaults, m.unbriefed ? prompt : undefined);
		});
		const keys = checked.map((m) => labelKey(m.role));
		for (const key of keys) pending.add(key);
		this.pendingRoles.set(team.id, pending);
		let released = false;
		return {
			teamId: team.id,
			name: team.name,
			members: composed,
			release: () => {
				if (released) return;
				released = true;
				for (const key of keys) pending.delete(key);
				if (!pending.size && this.pendingRoles.get(team.id) === pending) this.pendingRoles.delete(team.id);
			},
		};
	}

	/** Entry data for a successful create; persist it before commitCreate. */
	createEntry(prepared: PreparedCreate, createdAt: number, members: PersistedMember[]): TeamEntryData {
		const briefing = prepared.coordination.briefing;
		return {
			version: 1, op: "create",
			team: { id: prepared.teamId, name: prepared.name, objective: prepared.objective, createdAt, ...(briefing && briefing !== "off" ? { briefing } : {}), ...(prepared.coordination.agreed ? { agreed: [...prepared.coordination.agreed] } : {}), ...(prepared.coordination.review ? { review: prepared.coordination.review } : {}) },
			members,
		};
	}

	addEntry(prepared: PreparedAdd, members: PersistedMember[]): TeamEntryData {
		return { version: 1, op: "add", teamId: prepared.teamId, members };
	}

	/** Cannot throw for a prepared create; call only after the entry was persisted. */
	commitCreate(prepared: PreparedCreate, createdAt: number, members: PersistedMember[]): void {
		this.session.push({
			id: prepared.teamId, name: prepared.name, objective: prepared.objective, createdAt, origin: "session",
			defaults: prepared.defaults, coordination: { ...prepared.coordination },
			members: members.map((m, i) => ({ ...m, ownedPaths: [...m.ownedPaths], task: prepared.members[i]?.task })), actions: [],
		});
	}

	/** A successor inherits its predecessor's steers (N2: the main thread's follow-ups survive a succession). */
	commitAdd(prepared: PreparedAdd, members: PersistedMember[]): void {
		const team = this.session.find((t) => t.id === prepared.teamId);
		if (!team) return;
		members.forEach((m, i) => {
			const record: MemberRecord = { ...m, ownedPaths: [...m.ownedPaths], task: prepared.members[i]?.task };
			const from = m.successorOf ? team.members.find((x) => x.workerId === m.successorOf) : undefined;
			if (from) inheritSteers(record, from);
			team.members.push(record);
		});
	}

	/** Session entries for a committed batch: each non-duty member's task, and a successor's inheritance. */
	assignmentEntries(teamId: string, members: readonly PersistedMember[]): AssignmentEntryData[] {
		return members.flatMap((m): AssignmentEntryData[] => {
			const record = this.sessionMember(m.workerId)?.member;
			if (!record || record.duty) return [];
			return [
				...(record.task ? [{ version: 1 as const, teamId, workerId: m.workerId, op: "task" as const, task: record.task }] : []),
				...(m.successorOf ? [{ version: 1 as const, teamId, workerId: m.workerId, op: "inherit" as const, from: m.successorOf }] : []),
			];
		});
	}

	/** The assignment a member was given (in memory, or folded back from the session after a restore). */
	taskOf(workerId: string): string | undefined { return this.sessionMember(workerId)?.member.task; }

	/** Who gave it: the chat at creation, or the coordinator's brief (§app.teams/briefing). */
	taskFromOf(workerId: string): "main" | "coordinator" | undefined { return this.sessionMember(workerId)?.member.taskFrom; }

	/** A member created with its role alone that has had no instruction yet (§app.teams/briefing). */
	isUnbriefed(workerId: string): boolean { return this.sessionMember(workerId)?.member.unbriefed === true; }

	/**
	 * The member's first instruction was accepted: from now on it is briefed, and that message is its
	 * assignment (`text`, from `from`), so the roster, a handover note and a successor carry it instead of
	 * reporting the work unknown. Returns the session entry to persist, or undefined when it was not
	 * waiting (or is a duty member, which starts instructed).
	 */
	markBriefed(workerId: string, instruction?: { text: string; from: "main" | "coordinator" }): AssignmentEntryData | undefined {
		const found = this.sessionMember(workerId);
		if (!found || found.member.duty || found.member.unbriefed !== true) return undefined;
		delete found.member.unbriefed;
		const text = keepText(instruction?.text.trim() ?? "", ASSIGNMENT_KEEP_CHARS);
		if (!text) return { version: 1, teamId: found.team.id, workerId, op: "brief" };
		const from = instruction?.from ?? "main";
		found.member.task = text;
		found.member.taskFrom = from;
		return { version: 1, teamId: found.team.id, workerId, op: "brief", brief: text, from };
	}

	/** The main thread's later instructions to a member, oldest first, and how many older ones were dropped. */
	steersOf(workerId: string): { steers: string[]; omitted: number } {
		const member = this.sessionMember(workerId)?.member;
		return { steers: [...(member?.steers ?? [])], omitted: member?.steersOmitted ?? 0 };
	}

	/**
	 * Keep the main thread's instructions to a member (its steers are assignments too). Returns the
	 * session entry to persist, or undefined when nothing was kept (a duty member, a blank steer).
	 */
	recordOperatorSteer(workerId: string, message: string): AssignmentEntryData | undefined {
		const found = this.sessionMember(workerId);
		if (!found || found.member.duty) return undefined;
		const text = message.trim();
		if (!text) return undefined;
		const steer = keepText(text, STEER_KEEP_CHARS);
		pushSteer(found.member, steer);
		return { version: 1, teamId: found.team.id, workerId, op: "steer", steer };
	}

	/** Every non-duty member's assignment and the main thread's later instructions, for the coordinator. */
	assignments(teamId: string): MemberAssignment[] {
		const team = this.session.find((t) => t.id === teamId);
		return (team?.members ?? []).filter((m) => !m.duty).map((m) => {
			const from = m.successorOf ? team!.members.find((p) => p.workerId === m.successorOf) : undefined;
			return {
				workerId: m.workerId, role: m.role, ...(m.task ? { task: m.task } : {}), ...(m.taskFrom ? { taskFrom: m.taskFrom } : {}),
				...(m.unbriefed ? { unbriefed: true as const, ...(m.chatTask ? { chatTask: m.chatTask } : {}) } : {}), steers: [...(m.steers ?? [])], steersOmitted: m.steersOmitted ?? 0,
				...(m.kind ? { kind: m.kind } : {}), ...(m.readOnly ? { readOnly: true as const } : {}),
				...(from ? { inheritedFrom: `${from.role} (${from.workerId})` } : {}),
			};
		});
	}

	private sessionMember(workerId: string): { team: TeamRecord; member: MemberRecord } | undefined {
		for (const team of this.session) {
			const member = team.members.find((m) => m.workerId === workerId);
			if (member) return { team, member };
		}
		return undefined;
	}

	/** Team ID for a worker created by this session's team tools, if any. */
	teamOf(workerId: string): string | undefined { return this.sessionMember(workerId)?.team.id; }

	/** Session-team membership by exact worker ID (never by name); undefined for non-members and history. */
	memberInfo(workerId: string): MemberInfo | undefined {
		const found = this.sessionMember(workerId);
		if (!found) return undefined;
		return {
			team: { id: found.team.id, name: found.team.name, ...(found.team.coordination ? { coordination: { ...found.team.coordination } } : {}) },
			member: copyMember(found.member),
			siblings: found.team.members.filter((m) => m !== found.member && m.ejectedAt === undefined).map(copyMember),
		};
	}

	/**
	 * The routing coordinator of a session team: the newest member with the coordinator duty that
	 * `isLive` accepts (a successor takes over the moment it starts). Undefined when no
	 * coordinator is live.
	 */
	routingCoordinator(teamId: string, isLive: (workerId: string) => boolean): PersistedMember | undefined {
		const team = this.session.find((t) => t.id === teamId);
		if (!team?.coordination) return undefined;
		const found = this.routingCoordinatorRecord(team, isLive);
		return found && copyMember(found);
	}

	private routingCoordinatorRecord(team: TeamRecord, isLive: (workerId: string) => boolean = () => true): MemberRecord | undefined {
		const coordinators = team.members.filter((m) => m.duty === "coordinator" && isLive(m.workerId));
		return coordinators.sort((a, b) => b.addedAt - a.addedAt || idOrder(b.workerId) - idOrder(a.workerId))[0];
	}

	/**
	 * The main chat's team_succeed: the ended coordinator or monitor it may replace. Only a member
	 * with that duty, only the newest one with it, and only while no member of the team with that
	 * duty is live (`isLive`), so two coordinators are never live at once.
	 */
	checkReplacement(ref: string, memberRef: string, isLive: (workerId: string) => boolean): { team: { id: string; name: string }; target: PersistedMember } {
		const team = this.find(ref);
		if (team.origin === "history") throw new Error(historyRefusal(team));
		const trimmed = memberRef.trim();
		const found = team.members.find((m) => (WORKER_ID.test(trimmed) ? m.workerId === trimmed : labelKey(m.role) === labelKey(trimmed)));
		if (!found) throw new Error(`No member ${trimmed} in ${team.id}. Members: ${team.members.map((m) => `${m.workerId} (${m.role}${m.duty ? `, ${m.duty}` : ""})`).join(", ") || "none"}.`);
		if (found.ejectedAt !== undefined) throw new Error(`${found.role} (${found.workerId}) was ejected from ${team.id} at ${ejectedStamp(found.ejectedAt)}; name the team's current ${found.duty ?? "member"} instead.`);
		if (!found.duty) {
			const routing = this.routingCoordinatorRecord(team, isLive);
			throw new Error(`${found.role} is not ${team.id}'s coordinator or monitor: the main chat replaces only those, once none is live. ${
				routing ? `The coordinator ${routing.role} (${routing.workerId}) succeeds other members with its own team_succeed step; tell it with agent_steer if ${found.role} needs a successor.`
				: `No coordinator is live: replace the coordinator first, and it can then succeed ${found.role}.`}`);
		}
		const sameDuty = team.members.filter((m) => m.duty === found.duty && m.ejectedAt === undefined);
		const live = sameDuty.find((m) => isLive(m.workerId));
		if (live)
			throw new Error(`${live.role} (${live.workerId}) is ${team.id}'s live ${found.duty}. ${found.duty === "coordinator"
				? "A live coordinator hands over itself with its own team_succeed step (tell it with agent_steer if it should), so two coordinators are never live at once."
				: "The coordinator succeeds a live monitor with its team_succeed step."} The main chat can start a replacement only once no ${found.duty} is live.`);
		const newest = [...sameDuty].sort((a, b) => b.addedAt - a.addedAt || idOrder(b.workerId) - idOrder(a.workerId))[0];
		if (newest && newest !== found) throw new Error(`${found.role} (${found.workerId}) is not ${team.id}'s newest ${found.duty}; replace ${newest.role} (${newest.workerId}) instead.`);
		return { team: { id: team.id, name: team.name }, target: copyMember(found) };
	}

	/** Every role in a session team (for successor naming). */
	roles(teamId: string): string[] {
		return this.session.find((t) => t.id === teamId)?.members.map((m) => m.role) ?? [];
	}

	/**
	 * Resolve a sibling reference (role, case/whitespace-insensitive, or exact
	 * worker ID) within the sender's own team. Never the sender itself, never a
	 * worker outside the team.
	 */
	resolveSibling(senderId: string, ref: string): PersistedMember {
		const info = this.memberInfo(senderId);
		if (!info) throw new Error(`${senderId} is not a member of a session team.`);
		const trimmed = ref.trim();
		if (trimmed === senderId || labelKey(trimmed) === labelKey(info.member.role)) throw new Error("You cannot address yourself.");
		const ejected = this.sessionMember(senderId)!.team.members.find((m) =>
			m.ejectedAt !== undefined && (WORKER_ID.test(trimmed) ? m.workerId === trimmed : labelKey(m.role) === labelKey(trimmed)));
		if (ejected) throw new Error(`${ejected.role} (${ejected.workerId}) was ejected from ${info.team.id} at ${ejectedStamp(ejected.ejectedAt!)}; it no longer receives team messages.`);
		const byId = WORKER_ID.test(trimmed) ? info.siblings.find((m) => m.workerId === trimmed) : undefined;
		if (byId) return byId;
		if (WORKER_ID.test(trimmed)) throw new Error(`${trimmed} is not a member of ${info.team.id}; use team_roster or your header's roles.`);
		const byRole = info.siblings.find((m) => labelKey(m.role) === labelKey(trimmed));
		if (!byRole) throw new Error(`No member with role ${trimmed} in ${info.team.id}. Known roles: ${info.siblings.map((m) => m.role).join(", ") || "none"}.`);
		return byRole;
	}

	/** Record a control request against a session team member; undefined for non-members. */
	recordAction(workerId: string, kind: TeamActionKind, source: TeamActionSource, message?: string): TeamAction | undefined {
		const found = this.sessionMember(workerId);
		return found && this.pushAction(found, workerId, kind, source, message);
	}

	private pushAction(found: { team: TeamRecord; member: MemberRecord }, workerId: string, kind: TeamActionKind, source: TeamActionSource, message?: string): TeamAction {
		const action: TeamAction = {
			seq: ++this.actionSeq, at: Date.now(), workerId, role: found.member.role, kind, source, state: "requested",
			...(message === undefined ? {} : { preview: message.length > ACTION_PREVIEW_CHARS ? `${message.slice(0, ACTION_PREVIEW_CHARS)}…` : message }),
		};
		found.team.actions.push(action);
		if (found.team.actions.length > MAX_TEAM_ACTIONS) found.team.actions.splice(0, found.team.actions.length - MAX_TEAM_ACTIONS);
		return action;
	}

	settleAction(action: TeamAction | undefined, state: Exclude<TeamActionState, "requested">, reason?: string): void {
		if (!action || action.state !== "requested") return;
		action.state = state;
		if (reason) action.reason = reason.length > ERROR_CHARS ? `${reason.slice(0, ERROR_CHARS)}…` : reason;
	}

	/** Keep the last observed state for a member the manager is about to evict. */
	recordEviction(workerId: string, snapshot: MemberSnapshot): void {
		const found = this.sessionMember(workerId);
		if (!found) return;
		found.member.last = {
			status: snapshot.status,
			...(snapshot.taskOutcome === undefined ? {} : { taskOutcome: snapshot.taskOutcome }),
			...(snapshot.error ? { error: snapshot.error.slice(0, ERROR_CHARS) } : {}),
		};
	}

	/**
	 * Validate a seat release on a session or history team (history is this session's
	 * branch, restored after a reload). `member` is an exact worker ID or a role.
	 * Refuses unknown or already-ejected members, and members
	 * whose worker is still working, idle or stopping, and those `held` names a reason
	 * for (a member mid-handover). Nothing changes here: persist ejectEntry(), then
	 * commitEject().
	 */
	checkEject(
		ref: string, member: string, observe: (workerId: string) => WorkerObservation | undefined, held?: (workerId: string) => string | undefined,
	): { teamId: string; workerId: string; role: string } {
		// A history team is this session's own branch, restored after a reload: the eject entry lands
		// on that same branch and folds back like any other, so its seats can be released too.
		const team = this.find(ref);
		const trimmed = member.trim();
		const found = WORKER_ID.test(trimmed)
			? team.members.find((m) => m.workerId === trimmed)
			: team.members.find((m) => labelKey(m.role) === labelKey(trimmed));
		if (!found) throw new Error(`No member ${trimmed} in ${team.id}. Members: ${team.members.map((m) => `${m.workerId} (${m.role})`).join(", ") || "none"}.`);
		if (found.ejectedAt !== undefined) throw new Error(`${found.role} (${found.workerId}) was already ejected from ${team.id} at ${ejectedStamp(found.ejectedAt)}.`);
		const reason = held?.(found.workerId);
		if (reason) throw new Error(`${found.role} (${found.workerId}) is mid-handover in ${team.id}: ${reason}.`);
		const state = memberState(observe(found.workerId));
		if (BUSY_STATES.has(state))
			throw new Error(`${found.role} (${found.workerId}) is still ${state}; stop it with agent_kill first, then team_eject it.`);
		return { teamId: team.id, workerId: found.workerId, role: found.role };
	}

	ejectEntry(teamId: string, workerId: string, at: number): TeamEntryData {
		return { version: 1, op: "eject", teamId, workerId, at };
	}

	/** Mark the member ejected and record one action row; call only after the entry was persisted. */
	commitEject(teamId: string, workerId: string, at: number, source: TeamActionSource): TeamAction | undefined {
		const team = this.all().find((t) => t.id === teamId);
		const member = team?.members.find((m) => m.workerId === workerId);
		if (!team || !member || member.ejectedAt !== undefined) return undefined;
		member.ejectedAt = at;
		// Also on a history team: its action list is this reload's, in memory like any other.
		const action = this.pushAction({ team, member }, workerId, "eject", source);
		this.settleAction(action, "accepted-or-queued");
		return action;
	}

	/** When a member of any known team (session or history) was ejected, if it was. */
	ejectedAt(workerId: string): number | undefined {
		for (const team of this.all()) {
			const member = team.members.find((m) => m.workerId === workerId);
			if (member?.ejectedAt !== undefined) return member.ejectedAt;
		}
		return undefined;
	}

	/**
	 * Fresh, detached views. `observe` must look up exact IDs among retained workers
	 * only; it is never consulted for history teams.
	 */
	views(observe: (workerId: string) => WorkerObservation | undefined): TeamView[] {
		return this.all().map((team) => {
			const counts = emptyCounts();
			let ejected = 0;
			const members = team.members.map((m): TeamMemberView => {
				const base = {
					workerId: m.workerId, role: m.role, ownedPaths: [...m.ownedPaths], orchestrator: m.orchestrator === true,
					...(m.duty ? { duty: m.duty } : {}), backend: m.backend, groupId: m.groupId, addedAt: m.addedAt,
					...(m.unbriefed ? { unbriefed: true as const } : {}),
				};
				let view: TeamMemberView;
				const observed = team.origin === "session" ? observe(m.workerId) : undefined;
				if (observed) {
					view = {
						...base, model: observed.model ?? m.model, available: true, availability: "retained", state: memberState(observed),
						status: observed.status, processAlive: observed.processAlive,
						...(observed.taskOutcome === undefined ? {} : { taskOutcome: observed.taskOutcome }),
						...(observed.error ? { error: observed.error.slice(0, ERROR_CHARS) } : {}),
					};
				} else {
					view = {
						...base, ...(m.model === undefined ? {} : { model: m.model }), available: false,
						availability: team.origin === "session" ? "pruned" : "previous-session",
						reason: team.origin === "session" ? PRUNED_REASON : HISTORY_REASON, state: "unavailable",
						...(team.origin === "session" && m.last ? { ...m.last } : {}),
					};
				}
				if (m.ejectedAt === undefined) counts[view.state]++;
				else {
					view.ejectedAt = m.ejectedAt;
					ejected++;
				}
				return view;
			});
			return {
				id: team.id, name: team.name, objective: team.objective, createdAt: team.createdAt, origin: team.origin,
				...(team.members.some((m) => m.duty === "coordinator") ? { coordinated: true as const } : {}),
				members, actions: team.actions.map((a) => ({ ...a })), counts, ejected,
			};
		});
	}

	clear(): void {
		this.session = [];
		this.history = [];
		this.pendingNames.clear();
		this.pendingRoles.clear();
		this.pendingTeams = 0;
	}
}
