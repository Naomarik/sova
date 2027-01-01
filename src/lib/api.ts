import type { AccountSetup } from "../../shared/account-setup";
import type { AntigravityInfo } from "../../shared/antigravity";
import type { ChatsFolderInfo, ChatsFolderMove, ChatsFolderPreview } from "../../shared/chats-folder";
import type { AssistantInfo, AssistantOlder, AssistantView, PricedPick, VersionSummaryRow } from "../../shared/project-assistant";
import type { OrgClaudeLogin, ProjectClaudeLogin } from "../../shared/projects";
import type { ModelPick, WorkModels } from "../../shared/powers";
import type { OfferCard, ProjectOffersAnswer, SessionOffersAnswer } from "../../shared/session-offers";
import type { CardAnswerValue, CardInfo, ProjectCardsAnswer, SessionCardsAnswer } from "../../shared/transcript-cards";
import type { ProjectSettingsInfo, SettingsApplyResult, SettingsCardView, SettingsHistoryRow, SovaCardsInfo } from "../../shared/project-settings";
import type { ExtensionInspect, ExtensionsInstalled } from "../../shared/extension-loader";
import type { McpNewServer, McpProjectServers, McpServerRow, McpServers, McpSignIn } from "../../shared/mcp";
import type { ProjectSkillsView } from "../../shared/project-skills";
import type { ApprovalState, ContextApprovalSetting, ContextFilesView, FolderApprovalsView } from "../../shared/approvals";
import type { AgentCpuSet, AgentCpuState } from "../../shared/agent-cpu";
import type { KeyboardSetsAnswer, KeyboardSetsSave } from "../../shared/keyboard-sets";
import type { ProfileSaveRequest, ProfilesListing, ProfileWriteAnswer } from "../../shared/profiles";
import type { ProjectFilesAnswer } from "../../shared/project-files";
import type { DeployVerb, VerbResult } from "../../shared/project-contract";
import type { CopyLimitView, HostServicesView, ProjectServicesView, ServicesUiVerb } from "../../shared/services-view";
import type { SubagentProfilesFile, SubagentProfilesInfo } from "../../shared/subagent-profiles";
import type {
  VoiceDeviceInfo,
  VoiceStatus,
  VoiceTranscript,
  AutoTitleResponse,
  SessionTitleSettings,
  SessionTitleSettingsInfo,
  AgentsInsight,
  SessionsDirInfo,
  AttentionDigest,
  ChatModeResult,
  ProjectModeApproval,
  ProjectModeShown,
  MemoryOpen,
  MemoryOutline,
  MemorySaveResult,
  MemorySettings,
  MemorySettingsInfo,
  MemoryType,
  OverseerMemoryInfo,
  ClaudeAccountsInfo,
  ClaudePoolInfo,
  ClaudeCliStatus,
  TakenBack,
  ClaudeLoginFlowState,
  OpenAiAccountInfo,
  OpenAiLoginFlow,
  ContextInfo,
  ExtensionInfo,
  ExplanationInfo,
  FileIndex,
  FolderListing,
  GitSummary,
  RetirementView,
  WorktreesSummary,
  ModeInfo,
  ModelFavoriteResult,
  ModelInfo,
  IdeaPatch,
  OverseerIdeaDetail,
  OverseerIdeasInfo,
  OverseerAutonomy,
  OverseerInfo,
  OverseerSaveResult,
  OverseerSettings,
  OverseerSettingsInfo,
  OverseerAction,
  OverseerAbilitiesInfo,
  OverseerTodosInfo,
  TodoPatch,
  PlaybookCatalog,
  ScheduleInfo,
  SandboxApplyResult,
  AssignGroupResult,
  BatchPromptResult,
  BatchRefusal,
  SessionGroup,
  SessionHiddenWorkers,
  TeamInboxBody,
  TeamInboxView,
  SessionInsight,
  SessionSetup,
  SessionSetupFileText,
  SessionContextView,
  SessionTools,
  PairView,
  ScratchDeleteAllResult,
  ScratchDeleteResult,
  SessionSummary,
  ThemeList,
  TmpAttachment,
  TranscriptItem,
  ToolContentResponse,
  TranscriptRows,
  LightTranscript,
  UploadResult,
  UsageHistory,
  UsageHistoryStrip,
  UsageInsight,
  WebSettings,
  WebSettingsPatch,
  AlignSettingsInfo,
  WorktreesInsight,
  MeshCandidate,
  MeshHello,
  MeshLoginClaim,
  MeshLogins,
  MeshPeerEntry,
  PushDevice,
  PushInfo,
  PushSettings,
  PushSettingsInfo,
  PushSubscribeRequest,
  PushTestResult,
} from "../../shared/protocol";
import type { MeshFrontDoor, MeshLocalSettings } from "../../shared/mesh-local";
import { REACH_PATH, type LinkReachAnswer, type LinkReachBody } from "../../shared/link-reach";
import { WIRE_PARAM, type ClaudeCatalogInfo, type ChatProfileState, type ProfileSwitchResult, type ShellOutputPage, type ModelCheckStatus, type FireworksCheckStatus, type ProviderKeyRow, type ProviderKeysInfo, type ProviderKeyWrite } from "../../shared/protocol";
import { ARCHIVED_COUNT_HEADER, ARCHIVED_GLANCE_HEADER, LIST_SAVED_HEADER, LIST_SAVED_QUERY, LIST_VERSION_HEADER, parseListVersion } from "./summary-diff";
import { withLabels } from "./labels-ask";
import type { ShellDraftMode } from "./draft-save";
import type { LanPairingAdd, LanRelayPut, LanStatus } from "../../shared/mesh-lan";
import type {
  MeshAccessPut,
  MeshAccessView,
  MeshInfoView as MeshInfo,
  MeshPeersPut,
  MeshPreset,
  MeshSessionsView as MeshSessions,
} from "../../shared/mesh-access";
import type { OwnerConversation, OwnerConversationOlder, OwnerHome, OwnerLinkResult, OwnerProject, ProjectUpdate } from "../../shared/owner";
import type { NamedChange, OrgDetail, OrgsInfo, PersonHours, PersonInput, PersonPage, PersonPreview, ProfileChange } from "../../shared/orgs";
import type { EventDetail, EvidenceView, HistoryChain, HistoryPacket, HistoryPage, HistoryQuery } from "../../shared/org-history";
import type { BatonOutreach, SendLinkAnswer } from "../../shared/outreach";
import type { BatonInfo, BatonSettings, BatonTold, BatonStartInput, BatonStartResult, BatonView, GatheringAbilities, OfferLink } from "../../shared/baton";
import type { ConflictResolveInput, DecisionsInfo, PromoteResult, SpecStatus } from "../../shared/decisions";
import type { DiscardBranchPreview, DiscardBranchResult } from "../../shared/merge-queue";
import type { PipelineInfo, PipelineTimeline } from "../../shared/pipeline";
import type { OrgCosts, ProjectCost } from "../../shared/costs";
import type { UsagePerformance } from "../../shared/usage/perf";
import type { UsageTime } from "../../shared/usage/time";
import { MAX_USAGE_SESSIONS, type PricesInfo, type UsageCosts, type UsageSessionSpend, type UsageSessionsRequest, type UsageSessionsTotals, type UsageToday } from "../../shared/usage/wire";
import type { ProjectRuntimeView, VerbsChatOpened, VerbsChatStatus } from "../../shared/project-runtime";
import type { ArchiveCopies, ProjectIconInfo, ProjectList, ProjectRegistered, ProjectSummary } from "../../shared/projects";
import type { SpecDetailAnswer, SpecMetric, SpecView } from "../../shared/spec-view";
import type { SessionSpecDetail, SessionSpecView, SpecPart, SpecPartName } from "../../shared/session-spec";
import type { CodingStartInput, CodingStartResult, ItemCodeInput, ItemCodeResult, ItemSendInput, ItemSendResult, ProjectOverseerInfo, ProjectOverseerPatch, ProjectWorktrees } from "../../shared/project-overseer";
import type { HostBrowserAccessChange, HostBrowserAccessResult, HostRename, HostRenameResult, MeshDetails } from "../../shared/mesh-details";
import type { MeshResync, ResyncJob, ResyncStart } from "../../shared/mesh-resync";
import type { LinkSeen, LinkThread } from "../../shared/mesh-links";
import type { MonitorHistory, MonitorResolution, MonitorSnapshot } from "../../shared/protocol";
import type { RestartScheduled, UpdateNotes, UpdatesSettings, UpdatesState } from "../../shared/protocol";
import type { SearchSettingsInfo } from "../../shared/protocol";
import { type CleanupRequest, type CleanupResult, parseCleanupResult } from "./archive";
import type { ModelPolicy } from "./model-policy";
import type {
  DelegateOptions,
  DelegateSaveResult,
  DelegateSettings,
  DelegateSettingsInfo,
  SpecSaveResult,
  SpecSettings,
  SpecSettingsInfo,
  SummarizerSettings,
  SummarizerSettingsInfo,
} from "../../shared/protocol";
import type { TeamDefaults, TeamDefaultsInfo, TeamDefaultsSaveResult } from "../../shared/team-defaults";
import type { ProviderLimits, ProviderLimitsInfo, ProviderWaiting } from "../../shared/provider-limits";
import type { TargetInfo } from "./remote-session";
import type { BackgroundJob, SessionTitleSource } from "../../shared/protocol";
import type { AlignTriage, WorkerChecks, DecisionKeyInfo, DecisionProbeResult, DecisionSaveResult, DecisionSettings, DecisionSettingsInfo } from "../../shared/protocol";
import { TIME_SPENT_READ_ROUTE, type TimeSpentRecord } from "../../shared/time-spent";
import { FILES_OPEN_THERE } from "../../shared/document-files";
import { hostOf, hostUrl, meshReadInit, noteHost, peerBase, routeUrl } from "./mesh";
import { upgradeLegacyRows } from "./legacy-rows";
import { COMPOSER_QUERY } from "./wire-stamp";
import { onAuthorized, onUnauthorized } from "./auth";
import { backgroundReads, runWithin } from "./request-gate";
import type { PreviewList, PreviewMint, PreviewMinted, PreviewView } from "../../shared/preview-links";
import type { NetworksView, RangeCheck, TrustBody, UntrustBody } from "../../shared/networks";
import type { PlaybookCardEdits, PlaybookRunOpenBody, PlaybookRunView } from "../../shared/playbook-run";

/**
 * What a batch send can come back as. The refusal is a VALUE, not a throw: it is the route's
 * specified answer to "one of these members can't take a message", and the banner it drives is
 * the whole point of the pre-check.
 */
export type BatchOutcome =
  | { ok: true; result: BatchPromptResult }
  | { ok: false; refused: BatchRefusal[]; error?: undefined; status?: undefined }
  /** `status` so a caller can tell "the group changed under me" (400) from "the server is gone"
      (0) — the first is recoverable by re-reading the list, the second isn't. */
  | { ok: false; error: string; status: number; refused?: undefined };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The parsed error body, when there was one. A route whose refusal is part of its contract
        (the batch prompt's 409) carries its detail here rather than only in the message. */
    readonly body?: unknown,
  ) {
    super(message);
  }
}

/** A string body is JSON here (every caller passes `JSON.stringify(…)`); left unlabelled, the
    browser would send it as `text/plain`, which the server refuses for a JSON route. */
export function withJsonType(init?: RequestInit): RequestInit | undefined {
  if (typeof init?.body !== "string") return init;
  const headers = new Headers(init.headers);
  if (headers.has("Content-Type")) return init;
  headers.set("Content-Type", "application/json");
  return { ...init, headers };
}

async function request<T>(url: string, init?: RequestInit, background = false): Promise<T> {
  return (await requestWithHeaders<T>(url, init, background)).body;
}

/** `request`, with the answer's headers. `background`: a poll's or a refresh's read — it waits for one of the page's
    four background slots (lib/request-gate), never for a click. Writes and click-started reads pass it false. */
export const isBackgroundRead = (init: RequestInit | undefined, background: boolean): boolean => background && (!init?.method || init.method.toUpperCase() === "GET");

async function requestWithHeaders<T>(url: string, init?: RequestInit, background = false): Promise<{ body: T; headers: Headers }> {
  const run = () => send<T>(url, init);
  return isBackgroundRead(init, background) ? backgroundReads.run(run, init?.signal ?? undefined) : run();
}

/** The fetch itself: route, JSON error body, the gate's 401 reload. */
async function send<T>(url: string, init?: RequestInit): Promise<{ body: T; headers: Headers }> {
  let res: Response;
  try {
    // A request about a peer's session goes to that peer, through this host (lib/mesh.ts).
    res = await fetch(routeUrl(url, init?.body), withJsonType(init));
  } catch (err) {
    // A read the caller stopped (a card left, a poll replaced) keeps its own AbortError: never "not reachable".
    if (init?.signal?.aborted) throw err;
    throw new ApiError("The Sova server isn't reachable.", 0);
  }
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    let parsed: unknown;
    try {
      parsed = await res.json();
      const body = parsed as { error?: unknown };
      if (typeof body.error === "string") message = body.error;
    } catch {
      // Non-JSON error body: keep the status line.
    }
    // The gate refused this browser: show the unlock screen (or reload once, if it asked).
    if (res.status === 401) onUnauthorized(parsed);
    throw new ApiError(message, res.status, parsed);
  }
  onAuthorized();
  return { body: (await res.json()) as T, headers: res.headers };
}

export const mintAccessCode = () =>
  request<{ code: string; expiresAt: string; links?: { label: string; url: string; kind?: "tailscale" | "trusted" | "here"; secure?: boolean }[] }>("/api/auth/pair", { method: "POST" });

// ---- links that open from your phone: this computer's networks, and making a copy reachable on one ----
/** Only from the user's own click in the page (a link menu's row, or its Copy). */
export const postLinkReach = (body: LinkReachBody) => request<LinkReachAnswer>(REACH_PATH, { method: "POST", body: JSON.stringify(body) });

// ---- trusted networks (the Access page's Networks card): local-only; trusting is the page's own click ----
export const getNetworks = () => request<NetworksView>("/api/auth/networks", { cache: "no-store" });
export const checkRange = (range: string) =>
  request<RangeCheck>("/api/auth/networks/check", { method: "POST", body: JSON.stringify({ range }) });
export const trustRange = (body: TrustBody) =>
  request<NetworksView>("/api/auth/networks/trust", { method: "POST", body: JSON.stringify(body) });
export const untrustRange = (body: UntrustBody) =>
  request<NetworksView>("/api/auth/networks/untrust", { method: "POST", body: JSON.stringify(body) });
export const revealAccessToken = () => request<{ token: string }>("/api/auth/token", { cache: "no-store" });

export const listSessions = () => request<SessionSummary[]>("/api/sessions");

/** A chat's pairings in force (§app.overseer/pairs): its Paired with lines. */
export const listPairs = (sessionId: string) =>
  request<{ pairs: PairView[] }>(`/api/sessions/pairs?id=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
/** Unpair: both topics close, their waiting notes drop. */
export const unpairChats = (pairing: string) =>
  request<{ pair: PairView }>("/api/sessions/pairs/unpair", { method: "POST", body: JSON.stringify({ pairing }) });
/** Resume a paused pairing (both directions): their note counts go back to 0. */
export const resumePairing = (pairing: string) =>
  request<{ pair: PairView }>("/api/sessions/pairs/resume", { method: "POST", body: JSON.stringify({ pairing }) });
/** One of App's list reads (lib/list-reads): what it asks for, and its abort, send and progress. */
export interface SessionListRead {
  /** "open": only the rows `inOpenScope` keeps (the page's first read, until something needs the
      archived ones); "all": every row. */
  scope: "open" | "all";
  /** This page already holds a list: the server may answer from the list it holds. */
  again: boolean;
  /** The window's first read: right after a start the server may answer from its saved copy
      (`saved=1`; never sent with `again`). */
  saved?: boolean;
  signal: AbortSignal;
  /** Called when the request is sent (after any wait for a background slot): the read's hung clock starts there. */
  sent(): void;
  /** Called on the headers and on each chunk of the body, with the bytes received so far. */
  progress(bytes: number): void;
}

/** What a list read answered: its rows, the feed version, and (scope "open") how many rows the Archive
    counts that it left out, or null from a server that sends every row whatever the scope; `glance`: the
    main threads and folders it left out (lib/summary-diff `archivedGlance`), null when not said. */
export interface SessionListAnswer {
  rows: SessionSummary[];
  at: { epoch: string; version: number } | null;
  heldBack: number | null;
  glance: [number, number] | null;
  /** Answered from the server's saved copy (`X-Sova-List-Saved`): its first check comes on the feed. */
  saved: boolean;
}

/** A reload's longest wait in line behind the page's background reads before it is sent anyway: the list is the
    page, and four reads that never answer must not keep it off the screen. Five requests at most, never six: the
    escape is this one reload, and ListReads (lib/list-reads.ts) sends one read at a time, aborting a stalled one
    before it asks the next, so two escaped reloads are never open at once. */
const LIST_GATE_WAIT_MS = 5_000;

/** GET /api/sessions for App's list, read chunk by chunk so a slow link's progress shows (a hung
    read is told from a slow one by bytes arriving, not by time). An abort rejects with its own
    `AbortError`, never "not reachable". */
export async function readSessionList(r: SessionListRead): Promise<SessionListAnswer> {
  const q = new URLSearchParams();
  if (r.scope === "open") q.set("scope", "open");
  if (r.again) q.set("again", "1");
  else if (r.saved) q.set(LIST_SAVED_QUERY, "1");
  const qs = q.toString();
  const url = withLabels("/api/sessions");
  const read = () => {
    r.sent();
    return fetch(qs ? `${url}${url.includes("?") ? "&" : "?"}${qs}` : url, { signal: r.signal });
  };
  let res: Response;
  try {
    // A reload is a background refresh: it waits for a background slot, at the front of the line — the list is
    // the page, so it is not queued behind every poll — and after LIST_GATE_WAIT_MS in line it is sent anyway
    // rather than waiting behind four reads that never answer. The page's first read is the page opening.
    res = r.again ? await runWithin(read, r.signal, LIST_GATE_WAIT_MS) : await read();
  } catch (err) {
    if (r.signal.aborted) throw err;
    throw new ApiError("The Sova server isn't reachable.", 0);
  }
  r.progress(0);
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    let parsed: unknown;
    try {
      parsed = await res.json();
      const body = parsed as { error?: unknown };
      if (typeof body.error === "string") message = body.error;
    } catch {
      // Non-JSON error body: keep the status line.
    }
    // The gate refused this browser: show the unlock screen (or reload once, if it asked).
    if (res.status === 401) onUnauthorized(parsed);
    throw new ApiError(message, res.status, parsed);
  }
  onAuthorized();
  let text: string;
  const reader = res.body?.getReader();
  if (!reader) text = await res.text();
  else {
    const decoder = new TextDecoder();
    const parts: string[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      r.progress(received);
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    text = parts.join("");
  }
  r.signal.throwIfAborted();
  const rows = JSON.parse(text) as SessionSummary[];
  const held = res.headers.get(ARCHIVED_COUNT_HEADER);
  const heldBack = r.scope === "open" && held !== null && /^\d+$/.test(held) ? Number(held) : null;
  const g = heldBack === null ? null : /^(\d+),(\d+)$/.exec(res.headers.get(ARCHIVED_GLANCE_HEADER) ?? "");
  const glance: [number, number] | null = g ? [Number(g[1]), Number(g[2])] : null;
  const saved = res.headers.get(LIST_SAVED_HEADER) === "1";
  return { rows, at: parseListVersion(res.headers.get(LIST_VERSION_HEADER)), heldBack, glance, saved };
}
/** The sessions folder and home folder of this host, or of the peer `host`. */
export const sessionsDir = (host?: string | null) => request<SessionsDirInfo>(hostUrl(host, "/api/sessions/dir"));

/** A link's message thread as `host` (the pane's session's host) holds it (§mesh.links/agents-pane). */
export const fetchLinkThread = (host: string | null, linkId: string) =>
  request<LinkThread>(hostUrl(host, `/api/links/${encodeURIComponent(linkId)}/thread`), { cache: "no-store" });

/** The pane read a partner's messages up to `at`: they stop counting as unread there. */
export const markLinkSeen = (host: string | null, linkId: string, seen: LinkSeen) =>
  request<{ ok: true }>(hostUrl(host, `/api/links/${encodeURIComponent(linkId)}/seen`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(seen),
  });

/** `host`: a peer's, for New Session's Host field; left out, this host's. */
export const listCwds = (host?: string | null) => request<string[]>(hostUrl(host, "/api/cwds"));

/** Subfolders of `path` (no path: $HOME). `hidden` includes dot folders. `host`: on that peer. */
export const listFolders = (path?: string, hidden = false, host?: string | null) => {
  const q = new URLSearchParams();
  if (path) q.set("path", path);
  if (hidden) q.set("hidden", "1");
  const qs = q.toString();
  return request<FolderListing>(hostUrl(host, `/api/folders${qs ? `?${qs}` : ""}`));
};

/** `host`: a peer's models, which its own keys and policy decide; left out, this host's. */
export const listModels = (host?: string | null) => request<ModelInfo[]>(hostUrl(host, "/api/models"));

/** Star or unstar one model in the command-palette's favorites file, shared with the TUI. */
export const putModelFavorite = (ref: string, favorite: boolean, host?: string | null) =>
  request<ModelFavoriteResult>(hostUrl(host, "/api/models/favorite"), { method: "PUT", body: JSON.stringify({ ref, favorite }) });

/** The unified model policy: what may be used at all, and what subagents may additionally use
    (Settings → Models). Both halves apply everywhere — this browser, the TUI, and workers. */
export const getModelPolicy = (host?: string | null) => request<ModelPolicy>(hostUrl(host, "/api/settings/models"));

/** Replace the whole policy. It takes effect on the next model change, turn and spawn, everywhere;
    the server refuses a model it forbids, so this is a rule, not a filter. */
export const putModelPolicy = (policy: ModelPolicy) =>
  request<ModelPolicy>("/api/settings/models", { method: "PUT", body: JSON.stringify(policy) });
/** How many of each provider's requests may run at once on this device (§app.provider-limits/setting). */
/** Ollama Cloud's model list check (§app.model-levels/settings-line): its status, and Check now (answers once done). */
export const getModelCheck = () => request<ModelCheckStatus>("/api/settings/models/check");
export const getFireworksCheck = () => request<FireworksCheckStatus>("/api/settings/models/check/fireworks");
/** Answers once the check has finished; 409 when checks are off here or no key that can be checked is in use. */
export const runFireworksCheck = () => request<FireworksCheckStatus>("/api/settings/models/check/fireworks", { method: "POST" });
export const runModelCheck = () => request<ModelCheckStatus>("/api/settings/models/check", { method: "POST" });
export const getProviderLimits = () => request<ProviderLimitsInfo>("/api/settings/provider-limits");
export const putProviderLimits = (limits: ProviderLimits) =>
  request<ProviderLimitsInfo>("/api/settings/provider-limits", { method: "PUT", body: JSON.stringify({ limits }) });
/** Who waits on a provider's limit now, by session id (§app.provider-limits/waiting-shown). */
export const getProviderWaiting = () => request<ProviderWaiting>("/api/provider-limits/waiting");

/** Subagent profiles: the library and this chat's pick. All three are
    host-scoped like any session request: a peer's chat reads and writes ITS library. */
export const getSubagentProfiles = (path?: string, host?: string | null) => request<SubagentProfilesInfo>(hostUrl(host, `/api/settings/subagents${path ? `?path=${encodeURIComponent(path)}` : ""}`));
export const putSubagentProfiles = (settings: SubagentProfilesFile, host?: string | null) => request<SubagentProfilesInfo>(hostUrl(host, "/api/settings/subagents"), { method: "PUT", body: JSON.stringify(settings) });
/** Restore Previous Library: put the kept copy back as a new edit (§chat.subagent-profiles/replaced). */
export const restoreSubagentProfiles = (file: string, host?: string | null) => request<SubagentProfilesInfo>(hostUrl(host, "/api/settings/subagents/restore"), { method: "POST", body: JSON.stringify({ file }) });
/** This device's default (never synced): Make Default in Settings → Profiles writes it alone, always locally. */
export const putSubagentProfileDefault = (id: string) => request<SubagentProfilesInfo>("/api/settings/subagents/default", { method: "PUT", body: JSON.stringify({ default: id }) });
export const pickSubagentProfile = (path: string, profile: string, host?: string | null) => request<SubagentProfilesInfo>(hostUrl(host, `/api/subagents?path=${encodeURIComponent(path)}`), { method: "POST", body: JSON.stringify({ profile }) });

/** Delegate mode's routing (legacy file; Settings → Profiles edits routing per profile): which worker each kind of work goes to. */
export const getDelegateSettings = () => request<DelegateSettingsInfo>("/api/settings/delegate");

/** What each worker backend offers. Slow the first time (it asks the Claude Code CLI; cached 60s);
    a backend that can't answer comes back with `models: null`, which is not "offers nothing". */
export const getClaudeCatalog = () => request<ClaudeCatalogInfo>("/api/claude/catalog");
export const getDelegateOptions = () => request<DelegateOptions>("/api/settings/delegate/options");

/** Replace the whole routing. Delegate sessions everywhere pick it up at their next turn. */
export const putDelegateSettings = (settings: DelegateSettings) =>
  request<DelegateSaveResult>("/api/settings/delegate", { method: "PUT", body: JSON.stringify(settings) });

/** The spec writer (legacy file; Settings → Profiles edits it per profile): which worker writes draft claims and evidence while spec is on. */
export const getSpecSettings = () => request<SpecSettingsInfo>("/api/settings/spec");

/** What each worker backend offers for the writer: the same discovery as Delegate's. */
export const getSpecOptions = () => request<DelegateOptions>("/api/settings/spec/options");

/** Replace the writer (`writer: null` = none). Sessions with spec on pick it up at their next turn. */
export const putSpecSettings = (settings: SpecSettings) =>
  request<SpecSaveResult>("/api/settings/spec", { method: "PUT", body: JSON.stringify(settings) });

/** Team defaults (legacy file, read to seed Settings → Profiles): the coordinator and monitor every new team gets. */
export const getTeamDefaults = () => request<TeamDefaultsInfo>("/api/settings/team");

/** Settings → Accounts: this host's Claude logins in order, their standing, and the add-login flow. */
export const getClaudeAccounts = () => request<ClaudeAccountsInfo>("/api/claude/accounts");
/** A project's Claude login (§app.claude-logins/project-login); a peer's project is asked on its peer. */
export const getProjectClaudeLogin = (pid: string) => request<ProjectClaudeLogin>(`/api/projects/${encodeURIComponent(pid)}/claude-login`);
export const putProjectClaudeLogin = (pid: string, login: string) =>
  request<ProjectClaudeLogin>(`/api/projects/${encodeURIComponent(pid)}/claude-login`, { method: "PUT", body: JSON.stringify({ login }) });
/** An organization's Claude login for its projects. */
export const getOrgClaudeLogin = (id: string) => request<OrgClaudeLogin>(`/api/orgs/${encodeURIComponent(id)}/claude-login`);
export const putOrgClaudeLogin = (id: string, login: string) =>
  request<OrgClaudeLogin>(`/api/orgs/${encodeURIComponent(id)}/claude-login`, { method: "PUT", body: JSON.stringify({ login }) });
/** The logins of the host that holds chat `path` (the query only routes the request there). */
export const getChatClaudeAccounts = (path: string) =>
  request<ClaudeAccountsInfo>(`/api/claude/accounts?path=${encodeURIComponent(path)}`);
/** Start `claude auth login` for a new login; answers once its sign-in URL is out. */
/** Add a login, or (with `login`) sign an existing one in again on this device. */
export const startClaudeLogin = (login?: string) =>
  request<ClaudeLoginFlowState>("/api/claude/accounts/flow", { method: "POST", ...(login ? { body: JSON.stringify({ login }) } : {}) });
/** The OpenAI (ChatGPT subscription) sign-in of Settings → Accounts (§app.openai-login). */
export const getOpenAiAccount = () => request<OpenAiAccountInfo>("/api/settings/accounts/openai");
export const signOutOpenAi = () => request<OpenAiAccountInfo>("/api/settings/accounts/openai", { method: "DELETE" });
/** Start pi's sign-in, the code route first; answers once the code (or the browser route's link) is out. */
export const startOpenAiLogin = () => request<OpenAiLoginFlow>("/api/settings/accounts/openai/login", { method: "POST" });
export const getOpenAiLogin = () => request<OpenAiLoginFlow | null>("/api/settings/accounts/openai/login");
/** The browser route: the address the sign-in page ended on. */
export const sendOpenAiLoginAnswer = (text: string) =>
  request<OpenAiLoginFlow>("/api/settings/accounts/openai/login/answer", { method: "POST", body: JSON.stringify({ text }) });
export const cancelOpenAiLogin = () => request<OpenAiAccountInfo>("/api/settings/accounts/openai/login", { method: "DELETE" });
/** Settings → Accounts' API keys (§app/provider-keys): the rows (never a key), save (checked first), remove, Test, and the reveal. */
export const getProviderKeys = () => request<ProviderKeysInfo>("/api/settings/accounts/keys");
const keyUrl = (provider: string, tail = "") => `/api/settings/accounts/keys/${encodeURIComponent(provider)}${tail}`;
export const saveProviderKey = (provider: string, key: string) => request<ProviderKeyWrite>(keyUrl(provider), { method: "PUT", body: JSON.stringify({ key }) });
export const removeProviderKey = (provider: string) => request<ProviderKeyWrite>(keyUrl(provider), { method: "DELETE" });
export const testProviderKey = (provider: string) => request<ProviderKeyRow>(keyUrl(provider, "/test"), { method: "POST" });
export const revealProviderKey = (provider: string) => request<{ key: string }>(keyUrl(provider, "/reveal"), { method: "POST" });
export const setClaudePoolKeeper = (device: string) =>
  request<ClaudePoolInfo>("/api/claude/pool/keeper", { method: "PUT", body: JSON.stringify({ device }) });
export const pinClaudePoolLogin = (id: string, pin: string | null) =>
  request<ClaudePoolInfo>(`/api/claude/pool/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ pin }) });
export const returnClaudePoolLogin = (id: string) =>
  request<ClaudePoolInfo>(`/api/claude/pool/${encodeURIComponent(id)}/return`, { method: "POST" });
export const putClaudePoolOrder = (order: string[]) =>
  request<ClaudePoolInfo>("/api/claude/pool/order", { method: "PUT", body: JSON.stringify({ order }) });
/** The code the sign-in page showed; answers once Claude Code finished (or refused it). */
export const sendClaudeLoginCode = (code: string) =>
  request<ClaudeLoginFlowState>("/api/claude/accounts/flow/code", { method: "POST", body: JSON.stringify({ code }) });
export const cancelClaudeLogin = () => request<ClaudeAccountsInfo>("/api/claude/accounts/flow", { method: "DELETE" });
export const putClaudeLoginOrder = (order: string[]) =>
  request<ClaudeAccountsInfo>("/api/claude/accounts/order", { method: "PUT", body: JSON.stringify({ order }) });
export const patchClaudeLogin = (id: string, patch: { enabled?: boolean; label?: string | null }) =>
  request<ClaudeAccountsInfo>(`/api/claude/accounts/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });
export const clearClaudeLogin = (id: string) => request<ClaudeAccountsInfo>(`/api/claude/accounts/${encodeURIComponent(id)}/clear`, { method: "POST" });
export const removeClaudeLogin = (id: string) => request<ClaudeAccountsInfo>(`/api/claude/accounts/${encodeURIComponent(id)}`, { method: "DELETE" });
/** Take a login back from the linked Sova it was moved to (§app.claude-logins/move-to-linked): up to 3 minutes, while a reply there finishes. */
export const takeBackClaudeLogin = (id: string) => request<TakenBack>(`/api/claude/accounts/${encodeURIComponent(id)}/take-back`, { method: "POST" });

/** What each worker backend offers for the two roles: the same discovery as Delegate's. */
export const getTeamOptions = () => request<DelegateOptions>("/api/settings/team/options");

/** Replace the whole file. Teams created afterwards, here and in the terminal, use it. */
export const putTeamDefaults = (settings: TeamDefaults) =>
  request<TeamDefaultsSaveResult>("/api/settings/team", { method: "PUT", body: JSON.stringify(settings) });

/** Which model writes the summary line (the topic-outline extension's file; missing → its defaults). */
export const getSummarizerSettings = () => request<SummarizerSettingsInfo>("/api/settings/summarizer");

/** Replace the chain; the file's other keys stay. Sessions started afterwards, here and in the TUI, use it. */
export const putSummarizerSettings = (settings: SummarizerSettings) =>
  request<SummarizerSettingsInfo>("/api/settings/summarizer", { method: "PUT", body: JSON.stringify(settings) });

/** Settings → Summaries → Session titles: the automatic namer's switch, timing and models (Sova's own file). */
export const getSessionTitleSettings = () => request<SessionTitleSettingsInfo>("/api/settings/session-titles");

/** Replace the whole file; the sweep picks it up at once. */
export const putSessionTitleSettings = (settings: SessionTitleSettings) =>
  request<SessionTitleSettingsInfo>("/api/settings/session-titles", { method: "PUT", body: JSON.stringify(settings) });

/**
 * Name these sessions with the host's title model (§app.session-list/auto-titles). All `paths`
 * must live on one host: `request` sends them to that host, as with every path-named route.
 */
export const autoTitleSessions = (paths: string[], dryRun = false) =>
  request<AutoTitleResponse>("/api/sessions/auto-title", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(dryRun ? { paths, dryRun } : { paths }),
  });

/**
 * Regenerate one open session's title (§app.session-list/auto-titles): the auto-title route's
 * `redo` form, which may replace any title, typed ones included. `request` sends it to the
 * session's own host.
 */
export const regenerateSessionTitle = (path: string) =>
  request<AutoTitleResponse>("/api/sessions/auto-title", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ paths: [path], redo: true }),
  });

/** Settings → Summaries → Shorten long titles: this host's long auto, Overseer and older titles, never a typed one. */
export const shortenSessionTitles = (dryRun = false) =>
  request<AutoTitleResponse>("/api/sessions/shorten-titles", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(dryRun ? { dryRun } : {}),
  });

/** One session by id, listed or not (the list omits sessions with no user message). 404: no file has that id. */
export const getSessionSummaryById = (id: string) => request<SessionSummary>(withLabels(`/api/sessions/summary?id=${encodeURIComponent(id)}`));

/** The Overseer: its current file (created on first ask), old files, and the entry button's counts. */
export const getOverseer = () => request<OverseerInfo>("/api/overseer");

/** `/clear`: stops a running turn and starts a new Overseer file. Never refuses. */
export const clearOverseer = () => request<OverseerInfo>("/api/overseer/clear", { method: "POST" });

/** The Overseer's running count and its approvals and rules (§app.overseer/approvals). */
export const getOverseerAutonomy = () => request<OverseerAutonomy>("/api/overseer/autonomy");
export const revokeOverseerPermit = (id: string) =>
  request<{ ok: true }>("/api/overseer/autonomy/revoke", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });

/** The Overseer's standing notes (`overseer-notes.md`): they survive /clear. */
export const getOverseerNotes = () => request<{ text: string }>("/api/overseer/notes");
/** `base`: the notes this edit started from; the server refuses (409, with the current `text`) when
    the file holds something else by now, so an edit never deletes a note the Overseer added. */
export const putOverseerNotes = (text: string, base?: string) =>
  request<{ text: string }>("/api/overseer/notes", { method: "PUT", body: JSON.stringify(base === undefined ? { text } : { text, base }) });

/** The Overseer's ideas backlog: the ToC, every record and the link edges (no prose). */
export const getOverseerIdeas = () => request<OverseerIdeasInfo>("/api/overseer/ideas");

/** One idea with its prose, the ideas it reaches (scope) and the ones that link to it. 404: no such idea. */
export const getOverseerIdea = (id: string) => request<OverseerIdeaDetail>(`/api/overseer/idea?id=${encodeURIComponent(id)}`);

/** Edit an idea. `patch.base` = the updatedAt the edit started from: the server refuses (409, an
    IdeaConflict carrying the current detail in `ApiError.body`) when the idea changed since. */
export const patchOverseerIdea = (id: string, patch: IdeaPatch) =>
  request<OverseerIdeaDetail>(`/api/overseer/idea?id=${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });

/** The user's todos, in list order, with the open and done counts. Every write returns the whole list. */
export const getOverseerTodos = () => request<OverseerTodosInfo>("/api/overseer/todos");
/** What the Overseer can do, for its About panel (§app.overseer/about). */
export const getOverseerAbilities = () => request<OverseerAbilitiesInfo>("/api/overseer/abilities");
export const addOverseerTodo = (text: string) => request<OverseerTodosInfo>("/api/overseer/todos", { method: "POST", body: JSON.stringify({ text }) });
/** `patch.base` (sent for text edits) = the updatedAt the edit started from: the server refuses (409,
    a TodoConflict carrying the current list in `ApiError.body`) when the todo changed since. */
export const patchOverseerTodo = (id: string, patch: TodoPatch) =>
  request<OverseerTodosInfo>(`/api/overseer/todo?id=${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });
export const deleteOverseerTodo = (id: string) => request<OverseerTodosInfo>(`/api/overseer/todo?id=${encodeURIComponent(id)}`, { method: "DELETE" });
/** `ids` must be every todo exactly once (400 otherwise: the list changed meanwhile). */
export const reorderOverseerTodos = (ids: string[]) => request<OverseerTodosInfo>("/api/overseer/todos/order", { method: "PUT", body: JSON.stringify({ ids }) });
export const clearDoneOverseerTodos = () => request<OverseerTodosInfo>("/api/overseer/todos/done", { method: "DELETE" });

/** The attention digest: what needs the user, what finished, what is running (≤30 items, tier first). */
export const getAttention = () => request<AttentionDigest>("/api/overseer/attention");
/** Dismiss a chat's Needs you row, covering what waits up to `since` (§app.session-list/needs-you-dismiss). */
export const dismissNeedsYou = (path: string, since: number) => request<{ path: string; since: number }>("/api/attention/dismiss", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, since }) });
export const undoDismissNeedsYou = (path: string) => request<{ path: string; undone: boolean }>(`/api/attention/dismiss?path=${encodeURIComponent(path)}`, { method: "DELETE" });

/** Settings → Overseer. */
export const getOverseerSettings = () => request<OverseerSettingsInfo>("/api/settings/overseer");

/** Replace the Overseer's settings; model and thinking apply at once while it is idle. */
export const putOverseerSettings = (settings: OverseerSettings) =>
  request<OverseerSaveResult>("/api/settings/overseer", { method: "PUT", body: JSON.stringify(settings) });

// ---- phone notifications (Web Push; shared/protocol.ts) ----------------------------------------------

const JSON_HEADERS = { "content-type": "application/json" };

/** The server's public key, the devices (never their endpoints) and the settings. */
export const getPushInfo = () => request<PushInfo>("/api/push");
export const putPushSettings = (settings: PushSettings) =>
  request<PushSettingsInfo>("/api/push/settings", { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(settings) });
/** Add or refresh this browser's subscription. A `resync` of a removed device answers 410. */
export const postPushSubscription = (body: PushSubscribeRequest) =>
  request<PushDevice>("/api/push/subscribe", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body) });
export const deletePushSubscription = (which: { endpoint: string } | { id: string }) =>
  request<{ removed: boolean }>("/api/push/subscribe", { method: "DELETE", headers: JSON_HEADERS, body: JSON.stringify(which) });
export const sendPushTest = () => request<PushTestResult>("/api/push/test", { method: "POST", headers: JSON_HEADERS, body: "{}" });

/** Every theme the app can find — the ones it ships and the ones in the user's folder — rescanned
    per request. Never fails on an unreadable folder: that comes back as `error` with the built-ins
    still listed. */
export const getThemes = () => request<ThemeList>("/api/themes");

/** Sova's own settings (GET /api/settings): Settings → Alignment's review switch and Experimental's switches. */
export const getWebSettings = () => request<WebSettings>("/api/settings");

/** Save part of Sova's own settings; the server keeps every key the body doesn't name. */
/** Settings → Accounts → Antigravity: what agy last answered about itself, and its plan usage (server/antigravity/status.ts). */
export const getAntigravity = () => request<AntigravityInfo>("/api/settings/accounts/antigravity", { cache: "no-store" });
/** Check Again: start agy and ask it now (no model call), then read its usage. */
export const checkAntigravity = () => request<AntigravityInfo>("/api/settings/accounts/antigravity/check", { method: "POST" });
export const putWebSettings = (settings: WebSettingsPatch) =>
  request<WebSettings>("/api/settings", { method: "PUT", body: JSON.stringify(settings) });

/** Settings → General's Chats folder (server/chat-homes/move-routes.ts): where this computer keeps its chats. */
export const getChatsFolder = () => request<ChatsFolderInfo>("/api/chats-folder", { cache: "no-store" });
/** What a move of every chat to `path` would do, or why it can't. */
export const previewChatsFolder = (path: string) => request<ChatsFolderPreview>(`/api/chats-folder/preview?path=${encodeURIComponent(path)}`, { cache: "no-store" });
/** Move Chats: answers once the move has started; its progress is getChatsFolder's `move`. */
export const moveChatsFolder = (path: string) => request<{ move: ChatsFolderMove }>("/api/chats-folder/move", { method: "POST", body: JSON.stringify({ path }) });
export const cancelChatsFolderMove = () => request<{ ok: true }>("/api/chats-folder/move/cancel", { method: "POST" });

/** This machine's updates: what runs, the last check, the job. Always this host's own. */
export const getUpdates = () => request<UpdatesState>("/api/updates", { cache: "no-store" });
/** The Release Notes window's document (404 when this copy has none). */
export const getUpdateNotes = () => request<UpdateNotes>("/api/updates/notes", { cache: "no-store" });
/** Check Now: answers once the check is done. */
export const checkUpdates = () => request<UpdatesState>("/api/updates/check", { method: "POST" });
/** List the releases this copy can install (the Release dropdown): answers the state with `releases`. */
export const listUpdateReleases = () => request<UpdatesState>("/api/updates/releases", { method: "POST" });
/** Save the Updates form (a branch is looked up in Sova's repository first). */
export const putUpdatesSettings = (settings: UpdatesSettings) => request<UpdatesState>("/api/updates/settings", { method: "PUT", body: JSON.stringify(settings) });
/** Start the upgrade to `target`, the commit the last check offered; `back` confirms going back to an older release. */
export const applyUpdate = (target: string, back = false) =>
  request<UpdatesState>("/api/updates/apply", { method: "POST", body: JSON.stringify({ target, confirm: true, ...(back ? { goingBack: true } : {}) }) });
/** Restart Sova (Settings → General): 202 once its service is scheduled to restart a few seconds later. */
export const restartSova = () => request<RestartScheduled>("/api/updates/restart", { method: "POST" });

/** The align mode's writing style and Visuals (GET /api/settings/align, mode-align.json). */
export const getAlignSettings = () => request<AlignSettingsInfo>("/api/settings/align");

/** Replace the align mode's writing style and Visuals (the whole file). */
export const putAlignSettings = (settings: AlignSettingsInfo["settings"]) =>
  request<AlignSettingsInfo>("/api/settings/align", { method: "PUT", body: JSON.stringify(settings) });

/** Whether the Claude Code CLI is usable, for Settings → Accounts' status line. */
export const getClaudeCliStatus = () => request<ClaudeCliStatus>("/api/settings/claude-status");

/** Whether an account on this computer can answer a chat (lib/account-setup reads it). */
export const getAccountSetup = () => request<AccountSetup>("/api/settings/accounts/setup");

/** The session cwd's file index for @-mentions: every non-ignored file under it, relative to
    it, capped (truncated flags the cap). Cached both sides; the menu refetches when stale. */
export const fetchFileIndex = (cwd: string, host?: string | null) =>
  request<FileIndex>(hostUrl(host, `/api/files?cwd=${encodeURIComponent(cwd)}`));

/** The Playbooks dialog's catalog: shipped, the user's, and (given a local cwd) the project's.
    Never an error for a cwd it can't list — `project.state` says why instead. */
export const fetchPlaybooks = (cwd: string | null, host?: string | null) =>
  request<PlaybookCatalog>(hostUrl(host, cwd ? `/api/playbooks?cwd=${encodeURIComponent(cwd)}` : "/api/playbooks"));

/** A playbook run's card routes (the run store, keyed by run id). Start is a your-click door: only a
    click on the card calls it, with the revision the card shows. */
export function playbookRunsApi(host: string | null) {
  const post = <T>(url: string, body: unknown, method = "POST") => request<T>(hostUrl(host, url), { method, body: JSON.stringify(body) });
  const one = (id: string) => `/api/playbook-runs/${encodeURIComponent(id)}`;
  return {
    list: (path: string) => request<{ runs: PlaybookRunView[]; holding?: { id: string; title: string } | null }>(hostUrl(host, `/api/playbook-runs?path=${encodeURIComponent(path)}`), { cache: "no-store" }),
    /** One run by its id: a started run put away still answers, as its record (`closed`). */
    get: (id: string) => request<PlaybookRunView>(hostUrl(host, one(id)), { cache: "no-store" }),
    open: (body: PlaybookRunOpenBody) => post<PlaybookRunView>("/api/playbook-runs", body),
    edit: (id: string, revision: number, edits: PlaybookCardEdits) => post<PlaybookRunView>(one(id), { revision, edits }, "PATCH"),
    start: (id: string, revision: number) => post<PlaybookRunView>(`${one(id)}/start`, { revision }),
    defaults: (id: string, revision: number) => post<{ ok: true }>(`${one(id)}/defaults`, { revision }),
    close: (id: string) => request<{ ok: true }>(hostUrl(host, one(id)), { method: "DELETE" }),
  };
}

/** Approve a playbook's schedule (§chat.schedules/approval): `pin` is what the user was shown; a
    changed file refuses (409). Only a click in Sova calls this. */
export const approveSchedule = (body: { cwd: string; playbook?: string; automation?: string; pin: string }, host?: string | null) =>
  request<ScheduleInfo>(hostUrl(host, "/api/schedules/approve"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
/** Every schedule this host knows of, with its sessions (the Automations group, §app.session-list/automations). */
export const fetchSchedules = () => request<{ schedules: ScheduleInfo[] }>("/api/schedules");
/** Revoke a schedule's approval: it fires nothing more and reads Needs approval again. */
export const revokeSchedule = (id: string, host?: string | null) =>
  request<{ ok: true }>(hostUrl(host, "/api/schedules/revoke"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });

/** The default for new sessions, and what exists (GET /api/mode). */
export const getMode = (host?: string | null) => request<ModeInfo>(hostUrl(host, "/api/mode"));
/** One chat's mode with its project modes read from disk now (GET /api/mode?path=): what the menu
    shows on open, so a mode edited, removed or broken since the chat's last mode message says so. */
export const getChatMode = (path: string) => request<ChatModeResult>(`/api/mode?path=${encodeURIComponent(path)}`);

/**
 * POST /api/mode with a patch. With `path` (a session file) it switches that one chat: only it
 * follows, from its next message, the reply says how (ChatModeResult.applies), and mode.json is not
 * written. Without `path` this writes the default for new sessions instead and changes no open chat.
 * `projectModes` (the whole ON set) and `approve` take a path only: a turn-on that needs approval
 * without its hash is refused with 409, whose body (ProjectModeApprovalNeeded) is on the ApiError.
 */
export const postMode = (
  patch: { mode?: string; minorModes?: string[]; memory?: { type: MemoryType }; projectModes?: string[]; approve?: ProjectModeApproval[]; shown?: ProjectModeShown[]; approveHooks?: ProjectModeApproval[] },
  path?: string,
) =>
  request<ModeInfo | ChatModeResult>(`/api/mode${path ? `?path=${encodeURIComponent(path)}` : ""}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });

/** POST /api/mode?path=… { saveDefault: true }: that chat's OWN mode becomes the default new
    sessions start from. Nothing is switched. Returns the file as written. */
export const saveModeDefault = (path: string) =>
  request<ModeInfo>(`/api/mode?path=${encodeURIComponent(path)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ saveDefault: true }),
  });

/** The memory minor mode (§chat/memory): a chat's outline for the Session pane, the lines under one
    of its lines, Settings → Memory and the Overseer's own switch. */
export const getMemoryOutline = (path: string) => request<MemoryOutline>(`/api/memory?path=${encodeURIComponent(path)}`);
export const openMemoryLine = (path: string, id: number, n: number) =>
  request<MemoryOpen>(`/api/memory/open?path=${encodeURIComponent(path)}&id=${id}&n=${n}`);
export const getMemorySettings = () => request<MemorySettingsInfo>("/api/settings/memory");
export const getMemoryOptions = () => request<DelegateOptions>("/api/settings/memory/options");
export const putMemorySettings = (settings: MemorySettings) =>
  request<MemorySaveResult>("/api/settings/memory", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(settings) });
export const getOverseerMemory = () => request<OverseerMemoryInfo>("/api/overseer/memory");
export const putOverseerMemory = (patch: { on?: boolean; type?: MemoryType }) =>
  request<OverseerMemoryInfo>("/api/overseer/memory", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
/** A project overseer's own memory switch: the Overseer's shape. */
export const getProjectOverseerMemory = (projectId: string) => request<OverseerMemoryInfo>(`/api/projects/${encodeURIComponent(projectId)}/overseer/memory`);
export const putProjectOverseerMemory = (projectId: string, patch: { on?: boolean; type?: MemoryType }) =>
  request<OverseerMemoryInfo>(`/api/projects/${encodeURIComponent(projectId)}/overseer/memory`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });

/** POST /api/sandbox?path=… { state, on }: set that held chat's sandbox state (§chat.sandbox/states)
    from its next tool call. `on` rides along for a host whose server predates the three states
    (it reads only `on`, so Off lands as Subagents only there). "unsupported" when its runtime has
    no sandbox extension (the group isn't shown then). */
export const setSandbox = (path: string, state: "off" | "subagents" | "on") =>
  request<SandboxApplyResult>(`/api/sandbox?path=${encodeURIComponent(path)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ state, on: state === "on" }),
  });

/** A local folder (string), or a folder on a configured target; `host`: on that peer, which then holds it. */
export const createSession = (where: string | { target: string; remoteCwd: string }, host?: string | null) =>
  request<SessionSummary>(hostUrl(host, "/api/sessions"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(typeof where === "string" ? { cwd: where } : { target: where.target, remoteCwd: where.remoteCwd }),
  });

/** A scratch session (§app/new-session-dialog): always this host's, in an empty folder of Sova's own; no folder is sent. */
export const createScratchSession = (host?: string | null) =>
  request<SessionSummary>(hostUrl(host, "/api/sessions"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ scratch: true }),
  });

/** Delete one scratch session for good (POST /api/sessions/delete). A refusal throws its sentence (shared/scratch-sessions.ts). */
export const deleteScratchSession = (path: string) =>
  request<ScratchDeleteResult>("/api/sessions/delete", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path }),
  });

/** Delete All on the Scratch heading: every scratch session the server can delete now, and each it left with why. */
export const deleteAllScratchSessions = () =>
  request<ScratchDeleteAllResult>("/api/sessions/delete-scratch", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });

/** Create an independent conversation through a persisted assistant reply, on its source host. */
export const forkSession = (path: string, entryId: string) =>
  request<SessionSummary>("/api/sessions/fork", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path, entryId }),
  });

export const fetchTargets = (host?: string | null) => request<TargetInfo[]>(hostUrl(host, "/api/targets"));

/** How long the UI waits on a target's folder listing before saying so (the server bounds its own probe too). */
export const REMOTE_LIST_TIMEOUT_MS = 20_000;

/**
 * Subfolders of `path` on a target (no path: the server's default, the target's cwd or $HOME).
 * Read leniently: the server may send the local FolderListing shape or `{path, dirs}`.
 */
export async function fetchTargetFolders(target: string, path?: string, hidden = false, host?: string | null): Promise<FolderListing> {
  const q = new URLSearchParams();
  if (path) q.set("path", path);
  if (hidden) q.set("hidden", "1");
  const qs = q.toString();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REMOTE_LIST_TIMEOUT_MS);
  try {
    const raw = await request<Partial<FolderListing> & { dirs?: string[] }>(
      hostUrl(host, `/api/targets/${encodeURIComponent(target)}/folders${qs ? `?${qs}` : ""}`),
      { signal: ctrl.signal },
    );
    const at = raw.path ?? path ?? "/";
    const join = (name: string) => (at === "/" ? `/${name}` : `${at.replace(/\/+$/, "")}/${name}`);
    const entries = raw.entries ?? (raw.dirs ?? []).map((name) => ({ name, path: join(name) }));
    const parent = raw.parent !== undefined ? raw.parent : at === "/" ? null : at.replace(/\/+$/, "").replace(/\/[^/]*$/, "") || "/";
    return { path: at, parent, entries, truncated: !!raw.truncated };
  } catch (err) {
    if (ctrl.signal.aborted) throw new ApiError(`No answer within ${REMOTE_LIST_TIMEOUT_MS / 1000}s.`, 504);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** Spawns the connection agent: a seeded session that probes, verifies and writes a new target. */
export const connectTarget = (host?: string | null) =>
  request<SessionSummary>(hostUrl(host, "/api/sessions/connect"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });

/** Moves a web-spawned session to the Archive region (true) or back to the top (false). */
/** `deleted`: archiving an empty husk deleted its file instead (§app.session-list/archive-org-guard).
    `notCompressed`: archived, but its chat couldn't be compressed yet (§app.session-list/archive-compression). */
export const setSessionArchived = (path: string, archived: boolean) =>
  request<SessionSummary & { deleted?: true; notCompressed?: true }>("/api/sessions/archive", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path, archived }),
  });

/**
 * Renames a session, or clears the user's title with `null` so the derived one (its first user
 * message) comes back. Sova's own store — the session's .jsonl is never written, so a session
 * open in a TUI can be renamed too.
 */
export const setSessionTitle = (path: string, title: string | null, source?: SessionTitleSource) =>
  request<SessionSummary>("/api/sessions/title", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(source ? { path, title, source } : { path, title }),
  });

/** The sidebar's user-made groups, in creation order. */
export const listSessionGroups = () => request<SessionGroup[]>("/api/session-groups");

/** Profiles (§chat/profiles): what a folder can use, one pick, approving and hiding, and saving the
    session's model, effort and subagent pick as a new profile of yours (the one profile file written). */
export type ProfilePickRef = { source: "sova" | "user" | "project" | "library"; id: string };
/** `path`: the chat Settings is open for, so the listing names the profile in effect for it (`thisChat`). */
export const fetchProfiles = (cwd?: string | null, host?: string | null, path?: string | null) => {
  const q = [cwd ? `cwd=${encodeURIComponent(cwd)}` : "", path ? `path=${encodeURIComponent(path)}` : ""].filter(Boolean).join("&");
  return request<ProfilesListing>(hostUrl(host, `/api/profiles${q ? `?${q}` : ""}`), { cache: "no-store" });
};
export const pickProfile = (path: string, profile: ProfilePickRef | { remove: string[]; grant: string[]; from?: ProfilePickRef } | null) =>
  request<{ ok: true }>("/api/sessions/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, profile }) });
/** Save Current As Profile: this session's model, effort and subagent pick as a new profile of yours; answers with the listing. */
export const saveCurrentProfile = (path: string, label: string, cwd?: string | null) =>
  request<ProfilesListing & { savedKey?: string }>("/api/profiles/save-current", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, label, ...(cwd ? { cwd } : {}) }) });
/** Approve a project profile's powers, exactly the ones shown (§chat.profiles/trust). */
export const approveProfile = (cwd: string, p: { id: string; grant: string[] }) =>
  request<ProfilesListing>("/api/profiles/approve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cwd, id: p.id, grant: p.grant }),
  });
// ── Joined profiles, the chat side (§chat.profiles/switch, §chat.profiles/default) ──────────────
/** Switch this chat's whole Models part to a joined profile (its id, or "off"): now, or when the
    running reply ends. A refusal (400/409/404) carries the reason in its error and changes nothing. */
export const switchProfile = (path: string, profile: string, host?: string | null) =>
  request<ProfileSwitchResult>(hostUrl(host, `/api/sessions/profile-switch?path=${encodeURIComponent(path)}`), { method: "POST", body: JSON.stringify({ profile }) });
/** Update {name}: this chat's model, effort, mode and add-on modes into its profile (the server takes
    the chat's); a built-in profile's first update makes it yours. Answers the fresh listing; refused for Off, a project's file or one that can't be read. */
export const updateProfileFromChat = (path: string, cwd?: string | null) =>
  request<ProfileWriteAnswer & { warnings?: string[] }>("/api/profiles/update-from-chat", { method: "POST", body: JSON.stringify({ path, ...(cwd ? { cwd } : {}) }) });
/** Cancel Switch: drop the switch waiting for the reply to end. */
export const cancelProfileSwitch = (path: string, host?: string | null) =>
  request<{ cancelled: boolean; state: ChatProfileState }>(hostUrl(host, `/api/sessions/profile-switch?path=${encodeURIComponent(path)}`), { method: "DELETE" });
/** Make a joined profile (its key) this computer's default (Settings → Profiles' Make Default). Answers the fresh listing. */
export const putDefaultProfile = (body: { key: string; cwd?: string | null }) =>
  request<ProfilesListing>("/api/profiles/default", { method: "PUT", body: JSON.stringify({ ...body, cwd: body.cwd ?? undefined }) });

export const setProfileHidden = (key: string, hidden: boolean, cwd?: string | null) =>
  request<ProfilesListing>("/api/profiles/hidden", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, hidden, ...(cwd ? { cwd } : {}) }) });
/** Settings → Profiles' writes (§chat.profiles/joined): one of yours, both halves, each through its own
    writer; a new one when `key` is absent. Each answers the fresh listing for `cwd`. */
export const saveMyProfile = (body: ProfileSaveRequest) =>
  request<ProfileWriteAnswer>("/api/profiles/mine", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
/** Delete one of yours; refused for the default, and a library half another profile links stays. */
export const deleteMyProfile = (key: string, cwd?: string | null) =>
  request<ProfileWriteAnswer>("/api/profiles/mine/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, ...(cwd ? { cwd } : {}) }) });
/** Reset to Defaults: delete the profile of yours taking a built-in one's place (the default too), so the built-in is back. */
export const resetMyProfile = (key: string, cwd?: string | null) =>
  request<ProfileWriteAnswer & { warnings?: string[] }>("/api/profiles/mine/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, reset: true, ...(cwd ? { cwd } : {}) }) });
/** A new session in `cwd` with a profile picked; nothing is sent (the chip's Run Again). */
/** `where`: a folder, or a new scratch session's own (Run Again from a scratch session). */
export const startProfileSession = (where: { cwd: string } | { scratch: true }, profile: ProfilePickRef) =>
  request<SessionSummary>("/api/sessions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...where, profile }) });

export const createSessionGroup = (name: string) =>
  request<SessionGroup>("/api/session-groups", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });

/**
 * Renames and/or reorders and/or (re)labels a group's members. Every field is optional, at least
 * one is required, and `order` is ALWAYS the whole array of session ids: the server reads it as
 * "these first, in this order; everything left out keeps its relative order behind them", so a
 * one-id order would silently move that member to the front. Ids that are not in the group are
 * ignored — they race with assign.
 */
export const patchSessionGroup = (id: string, patch: { name?: string; order?: string[]; labels?: { id: string; label: string | null }[] }) =>
  request<SessionGroup>(`/api/session-groups/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });

export const renameSessionGroup = (id: string, name: string) => patchSessionGroup(id, { name });

/** The group's members in display order (`SessionGroup.members`), as session ids. */
export const reorderSessionGroup = (id: string, order: string[]) => patchSessionGroup(id, { order });

/** Deletes the group and its assignments; the sessions themselves are untouched. */
export const deleteSessionGroup = (id: string) =>
  request<{ ok: true }>(`/api/session-groups/${encodeURIComponent(id)}`, { method: "DELETE" });

/**
 * Puts one session in a group, or takes it out of the one it's in (`null`).
 *
 * `label` sets the session's label in the group it lands in, `null` clears it, and leaving it out
 * keeps the label it already had — a session moved between groups carries its metadata with it.
 * `index` is where it lands in the member order (0 first, omitted or past the end = the end), so
 * an undo restores the label AND the place in one write that can't half-succeed. It is ignored
 * when ungrouping, and ignored for a session already in that group: assign never reorders in
 * place, `PATCH {order}` is the reposition. It never deletes a group, emptied or not.
 */
export const assignSessionGroup = (path: string, groupId: string | null, opts?: { label?: string | null; index?: number }) =>
  request<AssignGroupResult>("/api/session-groups/assign", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      path,
      groupId,
      ...(opts?.label === undefined ? {} : { label: opts.label }),
      ...(opts?.index === undefined ? {} : { index: opts.index }),
    }),
  });

/**
 * Removal by session id, for a member whose FILE is gone (gone from disk):
 * the path form 404s when there is no file to resolve, but the pane's `Remove From Group` still
 * has to work, so the route takes `id` for unassignment only. Same response shape as the path
 * form.
 */
export const unassignSessionById = (id: string) =>
  request<AssignGroupResult>("/api/session-groups/assign", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id, groupId: null }),
  });

/**
 * The shared follow-up: one request, the server prompts every member in GROUP order.
 *
 * The 409 is part of this route's contract, not an exception — every member is checked before any
 * is prompted, and one unavailable member refuses the whole batch having sent NOTHING. So it comes
 * back as a value the caller must handle, rather than a throw it might not. `members` is the
 * user's explicit subset ("Send to the rest"), never inferred here or on the server.
 *
 * `sent` means ACCEPTED, not answered: the route returns once every prompt is queued. A member
 * that fails after acceptance reports in its own pane, over its own socket, never in this body.
 */
export async function promptSessionGroup(id: string, text: string, members?: string[]): Promise<BatchOutcome> {
  try {
    const result = await request<BatchPromptResult>(`/api/session-groups/${encodeURIComponent(id)}/prompt`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(members ? { text, members } : { text }),
    });
    return { ok: true, result };
  } catch (err) {
    const refused = err instanceof ApiError && err.status === 409 ? refusalsOf(err.body) : null;
    if (refused) return { ok: false, refused };
    return { ok: false, error: (err as Error).message, status: err instanceof ApiError ? err.status : 0 };
  }
}

/** The 409's members, or null when the body isn't the shape this route promises. */
function refusalsOf(body: unknown): BatchRefusal[] | null {
  if (typeof body !== "object" || body === null) return null;
  const list = (body as { refused?: unknown }).refused;
  if (!Array.isArray(list) || list.length === 0) return null;
  return list.every((r) => typeof r === "object" && r !== null && typeof (r as BatchRefusal).code === "string")
    ? (list as BatchRefusal[])
    : null;
}

/** POST /api/sessions/cleanup `{ mode:"paths" }`: named session paths, e.g. one archived row. */
export type PathsCleanupRequest = { mode: "paths"; paths: string[]; action?: "compress" };

/** One cleanup response, read leniently (`parseCleanupResult`), plus what paths mode refused. */
export interface CleanupResponse extends CleanupResult {
  /** paths mode: one entry per refused path with its reason; null when none, or not sent. */
  refused: { path: string; reason: string }[] | null;
}

/** Reads the paths mode's refusal list leniently; anything else reads as null. */
const refusedEntries = (raw: unknown): CleanupResponse["refused"] => {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const list = (raw as Record<string, unknown>).refused;
  if (!Array.isArray(list)) return null;
  const out: { path: string; reason: string }[] = [];
  for (const e of list) {
    if (typeof e !== "object" || e === null || Array.isArray(e)) continue;
    const o = e as Record<string, unknown>;
    if (typeof o.path === "string" && typeof o.reason === "string") out.push({ path: o.path, reason: o.reason });
  }
  return out;
};

/**
 * Deletes archive sessions by age or empty "husks", or
 * the named, ARCHIVED sessions of `paths` mode. With `dryRun` nothing is deleted and the result says
 * what would be. Read leniently: the server may send fewer fields.
 */
export const cleanupSessions = (req: CleanupRequest | PathsCleanupRequest, dryRun: boolean): Promise<CleanupResponse> =>
  request<unknown>("/api/sessions/cleanup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...req, dryRun }),
  }).then((raw) => ({ ...parseCleanupResult(raw), refused: refusedEntries(raw) }));

/** Rows and live events in the harness contract's words (WireVersion): a server that predates it
    ignores this and sends wire 1, which the readers map (shared/wire-v1.ts). */
const WIRE = `${WIRE_PARAM}=2`;

/** A peer session's items name files on that peer (images it attached): their bytes come from it
    too. A peer on an older Sova sends its rows in the old shape (lib/legacy-rows). */
function noteAttachmentsHost(path: string, items: TranscriptItem[]): TranscriptItem[] {
  const host = hostOf(path);
  if (!host) return items;
  for (const item of items) for (const a of item.attachments ?? []) noteHost(a.path, host);
  return upgradeLegacyRows(items);
}

/** The session pane's light rows (LightTranscript): the whole branch, or, with `after`, only the rows
    after the copy's last one while the server still has the row set it came from (`set`). Additive: a
    server that predates the ask ignores it and answers the whole branch. `signal` aborts the read. */
export const fetchTranscriptLight = (path: string, after?: { after: string; set?: string }, signal?: AbortSignal) => {
  const q = new URLSearchParams({ path, view: "light" });
  if (after) {
    q.set("after", after.after);
    if (after.set) q.set("set", after.set);
  }
  q.set(WIRE_PARAM, "2");
  return request<LightTranscript>(`/api/transcript?${q}`, signal ? { signal } : undefined).then((r) => ({ ...r, items: noteAttachmentsHost(path, r.items) }));
};

/** The transcript plus its context-window fill (null when unknown or stale). */
export const fetchTranscriptWithContext = (path: string) =>
  request<{ items: TranscriptItem[]; context: ContextInfo | null }>(`/api/transcript?path=${encodeURIComponent(path)}&${WIRE}`).then((r) => ({
    items: noteAttachmentsHost(path, r.items),
    context: r.context ?? null,
  }));

/** What GET /api/transcript's rows can ask for (TranscriptRows in shared/protocol.ts). */
export type RowsAsk = { tail: true } | { before: string; from?: string; explain?: string; chars?: number } | { from: string };

/** Rows of a session's branch (lib/older-rows), or why not: the branch moved under the list, or the
    target isn't on it. */
export async function fetchTranscriptRows(path: string, ask: RowsAsk, leaf?: string | null): Promise<TranscriptRows | { code: "moved" | "missing" }> {
  const q = new URLSearchParams({ path });
  for (const [k, v] of Object.entries(ask)) q.set(k, v === true ? "1" : String(v));
  if (leaf) q.set("leaf", leaf);
  q.set(WIRE_PARAM, "2");
  try {
    const r = await request<TranscriptRows>(`/api/transcript?${q}`);
    return { ...r, items: noteAttachmentsHost(path, r.items) };
  } catch (err) {
    const code = err instanceof ApiError ? (err.body as { code?: unknown } | undefined)?.code : undefined;
    if (code === "moved" || code === "missing") return { code };
    throw err;
  }
}

/** Whose rows a tool's content is asked of: a pi session file, or a Claude Code worker's own
    session; `host` is the peer holding it (a worker's transcript lives on its parent's host). */
export type ToolSource = { kind: "pi"; path: string; host?: string | null } | { kind: "claude"; sessionId: string; host: string | null };

/** The whole arguments and output of tool rows (GET /api/transcript/tool), by row id; a row the
    branch doesn't hold is absent. At most TOOL_CONTENT_MAX_IDS ids. */
export function fetchToolContent(source: ToolSource, ids: readonly string[]): Promise<ToolContentResponse> {
  const q = new URLSearchParams(source.kind === "pi" ? { path: source.path } : { claude: source.sessionId });
  q.set("ids", ids.join(","));
  return request<ToolContentResponse>(hostUrl(source.host ?? null, `/api/transcript/tool?${q}`));
}

/**
 * A transcript's newest rows for keeping in memory (lib/recent-preload): the same read-only GET, with its size
 * (the body's length, else the JSON's characters) for the memory budget. `fits` sees the
 * announced length before the body comes: when it says no, the download stops there and the
 * answer is just the size.
 */
export async function fetchTranscriptForCache(
  path: string,
  fits: (size: number) => boolean,
): Promise<(TranscriptRows & { size: number }) | { tooBig: number }> {
  const aborter = new AbortController();
  // The newest rows only, as a view's hello carries them (TranscriptRows): the view fetches the
  // rest when it wants them (lib/older-rows).
  const res = await fetch(routeUrl(`/api/transcript?path=${encodeURIComponent(path)}&tail=1&${WIRE}`), { signal: aborter.signal });
  if (res.status === 401) onUnauthorized(await res.json().catch(() => undefined));
  if (!res.ok) throw new ApiError(`${res.status} ${res.statusText}`, res.status);
  const announced = Number(res.headers.get("content-length")) || 0;
  if (announced && !fits(announced)) {
    aborter.abort();
    return { tooBig: announced };
  }
  const text = await res.text();
  const rows = JSON.parse(text) as TranscriptRows;
  // A server that predates the rows sends the whole branch: nothing above it.
  return {
    items: noteAttachmentsHost(path, rows.items),
    older: rows.older ?? 0,
    olderSummary: rows.olderSummary ?? { inputs: [], messages: 0, replies: false },
    size: announced || text.length,
  };
}

/** The composer draft stored for a session; `text: null` when there is none. The server has
    already dropped attachments whose file is gone. */
export const fetchDraft = (path: string) =>
  request<{ text: string | null; attachments?: UploadResult[]; mode?: ShellDraftMode; updatedAt: string | null }>(
    `/api/sessions/draft?path=${encodeURIComponent(path)}`,
    { cache: "no-store" },
  ).then((r) => {
    const attachments = r.attachments ?? [];
    const host = hostOf(path);
    if (host) for (const a of attachments) noteHost(a.path, host);
    return { text: r.text, attachments, ...(r.mode === "shell" || r.mode === "private" ? { mode: r.mode } : {}), updatedAt: r.updatedAt };
  });

/** Stores a session's draft; blank text with no attachments deletes it. `keepalive` lets the
    write outlive a page that is being hidden or closed; `mode` keeps a shell-mode command's mode. */
export const putDraft = (path: string, text: string, attachments: UploadResult[], opts: { keepalive?: boolean; mode?: ShellDraftMode } = {}) =>
  request<{ ok: true }>("/api/sessions/draft", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path, text, attachments, ...(opts.mode ? { mode: opts.mode } : {}) }),
    keepalive: opts.keepalive,
  });

/** A page of a saved shell row's whole output (ShellOutputPage); a 404 `gone` once its file is deleted
    (its chat was archived). */
export const fetchShellOutput = (path: string, entry: string, from = 0) =>
  request<ShellOutputPage>(
    `/api/sessions/shell-output?path=${encodeURIComponent(path)}&entry=${encodeURIComponent(entry)}&from=${from}`,
    { cache: "no-store" },
  );

/** Stores an image in the session's attachments folder the moment it's attached, so it survives
    a reload as part of the draft; the prompt text then names its path. */
export const uploadImage = (file: Blob, sessionPath: string) =>
  request<UploadResult>(`/api/upload?draft=${encodeURIComponent(sessionPath)}`, {
    method: "POST",
    headers: { "content-type": file.type },
    body: file,
  }).then((u) => {
    // Stored on the session's own host: its preview, delete and send all go there.
    noteHost(u.path, hostOf(sessionPath));
    return u;
  });

/** Deletes a draft attachment the user removed. Only files in the attachments folder qualify. */
export const deleteAttachment = (path: string) =>
  request<{ ok: true }>(`/api/attachment?path=${encodeURIComponent(path)}`, { method: "DELETE" });

export const fetchUsage =() => request<UsageInsight>("/api/insights/usage");

/** Fetch every provider's usage now and rewrite the shared cache; resolves to the new insight. */
export const refreshUsage = () => request<UsageInsight>("/api/insights/usage/refresh", { method: "POST" });
/** One Usage chart's recorded readings (§app.insights/usage-burn); `at` is the window's anchor (its declared start, else its reset). */
export const fetchUsageHistory = (series: string, window: string, at: number | null) =>
  request<UsageHistory>(`/api/insights/usage/history?series=${encodeURIComponent(series)}&window=${encodeURIComponent(window)}${at !== null ? `&at=${at}` : ""}`);
/** A 5-hour meter's strip: its last 30 days of closed windows, summaries only (§app.insights/usage-burn). */
export const fetchUsageStrip = (series: string, window: string) =>
  request<UsageHistoryStrip>(`/api/insights/usage/history?series=${encodeURIComponent(series)}&window=${encodeURIComponent(window)}&strip=1`);

/** GET /api/insights/agents as the browser keeps it: `tokensAsked` (browser-side only) says the request
    asked for `tokens`, so a missing field means an older server only then (§app.insights/session-token-rate). */
export type AgentsAnswer = AgentsInsight & { tokensAsked?: true };

/** `tokens`: ask for each row's output tokens too (only while the Agents board is shown). */
export const fetchAgents = async (opts: { tokens?: boolean } = {}): Promise<AgentsAnswer> => {
  if (!opts.tokens) return request<AgentsInsight>("/api/insights/agents");
  const a = await request<AgentsInsight>("/api/insights/agents?tokens=1");
  return { ...a, tokensAsked: true };
};

/** The git worktrees of the named sessions (the Agents board's visible rows). */
export const fetchWorktrees = (paths: readonly string[]) =>
  request<WorktreesInsight>(`/api/insights/worktrees?paths=${encodeURIComponent(paths.join(","))}`);

/** Installed extensions (the manifest), each with its backend's cached health. */
export const fetchExtensions = () => request<ExtensionInfo[]>("/api/extensions");

/** Every /explain artifact in the store, newest first (they're kept forever). */
export const fetchExplanations = () => request<ExplanationInfo[]>("/api/explanations");

export const fetchSessionInsight = (path: string, signal?: AbortSignal, background = false) =>
  request<SessionInsight>(`/api/insights/session?path=${encodeURIComponent(path)}`, { signal }, background);

/** The workers the session's live record doesn't list, read from its file on request. */
export const fetchHiddenWorkers = (path: string) =>
  request<SessionHiddenWorkers>(`/api/insights/session/workers?path=${encodeURIComponent(path)}`);

/** One team member's inbox, read-only (§app.subagents-pane/member-inbox): its items, newest first,
    without bodies. Polled while the pane's Inbox tab is open. */
export const fetchTeamInbox = (path: string, teamId: string, workerId: string) =>
  request<TeamInboxView>(`/api/insights/session/inbox?path=${encodeURIComponent(path)}&team=${encodeURIComponent(teamId)}&worker=${encodeURIComponent(workerId)}`);
/** One inbox item's whole message, read when it is opened. */
export const fetchTeamInboxBody = (path: string, teamId: string, workerId: string, id: string) =>
  request<TeamInboxBody>(
    `/api/insights/session/inbox?path=${encodeURIComponent(path)}&team=${encodeURIComponent(teamId)}&worker=${encodeURIComponent(workerId)}&item=${encodeURIComponent(id)}`,
  );

/** A chat's running background jobs and its workers' (§app.background-jobs/pane). Starts no chat. */
export const fetchSessionJobs = (path: string) => request<{ jobs: BackgroundJob[] }>(`/api/sessions/jobs?path=${encodeURIComponent(path)}`);

/** Stop one background job: 15 s to finish, then the rest ends. Never starts or wakes the chat.
    `sessionId` names a worker's job (the job's own `sessionId`). */
export const stopSessionJob = (path: string, id: string, sessionId?: string) =>
  request<{ ok: true; id: string; ended: boolean }>("/api/sessions/jobs/stop", {
    method: "POST",
    body: JSON.stringify({ path, id, ...(sessionId ? { sessionId } : {}) }),
  });

/** The repository around a session's folder (read-only git). `fresh` skips the server's ~10s cache.
    Use loadGitSummary (lib/git-summary.ts), which shares a request already running. `background`: the
    Repository section's own refresh (never the setup card's first read, which a click started). */
export const fetchGitSummary = (path: string, fresh = false, signal?: AbortSignal, background = false) =>
  request<GitSummary>(`/api/sessions/git?path=${encodeURIComponent(path)}${fresh ? "&fresh=1" : ""}`, { signal }, background);

/** A session's Time Spent record, from the computer hosting it (§app.subagents-pane/time-spent-record). */
export const fetchTimeSpent = (path: string) => request<TimeSpentRecord>(`${TIME_SPENT_READ_ROUTE}?path=${encodeURIComponent(path)}`);

/** What pi loads for a session (context files, offered skills, system-prompt files), read for its
    folder. `fresh` skips the server's cache. `signal` stops the card's read when it is left. */
export const fetchSessionSetup = (path: string, fresh = false, signal?: AbortSignal) =>
  request<SessionSetup>(`/api/sessions/context?path=${encodeURIComponent(path)}${fresh ? "&fresh=1" : ""}`, { signal });
/** One file the session's setup lists, as text (§chat.transcript/setup-card-open-file). Never cached. */
export const fetchSetupFile = (path: string, file: string) =>
  request<SessionSetupFileText>(`/api/sessions/context/file?path=${encodeURIComponent(path)}&file=${encodeURIComponent(file)}`);
/** The text of one document this chat read, wrote or was pointed at by the user (server/session-file.ts). Never cached.
    Only of a chat on this computer: another computer's is refused here, with nothing asked of either. */
export const fetchSessionFile = async (path: string, file: string) => {
  if (hostOf(path)) throw new ApiError(FILES_OPEN_THERE, 403);
  return request<SessionSetupFileText>(`/api/sessions/file?path=${encodeURIComponent(path)}&file=${encodeURIComponent(file)}`);
};
/** What fills a chat's context window now, for the Context tab; a worker by its own session file. Never cached.
    `background`: the tab's refresh behind the user. */
export const fetchSessionContextView = (path: string, background = false) =>
  request<SessionContextView>(`/api/sessions/context-view?path=${encodeURIComponent(path)}`, undefined, background);
/** The tools a held chat declares to its model now (§chat.transcript/setup-card-tools). Never cached. */
export const fetchSessionTools = (path: string, signal?: AbortSignal) => request<SessionTools>(`/api/sessions/tools?path=${encodeURIComponent(path)}`, { signal });
/** Switch a new session's context files and skills (§chat.transcript/setup-card-toggles): the
    whole off set; the answer is the card's fresh read of the rebuilt runtime. */
export const setSessionLoadout = (path: string, offContext: string[], offSkills: string[], mcp: { offMcp: string[]; onMcp: string[] } = { offMcp: [], onMcp: [] }) =>
  request<SessionSetup>("/api/sessions/loadout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, offContext, offSkills, ...mcp }) });

/** The worktrees of a session's repository, counted (§chat.worktrees/cleanup). */
export const fetchWorktreesSummary = (path: string) => request<WorktreesSummary>(`/api/worktrees/summary?path=${encodeURIComponent(path)}`);
/** What retirement did and holds in a project (§chat.worktrees/retirement): every retired row with `all`. */
export const fetchRetirement = (root: string, all = false) => request<RetirementView>(`/api/worktrees/retirement?root=${encodeURIComponent(root)}${all ? "&all=1" : ""}`);
/** Removes a finished worktree's folder and branch, pinning its last commit (an install that retires nothing: the row
    offers it only when the server says `removable`). A refusal throws its reason. */
export const removeWorktree = (path: string) =>
  request<{ ok: true; path: string; branch: string; branchDeleted: boolean }>("/api/worktrees/remove", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path }) });
/** Discard Branch…'s answer: the dry run's preview, the discard's steps, or why it went nowhere ("refused": it can't go
    now; "changed": its files changed since the preview, nothing was deleted). */
export type DiscardAnswer =
  | { kind: "preview"; preview: DiscardBranchPreview }
  | { kind: "result"; result: DiscardBranchResult }
  | { kind: "refused" | "changed"; message: string };
/** Discard Branch… (page only): `dryRun` previews what goes; without it, deletes the folder and the branch and archives
    its chat, unless the files changed since the preview whose `digest` it sends. A refusal its contract names comes back
    as an answer; anything else throws. */
export async function discardBranch(project: string, body: { branch: string; commit: string; dryRun?: true; digest?: string }): Promise<DiscardAnswer> {
  try {
    const r = await request<DiscardBranchPreview | DiscardBranchResult>(`/api/merge-queue/projects/${encodeURIComponent(project)}/discard-branch`, jsonInit("POST", body));
    return body.dryRun ? { kind: "preview", preview: r as DiscardBranchPreview } : { kind: "result", result: r as DiscardBranchResult };
  } catch (err) {
    const e = err instanceof ApiError ? (err.body as { error?: { code?: string; message?: string } } | undefined)?.error : undefined;
    if (e && (e.code === "refused" || e.code === "changed") && typeof e.message === "string") return { kind: e.code, message: e.message };
    if (e && typeof e.message === "string") throw new Error(e.message);
    throw err;
  }
}
/** Puts a retired branch back at its last commit and its folder at its old place. A refusal throws its reason. */
export const restoreWorktree = (root: string, row: { path: string; branch: string; tip: string }) =>
  request<{ ok: true; path: string; branch: string }>("/api/worktrees/restore", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ root, ...row }) });

/**
 * `force` (chat only) lets the server open a session whose file was written recently by
 * something that isn't a TUI. It never overrides a live TUI.
 */
export function wsUrl(endpoint: "/ws/chat" | "/ws/watch", path: string, force = false, host: string | null = hostOf(path)): string {
  // A chat socket states this page's writing number (§mesh.compatibility/every-send-states-a-version).
  return `${wsOrigin()}${peerBase(host)}${endpoint}?path=${encodeURIComponent(path)}${force ? "&force=1" : ""}&${WIRE}${endpoint === "/ws/chat" ? `&${COMPOSER_QUERY}` : ""}`;
}

function wsOrigin(): string {
  return `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}`;
}

/**
 * Read-only tail of a claude-code worker's own Claude Code session (`/ws/watch?claude=<uuid>`).
 * These workers write no pi session file; the server finds theirs under ~/.claude/projects and
 * sends the same WatchServerMessages.
 */
export function claudeWatchUrl(sessionId: string, host: string | null = null): string {
  return `${wsOrigin()}${peerBase(host)}/ws/watch?claude=${encodeURIComponent(sessionId)}`;
}

/**
 * The server refuses chat (code "recent") on a file an unknown process wrote within this window
 * (RECENT_WRITE_MS in server/write-guard.ts). The server decides; this is for reference/copy.
 */
export const RECENT_WRITE_WINDOW_MS = 120_000;

// ---- the peer mesh (lib/mesh.ts) ----------------------------------------------------------------

/** This host, its peers and what syncs. Answers from local state only: no peer is asked. */
/** `init`: the poll's deadline while the mesh is on (lib/mesh `meshReadInit`); none otherwise. */
export const fetchMesh = (init?: RequestInit) => request<MeshInfo>("/api/mesh", init);

/** This host's own hello: its version and wire-contract fingerprint. */
export const fetchMeshHello = () => request<MeshHello>("/api/mesh/hello", meshReadInit(true));

/** Reconnect Here: bind peers.json to this folder and machine; the answer is the mesh after it. */
export const reconnectMeshHere = () => request<MeshInfo>("/api/mesh/home", { method: "POST" });

/** Replace peers.json's list; the answer is the mesh as it stands after the write. An entry
    without `nodeId` is resolved by its name on the tailnet. `grants` names the preset of a peer this
    write pairs (by id; §mesh.peers/grants). */
export const putMeshPeers = (peers: MeshPeerEntry[], grants?: Record<string, MeshPreset>) =>
  request<MeshInfo>("/api/mesh/peers", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ peers, ...(grants ? { grants } : {}) } satisfies MeshPeersPut),
  });

/** What each peer may see and do on this host (mesh-access.json); this host's own page only. */
export const fetchMeshAccess = () => request<MeshAccessView>("/api/mesh/access");

/** One peer's grant; null removes it (= full). The answer is the whole view after the write. */
export const putMeshAccess = (body: MeshAccessPut) =>
  request<MeshAccessView>("/api/mesh/access", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

// Dial-out pairings (§mesh.lan/pairing): this host's own page only.
const lanJson = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
/** This host's fingerprint (once made), its relay setting, and each pairing's connections. */
export const fetchMeshLan = () => request<LanStatus>("/api/mesh/lan");
/** Make this host's key, if it has none yet; the answer shows its fingerprint. */
export const createMeshLanKey = () => request<LanStatus>("/api/mesh/lan/key", { method: "POST" });
export const addMeshLanPairing = (body: LanPairingAdd) => request<LanStatus>("/api/mesh/lan/pairings", lanJson("POST", body));
/** Remove a pairing: its connections end at once, and its grant goes. */
export const removeMeshLanPairing = (id: string) => request<LanStatus>(`/api/mesh/lan/pairings/${encodeURIComponent(id)}`, { method: "DELETE" });
export const putMeshLanRelay = (relay: LanRelayPut) => request<LanStatus>("/api/mesh/lan/relay", lanJson("PUT", { relay }));

/** Tailnet nodes the serving host can see, and which of them run Sova. Only asked for on demand. */
export const fetchMeshCandidates = () => request<MeshCandidate[]>("/api/mesh/candidates");

/** Every peer's own session list, through the proxy. Only asked for while a peer is configured. */
export const fetchMeshSessions = () => request<MeshSessions>(withLabels("/api/mesh/sessions"), meshReadInit(true));

/** This host's mesh settings, with the fields only its own page uses (shared/mesh-local.ts). */
export const getMeshSettings = () => request<MeshLocalSettings>("/api/mesh/settings");

/** The Caddy front door these hosts would need, in failover order. Generated only: Sova never runs Caddy. */
export const fetchFrontDoor = () => request<MeshFrontDoor>("/api/mesh/front-door");

export const putMeshSettings = (settings: Partial<MeshLocalSettings>) =>
  request<MeshLocalSettings>("/api/mesh/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(settings) });

/** Every login this host syncs, with the ones that differ from a peer's since before sync. */
export const fetchMeshLogins = () => request<MeshLogins>("/api/mesh/logins");

/** "Use this host's login everywhere": it becomes a login made now, so every peer takes it. */
export const claimMeshLogin = (key: string) =>
  request<{ ok: true }>("/api/mesh/logins/claim", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key } satisfies MeshLoginClaim),
  });

/** Every host's own details (shared/mesh-details.ts), this host first; mesh on only. */
export const fetchMeshDetails = () => request<MeshDetails>("/api/mesh/details", meshReadInit(true));

/** Where each peer's build sits against this host's boot build, and the last resync job per host (§mesh.peers/resync). */
export const fetchMeshResync = () => request<MeshResync>("/api/mesh/resync", { cache: "no-store" });

/** Deploy this host's boot build to a peer that is behind: `commit` is the one the sheet showed, refused once it isn't. */
export const startMeshResync = (id: string, commit: string) =>
  request<ResyncJob>(`/api/mesh/resync/${encodeURIComponent(id)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ commit } satisfies ResyncStart),
  });

/** The Resource Monitor's latest tick (§app/resource-monitor); polled only while its modal is open. */
export const fetchMonitor = () => request<MonitorSnapshot>("/api/monitor", { cache: "no-store" });
/** Monitor history after `since` (epoch ms): the 5s ring, or the 30s rollups on disk. */
export const fetchMonitorHistory = (since: number, res: MonitorResolution) =>
  request<MonitorHistory>(`/api/monitor/history?since=${Math.floor(since)}&res=${res}`, { cache: "no-store" });

/** Rename a host: this one, or a peer (which then tells its own peers). */
export const putHostLabel = (id: string, label: string) =>
  request<HostRenameResult>("/api/mesh/label", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id, label } satisfies HostRename),
  });

/** A host's own Browser access: this host's, or a peer asked to change its own. */
export const putHostBrowserAccess = (id: string, browserAccess: boolean) =>
  request<HostBrowserAccessResult>("/api/mesh/browser-access", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id, browserAccess } satisfies HostBrowserAccessChange),
  });

// ---- Settings → Decisions (components/DecisionSettings.tsx) --------------------------------------

export const getDecisionSettings = () => request<DecisionSettingsInfo>("/api/settings/decisions");

/** What each backend offers for the fallback row: the same discovery as Delegate's. */
export const getDecisionOptions = () => request<DelegateOptions>("/api/settings/decisions/options");

export const putDecisionSettings = (settings: DecisionSettings) =>
  request<DecisionSaveResult>("/api/settings/decisions", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(settings) });

/** Store a Jev key once Jev accepts it. A rejected key isn't stored: the 422's body is its status,
    returned like a success so the screen can say so. Only `last4` ever comes back. */
export async function putDecisionKey(key: string): Promise<DecisionKeyInfo> {
  try {
    return await request<DecisionKeyInfo>("/api/settings/decisions/key", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) });
  } catch (err) {
    const body = err instanceof ApiError && err.status === 422 ? (err.body as Partial<DecisionKeyInfo> | undefined) : undefined;
    if (body && typeof body.status === "string" && typeof body.present === "boolean") return body as DecisionKeyInfo;
    throw err;
  }
}

/** The open alignment cards' triage (§app.decisions/align-triage): asked once per card version, only with attention signals on. */
export const getAlignTriage = (path: string) => request<AlignTriage>(`/api/sessions/align-triage?path=${encodeURIComponent(path)}`);
/** Each worker's newest done report check (§app.decisions/worker-report): asked once per report, only with attention signals on. */
export const getWorkerChecks = (path: string) => request<WorkerChecks>(`/api/sessions/worker-checks?path=${encodeURIComponent(path)}`);

export const deleteDecisionKey = () => request<DecisionKeyInfo>("/api/settings/decisions/key", { method: "DELETE" });

/** One canned decision through the chain (the Test button). A provider failure is `ok: false`, not a throw. */
export const probeDecisions = () => request<DecisionProbeResult>("/api/settings/decisions/probe", { method: "POST" });

// ---- organizations and baton sessions (§app/organizations, §app/baton) -------------------------------

const jsonInit = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

export const getOrgs = () => request<OrgsInfo>("/api/orgs");
export const createOrg = (name: string, dir?: string) => request<OrgDetail>("/api/orgs", jsonInit("POST", { name, ...(dir ? { dir } : {}) }));
/** `confirm`: attach although another host holds it (the answer to a 409 `code: "held"`). */
export const attachOrg = (dir: string, confirm = false) => request<OrgDetail>("/api/orgs/attach", jsonInit("POST", { dir, ...(confirm ? { confirm: true } : {}) }));
export const setOperatorName = (name: string) => request<OrgsInfo>("/api/orgs/operator", jsonInit("PUT", { name }));
export const getOrg = (id: string) => request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}`);
export const patchOrg = (id: string, patch: { name?: string; about?: string }) => request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}`, jsonInit("PATCH", patch));
/** r13: the company's zone and working hours, the default for anyone without their own ("" / null clear them). */
export const putOrgHours = (id: string, body: { tz: string; hours: PersonHours | null }) => request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/hours`, jsonInit("PUT", body));
/** r13: the company's zone or hours back to history line `at`'s `from`; refused when that field changed since. */
export const revertOrgHours = (id: string, at: string) => request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/hours/revert`, jsonInit("POST", { at }));
/** The org's About text back to history line `at`'s `from` (§app.organizations/about). */
export const revertOrgAbout = (id: string, at: string) => request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/about/revert`, jsonInit("POST", { at }));
// An org's history: the operator's reads, main listener only. No
// read calls a model; Copy Context copies the packet's text as the server made it.
const historyBase = (orgId: string) => `/api/orgs/${encodeURIComponent(orgId)}/history`;
/** The query string of a history search: lists comma-joined, times in ms. */
export function historyParams(q: HistoryQuery): string {
  const p = new URLSearchParams();
  if (q.projects?.length) p.set("project", q.projects.join(","));
  if (q.kinds?.length) p.set("kind", q.kinds.join(","));
  if (q.outcomes?.length) p.set("outcome", q.outcomes.join(","));
  if (q.actors?.length) p.set("actor", q.actors.join(","));
  if (q.initiation?.length) p.set("initiation", q.initiation.join(","));
  if (q.from !== undefined) p.set("from", String(q.from));
  if (q.to !== undefined) p.set("to", String(q.to));
  if (q.text) p.set("q", q.text);
  if (q.asOf !== undefined) p.set("asOf", String(q.asOf));
  if (q.cursor) p.set("cursor", q.cursor);
  if (q.limit !== undefined) p.set("limit", String(q.limit));
  if (q.groupOf) p.set("groupOf", q.groupOf);
  const s = p.toString();
  return s ? `?${s}` : "";
}
export const getOrgHistory = (orgId: string, q: HistoryQuery) => request<HistoryPage>(`${historyBase(orgId)}${historyParams(q)}`, { cache: "no-store" });
export const getHistoryEvent = (orgId: string, eventId: string) =>
  request<EventDetail>(`${historyBase(orgId)}/events/${encodeURIComponent(eventId)}`, { cache: "no-store" });
/** The event's local chain: `hops` each way (the server's bound caps it), from `cursor` to go further, its boundary marked against `projects`. */
export const getHistoryChain = (orgId: string, eventId: string, opts: { hops?: number; cursor?: string; projects?: string[] } = {}) => {
  const p = new URLSearchParams();
  // The project filter in force: the server marks what lies outside it as boundary nodes.
  if (opts.projects?.length) p.set("project", opts.projects.join(","));
  if (opts.hops !== undefined) p.set("hops", String(opts.hops));
  if (opts.cursor) p.set("cursor", opts.cursor);
  const s = p.toString();
  return request<HistoryChain>(`${historyBase(orgId)}/events/${encodeURIComponent(eventId)}/chain${s ? `?${s}` : ""}`, { cache: "no-store" });
};
/** A deterministic context packet: one event's, or (no event) the list filters' (one path, a GET). */
export const getHistoryPacket = (orgId: string, scope: { event: string } | { query: HistoryQuery }) =>
  request<HistoryPacket>(
    `${historyBase(orgId)}/packet${"event" in scope ? `?event=${encodeURIComponent(scope.event)}` : historyParams(scope.query)}`,
    { cache: "no-store" },
  );
/** Open Source: one cited span of an event's evidence, read on request only. */
export const getHistoryEvidence = (orgId: string, eventId: string, n: number) =>
  request<EvidenceView>(`${historyBase(orgId)}/events/${encodeURIComponent(eventId)}/evidence/${n}`, { cache: "no-store" });
/** Purge Reason…: removes the event's recorded reason and its index copies, and records a word-free purge event. */
export const purgeHistoryReason = (orgId: string, eventId: string) =>
  request<{ event: string }>(`${historyBase(orgId)}/events/${encodeURIComponent(eventId)}/purge`, jsonInit("POST", { confirm: true }));
export const detachOrg = (id: string) => request<{ ok: true }>(`/api/orgs/${encodeURIComponent(id)}`, jsonInit("DELETE"));
/** Reload the org's statecharts from its workspace (a fixed journal, restored snapshots): `problems` is what is still wrong. */
export const reloadOrg = (id: string) => request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/reload`, jsonInit("POST"));
export const commitOrg = (id: string) => request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/commit`, jsonInit("POST"));
export const setOrgRemote = (id: string, url: string) => request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/remote`, jsonInit("PUT", { url }));
export const addPerson = (id: string, person: PersonInput) => request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/people`, jsonInit("POST", person));
export const patchPerson = (id: string, pid: string, patch: Partial<PersonInput>) =>
  request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/people/${encodeURIComponent(pid)}`, jsonInit("PATCH", patch));
export const personHistory = (id: string, pid: string) => request<ProfileChange[]>(`/api/orgs/${encodeURIComponent(id)}/people/${encodeURIComponent(pid)}/history`);
export const revertPersonChange = (id: string, pid: string, at: string) =>
  request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/people/${encodeURIComponent(pid)}/revert`, jsonInit("POST", { at }));
/** One person's page (§app.organizations/person-page). */
export const getPersonPage = (id: string, pid: string) => request<PersonPage>(`/api/orgs/${encodeURIComponent(id)}/people/${encodeURIComponent(pid)}`);
/** Turns off one link of theirs (`one`), or every live link of theirs on this host. */
export const revokePersonLinks = (id: string, pid: string, one?: { sessionId: string; n: number }) =>
  request<PersonPage>(`/api/orgs/${encodeURIComponent(id)}/people/${encodeURIComponent(pid)}/links/revoke`, jsonInit("POST", one ?? {}));
/** A session as their link shows it, read-only ("Preview as {name}"); no token. */
export const previewAsPerson = (id: string, pid: string, sid: string) =>
  request<PersonPreview>(`/api/orgs/${encodeURIComponent(id)}/people/${encodeURIComponent(pid)}/preview?session=${encodeURIComponent(sid)}`);
/** A new project born placed in the org (register, then place). */
export const addOrgProject = (id: string, root: string, name?: string) =>
  request<OrgDetail & { normalizedFrom?: string }>(`/api/orgs/${encodeURIComponent(id)}/projects`, jsonInit("POST", { root, ...(name ? { name } : {}) }));
/** Import a standalone project into the org (§app.projects/import); without `confirm` the server answers its confirm sentence (409, code "confirm"). */
export const importOrgProject = (id: string, projectId: string, confirm = false) =>
  request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/projects/import`, jsonInit("POST", { projectId, ...(confirm ? { confirm: true } : {}) }));
/** Set or clear a project's main stakeholder (a roster person's id, or null for none). */
export const setProjectStakeholder = (id: string, pid: string, stakeholder: string | null) =>
  request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/projects/${encodeURIComponent(pid)}/placement`, jsonInit("PATCH", { stakeholder }));

// ---- projects (§app/projects): every registered project, in an organization or not -----------------

const projectPath = (pid: string) => `/api/projects/${encodeURIComponent(pid)}`;
export const listProjects = () => request<ProjectList>("/api/projects");
/** The overview cards' runtime figures (§app.projects/home-glance). */
export const getProjectGlance = () => request<import("../../shared/projects").ProjectGlanceList>("/api/projects/glance");
export const getProject = (pid: string) => request<ProjectSummary>(projectPath(pid));
/** Register a folder as a project (Add Project, Add as Project); its checkout root, said back when it differs. */
export const addProject = (root: string) => request<ProjectRegistered>("/api/projects", jsonInit("POST", { root }));
/** Clone a GitHub repository into a new folder under `parent`, then register it. */
export const cloneProject = (clone: { repo: string; parent: string; folder?: string }) => request<ProjectRegistered>("/api/projects", jsonInit("POST", { clone }));
export const patchProject = (pid: string, patch: { name?: string; root?: string }) => request<ProjectSummary>(projectPath(pid), jsonInit("PATCH", patch));
/** Archive a project (§app.organizations/archive): 409 naming what is open; Unarchive brings it back. */
export const archiveProject = (pid: string) => request<ProjectSummary>(`${projectPath(pid)}/archive`, jsonInit("POST", {}));
export const unarchiveProject = (pid: string) => request<ProjectSummary>(`${projectPath(pid)}/unarchive`, jsonInit("POST", {}));
/** What of the project runs or waits to restart now: the archive ask lists it, and a 409 from archive carries the same list (`copies`). */
export const getRunningCopies = (pid: string) => request<ArchiveCopies>(`${projectPath(pid)}/running-copies`, { cache: "no-store" });
/** A project's icon (§app.projects/icon): what it is now (rescans the folder), an upload, letters on or off, the upload removed. */
export const getProjectIconInfo = (pid: string) => request<ProjectIconInfo>(`${projectPath(pid)}/icon/info`, { cache: "no-store" });
export const uploadProjectIcon = (pid: string, png: string) => request<ProjectIconInfo>(`${projectPath(pid)}/icon`, jsonInit("PUT", { png }));
export const setProjectIconLetters = (pid: string, letters: boolean) => request<ProjectIconInfo>(`${projectPath(pid)}/icon`, jsonInit("PATCH", { letters }));
export const removeProjectIcon = (pid: string) => request<ProjectIconInfo>(`${projectPath(pid)}/icon`, { method: "DELETE" });

// ---- the org's owner and the Owner page (§app/owner-page; routes in shared/owner.ts) ----
/** Set the org's owner (an active roster person's id), or none. */
export const setOrgOwner = (id: string, personId: string | null) => request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/owner`, jsonInit("PUT", { personId }));
/** The owner's link. `keep` (Get Owner Link): the live kept one when there is one, else a new one;
    without it (Get New Owner Link) a new one, and the older one stops at once. */
export const ownerLink = (id: string, keep = false) => request<OwnerLinkResult>(`/api/orgs/${encodeURIComponent(id)}/owner/link${keep ? "?keep=1" : ""}`);
export const revokeOwnerLink = (id: string) => request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/owner/revoke`, jsonInit("POST"));
/** The Owner page as the owner sees it (Home, a project `q_…`, a conversation `k_…`); no token, no visit. */
export const previewOwnerPage = (id: string, at?: { project?: string; c?: string }) =>
  request<OwnerHome | OwnerProject | OwnerConversation>(
    `/api/orgs/${encodeURIComponent(id)}/owner/preview${at?.project ? `?project=${encodeURIComponent(at.project)}` : at?.c ? `?c=${encodeURIComponent(at.c)}` : ""}`,
  );
// ---- the Project Assistant (§app/project-assistant): the Owner card's part ----
const assistantUrl = (id: string, rest = "") => `/api/orgs/${encodeURIComponent(id)}/owner/${rest}`;
export const assistantInfo = (id: string) => request<AssistantInfo>(assistantUrl(id, "assistant"));
/** Set the org's models per kind of work; null clears one. */
export const setAssistantModels = (id: string, models: WorkModels) => request<AssistantInfo>(assistantUrl(id, "assistant"), jsonInit("PUT", { models }));
/** Mark Done or Decline an owner request. */
export const setOwnerRequest = (id: string, rid: string, status: "done" | "declined") => request<AssistantInfo>(assistantUrl(id, `requests/${encodeURIComponent(rid)}`), jsonInit("POST", { status }));
/** Got It on a request the owner closed while it was being worked on (§app.project-assistant/closing): its Needs you item ends. */
export const noteOwnerRequest = (id: string, rid: string) => request<AssistantInfo>(assistantUrl(id, `requests/${encodeURIComponent(rid)}`), jsonInit("POST", { noted: true }));
/** Start Chat on an owner request: a new chat in its project with the request as a note
    (§app.project-assistant/request-chat). 409 `has-chat` carries the live chat's path, `closed` none. */
export const startOwnerRequestChat = (id: string, rid: string) => request<{ sessionId: string; path: string }>(assistantUrl(id, `requests/${encodeURIComponent(rid)}/chat`), jsonInit("POST"));
/** Open Assistant Chat: the owner's conversation (made when there is none). */
export const openAssistantChat = (id: string) => request<{ sessionId: string; path: string }>(assistantUrl(id, "assistant/open"), jsonInit("POST"));
/** The assistant's conversation as the owner sees it (the preview); no token, no use. */
export const previewAssistant = (id: string) => request<AssistantView>(assistantUrl(id, "preview?assistant=1"));
/** An earlier page of it (§app.project-assistant/chat, Paged). */
export const previewAssistantOlder = (id: string, before: number) => request<AssistantOlder>(assistantUrl(id, `preview?assistant=1&before=${before}`));
/** A conversation's earlier items on the preview (§app.owner-page/content). */
export const previewConversationOlder = (id: string, c: string, before: number) =>
  request<OwnerConversationOlder>(`/api/orgs/${encodeURIComponent(id)}/owner/preview?c=${encodeURIComponent(c)}&before=${before}`);

/** Show this project on the owner's page, or not. */
export const setProjectOwnerHidden = (id: string, pid: string, ownerHidden: boolean) =>
  request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/projects/${encodeURIComponent(pid)}/placement`, jsonInit("PATCH", { ownerHidden }));
/** Hide one conversation from the owner's page, or show it again. */
export const setBatonHiddenFromOwner = (sid: string, hidden: boolean) => request<BatonInfo>(`/api/baton/${encodeURIComponent(sid)}/owner`, jsonInit("POST", { hidden }));
/** The project's updates on the owner's page, newest first, withdrawn ones included. */
export const getProjectUpdates = (id: string, pid: string) => request<ProjectUpdate[]>(`/api/orgs/${encodeURIComponent(id)}/projects/${encodeURIComponent(pid)}/updates`);
/** The versions on the owner's page with their summaries (§app.project-assistant/versions). */
export const getVersionSummaries = (id: string, pid: string) => request<VersionSummaryRow[]>(`/api/orgs/${encodeURIComponent(id)}/projects/${encodeURIComponent(pid)}/versions`);
/** Rewrite (`text`), Use Automatic (`text: null`), Hide or Show (`hidden`) a version's summary. */
export const setVersionSummary = (id: string, pid: string, instance: string, body: { text?: string | null; hidden?: boolean }) =>
  request<VersionSummaryRow[]>(`/api/orgs/${encodeURIComponent(id)}/projects/${encodeURIComponent(pid)}/versions/${encodeURIComponent(instance)}`, jsonInit("PUT", body));
export const withdrawProjectUpdate = (id: string, pid: string, uid: string) =>
  request<ProjectUpdate[]>(`/api/orgs/${encodeURIComponent(id)}/projects/${encodeURIComponent(pid)}/updates/${encodeURIComponent(uid)}/withdraw`, jsonInit("POST"));

export const startBaton = (input: BatonStartInput) => request<BatonStartResult>("/api/baton", jsonInit("POST", input));
export const getBaton = (path: string) => request<BatonInfo>(`/api/baton?path=${encodeURIComponent(path)}`);
/** What It's Told (§app.baton/told): fetched when opened, the operator's only. */
export const getBatonTold = (sid: string) => request<BatonTold>(`/api/baton/${encodeURIComponent(sid)}/told`);
/** The holder's link. `keep` (Get Link): their live kept one when there is one, else a new one;
    without it (New Link) a new one, and the older ones stop. */
export const batonLink = (sid: string, keep = false) =>
  request<{ link: string; n: number; at?: string; linkWarning?: string }>(`/api/baton/${encodeURIComponent(sid)}/link${keep ? "?keep=1" : ""}`);
/** Send on WhatsApp (§app.outreach/send-link): the statechart's act; the answer is the outcome only. */
export const sendBatonLink = (sid: string, person?: string) => request<SendLinkAnswer>(`/api/baton/${encodeURIComponent(sid)}/send-link`, jsonInit("POST", person ? { person } : {}));
/** Who Send on WhatsApp may go to now, each ready or why not. */
export const batonOutreach = (sid: string) => request<BatonOutreach>(`/api/baton/${encodeURIComponent(sid)}/outreach`);
export const revokeBatonLink = (sid: string) => request<{ ok: true }>(`/api/baton/${encodeURIComponent(sid)}/revoke`, jsonInit("POST"));
export const takeBaton = (sid: string) => request<{ ok: true }>(`/api/baton/${encodeURIComponent(sid)}/take`, jsonInit("POST"));
export const closeBaton = (sid: string) => request<{ ok: true }>(`/api/baton/${encodeURIComponent(sid)}/close`, jsonInit("POST"));
/** Raise the session's message limit by `by` (the operator, at the limit). */
export const extendBaton = (sid: string, by: number) => request<BatonInfo>(`/api/baton/${encodeURIComponent(sid)}/extend`, jsonInit("POST", { by }));
/** What a gathering session can do, from its next reply (§app.baton/abilities). */
export const setBatonAbilities = (sid: string, abilities: Partial<GatheringAbilities>) => request<BatonInfo>(`/api/baton/${encodeURIComponent(sid)}/abilities`, jsonInit("POST", abilities));
/** The host's defaults for new hand-off sessions (Settings → Hand-off defaults). */
export const getBatonSettings = () => request<BatonSettings>("/api/baton/settings");
export const putBatonSettings = (settings: BatonSettings) => request<BatonSettings>("/api/baton/settings", jsonInit("PUT", settings));
/** The Project Assistant's default model (Settings → Hand-off defaults); its own route, mesh `admin`. */
export const putAssistantDefault = (assistant: ModelPick | null) =>
  request<{ assistant: PricedPick | null }>("/api/settings/project-assistant", jsonInit("PUT", { assistant }));
export const offerBaton = (sid: string, to: string[], question?: string, briefing?: string) =>
  request<{ links: OfferLink[]; info?: BatonInfo; linkWarning?: string }>(`/api/baton/${encodeURIComponent(sid)}/offer`, jsonInit("POST", { to, ...(question ? { question } : {}), ...(briefing ? { briefing } : {}) }));
export const withdrawOffer = (sid: string) => request<BatonInfo>(`/api/baton/${encodeURIComponent(sid)}/offer/withdraw`, jsonInit("POST"));
/** A fresh link for one invitee of the open offer (their older one stops working). */
export const inviteeLink = (sid: string, personId: string, keep = false) =>
  request<{ link: string; n: number; at?: string; linkWarning?: string }>(`/api/baton/${encodeURIComponent(sid)}/link?person=${encodeURIComponent(personId)}${keep ? "&keep=1" : ""}`);
/** The operator hands the session to a person ("Hand this session to Bob"). */
export const handBaton = (sid: string, to: string, question: string, briefing?: string) =>
  request<{ info?: BatonInfo; link?: string; at?: string; linkWarning?: string; offHours?: string }>(`/api/baton/${encodeURIComponent(sid)}/handoff`, jsonInit("POST", { to, question, ...(briefing ? { briefing } : {}) }));
export const approvePerson = (id: string, pid: string) => request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/people/${encodeURIComponent(pid)}/approve`, jsonInit("POST"));
export const declinePerson = (id: string, pid: string) => request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}/people/${encodeURIComponent(pid)}/decline`, jsonInit("POST"));
export const orgChanges = (id: string, limit = 50) => request<NamedChange[]>(`/api/orgs/${encodeURIComponent(id)}/changes?limit=${limit}`);
/** Run a wrap-up that stopped again (the operator's Retry Wrap-Up). */
export const retryWrapup = (sid: string) => request<BatonInfo>(`/api/baton/${encodeURIComponent(sid)}/wrapup/retry`, jsonInit("POST"));

// ---- a project's decisions, their reconciliation and promotion (§app/requirements) ------------------

const projectBase = (orgId: string, projectId: string) => `/api/orgs/${encodeURIComponent(orgId)}/projects/${encodeURIComponent(projectId)}`;
export const getDecisions = (orgId: string, projectId: string) => request<DecisionsInfo>(`${projectBase(orgId, projectId)}/decisions`);
export const reconcileProject = (orgId: string, projectId: string) => request<DecisionsInfo>(`${projectBase(orgId, projectId)}/reconcile`, jsonInit("POST"));
export const redraftProject = (orgId: string, projectId: string) => request<DecisionsInfo>(`${projectBase(orgId, projectId)}/draft`, jsonInit("POST"));
/** `bulk`: the ids are exactly what Select All Ready chose (the server holds bulk to the stricter rule). */
export const promoteDecisions = (orgId: string, projectId: string, ids: string[], bulk: boolean) =>
  request<PromoteResult>(`${projectBase(orgId, projectId)}/promote`, jsonInit("POST", { ids, bulk }));
/** Who decides a decision: a roster decision area or "none" (§app.requirements/owner-area). */
export const setOwnerArea = (orgId: string, projectId: string, did: string, ownerArea: string) =>
  request<DecisionsInfo>(`${projectBase(orgId, projectId)}/decisions/${encodeURIComponent(did)}`, jsonInit("PATCH", { ownerArea }));
/** A promoted decision edited in the spec: keep the spec's words, or promote the person's again. */
export const settleSpecText = (orgId: string, projectId: string, did: string, action: "keep" | "restore") =>
  request<DecisionsInfo>(`${projectBase(orgId, projectId)}/decisions/${encodeURIComponent(did)}/text`, jsonInit("POST", { action }));
export const routeConflict = (orgId: string, projectId: string, cid: string, to?: string) =>
  request<DecisionsInfo & { offHours?: string }>(`${projectBase(orgId, projectId)}/conflicts/${encodeURIComponent(cid)}/route`, jsonInit("POST", to ? { to } : {}));
export const resolveConflict = (orgId: string, projectId: string, cid: string, input: ConflictResolveInput) =>
  request<DecisionsInfo>(`${projectBase(orgId, projectId)}/conflicts/${encodeURIComponent(cid)}/resolve`, jsonInit("POST", input));
export const setSpecFrozen = (orgId: string, projectId: string, frozen: boolean) =>
  request<SpecStatus>(`${projectBase(orgId, projectId)}/spec`, jsonInit("PATCH", { frozen }));

// ---- a project's Pipeline and the acts waiting in a hold (§app.project-overseer/pipeline, /holds) -----

const pipelineBase = (orgId: string, projectId: string) => `${projectBase(orgId, projectId)}/pipeline`;
export const getPipeline = (orgId: string, projectId: string) => request<PipelineInfo>(pipelineBase(orgId, projectId));
export const holdGap = (orgId: string, projectId: string, itemId: string) =>
  request<PipelineInfo>(`${pipelineBase(orgId, projectId)}/${encodeURIComponent(itemId)}/hold`, jsonInit("POST", {}));
export const resumeGap = (orgId: string, projectId: string, itemId: string) =>
  request<PipelineInfo>(`${pipelineBase(orgId, projectId)}/${encodeURIComponent(itemId)}/resume`, jsonInit("POST", {}));
export const getGapTimeline = (orgId: string, projectId: string, itemId: string) =>
  request<PipelineTimeline>(`${pipelineBase(orgId, projectId)}/${encodeURIComponent(itemId)}/timeline`);
/** Stop a held act before it goes ahead (the operator's Cancel). */
export const cancelHeldAct = (projectId: string, holdId: string, reason?: string) =>
  request<{ ok: true }>(`${projectPath(projectId)}/held/${encodeURIComponent(holdId)}/cancel`, jsonInit("POST", reason ? { reason } : {}));

// ---- a project's cost at API prices (§app/project-costs) ---------------------------------------------

/** The last count at once (its `asOf` says when), recounted behind it; `fresh` (Refresh Project) waits for a new count. */
export const getProjectCost = (projectId: string, fresh = false) => request<ProjectCost>(`${projectPath(projectId)}/costs${fresh ? "?fresh=1" : ""}`);
/** A project's Spec tab: its promises, decisions, named tests and local activity over the UTC days `since` up to, not including, `until`. A project a peer holds is read on that peer. */
export const getProjectSpec = (projectId: string, period: { since: string; until: string }) =>
  request<SpecView>(`${projectPath(projectId)}/spec?since=${encodeURIComponent(period.since)}&until=${encodeURIComponent(period.until)}`, { cache: "no-store" });
/** Its rule updates over the same period, read from landed history on their own (slower than the records). */
export const getProjectSpecUpdates = (projectId: string, period: { since: string; until: string }) =>
  request<SpecMetric>(`${projectPath(projectId)}/spec/updates?since=${encodeURIComponent(period.since)}&until=${encodeURIComponent(period.until)}`, { cache: "no-store" });
/** One promise of it, with its own text as the spec keeps it; or that it couldn't be read, and why. */
export const getProjectSpecPromise = (projectId: string, id: string, period: { since: string; until: string }) =>
  request<SpecDetailAnswer>(`${projectPath(projectId)}/spec/promise?id=${encodeURIComponent(id)}&since=${encodeURIComponent(period.since)}&until=${encodeURIComponent(period.until)}`, { cache: "no-store" });
/** Whole branch, including linked workers. Only expanded promises ask for wording. */
const sessionSpecPath = (path: string) => `/api/sessions/spec?path=${encodeURIComponent(path)}`;
export const getSessionSpec = (path: string, signal: AbortSignal) =>
  request<SessionSpecView>(sessionSpecPath(path), { cache: "no-store", signal });
export const getSessionSpecDetail = (path: string, key: string, signal: AbortSignal) =>
  request<SessionSpecDetail>(`${sessionSpecPath(path)}&detail=${encodeURIComponent(key)}`, { cache: "no-store", signal });
/** One part of a piece of work, whole: asked for only once it is opened. */
export const getSessionSpecPart = (path: string, ask: { part: SpecPartName; work: string; report?: string; subject?: string }, signal: AbortSignal) =>
  request<SpecPart>(`${sessionSpecPath(path)}&part=${ask.part}&work=${encodeURIComponent(ask.work)}${ask.report ? `&report=${encodeURIComponent(ask.report)}` : ""}${ask.subject ? `&subject=${encodeURIComponent(ask.subject)}` : ""}`, { cache: "no-store", signal });
/** Files people sent the project (§app.organizations/files-card). */
export const getProjectFiles = (projectId: string) => request<ProjectFilesAnswer>(`${projectPath(projectId)}/files`, { cache: "no-store" });
export const projectFileHref = (projectId: string, id: string): string => `${projectPath(projectId)}/files/${encodeURIComponent(id)}`;
export const deleteProjectFile = (projectId: string, id: string) => request<{ ok: true }>(projectFileHref(projectId, id), { method: "DELETE" });
export const getOrgCosts = (orgId: string) => request<OrgCosts>(`/api/orgs/${encodeURIComponent(orgId)}/costs`);

// ---- the usage ledger: the Agents page's Costs tab ------------------------------------------------

/** One query of this device's usage, priced (`costsApiSearch` builds its parameters). */
export const getUsageCosts = (search: string) => request<UsageCosts>(`/api/usage/costs?${search}`);
/** Measured reply speeds and thinking times for the Performance tab (same parameters as the costs query). */
export const getUsagePerformance = (search: string) => request<UsagePerformance>(`/api/usage/performance?${search}`);
/** Your time beside your agents' for the Time Spent tab (range, project and zone). */
export const getUsageTime = (search: string) => request<UsageTime>(`/api/usage/time?${search}`);
/** This device's spend since local midnight in `tz`: the Agents head's "$ today". */
export const getUsageToday = (tz: string) => request<UsageToday>(`/api/usage/today?tz=${encodeURIComponent(tz)}`);
/** One session's spend (a worker's sid: the worker's own and its workers'). */
export const getUsageSession = (sid: string) => request<UsageSessionSpend>(`/api/usage/session?sid=${encodeURIComponent(sid)}`);
/** Totals for many sessions at once (the board's rows). */
export const getUsageSessions = (sids: string[]) =>
  request<UsageSessionsTotals>("/api/usage/sessions", jsonInit("POST", { sids: sids.slice(0, MAX_USAGE_SESSIONS) } satisfies UsageSessionsRequest));
/** Pull the price list now; answers when the pull settles, with the list's new standing. */
export const refreshPrices = () => request<PricesInfo>("/api/usage/prices/refresh", jsonInit("POST", {}));

// ---- a project's software registry (§app/project-runtime) -------------------------------------------
/** The project's copies on this host, for its Running Copies tab (§app.project-services/services-ui). */
export const getProjectServices = (projectId: string) => request<ProjectServicesView>(`${projectPath(projectId)}/services`);
/** Set this machine's copy limit for the project (null: back to the project's file's): the operator's own page only. */
export const setCopyLimit = (projectId: string, cap: number | null) =>
  request<{ limit: CopyLimitView }>(`${projectPath(projectId)}/services/limit`, jsonInit("PUT", { cap }));
/** Run one verb on the project as the operator. A refusal is a result too (its `error`), never thrown;
    only an unreachable server or an unknown project throws. */
export async function runProjectVerb(projectId: string, verb: ServicesUiVerb, body: Record<string, unknown>): Promise<VerbResult> {
  try {
    return await request<VerbResult>(`${projectPath(projectId)}/services/${verb}`, jsonInit("POST", body));
  } catch (err) {
    const b = err instanceof ApiError ? (err.body as Partial<VerbResult> | undefined) : undefined;
    if (b && b.v === 1 && typeof b.verb === "string") return b as VerbResult;
    throw err;
  }
}
/** Run one verb as the operator on a folder no registered project holds (a refusal is a result, as above). */
export async function runRootVerb(root: string, verb: ServicesUiVerb, body: Record<string, unknown>): Promise<VerbResult> {
  try {
    return await request<VerbResult>(`/api/project-services/${verb}`, jsonInit("POST", { ...body, project: root }));
  } catch (err) {
    const b = err instanceof ApiError ? (err.body as Partial<VerbResult> | undefined) : undefined;
    if (b && b.v === 1 && typeof b.verb === "string") return b as VerbResult;
    throw err;
  }
}
/** A deploy verb as the operator (§app.project-services/deploy): a refusal is a result too, never thrown. */
export async function runDeployVerb(root: string, verb: DeployVerb, body: Record<string, unknown>): Promise<VerbResult> {
  try {
    return await request<VerbResult>(`/api/project-services/${verb}`, jsonInit("POST", { ...body, project: root }));
  } catch (err) {
    const b = err instanceof ApiError ? (err.body as Partial<VerbResult> | undefined) : undefined;
    if (b && b.v === 1 && typeof b.verb === "string") return b as VerbResult;
    throw err;
  }
}
/** A merge-queue verb as the operator (merge.status, merge.add, merge.cancel, …): `project` is the project's root or a
    worktree of it. A refusal is a result too, never thrown. */
export async function runMergeVerb(project: string | null, verb: `merge.${string}`, body: Record<string, unknown> = {}): Promise<VerbResult> {
  try {
    return await request<VerbResult>(`/api/project-services/${verb}`, jsonInit("POST", project ? { ...body, project } : body));
  } catch (err) {
    const b = err instanceof ApiError ? (err.body as Partial<VerbResult> | undefined) : undefined;
    if (b && b.v === 1 && typeof b.verb === "string") return b as VerbResult;
    throw err;
  }
}
/** A release verb as the operator (release.status, release.start, release.publish, …): `project` is the project's root.
    A refusal is a result too, never thrown. */
export async function runReleaseVerb(project: string, verb: `release.${string}`, body: Record<string, unknown> = {}): Promise<VerbResult> {
  try {
    return await request<VerbResult>(`/api/project-services/${verb}`, jsonInit("POST", { ...body, project }));
  } catch (err) {
    const b = err instanceof ApiError ? (err.body as Partial<VerbResult> | undefined) : undefined;
    if (b && b.v === 1 && typeof b.verb === "string") return b as VerbResult;
    throw err;
  }
}
/** A dry run or Fix route's answer: its body, or the refusal's words (400/403/404/409 carry {error: {code, message}}). */
export type LandingRouteResult<T> = { ok: true; value: T } | { ok: false; error: { code?: string; message: string } };
async function landingRoute<T>(project: string, path: string, body: Record<string, unknown>): Promise<LandingRouteResult<T>> {
  try {
    return { ok: true, value: await request<T>(`/api/merge-queue/projects/${encodeURIComponent(project)}/${path}`, jsonInit("POST", body)) };
  } catch (err) {
    if (!(err instanceof ApiError) || err.status === 0) throw err;
    const b = err.body as { error?: { code?: string; message?: string } | string; message?: string } | undefined;
    const e = b?.error;
    const message = typeof e === "string" ? e : (e?.message ?? b?.message ?? err.message);
    return { ok: false, error: { ...(typeof e === "object" && e?.code ? { code: e.code } : {}), message } };
  }
}
/** Run Dry Run / Run Dry Run Again (the operator's click): it starts, or waits its turn for the merge copy. */
export const startDryRun = (project: string, branch: string, commit: string) =>
  landingRoute<{ trial?: import("../../shared/merge-queue").MergeTrial; run?: import("../../shared/merge-queue").MergeRun; waiting?: import("../../shared/merge-queue").MergeTrialWaiting }>(project, "dry-run", { branch, commit });
/** Stop Dry Run: a running one by its run, or a waiting one by its id. */
export const stopDryRun = (project: string, which: { run: string } | { waiting: string }) =>
  landingRoute<{ trial?: import("../../shared/merge-queue").MergeTrial; waiting?: import("../../shared/merge-queue").MergeTrialWaiting }>(project, "dry-run/stop", which);
/** Fix (the branch's own chat) or Fix in New Chat (`newChat`): the failure's whole context as the chat's message. */
export const fixFailure = (project: string, body: { branch?: string; commit?: string; run?: string; check?: string; newChat?: boolean }) =>
  landingRoute<{ session: string; path: string; branch?: string; worktree?: string }>(project, "fix", body);
/** A chat's merge queue cards: one per branch it owns, from its approval on (`session.merge-cards`). */
export const getMergeCards = (sessionId: string) => request<{ cards: import("../../shared/merge-queue").MergeCard[]; reviews?: import("../../shared/merge-queue").ReviewCard[] }>(`/api/merge-queue/cards?session=${encodeURIComponent(sessionId)}`);
/** Every project's queue and releases in one quick read: the landing bar's starting picture (page open, reconnect). */
export const getLandingSummary = () => request<import("../../shared/merge-queue").LandingSummary>("/api/merge-queue/landing-summary");
/** What runs on this host now, every project's (Running branches on `#/projects`). */
export const getHostServices = () => request<HostServicesView>("/api/services");
export const getProjectRuntime = (projectId: string) => request<ProjectRuntimeView>(`${projectPath(projectId)}/runtime`);
/** Merge Branch on a proposed playbook run (§app.project-runtime/merge): the hash shown (and the Setup chat's, the commit
    its proposal was read at); a refused merge's error says why. */
export const mergeProjectRun = (projectId: string, hash: string, commit?: string) =>
  request<ProjectRuntimeView>(`${projectPath(projectId)}/runtime/merge`, jsonInit("POST", commit ? { hash, commit } : { hash }));
/** A project's Setup chat (the one standing chat that sets up its merge queue, releases and deploys): its state and its
    branch's proposal, and whether it may open now. */
export const getSetupChat = (projectId: string) =>
  request<import("../../shared/setup-chat").SetupStatus>(`${projectPath(projectId)}/setup`);
/** Opens the project's Setup chat, starting it the first time; `from`: the part the user came from (the chat starts
    there). `fresh`: Start Fresh (this chat is archived once its turn ends; the next open starts a new one). */
export const openSetupChat = (projectId: string, opts: { from?: "merge-queue" | "releases" | "deploy" | "settings"; fresh?: boolean } = {}) =>
  request<import("../../shared/setup-chat").SetupOpened>(`${projectPath(projectId)}/setup`, jsonInit("POST", { ...(opts.from ? { from: opts.from } : {}), ...(opts.fresh ? { fresh: true } : {}) }));
/** Land or Merge Branch on the Setup chat's proposal (the user's own page only): the hash and commit the card read.
    `queued`: the branch joined the merge queue (a served project); else it was merged. A 409 says why not. */
export const mergeSetupProposal = (projectId: string, hash: string, commit: string) =>
  request<{ queued: boolean; setup: import("../../shared/setup-chat").SetupStatus }>(`${projectPath(projectId)}/setup/merge`, jsonInit("POST", { hash, commit }));
/** Run the Project verbs playbook on the project: a coding session on its own branch. */
export const runProjectVerbsPlaybook = (projectId: string, why?: string) =>
  request<VerbsChatOpened>(`${projectPath(projectId)}/verbs/onboard`, jsonInit("POST", why ? { why } : {}));
/** The project's standing Project verbs chat (§app.project-runtime/onboard), as its head reads it. */
export const getVerbsChat = (projectId: string) => request<VerbsChatStatus>(`${projectPath(projectId)}/verbs/chat`);
/** Start Fresh on the Project verbs chat: archived, and a new one started (the user's own press). */
export const freshVerbsChat = (projectId: string) => request<VerbsChatOpened>(`${projectPath(projectId)}/verbs/chat/fresh`, jsonInit("POST", {}));

// ---- a project's overseer (§app/project-overseer) ---------------------------------------------------

const overseerBase = (projectId: string) => `${projectPath(projectId)}/overseer`;
/** The overseer's own state and its coding sessions as recorded: no git, so it answers at once. */
/** Its answers carry each coding session's labels the page reads (lib/labels-ask), for the Sessions tab's rows the list
    doesn't hold. */
export const getProjectOverseer = (projectId: string) => request<ProjectOverseerInfo>(withLabels(overseerBase(projectId)));
/** The coding sessions with git's facts (the page's second, slower read), merged in by session. */
export const getProjectWorktrees = (projectId: string) => request<ProjectWorktrees>(`${overseerBase(projectId)}/worktrees`);
export const openProjectOverseer = (projectId: string) => request<ProjectOverseerInfo>(withLabels(overseerBase(projectId)), jsonInit("POST"));
export const patchProjectOverseer = (projectId: string, patch: ProjectOverseerPatch) =>
  request<ProjectOverseerInfo>(withLabels(overseerBase(projectId)), jsonInit("PATCH", patch));
export const runProjectOverseer = (projectId: string) => request<ProjectOverseerInfo>(withLabels(`${overseerBase(projectId)}/run`), jsonInit("POST"));
/** A new conversation; the current one moves to its read-only history. */
export const clearProjectOverseer = (projectId: string) => request<ProjectOverseerInfo>(withLabels(`${overseerBase(projectId)}/clear`), jsonInit("POST"));
export const projectOverseerActions = (projectId: string, limit = 30) =>
  request<OverseerAction[]>(`${overseerBase(projectId)}/actions?limit=${limit}`);
export const projectOverseerIdeas = (projectId: string) => request<OverseerIdeasInfo>(`${overseerBase(projectId)}/ideas`);
export const addProjectOverseerIdea = (projectId: string, idea: { id: string; title: string }) =>
  request<OverseerIdeasInfo>(`${overseerBase(projectId)}/ideas`, jsonInit("POST", idea));
export const projectOverseerTodos = (projectId: string) => request<OverseerTodosInfo>(`${overseerBase(projectId)}/todos`);
export const addProjectOverseerTodo = (projectId: string, text: string) =>
  request<OverseerTodosInfo>(`${overseerBase(projectId)}/todos`, jsonInit("POST", { text }));
export const patchProjectOverseerTodo = (projectId: string, id: string, patch: TodoPatch) =>
  request<OverseerTodosInfo>(`${overseerBase(projectId)}/todo?id=${encodeURIComponent(id)}`, jsonInit("PATCH", patch));
/** Pass an idea or to-do item to roster people: a gathering, so the org's (§app.project-overseer/ideas-and-todos). */
export const sendProjectItem = (orgId: string, projectId: string, input: ItemSendInput) =>
  request<ItemSendResult>(`${projectBase(orgId, projectId)}/items/send`, jsonInit("POST", input));
export const codeProjectItem = (projectId: string, input: ItemCodeInput) =>
  request<ItemCodeResult>(`${overseerBase(projectId)}/items/code`, jsonInit("POST", input));
/** New Coding Session: a coding session in its own worktree, tied to no item, with nothing sent; `worktree: "later"` (New
    Session's Project tab) starts it in the project root, and its row adopts the worktree its session makes later. */
export const startProjectCoding = (projectId: string, input: CodingStartInput = {}) =>
  request<CodingStartResult>(`${overseerBase(projectId)}/coding`, jsonInit("POST", input));
/** The operator's gestures on a coding session's worktree: merge its branch into the root's, or remove it. */
export const mergeCodingWorktree = (projectId: string, sessionId: string) =>
  request<ProjectWorktrees>(`${overseerBase(projectId)}/worktrees/merge`, jsonInit("POST", { sessionId }));
export const removeCodingWorktree = (projectId: string, sessionId: string) =>
  request<ProjectWorktrees>(`${overseerBase(projectId)}/worktrees/remove`, jsonInit("POST", { sessionId }));
/** Why Remove Worktree would keep the folder, and what Remove Anyway would delete (§chat.worktrees/leftovers). */
export const codingWorktreeHold = (projectId: string, sessionId: string) =>
  request<import("../../shared/protocol").CodingWorktreeHold>(`${overseerBase(projectId)}/worktrees/remove`, jsonInit("POST", { sessionId, dryRun: true }));
/** Remove Anyway: removed only while the folder holds exactly the listing confirmed (its digest). */
export const removeCodingWorktreeAnyway = (projectId: string, sessionId: string, digest: string) =>
  request<ProjectWorktrees>(`${overseerBase(projectId)}/worktrees/remove`, jsonInit("POST", { sessionId, digest }));

// ---- voice input (§chat/voice, §app.settings-dialog/voice) ---------------------------------------

/** The voice status, with the setup log after `since`; `size` also measures the voice folder. `device`: this
    device's voice id (§chat.voice/decoding), which adds its settings and calibration. */
export const getVoiceStatus = (since = 0, size = false, device?: VoiceDeviceInfo) =>
  request<VoiceStatus>(`/api/voice?since=${since}${size ? "&size=1" : ""}${device ? `&${deviceQuery(device)}` : ""}`, { cache: "no-store" });
/** Start (or resume) setup: the detected GPU backend, or the CPU. */
export const installVoice = (backend: "gpu" | "cpu" = "gpu") => request<VoiceStatus>("/api/voice/install", jsonInit("POST", { backend }));
export const cancelVoiceInstall = () => request<VoiceStatus>("/api/voice/install/cancel", jsonInit("POST"));
export const repairVoice = () => request<VoiceStatus>("/api/voice/repair", jsonInit("POST"));
export const uninstallVoice = () => request<{ freed: number }>("/api/voice", jsonInit("DELETE"));
/** Load whisper while the user speaks; failures surface on the transcribe. */
export const warmVoice = () => fetch("/api/voice/warm", { method: "POST" }).catch(() => {});
/** `device=<id>&label=<label>[&app=1]`: the id decides; the label and flag only refresh the host's record. */
const deviceQuery = (d: VoiceDeviceInfo) => `device=${encodeURIComponent(d.id)}&label=${encodeURIComponent(d.label)}${d.app ? "&app=1" : ""}`;
const wavInit = (method: string, wav: Uint8Array): RequestInit => ({ method, headers: { "Content-Type": "audio/wav" }, body: wav as Uint8Array<ArrayBuffer> });
/** A 16 kHz mono WAV → its text, decoded with `device`'s settings. `hint`: the session folder's name, a prompt word. */
export const transcribeVoice = (wav: Uint8Array, device: VoiceDeviceInfo, hint?: string | null) =>
  request<VoiceTranscript>(`/api/voice/transcribe?${deviceQuery(device)}${hint ? `&hint=${encodeURIComponent(hint)}` : ""}`, wavInit("POST", wav));

// Models (§app.settings-dialog/voice-models): one job at a time; the status says how it goes.
const modelPath = (id: string) => `/api/voice/models/${encodeURIComponent(id)}`;
export const downloadVoiceModel = (id: string) => request<VoiceStatus>(`${modelPath(id)}/download`, jsonInit("POST"));
export const cancelVoiceModelDownload = () => request<VoiceStatus>("/api/voice/models/cancel", jsonInit("POST"));
export const useVoiceModel = (id: string) => request<VoiceStatus>(`${modelPath(id)}/use`, jsonInit("POST"));
export const deleteVoiceModel = (id: string) => request<{ freed: number }>(modelPath(id), jsonInit("DELETE"));

// Calibration (§app.settings-dialog/voice-calibration): always one device's.
const calPath = (path: string, device: string) => `/api/voice/calibration${path}?device=${encodeURIComponent(device)}`;
/** Upload sentence `n`'s take, replacing an earlier one. */
export const putCalibrationClip = (device: VoiceDeviceInfo, n: number, wav: Uint8Array) =>
  request<VoiceStatus>(`/api/voice/calibration/clips/${n}?${deviceQuery(device)}`, wavInit("PUT", wav));
export const deleteCalibrationClips = (device: string) => request<VoiceStatus>(calPath("/clips", device), jsonInit("DELETE"));
export const runCalibration = (info: VoiceDeviceInfo) => request<VoiceStatus>(calPath("/run", info.id), jsonInit("POST", { device: info }));
export const stopCalibration = (device: string) => request<VoiceStatus>(calPath("/stop", device), jsonInit("POST"));
/** Save a results row as this device's settings for the active model. */
export const applyCalibration = (info: VoiceDeviceInfo, key: string) => request<VoiceStatus>(calPath("/apply", info.id), jsonInit("POST", { device: info, key }));
export const revertCalibration = (info: VoiceDeviceInfo) => request<VoiceStatus>(calPath("/revert", info.id), jsonInit("POST", { device: info }));
/** Forget a device: its settings, clips and runs. */
export const forgetVoiceDevice = (id: string) => request<VoiceStatus>(`/api/voice/devices/${encodeURIComponent(id)}`, jsonInit("DELETE"));

// ---- preview links (§mesh.public/preview): this host's own, never a peer's ----------------------------

export const getPreviews = () => request<PreviewList>("/api/previews", { cache: "no-store" });
/** One project's previews on this host. */
export const getProjectPreviews = (projectId: string) => request<PreviewList>(`${projectPath(projectId)}/previews`, { cache: "no-store" });
export const mintPreview = (body: PreviewMint) => request<PreviewMinted>("/api/previews", jsonInit("POST", body));
export const turnOffPreview = (id: string) => request<PreviewView>(`/api/previews/${encodeURIComponent(id)}/off`, jsonInit("POST", {}));
export const extendPreview = (id: string, days: number) => request<PreviewView>(`/api/previews/${encodeURIComponent(id)}/extend`, jsonInit("POST", { days }));

// ---- session offers: a session's offer cards and the project page's list (§chat/offers) --------

export const getSessionOffers = (path: string) => request<SessionOffersAnswer>(`/api/session-offers?path=${encodeURIComponent(path)}`, { cache: "no-store" });
/** A button's click; on a rows card, `row` names the row it answers. */
export const chooseOfferButton = (path: string, card: string, button: number, row?: string) =>
  request<{ card: OfferCard }>("/api/session-offers/choose", { method: "POST", body: JSON.stringify({ path, card, button, ...(row ? { row } : {}) }) });
/** A rows card's all button, over the rows its confirm named. */
export const chooseOfferAll = (path: string, card: string, rows: string[]) =>
  request<{ card: OfferCard }>("/api/session-offers/choose", { method: "POST", body: JSON.stringify({ path, card, all: rows }) });
export const setOfferNotNow = (path: string, offer: string) => request<{ notNow: string[] }>("/api/session-offers/snooze", { method: "POST", body: JSON.stringify({ path, offer }) });
// A project's settings (§app.project-overseer/settings, shared/project-settings.ts).
export const getProjectSettings = (projectId: string) => request<ProjectSettingsInfo>(`${projectPath(projectId)}/settings`, { cache: "no-store" });
export const getSettingsHistory = (projectId: string) => request<SettingsHistoryRow[]>(`${projectPath(projectId)}/settings/history`, { cache: "no-store" });
/** Apply and Approve (or Land, `card` "local"): a trust grant, from this page only. */
export const applySettingsCard = (projectId: string, card: string, fingerprint: string) =>
  request<SettingsApplyResult>(`${projectPath(projectId)}/settings/apply`, jsonInit("POST", { card, fingerprint }));
/** Dismiss a card (Discard, for "local", with the fingerprint it showed). */
export const withdrawSettingsCard = (projectId: string, card: string, fingerprint?: string) =>
  request<ProjectSettingsInfo>(`${projectPath(projectId)}/settings/cards/${encodeURIComponent(card)}/withdraw`, jsonInit("POST", fingerprint ? { fingerprint } : {}));
/** Sova-wide cards, which have no project: only the chat that prepared one shows it (§chat.create-mode/settings-cards). */
export const getSovaSettingsCards = () => request<SovaCardsInfo>("/api/settings/cards", { cache: "no-store" });
/** `input`: what the person typed on the card; it goes with this request and nowhere else. */
export const applySovaSettingsCard = (card: string, fingerprint: string, input?: string) => request<SettingsApplyResult>("/api/settings/apply", jsonInit("POST", { card, fingerprint, ...(input !== undefined ? { input } : {}) }));
export const withdrawSovaSettingsCard = (card: string) => request<SovaCardsInfo>(`/api/settings/cards/${encodeURIComponent(card)}/withdraw`, jsonInit("POST", {}));
/** Cancel the held Save of the folder's edits: `cancelSave` keeps them, where the same call without it is Discard. */
export const cancelLocalSettingsSave = (projectId: string) => request<ProjectSettingsInfo>(`${projectPath(projectId)}/settings/cards/local/withdraw`, jsonInit("POST", { cancelSave: true }));
export const undoSettingsRow = (projectId: string, id: string) =>
  request<{ undone?: SettingsHistoryRow[]; card?: SettingsCardView }>(`${projectPath(projectId)}/settings/undo`, jsonInit("POST", { id }));
export const getProjectOffers = (projectId: string) => request<ProjectOffersAnswer>(`${projectPath(projectId)}/offers`, { cache: "no-store" });
export const approveProjectOfferRuns = (projectId: string, fingerprint: string) =>
  request<ProjectOffersAnswer>(`${projectPath(projectId)}/offers/approve`, { method: "POST", body: JSON.stringify({ fingerprint }) });

// ---- transcript cards: a session's cards, answering one, trusting a project's cards (§chat/transcript-cards) ----

/** The edits extensions refused or didn't check in a chat (§app.extensions/edit-refused), and its helpers' refused ones. */
export const getSessionEdits = (path: string) => request<import("../../shared/edit-asks").SessionEdits>(`/api/session-edits?path=${encodeURIComponent(path)}`, { cache: "no-store" });
/** Allow Once on a refused edit. */
export const allowRefusedEdit = (path: string, id: string) => request<{ ok: true }>(`/api/extensions/edit-refusals/${encodeURIComponent(id)}/allow`, { method: "POST", body: JSON.stringify({ path }) });
export const getSessionCards = (path: string) => request<SessionCardsAnswer>(`/api/session-cards?path=${encodeURIComponent(path)}`, { cache: "no-store" });
/** A press on a card, at once; `sent`: a gathered pick recorded once its message went out. A refusal that needs trust carries `needsTrust` in its body. */
export const answerSessionCard = (path: string, card: string, answer: CardAnswerValue, sent = false) =>
  request<{ card: CardInfo }>("/api/session-cards/answer", { method: "POST", body: JSON.stringify({ path, card, answer, ...(sent ? { sent } : {}) }) });
/** Trust a project's cards to act, or stop: a trust grant, from this page only. */
/** An extension's cards' trust, for its page (§chat.transcript-cards/trust). */
export const getExtensionCardsTrust = (id: string) => request<{ owner: string; name: string; trusted: boolean; drawing: boolean }>(`/api/session-cards/trust?ext=${encodeURIComponent(id)}`, { cache: "no-store" });
/** A drawing kind's built view (§chat.transcript-cards/drawing-kinds), the way getCardView gets a card's. */
export const getDrawingView = (path: string, kind: string, have?: string | null, wait = false, signal?: AbortSignal) =>
  request<{ ok: true; hash: string; code: string } | { ok: false; hash: string; error: string; outdated?: boolean }>(
    `/api/session-cards/drawing?path=${encodeURIComponent(path)}&kind=${encodeURIComponent(kind)}${have ? `&have=${encodeURIComponent(have)}` : ""}${wait ? "&wait=1" : ""}`,
    { cache: "no-store", ...(signal ? { signal } : {}) },
  );
/** Whether an extension's drawing at the top of the session list may run the extension's own commands: the user's yes, this and nothing else. */
export const getDrawingRuns = (id: string) => getExtensionCardsTrust(id).then((t) => t.drawing);
export const setDrawingRuns = (id: string, on: boolean) => setCardTrust(`list-top:${id}`, on).then(() => undefined);
/** The program an extension draws its area at the top of the session list with, or why there is none. */
export const getListTopView = (id: string, view: string, signal?: AbortSignal) =>
  request<{ ok: true; hash: string; code: string } | { ok: false; hash: string; error: string }>(`/api/extensions/${encodeURIComponent(id)}/list-top-view?view=${encodeURIComponent(view)}`, { cache: "no-store", ...(signal ? { signal } : {}) });
export const setCardTrust = (owner: string, on: boolean) => request<{ owner: string; trusted: boolean }>("/api/session-cards/trust", { method: "POST", body: JSON.stringify({ owner, on }) });
/** A view card's built code (§chat.transcript-cards/building): at once, or with `have` and `wait`, once a save changes it. */
export const getCardView = (path: string, type: string, have?: string | null, wait = false, signal?: AbortSignal) =>
  request<{ ok: true; hash: string; code: string } | { ok: false; hash: string; error: string; outdated?: boolean }>(
    `/api/session-cards/view?path=${encodeURIComponent(path)}&type=${encodeURIComponent(type)}${have ? `&have=${encodeURIComponent(have)}` : ""}${wait ? "&wait=1" : ""}`,
    { cache: "no-store", ...(signal ? { signal } : {}) },
  );
/** The state Sova keeps for a view's card. */
export const setSessionCardState = (path: string, card: string, state: unknown) =>
  request<{ ok: true }>("/api/session-cards/state", { method: "POST", body: JSON.stringify({ path, card, state }) });
/** A view's command, run as its card; a refusal that needs trust carries `needsTrust` in its body. */
export const runSessionCardCommand = (path: string, card: string, command: string, params: unknown) =>
  request<{ ok: boolean; status: number; body: unknown }>("/api/session-cards/run", { method: "POST", body: JSON.stringify({ path, card, command, params }) });
/** A project's card folders on its main checkout, read now, and whether its cards are trusted. */
export const getProjectCards = (projectId: string) => request<ProjectCardsAnswer>(`${projectPath(projectId)}/cards`, { cache: "no-store" });

// ---- The read-only folder viewer (shared/folder-read.ts) and Settings → Merge Queue ----
/** A folder's files: a project's at a ref, or one Sova ships. Never runs anything. */
export const listFolder = (src: import("../../shared/folder-read").FolderSource) =>
  request<import("../../shared/folder-read").FolderListing>(`/api/folders/list?src=${encodeURIComponent(JSON.stringify(src))}`, { cache: "no-store" });
/** One file of that folder, as text. */
export const readFolderFile = (src: import("../../shared/folder-read").FolderSource, path: string) =>
  request<import("../../shared/folder-read").FolderFile>(`/api/folders/read?src=${encodeURIComponent(JSON.stringify(src))}&path=${encodeURIComponent(path)}`, { cache: "no-store" });
type ModelChoiceWire = import("../../shared/merge-queue-settings").ModelChoice;
/** The review's and the merge thread's models for one project, on this computer; null = Same as new chats. */
export const putMergeModels = (projectId: string, models: { review?: ModelChoiceWire | null; thread?: ModelChoiceWire | null }) =>
  request<unknown>(`/api/merge-queue/projects/${encodeURIComponent(projectId)}/models`, jsonInit("PUT", models));
/** Saves the project-file settings onto the target as one commit, after the user confirmed; waits behind a run. */
export const saveMergeSettings = (projectId: string, changes: import("../../shared/merge-queue-settings").MergeSettingsChange) =>
  request<import("../../shared/merge-queue-settings").MergeSettingsSaveResult>(`/api/merge-queue/projects/${encodeURIComponent(projectId)}/settings`, jsonInit("POST", { changes, confirm: true }));
/** Turns the project's merge queue on or off on this computer. Turning it off with branches in line is refused with
    409 needs-confirm and what's in line (lib/queue-switch.ts switchRefusal) until it is sent again with `confirm`. */
export const switchMergeQueue = (projectId: string, on: boolean, confirm = false) =>
  request<import("./queue-switch").SwitchResult>(`/api/merge-queue/projects/${encodeURIComponent(projectId)}/switch`, jsonInit("POST", { on, ...(confirm ? { confirm: true } : {}) }));
/** Cancels a save waiting for the current branch. */
export const cancelMergeSettings = (projectId: string) => request<unknown>(`/api/merge-queue/projects/${encodeURIComponent(projectId)}/settings/pending`, { method: "DELETE" });

// -- Settings → Extensions --
const extPath = (id: string, tail = "") => `/api/extensions/${encodeURIComponent(id)}${tail}`;
const extPost = <T = { ok: true },>(path: string, body: unknown = {}) => request<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export const getExtensionsInstalled = () => request<ExtensionsInstalled>("/api/extensions/installed", { cache: "no-store" });
export const getExtensionLog = (id: string) => request<{ lines: { t: string; text: string }[] }>(extPath(id, "/log"), { cache: "no-store" });
export const inspectExtension = (what: { folder?: string; id?: string }) => extPost<ExtensionInspect>("/api/extensions/inspect", what);
export const installExtension = (folder: string, version: string) => extPost<{ id: string }>("/api/extensions/install", { folder, version });
export const approveExtension = (id: string, version: string) => extPost(extPath(id, "/approve"), { version });
export const chooseExtensionFolder = (id: string, folder: string, version: string) => extPost(extPath(id, "/folder"), { folder, version });
export const turnExtensionOn = (id: string) => extPost(extPath(id, "/on"));
export const turnExtensionOff = (id: string) => extPost(extPath(id, "/off"));
/** "Let {title} link computers without asking" (§mesh.lan/proposals): your own click only. */
export const setExtensionLinkTrust = (id: string, on: boolean) => extPost(extPath(id, "/link-trust"), { on });
export const extensionProgram = (id: string, action: "start" | "restart" | "reload" | "stop") => extPost(extPath(id, "/program"), { action });
/** The last reload of an extension in Development mode: held up to `wait` ms while it is still `have`. */
export const getExtensionRev = (id: string, have: number | undefined, wait: number, signal: AbortSignal) =>
  request<import("./ext-follow").RevAnswer>(extPath(id, `/rev${have === undefined ? "" : `?have=${have}&wait=${wait}`}`), { cache: "no-store", signal });
export const removeExtension = (id: string, deleteData: boolean) => request<{ ok: true }>(extPath(id), { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deleteData }) });

// -- MCP servers (§app/mcp) --
const mcpRow = (id: string, tail = "") => `/api/mcp/rows/${encodeURIComponent(id)}${tail}`;
export const getMcpServers = () => request<McpServers>("/api/mcp/servers");
/** A project's skill defaults for new chats, kept on this computer. */
export const getProjectSkills = (projectId: string) => request<ProjectSkillsView>(`${projectPath(projectId)}/skills`, { cache: "no-store" });
/** Approve or disallow skills (only the names given); answers the fresh view. */
/** A group switch's press on the wire: `group` is the group's id (the server keeps one Undo per folder and id). */
const groupBody = (group: string | undefined): { group?: string } => (group ? { group } : {});
export const setProjectSkills = (projectId: string, skills: Record<string, ApprovalState>, opts: { group?: string } = {}) =>
  request<ProjectSkillsView>(`${projectPath(projectId)}/skills`, jsonInit("PUT", { skills, ...groupBody(opts.group) }));
/** A project's context files for new chats, kept on this computer (shared/approvals.ts). */
export const getProjectContextFiles = (projectId: string) => request<ContextFilesView>(`${projectPath(projectId)}/context-files`, { cache: "no-store" });
export const setProjectContextFiles = (projectId: string, files: Record<string, ApprovalState>, opts: { group?: string } = {}) =>
  request<ContextFilesView>(`${projectPath(projectId)}/context-files`, jsonInit("PUT", { files, ...groupBody(opts.group) }));
/** Any folder's list, a project's or not: what the new chat's card decides through. */
export const getFolderApprovals = (cwd: string) => request<FolderApprovalsView>(`/api/folder-approvals?cwd=${encodeURIComponent(cwd)}`, { cache: "no-store" });
/** `group`: a group switch's press, by its group's id (lib/approval-undo): the only save that skips rows already
    on and answers an Undo token, kept by the server per folder and group. */
export const setFolderApprovals = (cwd: string, change: { files?: Record<string, ApprovalState>; skills?: Record<string, ApprovalState>; group?: string }) =>
  request<FolderApprovalsView>("/api/folder-approvals", jsonInit("PUT", { cwd, ...(change.files ? { files: change.files } : {}), ...(change.skills ? { skills: change.skills } : {}), ...groupBody(change.group) }));
/** Undo of a group switch's save (the answer's `undo` token): every record that save wrote back as it was. */
export const undoFolderApprovals = (cwd: string, undo: string) => request<FolderApprovalsView>("/api/folder-approvals", jsonInit("PUT", { cwd, undo }));
export const undoProjectContextFiles = (projectId: string, undo: string) => request<ContextFilesView>(`${projectPath(projectId)}/context-files`, jsonInit("PUT", { undo }));
export const undoProjectSkills = (projectId: string, undo: string) => request<ProjectSkillsView>(`${projectPath(projectId)}/skills`, jsonInit("PUT", { undo }));
/** Settings → General: "New context files and skills start on", this computer's. */
/** A mid-chat line's Turn On: into the folder's list, and it loads in this chat too (the page's only). */
export const decideInChat = (path: string, kind: "context" | "skill", item: string, state: "approved" | "disallowed") =>
  request<unknown>("/api/sessions/approval", jsonInit("POST", { path, kind, item, state }));
export const getContextApproval = () => request<ContextApprovalSetting>("/api/settings/context-approval", { cache: "no-store" });
export const setContextApproval = (allowWithoutAsking: boolean) => request<ContextApprovalSetting>("/api/settings/context-approval", jsonInit("PUT", { allowWithoutAsking }));
/** Settings → General's Agents' CPU (server/agent-cpu.ts): the optional ceiling on every agent's CPU together. */
export const getAgentCpu = () => request<AgentCpuState>("/api/settings/agent-cpu", { cache: "no-store" });
export const setAgentCpu = (maxCores: number | null) => request<AgentCpuState>("/api/settings/agent-cpu", jsonInit("PUT", { maxCores } satisfies AgentCpuSet));
/** Settings → Keyboard's keyboard sets (server/keybindings.ts): the whole document with its revision, read and replaced
    (a PUT from an out-of-date revision is a 409 whose body is a KeyboardSetsRefusal, on ApiError's `body`).
    `background`: the re-read when the page comes back (keyboard-sets.ts), which waits its turn (request-gate). */
export const getKeyboardSets = (background = false) => request<KeyboardSetsAnswer>("/api/settings/keybindings", { cache: "no-store" }, background);
export const putKeyboardSets = (save: KeyboardSetsSave) => request<KeyboardSetsAnswer>("/api/settings/keybindings", jsonInit("PUT", save));
/** Settings → Search (server/web/search-settings-routes.ts): the local search service's switch and standing. */
export const getSearchSettings = () => request<SearchSettingsInfo>("/api/settings/search", { cache: "no-store" });
export const setSearchLocalService = (localService: boolean) => request<SearchSettingsInfo>("/api/settings/search", jsonInit("PUT", { localService }));
export const startSearchLocalService = () => request<SearchSettingsInfo>("/api/settings/search/local/start", jsonInit("POST"));
export const getProjectMcp = (projectId: string) => request<McpProjectServers>(`/api/projects/${encodeURIComponent(projectId)}/mcp`);
/** Add and Check: answers once the Check has finished; a failed Check is a row in state failed. */
export const addMcpServer = (server: McpNewServer) => request<McpServerRow>("/api/mcp/servers", jsonInit("POST", server));
export const editMcpServer = (id: string, entry: { address: string; secret?: string } | { command: string; secret?: string; secretName?: string }) =>
  request<McpServerRow>(mcpRow(id), jsonInit("PUT", entry));
export const removeMcpServer = (id: string) => request<McpServers>(mcpRow(id), { method: "DELETE" });
export const switchMcpServer = (id: string, change: { newChats: boolean } | { tool: string; on: boolean }) => request<McpServerRow>(mcpRow(id), jsonInit("PATCH", change));
/** Approves the version shown. 409 `{code: "changed", row}` when the entry has moved on. */
export const approveMcpServer = (id: string, version: string) => request<McpServerRow>(mcpRow(id, "/approve"), jsonInit("POST", { version }));
export const checkMcpServer = (id: string) => request<McpServerRow>(mcpRow(id, "/check"), { method: "POST" });
export const saveMcpSecret = (id: string, name: string, value: string) => request<McpServerRow>(mcpRow(id, `/secrets/${encodeURIComponent(name)}`), jsonInit("PUT", { value }));
export const removeMcpSecret = (id: string, name: string) => request<McpServerRow>(mcpRow(id, `/secrets/${encodeURIComponent(name)}`), { method: "DELETE" });
export const startMcpSignIn = (id: string) => request<McpSignIn>(mcpRow(id, "/sign-in"), { method: "POST" });
export const readMcpSignIn = (id: string) => request<McpSignIn>(mcpRow(id, "/sign-in"));
export const finishMcpSignIn = (id: string, address: string) => request<McpSignIn>(mcpRow(id, "/sign-in/address"), jsonInit("POST", { address }));
export const cancelMcpSignIn = (id: string) => request<unknown>(mcpRow(id, "/sign-in"), { method: "DELETE" });

// ---- the merge thread's Run Logs chip (§app.merge-queue/run-logs, shared/merge-run-logs.ts) ----
/** The run folders' size of the project whose merge thread is `session` (404: it isn't one). */
export const fetchRunLogsOfThread = (session: string) =>
  request<import("../../shared/merge-run-logs").RunLogsInfo>(`/api/merge-queue/run-logs?session=${encodeURIComponent(session)}`, { cache: "no-store" });
/** Clean Logs: the user's own click, confirmed. */
export const cleanRunLogs = (project: string) => request<import("../../shared/merge-run-logs").RunLogsCleaned>("/api/merge-queue/run-logs/clean", jsonInit("POST", { project, confirm: true }));

// ---- the queue screen (§app.merge-queue/explainer, §app.merge-queue/health) ----
const mqProject = (projectId: string, tail: string) => `/api/merge-queue/projects/${encodeURIComponent(projectId)}/${tail}`;
const query = (q: Record<string, string | number | undefined>) => {
  const s = Object.entries(q)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join("&");
  return s ? `?${s}` : "";
};
/** The setup in force, and the Setup chat's proposal read live from its working copy. */
export const getSetupMap = (projectId: string) => request<import("../../shared/merge-queue-setup-map").SetupMapAnswer>(mqProject(projectId, "setup-map"), { cache: "no-store" });
/** The main branch's setup versions, newest first. */
export const getSetupHistory = (projectId: string, limit = 20) => request<import("../../shared/merge-queue-setup-map").SetupHistoryAnswer>(mqProject(projectId, `setup-history${query({ limit })}`));
/** One page of finished entries, newest first; `before`: the previous page's `next` (Show Older); `branch`: a search. */
export const getMergeHistory = (projectId: string, q: { before?: string; branch?: string; limit?: number } = {}) =>
  request<import("../../shared/merge-queue-health").MergeHistoryPage>(mqProject(projectId, `history${query(q)}`), { cache: "no-store" });
/** The health summary over the last `days`. */
export const getMergeHealth = (projectId: string, days = 30) => request<import("../../shared/merge-queue-health").MergeQueueHealth>(mqProject(projectId, `health${query({ days })}`), { cache: "no-store" });
/** The queue counted over the last `days` (§app.merge-queue/history-summary): the Merge Queue tab's week. */
export const getMergeHistorySummary = (projectId: string, days = 7) => request<import("../../shared/merge-digest").MergeDigest>(mqProject(projectId, `history-summary${query({ days })}`), { cache: "no-store" });
/** Every flaky test the queue has counted. */
export const getFlakyTests = (projectId: string) => request<{ tests: import("../../shared/merge-queue-health").MergeFlakyTest[] }>(mqProject(projectId, "flaky"), { cache: "no-store" });
/** Fix in New Chat on a flaky test: a fresh chat on a new branch, told the test and every run that saw it. */
export const fixFlakyTest = (projectId: string, key: string) => request<{ session: string; path: string; branch?: string; worktree?: string }>(mqProject(projectId, "flaky/fix"), jsonInit("POST", { key }));
/** Clean Run: the next run (or this failed entry's, put back in line) starts from an empty merge copy. */
export const startCleanRun = (projectId: string, entry?: string) => request<unknown>(mqProject(projectId, "clean-run"), jsonInit("POST", entry ? { entry } : {}));
/** The queue's recorded changes, newest first: of one entry, run or branch, or the whole queue; `before` a seq. */
export const getMergeEvents = (projectId: string, q: { entry?: string; run?: string; branch?: string; by?: string; kind?: string; before?: number; limit?: number } = {}) =>
  request<import("../../shared/merge-queue").MergeEventsPage>(mqProject(projectId, `events${query(q)}`), { cache: "no-store" });
