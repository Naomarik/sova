import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import type { Hono } from "hono";
import { agentCoresRule, type AgentCpuState } from "../shared/agent-cpu";
import { check } from "../shared/form-rules";
import { macCpu, type MacCpu } from "./agent-cpu-mac";
import { yourClickRefusal } from "./page-only";
import { realExec, type Exec } from "./project-services/drivers";
import { stateRoot } from "./state-root";

/**
 * The agents' share of the CPU, on Linux with a systemd user manager (al_1 a5, a6).
 *
 * Every agent process Sova starts lives in systemd's `sova.slice`: chats in `sova-chats.slice`, their
 * background jobs in `sova-jobs.slice`, project services in `sova-services.slice` (a dash nests a slice
 * under its prefix), and, while the ceiling is on, the merge queue's checks and the page build after
 * landings in `sova-checks.slice` (server/merge-queue/cpu-limit.ts), which weighs more there
 * (CHECKS_CPU_WEIGHT) so a landing comes first. The server itself runs elsewhere (`app.slice`, a
 * sibling at the default weight 100), so a CPUWeight on the server's own unit never competed with the agents. At every start the server
 * gives `sova.slice` a lower CPUWeight (AGENTS_CPU_WEIGHT), so when the CPU is short the server's side
 * wins; and it holds the user's optional ceiling, "Agents may use at most N of M cores", as
 * `CPUQuota=N×100%` on the same slice. The checks' slice gets its weight at the same moments. While a merge queue
 * step runs under the limit, the chats', jobs' and services' slices are held to about a quarter of it together
 * (holdAgents), lifted when the last step ends, at every start, and when the limit changes.
 *
 * Both are set with `systemctl --user set-property --runtime`: Sova's own file
 * (`<state root>/agent-cpu.json`) is the one record of the ceiling and the server applies it at every
 * start, so a runtime drop-in (gone at logout or reboot) never outlives what Sova remembers, and nothing
 * is left in `~/.config/systemd` once Sova is gone. Turning the ceiling off sets `CPUQuota=` (none).
 *
 * Opt-in by identity: only a server that runs as Sova's installed service (SOVA_SERVICE_UNITS, read from
 * `/proc/self/cgroup`) ever touches the slice. A dev, hermetic, test, merge-copy or load-experiment server
 * shares the machine's one `sova.slice` with the real server, so it leaves it alone whatever its
 * environment says. Also a no-op on a Linux without a user manager, when this server's chats
 * run in another slice (a test run's `SOVA_CHAT_SLICE`, detached chats), when this server itself runs
 * inside `sova.slice`, and with `SOVA_AGENT_CPU=off` (dev:hermetic and the test runner set it too).
 * The command runner and the cgroup reader are injected: tests never reach systemd.
 *
 * On macOS there is no slice: the same record turns on Sova's own throttler (server/agent-cpu-mac/), which pauses the
 * units this server started in short slices to hold them to the ceiling (landings first), and starts them at utility
 * QoS. The installed service there is the launchd agent: this process is the running pid launchd names for the job
 * `XPC_SERVICE_NAME` names (`launchctl print` in the GUI domain only: a desktop install; one install.sh loads into
 * the user domain, with no GUI session, keeps the switch disabled), its parent launchd itself. A chat's tools and the servers they start
 * inherit `XPC_SERVICE_NAME` from the real server, never that. `SOVA_AGENT_CPU=off` refuses as on Linux, and
 * `SOVA_AGENT_CPU=own` lets a copy that isn't the installed one (a hermetic server, to try the limit) hold its own
 * agents: the throttler only ever touches the units of the server that runs it. It reads the process table through
 * Bun's FFI, so it needs the server on Bun.
 */

export const AGENTS_SLICE = "sova.slice";
/** `sova.slice`'s CPU weight: a fifth of the default 100 its siblings (`app.slice`, where the server runs) keep. */
export const AGENTS_CPU_WEIGHT = 20;
/** The merge queue's checks' slice, inside `sova.slice` (server/merge-queue/cpu-limit.ts runs them there while the
    limit is on). */
export const CHECKS_SLICE = "sova-checks.slice";
/** Its weight within `sova.slice`: four times its siblings' default 100 (the chats', jobs', services'), so a landing
    comes first. */
export const CHECKS_CPU_WEIGHT = 400;
/** The agents' work beside the checks in `sova.slice`: chats, their background jobs, project services. While a
    merge queue step runs under the limit they are held back to about a quarter of it together (holdAgents). */
export const HELD_SLICES: readonly string[] = ["sova-chats.slice", "sova-jobs.slice", "sova-services.slice"];
/** The share of the limit the held slices keep together while a step runs; the landing gets the rest. */
export const HELD_SHARE = 0.25;
/** Each held slice's CPUQuota (percent of one core) for a limit of `max` cores: an equal third of the quarter, at
    least 1%. Pure. */
export const heldQuotaPercent = (max: number): number => Math.max(1, Math.round((max * 100 * HELD_SHARE) / HELD_SLICES.length));
export const AGENT_CPU_FILE = "agent-cpu.json";
export const agentCpuPath = (): string => join(stateRoot(), AGENT_CPU_FILE);
/** The default chats' and jobs' slices (server/chat-runtime/supervisor.ts CHAT_SLICE, server/background-jobs-capture.ts JOBS_SLICE). */
const DEFAULT_SLICES: Record<string, string> = { SOVA_CHAT_SLICE: "sova-chats.slice", SOVA_JOBS_SLICE: "sova-jobs.slice" };
const SYSTEMCTL_MS = 5_000;
/** The units an installed Sova server runs as: install.sh's `sova.service`, and `sova-runtime.service`. */
export const SOVA_SERVICE_UNITS: readonly string[] = ["sova.service", "sova-runtime.service"];

/** The unit this process runs in, from `/proc/self/cgroup`'s unified (`0::`) line: its last path part, or null. */
export function ownUnit(cgroup: string | null): string | null {
  const line = cgroup?.split("\n").find((l) => l.startsWith("0::"));
  return line?.slice(3).trim().split("/").pop() || null;
}

const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));
const log = (line: string) => console.log(`[agent-cpu] ${line}`);

/** A refusal or failure of a change, with the status the route answers. */
export class AgentCpuError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 409 | 502,
  ) {
    super(message);
  }
}

export interface AgentCpuDeps {
  exec?: Exec;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  cores?: () => number;
  /** This process's own cgroup (`/proc/self/cgroup`'s text), or null when unreadable. */
  ownCgroup?: () => string | null;
  /** The saved ceiling's file. */
  file?: () => string;
  /** The slices held back while merge queue steps run (default HELD_SLICES; tests: stand-ins). */
  heldSlices?: readonly string[];
  /** macOS: this process's pid and its parent's (launchd's job is the server itself, launchd its parent). */
  pid?: number;
  ppid?: () => number;
  /** macOS: the throttler (server/agent-cpu-mac/). */
  mac?: () => Pick<MacCpu, "readable" | "set" | "cores">;
}

const LAUNCHCTL_MS = 5_000;
const NOT_INSTALLED_MAC = "Only Sova's installed service sets this; this copy isn't run by launchd as Sova.";

/** macOS's reasons this server leaves the agents alone, from what it knows without asking launchd (pure). */
function darwinStaticObstacle(env: NodeJS.ProcessEnv, ppid: number | undefined): string | null {
  const mode = (env.SOVA_AGENT_CPU ?? "").trim().toLowerCase();
  if (mode === "off") return "This copy of Sova leaves the agents' CPU alone (SOVA_AGENT_CPU=off).";
  if (mode === "own") return null;
  const label = env.XPC_SERVICE_NAME?.trim();
  if (!label || label === "0" || ppid !== 1) return NOT_INSTALLED_MAC;
  return null;
}

/** The running pid of a `launchctl print` job, or null (pure). */
export function launchdPid(stdout: string): number | null {
  const m = /^\tpid = (\d+)$/m.exec(stdout);
  return m ? Number(m[1]) : null;
}

/**
 * Why this server leaves the agents' slice alone, from what it knows without asking systemd, or null.
 * One sentence, shown under the setting.
 */
export function staticObstacle(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, ownCgroup: string | null, ppid?: number): string | null {
  if (platform === "darwin") return darwinStaticObstacle(env, ppid);
  if (platform !== "linux") return `This needs Linux with systemd, or macOS. On ${platform}, Sova can't limit the agents' CPU.`;
  if ((env.SOVA_AGENT_CPU ?? "").trim().toLowerCase() === "off") return "This copy of Sova leaves the agents' CPU alone (SOVA_AGENT_CPU=off).";
  if ((env.SOVA_CHAT_DRIVER ?? "").trim() === "detached") return "Chats run as detached processes here, not in systemd's sova.slice.";
  for (const [name, dflt] of Object.entries(DEFAULT_SLICES)) {
    const v = env[name]?.trim();
    if (v && v !== dflt) return `This copy's agents run in their own slice (${v}), not in sova.slice.`;
  }
  const unified = ownCgroup?.split("\n").find((l) => l.startsWith("0::"));
  if (unified?.includes(`/${AGENTS_SLICE}/`)) return "This server runs inside sova.slice itself, so a limit there would slow it too.";
  const unit = ownUnit(ownCgroup);
  if (!unit || !SOVA_SERVICE_UNITS.includes(unit)) return `Only Sova's installed service sets this; this copy runs ${unit ? `as ${unit}` : "outside a systemd service"}.`;
  return null;
}

/** systemd's timespan (`4s`, `1.500000s`, `500ms`, `1min 4s`) in seconds, or null for `infinity` or anything else. */
export function timespanSeconds(text: string): number | null {
  const t = text.trim();
  if (!t || t === "infinity") return null;
  const unit: Record<string, number> = { us: 1e-6, ms: 1e-3, s: 1, min: 60, h: 3600 };
  let total = 0;
  for (const part of t.split(/\s+/)) {
    const m = /^(\d+(?:\.\d+)?)(us|ms|s|min|h)$/.exec(part);
    if (!m) return null;
    total += Number(m[1]) * unit[m[2]!]!;
  }
  return total;
}

/** `systemctl show`'s `KEY=value` lines as a record. */
const props = (stdout: string): Record<string, string> =>
  Object.fromEntries(
    stdout
      .split("\n")
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)] as const)
      .filter(([k]) => k),
  );

/** What systemd holds on the slice: its weight (null: not set) and its quota in cores (null: none). */
interface SliceNow {
  weight: number | null;
  quotaCores: number | null;
}

export class AgentCpu {
  private readonly exec: Exec;
  private readonly env: NodeJS.ProcessEnv;
  private readonly platform: NodeJS.Platform;
  private readonly cores: () => number;
  private readonly ownCgroup: () => string | null;
  private readonly file: () => string;
  private readonly held: readonly string[];
  private readonly pid: number;
  private readonly ppid: () => number;
  private readonly mac: () => Pick<MacCpu, "readable" | "set" | "cores">;
  private probe: Promise<string | null> | null = null;
  /** The saved setting as this server last read or wrote it (savedKnown); null: not read yet. */
  private known: { max: number | null } | null = null;
  /** This process placed a hold on the agents' slices (holdAgents) that isn't lifted yet. */
  private holding = false;
  /** Changes run one at a time. */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(d: AgentCpuDeps = {}) {
    this.exec = d.exec ?? realExec;
    this.env = d.env ?? process.env;
    this.platform = d.platform ?? process.platform;
    this.cores = d.cores ?? availableParallelism;
    this.ownCgroup =
      d.ownCgroup ??
      (() => {
        try {
          return readFileSync("/proc/self/cgroup", "utf8");
        } catch {
          return null;
        }
      });
    this.file = d.file ?? agentCpuPath;
    this.held = d.heldSlices ?? HELD_SLICES;
    this.pid = d.pid ?? process.pid;
    this.ppid = d.ppid ?? (() => process.ppid);
    this.mac = d.mac ?? macCpu;
  }

  private get darwin(): boolean {
    return this.platform === "darwin";
  }

  /** Why the slice is left alone, or null: the static reasons, then whether a user manager answers (asked once). */
  obstacle(): Promise<string | null> {
    this.probe ??= (async () => {
      const why = staticObstacle(this.env, this.platform, this.darwin ? null : this.ownCgroup(), this.ppid());
      if (why) return why;
      if (this.darwin) return this.darwinObstacle();
      const r = await this.systemctl(["show", "--property=Version"]);
      return r.code === 0 ? null : "No systemd user manager answers on this computer, so agents don't run in a slice Sova can limit.";
    })();
    return this.probe;
  }

  /** macOS, past the static reasons: the process table must be readable, and launchd must run this very process as
      the job its environment names (unless SOVA_AGENT_CPU=own). */
  private async darwinObstacle(): Promise<string | null> {
    if (!this.mac().readable()) return "This needs Sova on Bun: on macOS it reads the agents' CPU through Bun's FFI.";
    if ((this.env.SOVA_AGENT_CPU ?? "").trim().toLowerCase() === "own") return null;
    const label = this.env.XPC_SERVICE_NAME!.trim();
    // The GUI domain only, as the user decided: a desktop install. One install.sh loads into user/<uid> (no GUI
    // session, a login over ssh) is never asked about, and keeps the switch disabled with the same reason.
    const r = await this.exec("launchctl", ["print", `gui/${process.getuid?.() ?? 0}/${label}`], { timeoutMs: LAUNCHCTL_MS }).catch(() => null);
    return r?.code === 0 && launchdPid(r.stdout) === this.pid ? null : NOT_INSTALLED_MAC;
  }

  /** Linux: whether this process is Sova's installed service (its unit, from /proc/self/cgroup), the identity the gate
      checks. */
  private installedService(): boolean {
    const unit = ownUnit(this.ownCgroup());
    return !!unit && SOVA_SERVICE_UNITS.includes(unit);
  }

  /** The saved setting as this server last read or wrote it, for what asks often (the Resource monitor's tick): read
      once, then kept by every write and by matchFile. */
  savedKnown(): number | null {
    this.known ??= { max: this.saved() };
    return this.known.max;
  }

  /** The saved ceiling in cores, or null (no file: off, the default). A file that isn't a whole number ≥ 1 counts as off, with a warning. */
  saved(): number | null {
    let text: string;
    try {
      text = readFileSync(this.file(), "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException | null)?.code !== "ENOENT") log(`${this.file()} unreadable (${msg(err)}); no ceiling`);
      return null;
    }
    try {
      const v = (JSON.parse(text) as { maxCores?: unknown } | null)?.maxCores;
      if (v === null || v === undefined) return null;
      if (typeof v === "number" && Number.isInteger(v) && v >= 1) return v;
    } catch {
      /* below */
    }
    log(`${this.file()} holds no whole maxCores; no ceiling`);
    return null;
  }

  async state(): Promise<AgentCpuState> {
    const why = await this.obstacle();
    if (this.darwin) return { available: why === null, why, cores: this.cores(), maxCores: this.saved(), inForce: why ? null : this.mac().cores() };
    const now = why ? null : await this.now().catch(() => null);
    return { available: why === null, why, cores: this.cores(), maxCores: this.saved(), inForce: now?.quotaCores ?? null };
  }

  /**
   * At a server's start: the lower weight, and the saved ceiling (or none), each set only where
   * systemd holds something else. Never throws; says what it did.
   */
  applyAtStart(): Promise<void> {
    return this.serial(async () => {
      const max = this.saved();
      // Off on macOS: nothing of the limit runs, its availability probe (launchctl, the process table) included; that
      // is asked when Settings → General reads the setting (state()).
      if (max === null && this.darwin) return;
      const why = await this.obstacle();
      if (why) {
        log(`left alone: ${why}`);
        // Saved on, and this is Sova's installed service, though something now keeps it from the limit: a hold a crash
        // left on the agents' slices is still lifted (a failure is logged; the start goes on). Never from any other
        // copy of Sova (dev, hermetic, test, merge copy): those never touch the shared slices.
        if (max !== null && !this.darwin && this.installedService()) await this.lift("at start");
        return;
      }
      if (this.darwin) return this.holdOnMac(max);
      try {
        const now = await this.now();
        const set: string[] = [];
        if (now.weight !== AGENTS_CPU_WEIGHT) set.push(`CPUWeight=${AGENTS_CPU_WEIGHT}`);
        if (now.quotaCores !== max) set.push(quotaProperty(max));
        if (set.length) await this.setProperty(set);
        log(`${AGENTS_SLICE}: CPUWeight=${AGENTS_CPU_WEIGHT}, ${max === null ? "no CPU ceiling" : `at most ${max} of ${this.cores()} cores`}${set.length ? "" : " (already so)"}`);
      } catch (err) {
        log(`couldn't set ${AGENTS_SLICE}'s CPU: ${msg(err)}`);
      }
      // Off: nothing more (sova.slice's weight above is as it always was). Turning it off lifted any hold before the
      // file said off, so an off file never has one left behind.
      if (max === null) return;
      await this.checksWeight();
      // A server that stopped mid-landing (a crash, a restart) never leaves the agents held back.
      await this.lift("at start");
    });
  }

  /**
   * While a merge queue step runs under the limit (server/merge-queue/cpu-limit.ts counts them): the chats', jobs'
   * and services' slices each get CPUQuota=heldQuotaPercent(max), so together they keep about a quarter of the limit
   * and the landing gets the rest. Runtime only. Never throws; says what it did.
   */
  holdAgents(max: number): Promise<void> {
    return this.serial(async () => {
      // macOS has no slices to hold: there the throttler gives a running step its share itself (server/agent-cpu-mac/).
      if (this.darwin || (await this.obstacle())) return;
      const pct = heldQuotaPercent(max);
      try {
        this.holding = true;
        for (const slice of this.held) await this.setProperty([`CPUQuota=${pct}%`], slice);
        log(`holding the agents back while the merge queue checks: ${this.held.join(", ")} at most ${pct}% each (about a quarter of the ${max}-core limit together)`);
      } catch (err) {
        log(`couldn't hold the agents back for the merge queue: ${msg(err)}`);
      }
    });
  }

  /** The last running step ended, or the server stops: the hold is lifted. Only after a hold this process placed, or
      with the limit saved on (off asks nothing of systemd). Never throws. */
  releaseAgents(): Promise<void> {
    return this.serial(async () => {
      if (this.darwin || (!this.holding && this.saved() === null) || (await this.obstacle())) return;
      await this.lift("the merge queue's steps ended");
    });
  }

  /** Lift the hold (CPUQuota= on each held slice that has one). Says what it lifted and why; never throws, unless
      `strict` (turning the limit off: the file keeps "on" when the hold can't be lifted). */
  private async lift(why: string, strict = false): Promise<void> {
    try {
      const held: string[] = [];
      for (const slice of this.held) {
        if ((await this.now(slice)).quotaCores === null) continue;
        await this.setProperty(["CPUQuota="], slice);
        held.push(slice);
      }
      this.holding = false;
      if (held.length) log(`agents no longer held back (${why}): ${held.join(", ")}`);
    } catch (err) {
      log(`couldn't lift the agents' hold (${why}): ${msg(err)}`);
      if (strict) throw err;
    }
  }

  /** The checks' slice's weight, set only where systemd holds something else. Never throws; says a failure. */
  private async checksWeight(): Promise<void> {
    try {
      if ((await this.now(CHECKS_SLICE)).weight === CHECKS_CPU_WEIGHT) return;
      await this.setProperty([`CPUWeight=${CHECKS_CPU_WEIGHT}`], CHECKS_SLICE);
      log(`${CHECKS_SLICE}: CPUWeight=${CHECKS_CPU_WEIGHT}`);
    } catch (err) {
      log(`couldn't set ${CHECKS_SLICE}'s CPU weight: ${msg(err)}`);
    }
  }

  /**
   * After the file was put back by someone else (a refused settings card restores it byte for byte): systemd
   * follows the file. Throws when systemd refuses, so the caller can say the change stayed.
   */
  matchFile(): Promise<void> {
    return this.serial(async () => {
      const max = this.saved();
      this.known = { max };
      // Off on macOS with nothing held: nothing to follow, and nothing of the limit asked.
      if (this.darwin && max === null && this.mac().cores() === null) return;
      if (await this.obstacle()) return;
      if (this.darwin) return this.holdOnMac(max);
      if ((await this.now()).quotaCores === max) return;
      await this.setProperty([quotaProperty(max)]);
      // A hold sized for another limit goes; off with none placed asks nothing more.
      if (max !== null || this.holding) await this.lift(max === null ? "the limit is off" : "the limit changed");
    });
  }

  /** Set the ceiling (cores) or remove it (null): systemd first, then the file; a refusal changes neither. */
  set(raw: unknown): Promise<AgentCpuState> {
    return this.serial(async () => {
      const why = await this.obstacle();
      if (why) throw new AgentCpuError(`${why} Nothing changed.`, 409);
      let max: number | null = null;
      if (raw !== null) {
        const r = check(agentCoresRule(this.cores()), raw);
        if (!r.ok || r.value === null) throw new AgentCpuError(r.ok ? "Expected { maxCores: <whole number> | null }." : r.message, 400);
        max = r.value;
      }
      const before = this.saved();
      if (this.darwin) {
        // Off: everything let go first (all continued, the paused set's file gone, the throttler stopped), then the
        // file says off. A crash between leaves "on" saved, so the next start continues what is left.
        if (max === null) this.holdOnMac(null);
        try {
          this.write(max);
        } catch (err) {
          if (max === null && before !== null) this.holdOnMac(before);
          throw new AgentCpuError(`Couldn't save the setting (${msg(err)}). Nothing changed.`, 502);
        }
        if (max !== null) this.holdOnMac(max);
        return this.state();
      }
      // Off: the agents' hold is lifted first, then sova.slice's ceiling, then the file says off. A crash or a failure
      // at any point leaves "on" saved, so the next start lifts what is left.
      if (max === null && before !== null) {
        try {
          await this.lift("the limit is off", true);
        } catch (err) {
          throw new AgentCpuError(`systemd didn't lift the agents' hold: ${msg(err)} Nothing changed.`, 502);
        }
      }
      try {
        await this.setProperty([quotaProperty(max)]);
      } catch (err) {
        throw new AgentCpuError(`systemd didn't take the change: ${msg(err)} Nothing changed.`, 502);
      }
      try {
        this.write(max);
      } catch (err) {
        // The file is the record: put systemd back as it was, so the two never disagree.
        await this.setProperty([quotaProperty(before)]).catch(() => {});
        throw new AgentCpuError(`Couldn't save the setting (${msg(err)}). Nothing changed.`, 502);
      }
      log(max === null ? `${AGENTS_SLICE}: CPU ceiling removed` : `${AGENTS_SLICE}: at most ${max} of ${this.cores()} cores`);
      if (max === null) return this.state();
      await this.checksWeight();
      // Another number of cores: a hold sized for the old limit goes (the next step holds anew).
      if (before !== null && max !== before) await this.lift("the limit changed");
      return this.state();
    });
  }

  /** macOS: the throttler holds the agents to `max` cores, or lets them go. */
  private holdOnMac(max: number | null): void {
    // Landing first as on Linux: while a merge queue step runs, the agents keep HELD_SHARE of the limit.
    if (!this.mac().set(max, HELD_SHARE)) {
      log("couldn't read the process table: no CPU ceiling");
      return;
    }
    log(max === null ? "no CPU ceiling" : `agents held to at most ${max} of ${this.cores()} cores (paused in short slices, landings first)`);
  }

  private write(max: number | null): void {
    const file = this.file();
    if (max === null) {
      rmSync(file, { force: true });
      this.known = { max: null };
      return;
    }
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ maxCores: max }, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, file);
    this.known = { max };
  }

  private async now(slice = AGENTS_SLICE): Promise<SliceNow> {
    const r = await this.systemctl(["show", slice, "--property=CPUWeight", "--property=CPUQuotaPerSecUSec"]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || `systemctl show exited ${r.code}`);
    const p = props(r.stdout);
    const w = Number(p.CPUWeight);
    // [not set] or the "unset" sentinel (2^64−1) are no weight.
    const weight = /^\d+$/.test(p.CPUWeight ?? "") && w >= 1 && w <= 10_000 ? w : null;
    const secs = timespanSeconds(p.CPUQuotaPerSecUSec ?? "");
    return { weight, quotaCores: secs === null ? null : Math.round(secs * 100) / 100 };
  }

  private async setProperty(assignments: string[], slice = AGENTS_SLICE): Promise<void> {
    const r = await this.systemctl(["set-property", "--runtime", slice, ...assignments]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || `systemctl set-property exited ${r.code}`);
  }

  private systemctl(args: string[]) {
    return this.exec("systemctl", ["--user", ...args], { timeoutMs: SYSTEMCTL_MS });
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.catch(() => {});
    return next;
  }
}

/** The quota assignment for a ceiling of `max` cores, or none. */
export const quotaProperty = (max: number | null): string => `CPUQuota=${max === null ? "" : `${max * 100}%`}`;

let shared: AgentCpu | null = null;
export const agentCpu = (): AgentCpu => (shared ??= new AgentCpu());
/** Tests: the one the server uses, with a stand-in systemctl (null: the real one again). */
export const setAgentCpuForTest = (cpu: AgentCpu | null): void => void (shared = cpu);

const NO_STORE = { "Cache-Control": "no-store" };

/** GET and PUT `/api/settings/agent-cpu` (Settings → General's Agents' CPU). Reading is any gated caller's;
    a change is the user's own click on their page alone (§app.access/your-click): never a chat, a script,
    an extension, the Overseer or another computer. */
export function registerAgentCpuRoutes(app: Hono, cpu: () => AgentCpu = agentCpu): void {
  app.get("/api/settings/agent-cpu", async (c) => c.json(await cpu().state(), 200, NO_STORE));
  app.put("/api/settings/agent-cpu", async (c) => {
    const notYou = yourClickRefusal(c, "agentCpu");
    if (notYou) return notYou;
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      body = undefined;
    }
    const max = body && typeof body === "object" && "maxCores" in body ? (body as { maxCores: unknown }).maxCores : undefined;
    if (max === undefined) return c.json({ error: "Expected { maxCores: <whole number> | null }." }, 400);
    try {
      return c.json(await cpu().set(max), 200, NO_STORE);
    } catch (err) {
      if (err instanceof AgentCpuError) return c.json({ error: err.message }, err.status);
      throw err;
    }
  });
}
