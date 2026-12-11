// One JSON-RPC 2.0 peer over a newline-delimited byte stream, written directly (no dependency): agy's ACP over its
// stdio, and Sova's MCP server over the relay's socket. Tolerant: a line that is not JSON, or a message of no known
// shape, is reported and skipped, never thrown. Pi-free.
import { StringDecoder } from "node:string_decoder";
import type { Readable, Writable } from "node:stream";

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: unknown };

export interface RpcError {
  code: number;
  message: string;
  data?: unknown;
}

/** A request the peer answered with an error. */
export class RpcCallError extends Error {
  constructor(
    readonly method: string,
    readonly rpc: RpcError,
  ) {
    super(rpc.message || `${method} failed`);
    this.name = "RpcCallError";
  }
}

/** The connection closed before the peer answered. */
export class RpcClosedError extends Error {
  constructor(readonly method: string) {
    super(`the connection closed before ${method} was answered`);
    this.name = "RpcClosedError";
  }
}

export interface RpcHandlers {
  /** A request from the peer: return the result, or throw an RpcCallError-like `{code, message}` to answer an error. */
  request?(method: string, params: unknown, id: string | number): Promise<unknown> | unknown;
  /** A notification from the peer. */
  notification?(method: string, params: unknown): void;
  /** A line that could not be read (never thrown). */
  junk?(line: string): void;
  /** The input ended or failed. */
  closed?(): void;
}

/** The longest line read; a longer one is dropped whole (a runaway peer can't fill memory). */
const MAX_LINE = 64 * 1024 * 1024;

export class JsonRpcPeer {
  private nextId = 1;
  private readonly pending = new Map<string | number, { method: string; resolve(v: unknown): void; reject(e: Error): void }>();
  private buffer = "";
  private dropping = false;
  private ended = false;
  private readonly decoder = new StringDecoder("utf8");

  constructor(
    private readonly input: Readable,
    private readonly output: Writable,
    private readonly handlers: RpcHandlers = {},
    private readonly log?: (dir: "in" | "out", message: JsonObject) => void,
  ) {
    input.on("data", (chunk: Buffer | string) => this.feed(typeof chunk === "string" ? chunk : this.decoder.write(chunk)));
    const end = () => this.end();
    input.on("end", end);
    input.on("close", end);
    input.on("error", end);
    output.on("error", () => this.end());
  }

  get closed(): boolean {
    return this.ended;
  }

  /** Send a request; resolves with its result, rejects with RpcCallError or RpcClosedError. */
  request<T = unknown>(method: string, params?: unknown): Promise<T> {
    if (this.ended) return Promise.reject(new RpcClosedError(method));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { method, resolve: resolve as (v: unknown) => void, reject });
      this.write({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
    });
  }

  notify(method: string, params?: unknown): void {
    if (this.ended) return;
    this.write({ jsonrpc: "2.0", method, ...(params === undefined ? {} : { params }) });
  }

  /** Answer a request the peer sent. */
  respond(id: string | number, result: unknown): void {
    if (this.ended) return;
    this.write({ jsonrpc: "2.0", id, result: result ?? {} });
  }

  respondError(id: string | number, error: RpcError): void {
    if (this.ended) return;
    this.write({ jsonrpc: "2.0", id, error });
  }

  private write(message: JsonObject): void {
    this.log?.("out", message);
    try {
      this.output.write(`${JSON.stringify(message)}\n`);
    } catch {
      this.end();
    }
  }

  private feed(text: string): void {
    let start = 0;
    for (;;) {
      const nl = text.indexOf("\n", start);
      if (nl < 0) break;
      const piece = text.slice(start, nl);
      start = nl + 1;
      if (this.dropping) {
        this.dropping = false;
        this.buffer = "";
        continue;
      }
      const line = this.buffer + piece;
      this.buffer = "";
      this.line(line);
    }
    if (!this.dropping) {
      this.buffer += text.slice(start);
      if (this.buffer.length > MAX_LINE) {
        this.handlers.junk?.(`[line over ${MAX_LINE} bytes dropped]`);
        this.buffer = "";
        this.dropping = true;
      }
    }
  }

  private line(raw: string): void {
    const line = raw.trim();
    if (!line) return;
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      this.handlers.junk?.(line);
      return;
    }
    if (!message || typeof message !== "object" || Array.isArray(message)) {
      this.handlers.junk?.(line);
      return;
    }
    const m = message as JsonObject;
    this.log?.("in", m);
    const id = m.id as string | number | undefined;
    const method = typeof m.method === "string" ? m.method : undefined;
    if (method === undefined && id !== undefined && ("result" in m || "error" in m)) {
      const waiting = this.pending.get(id);
      if (!waiting) return;
      this.pending.delete(id);
      if (m.error && typeof m.error === "object") {
        const e = m.error as Partial<RpcError>;
        waiting.reject(new RpcCallError(waiting.method, { code: typeof e.code === "number" ? e.code : -32603, message: typeof e.message === "string" ? e.message : "error", data: e.data }));
      } else waiting.resolve(m.result);
      return;
    }
    if (method === undefined) {
      this.handlers.junk?.(line);
      return;
    }
    if (id === undefined || id === null) {
      try {
        this.handlers.notification?.(method, m.params);
      } catch {
        /* a handler's failure never breaks the connection */
      }
      return;
    }
    if (!this.handlers.request) {
      this.respondError(id, { code: -32601, message: `Method not found: ${method}` });
      return;
    }
    Promise.resolve()
      .then(() => this.handlers.request!(method, m.params, id))
      .then(
        (result) => this.respond(id, result),
        (err: unknown) => {
          const e = err as Partial<RpcError> & { rpc?: RpcError };
          const rpc = e?.rpc ?? (typeof e?.code === "number" ? { code: e.code, message: String(e.message ?? "error") } : { code: -32603, message: err instanceof Error ? err.message : String(err) });
          this.respondError(id, rpc);
        },
      );
  }

  /** Close this side: every waiting request fails. */
  end(): void {
    if (this.ended) return;
    this.ended = true;
    for (const [, waiting] of this.pending) waiting.reject(new RpcClosedError(waiting.method));
    this.pending.clear();
    this.handlers.closed?.();
  }
}
