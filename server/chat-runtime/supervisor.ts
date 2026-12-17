import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DetachedDriver, envFileKeeps, realExec, SystemdDriver, type Driver, type Exec, type UnitStatus } from "../project-services/drivers";
import { type ProcTable, realSyncExec, type SyncExec } from "../project-services/proctable";
import { stateHash } from "../project-services/store";
import type { ExitCause } from "../../shared/chat-runtime-wire";
import { stateRoot } from "../state-root";
import { GC_TIMER_OFF } from "./gc-timer";
import { writeGitCleanupConfig } from "../../pi-config/extensions/sandbox/env.ts";
import { gitCleanupConfigPath } from "../git-no-background";
import { writeChatNode } from "./chat-node";
import { idlePeriod, noteCall, noteTimerWork } from "../idle-readout";
import { UNIT_LOOK_DELAY_MS, type UnitWatch, type UnitWatchFactory } from "../project-services/unit-watch";
import { REAL_TREE, sliceTree } from "../agent-slices";
import { START_BUDGET_MS } from "./start-budget";
import { loadLibproc } from "../agent-cpu-mac/libproc";

/**
 * The chat supervisor (al_3 stage 2, design §3): starts an ordinary chat's process as a systemd
 * transient user unit in `sova-chats.slice`, outside the server's own cgroup, so the chat (and a
 * reply in flight) outlives a server restart. It reuses the project-services Driver: the same
 * `systemd-run` argv, with the chats' slice, a 30 s stop grace, no `Restart=` (the supervisor alone
 * decides, so a crash is reported once and never looped while the server is down) and the env in a
 * 0600 file, removed once the unit's process ended for good (and, at a server start, every one whose
 * unit is no longer running). Each chat is recorded under `<state root>/chats/registry/<chat>.json`; at a server start
 * the running units are adopted and the records whose unit is gone are reported as deaths, once. It
 * also asks a chat idle for 30 min to close, and keeps the number of idle Claude CLI children across
 * all chat processes bounded, as the in-process bridge does for its own.
 */

/** The chats' slice: the agents' parent's chats leaf (server/agent-slices.ts), `sova-agents-chats.slice`. */
export const CHAT_SLICE = REAL_TREE.chats;
/** Systemd's stop grace for a chat: SIGTERM to the chat process, then SIGKILL to the whole unit. */
export const CHAT_STOP_SEC = 30;
export const IDLE_STOP_MIN = 30;
/** Idle Claude CLI children kept across all chat processes (the bridge's own `maxIdleSessions`). */
export const CLAUDE_IDLE_MAX = 4;
const LOG_TAIL = 20;
/** How long an accepted drain, or a predecessor's process, is waited for: its own named wait, not the start budget. */
const EXIT_WAIT_MS = 30_000;
const PREDECESSOR_WAIT_MS = START_BUDGET_MS;
/** A Claude child asked to go that the mirror still shows idle after this counts again. */
const REAP_WAIT_MS = 30_000;
/** How often, and how far apart, a unit's log is read again when it does not yet say how the unit ended. */
const JOURNAL_RETRIES = 4;
const JOURNAL_RETRY_MS = 750;
/** At most this long between two asks of the service manager about a chat whose process looks fine. */
export const RECONCILE_MS = 30_000;
/** Node/Bun `setTimeout` clamps delays above 2^31 - 1 ms (~24.85 days) to 1 ms. */
const MAX_TIMER_MS = 2 ** 31 - 1;
const REPO_ROOT = resolve(import.meta.dirname, "..", "..");

export const chatsRoot = () => join(stateRoot(), "chats");
export const registryDir = () => join(chatsRoot(), "registry");
export const envDir = () => join(chatsRoot(), "env");
/** The 0600 env file a chat unit starts from (SystemdDriver writes it at each start of the unit). */
export const chatEnvFile = (unit: string) => join(envDir(), `${unit}.env`);
export const deathsFile = () => join(chatsRoot(), "deaths.jsonl");
export const epochFile = () => join(chatsRoot(), "epoch");
const idPart = (id: string, max: number) => id.replace(/[^A-Za-z0-9_-]/g, "").slice(0, max);
/** Every chat unit of this state root starts with this: a hermetic or dev server never adopts another server's chats. */
export const chatUnitPrefix = (hash = stateHash()) => `sova-chat-${hash}-`;
/** The unit of chat `chatId` (its session id: only `[A-Za-z0-9_-]` kept, at most 36). */
export const chatUnitOf = (chatId: string, hash = stateHash()) => `${chatUnitPrefix(hash)}${idPart(chatId, 36)}`;

// ---- knobs --------------------------------------------------------------------------------------

export interface SupervisorConfig {
  slice: string;
  driver: "systemd" | "detached";
  /** 0: never stop an idle chat. */
  idleMs: number;
  claudeIdleMax: number;
}

/** The supervisor's knobs from the server's env: `SOVA_CHAT_SLICE`, `SOVA_CHAT_DRIVER=detached` (tests),
    `SOVA_CHAT_IDLE_MIN` (fractional minutes, 0 never), `SOVA_CHAT_CLAUDE_IDLE_MAX`. */
export function supervisorConfig(env: NodeJS.ProcessEnv = process.env): SupervisorConfig {
  const num = (v: string | undefined, dflt: number) => {
    const n = v === undefined || v.trim() === "" ? Number.NaN : Number(v);
    return Number.isFinite(n) && n >= 0 ? n : dflt;
  };
  return {
    slice: sliceTree(env).chats,
    driver: env.SOVA_CHAT_DRIVER?.trim() === "detached" ? "detached" : "systemd",
    idleMs: Math.round(num(env.SOVA_CHAT_IDLE_MIN, IDLE_STOP_MIN) * 60_000),
    claudeIdleMax: Math.floor(num(env.SOVA_CHAT_CLAUDE_IDLE_MAX, CLAUDE_IDLE_MAX)),
  };
}

// ---- where chats run ----------------------------------------------------------------------------

export type ChatHost = { driver: "systemd" | "detached"; why: string };

/**
 * How this server runs chat processes (§app.chat-processes/supervision): systemd user units where the
 * user manager answers (Linux), else detached sessions it records (macOS, a Linux without one).
 * `SOVA_CHAT_DRIVER=detached` (tests) skips the probe. Never in this process.
 */
export async function chooseChatHost(deps: { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; driver?: Pick<Driver, "available"> } = {}): Promise<ChatHost> {
  const env = deps.env ?? process.env;
  const platform = deps.platform ?? process.platform;
  if (supervisorConfig(env).driver === "detached") return { driver: "detached", why: "detached sessions (SOVA_CHAT_DRIVER=detached)" };
  if (platform !== "linux") return { driver: "detached", why: `detached sessions (${platform} has no systemd)` };
  const probe = await (deps.driver ?? new SystemdDriver()).available();
  return probe.ok ? { driver: "systemd", why: `systemd user units: ${probe.detail}` } : { driver: "detached", why: `detached sessions: ${probe.detail}` };
}

/** The driver chats run under: systemd units in the chats' slice, env in a 0600 file, never restarted by
    systemd; or detached sessions recorded under `chats/procs` and `chats/logs`. */
export function chatDriver(config: Pick<SupervisorConfig, "slice" | "driver"> = supervisorConfig(), exec: Exec = realExec): Driver {
  if (config.driver === "detached") return new DetachedDriver(CHAT_STOP_SEC * 1000, { restart: false, procsDir: () => join(chatsRoot(), "procs"), logsDir: () => join(chatsRoot(), "logs"), cpuLimit: "agent" });
  return new SystemdDriver(exec, { slice: config.slice, timeoutStopSec: CHAT_STOP_SEC, restart: false, envFile: chatEnvFile });
}

/** Once, at a server's start: workers an older server ran as its own detached children (records under
    `chats/children/`, prefix `sova-chatw-<hash>-`) are stopped, and the place removed. What it stopped. */
export async function sweepOldChildren(root = join(chatsRoot(), "children"), hash = stateHash(), table?: ProcTable): Promise<string[]> {
  const driver = new DetachedDriver(CHAT_STOP_SEC * 1000, { restart: false, procsDir: () => join(root, "procs"), logsDir: () => join(root, "logs"), ...(table ? { table } : {}) });
  const units = await driver.units(`sova-chatw-${hash}-`).catch(() => [] as string[]);
  for (const unit of units) await driver.stop(unit).catch(() => {});
  rmSync(root, { recursive: true, force: true });
  return units;
}

// ---- socket path and epoch ----------------------------------------------------------------------

/** The longest a unix socket's path may be: sockaddr_un's sun_path less its terminating NUL. */
export const sockPathMax = (platform: NodeJS.Platform = process.platform): number => (platform === "darwin" ? 103 : 107);
/** Room kept for a reload replacement's suffix (`-r<epoch base36>-<n>`, supervisor.startReplacement). */
const SUFFIX_ROOM = 18;

/**
 * Where chat `chatId`'s socket lives (design §2.1): `<state root>/chats/s/<hash16><suffix>.sock` when
 * that path, with room for a replacement's suffix, fits the platform's sockaddr limit; else under
 * `<XDG_RUNTIME_DIR or the temp dir>/sova-chats-<state hash>/` (on macOS `/private/tmp`, since its temp
 * dir under /var/folders is too deep). A path that fits neither is refused: no socket is ever cut short.
 */
export function chatSocketPath(chatId: string, o: { suffix?: string; root?: string; runtimeDir?: string | undefined; tmp?: string; hash?: string; platform?: NodeJS.Platform } = {}): string {
  const platform = o.platform ?? process.platform;
  const max = sockPathMax(platform);
  // A short hash of the whole id: a session id's first characters are its creation time (UUIDv7),
  // so two chats made in the same millisecond would share a prefix. A chat already running keeps
  // the path its record names (adoption connects to `rec.sock`, never to this).
  const id = createHash("sha256").update(chatId).digest("hex").slice(0, 16);
  // The place is chosen without the suffix, so a chat's replacements live beside it.
  const fits = (dir: string) => Buffer.byteLength(join(dir, `${id}.sock`)) + SUFFIX_ROOM <= max;
  const name = `${id}${o.suffix ?? ""}.sock`;
  const primary = join(o.root ?? chatsRoot(), "s");
  if (fits(primary)) return join(primary, name);
  const base = platform === "darwin" ? "/private/tmp" : ("runtimeDir" in o ? o.runtimeDir : process.env.XDG_RUNTIME_DIR) || (o.tmp ?? tmpdir());
  const fallback = join(base, `sova-chats-${o.hash ?? stateHash()}`);
  const path = join(fallback, name);
  if (!fits(fallback) || Buffer.byteLength(path) > max) throw new Error(`This chat's socket path is too long for a unix socket here (at most ${max} bytes): ${path}`);
  return path;
}

/** This server's controller epoch (design §2.3): max(now, the last one + 1), written back. */
export function nextEpoch(file = epochFile(), now = Date.now()): number {
  let prev = 0;
  try {
    prev = Number(readFileSync(file, "utf8").trim()) || 0;
  } catch {
    // first start
  }
  const epoch = Math.max(now, prev + 1);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(`${file}.tmp`, `${epoch}\n`, { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
  return epoch;
}

// ---- the chat process's environment -------------------------------------------------------------

/** What a chat process never inherits from the server: the service manager's per-unit variables, the shell's own, and the server's listen settings and code root. */
const DENY = new Set(["INVOCATION_ID", "JOURNAL_STREAM", "MANAGERPID", "NOTIFY_SOCKET", "LISTEN_PID", "LISTEN_FDS", "LISTEN_FDNAMES", "WATCHDOG_PID", "WATCHDOG_USEC", "SYSTEMD_EXEC_PID", "PWD", "OLDPWD", "_", "PORT", "HOST", "SOVA_CHAT_CODE_ROOT"]);

/**
 * The variables the launch sets for one chat process, and only for it: its socket, file, id, unit and
 * build, the state root of the server that started it, where its code was copied from and to
 * (§app.chat-processes/code-generations), and its caller key (§app.command-audit/keys), and the URL of that server. A server never reads them: one started from a chat's own
 * tools (a hermetic server in a worktree) deletes them from its env at boot (scrubChatProcessEnv),
 * and a chat process never inherits them from its server.
 */
export const CHAT_PROCESS_ENV = [
  "SOVA_CHAT_SOCK",
  "SOVA_CHAT_PATH",
  "SOVA_CHAT_ID",
  "SOVA_CHAT_UNIT",
  "SOVA_CHAT_BUILD",
  "SOVA_CHAT_STATE_ROOT",
  // CHAT_HOMES_ROOT_ENV: the server's homes root (server/chat-homes/root.ts).
  "SOVA_CHAT_HOMES_ROOT",
  // CHAT_HOME_ENV: the home a homed chat's (or helper's) conversation is in.
  "SOVA_CHAT_HOME",
  "SOVA_CHAT_LIVE_ROOT",
  "SOVA_CHAT_COPIES_ROOT",
  "SOVA_WAKE_DIR",
  "SOVA_WAKE_WORKER",
  "SOVA_JOBS_DIR",
  "SOVA_JOBS_UNIT_PREFIX",
  "SOVA_JOB_CARDS",
  // A server started by a chat's command carries that call's mark (server/background-jobs-capture.ts).
  "SOVA_JOB_CALL",
  "SOVA_CALLER_KEY",
  "SOVA_URL",
  // accounts.ts LOGIN_CONTEXT_ENV: a chat's project login, handed over per chat (never inherited by a server).
  "SOVA_CLAUDE_LOGIN_CONTEXT",
  // SPEC_CORE_ENV: the spec tools of the copy a chat runs on.
  "SOVA_SPEC_CORE",
  // CPU_NOTES_ENV (server/agent-cpu-mac/sessions.ts): the agents' CPU limit was on at the chat's launch (macOS).
  "SOVA_CPU_NOTES",
] as const;

/**
 * Where a local chat process finds the trusted spec tools: its own copy of Sova's (spec-mode.md's `$core`
 * line, spec-guard.ts coreDir and the engine's census read it before the agent dir). Set per chat at its
 * launch, never for a worker on its worktree's own .agent (that tree's tools stay), never forwarded to a
 * remote target (its commands find that machine's own).
 */
export const SPEC_CORE_ENV = "SOVA_SPEC_CORE";

/** The spec tools inside one copy of Sova's code (the checkout or a code generation). */
export const specCoreOf = (code: string): string => join(code, "pi-config", "extensions", "spec", "core");

/** Delete every chat process's own variable from a server's env (the server: at boot, before anything reads it); the names it held. */
export function scrubChatProcessEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const held = CHAT_PROCESS_ENV.filter((k) => k in env);
  for (const k of held) delete env[k];
  return held;
}

/**
 * The environment a chat process starts with (design §1.2): the server's (in-process chats see it
 * whole today), minus DENY and CHAT_PROCESS_ENV; PATH with Sova's Bun first and the Claude program's directory next (so the
 * chat finds the same `claude` the server resolved, whatever its cwd's mise config says), then the
 * server's PATH, and last the folder of Sova's stand-in `node` (chat-node.ts; left out when it can't be written), so a
 * computer's own `node` is always found first; HOME; PI_CODING_AGENT_DIR; Bun's GC timer off (server/chat-runtime/gc-timer.ts);
 * GIT_CONFIG_SYSTEM naming Sova's git system config (gitCleanupConfigPath, written here with the
 * sandbox's own writer; left out when it can't be), so nothing a chat runs starts a background
 * cleanup that a stop or a reload of its unit would cut off. `extra`
 * (the chat's own `SOVA_CHAT_*`) goes last and wins.
 */
export function chatEnv(o: { serverEnv: NodeJS.ProcessEnv; bun: string; claude?: string | null; home: string; agentDir: string; extra?: Record<string, string> }): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(o.serverEnv)) if (v !== undefined && !DENY.has(k) && !(CHAT_PROCESS_ENV as readonly string[]).includes(k)) env[k] = v;
  const path: string[] = [];
  const node = writeChatNode(o.agentDir, o.bun);
  for (const d of [dirname(o.bun), ...(o.claude ? [dirname(o.claude)] : []), ...(o.serverEnv.PATH ?? "").split(":"), ...(node ? [dirname(node)] : [])]) if (d.startsWith("/") && !path.includes(d)) path.push(d);
  env.PATH = path.join(":");
  env.HOME = o.home;
  env.PI_CODING_AGENT_DIR = o.agentDir;
  env[GC_TIMER_OFF.name] = GC_TIMER_OFF.value;
  const gitConfig = gitCleanupConfigPath(o.agentDir);
  if (writeGitCleanupConfig(gitConfig, o.serverEnv)) {
    delete env.GIT_CONFIG_NOSYSTEM;
    env.GIT_CONFIG_SYSTEM = gitConfig;
  }
  return { ...env, ...o.extra };
}

// ---- records ------------------------------------------------------------------------------------

/** Why a chat process exits when it says so first (its `exit{cause}`), or the supervisor stopped it. */
export type { ExitCause };

export interface ChatDeath {
  chatId: string;
  sessionPath: string;
  unit: string;
  /** `crashed`: the process ended on its own (an exit or signal the supervisor saw); `lost`: its unit is gone and how it ended is unknown, or it stopped answering. */
  cause: "crashed" | "lost";
  exit: number | null;
  signal: string | null;
  detail?: string;
  /** The unit's last log lines (its journal), oldest first. */
  logTail: string[];
  /** When the unit's main process ended, from the journal line saying so (systemd); absent when unknown (the detached driver). */
  endedAt?: string;
  /** The dead process's pid, from its record (a death found at a server's start has no handle to say it). */
  pid?: number | null;
  at: string;
}

export interface ChatRecord {
  chatId: string;
  sessionPath: string;
  cwd: string;
  unit: string;
  pid: number | null;
  sock: string;
  /** The controller epoch of the server that started it. */
  epoch: number;
  /** The build the process was started on (SOVA_CHAT_BUILD), for the older-code badge. */
  build?: string;
  startedAt: string;
  /** It said it exits (or was asked to), for this cause: its end is no death. */
  exiting?: ExitCause;
  /** Written before the death is reported; the record goes once the report was delivered. */
  death?: ChatDeath;
}

function readRecord(file: string): ChatRecord | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as ChatRecord;
  } catch {
    return null;
  }
}

// ---- the supervisor -----------------------------------------------------------------------------

/** A recorded chat's pid counted as this server's own before its supervisor takes it over. */
interface Claim {
  pid: number;
  release: () => void;
}
/** Claims made at start (claimRecordedChats), by chat id, until a supervisor takes them over. */
const preclaimed = new Map<string, Claim>();

/**
 * Count every chat process a previous server recorded under this state root as this server's own, at
 * once and synchronously, before anything reads the live records: from the server's start until its
 * supervisor has adopted them (which waits on the build and on systemd), a chat process's live record
 * must never read as a terminal owning its file (session_send, auto-resume, attention). The
 * supervisor takes the claims over, and lets go of each whose process turns out gone.
 */
export function claimRecordedChats(ownPid: (pid: number) => () => void, dir: () => string = registryDir, isChatProcess: (pid: number) => boolean = chatProcessAlive): void {
  let names: string[];
  try {
    names = readdirSync(dir());
  } catch {
    return;
  }
  for (const n of names) {
    if (!n.endsWith(".json")) continue;
    const rec = readRecord(join(dir(), n));
    if (!rec?.pid || rec.death || preclaimed.has(rec.chatId) || !isChatProcess(rec.pid)) continue;
    preclaimed.set(rec.chatId, { pid: rec.pid, release: ownPid(rec.pid) });
  }
}

/** Which chat a process must be, for `chatProcessAlive` to call it that chat's own: its id and its unit. */
export type ChatIdentity = { chatId: string; unit: string };

/** Whether `vars` (a process's environment, as `NAME=value` entries) names chat `who` and its unit. */
const namesChat = (vars: readonly string[], who: ChatIdentity) => vars.includes(`SOVA_CHAT_ID=${who.chatId}`) && vars.includes(`SOVA_CHAT_UNIT=${who.unit}`);

/** A process's arguments and environment read with no program run: libproc's KERN_PROCARGS2 on macOS under Bun. */
export type ProcArgsReader = (pid: number) => { argv: string[]; env: string[] } | null;
const macProcArgs = (): ProcArgsReader | null => {
  const r = loadLibproc();
  return r?.args ? (pid) => r.args!(pid) : null;
};

/** Whether `pid` is alive and a chat process (never a pid reused by another program, say a
    terminal's pi on the same file): its command from /proc on Linux; elsewhere from libproc (macOS under
    Bun: no `ps`, whose failure under load is what the second look must not depend on), else from `ps`.
    With `who`, also that it is that very chat's own process: its environment (`/proc/<pid>/environ`,
    KERN_PROCARGS2, `ps -E`) names the chat's id and its unit, which no other chat's process does (a unit's
    name carries the state root's hash and the chat's id; a reload's replacement has a unit of its own).
    Unreadable: no (libproc unreadable: `ps` is asked). */
export function chatProcessAlive(pid: number, platform: NodeJS.Platform = process.platform, exec: SyncExec = realSyncExec, who?: ChatIdentity, procRoot = "/proc", procArgs: ProcArgsReader | null = platform === "darwin" ? macProcArgs() : null): boolean {
  try {
    process.kill(pid, 0);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EPERM") return false;
  }
  let command: string;
  if (platform === "linux") {
    try {
      command = readFileSync(join(procRoot, String(pid), "cmdline"), "utf8");
      if (!command.includes("chat-runtime/main.ts")) return false;
      // The environment a process started with: what it later deletes from its own stays here.
      return !who || namesChat(readFileSync(join(procRoot, String(pid), "environ"), "utf8").split("\0"), who);
    } catch {
      return false;
    }
  }
  const read = procArgs?.(pid);
  if (read) return read.argv.join(" ").includes("chat-runtime/main.ts") && (!who || namesChat(read.env, who));
  // `ps -E` prints the process's environment after its command line, one reading for both.
  const r = exec("ps", [...(who ? ["-E", "-ww"] : []), "-o", "command=", "-p", String(pid)]);
  if (r.code !== 0) return false;
  command = r.stdout;
  return command.includes("chat-runtime/main.ts") && (!who || namesChat(command.trim().split(/\s+/), who));
}

export interface ChatLaunch {
  chatId: string;
  sessionPath: string;
  cwd: string;
}

export interface SupervisorDeps {
  driver: Driver;
  /** The chat process's argv and env (`[bun, main.ts]`; `chatEnv` with SOVA_CHAT_*), the build it runs, and
      where it runs (its code generation's copy; default `workdir`). */
  launch(chat: ChatLaunch & { unit: string; sock: string; epoch: number }): { argv: string[]; env: Record<string, string>; build?: string; nice?: number; workdir?: string };
  /** This server's controller epoch (nextEpoch at boot). */
  epoch: number;
  /** A chat process died without saying it exits: called once per death. */
  onDeath?(death: ChatDeath): void | Promise<void>;
  /** The supervisor closed a chat of its own accord (idle). */
  onStopped?(chatId: string, cause: ExitCause): void;
  /** A chat started here ended (or was given up) before its first hello: a spawn failure, logged and
      never a death. The router opens it in the server's process until the server restarts. */
  onBootFailed?(chatId: string, death: ChatDeath): void;
  /** Ask the chat to close (`drain{reason, force:false}`); it re-checks and may refuse. */
  drain?(chatId: string, reason: "idle" | "reload"): Promise<{ ok: boolean }>;
  /** Ask chat `chatId` to let its idle Claude CLI child go (the handle's releaseIdleModelChild). */
  reapClaude?(chatId: string): void | Promise<"released" | "busy" | "none" | void>;
  /** Whether `pid` still runs a chat process (chatProcessAlive: its command line, so never a reused pid); with
      `who`, that chat's very own (its environment names the chat and its unit: never another chat's process). */
  isChatProcess?(pid: number, who?: ChatIdentity): boolean;
  /** Whether a process other than a chat's exiting one still holds the session's writer lock. */
  lockHeld?(sessionPath: string): boolean;
  /** Count `pid` among this server's own chat processes until the returned call (live.ts addOwnPid). */
  ownPid?(pid: number): () => void;
  registryDir?: () => string;
  /** Where unit `unit`'s env file is (default chatEnvFile): removed once the unit's process ended for good. */
  envFile?: (unit: string) => string;
  deathsFile?: () => string;
  socketPath?: (chatId: string, suffix?: string) => string;
  unitPrefix?: string;
  /** 0: never stop an idle chat (default 30 min). */
  idleMs?: number;
  claudeIdleMax?: number;
  /** How long to wait for a started unit's main process, an accepted drain's exit, a predecessor's. */
  startWaitMs?: number;
  /** A process's processor time in seconds (default processCpuSeconds): a start that is alive and using CPU is only slow. */
  cpuSeconds?: (pid: number) => number | null;
  exitWaitMs?: number;
  predecessorWaitMs?: number;
  pollMs?: number;
  /** The chat process's working directory (default the repository root, as for the server: never the chat's own cwd, whose mise config must not pick the runtime). */
  workdir?: string;
  /** Where the watch reads a chat's process itself (`/proc`, Linux only): elsewhere every tick asks the driver. */
  platform?: NodeJS.Platform;
  /** Every start and end of this state root's chat units, told as it happens (project-services/unit-watch.ts over the
      chats' slice), used with systemd on Linux. While it is armed the watch runs on those events and on the chats' own
      deadlines (an idle close, a Claude child's release waited for), never every `watch(ms)`, and asks the driver
      about a chat only once after the events armed; lost, it runs every `watch(ms)` again until they are back. */
  unitWatch?: UnitWatchFactory;
  /** The watch's timers (default setTimeout and setInterval, unref'd); tests step them. */
  timer?: (ms: number, fn: () => void) => () => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

interface Tracked {
  rec: ChatRecord;
  releasePid: () => void;
  idleSince: number | null;
  /** An idle drain is in flight: not asked again. */
  draining: boolean;
  claude: "none" | "idle" | "busy";
  claudeIdleSince: number;
  /** When a release was asked: until the mirror answers, it counts as let go (cleared after 30 s). */
  reaping: number | null;
  /** It said hello on a link (an adopted chat did, to an earlier server): its end is a death, not a failed start. */
  connected: boolean;
  /** Found lost, but its unit outlived the stop (a stop that failed): kept, record and build, and stopped
      again at each watch tick until it is gone; why it was lost. */
  lostDetail: string | null;
  /** Its unit's status read gone while its own process still ran (the second look): said once, until the
      status reads it up again. */
  heldGone: boolean;
}

const isUp = (s: UnitStatus) => s.state === "active" || s.state === "activating";
/** The unit and its main process are gone (a deactivating unit still has its pid). */
const isGone = (s: UnitStatus) => !isUp(s) && s.pid === null;

/** Ticks per second of /proc's utime/stime: USER_HZ, 100 on every Linux Sova runs on (as boot-steps.ts). */
const USER_HZ = 100;

/**
 * A process's processor time in seconds, or null when it can't be read: /proc on Linux, `ps -o time` elsewhere.
 * A start that is alive and using CPU is only slow, never broken code; one that is alive but uses none (waiting
 * on a lock or a socket) is not the CPU's fault and keeps the old handling (§app.chat-processes/supervision).
 */
export function processCpuSeconds(pid: number, platform: NodeJS.Platform = process.platform, exec: SyncExec = realSyncExec, root = "/proc"): number | null {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (platform === "linux") {
    let stat: string;
    try {
      stat = readFileSync(join(root, String(pid), "stat"), "utf8");
    } catch {
      return null;
    }
    // "pid (comm) state ...": comm may hold spaces and parens, so the fields count from the last ")".
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    const utime = Number(fields[11]); // field 14 overall
    const stime = Number(fields[12]); // field 15 overall
    return Number.isFinite(utime) && Number.isFinite(stime) ? (utime + stime) / USER_HZ : null;
  }
  const r = exec("ps", ["-o", "time=", "-p", String(pid)]);
  if (r.code !== 0) return null;
  const m = /^(?:(\d+)-)?(\d+):(\d+)(?:\.(\d+))?$/.exec(r.stdout.trim());
  if (!m) return null;
  return Number(m[1] ?? 0) * 86_400 + Number(m[2]) * 60 + Number(m[3]) + Number(`0.${m[4] ?? "0"}`);
}

/** The cause a chat process logged on its way out (`[chat-runtime] exit <cause> (pid <n>)`, main.ts),
    for process `pid`: an end it announced even when no server was linked to hear its `exit` frame. */
export function announcedExit(lines: readonly string[], pid: number | null): ExitCause | null {
  if (pid === null) return null;
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /\[chat-runtime\] exit (\w+) \(pid (\d+)\)/.exec(lines[i]!);
    if (m && Number(m[2]) === pid) return m[1] as ExitCause;
  }
  return null;
}

/** systemd's own account of how a unit's main process ended, from its journal lines. */
export function exitOfLog(lines: readonly string[]): { exit: number | null; signal: string | null } | null {
  // Back to this run's "Started" line. A main process that ended on its own says so ("Main process
  // exited", then "Failed with result"); a unit that ended cleanly by itself says "Deactivated
  // successfully" (older systemd: "Succeeded."); one stopped by request whose process exited 0 says only
  // "Stopping …" and "Stopped …".
  let failed: string | null = null;
  let stopped = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!;
    if (/: (Deactivated successfully|Succeeded)\.$/.test(line)) return { exit: 0, signal: null };
    const m = /Main process exited, code=(\w+), status=(\d+)(?:\/(\w+))?/.exec(line);
    if (m) return m[1] === "exited" ? { exit: Number(m[2]), signal: null } : { exit: null, signal: m[3] ?? `signal ${m[2]}` };
    const f = /Failed with result '([\w-]+)'/.exec(line);
    if (f) failed ??= f[1]!;
    else if (/^Stopped /.test(line)) stopped = true;
    else if (/^Started /.test(line)) break;
  }
  if (failed) return { exit: null, signal: failed };
  return stopped ? { exit: 0, signal: null } : null;
}

export class ChatSupervisor {
  private chats = new Map<string, Tracked>();
  /** Recorded chats' pids counted as own before they are tracked (claimRecordedChats), by chat id. */
  private claims = new Map<string, Claim>();
  /** Replacement processes' pids counted as own from their start until repoint or stopUnit, by unit. */
  private replacementClaims = new Map<string, Claim>();
  private ticking = false;
  /** A close waited for (an idle close, awaitExit), by chat id, until it is done: a start of the same
      chat waits for it, since its new process would run under the same unit name the close may stop. */
  private closing = new Map<string, Promise<void>>();
  /** When the driver last said each chat's unit was up (check), by chat id: the watch's slow reconcile. */
  private statusAt = new Map<string, number>();
  private skippedEnv = new Set<string>();
  /** Units being started now (spawn until tracked), and reload replacements started and not yet stopped or
      repointed: their env files are never removed. */
  private spawning = new Set<string>();
  private reps = new Set<string>();
  private readonly regDir: () => string;
  private readonly envFileOf: (unit: string) => string;
  private readonly deaths: () => string;
  private readonly sockOf: (chatId: string, suffix?: string) => string;
  private readonly prefix: string;
  private readonly idleMs: number;
  private readonly claudeMax: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly cpuOf: (pid: number) => number | null;
  private readonly log: (line: string) => void;
  constructor(private readonly deps: SupervisorDeps) {
    this.regDir = deps.registryDir ?? registryDir;
    this.envFileOf = deps.envFile ?? chatEnvFile;
    this.deaths = deps.deathsFile ?? deathsFile;
    this.sockOf = deps.socketPath ?? ((id, suffix) => chatSocketPath(id, { suffix }));
    this.prefix = deps.unitPrefix ?? chatUnitPrefix();
    this.idleMs = deps.idleMs ?? IDLE_STOP_MIN * 60_000;
    this.claudeMax = deps.claudeIdleMax ?? CLAUDE_IDLE_MAX;
    this.now = deps.now ?? Date.now;
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.cpuOf = deps.cpuSeconds ?? ((pid) => processCpuSeconds(pid));
    this.log = deps.log ?? ((l) => console.log(`[chat-supervisor] ${l}`));
    for (const [id, c] of preclaimed) this.claims.set(id, c);
    preclaimed.clear();
  }

  /** Count `pid` as own; the call that lets go of it. */
  private own(pid: number | null): () => void {
    return pid && this.deps.ownPid ? this.deps.ownPid(pid) : () => {};
  }
  /** A claim made before tracking ends: kept if `pid` is still the chat's, else let go. */
  private takeClaim(chatId: string, pid: number | null): (() => void) | null {
    const c = this.claims.get(chatId);
    if (!c) return null;
    this.claims.delete(chatId);
    if (c.pid === pid) return c.release;
    c.release();
    return null;
  }

  /** The unit of chat `chatId` (with `suffix`, a reload's replacement). */
  unitOf(chatId: string, suffix = ""): string {
    return `${this.prefix}${idPart(chatId, 36)}${suffix}`;
  }
  private file = (chatId: string) => join(this.regDir(), `${encodeURIComponent(chatId)}.json`);
  private write(rec: ChatRecord) {
    mkdirSync(this.regDir(), { recursive: true, mode: 0o700 });
    const f = this.file(rec.chatId);
    writeFileSync(`${f}.tmp`, `${JSON.stringify(rec)}\n`, { mode: 0o600 });
    renameSync(`${f}.tmp`, f);
  }
  private records(): ChatRecord[] {
    let names: string[];
    try {
      names = readdirSync(this.regDir());
    } catch {
      return [];
    }
    return names.filter((n) => n.endsWith(".json")).flatMap((n) => readRecord(join(this.regDir(), n)) ?? []);
  }
  private track(rec: ChatRecord, connected = true, claimed: (() => void) | null = null): Tracked {
    const before = this.chats.get(rec.chatId);
    const kept = claimed ?? this.takeClaim(rec.chatId, rec.pid);
    // The same process tracked again keeps its count (a release, then an add, would drop it between).
    let releasePid: () => void;
    if (kept) {
      before?.releasePid();
      releasePid = kept;
    } else if (before && before.rec.pid === rec.pid) releasePid = before.releasePid;
    else {
      before?.releasePid();
      releasePid = this.own(rec.pid);
    }
    const t: Tracked = { rec, releasePid, idleSince: null, draining: false, claude: "none", claudeIdleSince: 0, reaping: null, connected, lostDetail: null, heldGone: false };
    this.chats.set(rec.chatId, t);
    this.plan();
    this.pollIfNeeded();
    return t;
  }

  /** The chats this supervisor runs now. */
  list(): ChatRecord[] {
    return [...this.chats.values()].map((t) => t.rec);
  }
  record(chatId: string): ChatRecord | undefined {
    return this.chats.get(chatId)?.rec;
  }

  /**
   * Why chat `chatId`'s process can no longer answer (its unit is gone, its main process ended), or null
   * while it may still start. A start races its answer against this (§app.chat-processes/supervision): a
   * process that already ended fails at once, never after the start's budget. `activating` with no main
   * process yet is not gone: a slow unit may still come up.
   */
  async goneWhy(chatId: string): Promise<string | null> {
    const t = this.chats.get(chatId);
    if (!t) return "its process ended before it answered";
    const st = await this.deps.driver.status(t.rec.unit);
    // Its own process still running is not gone, whatever the status said (the second look, as check's): a start
    // that was handed that process never fails, nor stops it, on one status read that said gone.
    if (!isGone(st) || this.ownProcessRuns(t.rec)) return null;
    const how = st.exit !== undefined && st.exit !== null ? ` (exit ${st.exit})` : st.signal ? ` (${st.signal})` : "";
    return `its process ended before it answered${how}`;
  }

  /** Chat `chatId`'s process's processor time in seconds, or null when it has no process yet or it can't be read. */
  async cpuOfChat(chatId: string): Promise<number | null> {
    const t = this.chats.get(chatId);
    return this.cpuSeconds(t?.rec.pid ?? null);
  }

  /** A process's processor time in seconds, or null when it can't be read (rollout's replacement, which the
      supervisor doesn't track as a chat). */
  cpuSeconds(pid: number | null): number | null {
    if (!pid) return null;
    try {
      return this.cpuOf(pid);
    } catch {
      return null;
    }
  }

  /** Whether `unit` still runs (a reload replacement that is only slow is no code failure). A status that can't
      be read counts as running: never taken for broken code on a doubt. */
  async alive(unit: string): Promise<boolean> {
    try {
      return !isGone(await this.deps.driver.status(unit));
    } catch {
      return true;
    }
  }

  /** Wait until `rec`'s unit and its main process are gone (its own process too, whatever the status says: the
      second look) and the session's writer lock is free; false when it is still there after `ms`. */
  private async waitGone(rec: ChatRecord, ms: number): Promise<boolean> {
    const until = this.now() + ms;
    for (;;) {
      const gone = isGone(await this.deps.driver.status(rec.unit)) && !this.deps.lockHeld?.(rec.sessionPath) && !this.ownProcessRuns(rec);
      if (gone || this.now() >= until) return gone;
      await this.sleep(this.deps.pollMs ?? 100);
    }
  }

  /** Wait until `rec`'s unit no longer runs process `rec.pid` (gone, or another process now: never this one's to
      stop); a unit that reads gone while that very process still runs (the second look) is not gone. False when
      it is still there after `ms`. No pid recorded: until the unit is gone. */
  private async waitProcessGone(rec: ChatRecord, ms: number): Promise<boolean> {
    const { pid } = rec;
    const until = this.now() + ms;
    for (;;) {
      const st = await this.deps.driver.status(rec.unit);
      const gone = (isGone(st) && !this.ownProcessRuns(rec)) || (pid !== null && st.pid !== null && st.pid !== pid);
      if (gone || this.now() >= until) return gone;
      await this.sleep(this.deps.pollMs ?? 100);
    }
  }

  /** Process `rec.pid`'s close: waited for up to 30 s, then its unit stopped, only while the unit still
      runs that process. */
  private async closeProcess(rec: ChatRecord): Promise<void> {
    if (await this.waitProcessGone(rec, this.deps.exitWaitMs ?? EXIT_WAIT_MS)) return;
    const st = await this.deps.driver.status(rec.unit);
    if (rec.pid !== null && st.pid !== null && st.pid !== rec.pid) return this.log(`${rec.unit}: not stopped, it runs another process now (pid ${st.pid}, not ${rec.pid})`);
    await this.deps.driver.stop(rec.unit);
  }

  /** Run `close` (a close of chat `chatId`'s process) with starts of the chat held until it is done, and
      until every other close of the chat still in flight is done too (an idle close and a worker stop's
      awaitExit can overlap): the entry chains them, so it clears only when the last one settles. */
  private holdStarts<T>(chatId: string, close: () => Promise<T>): Promise<T> {
    const p = close();
    const before = this.closing.get(chatId);
    const held = Promise.all([before, p.catch(() => {})]).then(() => {});
    this.closing.set(chatId, held);
    void held.then(() => {
      if (this.closing.get(chatId) === held) this.closing.delete(chatId);
    });
    return p;
  }

  /** Wait, up to `ms`, for a close of chat `chatId` in flight; false when it is still going. */
  private async closed(chatId: string, ms: number): Promise<boolean> {
    const until = this.now() + ms;
    for (;;) {
      const p = this.closing.get(chatId);
      if (!p) return true;
      if (this.now() >= until) return false;
      await Promise.race([p, this.sleep(this.deps.pollMs ?? 100)]);
    }
  }

  /** Start `unit` for `chat` and wait for its main process (until `until`, the start's one deadline, when given);
      the record is the caller's to write. */
  private async spawn(chat: ChatLaunch, unit: string, sock: string, until?: number): Promise<ChatRecord> {
    const { argv, env, build, nice, workdir } = this.deps.launch({ ...chat, unit, sock, epoch: this.deps.epoch });
    // What a unit's env file can't carry is dropped there: said once per name, so a missing variable is visible.
    for (const [k, v] of Object.entries(env))
      if (!envFileKeeps(k, v) && !this.skippedEnv.has(k)) {
        this.skippedEnv.add(k);
        this.log(`env ${k} is not passed to chat processes (${/[\n\r]/.test(v) ? "a value on more than one line" : "not a variable name"})`);
      }
    const rec: ChatRecord = { ...chat, unit, pid: null, sock, epoch: this.deps.epoch, ...(build ? { build } : {}), startedAt: new Date(this.now()).toISOString() };
    this.spawning.add(unit);
    try {
      await this.deps.driver.start({ unit, argv, cwd: workdir ?? this.deps.workdir ?? REPO_ROOT, env, ...(nice ? { nice } : {}) });
    } catch (err) {
      // No unit came of it: the env file the start may have written goes too.
      this.spawning.delete(unit);
      this.dropEnv(unit);
      throw err;
    }
    const budget = this.deps.startWaitMs ?? START_BUDGET_MS;
    const end = this.now() + (until === undefined ? budget : Math.max(0, Math.min(budget, until - this.now())));
    let st = await this.deps.driver.status(unit);
    while (st.pid === null && st.state === "activating" && this.now() < end) {
      await this.sleep(50);
      st = await this.deps.driver.status(unit);
    }
    rec.pid = st.pid;
    return rec;
  }

  /**
   * Start chat `chat.chatId` in a unit of its own; a chat already running is returned as it is. A
   * previous process of the chat still exiting (it said `closed`, `archived` or `reload`) is waited
   * for, up to its own wait, until its unit and the session's writer lock are free. `until`: the
   * start's one deadline (the caller uses it for the socket and the boot too), so the pid wait never
   * runs past it.
   */
  async start(chat: ChatLaunch, opts: { until?: number } = {}): Promise<ChatRecord> {
    // A close of its previous process still waited for (it may stop the unit by name): done first,
    // whether or not that process is still tracked (a link's end forgets it as soon as it exits).
    if (!(await this.closed(chat.chatId, this.deps.predecessorWaitMs ?? PREDECESSOR_WAIT_MS)))
      throw new Error(`The chat's previous process (${this.unitOf(chat.chatId)}) is still closing.`);
    const held = this.chats.get(chat.chatId);
    if (held) {
      const st = await this.deps.driver.status(held.rec.unit);
      if (!held.rec.exiting && isUp(st)) return held.rec;
      // An exiting one is waited for until its own process has ended too (the second look), never started over.
      if (held.rec.exiting && !(await this.waitGone(held.rec, this.deps.predecessorWaitMs ?? PREDECESSOR_WAIT_MS)))
        throw new Error(`The chat's previous process (${held.rec.unit}) is still closing.`);
      // Its unit read gone while its own process still runs (the second look): that process is the chat's.
      const still = (await this.check(chat.chatId)) === "up" ? this.chats.get(chat.chatId) : undefined;
      if (still && !still.rec.exiting) return still.rec;
      // Exiting, and up again by now (a status that read gone, then running): still closing, never a second process.
      if (still) throw new Error(`The chat's previous process (${still.rec.unit}) is still closing.`);
    }
    // A process a previous server left running that this one has not taken back yet (a start asked
    // for before adoption finished): never started twice, and its record never overwritten, or the
    // adoption would find it unrecorded and stop it.
    const prior = held ? null : readRecord(this.file(chat.chatId));
    if (prior && !prior.death && (isUp(await this.deps.driver.status(prior.unit)) || this.ownProcessRuns(prior)))
      throw new Error(`This chat's process (${prior.unit}) is still running from before this server started; it is being taken back.`);
    const unit = this.unitOf(chat.chatId);
    const sock = this.sockOf(chat.chatId);
    // Recorded before the unit exists: a server that dies in between adopts it, or reports it lost.
    this.write({ ...chat, unit, pid: null, sock, epoch: this.deps.epoch, startedAt: new Date(this.now()).toISOString() });
    let rec: ChatRecord;
    try {
      rec = await this.spawn(chat, unit, sock, opts.until);
    } catch (err) {
      this.spawning.delete(unit);
      // The record before this start (a death to deliver, say) stays as it was.
      if (prior) this.write(prior);
      else rmSync(this.file(chat.chatId), { force: true });
      throw err;
    }
    this.write(rec);
    this.track(rec, false);
    this.spawning.delete(unit);
    // The driver said it is up with its main process (spawn's wait): as fresh as a check.
    if (rec.pid === null) await this.check(chat.chatId);
    else this.statusAt.set(chat.chatId, this.now());
    this.plan();
    return rec;
  }

  /** Chat `chatId` said it exits (`exit{cause}`), or is asked to: its end is no death. */
  expectExit(chatId: string, cause: ExitCause): void {
    const t = this.chats.get(chatId);
    if (!t) return;
    t.rec = { ...t.rec, exiting: cause };
    this.write(t.rec);
  }
  /** A drain the chat refused: it keeps running, and its end is a death again. */
  unexpectExit(chatId: string): void {
    const t = this.chats.get(chatId);
    if (!t?.rec.exiting) return;
    const { exiting: _, ...rec } = t.rec;
    t.rec = rec;
    this.write(rec);
  }

  /** Stop chat `chatId` (SIGTERM, then SIGKILL to the whole unit after 30 s) and forget it. */
  async stop(chatId: string, cause: ExitCause = "operator"): Promise<void> {
    const t = this.chats.get(chatId);
    const unit = t?.rec.unit ?? this.unitOf(chatId);
    this.expectExit(chatId, cause);
    await this.deps.driver.stop(unit);
    this.forget(chatId, unit);
    this.log(`${chatId}: stopped (${cause})`);
  }

  /** Chat `chatId`'s process ended for good (or never ran): untracked, its record and its unit's env file
      removed. `unit`: the unit when the chat isn't tracked. */
  private forget(chatId: string, unit?: string) {
    const t = this.chats.get(chatId);
    t?.releasePid();
    this.chats.delete(chatId);
    this.statusAt.delete(chatId);
    rmSync(this.file(chatId), { force: true });
    const ended = t?.rec.unit ?? unit;
    if (ended) this.dropEnv(ended);
    this.plan();
    this.pollIfNeeded();
  }

  /** Whether `unit` may still run, or start, a process of ours: tracked, starting, or a replacement not yet
      stopped or repointed. Its env file is kept. */
  private unitHeld(unit: string): boolean {
    if (this.spawning.has(unit) || this.reps.has(unit) || this.replacementClaims.has(unit)) return true;
    for (const t of this.chats.values()) if (t.rec.unit === unit) return true;
    return false;
  }

  /** Remove `unit`'s env file (it holds the chat's caller key) once its process ended for good. A unit
      still held keeps it: a restart of the same chat reuses the name, and its start writes the file again
      anyway. Never throws. */
  private dropEnv(unit: string): void {
    if (this.unitHeld(unit)) return;
    try {
      rmSync(this.envFileOf(unit), { force: true });
    } catch (err) {
      this.log(`${unit}: its env file could not be removed: ${(err as Error).message}`);
    }
  }

  /**
   * Once a take-back is whole (adopt): remove the env files of this state root's chat units whose process
   * no longer runs. Kept: a unit tracked, starting or a replacement, one a record still names, and any whose
   * end can't be told (not the systemd driver, which alone writes them; the user manager not answering;
   * a status that fails, or says the unit is up or still has its main process). The units removed.
   */
  private async sweepEnv(): Promise<string[]> {
    if (this.deps.driver.id !== "systemd") return [];
    let names: string[];
    try {
      names = readdirSync(dirname(this.envFileOf(`${this.prefix}x`)));
    } catch {
      return [];
    }
    const candidates = names.filter((n) => n.endsWith(".env") && n.startsWith(this.prefix)).map((n) => n.slice(0, -4));
    if (!candidates.length) return [];
    const reachable = await this.deps.driver.available().catch(() => ({ ok: false }));
    if (!reachable.ok) return [];
    const named = new Set(this.records().map((r) => r.unit));
    const removed: string[] = [];
    for (const unit of candidates) {
      if (named.has(unit) || this.unitHeld(unit)) continue;
      const st = await this.deps.driver.status(unit).catch(() => null);
      if (!st || !isGone(st)) continue;
      // A start of it began while the status was read.
      if (this.unitHeld(unit)) continue;
      try {
        rmSync(this.envFileOf(unit), { force: true });
        removed.push(unit);
      } catch (err) {
        this.log(`${unit}: its env file could not be removed: ${(err as Error).message}`);
      }
    }
    return removed;
  }

  /** How `rec`'s unit ended, read now: null when it ended cleanly (exit 0: an operator stop, no death). */
  private async deathOf(rec: ChatRecord, st: UnitStatus): Promise<ChatDeath | null> {
    // This run's lines only (the journal keeps earlier runs of the same unit name).
    const since = Date.parse(rec.startedAt);
    let entries: { t: string; text: string }[] = [];
    const read = async () => {
      entries = await this.deps.driver.logs(rec.unit, LOG_TAIL * 3, Number.isFinite(since) ? since : undefined).catch(() => []);
      return entries.map((l) => l.text);
    };
    // The journal can lag the process's end by a moment: with no account of how it ended yet, read again
    // a few times before calling it lost.
    let logs = await read();
    for (let i = 0; i < JOURNAL_RETRIES && st.exit == null && !announcedExit(logs, rec.pid) && !exitOfLog(logs); i++) {
      await this.sleep(JOURNAL_RETRY_MS);
      logs = await read();
    }
    // It said why it exits, with no server linked to hear it: no death.
    if (announcedExit(logs, rec.pid)) return null;
    // A collected unit is gone at once: its journal still says how its main process ended.
    const said = exitOfLog(logs);
    // A signal the driver saw itself (the detached driver: `SIGKILL`) reads as the journal's (`KILL`).
    const seen = st.signal?.replace(/^SIG/, "") ?? null;
    const exit = seen ? null : (st.exit ?? said?.exit ?? null);
    const signal = seen ?? said?.signal ?? null;
    if (exit === 0 && signal === null) return null;
    const tail = logs.filter((l) => !/(Main process exited|Failed with result|Consumed .* CPU time|^Stopped |^Started |^Stopping |Deactivated successfully)/.test(l)).slice(-LOG_TAIL);
    // When systemd wrote down the end: its "Main process exited" line, else the unit's failing or stopping.
    const last = (re: RegExp) => [...entries].reverse().find((e) => e.t && re.test(e.text))?.t;
    const endedAt = last(/Main process exited/) ?? last(/(Failed with result|^Stopped )/);
    return {
      chatId: rec.chatId,
      sessionPath: rec.sessionPath,
      unit: rec.unit,
      cause: exit === null && signal === null ? "lost" : "crashed",
      exit,
      signal,
      ...(st.detail ? { detail: st.detail } : {}),
      logTail: tail,
      ...(endedAt ? { endedAt } : {}),
      pid: rec.pid,
      at: new Date(this.now()).toISOString(),
    };
  }

  /** Report `rec`'s death once: written to its record and the deaths log first, the record removed once the report was delivered. */
  private async report(rec: ChatRecord, death: ChatDeath, logged = false): Promise<void> {
    // A newer process of the same chat (a worker's crash resume) already took the id: this report is
    // late, and neither its tracking nor its record is touched.
    const now = this.chats.get(rec.chatId);
    if (now && now.rec !== rec && now.rec.startedAt !== rec.startedAt) return this.log(`${rec.chatId}: a late death report of an earlier process, dropped`);
    this.write({ ...rec, death });
    if (!logged) {
      try {
        mkdirSync(dirname(this.deaths()), { recursive: true, mode: 0o700 });
        appendFileSync(this.deaths(), `${JSON.stringify(death)}\n`, { mode: 0o600 });
      } catch (err) {
        this.log(`deaths log: ${(err as Error).message}`);
      }
    }
    this.chats.get(rec.chatId)?.releasePid();
    this.chats.delete(rec.chatId);
    this.statusAt.delete(rec.chatId);
    this.log(`${rec.chatId}: died (${death.cause}${death.exit !== null ? `, exit ${death.exit}` : ""}${death.signal ? `, ${death.signal}` : ""})`);
    try {
      await this.deps.onDeath?.(death);
    } finally {
      rmSync(this.file(rec.chatId), { force: true });
      this.dropEnv(rec.unit);
    }
  }

  /** Chat `chatId` said hello on its link: from now on its end is a death. */
  noteConnected(chatId: string): void {
    const t = this.chats.get(chatId);
    if (t) t.connected = true;
  }

  /** A start that failed before the chat's first hello: forgotten and logged, never a death. */
  private bootFailed(t: Tracked, death: ChatDeath): void {
    this.forget(t.rec.chatId);
    this.log(`${t.rec.chatId}: its process did not start (${death.detail ?? death.cause}${death.exit !== null ? `, exit ${death.exit}` : ""}${death.signal ? `, ${death.signal}` : ""}): ${death.logTail.at(-1) ?? "no output"}`);
    this.deps.onBootFailed?.(t.rec.chatId, death);
  }

  /**
   * The second look before a death: chat `rec`'s recorded process still runs, and is this very chat's own
   * (chatProcessAlive with its identity), whatever its unit's status said. A status read can fail (an
   * unreachable user manager reads as missing, a failed `ps` as an exit); a pid another process took is no
   * sign of this chat. No pid recorded: no (a start that ended before its main process is known).
   */
  private ownProcessRuns(rec: ChatRecord): boolean {
    if (!rec.pid) return false;
    const who = { chatId: rec.chatId, unit: rec.unit };
    try {
      return this.deps.isChatProcess ? this.deps.isChatProcess(rec.pid, who) : chatProcessAlive(rec.pid, process.platform, realSyncExec, who);
    } catch {
      return false;
    }
  }

  /** What a status said, for a log line: `missing`, `failed (exited)`. */
  private static said(st: UnitStatus): string {
    return `${st.state}${st.detail ? ` (${st.detail})` : ""}`;
  }

  /**
   * Look at chat `chatId`'s unit now (the server saw its link close, or the watch ticks). A unit that is
   * gone is an expected end (it said it exits, or exit 0), or a death, reported once; but one whose own
   * process still runs (the second look) is up: no death, and its link may be dialed again.
   */
  async check(chatId: string): Promise<"up" | "ended" | "died" | "boot-failed" | "unknown"> {
    const t = this.chats.get(chatId);
    if (!t) return "unknown";
    const st = await this.deps.driver.status(t.rec.unit);
    if (isUp(st) || st.pid !== null) {
      t.heldGone = false;
      if (this.chats.get(chatId) === t) this.statusAt.set(chatId, this.now());
      // A start whose main process came after spawn stopped waiting: recorded and own from now.
      if (t.rec.pid === null && st.pid !== null && this.chats.get(chatId) === t) {
        const rec = { ...t.rec, pid: st.pid };
        this.write(rec);
        const again = this.track(rec, t.connected);
        again.idleSince = t.idleSince;
        again.claude = t.claude;
      }
      return "up";
    }
    if (this.chats.get(chatId) !== t) return "unknown";
    // The status said gone, but the chat's own process still runs: not gone (statusAt stays as it was, so the
    // watch asks the driver again).
    if (this.ownProcessRuns(t.rec)) {
      if (!t.heldGone) this.log(`${chatId}: its unit ${t.rec.unit} reads ${ChatSupervisor.said(st)}, but its process ${t.rec.pid} still runs; kept, no death`);
      t.heldGone = true;
      return "up";
    }
    const death = t.rec.exiting ? null : await this.deathOf(t.rec, st);
    // Another look (the watch, a link's end) reported it meanwhile, or a new process took the id: once.
    if (this.chats.get(chatId) !== t) return "unknown";
    if (!death) {
      this.forget(chatId);
      return "ended";
    }
    if (!t.connected) {
      this.bootFailed(t, death);
      return "boot-failed";
    }
    await this.report(t.rec, death);
    return "died";
  }

  /** The unit is up but the chat stopped answering (no hello in time, or its link lost for too long): stop it and report it lost (before its first hello, a failed start). */
  async lost(chatId: string, detail: string): Promise<void> {
    const t = this.chats.get(chatId);
    if (!t) return;
    await this.deps.driver.stop(t.rec.unit).catch(() => {});
    // A stop can fail (the user manager, a process it can't end) and the driver may not say: the process
    // is ended only once its unit is gone. Until then the chat stays tracked, its record and the code it
    // runs kept, and is stopped again at the next watch tick; no death is reported.
    const after = await this.deps.driver.status(t.rec.unit).catch(() => null);
    if (this.chats.get(chatId) !== t) return; // reported meanwhile, or a new process took the id
    // A status that says gone may only mean the manager could not be asked (systemctl failing reads as
    // "missing"): the chat's own recorded process still running is not gone either.
    const running = this.ownProcessRuns(t.rec);
    // Its status unknown: the recorded process settles it (no pid recorded: can't tell, kept).
    const gone = !running && (after ? isGone(after) : !!t.rec.pid);
    if (!gone) {
      if (t.lostDetail === null) this.log(`${chatId}: ${detail}, but its unit ${t.rec.unit} is still there after a stop (${after ? `${after.state}${after.pid ? `, pid ${after.pid}` : ""}` : "its status unknown"}); kept, stopped again at the next check`);
      t.lostDetail = detail;
      return;
    }
    const logs = (await this.deps.driver.logs(t.rec.unit, LOG_TAIL).catch(() => [])).map((l) => l.text);
    if (this.chats.get(chatId) !== t) return;
    const death: ChatDeath = { chatId, sessionPath: t.rec.sessionPath, unit: t.rec.unit, cause: "lost", exit: null, signal: null, detail, logTail: logs, pid: t.rec.pid, at: new Date(this.now()).toISOString() };
    // One that never said hello did not start: a failed start, not a death.
    if (!t.connected) return this.bootFailed(t, death);
    await this.report(t.rec, death);
  }

  /**
   * At a server start: take charge of the chat units already running (each recorded chat whose unit
   * is up), report as deaths the recorded chats whose unit is gone (once: a death recorded but not
   * yet delivered is delivered now), and stop units of this state root that no record names (a
   * reload's replacement cut off with its server, too).
   */
  async adopt(): Promise<{ adopted: ChatRecord[]; died: ChatDeath[] }> {
    const adopted: ChatRecord[] = [];
    const died: ChatDeath[] = [];
    const named = new Set<string>();
    for (const rec of this.records()) {
      named.add(rec.unit);
      if (this.chats.has(rec.chatId)) continue;
      if (rec.death) {
        died.push(rec.death);
        await this.report(rec, rec.death, true);
        continue;
      }
      const st = await this.deps.driver.status(rec.unit);
      // A unit that reads gone while the chat's own recorded process still runs is taken back, never a death.
      const runs = !isUp(st) && this.ownProcessRuns(rec);
      if (runs) this.log(`${rec.chatId}: its unit ${rec.unit} reads ${ChatSupervisor.said(st)}, but its process ${rec.pid} still runs; taken back`);
      if (isUp(st) || runs) {
        const fresh = { ...rec, pid: st.pid ?? rec.pid };
        if (fresh.pid !== rec.pid) this.write(fresh);
        this.track(fresh);
        adopted.push(fresh);
        continue;
      }
      const death = rec.exiting ? null : await this.deathOf(rec, st);
      if (!death) {
        rmSync(this.file(rec.chatId), { force: true });
        this.dropEnv(rec.unit);
        continue;
      }
      died.push(death);
      await this.report(rec, death);
    }
    // Claims of chats not adopted (gone, dead, no longer recorded): no process of ours.
    for (const [id, c] of this.claims)
      if (!this.chats.has(id)) {
        c.release();
        this.claims.delete(id);
      }
    // A unit recorded or started since the list above was read (a start made while this adoption ran) is ours too.
    for (const rec of this.records()) named.add(rec.unit);
    for (const t of this.chats.values()) named.add(t.rec.unit);
    for (const unit of this.replacementClaims.keys()) named.add(unit);
    for (const unit of await this.deps.driver.units(this.prefix).catch(() => [] as string[])) {
      if (named.has(unit)) continue;
      // A process still running that no chat records is stopped, and said; what is left of one that
      // already ended (the detached driver keeps its file) is only cleared away.
      const st = await this.deps.driver.status(unit).catch(() => null);
      if (st && (isUp(st) || st.pid !== null)) this.log(`${unit}: no chat records it; stopping it`);
      await this.deps.driver.stop(unit).catch(() => {});
      this.dropEnv(unit);
    }
    // Env files no running chat needs: one per unit that ever ran, an earlier server's included.
    try {
      const swept = await this.sweepEnv();
      if (swept.length) this.log(`removed the env files of ${swept.length} chat units no longer running`);
    } catch (err) {
      this.log(`env files: the sweep failed (${(err as Error).message})`);
    }
    return { adopted, died };
  }

  /**
   * Stop every chat process this supervisor's records name, and every unit of its prefix, adopting
   * none. The records it stopped.
   */
  async stopAll(cause: ExitCause = "operator"): Promise<ChatRecord[]> {
    const recs = this.records();
    for (const rec of recs) {
      if (this.chats.has(rec.chatId)) this.expectExit(rec.chatId, cause);
      await this.deps.driver.stop(rec.unit).catch(() => {});
      this.forget(rec.chatId, rec.unit);
    }
    for (const unit of await this.deps.driver.units(this.prefix).catch(() => [] as string[])) {
      await this.deps.driver.stop(unit).catch(() => {});
      this.dropEnv(unit);
    }
    for (const [id, c] of this.claims) {
      c.release();
      this.claims.delete(id);
    }
    return recs;
  }

  /** Chat `chatId`'s mirror: idle (quiet, whether or not a tab has it open) since `since`, or not. */
  noteIdle(chatId: string, idle: boolean, since?: number): void {
    const t = this.chats.get(chatId);
    if (!t) return;
    if (!idle) t.idleSince = null;
    // A later `since` while idle: a turn too short for any mirror to show it running.
    else if (t.idleSince === null || (since !== undefined && since > t.idleSince)) t.idleSince = since ?? this.now();
    this.plan();
  }

  /** Chat `chatId`'s Claude CLI child: none, idle (kept for the next turn) or busy (never reaped). */
  noteClaude(chatId: string, state: "none" | "idle" | "busy"): void {
    const t = this.chats.get(chatId);
    if (!t) return;
    if (state === "idle" && t.claude !== "idle") t.claudeIdleSince = this.now();
    t.claude = state;
    t.reaping = null;
    this.capClaude();
    this.plan();
  }

  /** Beyond the cap, the idle Claude children idle longest are let go; busy ones never. */
  private capClaude(): void {
    const idle = [...this.chats.entries()].filter(([, t]) => t.claude === "idle" && t.reaping === null).sort((a, b) => a[1].claudeIdleSince - b[1].claudeIdleSince);
    for (let i = 0; i < idle.length - this.claudeMax; i++) {
      const [id, t] = idle[i]!;
      const asked = this.now();
      t.reaping = asked;
      // A release that failed, or found no idle child, must not keep the chat out of the count: the
      // cap would let one more go than needed.
      const unmark = (claude?: "busy" | "none") => {
        if (this.chats.get(id) !== t || t.reaping !== asked) return;
        t.reaping = null;
        if (claude) t.claude = claude;
      };
      let asking: ReturnType<NonNullable<SupervisorDeps["reapClaude"]>>;
      try {
        asking = this.deps.reapClaude?.(id);
      } catch {
        unmark();
        continue;
      }
      Promise.resolve(asking).then(
        (r) => (r === "busy" || r === "none" ? unmark(r) : undefined),
        () => unmark(),
      );
    }
  }

  /**
   * Close an idle chat through its drain: the chat re-checks that it is quiet (an open tab doesn't count).
   * A refusal restarts its idle clock; an accepted drain is waited for 30 s, then the unit is stopped.
   */
  private idleStop(chatId: string, t: Tracked): Promise<void> {
    return this.holdStarts(chatId, () => this.idleClose(chatId, t));
  }
  private async idleClose(chatId: string, t: Tracked): Promise<void> {
    if (!this.deps.drain) return;
    t.draining = true;
    try {
      this.expectExit(chatId, "idle");
      const r = await this.deps.drain(chatId, "idle").catch(() => ({ ok: false }));
      if (!r.ok) {
        this.unexpectExit(chatId);
        t.idleSince = null;
        return;
      }
      await this.closeProcess(t.rec);
      if (this.chats.get(chatId) !== t) return;
      // Its own process outlived the close (a stop the manager didn't carry out): kept, its record too, until the
      // watch sees it end (it said it exits: no death), and a start waits for it as for any closing process.
      if (this.ownProcessRuns(t.rec)) this.log(`${chatId}: closed (idle), but its process ${t.rec.pid} still runs; kept until it ends`);
      else {
        this.forget(chatId);
        this.log(`${chatId}: closed (idle)`);
      }
      this.deps.onStopped?.(chatId, "idle");
    } finally {
      t.draining = false;
    }
  }

  /**
   * The watch's fast look, with no program started: chat `chatId`'s recorded process still runs
   * `chat-runtime/main.ts` inside its unit (its cgroup, or its detached session), and the driver said
   * the unit was up less than RECONCILE_MS ago. Anything else (no pid yet, the process gone or someone
   * else's, an old answer, not Linux) asks the driver now, as `check` does.
   */
  private looksUp(chatId: string, t: Tracked): boolean {
    const pid = t.rec.pid;
    if (!pid || (this.deps.platform ?? process.platform) !== "linux") return false;
    const at = this.statusAt.get(chatId);
    if (at === undefined || (this.now() - at >= RECONCILE_MS && !this.toldOf(t, at))) return false;
    try {
      return this.deps.driver.owns(t.rec.unit, pid) && (this.deps.isChatProcess ?? chatProcessAlive)(pid);
    } catch {
      return false;
    }
  }

  /** One pass of the watch: deaths are reported, and chats idle for the whole idle time are asked to close. */
  async tick(): Promise<void> {
    if (this.ticking) {
      this.tickAgain = true;
      return;
    }
    this.ticking = true;
    this.tickAgain = false;
    if (this.chats.size > 0) noteTimerWork("chat supervisor watch");
    try {
      for (const [id, t] of [...this.chats]) {
        if (t.lostDetail !== null) {
          await this.lost(id, t.lostDetail);
          continue;
        }
        // Each chat this pass looks at (the read-out bounds the driver's reads by it).
        noteCall("chat supervisor chat look");
        if (t.draining || (!this.looksUp(id, t) && (await this.check(id)) !== "up")) continue;
        if (t.reaping !== null && this.now() - t.reaping >= REAP_WAIT_MS) {
          t.reaping = null;
          this.capClaude();
        }
        // Never on a status that read gone while its own process ran (the second look): it waits for one that reads it up.
        if (this.idleMs > 0 && !t.heldGone && !t.rec.exiting && t.idleSince !== null && this.now() - t.idleSince >= this.idleMs) await this.idleStop(id, t);
      }
    } finally {
      this.ticking = false;
    }
    // A unit started or ended during the pass: another follows it.
    if (this.tickAgain && this.told()) this.soon(UNIT_LOOK_DELAY_MS);
    else this.plan();
  }

  // ---- reload replacements (rollout.ts) ---------------------------------------------------------

  private replacements = 0;
  /**
   * Start a replacement process for chat `chatId` beside its current one (unit `…-r<epoch>-<n>`, its own
   * socket): not recorded, never opened yet. The name carries this server's epoch: a chat reloaded in an
   * earlier server life runs as that life's replacement, and a counter alone would name its live unit and
   * socket again.
   */
  async startReplacement(chatId: string, until?: number): Promise<ChatRecord> {
    const t = this.chats.get(chatId);
    if (!t) throw new Error(`chat ${chatId} has no process`);
    const suffix = `-r${this.deps.epoch.toString(36)}-${++this.replacements}`;
    const unit = this.unitOf(chatId, suffix);
    let rep: ChatRecord;
    try {
      rep = await this.spawn({ chatId, sessionPath: t.rec.sessionPath, cwd: t.rec.cwd }, unit, this.sockOf(chatId, suffix), until);
    } finally {
      this.spawning.delete(unit);
    }
    // Its env file stays until it is stopped unused or the chat runs in it (repoint).
    this.reps.add(unit);
    // Its own from its start: it opens the chat (and writes its live record) before the repoint.
    if (rep.pid) this.replacementClaims.set(rep.unit, { pid: rep.pid, release: this.own(rep.pid) });
    return rep;
  }
  /** Stop a replacement that is not used; never a unit a chat runs in now. */
  async stopUnit(unit: string): Promise<void> {
    if ([...this.chats.values()].some((t) => t.rec.unit === unit)) {
      this.log(`not stopping ${unit}: a chat runs in it`);
      return;
    }
    await this.deps.driver.stop(unit).catch(() => {});
    this.replacementClaims.get(unit)?.release();
    this.replacementClaims.delete(unit);
    this.reps.delete(unit);
    this.dropEnv(unit);
  }
  /** Wait for chat `chatId`'s current process to exit (30 s), then stop what is left of it. */
  async awaitExit(chatId: string): Promise<void> {
    const t = this.chats.get(chatId);
    if (!t) return;
    await this.holdStarts(chatId, () => this.closeProcess(t.rec));
  }
  /** Wait up to 10 s until no process holds `sessionPath`'s writer lock (a stale one, of a dead pid, counts as free). */
  async waitUnlocked(sessionPath: string): Promise<boolean> {
    const until = this.now() + (this.deps.predecessorWaitMs ?? PREDECESSOR_WAIT_MS);
    for (;;) {
      if (!this.deps.lockHeld?.(sessionPath)) return true;
      if (this.now() >= until) return false;
      await this.sleep(this.deps.pollMs ?? 100);
    }
  }
  /** Chat `chatId` now runs in `rep` (its old process gone): the record and the own pid follow. */
  repoint(chatId: string, rep: ChatRecord): void {
    const before = this.chats.get(chatId)?.rec.unit;
    this.write(rep);
    const c = this.replacementClaims.get(rep.unit);
    this.replacementClaims.delete(rep.unit);
    if (c && c.pid !== rep.pid) c.release();
    this.track(rep, true, c && c.pid === rep.pid ? c.release : null);
    this.reps.delete(rep.unit);
    // The process it replaces is gone (awaitExit): its unit's env file goes.
    if (before && before !== rep.unit) this.dropEnv(before);
  }

  /** Stops the watch's poll (every `watch(ms)`), while it polls. */
  private timer: (() => void) | null = null;
  private watchMs = 2_000;
  private watching = false;
  private tickAgain = false;
  /** The chat units' events, while the watch runs with them (systemd on Linux). */
  private events: UnitWatch | null = null;
  /** Since when the events have been armed without a break: a chat the driver said was up since then, in a unit the
      events cover, ends only with an event. Null while they are not armed. */
  private armedSince: number | null = null;
  /** The watch's next pass while it runs on events, and when it is due. */
  private due: { at: number; cancel: () => void } | null = null;

  /**
   * Run the watch until `unwatch`: on the chat units' events where they are armed (see SupervisorDeps.unitWatch),
   * else every `ms`.
   */
  watch(ms = idlePeriod(2_000)): void {
    if (this.watching) return;
    this.watching = true;
    this.watchMs = ms;
    const linux = (this.deps.platform ?? process.platform) === "linux";
    if (this.deps.unitWatch && this.deps.driver.id === "systemd" && linux) {
      this.events = this.deps.unitWatch({
        onChange: (units) => {
          if (!units.length || units.some((u) => u.startsWith(this.prefix))) this.soon(UNIT_LOOK_DELAY_MS);
        },
        onArmed: (armed, why) => this.armed(armed, why),
      });
      if (this.events.armed) {
        this.armedSince = this.now();
        // Each chat asked about once under the events (what ended before they armed), then only on an event.
        this.soon(0);
        return;
      }
      this.log(`watch: no chat unit events here${this.events.why ? ` (${this.events.why})` : ""}; it looks every ${ms / 1000} s while a chat runs`);
    }
    this.pollIfNeeded();
  }
  unwatch(): void {
    this.watching = false;
    this.stopPoll();
    this.due?.cancel();
    this.due = null;
    this.events?.close();
    this.events = null;
    this.armedSince = null;
  }
  /** The poll runs while the watch polls (no unit events) and a chat is tracked: with none, nothing to look at, so no
      timer; the next chat tracked (a start, an adoption, a reload's repoint) starts it again. */
  private pollIfNeeded(): void {
    if (this.watching && !this.told() && this.chats.size > 0) this.poll();
    else this.stopPoll();
  }
  private poll(): void {
    if (this.timer) return;
    const pass = () => void this.tick().catch((err) => this.log(`watch: ${(err as Error).message}`));
    if (this.deps.timer) {
      const timer = this.deps.timer;
      let cancel = () => {};
      const next = () => {
        cancel = timer(this.watchMs, () => {
          next();
          pass();
        });
      };
      next();
      this.timer = () => cancel();
      return;
    }
    const h = setInterval(pass, this.watchMs);
    h.unref();
    this.timer = () => clearInterval(h);
  }
  private stopPoll(): void {
    this.timer?.();
    this.timer = null;
  }
  private armed(armed: boolean, why: string): void {
    if (!this.watching) return;
    if (armed) {
      this.log(`watch: chat unit events are back (${why}); it runs on them again`);
      this.stopPoll();
      this.armedSince = this.now();
      this.soon(0);
    } else {
      this.log(`watch: chat unit events stopped (${why}); it looks every ${this.watchMs / 1000} s until they are back`);
      this.armedSince = null;
      this.due?.cancel();
      this.due = null;
      this.pollIfNeeded();
    }
  }
  /** The watch runs on the units' events now. */
  private told(): boolean {
    return this.armedSince !== null && !!this.events?.armed;
  }
  /** Whether chat `t`'s end would be told: the driver said it was up (`at`) since the events armed, in a unit they cover. */
  private toldOf(t: Tracked, at: number): boolean {
    return this.told() && at >= this.armedSince! && this.events!.covers(t.rec.unit);
  }
  /** A pass within `ms` (one due sooner stands; one under way is followed by another). */
  private soon(ms: number): void {
    if (!this.told()) return;
    if (this.ticking) {
      this.tickAgain = true;
      return;
    }
    const at = this.now() + ms;
    if (this.due && this.due.at <= at) return;
    this.schedule(at);
  }
  private schedule(at: number): void {
    this.due?.cancel();
    const timer =
      this.deps.timer ??
      ((ms: number, fn: () => void) => {
        const h = setTimeout(fn, ms);
        h.unref();
        return () => clearTimeout(h);
      });
    const now = this.now();
    const wait = Math.min(MAX_TIMER_MS, Math.max(0, at - now));
    const fireAt = now + wait;
    const due = {
      at: fireAt,
      cancel: timer(wait, () => {
        if (this.due === due) this.due = null;
        if (fireAt < at && this.now() < at) {
          this.plan();
          return;
        }
        void this.tick().catch((err) => this.log(`watch: ${(err as Error).message}`));
      }),
    };
    this.due = due;
  }
  /**
   * While the watch runs on events: its next pass at the soonest of each chat's own deadline (its idle close, a
   * Claude child's release waited for), or a poll's `ms` for a chat the events can't speak for yet (no main process
   * known, not asked about since they armed, in a unit they don't cover, a lost one's stop to retry). None: no pass
   * until an event. Never cancels a pass already planned.
   */
  private plan(): void {
    if (!this.told() || this.ticking) return;
    const now = this.now();
    let next = Number.POSITIVE_INFINITY;
    for (const [id, t] of this.chats) {
      const at = this.statusAt.get(id);
      if (t.lostDetail !== null || !t.rec.pid || at === undefined || !this.toldOf(t, at)) next = Math.min(next, now + this.watchMs);
      if (t.reaping !== null) next = Math.min(next, t.reaping + REAP_WAIT_MS);
      if (this.idleMs > 0 && !t.rec.exiting && !t.draining && t.idleSince !== null) next = Math.min(next, t.idleSince + this.idleMs);
    }
    // A pass planned sooner stands (an event's among them); one planned later than needed is only a pass that finds nothing.
    if (next === Number.POSITIVE_INFINITY || (this.due && this.due.at <= next)) return;
    this.schedule(Math.max(next, now));
  }

  /** At server shutdown: stop watching and let go of the chats, which keep running. Their pids stay
      this server's own until it exits: a server-hosted call still running in the stop (a session
      message) must never take a chat process for a terminal holding its file. */
  detach(): void {
    this.unwatch();
    this.chats.clear();
    this.statusAt.clear();
  }
}
