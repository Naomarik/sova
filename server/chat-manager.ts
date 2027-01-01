import { CREATE_SETTINGS_TOOL, createSettingsTool } from "./create-settings-tool";
import { ANTIGRAVITY_COMPACT_REFUSAL, ANTIGRAVITY_REWIND_REASON, modelCapabilities } from "../shared/antigravity";
import { fireworksModelName, namedModel, providerWord } from "../shared/fireworks";
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { type ChatDialogInfo, type ChatLifecycleEvent, type ChatRunEvent, type ChatSpecialKind, type RunStartAnswer, type ServerToolCall, type ServerToolDecl, type ServerToolOutcome, type SpecialSpec, SHELL_CLOSING_TEXT, unsentRefusal, type WorkerHost, type WorkerSpec } from "../shared/chat-runtime";
import { BUILTIN_TOOLS as WORKER_BUILTIN_TOOLS, WORKER_HOST_DISCOVER_EVENT, WORKER_HOST_EVENT, type WorkerHostAnnouncement } from "../pi-config/extensions/subagents/worker-host.ts";
import { prepareOwnerArea } from "../shared/decisions";
import { LOGIN_UNCHANGED } from "../shared/protocol";
import { type ChatProfileEntryData, type ChatProfileState, type ProfileSwitchResult, type ProfileSwitchTarget } from "../shared/profile-switch";
import { type BatonSentData, OPERATOR } from "../shared/baton";
import type { MemberSentData } from "../shared/senders";
import { frameMember } from "./member-frame";
import type { ChatClaudeLogin, ChatClientMessage, ChatModeResult, ChatServerMessage, HeldChatState, V1EventFrame, V2EventFrame, ModeApplies, ModeInfo, OverseerDialogAnswerData, ProjectModeApproval, ProjectModeApprovalNeeded, OverseerSentMarkerData, QueueItem, RegenerateRefusal, SandboxApplyResult, SandboxInfo, ShellRefusal, SlashCommand, TranscriptItem, WorkerInfo } from "../shared/protocol";
import { COMPACT_COMMAND, COMPACT_IMAGES_REFUSAL, compactCommand } from "../shared/compact";
import type { LinkedAgentInfo } from "../shared/mesh-links";
import { isLinkMessage, parseLinkMessage } from "../shared/link-message";
import { isTopicBatch } from "../shared/topic-message";
import { parseWakeNudge } from "../shared/wake";
import { recordPress, recordProgram } from "./message-labels";
import { inputSourceOf, type QueueImage, type QueueKind, WebQueue, type WebQueueItem } from "./queue";
import { decodeWorkers } from "./insights";
import { readLive, readOwnLiveRecords, workerCountsOf } from "./live";
import { sessionsChanged } from "./list-generation";
import { appliesAfter, type BranchEntries, chatModeOf, CREATE_NOT_TAKEN, defaultPatchOf, mergeMode, MINOR_MODES, modeApplyPlan, modeInfo, pinEntryFor, readMode, saveModeOf, typedMajorMode, writeMode, type ModePatch, type ModeState } from "./mode-state";
import { loadDefaults } from "./web-defaults";
import { subagentProfilesInfo, requireSubagentProfile, saveSubagentProfileDefault } from "./subagent-profiles";
import { restorePick, pickEntryFor, shortModel } from "../pi-config/extensions/subagents/subagent-profiles.ts";
import { isBuiltinProfileId, shippedChatModel } from "../pi-config/extensions/subagents/builtin-profiles.ts";
/** The profile a chat is on when it names none: Off (§chat.subagent-profiles/off). */
/** No profile to name: a chat whose helpers can't be named (Sova's own chats, which show no picker, or a library that
    can't be read), or one with no helper profile at all (nothing chosen, no account connected). An older build's Off
    key and id, and no name: never the word "Off". */
const OFF_ON = Object.freeze({ id: "off", key: "sova:default", name: "" });
import { MEMBER_ENV, memberStanding } from "../pi-config/extensions/subagents/mailbox.ts";
import { modelAllowed, modelDenial, readModelPolicy } from "./model-policy";
import { forgetModelCaches, toContextInfo, workerWindowResolver } from "./models";
import { startClaudeModelsSync } from "./claude-models-sync";
import { claudeSpawnModels, WorkerContextReader, withWorkerContext } from "./worker-context";
import { resumeWorker, type ResumeOutcome } from "./worker-resume";
import { applySandbox, onSandboxAppend, sandboxInfo, sandboxMessage, type SandboxHost } from "./sandbox-state";
import type { SandboxState } from "../pi-config/extensions/sandbox/state.ts";
import { chatClaudeLogin, chooseLogin, claudeLoginAfterHello, claudeLoginMessage, followClaudeLogins, hostLoginPool, isClaudeLoginEntry, LoginPick, loginName, loginReservationRefusal, pullStep, type LoginPool } from "./claude-login-state";

import { rowsOfEntry } from "./transcript";
import { encodedRows, rowsOfBranch } from "./transcript-rows";
import { isShellMessage, onWire, onWire1, rowFor, withRows, type ReplyLookup } from "./wire-rows";
import { perfRecordOf, ReplyTimer, type ReplyOutcome } from "./reply-timing";
import { appendPerfRecord, replyTimingOf, type PerfKind } from "./perf-record";
import { appendToolRunRecord, ToolRunTimer } from "./tool-run-record";
import { replyTimingsOf } from "./reply-facts";
import type { ReplyTiming } from "../shared/harness-wire";
import { producerId } from "../pi-config/extensions/llm-inflight/tracker.ts";
import { readDeviceId } from "../pi-config/extensions/llm-inflight/usage-record.ts";
import type { CompactOutcome, DialogBridge, EntryId, HarnessEvent, HarnessModel, HarnessSession, HEntry, HookCtx, ImageInput, SessionState, SessionStateWriter, StateKind, StateView, ToolCtx, ToolResult, ToolSpec, ToolUpdate } from "../shared/harness";
import { branchOf, historyOf, lineHeader, readPi, storedAsString } from "./harness/pi/reader";
import { stateView } from "./harness/state-view";
import { LiveTail } from "./chat-runtime/live-tail";
import { takeWriterLock, type WriterLock, WriterLockHeld } from "./chat-runtime/writer-lock";
import { sovaNamedKind } from "../shared/fixed-names";
import { CHECK_CHAT_REFUSAL, checkChatOf } from "../shared/quiet-chats";
import { checkChatExtensions, checkConfined, checkHelperExtensions, checkHelperSpec, checkSpawnRefusal, checkToolAllowed, checkToolGate, NOTHING_LOADS, nothingLoaded, removals } from "./check-chat-loadout";
import { agentLaunchFlags } from "./transport/agent-scope";
import { extensionFlagValues, getModelRuntime, openPiSession, type OpenFlags, type OpenRead, type PiBuild, type PiModelRuntime, reapplyClaudeModels, warmClaudeCodeProvider as warmPiProvider } from "./harness/pi/open";
import type { PiExtensionAPI, PiLoaderOptions, PiToolDefinition } from "./harness/pi/extension-types";
import { PiChatHost } from "./harness/pi/host";
import { contextOfBranch } from "./harness/pi/usage";
import { extensionEntries } from "./harness/pi/state";
import { modesEntries, ownExtension, workerModePaths } from "./harness/pi/own-code";
import { modesBridgeExtension, type ModesHandle } from "./harness/pi/modes";
import { type InstructionsHandle, modelInstructionsExtension } from "./harness/pi/model-instructions";
import { subagentTextFor } from "./model-instructions";
import { olderChatJobOfFile, sovasOwnJob } from "./chat-job";
import { isLegacyClaudeId, resolveLegacyClaude } from "../pi-config/extensions/claude-code/catalog.ts";
import { isAlreadyProcessing } from "./harness/pi/session";
import { isCompactionInProgress } from "./harness/pi/history-ops";
import { ALIGN_LAUNCH, type AlignLaunchData, BATON_SENT, type ChatJob, FANOUT_MEMBER, LINK_MEMBER, LOADOUT, MCP_NOTE, MEMORY, MODE, CHAT_PROFILE, OVERSEER, OVERSEER_DIALOG_ANSWER, OVERSEER_SENT, PROFILE, SESSION_SENT, MEMBER_SENT, SHELL_CLOSED, SHELL_RUN, SUBAGENT_PROFILE, TOPIC_DELIVERED, stateKindOf } from "./harness/state-kinds";
import { ChatShell } from "./chat-shell";
import { piPrepare, toolCtx, toPiTool } from "./harness/pi/tools";
import { forgetSpecial, specialLoadout, specialWriter } from "./chat-special";
import { cutTail, helloAfterHave, type HistoryPart, pullFields } from "./tail-hello";
import { isOverseerId } from "./overseer-store";
import { attachStreamGuard, capsFor, type StreamTrip } from "./stream-guard";
import { targetOfCwd } from "./targets";
import { cwdFallbackNote, inHeldPartialFolder, probeFolder, retiredFallbackFacts, type CwdFallback } from "./session-cwd";
import { sovaToken } from "./auth";
import { ForeignWriteGuard, markOwned, markOwnedStat, ownedWriteReading, recentForeignWriteAgeSec } from "./write-guard";
import { monitorExtension } from "./resource-monitor";
import { SHELL_GUARD_FACTORY } from "./shell-guard-extension";
import { forkCacheExtension } from "../pi-config/extensions/subagents/fork/cache.ts";
import { VIS_CHECK_TOOL, visCheckExtension, type VisCheckHost } from "./vis-check";
import { MEMORY_COMPACTION_REFUSAL, memoryExtension, type MemoryHost } from "./harness/pi/memory";
import { shellModelExtension } from "./harness/pi/shell";
import { deeperContextExtension } from "./harness/pi/deeper-context";
import { inProjectHere, skillDescentAllowed } from "./skill-descent";
import { backgroundJobsExtension } from "./harness/pi/background-jobs";
import { editAskExtension } from "./harness/pi/edit-ask";
import type { EditAskPort } from "./edit-ask-port";
import { mcpExtension } from "./harness/pi/mcp";
import { askedList } from "./mcp/folder";
import { NO_MCP, normalizeChatList, type McpChatList } from "./mcp/list";
import type { McpListAsk } from "./mcp/chat";
import type { McpNote } from "../shared/mcp";
import { LOADING_TOOLS } from "./deeper-context";
import { playbookExtension, type PlaybookHost } from "./harness/pi/playbook";
import { playbookHost } from "./playbook-host";
import { playbookCommandRows } from "./playbook-runs/commands";
import { PLAYBOOK_CARD_NOTE } from "./playbook-runs/note";
import { ChatMemory } from "./memory/chat";
import { readOverseerSettings } from "./overseer-store";

/** An overseer's own memory switch in force: the Overseer's from the state root's
    overseer.json, a project overseer's from the file its loadout names; no saved choice = on, UniiChat; the size is Settings → Memory's for the type. */
function overseerMemoryNow(file: string | undefined): OverseerMemoryInForce {
  if (!file) return overseerMemoryOf(readOverseerSettings().memory);
  let raw: unknown;
  try {
    raw = (JSON.parse(readFileSync(file, "utf8")) as { memory?: unknown } | null)?.memory;
  } catch {
    raw = undefined;
  }
  return overseerMemoryOf(parseOverseerMemory(raw));
}
import { withWebMinors, withWebMode } from "./memory/permit";
import { approvalNeededText, checkProjectSwitch, listingFor, projectModesInfo, withheldOn } from "./project-mode-menu";
import { isApproved, isApprovedByUser, recordApproval } from "./project-mode-approvals";
import { approvalRootOfCopy } from "./modes/personal";
import { ownerState } from "./modes/extension-modes";
import { EXTENSION_KEY_PREFIX } from "../pi-config/extensions/mode/project-tools-approval.ts";
import { ModeActions, notHereFor, type ModeCommandOutcome } from "./mode-commands";
import { projectModesOf, restoreProjectSnapshots } from "../pi-config/extensions/mode/state.ts";
import type { ProjectModeRef } from "../shared/project-modes";
import { overseerMemoryOf, type OverseerMemoryInForce, parseOverseerMemory, saveDefaultMemoryType } from "./memory/settings";
import { MEMORY_TOOLS } from "../shared/memory";
import { projectEngine } from "./project-services/routes";
import { projectVerbsExtension, projectVerbsOffered, sessionInstanceNote, sessionVerbsSlim, slimSessionVerbs } from "./project-services/tools";
import { offeredToolExtension, servedToolsExtension, servedVisToolsExtension } from "./served-tools";
import { EXTENSION_DEV_DECL, extensionDevTool, withExtensionDev } from "./extension-dev-tool";
import { specToolExtension } from "./spec-tools";
import { REVIEW_TOOL } from "./review-callers";
import type { CardAnswer } from "../pi-config/extensions/mode/events.ts";
import { BACKGROUND_JOB_TOOL } from "./background-jobs-request";
import { WEB_TOOL_NAMES, webTools } from "./web/tools";
import { lookalikesHidden, LOOKALIKE_WEB_TOOLS, webOffered } from "./web/offered";
import { withSandboxNote } from "./sandbox-note";
import { JOB_CARDS_ENV } from "./background-jobs";
/** wake-nudge.ts of this code copy: a worker with no wake_nudge of its own still delivers its jobs' end cards (cards only). */
/** This copy's own extensions, whatever the agent dir links to. */
const OWN_EXTENSIONS = fileURLToPath(new URL("../pi-config/extensions/", import.meta.url));
const JOB_CARDS_EXTENSION = fileURLToPath(new URL("../pi-config/extensions/wake-nudge.ts", import.meta.url));
import { TOUR_TOOLS } from "../shared/tour";
import { DESIGN_TOOLS } from "./design/tools";
import { tourTools } from "./tours/tools";
import { excludedTools, GRANT_TOOLS, keyOf, KNOWN_REMOVABLE_TOOLS, parseMine, searchToolsFor, singletonRaceText, type ProfileEntryData, type Removable, type SessionSentData } from "../shared/profiles";
import { entryOverrides, leavesOut, loadoutOnBranch, loadoutOverrides, loadoutStamp, normalizeLoadout, pristineLoadout, sameLoadout, type LoadoutEntryData, type LoadoutState } from "./session-loadout";
import type { FolderRule } from "../shared/folder-rule";
import { RunState, SessionLimits, sessionPowersExtension } from "./session-powers";
import { QUEUE_OPEN_TOOL, queuePushExtension, topicStore } from "./topics";
import { OFFER_NOTE_MESSAGE, OFFER_TOOL } from "../shared/session-offers";
import { CARD_NOTE_MESSAGE, CARD_TOOL } from "../shared/transcript-cards";
import { cardNoteRender } from "./transcript-cards-note";
import { installVisOwnKindsHook, recordedCardSnapshot } from "./transcript-cards";

// A chat's own drawing kinds reach its vis_guide tool (§chat.transcript-cards/drawing-kinds).
installVisOwnKindsHook();

/** The offer note in this process (a chat the server hosts itself: tests). */
const offerNoteHere = async (sessionId: string): Promise<string | null> => (await import("./session-offers")).offerNoteFor(sessionId);
const playbookCardNoteHere = async (sessionId: string): Promise<string | null> => (await import("./playbook-runs/note")).playbookCardNote(sessionId);
const cardNoteHere = async (sessionId: string, since: string | null, holds: string[]): Promise<string | null> =>
  (await import("./merge-queue/card-note")).withMergeCardNote((await import("./transcript-cards")).cardNoteFor(sessionId, since), sessionId, since, holds);
import { noteUsageSession, registerUsageSession, resolveUsageAttribution } from "../pi-config/extensions/llm-inflight/attribution.ts";
import { webInForce } from "./web-settings";
import { visToolsWanted } from "../pi-config/extensions/mode/minor.ts";
import { alignInForcePick } from "./align-settings";
import { agentRoot, stateRoot } from "./state-root";
import { ARCHIVED_REFUSAL } from "./archived-sessions";
import { SendKeys } from "./send-keys";
import { UserTurns } from "./user-turns";
import { markBackground } from "../pi-config/extensions/provider-limits/gate.ts";

/** How often a chat's pull of a login from another device checks whether it has arrived. */
const PULL_POLL_MS = 2_000;

const GUARD_POLL_MS = 3000;
const PERF_KINDS_SET: ReadonlySet<string> = new Set(["main", "worker", "overseer"]);
/** The entry a message was written as, or null. */
/** A `/mode …` command: what it does is the extension's, so the server reads it back. */
const isModeText = (text: string): boolean => /^\/mode(\s|$)/.test(text.trim());

const safeId = (harness: HarnessSession, message: unknown): string | null => {
  try {
    return harness.persistedId(message);
  } catch {
    return null;
  }
};
/** Hosted workers' context fill, read off their transcripts' tails; shared, mtime-gated. */
const workerContextReader = new WorkerContextReader();

/** This server's own bound origin, for the `link` extension's `sova-link` flag (setLinkOrigin). */
let linkOrigin: string | null = null;
/** Set once the listener is bound (server/index.ts, through server/link-delivery.ts); runtimes
    opened from then on get it. */
export function setLinkOrigin(origin: string): void {
  linkOrigin = origin;
}
export const currentLinkOrigin = (): string | null => linkOrigin;
/** The token the link tools send back (§app.access/callers): this server's own, unless the process
    hosting the chat was handed its server's (a chat process, §app/chat-processes). */
let linkToken: string | null = null;
export function setLinkToken(token: string | null): void {
  linkToken = token;
}

/** Where a chat's runs in flight are recorded, for resuming what a death cuts off: the chat process's
    in-flight marker (§app.chat-processes/crash). Unset (the server's own process): nowhere. */
export interface RunRecorder {
  started(path: string): void;
  settled(path: string): void;
  markResuming(path: string): void;
}
const NO_RECORDER: RunRecorder = { started() {}, settled() {}, markResuming() {} };
let runRecorder: RunRecorder = NO_RECORDER;
export function setRunRecorder(r: RunRecorder | null): void {
  runRecorder = r ?? NO_RECORDER;
}
/**
 * An ordinary chat's server-hosted tools in a chat process of its own (§app/chat-processes): the
 * declarations of `project_verbs` and `queue_push`, in loadout order, which the chat registers in
 * place of the extensions that would run them in this process (whose singletons are not wired
 * there). Unset (the server's own process): the tools run here.
 */
let servedDecls: readonly ServerToolDecl[] | null = null;
export function setServedTools(decls: readonly ServerToolDecl[] | null): void {
  servedDecls = decls;
}

/** What an ordinary chat's extensions ask the server that no setter of their own reaches: the
    playbook host and the instance note's render. Unset, this server's own. */
export interface ChatHosts {
  playbook?: PlaybookHost;
  instanceNote?: (ctx: HookCtx) => Promise<string | null>;
  /** The offer tool's note of a run button's outcome (§chat.offers/card). */
  offerNote?: (sessionId: string) => Promise<string | null>;
  /** The note of the playbook cards this chat shows that wait on it to fill a choice (server/playbook-runs/note.ts). */
  playbookCardNote?: (sessionId: string) => Promise<string | null>;
  /** The list a chat takes now (§app.mcp/tool-list): projects live in the server's engines. */
  mcpList?: (ask: McpListAsk) => Promise<McpChatList | null>;
  /** A worker's server failed under its confinement: the chat that started it hears (§app.mcp/sandbox). */
  mcpTell?: (parent: string, note: McpNote) => void;
  /** The transcript cards' note of answers given at once since `since` (§chat.transcript-cards/answering). */
  cardNote?: (sessionId: string, since: string | null, holds: string[]) => Promise<string | null>;
  /** Puts a card of differences into its work's record (server/spec-work/), or says why it isn't there. */
  putCard?: (doc: unknown, cards: unknown, drops: unknown) => Promise<CardAnswer>;
  /** Asking extensions before an edit (§app.extensions/edit-ask). */
  editAsk?: EditAskPort;
  /** The context file and skill decisions a new chat in `cwd` starts with (the approval list lives in the server's engines). */
  folderRule?: (cwd: string) => Promise<FolderRule>;
}
let chatHosts: ChatHosts = {};
export function setChatHosts(h: ChatHosts): void {
  chatHosts = h;
}

/** A pane's "Reload now" (`reload_code`), where the process hosting the chat runs code of its own
    (a chat process, §app.chat-processes/code-pickup). Unset: the chat runs the server's code. */
let codeReload: ((client: ChatClient) => void) | null = null;
export function setCodeReload(fn: ((client: ChatClient) => void) | null): void {
  codeReload = fn;
}

/** The chat's next run is a resume: cut off again, it is not resumed a second time. */
export const markRunResuming = (path: string): void => runRecorder.markResuming(path);

/**
 * The extension flags every webapp-hosted runtime starts with (named in pi's words by
 * server/harness/pi/open.ts, OpenFlags).
 *
 * - topic outline: topic-outline only summarizes in the TUI unless its host opts in;
 *   opt in so web chats get outlines.
 *   Workers never get it, and neither does a session carrying an older build's group-member
 *   marker (`outline: false`, FANOUT_MEMBER_ENTRY).
 * - `target`: a remote session (cwd = a target placeholder, server/targets.ts) switches
 *   pi-config's remote extension on for that target.
 * - the Claude Code provider: always set, so the claude-code extension registers the Claude Code
 *   CLI's models as first-class pi models (§app.claude-code-provider/always-on). With no `claude`
 *   CLI the extension registers nothing and the session carries on.
 * - the link: this server's own bound origin (setLinkOrigin), switching pi-config's `link`
 *   extension on (its tools call the /api/mesh/links/* routes), and which tools it registers
 *   (§mesh.links/tools): `member` for a link member session (its LINK_MEMBER marker, written by its
 *   create), all seven from its start; `legacy` for every other: all seven once it is in a live link
 *   (the extension asks the server's `sova:link-live` hook, app.ts), at its next request, else only
 *   the tools its transcript already declares (a session an earlier build hosted); either is dropped
 *   at a compaction that finds it in no live link. Absent until
 *   the listener is bound; workers and the TUI never get it, so they register no link tool. Beside it,
 *   this server's per-install token, which the link tools send back as `x-sova-token`
 *   (§app.access/callers). In-process only: never argv, never env.
 * - adversarial review and the align mode's Visuals: what the chat's launch record says
 *   (§chat.alignment-review/flag, §chat.alignment/visuals; ALIGN_LAUNCH, alignLaunchOf), so a chat keeps
 *   what it began with across every later start. Without a record (a caller with no chat), the review
 *   switch as saved now, and no Visuals flag (the extension then reads mode-align.json itself).
 * - slim tools (pi-config/extensions/mode/slim-tools.ts): always, so every main chat's extensions register their
 *   slim forms (agent_ops and team_ops, show_changes, vis_guide and vis_check, pi's docs section); a special
 *   loadout (the Overseer) is started without it, and a worker's launch never goes through here: both keep the
 *   long forms.
 */
/** The merge thread's sandbox flags: On, read-only level, the cwd never writable. */
export const MERGE_THREAD_FLAGS = { sandboxOn: true, sandboxReadOnly: true, cwdNotWritable: true } as const satisfies Partial<OpenFlags>;

function sessionFlags(cwd: string, outline = true, linkTools: "member" | "legacy" = "legacy", launch?: AlignLaunchData): OpenFlags {
  const flags: OpenFlags = { outline };
  const target = targetOfCwd(cwd);
  if (target) flags.target = target;
  flags.claudeCode = true;
  if (launch ? launch.review : webInForce()["alignment.review"].value) flags.review = true;
  if (launch) flags.alignVisuals = launch.visuals;
  flags.slimTools = true;
  if (linkOrigin) flags.link = { origin: linkOrigin, token: linkToken ?? sovaToken(), tools: linkTools };
  return flags;
}

/**
 * The launch flags a chat's runtime is built with (its build's `flags`): sessionFlags, then what its kind adds. A special
 * loadout (the Overseer's own chat) keeps the long tool forms; the merge thread its sandbox (MERGE_THREAD_FLAGS); a
 * Transport agent's chat its scope (`agent`, read last, as agentLaunchFlags answers); Sova's machine-facing chats no reply
 * shape; those and the special loadouts no built-in helper profile; an extension's check chat that kept the shell or the
 * edit tools (`check`: what it does without) its sandbox On. The one builder of a chat's launch flags, and its
 * hand-off record's.
 */
export function launchFlagsOf(i: { cwd: string; outline: boolean; linkTools: "member" | "legacy"; launch?: AlignLaunchData; special: boolean; named: ReturnType<typeof sovaNamedKind>; check?: readonly Removable[] | null; agent: () => Partial<OpenFlags> | null }): OpenFlags {
  return { ...sessionFlags(i.cwd, i.outline, i.linkTools, i.launch), ...(i.special ? { slimTools: false } : {}), ...(i.named === "merge-thread" ? MERGE_THREAD_FLAGS : {}), ...(i.agent() ?? {}), ...(i.named || i.check ? { replyShapeOff: true } : {}), ...(i.special || i.named || i.check ? { noHelperProfile: true } : {}), ...(i.check ? { link: undefined } : {}), ...(i.check && checkConfined(i.check) ? { sandboxOn: true } : {}) };
}

/** The extension flags a runtime is handed: none for a loadout that loads no extension (a flag
    nobody registered only logs "Unknown option"), else sessionFlags. Exported for the tests. */
export function extensionFlagsFor(cwd: string, outline: boolean, noExtensions: boolean, linkTools: "member" | "legacy" = "legacy", launch?: AlignLaunchData): Map<string, boolean | string> {
  return noExtensions ? new Map() : extensionFlagValues(sessionFlags(cwd, outline, linkTools, launch));
}

/** A chat's launch values and whether its file holds them yet. */
export interface AlignLaunch {
  data: AlignLaunchData | null;
  recorded: boolean;
}

/**
 * What a chat's align mode starts with (§chat.alignment-review/flag, §chat.alignment/visuals): its launch
 * record when the file has one (`recorded`), else what its first start takes now — the review switch as
 * saved, and Visuals by the chat's subagent profile (its pick on the branch, else this device's default),
 * else mode-align.json. The caller writes an unrecorded one with the chat's first message.
 */
export function alignLaunchOf(state: Pick<SessionState, "branch" | "file">): AlignLaunch & { data: AlignLaunchData } {
  const recorded = state.file().first(ALIGN_LAUNCH)?.data;
  if (recorded) return { data: recorded, recorded: true };
  const pick = state.branch().latest(SUBAGENT_PROFILE)?.data.profile;
  return { data: { v: 1, review: webInForce()["alignment.review"].value, visuals: alignInForcePick(pick)["alignment.visuals"].value }, recorded: false };
}

/** The extensions every ordinary session loads beyond pi-config's: resource monitoring, inherited
    fork-cache affinity and the macOS kill guard (server/shell-guard.ts). None changes prompt sections or tool declarations by loading. A caller that passes its own list for an ordinary session
    starts from this one; the special loadouts keep exactly their own (none has bash). */
export const defaultExtensionFactories = (inProject: boolean, subfolders = true) => [
  { name: "sova-resource-monitor", factory: monitorExtension },
  { name: "sova-fork-cache", factory: forkCacheExtension },
  SHELL_GUARD_FACTORY,
  // Subfolder AGENTS.md / CLAUDE.md files, attached to the read/edit/write result that first reaches them, where the
  // chat looks below its folder (server/skill-descent.ts: `inProject`, its folder is a project's); none for a check chat.
  ...(subfolders ? [deeperContextExtension({ inProject })] : []),
  // What a bash call leaves running is kept as a background job (§app.background-jobs/keeping).
  backgroundJobsExtension(),
  // An edit an extension covers is asked about before it is made (§app.extensions/edit-ask).
  editAsk(),
];
/** The default extensions of a chat in no project (the provider's warm-up has no chat). */
export const DEFAULT_EXTENSION_FACTORIES = defaultExtensionFactories(false);

/** Asking extensions before an edit, for a chat in the server's own process. */
const editAskHere: EditAskPort = {
  ask: async (a) => (await import("./edit-ask-live")).editAsks().ask(a),
  report: async (r) => (await (await import("./edit-ask-live")).editAsks().report(r), true),
  note: async (id, had) => (await import("./edit-ask-live")).editAsks().note(id, had),
};
/** The hook every chat, worker and team member with an edit tool loads. */
function editAsk() {
  return editAskExtension(() => chatHosts.editAsk ?? editAskHere);
}

const mcpListHere: NonNullable<ChatHosts["mcpList"]> = async (ask) => (await import("./mcp/chat")).chatListFor(ask);
/** The folder decisions the server sent with a chat process's open, by path (its builds use these). */
const presetFolderRule = new Map<string, FolderRule>();
export function setFolderRule(path: string, rule: FolderRule | null): void {
  if (rule) presetFolderRule.set(path, rule);
  else presetFolderRule.delete(path);
}
/** Whether each chat's folder belongs to a project added to Sova, as the server said with its open (every kind of
    chat in a process of its own), by path. */
const presetProjectFact = new Map<string, boolean>();
export function setProjectFact(path: string, inProject: boolean | null): void {
  if (inProject === null) presetProjectFact.delete(path);
  else presetProjectFact.set(path, inProject);
}
/** The chats the server's open named as Sova's own from before their files said so (server/chat-job.ts), by path. */
const olderSovaJobs = new Set<string>();
export function setOlderSovaJob(path: string, own: boolean): void {
  if (own) olderSovaJobs.add(path);
  else olderSovaJobs.delete(path);
}
/** The same as each chat's latest build took it, by path: its / menu reads it. */
const builtProjectFact = new Map<string, boolean>();
/** A build's: the server's word from the open, else read here (a chat this server hosts itself). */
const projectFactFor = async (path: string, cwd: string): Promise<boolean> => presetProjectFact.get(path) ?? (await inProjectHere(cwd));
/** Whether the chat of `path` in `cwd` looks below its folder (server/skill-descent.ts), by its latest build's fact. */
const descendsHere = (path: string, cwd: string): boolean => skillDescentAllowed(cwd, { home: homedir(), inProject: builtProjectFact.get(path) ?? false });
const folderRuleHere: NonNullable<ChatHosts["folderRule"]> = async (cwd) => (await import("./projects/folder-rule")).folderRuleForCwd(cwd);
/** The folder decisions for a new chat's build; none decided when they can't be read. */
const folderRuleFor = async (cwd: string): Promise<FolderRule> => {
  try {
    return await (chatHosts.folderRule ?? folderRuleHere)(cwd);
  } catch (err) {
    console.warn(`[chat] approvals for ${cwd}: ${err instanceof Error ? err.message : String(err)}`);
    return (await import("./projects/folder-rule")).fallbackRule();
  }
};
const mcpTellHere: NonNullable<ChatHosts["mcpTell"]> = (parent, note) => void import("./mcp/chat").then((m) => m.tellParent(parent, note));

/** Register the Claude Code provider without waiting for the user to open a session: a throwaway
    session with the default extensions and the provider flag alone (server/harness/pi/open.ts).
    Best-effort; never throws. `onStep` hears each step as it begins (§app.chat-processes/boot-log). Sova's
    engine runs its modes, as in every chat (§chat.mode-menu/sova-runs-modes). */
export function warmClaudeCodeProvider(modelRuntime: PiModelRuntime, cwd: string, onStep?: (step: string) => void): Promise<void> {
  return warmPiProvider(modelRuntime, cwd, DEFAULT_EXTENSION_FACTORIES, onStep);
}

let runtimeWarm: Promise<void> | null = null;
/**
 * The chat runtime's own start, once per process: its instrumented model runtime (getModelRuntime
 * counts every call it makes) with the Claude Code provider registered in it, whatever extensions
 * the chats it opens load. A loadout that loads no extension (a project overseer, a baton) never
 * registers the provider itself, so once this has started its open waits for it. Best-effort; never
 * throws. `onStep` hears Sova's name for each step as it begins: a chat process's start-up trail
 * (§app.chat-processes/boot-log, recorded by server/chat-runtime/main.ts). By default nothing hears
 * them, and the server's own warm-up passes none: it logs and sends nothing of a trail.
 */
export function warmChatRuntime(onStep: (step: string) => void = () => {}): Promise<void> {
  if (runtimeWarm) return runtimeWarm;
  // Before the provider registers: the learned Claude list, and its watch for this process's runtime.
  startClaudeModelsSync(() => {
    forgetModelCaches();
    return reapplyClaudeModels();
  });
  onStep("model setup");
  runtimeWarm = getModelRuntime().then(
    (runtime) => warmClaudeCodeProvider(runtime, agentRoot(), onStep),
    (err) => console.warn("[chat] claude-code warm-up skipped:", err instanceof Error ? err.message : String(err)),
  );
  return runtimeWarm;
}

/** pi's ThinkingLevel ladder (see server/models.ts, which mirrors the semantics). */
const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
/** How many sends' client ids a chat remembers as taken (ChatSession.takenSends). */
const TAKEN_SENDS_MAX = 1000;

/** A refusal to write. code per shared/protocol.ts: busy = TUI owns it (force never helps),
 *  recent = unknown writer (reconnect with &force=1), reloaded = another client reloaded the runtime. */
export class BusyError extends Error {
  constructor(
    message: string,
    readonly code: "busy" | "recent" | "reloaded" = "busy",
  ) {
    super(message);
  }
}

/** A mode switch refused because this chat has one fixed mode: the Overseer is always in normal mode
 *  (server/overseer.ts keepNormal), and a baton session has no mode at all (§app.baton/goal-and-loadout).
 *  POST /api/mode answers it with a 409. */
/** A gesture this session refuses by its rules (a baton session's composer while someone else
 *  holds the baton, a mode switch where there is no mode): reported with code "refused" and its
 *  own message, never as an internal failure. */
export class RefusedError extends Error {}

/** The /ws/chat error code of a failure. */
const errorCode = (err: unknown) => (err instanceof BusyError ? err.code : err instanceof RefusedError ? ("refused" as const) : ("internal" as const));

/** An ordinary chat that is archived: it reads only until it is unarchived, so nothing opens it
 *  (§chat.transcript/instant-open, "An archived chat"). /ws/chat answers it `closed` (`archived`),
 *  never a retry; a request answers it 409 with its message. */
export class ArchivedError extends RefusedError {
  constructor() {
    super(ARCHIVED_REFUSAL);
  }
}

export class ModeRefusedError extends RefusedError {
  /** `approvedNow`: the modes an extension brings that the switch approved before it was refused (ChatModeResult's). */
  constructor(message = "The Overseer is always in normal mode.", public approvedNow?: string[]) {
    super(message);
  }
}

/**
 * A session that cannot be opened until something outside this server changes — today, a stored
 * `cwd` that no longer exists (the SDK refuses to build a runtime for it). Unlike BusyError this
 * is not worth retrying: reconnecting re-runs the same failure and appends another error to the
 * client's thread, which is how one reaped directory produced dozens of identical banners.
 */
export class ConfigError extends Error {
  constructor(
    message: string,
    /** The missing directory, re-checked to decide when the condition has cleared. */
    readonly cwd: string,
  ) {
    super(message);
  }
}

/**
 * Paths whose last open failed permanently, so repeat connects fail fast instead of re-running
 * the SDK open. Keyed by session path; dropped as soon as the cwd exists again, so recreating the
 * directory recovers without restarting the server.
 */
const configFailures = new Map<string, ConfigError>();

/** The first line of a refusal for a stored folder that is gone (src/lib/open-failure.ts parses it). */
const GONE_PREFIX = "Stored session working directory does not exist: ";
const goneError = (path: string, cwd: string) => new ConfigError(`${GONE_PREFIX}${cwd}\nSession file: ${path}`, cwd);

/** Where an open happens, and whether that is the home folder standing in for a stored folder that is gone. */
export interface OpenCwd {
  cwd: string;
  fallback: CwdFallback | null;
}

/**
 * Where an open must happen (§app.shell/missing-folder-home): the stored cwd when it is there. A
 * local stored cwd that is genuinely missing opens in the home folder of THIS host (the one the
 * chat runs on: `home` defaults to its os.homedir(), read at the call). Refused with a ConfigError,
 * naming the stored cwd: a folder Sova chose for the chat (`overridden`: a baton's or a project
 * overseer's), a remote session's placeholder (the home folder here is not the target's), a home
 * folder that is itself gone, and a stored cwd that exists but can't be reached (permission).
 */
export function resolveOpenCwd(path: string, sessionCwd: string, opts: { overridden?: boolean; home?: string } = {}): OpenCwd {
  const probe = probeFolder(sessionCwd);
  if (probe.state === "present") {
    // What a retirement's stopped delete left: no chat runs among those files. With nowhere else to go it opens where it was.
    const home = opts.home ?? homedir();
    if (!opts.overridden && !targetOfCwd(sessionCwd) && home && home !== sessionCwd && probeFolder(home).state === "present" && inHeldPartialFolder(sessionCwd)) return { cwd: home, fallback: { original: sessionCwd, cwd: home, held: true } };
    return { cwd: sessionCwd, fallback: null };
  }
  if (probe.state === "unreachable")
    throw new ConfigError(`Stored session working directory can't be reached (${probe.code}): ${sessionCwd}\nSession file: ${path}`, sessionCwd);
  if (opts.overridden || targetOfCwd(sessionCwd)) throw goneError(path, sessionCwd);
  const home = opts.home ?? homedir();
  if (!home || home === sessionCwd || probeFolder(home).state !== "present") throw goneError(path, sessionCwd);
  // A folder that retired says so (reading only: viewing never brings it back, §chat.worktrees/retirement).
  const retired = retiredFallbackFacts(sessionCwd);
  return { cwd: home, fallback: { original: sessionCwd, cwd: home, ...(retired ? { retired } : {}) } };
}

/** The cached permanent failure for `path`, if it still applies. Exported because it is the whole
 * retry policy for permanent errors: acquireChat answers from it, and it is how a caller (or a
 * test) asks whether the condition has cleared.
 */
export function activeConfigFailure(path: string): ConfigError | undefined {
  const failure = configFailures.get(path);
  if (!failure) return undefined;
  // The directory came back, or what is wrong with it changed (an unreachable folder that is now
  // gone opens in the home folder): let the next open try for real.
  const now = probeFolder(failure.cwd).state;
  if (now === "present" || (now === "missing" && !failure.message.startsWith(GONE_PREFIX))) {
    configFailures.delete(path);
    return undefined;
  }
  return failure;
}

/**
 * Throw the open's permanent config failure, if the chat has one, and remember it: the cheap check
 * before any expensive open, in this process or a chat process of its own (chat-host.ts).
 */
export function assertOpenConfig(path: string): void {
  // Permanent and already known: answer from the memo. Retrying would repeat the same SDK open and
  // hand the client another copy of an error it cannot act on. `force` does not apply — no flag
  // makes a deleted directory exist.
  const known = activeConfigFailure(path);
  if (known) throw known;
  // Detect it cheaply on the first connect too: the header's cwd is all it takes, and the open
  // would otherwise build a model runtime before the SDK reached the same conclusion.
  const override = cwdOverride(path);
  const cwd = override ?? storedCwd(path);
  if (!cwd) return;
  try {
    resolveOpenCwd(path, cwd, { overridden: override !== undefined });
  } catch (err) {
    if (err instanceof ConfigError) configFailures.set(path, err);
    throw err;
  }
}

/** Remember a permanent failure an open found elsewhere (a chat process's refusal). */
export function recordConfigFailure(path: string, err: ConfigError): void {
  configFailures.set(path, err);
}

/**
 * The session's stored cwd, read straight from the JSONL header, so a missing directory can be
 * detected before doing any of the expensive open work (model runtime, extensions, SDK session).
 * Unreadable or headerless files return null and are left to the normal open path to report.
 */
function storedCwd(path: string): string | null {
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    const buf = Buffer.alloc(8192);
    const read = readSync(fd, buf, 0, buf.length, 0);
    const firstLine = buf.subarray(0, read).toString("utf8").split("\n", 1)[0] ?? "";
    const cwd = lineHeader(firstLine)?.cwd;
    return typeof cwd === "string" && cwd ? cwd : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) try { closeSync(fd); } catch {}
  }
}

/** The SDK throws MissingSessionCwdError; match by name so we don't depend on its class identity. */
const isMissingCwdError = (err: unknown) => err instanceof Error && err.name === "MissingSessionCwdError";
function asConfigError(err: unknown, cwd: string): ConfigError | null {
  if (err instanceof ConfigError) return err;
  if (isMissingCwdError(err)) return new ConfigError((err as Error).message, cwd);
  return null;
}

/** Minimal client interface so ws.ts owns the socket details. */
export interface ChatClient {
  send(msg: ChatServerMessage | V2EventFrame): void;
  /** The same message already serialized (server/ws.ts): a hello or history made once for every
      client that gets it. Without it, `send`. */
  sendRaw?(json: string): void;
  /** A script's, a chat's or an extension's socket (server/page-only.ts): what it sends runs, but is never the user's,
      so no turn it opens is attended (§app.access/your-click). A page, here or through a peer, has none. */
  notUser?: true;
  /** A socket no person is behind that still counts as the user's (a direct call from another computer, not its page
      relayed): its first send into a chat that asks first is never held (§chat.context-approval/held-send). */
  unwatched?: true;
  /** Asked for wire 2 (`/ws/chat?wire=2`, shared/protocol.ts WireVersion): its events and rows are
      mapped (server/wire-rows.ts). Absent: wire 1, every message as it always was. */
  wire?: 2;
  /** Asked for newest rows first (`/ws/chat?tail=1`): its hellos are cut (server/tail-hello.ts). */
  tail?: boolean;
  /** …and fetches the older rows itself (`?tail=rest`, server/transcript-rows.ts): no history is
      pushed, and its hellos carry `olderSummary` (and `prefetch`, for a browser on this machine). */
  pull?: { prefetch: boolean };
  /** Called after each hello this client is sent at its attach (greet), for what the host says to a
      pane after its hello (its chat process's code state): the hello may wait (attach). */
  greeted?(): void;
  /** …and already holds the rows up to this one (`?have=`, §chat.transcript/instant-open): its
      first hello carries only the rows after it, when it can (server/tail-hello.ts `afterHave`). */
  have?: string;
  /** End this browser's socket (server/ws.ts): a chat whose process died tells it so, then closes
      it so it reconnects (§app.chat-processes/crash). */
  close?(code: number, reason: string): void;
}

const wireOfClient = (client: ChatClient) => client.wire ?? 1;

/** A message on each wire (its rows mapped for wire 2, server/wire-rows.ts), each made and serialized at
    most once however many clients get it. */
type PerWire = (wire: 1 | 2) => { msg: ChatServerMessage; json?: string };
function perWire(msg: ChatServerMessage, replies?: ReplyLookup): PerWire {
  const made: { 1?: { msg: ChatServerMessage; json?: string }; 2?: { msg: ChatServerMessage; json?: string } } = {};
  return (wire) => (made[wire] ??= { msg: withRows(msg, wire, replies) });
}

/** The message to one client, on its wire, serialized once for every client that takes JSON. */
function deliver(client: ChatClient, msg: PerWire): void {
  const on = msg(wireOfClient(client));
  if (client.sendRaw) client.sendRaw((on.json ??= JSON.stringify(on.msg)));
  else client.send(on.msg);
}

/** A hello cut for tail clients: the hello they get, and the history that follows it. Cut on wire-1
    rows (their JSON sizes), so both wires cut at the same rows. */
export interface CutHello {
  hello: Extract<ChatServerMessage, { type: "hello" }>;
  history: HistoryPart[];
  /** The history on wire 2, made for the first wire-2 client that gets it. */
  history2?: HistoryPart[];
  /** The whole branch's rows, for a `?tail=rest` client's summary of the ones it wasn't sent. */
  all: TranscriptItem[];
}

/** `history`: false when only `?tail=rest` clients get it, who are never pushed any. */
export function cutHello(hello: Extract<ChatServerMessage, { type: "hello" }>, history = true): CutHello {
  // A chat's hello rows come with their wire-1 JSON (rowsOfBranch): the cut reuses it instead of encoding
  // every row again.
  const enc = encodedRows(hello.items);
  const cut = cutTail(hello.items, { history, v1: (it) => rowFor(it, 1), ...(enc ? { json: enc.json, sizes: enc.sizes } : {}) });
  return { hello: cut.older > 0 ? { ...hello, items: cut.items, older: cut.older } : hello, history: cut.history, all: hello.items };
}

/** The cut hello as `client` gets it, on its wire: a `?tail=rest` client's also sums up the rows before it. */
function helloFor(cut: CutHello, client: ChatClient, replies?: ReplyLookup): ChatServerMessage {
  const older = cut.hello.older ?? 0;
  const hello = client.pull && older > 0 ? { ...cut.hello, ...pullFields(cut.all, older, client.pull.prefetch) } : cut.hello;
  return withRows(hello, wireOfClient(client), replies);
}

/** A pane's first hello: when it holds the rows up to `have` (it painted them from the file,
    §chat.transcript/instant-open), only the rows after that one, with `after` naming it and the
    summary counting every row up to it; else the usual cut hello (tail-hello.ts `afterHave`). */
export function firstHelloFor(cut: CutHello, client: ChatClient, replies?: ReplyLookup): ChatServerMessage {
  const after = client.pull && client.have ? helloAfterHave(cut.hello, cut.all, cut.hello.older ?? 0, client.have, client.pull.prefetch) : null;
  return after ? withRows(after, wireOfClient(client), replies) : helloFor(cut, client, replies);
}

/** A cut hello's history to the tail clients that got that hello and are still here. */
function sendHistory(cut: CutHello | null, clients: readonly ChatClient[], still: (c: ChatClient) => boolean, replies?: ReplyLookup): void {
  if (!cut) return;
  for (const c of clients) {
    if (!still(c)) continue;
    const parts = c.wire === 2 ? (cut.history2 ??= cut.history.map((p) => historyOnWire2(p, replies))) : cut.history;
    for (const part of parts) {
      if (c.sendRaw) c.sendRaw(part.raw);
      else c.send(c.wire === 2 ? part.msg : withRows(part.msg, 1));
    }
  }
}

const historyOnWire2 = (part: HistoryPart, replies?: ReplyLookup): HistoryPart => {
  const msg = withRows(part.msg, 2, replies);
  return { msg, raw: JSON.stringify(msg) };
};

/** The one pi model runtime this process shares (server/harness/pi/open.ts). */
export { getModelRuntime };

/** Throws BusyError if another process (TUI/CLI) currently owns the session file. */
export function assertNotLive(path: string): void {
  const rec = readLive().get(path);
  if (rec) {
    throw new BusyError(
      `Session is open in another pi process (pid ${rec.pid}, ${rec.mode ?? "tui"}); it is read-only here. Use watch instead.`,
    );
  }
}

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MIME_RE = /^image\/[\w.+-]+$/;
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Validate client OutboundImage[] and convert to pi's ImageContent {type:"image", data, mimeType}
 * (the stored/SDK shape in 0.86.0, pi-ai types.d.ts:256; docs' `source:{type:"base64"}` wrapper is
 * not what the types take).
 */
function parseImages(raw: unknown): ImageInput[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) throw new Error("images must be an array of {data, mimeType}");
  let total = 0;
  const out: ImageInput[] = [];
  raw.forEach((img, i) => {
    const data = img?.data;
    const mimeType = img?.mimeType;
    if (typeof data !== "string" || !data || typeof mimeType !== "string" || !MIME_RE.test(mimeType)) {
      throw new Error(`images[${i}] must be {data: base64 string, mimeType: "image/…"}`);
    }
    if (data.length % 4 !== 0 || !BASE64_RE.test(data)) {
      throw new Error(`images[${i}].data is not valid base64 (send it without the data: prefix)`);
    }
    total += (data.length / 4) * 3 - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
    if (total > MAX_IMAGE_BYTES) throw new Error("images exceed the 20MB total limit");
    out.push({ type: "image", data, mimeType });
  });
  return out.length ? out : undefined;
}

/**
 * Stop: drain the queued steers/follow-ups, then abort — the TUI's Esc order
 * (restoreQueuedMessagesToEditor). abort() leaves the queue intact, so the next prompt would
 * send itself first and the stale steer right behind it. Nothing is written to the session file.
 * The special kinds that stop a chat themselves call it too.
 */
export async function drainQueueThenAbort(
  session: Pick<HarnessSession, "queue" | "abort">,
  broadcast: (msg: ChatServerMessage) => void,
  /** Sova's own queue, when the chat has one: it drains BOTH its held items and the SDK's (it
      clears the session's queue itself), so Stop keeps meaning "nothing queued survives this".
      Absent leaves the original SDK-only behaviour, which is what a bare session still gets. */
  queue?: { drain(): Promise<{ steering: string[]; followUp: string[] }> },
): Promise<void> {
  // Awaited: the queue's own drain waits out a hand-off parked in an extension `input` handler,
  // so Stop cannot clear "nothing", hand back no text, and then let that message be delivered
  // after the user pressed Stop.
  const { steering, followUp } = queue ? await queue.drain() : session.queue.clear();
  if (steering.length || followUp.length) broadcast({ type: "queue_cleared", steering, followUp });
  return session.abort();
}

/**
 * customType of the invisible entry a rewind appends. navigateTree({summarize:false}) only moves
 * the SessionManager's in-memory leaf, and on reopen the SDK takes the file's LAST entry as the
 * leaf, so without a write a reload or server restart would silently put the abandoned turns back.
 * A `custom` entry parented on the new leaf pins it: it is extension state, never LLM context
 * (buildSessionContext skips `custom`), our transcript renders nothing for it (normalizeEntry's
 * default for custom types), and it carries no usage, so neither totals nor context fill move.
 */
export const REWIND_ENTRY = "sova-rewind";

/**
 * customType of the invisible entry an older build wrote into every member of a group it created
 * in one gesture (§workspace.groups/legacy-groups). Nothing writes it now; it is READ so those
 * sessions keep opening WITHOUT `topic-outline-headless`, as they always did — the marker travels
 * with the file, so the exception holds across restarts. Same shape as REWIND_ENTRY: never LLM
 * context, no usage, rendered nowhere (normalizeEntry's default for custom types).
 */
export const FANOUT_MEMBER_ENTRY = "sova-fanout-member";

/** What a session file is recognised by when it opens: its id and its state over the whole file (a
 *  session being opened, server/harness/pi/open.ts OpenRead, or a held chat's driving session). */
export interface SessionMarks {
  readonly id: string;
  readonly state: { file(): StateView };
}

/** Whether a session file carries that marker. The predicate openSession keys the outline
 *  exception on. */
export function isFanoutMember(s: Pick<SessionMarks, "state">): boolean {
  return s.state.file().has(FANOUT_MEMBER);
}

/** Whether a session file is a link member session: its create wrote the marker (§mesh.links/tools). */
export function isLinkMember(s: Pick<SessionMarks, "state">): boolean {
  return s.state.file().first(LINK_MEMBER) !== null;
}

/** Whether a session file is an Overseer file: it carries the marker its creation wrote
 *  (server/overseer.ts) AND overseer-state.json knows it (the current conversation or one in its
 *  history). A fork of an Overseer file inherits the marker but is known to neither, so it opens
 *  as an ordinary session, as SessionSummary.overseer lists it. */
export function isOverseerFile(s: SessionMarks): boolean {
  return isOverseerId(s.id) && s.state.file().has(OVERSEER);
}

/** The special kinds (§app.harness/session-special): the Overseer, a project overseer, a baton session. */
export type SpecialKind = ChatSpecialKind;

/**
 * What a special chat asks of its kind, which lives in the server (§app.chat-processes/special-kinds):
 * in the server's process a loopback to the kind's SpecialHost (server/chat-handle.ts), in a chat
 * process of its own the chat's socket (server/chat-runtime/host.ts). `local`: what only the loopback
 * reads (the run's live context).
 */
export interface SpecialPort {
  runStart(a: { leafId: string | null; images: boolean }, local?: { ctx: HookCtx }): Promise<RunStartAnswer>;
  compact(a: { leafId: string | null }, local?: { ctx: HookCtx }): Promise<RunStartAnswer["message"] | null>;
  agentEnd(a: { text: string }): Promise<RunStartAnswer["message"] | null>;
  /** Each run event, in the chat's own event; never awaited. */
  runEvent(e: ChatRunEvent): void;
  /** A server action under an effect id of its own (a composer's message, a model choice saved). */
  action(name: "@clientSend" | "@clientSendRefused" | "@saveChoice", args: unknown): Promise<ServerToolOutcome<unknown>>;
  /** Why the composer is closed now, read live (the loopback); absent: the spec's, as last pushed. */
  composerClosed?(): string | null;
}

/**
 * The server's kinds as a chat in its own process reaches them (server/chat-handle.ts installs this,
 * so this module never imports a kind and the dependency points one way). Never consulted for a
 * chat whose spec was set (setSpecialSpec): a chat process takes its kind and loadout from its open.
 */
export interface LocalSpecials {
  /** The kind a session file opens as (the Overseer's first), or null. */
  kindOf(marks: SessionMarks, path: string): SpecialKind | null;
  /** The directory a kind's chat opens in on this host, or undefined: the header's. */
  cwd(path: string): string | undefined;
  /** The loadout of one build, the kind's tools served for this chat; throws the kind's refusal. */
  spec(kind: SpecialKind, path: string): Promise<SpecialSpec>;
  /** The loopback to the kind, for a chat in the caller's process (tests only: the server opens none). */
  port?(kind: SpecialKind, path: string): SpecialPort;
  /** Every open of such a chat, once bound (the kind's `opened`, with the chat's handle). */
  opened?(kind: SpecialKind, chat: ChatSession): Promise<void>;
}
let localSpecials: LocalSpecials | null = null;
export function setLocalSpecials(s: LocalSpecials): void {
  localSpecials = s;
}

/** Specs and ports given before an open (a chat process: from the server's `open`), by path. */
const presetSpecs = new Map<string, SpecialSpec>();
const presetPorts = new Map<string, SpecialPort>();
export function setSpecialSpec(path: string, spec: SpecialSpec | null): void {
  if (spec) presetSpecs.set(path, spec);
  else presetSpecs.delete(path);
}
export function setSpecialPort(path: string, port: SpecialPort | null): void {
  if (port) presetPorts.set(path, port);
  else presetPorts.delete(path);
}
/** The spec a chat process was given for this path, if any. */
export const specialSpecOf = (path: string): SpecialSpec | undefined => presetSpecs.get(path);

/** Worker loadouts given before an open (a worker chat's process: from the server's `open`), by path. */
const presetWorkers = new Map<string, WorkerSpec>();
export function setWorkerSpec(path: string, spec: WorkerSpec | null): void {
  if (spec) presetWorkers.set(path, spec);
  else presetWorkers.delete(path);
}
/** The worker loadout a chat process was given for this path, if any. */
export const workerSpecOf = (path: string): WorkerSpec | undefined => presetWorkers.get(path);

/**
 * Where a parent chat's workers are started (§app.chat-processes/workers): the server's worker
 * registry for a chat in its process, the chat process's link to its server for one in a process of
 * its own. Bound per session; null where neither is installed (no worker host is announced).
 */
let workerHostSource: ((parent: { sessionId: string; path: string }) => WorkerHost) | null = null;
export function setWorkerHostSource(source: ((parent: { sessionId: string; path: string }) => WorkerHost) | null): void {
  workerHostSource = source;
}

/**
 * The inline extension that announces the session's worker host on its bus (WORKER_HOST_EVENT, again
 * on each discover), bound to the session it runs: the subagents extension and the hidden chats start
 * every worker through it.
 */
function workerHostExtension(check: readonly Removable[] | null = null) {
  return (pi: PiExtensionAPI): void => {
    let announcement: WorkerHostAnnouncement | null = null;
    const announce = () => {
      if (announcement) pi.events?.emit(WORKER_HOST_EVENT, announcement);
    };
    pi.events?.on(WORKER_HOST_DISCOVER_EVENT, announce);
    pi.on("session_start", (_event, ctx) => {
      const c = toolCtx(ctx);
      const host = c.key && workerHostSource ? workerHostSource({ sessionId: c.sessionId, path: c.key }) : null;
      // Its workers take this chat's skills as fixed at its first message, read at each start.
      // `modes: "sova"` always: Sova runs every chat's modes (a subagents extension on older code keys on it).
      const stamped = host ? skillsStamped(modesStamped(host), () => loadoutOnBranch(c.branch())) : null;
      // A check chat follows its extension's words alone, and so do its helpers: none of the user's texts.
      announcement = stamped ? { version: 1, host: check ? checkStamped(stamped, check) : modelInstructionsStamped(checkStamped(stamped, null)), modes: "sova" as const } : null;
      announce();
    });
  };
}

/**
 * A parent's worker host with `modes: "sova"` on every start (spawn or resume): Sova runs every worker's modes,
 * and a worker process on older code still reads it to put Sova's engine in its mode slot. Sova's word, never
 * the request's: a `modes` a caller put on the spec is replaced.
 */
export function modesStamped(host: WorkerHost): WorkerHost {
  return {
    ...host,
    start: (req) => {
      const { modes: _given, ...spec } = req.spec;
      return host.start({ ...req, spec: { ...spec, modes: "sova" } });
    },
  };
}

/**
 * A parent's worker host with its context files and skills on every start: a worker gets exactly the
 * parent chat's fixed list and mode (its entry as fixed at its first message), never its folder's
 * decisions directly. Sova's word, never the request's: an `offSkills` or `loadout` a caller put on the
 * spec is replaced. `offSkills` still goes beside it, by name, for a worker on older code.
 */
export function skillsStamped(host: WorkerHost, entry: () => LoadoutEntryData | null): WorkerHost {
  return {
    ...host,
    start: (req) => {
      const { offSkills: _given, loadout: _l, ...spec } = req.spec;
      const d = entry();
      const off = [...new Set((d?.offSkills ?? []).filter((n) => !n.startsWith("/")))];
      return host.start({ ...req, spec: { ...spec, ...(off.length ? { offSkills: off } : {}), ...(leavesOut(d) ? { loadout: d } : {}) } });
    },
  };
}

/**
 * A parent's worker host with the user's Workers text for the worker's model on every start, a resume's too:
 * what is saved then, kept in the worker's recorded loadout, so a process
 * started again from it says the same. Sova's word, never the request's. Workers and team members alone, never a
 * hidden chat (Explain, a compact hand-off, /btw).
 */
export function modelInstructionsStamped(host: WorkerHost): WorkerHost {
  return {
    ...host,
    start: (req) => {
      const { modelInstructions: _given, ...spec } = req.spec;
      const text = spec.kind === "worker" && spec.model ? subagentTextFor(catalogRef(spec.model)) : "";
      return host.start({ ...req, spec: { ...spec, ...(text ? { modelInstructions: text } : {}) } });
    },
  };
}

/** The model a ref runs as: an old Claude id is its catalog model. */
function catalogRef(ref: string): string {
  const [provider, id] = [ref.slice(0, ref.indexOf("/")), ref.slice(ref.indexOf("/") + 1)];
  const now = provider === "claude-code-cli" && isLegacyClaudeId(id) ? resolveLegacyClaude(id) : undefined;
  return now ? `${provider}/${now.id}` : ref;
}

/**
 * A check chat's worker host (§app.extensions/check-chats): what the chat does without rides each start, and what would
 * bring the folder's code or words in, or start a helper outside the chat's limits, is refused (check-chat-loadout.ts).
 * Sova's word, never the request's: a `check` a caller put on the spec is replaced, or dropped for any other chat.
 */
export function checkStamped(host: WorkerHost, check: readonly Removable[] | null): WorkerHost {
  if (!check)
    return {
      ...host,
      start: (req) => {
        const { check: _given, ...spec } = req.spec;
        return host.start({ ...req, spec });
      },
    };
  return {
    ...host,
    refuses: checkSpawnRefusal,
    start: async (req) => {
      checkHelperExtensions(req.spec.extensions, ownExtension);
      return host.start({ ...req, spec: checkHelperSpec(req.spec, check) });
    },
  };
}

/** A worker's own fixed list: its parent's entry (WorkerSpec.loadout), else its older off list by name. */
export function workerLoadout(w: Pick<WorkerSpec, "offSkills" | "loadout">): LoadoutEntryData | null {
  const d = w.loadout === undefined ? null : normalizeLoadout(w.loadout);
  if (d) return d;
  return w.offSkills?.length ? { v: 1, offContext: [], offSkills: [...new Set(w.offSkills)] } : null;
}

/** project_verbs and its instance note, in a chat that is offered it (§app.project-services/tool-offered): served when the server declared it, else in this process.
    Beside them, in every chat and worker, the sandbox note a confined agent gets (server/sandbox-note.ts), from a worker's own launch flags,
    and extension_dev in one that works on an extension in Development mode (server/extension-dev-tool.ts): its words are this process's own,
    never in the server's declarations, so a chat it doesn't apply to opens exactly as without it. */
/* `slim`: an ordinary main chat's form, which lists only the verbs it may call (slimSessionVerbs); the server's
   declaration stays the whole tool, narrowed here where the chat's profile is known. A worker keeps the whole tool. */
const projectVerbsLoad = (path: string, workerFlags?: Record<string, string | true> | null, workerEnv?: Record<string, string> | null, slim = false) =>
  withSandboxNote(
    withExtensionDev(
      offeredToolExtension(
        servedDecls
          ? servedToolsExtension("sova-project-verbs", servedSpecs(path, (n) => n === "project_verbs").map((spec) => slimSessionVerbs(spec, slim)), chatHosts.instanceNote ?? ((ctx) => sessionInstanceNote(projectEngine, ctx, workerFlags)))
          : projectVerbsExtension(projectEngine, workerFlags, slim),
        "project_verbs",
        projectVerbsOffered,
      ),
      () => (servedDecls ? serverToolSpec(path, EXTENSION_DEV_DECL) : extensionDevTool()),
    ),
    { workerFlags: workerFlags ?? null, env: workerEnv ?? null },
    { verbsOffered: (ctx) => projectVerbsOffered(ctx) },
  );

/** A build's removals with the look-alike web tools added (server/web/offered.ts LOOKALIKE_WEB_TOOLS), each once. */
const withLookalikes = (removed: readonly string[], lookalikes: readonly string[]): string[] => (lookalikes.length ? [...new Set([...removed, ...lookalikes])] : [...removed]);

/** Search and Read by name (server/web/tools.ts). */
const isWebTool = (name: string): boolean => (WEB_TOOL_NAMES as readonly string[]).includes(name);
/** A worker chat's Search and Read, when the server served them: one extension, else nothing. */
const servedWebLoad = (path: string) => (servedDecls?.some((d) => isWebTool(d.name)) ? [servedToolsExtension("sova-web", servedSpecs(path, isWebTool))] : []);

/** A Lookbook's hidden sessions: the Creative Director, the designers and the describing helpers. */
const isLookbookKind = (kind: WorkerSpec["kind"]): boolean => kind === "design" || kind === "design-coordinator" || kind === "design-describer";

/**
 * A worker chat's own inline extensions: every one, hidden chats included, gets the macOS kill guard
 * (server/shell-guard.ts); a worker or team member (never a hidden chat) also gets project_verbs and its
 * instance note, as an ordinary chat does (§app.project-services/callers), served when the server declared it, else
 * in this process; and the spec look-up, a team's monitor excepted (§app.spec-lookup/spec-tool): it does no project work.
 */
export function workerExtensionFactories(w: Pick<WorkerSpec, "kind"> & { builtins?: string[] | null } & Partial<Pick<WorkerSpec, "mcp" | "parent" | "env" | "flags" | "extensions" | "check">>, path: string, inProject = false) {
  // Subfolder instruction files load for every kind whose loadout has a file tool (server/deeper-context.ts).
  // A subfolder's skills too, for one that can also read a skill's file (§chat.subfolder-skills/offering).
  const files = !w.check && (!w.builtins || w.builtins.some((t) => LOADING_TOOLS.has(t))) ? [deeperContextExtension({ skills: !w.builtins || w.builtins.includes("read") || w.builtins.includes("bash"), inProject })] : [];
  // A design session or coordinator has only the tools the server serves it: every one it was declared.
  if (isLookbookKind(w.kind) && servedDecls) return [SHELL_GUARD_FACTORY, servedToolsExtension(`sova-${w.kind}`, servedSpecs(path, () => true))];
  // A hidden chat keeps no job: nothing would deliver its card or stop it. A fork whose policy allows the web
  // (an /explain worker) has Search and Read when the server served them.
  if (w.kind !== "worker") return [SHELL_GUARD_FACTORY, ...files, ...servedWebLoad(path)];
  // Only what the chat named: a worker's list is fixed at its start and kept when it resumes (§app.mcp/who-gets).
  const mcp = w.mcp ? normalizeChatList(w.mcp) : null;
  const standing = memberStanding(w.env?.[MEMBER_ENV]);
  return [
    SHELL_GUARD_FACTORY,
    ...files,
    // Whatever its confinement: the question is asked by the worker's process, never by a confined command.
    editAsk(),
    ...(!w.builtins || w.builtins.includes("bash") ? [backgroundJobsExtension()] : []),
    ...(mcp?.servers.length && !w.check
      ? [mcpExtension({ list: async () => mcp, label: () => w.parent?.workerId ?? "A worker", tellParent: (note) => (chatHosts.mcpTell ?? mcpTellHere)(w.parent?.path ?? "", note) })]
      : []),
    ...(w.check ? [] : [projectVerbsLoad(path, w.flags ?? null, w.env ?? null)]),
    // background_job: a job under the worker's own confinement, run by the server (§app.background-jobs/request).
    ...(servedDecls && (!w.builtins || w.builtins.includes("bash")) ? [servedToolsExtension("sova-background-job", servedSpecs(path, (n) => n === BACKGROUND_JOB_TOOL))] : []),
    // Search and Read, when the server served them (a worker of a chat that has them, server/web/offered.ts).
    ...servedWebLoad(path),
    // Spec lookup, last of all, by its duty, never by its built-ins: any other worker with no file tools keeps it.
    // And the review tool, where the server declared it for this worker (server/review-callers.ts).
    ...(standing === "monitor" || w.check ? [] : [specToolExtension({ worker: true, review: servedSpecs(path, (n) => n === REVIEW_TOOL)[0] })]),
    // Last, so it sees every tool the others put on.
    ...(w.check ? [checkToolGate(removals(w.check.remove))] : []),
  ];
}

/**
 * One build of a worker chat (design §2.3): its own extensions only, in its order, discovery off; its
 * flags; the built-ins outside its list excluded (extension tools never filtered); its appended
 * prompt; its model and thinking as a fresh session takes them. Nothing of an ordinary chat but the kill guard and, for a worker or team member, project_verbs.
 */
export function workerBuild(w: WorkerSpec, path: string, inProject = false): PiBuild {
  // A check chat's helper (checkStamped): nothing of the folder loads, whatever list its parent handed on.
  const check = w.check ? removals(w.check.remove) : null;
  const own = check ? NOTHING_LOADS : workerLoadout(w);
  return {
    ...(check ? { folderUntrusted: true as const } : {}),
    loader: {
      noExtensions: true,
      // A Lookbook's sessions load nothing by themselves: no skills (so no skills section in the prompt) and no context
      // files. The skills a run uses are named, and Sova lists them in its messages.
      ...(isLookbookKind(w.kind) ? { noSkills: true as const, noContextFiles: true as const } : {}),
      // The mode files it lists, whichever tree they lie in, are Sova's, each in its own slot (own-code.ts).
      // A check chat's helper loads Sova's own alone, however its record came to name another: its open fails.
      additionalExtensionPaths: [...(check ? checkHelperExtensions(w.extensions, ownExtension) : workerModePaths(w.extensions)), ...(process.env[JOB_CARDS_ENV] === "only" ? [JOB_CARDS_EXTENSION] : [])],
      extensionFactories: workerExtensionFactories(w, path, inProject),
      ...(w.appendSystemPrompt ? { appendSystemPrompt: [w.appendSystemPrompt] } : {}),
      // Its parent chat's fixed list, context files and skills, stamped at its start (skillsStamped).
      ...(own ? entryOverrides(own) : {}),
      // Its own prompt (its duty, its task's form) stays; the folder's and the user's go.
      ...(check ? { ...nothingLoaded(), ...(w.appendSystemPrompt ? { appendSystemPromptOverride: () => [w.appendSystemPrompt!] } : {}) } : {}),
    },
    flags: () => ({ extra: w.flags }),
    exclude: (present) => [
      ...(w.builtins === null ? [] : WORKER_BUILTIN_TOOLS.filter((t) => !w.builtins!.includes(t))),
      ...(check ? [...excludedTools(check, present), ...present.filter((t) => !checkToolAllowed(t, check))] : []),
    ],
    // Its listed built-ins on: excluding the rest only filters pi's default set (read, bash, edit, write), so a
    // listed grep, find or ls would otherwise never be active.
    built: (session) => {
      // Its parent's list as its own entry too, so each later reading of it (a subfolder's files and skills,
      // a typed /skill:name, the slash list) sees the same list; written once (a fork already has it).
      if (own) {
        const had = session.state.branch().latest(LOADOUT)?.data;
        if (!had || !sameLoadout(had, own)) session.state.append(LOADOUT, own);
      }
      if (w.builtins === null) return;
      const active = session.activeTools();
      const missing = w.builtins.filter((t) => WORKER_BUILTIN_TOOLS.includes(t) && !active.includes(t));
      if (missing.length) session.setActiveTools([...active, ...missing]);
    },
    // A worker trusts its project's local files as every Sova chat does.
    opening: () => ({
      ...(w.model ? { model: w.model } : {}),
      ...(w.thinking ? { thinking: w.thinking } : {}),
      fresh: { model: !!w.model, thinking: !!w.thinking },
    }),
    forkCacheRouting: false,
  };
}
/** The server's word on the composer of a special chat in this process (`push special`). */
export function setSpecialComposerClosed(path: string, text: string | null): void {
  const spec = presetSpecs.get(path);
  if (spec) spec.composerClosed = text;
  const chat = held.get(path);
  if (chat?.specialSpec) chat.specialSpec.composerClosed = text;
}

/** A special kind's working directory for this file on this host, or undefined: the header's. */
export function cwdOverride(path: string): string | undefined {
  const preset = presetSpecs.get(path);
  if (preset) return preset.cwd ?? undefined;
  return localSpecials?.cwd(path);
}

/** The special kind a session file opens as: the one its open was given, else the server's kinds
    (the Overseer's first). With no kinds here, an Overseer file is still the Overseer's. */
function specialFor(marks: SessionMarks, path: string): SpecialKind | null {
  const preset = presetSpecs.get(path);
  if (preset) return preset.kind;
  if (localSpecials) return localSpecials.kindOf(marks, path);
  return isOverseerFile(marks) ? "overseer" : null;
}

/** One build's special loadout: its spec and the port to its kind. */
async function specialOf(kind: SpecialKind, path: string): Promise<{ spec: SpecialSpec; port: SpecialPort }> {
  const spec = presetSpecs.get(path);
  const port = presetPorts.get(path);
  if (spec && port) return { spec, port };
  if (!localSpecials?.port) throw new Error(kind === "overseer" ? "The Overseer is not available on this server." : "This chat's kind is not available here.");
  return { spec: await localSpecials.spec(kind, path), port: localSpecials.port(kind, path) };
}

/**
 * What a session file opens as, read from the file without building anything: a special kind, a
 * profile that grants powers (`powers`), else null (an ordinary chat). The rule openSession applies,
 * for a host deciding where a chat runs before it opens (§app/chat-processes).
 */
export async function openKindOf(path: string): Promise<SpecialKind | "powers" | null> {
  const file = await readPi(path);
  const all = stateView(file.entries);
  const kind = specialFor({ id: file.header?.id ?? "", state: { file: () => all } }, path);
  if (kind) return kind;
  return stateView(branchOf(file.entries)).latest(PROFILE)?.data?.profile?.grant.length ? "powers" : null;
}

/** The job Sova runs the chat of a session file for, as its open would take it (sovasOwnJob), read from the file and this
    server's records without building anything; null for an ordinary chat. */
export async function sovasOwnJobOfFile(path: string): Promise<ChatJob | null> {
  const file = await readPi(path);
  const id = file.header?.id ?? "";
  const all = stateView(file.entries);
  const state = { file: () => all, branch: () => stateView(branchOf(file.entries)) };
  return sovasOwnJob({ id, path, state, special: specialFor({ id, state }, path) !== null, older: await olderChatJobOfFile(path, id) });
}

/** What a write guard's throw means to a rewind or a compaction: a BusyError is a refusal ("busy" when
    the TUI owns the file, else "recent"); anything else is a failure. */
export function busyRefusal(err: unknown): { reason: "busy" | "recent"; message: string } | null {
  return err instanceof BusyError ? { reason: err.code === "busy" ? "busy" : "recent", message: err.message } : null;
}

/** What a regenerate resolved to: the user input to replay, exactly as the file stores it. */
export type RegenerateTarget =
  | { ok: true; userId: string; text: string; images?: QueueImage[] }
  | { ok: false; reason: RegenerateRefusal; message: string };

/**
 * The user message whose turn `entryId` belongs to, on the ACTIVE branch, plus its stored content.
 *
 * Pure, so the whole rule is testable without an SDK. Three things it settles:
 *
 * - Block ids. The transcript emits one row per assistant content block, `<entryId>:<n>` (and
 *   `<entryId>:stop`), so the id a client rendered is usually not an entry id. An id that is not
 *   on the branch is retried once with everything after its first ":" removed. Entry ids are
 *   uuids and carry no colon, so this can only ever rescue a block id.
 * - Direction. It walks BACKWARD to the nearest `role:"user"` message, so regenerating from any
 *   row of a turn — the reply, a tool call, the "Aborted" line — redoes the same turn.
 * - What gets replayed: the entry's OWN stored text and its OWN stored `ImageContent` blocks, not
 *   the display text. `TranscriptItem.text` has pi's clipboard paths stripped for rendering; the
 *   model was given them, so a replay that used the display text would send a different message.
 */
export function resolveRegenerate(branch: readonly HEntry[], entryId: string): RegenerateTarget {
  const notOnBranch = (message: string): RegenerateTarget => ({ ok: false, reason: "not_on_branch", message });
  let index = branch.findIndex((h) => h.id === entryId);
  if (index === -1 && entryId.includes(":")) {
    const stem = entryId.slice(0, entryId.indexOf(":"));
    index = branch.findIndex((h) => h.id === stem);
  }
  if (index === -1) return notOnBranch("That reply is not on this chat's current branch anymore.");
  // Regenerating your own message is Rewind — it hands the text back so you can change it. Saying
  // so here keeps the two gestures from quietly becoming one that resends without asking.
  if (branch[index]!.kind === "user") return notOnBranch("That is your own message; rewind to it to edit and send it again.");
  for (let i = index; i >= 0; i--) {
    const entry = branch[i]!;
    if (entry.kind !== "user") continue;
    // A stored string is one text block, so this is the string itself.
    const text = textBlocks(entry.blocks);
    const images = imageBlocks(entry.blocks);
    if (!text.trim() && !images) return notOnBranch("The message that started that turn has nothing left to send.");
    // A WAKE NUDGE is a role:"user" message Sova's own scheduler wrote, rendered as its own card
    // (kind "wake"). Replaying it would put the "[wake_nudge …] Scheduled wakeup fired (set 4m17s
    // ago)" preamble back on the branch as if the user had typed it, with an elapsed time that is
    // now a lie. Nothing here is the user's message, so there is nothing to send again.
    // A tour's sign-in notice (`[tour_sign_in tN]`, §app.tours/sites) parses as a wake too, under its own name.
    const wake = parseWakeNudge(text);
    if (wake)
      return { ok: false, reason: "wake", message: wake.tour ? "That reply answered a tour's sign-in notice, not a message you sent, so there is nothing to send again." : wake.playbookAlign ? "That reply answered a playbook's request to open its alignment, not a message you sent, so there is nothing to send again." : "That reply answered a scheduled wake-up, not a message you sent, so there is nothing to send again." };
    // A partner's message over a link (kind "link", §mesh.links/transcript) is not the user's
    // either; replaying it would redeliver the partner's words as a fresh message.
    if (isLinkMessage(text))
      return { ok: false, reason: "link", message: "That reply answered a message from a linked session, not one you sent, so there is nothing to send again." };
    // A topic batch (kind "topic", §chat.topics/row) is notes other sessions pushed, not the user's.
    if (isTopicBatch(text))
      return { ok: false, reason: "topic", message: "That reply answered notes other sessions pushed to a topic, not a message you sent, so there is nothing to send again." };
    return { ok: true, userId: String(entry.id), text, ...(images ? { images } : {}) };
  }
  return notOnBranch("Nothing on this branch started that reply, so there is nothing to run again.");
}

/** Text blocks of a stored message, joined as pi stores them. */
function textBlocks(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .filter((b) => b?.type === "text" && typeof b.text === "string")
    .map((b) => b.text as string)
    .join("\n");
}

/** Stored ImageContent blocks, in order, or undefined when there are none. */
function imageBlocks(content: unknown): QueueImage[] | undefined {
  if (!Array.isArray(content)) return undefined;
  const out: QueueImage[] = [];
  for (const b of content) {
    if (b?.type === "image" && typeof b.data === "string" && typeof b.mimeType === "string") {
      out.push({ type: "image", data: b.data, mimeType: b.mimeType });
    }
  }
  return out.length ? out : undefined;
}

/** The runtime's commands as pi's rpc get_commands lists them, per runtime/cwd. */
function listCommands(harness: HarnessSession, subfolderSkills = true, playbooks: readonly SlashCommand[] = []): SlashCommand[] {
  // Sova's own `compact` leads; an extension command of that name could never run from here,
  // because the text is intercepted before pi sees it (ChatSession.handle), so it is not offered.
  // A subfolder's skills only where the chat looks below its folder.
  const own = [COMPACT_COMMAND, ...harness.commands({ subfolderSkills }).filter((c) => !(c.source === "extension" && c.name === COMPACT_COMMAND.name))];
  // A playbook's card row only where no command of the chat's own has its name.
  const taken = new Set(own.map((c) => c.name));
  return [...own, ...playbooks.filter((c) => !taken.has(c.name))];
}

/** A session's title as the list would say it: its name, else its first message, else "Untitled". A first
    message stored as a bare string (legacy files) has never been read for it: "Untitled". */
export function titleOf(branch: readonly HEntry[]): string {
  for (let i = branch.length - 1; i >= 0; i--) {
    const h = branch[i]!;
    if (h.kind === "setting" && h.what === "name" && typeof h.name === "string" && h.name.trim()) return h.name.trim();
  }
  const first = branch.find((h) => h.kind === "user");
  const t = first && first.kind === "user" && !storedAsString(first) ? textBlocks(first.blocks).replace(/\s+/g, " ").trim() : "";
  return t ? t.slice(0, 80) : "Untitled";
}

interface PendingUi {
  resolve: (value: unknown) => void;
  /** The ui_request as broadcast (method, title, options…), for the Overseer's view of it. */
  request: Record<string, unknown>;
  since: number;
  /** When its timeout answers it with the fallback (ms epoch); none without a timeout. */
  deadline?: number;
}

/** One live-pending extension dialog of a hosted chat, as the Overseer sees it. */
export type PendingDialog = ChatDialogInfo;

/** Session events after which Sova's queue re-reads the SDK's own queue lengths. `run.settled` and
    `run.end` are here because a turn that ends with our queue non-empty must start the next one;
    without them the queue would wait for an event that never comes. `compaction.end` likewise
    releases what the queue held while a compaction ran (its `paused`). */
const QUEUE_WAKE_EVENTS = new Set<HarnessEvent["type"]>(["queue", "message.start", "turn.end", "run.settled", "run.end", "compaction.end"]);

/** Who a marked message is from: the Overseer (`sova-overseer-sent`, §app.overseer/sent-marker) or a
    baton session's participant (`sova-baton-sent`, §app.baton/attribution). */
type Sender =
  | { kind: "overseer"; overseerId?: string }
  | { kind: "baton"; by: string }
  | { kind: "session"; sessionId: string; title: string; hop: number }
  /** Who typed it, by caller (`sova-member-sent`, §app.extensions/senders). */
  | { kind: "member"; by: string; label?: string };

/** A message whose user entry still needs its sender marker. `itemId`: it rode in on a queue
    item; `held` while that item has not departed, so the settle sweep leaves the mark alone (its
    message may still be in the SDK's queue). `sender` null: a queue item with no sender, marked only
    to keep its place, so a later item with the same text (several are in pi at once when steers land
    together) never takes this one's message: marks match in hand-off order, first in, first out. */
type SenderMark = {
  text: string;
  sender: Sender | null;
  itemId?: string;
  held?: boolean;
  pressedAt?: number;
  /** No person sent it, whatever its row looks like: Time Spent neither labels nor counts it (§app.message-labels/labelling). */
  program?: boolean;
};

/** `customType` of the invisible marker beside a delivered topic batch (§chat.topics/delivery). */
export const TOPIC_DELIVERED_ENTRY = "sova-topic-delivered";

/** A topic batch handed to the agent whose user entry still needs its marker. `entered` runs once
    that entry exists (the notes are acknowledged then); `gone` when it never will (the turn failed
    first, or the run settled without it). */
export interface TopicBatchMark {
  text: string;
  topic: string;
  batch: string;
  items: { id: string; from: { sessionId: string; title: string }; at: string }[];
  entered(): void;
  gone(): void;
}

/** The sender a queue item carries, if any. */
const senderOfItem = (item: Pick<WebQueueItem, "overseer" | "baton" | "session" | "member">): Sender | null =>
  item.overseer
    ? { kind: "overseer", ...(item.overseer.overseerId ? { overseerId: item.overseer.overseerId } : {}) }
    : item.baton
      ? { kind: "baton", by: item.baton.by }
      : item.session
        ? { kind: "session", ...item.session }
        : item.member
          ? { kind: "member", ...item.member }
          : null;

/** Write a sender's invisible marker for the user entry `targetId`; returns the marker's id. */
function appendSenderMarker(state: SessionStateWriter, targetId: string, sender: Sender): string {
  if (sender.kind === "baton") return state.append(BATON_SENT, { v: 1, targetId, by: sender.by } satisfies BatonSentData);
  // State, never a message: the model never reads who typed it, and no "[From X]" line is added (§app.extensions/senders).
  if (sender.kind === "member") return state.append(MEMBER_SENT, { v: 1, targetId, by: sender.by, ...(sender.label ? { label: sender.label } : {}) } satisfies MemberSentData);
  if (sender.kind === "session")
    return state.append(SESSION_SENT, { v: 1, targetId, from: { sessionId: sender.sessionId, title: sender.title }, hop: sender.hop } satisfies SessionSentData);
  return state.append(OVERSEER_SENT, { v: 1, targetId, ...(sender.overseerId ? { overseerId: sender.overseerId } : {}) } satisfies OverseerSentMarkerData);
}

/** A runtime's profile (§chat.profiles/enforcement): the branch's snapshot when it was built, and,
    when it grants something, the run state and limits its session tools use. */
export interface ProfileState {
  data: ProfileEntryData | null;
  excluded: string[];
  run?: RunState;
  limits?: SessionLimits;
}

/** The One at a time check at the first message (§chat.profiles/singleton), bound by the module
    that can list sessions (server/session-profile-routes.ts). Resolves to the holder, or null. */
let singletonCheck: ((key: string, path: string) => Promise<{ id: string; path: string; title: string } | null>) | null = null;
export function setSingletonCheck(fn: typeof singletonCheck): void {
  singletonCheck = fn;
}

/** How long a wire-2 pane's hello waits for the session's stored reply timings (ChatSession.attach):
    a slow store delays a cold transcript by at most this. */
export const HELLO_WAIT_MS = 1500;

/** One embedded pi runtime for one session file, shared by all connected chat clients. */
class ChatSession {
  readonly clients = new Set<ChatClient>();
  private unsubscribe: (() => void) | null = null;
  /** Its project modes' commands and hooks (§chat.mode-menu/project-mode-commands, …/project-mode-hooks). */
  private modeActionsRef: ModeActions | undefined;
  /** Times each reply as it streams (§app.insights/reply-timing); a new one per bind. */
  private replyTimer = new ReplyTimer();
  /** Times each top-level tool call and writes its record when it ends (server/tool-run-record.ts);
      a stopped turn, a rebind or the chat going away closes the calls still open. */
  private toolRuns = new ToolRunTimer({
    who: () => {
      const sid = this.harness.id;
      const who = resolveUsageAttribution(sid);
      const sk = who.routed && PERF_KINDS_SET.has(who.kind) ? (who.kind as PerfKind) : undefined;
      return { sid, ...(sk ? { sk } : {}), device: readDeviceId(agentRoot()), producer: producerId() };
    },
    write: (record) => void appendToolRunRecord(record, agentRoot()),
  });
  /** This session's measured replies by entry id: one load at bind (the store, through the server)
      plus each reply measured here. A wire-2 row's `reply` fact reads it. */
  private replyTimings = new Map<string, ReplyTiming>();
  private storedTimings: ReplyLookup | null = null;
  /** The stored timings are on their way (loadReplyTimings). */
  private timingsLoading = false;
  /** Wire-2 panes greeted while they were (their hold ran out first). */
  private readonly greetedEarly = new Set<ChatClient>();
  /** Wire-2 panes that attached while they were: greeted once they arrive, or at HELLO_WAIT_MS. Not
      yet in `clients` (nothing is sent to them before their hello), but they count as attached for a
      dialog. */
  private readonly helloHeld = new Map<ChatClient, NodeJS.Timeout>();
  private readonly replyLookup: ReplyLookup = (entryId) => this.replyTimings.get(entryId) ?? this.storedTimings?.(entryId);
  private streamGuardOff: (() => void) | null = null;
  /** This runtime's last stream-guard trip (server/stream-guard.ts); cleared when a run starts. */
  lastStreamTrip: StreamTrip | null = null;
  private pendingUi = new Map<string, PendingUi>();
  private guard: ForeignWriteGuard | null = null;
  private guardTimer: NodeJS.Timeout | null = null;
  private workersTimer: NodeJS.Timeout | null = null;
  /** Wire-serialized last workers broadcast, so polls only send on change. */
  private lastWorkersJson: string | null = null;
  /** Set once another process is seen writing this file; all writes are refused after that. */
  foreignWrite: string | null = null;
  /** Open-time SDK bookkeeping appends, written right before the first prompt/steer/compaction. */
  deferredAppends: Array<() => void> = [];
  /**
   * Set synchronously for the whole of a /compact this chat runs. pi's own `isCompacting` turns
   * true only after compact() has awaited `abort()`, so without this a second /compact, or a
   * prompt, arriving in that gap would pass every check.
   */
  private compactRunning = false;
  /** A compaction that was not our /compact landed while a turn ran; its refresh waits for the
      turn's agent_settled (onCompactionEvent). */
  private refreshAtSettle = false;
  disposed = false;
  /** The special kind this runtime is (set by openSession from the file's marker), else null. */
  special: SpecialKind | null = null;
  /** A special chat's loadout (the last build's) and the port to its kind. */
  specialSpec: SpecialSpec | null = null;
  /** A worker chat's loadout (§app.chat-processes/workers), else null. */
  workerSpec: WorkerSpec | null = null;
  /** Set when this chat runs in the home folder because its stored local folder is gone (§app.shell/missing-folder-home). */
  cwdFallback: CwdFallback | null = null;
  /** Whether modes apply to this chat at all: false for a special loadout that loads no extension (Sova's
      engine is never in it). An ordinary chat, the Overseer and a worker have Sova's engine wherever it loads.
      Set by the open. */
  modesApply = false;
  /** Quiet enough to rebuild: no run, compaction, turn on its way, queued send or open dialog. */
  get quietForReload(): boolean {
    return !this.disposed && !this.harness.isRunning() && !this.isCompacting() && !this.turnStarting && !this.hasPendingSends() && this.pendingDialogs().length === 0;
  }
  /** Sova's mode engine in this chat's current runtime (modesBridgeExtension), once it announced itself;
      null where modes don't apply, a worker whose list has no mode slot, or before its session started. Set by the open. */
  modesSource: () => ModesHandle | null = () => null;
  private get modesHandle(): ModesHandle | null {
    return this.modesApply && !this.disposed ? this.modesSource() : null;
  }
  /** The modes on that aren't Sova's own and apply now: as the engine that builds the prompt and the tools has it. */
  projectModesInForce(): { id: string; ext?: string }[] {
    return this.modesHandle?.engine.projectsInForce() ?? [];
  }
  /** Whether Sova's engine runs this chat's modes. */
  private hasModeOwner(): boolean {
    return this.modesHandle !== null;
  }
  specialPort: SpecialPort | null = null;
  /** Composer messages a kind attributes (`@clientSend`), one at a time, in order. */
  private clientSends: Promise<void> = Promise.resolve();
  /** The client ids of the prompts and steers this chat has taken (§chat.transcript/send-while-starting):
      `true` once acknowledged, `false` while still being taken. One sent again (a view coming back,
      a second tab, a retry) never runs twice. Bounded, oldest out. */
  private readonly takenSends = new Map<string, boolean>();
  /** A send still being taken when its id came again (its pane linked to this chat anew, the first pane's link gone):
      its answer goes to the one that asked last, so a send sent again is never left unanswered
      (§chat.transcript/instant-open). Bounded like takenSends. */
  private readonly sendAskers = new Map<string, ChatClient>();
  /** The browser messages waiting behind a model switch or a rewind still under way, in arrival
      order (§chat.transcript/send-while-starting); null when none is. */
  private behind: Promise<void> | null = null;
  /** The person's turns, where the loadout tells them apart (SpecialLoadoutResult.attribution). */
  userTurns: UserTurns | null = null;
  /** Which keyed send each user message came from (§app.chat-processes/worker-instructions); watched on
      every session the runtime builds. */
  sendKeys = new SendKeys();
  /** The tag the next run's `run.start` names (ChatSendInput.runTag), until a run starts. */
  runTag: { next?: string } = {};
  /** This runtime is the Overseer's. */
  get overseer(): boolean {
    return this.special === "overseer";
  }
  /** A card's click here carries its mark to the turn it opens: the Overseer's and a project overseer's. */
  private get takesClicks(): boolean {
    return this.special === "overseer" || this.special === "project-overseer";
  }
  /** A client gesture this special kind refuses (a message for the client), or null. */
  specialRefuses(gesture: "rewind" | "regenerate" | "mode"): string | null {
    return this.specialSpec?.refuses[gesture] ?? null;
  }
  /** Why this special chat's composer takes nothing right now, or null. */
  private composerClosed(): string | null {
    if (!this.specialSpec) return null;
    return this.specialPort?.composerClosed ? this.specialPort.composerClosed() : this.specialSpec.composerClosed;
  }
  /** The composer changed a special chat's model or thinking (`save: true`): its kind keeps it. */
  private saveSpecialChoice(patch: { model?: string; thinking?: string }): void {
    if (!this.specialSpec?.saveChoice || !this.specialPort) return;
    this.specialPort.action("@saveChoice", patch).then(
      (out) => {
        if (!out.ok) console.warn(`[chat] ${this.special}'s model choice not saved: ${out.error.message}`);
      },
      (err) => console.warn(`[chat] ${this.special}'s model choice not saved: ${err instanceof Error ? err.message : String(err)}`),
    );
  }
  /** Texts sent here whose user entry still needs its sender marker. */
  private senderMarks: SenderMark[] = [];
  /** Topic batches handed to the agent whose user entry still needs its marker (§chat.topics/delivery). */
  private topicMarks: TopicBatchMark[] = [];
  /** Stop pressed: no topic batch starts here until the user's next message (§chat.topics/delivery).
      The pause outlives this runtime: the store keeps it (topic-store.ts paused.json), so a restart
      holds it too. `topicsPaused` is the in-memory view the delivery gate reads; the three writers
      below keep both. */
  topicsPaused = false;
  private setTopicsPaused(v: boolean): void {
    if (this.topicsPaused === v) return;
    this.topicsPaused = v;
    if (v) topicStore().pauseReceiver(this.path);
    else topicStore().resumeReceiver(this.path);
  }
  /** This runtime's profile, set by openSession (null for special kinds). */
  profileState: ProfileState | null = null;
  /** What this chat's align mode started with (review, Visuals), set by openSession; null in a chat built
      without it (tests), which then reads the vis tools from its mode alone and sends no `alignReview`. */
  alignLaunch: AlignLaunch | null = null;
  /** The launch flags its runtime's last build handed pi (read only by the chat's hand-off record): null until one is read. */
  handedFlags: () => OpenFlags | null = () => null;
  /** The `sova-loadout` entry this runtime was built with, and the loader's unfiltered lists
      (§chat.transcript/setup-card-toggles). Null for a special session, which keeps its own loadout. */
  loadoutState: LoadoutState | null = null;
  /** What refreshCommands last told clients; a bind tells them regardless. */
  private lastCommands: string | null = null;
  /** The One at a time check passed for this runtime's first message. */
  private singletonCleared = false;
  /**
   * A prompt() handed to an idle session whose run has not begun: the SDK awaits its input
   * handlers before `isStreaming` turns true, and a second prompt() in that gap is refused
   * ("already processing") after the first was accepted — a message lost after its send was
   * acknowledged. While set, acceptPrompt queues instead and the queue waits (its `paused`).
   * Cleared at the first event of the run, or when that prompt settles without one.
   */
  private starting: Promise<unknown> | null = null;
  private startWaiters: (() => void)[] = [];
  /** The run in progress is past its turn-start hooks, whoever started it: pi counts a run as going while they still
      run, and `starting` covers only the turns this chat handed over itself. */
  private runBegan = false;

  private noteStarting(turn: Promise<unknown>): void {
    this.starting = turn;
    const clear = () => {
      if (this.starting !== turn) return;
      this.startedNow();
      if (!this.disposed) this.queue.onSdkEvent();
    };
    turn.then(clear, clear);
  }
  private startedNow(): void {
    this.starting = null;
    for (const w of this.startWaiters.splice(0)) w();
  }
  /** Client sends that may run an extension command (text starting with "/"), from the send until it
      settles: an idle chat runs a command at once and outside any run (pi awaits its handler), so a
      process closing on purpose lets it finish first (§app.chat-processes/survives-restart, F14). */
  private commandsRunning = 0;
  get commandsInFlight(): number {
    return this.commandsRunning;
  }
  private tracked<T>(text: string, send: () => Promise<T>): Promise<T> {
    if (!text.startsWith("/")) return send();
    this.commandsRunning++;
    const p = send();
    const done = () => void this.commandsRunning--;
    p.then(done, done);
    return p;
  }
  /** A turn was handed to the SDK and its run has not begun (see `starting`): the SDK's abort()
      misses it, so whoever must stop it waits for `whenStarted` first. */
  get turnStarting(): boolean {
    return this.starting !== null;
  }
  /** Resolves once no turn is starting: its run has begun, or its prompt settled without one. */
  whenStarted(): Promise<void> {
    return this.starting ? new Promise((r) => this.startWaiters.push(r)) : Promise.resolve();
  }
  /** How the last switch of THIS chat applies (ModeApplies); set at bind and by applyMode. */
  modeApplies: ModeApplies = "now";
  /**
   * This chat's own mode — never another chat's, and never simply the file. bind() resolves it
   * from this session's branch (resolveChatMode), and applyMode replaces it. The file default
   * here is only a placeholder until bind() runs.
   */
  modeState: ModeState = readMode();
  /** A Claude login picked while a reply ran, applied when it ends (§app.claude-logins/switch-queue);
      also set while an idle pick is landing. Kept in memory only: a server restart drops it. */
  private readonly loginPick = new LoginPick();
  private get loginPending() { return this.loginPick.pending; }

  /** What this chat's last `sandbox` and `claude_login` messages said (undefined: none built yet),
      for SessionSummary.chat (heldChatState): kept as each is built, so the list reads no file. */
  private saidSandbox: SandboxInfo | null | undefined;
  private saidLogin: ChatClaudeLogin | null | undefined;
  /** The one way saidSandbox changes: a new value bumps the list generation, a re-send of the same doesn't. */
  private noteSandbox(sandbox: SandboxInfo | null): void {
    if (this.saidSandbox !== undefined && JSON.stringify(this.saidSandbox) === JSON.stringify(sandbox)) return;
    this.saidSandbox = sandbox;
    sessionsChanged();
  }
  /** The one way saidLogin changes, as noteSandbox. A login only the composer would hide (one login
      on this device) is kept as null, as the message after a hello says it. */
  private noteLogin(login: ChatClaudeLogin | null): void {
    const kept = login?.several ? login : null;
    if (this.saidLogin !== undefined && JSON.stringify(this.saidLogin) === JSON.stringify(kept)) return;
    this.saidLogin = kept;
    sessionsChanged();
  }
  /** HeldChatState's sandbox and login: only those already said. */
  saidState(): Pick<HeldChatState, "sandbox" | "login"> {
    return {
      ...(this.saidSandbox !== undefined ? { sandbox: this.saidSandbox } : {}),
      ...(this.saidLogin !== undefined ? { login: this.saidLogin } : {}),
    };
  }
  /** A pick is landing (a borrow can take up to 30 s): the web queue holds its items meanwhile. */
  private get loginApplying() { return this.loginPick.applying; }

  /** The user's commands from shell mode (server/chat-shell.ts, §chat.shell-mode/running). */
  readonly shell: ChatShell = new ChatShell({
    harness: () => this.harness,
    broadcast: (msg) => this.broadcast(msg),
    refusal: () => this.shellRefusal(),
    beforeWrite: () => this.flushDeferredAppends(),
    rowsOf: (entry, stopped, durationMs) =>
      rowsOfEntry(entry, "?", entry.id ? { ...(stopped ? { stoppedShell: new Map([[entry.id, stopped]]) } : {}), ...(durationMs !== undefined ? { shellDurations: new Map([[entry.id, durationMs]]) } : {}) } : undefined),
    markRun: (entryId, facts) => {
      if (facts.durationMs !== undefined) this.harness.state.append(SHELL_RUN, { targetId: entryId, durationMs: facts.durationMs });
      if (facts.stopped) this.harness.state.append(SHELL_CLOSED, { targetId: entryId, ...(facts.stopped !== "closed" ? { why: facts.stopped } : {}) });
    },
  });

  /** Why this chat runs no command from shell mode now, or null (§chat.shell-mode/box, /who). */
  private shellRefusal(): { reason: ShellRefusal; message: string } | null {
    if (this.disposed) return { reason: "unavailable", message: SHELL_CLOSING_TEXT };
    // The Overseer, project overseers and assistants, gathering sessions: their agents have no shell.
    if (this.special) return { reason: "unavailable", message: "This chat has no shell mode." };
    try {
      assertNotLive(this.path);
      this.assertNoForeignWrites();
    } catch (err) {
      return { reason: err instanceof BusyError && err.code === "recent" ? "recent" : "busy", message: err instanceof Error ? err.message : String(err) };
    }
    return null;
  }

  /**
   * Sova's own outgoing queue (server/queue.ts). Every message that would have gone straight
   * into the SDK's queue goes here first: one follow-up of ours inside the SDK at a time, or every
   * waiting steer at once (they land together, at the agent's next step). What it still holds is
   * removable one by one (the SDK can only clear the lot). A message sent to an IDLE session never
   * enters it: there is nothing to queue behind.
   */
  readonly queue: WebQueue = new WebQueue({
    sdk: {
      // The REAL queue (`hasQueued`, the agent's own) and the mirror, through the driving session
      // (P9 queue-one-bit, server/harness/pi/QUIRKS.md). Delivery is read from the real queue, never
      // the mirror: the mirror is spliced late and by text, so its entries are not the queued
      // messages. The mirror is read ONLY as a change detector against our own earlier reading of
      // it (server/queue.ts sdkHolds); server/queue.ts's header has the full account.
      hasQueued: () => this.harness.queue.hasQueued(),
      mirrorTotal: () => this.harness.queue.mirrorTotal(),
      mirrorFor: (kind) => this.harness.queue.mirrorFor(kind),
      mirrorHas: (kind, text) => this.harness.queue.mirrorHas(kind, text),
      // A handed steer stays removable on its own until the agent takes it (quirk P29 steer-remove).
      steerTicket: () => this.harness.queue.steerTicket?.(),
    },
    streaming: () => this.harness.isRunning(),
    // A Claude login switch landing holds it too, so the next turn starts on the new login.
    paused: () => this.isCompacting() || this.starting !== null || this.loginApplying,
    // A keyed item waits out pi's settle window, so its message is labelled (quirk P5).
    settling: () => this.harness.inSettleWindow(),
    // Every clear of the SDK's queue (Stop, the Overseer's stop, a removal) keeps the link messages
    // in it: they are never the user's to take back (§mesh.links/delivery).
    clearSdkQueue: () => this.clearSdkQueue(),
    guard: () => {
      assertNotLive(this.path);
      this.assertNoForeignWrites();
    },
    wake: () => this.wakeQueuedRun(),
    handOff: (item, streaming) => this.handOffQueued(item, streaming),
    // Broadcast, never addressed: a second tab on this chat has the same pending rows and must
    // learn why one left, including a removal it did not make. The text rides along for every
    // reason but "delivered", so whichever client wants to offer it back to a composer can.
    onGone: (item, reason) => {
      this.settleSenderMark(item.id, reason === "delivered");
      // Gone undelivered: nothing will hand its message over any more (a delivered one: its turn's end, or pi's queue, decides).
      if (reason !== "delivered") this.sendKeys.done(item.key);
      this.broadcast({ type: "queue_item_gone", itemId: item.id, reason, ...(reason === "delivered" ? {} : { text: item.text }) });
    },
    onChange: (items) => this.broadcast({ type: "queue", items }),
    onHandOffError: (item, err) => {
      const code = errorCode(err);
      const message = err instanceof Error ? err.message : String(err);
      // Named to its sender when it had one, so the right composer gets its draft back.
      //
      // NO SYNTHETIC `queue_cleared` HERE. This used to send one "because that is the message the
      // client already restores from", which predates `queue_item_gone` — and with both in flight
      // the client restored the same text TWICE, prepending it into the draft twice with a blank
      // line between. `queue_item_gone{reason:"failed"}` is now the single departure signal, which
      // also makes "failed" and "dropped" symmetric, and leaves `queue_cleared` meaning Stop and
      // nothing else.
      const failed = this.harness.model();
      const provider = failed?.provider;
      this.broadcast({ type: "error", code, message, ...(item.origin === "client" ? { clientId: item.id } : {}), ...(provider ? { provider, model: failed!.ref } : {}) });
    },
  });

  /** The driving session (§app.harness/session): the runtime's current session, looked up at each call. */
  readonly harness: HarnessSession;

  constructor(
    readonly path: string,
    /** The pi runtime behind the driving session, held by the adapter (harness/pi/host.ts). */
    private readonly host: PiChatHost,
    private readonly onDisposed: () => void,
  ) {
    this.harness = host.harness;
  }

  /** This session's state (§app.harness/state), on the runtime's current session each time. */
  get state(): SessionState {
    return this.harness.state;
  }

  /** The branch's state entries as pi wrote them, for the pi-config cores that fold pi's own entry
      shape (the subagent-profile pick, the mode pin). */
  private extensionBranch(): BranchEntries {
    return extensionEntries(this.harness.branch()) as unknown as BranchEntries;
  }

  /** Throws BusyError if a foreign writer was detected (now or earlier). */
  assertNoForeignWrites(): void {
    if (!this.foreignWrite && this.guard) {
      let reason: string | null;
      try {
        reason = this.guard.check();
      } catch (err) {
        reason = `session file unreadable: ${err instanceof Error ? err.message : err}`;
      }
      if (reason) {
        this.foreignWrite = reason;
        this.broadcast({ type: "error", code: "recent", message: this.busyMessage() });
      } else this.persistVerified();
    }
    if (this.foreignWrite) throw new BusyError(this.busyMessage(), "recent");
  }

  /** The file as the guard last verified it is ours: record it, so a restarted server knows. */
  private persistVerified(): void {
    const v = this.guard?.verified();
    if (v) markOwnedStat(this.path, v);
  }

  /** A silent guard check: records our writes when every appended line is ours; a foreign line
      marks the chat foreign (reported to the next client, as before) and records nothing. */
  private recordOwnWrites(): void {
    if (this.foreignWrite || !this.guard) return;
    let reason: string | null;
    try {
      reason = this.guard.check();
    } catch (err) {
      reason = `session file unreadable: ${err instanceof Error ? err.message : err}`;
    }
    if (reason) this.foreignWrite = reason;
    else this.persistVerified();
  }

  /** The guard's check: told to the clients when there are any; with none, only recorded (the stat
      still has to be current for a restart). */
  private checkOwnWrites(): void {
    if (this.clients.size === 0) return this.recordOwnWrites();
    try {
      this.assertNoForeignWrites();
    } catch {
      // already broadcast
    }
  }

  /**
   * Give ONE queued message to the SDK (several steers go in one after another, each its own call).
   * The queue calls this and nothing else does.
   *
   * It resolves when the message has been ACCEPTED, never when its turn ends. That distinction is
   * the whole reason the idle branch is not awaited: `AgentSession.prompt()` on an idle session
   * runs the entire agent loop before resolving (agent-session.js:937), so awaiting it would stall
   * the queue for the length of the run and the next item would only be handed over minutes later.
   *
   * The guards run HERE, at the moment of the write, not at enqueue time: a TUI can grab the file,
   * or the user can turn a model off, while messages sit in the queue.
   */
  private async handOffQueued(item: WebQueueItem, streaming: boolean): Promise<void> {
    assertNotLive(this.path);
    this.assertNoForeignWrites();
    this.assertModelAllowed();
    this.flushDeferredAppends();
    this.stampLoadout();
    const images = item.images as ImageInput[] | undefined;
    // The message goes in labelled with its send's key (§app.chat-processes/worker-instructions).
    const toSdk = <T>(send: () => T) => this.sendKeys.run(item.key, () => this.toSdk(item.notUser ? "server" : item.origin, send, item.confirm, !!item.overseer));
    // What the extensions' input handlers are told: a person's input, or Sova's own (§app.overseer/input-source).
    const source = inputSourceOf(item);
    // The sender's mark goes in with the message, never earlier: a held item is not in the SDK,
    // so a message the user types meanwhile with the same text must not take its mark. It stays
    // until the message ends (markSend) or the item departs undelivered (onGone). An item with no
    // sender gets a place-keeping mark: marks match first in, first out (SenderMark).
    const sender = senderOfItem(item);
    const mark: SenderMark = { text: item.text, sender, itemId: item.id, held: true, ...(item.pressedAt !== undefined ? { pressedAt: item.pressedAt } : {}), ...(source === "queued" || item.notUser ? { program: true } : {}) };
    this.senderMarks.push(mark);
    if (sender?.kind === "session") this.profileState?.run?.expectHop(item.text, sender.hop);
    if (!streaming) {
      // Idle: this starts a turn. Its own failure belongs in this session's pane, like every other
      // turn nobody is awaiting, and must not be reported as a hand-off failure (which would hand
      // the text back to the composer for a message that HAS been sent).
      const turn = toSdk(() => this.tracked(item.text, () => this.harness.send(item.text, { images, source })));
      this.noteStarting(turn);
      // Its turn over: its message ran or never will (one held back for a compaction goes in again).
      if (item.key !== undefined) turn.then(() => this.sendKeys.done(item.key), (err) => this.keyedTurnFailed(item.key!, err));
      turn.catch((err) => {
        this.dropSenderMark(mark);
        if (this.heldForCompaction(err, { ...item, id: undefined })) return;
        this.reportTurnFailure(err);
        // A turn that never started emits no event, so nothing would wake the queue and every
        // item behind this one would sit there for ever. Wake it explicitly.
        this.queue.onSdkEvent();
      });
      return;
    }
    // steer() throws on extension commands; prompt() runs them immediately (even mid-stream) and
    // otherwise queues with the same skill/template expansion. Same split as the direct path.
    if (item.kind === "steer" && !item.text.startsWith("/")) {
      await toSdk(() => this.harness.steer(item.text, images, { source }));
      return;
    }
    await toSdk(() => this.tracked(item.text, () => this.harness.send(item.text, { images, delivery: item.kind, source }))).catch((err) => {
      if (!this.heldForCompaction(err, { ...item, id: undefined })) throw err;
    });
    // One that waited for a running reply: the send's own read-back ran before this did.
    if (isModeText(item.text)) this.readModeBack();
  }

  /** A keyed turn failed: its message never ran, unless it is held for a compaction to go in again (heldForCompaction). */
  private keyedTurnFailed(key: string, err: unknown): void {
    if (!isCompactionInProgress(err) || this.disposed) this.sendKeys.done(key);
  }

  /** Hand a message to the SDK. Where the loadout tells the person's turns apart (the Overseer, a
      project overseer), one the user sent from the UI (`origin` "client") is marked as it goes, so
      the turn it opens is known as theirs by identity, not text; a confirm card's click in the Overseer
      and in a project overseer (whose copy cards it approves, §app.overseer/copies). */
  private toSdk<T>(origin: QueueItem["origin"], send: () => T, confirm?: string, byOverseer = false): T {
    // `byOverseer`: the global Overseer sent it (its message route): the operator's, but never their own message.
    if (origin === "client" && this.userTurns) return this.userTurns.send(send, this.takesClicks ? confirm : undefined, { overseer: byOverseer });
    // A profile session with powers tells the user's own messages by identity too (its limits).
    if (origin === "client" && this.profileState?.run) return this.profileState.run.turns.send(send);
    return send();
  }

  /**
   * pi refused a prompt because a compaction had started: put the message back in Sova's queue,
   * which holds it until compaction_end, instead of failing it. `isCompacting()` holds every send
   * that arrives once a compaction is under way; this is the gap before that — pi's compact()
   * awaits `abort()` before it sets the flag, and a `/`-prefixed prompt awaits the extension
   * command lookup before pi checks it. A queue item comes back as a NEW item (no `id`): the old
   * one has departed and the client has settled that id; it rejoins at the back. A direct send
   * keeps its sender's id, which no queue item ever had. Returns false for any other error.
   */
  private heldForCompaction(
    err: unknown,
    item: {
      kind: WebQueueItem["kind"];
      text: string;
      images?: QueueImage[];
      origin: QueueItem["origin"];
      id?: string;
      overseer?: WebQueueItem["overseer"];
      baton?: WebQueueItem["baton"];
      session?: WebQueueItem["session"];
      confirm?: WebQueueItem["confirm"];
      byPerson?: WebQueueItem["byPerson"];
      notUser?: WebQueueItem["notUser"];
      key?: string;
      pressedAt?: number;
    },
  ): boolean {
    if (!isCompactionInProgress(err) || this.disposed) return false;
    // A confirm card's click keeps its mark, and a person's message stays theirs, through the hold
    // (§app.overseer/org-people-facing); a keyed send keeps its key (§app.chat-processes/worker-instructions).
    this.queue.enqueue({
      kind: item.kind,
      text: item.text,
      images: item.images,
      origin: item.origin,
      ...(item.id ? { id: item.id } : {}),
      ...(item.overseer ? { overseer: item.overseer } : {}),
      ...(item.baton ? { baton: item.baton } : {}),
      ...(item.session ? { session: item.session } : {}),
      ...(item.confirm ? { confirm: item.confirm } : {}),
      ...(item.byPerson ? { byPerson: true as const } : {}),
      ...(item.notUser ? { notUser: true as const } : {}),
      ...(item.key !== undefined ? { key: item.key } : {}),
      ...(item.pressedAt !== undefined ? { pressedAt: item.pressedAt } : {}),
    });
    return true;
  }

  /** A queue item left: delivered, its mark waits for its message like any other (the settle
      sweep may take it from now on); gone any other way, its message never enters, so neither
      does the mark. */
  private settleSenderMark(itemId: string, delivered: boolean): void {
    const mark = this.senderMarks.find((s) => s.itemId === itemId);
    if (!mark) return;
    if (delivered) mark.held = false;
    else this.dropSenderMark(mark);
  }

  private dropSenderMark(mark: SenderMark): void {
    const i = this.senderMarks.indexOf(mark);
    if (i >= 0) this.senderMarks.splice(i, 1);
  }

  /**
   * Whether ANY message is still on its way out: held in Sova's queue, mid-hand-off, or sitting
   * in the SDK's own queues (including an extension's follow-up, which resurrects on a rewound
   * branch exactly as ours would).
   *
   * `hasQueuedMessages()` is the REAL queue, deliberately, not `pendingMessageCount`: that is the
   * mirror sum, and the mirror can keep an entry for ever (it is spliced by text, quirk P9: a text
   * rewritten on its way in never matches) — so one such send would make every later rewind
   * refuse for the life of the session.
   */
  hasPendingSends(): boolean {
    return this.queue.size > 0 || this.harness.queue.hasQueued();
  }

  /**
   * Run what the SDK is ALREADY holding, adding nothing of our own.
   *
   * `Agent.continue()` is public (pi-agent-core agent.d.ts:113) and does exactly this: with the
   * last message an assistant one it DRAINS the steering queue (else the follow-up queue) and runs
   * those messages, passing `skipInitialSteeringPoll` so it cannot double-drain (agent.js:252-262).
   * That ordering is the whole reason it is used instead of handing our own next message over: a
   * plain `prompt()` would start the run with OUR message and only poll the steering queue after
   * the first assistant turn, delivering the message that was queued FIRST second.
   *
   * Nothing is deleted and nothing is declared delivered — the messages are DELIVERED, which is
   * what they were queued for, and the ordinary `message_start` bookkeeping follows.
   *
   * Not awaited: `continue()` resolves at turn end. Guarded on `hasQueuedMessages()` so it is never
   * called with an empty queue, where it would either continue the transcript on its own or throw.
   */
  /** Set while a wake's run is being started, so events arriving mid-wake cannot stack another. */
  private waking = false;

  private wakeQueuedRun(): void {
    if (this.disposed || this.harness.isRunning() || this.isCompacting() || this.loginApplying) return;
    if (!this.harness.queue.hasQueued()) return;
    try {
      assertNotLive(this.path);
      this.assertNoForeignWrites();
    } catch {
      return; // not ours to write to; the queue's own guards report it on the next hand-off
    }
    this.flushDeferredAppends();
    // ONE WAKE AT A TIME, AND NO RE-PUMP ON FAILURE. Both halves are load-bearing:
    //
    // `continue()` can throw — "No messages to continue from" on a transcript that is empty or all
    // system, or "Agent is already processing" if a run started in the gap. The obvious catch,
    // report-and-re-pump, is a SPIN: the pump's wake condition (`hasQueued() && !streaming`) is
    // unchanged by the failure, so it wakes again, throws again, and reports again, forever. That
    // was measured, not reasoned about — a test with a throwing wake hung for 60s at 0 pass/0 fail.
    // So a failed wake leaves the state exactly as it found it and waits for a REAL change: the
    // next SDK event, or the user's next send. Nothing is lost either way; the queued messages are
    // still queued and Stop still drains them.
    if (this.waking) return;
    this.waking = true;
    this.harness.queue
      .continue()
      .catch((err) => this.reportTurnFailure(err))
      .finally(() => {
        this.waking = false;
      });
  }

  /** The chat's launch record, written once with its first message (one of the open-time appends). */
  recordAlignLaunch(): void {
    const launch = this.alignLaunch;
    if (!launch?.data || launch.recorded) return;
    if (!this.harness.state.file().first(ALIGN_LAUNCH)) this.harness.state.append(ALIGN_LAUNCH, launch.data);
    launch.recorded = true;
  }

  /** Write the model and thinking entries the open queued (P1), e.g. to keep a fresh open's choice. */
  flushDeferredAppends(): void {
    for (const append of this.deferredAppends.splice(0)) append();
  }

  /**
   * Hand a partner's link message straight to this session's agent (§mesh.links/delivery): idle, it
   * starts a turn; mid-turn, it goes in through the SDK's own steering and the model sees it at its
   * next step; while a compaction runs, it is held here and goes in once it ends. NEVER through
   * Sova's web queue: it is never a queued row, never counted or reordered with the user's
   * messages, and Remove never reaches it.
   *
   * The refusals are a prompt's, checked now and thrown (BusyError for a TUI or a foreign writer),
   * and the model policy BEFORE anything is handed over: model-policy's `input` handler answers
   * `handled` for a model that is off, which would swallow the message silently. The deferred
   * opening appends are written at the hand-off, as before any prompt.
   *
   * Returns "started" when this message opens a turn, "delivered" when the agent will see it at
   * its next step (or once the compaction ends). Acceptance, not proof the agent acted on it.
   */
  deliverToAgent(text: string): "started" | "delivered" {
    if (this.disposed) throw new Error("The session's runtime was closed.");
    assertNotLive(this.path);
    this.assertNoForeignWrites();
    this.assertModelAllowed();
    if (!text.trim()) throw new Error("A link message must not be blank.");
    if (this.isCompacting()) {
      this.linkHeld.push(text);
      return "delivered";
    }
    const starts = !this.harness.isRunning() && !this.starting && this.linkPending === 0;
    this.handLinkToAgent(text);
    return starts ? "started" : "delivered";
  }

  /**
   * Start a turn with a topic batch (§chat.topics/delivery): a sibling of deliverToAgent that ONLY
   * ever starts a turn. Mid-turn, starting, compacting, or with anything queued (Sova's queue or the
   * SDK's), it hands nothing over and says why, and the batch waits for the next settle; it never
   * steers and never enters Sova's web queue. The write guards and the model policy throw, as for a
   * prompt. Returns "started", or the word for why not.
   *
   * The turn is not the user's (no `toSdk("client")`), so it is unattended for session powers'
   * limits. The batch's mark rides with it: `entered` at its user entry's message_end (markTopic),
   * `gone` if the turn fails before that or the run settles without it.
   */
  deliverTopicBatch(mark: TopicBatchMark): "started" | "busy" | "paused" | "closed" {
    if (this.disposed) return "closed";
    if (this.topicsPaused) return "paused";
    if (this.harness.isRunning() || this.starting || this.isCompacting() || this.loginApplying || this.waking) return "busy";
    if (this.queue.size > 0 || this.harness.queue.hasQueued() || this.linkPending > 0 || this.linkHeld.length) return "busy";
    assertNotLive(this.path);
    this.assertNoForeignWrites();
    this.assertModelAllowed();
    this.flushDeferredAppends();
    this.stampLoadout();
    this.topicMarks.push(mark);
    // Inside the settle emit the harness defers the prompt and resolves it at once (P5 settle-window);
    // delivery stays out of that window, and if it ever didn't, the settle sweep owns the mark.
    const deferred = this.harness.inSettleWindow();
    let turn: Promise<void>;
    try {
      turn = this.harness.send(mark.text, { expand: false, source: "system" });
      this.noteStarting(turn);
    } catch (err) {
      // A synchronous throw would otherwise orphan the mark (gone() never runs) and leave the
      // delivery in flight: clean up on this failure path as the turn's rejection does below.
      this.dropTopicMark(mark);
      throw err;
    }
    turn.then(
      // Finished without its message ever entering (an input handler returned "handled"): no run,
      // so no settle sweeps the mark. Drop it now, so the batch isn't stuck in flight.
      () => {
        if (!deferred) this.dropTopicMark(mark);
      },
      (err) => {
        this.dropTopicMark(mark);
        if (this.disposed || isCompactionInProgress(err)) return; // retried at compaction_end
        this.reportTurnFailure(err);
        this.queue.onSdkEvent();
      },
    );
    return "started";
  }

  private dropTopicMark(mark: TopicBatchMark): void {
    const i = this.topicMarks.indexOf(mark);
    if (i < 0) return;
    this.topicMarks.splice(i, 1);
    mark.gone();
  }

  /** A user message ended: if it is a batch handed over here, write its invisible marker on its
      entry (one microtask later, when the SDK has persisted it: markSend's timing) and acknowledge it. */
  private markTopic(text: string): void {
    const i = this.topicMarks.findIndex((m) => m.text === text);
    if (i < 0) return;
    const [mark] = this.topicMarks.splice(i, 1);
    queueMicrotask(() => {
      if (this.disposed || this.foreignWrite) return mark!.gone();
      const leaf = this.harness.leafId();
      const entry = leaf ? this.harness.entry(leaf) : undefined;
      if (entry?.kind !== "user") return mark!.gone();
      this.harness.state.append(TOPIC_DELIVERED, { v: 1, targetId: entry.id!, topic: mark!.topic, batch: mark!.batch, items: mark!.items });
      markOwned(this.path);
      mark!.entered();
    });
  }

  /** Link messages held while a compaction runs; released when it ends (releaseLinks). */
  private linkHeld: string[] = [];
  /** Link messages Stop took back from the SDK before the model saw them: they go in at the
      session's next turn (its `agent_start`), never to the composer. */
  private linkStopped: string[] = [];
  /** Link messages steered into the SDK and not yet started (`message_start`): what clearSdkQueue
      tells apart from the user's own texts. By exact text; the ids in the tag make it unique. */
  private linkInSdk: string[] = [];
  /** Hand-offs are serialized, so two messages arriving together keep their order and the second
      steers into the turn the first starts. */
  private linkChain: Promise<void> = Promise.resolve();
  private linkPending = 0;

  private handLinkToAgent(text: string): void {
    this.linkPending++;
    this.linkChain = this.linkChain
      .then(() => this.linkToSdk(text))
      .catch((err) => this.reportTurnFailure(err))
      .finally(() => void this.linkPending--);
  }

  /** One link message into the SDK, the guards re-checked at the write (a TUI can grab the file
      meanwhile; then the message stays only in the link inbox). Resolves once pi has accepted it. */
  private async linkToSdk(text: string): Promise<void> {
    // A turn handed over and not yet begun (`starting`) would refuse this prompt: wait for its run,
    // then steer into it.
    if (this.starting) await this.whenStarted();
    if (this.disposed) return;
    try {
      assertNotLive(this.path);
      this.assertNoForeignWrites();
    } catch {
      return;
    }
    if (this.isCompacting()) {
      this.linkHeld.push(text);
      return;
    }
    try {
      this.assertModelAllowed();
    } catch {
      this.linkStopped.push(text); // the model was turned off meanwhile: the next turn, on another model
      return;
    }
    this.flushDeferredAppends();
    this.stampLoadout();
    // Tracked from before the hand-off: a prompt made idle can still be queued as a steer.
    this.linkInSdk.push(text);
    const untrack = () => {
      const i = this.linkInSdk.indexOf(text);
      if (i >= 0) this.linkInSdk.splice(i, 1);
    };
    if (this.harness.isRunning()) {
      await this.harness.steer(text, undefined, { source: "system" }).catch((err) => {
        untrack();
        throw err;
      });
      // The run can end while pi runs the steer's input handlers; the steer then sits in the SDK's
      // queue with no run to drain it. Wake one (wakeQueuedRun is guarded: not streaming, not
      // compacting, one at a time).
      if (!this.harness.isRunning() && this.linkInSdk.includes(text)) this.wakeQueuedRun();
      return;
    }
    // Idle. A `steer` delivery covers a turn that started while the input handlers ran; send()
    // resolves at TURN end, so acceptance is `onAccepted` (P15 accept-vs-complete), or its settling,
    // when pi defers it inside an agent_settled or refuses it.
    // It is a turn starting like any prompt (noteStarting): a user's send in the gap queues instead
    // of being refused by pi.
    await new Promise<void>((accepted) => {
      const turn = this.harness.send(text, { expand: false, source: "system", delivery: "steer", onAccepted: () => accepted() });
      this.noteStarting(turn);
      turn.then(
        () => accepted(),
        (err) => {
          accepted();
          untrack();
          if (this.disposed) return;
          // Another turn won the race after the streaming check: steer into it instead.
          if (isAlreadyProcessing(err)) this.handLinkToAgent(text);
          else if (isCompactionInProgress(err)) this.linkHeld.push(text);
          else this.reportTurnFailure(err);
        },
      );
    });
  }

  /** Hand over what waited: a compaction's hold once it has ended, and at a turn's start what
      Stop took back. A message already on the branch (Stop raced its delivery) is not sent twice. */
  private releaseLinks(stopped: boolean): void {
    if (this.disposed || this.isCompacting()) return;
    const texts = [...this.linkHeld.splice(0), ...(stopped ? this.linkStopped.splice(0) : [])];
    if (!texts.length) return;
    const onBranch = new Set<string>();
    for (const h of this.harness.branch()) {
      if (h.kind !== "user") continue;
      const link = parseLinkMessage(textBlocks(h.blocks));
      if (link) onBranch.add(link.messageId);
    }
    for (const text of texts) {
      const id = parseLinkMessage(text)?.messageId;
      if (id && onBranch.has(id)) continue;
      this.handLinkToAgent(text);
    }
  }

  /** The SDK's clearQueue(), minus the link messages in it, which go back on this chat's own hold
      for the next turn: whoever cleared (Stop, above all) never hands them to a composer. */
  private clearSdkQueue(): { steering: string[]; followUp: string[] } {
    const cleared = this.harness.queue.clear();
    const keep = (texts: string[]) =>
      texts.filter((t) => {
        const i = this.linkInSdk.indexOf(t);
        if (i < 0) return true;
        this.linkInSdk.splice(i, 1);
        this.linkStopped.push(t);
        return false;
      });
    return { steering: keep(cleared.steering), followUp: keep(cleared.followUp) };
  }

  /** A compaction is running on this runtime: a /compact of ours, pi's automatic one, or an
      extension's `ctx.compact()`. Every send is held in the queue meanwhile. */
  isCompacting(): boolean {
    return this.compactRunning || this.harness.isCompacting();
  }

  hasForeignWrites(): boolean {
    try {
      this.assertNoForeignWrites();
      return false;
    } catch {
      return true;
    }
  }

  /**
   * Whether the vis tools belong in this chat's loadout (§chat.alignment/visuals): the one rule
   * (visToolsWanted) over this chat's mode and the Visuals its runtime started with. A chat built
   * without launch values (tests) has no Visuals.
   */
  visToolsOn(): boolean {
    return visToolsWanted(this.modeState.minorModes, this.alignLaunch?.data?.visuals ?? false);
  }

  /** What the vis feedback extension asks this chat (server/vis-check.ts): drawings are on when the vis
      tools are wanted (this chat's own mode and launch Visuals), a message queued behind the run goes
      before any retry, and a runtime that may no longer write the file adds nothing to it. */
  visCheckHost(): VisCheckHost {
    return {
      drawingsOn: () => this.visToolsOn(),
      visToolsOn: () => this.visToolsOn(),
      queued: () => this.queue.size > 0 || this.harness.queue.hasQueued(),
      writable: () => {
        if (this.disposed || this.foreignWrite) return false;
        try {
          assertNotLive(this.path);
        } catch {
          return false;
        }
        return !this.hasForeignWrites();
      },
      ownKinds: () => recordedCardSnapshot(this.harness.id)?.drawings ?? [],
    };
  }

  /**
   * The user's model policy, checked as the message goes out: a session sitting on a
   * model that was turned off in Settings → Models refuses its next message and says which switch
   * to move. Nothing is chosen for it — a session that silently fell back to another model would
   * spend a turn on a model the user didn't pick, and the transcript would not say so.
   */
  assertModelAllowed(): void {
    const ref = this.harness.model()?.ref;
    if (!ref) return; // no model yet: the SDK's own error is the useful one
    const denial = modelDenial(readModelPolicy(), ref);
    if (denial) throw new Error(denial);
  }

  busyMessage(): string {
    return `modified by another process while open here (${this.foreignWrite}); reconnect with force to reload`;
  }

  async bind(): Promise<void> {
    const harness = this.harness;
    this.guard = new ForeignWriteGuard(this.path, (id) => harness.hasEntry(id));
    this.guardTimer = setInterval(() => {
      if (this.foreignWrite) return;
      // A TUI that grabs the file mid-run: stop writing now (busy: force must never help).
      const live = readLive().get(this.path);
      if (live) {
        this.foreignWrite = `opened by another pi process (pid ${live.pid})`;
        this.broadcast({
          type: "error",
          code: "busy",
          message: `Session was opened in another pi process (pid ${live.pid}) while held here; stopped writing. Use watch instead.`,
        });
        // abort() also stops a compaction, whose entry would otherwise be written into a TUI's file.
        if (this.harness.isRunning() || this.harness.isCompacting()) this.harness.abort().catch(() => {});
        return;
      }
      this.checkOwnWrites();
    }, GUARD_POLL_MS);
    this.guardTimer.unref();
    this.workersTimer = setInterval(() => this.pushWorkers(), GUARD_POLL_MS);
    this.workersTimer.unref();
    // Provider bodies in reads no bigger than Node's, so the guard's abort lands as soon on any
    // runtime (§app.server-runtime/quirks): the one place it is installed.
    this.host.useSlicedProviderReads();
    this.streamGuardOff?.();
    this.streamGuardOff = attachStreamGuard(harness, () => capsFor(this.workerSpec?.kind === "design" ? "design" : this.special), {
      onRunStart: () => (this.lastStreamTrip = null),
      onTrip: (trip) => {
        this.lastStreamTrip = trip;
        console.warn(`[stream-guard] ${this.path}: ${trip.kind} (${trip.detail}); turn stopped`);
        this.broadcast({ type: "error", code: "internal", message: `Stopped the turn: ${trip.detail}.` });
      },
    });
    await this.host.bindExtensions(this.dialogs, (extensionPath, error) =>
      this.broadcast({ type: "error", code: "internal", message: `Extension error (${extensionPath}): ${error}` }),
    );
    this.unsubscribe?.();
    this.replyTimer = new ReplyTimer();
    this.toolRuns.settle();
    void this.loadReplyTimings();
    // Through the driving session: one pi listener, registered here, after the stream guard and the
    // extensions, as before; each event arrives once, in pi's tick (P12 message-end-before-persist).
    this.unsubscribe = harness.subscribe((event) => {
      // The agent's request going out: reply timing's alone, never forwarded (no wire carries it).
      if (event.type === "request.start") {
        this.replyTimer.observe(event);
        return;
      }
      let timed: ReplyOutcome | null = null;
      try {
        timed = this.replyTimer.observe(event);
      } catch (err) {
        console.error("[chat] reply timing failed", err);
      }
      if (event.type === "run.start") this.runBegan = this.harness.isRunning(); // a queue's wake is no such run, and never settles
      else if (event.type === "run.settled") this.runBegan = false;
      // A turn starting or settling, and a tool call ending (the Overseer's tools write stores in
      // process), start the next session listing afresh (§app.session-list/listing-reuse). A call
      // another tool made (nested) doesn't: its caller's end does, once.
      if ((event.type === "tool.end" && !event.nested) || event.type === "run.start" || event.type === "run.settled") sessionsChanged();
      // Tool-running time: each top-level call's record as it ends; a call a stop left open ends with the run.
      if (event.type === "tool.start" && !event.nested && event.callId) this.toolRuns.start(event.callId, event.name, event.op);
      else if (event.type === "tool.end" && !event.nested && event.callId) this.toolRuns.end(event.callId);
      else if (event.type === "run.settled") this.toolRuns.settle();
      // A subfolder's skills join the / menu once offered, and leave with the block (§chat.subfolder-skills/command).
      if (event.type === "run.settled" || event.type === "compaction.end") {
        this.refreshCommands();
        this.readPlaybookRows();
      }
      // A Claude login picked during the reply goes in now, before the queue wake below can start
      // the next turn: applyLoginPick holds the web queue until it has landed
      // (§app.claude-logins/switch-queue).
      if (event.type === "run.settled" && this.loginPending && !this.loginApplying) void this.applyLoginPick();
      if (this.starting && this.harness.isRunning()) {
        this.startedNow(); // the run has begun: a send now queues on isStreaming
        this.queue.onSdkEvent();
      }
      try {
        const wire = event.frame();
        if (event.type === "message.end") this.holdForEntryId(wire, event.handle, timed);
        // A hidden think's sign of life has nothing to show: no browser hears it.
        else if (!(event.type === "message.update" && event.stream?.kind === "thinking.sign")) this.broadcast(wire);
        // A note an extension sends while the chat is idle (pi's sendMessage, triggerTurn false: /btw's
        // answer) is written with no entry_appended and no turn to end: its row goes out now, after
        // its message_end (held for its entry id), as an append would.
        if (event.type === "message.end" && event.noteType !== undefined && !this.harness.isRunning()) this.appendIdleNote(event.handle, event.noteType);
      } catch (err) {
        console.error("[chat] failed to forward event", err);
      }
      // Before the queue wake below, so a held message's turn starts only after clients have the
      // branch with the compaction on it (refreshAfterCompaction). When the refresh is deferred,
      // so is this event's wake: the refresh wakes the queue itself once the hello is out.
      const refreshWakes = this.onCompactionEvent(event);
      // BEFORE anything else that can throw. Every event that can mean "the SDK's queue moved":
      // one was queued, one was delivered, the run ended. A generous list is cheaper than a
      // precise one, because the cost of a spurious wake is a re-read of two lengths while the
      // cost of a MISSED one is a queue that stops handing messages over until the next turn
      // boundary — and `rowsOfEntry` below is not in a try.
      if (event.type === "queue") {
        // The mirror's own totals, straight from the SDK. The queue reads GROWTH out of the
        // sequence of these — the only way to tell "an extension queued something" from "our item
        // was delivered", which a single total cannot distinguish (one in, one out, total unmoved).
        this.queue.observeQueueUpdate(event.steering.length, event.followUp.length);
      } else if (QUEUE_WAKE_EVENTS.has(event.type) && !refreshWakes) this.queue.onSdkEvent();
      // pi's AUTOMATIC compaction emits compaction_end before its finally clears the controller
      // `isCompacting` reads, so the wake above can still find the queue paused: look again once
      // that has unwound. (The manual path clears first, so this one is a no-op there.)
      if (event.type === "compaction.end")
        setImmediate(() => {
          if (this.disposed) return;
          this.queue.onSdkEvent();
          this.releaseLinks(false);
          // A profile switch held only by this compaction applies now (§chat.profiles/switch).
          this.settleHeldSwitch();
        });
      if (event.type === "run.start") {
        this.releaseLinks(true);
        // The switch's line above the composer rests until the chat's next turn starts.
        if (this.switchOutcome.applied || this.switchOutcome.failed) {
          this.switchOutcome = {};
          this.broadcastChatProfile();
        }
        emitChatEvent(this.path, "started");
        // After the fact: schedules a mode's turn.started hooks (if any) and returns.
        this.modeActions.turnStarted();
        this.tellOwnedModes();
        // The runs in flight, for resuming what a restart cuts off (§app.overseer/auto-resume).
        runRecorder.started(this.path);
      }
      if (event.type === "run.settled") runRecorder.settled(this.path);
      if (event.type === "message.start" && this.linkInSdk.length && event.role === "user") {
        const i = this.linkInSdk.indexOf(event.text!);
        if (i >= 0) this.linkInSdk.splice(i, 1);
      }
      if (event.type === "entry.appended") {
        // Display entries an extension appended outside a turn (mode markers, align docs, …)
        // reach the pane now instead of at the next hello/resync. rowsOfEntry returns []
        // for entries with nothing to show, so most appends broadcast nothing.
        const appended = event.entry;
        const items = appended ? rowsOfEntry(appended) : [];
        if (items.length) this.broadcast({ type: "append", items });
        onSandboxAppend(this.sandboxHost, appended);
        if (isClaudeLoginEntry(appended)) this.broadcast(this.loginMessage());
      }
      if (event.type === "message.end" && this.senderMarks.length && event.role === "user") {
        this.markSend(event.text!);
      }
      if (event.type === "message.end" && this.topicMarks.length && event.role === "user") {
        this.markTopic(event.text!);
      }
      if (event.type === "run.settled" && this.topicMarks.length) {
        // A batch whose message never entered this run is gone (its notes stay undelivered).
        // Deferred like the sender sweep: a batch handed over inside this settle runs in it.
        const stale = [...this.topicMarks];
        setTimeout(() => {
          if (!this.harness.isRunning() && !this.starting) for (const m of stale) this.dropTopicMark(m);
        }, 0);
      }
      if (event.type === "compaction.end" && event.wrote) emitChatEvent(this.path, "compacted");
      if (event.type === "run.settled" || event.type === "compaction.end") emitChatEvent(this.path, "receiverIdle");
      if (event.type === "run.settled" && this.senderMarks.length) {
        // A mark that never found its message this run (the prompt was swallowed or failed early)
        // is stale. Deferred, so a mark for a prompt made while this event is being emitted (it
        // runs in this same settle window) is not dropped before its message ends. A mark whose
        // queue item has not departed yet is not stale: its message is still on its way.
        const stale = this.senderMarks.filter((s) => !s.held);
        setTimeout(() => {
          if (!this.harness.isRunning()) this.senderMarks = this.senderMarks.filter((s) => !stale.includes(s));
        }, 0);
      }
      if (event.type === "run.settled") {
        emitChatEvent(this.path, "settled");
        this.modeActions.turnSettled();
        this.tellOwnedModes();
      }
      // A profile switch held for this reply applies now, checked again (§chat.profiles/switch).
      if (event.type === "run.settled") this.settleHeldSwitch();
      if (event.type === "run.settled" && this.modeApplies === "after-turn") {
        // A mid-turn switch reaches the next prompt from here on.
        this.modeApplies = "now";
        this.broadcast(this.modeMessage());
      }
    });
    this.lastCommands = null;
    // The playbooks' / rows go in the first commands message, so a tab hears the list once.
    this.playbookRows = await playbookCommandRows(harness.cwd).catch(() => []);
    this.refreshCommands(); // extension commands exist only after bindExtensions
    this.sendSandbox((m) => this.broadcast(m));
    // The same rule the extension's own session_start runs, so both agree on this session's mode.
    this.modeState = chatModeOf(harness.state.branch());
    this.modeApplies = this.hasModeOwner() ? "now" : "new-chats";
    await this.syncModePrompt();
  }

  /** This session's measured replies from the store (server/reply-facts.ts), merged under the ones
      measured here since. Never throws. */
  private async loadReplyTimings(): Promise<void> {
    const fresh = (this.replyTimings = new Map());
    this.storedTimings = null;
    this.greetedEarly.clear();
    this.timingsLoading = true;
    try {
      // In a chat process the server answers once this chat's open is done: a pane that attaches
      // before then gets its hello again with the facts (greetedEarly).
      const got = await replyTimingsOf(this.harness.id);
      // A later bind started its own load: this one's answer is for a session no longer here.
      if (this.replyTimings !== fresh) return;
      this.timingsLoading = false;
      const early = [...this.greetedEarly];
      this.greetedEarly.clear();
      if (got && !this.disposed) this.storedTimings = got.get;
      // Whatever the answer (none, failed, timed out), each held pane gets its one hello now.
      this.releaseHeld();
      if (!got || this.disposed) return;
      for (const c of early) if (this.clients.has(c)) this.greet(c);
    } catch {
      // no facts: rows look as they always did
      if (this.replyTimings === fresh) {
        this.timingsLoading = false;
        this.releaseHeld();
      }
    }
  }

  /** Greet held panes (`only`: that one, its hold run out; it gets its hello again when the timings
      arrive). */
  private releaseHeld(only?: ChatClient): void {
    for (const c of only ? [only] : [...this.helloHeld.keys()]) {
      const t = this.helloHeld.get(c);
      if (!t) continue;
      clearTimeout(t);
      this.helloHeld.delete(c);
      if (this.disposed) continue;
      this.clients.add(c);
      this.greet(c);
      if (only && this.timingsLoading) this.greetedEarly.add(c);
    }
  }

  /** A measured reply, once its entry is known: its record into the store, and its timing on the
      message_end frame (wire 2's message.end) and in this chat's lookup. Only a written record is
      shown. Never throws. */
  private recordReply(outcome: ReplyOutcome | null, entryId: string | null, wire: V1EventFrame): void {
    if (!outcome || !("measured" in outcome) || entryId === null) return;
    try {
      const sid = this.harness.id;
      const who = resolveUsageAttribution(sid);
      const kind = who.routed && PERF_KINDS_SET.has(who.kind) ? (who.kind as PerfKind) : undefined;
      const root = agentRoot();
      const rec = perfRecordOf(outcome.measured, { sid, entryId, device: readDeviceId(root), producer: producerId(), ...(kind ? { kind } : {}) });
      if (!appendPerfRecord(rec, root)) return;
      const timing = replyTimingOf(rec);
      this.replyTimings.set(entryId, timing);
      wire.reply = timing;
    } catch (err) {
      console.error("[chat] reply timing record failed", err);
    }
  }

  /**
   * The engine's quiet sync (what `/mode sync` does): it changes and writes nothing, only hands the engine
   * pi's base prompt options (reachable from a command context alone) and puts the session's mode
   * block there. Without it, a chat never switched in this runtime lost its mode section on every
   * turn an extension's message starts (a worker settling) at that turn's second request, and
   * the claude-code bridge restarted its CLI at each flip. Run at every bind, so every chat has it
   * before its first turn; safe on a foreign or terminal-live session, since nothing is written.
   */
  private async syncModePrompt(): Promise<void> {
    // Sova's engine takes the base options from the command context, without a command.
    const handle = this.modesHandle;
    if (!handle) return;
    try {
      handle.sync(this.harness.commandContext());
    } catch (err) {
      console.error("[chat] mode sync failed", err);
    }
  }

  /** The chat socket's `profile` message (§chat.profiles/applying). */
  profileMessage(): Extract<ChatServerMessage, { type: "profile" }> {
    const data = this.profileState?.data ?? null;
    const active = this.harness.activeTools();
    const grants = data?.profile?.grant ?? [];
    const granted = grants.flatMap((g) => GRANT_TOOLS[g]).filter((t) => active.includes(t));
    let live = false;
    try {
      assertNotLive(this.path);
    } catch {
      live = true;
    }
    return {
      type: "profile",
      profile: data?.profile ?? null,
      ...(data?.profile?.custom && data.base !== undefined ? { base: data.base } : {}),
      ...(data?.workers ? { workers: data.workers } : {}),
      ...(data?.by ? { by: data.by } : {}),
      locked: !this.isPristine(),
      pickable: !this.special && !live,
      tools: active,
      removed: [...(this.profileState?.excluded ?? [])].filter((t) => this.harness.registeredTools().includes(t) || ["bash", "edit", "write"].includes(t)),
      granted,
      ...(data?.profile && parseMine(data.mine) ? { mine: parseMine(data.mine) } : {}),
    };
  }

  /**
   * Write this session's profile entry (§chat.profiles/applying): refused once a user message is on
   * the branch, mid-turn, TUI-live, for a foreign writer or a special kind. The caller disposes the
   * runtime afterwards, so the next open builds it with the profile.
   */
  writeProfile(data: ProfileEntryData): void {
    if (this.special) throw new RefusedError("This session can't take a profile.");
    assertNotLive(this.path);
    this.assertNoForeignWrites();
    if (!this.isPristine()) throw new RefusedError("The profile is fixed once a message is sent.");
    if (this.harness.isRunning() || this.isCompacting() || this.starting) throw new BusyError("Wait for the reply to finish first.", "busy");
    this.flushDeferredAppends(); // open-time entries go first, as in pinMode
    this.state.append(PROFILE, data);
    markOwned(this.path);
  }

  /**
   * Write this session's context and skills entry (§chat.transcript/setup-card-toggles): the same
   * window and refusals as a profile pick. The caller disposes the runtime afterwards, so the next
   * open builds it with the entry.
   */
  writeLoadout(data: LoadoutEntryData): void {
    if (this.special) throw new RefusedError("This session's context files and skills can't be switched.");
    assertNotLive(this.path);
    this.assertNoForeignWrites();
    if (!this.isPristine()) throw new RefusedError("Context files, skills and MCP servers are fixed once a message is sent.");
    if (this.harness.isRunning() || this.isCompacting() || this.starting) throw new BusyError("Wait for the reply to finish first.", "busy");
    this.flushDeferredAppends(); // open-time entries go first, as in writeProfile
    this.state.append(LOADOUT, data);
    markOwned(this.path);
  }

  /**
   * Fix this chat's skills at its first message: the off list its runtime was built with (its
   * project's defaults with the chat's own flips) written as its `sova-loadout` entry, before the
   * message goes in, so a reload, restart or reopen builds it the same and a later change of the
   * project's defaults never moves it. Only while no message is on the branch, so it is written once;
   * nothing is written for a chat with nothing off and no entry. Callers have run the send's guards.
   */
  stampLoadout(): void {
    const st = this.loadoutState;
    if (!st || this.special || !this.isPristine()) return;
    const branchEntry = this.harness.state.branch().latest(LOADOUT)?.data ?? null;
    if (!branchEntry && !leavesOut(st.data)) return;
    const stamp = loadoutStamp(st.data, st.baseSkills ?? [], existsSync);
    if (branchEntry && sameLoadout(branchEntry, stamp)) return;
    this.flushDeferredAppends();
    this.state.append(LOADOUT, stamp);
    markOwned(this.path);
  }

  /**
   * Approve, from a started chat's "wasn't loaded" line, one item its fixed list keeps out
   * (§chat.context-approval/mid-chat): it joins the chat's allowlist, so the agent gets it at its next
   * touch of that folder. Only for a chat that decided in asking mode; the one write to a fixed list after
   * the first message, and the caller has checked it is the operator's page. Never mid-write by a TUI.
   */
  allowInLoadout(kind: "context" | "skill", path: string): boolean {
    if (this.special) throw new RefusedError("This session's context files and skills can't be switched.");
    assertNotLive(this.path);
    this.assertNoForeignWrites();
    const d = this.harness.state.branch().latest(LOADOUT)?.data ?? null;
    if (!d?.asking || this.isPristine()) return false;
    const list = kind === "context" ? (d.onlyContext ?? []) : (d.onlySkills ?? []);
    const off = kind === "context" ? d.offContext : d.offSkills;
    if (list.includes(path) && !off.includes(path)) return false;
    const next: LoadoutEntryData =
      kind === "context"
        ? { ...d, offContext: d.offContext.filter((p) => p !== path), onlyContext: [...list, path] }
        : { ...d, offSkills: d.offSkills.filter((p) => p !== path), onlySkills: [...list, path] };
    this.flushDeferredAppends();
    this.state.append(LOADOUT, next);
    markOwned(this.path);
    return true;
  }

  /** A worker of this chat failed under its confinement (§app.mcp/sandbox): its note, here. */
  noteMcp(note: McpNote): void {
    const id = this.state.append(MCP_NOTE, note);
    this.broadcast({ type: "append", items: [{ id, kind: "info", text: `${note.server}: ${note.how}`, mcpNote: note }] });
  }

  /** Whether the setup card may offer its switches now: what writeLoadout would accept, short of
      a foreign writer (which only a write discovers). */
  get loadoutToggleable(): boolean {
    if (this.special || this.disposed || !this.isPristine()) return false;
    try {
      assertNotLive(this.path);
    } catch {
      return false;
    }
    return true;
  }

  /** Whether this chat is still before its first message (the picker is live). */
  get pristine(): boolean {
    return this.isPristine();
  }

  modeMessage(): ChatServerMessage {
    const s = this.modeState;
    // `memory` only where the menu can turn it on (§chat.memory/where): its absence hides the row.
    return { type: "mode", mode: s.mode, minorModes: [...s.minorModes], strict: s.strict, ...saveModeOf(s), applies: this.modeApplies, ...(this.memoryOffered() ? { memory: this.memory.choiceNow() } : {}), ...this.projectModesInfo() };
  }

  /** The project modes this chat has on (its newest mode entry's `projectModes`, turn-on order). */
  projectOn(): ProjectModeRef[] {
    const active = this.harness.state.branch().latest(MODE)?.data.active;
    return active ? projectModesOf(active) : [];
  }

  /** Those on that the menu lists: all but the ones whose extension is off (§chat.mode-menu/extension-mode-updates). */
  private projectOnShown(): ProjectModeRef[] {
    const on = this.projectOn();
    if (on.length === 0) return on;
    const off = withheldOn(on, restoreProjectSnapshots(this.extensionBranch()));
    return on.filter((r) => !off.has(r.id));
  }

  /** What an extension's modes on here were last seen doing, as a run starts and ends: a change is told to the pages. */
  private ownedShown: string | undefined;
  private tellOwnedModes(): void {
    try {
      const copies = restoreProjectSnapshots(this.extensionBranch());
      const owned = this.projectOn().map((r) => copies.get(r.sha)).filter((c) => c?.owner);
      const now = owned.map((c) => `${c!.id}@${c!.sha}:${ownerState(c!).state}`).join(",");
      const was = this.ownedShown;
      this.ownedShown = now;
      if (was !== now && !(was === undefined && now === "")) this.broadcast(this.modeMessage());
    } catch (err) {
      console.error("[chat] an extension's modes couldn't be read", err);
    }
  }

  /** A mode an extension brings was approved in some chat, which holds in every one (§chat.mode-menu/extension-mode-updates):
      a chat that has one on tells its pages what is on now. The chat itself moves to the approved version at its next turn. */
  extensionModesApproved(): void {
    if (this.disposed) return;
    const copies = restoreProjectSnapshots(this.extensionBranch());
    if (this.projectOn().some((r) => copies.get(r.sha)?.owner)) this.broadcast(this.modeMessage());
  }

  /** This chat's mode commands and hooks: read accessors only, so nothing there can send or queue. */
  private get modeActions(): ModeActions {
    return (this.modeActionsRef ??= new ModeActions({
      sessionId: () => this.harness.id,
      cwd: () => this.harness.cwd || undefined,
      projectOn: () => this.projectOn(),
      copies: () => restoreProjectSnapshots(this.extensionBranch()),
      sandboxOn: () => this.sandboxInfo()?.on === true,
      notHere: () => notHereFor({ worker: this.workerSpec !== null, special: !!this.special, cwd: this.harness.cwd || undefined, remote: (cwd) => !!targetOfCwd(cwd) }),
      approved: isApproved,
      approvedByUser: isApprovedByUser,
    }));
  }

  /** This chat's mode as its branch says, after the extension's own handler changed it (a typed `/mode strict on`). */
  private readModeBack(): void {
    if (this.disposed) return;
    this.modeState = chatModeOf(this.harness.state.branch());
    this.syncVisCheckTool();
    this.syncMemoryTools();
    this.broadcast(this.modeMessage());
  }

  /** Run a command of a project mode on in this chat (POST /api/mode/command, §chat.mode-menu/project-mode-commands). */
  runModeCommand(mode: string, name: string, args: unknown): Promise<ModeCommandOutcome> {
    return this.modeActions.runCommand(mode, name, args);
  }

  /** The checkout this chat's project modes come from, read now: none for a remote (target) chat, the
      Overseer, or a session that refuses mode switches. */
  private projectListing() {
    const cwd = this.harness.cwd || undefined;
    const none = this.overseer || !!this.specialRefuses("mode") || (cwd !== undefined && !!targetOfCwd(cwd));
    // Your own modes beside the project's (§chat.mode-menu/personal-modes), the engine's one listing.
    return listingFor(cwd, none);
  }

  /** The mode menu's project rows (§chat.mode-menu/project-modes), read from disk now. Empty (no keys) when
      the chat has no checkout and nothing on; never throws. */
  projectModesInfo() {
    try {
      return projectModesInfo(this.projectListing(), this.projectOn(), restoreProjectSnapshots(this.extensionBranch()), isApproved, {
        approvedByUser: isApprovedByUser,
        hookNotes: this.modeActionsRef?.hookNotes(),
      });
    } catch (err) {
      console.error("[chat] project modes unreadable", err);
      return {};
    }
  }

  /** This chat's mode as POST /api/mode?path= answers it, the project rows read now. */
  modeResult(): ChatModeResult {
    // A chat with no mode switch (a gathering chat, any Overseer, the Project Assistant) has no Create.
    return { ...modeInfo(this.modeState, this.memoryOffered() ? this.memory.choiceNow() : undefined, !this.overseer && !this.specialRefuses("mode")), applies: this.modeApplies, ...this.projectModesInfo() };
  }

  /**
   * A session with no user message on its branch yet — the "new session" whose MODEL and THINKING
   * changes also save as the next new session's defaults (web-defaults). Modes are deliberately not
   * in that set: switching a new chat's mode changes nothing anywhere else, and the one write that
   * makes a mode the default is the explicit `Save as default` in the mode menu (saveModeDefault)
   * or `/mode default` in the TUI. Mode markers, model and thinking entries never count; only a
   * sent message stops it being new.
   */
  private isPristine(): boolean {
    return !this.harness.branch().some((h) => h.kind === "user");
  }

  /**
   * POST /api/mode?path=: merge the patch into THIS chat's mode and apply it here; no other chat
   * hears about it, and nothing is written to mode.json. The default new sessions start from moves
   * only when the user asks for it — the menu's `Save as default` (saveModeDefault), `/mode default`
   * in the TUI, or a POST /api/mode with no ?path=. A new chat's switch stops being a side effect
   * of being new.
   */
  /**
   * Your own approval of project modes' hooks (§chat.mode-menu/project-mode-hooks): records `user` for each exact
   * version given, the one on in this chat or the one its checkout offers now, when that version has hooks. A hash
   * that isn't that version's answers like a stale approval (nothing recorded). Switches nothing.
   */
  approveHooks(approvals: readonly ProjectModeApproval[]): ChatModeResult & Partial<ProjectModeApprovalNeeded> {
    if (this.overseer || this.special) throw new ModeRefusedError("This chat's project modes have no hooks to approve.");
    const listing = this.projectListing();
    if (listing.root === null) throw new ModeRefusedError("This chat has no project modes.");
    const copies = restoreProjectSnapshots(this.extensionBranch());
    const on = this.projectOn();
    const stale: string[] = [];
    const record: { id: string; hash: string; root: string }[] = [];
    for (const a of approvals) {
      const ref = on.find((r) => r.id === a.id);
      const kept = ref && copies.get(ref.sha);
      // An extension's mode is approved at the version its extension offers now, which this chat moves to.
      const at = kept?.owner ? ownerState(kept) : undefined;
      // One whose approval is gone gets none through its hooks: the version you removed would be approved again.
      const version = at ? ("copy" in at ? at.copy : at.state === "changed" ? kept : undefined) : kept || listing.modes.find((m) => m.id === a.id);
      if (!version?.hooks?.length) throw new ModeRefusedError(`Project mode "${a.id}" has no hooks to approve here.`);
      if (version.toolsHash !== a.hash) stale.push(a.id);
      // Kept where its runs look (mode-commands): your folder for a personal mode, else its checkout.
      else record.push({ ...a, root: approvalRootOfCopy(version) });
    }
    if (stale.length > 0) {
      const info = this.modeResult();
      const fresh = (info.projectMinors ?? []).filter((m) => stale.includes(m.id));
      return { ...info, error: `The hooks of ${stale.join(", ")} changed since you looked; check them again.`, needsApproval: fresh };
    }
    for (const a of record) recordApproval(a.root, a.id, a.hash, "user");
    this.broadcast(this.modeMessage());
    return this.modeResult();
  }

  async switchMode(patch: ModePatch): Promise<ChatModeResult & Partial<ProjectModeApprovalNeeded>> {
    const approvedNow: string[] = [];
    try {
      const result = await this.switchModeNow(patch, approvedNow);
      return { ...result, ...(approvedNow.length > 0 ? { approvedNow } : {}) };
    } catch (err) {
      // An approval holds in every chat from the moment it is stored, whatever refuses the switch after it.
      if (err instanceof ModeRefusedError && approvedNow.length > 0) err.approvedNow = approvedNow;
      throw err;
    }
  }

  /** `approvedNow` gets each mode an extension brings as its approval is stored. */
  private async switchModeNow(patch: ModePatch, approvedNow: string[]): Promise<ChatModeResult & Partial<ProjectModeApprovalNeeded>> {
    if (this.overseer) throw new ModeRefusedError();
    const refused = this.specialRefuses("mode");
    if (refused) throw new ModeRefusedError(refused);
    // Project modes (§chat.mode-menu/project-modes): every turn-on checked, and its approval stored, before
    // anything switches; one needing the user's approval switches nothing.
    let offered: ReadonlyMap<string, string> | undefined;
    if (patch.projectModes !== undefined) {
      const listing = this.projectListing();
      const check = checkProjectSwitch(listing, this.projectOnShown().map((r) => r.id), patch.projectModes, patch.approve ?? [], patch.approvedBy === "overseer", isApproved, patch.shown);
      if ("error" in check) throw new ModeRefusedError(check.error);
      if ("needsApproval" in check) {
        return { ...this.modeResult(), error: approvalNeededText(check), needsApproval: check.needsApproval };
      }
      // Only the operator's own page records `user`, and only when the route says so: anything else is a caller's
      // (fail closed). Hooks run on `user` alone.
      for (const a of check.record) {
        recordApproval(a.root, a.id, a.hash, patch.approvedBy ?? "caller");
        if (a.root.startsWith(EXTENSION_KEY_PREFIX)) approvedNow.push(a.id);
      }
      offered = check.offered;
    }
    // Memory runs in an ordinary chat's runtime (§chat.memory/where): a special loadout has no engine.
    if (!this.memoryOffered() && (patch.memory || (patch.minorModes?.includes("memory") && !this.modeState.minorModes.includes("memory"))))
      throw new ModeRefusedError("Memory can't be turned on in this chat.");
    if (patch.memory) this.writeMemoryChoice(patch.memory);
    const wasOn = this.modeState.minorModes.includes("memory");
    const notOn: string[] = [];
    if (patch.mode !== undefined || patch.minorModes !== undefined || patch.projectModes !== undefined) await this.applyMode(mergeMode(this.modeState, patch), patch.projectModes, { offered, refused: notOn });
    else this.broadcast(this.modeMessage());
    const isOn = this.modeState.minorModes.includes("memory");
    if (isOn && !wasOn) this.memory.turnedOn();
    else if (isOn !== wasOn) this.memory.changed();
    // The rest of the switch is in, and the pages have it; the one that asked is told why this one isn't.
    if (notOn.length > 0) throw new ModeRefusedError(notOn.join(" "));
    return this.modeResult();
  }

  /** This chat's memory (§chat/memory): its choice, engine and status. */
  private memoryRef: ChatMemory | undefined;
  get memory(): ChatMemory {
    this.memoryRef ??= new ChatMemory({
      sessionId: () => this.harness.id,
      cwd: () => this.harness.cwd || undefined,
      branch: () => this.harness.branch(),
      // An overseer (the Overseer, a project overseer) has no mode entry: its switch and type are its own
      // overseer.json's, on by default; the size is Settings' for the type (§chat.memory/overseer).
      record: () => {
        const o = this.overseerMemory();
        return o ? { v: 1, type: o.type } : (this.harness.state.branch().latest(MEMORY)?.data ?? null);
      },
      on: () => this.overseerMemory()?.on ?? this.modeState.minorModes.includes("memory"),
      send: (msg) => this.broadcast(msg),
    });
    return this.memoryRef;
  }

  /** An overseer's own memory switch in force, or undefined for every other chat (its memory is its mode's). */
  private overseerMemory(): OverseerMemoryInForce | undefined {
    if (this.overseer) return overseerMemoryNow(undefined);
    if ((this.special === "project-overseer" || this.special === "project-assistant") && this.specialSpec?.memory && this.specialSpec.memorySettings) return overseerMemoryNow(this.specialSpec.memorySettings);
    return undefined;
  }

  /** What the memory extension asks this chat (server/harness/pi/memory.ts). */
  memoryHost(): MemoryHost {
    return this.memory;
  }

  /** Whether this chat's mode menu offers memory: an ordinary chat whose runtime has the engine (never the
      Overseer, whose switch is its own, nor a session that refuses mode switches). */
  memoryOffered(): boolean {
    return !this.overseer && !this.specialRefuses("mode") && this.memoryAvailable();
  }

  /** Whether this runtime has the memory engine (its recall tools are registered). */
  memoryAvailable(): boolean {
    try {
      return MEMORY_TOOLS.every((t) => this.harness.registeredTools().includes(t));
    } catch {
      return false;
    }
  }

  /**
   * Write this chat's memory type (§chat.memory/choice): a `sova-memory` record on its branch. Kept while
   * memory is off. Refused where a mode switch would be. No size: every chat uses Settings' for its type.
   */
  writeMemoryChoice(patch: { type?: "uniichat" | "zoomable" }): void {
    if (this.disposed || this.foreignWrite || this.hasForeignWrites()) throw new ModeRefusedError("This chat can't be written now.");
    assertNotLive(this.path);
    if (!patch.type) return;
    const prev = this.harness.state.branch().latest(MEMORY)?.data;
    if (prev && prev.type === patch.type) return;
    this.flushDeferredAppends();
    this.harness.state.append(MEMORY, { v: 1, type: patch.type, ...(prev?.on !== undefined ? { on: prev.on } : {}) });
    markOwned(this.path);
  }

  /** An overseer's runtime opened (its kind now set): its recall tools follow its switch, and with memory on the
      engine syncs with the branch, preparing a conversation whose memory was never built. */
  memoryOpened(): void {
    if (this.disposed || !this.memoryAvailable()) return;
    this.syncMemoryTools();
    if (!this.memory.choice().on) return;
    try {
      this.memory.engine().sync(this.harness.branch());
    } catch (err) {
      console.warn(`[memory] sync at open failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** The Overseer's switch moved (server/memory/routes.ts): its tools follow between runs. */
  memorySwitched(): void {
    this.syncMemoryTools();
  }

  /** Between runs, the recall tools follow memory's switch at once (mid-run the run keeps its tools). */
  private syncMemoryTools(): void {
    if (this.disposed || this.harness.isRunning() || !this.memoryAvailable()) return;
    const want = this.memory.choice().on;
    const current = this.harness.activeTools();
    const has = current.some((t) => MEMORY_TOOLS.includes(t));
    if (want && !MEMORY_TOOLS.every((t) => current.includes(t))) this.harness.setActiveTools([...current.filter((t) => !MEMORY_TOOLS.includes(t)), ...MEMORY_TOOLS]);
    else if (!want && has) this.harness.setActiveTools(current.filter((t) => !MEMORY_TOOLS.includes(t)));
  }

  /**
   * POST /api/mode?path= { saveDefault: true }: make THIS chat's mode, strict flag and minor modes
   * the default new sessions start from (~/.pi/agent/mode.json) — the same three fields `/mode
   * default` writes in the TUI (defaultPatchOf). The write re-reads the file first, so shortcuts and
   * anything else in it are kept. The file as written comes back, so the caller can say what is now
   * the default without a second read.
   *
   * It switches nothing NOW: this chat keeps its mode and no open chat hears about it. The default
   * is read at each session_start, so it moves new sessions from their next start — and, like any
   * write of the default, a session that has never switched (no mode entry on its branch) follows
   * it too from its next start or reopen. "Unchanged" is true now, not forever.
   */
  subagentProfileInfo() {
    return subagentProfilesInfo(restorePick(this.extensionBranch()));
  }

  /** This chat's own subagent pick on its branch (an id or "off"), or undefined: it follows the device default. */
  get subagentPick(): string | undefined {
    return restorePick(this.extensionBranch());
  }

  /** Why switchSubagentProfile would refuse right now (short of an unknown id), or null: a profile
      pick checks this before it writes anything. */
  subagentSwitchRefusal(): string | null {
    if (this.disposed || this.overseer || this.specialRefuses("mode") || this.hasForeignWrites()) return "This session's subagent profile can't be switched here.";
    if (!this.hasModeOwner()) return "Modes aren't available in this chat.";
    return null;
  }

  async switchSubagentProfile(id: unknown) {
    if (this.disposed || this.overseer || this.specialRefuses("mode") || this.hasForeignWrites()) throw new ModeRefusedError();
    assertNotLive(this.path);
    const profile = requireSubagentProfile(id);
    if (!this.hasModeOwner()) throw new ModeRefusedError("Modes aren't available in this chat.");
    this.flushDeferredAppends();
    const entry = pickEntryFor(this.extensionBranch(), profile);
    // Only the helpers move (§chat.subagent-profiles/overseer): a chat on a full profile keeps its name; one on
    // helpers alone is named by the helpers it runs, so its label follows.
    if (entry) this.harness.state.append(SUBAGENT_PROFILE, entry.data);
    markOwned(this.path);
    if (entry) this.broadcastChatProfile();
    return { ...this.subagentProfileInfo(), applies: this.harness.isRunning() ? "after-turn" as const : "now" as const };
  }

  /** A profile switch held until the running reply ends (§chat.profiles/switch); null with none. */
  private pendingSwitch: ProfileSwitchTarget | null = null;
  /** The newest switch's outcome, until the chat's next turn starts: the thread's line above the composer. */
  private switchOutcome: Pick<ChatProfileState, "applied" | "failed"> = {};

  /**
   * Which joined profile this chat is on: the full profile it started on or switched to (the newer of the switch's
   * hidden entry and the profile entry it started with), else the helpers in effect: its pick, else this
   * computer's default. Never Off, except for a chat whose helpers can't be named (no modes here, or a library
   * that can't be read), which shows no picker.
   */
  chatProfileOn(): { id: string; key?: string; name: string; model?: string; thinking?: string; libraryId?: string } {
    const named = this.profileOnBranch();
    if (named) return named;
    if (!this.hasModeOwner()) return OFF_ON;
    const info = this.subagentProfileInfo();
    const id = info.current.id;
    if (id === null || id === "off") return OFF_ON;
    const key = isBuiltinProfileId(id) && !info.settings.profiles.some((p) => p.id === id) ? `sova:${id}` : `library:${id}`;
    return { id, key, name: info.current.name, libraryId: id };
  }

  /** The full profile the branch names: the newest of a switch's hidden entry and the profile entry the chat started
      with; undefined when the newest names no full profile (none, a pick of no profile, helpers alone, an older Off). */
  private profileOnBranch(): { id: string; key?: string; name: string; model?: string; thinking?: string } | undefined {
    const view = this.harness.state.branch();
    const named = view.latest(CHAT_PROFILE);
    const started = view.latest(PROFILE);
    if (!named && !started) return undefined;
    // The newer of the two on the branch wins (a pick on the empty screen after a switch, or the reverse).
    const at = new Map(this.harness.branch().map((e, i) => [e.id, i]));
    const pos = (r: { id: EntryId | null } | null) => (r?.id ? (at.get(r.id) ?? -1) : -1);
    if (named && (!started || pos(named) >= pos(started))) {
      const d = named.data;
      if (d.id === "off" || d.key === "sova:default" || d.key?.startsWith("library:")) return undefined;
      return { id: d.id, ...(d.key ? { key: d.key } : {}), name: d.name, ...(d.model ? { model: d.model } : {}), ...(d.thinking ? { thinking: d.thinking } : {}) };
    }
    const p = started!.data.profile;
    if (!p) return undefined; // a pick of no profile: the helpers in effect name it
    return { id: p.id, key: keyOf(p), name: p.label, ...(p.model ? { model: p.model } : {}), ...(p.thinking ? { thinking: p.thinking } : {}) };
  }

  /** What the menu, the thread's line and the limit row read (the `chat_profile` message). */
  chatProfileState(): ChatProfileState {
    const on = this.chatProfileOn();
    const model = this.harness.model()?.ref;
    const helpers = this.hasModeOwner() ? this.subagentProfileInfo().current.id : null;
    const p = this.pendingSwitch;
    return {
      current: {
        id: on.id,
        ...(on.key ? { key: on.key } : {}),
        name: on.name,
        edited: !!on.model && !!model && model !== on.model,
        ...(model ? { model } : {}),
        ...(on.model ? { profileModel: on.model } : {}),
        ...("libraryId" in on && on.libraryId ? { libraryId: on.libraryId } : {}),
        ...(helpers && helpers !== "off" ? { helpers } : {}),
      },
      ...(p ? { pending: { id: p.id, ...(p.key ? { key: p.key } : {}), name: p.name, helpers: p.helpers, setsModel: !!p.model } } : {}),
      ...this.switchOutcome,
    };
  }

  private broadcastChatProfile(): void {
    if (!this.disposed) this.broadcast({ type: "chat_profile", state: this.chatProfileState() });
  }

  /** Why this chat can't take a profile switch at all, or null (the same refusals as a mode switch). */
  private profileSwitchRefusal(): string | null {
    if (this.disposed || this.overseer || this.specialRefuses("mode") || this.hasForeignWrites()) return "This chat can't switch profiles.";
    try {
      assertNotLive(this.path);
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
    if (!this.hasModeOwner()) return "Modes aren't available in this chat.";
    return null;
  }

  /**
   * Check a switch as a composer pick is checked, writing nothing: the model is one here, Settings → Models
   * allows it and this computer has credentials for it; the effort is a level; the helpers are in this
   * computer's library. Answers the model to set (undefined: the chat keeps its own), or why not.
   */
  private async checkProfileSwitch(t: ProfileSwitchTarget): Promise<{ ok: true; model?: HarnessModel } | { ok: false; status: 400 | 409; error: string }> {
    const refused = this.profileSwitchRefusal();
    if (refused) return { ok: false, status: 409, error: refused };
    if (t.thinking !== undefined && !THINKING_LEVELS.includes(t.thinking)) return { ok: false, status: 400, error: `"${t.thinking}" isn't an effort level.` };
    try {
      // A profile with no helpers of its own takes the default's: the library must answer for that too (with no default
      // helpers at all, "off", there is none to check).
      const helpers = t.subagents ?? this.subagentProfileInfo().default;
      if (helpers !== "off") requireSubagentProfile(helpers);
    } catch (err) {
      return { ok: false, status: 400, error: err instanceof Error ? err.message : String(err) };
    }
    if (!t.model) return { ok: true };
    // A built-in profile's own chat model runs as this Claude Code can run it (Opus 5.5 where it lacks Opus 5.6).
    const ref = shippedChatModel(t.model);
    const denial = modelDenial(readModelPolicy(), ref);
    if (denial) return { ok: false, status: 400, error: denial };
    const found = await this.harness.findModel(ref).catch(() => null);
    if (!found?.ok) return { ok: false, status: 400, error: `No credentials here for ${fireworksModelName(t.model) ?? shortModel(t.model)}.` };
    // The lookup was async: a TUI or another writer may have appeared meanwhile.
    const again = this.profileSwitchRefusal();
    if (again) return { ok: false, status: 409, error: again };
    return { ok: true, model: found.model };
  }

  /**
   * Switch this chat's whole Models part to a profile (§chat.profiles/switch): the chat's own model and
   * effort where the profile sets them, its helper pick and the alignment settings that ride on it, never
   * its tools or modes. Checked first, writing nothing on a refusal. Idle: applied at once. While a reply
   * runs or the chat compacts: held, and applied (checked again) when that ends; Cancel Switch drops it. The model is set
   * only between turns, never mid-turn (setModel's own rule).
   */
  async switchProfile(t: ProfileSwitchTarget): Promise<({ ok: true } & ProfileSwitchResult) | { ok: false; status: 400 | 409; error: string }> {
    const checked = await this.checkProfileSwitch(t);
    if (!checked.ok) return checked;
    // Back to the profile it is on, unedited: nothing to wait for, and no line, busy or not. A different
    // switch that was waiting is dropped: the chat stays as it is.
    if (this.switchChangesNothing(t)) {
      if (this.pendingSwitch) {
        this.pendingSwitch = null;
        this.broadcastChatProfile();
      }
      return { ok: true, applies: "now", state: this.chatProfileState() };
    }
    if (this.harness.isRunning() || this.isCompacting()) {
      this.pendingSwitch = t;
      this.switchOutcome = {};
      this.broadcastChatProfile();
      return { ok: true, applies: "after-turn", state: this.chatProfileState() };
    }
    this.pendingSwitch = null;
    const done = await this.applyProfileSwitch(t, checked.model);
    if (!done.ok) return done;
    return { ok: true, applies: "now", state: this.chatProfileState() };
  }

  /** Cancel Switch: drop the switch waiting for the reply; nothing changes. */
  cancelProfileSwitch(): { cancelled: boolean; state: ChatProfileState } {
    const cancelled = this.pendingSwitch !== null;
    this.pendingSwitch = null;
    if (cancelled) this.broadcastChatProfile();
    return { cancelled, state: this.chatProfileState() };
  }

  /**
   * Write the switch, all of it, between turns: model, effort, helper pick, then the hidden entry naming
   * the profile. The model goes first: if pi refuses it, nothing else was written.
   */
  /** The helper pick a switch writes: its own helpers; without any, the default's, pinned only when the chat
      already has a pick (a pick can't be cleared); a chat with none keeps following the default. With no default
      helpers at all (nothing chosen, no account connected: "off"), nothing to pin. */
  private switchPickOf(t: ProfileSwitchTarget): string | undefined {
    if (t.subagents) return t.subagents;
    const def = this.subagentPick !== undefined ? this.subagentProfileInfo().default : undefined;
    return def === "off" ? undefined : def;
  }

  /** The chat's own profile again, unedited, with the helpers it already has: a switch that changes nothing. */
  private switchChangesNothing(t: ProfileSwitchTarget): boolean {
    const on = this.chatProfileOn();
    const ref = this.harness.model()?.ref;
    const edited = !!on.model && !!ref && ref !== on.model;
    const pick = this.switchPickOf(t);
    // Helpers it already runs: its own pick, or the default's it follows (pinning them would change nothing now).
    const samePick = pick === undefined || pick === this.subagentPick || (this.subagentPick === undefined && pick === this.subagentProfileInfo().current.id);
    // On it by its helpers alone (no switch or start named it whole: a chat made while no default was chosen): its
    // model and effort are still the chat's own, so a target that sets others changes them.
    const helpersOnly = on.libraryId !== undefined && on.model === undefined;
    const ownModels = helpersOnly && ((!!t.model && shippedChatModel(t.model) !== ref) || (!!t.thinking && t.thinking !== this.harness.thinking()));
    return on.id === t.id && !edited && samePick && !ownModels;
  }

  private async applyProfileSwitch(t: ProfileSwitchTarget, model: HarnessModel | undefined): Promise<{ ok: true } | { ok: false; status: 409; error: string }> {
    if (this.harness.isRunning()) return { ok: false, status: 409, error: "A reply started; try again when it ends." };
    const on = this.chatProfileOn();
    const was = { model: this.harness.model(), thinking: this.harness.thinking() };
    const pick = this.switchPickOf(t);
    // The same profile again while it isn't edited changes nothing, and says nothing.
    if (this.switchChangesNothing(t)) return { ok: true };
    this.flushDeferredAppends();
    try {
      if (model && model.ref !== was.model?.ref) await this.harness.setModel(model);
      if (t.thinking && t.thinking !== this.harness.thinking()) this.harness.setThinking(t.thinking);
      const entry = pick !== undefined ? pickEntryFor(this.extensionBranch(), pick) : null;
      if (entry) this.harness.state.append(SUBAGENT_PROFILE, entry.data);
      // The model it set the chat to (a built-in's runs as this Claude Code can run it), so the chat isn't "edited".
      const named: ChatProfileEntryData = { v: 1, id: t.id, ...(t.key ? { key: t.key } : {}), name: t.name, ...(t.model ? { model: shippedChatModel(t.model) } : {}), ...(t.thinking ? { thinking: t.thinking } : {}) };
      this.harness.state.append(CHAT_PROFILE, named);
    } catch (err) {
      // All or nothing: never the new model with the old helpers. Put the model and effort back.
      try {
        if (was.model && this.harness.model()?.ref !== was.model.ref) {
          const back = await this.harness.findModel(was.model.ref);
          if (back.ok) await this.harness.setModel(back.model);
        }
        if (this.harness.thinking() !== was.thinking) this.harness.setThinking(was.thinking);
      } catch (back) {
        console.error("[chat] a failed profile switch couldn't put the model back", back);
      }
      this.broadcast({ type: "model", model: this.harness.model()?.ref ?? "" });
      this.broadcast({ type: "thinking", level: this.harness.thinking() });
      return { ok: false, status: 409, error: err instanceof Error ? err.message : String(err) };
    }
    markOwned(this.path);
    this.broadcast({ type: "model", model: this.harness.model()?.ref ?? "" });
    this.broadcast({ type: "thinking", level: this.harness.thinking() });
    this.switchOutcome = { applied: { id: t.id, name: t.name, at: Date.now() } };
    this.broadcastChatProfile();
    return { ok: true };
  }

  /** At a reply's or a compaction's end: settle the held switch, if any (it checks and waits itself). */
  private settleHeldSwitch(): void {
    if (this.pendingSwitch) void this.settleProfileSwitch().catch((err) => console.error("[chat] held profile switch failed", err));
  }

  /** At a reply's or a compaction's end: the held switch, checked again, then applied whole or not at all.
      While either still runs it keeps waiting; the next end settles it. */
  private async settleProfileSwitch(): Promise<void> {
    const t = this.pendingSwitch;
    if (!t || this.disposed || this.harness.isRunning() || this.isCompacting()) return;
    const checked = await this.checkProfileSwitch(t);
    if (this.pendingSwitch !== t) return; // cancelled or replaced meanwhile
    if (this.harness.isRunning() || this.isCompacting()) return; // a new reply or compaction started: it waits for that one's end
    this.pendingSwitch = null;
    const done = checked.ok ? await this.applyProfileSwitch(t, checked.model) : checked;
    if (!done.ok) {
      this.switchOutcome = { failed: { id: t.id, name: t.name, reason: done.error } };
      this.broadcastChatProfile();
    }
  }

  async saveModeDefault(): Promise<ModeInfo> {
    if (this.overseer) throw new ModeRefusedError();
    const refused = this.specialRefuses("mode");
    if (refused) throw new ModeRefusedError(refused);
    const profile = this.subagentProfileInfo().current.id;
    if (profile === null) throw new ModeRefusedError("Fix the subagent profiles file before saving the default.");
    // Two files, no transaction: the profile default first, then the mode. If the second write
    // fails, say plainly that the first one already happened.
    try {
      saveSubagentProfileDefault(profile);
    } catch (err) {
      throw new ModeRefusedError(`The subagent profile default was not saved, and the mode default was not touched: ${err instanceof Error ? err.message : String(err)}`);
    }
    try {
      const memory = this.memoryOffered() ? this.memory.choiceNow() : undefined;
      if (memory) saveDefaultMemoryType(memory.type);
      return modeInfo(writeMode(defaultPatchOf(this.modeState)), memory);
    } catch (err) {
      throw new ModeRefusedError(`The subagent profile default "${profile}" WAS saved, but the mode default was not: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * Make this runtime follow `state` from its next prompt (modeApplyPlan), and make it this
   * chat's mode. Sova's engine is called directly, never through prompt(), so no command text can
   * reach the model; it appends the marker entry this session later restores from. Resolves once
   * the switch is in the engine's memory; the delegate routing probe it then starts isn't awaited.
   * Returns the plan that ran ("command" = the engine took it, "skip" = a foreign writer got it, "unsupported" =
   * no modes in this chat: no engine handle), so callers can decide what else to do.
   */
  async applyMode(state: ModeState, projectModes?: readonly string[], turningOn: { offered?: ReadonlyMap<string, string>; refused: string[] } = { refused: [] }): Promise<"skip" | "unsupported" | "command"> {
    if (this.disposed) return "skip"; // a disposed runtime took nothing
    const streaming = this.harness.isRunning();
    let live = false;
    try {
      assertNotLive(this.path);
    } catch {
      live = true;
    }
    const plan = modeApplyPlan({
      foreign: live || this.hasForeignWrites(),
      hasModeOwner: this.hasModeOwner(),
      pristine: this.isPristine(),
      streaming,
    });
    let applies = appliesAfter(plan, streaming);
    if (plan === "command") {
      // Sova's engine, called directly with a command context (createCommandContext, the context the SDK's own
      // extension-command path gives a handler; internal-ish API: re-check on SDK upgrades), never through a command.
      const ctx = this.harness.commandContext();
      const handle = this.modesHandle!;
      const minor = async (m: (typeof MINOR_MODES)[number], on: boolean) => handle.setMinor(m, on, ctx);
      // Only the version the switch was checked for is turned on; why one wasn't is the caller's to say.
      const project = async (id: string, on: boolean) => {
        const refused = handle.setProject(id, on, ctx, turningOn.offered?.get(id));
        if (refused) turningOn.refused.push(refused);
      };
      const major = (mode: ModeState["mode"]) => handle.setMode(mode, ctx);
      this.flushDeferredAppends(); // open-time entries go before the extension's mode marker
      try {
        // memory is web-only: the extension takes it on only while this switch is being applied (permit.ts).
        const web = state.minorModes.includes("memory") && this.memoryAvailable() ? (["memory"] as const) : [];
        const memoryWasOn = this.modeState.minorModes.includes("memory");
        await withWebMinors(this.harness.id, web, async () => {
          for (const m of MINOR_MODES) {
            const on = state.minorModes.includes(m);
            if (m === "memory" && !on && !memoryWasOn) continue; // nothing to turn off
            await minor(m, on);
          }
        });
        // Project modes (§chat.mode-menu/project-modes), always by their prefixed name: off first, then each
        // new one on in the order asked. A turn-on the extension refuses leaves it off; the menu reads the
        // on set back from the branch (projectOn), never from what was asked.
        if (projectModes !== undefined) {
          // One withheld with its extension isn't in the page's set, and no switch there turns it off.
          const was = this.projectOnShown().map((r) => r.id);
          for (const id of was) if (!projectModes.includes(id)) await project(id, false);
          for (const id of projectModes) if (!was.includes(id)) await project(id, true);
        }
        // Not awaited: after switching, setMode awaits the delegate routing probe (up to 15s).
        withWebMode(this.harness.id, state.mode, () => major(state.mode)).catch((err) => {
          console.error("[chat] mode switch failed", err);
          if (this.disposed) return;
          this.modeApplies = "new-chats";
          this.broadcast(this.modeMessage());
        });
      } catch (err) {
        console.error("[chat] mode switch failed", err);
        applies = "new-chats";
      }
      if (!this.foreignWrite) markOwned(this.path); // the marker entry is our write
      // The runtime took it: this is now this chat's mode (memory only where the engine runs: the extension refused it otherwise).
      this.modeState = state.minorModes.includes("memory") && !this.memoryAvailable() ? { ...state, minorModes: state.minorModes.filter((m) => m !== "memory") } : state;
      this.syncVisCheckTool();
      this.syncMemoryTools();
    }
    this.modeApplies = applies;
    this.broadcast(this.modeMessage());
    return plan;
  }

  /**
   * Between runs, vis_check follows this chat's vis mode at once, as the mode extension's vis_guide does
   * (§chat.mode-menu/minor-toggle-keeps-prompt): called after the engine took both switches and modeState took the
   * new state, so a major switch's restored tool set (leaving strict delegate puts back a snapshot that never
   * saw vis_check change) is corrected too. Never from a MODE_STATE_EVENT listener, which fires inside the
   * handler while visOn still reads the old state. Mid-run the run keeps its tools; the vis-check
   * extension syncs when it settles.
   */
  private syncVisCheckTool(): void {
    if (this.disposed || this.harness.isRunning()) return;
    const registered = this.harness.registeredTools();
    const names = [VIS_CHECK_TOOL, ...TOUR_TOOLS, ...DESIGN_TOOLS].filter(n => registered.includes(n));
    const wanted = names.filter(n => n === VIS_CHECK_TOOL ? this.visToolsOn() : this.modeState.minorModes.includes("vis"));
    const current = this.harness.activeTools();
    const next = [...current.filter(n => !names.includes(n) || wanted.includes(n)), ...wanted.filter(n => !current.includes(n))];
    if (next.length !== current.length) this.harness.setActiveTools(next);
  }

  /**
   * Pin this chat to its current mode: append the extension's own `mode` entry (pinEntryFor) when
   * the branch's newest snapshot differs, so the session keeps this mode on every reopen whatever
   * mode.json says later — the extension itself appends only on a change, never for a mode equal
   * to the default. Call it after applyMode returned "command". False when this chat can't be
   * written (disposed, a foreign writer, live in a terminal).
   */
  pinMode(): boolean {
    if (this.disposed || this.foreignWrite || this.hasForeignWrites()) return false;
    try {
      assertNotLive(this.path);
    } catch {
      return false;
    }
    const pin = pinEntryFor(this.extensionBranch(), this.modeState);
    if (!pin) return true;
    this.flushDeferredAppends(); // open-time entries go before the mode entry, as in applyMode
    this.harness.state.append(MODE, pin.data);
    markOwned(this.path);
    return true;
  }

  /**
   * The claude-code extension's own /claude-login command in this runtime (its provider registers
   * it; the source is the extension's entry), or undefined (not loaded, a name clash). Checked by
   * source, like modeCommand.
   */
  private claudeLoginCommand() {
    return this.harness.command("claude-login");
  }

  /** This chat's Claude login with its waiting pick, as every tab is told it. */
  loginMessage(): ChatServerMessage {
    const msg = claudeLoginMessage(this.harness.branch(), undefined, { pending: this.loginPending, pulling: this.loginPick.pulling, cwd: this.harness.cwd || undefined });
    this.noteLogin(msg.login);
    return msg;
  }

  /** The `claude_login` message every hello is followed by (claudeLoginAfterHello). */
  private loginAfterHello(): ChatServerMessage {
    const msg = claudeLoginAfterHello(this.harness.branch(), undefined, { pending: this.loginPending, pulling: this.loginPick.pulling, cwd: this.harness.cwd || undefined }); // the branch's newest entry
    this.noteLogin(msg.login);
    return msg;
  }

  /**
   * `set_claude_login` (§app.claude-logins/switch-login): move this chat to a Claude login now, or,
   * while a reply runs, when it ends (§app.claude-logins/switch-queue). `null` cancels a waiting
   * pick; picking the chat's own login cancels one too. The write guards are a model change's.
   */
  setClaudeLogin(login: string | null): void {
    assertNotLive(this.path);
    this.assertNoForeignWrites();
    const shown = chatClaudeLogin(this.harness.branch(), undefined, { cwd: this.harness.cwd || undefined });
    const current = shown?.id;
    if (login !== null && login !== current) {
      if (!/^(default|l-[0-9a-f]{8})$/.test(login)) throw new Error("There's no such Claude login.");
      // A login reserved for another group, or anything not reserved for this chat's (§app.claude-logins/reserved-chats).
      const reserved = shown?.reserved?.[login] ? loginReservationRefusal(login) : undefined;
      if (reserved) throw new Error(reserved);
      if (!(this.harness.model()?.ref ?? "").startsWith("claude-code-cli/")) throw new Error("This chat isn't on a Claude Code model.");
      if (!this.claudeLoginCommand()) throw new Error("This chat's runtime has no /claude-login command. Turn on Claude Code models, then reopen the chat.");
    }
    const busy = this.harness.isRunning() || this.isCompacting() || !!this.starting;
    // A login another device holds is asked of it (§app.claude-logins/switch-login); one that can't be says why.
    let outcome: ReturnType<typeof chooseLogin>;
    try {
      outcome = chooseLogin(this.loginPick, this.loginPool, login === null ? null : { id: login, name: loginName(login) }, current, busy);
    } catch (err) {
      if (!this.loginPick.pulling) this.stopPullWatch();
      this.broadcast(this.loginMessage()); // a pull the refused pick replaced is gone
      throw err;
    }
    if (this.loginPick.pulling) this.startPullWatch();
    else this.stopPullWatch();
    if (outcome === "cancelled" || outcome === "queued" || outcome === "pulling") this.broadcast(this.loginMessage());
    if (outcome === "apply") void this.applyLoginPick();
  }

  /** This chat's view of the pool for its pulls (tests put their own). */
  loginPool: LoginPool = hostLoginPool;
  private pullTimer?: ReturnType<typeof setInterval>;
  private startPullWatch(): void {
    if (this.pullTimer) return;
    this.pullTimer = setInterval(() => this.checkPull(), PULL_POLL_MS);
    this.pullTimer.unref?.();
  }
  private stopPullWatch(): void {
    if (this.pullTimer) clearInterval(this.pullTimer);
    this.pullTimer = undefined;
  }

  /**
   * A pull under way, checked every PULL_POLL_MS (§app.claude-logins/switch-queue): once the login
   * is here it becomes the waiting pick, applied now when idle, else when the reply ends; a failure
   * drops it, leaves the chat on its login and says why in the banner.
   */
  checkPull(now = Date.now()): void {
    if (this.disposed) return this.stopPullWatch();
    const outcome = pullStep(this.loginPick, this.loginPool, now);
    if (!this.loginPick.pulling) this.stopPullWatch();
    if (outcome === null) return;
    if (outcome !== "arrived") this.broadcast({ type: "error", code: "internal", message: `${LOGIN_UNCHANGED} ${outcome.failed}.` });
    if (outcome === "arrived" && !(this.harness.isRunning() || this.isCompacting() || !!this.starting)) void this.applyLoginPick();
    else this.broadcast(this.loginMessage());
  }

  /**
   * Apply the waiting pick through the extension's /claude-login handler, called directly (never
   * through prompt()). The web queue holds while it lands, so no turn starts on the
   * old login in between; a refusal drops the pick and says why.
   */
  private async applyLoginPick(): Promise<void> {
    if (this.disposed) return;
    const pick = this.loginPick.start();
    if (!pick) return;
    const cmd = this.claudeLoginCommand();
    this.broadcast(this.loginMessage()); // the label shows the pick while it lands (a borrow)
    let failure: string | null = null;
    try {
      if (!cmd) throw new Error("This chat's runtime has no /claude-login command.");
      assertNotLive(this.path);
      this.assertNoForeignWrites();
      this.flushDeferredAppends(); // open-time entries go before the claude-login entry
      await cmd.handler(pick.id, this.harness.commandContext());
      if (!this.foreignWrite) markOwned(this.path); // the claude-login entry is our write
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
    } finally {
      this.loginPick.done(pick);
    }
    if (this.disposed) return;
    if (failure) this.broadcast({ type: "error", code: "internal", message: `${LOGIN_UNCHANGED} ${failure.replace(/\.$/, "")}.` });
    this.broadcast(this.loginMessage());
    // Whatever was sent meanwhile goes now, on the new login.
    this.queue.onSdkEvent();
    this.wakeQueuedRun();
  }

  /**
   * A note for the session's model, shown in the chat, that starts no turn (a project coding
   * session started with no prompt gets its worktree paragraph this way). pi appends it to the file
   * at once while idle, and it is context from the next turn on. False when this runtime may not
   * write (a foreign writer, the TUI) or is mid-turn.
   */
  async appendNote(customType: string, text: string, details?: unknown): Promise<boolean> {
    if (this.disposed || this.foreignWrite || this.hasForeignWrites() || this.harness.isRunning()) return false;
    try {
      assertNotLive(this.path);
    } catch {
      return false;
    }
    this.flushDeferredAppends(); // open-time entries go first, as in pinMode
    await this.harness.appendNote(customType, text, details);
    markOwned(this.path);
    return true;
  }

  /**
   * A hidden note for the run in progress, which a message queued behind it joins with no turn-start hook of its own: the
   * run's next step reads the note first. False when no run is in progress (the next turn's own note hook tells the chat) or
   * this runtime may not write. `begun`: false too while the turn's own note may still be being made, for a note that would
   * give the same.
   */
  async noteIntoRun(customType: string, text: string, begun = false): Promise<boolean> {
    if (begun && !this.runBegan) return false;
    if (this.disposed || this.foreignWrite || this.hasForeignWrites() || this.isCompacting() || !(this.harness.isRunning() || this.starting)) return false;
    try {
      assertNotLive(this.path);
    } catch {
      return false;
    }
    await this.harness.noteIntoRun(customType, text);
    return true;
  }

  /** The sandbox extension's /sandbox command in this runtime (server/sandbox-state.ts). */
  private sandboxCommand() {
    return this.harness.command("sandbox");
  }

  /** This chat's sandbox now (§chat.sandbox/states), or null when its runtime has no sandbox extension. */
  sandboxInfo(): SandboxInfo | null {
    return this.sandboxCommand() ? sandboxInfo(this.harness.branch()) : null;
  }

  /** This chat's "sandbox" message, only when the extension is loaded: without it, nothing is sent
      (and the list's `chat` says null). */
  private sendSandbox(send: (msg: ChatServerMessage) => void): void {
    if (!this.sandboxCommand()) return this.noteSandbox(null);
    const msg = sandboxMessage(this.harness.branch());
    this.noteSandboxMessage(msg);
    send(msg);
  }

  private noteSandboxMessage(msg: ChatServerMessage): void {
    if (msg.type !== "sandbox") return;
    const { type: _type, ...sandbox } = msg;
    this.noteSandbox(sandbox);
  }

  private get sandboxHost(): SandboxHost {
    return {
      command: () => this.sandboxCommand(),
      foreign: () => {
        try {
          assertNotLive(this.path);
        } catch {
          return true;
        }
        return this.disposed || this.hasForeignWrites();
      },
      commandContext: () => this.harness.commandContext(),
      beforeCommand: () => this.flushDeferredAppends(), // open-time entries go before the extension's
      afterCommand: () => {
        if (!this.foreignWrite) markOwned(this.path); // the extension's entry is our write
      },
      branch: () => this.harness.branch(),
      broadcast: (msg) => {
        this.noteSandboxMessage(msg);
        this.broadcast(msg);
      },
    };
  }

  /** POST /api/workers/resume: start one restored worker again, idle (server/worker-resume.ts).
      The fresh worker snapshot is pushed at once, so clients don't wait for the next poll. */
  async resumeWorker(id: string): Promise<ResumeOutcome> {
    if (this.disposed) return { ok: false, status: 404, error: "That session isn't open on this server; open the chat first." };
    const outcome = await resumeWorker(
      {
        command: () => this.harness.command("agent-resume"),
        foreign: () => this.sandboxHost.foreign(),
        commandContext: () => this.harness.commandContext(),
        beforeCommand: () => this.flushDeferredAppends(),
        afterCommand: () => {
          if (!this.foreignWrite) markOwned(this.path); // the extension's registry entry is our write
        },
      },
      id,
    );
    this.pushWorkers();
    return outcome;
  }

  /** This runtime's current record of one worker, from its own live record. */
  workerInfo(id: string): WorkerInfo | null {
    const rec = readOwnLiveRecords().get(this.path);
    return decodeWorkers(rec?.rec?.presence, true).find((w) => w.id === id) ?? null;
  }

  /** POST /api/sandbox?path=: set this chat's sandbox state from its next tool call (applySandbox). */
  applySandbox(state: SandboxState): Promise<SandboxApplyResult> {
    return applySandbox(this.sandboxHost, state);
  }

  /** Tells every client the command list, when it changed since they were last told. */
  private refreshCommands(): void {
    const next = this.commands();
    const key = JSON.stringify(next);
    if (key === this.lastCommands) return;
    this.lastCommands = key;
    this.broadcast(next);
  }

  /** The / rows of this folder's playbooks that open a card, read after each turn. */
  private playbookRows: SlashCommand[] = [];
  private playbookRowsReading = false;

  private readPlaybookRows(): void {
    if (this.playbookRowsReading) return;
    this.playbookRowsReading = true;
    void playbookCommandRows(this.harness.cwd)
      .then((rows) => {
        if (JSON.stringify(rows) === JSON.stringify(this.playbookRows)) return;
        this.playbookRows = rows;
        this.refreshCommands();
      })
      // listPlaybooks reports a remote or missing folder in its answer: a failure here is rare, and the next turn tries again.
      .catch(() => {})
      .finally(() => {
        this.playbookRowsReading = false;
      });
  }

  commands(): ChatServerMessage {
    try {
      return { type: "commands", commands: listCommands(this.harness, descendsHere(this.path, this.harness.cwd), this.playbookRows) };
    } catch (err) {
      console.error("[chat] listing commands failed", err);
      return { type: "commands", commands: [] };
    }
  }

  /** `live`: with the reply in flight so far (a wire-2 client's hello, §chat.transcript/streaming). */
  hello(live = false): Extract<ChatServerMessage, { type: "hello" }> {
    const harness = this.harness;
    const branch = harness.branch();
    const tail = live ? this.liveTail.snapshot() : undefined;
    const shell = this.shell.snapshot();
    return {
      type: "hello",
      // Reused while the branch hasn't moved (an attach, a reconnect, a rewind back to where it was): the
      // build and its encoding cost the first hello, the cut every one after (server/transcript-rows.ts).
      items: rowsOfBranch(branch).items,
      isStreaming: harness.isRunning(),
      isCompacting: this.isCompacting(),
      model: harness.model()?.ref ?? null,
      thinking: harness.thinking(),
      context: toContextInfo(contextOfBranch(branch), this.host.models),
      ...(this.alignLaunch?.data ? { alignReview: this.alignLaunch.data.review } : {}),
      ...(this.cwdFallback ? { cwdFallback: this.cwdFallback } : {}),
      ...(tail ? { live: tail } : {}),
      ...(shell ? { shell } : {}),
      // Its own agent and folder (§chat.shell-mode/box): a special kind's agent has no shell.
      ...(this.special ? {} : { shellMode: true as const }),
    };
  }

  /** The reply in flight, folded from the wire-2 events broadcast (server/chat-runtime/live-tail.ts). */
  private readonly liveTail = new LiveTail();

  attach(client: ChatClient): void {
    // A wire-2 pane that comes while this session's stored reply timings are on their way waits
    // for them, a bounded while, so its one hello carries the reply facts (loadReplyTimings). It
    // joins `clients` at its hello: what it would have been sent before then, the hello holds.
    if (this.timingsLoading && client.wire === 2 && !this.disposed) {
      if (this.helloHeld.has(client)) return;
      const t = setTimeout(() => this.releaseHeld(client), HELLO_WAIT_MS);
      t.unref?.();
      this.helloHeld.set(client, t);
      return;
    }
    this.clients.add(client);
    this.greet(client);
  }

  /** A client's hello and the state its first paint needs, in one synchronous step (attach). */
  private greet(client: ChatClient): void {
    const hello = this.hello(client.wire === 2);
    // A tail client's older rows go last, after the state its first paint needs, and in this same
    // synchronous step, so no event, append or other hello can come between them.
    const cut = client.tail ? cutHello(hello, !client.pull) : null;
    client.send(cut ? firstHelloFor(cut, client, this.replyLookup) : withRows(hello, wireOfClient(client), this.replyLookup));
    client.send(this.commands());
    // The queue goes out on EVERY attach, empty or not: a reconnect resets the pane's live rows to
    // nothing, so a client that is told nothing cannot tell "no queue" from "not told yet" and
    // would show an empty thread over a full queue.
    client.send({ type: "queue", items: this.queue.snapshot() });
    client.send(this.modeMessage());
    client.send({ type: "chat_profile", state: this.chatProfileState() });
    // Only while memory is on (or was turned off since): absent means off (§chat.memory/status).
    if (this.memoryAvailable() && this.memory.choice().on) client.send(this.memory.statusMessage());
    this.sendSandbox((m) => client.send(m));
    // Only when there is something to show: a profile, or a session still before its first message.
    if (this.profileState?.data?.profile || this.isPristine()) client.send(this.profileMessage());
    client.send(this.loginAfterHello());
    const snap = this.workersSnapshot();
    if (snap) client.send(snap);
    pushLinks(this, client);
    // The dialogs still waiting, with the time each has left: a pane that joins (a second tab, a
    // reconnect after its chat process lost the server) can answer them (§app.harness/session-open).
    for (const [id, p] of this.pendingUi)
      client.send({ type: "ui_request", id, request: { ...p.request, timeout: p.deadline === undefined ? undefined : Math.max(0, p.deadline - Date.now()) } });
    if (!client.pull) sendHistory(cut, [client], (c) => this.clients.has(c), this.replyLookup);
    client.greeted?.();
  }

  /**
   * The server this chat's process answers to went away (§app.chat-processes/survives-restart): its
   * panes are kept as orphans, each a mute stand-in that still counts as attached, so a pending
   * dialog stays open and a new one may open. Nothing is sent to them.
   */
  orphanClients(): void {
    for (const c of [...this.clients]) {
      if (this.orphans.has(c)) continue;
      this.clients.delete(c);
      const ghost: ChatClient = { send: () => {}, ...(c.wire ? { wire: c.wire } : {}), ...(c.tail ? { tail: c.tail } : {}), ...(c.pull ? { pull: c.pull } : {}) };
      this.orphans.add(ghost);
      this.clients.add(ghost);
    }
  }

  /** The orphans go: a pane came back (dialogs stay), or none did in time (`resolveDialogs`: the
      last-pane rule applies, as when the last pane leaves). */
  dropOrphans(opts: { resolveDialogs: boolean }): void {
    for (const ghost of this.orphans) this.clients.delete(ghost);
    this.orphans.clear();
    if (opts.resolveDialogs && this.clients.size === 0) this.resolveDialogsUnanswered();
  }

  private readonly orphans = new Set<ChatClient>();

  private resolveDialogsUnanswered(): void {
    for (const p of this.pendingUi.values()) p.resolve(undefined);
    this.pendingUi.clear();
  }

  detach(client: ChatClient): void {
    const held = this.helloHeld.get(client);
    if (held) clearTimeout(held);
    this.helloHeld.delete(client);
    this.greetedEarly.delete(client);
    this.clients.delete(client);
    if (this.clients.size === 0 && this.helloHeld.size === 0) {
      // Nobody can answer open dialogs anymore: resolve them with defaults. The runtime stays
      // alive: a session closes when the user archives it, not when the last tab leaves.
      this.resolveDialogsUnanswered();
    }
  }

  /**
   * ACCEPT one user message: the write guards run NOW and throw on refusal, and the turn itself
   * runs on. Returns the in-flight turn so a caller can attach failure handling — it is NOT
   * something to await before answering a request, because the SDK's `prompt()` resolves on TURN
   * COMPLETION (`AgentSession.prompt` in agent-session.js runs the whole agent loop; :1207 in the
   * pinned 0.87.1 — and a prompt() made while agent_settled is being emitted is deferred: it
   * resolves at once and its turn runs inside the PREVIOUS prompt()'s promise), so awaiting N of
   * them in a row
   * runs N turns end to end. Acceptance is everything up to handing the text to the SDK: a TUI
   * owning the file, a foreign writer, a closed runtime. Blank text with no image is a no-op.
   */
  acceptPrompt(
    text: string,
    images?: ImageInput[],
    origin: QueueItem["origin"] = "server",
    clientId?: string,
    /** `replay: true` = this text came OUT of the transcript, so it is already expanded and must
        be sent verbatim. Without it the SDK would expand skills and templates a SECOND time, and a
        stored message that merely begins with "/" would be DISPATCHED as an extension command
        instead of replayed — a regenerate that runs a command rather than redoing the turn. */
    /** `sentByOverseer`: mark the user entry as the Overseer's (§app.overseer/sent-marker), now
        or, when it is queued, at its hand-off; `sentByBaton` likewise marks it as a baton
        participant's (§app.baton/attribution). `delivery`: the kind it is queued as mid-turn, as
        the composer's Steer or a Playbook's follow-up; idle, either is a plain prompt. */
    opts?: {
      replay?: boolean;
      sentByOverseer?: { overseerId?: string };
      sentByBaton?: { by: string };
      /** Another session's `session_send` (§chat.profiles/delivery): marked `sova-session-sent`. */
      sentBySession?: { sessionId: string; title: string; hop: number };
      /** Who typed it (§app.extensions/senders), set only while an active extension asks for senders: marked
          `sova-member-sent` when no other sender names it. */
      sentByMember?: { by: string; label?: string };
      delivery?: WebQueueItem["kind"];
      confirm?: string;
      /** A person typed it elsewhere (a group batch): its input source is `interactive` (inputSourceOf). */
      byPerson?: true;
      /** It came from a client that isn't the user (ChatClient.notUser): the turn it opens is unattended. */
      notUser?: true;
      /** The key it was sent under: its message is labelled with it (§app.chat-processes/worker-instructions). */
      key?: string;
    },
  ): { queued: boolean; turn: Promise<void> } {
    // Never write if a TUI grabbed this file, or anyone else wrote it, after we opened it.
    assertNotLive(this.path);
    this.assertNoForeignWrites();
    // Blank text with no image is a no-op first of all: it is not a message, so it never lifts
    // the pause (§chat.topics/delivery).
    if (!text.trim() && !images) return { queued: false, turn: Promise.resolve() };
    // The user's own message lifts a Stop's pause on topic batches (§chat.topics/delivery).
    if (origin === "client" && !opts?.replay) this.setTopicsPaused(false);
    // While streaming, a plain prompt is a follow-up — held in Sova's own queue now, so it can
    // still be taken back one item at a time. Server-originated prompts (a group batch, a remote
    // status probe) queue on the same terms as a client's: they are messages to this session, and
    // a queue that some messages could skip would not be a queue.
    // A compaction running is the same: pi refuses every prompt until it ends, so the message is
    // held, and the queue hands it over (as a fresh turn) at compaction_end.
    // A keyed message in pi's settle window is queued too: a prompt now would be deferred past the send
    // that labels it (quirk P5), and the queue hands it over once the window has passed.
    const key = opts?.key;
    if (this.harness.isRunning() || this.isCompacting() || this.starting || (key !== undefined && this.harness.inSettleWindow())) {
      const overseer = opts?.sentByOverseer ? { overseer: opts.sentByOverseer } : {};
      const baton = opts?.sentByBaton ? { baton: opts.sentByBaton } : {};
      const fromSession = opts?.sentBySession ? { session: opts.sentBySession } : {};
      const member = opts?.sentByMember ? { member: opts.sentByMember } : {};
      const confirm = opts?.confirm ? { confirm: opts.confirm } : {};
      const byPerson = opts?.byPerson ? { byPerson: true as const } : {};
      const notUser = opts?.notUser ? { notUser: true as const } : {};
      this.queue.enqueue({ kind: opts?.delivery ?? "followUp", text, images: images as QueueImage[] | undefined, origin, id: clientId, ...overseer, ...baton, ...fromSession, ...member, ...confirm, ...byPerson, ...notUser, ...(key !== undefined ? { key } : {}) });
      return { queued: true, turn: Promise.resolve() };
    }
    this.flushDeferredAppends();
    this.stampLoadout();
    // Marked here when it starts a turn now; a queued one is marked at its hand-off. A pending
    // mark is dropped if the turn fails, and any left when the run settles are dropped too
    // (bind's agent_settled), so a later identical message the user types is never tagged.
    const sender: Sender | null = opts?.sentByOverseer
      ? { kind: "overseer", ...(opts.sentByOverseer.overseerId ? { overseerId: opts.sentByOverseer.overseerId } : {}) }
      : opts?.sentByBaton
        ? { kind: "baton", by: opts.sentByBaton.by }
        : opts?.sentBySession
          ? { kind: "session", ...opts.sentBySession }
          : opts?.sentByMember
            ? { kind: "member", ...opts.sentByMember }
            : null;
    const source = inputSourceOf({ origin, ...(opts?.sentByOverseer ? { overseer: opts.sentByOverseer } : {}), ...(opts?.sentByBaton ? { baton: opts.sentByBaton } : {}), ...(opts?.byPerson ? { byPerson: true as const } : {}) });
    const program = source === "queued" || !!opts?.notUser;
    const send: SenderMark | null = sender || program ? { text, sender, ...(program ? { program } : {}) } : null;
    if (send) this.senderMarks.push(send);
    if (opts?.sentBySession) this.profileState?.run?.expectHop(text, opts.sentBySession.hop);
    const turn = this.sendKeys.run(key, () => this.toSdk(opts?.notUser ? "server" : origin, () => this.tracked(opts?.replay ? "" : text, () => this.harness.send(text, { images, source, ...(opts?.replay ? { expand: false } : {}) })), opts?.confirm, !!opts?.sentByOverseer));
    this.noteStarting(turn);
    // Whoever sent it: a `/mode …` that reaches the extension (strict, a minor mode) is read back, so the menu never lags.
    if (isModeText(text)) turn.then(() => this.readModeBack(), () => {});
    if (key !== undefined) turn.then(() => this.sendKeys.done(key), (err) => this.keyedTurnFailed(key, err));
    if (send)
      turn.catch(() => {
        const i = this.senderMarks.indexOf(send);
        if (i >= 0) this.senderMarks.splice(i, 1);
      });
    // A replay is not re-queued: the queue would expand it a second time (see `replay` above).
    if (opts?.replay) return { queued: false, turn };
    // Held under the sender's own id: this send was never a queue item, so the id is still free.
    const held = (err: unknown) => {
      const item = {
        kind: opts?.delivery ?? "followUp",
        text,
        images: images as QueueImage[] | undefined,
        origin,
        id: clientId,
        ...(opts?.sentByOverseer ? { overseer: opts.sentByOverseer } : {}),
        ...(opts?.sentByBaton ? { baton: opts.sentByBaton } : {}),
        ...(opts?.sentBySession ? { session: opts.sentBySession } : {}),
        ...(opts?.sentByMember ? { member: opts.sentByMember } : {}),
        ...(opts?.confirm ? { confirm: opts.confirm } : {}),
        ...(opts?.byPerson ? { byPerson: true as const } : {}),
        ...(opts?.notUser ? { notUser: true as const } : {}),
        ...(key !== undefined ? { key } : {}),
      };
      if (!this.heldForCompaction(err, item)) throw err;
    };
    return { queued: false, turn: turn.catch(held) };
  }

  /** Accept a prompt AND wait for the turn. The /ws/chat path, where the socket reports the
      turn's own failure to the one client that asked for it. A queued message's "turn" is already
      resolved: its failure, when it comes, reports through the queue's own hand-off path. */
  async prompt(text: string, images?: ImageInput[], origin: QueueItem["origin"] = "server", clientId?: string): Promise<boolean> {
    const { queued, turn } = this.acceptPrompt(text, images, origin, clientId);
    await turn;
    return queued;
  }

  /**
   * A marked user message has just ended: write its sender's invisible marker — `sova-overseer-sent`
   * for the Overseer, `sova-baton-sent` for a baton participant — pointing at that entry (the `sova-rewind` pattern — never LLM context, the TUI ignores
   * it). Listeners run BEFORE the SDK persists the message (agent-session.js `_handleAgentEvent`:
   * `_emit`, then `appendMessage`, in the same synchronous stretch), so the write waits one
   * microtask, by which time the entry exists and is the leaf. The marker is parented on it, and
   * the reply is then parented on the marker: rewind (to the user entry's parent) and regenerate
   * (walking back past custom entries to the user entry) behave exactly as on any user turn.
   */
  private markSend(text: string): void {
    // The oldest mark with this text is this message's: messages enter in the order they were handed over.
    const i = this.senderMarks.findIndex((s) => s.text === text);
    if (i < 0) return;
    const [send] = this.senderMarks.splice(i, 1);
    const { pressedAt, program } = send!;
    if (pressedAt !== undefined || program) queueMicrotask(() => this.noteEntered(pressedAt, !!program));
    const sender = send!.sender;
    if (!sender) return; // a place-keeping mark: this message has no sender
    queueMicrotask(() => {
      if (this.disposed || this.foreignWrite) return;
      const leaf = this.harness.leafId();
      const entry = leaf ? this.harness.entry(leaf) : undefined;
      if (entry?.kind !== "user") return;
      const markerId = appendSenderMarker(this.harness.state, entry.id!, sender);
      markOwned(this.path);
      const marker = this.harness.entry(markerId);
      if (marker) {
        const items = rowsOfEntry(marker);
        if (items.length) this.broadcast({ type: "append", items });
      }
    });
  }

  /** What Time Spent needs of the message that just entered, beside the session: when a person's was pressed, or that no person sent it. */
  private noteEntered(pressedAt: number | undefined, program: boolean): void {
    const leaf = this.harness.leafId();
    const entry = leaf ? this.harness.entry(leaf) : undefined;
    if (entry?.kind !== "user" || !entry.id) return;
    if (program) recordProgram(this.path, entry.id);
    else if (pressedAt !== undefined) recordPress(this.path, entry.id, pressedAt);
  }

  /**
   * Stop the run, keeping the queued messages `keep` picks (the rest go back as `queue_cleared`,
   * as Stop's do). Returns the kept ones, for `enterQueued` once nothing runs any more.
   */
  async stopRun(keep: (item: WebQueueItem) => boolean): Promise<WebQueueItem[]> {
    const { steering, followUp, kept } = await this.queue.drain(keep);
    if (steering.length || followUp.length) this.broadcast({ type: "queue_cleared", steering, followUp });
    await this.harness.abort();
    return kept;
  }

  /** Stop the run and write the queued messages `keep` picks into the transcript as their senders'
      (stopRun, then enterQueued): a baton session's Stop, and its clean close. */
  async keepQueued(keep: (item: WebQueueItem) => boolean): Promise<number> {
    const since = this.leafId();
    return this.enterQueued(await this.stopRun(keep), since);
  }

  /**
   * Stop the reply in flight and keep every queued message, written into the transcript as its
   * sender's (a baton session's stop-reply). A queue wake could start another run as this one
   * settles, so it checks again, a few times at most. Returns how many it wrote.
   */
  async interruptKeepingQueued(): Promise<number> {
    const since = this.leafId();
    const kept: WebQueueItem[] = [];
    for (let i = 0; i < 3 && (this.harness.isRunning() || this.isCompacting() || this.turnStarting); i++) {
      // A turn that is starting (a message just handed over) can't be aborted until its run begins.
      await this.whenStarted();
      kept.push(...(await this.stopRun(() => true)));
    }
    return this.enterQueued(kept, since);
  }

  /** The current leaf, the point `enterQueued` looks back to for messages the run took itself. */
  leafId(): string | null {
    return this.harness.leafId();
  }

  /**
   * Write queued messages a stopped run never took into the transcript as their senders' user
   * messages (with the `sova-baton-sent` / `sova-overseer-sent` marker), with no turn: nothing
   * anyone sent is lost when a reply is cut short (§app.baton/hand-off). One the run did take
   * after `since` (a message in the transcript with its text) is not written twice. The model
   * reads them with the next turn. Refused mid-turn, like appendStateRow.
   */
  enterQueued(items: readonly WebQueueItem[], since: string | null): number {
    if (!items.length) return 0;
    assertNotLive(this.path);
    this.assertNoForeignWrites();
    if (this.harness.isRunning() || this.isCompacting()) throw new BusyError("Wait for the reply to finish first.", "busy");
    const branch = this.harness.branch();
    const from = since ? branch.findIndex((h) => h.id === since) + 1 : 0;
    const taken = branch
      .slice(from)
      .map((h) => (h.kind === "user" ? textBlocks(h.blocks) : null))
      .filter((t): t is string => t !== null);
    this.flushDeferredAppends();
    let n = 0;
    for (const item of items) {
      const t = taken.indexOf(item.text);
      if (t >= 0) {
        taken.splice(t, 1);
        continue;
      }
      const marks = this.senderMarks.filter((m) => m.itemId === item.id);
      for (const m of marks) this.dropSenderMark(m);
      const id = this.harness.appendUserMessage(item.text, item.images);
      if (inputSourceOf(item) === "queued" || item.notUser) recordProgram(this.path, id);
      else if (item.pressedAt !== undefined) recordPress(this.path, id, item.pressedAt);
      const sender = senderOfItem(item);
      const markerId = sender ? appendSenderMarker(this.harness.state, id, sender) : null;
      const items = [id, markerId].flatMap((eid) => {
        const entry = eid ? this.harness.entry(eid) : null;
        return entry ? rowsOfEntry(entry) : [];
      });
      if (items.length) this.broadcast({ type: "append", items });
      n++;
    }
    if (n) {
      markOwned(this.path);
      // The agent's context is the session's projection, re-read after a write outside a run, as
      // the SDK does for its own (P6 refresh-context).
      this.harness.refreshContext();
    }
    return n;
  }

  /**
   * Append an invisible entry for a special kind, outside any turn (a baton hand-off the operator
   * made with Take back). The same write guards as a prompt; refused mid-turn, where the entry
   * would land inside the run. Every client gets the row the entry renders as.
   */
  appendStateRow<T>(kind: StateKind<T>, data: T): string {
    assertNotLive(this.path);
    this.assertNoForeignWrites();
    if (this.harness.isRunning() || this.isCompacting()) throw new BusyError("Wait for the reply to finish first.", "busy");
    const id = this.harness.state.append(kind, data);
    markOwned(this.path);
    const entry = this.harness.entry(id);
    if (entry) {
      const items = rowsOfEntry(entry);
      if (items.length) this.broadcast({ type: "append", items });
    }
    return id;
  }

  /** The extension dialogs waiting on an answer right now (live-pending: a browser is attached). */
  pendingDialogs(): PendingDialog[] {
    const out: PendingDialog[] = [];
    for (const [id, p] of this.pendingUi) {
      const r = p.request;
      const method = r.method;
      if (method !== "select" && method !== "confirm" && method !== "input" && method !== "editor") continue;
      out.push({
        id,
        method,
        title: typeof r.title === "string" ? r.title : "",
        ...(typeof r.message === "string" ? { message: r.message } : {}),
        ...(Array.isArray(r.options) ? { options: r.options.filter((o): o is string => typeof o === "string") } : {}),
        since: p.since,
      });
    }
    return out;
  }

  /**
   * The Overseer answers one pending dialog. Same write guards as a prompt (the answer marker is a
   * write); the answer is resolved exactly as a browser's `ui_response` would be, every tab drops
   * its copy of the dialog, and an invisible `sova-overseer-dialog-answer` entry records it as the
   * machine row "Overseer chose: X".
   */
  answerDialog(id: string, value: unknown, answer: string, overseerId?: string): void {
    assertNotLive(this.path);
    this.assertNoForeignWrites();
    const pending = this.pendingUi.get(id);
    if (!pending) throw new Error("That dialog is no longer waiting for an answer.");
    const title = typeof pending.request.title === "string" ? pending.request.title : "";
    this.pendingUi.delete(id);
    pending.resolve(value); // every tab drops the dialog (ui_resolved, from the dialog's own settle)
    this.flushDeferredAppends();
    const data: OverseerDialogAnswerData = { v: 1, title, answer, ...(overseerId ? { overseerId } : {}) };
    const markerId = this.state.append(OVERSEER_DIALOG_ANSWER, data);
    markOwned(this.path);
    const marker = this.harness.entry(markerId);
    if (marker) {
      const items = rowsOfEntry(marker);
      if (items.length) this.broadcast({ type: "append", items });
    }
  }

  /**
   * Switch model, the one path for the composer's `set_model`, the Overseer's `sova_set_session`
   * and Settings → Overseer. Resolves against models with configured auth (= GET /api/models)
   * BEFORE writing anything, so a rejected switch leaves the file untouched. Only `save: true`
   * (the user's own pick in the composer) is remembered, and only by a special kind (the Overseer's
   * overseer.json, a baton's own file); an ordinary chat's pick is its own and never a default.
   */
  async setModelRef(ref: string, opts: { save?: boolean } = {}): Promise<void> {
    assertNotLive(this.path);
    this.assertNoForeignWrites();
    if (this.harness.isRunning()) throw new Error("Cannot switch models while the agent is running; wait or abort first");
    const found = await this.harness.findModel(ref);
    // The user's own policy first: a model turned off in Settings → Models is refused
    // whether or not it has credentials, and nothing is written (server/model-policy.ts).
    const denial = modelDenial(readModelPolicy(), ref);
    if (denial) throw new Error(denial);
    if (!found.ok) throw new Error(found.error);
    // Re-check after the async lookup: a TUI/foreign writer may have appeared meanwhile.
    // BusyError propagates to `fail`, which maps it to its busy/recent code.
    assertNotLive(this.path);
    this.assertNoForeignWrites();
    if (this.harness.isRunning()) throw new Error("Cannot switch models while the agent is running; wait or abort first");
    this.flushDeferredAppends(); // keep open-time entries before this model_change
    await this.harness.setModel(found.model);
    this.broadcast({ type: "model", model: this.harness.model()?.ref ?? ref });
    // setModel re-clamps the level to the new model's ladder; the pane needs that too.
    this.broadcast({ type: "thinking", level: this.harness.thinking() });
    // A model picked by hand marks the chat's profile "(edited)", or clears it (§chat.profiles/edited).
    this.broadcastChatProfile();
    // Only the user's pick saves: the Overseer's own chat records it in overseer.json, and a session
    // with no messages yet makes it the next new session's default. A programmatic switch (the
    // Overseer acting on a session, Settings → Overseer) never becomes anyone's default.
    if (opts.save !== true) return;
    // The level too: setModel re-clamped it, and the next conversation is seeded from the file.
    // A special kind keeps it as it says (a baton: in its own file only, never the host's default).
    // Never a default otherwise: a composer pick is this chat's own (§chat.model-menu/saved-default).
    if (this.special) this.saveSpecialChoice({ model: ref, thinking: this.harness.thinking() });
  }

  /** Change thinking level: the `set_thinking` path, shared like setModelRef (and saved, like it,
      only with `save: true`). Returns the effective level. */
  setThinking(level: string, opts: { save?: boolean } = {}): string {
    // setThinkingLevel appends a thinking_level_change entry: same write guards as set_model.
    assertNotLive(this.path);
    this.assertNoForeignWrites();
    if (this.harness.isRunning()) throw new Error("Cannot change thinking while the agent is running; wait or abort first");
    if (!(THINKING_LEVELS as readonly string[]).includes(level)) throw new Error(`Unknown thinking level: ${level || "(empty)"}`);
    this.flushDeferredAppends(); // keep open-time entries before this thinking_level_change
    // The SDK clamps to what the model supports, so the echo is the effective level.
    const before = this.harness.thinking();
    this.harness.setThinking(level);
    const after = this.harness.thinking();
    this.broadcast({ type: "thinking", level: after });
    // The SDK's appendThinkingLevelChange emits no entry_appended (only the extension
    // appendEntry API does), so the "Thinking: X" row is synthesized here; the next
    // hello/resync replaces it with the real entry.
    if (after !== before)
      this.broadcast({
        type: "append",
        items: [{ id: `thinking-${Date.now()}`, kind: "info", meta: { type: "thinking_level_change" }, text: `Thinking: ${after}` }],
      });
    if (opts.save !== true) return after;
    // A special kind keeps it as it says; any other chat's level is its own, never a default.
    if (this.special) this.saveSpecialChoice({ thinking: after });
    return after;
  }

  /** Report a failure into this session's own pane(s) — where every other turn failure already
      reports. Used for a turn nobody is awaiting (the group batch dispatches and returns). */
  reportTurnFailure(err: unknown): void {
    const code = errorCode(err);
    // The turn failed on this session's model: name its provider (this session's model cannot move
    // mid-turn — switches are idle-only), so the limit row never has to read the provider out of text.
    const failed = this.harness.model();
    const provider = failed?.provider;
    this.broadcast({ type: "error", code, message: err instanceof Error ? err.message : String(err), ...(provider ? { provider, model: failed!.ref } : {}) });
  }

  /** A composer message its kind attributes (a baton session: only while the operator holds the
      baton): the kind decides who sent it, before anything is queued or written; a refusal from
      acceptPrompt itself is handed back to the kind. */
  private async clientSend(port: SpecialPort, client: ChatClient, msg: Extract<ChatClientMessage, { type: "prompt" | "steer" }>, clientId: string | undefined, fail: (err: unknown) => void): Promise<void> {
    const out = await port.action("@clientSend", { images: msg.images?.length ?? 0, text: String(msg.text ?? "") });
    if (!out.ok) throw "unknown" in out ? new Error(out.error.message) : new RefusedError(out.error.message);
    const sent = out.result as { by: string; text?: string; images?: ImageInput[] };
    const own = parseImages(msg.images);
    const images = sent.images?.length ? [...(own ?? []), ...sent.images] : own;
    let accepted: ReturnType<ChatSession["acceptPrompt"]>;
    try {
      accepted = this.acceptPrompt(sent.text ?? String(msg.text ?? ""), images, "client", clientId, {
        sentByBaton: { by: sent.by },
        ...(msg.type === "steer" ? { delivery: "steer" as const } : {}),
        ...(client.notUser ? { notUser: true as const } : {}),
      });
    } catch (err) {
      void port.action("@clientSendRefused", {}).catch(() => {});
      throw err;
    }
    const { queued, turn } = accepted;
    this.ackSend(client, clientId, queued);
    turn.catch(fail);
  }

  /** A send taken: acknowledged to its sender, and remembered so the same id never runs again. */
  private ackSend(client: ChatClient, clientId: string | undefined, queued: boolean): void {
    if (!clientId) return;
    this.takenSends.set(clientId, true);
    this.askerOf(client, clientId).send({ type: "send_ack", clientId, queued });
  }

  /** Who hears the answer to send `clientId`: the client that asked last while it was being taken, else `client`.
      Asked once: the answer settles it. */
  private askerOf(client: ChatClient, clientId: string | undefined): ChatClient {
    if (!clientId) return client;
    const last = this.sendAskers.get(clientId);
    this.sendAskers.delete(clientId);
    return last && this.clients.has(last) ? last : client;
  }

  /** Whether a prompt or steer by this id was taken (or is being taken) already: a taken one is
      acknowledged again, never run. Otherwise it is noted as being taken. */
  private sentBefore(client: ChatClient, clientId: string): boolean {
    const taken = this.takenSends.get(clientId);
    if (taken === undefined) {
      this.takenSends.set(clientId, false);
      if (this.takenSends.size > TAKEN_SENDS_MAX) this.takenSends.delete(this.takenSends.keys().next().value!);
      return false;
    }
    if (taken) client.send({ type: "send_ack", clientId, queued: this.queue.snapshot().some((it) => it.id === clientId) });
    else {
      // Still being taken: its answer (an acknowledgement or a refusal) comes to this asker.
      this.sendAskers.delete(clientId);
      this.sendAskers.set(clientId, client);
      if (this.sendAskers.size > TAKEN_SENDS_MAX) this.sendAskers.delete(this.sendAskers.keys().next().value!);
    }
    return true;
  }

  /** `msg` waits for `step` (a model switch, a rewind), and so does every browser message after it.
      Only when it can go ahead: mid-run (or mid-compaction) both are refused at once, so nothing
      waits and the refusals keep the order they always had (the session goldens' S14). */
  private waitFor(step: Promise<unknown>): void {
    if (this.harness.isRunning() || this.isCompacting()) {
      void step;
      return;
    }
    const tail = step.then(
      () => {},
      () => {},
    );
    this.behind = tail;
    void tail.then(() => {
      if (this.behind === tail) this.behind = null;
    });
  }

  handle(client: ChatClient, msg: ChatClientMessage): void {
    // A message after a model switch or a rewind still under way waits for it, so what the person
    // asked first is applied first (§chat.transcript/send-while-starting). A dialog's answer and a
    // Stop never wait.
    if (this.behind && msg.type !== "ui_response" && msg.type !== "abort" && msg.type !== "shell_stop") {
      const tail = this.behind.then(() => this.handleNow(client, msg));
      this.behind = tail;
      void tail.then(() => {
        if (this.behind === tail) this.behind = null;
      });
      return;
    }
    this.handleNow(client, msg);
  }

  private handleNow(client: ChatClient, msg: ChatClientMessage): void {
    // The failing send's own id rides along when it has one, so the client restores THAT draft and
    // no other; a chat-wide failure still reports without one, exactly as before.
    const clientId = "clientId" in msg && typeof msg.clientId === "string" && msg.clientId ? msg.clientId : undefined;
    const fail = (err: unknown) => {
      // Refused before it was taken: the same id may be sent again.
      if (clientId && this.takenSends.get(clientId) === false) this.takenSends.delete(clientId);
      const code = errorCode(err);
      this.askerOf(client, clientId).send({ type: "error", code, message: err instanceof Error ? err.message : String(err), ...(clientId ? { clientId } : {}) });
    };
    if (this.disposed) {
      // A prompt comes back to the draft first; the reconnect alone would drop it in silence.
      const refusal = unsentRefusal(msg);
      if (refusal) client.send(refusal);
      client.send({ type: "error", code: "reloaded", message: "Session runtime was closed; reconnect" });
      return;
    }
    // An extension's check chat takes its one message from its start alone: a Stop is all a socket may send it.
    if (msg.type !== "abort" && checkChatOf(this.profileState?.data?.profile)) {
      fail(new RefusedError(CHECK_CHAT_REFUSAL));
      return;
    }
    // One at a time (§chat.profiles/singleton): the first message of a session whose profile is
    // live in another one is refused, the draft kept, before anything is written.
    const single = this.profileState?.data?.profile;
    if ((msg.type === "prompt" || msg.type === "steer") && single?.singleton && !this.singletonCleared && singletonCheck && this.isPristine()) {
      singletonCheck(keyOf(single), this.path).then(
        (holder) => {
          if (holder) {
            client.send({ type: "error", code: "refused", message: singletonRaceText(single.label), profileRunning: holder, ...(clientId ? { clientId } : {}) });
            return;
          }
          this.singletonCleared = true;
          this.handleNow(client, msg);
        },
        (err) => fail(err),
      );
      return;
    }
    // Exactly once: a prompt or steer whose id this chat already took is answered as taken.
    if ((msg.type === "prompt" || msg.type === "steer") && clientId && this.sentBefore(client, clientId)) return;
    try {
      switch (msg.type) {
        case "prompt":
        case "steer": {
          // A kind whose composer is closed right now (an archived project's overseer).
          const closed = this.composerClosed();
          if (closed) {
            fail(new BusyError(closed, "busy"));
            return;
          }
          // `/compact [instructions]` as a whole message: Sova's builtin, never text for the
          // model. It runs here, before pi's prompt() could send the literal "/compact" to the
          // model, and before a streaming steer could queue it. The send's own id names the
          // reply; it never becomes a queue row. With images it is refused, not sent without them.
          const compact = compactCommand(String(msg.text ?? ""));
          if (compact) {
            this.ackSend(client, clientId, false);
            if (msg.images?.length) client.send({ type: "compact_refused", id: clientId ?? "", reason: "internal", message: COMPACT_IMAGES_REFUSAL });
            else this.compact(client, clientId ?? "", compact.instructions).catch(fail);
            return;
          }
          // `/mode …` in the Overseer: it is always in normal mode. Its composer answers this
          // itself; this is the server's own refusal, so no client can switch it by prompt text.
          if (this.overseer && /^\/mode(\s|$)/.test(String(msg.text ?? "").trim())) {
            fail(new ModeRefusedError());
            return;
          }
          // `/mode normal|delegate|create` typed in a composer is the menu's switch, with its refusals, its permit and
          // its reply, so no second way in and no mode the server doesn't know about. Nothing reaches the model.
          const typedMode = msg.images?.length ? undefined : typedMajorMode(String(msg.text ?? ""));
          if (typedMode) {
            this.switchMode({ mode: typedMode })
              .then((result) => {
                if (typedMode === "create" && result.mode !== "create") throw new ModeRefusedError(CREATE_NOT_TAKEN);
                this.ackSend(client, clientId, false);
              })
              .catch(fail);
            return;
          }
          // A special kind that attributes its composer's messages (a baton session: only while
          // the operator holds the baton) decides here, before anything is queued or written.
          // The model gate runs first, so a refusal never counts against the kind (a baton's budget);
          // a refusal from acceptPrompt itself is handed back through `undo`.
          if (this.specialSpec?.clientSend && this.specialPort) {
            this.assertModelAllowed();
            const port = this.specialPort;
            const step = this.clientSends.then(() => this.clientSend(port, client, msg, clientId, fail));
            this.clientSends = step.catch(fail);
            return;
          }
          if (msg.type === "steer") {
            this.steer(client, msg, clientId, fail);
            return;
          }
          // The model-policy gate, at the same site the `steer` case below applies it: a model
          // turned off in Settings → Models is refused before anything is written. Everything else
          // this case needs (TUI ownership, foreign writers, blank text, deferred appends, the
          // streaming follow-up choice) lives in `acceptPrompt`, which `prompt()` awaits.
          this.assertModelAllowed();
          const images = parseImages(msg.images);
          const text = String(msg.text ?? "");
          // A confirm card's click in the Overseer or a project overseer (never a typed answer): the turn it opens may act on
          // the card's items.
          const confirm = this.takesClicks && msg.type === "prompt" && typeof msg.confirm === "string" && msg.confirm ? msg.confirm : undefined;
          const member = frameMember(msg);
          const { queued, turn } = this.acceptPrompt(text, images, "client", clientId, { ...(confirm ? { confirm } : {}), ...(client.notUser ? { notUser: true as const } : {}), ...(member ? { sentByMember: member } : {}) });
          // The ack goes out NOW, not after the turn: it says whether a queue row exists, and a
          // client that learned that only at turn end would offer Remove for a sent message.
          this.ackSend(client, clientId, queued);
          turn.catch(fail);
          return;
        }
        case "abort":
          // Stop pauses topic batches here until the user's next message (§chat.topics/delivery).
          this.setTopicsPaused(true);
          // The queue drains Sova's held items AND the SDK's, so Stop still means "nothing
          // queued survives this", and the drained text still comes back as `queue_cleared`.
          // In a baton session a participant's queued message is theirs, not the composer's to
          // take back: it enters the transcript instead (§app.baton/hand-off, nothing dropped).
          if (this.special === "baton") {
            // After the composer messages its kind is still attributing (@clientSend): a Stop pressed
            // right after a message stops that message's turn, as it always did.
            this.clientSends = this.clientSends.then(async () => void (await this.keepQueued((it) => !!it.baton && it.baton.by !== OPERATOR))).catch(fail);
            return;
          }
          drainQueueThenAbort(this.harness, (m) => this.broadcast(m), this.queue).catch(fail);
          return;
        case "queue_remove": {
          const id = String(msg.id ?? "");
          const itemId = String(msg.itemId ?? "");
          // Awaited, not answered from a snapshot: a removal that arrives while the item is still
          // inside its hand-off (extension `input` handlers, which can take a model call) waits
          // that window out rather than mistaking "not given to the SDK yet" for "already sent".
          this.queue
            .remove(itemId)
            .then((outcome) => {
              if (outcome.ok) client.send({ type: "queue_removed", id, itemId, text: outcome.item.text });
              else client.send({ type: "queue_remove_refused", id, itemId, reason: outcome.reason, message: outcome.message });
            })
            .catch(fail);
          return;
        }
        case "regenerate": {
          const refused = this.specialRefuses("regenerate");
          if (refused) throw new Error(refused);
          this.regenerate(client, String(msg.id ?? ""), String(msg.entryId ?? "")).catch(fail);
          return;
        }
        case "set_thinking":
          this.setThinking(String(msg.level ?? ""), { save: true });
          return;
        case "set_model":
          this.waitFor(this.setModelRef(String(msg.ref ?? ""), { save: true }).catch(fail));
          return;
        case "set_claude_login":
          try {
            this.setClaudeLogin(typeof msg.login === "string" ? msg.login : null);
          } catch (err) {
            // A TUI or a foreign writer keeps its busy code; every other refusal is this switch's banner.
            if (err instanceof BusyError) throw err;
            throw new Error(`${LOGIN_UNCHANGED} ${(err instanceof Error ? err.message : String(err)).replace(/\.$/, "")}.`);
          }
          return;
        case "rewind": {
          const refused = this.specialRefuses("rewind");
          if (refused) throw new Error(refused);
          this.waitFor(this.rewind(client, String(msg.id ?? ""), String(msg.entryId ?? "")).catch(fail));
          return;
        }
        case "compact": {
          const instructions = typeof msg.instructions === "string" ? msg.instructions.trim() : "";
          this.compact(client, String(msg.id ?? ""), instructions || undefined).catch(fail);
          return;
        }
        case "reload_code": {
          // A chat in the server's own process runs the server's code: it is current
          // (§app.chat-processes/code-pickup). A chat process answers it itself (setCodeReload).
          if (codeReload) codeReload(client);
          else client.send({ type: "code", state: "current" });
          return;
        }
        case "shell":
          this.shell.start(client, msg);
          return;
        case "shell_stop":
          this.shell.stop(String(msg.id ?? ""), (msg as { by?: unknown }).by === "other");
          return;
        case "ui_response": {
          const pending = this.pendingUi.get(msg.id);
          if (pending) {
            this.pendingUi.delete(msg.id);
            pending.resolve(msg.value); // every other tab drops it (ui_resolved, from the dialog's own settle)
          }
          return;
        }
        default:
          client.send({ type: "error", code: "internal", message: `Unknown message type: ${(msg as any)?.type}` });
      }
    } catch (err) {
      fail(err);
    }
  }

  /**
   * The refresh for a compaction Sova did not start itself: the provider's `ctx.compact()` from an
   * agent_settled hook, pi's threshold or overflow compaction. pi emits no `entry_appended` for a
   * compaction entry on any path, so without this the row only appears at the next reload. Only a
   * `compaction_end` with a `result` wrote one. Our own /compact refreshes in compact().
   *
   * Idle: on the next macrotask, not inside the event. pi's AUTOMATIC path emits compaction_end
   * before its finally clears the controller `isCompacting` reads, so a hello sent from inside the
   * event would say `isCompacting: true` after the compaction ended, and every client would stay
   * on "Compacting…". The event's own queue wake is skipped (returns true) and the refresh wakes
   * the queue after its hello, so a message held during the compaction still starts its turn after
   * the clients have the new branch. That holds for ctx.compact() too, where pi clears the flag
   * first and the queue would otherwise hand off at once.
   *
   * Mid-turn (the overflow path ends with willRetry and carries on streaming; a threshold one can
   * land inside the run): at that turn's `agent_settled`, because a hello resets every client's
   * live rows and would wipe the turn being streamed. That refresh runs before the settle's own
   * queue wake.
   */
  private onCompactionEvent(event: HarnessEvent): boolean {
    try {
      if (event.type === "compaction.end" && !this.compactRunning && event.wrote) {
        if (this.harness.isRunning()) {
          this.refreshAtSettle = true;
          return false;
        }
        setImmediate(() => {
          if (this.disposed) return;
          try {
            this.refreshAfterCompaction()();
          } catch (err) {
            console.error("[chat] refresh after compaction failed", err);
          }
          if (!this.disposed) this.queue.onSdkEvent();
        });
        return true;
      }
      if (event.type === "run.settled" && this.refreshAtSettle) {
        this.refreshAtSettle = false;
        this.refreshAfterCompaction()();
      }
    } catch (err) {
      console.error("[chat] refresh after compaction failed", err);
    }
    return false;
  }

  /** afterBranchMove, then the queue snapshot: that hello reset every client's pending rows, and the
      snapshot is what rebuilds them (as on attach). */
  private refreshAfterCompaction(): () => void {
    const history = this.afterBranchMove();
    if (this.disposed) return history;
    this.broadcast({ type: "queue", items: this.queue.snapshot() });
    return history;
  }

  /**
   * The `steer` case of handle(), whose failures `fail` reports to the sender: the composer's typed
   * message, whatever the tab believed about the run (src/lib/send-frame.ts). It takes the same
   * accept path as the composer's prompt (acceptPrompt: the write guards, a blank no-op, the topics
   * pause lifted, held while a turn starts, a compaction runs or a keyed send would be deferred, the
   * person's turn marked), as a steer: busy, it waits in Sova's queue and lands at the agent's next
   * step with every other waiting steer; idle, it starts its turn as a prompt does.
   */
  private steer(client: ChatClient, msg: Extract<ChatClientMessage, { type: "steer" }>, clientId: string | undefined, fail: (err: unknown) => void): void {
    this.assertModelAllowed();
    const text = String(msg.text ?? "");
    const member = frameMember(msg);
    const { queued, turn } = this.acceptPrompt(text, parseImages(msg.images), "client", clientId, { delivery: "steer", ...(client.notUser ? { notUser: true as const } : {}), ...(member ? { sentByMember: member } : {}) });
    this.ackSend(client, clientId, queued);
    turn.catch(fail);
  }

  /**
   * The client's /compact (HarnessSession.compact), then the same refresh a rewind does: pi emits no
   * `entry_appended` for a manual compaction's entry, so every client gets a fresh hello (items
   * ending in the compaction row, context null until the next reply), workers and mode. Only the
   * requester gets the outcome. `compactRunning` spans the whole call, from before pi's own
   * `isCompacting` turns true until after it is false again. Whatever the queue held meanwhile goes
   * AFTER the hello: that hello resets every client's live rows, so the queue snapshot follows it
   * (as on attach) and only then is the queue woken — a turn started first would be wiped from the
   * pane by the hello that describes the branch before it.
   */
  private async compact(client: ChatClient, id: string, instructions: string | undefined): Promise<void> {
    // A chat whose model is never compacted (an Antigravity chat: agy keeps the conversation, shared/antigravity.ts).
    if (!modelCapabilities(this.harness.model()?.ref).compact) {
      client.send({ type: "compact_refused", id, reason: "cancelled", message: ANTIGRAVITY_COMPACT_REFUSAL });
      return;
    }
    const memory = this.memoryAvailable() ? this.memory.choice() : undefined;
    if (memory?.on && memory.type === "uniichat") {
      client.send({ type: "compact_refused", id, reason: "cancelled", message: MEMORY_COMPACTION_REFUSAL });
      return;
    }
    if (this.compactRunning) {
      client.send({ type: "compact_refused", id, reason: "compacting", message: "A compaction is already running." });
      return;
    }
    this.compactRunning = true;
    let outcome: CompactOutcome;
    try {
      outcome = await this.harness.compact(instructions, {
        guard: () => {
          assertNotLive(this.path);
          this.assertNoForeignWrites();
        },
        refusal: busyRefusal,
        allowed: () => this.assertModelAllowed(),
        queued: () => this.hasPendingSends(),
        beforeWrite: () => this.flushDeferredAppends(),
      });
    } finally {
      this.compactRunning = false;
    }
    if (this.disposed) return;
    if (!outcome.ok) {
      client.send({ type: "compact_refused", id, reason: outcome.reason, message: outcome.message });
    } else {
      const history = this.refreshAfterCompaction();
      if (this.disposed) return;
      client.send({ type: "compacted", id, entryId: outcome.entryId, tokensBefore: outcome.tokensBefore });
      history();
    }
    this.queue.onSdkEvent();
    this.releaseLinks(false);
    // Our own /compact clears compactRunning only here, after pi's compaction_end: settle a held switch now.
    this.settleHeldSwitch();
  }

  /**
   * The client's rewind (HarnessSession.rewindTo), then the refresh no SDK event does: every client gets a
   * fresh hello (branch-based, so transcript and context fill follow the new leaf) and this chat's
   * mode re-resolved from the new branch, as bind() does (the mode extension re-resolves on
   * session_tree too), with the workers snapshot between them. Only the requester gets the text back.
   */
  private async rewind(client: ChatClient, id: string, entryId: string): Promise<void> {
    // A chat whose model can't go back in its conversation (Antigravity): refused before anything is written.
    if (!modelCapabilities(this.harness.model()?.ref).editFrom) {
      client.send({ type: "rewind_refused", id, entryId, reason: "internal", message: ANTIGRAVITY_REWIND_REASON });
      return;
    }
    const outcome = await this.harness.rewindTo(entryId, {
      guard: () => {
        assertNotLive(this.path);
        this.assertNoForeignWrites();
      },
      refusal: busyRefusal,
      queued: () => this.hasPendingSends(),
      beforeMarker: () => this.flushDeferredAppends(),
    });
    if (!outcome.ok) {
      client.send({ type: "rewind_refused", id, entryId, reason: outcome.reason, message: outcome.message });
      return;
    }
    const history = this.afterBranchMove();
    if (this.disposed) return;
    client.send({ type: "rewound", id, entryId, editorText: outcome.editorText });
    history();
  }

  /**
   * Redo the turn an assistant entry belongs to: rewind to just before the user message that
   * started it, then send that message again — its own stored text and images, with the session's
   * CURRENT model and thinking level, which is what makes "switch model, then regenerate" a
   * comparison rather than a repeat.
   *
   * Order is load-bearing in two places. The model policy is checked BEFORE the rewind, so a
   * session sitting on a switched-off model refuses without having thrown its branch away. And the
   * rewind goes through `rewindTo`, so the invisible `sova-rewind` marker is written before
   * the prompt: if the prompt then fails, a reload still lands on the new branch instead of
   * silently restoring the reply the user asked to replace.
   */
  private async regenerate(client: ChatClient, id: string, entryId: string): Promise<void> {
    const refuse = (reason: RegenerateRefusal, message: string) =>
      client.send({ type: "regenerate_refused", id, entryId, reason, message });
    if (!modelCapabilities(this.harness.model()?.ref).editFrom) return refuse("internal", ANTIGRAVITY_REWIND_REASON);
    const target = resolveRegenerate(this.harness.branch(), entryId);
    if (!target.ok) return refuse(target.reason, target.message);
    try {
      this.assertModelAllowed();
    } catch (err) {
      return refuse("internal", err instanceof Error ? err.message : String(err));
    }
    const outcome = await this.harness.rewindTo(target.userId, {
      guard: () => {
        assertNotLive(this.path);
        this.assertNoForeignWrites();
      },
      refusal: busyRefusal,
      queued: () => this.hasPendingSends(),
      beforeMarker: () => this.flushDeferredAppends(),
    });
    if (!outcome.ok) return refuse(outcome.reason, outcome.message);
    const history = this.afterBranchMove();
    if (this.disposed) return;
    client.send({ type: "regenerated", id, entryId, userEntryId: target.userId });
    history();
    // The branch is now at the point before the user message, so the session is idle and this
    // starts a turn rather than queueing. Its failure reports into this session's pane, where
    // every other turn failure already does.
    const { turn } = this.acceptPrompt(target.text, target.images as ImageInput[] | undefined, "client", undefined, { replay: true, ...(client.notUser ? { notUser: true as const } : {}) });
    turn.catch((err) => this.reportTurnFailure(err));
  }

  /** The refresh no SDK event does after the leaf moved: a fresh hello (branch-based, so transcript
      and context fill follow the new leaf), the workers snapshot, and this chat's mode re-resolved
      from the new branch as bind() does. Shared by rewind, regenerate and compact so they can never
      drift into telling clients different things about the same move.
      Returns the older rows' send for tail clients (server/tail-hello.ts): the caller runs it right
      after the requester's own ack, still in the same step, so the requester's composer text never
      waits behind a long history and nothing else comes between the chunks. */
  private afterBranchMove(): () => void {
    if (!this.foreignWrite) markOwned(this.path); // the marker (or compaction) entry is our write
    if (this.disposed) return () => {};
    const hello = this.hello();
    let cut: CutHello | null = null;
    const whole = perWire(hello, this.replyLookup);
    const tails: ChatClient[] = [];
    const pushed = [...this.clients].some((c) => c.tail && !c.pull);
    for (const c of this.clients) {
      if (c.tail) {
        cut ??= cutHello(hello, pushed);
        if (!c.pull) tails.push(c);
        c.send(helloFor(cut, c, this.replyLookup));
      } else deliver(c, whole);
    }
    // Every client's hello handler clears its worker list, and pushWorkers only sends on change,
    // so an unchanged set would stay blank: re-send it now (attach() does the same after hello).
    const workers = this.workersSnapshot();
    if (workers) {
      this.lastWorkersJson = JSON.stringify(workers);
      this.broadcast(workers);
    }
    this.modeState = chatModeOf(this.harness.state.branch());
    this.broadcast(this.modeMessage());
    this.broadcastChatProfile(); // the new branch may name another profile
    if (this.memoryAvailable()) this.memory.changed(); // the engine re-syncs on session_tree
    this.sendSandbox((m) => this.broadcast(m)); // the extension re-restores on session_tree too
    this.broadcast(this.loginAfterHello()); // the new branch's newest entry
    pushLinks(this); // after every hello, as attach() does
    return () => sendHistory(cut, tails, (c) => this.clients.has(c), this.replyLookup);
  }

  /** `msg` to every client, on its wire (server/wire-rows.ts): wire 1 the message itself, wire 2 its
      mapping, made once for all the wire-2 clients. */
  broadcast(msg: ChatServerMessage): void {
    // The list's `chat` field says these (heldChatState): the next listing is built afresh.
    if (msg.type === "model" || msg.type === "thinking" || msg.type === "mode") sessionsChanged();
    if (this.held) {
      this.held.push(msg);
      return;
    }
    let on2: (ChatServerMessage | V2EventFrame)[] | undefined;
    // Every live event folds into the reply so far, whoever is attached: a pane that joins later
    // starts from it.
    if (msg.type === "event") for (const f of (on2 ??= onWire(msg, 2, this.replyLookup))) if (f.type === "event" && "v" in f && f.v === 2) this.liveTail.apply(f.event);
    let on1: ChatServerMessage | undefined;
    for (const c of this.clients) {
      if (c.wire === 2) for (const m of (on2 ??= onWire(msg, 2, this.replyLookup))) c.send(m);
      // Wire 1 stays byte for byte: a message_end's reply timing rides wire 2 only, and so does shell mode
      // (a command's row and its live messages).
      else if (!isShellMessage(msg)) c.send((on1 ??= withRows(onWire1(msg), 1)));
    }
  }

  /** An idle note's rows, once its entry is known (after holdForEntryId's flush, queued before this).
      The pane renders an idle note only from this append (its message_end makes no row of a note), so
      a client that one day also rows the message_end would show it twice. */
  private appendIdleNote(message: unknown, noteType: string): void {
    queueMicrotask(() => {
      try {
        // pi writes a note as a new entry, not the message object it emits: by its id when the
        // harness knows it, else the branch's last entry when it is that note.
        const id = this.harness.persistedId(message);
        const entries = this.harness.entries();
        const last = entries.at(-1);
        const entry = id !== null ? entries.find((h) => h.id === id) : last?.kind === "note" && last.noteType === noteType ? last : undefined;
        const items = entry ? rowsOfEntry(entry) : [];
        if (items.length) this.broadcast({ type: "append", items });
      } catch (err) {
        console.error("[chat] failed to send an idle note", err);
      }
    });
  }

  /** Broadcasts waiting behind a `message_end` until its entry id is known (holdForEntryId). */
  private held: ChatServerMessage[] | null = null;
  /**
   * Sends a `message_end` tagged with the entry the SDK writes its message as (§chat.transcript/rendering,
   * "Switching back": a live row knows its row). Listeners run BEFORE the SDK persists the message
   * (agent-session.js `_handleAgentEvent`: `_emit`, then `appendMessage`, in the same synchronous
   * stretch), so the event waits one microtask, as `markSend` does, and every broadcast meanwhile
   * waits behind it: the order clients see is unchanged. Queued before `markSend`'s, so the leaf
   * read here is still the message, never its marker.
   */
  private holdForEntryId(wire: V1EventFrame, message: unknown, timed: ReplyOutcome | null = null): void {
    if (this.held) {
      this.held.push(wire);
      // Behind an earlier message_end: its record (and its frame's tag) once its entry is written.
      if (timed) queueMicrotask(() => this.recordReply(timed, safeId(this.harness, message), wire));
      return;
    }
    this.held = [wire];
    queueMicrotask(() => {
      let id: string | null = null;
      try {
        id = this.harness.persistedId(message);
        if (id !== null) wire.entryId = id;
      } catch {
        // untagged: a client falls back to the rows it can see
      }
      this.recordReply(timed, id, wire);
      // The entry is on disk now (P12): ours, recorded at once, so a process that dies before the
      // guard's next tick leaves no "recent" behind (§chat.transcript/own-writes-across-restart).
      if (!this.disposed && !this.foreignWrite) this.checkOwnWrites();
      const out = this.held ?? [];
      this.held = null;
      for (const m of out) this.broadcast(m);
    });
  }

  /** Worker snapshot from this runtime's own live record (the sessions extension writes one
      even for embedded runtimes), as the wire message; null when the record or its counts
      are absent. The token Σ rides along: it is the record's own lifetime total, which covers
      workers the record no longer lists, so it is never summed from the rows. */
  private workersSnapshot(): ChatServerMessage | null {
    const rec = readOwnLiveRecords().get(this.path);
    const counts = rec ? workerCountsOf(rec.rec) : undefined;
    if (!rec || !counts) return null;
    // Each worker's context fill, off its own transcript's tail (the record carries no fill);
    // claude-code windows follow the spawn model this session's manifests recorded.
    const workers = withWorkerContext(decodeWorkers(rec.rec?.presence, true), workerContextReader,
      workerWindowResolver(this.host.models), (id) => this.claudeSpawnModel(id));
    return { type: "workers", working: counts.working, total: counts.total, workers };
  }

  /** A claude-code worker's spawn model from this session's manifests, folded once per entry count. */
  private spawnModels: { count: number; of: (id: string) => string | undefined } | null = null;
  private claudeSpawnModel(id: string): string | undefined {
    const entries = this.harness.entries();
    if (this.spawnModels?.count !== entries.length) this.spawnModels = { count: entries.length, of: claudeSpawnModels(extensionEntries(entries)) };
    return this.spawnModels.of(id);
  }

  /** Broadcast the worker snapshot when it changed since the last send; a record that
      vanished after existing means workers went away, so send an explicit zero once. */
  private pushWorkers(): void {
    if (this.disposed || this.clients.size === 0) return;
    let msg: ChatServerMessage | null = null;
    try {
      msg = this.workersSnapshot();
    } catch {
      return; // live dir unreadable mid-write: retry next tick
    }
    const json = msg ? JSON.stringify(msg) : null;
    if (json === this.lastWorkersJson) return;
    this.lastWorkersJson = json;
    this.broadcast(msg ?? { type: "workers", working: 0, total: 0, workers: [] });
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    // A command running stops and is saved as stopped by the close, before anything goes
    // (§chat.shell-mode/lifecycle); a run waiting for the reply to end is saved first.
    await this.shell.close().catch((err) => console.warn(`[chat] shell run not saved at close: ${err instanceof Error ? err.message : String(err)}`));
    if (this.disposed) return;
    // A baton session closing cleanly (archive, shutdown, reload) keeps every message still
    // waiting in its queue, as its sender's: nothing sent is dropped (§app.baton/hand-off). A
    // refused write (a foreign one, the TUI) keeps nothing, said in the log.
    if (this.special === "baton" && (this.queue.size || this.turnStarting))
      await this.whenStarted()
        .then(() => this.keepQueued((it) => !!it.baton))
        .catch((err) => console.warn(`[chat] queued messages not kept at close: ${err instanceof Error ? err.message : String(err)}`));
    this.disposed = true;
    // A pull under way ends with the chat's runtime: withdrawn, so nothing moves for a chat no longer here.
    const pull = this.loginPick.failed();
    this.stopPullWatch();
    if (pull) this.loginPool.cancel(pull.id);
    for (const t of this.helloHeld.values()) clearTimeout(t);
    this.helloHeld.clear();
    this.memoryRef?.dispose();
    this.modeActionsRef?.dispose();
    this.queue.close(); // nothing more is handed to a runtime that is going away
    if (this.guardTimer) clearInterval(this.guardTimer);
    if (this.workersTimer) clearInterval(this.workersTimer);
    this.unsubscribe?.();
    this.toolRuns.settle();
    this.streamGuardOff?.();
    for (const p of this.pendingUi.values()) p.resolve(undefined);
    this.pendingUi.clear();
    if (held.get(this.path) === this) held.delete(this.path); // a reload may already hold a newer one
    this.onDisposed();
    emitChatEvent(this.path, "closed");
    // Recorded now as well as after: the run's last entry (a reply a shutdown cut off) is already
    // written, and a stop that ends the process before the runtime's own dispose returns must not
    // leave it reading as another process's write (§chat.transcript/own-writes-across-restart).
    this.recordOwnWrites();
    try {
      await this.host.dispose();
    } catch (err) {
      console.error("[chat] runtime dispose failed", err);
    }
    // Remember the state we left the file in, so reopening soon — by this process or the next one,
    // after a restart — isn't mistaken for a foreign write. Only what the guard verifies: the
    // shutdown appends are our SessionManager's own entries, and anything else records nothing.
    this.recordOwnWrites();
  }

  /**
   * Extension dialog bridge (server/harness/pi/ui-bridge.ts turns pi's UI calls into it): a dialog is
   * broadcast as ui_request and resolved by the first ui_response; a fire-and-forget request
   * (notify, setStatus) is forwarded with request.fireAndForget = true.
   */
  private readonly dialogs: DialogBridge = {
    open: <T>(
      request: Record<string, unknown>,
      fallback: T,
      parse: (value: unknown) => T,
      opts: { signal?: AbortSignal; timeout?: number } | undefined,
    ): Promise<T> => {
      // A check chat asks nobody (§app.extensions/check-chats), whoever is looking.
      if (opts?.signal?.aborted || (this.clients.size === 0 && this.helloHeld.size === 0) || checkChatOf(this.profileState?.data?.profile)) return Promise.resolve(fallback);
      const id = randomUUID();
      return new Promise<T>((resolve) => {
        let timer: NodeJS.Timeout | undefined;
        const done = (value: T) => {
          if (timer) clearTimeout(timer);
          opts?.signal?.removeEventListener("abort", onAbort);
          this.pendingUi.delete(id);
          // However it settled — answered here or in another tab, by the Overseer, timed out,
          // aborted — every client drops its copy of the dialog.
          this.broadcast({ type: "ui_resolved", id });
          resolve(value);
        };
        const onAbort = () => done(fallback);
        opts?.signal?.addEventListener("abort", onAbort, { once: true });
        if (opts?.timeout) timer = setTimeout(() => done(fallback), opts.timeout);
        this.pendingUi.set(id, {
          request,
          since: Date.now(),
          ...(opts?.timeout ? { deadline: Date.now() + opts.timeout } : {}),
          resolve: (v) => {
            // Accept bare values or pi rpc-style {value}|{confirmed}|{cancelled:true}.
            if (v && typeof v === "object") {
              const o = v as Record<string, unknown>;
              v = o.cancelled ? undefined : "confirmed" in o ? o.confirmed : "value" in o ? o.value : v;
            }
            try {
              done(v === undefined || v === null ? fallback : parse(v));
            } catch {
              done(fallback);
            }
          },
        });
        this.broadcast({ type: "ui_request", id, request: { ...request, timeout: opts?.timeout } });
      });
    },
    fireAndForget: (request) => this.broadcast({ type: "ui_request", id: randomUUID(), request: { ...request, fireAndForget: true } }),
  };
}

/** Where a session's `links` rows come from (§mesh.links/agents-pane): server/mesh/links.ts
    registers it through server/link-delivery.ts. Unset, no chat gets a `links` frame. */
type LinksSource = (sessionId: string, path: string) => Promise<LinkedAgentInfo[]>;
let linksSource: LinksSource | null = null;
export function setLinksSource(fn: LinksSource | null): void {
  linksSource = fn;
}

/** Send `links` to one client, or to every client of the chat. Best-effort: a failed read sends
    nothing, and the insight poll still carries the rows. */
function pushLinks(chat: ChatSession, client?: ChatClient): void {
  const source = linksSource;
  if (!source) return;
  source(chat.harness.id, chat.path)
    .then((links) => {
      if (chat.disposed) return;
      const msg: ChatServerMessage = { type: "links", links };
      if (client) {
        if (chat.clients.has(client)) client.send(msg);
      } else chat.broadcast(msg);
    })
    .catch((err) => console.error("[chat] links frame failed", err));
}

/** A link message landed, or a link was made or ended: push `links` to every held chat of those
    sessions, and to the Overseer's, whose pane lists every link on this host. */
export function notifyLinksChanged(sessionIds: readonly string[]): void {
  for (const fn of linksListeners) fn(sessionIds);
  const ids = new Set(sessionIds);
  for (const chat of heldChats()) {
    if (!chat.clients.size) continue;
    if (chat.overseer || ids.has(chat.harness.id)) pushLinks(chat);
  }
}

/** Who else hears a links change: the chats in processes of their own (server/chat-handle.ts). */
const linksListeners = new Set<(sessionIds: readonly string[]) => void>();
export function onLinksNotified(fn: (sessionIds: readonly string[]) => void): () => void {
  linksListeners.add(fn);
  return () => linksListeners.delete(fn);
}
/** A session's `links` rows from this server's source, for a chat that asks from its own process. */
export const linksFor = (sessionId: string, path: string): Promise<LinkedAgentInfo[]> => (linksSource ? linksSource(sessionId, path) : Promise.resolve([]));
/** This server's singleton check, for a chat that asks from its own process. */
export const singletonFor = (key: string, path: string): Promise<{ id: string; path: string; title: string } | null> =>
  singletonCheck ? singletonCheck(key, path) : Promise.resolve(null);

/** Every chat's lifecycle events, numbered across this runtime (shared/chat-runtime.ts
    ChatLifecycleEvent); the server hears them through server/chat-handle.ts. The newest are kept,
    so a consumer that missed some can ask for the ones after the last seq it saw. */
let eventSeq = 0;
const EVENTS_KEPT = 256;
const recentEvents: ChatLifecycleEvent[] = [];
const eventListeners = new Set<(event: ChatLifecycleEvent) => void>();
const LISTENER_NAME: Record<ChatLifecycleEvent["type"], string> = {
  started: "agent_start",
  settled: "agent_settled",
  receiverIdle: "receiver-idle",
  closed: "closed",
  topicEntered: "topic-entered",
  topicGone: "topic-gone",
  compacted: "compacted",
  wakes: "wakes",
};
/** Listeners run inside the event, each on its own: one that throws is logged and the rest still run. */
export function onChatEvent(fn: (event: ChatLifecycleEvent) => void): () => void {
  eventListeners.add(fn);
  return () => eventListeners.delete(fn);
}
/** The kept events with a seq above `seq`, oldest first. */
export const chatEventsSince = (seq: number): ChatLifecycleEvent[] => recentEvents.filter((e) => e.seq > seq);
export function emitChatEvent(chatId: string, type: ChatLifecycleEvent["type"], batch?: string): void {
  const event: ChatLifecycleEvent = { seq: ++eventSeq, chatId, type, at: Date.now(), ...(batch ? { batch } : {}) };
  recentEvents.push(event);
  if (recentEvents.length > EVENTS_KEPT) recentEvents.shift();
  for (const fn of eventListeners) {
    try {
      fn(event);
    } catch (err) {
      console.error(`[chat] ${LISTENER_NAME[type]} listener failed`, err);
    }
  }
}
const onEventOf = (type: ChatLifecycleEvent["type"], fn: (path: string) => void): (() => void) =>
  onChatEvent((e) => {
    if (e.type === type) fn(e.chatId);
  });
/** A hosted session started a turn (agent_start): a project's build hears it as `turn/started` (F21). */
export const onAgentStarted = (fn: (path: string) => void): (() => void) => onEventOf("started", fn);
/** A hosted runtime's turn settled or its compaction ended: a topic receiver may take its next
    batch (server/topic-delivery.ts). Called inside the event; listeners defer their own work. */
export const onReceiverIdle = (fn: (path: string) => void): (() => void) => onEventOf("receiverIdle", fn);
/** A hosted chat's compaction wrote its summary (a paired chat's reminder, server/topic-delivery.ts). */
export const onCompacted = (fn: (path: string) => void): (() => void) => onEventOf("compacted", fn);
/** A hosted chat's run settled (attention signals, tags). */
export const onAgentSettled = (fn: (path: string) => void): (() => void) => onEventOf("settled", fn);

/**
 * The model and thinking a new session opens on instead of the saved new-session defaults, for the
 * next open of that file only (a project's coding session gets its model at creation, so its file
 * never records a switch from the default first). Ignored once the session has a user message.
 */
const openingChoices = new Map<string, { model?: string; thinking?: string; fresh?: { model?: boolean; thinking?: boolean } }>();
/** The opening choice waiting for a session's first open, taken: a host that opens it elsewhere
    hands it on (§app/chat-processes). */
export function takeOpeningChoice(path: string): { model?: string; thinking?: string; fresh?: { model?: boolean; thinking?: boolean } } | undefined {
  const c = openingChoices.get(path);
  openingChoices.delete(path);
  return c;
}
/** `fresh`: open on the model and/or effort a new session would, not the ones the file records. */
export function setOpeningChoice(path: string, choice: { model?: string | null; thinking?: string | null; fresh?: { model?: boolean; thinking?: boolean } }): void {
  const c = { ...(choice.model ? { model: choice.model } : {}), ...(choice.thinking ? { thinking: choice.thinking } : {}), ...(choice.fresh ? { fresh: choice.fresh } : {}) };
  if (Object.keys(c).length) openingChoices.set(path, c);
}

const sessions = new Map<string, Promise<ChatSession>>();
/** Fully opened runtimes by canonical path (pending opens are not here), for sync busy lookups. */
const held = new Map<string, ChatSession>();

/**
 * The Claude logins file, followed from the first chat this process holds (server/claude-login-state.ts
 * followClaudeLogins): when it changes (a login renamed, its Use switched, the order, a login added or removed), every
 * held chat tells its tabs its login again, as a login entry does, so a page already open shows the new one.
 */
let loginsFollow: { dir: string; stop: () => void } | null = null;
function followLogins(): void {
  const dir = agentRoot();
  if (loginsFollow?.dir === dir) return;
  loginsFollow?.stop();
  loginsFollow = {
    dir,
    stop: followClaudeLogins(() => {
      for (const chat of heldChats()) chat.broadcast(chat.loginMessage());
    }),
  };
}

/** Close a held runtime for good (archive/close): any open tab is told to reconnect, and the
    session reopens on demand. A running turn is aborted and its workers die with it. */
export async function disposeHeldChat(path: string, message: string): Promise<boolean> {
  const chat = held.get(path);
  if (!chat || chat.disposed) return false;
  chat.broadcast({ type: "error", code: "reloaded", message });
  await chat.dispose();
  return true;
}

/** SessionSummary.pendingDialogs: live-pending extension dialogs of a chat this server holds. */
export function pendingDialogCount(path: string): number {
  const chat = held.get(path);
  return chat && !chat.disposed ? chat.pendingDialogs().length : 0;
}

/** SessionSummary.busy: this server holds the runtime and an agent run is in progress. */
export function isSessionBusy(path: string): boolean {
  const chat = held.get(path);
  return !!chat && !chat.disposed && chat.harness.isRunning();
}

/** SessionSummary.chat: a held chat's model, thinking level and mode, as its hello and `mode`
    message would say them, and its sandbox and Claude login as its last such messages did. From memory only; undefined when this server doesn't hold the chat. */
export function heldChatState(path: string): HeldChatState | undefined {
  const chat = held.get(path);
  if (!chat || chat.disposed) return undefined;
  const s = chat.modeState;
  return {
    model: chat.harness.model()?.ref ?? null,
    thinking: chat.harness.thinking(),
    mode: s.mode,
    minorModes: [...s.minorModes],
    strict: s.strict,
    applies: chat.modeApplies,
    ...chat.saidState(),
  };
}

/** Bring an opened Overseer runtime to overseer.json's model and thinking (its spec's), without the
    composer's write-back (the setting is already what it says). Stale or unauthenticated choices are skipped. */
async function syncOverseerModel(chat: ChatSession, want: Pick<SpecialSpec, "model" | "thinking">): Promise<void> {
  const harness = chat.harness;
  if (want.model && want.model !== (harness.model()?.ref ?? null) && modelAllowed(readModelPolicy(), want.model)) {
    const found = await harness.findModel(want.model).catch(() => null);
    if (found?.ok) await harness.setModel(found.model);
  }
  if (want.thinking && want.thinking !== harness.thinking() && (THINKING_LEVELS as readonly string[]).includes(want.thinking))
    harness.setThinking(want.thinking);
}

// ---- server-hosted tools: the chat's side of the loopback ----------------------------------------

/** What a server-hosted tool reads and writes of the chat that runs it, beyond its ToolCtx. In one
    process it is the chat itself; a chat in its own process sends the reads with the call and runs
    the writes and nested calls as calls back to it, within the call (§app.harness/session-special). */
export interface ServerToolChat {
  /** The active branch at the call, plus what this call appended since (root first). */
  branch(): HEntry[];
  /** Every entry of the file at the call, plus this call's appends. */
  entries(): HEntry[];
  /** Append a state record within this call. `announce`: through the special extension's own writer
      (entry_appended fires: a baton's share refresh), else the chat's state writer. Resolves to the
      new entry's id; it is the leaf after. */
  append<T>(kind: StateKind<T>, data: T, o?: { announce?: boolean }): Promise<EntryId>;
  /** A tool the chat's runtime registered (the subagents extension's), run by the chat within this
      call, with the call's own context and abort signal. */
  tool(name: string): { execute(toolCallId: string, params: unknown): Promise<ToolResult> } | undefined;
}
/** What travels with a server-hosted tool's call only while chat and server share a process. */
export interface ServerToolLocal {
  signal: AbortSignal | undefined;
  onUpdate: ToolUpdate | undefined;
  ctx: ToolCtx | undefined;
  chat: ServerToolChat;
  /** Set by the server when the run threw: the very error, for the chat to throw again. */
  error?: unknown;
}
/** The server's side of server-hosted tools (server/chat-handle.ts installs it). */
export interface ServerToolPort {
  call(call: ServerToolCall, local: ServerToolLocal): Promise<ServerToolOutcome<ToolResult>>;
}

/** A declaration's prepare rule, run by the chat (pi asks for the arguments synchronously): pure,
    from the declaration's own data. */
function prepareOf(decl: ServerToolDecl): ((args: unknown) => unknown) | undefined {
  if (decl.prepares === "owner-area") return (args) => prepareOwnerArea(decl.parameters, args);
  if (decl.prepares === "pi-edit") return piPrepare("pi-edit");
  return undefined;
}

/** Append within a server-hosted call (the chat's side of `ServerToolChat.append`): through the special
    extension's own writer when `announce`, else the chat's state writer; the new entry, now the leaf. */
export async function appendForCall(path: string, kind: string, data: unknown, announce: boolean): Promise<{ entryId: string; entry: HEntry }> {
  const chat = held.get(path);
  if (!chat || chat.disposed) throw new Error("This chat is closed.");
  const k = stateKindOf(kind);
  if (!k) throw new Error(`Unknown state kind: ${kind}`);
  let id: EntryId = "";
  if (announce) {
    const write = specialWriter(path);
    if (!write) throw new Error("This chat has no special loadout to write through.");
    write.append(k, data);
  } else id = chat.harness.state.append(k, data);
  const branch = chat.harness.branch();
  const entry = (id ? branch.find((h) => h.id === id) : undefined) ?? branch[branch.length - 1];
  if (!entry?.id) throw new Error("The entry was not written.");
  return { entryId: entry.id, entry };
}
let serverToolPort: ServerToolPort | null = null;
export function setServerToolPort(port: ServerToolPort): void {
  serverToolPort = port;
}
const portOrThrow = (): ServerToolPort => {
  if (!serverToolPort) throw new Error("This server runs no server-hosted tools.");
  return serverToolPort;
};

/**
 * A server-hosted tool as the chat registers it: its declaration (data), each run a call to the
 * server under an effect id of its own, answered with the run's outcome. The chat's turn as it stands
 * goes with the call (`attended`, `card`), and what the tool reads and writes of the chat beyond its
 * ToolCtx is the chat's own (ServerToolChat).
 */
export function serverToolSpec(chatId: string, decl: ServerToolDecl): ToolSpec {
  const { prepares: _rule, ...fields } = decl;
  const prepare = prepareOf(decl);
  return {
    ...fields,
    ...(prepare ? { prepareArguments: prepare } : {}),
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const chat = heldChat(chatId);
      if (!chat) throw new Error("This chat is closed.");
      const turns = chat.userTurns;
      const call: ServerToolCall = {
        effectId: `${chatId}#${toolCallId}#${randomUUID()}`,
        chatId,
        toolCallId,
        name: decl.name,
        params,
        attended: turns?.attended() ?? false,
        own: turns?.ownMessage() ?? false,
        card: turns?.confirmedCard() ?? null,
      };
      const local: ServerToolLocal = {
        signal,
        onUpdate,
        ctx,
        chat: {
          branch: () => [...chat.harness.branch()],
          entries: () => [...chat.harness.entries()],
          append: async (kind, data, o) => {
            if (!o?.announce) return chat.harness.state.append(kind, data);
            const write = specialWriter(chatId);
            if (!write) throw new Error("This chat has no special loadout to write through.");
            return write.append(kind, data);
          },
          tool: (name) => chat.harness.registeredTool(name) as unknown as ReturnType<ServerToolChat["tool"]>,
        },
      };
      const out = await portOrThrow().call(call, local);
      if (out.ok) return out.result;
      throw local.error ?? new Error(out.error.message);
    },
  };
}

/** The served tools whose names `which` takes, as this chat registers them (`queue_push`'s extension also
    carries any test-only one the server serves, after it). */
const servedSpecs = (chatId: string, which: (name: string) => boolean): ToolSpec[] => (servedDecls ?? []).filter((d) => which(d.name)).map((d) => serverToolSpec(chatId, d));

/** What one chat's special loadout hears of its runs, across the runtimes it builds. */
interface RunHearing {
  turns: UserTurns | null;
  tag: { next?: string };
}

/** The text of a streaming assistant message so far: its text blocks only. */
const replyTextOf = (message: unknown): string => {
  const content = (message as { content?: unknown } | null)?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((b) => b && typeof b === "object" && b.type === "text" && typeof b.text === "string")
    .map((b) => b.text as string)
    .join("");
};

/**
 * A special loadout's ear on one runtime its chat builds: the driving session's stream, as data
 * (ChatRunEvent), to the kind's `runEvent`, in the event and its tick. The person's turns are told
 * apart here, by the object their message reaches the agent as (UserTurns), and the prompt is
 * rebuilt at a run's start when the loadout's text for it changed (quirk P19).
 */
function hearRuns(
  session: HarnessSession,
  path: string,
  runs: RunHearing,
  o: { port: SpecialPort | null; replyText: boolean; prompt?: (branch: readonly HEntry[]) => string },
): void {
  const turns = runs.turns;
  turns?.watch(session);
  const emit = (event: ChatRunEvent) => {
    try {
      o.port?.runEvent(event);
    } catch (err) {
      console.error("[chat] run event listener failed", err);
    }
  };
  let prompt: string | undefined;
  session.subscribe((event) => {
    if (event.type === "run.start") {
      if (o.prompt) {
        const text = o.prompt(session.branch());
        if (text !== prompt) {
          prompt = text;
          // The SDK rebuilds the base prompt options from the loader's parts (quirk P19).
          session.refreshSystemPrompt();
        }
      }
      const tag = runs.tag.next;
      runs.tag.next = undefined;
      emit({ type: "run.start", ...(tag !== undefined ? { tag } : {}) });
    }
    if (turns?.observe(event)) emit({ type: "user.entered", card: turns.confirmedCard() });
    if (event.type === "message.update" && event.role === "assistant" && event.stream?.kind !== "thinking.sign" && o.replyText) emit({ type: "reply.text", text: replyTextOf(event.handle) });
    if (event.type === "message.end") {
      const card = event.role === "user" ? turns?.confirmedCard() : null;
      if (card) emit({ type: "user.end", card });
      emit({ type: "message.end" });
    }
    if (event.type === "entry.appended") emit({ type: "entry.appended" });
    if (event.type === "run.settled") emit({ type: "run.settled" });
  });
}

async function openSession(path: string, onDisposed: () => void, onStep: (step: string) => void): Promise<ChatSession> {
  if (!existsSync(path)) throw new Error(`Session file not found: ${path}`);
  // One writer per session file, across this server and its chat processes (§app.chat-processes/wire):
  // held from the open to the chat's dispose. Another live holder refuses as another writer does.
  let lock: WriterLock;
  try {
    lock = takeWriterLock(path, { unit: process.env.SOVA_CHAT_UNIT ?? null });
  } catch (err) {
    if (err instanceof WriterLockHeld) throw new BusyError(err.message, "recent");
    throw err;
  }
  try {
    return await openLocked(
      path,
      () => {
        lock.release();
        onDisposed();
      },
      onStep,
    );
  } catch (err) {
    lock.release();
    throw err;
  }
}

async function openLocked(path: string, onDisposed: () => void, onStep: (step: string) => void, retried = false): Promise<ChatSession> {
  // Merely opening (browsing) a session never modifies its file: the model/thinking entries pi records
  // while building it wait in `file.deferred` for the first prompt (server/harness/pi/open.ts, P1).
  onStep("open file");
  const override = cwdOverride(path);
  let file = await openPiSession(path, override, onStep);
  const sessionCwd = file.read.cwd;
  // The runtime cannot be built against a directory that is gone. Decided here, in the process the
  // chat runs in, whatever the server saw before it started (§app.shell/missing-folder-home): a
  // local folder that is gone opens in this host's home folder; what can't open is classified
  // (ConfigError, not "internal") and cheap to repeat.
  const where: OpenCwd = sessionCwd ? resolveOpenCwd(path, sessionCwd, { overridden: override !== undefined }) : { cwd: sessionCwd, fallback: null };
  if (where.fallback) {
    // pi takes the cwd when it opens the file; the header keeps the stored one (nothing is written).
    file.restoreAppends();
    file = await openPiSession(path, where.cwd, onStep);
  }
  // The chat that hosts this runtime, once bound: the vis extension is built before it exists, and
  // until bind() has resolved the chat's mode it reads the mode from the branch itself.
  const visHost: { chat?: ChatSession } = {};
  // The profile the runtime was built with (§chat.profiles/enforcement), read from the branch at
  // every build: a pick disposes the runtime, so a runtime never outlives the profile it has.
  const profile: ProfileState = { data: null, excluded: [] };
  const loadout: LoadoutState = { data: null };
  // What the chat's align mode starts with (alignLaunchOf): its record once the file has one; until
  // then the values its first build took, kept for every rebuild, and written with its first message.
  const launch: AlignLaunch = { data: null, recorded: false };
  // A special loadout's run events and the person's turns (SpecialLoadoutResult.attribution): one
  // for the chat, kept across the runtimes it builds.
  const runs: RunHearing = { turns: null, tag: {} };
  // Which keyed send each user message came from, on every session this runtime builds (§app.chat-processes/worker-instructions).
  const sendKeys = new SendKeys();
  /** The last build's special loadout, if this chat is a special kind's. */
  const last: { special: { spec: SpecialSpec; port: SpecialPort } | null } = { special: null };
  const worker = presetWorkers.get(path) ?? null;
  // Sova's engine runs this chat's modes (§chat.mode-menu/sova-runs-modes): whether modes apply to it (never to a
  // loadout that loads no extension), and the engine's handle in the runtime built last, once it announced itself.
  const modes: { applies: boolean; handle: ModesHandle | null } = { applies: true, handle: null };
  // The user's own text for its model (Settings → Models), in the runtime built last; null where none applies.
  const instructions: { handle: InstructionsHandle | null } = { handle: null };
  const build = async ({ cwd, read }: { cwd: string; read: OpenRead }): Promise<PiBuild> => {
    // Whether its folder is a project's (server/skill-descent.ts), for every kind: read at each build, so a project
    // added while the chat is open counts from its next reload.
    const inProject = await projectFactFor(path, cwd);
    builtProjectFact.set(path, inProject);
    // A worker chat (§app.chat-processes/workers) is its loadout and nothing else, its messages labelled
    // with the keys of the sends they came from (§app.chat-processes/worker-instructions).
    if (worker) {
      const b = workerBuild(worker, path, inProject);
      // A worker loads only the extensions it names, so it rarely has a look-alike; one that does keeps it only if its
      // transcript started with it (a hidden fork's copy of its parent's declarations answers as its parent's does).
      const lookalikes = (await lookalikesHidden(path)) ? LOOKALIKE_WEB_TOOLS : [];
      return {
        ...b,
        exclude: (present) => withLookalikes(b.exclude(present), lookalikes),
        // Sova's engine's handle, in a worker whose list has a mode slot (Sova's engine is there; the bridge only listens).
        // Its model's Workers text, as its start took it, last of all (whatever else it loads).
        loader: { ...b.loader, extensionFactories: [...(b.loader.extensionFactories ?? []), modesBridgeExtension((handle) => (modes.handle = handle)), ...(worker.modelInstructions ? [modelInstructionsExtension({ for: "worker", text: worker.modelInstructions }, (handle) => (instructions.handle = handle))] : [])] },
        built: (session) => (sendKeys.watch(session), b.built?.(session)),
      };
    }
    if (!launch.recorded) {
      const now = alignLaunchOf(read.state);
      if (now.recorded || launch.data === null) Object.assign(launch, now);
    }
    // The outline opt-in is declined for a session an older build marked as a group member, and
    // the FILE says so (FANOUT_MEMBER_ENTRY), not a flag threaded through acquireChat, so the
    // marker survives restarts. Nothing writes the marker any more. Everything else about the loadout — `target`,
    // the experimental claude-code switch — is the same sessionFlags() every runtime gets.
    // The Overseer (server/overseer.ts) is recognised the same way, by its marker, and gets its own
    // loadout: its prompt appended after the user's APPEND_SYSTEM.md, its sova_* tools, a tool
    // allowlist, no topic outline (nobody lists it), and its model from overseer.json.
    const kind = specialFor(read, path);
    const special = kind ? await specialOf(kind, path) : null;
    last.special = special;
    const spec = special?.spec ?? null;
    // A loadout that discovers no extension never has Sova's engine: modes don't apply to it.
    modes.applies = !spec?.loader.noExtensions;
    // A loadout that loads no extension never registers the provider itself: it waits for the
    // runtime's own start, when this process started it (the server at boot; a chat's own process).
    if (spec?.loader.noExtensions && runtimeWarm) await runtimeWarm;
    if (spec?.attribution) runs.turns ??= new UserTurns();
    // The memory minor mode's engine (§chat/memory), bound to the chat that hosts this runtime.
    const memory = () => memoryExtension(() => (visHost.chat && !visHost.chat.disposed ? visHost.chat.memoryHost() : null));
    // A special loadout, built from its spec (server/chat-special.ts): its tools and file tools are the server's.
    const built = special
      ? specialLoadout(path, special.spec, special.port, {
          tool: (decl) => toPiTool(serverToolSpec(path, decl)) as PiToolDefinition,
          memory,
          // The vis retry with no mode to ask: always on for a spec that wants it; its tool never in the loadout.
          visRetry: () =>
            visCheckExtension(() => {
              const h = visHost.chat && !visHost.chat.disposed ? visHost.chat.visCheckHost() : null;
              return h ? { ...h, drawingsOn: () => true, visToolsOn: () => false } : null;
            }),
          log: (line) => console.warn(`[chat] ${kind}: ${line}`),
          inProject,
        })
      : null;
    // An ordinary chat gets the default extensions plus the vis feedback extension
    // (server/vis-check.ts); the special loadouts keep exactly their own.
    const data = special ? null : (read.state.branch().latest(PROFILE)?.data ?? null);
    const snap = data?.profile ?? null;
    profile.data = data;
    // An extension's check chat (§app.extensions/check-chats): what it does without, fixed in its own profile.
    const check = snap && checkChatOf(snap) ? removals(snap.remove) : null;
    // The session's own context files and skills (§chat.transcript/setup-card-toggles), also read at
    // every build: a flip disposes the runtime like a pick does. Special loadouts keep their own.
    // Before its first message a chat's skills are its project's defaults with its own flips
    // (pristineLoadout); its first message fixes them (ChatSession.stampLoadout), and from then on the
    // entry alone counts: a chat started before project defaults existed (no entry) keeps every skill.
    const entry = special ? null : (read.state.branch().latest(LOADOUT)?.data ?? null);
    const started = read.branch().some((h) => h.kind === "user");
    loadout.rule = special || started ? null : (presetFolderRule.get(path) ?? (await folderRuleFor(cwd)));
    loadout.data = special ? null : check ? NOTHING_LOADS : started ? entry : pristineLoadout(entry, loadout.rule);
    loadout.baseContext = undefined;
    loadout.baseSkills = undefined;
    const overrides = special ? undefined : check ? nothingLoaded() : loadoutOverrides(loadout);
    profile.run = undefined;
    profile.limits = undefined;
    if (snap?.grant.length) {
      profile.limits = new SessionLimits(read.id, snap.limits);
      profile.run = new RunState(profile.limits);
    }
    const powers =
      snap?.grant.length && profile.run && profile.limits
        ? [sessionPowersExtension({ sessionId: read.id, cwd, title: () => titleOf(read.branch()), profile: snap, run: profile.run, limits: profile.limits, path: () => path })]
        : [];
    const outline = special || check ? false : !isFanoutMember(read);
    // The offer tool, served (its declaration came with the open) or, in this process, from the snapshot.
    const offerSpecs: ToolSpec[] = special || check ? [] : servedDecls ? servedSpecs(path, (n) => n === OFFER_TOOL) : await (await import("./session-offers-tool")).sessionOfferTools(read.id, path, cwd);
    // The card tool, the same way, when the snapshot has a type the agent may raise (§chat.transcript-cards/card-tool).
    const cardSpecs: ToolSpec[] = special || check ? [] : servedDecls ? servedSpecs(path, (n) => n === CARD_TOOL) : await (await import("./transcript-cards-tool")).sessionCardTools(read.id, path, cwd);
    // Search and Read, served (declared with the open when it is offered them) or, in this process, when its
    // transcript allows (server/web/offered.ts: a new chat, or one that started with them).
    const webSpecs: ToolSpec[] = special ? [] : servedDecls ? servedSpecs(path, isWebTool) : (await webOffered(path)) ? webTools({ path, sessionId: read.id }) : [];
    // The look-alike web tools other extensions register (server/web/offered.ts LOOKALIKE_WEB_TOOLS): left out unless its
    // transcript started with one, whatever its Web setting. A special loadout has its own allowlist.
    const lookalikes = !special && (await lookalikesHidden(path)) ? LOOKALIKE_WEB_TOOLS : [];
    // A link member's tools are fixed by its creation marker, read at every build (§mesh.links/tools).
    const linkTools = isLinkMember(read) ? "member" : "legacy";
    const named = sovaNamedKind(snap);
    // A chat Sova runs for a job of its own; one from before its file said so, by the server's word with this open.
    const sovaOwn = sovasOwnJob({ id: read.id, path, state: read.state, special: !!special, older: olderSovaJobs.has(path) ? "sova" : null }) !== null;
    return {
      ...(check ? { folderUntrusted: true as const } : {}),
      loader: built
        ? // A special chat that loads extensions (the Overseer, whose subagents start its explorers) has
          // the worker host an ordinary chat has (§app.chat-processes/workers); one that loads none of
          // the operator's (a baton, a project overseer) starts no worker and keeps its own alone.
          special!.spec.loader.noExtensions
          ? built.loader
          : {
              ...built.loader,
              extensionFactories: [
                ...(built.loader.extensionFactories ?? []),
                { name: "sova-worker-host", factory: workerHostExtension() },
                // It discovers the operator's extensions, so Sova's engine runs its modes: the engine's handle.
                modesBridgeExtension((handle) => (modes.handle = handle)),
              ],
            }
        : {
            // A check chat loads Sova's own extensions by a closed list, never what the agent dir or its settings name.
            ...(check ? { noExtensions: true, additionalExtensionPaths: checkChatExtensions(OWN_EXTENSIONS, modesEntries().entry) } : {}),
            extensionFactories: [
              ...defaultExtensionFactories(inProject, !check),
              // Its MCP servers (§app/mcp); a profile may remove them (§chat.profiles/capabilities), as every check chat's does.
              mcpExtension({
                label: () => titleOf(read.branch()),
                list: async (cwd, sandboxOn) =>
                  check || snap?.remove.includes("mcp") ? NO_MCP : askedList({ path, cwd, sandboxOn, offMcp: loadout.data?.offMcp ?? [], onMcp: loadout.data?.onMcp ?? [] }, chatHosts.mcpList ?? mcpListHere),
              }),
              // Its workers' and hidden chats' host (§app.chat-processes/workers).
              { name: "sova-worker-host", factory: workerHostExtension(check) },
              // Sova's mode engine's handle, for this chat.
              modesBridgeExtension((handle) => (modes.handle = handle)),
              visCheckExtension(() => (visHost.chat && !visHost.chat.disposed ? visHost.chat.visCheckHost() : null)),
              // What the model is sent of a `!` command (§chat.shell-mode/model): before memory, which sees it so too.
              shellModelExtension(),
              // The memory minor mode's engine (§chat/memory): idle until memory is turned on.
              memory(),
              // playbook_read, once a schedule's fire delivered a playbook here (§chat.schedules/playbook-read).
              playbookExtension(chatHosts.playbook ?? playbookHost),
              // A playbook card waiting on this chat to fill a choice: told in its own context, never in the thread.
              servedToolsExtension("sova-playbook-card-note", [], (ctx) => (chatHosts.playbookCardNote ?? playbookCardNoteHere)(ctx.sessionId), PLAYBOOK_CARD_NOTE),
              // project_verbs: its own worktrees' running instances (server/project-services/tools.ts).
              // An ordinary chat's lists only its verbs; Sova's own chats (the merge thread, its reviewers, the release chat) keep the whole tool.
              projectVerbsLoad(path, null, null, sessionVerbsSlim(snap)),
              // queue_push: every ordinary session can answer on a topic (§chat.topics/push).
              servedDecls
                ? servedToolsExtension("sova-topics", servedSpecs(path, (n) => n !== "project_verbs" && n !== QUEUE_OPEN_TOOL && n !== OFFER_TOOL && n !== CARD_TOOL && n !== CREATE_SETTINGS_TOOL && n !== REVIEW_TOOL && !TOUR_TOOLS.has(n) && !DESIGN_TOOLS.has(n) && !isWebTool(n)))
                : queuePushExtension({ sessionId: () => read.id, title: () => titleOf(read.branch()) }),
              servedVisToolsExtension("sova-tours", servedDecls ? servedSpecs(path, n => TOUR_TOOLS.has(n)) : tourTools(read.id, path), () => visHost.chat ? visHost.chat.modeState.minorModes.includes("vis") : undefined),
              // lookbook: active with explicit vis, as the tour tools are, in vis's same one tool-set change.
              ...(servedDecls ? [servedVisToolsExtension("sova-lookbook", servedSpecs(path, (n) => DESIGN_TOOLS.has(n)), () => visHost.chat ? visHost.chat.modeState.minorModes.includes("vis") : undefined)] : []),
              // sova_settings: a Create chat's settings cards (§chat.create-mode/settings-cards), active only in Create.
              servedVisToolsExtension("sova-create-settings", servedDecls ? servedSpecs(path, (n) => n === CREATE_SETTINGS_TOOL) : [createSettingsTool({ sessionId: read.id, mode: () => visHost.chat?.modeState.mode, cwd: () => cwd })], () => visHost.chat?.modeState.mode === "create"),
              // offer: this project's offers, from the session's snapshot (§chat.offers/tool). Most chats have none: no extension.
              ...(offerSpecs.length ? [servedToolsExtension("sova-session-offers", offerSpecs, (ctx) => (chatHosts.offerNote ?? offerNoteHere)(ctx.sessionId), OFFER_NOTE_MESSAGE)] : []),
              // card: this project's transcript cards (§chat/transcript-cards). Every ordinary chat hears an
              // answer given at once at its next turn, even with no tool: a script may raise a card in it.
              servedToolsExtension("sova-transcript-cards", cardSpecs, cardNoteRender((id, since, holds) => (chatHosts.cardNote ?? cardNoteHere)(id, since, holds)), CARD_NOTE_MESSAGE),
              // Search and Read (server/web/tools.ts); a profile without Web removes them by name.
              ...(webSpecs.length ? [servedToolsExtension("sova-web", webSpecs)] : []),
              ...powers,
              // Spec lookup and session review: stable declarations whatever the chat's modes.
              specToolExtension({ review: check || targetOfCwd(cwd) ? undefined : servedSpecs(path, (n) => n === REVIEW_TOOL)[0], ...(chatHosts.putCard ? { putCard: chatHosts.putCard } : {}) }),
              ...(check ? [checkToolGate(check)] : []),
              // In every chat the user talks to (never an extension's check chat), their own text for its model: last of all, so its section ends the prompt.
              ...(sovaOwn || check ? [] : [modelInstructionsExtension({ for: "main" }, (handle) => (instructions.handle = handle))]),
            ],
            ...overrides,
          },
      // The merge thread (its Sova profile): its sandbox On from its start, at the read-only level (its tools write only
      // in their tmp) and the main checkout it starts in never a writable root; the rest goes through the merge verbs.
      // Sova's own machine-facing chats (the merge thread, its reviewers, the release thread): no reply shape (§chat.mode-menu/reply-shape).
      // Those and the special loadouts (the Overseer's own chat): no built-in helper profile while no default is chosen.
      // A Transport agent's chat (§app.transport/agent): its sandbox On from its first tool call, confined to its scope.
      // A special loadout (the Overseer's own chat) keeps the long tool forms: no slim tools flag.
      flags: () => launchFlagsOf({ cwd, outline, linkTools, launch: launch.data ?? undefined, special: !!special, named, check, agent: () => agentLaunchFlags(stateRoot(), read.id, path) }),
      // Removals: the SDK's excludeTools, a filter on the registry itself, so no extension's
      // setActiveTools or re-registration brings a removed tool back.
      // The look-alikes join them, never the profile's own list (what the profile card says it removed).
      exclude: (present) => {
        profile.excluded = snap?.remove.length ? excludedTools(snap.remove, present) : [];
        if (check) profile.excluded = [...new Set([...profile.excluded, ...present.filter((t) => !checkToolAllowed(t, check))])];
        return withLookalikes(profile.excluded, lookalikes);
      },
      ...(built ? { tools: built.allow, ...(built.customTools.length ? { customTools: built.customTools } : {}) } : {}),
      // A session with no messages yet starts from the saved new-session defaults (web-defaults.ts):
      // the stored model ref is resolved against models with configured auth and the SDK clamps the
      // stored level to the model's ladder. Anything stale or unauthenticated is skipped, so a bad
      // default degrades to pi's own default instead of failing the open.
      opening: () => {
        if (read.branch().some((h) => h.kind === "user")) return null;
        const opening = openingChoices.get(path);
        openingChoices.delete(path);
        const saved = spec ? { model: spec.model ?? undefined, thinking: spec.thinking ?? undefined } : { ...loadDefaults(), ...opening };
        // A saved built-in profile's chat model opens as this Claude Code can run it.
        const defaults = { ...saved, ...(saved.model ? { model: shippedChatModel(saved.model) } : {}) };
        return {
          // A stored default the user has since turned off is stale like any other: skipped here, so
          // the session opens on pi's own default rather than on a model it would refuse to send with.
          ...(defaults.model && modelAllowed(readModelPolicy(), defaults.model) ? { model: defaults.model } : {}),
          ...(defaults.thinking && (THINKING_LEVELS as readonly string[]).includes(defaults.thinking) ? { thinking: defaults.thinking } : {}),
          ...(opening?.fresh ? { fresh: opening.fresh } : {}),
        };
      },
      forkCacheRouting: !special,
      built: (session) => {
        sendKeys.watch(session);
        // A profile without the shell can still search: pi's read-only grep, find and ls on, beside read (pi's
        // built-ins, so never in the extension registry; a name the runtime lacks is ignored by pi).
        const search = snap ? searchToolsFor(snap.remove) : [];
        const active = session.activeTools();
        if (search.some((t) => !active.includes(t))) session.setActiveTools([...active, ...search.filter((t) => !active.includes(t))]);
        if (profile.run) {
          const run = profile.run;
          run.turns.watch(session);
          session.subscribe((event) => run.observe(event));
        }
        // A special loadout hears its runs, and tells a message the user sent from every other by
        // the object it reaches the Agent as, from here: where its own watch was, so every listener
        // keeps its place in the order.
        if (special && built) {
          if (special.spec.background) markBackground(session.id);
          hearRuns(session, path, runs, {
            port: special.port,
            replyText: !!special.spec.replyText,
            ...(built.promptAtRunStart ? { prompt: built.promptAtRunStart } : {}),
          });
        }
      },
    };
  };
  const openCwd = where.cwd;
  // In the home folder for a stored folder that is gone: the agent is told (a note after its prompt's
  // own appends), and the sandbox does not make the home folder a writable root (§app.shell/missing-folder-home).
  const fallback = where.fallback;
  const placed = fallback
    ? async (o: { cwd: string; read: OpenRead }): Promise<PiBuild> => {
        const b = await build(o);
        return {
          ...b,
          promptNotes: [...(b.promptNotes ?? []), cwdFallbackNote(fallback)],
          // Its context files are its stored folder's to decide, never the home folder's (server/context-scope.ts).
          contextScopeCwd: fallback.original,
          ...(worker ? {} : { flags: () => ({ ...b.flags(), cwdNotWritable: true }) }),
        };
      }
    : build;
  try {
    // What pi is handed as the flags, kept as it reads them (the chat's hand-off record reads them back).
    const handed: { flags: OpenFlags | null } = { flags: null };
    const host = new PiChatHost(
      await file.start(openCwd, async (o) => {
        const b = await placed(o);
        return { ...b, flags: () => (handed.flags = b.flags()) };
      }),
    );
    let unregisterUsage: (() => void) | undefined;
    const chat = new ChatSession(path, host, () => {
      unregisterUsage?.();
      forgetSpecial(path);
      onDisposed();
    });
    chat.sendKeys = sendKeys;
    chat.handedFlags = () => handed.flags;
    chat.cwdFallback = fallback;
    chat.modesApply = modes.applies;
    chat.modesSource = () => modes.handle;
    // A Stop pressed before a restart still pauses its topic batches (§chat.topics/delivery).
    chat.topicsPaused = topicStore().receiverPaused(path);
    onStep("extensions start");
    try {
      await chat.bind();
      instructions.handle?.adopt(chat.harness.commandContext());
    } catch (err) {
      await chat.dispose();
      throw err;
    }
    onStep("finish");
    visHost.chat = chat;
    chat.deferredAppends = file.deferred;
    if (worker) {
      chat.workerSpec = worker;
      // Its calls are its parent's worker's in the usage ledger (the extension's env attribution, gone).
      unregisterUsage = registerUsageSession(file.read.id, {
        kind: "worker",
        ...(openCwd ? { cwd: openCwd } : {}),
        parent: worker.parent.sessionId,
        worker: worker.parent.workerId,
      });
      try {
        await bringWorkerModel(chat, worker);
      } catch (err) {
        await chat.dispose();
        throw err;
      }
      held.set(path, chat);
      followLogins();
      sessionsChanged();
      return chat;
    }
    // An ordinary chat's align launch record (a special loadout — the Overseer, a baton or project
    // overseer session — runs no align mode, so its file gets none and its hello says no flag).
    const kind = specialFor(file.read, path);
    if (!kind) {
      chat.alignLaunch = launch;
      if (!launch.recorded) chat.deferredAppends.push(() => chat.recordAlignLaunch());
    }
    chat.profileState = profile;
    chat.userTurns = runs.turns;
    chat.runTag = runs.tag;
    if (!kind && !worker) chat.loadoutState = loadout;
    // The usage ledger (llm-inflight attribution.ts): this chat's calls are its own, an Overseer's or
    // a project overseer's as `overseer`. Registered here as well as by the extension at
    // session_start, since a special loadout may not load it.
    const usageSid = file.read.id;
    if (last.special?.spec.usage === "overseer") noteUsageSession(usageSid, { kind: "overseer" });
    unregisterUsage = registerUsageSession(usageSid, { kind: "main", ...(openCwd ? { cwd: openCwd } : {}), parent: null });
    if (kind && last.special) {
      chat.special = kind;
      chat.specialSpec = last.special.spec;
      chat.specialPort = last.special.port;
      // An overseer's memory is its own switch, readable only once its kind is set: the recall tools and the
      // engine follow it from the open, so a conversation on by default starts preparing now.
      if (last.special.spec.memory) chat.memoryOpened();
    }
    // A chat process's kind is opened by its server, once the open is answered (server/chat-host.ts).
    const local = !presetSpecs.has(path);
    if (kind && kind !== "overseer" && local) await localSpecials?.opened?.(kind, chat);
    if (kind === "overseer" && last.special) {
      // A conversation that already has messages keeps the model its file records (the SDK restores
      // it); overseer.json is the Overseer's setting, so bring the runtime to it now. The appends
      // this makes are still deferred (the hold is live until `restoreAppends`), so opening writes
      // nothing, like any other open.
      await syncOverseerModel(chat, last.special.spec).catch((err) =>
        console.warn(`[overseer] model sync skipped: ${err instanceof Error ? err.message : String(err)}`),
      );
      if (local) await localSpecials?.opened?.(kind, chat);
    }
    held.set(path, chat);
    followLogins();
    sessionsChanged(); // its row now carries `chat` (heldChatState)
    return chat;
  } catch (err) {
    // The folder went between the check above and pi's own (deleted while the open ran): opened again,
    // once, so it gets the home folder like any open that finds it gone.
    if (!retried && !fallback && isMissingCwdError(err) && sessionCwd && probeFolder(sessionCwd).state === "missing") {
      file.restoreAppends();
      return openLocked(path, onDisposed, onStep, true);
    }
    const config = asConfigError(err, sessionCwd);
    throw config ?? err;
  } finally {
    file.restoreAppends();
  }
}

/** Why a worker didn't start on `model`, as its row and the chat that started it read it. */
export const workerModelNotSet = (model: string, err: unknown): string =>
  `Model ${namedModel(model)} could not be set on the worker (${err instanceof Error ? err.message : String(err)}); the task was not started. The ${providerWord(model.slice(0, model.indexOf("/")))} provider must be registered in the worker (the claude-code extension with --claude-code-provider).`;

/**
 * A worker's model when the open could not take it (a `claude-code-cli` id the catalog lacks: its
 * provider registers it at session_start, after the build), and its thinking again on that model, set
 * before any task is sent; a model that can't be set fails the start, never running on another.
 */
async function bringWorkerModel(chat: ChatSession, w: WorkerSpec): Promise<void> {
  if (!w.model || chat.harness.model()?.ref === w.model) return;
  try {
    await chat.setModelRef(w.model);
  } catch (err) {
    throw new Error(workerModelNotSet(w.model, err));
  }
  if (w.thinking) chat.setThinking(w.thinking);
}

/**
 * Get (or open) the shared runtime for a session file. Throws BusyError when a TUI owns it,
 * or (unless `force`) when another process may be writing it. Concurrent callers share one
 * open attempt; failures are not cached. `onStep` hears a new open's steps as they begin (a chat
 * process's open trail, §app.chat-processes/boot-log); an open already under way keeps its own.
 */
export async function acquireChat(path: string, force = false, onStep: (step: string) => void = () => {}): Promise<ChatSession> {
  const existing = sessions.get(path);
  if (existing) {
    const chat = await existing.catch(() => null);
    if (chat && !chat.disposed) {
      assertNotLive(path);
      if (chat.hasForeignWrites()) {
        if (!force) throw new BusyError(chat.busyMessage(), "recent");
        // "Chat anyway": our in-memory tree is stale, so reload from disk instead of appending to it.
        chat.broadcast({ type: "error", code: "reloaded", message: "Session was reloaded by another client; reconnect" });
        await chat.dispose();
      } else {
        return chat;
      }
    }
  }
  assertNotLive(path);
  // The cheap pre-checks before the expensive open (model runtime, extensions, SDK session).
  assertOpenConfig(path);
  if (!force) {
    // Shared constant with the frontend: RECENT_WRITE_MS (120s) in server/write-guard.ts.
    const age = recentForeignWriteAgeSec(path);
    if (age !== null) {
      console.warn(`[chat] ${path}: refused as modified ${age}s ago by a process we can't identify (${ownedWriteReading(path)})`);
      throw new BusyError(`modified ${age}s ago by a process we can't identify`, "recent");
    }
  }
  const forget = () => {
    if (sessions.get(path) === p) sessions.delete(path);
  };
  const p = openSession(path, forget, onStep);
  sessions.set(path, p);
  p.catch((err) => {
    // Transient failures are forgotten so the next connect retries; permanent ones are recorded so
    // it doesn't.
    if (err instanceof ConfigError) configFailures.set(path, err);
    forget();
  });
  return p;
}

/** Every fully opened runtime this server holds. Each keeps its own mode; there is no fan-out. */
export const heldChats = (): ChatSession[] => [...held.values()].filter((c) => !c.disposed);

/** The open chat for a session file (already through resolveSessionPath), for POST /api/mode?path=. */
export const heldChat = (path: string): ChatSession | undefined => heldChats().find((c) => c.path === path);

export async function disposeAllChats(): Promise<void> {
  const all = [...sessions.values()];
  sessions.clear();
  await Promise.all(all.map((p) => p.then((c) => c.dispose()).catch(() => {})));
}

export type { ChatSession };
