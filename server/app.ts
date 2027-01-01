// The server's Hono app and its routes (buildApp), with nothing started: no listener, no
// usage-helper child, no timers or loops. server/index.ts builds it, listens and boots everything
// else; tests build it to drive routes through app.request() (no socket).
import { modelCapabilities } from "../shared/antigravity";
import { createNewChatFile } from "./chat-homes/place";
import { registerJobRoutes } from "./background-jobs-routes";
import { chatHostHealth } from "./chat-host";
import { holderAlive, readLock } from "./chat-runtime/writer-lock";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { isScratch, isScratchFolder, makeScratchFolder, markScratch } from "./scratch-sessions";
import { SCRATCH_LOCAL_ONLY, SCRATCH_NO_GROUP } from "../shared/scratch-sessions";
import type { IncomingMessage } from "node:http";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serveStatic } from "@hono/node-server/serve-static";
import { type Context, Hono } from "hono";
import { createHash } from "node:crypto";
import { bodyLimit } from "hono/body-limit";
import { chatBodyLimited } from "./chat-body-limit";
import { registerTimeSpentRoutes } from "./time-spent-routes";
import { compress } from "hono/compress";
import { isDirectLocal } from "./compression";
import { replyTimingsOf, sessionIdOfPath } from "./reply-facts";
import { asksForRows, type RowsQuery, transcriptLight, transcriptRows } from "./transcript-rows";
import { rowsFor, wireOf } from "./wire-rows";
import { etagMatches, imageIndex, transcriptImage } from "./transcript-image";
import { claudeToolContent, parseToolIds, piToolContent } from "./transcript-tool";
import { resolveClaudeSession } from "./claude-transcript";
import { registerOrgRoutes } from "./org-routes";
import { registerWrapupRoutes } from "./wrapup-routes";
import { registerProjectOverseerRoutes } from "./project-overseer-routes";
import { registerProjectCostRoutes } from "./project-costs-routes";
import { registerProjectFileRoutes } from "./project-files-routes";
import { registerMcpRoutes } from "./mcp/routes";
import { registerReadAgainRoute } from "./extension-read-again";
import { registerExtensionRoutes } from "./extension-routes";
import { registerSessionOfferRoutes } from "./session-offers-routes";
import { registerTranscriptCardRoutes } from "./transcript-cards-routes";
import { registerPairRoutes } from "./topic-pairs";
import { setFileCopyGuards } from "./project-files-tool";
import { registerProjectRoutes } from "./projects/routes";
import { registerSessionSpecRoutes } from "./session-spec-routes";
import { registerProjectServiceRoutes } from "./project-services/routes";
import { readOnlyRequest } from "./read-only-requests";
import { registerMergeCardRoutes } from "./merge-queue/routes";
import { registerFolderReadRoutes } from "./folder-read";
import { registerServicesViewRoutes } from "./project-services/view-routes";
import { serverStart } from "./project-services/self-host";
import { registerDecisionRoutes } from "./decisions-routes";
import { registerConversationDraftRoutes } from "./conversation-draft-routes";
import { registerVoiceRoutes } from "./voice/service";
import { registerSessionShareRoutes } from "./session-shares-routes";
import { mountTourRoutes } from "./tour-routes";
import { mountDesignRoutes } from "./design/routes";
import { mountPlaybookRunRoutes } from "./playbook-runs/routes";
import { playbookContents } from "./playbook-runs/contents";
import { installPageReaderSandbox } from "./design/page-paths";
import { ensureTourToolRuntime, setTourNeedsYou, setTourResumed } from "./tours/runtime";
import { setTourSignInWaits, tourResumedNotifier, tourSignInNotifier } from "./tours/sign-in-notice";
import { registerSessionForkRoutes } from "./session-fork-routes";
import { mountPreviewLinks } from "./preview-links-routes";
import { sharingOffResponse } from "./share/sharing-off";
import { mountPublicLinks } from "./public-links-routes";
import { mountShareGateway } from "./share/gateway-routes";
import { mountOutreachRelay } from "./outreach/relay";
import { mountOutreach } from "./outreach/routes";
import { deliverFrames, framesDraft, postedFrames, POSTED_FRAMES_MAX } from "./ws";
import { COMPOSER_HEADER, type NewSessionBody, type SessionPromptBody } from "../shared/wire-areas";
import { mountWritingGate, refusedAnswer, writingRefused } from "./wire-gate";
import { mountChatActions } from "./chat-actions";
import { acquireChatHandle, type ChatHandle, chatHandle, chatHandleById, chatHandles, chatsKnown, chatStartRefusal, getModelRuntime, ModeRefusedError, setOpeningChoice } from "./chat-handle";
import { restorePick } from "../pi-config/extensions/subagents/subagent-profiles.ts";
import { canonicalPath, resolveSessionPath, SESSIONS_DIR } from "./paths";
import { readJsonObject } from "./json-body";
import { agentRoot, stateRoot } from "./state-root";
import { runtimeInfo } from "./runtime-choice";
import { claudeCodeModelCount, listModels, listRegistryModels, resolveContext } from "./models";
import { setFavorite } from "./model-favorites";
import { markOwned } from "./write-guard";
import { addWebSession } from "./web-sessions";
import { draftForClient, isDraftMode, markerOf, putBackDraft, setDraft } from "./drafts";
import { shellOutputPage } from "./shell-output";
import { worktreeInsights } from "./worktrees";
import { DiffError, gitDiffs, scopeFromQuery } from "./git-diff";
import { getAgentsInsight, getHiddenWorkers, getMemberInbox, getSessionInsight, setInsightLinks, getUsageHistory, getUsageInsight, getUsageStrip, refreshUsageInsight } from "./insights";
import { registerUsageRoutes } from "./usage-routes";
import { registerChatUsageRoutes } from "./chat-usage-routes";
import { sessionFeed } from "./session-feed";
import { idleReadout } from "./idle-readout-view";
import { ARCHIVED_COUNT_HEADER, ARCHIVED_GLANCE_HEADER, archivedGlance, inOpenScope, LIST_SAVED_HEADER, LIST_SAVED_QUERY, LIST_VERSION_HEADER } from "../src/lib/summary-diff";
import { archiveSession, cleanupSessions, deleteAllScratch, deleteScratchSession, getSessionSummary, idOf, lastListedRows, listCwds, listSessionFiles, listSessions, listSessionsAfresh, onSessionArchived, savedListing } from "./sessions-index";
import { isQuietChat, quietModeRefusal } from "../shared/quiet-chats";
import { cleanSessionTitle, readSessionTitleRecords, SESSION_TITLE_MAX, setSessionTitle, titleNewChat } from "./session-titles";
import { fixedNameRefusal } from "../shared/fixed-names";
import { rowsOf } from "./transcript";
import { parsePiBranchYielding, readBranch, unknownEntries } from "./harness/pi/reader";
import { contextOfBranch } from "./harness/pi/usage";
import { appendToClosedFile, mintSessionId, type NewSessionFile } from "./harness/pi/state";
import { modelCheck, modelCheckStatus } from "./harness/pi/model-sync";
import { claudeCatalogInfo } from "./claude-models-sync";
import { reapplyModelLevels } from "./harness/pi/open";
import { type ChatJob, LINK_MEMBER, PROFILE, SUBAGENT_PROFILE } from "./harness/state-kinds";
import { connectFolder, jobOfRequest, jobSeed } from "./chat-job";
import { checkTmpImage, deleteAttachment, MAX_ATTACHMENT_BYTES, readTmpImage, saveUploadedImage, sessionAttachmentsDir, UploadError } from "./attachments";
import { listFolders } from "./folders";
import { listProjectFiles } from "./files";
import { getGitSummary } from "./git-summary";
import { configureCleanup, worktreesSummary } from "./worktree-cleanup";
import { compressedGuard } from "./archive-compress/guard";
import { isReadable, readableOrError } from "./archive-compress/read";
import { COMPRESSED_REFUSAL, compressedAt, compressedRowAt, compressedRowOfId, compressionOf } from "./archive-compress/store";
import { unpackChat, UnpackError } from "./archive-compress/unpack";
import { realRetireDeps, removeFinished, restoreRetired } from "./worktree-retire";
import { retirementViewOf } from "./worktree-retire-view";
import { cleanupAnswer, pendingWhileOff, removeGate, summaryWhileOff, viewWhileOff } from "./cleanup-switch";
import { providerWord } from "../shared/fireworks";
import type { SessionSummary, WorktreeRestoreRequest } from "../shared/protocol";
import { applyLoadout, getSessionSetup, readSetupFile } from "./session-setup";
import { notPageNorProven } from "./mesh/click-proof";
import { OrgError } from "./org-error";
import { getContextView } from "./context-tab";
import { getSessionTools } from "./session-tools";
import { isOrgSession, ORG_NOT_GROUPED } from "./org-sessions";
import { assignSession, cleanGroupLabel, createGroup, deleteGroup, GROUP_LABEL_MAX, readGroups, updateGroup } from "./session-groups";
import { promptGroup } from "./group-prompt";
import { AUTO_TITLE_MAX_PATHS, TOOL_CONTENT_MAX_IDS, type SessionsDirInfo, type SessionTitleSource, type ProjectModeApprovalNeeded, type ToolContentResponse, type WorkerChoice, type WorkerResumeResult } from "../shared/protocol";
import { findTarget, isTargetName, listRemoteFolders, listTargets, normalizeRemotePath, targetDir, targetsFile, validateNewSessionCwd } from "./targets";
import { isExplanationId, listExplanations, readExplanationPage } from "./explanations";
import { switchMode } from "./mode";
import { configureSession } from "./sessions-configure";
import { applyProfile, registerProfileRoutes } from "./session-profile-routes";
import { registerProfileSwitchRoutes } from "./profile-switch";
import { makeChatDefault, registerProfileEditorRoutes } from "./profile-editor-routes";
import { startOnDefault, startScratchModes } from "./default-start";
import { setupChatRoute } from "./share/setup-chat";
import { resolveChoice, singletonHolder, snapshotKey } from "./session-profile";
import type { ProfilePick } from "./profile-sources";
import { CREATE_NO_DEFAULT, createNotNamed, singletonRunningText, THINKING_LEVELS } from "../shared/profiles";
import { delegateInfo, delegateOptions, saveDelegateSettings, type DelegateSources } from "./delegate";
import { subagentProfilesInfo, requireSubagentProfile, restoreReplacedProfiles, saveSubagentProfileDefault, saveSubagentProfiles } from "./subagent-profiles";
import { saveSpecSettings, specInfo, specOptions } from "./spec-settings";
import { saveTeamDefaults, teamDefaultsInfo, teamOptions } from "./team-defaults";
import { saveTeamBriefingMode, teamBriefingModeInfo } from "./briefing-mode";
import { endReviewInfo, saveEndReview } from "./end-review";
import { providerLimitsInfo, providerWaiting, saveProviderLimits } from "./provider-limits";
import { modelInstructionsInfo, saveModelInstructions } from "./model-instructions";
import { modelDenial, readModelPolicy, writeModelPolicy } from "./model-policy";
import { listThemes } from "./themes";
import { registerScheduleRoutes } from "./schedule-routes";
import { readWebSettings, webInForce, writeWebSettings } from "./web-settings";
import { alignSettingsInfo, saveAlignSettingsBody } from "./align-settings";
import { readSummarizerSettings, writeSummarizerSettings } from "./topic-outline-settings";
import { setBranchBulletWriter, summaryLineWriter } from "./merge-queue/branch-summaries";
import { claudeCliStatus } from "./claude-status";
import { accountSetup } from "./account-setup";
import { antigravityInfoChecked, antigravitySwitched, checkAntigravity } from "./antigravity/status";
import { AutoTitleSweep, autoTitlePaths, nameSession, shortenPicks, traceToFile, type NameDeps } from "./session-autotitle";
import { setSummaryWriter, summaryFromChain } from "./version-summaries";
import { parseSessionTitleSettings, readSessionTitleSettings, sessionTitleSettingsInfo, writeSessionTitleSettings } from "./session-titles-settings";
import type { LlmRuntime } from "./decide-llm";
import { claudeLoginEnv, registerClaudeAccountRoutes } from "./claude-accounts";
import { OpenAiLoginService, registerOpenAiLoginRoutes } from "./openai-login";
import { linkFireworksReading, linkOllamaReading, ProviderKeysService, registerProviderKeyRoutes, takeFireworksKey } from "./provider-keys";
import { registerFireworksRoutes } from "./fireworks/routes";
import { chatOnlyModes, CREATE_NOT_TAKEN, modeInfo, parseModeRequest, readMode } from "./mode-state";
import { defaultMemoryChoice } from "./memory/settings";
import { registerMemoryRoutes } from "./memory/routes";
import { parseSandboxBody, sandboxCommand, sandboxLowers } from "./sandbox-state";
import { WORKER_ID_RE } from "./worker-resume";
import { meshApi, meshRoutes } from "./mesh";
import { registerCommandsRoutes } from "./commands-routes";
import { auditStart, registerAuditRoutes } from "./command-audit";
import { mountDetails } from "./mesh/details";
import type { Machine } from "./mesh/details-collect";
import { mountResync } from "./mesh/resync";
import { areasForbid, probePeer } from "./mesh/hello";
import { LINK_LIVE, meshLinks } from "./mesh/links";
import { mountLinks } from "./mesh/links-routes";
import { mountTransport } from "./transport/routes";
import { mountChatsFolder } from "./chat-homes/move-routes";
import { deliverLinkMessage, heldSessionPath, notifyLinksChanged, setLinksSource } from "./link-delivery";
import { linkSandbox, linkSandboxOf } from "./link-sandbox";
import { mountSync } from "./sync";
import { mountClaudePool } from "./claude-pool";
import { clearPicksOf } from "./claude-pool/agent";
import { markSeen } from "./seen";
import {
  attentionForWire,
  clearOverseer,
  overseerInfo,
  overseerSettingsInfo,
  renderPeerRead,
  saveOverseerSettings,
  overseerAbilities,
  overseerAutonomy,
  revokePermit,
} from "./overseer";
import { readNotes, writeNotes } from "./overseer-store";
import { problemOf } from "../shared/form-rules";
import { NOTES_RULE } from "../shared/overseer-limits";
import { pathOfId, promptSession } from "./session-prompt";
import { memberOfSend, noteStartedBy, sessionSenders, starterFor } from "./session-senders";
import { mountClaudeHandover } from "./claude-handover";
import { parseLabelPairs, rowWithLabels, withLabels } from "./session-labels";
import { registerSessionFileRoute } from "./session-file-route";
import { registerLabelRoutes } from "./session-labels-routes";
import { registerCheckChatRoutes } from "./check-chats-routes";
import { OVERSEER_SENDER_HEADER, overseerSender } from "./overseer-sender";
import { checkRename, IdeaConflictError, IdeaError, ideaDetail, ideasInfo, parseIdeaId, updateIdea, type IdeaUpdate } from "./overseer-ideas";
import { renameIdeaEverywhere } from "./overseer-idea-tools";
import { addTodo, clearDone, removeTodo, reorderTodos, TodoConflictError, TodoError, TodoNotFoundError, todosInfo, updateTodo } from "./overseer-todos";
import { askerOf } from "./extension-asker";
import { extensionPasses, passOpens } from "./extension-pass";
import { findExtension, listExtensions, proxyExtension, serveExtensionFile } from "./extensions";
import { decisions, decisionSettings, decisionsReady } from "./decide-runtime";
import { alignTriage } from "./align-triage";
import { workerChecks } from "./worker-checks";
import { decisionsInfo, decisionsOptions, deleteKey, probeDecisions, putJevKey, saveDecisions } from "./decide-routes";
import { tagRoutes } from "./tags-backfill";
import { pushRoutes } from "./push-routes";
import { chatTrialRoutes } from "./chat-trial-routes";
import { sessionsChanged } from "./list-generation";
import { attentionChanged } from "./attention-memo";
import { dismissChat, undoDismissal } from "./needs-you-dismissed";
import { resourceMonitor } from "./resource-monitor";
import { routeOpName } from "./stall-recorder-route";
import { opEnd, opStart, stallRecording } from "./stall-recorder";
import { registerNetworkRoutes } from "./networks/routes";
import { MARK_ROUTE, parseMarkRequest, UNCHECKED_MAX } from "../pi-config/extensions/worktrees/mark.ts";
import { callerKeys } from "./caller-keys";
import { authGate, CALLER_HEADER, extensionCaller, isExtensionKey, listenerPeer, SERVER_HEADER, TOKEN_HEADER, unlock, pair, revealToken, setExtensionKeyCheck, setExtensionPassCheck } from "./auth";
import { localRequest } from "./mesh/proxy";
import { notPage, pageFrameRefusal, pageOnlyRefusal, personWatching, yourClickBody, yourClickRefusal } from "./page-only";
import { registerProjectSettingsRoutes } from "./project-settings-routes";
import { registerSovaSettingsRoutes } from "./sova-settings-routes";
import { registerSearchSettingsRoutes } from "./web/search-settings-routes";
import { webHelpersFound } from "./web/helpers";
import { registerAgentCpuRoutes } from "./agent-cpu";
import { registerKeybindingRoutes } from "./keybindings";
import { setSovaSettingsDeps } from "./sova-settings";
import { setCreateSettingsRun } from "./create-settings-tool";
import { runCreateSettings } from "./create-settings-run";
import { isProjectModeId } from "../shared/project-modes";
import { extensionKeys } from "./extension-keys";
import { actsAsExtension, answerWithoutDrafts, EXTENSION_DRAFT_REFUSAL, EXTENSION_FIRST_PROMPT, extensionDoorRefusal, extensionFrameRefusal, isDraftRead, mayActAsExtension } from "./extension-doors";
import { extensionSenderOf } from "./extension-sender";
import { registerUpdatesRoutes } from "./updates/routes";
import { registerLinkOpenRoutes } from "./link-open-routes";
import { registerLinkReachRoutes } from "./link-reach/routes";

/** The built frontend; SOVA_DIST: another build (a test's scratch one), as SOVA_SHARE_DIST is for the share page. */
const DIST_DIR = process.env.SOVA_DIST || resolve(dirname(fileURLToPath(import.meta.url)), "..", "dist");
/** tokens.css and base.css, served as is at /design/* for extension UIs (server/extensions.ts); drawing.js and
    drawing.css beside them come from the build (DIST_DIR). */
const DESIGN_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "src", "design");
/** AGENTS.md for the connection agent (owned by pi-config's remote extension team; read per request). */
const CONNECT_TEMPLATE = fileURLToPath(new URL("./connect-agent-template.md", import.meta.url));

/** When this process started, and the commit its checkout had then (§chat.profiles/live-commit).
    One source with serverStart(): POST /api/updates/restart answers the same startedAt, which the
    Settings block waits to see change. */
const SERVER_STARTED_AT = serverStart().startedAt;
export const SERVER_HEAD: string | null = (() => {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: dirname(fileURLToPath(import.meta.url)), timeout: 5_000, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    return null;
  }
})();
/** The runtime this process runs on and the one the choice asks for (§app.server-runtime/health). */
export const SERVER_RUNTIME = runtimeInfo(process.env);

/** What the app needs from the startup side. */
export interface AppDeps {
  /** A session's raw custom entries (its held runtime's branch, else its file's): the links
      sandbox reads its `sandbox` and `worktrees` entries from them (server/link-sandbox.ts). */
  extensionEntriesOf(path: string): Promise<readonly unknown[]>;
  /** The computer the mesh's per-host details read (battery, model, memory; server/mesh/details-collect.ts).
      Absent: this one. Route tests pass a stand-in, so no test reads the host's or starts its tools. */
  machine?: Machine;
}

let built = false;

/** Build the app and register its routes; starts nothing. Once per process: the routes register
    process-wide hooks (session archive, links source, Claude accounts). */
export function buildApp(deps: AppDeps) {
  if (built) throw new Error("buildApp: the app is built once per process");
  built = true;
  /** The chat a person's action on it needs: open, or opened now, as a send opens a chat closed while
      quiet (§chat.transcript/instant-open), never "open the chat first". A missing file is a 404; a
      session that can't open (a TUI holds it, its remote placeholder folder is gone) is refused with why. */
  async function chatFor(path: string): Promise<{ chat: ChatHandle } | { status: 404 | 409; error: string }> {
    if (!existsSync(path)) return { status: 404, error: "Session file not found" };
    try {
      return { chat: await acquireChatHandle(path) };
    } catch (err) {
      return { status: 409, error: err instanceof Error ? err.message : String(err) };
    }
  }
  const app = new Hono();

  // The gate (server/auth.ts, §app.access/gate), first so it stands before everything, and the
  // X-Sova-Server mark on every answer (a refusal and the static shell included), which the preview
  // proxy refuses to pass on. In-process calls and the peer listener are never asked. An installed
  // extension's own key is checked by server/extension-keys.ts (§app.extensions/backend-key).
  setExtensionKeyCheck(extensionKeys);
  extensionPasses.register({ active: (id) => !!findExtension(id)?.api });
  setExtensionPassCheck({ holderOf: (v) => extensionPasses.holderOf(v), opens: passOpens });
  // Every request is a named operation on the stall recorder's board, by its route pattern: never
  // its URL (server/stall-recorder.ts).
  app.use("*", async (c, next) => {
    if (!stallRecording()) return next();
    const op = opStart(routeOpName(c));
    try {
      await next();
    } finally {
      opEnd(op);
    }
  });
  app.use("*", async (c, next) => {
    const refused = authGate(c);
    if (refused) return refused;
    // Who ran what (server/command-audit.ts, §app.command-audit/record): only a call that shows the
    // token; noted once answered, off the answer's path. Neither step can change the answer.
    const audited = auditStart(c);
    // A door an extension's key never opens (server/extension-doors.ts, §app.extensions/not-you).
    const closed = extensionDoorRefusal(c);
    if (closed) {
      audited?.(403, closed.route);
      return c.json({ error: closed.error, extensionRefused: true }, 403, { [SERVER_HEADER]: "sova" });
    }
    // A chat's unsent draft never reaches an extension (§app.extensions/reads-chats): not its route, nor a word of it in any answer.
    const extension = mayActAsExtension(c) && actsAsExtension(c);
    if (extension && isDraftRead(c.req.method, new URL(c.req.url).pathname)) {
      audited?.(403, "/api/sessions/draft");
      return c.json({ error: EXTENSION_DRAFT_REFUSAL, extensionRefused: true }, 403, { [SERVER_HEADER]: "sova" });
    }
    await next();
    if (extension) c.res = await answerWithoutDrafts(c.res);
    try {
      c.res.headers.set(SERVER_HEADER, "sova");
    } catch {
      // a proxied answer's headers are immutable: copy it
      c.res = new Response(c.res.body, c.res);
      c.res.headers.set(SERVER_HEADER, "sova");
    }
    audited?.(c.res.status, c.req.routePath);
  });

  // A writing request from another version never reaches its route (§mesh.compatibility/refusal).
  mountWritingGate(app);

  // A request that may change something starts the next session listing afresh, before it runs and
  // again once it answered, so its caller's next listing shows the change (§app.session-list/listing-reuse).
  // A POST that only reads (readOnlyRequest: a page's status polls, its time report) doesn't.
  app.use("*", async (c, next) => {
    const writes = c.req.method !== "GET" && c.req.method !== "HEAD" && !readOnlyRequest(c.req.method, c.req.path);
    if (writes) sessionsChanged();
    try {
      await next();
    } finally {
      if (writes) sessionsChanged();
    }
  });

  // gzip/deflate for the JSON API (a transcript is MBs), when the client asks for it. Registered
  // first so it wraps every /api route. hono/compress skips what must pass as is: responses that
  // already carry a Content-Encoding, 206s, HEAD, Cache-Control: no-transform, and types it doesn't
  // deem compressible (images, text/event-stream). Its 1 KB threshold reads Content-Length, which
  // c.json doesn't set, so small JSON is gzipped too (~20 bytes more). The static app, /ext and
  // /peer aren't under it. Not for a browser on this machine connecting directly (isDirectLocal).
  const gzip = compress();
  const gzipUnlessLocal = (c: Context, next: () => Promise<void>) => {
    const incoming = (c.env as { incoming?: IncomingMessage } | undefined)?.incoming;
    return incoming && isDirectLocal(incoming) ? next() : gzip(c, next);
  };
  app.use("/api/*", gzipUnlessLocal);
  // The design files an extension's page links, the drawing module above all: hundreds of KB, mostly over a phone's link.
  app.use("/design/*", gzipUnlessLocal);

  // A compressed chat is never opened or read: a route asked about one answers 409 (§app.session-list/archive-compression).
  app.use("/api/*", compressedGuard());

  app.onError((err, c) => {
    // Sharing is off (§mesh.public/sharing-off): a link store refused before writing anything.
    const off = sharingOffResponse(err, c);
    if (off) return off;
    console.error("[api]", err);
    return c.json({ error: err.message }, 500);
  });

  // What this process runs (§chat.profiles/live-commit): its start and its checkout's commit then, and how
  // many entries its pi can't read it has met (§app.harness/unknown-entries; a number only, the route is open).
  app.get("/api/health", (c) => c.json({ ok: true, startedAt: SERVER_STARTED_AT, head: SERVER_HEAD, runtime: SERVER_RUNTIME, chatHost: chatHostHealth(), unknownEntries: unknownEntries() }));
  // A browser's way in (§app.access/unlock): the token it was given sets the install's cookie.
  app.post("/api/auth/unlock", bodyLimit({ maxSize: 4096 }), unlock);
  // Both routes stay behind the gate, and refuse peer-listener and relayed calls as well.
  app.post("/api/auth/pair", pair);
  app.get("/api/auth/token", revealToken);
  // Gated like everything else: 200 means this browser's cookie is good, a 401 that it is locked.
  app.get("/api/auth/status", (c) => c.json({ ok: true }));
  // The Access page's networks (server/networks/routes.ts): local-only; trusting is the operator's own click.
  registerNetworkRoutes(app);
  // The folder this server lists sessions from (its agent dir's), which the empty list names.
  app.get("/api/sessions/dir", (c) => c.json({ sessionsDir: SESSIONS_DIR, home: homedir() } satisfies SessionsDirInfo));
  // Updates: what runs, the daily check, and the operator's upgrade.
  registerUpdatesRoutes(app);
  // An outside link the user clicks in Sova's app window here, handed to their normal browser.
  registerLinkOpenRoutes(app);
  // A localhost link opened from another device: this computer's networks, and a copy made reachable on one.
  registerLinkReachRoutes(app);

  // The body is the list as it always was; with the session feed running, read in turn with its
  // re-diffs and named by the version it is at, so a tab can apply the feed's `rows` frames from it.
  // A window reads it on loading (and on a resync): built afresh, never a kept list
  // (§app.session-list/listing-reuse), so a refresh shows a change no watch heard. A window that already holds a
  // list says so (`again=1`: it came back to the tab, its feed reconnected or nudged it): the list the server holds
  // answers, the feed's last clean comparison or any listing listSessions would hand out, never a rebuild of every row.
  // `scope=open` leaves out workers' sessions and archived rows no org or project owns, unless live (inOpenScope), with what
  // the page counts from them in headers (archivedGlance)
  // (§app.decisions/list-rows): a window's first read; it reads the whole list when something needs those rows.
  app.get("/api/sessions", async (c) => {
    // A request the page gave up on (no byte for 20 s: it aborted and sent again, §app.session-list/list-reads):
    // nothing is read for it, and an ask still waiting when its turn comes is dropped by feed.snapshot below.
    if (c.req.raw.signal.aborted) return c.body(null, 204);
    // Several at once (tabs, peers) share a build that started after the request arrived.
    const arrived = Date.now();
    // Labels only for a request that names the pairs it reads (server/session-labels.ts): none, the list as is.
    const pairs = parseLabelPairs(c.req.query("labels"));
    const open = c.req.query("scope") === "open";
    const again = c.req.query("again") === "1";
    const feed = sessionFeed();
    // Read inside the feed's turn (snapshot): no comparison runs beside it, so a clean list is the one its version names.
    // Reads waiting together are one read: `key` keeps a first read and a repeat read from sharing one build, and the
    // read is made with the latest `arrived` of those waiting, so it started after each of them asked.
    const read = (at: number): Promise<SessionSummary[]> => (again ? (feed?.cleanList() ?? listSessions()) : listSessionsAfresh(at));
    const answer = (list: SessionSummary[]) => {
      const rows = pairs ? withLabels(list, pairs) : list;
      if (!open) return c.json(rows);
      const glance = archivedGlance(rows);
      c.header(ARCHIVED_COUNT_HEADER, String(glance.archive));
      c.header(ARCHIVED_GLANCE_HEADER, `${glance.main},${glance.folders}`);
      return c.json(rows.filter(inOpenScope));
    };
    // After a start, a window's first read that asks for them gets the saved copy's rows at once (§app.session-list/saved-listing),
    // at the version the feed's check will move on from; every other read waits for that check.
    if (c.req.query(LIST_SAVED_QUERY) === "1" && !again) {
      const saved = feed ? await feed.savedSnapshot() : await savedListing().then((body) => (body ? { body, epoch: null, version: 0 } : null));
      if (saved) {
        c.header(LIST_SAVED_HEADER, "1");
        if (saved.epoch !== null) c.header(LIST_VERSION_HEADER, `${saved.epoch}:${saved.version}`);
        return answer(saved.body);
      }
    }
    if (!feed) return answer(await read(arrived));
    const snap = await feed.snapshot(read, { signal: c.req.raw.signal, key: again ? "again" : "fresh", arrived });
    // Its turn came after the page had gone: no read ran, and the response has nowhere to go.
    if (!snap) return c.body(null, 204);
    c.header(LIST_VERSION_HEADER, `${snap.epoch}:${snap.version}`);
    return answer(snap.body);
  });
  // Labels on a chat: an extension's key writes them, the main listener reads them back.
  registerLabelRoutes(app, { pathOfId });
  // The text of a document a chat used, for the Gallery's Files.
  registerSessionFileRoute(app);
  registerProfileRoutes(app);
  registerProfileSwitchRoutes(app);
  registerTimeSpentRoutes(app);

  /** Create a new empty webapp-owned session in `cwd` (an existing absolute directory) → 201 SessionSummary.
      With `start`, it is made with that profile (§chat.profiles/after-first-message) and, given one, its
      first message is sent; a One at a time profile live elsewhere refuses before anything is made. */
  async function createWebSession(c: Context, cwd: string, start?: { profile: ProfilePick; prompt?: string; by?: "overseer" | "start"; opening?: { model?: string; thinking?: string } }, subagentProfile?: string, linkMember = false, useDefault: false | "user" | "overseer" = false, scratch = false, ownProfile = false, job?: ChatJob) {
    let pick: ProfilePick | undefined = start?.profile;
    if (start) {
      // Resolved against the new session's own project (§chat.profiles/projects); unapproved refuses.
      const r = await resolveChoice(start.profile, cwd);
      if (!r.ok) return c.json({ error: r.error, ...(r.approval ? { approval: true } : {}) }, r.approval ? 409 : 400);
      if (r.profile?.singleton) {
        const holder = singletonHolder(snapshotKey(r.profile), await listSessions());
        if (holder) return c.json({ error: singletonRunningText(r.profile.label), running: { id: holder.id, path: holder.path, title: holder.title } }, 409);
      }
      if (r.listed) pick = { source: r.listed.source, id: r.listed.id };
    }
    // A link member session (§mesh.links/tools): its marker is written with the header, so its
    // runtime has the link tools from its first open (any other session gets them only when it joins
    // a live link, which restarts a claude-code chat's CLI).
    const made = await createWebSessionFile(c, cwd, linkMember ? [[LINK_MEMBER, { v: 1 }]] : undefined, scratch, job);
    if (made instanceof Response) return made;
    if (subagentProfile !== undefined) {
      // A file no chat holds, here or in a process of its own (§app.chat-processes/wire): only then is
      // appending to it from outside safe. The file was just created, so this never trips today.
      const lock = readLock(made.path);
      if (chatHandle(made.path) || (lock && holderAlive(lock))) return c.json({ error: "That session is open in a chat process." }, 409);
      appendToClosedFile(made.path, SUBAGENT_PROFILE, { v: 1, profile: subagentProfile });
      markOwned(made.path); // this append's fresh mtime is ours too, or the first open refuses it as a foreign write
    }
    // No profile named: the chat starts on this computer's default (§chat.profiles/default), an
    // Overseer's start included. Helpers named alone stay the chat's pick over the default's.
    // A scratch session starts in normal with align and spec off, after its default or profile and before any first
    // message, at every way out (§app.session-list/scratch); a failure is said in the answer and never fails the start.
    const scratchModes = async (): Promise<{ modesNotSet?: string }> => {
      if (!scratch) return {};
      const r = await startScratchModes(made.path);
      if (r.ok) return {};
      console.warn(`[scratch] ${made.path}: ${r.error}`);
      return { modesNotSet: r.error };
    };
    if (!start && useDefault && !linkMember) {
      const r = await startOnDefault(made.path, cwd, useDefault === "overseer", subagentProfile, ownProfile);
      if (!r.ok) console.warn(`[profiles] ${made.path}: ${r.error}`);
      const modes = await scratchModes();
      const summary = (await getSessionSummary(made.path)) ?? made;
      return c.json({ ...summary, ...(r.ok ? {} : { defaultNotApplied: r.error }), ...modes }, 201);
    }
    if (!start || !pick) {
      const modes = await scratchModes();
      return c.json(scratch ? { ...((await getSessionSummary(made.path)) ?? made), ...modes } : made, 201);
    }
    // The model and effort it starts on, instead of the new-chat default (the merge queue's reviewer and thread),
    // as the first open; set again after the profile when the open didn't take them.
    if (start.opening) setOpeningChoice(made.path, start.opening);
    const applied = await applyProfile(made.path, pick, start.by ?? "start");
    if (!applied.ok) {
      await scratchModes();
      return c.json({ error: `Created the session, but its profile was not set: ${applied.error}`, session: made }, applied.status);
    }
    // One that can't be used (turned off, not signed in) leaves it on the new-chat default, and the answer says why.
    const opened = start.opening ? await openingTaken(made.path, start.opening) : null;
    const modes = await scratchModes();
    if (start.prompt?.trim()) {
      const sent = await promptSession(made.path, start.prompt, { member: memberOfSend(c) });
      if (!sent.ok) return c.json({ error: `Created the session with its profile, but its first message was refused: ${sent.error}`, session: made }, sent.status);
    }
    const summary = (await getSessionSummary(made.path)) ?? made;
    return c.json({ ...summary, ...(opened && !opened.ok ? { modelNotSet: opened.error } : {}), ...modes }, 201);
  }

  /** The chat runs on `want` (a model the open skipped is set now); an unusable one is said, never guessed around. */
  async function openingTaken(path: string, want: { model?: string; thinking?: string }): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      const chat = await acquireChatHandle(path);
      if (want.model && want.model !== chat.mirror.model?.ref) await chat.setModel(want.model);
      if (want.thinking && want.thinking !== chat.mirror.thinking) await chat.setThinking(want.thinking);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: `its model wasn't set (${err instanceof Error ? err.message : String(err)})` };
    }
  }

  /** `job`: a chat Sova starts for a job of its own, kept in its file (server/chat-job.ts); absent, what its request says. */
  async function createWebSessionFile(c: Context, cwd: string, given?: NewSessionFile["seed"], scratch = false, job: ChatJob | undefined = jobOfRequest(c)) {
    const seed = job ? [jobSeed(job), ...(given ?? [])] : given;
    // pi defers writing until the first user or assistant message; the header is written now so the session
    // exists on disk (listable, watchable, openable by path).
    const dir = resolve(cwd);
    const id = mintSessionId(dir);
    // Who started it, while an active extension asks for senders (§app.extensions/senders) or once login reservations
    // are set up (§app.claude-logins/reserved-chats): before its file, so one that can't be recorded is never made.
    const starter = await starterFor(c, chatsKnown);
    if (!starter || !noteStartedBy(id, starter)) return c.json({ error: "Couldn't record who started this session, so it wasn't made. Try again." }, 500);
    let made: { path: string; id: string };
    try {
      // A new chat's conversation goes into its own home while the Chat homes switch is on (§app.chat-homes/new-chats).
      made = createNewChatFile({ cwd: dir, id, ...(seed ? { seed } : {}) });
    } catch (err) {
      const noFile = "SessionManager did not produce a session file";
      if (err instanceof Error && err.message === noFile) return c.json({ error: noFile }, 500);
      throw err;
    }
    const path = canonicalPath(made.path); // same key resolveSessionPath() will produce
    markOwned(path); // fresh mtime is ours, not a foreign writer's
    if (scratch) {
      // The mark before anything lists it: a scratch session is never seen as an ordinary one, even for a moment.
      try {
        markScratch(made.id);
      } catch (err) {
        try {
          unlinkSync(path);
        } catch {
          // gone already
        }
        return c.json({ error: `Couldn't start a scratch session: ${err instanceof Error ? err.message : String(err)}` }, 500);
      }
    }
    addWebSession(made.id);
    // Seen at birth: whoever made it is looking at it, so its first reply can later read as unread.
    markSeen(made.id);
    const summary = await getSessionSummary(path);
    if (!summary) return c.json({ error: "Failed to read back new session" }, 500);
    return summary;
  }

  // { cwd } for a local session, or { target, remoteCwd } for a remote one: its cwd is the local
  // placeholder mirroring the remote path (server/targets.ts), created here; chat-manager passes the
  // `target` flag, so the remote extension runs every tool on the far side. `link: true` makes it a
  // link member session (§app.overseer/links-tools): only the Overseer's create sends it.
  app.post("/api/sessions", chatBodyLimited(async (c) => {
    const body: Partial<Record<keyof NewSessionBody, unknown>> | null = await readJsonObject(c);
    if (!body) return c.json({ error: "Expected JSON body { cwd } or { target, remoteCwd }" }, 400);
    // An extension speaks through session.send, which names it: nothing is created (§app.extensions/not-you).
    if (typeof body.prompt === "string" && body.prompt.trim() && actsAsExtension(c)) return c.json({ error: EXTENSION_FIRST_PROMPT, extensionRefused: true }, 403);
    let subagentProfile: string | undefined;
    if (body.subagent_profile !== undefined) {
      try { subagentProfile = requireSubagentProfile(body.subagent_profile); }
      catch (err) { return c.json({ error: String(err instanceof Error ? err.message : err) }, 400); }
    }
    if (body.link !== undefined && typeof body.link !== "boolean") return c.json({ error: "link must be true or false" }, 400);
    if (body.model !== undefined && (typeof body.model !== "string" || !/^[^/\s]+\/\S+$/.test(body.model) || body.model.length > 200)) return c.json({ error: 'model is "provider/model"' }, 400);
    if (body.thinking !== undefined && !(THINKING_LEVELS as readonly unknown[]).includes(body.thinking)) return c.json({ error: `thinking is one of ${THINKING_LEVELS.join(", ")}` }, 400);
    if ((body.model !== undefined || body.thinking !== undefined) && body.profile === undefined) return c.json({ error: "model and thinking come with a profile" }, 400);
    if (body.byOverseer !== undefined && typeof body.byOverseer !== "boolean") return c.json({ error: "byOverseer must be true or false" }, 400);
    if (body.scratch !== undefined && typeof body.scratch !== "boolean") return c.json({ error: "scratch must be true or false" }, 400);
    if (body.ownProfile !== undefined && typeof body.ownProfile !== "boolean") return c.json({ error: "ownProfile must be true or false" }, 400);
    const linkMember = body.link === true;
    const byOverseer = !!overseerSender(c.req.header(OVERSEER_SENDER_HEADER));
    // An Overseer's start: this host's own (the sender header), or another host's, which can only say so in the
    // body (the header never crosses hosts). It only says whose start it is, so a peer may send it.
    // With helpers named, any other starter's stays off the default.
    const useDefault = byOverseer || body.byOverseer === true ? "overseer" : subagentProfile === undefined ? "user" : false;
    // A start in a scratch session's own folder (Run Again, a playbook in a new chat, from one) is a scratch session
    // too, in a folder of its own: never an ordinary chat in a scratch folder, which a Delete would leave or remove.
    const inScratchFolder = body.target === undefined && typeof body.cwd === "string" && isScratchFolder(body.cwd.trim());
    if (body.scratch === true || inScratchFolder) {
      // A scratch session (§ scratch sessions): this computer only, in a new empty folder of Sova's own; `cwd` is ignored.
      if (body.target !== undefined || body.remoteCwd !== undefined) return c.json({ error: SCRATCH_LOCAL_ONLY }, 400);
      if (linkMember) return c.json({ error: "A scratch session is never a link member." }, 400);
      const dir = makeScratchFolder();
      const res = await createWebSession(c, dir, startOf(body, byOverseer), subagentProfile, false, useDefault, true, body.ownProfile === true);
      // Refused before its file was made (a refusal that made one names it as `session`): its folder goes too.
      if (res.status >= 400) {
        const out = (await res.clone().json().catch(() => null)) as { session?: unknown } | null;
        if (!out?.session) rmSync(dir, { recursive: true, force: true });
      }
      return res;
    }
    if (body.target !== undefined) {
      if (!isTargetName(body.target)) return c.json({ error: "target must be a target name" }, 400);
      const remoteCwd = normalizeRemotePath(typeof body.remoteCwd === "string" ? body.remoteCwd.trim() : "");
      if (!remoteCwd) return c.json({ error: "remoteCwd must be an absolute path" }, 400);
      const target = findTarget(body.target);
      if (!target) return c.json({ error: `Unknown target: ${body.target}` }, 404);
      const dir = targetDir(body.target, remoteCwd);
      mkdirSync(dir, { recursive: true });
      return createWebSession(c, dir, startOf(body, byOverseer), subagentProfile, linkMember, useDefault, false, body.ownProfile === true);
    }
    const cwd = typeof body.cwd === "string" ? body.cwd.trim() : "";
    const cwdError = await validateNewSessionCwd(cwd);
    if (cwdError) return c.json({ error: cwdError }, 400);
    return createWebSession(c, cwd, startOf(body, byOverseer), subagentProfile, linkMember, useDefault, false, body.ownProfile === true);
  }));

  /** POST /api/sessions's optional `profile` (an id or `{source, id}`) and `prompt`: the chip's Run Again, the Overseer. */
  function startOf(body: { profile?: unknown; prompt?: unknown; model?: unknown; thinking?: unknown }, byOverseer = false): { profile: ProfilePick; prompt?: string; by: "overseer" | "start"; opening?: { model?: string; thinking?: string } } | undefined {
    const p = body.profile as { source?: unknown; id?: unknown } | string | undefined;
    const pick: ProfilePick | undefined =
      typeof p === "string" && p
        ? p
        : p && typeof p === "object" && typeof p.id === "string" && p.id && (p.source === "sova" || p.source === "user" || p.source === "project")
          ? { source: p.source, id: p.id }
          : undefined;
    if (!pick) return undefined;
    const opening = { ...(typeof body.model === "string" ? { model: body.model } : {}), ...(typeof body.thinking === "string" ? { thinking: body.thinking } : {}) };
    return { profile: pick, by: byOverseer ? "overseer" : "start", ...(typeof body.prompt === "string" ? { prompt: body.prompt } : {}), ...(Object.keys(opening).length ? { opening } : {}) };
  }

  // The connection agent: a new session in a fixed seed dir whose AGENTS.md (the remote-runtime
  // template, re-copied on every spawn) teaches it to probe, verify and write a targets.json entry.
  app.post("/api/sessions/connect", async (c) => {
    let template: string;
    try {
      template = readFileSync(CONNECT_TEMPLATE, "utf8");
    } catch {
      return c.json({ error: `connect-agent template missing: ${CONNECT_TEMPLATE}` }, 500);
    }
    const dir = connectFolder();
    mkdirSync(dir, { recursive: true });
    const agents = template.replaceAll("{{TARGETS_FILE}}", targetsFile()).replaceAll("{{AGENT_DIR}}", agentRoot());
    const tmp = join(dir, `AGENTS.md.${process.pid}.tmp`);
    writeFileSync(tmp, agents);
    renameSync(tmp, join(dir, "AGENTS.md"));
    return createWebSession(c, dir, undefined, undefined, false, false, false, false, "connect");
  });

  // Set Up With a Chat (§mesh.tunnel/setup-chat): a new chat seeded with a public-links option's setup brief.
  app.post("/api/public-links/setup-chat", (c) =>
    setupChatRoute(c, {
      create: (ctx, cwd) => createWebSessionFile(ctx, cwd, undefined, false, "public-links"),
      setModel: (path, model) => openingTaken(path, { model }),
      applyDefault: (path, cwd) => startOnDefault(path, cwd, false),
      prompt: (path, text) => promptSession(path, text),
      summary: (path) => getSessionSummary(path),
    }),
  );

  // Organizations, rosters and baton sessions (server/org-routes.ts; §app/organizations, §app/baton).
  registerOrgRoutes(app);
  registerWrapupRoutes(app);
  registerProjectOverseerRoutes(app);
  registerProjectSettingsRoutes(app);
  registerSovaSettingsRoutes(app);
  // Settings → Search: the local search service's switch and standing, engines, sources, helpers (§app.web-search/settings).
  registerSearchSettingsRoutes(app, { found: () => webHelpersFound() });
  // Settings → General's Agents' CPU: the optional ceiling on sova.slice (server/agent-cpu.ts).
  registerAgentCpuRoutes(app);
  // Settings → Keyboard's keyboard sets (server/keybindings.ts).
  registerKeybindingRoutes(app);
  setCreateSettingsRun(runCreateSettings);
  registerProjectCostRoutes(app);
  registerProjectFileRoutes(app);
  // Session offers: a session's offer cards and clicks, another chat's show, the project page's list (§chat/offers).
  registerSessionOfferRoutes(app);
  // MCP servers: the Settings tab, the project page's section, Check, approval and sign-in (§app/mcp).
  registerMcpRoutes(app);
  // An extension's check chats (§app.extensions/check-chats), before the routes that take any extension's id.
  registerCheckChatRoutes(app, {
    folderError: validateNewSessionCwd,
    async create(c, folder, snapshot, title) {
      const made = await createWebSessionFile(c, folder, [[PROFILE, { v: 1, profile: snapshot, by: "start" }]]);
      if (made instanceof Response) return { ok: false, error: ((await made.json().catch(() => null)) as { error?: string } | null)?.error ?? "The check chat couldn't be made." };
      titleNewChat(made.id, title);
      return { ok: true, id: made.id, path: made.path };
    },
  });
  registerExtensionRoutes(app);
  registerReadAgainRoute(app);
  registerTranscriptCardRoutes(app);
  // The Overseer's pairings (§app.overseer/pairs): each paired chat's line, Unpair and Resume.
  registerPairRoutes(app, {
    title: async (id) => {
      const path = await pathOfId(id);
      return path ? (await getSessionSummary(path))?.title : undefined;
    },
    exists: async (id) => (await pathOfId(id)) !== null,
  });
  // The usage ledger: every figure of spend, answered by the usage helper (§app.insights/usage-ledger).
  registerUsageRoutes(app);
  registerChatUsageRoutes(app);
  registerProjectRoutes(app);
  // One session's own Spec use, read in place for its Spec tab.
  registerSessionSpecRoutes(app);
  // Project services: the verbs over a project's .sova/project.json (server/project-services/; §app/project-services).
  registerProjectServiceRoutes(app);
  // A chat's merge queue cards (server/merge-queue/cards.ts).
  registerMergeCardRoutes(app);
  // A folder of a project's files at a ref, or one of Sova's own, read only (server/folder-read.ts).
  registerFolderReadRoutes(app);
  registerServicesViewRoutes(app);
  // A project's decisions, conflicts and spec promotion (server/decisions-routes.ts; §app/requirements).
  registerDecisionRoutes(app);
  registerConversationDraftRoutes(app);
  // Voice input: setup, status and transcription on this host (server/voice/; §chat/voice).
  registerVoiceRoutes(app);
  // Session share links: the operator's routes and Follow live (server/session-shares-routes.ts;
  // §app/session-share). The recipients' routes are the share listener's (server/share/session-routes.ts).
  registerSessionShareRoutes(app);
  mountTourRoutes(app);
  mountDesignRoutes(app);
  // Playbook cards: open, edit, Save as My Defaults, and Start by your own click (server/playbook-runs/).
  mountPlaybookRunRoutes(app, { contents: playbookContents });
  // A tour recording waiting for a sign-in marks its chat as needing you and tells its agent once, through
  // Sova's own prompt, so a chat Sova can't write to gets only the mark (§app.tours/sites). No secret goes either way.
  // The notice is held while the chat is busy (never queued behind its turn) and dropped once that wait has ended.
  setTourNeedsYou(tourSignInNotifier({
    pathOf: pathOfId,
    prompt: (path, text, key) => promptSession(path, text, { delivery: "followUp", key }),
    busy: (path) => { const m = chatHandle(path)?.mirror; return !!m && !m.closed && (m.running || m.compacting || m.starting); },
    stillWaiting: (jobId, since) => ensureTourToolRuntime().stillWaitingSignIn(jobId, since),
    log: (line) => console.warn(line),
  }));
  // The user answered a recording's sign-in or site approval and it continued: an idle chat is told once to call
  // status (it waits), so a chat that ended its turn at the card doesn't sit idle (§app.tours/sites). Held while
  // the chat is busy; dropped if it started working meanwhile or the job no longer continues from that answer.
  const chatBusy = (m: { closed: boolean; running: boolean; compacting: boolean; starting: boolean } | undefined) => !!m && !m.closed && (m.running || m.compacting || m.starting);
  setTourResumed(tourResumedNotifier({
    pathOf: pathOfId,
    prompt: (path, text, key) => promptSession(path, text, { delivery: "followUp", key }),
    busy: (path) => chatBusy(chatHandle(path)?.mirror),
    busyOf: (sessionId) => chatBusy(chatHandleById(sessionId)?.mirror),
    stillContinuing: (jobId, at) => ensureTourToolRuntime().stillContinuing(jobId, at),
    log: (line) => console.warn(line),
  }));
  setTourSignInWaits(() => ensureTourToolRuntime().waitingSignIns().map((w) => ({ sessionId: w.sessionId, origin: w.origin, fields: w.fields, since: Date.parse(w.since) || 0 })));
  // Fork a conversation through a delivered reply (server/session-fork-routes.ts): POST /api/sessions/fork
  // makes a new web-owned session from the source's active branch, read-only on the source.
  registerSessionForkRoutes(app);

  // The sidebar's user-made groups: Sova's own grouping of
  // sessions, stored in ~/.pi/agent/sova/session-groups.json. Keyed by
  // session id, like the archive,
  // and purely additive: a grouped session still shows in its region. Never writes a session file.
  app.get("/api/session-groups", (c) => c.json(readGroups()));

  app.post("/api/session-groups", async (c) => {
    const body: { name?: unknown } | null = await readJsonObject(c);
    if (!body) return c.json({ error: "Expected JSON body { name }" }, 400);
    const r = createGroup(body.name);
    return r.ok ? c.json(r.group, 201) : c.json({ error: r.error }, r.status);
  });

  // Name, member order and member labels: whatever the body carries, in one write.
  app.patch("/api/session-groups/:id", async (c) => {
    const body: { name?: unknown; order?: unknown; labels?: unknown } | null = await readJsonObject(c);
    if (!body) return c.json({ error: "Expected JSON body { name?, order?, labels? }" }, 400);
    const r = updateGroup(c.req.param("id"), body);
    return r.ok ? c.json(r.group) : c.json({ error: r.error }, r.status);
  });

  app.delete("/api/session-groups/:id", (c) =>
    deleteGroup(c.req.param("id")) ? c.json({ ok: true }) : c.json({ error: "Group not found" }, 404),
  );

  // One session into one group (or out of it, with `groupId: null`).
  app.post("/api/session-groups/assign", async (c) => {
    const body: { path?: unknown; groupId?: unknown; label?: unknown; index?: unknown; id?: unknown } | null = await readJsonObject(c);
    if (!body) return c.json({ error: "Expected JSON body { path, groupId, label? }" }, 400);
    if (body.groupId !== null && typeof body.groupId !== "string") return c.json({ error: "groupId must be a group id or null" }, 400);
    // REMOVAL BY ID — the "This session's file is gone" pane's gesture (spec 14): a member whose
    // file was deleted outside Sova has no path to send, but its assignment is exactly what
    // needs removing and the store keys on ids. Valid for removal ONLY: adding a member requires
    // the file, so an id with a non-null groupId, with a path, or with label/index is a 400.
    if (body.id !== undefined) {
      if (typeof body.id !== "string" || !body.id) return c.json({ error: "id must be a session id" }, 400);
      if (body.groupId !== null) return c.json({ error: "id is valid only for removal (groupId: null); use path to assign" }, 400);
      if (body.path !== undefined) return c.json({ error: "send either path or id, not both" }, 400);
      if (body.label !== undefined || body.index !== undefined) return c.json({ error: "label and index belong to an assignment, not a removal" }, 400);
      const out = assignSession(body.id, null);
      return out.ok ? c.json({ ok: true }) : c.json({ error: out.error }, out.status);
    }
    // Omitted keeps the label the session already had (a move between groups carries it).
    const label = body.label === undefined ? { ok: true as const, label: undefined } : cleanGroupLabel(body.label);
    if (!label.ok) return c.json({ error: `label must be a string of at most ${GROUP_LABEL_MAX} characters, or null` }, 400);
    // Where in the target group's order it lands; omitted (or past the end) means the end.
    if (body.index !== undefined && (typeof body.index !== "number" || !Number.isInteger(body.index) || body.index < 0))
      return c.json({ error: "index must be a non-negative integer" }, 400);
    const path = resolveSessionPath(typeof body.path === "string" ? body.path : null);
    if (!path) return c.json({ error: "Invalid or missing path (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    // Organization sessions live under their project, never in a group; a registered project's own sessions (its
    // overseer's conversations, the builds it or the operator started) may join one. A removal always works, for an
    // assignment made before that rule.
    if (body.groupId !== null && isOrgSession(path, idOf(path))) return c.json({ error: ORG_NOT_GROUPED }, 400);
    // A scratch session lives in Scratch only (Move to Group is disabled for it); a removal still works.
    if (body.groupId !== null && isScratch(idOf(path))) return c.json({ error: SCRATCH_NO_GROUP }, 409);
    const r = assignSession(idOf(path), body.groupId, label.label, body.index as number | undefined);
    return r.ok ? c.json({ ok: true }) : c.json({ error: r.error }, r.status);
  });

  // The group workspace's shared follow-up: one request, N sessions, all-or-nothing.
  // The pre-check refuses the whole batch before a single member is prompted.
  app.post("/api/session-groups/:id/prompt", chatBodyLimited(async (c) => {
    const body: { text?: unknown; members?: unknown } | null = await readJsonObject(c);
    if (!body) return c.json({ error: "Expected JSON body { text, members? }" }, 400);
    if (typeof body.text !== "string") return c.json({ error: "text must be a string" }, 400);
    if (body.members !== undefined && (!Array.isArray(body.members) || body.members.some((m) => typeof m !== "string")))
      return c.json({ error: "members must be an array of session ids" }, 400);
    const r = await promptGroup(c.req.param("id"), body.text, body.members as string[] | undefined);
    if (r.ok) return c.json(r.result);
    return r.status === 409 ? c.json({ refused: r.refused }, 409) : c.json({ error: r.error }, r.status);
  }));

  // Moves a web-spawned session between the sidebar regions. Changes Sova's own id list only, except
  // that an empty husk is deleted instead (the answer then carries `deleted: true`).
  app.post("/api/sessions/archive", async (c) => {
    const body: { path?: unknown; archived?: unknown } | null = await readJsonObject(c);
    if (!body) return c.json({ error: "Expected JSON body { path, archived }" }, 400);
    if (typeof body.archived !== "boolean") return c.json({ error: "archived must be true or false" }, 400);
    const path = resolveSessionPath(typeof body.path === "string" ? body.path : null);
    if (!path) return c.json({ error: "Invalid or missing path (must be a .jsonl under the pi sessions dir)" }, 400);
    // A compress of it running now (the Archive click's, the background pass's) is waited for: an Unarchive meanwhile
    // finds it compressed and unpacks it, never removes the mark from under it (§app.session-list/archive-compression).
    await compressionOf(idOf(path));
    // Unarchive of a compressed chat unpacks it first, checked, into a normal archived chat (§app.session-list/archive-compression).
    const packed = compressedAt(path);
    if (packed) {
      if (body.archived || packed.row.path !== path) return c.json({ error: COMPRESSED_REFUSAL }, 409);
      const moving = chatStartRefusal(path);
      if (moving) return c.json({ error: moving }, 409);
      try {
        await unpackChat(packed.id);
      } catch (err) {
        if (err instanceof UnpackError) return c.json({ error: err.message }, 409);
        throw err;
      }
    }
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    const r = await archiveSession(path, body.archived);
    return r.ok ? c.json(r.summary) : c.json({ error: r.error }, r.status);
  });

  // A scratch session's Delete: at once, no archive first; refused with its sentence (shared/scratch-sessions.ts).
  app.post("/api/sessions/delete", async (c) => {
    const body: { path?: unknown } | null = await readJsonObject(c);
    if (!body) return c.json({ error: "Expected JSON body { path }" }, 400);
    const path = resolveSessionPath(typeof body.path === "string" ? body.path : null);
    if (!path) return c.json({ error: "Invalid or missing path (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    const r = await deleteScratchSession(path);
    return r.ok ? c.json({ deletedId: r.id }) : c.json({ error: r.error }, r.status);
  });
  // Delete All on the Scratch heading: every scratch session by the same rule; the refused ones listed with why.
  app.post("/api/sessions/delete-scratch", async (c) => c.json(await deleteAllScratch()));

  // A chat's background jobs and Stop (§app.background-jobs/pane).
  registerJobRoutes(app);

  // Renames a session, in Sova ONLY (server/session-titles.ts): the id gets a stored title and
  // the .jsonl is never opened, let alone written — a session open in a TUI can be renamed here
  // without touching the file that TUI owns. `title: null` clears the override, and the derived
  // title (the first user message) comes back. `source` says who is setting it ("user", the default,
  // or "overseer"); either way the title is explicit, and Sova's own namer never replaces it.
  app.post("/api/sessions/title", async (c) => {
    let body: { path?: unknown; title?: unknown; source?: unknown };
    try {
      const parsed: unknown = await c.req.json();
      // Valid JSON is not yet a body: `null`, `7`, `"x"` and `[]` all parse, and reading `.title`
      // off any of them is a TypeError the client would see as a 500 rather than its own mistake.
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      body = parsed as { path?: unknown; title?: unknown; source?: unknown };
    } catch {
      return c.json({ error: "Expected JSON body { path, title }" }, 400);
    }
    if (body.source !== undefined && body.source !== "user" && body.source !== "overseer")
      return c.json({ error: 'source must be "user" or "overseer" (or absent, for "user")' }, 400);
    const source: SessionTitleSource = body.source ?? "user";
    if (body.title !== null && typeof body.title !== "string") return c.json({ error: "title must be a string, or null to clear it" }, 400);
    const title = body.title === null ? null : cleanSessionTitle(body.title);
    if (body.title !== null && title === null) return c.json({ error: `title must be 1–${SESSION_TITLE_MAX} characters, and no control characters` }, 400);
    const path = resolveSessionPath(typeof body.path === "string" ? body.path : null);
    if (!path) return c.json({ error: "Invalid or missing path (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    // The id comes from the header the summary read, never from the file name: that is the id the
    // archive mark and the group assignment are keyed by too.
    const before = await getSessionSummary(path);
    if (!before) return c.json({ error: "Session file not found" }, 404);
    // A chat Sova names itself (shared/fixed-names.ts) keeps that name: nothing is stored.
    if (before.fixedName) return c.json({ error: fixedNameRefusal(before.fixedName) }, 409);
    setSessionTitle(before.id, title, source);
    const summary = await getSessionSummary(path);
    return c.json(summary ?? { ...before, title: title ?? before.originalTitle ?? before.title });
  });

  // Sova names sessions itself (server/session-autotitle.ts, §app.session-list/auto-titles): the
  // section heads' button calls this route, and the sweep below runs while Settings → Summaries →
  // Session titles has it on. Never over an explicit title; each host names only its own sessions.
  let claudeCliCheck: { at: number; problem: Promise<string | null> } | undefined;
  /** Why a title model can't run at all right now, or null: the policy, pi's registry and keys, the Claude Code CLI. */
  async function titleModelProblem(choice: WorkerChoice): Promise<string | null> {
    const denied = modelDenial(readModelPolicy(), choice.backend === "pi" ? choice.model : `claude-code/${choice.model}`);
    if (denied) return "turned off in Settings → Models";
    if (choice.backend === "pi" && !modelCapabilities(choice.model).backgroundJobs) return "Antigravity models don't take background jobs";
    if (choice.backend === "pi") {
      const slash = choice.model.indexOf("/");
      try {
        const runtime = await getModelRuntime();
        if (!runtime.getModel(choice.model.slice(0, slash), choice.model.slice(slash + 1))) return "not in pi's model registry";
        if (!runtime.hasConfiguredAuth(choice.model.slice(0, slash))) return `no key for ${providerWord(choice.model.slice(0, slash))}`;
      } catch {
        return "pi's model registry couldn't be read";
      }
      return null;
    }
    if (!claudeCliCheck || Date.now() - claudeCliCheck.at > 60_000)
      claudeCliCheck = { at: Date.now(), problem: claudeCliStatus().then((st) => (st.error === undefined ? null : "the Claude Code CLI isn't installed or doesn't answer")) };
    return claudeCliCheck.problem;
  }
  const titleDeps = (): NameDeps => ({
    runtime: () => getModelRuntime() as unknown as Promise<LlmRuntime>,
    env: claudeLoginEnv,
    problem: titleModelProblem,
    trace: traceToFile(process.env.SOVA_AUTOTITLE_TRACE),
    settings: () => readSessionTitleSettings(),
    summary: (path) => getSessionSummary(path),
  });
  // Versions' summaries for the owner (§app.project-assistant/versions) are written by the same title models.
  setSummaryWriter((prompt) => summaryFromChain(readSessionTitleSettings(), prompt, titleDeps()));
  // The merge queue's branch summaries (server/merge-queue/branch-summaries.ts) are written by the summary-line
  // chain (Settings → Summaries), never the title models; their spend is their own purpose, with the project.
  setBranchBulletWriter(summaryLineWriter(titleDeps));
  const autoTitleSweep = new AutoTitleSweep({
    settings: () => readSessionTitleSettings(),
    // The last listing's rows (a window's, or the start's): the sweep builds no list of its own; each pick is read again
    // on its own before it is named. Before any listing, one is built.
    list: async () => {
      const last = lastListedRows();
      return last.size ? [...last.values()] : listSessions();
    },
    fresh: (s) => getSessionSummary(s.path),
    name: (s) => nameSession(s.path, "sweep", titleDeps()),
    log: (line) => console.log(line),
  });

  app.post("/api/sessions/auto-title", async (c) => {
    let body: { paths?: unknown; dryRun?: unknown; redo?: unknown };
    try {
      const parsed: unknown = await c.req.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      body = parsed as { paths?: unknown; dryRun?: unknown; redo?: unknown };
    } catch {
      return c.json({ error: "Expected JSON body { paths, dryRun?, redo? }" }, 400);
    }
    if (!Array.isArray(body.paths) || body.paths.length === 0 || !body.paths.every((p) => typeof p === "string"))
      return c.json({ error: "paths must be a non-empty list of session paths" }, 400);
    if (body.paths.length > AUTO_TITLE_MAX_PATHS) return c.json({ error: `At most ${AUTO_TITLE_MAX_PATHS} paths at a time` }, 400);
    if (body.dryRun !== undefined && typeof body.dryRun !== "boolean") return c.json({ error: "dryRun must be true or false" }, 400);
    if (body.redo !== undefined && typeof body.redo !== "boolean") return c.json({ error: "redo must be true or false" }, 400);
    // Regenerate may replace a typed title: one session per press, never a batch.
    if (body.redo === true && body.paths.length !== 1) return c.json({ error: "redo takes exactly one path" }, 400);
    const raw = body.paths as string[];
    const results = await autoTitlePaths(raw.map((p) => resolveSessionPath(p)), raw, titleDeps(), body.dryRun === true, body.redo === true ? "regenerate" : "button");
    return c.json({ results });
  });

  // Settings → Summaries → Shorten long titles: this host's long auto, Overseer and pre-provenance
  // titles, renamed through the same race-safe writer. Never a typed (`by: "user"`) title.
  app.post("/api/sessions/shorten-titles", async (c) => {
    let body: { dryRun?: unknown } = {};
    try {
      const text = await c.req.text();
      if (text.trim()) {
        const parsed: unknown = JSON.parse(text);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
        body = parsed as { dryRun?: unknown };
      }
    } catch {
      return c.json({ error: "Expected JSON body { dryRun? }" }, 400);
    }
    if (body.dryRun !== undefined && typeof body.dryRun !== "boolean") return c.json({ error: "dryRun must be true or false" }, 400);
    const picks = shortenPicks(await listSessions(), readSessionTitleRecords());
    const paths = picks.map((s) => s.path);
    const results = await autoTitlePaths(paths, paths, titleDeps(), body.dryRun === true, "shorten");
    return c.json({ results });
  });

  app.get("/api/settings/session-titles", async (c) => c.json(await sessionTitleSettingsInfo(titleModelProblem)));
  app.put("/api/settings/session-titles", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { version: 1, enabled, intervalMinutes, quietMinutes, primary, fallback }" }, 400);
    }
    const parsed = parseSessionTitleSettings(body);
    if ("error" in parsed) return c.json({ error: parsed.error }, 400);
    writeSessionTitleSettings(parsed);
    autoTitleSweep.reschedule();
    return c.json(await sessionTitleSettingsInfo(titleModelProblem));
  });

  // Permanently deletes transcript files from disk: sessions older than 7 or 30 days, empty
  // zero-input husks, or the named sessions of paths mode (one archived row at a time). dryRun reports what would go (deletedIds) without
  // deleting. Live, mid-turn and just-written sessions are always skipped and counted in the response;
  // paths mode also refuses anything without the archive mark, with the reason per path.
  app.post("/api/sessions/cleanup", async (c) => {
    let body: { mode?: unknown; minAgeDays?: unknown; paths?: unknown; dryRun?: unknown; action?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { mode, dryRun }" }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return c.json({ error: "Expected JSON body { mode, dryRun }" }, 400);
    // Every field that is present is checked before anything runs: a dryRun that isn't a boolean is
    // refused, never read as a real run.
    if (body.dryRun !== undefined && typeof body.dryRun !== "boolean") return c.json({ error: "dryRun must be true or false" }, 400);
    // §app.session-list/archive-compress: "compress" compresses the archived ones instead; absent or "delete" deletes.
    if (body.action !== undefined && body.action !== "delete" && body.action !== "compress") return c.json({ error: "action must be delete or compress" }, 400);
    const action = body.action === "compress" ? ("compress" as const) : undefined;
    if (body.mode !== "age" && body.mode !== "husks" && body.mode !== "paths") return c.json({ error: 'mode must be "husks", "paths", or "age"' }, 400);
    if (body.minAgeDays !== undefined && body.minAgeDays !== 7 && body.minAgeDays !== 30) return c.json({ error: "minAgeDays must be 7 or 30" }, 400);
    const validPaths = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.length <= 100 && v.every((p) => typeof p === "string");
    if (body.paths !== undefined && !validPaths(body.paths)) return c.json({ error: "paths must be 1–100 session paths" }, 400);
    const dryRun = body.dryRun === true;
    if (body.mode === "age" && (body.minAgeDays === 7 || body.minAgeDays === 30))
      return c.json(await cleanupSessions({ mode: "age", minAgeDays: body.minAgeDays, dryRun, action }));
    if (body.mode === "husks") return c.json(await cleanupSessions({ mode: "husks", dryRun, action }));
    if (body.mode === "paths") {
      if (!validPaths(body.paths)) return c.json({ error: "paths must be 1–100 session paths" }, 400);
      // Each path validated exactly like the archive route's, so nothing outside the sessions dir
      // reaches the delete loop.
      const paths: string[] = [];
      for (const raw of body.paths) {
        const path = resolveSessionPath(raw);
        if (!path) return c.json({ error: "Invalid or missing path (must be a .jsonl under the pi sessions dir)" }, 400);
        paths.push(path);
      }
      return c.json(await cleanupSessions({ mode: "paths", paths, dryRun, action }));
    }
    return c.json({ error: 'mode must be "husks", "paths", or "age" with minAgeDays 7 or 30' }, 400);
  });

  // Composer drafts, kept by Sova beside the session (server/drafts.ts), never in its file: a
  // reload keeps what the user typed, and a never-sent new session stays listed as a draft row.
  const MAX_DRAFT_CHARS = 1_000_000;

  app.get("/api/sessions/draft", (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    // Mutable state read at open time: a cached draft would come back missing what was just attached.
    return c.json(draftForClient(idOf(path)), 200, { "Cache-Control": "no-store" });
  });

  app.put("/api/sessions/draft", async (c) => {
    const body: { path?: unknown; text?: unknown; attachments?: unknown; mode?: unknown } | null = await readJsonObject(c);
    if (!body) return c.json({ error: "Expected JSON body { path, text, attachments? }" }, 400);
    if (typeof body.text !== "string") return c.json({ error: "text must be a string" }, 400);
    const path = resolveSessionPath(typeof body.path === "string" ? body.path : null);
    if (!path) return c.json({ error: "Invalid or missing path (must be a .jsonl under the pi sessions dir)" }, 400);
    // A compressed chat's draft saves as an archived one's (§app.session-list/compressed-view-only): by its kept row, into
    // the draft store only. The composer's last save as it closes comes after the Archive that compressed it.
    const packed = !existsSync(path) && compressedRowAt(path) !== undefined;
    if (!existsSync(path) && !packed) return c.json({ error: "Session file not found" }, 404);
    if (body.text.length > MAX_DRAFT_CHARS) return c.json({ error: "Draft too long" }, 400);
    if (body.attachments !== undefined && !Array.isArray(body.attachments)) return c.json({ error: "attachments must be an array" }, 400);
    if (body.mode !== undefined && !isDraftMode(body.mode)) return c.json({ error: 'mode must be "shell" or "private"' }, 400);
    // Only the person's own page saves a command (§chat.shell-mode/box): any other writer's draft is a message,
    // so a script, a chat, a card or a page over the peer listener can never leave the box one Enter from
    // running something. A refused mode stays in view as its marker ("!ls"), as a hand-back's does.
    const keep = body.mode !== undefined && notPage(c) === null;
    const text = body.mode !== undefined && !keep ? `${markerOf(body.mode)}${body.text}` : body.text;
    // Invalid entries are dropped by the store rather than failing the whole write.
    // A compressed home's images are in its compressed file: the draft keeps them as stored, unchecked till Unarchive.
    setDraft(idOf(path), text, body.attachments, keep ? body.mode : undefined, { packed });
    return c.json({ ok: true });
  });

  // A finished command's whole output, a page at a time (server/shell-output.ts, §chat.shell-mode/card).
  app.get("/api/sessions/shell-output", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    const entry = c.req.query("entry");
    if (!entry) return c.json({ error: "Missing ?entry= (the command's row id)" }, 400);
    const from = Number(c.req.query("from") ?? 0);
    if (!Number.isSafeInteger(from) || from < 0) return c.json({ error: "from must be a byte offset, 0 or more" }, 400);
    const r = await shellOutputPage(path, entry, from);
    if (r.status !== 200) return c.json({ error: r.error, code: r.code }, r.status);
    return c.json(r.body, 200, { "Cache-Control": "no-store" });
  });

  app.get("/api/cwds", async (c) => c.json(await listCwds()));

  // Configured remote targets with a cached, bounded reachability probe (server/targets.ts).
  app.get("/api/targets", async (c) => c.json(await listTargets()));

  // The folder picker's Remote tab: subfolders on a target, over its argv builder. Never hangs: 502 on
  // an unreachable target, with the reason.
  app.get("/api/targets/:name/folders", async (c) => {
    const r = await listRemoteFolders(c.req.param("name"), c.req.query("path"), { hidden: c.req.query("hidden") === "1" });
    return r.ok ? c.json(r.listing) : c.json({ error: r.error }, r.status);
  });

  // Subfolders for the New Session folder picker. Directory names only, never files (server/folders.ts).
  app.get("/api/folders", async (c) => {
    const r = await listFolders(c.req.query("path"), { hidden: c.req.query("hidden") === "1" });
    return r.ok ? c.json(r.listing) : c.json({ error: r.error }, r.status);
  });

  // The composer's @-mention index (server/files.ts): every non-ignored file under the session
  // cwd, gitignore-respecting in git repos, default-ignored elsewhere, cached ~30s server-side.
  // 501 for an unmounted remote session's placeholder cwd.
  app.get("/api/files", async (c) => {
    const r = await listProjectFiles(c.req.query("cwd"));
    return r.ok ? c.json(r.index) : c.json({ error: r.error }, r.status);
  });

  // A session's repository (server/git-summary.ts): read-only git of the whole repository around the
  // session's stored cwd, here or on its target. Never fetches, never sends contents. A folder with no
  // repository, or one that can't be read, is still a 200 whose `state` says so; ?fresh=1 skips the
  // ~10s cache (the Refresh button).
  app.get("/api/sessions/git", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    return c.json(await getGitSummary(path, { fresh: c.req.query("fresh") === "1" }));
  });

  // Merged worktrees of the session's repository (server/worktree-cleanup.ts, §chat.worktrees/cleanup):
  // the count for a new session's empty state, the dry run, and a removal of exactly the confirmed
  // paths that are still removable. Only when asked; --force only for Remove Anyway of one kept tree.
  configureCleanup({
    summary: (path) => getSessionSummary(path),
    sessionFiles: listSessionFiles,
    readBranch,
    parseBranch: async (text) => (await parsePiBranchYielding(text)).branch,
    // A conflict's scratch copy the merge thread made itself: the queue's own, never listed (merge-queue/owners.ts).
    queueMade: async () => (await import("./merge-queue/wire")).worktreeQueueMadeNow(),
    targetOf: async (main) => (await import("./merge-queue/wire")).landingTargetOf(main),
  });
  app.get("/api/worktrees/summary", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    return c.json(summaryWhileOff(await worktreesSummary(path)), 200, { "Cache-Control": "no-store" });
  });
  // One release only: a page still open gets a plain answer. Nothing posts a list of paths any more.
  app.post("/api/worktrees/cleanup", (c) => c.json({ removed: [], kept: [], message: cleanupAnswer() }));
  app.get("/api/worktrees/retirement", (c) => {
    const root = c.req.query("root");
    if (!root || !root.startsWith("/")) return c.json({ error: "Invalid or missing ?root= (a project's main checkout)" }, 400);
    // Switched off (./cleanup-switch.ts): the ledger only (Restore), never the saved list.
    return c.json(viewWhileOff(retirementViewOf(root, { all: c.req.query("all") === "1", ...pendingWhileOff() })), 200, { "Cache-Control": "no-store" });
  });
  app.post("/api/worktrees/remove", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { path?: unknown } | null;
    if (typeof body?.path !== "string") return c.json({ error: "path must be a string" }, 400);
    if (!body.path.startsWith("/")) return c.json({ error: "path must be the worktree's folder, an absolute path" }, 400);
    // Switched off, the real server takes Remove as an install would (./cleanup-switch.ts).
    const r = await removeFinished(body.path, realRetireDeps(), removeGate());
    return r.ok ? c.json(r) : c.json({ error: r.error }, 409);
  });
  // The chat marks its branch done, or takes the mark back (the worktree tool's done / undone, §chat.worktrees/tool): its
  // own key says which chat asks, and only the chat that owns the branch may (merge-readiness.ts markBranch).
  /** The mark request's text fields, in the order they are refused. */
  const MARK_TEXT_FIELDS = ["action", "path", "branch", "commit"] as const;
  app.post(MARK_ROUTE, async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    // Each field refused for itself, with what it must be.
    const bad = (why: string) => c.json({ ok: false, error: `${why} Nothing was marked.` }, 400);
    if (!body || typeof body !== "object" || Array.isArray(body)) return bad("The body must be a JSON object.");
    // Types first, each field for itself; then what each value must be.
    const textless = MARK_TEXT_FIELDS.find((k) => typeof body[k] !== "string");
    if (textless) return bad(`${textless} must be text.`);
    if (body.unchecked !== undefined && typeof body.unchecked !== "string") return bad("unchecked must be text.");
    if (body.action !== "done" && body.action !== "undone" && body.action !== "official") return bad("action must be done, undone or official.");
    if (typeof body.path !== "string" || !body.path.startsWith("/")) return bad("path must be the worktree's folder, an absolute path.");
    if (typeof body.branch !== "string" || !body.branch) return bad("branch must be the branch's name.");
    if (typeof body.commit !== "string" || !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(body.commit)) return bad("commit must be the full head commit (40 or 64 hex characters).");
    if (body.unchecked !== undefined && typeof body.unchecked !== "string") return bad("unchecked must be text.");
    const req = parseMarkRequest(body);
    if (!req) return bad(`unchecked must be one line of at most ${UNCHECKED_MAX} characters.`);
    const caller = callerKeys.callerOf(c.req.header(CALLER_HEADER));
    if (!caller.startsWith("chat:")) return c.json({ ok: false, error: "Only a chat Sova runs can mark a branch done, by its own key: this request names no chat. Nothing was marked." }, 403);
    const { listedSession } = await import("./sessions-index");
    const { markBranch, mayBeOfficial } = await import("./merge-readiness");
    const s = await listedSession(caller.slice("chat:".length)).catch(() => undefined), { action } = req;
    const r = action === "official" ? await mayBeOfficial(s, req) : await markBranch(s, { ...req, action });
    return c.json(r.body, r.status);
  });
  app.post("/api/worktrees/restore", async (c) => {
    const body = (await c.req.json().catch(() => null)) as Partial<WorktreeRestoreRequest> | null;
    const { root, path, branch, tip } = body ?? {};
    for (const [k, v] of Object.entries({ root, path, branch, tip })) if (v !== undefined && typeof v !== "string") return c.json({ error: `${k} must be a string` }, 400);
    if (typeof root !== "string" || !root.startsWith("/")) return c.json({ error: "root must be the project's main checkout, an absolute path" }, 400);
    if (typeof path !== "string" || !path.startsWith("/")) return c.json({ error: "path must be the worktree's old folder, an absolute path" }, 400);
    if (typeof branch !== "string" || !branch) return c.json({ error: "branch must be the branch's name" }, 400);
    if (typeof tip !== "string" || !tip) return c.json({ error: "tip must be its recorded last commit" }, 400);
    const r = await restoreRetired(realRetireDeps(), { root, path, branch, tip });
    return r.ok ? c.json(r) : c.json({ error: r.error }, 409);
  });

  // What pi will load for a session's folder (server/session-setup.ts): the context files it writes
  // into the prompt and the skills it offers this session, each with its size on disk — the empty
  // state of a session with no messages yet. Same 400/404 as the git route above; a folder that can't
  // be read is a 200 whose `state` says so; ?fresh=1 skips the ~30s cache. A target session answers
  // `state: "remote"` (its cwd is a local placeholder), and the client shows the repository alone.
  app.get("/api/sessions/context", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    return c.json(await getSessionSetup(path, { fresh: c.req.query("fresh") === "1" }));
  });

  // One file the session's setup lists, for the markdown viewer (§chat.transcript/setup-card-open-file):
  // a path the list doesn't name is a 404 before any read. Never cached.
  app.get("/api/sessions/context/file", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    const file = c.req.query("file");
    if (!file) return c.json({ error: "Missing ?file=" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    const r = await readSetupFile(path, file);
    return r.ok ? c.json(r.file, 200, { "Cache-Control": "no-store" }) : c.json({ error: r.error }, r.status);
  });

  // What fills one chat's context window now, for the session pane's Context tab (server/context-tab.ts):
  // a worker is read by its own session file. Same 400/404 as above. Never cached.
  app.get("/api/sessions/context-view", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    return c.json(await getContextView(path), 200, { "Cache-Control": "no-store" });
  });

  // Triage on a session's open alignment cards (§app.decisions/align-triage): a stakes chip per open
  // question, asked once per card version and only with attention signals on. Same 400/404 as above.
  app.get("/api/sessions/align-triage", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    const s = await getSessionSummary(path);
    if (!s) return c.json({ error: "Session file not found" }, 404);
    const branch = await readBranch(path).catch(() => []);
    return c.json(
      await alignTriage(s, branch, { settings: decisionSettings, provider: () => (decisionsReady() ? decisions() : null), held: (p) => !!chatHandle(p) }),
      200,
      { "Cache-Control": "no-store" },
    );
  });

  // The check of each worker's newest done report (§app.decisions/worker-report): an Untested chip
  // on the worker row, asked once per report and only with attention signals on. Same 400/404.
  app.get("/api/sessions/worker-checks", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    const s = await getSessionSummary(path);
    if (!s) return c.json({ error: "Session file not found" }, 404);
    const branch = await readBranch(path).catch(() => []);
    return c.json(
      await workerChecks(s, branch, { settings: decisionSettings, provider: () => (decisionsReady() ? decisions() : null), held: (p) => !!chatHandle(p) }),
      200,
      { "Cache-Control": "no-store" },
    );
  });

  // The tools a held chat declares to its model now (server/session-tools.ts, §chat.transcript/setup-card-tools).
  // Same 400/404 as the context route above; a session this server doesn't hold (or a terminal's, or a
  // special one) is a 200 whose `state` says so. Never cached.
  app.get("/api/sessions/tools", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    return c.json(await getSessionTools(path), 200, { "Cache-Control": "no-store" });
  });

  // Switch a new session's context files and skills off or on (§chat.transcript/setup-card-toggles):
  // the whole off set, written as the session's hidden `sova-loadout` entry; the runtime is rebuilt
  // and the answer is the card's fresh read. 409 once a message is sent, mid-turn, TUI-live, etc.
  // Turning on a row the folder keeps off (disallowed, or waiting while asking first) is the operator's page
  // alone, here or a proven click from another of their computers (§chat.context-approval/who).
  app.post("/api/sessions/loadout", async (c) => {
    const raw = await c.req.text().catch(() => "");
    let body: { path?: unknown } | null = null;
    try {
      body = JSON.parse(raw) as { path?: unknown } | null;
    } catch {
      body = null;
    }
    const path = resolveSessionPath(typeof body?.path === "string" ? body.path : null);
    if (!path) return c.json({ error: "Invalid or missing path" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    const page = !(await notPageNorProven(c, raw));
    const r = await applyLoadout(path, body, { page });
    return r.ok ? c.json(r.setup) : c.json({ error: r.error, ...(r.yourClick ? { yourClick: true } : {}) }, r.status);
  });

  // Approve or Disallow one context file or skill of a chat's folder, by its file (a chat's "wasn't loaded" line):
  // saved in the folder's list, and an approval joins a started asking chat's list (§chat.context-approval/mid-chat).
  // Approving is the operator's page alone, here or a proven click from another of their computers.
  app.post("/api/sessions/approval", async (c) => {
    const raw = await c.req.text().catch(() => "");
    let body: { path?: unknown; state?: unknown } | null = null;
    try {
      body = JSON.parse(raw) as { path?: unknown; state?: unknown } | null;
    } catch {
      body = null;
    }
    const path = resolveSessionPath(typeof body?.path === "string" ? body.path : null);
    if (!path) return c.json({ error: "Invalid or missing path" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    if (body?.state === "approved" && (await notPageNorProven(c, raw)))
      return c.json({ error: "Only you can approve a context file or skill: press Approve in Sova's page. Nothing was approved.", yourClick: true }, 403);
    try {
      const by = { kind: "operator" as const, via: c.req.header("x-sova-token") !== undefined ? ("script" as const) : ("page" as const) };
      return c.json(await (await import("./approval-in-chat")).approveInChat(path, body, by));
    } catch (err) {
      if (err instanceof OrgError) return c.json({ error: err.message }, err.status);
      throw err;
    }
  });

  app.get("/api/models", async (c) => c.json(await listModels()));
  // Star/unstar one model (the picker's favorite toggle), written through the command-palette's own
  // store (server/model-favorites.ts), so the TUI's Ctrl+P list and every picker read the same file.
  app.put("/api/models/favorite", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Expected { ref: "provider/id", favorite: boolean }' }, 400);
    }
    const result = setFavorite(body);
    return c.json(result.body, result.status);
  });

  // The model policy: GET reads it (empty = nothing disabled), PUT
  // replaces the whole policy. It is a rule, not a filter — this server refuses a disabled model on
  // set_model and on the next message of a session already sitting on one, and the pi extensions
  // pick the same file up per model change, per turn and per spawn, TUI sessions included.
  app.get("/api/settings/models", (c) => c.json(readModelPolicy()));
  // Ollama Cloud's model list check (§app.model-levels/server-check): its status for Settings → Models'
  // line, and Check now, which answers once the check is done (the model list has then been re-applied).
  app.get("/api/claude/catalog", (c) => c.json(claudeCatalogInfo(), 200, { "Cache-Control": "no-store" }));
  app.get("/api/settings/models/check", (c) => c.json(modelCheckStatus(), 200, { "Cache-Control": "no-store" }));
  app.post("/api/settings/models/check", async (c) => {
    // The round checks the Ollama Cloud key too (linkOllamaReading): one record, read by Accounts as well.
    const record = await modelCheck().checkNow();
    if (!record) return c.json({ error: "Model checks are off on this server (PI_OFFLINE or SOVA_MODELS_FETCH=off)." }, 409);
    // The shared runtime applies the file before the answer, so the client's next /api/models has the new list.
    await reapplyModelLevels();
    return c.json(modelCheckStatus());
  });
  app.put("/api/settings/models", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected a JSON body with the four policy lists" }, 400);
    }
    const result = writeModelPolicy(body);
    return "error" in result ? c.json({ error: result.error }, 400) : c.json(result);
  });

  // Settings → Models' instructions per model (shared/model-instructions.ts): PUT is a patch by field, applied to what
  // is saved at that moment, so a text this form didn't change is never put back.
  app.get("/api/settings/model-instructions", (c) => {
    const result = modelInstructionsInfo();
    return c.json(result.body, result.status);
  });
  app.put("/api/settings/model-instructions", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected a JSON body { models }" }, 400);
    }
    const result = saveModelInstructions(body);
    return c.json(result.body, result.status);
  });

  // Settings → Models' "At once" field: how many of each provider's model requests may run at once on
  // this device (server/provider-limits.ts). GET reads the file (missing → the defaults), PUT replaces
  // it; one that can't be read is never overwritten (409). Every pi process's gate reads it per request.
  app.get("/api/settings/provider-limits", (c) => c.json(providerLimitsInfo()));
  app.put("/api/settings/provider-limits", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected a JSON body { limits }" }, 400);
    }
    const result = saveProviderLimits(body);
    return c.json(result.body, result.status);
  });
  // Who waits on a provider's limit now, by session id (the queue files; the web polls it while anything runs).
  app.get("/api/provider-limits/waiting", (c) => c.json(providerWaiting()));

  // Every theme we can find: the 18 shipped ones plus whatever is in
  // ~/.pi/agent/sova/themes/, rescanned per request. Read-only — the choice is the browser's, kept
  // in localStorage, so there is nothing here to write. Never fails: a file we can't use comes
  // back as a row carrying its reason, and an unreadable folder as `error` beside the built-ins.
  app.get("/api/themes", (c) => c.json(listThemes()));

  // The composer's Playbooks dialog (server/playbooks.ts): the shipped playbooks/, the user's
  // ~/.pi/agent/sova/playbooks/ and the session cwd's .sova/marketing/playbooks/, rescanned per
  // request. Read-only, and never fails: a cwd that can't be listed (none, remote, missing) is
  // `project.state`, an unreadable user folder is `error`, and everything else is still listed.
  // The playbooks catalog with each schedule's state, and the schedules' routes (server/schedule-routes.ts).
  registerScheduleRoutes(app);

  // Sova's own settings (server/web-settings.ts): Settings → Alignment's review switch and Experimental's switch.
  // GET reads the stored values, PUT replaces the known ones it carries and ignores the rest (retired keys an older
  // page names included).
  app.get("/api/settings", (c) => c.json(readWebSettings()));
  app.put("/api/settings", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { experimental?: { ... }, alignment?: { ... }, storage?: { ... } }" }, 400);
    }
    const wasAntigravity = webInForce()["experimental.antigravity"].value;
    const result = writeWebSettings(body);
    // Antigravity (Google) turned on asks agy at once (and lists its models); turned off drops them from every list.
    const antigravity = webInForce()["experimental.antigravity"].value;
    if (antigravity !== wasAntigravity) void antigravitySwitched(antigravity);
    if ("error" in result) return c.json({ error: result.error }, 400);
    return c.json(result);
  });
  // Settings → General's How the coordinator briefs (team-briefing-mode.json, server/briefing-mode.ts): a normal
  // setting read by the subagents extension when a team is created.
  app.get("/api/settings/team-briefing-mode", (c) => c.json(teamBriefingModeInfo()));
  app.put("/api/settings/team-briefing-mode", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Expected JSON body { mode: "all" | "one" }' }, 400);
    }
    const result = saveTeamBriefingMode(body);
    return "error" in result ? c.json({ error: result.error }, 400) : c.json(result);
  });
  // Settings → General's End review (end-review.json, server/end-review.ts): a normal switch, on by default, read by
  // the chat's prompt, hand-over and done mark afresh.
  app.get("/api/settings/end-review", (c) => c.json(endReviewInfo()));
  app.put("/api/settings/end-review", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { on: true | false }" }, 400);
    }
    const result = saveEndReview(body);
    return "error" in result ? c.json({ error: result.error }, 400) : c.json(result);
  });

  // Settings → Accounts → Antigravity (server/antigravity/status.ts): what agy answers about itself and the plan's
  // usage limits from agy's own usage command. GET gives the last answers (asking agy once, when the switch is on and
  // it was never asked); POST check is Check Again. Nothing is asked while the switch is off.
  app.get("/api/settings/accounts/antigravity", async (c) => c.json(await antigravityInfoChecked()));
  app.post("/api/settings/accounts/antigravity/check", async (c) => c.json(await checkAntigravity()));

  // The align mode's writing style and Visuals (mode-align.json, server/align-settings.ts): Settings →
  // Alignment's other half. The file is the mode extension's; the style reaches open chats at their
  // next turn boundary, Visuals only chats started after the save.
  app.get("/api/settings/align", (c) => c.json(alignSettingsInfo()));
  app.put("/api/settings/align", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { version: 1, style, visuals, eagerness? }" }, 400);
    }
    const result = saveAlignSettingsBody(body);
    return "error" in result ? c.json({ error: result.error }, 400) : c.json(result);
  });

  // Legacy Delegate routing (mode-delegate.json): which worker each kind of Delegate work goes to.
  // Sova's UI no longer PUTs it (Settings → Profiles edits routing per profile); it seeds the profile
  // library and is its fallback. The file is the mode extension's; every Delegate session re-reads it
  // at its next turn boundary.
  const delegateSources: DelegateSources = {
    piModels: () => listRegistryModels(),
    policy: () => readModelPolicy(),
  };
  setSovaSettingsDeps({ sources: delegateSources, titlesChanged: () => autoTitleSweep.reschedule() });
  // Settings → Profiles' writes and the default (§chat.profiles/joined, /default).
  registerProfileEditorRoutes(app, delegateSources);
  app.get("/api/settings/delegate", (c) => c.json(delegateInfo()));
  app.get("/api/settings/delegate/options", async (c) => c.json(await delegateOptions(delegateSources)));
  app.get("/api/settings/subagents", async (c) => {
    const raw = c.req.query("path");
    if (raw === undefined) return c.json(subagentProfilesInfo());
    const path = resolveSessionPath(raw);
    if (!path) return c.json({ error: "Invalid session path" }, 400);
    const chat = chatHandle(path);
    if (chat) return c.json(await chat.subagentProfileInfo());
    // A chat closed while quiet (or never opened): its pick read from its file; a read never opens it.
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    return c.json(subagentProfilesInfo(restorePick((await deps.extensionEntriesOf(path)) as Parameters<typeof restorePick>[0])));
  });
  app.put("/api/settings/subagents", async (c) => {
    const result = await saveSubagentProfiles(await c.req.json().catch(() => null), delegateSources);
    return c.json(result, "error" in result && !('settings' in result) ? 400 : 200);
  });
  // Restore Previous Library: the kept copy another device's copy replaced, back as a new edit (§chat.subagent-profiles/replaced).
  app.post("/api/settings/subagents/restore", async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const file = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>).file : undefined;
    const result = restoreReplacedProfiles(file);
    return c.json(result, "error" in result ? 400 : 200);
  });
  // This device's default (Make Default in Settings → Profiles): writes subagent-profiles-default.json only.
  app.put("/api/settings/subagents/default", async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const id = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>).default : undefined;
    try { saveSubagentProfileDefault(id); }
    catch (err) { return c.json({ error: err instanceof Error ? err.message : String(err) }, 400); }
    return c.json(subagentProfilesInfo());
  });
  app.post("/api/subagents", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid session path" }, 400);
    const got = await chatFor(path);
    if ("error" in got) return c.json({ error: got.error }, got.status);
    const { chat } = got;
    try { return c.json(await chat.switchSubagentProfile((await c.req.json()).profile)); }
    catch (err) { return c.json({ error: err instanceof Error ? err.message : String(err) }, 409); }
  });
  app.put("/api/settings/delegate", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { version: 1, profiles }" }, 400);
    }
    const result = await saveDelegateSettings(body, delegateSources);
    return "error" in result ? c.json({ error: result.error }, 400) : c.json(result);
  });

  // Legacy spec writer (mode-spec.json): which worker writes the spec while the spec minor mode is on.
  // Sova's UI no longer PUTs it (Settings → Profiles edits it per profile); it seeds the profile
  // library and is its fallback. The file is the mode extension's; every session with spec on re-reads it at its next turn boundary, in either
  // major mode. Discovery and the save check are Delegate's.
  // The memory minor mode (§chat/memory): the Session pane's outline, Settings → Memory, the Overseer's switch.
  registerMemoryRoutes(app, {
    resolvePath: (raw) => (raw === undefined ? null : resolveSessionPath(raw)),
    held: (path) => chatHandle(path),
    overseer: () => chatHandles().find((c) => c.mirror.special === "overseer"),
    readBranch,
    sources: delegateSources,
  });

  app.get("/api/settings/spec", (c) => c.json(specInfo()));
  app.get("/api/settings/spec/options", async (c) => c.json(await specOptions(delegateSources)));
  app.put("/api/settings/spec", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { version: 1, writer }" }, 400);
    }
    const result = await saveSpecSettings(body, delegateSources);
    return "error" in result ? c.json({ error: result.error }, 400) : c.json(result);
  });

  // Legacy team defaults (team-defaults.json): the coordinator and monitor every new team gets.
  // Sova's UI only reads it now (Settings → Profiles seeds a profile's roles from it); the file is the
  // subagents extension's, read when a team is created, so a save applies to teams created after it.
  // Discovery and the save check are Delegate's; a file that can't be read is never overwritten (409).
  app.get("/api/settings/team", (c) => c.json(teamDefaultsInfo()));
  app.get("/api/settings/team/options", async (c) => c.json(await teamOptions(delegateSources)));
  app.put("/api/settings/team", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { version: 1, coordinator, monitor, handover }" }, 400);
    }
    const result = await saveTeamDefaults(body, delegateSources);
    return c.json(result.body, result.status);
  });

  // Settings → Decisions: the decision seam's providers (Jev, a fallback model) and the two features
  // that use it, attention signals and session tags (server/decide-routes.ts). The Jev key is written
  // and deleted here but never sent back: only its last four characters and status.
  async function jsonOrNull(c: Context): Promise<{ body: unknown } | null> {
    try {
      return { body: await c.req.json() };
    } catch {
      return null;
    }
  }
  app.get("/api/settings/decisions", (c) => c.json(decisionsInfo(), 200, { "Cache-Control": "no-store" }));
  app.get("/api/settings/decisions/options", async (c) => c.json(await decisionsOptions(delegateSources)));
  app.put("/api/settings/decisions", async (c) => {
    const req = await jsonOrNull(c);
    if (!req) return c.json({ error: "Expected JSON body { version: 1, jev, fallback, features, exclusions, neverSendTui }" }, 400);
    const r = await saveDecisions(req.body, delegateSources);
    return c.json(r.body, r.status);
  });
  app.put("/api/settings/decisions/key", async (c) => {
    const req = await jsonOrNull(c);
    if (!req) return c.json({ error: "Expected JSON body { key }" }, 400);
    const r = await putJevKey(req.body);
    return c.json(r.body, r.status);
  });
  app.delete("/api/settings/decisions/key", (c) => {
    const r = deleteKey();
    return c.json(r.body, r.status);
  });
  app.post("/api/settings/decisions/probe", async (c) => c.json(await probeDecisions()));

  // Session tags (server/tags-backfill.ts): manual tags, and the backfill job of Settings → Decisions.
  app.route("/api/sessions/tags", tagRoutes);
  // Phone notifications (Web Push): state, devices, settings, Send Test (server/push-routes.ts).
  app.route("/api/push", pushRoutes);
  // Test only: the chat-runtime trial fires the Overseer's brief on demand (server/chat-trial-routes.ts).
  if (process.env.SOVA_CHAT_TEST_SERVED === "1") app.route("/api/test", chatTrialRoutes);

  // Settings → Summaries: which model writes the sidebar's summary line. The file is the
  // topic-outline extension's; the TUI and every runtime read it once per session, at session start,
  // so a save applies to sessions started afterwards. Only the chain changes — every other key, and a
  // kept summarizer's own timeout and budget, is written back as it was.
  app.get("/api/settings/summarizer", (c) => c.json(readSummarizerSettings()));
  app.put("/api/settings/summarizer", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { primary: { backend, model }, fallback }" }, 400);
    }
    const result = writeSummarizerSettings(body);
    return "error" in result ? c.json({ error: result.error }, result.status) : c.json(result);
  });

  // Is the Claude Code CLI actually usable (Settings → Accounts' status line)? `claude --version`
  // plus how many of its models the shared runtime holds. Answering from the runtime rather than a second live probe keeps the
  // Settings dialog free of CLI spawns beyond the version check, and reports what the picker will
  // really show.
  app.get("/api/settings/claude-status", async (c) => {
    const status = await claudeCliStatus();
    return c.json(status.error === undefined ? { ...status, models: await claudeCodeModelCount() } : status);
  });

  // Whether an account here can answer a chat: the overview's setup card, a chat's Send and Add Login read it.
  app.get("/api/settings/accounts/setup", async (c) => c.json(await accountSetup(), 200, { "Cache-Control": "no-store" }));

  // Settings → Accounts (§app.claude-logins): this host's Claude logins, their order, and adding one
  // through Claude Code's own `claude auth login`. The registry is the claude-code extension's.
  const claudeAccounts = registerClaudeAccountRoutes(app, undefined, () => meshApi.peers());

  // Settings → Accounts' OpenAI sign-in (§app.openai-login): the ChatGPT subscription through pi's own
  // login. A change re-checks the shared runtime's providers, so the model menu and opening choices
  // see it at once, and asks for a usage reading.
  /** A sign-in or a key changed: the shared runtime re-checks its providers (the model menu follows at once) and usage is read again. */
  const afterAccountChange = async () => {
    await (await getModelRuntime()).getAvailable().catch(() => []);
    await refreshUsageInsight().catch(() => undefined);
  };
  const openAiLogin = registerOpenAiLoginRoutes(app, new OpenAiLoginService({ afterChange: afterAccountChange }));

  // Settings → Accounts' API keys (§app/provider-keys): checked before saving, stored by pi's own login,
  // read back only to a browser on this computer. Ollama Cloud's key is checked in Settings → Models' model list
  // round: one record, shown in both places. Fireworks' is also heard in the check of its models, which a new key
  // starts (§app/fireworks-provider); their status and Check Now are its own routes.
  const providerKeys = linkFireworksReading(linkOllamaReading(new ProviderKeysService({ afterChange: afterAccountChange, takeKey: takeFireworksKey })));
  registerProviderKeyRoutes(app, providerKeys);
  registerFireworksRoutes(app, providerKeys);

  // The mode is per session. ~/.pi/agent/mode.json is the default new sessions
  // start from; GET reads it, POST without ?path= writes it and changes no open chat. A switch never writes
  // it (chat-manager switchMode): the default moves when a caller asks for exactly that.
  // With ?path=: that held chat's own mode, its project modes read now (§chat.mode-menu/project-modes).
  app.get("/api/mode", async (c) => {
    const rawPath = c.req.query("path");
    if (rawPath === undefined) return c.json({ ...modeInfo(readMode(), defaultMemoryChoice()), chatModes: chatOnlyModes() });
    const path = resolveSessionPath(rawPath);
    if (!path) return c.json({ error: "Invalid ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    const chat = chatHandle(path);
    if (!chat) return c.json({ error: "That session isn't open on this server; open the chat first" }, 404);
    return c.json(await chat.modeResult());
  });

  // With ?path=<session .jsonl>: switch that one held chat, from its next message (server/chat-manager
  // applyMode), or with { saveDefault: true } make that chat's own mode the default, switching nothing
  // (chat-manager saveModeDefault). Without it: write the default directly (server/mode.ts).
  /** A chat with a fixed mode (the Overseer) refuses a switch or a save: a 409 with its reason. */
  async function modeRefusal(c: Context, act: () => Promise<unknown>) {
    try {
      return c.json(await act());
    } catch (err) {
      if (err instanceof ModeRefusedError) return c.json({ error: err.message }, 409);
      throw err;
    }
  }

  /** Why this request can't approve hooks: only the operator's own page on this machine may. */
  function hooksApprovalRefusal(c: Context): string | null {
    return pageOnlyRefusal(c, {
      overseer: "The Overseer can't approve a project mode's hooks: approve them yourself in the mode menu.",
      local: "A project mode's hooks are approved only on this machine.",
      chat: "A chat can't approve a project mode's hooks: approve them yourself in the mode menu.",
      script: "A script can't approve a project mode's hooks: approve them yourself in the mode menu.",
      extension: "An extension can't approve a project mode's hooks: approve them yourself in the mode menu.",
    });
  }

  // POST /api/mode/command?path= { mode, name, args? } (§chat.mode-menu/project-mode-commands): one command of a
  // project mode on in that chat, run by the chat's own process from the copy it turned on. A peer needs `full`
  // (server/mesh/access.ts). The chat checks everything (on, sandbox, approval, files); a program that ran answers 200.
  app.post("/api/mode/command", async (c) => {
    const rawPath = c.req.query("path");
    const path = rawPath === undefined ? null : resolveSessionPath(rawPath);
    if (!path) return c.json({ error: "Invalid ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { mode, name, args? }" }, 400);
    }
    const b = body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
    if (!b || !isProjectModeId(b.mode) || typeof b.name !== "string" || !/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(b.name) || b.name.length > 32)
      return c.json({ error: "Expected JSON body { mode: <project mode id>, name: <command name>, args?: {…} }" }, 400);
    if (Object.keys(b).some((k) => k !== "mode" && k !== "name" && k !== "args")) return c.json({ error: "Unknown field: send mode, name and args only" }, 400);
    if (b.args !== undefined && (b.args === null || typeof b.args !== "object" || Array.isArray(b.args))) return c.json({ error: "args must be a JSON object" }, 400);
    const got = await chatFor(path);
    if ("error" in got) return c.json({ error: got.error }, got.status);
    const out = await got.chat.runModeCommand(b.mode, b.name, b.args);
    return out.ok ? c.json(out.result) : c.json({ error: out.error }, out.status);
  });

  app.post("/api/mode", async (c) => {
    // It approves a mode's programs: as at the extension routes, an extension's own page is stopped from doing that by accident.
    const fromAPage = pageFrameRefusal(c, "An extension's page can't change a chat's mode. Change it in the chat itself. Nothing was changed.");
    if (fromAPage) return fromAPage;
    const rawPath = c.req.query("path");
    const path = rawPath === undefined ? null : resolveSessionPath(rawPath);
    if (rawPath !== undefined && !path)
      return c.json({ error: "Invalid ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { mode?, minorModes? }" }, 400);
    }
    const request = parseModeRequest(body);
    if ("error" in request) return c.json({ error: request.error }, 400);
    if (request.kind === "saveDefault") {
      // A chat's own mode is what is saved, so there has to be a chat: no path is a 400, not a write
      // of whatever the file already says.
      if (path === null) return c.json({ error: "saveDefault needs ?path=: it saves that chat's own profile" }, 400);
      const summary = await getSessionSummary(path);
      if (!summary) return c.json({ error: "Session file not found" }, 404);
      if (summary.overseer) return c.json({ error: "The Overseer is always in normal mode." }, 409);
      if (summary.projectOverseer || summary.baton || summary.workerSession || isQuietChat(summary) || (summary.org && summary.org.kind !== "coding")) return c.json({ error: "This chat's profile can't be the default." }, 409);
      // Save as default (§chat.profiles/default; an older client's mode menu, which today offers Update {name}
      // instead): this chat's profile becomes this computer's default, with its strict flag and memory type; the
      // older default files are kept written.
      try {
        const defaultProfile = await makeChatDefault(path);
        return c.json({ ...modeInfo(readMode()), defaultProfile });
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : String(err) }, 409);
      }
    }
    if (request.kind === "approveHooks") {
      // Hooks run with no one watching, so only you approve them, here (§chat.mode-menu/project-mode-hooks).
      const notYou = hooksApprovalRefusal(c);
      if (notYou) return c.json({ error: notYou }, 403);
      if (path === null) return c.json({ error: "approveHooks needs ?path=: hooks belong to one chat's project modes" }, 400);
      const got = await chatFor(path);
      if ("error" in got) return c.json({ error: got.error }, got.status);
      try {
        const result = await got.chat.approveHooks(request.approvals);
        if (result.needsApproval) return c.json({ error: result.error ?? "Approval needed", needsApproval: result.needsApproval } satisfies ProjectModeApprovalNeeded, 409);
        return c.json(result);
      } catch (err) {
        if (err instanceof ModeRefusedError) return c.json({ error: err.message }, 409);
        throw err;
      }
    }
    if (path === null) {
      // The default never stores project modes (§chat.mode-menu/project-modes): they belong to one chat's checkout.
      if (request.patch.projectModes !== undefined) return c.json({ error: "Project modes belong to one chat: send projectModes with ?path=" }, 400);
      if (request.patch.mode === "create") return c.json({ error: CREATE_NO_DEFAULT }, 400);
      return c.json(await switchMode(request.patch));
    }
    // Only a chat picks Create for itself (§chat.create-mode/per-chat-only); nothing was switched.
    if (request.patch.mode === "create" && overseerSender(c.req.header(OVERSEER_SENDER_HEADER))) return c.json({ error: createNotNamed("the Overseer") }, 409);
    // Approving a project tool is your click, or the Overseer's own turn-on (§app.access/your-click): nothing switches.
    if (request.patch.approve?.length) {
      const notYou = yourClickRefusal(c, { projectTool: request.patch.approve[0]!.id }, { overseerKeeps: true });
      if (notYou) return notYou;
    }
    // The merge queue's own chats keep the modes Sova started them with (profiles/system, thread.ts threadMemoryOn).
    const quiet = await getSessionSummary(path).catch(() => null);
    if (quiet && isQuietChat(quiet)) return c.json({ error: quietModeRefusal(quiet) }, 409);
    const got = await chatFor(path);
    if ("error" in got) return c.json({ error: got.error }, got.status);
    // The Overseer's own call turns a project mode on as its approval (q7); a body never says so itself.
    // Who approves (§chat.mode-menu/project-mode-hooks): the Overseer's turn-on, the operator's own page (`user`, the
    // only approval hooks run on), or any other caller (`caller`: tools and commands run on it, as today, hooks don't).
    const approvedBy = request.patch.projectModes === undefined ? undefined : overseerSender(c.req.header(OVERSEER_SENDER_HEADER)) ? ("overseer" as const) : hooksApprovalRefusal(c) ? ("caller" as const) : ("user" as const);
    const patch = { ...request.patch, ...(approvedBy ? { approvedBy } : {}) };
    // Approved for every chat, so the others that had it on have it on again: their pages hear now.
    const tellOthers = (approvedNow: string[] | undefined) => {
      if (approvedNow) for (const h of chatHandles()) (h as { pushExtensionModes?: () => void }).pushExtensionModes?.();
    };
    try {
      const result = await got.chat.switchMode(patch);
      if (result.needsApproval) return c.json({ error: result.error ?? "Approval needed", needsApproval: result.needsApproval } satisfies ProjectModeApprovalNeeded, 409);
      tellOthers(result.approvedNow);
      // A chat on code older than Create keeps its mode, and one open elsewhere takes no switch.
      if (patch.mode === "create" && result.mode !== "create") return c.json({ error: CREATE_NOT_TAKEN }, 409);
      return c.json(result);
    } catch (err) {
      if (err instanceof ModeRefusedError) {
        tellOthers(err.approvedNow);
        return c.json({ error: err.message, ...(err.approvedNow ? { approvedNow: err.approvedNow } : {}) }, 409);
      }
      throw err;
    }
  });

  // Frames a page handed over as it went (a tab closed or reloaded before its chat socket opened,
  // §chat.transcript/send-while-starting): a keepalive request, answered before they run. They take
  // a chat socket's own path (server/ws.ts deliverFrames): in order, each client id once, a refusal
  // put back as the session's draft.
  app.post("/api/chat/frames", chatBodyLimited(async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    const frames = postedFrames(await c.req.json().catch(() => null));
    if (!frames) return c.json({ error: `Expected { frames: [...] }, 1 to ${POSTED_FRAMES_MAX} objects with a type` }, 400);
    // A key's prompt or steer: nothing runs and nothing goes back as a draft (§app.extensions/not-you).
    const asExtension = actsAsExtension(c);
    if (asExtension) {
      const why = frames.map((f) => extensionFrameRefusal(f as { type?: unknown })).find((w) => w);
      if (why) return c.json({ error: why, extensionRefused: true }, 403);
    }
    // The page is going, so nobody hears a refusal: what it carried goes back as the draft.
    const refused = writingRefused(c.req.header(COMPOSER_HEADER));
    if (refused) {
      putBackDraft(idOf(path), framesDraft(frames));
      return refusedAnswer(c, refused);
    }
    // Only shell-mode frames, all dropped: nothing to deliver, so the chat isn't opened for it.
    if (!frames.length) return c.json({ accepted: 0 }, 202);
    sessionsChanged();
    deliverFrames(path, frames, asExtension ? "extension" : notPage(c));
    return c.json({ accepted: frames.length }, 202);
  }));

  // One in-chat action from a script, with its outcome to wait for (server/chat-actions.ts, §app/chat-actions).
  mountChatActions(app);

  // The sandbox extension's state for one held chat (§chat.sandbox/states): its /sandbox handler runs
  // directly (server/sandbox-state.ts). "unsupported" when the runtime has no sandbox extension.
  app.post("/api/sandbox", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      body = undefined;
    }
    const parsed = parseSandboxBody(body);
    if ("error" in parsed) return c.json({ error: parsed.error }, 400);
    const got = await chatFor(path);
    if ("error" in got) return c.json({ error: got.error }, got.status);
    // Lowering it is your click; the Overseer's runs only in a turn your click on a card opened (§app.access/your-click).
    if (sandboxLowers((await got.chat.sandboxInfo())?.state, parsed.state)) {
      const notYou = yourClickRefusal(c, "sandbox", { overseerKeeps: true });
      if (notYou) return notYou;
    }
    return c.json(await got.chat.applySandbox(parsed.state));
  });

  // Resume one restored subagent worker of a held chat, idle (server/worker-resume.ts): the subagents
  // extension's own `agent-resume` handler runs; its refusal comes back as the 409's reason.
  app.post("/api/workers/resume", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    const id = c.req.query("id") ?? "";
    if (!WORKER_ID_RE.test(id)) return c.json({ error: "Invalid or missing ?id= (a worker id like ag_03)" }, 400);
    const got = await chatFor(path);
    if ("error" in got) return c.json({ error: got.error }, got.status);
    const { chat } = got;
    const outcome = await chat.resumeWorker(id);
    if (!outcome.ok) return c.json({ error: outcome.error }, outcome.status);
    return c.json({ worker: await chat.workerInfo(id) } satisfies WorkerResumeResult);
  });

  app.get("/api/transcript", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!isReadable(path)) return c.json({ error: "Session file not found" }, 404);
    // A compressed chat's rows come from its checked unpacked copy (§app.session-list/archive-compression).
    const read = await readableOrError(path);
    if ("error" in read) return c.json({ error: read.error }, 404);
    const file = read.file;
    // Rows of it (older rows on demand, server/transcript-rows.ts); without these, the whole branch.
    const q: RowsQuery = {
      tail: c.req.query("tail") === "1",
      before: c.req.query("before") || undefined,
      from: c.req.query("from") || undefined,
      explain: c.req.query("explain") || undefined,
      leaf: c.req.query("leaf") || undefined,
      chars: Number(c.req.query("chars")) || undefined,
    };
    // `wire=2`: rows with `facts` in place of `meta` (server/wire-rows.ts); else as they always were.
    const wire = wireOf({ get: (name: string) => c.req.query(name) });
    const light = c.req.query("view") === "light";
    // Wire 2: an assistant reply's row carries its measured timing (server/reply-facts.ts). The row answers'
    // only: a light row is a function of its row set (LightTranscript), so the session pane's answer never
    // waits on the timing store.
    const replies = wire === 2 && !light ? await replyTimingsOf(sessionIdOfPath(path)) : null;
    if (light) {
      // Only with a version of the row set the page holds (LightTranscript): the rows after its last one, or
      // the whole branch when that set was built again since (a rewind, a fork, a new fact) or the id is gone.
      const after = c.req.query("after");
      const set = c.req.query("set");
      const ask = after ? { after, ...(set ? { set } : {}) } : {};
      const body = await transcriptLight(file, (branch) => resolveContext(contextOfBranch(branch)), wire, ask);
      return c.body(body, 200, { "Content-Type": "application/json; charset=UTF-8" });
    }
    if (asksForRows(q)) {
      const r = await transcriptRows(file, q, (branch) => resolveContext(contextOfBranch(branch)), wire, replies);
      if (r.status !== 200) return c.json({ error: r.error, code: r.code }, r.status);
      return c.body(r.body, 200, { "Content-Type": "application/json; charset=UTF-8" });
    }
    const branch = await readBranch(file);
    return c.json({ items: rowsFor(rowsOf(branch), wire, replies?.get), context: await resolveContext(contextOfBranch(branch)) });
  });

  // The whole content of tool rows (§chat.transcript/slim-rows): a row carries only what its folded
  // card draws, and the card's arguments, output and details come from here. `claude=` names a Claude
  // Code worker's own file, as /ws/watch does. Read-only.
  app.get("/api/transcript/tool", async (c) => {
    const ids = parseToolIds(c.req.query("ids"));
    if (!ids) return c.json({ error: `Missing or too many ?ids= (1 to ${TOOL_CONTENT_MAX_IDS} row ids, comma-separated)` }, 400);
    const claudeId = c.req.query("claude");
    if (claudeId) {
      const file = resolveClaudeSession(claudeId);
      if (!file || !existsSync(file)) return c.json({ error: file ? "Session file not found" : "Unknown Claude Code session" }, 404);
      return c.json({ items: await claudeToolContent(file, ids) } satisfies ToolContentResponse);
    }
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!isReadable(path)) return c.json({ error: "Session file not found" }, 404);
    const read = await readableOrError(path);
    if ("error" in read) return c.json({ error: read.error }, 404);
    const items = await piToolContent(read.file, ids, { branch: async () => chatHandle(path)?.branch() });
    return c.json({ items } satisfies ToolContentResponse);
  });

  // One picture a row carries inline (TranscriptItem.images), as bytes: the light view names them by content
  // key (`imageKeys`) and sends none. Only raster types, never SVG or HTML. A row's pictures never change, so
  // the browser keeps them. Read-only.
  app.get("/api/transcript/image", async (c) => {
    const row = c.req.query("row");
    const i = imageIndex(c.req.query("i"));
    if (!row || i === null) return c.json({ error: "Missing or invalid ?row= (a row id) or ?i= (the picture's place in it)" }, 400);
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!isReadable(path)) return c.json({ error: "Session file not found" }, 404);
    const read = await readableOrError(path);
    if ("error" in read) return c.json({ error: read.error }, 404);
    const image = await transcriptImage(read.file, row, i, { branch: async () => chatHandle(path)?.branch() });
    if (!image) return c.json({ error: "No such picture in this conversation" }, 404);
    if (!image.mime) return c.json({ error: "That picture's type isn't shown" }, 415);
    const headers = { ETag: `"${image.key}"`, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" };
    if (etagMatches(c.req.header("If-None-Match"), image.key)) return c.body(null, 304, headers);
    return c.body(image.bytes(), 200, { ...headers, "Content-Type": image.mime });
  });

  // Bytes of an image a user message names by path (TranscriptItem.attachments). Only image files
  // directly in /tmp or in a session's attachments folder, after resolving symlinks. no-store:
  // /tmp names get reused and cleaned.
  app.get("/api/attachment", async (c) => {
    const check = checkTmpImage(c.req.query("path"));
    if (!check.ok) return c.json({ error: check.error }, check.status);
    const bytes = await readTmpImage(check.realPath);
    if (!bytes) return c.json({ error: "File not found" }, 404);
    return c.body(new Uint8Array(bytes), 200, {
      "Content-Type": check.mimeType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
  });

  // Removes one composer-draft upload (a chip's remove button). Only under the attachments root:
  // /tmp holds the TUI's clipboard pastes, which are not ours to delete.
  app.delete("/api/attachment", (c) => {
    const r = deleteAttachment(c.req.query("path"));
    if (!r.ok) return c.json({ error: r.error }, r.status);
    return c.json({ ok: true });
  });

  // A web upload becomes a /tmp file like a TUI clipboard paste; the prompt text then references
  // the path. Raw bytes + Content-Type (no multipart). 413 by middleware before we buffer.
  // With ?draft=<session path> it lands in that session's attachments folder instead, durable
  // across a reload (the draft store carries it) and after the send (the prompt names it).
  app.post(
    "/api/upload",
    bodyLimit({
      maxSize: MAX_ATTACHMENT_BYTES,
      onError: () => new Response(JSON.stringify({ error: "Image exceeds the 20MB limit" }), { status: 413, headers: { "Content-Type": "application/json" } }),
    }),
    async (c) => {
      try {
        const draft = c.req.query("draft");
        let dir: string | undefined;
        if (draft !== undefined) {
          const path = resolveSessionPath(draft);
          const d = path ? sessionAttachmentsDir(idOf(path)) : null;
          if (!path || !d) return c.json({ error: "Invalid ?draft= (must be a .jsonl under the pi sessions dir)" }, 400);
          if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
          dir = d;
        }
        const mime = (c.req.header("Content-Type") ?? "").split(";")[0]!.trim();
        const saved = saveUploadedImage(new Uint8Array(await c.req.arrayBuffer()), mime, dir);
        return c.json(saved, 201);
      } catch (err) {
        if (err instanceof UploadError) return c.json({ error: err.message }, err.status);
        throw err;
      }
    },
  );

  // Insights: views of extension state (docs/insights-research.md). Missing or corrupt sources
  // come back as empty/unavailable payloads, not errors. The usage cache is the one thing written:
  // by the refresh route below, and by the usage poller started with the server.
  app.get("/api/insights/usage", async (c) => c.json(await getUsageInsight()));

  // One Usage chart's recorded readings (§app.insights/usage-burn): only the Usage page asks, so
  // the payload the sidebar polls stays small.
  app.get("/api/insights/usage/history", (c) => {
    const series = c.req.query("series") ?? "";
    const window = c.req.query("window") ?? "";
    if (!series || !window || series.length > 200 || window.length > 200) return c.json({ error: "series and window are required" }, 400);
    // The 5-hour strip: the last 30 days' window summaries only.
    if (c.req.query("strip") === "1") return c.json(getUsageStrip(series, window));
    const at = Number(c.req.query("at"));
    return c.json(getUsageHistory(series, window, c.req.query("at") && Number.isFinite(at) ? at : null));
  });

  app.post("/api/insights/usage/refresh", async (c) => {
    try {
      return c.json(await refreshUsageInsight());
    } catch (err) {
      return c.json({ error: (err as Error).message || "usage refresh failed" }, 502);
    }
  });

  app.get("/api/insights/agents", async (c) => c.json(await getAgentsInsight({ tokens: c.req.query("tokens") === "1" })));

  app.get("/api/insights/session", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    return c.json(await getSessionInsight(path));
  });

  // The workers the session's live record couldn't list, for the pane's "Show {n} More": read only
  // when asked, never on a poll (§app.subagents-pane/hidden-workers).
  app.get("/api/insights/session/workers", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    return c.json(await getHiddenWorkers(path), 200, { "Cache-Control": "no-store" });
  });

  // One team member's inbox, read-only (§app.subagents-pane/member-inbox): its items without
  // bodies, or with &item= one item's whole message. The server never writes an inbox.
  app.get("/api/insights/session/inbox", async (c) => {
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    const res = await getMemberInbox(path, c.req.query("team") ?? "", c.req.query("worker") ?? "", c.req.query("item"));
    return res.ok ? c.json(res.body, 200, { "Cache-Control": "no-store" }) : c.json({ error: res.error }, res.status);
  });

  // Resource monitor (§app/resource-monitor): the latest background sample, and its history (5s from
  // the in-memory hour, 30s from the disk log). Read-only.
  app.get("/api/monitor", (c) => {
    const snap = resourceMonitor()?.snapshot();
    return snap ? c.json(snap, 200, { "Cache-Control": "no-store" }) : c.json({ error: "No sample yet" }, 503);
  });

  // The idle read-out (server/idle-readout-view.ts): what the server did while nobody asked, in counts
  // since its start (list builds and their causes, feed diffs, child processes, bytes read, timers
  // that did work). Read-only, counts only, no chat content; this machine's own door only (classifyRequest: never).
  app.get("/api/monitor/idle", (c) => c.json(idleReadout(), 200, { "Cache-Control": "no-store" }));

  app.get("/api/monitor/history", async (c) => {
    const res = c.req.query("res") ?? "5s";
    if (res !== "5s" && res !== "30s") return c.json({ error: "res must be 5s or 30s" }, 400);
    const since = Number(c.req.query("since") ?? 0);
    if (!Number.isFinite(since) || since < 0) return c.json({ error: "since must be epoch ms" }, 400);
    const monitor = resourceMonitor();
    if (!monitor) return c.json({ error: "Monitor not running" }, 503);
    return c.json(await monitor.history(since, res), 200, { "Cache-Control": "no-store" });
  });

  // The git worktrees each listed session touches (server/worktrees.ts). Paths that aren't sessions
  // come back with trees: []; git failures are a tree's `error`, never a 500.
  app.get("/api/insights/worktrees", async (c) => {
    const raw = c.req.query("paths");
    if (raw === undefined) return c.json({ error: "Missing ?paths= (comma-separated session paths)" }, 400);
    const paths = raw.split(",").map((p) => p.trim()).filter(Boolean);
    return c.json(await worktreeInsights.get(paths), 200, { "Cache-Control": "no-store" });
  });

  // Git diffs for the changes viewer (server/git-diff.ts, shared/protocol.ts DiffScope). Read-only;
  // the scope names a folder the session knows, the server picks every ref but a pinned card's two oids.
  const diffRoute = (fn: (c: Context) => Promise<unknown>) => async (c: Context) => {
    try {
      return c.json(await fn(c), 200, { "Cache-Control": "no-store" });
    } catch (err) {
      if (err instanceof DiffError) return c.json({ error: err.message }, err.status, { "Cache-Control": "no-store" });
      throw err;
    }
  };
  const diffScope = (c: Context) =>
    scopeFromQuery(
      (n) => c.req.query(n),
      (n) => c.req.queries(n),
    );
  app.get("/api/diff/summary", diffRoute((c) => gitDiffs.summary(diffScope(c))));
  app.get(
    "/api/diff/patch",
    diffRoute((c) =>
      gitDiffs.patch(diffScope(c), c.req.query("file") ?? "", c.req.query("old"), { context: c.req.query("context") === "1", origins: c.req.query("origins") === "1" }),
    ),
  );

  // /explain artifacts (server/explanations.ts). The store is read-only here: listing never fails,
  // a missing or corrupt entry is simply absent. ?session=<sessionId> filters by parentSessionId.
  app.get("/api/explanations", async (c) => c.json(await listExplanations(c.req.query("session"))));

  // The Overseer (server/overseer.ts): the one special session that watches and acts on the others.
  // GET ensures the current file exists; the list poll never creates it.
  app.get("/api/overseer", async (c) => c.json(await overseerInfo(), 200, { "Cache-Control": "no-store" }));
  app.post("/api/overseer/clear", async (c) => c.json(await clearOverseer()));
  app.get("/api/overseer/attention", async (c) => c.json(await attentionForWire(), 200, { "Cache-Control": "no-store" }));
  // Dismiss a chat's Needs you row until it has something new, and Undo (§app.session-list/needs-you-dismiss).
  // A chat's only: an item of no session has no session file to name. Each write drops the 3 s digest and pushes.
  app.post("/api/attention/dismiss", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { path?: unknown; since?: unknown } | null;
    const since = body?.since;
    if (typeof since !== "number" || !Number.isFinite(since) || since < 0) return c.json({ error: "since must be the newest item's time, in ms" }, 400);
    const path = resolveSessionPath(typeof body?.path === "string" ? body.path : null);
    if (!path) return c.json({ error: "Invalid or missing path (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    try {
      const d = dismissChat(path, since);
      attentionChanged();
      sessionsChanged();
      return c.json({ path, since: d.since });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });
  app.delete("/api/attention/dismiss", async (c) => {
    const path = resolveSessionPath(c.req.query("path") ?? null);
    if (!path) return c.json({ error: "Invalid or missing path (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    try {
      const undone = undoDismissal(path);
      attentionChanged();
      sessionsChanged();
      return c.json({ path, undone });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });
  // What it can do, for its About panel (§app.overseer/about): the same reading of extension commands as sova_ext.
  app.get("/api/overseer/abilities", async (c) => c.json(await overseerAbilities(), 200, { "Cache-Control": "no-store" }));
  // Approvals for later, standing rules and the running count (§app.overseer/approvals, §app.overseer/caps).
  // There is no route that makes one: only a card click does, in the Overseer's own runtime.
  app.get("/api/overseer/autonomy", async (c) => c.json(await overseerAutonomy(), 200, { "Cache-Control": "no-store" }));
  app.post("/api/overseer/autonomy/revoke", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { id?: unknown } | null;
    if (typeof body?.id !== "string" || !/^[gr]_[1-9]\d*$/.test(body.id)) return c.json({ error: "id must be a g_N or r_N" }, 400);
    const r = await revokePermit(body.id);
    return r.ok ? c.json({ ok: true }) : c.json({ error: r.error }, r.status);
  });
  app.get("/api/overseer/notes", (c) => c.json({ text: readNotes() }, 200, { "Cache-Control": "no-store" }));
  // `base` (optional): the notes the editor started from. When the file no longer holds them (the
  // Overseer's sova_note wrote meanwhile) the save is refused with 409 and the current text, so a
  // Settings save never deletes a note it never saw.
  app.put("/api/overseer/notes", async (c) => {
    let body: { text?: unknown; base?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { text }" }, 400);
    }
    if (typeof body?.text !== "string") return c.json({ error: "text must be a string" }, 400);
    const tooLong = problemOf(NOTES_RULE, body.text);
    if (tooLong) return c.json({ error: tooLong }, 400);
    if (body.base !== undefined && typeof body.base !== "string") return c.json({ error: "base must be a string" }, 400);
    const current = readNotes();
    if (typeof body.base === "string" && body.base !== current)
      return c.json({ error: "The standing notes changed since you opened them (the Overseer added one). Nothing was saved.", text: current }, 409);
    return c.json({ text: writeNotes(body.text) });
  });
  // The ideas backlog (server/overseer-ideas.ts). The Overseer's sova_idea and this PATCH are its
  // only writers; `base` (the updatedAt the editor started from) makes a stale edit a 409 carrying
  // the current idea, so the panel never overwrites what the Overseer appended meanwhile. `newId`
  // renames it (checked before anything is saved, applied after the other fields); a former id
  // still reads and patches the idea under its new one.
  app.get("/api/overseer/ideas", (c) => c.json(ideasInfo(), 200, { "Cache-Control": "no-store" }));
  app.get("/api/overseer/idea", (c) => {
    const id = parseIdeaId(c.req.query("id") ?? "")?.id;
    if (!id) return c.json({ error: "id must be an idea id: §<project>/<name> or §<project>.<main>/<name>" }, 400);
    const detail = ideaDetail(id);
    return detail ? c.json(detail, 200, { "Cache-Control": "no-store" }) : c.json({ error: `No idea ${id}` }, 404);
  });
  app.patch("/api/overseer/idea", async (c) => {
    const id = parseIdeaId(c.req.query("id") ?? "")?.id;
    if (!id) return c.json({ error: "id must be an idea id: §<project>/<name> or §<project>.<main>/<name>" }, 400);
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { base?, title?, status?, tags?, links?, text?, newId? }" }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return c.json({ error: "Expected a JSON object" }, 400);
    const patch: IdeaUpdate = {};
    for (const key of ["base", "title", "status", "text"] as const) {
      if (body[key] === undefined) continue;
      if (typeof body[key] !== "string") return c.json({ error: `${key} must be a string` }, 400);
      (patch as Record<string, unknown>)[key] = body[key];
    }
    for (const key of ["tags", "links"] as const) {
      if (body[key] === undefined) continue;
      if (!Array.isArray(body[key])) return c.json({ error: `${key} must be a list` }, 400);
      (patch as Record<string, unknown>)[key] = body[key];
    }
    if (body.newId !== undefined && typeof body.newId !== "string") return c.json({ error: "newId must be a string" }, 400);
    const found = ideaDetail(id);
    if (!found) return c.json({ error: `No idea ${id}` }, 404);
    try {
      // A newId equal to the current id is no rename. Refuse a bad one before any field is saved.
      const newId = typeof body.newId === "string" && parseIdeaId(body.newId)?.id !== found.idea.id ? body.newId : undefined;
      if (newId !== undefined) checkRename(found.idea.id, newId);
      const fields = Object.keys(patch).some((k) => k !== "base");
      let out = fields || newId === undefined ? updateIdea(found.idea.id, patch) : found;
      if (newId !== undefined) out = renameIdeaEverywhere(found.idea.id, newId, { base: fields ? out.idea.updatedAt : patch.base }).detail;
      return c.json(out);
    } catch (err) {
      if (err instanceof IdeaConflictError) return c.json({ error: err.message, current: err.current }, 409);
      if (err instanceof IdeaError) return c.json({ error: err.message }, 400);
      throw err;
    }
  });
  // The user's todos (server/overseer-todos.ts). The Overseer's sova_todo and these routes are its
  // writers; every write answers with the whole list, so the panel adopts it as it is. `base` is
  // honoured only when sent (the panel sends it for text edits), making a stale edit a 409.
  const todoFailure = (c: Context, err: unknown) => {
    if (err instanceof TodoConflictError) return c.json({ error: err.message, current: err.current }, 409);
    if (err instanceof TodoNotFoundError) return c.json({ error: err.message }, 404);
    if (err instanceof TodoError) return c.json({ error: err.message }, 400);
    throw err;
  };
  const todoBody = async (c: Context): Promise<Record<string, unknown> | null> => {
    try {
      const body: unknown = await c.req.json();
      return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  app.get("/api/overseer/todos", (c) => c.json(todosInfo(), 200, { "Cache-Control": "no-store" }));
  app.post("/api/overseer/todos", async (c) => {
    const body = await todoBody(c);
    if (!body) return c.json({ error: "Expected JSON body { text, ideaId?, sessionId? }" }, 400);
    for (const key of ["text", "ideaId", "sessionId"] as const)
      if (body[key] !== undefined && typeof body[key] !== "string") return c.json({ error: `${key} must be a string` }, 400);
    try {
      addTodo({ text: body.text, ideaId: body.ideaId, sessionId: body.sessionId });
      return c.json(todosInfo(), 201, { "Cache-Control": "no-store" });
    } catch (err) {
      return todoFailure(c, err);
    }
  });
  app.patch("/api/overseer/todo", async (c) => {
    const body = await todoBody(c);
    if (!body) return c.json({ error: "Expected JSON body { base?, text?, done?, ideaId?, sessionId? }" }, 400);
    const patch: Parameters<typeof updateTodo>[1] = {};
    for (const key of ["base", "text"] as const) {
      if (body[key] === undefined) continue;
      if (typeof body[key] !== "string") return c.json({ error: `${key} must be a string` }, 400);
      patch[key] = body[key];
    }
    if (body.done !== undefined) {
      if (typeof body.done !== "boolean") return c.json({ error: "done must be true or false" }, 400);
      patch.done = body.done;
    }
    for (const key of ["ideaId", "sessionId"] as const) {
      if (body[key] === undefined) continue;
      if (body[key] !== null && typeof body[key] !== "string") return c.json({ error: `${key} must be a string or null` }, 400);
      patch[key] = body[key];
    }
    try {
      updateTodo(c.req.query("id") ?? "", patch);
      return c.json(todosInfo(), 200, { "Cache-Control": "no-store" });
    } catch (err) {
      return todoFailure(c, err);
    }
  });
  app.delete("/api/overseer/todo", (c) => {
    try {
      removeTodo(c.req.query("id") ?? "");
      return c.json(todosInfo(), 200, { "Cache-Control": "no-store" });
    } catch (err) {
      return todoFailure(c, err);
    }
  });
  app.put("/api/overseer/todos/order", async (c) => {
    const body = await todoBody(c);
    if (!body || !Array.isArray(body.ids)) return c.json({ error: "Expected JSON body { ids: string[] }" }, 400);
    try {
      reorderTodos(body.ids);
      return c.json(todosInfo(), 200, { "Cache-Control": "no-store" });
    } catch (err) {
      return todoFailure(c, err);
    }
  });
  app.delete("/api/overseer/todos/done", (c) => {
    clearDone();
    return c.json(todosInfo(), 200, { "Cache-Control": "no-store" });
  });
  app.get("/api/settings/overseer", (c) => c.json(overseerSettingsInfo()));
  app.put("/api/settings/overseer", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { version: 1, model, thinking, extraSystemPrompt, proactivity, quickActions, caps, explorer }" }, 400);
    }
    const result = await saveOverseerSettings(body);
    return "error" in result ? c.json({ error: result.error }, 400) : c.json(result);
  });

  // One session's summary by id, listed or not (an empty web session, an Overseer file): what a
  // sova://s/<id> link resolves through when the list doesn't have it.
  async function summaryById(c: Context, id: string) {
    if (!/^[\w-]{1,100}$/.test(id)) return c.json({ error: "Invalid or missing ?id= (a session id)" }, 400);
    // A compressed chat answers the row it kept, as the list shows it (archived, started in Sova, Compressed): its
    // home's own records went with its home (§app.session-list/archive-compression).
    const kept = compressedRowOfId(id);
    const path = kept ? null : await pathOfId(id);
    const summary = kept ?? (path ? await getSessionSummary(path) : null);
    if (!summary) return c.json({ error: "No session with that id" }, 404);
    const pairs = parseLabelPairs(c.req.query("labels"));
    return c.json(pairs ? rowWithLabels(summary, pairs) : summary, 200, { "Cache-Control": "no-store" });
  }
  app.get("/api/sessions/summary", (c) => summaryById(c, c.req.query("id") ?? ""));
  // Who started a chat and who typed each message (§app.extensions/senders): this host's own callers only, never a
  // linked computer's to read. Recorded only while an active extension asks for senders; nothing recorded answers empty.
  app.get("/api/sessions/senders", async (c) => {
    if (listenerPeer(c)) return c.json({ error: "Not found" }, 404);
    const path = resolveSessionPath(c.req.query("path") ?? null);
    if (!path) return c.json({ error: "Invalid or missing path (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    return c.json(await sessionSenders(path, idOf(path)));
  });
  // The same answer at a path-shaped URL (§mesh.links/by-id): links fill a member's path, resolve a
  // tool's `to` and poll a member's state through it. A peer on an older build answers only ?id=.
  app.get("/api/sessions/by-id/:id", (c) => summaryById(c, c.req.param("id")));

  // A session's model, thinking, mode and minor modes (§mesh.links/configure): that session only,
  // never the saved default. Peer-reachable, so the Overseer configures a session it made on a peer.
  app.post("/api/sessions/configure", async (c) => {
    const r = await configureSession(await c.req.json().catch(() => null));
    return r.ok ? c.json(r.result) : c.json({ error: r.error }, r.status);
  });

  // One message to one session, as its composer sends it (sova_send, and a server-side first
  // prompt): idle it starts a turn; mid-turn it is queued as `delivery` (followUp by default, or
  // steer). Refused TUI-live, for the Overseer's own file, or when a foreign writer holds it.
  app.post("/api/sessions/prompt", chatBodyLimited(async (c) => {
    let body: Partial<Record<keyof SessionPromptBody, unknown>>;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { path, text }" }, 400);
    }
    if (typeof body?.text !== "string") return c.json({ error: "text must be a string" }, 400);
    if (body.delivery !== undefined && body.delivery !== "followUp" && body.delivery !== "steer")
      return c.json({ error: 'delivery must be "followUp" or "steer"' }, 400);
    const path = resolveSessionPath(typeof body.path === "string" ? body.path : null);
    if (!path) return c.json({ error: "Invalid or missing path (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);
    // A `/sandbox` that lowers isn't sent by this road, whoever asks: the page's own is typed in its composer
    // (§app.access/your-click). The chat refuses it too, for every other way a server-side send reaches it.
    const asked = sandboxCommand(body.text);
    if (asked) {
      const got = await chatFor(path);
      if ("error" in got) return c.json({ error: got.error }, got.status);
      if (sandboxLowers((await got.chat.sandboxInfo())?.state, asked)) return c.json(yourClickBody("sandbox", notPage(c) ?? "script"), 403);
    }
    const r = await promptSession(path, body.text, { sentBy: overseerSender(c.req.header(OVERSEER_SENDER_HEADER)), delivery: body.delivery, fromExtension: extensionSenderOf(c), member: memberOfSend(c) });
    return r.ok ? c.json({ ok: true, queued: r.queued, kind: r.kind, ...(r.compacting ? { compacting: true } : {}) }) : c.json({ error: r.error }, r.status);
  }));
  // Installed extensions (server/extensions.ts), with each backend's cached health.
  app.get("/api/extensions", async (c) => c.json(await listExtensions()));
  // The catalogue as this server knows it, extensions' own entries included (server/commands-routes.ts).
  registerCommandsRoutes(app, SERVER_HEAD);
  // The record of who ran what, newest first (server/command-audit.ts, §app.command-audit/list).
  registerAuditRoutes(app);

  // The mesh (server/mesh/): /api/mesh/*, the peer-only /api/peer/*, and the /peer/<id>/ proxy,
  // which falls through to the handlers below while no peer is configured.
  meshRoutes(app);
  // Host-to-host sync (server/sync/): routes under /api/peer/* and mesh hooks only; OFF, inert.
  const sync = mountSync(app, meshApi);
  // The pool of Claude logins (server/claude-pool/): /api/peer/claude-pool/*, /api/claude/pool/*; OFF, inert.
  mountClaudePool(app, meshApi);
  mountClaudeHandover(app, meshApi);
  // Resync a peer that is behind to this build (server/mesh/resync.ts): /api/mesh/resync*; OFF, 404.
  const meshResync = mountResync(app, meshApi);
  // Per-host details and rename (server/mesh/details.ts): /api/mesh/details|label, /api/peer/*; OFF, 404.
  mountDetails(app, meshApi, {
    sessions: async () => (await listSessionFiles()).length,
    logins: () => {
      // Read at call time: the sync runtime replaces it on every mesh start. Counts only.
      const entries = sync.credentials?.status().entries;
      if (!entries) return null;
      return { count: entries.filter((e) => e.state === "live" || e.state === "expired").length, conflicts: entries.filter((e) => e.conflictWith?.length).length };
    },
  }, deps.machine);
  // Linked sessions across hosts (server/mesh/links-routes.ts): /api/peer/links*, the local acts
  // under /api/mesh/links*, the page reads under /api/links/*; OFF, 404 and nothing runs.
  const sessionById = async (id: string) => {
    const path = await pathOfId(id);
    return path ? getSessionSummary(path) : null;
  };
  // A session's sandbox as its own tools have it: what the server writes for it honours it (link
  // transfers, and a file copied into a coding session's worktree, §app.project-overseer/files).
  const sessionSandbox = (id: string) =>
    linkSandboxOf(id, {
      cwd: async (sid) => (await sessionById(sid))?.cwd ?? null,
      branch: async (sid) => {
        const path = await pathOfId(sid);
        if (!path) return [];
        return deps.extensionEntriesOf(path);
      },
      agentDir: agentRoot,
    });
  setFileCopyGuards(async (sid, canonical) => linkSandbox.write(await sessionSandbox(sid), canonical, { creating: true }), () => [stateRoot(), SESSIONS_DIR]);
  // A chat reading a design's saved page gets a path its own sandbox can open (server/design/page-paths.ts).
  installPageReaderSandbox(sessionSandbox);
  mountLinks(app, meshApi, {
    root: stateRoot,
    summary: sessionById,
    held: heldSessionPath,
    deliver: deliverLinkMessage,
    probe: async (peer) => (await probePeer(peer)).state,
    updateNeeded: async (peer) => areasForbid(await probePeer(peer)),
    notify: notifyLinksChanged,
    renderPeerRead,
    // File transfers: a session's sandbox binds what the server packs and where it extracts.
    sandboxOf: sessionSandbox,
    homedir,
    protectedRoots: () => [stateRoot(), SESSIONS_DIR],
  });
  // Transport a chat to another of your devices (server/transport/routes.ts): /api/transport*, /api/peer/transport/*.
  mountTransport(app, meshApi);
  // Settings → General's Chats folder: where this computer keeps its chats, and the move to another (server/chat-homes/move-routes.ts).
  mountChatsFolder(app);
  // The link extension asks this, by session id, whether a hosted session is in a live link now:
  // a session that joins one gets the link tools at its next request (§mesh.links/tools).
  (globalThis as Record<symbol, unknown>)[LINK_LIVE] = (id: string) => meshLinks.inLiveLink(id);
  // The `links` chat frame: a member's partners; the Overseer's pane, every link on this host.
  const linkedAgents = async (id: string, path: string) => meshLinks.linkedAgents(id, { overseer: !!(await getSessionSummary(path))?.overseer });
  setLinksSource(linkedAgents);
  setInsightLinks(linkedAgents);
  onSessionArchived((id) => void meshLinks.endFor(id));
  // A chat archived or deleted ends its hand-picks of Claude logins (§app.claude-logins/idle-pin).
  onSessionArchived((id) => clearPicksOf(agentRoot(), id));
  // Public links (shared/public-links.ts): Settings → Public links under /api/public-links (main
  // listener only), and a gateway's peer routes under /api/peer/share-gateway/*.
  mountPublicLinks(app);
  mountShareGateway(app, meshApi);
  // Outreach (shared/outreach.ts, §app/outreach): Settings → Outreach and Send on WhatsApp under
  // /api/outreach and /api/baton/:sid/send-link (main listener only), and the relay for peers that
  // send through this host's sender under /api/peer/outreach/*.
  mountOutreach(app);
  mountOutreachRelay(app, meshApi);
  // Preview links (shared/preview-links.ts, §mesh.public/preview): a project's loopback apps behind
  // their own public hosts, under /api/previews (main listener only). A folder preview is served by
  // Sova itself (§mesh.public/preview-serve): rebound at startup (server/index.ts) on its recorded port.
  mountPreviewLinks(app);

  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

  // Extensions: /ext/<id>/api/* and /ext/<id>/ws/* go to the extension's own backend, everything
  // else under /ext/<id>/ is its built UI (a `/x/*` pattern also matches bare `/x`). The manifest is re-read per request. All of it sits
  // before the static/SPA handlers so an /ext path is never the Sova shell. The WebSocket upgrade
  // itself never reaches Hono (server/ws.ts); a plain GET of a ws path is answered here.
  const extTail = (c: Context, id: string) => new URL(c.req.url).pathname.slice(`/ext/${id}`.length);
  app.all("/ext/:id/api/*", async (c) => {
    const entry = findExtension(c.req.param("id"));
    return entry ? proxyExtension(c, entry, extTail(c, entry.id), askerOf(c, entry.id)) : c.json({ error: "Unknown extension" }, 404);
  });
  app.all("/ext/:id/ws/*", (c) =>
    findExtension(c.req.param("id")) ? c.json({ error: "WebSocket upgrade required" }, 426) : c.json({ error: "Unknown extension" }, 404),
  );
  // Relative asset URLs in the extension's index.html need the trailing slash.
  app.get("/ext/:id", (c) => (findExtension(c.req.param("id")) ? c.redirect(`/ext/${c.req.param("id")}/`) : c.text("Unknown extension", 404)));
  app.get("/ext/:id/*", (c) => {
    const entry = findExtension(c.req.param("id"));
    return entry ? serveExtensionFile(entry, extTail(c, entry.id).slice(1)) : c.text("Unknown extension", 404);
  });
  app.all("/ext/*", (c) => c.text("Not found", 404));

  // Sova's design tokens and base stylesheet at stable URLs, for extension UIs to link (the app's
  // own copies are bundled under hashed names). Read per request, so they follow a design edit.
  for (const name of ["tokens.css", "base.css"]) {
    app.get(`/design/${name}`, (c) =>
      c.body(readFileSync(join(DESIGN_DIR, name), "utf8"), 200, { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "no-cache" }),
    );
  }
  // Sova's text and drawings for an extension's page (§app.extensions/drawings): the app build's own two files
  // (scripts/drawing-module.ts). Revalidated on each load, so a page draws with this build's code and an unchanged
  // file isn't sent again.
  for (const [name, type] of [["drawing.js", "text/javascript"], ["drawing.css", "text/css"]] as const) {
    app.get(`/design/${name}`, (c) => {
      const file = join(DIST_DIR, "design", name);
      if (!existsSync(file)) return c.text("Sova's drawings aren't built here. Build Sova (pnpm run build) and load the page again.", 404);
      const body = readFileSync(file);
      const etag = `W/"${createHash("sha256").update(body).digest("hex").slice(0, 32)}"`;
      const headers = { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-cache", ETag: etag };
      return c.req.header("if-none-match") === etag ? c.body(null, 304, headers) : c.body(body, 200, headers);
    });
  }
  app.all("/design/*", (c) => c.text("Not found", 404));

  // The explanation page itself, raw: a standalone HTML document the gallery iframes and phones
  // open directly. Registered before the static/SPA handlers below so those never shadow it; the
  // query string is passed through untouched (the page reads ?theme= itself). The id must be a
  // plain store dir name — anything with a slash, a ".." or nothing at all is a 404, not a read.
  /** The CSP every served explanation page gets (§app.insights/explanations-page). */
  const EXPLAIN_PAGE_CSP = "sandbox allow-scripts";
  app.get("/explain/:id", async (c) => {
    const id = c.req.param("id");
    const html = isExplanationId(id) ? await readExplanationPage(id) : null;
    if (html === null) return c.text("Explanation not found", 404);
    return c.body(html, 200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-cache",
      // The page is model-written HTML on Sova's own origin. `sandbox` without allow-same-origin
      // gives it an opaque origin, so its scripts can't read Sova's storage or call /api with the
      // user's session; allow-scripts keeps the one inline ?theme= script (ExplainTiles.tsx).
      "Content-Security-Policy": EXPLAIN_PAGE_CSP,
    });
  });

  // Anything else under /explain (bare "/explain", a nested path, an encoded slash that didn't
  // survive validation) is a missing explanation, not the SPA shell.
  app.all("/explain", (c) => c.text("Explanation not found", 404));
  app.all("/explain/*", (c) => c.text("Explanation not found", 404));

  // Built frontend (vite build → dist/) with SPA fallback. Checked per request so a build made
  // after the server started is picked up.
  const hasDist = () => existsSync(join(DIST_DIR, "index.html"));
  const staticFiles = serveStatic({ root: DIST_DIR });
  const spaIndex = serveStatic({ root: DIST_DIR, path: "index.html" });
  app.use("*", (c, next) => (hasDist() ? staticFiles(c, next) : next()));
  // A code file this build doesn't have (one a rebuild removed, asked for by a tab of the older
  // build) is missing, never the app's page: answered as HTML it fails as a wrong file type, and
  // the tab couldn't tell that Sova was updated.
  app.get("*", async (c, next) => {
    if (!hasDist()) return next();
    if (c.req.path.startsWith("/assets/")) return c.text("Not found", 404);
    return spaIndex(c, next);
  });

  return { app, autoTitleSweep, claudeAccounts, openAiLogin, meshResync };
}

export type BuiltApp = ReturnType<typeof buildApp>;
