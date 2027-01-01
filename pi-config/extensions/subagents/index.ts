/** Background RPC workers. Tools retain their names across extension upgrades. */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { StringEnum } from "./string-enum.ts";
import {
	CURRENT_SESSION_VERSION,
	type ExtensionAPI,
	type ExtensionContext,
	type ToolDefinition,
	getAgentDir,
	parseFrontmatter,
	truncateHead,
} from "@earendil-works/pi-coding-agent";
import { Type, type Static, type TSchema } from "typebox";
import { type AgentGroup, AgentsModal } from "./modal.ts";
import { TeamModal } from "./team-modal.ts";
import { attachTeamWidget, type TeamWidgetHandle, type TeamWidgetUi } from "./team-widget.ts";
import { piModels, matchingModels, type CatalogModel } from "./models.ts";
import { agentDenial, backendOutcome, policyDenial, policyOutcome, readPolicy, spawnRefusal, type PolicyOutcome } from "./policy.ts";
import { BUILTIN_TOOLS as BUILTIN_TOOL_NAMES, claudeCodeProviderLoad, rpcScopedModel } from "./runner.ts";
import { ChatWorker } from "./chat-worker.ts";
import { workerHostOf } from "./fork/background.ts";
import { NO_WORKER_HOST } from "./worker-host.ts";
import { BACKEND_DIALOG_EVENT, BACKEND_DISCOVER_EVENT, BACKEND_REGISTER_EVENT, type BackendDialogEvent, type BackendModel, type BackendRegistration, type SteerMode, type SteerResult, type Worker, type WorkerFactory } from "./contracts.ts";
import {
	MAX_LABEL_CHARS,
	MAX_OWNED_PATHS,
	MAX_TEAM_MEMBERS,
	ASSIGNMENT_ENTRY_TYPE,
	TEAM_ENTRY_TYPE,
	TEAM_EVENT_ENTRY_TYPE,
	TeamStore,
	ejectedStamp,
	assignmentLabel,
	assignmentText,
	bindingSteersLabel,
	steerPreview,
	memberTooling,
	normalizeLabel,
	monitorSuccessorTask,
	pausedTeamsFrom,
	checkStandingRoles,
	synthesizedMember,
	workerSuccessorTask,
	agreedCoordinatorTask,
	agreedTeamLine,
	kindText,
	chatTasksText,
	noEditLine,
	type AssignmentEntryData,
	type PersistedMember,
	type TeamActionKind,
	type TeamActionSource,
	type TeamMemberInput,
	type TeamView,
	type WorkerObservation,
} from "./teams.ts";
import {
	MEMBER_ENV,
	appendInbox,
	encodeMemberContext,
	initMemberDir,
	requestId,
	scanMailboxRoot,
	writeResponse,
	type MailboxRequest,
	type MailboxResponse,
	type MemberDuty,
} from "./mailbox.ts";
import { InboxStore, MAIN_THREAD, SOVA, closedByOf, hasInboxCaps, isOpen, type InboxItem, type InboxKind, type InboxParty, type SeenTag } from "./inbox.ts";
import { teamBriefingMode } from "./briefing.ts";
import { DeliveryLanes, WakeScheduler, itemLine, steerUntilTaken, type LaneResult } from "./delivery.ts";
import { TEAM_NOTICE_TYPE, endReason, groupReturns, returnNoticeText } from "./inbox-lifecycle.ts";
import { describeTeamDefaults, effectiveTeamDefaults, TEAM_DEFAULT_EFFORTS, type TeamDefaultsNow, type WorkerTuple } from "./team-defaults.ts";
import { NO_HELPER_PROFILE_FLAG, resolveSubagents, restorePick, type ResolvedSubagents } from "./subagent-profiles.ts";
import { DELEGATE_PROFILES, DELEGATE_PROFILE_INFO, type DelegateProfileId, type WorkerChoice } from "../mode/delegate.ts";
import {
	NUDGE_MAX_ACTIVE,
	NUDGE_MAX_IDLE_FIRES,
	NUDGE_RESUME_RETRIES,
	NUDGE_RESUME_RETRY_MS,
	blockingWindows,
	claudeContextWindow,
	contextShare,
	contextPct,
	contextText,
	fmtDur,
	nudgeFireAt,
	handoffDir,
	noteDirOf,
	notePathOf,
	sessionDirKey,
	successorRole,
	usageLines,
	usageProviderOf,
	type UsageCacheLike,
	type UsageProvider,
	type UsageWindow,
} from "./coordination.ts";
import { JOBS_DIR_ENV, stillRunningLine } from "./job-store.ts";
import { publishWakes, wakeStoreOf, wakesCancelledBefore } from "./wake-store.ts";
import { WorkerRegistryRecorder, type WorkerLaunchSpec } from "./registry.ts";
import { manifestModes, manifestPlan, readWorkerManifests, resolvedModel, viewWorker, type FoldedWorkerManifest, type WorkerPlan, type WorkerTranscriptView } from "./worker-transcript.ts";
import { defaultWorkerTranscriptAdapters } from "./adapters/index.ts";
import { RestoredWorker, isRestored } from "./restored.ts";
import { placeholderDir, placeholderRoot, toRemotePath } from "../remote/argv.ts";
import { REMOTE_DISCOVER_EVENT, REMOTE_SESSION_EVENT, type RemoteSessionEvent } from "../remote/workers.ts";
import { SANDBOX_DISCOVER_EVENT, SANDBOX_STATE_EVENT, type SandboxStateEvent, type WorkerLaunch } from "../sandbox/state.ts";
import { CHAT_HOME_ENV, chatSharedFolder, SHARED_DIR_ENV, sharedTeamsDir } from "../sandbox/shared-folder.ts";
import { MODE_DISCOVER_EVENT, MODE_STATE_EVENT, type ModeStateEvent } from "../mode/state.ts";
import { MODE_WORKER_DISCOVER_EVENT, MODE_WORKER_EVENT, parseModeWorkerEvent, type ModeWorkerEvent } from "../mode/events.ts";
import { workerCardHeldText, workerCardIsReferenceOnly, workerCardReferenceHeldText } from "../mode/align.ts";
import { registerSlimToolsFlag, slimToolsOf, type SlimTools } from "../mode/slim-tools.ts";
import { mainChatMessage } from "./main-chat.ts";
import { isSpawnResult, slimForms } from "./slim.ts";

/** The modes a worker's chip lists: its built-in minor modes, then the project modes it carries (by id). */
const givenModesOf = (modes: ModeWorkerEvent): string[] => [...modes.minorModes, ...(modes.projectModes ?? []).map((p) => p.id)];
import { LANDED_FILE_ENV, readLandedLine } from "../mode/spec-guard.ts";
import { goAheadRef, workerAgreeEnv } from "../mode/spec-agree.ts";
import { canonicalClaudeId, claudeBareId, claudeOffer, unverifiedClaudeNote } from "../claude-code/catalog.ts";
import { CLAUDE_CODE_BACKEND, PROVIDER as CLAUDE_CLI_PROVIDER, claudeOnPi, continuationMessage, continuationOptions, continuationTools, seedContinuationSession } from "./claude-workers.ts";
import { readConnectedAccounts } from "./builtin-profiles.ts";
import { workerSpecBrief, writesCode } from "./spec-brief.ts";
import { draftsFor, handedLine, heldIn, notHandedLine, specRootOf, startHandout, steerHandout, type Handed, type StartedAs } from "./agreed-handout.ts";
import { reviewCoordinatorTask, reviewerLine, reviewTeamLine } from "./review-brief.ts";
import { checkReviewMembers, REVIEW_KIND, reviewDuty, reviewRoot, withoutEditing } from "./review-start.ts";
import type { WorkerReview } from "./worker-host.ts";
import { AGREED_STATE_ENV, agreedStateFile, readAgreedState, SPEC_HOOK_STATE, workerKeyOf, writeAgreedState } from "../mode/agreed-watch.ts";
import { usageOut } from "../provider-limits/usage-out.ts";
import { PROJECT_TOOLS_FILE_ENV, PROJECT_TOOLS_WORKER_SLOT, writeWorkerToolsFile } from "../mode/project-tools.ts";
import { activeTrees, restoreActive as restoreWorktrees, treeOf, workerCwdRefusal as worktreeCwdRefusal, type WorktreesActive } from "../worktrees/state.ts";

/** Sova's Claude catalog as agent_models lists it; no CLI process runs for it. */
const claudeChoices = (): BackendModel[] => claudeOffer().map((m) => ({ id: m.id, name: m.name, description: `Claude ${m.name}`, ...(m.efforts.length ? { efforts: [...m.efforts] } : {}) }));
/** Why agent_models lists no Claude model. */
const NO_CLAUDE_LOGIN = "no Claude login is connected on this computer, so its models aren't listed; the user connects one in Settings → Accounts.";

/** Workers a chat may have live at once (idle ones, a team's coordinator and monitor included). No per-request limit. */
export const MAX_LIVE = 24;
const MAX_FINISHED = 50;
/** How often the parent looks for member mailbox requests while teams exist. */
const MAILBOX_POLL_MS = 250;
const QUESTION_CHARS = 4000;
// Public snapshot protocol consumed by sessions/workers.ts; no UI dependency.
const WORKERS_SNAPSHOT_EVENT = "subagents:workers-snapshot";
const WORKERS_REQUEST_EVENT = "subagents:workers-request";
/** The chat's MCP list, from Sova's adapter (server/harness/pi/mcp.ts): spelled again, this extension imports nothing of Sova. */
const MCP_WORKERS_EVENT = "sova:mcp-list";
const WORKER_PREVIEW_CHARS = 320;
/* Busy-worker activity tail (see recentActivity): a tool-heavy run must not read
 * as "no output" while the only missing thing is final prose. */
const WORKER_ACTIVITY_ITEMS = 6;
const WORKER_ACTIVITY_ITEM_CHARS = 160;
const WORKER_ACTIVITY_TOTAL_CHARS = 1400;
/** How long a failed agent_spawn waits for rollback termination before returning. */
const ROLLBACK_WAIT_MS = 10_000;
const BUILTIN_TOOLS = new Set(BUILTIN_TOOL_NAMES);
const Effort = StringEnum(["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const);
const Count = Type.Integer({ minimum: 1, default: 1 });
const Nonempty = Type.String({ minLength: 1 });
const AgentSpec = Type.Object(
	{
		prompt: Type.String({ minLength: 1, description: "Self-contained task; parent conversation is not copied." }),
		name: Type.Optional(Nonempty),
		review: Type.Optional(Type.String({ minLength: 1, description: "Start it as the reviewer of this finished draft (its name). It takes its work from Sova and gets no tool that edits; its cwd must be in the folder that holds the draft. Needs Spec on." })),
		backend: Type.Optional(Type.String({ minLength: 1, description: "Worker backend; default pi. claude-code runs a Claude model (Sova's Claude catalog) on Sova's tools, as a pi worker on the Claude Code provider." })),
		backendOptions: Type.Optional(Type.Record(Type.String(), Type.Unknown(), { description: "Backend-specific options. claude-code: permissionMode bypassPermissions/dontAsk (no change) or plan (read-only tools); nothing else." })),
		count: Type.Optional(Count),
		model: Type.Optional(
			Type.String({ description: "Backend model ID. Pi: exact provider/model, defaults to parent. Other backends use their own defaults." }),
		),
		effort: Type.Optional(Effort),
		tools: Type.Optional(
			Type.Array(Nonempty, {
				description:
					"Backend-native tool allowlist. [] disables all tools. Pi uses lowercase built-ins and inherits active parent built-ins when omitted. claude-code takes the same names or Claude's (Read, Bash, Edit, Write, Grep, Glob, LS) and defaults to all seven.",
			}),
		),
		systemPrompt: Type.Optional(Type.String()),
		agentType: Type.Optional(Type.String({ description: "Definition in ~/.pi/agent/agents/<name>.md. Must exist." })),
		cwd: Type.Optional(Type.String({ description: "Working directory, resolved relative to the parent cwd." })),
		wake: Type.Optional(
			Type.Boolean({
				description:
					"When the worker settles and you are idle, start a turn so you can act on the result. Default true; false only queues the result for your next turn.",
			}),
		),
		extensions: Type.Optional(
			Type.Array(Nonempty, {
				description:
					"Extension sources the child loads (path, or an installed npm:name or git:host/repo; nothing is installed at spawn). Children load no extensions otherwise; this extension itself is refused.",
			}),
		),
		fork: Type.Optional(
			Type.Boolean({
				description:
					"Start the child from a copy of this conversation's full history instead of a fresh context. Requires a persisted parent session.",
			}),
		),
		mcpServers: Type.Optional(
			Type.Array(Nonempty, {
				description: "MCP servers this worker gets, by name: only ones this chat has, with its tools as trimmed here. None named: it has none. Not part of tools.",
			}),
		),
		useWorktreeConfig: Type.Optional(
			Type.Boolean({
				description:
					"Pi only: run the worker on its worktree's own agent dir (<worktree>/.agent: its settings and auth). Modes come only from Sova: under Sova it gets them as any worker does; outside Sova it has none. Valid only when cwd is inside an active worktree this session tracks that has a .agent.",
			}),
		),
	},
	// Not closed: an unknown setting reaches readSpawnArgs, whose refusal names it (pi's own "schema is false" does not).
);
/** One role per member; count, fork and agentType stay agent_spawn-only. */
const TeamMemberSpec = Type.Object(
	{
		role: Type.String({ minLength: 1, maxLength: MAX_LABEL_CHARS, description: "Unique role within the team; also the worker name." }),
		prompt: Type.Optional(Type.String({
			minLength: 1,
			description: "The member's task (optional). Leave it out and the member starts with its role alone and waits for its coordinator, which writes its brief and starts it; only the coordinator sees teammates' tasks, so its brief says who this member works with and on what. A fixed team header (team, objective, each role and its owned paths) is prepended when a task is given.",
		})),
		ownedPaths: Type.Optional(
			Type.Array(Nonempty, { maxItems: MAX_OWNED_PATHS, description: "Optional: paths only this member edits. Shown to the team and in team_list; teammates are told to avoid them unless their task says otherwise, so leave out shared files. Advisory; not a lock." }),
		),
		backend: Type.Optional(Type.String({ minLength: 1, description: "Worker backend; default defaults.backend, else pi. With a kind and no model, it must match the kind's route." })),
		model: AgentSpec.properties.model,
		effort: AgentSpec.properties.effort,
		tools: AgentSpec.properties.tools,
		mcpServers: AgentSpec.properties.mcpServers,
		systemPrompt: AgentSpec.properties.systemPrompt,
		cwd: AgentSpec.properties.cwd,
		wake: AgentSpec.properties.wake,
		backendOptions: AgentSpec.properties.backendOptions,
		extensions: AgentSpec.properties.extensions,
		kind: Type.Optional(
			Type.String({
				description: `The member's work kind: ${DELEGATE_PROFILES.map((id) => `${id} (${DELEGATE_PROFILE_INFO[id].label}: ${DELEGATE_PROFILE_INFO[id].description})`).join("; ")}. Sova runs it on that kind's model and effort from this chat's subagent profile (its fallback when that can't run). Name one for every member; a model given for it wins.`,
			}),
		),
		last: Type.Optional(Type.Boolean({ description: "Only in a review team (review), on exactly one member: the last reviewer." })),
	},
	// Not closed: checkTeamKeys refuses an unknown setting in Sova's own words.
);
const TeamDefaultsSpec = Type.Object(
	{
		backend: Type.Optional(Nonempty),
		model: Type.Optional(Type.String()),
		effort: Type.Optional(Effort),
		backendOptions: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
	},
	{
		description: "Applied only to members whose backend equals defaults.backend (default pi); member fields win and backendOptions merge shallowly. team_add reuses them.",
	},
);
// A union with a string, so a host that checks the declared schema (the Claude Code CLI over MCP) lets a
// JSON-string list through to readList, which is the only judge of it.
const TeamMembers = Type.Union([Type.Array(TeamMemberSpec, { minItems: 1 }), Type.String()], {
	description: "A list of member objects, one per role (no per-request limit; a team seats 24, and a chat runs at most 24 workers). A JSON string of that list is read as the list.",
});
/** The members as readTeamArgs returns them: checkTeamKeys has read each kind to its id. */
type MemberList = (Omit<Static<typeof TeamMemberSpec>, "kind"> & { kind?: DelegateProfileId })[];
const TEAM_MEMBER_KEYS = new Set(Object.keys(TeamMemberSpec.properties));
const TEAM_DEFAULT_KEYS = new Set(Object.keys(TeamDefaultsSpec.properties));
const AGENT_KEYS = new Set(Object.keys(AgentSpec.properties));
const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const KIND_LIST = "planning, investigation, routine or complex";
/** A work kind as given: its id, short name or label, any case; undefined when it is none of them. */
export function readKind(value: unknown): DelegateProfileId | undefined {
	if (typeof value !== "string") return undefined;
	const key = value.trim().toLowerCase();
	return DELEGATE_PROFILES.find((id) => id === key || DELEGATE_PROFILE_INFO[id].short === key || DELEGATE_PROFILE_INFO[id].label.toLowerCase() === key);
}
/**
 * `members`/`agents` as the model sent them: a list, or a JSON string whose parse is a list of
 * plain objects (read as that list, nothing else changed). Anything else is refused in Sova's words.
 */
export function readList(value: unknown, key: "members" | "agents"): unknown {
	const what = key === "members" ? "member" : "agent";
	const shape = key === "members" ? `[{"role": "...", "prompt": "..."}, ...]` : `[{"prompt": "..."}, ...]`;
	if (typeof value === "string") {
		let parsed: unknown;
		try { parsed = JSON.parse(value); } catch { parsed = undefined; }
		if (Array.isArray(parsed) && parsed.length && parsed.every(isPlainObject)) return parsed;
		throw new Error(`${key} must be a list of ${what} objects, ${shape}; the string given is not one.`);
	}
	if (value !== undefined && !Array.isArray(value)) throw new Error(`${key} must be a list of ${what} objects, ${shape}, even for one ${what}.`);
	return value;
}
const MEMBER_KEY_LIST = [...TEAM_MEMBER_KEYS].join(", ");
/** Why a member can't take a setting, and how to get what it asks for. */
const memberKeyRefusal = (where: string, key: string): string =>
	key === "count" ? `${where}: count is not a member setting; a member is one role. Add one member per role instead (builder-1, builder-2, …).`
	: key === "fork" || key === "agentType" ? `${where}: ${key} is for agent_spawn only; a member starts fresh with its team header. Start that worker with agent_spawn, or leave ${key} out.`
	: `${where}: unknown setting "${key}". A member takes ${MEMBER_KEY_LIST}.`;
/**
 * The team tools' argument check, before pi's schema check (prepareArguments) and again in execute:
 * plain refusals that name the setting and how to keep it. Returns the members list as read.
 */
export function checkTeamKeys(members: unknown, defaults?: unknown, roleOnly = false): unknown[] {
	const list = readList(members, "members");
	if (!Array.isArray(list)) throw new Error(`members is missing: give a list of member objects, ${`[{"role": "...", "prompt": "..."}]`}, one per role.`);
	if (!list.length) throw new Error("Provide at least one team member.");
	list.forEach((member, i) => {
		if (!isPlainObject(member)) throw new Error(`members[${i}] must be a member object with role and prompt.`);
		const role = typeof member.role === "string" && member.role.trim() ? member.role.trim() : undefined;
		const where = role ? `members[${i}] (${role})` : `members[${i}]`;
		const extra = Object.keys(member).find((key) => !TEAM_MEMBER_KEYS.has(key));
		if (extra) throw new Error(memberKeyRefusal(where, extra));
		if (member.role === undefined) throw new Error(`${where} has no role: every member needs a unique role, which Sova never makes up.`);
		// Team briefing is standard (§app.teams/briefing): a member may be created with its role alone,
		// and a blank prompt is no task, never a guessed one. roleOnly false is the old refusal, kept for callers that ask.
		if (member.prompt === undefined && !roleOnly) throw new Error(`${where} has no prompt: give every member its own task.`);
		if (member.extensions !== undefined && (!Array.isArray(member.extensions) || member.extensions.some((s) => typeof s !== "string" || !s.trim())))
			throw new Error(`${where}: extensions must be a list of extension sources, e.g. ["./my-extension.ts"].`);
		if (member.kind !== undefined && !readKind(member.kind))
			throw new Error(`${where}: kind must be one of ${KIND_LIST} (got ${JSON.stringify(member.kind)}).`);
		if (member.last !== undefined && typeof member.last !== "boolean") throw new Error(`${where}: last must be true or left out.`);
	});
	const read = list.map((member) => {
		const m = member as Record<string, unknown>;
		const kind = m.kind === undefined ? undefined : readKind(m.kind);
		return kind === undefined || kind === m.kind ? member : { ...m, kind };
	});
	const out = read.some((m, i) => m !== list[i]) ? read : list;
	if (defaults === undefined) return out;
	if (!isPlainObject(defaults)) throw new Error(`defaults must be an object, e.g. {"model": "...", "effort": "high"}.`);
	const extra = Object.keys(defaults).find((key) => !TEAM_DEFAULT_KEYS.has(key));
	if (extra) throw new Error(`Unsupported team default ${extra}; defaults accept ${[...TEAM_DEFAULT_KEYS].join(", ")}.${TEAM_MEMBER_KEYS.has(extra) ? ` Put ${extra} on each member that needs it.` : ""}`);
	return out;
}
/**
 * Under a profile that routes members (any helper profile), every member needs a kind, or a model:
 * its own, or the team's defaults.model for a member on that backend. Refused before anything
 * starts, naming each member that has neither.
 */
export function refuseUnrouted(members: readonly Record<string, unknown>[], defaults: { backend?: string; model?: string } | undefined): void {
	const teamBackend = defaults?.backend ?? "pi";
	const missing = members.flatMap((m, i) => {
		if (m.kind !== undefined || m.model !== undefined) return [];
		if (defaults?.model !== undefined && ((m.backend as string | undefined) ?? teamBackend) === teamBackend) return [];
		return [`members[${i}] (${String(m.role)}) needs a kind: ${KIND_LIST} (or a model you were given).`];
	});
	if (missing.length) throw new Error(missing.join(" "));
}
/** How much of the chat's tasks one inbox item carries to a coordinator (an item's body is cut at 8,000). */
const CHAT_TASK_ITEM_CHARS = 7500;
const TEAM_CREATE_KEYS = ["name", "objective", "review", "defaults", "members"] as const;
const TEAM_OPTIONAL_KEYS: ReadonlySet<string> = new Set(["review", "defaults", "members"]);
const TEAM_ADD_KEYS = ["team", "members"] as const;
/** team_create's and team_add's arguments as read: members from a JSON string, then checkTeamKeys. */
export function readTeamArgs(args: unknown, top: readonly string[], roleOnly = false): unknown {
	if (!isPlainObject(args)) return args;
	const extra = Object.keys(args).find((key) => !top.includes(key));
	if (extra) throw new Error(TEAM_MEMBER_KEYS.has(extra) ? `${extra} is a member setting: put it inside each member that needs it.` : `Unknown argument "${extra}"; this tool takes ${top.join(", ")}.`);
	const missing = top.filter((key) => !TEAM_OPTIONAL_KEYS.has(key) && args[key] === undefined);
	if (missing.length) throw new Error(`Missing ${missing.join(" and ")}: give ${missing.length > 1 ? "them" : "it"} explicitly; Sova never makes ${missing.length > 1 ? "them" : "it"} up.`);
	const members = checkTeamKeys(args.members, args.defaults, roleOnly);
	return members === args.members ? args : { ...args, members };
}
/** agent_spawn's settings that may sit beside agents and apply to every agent that leaves them out. */
const SHARED_SPAWN_KEYS = ["backend", "model", "effort", "cwd", "wake", "tools", "mcpServers", "systemPrompt", "backendOptions", "extensions", "useWorktreeConfig"] as const;
/** Settings that stay per agent: refused beside agents. */
const PER_AGENT_KEYS = ["name", "count", "fork", "agentType", "review"] as const;
const SPAWN_TOP_KEYS = new Set([...AGENT_KEYS, "agents", "groupLabel"]);
/** Order-insensitive deep equality for JSON-like values. */
const sameValue = (a: unknown, b: unknown): boolean => {
	const norm = (v: unknown): unknown => Array.isArray(v) ? v.map(norm) : isPlainObject(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])])) : v;
	return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
};
/**
 * agent_spawn's arguments as read, intent-preserving only: `agents` from a JSON string; a shared
 * setting beside agents filled into every agent that leaves it out (refused where an agent differs);
 * a prompt beside agents used only when no agent has its own. Everything else is refused, never guessed.
 */
export function readSpawnArgs(args: unknown): unknown {
	if (!isPlainObject(args)) return args;
	const extra = Object.keys(args).find((key) => !SPAWN_TOP_KEYS.has(key));
	if (extra) throw new Error(`Unknown setting "${extra}". agent_spawn takes ${[...AGENT_KEYS].join(", ")}, or agents (a list of those) and groupLabel.`);
	if (args.agents === undefined) return args;
	const agents = readList(args.agents, "agents") as unknown[];
	if (!agents.length) throw new Error("agents must list at least one agent.");
	const out: Record<string, unknown>[] = agents.map((agent, i) => {
		if (!isPlainObject(agent)) throw new Error(`agents[${i}] must be an agent object with its prompt.`);
		const bad = Object.keys(agent).find((key) => !AGENT_KEYS.has(key));
		if (bad) throw new Error(`agents[${i}]: unknown setting "${bad}". An agent takes ${[...AGENT_KEYS].join(", ")}.`);
		return { ...agent };
	});
	const perAgent = PER_AGENT_KEYS.filter((key) => args[key] !== undefined);
	if (perAgent.length) throw new Error(`${perAgent.join(", ")} cannot sit beside agents: put ${perAgent.length > 1 ? "them" : "it"} inside each agent that needs ${perAgent.length > 1 ? "them" : "it"}.`);
	const rest: Record<string, unknown> = { ...args };
	for (const key of SHARED_SPAWN_KEYS) {
		const shared = args[key];
		delete rest[key];
		if (shared === undefined) continue;
		const differ = out.flatMap((agent, i) => agent[key] !== undefined && !sameValue(agent[key], shared) ? [`agents[${i}]`] : []);
		if (differ.length) throw new Error(`${key} is set beside agents and differently in ${differ.join(", ")}: set it in one place, or give ${differ.length > 1 ? "those agents" : "that agent"} the same value.`);
		for (const agent of out) if (agent[key] === undefined) agent[key] = shared;
	}
	delete rest.prompt;
	if (args.prompt !== undefined) {
		const own = out.flatMap((agent, i) => agent.prompt !== undefined ? [`agents[${i}]`] : []);
		if (own.length) throw new Error(`A prompt beside agents is used only when no agent has its own, and ${own.join(", ")} ${own.length > 1 ? "have" : "has"} one: put each task inside its agent.`);
		for (const agent of out) agent.prompt = args.prompt;
	}
	const missing = out.flatMap((agent, i) => agent.prompt === undefined ? [`agents[${i}]`] : []);
	if (missing.length) throw new Error(`${missing.join(", ")} ${missing.length > 1 ? "have" : "has"} no prompt: give every agent its task (or one prompt beside agents for all of them).`);
	return { ...rest, agents: out };
}
/** Public token totals: counts only, never text. Cost is omitted when the backend reports none. */
interface WorkerUsage { input: number; output: number; cacheRead: number; cacheWrite: number; cost?: number }
type UsageSum = { input: number; output: number; cacheRead: number; cacheWrite: number; cost: number };
/** Both runners keep an AgentUsage with these exact fields; a garbage value counts as 0. */
const amount = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);
function addUsage(total: UsageSum, a: Worker): UsageSum {
	total.input += amount(a.usage?.input);
	total.output += amount(a.usage?.output);
	total.cacheRead += amount(a.usage?.cacheRead);
	total.cacheWrite += amount(a.usage?.cacheWrite);
	total.cost += amount(a.usage?.cost);
	return total;
}
const spent = (u: UsageSum): boolean => u.input + u.output + u.cacheRead + u.cacheWrite + u.cost > 0;
function publicUsage(u: UsageSum): WorkerUsage {
	return {
		input: Math.round(u.input), output: Math.round(u.output),
		cacheRead: Math.round(u.cacheRead), cacheWrite: Math.round(u.cacheWrite),
		...(u.cost > 0 ? { cost: u.cost } : {}),
	};
}
const emptySum = (): UsageSum => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 });

/** This extension's own directory; a child must never load it, or it could spawn recursively. */
const SELF_DIR = realpathOr(path.dirname(fileURLToPath(import.meta.url)));
/**
 * The one file under SELF_DIR a child may load: member-safe mailbox tools only
 * (see member.ts). It is passed by the team spawn path, never through the
 * user-facing `extensions` option, which keeps refusing everything in SELF_DIR.
 */
export const MEMBER_EXTENSION = path.join(SELF_DIR, "member.ts");
/**
 * The other file under SELF_DIR a child loads, first, in every pi worker (plain, member, remote;
 * inline or hosted): one `subagents-worker-session` entry in the worker's own session so Sova can
 * tell it from a user session (see worker-mark.ts). Never user-facing, like MEMBER_EXTENSION.
 */
export const MARKER_EXTENSION = path.join(SELF_DIR, "worker-mark.ts");
/**
 * The spec census hook for pi workers (mode/spec-worker.ts, a sibling extension): a code-writing pi worker
 * of a spec-on session loads it with `-e`, under the same condition as the worker spec brief, since workers
 * run with --no-extensions and so have no mode slot of their own. Under Sova the path names the slot, which
 * Sova's own module fills.
 */
export const SPEC_WORKER_EXTENSION = realpathOr(path.join(SELF_DIR, "..", "mode", "spec-worker.ts"));
/**
 * The project mode tools for pi workers: a worker handed project modes with tools (`workers: yes`) lists this
 * with `-e`, and reads the parent's copies from the file PROJECT_TOOLS_FILE_ENV names.
 *
 * A slot, not a file: the mode folder beside this one joined with PROJECT_TOOLS_WORKER_SLOT
 * (mode/project-tools.ts), a name no file carries and none is meant to. Sova's loader
 * (server/harness/pi/own-code.ts modeFileOf / workerModePaths) recognises it by that name in an
 * `extensions/mode` folder and puts its own module in this place of the worker's list, so a worker never
 * loads this path as written; earlier workers' recorded lists carry the same name and resolve alike. Only
 * Sova announces modes, so only a Sova chat's worker lists it.
 *
 * Only a worker that can run commands (bash) gets it: a project tool is a program, so a read-only worker
 * never gains one. None for a remote worker (project modes are local only).
 */
export const PROJECT_TOOLS_WORKER_EXTENSION = path.join(SELF_DIR, "..", "mode", PROJECT_TOOLS_WORKER_SLOT);
/**
 * The per-provider request limits (provider-limits/, a sibling extension), loaded right after the
 * marker into every pi worker: a worker's model requests claim its provider's slots on this device
 * like any session's, as background work (the marker's role event says so).
 */
export const PROVIDER_LIMITS_EXTENSION = realpathOr(path.join(SELF_DIR, "..", "provider-limits", "index.ts"));
/**
 * The LLM-call counter (llm-inflight/, a sibling extension). No worker loads it any more (a worker
 * chat counts its calls in its own process); an earlier worker's recorded extensions still name it.
 */
export const LLM_INFLIGHT_EXTENSION = realpathOr(path.join(SELF_DIR, "..", "llm-inflight", "index.ts"));
/**
 * The thinking levels of models pi has no catalog for (model-levels/, a sibling extension), loaded
 * after the counter into every pi worker: a worker on such a model offers and sends its real levels.
 */
export const MODEL_LEVELS_EXTENSION = realpathOr(path.join(SELF_DIR, "..", "model-levels", "index.ts"));
/** The spawn summary names the extensions a worker was given; the marker, the limits, the counter, the levels and the spec hook are plumbing, not among them. */
const listedExtensions = (worker: Worker): string[] =>
	worker.extensions.filter(
		(source) =>
			source !== MARKER_EXTENSION &&
			source !== PROVIDER_LIMITS_EXTENSION &&
			source !== LLM_INFLIGHT_EXTENSION &&
			source !== MODEL_LEVELS_EXTENSION &&
			source !== SPEC_WORKER_EXTENSION &&
			source !== PROJECT_TOOLS_WORKER_EXTENSION,
	);
/** The trusted spec tools (pi-config/extensions/spec/core/) a spec-on worker's brief and hooks name. */
export const SPEC_CORE_DIR = realpathOr(path.join(SELF_DIR, "..", "spec", "core"));
export { SPEC_HOOK_STATE };
/**
 * The remote extension (a sibling directory, never under SELF_DIR). A pi worker of a remote
 * session (a Claude Code worker included) loads it with `-e` and `--target <name>`, so its
 * bash/read/write/edit/ls/find/grep run on the target exactly as the parent's do.
 */
const REMOTE_DIR = realpathOr(path.join(SELF_DIR, "..", "remote"));
export const REMOTE_EXTENSION = path.join(REMOTE_DIR, "index.ts");
/**
 * The claude-code extension (runner.ts claudeCodeProviderLoad): a pi worker on a
 * `claude-code-cli/<id>` model loads it with `-e` and `--claude-code-provider`.
 */
export { CLAUDE_CODE_EXTENSION } from "./runner.ts";

/** Whether an `-e` source is the extension directory `dir` (the directory or its index.ts). */
function sameExtension(source: string, dir: string): boolean {
	const real = realpathOr(source);
	return real === dir || real === path.join(dir, "index.ts");
}
function realpathOr(p: string): string {
	try {
		return fs.realpathSync(p);
	} catch {
		return path.resolve(p);
	}
}

/** Whether an extension source names the retired pi-web-access add-on (npm:pi-web-access[@version], or its folder). */
export function isRetiredWebSource(source: string): boolean {
	const s = source.trim();
	return /^npm:pi-web-access(?:@.*)?$/.test(s) || (!/^(?:npm|git):/.test(s) && /(?:^|[\\/])pi-web-access[\\/]?$/.test(s));
}
/** Said when a spawn, team or saved setup named it: it is left out, never loaded and never a failure. */
export const RETIRED_WEB_NOTE =
	"npm:pi-web-access is retired and was left out: Sova serves its own search_web and read_link to every worker of a chat that has them (its Web capability on).";
/** A spec without the retired add-on among its extensions (undefined when nothing else is left). */
export function withoutRetiredWeb<T extends { extensions?: string[] }>(spec: T): T {
	if (!spec.extensions?.some(isRetiredWebSource)) return spec;
	const kept = spec.extensions.filter((source) => !isRetiredWebSource(source));
	const { extensions: _gone, ...rest } = spec;
	return (kept.length ? { ...rest, extensions: kept } : rest) as T;
}
/** RETIRED_WEB_NOTE when any of these specs named the add-on, else nothing. */
export const retiredWebLines = (specs: readonly { extensions?: readonly string[] }[] | undefined): string[] =>
	specs?.some((spec) => spec.extensions?.some(isRetiredWebSource)) ? [RETIRED_WEB_NOTE] : [];

/**
 * Map an `npm:` or `git:` source to Pi's already-installed user-scope copy, if
 * there is one. Passing the remote form to `-e` makes Pi install it again into a
 * temporary scope on every child start (measured: ~6s and a network round-trip);
 * the installed directory loads the same package manifest instantly.
 */
export function installedPackageDir(source: string, agentDir: string): string | undefined {
	let candidate: string | undefined;
	if (source.startsWith("npm:")) {
		// npm:name, npm:name@1.2.3, npm:@scope/name, npm:@scope/name@1.2.3
		const spec = source.slice(4).trim();
		const at = spec.indexOf("@", 1);
		const name = at === -1 ? spec : spec.slice(0, at);
		if (!/^(?:@[a-zA-Z0-9_-]+\/)?[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(name) || name.includes("..")) return undefined;
		candidate = path.join(agentDir, "npm", "node_modules", name);
		if (at !== -1) {
			const version = spec.slice(at + 1);
			// Ranges/tags need registry resolution; only an exact, verified pin is reusable.
			if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) return undefined;
			try {
				const manifest = JSON.parse(fs.readFileSync(path.join(candidate, "package.json"), "utf8"));
				if (manifest.name !== name || manifest.version !== version) return undefined;
			} catch { return undefined; }
		}
	} else if (source.startsWith("git:")) {
		// git:host/owner/repo → <agentDir>/git/host/owner/repo
		const spec = source.slice(4).trim().replace(/\.git$/, "");
		// Ref pins (and complex URL/SSH forms) must be resolved by Pi, not a guessed checkout.
		if (/[@:#?\\\\]/.test(spec)) return undefined;
		if (spec && !spec.split("/").some((part) => !part || part === "..")) candidate = path.join(agentDir, "git", spec);
	}
	return candidate && fs.existsSync(candidate) ? candidate : undefined;
}

/**
 * Validate one child extension source: a remote source loads from Pi's installed copy and is
 * refused when there is none (nothing is installed at spawn); local paths must exist and must
 * not be this extension.
 */
export function resolveExtensionSource(source: string, cwd: string, agentDir = getAgentDir()): string {
	if (/^(npm|git):/.test(source)) {
		const installed = installedPackageDir(source, agentDir);
		if (!installed) throw new Error(`${source} isn't installed: install it first (\`pi install ${source}\`)`);
		return installed;
	}
	const resolved = resolvePath(source, cwd);
	if (!fs.existsSync(resolved)) throw new Error(`Extension source not found: ${resolved}`);
	const real = realpathOr(resolved);
	if (real === SELF_DIR || real.startsWith(SELF_DIR + path.sep))
		throw new Error(`Refusing to load the subagents extension into a child (${source}); children do not nest.`);
	// Any copy of this extension or of worktrees (a worktree's own pi-config, say): a child never
	// spawns workers, and never manages the parent's worktrees.
	const dir = fs.statSync(real).isDirectory() ? real : path.dirname(real);
	if (NEVER_IN_CHILD.has(path.basename(dir)) && fs.existsSync(path.join(dir, "index.ts")))
		throw new Error(`Refusing to load the ${path.basename(dir)} extension into a child (${source}); only the parent session has it.`);
	return resolved;
}
/** Extension directories a child never loads, whichever copy: subagents (no nesting) and worktrees (the parent's tool). */
const NEVER_IN_CHILD = new Set(["subagents", "worktrees"]);
/**
 * The mode folder beside this one (its directory), listed in a worktree-config worker's mode slot when
 * Sova hosts the session and the tree has no mode folder of its own: Sova loads its own engine there,
 * so the tree needs none.
 */
export const OWN_MODE_EXTENSION = realpathOr(path.join(SELF_DIR, "..", "mode"));
/**
 * What a pi worker on its worktree's own agent dir needs (§chat.worktrees/worktree-config): the
 * tree's `.agent` as PI_CODING_AGENT_DIR, the mode slot, and its session file kept in the PARENT's
 * sessions directory (where it would be without the override), so Sova lists, watches and measures it
 * like any worker. Under Sova (`sovaHosted`: a worker host is announced, so Sova runs every worker's modes)
 * the mode slot names the tree's mode folder, or OWN_MODE_EXTENSION when the tree has none; Sova loads its
 * engine there either way, never the tree's copy. A plain pi terminal (no host) has no modes: no mode slot,
 * so the worker runs the tree's config with none. Throws when the tree has no usable `.agent`.
 */
export function worktreeConfig(treePath: string, cwd: string, sovaHosted = false): { env: Record<string, string>; modeExtension?: string; sessionDir: string } {
	const agentDir = path.join(treePath, ".agent");
	if (!fs.existsSync(agentDir) || !fs.statSync(agentDir).isDirectory()) throw new Error(`useWorktreeConfig: ${treePath} has no .agent directory (build one with scripts/hermetic-agent-dir.mjs).`);
	const sessionDir = path.join(getAgentDir(), "sessions", sessionDirName(cwd));
	const mode = realpathOr(path.join(agentDir, "extensions", "mode"));
	if (sovaHosted) {
		// The slot names the tree's own mode folder whenever it has one (so the worker's line reads as it always
		// did; Sova loads its engine there all the same, never the tree's copy), else this pi-config's. Known by
		// the folder, a directory named `mode`, never by an index.ts in it.
		const treeOwn = path.basename(mode) === "mode" && fs.existsSync(mode) && fs.statSync(mode).isDirectory();
		fs.mkdirSync(sessionDir, { recursive: true });
		return { env: { PI_CODING_AGENT_DIR: agentDir }, modeExtension: treeOwn ? mode : OWN_MODE_EXTENSION, sessionDir };
	}
	fs.mkdirSync(sessionDir, { recursive: true });
	return { env: { PI_CODING_AGENT_DIR: agentDir }, sessionDir };
}
/** pi's own session directory name for a cwd (session-manager.js getDefaultSessionDirPath). */
function sessionDirName(cwd: string): string {
	return `--${path.resolve(cwd).replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;
}
type Spec = Static<typeof AgentSpec>;
type RunnerFactory = WorkerFactory;
type WorkspaceKind = "agents" | "team";
/** Contract shared by AgentsModal and the future team workspace. */
interface WorkspaceView { invalidate(): void; dispose(): void }
/** A spec's Claude model as the catalog names it: a claude-code worker's id, a pi worker's claude-code-cli/ ref. */
function withCatalogClaudeModel(spec: Spec): Spec {
	if (typeof spec.model !== "string") return spec;
	const claude = spec.backend === "claude-code" || ((spec.backend ?? "pi") === "pi" && spec.model.startsWith("claude-code-cli/"));
	const model = claude ? canonicalClaudeId(spec.model) : spec.model;
	return model === spec.model ? spec : { ...spec, model };
}
interface BatchRequest {
	specs: Spec[];
	groupLabel?: string;
	/** Team membership per spec (same order); every member gets an identity and mailbox, and the member tools where its backend can load them (memberTooling). */
	team?: { teamId: string; teamName: string; members: TeamIdentity[]; /** It builds from an agreed list: the drafts, and at its creation its members' work trees (later the coordinator's own record has them). */ agreed?: { drafts: readonly string[]; roots?: readonly string[] }; /** It reviews this finished draft; at its creation also the folder that holds it. */ review?: { draft: string; root?: string } };
	/**
	 * Runs after every factory returned and before the batch is published. Throwing
	 * rolls the whole batch back exactly like a factory failure.
	 */
	beforeCommit?(group: AgentGroup): void;
	/**
	 * agent_resume: start the ONE spec as this existing worker again, reopening its own backend
	 * session idle (SpawnOptions.resume). Its id and group are kept, no ID is reserved, it is never
	 * hosted, and its durable record is written only once it is up (resumeWorker).
	 */
	resume?: { id: string; groupId: string; groupLabel: string; sessionId?: string; sessionFile?: string; startedAt?: number };
	/** team_succeed: the member this one takes over from; the promises it was handed are the successor's too. */
	succeeds?: string;
	/** Each spec's own task without its team header (same order): what its § are read from. */
	briefs?: (string | undefined)[];
	/** Who asks, for the running-limit refusal's wording (default: agent_spawn's). */
	need?: RunningNeed;
	/** Text that names the plan ids (`al_N`) this batch references in the objective, not in a member's prompt. */
	namedText?: string;
}
/**
 * What a request needs from the running limit, as its caller words it: team_create counts the
 * members named plus the standing roles Sova adds; the others count only what they start.
 */
export type RunningNeed =
	| { kind: "agents" }
	| { kind: "team_create"; named: number; added: readonly string[] }
	| { kind: "team_add" }
	| { kind: "successor"; of: string }
	| { kind: "resume"; id: string };
/** The running-limit refusal: what the request needs, what is live, the idle workers, how many to stop. Sova stops nothing itself. */
export function runningLimitRefusal(need: RunningNeed, total: number, liveNow: readonly { id: string; name: string; isSettled(): boolean; isFinished(): boolean; isStopping?(): boolean }[]): string {
	const room = Math.max(0, MAX_LIVE - liveNow.length);
	const stop = liveNow.length + total - MAX_LIVE;
	const workers = (n: number) => `${n} worker${n === 1 ? "" : "s"}`;
	const asks =
		need.kind === "team_create"
			? `This team needs ${workers(total)} running: the ${need.named} member${need.named === 1 ? "" : "s"} you named + the ${need.added.join(" and ")} Sova adds to every team.`
			: need.kind === "team_add" ? `Adding ${total === 1 ? "this member" : `these ${total} members`} needs ${workers(total)} running.`
			: need.kind === "successor" ? `The successor of ${need.of} needs 1 worker running.`
			: need.kind === "resume" ? `Resuming ${need.id} needs 1 worker running.`
			: `This request starts ${workers(total)}.`;
	const idle = liveNow.filter((a) => a.isSettled() && !a.isFinished() && !a.isStopping?.());
	return [
		asks,
		// Worded per caller: only team_create adds a coordinator or monitor, so only it names them.
		`A chat runs at most ${MAX_LIVE} workers at once (${need.kind === "team_create" ? "idle ones, and a team's coordinator and monitor, count" : "idle ones count"}); ${liveNow.length} ${liveNow.length === 1 ? "is" : "are"} live now, so ${room} more fit.`,
		`Stop ${stop} with agent_kill first, then retry.`,
		idle.length
			? `Idle (waiting) workers you could stop: ${idle.map((a) => `${a.id} (${a.name})`).join(", ")}.`
			: "None is idle: every live worker is busy, so stopping one ends work in progress.",
		"Sova stops nothing itself.",
	].join(" ");
}
/** What a member's identity carries beyond its team (mailbox.ts MemberContext). */
interface TeamIdentity { role: string; orchestrator: boolean; duty?: MemberDuty; /** A review team's last reviewer. */ last?: true; coordinated?: boolean; successorOf?: string; /** Created with its role and no task: the host starts no process (§app.teams/briefing). */ unbriefed?: true }
/** @internal Test seams for the member mailbox. */
export interface SubagentsOptions {
	mailboxRoot?: string;
	mailboxPollMs?: number;
	/** Model policy file override (policy.ts); the real one is shared with Sova. */
	policyFile?: string;
	/** Agent dir for team-defaults.json, handover notes and the usage-status cache; default getAgentDir(). */
	agentDir?: string;
	/** The chat's shared folder (tests); default the inherited SOVA_SHARED_DIR, else this chat's own (shared-folder.ts). */
	sharedFolder?: string;
	/** Timer for member wake_nudges and handover timeouts (tests fire them by hand); default setTimeout, unref'd. */
	setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
	/** Team inbox wakes (tests): the idle gathering time (default 3 s) and the failed-wake backoff. */
	inboxDebounceMs?: number;
	inboxRetryMs?: readonly number[];
}
/** A lifecycle fact of a coordinated team, appended to the owner session (the action history is memory only). */
export { TEAM_EVENT_ENTRY_TYPE };

function resolvePath(value: string, cwd: string): string {
	const raw = value.startsWith("@") ? value.slice(1) : value;
	return path.resolve(
		cwd,
		raw === "~" ? os.homedir() : raw.startsWith("~/") ? path.join(os.homedir(), raw.slice(2)) : raw,
	);
}

/**
 * The remote session a placeholder cwd stands for: <agentDir>/sova/targets/<name>/<far/abs/path>
 * (server/targets.ts opens remote sessions there). Undefined for any other directory.
 */
function remoteOfPlaceholder(cwd: string): RemoteSessionEvent | undefined {
	const root = path.dirname(placeholderRoot(getAgentDir(), "x"));
	if (!cwd.startsWith(root + path.sep)) return undefined;
	const name = cwd.slice(root.length + 1).split(path.sep)[0];
	if (!name || !/^(?!\.+$)[A-Za-z0-9._-]+$/.test(name)) return undefined;
	return { version: 1, target: name, farCwd: toRemotePath(cwd, placeholderRoot(getAgentDir(), name)) };
}

/** A worker's far working directory in a remote session: the spec's cwd (absolute, or relative to the session's far cwd), else the session's. */
function remoteFarCwd(specCwd: string | undefined, sessionFarCwd: string): string {
	if (specCwd === undefined) return sessionFarCwd;
	const raw = specCwd.startsWith("@") ? specCwd.slice(1) : specCwd;
	if (raw === "~" || raw.startsWith("~/")) throw new Error(`In a remote session a worker cwd must be an absolute path on the target (got ${specCwd}); ~ is the target's home, which the parent does not know here.`);
	return path.posix.normalize(raw.startsWith("/") ? raw : path.posix.join(sessionFarCwd, raw));
}

function loadDefinition(name: string): { systemPrompt: string; model?: string } {
	if (!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(name)) throw new Error("Invalid agentType name.");
	const file = path.join(getAgentDir(), "agents", `${name}.md`);
	let raw: string;
	try {
		raw = fs.readFileSync(file, "utf8");
	} catch (error) {
		throw new Error(`Cannot read agent definition ${file}: ${(error as Error).message}`);
	}
	const { frontmatter, body } = parseFrontmatter<{ model?: unknown }>(raw);
	if (frontmatter.model !== undefined && typeof frontmatter.model !== "string") {
		throw new Error(`Agent definition ${file}: model must be a string.`);
	}
	return { systemPrompt: body, model: frontmatter.model as string | undefined };
}

/**
 * Every tool text stays under this many characters. The Claude Code CLI replaces any MCP tool
 * result over 50,000 characters with a 2 KB preview, so a Claude parent would otherwise lose
 * both the tail and the snapshot path. A byte cap at this value is also a character cap.
 */
export const TOOL_TEXT_MAX_CHARS = 47_000;
/** Default and maximum page of a final answer that agent_transcript returns per call. */
export const FINAL_ANSWER_PAGE_CHARS = 40_000;
/** Header lines (status, error, session) above a final-answer page are clipped to this. */
const TRANSCRIPT_HEADER_MAX_CHARS = 4_000;
/** The completion message quotes this much of the summary. */
const WAKE_PREVIEW_CHARS = 4_000;
/** At most this many items on a report's `[Left open: …]` line, then "… and N more". */
const LEFT_OPEN_MAX = 10;
/** subagents-dead-tuple-v1: a model that ran out of usage at runtime (§teams.defaults/runtime-fallback). */
const DEAD_TUPLE_ENTRY_TYPE = "subagents-dead-tuple-v1";
/** How long a model that ran out stays out: new teams try it again after this. */
const DEAD_TUPLE_MS = 3_600_000;
/** Failed turns in a row of any kind that move a standing member to its fallback. */
const FAILOVER_STREAK = 3;
/** The efforts a tuple's text may end with (`<backend>/<model>/<effort>`). */
const TUPLE_EFFORTS: ReadonlySet<string> = new Set(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);

/** A private copy of `text` in a fresh temporary directory; returns its path. */
function writeSnapshot(prefix: string, name: string, text: string): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
	const file = path.join(dir, name);
	fs.writeFileSync(file, text, { mode: 0o600 });
	return file;
}

const snapshotLine = (file: string) =>
	`[Output truncated at ${TOOL_TEXT_MAX_CHARS.toLocaleString("en-US")} bytes/2000 lines. Full snapshot: ${file}]`;

/** All tool text is capped; the caller can read the complete snapshot using read. */
export function boundedText(text: string): string {
	const truncated = truncateHead(text, { maxBytes: TOOL_TEXT_MAX_CHARS - 300, maxLines: 2000 });
	if (!truncated.truncated) return text;
	return `${truncated.content}\n\n${snapshotLine(writeSnapshot("pi-subagents-output-", "output.txt", text))}`;
}

const clipHeader = (text: string) =>
	text.length > TRANSCRIPT_HEADER_MAX_CHARS ? `${text.slice(0, TRANSCRIPT_HEADER_MAX_CHARS)}…` : text;
const count = (n: number) => n.toLocaleString("en-US");

/**
 * One page of a final answer: `header` (clipped), then a range line when the page is not the
 * whole answer or the caller asked for a range, then the page verbatim. Pages at consecutive
 * offsets concatenate to the answer exactly; the text never reaches TOOL_TEXT_MAX_CHARS.
 */
export function finalAnswerPage(
	id: string,
	header: string,
	answer: string,
	offset = 0,
	limit = FINAL_ANSWER_PAGE_CHARS,
	ranged = false,
): { text: string; page: { total: number; offset: number; end: number; nextOffset?: number } } {
	const start = Math.min(Math.max(0, Math.floor(offset)), answer.length);
	const size = Math.min(Math.max(1, Math.floor(limit)), FINAL_ANSWER_PAGE_CHARS);
	const end = Math.min(answer.length, start + size);
	const more = end < answer.length;
	const page = { total: answer.length, offset: start, end, ...(more ? { nextOffset: end } : {}) };
	const head = clipHeader(header);
	if (!ranged && start === 0 && !more) return { text: `${head}\n${answer}`, page };
	const range =
		`[Final answer: ${count(answer.length)} chars; this page is chars ${count(start)}–${count(end)}` +
		(more ? `; next page: agent_transcript {"id":"${id}","offset":${end}}.]` : "; end of answer.]");
	return { text: `${head}\n${range}\n${answer.slice(start, end)}`, page };
}

/**
 * The full:true text. The snapshot path (when anything is cut) comes first and the current
 * task's final answer comes before the retained items, so no downstream head cap can hide
 * either; the whole text stays under TOOL_TEXT_MAX_CHARS. The snapshot holds `header` plus
 * every retained item, uncut.
 */
export function fullTranscriptText(id: string, header: string, answer: string, items: string): string {
	const head = clipHeader(header);
	const answerBlock = !answer
		? ""
		: answer.length <= FINAL_ANSWER_PAGE_CHARS
			? `[Current task's final answer, ${count(answer.length)} chars:]\n${answer}\n[End of final answer.]`
			: `[Current task's final answer: ${count(answer.length)} chars, too long to include here; read it whole with agent_transcript {"id":"${id}","offset":0}, then each next offset it names.]`;
	const top = [head, answerBlock].filter(Boolean).join("\n\n");
	const whole = `${top}\n\n${items}`;
	if (whole.length < TOOL_TEXT_MAX_CHARS - 300 && whole.split("\n").length <= 2000) return whole;
	const file = writeSnapshot("pi-subagents-output-", "output.txt", `${header}\n\n${items}`);
	const first = snapshotLine(file);
	const room = TOOL_TEXT_MAX_CHARS - 300 - first.length - top.length;
	const kept = room > 0 ? truncateHead(items, { maxBytes: room, maxLines: 2000 }).content : "";
	return [first, top, kept ? `${kept}\n[Retained items cut here; the snapshot has the rest.]` : ""].filter(Boolean).join("\n\n");
}

const toolResult = (text: string, details: Record<string, unknown> = {}, bounded = false) => ({
	content: [{ type: "text" as const, text: bounded ? text : boundedText(text) }],
	details,
});

/** Factory injection is for offline lifecycle/tool tests; normal Pi loading uses the default export. */
export function registerSubagents(
	pi: ExtensionAPI,
	injectedRunner?: RunnerFactory,
	options: SubagentsOptions = {},
): void {
	// The host's launch flag for its own chats (also registered by its mode engine; pi keeps one value per name).
	pi.registerFlag?.(NO_HELPER_PROFILE_FLAG, { description: "No built-in helper profile when no default is chosen (a host's own chats)", type: "boolean", default: false });
	// The slim-tools flag (../mode/slim-tools.ts): the 13 agent_* and team_* tools register below exactly as they are; a
	// chat with the flag (every main chat Sova hosts) gets their folded forms at session_start (slim.ts), before its
	// first request.
	// Test doubles may lack the flag API (as for NO_HELPER_PROFILE_FLAG above): no flag reads off.
	if (typeof pi.registerFlag === "function") registerSlimToolsFlag(pi);
	const familyTools: ToolDefinition<any, any>[] = [];
	const registerFamilyTool = <T extends TSchema, D>(def: ToolDefinition<T, D>): void => {
		familyTools.push(def as ToolDefinition<any, any>);
		pi.registerTool(def);
	};
	/** This chat's form (the slim-tools flag), read at session_start with its tools: what the chat is told names the same tools. */
	let slim: SlimTools = "off";
	pi.on("session_start", () => {
		slim = typeof pi.getFlag === "function" ? slimToolsOf(pi) : "off";
		for (const def of slimForms(slim, familyTools)) pi.registerTool(def);
	});
	/** Every message this extension sends its own chat goes through here (main-chat.ts): fold names the folded tools. */
	const sendToChat: ExtensionAPI["sendMessage"] = (message, options) => pi.sendMessage(mainChatMessage(slim, message), options);
	const agents: Worker[] = [];
	// Failed batches stay owned until cleanup succeeds, but never appear as runs
	// or emit completion notifications. Include them in caps and shutdown.
	const rollingBack = new Set<Worker>();
	const backends = new Map<string, BackendRegistration>();
	const unregisterBackendListener = pi.events?.on(BACKEND_REGISTER_EVENT, (data: unknown) => {
		const backend = data as BackendRegistration | undefined;
		// claude-code is built in (claude-workers.ts): an older claude-code extension's registration is ignored.
		if (!backend || backend.version !== 1 || typeof backend.id !== "string" || !backend.id.trim() || backend.id === "pi" || backend.id === CLAUDE_CODE_BACKEND) return;
		if (typeof backend.validate !== "function" || typeof backend.create !== "function" || (backend.prepare !== undefined && typeof backend.prepare !== "function")) return;
		// Repeated discovery is idempotent; never let a second provider hijack an ID.
		if (!backends.has(backend.id)) backends.set(backend.id, backend);
	});
	const discoverBackends = () => pi.events?.emit(BACKEND_DISCOVER_EVENT, { version: 1 });
	discoverBackends();
	// A remote session (pi-config's remote extension, `--target`): its workers must run on the
	// target too. The extension announces the session on the event bus (its flag is invisible
	// to other extensions); the placeholder cwd is the fallback for any load order.
	let remoteSession: RemoteSessionEvent | undefined;
	const unregisterRemoteListener = pi.events?.on(REMOTE_SESSION_EVENT, (data: unknown) => {
		const e = data as RemoteSessionEvent | undefined;
		if (!e || e.version !== 1 || typeof e.target !== "string" || !e.target.trim()) return;
		// A far cwd the extension has not resolved yet (before its preflight answers) is kept as
		// "remote, unresolved": spawns refuse until the next announcement carries it.
		if (e.farCwd !== undefined && (typeof e.farCwd !== "string" || !e.farCwd.startsWith("/"))) return;
		remoteSession = e;
	});
	pi.events?.emit(REMOTE_DISCOVER_EVENT, { version: 1 });
	// The parent's sandbox (pi-config's sandbox extension): announced on the bus like the remote
	// session. Every worker it has a say in (the sandbox on, or a cwd in a tracked worktree) asks its
	// one `workerLaunch` call how to start: pi flags, a confinement for any other backend, or a refusal.
	// Nothing here interprets the policy.
	let sandboxState: SandboxStateEvent | undefined;
	const unregisterSandboxListener = pi.events?.on(SANDBOX_STATE_EVENT, (data: unknown) => {
		const e = data as SandboxStateEvent | undefined;
		if (!e || e.version !== 1 || typeof e.on !== "boolean") return;
		if (e.on && (typeof e.extensionPath !== "string" || !e.extensionPath.startsWith("/"))) return;
		if (e.workerLaunch !== undefined && typeof e.workerLaunch !== "function") return;
		sandboxState = e;
	});
	pi.events?.emit(SANDBOX_DISCOVER_EVENT, { version: 1 });
	// The session's active modes (Sova's modes, announced on every change): while spec
	// is on, a code-writing worker gets the spec census and line check (the hooks, or spec-worker.ts), and
	// the worker spec brief when its mode prompt (below) doesn't already carry the spec block.
	let specOn = false;
	const unregisterModeStateListener = pi.events?.on(MODE_STATE_EVENT, (data: unknown) => {
		const e = data as ModeStateEvent | undefined;
		if (!e || e.version !== 1 || !Array.isArray(e.minorModes)) return;
		specOn = e.minorModes.includes("spec");
	});
	pi.events?.emit(MODE_DISCOVER_EVENT, { version: 1 });
	// What this session's workers get of its modes (Sova's MODE_WORKER_EVENT, §chat.mode-menu/workers):
	// the newest announcement, appended at spawn as it is. Nothing here interprets the text; without
	// Sova (a plain pi terminal) there is none.
	let modeWorker: ModeWorkerEvent | undefined;
	const unregisterModeListener = pi.events?.on(MODE_WORKER_EVENT, (data: unknown) => {
		const e = parseModeWorkerEvent(data);
		if (e) modeWorker = e;
	});
	pi.events?.emit(MODE_WORKER_DISCOVER_EVENT, { version: 1 });
	const remoteSessionFor = (ctx: ExtensionContext): RemoteSessionEvent | undefined => remoteSession ?? remoteOfPlaceholder(ctx.cwd);
	/** One line in agent_spawn/agent_list output: the proof that this session's workers run on the target (absent in a local session). */
	const remoteNotice = (ctx: ExtensionContext): string => {
		const r = remoteSessionFor(ctx);
		if (!r) return "";
		if (r.error) return `Remote session: target ${r.target} could not be loaded (${r.error}); no worker can be spawned.`;
		return r.farCwd ? `Remote session: workers run on target ${r.target} in ${r.farCwd}.` : `Remote session: target ${r.target}, far working directory not resolved yet; spawns refuse until it is.`;
	};
	const groups: AgentGroup[] = [];
	const agentDir = () => options.agentDir ?? getAgentDir();
	// Handover notes live under the parent session's id (team IDs restart in every session); a
	// session without one gets a key unique to this process, never another session's directory.
	const unsavedSessionKey = `unsaved-${process.pid}-${Date.now().toString(36)}`;
	const sessionKey = () => sessionDirKey(activeCtx?.sessionManager.getSessionId?.(), unsavedSessionKey);
	// The chat's shared folder (shared-folder.ts): a worker's is its spawner's (SOVA_SHARED_DIR, the root
	// chat's), a top-level chat's its own. Every worker it starts gets it in its environment.
	const sharedFolder = (): string => {
		if (options.sharedFolder) return options.sharedFolder;
		const inherited = process.env[SHARED_DIR_ENV];
		return inherited && path.isAbsolute(inherited) ? inherited : chatSharedFolder(sessionKey());
	};
	// Team notes live in it, out of the agent dir (read-only to every confined member).
	const teams = new TeamStore(() => sharedTeamsDir(sharedFolder()), sessionKey);
	/** The tool results' line naming the shared folder (made here, so a brief can go there at once). */
	const sharedFolderLine = (): string => {
		const dir = sharedFolder();
		try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch { /* named all the same */ }
		return `Shared folder (this chat and all its workers read and write it; put briefs and shared files here): ${dir}`;
	};
	/** A worker's session-qualified id: the sandbox's owner of its scope, and the name of its state files. */
	const workerKey = (id: string) => workerKeyOf(sessionKey(), id);
	/** What a spec worker was handed of the agreed list and its promises (agreed-handout.ts): its own file, durable across a reload and a resume. */
	const agreedFile = (id: string) => agreedStateFile(agentDir(), workerKey(id));
	/** What the hand-out of a worker's start came to, for the answer that names it. */
	const handedAtStart = new WeakMap<Worker, Handed[]>();
	/** Who was handed nothing at its start, while a worktree this chat tracks holds an agreed list: where. */
	const missedAtStart = new WeakMap<Worker, ReturnType<typeof heldIn>>();
	/** One line per different hand-out, naming its workers, and one for those who missed one; none when there is neither. */
	const handedLines = (workers: readonly Worker[], as: StartedAs = "worker"): string[] => {
		const by = new Map<string, { ids: string[]; handed: Handed[] }>();
		for (const a of workers) {
			const handed = handedAtStart.get(a);
			if (!handed?.length) continue;
			const key = JSON.stringify(handed);
			const same = by.get(key);
			if (same) same.ids.push(a.id);
			else by.set(key, { ids: [a.id], handed });
		}
		const missed = workers.filter((a) => missedAtStart.has(a));
		return [...[...by.values()].map((h) => handedLine(h.ids.join(", "), h.handed)!), ...(missed.length ? [notHandedLine(missed.map((a) => a.id).join(", "), missedAtStart.get(missed[0]!)!, as)] : [])];
	};
	/** A coordinated member's own note folder, `<shared>/teams/<session key>/<team_id>/<role slug>`. */
	const memberNoteDir = (teamId: string, role: string): string => noteDirOf(handoffDir(sharedTeamsDir(sharedFolder()), sessionKey(), teamId), role);
	// Worker transcripts of every backend, read through one protocol (worker-transcript.ts);
	// a backend extension may register its own adapter with its registration.
	const adapters = defaultWorkerTranscriptAdapters();
	// A resumed worker's runner counts only what it spends from now on; what its earlier
	// processes spent is its base, so the lifetime Σ never drops on a resume.
	const usageBase = new WeakMap<Worker, UsageSum & { turns: number }>();
	// A backend whose figures cover its whole session (Worker.usageScope "session") already counts
	// that spend: its base only stands in until its first report, and its cumulative figures never
	// fall below it, so each field is the larger of the two, never their sum.
	const addWorkerUsage = (total: UsageSum, a: Worker): UsageSum => {
		const base = usageBase.get(a);
		if (!base) return addUsage(total, a);
		const cumulative = a.usageScope === "session";
		for (const key of ["input", "output", "cacheRead", "cacheWrite", "cost"] as const) {
			const own = amount(a.usage?.[key]);
			total[key] += cumulative ? Math.max(base[key], own) : base[key] + own;
		}
		return total;
	};
	const lifetimeUsage = (a: Worker) => {
		const base = usageBase.get(a)?.turns ?? 0;
		const own = amount(a.usage?.turns);
		return { ...addWorkerUsage(emptySum(), a), turns: a.usageScope === "session" ? Math.max(base, own) : base + own };
	};
	// The durable per-worker record in this (owner) session file, for every worker of every
	// backend and transport (registry.ts, worker-transcript.ts).
	const registry = new WorkerRegistryRecorder((customType, data) => pi.appendEntry(customType, data), lifetimeUsage);
	// Each published worker's launch spec, written once with its first record (resume needs it).
	const launches = new WeakMap<Worker, WorkerLaunchSpec>();
	// The minor modes each worker of this process was given at its start (§chat.mode-menu/workers),
	// published with it and written to its record; empty when none.
	const workerModes = new WeakMap<Worker, string[]>();
	// The plan each worker was handed at its start (§chat.alignment/worker-handoff), published with it and
	// written to its record: only a worker given the plan itself, never one handed its coordinator's name.
	const workerPlans = new WeakMap<Worker, WorkerPlan>();
	// How each worker of this process was confined at its start (§chat.sandbox/states), for agent_list:
	// "on", "on, narrowed to {path}", "write-only to {path}" or "none". Unknown for a restored worker.
	const workerSandbox = new WeakMap<Worker, string>();
	/** What a worker was given: its start's, else (restored) its record's; undefined when unknown. */
	const modesOf = (a: Worker): string[] | undefined => workerModes.get(a) ?? (isRestored(a) ? manifestModes(a.manifest) : undefined);
	/** The plan a worker started from: its start's, else (restored) its record's; undefined when none. */
	const planOf = (a: Worker): WorkerPlan | undefined => workerPlans.get(a) ?? (isRestored(a) ? manifestPlan(a.manifest) : undefined);
	// Workers reattached with a cwd this session no longer allows (§chat.worktrees/workers):
	// kept running, flagged in agent_list.
	const outsideWorktrees = new Set<string>();
	// Workers of earlier processes, from the manifest fold at session_start: every branch's,
	// with their transcript view. Those on the active branch are listed as RestoredWorkers;
	// the rest only count toward the lifetime Σ. A resumed worker leaves this map.
	const restoredViews = new Map<string, { manifest: FoldedWorkerManifest; view: WorkerTranscriptView }>();
	// Every worker is a chat process of its own, started through Sova's worker host (worker-host.ts):
	// it outlives this manager, which lets go of it at shutdown and picks it back up at the next start.
	let workerHost = pi.events ? workerHostOf(pi.events) : undefined;
	// A start's key (idempotent with the host): this session, the worker, this manager's launch.
	const launchNonce = Math.random().toString(36).slice(2, 8);
	let launches_ = 0;
	const parentOf = (ctx: ExtensionContext | undefined) => {
		const sessionId = ctx?.sessionManager.getSessionId?.();
		const file = ctx?.sessionManager.getSessionFile?.();
		return sessionId && file ? { sessionId, path: file } : undefined;
	};
	const createRunner: RunnerFactory = injectedRunner ?? ((o, h) => {
		const host = workerHost?.current();
		if (!host) throw new Error(`A worker ${NO_WORKER_HOST}`);
		const parent = parentOf(activeCtx);
		if (!parent) throw new Error("Workers need a saved parent session; this session has no session file yet.");
		return new ChatWorker(o, h, {
			host,
			parent,
			start: { key: `${parent.sessionId}:${o.id}:${launchNonce}.${++launches_}`, defaultSessionDir: (cwd) => path.join(agentDir(), "sessions", sessionDirName(cwd)) },
		});
	});
	let counter = 0;
	let groupCounter = 0;
	let activeCtx: ExtensionContext | undefined;
	let shuttingDown = false;
	// One workspace overlay at a time (/agents now, /team later); permission
	// dialogs and editors hide whichever is open.
	let workspaceKind: WorkspaceKind | undefined;
	let workspaceView: WorkspaceView | undefined;
	let renderWorkspace: (() => void) | undefined;
	let closeWorkspace: (() => void) | undefined;
	let overlayHandle: { setHidden(hidden: boolean): void; focus(): void } | undefined;
	let overlayHidden = false;
	const backendDialogs = new Set<string>();
	let composingEditor = false;
	let refreshTimer: ReturnType<typeof setTimeout> | undefined;
	// Compact team widget above the editor; attached per UI object (session
	// replacement swaps it) and driven only by the existing throttled refresh.
	// The widget owns no timers and follows the same visibility rule as the
	// workspace: whoever owns transient input (a backend permission dialog or
	// a composing editor) owns the whole screen, so the widget clears then and
	// returns with fresh views afterwards.
	let teamWidget: TeamWidgetHandle | undefined;
	let teamWidgetUi: unknown;
	let teamWidgetSuppressed = false;

	// Insertion order records observed process completion, not spawn order. Idle
	// workers are never eligible. In-flight tools retain their own worker references.
	const finished = new Set<Worker>();
	let evictedWorkers = 0;
	let evictedRuns = 0;
	// Token counts of workers the retention cap already dropped. Kept so the published
	// session total stays a lifetime total: the live list is capped, the Σ is not.
	const evictedUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
	const retentionNotice = () => evictedWorkers || evictedRuns
		? `[Retention: ${evictedWorkers} finished worker(s) and ${evictedRuns} empty run(s) evicted cumulatively; only the latest ${MAX_FINISHED} finished workers are retained, plus all live/idle workers. Evicted IDs are unavailable; saved session history is unchanged.]`
		: "";
	const pruneFinished = () => {
		if (shuttingDown) return;
		// Restored workers are records, not retained runs: retention never evicts them.
		for (const a of agents) if (a.isFinished() && !a.processAlive && !isRestored(a)) finished.add(a);
		while (finished.size > MAX_FINISHED) {
			const a = finished.values().next().value!;
			finished.delete(a);
			teams.recordEviction(a.id, { status: a.status, taskOutcome: a.taskOutcome, error: a.error });
			addWorkerUsage(evictedUsage, a);
			agents.splice(agents.indexOf(a), 1);
			const group = groups.find(g => g.id === a.groupId);
			if (group) group.agents = group.agents.filter(worker => worker !== a);
			evictedWorkers++;
		}
		for (let i = groups.length - 1; i >= 0; i--) {
			if (!groups[i]?.agents.length) { groups.splice(i, 1); evictedRuns++; }
		}
	};
	const retention = () => ({ maxFinished: MAX_FINISHED, evictedWorkers, evictedRuns });
	const result = (text: string, details: Record<string, unknown> = {}) => toolResult(text, { ...details, retention: retention() });
	const live = () => [...agents, ...rollingBack].filter((a) => !a.isFinished());
	const findAgent = (id: string) => {
		const exact = agents.find((a) => a.id === id);
		if (exact) return exact;
		// Never reinterpret an unavailable durable ID as a newer worker's name.
		if (/^ag_\d+$/.test(id)) throw new Error(`No such subagent: ${id} (unavailable). ${retentionNotice()}`);
		const named = agents.filter((a) => a.name === id);
		if (named.length > 1)
			throw new Error(`Ambiguous name ${id}; use an agent ID: ${named.map((a) => a.id).join(", ")}`);
		const [only] = named;
		if (!only) throw new Error(`No such subagent: ${id}. ${retentionNotice()}`);
		return only;
	};
	const findGroup = (id: string) => {
		const exact = groups.find((g) => g.id === id);
		if (exact) return exact;
		if (/^run_\d+$/.test(id)) throw new Error(`No such run: ${id} (unavailable). ${retentionNotice()}`);
		const named = groups.filter((g) => g.label === id);
		const [only] = named;
		if (named.length !== 1 || !only) throw new Error(`${named.length ? "Ambiguous" : "No such"} run: ${id}; use its run ID. ${retentionNotice()}`);
		return only;
	};
	const context = (ctx: ExtensionContext) => {
		if (shuttingDown) throw new Error("Subagent extension is shutting down.");
		activeCtx = ctx;
		pruneFinished();
	};
	/**
	 * This session's subagent profile now (subagent-profiles.ts): its pick — the newest
	 * `subagent-profile` entry on the parent's branch — else the default, else the legacy files.
	 * Read fresh each time, like team-defaults.json was: a switch reaches the next team action.
	 */
	const subagentsNow = (ctx: ExtensionContext | undefined = activeCtx): ResolvedSubagents => {
		let branch: unknown;
		try {
			branch = ctx?.sessionManager.getBranch?.();
		} catch {
			branch = undefined;
		}
		// A host's own chats (Sova's merge thread, its reviewers, release chats, its Overseer) run with no helper
		// profile while no default is chosen, as the host's mode engine reads them (the same launch flag).
		return resolveSubagents(agentDir(), restorePick(branch as never), undefined, undefined, pi.getFlag?.(NO_HELPER_PROFILE_FLAG) === true ? null : undefined);
	};
	/** The chat's own model and effort, as a worker tuple (a Claude Code chat's is its claude-code-cli pi model). */
	const chatTuple = (ctx: ExtensionContext | undefined = activeCtx): WorkerTuple | undefined => {
		if (!ctx?.model) return undefined;
		const effort = (TEAM_DEFAULT_EFFORTS as readonly string[]).includes(ctx.thinkingLevel ?? "") ? ctx.thinkingLevel as WorkerTuple["effort"] : undefined;
		return { backend: "pi", model: `${ctx.model.provider}/${ctx.model.id}`, ...(effort ? { effort } : {}) };
	};
	/**
	 * Team defaults now, always a full value: the profile's teams section (or the legacy file), else
	 * Sova's built-in values with both roles on the chat's own model (effectiveTeamDefaults).
	 */
	const teamDefaultsNow = (ctx: ExtensionContext | undefined = activeCtx, resolved: ResolvedSubagents = subagentsNow(ctx)): TeamDefaultsNow =>
		effectiveTeamDefaults(resolved.teams, chatTuple(ctx));
	const timestamps = (a: Worker) => {
		const out: { startedAt?: number; lastActivity?: number; endedAt?: number } = {};
		for (const key of ["startedAt", "lastActivity", "endedAt"] as const)
			if (typeof a[key] === "number" && Number.isFinite(a[key])) out[key] = a[key];
		return out;
	};
	// Session-team membership; a restored member's team is history until a resume adopts it,
	// so its row names the team its durable record keeps.
	const teamField = (a: Worker) => {
		const teamId = teams.teamOf(a.id) ?? (isRestored(a) ? a.manifest.team?.teamId : undefined);
		return teamId ? { teamId } : {};
	};
	// Lifetime Σ across every worker this session ever spawned: the live list plus what
	// retention already evicted. It is not the sum of the published rows, and must not be
	// recomputed from them.
	// Restored workers of earlier processes are in it exactly once: listed ones through `agents`,
	// those of other branches through restoredViews; a resumed one through its runner's base.
	const sessionUsage = () => {
		const total: UsageSum = { ...evictedUsage };
		let workers = agents.length + evictedWorkers;
		let restored = 0;
		// A Σ mixing snapshots is only true as of its stalest part: the OLDEST snapshot time.
		let asOf = Infinity;
		const stale = (at: number | undefined) => { if (at) asOf = Math.min(asOf, at); };
		for (const a of agents) {
			addWorkerUsage(total, a);
			if (isRestored(a)) { restored++; stale(a.usageAsOf); }
		}
		for (const { manifest, view } of restoredViews.values()) {
			if (agents.some((a) => a.id === manifest.workerId)) continue;
			const u = view.usage;
			total.input += u.input; total.output += u.output; total.cacheRead += u.cacheRead; total.cacheWrite += u.cacheWrite; total.cost += u.cost ?? 0;
			workers++; restored++;
			stale(u.source === "snapshot" ? u.asOf : u.costSource === "snapshot" ? u.costAsOf : undefined);
		}
		return { ...publicUsage(total), workers, ...(asOf !== Infinity ? { asOf } : {}), ...(restored ? { restored } : {}) };
	};
	const usageField = (a: Worker) => {
		const usage = addWorkerUsage(emptySum(), a);
		return spent(usage) ? { usage: publicUsage(usage) } : {};
	};
	/** A restored worker's public extras (sessions/schema.ts WorkerEntry). "none" usage is unavailable, never 0. */
	const restoredFields = (a: Worker) => isRestored(a)
		? {
			// Asked now, not at restore: a backend extension may have loaded since.
			restored: true as const, usageSource: a.usageSource, resumable: resumeRefusal(a.manifest) === undefined,
			...(a.usageAsOf ? { usageAsOf: a.usageAsOf } : {}),
			...(a.interruptedAt ? { interruptedAt: a.interruptedAt } : {}),
		}
		: {};
	const publishWorkers = () => pi.events?.emit(WORKERS_SNAPSHOT_EVENT, {
		version: 1,
		...(shuttingDown ? {} : { workerUsage: sessionUsage() }),
		workers: shuttingDown ? [] : agents.map((a) => ({
			id: a.id,
			name: a.name,
			status: a.status,
			...(a.model === undefined ? {} : { model: a.model }),
			preview: (a.error || a.finalOutput() || "No response yet.").slice(0, WORKER_PREVIEW_CHARS),
			// Additive presence fields (still version 1). Never cwd or task text.
			// The live process's pid is in-process only: the sessions extension's decodeSnapshot
			// whitelists fields and never writes it to the live record; Sova's resource monitor reads it.
			...(a.processAlive && Number.isSafeInteger(a.pid) && a.pid! > 0 ? { pid: a.pid } : {}),
			...(typeof a.backend === "string" && a.backend ? { backend: a.backend } : {}),
			// Transcript path and backend session id only, never the transcript itself.
			...(typeof a.sessionFile === "string" && a.sessionFile ? { sessionFile: a.sessionFile } : {}),
			...(typeof a.sessionId === "string" && a.sessionId ? { sessionId: a.sessionId } : {}),
			// The thinking/effort level it was spawned with (pi: explicit, else the parent's at spawn,
			// then the child's own reported level; claude-code: resolved, "medium" by default).
			// Absent when the manager never learned one, e.g. a re-adopted worker spawned without it.
			...(typeof a.effort === "string" && a.effort ? { effort: a.effort } : {}),
			// The minor modes it was given at its start; absent when none (or unknown).
			...(modesOf(a)?.length ? { modes: [...modesOf(a)!] } : {}),
			// The plan it started from, when the chat handed it one; absent when none.
			...(planOf(a) ? { plan: { ...planOf(a)! } } : {}),
			...teamField(a),
			...timestamps(a),
			...(a.taskOutcome === "success" || a.taskOutcome === "error" || a.taskOutcome === "aborted"
				? { outcome: a.taskOutcome } : {}),
			// Token counts this worker has used so far (cumulative, both backends);
			// a worker that has spent nothing yet carries no usage at all.
			...(isRestored(a) && a.usageSource === "none" ? {} : usageField(a)),
			// Model replies so far, across resumes; top-level so the record's usage trim keeps it.
			// Unknown (a restored worker whose transcript and snapshot never counted them) publishes
			// nothing, never 0.
			...(isRestored(a) && !a.turnsKnown ? {} : { turns: lifetimeUsage(a).turns }),
			...restoredFields(a),
		})),
	});
	// Answer immediately even before session_start, regardless of extension order.
	// Only committed workers are public; failed spawn batches remain private.
	const unregisterWorkersListener = pi.events?.on(WORKERS_REQUEST_EVENT, (data: unknown) => {
		if (shuttingDown || (data as { version?: unknown } | null)?.version !== 1) return;
		pruneFinished();
		publishWorkers();
	});
	const refresh = () => {
		if (shuttingDown) return;
		pruneFinished();
		releaseHeldNudges();
		for (const a of agents) {
			registry.observe(a);
		}
		publishWorkers();
		try {
			if (activeCtx?.hasUI) {
				const working = agents.filter((a) => !a.isSettled()).length;
				const idle = live().length - working;
				activeCtx.ui.setStatus(
					"subagents",
					live().length ? `Agents: ${working} working · ${Math.max(0, idle)} idle` : undefined,
				);
			}
			workspaceView?.invalidate();
			renderWorkspace?.();
			// Team widget: fresh detached views ride on this same throttled
			// refresh; update([]) removes the widget when no teams remain.
			// Kept last so a widget/attach failure can never skip the workspace.
			if (activeCtx?.hasUI) {
				if (teamWidgetUi !== activeCtx.ui) {
					try {
						teamWidget?.clear();
					} catch {
						/* The previous UI may already be gone. */
					}
					teamWidget = attachTeamWidget(activeCtx.ui as unknown as TeamWidgetUi);
					teamWidgetUi = activeCtx.ui;
					teamWidgetSuppressed = backendDialogs.size > 0 || composingEditor;
				}
				if (!teamWidgetSuppressed) teamWidget?.update(teamViews());
			}
		} catch {
			/* The old session may have been invalidated during replacement. */
		}
	};
	const syncOverlayVisibility = () => {
		if (shuttingDown || !workspaceView || !overlayHandle) return;
		const hidden = backendDialogs.size > 0 || composingEditor;
		if (hidden === overlayHidden) return;
		overlayHidden = hidden;
		overlayHandle.setHidden(hidden);
		if (!hidden) overlayHandle.focus();
		refresh();
	};
	/**
	 * The team widget mirrors the workspace's visibility rule exactly: while a
	 * backend permission dialog is open or an editor is composing, extension
	 * team UI must not stay on screen (identity rows would outlive the hidden
	 * workspace and blur which surface owns input). Clears once, restores once.
	 */
	const syncTeamWidget = () => {
		if (shuttingDown || !teamWidget) return;
		const suppressed = backendDialogs.size > 0 || composingEditor;
		if (suppressed === teamWidgetSuppressed) return;
		teamWidgetSuppressed = suppressed;
		try {
			if (suppressed) teamWidget.clear();
			else teamWidget.update(teamViews());
		} catch {
			/* The UI may already be gone during session replacement. */
		}
	};
	// Pi coalesces nested ui_prompt events beneath the monitor's custom UI.
	// Backends explicitly bracket actual dialogs so permission prompts remain visible.
	const unregisterDialogListener = pi.events?.on(BACKEND_DIALOG_EVENT, (data: unknown) => {
		const event = data as BackendDialogEvent | undefined;
		if (shuttingDown || !event || event.version !== 1 || typeof event.open !== "boolean" || typeof event.token !== "string" || !event.token.trim()) return;
		if (event.open) backendDialogs.add(event.token);
		else backendDialogs.delete(event.token);
		syncOverlayVisibility();
		syncTeamWidget();
	});
	// A streamed child can emit many events per token; never render every event.
	const scheduleRefresh = () => {
		if (shuttingDown || refreshTimer) return;
		refreshTimer = setTimeout(() => {
			refreshTimer = undefined;
			refresh();
		}, 100);
		refreshTimer.unref?.();
	};
	const onExit = (a: Worker) => {
		// Constructors may synchronously report failure before their worker is
		// registered. The post-spawn refresh handles those; never retain them here.
		if (shuttingDown || !agents.includes(a)) return;
		briefingRuns.delete(a.id);
		registry.finish(a);
		successionCheck(a);
		retireCheck(a);
		if (a.isFinished()) {
			forgetMemberTimers(a.id);
			wakes?.forget(a.id);
			if (!isRestored(a)) endInbox(a.id, "ended");
		}
		if (a.isFinished() && !a.processAlive && !isRestored(a)) finished.add(a);
		pruneFinished();
		scheduleRefresh();
	};
	/**
	 * Bounded tail of what a busy worker is doing right now. Tool-heavy runs
	 * (Claude opus routinely makes dozens of tool calls before any assistant
	 * text) would otherwise present as "(no output for this task)" while the
	 * retained transcript holds plenty of live activity. Each item is one
	 * clipped line and the whole section stays under ~1.5 KB.
	 */
	const recentActivity = (a: Worker): string => {
		if (!a.transcript.length) return "(no output yet — task in progress)";
		const items = a.transcript.slice(-WORKER_ACTIVITY_ITEMS);
		const lines: string[] = [];
		let used = 0;
		let more = false;
		for (const t of items) {
			const text = t.text.replace(/\s+/g, " ").trim() || "(no text)";
			const line = `[${t.kind}${t.toolName ? `:${t.toolName}` : ""}] ${
				text.length > WORKER_ACTIVITY_ITEM_CHARS ? `${text.slice(0, WORKER_ACTIVITY_ITEM_CHARS)}…` : text
			}`;
			if (used + line.length > WORKER_ACTIVITY_TOTAL_CHARS && lines.length) {
				more = true;
				break;
			}
			used += line.length;
			lines.push(line);
		}
		return [
			`Still working — no final answer yet. Recent activity (last ${lines.length} of ${a.transcript.length} retained item(s)${
				a.transcriptOmitted?.items ? `, ${a.transcriptOmitted.items} older trimmed` : ""
			}):`,
			...lines.map((line) => `  ${line}`),
			more ? "  …" : "",
			"Call agent_transcript with full: true for the retained transcript.",
		]
			.filter(Boolean)
			.join("\n");
	};
	/** Where each code-writing worker's census state is, by worker ID (set at spawn, spec on). */
	const landedSources = new Map<string, { file: string } | { stateDir: string }>();
	/** A settled worker's one line naming the § its own changes landed in (its census state), if any. */
	const landedOf = (a: Worker): string | undefined => {
		const source = landedSources.get(a.id);
		if (!source || !a.isSettled()) return undefined;
		if ("file" in source) return readLandedLine(source.file);
		return a.sessionId && /^[A-Za-z0-9_-]{1,128}$/.test(a.sessionId) ? readLandedLine(path.join(source.stateDir, `${a.sessionId}.json`)) : undefined;
	};
	const summaryHeader = (a: Worker) =>
		[
			`### ${a.id} (${a.name}) — ${a.status}${a.taskOutcome ? ` · task ${a.taskOutcome}` : ""}`,
			a.error ? `Error: ${a.error}` : "",
			a.sessionFile || a.sessionId ? `Session: ${a.sessionFile ?? a.sessionId}` : "",
			`Model: ${a.model ?? "child default"} · thinking: ${a.effort ?? "default"}${a.backend && a.backend !== "pi" ? ` · backend: ${a.backend}` : ""}`,
		]
			.filter(Boolean)
			.join("\n");
	const answerSummary = (a: Worker) =>
		// Busy workers show live tool activity instead of a premature "no output";
		// settled ones keep the final-answer line the completion message quotes.
		`${summaryHeader(a)}\n${a.finalOutput() || (a.isSettled() ? "(no output for this task)" : recentActivity(a))}`;
	/** The worker's own jobs still running or owed, read from its session directory; a finished worker has nothing left to wake. */
	const stillRunningOf = (a: Worker): string | undefined => {
		const dir = process.env[JOBS_DIR_ENV];
		if (!dir || !a.sessionId || a.isFinished()) return undefined;
		try {
			return stillRunningLine(dir, a.sessionId);
		} catch {
			return undefined; // A record that can't be read never costs the report.
		}
	};
	/** A text with the worker's landed and jobs lines last: after the answer, so the answer's first line stays the report's preview (server/reports.ts). */
	const withLanded = (a: Worker, text: string) => [text, landedOf(a), stillRunningOf(a)].filter(Boolean).join("\n\n");
	const summary = (a: Worker) => withLanded(a, answerSummary(a));
	/**
	 * A cut completion message: the preview, the worker's landed line if any, one line naming the final answer's size and a
	 * private file holding it verbatim, then the trailer Sova's report parser anchors on
	 * (server/reports.ts), which must stay the last line.
	 */
	const completionPreview = (a: Worker, text: string): string => {
		const answer = a.finalOutput();
		let where: string;
		try {
			const file = writeSnapshot("pi-subagents-report-", `${a.id}-final-answer.md`, answer || text);
			where = `${answer ? "Final answer" : "Full message"}: ${count((answer || text).length)} chars, whole in ${file}; or page it with agent_transcript {"id":"${a.id}","offset":0}.`;
		} catch {
			where = `${answer ? "Final answer" : "Full message"}: ${count((answer || text).length)} chars; page it with agent_transcript {"id":"${a.id}","offset":0}.`;
		}
		return `${withLanded(a, text.slice(0, WAKE_PREVIEW_CHARS))}\n[${where}]\n[Use agent_transcript for more.]`;
	};
	/** agent_wait calls in flight per worker ID: their returned summaries are the parent's copy of a settle.
	 *  A hold reason of its own for paths that have no run events. */
	const collecting = new Map<string, number>();
	/** Settles per worker ID, so a wait knows which settle its summary reported. */
	const settleSeq = new Map<string, number>();
	/** The parent's agent runs in progress (agent_start to agent_end). */
	let parentLoops = 0;
	/** Team questions steered into the parent and not read yet: the parent route raises it, each one's
	 *  message_end lowers it, agent_end clears it. While it is above 0 agent_wait returns. */
	let questionsQueued = 0;
	/** Who asked the newest of them, as the wait names it. */
	let questionFrom = "";
	/** Messages the user typed while the parent ran (steers from an interactive source) and not read yet; kept like questionsQueued. */
	let userSteersQueued = 0;
	/** The newest turn's outcome in the parent's current run. */
	let lastOutcome: string | undefined;
	/** Parent completions held while a run or a wait is in progress, oldest first per worker. */
	const held = new Map<string, { seq: number; order: number; content: string; wake: boolean }[]>();
	let heldOrder = 0;
	const sendCompletion = (content: string, wake: boolean) => {
		try {
			sendToChat(
				{ customType: "subagent-complete", display: true, content },
				{ deliverAs: "followUp", triggerTurn: wake },
			);
		} catch {
			/* Session replacement can invalidate the message API. */
		}
	};
	/** Sends the held completions `pick` selects, oldest first, each with `wake` or its own; a worker a wait still collects keeps its own. */
	const releaseHeld = (pick: (h: { wake: boolean }) => boolean, wake?: boolean) => {
		if (shuttingDown || !activeCtx) return;
		const out: { order: number; content: string; wake: boolean }[] = [];
		for (const [id, list] of held) {
			if ((collecting.get(id) ?? 0) > 0) continue;
			const rest = list.filter((h) => !pick(h));
			out.push(...list.filter(pick));
			if (rest.length) held.set(id, rest);
			else held.delete(id);
		}
		out.sort((x, y) => x.order - y.order);
		for (const h of out) sendCompletion(h.content, wake ?? h.wake);
	};
	/** A wait returned with the worker settled: its text carried the latest settle, so that one is never sent. */
	const coverSettle = (a: Worker) => {
		const list = held.get(a.id);
		if (!list || !a.isSettled()) return;
		const latest = settleSeq.get(a.id);
		const rest = list.filter((h) => h.seq !== latest);
		if (rest.length) held.set(a.id, rest);
		else held.delete(a.id);
	};
	/** The last wait on the worker returned: with no run in progress, settles none of them reported go out as onSettled would have sent them. */
	const releaseCollect = (a: Worker) => {
		const left = (collecting.get(a.id) ?? 1) - 1;
		if (left > 0) {
			collecting.set(a.id, left);
			return;
		}
		collecting.delete(a.id);
		// During a run they wait for its release point (turn_end / agent_end).
		if (parentLoops > 0) return;
		const list = held.get(a.id);
		held.delete(a.id);
		if (!list || shuttingDown || !activeCtx) return;
		for (const h of list) sendCompletion(h.content, h.wake);
	};
	const onSettled = (a: Worker) => {
		if (shuttingDown || !agents.includes(a)) return;
		briefingRuns.delete(a.id);
		const seq = (settleSeq.get(a.id) ?? 0) + 1;
		settleSeq.set(a.id, seq);
		// Idle again: status, outcome and a usage snapshot in the durable record.
		registry.settled(a);
		successionCheck(a);
		retireCheck(a);
		try {
			// The safety net, before the report names what is left open (§app.teams/inbox-zero).
			sweepSettled(a, seq);
			announceSettle(a, seq);
		} finally {
			// Its turn ended: list the inbox items that wait (§app.teams/inbox). Only after the completion
			// above is written: the list starts the member's next run at once, and a summary read after it
			// would report that run ("running", its activity) instead of the one that settled.
			wakes?.settled(a.id);
			pruneFinished();
			scheduleRefresh();
		}
	};
	/** Teams whose coordinator's finish held back its wake because a teammate was working. */
	const heldTeamWakes = new Set<string>();
	/** A run the worker started on its own ended well with nothing written: idle again as at any settle, with no report. */
	const onQuietSettled = (a: Worker) => {
		if (shuttingDown || !agents.includes(a)) return;
		briefingRuns.delete(a.id);
		registry.settled(a);
		successionCheck(a);
		retireCheck(a);
		try {
			sweepSettled(a, (settleSeq.get(a.id) ?? 0) + 1);
			sendHeldTeamWake(a);
		} finally {
			wakes?.settled(a.id);
			pruneFinished();
			scheduleRefresh();
		}
	};
	/** No report follows a quiet settle, so nothing else would wake the main chat for a finish that waited on this worker. */
	const sendHeldTeamWake = (a: Worker) => {
		const teamId = teams.teamOf(a.id);
		if (!teamId || !heldTeamWakes.has(teamId) || teamWorking(teamId, a.id)) return;
		heldTeamWakes.delete(teamId);
		// A parent mid-run reads the finish at its own release point, so it needs no wake.
		if (shuttingDown || !activeCtx || parentLoops > 0) return;
		sendCompletion(`[${teamId}: no teammate is working now. ${teams.memberInfo(a.id)?.member.role ?? a.id} went idle with nothing to report.]`, true);
	};
	/** The parent's (or the coordinator's) copy of a settle, read from the worker as it settled. */
	const announceSettle = (a: Worker, seq: number) => {
		if (shuttingDown || !activeCtx) return;
		const failed =
			Boolean(a.error) ||
			a.taskOutcome === "error" ||
			a.taskOutcome === "aborted" ||
			a.status === "error" ||
			a.status === "killed";
		const verb = a.status === "killed" ? "stopped" : failed ? "failed" : "finished";
		// A coordinator or monitor that fails at runtime moves to its fallback; that settle is said there, once.
		if (standingSettle(a)) return;
		// Coordinated teams: every member but the routing coordinator reports to it, never to the parent.
		const route = completionRoute(a, failed);
		if (route.kind === "drop") return;
		if (route.kind === "coordinator") {
			// The coordinator runs on this report, and its own settle decides the wake.
			heldTeamWakes.delete(teams.teamOf(a.id) ?? "");
			void deliverCompletion(route.to, a, verb);
			return;
		}
		const teamId = teams.memberInfo(a.id)?.team.coordination ? teams.teamOf(a.id) : undefined;
		if (teamId) {
			if (route.wake || !a.wake || a.status === "killed") heldTeamWakes.delete(teamId);
			else heldTeamWakes.add(teamId);
		}
		if (!["tui", "rpc"].includes(activeCtx.mode)) return;
		// Independent: a broken UI must not suppress the completion message/wake.
		try {
			activeCtx.ui.notify(`Subagent ${a.name} (${a.id}) ${verb}.`, failed ? "warning" : "info");
		} catch {
			/* Session replacement can invalidate the UI. */
		}
		try {
			const text = answerSummary(a);
			// A worker the parent stopped itself does not need to wake the parent.
			const wake = route.wake;
			// The landed line goes after the (possibly cut) answer, never cut with it.
			const base = text.length > WAKE_PREVIEW_CHARS ? completionPreview(a, text) : withLanded(a, text);
			// A team member's completion (the coordinator's own included) names what it left open.
			const left = leftOpenLine(a.id);
			const content = left ? `${base}\n${left}` : base;
			// An agent_wait in this run (or one collecting this worker) may return this settle itself; hold it
			// until the run's release point (or the wait) shows whether it did.
			if (parentLoops > 0 || (collecting.get(a.id) ?? 0) > 0) {
				const list = held.get(a.id) ?? [];
				list.push({ seq, order: ++heldOrder, content, wake });
				held.set(a.id, list);
				return;
			}
			sendCompletion(content, wake);
		} catch {
			/* Session replacement can invalidate the message API. */
		}
	};

	/** Whether Claude models are offered: a Claude login is connected here (the files the built-in profiles read), or the chat itself runs on one. */
	const claudeOffered = (ctx: ExtensionContext): boolean => ctx.model?.provider === CLAUDE_CLI_PROVIDER || readConnectedAccounts(agentDir()).claude;
	const modelCatalog = async (ctx: ExtensionContext, backendId?: string, signal?: AbortSignal) => {
		signal?.throwIfAborted();
		const claude = claudeOffered(ctx);
		const loaded = ["pi", ...(claude ? [CLAUDE_CODE_BACKEND] : []), ...backends.keys()];
		const ids = backendId ? [backendId] : loaded;
		const models: CatalogModel[] = [];
		const errors: { backend: string; error: string }[] = [];
		await Promise.all(ids.map(async (id) => {
			try {
				if (id !== "pi" && id !== CLAUDE_CODE_BACKEND && !backends.has(id)) throw new Error(`Backend ${id} is not loaded.`);
				if (id === CLAUDE_CODE_BACKEND && !claude) throw new Error(NO_CLAUDE_LOGIN);
				const backend = backends.get(id);
				if (id !== "pi" && id !== CLAUDE_CODE_BACKEND && !backend?.listModels) throw new Error("This backend does not expose model discovery.");
				const choices = id === "pi" ? piModels(ctx).filter((m) => claude || !m.id.startsWith(`${CLAUDE_CLI_PROVIDER}/`))
					: id === CLAUDE_CODE_BACKEND ? claudeChoices()
					: await backend!.listModels!(ctx, signal);
				// User policy (policy.ts): disabled providers and models never surface as choices.
				for (const choice of choices) {
					if (policyDenial(readPolicy(options.policyFile), id, choice.id)) continue;
					models.push({ ...choice, backend: id });
				}
			} catch (error) {
				if (signal?.aborted) throw error;
				errors.push({ backend: id, error: String(error) });
			}
		}));
		signal?.throwIfAborted();
		return { models, errors, backends: loaded, claude };
	};
	/**
	 * The one worker-creation path (agent_spawn and team tools). Validates the whole
	 * batch before any factory runs, reserves IDs durably, and on any failure rolls
	 * back every created worker and rethrows; returns only after the group is
	 * published. Callers keep context(), abort and tool-shape checks.
	 */
	/** What the chat answers for a worker's `mcpServers`: its own list, capped to the names, or its refusal thrown. */
	const workerMcp = (names: readonly string[] | undefined): unknown => {
		if (!names?.length) return undefined;
		let answer: { list?: unknown; refused?: string } | undefined;
		pi.events?.emit(MCP_WORKERS_EVENT, { version: 1, names, reply: (a: { list?: unknown; refused?: string }) => (answer = a) });
		if (!answer) throw new Error(`This chat's servers are none, so a worker can't have ${names[0]}.`);
		if (answer.refused) throw new Error(answer.refused);
		return answer.list;
	};
	const spawnBatch = async (ctx: ExtensionContext, request: BatchRequest, signal?: AbortSignal): Promise<AgentGroup> => {
		// An old Claude id (opus[1m], sonnet, claude-opus-5-5[1m], …) is resolved through the catalog's
		// read-only legacy table, quietly: the catalog id is what runs and what is recorded.
		// A claude-code spec runs as a pi worker on the Claude Code provider (claude-workers.ts): the
		// user's policy for the claude-code backend is asked first, then it goes the pi worker's way.
		// The retired pi-web-access add-on is left out wherever a spawn, team or saved setup names it (RETIRED_WEB_NOTE).
		const specs = request.specs.map(withoutRetiredWeb).map(withCatalogClaudeModel).map((spec) => {
			if (spec.backend !== CLAUDE_CODE_BACKEND) return spec;
			const policy = readPolicy(options.policyFile);
			const denied = spec.model !== undefined ? policyOutcome(policy, CLAUDE_CODE_BACKEND, claudeBareId(spec.model)) : backendOutcome(policy, CLAUDE_CODE_BACKEND);
			if (denied) throw new Error(spawnRefusal(denied));
			return claudeOnPi(spec);
		}).map((spec, index) => {
			// Nobody who reviews edits: its built-ins are named here, so a resume and a successor keep them.
			const reviews = request.team ? request.team.review !== undefined && request.team.members[index]?.duty !== "monitor" : spec.review !== undefined;
			return reviews ? { ...spec, tools: withoutEditing(spec.tools ?? pi.getActiveTools().filter((name) => BUILTIN_TOOLS.has(name))) } : spec;
		});
		// The parent's worker modes as they are now: a snapshot for this batch, which a later switch never
		// reaches. A resume takes them afresh too (the spec's raw systemPrompt never carries them).
		// Asked for again first, as at load: what workers get reads the plan and modes as they stand now
		// (the plan hand-off is read when a worker starts), and any plan id the objective or prompt names rides
		// on the question so the engine can attach that plan as reference only. Waited for before anything is checked:
		// Sova's engine asks a work's record what of a card of differences is handed over. With no one answering (a plain
		// pi terminal) the last announcement stands, as before.
		const namedIds = [...new Set([request.namedText, ...specs.flatMap((spec) => [spec.prompt, spec.systemPrompt])]
			.filter((text): text is string => typeof text === "string")
			.flatMap((text) => [...text.matchAll(/\bal_[1-9][0-9]*\b/g)].map((match) => match[0])))];
		let modesAsked: Promise<ModeWorkerEvent> | undefined;
		pi.events?.emit(MODE_WORKER_DISCOVER_EVENT, { version: 1, ...(namedIds.length > 0 ? { named: namedIds } : {}), reply: (event: Promise<ModeWorkerEvent>) => (modesAsked = event) });
		const modesNow = (modesAsked && parseModeWorkerEvent(await modesAsked)) ?? modeWorker;
		signal?.throwIfAborted();
		// A parent Sova holds to limits: what it may not ask for is refused before any of it is read or resolved.
		for (const spec of request.specs.map(withoutRetiredWeb)) {
			const refused = workerHost?.current()?.refuses?.(spec);
			if (refused) throw new Error(refused);
		}
		const total = specs.reduce((sum, s) => sum + (s.count ?? 1), 0);
		if (
			!Number.isInteger(total) ||
			total < 1 ||
			specs.some((s) => !Number.isInteger(s.count ?? 1) || (s.count ?? 1) < 1)
		) {
			throw new Error("Counts must be positive integers.");
		}
		// The one bound on a request (there is no per-request limit), checked before anything starts.
		const liveNow = live();
		if (liveNow.length + total > MAX_LIVE) throw new Error(runningLimitRefusal(request.need ?? { kind: "agents" }, total, liveNow));
		// Validate the whole batch before starting any child.
		const remote = remoteSessionFor(ctx);
		if (remote?.error) throw new Error(`This session's remote target "${remote.target}" could not be loaded (${remote.error}); a worker would have no tools. Fix the target first.`);
		if (remote && !remote.farCwd) throw new Error(`This session runs on remote target "${remote.target}" but its far working directory is not known yet (the target's preflight has not answered); retry in a few seconds, or /remote check.`);
		// Local sessions only: a remote session's tools run on the target (the extension reports it off there).
		const sandbox = !remote && sandboxState?.on ? sandboxState : undefined;
		// The session's tracked worktrees (worktrees extension), read from the branch itself so the
		// gate holds whether or not that extension is loaded (§chat.worktrees/workers).
		let worktreeSet: WorktreesActive | undefined;
		try { worktreeSet = remote ? undefined : restoreWorktrees(ctx.sessionManager.getBranch()); }
		catch { worktreeSet = undefined; }
		/**
		 * The role of the coordinator a team request's member answers to (§chat.alignment/worker-handoff),
		 * or undefined for the coordinator itself, for a monitor, for a chat's own worker, and for a team
		 * with no coordinator. The batch's own members name it; an addition reads the team's record.
		 */
		const holderOf = (team: BatchRequest["team"], member: TeamIdentity | undefined): string | undefined => {
			if (team === undefined || member === undefined || member.duty !== undefined) return undefined;
			return team.members.find((m) => m.duty === "coordinator")?.role ?? teams.routingCoordinator(team.teamId, () => true)?.role;
		};
		// Each spec's confinement, as agent_list names it (workerSandbox); none in a remote session.
		const sandboxNotes: (string | undefined)[] = [];
		const prepared = specs.map((spec, index) => {
			if (!spec.prompt.trim() && !request.team?.members[index]?.unbriefed) throw new Error("Task must not be blank.");
			// A team's monitor has no tools to follow them with; a worker on its worktree's own agent dir
			// gets spec from its mode slot (below), never twice.
			// Its agent dir is its worktree's, where the chat's servers, approvals and secrets aren't.
			if (spec.useWorktreeConfig && spec.mcpServers?.length) throw new Error(`${spec.name ?? spec.agentType ?? "This worker"} uses its worktree's own config, so it can't have MCP servers.`);
			const mcp = workerMcp(spec.mcpServers);
			const member = request.team?.members[index];
			const modes = member?.duty === "monitor" || spec.useWorktreeConfig ? undefined : modesNow;
			const modePrompt = modes?.prompt;
			// The plan this worker is handed (§chat.alignment/worker-handoff; §chat.alignment/coordinator-card): a chat's
			// own worker gets the shortened slice, a team's coordinator the whole card, and a coordinated team's member
			// one line naming its coordinator as the holder.
			const holder = holderOf(request.team, member);
			const card = member?.duty === "coordinator" ? modes?.coordinatorCard ?? modes?.card : modes?.card;
			const handout = card === undefined ? undefined : holder === undefined ? card : workerCardIsReferenceOnly(card) ? workerCardReferenceHeldText(holder) : workerCardHeldText(holder);
			// The plan it started from, for its row (§app.subagents-pane/worker-rows): only a worker given a card.
			const planGiven = holder === undefined ? modes?.plan : undefined;
			// The mode prompt already carries spec mode's whole worker block: the brief would repeat it.
			const specInPrompt = Boolean(modePrompt && modes?.minorModes.includes("spec"));
			const backendId = spec.backend ?? "pi";
			// Remote session: the worker's cwd is a FAR path; its local cwd is the placeholder that
			// stands for it (created if the spec names another far directory), which exists but is
			// empty — the worker never gets local file tools for it.
			const farCwd = remote ? remoteFarCwd(spec.cwd, remote.farCwd!) : undefined;
			const cwd = remote ? (farCwd === remote.farCwd ? ctx.cwd : placeholderDir(getAgentDir(), remote.target, farCwd!)) : resolvePath(spec.cwd ?? ctx.cwd, ctx.cwd);
			if (remote && cwd !== ctx.cwd) fs.mkdirSync(cwd, { recursive: true });
			let cwdStat: fs.Stats;
			try { cwdStat = fs.statSync(cwd); }
			catch (error) { throw new Error(`Cannot access working directory ${cwd}: ${(error as Error).message}`); }
			if (!cwdStat.isDirectory()) throw new Error(`Not a directory: ${cwd}`);
			const tree = remote ? undefined : treeOf(worktreeSet, cwd);
			if (spec.useWorktreeConfig && (backendId !== "pi" || !tree))
				throw new Error(backendId !== "pi" ? "useWorktreeConfig is for pi workers only." : `useWorktreeConfig needs a cwd inside an active worktree this session tracks; ${cwd} is not.`);
			// The one sandbox call (§chat.sandbox/workers): while on, or for a worker in a tracked worktree
			// (it then writes only there). Off and outside a worktree, nothing is asked: today's launch.
			// Fail closed: a state that cannot answer refuses the worker. The owner here only validates;
			// a confined worker asks again under its own id when it is created (below).
			let launch: WorkerLaunch = { kind: "none" };
			if (sandbox || tree) {
				if (!sandboxState?.workerLaunch) {
					throw new Error(sandbox
						? "This session's sandbox is on but gave no worker launch; a worker cannot start sandboxed."
						: `Cannot confine a worker to the worktree ${tree!.path}: ${sandboxState ? "this session's sandbox gave no scope for it" : "the sandbox extension is not loaded"}.`);
				}
				// A coordinated member's own note folder: the one place in the shared folder's teams/ it may write.
				const member = request.team?.members[index];
				const note = member && member.duty !== "monitor" && (member.coordinated || member.duty === "coordinator") ? memberNoteDir(request.team!.teamId, member.role) : undefined;
				if (note) try { fs.mkdirSync(note, { recursive: true, mode: 0o700 }); } catch { /* the sandbox's own refusal says what is missing */ }
				launch = sandboxState.workerLaunch({ cwd, ...(tree ? { root: tree.path } : {}), backend: backendId, owner: workerKey("check"), ...(note ? { note } : {}) });
				if (launch.kind === "refused") throw new Error(launch.reason);
				// Off (§chat.sandbox/states) is the one answer that leaves a worktree's worker unconfined; it
				// counts only from a parent that is not on and says so (an older sandbox never does).
				const unconfinedByOff = launch.kind === "none" && !sandbox && sandboxState.workers === "off";
				if (launch.kind === "none" && !unconfinedByOff) {
					throw new Error(tree
						? `Cannot confine a worker to the worktree ${tree.path}: this session's sandbox gave no scope for it.`
						: "This session's sandbox is on but gave no worker launch; a worker cannot start sandboxed.");
				}
				if (launch.kind === "confine" && backendId === "pi") throw new Error("This session's sandbox gave a pi worker no extension flags; it cannot start sandboxed.");
				if (launch.kind === "pi" && backendId !== "pi") throw new Error(`This session's sandbox gave the ${backendId} worker no confinement; it cannot start sandboxed.`);
			}
			if (!remote) sandboxNotes[index] = launch.kind === "none" ? "none" : sandbox ? `on${tree ? `, narrowed to ${tree.path}` : ""}` : `write-only to ${tree?.path ?? cwd}`;
			// Where a worker may start: the session's cwd or an active tracked worktree. Remote cwds are far paths, not checked.
			if (!remote) {
				const outside = worktreeCwdRefusal({ sessionCwd: ctx.cwd, cwd, set: worktreeSet });
				if (outside) throw new Error(outside);
			}
			// Started for a review: which draft, where, and its part. One resumed or taking over has its seat on its record already.
			const reviews = request.team ? request.team.review?.draft : spec.review;
			const part = reviews === undefined ? undefined : reviewDuty(member);
			let review: WorkerReview | undefined;
			if (reviews !== undefined && part !== undefined && !request.resume && request.succeeds === undefined) {
				const who = spec.name ?? "This worker";
				if (remote) throw new Error(`${who} can't review: this session runs on a remote target.`);
				if (!specOn) throw new Error(`${who} can't review: Spec is off in this chat.`);
				if (spec.fork || spec.useWorktreeConfig) throw new Error(`${who} can't review with ${spec.fork ? "fork" : "useWorktreeConfig"}: a reviewer starts fresh.`);
				review = { draft: reviews, root: (part === "coordinator" ? request.team?.review?.root : undefined) ?? reviewRoot(cwd, reviews, who), duty: part };
			}
			// What a remote session's pi worker carries: the remote extension with the flag.
			const flags = remote ? { target: remote.target, ...(remote.channelOff ? { "no-channel": true as const } : {}) } : undefined;
			if (backendId !== "pi") {
				const backend = backends.get(backendId);
				if (!backend) throw new Error(`Unknown or unavailable backend ${backendId}; load its extension first.`);
				// User policy first, before the backend's own validation: a disabled provider
				// or model is rejected whichever form the request names it in — including a
				// model-less spec, whose backend default is still that provider's model.
				const policy = readPolicy(options.policyFile);
				const denied = spec.model !== undefined ? policyOutcome(policy, backendId, spec.model) : backendOutcome(policy, backendId);
				if (denied) throw new Error(spawnRefusal(denied));
				backend.validate(spec, ctx);
				let prepared = backend.prepare?.({ ...spec, cwd }, ctx) ?? {};
				// Only pi workers can be confined or run a remote session's tools.
				if (launch.kind !== "none") {
					throw new Error(sandbox
						? `Backend ${backendId} cannot run workers while this session's sandbox is on.`
						: `Backend ${backendId} cannot run workers in a tracked worktree (only pi workers can be confined to it).`);
				}
				if (remote) throw new Error(`Backend ${backendId} cannot run workers of a remote session (only pi workers have remote tooling).`);
				// Last: the prompt the runner uses is this one.
				if (modePrompt || handout) prepared = { ...prepared, systemPrompt: [prepared.systemPrompt ?? spec.systemPrompt, modePrompt, handout].filter(Boolean).join("\n\n") };
				return { spec, cwd, model: spec.model, tools: spec.tools, systemPrompt: spec.systemPrompt, mcp,
					extensions: undefined, forkSession: undefined, backend, prepared, flags: undefined,
					givenModes: modePrompt ? givenModesOf(modes!) : [], plan: planGiven, landed: false, projectToolsFile: undefined,
					agreedRoot: specInPrompt ? specRootOf(cwd) : undefined, getsAgreed: specInPrompt, review, part };
			}
			if (spec.backendOptions !== undefined) throw new Error("backendOptions are not supported by the pi backend.");
			const definition = spec.agentType !== undefined ? loadDefinition(spec.agentType) : undefined;
			const model =
				spec.model ?? definition?.model ?? (ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : undefined);
			if (model !== undefined) {
				// User policy before the registry lookup: a disabled ref is rejected even when
				// it is stale (no longer in the registry), and the inherited parent model too.
				const denied = policyOutcome(readPolicy(options.policyFile), "pi", model);
				if (denied) throw new Error(spawnRefusal(denied));
				// A claude-code-cli model is registered by the child itself (claudeCodeProviderLoad), whatever this
				// session's registry holds; the runner refuses it there if the provider can't take it.
				const slash = model.indexOf("/");
				if (!rpcScopedModel(model) && (slash < 1 || !ctx.modelRegistry.find(model.slice(0, slash), model.slice(slash + 1)))) {
					throw new Error(`Unknown model ${model}; use agent_models to discover exact provider/model IDs from this session's registry.`);
				}
			}
			if (spec.tools?.some((t) => !BUILTIN_TOOLS.has(t)))
				throw new Error(`Only built-in child tools are supported: ${[...BUILTIN_TOOLS].join(", ")}`);
			const tools = spec.tools ?? pi.getActiveTools().filter((name) => BUILTIN_TOOLS.has(name));
			// Team members load the member tools (and nothing else from this package), then any
			// extensions the member was given, through the same user-facing source validation as agent_spawn.
			const given = spec.extensions?.map((source) => resolveExtensionSource(source, ctx.cwd));
			const own = request.team ? [MEMBER_EXTENSION, ...(given ?? [])] : given;
			// A claude-code-cli model: the provider's extension and switch, after the session's own
			// (remote sessions get both; the flags merge into the same argv).
			// A parent whose sandbox is on starts the worker under it, with the extension's own flags
			// (`--sandbox on`, which a worker cannot turn off, and the parent's scope); a spec that
			// names the extension itself does not load it twice.
			// Its worktree's own agent dir (§chat.worktrees/worktree-config). Under Sova (a worker host is announced)
			// a mode slot, which Sova's engine fills, in normal mode, with the spec minor mode while this session has it on;
			// in a plain pi terminal, no modes at all.
			const treeConfig = spec.useWorktreeConfig && tree ? worktreeConfig(tree.path, cwd, !!workerHost?.current()) : undefined;
			// Spec on: a code-writing worker gets the brief (below) and the census hook; a worktree-config worker
			// has them from its mode slot, and a remote one runs its tools elsewhere.
			const specWorker = specOn && !remote && !treeConfig && !part && writesCode(tools);
			// Its project modes' tools (PROJECT_TOOLS_WORKER_EXTENSION): the parent's copies, for a worker that has bash. One
			// without gets no tools, only the copies that name an owner, so it hears when that owner takes the mode away.
			const projectCopies = remote || treeConfig ? [] : tools.includes("bash") ? (modes?.projectModes ?? []) : (modes?.projectModes ?? []).filter((copy) => copy.owner).map((copy) => ({ ...copy, tools: [] }));
			const projectToolsFile = projectCopies.length > 0 ? writeWorkerToolsFile(agentDir(), projectCopies) : undefined;
			const sources = [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, ...(remote ? [REMOTE_EXTENSION] : []), ...(treeConfig?.modeExtension ? [treeConfig.modeExtension] : []), ...(specWorker ? [SPEC_WORKER_EXTENSION] : []), ...(projectToolsFile ? [PROJECT_TOOLS_WORKER_EXTENSION] : []), ...(own ?? [])];
			const modeFlags = treeConfig?.modeExtension ? { major: "normal", ...(specOn ? { minor: "spec" } : {}) } : undefined;
			// The sandbox's answer for a pi worker: its extension and flags (the parent's scope while on; in a
			// tracked worktree, narrowed to it, or write-only while off).
			const sandboxFlags = launch.kind === "pi" ? launch.flags : undefined;
			const sandboxPath = launch.kind === "pi" ? launch.extensionPath : undefined;
			const { extensions, flags: piFlags } = sandboxPath
				? claudeCodeProviderLoad(model, [...sources.filter((source) => !sameExtension(source, sandboxPath)), sandboxPath], { ...flags, ...modeFlags, ...sandboxFlags })
				: claudeCodeProviderLoad(model, sources, modeFlags ? { ...flags, ...modeFlags } : flags);
			let forkSession: string | undefined;
			if (spec.fork) {
				forkSession = ctx.sessionManager.getSessionFile();
				if (!forkSession || !fs.existsSync(forkSession))
					throw new Error("fork requires a persisted parent session; this session has no session file yet.");
			}
			return {
				spec,
				backend: undefined,
				prepared: undefined,
				cwd,
				model,
				tools,
				mcp,
				extensions,
				forkSession,
				systemPrompt: [definition?.systemPrompt, spec.systemPrompt, specWorker && !specInPrompt ? workerSpecBrief(SPEC_CORE_DIR) : undefined, modePrompt, handout].filter(Boolean).join("\n\n") || undefined,
				flags: piFlags,
				treeConfig,
				// A tree-config worker is started with spec as this session has it (modeFlags); older records say nothing.
				givenModes: treeConfig ? (treeConfig.modeExtension && specOn ? ["spec"] : []) : modePrompt ? givenModesOf(modes!) : [],
				// The plan it started from, when the chat handed it one (§chat.alignment/worker-handoff).
				plan: planGiven,
				// Its census (spec-worker.ts, or a tree-config worker's mode slot) writes what landed.
				landed: specOn && !remote && !part && writesCode(tools) && (!treeConfig || !!treeConfig.modeExtension),
				projectToolsFile,
				// Where its agreed list and promises are (agreed-handout.ts): a worker that gets the spec block, on this machine.
				agreedRoot: remote ? undefined : specRootOf(cwd),
				getsAgreed: !remote && member?.duty !== "monitor" && (specInPrompt || (specOn && !!treeConfig?.modeExtension)),
				review,
				part,
			};
		});
		// The server's own word on each review asked for, before anything starts or an id is taken.
		for (const { review } of prepared) {
			const why = review && await workerHost?.current()?.review?.(review);
			if (why) throw new Error(why);
		}
		signal?.throwIfAborted();
		const resuming = request.resume;
		if (resuming && (specs.length !== 1 || total !== 1)) throw new Error("A resume starts exactly one worker.");
		const groupId = resuming ? resuming.groupId : `run_${String(++groupCounter).padStart(2, "0")}`;
		// Reserve IDs durably before starting processes. Reload must never reuse an
		// ID still present in the conversation for an unrelated new worker.
		if (!resuming) pi.appendEntry("subagents-counters-v2", { agentCounter: counter + total, groupCounter });
		const label = resuming ? resuming.groupLabel : request.groupLabel ?? `run ${groupCounter} · ${specs[0]?.name ?? specs[0]?.agentType ?? "agents"}`;
		const group: AgentGroup = { id: groupId, label, createdAt: Date.now(), agents: [] };
		let committed = false;
		let abandoned = false;
		const earlySettled = new Set<Worker>();
		/** Report files this batch took: given back if it is rolled back. */
		const reports: string[] = [];
		let held: ReturnType<typeof heldIn> | undefined;
		try {
			for (const [index, { spec, cwd, model, tools, systemPrompt, mcp, extensions, forkSession, backend, prepared: backendPrepared, flags, treeConfig, givenModes, plan: planGiven, landed, projectToolsFile, agreedRoot, getsAgreed, review, part }] of prepared.entries()) {
				for (let i = 0; i < (spec.count ?? 1); i++) {
					const base = spec.name ?? spec.agentType ?? "agent";
					const id = resuming ? resuming.id : `ag_${String(++counter).padStart(2, "0")}`;
					const teamMember = request.team?.members[index];
					// A member's identity and private mailbox exist before its process
					// does. Pi children read the identity from their environment (member.ts).
					const memberVars = teamMember ? memberEnv(request.team!, teamMember, id) : undefined;
					// A worker on its worktree's agent dir: pi resolves everything there (never written to disk).
					const tooling = teamMember ? memberTooling(spec.backend ?? "pi") : "none";
					const baseEnv = treeConfig ? { ...memberVars, ...treeConfig.env } : tooling === "pi" ? memberVars : undefined;
					// Spec on: the worker's `agree` records this session's go-ahead (spec-agree.ts), relayed, never its own brief;
					// SPEC_AGREE_GIVEN marks it a worker (empty when there is no reference to give).
					const specEnv = specOn && !remote ? { ...(backendPrepared?.env as Record<string, string> | undefined), ...baseEnv, ...workerAgreeEnv(goAheadRef(ctx.sessionManager)) } : baseEnv;
					// A code-writing worker's census state, where its settle's landed line is read: its own file (named in its env).
					const landedFile = landed && !backend ? path.join(agentDir(), SPEC_HOOK_STATE, "landed", `${workerKey(id)}.json`) : undefined;
					if (landedFile) landedSources.set(id, { file: landedFile });
					else landedSources.delete(id);
					if (landedFile && !resuming) fs.rmSync(landedFile, { force: true });
					const landedEnv = landedFile ? { ...specEnv, [LANDED_FILE_ENV]: landedFile } : specEnv;
					const toolsEnv = projectToolsFile ? { ...landedEnv, [PROJECT_TOOLS_FILE_ENV]: projectToolsFile } : landedEnv;
					// Every worker, any backend, learns the chat's shared folder (shared-folder.ts); a
					// backend's own prepared env is kept under it, never replaced.
					const name = (spec.count ?? 1) > 1 ? `${base}-${i + 1}` : base;
					// The agreed list and its promises, as its work tree's drafts have them now; what it had before, for a
					// resume and a successor. A worker with none starts exactly as it would without this.
					const prior = !getsAgreed ? undefined : resuming ? readAgreedState(agreedFile(id)) : request.succeeds ? readAgreedState(agreedFile(request.succeeds)) : undefined;
					// A coordinator's list is in its members' work trees, wherever it runs itself.
					const divides = teamMember?.duty === "coordinator" ? request.team?.agreed : undefined;
					// Its part in a review: what it, or the one it takes over from, was started with.
					const reviewing = prior?.worker?.review ?? (part ? { duty: part, draft: (request.team?.review?.draft ?? spec.review)! } : undefined);
					const roots = review?.root ? [review.root] : reviewing && prior?.roots.length ? prior.roots : divides?.roots ?? (divides && prior?.roots.length ? prior.roots : agreedRoot === undefined ? [] : [agreedRoot]);
					const given = !getsAgreed || !roots.length ? undefined : startHandout({
						roots, ...(divides ? { only: divides.drafts } : {}), resumed: !!resuming,
						worker: { name: teamMember?.role ?? name, coordinator: teamMember?.duty === "coordinator", divides: divides !== undefined, ...(reviewing ? { review: reviewing } : {}), teamAsk: tooling === "pi", writes: writesCode(tools ?? [...BUILTIN_TOOLS]), unbriefed: teamMember?.unbriefed === true },
						brief: request.briefs?.[index] ?? spec.prompt, context: `${spec.prompt}\n${spec.systemPrompt ?? ""}`,
						prior,
					});
					// Kept with no list too: one written later reaches the worker with its next brief or instruction.
					if (given) writeAgreedState(agreedFile(id), given.state, true);
					if (given && !resuming) reports.push(...Object.values(given.state.drafts).flatMap((d) => (d.report ? [d.report] : [])));
					const standing = (own: string | undefined, ...more: (string | undefined)[]) => [own, given?.standing, ...more].filter(Boolean).join("\n\n") || undefined;
					const agreedEnv = given ? { [AGREED_STATE_ENV]: agreedFile(id) } : undefined;
					const env: Record<string, string> = { ...(backendPrepared?.env as Record<string, string> | undefined), ...toolsEnv, ...agreedEnv, [SHARED_DIR_ENV]: sharedFolder() };
					const runner = (backend?.create ?? createRunner)(
						{
							model,
							effort: spec.effort ?? (backend ? undefined : ctx.thinkingLevel),
							tools,
							systemPrompt: standing(systemPrompt),
							extensions,
							forkSession,
							...(mcp ? { mcp } : {}),
							...(review ? { review } : {}),
							...(request.succeeds === undefined ? {} : { succeeds: request.succeeds }),
							backendOptions: spec.backendOptions,
							...(flags ? { flags } : {}),
							...backendPrepared,
							// Another backend sends only the task, so its promises stand in its instructions.
							...(backend && given?.standing ? { systemPrompt: standing((backendPrepared as { systemPrompt?: string } | undefined)?.systemPrompt ?? spec.systemPrompt, given.brief) } : {}),
							...(!backend && given?.brief ? { afterTask: given.brief } : {}),
							backend: spec.backend ?? "pi",
							...(env ? { env } : {}),
							...(treeConfig ? { sessionDir: treeConfig.sessionDir } : {}),
							...(resuming ? { resume: { ...(resuming.sessionId ? { sessionId: resuming.sessionId } : {}), ...(resuming.sessionFile ? { sessionFile: resuming.sessionFile } : {}), ...(resuming.startedAt ? { startedAt: resuming.startedAt } : {}) } } : {}),
							id,
							groupId,
							name,
							task: spec.prompt,
							cwd,
							wake: spec.wake ?? true,
							...(teamMember?.unbriefed ? { unbriefed: true as const } : {}),
						},
						{
							onChange: () => { if (committed) scheduleRefresh(); },
							onSettled: (worker) => { if (committed) onSettled(worker); else if (!abandoned) earlySettled.add(worker); },
							onQuietSettled: (worker) => { if (committed) onQuietSettled(worker); },
							onExit,
						},
					);
					group.agents.push(runner);
					if (given?.handed.length) handedAtStart.set(runner, given.handed);
					// Only as it starts for the first time: a resumed worker and a successor keep the folder they had.
					else if (getsAgreed && !resuming && !request.succeeds && (held ??= heldIn(activeTrees(worktreeSet).map((t) => t.path))).length) missedAtStart.set(runner, held);
					workerModes.set(runner, givenModes);
					if (planGiven !== undefined) workerPlans.set(runner, { ...planGiven });
					if (sandboxNotes[index] !== undefined) workerSandbox.set(runner, sandboxNotes[index]!);
					// What resume needs to start it again: the raw spec (resolved again against the
					// session's state at resume time, like a spawn), with pi's inherited model written out.
					launches.set(runner, {
						backend: spec.backend ?? "pi",
						...(spec.cwd === undefined ? {} : { cwd: spec.cwd }),
						...(model === undefined ? {} : { model }),
						...(spec.effort === undefined ? {} : { effort: spec.effort }),
						...(spec.tools === undefined ? {} : { tools: [...spec.tools] }),
						...(spec.mcpServers === undefined ? {} : { mcpServers: [...spec.mcpServers] }),
						...(spec.systemPrompt === undefined ? {} : { systemPrompt: spec.systemPrompt }),
						...(spec.agentType === undefined ? {} : { agentType: spec.agentType }),
						...(spec.extensions === undefined ? {} : { extensions: [...spec.extensions] }),
						...(spec.backendOptions === undefined ? {} : { backendOptions: spec.backendOptions }),
						...(teamMember?.orchestrator ? { orchestrator: true } : {}),
						...(treeConfig ? { useWorktreeConfig: true } : {}),
					});
				}
			}
			request.beforeCommit?.(group);
		} catch (error) {
			abandoned = true;
			// No batch member is published until every factory returns. Suppress
			// constructor/cleanup callbacks. Ownership (live-cap slot, shutdown
			// disposal) ends only at confirmed termination, never because a kill
			// promise resolved early or the caller stopped waiting.
			for (const worker of group.agents) rollingBack.add(worker);
			// Only the report files this batch took beside the draft; nothing else in the draft is touched.
			for (const file of reports) fs.rmSync(file, { force: true });
			const cleanup = group.agents.map(async (worker) => {
				try { await worker.kill("spawn batch rolled back after factory failure"); }
				catch { await worker.dispose(); }
				await worker.whenClosed;
				if (worker.isFinished()) rollingBack.delete(worker);
				if (!shuttingDown) scheduleRefresh();
			});
			earlySettled.clear();
			refresh();
			// Bound the caller: cleanup keeps running in the background.
			let stopWaiting!: (reason: string) => void;
			const stopped = new Promise<string>((resolve) => { stopWaiting = resolve; });
			const timer = setTimeout(() => stopWaiting(`not confirmed within ${ROLLBACK_WAIT_MS / 1000}s`), ROLLBACK_WAIT_MS);
			const onAbort = () => stopWaiting("wait cancelled");
			signal?.addEventListener("abort", onAbort, { once: true });
			if (signal?.aborted) onAbort();
			const outcomes = await Promise.race([Promise.allSettled(cleanup), stopped]);
			clearTimeout(timer);
			signal?.removeEventListener("abort", onAbort);
			if (typeof outcomes === "string") {
				const pending = group.agents.filter((worker) => rollingBack.has(worker)).map((worker) => worker.id);
				throw new Error(`${String(error)}; rollback termination ${outcomes} for ${pending.join(", ") || "no workers"} (still owned: counted toward the live cap, stopped at shutdown).`, { cause: error });
			}
			const failures = outcomes.flatMap((outcome, i) => outcome.status === "rejected"
				? [`${group.agents[i]?.id}: ${String(outcome.reason)}`] : []);
			if (failures.length) throw new Error(`${String(error)}; rollback cleanup failed (still owned for shutdown): ${failures.join("; ")}`, { cause: error });
			throw error;
		}
		const existing = resuming && groups.find((g) => g.id === group.id);
		if (existing) existing.agents.push(...group.agents);
		else groups.push(group);
		agents.push(...group.agents);
		committed = true;
		// Team batches are one worker per member, in member order. Every worker of every
		// backend and transport gets its durable record; a resumed one once it is up.
		if (!resuming) group.agents.forEach((worker, i) => {
			const member = request.team?.members[i];
			registry.track(worker, member && { teamId: request.team!.teamId, role: member.role, ...(member.orchestrator ? { orchestrator: true } : {}) }, launches.get(worker), workerModes.get(worker), { plan: workerPlans.get(worker), idle: member?.unbriefed === true });
		});
		// Synchronous startup failures now have registered IDs; discarded batches
		// never wake the parent. Only replay callbacks for returned workers.
		for (const worker of earlySettled) onSettled(worker);
		earlySettled.clear();
		refresh();
		return group;
	};
	/** Assignments and the main thread's steers outlive a reload in the session (restoreHistory folds them back). */
	const persistAssignment = (data: AssignmentEntryData | undefined) => {
		if (!data) return;
		try {
			pi.appendEntry(ASSIGNMENT_ENTRY_TYPE, data);
		} catch {
			/* Memory still has it; only a reload would lose it. */
		}
	};
	/**
	 * Shared control path for tools and workspaces. Team members get a bounded
	 * action record; states never claim more than SteerResult says (accepted or
	 * queued, failed, or unknown when the caller stopped waiting).
	 */
	/**
	 * One serial lane per worker in front of every steer (§app.teams/inbox "Direct instructions"):
	 * deliveries wait their turn instead of meeting the worker's single-steer guard, a redirect goes
	 * ahead of queued ones (never the one in flight), and "still starting" is waited out while live.
	 */
	const lanes = new DeliveryLanes();
	const laneSteer = (a: Worker, message: string, mode: SteerMode | undefined, signal?: AbortSignal, instruction = false): Promise<SteerResult> =>
		lanes.run(a.id, async () => {
			if (signal?.aborted) return { ok: false, unknown: true, reason: "steering wait cancelled; delivery unknown — worker was not stopped; inspect status/transcript before retrying" } as SteerResult;
			// Its turn in the lane has come: the promises are added as the draft has them now, after what was delivered before.
			const file = instruction ? agreedFile(a.id) : undefined;
			const state = file ? readAgreedState(file) : undefined;
			const added = state ? steerHandout(state, message) : undefined;
			const text = added?.text ? `${message}\n\n${added.text}` : message;
			const taken = await steerUntilTaken(() => a.steer(text, signal, mode), () => !shuttingDown && !a.isFinished() && !a.isStopping?.(), { signal }) as SteerResult;
			// Only what was taken counts as given: a refused instruction is added to again when it is sent again.
			if (taken.ok && added && (added.text || state!.unbriefed)) writeAgreedState(file!, added.state);
			else if (!taken.ok && !taken.unknown) for (const report of added?.reports ?? []) fs.rmSync(report, { force: true });
			return taken.ok && added?.handed.length ? { ...taken, handed: handedLine(a.id, added.handed) } : taken;
		}, { jump: mode === "redirect" });
	/** Members whose first instruction was just accepted: the run in flight is the brief's, so their held items go out in it. */
	const briefingRuns = new Set<string>();
	/**
	 * The member's first instruction was accepted (§app.teams/briefing): it is briefed from now on, the
	 * fact is in the session, and the inbox items held while it waited are listed in this very turn.
	 */
	/**
	 * A waiting member's first instruction was accepted: it is briefed, and that message is recorded as its
	 * assignment, so the roster, a handover note and a successor carry it (§app.teams/briefing). When the
	 * chat was the one that started it, the routing coordinator is told what the chat said.
	 */
	const briefMember = (workerId: string, message: string, source: TeamActionSource): void => {
		if (!teams.isUnbriefed(workerId)) return;
		const from = source === "orchestrator" ? "coordinator" : "main";
		persistAssignment(teams.markBriefed(workerId, { text: message, from }));
		briefingRuns.add(workerId);
		wakes?.notify(workerId);
		if (from === "main") void tellCoordinatorOfChatStart(workerId, message);
		scheduleRefresh();
	};
	/**
	 * The chat may start a member too (its agent_steer before the coordinator's brief), and the coordinator
	 * is told what the chat said so it can continue from it instead of briefing over it.
	 */
	const tellCoordinatorOfChatStart = async (workerId: string, message: string): Promise<void> => {
		const info = teams.memberInfo(workerId);
		if (!info || info.member.duty) return;
		const routing = teams.routingCoordinator(info.team.id, isLiveWorker);
		if (!routing || routing.workerId === workerId) return;
		const text = [
			`[Team change from the main thread, ${info.team.id}: the chat started ${info.member.role} (${workerId})]`,
			"That message is its assignment and is recorded on the roster; continue from what the chat said instead of briefing over it.",
			"",
			message.trim(),
		].join("\n");
		const subject = `${info.member.role} was started by the chat`;
		const queued = queueItem(routing, { kind: "notice", from: MAIN_THREAD, body: text, subject });
		teams.settleAction(teams.recordAction(queued.ok ? queued.to.workerId : routing.workerId, "message", "system", subject), queued.ok ? "accepted-or-queued" : "failed", queued.ok ? undefined : queued.reason);
		scheduleRefresh();
	};
	const steerWorker = async (a: Worker, message: string, mode: SteerMode | undefined, signal: AbortSignal | undefined, source: TeamActionSource, kind?: TeamActionKind): Promise<SteerResult> => {
		const action = teams.recordAction(a.id, kind ?? mode ?? "steer", source, message);
		if (action) scheduleRefresh();
		try {
			// A handover's words are Sova's own; every other steer here is an instruction.
			const accepted = await laneSteer(a, message, mode, signal, kind !== "handover");
			if (accepted.ok) {
				teams.settleAction(action, "accepted-or-queued");
				// The main thread's steers are assignments too: the coordinator's roster lists them.
				if (source === "parent" || source === "user") persistAssignment(teams.recordOperatorSteer(a.id, message));
				// A direct instruction is the one thing that starts a member waiting for its brief: the
				// coordinator's team_steer, or the chat's agent_steer. A refusal above leaves it waiting.
				if (source === "orchestrator" || source === "parent" || source === "user") briefMember(a.id, message, source);
			}
			else teams.settleAction(action, signal?.aborted || accepted.unknown ? "unknown" : "failed", accepted.reason);
			return accepted;
		} catch (error) {
			teams.settleAction(action, signal?.aborted ? "unknown" : "failed", String(error));
			throw error;
		} finally {
			if (action) scheduleRefresh();
		}
	};
	/** Resolves when the worker's kill resolves; worker status stays authoritative. */
	const killWorker = async (a: Worker, reason: string, source: TeamActionSource, kind: TeamActionKind = "stop"): Promise<void> => {
		const action = teams.recordAction(a.id, kind, source, reason);
		try {
			await a.kill(reason);
			teams.settleAction(action, "accepted-or-queued");
		} catch (error) {
			teams.settleAction(action, "failed", String(error));
			throw error;
		} finally {
			if (action) scheduleRefresh();
		}
	};
	/**
	 * agent_kill by id or ids: each named worker is stopped as a single-id kill stops it, and reported (stopped,
	 * already finished, not running (restored), unknown, or failed to stop). One that can't be found or stopped never
	 * stops the others; the call fails only when none was stopped, already finished or not running, naming each with
	 * its reason as the result does (missedLines; a lone failure: its own error, as before). The result's details list
	 * a restored worker under notRunning, never alreadyFinished.
	 */
	const killByIds = async (ids: readonly string[], reason: string) => {
		const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).trim();
		const found: Worker[] = [];
		const unknown: { id: string; error: string }[] = [];
		const unknownErrors: unknown[] = [];
		for (const id of ids) {
			try {
				const a = findAgent(id);
				if (!found.includes(a)) found.push(a);
			} catch (error) {
				unknown.push({ id, error: message(error) });
				unknownErrors.push(error);
			}
		}
		/** The lines for the ids that failed to stop and the unknown ones, as the result and a failed call both write them. */
		const missedLines = (failed: readonly { id: string; error: string }[]): string[] => [...failed.map((f) => `${f.id} — failed to stop: ${f.error}`), ...unknown.map((u) => `${u.id} — unknown: ${u.error}`)];
		// Nothing stopped, already finished or not running: the call failed, each named with its reason.
		const fail = (failed: { id: string; error: string }[], failedErrors: unknown[]): never => {
			const lone = [...failedErrors, ...unknownErrors];
			if (lone.length === 1) throw lone[0] instanceof Error ? lone[0] : new Error(message(lone[0]));
			if (!lone.length) throw new Error("No subagent named: give id or a non-empty ids.");
			throw new Error(missedLines(failed).join("\n"));
		};
		if (!found.length) fail([], []);
		const finished = found.filter((a) => a.isFinished());
		const targets = found.filter((a) => !a.isFinished());
		const outcomes = await Promise.allSettled(targets.map((a) => killWorker(a, reason, "parent")));
		const failed: { id: string; error: string }[] = [];
		const failedErrors: unknown[] = [];
		const killed: Worker[] = [];
		targets.forEach((a, i) => {
			const o = outcomes[i]!;
			if (o.status === "fulfilled") killed.push(a);
			else { failed.push({ id: a.id, error: message(o.reason) }); failedErrors.push(o.reason); }
		});
		refresh();
		if (!killed.length && !finished.length) fail(failed, failedErrors);
		// A restored worker has no process but isn't over (it can be resumed): not running, never already finished.
		const restored = finished.filter((a) => a.status === "restored");
		const over = finished.filter((a) => a.status !== "restored");
		return result(
			[
				...killed.map((a) => `${a.id} (${a.name}) — ${a.status}`),
				...finished.map((a) => `${a.id} (${a.name}) — ${a.status === "restored" ? "not running (restored)" : `already finished (${a.status})`}`),
				...missedLines(failed),
			].join("\n"),
			{
				killed: killed.map((a) => a.id),
				...(over.length ? { alreadyFinished: over.map((a) => a.id) } : {}),
				...(restored.length ? { notRunning: restored.map((a) => a.id) } : {}),
				...(failed.length ? { failed } : {}),
				...(unknown.length ? { unknown } : {}),
			},
		);
	};
	/**
	 * Release a member's team seat: persist the eject op first, then mark it. The one
	 * path for every eject; `source` records who asked.
	 */
	const ejectMember = (teamId: string, workerId: string, source: TeamActionSource): number => {
		const at = Date.now();
		pi.appendEntry(TEAM_ENTRY_TYPE, teams.ejectEntry(teamId, workerId, at));
		teams.commitEject(teamId, workerId, at, source);
		scheduleRefresh();
		return at;
	};
	/** An ended member a handover leaves behind releases its seat on its own (source "system"); once only. */
	const autoEject = (teamId: string, workerId: string) => {
		if (shuttingDown || teams.ejectedAt(workerId) !== undefined || teams.teamOf(workerId) !== teamId) return;
		ejectMember(teamId, workerId, "system");
	};
	// ── Coordinated teams (team-defaults.json) ──────────────────────────────
	// A team created while the file is valid gets a coordinator (and a monitor). Every other
	// member reports to the routing coordinator, never to the parent; the coordinator alone
	// reaches the parent (its completions, team_report, team_ask). The monitor's wake_nudge
	// timers and pending handovers live here, in the parent: members cannot start their own turns.
	const isLiveWorker = (workerId: string): boolean => {
		const w = agents.find((a) => a.id === workerId);
		return Boolean(w && !w.isFinished() && !w.isStopping?.());
	};
	/** Whether any member of the team other than `except` (and the monitor) is working now. */
	const teamWorking = (teamId: string, except: string): boolean =>
		teamViews().find((t) => t.id === teamId)?.members.some((m) => m.workerId !== except && m.duty !== "monitor" && m.state === "working") ?? false;
	type CompletionRoute = { kind: "parent"; wake: boolean } | { kind: "coordinator"; to: PersistedMember } | { kind: "drop" };
	const completionRoute = (a: Worker, failed: boolean): CompletionRoute => {
		const killed = a.status === "killed";
		const info = teams.memberInfo(a.id);
		if (!info?.team.coordination) return { kind: "parent", wake: a.wake && !killed };
		const routing = teams.routingCoordinator(info.team.id, isLiveWorker);
		if (routing?.workerId === a.id || (info.member.duty === "coordinator" && !routing)) {
			// The coordinator wakes the parent only once no teammate is working.
			return { kind: "parent", wake: a.wake && !killed && !teamWorking(info.team.id, a.id) };
		}
		if (killed) return { kind: "drop" };
		// The monitor settles after every check; only a failure is worth telling anyone.
		if (info.member.duty === "monitor" && !failed) return { kind: "drop" };
		if (routing) return { kind: "coordinator", to: routing };
		// No live coordinator: the parent hears it, and is woken, so the team is never orphaned.
		return { kind: "parent", wake: true };
	};
	/**
	 * A routed completion: the parent's summary, cut like the completion message, as a `report` item
	 * for the coordinator (urgent when the task failed). Stored, so never lost; a coordinator that
	 * ended with no live successor meanwhile leaves it to the parent, which is woken.
	 */
	const deliverCompletion = async (to: PersistedMember, a: Worker, verb: string): Promise<void> => {
		const info = teams.memberInfo(a.id);
		if (!info) return;
		let text = answerSummary(a);
		if (text.length <= WAKE_PREVIEW_CHARS) text = withLanded(a, text);
		else {
			let where = "";
			try {
				where = ` Whole answer: ${writeSnapshot("pi-subagents-report-", `${a.id}-final-answer.md`, a.finalOutput() || text)}.`;
			} catch {
				/* The preview still goes out. */
			}
			text = `${withLanded(a, text.slice(0, WAKE_PREVIEW_CHARS))}\n[Cut at ${count(WAKE_PREVIEW_CHARS)} of ${count(text.length)} chars.${where} Ask ${info.member.role} with team_msg for more.]`;
		}
		const left = leftOpenLine(a.id);
		const body = [
			`[Team report from ${info.member.role} (${a.id}), ${info.team.id}: ${verb} — routed to you as coordinator]`,
			text,
			...(left ? [left] : []),
		].join("\n");
		const first = a.finalOutput().split("\n").find((l) => l.trim())?.trim();
		const subject = `${verb}: ${first || "no final answer"}`;
		const queued = queueItem(to, { kind: "report", body, subject, from: partyOf(info.member), urgent: verb === "failed" });
		teams.settleAction(
			teams.recordAction(queued.ok ? queued.to.workerId : to.workerId, "report", "member", queued.ok ? `${queued.item.id}: ${subject}` : subject),
			queued.ok ? "accepted-or-queued" : "failed", queued.ok ? undefined : queued.reason,
		);
		scheduleRefresh();
		if (queued.ok) return;
		// Nobody on the team can take it: the parent hears it, woken, so the report is never lost.
		sendCompletion(`${body}\n[Routed to the main chat: ${queued.reason}]`, true);
	};
	const appendTeamEvent = (teamId: string, kind: "handover" | "retire" | "wrap-up" | "pause" | "resume", member: { workerId: string; role: string }, detail?: string) => {
		try {
			pi.appendEntry(TEAM_EVENT_ENTRY_TYPE, { version: 1, teamId, kind, workerId: member.workerId, role: member.role, at: Date.now(), ...(detail ? { detail: detail.slice(0, 500) } : {}) });
		} catch {
			/* The action row is still recorded; the durable copy is best effort. */
		}
	};
	/**
	 * A delivered wrap-up notice as a durable event, one per member told to wrap up. The monitor also
	 * tells the coordinator about each such member; the coordinator is itself the member told only
	 * when its own context is over the threshold (read now).
	 */
	const recordWrapUps = (teamId: string, targets: readonly PersistedMember[], outcomes: readonly { workerId: string; ok: boolean }[]) => {
		const routing = teams.routingCoordinator(teamId, isLiveWorker)?.workerId;
		const threshold = teamDefaultsNow().value.monitor.contextPct;
		for (const target of targets) {
			if (!outcomes.find((o) => o.workerId === target.workerId)?.ok) continue;
			const worker = agents.find((a) => a.id === target.workerId);
			const tokens = amount(worker?.usage?.contextTokens);
			const window = contextWindowOf(worker, target);
			const pct = contextPct(tokens, window);
			if (target.workerId === routing && (pct === undefined || pct < threshold)) continue;
			appendTeamEvent(teamId, "wrap-up", target, contextShare(tokens, window));
		}
	};
	/** The window of the model a worker was spawned with (a Claude model: claudeContextWindow, `[1m]` or natively 1M; pi: the registry). */
	const contextWindowOf = (a: Worker | undefined, member: { backend: string; model?: string }): number | undefined => {
		const model = (a && launches.get(a)?.model) ?? member.model ?? a?.model;
		// A claude-code member: a native one (recorded before claude-code workers became pi workers) or a
		// pi worker on the Claude Code provider, which the parent's registry may not list.
		if (member.backend === "claude-code" || model?.startsWith("claude-code-cli/")) return claudeContextWindow(model ?? "");
		if (member.backend !== "pi" || !model) return undefined;
		const slash = model.indexOf("/");
		if (slash < 1) return undefined;
		try {
			const window = (activeCtx?.modelRegistry.find(model.slice(0, slash), model.slice(slash + 1)) as { contextWindow?: unknown } | undefined)?.contextWindow;
			return typeof window === "number" && window > 0 ? window : undefined;
		} catch {
			return undefined;
		}
	};
	const memberContext = (m: { workerId: string; backend: string; model?: string }): string => {
		const a = agents.find((w) => w.id === m.workerId);
		return contextText(amount(a?.usage?.contextTokens), contextWindowOf(a, m));
	};
	/** The usage providers a team's members spend from (by the model each was launched with). */
	const teamProviders = (t: TeamView): UsageProvider[] => t.members.flatMap((x) => {
		const w = agents.find((a) => a.id === x.workerId);
		const provider = usageProviderOf(x.backend, (w && launches.get(w)?.model) ?? x.model);
		return provider ? [provider] : [];
	});
	/** For each of a team's providers that no login can use now, the windows of the login that frees soonest. */
	const pausingWindows = (teamId: string): UsageWindow[] => {
		const usage = teamDefaultsNow().value.monitor.usage;
		const t = teamViews().find((v) => v.id === teamId);
		if (!usage.enabled || !t) return [];
		const cache = readUsageCache();
		return [...new Set(teamProviders(t))].flatMap((p) => blockingWindows(cache, p, usage.pausePct));
	};
	/** Why a monitor's resume notice is refused now (N9), if it is: the pausing window's reset plus the margin has not passed. */
	const resumeNoticeRefusal = (teamId: string, now = Date.now()): string | undefined => {
		const held = pauseHolds.get(teamId);
		if (!held?.length) return undefined;
		const margin = teamDefaultsNow().value.monitor.usage.resumeMarginMinutes;
		const last = held.reduce((a, w) => (Date.parse(w.resetsAt!) > Date.parse(a.resetsAt!) ? w : a));
		const from = Date.parse(last.resetsAt!) + margin * 60_000;
		if (now >= from) return undefined;
		return `Resume refused: ${last.provider} ${last.label}${last.login && last.login !== "default" ? ` [${last.login}]` : ""} paused this team and resets at ${last.resetsAt}; resume is allowed from ${new Date(from).toISOString()} (the reset plus ${margin} min), in ${fmtDur(from - now)}. Schedule wake_nudge at that time and end your turn.`;
	};
	const readUsageCache = (): UsageCacheLike | undefined => {
		try {
			const value = JSON.parse(fs.readFileSync(path.join(agentDir(), "cache", "usage-status.json"), "utf8"));
			return value && typeof value === "object" ? value as UsageCacheLike : undefined;
		} catch {
			return undefined;
		}
	};
	// ── Runtime fallback (§teams.defaults/runtime-fallback) ─────────────────
	// A (backend, model) whose turn ran out of usage (usageOut, never a streak of other failures) is
	// "out" for an hour: every tuple check treats it as refused. Persisted as subagents-dead-tuple-v1
	// entries, replayed at session_start. A team whose duty switched (for any reason) stays on its
	// fallback: teamFellBack, scoped to that team.
	/** By tupleKey. */
	const deadTuples = new Map<string, { reason: string; at: number }>();
	/** `<teamId>|<duty>` → the primary's tupleKey: that team's duty moved to its fallback and stays there. */
	const teamFellBack = new Map<string, string>();
	/** Failed turns in a row, by standing member. */
	const failStreaks = new Map<string, number>();
	/** Standing members already switched, stopped or reported (one failover per member). */
	const failedOver = new Set<string>();
	/** Standing members a failover is stopping: their own settles go nowhere. */
	const failingOver = new Set<string>();
	/** One key per model whichever backend names it: a Claude Code tuple as the pi worker it runs as. */
	const tupleKey = (backend: string, model: string | undefined): string | undefined => {
		if (!model) return undefined;
		if (backend === CLAUDE_CODE_BACKEND) {
			try {
				return `pi|${claudeOnPi({ backend, model, effort: "medium" }).model}`;
			} catch {
				return `${backend}|${model}`;
			}
		}
		return `${backend}|${model}`;
	};
	const deadDenial = (t: { backend: string; model: string }, now = Date.now()): string | undefined => {
		const key = tupleKey(t.backend, t.model);
		const mark = key ? deadTuples.get(key) : undefined;
		if (!mark || now - mark.at >= DEAD_TUPLE_MS || now < mark.at - 60_000) return undefined;
		return `it ran out at runtime ${fmtDur(Math.max(0, now - mark.at))} ago (${mark.reason}); it is tried again from ${new Date(mark.at + DEAD_TUPLE_MS).toISOString()}`;
	};
	/** Mark a model out (and, on a switch, the team's duty as moved): in memory and as a session entry. */
	const markOut = (backend: string, model: string, reason: string, team?: { teamId: string; duty: MemberDuty; primaryKey: string }) => {
		const key = tupleKey(backend, model);
		if (!key) return;
		const at = Date.now();
		const why = reason.slice(0, 500);
		deadTuples.set(key, { reason: why, at });
		if (team) teamFellBack.set(`${team.teamId}|${team.duty}`, team.primaryKey);
		try {
			pi.appendEntry(DEAD_TUPLE_ENTRY_TYPE, { version: 1, backend, model, reason: why, at, ...(team ? { teamId: team.teamId, duty: team.duty } : {}) });
		} catch {
			/* Kept in memory; a reload forgets it. */
		}
	};
	/** The marks a session recorded, newest per model; a team's switched duties. */
	const restoreDeadTuples = (entries: readonly unknown[]) => {
		deadTuples.clear();
		teamFellBack.clear();
		for (const raw of entries) {
			const e = raw as { type?: unknown; customType?: unknown; data?: unknown };
			if (e?.type !== "custom" || e.customType !== DEAD_TUPLE_ENTRY_TYPE) continue;
			const d = e.data as { version?: unknown; backend?: unknown; model?: unknown; reason?: unknown; at?: unknown; teamId?: unknown; duty?: unknown } | null;
			if (!d || d.version !== 1 || typeof d.backend !== "string" || typeof d.model !== "string" || typeof d.at !== "number" || !Number.isFinite(d.at)) continue;
			const key = tupleKey(d.backend, d.model);
			if (!key) continue;
			const was = deadTuples.get(key);
			if (!was || was.at <= d.at) deadTuples.set(key, { reason: typeof d.reason === "string" ? d.reason.slice(0, 500) : "out of usage", at: d.at });
			if (typeof d.teamId === "string" && (d.duty === "coordinator" || d.duty === "monitor")) teamFellBack.set(`${d.teamId}|${d.duty}`, key);
		}
		// A team's own switch (any reason, a streak included) is read back from its handover event:
		// "successor <role> (<ag_NN>) on <b>/<m>; fallback: primary <backend>/<model>[/<effort>] <reason>".
		for (const raw of entries) {
			const e = raw as { type?: unknown; customType?: unknown; data?: unknown };
			if (e?.type !== "custom" || e.customType !== TEAM_EVENT_ENTRY_TYPE) continue;
			const d = e.data as { kind?: unknown; teamId?: unknown; workerId?: unknown; detail?: unknown } | null;
			if (d?.kind !== "handover" || typeof d.teamId !== "string" || typeof d.workerId !== "string" || typeof d.detail !== "string") continue;
			const tuple = /; fallback: primary (\S+) /.exec(d.detail)?.[1];
			const parts = tuple?.split("/") ?? [];
			if (parts.length < 2) continue;
			if (parts.length > 2 && TUPLE_EFFORTS.has(parts[parts.length - 1]!)) parts.pop();
			const key = tupleKey(parts[0]!, parts.slice(1).join("/"));
			let duty: MemberDuty | undefined;
			try {
				duty = teams.find(d.teamId).members.find((m) => m.workerId === d.workerId)?.duty;
			} catch {
				duty = undefined;
			}
			if (key && duty) teamFellBack.set(`${d.teamId}|${duty}`, key);
		}
	};
	/** The model a member runs on, as a tupleKey. */
	const runningKey = (a: Worker, m: PersistedMember): string | undefined => {
		const model = launches.get(a)?.model ?? m.model ?? a.model;
		return tupleKey(model?.startsWith("claude-code-cli/") ? "pi" : m.backend, model);
	};
	/** Why a team's duty skips its primary for good: it moved to the fallback during this team. */
	const fellBackDenial = (teamId: string, duty: MemberDuty, primary: WorkerTuple): string | undefined =>
		teamFellBack.get(`${teamId}|${duty}`) === tupleKey(primary.backend, primary.model) ? `this team's ${duty} moved to its fallback when this primary failed, and stays on it` : undefined;
	/**
	 * Why a team-defaults tuple cannot start here, by the checks spawnBatch applies; undefined when it can. `off`: the
	 * user's model settings refuse it, and `why` then names no model (agentDenial): the team texts an agent reads never
	 * name a turned-off model, so a turned-off fallback reads as none and a turned-off primary by its rule alone.
	 */
	const tupleCheck = (ctx: ExtensionContext, t: WorkerTuple): { why: string; off: boolean; outcome?: PolicyOutcome } | undefined => {
		const dead = deadDenial(t);
		if (dead) return { why: dead, off: false };
		const policy = readPolicy(options.policyFile);
		const off = (outcome: PolicyOutcome | null) => (outcome ? { why: agentDenial(outcome), off: true, outcome } : undefined);
		const failed = (error: unknown) => ({ why: error instanceof Error ? error.message : String(error), off: false });
		if (t.backend === CLAUDE_CODE_BACKEND) {
			const denied = off(policyOutcome(policy, CLAUDE_CODE_BACKEND, claudeBareId(t.model)));
			if (denied) return denied;
			try {
				const asPi = claudeOnPi({ backend: t.backend, model: t.model, ...(t.effort ? { effort: t.effort } : {}) });
				return off(policyOutcome(policy, "pi", asPi.model!));
			} catch (error) {
				return failed(error);
			}
		}
		if (t.backend !== "pi") {
			const backend = backends.get(t.backend);
			if (!backend) return { why: `backend ${t.backend} is not loaded`, off: false };
			const denied = off(policyOutcome(policy, t.backend, t.model));
			if (denied) return denied;
			try {
				backend.validate({ prompt: "(team defaults check)", backend: t.backend, model: t.model, ...(t.effort ? { effort: t.effort } : {}) } as Spec, ctx);
			} catch (error) {
				return failed(error);
			}
			return undefined;
		}
		const denied = off(policyOutcome(policy, "pi", t.model));
		if (denied) return denied;
		const slash = t.model.indexOf("/");
		if (slash < 1 || !ctx.modelRegistry.find(t.model.slice(0, slash), t.model.slice(slash + 1))) return { why: `unknown model ${t.model} in this session's registry`, off: false };
		return undefined;
	};
	const tupleText = (t: WorkerTuple) => `${t.backend}/${t.model}${t.effort ? `/${t.effort}` : ""}`;
	/**
	 * A standing role's tuple: the primary, else the fallback, else the chat's own model (also what
	 * `chatsOwn` settings name for both). The chat's own model refused too → refused as a member on it would be.
	 */
	const pickTuple = (ctx: ExtensionContext, duty: MemberDuty, role: string, primary: WorkerTuple, fallback: WorkerTuple | null, chatsOwn: boolean, primaryDenied?: string): { tuple: WorkerTuple; line: string } => {
		const own = (why: string): { tuple: WorkerTuple; line: string } => {
			const chat = chatTuple(ctx);
			if (!chat) throw new Error(`Team not created: this chat has no model for its ${duty} (${role}) to run on (${why}).`);
			const denied = tupleCheck(ctx, chat);
			// Refused as a member on that model would be: the spawn refusal (spawnBatch's), look-it-up-again rule and all.
			if (denied?.outcome) throw new Error(spawnRefusal(denied.outcome));
			if (denied) throw new Error(denied.why);
			return { tuple: chat, line: `Sova added the ${duty} "${role}" on ${tupleText(chat)} (this chat's own model; ${why}).` };
		};
		if (chatsOwn) return own("the settings name no model for it");
		const first = primaryDenied !== undefined ? { why: primaryDenied, off: false } : tupleCheck(ctx, primary);
		if (!first) return { tuple: primary, line: `Sova added the ${duty} "${role}" on ${tupleText(primary)} (primary).` };
		const second = fallback ? tupleCheck(ctx, fallback) : undefined;
		if (fallback && !second) return { tuple: fallback, line: `Sova added the ${duty} "${role}" on ${tupleText(fallback)} (fallback; ${first.off ? `its primary is ${first.why}` : `primary ${tupleText(primary)} refused: ${first.why}`}).` };
		const primaryPart = first.off ? `its primary is ${first.why}` : `primary ${tupleText(primary)}: ${first.why}`;
		return own(`${primaryPart}; fallback${!fallback || second!.off ? ": no fallback is configured" : ` ${tupleText(fallback)}: ${second!.why}`}`);
	};

	/** A kind's route as a worker tuple. */
	const choiceTuple = (c: WorkerChoice): WorkerTuple => ({ backend: c.backend, model: c.model, ...(c.effort ? { effort: c.effort as WorkerTuple["effort"] } : {}) });
	/**
	 * A work kind's tuple under the chat's profile: its primary, else its fallback (each by
	 * tupleCheck: model settings, availability, an out-of-usage mark); never the chat's own model.
	 */
	const routeKind = (ctx: ExtensionContext, kind: DelegateProfileId, delegate: NonNullable<ResolvedSubagents["delegate"]>):
		| { tuple: WorkerTuple; how: string }
		| { denied: string } => {
		const route = delegate.profiles[kind];
		const primary = choiceTuple(route.primary);
		// A denial is a sentence of its own; spliced into a line it loses its final period.
		const clause = (why: string | undefined) => why?.replace(/\.\s*$/, "");
		// A turned-off model is never named (tupleCheck): a turned-off primary reads by its rule, a turned-off fallback as none.
		const first = tupleCheck(ctx, primary);
		if (!first) return { tuple: primary, how: "primary" };
		const fallback = route.fallback ? choiceTuple(route.fallback) : null;
		const second = fallback ? tupleCheck(ctx, fallback) : undefined;
		if (fallback && !second) return { tuple: fallback, how: `fallback; ${first.off ? `its primary is ${first.why}` : `primary ${tupleText(primary)} can't run: ${clause(first.why)}`}` };
		const primaryPart = first.off ? `its primary is ${first.why}` : `primary ${tupleText(primary)}: ${clause(first.why)}`;
		return { denied: `${primaryPart}; fallback${!fallback || second!.off ? ": no fallback is set" : ` ${tupleText(fallback)}: ${clause(second!.why)}`}` };
	};
	/**
	 * Route the members the chat named (create/add), most specific first: a model named for the member;
	 * then its kind, on that kind's model and effort from the chat's profile (fallback when it can't
	 * run; neither → refused, the chat asks the user); then the team's defaults.model for members on
	 * its backend. A member effort alone overrides only the effort; a member backend contradicting its
	 * kind's route is refused. With no helper profile nothing routes. Mutates `members` (the explicit choices stay
	 * in modelOverride, so a successor re-routes by kind); returns one line per member. Throws before
	 * anything starts.
	 */
	const routeMembers = (
		ctx: ExtensionContext,
		members: TeamMemberInput[],
		call: { backend?: string; model?: string; effort?: string } | undefined,
		resolved: ResolvedSubagents,
		refused: string,
	): string[] => {
		const callBackend = call?.backend ?? "pi";
		const lines: string[] = [];
		const named = members.filter((m) => !m.duty);
		named.forEach((m, i) => {
			const label = m.kind ? DELEGATE_PROFILE_INFO[m.kind].label : undefined;
			const own = m.backend ?? callBackend;
			if (!resolved.delegate) {
				const on = m.model !== undefined ? `${own}/${m.model} (the model named for it)` : own === callBackend && call?.model !== undefined ? `${own}/${call.model} (the team's defaults.model)` : "this chat's own model";
				lines.push(`${m.role}${label ? ` (${label})` : ""}: no profile routes it (this chat has no helper profile); on ${on}.`);
				return;
			}
			if (m.model !== undefined) {
				lines.push(`${m.role}${label ? ` (${label})` : ""}: on ${own}/${m.model}${m.effort ? `/${m.effort}` : ""} (the model named for it).`);
				return;
			}
			if (!m.kind) {
				// refuseUnrouted let it through: the team's defaults.model covers it.
				lines.push(`${m.role}: on ${own}/${call?.model} (the team's defaults.model).`);
				return;
			}
			const r = routeKind(ctx, m.kind, resolved.delegate);
			if ("denied" in r)
				throw new Error(`${refused}: ${m.role}'s kind ${label} can't run here (${r.denied}). Ask the user which model to use for it, then name that model on the member.`);
			if (m.backend !== undefined && m.backend !== r.tuple.backend)
				throw new Error(`${refused}: members[${i}] (${m.role}) names backend ${m.backend}, but its kind ${label} runs on ${tupleText(r.tuple)}. Leave backend out, or name a model for it.`);
			m.modelOverride = {
				...(m.backend !== undefined ? { backend: m.backend } : {}),
				...(m.effort !== undefined ? { effort: m.effort } : {}),
			};
			const effortNamed = m.effort !== undefined;
			m.backend = r.tuple.backend;
			m.model = r.tuple.model;
			m.kindRouted = true;
			if (!effortNamed && r.tuple.effort) m.effort = r.tuple.effort;
			lines.push(`${m.role}: ${label} on ${m.backend}/${m.model}${m.effort ? `/${m.effort}` : ""} (${r.how}${effortNamed ? "; effort named for it" : ""}; subagent profile "${resolved.name}").`);
		});
		return lines;
	};
	/** A member's prompt with its kind's no-edit line, for the kinds that never edit. */
	const withNoEdit = (members: TeamMemberInput[]): void => {
		for (const m of members) {
			const line = m.duty ? undefined : noEditLine(m.kind);
			if (!line) continue;
			// A role-only member has no task to append it to: its kind's line is part of its standing
			// instructions, composed with its role (teams.ts composeMemberStanding).
			if (typeof m.prompt !== "string" || !m.prompt.trim()) continue;
			m.assignment ??= m.prompt;
			m.prompt = `${m.prompt}\n\n${line}`;
		}
	};

	const coordinationTimer = (fn: () => void, ms: number): ReturnType<typeof setTimeout> => {
		if (options.setTimer) return options.setTimer(fn, ms);
		const timer = setTimeout(fn, ms);
		timer.unref?.();
		return timer;
	};
	// wake_nudge for the monitor: the wake-nudge extension's bounds, held here.
	// An idle team costs nothing: a nudge that comes due while no other member is working (and the
	// team is not paused awaiting a resume) is held, not delivered, and goes out at the first
	// refresh that sees a teammate working again (every worker state change and every accepted
	// steer schedules one). A paused team's nudges always fire: the resume check must run.
	/** `timer`: none once it came due (held). */
	interface PendingNudge { id: string; reason: string; fireAt: number; createdAt: number; timer?: ReturnType<typeof setTimeout>; firing?: boolean; tries?: number }
	interface NudgeState { seq: number; idleFires: number; active: Map<string, PendingNudge>; held?: PendingNudge }
	const nudges = new Map<string, NudgeState>();
	/** Teams whose monitor sent "pause" and not yet "resume". */
	const pausedTeams = new Set<string>();
	/**
	 * N9: the usage windows that blocked a provider (no login with headroom; see blockingWindows)
	 * when a team's monitor paused it, by team. A resume notice is refused until the latest of their resets plus the resume margin
	 * (read at the resume) has passed. In memory only: a pause restored after a reload has no hold.
	 */
	const pauseHolds = new Map<string, UsageWindow[]>();
	const nudgeState = (workerId: string) => {
		let state = nudges.get(workerId);
		if (!state) nudges.set(workerId, (state = { seq: 0, idleFires: 0, active: new Map() }));
		return state;
	};
	// Kept in the mailbox (nudges.json) on every change, and re-armed by the next manager with their
	// held state: a parent's reload or restart never drops a monitor's scheduled wakes.
	const nudgesFile = () => (mailboxRoot ? path.join(mailboxRoot, "nudges.json") : undefined);
	const plainNudge = ({ timer: _t, firing: _f, tries: _n, ...n }: PendingNudge) => n;
	/** This parent's wake store: a due nudge brings it back (a held one doesn't). */
	const parentWakeStore = () => wakeStoreOf(activeCtx?.sessionManager.getSessionId?.(), activeCtx?.sessionManager.getSessionFile?.());
	const publishTeamWakes = () => {
		const store = parentWakeStore();
		if (!store) return;
		const items: { id: string; at: number }[] = [];
		for (const [workerId, state] of nudges) for (const n of state.active.values()) items.push({ id: `${workerId}:${n.id}`, at: n.fireAt });
		try {
			publishWakes(store, "team", items);
		} catch {
			/* nudges.json still holds them; the next change writes again. */
		}
	};
	const saveNudges = () => {
		const file = nudgesFile();
		if (!file || shuttingDown) return;
		publishTeamWakes();
		const out: Record<string, { seq: number; idleFires: number; active: ReturnType<typeof plainNudge>[]; held?: ReturnType<typeof plainNudge> }> = {};
		for (const [workerId, state] of nudges) {
			out[workerId] = { seq: state.seq, idleFires: state.idleFires, active: [...state.active.values()].map(plainNudge), ...(state.held ? { held: plainNudge(state.held) } : {}) };
		}
		try {
			fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(out)}\n`, { mode: 0o600 });
			fs.renameSync(`${file}.tmp`, file);
		} catch {
			/* Kept in memory; the next change writes again. */
		}
	};
	const loadNudges = () => {
		const file = nudgesFile();
		if (!file) return;
		let saved: Record<string, { seq?: unknown; idleFires?: unknown; active?: unknown; held?: unknown }>;
		try {
			saved = JSON.parse(fs.readFileSync(file, "utf8"));
		} catch {
			return;
		}
		const nudgeOf = (v: unknown): PendingNudge | undefined => {
			const n = v as Partial<PendingNudge> | null;
			return n && typeof n.id === "string" && typeof n.fireAt === "number" ? { id: n.id, reason: typeof n.reason === "string" ? n.reason : "", fireAt: n.fireAt, createdAt: typeof n.createdAt === "number" ? n.createdAt : n.fireAt } : undefined;
		};
		const store = parentWakeStore();
		const cancelled = store ? wakesCancelledBefore(store.dir, store.sessionId) : 0;
		let dropped = false;
		for (const [workerId, v] of Object.entries(saved ?? {})) {
			if (nudges.has(workerId) || !v) continue;
			const state: NudgeState = { seq: Number(v.seq) || 0, idleFires: Number(v.idleFires) || 0, active: new Map() };
			for (const raw of Array.isArray(v.active) ? v.active : []) {
				const n = nudgeOf(raw);
				if (!n) continue;
				if (n.createdAt <= cancelled) { dropped = true; continue; } // Archiving the parent cancelled it.
				// One that came due while no parent was here fires now.
				n.timer = coordinationTimer(() => fireNudge(workerId, n.id), Math.max(0, n.fireAt - Date.now()));
				state.active.set(n.id, n);
			}
			const held = nudgeOf(v.held);
			if (held && held.createdAt > cancelled) state.held = held;
			else if (held) dropped = true;
			nudges.set(workerId, state);
		}
		if (dropped) saveNudges();
		else publishTeamWakes();
	};
	const describeNudge = (n: PendingNudge) => `${n.id} at ${new Date(n.fireAt).toISOString()} (in ${fmtDur(n.fireAt - Date.now())})${n.reason ? `: ${n.reason}` : ""}`;
	/** A nudge whose monitor can't be brought back now: kept, tried again, then left for the parent's next start. */
	const nudgeNotDelivered = (workerId: string, n: PendingNudge) => {
		n.tries = (n.tries ?? 0) + 1;
		n.timer = n.tries < NUDGE_RESUME_RETRIES ? coordinationTimer(() => fireNudge(workerId, n.id), NUDGE_RESUME_RETRY_MS * n.tries) : undefined;
	};
	/** Stay kept until delivered (§teams.defaults/wake-nudge): a stopped monitor is resumed first. */
	const fireNudge = (workerId: string, id: string) => {
		const state = nudges.get(workerId);
		const n = state?.active.get(id);
		if (!state || !n || n.firing || shuttingDown) return;
		const live = agents.find((a) => a.id === workerId);
		// A monitor that runs, with no reattach under way: delivered at once, as the timer fires.
		if (reattaching === undefined && live && !isRestored(live) && !live.isFinished()) return deliverToMonitor(state, live, id, n);
		n.firing = true;
		void (async () => {
			// Monitors still running are picked back up first: never resumed over one.
			await reattaching;
			if (shuttingDown || nudges.get(workerId) !== state || !state.active.has(id)) return;
			let worker = agents.find((a) => a.id === workerId);
			if (!worker || isRestored(worker) || worker.isFinished()) {
				const ctx = activeCtx;
				const manifest = ctx ? readWorkerManifests(ctx.sessionManager.getEntries()).manifests.get(workerId) : undefined;
				if (!ctx || !manifest?.team || teams.ejectedAt(workerId) !== undefined) {
					// No such member any more: nobody is left to deliver it to.
					state.active.delete(id);
					saveNudges();
					return;
				}
				const teamId = manifest.team.teamId;
				if (!pausedTeams.has(teamId) && !teamWorking(teamId, workerId)) {
					// An idle team stays stopped: held, as for a monitor that runs (later ones collapse into it).
					state.active.delete(id);
					state.held ??= n;
					saveNudges();
					return;
				}
				try {
					worker = await resumeWorker(ctx, workerId);
				} catch {
					if (!shuttingDown) nudgeNotDelivered(workerId, n);
					return;
				}
			}
			deliverToMonitor(state, worker, id, n);
		})().finally(() => {
			n.firing = false;
		});
	};
	/** A running monitor's nudge: delivered, or held while no teammate works. */
	const deliverToMonitor = (state: NudgeState, worker: Worker, id: string, n: PendingNudge) => {
		const teamId = teams.teamOf(worker.id);
		state.active.delete(id);
		if (!teamId) {
			saveNudges();
			return;
		}
		const working = teamWorking(teamId, worker.id);
		if (!working && !pausedTeams.has(teamId)) {
			// Nobody to watch: hold one wake until a teammate works again (later ones collapse into it).
			state.held ??= n;
			saveNudges();
			return;
		}
		deliverNudge(state, worker, teamId, n, working);
	};
	const deliverNudge = (state: NudgeState, worker: Worker, teamId: string, n: PendingNudge, working: boolean, released = false) => {
		const workerId = worker.id;
		if (working) state.idleFires = 0;
		else state.idleFires++;
		const now = Date.now();
		const text = [
			`[wake_nudge ${n.id}] Scheduled wakeup fired (set ${fmtDur(now - n.createdAt)} ago)${released ? "; held while no teammate was working, delivered now that one is" : ""}.`,
			`Reason: ${n.reason || "(none)"}`,
			state.idleFires >= NUDGE_MAX_IDLE_FIRES
				? `Wake limit (${NUDGE_MAX_IDLE_FIRES} fires with no teammate working) reached: do not schedule more nudges; tell the coordinator the team looks idle and end your turn.`
				: "Continue your standing instruction; schedule the next check before ending your turn.",
		].join("\n");
		// An urgent notice item: stored first, so a busy or slow-to-wake monitor never loses the fire.
		const me = teams.memberInfo(workerId)?.member;
		if (me && teams.teamOf(workerId) === teamId) queueItem(me, { kind: "notice", urgent: true, body: text, subject: `[wake_nudge ${n.id}] ${n.reason || "scheduled wakeup fired"}` });
		// Only now, with the notice stored, does the mailbox let go of it.
		saveNudges();
	};
	/** A held wake goes out once a teammate of its monitor is working again. */
	const releaseHeldNudges = () => {
		for (const [workerId, state] of nudges) {
			const n = state.held;
			if (!n) continue;
			const worker = agents.find((a) => a.id === workerId);
			const teamId = teams.teamOf(workerId);
			if (!worker || worker.isFinished() || !teamId) {
				// Not (yet) picked back up after a reload, or stopped and listed restored: kept for when it is.
				if (worker ? !isRestored(worker) : reattaching === undefined) { state.held = undefined; saveNudges(); }
				continue;
			}
			const working = teamWorking(teamId, workerId);
			if (!working && !pausedTeams.has(teamId)) continue;
			state.held = undefined;
			deliverNudge(state, worker, teamId, n, working, true);
		}
	};
	const handleNudge = (workerId: string, request: NonNullable<MailboxRequest["nudge"]>): { text: string; details: Record<string, unknown> } => {
		const state = nudgeState(workerId);
		const list = () => [...state.active.values()].sort((x, y) => x.fireAt - y.fireAt);
		const details = () => ({ action: request.action, active: list().map(({ timer: _t, ...n }) => n), ...(state.held ? { held: state.held.id } : {}) });
		const heldLine = () => (state.held ? [`${state.held.id} held: came due while no teammate was working; delivered when one starts${state.held.reason ? `: ${state.held.reason}` : ""}`] : []);
		if (request.action === "list") {
			const lines = [...list().map(describeNudge), ...heldLine()];
			return { text: lines.length ? lines.join("\n") : "No pending nudges.", details: details() };
		}
		if (request.action === "cancel") {
			if (request.id && state.held?.id === request.id) {
				state.held = undefined;
				saveNudges();
				return { text: `Cancelled ${request.id}.`, details: details() };
			}
			const n = request.id ? state.active.get(request.id) : undefined;
			if (!n) throw new Error(`No pending nudge "${request.id ?? ""}".`);
			clearTimeout(n.timer);
			state.active.delete(n.id);
			saveNudges();
			return { text: `Cancelled ${n.id}.`, details: details() };
		}
		const teamId = teams.teamOf(workerId);
		if (teamId && teamWorking(teamId, workerId)) state.idleFires = 0;
		if (state.idleFires >= NUDGE_MAX_IDLE_FIRES) throw new Error(`Wake limit (${NUDGE_MAX_IDLE_FIRES} fires with no teammate working) reached; scheduling resumes once a teammate works again. Tell the coordinator and end your turn.`);
		if (state.active.size >= NUDGE_MAX_ACTIVE) throw new Error(`Max ${NUDGE_MAX_ACTIVE} active nudges: ${list().map((n) => n.id).join(", ")}. Cancel one first.`);
		const now = Date.now();
		const fireAt = nudgeFireAt(request, now);
		const id = `n${++state.seq}`;
		const timer = coordinationTimer(() => fireNudge(workerId, id), fireAt - now);
		const n: PendingNudge = { id, reason: request.reason?.trim() ?? "", fireAt, createdAt: now, timer };
		state.active.set(id, n);
		saveNudges();
		return { text: `Scheduled ${describeNudge(n)}\nWakes you as [wake_nudge ${id}]; end your turn now.`, details: details() };
	};

	// Handovers: a successor started by team_succeed; the old member is retired on team_ready or at the timeout.
	/** `ready`: the successor called team_ready while the old member was mid-turn; it is retired when that turn ends (N10). */
	interface Handover { teamId: string; oldId: string; oldRole: string; newId: string; newRole: string; ready?: boolean; timer?: ReturnType<typeof setTimeout> }
	const handovers = new Map<string, Handover>();
	/**
	 * A worker's successor waits for its note (N3): team_succeed tells the old member to write it, and
	 * the successor starts as soon as the note file exists (checked at every mailbox poll and every
	 * settle; no settle is required, since follow-ups queued on the old member keep it from settling),
	 * when the old member ends, or at the retire timeout, whichever comes first. By old worker ID.
	 */
	interface PendingSuccession { team: { id: string; name: string }; coordinatorId: string; target: PersistedMember; note: string; retireMinutes: number; timer?: ReturnType<typeof setTimeout> }
	const pendingSuccessions = new Map<string, PendingSuccession>();
	const retire = (h: Handover, why: "ready" | "timeout") => {
		if (handovers.get(h.newId) !== h) return;
		handovers.delete(h.newId);
		if (h.timer) clearTimeout(h.timer);
		const reason = why === "ready" ? `retired: successor ${h.newRole} (${h.newId}) confirmed the takeover` : `retired: handover to ${h.newRole} (${h.newId}) timed out`;
		appendTeamEvent(h.teamId, "retire", { workerId: h.oldId, role: h.oldRole }, reason);
		// Its open items are the successor's now, ids and senders kept (those arriving until it ends follow at onExit).
		endInbox(h.oldId, "retire");
		const old = agents.find((a) => a.id === h.oldId);
		// A retired member ends for good: its seat is released too (a failed kill keeps it).
		if (old && !old.isFinished()) void killWorker(old, reason, why === "ready" ? "member" : "system", "retire").then(() => autoEject(h.teamId, h.oldId), () => scheduleRefresh());
		else {
			teams.settleAction(teams.recordAction(h.oldId, "retire", why === "ready" ? "member" : "system", reason), "accepted-or-queued", "already ended");
			autoEject(h.teamId, h.oldId);
			scheduleRefresh();
		}
	};
	/** The old member of a confirmed handover settled or ended: retire it now (N10). */
	const retireCheck = (a: Worker) => {
		if (!a.isSettled()) return;
		for (const h of [...handovers.values()]) if (h.oldId === a.id && h.ready) retire(h, "ready");
	};
	/** Why a member cannot be ejected by hand while a handover involving it is unfinished, if one is. */
	const handoverRefusal = (workerId: string): string | undefined => {
		const pending = pendingSuccessions.get(workerId);
		if (pending) return `its successor has not started yet (it starts once the handover note at ${pending.note} exists, or at the handover timeout); it is then retired and its seat released automatically`;
		for (const h of handovers.values()) {
			if (h.oldId === workerId) return `its successor ${h.newRole} (${h.newId}) has not confirmed with team_ready yet; it is retired and its seat released automatically on team_ready or at the retire timeout`;
			if (h.newId === workerId) return `it is taking over from ${h.oldRole} (${h.oldId}) and has not confirmed with team_ready yet; wait for that handover to finish (team_ready or the retire timeout)`;
		}
		return undefined;
	};
	/** The team a monitor watches, when that team is paused (its resume check must run). */
	const pausedMonitorTeam = (workerId: string): string | undefined => {
		const info = teams.memberInfo(workerId);
		return info?.member.duty === "monitor" && pausedTeams.has(info.team.id) ? info.team.id : undefined;
	};
	/**
	 * A paused team's monitor that rejoins after a reload (re-adopted or resumed) lost its pending
	 * wake_nudges with the earlier parent, so nothing would ever run the resume check: wake it now.
	 */
	const wakeRejoinedMonitor = (worker: Worker) => {
		const teamId = pausedMonitorTeam(worker.id);
		if (!teamId || worker.isFinished()) return;
		// A nudge it kept runs the check when it comes due, a late one at once.
		if (nudges.get(worker.id)?.active.size) return;
		const text = [
			`[Team ${teamId} restored while paused]`,
			"The parent session restarted while this team was paused by a usage notice; your pending wake_nudges ended with it. Run your standing instruction now: call team_roster; if the paused window is back under the threshold or has reset, send the resume notice; otherwise schedule the resume check with wake_nudge and end your turn.",
		].join("\n");
		const me = teams.memberInfo(worker.id)?.member;
		if (me) queueItem(me, { kind: "notice", urgent: true, body: text, subject: `Team ${teamId} restored while paused: run the resume check` });
	};
	/** A worker that ended takes its nudges with it; a retired member's pending handover is done. */
	const forgetMemberTimers = (workerId: string) => {
		const state = nudges.get(workerId);
		if (state) for (const n of state.active.values()) clearTimeout(n.timer);
		if (nudges.delete(workerId)) saveNudges();
		for (const h of handovers.values()) if (h.oldId === workerId) {
			if (h.timer) clearTimeout(h.timer);
			handovers.delete(h.newId);
		}
	};
	/** Members whose successor is being started (finishSuccession): their items wait for it, not returned. */
	const succeeding = new Set<string>();
	/**
	 * A member's open items when it leaves (§app.teams/inbox "Moving and returning"): moved to its
	 * newest live successor (ids and senders kept, listed to it), else — once it has ended for good —
	 * returned to their senders, one "not addressed" notice per sender. `retire` only moves (the old
	 * member still runs); `ended` and `restored` return what no successor takes.
	 * Every end is the end of a turn (§app.teams/inbox-zero): first every item it opened in a recorded
	 * turn that is not a question closes automatically (no later turn follows), so handled
	 * news is never returned as "not addressed" nor listed again to a successor.
	 */
	const endInbox = (workerId: string, how: "retire" | "ended" | "restored") => {
		const teamId = teams.teamOf(workerId);
		if (!teamId || shuttingDown || (!inbox && !mailboxRoot)) return;
		const store = inboxStore();
		if (store.closeSeen(workerId, "all").length) scheduleRefresh();
		if (!store.openCount(workerId)) return;
		const next = liveSuccessor(workerId);
		if (next) {
			if (store.moveOpen(workerId, partyOf(next), "handover").length) scheduleWake(next.workerId);
			scheduleRefresh();
			return;
		}
		if (how === "retire" || succeeding.has(workerId) || pendingSuccessions.has(workerId)) return;
		const holder = teams.memberInfo(workerId)?.member;
		if (!holder) return;
		const w = workerOf(workerId);
		const why = endReason({ status: w?.status, error: w?.error, ejected: teams.ejectedAt(workerId) !== undefined, restored: how === "restored" });
		returnItems(holder, teamId, why, store.returnOpen(workerId, `not addressed: ${why}`));
		scheduleRefresh();
	};
	/**
	 * After a reload, once the host has said which workers still run: every inbox on disk is folded;
	 * a member of this session's teams found ended (restored) leaves its open items to its live
	 * successor or returns them; a live member with items never listed is woken for them.
	 */
	const rewakeInboxes = () => {
		if (!mailboxRoot) return;
		const store = inboxStore();
		const seen = store.workers().filter((m) => teams.teamOf(m.workerId) === m.teamId);
		for (const { workerId } of seen) {
			const w = workerOf(workerId);
			if (!w || isRestored(w)) endInbox(workerId, "restored");
		}
		for (const { workerId } of seen) if (isLiveWorker(workerId) && store.unlisted(workerId).length) scheduleWake(workerId);
	};
	/** Tell each sender of returned items, once per sender: a member gets a notice item; Sova's and the main thread's go to the routing coordinator or the main chat. */
	const returnItems = (holder: PersistedMember, teamId: string, why: string, items: readonly InboxItem[]) => {
		const toMainChat = (content: string) => {
			try {
				sendToChat({ customType: TEAM_NOTICE_TYPE, display: true, content }, { deliverAs: "followUp", triggerTurn: false });
			} catch {
				/* Session replacement can invalidate the message API. */
			}
		};
		const toCoordinator = (content: string, subject: string): boolean => {
			const routing = teams.routingCoordinator(teamId, isLiveWorker);
			if (!routing || routing.workerId === holder.workerId) return false;
			return queueItem(routing, { kind: "notice", body: content, subject }).ok;
		};
		for (const g of groupReturns(items)) {
			const subject = `Not addressed: ${g.items.length} item(s) returned from ${holder.role} (${holder.workerId})`;
			if (g.target.kind === "member") {
				const text = returnNoticeText(partyOf(holder), teamId, why, g.items);
				const sender = teams.memberInfo(g.target.to.workerId)?.member;
				if (sender && queueItem(sender, { kind: "notice", body: text, subject }).ok) continue;
				// Its sender has ended too: the coordinator, else the main chat, so nothing is dropped.
				if (!toCoordinator(text, subject)) toMainChat(text);
			} else if (g.target.kind === "sova") {
				const text = returnNoticeText(partyOf(holder), teamId, why, g.items, true);
				if (!toCoordinator(text, subject)) toMainChat(text);
			} else toMainChat(returnNoticeText(partyOf(holder), teamId, why, g.items));
		}
	};
	const clearCoordinationTimers = () => {
		for (const state of nudges.values()) for (const n of state.active.values()) clearTimeout(n.timer);
		nudges.clear();
		pausedTeams.clear();
		pauseHolds.clear();
		for (const h of handovers.values()) if (h.timer) clearTimeout(h.timer);
		handovers.clear();
		for (const p of pendingSuccessions.values()) if (p.timer) clearTimeout(p.timer);
		pendingSuccessions.clear();
	};

	// ── Team member mailbox ─────────────────────────────────────────────────
	// Members (member.ts in every member child)
	// write requests into their own directory under a private root;
	// the parent polls, derives the sender from the path, validates scope
	// against the team store and performs the delivery itself through the same
	// steer path tools and workspaces use. Members never touch each other's
	// processes, and nothing here can create or stop a worker.
	let mailboxRoot: string | undefined = options.mailboxRoot;
	let mailboxTimer: ReturnType<typeof setInterval> | undefined;
	/** The kept wake_nudges were re-armed (once per manager, with the mailbox). */
	let nudgesLoaded = false;
	const memberDir = (teamId: string, workerId: string) => path.join(mailboxRoot!, teamId, workerId);
	// ── Team inbox (§app.teams/inbox) ───────────────────────────────────────
	// Every team message and Sova notice is an item stored in the recipient's items.jsonl (this
	// process is its only writer), then listed to the member by the wake scheduler.
	let inbox: InboxStore | undefined;
	let wakes: WakeScheduler | undefined;
	/** Members this manager started: they run this member.ts, so they open inboxes even before their caps marker is written. */
	const freshMembers = new Set<string>();
	/** Members whose caps marker was seen (it never goes away while they run). */
	const capsSeen = new Set<string>();
	const inboxStore = (): InboxStore => {
		ensureMailbox();
		return inbox!;
	};
	const workerOf = (workerId: string) => agents.find((a) => a.id === workerId);
	/** A member on older code or on a backend without team tools gets each item in full, as before. */
	const legacyMember = (workerId: string): boolean => {
		const info = teams.memberInfo(workerId);
		if (!info || memberTooling(info.member.backend) === "none") return true;
		if (freshMembers.has(workerId) || capsSeen.has(workerId)) return false;
		if (mailboxRoot && hasInboxCaps(memberDir(info.team.id, workerId))) {
			capsSeen.add(workerId);
			return false;
		}
		return true;
	};
	const partyOf = (m: { role: string; workerId: string }): InboxParty => ({ role: m.role, workerId: m.workerId });
	// ── Inbox zero (§app.teams/inbox-zero) ─────────
	/**
	 * The member's turn an item is seen in. An opened item: the task running now. A wake's items:
	 * the task its steer begins, which is unknown while that run has not begun (a wake accepted after
	 * the member's turn ended but before its settle was handled belongs to the next turn). A worker
	 * without a turn record counts its settles.
	 */
	const seenTag = (workerId: string, how: "wake" | "open"): SeenTag => {
		const w = workerOf(workerId);
		const t = w?.inboxTurn?.();
		if (!t) return { task: settleSeq.get(workerId) ?? 0 };
		return how === "wake" && t.steer !== undefined ? { steer: t.steer } : { task: t.task };
	};
	/** At a member's settle: close what it saw in a turn that has ended and did not close. */
	const sweepSettled = (a: Worker, seq: number) => {
		if (!inbox || !teams.teamOf(a.id)) return;
		const upto = a.inboxTurn ? a.inboxTurn().task : seq - 1;
		if (inbox.closeSeen(a.id, upto).length) scheduleRefresh();
	};
	const wakeHost = {

		state: (workerId: string) => {
			const w = workerOf(workerId);
			if (!w || isRestored(w) || !isLiveWorker(workerId) || teams.ejectedAt(workerId) !== undefined) return "gone" as const;
			// Nothing but a direct instruction starts a member created with its role alone (§app.teams/briefing).
			if (teams.isUnbriefed(workerId)) return "held" as const;
			return w.isSettled() ? "idle" as const : "busy" as const;
		},
		// A member's first run is its brief's: every held item is listed in it, not only the urgent ones.
		allAtNextStep: (workerId: string) => briefingRuns.has(workerId),
		// Every team member is a pi worker (Claude models too, on the Claude Code provider): a mid-turn steer lands at its next step.
		nextStep: (workerId: string) => (workerOf(workerId)?.backend ?? "pi") === "pi",
		legacy: legacyMember,
		unlisted: (workerId: string) => inbox?.unlisted(workerId) ?? [],
		unread: (workerId: string) => inbox?.unread(workerId) ?? [],
		markListed: (workerId: string, ids: string[]) => inbox?.markListed(workerId, ids),
		markRead: (workerId: string, ids: string[]) => void inbox?.markSeen(workerId, ids, seenTag(workerId, "wake")),
		stillOpen: (workerId: string) => inbox?.stillOpen(workerId) ?? [],

		deliver: async (workerId: string, text: string): Promise<LaneResult> => {
			const w = workerOf(workerId);
			if (!w) return { ok: false, reason: "not live" };
			return laneSteer(w, text, undefined);
		},
		legacyText: (workerId: string, item: InboxItem) => {
			const target = teams.memberInfo(workerId)?.member;
			const fromMember = item.from.workerId !== "parent" ? teams.memberInfo(item.from.workerId)?.member : undefined;
			const tag = fromMember ? `${fromMember.role} (${fromMember.workerId}), ${item.teamId}` : `${item.from.role}, ${item.teamId}`;
			const head = item.kind === "notice" && fromMember?.duty === "monitor" ? `[Monitor notice — from ${tag}${item.broadcastId ? " to all members" : ""}]`
				: item.kind === "message" ? `[Team message from ${tag}${item.broadcastId ? " to all members" : ""}]`
				: item.kind === "question" ? `[Team question from ${tag} — routed to you as coordinator]`
				: `[Team ${item.kind} from ${tag}]`;
			const hint = item.from.workerId === "parent" ? [] : [item.kind === "question"
				? `Answer with team_msg to "${item.from.role}". If only the operator can decide, ask them with team_ask and relay the answer.`
				: target ? replyHint(target, item.from.role) : ""];
			return [head, item.body, ...hint].filter(Boolean).join("\n");
		},
		legacyDelivered: (workerId: string, item: InboxItem) => {
			const teamId = teams.teamOf(workerId);
			if (!teamId || memberTooling(teams.memberInfo(workerId)?.member.backend ?? "none") === "none") return;
			try {
				appendInbox(memberDir(teamId, workerId), { at: Date.now(), kind: "message", from: item.from.role, fromId: item.from.workerId, text: item.body });
			} catch {
				/* The legacy copy is a convenience. */
			}
		},
		retrying: (workerId: string, _attempt: number, reason: string) => {
			teams.settleAction(teams.recordAction(workerId, "wake retry", "system", reason), "failed", reason);
			scheduleRefresh();
		},
		setTimer: (fn: () => void, ms: number) => {
			const t = setTimeout(fn, ms);
			t.unref?.();
			return t;
		},
		clearTimer: (t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>),
	};
	/** The newest live member whose successorOf chain reaches `workerId` (its successor, or theirs). */
	const liveSuccessor = (workerId: string): PersistedMember | undefined => {
		const teamId = teams.teamOf(workerId);
		if (!teamId) return undefined;
		let members: readonly (PersistedMember & { ejectedAt?: number })[];
		try {
			members = teams.find(teamId).members;
		} catch {
			return undefined;
		}
		const seen = new Set([workerId]);
		const found: (PersistedMember & { ejectedAt?: number })[] = [];
		for (let frontier = [workerId]; frontier.length;) {
			const next: string[] = [];
			for (const id of frontier) for (const m of members) {
				if (m.successorOf !== id || seen.has(m.workerId)) continue;
				seen.add(m.workerId);
				next.push(m.workerId);
				if (m.ejectedAt === undefined && isLiveWorker(m.workerId)) found.push(m);
			}
			frontier = next;
		}
		const newest = found.sort((a, b) => b.addedAt - a.addedAt || Number(b.workerId.slice(3)) - Number(a.workerId.slice(3)))[0];
		if (!newest) return undefined;
		const { ejectedAt: _e, ...rest } = newest as PersistedMember & { ejectedAt?: number; actions?: unknown };
		return { ...rest } as PersistedMember;
	};
	/** Why a member that ended (and has no live successor) gets nothing, and how it comes back. */
	const goneReason = (m: { role: string; workerId: string }): string => {
		const ejected = teams.ejectedAt(m.workerId);
		if (ejected !== undefined) return `${m.role} (${m.workerId}) was ejected at ${ejectedStamp(ejected)} and has no live successor; it no longer receives team messages.`;
		const w = workerOf(m.workerId);
		const state = !w ? "is not running in this session" : isRestored(w) ? "was found stopped after a restart" : `has stopped (${w.status})`;
		return `${m.role} (${m.workerId}) ${state} and has no live successor. agent_resume { id: "${m.workerId}" } in the main chat brings it back${teams.memberInfo(m.workerId)?.team.coordination ? " (ask the coordinator)" : " (ask with team_ask)"}.`;
	};
	/** The member a message for `target` reaches now: itself while live, else its newest live successor. */
	const reachable = (target: PersistedMember): { ok: true; to: PersistedMember; forwardedFrom?: PersistedMember; awaitingSuccessor?: true } | { ok: false; reason: string } => {
		if (isLiveWorker(target.workerId) && teams.ejectedAt(target.workerId) === undefined && !isRestored(workerOf(target.workerId)!)) return { ok: true, to: target };
		const next = liveSuccessor(target.workerId);
		if (next) return { ok: true, to: next, forwardedFrom: target };
		// Ended (or ending) while its successor is still to start: kept in its own inbox, which
		// endInbox moves to the successor once it starts, or returns to the senders if none does.
		if (teams.ejectedAt(target.workerId) === undefined && (succeeding.has(target.workerId) || pendingSuccessions.has(target.workerId))) return { ok: true, to: target, awaitingSuccessor: true };
		return { ok: false, reason: goneReason(target) };
	};
	/**
	 * team_msg/team_steer's recipient: a sibling by role or worker ID, or a member that was ejected
	 * (its successor gets it, see reachable). Never the sender, also not through its own predecessor.
	 */
	const resolveRecipient = (senderId: string, ref: string): PersistedMember => {
		let found: PersistedMember;
		try {
			found = teams.resolveSibling(senderId, ref);
		} catch (error) {
			const teamId = teams.teamOf(senderId);
			const trimmed = ref.trim();
			const key = normalizeLabel(trimmed).toLowerCase();
			let members: readonly (PersistedMember & { ejectedAt?: number })[] = [];
			try {
				members = teamId ? teams.find(teamId).members : [];
			} catch {
				throw error;
			}
			const ejected = members
				.filter((m) => m.ejectedAt !== undefined && (/^ag_\d+$/.test(trimmed) ? m.workerId === trimmed : normalizeLabel(m.role).toLowerCase() === key))
				.sort((a, b) => b.addedAt - a.addedAt)[0];
			if (!ejected || !liveSuccessor(ejected.workerId)) throw error;
			const { ejectedAt: _e, ...rest } = ejected as PersistedMember & { ejectedAt?: number; actions?: unknown };
			found = { ...rest } as PersistedMember;
		}
		const where = reachable(found);
		if (where.ok && where.to.workerId === senderId) throw new Error(`${found.role} (${found.workerId}) was succeeded by you; you cannot address yourself.`);
		return found;
	};
	type QueueInput = { kind: InboxKind; body: string; subject?: string; urgent?: boolean; from?: InboxParty; replyTo?: string; broadcastId?: string };
	type QueueResult = { ok: true; item: InboxItem; to: PersistedMember; forwardedFrom?: PersistedMember; awaitingSuccessor?: true } | { ok: false; reason: string };
	/**
	 * Store one item for a member and schedule its wake (the one path for team messages and Sova's
	 * notices). A member that was succeeded gets it through its newest live successor; an ended one
	 * with none is refused with the reason. Never refused for being busy or starting.
	 */
	const queueItem = (target: PersistedMember, input: QueueInput): QueueResult => {
		const teamId = teams.teamOf(target.workerId);
		if (!teamId) return { ok: false, reason: `${target.role} (${target.workerId}) is not a member of a session team.` };
		const where = reachable(target);
		if (!where.ok) return where;
		let item: InboxItem;
		try {
			item = inboxStore().add({
				teamId, from: input.from ?? SOVA, to: partyOf(where.to), kind: input.kind, body: input.body,
				...(input.subject ? { subject: input.subject } : {}), ...(input.urgent ? { urgent: true } : {}),
				...(input.replyTo ? { replyTo: input.replyTo } : {}), ...(input.broadcastId ? { broadcastId: input.broadcastId } : {}),
				...(where.forwardedFrom ? { forwardedFrom: partyOf(where.forwardedFrom) } : {}),
			});
		} catch (error) {
			return { ok: false, reason: `could not store the item: ${error instanceof Error ? error.message : String(error)}` };
		}
		wakes?.notify(where.to.workerId);
		scheduleRefresh();
		return { ok: true, item, to: where.to, ...(where.forwardedFrom ? { forwardedFrom: where.forwardedFrom } : {}), ...(where.awaitingSuccessor ? { awaitingSuccessor: true as const } : {}) };
	};
	/** List what waits for a member now (after a reload, a move, or anything that stored items without a wake). */
	const scheduleWake = (workerId: string) => {
		if (!inbox) return;
		wakes?.notify(workerId);
	};
	/**
	 * What a team member left open, after the turn-end safety net ran, for the end of its report and
	 * of the coordinator's own completion (§app.teams/inbox-zero): `[Left open: i_7 question from
	 * writer (opened); i_9 report (unopened)]`; empty when nothing is open or it is on no team.
	 */
	const leftOpenLine = (workerId: string): string => {
		if (!inbox || !teams.teamOf(workerId)) return "";
		const open = inbox.list(workerId, { open: true });
		if (!open.length) return "";
		const shown = open.slice(0, LEFT_OPEN_MAX).map((i) => `${i.id} ${i.kind} from ${i.from.role} (${i.status === "new" ? "unopened" : "opened"})`);
		const more = open.length - shown.length;
		return `[Left open: ${shown.join("; ")}${more > 0 ? `; … and ${more} more` : ""}]`;
	};
	/** Each live member's open-item count line (`3 open items`), empty when it has none. */
	const openItemsText = (workerId: string): string => {
		const n = inbox?.openCount(workerId) ?? 0;
		if (!n) return "";
		// Its unanswered questions and how long the oldest has waited (§teams.defaults/roster-context).
		const questions = inbox!.list(workerId, { open: true }).filter((i) => i.kind === "question");
		const oldest = questions.length ? Math.min(...questions.map((i) => i.sentAt)) : undefined;
		const waited = oldest === undefined ? "" : questions.length === 1
			? ` (1 question unanswered ${waitText(Date.now() - oldest)})`
			: ` (${questions.length} questions unanswered, oldest ${waitText(Date.now() - oldest)})`;
		return ` · ${n} open item${n === 1 ? "" : "s"}${waited}`;
	};
	/** A question's wait: `20 min`, `2 h 5 min`, `under 1 min`. */
	const waitText = (ms: number): string => {
		const min = Math.floor(Math.max(0, ms) / 60_000);
		if (min < 1) return "under 1 min";
		if (min < 60) return `${min} min`;
		const h = Math.floor(min / 60);
		return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
	};
	/** The team's inbox line: `Inbox: 4 open · closed by members 12 · automatically 3`; none before any item. */
	const teamInboxLine = (teamId: string, indent = ""): string[] => {
		if (!inbox) return [];
		let open = 0;
		for (const n of inbox.openCounts(teamId).values()) open += n;
		const c = inbox.closedCounts(teamId);
		const byMembers = c.member + c.reply;
		if (!open && !byMembers && !c.auto) return [];
		return [`${indent}Inbox: ${open} open · closed by members ${byMembers} · automatically ${c.auto}`];
	};
	// A chat with a home (SOVA_CHAT_HOME, set by the server for it and every helper under it) keeps each lead's mailbox in
	// `<home>/teams/<lead key>/`; an older chat's stays in the agent dir.
	const sessionMailbox = () => {
		const key = sessionDirKey(activeCtx?.sessionManager.getSessionId?.(), unsavedSessionKey);
		const home = process.env[CHAT_HOME_ENV];
		return home && path.isAbsolute(home) ? path.join(home, "teams", key) : path.join(agentDir(), "sova", "teams", key, "mailbox");
	};
	const ensureMailbox = (): string => {
		if (!mailboxRoot) {
			// Beside the session's handover notes, and kept: a reattached or resumed member keeps its inbox,
			// and requests written while the parent was away are handled at the next poll.
			mailboxRoot = sessionMailbox();
			fs.mkdirSync(mailboxRoot, { recursive: true, mode: 0o700 });
		}
		if (!inbox) {
			inbox = new InboxStore(mailboxRoot);
			inbox.steerTask = (workerId, steer) => workerOf(workerId)?.steerTask?.(steer);
			wakes = new WakeScheduler(wakeHost, { debounceMs: options.inboxDebounceMs, retryMs: options.inboxRetryMs });
		}
		if (!nudgesLoaded) {
			nudgesLoaded = true;
			loadNudges();
		}
		if (!mailboxTimer) {
			mailboxTimer = setInterval(pollMailbox, options.mailboxPollMs ?? MAILBOX_POLL_MS);
			mailboxTimer.unref?.();
		}
		return mailboxRoot;
	};
	const memberEnv = (team: NonNullable<BatchRequest["team"]>, member: TeamIdentity, workerId: string): Record<string, string> => {
		const dir = memberDir(team.teamId, workerId);
		initMemberDir(dir);
		// Started now, on this code: its member.ts opens inboxes (its caps marker follows at load).
		freshMembers.add(workerId);
		return {
			[MEMBER_ENV]: encodeMemberContext({
				version: 1, teamId: team.teamId, teamName: team.teamName, workerId, role: member.role, orchestrator: member.orchestrator, dir,
				...(member.duty ? { duty: member.duty } : {}), ...(member.coordinated ? { coordinated: true } : {}),
				...(member.successorOf ? { successorOf: member.successorOf } : {}),
			}),
		};
	};
	const pollMailbox = () => {
		if (shuttingDown || !mailboxRoot) return;
		for (const p of pendingSuccessions.values()) if (fs.existsSync(p.note)) void finishSuccession(p, "note");
		// A timer can sleep through the machine's sleep: the wall clock says what is due.
		const clock = Date.now();
		for (const [workerId, state] of nudges) for (const n of state.active.values()) if (n.timer && n.fireAt + 5000 <= clock) fireNudge(workerId, n.id);
		for (const item of scanMailboxRoot(mailboxRoot)) {
			if (!item.request) continue; // Malformed: removed, nothing to answer.
			void handleMemberRequest(item.teamId, item.workerId, item.dir, item.request);
		}
	};
	/** Seated members by state, then the ejected ones, which hold no seat. */
	const countsText = (t: TeamView): string =>
		[
			...(["working", "idle", "failed", "done", "stopping", "stopped", "unavailable"] as const).filter((k) => t.counts[k]).map((k) => `${t.counts[k]} ${k}`),
			...(t.ejected ? [`${t.ejected} ejected`] : []),
		].join(" · ") || "no members";
	const ejectedText = (m: TeamView["members"][number]) => (m.ejectedAt === undefined ? "" : ` · ejected ${ejectedStamp(m.ejectedAt)}`);
	const dutyMark = (m: { duty?: MemberDuty }) => (m.duty ? ` (${m.duty})` : "");
	/**
	 * The roster a member sees. Every live member carries its context column; a coordinator or
	 * monitor also gets the monitor thresholds (team-defaults.json, read now) and the usage windows
	 * of the providers this team's models spend from.
	 */
	/** The coordinator's roster: what the main thread assigned each teammate, and its later steers. */
	const assignmentSection = (teamId: string): string[] => {
		const list = teams.assignments(teamId);
		if (!list.length) return [];
		// In a briefed team a brief the coordinator wrote is an assignment too: the heading says what it may not
		// do instead of what it may not replace (§app.teams/briefing).
		const coordination = teams.find(teamId).coordination;
		const briefs = coordination?.briefing !== undefined;
		const briefed = list.some((m) => m.taskFrom === "coordinator" || m.unbriefed === true);
		return [
			briefed
				? "  Members' assignments (the work each has; never contradict an instruction the chat itself gave a member):"
				: "  Assignments from the main thread (the work you route; never replace or cancel it):",
			...list.flatMap((m) => [
				`    ${m.workerId} ${m.role}:`,
				...(briefs ? [`      ${kindText(m)}`] : []),
				// In a legacy team a member's task came from the chat and the roster prints it as it always has:
				// the author's line appears only for a brief the coordinator wrote (§app.teams/briefing).
				...(m.task
					? [...(m.taskFrom === "coordinator" ? [`      ${assignmentLabel(m)}`] : []), ...assignmentText(m.task, m.role).split("\n").map((line) => `      | ${line}`)]
					: [m.unbriefed ? `      waiting for its brief: it does nothing until you send one${m.chatTask ? `; the task the chat wrote for it, yours to divide:\n${m.chatTask.trim().split("\n").map((line) => `      | ${line}`).join("\n")}` : ""}` : "      (not known in this session; ask the member with team_msg)"]),
				...(m.steers.length
					? [
						`      ${bindingSteersLabel(m.role, m.inheritedFrom)}`,
						...(m.steersOmitted ? [`      [${m.steersOmitted} earlier instruction(s) no longer kept]`] : []),
						...m.steers.map((t) => `      > ${steerPreview(t)}`),
					]
					: []),
			]),
		];
	};
	const rosterText = (teamId: string, viewer?: PersistedMember): string => {
		const t = teamViews().find((v) => v.id === teamId);
		if (!t) return `Team ${teamId} is not available.`;
		const standing: string[] = [];
		if (viewer?.duty) {
			const m = teamDefaultsNow().value.monitor;
			standing.push(`  Thresholds (team defaults, read now): wrap-up at ${m.contextPct}% context · check every ${m.everyMinutes} min · usage ${m.usage.enabled ? `pause when no login of a provider has headroom (a non-weekly window at ${m.usage.pausePct}%, a 7d window at 100%), resume ${m.usage.resumeMarginMinutes} min after the reset` : "not watched"}`);
			standing.push(...usageLines(readUsageCache(), teamProviders(t), m.usage.enabled ? m.usage.pausePct : undefined));
		}
		if (viewer?.duty === "coordinator") standing.push(...assignmentSection(teamId));
		return [
			`${t.id} — ${t.name} · ${countsText(t)}`,
			`Objective: ${t.objective}`,
			...t.members.map((m) =>
				// A member created with its role alone and not briefed yet says so: it runs nothing, so it never reads as working (§app.teams/briefing).
				`  ${m.workerId} ${m.role}${dutyMark(m)} [${m.backend}${memberTooling(m.backend) === "none" ? ", receives messages only" : ", has team tools"}] ${m.unbriefed ? "waits for its brief" : `${m.state}${m.status ? ` (${m.status}${m.taskOutcome ? `/${m.taskOutcome}` : ""})` : ""}`}${m.available ? ` · ${memberContext(m)}${openItemsText(m.workerId)}` : ""} · owns: ${m.ownedPaths.join(", ") || "none declared"}${m.error ? ` · error: ${m.error}` : ""}${m.available ? "" : ` · unavailable: ${m.reason}`}${ejectedText(m)}`,
			),
			...standing,
			...(t.actions.length ? ["  Recent actions:", ...t.actions.slice(-10).map((a) => `    #${a.seq} ${a.source} ${a.kind} → ${a.workerId} (${a.role}): ${a.state}${a.reason ? ` — ${a.reason}` : ""}`)] : []),
			"States are observations; accepted-or-queued never means executed. Context is the last reply's size over the spawned model's window.",
			...teamInboxLine(t.id),
		].join("\n");
	};
	/** How a recipient can answer, by what it really has. */
	const replyHint = (target: PersistedMember, role: string): string => {
		switch (memberTooling(target.backend)) {
			case "pi": return `(Reply with team_msg to "${role}" if needed; team_inbox lists delivered messages.)`;
			default: return "(You cannot reply to teammates directly; put anything meant for them in your final answer.)";
		}
	};
	/**
	 * A direct instruction to one member, in full, on its lane (never refused for being busy; a
	 * redirect goes ahead of queued deliveries). A copy goes in its inbox as an `instruction` item
	 * (history, never open), and in the legacy inbox.jsonl for a member on older code. Refused for
	 * a member that is not live, restored or being stopped.
	 */
	const deliverToMember = async (
		target: PersistedMember, text: string, mode: SteerMode | undefined, source: TeamActionSource, kind: TeamActionKind, copy: { kind: "message" | "instruction"; from: string; fromId: string; text: string },
	): Promise<SteerResult> => {
		const worker = agents.find((a) => a.id === target.workerId);
		if (!worker || isRestored(worker) || worker.isFinished() || worker.isStopping?.()) {
			// Still an audited attempt: the sender is told, and team_list shows it.
			const reason = `${target.role} (${target.workerId}) is no longer live`;
			teams.settleAction(teams.recordAction(target.workerId, kind, source, copy.text), "failed", reason);
			scheduleRefresh();
			return { ok: false, reason };
		}
		const accepted = await steerWorker(worker, text, mode, undefined, source, kind);
		const teamId = teams.teamOf(target.workerId);
		if (accepted.ok && teamId && memberTooling(target.backend) !== "none") {
			try {
				inboxStore().add({
					teamId, from: copy.fromId === "parent" ? (copy.from === "main thread" ? MAIN_THREAD : { role: copy.from, workerId: "parent" }) : { role: copy.from, workerId: copy.fromId },
					to: partyOf(target), kind: "instruction", body: copy.text, status: "read",
				});
			} catch {
				/* The history copy is a convenience; delivery already succeeded. */
			}
			if (legacyMember(target.workerId)) {
				try {
					appendInbox(memberDir(teamId, target.workerId), { at: Date.now(), ...copy });
				} catch {
					/* The inbox is a convenience copy; delivery already succeeded. */
				}
			}
		}
		return accepted;
	};
	/** A queued answer line: `Queued for builder (ag_12): item i_41`, with forwarding and flood hints. */
	const queuedLine = (r: Extract<QueueResult, { ok: true }>): string => {
		const open = inbox?.openCount(r.to.workerId) ?? 0;
		return `Queued for ${r.to.role} (${r.to.workerId}): item ${r.item.id}${r.forwardedFrom ? ` — ${r.forwardedFrom.role} (${r.forwardedFrom.workerId}) was replaced: forwarded to ${r.to.role} (${r.to.workerId})` : ""}${r.awaitingSuccessor ? ` — ${r.to.role} has ended and its successor is starting: the item moves to it` : ""}${open > 50 ? ` · ${r.to.role} has ${open} open items` : ""}`;
	};
	const itemFrom = (me: PersistedMember): InboxParty => ({ role: me.role, workerId: me.workerId });
	/** team_inbox, served here: the parent is the inbox's only writer (§app.teams/inbox). */
	const serveInbox = (me: PersistedMember, request: MailboxRequest): { text: string; details: Record<string, unknown> } => {
		const store = inboxStore();
		const action = request.action ?? "list";
		const stamp = (at: number) => new Date(at).toISOString().slice(11, 19);
		const row = (i: InboxItem) => `${i.id} [${i.returned ? "returned" : i.status}] ${itemLine(i).slice(2 + i.id.length + 1)}${i.note ? ` · note: ${i.note}` : ""} (${stamp(i.sentAt)})`;
		if (action === "list") {
			const items = request.limit ? store.list(me.workerId, { limit: request.limit }) : store.list(me.workerId, { open: true });
			const open = store.openCount(me.workerId);
			const text = items.length
				? [`${open} open item${open === 1 ? "" : "s"}${request.limit ? ` · newest ${items.length} shown` : ""}:`, ...items.map((i) => `${i.urgent ? "!" : "-"} ${row(i)}`), "team_inbox open <ids> shows them in full; done <ids> marks them addressed."].join("\n")
				: request.limit ? "Your inbox is empty." : "No open items.";
			return { text, details: { action, open, items: items.map(({ body: _b, ...rest }) => rest) } };
		}
		if (action === "sent") {
			const items = store.sentBy(me.workerId, request.limit ?? 50);
			// How each addressed item was closed: `closed by builder`, `answered in i_52`, `closed automatically`.
			const how = (i: InboxItem): string => {
				const by = closedByOf(i);
				if (by === "auto") return "closed automatically";
				if (by === "reply") return i.note?.startsWith("answered in ") ? i.note : "answered";
				return by ? `closed by ${i.to.role}` : i.returned ? `returned: ${i.returned.why}` : i.status;
			};
			const text = items.length
				? ["Items you sent (newest last):", ...items.map((i) => `${i.id} → ${i.to.role} (${i.to.workerId}) [${how(i)}] ${i.kind}: ${i.subject}${i.note && closedByOf(i) !== "auto" && closedByOf(i) !== "reply" ? ` · note: ${i.note}` : ""}`)].join("\n")
				: "You have sent no items.";
			return { text, details: { action, items: items.map(({ body: _b, ...rest }) => rest) } };
		}
		const ids = request.ids ?? [];
		if (!ids.length) throw new Error(`team_inbox ${action} needs ids.`);
		const openLeft = () => {
			const n = store.openCount(me.workerId);
			return `${n} open left`;
		};
		if (action === "open") {
			const results = store.markSeen(me.workerId, ids, seenTag(me.workerId, "open"));
			const out = results.map((r) => r.item && store.holderOf(r.id) === me.workerId
				? [`${r.item.urgent ? "! " : ""}${r.item.id} ${r.item.kind} from ${r.item.from.role}${r.item.from.workerId !== "parent" ? ` (${r.item.from.workerId})` : ""}${r.item.replyTo ? `, re ${r.item.replyTo}` : ""}${r.item.movedFrom?.[0] ? `, first sent to ${r.item.movedFrom[0].role} (${r.item.movedFrom[0].workerId})` : ""} · ${new Date(r.item.sentAt).toISOString()} · ${r.item.returned ? "returned" : r.item.status}`, `Subject: ${r.item.subject}`, r.item.body].join("\n")
				: `${r.id}: ${r.reason ?? "not in your inbox"}`);
			return { text: `${out.join("\n\n---\n\n")}\n\n(${openLeft()})`, details: { action, open: store.openCount(me.workerId), results: results.map(({ item: _i, ...rest }) => rest) } };
		}
		const results = store.setStatus(me.workerId, ids, "addressed", request.note);
		const done = results.filter((r) => r.ok).map((r) => r.id);
		const failed = results.filter((r) => !r.ok);
		scheduleRefresh();
		return {
			text: [done.length ? `Marked addressed: ${done.join(", ")}${request.note ? ` (note: ${request.note})` : ""}. ${openLeft()}.` : "", ...failed.map((r) => `${r.id}: ${r.reason}`)].filter(Boolean).join("\n") || "Nothing to mark.",
			details: { action, open: store.openCount(me.workerId), results: results.map(({ item: _i, ...rest }) => rest) },
		};
	};
	const handleMemberRequest = async (teamId: string, workerId: string, dir: string, request: MailboxRequest): Promise<void> => {
		const reply = (response: Omit<MailboxResponse, "version" | "id">) => {
			try {
				writeResponse(dir, { version: 1, id: request.id, ...response });
			} catch {
				/* The member directory is gone (shutdown or cleanup); nothing to answer. */
			}
		};
		const info = teams.memberInfo(workerId);
		const sender = agents.find((a) => a.id === workerId);
		if (!info || info.team.id !== teamId || !sender || sender.isFinished()) {
			reply({ ok: false, text: "Request ignored: the sender is not a live member of this session's teams." });
			return;
		}
		const me = info.member;
		const tag = `${me.role} (${me.workerId}), ${info.team.id}`;
		try {
			switch (request.type) {
				case "message": {
					if (!request.to || !request.message?.trim()) throw new Error("A message needs a recipient and non-blank text.");
					const notice = request.notice;
					if (notice && me.duty !== "monitor") throw new Error("Only the team's monitor sends notices.");
					const broadcast = /^(all|\*)$/i.test(request.to);
					// "all": one copy per live member; the ended ones are named on an info line, never a failure.
					const ended = broadcast ? info.siblings.filter((m) => !isLiveWorker(m.workerId) || isRestored(workerOf(m.workerId)!)) : [];
					const targets = broadcast ? info.siblings.filter((m) => !ended.includes(m)) : [resolveRecipient(workerId, request.to)];
					let ejectedSiblings: PersistedMember[] = [];
					if (broadcast) {
						try {
							ejectedSiblings = teams.find(info.team.id).members.filter((m) => m.workerId !== me.workerId && teams.ejectedAt(m.workerId) !== undefined);
						} catch {
							/* No record: nothing more to name. */
						}
					}
					const skipped = [...ended, ...ejectedSiblings];
					const skippedLine = `skipped (stopped): ${[...ended.map((m) => `${m.role} (${m.workerId})`), ...ejectedSiblings.map((m) => `${m.role} (${m.workerId}, ejected)`)].join(", ")}`;
					if (!targets.length) throw new Error(skipped.length ? `No live teammates to message (${skippedLine}).` : "You have no teammates to message.");
					if (request.replyTo && !inboxStore().get(request.replyTo)) throw new Error(`replyTo ${request.replyTo} is not an item in this chat's inboxes.`);
					if (notice === "resume") {
						const refused = resumeNoticeRefusal(info.team.id);
						if (refused) throw new Error(refused);
					}
					if (notice === "pause") {
						pausedTeams.add(info.team.id);
						pauseHolds.set(info.team.id, pausingWindows(info.team.id));
					}
					if (notice === "resume") {
						pausedTeams.delete(info.team.id);
						pauseHolds.delete(info.team.id);
					}
					if (notice === "pause" || notice === "resume") appendTeamEvent(info.team.id, notice, me, `${notice} → ${targets.map((t) => t.role).join(", ")}: ${request.message.slice(0, 300)}`);
					const broadcastId = broadcast && targets.length > 1 ? `b_${requestId()}` : undefined;
					// Stored first and answered at once; the wake scheduler lists them to each recipient.
					const queued = targets.map((target) => {
						const action = teams.recordAction(target.workerId, notice ?? "message", notice ? "monitor" : "member", request.message!);
						const r = queueItem(target, {
							// needsReply: it waits for an answer like a team_ask question (§app.teams/inbox "Questions").
							kind: notice ? "notice" : request.needsReply ? "question" : "message", body: request.message!, from: itemFrom(me),
							...(notice ? { subject: request.subject ?? `${notice.toUpperCase()}: ${request.message!.split("\n").find((l) => l.trim()) ?? ""}`, urgent: true } : { ...(request.subject ? { subject: request.subject } : {}), ...(request.urgent ? { urgent: true } : {}) }),
							...(request.replyTo ? { replyTo: request.replyTo } : {}), ...(broadcastId ? { broadcastId } : {}),
						});
						teams.settleAction(action, r.ok ? "accepted-or-queued" : "failed", r.ok ? `queued as ${r.item.id}${r.forwardedFrom ? ` for ${r.to.role} (${r.to.workerId})` : ""}` : r.reason);
						return { target, r };
					});
					scheduleRefresh();
					const outcomes = queued.map(({ target, r }) => ({
						to: r.ok ? r.to.role : target.role, workerId: r.ok ? r.to.workerId : target.workerId, ok: r.ok,
						...(r.ok ? { item: r.item.id, ...(r.forwardedFrom ? { forwardedFrom: r.forwardedFrom.workerId } : {}) } : { reason: r.reason }),
					}));
					// A reply that points back to an open item this member holds, of any kind, closes it (closed by a reply).
					if (request.replyTo && outcomes.some((o) => o.ok)) {
						const answered = inbox!.get(request.replyTo);
						if (answered && inbox!.holderOf(answered.id) === me.workerId && isOpen(answered))
							inbox!.setStatus(me.workerId, [answered.id], "addressed", `answered in ${queued.flatMap(({ r }) => (r.ok ? [r.item.id] : []))[0]}`, "reply");
					}

					if (notice === "wrap-up") recordWrapUps(info.team.id, queued.flatMap(({ r }) => (r.ok ? [r.to] : [])), outcomes);
					const failed = queued.filter(({ r }) => !r.ok);
					const lines = queued.map(({ target, r }) => (r.ok ? queuedLine(r) : `Not queued for ${target.role} (${target.workerId}): ${r.reason}`));
					if (skipped.length) lines.push(skippedLine);
					if (failed.length === queued.length) throw new Error(lines.join("\n"));
					reply({ ok: true, text: lines.join("\n"), details: { deliveries: outcomes, ...(skipped.length ? { skipped: skipped.map((m) => m.workerId) } : {}) } });
					return;
				}
				case "steer": {
					if (!me.orchestrator) throw new Error("Only the team's coordinator can steer teammates; use team_msg, or team_ask to involve the coordinator.");
					if (!request.to || !request.message?.trim()) throw new Error("A steer needs one sibling and non-blank instructions.");
					if (/^(all|\*)$/i.test(request.to)) throw new Error("team_steer addresses one sibling at a time.");
					const named = resolveRecipient(workerId, request.to);
					const where = reachable(named);
					if (!where.ok || where.awaitingSuccessor) {
						// Still an audited attempt: team_list shows it. A direct instruction has no inbox to wait in.
						const reason = where.ok ? `${named.role} (${named.workerId}) has ended and its successor is still starting; steer the successor once it is up (team_roster), or send a team_msg, which moves to it.` : where.reason;
						teams.settleAction(teams.recordAction(named.workerId, request.mode ?? "steer", "orchestrator", request.message), "failed", reason);
						scheduleRefresh();
						throw new Error(`Cannot steer: ${reason}`);
					}
					const target = where.to;
					const text = [`[Instruction from coordinator ${me.role} (${me.workerId}), ${info.team.id}${where.forwardedFrom ? ` — sent to ${where.forwardedFrom.role} (${where.forwardedFrom.workerId}), whom you succeeded` : ""}]`, request.message].join("\n");
					const accepted = await deliverToMember(target, text, request.mode, "orchestrator", request.mode ?? "steer", { kind: "instruction", from: me.role, fromId: me.workerId, text: request.message });
					if (!accepted.ok) throw new Error(`Cannot steer ${target.role} (${target.workerId}): ${accepted.reason}`);
					reply({ ok: true, text: `Accepted or queued for ${target.role} (${target.workerId})${where.forwardedFrom ? ` — ${where.forwardedFrom.role} (${where.forwardedFrom.workerId}) was replaced: forwarded to its successor` : ""}; this is not execution or completion. Verify with team_roster.${accepted.handed ? ` ${accepted.handed}` : ""}`, details: { workerId: target.workerId, mode: request.mode ?? "default", ...(where.forwardedFrom ? { forwardedFrom: where.forwardedFrom.workerId } : {}) } });
					return;
				}
				case "roster": {
					if (!me.orchestrator && me.duty !== "monitor") throw new Error("team_roster is available to the team's coordinator and monitor only.");
					reply({ ok: true, text: rosterText(info.team.id, me) });
					return;
				}
				case "inbox": {
					const served = serveInbox(me, request);
					const results = served.details.results as { ok: boolean }[] | undefined;
					if (results && results.length && results.every((r) => !r.ok)) throw new Error(served.text);
					reply({ ok: true, ...served });
					return;
				}
				case "question": {
					if (!request.message?.trim()) throw new Error("A question must not be blank.");
					if (me.duty === "monitor") throw new Error("The monitor never reaches the operator; tell the coordinator with team_msg.");
					const question = request.message.length > QUESTION_CHARS ? `${request.message.slice(0, QUESTION_CHARS)}\n[truncated]` : request.message;
					// A coordinated team's questions go to its routing coordinator; the operator hears only the coordinator's.
					const routing = info.team.coordination ? teams.routingCoordinator(info.team.id, isLiveWorker) : undefined;
					if (routing && routing.workerId !== me.workerId) {
						const action = teams.recordAction(routing.workerId, "question", "member", question);
						const r = queueItem(routing, { kind: "question", body: question, from: itemFrom(me), ...(request.subject ? { subject: request.subject } : {}) });
						teams.settleAction(action, r.ok ? "accepted-or-queued" : "failed", r.ok ? `queued as ${r.item.id}` : r.reason);
						scheduleRefresh();
						if (!r.ok) throw new Error(`Could not reach the coordinator ${routing.role}: ${r.reason}`);
						reply({ ok: true, text: `Question queued for your coordinator ${r.to.role} (${r.to.workerId}): item ${r.item.id}. The answer arrives in your inbox (a reply to ${r.item.id}) — continue with independent work or end your turn.`, details: { item: r.item.id } });
						return;
					}
					const action = teams.recordAction(workerId, "question", "member", request.message);
					if (!activeCtx || !["tui", "rpc"].includes(activeCtx.mode)) {
						teams.settleAction(action, "failed", "no interactive parent session");
						throw new Error("The operator cannot be reached from this parent session mode; report the question in your final answer.");
					}
					try {
						activeCtx.ui.notify(`Team question from ${me.role} (${me.workerId}).`, "info");
					} catch {
						/* Session replacement can invalidate the UI. */
					}
					// Counted before the send: pi may read it (message_end) before sendMessage returns, and a count
					// raised after that would stay up for the rest of the run, stopping every agent_wait in it.
					// Until it is read it ends any agent_wait.
					questionsQueued++;
					const previousFrom = questionFrom;
					questionFrom = `${me.role} (${me.workerId}) of the team ${info.team.name}`;
					try {
						sendToChat(
							{
								customType: "team-question",
								display: true,
								content: [
									`[Team question from ${tag} — ${info.team.name}]`,
									question,
									"",
									`Answer with agent_steer { id: "${me.workerId}", message: "<answer>" }; the member continues (or resumes, if idle) from your message. If only the user can decide, ask them and relay their answer the same way.`,
								].join("\n"),
							},
							{ deliverAs: "steer", triggerTurn: true },
						);
					} catch (error) {
						questionsQueued = Math.max(0, questionsQueued - 1);
						questionFrom = previousFrom;
						teams.settleAction(action, "failed", error instanceof Error ? error.message : String(error));
						throw error;
					}
					teams.settleAction(action, "accepted-or-queued");
					scheduleRefresh();
					reply({ ok: true, text: "Question surfaced to the operator: the main chat reads it after its current step, or at once if it is idle. The answer arrives as a new message in your session — continue with independent work or end your turn." });
					return;
				}
				case "report": {
					if (me.duty !== "coordinator") throw new Error("Only the team's coordinator reports to the operator; report to the coordinator with team_msg.");
					if (!request.message?.trim()) throw new Error("A report must not be blank.");
					const report = request.message.length > QUESTION_CHARS ? `${request.message.slice(0, QUESTION_CHARS)}\n[truncated]` : request.message;
					const action = teams.recordAction(workerId, "report", "orchestrator", request.message);
					if (!activeCtx || !["tui", "rpc"].includes(activeCtx.mode)) {
						teams.settleAction(action, "failed", "no interactive parent session");
						throw new Error("The operator cannot be reached from this parent session mode; put the report in your final answer.");
					}
					sendToChat(
						{
							customType: "team-report",
							display: true,
							content: [
								`[Team report from coordinator ${me.role} (${me.workerId}), ${info.team.id} — ${info.team.name}${request.reportKind ? ` · ${request.reportKind}` : ""}]`,
								report,
								"",
								"(Informational: no action is requested. The coordinator asks questions as team-question messages.)",
							].join("\n"),
						},
						{ deliverAs: "followUp", triggerTurn: false },
					);
					teams.settleAction(action, "accepted-or-queued");
					scheduleRefresh();
					reply({ ok: true, text: "Report shown to the operator (a team-report message; it starts no turn and asks for nothing)." });
					return;
				}
				case "succeed": {
					if (me.duty !== "coordinator") throw new Error("Only the team's coordinator can start a successor.");
					const routing = teams.routingCoordinator(info.team.id, isLiveWorker);
					if (routing?.workerId !== me.workerId) throw new Error(`${routing ? `${routing.role} (${routing.workerId})` : "Another member"} is this team's coordinator now; only it starts successors.`);
					if (!request.to?.trim()) throw new Error("team_succeed needs the role of the member to succeed.");
					const text = await startSuccessor(me, info.team, request.to);
					reply({ ok: true, text });
					return;
				}
				case "ready": {
					const h = handovers.get(me.workerId);
					if (!h) throw new Error("No handover is pending for you; team_ready is only for a successor taking over.");
					// N10: never cut the old member off mid-reply; a turn in progress ends first (the retire timeout still applies).
					const old = agents.find((a) => a.id === h.oldId);
					if (old && !old.isSettled()) {
						h.ready = true;
						reply({ ok: true, text: `${h.oldRole} (${h.oldId}) is still in a turn (it may be answering you): it is retired as soon as that turn ends, or at the retire timeout. You now carry its work; its answer, if any, still reaches you.` });
						return;
					}
					retire(h, "ready");
					reply({ ok: true, text: `${h.oldRole} (${h.oldId}) is being retired; you now carry its work.` });
					return;
				}
				case "nudge": {
					if (me.duty !== "monitor" || !request.nudge) throw new Error("wake_nudge is the team monitor's tool.");
					const out = handleNudge(me.workerId, request.nudge);
					reply({ ok: true, text: out.text, details: out.details });
					return;
				}
			}
		} catch (error) {
			reply({ ok: false, text: String(error instanceof Error ? error.message : error) });
		}
	};
	/** Exact-ID lookup among retained workers only; never falls back to names. */
	const observeWorker = (id: string): WorkerObservation | undefined => {
		const a = agents.find((worker) => worker.id === id);
		return a && {
			status: a.status,
			taskOutcome: a.taskOutcome,
			error: a.error,
			processAlive: a.processAlive,
			settled: a.isSettled(),
			finished: a.isFinished(),
			model: a.model,
		};
	};
	/** Detached team views for tools now and the team workspace/widget later. */
	const teamViews = (): TeamView[] => teams.views(observeWorker);
	// ── Restore and resume ──────────────────────────────────────────────────
	// A worker's process never outlives its manager (a restart, reload or session switch
	// ends it), but its durable record (registry.ts) and its own backend session do. At
	// session_start every recorded worker that is not live comes back as a RestoredWorker:
	// listed, counted, read-only. agent_resume starts it again ON DEMAND, idle, in its own
	// backend session; nothing is ever resumed or continued automatically. An older Claude Code
	// worker (it ran the CLI's own tools) can't reopen its session: it continues on Sova's tools in
	// a new one (claude-workers.ts).
	/** Why a recorded worker cannot be resumed, or undefined. */
	const resumeRefusal = (m: FoldedWorkerManifest): string | undefined => {
		if (m.backend === CLAUDE_CODE_BACKEND) return undefined;
		if (adapters.get(m.backend).capabilities().resume !== "native") return `backend ${m.backend} cannot resume workers (its transcript adapter declares resume: none)`;
		if (!m.ref) return "no backend session was recorded for it (it never got that far)";
		if (m.backend !== "pi" && !backends.has(m.backend)) return `backend ${m.backend} is not loaded`;
		return undefined;
	};
	const removeWorker = (a: Worker) => {
		const index = agents.indexOf(a);
		if (index !== -1) agents.splice(index, 1);
		finished.delete(a);
		const group = groups.find((g) => g.id === a.groupId);
		if (group) {
			group.agents = group.agents.filter((w) => w !== a);
			if (!group.agents.length) groups.splice(groups.indexOf(group), 1);
		}
	};
	const idNumber = (id: string) => Number(/^ag_(\d+)$/.exec(id)?.[1] ?? Number.MAX_SAFE_INTEGER);
	/** In ID order, so a worker listed again (branch switch, failed resume) keeps its place. */
	const insertWorker = (a: Worker, label: string) => {
		const ordered = (list: Worker[]) => {
			const at = list.findIndex((w) => idNumber(w.id) > idNumber(a.id));
			if (at === -1) list.push(a); else list.splice(at, 0, a);
		};
		let group = groups.find((g) => g.id === a.groupId);
		if (!group) {
			group = { id: a.groupId, label, createdAt: a.startedAt, agents: [] };
			groups.push(group);
		}
		ordered(group.agents);
		ordered(agents);
	};
	/** List the restored workers recorded on the active branch; the others only count toward the Σ. */
	const applyBranch = (ctx: ExtensionContext) => {
		if (shuttingDown) return;
		const branch = ctx.sessionManager.getBranch?.() ?? ctx.sessionManager.getEntries();
		const active = new Set(branch.map((e) => e.id).filter((id): id is string => typeof id === "string"));
		const { manifests } = readWorkerManifests(ctx.sessionManager.getEntries(), { activeEntryIds: active });
		for (const a of [...agents]) if (isRestored(a) && !manifests.get(a.id)?.onActiveBranch) removeWorker(a);
		const listed = [...restoredViews.values()]
			.filter(({ manifest }) => manifests.get(manifest.workerId)?.onActiveBranch && !agents.some((a) => a.id === manifest.workerId))
			.sort((x, y) => idNumber(x.manifest.workerId) - idNumber(y.manifest.workerId));
		for (const { manifest, view } of listed)
			insertWorker(new RestoredWorker(manifest, view, resumeRefusal(manifest)), `${manifest.groupId ?? "run_restored"} · restored`);
		refresh();
	};
	let restoreGeneration = 0;
	/** Rebuild earlier processes' workers from every branch's records and their transcripts. */
	const restoreWorkers = async (ctx: ExtensionContext): Promise<void> => {
		const generation = ++restoreGeneration;
		const { manifests } = readWorkerManifests(ctx.sessionManager.getEntries());
		const pending = [...manifests.values()].filter((m) => !agents.some((a) => a.id === m.workerId));
		// Reads are independent and never throw (viewWorker); the list appears once all are in.
		const views = await Promise.all(pending.map(async (manifest) => ({ manifest, view: await viewWorker(manifest, adapters, { items: "tail", limit: 40 }) })));
		if (shuttingDown || generation !== restoreGeneration) return;
		for (const entry of views) if (!agents.some((a) => a.id === entry.manifest.workerId)) restoredViews.set(entry.manifest.workerId, entry);
		applyBranch(ctx);
	};
	/**
	 * A worker's recorded conversation, or the same conversation found by its session id beside this
	 * session's own file when the recorded path is gone: a chat whose home moved to another device keeps
	 * every conversation of its team in one folder, under pi's own file names (§app.transport/arrival).
	 */
	const sessionFileHere = (ctx: ExtensionContext, locator: string, sessionId: string | undefined): string => {
		if (fs.existsSync(locator)) return locator;
		const own = ctx.sessionManager.getSessionFile?.();
		if (!own) return locator;
		const dir = path.dirname(own);
		const name = path.basename(locator);
		if (fs.existsSync(path.join(dir, name))) return path.join(dir, name);
		if (!sessionId) return locator;
		try {
			const hit = fs.readdirSync(dir).find((n) => n.endsWith(`_${sessionId}.jsonl`));
			return hit ? path.join(dir, hit) : locator;
		} catch {
			return locator;
		}
	};
	/** How long a resumed worker may take to come up idle (pi startup, Claude initialize). */
	const RESUME_READY_MS = 180_000;
	const resumingIds = new Set<string>();
	/** A continued older Claude Code worker's earlier transcript, for the resume's answer. */
	const continuedFiles = new Map<string, string | undefined>();
	/**
	 * agent_resume and /agent-resume: start a recorded worker again in its own backend session,
	 * IDLE — no prompt is sent and no completion is announced; the next steer is its next task.
	 * The parent's CURRENT sandbox and remote state apply, exactly as at spawn (spawnBatch). A
	 * team member's history team becomes live again and gets a fresh mailbox. Resolves once the
	 * worker is waiting; on failure the earlier entry stays and the reason is thrown.
	 */
	const resumeWorker = async (ctx: ExtensionContext, rawId: string, signal?: AbortSignal): Promise<Worker> => {
		const id = rawId.trim();
		if (!/^ag_\d+$/.test(id)) throw new Error(`Resume takes one worker ID (ag_NN); got "${rawId.trim().slice(0, 80)}".`);
		if (resumingIds.has(id)) throw new Error(`${id} is already being resumed.`);
		const current = agents.find((a) => a.id === id);
		if (current && !current.isFinished()) throw new Error(`${id} is live (${current.status}); use agent_steer to give it work.`);
		const ejectedAt = teams.ejectedAt(id);
		if (ejectedAt !== undefined) throw new Error(`Cannot resume ${id}: it was ejected from its team at ${ejectedStamp(ejectedAt)} and holds no seat.`);
		const manifest = readWorkerManifests(ctx.sessionManager.getEntries()).manifests.get(id);
		if (!manifest) throw new Error(`No record of ${id} in this session; only workers recorded in this session file can be resumed.`);
		const refusal = resumeRefusal(manifest);
		if (refusal) throw new Error(`Cannot resume ${id}: ${refusal}.`);
		const launch = (manifest.launch ?? {}) as Partial<WorkerLaunchSpec>;
		const pick = <T,>(value: T | undefined, key: string) => (value === undefined ? {} : { [key]: value });
		// An older Claude Code worker continues as today's: Sova's tools, what still means something of its options.
		const continuing = manifest.backend === CLAUDE_CODE_BACKEND;
		const spec = {
			// The worker's own session holds its history; the task is only its label here.
			prompt: manifest.spec?.taskPreview?.trim() || `(resumed ${id})`,
			name: manifest.name ?? manifest.team?.role ?? id,
			...(manifest.backend === "pi" ? {} : { backend: manifest.backend }),
			...pick(launch.model ?? manifest.spec?.model, "model"),
			...pick(launch.effort ?? manifest.spec?.effort, "effort"),
			...pick(continuing ? continuationTools(launch.tools ?? manifest.spec?.tools) : launch.tools ?? manifest.spec?.tools, "tools"),
			...pick(launch.systemPrompt, "systemPrompt"),
			...pick(launch.mcpServers, "mcpServers"),
			...pick(launch.agentType, "agentType"),
			...pick(launch.cwd ?? manifest.spec?.cwd, "cwd"),
			wake: manifest.spec?.wake ?? true,
			...pick(launch.extensions, "extensions"),
			...pick(continuing ? continuationOptions(launch.backendOptions) : launch.backendOptions, "backendOptions"),
			...(launch.useWorktreeConfig === true ? { useWorktreeConfig: true } : {}),
		} as Spec;
		// Team membership: its history team becomes live again (as when a member is reattached).
		let team: BatchRequest["team"];
		if (manifest.team && teams.adoptHistoryTeam(manifest.team.teamId)) {
			const teamName = teamViews().find((t) => t.id === manifest.team!.teamId)?.name ?? manifest.team.teamId;
			// Its duty and routing come from the team's recorded members (a coordinator duty makes the team coordinated).
			const recorded = teams.memberInfo(id);
			const duty = recorded?.member.duty;
			const agreed = recorded?.team.coordination?.agreed;
			team = {
				teamId: manifest.team.teamId, teamName, ...(agreed ? { agreed: { drafts: agreed } } : {}), ...(recorded?.team.coordination?.review ? { review: { draft: recorded.team.coordination.review } } : {}),
				members: [{
					role: manifest.team.role, orchestrator: manifest.team.orchestrator === true || launch.orchestrator === true,
					...(duty ? { duty } : {}), ...(recorded?.team.coordination && duty !== "coordinator" ? { coordinated: true } : {}),
				}],
			};
			ensureMailbox();
		}
		// What it spent before: its listed entry's lifetime, or its off-branch view. An evicted
		// worker's usage is already in evictedUsage, so it carries no base.
		const view = restoredViews.get(id);
		const base = current
			? lifetimeUsage(current)
			: view ? { input: view.view.usage.input, output: view.view.usage.output, cacheRead: view.view.usage.cacheRead, cacheWrite: view.view.usage.cacheWrite, cost: view.view.usage.cost ?? 0, turns: view.view.usage.turns ?? 0 } : undefined;
		// Its first spawn, kept across the resume: the listed entry's, else its view's transcript
		// start, else the first record's time.
		const startedAt = current?.startedAt ?? view?.view.summary?.startedAt ?? manifest.firstAt;
		const groupLabel = current ? (groups.find((g) => g.id === current.groupId)?.label ?? `${current.groupId} · resumed`) : `${manifest.groupId ?? "run_restored"} · resumed`;
		// Its own session, or for a continuation a new one, seeded with the handoff before the worker opens it.
		let identity: { sessionFile?: string; sessionId?: string };
		let seeded: string | undefined;
		let earlier: string | undefined;
		if (continuing) {
			const old = view?.view ?? (manifest.ref ? await viewWorker(manifest, adapters, { items: "none" }) : undefined);
			earlier = old?.summary?.found ? old.summary.file : undefined;
			const local = resolvePath(launch.cwd ?? manifest.spec?.cwd ?? ctx.cwd, ctx.cwd);
			const dir = fs.existsSync(local) ? local : ctx.cwd;
			const text = continuationMessage({
				id, name: spec.name ?? id, ...(manifest.team?.role ? { role: manifest.team.role } : {}),
				...(earlier ? { transcript: earlier } : {}),
				...(manifest.spec?.taskPreview ? { task: manifest.spec.taskPreview } : {}),
				lastOutput: current?.finalOutput() || old?.summary?.lastAssistantText || "",
			});
			try {
				// A helper of a chat with a home continues in that home's sessions/ (Sova sets SOVA_CHAT_HOME), else in pi's folder.
				const home = process.env.SOVA_CHAT_HOME;
				seeded = seedContinuationSession(home && path.isAbsolute(home) ? path.join(home, "sessions") : path.join(agentDir(), "sessions", sessionDirName(dir)), dir, text, CURRENT_SESSION_VERSION);
			} catch (error) {
				throw new Error(`Cannot resume ${id}: could not write its new session (${error instanceof Error ? error.message : String(error)}).`);
			}
			identity = { sessionFile: seeded };
		} else {
			const ref = manifest.ref!;
			identity = ref.kind === "pi-session-file"
				? { sessionFile: sessionFileHere(ctx, ref.locator, ref.sessionId), ...(ref.sessionId ? { sessionId: ref.sessionId } : {}) }
				: { sessionId: ref.locator };
		}
		resumingIds.add(id);
		// Never two entries with one ID (the live record refuses duplicate IDs): the earlier one
		// steps aside while the new process starts, and comes back if it fails.
		if (current) removeWorker(current);
		let worker: Worker | undefined;
		try {
			const group = await spawnBatch(ctx, {
				specs: [spec], team, need: { kind: "resume", id },
				resume: { id, groupId: manifest.groupId ?? current?.groupId ?? "run_restored", groupLabel, ...identity, ...(startedAt ? { startedAt } : {}) },
			}, signal);
			const started = group.agents[0];
			if (!started) throw new Error(`Could not resume ${id}: no worker started`);
			worker = started;
			if (base) usageBase.set(worker, base);
			// The label it ran under until the runner reports its own model. A listed entry already
			// carries it (resolved at restore, or reported by its last runner). A continuation runs on
			// its new provider ref, which it keeps.
			const model = continuing ? undefined : current?.model ?? resolvedModel(manifest, view?.view);
			if (model) worker.model = model;
			const deadline = Date.now() + RESUME_READY_MS;
			while (worker.status !== "waiting" && !worker.isFinished() && Date.now() < deadline) {
				if (signal?.aborted) throw new Error(`Stopped waiting for ${id}; it is still starting (inspect with agent_list).`);
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
			if (worker.status !== "waiting") {
				const reason = worker.error ?? (worker.isFinished() ? `it ended (${worker.status})` : `not ready within ${RESUME_READY_MS / 1000}s`);
				const failed = worker;
				worker = undefined;
				removeWorker(failed);
				if (!failed.isFinished()) void failed.kill("resume did not come up");
				throw new Error(`Could not resume ${id}: ${reason}`);
			}
			// A continuation's session is the one seeded for it, whether or not its runner has said so yet.
			if (continuing && !worker.sessionFile) worker.sessionFile = seeded;
			registry.resumed(worker, workerModes.get(worker), continuing
				? { launch: launches.get(worker), from: { backend: manifest.backend, ...(manifest.ref ? { ref: manifest.ref } : {}) } }
				: undefined, workerPlans.get(worker));
			if (continuing) continuedFiles.set(id, earlier);
			restoredViews.delete(id);
			wakeRejoinedMonitor(worker);
			return worker;
		} catch (error) {
			if (!worker && current && !agents.some((a) => a.id === id)) insertWorker(current, groupLabel);
			if (!worker && seeded) fs.rmSync(seeded, { force: true });
			throw error;
		} finally {
			resumingIds.delete(id);
			refresh();
		}
	};
	const resumedText = (a: Worker) => [resumedHow(a), ...handedLines([a])].join("\n");
	const resumedHow = (a: Worker) => {
		const paused = pausedMonitorTeam(a.id);
		if (continuedFiles.has(a.id)) {
			const earlier = continuedFiles.get(a.id);
			continuedFiles.delete(a.id);
			return `Resumed ${a.id} (${a.name}) on Sova's tools in a new session ${a.sessionFile ?? ""}, continuing its Claude Code session ${earlier ?? "(no transcript found)"}; nothing was sent to it. Give it work with agent_steer.${paused ? ` It is the monitor of ${paused}, which is paused: it was sent its resume check.` : ""}`;
		}
		return paused
			? `Resumed ${a.id} (${a.name}) in its own ${a.backend ?? "pi"} session ${a.sessionFile ?? a.sessionId ?? ""}. It is the monitor of ${paused}, which is paused: it was sent its resume check, since its wake_nudges ended with the earlier parent.`
			: `Resumed ${a.id} (${a.name}) idle in its own ${a.backend ?? "pi"} session ${a.sessionFile ?? a.sessionId ?? ""}; nothing was sent to it. Give it work with agent_steer.`;
	};
	registerFamilyTool({
		name: "agent_resume",
		label: "Resume Subagent",
		description:
			"Bring back a worker listed as restored (its process ended with an earlier server, reload or session) by starting it again in its OWN backend session: pi reopens its session file. An older Claude Code worker (it ran the Claude Code CLI's own tools) continues on Sova's tools in a new session whose first message hands its work over. It comes back idle (waiting) with its history; nothing is sent to it and no completion is reported, so use agent_steer to give it work. The session's current sandbox and remote state apply, as at spawn; a team member rejoins its team. Refused for a live worker, an unknown ID, or a backend that cannot resume.",
		promptSnippet: "Resume a restored subagent idle in its own session",
		parameters: Type.Object({ id: Type.String({ pattern: "^ag_\\d+$", description: "Exact worker ID (ag_NN)." }) }, { additionalProperties: false }),
		async execute(_id, params, signal, _update, ctx) {
			context(ctx);
			const a = await resumeWorker(ctx, params.id, signal);
			return result(resumedText(a), { id: a.id, backend: a.backend ?? "pi", status: a.status, sessionFile: a.sessionFile, sessionId: a.sessionId });
		},
	});
	// The same operation for Sova's Resume Worker button (POST /api/workers/resume calls this
	// handler directly): args "<ag_NN>"; resolves once the worker is idle, throws the reason.
	pi.registerCommand("agent-resume", {
		description: "Resume a restored subagent idle in its own session: /agent-resume ag_NN",
		handler: async (args: string, ctx: ExtensionContext) => {
			context(ctx);
			const a = await resumeWorker(ctx, args);
			if (ctx.hasUI) {
				try { ctx.ui.notify(resumedText(a), "info"); } catch { /* The UI may be gone. */ }
			}
		},
	});
	registerFamilyTool({
		name: "agent_models",
		label: "Subagent Models",
		description: "Discover loaded worker backends and their exact model IDs. Pi models come from this session's active registry, including extension/cloud providers; Claude models are Sova's Claude catalog. Search natural names such as 'deepseek 4.1 flash'. No model task is started. Returns up to limit matches and backend discovery errors explicitly. Rows marked 'vision' accept image input; a worker on a model without that marker cannot look at images.",
		promptSnippet: "Discover subagent backends, model IDs, and Claude effort options",
		promptGuidelines: ["Use agent_models to resolve requested subagent model names; do not guess IDs or search a separate Pi CLI registry."],
		parameters: Type.Object({ query: Type.Optional(Type.String()), backend: Type.Optional(Nonempty), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })) }),
		async execute(_id, params, signal, _update, ctx) {
			context(ctx);
			const catalog = await modelCatalog(ctx, params.backend, signal);
			const matches = matchingModels(catalog.models, params.query);
			const selected = matches.slice(0, params.limit ?? 30);
			// A search only Claude's models would have answered says why it found none; a plain list never names them.
			if (!catalog.claude && !params.backend && params.query?.trim() && !matches.length && matchingModels(claudeChoices().map((m) => ({ ...m, backend: CLAUDE_CODE_BACKEND })), params.query).length)
				catalog.errors.push({ backend: CLAUDE_CODE_BACKEND, error: NO_CLAUDE_LOGIN });
			return result([
				`Loaded backends: ${catalog.backends.join(", ")}`,
				...selected.map(model => `${model.backend} · ${model.id} · ${model.name}${model.efforts?.length ? ` · effort: ${model.efforts.join(", ")}` : ""}${model.vision ? " · vision" : ""}`),
				selected.length ? `${selected.length} of ${matches.length} matches.` : "No matching models. Try a broader query or check discovery errors below.",
				...catalog.errors.map(error => `${error.backend}: ${error.error}`),
			].join("\n"), { models: selected, totalMatches: matches.length, backends: catalog.backends, errors: catalog.errors });
		},
	});
	registerFamilyTool({
		name: "agent_spawn",
		label: "Spawn Subagents",
		// Spawns are read back from this tool's recorded calls and results (the timeline, the worker cards):
		// a call another tool made has none.
		exposure: "model-only",
		description:
			`Start independent background agents (backend defaults to pi; claude-code runs a Claude model on Sova's tools); returns IDs without waiting for tasks. Use agent_list/agent_transcript to inspect, agent_steer to redirect or queue follow-ups, agent_kill to stop, agent_wait when results are needed. Settled workers wake you when idle (wake=true, default). Workers share the filesystem. fork=true copies conversation history; extensions loads listed Pi extensions. Limits: no per-request limit; this chat runs at most ${MAX_LIVE} workers at once, idle ones and team members (a team's coordinator and monitor included) counted, and a request that would pass that is refused before anything starts. agents is a list of agent objects; backend, model, effort, cwd, wake, tools, systemPrompt, backendOptions, extensions and useWorktreeConfig given beside agents apply to every agent that leaves them out (refused if one sets a different value); name, count, fork and agentType go inside each agent.`,
		promptSnippet: "Spawn background subagents (non-blocking) and manage them by id",
		promptGuidelines: [
			"Use agent_spawn for one focused job, or a batch of focused jobs that don't depend on each other.",
			"Use agent_models to find requested worker models by name before spawning when the exact ID is unknown; it uses this session's registry, not a separate CLI search.",
			"Use agent_wait only when you genuinely need a subagent's result before continuing; by default a finished subagent wakes you with its result when you are idle.",
			"Tell a worker whose report may run past about 3,500 characters to write it to a file and end with that file's path plus a short summary; the completion message quotes only the first 4,000 characters.",
			"Pass fork: true for conversation history.",
			"A worker starts only in this session's cwd or inside an active worktree the session tracks (the worktree tool); a pi worker started inside a worktree can write only there. useWorktreeConfig: true runs a pi worker on that worktree's own .agent.",
			"While this session's spec minor mode is on, every worker you start (a team's monitor excepted) gets the spec block and a worker note in its system prompt: brief it with the relevant passages, not the discipline.",
			"Use agent_spawn with backend: \"claude-code\" to run a Claude model: it uses Sova's Claude model IDs (agent_models lists them, e.g. claude-opus-5-6, claude-sonnet-5-6; Sonnet when omitted), effort low..max (medium when omitted) and Sova's tools (Claude's names Read, Bash, Edit, Write, Grep, Glob, LS are accepted; all seven when omitted). It does not inherit the parent's model, effort or tools. backendOptions.permissionMode plan keeps it read-only.",
			"Do not assume a queued follow-up has executed; inspect agent_list or agent_transcript.",
			`There is no per-request limit, but this chat runs at most ${MAX_LIVE} workers at once (idle ones and every team member included); stop idle workers you no longer need with agent_kill before a large spawn. Sova never stops one for you.`,
		],
		parameters: Type.Object(
			{
				...AgentSpec.properties,
				prompt: Type.Optional(Nonempty),
				agents: Type.Optional(Type.Union([Type.Array(AgentSpec, { minItems: 1 }), Type.String()], { description: "A list of agent objects (a JSON string of that list is read as the list)." })),
				groupLabel: Type.Optional(Nonempty),
			},
			{ additionalProperties: false },
		),
		prepareArguments: (args: unknown) => readSpawnArgs(args) as never,
		async execute(_id, raw, signal, _update, ctx) {
			context(ctx);
			signal?.throwIfAborted();
			const params = readSpawnArgs(raw) as Omit<typeof raw, "agents"> & { agents?: Spec[] };
			if (Boolean(params.agents) === Boolean(params.prompt))
				throw new Error("Provide exactly one of agents or prompt.");
			if (
				params.agents &&
				[
					params.name,
					params.review,
					params.backend,
					params.backendOptions,
					params.count,
					params.model,
					params.effort,
					params.tools,
					params.mcpServers,
					params.systemPrompt,
					params.agentType,
					params.cwd,
					params.wake,
					params.extensions,
					params.fork,
					params.useWorktreeConfig,
				].some((x) => x !== undefined)
			) {
				throw new Error("Shorthand options cannot be combined with agents; put them inside each agent.");
			}
			const specs: Spec[] = params.agents ?? [{ ...params, prompt: params.prompt! }];
			const group = await spawnBatch(ctx, { specs, groupLabel: params.groupLabel, need: { kind: "agents" } }, signal);
			const { id: groupId, label } = group;
			// The batch is in the order of its specs, each as often as its count says.
			const of = specs.flatMap((spec) => Array.from({ length: spec.count ?? 1 }, () => spec.review));
			const reviewers = group.agents.flatMap((a, i): [Worker, string][] => (of[i] === undefined ? [] : [[a, of[i]]]));
			return result(
				[
					`Started ${group.agents.length} background subagent(s) in ${groupId} (${label}). Task acceptance is asynchronous; inspect status for startup failures.`,
					...retiredWebLines(specs),
					...handedLines(group.agents),
					...reviewers.map(([a, draft]) => reviewerLine(`${a.name} (${a.id})`, draft)),
					remoteNotice(ctx),
					sharedFolderLine(),
					...unverifiedClaudeModels(group.agents),
					...group.agents.map(
						(a) =>
							`${a.id}  ${a.name}  ${a.status}  backend=${a.backend ?? "pi"}  model=${a.model ?? "child default"}  effort=${a.effort ?? "default"}${a.forked ? "  forked" : ""}${listedExtensions(a).length ? `  extensions=${listedExtensions(a).join(",")}` : ""}${a.wake ? "" : "  wake=false"}`,
					),
					"You are not blocked. Inspect with agent_list/agent_transcript; /agents opens the monitor.",
					group.agents.some((a) => a.wake)
						? "Workers with wake (the default) start a turn for you when they settle while you are idle, so you can simply end this turn."
						: "wake=false: results arrive with your next turn; use agent_wait if you need them sooner.",
				].filter(Boolean).join("\n"),
				{ groupId, label, spawned: group.agents.map((a) => ({ id: a.id, name: a.name, backend: a.backend ?? "pi", model: a.model })) },
			);
		},
	});

	/** A Claude Code worker started on an id Sova's Claude catalog doesn't know: still used, and said so. */
	const unverifiedClaudeModels = (started: readonly Worker[]): string[] => [
		...new Set(started.filter((a) => a.model?.startsWith("claude-code-cli/")).map((a) => unverifiedClaudeNote(claudeBareId(a.model!))).filter((n): n is string => !!n)),
	];
	const listUsage = (a: Worker) => {
		if (isRestored(a) && a.usageSource === "none") return "usage unavailable";
		const u = lifetimeUsage(a);
		const asOf = isRestored(a) && a.usageAsOf ? ` (as of ${new Date(a.usageAsOf).toISOString().slice(11, 16)} UTC)` : "";
		return `${u.turns} turns · ↑${Math.round(u.input)} ↓${Math.round(u.output)}${asOf}`;
	};
	const restoredNote = (a: Worker) => {
		if (!isRestored(a)) return "";
		const refusal = resumeRefusal(a.manifest);
		return ` · restored after a restart${a.interruptedAt ? ", interrupted mid-task" : ""}; ${refusal ? `cannot resume: ${refusal}` : "agent_resume brings it back idle"}`;
	};
	registerFamilyTool({
		name: "agent_list",
		label: "List Subagents",
		description:
			"List subagents grouped by run, with status, model and usage. Output capped at 47,000 bytes/2000 lines with full snapshot path.",
		parameters: Type.Object({}),
		async execute(_id, _params, _signal, _update, ctx) {
			context(ctx);
			return result(
				[retentionNotice(), remoteNotice(ctx), groups.length
					? groups
							.map((g) =>
								[
									`${g.id} — ${g.label}`,
									...g.agents.map(
										(a) =>
											`  ${a.id} ${a.name} [${a.backend ?? "pi"}] ${a.status}${a.taskOutcome ? `/${a.taskOutcome}` : ""} ${a.model ?? "child default"} · ${listUsage(a)}${a.error ? ` · error: ${a.error}` : ""}${workerSandbox.has(a) ? ` · sandbox: ${workerSandbox.get(a)}` : ""}${restoredNote(a)}${outsideWorktrees.has(a.id) ? " · outside this session's worktrees (adopted after a restart; kept running)" : ""}`,
									),
								].join("\n"),
							)
							.join("\n\n") +
							"\n\nwaiting = idle and steerable (check task outcome); stopping = terminating; done/killed = process ended; error = failure (cleanup may still be in progress); restored = no process since a restart (agent_resume)."
					: "No subagents have been spawned."].filter(Boolean).join("\n\n"),
				{
					agents: agents.map((a) => ({
						id: a.id,
						groupId: a.groupId,
						name: a.name,
						backend: a.backend ?? "pi",
						status: a.status,
						taskOutcome: a.taskOutcome,
						processAlive: a.processAlive,
						settled: a.isSettled(),
						model: a.model,
						sessionFile: a.sessionFile,
						sessionId: a.sessionId,
						error: a.error,
						// Lifetime: a resumed worker's earlier processes included.
						usage: { ...a.usage, ...lifetimeUsage(a) },
						...(isRestored(a) ? { restored: true, usageSource: a.usageSource, resumable: resumeRefusal(a.manifest) === undefined, ...(a.interruptedAt ? { interruptedAt: a.interruptedAt } : {}) } : {}),
						...(outsideWorktrees.has(a.id) ? { outsideWorktrees: true } : {}),
					})),
				},
			);
		},
	});
	registerFamilyTool({
		name: "agent_transcript",
		label: "Read Subagent",
		description:
			`Read current-task output, or retained in-memory transcript with full=true (not necessarily complete history). The current task's final answer is returned whole, in pages of up to ${FINAL_ANSWER_PAGE_CHARS} chars: a longer answer carries a header with its total size, this page's range and the next offset to pass. offset/limit (chars) select a page. While a worker is still working, returns bounded recent tool activity instead of a final answer. full=true puts any snapshot path first and the final answer (when it fits) before the retained items; every result stays under ${TOOL_TEXT_MAX_CHARS} chars. sessionFile identifies canonical history when available; otherwise sessionId identifies the backend session.`,
		parameters: Type.Object({
			id: Nonempty,
			full: Type.Optional(Type.Boolean()),
			offset: Type.Optional(Type.Integer({ minimum: 0, description: "Character offset into the current task's final answer (default 0). Ignored with full=true." })),
			limit: Type.Optional(Type.Integer({ minimum: 1, maximum: FINAL_ANSWER_PAGE_CHARS, description: `Characters of the final answer to return (default and maximum ${FINAL_ANSWER_PAGE_CHARS}). Ignored with full=true.` })),
		}),
		async execute(_id, params, _signal, _update, ctx) {
			context(ctx);
			const a = findAgent(params.id);
			const answer = a.finalOutput();
			const details = {
				id: a.id,
				backend: a.backend ?? "pi",
				status: a.status,
				taskOutcome: a.taskOutcome,
				error: a.error,
				sessionFile: a.sessionFile,
				sessionId: a.sessionId,
				transcriptOmitted: a.transcriptOmitted ? { ...a.transcriptOmitted } : undefined,
				usage: { ...a.usage },
			};
			if (params.full) {
				const jobs = stillRunningOf(a);
				const header = `${a.id} (${a.name}) — ${a.status}\nSession: ${a.sessionFile ?? a.sessionId ?? "unavailable"}${a.transcriptOmitted?.items ? `\n[Retained transcript: ${a.transcriptOmitted.items} earlier item(s) omitted, approximately ${a.transcriptOmitted.approxBytes} bytes.]` : ""}${jobs ? `\n${jobs}` : ""}`;
				const items = a.transcript.map((t) => `[${t.kind}${t.toolName ? `:${t.toolName}` : ""}] ${t.text}`).join("\n");
				return toolResult(fullTranscriptText(a.id, header, answer, items), { ...details, finalAnswerChars: answer.length, retention: retention() }, true);
			}
			// No answer yet: the bounded summary (recent activity or the no-output line).
			if (!answer) return result(summary(a), details);
			const { text, page } = finalAnswerPage(a.id, summaryHeader(a), answer, params.offset, params.limit, params.offset !== undefined || params.limit !== undefined);
			const jobs = stillRunningOf(a);
			return toolResult(jobs ? `${text}\n\n${jobs}` : text, { ...details, finalAnswer: page, retention: retention() }, true);
		},
	});
	registerFamilyTool({
		name: "agent_steer",
		label: "Steer Subagent",
		description:
			"Send instructions to a live worker. mode=redirect changes the current task (Pi's normal steering). mode=followUp queues work after the current task. Omitted mode preserves backend default steering. Idle workers start a fresh task. Acknowledgment means accepted or queued, not executed or completed. Cancelling acceptance waiting, or Sova's server not answering, does not stop the worker and may leave delivery unknown; inspect status/transcript before retrying.",
		parameters: Type.Object({ id: Nonempty, message: Nonempty, mode: Type.Optional(StringEnum(["redirect", "followUp"] as const)) }),
		async execute(_id, params, signal, _update, ctx) {
			context(ctx);
			signal?.throwIfAborted();
			if (!params.message.trim()) throw new Error("Instructions must not be blank.");
			const a = findAgent(params.id);
			const accepted = await steerWorker(a, params.message, params.mode, signal, "parent");
			if (!accepted.ok) throw new Error(accepted.unknown ? `Steer to ${a.id}: ${accepted.reason}` : `Cannot steer ${a.id}: ${accepted.reason}`);
			return result(`Accepted or queued new instructions for ${a.id} (${a.name}); this does not confirm execution or completion.${accepted.handed ? ` ${accepted.handed}` : ""}`, { id: a.id, steerCount: a.steerCount });
		},
	});
	registerFamilyTool({
		name: "agent_kill",
		label: "Kill Subagent",
		description:
			"Stop subagents by id or a list of ids, one run, or all live subagents. Waits for child termination. Each listed id is reported (stopped, already finished, not running (restored), failed to stop, or unknown); one that is unknown or fails to stop doesn't stop the others.",
		parameters: Type.Object({
			id: Type.Optional(Nonempty),
			ids: Type.Optional(Type.Array(Nonempty, { minItems: 1 })),
			group: Type.Optional(Nonempty),
			all: Type.Optional(Type.Boolean()),
			reason: Type.Optional(Type.String()),
		}),
		async execute(_id, params, _signal, _update, ctx) {
			context(ctx);
			const byId = params.id !== undefined || params.ids !== undefined;
			if ([byId, Boolean(params.group), params.all === true].filter(Boolean).length !== 1)
				throw new Error("Provide exactly one of id (or ids), group, or all:true.");
			const reason = params.reason ?? "stopped by the main agent";
			// id and ids name workers alike: merged, each named once.
			if (byId) return killByIds([...new Set([...(params.id !== undefined ? [params.id] : []), ...(params.ids ?? [])])], reason);
			// Only published workers are targets. Unpublished rollback workers (IDs
			// never returned by a failed agent_spawn) already have termination in
			// progress; they are reported, not listed, and shutdown still owns them.
			const targets = params.group ? [...findGroup(params.group).agents] : agents.filter((a) => !a.isFinished());
			await Promise.all(targets.map((a) => killWorker(a, reason, "parent")));
			refresh();
			const rollbackPending = [...rollingBack].filter((a) => !a.isFinished()).length;
			return result(
				[
					targets.map((a) => `${a.id} (${a.name}) — ${a.status}`).join("\n") || "No live subagents.",
					params.all && rollbackPending
						? `${rollbackPending} unpublished worker(s) from a failed spawn are still terminating; they are not listed and still count toward the live cap until termination is confirmed.`
						: "",
				].filter(Boolean).join("\n"),
				{ killed: targets.map((a) => a.id), ...(params.all ? { rollbackPending } : {}) },
			);
		},
	});
	registerFamilyTool({
		name: "agent_wait",
		label: "Wait For Subagents",
		description:
			"Wait for current tasks, not child process exits. Failed tasks also settle; inspect each error. Timeout/cancellation does not stop workers. A team question or a message from the user ends the wait early: deal with it, then wait again. Output capped at 47,000 bytes/2000 lines with full snapshot path.",
		parameters: Type.Object({
			ids: Type.Optional(Type.Array(Nonempty, { minItems: 1 })),
			group: Type.Optional(Nonempty),
			timeoutSeconds: Type.Optional(Type.Number({ minimum: 0, maximum: 3600, default: 600 })),
		}),
		async execute(_id, params, signal, update, ctx) {
			context(ctx);
			if (params.ids && params.group) throw new Error("Provide ids or group, not both.");
			const targets = params.ids
				? [...new Set(params.ids.map(findAgent))]
				: params.group
					? [...findGroup(params.group).agents]
					: agents.filter((a) => !a.isSettled());
			if (!targets.length) return result("Nothing to wait for — all current tasks have settled.");
			const timeout = params.timeoutSeconds ?? 600;
			if (!Number.isFinite(timeout) || timeout < 0 || timeout > 3600)
				throw new Error("timeoutSeconds must be between 0 and 3600.");
			const deadline = Date.now() + timeout * 1000;
			// The returned summaries are the parent's copy of these targets' settles (see onSettled).
			for (const a of targets) collecting.set(a.id, (collecting.get(a.id) ?? 0) + 1);
			// A steer waiting for the chat ends the wait, one queued before it started included. A user's
			// steer counts only while pi still holds a message (an input handler may have taken it).
			const steeredBy = () =>
				questionsQueued > 0
					? `a team question from ${questionFrom}`
					: userSteersQueued > 0 && ctx.hasPendingMessages()
						? "a message from the user"
						: undefined;
			try {
				while (!signal?.aborted && Date.now() < deadline && targets.some((a) => !a.isSettled()) && !steeredBy()) {
					update?.(
						result(
							`Waiting: ${targets
								.filter((a) => !a.isSettled())
								.map((a) => a.id)
								.join(", ")}`,
						),
					);
					await new Promise<void>((resolve) => {
						const finish = () => {
							clearTimeout(timer);
							signal?.removeEventListener("abort", finish);
							resolve();
						};
						const timer = setTimeout(finish, Math.min(500, Math.max(0, deadline - Date.now())));
						signal?.addEventListener("abort", finish, { once: true });
						if (signal?.aborted) finish();
					});
				}
				const outstanding = targets.filter((a) => !a.isSettled());
				const steer = !signal?.aborted && outstanding.length ? steeredBy() : undefined;
				const headline = signal?.aborted
					? "Cancelled wait; workers were not stopped."
					: steer
						? `Stopped waiting early: ${steer} is waiting for you. Deal with it, then go back to waiting (agent_wait); workers were not stopped. Still working: ${outstanding.map((a) => a.id).join(", ")}`
						: outstanding.length
							? `Timed out; still working: ${outstanding.map((a) => a.id).join(", ")}`
							: "All requested tasks settled (not necessarily successfully).";
				const answer = result([headline, ...targets.map(summary)].join("\n\n"), {
					cancelled: Boolean(signal?.aborted),
					timedOut: !signal?.aborted && !steer && outstanding.length > 0,
					...(steer ? { steered: steer } : {}),
					waited: targets.map((a) => ({ id: a.id, status: a.status, taskOutcome: a.taskOutcome, error: a.error })),
				});
				// A settled target's summary above is its latest settle: that one is reported, never sent again.
				for (const a of targets) coverSettle(a);
				return answer;
			} finally {
				for (const a of targets) releaseCollect(a);
			}
		},
	});

	/** Members ask the coordinator; only it reaches the main thread. */
	const COORDINATED_TOOLS_NOTE =
		"Members have team_msg/team_inbox/team_ask, but their team_ask questions go to the coordinator, not to you: only the coordinator's team_ask (a team-question message, read after your current step and ending any agent_wait; answer with agent_steer on its worker ID) and team_report (informational) reach the main thread. The coordinator also has team_roster/team_steer/team_succeed over this team; the monitor has team_roster and wake_nudge.";
	/** Q6: the main thread cut a team short by stopping its coordinator and monitor while a member still worked. */
	const KEEP_DUTIES_NOTE =
		"Do not stop (agent_kill) the coordinator or the monitor while any member is still working: the coordinator routes the team's reports and successions and the monitor watches context and usage. Once no member is working, stopping them is fine.";
	/** Every limit a team request meets, said before a call (team_create, team_add, the /team planning text). */
	const TEAM_LIMITS =
		`Limits: no per-request limit. A team seats ${MAX_TEAM_MEMBERS} members, the coordinator and monitor Sova adds included. This chat runs at most ${MAX_LIVE} workers at once, idle ones and every team member (coordinator and monitor included) counted; a request that would pass either is refused before anything starts, and Sova never stops a worker to make room. members must be a list of member objects (one role each). A member takes ${MEMBER_KEY_LIST}; count, fork, agentType and any other setting are refused (one member per role; agent_spawn for fork or agentType). Only the coordinator hands a member over to a successor (its team_succeed); once no coordinator is live, the main chat can start a replacement with team_succeed.`;
	const TEAM_NOTES = [
		"Declared ownership is advisory, not a lock; members share the filesystem.",
		COORDINATED_TOOLS_NOTE,
		"Steer or stop members with agent_steer/agent_kill using exact worker IDs; team_list shows roles beside actual status. No member can spawn, add or stop workers.",
		`A team seats ${MAX_TEAM_MEMBERS} members; team_eject releases an ended member's seat (its role stays taken).`,
		"Members are session-scoped: reload, session switch or quit stops them; agent_resume brings one back idle, rejoining its team.",
	];
	/** Runs inside spawnBatch before publication, so a failure rolls the batch back. */
	/** Each worker of a batch beside its member entry (index-parallel by construction). */
	const paired = <M>(workers: readonly Worker[], members: readonly M[]): [Worker, M][] =>
		workers.map((a, i) => {
			const m = members[i];
			if (m === undefined) throw new Error(`No member entry for ${a.id}.`);
			return [a, m];
		});
	const memberRecords = (members: readonly { chatTask?: string; readOnly?: true; role: string; ownedPaths: string[]; orchestrator: boolean; duty?: MemberDuty; successorOfId?: string; modelOverride?: PersistedMember["modelOverride"]; kind?: PersistedMember["kind"]; unbriefed?: true }[], group: AgentGroup, addedAt: number): PersistedMember[] =>
		paired(group.agents, members).map(([a, m]) => ({
			workerId: a.id,
			role: m.role,
			ownedPaths: [...m.ownedPaths],
			...(m.orchestrator ? { orchestrator: true } : {}),
			...(m.duty ? { duty: m.duty } : {}),
			...(m.successorOfId ? { successorOf: m.successorOfId } : {}),
			...(m.modelOverride ? { modelOverride: { ...m.modelOverride } } : {}),
			...(m.kind ? { kind: m.kind } : {}),
			...(m.unbriefed ? { unbriefed: true as const } : {}),
			...(m.chatTask ? { chatTask: m.chatTask } : {}),
			...(m.readOnly ? { readOnly: true as const } : {}),
			backend: a.backend ?? "pi",
			...(a.model === undefined ? {} : { model: a.model }),
			groupId: group.id,
			addedAt,
		}));
	/** Membership for spawnBatch; creating the mailbox root here keeps ad hoc workers free of it. */
	const teamRequest = (teamId: string, teamName: string, members: readonly TeamIdentity[], agreed?: { drafts: readonly string[]; roots?: readonly string[] }, review?: { draft: string; root?: string }): NonNullable<BatchRequest["team"]> => {
		ensureMailbox();
		return {
			teamId, teamName, ...(agreed ? { agreed } : {}), ...(review ? { review } : {}),
			members: members.map((m) => ({
				role: m.role, orchestrator: m.orchestrator, ...(m.duty ? { duty: m.duty } : {}), ...(m.last ? { last: true as const } : {}),
				...(m.coordinated ? { coordinated: true } : {}), ...(m.successorOf ? { successorOf: m.successorOf } : {}),
				...(m.unbriefed ? { unbriefed: true as const } : {}),
			})),
		};
	};
	/**
	 * Whether a new team builds from an agreed list (§app.teams/briefing): the drafts with one, by the hand-out's
	 * rule, in the work trees of the members the chat names, and those trees. Only while its workers get spec, on
	 * this machine. `args` as given: an argument list nobody can read is refused where it is read.
	 */
	const agreedTeam = (ctx: ExtensionContext, args: unknown): { drafts: string[]; roots: string[] } | undefined => {
		if (remoteSessionFor(ctx)) return undefined;
		pi.events?.emit(MODE_WORKER_DISCOVER_EVENT, { version: 1 });
		if (!modeWorker?.prompt || !modeWorker.minorModes.includes("spec")) return undefined;
		let params: { objective?: unknown; members: { prompt?: unknown; systemPrompt?: unknown; cwd?: unknown }[] };
		try { params = readTeamArgs(args, TEAM_CREATE_KEYS, true) as typeof params; } catch { return undefined; }
		const drafts = new Set<string>();
		const roots = new Set<string>();
		for (const m of params.members) {
			const root = specRootOf(resolvePath(typeof m.cwd === "string" ? m.cwd : ctx.cwd, ctx.cwd));
			if (root === undefined) continue;
			for (const name of draftsFor(root, [params.objective, m.prompt, m.systemPrompt].filter((t) => typeof t === "string").join("\n"))) {
				drafts.add(name);
				roots.add(root);
			}
		}
		return drafts.size ? { drafts: [...drafts].sort(), roots: [...roots] } : undefined;
	};
	/** The review team a chat asks for: its draft, and the one folder that holds it for everyone it names. */
	const reviewTeam = (ctx: ExtensionContext, draft: string, members: MemberList): { draft: string; root: string } => {
		checkReviewMembers(members, true);
		const roots = new Set(members.map((m) => reviewRoot(resolvePath(m.cwd ?? ctx.cwd, ctx.cwd), draft, m.role)));
		if (roots.size > 1) throw new Error(`A review team works on one copy of draft ${draft}, and these members start in ${roots.size}: ${[...roots].join(", ")}.`);
		return { draft, root: [...roots][0]! };
	};
	const refuseLast = (members: MemberList): void => {
		const m = members.find((m) => m.last);
		if (m) throw new Error(`${m.role}: last is for a review team only (review names the draft).`);
	};
	/** A member of such a team as it is created: its role alone, the chat's task kept for its coordinator. */
	const toDivide = (m: MemberList[number]): TeamMemberInput => ({ ...m, prompt: "", ...(m.prompt?.trim() ? { chatTask: m.prompt } : {}), ...(m.tools && !writesCode(m.tools) ? { readOnly: true as const } : {}) });
	/** The extensions a member was given, without its team tools. */
	const memberExtensions = (a: Worker): string[] => listedExtensions(a).filter((source) => source !== MEMBER_EXTENSION);
	const teamSpawnResult = (headline: string, teamId: string, group: AgentGroup, members: readonly PersistedMember[], extra: readonly string[] = [], as: StartedAs = "member") => {
		return result(
			[
				headline,
				...extra,
				...handedLines(group.agents, as),
				...unverifiedClaudeModels(group.agents),
				...paired(group.agents, members).map(([a, m]) =>
					`${a.id}  ${m.role}${dutyMark(m)}  ${a.status}  backend=${a.backend ?? "pi"}  model=${a.model ?? "child default"}  effort=${a.effort ?? "default"}  owns=${m.ownedPaths.join(",") || "none declared"}${memberExtensions(a).length ? `  extensions=${memberExtensions(a).join(",")}` : ""}${a.wake ? "" : "  wake=false"}`,
				),
				...TEAM_NOTES,
				`Only the coordinator reaches you — its completion (once no teammate is working), team_report messages (informational) and team-question messages. Other members report to it; you can simply end this turn. ${KEEP_DUTIES_NOTE}`,
			].join("\n"),
			{ teamId, groupId: group.id, members: paired(group.agents, members).map(([a, m]) => ({ workerId: a.id, role: m.role, backend: a.backend ?? "pi", model: a.model, ...(m.orchestrator ? { orchestrator: true } : {}), ...(m.duty ? { duty: m.duty } : {}) })) },
		);
	};
	/** team_add's spawn path, shared with team_succeed: validated, persisted and committed as one batch. */
	const addPrepared = async (ctx: ExtensionContext, prepared: ReturnType<TeamStore["prepareAdd"]>, signal: AbortSignal | undefined, need: RunningNeed, succeeds?: string) => {
		const addedAt = Date.now();
		const found = teams.find(prepared.teamId);
		const agreed = found.coordination?.agreed;
		let members: PersistedMember[] = [];
		const group = await spawnBatch(ctx, {
			specs: prepared.members.map((m) => m.spec as Spec),
			groupLabel: `${prepared.teamId} · ${prepared.name}`,
			namedText: found.objective,
			team: teamRequest(prepared.teamId, prepared.name, prepared.members, agreed && { drafts: agreed }, found.coordination?.review ? { draft: found.coordination.review } : undefined),
			briefs: prepared.members.map((m) => m.brief),
			...(succeeds === undefined ? {} : { succeeds }),
			need,
			beforeCommit: (group) => {
				members = memberRecords(prepared.members, group, addedAt);
				pi.appendEntry(TEAM_ENTRY_TYPE, teams.addEntry(prepared, members));
				teams.commitAdd(prepared, members);
				for (const entry of teams.assignmentEntries(prepared.teamId, members)) persistAssignment(entry);
			},
		}, signal);
		return { group, members };
	};
	/** A coordinated team's coordinator learns of members the main thread adds, with their assignments. */
	const tellCoordinatorOfAdditions = async (teamId: string, members: readonly PersistedMember[], tasks: readonly string[]): Promise<string | undefined> => {
		const routing = teams.routingCoordinator(teamId, isLiveWorker);
		const added = members.map((m, i) => ({ m, task: tasks[i] })).filter(({ m }) => !m.duty && m.workerId !== routing?.workerId);
		if (!added.length) return undefined;
		if (!routing) return teams.memberInfo(members[0]?.workerId ?? "")?.team.coordination
			? `Could not tell a coordinator about the new member(s): ${teamId} has no live coordinator, so they report to you until one is live again (team_succeed replaces an ended one).`
			: undefined;
		// In a briefed team a new member waits for its brief, so the coordinator is asked for it; in a legacy team
		// recorded without briefing the chat already gave the member its task and the notice says what it is (§app.teams/briefing).
		const roleOnly = added.every(({ m }) => m.unbriefed === true);
		const briefs = teams.find(teamId).coordination?.briefing !== undefined;
		const text = [
			roleOnly
				? `[Team change from the main thread, ${teamId}: ${added.length} member(s) added — each waits for its brief: write one and send it with team_steer]`
				: `[Team change from the main thread, ${teamId}: ${added.length} member(s) added — their assignments are legitimate work for you to route, not to replace]`,
			...added.flatMap(({ m, task }) => roleOnly
				? [`- ${m.role} (${m.workerId}), owns: ${m.ownedPaths.join(", ") || "none declared"} — waiting for its brief${briefs ? `. ${kindText(m)}` : ""}`]
				: [`- ${m.role} (${m.workerId}), owns: ${m.ownedPaths.join(", ") || "none declared"}${briefs ? `\n  ${kindText(m)}` : ""}`, ...assignmentText(task ?? "", m.role).split("\n").map((line) => `  | ${line}`)]),
			roleOnly ? "It does nothing until its brief arrives; team_roster shows who still waits." : "team_roster lists every assignment.",
		].join("\n");
		const subject = `${added.length} member(s) added: ${added.map(({ m }) => m.role).join(", ")}`;
		const queued = queueItem(routing, { kind: "notice", from: MAIN_THREAD, body: text, subject });
		teams.settleAction(teams.recordAction(queued.ok ? queued.to.workerId : routing.workerId, "message", "parent", subject), queued.ok ? "accepted-or-queued" : "failed", queued.ok ? undefined : queued.reason);
		// The tasks the chat wrote are the coordinator's to divide: whole, over as many items as one item's limit makes them.
		const written = chatTasksText(added.map(({ m }) => m));
		if (queued.ok) for (let at = 0, part = 1; at < written.length; at += CHAT_TASK_ITEM_CHARS, part++)
			queueItem(routing, { kind: "notice", from: MAIN_THREAD, body: written.slice(at, at + CHAT_TASK_ITEM_CHARS), subject: `The chat's tasks for the added member(s), yours to divide${written.length > CHAT_TASK_ITEM_CHARS ? ` (part ${part})` : ""}` });
		scheduleRefresh();
		return queued.ok
			? `Queued for coordinator ${queued.to.role} (${queued.to.workerId}): item ${queued.item.id}, naming the new member(s) and their assignments.`
			: `Warning: could not queue the new member(s) for coordinator ${routing.role} (${routing.workerId}): ${queued.reason}`;
	};
	/**
	 * team_succeed: the successor of one member (the coordinator itself included) on the same
	 * backend, model, effort, tools, system prompt, cwd, backend options, ownership and duty,
	 * named <base>-<n+1>. A monitor (no note) or an ended member is succeeded at once. A live
	 * worker is first told, as a redirect so it lands ahead of anything queued for it, to write its
	 * handover note and do no new work; its successor starts as soon as the note exists, when the
	 * old member ends, or at the retire timeout (pollMailbox, successionCheck, finishSuccession).
	 * The successor inherits the old member's assignment and every main-thread steer, those still
	 * queued on the old member included; the old member is told not to start them (there is no
	 * backend-neutral way to clear a worker's queue). The old member is retired on team_ready or at
	 * the timeout, both read from team-defaults.json now.
	 */
	const startSuccessor = async (me: PersistedMember, team: { id: string; name: string }, ref: string): Promise<string> => {
		const trimmed = ref.trim();
		const target = trimmed === me.workerId || trimmed.toLowerCase() === me.role.toLowerCase() ? me : teams.resolveSibling(me.workerId, trimmed);
		if (pendingSuccessions.has(target.workerId) || [...handovers.values()].some((h) => h.oldId === target.workerId))
			throw new Error(`A successor for ${target.role} is already taking over; wait for its team_ready.`);
		if ([...handovers.values()].some((h) => h.newId === target.workerId)) throw new Error(`${target.role} is itself still taking over; wait for its team_ready first.`);
		if (!activeCtx) throw new Error("The parent session is not ready; retry shortly.");
		const retireMinutes = teamDefaultsNow().value.handover.retireTimeoutMinutes;
		const note = notePathOf(teams.memberInfo(me.workerId)!.team.coordination!.handoffDir, target.role);
		if (target.duty === "monitor") return (await spawnSuccessor(team, target, me, note, retireMinutes)).text;
		if (!isLiveWorker(target.workerId)) return (await spawnSuccessor(team, target, me, note, retireMinutes, fs.existsSync(note) ? undefined : `${target.role} had already ended without writing it`)).text;
		const p: PendingSuccession = { team: { id: team.id, name: team.name }, coordinatorId: me.workerId, target, note, retireMinutes };
		pendingSuccessions.set(target.workerId, p);
		const self = target.workerId === me.workerId;
		const instruction = `Finish the step you are in, then write or update your handover note at ${note} (state, decisions, what is done, open work, files touched), do no new work, and end your turn. Your successor starts as soon as the note exists (at the latest in ${retireMinutes} min). It inherits your assignment and every instruction the main thread gave you, including any still queued for you: do not start those; if one reaches you, reply only that your successor has it. Then answer its team_msg questions. You are retired when it confirms with team_ready, or ${retireMinutes} min after it starts.`;
		if (!self) {
			const text = [`[Handover from coordinator ${me.role} (${me.workerId}), ${team.id}]`, `Your context is running out and a successor will take over your work. ${instruction}`].join("\n");
			// A redirect, not a follow-up: it must land ahead of main-thread follow-ups queued on the member (N7).
			const told = await deliverToMember(target, text, "redirect", "orchestrator", "handover", { kind: "instruction", from: me.role, fromId: me.workerId, text });
			if (!told.ok) {
				// Nobody to write a note: start the successor now, told the note may be missing.
				pendingSuccessions.delete(target.workerId);
				return (await spawnSuccessor(team, target, me, note, retireMinutes, `${target.role} could not be told to write it (${told.reason})`)).text;
			}
		} else {
			teams.settleAction(teams.recordAction(target.workerId, "handover", "orchestrator", instruction), "accepted-or-queued");
		}
		p.timer = coordinationTimer(() => void finishSuccession(p, "timeout"), retireMinutes * 60_000);
		scheduleRefresh();
		return self
			? `Handover started for you, ${target.role} (${target.workerId}): ${instruction}`
			: `Handover started: ${target.role} (${target.workerId}) was told to write its handover note at ${note} and end its turn. Its successor starts as soon as the note exists, or after ${retireMinutes} min at the latest; a message here names it then.`;
	};
	/** The old member settled or ended: start its successor if the note is there (or it can write no more). pollMailbox checks the note between settles. */
	const successionCheck = (a: Worker) => {
		const p = pendingSuccessions.get(a.id);
		if (!p) return;
		if (a.isFinished()) void finishSuccession(p, "ended");
		else if (a.isSettled() && fs.existsSync(p.note)) void finishSuccession(p, "note");
	};
	/** Start a pending successor and tell the routing coordinator what happened. */
	const finishSuccession = async (p: PendingSuccession, why: "note" | "ended" | "timeout") => {
		if (pendingSuccessions.get(p.target.workerId) !== p) return;
		pendingSuccessions.delete(p.target.workerId);
		if (p.timer) clearTimeout(p.timer);
		if (shuttingDown) return;
		const noted = fs.existsSync(p.note);
		const missing = noted
			? undefined
			: why === "timeout"
				? `${p.target.role} had not written it ${p.retireMinutes} min after it was asked to`
				: `${p.target.role} ended without writing it`;
		let text: string;
		let successorId: string | undefined;
		// Its open items wait for the successor (endInbox at onExit must not return them meanwhile).
		succeeding.add(p.target.workerId);
		try {
			const coordinator = teams.memberInfo(p.coordinatorId)?.member ?? p.target;
			const started = await spawnSuccessor(p.team, p.target, coordinator, p.note, p.retireMinutes, missing);
			text = started.text;
			successorId = started.successorId;
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			text = `Could not start a successor for ${p.target.role} (${p.target.workerId}): ${reason}. Call team_succeed again to retry.`;
			teams.settleAction(teams.recordAction(p.target.workerId, "handover", "system", text), "failed", reason);
			scheduleRefresh();
		} finally {
			succeeding.delete(p.target.workerId);
		}
		// An old member that ended meanwhile: its items go to the successor now (or, with none started, back to their senders).
		if (!isLiveWorker(p.target.workerId)) endInbox(p.target.workerId, "ended");
		const routing = teams.routingCoordinator(p.team.id, isLiveWorker);
		if (!routing || routing.workerId === successorId) return;
		const headline = successionHeadline(p.target.role, why, noted);
		const body = [`[Handover in ${p.team.id}: ${headline}]`, text].join("\n");
		// A handover item: stored, so the coordinator learns of the successor even while it is busy.
		const queued = queueItem(routing, { kind: "handover", body, subject: `Handover: ${headline}${successorId ? `; successor ${successorId}` : "; no successor started"}`, urgent: !successorId });
		teams.settleAction(teams.recordAction(queued.ok ? queued.to.workerId : routing.workerId, "message", "system", body), queued.ok ? "accepted-or-queued" : "failed", queued.ok ? undefined : queued.reason);
		scheduleRefresh();
	};
	/** Why a pending successor started, as its coordinator is told: from the note's presence at that moment, never from the trigger alone. */
	const successionHeadline = (role: string, why: "note" | "ended" | "timeout", noted: boolean): string =>
		why === "note" ? `${role}'s note is written`
		: why === "ended" ? `${role} ended ${noted ? "after writing its note" : "without writing its note"}`
		: noted ? `the wait ran out just as ${role}'s note appeared` : `timed out waiting for ${role}'s note`;
	/** Spawn the successor itself; `missing` says why its predecessor's note may not be there. */
	const spawnSuccessor = async (
		team: { id: string; name: string }, target: PersistedMember, me: PersistedMember, note: string, retireMinutes: number, missing?: string,
		/** Who started it: the routing coordinator (team_succeed), the main chat replacing an ended coordinator or monitor, or a runtime fallback. */
		source: "orchestrator" | "parent" | "system" = "orchestrator",
		/** A runtime fallback (§teams.defaults/runtime-fallback): the primary it left and why, for the handover event. */
		failover?: { primary: string; reason: string },
	): Promise<{ text: string; successorId: string }> => {
		if (!activeCtx) throw new Error("The parent session is not ready; retry shortly.");
		const old = agents.find((a) => a.id === target.workerId);
		const launch = old ? launches.get(old) : undefined;
		const now = subagentsNow();
		const standingNow = teamDefaultsNow(activeCtx, now);
		const defaults = standingNow.value;
		const role = successorRole(target.role, teams.roles(team.id), MAX_LABEL_CHARS);
		const model = launch?.model ?? target.model;
		const monitor = target.duty === "monitor";
		const oldLive = isLiveWorker(target.workerId);
		// The coordinator keeps seeing the work the main thread assigned, and its later steers, under the successor's role.
		const assignment = teams.taskOf(target.workerId);
		const assignmentFrom = teams.taskFromOf(target.workerId);
		const { steers, omitted } = teams.steersOf(target.workerId);
		// A coordinator's successor still has the chat's tasks to divide, whole, for the members it must yet brief.
		const toBrief = target.duty === "coordinator" ? chatTasksText(teams.assignments(team.id)) : "";
		const input: TeamMemberInput = {
			role,
			prompt: monitor
				? monitorSuccessorTask(target.role, target.workerId, oldLive)
				: workerSuccessorTask({ oldRole: target.role, oldId: target.workerId, note, oldLive, ...(missing ? { missing } : {}), ...(assignment ? { assignment } : {}), ...(assignmentFrom ? { assignmentFrom } : {}), steers, steersOmitted: omitted, ...(target.duty === "coordinator" ? { coordinator: true } : {}), ...(target.kind && !target.duty ? { kind: target.kind } : {}) }) + (toBrief ? `\n\n${toBrief}` : ""),
			...(assignment ? { assignment } : {}),
			ownedPaths: [...target.ownedPaths],
			...(target.orchestrator ? { orchestrator: true } : {}),
			backend: target.backend,
			...(model === undefined ? {} : { model }),
			...((launch?.effort ?? old?.effort) ? { effort: launch?.effort ?? old?.effort } : {}),
			...(launch?.tools === undefined ? {} : { tools: [...launch.tools] }),
			...(launch?.mcpServers === undefined ? {} : { mcpServers: [...launch.mcpServers] }),
			...(launch?.systemPrompt === undefined ? {} : { systemPrompt: launch.systemPrompt }),
			...(launch?.cwd === undefined ? {} : { cwd: launch.cwd }),
			...(launch?.backendOptions === undefined ? {} : { backendOptions: launch.backendOptions }),
			...(launch?.extensions === undefined ? {} : { extensions: [...launch.extensions] }),
			...(target.duty ? { duty: target.duty } : {}),
			...(target.kind && !target.duty ? { kind: target.kind } : {}),
			successorOf: target.role,
			successorOfId: target.workerId,
			...(target.readOnly ? { readOnly: true as const } : {}),
		};
		const explicit = target.modelOverride;
		input.modelOverride = explicit ?? {};
		const memberNotes: string[] = [];
		if (!explicit?.model) {
			const standing = target.duty && defaults[target.duty];
			if (standing) {
				const pick = pickTuple(activeCtx, target.duty!, role, standing.primary, standing.fallback, standingNow.chatsOwn, fellBackDenial(team.id, target.duty!, standing.primary));
				input.backend = pick.tuple.backend;
				input.model = pick.tuple.model;
				input.effort = pick.tuple.effort;
			} else if (!target.duty) {
				// Same kind under the chat's current profile; where that can't route it (no kind saved,
				// Off, neither model can run, its own backend contradicts the route), the predecessor's tuple stands.
				const kept = `${input.backend}/${input.model ?? "its default model"}${input.effort ? `/${input.effort}` : ""}`;
				const label = target.kind ? DELEGATE_PROFILE_INFO[target.kind].label : undefined;
				const r = target.kind && now.delegate ? routeKind(activeCtx, target.kind, now.delegate) : undefined;
				const wanted = explicit?.backend;
				if (!now.delegate) memberNotes.push(`${role}${label ? ` (${label})` : ""} keeps ${target.role}'s model ${kept}: no profile routes it (this chat has no helper profile).`);
				else if (!target.kind || !r) memberNotes.push(`${role} keeps ${target.role}'s model ${kept}: ${target.role} was named without a work kind, so no profile routes its successor.`);
				else if ("denied" in r) memberNotes.push(`${role} (${label}) keeps ${target.role}'s model ${kept}: its kind can't run here (${r.denied}).`);
				else if (wanted !== undefined && wanted !== r.tuple.backend) memberNotes.push(`${role} (${label}) keeps ${target.role}'s model ${kept}: its backend ${wanted} contradicts its kind's route ${tupleText(r.tuple)}.`);
				else {
					input.backend = r.tuple.backend;
					input.model = r.tuple.model;
					input.kindRouted = true;
					input.effort = explicit?.effort ?? r.tuple.effort;
					if (input.effort === undefined) delete input.effort;
					memberNotes.push(`${role}: ${label} on ${tupleText({ ...r.tuple, ...(input.effort ? { effort: input.effort as WorkerTuple["effort"] } : {}) })} (${r.how}; subagent profile "${now.name}").`);
				}
			}
		} else Object.assign(input, explicit);
		const prepared = teams.prepareAdd(team.id, [input], observeWorker, defaults);
		let added: Awaited<ReturnType<typeof addPrepared>>;
		try {
			added = await addPrepared(activeCtx, prepared, undefined, { kind: "successor", of: `${target.role} (${target.workerId})` }, target.workerId);
		} finally {
			prepared.release();
		}
		const successor = added.group.agents[0];
		if (!successor) throw new Error(`No successor started for ${target.role} (${target.workerId}).`);
		const detail = failover
			? `successor ${role} (${successor.id}) on ${successor.backend}/${successor.model ?? "default model"}; fallback: primary ${failover.primary} ${failover.reason}`
			: `successor ${role} (${successor.id}) on ${successor.backend}/${successor.model ?? "default model"}; retire on team_ready or after ${retireMinutes} min`;
		appendTeamEvent(team.id, "handover", target, detail);
		/** Whether the live old member took the "your successor has started" instruction: the result says so only when it did. */
		let told: SteerResult | undefined;
		if (isLiveWorker(target.workerId)) {
			const h: Handover = { teamId: team.id, oldId: target.workerId, oldRole: target.role, newId: successor.id, newRole: role };
			h.timer = coordinationTimer(() => retire(h, "timeout"), retireMinutes * 60_000);
			handovers.set(successor.id, h);
			const text = [
				`[Handover from coordinator ${me.role} (${me.workerId}), ${team.id}]`,
				monitor
					? `Your successor ${role} (${successor.id}) is starting. You have no handover note: brief it with team_msg now (your pending wake_nudges and when they fire, notices you sent, whether a usage pause is in force and when its window resets), answer its questions, and run no further checks. You are retired when it confirms with team_ready, or after ${retireMinutes} min.`
					: `Your successor ${role} (${successor.id}) has started and is reading your handover note at ${note}${missing ? " (it may be missing: write it now if you can)" : ""}. Stop any work in progress now. Your assignment and every instruction the main thread gave you, including any still queued for you, are ${role}'s now: do not act on them; if one reaches you, reply only that ${role} has it. Answer its team_msg questions and do no new work. You are retired when it confirms with team_ready, or after ${retireMinutes} min.`,
			].join("\n");
			// A redirect for a worker: it stops the old member's current work instead of queueing behind it (N7).
			told = await deliverToMember(target, text, monitor ? "followUp" : "redirect", monitor ? "orchestrator" : "system", "handover", { kind: "instruction", from: me.role, fromId: me.workerId, text });
			if (!told.ok) teams.settleAction(teams.recordAction(target.workerId, "handover", "orchestrator", detail), "failed", told.reason);
		} else {
			teams.settleAction(teams.recordAction(target.workerId, "handover", source, detail), "accepted-or-queued", "old member already ended; nothing to retire");
			// Nothing to retire: the ended member's seat is released now that its successor has started.
			autoEject(team.id, target.workerId);
			// Its open items are the successor's, ids and senders kept.
			endInbox(target.workerId, "retire");
		}
		scheduleRefresh();
		const effort = launch?.effort ?? old?.effort;
		const oldLine = !told
			? `${target.role} has already ended; the successor works from the handover note.`
			: told.ok
				? `${target.role} was told to brief it; it is retired when ${role} calls team_ready, or after ${retireMinutes} min.`
				: `${target.role} could not be told to brief it (${told.reason}); it is retired when ${role} calls team_ready, or after ${retireMinutes} min.`;
		const text = `Started ${role} (${successor.id}) to succeed ${target.role} (${target.workerId}) on ${successor.backend}/${successor.model ?? "default model"}${successor.effort ? `/${successor.effort}` : ""}. ${oldLine}${missing ? ` The note may be missing (${missing}); the successor was told so.` : ""}${
			// N8: the coordinator is shown, unasked, that these are the successor's binding assignment.
			steers.length ? `\n${bindingSteersLabel(role, `${target.role} (${target.workerId})`)}\n${steers.map((t) => `> ${steerPreview(t)}`).join("\n")}` : ""}${memberNotes.length ? `\n${memberNotes.join("\n")}` : ""}${handedLines([successor]).map((line) => `\n${line}`).join("")}`;
		return { text, successorId: successor.id };
	};
	/** "Monitor", "Coordinator", or "Monitor watcher" for a role named apart from its duty. */
	const dutyTitle = (duty: MemberDuty, role: string) => {
		const title = duty === "monitor" ? "Monitor" : "Coordinator";
		return role.toLowerCase() === duty ? title : `${title} ${role}`;
	};
	const firstErrorLine = (error: string | undefined) => {
		const line = (error ?? "").split("\n").find((l) => l.trim())?.trim() ?? "";
		return line.length > 200 ? `${line.slice(0, 199)}…` : line;
	};
	const toMainChatNotice = (content: string) => {
		try {
			sendToChat({ customType: TEAM_NOTICE_TYPE, display: true, content }, { deliverAs: "followUp", triggerTurn: false });
		} catch {
			/* Session replacement can invalidate the message API. */
		}
	};
	const toastWarning = (text: string) => {
		if (!activeCtx || !["tui", "rpc"].includes(activeCtx.mode)) return;
		try {
			activeCtx.ui.notify(text, "warning");
		} catch {
			/* Session replacement can invalidate the UI. */
		}
	};
	/**
	 * A standing member's settle, read before it is routed (§teams.defaults/runtime-fallback): a
	 * failed turn that is out of usage, or the 3rd failed turn in a row, moves a coordinator or
	 * monitor running its role's primary to the fallback (or stops/reports it when none can run).
	 * True when the settle is handled here and must not be routed.
	 */
	const standingSettle = (a: Worker): boolean => {
		if (failingOver.has(a.id)) return true;
		const info = teams.memberInfo(a.id);
		const duty = info?.member.duty;
		if (!info || !duty || !info.team.coordination) return false;
		const stopped = a.status === "killed" || a.status === "stopping" || a.taskOutcome === "aborted";
		if (stopped) return false;
		if (a.taskOutcome !== "error" && a.status !== "error") {
			failStreaks.delete(a.id);
			return false;
		}
		const streak = (failStreaks.get(a.id) ?? 0) + 1;
		failStreaks.set(a.id, streak);
		const out = usageOut(a.error);
		const model = launches.get(a)?.model ?? info.member.model ?? a.model;
		const backend = model?.startsWith("claude-code-cli/") ? "pi" : info.member.backend;
		// Out of usage is a fact about the model, whoever runs it: new teams skip it for the hour.
		if (out && model) markOut(backend, model, out.reason);
		const reason = out ? out.reason : streak >= FAILOVER_STREAK ? `failed ${streak} turns in a row` : undefined;
		const rearm = () => {
			if (duty === "monitor") rearmMonitor(a);
			return false;
		};
		if (!reason || failedOver.has(a.id)) return rearm();
		let origin: string | undefined;
		try {
			origin = teams.find(info.team.id).origin;
		} catch {
			origin = undefined;
		}
		if (origin !== "session") return rearm();
		if (pendingSuccessions.has(a.id) || [...handovers.values()].some((h) => h.oldId === a.id || h.newId === a.id)) return rearm();
		const standing = teamDefaultsNow().value[duty];
		if (runningKey(a, info.member) !== tupleKey(standing.primary.backend, standing.primary.model)) return rearm();
		failedOver.add(a.id);
		const error = firstErrorLine(a.error);
		void failover(a, { id: info.team.id, name: info.team.name }, info.member, duty, standing.primary, standing.fallback, { reason, error, out: Boolean(out), backend, model: model ?? standing.primary.model });
		return true;
	};
	/** A failed monitor check that moved nothing: its next check is scheduled by the parent, so it never goes silent. */
	const rearmMonitor = (a: Worker) => {
		if (a.isFinished() || !isLiveWorker(a.id)) return;
		const state = nudgeState(a.id);
		if (state.active.size || state.held) return;
		const every = teamDefaultsNow().value.monitor.everyMinutes;
		const now = Date.now();
		const id = `n${++state.seq}`;
		const n: PendingNudge = { id, reason: "next check, scheduled by Sova after a failed check", fireAt: now + every * 60_000, createdAt: now };
		n.timer = coordinationTimer(() => fireNudge(a.id, id), every * 60_000);
		state.active.set(id, n);
		saveNudges();
		teams.settleAction(teams.recordAction(a.id, "followUp", "system", `next check re-armed in ${every} min after a failed check`), "accepted-or-queued");
		scheduleRefresh();
	};
	const failover = async (
		a: Worker, team: { id: string; name: string }, member: PersistedMember, duty: MemberDuty,
		primary: WorkerTuple, fallback: WorkerTuple | null,
		why: { reason: string; error: string; out: boolean; backend: string; model: string },
	) => {
		const ctx = activeCtx;
		if (!ctx || shuttingDown) return;
		const primaryText = tupleText(primary);
		const primaryKey = tupleKey(primary.backend, primary.model)!;
		const said = `${why.reason}${why.error ? ` (${why.error})` : ""}`;
		const title = dutyTitle(duty, member.role);
		const fallbackCheck = fallback ? tupleCheck(ctx, fallback) : undefined;
		if (!fallback || fallbackCheck) {
			// Nothing to move to. Only a real out-of-usage failure marks the model out (standingSettle did);
			// a streak of other failures says nothing about the model for other teams. A turned-off fallback is never named.
			const reasonLine = !fallback ? "no fallback is set" : fallbackCheck!.off ? `its fallback is ${fallbackCheck!.why}` : `its fallback ${tupleText(fallback)} can't run (${fallbackCheck!.why})`;
			if (duty === "monitor") {
				failingOver.add(a.id);
				try {
					await killWorker(a, `stopped: primary ${primaryText} ${why.reason}; ${reasonLine}`, "system");
				} catch {
					/* Its status says what happened. */
				} finally {
					failingOver.delete(a.id);
				}
				const text = `${title} ${member.role} (${member.workerId}) in ${team.id} stopped: its primary ${primaryText} ${said}, and ${reasonLine}. The team has no monitor now; the main chat can start one with team_succeed { team: "${team.id}", role: "${member.role}" } once a fallback is set.`;
				const routing = teams.routingCoordinator(team.id, isLiveWorker);
				if (routing) {
					const queued = queueItem(routing, { kind: "notice", body: `[Monitor stopped in ${team.id}]\n${text}`, subject: `${title} stopped: ${primaryText} ${why.reason}` });
					teams.settleAction(teams.recordAction(queued.ok ? queued.to.workerId : routing.workerId, "message", "system", text), queued.ok ? "accepted-or-queued" : "failed", queued.ok ? undefined : queued.reason);
				}
				toMainChatNotice(text);
				toastWarning(`${title} stopped: ${primaryText} ${why.reason}.`);
			} else {
				const text = `${title} ${member.role} (${member.workerId}) in ${team.id} can't run: its primary ${primaryText} ${said}, and ${reasonLine}. It keeps running and fails each turn until its model has usage again. To replace it: set a fallback in Settings → Profiles, in the profile's Models part, Teams, stop it with agent_kill { id: "${member.workerId}" }, then start its successor with team_succeed { team: "${team.id}", role: "${member.role}" }.`;
				teams.settleAction(teams.recordAction(member.workerId, "handover", "system", text), "failed", reasonLine);
				toMainChatNotice(text);
				toastWarning(`${title} can't run: ${primaryText} ${why.reason}.`);
			}
			scheduleRefresh();
			return;
		}
		// This team's duty moves to its fallback and stays there (the successor's tuple check skips the
		// primary). Out of usage also marks the model out for the chat's new teams for the hour; a streak
		// of other failures is this team's alone: no chat-wide mark, no dead-tuple entry. The handover
		// event's "fallback: primary <tuple>" detail is what a reload reads it back from.
		if (why.out) markOut(why.backend, why.model, why.reason, { teamId: team.id, duty, primaryKey });
		else teamFellBack.set(`${team.id}|${duty}`, primaryKey);
		failingOver.add(a.id);
		// Its open items wait for the successor (endInbox at onExit must not return them meanwhile).
		succeeding.add(a.id);
		let successorId: string | undefined;
		let text: string;
		try {
			try {
				await killWorker(a, `fallback: primary ${primaryText} ${why.reason}`, "system");
			} catch {
				/* checkReplacement says whether it ended. */
			}
			const coordination = teams.memberInfo(a.id)?.team.coordination;
			if (!coordination) throw new Error(`${team.id} is no longer a coordinated team of this session`);
			const { target } = teams.checkReplacement(team.id, a.id, notEnded);
			// Its seat first: a full team still gets the successor.
			if (teams.ejectedAt(a.id) === undefined) ejectMember(team.id, a.id, "system");
			const note = notePathOf(coordination.handoffDir, target.role);
			const missing = duty === "monitor" ? undefined : `${target.role} stopped when its primary ${primaryText} ${why.reason}, without writing a handover note`;
			const retireMinutes = teamDefaultsNow().value.handover.retireTimeoutMinutes;
			const started = await spawnSuccessor(team, target, target, note, retireMinutes, missing, "system", { primary: primaryText, reason: said });
			successorId = started.successorId;
			const successor = agents.find((w) => w.id === successorId);
			const fallbackModel = successor?.model ?? fallback!.model;
			text = `${title} moved to its fallback ${fallback!.model}: ${why.model} ${why.reason}.`;
			const routing = teams.routingCoordinator(team.id, isLiveWorker);
			if (routing && routing.workerId !== successorId) {
				const body = [`[Handover in ${team.id}: ${member.role} moved to its fallback]`, `${text} Its successor ${started.text.match(/^Started (\S+ \(ag_\d+\))/)?.[1] ?? successorId} runs on ${fallbackModel}${why.error ? `; the error was: ${why.error}` : ""}. Nothing is needed from you.`].join("\n");
				const queued = queueItem(routing, { kind: "handover", body, subject: `Handover: ${member.role} moved to its fallback; successor ${successorId}` });
				teams.settleAction(teams.recordAction(queued.ok ? queued.to.workerId : routing.workerId, "message", "system", body), queued.ok ? "accepted-or-queued" : "failed", queued.ok ? undefined : queued.reason);
			}
			toastWarning(text);
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			text = `${title} ${member.role} (${member.workerId}) in ${team.id} stopped when its primary ${primaryText} ${said}, but its successor on the fallback ${tupleText(fallback!)} could not start: ${reason}. Start one with team_succeed { team: "${team.id}", role: "${member.role}" }.`;
			teams.settleAction(teams.recordAction(member.workerId, "handover", "system", text), "failed", reason);
			toMainChatNotice(text);
		} finally {
			succeeding.delete(a.id);
			failingOver.delete(a.id);
		}
		// Nothing took its items: back to their senders.
		if (!successorId && !isLiveWorker(a.id)) endInbox(a.id, "ended");
		scheduleRefresh();
	};
	registerFamilyTool({
		name: "team_create",
		label: "Create Team",
		exposure: "model-only",
		description:
			"Create a named team of background workers with one unique role each and a shared objective, working in one filesystem. Members (pi or claude-code) get team tools: team_msg (message a teammate by role; queued in its inbox and listed when it wakes), team_inbox (open and close its own items), team_ask (a question to the team's coordinator; the coordinator's own questions reach you as team-question messages, read after your current step, ending any agent_wait, or starting your turn when idle; answer with agent_steer). Every team gets a coordinator and a monitor from Sova, so name only the workers who do the work: the coordinator (first) runs the team — it writes each member's brief and starts it — and it is the only member that reaches you; the monitor (last) watches context and usage; each team runs 2 more workers than you name, so small independent jobs are cheaper as separate workers (agent_spawn). A new team's members start with their roles alone: leave a member's prompt out and it waits for the coordinator's brief, which the coordinator writes and starts it with, and the objective must carry what the coordinator needs because it has not seen this conversation. A member's prompt is its task when given, with a fixed team header (team, objective, each role and its owned paths) in front; only the coordinator sees teammates' tasks, so its brief says who a member works with and on what. No member can spawn, add or stop workers. Starts all members through the same path as agent_spawn (validated before any start, rolled back together on failure) and returns exact worker IDs without waiting. Name a work kind for every member (kind: planning, investigation, routine or complex, as Delegate picks them): Sova runs it on that kind's model and effort from this chat's subagent profile, or the kind's fallback, and the result says which; a model named for a member wins, and defaults.model covers members on its backend. A member with neither a kind nor a model is refused unless the chat has no helper profile. Planning and investigation members are told not to edit. " + TEAM_LIMITS,
		promptSnippet: "Create a team of role-based background workers who message each other",
		promptGuidelines: [
			"Use team_create when the user asks for a team, or when parts change the same files or interfaces, stack on each other, feed each other findings, or have a checker sending findings straight to builders.",
			"Give every team_create and team_add member a kind (planning, investigation, routine or complex) chosen by its work, as Delegate picks a worker's kind; name a member model only when the user gave you one. A member with neither is refused unless this chat has no helper profile.",
			"Name each member with its role, kind and ownedPaths and no prompt: the team's coordinator writes each brief and starts it, and the objective must carry what it needs because it has not seen this conversation, so keep the objective short and leave the per-member work to it. A team keeps the briefing order it was created with, so a member added later follows that team's order.",
			"Every team gets a coordinator and a monitor from Sova: name only the members who do the work. Each team runs 2 more workers than you name, so small independent jobs are cheaper as separate workers with agent_spawn. Only the coordinator reaches you (its completion, team-report messages that ask for nothing, team-question messages: answer one with agent_steer on that worker ID); /team defaults shows the models they run on.",
			"team_create members share the filesystem and agree shared files and interfaces by message (team_msg). A member's team_ask goes to its coordinator, or to you while no coordinator is live. ownedPaths is optional: paths only that member edits, never shared files.",
			"Never stop a team's coordinator or monitor while any of its members is still working (check team_list), even when the coordinator reports the objective complete; stopping them once no member is working is fine.",
			"Use team_add to extend a team created in this session and team_list to see roles beside actual worker status; steer and stop members with agent_steer and agent_kill by exact worker ID; team_eject releases an ended member's seat when the team is full.",
			`Before a large team, check the room: no per-request limit, but a team seats ${MAX_TEAM_MEMBERS} (coordinator and monitor included) and this chat runs at most ${MAX_LIVE} workers at once, idle ones included. Stop idle workers you no longer need with agent_kill first; Sova never stops one for you.`,
			"If a team's coordinator (or monitor) has ended while the team still has work, start its replacement with team_succeed { team, role }; while one is live it hands over itself.",
		],
		parameters: Type.Object(
			{
				name: Type.String({ minLength: 1, maxLength: MAX_LABEL_CHARS, description: "Unique team name (trimmed, case-insensitive)." }),
				review: Type.Optional(Type.String({ minLength: 1, description: "Make it the review team of this finished draft (its name): its coordinator settles the groups, each reviewer takes its work from Sova, nobody edits. Mark one member last: true. Needs Spec on." })),
				objective: Type.String({ minLength: 1, description: "What the team is for. Its coordinator has not seen this conversation, so the objective must carry what the team needs to be briefed and started." }),
				defaults: Type.Optional(TeamDefaultsSpec),
				members: TeamMembers,
			},
			{ additionalProperties: false },
		),
		prepareArguments: (args: unknown) => readTeamArgs(args, TEAM_CREATE_KEYS, true) as never,
		async execute(_id, raw, signal, _update, ctx) {
			context(ctx);
			signal?.throwIfAborted();
			// Team briefing is standard; the normal setting decides how many briefs the coordinator writes now (§app.team-briefing/mode).
			const params = readTeamArgs(raw, TEAM_CREATE_KEYS, true) as Omit<typeof raw, "members"> & { members: MemberList };
			// The team that reviews finished work divides no work to build, whatever list its draft holds.
			const review = params.review === undefined ? undefined : reviewTeam(ctx, params.review, params.members);
			if (!review) refuseLast(params.members);
			const agreed = review ? undefined : agreedTeam(ctx, raw);
			const briefing = teamBriefingMode(agentDir());
			if (review) params.members = params.members.map((m) => ({ ...m, kind: m.kind ?? REVIEW_KIND }));
			// Every team gets Sova's coordinator and monitor, on the settings read now (or the chat's own model).
			const storeDefaults = params.defaults ?? {};
			const subagentsForTeam = subagentsNow(ctx);
			if (subagentsForTeam.delegate) refuseUnrouted(params.members, storeDefaults);
			const standing = teamDefaultsNow(ctx, subagentsForTeam);
			const { coordinator: c, monitor: m } = standing.value;
			// A member named with its role alone has no task (§app.team-briefing): "" is "no task", never a guessed one.
			const members: TeamMemberInput[] = params.members.map((m) => (agreed || review ? toDivide(m) : { ...m, prompt: m.prompt ?? "" }));
			checkStandingRoles(standing.value, members);
			const lines = standing.warning ? [standing.warning] : [];
			lines.push(...routeMembers(ctx, members, storeDefaults, subagentsForTeam, "Team not created"));
			withNoEdit(members);
			const coordinatorPick = pickTuple(ctx, "coordinator", c.role, c.primary, c.fallback, standing.chatsOwn);
			const monitorPick = pickTuple(ctx, "monitor", m.role, m.primary, m.fallback, standing.chatsOwn);
			const coordinator = synthesizedMember("coordinator", c.role, coordinatorPick.tuple, briefing);
			if (agreed) {
				const tasks = chatTasksText(members);
				coordinator.assignment = agreedCoordinatorTask(coordinator.prompt, agreed.drafts);
				coordinator.prompt = [coordinator.assignment, tasks].filter(Boolean).join("\n\n");
				lines.push(agreedTeamLine(agreed.drafts, tasks !== ""));
			}
			if (review) {
				coordinator.assignment = reviewCoordinatorTask(coordinator.prompt, review.draft);
				coordinator.prompt = [coordinator.assignment, chatTasksText(members)].filter(Boolean).join("\n\n");
				lines.push(reviewTeamLine(review.draft));
			}
			members.unshift(coordinator);
			members.push(synthesizedMember("monitor", m.role, monitorPick.tuple, briefing));
			lines.push(coordinatorPick.line, monitorPick.line);
			const added = [`coordinator "${c.role}"`, `monitor "${m.role}"`];
			if (members.length > MAX_TEAM_MEMBERS)
				throw new Error(`A team seats ${MAX_TEAM_MEMBERS} members, and this one would have ${members.length}: the ${params.members.length} you named + the ${added.join(" and ")} Sova adds to every team. Name at most ${MAX_TEAM_MEMBERS - added.length} members; once one ends, team_eject frees its seat for team_add.`);
			const prepared = teams.prepareCreate({
				name: params.name, objective: params.objective, members,
				...(Object.keys(storeDefaults).length ? { defaults: storeDefaults } : {}),
				coordination: { defaults: standing.value },
				briefing,
				...(agreed ? { agreed: agreed.drafts } : {}),
				...(review ? { review: review.draft } : {}),
			});
			try {
				try {
					fs.mkdirSync(prepared.coordination.handoffDir, { recursive: true });
				} catch (error) {
					lines.push(`Warning: could not create the handover directory ${prepared.coordination.handoffDir}: ${(error as Error).message}`);
				}
				const createdAt = Date.now();
				let persisted: PersistedMember[] = [];
				const group = await spawnBatch(ctx, {
					specs: prepared.members.map((m) => m.spec as Spec),
					groupLabel: `${prepared.teamId} · ${prepared.name}`,
					namedText: prepared.objective,
					team: teamRequest(prepared.teamId, prepared.name, prepared.members, agreed, review),
					briefs: prepared.members.map((m) => m.brief),
					need: { kind: "team_create", named: params.members.length, added },
					beforeCommit: (group) => {
						persisted = memberRecords(prepared.members, group, createdAt);
						pi.appendEntry(TEAM_ENTRY_TYPE, teams.createEntry(prepared, createdAt, persisted));
						teams.commitCreate(prepared, createdAt, persisted);
						for (const entry of teams.assignmentEntries(prepared.teamId, persisted)) persistAssignment(entry);
					},
				}, signal);
				return teamSpawnResult(
					`Created ${prepared.teamId} (${prepared.name}) with ${group.agents.length} member(s) in ${group.id}. Task acceptance is asynchronous; inspect status for startup failures.`,
					prepared.teamId, group, persisted,
					[...lines, ...retiredWebLines(prepared.members.map((m) => m.spec as Spec)), `Handover notes: ${prepared.coordination.handoffDir} (each member writes only its own <role>/handover.md)`, sharedFolderLine()],
					agreed ? "member" : "team",
				);
			} finally {
				prepared.release();
			}
		},
	});
	registerFamilyTool({
		name: "team_add",
		label: "Add Team Members",
		description:
			"Add working members (one new unique role each) to a team created in this session, by exact team ID or unique name. Every team gets a coordinator and a monitor from Sova, which this team already has: name only the workers. Each team runs 2 more workers than you name, so small independent jobs are cheaper as separate workers (agent_spawn). New members see the current roster in their header; the team's coordinator writes each member's brief and starts it, and is told about each one with its assignment. A member's prompt is optional: leave it out and the member waits for the coordinator's brief. Teams restored from history are read-only. Same validation and rollback as agent_spawn; the team's create-time defaults apply. Name a work kind for every member (kind: planning, investigation, routine or complex): it runs on that kind's model from this chat's subagent profile (or its fallback); a member with neither a kind nor a model is refused unless the chat has no helper profile. " + TEAM_LIMITS,
		parameters: Type.Object(
			{ team: Type.String({ minLength: 1, description: "Team ID (team_NN) or unique team name." }), members: TeamMembers },
			{ additionalProperties: false },
		),
		// Permissive: whether a member may be taskless is the team's recorded mode (§app.team-briefing/mode), which
		// only prepareAdd can read, so a call is never refused here for the setting's value now.
		prepareArguments: (args: unknown) => readTeamArgs(args, TEAM_ADD_KEYS, true) as never,
		async execute(_id, raw, signal, _update, ctx) {
			context(ctx);
			signal?.throwIfAborted();
			const params = readTeamArgs(raw, TEAM_ADD_KEYS, true) as Omit<typeof raw, "members"> & { members: MemberList };
			// Re-read now: a coordinated team's new members get the current standing text; a malformed file is reported.
			const now = subagentsNow(ctx);
			const { defaults: teamDefaults, coordination } = teams.find(params.team);
			const agreed = coordination?.agreed;
			const review = coordination?.review;
			if (review) {
				checkReviewMembers(params.members, false);
				params.members = params.members.map((m) => ({ ...m, kind: m.kind ?? REVIEW_KIND }));
			} else refuseLast(params.members);
			if (now.delegate) refuseUnrouted(params.members, teamDefaults);
			const standing = teamDefaultsNow(ctx, now);
			const additions: TeamMemberInput[] = params.members.map((m) => (agreed || review ? toDivide(m) : { ...m, prompt: m.prompt ?? "" }));
			checkStandingRoles(standing.value, additions);
			const membersLine = routeMembers(ctx, additions, teamDefaults, now, "Members not added");
			withNoEdit(additions);
			const prepared = teams.prepareAdd(params.team, additions, observeWorker, standing.value);
			try {
				const { group, members } = await addPrepared(ctx, prepared, signal, { kind: "team_add" });
				const told = await tellCoordinatorOfAdditions(prepared.teamId, members, prepared.members.map((m) => m.task));
				return teamSpawnResult(
					`Added ${group.agents.length} member(s) to ${prepared.teamId} (${prepared.name}) in ${group.id}. Task acceptance is asynchronous; inspect status for startup failures.`,
					prepared.teamId, group, members,
					[...(standing.warning ? [standing.warning] : []), ...membersLine, ...(agreed ? [agreedTeamLine(agreed, members.some((m) => m.chatTask))] : []), ...(review ? [reviewTeamLine(review)] : []), ...retiredWebLines(prepared.members.map((m) => m.spec as Spec)), ...(told ? [told] : [])],
				);
			} finally {
				prepared.release();
			}
		},
	});
	registerFamilyTool({
		name: "team_eject",
		label: "Eject Team Member",
		description:
			`Release an ended member's seat in a team created in this session (a team seats ${MAX_TEAM_MEMBERS} members; ejected members do not count). member is an exact worker ID (ag_NN) or a role. The member must have ended: stop a working or idle one with agent_kill first. Its role stays reserved, its transcript and history stay, it stops receiving team messages and cannot be resumed. A team restored from this session's history (after a reload) can be ejected from too, though team_add still refuses it. Persisted, so it survives reload and restart.`,
		parameters: Type.Object(
			{
				team: Type.String({ minLength: 1, description: "Team ID (team_NN) or unique team name." }),
				member: Type.String({ minLength: 1, description: "Exact worker ID (ag_NN) or role." }),
			},
			{ additionalProperties: false },
		),
		async execute(_id, params, signal, _update, ctx) {
			context(ctx);
			signal?.throwIfAborted();
			const target = teams.checkEject(params.team, params.member, observeWorker, handoverRefusal);
			const at = ejectMember(target.teamId, target.workerId, "parent");
			const team = teamViews().find((t) => t.id === target.teamId)!;
			const seatedCount = team.members.length - team.ejected;
			return result(
				`Ejected ${target.workerId} (${target.role}) from ${target.teamId} at ${ejectedStamp(at)}. ${seatedCount} of ${MAX_TEAM_MEMBERS} seats taken; the role ${target.role} stays reserved.`,
				{ teamId: target.teamId, workerId: target.workerId, role: target.role, ejectedAt: at, seated: seatedCount },
			);
		},
	});
	/** Live for the main chat's replacement check: any worker not ended, a stopping one included. */
	const notEnded = (workerId: string): boolean => agents.some((a) => a.id === workerId && !a.isFinished());
	registerFamilyTool({
		name: "team_succeed",
		label: "Replace Coordinator or Monitor",
		description:
			"Start a successor for a team's coordinator or monitor once none with that duty is live (it ended, failed or was stopped): the same successor path the coordinator's own team_succeed uses (role <base>-<n+1>, same duty, tools, cwd and ownership, the predecessor's assignment and every main-thread instruction it had, its handover note when there is one). The old member's seat is released. Refused while a member with that duty is live (a live coordinator hands over itself, so two coordinators are never live at once), for any member other than the newest coordinator or monitor (the coordinator succeeds other members), and for a team restored from history.",
		promptSnippet: "Replace a team's ended coordinator or monitor",
		parameters: Type.Object(
			{
				team: Type.String({ minLength: 1, description: "Team ID (team_NN) or unique team name." }),
				role: Type.String({ minLength: 1, description: "Role or worker ID (ag_NN) of the ended coordinator or monitor." }),
			},
			{ additionalProperties: false },
		),
		async execute(_id, params, signal, _update, ctx) {
			context(ctx);
			signal?.throwIfAborted();
			const { team, target } = teams.checkReplacement(params.team, params.role, notEnded);
			if (pendingSuccessions.has(target.workerId) || [...handovers.values()].some((h) => h.oldId === target.workerId || h.newId === target.workerId))
				throw new Error(`A handover for ${target.role} (${target.workerId}) is still under way; wait for it to finish.`);
			const coordination = teams.memberInfo(target.workerId)?.team.coordination;
			if (!coordination) throw new Error(`${team.id} has no coordinator or monitor to replace.`);
			const retireMinutes = teamDefaultsNow().value.handover.retireTimeoutMinutes;
			const note = notePathOf(coordination.handoffDir, target.role);
			const missing = target.duty === "monitor" || fs.existsSync(note) ? undefined : `${target.role} had already ended without writing it`;
			const started = await spawnSuccessor(team, target, target, note, retireMinutes, missing, "parent");
			const routing = target.duty === "coordinator" ? ` It routes ${team.id} from now on: members report to it, and only it reaches you.` : "";
			return result(`${started.text}${routing}`, { teamId: team.id, successorId: started.successorId, predecessor: target.workerId, duty: target.duty });
		},
	});
	registerFamilyTool({
		name: "team_list",
		label: "List Teams",
		description:
			"List teams with each member's role (coordinator and monitor marked), declared ownership, exact worker ID and actual status, plus recent control actions including member messages, coordinator steers and operator questions (requested, accepted-or-queued, failed, unknown; never proof of execution). Pruned members and teams from earlier sessions are shown as unavailable with a reason. Output capped at 47,000 bytes/2000 lines with full snapshot path.",
		parameters: Type.Object({ team: Type.Optional(Type.String({ minLength: 1, description: "Team ID or unique name." })) }, { additionalProperties: false }),
		async execute(_id, params, _signal, _update, ctx) {
			context(ctx);
			const views = teamViews();
			const selected = params.team === undefined ? views : [views.find((t) => t.id === teams.find(params.team!).id)!];
			const text = selected.map((t) => [
				`${t.id} — ${t.name} [${t.origin === "history" ? "history, read-only but team_eject" : "this session"}] · ${countsText(t)}`,
				`Objective: ${t.objective}`,
				...(t.coordinated ? [`Coordinated (team defaults): members report to the coordinator; only it reaches you. ${KEEP_DUTIES_NOTE}`] : []),
				...t.members.map((m) =>
					`  ${m.workerId} ${m.role}${dutyMark(m)} [${m.backend}] ${m.state}${m.status ? ` (${m.status}${m.taskOutcome ? `/${m.taskOutcome}` : ""})` : ""}${m.available ? ` · ${memberContext(m)}${openItemsText(m.workerId)}` : ""} · owns: ${m.ownedPaths.join(", ") || "none declared"}${m.error ? ` · error: ${m.error}` : ""}${m.available ? "" : ` · unavailable: ${m.reason}`}${ejectedText(m)}`,
				),
				...(t.actions.length ? ["  Recent actions:", ...t.actions.slice(-10).map((a) => `    #${a.seq} ${a.source} ${a.kind} → ${a.workerId} (${a.role}): ${a.state}${a.reason ? ` — ${a.reason}` : ""}`)] : []),
				...teamInboxLine(t.id, "  "),
			].join("\n"));
			return result(
				[retentionNotice(), text.length ? `${text.join("\n\n")}\n\n${TEAM_NOTES.join(" ")}` : "No teams in this session or on this branch."].filter(Boolean).join("\n\n"),
				{ teams: selected },
			);
		},
	});

	/**
	 * Open the single workspace overlay. A second workspace of another kind is
	 * refused with a notice. Owns overlay handle, hide/restore state and cleanup.
	 */
	async function openWorkspace(
		ctx: ExtensionContext,
		kind: WorkspaceKind,
		create: (tui: { requestRender(): void }, theme: any) => WorkspaceView,
	) {
		context(ctx);
		if (ctx.mode !== "tui") {
			if (ctx.hasUI) ctx.ui.notify(`The ${kind === "agents" ? "monitor" : "team workspace"} requires Pi's interactive TUI.`, "warning");
			return;
		}
		if (workspaceKind) {
			if (workspaceKind !== kind) ctx.ui.notify(`Close the /${workspaceKind} workspace before opening /${kind}; only one workspace can be open at a time.`, "info");
			return;
		}
		workspaceKind = kind;
		overlayHidden = false;
		try {
			await ctx.ui.custom<null>(
				(tui, theme, _keys, done) => {
					closeWorkspace = () => done(null);
					renderWorkspace = () => tui.requestRender();
					const view = create(tui, theme);
					workspaceView = view;
					syncOverlayVisibility();
					return view as any;
				},
				{
					overlay: true,
					overlayOptions: { anchor: "center", width: "94%", maxHeight: "90%" },
					onHandle: (handle) => { overlayHandle = handle; syncOverlayVisibility(); },
				},
			);
		} finally {
			workspaceView?.dispose();
			workspaceKind = undefined;
			workspaceView = undefined;
			renderWorkspace = undefined;
			closeWorkspace = undefined;
			overlayHandle = undefined;
			overlayHidden = false;
			composingEditor = false;
		}
	}
	/**
	 * Hide the open workspace while a temporary editor composes, so it never covers
	 * the editor; restore only if the same view is still open afterwards.
	 */
	async function composeInWorkspace(ctx: ExtensionContext, view: WorkspaceView, title: string): Promise<string | undefined> {
		composingEditor = true;
		syncOverlayVisibility();
		syncTeamWidget();
		try {
			return await ctx.ui.editor(title);
		} finally {
			// Delivery may take time; keep kill/close controls available while it waits.
			if (workspaceView === view) {
				composingEditor = false;
				syncOverlayVisibility();
				syncTeamWidget();
			}
		}
	}
	const openModal = (ctx: ExtensionContext) => {
		let composing = false;
		return openWorkspace(ctx, "agents", (tui, theme) => {
			const view: AgentsModal = new AgentsModal(tui as any, theme, {
				getGroups: () => groups,
				requestRender: () => renderWorkspace?.(),
				close: () => closeWorkspace?.(),
				steerAgent: async (id, mode) => {
					if (composing || shuttingDown) return;
					composing = true;
					try {
						const a = findAgent(id);
						// Preserve monitor state, but do not cover the temporary editor.
						const message = await composeInWorkspace(ctx, view, `${mode === "followUp" ? "Follow up" : "Redirect"}: ${a.name}`);
						if (!message?.trim() || shuttingDown) return;
						const accepted = await steerWorker(a, message, mode, undefined, "user");
						if (!accepted.ok && !shuttingDown) ctx.ui.notify(`Cannot steer ${id}: ${accepted.reason}`, "warning");
					} catch (error) {
						if (!shuttingDown) ctx.ui.notify(String(error), "error");
					} finally {
						composing = false;
						if (!shuttingDown && workspaceView === view) refresh();
					}
				},
				killAgent: (id) => {
					void killWorker(findAgent(id), "stopped from monitor", "user").catch(() => scheduleRefresh());
				},
				killGroup: (id) => {
					void Promise.all(findGroup(id).agents.map((a) => killWorker(a, "run stopped from monitor", "user"))).catch(() =>
						scheduleRefresh(),
					);
				},
			});
			return view;
		});
	};
	/**
	 * Team workspace wiring: same single-overlay slot, editor hiding and shared
	 * control seams as the monitor, but members are addressed by exact worker ID
	 * from team views and every control writes the team's bounded action record.
	 */
	const openTeam = (ctx: ExtensionContext) => {
		let composing = false;
		return openWorkspace(ctx, "team", (tui, theme) => {
			const view: TeamModal = new TeamModal(tui as any, theme, {
				getTeams: () => teamViews(),
				getWorker: (workerId) => agents.find((a) => a.id === workerId),
				requestRender: () => renderWorkspace?.(),
				close: () => closeWorkspace?.(),
				steerMember: async (id, mode) => {
					if (composing || shuttingDown) return;
					composing = true;
					try {
						const a = findAgent(id);
						// A redirect interrupts the current task — the title must say so; it is not
						// a chat box. Preserve workspace state, but never cover the
						// temporary editor.
						const title =
							mode === "followUp"
								? `Follow up: ${a.name} (${a.id})`
								: `Redirect: ${a.name} (${a.id}) — interrupts current task`;
						const message = await composeInWorkspace(ctx, view, title);
						if (!message?.trim() || shuttingDown) return;
						const accepted = await steerWorker(a, message, mode, undefined, "user");
						if (!accepted.ok && !shuttingDown) ctx.ui.notify(`Cannot steer ${id}: ${accepted.reason}`, "warning");
					} catch (error) {
						if (!shuttingDown) ctx.ui.notify(String(error), "error");
					} finally {
						composing = false;
						if (!shuttingDown && workspaceView === view) refresh();
					}
				},
				stopMember: (id) => {
					void killWorker(findAgent(id), "stopped from team workspace", "user").catch(() => scheduleRefresh());
				},
			});
			return view;
		});
	};
	for (const name of ["agents", "subagents"]) pi.registerCommand(name, {
		description: "Open the subagent monitor",
		handler: async (_args, ctx) => openModal(ctx),
	});
	// `/team <objective>` planning request: one extension-origin message
	// (customType "team-plan", displayed) telling the parent agent to plan and
	// create the team with the team tools. Never a user message: the request
	// must be visibly extension-origin and must not masquerade as user input.
	const teamPlanMessage = (objective: string, ctx: ExtensionContext): string =>
		[
			"[Team planning requested by the user with /team]",
			`Objective: ${objective}`,
			"",
			"Plan and create a team for this objective with the team tools, then coordinate it:",
			"- Use team_create with a short unique name, this objective, and members that each have one explicit unique role, its work kind, and declared ownedPaths for files they don't share (advisory coordination, not a lock); name each member with its role alone and no prompt — the team's coordinator writes each brief and starts it. Extend later with team_add; inspect with team_list; steer or stop members with agent_steer/agent_kill by exact worker ID.",
			"- The team's coordinator has not seen this conversation: the objective above is only what the user typed. Before you pass it on, add what your instructions on creating a team ask for.",
			"- Obey the team tool descriptions, schemas and limits. All members share one filesystem; ownership does not protect files.",
			`- ${TEAM_LIMITS}`,
			"- Every team gets a coordinator and a monitor from Sova: plan only the members who do the work. Members message teammates with team_msg (this extension delivers it); their reports and team_ask questions go to the coordinator, and only the coordinator reaches you (its completion once no teammate is working, team_report messages, team-question messages: answer with agent_steer on that worker ID). Only the coordinator sees teammates' tasks: its brief says who the member works with and on what, and it writes that from the roster. You remain the authority, and each member's final answer is its report.",
			"- When you present the plan, report the models and their cost: each member runs on its work kind's model (below; a model you name for it wins; agent_models resolves exact IDs, including Claude's), and the team runs 2 more workers than you name (its coordinator and monitor), so small independent jobs are cheaper as separate workers with agent_spawn.",
			...teamDefaultsPlanLines(ctx),
			"Do not start the objective's work yourself before the team exists; the /team workspace and team_list show the roster.",
		].join("\n");
	/** The planning message's view of the team settings, read now. */
	const teamDefaultsPlanLines = (ctx: ExtensionContext): string[] => {
		const now = subagentsNow(ctx);
		const standing = teamDefaultsNow(ctx, now);
		const { coordinator: c, monitor: m } = standing.value;
		// A turned-off primary or fallback is never named (tupleCheck): the line says which model the role will run on.
		const off = (t: WorkerTuple) => {
			const check = tupleCheck(ctx, t);
			return check?.off ? check.why : undefined;
		};
		const on = (role: { primary: WorkerTuple; fallback: WorkerTuple | null }) => {
			if (standing.chatsOwn) return `this chat's own model (${tupleText(role.primary)})`;
			const primaryOff = off(role.primary);
			if (!primaryOff) return tupleText(role.primary);
			const fallback = role.fallback && !off(role.fallback) ? role.fallback : null;
			return fallback ? `${tupleText(fallback)} (its fallback; its primary is ${primaryOff})` : `this chat's own model (its primary is ${primaryOff}, and no fallback is set)`;
		};
		return [
			`- team_create adds the coordinator "${c.role}" on ${on(c)} and the monitor "${m.role}" on ${on(m)}, which watches context and usage. Do not plan those roles yourself, and name no member with either role. They take seats and count toward this chat's ${MAX_LIVE} running workers.`,
			...(standing.warning ? [`- ${standing.warning}`] : []),
			...memberKindLines(ctx, now),
		];
	};
	/** What the chat reads about members' work kinds: name one for every member, and what each runs on now. */
	const memberKindLines = (ctx: ExtensionContext, now: ResolvedSubagents): string[] => {
		if (!now.delegate)
			return [`- This chat has no helper profile, so no profile routes members: a kind (${KIND_LIST}) is optional, and each member runs on the model you name for it, else this chat's own model.`];
		const delegate = now.delegate;
		const choice = (c: WorkerChoice) => `${c.backend}/${c.model}${c.effort ? `/${c.effort}` : ""}`;
		// A turned-off model is never named (tupleCheck): a turned-off primary reads by its rule, a turned-off fallback as none.
		const off = (c: WorkerChoice) => {
			const check = tupleCheck(ctx, choiceTuple(c));
			return check?.off ? check.why : undefined;
		};
		return [
			`- Name a kind for every member (kind: ${KIND_LIST}); Sova runs it on that kind's model from the subagent profile "${now.name}", or its fallback when that can't run. A member with neither a kind nor a model is refused. Pick the kind by the work, as Delegate does; name a model only when the user gave you one. Today the kinds run on:`,
			...DELEGATE_PROFILES.map((id) => {
				const r = delegate.profiles[id];
				const primaryOff = off(r.primary);
				const fallback = r.fallback && !off(r.fallback) ? r.fallback : null;
				return `  - ${id} (${DELEGATE_PROFILE_INFO[id].label}): ${primaryOff ? `its primary is ${primaryOff}` : choice(r.primary)}${fallback ? `, fallback ${choice(fallback)}` : ", no fallback"}${id === "planning" || id === "investigation" ? "; told not to edit" : ""}`;
			}),
		];
	};
	/** Objective text for a planning message: control-free (newlines/tabs kept), never cut at a length limit. */
	const planObjective = (args: string): string => args.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, " ").trim();
	// `/team` opens the team workspace through the shared single-overlay slot;
	// it never sends anything or starts a model turn on its own.
	// `/team <objective>` sends ONE extension-origin planning message as a
	// followUp (queueable while streaming, so it cannot throw on a busy
	// parent); triggerTurn starts the planning turn only when the parent is
	// idle. The workspace stays strictly opt-in (bare /team).
	pi.registerCommand("team", {
		description:
			"Open the team workspace, /team <objective> to ask the parent agent to plan and create the team with team_create/team_add, or /team defaults to show the team defaults in effect",
		getArgumentCompletions: (prefix: string) => ("defaults".startsWith(prefix.trim().toLowerCase()) && prefix.trim() ? [{ value: "defaults", label: "defaults", description: "Show the team defaults (coordinator, monitor) in effect" }] : null),
		handler: async (args: string, ctx: ExtensionContext) => {
			if (args.trim().toLowerCase() === "defaults") {
				// Read-only: what team_create would apply now. Nothing is sent and no turn starts.
				const text = describeTeamDefaults(teamDefaultsNow(ctx));
				if (ctx.hasUI) ctx.ui.notify(text, "info");
				else console.log(text);
				return;
			}
			const objective = planObjective(args);
			if (!objective) return openTeam(ctx);
			const idle = typeof (ctx as { isIdle?: () => boolean }).isIdle === "function" ? ctx.isIdle() : true;
			try {
				sendToChat(
					{ customType: "team-plan", display: true, content: teamPlanMessage(objective, ctx) },
					{ deliverAs: "followUp", triggerTurn: true },
				);
			} catch (error) {
				if (ctx.hasUI) ctx.ui.notify(`Could not queue team planning: ${String(error)}`, "error");
				return;
			}
			if (ctx.hasUI) {
				ctx.ui.notify(
					idle
						? "Team planning sent to the parent agent (displayed as a team-plan message); it will plan the team with team_create/team_add now."
						: "The parent agent is busy; team planning was queued as a follow-up and runs when the current work finishes.",
					"info",
				);
			}
		},
	});
	/**
	 * Pick back up this session's workers that still run (§app.chat-processes/workers): each one the
	 * host lists that this session's records know replaces its restored entry with a live worker. Its
	 * transcript so far is the record's and the file's; the host's feed brings the rest. A run that
	 * settled while no parent was here is announced once (chat-worker.ts), waking like a live one.
	 */
	let reattaching: Promise<void> | undefined;
	const reattach = (ctx: ExtensionContext): Promise<void> => {
		const host = workerHost?.current();
		const parent = parentOf(ctx);
		if (!host || !parent) return Promise.resolve();
		reattaching ??= (async () => {
			try {
				let refs: Awaited<ReturnType<typeof host.list>>;
				try {
					refs = await host.list();
				} catch {
					return; // No server to ask: they stay listed restored; the next start asks again.
				}
				for (const ref of refs) {
					if (shuttingDown) return;
					// Hidden chats are their own clients' (fork/background.ts, btw).
					if (ref.kind !== "worker") continue;
					if (agents.some((a) => a.id === ref.workerId && !isRestored(a))) continue;
					const ghost = agents.find((a): a is RestoredWorker => a.id === ref.workerId && isRestored(a));
					const manifest = ghost?.manifest ?? restoredViews.get(ref.workerId)?.manifest;
					if (!manifest) continue; // Not this session's record (another branch's process): left alone.
					// A worker resumed since runs in its recorded session: another chat of the same id is not it.
					if (manifest.ref?.locator && manifest.ref.locator !== ref.sessionFile && refs.some((r) => r.workerId === ref.workerId && r.sessionFile === manifest.ref!.locator)) continue;
					const launch = (manifest.launch ?? {}) as Partial<WorkerLaunchSpec>;
					const cwd = launch.cwd ?? manifest.spec?.cwd ?? ctx.cwd;
					let worker: Worker;
					try {
						worker = new ChatWorker(
							{
								id: ref.workerId,
								groupId: manifest.groupId ?? "run_restored",
								name: manifest.name ?? manifest.team?.role ?? ref.workerId,
								task: ghost?.task ?? manifest.spec?.taskPreview ?? "",
								cwd: ghost?.cwd ?? cwd,
								wake: manifest.spec?.wake ?? true,
								backend: "pi",
								...(launch.model ?? manifest.spec?.model ? { model: launch.model ?? manifest.spec?.model } : {}),
								...(launch.effort ?? manifest.spec?.effort ? { effort: launch.effort ?? manifest.spec?.effort } : {}),
								...(launch.tools ? { tools: [...launch.tools] } : {}),
								...(launch.mcpServers ? { mcpServers: [...launch.mcpServers] } : {}),
								...(launch.extensions ? { extensions: [...launch.extensions] } : {}),
							},
							{ onChange: scheduleRefresh, onSettled, onQuietSettled, onExit },
							{
								host,
								parent,
								attach: {
									ref,
									...(ghost ? { seed: { transcript: ghost.transcript, usage: ghost.usage, status: ghost.status, taskOutcome: ghost.taskOutcome, error: ghost.error, startedAt: ghost.startedAt, model: ghost.model, effort: ghost.effort } } : {}),
									...(manifest.settleKey ? { settleKey: manifest.settleKey } : {}),
									...(manifest.settleEntryId ? { settleEntryId: manifest.settleEntryId } : {}),
									...(manifest.settledAt ?? manifest.resumedAt ? { settledAt: Math.max(manifest.settledAt ?? 0, manifest.resumedAt ?? 0) } : {}),
									...(manifest.priorSettle ? { priorSettle: manifest.priorSettle } : {}),
								},
							},
						);
					} catch {
						continue;
					}
					try {
						const outside = remoteSessionFor(ctx) ? undefined : worktreeCwdRefusal({ sessionCwd: ctx.cwd, cwd: worker.cwd, set: restoreWorktrees(ctx.sessionManager.getBranch()) });
						if (outside) outsideWorktrees.add(worker.id);
						else outsideWorktrees.delete(worker.id);
					} catch {
						// Unknowable: not flagged.
					}
					// It ran on: the live worker replaces its restored entry (its usage is its whole session's).
					for (const old of agents.filter((a) => a.id === ref.workerId && isRestored(a))) removeWorker(old);
					restoredViews.delete(ref.workerId);
					const groupId = manifest.groupId ?? "run_restored";
					let group = groups.find((g) => g.id === groupId);
					if (!group) {
						group = { id: groupId, label: `${groupId} · re-adopted`, createdAt: manifest.firstAt ?? Date.now(), agents: [] };
						groups.push(group);
					}
					group.agents.push(worker);
					agents.push(worker);
					registry.resume(worker);
					if (manifest.team && teams.adoptHistoryTeam(manifest.team.teamId)) {
						ensureMailbox();
						wakeRejoinedMonitor(worker);
					}
				}
				if (!shuttingDown) rewakeInboxes();
			} finally {
				reattaching = undefined;
				refresh();
			}
		})();
		return reattaching;
	};
	pi.on("session_start", (_event, ctx) => {
		activeCtx = ctx;
		parentLoops = 0;
		discoverBackends();
		for (const entry of ctx.sessionManager.getEntries()) {
			if (entry.type === "custom" && entry.customType === "subagents-counters-v2") {
				const data = entry.data as { agentCounter?: number; groupCounter?: number } | undefined;
				if (Number.isSafeInteger(data?.agentCounter)) counter = Math.max(counter, data!.agentCounter!);
				if (Number.isSafeInteger(data?.groupCounter)) groupCounter = Math.max(groupCounter, data!.groupCounter!);
			}
			// Migrate IDs from the previous extension's persisted spawn results too.
			if (entry.type === "message" && entry.message.role === "toolResult" && isSpawnResult(entry.message.toolName, entry.message.details)) {
				const data = entry.message.details as { groupId?: string; spawned?: { id?: string }[] } | undefined;
				const groupMatch = typeof data?.groupId === "string" ? /^run_(\d+)$/.exec(data.groupId) : null;
				if (groupMatch) groupCounter = Math.max(groupCounter, Number(groupMatch[1]));
				if (Array.isArray(data?.spawned))
					for (const item of data.spawned) {
						const match = typeof item?.id === "string" ? /^ag_(\d+)$/.exec(item.id) : null;
						if (match) counter = Math.max(counter, Number(match[1]));
					}
			}
		}
		// IDs are reserved across every branch; displayed history only from the active one.
		teams.reserveCounter(ctx.sessionManager.getEntries());
		teams.restoreHistory(ctx.sessionManager.getBranch?.() ?? []);
		// Models that ran out of usage stay out for their hour across a reload (§teams.defaults/runtime-fallback).
		restoreDeadTuples(ctx.sessionManager.getEntries());
		failStreaks.clear();
		failedOver.clear();
		// A paused team stays paused across a reload: its resume check must still fire while it is idle.
		pausedTeams.clear();
		for (const teamId of pausedTeamsFrom(ctx.sessionManager.getBranch?.() ?? [])) pausedTeams.add(teamId);
		// The session's worker host, asked again (it is bound to the session now starting).
		workerHost?.dispose();
		workerHost = pi.events ? workerHostOf(pi.events) : undefined;
		// Asynchronous (transcript reads): earlier processes' workers appear once read, then those
		// still running are picked back up.
		void restoreWorkers(ctx)
			.catch(() => { /* Best effort: the records stay for the next start. */ })
			.then(() => (shuttingDown ? undefined : reattach(ctx)))
			.then(() => {
				// Kept monitor nudges are armed whether or not any member was picked back up
				// (§teams.defaults/wake-nudge): a session with none gets no mailbox from this.
				if (!shuttingDown && fs.existsSync(path.join(mailboxRoot ?? sessionMailbox(), "nudges.json"))) ensureMailbox();
			});
		refresh();
	});
	pi.on("session_tree", (_event, ctx) => {
		if (shuttingDown) return;
		// Live members stay session-owned; only read-only history follows the branch.
		teams.restoreHistory(ctx.sessionManager.getBranch?.() ?? []);
		// Restored workers follow the branch like history does; the Σ does not.
		applyBranch(ctx);
	});
	// Held completions (see onSettled) are released at the parent run's own boundaries.
	pi.on("agent_start", () => {
		parentLoops++;
		lastOutcome = undefined;
	});
	pi.on("turn_end", (event) => {
		lastOutcome = event.outcome;
		// A queued user message speaks first, alone: a settle released beside it would reach the model
		// in the same block (a Claude Code chat reads the two as one message from the user).
		const userPending = event.context?.pendingMessages?.some((m) => m.role === "user");
		// Context-only settles reach the context after every turn, as a follow-up sent mid-run did.
		if (!userPending) releaseHeld((h) => !h.wake, false);
		// Waking settles go out where the run would otherwise stop: these handlers run inside finishTurn,
		// before pi polls its follow-ups, so they continue this run.
		const content = (event.message as { content?: unknown }).content;
		const toolCalls = Array.isArray(content) && content.some((c) => (c as { type?: unknown } | null)?.type === "toolCall");
		if (!toolCalls && event.outcome === "completed" && !userPending) releaseHeld((h) => h.wake);
	});
	// What a waiting steer is (agent_wait's early stop): a team question the parent route sent, and a
	// message typed during a run, which Sova's composer and pi's TUI both queue as an interactive steer.
	pi.on("input", (event) => {
		if (event.source === "interactive" && event.streamingBehavior === "steer") userSteersQueued++;
		return { action: "continue" };
	});
	pi.on("message_end", (event) => {
		const m = event.message as { role?: string; customType?: string };
		if (m.role === "custom" && m.customType === "team-question") questionsQueued = Math.max(0, questionsQueued - 1);
		else if (m.role === "user") userSteersQueued = Math.max(0, userSteersQueued - 1);
	});
	pi.on("agent_end", (_event, ctx) => {
		parentLoops = Math.max(0, parentLoops - 1);
		questionsQueued = 0;
		userSteersQueued = 0;
		// A stopped run never wakes the parent, and leaves nothing queued in pi: context only.
		const aborted = lastOutcome === "aborted" || Boolean(ctx?.signal?.aborted);
		releaseHeld(() => true, aborted ? false : undefined);
	});
	pi.on("session_shutdown", async () => {
		// Best effort: leftovers reach the transcript without starting a turn.
		collecting.clear();
		try {
			releaseHeld(() => true, false);
		} catch {
			/* The session may already be gone. */
		}
		held.clear();
		shuttingDown = true;
		wakes?.dispose();
		unregisterWorkersListener?.();
		publishWorkers();
		unregisterBackendListener?.();
		unregisterRemoteListener?.();
		unregisterSandboxListener?.();
		unregisterModeListener?.();
		unregisterModeStateListener?.();
		unregisterDialogListener?.();
		backends.clear();
		activeCtx = undefined;
		if (refreshTimer) clearTimeout(refreshTimer);
		if (mailboxTimer) clearInterval(mailboxTimer);
		mailboxTimer = undefined;
		clearCoordinationTimers();
		try {
			teamWidget?.clear();
		} catch {
			/* The UI may already be gone. */
		}
		teamWidget = undefined;
		teamWidgetUi = undefined;
		teamWidgetSuppressed = false;
		try {
			closeWorkspace?.();
		} catch {
			/* Already closed. */
		}
		workspaceView?.dispose();
		workspaceKind = undefined;
		workspaceView = undefined;
		renderWorkspace = undefined;
		closeWorkspace = undefined;
		overlayHandle = undefined;
		backendDialogs.clear();
		composingEditor = false;
		// Every worker runs on and is picked back up by the next manager (dispose lets go); a failed
		// batch's workers are still stopped.
		await Promise.all([
			...agents.filter((a) => !rollingBack.has(a)).map((a) => a.dispose()),
			...[...rollingBack].map((a) => Promise.resolve().then(() => a.kill("spawn batch rolled back after factory failure")).catch(() => a.dispose())),
		]);
		workerHost?.dispose();
		rollingBack.clear();
		agents.length = 0;
		groups.length = 0;
		finished.clear();
		teams.clear();
		registry.clear();
		restoredViews.clear();
		restoreGeneration++;
		// The mailbox and its nudges are kept for the next manager (§teams.defaults/wake-nudge).
		mailboxRoot = options.mailboxRoot;
		nudgesLoaded = false;
		wakes?.dispose();
		wakes = undefined;
		inbox = undefined;
		freshMembers.clear();
		capsSeen.clear();
	});
}

export default function subagentsExtension(pi: ExtensionAPI): void {
	registerSubagents(pi);
}
