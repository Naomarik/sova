import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import type { Hono } from "hono";
import { agentCoresRule, type AgentCpuHold, type AgentCpuState } from "../shared/agent-cpu";
import { check } from "../shared/form-rules";
import { inForce } from "../shared/settings/in-force";
import { GENERAL } from "../shared/settings/general";
import type { InForceOf } from "../shared/settings-kit/read-point";
import { macCpu, type MacCpu } from "./agent-cpu-mac";
import { AGENTS_CPU_WEIGHT, CHECKS_CPU_WEIGHT, HELD_SHARE, heldQuotaPercent, REAL_NAMES, REAL_TREE, SLICE_ENV, sliceTree, type SliceTree } from "./agent-slices";
import { yourClickRefusal } from "./page-only";
import { realExec, sliceCgroupPath, userManagerCgroup, type Exec } from "./project-services/drivers";
import { stateRoot } from "./state-root";

/**
 * The agents' share of the CPU, on Linux with a systemd user manager (al_1 a5, a6).
 *
 * Every agent process Sova starts lives in systemd's `sova.slice` (CEILING_SLICE), which holds the user's
 * optional ceiling, and, inside it, in one tree: chats, their background jobs and project services are the
 * leaves of `sova-agents.slice` (AGENTS_SLICE: `sova-agents-chats.slice`, `sova-agents-jobs.slice`,
 * `sova-agents-services.slice`; a dash nests a slice under its prefix), and, while the ceiling is on, the
 * merge queue's checks and the page build after landings run beside that parent in `sova-checks.slice`
 * (server/merge-queue/cpu-limit.ts), which weighs more (CHECKS_CPU_WEIGHT) so a landing comes first. The
 * server itself runs elsewhere (`app.slice`, a sibling at the default weight 100), so a CPUWeight on the
 * server's own unit never competed with the agents. At every start the server gives the ceiling slice a
 * lower CPUWeight (AGENTS_CPU_WEIGHT), so when the CPU is short the server's side wins; and it holds the
 * ceiling, "Agents may use at most N of M cores", as `CPUQuota=N×100%` on that slice. The checks' slice
 * gets its weight at the same moments. While a merge queue step runs under the limit, the agents' parent is
 * held to HELD_SHARE (three quarters) of it as one allowance, which its three leaves draw from by need, so
 * an idle group's part goes to a busy one (holdAgents); it is lifted when the last step ends, at every
 * start, and when the limit changes. The checks keep the rest of the limit, a quarter at least.
 *
 * The whole tree is nameable, so a copy can hold its own agents (SOVA_AGENT_CPU=own; a6's load proof):
 * `SOVA_CEILING_SLICE` and `SOVA_AGENTS_SLICE` name the top and the parent, their leaves follow by the
 * nesting rule, and `SOVA_CHAT_SLICE`, `SOVA_JOBS_SLICE`, `SOVA_SERVICES_SLICE`, `SOVA_CHECKS_SLICE` name
 * any leaf directly (a test run's own chat slice). An ordinary server ignores them: only Sova's installed
 * service sets the machine's real slices.
 *
 * One transition. Chats, jobs and services a server started before the parent existed still live in
 * `sova-chats.slice`, `sova-jobs.slice` and `sova-services.slice`, the ceiling's own leaves, until they
 * reload: systemd cannot move a running unit to another slice. While one of those is still populated, a
 * hold lowers the ceiling itself to the same share too (legacyBusy), so those units stay inside the one
 * allowance; once they are gone, the hold is the agents' parent's alone again.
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

/** The agents' slice tree (the ceiling's `sova.slice`, the checks' `sova-checks.slice` beside the agents' parent
    `sova-agents.slice`, and its leaves) and its naming variables live in server/agent-slices.ts: the chat supervisor,
    background jobs and project services put their units there too. */
export {
  AGENTS_CPU_WEIGHT,
  AGENTS_SLICE,
  AGENT_SLICES,
  CEILING_SLICE,
  CHECKS_CPU_WEIGHT,
  CHECKS_SLICE,
  childSlice,
  HELD_SHARE,
  heldQuotaPercent,
  LEGACY_SLICES,
  REAL_TREE,
  sliceTree,
  type SliceTree,
} from "./agent-slices";
/** A starting chat or worker unit's CPU weight (al_1 a4): ten times its running siblings' default 100, so a start is
    not queued behind every chat already running. It goes back to DEFAULT_CPU_WEIGHT once its hello says ready, or
    when its start fails. */
export const START_CPU_WEIGHT = 1000;
/** A chat or worker unit's usual CPU weight: systemd's own default, set back once a start is over. */
export const DEFAULT_CPU_WEIGHT = 100;
export const AGENT_CPU_FILE = "agent-cpu.json";
export const agentCpuPath = (): string => join(stateRoot(), AGENT_CPU_FILE);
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

/** Settings → General's read point answer for the agents' CPU ceiling: its value, what is stored and why. */
export type AgentCpuInForce = InForceOf<"general.agent-cpu">;

/** A stored ceiling as only its owner reads it: null is explicitly no ceiling; a whole number ≥ 1 is stored; anything else holds nothing. */
const parseMaxCores = (raw: unknown): number | null | undefined => {
  if (raw === null) return null;
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 1 ? raw : undefined;
};

/** One read of the file: the parsed document and the trouble the saved() warning names, if any. */
function readState(file: string): { doc: unknown; trouble?: string } {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code === "ENOENT") return { doc: undefined };
    return { doc: null, trouble: `unreadable (${msg(err)})` };
  }
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { doc: null, trouble: "holds no whole maxCores" };
  }
  const raw = (v as { maxCores?: unknown } | null)?.maxCores;
  if (raw === null || raw === undefined) return { doc: v };
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 1) return { doc: v };
  return { doc: v, trouble: "holds no whole maxCores" };
}

const pointOf = (state: { doc: unknown }): AgentCpuInForce => ({
  "general.agent-cpu": inForce(GENERAL["general.agent-cpu"], { doc: state.doc, parse: parseMaxCores }),
});

/**
 * The one read point of Settings → General's agents' CPU ceiling (rule R3): general.agent-cpu from
 * <state root>/agent-cpu.json, read afresh at every call through the shared in-force rule. A whole number of cores ≥ 1
 * is stored; an explicit null is a stored none; no file holds the default null (off); a file that is unreadable or holds
 * no whole number counts as off with the saved() warning. AgentCpu.saved() answers through the same read.
 */
export function agentCpuInForce(file: string = agentCpuPath()): AgentCpuInForce {
  const state = readState(file);
  if (state.trouble) log(`${file} ${state.trouble}; no ceiling`);
  return pointOf(state);
}

/** Write the saved ceiling (cores) or remove it (null): the owner's writer. */
export function writeAgentCpuFile(max: number | null, file: string = agentCpuPath()): void {
  if (max === null) {
    rmSync(file, { force: true });
    return;
  }
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ maxCores: max }, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
}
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
  /** macOS: this process's pid and its parent's (launchd's job is the server itself, launchd its parent). */
  pid?: number;
  ppid?: () => number;
  /** macOS: the throttler (server/agent-cpu-mac/). */
  mac?: () => Pick<MacCpu, "readable" | "set" | "cores" | "landings">;
  /** The tree the agents run in (default: sliceTree(env)); tests: stand-in slices. */
  tree?: SliceTree;
  /** Whether a unit of an earlier server still runs in a legacy leaf (default: legacyBusy(tree)). */
  legacyBusy?: () => boolean;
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
 * Why this server leaves the agents' slices alone, from what it knows without asking systemd, or null. One sentence,
 * shown under the setting.
 */
export function staticObstacle(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, ownCgroup: string | null, ppid?: number): string | null {
  if (platform === "darwin") return darwinStaticObstacle(env, ppid);
  if (platform !== "linux") return `This needs Linux with systemd, or macOS. On ${platform}, Sova can't limit the agents' CPU.`;
  const mode = (env.SOVA_AGENT_CPU ?? "").trim().toLowerCase();
  if (mode === "off") return "This copy of Sova leaves the agents' CPU alone (SOVA_AGENT_CPU=off).";
  if ((env.SOVA_CHAT_DRIVER ?? "").trim() === "detached") return "Chats run as detached processes here, not in systemd's sova.slice.";
  if (mode === "own") {
    // A copy that names its own tree may hold it (a hermetic server trying the limit; a6's load proof). Never the
    // machine's real slices (an own copy naming one of those would hold the real chats, jobs, services or checks), and
    // never a slice that isn't a copy's own by shape (`app.slice`, `user.slice`, `-.slice`, another copy's tree): a
    // quota or weight there would hit the user's desktop.
    return ownTreeObstacle(sliceTree(env));
  }
  for (const [name, dflt] of SLICE_ENV) {
    const v = env[name]?.trim();
    if (v && v !== dflt) return `This copy's agents run in their own slice (${v}), not in sova.slice.`;
  }
  const unified = ownCgroup?.split("\n").find((l) => l.startsWith("0::"));
  if (unified?.includes(`/${REAL_TREE.ceiling}/`)) return "This server runs inside sova.slice itself, so a limit there would slow it too.";
  const unit = ownUnit(ownCgroup);
  if (!unit || !SOVA_SERVICE_UNITS.includes(unit)) return `Only Sova's installed service sets this; this copy runs ${unit ? `as ${unit}` : "outside a systemd service"}.`;
  return null;
}

/**
 * Why an `SOVA_AGENT_CPU=own` copy may not hold the tree it names, or null: its own names by shape
 * (`sova_<lowercase words>[-<words>].slice`), never the machine's real slices, and every other slice nested under its
 * ceiling by systemd's dash rule. Pure.
 */
export function ownTreeObstacle(tree: SliceTree): string | null {
  const own = /^sova_[a-z0-9_]+(-[a-z0-9_]+)*\.slice$/;
  const names = [tree.ceiling, tree.agents, tree.chats, tree.jobs, tree.services, tree.checks];
  if (names.some((s) => REAL_NAMES.has(s))) return "SOVA_AGENT_CPU=own needs this copy's own slice names (SOVA_CEILING_SLICE and SOVA_AGENTS_SLICE), not sova.slice's.";
  if (names.some((s) => !own.test(s))) return `SOVA_AGENT_CPU=own needs slices of a copy's own shape (sova_<name>.slice), not ${names.find((s) => !own.test(s))}.`;
  const under = [tree.agents, tree.chats, tree.jobs, tree.services, tree.checks].filter((s) => !s.startsWith(`${tree.ceiling.replace(/\.slice$/, "")}-`));
  if (under.length) return `SOVA_AGENT_CPU=own needs its slices under its ceiling slice (${tree.ceiling}), not ${under.join(", ")}.`;
  return null;
}

/**
 * Whether a unit an earlier server started still runs in one of the ceiling's legacy leaves (chats, jobs, services
 * before the agents' parent): a slice's `cgroup.events` says whether it holds processes, itself or below. False when
 * the host's cgroup tree can't be read: then the hold is the parent's alone.
 */
export function legacyBusy(tree: SliceTree = sliceTree(), manager: string | null = userManagerCgroup()): boolean {
  if (!manager) return false;
  for (const slice of tree.legacy) {
    try {
      if (/^populated 1$/m.test(readFileSync(join(manager, sliceCgroupPath(slice), "cgroup.events"), "utf8"))) return true;
    } catch {
      /* not there: nothing of an earlier server runs in it */
    }
  }
  return false;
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
  private readonly tree: SliceTree;
  private readonly legacyBusy: () => boolean;
  private readonly pid: number;
  private readonly ppid: () => number;
  private readonly mac: () => Pick<MacCpu, "readable" | "set" | "cores" | "landings">;
  private probe: Promise<string | null> | null = null;
  /** The saved setting as this server last read or wrote it (savedKnown); null: not read yet. */
  private known: { max: number | null } | null = null;
  /** This process placed a hold on the agents' parent (holdAgents) that isn't lifted yet. */
  private holding = false;
  /** This process tried to place one (a refused set-property still leaves a lift to try at the end). */
  private attempted = false;
  /** Chat or worker units this process gave a head start (boostStart) and has not ended yet. */
  private readonly boosted = new Set<string>();
  /** The merge queue step whose label placed the current hold. */
  private step: string | null = null;
  /** The current hold also lowered the ceiling slice itself (a unit of an earlier server is still in a legacy leaf). */
  private ceilingHeld = false;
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
    this.tree = d.tree ?? sliceTree(this.env);
    this.legacyBusy = d.legacyBusy ?? (() => legacyBusy(this.tree));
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
    return agentCpuInForce(this.file())["general.agent-cpu"].value;
  }

  async state(): Promise<AgentCpuState> {
    const why = await this.obstacle();
    const max = this.saved();
    const hold = this.holdFact();
    if (this.darwin) return { available: why === null, why, cores: this.cores(), maxCores: max, inForce: why ? null : this.mac().cores(), hold };
    const now = why ? null : await this.now(this.tree.ceiling).catch(() => null);
    // While this server holds the agents, what systemd shows on the ceiling is its own doing (a transition hold lowers
    // the ceiling itself): the saved ceiling is what the user set, and what is in force again when the step ends, so
    // the section never reports drift for Sova's own hold.
    const inForce = now ? (this.holding && max !== null ? max : now.quotaCores) : null;
    return { available: why === null, why, cores: this.cores(), maxCores: max, inForce, hold };
  }

  /**
   * The one fact the notices and the monitors read (a5): the hold a merge queue step has on the agents now, or null.
   * No systemd call (the saved ceiling is cached): this process's own hold on Linux, the throttler's landings on a Mac.
   */
  holdFact(): AgentCpuHold | null {
    const max = this.savedKnown();
    const holding = this.darwin ? this.mac().landings() > 0 : this.holding;
    // The figure the hold actually places (0.75 of 1 core, 7.5 of 10, 21 of 28), never a rounded one.
    return holding && max !== null ? { step: this.step ?? "", max, cores: heldQuotaPercent(max) / 100 } : null;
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
        if (max !== null && !this.darwin && this.installedService()) await this.lift("at start", false, false);
        return;
      }
      if (this.darwin) return this.holdOnMac(max);
      try {
        const now = await this.now(this.tree.ceiling);
        const set: string[] = [];
        if (now.weight !== AGENTS_CPU_WEIGHT) set.push(`CPUWeight=${AGENTS_CPU_WEIGHT}`);
        if (now.quotaCores !== max) set.push(quotaProperty(max));
        if (set.length) await this.setProperty(set, this.tree.ceiling);
        log(`${this.tree.ceiling}: CPUWeight=${AGENTS_CPU_WEIGHT}, ${max === null ? "no CPU ceiling" : `at most ${max} of ${this.cores()} cores`}${set.length ? "" : " (already so)"}`);
      } catch (err) {
        log(`couldn't set ${this.tree.ceiling}'s CPU: ${msg(err)}`);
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
   * While a merge queue step runs under the limit (server/merge-queue/cpu-limit.ts counts them): the agents' parent
   * gets CPUQuota=heldQuotaPercent(max), one allowance its leaves (chats, jobs, services) draw from by need, so an idle
   * group's part goes to a busy one; the checks keep the rest. While a unit of an earlier server still runs in a legacy
   * leaf, the ceiling itself is held to the same share too, so that unit is inside the allowance as well. Runtime only.
   * Never throws; says what it did.
   */
  holdAgents(max: number, step?: string): Promise<void> {
    return this.serial(async () => {
      // macOS has no slices to hold: there the throttler gives a running step its share itself (server/agent-cpu-mac/).
      if (this.darwin || (await this.obstacle())) return;
      await this.placeHold(max, step?.trim() || null);
    });
  }

  /** The hold itself (holdAgents' serialized body; set() re-places one too). Never throws; says what it did. */
  private async placeHold(max: number, step: string | null): Promise<void> {
    const pct = heldQuotaPercent(max);
    const legacy = this.legacyBusy();
    this.holding = false;
    this.attempted = true;
    this.step = step;
    const at = `while the merge queue checks${step ? ` (${step})` : ""}`;
    // A start creates the parent before its leaf, and a step that starts before any agent has run may find no parent:
    // creating it here means a chat or worker started during the step is covered from its first moment.
    const made = await this.systemctl(["start", this.tree.agents]).catch(() => null);
    if (made && made.code !== 0) log(`couldn't create ${this.tree.agents} (${made.stderr.trim() || `exit ${made.code}`}); holding what exists`);
    const done: string[] = [];
    for (const slice of [this.tree.agents, ...(legacy ? [this.tree.ceiling] : [])]) {
      try {
        await this.setProperty([`CPUQuota=${pct}%`], slice);
        done.push(slice);
      } catch (err) {
        log(`couldn't hold ${slice} back ${at}: ${msg(err)}`);
      }
    }
    // A hold is reported only when the agents' parent really carries it: three screens and the start notices read the
    // fact, and a refused set-property must never say the agents are held.
    this.holding = done.includes(this.tree.agents);
    this.ceilingHeld = done.includes(this.tree.ceiling);
    if (done.length)
      log(
        `holding the agents back ${at}: ${this.tree.agents} at most ${pct / 100} of the ${max}-core limit together (${Math.round(HELD_SHARE * 100)}%), which its leaves share by need` +
          (legacy ? `; ${this.tree.ceiling} too, while a unit of an earlier server still runs in ${this.tree.legacy.join(", ")}` : ""),
      );
    if (legacy && done.length) log(`legacy units in old slices (${this.tree.legacy.join(", ")}): the hold covers the whole limit until they reload`);
  }

  /** The last running step ended, or the server stops: the hold is lifted. Only after a hold this process placed, or
      with the limit saved on (off asks nothing of systemd). Never throws. */
  releaseAgents(): Promise<void> {
    return this.serial(async () => {
      if (this.darwin || (!this.holding && !this.attempted && this.saved() === null) || (await this.obstacle())) return;
      await this.lift("the merge queue's steps ended");
    });
  }

  /**
   * A chat or worker unit is starting: give it a head start over the chats already running (al_1 a4), by a higher
   * CPUWeight on that unit alone, until its hello says ready or its start fails (endStartBoost). Only with the
   * agents' limit on, and only where systemd is this copy's to touch (obstacle): with the limit off there is no
   * short supply to step ahead of. Runtime only; never throws: a head start is a help, never a start's reason to fail.
   */
  boostStart(unit: string): Promise<void> {
    return this.serial(async () => {
      try {
        if (this.darwin || this.savedKnown() === null || (await this.obstacle())) return;
        if ((await this.now(unit)).weight === START_CPU_WEIGHT) return void this.boosted.add(unit);
        this.boosted.add(unit);
        await this.setProperty([`CPUWeight=${START_CPU_WEIGHT}`], unit);
      } catch (err) {
        log(`couldn't give ${unit} a head start: ${msg(err)}`);
      }
    });
  }

  /** The start is over (ready or failed): the unit's usual weight again. A unit this process never boosted asks
      nothing of systemd. Never throws. */
  endStartBoost(unit: string): Promise<void> {
    return this.serial(async () => {
      if (!this.boosted.delete(unit)) return;
      try {
        if (this.darwin || (await this.obstacle())) return;
        if ((await this.now(unit)).weight === START_CPU_WEIGHT) await this.setProperty([`CPUWeight=${DEFAULT_CPU_WEIGHT}`], unit);
      } catch (err) {
        log(`couldn't end ${unit}'s head start: ${msg(err)}`);
      }
    });
  }

  /**
   * At a server's start: every adopted chat back to its usual weight, beside lift("at start"). A server that stopped
   * mid-start never leaves one ahead of the others. Only units systemd shows at START_CPU_WEIGHT are set (a weight
   * someone else chose is theirs). Never throws.
   */
  resetStartBoosts(units: readonly string[]): Promise<void> {
    return this.serial(async () => {
      try {
        if (this.darwin || units.length === 0 || (await this.obstacle())) return;
        for (const unit of units) {
          try {
            if ((await this.now(unit)).weight !== START_CPU_WEIGHT) continue;
            await this.setProperty([`CPUWeight=${DEFAULT_CPU_WEIGHT}`], unit);
            log(`${unit}: its head start ends (this server's start)`);
          } catch (err) {
            log(`couldn't end ${unit}'s head start: ${msg(err)}`);
          }
        }
      } catch (err) {
        log(`couldn't end the head starts of adopted chats: ${msg(err)}`);
      }
    });
  }

  /** Lift the hold (CPUQuota= on the agents' parent and on any legacy leaf that has one; a transition hold puts the
      saved ceiling back). Says what it lifted and why; never throws, unless `strict` (turning the limit off: the file
      keeps "on" when the hold can't be lifted). `ceiling: false` leaves the ceiling alone: a copy that may not apply
      the limit only clears the hold, and never puts a setting on a slice it leaves alone. */
  private async lift(why: string, strict = false, ceiling = true): Promise<void> {
    try {
      const lifted: string[] = [];
      for (const slice of [this.tree.agents, ...this.tree.legacy]) {
        if ((await this.now(slice)).quotaCores === null) continue;
        await this.setProperty(["CPUQuota="], slice);
        lifted.push(slice);
      }
      // A transition hold lowered the ceiling itself, and a crash may have left it lowered with no flag of this
      // process: the saved ceiling goes back whenever systemd holds another (the ceiling is Sova's own).
      const max = this.saved();
      const at = ceiling ? (await this.now(this.tree.ceiling)).quotaCores : max;
      if (at !== max || this.ceilingHeld) {
        await this.setProperty([quotaProperty(max)], this.tree.ceiling);
        lifted.push(this.tree.ceiling);
      }
      this.holding = false;
      this.attempted = false;
      this.step = null;
      this.ceilingHeld = false;
      if (lifted.length) log(`agents no longer held back (${why}): ${lifted.join(", ")}`);
    } catch (err) {
      log(`couldn't lift the agents' hold (${why}): ${msg(err)}`);
      if (strict) throw err;
    }
  }

  /** The checks' slice's weight, set only where systemd holds something else. Never throws; says a failure. */
  private async checksWeight(): Promise<void> {
    try {
      if ((await this.now(this.tree.checks)).weight === CHECKS_CPU_WEIGHT) return;
      await this.setProperty([`CPUWeight=${CHECKS_CPU_WEIGHT}`], this.tree.checks);
      log(`${this.tree.checks}: CPUWeight=${CHECKS_CPU_WEIGHT}`);
    } catch (err) {
      log(`couldn't set ${this.tree.checks}'s CPU weight: ${msg(err)}`);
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
      // The step and the hold a file change is about to lift: a hold is placed again, sized for the limit it now names.
      const wasHolding = this.holding;
      const step = this.step;
      // A transition hold has the ceiling at the held share: that is the state to keep, not the saved ceiling.
      const held = this.ceilingHeld && max !== null;
      const want = held ? heldQuotaPercent(max) / 100 : max;
      if ((await this.now(this.tree.ceiling)).quotaCores !== want) await this.setProperty([held ? `CPUQuota=${heldQuotaPercent(max)}%` : quotaProperty(max)], this.tree.ceiling);
      // A hold sized for another limit goes; off with none placed asks nothing more.
      if (max !== null || this.holding) await this.lift(max === null ? "the limit is off" : "the limit changed");
      // A step still running keeps its hold: placed again for the limit the file now names.
      if (wasHolding && max !== null) await this.placeHold(max, step);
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
        await this.setProperty([quotaProperty(max)], this.tree.ceiling);
      } catch (err) {
        throw new AgentCpuError(`systemd didn't take the change: ${msg(err)} Nothing changed.`, 502);
      }
      try {
        this.write(max);
      } catch (err) {
        // The file is the record: put systemd back as it was, so the two never disagree.
        await this.setProperty([quotaProperty(before)], this.tree.ceiling).catch(() => {});
        throw new AgentCpuError(`Couldn't save the setting (${msg(err)}). Nothing changed.`, 502);
      }
      log(max === null ? `${this.tree.ceiling}: CPU ceiling removed` : `${this.tree.ceiling}: at most ${max} of ${this.cores()} cores`);
      if (max === null) return this.state();
      await this.checksWeight();
      // A hold a step placed stands across the change: a new number lifts the hold sized for the old limit and places it
      // again for the new one, and the same number is placed again for a limit that may have lowered the ceiling itself.
      // Off returned above, so an off limit leaves nothing held.
      const wasHolding = this.holding;
      const step = this.step;
      if (before !== null && max !== before) await this.lift("the limit changed");
      if (wasHolding) await this.placeHold(max, step);
      return this.state();
    });
  }

  /** macOS: the throttler holds the agents to `max` cores, or lets them go. */
  private holdOnMac(max: number | null): void {
    // Landing first as on Linux: while a merge queue step runs, the agents keep HELD_SHARE (three quarters) at most of
    // the limit, a quarter of it while the step wants CPU, and the step gets the rest.
    if (!this.mac().set(max, HELD_SHARE)) {
      log("couldn't read the process table: no CPU ceiling");
      return;
    }
    log(max === null ? "no CPU ceiling" : `agents held to at most ${max} of ${this.cores()} cores (paused in short slices, landings first)`);
  }

  private write(max: number | null): void {
    writeAgentCpuFile(max, this.file());
    this.known = { max };
  }

  private async now(slice = this.tree.ceiling): Promise<SliceNow> {
    const r = await this.systemctl(["show", slice, "--property=CPUWeight", "--property=CPUQuotaPerSecUSec"]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || `systemctl show exited ${r.code}`);
    const p = props(r.stdout);
    const w = Number(p.CPUWeight);
    // [not set] or the "unset" sentinel (2^64−1) are no weight.
    const weight = /^\d+$/.test(p.CPUWeight ?? "") && w >= 1 && w <= 10_000 ? w : null;
    const secs = timespanSeconds(p.CPUQuotaPerSecUSec ?? "");
    return { weight, quotaCores: secs === null ? null : Math.round(secs * 100) / 100 };
  }

  private async setProperty(assignments: string[], slice = this.tree.ceiling): Promise<void> {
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
