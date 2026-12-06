// One deadline per web tool call, and the helper programs it runs, killed when it ends.
import { spawn as nodeSpawn } from "node:child_process";

/** A length of time as a person reads it: "0.2 s", "45 s". Pure. */
export const secs = (ms: number): string => `${ms < 10_000 ? String(Math.round(ms / 100) / 10) : String(Math.round(ms / 1000))} s`;

/** The error a call ends with when its own time runs out (never when the person stops it). */
export class DeadlineError extends Error {
  override name = "DeadlineError";
}

export interface Deadline {
  /** Aborts at the deadline or when the caller's signal aborts, whichever is first. */
  readonly signal: AbortSignal;
  /** Milliseconds left (0 once passed). */
  left(): number;
  /** Whether the caller (Stop) ended it, not the clock. */
  stopped(): boolean;
  dispose(): void;
}

/** A deadline of `ms` for `what` ("Read"), under the caller's signal. */
export function callDeadline(ms: number, outer: AbortSignal | undefined, what: string): Deadline {
  const end = Date.now() + ms;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new DeadlineError(`${what} ran out of time (${secs(ms)})`)), ms);
  timer.unref?.();
  const onStop = () => ctl.abort(outer?.reason ?? new Error("stopped"));
  if (outer?.aborted) onStop();
  else outer?.addEventListener("abort", onStop, { once: true });
  return {
    signal: ctl.signal,
    left: () => Math.max(0, end - Date.now()),
    stopped: () => outer?.aborted === true,
    dispose() {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onStop);
    },
  };
}

/** A part of a deadline: aborts after `ms` or when `parent` aborts. Dispose it when done. */
export function subDeadline(parent: AbortSignal, ms: number, what: string): { signal: AbortSignal; dispose(): void } {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new DeadlineError(`${what} ran out of time (${secs(ms)})`)), Math.max(0, ms));
  timer.unref?.();
  const onParent = () => ctl.abort(parent.reason);
  if (parent.aborted) onParent();
  else parent.addEventListener("abort", onParent, { once: true });
  return {
    signal: ctl.signal,
    dispose() {
      clearTimeout(timer);
      parent.removeEventListener("abort", onParent);
    },
  };
}

/** The reason an aborted signal carries, as an Error. */
export function abortError(signal: AbortSignal): Error {
  const r: unknown = signal.reason;
  return r instanceof Error ? r : new Error(typeof r === "string" ? r : "stopped");
}

/** Throws the signal's reason when it has aborted. */
export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortError(signal);
}

export interface RunResult {
  code: number | null;
  stdout: Buffer;
  stderr: string;
}

export interface RunOptions {
  signal: AbortSignal;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** stdout beyond this is an error (the process is killed). Default 50 MB. */
  maxBytes?: number;
  input?: string;
  spawn?: typeof nodeSpawn;
}

/**
 * Runs a helper program in its own process group and waits for it. When `signal` aborts the whole
 * group is killed (SIGKILL) at once and the call throws the signal's reason; a missing program throws
 * "<program> isn't installed on this machine".
 */
export function runProgram(program: string, args: string[], opts: RunOptions): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    if (opts.signal.aborted) return reject(abortError(opts.signal));
    const max = opts.maxBytes ?? 50 * 1024 * 1024;
    let settled = false;
    const chunks: Buffer[] = [];
    let size = 0;
    let stderr = "";
    const child = (opts.spawn ?? nodeSpawn)(program, args, {
      cwd: opts.cwd,
      env: opts.env ?? process.env,
      stdio: [opts.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
      detached: true,
    });
    const kill = () => {
      try {
        if (child.pid) process.kill(-child.pid, "SIGKILL");
      } catch {
        try {
          child.kill("SIGKILL");
        } catch {
          /* gone */
        }
      }
    };
    const finish = (err: Error | null, value?: RunResult) => {
      if (settled) return;
      settled = true;
      opts.signal.removeEventListener("abort", onAbort);
      if (err) reject(err);
      else resolve(value!);
    };
    const onAbort = () => {
      kill();
      finish(abortError(opts.signal));
    };
    opts.signal.addEventListener("abort", onAbort, { once: true });
    child.stdout!.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) {
        kill();
        finish(new Error(`${program} printed more than ${Math.round(max / 1024 / 1024)} MB`));
      } else chunks.push(c);
    });
    child.stderr!.on("data", (c: Buffer) => {
      if (stderr.length < 8000) stderr += c.toString("utf8");
    });
    child.on("error", (err: NodeJS.ErrnoException) => {
      kill();
      finish(err.code === "ENOENT" ? new Error(`${program} isn't installed on this computer`) : new Error(`${program}: ${err.message}`));
    });
    child.on("close", (code) => finish(null, { code, stdout: Buffer.concat(chunks), stderr }));
    if (opts.input !== undefined) {
      child.stdin!.on("error", () => {});
      child.stdin!.end(opts.input);
    }
  });
}
