import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

/**
 * The container engine the local search service runs on (server/web/local-service.ts): Docker when
 * its daemon answers this process, else rootless podman. Both take the same commands Sova uses
 * (build, image inspect, container inspect, run, port, rm). Node built-ins only.
 */

export type EngineKind = "docker" | "podman";

/** One engine as this process found it. */
export interface EngineProbe {
  kind: EngineKind;
  /** works: it answered; found: the program is there, not asked (the service is off); missing: no program;
      no-access: the program is there but can't serve this process. */
  state: "works" | "found" | "missing" | "no-access";
  version?: string;
  why?: string;
}

/** A program to try: its kind and the command that runs it (a path, or a name on PATH). */
export interface EngineCandidate {
  kind: EngineKind;
  bin: string;
}

export const DEFAULT_ENGINES: readonly EngineCandidate[] = [
  { kind: "docker", bin: "docker" },
  { kind: "podman", bin: "podman" },
];

/**
 * The engines to try: `SOVA_SEARCH_ENGINES` when set (`kind=command` pairs, comma separated, tried
 * in order; empty = none, so a test server never reaches the machine's real engines), else Docker
 * then podman on PATH.
 */
export function configuredEngines(env: NodeJS.ProcessEnv = process.env): readonly EngineCandidate[] {
  const raw = env.SOVA_SEARCH_ENGINES;
  if (raw === undefined) return DEFAULT_ENGINES;
  const out: EngineCandidate[] = [];
  for (const part of raw.split(",")) {
    const m = /^\s*(docker|podman)=(.+?)\s*$/.exec(part);
    if (m) out.push({ kind: m[1] as EngineKind, bin: m[2]! });
  }
  return out;
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  /** Set when the program wasn't found (ENOENT). */
  missing?: true;
  /** Set when the time limit or the signal stopped it. */
  stopped?: "timeout" | "aborted";
}

/** runEngine's shape: tests stand in for it. */
export type EngineRunner = (bin: string, args: readonly string[], opts: { timeoutMs: number; signal?: AbortSignal; env?: NodeJS.ProcessEnv }) => Promise<RunResult>;

/** Output kept per stream: the last bytes (a build prints a lot; its error is at the end). */
const KEEP = 16 * 1024;

/**
 * Run one program with a time limit, no shell and no stdin. The limit or `signal` kills it (SIGTERM,
 * then SIGKILL 3 s later); it then resolves with `stopped` set. Never rejects.
 */
export function runEngine(bin: string, args: readonly string[], opts: { timeoutMs: number; signal?: AbortSignal; env?: NodeJS.ProcessEnv }): Promise<RunResult> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let stopped: RunResult["stopped"];
    let settled = false;
    const keep = (prev: string, chunk: Buffer) => {
      const next = prev + chunk.toString("utf8");
      return next.length > KEEP ? next.slice(next.length - KEEP) : next;
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(bin, [...args], { stdio: ["ignore", "pipe", "pipe"], env: opts.env ?? process.env });
    } catch (err) {
      resolve({ code: null, stdout: "", stderr: String((err as Error)?.message ?? err), missing: true });
      return;
    }
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const stop = (why: "timeout" | "aborted") => {
      if (settled || stopped) return;
      stopped = why;
      child.kill("SIGTERM");
      killTimer = setTimeout(() => child.kill("SIGKILL"), 3000);
      killTimer.unref?.();
    };
    const timer = setTimeout(() => stop("timeout"), opts.timeoutMs);
    const onAbort = () => stop("aborted");
    if (opts.signal?.aborted) onAbort();
    else opts.signal?.addEventListener("abort", onAbort, { once: true });
    const finish = (r: RunResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      opts.signal?.removeEventListener("abort", onAbort);
      resolve(r);
    };
    child.stdout?.on("data", (c: Buffer) => (stdout = keep(stdout, c)));
    child.stderr?.on("data", (c: Buffer) => (stderr = keep(stderr, c)));
    child.on("error", (err: NodeJS.ErrnoException) => finish({ code: null, stdout, stderr: stderr || err.message, ...(err.code === "ENOENT" ? { missing: true as const } : {}), ...(stopped ? { stopped } : {}) }));
    child.on("close", (code) => finish({ code, stdout, stderr, ...(stopped ? { stopped } : {}) }));
  });
}

/** The last meaningful line of a program's error output, for a one-line reason. */
export function lastLine(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").trim())
    .filter((l) => l && !/^time="[^"]*" level=(warning|info)/.test(l));
  const line = lines.at(-1) ?? "";
  return line.length > 300 ? `${line.slice(0, 297)}…` : line;
}

/** Ask one engine whether it can serve this process: Docker's daemon version, podman's own (it sets up its rootless namespace to answer). */
export async function probeEngine(c: EngineCandidate, signal?: AbortSignal, run: EngineRunner = runEngine): Promise<EngineProbe> {
  const args = c.kind === "docker" ? ["version", "--format", "{{.Server.Version}}"] : ["info", "--format", "{{.Version.Version}}"];
  const r = await run(c.bin, args, { timeoutMs: c.kind === "docker" ? 8000 : 20_000, signal });
  if (r.missing) return { kind: c.kind, state: "missing" };
  if (r.code === 0 && r.stdout.trim()) return { kind: c.kind, state: "works", version: r.stdout.trim().split("\n")[0]! };
  const why = r.stopped === "timeout" ? "it didn't answer in time" : lastLine(r.stderr) || lastLine(r.stdout) || `exit ${r.code}`;
  return { kind: c.kind, state: "no-access", why };
}

/** Whether a program is there to run: an absolute path that is executable, or a name on PATH. Starts nothing. */
export function programFound(bin: string, path = process.env.PATH ?? ""): boolean {
  const ok = (file: string) => {
    try {
      accessSync(file, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };
  if (isAbsolute(bin)) return ok(bin);
  return path.split(delimiter).some((dir) => dir !== "" && ok(join(dir, bin)));
}

/** The candidates as found on disk, with no engine asked anything: what Settings shows while the service is off. */
export function lookEngines(candidates: readonly EngineCandidate[]): EngineProbe[] {
  return candidates.map((c) => ({ kind: c.kind, state: programFound(c.bin) ? "found" : "missing" }));
}

/** Probe each candidate in order; the first that works is the engine. */
export async function detectEngine(candidates: readonly EngineCandidate[], signal?: AbortSignal, run: EngineRunner = runEngine): Promise<{ engine: (EngineCandidate & { version: string }) | null; probes: EngineProbe[] }> {
  const probes: EngineProbe[] = [];
  for (const c of candidates) {
    const p = await probeEngine(c, signal, run);
    probes.push(p);
    if (p.state === "works") return { engine: { ...c, version: p.version ?? "" }, probes };
  }
  return { engine: null, probes };
}

/** Why no engine can run the service, in one line, from the probes. */
export function noEngineReason(probes: readonly EngineProbe[]): string {
  if (probes.every((p) => p.state === "missing")) return "no container engine found: install Docker or podman";
  const parts = probes.map((p) => (p.state === "missing" ? `${p.kind} isn't installed` : `${p.kind} can't be used by Sova (${p.why ?? "no answer"})`));
  return `no container engine Sova can use: ${parts.join("; ")}`;
}
