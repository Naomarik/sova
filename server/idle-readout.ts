// The idle read-out's counters (GET /api/monitor/idle, server/idle-readout-view.ts): what the server
// did while nobody asked, in counts only. Every name is fixed text from the code (a reader's or a
// timer's name, a program from PROGRAMS, a source file and line): never a value from a request, a
// session, a path or a file, and no chat content. Nothing here is ever reset: a reader takes the
// difference of two readings.
//
// Imports nothing (node built-ins only), so any module can count without an import cycle, and
// pi-config code (which imports nothing from Sova) reaches the same counters through COUNTERS_KEY.
//
// Counting from your code:
//   import { noteRead, noteTimerWork } from "./idle-readout";
//   noteTimerWork("jobs keeper");             // a periodic pass that did work this time (read, built, spawned)
//   noteRead("tour owner headers", bytes);    // bytes a named reader read (or wrote) this time
// Child processes need nothing: installSpawnCounter (server/index.ts) counts every one this process
// starts, by program, git and systemctl subcommand, and the source lines that started it (up to three, innermost first).
// Not counted: Bun's shell (`Bun.$`), which starts its programs without Bun.spawn. Nothing in server/ or pi-config/
// uses it; a new use would go uncounted (the standing check still sees its processor time in /proc).
import { createRequire } from "node:module";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Test knob for the standing idle check (server/idle-zero.integration.test.ts): SOVA_IDLE_TICK_SCALE (0.01–1)
    shortens every duration that passes through idlePeriod, so one short window sees each fire. Unset: 1. */
const TICK_SCALE = (() => {
  const n = Number(process.env.SOVA_IDLE_TICK_SCALE);
  return Number.isFinite(n) && n > 0 && n < 1 ? Math.max(0.01, n) : 1;
})();

/** An idle duration: a timer's period, or how long a kept reading lives before it is read again (a TTL: build-merged,
    merge-readiness, the session list's kept rows). `ms` itself, or shortened under SOVA_IDLE_TICK_SCALE (a test
    server only) as scaledPeriod says. */
export function idlePeriod(ms: number): number {
  return TICK_SCALE === 1 ? ms : scaledPeriod(ms, TICK_SCALE);
}

/** `ms` under a tick scale (0.01–1), never below 1 s nor above `ms` itself: the 5-minute periods come within one
    short window, the seconds ones don't spin. What idlePeriod returns on a server started with that scale. */
export function scaledPeriod(ms: number, scale: number): number {
  return Math.max(Math.min(ms, 1000), Math.round(ms * scale));
}

/** The numeric leaves that moved between two read-outs, by dotted path ("timers.jobs keeper": +3), as a reader of
    these never-reset counts takes them. The read-out's own clocks (startedAt, at, cpuMicros) and the feed's current
    listener count are no counts and are skipped. */
export function countersMoved(a: unknown, b: unknown, prefix = "", out: Record<string, number> = {}): Record<string, number> {
  const x = (a ?? {}) as Record<string, unknown>;
  const y = (b ?? {}) as Record<string, unknown>;
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (!prefix && ["startedAt", "at", "cpuMicros"].includes(k)) continue;
    if (k === "listeners") continue;
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof x[k] === "number" || typeof y[k] === "number") {
      const d = ((y[k] as number) ?? 0) - ((x[k] as number) ?? 0);
      if (d !== 0) out[key] = d;
    } else if (y[k] && typeof y[k] === "object") countersMoved(x[k], y[k], key, out);
  }
  return out;
}

/** A name written in the code: a string literal type, never a value computed at run time. */
export type FixedName<N extends string> = string extends N ? never : N;

interface Read {
  count: number;
  bytes: number;
}

const reads = new Map<string, Read>();
const timers = new Map<string, number>();
const programs = new Map<string, number>();
const commands = new Map<string, number>();
const callers = new Map<string, number>();
let spawnsTotal = 0;

/** Where pi-config code finds the counters (no import): `globalThis[Symbol.for(...)]?.read(name, bytes)`. */
export const COUNTERS_KEY = "sova.idle-readout.v1";

/** A named reader read (or wrote) `bytes` this time. */
export function noteRead<N extends string>(name: FixedName<N>, bytes: number): void {
  countRead(name, bytes);
}

/** A named periodic pass did work this time: it read, built, compared or spawned something. A pass
    that found nothing to do and returned at once is not counted. */
export function noteTimerWork<N extends string>(name: FixedName<N>): void {
  countTimer(name);
}

/** opNote's way in (server/stall-recorder.ts): its names are fixed text by the recorder's own rule. */
export function noteOpBytes(name: string, bytes: number): void {
  countRead(name, bytes);
}

function countRead(name: string, bytes: number): void {
  const r = reads.get(name);
  const b = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (r) {
    r.count++;
    r.bytes += b;
  } else reads.set(name, { count: 1, bytes: b });
}

function countTimer(name: string): void {
  timers.set(name, (timers.get(name) ?? 0) + 1);
}

const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

/** The programs named by name; anything else counts as "other" (a project's own command, a temp script). */
const PROGRAMS = new Set([
  "git", "systemctl", "systemd-run", "journalctl", "busctl", "loginctl", "launchctl", "ps", "pgrep", "kill",
  "bwrap", "node", "bun", "sh", "bash", "zsh", "ssh", "tailscale", "cloudflared", "gh", "glab", "rg", "fd",
  "tar", "zstd", "du", "df", "lsof", "ss", "ip", "nvidia-smi", "rocm-smi", "vulkaninfo", "claude", "pi",
  "agy", "xdg-open", "notify-send", "ffmpeg", "python3", "docker", "podman", "pnpm", "npm", "npx", "mise",
  "which", "uname", "sysctl", "find", "file", "chromium", "google-chrome-stable", "true", "env", "nice",
  "ionice", "timeout", "setsid", "stdbuf", "sudo", "osascript", "open", "security", "sw_vers", "ioreg",
]);
/** Subcommands counted by name, per program. */
const SUBCOMMANDS: Record<string, ReadonlySet<string>> = {
  git: new Set([
    "status", "rev-parse", "symbolic-ref", "show", "log", "diff", "for-each-ref", "worktree", "merge-base", "ls-files",
    "cat-file", "branch", "config", "rev-list", "show-ref", "fetch", "push", "commit", "merge", "checkout", "switch",
    "reset", "add", "rm", "update-ref", "ls-tree", "read-tree", "write-tree", "merge-tree", "check-ref-format", "init",
    "clone", "gc", "maintenance", "stash", "remote", "describe", "name-rev", "hash-object", "apply", "diff-tree",
    "diff-index", "blame", "grep", "archive", "check-ignore", "count-objects", "update-index", "notes", "tag",
    "commit-tree", "var", "ls-remote", "restore", "cherry-pick", "rebase", "mv", "clean", "submodule", "bundle",
  ]),
  systemctl: new Set([
    "show", "list-units", "list-unit-files", "is-active", "is-failed", "is-enabled", "start", "stop", "restart",
    "reload", "status", "daemon-reload", "reset-failed", "kill", "cat", "enable", "disable", "mask", "unmask",
  ]),
};
/** Options of a program that take the next argument as their value. */
const VALUE_OPTS: Record<string, ReadonlySet<string>> = {
  git: new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"]),
  systemctl: new Set(["-p", "--property", "-t", "--type", "--state", "-H", "--host", "-M", "--machine", "-n", "--lines", "-o", "--output", "--signal", "--kill-whom", "--job-mode"]),
};

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SELF = fileURLToPath(import.meta.url);

/** The program's name as counted: its basename when PROGRAMS names it, else "other". */
export function programName(file: string): string {
  const base = file.slice(file.lastIndexOf("/") + 1);
  return PROGRAMS.has(base) ? base : "other";
}

/** "git status", "systemctl show" or the program alone: a subcommand only when SUBCOMMANDS names it. */
export function commandName(argv: readonly string[]): string {
  const program = programName(String(argv[0] ?? ""));
  const subs = SUBCOMMANDS[program];
  if (!subs) return program;
  const valued = VALUE_OPTS[program];
  for (let i = 1; i < argv.length; i++) {
    const a = String(argv[i]);
    if (a.startsWith("-")) {
      if (valued?.has(a)) i++;
      continue;
    }
    return subs.has(a) ? `${program} ${a}` : `${program} (other)`;
  }
  return program;
}

/** "server/worktrees.ts:74": the first frame of this checkout's own code that isn't this file (nor `skip`), from a
    stack; with `depth` > 1 the next in-tree callers too, "a.ts:13 < b.ts:200" (a shared runner, then who ran it). */
export function callerOf(stack: string | undefined, skip?: string, depth = 1): string {
  if (!stack) return "unknown";
  const found: string[] = [];
  for (const line of stack.split("\n")) {
    const m = /(?:\(|at )((?:file:\/\/)?\/[^():]+):(\d+)(?::\d+)?\)?\s*$/.exec(line);
    if (!m) continue;
    const file = m[1]!.replace(/^file:\/\//, "");
    if (file === SELF || file === skip || !file.startsWith(ROOT + sep)) continue;
    const rel = file.slice(ROOT.length + 1);
    if (rel.includes("node_modules")) continue;
    found.push(`${rel}:${m[2]}`);
    if (found.length >= depth) break;
  }
  return found.length ? found.join(" < ") : "other";
}

/** The current stack, deep enough to pass node:child_process's own frames. Never throws. */
export function stackHere(depth = 40): string | undefined {
  try {
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = depth;
    const stack = new Error().stack;
    Error.stackTraceLimit = limit;
    return stack;
  } catch {
    return undefined;
  }
}

function countSpawn(argv: readonly string[]): void {
  try {
    spawnsTotal++;
    bump(programs, programName(String(argv[0] ?? "")));
    bump(commands, commandName(argv));
    bump(callers, callerOf(stackHere(), undefined, 3));
  } catch {
    // counting never breaks a spawn
  }
}

/** The argv a spawn function was called with, in any of the shapes Bun's and Node's take. */
function argvOf(args: readonly unknown[]): string[] {
  const a0 = args[0];
  if (Array.isArray(a0)) return a0.map(String);
  if (a0 && typeof a0 === "object" && Array.isArray((a0 as { cmd?: unknown }).cmd)) return ((a0 as { cmd: unknown[] }).cmd).map(String);
  if (typeof a0 === "string") return [a0, ...(Array.isArray(args[1]) ? (args[1] as unknown[]).map(String) : [])];
  return [];
}

/** A shell command line ("sh -c 'git status'"): counted as the shell, which is what ran. */
function shellArgv(command: unknown): string[] {
  return ["sh", "-c", String(command ?? "")];
}

let installed = false;

/** Count every child process this process starts from now on. On Bun every node:child_process call
    reaches Bun.spawn or Bun.spawnSync, so those two are wrapped; on Node each child_process function
    is (named imports follow through syncBuiltinESMExports). Idempotent; never changes what runs. */
export async function installSpawnCounter(): Promise<void> {
  if (installed) return;
  installed = true;
  const bun = (globalThis as { Bun?: Record<string, unknown> }).Bun;
  if (bun && typeof bun.spawn === "function") {
    for (const key of ["spawn", "spawnSync"] as const) {
      const orig = bun[key] as (...a: unknown[]) => unknown;
      bun[key] = function (this: unknown, ...args: unknown[]) {
        countSpawn(argvOf(args));
        return orig.apply(this, args);
      };
    }
    return;
  }
  const req = createRequire(import.meta.url);
  const cp = req("node:child_process") as Record<string, (...a: unknown[]) => unknown>;
  const wrap = (key: string, argv: (args: unknown[]) => string[]) => {
    const orig = cp[key];
    if (typeof orig !== "function") return;
    cp[key] = function (this: unknown, ...args: unknown[]) {
      countSpawn(argv(args));
      return orig.apply(this, args);
    };
  };
  for (const key of ["spawn", "spawnSync", "execFile", "execFileSync"]) wrap(key, argvOf);
  for (const key of ["exec", "execSync"]) wrap(key, (args) => shellArgv(args[0]));
  wrap("fork", (args) => ["node", String(args[0] ?? "")]);
  (req("node:module") as { syncBuiltinESMExports?: () => void }).syncBuiltinESMExports?.();
}

// ---- file-system calls ----------------------------------------------------------------------------------------------

/** Every file-system call this process makes outside /proc and /sys (the Resource monitor's own sampling), by
    function; a stat-only sweep moves no named read, but it moves these. One call in `fsSampleEvery` (default
    FS_SAMPLE, or SOVA_IDLE_FS_SAMPLE >= 1) also records its caller chain, so a sweep of thousands names itself at
    little cost. */
const fsCalls = new Map<string, number>();
const fsCallers = new Map<string, number>();
let fsTotal = 0;
export const FS_SAMPLE = 64;

/** Parse SOVA_IDLE_FS_SAMPLE as a positive integer >= 1; anything else falls back to FS_SAMPLE. */
export function parseFsSample(raw: string | undefined): number {
  if (raw === undefined) return FS_SAMPLE;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return FS_SAMPLE;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n >= 1 ? n : FS_SAMPLE;
}

let fsSampleEvery = parseFsSample(process.env.SOVA_IDLE_FS_SAMPLE);

/** Re-read SOVA_IDLE_FS_SAMPLE into the active sample rate (module load, installFsCounter, tests). */
export function readFsSampleEnv(): number {
  fsSampleEvery = parseFsSample(process.env.SOVA_IDLE_FS_SAMPLE);
  return fsSampleEvery;
}

const FS_SYNC = [
  "statSync", "lstatSync", "existsSync", "readdirSync", "readFileSync", "openSync", "accessSync", "realpathSync",
  "writeFileSync", "appendFileSync", "renameSync", "unlinkSync", "rmSync", "mkdirSync", "rmdirSync",
];
const FS_ASYNC = [
  "stat", "lstat", "readdir", "readFile", "open", "access", "realpath",
  "writeFile", "appendFile", "rename", "unlink", "rm", "mkdir", "rmdir",
];

function systemPath(a: unknown): boolean {
  const p = typeof a === "string" ? a : a instanceof URL ? a.pathname : Buffer.isBuffer(a) ? a.toString() : null;
  return p === null || p.startsWith("/proc/") || p.startsWith("/sys/") || p === "/proc" || p === "/sys";
}

function countFs(name: string, path: unknown): void {
  try {
    if (systemPath(path)) return;
    fsTotal++;
    bump(fsCalls, name);
    if (fsTotal % fsSampleEvery === 0) bump(fsCallers, `${name} ${callerOf(stackHere(24), undefined, 4)}`);
  } catch {
    // counting never breaks a call
  }
}

let fsInstalled = false;

/** Whether the file-system counter is on (installFsCounter ran before the server's modules linked). */
export const fsCounting = (): boolean => fsInstalled;

/**
 * Count file-system calls from now on. On Bun a named import (`import { statSync } from "node:fs"`) keeps the
 * function it was linked to, so this must run before the server's modules link: server/idle-fs-preload.ts, through
 * `BUN_OPTIONS=--preload` (the standing idle check and scripts/idle-measure.mjs set it). The live server doesn't
 * preload it and counts no file-system call (the read-out says `fs.counting: false`). Idempotent.
 */
export function installFsCounter(): void {
  if (fsInstalled) return;
  fsInstalled = true;
  readFsSampleEnv();
  const req = createRequire(import.meta.url);
  const wrap = (mod: Record<string, unknown>, key: string, name: string) => {
    const orig = mod[key];
    if (typeof orig !== "function") return;
    const fn = function (this: unknown, ...args: unknown[]) {
      countFs(name, args[0]);
      return (orig as (...a: unknown[]) => unknown).apply(this, args);
    };
    Object.defineProperties(fn, Object.getOwnPropertyDescriptors(orig));
    mod[key] = fn;
  };
  const fs = req("node:fs") as Record<string, unknown>;
  for (const k of FS_SYNC) wrap(fs, k, k);
  for (const k of FS_ASYNC) wrap(fs, k, k);
  const fsp = req("node:fs/promises") as Record<string, unknown>;
  for (const k of FS_ASYNC) wrap(fsp, k, `promises.${k}`);
  (req("node:module") as { syncBuiltinESMExports?: () => void }).syncBuiltinESMExports?.();
}

// ---- named calls with their callers ------------------------------------------------------------------------------

const calls = new Map<string, number>();

/** A named event whose callers matter (a list build at idle: who asked for it). Counts `name` and `name <chain>`. */
export function noteCall<N extends string>(name: FixedName<N>): void {
  try {
    bump(calls, name);
    bump(calls, `${name} ${callerOf(stackHere(24), undefined, 6)}`);
  } catch {
    // counting never breaks a call
  }
}

// ---- a pass's own file-system calls ------------------------------------------------------------------------------

const work = new Map<string, { passes: number; units: number; fs: number }>();

/** Start measuring one pass's file-system calls: exact for a synchronous pass while the counter is on (0 while it is
    off); an asynchronous pass counts everything the process did meanwhile, an upper bound. Its end names the pass and
    how many things it went over (trees, rows, roots), what a standing check bounds its calls by. */
export function fsWork(): <N extends string>(name: FixedName<N>, units: number) => void {
  const start = fsTotal;
  return (name, units) => {
    try {
      const w = work.get(name) ?? { passes: 0, units: 0, fs: 0 };
      w.passes++;
      w.units += units;
      w.fs += fsTotal - start;
      work.set(name, w);
    } catch {
      // counting never breaks a call
    }
  };
}

/** The counters as plain objects, sorted by name. */
export interface IdleCounters {
  spawns: { total: number; byProgram: Record<string, number>; byCommand: Record<string, number>; byCaller: Record<string, number> };
  reads: Record<string, Read>;
  timers: Record<string, number>;
  /** File-system calls outside /proc and /sys: by function, and one in `sampleEvery` by caller chain. */
  fs: { counting: boolean; total: number; byFunction: Record<string, number>; sampleEvery: number; sampledCallers: Record<string, number> };
  /** noteCall's names, and each with its caller chain. */
  calls: Record<string, number>;
  /** fsWork's passes: how many, what they went over, and their file-system calls. */
  work: Record<string, { passes: number; units: number; fs: number }>;
}

const sorted = <V>(m: Map<string, V>, copy: (v: V) => V = (v) => v): Record<string, V> =>
  Object.fromEntries([...m.keys()].sort().map((k) => [k, copy(m.get(k)!)]));

export function idleCounters(): IdleCounters {
  return {
    spawns: { total: spawnsTotal, byProgram: sorted(programs), byCommand: sorted(commands), byCaller: sorted(callers) },
    reads: sorted(reads, (r) => ({ ...r })),
    timers: sorted(timers),
    fs: { counting: fsInstalled, total: fsTotal, byFunction: sorted(fsCalls), sampleEvery: fsSampleEvery, sampledCallers: sorted(fsCallers) },
    calls: sorted(calls),
    work: sorted(work, (w) => ({ ...w })),
  };
}

// pi-config's way in (pi-config/extensions/*: no import of Sova): absent in a chat's own process.
(globalThis as Record<symbol, unknown>)[Symbol.for(COUNTERS_KEY)] = {
  read: (name: string, bytes: number) => countRead(name, bytes),
  timerWork: (name: string) => countTimer(name),
};
