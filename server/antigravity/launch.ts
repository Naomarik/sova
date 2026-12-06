// Starting Google's own, unmodified `agy` program for Sova (§app/antigravity-provider): which program, which
// environment, which settings folder. Pi-free. Nothing here opens, reads or copies agy's sign-in: agy finds it
// itself (the system keyring), and Sova only hides API keys so the user's plan, never a key, is used.
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chatStateRoot } from "../state-root";

/** The program to start: SOVA_AGY_BIN when set (an absolute path the user chose), else `agy` found on PATH. */
export function agyBinary(env: NodeJS.ProcessEnv = process.env): string {
  const set = env.SOVA_AGY_BIN?.trim();
  return set ? set : "agy";
}

/** Sova's own state for Antigravity: its settings folder, the chats' empty working folders, its temp folders. */
export const antigravityRoot = (): string => join(chatStateRoot(), "antigravity");

/** Sova's own agy settings folder (`--gemini-dir`): only files Sova wrote, never the user's ~/.gemini. */
export const agyProfileDir = (): string => join(antigravityRoot(), "profile");

/**
 * Variables never passed to agy: an API key or cloud credential would make agy bill it instead of the user's plan,
 * a Sova or pi variable is Sova's own business, and AGY_ACP_* would change how agy keeps its sign-in.
 */
export function isWithheldVar(name: string): boolean {
  if (name === "GEMINI_API_KEY" || name === "GOOGLE_API_KEY" || name === "GOOGLE_APPLICATION_CREDENTIALS" || name === "GOOGLE_GENAI_USE_VERTEXAI") return true;
  if (name.startsWith("GOOGLE_CLOUD_") || name.startsWith("GOOGLE_GENAI_") || name.startsWith("GOOGLE_VERTEX_") || name.startsWith("CLOUDSDK_") || name.startsWith("AGY_ACP_")) return true;
  if (name.startsWith("SOVA_") || name.startsWith("PI_")) return true;
  // SSH markers make agy keep its sign-in in a file instead of the keyring (T3's notes): never claim to be remote.
  if (name === "SSH_CONNECTION" || name === "SSH_CLIENT" || name === "SSH_TTY") return true;
  return false;
}

/** agy's environment: this process's, minus every withheld variable, plus `extra` (set last). */
export function agyEnv(extra: Record<string, string> = {}, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined && !isWithheldVar(k)) env[k] = v;
  return { ...env, ...extra };
}

/** A fresh temp folder on disk for one copy of agy (the usual /tmp may be held in memory), removed when it exits. */
export function agyTempDir(): string {
  const dir = join(antigravityRoot(), "tmp", `${process.pid}-${randomBytes(6).toString("hex")}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

export interface AgyLaunch {
  child: ChildProcess;
  /** Resolves when the program has exited (its temp folder already removed). */
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null; error?: Error }>;
  /** End it: close its input, then TERM, then KILL, each after a wait. */
  stop(): Promise<void>;
}

export interface AgyLaunchOptions {
  args: string[];
  cwd: string;
  /** Variables for this copy only (the relay's socket and token). */
  extraEnv?: Record<string, string>;
  /** Wait before TERM and before KILL. */
  graceMs?: number;
}

/** Start agy with `args` (never `--dangerously-skip-permissions`, never a sign-in flag). */
export function launchAgy(o: AgyLaunchOptions): AgyLaunch {
  const tmp = agyTempDir();
  const env = agyEnv({ ...(o.extraEnv ?? {}), TMPDIR: tmp });
  const child = spawn(agyBinary(), o.args, { cwd: o.cwd, env, stdio: ["pipe", "pipe", "pipe"] });
  let resolveExit!: (v: { code: number | null; signal: NodeJS.Signals | null; error?: Error }) => void;
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null; error?: Error }>((r) => (resolveExit = r));
  let done = false;
  const finish = (v: { code: number | null; signal: NodeJS.Signals | null; error?: Error }) => {
    if (done) return;
    done = true;
    try {
      rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
    resolveExit(v);
  };
  child.on("error", (error) => finish({ code: null, signal: null, error }));
  child.on("exit", (code, signal) => finish({ code, signal }));
  // stderr is agy's own business (it logs to its settings folder); drained so it never blocks.
  child.stderr?.on("data", () => {});
  const grace = o.graceMs ?? 3_000;
  const stop = async () => {
    if (done) return;
    try {
      child.stdin?.end();
    } catch {
      /* already closed */
    }
    const wait = (ms: number) => Promise.race([exited.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), ms).unref?.())]);
    if (await wait(grace)) return;
    child.kill("SIGTERM");
    if (await wait(grace)) return;
    child.kill("SIGKILL");
    await wait(grace);
  };
  return { child, exited, stop };
}
