import { execFile, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { setPriority } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { GiveUpView } from "../../shared/project-contract";
import { REAL_TREE, sliceTree } from "../agent-slices";
import { macCpu } from "../agent-cpu-mac";
import { qosArgv, qosOn } from "../agent-cpu-mac/qos";
import { closeNotes, forgetSession, openNotes, readSessions, sessionsDirOf } from "../agent-cpu-mac/sessions";
import type { UnitReg } from "../agent-cpu-mac/throttler";
import { processFacts } from "../../pi-config/extensions/process-facts/process-facts.ts";
import { hostProcTable, procfsTable, unitMembers, type ProcTable } from "./proctable";
import { logsDir, procsDir } from "./store";
import { noteRead } from "../idle-readout";
import { RepeatLog } from "../repeat-log";

/**
 * Who runs a service's processes (§app.project-services/supervisor). Exactly one driver owns each
 * process: systemd transient user units, or a detached session of its own per unit (adapters.ts
 * picks one). Everything by argv, never a shell. Nothing here touches a unit or process it was not
 * asked about by name.
 */

export interface UnitSpec {
  unit: string;
  argv: string[];
  cwd: string;
  env: Record<string, string>;
  /** The niceness its processes start at (a worker chat's), else the caller's. */
  nice?: number;
}

export type UnitState = "active" | "activating" | "inactive" | "failed" | "missing";
export interface UnitStatus {
  state: UnitState;
  pid: number | null;
  /** The main process's exit status, when it ended. */
  exit?: number | null;
  /** The signal that ended the main process (`SIGKILL`), when the driver saw it. */
  signal?: string;
  detail?: string;
  /** The restart limit gave up on it (§app.project-services/supervisor): systemd's own start limit stopped it
      (start-limit-hit), or the detached driver's watch did. Not started again until someone starts it (up, apply). */
  gaveUp?: true;
  /** The detached driver's record of that give-up, which holds through a server restart. */
  giveUp?: GiveUpView;
  /** The detached driver's count: its failures in a row now, while it waits for or is in its next try. */
  failuresInRow?: number;
  /** systemd's facts the restart limit counts from (the engine's watch, restart-limit.ts). */
  restarts?: RestartFacts;
}

/** What systemd says of a restarted unit's failures (`systemctl show`), counted by the engine's watch. */
export interface RestartFacts {
  /** `NRestarts`: the automatic restarts since it was started. */
  restarts: number;
  /** Its last run failed and it has not started again yet: waiting to (auto-restart), or left failed. */
  failing: boolean;
  /** systemd's own start limit stopped it (`Result=start-limit-hit`). */
  limitHit: boolean;
  /** When its current or last run started (ms), null when unknown. */
  startAt: number | null;
  /** When its last run ended (ms), null when unknown; before `startAt` while a later run is under way. */
  exitAt: number | null;
  /** That run's exit code; null when a signal ended it or none is known. */
  exit: number | null;
  /** `StartLimitBurst`: the starts its own start limit allows. */
  burst: number;
}

/** The delay before a failed service is started again, in seconds (systemd's `RestartSec=`, the detached driver's default). */
export const RESTART_SEC = 2;
/** After this many failed starts in a row, however long each ran before it failed, a unit is left failed (gave up). */
export const RESTART_BURST = 5;
/** A run that lasted this long before it failed counts as having stayed up: its failure starts a fresh count. */
export const STABLE_RUN_SEC = 60;
/** The restart watch's tick for a restart delay: at most a second. */
export const restartTickMs = (restartMs: number) => Math.max(100, Math.min(restartMs, 1_000));
/**
 * systemd's start limit for a restarted unit (pure, for tests). systemd counts starts within a fixed
 * interval, never failures in a row, and has no reset for a run that stayed up; this interval comes as
 * close as it allows. RESTART_BURST failed runs, each shorter than STABLE_RUN_SEC, and their restart
 * delays span less than RESTART_BURST * (RestartSec + STABLE_RUN_SEC), so the start after the last of
 * them falls inside the interval and is refused (start-limit-hit): it gives up after the 5th failure in
 * a row however slowly each failed (a fixed 30 s interval let a service that ran 4 s restart forever).
 * A service that runs at least STABLE_RUN_SEC before each failure fits at most RESTART_BURST starts in
 * the interval and never hits it. Where quick failures and long runs mix inside one interval, systemd
 * can give up sooner than the detached driver's count would.
 */
export const startLimitIntervalSec = () => RESTART_BURST * (RESTART_SEC + STABLE_RUN_SEC);
/** After this many failures within any hour, its quick ones included, a unit is given up on too. */
export const HOURLY_LIMIT = 10;
export const HOUR_MS = 3_600_000;
/** What a gave-up unit's status says (§app.project-services/status-logs). */
export function giveUpDetail(g: Pick<GiveUpView, "rule" | "tries">): string {
  const why =
    g.rule === "in-a-row"
      ? `failed ${g.tries} times in a row and stopped retrying`
      : g.rule === "in-an-hour"
        ? `failed ${g.tries} times in an hour and stopped retrying`
        : `stopped by the system limit after ${g.tries} tries`;
  return `${why}; it waits to be started again`;
}

export interface RunOnceResult {
  code: number | null;
  timedOut: boolean;
  ms: number;
  /** Processes it left behind (killed with it). */
  leftover?: number;
  /** Its memory peak in bytes (systemd's summary, or the detached driver's sampled resident memory); null when unknown. */
  peakBytes?: number | null;
  /** It was stopped because the caller aborted. */
  aborted?: boolean;
  /** The supervisor could not start it at all (systemd-run's own message, or the spawn error): nothing ran, and `code` is null. */
  launchError?: string;
}

/** A waited-for run: killed whole at `timeoutSec`, or when `signal` aborts. */
export type OnceSpec = UnitSpec & { timeoutSec: number; signal?: AbortSignal };

/** The supervisor adapters (adapters.ts): `launchd` is a reserved slot with no driver yet. */
export type DriverId = "systemd" | "detached" | "launchd";

export interface Driver {
  readonly id: DriverId | "none";
  available(): Promise<{ ok: boolean; detail: string }>;
  start(spec: UnitSpec): Promise<void>;
  stop(unit: string): Promise<void>;
  status(unit: string): Promise<UnitStatus>;
  signal(unit: string, sig: string): Promise<void>;
  /** Whether `pid` runs inside `unit`. */
  owns(unit: string, pid: number): boolean;
  /** Every live pid inside `unit`. */
  pids(unit: string): number[];
  /** The unit's last `lines` lines; with `sinceMs`, only those of runs since then (a waited-for run's output starts fresh with the detached driver). */
  logs(unit: string, lines: number, sinceMs?: number): Promise<LogLine[]>;
  /** The same lines, with where the unit's last start is among them (extensions' programs). */
  runLogs?(unit: string, lines: number): Promise<RunLog>;
  /** Run to completion (a hook, setup, build step or test run), killed whole at `timeoutSec` or when `signal` aborts. */
  runOnce(spec: OnceSpec): Promise<RunOnceResult>;
  /** The units (running, or recorded) whose name starts with `prefix`. */
  units(prefix: string): Promise<string[]>;
  /** At a server start, after reconcile: take charge of the units already running (the detached driver's restart watch). */
  adopt?(): Promise<void>;
  /** systemd only: each named unit's status with its restart facts, in one read; null when this driver has none. */
  restartFacts?(units: string[]): Promise<Map<string, UnitStatus> | null>;
}

export class DriverError extends Error {}

export interface LogLine {
  t: string;
  text: string;
}

/** A unit's last lines, told apart by its last start. */
export interface RunLog {
  log: LogLine[];
  /** Where in `log` the lines since its last start begin: 0 when all are, its length when none is; null when that can't be told. */
  from: number | null;
  /** The program itself has written nothing since then (the service manager's own lines don't count). */
  silent: boolean;
}

interface JournalLine extends LogLine {
  /** The run (systemd's invocation) it belongs to; undefined when the journal doesn't say. */
  run?: string;
  /** Written by the unit itself, not by the service manager about it. */
  own: boolean;
}

/** `journalctl -o json`'s lines, oldest first; what isn't one is left out (pure, for tests). */
export function parseJournal(text: string): JournalLine[] {
  const out: JournalLine[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line) as { __REALTIME_TIMESTAMP?: string; MESSAGE?: unknown; _SYSTEMD_INVOCATION_ID?: string; USER_INVOCATION_ID?: string };
      const msg = typeof e.MESSAGE === "string" ? e.MESSAGE : Array.isArray(e.MESSAGE) ? Buffer.from(e.MESSAGE as number[]).toString("utf8") : "";
      const t = e.__REALTIME_TIMESTAMP ? new Date(Number(BigInt(e.__REALTIME_TIMESTAMP) / 1000n)).toISOString() : "";
      // The manager's lines about a unit name its run in USER_INVOCATION_ID; the unit's own come under their own.
      const run = e.USER_INVOCATION_ID ?? e._SYSTEMD_INVOCATION_ID;
      out.push({ t, text: msg, own: !e.USER_INVOCATION_ID, ...(run ? { run } : {}) });
    } catch {
      // not a journal line
    }
  }
  return out;
}

/** The journal's lines told apart by the last run: the one seen first latest, since a stopped run's last words can
    come after the next one's start. Those go before it (pure, for tests). */
export function lastRunOf(lines: readonly JournalLine[]): RunLog {
  const plain = (l: JournalLine): LogLine => ({ t: l.t, text: l.text });
  const run = [...new Set(lines.flatMap((l) => l.run ?? []))].at(-1);
  if (run === undefined || lines.some((l) => l.run === undefined)) return { log: lines.map(plain), from: lines.length ? null : 0, silent: !lines.length };
  const before = lines.filter((l) => l.run !== run);
  const since = lines.filter((l) => l.run === run);
  return { log: [...before, ...since].map(plain), from: before.length, silent: !since.some((l) => l.own) };
}

// ---- helpers --------------------------------------------------------------------------------------

export interface Exec {
  (file: string, args: string[], opts?: { timeoutMs?: number }): Promise<{ code: number; stdout: string; stderr: string }>;
}

export const realExec: Exec = (file, args, opts = {}) =>
  new Promise((done) => {
    execFile(file, args, { timeout: opts.timeoutMs ?? 30_000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === "number" ? ((err as { code: number }).code) : 127) : 0;
      done({ code, stdout: String(stdout), stderr: String(stderr || (err && !stdout && !stderr ? err.message : "")) });
    });
  });

// ---- systemd ------------------------------------------------------------------------------------

/** The project services' slice: the agents' parent's services leaf (server/agent-slices.ts),
    `sova-agents-services.slice`; `SOVA_SERVICES_SLICE` names another. */
export const SLICE = REAL_TREE.services;

/** How a long-running unit is made, for a caller other than project services (the chat supervisor):
    its slice, its stop grace, and `restart: false` for no `Restart=` (the caller decides restarts). */
export interface SystemdUnitOptions {
  slice?: string;
  timeoutStopSec?: number;
  restart?: boolean;
  /** The unit's env goes in this file (mode 0600, written at start) as `EnvironmentFile=`, never in
      systemd-run's argv, which every user on the host can read. */
  envFile?: (unit: string) => string;
  /** More `--property=` assignments for a long-running unit (the tunnels' stop hook and restart policy), each
      already in systemd's own syntax. */
  properties?: (unit: string) => string[];
}

/** Whether an `EnvironmentFile=` can carry `name=value`: a variable name, and a value on one line. */
export const envFileKeeps = (name: string, value: string): boolean => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !/[\n\r]/.test(value);

/** An `EnvironmentFile=` body for `env`: one single-quoted assignment per line, double-quoted with
    backslash escapes when the value holds a single quote. A name that is no variable name, or a value
    with a line break, is left out (pure, for tests). */
export function envFileText(env: Record<string, string>): string {
  const lines: string[] = [];
  for (const k of Object.keys(env).sort()) {
    const v = env[k]!;
    if (!envFileKeeps(k, v)) continue;
    lines.push(v.includes("'") ? `${k}="${v.replace(/[\\"$`]/g, (c) => "\\" + c)}"` : `${k}='${v}'`);
  }
  return lines.length ? `${lines.join("\n")}\n` : "";
}

/** The `systemd-run` argv that starts `spec` as a transient user service (pure, for tests). A waited-for run is
    not `--quiet`: its summary on exit carries the memory peak. A restarted service carries its start limit
    (RESTART_BURST starts within startLimitIntervalSec), so a quick crash loop also ends while the server is down, and no
    `--collect`: a unit that hit it stays loaded as failed (start-limit-hit) until the server's restart-limit watch
    records the give-up and stops it (restart-limit.ts).
    A command named by a relative path
    (`.sova/bin/setup`) is made absolute against `cwd`: systemd-run resolves it against its own
    directory, not the unit's, and refuses to start the unit when it is not there. */
export function systemdRunArgv(spec: UnitSpec, once?: { timeoutSec: number }, unitOpts: SystemdUnitOptions = {}): string[] {
  const restarts = !once && unitOpts.restart !== false;
  const a = ["--user", `--unit=${spec.unit}`, `--slice=${unitOpts.slice ?? SLICE}`, ...(restarts ? [] : ["--collect"]), ...(once ? [] : ["--quiet"]), `--working-directory=${spec.cwd}`, "--property=StandardInput=null"];
  if (once) a.push("--wait", "--property=KillMode=control-group", `--property=RuntimeMaxSec=${once.timeoutSec}`);
  else {
    a.push("--property=KillMode=mixed", `--property=TimeoutStopSec=${unitOpts.timeoutStopSec ?? 15}`);
    if (restarts)
      a.push(
        "--property=Restart=on-failure",
        `--property=RestartSec=${RESTART_SEC}`,
        `--property=StartLimitIntervalSec=${startLimitIntervalSec()}`,
        `--property=StartLimitBurst=${RESTART_BURST}`,
      );
    for (const p of unitOpts.properties?.(spec.unit) ?? []) a.push(`--property=${p}`);
  }
  if (spec.nice) a.push(`--property=Nice=${spec.nice}`);
  if (unitOpts.envFile) a.push(`--property=EnvironmentFile=${unitOpts.envFile(spec.unit)}`);
  else for (const k of Object.keys(spec.env).sort()) a.push(`--setenv=${k}=${spec.env[k]}`);
  const [cmd, ...args] = spec.argv;
  a.push("--", ...(cmd !== undefined && cmd.includes("/") && !isAbsolute(cmd) ? [resolve(spec.cwd, cmd), ...args] : spec.argv));
  return a;
}

/** What a service unit's status reads from `systemctl show` (with `--timestamp=us+utc`). */
export const SHOW_PROPERTIES = "Id,LoadState,ActiveState,SubState,MainPID,ExecMainStatus,ExecMainCode,Result,NRestarts,ExecMainStartTimestamp,ExecMainExitTimestamp,StartLimitBurst";

/** A `--timestamp=us+utc` time (`Sun 2026-11-22 07:15:40.123456 UTC`) in ms; null when unset (pure, for tests). */
export function parseUsUtc(v: string | undefined): number | null {
  const m = /(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(?:\.(\d+))? UTC$/.exec(v?.trim() ?? "");
  if (!m) return null;
  const ms = Date.parse(`${m[1]}T${m[2]}Z`);
  return Number.isFinite(ms) ? ms + Number(`0.${m[3] ?? "0"}`) * 1000 : null;
}

/** `systemctl show`'s `Key=Value` lines → the unit's status, with its restart facts when it reads them (pure, for tests). */
export function parseShow(text: string): UnitStatus {
  const kv: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const i = line.indexOf("=");
    if (i > 0) kv[line.slice(0, i)] = line.slice(i + 1);
  }
  if (kv.LoadState === "not-found" || (!kv.ActiveState && !kv.LoadState)) return { state: "missing", pid: null };
  const pid = Number(kv.MainPID) > 0 ? Number(kv.MainPID) : null;
  const exit = kv.ExecMainStatus !== undefined && kv.ExecMainStatus !== "" ? Number(kv.ExecMainStatus) : null;
  const active = kv.ActiveState;
  const state: UnitState = active === "active" ? "active" : active === "activating" || active === "reloading" ? "activating" : active === "failed" ? "failed" : "inactive";
  const limitHit = state === "failed" && kv.Result === "start-limit-hit";
  const restarts: RestartFacts | undefined =
    kv.NRestarts !== undefined && /^\d+$/.test(kv.NRestarts)
      ? {
          restarts: Number(kv.NRestarts),
          failing: state === "failed" || (state === "activating" && (kv.SubState ?? "").startsWith("auto-restart")),
          limitHit,
          startAt: parseUsUtc(kv.ExecMainStartTimestamp),
          exitAt: parseUsUtc(kv.ExecMainExitTimestamp),
          // CLD_EXITED is 1; a signal (2, 3) leaves no exit code.
          exit: exit !== null && (kv.ExecMainCode === undefined || kv.ExecMainCode === "1") ? exit : null,
          burst: Number(kv.StartLimitBurst) > 0 ? Number(kv.StartLimitBurst) : RESTART_BURST,
        }
      : undefined;
  const facts = restarts ? { restarts } : {};
  // systemd gave up starting it again: its start limit (§app.project-services/supervisor).
  if (limitHit) return { state, pid, exit, gaveUp: true, detail: giveUpDetail({ rule: "system-limit", tries: restarts?.burst ?? RESTART_BURST }), ...facts };
  return { state, pid, exit, ...(kv.SubState ? { detail: `${active}/${kv.SubState}${kv.Result && kv.Result !== "success" ? ` (${kv.Result})` : ""}` } : {}), ...facts };
}

/** `systemctl show` of several units (blocks split by a blank line, each with its `Id=`) → each unit's status by its name
    without `.service` (pure, for tests). */
export function parseShowMany(text: string): Map<string, UnitStatus> {
  const out = new Map<string, UnitStatus>();
  for (const block of text.split(/\n\s*\n/)) {
    const id = /^Id=(.+)$/m.exec(block)?.[1]?.trim();
    if (id) out.set(id.replace(/\.service$/, ""), parseShow(block));
  }
  return out;
}

/** `systemd-run --wait`'s "Memory peak: 1.2G" in bytes (base 1024), or null (pure, for tests). */
export function parseMemoryPeak(text: string): number | null {
  const m = /Memory peak:\s*([\d.]+)\s*([BKMGTP]?)/.exec(text);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 1024 ** "BKMGTP".indexOf(m[2] || "B"));
}

/** The resident memory of `pids` now, in bytes: /proc on Linux, else `ps` (this host's process facts); null when none
 *  could be read. */
export function rssOf(pids: number[]): number | null {
  return processFacts().rssOf(pids);
}

/** The page size /proc's statm counts in: VmRSS (kB) against statm's resident pages for this process, rounded to a
 *  power of two, as the resource monitor finds it; 4096 when it can't be read. */
let pageBytes: number | null = null;
function pageSize(): number {
  if (pageBytes !== null) return pageBytes;
  pageBytes = 4096;
  try {
    const resident = Number(readFileSync("/proc/self/statm", "utf8").trim().split(" ")[1]);
    const m = /VmRSS:\s*(\d+)\s*kB/.exec(readFileSync("/proc/self/status", "utf8"));
    if (m && resident > 0) pageBytes = 2 ** Math.round(Math.log2((Number(m[1]) * 1024) / resident));
  } catch {
    // not Linux
  }
  return pageBytes;
}

/** One process's own memory now, in bytes, as the resource monitor measures it: /proc/<pid>/statm's resident less
 *  shared pages (RssAnon; never smaps). null when it is gone or this isn't Linux. */
export function ownMemoryOfPid(pid: number): number | null {
  try {
    const f = readFileSync(`/proc/${pid}/statm`, "utf8").trim().split(" ");
    const resident = Number(f[1]);
    const shared = Number(f[2]);
    if (!Number.isSafeInteger(resident) || !Number.isSafeInteger(shared)) return null;
    return Math.max(0, resident - shared) * pageSize();
  } catch {
    return null;
  }
}

/** The own memory of `pids` now, in bytes (§app.project-services/status-logs): on Linux each process's resident less
 *  shared pages, as the resource monitor measures it; elsewhere `ps`'s resident memory (the monitor's measure there).
 *  null when none could be read. */
export function ownMemoryOf(pids: number[]): number | null {
  if (!pids.length) return null;
  if (process.platform !== "linux") return rssOf(pids);
  let total = 0;
  let read = false;
  for (const pid of pids) {
    const b = ownMemoryOfPid(pid);
    if (b !== null) {
      total += b;
      read = true;
    }
  }
  return read ? total : null;
}

/** The user manager's cgroup folder (cgroup v2), or null when this host has none to read. */
export function userManagerCgroup(uid = process.getuid?.() ?? -1, root = "/sys/fs/cgroup"): string | null {
  if (uid < 0) return null;
  const dir = join(root, "user.slice", `user-${uid}.slice`, `user@${uid}.service`);
  return existsSync(join(dir, "cgroup.procs")) ? dir : null;
}

/**
 * A slice's cgroup folder below its manager's, the way systemd nests it: a dash in a slice's name is a level, so
 * `sova-services.slice` lives at `sova.slice/sova-services.slice` and `a-b-c.slice` at `a.slice/a-b.slice/a-b-c.slice`.
 * The root slice (`-.slice`) is the manager's own folder: "".
 */
export function sliceCgroupPath(slice: string): string {
  const name = slice.endsWith(".slice") ? slice.slice(0, -".slice".length) : slice;
  if (!name || name === "-") return "";
  const parts = name.split("-");
  return parts.map((_, i) => `${parts.slice(0, i + 1).join("-")}.slice`).join("/");
}

/**
 * A systemd user unit's processes from its own cgroup's `cgroup.procs` (one file, no process scan, nothing spawned):
 * looked for in Sova's services slice (nested the systemd way, `sova.slice/sova-services.slice`), then `app.slice`,
 * then the manager's top. `unit` is the whole name (`sova-runtime.service`). [] when the unit has no cgroup (it isn't
 * running); null when the host has no user manager cgroup to read.
 */
export function unitCgroupPids(unit: string, manager: string | null = userManagerCgroup()): number[] | null {
  if (!manager) return null;
  const services = sliceTree().services;
  // Its own services leaf, the ceiling's old services leaf (a unit an earlier server started, still running until it
  // restarts), and the two places an adopted unit may be.
  const legacy = sliceTree().legacy.find((s) => /(^|-)services\.slice$/.test(s)) ?? "sova-services.slice";
  for (const slice of [...new Set([sliceCgroupPath(services), sliceCgroupPath(legacy), "app.slice", ""])]) {
    let text: string;
    try {
      text = readFileSync(join(manager, slice, unit, "cgroup.procs"), "utf8");
    } catch {
      continue;
    }
    return text
      .split("\n")
      .map((l) => Number(l.trim()))
      .filter((n) => Number.isSafeInteger(n) && n > 0);
  }
  return [];
}

/** systemd-run's output when it started the unit (not `--quiet`): a run that lacks it never started. */
const LAUNCHED = /Running as unit:/;

export class SystemdDriver implements Driver {
  readonly id = "systemd" as const;
  /** Per unit: the message of the last waited-for run systemd-run could not start, which its journal lacks. */
  private launchFailures = new Map<string, { at: number; lines: string[] }>();
  constructor(
    private readonly exec: Exec = realExec,
    private readonly unitOpts: SystemdUnitOptions = {},
  ) {}
  async available() {
    const r = await this.exec("systemctl", ["--user", "show", "--property=Version"], { timeoutMs: 5_000 });
    return r.code === 0 ? { ok: true, detail: `systemd user manager (${r.stdout.trim()})` } : { ok: false, detail: `no systemd user manager reachable: ${r.stderr.trim() || `exit ${r.code}`}` };
  }
  async start(spec: UnitSpec) {
    await this.exec("systemctl", ["--user", "reset-failed", `${spec.unit}.service`]);
    if (this.unitOpts.envFile) {
      const file = this.unitOpts.envFile(spec.unit);
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file, envFileText(spec.env), { mode: 0o600 });
    }
    const r = await this.exec("systemd-run", systemdRunArgv(spec, undefined, this.unitOpts));
    if (r.code !== 0) throw new DriverError(`systemd-run failed: ${r.stderr.trim() || `exit ${r.code}`}`);
  }
  async stop(unit: string) {
    await this.exec("systemctl", ["--user", "stop", `${unit}.service`], { timeoutMs: 60_000 });
    await this.exec("systemctl", ["--user", "reset-failed", `${unit}.service`]);
  }
  async status(unit: string) {
    const r = await this.exec("systemctl", ["--user", "show", `${unit}.service`, "--timestamp=us+utc", `--property=${SHOW_PROPERTIES}`]);
    return r.code === 0 ? parseShow(r.stdout) : { state: "missing" as const, pid: null };
  }
  /** Every named unit's status and restart facts in one `systemctl show`; a unit systemd doesn't know reads missing. */
  async restartFacts(units: string[]) {
    const out = new Map<string, UnitStatus>();
    if (!units.length) return out;
    const r = await this.exec("systemctl", ["--user", "show", ...units.map((u) => `${u}.service`), "--timestamp=us+utc", `--property=${SHOW_PROPERTIES}`]);
    if (r.code !== 0) return null;
    const got = parseShowMany(r.stdout);
    for (const u of units) out.set(u, got.get(u) ?? { state: "missing", pid: null });
    return out;
  }
  async signal(unit: string, sig: string) {
    const r = await this.exec("systemctl", ["--user", "kill", `--signal=SIG${sig}`, "--kill-whom=main", `${unit}.service`]);
    if (r.code !== 0) throw new DriverError(`signalling ${unit} failed: ${r.stderr.trim()}`);
  }
  owns(unit: string, pid: number) {
    try {
      return readFileSync(`/proc/${pid}/cgroup`, "utf8").includes(`/${unit}.service`);
    } catch {
      return false;
    }
  }
  pids(unit: string) {
    return procfsTable
      .list()
      .map((e) => e.pid)
      .filter((p) => this.owns(unit, p));
  }
  async logs(unit: string, lines: number, sinceMs?: number) {
    const since = sinceMs !== undefined ? [`--since=@${Math.floor(sinceMs / 1000)}`] : [];
    const r = await this.exec("journalctl", ["--user", "-u", `${unit}.service`, ...since, "-n", String(lines), "-o", "json", "--no-pager"]);
    const out: LogLine[] = parseJournal(r.stdout).map(({ t, text }) => ({ t, text }));
    const f = this.launchFailures.get(unit);
    if (f && (sinceMs === undefined || f.at >= Math.floor(sinceMs / 1000) * 1000)) out.push(...f.lines.map((text) => ({ t: new Date(f.at).toISOString(), text })));
    return out.slice(-lines);
  }
  async runLogs(unit: string, lines: number) {
    const r = await this.exec("journalctl", ["--user", "-u", `${unit}.service`, "-n", String(lines), "-o", "json", "--no-pager"]);
    return lastRunOf(parseJournal(r.stdout));
  }
  async runOnce(spec: OnceSpec) {
    const t0 = Date.now();
    // A unit of this name left loaded (a run cut off with its server) would make systemd-run refuse the name.
    await this.exec("systemctl", ["--user", "stop", `${spec.unit}.service`], { timeoutMs: 60_000 });
    await this.exec("systemctl", ["--user", "reset-failed", `${spec.unit}.service`]);
    this.launchFailures.delete(spec.unit);
    let aborted = false;
    const onAbort = () => {
      aborted = true;
      void this.stop(spec.unit);
    };
    if (spec.signal?.aborted) onAbort();
    else spec.signal?.addEventListener("abort", onAbort, { once: true });
    const r = await this.exec("systemd-run", systemdRunArgv(spec, { timeoutSec: spec.timeoutSec }, this.unitOpts), { timeoutMs: (spec.timeoutSec + 30) * 1000 });
    spec.signal?.removeEventListener("abort", onAbort);
    const ms = Date.now() - t0;
    const timedOut = !aborted && ms >= spec.timeoutSec * 1000;
    if (timedOut) await this.stop(spec.unit);
    const said = `${r.stderr}\n${r.stdout}`;
    // systemd-run's own failure (exit 1, the unit never started) is never the run's exit.
    if (r.code !== 0 && !aborted && !timedOut && !LAUNCHED.test(said)) {
      const lines = said.split("\n").map((l) => l.trim()).filter(Boolean);
      const message = lines.join("; ") || `systemd-run exited with ${r.code}`;
      this.launchFailures.set(spec.unit, { at: Date.now(), lines: lines.length ? lines.map((l) => `systemd-run: ${l}`) : [`systemd-run: ${message}`] });
      return { code: null, timedOut, ms, peakBytes: null, launchError: `systemd-run could not start ${spec.unit}: ${message}` };
    }
    return { code: r.code, timedOut, ms, peakBytes: parseMemoryPeak(`${r.stderr}\n${r.stdout}`), ...(aborted ? { aborted } : {}) };
  }
  async units(prefix: string) {
    const r = await this.exec("systemctl", ["--user", "list-units", "--all", "--plain", "--no-legend", `${prefix}*`]);
    return r.stdout
      .split("\n")
      .map((l) => l.trim().split(/\s+/)[0] ?? "")
      .filter((u) => u.startsWith(prefix))
      .map((u) => u.replace(/\.service$/, ""));
  }
}

// ---- an adopted unit (§app.project-services/adopt) ----------------------------------------------

/** An adopted unit as systemd shows it, with when its main process started and its resident memory. */
export interface AdoptedStatus extends UnitStatus {
  startedAt: string | null;
  rssBytes: number | null;
}

/** `ActiveEnterTimestamp` as `--timestamp=unix` writes it (`@1700000000`), as ISO; null when unset (pure, for tests). */
export function parseEnterTimestamp(v: string | undefined): string | null {
  const unix = /^@(\d+)$/.exec(v?.trim() ?? "");
  return unix && Number(unix[1]) > 0 ? new Date(Number(unix[1]) * 1000).toISOString() : null;
}

/** The pids in `unit`'s cgroup (`unit` with its `.service`). */
export function cgroupPids(unit: string): number[] {
  return procfsTable
    .list()
    .map((e) => e.pid)
    .filter((p) => {
      try {
        return readFileSync(`/proc/${p}/cgroup`, "utf8").includes(`/${unit}`);
      } catch {
        return false;
      }
    });
}

/**
 * A unit Sova did not start, read only (`systemctl --user show`; on macOS its launchd agent, as
 * launchdAdoptedStatus reads it): never started, stopped or signalled here, whatever the driver.
 * `unit` is the whole name (`sova-runtime.service`).
 */
export async function adoptedStatus(unit: string, exec: Exec = realExec, pidsOf: (unit: string) => number[] = cgroupPids, platform: NodeJS.Platform = process.platform): Promise<AdoptedStatus> {
  if (platform === "darwin") return launchdAdoptedStatus(unit, exec);
  const r = await exec("systemctl", ["--user", "show", unit, "--timestamp=unix", "--property=LoadState,ActiveState,SubState,MainPID,ExecMainStatus,Result,ActiveEnterTimestamp"], { timeoutMs: 5_000 });
  if (r.code !== 0) return { state: "missing", pid: null, startedAt: null, rssBytes: null, detail: `systemctl could not read ${unit}: ${r.stderr.trim() || `exit ${r.code}`}` };
  const st = parseShow(r.stdout);
  const enter = /^ActiveEnterTimestamp=(.*)$/m.exec(r.stdout)?.[1];
  const live = st.state === "active" || st.state === "activating";
  return { ...st, startedAt: live ? parseEnterTimestamp(enter) : null, rssBytes: live ? ownMemoryOf(pidsOf(unit)) : null };
}

// ---- an adopted unit under launchd (macOS) -----------------------------------------------------

/** The launchd label an adopted unit is on macOS: its name without `.service` (§app.project-services/adopt). */
export const launchdLabelOf = (unit: string) => unit.replace(/\.service$/, "");
/** The agent's service target in this user's GUI domain. */
export const launchdTarget = (unit: string, uid = process.getuid?.() ?? 0) => `gui/${uid}/${launchdLabelOf(unit)}`;

/** `launchctl print`'s own `key = value` lines (one tab in; nested blocks are deeper) (pure, for tests). */
export function parseLaunchctlPrint(text: string): Record<string, string> {
  const kv: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const m = /^\t([^\t=][^=]*?) = (.*)$/.exec(line);
    if (m && !(m[1]! in kv)) kv[m[1]!] = m[2]!.trim();
  }
  return kv;
}

/** An agent's `launchctl print` reading → its status: running is active, a scheduled spawn activating, else inactive, or failed after a failing exit (pure, for tests). */
export function launchdStatusOf(kv: Record<string, string>): UnitStatus {
  const exit = /^-?\d+$/.test(kv["last exit code"] ?? "") ? Number(kv["last exit code"]) : null;
  const st = kv.state ?? "unknown";
  const state: UnitState = st === "running" ? "active" : st === "spawn scheduled" || st === "spawning" ? "activating" : exit ? "failed" : "inactive";
  const pid = state === "active" && Number(kv.pid) > 0 ? Number(kv.pid) : null;
  return { state, pid, exit, detail: `${st}${exit !== null ? ` (last exit ${exit})` : ""}` };
}

/** `ps -o etime=` (`[[dd-]hh:]mm:ss`) in seconds, or null (pure, for tests). */
export function parseEtime(v: string): number | null {
  const m = /^\s*(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)\s*$/.exec(v);
  return m ? ((Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 60 + Number(m[3])) * 60 + Number(m[4]) : null;
}

/** The live pids of `pid`'s process tree (and the groups its members made), from `ps`. */
export function processTree(pid: number, table: ProcTable = hostProcTable()): number[] {
  return unitMembers(table.list(), pid, false);
}

/**
 * An adopted agent on macOS, read only (`launchctl print gui/<uid>/<label>`): its state and main
 * pid, when that process started (`ps -o etime=`), and its tree's resident memory. Not loaded is
 * `missing` with no detail (not-found); launchctl failing otherwise carries its message (unsupported).
 */
export async function launchdAdoptedStatus(unit: string, exec: Exec = realExec, treeOf: (pid: number) => number[] = (pid) => processTree(pid), now = Date.now()): Promise<AdoptedStatus> {
  const target = launchdTarget(unit);
  const r = await exec("launchctl", ["print", target], { timeoutMs: 5_000 });
  if (r.code !== 0) {
    if (r.code === 113 || /Could not find service/i.test(r.stderr + r.stdout)) return { state: "missing", pid: null, startedAt: null, rssBytes: null };
    return { state: "missing", pid: null, startedAt: null, rssBytes: null, detail: `launchctl could not read ${target}: ${(r.stderr || r.stdout).trim() || `exit ${r.code}`}` };
  }
  const st = launchdStatusOf(parseLaunchctlPrint(r.stdout));
  if (st.pid === null) return { ...st, startedAt: null, rssBytes: null };
  const ps = await exec("ps", ["-o", "etime=", "-p", String(st.pid)], { timeoutMs: 5_000 });
  const age = ps.code === 0 ? parseEtime(ps.stdout) : null;
  return { ...st, startedAt: age !== null ? new Date(Math.floor(now / 1000) * 1000 - age * 1000).toISOString() : null, rssBytes: ownMemoryOf(treeOf(st.pid)) };
}

/** The pids of an adopted unit: its cgroup on Linux, the agent's process tree on macOS. */
export async function adoptedPids(unit: string, platform: NodeJS.Platform = process.platform): Promise<number[]> {
  if (platform !== "darwin") return cgroupPids(unit);
  const st = await launchdAdoptedStatus(unit, realExec, () => []);
  return st.pid === null ? [] : processTree(st.pid);
}

/** The last `lines` lines of a log file, oldest first, with no times; [] when it can't be read. `start`, `end`: only of
    the bytes between them. */
export function tailLines(file: string, lines: number, start = 0, end = Infinity): LogLine[] {
  if (lines <= 0) return [];
  try {
    const till = Math.min(statSync(file).size, end);
    const size = Math.max(0, till - start);
    const fd = openSync(file, "r");
    const want = Math.min(size, 256 * 1024);
    const buf = Buffer.alloc(want);
    readSync(fd, buf, 0, want, till - want);
    closeSync(fd);
    const all = buf.toString("utf8").split("\n");
    if (all.at(-1) === "") all.pop();
    if (want < size) all.shift(); // a cut first line
    return all.slice(-lines).map((text) => ({ t: "", text }));
  } catch {
    return [];
  }
}

/** An adopted unit's logs: its journal on Linux; on macOS the tail of the file launchd writes the agent's stdout to. */
export async function adoptedLogs(unit: string, lines: number, platform: NodeJS.Platform = process.platform, exec: Exec = realExec): Promise<{ t: string; text: string }[]> {
  if (platform !== "darwin") return new SystemdDriver(exec).logs(unit.replace(/\.service$/, ""), lines);
  const r = await exec("launchctl", ["print", launchdTarget(unit)], { timeoutMs: 5_000 });
  const file = r.code === 0 ? parseLaunchctlPrint(r.stdout)["stdout path"] : undefined;
  return file ? tailLines(file, lines) : [];
}

// ---- detached ----------------------------------------------------------------------------------

interface ProcRecord {
  pid: number;
  start: string;
  /** Which process table read `start` (a record from another table is matched by pid alone). */
  clock?: "procfs" | "ps";
  argv: string[];
  cwd: string;
  /** To start it again after a crash, as the engine started it. */
  env?: Record<string, string>;
  at: string;
  /** When it hit the restart limit (ISO): failed, never started again by the watch or reconcile until a start writes a new record. */
  gaveUp?: string;
  /** That give-up: which rule, how many tries, the last try's exit and log lines (none in a record from before it was kept). */
  giveUp?: GiveUpView;
  /** When its failures within the last hour happened, on the driver's clock (ms), this run's start's included. */
  fails?: number[];
  /** The restart watch's start: how many runs before this one failed in a row (none for a start by someone). */
  failed?: number;
  /** When this run started on the driver's clock (ms), to tell how long it stayed up before it failed. */
  t?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface DetachedOptions {
  /** How the driver reads processes (default: /proc on Linux, else `ps`). */
  table?: ProcTable;
  /** Start a unit again when it ends with a failure while this server runs (the server's driver: on). */
  restart?: boolean;
  /** The delay before such a start, and the watch's tick. */
  restartMs?: number;
  /** How long a run must stay up for its failure to start a fresh count (default STABLE_RUN_SEC). */
  stableMs?: number;
  /** Where unit records and logs live (default: project services' `procs/` and `logs/`). */
  procsDir?: () => string;
  logsDir?: () => string;
  /** Keep where in its log each unit's last start began, so runLogs can tell (extensions' programs). */
  markStarts?: boolean;
  /** The clock the restart watch counts its delay and run lengths in (default: the wall clock); tests step a fake one. */
  now?: () => number;
  /** Its units are agents' work under the agents' CPU limit (chats, project services): on macOS, while the limit is on,
      each starts at utility QoS (server/agent-cpu-mac/qos.ts) in place of its niceness, and the throttler holds its
      recorded units and waited-for runs (server/agent-cpu-mac/throttler.ts). */
  cpuLimit?: "agent";
  /** Where its log lines go (default the server's log): a process look that failed, at most once a minute per reason. */
  log?: (line: string) => void;
}

/**
 * Each unit is a process started in its own session (`detached`, so setsid), its output appended to
 * `<state root>/project-services/logs/<unit>.log` and its pid and start time recorded in
 * `procs/<unit>.json`. It is not the server's to wait for, so it outlives a server restart. The unit
 * is its whole session (a tool like `pnpm exec` puts its child in a new process group, but the
 * group stays in the session): stop signals every process in it, TERM, then KILL after 15 s. Where
 * the process table has no session ids (macOS's `ps`), the unit is its leader's process tree and
 * the groups its members created. A process that starts a session of its own escapes. With
 * `restart`, a unit that ends with a failure is started again after 2 s; after RESTART_BURST failed starts
 * in a row (however long each ran), or HOURLY_LIMIT failures within an hour, its record keeps that it gave up
 * (the rule, the tries, the last exit and log lines), so it stays failed through a server restart until it is
 * started again. A run that stayed up STABLE_RUN_SEC before it failed begins a fresh count in a row. The
 * counts are in the unit's record, so a server restart doesn't reset them.
 */
export class DetachedDriver implements Driver {
  readonly id = "detached" as const;
  private exits = new Map<string, number | null>();
  private signals = new Map<string, string>();
  private readonly table: ProcTable;
  private readonly restartMs: number;
  private readonly stableMs: number;
  private readonly now: () => number;
  private watch: NodeJS.Timeout | null = null;
  private ticking = false;
  /** Units being stopped: never started again under the stop. */
  private stopping = new Set<string>();
  /** Per unit: when it first looked dead. */
  private down = new Map<string, number>();
  /** Per unit: the pid of its run this process started and hasn't seen end. Such a run tells its own end (its child's
      exit), so the restart watch needn't look for it; a run with no entry here (adopted from an earlier server) does. */
  private own = new Map<string, number>();
  /** Per unit: its start under way, settled once its record is written (or the start failed). */
  private starting = new Map<string, Promise<void>>();
  /** Ends told since the restart watch's current pass began: a pass that saw nothing left to watch stands down only
      when none came while it ran. */
  private ended = 0;
  /** A failed process look, said once a minute per reason (it can come with every status read under load). */
  private readonly lookFailed: RepeatLog;
  constructor(
    private readonly stopGraceMs = 15_000,
    private readonly opts: DetachedOptions = {},
  ) {
    this.table = opts.table ?? hostProcTable();
    this.lookFailed = new RepeatLog({ write: opts.log ?? ((line) => console.log(line)) });
    this.restartMs = opts.restartMs ?? RESTART_SEC * 1000;
    this.stableMs = opts.stableMs ?? STABLE_RUN_SEC * 1000;
    this.now = opts.now ?? Date.now;
    if (opts.cpuLimit) macCpu().addProvider({ key: `detached:${this.procsDir()}`, units: () => this.cpuUnits() });
  }
  private cpuCache: { dir: string; mtime: number; units: UnitReg[] } | null = null;
  /** Its recorded units, for the agents' CPU throttler: read again only when the records' folder changed (a record is
      written whole by a rename, which changes the folder). A chat's id tags its processes, and its commands' notes
      name their sessions. */
  private cpuUnits(): UnitReg[] {
    const dir = this.procsDir();
    let mtime: number;
    try {
      mtime = statSync(dir).mtimeMs;
    } catch {
      return [];
    }
    if (this.cpuCache?.dir === dir && this.cpuCache.mtime === mtime) return this.cpuCache.units;
    const units: UnitReg[] = [];
    for (const unit of readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5))) {
      const r = this.rec(unit);
      if (!r?.pid || r.gaveUp) continue;
      const at = r.at ? Date.parse(r.at) : NaN;
      const chat = r.env?.SOVA_CHAT_ID;
      // A chat's commands note their sessions in its sandbox tmp (server/agent-cpu-mac/sessions.ts).
      const notes = chat ? sessionsDirOf(chat) : null;
      units.push({
        id: `${dir}/${unit}`,
        kind: "agent",
        pid: r.pid,
        ...(Number.isFinite(at) ? { startedAt: at } : {}),
        ...(chat && notes ? { tags: [chat], sessions: () => readSessions(notes), forget: (pid: number) => forgetSession(notes, pid), open: () => openNotes(notes), close: () => closeNotes(notes) } : {}),
      });
    }
    this.cpuCache = { dir, mtime, units };
    return units;
  }
  /** A time on the driver's clock on the wall clock (the same clock unless a test steps a fake one). */
  private wallOf(t: number): number {
    return this.opts.now ? Date.now() - (this.now() - t) : t;
  }
  private procsDir = () => (this.opts.procsDir ?? procsDir)();
  private logsDir = () => (this.opts.logsDir ?? logsDir)();
  private recFile = (unit: string) => join(this.procsDir(), `${unit}.json`);
  private logFile = (unit: string) => join(this.logsDir(), `${unit}.log`);
  private startFile = (unit: string) => join(this.logsDir(), `${unit}.start`);
  /** The log's length now, before a start writes to it. Beside the log, so it outlives a stop as the log does. */
  private markStart(unit: string): void {
    const file = this.startFile(unit);
    try {
      writeWhole(file, `${existsSync(this.logFile(unit)) ? statSync(this.logFile(unit)).size : 0}\n`);
    } catch {
      // Not known, rather than an earlier start's.
      rmSync(file, { force: true });
    }
  }
  /** Each unit's record as last read, by its file's stamp. */
  private recs = new Map<string, { stamp: string; rec: ProcRecord | null }>();
  /** A unit's record: read again only when its file's stamp (inode, size, time) moved. Every write of it is whole, by
      a rename, so a record unchanged since the last read keeps its stamp and costs one stat (the chat supervisor asks
      for each chat's every 2 s). Callers never change the record they get. */
  private rec(unit: string): ProcRecord | null {
    const file = this.recFile(unit);
    let stamp: string;
    try {
      const st = statSync(file);
      stamp = `${st.ino}:${st.size}:${st.mtimeMs}`;
    } catch {
      this.recs.delete(unit);
      return null;
    }
    const known = this.recs.get(unit);
    if (known?.stamp === stamp) return known.rec;
    let rec: ProcRecord | null = null;
    try {
      const text = readFileSync(file, "utf8");
      noteRead("detached unit records", text.length);
      rec = JSON.parse(text) as ProcRecord;
    } catch {
      rec = null;
    }
    this.recs.set(unit, { stamp, rec });
    return rec;
  }
  /** The table for one decision: where reading it runs a program (`ps`, off Linux), one look taken without blocking
      the server, scoped to `pids` when given; /proc is read as it is. A look that could not be read is never taken
      as every process gone: the decision reads the table itself instead. */
  private async view(pids?: number[]): Promise<ProcTable> {
    return this.table.look
      ? this.table.look(pids).catch((err) => {
          this.lookFailed.say(`[detached] the process list could not be read (${err instanceof Error ? err.message : String(err)}); reading it directly instead`);
          return this.table;
        })
      : this.table;
  }
  /** The recorded process is alive, is the one recorded (not a reuse of its pid), and still leads its unit. */
  private live(r: ProcRecord | null, t: ProcTable = this.table): boolean {
    if (!r) return false;
    const e = t.get(r.pid);
    if (!e || e.zombie) return false;
    if ((r.clock ?? "procfs") === t.kind && t.startOf(r.pid) !== r.start) return false;
    return t.sessions ? e.sid === r.pid : e.pgid === r.pid;
  }
  private async liveNow(r: ProcRecord | null): Promise<boolean> {
    return !!r && this.live(r, await this.view([r.pid]));
  }
  /** The recorded leader's pid is held by a later process (another start, or not leading a unit of
      its own for a record from another table): nothing of the unit is left there to signal. A leader
      that is gone isn't reused: a pid is never given out while its session or group still lives, so
      what is left of the unit is its own. */
  private reused(r: Pick<ProcRecord, "pid" | "start" | "clock">, t: ProcTable = this.table): boolean {
    const e = t.get(r.pid);
    if (!e || e.zombie) return false;
    if ((r.clock ?? "procfs") === t.kind && r.start) return t.startOf(r.pid) !== r.start;
    return !(t.sessions ? e.sid === r.pid : e.pgid === r.pid);
  }
  /** The unit's live processes; none when its pid is now someone else's. */
  private members(r: Pick<ProcRecord, "pid" | "start" | "clock">, t: ProcTable = this.table): number[] {
    return this.reused(r, t) ? [] : unitMembers(t.list(), r.pid, t.sessions);
  }
  /** The same, from one look at the whole table taken without blocking. */
  private async membersNow(r: Pick<ProcRecord, "pid" | "start" | "clock">): Promise<number[]> {
    return this.members(r, await this.view());
  }
  async available() {
    if (process.platform === "win32") return { ok: false, detail: "detached sessions need a Unix host" };
    return { ok: true, detail: `detached sessions, processes read from ${this.table.kind === "procfs" ? "/proc" : `ps${this.table.sessions ? "" : " (no session ids: process trees and groups)"}`}` };
  }
  /** The argv a unit starts with: under the agents' QoS clamp while the limit is on (a driver of agents' work only). */
  private launchArgv(spec: UnitSpec): string[] {
    const q = this.opts.cpuLimit && qosOn() ? qosArgv(spec.argv, { cwd: spec.cwd, path: spec.env.PATH }) : spec.argv;
    return q.length === spec.argv.length ? spec.argv : q;
  }
  private spawnUnit(spec: UnitSpec): Promise<ProcRecord> {
    mkdirSync(this.procsDir(), { recursive: true });
    mkdirSync(this.logsDir(), { recursive: true });
    if (this.opts.markStarts) this.markStart(spec.unit);
    const fd = openSync(this.logFile(spec.unit), "a");
    const argv = this.launchArgv(spec);
    return new Promise((ok, fail) => {
      let child;
      try {
        child = spawn(argv[0]!, argv.slice(1), { cwd: spec.cwd, env: spec.env, detached: true, stdio: ["ignore", fd, fd] });
      } catch (err) {
        closeSync(fd);
        return fail(new DriverError(`cannot start ${spec.argv[0]}: ${(err as Error).message}`));
      }
      child.once("error", (err) => {
        closeSync(fd);
        fail(new DriverError(`cannot start ${spec.argv[0]}: ${err.message}`));
      });
      child.once("spawn", async () => {
        closeSync(fd);
        const pid = child.pid!;
        // Lowered before it starts anything of its own (what it forks inherits the niceness). Under the QoS clamp the
        // clamp lowers it instead (macOS ignores niceness between processes).
        if (spec.nice && argv === spec.argv) {
          try {
            setPriority(pid, spec.nice);
          } catch {
            // not permitted: it runs at the caller's priority
          }
        }
        this.exits.delete(spec.unit);
        this.signals.delete(spec.unit);
        this.own.set(spec.unit, pid);
        child.once("exit", (code, sig) => {
          this.exits.set(spec.unit, code ?? (sig ? 128 : null));
          if (sig) this.signals.set(spec.unit, sig);
          // Only the unit's current run's end counts: an older child's late exit (a restart's or a stop's) marks nothing.
          const mine = this.own.get(spec.unit) === pid;
          if (mine) this.own.delete(spec.unit);
          const judge = () => {
            // Stopped (its record gone, or going): nothing to start again, nothing to watch.
            if (this.stopping.has(spec.unit) || !existsSync(this.recFile(spec.unit))) return;
            // Down from now, not from the watch's first look: a failure is started again restartMs after it ended.
            if (mine && this.opts.restart && code !== 0 && !this.down.has(spec.unit)) this.down.set(spec.unit, this.now());
            // Its end is told here: the watch looks again.
            this.ended++;
            this.watchUnits();
          };
          // A run that ends before its start wrote its record (the start's look still running: ps, off Linux) is
          // judged once the record is there, never taken for a stopped one.
          const starting = this.starting.get(spec.unit);
          if (starting) void starting.then(judge, judge);
          else judge();
        });
        child.unref();
        const t = await this.view([pid]);
        ok({ pid, start: t.startOf(pid) ?? "", clock: t.kind, argv: spec.argv, cwd: spec.cwd, env: spec.env, at: new Date().toISOString(), t: this.now() });
      });
    });
  }
  private spawnRecorded(spec: UnitSpec, failed?: number, fails?: number[]): Promise<void> {
    const run = (async () => {
      const rec = await this.spawnUnit(spec);
      // The record holds the unit's env: only its owner reads it.
      writeWhole(this.recFile(spec.unit), `${JSON.stringify({ ...rec, ...(failed ? { failed } : {}), ...(fails?.length ? { fails } : {}) })}\n`, 0o600);
      this.down.delete(spec.unit);
    })();
    this.starting.set(spec.unit, run);
    const done = () => {
      if (this.starting.get(spec.unit) === run) this.starting.delete(spec.unit);
    };
    run.then(done, done);
    return run;
  }
  async start(spec: UnitSpec) {
    const old = this.rec(spec.unit);
    if (await this.liveNow(old)) return;
    // A start by someone (up, apply) is a fresh count: its new record has no failures and no gave-up mark. Its run is
    // this process's child, which tells its end: the watch starts then (its exit), not now.
    await this.spawnRecorded(spec);
  }
  /**
   * With `restart`: every tick, start again each recorded unit that ended with a failure. The watch stands only while
   * something could need it: a unit down awaiting its restart, or a live run that can't tell its own end (adopted from
   * an earlier server: no child exit to hear). A run this process started tells its end and arms it again; with
   * nothing left to watch, the pass that finds so stops it, and nothing is read until a run ends or a start adopts.
   */
  private watchUnits(): void {
    if (!this.opts.restart || this.watch) return;
    this.watch = setInterval(() => void this.tick(), restartTickMs(this.restartMs));
    this.watch.unref();
  }
  /** Whether the restart watch stands (tests). */
  get watching(): boolean {
    return this.watch !== null;
  }
  /** One pass of the restart watch (public for tests). */
  async tick(): Promise<string[]> {
    if (this.ticking) return [];
    this.ticking = true;
    const ended = this.ended;
    try {
      const { did, needed } = await this.restartFailed();
      if (!needed && this.watch && this.ended === ended) {
        clearInterval(this.watch);
        this.watch = null;
      }
      return did;
    } finally {
      this.ticking = false;
    }
  }
  private async restartFailed(): Promise<{ did: string[]; needed: boolean }> {
    const did: string[] = [];
    let needed = false;
    for (const unit of await this.units("")) {
      if (this.stopping.has(unit)) continue;
      const r = this.rec(unit);
      if (r?.gaveUp) continue;
      // Each read below is awaited: a stop or a start of the unit meanwhile is its own, and this pass leaves it be.
      const moved = () => this.stopping.has(unit) || this.rec(unit) !== r;
      if (!r || (await this.liveNow(r))) {
        this.down.delete(unit);
        // A live run this process didn't start (or no longer knows) can end without telling: look again next tick.
        if (r && this.own.get(unit) !== r.pid) needed = true;
        continue;
      }
      if (moved()) continue;
      // A clean exit of its own is not a failure (systemd's on-failure); an unknown one is. A record
      // from before env was recorded can't be started the same way: reconcile starts it at the next server start.
      if (this.exits.get(unit) === 0 || !r.env) continue;
      const now = this.now();
      const since = this.down.get(unit) ?? now;
      this.down.set(unit, since);
      if (now - since < this.restartMs) {
        needed = true;
        continue;
      }
      // This run's failure, after those before it in a row. A run that stayed up stableMs before it failed starts
      // the count afresh; one whose start time isn't recorded (an older record) counts as a quick failure.
      const ran = r.t !== undefined ? since - r.t : 0;
      const failed = (ran >= this.stableMs ? 0 : (r.failed ?? 0)) + 1;
      // Its failures within the hour (§app.project-services/supervisor), the quick ones included.
      const fails = [...(r.fails ?? []).filter((t) => since - t < HOUR_MS), since].slice(-HOURLY_LIMIT);
      const rule = failed >= RESTART_BURST ? "in-a-row" : fails.length >= HOURLY_LIMIT ? "in-an-hour" : null;
      if (rule) {
        // Nothing of it is left running (as systemd stops a failed unit's cgroup), and its record keeps that it
        // gave up: a server restart (the watch, reconcile) leaves it failed too.
        if ((await this.membersNow(r)).length) await this.killSession(r);
        if (moved()) continue;
        const exit = this.exits.get(unit);
        const giveUp: GiveUpView = {
          rule,
          tries: rule === "in-a-row" ? failed : fails.length,
          at: new Date(this.wallOf(since)).toISOString(),
          exit: typeof exit === "number" ? exit : null,
          lines: tailLines(this.logFile(unit), 5).map((l) => l.text),
        };
        writeWhole(this.recFile(unit), `${JSON.stringify({ ...r, fails, gaveUp: new Date().toISOString(), giveUp } satisfies ProcRecord)}\n`, 0o600);
        this.down.delete(unit);
        did.push(`${unit}: ${giveUpDetail(giveUp)}`);
        continue;
      }
      // What is left of its session goes first, as systemd's restart stops the whole unit.
      if ((await this.membersNow(r)).length) await this.killSession(r);
      if (moved()) continue;
      try {
        await this.spawnRecorded({ unit, argv: r.argv, cwd: r.cwd, env: r.env ?? {} }, failed, fails);
        did.push(`${unit}: started again`);
      } catch (err) {
        did.push(`${unit}: ${(err as Error).message}`);
        needed = true; // still down: tried again next tick
      }
    }
    return { did, needed };
  }
  /** Adopt the recorded units at a server start: the watch covers them too. */
  async adopt(): Promise<void> {
    if ((await this.units("")).length) this.watchUnits();
  }
  /** TERM to every process of the unit, then KILL to what is left after the grace (each read checks
      the pid is still the unit's). */
  private async killSession(r: Pick<ProcRecord, "pid" | "start" | "clock">): Promise<void> {
    const send = async (sig: NodeJS.Signals): Promise<number[]> => {
      const pids = await this.membersNow(r);
      for (const pid of pids)
        try {
          process.kill(pid, sig);
        } catch {
          // gone
        }
      return pids;
    };
    const termed = await send("SIGTERM");
    // A process the agents' CPU limit paused acts on SIGTERM only once continued (macOS). Off: the table isn't read.
    if (macCpu().cores() !== null) macCpu().afterTerm(termed);
    const until = Date.now() + this.stopGraceMs;
    while (Date.now() < until) {
      if (!(await this.membersNow(r)).length) return;
      await sleep(100);
    }
    await send("SIGKILL");
    for (let i = 0; i < 50 && (await this.membersNow(r)).length; i++) await sleep(100);
  }
  async stop(unit: string) {
    this.stopping.add(unit);
    try {
      const r = this.rec(unit);
      if (r && (await this.membersNow(r)).length) await this.killSession(r);
      rmSync(this.recFile(unit), { force: true });
      this.down.delete(unit);
    } finally {
      this.stopping.delete(unit);
    }
  }
  async status(unit: string): Promise<UnitStatus> {
    const r = this.rec(unit);
    if (!r) return { state: "missing", pid: null };
    // A restart's run under way, until it has stayed up long enough to start a fresh count. Without a restart watch
    // (chats), a run this process started whose exit it hasn't heard is up whatever one reading of the process list
    // says (a look that failed); with one, the watch judges the run from the list, and its status agrees with it.
    if ((await this.liveNow(r)) || (!this.opts.restart && this.own.get(unit) === r.pid)) return { state: "active", pid: r.pid, ...(r.failed && (r.t === undefined || this.now() - r.t < this.stableMs) ? { failuresInRow: r.failed } : {}) };
    const exit = this.exits.get(unit);
    if (r.gaveUp) {
      // A record from before the give-up's facts were kept: 5 in a row, as the watch then gave up only on that.
      const giveUp: GiveUpView = r.giveUp ?? { rule: "in-a-row", tries: RESTART_BURST, at: r.gaveUp, exit: typeof exit === "number" ? exit : null, lines: tailLines(this.logFile(unit), 5).map((l) => l.text) };
      return { state: "failed", pid: null, ...(exit !== undefined ? { exit } : {}), gaveUp: true, giveUp, detail: giveUpDetail(giveUp) };
    }
    // Waiting to be started again, as systemd's auto-restart: its failures in a row, this one included. (A run this
    // process started arms the watch at its exit; any other run is watched while it lives.)
    if (this.opts.restart && r.env && exit !== 0) {
      const since = this.down.get(unit) ?? this.now();
      const failuresInRow = (r.t !== undefined && since - r.t >= this.stableMs ? 0 : (r.failed ?? 0)) + 1;
      return { state: "activating", pid: null, ...(exit !== undefined ? { exit } : {}), detail: "auto-restart", failuresInRow };
    }
    const signal = this.signals.get(unit);
    return {
      state: exit === 0 ? "inactive" : "failed",
      pid: null,
      ...(exit !== undefined ? { exit } : {}),
      ...(signal ? { signal } : {}),
      detail: exit === undefined ? "exited" : `exited with ${exit}`,
    };
  }
  async signal(unit: string, sig: string) {
    const r = this.rec(unit);
    if (!r || !(await this.liveNow(r))) throw new DriverError(`${unit} is not running`);
    process.kill(r.pid, `SIG${sig}` as NodeJS.Signals);
    if (macCpu().cores() !== null && ["TERM", "INT", "HUP", "QUIT"].includes(sig)) macCpu().afterTerm([r.pid]);
  }
  owns(unit: string, pid: number) {
    const r = this.rec(unit);
    if (!r || this.reused(r)) return false;
    if (this.table.sessions) {
      const e = this.table.get(pid);
      return !!e && !e.zombie && e.sid === r.pid;
    }
    return this.members(r).includes(pid);
  }
  pids(unit: string) {
    const r = this.rec(unit);
    return r ? this.members(r) : [];
  }
  async logs(unit: string, lines: number, _sinceMs?: number) {
    return tailLines(this.logFile(unit), lines);
  }
  async runLogs(unit: string, lines: number): Promise<RunLog> {
    const file = this.logFile(unit);
    let start: number | null = null;
    try {
      const at = readFileSync(this.startFile(unit), "utf8").trim();
      // A log shorter than it was at the start isn't the one that was marked.
      if (/^\d+$/.test(at) && Number(at) <= statSync(file).size) start = Number(at);
    } catch {
      // no mark
    }
    if (start === null) {
      const log = tailLines(file, lines);
      return { log, from: log.length ? null : 0, silent: !log.length };
    }
    const since = tailLines(file, lines, start);
    const before = tailLines(file, lines - since.length, 0, start);
    return { log: [...before, ...since], from: before.length, silent: !since.length };
  }
  async runOnce(spec: OnceSpec) {
    const t0 = Date.now();
    mkdirSync(this.logsDir(), { recursive: true });
    // Each waited-for run's output starts fresh: its log is that run's alone.
    const fd = openSync(this.logFile(spec.unit), "w");
    const argv = this.launchArgv(spec);
    return await new Promise<RunOnceResult>((done) => {
      let child;
      try {
        child = spawn(argv[0]!, argv.slice(1), { cwd: spec.cwd, env: spec.env, detached: true, stdio: ["ignore", fd, fd] });
      } catch (err) {
        const message = `cannot start ${spec.argv[0]}: ${(err as Error).message}`;
        writeSync(fd, `${message}\n`);
        closeSync(fd);
        return done({ code: null, timedOut: false, ms: Date.now() - t0, launchError: message });
      }
      // The run's leader, as the unit records are: a later process on its pid is never signalled. Its start time comes
      // from a look that doesn't block; until it answers, the leader is told by its session or group alone.
      const own = child.pid ? { pid: child.pid, start: "", clock: this.table.kind } : null;
      if (own) void this.view([own.pid]).then((t) => (own.start = t.startOf(own.pid) ?? ""), () => {});
      // Agents' work under the agents' CPU limit while it runs (macOS); let go as it ends.
      const held = own && this.opts.cpuLimit && macCpu().cores() !== null ? `once:${this.procsDir()}/${spec.unit}:${own.pid}` : null;
      if (held) macCpu().register({ id: held, kind: "agent", pid: own!.pid, startedAt: Date.now() });
      let timedOut = false;
      let aborted = false;
      const timer = setTimeout(() => {
        timedOut = true;
        if (own) void this.killSession(own);
      }, spec.timeoutSec * 1000);
      const onAbort = () => {
        aborted = true;
        if (own) void this.killSession(own);
      };
      if (spec.signal?.aborted) onAbort();
      else spec.signal?.addEventListener("abort", onAbort, { once: true });
      // The run's memory: the largest resident total of its session's processes, sampled (one sample at a time, read
      // without blocking where reading runs a program).
      let peak: number | null = null;
      let sampling = false;
      const sample = () => {
        if (!own || sampling) return;
        sampling = true;
        void this.membersNow(own)
          .then((pids) => processFacts().rssOfAsync(pids))
          .then((now) => {
            if (now !== null) peak = Math.max(peak ?? 0, now);
          }, () => {})
          .finally(() => (sampling = false));
      };
      const sampler = setInterval(sample, 200);
      sampler.unref();
      setImmediate(sample);
      const stopWatching = () => {
        clearTimeout(timer);
        clearInterval(sampler);
        spec.signal?.removeEventListener("abort", onAbort);
      };
      child.once("error", (err) => {
        stopWatching();
        const message = `cannot start ${spec.argv[0]}: ${err.message}`;
        writeSync(fd, `${message}\n`);
        closeSync(fd);
        done({ code: null, timedOut: false, ms: Date.now() - t0, launchError: message });
      });
      child.once("exit", (code, sig) => {
        stopWatching();
        closeSync(fd);
        if (held) macCpu().release(held);
        // A hook leaves nothing behind (§app.project-services/supervisor): its session goes with it.
        void (own ? this.membersNow(own) : Promise.resolve([])).then((left) => {
          const leftover = left.length;
          const finish = () => done({ code: code ?? (sig ? 128 : null), timedOut, ms: Date.now() - t0, peakBytes: peak, ...(leftover ? { leftover } : {}), ...(aborted ? { aborted } : {}) });
          if (own && leftover) void this.killSession(own).then(finish);
          else finish();
        });
      });
    });
  }
  async units(prefix: string) {
    try {
      return readdirSync(this.procsDir())
        .filter((f) => f.endsWith(".json") && f.startsWith(prefix))
        .map((f) => f.slice(0, -5));
    } catch {
      return [];
    }
  }
  /** Tests only: remove a unit's log. */
  clearLog(unit: string) {
    if (existsSync(this.logFile(unit))) rmSync(this.logFile(unit));
  }
}

/** Write `text` to `file` whole or not at all: a temp file beside it, then a rename over it. */
function writeWhole(file: string, text: string, mode?: number): void {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    writeFileSync(tmp, text, mode === undefined ? {} : { mode });
    renameSync(tmp, file);
  } catch (err) {
    try { rmSync(tmp, { force: true }); } catch { /* gone */ }
    throw err;
  }
}
