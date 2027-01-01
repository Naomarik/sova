// The server's startup: builds the app (server/app.ts), listens, and boots everything that runs
// in the background (mesh, share listener, loops, the usage helper child). `bun server/index.ts`.
import "./log-time-boot"; // before anything logs: each line carries its time where the journal doesn't stamp it
import "./stall-recorder-boot"; // first, so it sees the rest load
import "./own-folder-guard-boot";
import "./first-start-boot"; // before anything else writes the state root: is whoever starts Sova here new to it?
import { installSpawnCounter } from "./idle-readout";
import { rmSync } from "node:fs";
import type { Server } from "node:http";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { buildApp, SERVER_HEAD, SERVER_RUNTIME } from "./app";
import { statingOwnNumber } from "./wire-gate";
import { readBranch } from "./harness/pi/reader";
import { extensionEntries } from "./harness/pi/state";
import { startFireworks } from "./harness/pi/fireworks";
import { startModelCheck } from "./harness/pi/model-sync";
import { onClaudeModelsChanged } from "./claude-models-sync";
import { startClaudeTableCheck } from "./claude-table";
import { markShutdown } from "./wrapup-recovery";
import { startBudgetRecount } from "./baton-recount";
import { listProjects, openRegisteredProjects } from "./projects/spaces";
import { startGitMaintenance } from "./git-maintenance";
import { onBranchLanded } from "./nothing-left";
import { onReadinessMoved } from "./merge-readiness";
import { realRetireDeps, type Retirer, startWorktreeRetirer } from "./worktree-retire";
import { CLEANUP_SWITCHED_OFF, cleanupSwitchedOn } from "./cleanup-switch";
import { firstPassSummary } from "./worktree-retire-notes";
import { onProcessEnded } from "./worktree-retire-gate";
import { reconcileProjectServices } from "./project-services/routes";
import { checkQueueViews, mergeQueues, startMergeQueue, stopMergeQueue } from "./merge-queue/wire";
import { startProjectOverseerLoop } from "./project-overseer";
import { attachedWorkspaces, openAttachedOrgs, orgIndexReadsWhole, readIndex } from "./orgs";
import { readRegistry, registryReadsWhole } from "./projects/registry";
import { finishImports, rollForwardCopies } from "./project-import";
import { closeAllOrgHosts, onOrgChange } from "./org-engine";
import { flushWorkspaces } from "./workspace-commits";
import { stopVoice } from "./voice/service";
import { startStaticPreviews } from "./project-previews";
import { startOutreach } from "./outreach/core";
import { startShareRuntime, stopShareRuntime } from "./share/runtime";
import { startTunnelWiring } from "./share/tunnel/wiring";
import { stopEndedPreviewTunnels } from "./share/preview-link";
import { startTourSweep } from "./tours/sweep";
import { flushOpenVisits } from "./visits";
import { pruneVisitorLogs } from "./visitor-identity";
import { acquireChatHandle, chatHandle, chatHandles, chatsReady, disposeAllChats, onAgentSettled, onChatEvent, onCompacted, onReceiverIdle, warmChatRuntime } from "./chat-handle";
import { receiverSpecial, startTopicDelivery } from "./topic-delivery";
import { projectOverseerOfPath } from "./project-overseer-store";
import { agentRoot, stateRoot } from "./state-root";
import { seedSandboxPolicy } from "./sandbox-seed";
import { noteStallHead, noteStallShutdown, stallGauge } from "./stall-recorder";
import { cappedWebSocket } from "./runtime-quirks";
import { invalidateUsageMemo, recordUsage, usageRefreshBusy } from "./insights";
import { startUsagePoller } from "./usage-poll";
import { startAntigravityUsagePoller } from "./antigravity/status";
import { usageHistory } from "./usage-history";
import { readCache } from "../pi-config/extensions/usage-status/fetch.ts";
import { startSharedUsageHelper, stopSharedUsageHelper } from "./usage-helper/client";
import { wireRequestChats } from "./owner-request-chat";
import { cachedTitleOf, getSessionSummary, idOf, indexedSessionPaths, lastListedRows, listSessions, onRowsBuilt, listSessionsTracked, listStamps, monitorFixedOf, onSessionArchived, onSummaryLineChanged, saveSummariesOnStop, savedListing, setWorkerStopper, startSavedListing, trackSessionFiles } from "./sessions-index";
import { hotFolders } from "./session-watch-scope";
import { startArchiveCompression } from "./archive-compress/start";
import { serverStart } from "./project-services/self-host";
import { markServerRunning } from "./archive-compress/server-mark";
import { homeIdOfPath, homeSessionsDirs, isHomeSessionsDir } from "./chat-homes/root";
import { viewedIds } from "./seen";
import { startScheduleKeeper } from "./schedule-routes";
import { cancelChatWakes, startWakeKeeper } from "./wake-keeper-live";
import { monitorJobs, startJobKeeper, stopJobKeeper, stopJobsOf, sweepJobs } from "./background-jobs";
import { onWorkerKilled } from "./chat-workers";
import { attachWebSockets, mainListenerUpgrade, upgradeSovaSocket, upgradeSovaStreamSocket } from "./ws";
import { startTrustedListeners, stopTrustedListeners } from "./networks/listeners";
import { startLinkReach, stopLinkReach } from "./link-reach/carry";
import { setTailscaleAsk } from "./networks/probe";
import { detachChatHost, startChatHost, stopWorkersOf, wakeOwnerOf, workerChatsOf } from "./chat-host";
import { agentCpu } from "./agent-cpu";
import { macCpu } from "./agent-cpu-mac";
import { expectChatRouter } from "./chat-handle";
import { meshApi, meshProposalJoinFrames, startMesh, stopMesh } from "./mesh";
import { captureBootBuild } from "./mesh/build-id";
import { meshLinks } from "./mesh/links";
import { setLinkOrigin } from "./link-delivery";
import { ensureOverseer, feedFrameKey, feedFrames, setOverseerDispatch, startOverseerLoop } from "./overseer";
import { watchFeedInputs } from "./session-feed-watch";
import { setOffersDispatch } from "./session-offers";
import { onCardNews, setCardsDispatch } from "./transcript-cards";
import { setSovaPort } from "./extensions";
import { startExtensionKeys } from "./extension-keys";
import { startExtensionLoader } from "./extension-loader";
import { onReadAgain, readAgainFeed, setReadAgainAsks } from "./extension-read-again";
import { declaresAsk, editAsks } from "./edit-ask-live";
import { onBranchMarked } from "./branch-marks";
import { readyAskers, readyAsks } from "./ready-ask-live";
import { resumeCheckChats } from "./check-chats-routes";
import { onCheckEnded } from "./check-chats";
import { startUpdates } from "./updates/routes";
import { decisionRuntime } from "./decide-runtime";
import { watchDecisionProviders } from "./decide-availability";
import { AttentionSignals } from "./attention-signals";
import { attentionSignalsDeps, mergeFollowUpDeps } from "./attention-signals-wiring";
import { meshAuthNames } from "./auth-hosts-wiring";
import { applyAgentCpuAtStart, monitorChecksSlice } from "./agent-cpu-wiring";
import { MessageLabeller } from "./message-labeller";
import { messageLabellerDeps } from "./message-labeller-wiring";
import { configureSessionFeed, nudgeMarks, publishFeed, sessionFeed } from "./session-feed";
import { startEvents } from "./events";
import { onChatNews } from "./chat-home-events";
import { onAttentionNotified } from "./attention-memo";
import { configureLlmInflight } from "./llm-inflight";
import { snapshot as llmSnapshot, subscribe as onLlmChange } from "../pi-config/extensions/llm-inflight/tracker.ts";
import { verifiedPeerSocket } from "./mesh/peer-address";
import { peerUrl } from "./mesh/peers";
import { onTagsChanged } from "./session-tags";
import { onLabelled, projectLabels, unionPairs, withLabels } from "./session-labels";
import { onDecisionSettingsWritten, terminalSession } from "./decide-settings";
import { noteLiveChanged, noteRowsBuilt, noteSessionFile, onSessionEvents } from "./session-events";
import { MergeFollowUps } from "./merge-followup";
import { checkReadinessInputs, configureReadiness, settleMarks } from "./merge-readiness";
import { addOwnPid, readLiveRecords } from "./live";
import { claimRecordedChats, scrubChatProcessEnv } from "./chat-runtime/supervisor";
import { startResourceMonitor, stopResourceMonitor } from "./resource-monitor";
import { authListenPort, serverAuthEnabled, setAuthHosts, setAuthPort, initAuthToken } from "./auth";

// Every child process from here on is counted for the idle read-out (server/idle-readout.ts).
await installSpawnCounter();

// A server started from a chat's own tools (a hermetic server in a worktree) inherits that chat
// process's own variables: never this server's (§app.chat-processes/supervision).
const scrubbed = scrubChatProcessEnv();
if (scrubbed.length) console.log(`[chat-host] ignoring a chat process's own variables in this server's environment: ${scrubbed.join(", ")}`);
const PORT = process.env.PORT ? Number(process.env.PORT) : 4800; // PORT=0: an ephemeral port (tests)
// Loopback by default; set HOST=0.0.0.0 to deliberately expose on the LAN.
const HOST = process.env.HOST || "127.0.0.1";

// Before any chat asks for it: the standard sandbox policy, where this person has none.
const seeded = seedSandboxPolicy(join(import.meta.dirname, "..", "pi-config", "sandbox-policy"), agentRoot());
if (seeded.put.length) console.log(`[sandbox] there was no policy yet: put the standard one in ${join(agentRoot(), "sandbox-policy")}`);
if (seeded.error) console.warn(`[sandbox] the standard policy couldn't be put in place (${seeded.error}): chats with the sandbox on refuse to run commands until there is one`);

// Embedded pi runtimes / extensions must never take the server down.
process.on("uncaughtException", (err) => console.error("[uncaughtException]", err));
process.on("unhandledRejection", (err) => console.error("[unhandledRejection]", err));

const { app, autoTitleSweep, claudeAccounts, openAiLogin, meshResync } = buildApp({
  extensionEntriesOf: async (path) => {
    const held = chatHandle(path);
    return extensionEntries(held ? await held.branch() : await readBranch(path));
  },
});

// The build this process runs, recorded once now: commit, tracked-files dirty state and protocol
// together (server/mesh/build-id.ts), so the details and the hello name it however the checkout moves.
void captureBootBuild();
// Topic queues (§chat.topics/delivery): batches to a topic's receiver when it is idle or settles.
// An org's ordinary sessions (a project's coding sessions, unregistered workspace files) get their
// batches; only what the runtime opens as special, and workers, are refused (receiverSpecial).
startTopicDelivery({
  async summary(path) {
    const s = await getSessionSummary(path);
    if (!s) return null;
    return { archived: s.archived, live: s.live, special: receiverSpecial(s, projectOverseerOfPath(path)), title: s.title };
  },
  acquire: (path) => acquireChatHandle(path),
  onIdle: onReceiverIdle,
  onChatEvent,
  onArchived: onSessionArchived,
  // A paired chat's reminder after its compaction (§app.overseer/pairs): a note that starts no turn.
  onCompacted,
  note: async (path, noteType, text) => {
    const held = chatHandle(path);
    return held ? held.appendNote(noteType, text) : false;
  },
});
// Outreach (§app/outreach): receipts of earlier sends find their log lines once the sender replays them.
startOutreach();
// Folder previews (§mesh.public/preview-serve): rebound on their recorded ports, stopped when they end.
startStaticPreviews();
// Visitor logs (§mesh.public/visitor-log): identity and preview-visit lines older than 120 days
// are dropped at startup and once a day.
const pruneVisitors = () => {
  try {
    pruneVisitorLogs();
  } catch (err) {
    console.warn(`[visits] prune failed: ${err instanceof Error ? err.message : String(err)}`);
  }
};
pruneVisitors();
setInterval(pruneVisitors, 24 * 60 * 60_000).unref();

// The app, for whoever imports the server (routes in-process through app.request()).
export { app };
const internalRequest = statingOwnNumber(app);

/** Where the link extension's tools call this server back: loopback for a wildcard bind. */
const linkOrigin = (port: number) => `http://${HOST === "0.0.0.0" || HOST === "::" ? "127.0.0.1" : HOST.includes(":") ? `[${HOST}]` : HOST}:${port}`;
// Known before listen when the port is fixed, so no runtime opened meanwhile misses the flag.
if (PORT) setLinkOrigin(linkOrigin(PORT));

// Initialize before the first request: mint if missing; a damaged file is logged once and leaves
// the shell reachable, with token checks refused until the file is deleted and we restart.
initAuthToken();
if (process.env.SOVA_AUTH === "off")
  console.warn(serverAuthEnabled() ? `[auth] SOVA_AUTH=off ignored: ${HOST} is not a loopback bind` : "[auth] SOVA_AUTH=off: the token is not asked for (while no trusted network's listener is open)");
// What the gate knows from the mesh (server/auth.ts): this host's MagicDNS name, its front door and
// serve URL (names it answers to, and pages it is served from), and the peers' serve URLs.
setAuthHosts(meshAuthNames);

// The chat processes a previous server left running are this server's own before anything reads the
// live records: never a terminal holding their file while the chat host takes them back (§app.chat-processes/survives-restart).
claimRecordedChats(addOwnPid);
// A baton's boot sweep (its org opens just below) waits for the chats to be taken back: a reply still
// running in its own process is not ended (§app.chat-processes/special-kinds).
expectChatRouter();

// Every attached org's engine opens before the first request (its pages and share links read it).
// An import a stop cut off finishes (§app.projects/import): its copy before the orgs open, the rest after.
rollForwardCopies();
await openAttachedOrgs();
await openRegisteredProjects();
await finishImports();
// Remembered worktrees of builds whose project is gone are forgotten (build-loadout.ts), once every engine is open.
// Housekeeping: a failure is logged and the server starts.
try {
  (await import("./build-loadout")).pruneBuildWorktrees([...readIndex().orgs.map((o) => o.id), ...readRegistry().map((e) => e.id)], orgIndexReadsWhole() && registryReadsWhole());
} catch (err) {
  console.warn(`[build] remembered worktrees not pruned: ${err instanceof Error ? err.message : String(err)}`);
}
// Every project's repository on git's scheduled maintenance, since nothing Sova starts runs git's
// background cleanup any longer: now, every 6 hours, and on each add.
startGitMaintenance(() => listProjects().map((p) => p.root));
// Deleted chats' leftover tours (§app.session-list/archive-cleanup): one pass now that every session
// root is registered, then a cheap retry each minute. Any doubt about an owner keeps its tours.
export const tourSweep = startTourSweep();

function startRetirement(): Retirer | null {
  // Switched off by default for now (server/cleanup-switch.ts): no service, no pass, nothing written.
  if (!cleanupSwitchedOn()) {
    console.log(`[retire] off: ${CLEANUP_SWITCHED_OFF} (SOVA_RETIRE=on turns it on)`);
    return null;
  }
  return startWorktreeRetirer({
    deps: {
      ...realRetireDeps(),
      // One summary in the global Overseer's chat, starting no turn.
      firstPassDone: async (summary) => {
        const text = firstPassSummary(summary);
        if (!text) return true;
        const chat = await acquireChatHandle((await ensureOverseer()).path);
        // False while its turn runs or another writer has the file: the next pass asks again.
        return chat.appendNote("sova-retire-summary", text);
      },
    },
    // Who is running is unknown until the chats a previous server left are taken back, and an open entry until the queue is read.
    ready: async () => {
      await chatsReady();
      return mergeQueues() !== null;
    },
    subscribe: (wake) => [onBranchLanded(() => wake("landed")), onReadinessMoved(() => wake("readiness")), onAgentSettled(() => wake("idle")), onProcessEnded((why) => wake(why))],
  });
}

export const server = serve({ fetch: app.fetch, port: PORT, hostname: HOST }, (info) => {
  setSovaPort(info.port);
  setAuthPort(info.port);
  // The backup and rollback commands refuse while this server runs (scripts/chat-homes).
  markServerRunning(info.port, serverStart().startedAt);
  // The first start's approvals and a reading of what is approved, before anything is answered,
  // then each active extension's own key, kept in step with the list.
  startExtensionLoader();
  startExtensionKeys();
  // The link extension's tools call this server back here: the real bound port (PORT=0 in tests).
  setLinkOrigin(linkOrigin(info.port));
  console.log(`sova server on http://${HOST}:${info.port} (${SERVER_RUNTIME.name} ${SERVER_RUNTIME.version})`);
  // Each trusted network's listener, on this port at that network's address (§app.access/networks). Tailscale's
  // own addresses are asked for only while the mesh is on; with nothing trusted nothing is read until the page asks.
  setTailscaleAsk(() => meshApi.enabled());
  startTrustedListeners({ fetch: app.fetch, upgrade: mainListenerUpgrade, port: authListenPort, host: () => HOST });
  // Copies' ports carried to another network for localhost links: the record brought in line now and every 30 s.
  startLinkReach();
  startMesh({ fetch: app.fetch, upgrade: upgradeSovaSocket, streamUpgrade: upgradeSovaStreamSocket });
  // Public links: the share listener, a gateway's router, a routed host's ingress (server/share/runtime.ts).
  // Then the Cloudflare tunnels: the share tunnel's wiring, and the tunnels a previous server left
  // running taken back (§mesh.tunnel/lifetime); every change re-reads open pages' public links.
  void startShareRuntime()
    .then(() => startTunnelWiring({ publish: () => publishFeed({ type: "public_links_changed" }) }))
    // Preview tunnels whose previews ended while Sova was down stop now (§mesh.public/preview-tunnels).
    .then(() => stopEndedPreviewTunnels())
    .catch((err) => console.error("[tunnels] start failed:", err instanceof Error ? err.message : err));
  // Project instances back to their desired state (server/project-services/routes.ts).
  void reconcileProjectServices();
  // The merge queue: its verbs, its queues recovered, the typed "land it" door (server/merge-queue/wire.ts).
  void startMergeQueue({ request: internalRequest }).catch((err) => console.error("[merge-queue] start failed:", err instanceof Error ? err.message : err));
  // Extensions' check chats a previous server left running are watched again (server/check-chats.ts).
  void resumeCheckChats().catch((err) => console.error("[check-chats] resume failed:", err instanceof Error ? err.message : err));
  // Finished branches and folders retire by themselves, on the real server only (§chat.worktrees/retirement).
  startRetirement();
  // Updates: the daily check, on the schedule updates.json keeps across restarts.
  startUpdates(info.port, HOST);
  // Ollama Cloud's model list: the daily check, and the model list re-applied whenever its file changes (§app.model-levels/server-check).
  startModelCheck();
  // Fireworks' models: checked with the key in use when it changed, daily, and an hour after a failure (§app.fireworks-provider/refresh).
  void startFireworks().catch((err) => console.error("[fireworks] start failed:", err instanceof Error ? err.message : err));
  // A new Claude model reaches every open page with no restart (§app.claude-code-provider/catalog).
  onClaudeModelsChanged(() => publishFeed({ type: "claude_models_changed" }));
  // An edit was refused, allowed or went unchecked: a page showing that chat reads it again (§app.extensions/edit-refused).
  editAsks().onNews((sessions) => publishFeed({ type: "edit_marks_changed", sessions }));
  // An extension's answer for a place changed: every open page that draws it asks again (§app.extensions/read-again).
  onReadAgain((r) => {
    if (r.place === "asks.edit" && "project" in r) editAsks().stale(r.extension, r.project);
    else if (r.place === "asks.edit") editAsks().stale(r.extension);
    else if (r.place === "asks.ready") void readyAsks().askAgain(r.extension, "project" in r ? r.project : undefined);
    const frame = readAgainFeed(r);
    if (frame) publishFeed(frame);
  });
  // Claude Code's own model table: read when its program file changes, and remembered for every process.
  startClaudeTableCheck();
}) as Server;
server.on("error", (err) => {
  // e.g. EADDRINUSE: don't linger half-alive behind the uncaughtException handler
  console.error("[server] listen failed:", err.message);
  process.exit(1);
});
// macOS: what a server before this one left paused under the agents' CPU limit (it was killed, or crashed) runs again
// first (server/agent-cpu-mac/). Only with the limit saved on: turning it off continues everything before it saves
// "off", so an off setting never has anything left paused.
if (process.platform === "darwin" && agentCpu().saved() !== null) macCpu().resumeLeftover();
// Where ordinary chats run, and the chats a previous server left running taken back: a browser's
// connect waits for that (bounded) rather than open a chat its process still holds (§app/chat-processes).
startChatHost();
// The agents' slice (sova.slice) below the server's side in CPU weight, and the user's optional ceiling on it (server/agent-cpu.ts).
void applyAgentCpuAtStart();
// An archived chat's workers stop with it (§app.chat-processes/workers).
onSessionArchived((sessionId) => void stopWorkersOf(sessionId, "its parent was archived").catch(() => {}));
// A scratch session's Delete stops its workers and waits for them before its home goes.
setWorkerStopper(stopWorkersOf);
// Archiving or deleting a chat cancels its wake nudges for good, its workers' too (§chat.wake-nudges/archive).
onSessionArchived(cancelChatWakes);
// An Allow Once nobody used ends with the chat (§app.extensions/edit-refused).
onSessionArchived((id) => editAsks().archived(id));
setReadAgainAsks((id, ask) => declaresAsk(id, ask === "asks.edit" ? "edit" : "ready"));
// Archiving or deleting a chat stops its background jobs and its workers' (§app.background-jobs/stopping);
// stopping a worker stops its own.
onSessionArchived((sessionId) => void stopJobsOf([sessionId, ...workerChatsOf(sessionId)], "archive").then(() => sweepJobs()).catch(() => {}));
onWorkerKilled((chatId) => void stopJobsOf([chatId], "worker").catch(() => {}));
// An owner request follows the chat Start Chat opened for it (§app.project-assistant/request-chat).
wireRequestChats();
attachWebSockets(server);

// Needs you's Later is gone (§app.overseer/attention-digest): the store an earlier version kept its
// choices in is deleted, so none of them keeps anything hidden. A no-op once it is gone.
try {
  rmSync(join(stateRoot(), "needs-you-later.json"), { force: true });
} catch (err) {
  console.warn(`[server] needs-you-later.json not deleted: ${err instanceof Error ? err.message : String(err)}`);
}

// The Overseer's tools call these same routes in-process (no socket, every guard applies).
setOverseerDispatch(internalRequest);
// An offer card's buttons call the same routes in-process (§chat.offers/buttons).
setOffersDispatch(internalRequest);
setCardsDispatch(internalRequest);
startOverseerLoop();
startProjectOverseerLoop();
startScheduleKeeper(internalRequest);
startWakeKeeper();
startJobKeeper();
noteStallHead(SERVER_HEAD);
stallGauge("chat processes", () => chatHandles().length);
// The slice the monitor measures as its "Merge queue checks" group, or none (server/agent-cpu-wiring.ts).
const checksSlice = monitorChecksSlice();
// Samples CPU and memory in the background from startup, open modal or not (§app.resource-monitor/sampling-and-history).
startResourceMonitor({
  checksSlice,
  // The one fact the screens' standing line shows: the agents' CPU hold while a merge queue step runs.
  hold: () => agentCpu().holdFact(),
  logDir: join(stateRoot(), "monitor"),
  held: () => chatHandles().map((c) => ({ path: c.path, sessionId: c.mirror.sessionId, cwd: c.mirror.cwd })),
  titleOf: cachedTitleOf,
  // A background job has left its chat's unit: charged to that chat through its record.
  jobs: () => monitorJobs(wakeOwnerOf),
  fixedOf: (path, fresh) => monitorFixedOf(path, fresh),
});
// Every attached org's workspace repo: its residence statechart commits whatever changed at most hourly, then pushes.
// Messages a crash or kill lost stop counting against their session's limit.
startBudgetRecount();
// The automatic session namer's sweep (off until Settings turns it on), nudged by summary lines.
autoTitleSweep.start();
// Archived chats are indexed and compressed at Archive; this background pass retries what that couldn't do, and does the one-time catch-up.
startArchiveCompression();
onSummaryLineChanged(() => autoTitleSweep.nudge());

// Decisions (Settings → Decisions; both features off by default, and then nothing is ever sent).
// The list's decision overlays are pushed on /ws/watch?feed=sessions (server/session-feed.ts);
// attention signals classify finished turns and long-running workers; session tags tag sessions.
// Sova's event stream (§app/events): asleep until /ws/events has a subscriber. Its observed events
// come from the feed's own list reads, never a read of its own.
const events = startEvents({
  onChatEvent,
  onAttention: onAttentionNotified,
  onCard: onCardNews,
  onLabelled,
  onBranchMarked,
  onCheckEnded,
  holdFeed: () => sessionFeed()?.add(() => {}) ?? null,
  isHosted: (path) => chatHandle(path) !== undefined,
  idOf,
  onChatNews,
  // A worker's or team member's conversation names its parent's top-level chat: its home's id, read from the path,
  // else (an older chat) the worker registry's map, in memory.
  chatOf: (id, path) => {
    const home = homeIdOfPath(path);
    if (home) return home;
    let at = id;
    for (let i = 0; i < 8; i++) {
      const parent = wakeOwnerOf(at)?.parentSessionId;
      if (!parent || parent === at) break;
      at = parent;
    }
    return at;
  },
});
// Change-driven (§app.decisions/push): it compares when a watched input or an in-process store
// changes, an org statechart moves or something the digest lists changes, and pushes the digest
// and the Overseer's state built from its own list.
let feedChanged: (() => void) | null = null;
// §app.session-list/live-watch-scope: the open (a socket on it), held and live-recorded chats'
// folders, plus every folder with a chat active in the last 7 days by the last listing's rows.
const activeSessionFolders = (): Set<string> => {
  const files: string[] = chatHandles().map((c) => c.path);
  for (const r of readLiveRecords({ includeOwn: true })) if (r.sessionFile) files.push(r.sessionFile);
  const byId = indexedSessionPaths();
  for (const id of viewedIds()) {
    const p = byId.get(id);
    if (p) files.push(p);
  }
  return hotFolders({ rows: [], active: files });
};
const liveWatchScope = {
  active: activeSessionFolders,
  // Each chat home's sessions/ (§app.chat-homes/new-chats), under the same scope rule; a home made since the last
  // resync is taken as soon as one of its chats is active.
  folders: homeSessionsDirs,
  accepts: isHomeSessionsDir,
  hot: () => {
    // Nothing listed yet (the first sync, at the feed's start): every folder, as before.
    if (lastListedRows().size === 0) return null;
    const hot = hotFolders({ rows: lastListedRows().values(), active: [] });
    for (const d of activeSessionFolders()) hot.add(d);
    return hot;
  },
};
onOrgChange(() => feedChanged?.());
// The session list's saved copy (§app.session-list/saved-listing): loaded now, saved each minute it changed and at the stop.
void startSavedListing();
configureSessionFeed({
  // After a start, the feed's first run starts from the saved copy's list, with one shared check after it.
  saved: savedListing,
  // Re-reads only the session files the watch named since the last build (with a full sweep).
  list: (opts) => listSessionsTracked(opts).then(events.seeList),
  stamps: listStamps,
  watch: (changed) => {
    feedChanged = changed;
    const tracked = trackSessionFiles();
    // Armed from the start, window or not (watchAlways below): its notes also reach the background passes
    // (server/session-events.ts). The Git-input and queue-view checks push to windows only: they run with the periodic
    // live check, while one listens.
    const listening = (): boolean => (sessionFeed()?.size ?? 0) > 0;
    const offWatch = watchFeedInputs(changed, {
      checks: [checkReadinessInputs, checkQueueViews],
      files: (path) => {
        tracked.note(path);
        noteSessionFile(path);
      },
      live: noteLiveChanged,
      // The clock-driven re-reads (live check, re-sync) only while a window listens; with none, a live record or a
      // session file written is still heard at once.
      periodicWhile: listening,
      scope: liveWatchScope,
    });
    const offAttention = onAttentionNotified(changed);
    return () => {
      feedChanged = null;
      offWatch();
      tracked.stop();
      offAttention();
    };
  },
  after: feedFrames,
  frameKey: feedFrameKey,
  // Rows sockets that name label pairs get those labels (server/session-labels.ts); the rest, the list as is.
  labels: { union: unionPairs, overlay: withLabels, project: projectLabels },
  joinFrames: meshProposalJoinFrames,
});
// The watch stays armed with no window open: a change is heard (a kept list drops, rows are kept), and the background
// passes that read sessions hear it too, so none of them scans the list on a clock.
sessionFeed()?.watchAlways();
onRowsBuilt(noteRowsBuilt);
// A label write is no listing change: the feed compares again, and only label sockets' rows move.
onLabelled(() => sessionFeed()?.nudge());
// The LLM calls in flight, pushed on the same feed (server/llm-inflight.ts): this process's own
// counter, the other processes' live records, and each peer's own count while a browser listens.
configureLlmInflight({
  own: { snapshot: llmSnapshot, subscribe: onLlmChange },
  mesh: {
    // A dial-out pairing has no URL to open a feed to (§mesh/lan): its count isn't shown here.
    // `url` names the peer's entry; the feed opens at its verified address (§mesh/peers).
    peers: () => (meshApi.enabled() ? meshApi.peers().filter((p) => !p.lan).map((p) => ({ id: p.id, url: peerUrl(p) })) : []),
    selfId: () => meshApi.self().id,
    connect: (url) => {
      const peer = meshApi.peers().find((p) => !p.lan && peerUrl(p) === url);
      if (!peer) throw new Error("no such peer");
      return verifiedPeerSocket(peer, (base) => cappedWebSocket(`${base.replace(/^http/, "ws")}/ws/watch?feed=llm`, undefined, { handshakeTimeout: 10_000, maxPayload: 16 * 1024 }));
    },
  },
});
const attentionSignals = new AttentionSignals(attentionSignalsDeps());
attentionSignals.start();
// Labelling each typed message (§app.message-labels/labelling): the same seam and privacy gate, its own switch.
const messageLabeller = new MessageLabeller(messageLabellerDeps());
messageLabeller.start();
// Both read a session again only when something tells of a change (§app.decisions/attention-signals,
// §app.message-labels/labelling): a file the watch named, a row a listing built again, the live records moving.
onSessionEvents({
  file: (path) => {
    attentionSignals.noteFile(path);
    messageLabeller.noteFile(path);
  },
  rows: (rows) => {
    attentionSignals.noteRows(rows);
    messageLabeller.noteRows(rows);
  },
  live: () => attentionSignals.noteLive(),
});
onDecisionSettingsWritten(() => {
  attentionSignals.settingsChanged();
  messageLabeller.settingsChanged();
});
// A decision provider becoming available or changing (a key, a sign-in, a login, the provider settings, written by any
// process) restarts what waited on one: no poll, the providers' files are watched (server/decide-availability.ts).
// A token refresh that leaves the usable providers as they were restarts nothing, unless one is held out by a failure.
const stopProviderWatch = watchDecisionProviders(
  { agentDir: agentRoot(), stateRoot: stateRoot() },
  () => {
    decisionRuntime().chain.resetBreakers();
    attentionSignals.providersChanged();
    messageLabeller.providersChanged();
  },
  { held: () => decisionRuntime().chain.status().providers.some((p) => p.state === "skipped") },
);
onAgentSettled((path) => attentionSignals.turnSettled(path));
onTagsChanged(() => nudgeMarks());
// Merge readiness (§chat.worktrees/readiness) is git and the file; its one follow-up check per
// merge (§app.decisions/merge-followup) goes through the same seam, only with attention signals on.
configureReadiness({
  followUps: new MergeFollowUps(mergeFollowUpDeps()),
  terminal: (s) => terminalSession(s, !!chatHandle(s.path)),
  // What extensions say of finished branches (§app.extensions/ready-ask): lines beside the word, never part of it.
  readyAskers,
  askReady: (t, commit, missing) => void (missing ? readyAsks().askMissing(t, commit, missing) : readyAsks().ask(t, commit)),
  quietNote: (session, text, of) => void readyAsks().tell(session, of, text),
});
// A done mark a stop cut off is finished or undone (§chat.worktrees/ready-to-land).
void settleMarks().catch((err) => console.warn(`[readiness] marks cut off by a stop: ${err instanceof Error ? err.message : String(err)}`));
// What a stop between two records of work kept one of them from being told.
void import("./spec-work/index").then((m) => m.catchUp()).catch((err) => console.warn(`[spec-work] ${err instanceof Error ? err.message : String(err)}`));
// Records of work nobody can come back to go, once what landed meanwhile is on them.
setTimeout(() => {
  // A projects or organizations list that didn't read whole leaves out folders chats can be in.
  if (orgIndexReadsWhole() && registryReadsWhole()) void import("./spec-work/index").then((m) => m.forget()).catch(() => {});
}, 10 * 60_000).unref();

// Register the Claude Code provider now rather than when the user first opens a session, so its
// models are in GET /api/models for the picker straight away (§app.claude-code-provider/always-on).
// Never fatal, with or without a `claude` CLI: the chat runtime's own start (warmChatRuntime).
void warmChatRuntime();

// Keeps the shared usage cache fresh without an open TUI (SOVA_USAGE_POLL=off switches it off).
// Antigravity's plan usage, from agy's own usage command, about every 20 minutes while its switch is on (never otherwise).
const stopAntigravityUsage = startAntigravityUsagePoller();
const usagePoller = startUsagePoller({ busy: usageRefreshBusy, onFetched: invalidateUsageMemo, onCache: recordUsage });
// The usage history also takes the cache as it is at start: a reading taken while this server was
// down still counts (§app.insights/usage-burn).
void readCache().then((cache) => cache && recordUsage(cache), () => {});
// The usage helper child: reads the usage ledger, keeps its rollup, pulls models.dev prices every
// 6 hours and answers every spend query off this loop (§app.insights/usage-ledger).
startSharedUsageHelper();

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) process.exit(1);
  shuttingDown = true;
  noteStallShutdown();
  // Whatever a step below waits on, the process ends.
  setTimeout(() => {
    console.error("[server] shutdown took over 20 s; exiting");
    process.exit(1);
  }, 20_000).unref();
  claudeAccounts.dispose();
  openAiLogin.dispose();
  meshResync.dispose();
  markShutdown();
  // A merge run in flight is voided (rerun from its start at the next start; a landing intent is reconciled then).
  await Promise.race([stopMergeQueue().catch(() => {}), new Promise((r) => setTimeout(r, 5_000))]);
  // Its steps stop with the server (their scopes are bound to it): the agents, which run on, are no longer held back.
  await Promise.race([agentCpu().releaseAgents().catch(() => {}), new Promise((r) => setTimeout(r, 5_000))]);
  // macOS: everything the throttler paused runs again, and nothing is paused after (server/agent-cpu-mac/); a no-op
  // when it never came on.
  if (process.platform === "darwin") macCpu().letGo();
  // Every chat runs in a process of its own and runs on, its reply included
  // (§app.chat-processes/survives-restart). Each chat process is told goodbye and let go of, never stopped.
  detachChatHost();
  usagePoller.stop();
  stopAntigravityUsage();
  // A cleanup pass already running finishes (bounded); none starts.
  await Promise.race([tourSweep.stop(), new Promise((r) => setTimeout(r, 5_000))]);
  // A plateau's held-back last reading is written, so the next start knows how long it lasted.
  try {
    usageHistory().flush();
  } catch (err) {
    console.warn("[usage-history] flush on shutdown failed:", err instanceof Error ? err.message : String(err));
  }
  void stopSharedUsageHelper();
  autoTitleSweep.stop();
  stopProviderWatch();
  // What the list read since the last save, so the next start reads only what changes meanwhile.
  try {
    saveSummariesOnStop();
  } catch (err) {
    console.warn("[sessions] saving the list on shutdown failed:", err instanceof Error ? err.message : String(err));
  }
  stopResourceMonitor();
  // The running jobs were alive until now: a job that ends while Sova is off is dated from here.
  stopJobKeeper();
  meshLinks.stop();
  stopMesh();
  stopTrustedListeners();
  stopLinkReach();
  stopShareRuntime();
  await stopVoice();
  // Every visit with an open share socket is seen now, so the commit below carries it.
  try {
    flushOpenVisits();
  } catch (err) {
    console.warn(`[server] visit flush failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  // After the runtimes' last writes: whatever changed in a workspace repo since its last commit. A chat
  // in its own process may still be writing: the commit takes what is there, the next one the rest.
  await closeAllOrgHosts().catch(() => {});
  await Promise.race([flushWorkspaces(attachedWorkspaces(), "shutdown").catch(() => []), new Promise((r) => setTimeout(r, 10_000))]);
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
