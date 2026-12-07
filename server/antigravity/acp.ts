// Sova's ACP client for `agy acp` (Agent Client Protocol v1, JSON-RPC over agy's stdio), written directly.
// Sova names itself honestly ("sova", never another app), claims no file or terminal abilities, and never signs in:
// agy finds the user's own sign-in. Pi-free.
import { appendFileSync } from "node:fs";
import { type AgyLaunch, agyProfileDir, launchAgy } from "./launch";
import { JsonRpcPeer, RpcCallError } from "./jsonrpc";
import { SOVA_AGENT } from "./profile";

/** What Sova calls itself to agy: always "sova" (never "zed"). */
export const CLIENT_INFO = { name: "sova", title: "Sova", version: "1" } as const;

export interface AcpInitialize {
  protocolVersion?: number;
  agentCapabilities?: Record<string, unknown>;
  agentInfo?: { name?: string; version?: string };
}

export interface AcpSession {
  sessionId: string;
  models?: { currentModelId?: string; availableModels?: unknown[] };
  configOptions?: unknown;
  _meta?: { antigravity?: { tier?: { name?: string } } };
}

export interface AcpPromptResult {
  stopReason?: string;
  usage?: { inputTokens?: number; outputTokens?: number; cachedReadTokens?: number; cachedWriteTokens?: number; thoughtTokens?: number; totalTokens?: number };
}

export type AcpUpdate = Record<string, unknown> & { sessionUpdate?: string };

export interface PermissionRequest {
  sessionId?: string;
  toolCall?: Record<string, unknown>;
  options?: { optionId: string; kind?: string; name?: string }[];
}

export interface AgyClientOptions {
  /** agy's working folder (an empty Sova folder per chat, never the project). */
  cwd: string;
  /** Sova's settings folder (`--gemini-dir`). */
  profileDir?: string;
  /** Run as Sova's agent (no built-in tools); false only for a probe. */
  agent?: boolean;
  /** Variables for this copy (the relay's socket and token). */
  extraEnv?: Record<string, string>;
  /** Each session/update, as agy sends it. */
  onUpdate?(sessionId: string, update: AcpUpdate): void;
  /** A permission request; answer with the optionId to pick, or null to cancel it. */
  onPermission?(request: PermissionRequest): string | null;
  /** The program ended. */
  onExit?(info: { code: number | null; signal: NodeJS.Signals | null; error?: Error }): void;
}

/** One running `agy acp` and the ACP connection to it. */
export class AgyClient {
  readonly launch: AgyLaunch;
  readonly rpc: JsonRpcPeer;
  private exitInfo: { code: number | null; signal: NodeJS.Signals | null; error?: Error } | null = null;

  constructor(o: AgyClientOptions) {
    const args = ["acp", "--gemini-dir", o.profileDir ?? agyProfileDir()];
    if (o.agent !== false) args.push("--agent", SOVA_AGENT);
    this.launch = launchAgy({ args, cwd: o.cwd, extraEnv: o.extraEnv });
    const { child } = this.launch;
    this.rpc = new JsonRpcPeer(child.stdout!, child.stdin!, {
      notification: (method, params) => {
        if (method !== "session/update") return;
        const p = params as { sessionId?: string; update?: AcpUpdate } | undefined;
        if (p?.update && typeof p.update === "object") o.onUpdate?.(String(p.sessionId ?? ""), p.update);
      },
      request: (method, params) => {
        if (method === "session/request_permission") {
          const pick = o.onPermission?.(params as PermissionRequest) ?? null;
          return pick ? { outcome: { outcome: "selected", optionId: pick } } : { outcome: { outcome: "cancelled" } };
        }
        // No file system, no terminal, nothing else: Sova's tools are the only ones.
        throw { code: -32601, message: `Sova does not offer ${method}` };
      },
    }, traceTo(process.env.SOVA_AGY_TRACE));
    void this.launch.exited.then((info) => {
      this.exitInfo = info;
      this.rpc.end();
      o.onExit?.(info);
    });
  }

  /** Running, and its connection open (its output can close a moment before its exit is seen). */
  get alive(): boolean {
    return !this.exitInfo && !this.rpc.closed;
  }

  /** How the program ended, once it has. */
  get exit(): { code: number | null; signal: NodeJS.Signals | null; error?: Error } | null {
    return this.exitInfo;
  }

  initialize(): Promise<AcpInitialize> {
    return this.rpc.request<AcpInitialize>("initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: CLIENT_INFO,
    });
  }

  startConversation(cwd: string, systemPromptAppend?: string): Promise<AcpSession> {
    return this.rpc.request<AcpSession>("session/new", {
      cwd,
      mcpServers: [],
      ...(systemPromptAppend ? { _meta: { antigravity: { systemPrompt: { append: systemPromptAppend } } } } : {}),
    });
  }

  /** Pick a conversation back up: load first (agy replays it as updates), else resume. */
  async reopenSession(sessionId: string, cwd: string): Promise<AcpSession> {
    try {
      const r = await this.rpc.request<Partial<AcpSession> | null>("session/load", { sessionId, cwd, mcpServers: [] });
      return { ...(r ?? {}), sessionId };
    } catch (err) {
      if (!(err instanceof RpcCallError) || /not\s*found/i.test(err.message)) throw err;
      const r = await this.rpc.request<Partial<AcpSession> | null>("session/resume", { sessionId, cwd, mcpServers: [] });
      return { ...(r ?? {}), sessionId };
    }
  }

  setConfigOption(sessionId: string, configId: string, value: string): Promise<{ configOptions?: unknown } | null> {
    return this.rpc.request("session/set_config_option", { sessionId, configId, value });
  }

  prompt(sessionId: string, prompt: unknown[]): Promise<AcpPromptResult> {
    return this.rpc.request<AcpPromptResult>("session/prompt", { sessionId, prompt });
  }

  cancel(sessionId: string): void {
    this.rpc.notify("session/cancel", { sessionId });
  }

  closeSession(sessionId: string): Promise<unknown> {
    return this.rpc.request("session/close", { sessionId });
  }

  stop(): Promise<void> {
    return this.launch.stop();
  }
}

/**
 * A diagnostic trace of the ACP messages (SOVA_AGY_TRACE=<file>, off unless set): what Sova and agy said to each other,
 * one JSON line each. ACP carries no credential; prompt images are cut to their size.
 */
function traceTo(file: string | undefined): ((dir: "in" | "out", m: Record<string, unknown>) => void) | undefined {
  if (!file) return undefined;
  return (dir, m) => {
    try {
      const line = JSON.stringify({ t: Date.now(), dir, m }, (k, v) => (k === "data" && typeof v === "string" && v.length > 256 ? `[${v.length} chars]` : v));
      appendFileSync(file, `${line}\n`);
    } catch {
      /* a trace never breaks the chat */
    }
  };
}

/** agy's answer that it needs a sign-in. */
export function isSignInRequired(err: unknown): boolean {
  if (!(err instanceof RpcCallError)) return false;
  return /auth(entication)?\s*required|not\s+(logged|signed)\s+in|sign[\s-]?in/i.test(err.message) || err.rpc.code === -32000 && /auth/i.test(err.message);
}

/** Whether agy advertised `_meta.antigravity.systemPrompt.append`. */
export function canAppendSystemPrompt(init: AcpInitialize): boolean {
  const meta = (init.agentCapabilities as { _meta?: { antigravity?: { systemPrompt?: { append?: unknown } } } } | undefined)?._meta;
  return meta?.antigravity?.systemPrompt?.append === true;
}
