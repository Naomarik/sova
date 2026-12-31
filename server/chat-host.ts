// Where a chat runs (§app/chat-processes): each chat runs in a process of its own (a systemd user
// unit, else a detached session), started and taken back by the supervisor
// (server/chat-runtime/supervisor.ts) and talked to through a RemoteChatHandle. Installed into chat-handle.ts as
// its router (setChatRouter), so ws.ts and every caller of acquireChatHandle/chatHandle/chatHandles
// reach a chat the same way wherever it runs.
import { CHAT_HOME_ENV, CHAT_HOMES_ROOT_ENV, homeOfSessionFile, homesRoot } from "./chat-homes/root";
import { bringBackForChat, needsBringBack } from "./worktree-retire-notes";
import { processEnded } from "./worktree-retire-gate";
import { randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { claudeExecutable } from "../pi-config/extensions/claude-code/claude-executable.ts";
import { producerId, setChildCounts } from "../pi-config/extensions/llm-inflight/tracker.ts";
import { type ChatRuntimeMirror, type ChatRuntimeSettings, DEFAULT_RUNTIME_SETTINGS, type ExitCause, type FrameOf } from "../shared/chat-runtime-wire";
import { chatServerUrl, sovaToken } from "./auth";
import { callerKeys as serverCallerKeys, type CallerKeys } from "./caller-keys";
import {
  acquireChatHandle,
  ArchivedError,
  assertOpenConfig,
  assertNotLive,
  BusyError,
  ConfigError,
  RefusedError,
  type ChatHandle,
  type CloseOpts,
  chatHandle,
  currentLinkOrigin,
  errorOfRefusal,
  fileSnapshot,
  onChatEvent,
  onLinksNotified,
  openKindOf,
  recordConfigFailure,
  adoptSpecial,
  servedToolsForChat,
  servedCoordinatorTools,
  servedDesignSessionTools,
  servedDescriberTools,
  servedHiddenWebTools,
  servedWorkerTools,
  setChatRouter,
  setReviewCaller,
  setWorkerHostSource,
  specialHostOf,
  specialSpecFor,
  takeOpeningChoice,
} from "./chat-handle";
import { type ChatSpecialKind, isNoAnswer, type ServerToolDecl, type SpecialSpec, type WorkerSpec } from "../shared/chat-runtime";
import { answerOpenAsks, type HeldRequests, holdRequests, RemoteChatHandle, type RemoteHooks } from "./chat-handle-remote";
import { workerWeb, type WebOwner } from "./web/offered";
import { awaitFrame, connectLink, LinkRefused, type Link, type LinkEnd } from "./chat-runtime/link";
import { crashSkip } from "./chat-runtime/crash";
import { dropResume, type InflightMarker, markResume, pendingResumes, readInflight, takeInflight } from "./chat-runtime/inflight";
import { codeRoot, currentGeneration, type Generation, generationDir, generationHealth, isGenerationComplete, lastGood, noteGood, startGenerationGc } from "./chat-runtime/generations";
import { linkWaitReady, Rollout } from "./chat-runtime/rollout";
import {
  type ChatDeath,
  type ChatHost,
  type ChatRecord,
  type SupervisorDeps,
  ChatSupervisor,
  chatDriver,
  chatEnv,
  chatUnitPrefix,
  SPEC_CORE_ENV,
  specCoreOf,
  chooseChatHost,
  nextEpoch,
  supervisorConfig,
  sweepOldChildren,
} from "./chat-runtime/supervisor";
import { holderAlive, readLock, releaseLockOf } from "./chat-runtime/writer-lock";
import { chatBun, NO_BUN, NO_BUN_CHATS } from "./chat-runtime/bun";
import { WORKER_PROTO } from "./chat-runtime/worker-port";
import { installDesignHost, onLiveFrame, reattachDesigns } from "./design/batch";
import { queueViewsCheck } from "./design/views";
import { describerThinks, reattachDescribers } from "./design/describe";
import { type WakeOwner, type WorkerProcesses, type WorkerRecord, WorkerRegistry } from "./chat-workers";
import { installCoordinatorRegistry, reattachCoordinators } from "./design/coordinator";
import { WAKE_DIR_ENV, WAKE_WORKER_ENV } from "../pi-config/extensions/subagents/wake-store.ts";
import { chatEndedUntold, wakeDir, wakeDirFor, wakesOn } from "./wake-keeper";
import { jobCardsEnv, jobsEnv } from "./background-jobs";
import { readWorkerNice } from "./process-priority";
import type { Driver } from "./project-services/drivers";
import { sliceUnitWatch, type UnitWatchFactory } from "./project-services/unit-watch";
import { addOwnPid } from "./live";
import { meshLinks } from "./mesh/links";
import { resumeCrashedChat } from "./overseer";
import { setRemoteHosted } from "./resource-monitor";
import { setEditAskChats } from "./edit-ask-live";
import { extensionPasses } from "./extension-pass";
import { setParentChats } from "./session-senders";
import { sessionTokens } from "./session-tokens";
import { subagentSessionRefusal } from "./session-guards";
import { getSessionSummary, idOf, listSessionFiles, sessionPathOfId } from "./sessions-index";
import { isArchived } from "./archived-sessions";
import { macCpu } from "./agent-cpu-mac";
import { CPU_NOTES_ENV } from "./agent-cpu-mac/sessions";
import { agentRoot, stateRoot } from "./state-root";
import { loginContextEnv, withoutLoginContext } from "./claude-login-context";
import { markOwned, ownedWriteReading, recentForeignWriteAgeSec } from "./write-guard";
import { inProjectForSession } from "./skill-descent";
import { olderChatJobOfFile } from "./chat-job";
import { agentCpu } from "./agent-cpu";
import type { AgentCpuHold } from "../shared/agent-cpu";
import { cpuStillUsed, SlowStartError, START_BUDGET_MS, type SlowStartDetail } from "./chat-runtime/start-budget";
import { slowStartText, workerStartFailedText } from "./start-notes";
import { type CallerSources, callerAt, chatFolders, type ReviewWho, workerNamed, workerReviewWho } from "./review-callers";
import { readSpecHistory } from "./spec-history";
import { linkReplies, releaseSeat, saveSnapshot, seatFor, setSessions } from "./spec-work/index";
import { checkChatOf } from "../shared/quiet-chats";
import { WORKTREES } from "./harness/state-kinds";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
/** What an archived chat's close says (its tabs are told `closed`, never this). */
const ARCHIVED_CLOSE = "Session archived; its runtime was closed.";
/** How long a browser's connect waits for the chats a previous server left running to be taken back. */
const READY_WAIT_MS = 10_000;
/** How long opening a chat waits for that take-back: past its own one-minute retries, so a chat whose
    process survived is never started a second time. */
const TAKE_BACK_MAX_MS = 120_000;
/** How long a new chat process may take to answer its first hello, and then to say it is ready: the one start budget
    (§app.chat-processes/supervision). A process that already ended fails at once instead; a slow one is not broken code. */
const BOOT_WAIT_MS = START_BUDGET_MS;
/** The open's own cap: the one deadline usually leaves less for it (the open shares the 60 s budget). */
const OPEN_WAIT_MS = START_BUDGET_MS;
/** A start this slow or slower, launch to open, gets a line in the server's log (§app.chat-processes/boot-log). */
const SLOW_START_MS = 5_000;
/** How long a chat may keep refusing this server's reconnect for holding its previous link (busy-controller):
    past the chat's own drop of a dead link (3 unanswered 10 s pings, shared/chat-runtime-wire.ts). */
const BUSY_REFUSED_MS = 90_000;

const secs = (ms: number) => `${(Math.max(0, ms) / 1000).toFixed(1)} s`;

/** The one thing a start does to the agents' CPU (server/agent-cpu.ts): a head start on its unit while it starts, and
    the usual weight back once it is ready or failed. Injected so tests record it and no unit test reaches systemd. */
export interface StartBoostCpu {
  boostStart(unit: string): Promise<void>;
  endStartBoost(unit: string): Promise<void>;
  /** At a server's start: every adopted chat's unit back to its usual weight. */
  resetStartBoosts(units: readonly string[]): Promise<void>;
  /** The merge queue's hold now, for a slow start's sentence (§app.load-priority/checks); null: no step runs. */
  holdFact?(): AgentCpuHold | null;
}

/** The last step a chat process reported on `link` for `phase` (§app.chat-processes/boot-log), heard
    until `off`: `stuck in <step> for N s`, or `no step reported` (a chat on older code reports none). */
function hearSteps(link: Link, phase: FrameOf<"boot">["phase"]): { stuck(): string; off(): void } {
  let last: { f: FrameOf<"boot">; at: number } | null = null;
  const off = link.on("boot", (f) => {
    if (f.phase === phase) last = { f, at: Date.now() };
  });
  return {
    stuck: () => (last ? `stuck in ${last.f.step} for ${secs(last.f.stepMs + Date.now() - last.at)}` : "no step reported"),
    off,
  };
}

/** How this server runs chat processes, once decided at start (logged in full). */
let host: ChatHost | null = null;

/** The same for GET /api/health, which answers without sign-in: the driver, never a value from the
    environment or a probe's own text. */
export function chatHostHealth(): { driver: ChatHost["driver"] | "starting"; bun?: false; code?: "copy" | "live"; codeWhy?: string } {
  if (!host) return { driver: "starting" };
  return { driver: host.driver, ...(chatBun() ? {} : { bun: false as const }), ...generationHealth() };
}

const log = (line: string) => console.log(`[chat-host] ${line}`);

/** What a worker chat is served (§app.project-services/callers): a worker's or team member's project_verbs; a hidden chat, nothing.
    `web`: its session when it gets Search and Read too (server/web/offered.ts workerWeb), a hidden fork included.
    `review`: what it is to the review tool, from its own record; null for one no record names. */
export function workerServed(worker: { kind: string; flags?: WorkerSpec["flags"]; parent?: WorkerSpec["parent"]; parentSessionId?: string }, path: string, web?: WebOwner | null, review: ReviewWho | null = null): ServerToolDecl[] {
  if (worker.kind === "design-coordinator") {
    const parent = worker.parent?.sessionId ?? worker.parentSessionId;
    return parent ? servedCoordinatorTools(path, parent) : [];
  }
  if (worker.kind === "design") return worker.parent ? servedDesignSessionTools(path, { parent: worker.parent }) : [];
  if (worker.kind === "design-describer") return worker.parent ? servedDescriberTools(path, { parent: worker.parent }) : [];
  if (worker.kind === "worker") return servedWorkerTools(path, worker.flags && worker.parent ? { flags: worker.flags, parent: worker.parent } : undefined, web, review);
  return web ? servedHiddenWebTools(path, web) : [];
}

/** workerServed, with Search and Read decided from its transcripts (server/web/offered.ts workerWeb). */
export async function workerServedNow(worker: Parameters<typeof workerServed>[0] & Partial<Omit<WorkerSpec, "kind">>, path: string, sessionId: string): Promise<ServerToolDecl[]> {
  return workerServed(worker, path, (await workerWeb(worker, path).catch(() => false)) ? { sessionId } : null, workerReviewWho(worker));
}

/** A worker chat a new server takes back gets its tools served again: from its record's whole loadout, since the
    mirror names no parent path (a design session's tools need it); the mirror only for a process no record names. */
export function servedOnTakeBack(record: { spec: WorkerSpec } | undefined, mirrored: Parameters<typeof workerServed>[0], path: string, web?: WebOwner | null): ServerToolDecl[] {
  return workerServed(record?.spec ?? mirrored, path, web, record ? workerReviewWho(record.spec) : null);
}

/** What a test swaps (a fake driver, links over in-memory streams); the server uses the real ones. */
export interface RouterDeps {
  driver?: Driver;
  connect?: typeof connectLink;
  /** The Bun chat processes run on, null on a Node server (the server: chatBun). */
  bun?: () => string | null;
  /** Where the supervisor keeps its records and sockets, and its units' prefix. */
  supervisor?: Pick<SupervisorDeps, "registryDir" | "deathsFile" | "socketPath" | "unitPrefix" | "isChatProcess">;
  /** Where the worker registry keeps its records. */
  workersDir?: () => string;
  /** The one-time sweep of an older server's worker children (the server: sweepOldChildren). */
  sweepChildren?: () => Promise<string[]>;
  /** The code generation chat processes start on (§app.chat-processes/code-generations); none: the checkout. */
  gen?: Generation;
  /** A crashed chat's one resume, a few seconds on (the server: overseer's resumeCrashedChat); `done` once sent or refused. */
  resumeCrashed?: (path: string, since: number, before: (path: string) => Promise<void>, done?: () => void) => void;
  /** Tests only: how long a booting process may take to say ready (40 s), to answer its open (60 s),
      and from when a start is slow enough for the server's log (5 s). */
  bootWaitMs?: number;
  openWaitMs?: number;
  slowStartMs?: number;
  /** Tests only: how long a chat may keep refusing a reconnect for holding this server's previous link (90 s). */
  busyRefusedMs?: number;
  /** Tests only: how long a dropped link is dialed again while its chat's process is up, before the chat stopped answering (30 s). */
  relinkForMs?: number;
  /** Each chat process's key (§app.command-audit/keys); default the server's own. */
  callerKeys?: CallerKeys;
  /** The agents' CPU (a starting unit's head start); default the server's agentCpu(). */
  cpu?: StartBoostCpu;
  /** Tests only: the one start budget's length (the 60 s deadline of spawn, socket and boot together). */
  startBudgetMs?: number;
  /** Tests only: how often (and over how long) a start's processor time is sampled (2 s, over 3 s). */
  cpuSampleMs?: number;
  cpuWindowMs?: number;
}

export class ChatHostRouter {
  private readonly resumeCrashed: NonNullable<RouterDeps["resumeCrashed"]>;
  private readonly remotes = new Map<string, RemoteChatHandle>();
  /** When each handle's link was last dialed again: one that ends within a second waits a second. */
  private readonly relinkedAt = new WeakMap<RemoteChatHandle, number>();
  /** When each handle's current run of busy-controller refusals (its own previous link still held) began. A refusal
      only ever answers a dial, so a link the chat took ends some other way, which ends the run: however slow each
      look at the unit between two dials, the run's clock keeps its start. */
  private readonly busyRefused = new WeakMap<RemoteChatHandle, number>();
  /** Worker chats' session files: their handles are the registry's, never a browser's chat. */
  private readonly workerPaths = new Set<string>();
  /** Every worker, team member and hidden chat (§app.chat-processes/workers). */
  readonly workers: WorkerRegistry;
  /** Session id (the supervisor's chat id) → session file. */
  private readonly paths = new Map<string, string>();
  private readonly starting = new Map<string, Promise<ChatHandle>>();
  /** The code a chat's next process starts on when it is not the current copy (a fallback), by chat id. */
  private readonly codeFor = new Map<string, string>();
  /** The code each chat's process runs (its record's build), by chat id: a failed reload's way back. */
  private readonly builds = new Map<string, string>();
  /** A chat starting again on the code it ran before, after its open on new code failed: that code is
      in use from the forget until its new record is written (never collected in between). */
  private readonly restarting = new Map<string, string>();
  private readonly settings: ChatRuntimeSettings;
  private readonly sup: ChatSupervisor;
  private readonly rollout: Rollout<Link>;
  private readyP: Promise<void> = Promise.resolve();
  /** Each chat a previous server left running, by session file: its take-back (known once the
      supervisor has adopted them). */
  private takingBack: Promise<Map<string, Promise<void>>> = Promise.resolve(new Map());
  /** The supervisor found every chat a previous server left running (false while it looks, or when that failed). */
  private found = false;
  private readonly connect: typeof connectLink;
  private readonly bun: () => string | null;
  private readonly sweepChildren: (() => Promise<string[]>) | undefined;
  private readonly gen: Generation | undefined;
  private readonly cpu: StartBoostCpu;
  private readonly startBudgetMs: number;
  private readonly cpuSampleMs: number;
  private readonly cpuWindowMs: number;
  private readonly bootWaitMs: number;
  private readonly openWaitMs: number;
  private readonly slowStartMs: number;
  private readonly busyRefusedMs: number;
  private readonly relinkForMs: number;
  private readonly callerKeys: CallerKeys;
  /** Unused code generations collected (after the take-back, hourly, after a run of reloads). */
  private gc: { collect: () => Promise<void>; stop: () => void } | null = null;

  constructor(
    private readonly epoch: number,
    private readonly build: string,
    deps: RouterDeps = {},
  ) {
    const cfg = supervisorConfig();
    this.connect = deps.connect ?? connectLink;
    this.bun = deps.bun ?? chatBun;
    this.sweepChildren = deps.sweepChildren;
    this.gen = deps.gen;
    this.bootWaitMs = deps.bootWaitMs ?? BOOT_WAIT_MS;
    this.openWaitMs = deps.openWaitMs ?? OPEN_WAIT_MS;
    this.slowStartMs = deps.slowStartMs ?? SLOW_START_MS;
    this.busyRefusedMs = deps.busyRefusedMs ?? BUSY_REFUSED_MS;
    this.relinkForMs = deps.relinkForMs ?? 30_000;
    this.resumeCrashed = deps.resumeCrashed ?? resumeCrashedChat;
    this.callerKeys = deps.callerKeys ?? serverCallerKeys;
    this.cpu = deps.cpu ?? agentCpu();
    this.startBudgetMs = deps.startBudgetMs ?? START_BUDGET_MS;
    this.cpuSampleMs = deps.cpuSampleMs ?? 2_000;
    this.cpuWindowMs = deps.cpuWindowMs ?? 3_000;
    // A key names its chat only while the supervisor tracks that chat on that unit: every end of a process untracks it.
    this.callerKeys.setLiveness((chatId, unit) => this.sup.list().some((r) => r.chatId === chatId && r.unit === unit));
    // A mode tool's pass is made for the chat that asks on its own link, and names it only while that same process runs.
    // The start tells two processes on one unit apart: a chat started again takes the name its last one had.
    const processOf = (r: ChatRecord) => `${r.unit} ${r.startedAt}`;
    extensionPasses.register({
      running: (chatId, process) => this.sup.list().some((r) => r.chatId === chatId && processOf(r) === process),
      chatAt: (path) => {
        const r = this.sup.list().find((x) => x.sessionPath === path);
        return r && { chat: r.chatId, process: processOf(r) };
      },
    });
    // A session a worker's script makes belongs to whoever started the chat at the top of its chain.
    setParentChats((chatId) => this.workers?.record(chatId)?.parent.sessionId);
    setEditAskChats({
      parentOf: (id) => this.workers?.record(id)?.parent.sessionId,
      helpersOf: (id) => {
        const members = workerMembersOf(id);
        const open = new Map<string, string>();
        // Parents come before their own helpers.
        for (const w of members) open.set(w.sid, open.get(w.parent) ?? w.workerId);
        return members.flatMap((w) => (w.kind === "worker" ? [{ id: w.sid, path: w.path, name: w.workerId, open: open.get(w.sid)! }] : []));
      },
      // By its number in that chat: its session is published a moment after its name.
      nameOf: (id) => {
        const at = this.workers?.record(id)?.parent;
        return at && this.handleOf(at.sessionId)?.mirror.monitor.workers.find((w) => w.id === at.workerId)?.name;
      },
      processOf: (id) => {
        const rec = this.sup.record(id);
        return rec ? `${rec.unit} ${rec.startedAt}` : this.found ? null : undefined;
      },
      push: () => {
        for (const h of this.remotes.values()) if (!h.closed) h.pushEditsAsked();
      },
    });
    // Who uses the review tool, from the supervisor's and the worker registry's own records (server/review-callers.ts).
    const callers: CallerSources = {
      sessionAt: (path) => this.sup.list().find((r) => r.sessionPath === path)?.chatId,
      isWorker: (path) => this.workerPaths.has(path) || !!this.remotes.get(path)?.mirror.worker,
      worker: (id) => this.workers.record(id),
      chat: (path) => {
        const m = this.remotes.get(path)?.mirror;
        return m && { sessionId: m.sessionId, cwd: m.cwd, specOn: m.mode.minorModes.includes("spec"), check: !!checkChatOf(m.profile?.profile) };
      },
      folders: async (path) => {
        const { ctx } = await fileSnapshot(path, { sessionId: "" });
        return chatFolders(ctx.cwd, ctx.state().latest(WORKTREES)?.data);
      },
      workerName: (parent, id) => this.handleOf(parent)?.mirror.monitor.workers.find((w) => w.id === id)?.name,
    };
    setReviewCaller((path, call, o) => callerAt(path, call, callers, o));
    setSessions({
      working: (id) => {
        const m = this.handleOf(id)?.mirror;
        return !!m && !m.closed && (m.running || m.starting || m.compacting);
      },
      // Only a chat seen to be gone: a listing that finds nothing at all says nothing about one chat.
      gone: async (id) => isArchived(id) || ((await sessionPathOfId(id)) === undefined && (await listSessionFiles()).length > 0),
      workerOf: (chat, who) => workerNamed(chat, who, this.workers.recordsOf(chat), (id) => callers.workerName(chat, id)),
    });
    // When a chat with Spec on ends its turn (one with none answers a refusal): what its drafts hold is saved, whatever
    // changed them, and a mark, or questions put to the user with cards off, is tied to the reply it came in.
    onChatEvent((e) => {
      if (e.type !== "settled" || callers.isWorker(e.chatId) || !callers.chat(e.chatId)?.specOn) return;
      const failed = (what: string) => (err: unknown) => log(`${e.chatId}: ${what} at the turn's end (${err instanceof Error ? err.message : String(err)})`);
      void callerAt(e.chatId, undefined, callers)
        .then(async (c) => {
          if ("refused" in c) return;
          const { ctx } = await fileSnapshot(e.chatId, { sessionId: "" }), branch = ctx.branch();
          const reply = branch.slice(branch.map((h) => h.kind).lastIndexOf("user") + 1).filter((h) => h.kind === "assistant" && h.blocks.some((b) => b.type === "text" && b.text.trim())).at(-1);
          // What the chat's own record says it changed: a draft whose list names other chats only is kept for it too.
          await saveSnapshot(c, "turn-end", readSpecHistory(ctx.state()).map(({ root, draft, at }) => ({ root, draft, at }))).catch(failed("its drafts were not saved"));
          if (reply?.id) await linkReplies(c.session, reply.id);
        })
        .catch(failed("its reply was not tied to what it marked or asked"));
    });
    // Every process starts on the generation's copy, the checkout when there is none: a new chat, a
    // reopen, a reload's replacement, a worker. One already running keeps its own.
    const currentCode = deps.gen?.dir ?? REPO;
    this.settings = { ...DEFAULT_RUNTIME_SETTINGS, idleStopMin: cfg.idleMs / 60_000 };
    // A worker chat's process gets its loadout's environment and agent dir, the server's state root
    // for its bookkeeping, the server's own Bun, and the worker niceness.
    const launch: SupervisorDeps["launch"] = (c) => {
      const w = this.workers?.record(c.chatId);
      const id = this.codeFor.get(c.chatId) ?? build;
      const code = id === build ? currentCode : generationDir(id);
      const bun = this.bun() ?? process.execPath;
      const serverUrl = chatServerUrl();
      return {
        argv: [bun, join(code, "server", "chat-runtime", "main.ts")],
        workdir: code,
        env: chatEnv({
          serverEnv: process.env,
          bun,
          claude: claudePath(),
          home: homedir(),
          agentDir: w?.spec.agentDir ?? agentRoot(),
          extra: {
            ...withoutLoginContext(w?.spec.env),
            SOVA_CHAT_STATE_ROOT: stateRoot(),
            [CHAT_HOMES_ROOT_ENV]: homesRoot(),
            ...(homeOfSessionFile(c.sessionPath) ? { [CHAT_HOME_ENV]: homeOfSessionFile(c.sessionPath)! } : {}),
            ...(wakesOn() ? { [WAKE_DIR_ENV]: wakeDirFor(c.chatId) } : {}),
            ...(w?.kind === "worker" ? { [WAKE_WORKER_ENV]: "1" } : {}),
            // A chat in a systemd unit keeps what its commands leave running (§app.background-jobs/where).
            ...jobsEnv(host?.driver),
            ...jobCardsEnv(w?.spec, jobsEnv(host?.driver)),
            // macOS with the agents' CPU limit on at its launch: its commands note their sessions (sessions.ts).
            ...(process.platform === "darwin" && macCpu().cores() !== null ? { [CPU_NOTES_ENV]: "1" } : {}),
            SOVA_CHAT_SOCK: c.sock,
            SOVA_CHAT_PATH: c.sessionPath,
            SOVA_CHAT_ID: c.chatId,
            SOVA_CHAT_UNIT: c.unit,
            SOVA_CHAT_BUILD: id,
            SOVA_CHAT_LIVE_ROOT: REPO,
            SOVA_CHAT_COPIES_ROOT: codeRoot(),
            // The spec tools of the copy it runs on (spec-mode.md's `$core` line reads it first); a worker on its
            // worktree's own .agent keeps that tree's tools, through its agent dir.
            ...(w?.spec.agentDir ? {} : { [SPEC_CORE_ENV]: specCoreOf(code) }),
            // The project's Claude login for a chat in its folder, and the logins saved for other work
            // (§app.claude-logins/project-login); none on a host with no assignment.
            // Once login reservations are set up, who started it (for a worker, the chat at the top of its chain), the
            // last good record, and for a worker on its worktree's own .agent where the server's is (§app.claude-logins/reserved-chats).
            ...loginContextEnv(c.cwd, c.chatId, (id) => this.workers?.record(id)?.parent.sessionId, w?.spec.agentDir),
            // Its own server, whatever port that is; a server started from this chat's tools hands its chats its own.
            ...(serverUrl ? { SOVA_URL: serverUrl } : {}),
            // After the worker spec's env: a loadout never chooses its key.
            SOVA_CALLER_KEY: this.callerKeys.issue(c.chatId, c.unit),
          },
        }),
        build: id,
        ...(w?.spec.lowered ? { nice: readWorkerNice() } : {}),
      };
    };
    const common = {
      epoch,
      idleMs: cfg.idleMs,
      claudeIdleMax: cfg.claudeIdleMax,
      launch,
      onDeath: (d: ChatDeath) => this.died(d),
      onBootFailed: (id: string, d: ChatDeath) => {
        if (this.workers.has(id)) {
          log(`worker chat ${id}: its process did not start (${d.detail ?? d.cause})`);
          return;
        }
        log(`${id}: did not start (${d.detail ?? d.cause})`);
        this.forget(d.sessionPath);
      },
      onStopped: (id, cause) => {
        const path = this.paths.get(id);
        if (path) this.forget(path, cause);
      },
      drain: (id, reason) => this.handleOf(id)?.drain(reason) ?? Promise.resolve({ ok: false }),
      reapClaude: (id) => this.handleOf(id)?.releaseIdleModelChild() ?? Promise.resolve("none" as const),
      lockHeld: (path: string) => {
        const l = readLock(path);
        return !!l && holderAlive(l);
      },
      ownPid: addOwnPid,
    } satisfies Omit<SupervisorDeps, "driver">;
    // The units' supervisor first: it takes over the pids claimed at start (claimRecordedChats).
    // Its watch runs on the chat units' events, told by the chats' slice's cgroup folder (systemd on Linux).
    const unitWatch: UnitWatchFactory | undefined = deps.driver ? undefined : (h) => sliceUnitWatch({ slice: cfg.slice, prefix: chatUnitPrefix() }, h);
    this.sup = new ChatSupervisor({ ...common, driver: deps.driver ?? chatDriver({ ...cfg, driver: host?.driver ?? cfg.driver }), ...(unitWatch ? { unitWatch } : {}), ...deps.supervisor });
    const procs: WorkerProcesses = {
      start: (rec) => this.startWorker(rec),
      stop: (rec) => this.stopWorker(rec),
    };
    this.workers = new WorkerRegistry(procs, {
      ...(deps.workersDir ? { dir: deps.workersDir } : {}),
      review: {
        specOn: (path) => callers.chat(path)?.specOn === true,
        seat: async (parent, r) => {
          const chat = await callerAt(parent.path, undefined, callers);
          return "refused" in chat ? chat : seatFor(chat, r);
        },
        release: releaseSeat,
      },
    });
    installCoordinatorRegistry({
      workers: (parent) => this.workers.bind(parent),
      status: (chatId) => this.workerStatus(chatId),
    });
    installDesignHost({
      workers: (parent) => this.workers.bind(parent),
      owner: (chatId) => {
        const r = this.workers.record(chatId);
        return r ? { parent: { sessionId: r.parent.sessionId, path: r.parent.path }, workerId: r.parent.workerId } : undefined;
      },
      checkViews: (parent, label, version) => void queueViewsCheck(parent, label, version),
    });
    this.rollout = new Rollout<Link>({
      supervisor: this.sup,
      // A reload's replacement gets the same head start as any start, and its usual weight back once its hello says
      // ready or its boot failed (§app.load-priority/start).
      waitReady: async (rep, timeoutMs) => {
        void this.cpu.boostStart(rep.unit);
        try {
          return await linkWaitReady({ epoch, build, settings: this.settings })(rep, timeoutMs);
        } finally {
          void this.cpu.endStartBoost(rep.unit);
        }
      },
      codeId: () => build,
      collect: () => this.gc?.collect() ?? Promise.resolve(),
      drain: (id) => {
        return this.handleOf(id)?.drain("reload") ?? Promise.resolve({ ok: false });
      },
      open: async (id, rep, link) => {
        if (!link) throw new Error("no link to the replacement");
        const before = this.remotes.get(rep.sessionPath);
        const mirror = await this.openOn(link, rep.sessionPath, id, false, before ? kindOfMirror(before.mirror) : null, undefined, this.workers.record(id)?.spec);
        const h = this.remotes.get(rep.sessionPath);
        if (h) h.repoint(link, { unit: rep.unit, pid: rep.pid ?? 0 }, mirror);
        else this.adoptHandle(rep, link, mirror);
        if (rep.build) this.builds.set(id, rep.build);
        this.good(rep);
      },
      setCode: (id, state, detail) => this.handleOf(id)?.pushCode(state, detail),
      onReloadOpenFailed: (id, path, reason) => {
        if (this.workers.has(id)) {
          // A worker never runs in the server: it waits, and its next instruction starts it again.
          log(`worker chat ${path}: ${reason}`);
          this.forget(path);
          this.workers.onExit(id, "closed");
          return;
        }
        // Its old process is gone: it starts again at once on the code it ran before, showing why.
        const before = this.builds.get(id);
        this.forget(path);
        log(`${path}: ${reason}; it starts again on ${before ?? "the code it ran before"}`);
        if (before) this.restarting.set(id, before);
        void this.startOnce(path, true, { code: before, why: reason })
          .catch((err) => log(`${path}: it did not start again (${err instanceof Error ? err.message : String(err)})`))
          .finally(() => this.restarting.delete(id));
      },
    });
    onLinksNotified((ids) => {
      for (const h of this.remotes.values()) h.pushLinksChanged(ids);
    });
  }

  private handleOf(sessionId: string): RemoteChatHandle | undefined {
    const path = this.paths.get(sessionId);
    return path ? this.remotes.get(path) : undefined;
  }

  /** Done with this chat's process: its panes still here reconnect quietly (the chat reopens on demand),
      except after an idle stop: they are told the chat closed, and keep what they show without
      reconnecting until they need it (§chat.transcript/instant-open). */
  private forget(path: string, cause?: ExitCause): void {
    const h = this.remotes.get(path);
    // An archive's own exit can come before its close finishes: its panes are told `closed` either way.
    if (cause === "idle" || h?.closingQuietly) h?.closePanesQuietly(cause === "idle" ? "idle" : "archived");
    // Panes told `closed` are gone from the handle already: this ends its calls only.
    h?.endPanes("Reconnecting. Your draft is kept.", "reloaded");
    if (h) {
      this.paths.delete(h.mirror.sessionId);
      this.workers.parentUnlinked(h);
      // Its model calls are no longer counted here; its tokens stay in this server's ring until they age out,
      // and on its board row too (§app.insights/session-token-rate).
      setChildCounts(llmKey(h.mirror.sessionId), undefined);
      sessionTokens().release(h.mirror.sessionId);
    }
    this.remotes.delete(path);
    setRemoteHosted(path, null);
  }

  /** An ordinary chat (not special, not a worker, its loadout reported) before its first message: its next message is re-checked. */
  private firstCheckDue(h: RemoteChatHandle): boolean {
    const m = h.mirror;
    return !!m.pristine && !m.special && !!m.loadout && !this.workerPaths.has(h.path);
  }

  private readonly hooks: RemoteHooks = {
    // A chat's retired folder comes back before a message reaches it (§chat.worktrees/retirement), and a new chat's
    // first message is checked against its folder's decisions, rebuilt first when they changed (§chat.context-approval/at-once).
    needsBeforeMessage: (h) => needsBringBack(h.mirror) || this.firstCheckDue(h),
    beforeMessage: async (h) => {
      if (needsBringBack(h.mirror)) await bringBackForChat(h);
      if (this.firstCheckDue(h)) await (await import("./session-setup")).recheckBeforeFirst(h);
    },
    state: (h) => {
      const m = h.mirror;
      const sup = this.sup;
      // Quiet is enough: an open tab doesn't keep a chat running (§app.chat-processes/idle-stop).
      sup.noteIdle(m.sessionId, m.quiet.quiet, m.quiet.since);
      sup.noteClaude(m.sessionId, m.claude);
      const w = this.workerPaths.has(h.path) ? this.workers.record(m.sessionId) : undefined;
      setRemoteHosted(h.path, {
        sessionId: m.sessionId,
        cwd: m.cwd,
        ...(m.monitor.title ? { title: m.monitor.title } : {}),
        workers: m.monitor.workers,
        toolsRunning: m.monitor.toolsRunning,
        lastToolEnd: m.monitor.lastToolEnd,
        pid: h.at.pid,
        ...(m.model?.provider ? { provider: m.model.provider } : {}),
        ...(w ? { worker: { parentPath: w.parent.path, parentSessionId: w.parent.sessionId, workerId: w.parent.workerId } } : {}),
      });
      if (w) this.workers.onState(h);
      // Every chat process's model calls, counted once here (§6 of the stage-4 design): its producer is
      // then folded, so its live record (an ordinary chat's) is never summed again. Never this
      // process's own counts (a chat host in this process, as in tests): they would count themselves.
      if (m.llm && m.llm.producer !== producerId()) {
        setChildCounts(llmKey(m.sessionId), m.llm);
        // The same report, kept per session for its board row; a reload's new producer adds to it.
        // A worker whose record isn't known (yet) lands on no row rather than on the wrong one.
        const special = kindOfMirror(m);
        const hidden = (!!special && special !== "powers") || (!w && !!m.worker);
        sessionTokens().note(w ? { sessionId: m.sessionId, parent: w.parent.sessionId, hidden } : { sessionId: m.sessionId, hidden }, m.llm);
      }
    },
    exit: (h, cause) => {
      processEnded("chat");
      const id = h.mirror.sessionId;
      this.sup.expectExit(id, cause);
      // A reload's replacement takes the handle over (rollout's open); anything else is done.
      if (cause !== "reload") this.forget(h.path, cause);
      if (this.workers.has(id)) this.workers.onExit(id, cause);
    },
    linkEnd: (h, end) => {
      this.workers.parentUnlinked(h);
      void this.linkEnded(h, end);
    },
    reload: (h, auto) => {
      void this.rollout.request(h.mirror.sessionId, { auto }).catch((err) => log(`reload of ${h.path} failed: ${err instanceof Error ? err.message : String(err)}`));
    },
    linkLive: (id) => meshLinks.inLiveLink(id),
    feed: (h, f) => this.workers.onFeed(h, f),
    designLive: (h, f) => {
      if (f.thinking && describerThinks(h.mirror.sessionId)) return;
      onLiveFrame(h.mirror.sessionId, f);
    },
    worker: (h, f) => this.workers.serve(h, f),
  };

  /** A link ended without the chat saying it exits: reconnect while its unit is up, else it is the
      supervisor's to report (one death reporter, onDeath). */
  private async linkEnded(h: RemoteChatHandle, end: LinkEnd): Promise<void> {
    // A reload's old process: its replacement takes the handle over (the rollout's open).
    if (h.closed || h.reloading || this.remotes.get(h.path) !== h) return;
    const id = h.mirror.sessionId;
    const sup = this.sup;
    // A busy controller is this server's own epoch: the chat still holds this server's old link, which it drops
    // after its pings go unanswered. Dialed again (about once a second) until it lets go; a run of such refusals
    // past busyRefusedMs (90 s) is a chat that stopped answering. A stale epoch is another server's: it controls the chat.
    if (end.reason === "refused" && end.refusal.reason === "busy-controller") {
      const now = Date.now();
      const since = this.busyRefused.get(h) ?? now;
      this.busyRefused.set(h, since);
      if (since === now) log(`${h.path}: the chat still holds this server's previous link; dialing it again until it lets go`);
      if (now - since >= this.busyRefusedMs) {
        this.busyRefused.delete(h);
        await sup.lost(id, "it kept refusing this server's reconnect").catch(() => {});
        return;
      }
    } else if (end.reason === "refused") {
      log(`${h.path}: another server controls this chat now`);
      this.forget(h.path);
      return;
    } else this.busyRefused.delete(h);
    // A link that keeps ending at once never spins connect → repoint → end.
    if (Date.now() - (this.relinkedAt.get(h) ?? 0) < 1_000) await new Promise((r) => setTimeout(r, 1_000));
    const until = Date.now() + this.relinkForMs;
    while (Date.now() < until && this.remotes.get(h.path) === h) {
      // A check that can't be read (the driver failing) says nothing either way: dialed again, as for a chat still up.
      const state = await sup.check(id).catch(() => null);
      if (state === null) {
        await new Promise((r) => setTimeout(r, 1_000));
        continue;
      }
      if (state !== "up") return;
      const rec = sup.record(id);
      if (!rec) return;
      try {
        const { link } = await this.connect(rec.sock, { epoch: this.epoch, build: this.build, settings: this.settings, since: h.lastSeq });
        h.repoint(link, { unit: rec.unit, pid: rec.pid ?? h.at.pid });
        this.relinkedAt.set(h, Date.now());
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 1_000));
      }
    }
    if (this.remotes.get(h.path) === h) await sup.lost(id, "it stopped answering").catch(() => {});
  }

  /** Send `open` on `link` and wait for its answer: the mirror, or its refusal thrown. What the chat asks
      while it opens that needs no handle (its MCP list) is answered meanwhile: no handle listens yet, and
      its open waits on the answer. Stopped before a handle takes the link. */
  private async openOn(link: Link, path: string, sessionId: string, force: boolean, kind: OpenKind = null, built?: SpecialSpec, worker?: WorkerSpec, withinMs = this.openWaitMs): Promise<ChatRuntimeMirror> {
    const stop = answerOpenAsks(link, path);
    try {
      return await this.sendOpen(link, path, sessionId, force, kind, built, worker, withinMs);
    } finally {
      stop();
    }
  }

  private async sendOpen(link: Link, path: string, sessionId: string, force: boolean, kind: OpenKind, built?: SpecialSpec, worker?: WorkerSpec, withinMs = this.openWaitMs): Promise<ChatRuntimeMirror> {
    const id = randomUUID();
    if (worker) {
      // A worker chat opens as its loadout says, served only project_verbs (a worker or team member, never a hidden chat).
      // Whether its folder is a project's, read now: a worker's process has no engines to ask (server/skill-descent.ts).
      const inProject = await inProjectForSession(path, worker.cwd);
      const answer = this.awaitOpened(link, id, sessionId, withinMs);
      const served = await workerServedNow(worker, path, sessionId);
      link.send({ t: "open", id, path, force, link: null, served, worker, inProject });
      const f: FrameOf<"opened"> = await answer;
      if (f.ok) return f.mirror;
      if (f.refusal) throw errorOfRefusal(f.refusal);
      throw new Error(f.error?.message ?? "The worker chat did not open in its process.");
    }
    // A special chat's loadout is the server's word on it at each open (its refusal: no open); a
    // start built it already, before its process was spawned.
    const special: SpecialSpec | undefined = built ?? (kind && kind !== "powers" ? await specialSpecFor(kind, path) : undefined);
    const answer = this.awaitOpened(link, id, sessionId, withinMs);
    const origin = currentLinkOrigin();
    const opening = takeOpeningChoice(path);
    const served = await servedToolsForChat(path, sessionId, () => this.remotes.get(path)?.mirror.monitor.title, kind);
    // An ordinary chat's project skill defaults, read now: the chat's build can't ask the server mid-open.
    const folderRule = special ? null : await (await import("./projects/folder-rule")).folderRuleForSession(path);
    // Whether its folder is a project's, for every kind (a special chat in its own folder): its process has no engines to ask.
    const inProject = await inProjectForSession(path, special?.cwd ?? null);
    // Sova's own from before a chat's file said so (its Setup chat, a verb playbook's run…): its process has no records to ask.
    const sovaJob = special ? null : await olderChatJobOfFile(path, sessionId);
    link.send({ t: "open", id, path, force, ...(opening ? { opening } : {}), link: origin ? { origin, token: sovaToken() } : null, served, ...(special ? { special } : {}), ...(folderRule ? { folderRule } : {}), inProject, ...(sovaJob ? { sovaJob: true as const } : {}) });
    const f: FrameOf<"opened"> = await answer;
    if (f.ok) return f.mirror;
    if (f.refusal) throw errorOfRefusal(f.refusal);
    throw new Error(f.error?.message ?? "The chat did not open in its process.");
  }

  /** The answer to open `id`, waited for from before the open is sent. One that doesn't come is logged
      with the step the chat's open was in (§app.chat-processes/boot-log); the error is unchanged. */
  private async awaitOpened(link: Link, id: string, sessionId: string, withinMs = this.openWaitMs): Promise<FrameOf<"opened">> {
    const steps = hearSteps(link, "opening");
    const t0 = Date.now();
    try {
      return await awaitFrame(link, "opened", withinMs, (f) => f.id === id);
    } catch (err) {
      log(`${sessionId}: its open got no answer after ${secs(Date.now() - t0)} (${err instanceof Error ? err.message : String(err)}): ${steps.stuck()}`);
      throw err;
    } finally {
      steps.off();
    }
  }

  private adoptHandle(rec: ChatRecord, link: Link, mirror: ChatRuntimeMirror, held?: HeldRequests): RemoteChatHandle {
    const h = new RemoteChatHandle(rec.sessionPath, rec.sessionPath, { unit: rec.unit, pid: rec.pid ?? 0 }, link, mirror, this.epoch, this.hooks, held);
    this.remotes.set(rec.sessionPath, h);
    this.paths.set(rec.chatId, rec.sessionPath);
    if (rec.build) this.builds.set(rec.chatId, rec.build);
    this.hooks.state?.(h);
    return h;
  }

  /** A special chat's composer as its kind says it is now (`push special`). */
  private pushSpecial(h: RemoteChatHandle): void {
    const kind = kindOfMirror(h.mirror);
    if (!kind || kind === "powers") return;
    h.pushComposerClosed(specialHostOf(kind)?.composerClosed?.(h.path) ?? null);
  }

  /** Every special chat this server runs in a process: its composer as its kind says it is now. */
  composersChanged(): void {
    for (const h of this.remotes.values()) if (!h.closed) this.pushSpecial(h);
  }

  /** A chat process booted and opened its chat on its code: that copy is the last known good one. */
  private good(rec: ChatRecord): void {
    if (this.gen && !this.gen.live) noteGood(rec.build ?? this.build);
  }

  /** The code every chat and worker process still runs (never collected). */
  buildsInUse(): string[] {
    return [...this.sup.list().flatMap((r) => (r.build ? [r.build] : [])), ...this.restarting.values()];
  }

  /** Take back what a previous server left running (before any chat socket is served). */
  start(): void {
    let found!: (m: Map<string, Promise<void>>) => void;
    this.takingBack = new Promise((r) => (found = r));
    this.readyP = (async () => {
      // Workers an older server ran as its own children (before every worker had a process of its own).
      for (const unit of await (this.sweepChildren ?? sweepOldChildren)()) log(`${unit}: an older server's worker child; stopped`);
      const { adopted } = await this.sup.adopt();
      this.found = true;
      // Beside agentCpu().applyAtStart()'s lift("at start"): a server that stopped mid-start leaves no unit ahead.
      void this.cpu.resetStartBoosts(adopted.map((rec) => rec.unit));
      const each = new Map(adopted.map((rec) => [rec.sessionPath, this.takeBack(rec)] as const));
      found(each);
      await Promise.all(each.values());
      this.workers.settleBoot();
      reattachDesigns();
      reattachDescribers();
      reattachCoordinators();
      // Resumes the last server had not sent when it stopped: a chat it took back runs on (its marker is a live run's).
      const back = new Set(adopted.map((rec) => rec.chatId));
      for (const { sessionId, marker } of pendingResumes()) if (!back.has(sessionId) && !this.workers.has(sessionId)) this.resume(sessionId, marker);
      return true;
    })()
      .catch((err) => (log(`taking chats back failed: ${err instanceof Error ? err.message : String(err)}`), false))
      .then((tookBack) => {
        // Whatever the take-back did: no open waits on it any more, and deaths are watched. Copies no
        // chat runs any more go only after a whole take-back: one that failed may not know a
        // surviving chat, and so not its copy.
        found(new Map());
        this.sup.watch(2_000);
        // The keys of chats this start did not take back, only after a whole take-back (a failed one may not know a survivor).
        if (tookBack)
          try {
            this.callerKeys.prune();
          } catch (err) {
            log(`caller keys: the prune failed (${err instanceof Error ? err.message : String(err)})`);
          }
        if (this.gen && tookBack) this.gc = startGenerationGc(() => this.buildsInUse());
        else if (this.gen) log("unused code is not collected this server life: the take-back failed");
      });
  }

  private async takeBack(rec: ChatRecord): Promise<void> {
    const until = Date.now() + 60_000;
    for (let first = true; Date.now() < until; first = false) {
      if (!first) await new Promise((r) => setTimeout(r, 5_000));
      let tried: Link | null = null;
      try {
        const { link } = await this.connect(rec.sock, { epoch: this.epoch, build: this.build, settings: this.settings, since: null, retryForMs: first ? 5_000 : 0 });
        tried = link;
        // The calls it queued while no server was there come at once, before its state: kept for the handle.
        const held = holdRequests(link);
        const state = await awaitFrame(link, "state", 5_000);
        // A worker chat is the registry's: only a worker's or team member's project_verbs runs here again.
        if (state.mirror.worker) {
          // Search and Read run here again for a worker that declared them at its open (its transcript says so).
          const spec = this.workers.record(rec.chatId)?.spec ?? state.mirror.worker;
          const web = (await workerWeb(spec, rec.sessionPath).catch(() => false)) ? { sessionId: state.mirror.sessionId } : null;
          servedOnTakeBack(this.workers.record(rec.chatId), state.mirror.worker, rec.sessionPath, web);
          this.workerPaths.add(rec.sessionPath);
          const h = this.adoptHandle(rec, link, state.mirror, held);
          if (!this.workers.adopt(h)) log(`${rec.chatId}: a worker chat no worker record names`);
          return;
        }
        // Its server-hosted tools run here now, as for a chat this server opened (the same specs: the
        // chat declared them at its open).
        const kind = kindOfMirror(state.mirror);
        await servedToolsForChat(rec.sessionPath, state.mirror.sessionId, () => this.remotes.get(rec.sessionPath)?.mirror.monitor.title, kind);
        if (kind && kind !== "powers") await adoptSpecial(kind, rec.sessionPath);
        const h = this.adoptHandle(rec, link, state.mirror, held);
        this.pushSpecial(h);
        // An archived chat a previous server left running (§chat.transcript/instant-open, "An archived
        // chat"): closed quietly, so nothing reopens it and its tabs keep what they show.
        if ((!kind || kind === "powers") && isArchived(state.mirror.sessionId)) {
          log(`${rec.chatId}: archived, taken back running; closing it`);
          await this.close(rec.sessionPath, ARCHIVED_CLOSE, { quiet: "archived" });
        }
        return;
      } catch {
        // its unit is up but it did not answer yet: again in 5 s, for a minute. A link left open would
        // stay its controller and make every retry a busy one.
        tried?.close();
      }
    }
    await this.sup.lost(rec.chatId, "it did not answer this server").catch(() => {});
  }

  /** Whether the chats a previous server left running were found, once that is done: a caller key names its chat from then on. */
  async known(): Promise<boolean> {
    await this.takingBack;
    return this.found;
  }
  ready(): Promise<void> {
    return Promise.race([this.readyP, new Promise<void>((r) => setTimeout(r, READY_WAIT_MS))]);
  }
  /** The take-back itself (each chat has a minute to answer), bounded only against a hang: of every
      chat, or with `path` of that chat's only (none when no process of it was left running). */
  private async takenBack(path?: string): Promise<void> {
    const hang = new Promise<void>((r) => setTimeout(r, TAKE_BACK_MAX_MS).unref?.());
    if (path === undefined) return Promise.race([this.readyP, hang]);
    const each = await Promise.race([this.takingBack, hang.then(() => null)]);
    const mine = each?.get(path);
    if (mine) await Promise.race([mine, hang]);
  }
  /** The take-back of this path's chat, if one of it was left running (bounded). */
  settled(path: string): Promise<void> {
    return this.takenBack(path);
  }
  /** A worker chat's state for the Lookbook's Creative Director. Not by `get`, which answers for ordinary chats only:
      through it a worker's own turns never showed. */
  private workerStatus(chatId: string): "running" | "idle" | "ended" | undefined {
    const rec = this.workers.record(chatId);
    if (!rec) return undefined;
    if (rec.state === "ended") return "ended";
    const h = this.remotes.get(rec.path);
    const m = h && !h.closed ? h.mirror : undefined;
    return m?.running || m?.starting || m?.compacting ? "running" : "idle";
  }
  get(path: string): ChatHandle | undefined {
    const h = this.remotes.get(path);
    return h && !h.closed && !this.workerPaths.has(path) ? h : undefined;
  }
  all(): ChatHandle[] {
    return [...this.remotes.values()].filter((h) => !h.closed && !this.workerPaths.has(h.path));
  }

  /** Opens in flight, by path: an open's start (or take-back) not done yet, so a close finds no handle. */
  private readonly openings = new Map<string, number>();
  opening(path: string): boolean {
    return (this.openings.get(path) ?? 0) > 0 || this.starting.has(path);
  }

  async acquire(path: string, force: boolean): Promise<ChatHandle> {
    this.openings.set(path, (this.openings.get(path) ?? 0) + 1);
    try {
      return await this.open(path, force);
    } finally {
      const left = (this.openings.get(path) ?? 1) - 1;
      if (left > 0) this.openings.set(path, left);
      else this.openings.delete(path);
    }
  }

  private async open(path: string, force: boolean): Promise<ChatHandle> {
    // A worker's or hidden chat's own file is never opened as a chat (the subagent-session refusal),
    // permanently: a browser never retries it.
    const s = await getSessionSummary(path).catch(() => null);
    if (this.workerPaths.has(path) || s?.workerSession) throw new ConfigError(subagentSessionRefusal(s?.title ?? "This session"), s?.cwd ?? "");
    // An archived chat reads only until it is unarchived (§chat.transcript/instant-open, "An archived
    // chat"): nothing opens it, and one still running is closed quietly. A take-back of it closes it itself.
    if (await this.archivedOrdinary(path)) {
      await this.closeArchived(path);
      throw new ArchivedError();
    }
    // A chat a previous server left running is this one's once it is taken back: never started anew
    // meanwhile, however long its take-back takes. A chat with no process left opens at once.
    await this.takenBack(path);
    const open = this.remotes.get(path);
    if (open && !open.closed) {
      let again: "ok" | "reloaded" | null;
      try {
        again = await open.call("reacquire", { force });
      } catch (err) {
        // Its process exited while this open waited for it (an operator stop, an idle stop, an archive,
        // a death): the handle is gone, so the chat opens anew below, never a stale "not reachable"
        // for the pane.
        if (!isNoAnswer(err) || (this.remotes.get(path) === open && !open.closed)) throw err;
        again = null;
      }
      if (again !== null) {
        // "Chat anyway" reopens it in its process, and that close drops what this server serves it: served again.
        if (again === "reloaded") {
          const kind = kindOfMirror(open.mirror);
          await servedToolsForChat(path, open.mirror.sessionId, () => open.mirror.monitor.title, kind);
          if (kind && kind !== "powers") await adoptSpecial(kind, path);
        }
        return open;
      }
    }
    if (!this.bun()) throw new Error(NO_BUN_CHATS);
    const h = await this.startOnce(path, force);
    // Archived while it started (a close finds no handle then): closed the moment its start is done.
    if (await this.archivedOrdinary(path)) {
      await this.closeArchived(path);
      throw new ArchivedError();
    }
    return h;
  }

  /** Whether `path` is an archived ordinary chat (a powers profile's included): a special kind (the
      Overseer, a project overseer, a baton session) keeps its own rules. */
  private async archivedOrdinary(path: string): Promise<boolean> {
    if (!isArchived(idOf(path))) return false;
    const kind = await openKindOf(path).catch(() => null);
    return !kind || kind === "powers";
  }

  /** Close an archived chat's process quietly, if one runs and no archive is closing it already. */
  private async closeArchived(path: string): Promise<void> {
    const h = this.remotes.get(path);
    if (!h || h.closed || h.closingQuietly) return;
    await this.close(path, ARCHIVED_CLOSE, { quiet: "archived" });
  }

  /** One start at a time per chat: a second open waits for the first. */
  private startOnce(path: string, force: boolean, back?: { code: string | undefined; why: string }): Promise<ChatHandle> {
    let p = this.starting.get(path);
    if (!p) {
      p = this.startChat(path, force, back).finally(() => this.starting.delete(path));
      this.starting.set(path, p);
    }
    return p;
  }

  /** The copy a chat whose process can't start on the current code starts on: the last good one, when
      it is another complete copy (§app/chat-processes), else none. */
  private fallbackCode(prefer?: string): string | null {
    if (!this.gen || this.gen.live) return null;
    for (const id of [prefer, lastGood()]) if (id && id !== this.build && isGenerationComplete(id)) return id;
    return null;
  }

  /**
   * Start the chat in a process of its own. One that can't start on the current code (no process, no
   * answer, a failed open) starts on the last good copy and shows why; with none, or if that fails
   * too, the open is refused with the reason. `back`: a reload's failed open, so straight to the code
   * the chat ran before.
   */
  private async startChat(path: string, force: boolean, back?: { code: string | undefined; why: string }): Promise<ChatHandle> {
    const kind: OpenKind = await openKindOf(path);
    const summary = await getSessionSummary(path).catch(() => null);
    if (!summary) throw new Error("This session's file can't be read.");
    // A special kind's refusal (a previous conversation is read-only) comes before any process starts.
    const special = kind && kind !== "powers" ? await specialSpecFor(kind, path) : undefined;
    // The cheap refusals first: no process for a doomed open.
    assertNotLive(path);
    assertOpenConfig(path);
    if (!force) {
      const age = recentForeignWriteAgeSec(path);
      if (age !== null) {
        log(`${path}: refused as modified ${age}s ago by a process we can't identify (${ownedWriteReading(path)})`);
        throw new BusyError(`modified ${age}s ago by a process we can't identify`, "recent");
      }
    }
    // A refusal (busy, recent, config) is the caller's; the process exits by itself.
    const refused = (err: unknown) => err instanceof BusyError || err instanceof ConfigError || err instanceof RefusedError;
    const startOn = async (code: string | null) => {
      if (code) this.codeFor.set(summary.id, code);
      try {
        return await this.startProcess(
          this.sup,
          { chatId: summary.id, sessionPath: path, cwd: summary.cwd ?? REPO },
          // A special or powers chat needs a chat process that speaks proto 2 (an older one opens it as ordinary).
          kind ? 2 : 0,
          (link, rec, withinMs) => this.openOn(link, path, rec.chatId, force, kind, special, undefined, withinMs),
          async (h) => {
            // Its kind's every-open hook (the Overseer's mode, a baton's abilities), before anyone has it.
            const opened = kindOfMirror(h.mirror);
            if (opened && opened !== "powers") await specialHostOf(opened)?.opened?.(h);
            this.pushSpecial(h);
          },
          refused,
        );
      } catch (err) {
        // A config failure is remembered too: the next open answers from it, with no process.
        if (err instanceof ConfigError) recordConfigFailure(path, err);
        throw err;
      } finally {
        this.codeFor.delete(summary.id);
      }
    };
    const text = (err: unknown) => (err instanceof Error ? err.message : String(err));
    let why = back?.why ?? "";
    if (!back) {
      try {
        return await startOn(null);
      } catch (err) {
        if (refused(err)) throw err;
        // A process that is alive and only slow is no code failure: it never starts on older code (§app/chat-processes).
        if (err instanceof SlowStartError) throw err;
        why = `${err instanceof NoProcess ? "it could not start its process" : "it did not open in its process"} (${text(err)})`;
      }
    }
    const code = this.fallbackCode(back?.code);
    if (!code) {
      log(`${path}: ${why}; no older code to start it on`);
      throw new Error(`This chat's process didn't start: ${why}`);
    }
    log(`${path}: ${why}; starting it on ${code}`);
    try {
      const h = await startOn(code);
      h.pushCode("failed", why);
      return h;
    } catch (err) {
      if (refused(err)) throw err;
      log(`${path}: it did not start on ${code} either (${text(err)})`);
      throw new Error(`This chat's process didn't start: ${text(err)}`);
    }
  }

  /** Race a start's answer against its process ending (§app.chat-processes/supervision): a dead process fails the
      start at once, never after the budget. The first look is immediate; past 3 s it looks once a second. `stop()
      ends the watch when the start is over. */
  /** A start's processor time, sampled while it waits: whether the unit used CPU in the last few seconds of its
      wait (SlowStartError's condition). Two samples at least 3 s apart tell it; a shorter window, or none, cannot,
      and reads null (the old failed start). `stop()` ends the sampling. */
  private cpuWatch(sup: ChatSupervisor, chatId: string): { used(): boolean | null; stop(): void } {
    let stopped = false;
    let timer: NodeJS.Timeout | null = null;
    const samples: { at: number; secs: number }[] = [];
    const look = async () => {
      if (stopped) return;
      const secs = await sup.cpuOfChat(chatId).catch(() => null);
      if (stopped) return;
      if (secs !== null) samples.push({ at: Date.now(), secs });
      timer = setTimeout(() => void look(), this.cpuSampleMs);
      timer.unref?.();
    };
    void look();
    return {
      used: () => cpuStillUsed(samples, this.cpuWindowMs),
      stop: () => {
        stopped = true;
        if (timer) clearTimeout(timer);
      },
    };
  }

  private watchDeath(sup: ChatSupervisor, chatId: string): { gone: Promise<string>; stop(): void } {
    let stopped = false;
    let timer: NodeJS.Timeout | null = null;
    let resolve!: (why: string) => void;
    const gone = new Promise<string>((r) => (resolve = r));
    const t0 = Date.now();
    const look = async () => {
      if (stopped) return;
      const why = await sup.goneWhy(chatId).catch(() => null);
      if (stopped) return;
      if (why) return resolve(why);
      timer = setTimeout(() => void look(), Date.now() - t0 < 3_000 ? 250 : 1_000);
      timer.unref?.();
    };
    void look();
    return {
      gone,
      stop: () => {
        stopped = true;
        if (timer) clearTimeout(timer);
      },
    };
  }

  /** One start path for every chat process, a chat's and a worker's: start → connect → hello (at least
      protocol `minProto`, its boot waited out) → open → adopt (→ `adopted`). A process that didn't start
      or answer throws NoProcess, the supervisor told. A failed open closes the link, expects the exit,
      stops the process unless `exitsItself(err)`, and throws its own error. */
  private async startProcess(
    sup: ChatSupervisor,
    at: { chatId: string; sessionPath: string; cwd: string },
    minProto: number,
    open: (link: Link, rec: ChatRecord, withinMs: number) => Promise<ChatRuntimeMirror>,
    adopted?: (h: RemoteChatHandle) => Promise<void>,
    exitsItself: (err: unknown) => boolean = () => false,
  ): Promise<RemoteChatHandle> {
    let rec: ChatRecord;
    const t0 = Date.now();
    // One deadline for the whole start (§app.chat-processes/supervision): the pid wait, the socket, the boot's
    // ready hello AND the open share t0 + 60 s, not 60 s at each step. The predecessor's own wait runs before it.
    const until = t0 + this.startBudgetMs;
    const left = () => Math.max(1, until - Date.now());
    try {
      rec = await sup.start(at, { until });
    } catch (err) {
      throw new NoProcess(err instanceof Error ? err.message : String(err));
    }
    let link!: Link;
    let answeredAt = 0;
    // The step it is in: `starting` before ready, `opening` after, heard from the chat's own trail.
    let steps: ReturnType<typeof hearSteps> | null = null;
    // Its hello answered with a protocol this server can't speak: that is the code, not a slow start.
    let codeFailure = false;
    // The wait itself ran out (not a link that ended early): only then may a start be "slow".
    let timedOut = false;
    // The starting unit goes ahead of the chats already running until its open answers, or its start fails
    // (§app.load-priority/start). Fire and forget: the agents' CPU never decides whether a start works.
    void this.cpu.boostStart(rec.unit);
    // A process that already ended fails the start at once, never after its budget.
    const death = this.watchDeath(sup, rec.chatId);
    // Whether it was using CPU while it did not answer: only then is a start that outlived the budget "slow" rather
    // than a process waiting on a lock (the old failed start).
    const cpu = this.cpuWatch(sup, rec.chatId);
    try {
      // ---- the answer: the socket, then the boot's ready hello
      try {
        const connectBy = Date.now() + left();
        const c = await Promise.race([
          this.connect(rec.sock, { epoch: this.epoch, build: this.build, settings: this.settings, since: null, retryForMs: left() }),
          death.gone.then((why) => {
            throw new Error(why);
          }),
        ]).catch((err) => {
          if (Date.now() + 5 >= connectBy) timedOut = true;
          throw err;
        });
        link = c.link;
        answeredAt = Date.now();
        sup.noteConnected(rec.chatId);
        if (c.hello.proto < minProto) {
          codeFailure = true;
          throw new Error(`its process speaks protocol ${c.hello.proto}, below ${minProto}`);
        }
        if (c.hello.state === "booting") {
          const helloBy = Date.now() + Math.min(this.bootWaitMs, left());
          steps = hearSteps(link, "starting");
          try {
            await awaitFrame(link, "hello", Math.max(1, helloBy - Date.now()), (h) => h.state !== "booting");
          } catch (err) {
            // Its own wait ran out (not a link that ended early): the start is out of time.
            if (Date.now() + 5 >= helloBy) timedOut = true;
            throw err;
          }
        }
      } catch (err) {
        void this.cpu.endStartBoost(rec.unit);
        const msg = err instanceof Error ? err.message : String(err);
        // Where the start was when the wait ended: in the server's log and the stopped chat's record.
        const where = steps ? `; ${steps.stuck()} (answered after ${secs(answeredAt - t0)})` : "";
        if (steps) log(`${rec.chatId}: not ready after ${secs(Date.now() - t0)}${where}`);
        // A process that ended is a failed start as before. One that is still running AND using CPU and whose wait
        // itself ran out is only slow: no code failure, never older code or a failed reload (§app/chat-processes).
        // One alive but using no CPU (waiting on a lock or a socket), or whose link ended early, keeps the old handling.
        const dead = await sup.goneWhy(rec.chatId).catch(() => null);
        await sup.lost(rec.chatId, `no hello: ${dead ?? msg}${where}`).catch(() => {});
        if (dead) throw new NoProcess(dead);
        // A unit systemd had not even forked by the deadline has no pid to read: it was starved, not broken code.
        const used = cpu.used();
        if (timedOut && !codeFailure && !(err instanceof LinkRefused) && (used === true || (used === null && rec.pid === null))) throw this.slowStart(rec, t0, answeredAt, steps);
        throw new NoProcess(msg);
      }
      // ---- the open: the same deadline, and the head start still on until it answers
      const readyAt = Date.now();
      steps?.off();
      steps = hearSteps(link, "opening");
      const openedBy = Date.now() + Math.min(this.openWaitMs, left());
      try {
        const h = this.adoptHandle(rec, link, await open(link, rec, Math.max(1, openedBy - Date.now())));
        const total = Date.now() - t0;
        if (total >= this.slowStartMs) log(`${rec.chatId}: started in ${secs(total)} (answered after ${secs(answeredAt - t0)}, ready after ${secs(readyAt - t0)}, opened after ${secs(total)})`);
        this.good(rec);
        await adopted?.(h);
        // Open: the head start has done its work.
        void this.cpu.endStartBoost(rec.unit);
        return h;
      } catch (err) {
        // Decide from what the process did before the open is stopped: a live process that used CPU and whose open
        // itself timed out is only slow, never broken code (§app/chat-processes). The wait's own timeout error, not
        // the clock: a refusal that arrives in the last moments of a long start is no slow open.
        const openTimedOut = err instanceof Error && err.message === "The chat process didn't answer (opened) in time.";
        const dead = await sup.goneWhy(rec.chatId).catch(() => null);
        const used = cpu.used();
        sup.expectExit(rec.chatId, "refused");
        link.close();
        if (!exitsItself(err)) await sup.stop(rec.chatId, "refused").catch(() => {});
        void this.cpu.endStartBoost(rec.unit);
        if (!dead && openTimedOut && !(err instanceof LinkRefused) && (used === true || (used === null && rec.pid === null))) throw this.slowStart(rec, t0, answeredAt, steps);
        throw err;
      }
    } finally {
      steps?.off();
      death.stop();
      cpu.stop();
    }
  }

  /** A start that ran out of its budget while its process lived and used CPU: slow, never broken code. */
  private slowStart(rec: ChatRecord, t0: number, answeredAt: number, steps: { stuck(): string } | null): SlowStartError {
    const hold = this.cpu.holdFact?.() ?? null;
    const detail: SlowStartDetail = {
      chatId: rec.chatId,
      unit: rec.unit,
      pid: rec.pid,
      seconds: (Date.now() - t0) / 1000,
      answeredAfter: answeredAt ? (answeredAt - t0) / 1000 : 0,
      stuck: steps?.stuck() ?? null,
      holding: hold !== null,
      cores: hold?.cores ?? null,
    };
    return new SlowStartError(slowStartText(detail), detail);
  }

  async close(path: string, message: string, opts: CloseOpts = {}): Promise<boolean> {
    const h = this.remotes.get(path);
    if (!h || h.closed) return false;
    const sid = h.mirror.sessionId;
    // An archive: the chat's own goodbye (`reloaded`, from its dispose) reaches no tab, so none
    // reconnects, which would start the archived chat again. Its tabs keep everything before it (an
    // ack for a send it took) and are told `closed` once the drain returned; its calls end after that.
    if (opts.quiet) h.beginQuietClose();
    this.sup.expectExit(sid, "archived");
    const r = await h.drain("archived", { force: true, message });
    if (!r.ok) await this.sup.stop(sid, "archived").catch(() => {});
    if (opts.quiet) h.closePanesQuietly(opts.quiet);
    this.forget(path);
    return true;
  }

  /**
   * A Chats folder move (§app.chat-homes/chats-folder): every chat process stops, idle ones included, since each holds
   * the homes folder it started with. Helpers are parked (their records stay idle, never ended), every other chat is
   * closed with `message` for its panes, and any process still recorded with no handle is stopped. Resolves to how
   * many processes are left (0 unless one refused to stop).
   */
  async stopEveryProcess(message: string): Promise<number> {
    for (const id of this.workers.unendedIds()) await this.workers.park(id).catch((err: unknown) => log(`${id}: park failed: ${err instanceof Error ? err.message : String(err)}`));
    for (const h of [...this.remotes.values()]) if (!h.closed && !this.workerPaths.has(h.path)) await this.close(h.path, message).catch((err: unknown) => log(`${h.path}: close failed: ${err instanceof Error ? err.message : String(err)}`));
    for (const r of this.sup.list()) {
      this.sup.expectExit(r.chatId, "archived");
      await this.sup.stop(r.chatId, "archived").catch(() => {});
    }
    return this.sup.list().length;
  }

  /** The chat id of every chat and worker with a process now, as it was given at its spawn (its SOVA_WAKE_DIR is
      wakeDirFor of it): the supervisor's units (one a previous server left running included, before it links again),
      each linked chat and each unended worker. In memory. */
  processChats(): string[] {
    const out = new Set<string>();
    for (const r of this.sup.list()) out.add(r.chatId);
    for (const h of this.remotes.values()) if (!h.closed && h.mirror.sessionId) out.add(h.mirror.sessionId);
    for (const id of this.workers.unendedIds()) out.add(id);
    return [...out];
  }
  /** Whether any chat or helper runs a turn now (starting, running or compacting). */
  workingChats(): string[] {
    const out: string[] = [];
    for (const h of this.remotes.values()) {
      if (h.closed) continue;
      const m = h.mirror;
      if (m.running || m.starting || m.compacting) out.push(h.path);
    }
    for (const id of this.workers.unendedIds()) if (this.workers.working(id)) out.push(this.workers.record(id)?.path ?? id);
    return [...new Set(out)];
  }

  // ---- worker chats (§app.chat-processes/workers) ----------------------------------------------------

  /** Start worker chat `rec` in a process of its own and open it as its loadout; a process that does
      not start or answer fails the start with its reason. */
  private async startWorker(rec: WorkerRecord): Promise<RemoteChatHandle> {
    if (!this.bun()) throw new Error(NO_BUN);
    await this.takenBack();
    this.workerPaths.add(rec.path);
    try {
      // Opened as its loadout says, with no foreign-write guard (the registry wrote its file and is
      // its only opener); a failed open (a model that can not be set, a refusal) fails the start.
      const at = { chatId: rec.chatId, sessionPath: rec.path, cwd: rec.spec.cwd };
      return await this.startProcess(this.sup, at, WORKER_PROTO, (link, _rec, withinMs) => this.openOn(link, rec.path, rec.chatId, true, null, undefined, rec.spec, withinMs));
    } catch (err) {
      this.workerPaths.delete(rec.path);
      // What its agent reads: the cause once, the merge queue's share once when a step held the agents, and that a
      // retry is worth it (server/start-notes.ts).
      throw workerStartError(err, this.cpu.holdFact?.() ?? null);
    }
  }

  /** Stop worker chat `rec`'s process (a kill): resolves once it is gone. */
  private async stopWorker(rec: WorkerRecord): Promise<void> {
    const h = this.remotes.get(rec.path);
    this.sup.expectExit(rec.chatId, "archived");
    const r = h && !h.closed ? await h.drain("archived", { force: true, message: "This worker was stopped." }) : { ok: false };
    if (r.ok) await this.sup.awaitExit(rec.chatId);
    await this.sup.stop(rec.chatId, "archived").catch(() => {});
    this.forget(rec.path);
  }

  /** A chat or worker process died (§app.chat-processes/crash, /worker-crash): a chat's panes are
      told, its last writes are the server's while it still held the file's lock (let go first, so a
      crash resume can open the file again), and one crash rule (crashSkip) decides on its run. */
  private died(d: ChatDeath): void {
    const path = d.sessionPath;
    const h = this.remotes.get(path);
    const worker = this.workers.has(d.chatId);
    const special = h && !worker ? kindOfMirror(h.mirror) : null;
    const pid = h?.at.pid ?? this.sup.record(d.chatId)?.pid ?? d.pid ?? null;
    if (!worker) {
      const how = d.exit !== null ? `exit ${d.exit}` : d.signal ? `signal ${d.signal}` : "it stopped answering";
      const tail = d.logTail.slice(-3).join("\n").slice(-300);
      h?.endPanes(`This chat's process stopped unexpectedly (${how}). Your messages are saved; it reopens when you reconnect.${tail ? `\nLast output: ${tail}` : ""}`);
    }
    this.forget(path);
    // Wakes it wrote and never told of by a settled run are followed now (server/wake-keeper.ts WakeHomes).
    chatEndedUntold(path);
    // Step 0 (design §4.5): the dead process held the lock and nobody wrote since it ended.
    const lock = readLock(path);
    if (lock && pid !== null && lock.pid === pid && !holderAlive(lock)) {
      // When it ended: the journal's word, else when this server saw it go (it was linked to it). A
      // death found at a start with no end time (the detached driver) has no bound: a later append by
      // anyone would read as ours, so only what the process recorded as its own counts.
      const bound = d.endedAt ?? (h ? d.at : null);
      try {
        if (bound && statSync(path).mtimeMs <= Date.parse(bound)) markOwned(path);
      } catch {
        // the file is gone: nothing to record
      }
      releaseLockOf(path, lock);
    }
    if (worker) return this.workers.died(d, takeInflight(d.chatId));
    if (special && special !== "powers") specialHostOf(special)?.died?.(path);
    const marker = readInflight(d.chatId);
    if (marker && !crashSkip(marker)) this.resume(d.chatId, marker);
    else takeInflight(d.chatId);
  }

  /** A crashed chat's one resume: marked on disk until sent or refused, so a server stop before then leaves it to the next. */
  private resume(chatId: string, marker: InflightMarker): void {
    markResume(chatId, marker);
    this.resumeCrashed(
      marker.path,
      marker.since,
      async (p) => {
        await (await acquireChatHandle(p)).markResuming();
      },
      () => dropResume(chatId),
    );
  }

  /** The server is stopping: chats in their own process run on; each is told goodbye, never stopped. */
  detach(): void {
    for (const h of this.remotes.values()) h.bye();
    this.sup.detach();
  }
}

/** The key a chat process's model-call counts are kept under in this server's tracker. */
const llmKey = (sessionId: string) => `chat:${sessionId}`;

/** A chat's process did not start or never answered (not an open it refused). */
/** A start whose process ended before it answered (or a code failure): the old failed start, which may start on older
    code. Exported for what tells a person or a worker's agent why. */
export class NoProcess extends Error {}

/**
 * The sentence a worker's agent gets when its start failed (§app.chat-processes/workers): the cause once, the merge
 * queue's share once when a step held the agents, and "Try again shortly". The chat banner's own slow sentence already
 * carries the hold, so a worker's cause is only that it was still starting.
 */
export function workerStartError(err: unknown, hold: AgentCpuHold | null): Error {
  if (err instanceof SlowStartError) return new Error(workerStartFailedText(`it was still starting after ${Math.round(err.detail.seconds)} s`, hold));
  if (err instanceof NoProcess) return new Error(workerStartFailedText(err.message, hold));
  return err instanceof Error ? err : new Error(String(err));
}

/** What a chat opens as, for where it runs: a special kind, a powers profile, or null (ordinary). */
type OpenKind = Awaited<ReturnType<typeof openKindOf>>;

/** A chat process's kind, from its mirror: a special kind's, "powers" for a powers profile, else null. */
function kindOfMirror(m: ChatRuntimeMirror): ChatSpecialKind | "powers" | null {
  return m.special ?? (m.profile?.profile?.grant.length ? "powers" : null);
}

function claudePath(): string | null {
  try {
    return claudeExecutable();
  } catch {
    return null;
  }
}

let router: ChatHostRouter | null = null;

/** Decide where ordinary chats run, and with the switch on take back the chats a previous server
    left running. Called once at start, before chat sockets are served: until it is done, a browser's
    connect waits (bounded) instead of opening a chat a process may still hold. */
export function startChatHost(): void {
  const boot = (async () => {
    host = await chooseChatHost();
    log(`chats run in processes of their own, as ${host.why}${chatBun() ? "" : `; this server runs on Node, so every chat open is refused`}`);
    // Chats start on this server's own copy of its code (made now, or reused).
    const gen = await currentGeneration({ log });
    router = new ChatHostRouter(nextEpoch(), gen.id, { gen });
    router.start();
  })().catch((err) => log(`start failed: ${err instanceof Error ? err.message : String(err)}`));
  // Every parent chat in this process starts its workers here, once the router is up.
  setWorkerHostSource((parent) => {
    const later = <T,>(fn: (r: ChatHostRouter) => Promise<T>): Promise<T> =>
      Promise.race([boot, new Promise<void>((r) => setTimeout(r, TAKE_BACK_MAX_MS).unref?.())]).then(() => {
        if (!router) throw new Error("The Sova server's chat host did not start.");
        return fn(router);
      });
    return {
      start: (req) => later((r) => r.workers.bind(parent).start(req)),
      send: (chatId, input) => later((r) => r.workers.bind(parent).send(chatId, input)),
      abort: (chatId) => later((r) => r.workers.bind(parent).abort(chatId)),
      stop: (chatId, reason) => later((r) => r.workers.bind(parent).stop(chatId, reason)),
      list: () => later((r) => r.workers.bind(parent).list()),
      watch: (chatId, cursor, fn) => {
        let off: (() => void) | null = null;
        let gone = false;
        void later(async (r) => {
          if (!gone) off = r.workers.bind(parent).watch(chatId, cursor, fn);
        }).catch((err) => fn({ t: "ended", cause: "died", detail: err instanceof Error ? err.message : String(err) }));
        return () => {
          gone = true;
          off?.();
        };
      },
    };
  });
  /** Opens waiting for the router itself, by path: in flight as much as the router's own. */
  const waiting = new Map<string, number>();
  setChatRouter({
    ready: () => Promise.race([boot.then(() => router?.ready()), new Promise<void>((r) => setTimeout(r, 2 * READY_WAIT_MS))]),
    known: () => boot.then(() => router?.known() ?? false),
    get: (path) => router?.get(path),
    all: () => router?.all() ?? [],
    // Opening waits for the router itself (the server's build can take seconds to compute).
    acquire: async (path, force) => {
      waiting.set(path, (waiting.get(path) ?? 0) + 1);
      try {
        await Promise.race([boot, new Promise<void>((r) => setTimeout(r, TAKE_BACK_MAX_MS).unref?.())]);
      } finally {
        const left = (waiting.get(path) ?? 1) - 1;
        if (left > 0) waiting.set(path, left);
        else waiting.delete(path);
      }
      if (!router) throw new Error("The Sova server's chat host did not start.");
      return router.acquire(path, force);
    },
    opening: (path) => (waiting.get(path) ?? 0) > 0 || (router?.opening(path) ?? false),
    close: (path, message, opts) => (router ? router.close(path, message, opts) : Promise.resolve(false)),
    composersChanged: () => router?.composersChanged(),
    // The router itself first (as acquire), then that chat's take-back.
    takenBack: async (path) => {
      await Promise.race([boot, new Promise<void>((r) => setTimeout(r, TAKE_BACK_MAX_MS).unref?.())]);
      await router?.settled(path);
    },
    driver: () => (host ? host.driver : undefined),
  });
}

/** At shutdown: let go of every chat process (they run on), never stop one. */
export function detachChatHost(): void {
  router?.detach();
}

/** Parent session `sessionId` was archived or deleted: its workers stop, at any depth. */
export async function stopWorkersOf(sessionId: string, reason: string): Promise<void> {
  await router?.workers.stopAllOf(sessionId, reason);
}

/** The worker chat holding `sessionId`, as the wake keeper asks (§chat.wake-nudges/kinds). */
export function wakeOwnerOf(sessionId: string): WakeOwner | undefined {
  return router?.workers.wakeOwner(sessionId);
}

/** Start stopped worker chat `sessionId`'s process, idle, under its recorded loadout. */
export async function reopenWorkerChat(sessionId: string): Promise<void> {
  await router?.workers.reopen(sessionId);
}

/** Every worker chat parent session `sessionId` has had, ended ones included. */
export function workerChatsOf(sessionId: string): string[] {
  return router?.workers.chatsOf(sessionId) ?? [];
}

/** The live workers under session `sessionId` at any depth (a helper's own helpers too), with whether each
    runs a turn now (Safe Transport). `parent`: the chat that started it. */
export function workersWorkingOf(sessionId: string): { chatId: string; workerId: string; working: boolean; parent: string }[] {
  const w = router?.workers;
  if (!w) return [];
  const out: ReturnType<typeof workersWorkingOf> = [];
  const seen = new Set<string>([sessionId]);
  const queue = [sessionId];
  while (queue.length && out.length < 2000) {
    const at = queue.shift()!;
    for (const r of w.list(at)) {
      if (seen.has(r.chatId)) continue;
      seen.add(r.chatId);
      out.push({ chatId: r.chatId, workerId: r.workerId, working: w.working(r.chatId), parent: at });
      queue.push(r.chatId);
    }
  }
  return out;
}

/** Steer worker chat `chatId` (it reads it at its next step, or starts a turn when idle). */
export async function steerWorkerChat(chatId: string, text: string, key: string): Promise<void> {
  await router?.workers.send(chatId, { text, delivery: "steer", key });
}

/** Abort worker chat `chatId`'s turn: its chat stays. */
export async function abortWorkerChat(chatId: string): Promise<void> {
  await router?.workers.abort(chatId);
}

/** Every worker and team member under session `sessionId` at any depth, ended ones included, as their records say. */
export function workerMembersOf(sessionId: string): { sid: string; path: string; workerId: string; kind: string; parent: string; env: Readonly<Record<string, string>>; endedAt?: number; killed?: boolean }[] {
  const out: ReturnType<typeof workerMembersOf> = [];
  const seen = new Set<string>([sessionId]);
  const queue = [sessionId];
  while (queue.length && out.length < 2000) {
    const at = queue.shift()!;
    for (const id of router?.workers.chatsOf(at) ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      const rec = router?.workers.record(id);
      if (!rec) continue;
      out.push({ sid: id, path: rec.path, workerId: rec.parent.workerId, kind: rec.kind, parent: at, env: rec.spec.env ?? {}, ...(rec.state === "ended" && rec.ended ? { endedAt: Date.parse(rec.ended.at), killed: rec.ended.cause === "killed" } : {}) });
      queue.push(id);
    }
  }
  return out;
}

/** The handle `chatHandle` finds, if it is a chat process's (tests, health). */
export const isRemote = (path: string): boolean => chatHandle(path)?.where === "process";

/** A Move's switch: worker chat `chatId`'s process stopped, its record idle (§app.transport/switch). True when it was working. */
export async function parkWorkerChat(chatId: string): Promise<boolean> {
  return (await router?.workers.park(chatId)) ?? false;
}

/** After a Move: these worker chats leave this server's memory; their records stay on disk as the safety copy. */
export function forgetWorkerChats(chatIds: readonly string[]): void {
  router?.workers.forget(chatIds);
}

/** A Chats folder move: stop every chat process (ChatHostRouter.stopEveryProcess); the count left running. */
export async function stopEveryChatProcess(message: string): Promise<number> {
  return (await router?.stopEveryProcess(message)) ?? 0;
}

/** The session files of every chat and helper running a turn now. */
export const workingChatPaths = (): string[] => router?.workingChats() ?? [];
/** The chat id of every chat (and worker) with a process now: any of them may write wake records (in memory). */
export const processChats = (): string[] => router?.processChats() ?? [];

/** After a Chats folder move switched the homes root: the helpers' records are read again from the new one. */
export function rehomeWorkerChats(oldRoot: string): number {
  return router?.workers.rehome(oldRoot) ?? 0;
}

/** A home that arrived from another device (Transport): its helpers' records are tracked now. */
export function adoptArrivedHome(homeId: string): number {
  return router?.workers.adoptHome(homeId) ?? 0;
}
