/**
 * The merge queue's heavy steps under the agents' CPU limit (Settings → General, server/agent-cpu.ts).
 *
 * While the limit is on, a check, a setup or install step, the docs step, the merge thread's test in its scratch copy
 * and the page build after landings each run as a transient systemd scope in `sova-checks.slice`, inside `sova.slice`:
 * `systemd-run --user --scope … -- <argv>`. A scope runs the program as systemd-run's own process (it execs it), so
 * runProc's process group, pipes, exit code, environment and its kill on a time limit or an abort hold as before.
 * Within the limit the checks' slice weighs more than the agents' parent, `sova-agents.slice`, and its chats', jobs'
 * and services' leaves (CHECKS_CPU_WEIGHT, set by AgentCpu): a landing comes first.
 *
 * With the limit off, or wherever it can't apply (macOS, a dev, hermetic, test or merge-copy server: AgentCpu's
 * obstacle), each step runs as a plain child of the server, as it always did. Each step reads the setting when it
 * starts. A scope systemd refuses to make (no user bus, the unit refused) runs the step plainly instead, saying
 * "ran outside the agents' CPU limit: <reason>" in the server's log and the step's: a landing never fails for it.
 *
 * Landing first: while any step runs placed, the agents' parent is held to three quarters of the limit as one
 * allowance its leaves draw from by need (AgentCpu.holdAgents); the last step to end lifts it (steps overlap: they are
 * counted), and so does every server start and every change of the limit (AgentCpu).
 *
 * A placed step also measures, over its own run, how much CPU the other work under the limit used (the chats', jobs'
 * and services' slices, and the old leaves an earlier server's units are still in) and how long the limit held
 * `sova.slice` back: the time-out rule (run.ts) excuses a check slowed by them, never one slowed by its own demand.
 *
 * On macOS (server/agent-cpu-mac/) a step runs as itself under the agents' QoS clamp, held by Sova's throttler as a
 * landing, and the throttler's own bookkeeping gives the rule the same inputs: the agents' CPU over the step, how long
 * it held a landing paused (wall time, never summed over cores; never the pauses that only keep the agents to their
 * share, as Linux's `throttled_usec` of the whole limit counts none of the agents' own slices'), and the step's own CPU.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { agentCpu, ownUnit, SOVA_SERVICE_UNITS } from "../agent-cpu";
import { macCpu, type MacCpu } from "../agent-cpu-mac";
import { qosArgv } from "../agent-cpu-mac/qos";
import { CHECKS_SLICE, sliceTree } from "../agent-slices";
import { realExec, sliceCgroupPath, userManagerCgroup, type Exec } from "../project-services/drivers";
import { runProc, type Proc } from "./copy";

/** The checks' slice (a dash nests it in `sova.slice`) and its weight there: server/agent-cpu.ts sets it. */
export { CHECKS_CPU_WEIGHT, CHECKS_SLICE } from "../agent-slices";
/** The agents' tree as this server has it (a copy's own names, server/agent-slices.ts): the checks' slice here, its
    parent, the ceiling, and the leaves the other work sits in. */
const TREE = sliceTree();
/** The other work under the limit: what a check competes with there — the agents' parent's leaves (chats, jobs,
    services), and the leaves units of an earlier server are still in until they reload. */
export const OTHER_SLICES: readonly string[] = [TREE.chats, TREE.jobs, TREE.services, ...TREE.legacy];

/**
 * The time-out rule's thresholds, re-checked against the three-quarters allowance (HELD_SHARE): the other work used at
 * least this share of the limit's cores over the step — a quarter (7 of 28), a third of what the agents may use while a
 * step runs. The rule's line used to be 0.15 of a quarter allowance (60% of all the agents could take); with them
 * allowed three quarters, a sliver no longer explains a slow check, and a quarter is a stricter line in cores than the
 * old one, so a branch is never excused for a nearly idle machine.
 */
export const OTHERS_SHARE = 0.25;
/** …the limit itself held `sova.slice` back for at least this share of the step's time (`throttled_usec` sums over the
    CPUs, so real throttling reads well above it). Unchanged at 0.1: it reads the ceiling. A hold is on the agents'
    parent and never throttles the ceiling — except in the transition window, where a unit of an earlier server keeps
    the ceiling itself at the agents' share (server/agent-cpu.ts placeHold), so there the reading includes the hold's
    own effect and a step can be excused by it; the step's own floor below still keeps its own demand apart. */
export const THROTTLED_SHARE = 0.1;
/** …and the step itself ran at all: its own scope used at least this many cores, averaged over the step, whatever the
    limit. A hanging or waiting check uses none and is never excused; a check starved by much other work still uses
    its slice of the limit (measured: a quarter of a 1-core limit beside 3 busy agents, which keep three quarters),
    so the floor is absolute, never a share of the limit, which more other work would push it under. */
export const OWN_CORES = 0.1;
/** How often a placed step's own scope is read while it runs (the scope is gone once it ends). */
export const POLL_MS = 2_000;

const log = (line: string) => console.log(`[merge-queue] ${line}`);

/** A scope unit's name for one step: `sova-check-<label>-<n>.scope`, the label cut to what a unit name may hold. */
export function scopeUnit(label: string, n: number): string {
  const clean = label.replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "step";
  return `sova-check-${clean}-${n}.scope`;
}

/**
 * The argv that runs `argv` as the scope `unit` in `slice` (pure). The argv reaches the program untouched: since
 * systemd 254 systemd-run expands `$VAR` in it unless told not to (`expand`: false for an older one, which hasn't the
 * option and never expands). `bindsTo`: the server's own unit, so the step stops with the server, as a plain child of
 * it always did (a restart or a crash never leaves a check running on in the merge copy).
 */
export function scopeArgv(argv: readonly string[], unit: string, o: { slice?: string; expand?: boolean; bindsTo?: string | null } = {}): string[] {
  return [
    "systemd-run",
    "--user",
    "--scope",
    "--quiet",
    "--collect",
    ...(o.expand === false ? [] : ["--expand-environment=no"]),
    ...(o.bindsTo ? [`--property=BindsTo=${o.bindsTo}`] : []),
    `--slice=${o.slice ?? TREE.checks}`,
    `--unit=${unit}`,
    "--",
    ...argv,
  ];
}

/** The first systemd whose systemd-run expands `$VAR` in the command (and takes `--expand-environment=`). */
export const EXPANDS_FROM = 254;
/** Whether systemd-run's `--version` (its first line, `systemd 262 (…)`) needs `--expand-environment=no`; one it can't
 *  read is taken as new (an older systemd-run then refuses the option, and the step runs plainly). Pure. */
export const expandsArgs = (version: string): boolean => {
  const v = /^systemd (\d+)/.exec(version.trim());
  return !v || Number(v[1]) >= EXPANDS_FROM;
};

/** systemd-run's own refusals, printed before it runs anything (its first line), or a missing systemd-run. */
const SCOPE_REFUSED = /^(?:Failed to (?:start transient scope unit|connect to (?:user scope )?bus|create bus connection)|could not start systemd-run|systemd-run: (?:unrecognized|invalid) option)\b.*$/;

/** How soon systemd-run refuses: a step that ran longer than this ran the program. */
const REFUSED_WITHIN_MS = 5_000;

/** Why systemd-run never started the program (its first output line, within REFUSED_WITHIN_MS), or null when the
    program ran. Pure. */
export function scopeRefusal(p: Pick<Proc, "code" | "out" | "timedOut" | "aborted" | "ms">): string | null {
  if (p.code === 0 || p.code === null || p.timedOut || p.aborted || p.ms > REFUSED_WITHIN_MS) return null;
  const first = p.out.split("\n").find((l) => l.trim())?.trim() ?? "";
  return SCOPE_REFUSED.test(first) ? first.slice(0, 300) : null;
}

/** One reading of the CPU counters under the limit, in µs. */
export interface CpuSample {
  /** Summed `usage_usec` of the other work's slices (a slice not there counts 0). */
  othersUsec: number;
  /** `sova.slice`'s `throttled_usec`: how long the limit held it back. */
  throttledUsec: number;
  /** The step's own scope's `usage_usec` (from 0 at the scope's start), or null while it isn't there. */
  ownUsec: number | null;
}

/** A `cpu.stat` field, or null. */
export function statField(text: string | null, key: string): number | null {
  const m = text ? new RegExp(`^${key} (\\d+)$`, "m").exec(text) : null;
  return m ? Number(m[1]) : null;
}

/** The counters now, from the user manager's cgroup tree (`unit`: the step's scope in `slice`); null when this
    server's ceiling slice can't be read (a copy's own, server/agent-slices.ts: the throttling it reports is the copy's). */
export function sampleCpu(manager: string | null = userManagerCgroup(), unit?: string, slice: string = TREE.checks): CpuSample | null {
  if (!manager) return null;
  const read = (rel: string): string | null => {
    try {
      return readFileSync(join(manager, rel, "cpu.stat"), "utf8");
    } catch {
      return null;
    }
  };
  const throttled = statField(read(sliceCgroupPath(TREE.ceiling)), "throttled_usec");
  if (throttled === null) return null;
  let others = 0;
  for (const s of OTHER_SLICES) others += statField(read(sliceCgroupPath(s)), "usage_usec") ?? 0;
  return { othersUsec: others, throttledUsec: throttled, ownUsec: unit ? statField(read(join(sliceCgroupPath(slice), unit)), "usage_usec") : null };
}

/** What the limit did over one step. */
export interface LimitWindow {
  ms: number;
  /** The limit, in cores. */
  cores: number;
  othersUsec: number;
  throttledUsec: number;
  /** The step's own CPU over it. */
  ownUsec: number;
}

/**
 * Whether a step was slowed by the other work under the limit (pure): over its window the chats, jobs and services
 * used a real share of the limit's cores (OTHERS_SHARE), the limit held `sova.slice` back a real share of the time
 * (THROTTLED_SHARE), AND the step itself ran (OWN_CORES). Short of any one it is never so: a check alone
 * under the limit throttles it by its own demand, and a hanging or waiting check uses next to no CPU.
 */
export function slowedByLimit(w: LimitWindow): boolean {
  return contended(w) && w.ownUsec >= OWN_CORES * w.ms * 1000;
}

/** Whether the other work under the limit was busy and the limit held the agents back over a window, whatever the
    step itself did (pure): slowedByLimit without the step's own demand. A re-time on the target that ran so and still
    finished in time shows the branch is the slow one. */
export function contended(w: LimitWindow): boolean {
  const wallUsec = w.ms * 1000;
  if (!(wallUsec > 0) || !(w.cores > 0)) return false;
  return w.othersUsec >= OTHERS_SHARE * w.cores * wallUsec && w.throttledUsec >= THROTTLED_SHARE * wallUsec;
}

/** The window in words, for a step's log and the run's reason. */
export function limitWords(w: LimitWindow): string {
  const wallUsec = Math.max(1, w.ms * 1000);
  const cores = (usec: number) => Math.round((usec / wallUsec) * 10) / 10;
  const held = Math.round((Math.min(w.throttledUsec, wallUsec) / wallUsec) * 100);
  return `the check used ${cores(w.ownUsec)} and other work under the limit ${cores(w.othersUsec)} of its ${w.cores} cores; the limit held the agents back ${held}% of the time`;
}

/** How a step ran with respect to the limit. Absent from a step that ran with the limit off. */
export type LimitNote =
  | { placed: true; unit: string; cores: number; window: LimitWindow | null; slowed: boolean }
  | { placed: false; cores: number; why: string };

export type LimitedProc = Proc & { limit?: LimitNote };

export interface ChecksLimitDeps {
  /** The limit in cores while it is on and can apply here; null: run plainly. */
  limitCores: () => Promise<number | null>;
  run: typeof runProc;
  exec: Exec;
  /** The counters now, with `unit`'s own usage. */
  sample: (unit: string, slice: string) => CpuSample | null;
  slice: string;
  now: () => number;
  /** The server's own unit, which each scope is bound to; null: none. */
  bindsTo: () => string | null;
  /** Once per server start, before its first step: stop what an earlier server left in the checks' slice. */
  sweep: (d: ChecksLimitDeps) => Promise<void>;
  /** Hold the other agents' work back while steps run (AgentCpu.holdAgents), and lift it when the last one ends. */
  hold: (cores: number, step: string) => Promise<void>;
  release: () => Promise<void>;
  platform: NodeJS.Platform;
  /** macOS: the argv under the agents' QoS clamp while the limit is on (server/agent-cpu-mac/qos.ts). */
  qos: (argv: readonly string[], o: { cwd?: string; path?: string }) => string[];
  /** macOS: the limit's throttler (server/agent-cpu-mac/). */
  mac: () => Pick<MacCpu, "cores" | "register" | "release" | "openWindow">;
}

/** This server's unit when it is Sova's installed service (the only one that places steps), else null. */
export function ownServiceUnit(cgroup: () => string | null = () => readFileSync("/proc/self/cgroup", "utf8")): string | null {
  let unit: string | null = null;
  try {
    unit = ownUnit(cgroup());
  } catch {
    return null;
  }
  return unit && SOVA_SERVICE_UNITS.includes(unit) ? unit : null;
}

/** Where the limit is on and can apply here (only the installed service), the checks' slice is emptied before the
    first placed step: a scope a server before this one left (one from before scopes were bound to it) never runs on
    beside a new run. Never throws. */
async function sweepChecksSlice(d: ChecksLimitDeps): Promise<void> {
  if (await agentCpu().obstacle()) return;
  const r = await d.exec("systemctl", ["--user", "stop", d.slice], { timeoutMs: 30_000 }).catch(() => null);
  if (r?.code === 0) log(`${d.slice}: stopped whatever an earlier server left there`);
}

/** The limit's cores when it is on and nothing keeps this server from it (AgentCpu.obstacle), else null. The saved
    setting first: off asks nothing more. */
export async function savedLimitCores(): Promise<number | null> {
  const cpu = agentCpu();
  const max = cpu.saved();
  if (max === null || (await cpu.obstacle())) return null;
  return max;
}

const DEFAULTS: ChecksLimitDeps = { limitCores: savedLimitCores, run: runProc, exec: realExec, sample: (unit, slice) => sampleCpu(userManagerCgroup(), unit, slice), slice: TREE.checks, now: Date.now, bindsTo: () => ownServiceUnit(), sweep: sweepChecksSlice, hold: (cores, step) => agentCpu().holdAgents(cores, step), release: () => agentCpu().releaseAgents(), platform: process.platform, qos: qosArgv, mac: macCpu };
let deps: ChecksLimitDeps = DEFAULTS;
/** Tests: stand-ins for any part (null: the real ones again). */
export const setChecksLimitForTest = (d: Partial<ChecksLimitDeps> | null): void => {
  deps = d ? { ...DEFAULTS, ...d } : DEFAULTS;
  expands = null;
  swept = null;
  running = 0;
};

let seq = 0;
/** Whether this systemd-run expands `$VAR` (asked once per server start). */
let expands: Promise<boolean> | null = null;
/** The steps under the limit running now: the first holds the agents back, the last to end lifts it. */
let running = 0;
/** The sweep at this server's start (sweepChecksSlice), once. */
let swept: Promise<void> | null = null;

/**
 * runProc for a heavy step: in a scope of `sova-checks.slice` while the agents' CPU limit is on, else plain (see the
 * file's comment). `label` names the scope (a run id, "build"). Never throws, as runProc.
 */
export async function runInLimit(argv: string[], opts: Parameters<typeof runProc>[1] & { label: string }): Promise<LimitedProc> {
  const { label, ...o } = opts;
  const d = deps;
  if (d.platform === "darwin") return runOnMac(argv, o, label, d);
  const cores = await d.limitCores().catch(() => null);
  // Off (or not applicable here): the step runs as it always did, and nothing of the limit runs.
  if (cores === null) return d.run(argv, o);
  await (swept ??= d.sweep(d).catch(() => undefined));
  // Landing first: while any step runs under the limit, the other agents' work is held back (set at each start, so a
  // limit changed meanwhile is followed), and the last step to end lifts it.
  running++;
  await d.hold(cores, label).catch(() => undefined);
  try {
    return await placed(d, argv, o, label, cores);
  } finally {
    if (--running === 0) await d.release().catch(() => undefined);
  }
}

/** One step in its scope (runInLimit's limit-on path). */
async function placed(d: ChecksLimitDeps, argv: string[], o: Parameters<typeof runProc>[1], label: string, cores: number): Promise<LimitedProc> {
  const unit = scopeUnit(label, ++seq);
  const before = d.sample(unit, d.slice);
  const started = d.now();
  // The scope's own counter, read while it runs (it goes with the scope): the highest reading is its use.
  let own = 0;
  const look = () => {
    const v = d.sample(unit, d.slice)?.ownUsec;
    if (v != null && v > own) own = v;
  };
  const poll = setInterval(look, POLL_MS);
  poll.unref?.();
  // A step cut short leaves nothing behind in its scope: stopped as the group is killed, so a process that left the
  // group (and still holds the output runProc waits on) goes too.
  const stop = () => void d.exec("systemctl", ["--user", "stop", unit], { timeoutMs: 10_000 }).catch(() => undefined);
  expands ??= d.exec("systemd-run", ["--version"], { timeoutMs: 10_000 }).then((r) => expandsArgs(r.stdout), () => true);
  const p = await d.run(scopeArgv(argv, unit, { slice: d.slice, expand: await expands, bindsTo: d.bindsTo() }), { ...o, onKill: () => (look(), o.onKill?.(), stop()) }).finally(() => clearInterval(poll));
  const refused = scopeRefusal(p);
  if (refused) {
    const line = `ran outside the agents' CPU limit: ${refused}`;
    log(`${argv[0] ?? "a step"} (${label}) ${line}`);
    o.log?.(`[${line}]\n`);
    return { ...(await d.run(argv, o)), limit: { placed: false, cores, why: refused } };
  }
  const after = d.sample(unit, d.slice);
  if (after?.ownUsec != null && after.ownUsec > own) own = after.ownUsec;
  const window = before && after ? { ms: Math.max(0, d.now() - started), cores, othersUsec: Math.max(0, after.othersUsec - before.othersUsec), throttledUsec: Math.max(0, after.throttledUsec - before.throttledUsec), ownUsec: own } : null;
  return { ...p, limit: { placed: true, unit, cores, window, slowed: !!window && slowedByLimit(window) } };
}

/**
 * macOS (server/agent-cpu-mac/): while the limit is on the step starts under the agents' QoS clamp and the throttler
 * holds it as a landing (paused only after every agent, when the landings alone go over the limit); at its end, or
 * right after a time limit's or an abort's SIGTERM (so a paused step acts on it), the throttler lets it go, and says
 * what the limit did over it (the time-out rule's window). With the limit off it runs as it always did.
 */
async function runOnMac(argv: string[], o: Parameters<typeof runProc>[1], label: string, d: ChecksLimitDeps): Promise<LimitedProc> {
  const mac = d.mac();
  const cores = mac.cores();
  // Off: the step runs exactly as it always did, its argv untouched.
  if (cores === null) return d.run(argv, o);
  const run = d.qos(argv, { cwd: o.cwd, path: o.env.PATH });
  const unit = `${label}#${++seq}`;
  const w = mac.openWindow(unit);
  const started = d.now();
  const p = await d
    .run(run, {
      ...o,
      onSpawn: (pid) => {
        mac.register({ id: unit, kind: "landing", pid, startedAt: Date.now() });
        o.onSpawn?.(pid);
      },
      afterTerm: () => {
        mac.release(unit);
        o.afterTerm?.();
      },
    })
    .finally(() => mac.release(unit));
  const s = w.end();
  const window: LimitWindow = { ms: Math.max(0, d.now() - started), cores, othersUsec: s.othersNs / 1000, throttledUsec: s.heldMs * 1000, ownUsec: s.ownNs / 1000 };
  return { ...p, limit: { placed: true, unit, cores, window, slowed: slowedByLimit(window) } };
}
