// Sova's tool server for one agy copy (§app/antigravity-provider): an MCP server inside the chat process, reached
// only through a unix socket in a private (0700) folder that the relay agy starts connects to, with a per-launch
// secret as its first line. No network port, so no preview or share link can reach it. `tools/list` is the chat's
// tools as pi declares them now; each `tools/call` is held until pi has run the tool. Pi-free.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { JsonRpcPeer } from "./jsonrpc";

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpContent {
  type: string;
  [key: string]: unknown;
}

export interface McpCallResult {
  content: McpContent[];
  isError?: boolean;
}

/** A `tools/call` agy sent, waiting for Sova's answer. */
export interface HeldCall {
  /** Unique within this server's life. */
  key: string;
  name: string;
  arguments: Record<string, unknown>;
  /** agy's own ids, for the record. */
  meta?: Record<string, unknown>;
  /** agy gave up on it (cancelled, or the connection closed). */
  cancelled: boolean;
  answer(result: McpCallResult): void;
}

export interface McpServerOptions {
  /** The tools to declare now. */
  tools(): McpTool[];
  /** A held call arrived. */
  onCall(call: HeldCall): void;
  /** A held call was cancelled by agy. */
  onCancelled?(call: HeldCall): void;
  serverName?: string;
}

/** A folder only this user can enter, short enough for a socket path (the runtime folder, else the temp folder). */
function socketDir(): string {
  const runtime = process.env.XDG_RUNTIME_DIR;
  if (runtime && runtime.length < 60) {
    try {
      return mkdtempSync(join(runtime, "sova-agy-"));
    } catch {
      /* no runtime folder here (a sandbox): the temp folder */
    }
  }
  return mkdtempSync(join(tmpdir(), "sova-agy-"));
}

export class SovaMcpServer {
  readonly token = randomBytes(24).toString("hex");
  readonly socketPath: string;
  private readonly dir: string;
  private readonly server: Server;
  private readonly peers = new Set<JsonRpcPeer>();
  private readonly held = new Map<string, HeldCall & { peer: JsonRpcPeer; rpcId: string | number }>();
  private seq = 0;
  private closedFlag = false;

  constructor(private readonly o: McpServerOptions) {
    this.dir = socketDir(); // mkdtemp makes it 0700
    this.socketPath = join(this.dir, "s");
    this.server = createServer((socket) => this.accept(socket));
    this.server.listen(this.socketPath);
  }

  /** Ready to take the relay's connection. */
  ready(): Promise<void> {
    if (this.server.listening) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.server.once("listening", () => resolve());
      this.server.once("error", reject);
    });
  }

  /** The relay's environment for agy. */
  env(socketVar: string, tokenVar: string): Record<string, string> {
    return { [socketVar]: this.socketPath, [tokenVar]: this.token };
  }

  /** Tell agy the tool list changed (it asks for it again). */
  toolsChanged(): void {
    for (const peer of this.peers) peer.notify("notifications/tools/list_changed");
  }

  /** Calls agy is still waiting on. */
  pending(): HeldCall[] {
    return [...this.held.values()];
  }

  private accept(socket: Socket): void {
    if (this.closedFlag) {
      socket.destroy();
      return;
    }
    // The first line must be this launch's secret; anything else closes the connection.
    let head = "";
    let authed = false;
    const input = new PassThrough();
    const timer = setTimeout(() => socket.destroy(), 5_000);
    timer.unref?.();
    socket.on("data", (chunk: Buffer) => {
      if (authed) {
        input.write(chunk);
        return;
      }
      head += chunk.toString("utf8");
      const nl = head.indexOf("\n");
      if (nl < 0) {
        if (head.length > 512) socket.destroy();
        return;
      }
      const given = Buffer.from(head.slice(0, nl).trim());
      const want = Buffer.from(this.token);
      if (given.length !== want.length || !timingSafeEqual(given, want)) {
        socket.destroy();
        return;
      }
      clearTimeout(timer);
      authed = true;
      const rest = head.slice(nl + 1);
      if (rest) input.write(rest);
      this.serve(socket, input);
    });
    socket.on("close", () => input.end());
    socket.on("error", () => input.end());
  }

  private serve(socket: Socket, input: PassThrough): void {
    const peer: JsonRpcPeer = new JsonRpcPeer(input, socket, {
      request: (method, params, id) => this.request(peer, method, params, id),
      notification: (method, params) => {
        if (method === "notifications/cancelled") {
          const requestId = (params as { requestId?: string | number } | undefined)?.requestId;
          for (const call of this.held.values()) if (call.peer === peer && call.rpcId === requestId) this.cancel(call);
        }
      },
      closed: () => {
        this.peers.delete(peer);
        for (const call of this.held.values()) if (call.peer === peer) this.cancel(call);
      },
    });
    this.peers.add(peer);
  }

  private cancel(call: HeldCall & { peer: JsonRpcPeer }): void {
    if (call.cancelled) return;
    call.cancelled = true;
    this.held.delete(call.key);
    this.o.onCancelled?.(call);
  }

  private request(peer: JsonRpcPeer, method: string, params: unknown, id: string | number): unknown {
    const p = (params ?? {}) as Record<string, unknown>;
    switch (method) {
      case "initialize":
        return {
          protocolVersion: typeof p.protocolVersion === "string" ? p.protocolVersion : "2025-06-18",
          capabilities: { tools: { listChanged: true } },
          serverInfo: { name: this.o.serverName ?? "sova", version: "1" },
        };
      case "ping":
        return {};
      case "tools/list":
        return { tools: this.o.tools() };
      case "tools/call": {
        const name = typeof p.name === "string" ? p.name : "";
        const args = p.arguments && typeof p.arguments === "object" && !Array.isArray(p.arguments) ? (p.arguments as Record<string, unknown>) : {};
        const meta = p._meta && typeof p._meta === "object" ? (p._meta as Record<string, unknown>) : undefined;
        // Answered later, with the JSON-RPC reply, once pi has run the tool; never as a new prompt.
        const key = `${++this.seq}`;
        const call: HeldCall & { peer: JsonRpcPeer; rpcId: string | number } = {
          key,
          name,
          arguments: args,
          ...(meta ? { meta } : {}),
          cancelled: false,
          peer,
          rpcId: id,
          answer: (result) => {
            if (!this.held.has(key)) return;
            this.held.delete(key);
            peer.respond(id, result);
          },
        };
        this.held.set(key, call);
        this.o.onCall(call);
        return NEVER;
      }
      default:
        throw { code: -32601, message: `Method not found: ${method}` };
    }
  }

  close(): void {
    if (this.closedFlag) return;
    this.closedFlag = true;
    for (const call of [...this.held.values()]) {
      call.peer.respondError(call.rpcId, { code: -32000, message: "Sova closed this chat's tools" });
      this.held.delete(call.key);
    }
    for (const peer of this.peers) peer.end();
    this.server.close();
    try {
      rmSync(this.dir, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
  }
}

/** A promise that never settles: the reply to a held call is sent by `answer`, not by the handler's return. */
const NEVER: Promise<never> = new Promise(() => {});
