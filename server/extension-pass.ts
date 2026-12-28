// The pass one call of an extension mode's tool gets for its extension's own program (§app.extensions/tool-address): it
// opens `/ext/<that id>/api/…` through Sova and nothing else (server/auth.ts), for as long as the call runs. The
// chat's own process asks for it (shared/chat-runtime-wire.ts "extension.pass"); whose it is comes from that chat's
// connection, never from what it says. Held in memory as a sha256 only, never written or logged: a restart ends every
// pass. Node builtins only: what is active and what runs is registered (server/app.ts, server/chat-host.ts).
import { createHash, randomBytes } from "node:crypto";

/** The longest a tool may run (project-format.ts PROJECT_TOOL_TIMEOUT_MAX_S), and what a pass outlives that by: it is made
    before the sandbox is prepared, which counts for nothing against the tool's own limit. */
const CALL_MAX_MS = 600_000;
const GRACE_MS = 30_000;

export interface PassHolder {
  /** The extension it opens. */
  ext: string;
  /** The session id of the chat (a helper's own) whose tool holds it. */
  chat: string;
}
/** One process of a chat. `process` differs for the chat's next one, after a reload, a crash or a close: never the
    unit alone, whose name a chat started again takes over. */
export interface ChatProcess {
  chat: string;
  process: string;
}
interface Held extends PassHolder, ChatProcess {
  until: number;
}

const PASS_RE = /^sxp_[A-Za-z0-9_-]{43}$/;
const hashOf = (pass: string): string => createHash("sha256").update(pass).digest("hex");

export interface PassDeps {
  now(): number;
  /** The extension is installed, on as approved, and has a program. */
  active(ext: string): boolean;
  /** That very process of the chat runs. */
  running(chat: string, process: string): boolean;
  /** The chat's process that is on this session path. */
  chatAt(path: string): ChatProcess | undefined;
}

export class ExtensionPasses {
  private readonly held = new Map<string, Held>();
  private deps: PassDeps;

  constructor(deps: Partial<PassDeps> = {}) {
    // Nothing registered: no extension is active and no chat runs, so no pass is made or taken.
    this.deps = { now: Date.now, active: () => false, running: () => false, chatAt: () => undefined, ...deps };
  }

  register(deps: Partial<PassDeps>): void {
    this.deps = { ...this.deps, ...deps };
  }

  chatAt(path: string): ChatProcess | undefined {
    return this.deps.chatAt(path);
  }

  /** A new pass for one call of that process, or null when its extension or the process isn't there. */
  mint(holder: PassHolder & ChatProcess, callMs: number): string | null {
    const now = this.deps.now();
    for (const [hash, h] of this.held) if (h.until <= now) this.held.delete(hash);
    if (!this.deps.active(holder.ext) || !this.deps.running(holder.chat, holder.process)) return null;
    const limit = Number.isFinite(callMs) ? Math.min(Math.max(0, callMs), CALL_MAX_MS) : 0;
    const pass = `sxp_${randomBytes(32).toString("base64url")}`;
    this.held.set(hashOf(pass), { ext: holder.ext, chat: holder.chat, process: holder.process, until: now + limit + GRACE_MS });
    return pass;
  }

  /** The call ended: only the chat that holds a pass ends it. */
  end(pass: string, chat: string): void {
    const hash = hashOf(pass);
    if (this.held.get(hash)?.chat === chat) this.held.delete(hash);
  }

  /** Whose pass this is now, or null. Looked up by its hash, so no comparison's time says anything of it. */
  holderOf(pass: string | undefined): PassHolder | null {
    const p = pass?.trim();
    if (!p || !PASS_RE.test(p)) return null;
    const h = this.held.get(hashOf(p));
    if (!h) return null;
    if (h.until <= this.deps.now() || !this.deps.active(h.ext) || !this.deps.running(h.chat, h.process)) return null;
    return { ext: h.ext, chat: h.chat };
  }
}

/** The server's one set of passes. */
export const extensionPasses = new ExtensionPasses();

/** Whether `pathname` (as the URL holds it, still encoded) is on the one address a pass for `ext` opens. Its literal
    spelling only: an escape that could move it (`%2e`, `%2f`, `%5c`, a doubled escape) or a backslash is never one. */
export function passOpens(ext: string, pathname: string): boolean {
  const at = `/ext/${ext}/api/`;
  if (!pathname.startsWith(at)) return false;
  const tail = pathname.slice(at.length);
  return !/%(?:2e|2f|5c|25)|\\/i.test(tail) && !tail.split("/").some((part) => part === "." || part === "..");
}
